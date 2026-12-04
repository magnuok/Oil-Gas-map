import type { ExpressionSpecification, LayerSpecification, Map as MLMap } from 'maplibre-gl';
import type { CountriesFile, CountryOutlineProps, TradeFile, TradeFlow, WorldFuel, WorldLayers, WorldMetric } from '../types';
import { FLOW_GROUP, flowsForFuel, formatFlow } from '../lib/energy';
import { LABEL_FONT } from './basemap';

/**
 * Global "World energy" layers: a country choropleth (production / consumption / net balance from
 * Our World in Data) and animated oil & gas trade flows (Energy Institute). They are independent of
 * the selected regions and are only loaded when switched on.
 */
export const WORLD_SOURCES = {
  countries: 'world-countries',
  labels: 'world-country-labels',
  flows: 'world-flows',
  nodes: 'world-nodes',
} as const;
export const WORLD_INTERACTIVE = ['world-flows-hit', 'world-countries-fill'];
/** Every layer id buildWorldLayers can emit – removed before re-adding so toggled-off layers disappear. */
export const WORLD_LAYER_IDS = [
  'world-countries-fill', 'world-countries-line', 'world-countries-label',
  'world-flows-base', 'world-flows-dash', 'world-flows-hit', 'world-flows-arrow', 'world-nodes-circle', 'world-nodes-label',
];

export const FLOW_COLORS = { oil: '#4ade80', gas: '#f87171' } as const;
/** Diverging ramp for production − consumption (TWh/year): orange = net importer, blue = net exporter */
export const BALANCE_RAMP: [number, string][] = [
  [-4000, '#c2410c'],
  [-1000, '#f97316'],
  [-200, '#fdba74'],
  [0, '#94a3b8'],
  [200, '#7dd3fc'],
  [1000, '#0ea5e9'],
  [4000, '#1d4ed8'],
];
/** Sequential ramp for production or consumption (TWh/year); first stop depends on the basemap */
export const VOLUME_RAMP: [number, string][] = [
  [0, '#1e293b'],
  [50, '#3b0764'],
  [300, '#7e22ce'],
  [1000, '#db2777'],
  [3000, '#f97316'],
  [8000, '#facc15'],
  [20000, '#fef9c3'],
];

export interface CountryFeatureProps extends CountryOutlineProps {
  oilProd: number | null;
  gasProd: number | null;
  oilCons: number | null;
  gasCons: number | null;
  hasOil: boolean;
  hasGas: boolean;
}

/** Joins the Natural Earth outlines with the OWID energy table (both keyed on ISO3). */
export function buildCountriesData(
  outlines: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, CountryOutlineProps>,
  energy: CountriesFile,
): { polygons: GeoJSON.FeatureCollection; labels: GeoJSON.FeatureCollection } {
  const byCode = new Map(energy.countries.map((c) => [c.code, c]));
  const polygons: GeoJSON.Feature[] = [];
  const labels: GeoJSON.Feature[] = [];
  for (const f of outlines.features) {
    const e = byCode.get(f.properties.code);
    const props: CountryFeatureProps = {
      ...f.properties,
      oilProd: e?.oilProductionTwh ?? null,
      gasProd: e?.gasProductionTwh ?? null,
      oilCons: e?.oilConsumptionTwh ?? null,
      gasCons: e?.gasConsumptionTwh ?? null,
      hasOil: e?.oilProductionTwh != null || e?.oilConsumptionTwh != null,
      hasGas: e?.gasProductionTwh != null || e?.gasConsumptionTwh != null,
    };
    polygons.push({ type: 'Feature', geometry: f.geometry, properties: props });
    labels.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [f.properties.lx, f.properties.ly] }, properties: props });
  }
  return { polygons: { type: 'FeatureCollection', features: polygons }, labels: { type: 'FeatureCollection', features: labels } };
}

export interface FlowFeatureProps {
  id: string;
  from: string;
  to: string;
  name: string;
  /** hover text: "26.7 bcm pipeline gas · 8.4 bcm LNG (2024)" */
  sub: string;
  group: 'oil' | 'gas';
  mtoe: number;
}

/** Quadratic arc bowed to the right of the travel direction so A→B and B→A do not overlap. */
function arc(a: [number, number], b: [number, number], steps = 32): [number, number][] {
  let [bx, by] = b;
  const [ax, ay] = a;
  if (bx - ax > 180) bx -= 360;
  if (bx - ax < -180) bx += 360;
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const bow = Math.min(0.22 * len, 18);
  const cx = (ax + bx) / 2 + (dy / len) * bow;
  const cy = (ay + by) / 2 - (dx / len) * bow;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    pts.push([u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by]);
  }
  return pts;
}

/** One arc per (exporter, importer, oil|gas); flows of the same pair are merged and listed in `sub`. */
export function buildFlowsData(trade: TradeFile, fuel: WorldFuel): { flows: GeoJSON.FeatureCollection; nodes: GeoJSON.FeatureCollection } {
  const nodes = new Map(trade.nodes.map((n) => [n.id, n]));
  const merged = new Map<string, { parts: TradeFlow[]; mtoe: number }>();
  for (const f of flowsForFuel(trade, fuel)) {
    const key = `${f.from}|${f.to}|${FLOW_GROUP[f.fuel]}`;
    const m = merged.get(key) ?? { parts: [], mtoe: 0 };
    m.parts.push(f);
    m.mtoe += f.mtoe;
    merged.set(key, m);
  }
  const flows: GeoJSON.Feature[] = [];
  const nodeMax = new Map<string, number>();
  for (const [key, m] of merged) {
    const [from, to, group] = key.split('|') as [string, string, 'oil' | 'gas'];
    const a = nodes.get(from), b = nodes.get(to);
    if (!a || !b) continue;
    nodeMax.set(from, Math.max(nodeMax.get(from) ?? 0, m.mtoe));
    nodeMax.set(to, Math.max(nodeMax.get(to) ?? 0, m.mtoe));
    const props: FlowFeatureProps = {
      id: key,
      from,
      to,
      name: `${a.name} → ${b.name}`,
      sub: `${m.parts.map(formatFlow).join(' · ')} (${m.parts[0].year})`,
      group,
      mtoe: Math.round(m.mtoe * 10) / 10,
    };
    flows.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: arc([a.lon, a.lat], [b.lon, b.lat]) }, properties: props });
  }
  // thick arcs first so thin ones stay visible on top
  flows.sort((x, y) => (y.properties as FlowFeatureProps).mtoe - (x.properties as FlowFeatureProps).mtoe);
  const nodeFeatures: GeoJSON.Feature[] = trade.nodes
    .filter((n) => n.aggregate && nodeMax.has(n.id))
    .map((n) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [n.lon, n.lat] }, properties: { id: n.id, name: n.name, mtoe: nodeMax.get(n.id) } }));
  return { flows: { type: 'FeatureCollection', features: flows }, nodes: { type: 'FeatureCollection', features: nodeFeatures } };
}

const num = (prop: string): ExpressionSpecification => ['coalesce', ['get', prop], 0] as unknown as ExpressionSpecification;
const fuelSum = (fuel: WorldFuel, oil: string, gas: string): ExpressionSpecification =>
  (fuel === 'oil' ? num(oil) : fuel === 'gas' ? num(gas) : ['+', num(oil), num(gas)]) as unknown as ExpressionSpecification;

/** TWh/year expression for the selected metric and fuel. */
export function countryValueExpr(metric: WorldMetric, fuel: WorldFuel): ExpressionSpecification {
  const prod = fuelSum(fuel, 'oilProd', 'gasProd');
  const cons = fuelSum(fuel, 'oilCons', 'gasCons');
  if (metric === 'production') return prod;
  if (metric === 'consumption') return cons;
  return ['-', prod, cons] as unknown as ExpressionSpecification;
}
const hasData = (fuel: WorldFuel): ExpressionSpecification =>
  (fuel === 'oil' ? ['get', 'hasOil'] : fuel === 'gas' ? ['get', 'hasGas'] : ['any', ['get', 'hasOil'], ['get', 'hasGas']]) as unknown as ExpressionSpecification;

const hover = (a: unknown, b: unknown) => ['case', ['boolean', ['feature-state', 'hover'], false], a, b] as unknown as ExpressionSpecification;
const selected = (a: unknown, b: unknown) => ['case', ['boolean', ['feature-state', 'selected'], false], a, b] as unknown as ExpressionSpecification;
const textFont = LABEL_FONT;

/** Dash patterns cycled each frame to make the flow direction visible (MapLibre "animate a line" technique). */
export const DASH_SEQUENCE: number[][] = [
  [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
  [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
];

const flowWidth = (factor: number, min = 0): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'],
    1, ['max', Math.max(min, 0.8), ['*', ['sqrt', ['get', 'mtoe']], 0.3 * factor]],
    4, ['max', Math.max(min, 1.5), ['*', ['sqrt', ['get', 'mtoe']], 1.1 * factor]],
  ] as unknown as ExpressionSpecification;

export function buildWorldLayers(state: WorldLayers, dark: boolean): LayerSpecification[] {
  const text = dark ? '#e2e8f0' : '#1e293b';
  const halo = dark ? '#0b1020' : '#ffffff';
  const value = countryValueExpr(state.metric, state.fuel);
  const ramp: [number, string][] =
    state.metric === 'balance'
      ? BALANCE_RAMP.map(([v, c]) => (v === 0 ? [v, dark ? '#475569' : '#cbd5e1'] : [v, c]))
      : VOLUME_RAMP.map(([v, c], i) => (i === 0 && !dark ? [v, '#e2e8f0'] : [v, c]));
  const minFlow = ['>=', ['get', 'mtoe'], state.minFlowMtoe] as unknown as ExpressionSpecification;
  const layers: LayerSpecification[] = [];

  if (state.countries) {
    layers.push(
      {
        id: 'world-countries-fill',
        type: 'fill',
        source: WORLD_SOURCES.countries,
        filter: hasData(state.fuel),
        paint: {
          'fill-color': ['interpolate', ['linear'], value, ...ramp.flat()] as unknown as ExpressionSpecification,
          'fill-opacity': hover(0.75, 0.45),
        },
      },
      {
        id: 'world-countries-line',
        type: 'line',
        source: WORLD_SOURCES.countries,
        paint: {
          'line-color': selected('#ffffff', dark ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.35)'),
          'line-width': selected(2.5, hover(1.6, 0.5)),
        },
      },
      {
        id: 'world-countries-label',
        type: 'symbol',
        source: WORLD_SOURCES.labels,
        minzoom: 2,
        filter: ['all', hasData(state.fuel), ['>', ['abs', value], 300]] as unknown as ExpressionSpecification,
        layout: {
          'text-field': [
            'concat',
            ['get', 'name'], '\n',
            state.metric === 'balance' ? ['case', ['>', value, 0], '+', ''] : '',
            ['number-format', ['round', value], { 'max-fraction-digits': 0 }], ' TWh',
          ] as unknown as ExpressionSpecification,
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 9, 4, 12] as unknown as ExpressionSpecification,
          'text-font': textFont,
          'text-optional': true,
        },
        paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.3 },
      },
    );
  }

  if (state.flows) {
    const color = ['match', ['get', 'group'], 'oil', FLOW_COLORS.oil, FLOW_COLORS.gas] as unknown as ExpressionSpecification;
    layers.push(
      {
        id: 'world-flows-base',
        type: 'line',
        source: WORLD_SOURCES.flows,
        filter: minFlow,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': color, 'line-width': flowWidth(1), 'line-opacity': hover(0.8, 0.4) },
      },
      {
        id: 'world-flows-dash',
        type: 'line',
        source: WORLD_SOURCES.flows,
        filter: minFlow,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': flowWidth(0.4), 'line-opacity': hover(0.95, 0.55), 'line-dasharray': DASH_SEQUENCE[0] },
      },
      {
        // wide invisible line so thin arcs are easy to hover
        id: 'world-flows-hit',
        type: 'line',
        source: WORLD_SOURCES.flows,
        filter: minFlow,
        paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': flowWidth(1, 10) },
      },
      {
        id: 'world-flows-arrow',
        type: 'symbol',
        source: WORLD_SOURCES.flows,
        filter: minFlow,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 140,
          'icon-image': ['concat', 'flow-arrow-', ['get', 'group']] as unknown as ExpressionSpecification,
          'icon-size': ['interpolate', ['linear'], ['sqrt', ['get', 'mtoe']], 1, 0.45, 14, 1] as unknown as ExpressionSpecification,
          'icon-rotation-alignment': 'map',
          'icon-pitch-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: { 'icon-opacity': 0.95 },
      },
      {
        id: 'world-nodes-circle',
        type: 'circle',
        source: WORLD_SOURCES.nodes,
        filter: minFlow,
        paint: {
          'circle-radius': 5,
          'circle-color': dark ? '#0b1020' : '#ffffff',
          'circle-stroke-color': dark ? '#cbd5e1' : '#475569',
          'circle-stroke-width': 1.5,
        },
      },
      {
        id: 'world-nodes-label',
        type: 'symbol',
        source: WORLD_SOURCES.nodes,
        filter: minFlow,
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 10,
          'text-font': textFont,
          'text-offset': [0, 0.9],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: { 'text-color': dark ? '#cbd5e1' : '#475569', 'text-halo-color': halo, 'text-halo-width': 1.2 },
      },
    );
  }
  return layers;
}

const PR = 2;
/** Arrowhead icons (one per flow colour), drawn pointing along +x = the line direction. */
export function addFlowArrowIcons(map: MLMap) {
  for (const [group, color] of Object.entries(FLOW_COLORS)) {
    const id = `flow-arrow-${group}`;
    if (map.hasImage(id)) continue;
    const size = 18;
    const c = document.createElement('canvas');
    c.width = c.height = size * PR;
    const g = c.getContext('2d')!;
    g.scale(PR, PR);
    g.beginPath();
    g.moveTo(3, 3);
    g.lineTo(size - 3, size / 2);
    g.lineTo(3, size - 3);
    g.lineTo(7, size / 2);
    g.closePath();
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = 'rgba(11,16,32,0.85)';
    g.stroke();
    map.addImage(id, g.getImageData(0, 0, c.width, c.height), { pixelRatio: PR });
  }
}
