/**
 * Shared helpers for the per-region fetch scripts (scripts/fetch-*.mjs).
 * Every region writes the same normalised files to public/data/<region>/ – see src/types.ts.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const makeLog = (tag) => (...a) => console.log(`[${tag}]`, ...a);

/**
 * Where snapshots are written. Defaults to public/data; scripts/build.mjs points it at a staging
 * directory (DATA_OUT) and swaps the finished snapshot into place atomically.
 */
export const dataDir = (...segments) => path.resolve(process.env.DATA_OUT ?? 'public/data', ...segments);

/** True when the module at `metaUrl` is the script being executed (not imported by build.mjs). */
export const isMain = (metaUrl) => !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(metaUrl);

/** Run a script's main() when executed directly; exit non-zero on failure. */
export function runIfMain(metaUrl, main) {
  if (!isMain(metaUrl)) return;
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

export async function getJson(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (j.error) throw new Error(JSON.stringify(j.error));
      return j;
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await new Promise((res) => setTimeout(res, 1000 * i));
    }
  }
}

/**
 * Query an ArcGIS FeatureServer layer/table with pagination.
 * Returns GeoJSON features (geometry=true) or plain attribute rows (geometry=false).
 */
export async function arcgisQuery(layerUrl, { outFields = '*', where = '1=1', geometry = true, page = 2000, orderBy = 'OBJECTID', extra = {}, log } = {}) {
  const all = [];
  for (let offset = 0; ; offset += page) {
    const params = new URLSearchParams({
      where,
      outFields,
      returnGeometry: String(geometry),
      resultOffset: String(offset),
      resultRecordCount: String(page),
      orderByFields: orderBy,
      f: geometry ? 'geojson' : 'json',
      ...extra,
    });
    const j = await getJson(`${layerUrl}/query?${params}`);
    const feats = geometry ? j.features : j.features.map((f) => f.attributes);
    all.push(...feats);
    const more = geometry ? j.properties?.exceededTransferLimit ?? feats.length === page : j.exceededTransferLimit;
    if (!more || feats.length === 0) break;
  }
  log?.(`${layerUrl.split('/services/')[1] ?? layerUrl}: ${all.length} records`);
  return all;
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export const iso = (ms) => (ms == null ? null : new Date(ms).toISOString().slice(0, 10));
export const num = (v) => (v == null || v === '' ? null : Number(v));
export const round = (v, d = 3) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
/** Approximate spherical surface area of a polygon/multipolygon, in km². */
export function areaKm2(geometry) {
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)) return null;
  const earthRadiusKm = 6371.0088;
  const ringArea = (ring) => {
    let sum = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const [lon1, lat1] = ring[i], [lon2, lat2] = ring[i + 1];
      let deltaLon = (lon2 - lon1) * Math.PI / 180;
      if (deltaLon > Math.PI) deltaLon -= 2 * Math.PI;
      else if (deltaLon < -Math.PI) deltaLon += 2 * Math.PI;
      sum += deltaLon * (2 + Math.sin(lat1 * Math.PI / 180) + Math.sin(lat2 * Math.PI / 180));
    }
    return Math.abs(sum) * earthRadiusKm ** 2 / 2;
  };
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const area = polygons.reduce(
    (total, rings) => total + Math.max(0, ringArea(rings[0]) - rings.slice(1).reduce((holes, ring) => holes + ringArea(ring), 0)),
    0,
  );
  return round(area, 2);
}
export const titleCase = (s) =>
  s == null ? null : s.toLowerCase().replace(/(^|[\s\-/(])([a-zæøå])/g, (m, p, c) => p + c.toUpperCase());
export const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

export function shortName(n = '') {
  return n
    .replace(/\b(Norge|Norway|Norsk|Skandinavia|Energy|Upstream|Exploration|Petroleum|E&P|EP)\b/gi, ' ')
    .replace(/\b(AS|ASA|A\/S|AB|Ltd|Limited|GmbH|plc)\b\.?/gi, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || n;
}

export function group(rows, key) {
  const m = new Map();
  for (const r of rows) {
    const k = String(r[key]);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

// ---- GeoJSON ----------------------------------------------------------------

/** Round coordinates to ~1 m to keep files small. */
export function roundCoords(c) {
  return typeof c[0] === 'number' ? [round(c[0], 5), round(c[1], 5)] : c.map(roundCoords);
}
export const feature = (geometry, properties) => ({
  type: 'Feature',
  geometry: geometry && { ...geometry, coordinates: roundCoords(geometry.coordinates) },
  properties,
});
export const fc = (features) => ({ type: 'FeatureCollection', features });

/** Point inside the largest polygon (centroid of its outer ring, nudged inside if needed). */
export function labelPoint(g) {
  if (g.type === 'Point') return g.coordinates;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let best = null, bestA = -1;
  for (const poly of polys) {
    const a = Math.abs(ringArea(poly[0]));
    if (a > bestA) { bestA = a; best = poly; }
  }
  const ring = best[0];
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * f;
    y += (ring[j][1] + ring[i][1]) * f;
    a += f;
  }
  const c = a ? [x / (3 * a), y / (3 * a)] : ring[0];
  if (pointInRing(c, ring)) return c;
  // fallback: middle vertex pair midpoint that lies inside
  for (let i = 0; i < ring.length; i++) {
    const k = (i + Math.floor(ring.length / 2)) % ring.length;
    const m = [(ring[i][0] + ring[k][0]) / 2, (ring[i][1] + ring[k][1]) / 2];
    if (pointInRing(m, ring)) return m;
  }
  return ring[0];
}
export function ringArea(r) {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return s / 2;
}
export function pointInRing([x, y], r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** True if the point lies inside a Polygon/MultiPolygon (outer rings only). */
export function pointInGeometry(pt, g) {
  if (!g) return false;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((poly) => pointInRing(pt, poly[0]));
}
/** Approximate distance in km between two lng/lat points. */
export function distKm([x1, y1], [x2, y2]) {
  const dy = (y2 - y1) * 111.2;
  const dx = (x2 - x1) * 111.2 * Math.cos((((y1 + y2) / 2) * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

// ---- Production -------------------------------------------------------------

/** Store production as column arrays to keep detail files small. */
export function compactProduction(arr) {
  if (!arr.length) return null;
  const cols = { t: [], oil: [], gas: [], ngl: [], cond: [], oe: [], water: [] };
  for (const p of arr) {
    cols.t.push(`${p.y}-${String(p.m).padStart(2, '0')}`);
    for (const k of ['oil', 'gas', 'ngl', 'cond', 'oe', 'water']) cols[k].push(round(p[k], 5));
  }
  return cols;
}

export const monthIndex = (y, m) => y * 12 + (m - 1);

/** Sum of the last 12 months (up to `latestIdx`) for one field's monthly rows. */
export function last12Of(arr, latestIdx) {
  const s = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
  for (const p of arr ?? []) {
    if (latestIdx - monthIndex(p.y, p.m) < 12) for (const k in s) s[k] += p[k] ?? 0;
  }
  for (const k in s) s[k] = round(s[k], 4);
  return s;
}

/** Region-wide yearly totals from a Map<id, monthly rows>. */
export function yearlyTotals(prodById) {
  const yearly = new Map();
  for (const arr of prodById.values()) {
    for (const p of arr) {
      if (!yearly.has(p.y)) yearly.set(p.y, { y: p.y, oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0, months: new Set() });
      const s = yearly.get(p.y);
      for (const k of ['oil', 'gas', 'ngl', 'cond', 'oe']) s[k] += p[k] ?? 0;
      s.months.add(p.m);
    }
  }
  return [...yearly.values()]
    .sort((a, b) => a.y - b.y)
    .map(({ months, ...s }) => ({ ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'y' ? v : round(v, 3)])), partial: months.size < 12, months: months.size }));
}

/**
 * Companies: equity & operated production. Equity production = Σ field production × current
 * licence share; historic series use today's ownership.
 * `fields`: [{ id, name, npdid, operator, oe12, remainingOe, hc, licensees: [{company, share}], monthly: [{y, oe}] }]
 */
export function buildCompanies(fields, { cutoff, note }) {
  const companies = new Map();
  const co = (name) => {
    if (!companies.has(name)) {
      companies.set(name, { name, short: shortName(name), equity12: 0, operated12: 0, remainingNet: 0, fields: [], yearly: new Map() });
    }
    return companies.get(name);
  };
  for (const f of fields) {
    const yearlyField = new Map();
    for (const x of f.monthly ?? []) yearlyField.set(x.y, (yearlyField.get(x.y) ?? 0) + (x.oe ?? 0));
    for (const l of f.licensees ?? []) {
      if (!l.company) continue;
      const c = co(l.company);
      const share = (l.share ?? 0) / 100;
      c.equity12 += f.oe12 * share;
      c.remainingNet += (f.remainingOe ?? 0) * share;
      c.fields.push({ id: f.id, name: f.name, share: round(l.share, 3), operator: f.operator === l.company, oe12: f.oe12, hc: f.hc });
      for (const [y, v] of yearlyField) c.yearly.set(y, (c.yearly.get(y) ?? 0) + v * share);
    }
    if (f.operator) co(f.operator).operated12 += f.oe12;
  }
  const list = [...companies.values()]
    .map((c) => ({
      ...c,
      id: slug(c.name),
      equity12: round(c.equity12, 4),
      operated12: round(c.operated12, 4),
      remainingNet: round(c.remainingNet, 3),
      operatedFields: c.fields.filter((x) => x.operator).length,
      fields: c.fields.sort((a, b) => b.oe12 * b.share - a.oe12 * a.share),
      yearly: [...c.yearly.entries()].sort((a, b) => a[0] - b[0]).map(([y, v]) => ({ y, oe: round(v, 4) })),
    }))
    .sort((a, b) => b.equity12 - a.equity12);
  return { cutoff, note, companies: list };
}

/** Field label points (for production bubbles) from field polygons. */
export function fieldPoints(fieldFeatures) {
  return fc(
    fieldFeatures
      .filter((f) => f.geometry)
      .map((f) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: roundCoords(labelPoint(f.geometry)) },
        properties: {
          id: f.properties.id,
          name: f.properties.name,
          hc: f.properties.hc,
          status: f.properties.status,
          oe12: f.properties.oe12,
          areaKm2: f.properties.areaKm2,
          operator: f.properties.operator,
        },
      })),
  );
}

/** Sodir facility kind → UI category (see FACILITY_LABELS in src/config/colors.ts). */
export function facilityCategory(kind = '') {
  const k = kind.toUpperCase();
  if (/FPSO|FSU|VESSEL|MOPUSTOR/.test(k)) return 'ship';
  if (/SPAR|SEMISUB|TLP/.test(k)) return 'floater';
  if (/JACKET|CONDEEP|CONCRETE|MONOTOWER|JACK-UP|DORIS/.test(k)) return 'fixed';
  if (/TEMPLATE|SUBSEA/.test(k)) return 'subsea';
  if (/ONSHORE/.test(k)) return 'onshore';
  if (/LANDFALL/.test(k)) return 'landfall';
  if (/LOADING/.test(k)) return 'loading';
  if (/WIND/.test(k)) return 'wind';
  return 'other';
}

export const writer = (outDir) => async (file, data) => {
  const p = path.join(outDir, file);
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, JSON.stringify(data));
};
