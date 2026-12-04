import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { FLARE_COLOR, HC_COLORS, HC_FALLBACK, PIPE_COLORS, PROD_RAMP } from '../config/colors';
import type { LayerId, LayerState } from '../types';
import { LABEL_FONT } from './basemap';

/**
 * Satellite imagery (Esri World Imagery) with Esri's boundaries & place names on top.
 * The glyphs (fonts of our own label layers) are set by MapView from src/map/basemap.ts.
 *
 * With VITE_ARCGIS_KEY (an ArcGIS Location Platform API key – GitHub secret ARCGIS_KEY) the tiles come
 * from Esri's keyed basemap service, which is licensed for commercial apps (free tier ~2 M tiles/month,
 * then billed per 1 000 tiles). The key ends up in the browser: restrict it to our domains ("referrers")
 * and to basemap access in the ArcGIS dashboard. Without a key the old keyless endpoint is used – fine
 * for development and the free phase, not for a commercial launch (docs/LICENSING.md).
 * Esri requires "Powered by Esri" plus the imagery providers in the map attribution.
 */
const ARCGIS_KEY = import.meta.env.VITE_ARCGIS_KEY?.trim();
const esriTiles = (service: string) =>
  ARCGIS_KEY
    ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/${service}/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(ARCGIS_KEY)}`
    : `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`;

export const SATELLITE: StyleSpecification = {
  version: 8,
  sources: {
    'sat-imagery': {
      type: 'raster',
      tiles: [esriTiles('World_Imagery')],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Powered by <a href="https://www.esri.com/" target="_blank">Esri</a> | Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    },
    'sat-labels': {
      type: 'raster',
      tiles: [esriTiles('Reference/World_Boundaries_and_Places')],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    { id: 'sat-bg', type: 'background', paint: { 'background-color': '#0b1220' } },
    { id: 'sat-imagery', type: 'raster', source: 'sat-imagery' },
    { id: 'sat-labels', type: 'raster', source: 'sat-labels', paint: { 'raster-opacity': 0.85 } },
  ],
};

/** Label/halo colours follow the map underneath: imagery is dark, like the Ink theme. */
export const darkMap = (state: Pick<LayerState, 'basemap' | 'imagery'>) => state.basemap === 'dark' || state.imagery === 'satellite';

/** Infrastructure layers: id = source layer in the vector tiles (scripts/build-tiles.mjs) → snapshot file name */
export const SOURCES = {
  fields: 'fields',
  discoveries: 'discoveries',
  facilities: 'facilities',
  pipelines: 'pipelines',
  wellbores: 'wellbores',
  licences: 'licences',
  grid: 'quadrants',
  fieldpoints: 'fieldpoints',
  /** only from supplementary layer sources (public/data/extra/flaring) */
  flares: 'flares',
  /** production bubbles merged per hub, one set per zoom up to CLUSTER_UNTIL */
  prodclusters: 'prodclusters',
  /** facilities per 0.25° cell, for the heatmap when zoomed out */
  density: 'density',
} as const;
export type SourceId = keyof typeof SOURCES;

/** Which sources a UI layer needs (sources are lazily loaded the first time a layer is shown). */
export const LAYER_SOURCES: Record<LayerId, SourceId> = {
  downstream: 'facilities',
  density: 'density',
  fields: 'fields',
  discoveries: 'discoveries',
  facilities: 'facilities',
  subsea: 'facilities',
  flaring: 'flares',
  pipelines: 'pipelines',
  wellbores: 'wellbores',
  licences: 'licences',
  grid: 'grid',
  bubbles: 'fieldpoints',
};

/** Facility categories of the "Refineries, LNG & terminals" layer – away from the oil fields, drawn smaller. */
export const DOWNSTREAM = ['refinery', 'lng', 'terminal'];
/** Layer of a facility: subsea templates and downstream plants have toggles of their own. */
export const facilityLayer = (category: unknown): LayerId =>
  category === 'subsea' ? 'subsea' : DOWNSTREAM.includes(String(category)) ? 'downstream' : 'facilities';

/** Below this zoom neighbouring production bubbles are shown merged (scripts/build-tiles.mjs clusterProduction). */
export const CLUSTER_UNTIL = 7;
const KBOED = 17.23; // MSm³ o.e./yr → kboe/d

const match = (prop: string, colors: Record<string, string>, fallback: string): ExpressionSpecification =>
  ['match', ['get', prop], ...Object.entries(colors).flat(), fallback] as unknown as ExpressionSpecification;

const hover = (a: number | string, b: unknown) =>
  ['case', ['boolean', ['feature-state', 'hover'], false], a, b] as unknown as ExpressionSpecification;
const selected = (a: number | string, b: unknown) =>
  ['case', ['boolean', ['feature-state', 'selected'], false], a, b] as unknown as ExpressionSpecification;

const COMPANY_GREY = '#334155';
/** feature-state 'cshare' (0–100) is set on fields/fieldpoints when a company is in focus */
const inCompany = ['>', ['to-number', ['feature-state', 'cshare'], 0], 0];
const minValue = (property: string, value: number) =>
  value <= 0
    ? ['all']
    : ['any', ['!', ['has', property]], ['==', ['get', property], null], ['>=', ['to-number', ['get', property], 0], value]];
/** Quick filter "Oil" / "Gas": mixed fields (OIL/GAS, GAS/CONDENSATE …) count for both where they contain it. */
const hcFilter = (state: LayerState) =>
  !state.hcFilter || state.hcFilter === 'all' ? ['all'] : ['in', state.hcFilter === 'oil' ? 'OIL' : 'GAS', ['upcase', ['to-string', ['get', 'hc']]]];
/** Quick filter "Producing": status says so, or there is production in the last 12 months. */
const producingFilter = (state: LayerState) =>
  state.producingOnly ? ['any', ['==', ['get', 'status'], 'Producing'], ['>', ['to-number', ['get', 'oe12'], 0], 0]] : ['all'];
const fieldFilter = (state: LayerState, time?: TimeFilter): ExpressionSpecification =>
  [
    'all',
    state.showInactive ? ['all'] : ['!=', ['get', 'status'], 'Shut down'],
    hcFilter(state),
    producingFilter(state),
    minValue('oe12', state.minProductionKboed / 17.23),
    minValue('areaKm2', state.minAreaKm2),
    existedBy(time, ['get', 'discoveryYear'], ['get', 'startYear']),
  ] as unknown as ExpressionSpecification;

/** History mode: only show features that existed in `year` (at `present` everything is shown). */
export interface TimeFilter {
  year: number;
  present: number;
}

/**
 * True when the earliest of the given year expressions is ≤ the selected year. Features without any
 * date are hidden in the past – we can only show what we can date – but visible at the present day.
 * A "YYYY-MM-DD" string is accepted as well as a plain year.
 */
function existedBy(time: TimeFilter | undefined, ...candidates: unknown[]): unknown {
  if (!time || time.year >= time.present) return ['all'];
  const asYear = (expr: unknown) => ['to-number', ['slice', ['to-string', ['coalesce', expr, 9999]], 0, 4]];
  return ['<=', ['min', ...candidates.map(asYear)], time.year];
}
const withTime = (filter: unknown, time: TimeFilter | undefined, ...candidates: unknown[]): ExpressionSpecification =>
  ['all', filter, existedBy(time, ...candidates)] as unknown as ExpressionSpecification;

export function fieldFill(mode: LayerState['fieldColor'], company = false): ExpressionSpecification {
  if (company) {
    return ['case', inCompany, fieldFill(mode), COMPANY_GREY] as unknown as ExpressionSpecification;
  }
  if (mode === 'production') {
    return ['interpolate', ['linear'], ['coalesce', ['get', 'oe12'], 0], ...PROD_RAMP.flat()] as unknown as ExpressionSpecification;
  }
  return match('hc', HC_COLORS, HC_FALLBACK);
}

const textFont = LABEL_FONT;

/** Map layers, grouped by UI layer id. Order = draw order (bottom first). */
export function buildLayers(state: LayerState, company = false, time?: TimeFilter): { group: LayerId; layer: LayerSpecification }[] {
  const dark = darkMap(state);
  const halo = dark ? '#0b1020' : '#ffffff';
  const text = dark ? '#e2e8f0' : '#1e293b';
  const fields = fieldFilter(state, time);
  // discoveries are by definition not producing – "Producing" hides them
  const discoveries = withTime(['all', ['!', ['to-boolean', ['get', 'fieldNpdid']]], hcFilter(state), state.producingOnly ? ['==', 1, 0] : ['all']], time, ['get', 'discoveryYear']);
  const pipelines = withTime(state.showInactive ? ['all'] : ['==', ['get', 'phase'], 'IN SERVICE'], time, ['get', 'startYear'], ['get', 'startup']);
  const subsea = withTime(['all', ['==', ['get', 'category'], 'subsea'], state.showInactive ? true : ['get', 'active']], time, ['get', 'startup']);
  const surface = withTime(
    // thousands of compressor stations in North America: only from zoom 5
    ['all', ['!=', ['get', 'category'], 'subsea'], ['!', ['in', ['get', 'category'], ['literal', DOWNSTREAM]]], state.showInactive ? true : ['get', 'active'], ['any', ['!=', ['get', 'category'], 'compressor'], ['>=', ['zoom'], 5]]],
    time,
    ['get', 'startup'],
  );
  // merged bubbles only carry production, name and type: with a filter or a company in focus every field is shown on its own
  const clustered = !company && !time && (state.hcFilter ?? 'all') === 'all' && !state.minProductionKboed && !state.minAreaKm2 && !(state.countries?.length);
  const downstream = withTime(['all', ['in', ['get', 'category'], ['literal', DOWNSTREAM]], state.showInactive ? true : ['get', 'active']], time, ['get', 'startup']);
  // size by capacity (kboe/d): 0.8× for a small terminal, up to 1.2× for the largest refineries and LNG plants
  const capScale = ['min', 1.2, ['+', 0.8, ['/', ['coalesce', ['get', 'cap'], 0], 1000]]];

  return [
    // --- Infrastructure density – a glow where platforms and plants cluster, fading out as they appear -------
    {
      group: 'density',
      layer: {
        id: 'density-heat',
        type: 'heatmap',
        source: 'density',
        maxzoom: 7.5,
        paint: {
          // n = facilities in a 0.25° cell; log so the Gulf of Mexico doesn't drown out everything else
          'heatmap-weight': ['min', 1, ['/', ['ln', ['+', 1, ['get', 'n']]], 4]],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 1.1, 4, 1.4, 7, 2],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 6, 3, 14, 5, 24, 7, 40],
          'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.7, 4.5, 0.6, 7, 0],
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0, 'rgba(251,191,36,0)',
            0.15, dark ? 'rgba(251,191,36,0.25)' : 'rgba(251,191,36,0.3)',
            0.4, 'rgba(249,115,22,0.55)',
            0.7, 'rgba(234,88,12,0.75)',
            1, 'rgba(190,24,93,0.85)',
          ],
        },
      },
    },
    // --- Block grid -------------------------------------------------------
    {
      group: 'grid',
      layer: {
        id: 'grid-line',
        type: 'line',
        source: 'grid',
        paint: { 'line-color': dark ? '#334155' : '#94a3b8', 'line-width': 0.6, 'line-opacity': 0.8 },
      },
    },
    {
      group: 'grid',
      layer: {
        id: 'grid-label',
        type: 'symbol',
        source: 'grid',
        minzoom: 5,
        layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-font': textFont },
        paint: { 'text-color': dark ? '#64748b' : '#64748b' },
      },
    },
    // --- Licences ---------------------------------------------------------
    {
      group: 'licences',
      layer: {
        id: 'licences-fill',
        type: 'fill',
        source: 'licences',
        paint: { 'fill-color': '#60a5fa', 'fill-opacity': hover(0.18, 0.05) },
      },
    },
    {
      group: 'licences',
      layer: {
        id: 'licences-line',
        type: 'line',
        source: 'licences',
        paint: { 'line-color': '#60a5fa', 'line-width': selected(2.5, 0.8), 'line-opacity': 0.7 },
      },
    },
    // --- Discoveries ------------------------------------------------------
    {
      group: 'discoveries',
      layer: {
        id: 'discoveries-fill',
        type: 'fill',
        source: 'discoveries',
        filter: discoveries,
        paint: { 'fill-color': match('hc', HC_COLORS, HC_FALLBACK), 'fill-opacity': hover(0.45, 0.2) },
      },
    },
    {
      group: 'discoveries',
      layer: {
        id: 'discoveries-line',
        type: 'line',
        source: 'discoveries',
        filter: discoveries,
        paint: {
          'line-color': selected('#ffffff', match('hc', HC_COLORS, HC_FALLBACK)),
          'line-width': selected(2.5, 1),
          'line-dasharray': [2, 1.5],
        },
      },
    },
    // --- Fields -----------------------------------------------------------
    {
      group: 'fields',
      layer: {
        id: 'fields-fill',
        type: 'fill',
        source: 'fields',
        filter: fields,
        paint: {
          'fill-color': fieldFill(state.fieldColor, company),
          'fill-opacity': company
            ? hover(0.9, ['case', inCompany, ['interpolate', ['linear'], ['to-number', ['feature-state', 'cshare'], 0], 0, 0.35, 100, 0.9], 0.25])
            : hover(0.85, ['case', ['==', ['get', 'status'], 'Shut down'], 0.25, 0.6]),
        },
      },
    },
    {
      group: 'fields',
      layer: {
        id: 'fields-line',
        type: 'line',
        source: 'fields',
        filter: fields,
        paint: {
          'line-color': selected('#ffffff', dark ? 'rgba(255,255,255,0.35)' : 'rgba(15,23,42,0.45)'),
          'line-width': selected(3, 0.7),
        },
      },
    },
    // --- Pipelines --------------------------------------------------------
    {
      group: 'pipelines',
      layer: {
        id: 'pipelines-line',
        type: 'line',
        source: 'pipelines',
        filter: pipelines,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': selected('#ffffff', match('medium', PIPE_COLORS, '#cbd5e1')),
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            4, ['*', ['coalesce', ['get', 'dimension'], 10], 0.03],
            9, ['*', ['coalesce', ['get', 'dimension'], 10], 0.12],
          ] as unknown as ExpressionSpecification,
          'line-opacity': hover(1, ['case', ['==', ['get', 'phase'], 'IN SERVICE'], 0.85, 0.35]),
        },
      },
    },
    {
      group: 'pipelines',
      layer: {
        id: 'pipelines-label',
        type: 'symbol',
        source: 'pipelines',
        minzoom: 6,
        filter: pipelines,
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'label'], ''],
          'text-size': 10,
          'text-font': textFont,
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.2 },
      },
    },
    // --- Wellbores --------------------------------------------------------
    {
      group: 'wellbores',
      layer: {
        id: 'wellbores-circle',
        type: 'circle',
        source: 'wellbores',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 1, 10, 3.5] as unknown as ExpressionSpecification,
          'circle-color': [
            'match', ['get', 'content'],
            ['OIL', 'OIL SHOWS'], HC_COLORS.OIL,
            ['GAS', 'GAS SHOWS'], HC_COLORS.GAS,
            ['OIL/GAS', 'OIL/GAS SHOWS', 'OIL/GAS/CONDENSATE'], HC_COLORS['OIL/GAS'],
            'GAS/CONDENSATE', HC_COLORS['GAS/CONDENSATE'],
            'DRY', dark ? '#475569' : '#94a3b8',
            dark ? '#64748b' : '#a1a1aa',
          ] as unknown as ExpressionSpecification,
          'circle-stroke-width': selected(2, 0),
          'circle-stroke-color': '#fff',
          'circle-opacity': 0.85,
        },
      },
    },
    // --- Subsea templates -------------------------------------------------
    {
      group: 'subsea',
      layer: {
        id: 'subsea-halo',
        type: 'circle',
        source: 'facilities',
        minzoom: 5,
        filter: subsea,
        paint: {
          'circle-radius': 9,
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': selected(2.5, hover(1.5, 0)),
        },
      },
    },
    {
      group: 'subsea',
      layer: {
        id: 'subsea-icon',
        type: 'symbol',
        source: 'facilities',
        minzoom: 5,
        filter: subsea,
        layout: {
          'icon-image': 'fc-subsea',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.35, 10, 0.75] as unknown as ExpressionSpecification,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: { 'icon-opacity': ['case', ['get', 'active'], 0.95, 0.35] as unknown as ExpressionSpecification },
      },
    },
    // --- Gas flaring (VIIRS) – circle area ∝ gas flared in the latest year ----------
    {
      group: 'flaring',
      layer: {
        id: 'flaring-circle',
        type: 'circle',
        source: 'flares',
        paint: {
          // latest = million m³ flared in the latest year
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            2, ['max', 1.5, ['*', 0.3, ['sqrt', ['coalesce', ['get', 'latest'], 0]]]],
            6, ['max', 2.5, ['*', 0.8, ['sqrt', ['coalesce', ['get', 'latest'], 0]]]],
            10, ['max', 4, ['*', 1.3, ['sqrt', ['coalesce', ['get', 'latest'], 0]]]],
          ] as unknown as ExpressionSpecification,
          'circle-color': FLARE_COLOR,
          'circle-opacity': ['case', ['>', ['coalesce', ['get', 'latest'], 0], 0.5], 0.55, 0.2] as unknown as ExpressionSpecification,
          'circle-stroke-color': selected('#ffffff', hover('#ffffff', '#c2410c')),
          'circle-stroke-width': selected(2.5, hover(2, 0.6)),
        },
      },
    },
    // --- Refineries, LNG plants & terminals – smaller and fainter, under the production facilities --------
    {
      group: 'downstream',
      layer: {
        id: 'downstream-halo',
        type: 'circle',
        source: 'facilities',
        filter: downstream,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 6, 10, 14] as unknown as ExpressionSpecification,
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': selected(3, hover(2, 0)),
        },
      },
    },
    {
      group: 'downstream',
      layer: {
        id: 'downstream-icon',
        type: 'symbol',
        source: 'facilities',
        filter: downstream,
        layout: {
          'icon-image': ['concat', 'fc-', ['get', 'category'], ['case', ['get', 'processing'], '-p', '']] as unknown as ExpressionSpecification,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 2, ['*', 0.3, capScale], 6, ['*', 0.5, capScale], 9, ['*', 0.85, capScale], 11, 1] as unknown as ExpressionSpecification,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'cap'], 0]] as unknown as ExpressionSpecification,
        },
        paint: {
          'icon-opacity': ['interpolate', ['linear'], ['zoom'], 3, ['case', ['get', 'active'], 0.5, 0.25], 7, ['case', ['get', 'active'], 0.95, 0.4]] as unknown as ExpressionSpecification,
        },
      },
    },
    {
      group: 'downstream',
      layer: {
        id: 'downstream-label',
        type: 'symbol',
        source: 'facilities',
        minzoom: 8,
        filter: downstream,
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 10,
          'text-font': textFont,
          'text-offset': [0, 1.2],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.2 },
      },
    },
    // --- Surface facilities (icons by type) --------------------------------
    {
      group: 'facilities',
      layer: {
        id: 'facilities-halo',
        type: 'circle',
        source: 'facilities',
        filter: surface,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 8, 10, 15] as unknown as ExpressionSpecification,
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': selected(3, hover(2, 0)),
        },
      },
    },
    {
      group: 'facilities',
      layer: {
        id: 'facilities-icon',
        type: 'symbol',
        source: 'facilities',
        filter: surface,
        layout: {
          'icon-image': ['concat', 'fc-', ['get', 'category'], ['case', ['get', 'processing'], '-p', '']] as unknown as ExpressionSpecification,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 4, 0.55, 8, 0.85, 11, 1.1] as unknown as ExpressionSpecification,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': ['case', ['get', 'processing'], 0, 1] as unknown as ExpressionSpecification,
        },
        paint: { 'icon-opacity': ['case', ['get', 'active'], 1, 0.4] as unknown as ExpressionSpecification },
      },
    },
    // --- Production bubbles merged per hub (zoomed out) ------------------------------------------------
    ...(clustered
      ? [
          {
            group: 'bubbles' as const,
            layer: {
              id: 'clusters-circle',
              type: 'circle',
              source: 'prodclusters',
              maxzoom: CLUSTER_UNTIL,
              filter: ['>', ['coalesce', ['get', 'oe12'], 0], 0],
              layout: { 'circle-sort-key': ['-', 0, ['get', 'oe12']] },
              paint: {
                // summed production of a whole basin: smaller per unit than a single field's bubble far out, the
                // same size as the single bubbles by the time they take over (zoom 7)
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, ['*', ['sqrt', ['get', 'oe12']], 0.9], 3, ['*', ['sqrt', ['get', 'oe12']], 1.8], 5, ['*', ['sqrt', ['get', 'oe12']], 3.2], 7, ['*', ['sqrt', ['get', 'oe12']], 6.1]],
                'circle-color': match('hc', HC_COLORS, HC_FALLBACK),
                'circle-opacity': hover(0.75, 0.45),
                'circle-stroke-color': match('hc', HC_COLORS, HC_FALLBACK),
                // a merged bubble gets a heavier outline
                'circle-stroke-width': ['case', ['>', ['get', 'n'], 1], 2, 1.2],
              },
            } as LayerSpecification,
          },
          {
            group: 'bubbles' as const,
            layer: {
              id: 'clusters-label',
              type: 'symbol',
              source: 'prodclusters',
              maxzoom: CLUSTER_UNTIL,
              minzoom: 2.5,
              // the biggest hubs first, more as you zoom in
              filter: ['any', ['>', ['get', 'oe12'], 40], ['all', ['>=', ['zoom'], 3.5], ['>', ['get', 'oe12'], 12]], ['all', ['>=', ['zoom'], 4.5], ['>', ['get', 'oe12'], 3]]],
              layout: {
                'text-field': [
                  'concat',
                  ['get', 'name'],
                  ['case', ['>', ['get', 'n'], 1], ['concat', ' + ', ['to-string', ['-', ['get', 'n'], 1]]], ''],
                  '\n',
                  ['to-string', ['round', ['*', ['get', 'oe12'], KBOED]]],
                  ' kboe/d',
                ],
                'text-size': 10.5,
                'text-font': textFont,
                'text-optional': true,
              },
              paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.4 },
            } as LayerSpecification,
          },
        ]
      : []),
    // --- Production bubbles (field label points) ---------------------------
    {
      group: 'bubbles',
      layer: {
        id: 'bubbles-circle',
        type: 'circle',
        source: 'fieldpoints',
        ...(clustered ? { minzoom: CLUSTER_UNTIL } : {}),
        filter: [
          'all',
          ['>', ['coalesce', ['get', 'oe12'], 0], 0],
          minValue('oe12', state.minProductionKboed / 17.23),
          minValue('areaKm2', state.minAreaKm2),
          hcFilter(state),
        ] as unknown as ExpressionSpecification,
        layout: { 'circle-sort-key': ['-', 0, ['get', 'oe12']] as unknown as ExpressionSpecification },
        paint: {
          // area ∝ production (or equity production when a company is in focus)
          'circle-radius': (() => {
            const v = company ? ['*', ['get', 'oe12'], ['/', ['to-number', ['feature-state', 'cshare'], 0], 100]] : ['get', 'oe12'];
            return ['interpolate', ['linear'], ['zoom'], 4, ['*', ['sqrt', v], 3.5], 8, ['*', ['sqrt', v], 7]] as unknown as ExpressionSpecification;
          })(),
          'circle-color': match('hc', HC_COLORS, HC_FALLBACK),
          'circle-opacity': hover(0.75, 0.45),
          'circle-stroke-color': selected('#ffffff', match('hc', HC_COLORS, HC_FALLBACK)),
          'circle-stroke-width': selected(3, 1.2),
        },
      },
    },
    {
      group: 'bubbles',
      layer: {
        id: 'bubbles-label',
        type: 'symbol',
        source: 'fieldpoints',
        minzoom: clustered ? CLUSTER_UNTIL : 4.5,
        filter: [
          'all',
          ['>', ['coalesce', ['get', 'oe12'], 0], 3],
          minValue('oe12', state.minProductionKboed / 17.23),
          minValue('areaKm2', state.minAreaKm2),
          hcFilter(state),
        ] as unknown as ExpressionSpecification,
        layout: {
          'text-field': ['concat', ['get', 'name'], '\n', ['to-string', ['round', ['*', ['get', 'oe12'], 17.23]]], ' kboe/d'] as unknown as ExpressionSpecification,
          'text-size': 10.5,
          'text-font': textFont,
          'text-optional': true,
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.4 },
      },
    },
    // --- Labels on top ----------------------------------------------------
    {
      group: 'fields',
      layer: {
        id: 'fields-label',
        type: 'symbol',
        source: 'fields',
        minzoom: 5.5,
        filter: fields,
        layout: {
          'text-field': ['get', 'name'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 5.5, 10, 9, 14] as unknown as ExpressionSpecification,
          'text-font': textFont,
          'text-max-width': 8,
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.5 },
      },
    },
    {
      group: 'facilities',
      layer: {
        id: 'facilities-label',
        type: 'symbol',
        source: 'facilities',
        minzoom: 7.5,
        filter: surface,
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 10.5,
          'text-font': textFont,
          'text-offset': [0, 1.3],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.2 },
      },
    },
  ];
}

/** Click priority: points first, then lines, then polygons. */
export const INTERACTIVE_LAYERS = [
  // merged bubbles (only below zoom 7) first: a click zooms in until the platforms under them come apart
  'clusters-circle',
  'facilities-icon',
  'downstream-icon',
  'subsea-icon',
  'flaring-circle',
  'bubbles-circle',
  'wellbores-circle',
  'pipelines-line',
  'discoveries-fill',
  'fields-fill',
  'licences-fill',
];
