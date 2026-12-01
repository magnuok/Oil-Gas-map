import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl';
import { FLARE_COLOR, HC_COLORS, HC_FALLBACK, PIPE_COLORS, PROD_RAMP } from '../config/colors';
import type { LayerId, LayerState } from '../types';

export const BASEMAPS = {
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
} as const;

/** GeoJSON sources: source id → file name in public/data/<region>/ */
export const SOURCES = {
  fields: 'fields',
  discoveries: 'discoveries',
  facilities: 'facilities',
  pipelines: 'pipelines',
  wellbores: 'wellbores',
  licences: 'licences',
  grid: 'quadrants',
  fieldpoints: 'fieldpoints',
  /** only filled by supplementary layer sources (public/data/extra/…), no file in the region snapshot */
  flares: 'flares',
} as const;
export type SourceId = keyof typeof SOURCES;
/** Sources that have no file in public/data/<region>/ – their data comes only from layer sources. */
export const EXTRA_ONLY_SOURCES = new Set<SourceId>(['flares']);

/** Which sources a UI layer needs (sources are lazily loaded the first time a layer is shown). */
export const LAYER_SOURCES: Record<LayerId, SourceId> = {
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
const fieldFilter = (state: LayerState, time?: TimeFilter): ExpressionSpecification =>
  [
    'all',
    state.showInactive ? ['all'] : ['!=', ['get', 'status'], 'Shut down'],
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

const textFont = ['Open Sans Semibold', 'Noto Sans Regular'];

/** Map layers, grouped by UI layer id. Order = draw order (bottom first). */
export function buildLayers(state: LayerState, company = false, time?: TimeFilter): { group: LayerId; layer: LayerSpecification }[] {
  const dark = state.basemap === 'dark';
  const halo = dark ? '#0b1020' : '#ffffff';
  const text = dark ? '#e2e8f0' : '#1e293b';
  const fields = fieldFilter(state, time);
  const discoveries = withTime(['!', ['to-boolean', ['get', 'fieldNpdid']]], time, ['get', 'discoveryYear']);
  const pipelines = withTime(state.showInactive ? ['all'] : ['==', ['get', 'phase'], 'IN SERVICE'], time, ['get', 'startYear'], ['get', 'startup']);
  const subsea = withTime(['all', ['==', ['get', 'category'], 'subsea'], state.showInactive ? true : ['get', 'active']], time, ['get', 'startup']);
  const surface = withTime(
    // thousands of compressor stations in North America: only from zoom 5
    ['all', ['!=', ['get', 'category'], 'subsea'], state.showInactive ? true : ['get', 'active'], ['any', ['!=', ['get', 'category'], 'compressor'], ['>=', ['zoom'], 5]]],
    time,
    ['get', 'startup'],
  );

  return [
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
    // --- Production bubbles (field label points) ---------------------------
    {
      group: 'bubbles',
      layer: {
        id: 'bubbles-circle',
        type: 'circle',
        source: 'fieldpoints',
        filter: [
          'all',
          ['>', ['coalesce', ['get', 'oe12'], 0], 0],
          minValue('oe12', state.minProductionKboed / 17.23),
          minValue('areaKm2', state.minAreaKm2),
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
        minzoom: 4.5,
        filter: [
          'all',
          ['>', ['coalesce', ['get', 'oe12'], 0], 3],
          minValue('oe12', state.minProductionKboed / 17.23),
          minValue('areaKm2', state.minAreaKm2),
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
  'facilities-icon',
  'subsea-icon',
  'flaring-circle',
  'bubbles-circle',
  'wellbores-circle',
  'pipelines-line',
  'discoveries-fill',
  'fields-fill',
  'licences-fill',
];
