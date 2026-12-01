/**
 * Minimal PMTiles v3 writer (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md):
 * gzip-compressed tiles, clustered (ordered by tile id), root directory + leaf directories when the
 * root would not fit in the first 16 KiB. Read back with the `pmtiles` package (the app's protocol).
 *
 *   const w = new PMTilesWriter();
 *   w.addTile(z, x, y, gzippedMvtBuffer);      // any order
 *   await w.write('atlas.pmtiles', { metadata, minZoom, maxZoom, bounds, center });
 */
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { zxyToTileId } from 'pmtiles';

// tile ids (Hilbert order) exactly as the reader computes them
export { zxyToTileId };

function pushVarint(out, v) {
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80);
    v = Math.floor(v / 0x80);
  }
  out.push(v);
}

/** Serialised + gzipped directory for entries [{tileId, offset, length, runLength}] sorted by tileId. */
function directory(entries) {
  const b = [];
  pushVarint(b, entries.length);
  let last = 0;
  for (const e of entries) { pushVarint(b, e.tileId - last); last = e.tileId; }
  for (const e of entries) pushVarint(b, e.runLength);
  for (const e of entries) pushVarint(b, e.length);
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    pushVarint(b, i > 0 && e.offset === prev.offset + prev.length ? 0 : e.offset + 1);
  });
  return gzipSync(Buffer.from(b));
}

export class PMTilesWriter {
  tiles = new Map(); // tileId → gzipped tile

  addTile(z, x, y, data) {
    this.tiles.set(zxyToTileId(z, x, y), data);
  }

  async write(file, { metadata = {}, minZoom, maxZoom, bounds = [-180, -85, 180, 85], center }) {
    const ids = [...this.tiles.keys()].sort((a, b) => a - b);
    // tile data – identical tiles (e.g. empty-ish ocean tiles) are stored once
    const parts = [];
    const byHash = new Map();
    const entries = [];
    let offset = 0;
    for (const id of ids) {
      const data = this.tiles.get(id);
      const h = data.length < 4096 ? data.toString('base64') : null;
      let at = h != null ? byHash.get(h) : undefined;
      if (!at) {
        at = { offset, length: data.length };
        if (h != null) byHash.set(h, at);
        parts.push(data);
        offset += data.length;
      }
      const prev = entries[entries.length - 1];
      if (prev && prev.tileId + prev.runLength === id && prev.offset === at.offset && prev.length === at.length) prev.runLength++;
      else entries.push({ tileId: id, offset: at.offset, length: at.length, runLength: 1 });
    }
    const tileData = Buffer.concat(parts);

    // root directory, or root → leaf directories when it does not fit next to the header
    let root = directory(entries);
    let leaves = Buffer.alloc(0);
    if (root.length > 16384 - 127) {
      for (let size = 4096; ; size *= 2) {
        const leafParts = [];
        const rootEntries = [];
        let leafOffset = 0;
        for (let i = 0; i < entries.length; i += size) {
          const chunk = entries.slice(i, i + size);
          const d = directory(chunk);
          rootEntries.push({ tileId: chunk[0].tileId, offset: leafOffset, length: d.length, runLength: 0 });
          leafParts.push(d);
          leafOffset += d.length;
        }
        root = directory(rootEntries);
        leaves = Buffer.concat(leafParts);
        if (root.length <= 16384 - 127) break;
      }
    }
    const meta = gzipSync(Buffer.from(JSON.stringify(metadata)));

    const h = Buffer.alloc(127);
    h.write('PMTiles', 0, 'latin1');
    h.writeUInt8(3, 7);
    const rootOffset = 127;
    const metaOffset = rootOffset + root.length;
    const leafOffset = metaOffset + meta.length;
    const dataOffset = leafOffset + leaves.length;
    const u64 = (v, at) => h.writeBigUInt64LE(BigInt(v), at);
    u64(rootOffset, 8); u64(root.length, 16);
    u64(metaOffset, 24); u64(meta.length, 32);
    u64(leafOffset, 40); u64(leaves.length, 48);
    u64(dataOffset, 56); u64(tileData.length, 64);
    u64(ids.length, 72); // addressed tiles
    u64(entries.length, 80); // tile entries
    u64(parts.length, 88); // tile contents
    h.writeUInt8(1, 96); // clustered
    h.writeUInt8(2, 97); // internal compression: gzip
    h.writeUInt8(2, 98); // tile compression: gzip
    h.writeUInt8(1, 99); // tile type: MVT
    h.writeUInt8(minZoom, 100);
    h.writeUInt8(maxZoom, 101);
    const e7 = (v) => Math.round(v * 1e7);
    h.writeInt32LE(e7(bounds[0]), 102); h.writeInt32LE(e7(bounds[1]), 106);
    h.writeInt32LE(e7(bounds[2]), 110); h.writeInt32LE(e7(bounds[3]), 114);
    const c = center ?? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, minZoom];
    h.writeUInt8(c[2], 118);
    h.writeInt32LE(e7(c[0]), 119); h.writeInt32LE(e7(c[1]), 123);

    await writeFile(file, Buffer.concat([h, root, meta, leaves, tileData]));
    return { bytes: 127 + root.length + meta.length + leaves.length + tileData.length, tiles: ids.length, contents: parts.length, leafDirs: leaves.length > 0 };
  }
}
