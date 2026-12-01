import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cancelRefresh, fetchStatus, freshness, relativeDays, startRefresh, subscribe, type BuildEvent, type BuildJob, type DataStatus } from '../lib/dataAdmin';
import { fmt } from '../lib/format';
import type { DataSource, ManifestEntry, SourceGroup } from '../types';

const GROUP_ORDER: SourceGroup[] = ['national', 'gem', 'layers', 'world'];
const MAX_LOG = 400;

interface Props {
  /** The sources listed here were just rebuilt – the app should drop its caches and reload them. */
  onRefreshed: (sources: string[]) => void;
}

/** "Data" tab: when each snapshot was fetched and, when running locally, buttons to rebuild them. */
export default function DataAdmin({ onRefreshed }: Props) {
  const [status, setStatus] = useState<DataStatus | null>(null);
  const [job, setJob] = useState<BuildJob | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [force, setForce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const logRef = useRef<HTMLPreElement>(null);
  const onRefreshedRef = useRef(onRefreshed);
  onRefreshedRef.current = onRefreshed;

  const reload = useCallback(() => fetchStatus().then((s) => { setStatus(s); setJob(s.job); }).catch((e) => setError(String(e))), []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const append = useCallback((line: string) => setLog((l) => (l.length >= MAX_LOG ? [...l.slice(-MAX_LOG + 1), line] : [...l, line])), []);

  // live progress from the dev server
  useEffect(() => {
    if (!status?.available) return;
    const seedJob = (j: BuildJob | null) => {
      setJob(j);
      if (j) setLog(j.log.map(describe).filter((x): x is string => !!x).slice(-MAX_LOG));
    };
    return subscribe((e: BuildEvent) => {
      if (e.t === 'hello') return seedJob(e.job);
      const line = describe(e);
      if (line) append(line);
      if (e.t === 'job') setJob({ id: e.jobId, sources: e.sources, startedAt: e.at, finishedAt: null, current: null, done: [], failed: [], exitCode: null, log: [] });
      else if (e.t === 'start') setJob((j) => (j ? { ...j, current: e.source } : j));
      else if (e.t === 'done') {
        setJob((j) => (j ? { ...j, current: null, done: [...j.done, e.source] } : j));
        setStatus((s) => (s?.manifest ? { ...s, manifest: { ...s.manifest, sources: { ...s.manifest.sources, [e.source]: e.entry } } } : s));
        onRefreshedRef.current([e.source]);
      } else if (e.t === 'error' && e.source) setJob((j) => (j ? { ...j, current: null, failed: [...j.failed, e.source!] } : j));
      else if (e.t === 'exit') { setJob(null); reload(); }
    });
  }, [status?.available, append, reload]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log]);

  const run = async (sources: string[]) => {
    setError(null);
    setLog([]);
    try {
      setJob(await startRefresh(sources, force));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const cancel = () => cancelRefresh().catch((e) => setError((e as Error).message));

  const grouped = useMemo(() => {
    const by = new Map<SourceGroup, DataSource[]>();
    for (const s of status?.sources ?? []) by.set(s.group, [...(by.get(s.group) ?? []), s]);
    return GROUP_ORDER.filter((g) => by.has(g)).map((g) => ({ group: g, sources: by.get(g)! }));
  }, [status]);

  if (!status) return <div className="panel-body muted">{error ?? 'Loading…'}</div>;
  const entries = status.manifest?.sources ?? {};
  const total = job?.sources.length ?? 0;
  const finished = (job?.done.length ?? 0) + (job?.failed.length ?? 0);
  const currentLabel = job?.current ? status.sources.find((s) => s.id === job.current)?.label ?? job.current : null;
  const staleCount = status.sources.filter((s) => freshness(entries[s.id], now).stale).length;

  return (
    <div className="panel-body data-admin">
      <div className="kicker">Data</div>
      <h2>Data snapshots</h2>
      <p className="muted small">
        The map reads static snapshots from <code>public/data/</code>. Nothing updates by itself – rebuild a source here when you want newer figures.
        A rebuild is staged and only replaces the published snapshot once it passes the sanity checks, so the map keeps working meanwhile.
      </p>

      {!status.available ? (
        <p className="data-notice small">
          Refreshing is available when the app runs locally (<code>npm run dev</code> or <code>npm run preview</code>). Showing the status of the published snapshots.
        </p>
      ) : (
        <div className="data-actions">
          <button className="btn primary" disabled={!!job} onClick={() => run(['all'])}>Refresh all</button>
          {job && <button className="btn" onClick={cancel}>Cancel</button>}
          <label className="small muted data-force" title="Accept a snapshot even if it has far fewer features or an older production cut-off than the current one (build.mjs --force)">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> accept sanity-check failures
          </label>
        </div>
      )}
      {error && <p className="data-error small">{error}</p>}
      {staleCount > 0 && !job && (
        <p className="small muted">{staleCount} {staleCount === 1 ? 'source is' : 'sources are'} older than its usual update interval.</p>
      )}

      {job && (
        <div className="data-progress">
          <div className="data-bar"><span style={{ width: `${total ? ((finished + (job.current ? 0.5 : 0)) / total) * 100 : 0}%` }} /></div>
          <div className="small muted">
            {currentLabel ? `Building ${currentLabel}` : 'Starting…'} · {finished}/{total} done · started {new Date(job.startedAt).toLocaleTimeString()}
          </div>
        </div>
      )}

      {grouped.map(({ group, sources }) => (
        <section key={group}>
          <h3>
            {status.groupLabels[group]}
            {status.available && sources.length > 1 && (
              <button className="link small" disabled={!!job} onClick={() => run([group])}>refresh group</button>
            )}
          </h3>
          <ul className="data-list">
            {sources.map((s) => (
              <SourceRow
                key={s.id}
                source={s}
                entry={entries[s.id]}
                now={now}
                canRefresh={status.available}
                busy={!!job}
                state={job?.current === s.id ? 'running' : job?.done.includes(s.id) ? 'done' : job?.failed.includes(s.id) ? 'failed' : job?.sources.includes(s.id) ? 'queued' : null}
                onRefresh={() => run([s.id])}
              />
            ))}
          </ul>
        </section>
      ))}

      {status.available && (log.length > 0 || job) && (
        <details className="data-log" open>
          <summary>Build log <span className="muted small">({log.length} lines)</span></summary>
          <pre ref={logRef}>{log.join('\n')}</pre>
        </details>
      )}
      {status.manifest?.generatedAt && (
        <p className="source small muted">Manifest updated {new Date(status.manifest.generatedAt).toLocaleString()}. Sources, licences and caveats: see <code>docs/DATA_SOURCES.md</code>.</p>
      )}
    </div>
  );
}

function SourceRow({ source, entry, now, canRefresh, busy, state, onRefresh }: {
  source: DataSource;
  entry: ManifestEntry | undefined;
  now: number;
  canRefresh: boolean;
  busy: boolean;
  state: 'running' | 'done' | 'failed' | 'queued' | null;
  onRefresh: () => void;
}) {
  const { days, stale } = freshness(entry, now);
  const facts: string[] = [];
  if (entry?.productionCutoff) facts.push(`production to ${entry.productionCutoff}`);
  const c = entry?.counts ?? {};
  if (source.kind === 'region') {
    if (c.fields != null) facts.push(`${fmt(c.fields, 0)} fields`);
    if (c.facilities) facts.push(`${fmt(c.facilities, 0)} facilities`);
    if (c.pipelines) facts.push(`${fmt(c.pipelines, 0)} pipelines`);
    if (c.wellbores) facts.push(`${fmt(c.wellbores, 0)} wellbores`);
  } else {
    for (const [k, v] of Object.entries(c)) facts.push(`${fmt(v, 0)} ${k}`);
  }
  if (entry?.bytes) facts.push(entry.bytes >= 1e6 ? `${(entry.bytes / 1e6).toFixed(1)} MB` : `${Math.round(entry.bytes / 1e3)} kB`);
  const icon = state === 'running' ? '⟳' : state === 'done' ? '✓' : state === 'failed' ? '✗' : state === 'queued' ? '…' : null;
  return (
    <li className={`data-row${stale ? ' stale' : ''}${state ? ` ${state}` : ''}`}>
      <span className={`dot ${entry?.fetchedAt ? (stale ? 'warn' : 'ok') : 'none'}`} title={stale ? `Older than ${source.staleAfterDays} days` : 'Up to date'} />
      <div className="data-main">
        <div className="data-title">{source.label}</div>
        <div className="small muted">
          <span title={entry?.fetchedAt ? new Date(entry.fetchedAt).toLocaleString() : undefined}>Fetched {relativeDays(days)}</span>
          {facts.length ? ` · ${facts.join(' · ')}` : ''}
          {entry?.durationS ? ` · ${entry.durationS}s` : ''}
        </div>
        {entry?.lastError && (
          <div className="small data-error" title={entry.lastError.at}>
            Last attempt failed {relativeDays(Math.floor((now - Date.parse(entry.lastError.at)) / 86_400_000))}: {entry.lastError.message}
          </div>
        )}
        {source.note && <div className="small muted data-note">{source.note}</div>}
      </div>
      {canRefresh && (
        <button className="btn small" disabled={busy} onClick={onRefresh} title={`node scripts/build.mjs ${source.id}`}>
          {icon ?? 'Refresh'}
        </button>
      )}
    </li>
  );
}

/** One human-readable log line per build event (null = nothing to show). */
function describe(e: BuildEvent): string | null {
  const time = 'at' in e && e.at ? new Date(e.at).toLocaleTimeString() : '';
  switch (e.t) {
    case 'job': return `${time} ▶ building ${e.sources.join(', ')}`;
    case 'start': return `${time} ── ${e.index}/${e.total} ${e.source}: ${e.label}`;
    case 'log': return `${time} ${e.level === 'error' ? '!! ' : e.level === 'warn' ? '!  ' : '   '}${e.msg}`;
    case 'done': return `${time} ✓ ${e.source} – ${e.entry.files} files, ${e.entry.durationS}s`;
    case 'error': return `${time} ✗ ${e.source ?? 'build'}: ${e.message}`;
    case 'end': return `${time} finished – ok: ${e.ok.join(', ') || '–'}; failed: ${e.failed.join(', ') || '–'}`;
    case 'exit': return e.cancelled ? `${time} cancelled – published data unchanged` : e.code ? `${time} build exited with code ${e.code}` : null;
    default: return null;
  }
}
