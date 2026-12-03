/**
 * Live tanker positions (scripts/fetch-ais.mjs → ais/vessels.json + tracks.json).
 *
 * The files are rewritten every hour (every 4 hours from a private repository) by .github/workflows/ais.yml (in the R2 bucket under live/, outside
 * the versioned data) or locally by `npm run data:ais`. Between reports the map moves each ship along its
 * course at its speed (dead reckoning), for at most {@link MAX_EXTRAPOLATE_S}.
 */
import { useEffect, useState } from 'react';
import { DATA_URL } from '../config/regions';

export type VesselCategory = 'shuttle' | 'crude' | 'lng' | 'lpg' | 'product';
export const VESSEL_CATEGORIES: VesselCategory[] = ['shuttle', 'crude', 'lng', 'lpg', 'product'];

export const VESSEL_LABELS: Record<VesselCategory, string> = {
  shuttle: 'Shuttle tankers',
  crude: 'Crude & large tankers',
  lng: 'LNG carriers',
  lpg: 'LPG / gas carriers',
  product: 'Product & chemical tankers',
};
export const VESSEL_HINTS: Record<VesselCategory, string> = {
  shuttle: 'load at offshore fields',
  crude: '≥ 200 m',
  lng: '',
  lpg: '',
  product: '< 200 m',
};
export const VESSEL_COLORS: Record<VesselCategory, string> = {
  shuttle: '#e11d48',
  crude: '#d97706',
  lng: '#2563eb',
  lpg: '#0891b2',
  product: '#78716c',
};

/** A past (or current) call at a loading site. */
export interface Visit {
  /** site feature id (facility / OGIM terminal) */
  s: string;
  n: string;
  k: 'offshore' | 'lng' | 'refinery' | 'terminal';
  /** arrival / departure (unix s); for the current call `l` = last report there */
  a: number;
  d?: number;
  l?: number;
  /** draught on arrival / afterwards (m) */
  da: number | null;
  dd: number | null;
}

export interface Vessel {
  m: number;
  n?: string;
  imo?: number;
  cs?: string;
  t?: number;
  c: VesselCategory;
  len?: number;
  bm?: number;
  d?: number;
  dmax?: number;
  dest?: string | null;
  eta?: string | null;
  lat: number;
  lon: number;
  sog: number | null;
  cog: number | null;
  hdg: number | null;
  ns: number | null;
  ts: number;
  src?: string;
  at?: Visit | null;
  v?: Visit[];
}

export interface VesselsFile {
  generatedAt: string;
  sources: { id: string; label: string; url?: string; licence?: string }[];
  counts: Partial<Record<VesselCategory, number>>;
  vessels: Vessel[];
}

export interface TracksFile {
  generatedAt: string;
  tracks: Record<string, [number, number, number][]>;
}

const BASE = DATA_URL ? `${DATA_URL}/live/ais` : `${import.meta.env.BASE_URL}data/ais`;
/** The files change at most hourly (.github/workflows/ais.yml) – checking every 15 minutes is plenty. */
const RELOAD_MS = 15 * 60_000;

/** Positions are older than this → drawn faded. */
export const STALE_S = 6 * 3600;
/** Dead reckoning stops after this long without a report. */
export const MAX_EXTRAPOLATE_S = 3600;

export type AisStatus = 'off' | 'loading' | 'ok' | 'missing';

/** Loads vessels.json while `on`, and again every few minutes. */
export function useVessels(on: boolean): { data: VesselsFile | null; status: AisStatus } {
  const [data, setData] = useState<VesselsFile | null>(null);
  const [status, setStatus] = useState<AisStatus>('off');
  useEffect(() => {
    if (!on) {
      setStatus('off');
      return;
    }
    let alive = true;
    const load = () =>
      fetch(`${BASE}/vessels.json`, { cache: 'no-cache' })
        .then((r) => (r.ok ? (r.json() as Promise<VesselsFile>) : Promise.reject(new Error(String(r.status)))))
        .then((d) => {
          if (!alive) return;
          setData(d);
          setStatus('ok');
        })
        .catch(() => alive && setStatus((s) => (s === 'ok' ? s : 'missing')));
    setStatus((s) => (s === 'ok' ? s : 'loading'));
    load();
    const t = window.setInterval(load, RELOAD_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [on]);
  return { data, status };
}

let tracksPromise: { at: number; p: Promise<TracksFile | null> } | null = null;
/** 48 h tracks of all tankers (fetched on demand, cached for the reload interval). */
export function loadTracks(): Promise<TracksFile | null> {
  if (!tracksPromise || Date.now() - tracksPromise.at > RELOAD_MS) {
    tracksPromise = {
      at: Date.now(),
      p: fetch(`${BASE}/tracks.json`, { cache: 'no-cache' }).then((r) => (r.ok ? (r.json() as Promise<TracksFile>) : null)).catch(() => null),
    };
  }
  return tracksPromise.p;
}

/** Is the ship under way (worth moving between reports)? */
export const underway = (v: Vessel) => (v.sog ?? 0) >= 1 && !v.at && v.ns !== 1 && v.ns !== 5;

/** Estimated position now: last report moved along course × speed for up to an hour. */
export function estimatePosition(v: Vessel, nowS: number): [number, number] {
  const age = nowS - v.ts;
  if (!underway(v) || v.cog == null || age <= 0) return [v.lon, v.lat];
  const hours = Math.min(age, MAX_EXTRAPOLATE_S) / 3600;
  const nm = (v.sog ?? 0) * hours;
  const rad = (v.cog * Math.PI) / 180;
  const dLat = (nm * Math.cos(rad)) / 60;
  const lat = Math.max(-85, Math.min(85, v.lat + dLat));
  const dLon = (nm * Math.sin(rad)) / (60 * Math.max(0.05, Math.cos((((v.lat + lat) / 2) * Math.PI) / 180)));
  let lon = v.lon + dLon;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return [lon, lat];
}

/** Loaded or discharged at a site, from the draught before and after the call. */
export function visitResult(x: Visit): 'loaded' | 'discharged' | null {
  if (x.da == null || x.dd == null) return null;
  if (x.dd - x.da >= 1) return 'loaded';
  if (x.da - x.dd >= 1) return 'discharged';
  return null;
}

/** Laden or in ballast: draught against the deepest draught we have seen for this ship. */
export function ladenState(v: Vessel): 'laden' | 'ballast' | null {
  if (!v.d || !v.dmax || v.dmax - v.d < 0.5) {
    // one draught only: typical laden draughts by size
    if (!v.d || !v.len) return null;
    if (v.c === 'lng') return v.d >= 10.8 ? 'laden' : v.d <= 9.8 ? 'ballast' : null;
    const ratio = v.d / v.len;
    return ratio > 0.058 ? 'laden' : ratio < 0.042 ? 'ballast' : null;
  }
  return v.d >= v.dmax - 1 ? 'laden' : v.d <= v.dmax * 0.75 ? 'ballast' : null;
}

export function ago(tsS: number, nowS = Date.now() / 1000): string {
  const m = Math.max(0, Math.round((nowS - tsS) / 60));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export const SITE_KIND_LABEL: Record<Visit['k'], string> = {
  offshore: 'offshore loading',
  lng: 'LNG terminal',
  refinery: 'refinery',
  terminal: 'oil terminal',
};

const NAV_STATUS: Record<number, string> = {
  0: 'under way',
  1: 'at anchor',
  2: 'not under command',
  3: 'restricted manoeuvrability',
  4: 'constrained by draught',
  5: 'moored',
  6: 'aground',
  8: 'under way sailing',
};
export const navStatus = (ns: number | null) => (ns == null ? null : NAV_STATUS[ns] ?? null);

/** Map props of a vessel feature (also what the detail panel receives). */
export const vesselId = (m: number) => `ais-${m}`;
