#!/usr/bin/env node
/**
 * Live tanker positions from AIS → public/data/ais/vessels.json + tracks.json
 *
 * Keeps only ships that move oil & gas: AIS ship types 80–89 (tankers), plus gas carriers named as such,
 * and sorts them into
 *   shuttle  shuttle tankers – seen loading at an offshore field (FPSO/FSO/FSU, loading buoy) or a known shuttle fleet
 *   crude    large tankers (≥ 200 m: Aframax, Suezmax, VLCC – crude or large product tankers)
 *   lng      LNG carriers (name, known LNG fleets, or calls at LNG terminals with a gas-carrier draught)
 *   lpg      LPG / other gas carriers
 *   product  smaller tankers (product & chemical)
 * Production units that broadcast AIS (FPSOs, FSOs, storage tankers parked at a field) are left out.
 *
 * Where they load and unload: each position is matched against the loading points we already have in
 * public/data – offshore loading (FPSO/FSO/FSU/buoys/loading systems), LNG terminals, refineries and oil
 * terminals. A tanker that stops within a few km of one records a visit (arrival, departure, draught on
 * arrival and afterwards); a deeper draught after the visit = loaded, a shallower one = discharged.
 *
 * Sources (either or both; configured with environment variables, never committed):
 *   AISSTREAM_API_KEY                         aisstream.io – free WebSocket feed of terrestrial AIS stations
 *                                              worldwide; this script listens for --minutes (default 4)
 *   BARENTSWATCH_CLIENT_ID / _CLIENT_SECRET   BarentsWatch / Norwegian Coastal Administration – latest position of
 *                                              every ship in Norwegian waters incl. the shelf (shuttle tankers!);
 *                                              register an "AIS" client at https://www.barentswatch.no/minside/
 *
 * Each run merges with the previous output (static data, visits, 48 h tracks), so run it repeatedly –
 * .github/workflows/ais.yml does so hourly (4-hourly from a private repository) and publishes to R2 (scripts/r2.mjs push-live).
 *
 *   node scripts/fetch-ais.mjs [--minutes 10] [--out public/data/ais]
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { makeLog, runIfMain } from './lib.mjs';

const log = makeLog('ais');

/** How long a vessel stays in the output after its last position report. */
const KEEP_HOURS = 72;
/** Track length and spacing. */
const TRACK_HOURS = 48;
const TRACK_MIN_GAP_S = 15 * 60;
const TRACK_MIN_KM = 5;
const MAX_VISITS = 10;
/** A vessel slower than this (knots) inside a site radius is "at" the site. */
const STOP_KNOTS = 1.5;
/** A visit ends when the vessel has been away from the site for this long. */
const LEAVE_S = 45 * 60;

// ---- classification ----------------------------------------------------------------------------

const LNG_NAME = /\bLNG\b|^GASLOG\b|^MARAN GAS\b|^FLEX\s|^LNG\s/;
const LPG_NAME = /\bLPG\b|\bGAS\b|\bVLGC\b|\bBUTANE\b|\bPROPANE\b/;
/** Altera (ex-Teekay) "Navion …" fleet – shuttle tankers by design */
const SHUTTLE_NAME = /^NAVION\b/;
/** Production / storage units that broadcast AIS – not cargo ships */
const UNIT_NAME = /\bFPSO\b|\bFSO\b|\bFSU\b|\bFPU\b|\bFLNG\b|\bFSRU\b|\bFPF\b/;

/** Category of a tanker, or null when it is not a ship we want (or not a tanker at all). */
export function classify(v) {
  const name = (v.n ?? '').toUpperCase();
  const tanker = v.t >= 80 && v.t <= 89;
  const lngName = LNG_NAME.test(name);
  if (!tanker && !lngName) return null;
  if (UNIT_NAME.test(name) || v.unit) return null;
  if (lngName) return 'lng';
  const deep = (v.dmax ?? 0) > 13.5; // laden LNG carriers draw ~11–12.5 m, laden crude tankers 15–22 m
  if (!deep && (v.v ?? []).some((x) => x.k === 'lng') && (v.len ?? 0) >= 250) return 'lng';
  if (LPG_NAME.test(name)) return 'lpg';
  if (SHUTTLE_NAME.test(name) || (v.v ?? []).some((x) => x.k === 'offshore') || v.at?.k === 'offshore') return 'shuttle';
  if ((v.len ?? 0) >= 200) return 'crude';
  return 'product';
}

// ---- loading sites from the snapshots ----------------------------------------------------------

const SITE_RADIUS_KM = { offshore: 3, lng: 6, refinery: 7, terminal: 5 };
const NOT_A_PORT = /airport|asphalt|ethanol|biodiesel|rail|tank farm$|breakout|underground|cavern|merchant|wholesale|bulk stations/i;

function siteKind(p) {
  const type = String(p.type ?? '');
  const cat = String(p.category ?? '');
  if (p.active === false) return null;
  if (cat === 'loading' || cat === 'ship' || /FPSO|FSO|FSU|Floating Production|Loading Buoy|LOADING|BUOY|SBM/i.test(type)) return 'offshore';
  if (cat === 'lng' || /\bLNG\b|MELKØYA/i.test(String(p.name ?? ''))) return 'lng';
  if (cat === 'refinery') return 'refinery';
  if (cat === 'terminal' && !NOT_A_PORT.test(type)) return 'terminal';
  if (cat === 'onshore' && /TERMINAL|REFINERY|ONSHORE FACILITY/i.test(type)) return 'terminal';
  return null;
}

/** Loading points: { id, name, kind, lon, lat } from region facilities and the OGIM layer. */
export async function loadSites(dataRoot = 'public/data') {
  const files = [];
  for (const e of existsSync(dataRoot) ? await readdir(dataRoot, { withFileTypes: true }) : []) {
    if (e.isDirectory() && existsSync(path.join(dataRoot, e.name, 'facilities.geojson'))) files.push(path.join(dataRoot, e.name, 'facilities.geojson'));
  }
  const ogim = path.join(dataRoot, 'extra', 'ogim');
  if (existsSync(ogim)) for (const f of await readdir(ogim)) if (f.endsWith('.geojson')) files.push(path.join(ogim, f));
  const sites = [];
  for (const file of files) {
    const fc = JSON.parse(await readFile(file, 'utf8'));
    for (const f of fc.features ?? []) {
      if (f.geometry?.type !== 'Point') continue;
      const kind = siteKind(f.properties ?? {});
      if (!kind) continue;
      const [lon, lat] = f.geometry.coordinates;
      sites.push({ id: f.properties.id, name: f.properties.name, kind, lon, lat, country: f.properties.country ?? null });
    }
  }
  return sites;
}

const R = 6371;
const toRad = (d) => (d * Math.PI) / 180;
export function km(lon1, lat1, lon2, lat2) {
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** 0.25° grid of sites for nearest-site lookups. */
export function siteIndex(sites) {
  const cell = (lon, lat) => `${Math.floor(lon * 4)},${Math.floor(lat * 4)}`;
  const grid = new Map();
  for (const s of sites) {
    const k = cell(s.lon, s.lat);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(s);
  }
  return {
    count: sites.length,
    nearest(lon, lat) {
      const cx = Math.floor(lon * 4), cy = Math.floor(lat * 4);
      let best = null, bestKm = Infinity;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const s of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          const d = km(lon, lat, s.lon, s.lat);
          if (d <= SITE_RADIUS_KM[s.kind] && d < bestKm) { best = s; bestKm = d; }
        }
      }
      return best;
    },
  };
}

// ---- state ---------------------------------------------------------------------------------------

/**
 * One vessel (short keys – the file is downloaded by phones):
 *   m mmsi, n name, imo, cs call sign, t AIS ship type, c category, len/bm length/beam (m),
 *   d draught (m), dmax deepest draught seen, dest destination, eta, lat/lon, sog (kn), cog, hdg (°),
 *   ns navigational status, ts last position (unix s), src feed, at current site visit, v past visits
 */
const clean = (s) => (typeof s === 'string' ? s.replace(/@+/g, '').replace(/\s+/g, ' ').trim() : null) || null;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

export function createState(prev = null, prevTracks = null) {
  const vessels = new Map();
  for (const v of prev?.vessels ?? []) vessels.set(v.m, { ...v });
  const tracks = new Map(Object.entries(prevTracks?.tracks ?? {}).map(([m, t]) => [Number(m), t]));
  return { vessels, tracks, pending: new Map(), stats: { aisstream: 0, barentswatch: 0, positions: 0, statics: 0 } };
}

function vesselOf(state, mmsi) {
  let v = state.vessels.get(mmsi);
  if (!v) {
    v = { m: mmsi };
    state.vessels.set(mmsi, v);
  }
  return v;
}

/** Static & voyage data (name, type, size, draught, destination). */
export function applyStatic(state, mmsi, s, sites) {
  if (!mmsi) return;
  state.stats.statics++;
  const v = vesselOf(state, mmsi);
  if (s.name) v.n = clean(s.name) ?? v.n;
  if (s.type != null && s.type > 0) v.t = s.type;
  if (s.imo) v.imo = s.imo;
  if (s.callSign) v.cs = clean(s.callSign) ?? v.cs;
  if (s.length > 0) v.len = s.length;
  if (s.beam > 0) v.bm = s.beam;
  if (s.destination !== undefined) v.dest = clean(s.destination) ?? v.dest ?? null;
  if (s.eta) v.eta = s.eta;
  if (s.draught > 0 && s.draught < 30) {
    v.d = r1(s.draught);
    v.dmax = Math.max(v.dmax ?? 0, v.d);
    // draught set after leaving a site tells whether it loaded or discharged there
    const last = v.v?.[v.v.length - 1];
    if (!v.at && last && (s.ts ?? Date.now() / 1000) - last.d < 48 * 3600) last.dd = v.d;
    if (v.at) v.at.dd = v.d;
  }
  // a position that arrived before we knew what ship it was
  const p = state.pending.get(mmsi);
  if (p) {
    state.pending.delete(mmsi);
    applyPosition(state, mmsi, p, sites);
  }
}

/** Position report. Ships whose type is not known yet are parked until their static data arrives. */
export function applyPosition(state, mmsi, p, sites) {
  if (!mmsi || !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180 || (p.lat === 0 && p.lon === 0)) return;
  const v = state.vessels.get(mmsi);
  const lngName = LNG_NAME.test((v?.n ?? '').toUpperCase());
  if (!v || (v.t == null && !lngName)) {
    state.pending.set(mmsi, p);
    return;
  }
  // not a tanker: nothing to keep
  if (!(v.t >= 80 && v.t <= 89) && !lngName) return;
  if (v.ts && p.ts < v.ts) return; // older than what we have
  state.stats.positions++;
  v.lat = r4(p.lat);
  v.lon = r4(p.lon);
  v.sog = p.sog != null && p.sog < 102.3 ? r1(p.sog) : null;
  v.cog = p.cog != null && p.cog < 360 ? Math.round(p.cog) : null;
  v.hdg = p.hdg != null && p.hdg < 360 ? p.hdg : null;
  v.ns = p.ns ?? null;
  v.ts = p.ts;
  v.src = p.src;
  if (p.name && !v.n) v.n = clean(p.name);
  trackPoint(state, v);
  visit(v, sites);
}

function trackPoint(state, v) {
  let t = state.tracks.get(v.m);
  if (!t) state.tracks.set(v.m, (t = []));
  const last = t[t.length - 1];
  if (!last || (v.ts - last[2] >= TRACK_MIN_GAP_S) || km(last[0], last[1], v.lon, v.lat) >= TRACK_MIN_KM) {
    if (last && v.ts - last[2] < 120) t[t.length - 1] = [v.lon, v.lat, v.ts];
    else t.push([v.lon, v.lat, v.ts]);
  }
}

/** Arrival at / departure from a loading site. */
function visit(v, sites) {
  if (!sites) return;
  const slow = (v.sog ?? 0) <= STOP_KNOTS || v.ns === 1 || v.ns === 5;
  const site = slow ? sites.nearest(v.lon, v.lat) : null;
  if (site) {
    // stopped (not just slow) – one such report is enough for a call when reports are hours apart
    const still = (v.sog ?? 0) <= 0.5 || v.ns === 1 || v.ns === 5;
    if (v.at?.s === site.id) {
      v.at.l = v.ts;
      if (still) v.at.st = true;
    } else {
      closeVisit(v);
      v.at = { s: site.id, n: site.name, k: site.kind, a: v.ts, l: v.ts, da: v.d ?? null, ...(still ? { st: true } : {}) };
    }
    // a "tanker" that never leaves an offshore unit's position is the unit itself (FSO/FSU on AIS)
    if (site.kind === 'offshore' && v.ts - v.at.a > 10 * 86400) v.unit = true;
    return;
  }
  if (v.at && v.ts - v.at.l > LEAVE_S) closeVisit(v);
}

function closeVisit(v) {
  if (!v.at) return;
  const { s, n, k, a, l, da, dd, st } = v.at;
  v.at = null;
  // a few minutes drifting slowly past a site is not a call; a ship seen stopped there is
  if (l - a < 20 * 60 && !st) return;
  v.v = [...(v.v ?? []), { s, n, k, a, d: l, da, dd: dd ?? null }].slice(-MAX_VISITS);
}

/** Output files: vessels we want (classified), plus their tracks; drops what is too old. */
export function snapshot(state, now = Date.now() / 1000) {
  const vessels = [];
  const tracks = {};
  for (const v of state.vessels.values()) {
    if (!v.ts || now - v.ts > KEEP_HOURS * 3600) continue;
    const c = classify(v);
    if (!c) continue;
    v.c = c;
    vessels.push(v);
    const t = (state.tracks.get(v.m) ?? []).filter((p) => now - p[2] <= TRACK_HOURS * 3600);
    if (t.length > 1) tracks[v.m] = t;
  }
  vessels.sort((a, b) => a.m - b.m);
  const counts = {};
  for (const v of vessels) counts[v.c] = (counts[v.c] ?? 0) + 1;
  return { vessels, tracks, counts };
}

// ---- feeds -----------------------------------------------------------------------------------------

/** aisstream.io message → applyStatic / applyPosition (exported for tests). */
export function ingestAisstream(state, msg, sites) {
  const type = msg?.MessageType;
  const meta = msg?.MetaData ?? {};
  const body = msg?.Message?.[type];
  if (!body) return;
  const mmsi = Number(meta.MMSI ?? body.UserID);
  // "2024-05-01 12:34:56.123456789 +0000 UTC"
  const tm = String(meta.time_utc ?? '').match(/(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)/);
  const ts = (tm && Math.round(Date.parse(`${tm[1]}T${tm[2]}Z`) / 1000)) || Math.round(Date.now() / 1000);
  state.stats.aisstream++;
  if (type === 'ShipStaticData') {
    const dim = body.Dimension ?? {};
    const eta = body.Eta && body.Eta.Month ? `${String(body.Eta.Month).padStart(2, '0')}-${String(body.Eta.Day).padStart(2, '0')} ${String(body.Eta.Hour).padStart(2, '0')}:${String(body.Eta.Minute).padStart(2, '0')}` : null;
    applyStatic(state, mmsi, {
      name: body.Name ?? meta.ShipName,
      type: body.Type,
      imo: body.ImoNumber || null,
      callSign: body.CallSign,
      length: (dim.A ?? 0) + (dim.B ?? 0),
      beam: (dim.C ?? 0) + (dim.D ?? 0),
      draught: body.MaximumStaticDraught,
      destination: body.Destination,
      eta,
      ts,
    }, sites);
  } else if (type === 'PositionReport') {
    applyPosition(state, mmsi, {
      lat: body.Latitude ?? meta.latitude ?? meta.Latitude,
      lon: body.Longitude ?? meta.longitude ?? meta.Longitude,
      sog: body.Sog, cog: body.Cog,
      hdg: body.TrueHeading === 511 ? null : body.TrueHeading,
      ns: body.NavigationalStatus,
      ts, src: 'aisstream', name: meta.ShipName,
    }, sites);
  }
}

async function collectAisstream(state, sites, { apiKey, minutes }) {
  const until = Date.now() + minutes * 60_000;
  let attempt = 0;
  while (Date.now() < until - 5000) {
    attempt++;
    await new Promise((resolve) => {
      const ws = new WebSocket(process.env.AISSTREAM_URL ?? 'wss://stream.aisstream.io/v0/stream');
      ws.binaryType = 'arraybuffer';
      const decoder = new TextDecoder();
      const stop = setTimeout(() => ws.close(), Math.max(1000, until - Date.now()));
      let n = 0;
      ws.onopen = () => {
        log(`aisstream connected (attempt ${attempt}), listening until ${new Date(until).toISOString().slice(11, 19)} UTC`);
        ws.send(JSON.stringify({
          APIKey: apiKey,
          BoundingBoxes: [[[-90, -180], [90, 180]]],
          FilterMessageTypes: ['PositionReport', 'ShipStaticData'],
        }));
      };
      ws.onmessage = (e) => {
        let msg;
        try {
          msg = JSON.parse(typeof e.data === 'string' ? e.data : decoder.decode(e.data));
        } catch {
          return;
        }
        if (msg.error) {
          log(`aisstream error: ${msg.error}`);
          return;
        }
        ingestAisstream(state, msg, sites);
        if (++n % 50_000 === 0) log(`aisstream: ${n} messages, ${state.vessels.size} ships known`);
      };
      ws.onerror = (e) => log(`aisstream: ${e.message ?? 'connection error'}`);
      ws.onclose = () => {
        clearTimeout(stop);
        resolve();
      };
    });
    if (Date.now() < until - 5000) await new Promise((r) => setTimeout(r, Math.min(30_000, 2000 * attempt)));
  }
}

/** First defined value among several possible field names. */
const pick = (o, ...keys) => keys.map((k) => o?.[k]).find((x) => x != null);

export function ingestBarentswatch(state, rows, sites) {
  for (const r of rows) {
    const mmsi = Number(pick(r, 'mmsi', 'MMSI'));
    if (!mmsi) continue;
    state.stats.barentswatch++;
    const ts = Math.round(Date.parse(pick(r, 'msgtime', 'msgTime', 'timestamp') ?? '') / 1000) || Math.round(Date.now() / 1000);
    const dimA = pick(r, 'dimensionA'), dimB = pick(r, 'dimensionB'), dimC = pick(r, 'dimensionC'), dimD = pick(r, 'dimensionD');
    applyStatic(state, mmsi, {
      name: pick(r, 'name', 'shipName'),
      type: pick(r, 'shipType'),
      imo: pick(r, 'imoNumber', 'imo') || null,
      callSign: pick(r, 'callSign', 'callsign'),
      length: pick(r, 'shipLength') ?? (dimA != null && dimB != null ? dimA + dimB : 0),
      beam: pick(r, 'shipWidth') ?? (dimC != null && dimD != null ? dimC + dimD : 0),
      draught: pick(r, 'draught'),
      destination: pick(r, 'destination'),
      eta: pick(r, 'eta') ? String(pick(r, 'eta')).slice(5, 16).replace('T', ' ') : null,
      ts,
    }, sites);
    applyPosition(state, mmsi, {
      lat: pick(r, 'latitude', 'lat'), lon: pick(r, 'longitude', 'lon'),
      sog: pick(r, 'speedOverGround', 'sog'), cog: pick(r, 'courseOverGround', 'cog'),
      hdg: pick(r, 'trueHeading', 'heading'), ns: pick(r, 'navigationalStatus'),
      ts, src: 'barentswatch',
    }, sites);
  }
}

async function collectBarentswatch(state, sites, { clientId, clientSecret }) {
  const tokenRes = await fetch('https://id.barentswatch.no/connect/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope: 'ais' }),
  });
  if (!tokenRes.ok) throw new Error(`BarentsWatch token: HTTP ${tokenRes.status} ${(await tokenRes.text()).slice(0, 200)}`);
  const { access_token: token } = await tokenRes.json();
  const r = await fetch('https://live.ais.barentswatch.no/v1/latest/combined?modelType=Full&modelFormat=Json', { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`BarentsWatch latest: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const rows = await r.json();
  const list = Array.isArray(rows) ? rows : rows.features?.map((f) => ({ ...f.properties, longitude: f.geometry?.coordinates?.[0], latitude: f.geometry?.coordinates?.[1] })) ?? [];
  // static data first, so tankers are known before their positions are applied
  ingestBarentswatch(state, list, sites);
  log(`BarentsWatch: ${list.length} ships in Norwegian waters`);
}

// ---- main ------------------------------------------------------------------------------------------

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export async function build({ minutes = 4, out = 'public/data/ais', dataRoot = 'public/data' } = {}) {
  const apiKey = process.env.AISSTREAM_API_KEY;
  const bw = process.env.BARENTSWATCH_CLIENT_ID && process.env.BARENTSWATCH_CLIENT_SECRET;
  if (!apiKey && !bw) throw new Error('no AIS source configured: set AISSTREAM_API_KEY and/or BARENTSWATCH_CLIENT_ID + BARENTSWATCH_CLIENT_SECRET');
  const prev = await readJson(path.join(out, 'vessels.json'));
  const prevTracks = await readJson(path.join(out, 'tracks.json'));
  const state = createState(prev, prevTracks);
  const sites = siteIndex(await loadSites(dataRoot));
  log(`${state.vessels.size} tankers from the previous run, ${sites.count} loading sites`);

  const sources = [];
  const jobs = [];
  if (bw) {
    sources.push({ id: 'barentswatch', label: 'BarentsWatch / Norwegian Coastal Administration', url: 'https://www.barentswatch.no/', licence: 'NLOD' });
    jobs.push(collectBarentswatch(state, sites, { clientId: process.env.BARENTSWATCH_CLIENT_ID, clientSecret: process.env.BARENTSWATCH_CLIENT_SECRET }).catch((e) => log(`BarentsWatch failed: ${e.message}`)));
  }
  if (apiKey) {
    sources.push({ id: 'aisstream', label: 'aisstream.io', url: 'https://aisstream.io/' });
    jobs.push(collectAisstream(state, sites, { apiKey, minutes }).catch((e) => log(`aisstream failed: ${e.message}`)));
  }
  await Promise.all(jobs);
  // BarentsWatch ran before the stream had static data for some ships; pending positions without a type are dropped
  await write(state, sources, out);
}

export async function write(state, sources, out) {
  const now = Math.round(Date.now() / 1000);
  const { vessels, tracks, counts } = snapshot(state, now);
  log(`messages: ${state.stats.aisstream} aisstream, ${state.stats.barentswatch} BarentsWatch → ${vessels.length} tankers ${JSON.stringify(counts)}`);
  await mkdir(out, { recursive: true });
  const generatedAt = new Date(now * 1000).toISOString();
  // write + rename, so the dev server never serves a half-written file
  const put = async (name, data) => {
    const tmp = path.join(out, `.${name}.tmp`);
    await writeFile(tmp, JSON.stringify(data));
    await rename(tmp, path.join(out, name));
  };
  await put('tracks.json', { generatedAt, tracks });
  await put('vessels.json', { generatedAt, sources, counts, vessels });
}

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
runIfMain(import.meta.url, () => build({ minutes: Number(arg('--minutes', 4)), out: arg('--out', 'public/data/ais') }));
