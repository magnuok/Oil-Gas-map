#!/usr/bin/env node
/**
 * Turns the published snapshots (public/data/<region>/*.geojson + public/data/extra/<id>/<region>.geojson)
 * into what the app actually downloads:
 *
 *   public/data/tiles/atlas.pmtiles        one vector-tile archive with every map layer of every region
 *                                         (source layers: fields, fieldpoints, discoveries, facilities,
 *                                         pipelines, licences, grid, flares). The map fetches only the
 *                                         tiles in view, so a phone loads a few hundred kB whatever the
 *                                         number of regions or sources.
 *   public/data/tiles/wells.pmtiles        wellbores (tens of thousands of points in the North Sea) –
 *                                         only fetched while the Wellbores layer is switched on
 *   public/data/tiles/lookup/<region>.json properties + bounding box of every feature, without geometry –
 *                                         for search, shared links and the detail panel; loaded on demand
 *   public/data/tiles/index.json           version (cache key for the files above), sizes, regions
 *
 * Tiles carry only the properties the map styles, filters and hover texts need (plus `region`, the
 * layer source `src` and `sup` = the layer source that supersedes a feature), keeping them small;
 * the full properties are in the lookup files. Features get a minimum zoom by importance (refineries
 * from zoom 0, compressor stations from 5 …) so low-zoom tiles stay light.
 *
 * Pure JavaScript (geojson-vt + vt-pbf + scripts/pmtiles-writer.mjs) – runs on any OS and in CI.
 * These files are build output, not committed: the deploy workflow and `npm run dev` build them.
 *
 * Usage: node scripts/build-tiles.mjs [--if-missing]
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import geojsonvt from 'geojson-vt';
import vtpbf from 'vt-pbf';
import { PMTilesWriter } from './pmtiles-writer.mjs';
import { SOURCES } from './sources.mjs';
import { isMain, makeLog } from './lib.mjs';

const log = makeLog('tiles');
const DATA = path.resolve('public/data');
const OUT = path.join(DATA, 'tiles');
const MAX_ZOOM = 10; // ~10 m precision at extent 4096; the map overzooms beyond

/** Map layers: source layer id → snapshot file and the zoom from which a feature is in the tiles. */
const LAYERS = {
  // fields, facilities, pipelines and flares are ranked per tile (see RANKED below); `minzoom` is only the
  // fallback for features without a usable position
  fields: { file: 'fields', minzoom: (p) => (p.areaKm2 >= 1000 ? 0 : p.areaKm2 >= 100 ? 2 : p.areaKm2 >= 10 ? 4 : 5) },
  // production bubbles: big producers everywhere, the rest when zooming in
  fieldpoints: { file: 'fieldpoints', minzoom: (p) => (p.oe12 >= 1 ? 0 : p.oe12 > 0.05 ? 2 : p.oe12 > 0 ? 4 : 6), noLookup: true },
  discoveries: { file: 'discoveries', minzoom: () => 3 },
  facilities: {
    file: 'facilities',
    minzoom: (p) => {
      if (p.category === 'subsea' || p.category === 'compressor') return 5;
      if (p.category === 'refinery' || p.category === 'lng') return 3;
      if (p.processing) return 3;
      return 4;
    },
  },
  pipelines: { file: 'pipelines', minzoom: (p) => (Number(p.dimension) >= 24 || p.label ? 0 : Number(p.dimension) >= 12 ? 2 : Number(p.dimension) > 0 && Number(p.dimension) < 6 ? 6 : 4) },
  // ~23 000 wells in the North Sea alone: only when zoomed in (details come from the lookup)
  wellbores: { file: 'wellbores', minzoom: () => 7, lookupFile: 'wells', archive: 'wells' },
  licences: { file: 'licences', minzoom: () => 3 },
  grid: { file: 'quadrants', minzoom: () => 3, noLookup: true },
  flares: { file: null, minzoom: (p) => (p.latest >= 200 ? 0 : p.latest >= 20 ? 2 : p.latest >= 2 ? 4 : 6) },
  // production bubbles merged per hub when zoomed out (one feature set per zoom 0–CLUSTER_MAX_ZOOM, see clusterProduction)
  prodclusters: { file: null, minzoom: () => 0, noLookup: true },
  // installation density, pre-aggregated per DENSITY_CELL° cell – drawn as a heatmap when zoomed out
  density: { file: null, minzoom: () => 0, maxzoom: 7, noLookup: true },
};

/**
 * Level of detail by rank instead of fixed thresholds: in every tile of zoom z only the `perTile` most
 * important features (by `score`) are included, so dense areas (Gulf of Mexico, Permian, North Sea) stay
 * readable while sparse ones show their smaller fields and platforms early. A feature's minimum zoom is
 * the first zoom at which it is among the top of its tile (ranking a tile's features again in one of its
 * four children can only move a feature up, so it stays in from then on); by `maxZoom` everything is in.
 * The production bubbles keep their production thresholds – they also feed the "In view" statistics.
 */
const FACILITY_SCORE = { floater: 250, ship: 250, onshore: 150, loading: 150, fixed: 20, landfall: 10, wind: 5, other: 5, subsea: 2, compressor: 1 };
/** Downstream / midstream plants: ranked below every production facility with processing, big ones first. */
const PLANT_SCORE = { refinery: 60, lng: 60, gasplant: 40, terminal: 20 };

/** "130 000 bbl/d", "546 MMcf/d (≈ 4.2 Mt/yr LNG)", "90 MMcf/d gas" → thousand barrels of oil equivalent per day. */
function capacityKboed(text) {
  const m = /([\d\s.,]+)\s*(bbl\/d|MMcf\/d)/i.exec(String(text ?? ''));
  if (!m) return undefined;
  const v = Number(m[1].replace(/[\s,]/g, ''));
  if (!Number.isFinite(v) || v <= 0) return undefined;
  return Math.round((m[2].toLowerCase() === 'bbl/d' ? v / 1000 : v * 0.178) * 10) / 10; // 1 MMcf ≈ 178 boe
}
const fieldScore = (p) => (Number(p.oe12) || 0) + (Number(p.areaKm2) || 0) / 2000;
const RANKED = {
  // production first (MSm³ o.e./yr); a big undeveloped outline counts like a small producer (2000 km² ≈ 1)
  fields: { perTile: 48, maxZoom: 7, score: fieldScore },
  facilities: {
    perTile: 64,
    maxZoom: 8,
    score: (p) =>
      p.category in PLANT_SCORE
        ? PLANT_SCORE[p.category] + Math.min(300, Number(p.cap) || 0)
        : (FACILITY_SCORE[p.category] ?? 10) + (p.processing ? 400 : 0) +
          // named platforms before satellite detections
          (/SATELLITE-DETECTED/i.test(String(p.type ?? '')) ? 0 : 10),
  },
  // diameter in inches; named trunk lines and long lines first
  pipelines: { perTile: 64, maxZoom: 7, score: (p, b) => (Number(p.dimension) || 0) + (p.label ? 40 : 0) + Math.min(60, Math.hypot(b[2] - b[0], b[3] - b[1]) * 10) },
  // flared volume (million m³ in the latest year)
  flares: { perTile: 40, maxZoom: 7, score: (p) => Number(p.latest) || 0 },
};

/** Tile x/y of a lon/lat at zoom z (Web Mercator). */
function tileOf(lon, lat, z) {
  const n = 2 ** z;
  const la = Math.max(-85.05, Math.min(85.05, lat)) * (Math.PI / 180);
  const x = Math.min(n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * n)));
  const y = Math.min(n - 1, Math.max(0, Math.floor(((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n)));
  return x * n + y;
}

/** Stable pseudo-random tie-break, so equal scores are spread instead of taken in file order. */
function hash(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/** items: { score, lon, lat, id } → minimum zoom per item (same order). */
function rankedMinzooms(items, { perTile, maxZoom }) {
  const out = new Array(items.length).fill(maxZoom);
  const order = items.map((it, i) => ({ i, s: it.score + hash(it.id) * 1e-6 })).sort((a, b) => b.s - a.s);
  for (let z = 0; z < maxZoom; z++) {
    const taken = new Map(); // tile → features ranked so far (all of them, also those already in)
    for (const { i } of order) {
      const k = tileOf(items[i].lon, items[i].lat, z);
      const c = taken.get(k) ?? 0;
      if (c >= perTile) continue;
      taken.set(k, c + 1);
      if (out[i] > z) out[i] = z;
    }
  }
  return out;
}

/**
 * Production is reported per field, but offshore it is the platform or FPSO that produces: a field's bubble
 * sits on its main processing installation (from the facilities' "belongs to field" link) when there is one
 * within reach of the field, else on the field itself.
 */
const HOST_RANK = { floater: 4, ship: 4, fixed: 3, onshore: 2 };
function fieldHosts(fields, facilities) {
  const fieldOf = new Map(); // npdid → { id, bbox }
  for (const f of fields) if (f.properties.npdid != null && f.geometry) fieldOf.set(String(f.properties.npdid), { id: f.properties.id, b: bboxOf(f.geometry) });
  const best = new Map(); // field id → { coords, rank }
  for (const f of facilities) {
    const p = f.properties;
    if (!p.processing || p.active === false || p.belongsToKind !== 'FIELD' || f.geometry?.type !== 'Point' || !(p.category in HOST_RANK)) continue;
    const field = fieldOf.get(String(p.belongsToNpdid));
    if (!field) continue;
    const [lon, lat] = f.geometry.coordinates;
    const { b } = field;
    // a link to a far-away plant (an onshore terminal of an offshore field) does not move the bubble
    if (lon < b[0] - 0.3 || lon > b[2] + 0.3 || lat < b[1] - 0.3 || lat > b[3] + 0.3) continue;
    const rank = HOST_RANK[p.category] * 1e5 - (Date.parse(p.startup ?? '') / 864e5 || 0); // earliest of the best kind
    const cur = best.get(field.id);
    if (!cur || rank > cur.rank) best.set(field.id, { coords: [lon, lat], rank, name: p.name });
  }
  return best;
}

/**
 * Zoomed out, producing fields close to each other merge into one bubble with their summed production –
 * the hubs and basins stand out instead of hundreds of overlapping circles. Greedy, biggest first: a field
 * joins the bubble of a bigger one within CLUSTER_RADIUS pixels, so a bubble sits on its largest field.
 */
const CLUSTER_MAX_ZOOM = 6;
const CLUSTER_RADIUS = 36; // px at 512 px tiles
function clusterProduction(points, z) {
  const scale = 512 * 2 ** z;
  const px = (lon, lat) => {
    const la = Math.max(-85, Math.min(85, lat)) * (Math.PI / 180);
    return [((lon + 180) / 360) * scale, ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * scale];
  };
  const grid = new Map();
  const clusters = [];
  for (const pt of [...points].sort((a, b) => b.oe12 - a.oe12)) {
    const [x, y] = px(pt.lon, pt.lat);
    const gx = Math.floor(x / CLUSTER_RADIUS), gy = Math.floor(y / CLUSTER_RADIUS);
    let host = null, d2 = CLUSTER_RADIUS ** 2;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const c of grid.get(`${gx + i}|${gy + j}`) ?? []) {
        const d = (c.x - x) ** 2 + (c.y - y) ** 2;
        if (d <= d2) { d2 = d; host = c; }
      }
    }
    if (host) {
      host.members.push(pt);
      continue;
    }
    const c = { x, y, top: pt, members: [pt] };
    clusters.push(c);
    const k = `${gx}|${gy}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(c);
  }
  return clusters.map(({ top, members }) => {
    const n = members.length;
    const oe12 = members.reduce((s, m) => s + m.oe12, 0);
    const countries = new Set(members.map((m) => m.country ?? ''));
    const props = {
      id: n === 1 ? top.id : `cl${z}-${top.id}`,
      top: top.id,
      name: top.name,
      n,
      oe12: Math.round(oe12 * 1e4) / 1e4,
      hc: top.hc,
      region: top.region,
      country: countries.size === 1 ? [...countries][0] : '',
    };
    if (n > 1) {
      const lons = members.map((m) => m.lon), lats = members.map((m) => m.lat);
      props.bb = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)].map((v) => Math.round(v * 1e3) / 1e3).join(',');
    }
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [top.lon, top.lat] }, properties: props };
  });
}

/** Installation density: a point per cell with the number of active facilities in it. */
const DENSITY_CELL = 0.25;
const DENSITY_SKIP = new Set(['landfall', 'wind', 'other']);
/** Properties used by src/map/layers.ts (styles, filters) and MapView (hover) – everything else stays in the lookup. */
const TILE_PROPS = new Set([
  'id', 'kind', 'name', 'region', 'src', 'sup', 'category', 'processing', 'active', 'startup', 'status', 'hc', 'oe12', 'areaKm2',
  'cap', 'n', 'top', 'bb', 'host', 'discoveryYear', 'startYear', 'fieldNpdid', 'phase', 'medium', 'dimension', 'label', 'latest', 'from', 'vols', 'type', 'content', 'operator', 'country',
]);

/**
 * Shut-down fields, removed platforms and decommissioned pipelines are hidden unless "Show shut down /
 * removed" is on – keep them out of the low-zoom tiles (the Gulf alone has ~6 000 removed platforms).
 */
const INACTIVE_MINZOOM = 8;
const isInactive = (p) =>
  p.active === false || p.status === 'Shut down' || ['DECOMMISSIONED', 'REMOVED', 'NOT IN USE', 'ABANDONED'].includes(String(p.phase ?? '').toUpperCase());
const minzoomOf = (spec, p) => (isInactive(p) ? Math.max(spec.minzoom(p), INACTIVE_MINZOOM) : spec.minzoom(p));

const round = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
/** Names that only say "unnamed" – kept out of the search index (they are still on the map). */
const GENERIC_NAME = /^(Flare site|Segment \d|Platform [A-Z]{2}-\d)/;
/**
 * One search entry: [id, name, kind, region(s), bbox, country, subtitle, weight, layer source?]. Unnamed satellite
 * detections and pipeline segments are left out; weight orders equal matches (production, processing).
 */
function searchRecord(p, b) {
  const name = String(p.name ?? '').trim();
  if (!name || GENERIC_NAME.test(name) || /SATELLITE-DETECTED/i.test(String(p.type ?? ''))) return null;
  const status = p.status ? String(p.status) : p.active === false ? 'Inactive' : '';
  const sub =
    p.kind === 'field' ? [p.hc, status].filter(Boolean).join(' · ')
      : p.kind === 'facility' ? String(p.type ?? p.category ?? '')
        : p.kind === 'pipeline' ? [p.medium, p.dimension ? `${p.dimension}"` : ''].filter(Boolean).join(' ')
          : p.kind === 'discovery' ? String(p.hc ?? '')
            : '';
  const weight = p.kind === 'field' ? round(p.oe12) : p.kind === 'facility' ? (p.processing ? 1 : 0) + (p.active === false ? -1 : 0) : p.active === false ? -1 : 0;
  return [p.id, name, p.kind, p.region, searchBox(b), p.country ?? '', sub.toLowerCase().replace(/^./, (c) => c.toUpperCase()), weight, ...(p.src ? [p.src] : [])];
}

/** bbox at ~100 m precision; a point is stored as [lon, lat] */
const searchBox = (b) => {
  const r = b.map((v) => Math.round(v * 1000) / 1000);
  return r[0] === r[2] && r[1] === r[3] ? [r[0], r[1]] : r;
};

const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const tileValue = (v) => (v != null && typeof v === 'object' ? JSON.stringify(v) : v);

function bboxOf(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => {
    if (typeof c[0] === 'number') {
      if (c[0] < b[0]) b[0] = c[0];
      if (c[1] < b[1]) b[1] = c[1];
      if (c[0] > b[2]) b[2] = c[0];
      if (c[1] > b[3]) b[3] = c[1];
    } else c.forEach(walk);
  };
  walk(g.coordinates);
  return b.map((v) => Math.round(v * 1e4) / 1e4);
}

export async function build({ ifMissing = false } = {}) {
  if (ifMissing && existsSync(path.join(OUT, 'index.json'))) return;
  const t0 = Date.now();
  const regions = Object.values(SOURCES).filter((s) => s.kind === 'region' && existsSync(path.join(DATA, s.id, 'summary.json'))).map((s) => s.id);
  const layerSources = Object.values(SOURCES).filter((s) => s.kind === 'layer' && existsSync(path.join(DATA, s.outputs[0], 'index.json')));
  const STAGE = path.join(DATA, '.tiles-staging');
  await rm(STAGE, { recursive: true, force: true });
  await mkdir(path.join(STAGE, 'lookup'), { recursive: true });

  // ---- collect features per source layer, grouped by minimum zoom ----------------------------
  const groups = new Map(); // `${layer}|${minzoom}` → features
  const add = (layer, f, minzoom, maxzoom = LAYERS[layer].maxzoom ?? MAX_ZOOM) => {
    const k = `${layer}|${minzoom}|${maxzoom}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(f);
  };
  const counts = {};
  /** features of the ranked layers, tiled once every region is read (ranking crosses region borders) */
  const ranked = Object.fromEntries(Object.keys(RANKED).map((l) => [l, []]));
  const density = new Map(); // cell key → count
  const producing = []; // producing fields at their bubble position, for clusterProduction
  let anchored = 0;
  /** slim global search index: named features of every region + companies (see searchRecord) */
  const search = [];
  const companies = new Map();
  for (const region of regions) {
    const lookup = { main: [], wells: [] };
    const countryOfField = new Map();
    // layer sources first: which base features they replace (`supersedes`)
    const extra = {};
    const supersededBy = new Map();
    for (const src of layerSources) {
      const file = path.join(DATA, src.outputs[0], `${region}.geojson`);
      if (!existsSync(file)) continue;
      const fc = await readJson(file);
      extra[src.target] = [...(extra[src.target] ?? []), ...fc.features.map((f) => ({ ...f, properties: { ...f.properties, src: src.id } }))];
      for (const f of fc.features) for (const id of f.properties.supersedes ?? []) supersededBy.set(id, src.id);
    }
    const readBase = async (name) => (existsSync(path.join(DATA, region, `${name}.geojson`)) ? (await readJson(path.join(DATA, region, `${name}.geojson`))).features : []);
    const hosts = fieldHosts(await readBase('fields'), await readBase('facilities'));
    for (const [layer, spec] of Object.entries(LAYERS)) {
      const file = spec.file && path.join(DATA, region, `${spec.file}.geojson`);
      const base = file && existsSync(file) ? (await readJson(file)).features : [];
      for (let f of [...base, ...(extra[layer] ?? [])]) {
        if (!f.geometry) continue;
        const p = { ...f.properties, region };
        if (layer === 'fieldpoints' && hosts.has(p.id)) {
          f = { ...f, geometry: { type: 'Point', coordinates: hosts.get(p.id).coords } };
          p.host = hosts.get(p.id).name;
          anchored++;
        }
        // production bubbles carry a subset of the field's properties – give them its country (country filter)
        if (layer === 'fields' && p.country) countryOfField.set(p.id, p.country);
        if (p.country == null && countryOfField.has(p.id)) p.country = countryOfField.get(p.id);
        if (supersededBy.has(p.id)) p.sup = supersededBy.get(p.id);
        delete p.supersedes;
        if (layer === 'facilities' && p.capacity && p.cap == null) {
          const cap = capacityKboed(p.capacity);
          if (cap) p.cap = cap;
        }
        const props = {};
        for (const [k, v] of Object.entries(p)) if (v != null && TILE_PROPS.has(k)) props[k] = tileValue(v);
        const feature = { type: 'Feature', geometry: f.geometry, properties: props };
        if (RANKED[layer]) ranked[layer].push({ feature, p, inactive: isInactive(p) });
        else add(layer, feature, minzoomOf(spec, p));
        if (layer === 'facilities' && !isInactive(p) && !p.sup && !DENSITY_SKIP.has(p.category) && f.geometry.type === 'Point') {
          const [lon, lat] = f.geometry.coordinates;
          const k = `${Math.floor(lon / DENSITY_CELL)}|${Math.floor(lat / DENSITY_CELL)}`;
          density.set(k, (density.get(k) ?? 0) + 1);
        }
        counts[layer] = (counts[layer] ?? 0) + 1;
        if (layer === 'fieldpoints' && Number(p.oe12) > 0 && !p.sup && f.geometry.type === 'Point') {
          const [lon, lat] = f.geometry.coordinates;
          producing.push({ id: p.id, name: p.name, oe12: Number(p.oe12), hc: p.hc, region, country: p.country, lon, lat });
        }
        if (!spec.noLookup) {
          const lp = Object.fromEntries(Object.entries(p).filter(([, v]) => v != null).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
          const b = bboxOf(f.geometry);
          lookup[spec.lookupFile ?? 'main'].push({ p: lp, b });
          if (!spec.lookupFile) {
            const rec = searchRecord(lp, b);
            if (rec) search.push(rec);
          }
        }
      }
    }
    // companies: one search entry per company across regions, its bbox = all its fields
    const companyFile = path.join(DATA, region, 'companies.json');
    if (existsSync(companyFile)) {
      const boxes = new Map(lookup.main.map((r) => [r.p.id, r.b]));
      for (const c of (await readJson(companyFile)).companies ?? []) {
        const prev = companies.get(c.id) ?? { id: c.id, name: c.name, short: c.short, equity12: 0, fields: 0, regions: [], b: null };
        prev.equity12 += c.equity12 ?? 0;
        prev.fields += c.fields?.length ?? 0;
        prev.regions.push(region);
        for (const f of c.fields ?? []) {
          const fb = boxes.get(f.id);
          if (!fb) continue;
          prev.b = prev.b ? [Math.min(prev.b[0], fb[0]), Math.min(prev.b[1], fb[1]), Math.max(prev.b[2], fb[2]), Math.max(prev.b[3], fb[3])] : [...fb];
        }
        companies.set(c.id, prev);
      }
    }
    // wells are most of the Norwegian/UK records – a separate file, loaded only for well searches/clicks
    await writeFile(path.join(STAGE, 'lookup', `${region}.json`), JSON.stringify(lookup.main));
    if (lookup.wells.length) await writeFile(path.join(STAGE, 'lookup', `${region}.wells.json`), JSON.stringify(lookup.wells));
  }
  for (const c of companies.values()) {
    if (!c.b || !(c.equity12 > 0 || c.fields > 0)) continue;
    search.push([c.id, c.name, 'company', c.regions.join(','), searchBox(c.b), '', `${c.fields} field${c.fields === 1 ? '' : 's'}`, round(c.equity12)]);
  }
  // fields, discoveries, licences and companies come first (small); platforms, pipelines and flares follow
  const first = new Set(['field', 'discovery', 'licence', 'company']);
  await writeFile(path.join(STAGE, 'lookup', 'search.json'), JSON.stringify(search.filter((r) => first.has(r[2]))));
  await writeFile(path.join(STAGE, 'lookup', 'search-more.json'), JSON.stringify(search.filter((r) => !first.has(r[2]))));
  log(`search index: ${search.length} entries`);
  // ---- level of detail: rank the ranked layers per tile ----------------------------------------
  for (const [layer, list] of Object.entries(ranked)) {
    const spec = RANKED[layer];
    const items = list.map(({ feature, p }) => {
      const b = bboxOf(feature.geometry);
      return { id: String(p.id ?? ''), lon: (b[0] + b[2]) / 2, lat: (b[1] + b[3]) / 2, score: spec.score(p, b) };
    });
    // shut-down / removed features stay out of the ranking (hidden unless "Show shut down" is on)
    const active = items.map((it, i) => i).filter((i) => !list[i].inactive && Number.isFinite(items[i].lon));
    const zooms = rankedMinzooms(active.map((i) => items[i]), spec);
    const zoomOf = new Map(active.map((i, j) => [i, zooms[j]]));
    const hist = {};
    list.forEach(({ feature, p, inactive }, i) => {
      const z = inactive ? minzoomOf(LAYERS[layer], p) : zoomOf.get(i) ?? LAYERS[layer].minzoom(p);
      hist[z] = (hist[z] ?? 0) + 1;
      add(layer, feature, z);
    });
    log(`${layer} by minzoom: ${Object.entries(hist).map(([z, n]) => `z${z} ${n}`).join(', ')}`);
  }
  for (const [k, n] of density) {
    const [cx, cy] = k.split('|').map(Number);
    add('density', { type: 'Feature', geometry: { type: 'Point', coordinates: [(cx + 0.5) * DENSITY_CELL, (cy + 0.5) * DENSITY_CELL] }, properties: { n } }, 0);
  }
  counts.density = density.size;
  log(`production bubbles: ${anchored} placed on their main installation`);
  const clusterSizes = [];
  for (let z = 0; z <= CLUSTER_MAX_ZOOM; z++) {
    const cl = clusterProduction(producing, z);
    for (const f of cl) add('prodclusters', f, z, z);
    clusterSizes.push(`z${z} ${cl.length}`);
  }
  log(`production bubbles merged: ${producing.length} fields → ${clusterSizes.join(', ')}`);

  log(`features: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);

  // ---- tile -----------------------------------------------------------------------------------
  const allIndexes = [...groups].map(([k, features]) => {
    const [layer, minzoom, maxzoom] = k.split('|');
    return {
      layer,
      archive: LAYERS[layer].archive ?? 'atlas',
      minzoom: Number(minzoom),
      maxzoom: Number(maxzoom),
      vt: geojsonvt({ type: 'FeatureCollection', features }, { maxZoom: MAX_ZOOM, indexMaxZoom: 5, indexMaxPoints: 50000, tolerance: 3, extent: 4096, buffer: 64 }),
    };
  });
  const archives = {};
  const version = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  for (const archive of [...new Set(allIndexes.map((i) => i.archive))]) {
  const indexes = allIndexes.filter((i) => i.archive === archive);
  const writer = new PMTilesWriter();
  let maxTile = { bytes: 0 }, total = 0;
  const visit = (z, x, y) => {
    const byLayer = {};
    let any = false;
    for (const idx of indexes) {
      const t = idx.vt.getTile(z, x, y);
      if (!t || !t.features.length) continue;
      any = true;
      if (idx.minzoom > z || idx.maxzoom < z) continue;
      (byLayer[idx.layer] ??= { features: [] }).features.push(...t.features);
    }
    if (!any) return;
    if (Object.keys(byLayer).length) {
      const data = gzipSync(Buffer.from(vtpbf.fromGeojsonVt(byLayer, { version: 2, extent: 4096 })));
      writer.addTile(z, x, y, data);
      total++;
      if (data.length > maxTile.bytes) maxTile = { bytes: data.length, z, x, y };
      if (process.env.TILES_DEBUG && data.length > 300e3) {
        const parts = Object.entries(byLayer).map(([l, t]) => `${l} ${Math.round(gzipSync(Buffer.from(vtpbf.fromGeojsonVt({ [l]: t }, { version: 2, extent: 4096 }))).length / 1e3)}k/${t.features.length}`);
        log(`big tile ${z}/${x}/${y} ${Math.round(data.length / 1e3)} kB: ${parts.join(', ')}`);
      }
    }
    if (z < MAX_ZOOM) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) visit(z + 1, x * 2 + dx, y * 2 + dy);
  };
  visit(0, 0, 0);

  const res = await writer.write(path.join(STAGE, `${archive}.pmtiles`), {
    minZoom: 0,
    maxZoom: MAX_ZOOM,
    metadata: {
      name: 'Crude Atlas',
      version,
      attribution: 'Sodir · NSTA · ANP · Global Energy Monitor · OOGPs · OGIM',
      vector_layers: [...new Set(indexes.map((i) => i.layer))].map((id) => ({ id, fields: {}, minzoom: 0, maxzoom: MAX_ZOOM })),
    },
  });
  archives[archive] = { bytes: res.bytes, tiles: res.tiles, maxTileBytes: maxTile.bytes };
  log(`${archive}.pmtiles ${(res.bytes / 1e6).toFixed(1)} MB, ${total} tiles (largest ${(maxTile.bytes / 1e3).toFixed(0)} kB at ${maxTile.z}/${maxTile.x}/${maxTile.y})`);
  }
  const lookupBytes = {};
  for (const f of await readdir(path.join(STAGE, 'lookup'))) lookupBytes[f.replace(/\.json$/, '')] = (await stat(path.join(STAGE, 'lookup', f))).size;
  await writeFile(path.join(STAGE, 'index.json'), JSON.stringify({
    version,
    generatedAt: new Date().toISOString(),
    regions,
    layerSources: layerSources.map((s) => s.id),
    archives,
    lookupBytes,
    counts,
  }, null, 1));
  // swap into place
  const old = path.join(DATA, '.tiles-old');
  await rm(old, { recursive: true, force: true });
  if (existsSync(OUT)) await rename(OUT, old);
  await rename(STAGE, OUT);
  await rm(old, { recursive: true, force: true });
  log(`lookup ${(Object.values(lookupBytes).reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB for ${regions.length} regions; ${Math.round((Date.now() - t0) / 1000)} s`);
}

if (isMain(import.meta.url)) {
  build({ ifMissing: process.argv.includes('--if-missing') }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
