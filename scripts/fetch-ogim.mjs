#!/usr/bin/env node
/**
 * OGIM – Oil and Gas Infrastructure Mapping database (Environmental Defense Fund / MethaneSAT),
 * Zenodo, CC BY 4.0. Two supplementary layers (see scripts/sources.mjs):
 *
 *   facilities  refineries, LNG terminals, gas plants, petroleum terminals, compressor stations and
 *               offshore platforms → public/data/extra/ogim/<region>.geojson, merged into the
 *               "Platforms & plants" layer of every region
 *   flaring     VIIRS Nightfire flare sites with annual flared gas 2012–… → extra/flaring/<region>.geojson
 *
 * The GeoPackage is 3.8 GB; scripts/remote-sqlite.mjs reads just the tables we need with HTTP range
 * requests (~20 MB). Tables are cached in .cache/ogim/<record>/ – delete the folder to re-download.
 *
 * Features that a region snapshot already has are skipped: a national facility (Sodir, NSTA) within
 * a short distance wins, and a named OGIM platform replaces an unnamed satellite-detected OOGPs
 * platform at the same spot (listed in `supersedes`; the app hides those).
 *
 * Usage: node scripts/fetch-ogim.mjs facilities|flaring   (normally via scripts/build.mjs)
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { openRemoteSqlite } from './remote-sqlite.mjs';
import { regionOfPlace } from './sources.mjs';
import { dataDir, distKm, makeLog, round, runIfMain, titleCase, writer } from './lib.mjs';

const log = makeLog('ogim');
/** Concept record – always resolves to the newest OGIM version. */
const CONCEPT = 'https://zenodo.org/api/records/7466757';
const PINNED = { record: '24505991', version: '3.1', url: 'https://zenodo.org/records/24505991/files/OGIM_v3.1.gpkg' };
const CACHE = path.resolve('.cache/ogim');
const PUBLISHED = path.resolve('public/data');
const MCF_TO_MCM = 0.0283168; // million cubic feet → million m³

// ---- download (cached) ------------------------------------------------------------------

async function latestRelease() {
  try {
    const r = await fetch(CONCEPT, { headers: { 'User-Agent': 'curl/8.5.0' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const f = j.files?.find((x) => /\.gpkg$/i.test(x.key));
    if (!f) throw new Error('no .gpkg in the latest record');
    return { record: String(j.id), version: String(j.metadata?.version ?? '?').replace(/^version\s*/i, ''), url: `https://zenodo.org/records/${j.id}/files/${f.key}` };
  } catch (e) {
    log(`could not resolve the latest OGIM release (${e.message}) – using v${PINNED.version}`);
    return PINNED;
  }
}

async function loadTables(names) {
  const rel = await latestRelease();
  const dir = path.join(CACHE, rel.record);
  await mkdir(dir, { recursive: true });
  const missing = names.filter((n) => !existsSync(path.join(dir, `${n}.json`)));
  if (missing.length) {
    log(`reading ${missing.join(', ')} from OGIM v${rel.version} (${rel.url})`);
    const db = await openRemoteSqlite(rel.url, { log });
    for (const n of missing) {
      const rows = (await db.readTable(n)).map(({ geom, ...r }) => r); // LATITUDE/LONGITUDE columns are enough
      await writeFile(path.join(dir, `${n}.json`), JSON.stringify(rows));
    }
  } else log(`using cached OGIM v${rel.version} tables in ${path.relative(process.cwd(), dir)}`);
  const out = {};
  for (const n of names) out[n] = JSON.parse(await readFile(path.join(dir, `${n}.json`), 'utf8'));
  return { rel, tables: out };
}

// ---- helpers ------------------------------------------------------------------------------

/** OGIM placeholders ('N/A', -999, 1900-01-01) → null */
const v = (x) => (x == null || x === '' || x === 'N/A' || x === -999 || x === '1900-01-01' ? null : x);
const nice = (s) => (v(s) == null ? null : titleCase(String(s)).replace(/\b(Lng|Ngl|Lpg|Cpf|Fpso|Usa|Llc|Inc|Plc|Sa|Spa|Ltd|Bv|Nv)\b/g, (m) => m.toUpperCase()));
const fmtInt = (n) => Math.round(n).toLocaleString('en-US').replace(/,/g, ' ');
/** Drop null/undefined properties – they are a large share of the file otherwise. */
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x != null));
const inactive = (s) => /INACTIVE|ABANDON|DECOMMISSION|SHUT|CLOSED|IDLE|CANCEL/i.test(String(s ?? ''));

/** One entry per OGIM table: how its rows become facilities. */
const FACILITY_TABLES = {
  Crude_Oil_Refineries: {
    category: 'refinery', type: () => 'Crude oil refinery', processing: () => true,
    capacity: (r) => (v(r.LIQ_CAPACITY_BPD) ? `${fmtInt(r.LIQ_CAPACITY_BPD)} bbl/d` : null),
  },
  LNG_Facilities: {
    category: 'lng',
    type: (r) => (r.FAC_TYPE === 'EXPORT' ? 'LNG export (liquefaction)' : r.FAC_TYPE === 'IMPORT' ? 'LNG import (regasification)' : 'LNG terminal'),
    processing: (r) => r.FAC_TYPE === 'EXPORT',
    capacity: (r) => (v(r.GAS_CAPACITY_MMCFD) ? `${fmtInt(r.GAS_CAPACITY_MMCFD)} MMcf/d (≈ ${round(r.GAS_CAPACITY_MMCFD / 131.5, 1)} Mt/yr LNG)` : null),
  },
  Gathering_and_Processing: {
    category: 'gasplant',
    // the gathering *systems* are pipe networks without a meaningful point – leave them out
    skip: (r) => /GATHERING SYSTEM|GATHERING LINE/i.test(r.FAC_TYPE ?? '') || /ABANDON/i.test(r.OGIM_STATUS ?? ''),
    type: (r) => nice(r.FAC_TYPE) ?? 'Gathering / processing facility',
    processing: (r) => /PLANT|PROCESS|TREAT|FRACTION|STABILI|SEPARAT|DEHYDRAT|CPF/i.test(r.FAC_TYPE ?? ''),
    capacity: (r) => (v(r.GAS_CAPACITY_MMCFD) ? `${fmtInt(r.GAS_CAPACITY_MMCFD)} MMcf/d gas` : v(r.LIQ_CAPACITY_BPD) ? `${fmtInt(r.LIQ_CAPACITY_BPD)} bbl/d` : null),
  },
  Petroleum_Terminals: {
    category: 'terminal', type: (r) => nice(r.FAC_TYPE) ?? 'Petroleum terminal', processing: () => false,
    capacity: (r) => (v(r.LIQ_CAPACITY_BPD) ? `${fmtInt(r.LIQ_CAPACITY_BPD)} bbl/d` : null),
  },
  Natural_Gas_Compressor_Stations: {
    category: 'compressor',
    // thousands of small field compressors in Canada/US – keep the transmission network, drop the dead ones
    skip: (r) => /GATHERING COMPRESSOR/i.test(r.FAC_TYPE ?? '') || inactive(r.OGIM_STATUS),
    type: (r) => nice(r.FAC_TYPE) ?? 'Compressor station', processing: () => false,
    capacity: (r) => (v(r.GAS_CAPACITY_MMCFD) ? `${fmtInt(r.GAS_CAPACITY_MMCFD)} MMcf/d` : null),
  },
  Offshore_Platforms: {
    category: (r) => {
      const t = String(r.FAC_TYPE ?? '');
      if (/FPSO|FSO|FLOATING PRODUCTION STORAGE|SHIP/i.test(t)) return 'ship';
      if (/TLP|TENSION LEG|SPAR|SEMI|FLOATING/i.test(t)) return 'floater';
      return 'fixed';
    },
    offshore: true,
    type: (r) => nice(r.FAC_TYPE) ?? 'Offshore platform',
    processing: (r) => /PROCESS|PRODUCTION PLATFORM|CPF|CENTRAL|HUB/i.test(r.FAC_TYPE ?? ''),
    capacity: () => null,
  },
};
/** Offshore platforms in these regions come from the national regulator – OGIM copies them. Brazil's
 * ANP data has no platform positions, so OGIM's are kept there. */
const NATIONAL_PLATFORMS = new Set(['no', 'uk', 'gom']);
/** How close (km) an existing facility must be to count as the same installation. */
const SAME_KM = { offshore: 1.0, onshore: 2.0 };

/** Grid index over the published surface facilities of a region (for duplicate checks). */
async function baseIndex(region) {
  const file = path.join(PUBLISHED, region, 'facilities.geojson');
  const fc = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : { features: [] };
  const cells = new Map();
  const key = (x, y) => `${Math.floor(x * 20)},${Math.floor(y * 20)}`; // 0.05° cells
  for (const f of fc.features) {
    if (f.geometry?.type !== 'Point' || f.properties?.category === 'subsea') continue;
    const k = key(...f.geometry.coordinates);
    cells.set(k, [...(cells.get(k) ?? []), f]);
  }
  return {
    nearest([x, y], maxKm, pred) {
      let best = null, bestD = maxKm;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const f of cells.get(`${Math.floor(x * 20) + i},${Math.floor(y * 20) + j}`) ?? []) {
          if (!pred(f)) continue;
          const d = distKm([x, y], f.geometry.coordinates);
          if (d <= bestD) { best = f; bestD = d; }
        }
      }
      return best;
    },
  };
}

function byRegion(rows, unknown) {
  const out = new Map();
  for (const r of rows) {
    const reg = regionOfPlace(r.COUNTRY, r.LONGITUDE, r.LATITUDE, r.ON_OFFSHORE === 'OFFSHORE' ? true : r.ON_OFFSHORE === 'ONSHORE' ? false : undefined);
    if (!reg) { unknown.set(r.COUNTRY, (unknown.get(r.COUNTRY) ?? 0) + 1); continue; }
    if (!Number.isFinite(r.LONGITUDE) || !Number.isFinite(r.LATITUDE)) continue;
    out.set(reg.region, [...(out.get(reg.region) ?? []), { ...r, iso: reg.iso }]);
  }
  return out;
}

// ---- builders -----------------------------------------------------------------------------

async function buildFacilities(outDir) {
  const { rel, tables } = await loadTables(Object.keys(FACILITY_TABLES));
  const write = writer(outDir);
  const unknown = new Map();
  const regions = {};
  const perRegion = new Map();
  for (const [table, rows] of Object.entries(tables)) {
    for (const [region, rs] of byRegion(rows, unknown)) perRegion.set(region, [...(perRegion.get(region) ?? []), ...rs.map((r) => ({ ...r, table }))]);
  }
  const totals = { duplicates: 0, superseded: 0 };
  const byCategory = {};
  for (const [region, rows] of [...perRegion].sort()) {
    const base = await baseIndex(region);
    const seen = new Set();
    const named = new Map(); // category|name → coordinates already taken
    const supersededHere = new Set();
    const features = [];
    for (const r of rows) {
      const spec = FACILITY_TABLES[r.table];
      if (spec.skip?.(r)) continue;
      if (spec.offshore && NATIONAL_PLATFORMS.has(region)) continue;
      const coord = [round(r.LONGITUDE, 5), round(r.LATITUDE, 5)];
      const category = typeof spec.category === 'function' ? spec.category(r) : spec.category;
      const name = nice(r.FAC_NAME);
      const dupKey = `${category}|${coord[0].toFixed(3)}|${coord[1].toFixed(3)}|${name ?? ''}`;
      if (seen.has(dupKey)) continue; // the same installation reported by two OGIM inputs
      seen.add(dupKey);
      if (name) {
        // OGIM merges many inputs: the same refinery can appear 2–4 times a few hundred metres apart
        const k = `${category}|${name.toLowerCase()}`;
        if ((named.get(k) ?? []).some((c) => distKm(c, coord) < 5)) continue;
        named.set(k, [...(named.get(k) ?? []), coord]);
      }

      const isOogp = (f) => String(f.properties.id).includes('-oogp-');
      const national = base.nearest(coord, spec.offshore ? SAME_KM.offshore : SAME_KM.onshore, (f) => !isOogp(f) && (spec.offshore ? f.properties.category !== 'onshore' : true));
      if (national && (spec.offshore || ['onshore', 'landfall'].includes(national.properties.category))) { totals.duplicates++; continue; }
      let supersedes;
      if (spec.offshore) {
        const sat = base.nearest(coord, SAME_KM.offshore, (f) => isOogp(f) && !supersededHere.has(f.properties.id));
        if (sat) { supersededHere.add(sat.properties.id); supersedes = [sat.properties.id]; totals.superseded++; }
      }
      const status = v(r.OGIM_STATUS) ?? v(r.FAC_STATUS);
      const type = spec.type(r);
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: coord },
        properties: compact({
          id: `ogim-${r.OGIM_ID}`,
          kind: 'facility',
          src: 'ogim',
          country: r.iso,
          name: name ?? `${type} (unnamed)`,
          type,
          category,
          phase: status,
          active: !inactive(status),
          surface: true,
          processing: !!spec.processing(r),
          operator: nice(r.OPERATOR),
          startup: v(r.INSTALL_DATE),
          capacity: spec.capacity(r),
          commodity: nice(r.COMMODITY),
          supersedes,
        }),
      });
      byCategory[category] = (byCategory[category] ?? 0) + 1;
    }
    if (!features.length) continue;
    await write(`${region}.geojson`, { type: 'FeatureCollection', features });
    regions[region] = features.length;
  }
  if (unknown.size) log(`rows with a country outside every region (skipped): ${[...unknown].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  log(`${Object.values(regions).reduce((a, b) => a + b, 0)} facilities in ${Object.keys(regions).length} regions; ${totals.duplicates} already in a national snapshot, ${totals.superseded} satellite platforms named`);
  return { rel, regions, counts: { facilities: Object.values(regions).reduce((a, b) => a + b, 0), ...byCategory } };
}

async function buildFlaring(outDir) {
  const { rel, tables } = await loadTables(['Natural_Gas_Flaring_Detections']);
  const rows = tables.Natural_Gas_Flaring_Detections;
  const years = Object.keys(rows[0] ?? {}).map((k) => k.match(/^MMCF_(\d{4})$/)?.[1]).filter(Boolean).map(Number).sort();
  const [from, to] = [years[0], years[years.length - 1]];
  const write = writer(outDir);
  const unknown = new Map();
  const regions = {};
  let kept = 0, small = 0, total = 0;
  for (const [region, rs] of [...byRegion(rows, unknown)].sort()) {
    const features = [];
    for (const r of rs) {
      const vols = years.map((y) => round((Number(r[`MMCF_${y}`]) || 0) * MCF_TO_MCM, 2));
      total += vols[vols.length - 1];
      // keep sites that flared at least 0.5 million m³ in one of the last three years
      if (Math.max(...vols.slice(-3)) < 0.5) { small++; continue; }
      const name = nice(r.FAC_NAME);
      const hc = { OIL: 'oil', GAS: 'gas', LNG: 'LNG' }[r.FAC_TYPE] ?? null;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [round(r.LONGITUDE, 4), round(r.LATITUDE, 4)] },
        properties: compact({
          id: `flare-${r.OGIM_ID}`,
          kind: 'flare',
          src: 'flaring',
          country: r.iso,
          name: name ? `Flaring – ${name}` : `Flare site${hc ? ` (${hc})` : ''}`,
          type: hc ? `Upstream ${hc}` : 'Flare',
          operator: nice(r.OPERATOR),
          offshore: r.ON_OFFSHORE === 'OFFSHORE',
          from,
          vols,
          latest: vols[vols.length - 1],
        }),
      });
    }
    if (!features.length) continue;
    kept += features.length;
    await write(`${region}.geojson`, { type: 'FeatureCollection', features });
    regions[region] = features.length;
  }
  log(`${kept} flare sites kept, ${small} small ones dropped; ${round(total / 1000, 1)} bcm flared in ${to} (all sites)`);
  return { rel, regions, counts: { sites: kept }, extra: { years: [from, to], totalBcm: round(total / 1000, 1) } };
}

export async function build(dataset = 'facilities') {
  const id = dataset === 'flaring' ? 'flaring' : 'ogim';
  const outDir = dataDir('extra', id);
  const res = dataset === 'flaring' ? await buildFlaring(outDir) : await buildFacilities(outDir);
  // index.json describes the layer to scripts/build.mjs (manifest) and to the app
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'index.json'), JSON.stringify({
    id,
    fetchedAt: new Date().toISOString(),
    source: `OGIM v${res.rel.version} (Zenodo record ${res.rel.record})`,
    regions: res.regions,
    counts: res.counts,
    ...(res.extra ?? {}),
  }, null, 1));
}

runIfMain(import.meta.url, () => build(process.argv[2]));
