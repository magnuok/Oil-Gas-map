import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl';
import { EVENT_KIND_COLORS, HISTORY_EVENTS } from '../config/historyEvents';
import { HC_COLORS } from '../config/colors';
import { fmtEnergy, seriesValue } from '../lib/history';
import type { HistoryFile, HistoryFuel } from '../types';
import { LABEL_FONT } from './basemap';

/**
 * "History" timeline layers: one production bubble per country for the selected year (area ∝ TWh)
 * and markers for the storyline events that have happened by that year.
 */
export const HISTORY_SOURCES = { bubbles: 'history-bubbles', events: 'history-events' } as const;
export const HISTORY_INTERACTIVE = ['history-events-circle', 'history-bubbles-circle'];
export const HISTORY_LAYER_IDS = [
  'history-bubbles-circle', 'history-bubbles-label',
  'history-events-pulse', 'history-events-circle', 'history-events-label',
];

export interface HistoryBubbleProps {
  code: string;
  name: string;
  year: number;
  /** TWh for the selected fuel */
  value: number;
  oil: number | null;
  gas: number | null;
  approx: boolean;
  /** hover text */
  sub: string;
}

export interface HistoryEventProps {
  id: string;
  year: number;
  title: string;
  kind: string;
  active: boolean;
}

export function buildHistoryBubbles(h: HistoryFile, fuel: HistoryFuel, year: number): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const s of h.countries) {
    const value = seriesValue(s, fuel, year);
    if (value == null || value <= 0) continue;
    const oil = seriesValue(s, 'oil', year), gas = seriesValue(s, 'gas', year);
    const approx = (s.approxUntil ?? 0) >= year;
    const parts = [oil ? `oil ${fmtEnergy(oil, 'oil')}` : null, gas ? `gas ${fmtEnergy(gas, 'gas')}` : null].filter(Boolean);
    const props: HistoryBubbleProps = {
      code: s.code, name: s.name, year, value, oil, gas, approx,
      sub: `${year} · ${parts.join(' · ')}${approx ? ' · approximate' : ''}`,
    };
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: props });
  }
  // big bubbles first so small ones are drawn (and picked) on top
  features.sort((a, b) => (b.properties as HistoryBubbleProps).value - (a.properties as HistoryBubbleProps).value);
  return { type: 'FeatureCollection', features };
}

export function buildHistoryEvents(year: number, activeId: string | null): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: HISTORY_EVENTS.filter((e) => e.year <= year).map((e) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [e.lon, e.lat] },
      properties: { id: e.id, year: e.year, title: e.title, kind: e.kind, active: e.id === activeId } satisfies HistoryEventProps,
    })),
  };
}

const textFont = LABEL_FONT;
const hover = (a: unknown, b: unknown) => ['case', ['boolean', ['feature-state', 'hover'], false], a, b] as unknown as ExpressionSpecification;
const kindColor = ['match', ['get', 'kind'], ...Object.entries(EVENT_KIND_COLORS).flat(), '#ffffff'] as unknown as ExpressionSpecification;

/** Bubble radius in px: area ∝ value, scaled so that ~10 000 TWh (today's US oil) is ~45 px at zoom 2. */
const radius = (zoomFactor: number): ExpressionSpecification =>
  ['*', ['sqrt', ['get', 'value']], zoomFactor] as unknown as ExpressionSpecification;

export function buildHistoryLayers(fuel: HistoryFuel, dark: boolean): LayerSpecification[] {
  const text = dark ? '#e2e8f0' : '#1e293b';
  const halo = dark ? '#0b1020' : '#ffffff';
  const fill = fuel === 'gas' ? HC_COLORS.GAS : fuel === 'oil' ? HC_COLORS.OIL : '#f59e0b';
  return [
    {
      id: 'history-bubbles-circle',
      type: 'circle',
      source: HISTORY_SOURCES.bubbles,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, radius(0.3), 3, radius(0.6), 6, radius(1.4)] as unknown as ExpressionSpecification,
        'circle-color': fill,
        'circle-opacity': hover(0.7, 0.42),
        'circle-stroke-color': fill,
        'circle-stroke-width': hover(2, 1.2),
        'circle-stroke-opacity': 0.9,
        'circle-radius-transition': { duration: 300 },
      },
    },
    {
      id: 'history-bubbles-label',
      type: 'symbol',
      source: HISTORY_SOURCES.bubbles,
      filter: ['>', ['get', 'value'], 150] as unknown as ExpressionSpecification,
      layout: {
        'text-field': ['get', 'name'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 1, 9, 4, 12] as unknown as ExpressionSpecification,
        'text-font': textFont,
        'text-optional': true,
        'symbol-sort-key': ['-', 0, ['get', 'value']] as unknown as ExpressionSpecification,
      },
      paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.3 },
    },
    {
      id: 'history-events-pulse',
      type: 'circle',
      source: HISTORY_SOURCES.events,
      filter: ['get', 'active'] as unknown as ExpressionSpecification,
      paint: {
        'circle-radius': 18,
        'circle-color': kindColor,
        'circle-opacity': 0.25,
        'circle-stroke-color': kindColor,
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': 0.6,
      },
    },
    {
      id: 'history-events-circle',
      type: 'circle',
      source: HISTORY_SOURCES.events,
      paint: {
        'circle-radius': ['case', ['get', 'active'], 7, hover(6, 4.5)] as unknown as ExpressionSpecification,
        'circle-color': kindColor,
        'circle-stroke-color': halo,
        'circle-stroke-width': 1.5,
      },
    },
    {
      id: 'history-events-label',
      type: 'symbol',
      source: HISTORY_SOURCES.events,
      filter: ['any', ['get', 'active'], ['>=', ['zoom'], 3.5]] as unknown as ExpressionSpecification,
      layout: {
        'text-field': ['concat', ['to-string', ['get', 'year']], ' · ', ['get', 'title']] as unknown as ExpressionSpecification,
        'text-size': 10.5,
        'text-font': textFont,
        'text-offset': [0, 1.1],
        'text-anchor': 'top',
        'text-max-width': 14,
        'text-optional': true,
        'symbol-sort-key': ['case', ['get', 'active'], 0, 1] as unknown as ExpressionSpecification,
      },
      paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.3 },
    },
  ];
}
