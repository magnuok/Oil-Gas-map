/**
 * Supplementary layer sources (kind "layer" in scripts/sources.mjs). Their features are part of the
 * vector tiles (tagged with `src`); this module lists them from manifest.json for the Layers panel,
 * the map credits and the source line in the detail panel – adding or removing a source in the
 * registry needs no change here.
 */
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
