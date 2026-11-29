#!/usr/bin/env node
/**
 * Builds the historical production snapshot behind the "History" timeline:
 * annual oil and gas production per country from the start of the oil industry to today.
 *
 * Sources
 *   - Our World in Data "fossil-fuels" Grapher CSV (CC BY 4.0): per-country oil and gas production
 *     1900–today in TWh. OWID merges Etemad & Luciani, *World Energy Production 1800–1985* (machine-
 *     readable 1900–1979 via The Shift Project), the Energy Institute Statistical Review and the U.S. EIA.
 *     Historical entities (USSR, Czechoslovakia, Yugoslavia, …) are included for the years when no
 *     successor state reports.
 *   - U.S. EIA "U.S. Field Production of Crude Oil" (public domain): annual 1859–today, used for the
 *     years before 1900 and scaled so the series joins OWID's value in 1900.
 *   - Approximate pre-1900 Russian Empire (Baku) output from standard histories, flagged as approximate.
 *   - Label points from public/data/countries.geojson (Natural Earth, built by fetch-trade.mjs).
 *
 * Output: public/data/history.json (TWh/year, arrays aligned to a `from` year per series).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dataDir, makeLog, parseCsv, round, runIfMain } from './lib.mjs';

const OUT = dataDir('history.json');
const CACHE = path.resolve('.cache/owid');
/** Country label points come from the trade snapshot – the one being built in this run, else the published one. */
const COUNTRIES_GEOJSON = [dataDir('countries.geojson'), path.resolve('public/data/countries.geojson')].find((p) => existsSync(p)) ?? dataDir('countries.geojson');
const OWID_URL = (fuel) => `https://ourworldindata.org/grapher/fossil-fuels.csv?fuel=${fuel}&metric=production&per_capita=total`;
const EIA_URL = 'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=MCRFPUS1&f=A';
const log = makeLog('history');

/** OWID entity → successor ISO3 codes. The entity is kept only in years when none of them has data. */
const SUCCESSORS = {
  USSR: ['RUS', 'UKR', 'KAZ', 'AZE', 'TKM', 'UZB', 'BLR', 'GEO', 'KGZ', 'TJK', 'LTU', 'LVA', 'EST', 'MDA', 'ARM'],
  Czechoslovakia: ['CZE', 'SVK'],
  Yugoslavia: ['SRB', 'HRV', 'SVN', 'BIH', 'MKD', 'MNE', 'Serbia and Montenegro'],
  'Serbia and Montenegro': ['SRB', 'MNE'],
  'East Germany': ['DEU'],
  'West Germany': ['DEU'],
};
/** Display names and bubble positions for entities without an ISO3 outline. */
const HISTORICAL = {
  USSR: { name: 'Russia / USSR', lon: 60, lat: 56 },
  Czechoslovakia: { name: 'Czechoslovakia', lon: 17.5, lat: 49.3 },
  Yugoslavia: { name: 'Yugoslavia', lon: 19, lat: 44.5 },
  'Serbia and Montenegro': { name: 'Serbia and Montenegro', lon: 20.5, lat: 43.9 },
  'East Germany': { name: 'East Germany', lon: 12.7, lat: 52.2 },
  'West Germany': { name: 'West Germany', lon: 9, lat: 50.5 },
};
/** Small states missing from the 1:110m outlines. */
const FALLBACK_POINTS = { BHR: [50.55, 26.05], BRB: [-59.55, 13.18], BRN: [114.7, 4.5], TTO: [-61.2, 10.5], SGP: [103.82, 1.35], MLT: [14.4, 35.9], HKG: [114.17, 22.3] };
/**
 * Russian Empire crude output before 1900 in million tonnes (≈ Mtoe), from the usual histories of the
 * Baku industry (Yergin, *The Prize*; Mir-Babayev). Interpolated between points and flagged approximate.
 */
const RUSSIA_PRE_1900_MT = [[1863, 0.005], [1870, 0.03], [1875, 0.08], [1880, 0.4], [1885, 1.9], [1890, 3.9], [1895, 6.1], [1898, 8.3], [1899, 9.1]];
const TWH_PER_MTOE = 11.63;
const START_YEAR = 1859;

async function cached(name, url, headers = {}) {
  mkdirSync(CACHE, { recursive: true });
  const p = path.join(CACHE, name);
  if (existsSync(p)) return readFileSync(p, 'utf8');
  log('downloading', name);
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; oil-gas-map fetch-history)', ...headers } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const text = await r.text();
  writeFileSync(p, text);
  return text;
}

/** entity name → { code, byYear: Map<year, TWh> } */
async function fetchOwid(fuel) {
  const rows = parseCsv(await cached(`${fuel}-production.csv`, OWID_URL(fuel)));
  const header = rows.shift();
  const ei = header.indexOf('Entity'), ci = header.indexOf('Code'), yi = header.indexOf('Year');
  const vi = header.findIndex((c) => c.toLowerCase() === fuel);
  if ([ei, ci, yi, vi].some((i) => i < 0)) throw new Error(`OWID ${fuel}: unexpected columns ${header.join(',')}`);
  const entities = new Map();
  for (const r of rows) {
    const year = Number(r[yi]), value = Number(r[vi]);
    if (!Number.isInteger(year) || !Number.isFinite(value)) continue;
    const code = r[ci], name = r[ei];
    const historical = name in SUCCESSORS;
    if (!/^[A-Z]{3}$/.test(code) && !historical) continue; // regional aggregates (Europe, OPEC, World …)
    if (!entities.has(name)) entities.set(name, { code: historical ? name : code, name, byYear: new Map() });
    entities.get(name).byYear.set(year, value);
  }
  log(`OWID ${fuel}: ${entities.size} entities`);
  return entities;
}

/** World total from OWID (the "World" entity) → Map<year, TWh> */
async function fetchOwidWorld(fuel) {
  const rows = parseCsv(await cached(`${fuel}-production.csv`, OWID_URL(fuel)));
  const header = rows.shift();
  const ei = header.indexOf('Entity'), yi = header.indexOf('Year');
  const vi = header.findIndex((c) => c.toLowerCase() === fuel);
  const byYear = new Map();
  for (const r of rows) if (r[ei] === 'World' && Number.isFinite(Number(r[vi]))) byYear.set(Number(r[yi]), Number(r[vi]));
  return byYear;
}

/** EIA annual U.S. crude production (thousand barrels) → Map<year, kbbl>, parsed from the "decade table". */
async function fetchEiaUs() {
  const html = await cached('eia-us-crude-annual.html', EIA_URL);
  const byYear = new Map();
  const rowRe = /<tr[^>]*>\s*<td[^>]*>(?:&nbsp;|\s)*(\d{4})'s\s*<\/td>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = rowRe.exec(html))) {
    const decade = Number(m[1]);
    const cells = [...m[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1].replace(/<[^>]+>/g, '').replace(/[,\s]/g, ''));
    cells.forEach((cell, i) => { if (/^\d+$/.test(cell)) byYear.set(decade + i, Number(cell)); });
  }
  if (!byYear.has(1859) || !byYear.has(1900)) throw new Error('EIA page: could not parse the annual table (layout changed?)');
  log(`EIA US crude: ${byYear.size} years (${Math.min(...byYear.keys())}–${Math.max(...byYear.keys())})`);
  return byYear;
}

function labelPoints() {
  const points = new Map(Object.entries(FALLBACK_POINTS));
  if (existsSync(COUNTRIES_GEOJSON)) {
    const fc = JSON.parse(readFileSync(COUNTRIES_GEOJSON, 'utf8'));
    for (const f of fc.features) points.set(f.properties.code, [f.properties.lx, f.properties.ly]);
  } else log(`warning: ${COUNTRIES_GEOJSON} missing (run npm run fetch:trade) – only fallback label points available`);
  return points;
}

/** Linear interpolation of [[year, value], …] onto every year in range. */
function interpolate(points, from, to) {
  const out = new Map();
  for (let y = from; y <= to; y++) {
    const i = points.findIndex(([py]) => py >= y);
    if (i < 0) break;
    const [y1, v1] = points[i];
    if (y1 === y || i === 0) { out.set(y, y1 === y ? v1 : null); continue; }
    const [y0, v0] = points[i - 1];
    out.set(y, v0 + ((v1 - v0) * (y - y0)) / (y1 - y0));
  }
  return out;
}

export async function build() {
  const [oil, gas, worldOil, worldGas, eiaUs] = await Promise.all([fetchOwid('oil'), fetchOwid('gas'), fetchOwidWorld('oil'), fetchOwidWorld('gas'), fetchEiaUs()]);
  const points = labelPoints();

  // US before 1900: EIA barrels scaled so that 1900 equals OWID (TWh per barrel differs slightly between sources)
  const usa = oil.get('United States');
  const scale = usa.byYear.get(1900) / eiaUs.get(1900);
  log(`US pre-1900 scale: ${round(scale * 1000, 3)} TWh per million barrels (EIA 1900 = ${eiaUs.get(1900)} kbbl, OWID 1900 = ${round(usa.byYear.get(1900), 1)} TWh)`);
  for (let y = START_YEAR; y < 1900; y++) if (eiaUs.has(y)) usa.byYear.set(y, eiaUs.get(y) * scale);

  // Russian Empire before 1900 (approximate) is attached to the USSR series
  const ussr = oil.get('USSR');
  for (const [y, mt] of interpolate(RUSSIA_PRE_1900_MT, 1863, 1899)) if (mt != null) ussr.byYear.set(y, mt * TWH_PER_MTOE);
  ussr.approxUntil = 1899;

  // historical entities only count in years when none of their successors reports (avoids USSR + Russia double counting)
  for (const [fuel, fuelMap] of [['oil', oil], ['gas', gas]]) {
    const byCode = new Map([...fuelMap.values()].map((e) => [e.code, e]));
    for (const [name, successors] of Object.entries(SUCCESSORS)) {
      const e = fuelMap.get(name);
      if (!e) continue;
      let dropped = 0;
      for (const year of [...e.byYear.keys()]) {
        if (successors.some((s) => (byCode.get(s)?.byYear.get(year) ?? 0) > 0)) { e.byYear.delete(year); dropped++; }
      }
      if (dropped) log(`${fuel} ${name}: dropped ${dropped} years overlapping successor states`);
    }
  }

  const to = Math.max(...worldOil.keys());
  const names = new Set([...oil.keys(), ...gas.keys()]);
  const countries = [];
  for (const name of names) {
    const o = oil.get(name), g = gas.get(name);
    const code = (o ?? g).code;
    const years = [...(o?.byYear.keys() ?? []), ...(g?.byYear.keys() ?? [])].filter((y) => ((o?.byYear.get(y) ?? 0) > 0 || (g?.byYear.get(y) ?? 0) > 0));
    if (!years.length) continue;
    const from = Math.min(...years);
    const point = HISTORICAL[name] ? [HISTORICAL[name].lon, HISTORICAL[name].lat] : points.get(code);
    if (!point) { log(`warning: no label point for ${name} (${code}) – skipped`); continue; }
    const series = (e) => Array.from({ length: to - from + 1 }, (_, i) => { const v = e?.byYear.get(from + i); return v == null ? null : round(v, 1); });
    countries.push({
      code,
      name: HISTORICAL[name]?.name ?? name,
      lon: point[0],
      lat: point[1],
      from,
      oil: series(o),
      gas: series(g),
      ...(o?.approxUntil ? { approxUntil: o.approxUntil } : {}),
    });
  }
  countries.sort((a, b) => a.name.localeCompare(b.name));

  // World: OWID from 1900, sum of the available country series before that
  const world = { oil: [], gas: [] };
  for (let y = START_YEAR; y <= to; y++) {
    const sum = (fuel) => countries.reduce((s, c) => s + (c[fuel][y - c.from] ?? 0), 0);
    world.oil.push(round(y >= 1900 ? worldOil.get(y) ?? sum('oil') : sum('oil'), 1));
    world.gas.push(round(y >= 1900 ? worldGas.get(y) ?? sum('gas') : sum('gas'), 1));
  }

  const snapshot = {
    source: 'Our World in Data – fossil fuel production (Energy Institute Statistical Review of World Energy; Etemad & Luciani, World Energy Production 1800–1985, via The Shift Project; U.S. EIA). U.S. 1859–1899 from the U.S. EIA; Russian Empire before 1900 approximate.',
    sourceUrl: 'https://ourworldindata.org/grapher/fossil-fuels?fuel=oil&metric=production',
    licence: 'CC BY 4.0 (Our World in Data); U.S. EIA data public domain',
    fetchedAt: new Date().toISOString(),
    unit: 'TWh',
    note: 'Annual production in energy terms (TWh). Country series start when the source first reports output; the USSR is shown as one unit until its successor states report separately (1985). Values before 1900 are approximate.',
    from: START_YEAR,
    to,
    world,
    countries,
  };
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(snapshot));
  log(`wrote ${countries.length} series ${START_YEAR}–${to} → ${OUT} (${Math.round(JSON.stringify(snapshot).length / 1024)} kB)`);
}

runIfMain(import.meta.url, build);
