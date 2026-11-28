/**
 * Minimal .xlsx reader (no dependencies) – enough for the Energy Institute workbook:
 * shared strings, inline strings and numeric cells. Returns sheets as arrays of rows.
 */
import { inflateRawSync } from 'node:zlib';

/** Reads the central directory of a zip buffer → Map<name, () => Buffer>. */
export function zipEntries(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10), cdOff = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let o = cdOff, i = 0; i < count; i++) {
    const method = buf.readUInt16LE(o + 10), csize = buf.readUInt32LE(o + 20), usize = buf.readUInt32LE(o + 24);
    const nameLen = buf.readUInt16LE(o + 28), extraLen = buf.readUInt16LE(o + 30), commLen = buf.readUInt16LE(o + 32);
    const lho = buf.readUInt32LE(o + 42);
    const name = buf.toString('utf8', o + 46, o + 46 + nameLen);
    entries.set(name, () => {
      const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
      return method === 8 ? inflateRawSync(buf.subarray(start, start + csize)) : buf.subarray(start, start + usize);
    });
    o += 46 + nameLen + extraLen + commLen;
  }
  return entries;
}

const unescape = (s) =>
  s.replace(/&(lt|gt|amp|quot|apos|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'amp') return '&';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  });
/** Concatenates all <t> runs in a shared/inline string item. */
const textOf = (xml) => unescape([...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(''));
const colIndex = (ref) => {
  let n = 0;
  for (const ch of ref) {
    if (ch < 'A' || ch > 'Z') break;
    n = n * 26 + ch.charCodeAt(0) - 64;
  }
  return n - 1;
};

/** Parses an .xlsx buffer. Returns Map<sheetName, rows[][]> where cells are string | number | null. */
export function readXlsx(buf, { sheets: wanted } = {}) {
  const zip = zipEntries(buf);
  const read = (name) => {
    const entry = zip.get(name);
    if (!entry) throw new Error(`${name} missing from workbook`);
    return entry().toString('utf8');
  };
  const sharedStrings = zip.has('xl/sharedStrings.xml')
    ? [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]))
    : [];
  const rels = new Map(
    [...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map((m) => {
      const id = m[0].match(/\bId="([^"]+)"/)[1];
      const target = m[0].match(/\bTarget="([^"]+)"/)[1];
      return [id, target.startsWith('/') ? target.slice(1) : `xl/${target}`];
    }),
  );
  const out = new Map();
  for (const m of read('xl/workbook.xml').matchAll(/<sheet\s[^>]*>/g)) {
    const name = unescape(m[0].match(/\bname="([^"]*)"/)[1]);
    if (wanted && !wanted(name)) continue;
    const rid = m[0].match(/\br:id="([^"]+)"/)[1];
    const rows = [];
    for (const r of read(rels.get(rid)).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const c of r[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], body = c[2] ?? '';
        const ref = attrs.match(/\br="([A-Z]+)\d+"/)?.[1];
        const type = attrs.match(/\bt="(\w+)"/)?.[1];
        const col = ref ? colIndex(ref) : row.length;
        let value = null;
        if (type === 's') value = sharedStrings[Number(body.match(/<v>([^<]*)<\/v>/)?.[1])] ?? null;
        else if (type === 'inlineStr') value = textOf(body);
        else if (type === 'str' || type === 'e') value = unescape(body.match(/<v>([^<]*)<\/v>/)?.[1] ?? '');
        else {
          const v = body.match(/<v>([^<]*)<\/v>/)?.[1];
          value = v == null || v === '' ? null : type === 'b' ? v === '1' : Number(v);
        }
        while (row.length < col) row.push(null);
        row[col] = value;
      }
      rows.push(row);
    }
    out.set(name, rows);
  }
  return out;
}
