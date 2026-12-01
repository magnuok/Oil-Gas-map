/**
 * Read tables from a remote SQLite / GeoPackage file with HTTP range requests – no GDAL, no full
 * download. Used for OGIM (a 3.8 GB GeoPackage on Zenodo) where we need a handful of small tables.
 *
 * Only what a read-only table scan needs is implemented: the file header, table b-trees (interior
 * + leaf pages), overflow pages and the record format. Pages are fetched level by level and
 * neighbouring pages are merged into large ranges, so a table of a few MB costs a few requests.
 *
 *   const db = await openRemoteSqlite(url, { log });
 *   const tables = await db.tables();                 // [{ name, rootpage, columns }]
 *   const rows = await db.readTable('Crude_Oil_Refineries');   // [{ col: value, ... }]
 *   gpkgPoint(row.geom)                               // [lon, lat] from a GeoPackage point blob
 */

const UA = 'curl/8.5.0'; // Zenodo answers 403 to Node's default user agent

export async function openRemoteSqlite(url, { log = () => {}, concurrency = 3, maxGapPages = 64, maxRunBytes = 16 << 20 } = {}) {
  let requests = 0;
  let bytesIn = 0;

  async function range(start, end) {
    for (let attempt = 1; ; attempt++) {
      const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}`, 'User-Agent': UA } });
      if (r.status === 206) {
        const buf = Buffer.from(await r.arrayBuffer());
        requests++;
        bytesIn += buf.length;
        if (buf.length !== end - start + 1) throw new Error(`short range read ${buf.length} of ${end - start + 1}`);
        return buf;
      }
      if (r.status === 200) throw new Error('server ignored the Range header – cannot read the file remotely');
      if ((r.status === 429 || r.status >= 500) && attempt < 8) {
        const wait = Number(r.headers.get('retry-after')) * 1000 || Math.min(60_000, 2000 * 2 ** attempt);
        log(`HTTP ${r.status} – waiting ${Math.round(wait / 1000)} s`);
        await r.arrayBuffer().catch(() => {});
        await new Promise((res) => setTimeout(res, wait));
        continue;
      }
      throw new Error(`HTTP ${r.status} for range ${start}-${end}`);
    }
  }

  const head = await range(0, 99);
  if (head.toString('latin1', 0, 15) !== 'SQLite format 3') throw new Error('not an SQLite file');
  const ps = head.readUInt16BE(16);
  const pageSize = ps === 1 ? 65536 : ps;
  const usable = pageSize - head[20];
  if (head.readUInt32BE(56) > 1) throw new Error('only UTF-8 databases are supported');

  const pages = new Map();
  /** Fetch the pages that are not cached yet, merging neighbours into large range requests. */
  async function load(nums) {
    const need = [...new Set(nums)].filter((n) => !pages.has(n)).sort((a, b) => a - b);
    const runs = [];
    for (const n of need) {
      const last = runs[runs.length - 1];
      if (last && n - last.to <= maxGapPages && (n - last.from + 1) * pageSize <= maxRunBytes) last.to = n;
      else runs.push({ from: n, to: n });
    }
    let i = 0;
    const worker = async () => {
      while (i < runs.length) {
        const { from, to } = runs[i++];
        const buf = await range((from - 1) * pageSize, to * pageSize - 1);
        for (let n = from; n <= to; n++) if (!pages.has(n)) pages.set(n, buf.subarray((n - from) * pageSize, (n - from + 1) * pageSize));
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, runs.length) }, worker));
  }

  const varint = (b, o) => {
    let v = 0;
    for (let i = 0; i < 8; i++) {
      const c = b[o + i];
      v = v * 128 + (c & 0x7f);
      if (c < 0x80) return [v, i + 1];
    }
    return [v * 256 + b[o + 8], 9];
  };

  function decodeRecord(p) {
    const [hdrLen, n0] = varint(p, 0);
    const types = [];
    for (let o = n0; o < hdrLen; ) {
      const [t, n] = varint(p, o);
      types.push(t);
      o += n;
    }
    const out = [];
    let o = hdrLen;
    for (const t of types) {
      if (t === 0) out.push(null);
      else if (t >= 1 && t <= 6) {
        const len = [0, 1, 2, 3, 4, 6, 8][t];
        out.push(len === 8 ? Number(p.readBigInt64BE(o)) : p.readIntBE(o, len));
        o += len;
      } else if (t === 7) { out.push(p.readDoubleBE(o)); o += 8; }
      else if (t === 8) out.push(0);
      else if (t === 9) out.push(1);
      else if (t >= 12) {
        const len = t % 2 === 0 ? (t - 12) / 2 : (t - 13) / 2;
        out.push(t % 2 === 0 ? Buffer.from(p.subarray(o, o + len)) : p.toString('utf8', o, o + len));
        o += len;
      } else throw new Error(`unknown serial type ${t}`);
    }
    return out;
  }

  /** All rows of the table b-tree rooted at `root` as [rowid, values[]]. */
  async function scan(root) {
    const leaves = [];
    for (let level = [root]; level.length; ) {
      await load(level);
      const next = [];
      for (const n of level) {
        const pg = pages.get(n);
        const h = n === 1 ? 100 : 0;
        const type = pg[h];
        const cells = pg.readUInt16BE(h + 3);
        if (type === 0x05) {
          for (let c = 0; c < cells; c++) next.push(pg.readUInt32BE(pg.readUInt16BE(h + 12 + 2 * c)));
          next.push(pg.readUInt32BE(h + 8));
        } else if (type === 0x0d) leaves.push(n);
        else throw new Error(`page ${n}: unexpected b-tree page type ${type}`);
      }
      level = next;
    }
    const X = usable - 35;
    const M = Math.floor(((usable - 12) * 32) / 255) - 23;
    const rows = [];
    const pending = []; // records that continue on overflow pages
    for (const n of leaves) {
      const pg = pages.get(n);
      const h = n === 1 ? 100 : 0;
      const cells = pg.readUInt16BE(h + 3);
      for (let c = 0; c < cells; c++) {
        let o = pg.readUInt16BE(h + 8 + 2 * c);
        const [size, a] = varint(pg, o); o += a;
        const [rowid, b] = varint(pg, o); o += b;
        if (size <= X) { rows.push([rowid, pg.subarray(o, o + size)]); continue; }
        const K = M + ((size - M) % (usable - 4));
        const local = K <= X ? K : M;
        const row = [rowid, null];
        rows.push(row);
        pending.push({ row, size, parts: [pg.subarray(o, o + local)], got: local, next: pg.readUInt32BE(o + local) });
      }
    }
    while (pending.some((p) => p.next)) {
      const open = pending.filter((p) => p.next);
      await load(open.map((p) => p.next));
      for (const p of open) {
        const pg = pages.get(p.next);
        const take = Math.min(p.size - p.got, usable - 4);
        p.parts.push(pg.subarray(4, 4 + take));
        p.got += take;
        p.next = p.got < p.size ? pg.readUInt32BE(0) : 0;
      }
    }
    for (const p of pending) p.row[1] = Buffer.concat(p.parts);
    return rows.map(([rowid, payload]) => [rowid, decodeRecord(payload)]);
  }

  let schema;
  async function tables() {
    if (!schema) {
      schema = (await scan(1))
        .map(([, [type, name, , rootpage, sql]]) => ({ type, name, rootpage, sql }))
        .filter((t) => t.type === 'table')
        .map((t) => ({ ...t, columns: columnsOf(t.sql ?? '') }));
    }
    return schema;
  }

  async function readTable(name, { columns } = {}) {
    const t = (await tables()).find((x) => x.name === name);
    if (!t) throw new Error(`table ${name} not found`);
    const before = { requests, bytesIn };
    const rows = await scan(t.rootpage);
    const pick = columns ? new Set(columns) : null;
    const out = rows.map(([rowid, vals]) => {
      const o = {};
      t.columns.forEach((c, i) => {
        if (pick && !pick.has(c.name)) return;
        // an INTEGER PRIMARY KEY column is stored as NULL – its value is the rowid
        o[c.name] = c.rowid ? rowid : vals[i] ?? null;
      });
      return o;
    });
    log(`${name}: ${out.length} rows (${requests - before.requests} requests, ${((bytesIn - before.bytesIn) / 1e6).toFixed(1)} MB)`);
    return out;
  }

  return { tables, readTable, pageSize, stats: () => ({ requests, bytesIn }) };
}

/** Column names (and which one is the rowid alias) from a CREATE TABLE statement. */
function columnsOf(sql) {
  const body = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')'));
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts
    .map((p) => p.trim())
    .filter((p) => p && !/^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|CHECK|FOREIGN\s+KEY)\b/i.test(p))
    .map((p) => {
      const m = p.match(/^(?:"((?:[^"]|"")+)"|`([^`]+)`|\[([^\]]+)\]|(\S+))\s*(.*)$/s);
      const name = (m[1]?.replace(/""/g, '"') ?? m[2] ?? m[3] ?? m[4]);
      return { name, rowid: /^INTEGER\s+PRIMARY\s+KEY/i.test(m[5] ?? '') };
    });
}

/** [lon, lat] of a GeoPackage point geometry blob (null for anything else). */
export function gpkgPoint(blob) {
  if (!Buffer.isBuffer(blob) || blob.length < 8 || blob[0] !== 0x47 || blob[1] !== 0x50) return null;
  const flags = blob[3];
  const env = [0, 32, 48, 48, 64][(flags >> 1) & 7] ?? 0;
  const o = 8 + env;
  const le = blob[o] === 1;
  const type = (le ? blob.readUInt32LE(o + 1) : blob.readUInt32BE(o + 1)) & 0xffff;
  if (type % 1000 !== 1) return null;
  const x = le ? blob.readDoubleLE(o + 5) : blob.readDoubleBE(o + 5);
  const y = le ? blob.readDoubleLE(o + 13) : blob.readDoubleBE(o + 13);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}
