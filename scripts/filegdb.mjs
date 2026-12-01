/**
 * Minimal reader for Esri File Geodatabase tables (.gdb folders, "OpenFileGDB" format), enough for the
 * BOEM mapping files (blocks, platforms, pipelines): table catalog, field descriptors, rows, and point /
 * polyline / polygon geometries. Format notes: GDAL's OpenFileGDB documentation
 * (https://github.com/rouault/dump_gdbtable/wiki/FGDB-Spec).
 *
 *   const gdb = await openFileGdb('/path/Pipelines.gdb');
 *   gdb.tables()                       // ['Pipelines', …]
 *   const { fields, rows, srs } = gdb.read('Pipelines');   // rows: [{ attr…, geometry: GeoJSON | null }]
 *
 * Coordinates are returned as stored (`srs` = the layer's WKT); callers reproject if needed.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const FT = { INT16: 0, INT32: 1, FLOAT32: 2, FLOAT64: 3, STRING: 4, DATETIME: 5, OBJECTID: 6, GEOMETRY: 7, BINARY: 8, RASTER: 9, GUID: 10, GLOBALID: 11, XML: 12, INT64: 13, DATE: 14, TIME: 15, DATETIMEOFFSET: 16 };

class Cursor {
  constructor(buf, pos = 0) { this.b = buf; this.p = pos; }
  u8() { return this.b[this.p++]; }
  u16() { const v = this.b.readUInt16LE(this.p); this.p += 2; return v; }
  i16() { const v = this.b.readInt16LE(this.p); this.p += 2; return v; }
  u32() { const v = this.b.readUInt32LE(this.p); this.p += 4; return v; }
  i32() { const v = this.b.readInt32LE(this.p); this.p += 4; return v; }
  f32() { const v = this.b.readFloatLE(this.p); this.p += 4; return v; }
  f64() { const v = this.b.readDoubleLE(this.p); this.p += 8; return v; }
  i64() { const v = Number(this.b.readBigInt64LE(this.p)); this.p += 8; return v; }
  utf16(nChars) { const s = this.b.toString('utf16le', this.p, this.p + nChars * 2); this.p += nChars * 2; return s; }
  bytes(n) { const v = this.b.subarray(this.p, this.p + n); this.p += n; return v; }
  /** unsigned LEB128 */
  varuint() {
    let v = 0, mul = 1, c;
    do { c = this.b[this.p++]; v += (c & 0x7f) * mul; mul *= 128; } while (c & 0x80);
    return v;
  }
  /** FileGDB signed varint: first byte = continuation bit, sign bit, 6 value bits; then 7 bits per byte */
  varint() {
    let c = this.b[this.p++];
    const neg = c & 0x40;
    let v = c & 0x3f, mul = 64;
    while (c & 0x80) { c = this.b[this.p++]; v += (c & 0x7f) * mul; mul *= 128; }
    return neg ? -v : v;
  }
}

function readFields(buf) {
  const c = new Cursor(buf, 32);
  const descOffset = Number(buf.readBigUInt64LE(32));
  c.p = descOffset;
  c.u32(); // header size
  const version = c.u32();
  const layerFlags = c.u32();
  const n = c.u16();
  const fields = [];
  let geomInfo = null;
  for (let i = 0; i < n; i++) {
    const name = c.utf16(c.u8());
    const alias = c.utf16(c.u8());
    const type = c.u8();
    const f = { name, alias, type, nullable: false };
    if (type === FT.OBJECTID) { c.u8(); c.u8(); }
    else if (type === FT.STRING) {
      c.u32();
      const flag = c.u8();
      f.nullable = !!(flag & 1);
      if (flag & 4) { const len = c.varuint(); c.p += len; } // (c.p += c.varuint() would lose the read)
    } else if (type === FT.GEOMETRY) {
      c.u8();
      const flag = c.u8();
      f.nullable = !!(flag & 1);
      const wktLen = c.u16();
      const srs = c.b.toString('utf16le', c.p, c.p + wktLen);
      c.p += wktLen;
      const gflags = c.u8();
      const hasM = !!(gflags & 2), hasZ = !!(gflags & 4);
      const g = { srs, hasM, hasZ };
      g.xorig = c.f64(); g.yorig = c.f64(); g.xyscale = c.f64();
      if (hasM) { g.morig = c.f64(); g.mscale = c.f64(); }
      if (hasZ) { g.zorig = c.f64(); g.zscale = c.f64(); }
      c.f64(); // xy tolerance
      if (hasM) c.f64();
      if (hasZ) c.f64();
      g.extent = [c.f64(), c.f64(), c.f64(), c.f64()];
      // then (z/m extents in some versions), a 0 byte, int32 grid count and the grid sizes – find them
      for (let skip = 0; skip <= 32; skip += 8) {
        const at = c.p + skip;
        const nGrid = buf.readInt32LE(at + 1);
        if (buf[at] === 0 && nGrid >= 1 && nGrid <= 3) {
          const sizes = Array.from({ length: nGrid }, (_, k) => buf.readDoubleLE(at + 5 + 8 * k));
          if (sizes.every((s) => s >= 0 && s < 1e12)) { c.p = at + 5 + 8 * nGrid; break; }
        }
        if (skip === 32) throw new Error('geometry field descriptor not understood');
      }
      geomInfo = g;
      f.geom = g;
    } else if (type === FT.BINARY || type === FT.XML) { c.u8(); f.nullable = !!(c.u8() & 1); }
    else if (type === FT.RASTER) throw new Error('raster fields are not supported');
    else if (type === FT.GUID || type === FT.GLOBALID) { c.u8(); f.nullable = !!(c.u8() & 1); }
    else {
      // int16, int32, float32, float64, datetime, int64, date, time, datetime with offset
      c.u8();
      const flag = c.u8();
      f.nullable = !!(flag & 1);
      if (flag & 4) { const len = c.u8(); c.p += len; }
    }
    fields.push(f);
  }
  return { version, layerFlags, fields, geomInfo };
}

/** Row offsets from the .gdbtablx index (dense layout; 0 = deleted row). */
function rowOffsets(tablx) {
  const nBlocks = tablx.readInt32LE(4);
  const nRows = tablx.readInt32LE(8);
  const size = tablx.readInt32LE(12);
  const offsets = [];
  const n = nBlocks * 1024 >= nRows ? nRows : nRows;
  for (let i = 0; i < n; i++) {
    const at = 16 + i * size;
    if (at + size > tablx.length) break;
    offsets.push(size === 4 ? tablx.readUInt32LE(at) : size === 5 ? tablx.readUInt32LE(at) + tablx[at + 4] * 2 ** 32 : tablx.readUIntLE(at, 6));
  }
  return offsets;
}

const DAY_MS = 86400000;
const EPOCH_1899 = Date.UTC(1899, 11, 30);

function readGeometry(blob, g) {
  const c = new Cursor(blob);
  const t = c.varuint();
  const base = t & 0xff;
  const hasZ = [9, 10, 11, 13, 15, 18, 19, 20].includes(base) || !!(t & 0x80000000);
  const hasM = [11, 13, 15, 18, 20, 21, 23, 25, 28].includes(base) || !!(t & 0x40000000);
  const X = (v) => v / g.xyscale + g.xorig;
  const Y = (v) => v / g.xyscale + g.yorig;
  if ([1, 9, 11, 21, 52].includes(base)) {
    const x = c.varuint(), y = c.varuint();
    if (x === 0) return null;
    return { type: 'Point', coordinates: [X(x - 1), Y(y - 1)] };
  }
  const isLine = [3, 10, 13, 23, 50].includes(base);
  const isPoly = [5, 19, 15, 25, 51].includes(base);
  const isMulti = [8, 18, 20, 28, 53].includes(base);
  if (!isLine && !isPoly && !isMulti) return null;
  const nPoints = c.varuint();
  if (!nPoints) return null;
  const nParts = isMulti ? 1 : c.varuint();
  if (t & 0x20000000) c.varuint(); // number of curves – curves themselves are ignored
  c.varuint(); c.varuint(); c.varuint(); c.varuint(); // bbox
  const counts = [];
  let used = 0;
  for (let i = 0; i < nParts - 1; i++) { const k = c.varuint(); counts.push(k); used += k; }
  counts.push(nPoints - used);
  let x = 0, y = 0;
  const parts = counts.map((k) => {
    const pts = [];
    for (let i = 0; i < k; i++) { x += c.varint(); y += c.varint(); pts.push([X(x), Y(y)]); }
    return pts;
  });
  // Z/M follow all XY values – not needed
  if (isMulti) return { type: 'MultiPoint', coordinates: parts[0] };
  if (isLine) return parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts };
  // polygon rings: outer rings are clockwise in Esri's convention, holes counter-clockwise
  const polys = [];
  for (const ring of parts) {
    if (ring.length < 4) continue;
    let a = 0;
    for (let i = 0; i < ring.length - 1; i++) a += (ring[i + 1][0] - ring[i][0]) * (ring[i + 1][1] + ring[i][1]);
    if (a >= 0 || !polys.length) polys.push([ring.slice().reverse()]); // GeoJSON: outer counter-clockwise
    else polys[polys.length - 1].push(ring.slice().reverse());
  }
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

function readTable(dir, id) {
  const base = path.join(dir, `a${id.toString(16).padStart(8, '0')}`);
  const buf = readFileSync(`${base}.gdbtable`);
  const tablx = readFileSync(`${base}.gdbtablx`);
  const { fields, geomInfo } = readFields(buf);
  const nullableCount = fields.filter((f) => f.nullable).length;
  const rows = [];
  const offsets = rowOffsets(tablx);
  for (let i = 0; i < offsets.length; i++) {
    const off = offsets[i];
    if (!off) continue;
    const size = buf.readInt32LE(off);
    const c = new Cursor(buf.subarray(off + 4, off + 4 + size));
    const nullBytes = c.bytes(Math.ceil(nullableCount / 8));
    let bit = 0;
    const row = { _oid: i + 1 }; // ObjectID = position in the index (deleted rows keep theirs)
    for (const f of fields) {
      if (f.type === FT.OBJECTID) continue;
      if (f.nullable) {
        const isNull = nullBytes[bit >> 3] & (1 << (bit & 7));
        bit++;
        if (isNull) { row[f.name] = null; continue; }
      }
      switch (f.type) {
        case FT.INT16: row[f.name] = c.i16(); break;
        case FT.INT32: row[f.name] = c.i32(); break;
        case FT.FLOAT32: row[f.name] = c.f32(); break;
        case FT.FLOAT64: row[f.name] = c.f64(); break;
        case FT.INT64: row[f.name] = c.i64(); break;
        case FT.STRING: case FT.XML: { const n = c.varuint(); row[f.name] = c.b.toString('utf8', c.p, c.p + n); c.p += n; break; }
        case FT.DATETIME: case FT.DATE: { const d = c.f64(); row[f.name] = new Date(EPOCH_1899 + d * DAY_MS).toISOString().slice(0, 10); break; }
        case FT.TIME: c.f64(); row[f.name] = null; break;
        case FT.DATETIMEOFFSET: c.f64(); c.i16(); row[f.name] = null; break;
        case FT.GUID: case FT.GLOBALID: c.p += 16; break;
        case FT.BINARY: c.p += c.varuint(); break;
        case FT.GEOMETRY: { const n = c.varuint(); row.geometry = readGeometry(c.bytes(n), f.geom); break; }
        default: throw new Error(`field type ${f.type} not supported`);
      }
    }
    rows.push(row);
  }
  return { fields: fields.map((f) => f.name), rows, srs: geomInfo?.srs ?? null };
}

export function openFileGdb(dir) {
  // table 1 is the catalog: names of all tables, in id order
  const catalog = readTable(dir, 1);
  const ids = new Map();
  for (const r of catalog.rows) ids.set(r.Name, r._oid);
  return {
    tables: () => [...ids.keys()].filter((n) => !n.startsWith('GDB_')),
    read(name) {
      const id = ids.get(name);
      if (!id) throw new Error(`table ${name} not found in ${dir} (${[...ids.keys()].join(', ')})`);
      return readTable(dir, id);
    },
  };
}

/** The .gdb folder inside an extracted zip (BOEM zips contain one). */
export function findGdb(root) {
  if (root.endsWith('.gdb')) return root;
  for (const e of readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && e.name.endsWith('.gdb')) return path.join(root, e.name);
  throw new Error(`no .gdb folder in ${root}`);
}
