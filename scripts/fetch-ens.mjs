#!/usr/bin/env node
/**
 * Denmark – Danish Energy Agency (Energistyrelsen, ens.dk), open data. Writes public/data/dk/.
 *
 * Sources (ens.dk → Oil and gas related data)
 *   - "Monthly and yearly production": workbook 1972–<last year> with ANNUAL oil (thousand m³), gas
 *     (million Nm³) and water production per field. The monthly reports of the current year are PDFs
 *     only, so production here ends with the last full year and is spread evenly over its months
 *     (labelled as such in the app).
 *   - "Shape files": field delineations (ED50 / UTM 31N), offshore installations (name, type, operator,
 *     start year, status, water depth), licences (operator).
 *   - Ownership: the DEA publishes operators only – licensee shares are taken from Global Energy Monitor
 *     where GEM has the field, otherwise the operator is shown with 100 %.
 *   - Pipelines: Global Energy Monitor (shared helper from fetch-gem.mjs).
 *
 * Usage: node scripts/fetch-ens.mjs   (normally via scripts/build.mjs dk)
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  areaKm2, buildCompanies, compactProduction, dataDir, fc, feature, fieldPoints, last12Of, makeLog, monthIndex, pointInGeometry, round, runIfMain, slug,
  titleCase, writer, yearlyTotals,
} from './lib.mjs';
import { readXlsx, zipEntries } from './xlsx.mjs';
import { readShapefile, toWgs84, utmToWgs84 } from './shapefile.mjs';
import { dissolve } from './fetch-boem.mjs';
import { fieldName as gemFieldName, gemPipelines, gemUnits, parseOwners, splitCountries } from './fetch-gem.mjs';
import { nationalCountryNames } from './sources.mjs';

const log = makeLog('ens');
const BASE = 'https://ens.dk';
const PAGES = {
  production: `${BASE}/en/energy-sources/monthly-and-yearly-production`,
  shapes: `${BASE}/en/energy-sources/oil-and-gas-related-data/shape-files-oil-and-gas-maps`,
};
const CACHE = path.resolve('.cache/ens');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; crude-atlas data build)' };
const REGION = { id: 'dk', name: 'Denmark', countries: { Denmark: 'DK' } };
const ED50_UTM31 = utmToWgs84({ zone: 31, datum: 'ED50' });

// ---- downloads ------------------------------------------------------------------------------

async function fetchText(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
}
/** "/media/7167/download" links with their link text, from an ens.dk page. */
async function mediaLinks(url) {
  const html = await fetchText(url);
  return [...html.matchAll(/<a[^>]+href="\s*(\/media\/\d+\/download)\s*"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: m[1],
    text: m[2].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim(),
  }));
}
async function download(href, name) {
  await mkdir(CACHE, { recursive: true });
  const p = path.join(CACHE, name);
  const r = await fetch(`${BASE}${href}`, { headers: UA });
  if (!r.ok) throw new Error(`${BASE}${href}: HTTP ${r.status}`);
  await writeFile(p, Buffer.from(await r.arrayBuffer()));
  return p;
}
/** Download a zipped shapefile and return the path of its .shp. */
async function shapefile(links, re, name) {
  const link = links.find((l) => re.test(l.text));
  if (!link) throw new Error(`no link matching ${re} on ${PAGES.shapes}`);
  const zip = await download(link.href, `${name}.zip`);
  const dir = path.join(CACHE, name);
  await rm(dir, { recursive: true, force: true });
  for (const [entry, read] of zipEntries(await readFile(zip))) {
    if (entry.endsWith('/')) continue;
    await mkdir(path.join(dir, path.dirname(entry)), { recursive: true });
    await writeFile(path.join(dir, entry), read());
  }
  const find = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.isDirectory()) { const f = await find(path.join(d, e.name)); if (f) return f; }
      else if (/\.shp$/i.test(e.name)) return path.join(d, e.name);
    }
    return null;
  };
  return find(dir);
}

/** Production workbook names that differ from the field delineations */
const ALIASES = { 'SYD ARNE': 'SOUTH ARNE', 'TYRA SE': 'TYRA SOUTHEAST' };
/** "South Arne - western part", "Halfdan (Igor area)", "Hejre - 1/06 part" → the field they belong to */
const baseName = (s) => String(s ?? '').replace(/\s*-\s*.*part$/i, '').replace(/\s*\(.*area\)$/i, '').trim();
const key = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const COMPANY_ALIASES = [[/TOTAL/i, 'TotalEnergies'], [/^BP\b/i, 'BP'], [/NOVA ?SEA|ORLEN/i, 'Orlen'], [/PERSEUS/i, 'Persefone'], [/NORECO/i, 'BlueNord'], [/INEOS/i, 'INEOS'], [/NORDS(Ø|O|OE)FONDEN/i, 'Nordsøfonden'], [/BLUENORD|NOREco/i, 'BlueNord'], [/WINTERSHALL|HARBOUR/i, 'Harbour Energy'], [/CROWN/i, 'Crown Energy']];
const company = (s) => {
  const t = String(s ?? '').trim();
  for (const [re, n] of COMPANY_ALIASES) if (re.test(t)) return n;
  return t.replace(/\s+(A\/S|ApS|AS|Ltd\.?|Limited|GmbH)$/i, '').trim() || null;
};

// ---- build ----------------------------------------------------------------------------------

export async function build() {
  const OUT = dataDir(REGION.id);
  const write = writer(OUT);
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  // ---- production workbook -----------------------------------------------------------------------
  const prodLinks = await mediaLinks(PAGES.production);
  const book = prodLinks.find((l) => /^19\d\d\s*-\s*20\d\d$/.test(l.text));
  if (!book) throw new Error(`no "1972-20xx" workbook link on ${PAGES.production}`);
  const sheets = readXlsx(await readFile(await download(book.href, 'production.xlsx')));
  const rows = [...(sheets instanceof Map ? sheets.values() : Object.values(sheets))][0];
  const yearRow = rows.findIndex((r) => r.some((v) => v === 1972));
  const years = rows[yearRow].map((v) => (typeof v === 'number' ? v : null));
  /** rows of one table: from its title ("Oil, thousand cubic meters") to the next title / "Total" */
  const table = (title) => {
    const start = rows.findIndex((r) => typeof r[0] === 'string' && r[0].startsWith(title));
    const out = new Map();
    for (let i = start + 1; i < rows.length; i++) {
      const name = rows[i][0];
      if (typeof name !== 'string') continue;
      if (/^(Production|Export|Fuel|Flare|Injection)$/.test(name)) { if (out.size) break; continue; }
      if (/^Total|,|^\*/.test(name)) break;
      out.set(key(name.replace(/\*+$/, '')), { name: name.replace(/\*+$/, '').trim(), values: rows[i] });
    }
    return out;
  };
  const oil = table('Oil'), gas = table('Gas'), water = table('Water');
  const lastYear = Math.max(...years.filter((y, i) => y && [...oil.values()].some((r) => typeof r.values[i] === 'number')));
  log(`production workbook "${book.text}": ${oil.size} fields with oil, ${gas.size} with gas, last year ${lastYear}`);
  const annual = new Map(); // field key → Map<year, {oil, gas, water}> (MSm³ / GSm³)
  const add = (tbl, k, scale) => {
    for (const [fk, r] of tbl) {
      if (!annual.has(fk)) annual.set(fk, { name: r.name, years: new Map() });
      years.forEach((y, i) => {
        const v = r.values[i];
        if (!y || typeof v !== 'number') return;
        const e = annual.get(fk).years.get(y) ?? { oil: 0, gas: 0, water: 0 };
        e[k] += v * scale;
        annual.get(fk).years.set(y, e);
      });
    }
  };
  add(oil, 'oil', 1 / 1000); // thousand m³ → MSm³
  add(gas, 'gas', 1 / 1000); // million Nm³ → GSm³ (Nm³ ≈ 0.95 Sm³ – not corrected)
  add(water, 'water', 1 / 1000);

  // ---- shapefiles -------------------------------------------------------------------------------
  const shapeLinks = await mediaLinks(PAGES.shapes);
  const fieldShapes = readShapefile(await shapefile(shapeLinks, /field delin/i, 'fields'), { project: ED50_UTM31 });
  const installations = readShapefile(await shapefile(shapeLinks, /installation/i, 'installations'));
  const licenceShapes = readShapefile(await shapefile(shapeLinks, /licen/i, 'licences'), { project: ED50_UTM31 });
  log(`shapes: ${fieldShapes.length} fields, ${installations.length} installations, ${licenceShapes.length} licences`);

  // ownership from Global Energy Monitor (the DEA publishes operators only)
  const gemOwners = new Map();
  for (const u of await gemUnits()) {
    if (!splitCountries(u.properties.CountriesOrAreas).includes('Denmark')) continue;
    const owners = parseOwners(u.properties.Parent || u.properties.Owner).filter((o) => o.share > 0).map((o) => ({ ...o, company: company(o.company) }));
    if (owners.length) gemOwners.set(key(gemFieldName(u.properties.PipelineName)), owners);
  }
  const licenceOperator = new Map(licenceShapes.map((l) => [key(l.properties.POLYGON_NA), company(l.properties.Operator_1 || l.properties.OPERATOR)]));

  // ---- fields -------------------------------------------------------------------------------------
  const cutIdx = monthIndex(lastYear, 12);
  for (const [alias, real] of Object.entries(ALIASES)) if (annual.has(alias)) { annual.set(real, annual.get(alias)); annual.delete(alias); }
  // fields delineated in several parts become one field with a multi-part outline
  const groups = new Map();
  for (const f of fieldShapes) {
    if (!f.geometry) continue;
    const name = baseName(f.properties.Field);
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    groups.set(key(name), { name, polys: [...(groups.get(key(name))?.polys ?? []), ...polys] });
  }
  const fieldFeatures = [], fieldInfo = [], prodById = new Map();
  for (const [k, grp] of groups) {
    const name = grp.name;
    // parts share their edges: merge them into one outline (falls back to the parts if they do not close up)
    const merged = grp.polys.length > 1 ? dissolve(grp.polys) ?? grp.polys : grp.polys;
    const f = { geometry: merged.length === 1 ? { type: 'Polygon', coordinates: merged[0] } : { type: 'MultiPolygon', coordinates: merged } };
    const a = annual.get(k);
    // annual totals spread evenly over the months of the year (the DEA publishes no monthly series)
    const monthly = [];
    for (const [y, v] of [...(a?.years ?? new Map())].sort((x, z) => x[0] - z[0])) {
      if (y > lastYear || v.oil + v.gas === 0) continue;
      for (let m = 1; m <= 12; m++) monthly.push({ y, m, oil: v.oil / 12, gas: v.gas / 12, ngl: 0, cond: 0, oe: (v.oil + v.gas) / 12, water: v.water / 12 });
    }
    const l12 = last12Of(monthly, cutIdx);
    const cum = monthly.reduce((t, p) => ({ oil: t.oil + p.oil, gas: t.gas + p.gas }), { oil: 0, gas: 0 });
    const [o, g] = l12.oe > 0 ? [l12.oil, l12.gas] : [cum.oil, cum.gas];
    const hc = o + g === 0 ? null : g / (o + g) > 0.8 ? 'GAS' : o / (o + g) > 0.85 ? 'OIL' : 'OIL/GAS';
    const owners = gemOwners.get(k) ?? null;
    const operator = licenceOperator.get(k) ?? (owners ? owners[0].company : null);
    const first = monthly.find((p) => p.oe > 0);
    const id = slug(name.normalize('NFKD').replace(/[̀-ͯ]/g, ''));
    const props = {
      id: `dk-field-${id}`,
      npdid: id,
      kind: 'field',
      country: 'DK',
      name,
      status: l12.oe > 0 ? 'Producing' : monthly.length ? 'Shut down' : 'Unknown',
      hc,
      area: 'Danish North Sea',
      operator,
      startYear: first?.y ?? null,
      oe12: round(l12.oe, 4),
      oil12: round(l12.oil, 4),
      gas12: round(l12.gas, 4),
      remainingOe: null,
      recoverableOe: null,
      url: 'https://ens.dk/en/energy-sources/oil-and-gas-related-data',
      areaKm2: areaKm2(f.geometry),
    };
    fieldFeatures.push(feature(f.geometry, props));
    prodById.set(id, monthly);
    const licensees = owners ? owners.map((x) => ({ company: x.company, share: x.share })) : operator ? [{ company: operator, share: 100 }] : [];
    fieldInfo.push({ ...props, licensees, monthly });
    await write(`fields/${id}.json`, {
      npdid: id,
      name: props.name,
      note: `Annual production per field from the Danish Energy Agency (${book.text}), shown as an even monthly profile – the DEA publishes monthly figures only as PDF reports.${owners ? ' Ownership shares from Global Energy Monitor.' : ''}`,
      description: [],
      images: [],
      reserves: null,
      licensees: licensees.map((l) => ({ ...l, sdfi: null })),
      operators: operator ? [{ company: operator, from: null, to: null }] : [],
      statusHistory: [],
      investmentExpected: null,
      production: compactProduction(monthly),
    });
  }
  const unmatched = [...annual.keys()].filter((k) => !groups.has(k));
  if (unmatched.length) log(`production without an outline (left out): ${unmatched.join(', ')}`);
  log(`fields: ${fieldFeatures.length} (${fieldFeatures.filter((f) => f.properties.oe12 > 0).length} producing in ${lastYear})`);
  await write('fields.geojson', fc(fieldFeatures));
  await write('fieldpoints.geojson', fieldPoints(fieldFeatures));
  await write('discoveries.geojson', fc([]));

  // ---- installations ----------------------------------------------------------------------------------
  const fieldByPrefix = [...fieldFeatures].sort((a, b) => b.properties.name.length - a.properties.name.length);
  const fclFeatures = installations.map(({ properties: p }) => {
    const coords = toWgs84([Number(p.Longitude), Number(p.Latitude)], 'ED50').map((v) => round(v, 6));
    const name = String(p.Name ?? '').trim();
    const host = fieldByPrefix.find((f) => key(name).startsWith(key(f.properties.name))) ?? fieldFeatures.find((f) => pointInGeometry(coords, f.geometry));
    const cat = String(p.Category ?? '');
    const fn = `${p.Function ?? ''} ${p.Remarks ?? ''}`;
    const category = /subsea/i.test(cat) || /subsea/i.test(fn) ? 'subsea' : /FPSO|FSU|ship/i.test(cat) ? 'ship' : /float|semi|jack/i.test(cat) ? 'floater' : 'fixed';
    const status = String(p.Current_St ?? '');
    return feature({ type: 'Point', coordinates: coords }, {
      id: `dk-facility-${slug(String(p.ID ?? name))}`,
      kind: 'facility',
      country: 'DK',
      name,
      type: cat || 'Installation',
      category,
      phase: status.toUpperCase() || null,
      active: !/closed|removed|decommission|abandon/i.test(status),
      surface: category !== 'subsea',
      processing: /process|treatment|central/i.test(fn),
      functions: p.Function ?? null,
      belongsTo: host?.properties.name ?? null,
      belongsToKind: host ? 'FIELD' : null,
      belongsToNpdid: host?.properties.npdid ?? null,
      operator: company(p.Operator),
      startup: p.Production ? String(Math.round(p.Production)) : null,
      waterDepth: p.Water_dept ?? null,
      nation: 'Denmark',
    });
  });
  log(`installations: ${fclFeatures.length} (${fclFeatures.filter((f) => f.properties.belongsTo).length} linked to a field)`);
  await write('facilities.geojson', fc(fclFeatures));

  // ---- licences & pipelines ----------------------------------------------------------------------------
  await write('licences.geojson', fc(licenceShapes.filter((l) => l.geometry).map((l) => feature(l.geometry, {
    id: `dk-licence-${slug(`${l.properties.LICENCE}-${l.properties.POLYGON_NA}`)}`,
    kind: 'licence',
    country: 'DK',
    name: `${l.properties.LICENCE} – ${titleCase(String(l.properties.POLYGON_NA ?? '').toLowerCase())}`,
    licenceType: l.properties.SIG ?? null,
    operator: company(l.properties.Operator_1 || l.properties.OPERATOR),
    granted: l.properties.URL ? String(l.properties.URL).slice(0, 4) : null,
  }))));
  const pplFeatures = await gemPipelines(REGION, { exclude: new Set(nationalCountryNames('dk')) });
  await write('pipelines.geojson', fc(pplFeatures));
  await write('wellbores.geojson', fc([]));
  await write('quadrants.geojson', fc([]));

  // ---- companies & summary ------------------------------------------------------------------------------
  const cutoff = String(lastYear);
  await write('companies.json', buildCompanies(fieldInfo, {
    cutoff,
    note: 'Equity production = annual field production (Danish Energy Agency) × ownership share from Global Energy Monitor; fields GEM does not cover are shown with their operator at 100 %.',
  }));
  const t = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
  for (const p of fieldFeatures.map((f) => f.properties)) { t.oil += p.oil12; t.gas += p.gas12; t.oe += p.oe12; }
  for (const k in t) t[k] = round(t[k], 2);
  await write('summary.json', {
    country: 'DK',
    name: 'Denmark',
    source: 'Danish Energy Agency (Energistyrelsen) – production, field delineations, installations, licences · GEM ownership & pipelines',
    licence: 'Open data (Danish Energy Agency) · CC BY 4.0 (GEM)',
    fetchedAt: new Date().toISOString(),
    productionCutoff: cutoff,
    note: `Annual production per field (${book.text}), shown as an even monthly profile – the Danish Energy Agency publishes monthly figures only as PDF reports. Ownership shares from Global Energy Monitor where available.`,
    counts: {
      fields: fieldFeatures.length,
      producingFields: fieldFeatures.filter((f) => f.properties.status === 'Producing').length,
      facilities: fclFeatures.length,
      activeFacilities: fclFeatures.filter((f) => f.properties.active).length,
      pipelines: pplFeatures.length,
      discoveries: 0,
      wellbores: 0,
    },
    last12: t,
    yearly: yearlyTotals(prodById),
    topFields: fieldFeatures.map((f) => f.properties).filter((p) => p.oe12 > 0).sort((a, b) => b.oe12 - a.oe12).slice(0, 15)
      .map((p) => ({ id: p.id, name: p.name, oe12: p.oe12, hc: p.hc })),
    perCountry: { DK: t.oe },
  });
  log(`done → dk (${lastYear}: ${t.oe} MSm³ o.e.)`);
}

runIfMain(import.meta.url, build);
