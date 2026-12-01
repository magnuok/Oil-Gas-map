#!/usr/bin/env node
/**
 * Builds the world-level data behind the "World energy" map layers:
 *
 *   public/data/countries.geojson – country outlines (Natural Earth 1:110m, public domain) with
 *                                   ISO 3166-1 alpha-3 codes, joined at runtime with countries.json
 *   public/data/trade.json        – inter-area oil (crude + products) and gas (pipeline + LNG) trade
 *                                   flows from the Energy Institute Statistical Review workbook
 *
 * The EI workbook is served behind a bot check that rejects Node's default user agent, so the
 * download uses a browser-like UA. Update EI_XLSX when a new edition is published
 * (https://www.energyinst.org/statistical-review/resources-and-data-downloads).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { dataDir, makeLog, round, runIfMain } from './lib.mjs';
import { readXlsx } from './xlsx.mjs';

const log = makeLog('trade');
const CACHE = path.resolve('.cache/ei');
const OUT = dataDir();
const EI_XLSX = 'https://www.energyinst.org/__data/assets/excel_doc/0008/1656215/EI-Stats-Review-ALL-data.xlsx';
/** Edition used when no workbook is in .cache/ei yet (the newest one there wins – see editionInCache). */
const EI_DEFAULT_EDITION = 2025;

/**
 * The Energy Institute blocks automated downloads from cloud servers and gates new editions behind a
 * form, so the workbook is normally provided by hand: put EI-Stats-Review-ALL-data-<edition>.xlsx in
 * .cache/ei (locally) or in the data bucket under inputs/ei/ (the refresh workflow pulls it).
 */
function editionInCache() {
  if (!existsSync(CACHE)) return null;
  const years = readdirSync(CACHE).map((f) => f.match(/^EI-Stats-Review-ALL-data-(\d{4})\.xlsx$/)?.[1]).filter(Boolean).map(Number);
  return years.length ? Math.max(...years) : null;
}
const EI_EDITION = editionInCache() ?? EI_DEFAULT_EDITION;
const NE_COUNTRIES = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';
/** EI conversion factors → million tonnes of oil equivalent, used only to scale flows against each other. */
const MTOE_PER_MT_OIL = 1;
const MTOE_PER_BCM_GAS = 0.86;

/** EI row/column labels → map nodes. Countries are placed at their Natural Earth label point. */
const COUNTRY_NODES = {
  Canada: 'CAN', Mexico: 'MEX', US: 'USA', Russia: 'RUS', 'Russian Federation': 'RUS', Iraq: 'IRQ', Kuwait: 'KWT', 'Saudi Arabia': 'SAU',
  UAE: 'ARE', 'United Arab Emirates': 'ARE', China: 'CHN', India: 'IND', Japan: 'JPN', Singapore: 'SGP', Bolivia: 'BOL', Norway: 'NOR',
  Azerbaijan: 'AZE', Kazakhstan: 'KAZ', Turkmenistan: 'TKM', Uzbekistan: 'UZB', Iran: 'IRN', Qatar: 'QAT', Algeria: 'DZA', Libya: 'LBY',
  Indonesia: 'IDN', Myanmar: 'MMR', Argentina: 'ARG', Brazil: 'BRA', Belarus: 'BLR', 'South Africa': 'ZAF', Australia: 'AUS', Malaysia: 'MYS',
  Thailand: 'THA', Peru: 'PER', 'Trinidad & Tobago': 'TTO', 'Trinidad and Tobago': 'TTO', Oman: 'OMN', Yemen: 'YEM', Angola: 'AGO', Egypt: 'EGY',
  Nigeria: 'NGA', Brunei: 'BRN', 'Papua New Guinea': 'PNG', Chile: 'CHL', Belgium: 'BEL', France: 'FRA', Italy: 'ITA', Spain: 'ESP', Turkey: 'TUR',
  Türkiye: 'TUR', 'United Kingdom': 'GBR', Pakistan: 'PAK', 'South Korea': 'KOR', Taiwan: 'TWN', Netherlands: 'NLD', Germany: 'DEU', Poland: 'POL',
  Greece: 'GRC', Portugal: 'PRT', Croatia: 'HRV', Lithuania: 'LTU', Finland: 'FIN', Sweden: 'SWE', Bangladesh: 'BGD', Vietnam: 'VNM',
  Philippines: 'PHL', 'Dominican Republic': 'DOM', Jamaica: 'JAM', 'Puerto Rico': 'PRI', Colombia: 'COL', Israel: 'ISR', Jordan: 'JOR',
  Mozambique: 'MOZ', Cameroon: 'CMR', 'Equatorial Guinea': 'GNQ', Venezuela: 'VEN', Ecuador: 'ECU', Ukraine: 'UKR', Bahrain: 'BHR',
  'Hong Kong': 'HKG', Mauritania: 'MRT', Senegal: 'SEN',
};
const NODE_NAMES = { US: 'United States', 'Russian Federation': 'Russia', UAE: 'United Arab Emirates', Türkiye: 'Turkey' };
/** Small states missing from the 1:110m outlines. */
const FALLBACK_POINTS = { SGP: [103.82, 1.35], BHR: [50.55, 26.05], HKG: [114.17, 22.3], TTO: [-61.2, 10.5], BRN: [114.7, 4.5], QAT: [51.2, 25.3], MLT: [14.4, 35.9] };
/** EI's regional aggregates, placed by hand. */
const REGION_NODES = {
  'S. & Cent. America': { id: 'sca', name: 'South & Central America', lon: -60, lat: -15 },
  'Other S. & Cent. America': { id: 'sca-other', name: 'Other S. & Cent. America', lon: -68, lat: 8 },
  'Other Americas': { id: 'am-other', name: 'Other Americas', lon: -70, lat: 12 },
  Europe: { id: 'eu', name: 'Europe', lon: 10, lat: 50 },
  'Other Europe': { id: 'eu-other', name: 'Other Europe', lon: 16, lat: 47 },
  EU: { id: 'eu-eu', name: 'European Union', lon: 10, lat: 50 },
  'Non-EU': { id: 'eu-noneu', name: 'Non-EU Europe', lon: 30, lat: 46 },
  'Non-EU Europe': { id: 'eu-noneu', name: 'Non-EU Europe', lon: 30, lat: 46 },
  'Other EU': { id: 'eu-other-eu', name: 'Other EU', lon: 14, lat: 52 },
  'Rest of Europe': { id: 'eu-rest', name: 'Rest of Europe', lon: 22, lat: 45 },
  CIS: { id: 'cis', name: 'CIS', lon: 60, lat: 55 },
  'Other CIS': { id: 'cis-other', name: 'Other CIS', lon: 66, lat: 44 },
  'Middle East': { id: 'me', name: 'Middle East', lon: 48, lat: 27 },
  'Other Middle East': { id: 'me-other', name: 'Other Middle East', lon: 53, lat: 21 },
  'Other Middle East & Africa': { id: 'meaf-other', name: 'Other Middle East & Africa', lon: 40, lat: 14 },
  Africa: { id: 'af', name: 'Africa', lon: 20, lat: 5 },
  'North Africa': { id: 'af-n', name: 'North Africa', lon: 10, lat: 28 },
  'West Africa': { id: 'af-w', name: 'West Africa', lon: 3, lat: 6 },
  'East & S. Africa': { id: 'af-es', name: 'East & Southern Africa', lon: 35, lat: -12 },
  'Other Africa': { id: 'af-other', name: 'Other Africa', lon: 25, lat: -2 },
  Australasia: { id: 'aus', name: 'Australasia', lon: 134, lat: -25 },
  'Asia Pacific': { id: 'ap', name: 'Asia Pacific', lon: 115, lat: 25 },
  'Other Asia Pacific': { id: 'ap-other', name: 'Other Asia Pacific', lon: 108, lat: 14 },
};
/** Sub-total rows/columns in the gas matrices (the oil matrix has no sub-totals besides "Total"). */
const GAS_AGGREGATES = new Set(['North America', 'S. & Cent. America', 'Europe', 'CIS', 'Middle East', 'Middle East & Africa', 'Africa', 'Asia Pacific']);

async function download(name, url) {
  mkdirSync(CACHE, { recursive: true });
  const p = path.join(CACHE, name);
  if (!existsSync(p)) {
    log('downloading', name);
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', Accept: '*/*' } });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 100_000 || buf.subarray(0, 15).toString().includes('<!DOCTYPE')) throw new Error(`${url}: got an HTML page instead of the file (bot check?) – download it manually to ${p}`);
    writeFileSync(p, buf);
  }
  return readFileSync(p);
}

const clean = (s) => String(s ?? '').replace(/[*†]/g, '').replace(/\s+/g, ' ').trim();
const cellNumber = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const roundCoords = (c) => (typeof c[0] === 'number' ? [round(c[0], 2), round(c[1], 2)] : c.map(roundCoords));

// ---- Natural Earth outlines -------------------------------------------------

async function buildCountries() {
  const ne = JSON.parse((await download('ne_110m_admin_0_countries.geojson', NE_COUNTRIES)).toString('utf8'));
  const features = [];
  const points = new Map(Object.entries(FALLBACK_POINTS));
  for (const f of ne.features) {
    const p = f.properties;
    const code = p.ISO_A3 !== '-99' ? p.ISO_A3 : p.ISO_A3_EH;
    if (!/^[A-Z]{3}$/.test(code) || code === 'ATA') continue;
    points.set(code, [round(p.LABEL_X, 2), round(p.LABEL_Y, 2)]);
    features.push({
      type: 'Feature',
      geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
      properties: { code, name: p.NAME, lx: round(p.LABEL_X, 2), ly: round(p.LABEL_Y, 2) },
    });
  }
  features.sort((a, b) => a.properties.code.localeCompare(b.properties.code));
  writeFileSync(path.join(OUT, 'countries.geojson'), JSON.stringify({ type: 'FeatureCollection', features }));
  log(`countries.geojson: ${features.length} outlines`);
  return { points };
}

// ---- Energy Institute trade matrices ---------------------------------------

/** Reads a from/to matrix. `labelsFrom` tells whether the row labels are exporters (oil) or importers (gas). */
function readMatrix(rows, headerIndex, { rowsAreExporters, skip, prefixRow }) {
  const header = rows[headerIndex];
  const columns = [];
  for (let c = 1; c < header.length; c++) {
    const prefix = prefixRow ? clean(rows[headerIndex - 1][c]) : '';
    const label = clean(`${/^(From|Billion cubic metres|Contents)?$/.test(prefix) ? '' : prefix} ${header[c] ?? ''}`);
    if (!label || /^Total/i.test(label)) continue;
    if (!skip.has(label)) columns.push({ c, label });
  }
  const cells = [];
  for (let r = headerIndex + 1; r < rows.length; r++) {
    const label = clean(rows[r][0]);
    if (!label || label === 'From') continue;
    if (/^Total/i.test(label)) break;
    if (skip.has(label)) continue;
    for (const { c, label: other } of columns) {
      const value = cellNumber(rows[r][c]);
      if (value < 0.05) continue;
      cells.push(rowsAreExporters ? { from: label, to: other, value } : { from: other, to: label, value });
    }
  }
  return cells;
}

function readOil(sheets) {
  const name = [...sheets.keys()].find((n) => /^Oil - Inter-area movements/i.test(n));
  if (!name) throw new Error('Oil inter-area movements sheet not found');
  const rows = sheets.get(name);
  const year = Number(String(rows[0][0]).match(/(\d{4})/)?.[1]);
  const crudeHeader = rows.findIndex((r) => /^Crude/i.test(clean(r[0])));
  const productHeader = rows.findIndex((r) => /^Product/i.test(clean(r[0])));
  if (crudeHeader < 0 || productHeader < 0) throw new Error(`${name}: crude/product blocks not found`);
  // the product block reuses the crude block's column labels
  const productRows = rows.map((r, i) => (i === productHeader ? rows[crudeHeader] : r));
  const opts = { rowsAreExporters: true, skip: new Set() };
  return {
    year,
    unit: 'Million tonnes',
    crude: readMatrix(rows, crudeHeader, opts),
    product: readMatrix(productRows, productHeader, opts),
  };
}

function readGas(sheets, kind) {
  const re = new RegExp(`^Gas trade (\\d{4}) - ${kind}`, 'i');
  const name = [...sheets.keys()].find((n) => re.test(n));
  if (!name) throw new Error(`Gas ${kind} trade sheet not found`);
  const rows = sheets.get(name);
  const year = Number(name.match(re)[1]);
  const headerIndex = rows.findIndex((r) => clean(r[0]) === 'To');
  if (headerIndex < 0) throw new Error(`${name}: header row not found`);
  return { year, unit: 'Billion cubic metres', flows: readMatrix(rows, headerIndex, { rowsAreExporters: false, skip: GAS_AGGREGATES, prefixRow: true }) };
}

async function buildTrade(countries) {
  log(`Energy Institute Statistical Review ${EI_EDITION}${editionInCache() ? ' (workbook from .cache/ei)' : ''}`);
  const sheets = readXlsx(await download(`EI-Stats-Review-ALL-data-${EI_EDITION}.xlsx`, EI_XLSX), { sheets: (n) => /^(Oil - Inter-area movements|Gas trade \d{4})/i.test(n) });
  const oil = readOil(sheets);
  const pipeline = readGas(sheets, 'pipeline');
  const lng = readGas(sheets, 'LNG');

  const nodes = new Map();
  const missing = new Set();
  const nodeId = (label) => {
    const region = REGION_NODES[label];
    if (region) {
      nodes.set(region.id, { id: region.id, name: region.name, lon: region.lon, lat: region.lat, aggregate: true });
      return region.id;
    }
    const code = COUNTRY_NODES[label];
    const point = code && countries.points.get(code);
    if (!point) {
      missing.add(label);
      return null;
    }
    nodes.set(code, { id: code, name: NODE_NAMES[label] ?? label, lon: point[0], lat: point[1], code });
    return code;
  };
  const flows = [];
  const add = (cells, fuel, year, unit, mtoe) => {
    for (const { from, to, value } of cells) {
      const a = nodeId(from), b = nodeId(to);
      if (!a || !b || a === b) continue;
      flows.push({ from: a, to: b, fuel, year, value: round(value, 2), unit, mtoe: round(value * mtoe, 2) });
    }
  };
  add(oil.crude, 'crude', oil.year, 'Mt', MTOE_PER_MT_OIL);
  add(oil.product, 'products', oil.year, 'Mt', MTOE_PER_MT_OIL);
  add(pipeline.flows, 'pipeline', pipeline.year, 'bcm', MTOE_PER_BCM_GAS);
  add(lng.flows, 'lng', lng.year, 'bcm', MTOE_PER_BCM_GAS);
  if (missing.size) log(`WARNING – labels without a node (add to COUNTRY_NODES/REGION_NODES): ${[...missing].join(' | ')}`);
  flows.sort((a, b) => b.mtoe - a.mtoe);

  const snapshot = {
    source: `Energy Institute Statistical Review of World Energy ${EI_EDITION} – oil inter-area movements and natural gas trade movements (pipeline, LNG)`,
    sourceUrl: 'https://www.energyinst.org/statistical-review',
    licence: 'Energy Institute Statistical Review of World Energy © Energy Institute; data reproduced with attribution',
    fetchedAt: new Date().toISOString(),
    years: { oil: oil.year, gas: pipeline.year },
    units: { crude: 'Mt/year', products: 'Mt/year', pipeline: 'bcm/year', lng: 'bcm/year', mtoe: 'Mtoe/year (1 Mt oil ≈ 1 Mtoe, 1 bcm gas ≈ 0.86 Mtoe)' },
    note: 'Oil flows are inter-area movements (crude and refined products, million tonnes); gas flows are pipeline and LNG trade (billion cubic metres). Partners such as "Other Europe" are EI regional aggregates and are drawn at a representative point. Trade within an aggregate is not included.',
    nodes: [...nodes.values()].sort((a, b) => a.name.localeCompare(b.name)),
    flows,
  };
  writeFileSync(path.join(OUT, 'trade.json'), JSON.stringify(snapshot));
  const by = (fuel) => flows.filter((f) => f.fuel === fuel);
  log(`trade.json: ${nodes.size} nodes, ${flows.length} flows (crude ${by('crude').length}, products ${by('products').length}, pipeline ${by('pipeline').length}, LNG ${by('lng').length}); oil ${oil.year}, gas ${pipeline.year}`);
}

export async function build() {
  mkdirSync(OUT, { recursive: true });
  const countries = await buildCountries();
  await buildTrade(countries);
}

runIfMain(import.meta.url, build);
