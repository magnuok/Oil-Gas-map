/**
 * Client for the local data-refresh API provided by scripts/data-admin-plugin.mjs when the app
 * runs through `vite` / `vite preview`. In a static deployment the endpoints do not exist and
 * `fetchStatus()` falls back to the published manifest (status only, no refresh).
 */
import { loadManifest } from './data';
import type { DataManifest, DataSource, ManifestEntry, SourceGroup } from '../types';

const API = '/__data';

/** One NDJSON progress line from scripts/build.mjs, relayed over server-sent events. */
export type BuildEvent =
  | { t: 'job'; jobId: string; sources: string[]; at: string }
  | { t: 'start'; jobId: string; source: string; label: string; index: number; total: number; at: string }
  | { t: 'log'; jobId: string; source: string | null; level: 'log' | 'info' | 'warn' | 'error'; msg: string; at: string }
  | { t: 'done'; jobId: string; source: string; entry: ManifestEntry; at: string }
  | { t: 'error'; jobId: string; source: string | null; message: string; at: string }
  | { t: 'end'; jobId: string; ok: string[]; failed: string[]; at: string }
  | { t: 'exit'; jobId: string; code: number; cancelled: boolean; at: string }
  | { t: 'hello'; job: BuildJob | null };

export interface BuildJob {
  id: string;
  sources: string[];
  startedAt: string;
  finishedAt: string | null;
  current: string | null;
  done: string[];
  failed: string[];
  exitCode: number | null;
  log: BuildEvent[];
}

export interface DataStatus {
  /** false when the app is served statically – refreshing is only possible from the local dev/preview server */
  available: boolean;
  sources: DataSource[];
  groups: Record<string, string[]>;
  groupLabels: Record<SourceGroup, string>;
  manifest: DataManifest | null;
  job: BuildJob | null;
  lastJob: BuildJob | null;
}

export async function fetchStatus(): Promise<DataStatus> {
  try {
    const r = await fetch(`${API}/status`, { cache: 'no-store' });
    if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) return (await r.json()) as DataStatus;
  } catch {
    /* no local server */
  }
  const manifest = await loadManifest();
  const entries = Object.values(manifest?.sources ?? {});
  return {
    available: false,
    sources: entries.map((e) => ({ id: e.id, label: e.label, kind: e.kind, group: e.group, outputs: [], staleAfterDays: e.staleAfterDays, note: e.note })),
    groups: {},
    groupLabels: { national: 'National regulators', gem: 'Global Energy Monitor regions', layers: 'Supplementary layers', world: 'World energy' },
    manifest,
    job: null,
    lastJob: null,
  };
}

export async function startRefresh(sources: string[], force = false): Promise<BuildJob> {
  const r = await fetch(`${API}/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sources, force }) });
  const body = (await r.json()) as { job?: BuildJob; error?: string };
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body.job!;
}

export async function cancelRefresh(): Promise<void> {
  const r = await fetch(`${API}/cancel`, { method: 'POST' });
  if (!r.ok && r.status !== 404) throw new Error(`HTTP ${r.status}`);
}

/** Subscribe to build progress; returns an unsubscribe function. */
export function subscribe(onEvent: (e: BuildEvent) => void, onConnection?: (open: boolean) => void): () => void {
  const es = new EventSource(`${API}/events`);
  es.onmessage = (m) => {
    try { onEvent(JSON.parse(m.data) as BuildEvent); } catch { /* ignore */ }
  };
  es.onopen = () => onConnection?.(true);
  es.onerror = () => onConnection?.(false);
  return () => es.close();
}

/** Age of a snapshot relative to the source's expected refresh interval. */
export function freshness(entry: ManifestEntry | undefined, now = Date.now()): { days: number | null; stale: boolean } {
  if (!entry?.fetchedAt) return { days: null, stale: true };
  const days = Math.floor((now - Date.parse(entry.fetchedAt)) / 86_400_000);
  return { days, stale: days > entry.staleAfterDays };
}

export function relativeDays(days: number | null): string {
  if (days == null) return 'never';
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  return `${(days / 365).toFixed(1)} years ago`;
}
