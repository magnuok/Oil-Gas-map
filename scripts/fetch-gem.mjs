#!/usr/bin/env node
/**
 * Builds a region snapshot from *global* open datasets, for parts of the world where no
 * national regulator publishes field-level open data. Writes the same
 * normalised files as scripts/fetch-sodir.mjs / fetch-nsta.mjs to public/data/<region>/.
 *
 * Sources
 *   - Global Energy Monitor (CC BY 4.0, https://globalenergymonitor.org/)
 *       GOGET  Global Oil & Gas Extraction Tracker – fields/units with owners, operator and the latest
 *              annual production estimate (oil: million bbl/y, gas: million m³/y)
 *       GOIT   Global Oil Infrastructure Tracker – oil/NGL pipelines
 *       GGIT   Global Gas Infrastructure Tracker – gas pipelines
 *     fetched as the GeoJSON feeds GEM's own maps use (github.com/GlobalEnergyMonitor).
 *   - OOGPs – Offshore Oil and Gas Platforms detected from Sentinel imagery 2017–2023
 *     (Zenodo 10.5281/zenodo.18350974, CC BY 4.0). Positions only – no names or operators.
 *
 * Caveats baked into the output (also written to summary.note / field note):
 *   - production is ONE annual estimate per field (reference year varies), spread evenly over
 *     12 months so the app's charts and "last 12 months" figures work; it is not a time series
 *   - no wellbores, licences or reserves
 *
 * Usage: node scripts/fetch-gem.mjs <region> | all   (regions: see scripts/gem-regions.mjs; `npm run fetch:gem` builds all)
 *
 * The world outside Norway and the UK is split into GEM-backed regions by country so that each
 * snapshot stays small enough to load as plain GeoJSON. Every GEM country must belong to exactly
 * one region; the script warns about countries that are not assigned (new in the GEM feed).
 * Importable: scripts/build.mjs calls build([regionId]) with DATA_OUT pointing at its staging dir.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  areaKm2, buildCompanies, compactProduction, dataDir, distKm, fc, feature, fieldPoints, isMain, labelPoint, makeLog, pointInGeometry, round, slug, writer,
} from './lib.mjs';
import { zipEntries } from './xlsx.mjs';
import { GEM_REGIONS } from './gem-regions.mjs';
import { areaOf, nationalCountryNames } from './sources.mjs';

export { GEM_REGIONS };
/** Countries covered by an enabled national regulator source (scripts/sources.mjs) instead of GEM. */
const NATIONAL_SOURCE_COUNTRIES = new Set(nationalCountryNames());

const URLS = {
  gogetAreas: 'https://raw.githubusercontent.com/GlobalEnergyMonitor/goit-ggit-interim-maps/main/trackers/ggit-goget/goget_areas_latest.geojson',
  gogetPoints: 'https://raw.githubusercontent.com/GlobalEnergyMonitor/goit-ggit-interim-maps/main/trackers/ggit-goget/goget_map_latest.geojson',
  goit: 'https://raw.githubusercontent.com/GlobalEnergyMonitor/goit-ggit-data-ops/map-data/goit_map_latest.geojson',
  ggit: 'https://raw.githubusercontent.com/GlobalEnergyMonitor/goit-ggit-data-ops/map-data/ggit_map_latest.geojson',
  oogps: 'https://zenodo.org/api/records/18350974/files/OOGPs_v1.0.0.zip/content',
};
const CACHE = path.resolve('.cache/gem');
const log = makeLog('gem');
const THIS_YEAR = new Date().getUTCFullYear();
const BBL_PER_SM3 = 6.2898;

/** Download once into .cache/gem (the GEM feeds are 25–70 MB each). */
async function download(name, url) {
  mkdirSync(CACHE, { recursive: true });
  const p = path.join(CACHE, name);
  if (!existsSync(p)) {
    log('downloading', name);
    // Zenodo rejects Node's default user agent; a curl-like UA is accepted
    const r = await fetch(url, { headers: { 'User-Agent': 'curl/8.4.0' } });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    writeFileSync(p, Buffer.from(await r.arrayBuffer()));
  }
  return p;
}
const jsonCache = new Map();
const loadJson = async (name, url) => {
  if (!jsonCache.has(name)) jsonCache.set(name, JSON.parse(readFileSync(await download(name, url), 'utf8')));
  return jsonCache.get(name);
};

/** Extracts the first zip entry whose name matches – enough for the OOGPs archive. */
function unzip(buf, match) {
  for (const [name, read] of zipEntries(buf)) if (match.test(name)) return read();
  throw new Error(`zip entry ${match} not found`);
}

// ---- helpers ---------------------------------------------------------------

export const splitCountries = (s) => String(s ?? '').split(/;\s*|,\s*/).map((c) => c.trim()).filter(Boolean);
const ALL_GEM_COUNTRIES = new Set(Object.values(GEM_REGIONS).flatMap((r) => Object.keys(r.countries)));

/** "Saudi Arabian Oil Co [100.0%]; TotalEnergies SE [30.0%]" → [{company, share}] */
export function parseOwners(s) {
  const out = [];
  for (const part of String(s ?? '').split(/;\s*/)) {
    const m = part.match(/^(.*?)\s*\[([\d.]+)%\]\s*$/);
    const company = (m ? m[1] : part).trim().replace(/^small shareholder\(s\)$/i, 'Other shareholders');
    if (!company) continue;
    out.push({ company, share: m ? round(Number(m[2]), 3) : null });
  }
  // shares are sometimes all 0 – then show owners without a share rather than nothing
  const withShare = out.filter((o) => o.share > 0);
  return withShare.length ? withShare : out.map((o) => ({ ...o, share: out.length === 1 ? 100 : null }));
}

/** "Saudi Arabian Oil Co" vs "Saudi Arabian Oil" / "ADNOC Offshore" vs "Abu Dhabi National Oil Company PJSC" */
const companyTokens = (s) =>
  String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !/^(co|ltd|plc|company|corp|corporation|sa|se|pjsc|saog|saoc|inc|llc|nv|bv|holdings?|group|limited|the)$/.test(w));
/** Use the owner's (parent) name as operator when GEM's operator string clearly refers to the same company. */
function matchOperator(operator, owners) {
  if (!operator) return owners[0]?.company ?? null;
  const t = companyTokens(operator);
  for (const o of owners) {
    const ot = companyTokens(o.company);
    const k = Math.min(2, t.length, ot.length);
    if (k && t.slice(0, k).join(' ') === ot.slice(0, k).join(' ')) return o.company;
  }
  return operator;
}

function simplifyPath(line, tolerance = 0.004) {
  if (line.length <= 2) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = 1;
  keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop();
    const [ax, ay] = line[start], [bx, by] = line[end];
    const dx = bx - ax, dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    let best = tolerance, bestIndex = -1;
    for (let i = start + 1; i < end; i++) {
      const [x, y] = line[i];
      const t = lengthSq ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSq)) : 0;
      const distance = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
      if (distance > best) { best = distance; bestIndex = i; }
    }
    if (bestIndex >= 0) {
      keep[bestIndex] = 1;
      stack.push([start, bestIndex], [bestIndex, end]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

function simplifyPipelineGeometry(geometry) {
  if (geometry.type === 'LineString') return { ...geometry, coordinates: simplifyPath(geometry.coordinates) };
  if (geometry.type === 'MultiLineString') return { ...geometry, coordinates: geometry.coordinates.map((line) => simplifyPath(line)) };
  return geometry;
}

/** ~50 m tolerance: invisible at the zoom levels where GEM outlines are shown, but 2–3× smaller files. */
function simplifyFieldGeometry(geometry, tolerance = 0.0005) {
  const ring = (r) => {
    const s = simplifyPath(r, tolerance);
    return s.length >= 4 ? s : r;
  };
  if (geometry.type === 'Polygon') return { ...geometry, coordinates: geometry.coordinates.map(ring) };
  if (geometry.type === 'MultiPolygon') return { ...geometry, coordinates: geometry.coordinates.map((poly) => poly.map(ring)) };
  return geometry;
}

const DIRECTIONAL = /^(north|south|east|west|greater|upper|lower|central|new|big|little)$/i;
/** "Ahvaz-Asmari Oil Field (Khuzestan, Iran)" → "Ahvaz-Asmari"; keeps "North Field" */
export function fieldName(raw) {
  let n = String(raw ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  const stripped = n.replace(/\s+(oil|gas|condensate|oil and gas|gas and condensate|oil & gas)?\s*(field|project|development|complex|unit|cluster)s?$/i, '').trim();
  if (stripped.length >= 3 && !DIRECTIONAL.test(stripped) && stripped !== n) n = stripped;
  return n;
}

const hcOf = (fuel = '', oil = 0, gas = 0) => {
  const f = fuel.toLowerCase();
  if (/oil/.test(f) && /gas/.test(f)) return 'OIL/GAS';
  if (/condensate/.test(f)) return 'GAS/CONDENSATE';
  if (/oil/.test(f)) return 'OIL';
  if (/gas/.test(f)) return 'GAS';
  return oil > 0 && gas > 0 ? 'OIL/GAS' : oil > 0 ? 'OIL' : gas > 0 ? 'GAS' : null;
};
const PIPE_MEDIUM = (fuel = '') => (/gas/i.test(fuel) ? 'Gas' : /ngl|condensate/i.test(fuel) ? 'Condensate' : /oil|crude|petroleum/i.test(fuel) ? 'Oil' : fuel || null);
const PIPE_PHASE = (s = '') => {
  const t = s.toLowerCase();
  if (/operat/.test(t)) return 'IN SERVICE';
  if (/construct/.test(t)) return 'UNDER CONSTRUCTION';
  if (/propos|announc|pre-construct|permit/.test(t)) return 'FUTURE';
  if (/idle|mothball|shelved/.test(t)) return 'NOT IN USE';
  if (/retired|cancel|abandon|decommission/.test(t)) return 'DECOMMISSIONED';
  return s.toUpperCase() || null;
};

// ---------------------------------------------------------------------------

/**
 * Country tests for a region. `exclude` = countries owned by a national source: a unit shared with
 * one of them (e.g. a cross-border field) belongs to that snapshot.
 */
function matchers(REGION, exclude = NATIONAL_SOURCE_COUNTRIES) {
  const countryNames = Object.keys(REGION.countries);
  const inRegion = (...vals) => vals.some((v) => splitCountries(v).some((c) => countryNames.includes(c)));
  const acceptedInRegion = (...vals) => inRegion(...vals) && !vals.some((v) => splitCountries(v).some((c) => exclude.has(c)));
  const regionCountry = (...vals) => vals.flatMap(splitCountries).find((c) => countryNames.includes(c)) ?? null;
  return { countryNames, acceptedInRegion, regionCountry };
}

async function buildRegion(regionId) {
  const REGION = { id: regionId, ...GEM_REGIONS[regionId] };
  const OUT = dataDir(REGION.id);
  const write = writer(OUT);
  const { countryNames, acceptedInRegion, regionCountry } = matchers(REGION);
  const fieldGeometry = (g) => (REGION.simplify ? simplifyFieldGeometry(g) : g);
  log(`=== ${REGION.id}: ${REGION.name} (${countryNames.length} countries)`);

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  // ---- Fields (GOGET) ------------------------------------------------------
  const [areas, points] = await Promise.all([loadJson('goget_areas_latest.geojson', URLS.gogetAreas), loadJson('goget_map_latest.geojson', URLS.gogetPoints)]);
  const allUnits = [...areas.features, ...points.features].filter((f) => f.geometry);
  // units in a national area source (e.g. BOEM's federal offshore Gulf) belong to that snapshot
  const carvedOut = (f) => {
    // only federal waters – fields in state waters stay with GEM
    if (!/federal offshore/i.test(f.properties['StartState/Province'] ?? '')) return false;
    const [lon, lat] = labelPoint(f.geometry);
    return splitCountries(f.properties.CountriesOrAreas).some((c) => { const a = areaOf(c, lon, lat, true); return a && a.id !== REGION.id; });
  };
  const units = allUnits.filter((f) => f.geometry && acceptedInRegion(f.properties.CountriesOrAreas) && !carvedOut(f));
  if (allUnits.some((f) => f.geometry && acceptedInRegion(f.properties.CountriesOrAreas) && carvedOut(f))) log(`left ${allUnits.filter((f) => f.geometry && acceptedInRegion(f.properties.CountriesOrAreas) && carvedOut(f)).length} offshore units to a national area source`);
  // the areas feed and the points feed are disjoint (points only for units without an outline), but be safe
  const seenProject = new Set();
  const seenId = new Map();
  const fieldFeatures = [];
  const fieldInfo = [];
  const prodById = new Map();
  let refYears = new Set();

  for (const f of units) {
    const p = f.properties;
    if (p.ProjectID && seenProject.has(p.ProjectID)) continue;
    seenProject.add(p.ProjectID);

    const name = fieldName(p.PipelineName);
    let id = slug(name) || slug(p.ProjectID);
    const n = (seenId.get(id) ?? 0) + 1;
    seenId.set(id, n);
    if (n > 1) id += `-${slug(p.ProjectID ?? String(n))}`;

    const oilYear = Number(p.ProdOilYear) || null, gasYear = Number(p.ProdGasYear) || null;
    const oilOk = p.ProdOil > 0 && oilYear && oilYear <= THIS_YEAR;
    const gasOk = p.ProdGas > 0 && gasYear && gasYear <= THIS_YEAR;
    const oilY = oilOk ? p.ProdOil / BBL_PER_SM3 : 0; // million bbl/y → MSm³/y
    const gasY = gasOk ? p.ProdGas / 1000 : 0; // million m³/y → GSm³/y
    const refYear = Math.max(oilOk ? oilYear : 0, gasOk ? gasYear : 0) || null;
    const monthly = [];
    if (refYear) {
      refYears.add(refYear);
      for (let m = 1; m <= 12; m++) monthly.push({ y: refYear, m, oil: oilY / 12, gas: gasY / 12, ngl: null, cond: null, oe: (oilY + gasY) / 12, water: null });
    }
    prodById.set(id, monthly);

    const owners = parseOwners(p.Parent || p.Owner);
    const operator = matchOperator((p.Operator || '').trim(), owners);
    const status = refYear ? 'Producing' : /operat/i.test(p.Status) ? 'Producing' : /mothball|idle/i.test(p.Status) ? 'Production suspended' : /decommission|abandon|retired/i.test(p.Status) ? 'Shut down' : 'Unknown';
    const hc = hcOf(p.FuelType, oilY, gasY);
    const country = regionCountry(p.CountriesOrAreas);
    const props = {
      id: `${REGION.id}-field-${id}`,
      npdid: id,
      kind: 'field',
      country: REGION.countries[country] ?? REGION.id.toUpperCase(),
      countryName: splitCountries(p.CountriesOrAreas).join(', '),
      name,
      fullName: p.PipelineName,
      status,
      rawStatus: p.Status && p.Status !== 'not found' ? p.Status : null,
      hc,
      area: p['StartState/Province'] || null,
      areaKm2: areaKm2(f.geometry),
      basin: p.Basin || null,
      operator,
      productionType: p.ProductionType || null,
      discoveryYear: Number(p.DiscoveryYear) || null,
      startYear: Number(p.StartYear1) || null,
      locationAccuracy: p.LocationAccuracy || null,
      oe12: round(oilY + gasY, 4),
      oil12: round(oilY, 4),
      gas12: round(gasY, 4),
      prodYear: refYear,
      remainingOe: null,
      recoverableOe: null,
      url: p.Wiki || null,
    };
    fieldFeatures.push(feature(fieldGeometry(f.geometry), props));
    fieldInfo.push({ ...props, licensees: owners.map((o) => ({ company: o.company, share: o.share ?? 0 })), monthly });

    await write(`fields/${id}.json`, {
      npdid: id,
      name,
      note: refYear
        ? `Production is Global Energy Monitor's latest annual estimate (oil ${oilOk ? oilYear : '–'}, gas ${gasOk ? gasYear : '–'}) shown as a flat monthly profile – not reported monthly data.`
        : 'No production estimate available from Global Energy Monitor for this unit.',
      description: [],
      images: [],
      reserves: null,
      licensees: owners.map((o) => ({ company: o.company, share: o.share ?? 0, sdfi: null })),
      operators: operator ? [{ company: operator, from: null, to: null }] : [],
      statusHistory: p.Status && p.Status !== 'not found' ? [{ status: p.Status, from: null, to: null }] : [],
      investmentExpected: null,
      production: compactProduction(monthly),
    });
  }
  log(`fields: ${fieldFeatures.length} (${fieldFeatures.filter((f) => f.properties.oe12 > 0).length} with production, reference years ${[...refYears].sort().join('/')})`);
  await write('fields.geojson', fc(fieldFeatures));
  await write('discoveries.geojson', fc([]));
  await write('fieldpoints.geojson', fieldPoints(fieldFeatures));

  const pplFeatures = await gemPipelines(REGION);
  await write('pipelines.geojson', fc(pplFeatures));
  const fclFeatures = await gemPlatforms(REGION, fieldFeatures);
  await write('facilities.geojson', fc(fclFeatures));
  await finishRegion(REGION, write, { fieldFeatures, fieldInfo, refYears, pplFeatures, fclFeatures });
}

/**
 * GEM oil (GOIT) and gas (GGIT) pipelines touching a region. Exported for national sources that
 * have no pipeline data of their own (fetch-anp.mjs) – they pass `exclude` without their own country.
 */
export async function gemPipelines(REGION, { exclude = NATIONAL_SOURCE_COUNTRIES } = {}) {
  const { acceptedInRegion, regionCountry } = matchers(REGION, exclude);
  const pplFeatures = [];
  const seenPipe = new Map();
  for (const [name, url] of [['goit_map_latest.geojson', URLS.goit], ['ggit_map_latest.geojson', URLS.ggit]]) {
    const j = await loadJson(name, url);
    const vocab = { Fuel: new Set(), Status: new Set() };
    for (const f of j.features) {
      const p = f.properties;
      if (!f.geometry || !acceptedInRegion(p.CountriesOrAreas, p.StartCountryOrArea, p.EndCountryOrArea)) continue;
      vocab.Fuel.add(p.Fuel);
      vocab.Status.add(p.Status);
      let id = slug(`${p.PipelineName ?? ''} ${p.SegmentName ?? ''}`) || slug(p.ProjectID ?? '');
      const n = (seenPipe.get(id) ?? 0) + 1;
      seenPipe.set(id, n);
      if (n > 1) id += `-${n}`;
      const dim = p.Diameter ? (/mm/i.test(p.DiameterUnits ?? '') ? round(Number(p.Diameter) / 25.4, 0) : round(Number(p.Diameter), 0)) : null;
      const owners = parseOwners(p.Owner);
      const geometry = REGION.simplify ? simplifyPipelineGeometry(f.geometry) : f.geometry;
      pplFeatures.push(
        feature(geometry, {
          id: `${REGION.id}-pipeline-${id}`,
          kind: 'pipeline',
          country: REGION.countries[regionCountry(p.CountriesOrAreas, p.StartCountryOrArea, p.EndCountryOrArea)] ?? REGION.id.toUpperCase(),
          name: [p.PipelineName, p.SegmentName].filter(Boolean).join(' – '),
          label: dim && dim >= 24 ? p.PipelineName : null,
          medium: PIPE_MEDIUM(p.Fuel),
          phase: PIPE_PHASE(p.Status),
          rawStatus: p.Status || null,
          from: p.StartLocation || null,
          to: p.EndLocation || null,
          dimension: dim || null,
          lengthKm: Number(p.LengthKnownKm || p.LengthMergedKm || p.LengthEstimateKm) || null,
          capacity: p.Capacity ? `${p.Capacity} ${p.CapacityUnits ?? ''}`.trim() : null,
          operator: owners[0]?.company ?? null,
          owner: owners.length > 1 ? owners.map((o) => (o.share ? `${o.company} ${o.share} %` : o.company)).join(', ') : null,
          startYear: Number(p.StartYear1) || null,
          url: p.Wiki || null,
        }),
      );
    }
    log(`${name}: Fuel=${[...vocab.Fuel]} Status=${[...vocab.Status]}`);
  }
  log(`pipelines: ${pplFeatures.length}`);
  return pplFeatures;
}

/** OOGPs satellite-detected offshore platforms in a region, linked to the nearest field. */
export async function gemPlatforms(REGION, fieldFeatures) {
  const countryNames = Object.keys(REGION.countries);
  const zip = readFileSync(await download('OOGPs_v1.0.0.zip', URLS.oogps));
  const gpkgPath = path.join(CACHE, 'OOGPs_2023.gpkg');
  if (!existsSync(gpkgPath)) writeFileSync(gpkgPath, unzip(zip, /2023.*\.gpkg$/));
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(gpkgPath, { readOnly: true });
  const platforms = db.prepare('SELECT fid, Latitude, Longitude, Country, EEZ, Installation_date, Removal_date, Flaring_status FROM platforms').all()
    .filter((r) => countryNames.includes(r.Country))
    // offshore platforms in a national area source (BOEM Gulf) come from that source, with names
    .filter((r) => { const a = areaOf(r.Country, r.Longitude, r.Latitude, true); return !a || a.id === REGION.id; });
  db.close();
  const fieldCentres = fieldFeatures.map((f) => ({ f, c: labelPoint(f.geometry) }));
  const hostField = (pt) => {
    const inside = fieldFeatures.find((f) => f.geometry.type !== 'Point' && pointInGeometry(pt, f.geometry));
    if (inside) return inside;
    let best = null, bestD = 15;
    for (const { f, c } of fieldCentres) {
      const d = distKm(pt, c);
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  };
  const fclFeatures = platforms.map((r) => {
    const pt = [r.Longitude, r.Latitude];
    const host = hostField(pt);
    const cc = REGION.countries[r.Country];
    return feature({ type: 'Point', coordinates: pt }, {
      id: `${REGION.id}-facility-oogp-${r.fid}`,
      kind: 'facility',
      country: cc,
      name: `Platform ${cc}-${r.fid}`,
      type: 'OFFSHORE PLATFORM (SATELLITE-DETECTED)',
      category: 'fixed',
      phase: r.Removal_date ? 'REMOVED' : 'IN SERVICE',
      active: !r.Removal_date,
      surface: true,
      processing: false,
      belongsTo: host?.properties.name ?? null,
      belongsToKind: host ? 'FIELD' : null,
      belongsToNpdid: host?.properties.npdid ?? null,
      operator: host?.properties.operator ?? null,
      startup: r.Installation_date ? String(r.Installation_date).slice(0, 10) : null,
      removed: r.Removal_date ? String(r.Removal_date).slice(0, 10) : null,
      flaring: r.Flaring_status ? 'Yes (VIIRS night-time detections)' : 'No',
      nation: r.Country,
      eez: r.EEZ,
      url: 'https://doi.org/10.5281/zenodo.18350974',
    });
  });
  log(`facilities: ${fclFeatures.length} platforms (${fclFeatures.filter((f) => f.properties.belongsTo).length} linked to a field)`);
  return fclFeatures;
}

async function finishRegion(REGION, write, { fieldFeatures, fieldInfo, refYears, pplFeatures, fclFeatures }) {

  // not available from these sources
  await write('wellbores.geojson', fc([]));
  await write('licences.geojson', fc([]));
  await write('quadrants.geojson', fc([]));

  // ---- Companies -----------------------------------------------------------
  const latestYear = Math.max(...refYears);
  await write(
    'companies.json',
    buildCompanies(fieldInfo, {
      cutoff: String(latestYear),
      note: 'Equity production = GEM annual production estimate × ownership share (parent companies as listed by Global Energy Monitor). Reference years differ between fields.',
    }),
  );

  // ---- Summary ---------------------------------------------------------------
  const top = fieldFeatures
    .map((f) => f.properties)
    .filter((p) => p.oe12 > 0)
    .sort((a, b) => b.oe12 - a.oe12)
    .slice(0, 15)
    .map((p) => ({ id: p.id, name: p.name, oe12: p.oe12, hc: p.hc }));
  const tot = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
  for (const p of fieldFeatures.map((f) => f.properties)) {
    tot.oil += p.oil12;
    tot.gas += p.gas12;
    tot.oe += p.oe12;
  }
  for (const k in tot) tot[k] = round(tot[k], 2);
  const perCountry = {};
  for (const p of fieldFeatures.map((f) => f.properties)) perCountry[p.country] = round((perCountry[p.country] ?? 0) + p.oe12, 3);
  await write('summary.json', {
    country: REGION.id.toUpperCase(),
    name: REGION.name,
    source: 'Global Energy Monitor (GOGET, GOIT, GGIT) · OOGPs platform dataset (Zenodo)',
    licence: 'CC BY 4.0',
    fetchedAt: new Date().toISOString(),
    productionCutoff: String(latestYear),
    note: `Field production is Global Energy Monitor's latest annual estimate per field (reference years ${Math.min(...refYears)}–${latestYear}), not reported monthly data, and covers only the ${fieldFeatures.filter((f) => f.properties.oe12 > 0).length} units GEM has estimates for. Platforms are satellite detections without names or operators.`,
    counts: {
      fields: fieldFeatures.length,
      producingFields: fieldFeatures.filter((f) => f.properties.status === 'Producing').length,
      facilities: fclFeatures.length,
      activeFacilities: fclFeatures.filter((f) => f.properties.active).length,
      pipelines: pplFeatures.length,
      discoveries: 0,
      wellbores: 0,
    },
    last12: tot,
    yearly: [{ y: latestYear, ...tot, partial: false, months: 12 }],
    topFields: top,
    perCountry,
  });

  log(`done → ${REGION.id}`);
}

/** Warn about GEM countries that no region claims – they would silently be missing from the map. */
let coverageChecked = false;
async function checkCoverage() {
  if (coverageChecked) return;
  coverageChecked = true;
  const [areas, points] = await Promise.all([loadJson('goget_areas_latest.geojson', URLS.gogetAreas), loadJson('goget_map_latest.geojson', URLS.gogetPoints)]);
  const names = new Set([...areas.features, ...points.features].flatMap((f) => splitCountries(f.properties.CountriesOrAreas)));
  const unassigned = [...names].filter((c) => !ALL_GEM_COUNTRIES.has(c) && !NATIONAL_SOURCE_COUNTRIES.has(c)).sort();
  if (unassigned.length) log(`WARNING – GEM countries not assigned to any region: ${unassigned.join(', ')}`);
}

/** All GOGET units (outlines + points), downloaded once into .cache/gem – for national sources that
 * borrow GEM's ownership data (fetch-ens.mjs). */
export async function gemUnits() {
  const [areas, points] = await Promise.all([loadJson('goget_areas_latest.geojson', URLS.gogetAreas), loadJson('goget_map_latest.geojson', URLS.gogetPoints)]);
  return [...areas.features, ...points.features];
}

/** Build one or more GEM regions (ids from GEM_REGIONS). */
export async function build(regionIds) {
  for (const id of regionIds) if (!GEM_REGIONS[id]) throw new Error(`unknown region ${id} – one of ${Object.keys(GEM_REGIONS)}, all`);
  await checkCoverage();
  for (const id of regionIds) await buildRegion(id);
}

if (isMain(import.meta.url)) {
  const arg = process.argv[2] ?? 'me';
  build(arg === 'all' ? Object.keys(GEM_REGIONS) : [arg]).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
