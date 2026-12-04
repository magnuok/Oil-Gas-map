/**
 * Tankers on the map: one GeoJSON source of estimated positions (refreshed every few seconds so ships
 * move between AIS reports) and one of tracks (the selected ship's, or all of them).
 */
import type { LayerSpecification, Map as MLMap } from 'maplibre-gl';
import { VESSEL_CATEGORIES, VESSEL_COLORS, STALE_S, estimatePosition, underway, vesselId, type TracksFile, type Vessel, type VesselCategory } from '../lib/ais';
import { LABEL_FONT } from './basemap';

export const VESSEL_SOURCES = { vessels: 'ais-vessels', tracks: 'ais-tracks' } as const;
export const VESSEL_LAYER_IDS = ['ais-tracks-casing', 'ais-tracks-line', 'ais-vessels-icon', 'ais-vessels-label'];
export const VESSEL_INTERACTIVE = ['ais-vessels-icon'];

const PR = 2;
/** Ship silhouette pointing north (under way) or a round "stopped" marker. */
function drawShip(color: string, moving: boolean, size = 22): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size * PR;
  const g = c.getContext('2d')!;
  g.scale(PR, PR);
  const m = size / 2;
  g.fillStyle = color;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 1.6;
  g.lineJoin = 'round';
  g.beginPath();
  if (moving) {
    // pointed bow, square stern
    g.moveTo(m, 1.5);
    g.lineTo(m + 5, 8);
    g.lineTo(m + 5, size - 2.5);
    g.lineTo(m - 5, size - 2.5);
    g.lineTo(m - 5, 8);
    g.closePath();
  } else {
    g.ellipse(m, m, 4.6, 8.2, 0, 0, Math.PI * 2);
  }
  g.fill();
  g.stroke();
  return c;
}

export function addVesselIcons(map: MLMap) {
  for (const cat of VESSEL_CATEGORIES) {
    for (const moving of [true, false]) {
      const id = `ship-${cat}${moving ? '' : '-stop'}`;
      if (map.hasImage(id)) continue;
      const cv = drawShip(VESSEL_COLORS[cat], moving);
      map.addImage(id, cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height), { pixelRatio: PR });
    }
  }
}

const iconCache = new Map<string, string>();
export function shipIconUrl(cat: VesselCategory, moving = true) {
  const k = `${cat}-${moving}`;
  if (!iconCache.has(k)) iconCache.set(k, drawShip(VESSEL_COLORS[cat], moving, 18).toDataURL());
  return iconCache.get(k)!;
}

export interface VesselFeatureProps {
  id: string;
  kind: 'vessel';
  mmsi: number;
  name: string;
  cat: VesselCategory;
  icon: string;
  rot: number;
  stale: boolean;
  sog: number | null;
  dest: string | null;
}

/** Estimated positions of the vessels in the shown categories. */
export function buildVesselData(vessels: Vessel[], cats: Record<VesselCategory, boolean>, nowS: number): GeoJSON.FeatureCollection<GeoJSON.Point, VesselFeatureProps> {
  const features: GeoJSON.Feature<GeoJSON.Point, VesselFeatureProps>[] = [];
  for (const v of vessels) {
    if (!cats[v.c]) continue;
    const moving = underway(v);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: estimatePosition(v, nowS) },
      properties: {
        id: vesselId(v.m),
        kind: 'vessel',
        mmsi: v.m,
        name: v.n ?? `MMSI ${v.m}`,
        cat: v.c,
        icon: `ship-${v.c}${moving ? '' : '-stop'}`,
        rot: v.hdg ?? v.cog ?? 0,
        stale: nowS - v.ts > STALE_S,
        sog: v.sog,
        dest: v.dest ?? null,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Tracks as lines; `only` = one ship (the selected one), otherwise every ship in the shown categories. */
export function buildTrackData(tracks: TracksFile | null, vessels: Vessel[], cats: Record<VesselCategory, boolean>, only: number | null, nowS: number): GeoJSON.FeatureCollection {
  if (!tracks) return { type: 'FeatureCollection', features: [] };
  const features: GeoJSON.Feature[] = [];
  for (const v of vessels) {
    if (only != null ? v.m !== only : !cats[v.c]) continue;
    const t = tracks.tracks[v.m];
    if (!t || t.length < 1) continue;
    const coords = t.map(([lon, lat]) => [lon, lat]);
    // join the track to where the ship is drawn now
    coords.push(estimatePosition(v, nowS));
    // split at the antimeridian
    let part: number[][] = [coords[0]];
    for (let i = 1; i < coords.length; i++) {
      if (Math.abs(coords[i][0] - coords[i - 1][0]) > 180) {
        if (part.length > 1) features.push(line(part, v, only != null));
        part = [];
      }
      part.push(coords[i]);
    }
    if (part.length > 1) features.push(line(part, v, only != null));
  }
  return { type: 'FeatureCollection', features };
}
const line = (coordinates: number[][], v: Vessel, selected: boolean): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates },
  properties: { cat: v.c, selected },
});

export function buildVesselLayers(dark: boolean): LayerSpecification[] {
  const color = ['match', ['get', 'cat'], ...VESSEL_CATEGORIES.flatMap((c) => [c, VESSEL_COLORS[c]]), '#888'];
  return [
    {
      // halo so a track does not read as one more pipeline
      id: 'ais-tracks-casing',
      type: 'line',
      source: VESSEL_SOURCES.tracks,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': dark ? '#0b1020' : '#ffffff',
        'line-width': ['case', ['get', 'selected'], 6, 3.2] as never,
        'line-opacity': ['case', ['get', 'selected'], 0.85, 0.5] as never,
      },
    },
    {
      id: 'ais-tracks-line',
      type: 'line',
      source: VESSEL_SOURCES.tracks,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': color as never,
        'line-width': ['case', ['get', 'selected'], 3, 1.4] as never,
        'line-opacity': ['case', ['get', 'selected'], 1, 0.6] as never,
        'line-dasharray': [1.5, 1],
      },
    },
    {
      id: 'ais-vessels-icon',
      type: 'symbol',
      source: VESSEL_SOURCES.vessels,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-rotate': ['get', 'rot'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 5, 1, 9, 1.3],
        'symbol-sort-key': ['match', ['get', 'cat'], 'shuttle', 4, 'lng', 3, 'crude', 2, 'lpg', 1, 0],
      },
      paint: {
        'icon-opacity': ['case', ['get', 'stale'], 0.45, ['boolean', ['feature-state', 'hover'], false], 1, 0.95],
      },
    },
    {
      id: 'ais-vessels-label',
      type: 'symbol',
      source: VESSEL_SOURCES.vessels,
      minzoom: 7,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': LABEL_FONT,
        'text-size': 10.5,
        'text-offset': [0, 1.3],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': dark ? '#e2e8f0' : '#1e293b',
        'text-halo-color': dark ? '#0b1020' : '#ffffff',
        'text-halo-width': 1.4,
      },
    },
  ];
}
