import { useCallback, useEffect, useRef, useState } from 'react';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { PMTiles } from 'pmtiles';
import { REGIONS } from '../config/regions';
import { loadTileIndex, tilesUrl } from './tiles';
import type { BaseProps, FeatureKind } from '../types';

/** A position fix from the device (browser Geolocation API – GPS, Wi-Fi or cell). */
export interface UserLocation {
  lon: number;
  lat: number;
  /** metres, 95 % radius as reported by the device */
  accuracy: number;
  /** epoch ms */
  time: number;
}

export type LocateStatus = 'off' | 'asking' | 'on' | 'error';

/**
 * Watches the device position while `active`. Nothing leaves the device: the
 * position is only used in the browser to centre the map and rank nearby features.
 * Must be started from a user gesture so the browser's permission prompt makes sense.
 */
export function useGeolocation() {
  const [status, setStatus] = useState<LocateStatus>('off');
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watch = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    setStatus('off');
  }, []);

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setStatus('error');
      setError('This browser cannot share its location.');
      return;
    }
    if (!window.isSecureContext) {
      setStatus('error');
      setError('Location only works over HTTPS (or on localhost).');
      return;
    }
    if (watch.current != null) return;
    setStatus('asking');
    setError(null);
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        setLocation({ lon: p.coords.longitude, lat: p.coords.latitude, accuracy: p.coords.accuracy, time: p.timestamp });
        setStatus('on');
        setError(null);
      },
      (e) => {
        if (e.code === e.PERMISSION_DENIED) {
          if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
          watch.current = null;
          setStatus('error');
          setError('Location permission was denied. Allow location for this site in the browser settings (iPhone: Settings › Privacy › Location Services › Safari Websites).');
        } else {
          // position unavailable / timeout: keep watching, the next fix may succeed (e.g. GPS on a plane)
          setError(e.code === e.TIMEOUT ? 'Still waiting for a position fix…' : 'Position currently unavailable – keep the app open, a fix may come in.');
          setStatus((s) => (s === 'on' ? 'on' : 'asking'));
        }
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 30_000 },
    );
  }, []);

  useEffect(() => () => { if (watch.current != null) navigator.geolocation.clearWatch(watch.current); }, []);

  return { status, location, error, start, stop };
}

// --- geometry ---------------------------------------------------------------

const KM_PER_DEG_LAT = 110.574;
const KM_PER_DEG_LON_EQ = 111.32;

/** Great-circle distance in km. */
export function haversineKm(a: [number, number], b: [number, number]) {
  const R = 6371.0088;
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  const dLon = (b[0] - a[0]) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Local flat projection around the user – accurate to well under 1 % within a few hundred km. */
function projector(lon0: number, lat0: number) {
  const kx = KM_PER_DEG_LON_EQ * Math.cos((lat0 * Math.PI) / 180);
  return (c: number[]): [number, number] => {
    let dLon = c[0] - lon0;
    if (dLon > 180) dLon -= 360;
    else if (dLon < -180) dLon += 360;
    return [dLon * kx, (c[1] - lat0) * KM_PER_DEG_LAT];
  };
}

/** Closest point to the origin on segment a–b (projected km). */
function closestOnSegment(a: [number, number], b: [number, number]): [number, number] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / len2));
  return [a[0] + t * dx, a[1] + t * dy];
}

/** Ray casting: is the origin inside the ring (projected km)? */
function originInRing(ring: [number, number][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > 0 !== yj > 0 && 0 < ((xj - xi) * (0 - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Nearest point of a geometry to the user, in projected km, and whether the user is inside it. */
function nearestPoint(g: GeoJSON.Geometry, project: (c: number[]) => [number, number]): { p: [number, number]; inside: boolean } | null {
  let best: [number, number] | null = null;
  let bestD = Infinity;
  const consider = (p: [number, number]) => {
    const d = p[0] * p[0] + p[1] * p[1];
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  };
  const line = (coords: number[][]) => {
    const pts = coords.map(project);
    if (pts.length === 1) consider(pts[0]);
    for (let i = 1; i < pts.length; i++) consider(closestOnSegment(pts[i - 1], pts[i]));
    return pts;
  };
  const polygon = (rings: number[][][]) => {
    const projected = rings.map(line);
    // inside the outer ring and not in a hole
    return projected.length > 0 && originInRing(projected[0]) && !projected.slice(1).some(originInRing);
  };
  let inside = false;
  switch (g.type) {
    case 'Point': consider(project(g.coordinates)); break;
    case 'MultiPoint': g.coordinates.forEach((c) => consider(project(c))); break;
    case 'LineString': line(g.coordinates); break;
    case 'MultiLineString': g.coordinates.forEach(line); break;
    case 'Polygon': inside = polygon(g.coordinates); break;
    case 'MultiPolygon': for (const poly of g.coordinates) inside = polygon(poly) || inside; break;
    case 'GeometryCollection':
      for (const x of g.geometries) {
        const r = nearestPoint(x, project);
        if (r) { consider(r.p); inside ||= r.inside; }
      }
      break;
  }
  return best ? { p: inside ? [0, 0] : best, inside } : null;
}

// --- nearby search ----------------------------------------------------------

export interface NearbyItem {
  id: string;
  region: string;
  kind: FeatureKind;
  name: string;
  /** facility category / pipeline medium / field hydrocarbon type … */
  detail: string;
  operator: string | null;
  km: number;
  /** compass bearing from the user to the nearest point of the feature (degrees), null when inside */
  bearing: number | null;
  inside: boolean;
  props: BaseProps;
}

/** Layers searched for "near me" – wellbores and licences are left out (too many / not physical things to see). */
const NEARBY_SOURCES = ['fields', 'facilities', 'discoveries', 'pipelines'] as const;

/** Regions whose bounding box (grown by the search radius) contains the position. */
export function regionsAround(loc: { lon: number; lat: number }, radiusKm: number) {
  const padLat = radiusKm / KM_PER_DEG_LAT;
  const padLon = radiusKm / (KM_PER_DEG_LON_EQ * Math.max(0.1, Math.cos((loc.lat * Math.PI) / 180)));
  return REGIONS.filter(
    (r) =>
      r.available &&
      loc.lat >= r.bbox[1] - padLat && loc.lat <= r.bbox[3] + padLat &&
      loc.lon >= r.bbox[0] - padLon && loc.lon <= r.bbox[2] + padLon,
  ).sort((a, b) => area(a.bbox) - area(b.bbox));
}
const area = (b: [number, number, number, number]) => (b[2] - b[0]) * (b[3] - b[1]);

/** Rough bbox prefilter so we only run the exact geometry test on candidates. */
function bboxDistanceOk(g: GeoJSON.Geometry, project: (c: number[]) => [number, number], radiusKm: number) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') {
      const [x, y] = project(c as number[]);
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  if (g.type === 'GeometryCollection') g.geometries.forEach((x) => walk('coordinates' in x ? x.coordinates : []));
  else walk(g.coordinates);
  const dx = Math.max(w, 0, -e) === 0 ? 0 : Math.min(Math.abs(w), Math.abs(e));
  const dy = Math.max(s, 0, -n) === 0 ? 0 : Math.min(Math.abs(s), Math.abs(n));
  return dx * dx + dy * dy <= radiusKm * radiusKm;
}

function describe(p: BaseProps): string {
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  switch (p.kind) {
    case 'field': return [s(p.hc) ?? s(p.hcType), s(p.status)].filter(Boolean).join(' · ') || 'Field';
    case 'discovery': return ['Discovery', s(p.hc) ?? s(p.hcType)].filter(Boolean).join(' · ');
    case 'facility': return [s(p.category) === 'subsea' ? 'Subsea' : s(p.type) ?? s(p.category) ?? 'Facility', s(p.phase)].filter(Boolean).join(' · ');
    case 'pipeline': return ['Pipeline', s(p.medium)].filter(Boolean).join(' · ');
    default: return p.kind;
  }
}

/** The map's vector tiles (scripts/build-tiles.mjs), opened once per data version. */
let archive: { url: string; pm: PMTiles } | null = null;
async function atlas(): Promise<PMTiles | null> {
  const index = await loadTileIndex();
  const url = index ? tilesUrl(index)?.replace(/^pmtiles:\/\//, '') : null;
  if (!url) return null;
  if (archive?.url !== url) archive = { url, pm: new PMTiles(url) };
  return archive.pm;
}

const lonToX = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const latToY = (lat: number, z: number) => {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

/**
 * Everything within `radiusKm` of the position, nearest first. Reads the same vector tiles as the
 * map – only the few tiles around the position (cached by the service worker) – for every region,
 * independent of which regions and layers are shown. Features cut by tile edges are measured piece
 * by piece; the nearest piece counts.
 */
export async function findNearby(loc: { lon: number; lat: number }, radiusKm: number, limit = 200): Promise<{ items: NearbyItem[]; regions: string[] }> {
  const pm = await atlas();
  if (!pm) return { items: [], regions: [] };
  const project = projector(loc.lon, loc.lat);
  const padLat = radiusKm / KM_PER_DEG_LAT;
  const padLon = radiusKm / (KM_PER_DEG_LON_EQ * Math.max(0.1, Math.cos((loc.lat * Math.PI) / 180)));
  // the most detailed zoom (≤ 10, where every feature is in the tiles) that needs at most 36 tiles
  let z = 10, x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  for (; z >= 5; z--) {
    [x0, x1, y0, y1] = [lonToX(loc.lon - padLon, z), lonToX(loc.lon + padLon, z), latToY(loc.lat + padLat, z), latToY(loc.lat - padLat, z)];
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 36) break;
  }
  const tiles: { x: number; y: number }[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push({ x, y });
  const best = new Map<string, NearbyItem>();
  await Promise.all(
    tiles.map(async ({ x, y }) => {
      const res = await pm.getZxy(z, x, y).catch(() => undefined);
      if (!res?.data) return;
      const vt = new VectorTile(new Pbf(new Uint8Array(res.data)));
      for (const source of NEARBY_SOURCES) {
        const layer = vt.layers[source];
        if (!layer) continue;
        for (let i = 0; i < layer.length; i++) {
          const f = layer.feature(i).toGeoJSON(x, y, z);
          const p = f.properties as unknown as BaseProps;
          if (!p?.id || !f.geometry) continue;
          if (!bboxDistanceOk(f.geometry, project, radiusKm)) continue;
          const hit = nearestPoint(f.geometry, project);
          if (!hit) continue;
          const km = Math.hypot(hit.p[0], hit.p[1]);
          if (km > radiusKm || (best.get(p.id)?.km ?? Infinity) <= km) continue;
          best.set(p.id, {
            id: p.id,
            region: String(p.region ?? ''),
            kind: p.kind,
            name: p.name || (p.kind === 'facility' ? 'Unnamed platform' : 'Unnamed'),
            detail: describe(p),
            operator: p.operator ?? null,
            km,
            bearing: hit.inside ? null : ((Math.atan2(hit.p[0], hit.p[1]) * 180) / Math.PI + 360) % 360,
            inside: hit.inside,
            props: p,
          });
        }
      }
    }),
  );
  const items = [...best.values()].sort((a, b) => a.km - b.km);
  return { items: items.slice(0, limit), regions: [...new Set(items.map((i) => i.region))] };
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8];

export function formatKm(km: number) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

// --- links to navigation apps -------------------------------------------------

/** A point to hand to a maps app: the point itself, a line's middle vertex, or a polygon's vertex centroid. */
export function representativePoint(g: GeoJSON.Geometry | null | undefined): [number, number] | null {
  if (!g) return null;
  const avg = (cs: number[][]): [number, number] => {
    let x = 0, y = 0;
    for (const c of cs) { x += c[0]; y += c[1]; }
    return [x / cs.length, y / cs.length];
  };
  switch (g.type) {
    case 'Point': return [g.coordinates[0], g.coordinates[1]];
    case 'MultiPoint': return g.coordinates.length ? avg(g.coordinates) : null;
    case 'LineString': { const c = g.coordinates[Math.floor(g.coordinates.length / 2)]; return c ? [c[0], c[1]] : null; }
    case 'MultiLineString': return representativePoint({ type: 'LineString', coordinates: [...g.coordinates].sort((a, b) => b.length - a.length)[0] ?? [] });
    case 'Polygon': return g.coordinates[0]?.length ? avg(g.coordinates[0].slice(0, -1)) : null;
    case 'MultiPolygon': {
      const biggest = [...g.coordinates].sort((a, b) => (b[0]?.length ?? 0) - (a[0]?.length ?? 0))[0];
      return biggest ? representativePoint({ type: 'Polygon', coordinates: biggest }) : null;
    }
    case 'GeometryCollection': return representativePoint(g.geometries[0]);
  }
}

/** Google Maps / Apple Maps links – with driving directions for things you can actually drive to. */
export function mapAppLinks(point: [number, number], name: string, directions: boolean) {
  const ll = `${point[1].toFixed(5)},${point[0].toFixed(5)}`;
  const q = encodeURIComponent(name);
  return directions
    ? {
        google: `https://www.google.com/maps/dir/?api=1&destination=${ll}`,
        apple: `https://maps.apple.com/?daddr=${ll}&q=${q}`,
      }
    : {
        google: `https://www.google.com/maps/search/?api=1&query=${ll}`,
        apple: `https://maps.apple.com/?ll=${ll}&q=${q}&t=k`,
      };
}
