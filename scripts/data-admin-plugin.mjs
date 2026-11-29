/**
 * Vite plugin: lets the running app refresh data snapshots ("Data" tab).
 *
 * Adds a tiny local API to the dev and preview servers – nothing of this exists in a static build:
 *   GET  /__data/status              registry, manifest.json and the running job (if any)
 *   POST /__data/refresh  {sources, force}   start `node scripts/build.mjs --json <sources>`
 *   POST /__data/cancel               kill the running build (published data stays untouched)
 *   GET  /__data/events               server-sent events: build.mjs progress + job start/exit
 *
 * One build job runs at a time (build.mjs owns manifest.json); the app disables its buttons meanwhile.
 */
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, GROUPS, GROUP_LABELS, expandSelection, sourceList } from './sources.mjs';

const BUILD_SCRIPT = fileURLToPath(new URL('./build.mjs', import.meta.url));
const MAX_LOG_LINES = 400;

export function dataAdmin() {
  /** @type {null | { id: string, sources: string[], startedAt: string, current: string | null, proc: import('node:child_process').ChildProcess, log: object[], done: string[], failed: string[] }} */
  let job = null;
  let lastJob = null;
  const clients = new Set();
  let root = process.cwd();

  const broadcast = (evt) => {
    const chunk = `data: ${JSON.stringify(evt)}\n\n`;
    for (const res of clients) res.write(chunk);
  };
  const publicJob = (j) => j && { id: j.id, sources: j.sources, startedAt: j.startedAt, finishedAt: j.finishedAt ?? null, current: j.current, done: j.done, failed: j.failed, exitCode: j.exitCode ?? null, log: j.log.slice(-MAX_LOG_LINES) };

  async function status() {
    const manifest = await readFile(path.join(root, 'public/data/manifest.json'), 'utf8').then(JSON.parse).catch(() => null);
    return { available: true, sources: sourceList(), groups: GROUPS, groupLabels: GROUP_LABELS, manifest, job: publicJob(job), lastJob: publicJob(lastJob) };
  }

  function start(ids, force) {
    const args = [BUILD_SCRIPT, '--json', ...(force ? ['--force'] : []), ...ids];
    const proc = spawn(process.execPath, args, { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    job = { id: String(Date.now()), sources: ids, startedAt: new Date().toISOString(), current: null, proc, log: [], done: [], failed: [] };
    const push = (evt) => {
      const e = { ...evt, jobId: job.id };
      job.log.push(e);
      if (job.log.length > MAX_LOG_LINES * 2) job.log.splice(0, job.log.length - MAX_LOG_LINES);
      if (e.t === 'start') job.current = e.source;
      if (e.t === 'done') { job.done.push(e.source); job.current = null; }
      if (e.t === 'error' && e.source) { job.failed.push(e.source); job.current = null; }
      broadcast(e);
    };
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try { push(JSON.parse(line)); } catch { push({ t: 'log', source: job.current, level: 'log', msg: line, at: new Date().toISOString() }); }
      }
    });
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (chunk) => {
      for (const line of chunk.split('\n')) if (line.trim()) push({ t: 'log', source: job.current, level: 'error', msg: line, at: new Date().toISOString() });
    });
    proc.on('exit', (code, signal) => {
      job.exitCode = code ?? (signal ? -1 : 1);
      job.finishedAt = new Date().toISOString();
      job.current = null;
      push({ t: 'exit', code: job.exitCode, cancelled: job.cancelled === true, at: job.finishedAt });
      lastJob = job;
      job = null;
    });
    broadcast({ t: 'job', jobId: job.id, sources: ids, at: job.startedAt });
    return job;
  }

  const readBody = (req) => new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
  const send = (res, code, data) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(data));
  };

  /** @param {import('vite').ViteDevServer | import('vite').PreviewServer} server */
  function install(server) {
    root = server.config.root;
    server.middlewares.use('/__data', async (req, res, next) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      try {
        if (req.method === 'GET' && url.pathname === '/status') return send(res, 200, await status());
        if (req.method === 'GET' && url.pathname === '/events') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write(`data: ${JSON.stringify({ t: 'hello', job: publicJob(job) })}\n\n`);
          clients.add(res);
          const beat = setInterval(() => res.write(': ping\n\n'), 25000);
          req.on('close', () => { clearInterval(beat); clients.delete(res); });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/refresh') {
          const body = await readBody(req);
          const wanted = Array.isArray(body.sources) ? body.sources : body.source ? [body.source] : [];
          let ids;
          try { ids = expandSelection(wanted); } catch (e) { return send(res, 400, { error: e.message }); }
          if (!ids.length) return send(res, 400, { error: 'no sources given' });
          if (job) return send(res, 409, { error: `a build is already running (${job.sources.join(', ')})`, job: publicJob(job) });
          return send(res, 202, { job: publicJob(start(ids, body.force === true)) });
        }
        if (req.method === 'POST' && url.pathname === '/cancel') {
          if (!job) return send(res, 404, { error: 'no build running' });
          job.cancelled = true;
          job.proc.kill();
          return send(res, 202, { job: publicJob(job) });
        }
        next();
      } catch (e) {
        send(res, 500, { error: e.message });
      }
    });
  }

  return {
    name: 'crude-atlas:data-admin',
    configureServer: install,
    configurePreviewServer: install,
    config: () => ({
      // the snapshots are regenerated through this plugin – Vite does not need to watch ~10k data files
      // (and Windows cannot rename a directory that a watcher holds open)
      server: { watch: { ignored: ['**/public/data/**', '**/.build/**', '**/.cache/**'] } },
    }),
  };
}

export { SOURCES };
