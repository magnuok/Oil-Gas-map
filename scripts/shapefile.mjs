/**
 * Minimal ESRI shapefile reader (.shp geometry + .dbf attributes) and the coordinate conversions the
 * national datasets need: UTM (any ellipsoid) → geographic, and ED50 → WGS84 (3-parameter shift,
 * good to a few metres in the North Sea).
 *
 *   const features = readShapefile('/path/Fields.shp', { project: utmToWgs84({ zone: 31, datum: 'ED50' }) });
 */
import { existsSync, readFileSync } from 'node:fs';

// ---- dbf ------------------------------------------------------------------------------------

export function readDbf(buf, encoding = 'latin1') {
  const n = buf.readUInt32LE(4), headerLen = buf.readUInt16LE(8), recLen = buf.readUInt16LE(10);
  const fields = [];
  for (let o = 32; buf[o] !== 0x0d; o += 32) {
    fields.push({ name: buf.toString('latin1', o, o + 11).replace(/\0.*$/, ''), type: String.fromCharCode(buf[o + 11]), len: buf[o + 16] });
  }
  const rows = [];
  for (let i = 0; i < n; i++) {
    const at = headerLen + i * recLen;
    if (buf[at] === 0x2a) { rows.push(null); continue; } // deleted
    let p = at + 1;
    const row = {};
    for (const f of fields) {
      const raw = buf.toString(encoding, p, p + f.len).trim();
      p += f.len;
      row[f.name] = raw === '' ? null : f.type === 'N' || f.type === 'F' ? Number(raw) : raw;
    }
    rows.push(row);
  }
  return rows;
}

// ---- shp ------------------------------------------------------------------------------------

function readShp(buf, project) {
  const out = [];
  let o = 100;
  while (o + 8 <= buf.length) {
    const len = buf.readInt32BE(o + 4) * 2;
    const c = o + 8;
    const type = buf.readInt32LE(c);
    let geometry = null;
    if ([1, 11, 21].includes(type)) {
      geometry = { type: 'Point', coordinates: project([buf.readDoubleLE(c + 4), buf.readDoubleLE(c + 12)]) };
    } else if ([3, 5, 13, 15, 23, 25].includes(type)) {
      const nParts = buf.readInt32LE(c + 36), nPoints = buf.readInt32LE(c + 40);
      const parts = Array.from({ length: nParts }, (_, i) => buf.readInt32LE(c + 44 + 4 * i));
      const pts = Array.from({ length: nPoints }, (_, i) => project([buf.readDoubleLE(c + 44 + 4 * nParts + 16 * i), buf.readDoubleLE(c + 44 + 4 * nParts + 16 * i + 8)]));
      const rings = parts.map((s, i) => pts.slice(s, parts[i + 1] ?? nPoints));
      if (type % 10 === 3) geometry = rings.length === 1 ? { type: 'LineString', coordinates: rings[0] } : { type: 'MultiLineString', coordinates: rings };
      else {
        // shapefile outer rings are clockwise, holes counter-clockwise; GeoJSON wants the reverse
        const signed = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a; };
        const polys = [];
        for (const r of rings) {
          if (r.length < 4) continue;
          if (signed(r) < 0 || !polys.length) polys.push([r.slice().reverse()]);
          else polys[polys.length - 1].push(r.slice().reverse());
        }
        if (polys.length) geometry = polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
      }
    }
    out.push(geometry);
    o = c + len;
  }
  return out;
}

/** Features of a shapefile: [{ geometry (GeoJSON, projected), properties (dbf row) }]. */
export function readShapefile(shpPath, { project = (p) => p, encoding } = {}) {
  const geoms = readShp(readFileSync(shpPath), project);
  // the .cpg file names the attribute encoding (often UTF-8); default to Latin-1
  const cpg = shpPath.replace(/\.shp$/i, '.cpg');
  const enc = encoding ?? (existsSync(cpg) && /utf-?8/i.test(readFileSync(cpg, 'latin1')) ? 'utf8' : 'latin1');
  const rows = readDbf(readFileSync(shpPath.replace(/\.shp$/i, '.dbf')), enc);
  return geoms.map((geometry, i) => ({ geometry, properties: rows[i] })).filter((f) => f.properties);
}

// ---- projections -------------------------------------------------------------------------------

const ELLIPSOIDS = { intl1924: { a: 6378388, f: 1 / 297 }, wgs84: { a: 6378137, f: 1 / 298.257223563 }, grs80: { a: 6378137, f: 1 / 298.257222101 } };
/** Datum → [ellipsoid, shift to WGS84 in metres (dx, dy, dz)] */
const DATUMS = { ED50: ['intl1924', [-87, -98, -121]], WGS84: ['wgs84', [0, 0, 0]], ETRS89: ['grs80', [0, 0, 0]] };

/** Inverse transverse Mercator (Snyder, USGS PP 1395) → [lon, lat] in degrees on the given ellipsoid. */
function utmInverse(x, y, zone, { a, f }, south = false) {
  const k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const lon0 = ((zone - 1) * 6 - 180 + 3) * (Math.PI / 180);
  const M = (south ? y - 10000000 : y) / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu)
    + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const C1 = ep2 * Math.cos(phi1) ** 2, T1 = Math.tan(phi1) ** 2;
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2), R1 = (a * (1 - e2)) / (1 - e2 * Math.sin(phi1) ** 2) ** 1.5;
  const D = (x - 500000) / (N1 * k0);
  const lat = phi1 - ((N1 * Math.tan(phi1)) / R1) * (D ** 2 / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4) / 24
    + ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6) / 720);
  const lon = lon0 + (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5) / 120) / Math.cos(phi1);
  return [(lon * 180) / Math.PI, (lat * 180) / Math.PI];
}

/** Geographic coordinates on one datum → WGS84 via geocentric coordinates and a 3-parameter shift. */
export function toWgs84([lon, lat], datum = 'ED50') {
  const [ell, [dx, dy, dz]] = DATUMS[datum];
  if (!dx && !dy && !dz) return [lon, lat];
  const { a, f } = ELLIPSOIDS[ell], e2 = f * (2 - f);
  const φ = (lat * Math.PI) / 180, λ = (lon * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(φ) ** 2);
  const X = N * Math.cos(φ) * Math.cos(λ) + dx, Y = N * Math.cos(φ) * Math.sin(λ) + dy, Z = N * (1 - e2) * Math.sin(φ) + dz;
  const w = ELLIPSOIDS.wgs84, we2 = w.f * (2 - w.f);
  const p = Math.hypot(X, Y);
  let φ2 = Math.atan2(Z, p * (1 - we2));
  for (let i = 0; i < 5; i++) {
    const N2 = w.a / Math.sqrt(1 - we2 * Math.sin(φ2) ** 2);
    φ2 = Math.atan2(Z + we2 * N2 * Math.sin(φ2), p);
  }
  return [(Math.atan2(Y, X) * 180) / Math.PI, (φ2 * 180) / Math.PI];
}

/** Projector for shapefiles in UTM: utmToWgs84({ zone: 31, datum: 'ED50' }) → ([x, y]) → [lon, lat] (WGS84) */
export const utmToWgs84 = ({ zone, datum = 'WGS84', south = false }) => {
  const ell = ELLIPSOIDS[DATUMS[datum][0]];
  return ([x, y]) => toWgs84(utmInverse(x, y, zone, ell, south), datum).map((v) => Math.round(v * 1e6) / 1e6);
};
