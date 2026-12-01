/**
 * Vector tiles and lookup files built by scripts/build-tiles.mjs.
 *
 *  - atlas.pmtiles: every map layer of every region; MapLibre fetches only the tiles in view
 *    (HTTP range requests through the pmtiles protocol)
 *  - lookup/<region>.json: properties + bounding box per feature for search, links and the detail
 *    panel – fetched on demand; lookup/<region>.wells.json holds the (many) wellbores separately
 *
 * index.json carries a version that is part of every URL, so a new build never mixes with cached files.
 */
import maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { DATA_BASE } from '../config/regions';

export interface TileIndex {
  version: string;
  generatedAt: string;
  regions: string[];
  layerSources: string[];
  /** atlas = all layers except wellbores, wells = wellbores */
  archives: Record<string, { bytes: number; tiles: number; maxTileBytes: number }>;
  lookupBytes: Record<string, number>;
}

let registered = false;
/** Lets MapLibre read pmtiles:// URLs (once per page). */
export function registerPmtiles() {
  if (registered) return;
  registered = true;
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
}

export const loadTileIndex = (): Promise<TileIndex | null> =>
  fetch(`${DATA_BASE}/tiles/index.json`, { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<TileIndex>) : null))
    .catch(() => null);

export const tilesUrl = (index: TileIndex, archive: 'atlas' | 'wells' = 'atlas') =>
  archive in (index.archives ?? {}) ? `pmtiles://${new URL(`${DATA_BASE}/tiles/${archive}.pmtiles?v=${index.version}`, location.href).href}` : null;

export interface LookupRecord {
  p: Record<string, unknown> & { id: string; kind: string; name: string; region: string };
  b: [number, number, number, number];
}

const cache = new Map<string, Promise<LookupRecord[]>>();
/** Lookup records of one region (`wells` = the separate wellbore file). Empty when the file is missing. */
export function loadLookup(index: TileIndex, region: string, wells = false): Promise<LookupRecord[]> {
  const name = `${region}${wells ? '.wells' : ''}`;
  if (!(name in index.lookupBytes)) return Promise.resolve([]);
  const url = `${DATA_BASE}/tiles/lookup/${name}.json?v=${index.version}`;
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => (r.ok ? (r.json() as Promise<LookupRecord[]>) : [])).catch(() => []));
  return cache.get(url)!;
}

/** A lookup record as a GeoJSON feature whose geometry is its bounding box (enough for fly-to). */
export function lookupFeature({ p, b }: LookupRecord): GeoJSON.Feature {
  const [w, s, e, n] = b;
  const geometry: GeoJSON.Geometry =
    w === e && s === n
      ? { type: 'Point', coordinates: [w, s] }
      : { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
  return { type: 'Feature', geometry, properties: p };
}
