import { layers as protomapsLayers, namedFlavor, type Flavor } from '@protomaps/basemaps';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { DATA_BASE, DATA_URL } from '../config/regions';

/**
 * Background map – two providers, chosen at build time with VITE_BASEMAP (GitHub variable BASEMAP):
 *
 *  - `carto` (default for now): CARTO Positron / Dark Matter from CARTO's CDN. Street-level detail, but
 *    free for NON-COMMERCIAL use only – switch to `protomaps` before the app is launched commercially.
 *  - `protomaps`: see below. Switching = run the Basemap workflow once, then set BASEMAP=protomaps and
 *    redeploy (docs/DEPLOY.md, step 4).
 *
 * Protomaps: OpenStreetMap vector tiles in the Protomaps schema, one .pmtiles archive in our own
 * R2 bucket (read with HTTP range requests, like the atlas tiles) – no third-party tile CDN, no API key,
 * no per-request licence. Fonts and sprites sit next to it. `.github/workflows/basemap.yml` copies the whole
 * Protomaps planet build (zoom 0–15, street level) there and writes `<DATA_URL>/basemap/current.json`:
 *
 *   { "pmtiles": "basemap/planet-20261201.pmtiles", "assets": "basemap/assets", "build": "20261201", "maxzoom": 15 }
 *
 * Paths are relative to DATA_URL. `VITE_BASEMAP_URL` (a .pmtiles URL) overrides it, e.g. for local
 * development. Without either – or when the archive cannot be read – the map falls back to land and
 * water drawn from the bundled Natural Earth country outlines, so it still works offline and forks need
 * no bucket.
 *
 * Licences: map data © OpenStreetMap contributors (ODbL, credited in the map attribution), schema and
 * style Protomaps (BSD-3 / CC0), fonts Noto (SIL OFL). All free for commercial use.
 */

/** `VITE_BASEMAP_URL` alone also selects Protomaps (local testing). */
export const PROVIDER: 'carto' | 'protomaps' =
  import.meta.env.VITE_BASEMAP === 'protomaps' || import.meta.env.VITE_BASEMAP_URL ? 'protomaps' : 'carto';

const CARTO_STYLES = {
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
} as const;
/** CARTO's font server – serves the fonts our label layers use with the CARTO styles */
const CARTO_GLYPHS = 'https://tiles.basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf';

export const BASEMAP_SOURCE = 'protomaps';
const ATTRIBUTION = '<a href="https://protomaps.com" target="_blank">Protomaps</a> © <a href="https://openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
/** Public copy of the Protomaps fonts/sprites – only used when our bucket has none (local development, forks). */
const PUBLIC_ASSETS = 'https://protomaps.github.io/basemaps-assets';

interface BasemapConfig {
  /** absolute URL of the .pmtiles archive */
  pmtiles: string;
  /** absolute URL of the folder holding fonts/ and sprites/ */
  assets: string;
}

let config: BasemapConfig | null = null;
let glyphsBase = PUBLIC_ASSETS;

/** Reads `<DATA_URL>/basemap/current.json` (or VITE_BASEMAP_URL). Call before the map is created; never throws. */
export async function resolveBasemap(): Promise<void> {
  if (PROVIDER !== 'protomaps') return;
  const override = import.meta.env.VITE_BASEMAP_URL?.trim();
  if (override) {
    config = { pmtiles: override, assets: PUBLIC_ASSETS };
    return;
  }
  if (!DATA_URL) return;
  try {
    const r = await fetch(`${DATA_URL}/basemap/current.json`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const cur = (await r.json()) as { pmtiles: string; assets?: string };
    const abs = (p: string) => (/^https?:\/\//.test(p) ? p : `${DATA_URL}/${p.replace(/^\//, '')}`);
    config = { pmtiles: abs(cur.pmtiles), assets: cur.assets ? abs(cur.assets) : PUBLIC_ASSETS };
    glyphsBase = config.assets;
  } catch (e) {
    console.warn(`No basemap at ${DATA_URL}/basemap/current.json – using the simple land/water map`, e);
  }
}

/** Font stack of our own labels – must exist on the glyph server of the provider. */
export const LABEL_FONT = PROVIDER === 'protomaps' ? ['Noto Sans Medium'] : ['Open Sans Semibold', 'Noto Sans Regular'];
export const glyphsUrl = () => (PROVIDER === 'protomaps' ? `${glyphsBase}/fonts/{fontstack}/{range}.pbf` : CARTO_GLYPHS);

// ---- the two themes ---------------------------------------------------------------------------
// Muted on purpose: the basemap is paper, the oil & gas data is the ink (docs/BRAND.md).

const PAPER: Flavor = {
  ...namedFlavor('light'),
  background: '#f3ecdc',
  earth: '#f3ecdc',
  water: '#d3dcdc',
  park_a: '#e6e6d0',
  park_b: '#e3e4cd',
  wood_a: '#e4e5cf',
  wood_b: '#dfe1c9',
  scrub_a: '#e8e6d2',
  scrub_b: '#e5e3ce',
  glacier: '#f8f5ee',
  sand: '#ede3cc',
  beach: '#ede3cc',
  aerodrome: '#e9e1cf',
  industrial: '#ebe3d1',
  hospital: '#efe3d8',
  school: '#ede5d3',
  zoo: '#e6e6d0',
  military: '#e8e0ce',
  pedestrian: '#efe8d8',
  pier: '#e9e1cf',
  runway: '#ddd4c1',
  buildings: '#e6dcc7',
  boundaries: '#b3a991',
  highway: '#fbf7ee',
  major: '#fbf7ee',
  minor_a: '#f7f1e3',
  minor_b: '#f7f1e3',
  highway_casing_early: '#ddd3bd',
  highway_casing_late: '#ddd3bd',
  major_casing_early: '#e2d9c5',
  major_casing_late: '#e2d9c5',
  city_label: '#6b665c',
  city_label_halo: '#f3ecdc',
  subplace_label: '#8a8477',
  subplace_label_halo: '#f3ecdc',
  state_label: '#a39c8d',
  state_label_halo: '#f3ecdc',
  country_label: '#8a8477',
  ocean_label: '#8ea1a3',
  roads_label_minor: '#9a9384',
  roads_label_minor_halo: '#f3ecdc',
  roads_label_major: '#8a8477',
  roads_label_major_halo: '#f3ecdc',
  address_label: '#9a9384',
  address_label_halo: '#f3ecdc',
};

const INK: Flavor = {
  ...namedFlavor('dark'),
  background: '#15181f',
  earth: '#1c2029',
  water: '#11141a',
  boundaries: '#4a4f5c',
  city_label: '#a39c8d',
  city_label_halo: '#15181f',
  country_label: '#7d7768',
  state_label: '#5c5850',
  ocean_label: '#4f5868',
};

/** Points of interest (shops, cafés …) only clutter an energy map. */
const SKIP_LAYERS = new Set(['pois']);

function protomapsStyle(theme: 'light' | 'dark', cfg: BasemapConfig): StyleSpecification {
  const layers = protomapsLayers(BASEMAP_SOURCE, theme === 'dark' ? INK : PAPER, { lang: 'en' }) as LayerSpecification[];
  return {
    version: 8,
    glyphs: `${cfg.assets}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${cfg.assets}/sprites/v4/${theme}`,
    sources: { [BASEMAP_SOURCE]: { type: 'vector', url: `pmtiles://${cfg.pmtiles}`, attribution: ATTRIBUTION } },
    layers: layers.filter((l) => !SKIP_LAYERS.has(l.id)),
  };
}

/** Land and water from the Natural Earth country outlines (1:110m) – the offline / no-bucket fallback. */
export function fallbackStyle(theme: 'light' | 'dark'): StyleSpecification {
  const f = theme === 'dark' ? INK : PAPER;
  return {
    version: 8,
    glyphs: glyphsUrl(),
    sources: { 'fallback-land': { type: 'geojson', data: `${DATA_BASE}/countries.geojson`, attribution: 'Natural Earth' } },
    layers: [
      { id: 'fallback-water', type: 'background', paint: { 'background-color': f.water } },
      { id: 'fallback-land', type: 'fill', source: 'fallback-land', paint: { 'fill-color': f.earth } },
      { id: 'fallback-borders', type: 'line', source: 'fallback-land', paint: { 'line-color': f.boundaries, 'line-width': 0.6 } },
    ],
  };
}

/** The basemap of a theme, or the land/water fallback while none is configured or after it failed to load. */
export const basemapStyle = (theme: 'light' | 'dark', failed = false): StyleSpecification | string =>
  failed ? fallbackStyle(theme) : PROVIDER === 'carto' ? CARTO_STYLES[theme] : config ? protomapsStyle(theme, config) : fallbackStyle(theme);

export const hasBasemap = () => !!config;
