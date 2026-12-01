/**
 * Supplementary layer sources (kind "layer" in scripts/sources.mjs): extra features per region in
 * public/data/extra/<id>/<region>.geojson that are merged into a map source (facilities, flares …).
 * Which sources exist, and for which regions, is read from manifest.json – so adding or removing
 * a source in the registry needs no change here.
 */
import { DATA_BASE } from '../config/regions';
import { loadManifest } from './data';
import type { ManifestEntry } from '../types';

export interface ExtraSource {
  id: string;
  label: string;
  /** map source the features go into ("facilities", "flares" …) */
  target: string;
  regions: string[];
  licence?: string;
  attribution?: string;
  url?: string;
  count?: number;
}

const known = new Map<string, ExtraSource>();

/** All layer sources listed in the manifest (empty when the manifest is missing). */
export async function loadExtraSources(): Promise<ExtraSource[]> {
  const m = await loadManifest();
  const out = Object.values(m?.sources ?? {})
    // a layer that never built successfully has no files to load
    .filter((s): s is ManifestEntry & { target: string } => s.kind === 'layer' && !!s.target && !!s.fetchedAt)
    .map((s) => ({
      id: s.id,
      label: s.label,
      target: s.target!,
      regions: s.regions ?? [],
      licence: s.licence,
      attribution: s.attribution,
      url: s.url,
      count: s.counts ? Object.values(s.counts)[0] : undefined,
    }));
  known.clear();
  for (const s of out) known.set(s.id, s);
  return out;
}

/** Credit for a feature's `src` property, e.g. "OGIM v3.1 … (CC BY 4.0)". */
export const extraSource = (id: unknown) => (typeof id === 'string' ? known.get(id) : undefined);

const cache = new Map<string, Promise<GeoJSON.FeatureCollection>>();
export function loadExtra(id: string, region: string): Promise<GeoJSON.FeatureCollection> {
  const url = `${DATA_BASE}/extra/${id}/${region}.geojson`;
  if (!cache.has(url)) {
    cache.set(url, fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : { type: 'FeatureCollection', features: [] })));
  }
  return cache.get(url)!;
}
export const invalidateExtras = () => cache.clear();

/**
 * Merge base features with supplementary ones. A supplementary feature may list `supersedes`
 * (ids of base features describing the same installation, e.g. an unnamed satellite-detected
 * platform) – those are dropped.
 */
export function mergeExtras(base: GeoJSON.Feature[], extras: GeoJSON.Feature[]): GeoJSON.Feature[] {
  if (!extras.length) return base;
  const hidden = new Set<string>();
  for (const f of extras) for (const id of (f.properties?.supersedes as string[] | undefined) ?? []) hidden.add(id);
  return [...(hidden.size ? base.filter((f) => !hidden.has(f.properties?.id)) : base), ...extras];
}
