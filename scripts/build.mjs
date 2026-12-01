#!/usr/bin/env node
/**
 * Builds data snapshots and swaps them into public/data/ atomically.
 *
 * Every source (scripts/sources.mjs) is built in-process into the staging directory .build/
 * (the fetch scripts honour DATA_OUT), checked against the previous snapshot, and only then
 * moved into public/data/<output>. The app therefore never sees a half-written snapshot, and a
 * failed or cancelled build leaves the published data untouched. public/data/manifest.json
 * records what was built when; the in-app "Data" tab reads it.
 *
 * Usage
 *   node scripts/build.mjs <source|group ...> [--force] [--json]
 *   node scripts/build.mjs --index            # (re)create manifest.json from what is in public/data
 *   node scripts/build.mjs --remove <source>  # delete a source's published files and manifest entry
 *
 *   sources: see scripts/sources.mjs (no uk me eu … ogim flaring countries trade history)
 *   groups:  national gem layers world all
 *   --force  accept a snapshot that fails the sanity checks (far fewer features, older cutoff)
 *   --json   NDJSON progress events on stdout (used by scripts/data-admin-plugin.mjs)
 *   --no-tiles  skip rebuilding public/data/tiles (vector tiles + lookups) after the sources
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { format } from 'node:util';
import { ALL_SOURCES, SOURCES, expandSelection } from './sources.mjs';

const DATA = path.resolve('public/data');
const STAGE = path.resolve('.build');
const MANIFEST = path.join(DATA, 'manifest.json');
/** A count may shrink to this fraction of the previous snapshot before the build is rejected. */
const MIN_COUNT_RATIO = 0.7;

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const JSON_MODE = flags.has('--json');
const FORCE = flags.has('--force');
const INDEX = flags.has('--index');
const REMOVE = flags.has('--remove');

process.env.DATA_OUT = STAGE;

// ---- progress events --------------------------------------------------------

let currentSource = null;
const write = (line) => process.stdout.write(line + '\n');
function emit(evt) {
  if (JSON_MODE) write(JSON.stringify({ ...evt, at: new Date().toISOString() }));
  else if (evt.t === 'log') write(evt.msg);
  else if (evt.t === 'start') write(`[build] ${evt.index}/${evt.total} ${evt.source} – ${evt.label}`);
  else if (evt.t === 'done') write(`[build] ${evt.source} ✓ ${fmtBytes(evt.entry.bytes)} in ${evt.entry.files} files, ${evt.entry.durationS}s`);
  else if (evt.t === 'error') write(`[build] ${evt.source} ✗ ${evt.message}`);
  else if (evt.t === 'end') write(`[build] finished – ok: ${evt.ok.join(', ') || '–'}; failed: ${evt.failed.join(', ') || '–'}`);
}
if (JSON_MODE) {
  // the fetch scripts log through console.*; turn those lines into events so the UI can show them
  for (const level of ['log', 'info', 'warn', 'error']) {
    console[level] = (...args) => emit({ t: 'log', source: currentSource, level, msg: format(...args) });
  }
}
const fmtBytes = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} kB`);

// ---- snapshot description & checks ---------------------------------------------

async function walk(p, acc) {
  const s = await stat(p).catch(() => null);
  if (!s) return;
  if (s.isFile()) { acc.files++; acc.bytes += s.size; return; }
  for (const e of await readdir(p)) await walk(path.join(p, e), acc);
}
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));

const GLOBAL_COUNTS = {
  'countries.json': (j) => ({ countries: j.countries?.length }),
  'countries.geojson': (j) => ({ outlines: j.features?.length }),
  'trade.json': (j) => ({ nodes: j.nodes?.length, flows: j.flows?.length }),
  'history.json': (j) => ({ series: j.countries?.length, years: j.to && j.from ? j.to - j.from + 1 : undefined }),
};
const REGION_COUNTS = ['fields', 'producingFields', 'discoveries', 'facilities', 'pipelines', 'wellbores', 'licences'];

/** What a built (or published) snapshot contains – stored in the manifest and used for sanity checks. */
async function describe(source, base) {
  const acc = { files: 0, bytes: 0 };
  for (const out of source.outputs) await walk(path.join(base, out), acc);
  let fetchedAt = null, productionCutoff = null;
  const counts = {};
  if (source.kind === 'layer') {
    // layer sources describe themselves in <output>/index.json (see scripts/fetch-ogim.mjs)
    const index = await readJson(path.join(base, source.outputs[0], 'index.json')).catch(() => null);
    if (!index) throw new Error(`${source.outputs[0]}/index.json missing – the build produced no layer`);
    fetchedAt = index.fetchedAt;
    for (const [k, v] of Object.entries(index.counts ?? {})) if (typeof v === 'number') counts[k] = v;
    return { fetchedAt, productionCutoff: null, counts, bytes: acc.bytes, files: acc.files, regions: Object.keys(index.regions ?? {}) };
  }
  if (source.kind === 'region') {
    const summary = await readJson(path.join(base, source.id, 'summary.json')).catch(() => null);
    if (!summary) throw new Error(`${source.id}/summary.json missing – the build produced no snapshot`);
    fetchedAt = summary.fetchedAt;
    productionCutoff = summary.productionCutoff ?? null;
    for (const k of REGION_COUNTS) if (summary.counts?.[k] != null) counts[k] = summary.counts[k];
  } else {
    for (const out of source.outputs) {
      const j = await readJson(path.join(base, out)).catch(() => null);
      if (!j) throw new Error(`${out} missing or invalid JSON`);
      fetchedAt = fetchedAt ?? j.fetchedAt ?? null;
      for (const [k, v] of Object.entries(GLOBAL_COUNTS[out]?.(j) ?? {})) if (v != null) counts[k] = v;
    }
    if (source.id === 'trade') productionCutoff = null;
  }
  if (!fetchedAt) throw new Error('snapshot has no fetchedAt');
  return { fetchedAt, productionCutoff, counts, bytes: acc.bytes, files: acc.files };
}

/** Problems that most likely mean the upstream source changed or the download was incomplete. */
function sanityProblems(prev, next) {
  const problems = [];
  for (const [k, v] of Object.entries(prev.counts ?? {})) {
    const n = next.counts[k] ?? 0;
    if (v >= 20 && n < v * MIN_COUNT_RATIO) problems.push(`${k} fell from ${v} to ${n}`);
  }
  if (prev.productionCutoff && next.productionCutoff && next.productionCutoff < prev.productionCutoff) {
    problems.push(`production cutoff went back from ${prev.productionCutoff} to ${next.productionCutoff}`);
  }
  return problems;
}

// ---- manifest & swap --------------------------------------------------------

async function readManifest() {
  const m = await readJson(MANIFEST).catch(() => null);
  return m?.sources ? m : { schemaVersion: 1, generatedAt: null, sources: {} };
}
async function writeManifest(m) {
  await mkdir(DATA, { recursive: true });
  await writeFile(MANIFEST, JSON.stringify({ ...m, generatedAt: new Date().toISOString() }, null, 1));
}
const meta = ({ id, label, kind, group, staleAfterDays, note, target, licence, attribution, url }) =>
  ({ id, label, kind, group, staleAfterDays, note, ...(kind === 'layer' ? { target, licence, attribution, url } : {}) });

/** Windows can refuse to rename a directory while an indexer/watcher still holds a handle – retry briefly. */
async function renameRetry(from, to, tries = 6) {
  for (let i = 1; ; i++) {
    try { return await rename(from, to); } catch (e) {
      if (i >= tries || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await new Promise((r) => setTimeout(r, 250 * i));
    }
  }
}

/** Move the staged outputs into public/data, restoring the previous snapshot if anything fails. */
async function swap(source) {
  const old = path.join(STAGE, '.old');
  await rm(old, { recursive: true, force: true });
  await mkdir(old, { recursive: true });
  await mkdir(DATA, { recursive: true });
  const moved = [];
  try {
    for (const out of source.outputs) {
      const live = path.join(DATA, out);
      await mkdir(path.dirname(live), { recursive: true });
      await mkdir(path.dirname(path.join(old, out)), { recursive: true });
      if (existsSync(live)) { await renameRetry(live, path.join(old, out)); moved.push(out); }
      await renameRetry(path.join(STAGE, out), live);
    }
  } catch (e) {
    for (const out of moved) {
      await rm(path.join(DATA, out), { recursive: true, force: true }).catch(() => {});
      await rename(path.join(old, out), path.join(DATA, out)).catch(() => {});
    }
    throw new Error(`could not swap ${source.id} into place: ${e.message}`);
  }
  await rm(old, { recursive: true, force: true });
}

// ---- build ----------------------------------------------------------------------

async function buildSource(id, index, total) {
  const source = SOURCES[id];
  const t0 = Date.now();
  currentSource = id;
  emit({ t: 'start', source: id, label: source.label, index, total });
  try {
    for (const out of source.outputs) await rm(path.join(STAGE, out), { recursive: true, force: true });
    const mod = await import(new URL(source.script, import.meta.url));
    await mod.build(...(source.args ?? []));
    const next = await describe(source, STAGE);
    const manifest = await readManifest();
    const prev = manifest.sources[id];
    if (prev?.fetchedAt && !FORCE) {
      const problems = sanityProblems(prev, next);
      if (problems.length) throw new Error(`sanity check failed: ${problems.join('; ')}. Re-run with --force to accept the new snapshot.`);
    }
    await swap(source);
    const entry = { ...meta(source), ...next, builtAt: new Date().toISOString(), durationS: Math.round((Date.now() - t0) / 1000) };
    manifest.sources[id] = entry;
    await writeManifest(manifest);
    emit({ t: 'done', source: id, entry });
    return true;
  } catch (e) {
    const manifest = await readManifest();
    manifest.sources[id] = { ...meta(source), ...(manifest.sources[id] ?? {}), lastError: { at: new Date().toISOString(), message: e.message } };
    await writeManifest(manifest).catch(() => {});
    emit({ t: 'error', source: id, message: e.message });
    return false;
  } finally {
    currentSource = null;
  }
}

/** Rebuild the manifest from the snapshots that already exist (first run after upgrading, or after a manual copy). */
async function indexExisting() {
  const manifest = await readManifest();
  const sources = {};
  for (const source of Object.values(SOURCES)) {
    if (!source.outputs.every((out) => existsSync(path.join(DATA, out)))) continue;
    try {
      const stats = await describe(source, DATA);
      const prev = manifest.sources[source.id];
      sources[source.id] = { ...meta(source), ...stats, builtAt: prev?.builtAt ?? stats.fetchedAt, durationS: prev?.durationS ?? null };
      emit({ t: 'log', source: source.id, level: 'log', msg: `[index] ${source.id}: ${fmtBytes(stats.bytes)}, fetched ${stats.fetchedAt.slice(0, 10)}` });
    } catch (e) {
      emit({ t: 'log', source: source.id, level: 'warn', msg: `[index] ${source.id}: skipped – ${e.message}` });
    }
  }
  await writeManifest({ ...manifest, sources });
  emit({ t: 'end', ok: Object.keys(sources), failed: [] });
}

/** Delete a source's published outputs and its manifest entry (pair with `enabled: false` in sources.mjs). */
async function removeSources(ids) {
  const manifest = await readManifest();
  for (const id of ids) {
    const source = ALL_SOURCES[id];
    if (!source) throw new Error(`unknown source "${id}"`);
    for (const out of source.outputs) await rm(path.join(DATA, out), { recursive: true, force: true });
    delete manifest.sources[id];
    emit({ t: 'log', source: id, level: 'log', msg: `[remove] ${id}: deleted ${source.outputs.join(', ')}` });
  }
  await writeManifest(manifest);
  if (ids.some((id) => SOURCES[id])) emit({ t: 'log', source: null, level: 'warn', msg: '[remove] still enabled in scripts/sources.mjs – set enabled: false or the next "all" build brings it back' });
}

async function main() {
  if (INDEX) return indexExisting();
  if (REMOVE) return removeSources(argv.filter((a) => !a.startsWith('--')));
  const ids = expandSelection(argv.filter((a) => !a.startsWith('--')));
  if (!ids.length) {
    console.error('usage: node scripts/build.mjs <source|group ...> [--force] [--json] | --index');
    console.error(`       sources: ${Object.keys(SOURCES).join(' ')}\n       groups:  national gem layers world all`);
    process.exit(2);
  }
  await mkdir(STAGE, { recursive: true });
  const ok = [], failed = [];
  for (const [i, id] of ids.entries()) ((await buildSource(id, i + 1, ids.length)) ? ok : failed).push(id);
  // the app reads vector tiles built from all published snapshots – refresh them when anything changed
  const tilesNeeded = ok.some((id) => SOURCES[id].kind !== 'global');
  if (tilesNeeded && !flags.has('--no-tiles')) {
    currentSource = 'tiles';
    try {
      await (await import('./build-tiles.mjs')).build();
    } catch (e) {
      emit({ t: 'error', source: 'tiles', message: `vector tiles: ${e.message}` });
      failed.push('tiles');
    }
    currentSource = null;
  }
  emit({ t: 'end', ok, failed });
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  emit({ t: 'error', source: currentSource, message: e.message });
  process.exit(1);
});
