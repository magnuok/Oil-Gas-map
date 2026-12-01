#!/usr/bin/env node
/**
 * Brazil – Agência Nacional do Petróleo, Gás Natural e Biocombustíveis (ANP), dados abertos.
 * Writes the normalised region snapshot to public/data/br/ (same files as fetch-sodir/fetch-nsta).
 *
 * Sources (all on www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos/…)
 *   - Produção de petróleo e gás natural por poço: monthly production per well since 1941, one CSV per
 *     period for offshore ("mar") and onshore ("terra") – ~130 files. Aggregated to fields here.
 *   - Informações sobre campos: field register (extracao-campo.csv), field outline vertices
 *     (extracao-vertices.csv) and concessionaires with shares (extracao-campo-concessionarios.csv).
 *   - Pipelines from Global Energy Monitor and satellite-detected platforms (OOGPs), reused from
 *     fetch-gem.mjs; OGIM adds named platforms, terminals and plants as a layer source.
 *
 * Units: oil/condensate m³ → MSm³; gas "Mm³" (thousand m³) → GSm³; o.e. = liquids + gas, as Sodir.
 * Downloads are cached in .cache/anp; files for the current and the previous year are fetched again
 * on every build because ANP keeps appending months to them.
 *
 * Usage: node scripts/fetch-anp.mjs   (normally via scripts/build.mjs br)
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  areaKm2, buildCompanies, compactProduction, dataDir, fc, feature, fieldPoints, labelPoint, last12Of, makeLog, monthIndex, parseCsv, round, runIfMain, slug,
  titleCase, writer, yearlyTotals,
} from './lib.mjs';
import { gemPipelines, gemPlatforms } from './fetch-gem.mjs';
import { nationalCountryNames } from './sources.mjs';

const log = makeLog('anp');
const BASE = 'https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos';
const FILES = `${BASE}/arquivos/arquivos-fase-de-desenvolvimento-e-producao`;
const URLS = {
  page: `${BASE}/fase-de-desenvolvimento-e-producao`,
  fields: `${FILES}/informacoes-sobre-campos/extracao-campo.csv`,
  vertices: `${FILES}/informacoes-sobre-campos/extracao-vertices.csv`,
  licensees: `${FILES}/informacoes-sobre-campos/extracao-campo-concessionarios.csv`,
};
const CACHE = path.resolve('.cache/anp');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; crude-atlas data build)' };
const THIS_YEAR = new Date().getUTCFullYear();
const REGION = { id: 'br', name: 'Brazil', countries: { Brazil: 'BR' }, simplify: true };

// ---- download -------------------------------------------------------------------------------

async function download(url, { fresh = false } = {}) {
  await mkdir(CACHE, { recursive: true });
  const name = url.replace(/^.*\/dados-abertos\/arquivos\//, '').replace(/[^\w.-]+/g, '__');
  const p = path.join(CACHE, name);
  if (fresh || !existsSync(p)) {
    for (let i = 1; ; i++) {
      try {
        const r = await fetch(url, { headers: UA });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        await writeFile(p, Buffer.from(await r.arrayBuffer()));
        break;
      } catch (e) {
        if (i >= 4) throw new Error(`${url}: ${e.message}`);
        await new Promise((res) => setTimeout(res, 2000 * i));
      }
    }
  }
  // most files are UTF-8, some older ones Latin-1
  const buf = await readFile(p);
  const utf8 = buf.toString('utf8');
  return (utf8.includes('\uFFFD') ? buf.toString('latin1') : utf8).replace(/^\uFEFF/, '');
}

/** The per-well production CSVs listed on the ANP page (the file names change from year to year). */
async function productionFiles() {
  const html = await download(URLS.page, { fresh: true });
  const urls = [...new Set([...html.matchAll(/href="([^"]*arquivos-producao-de-petroleo-e-gas-natural-nacional\/p[mt]\/[^"]+\.csv)"/g)].map((m) => m[1]))];
  if (urls.length < 50) throw new Error(`only ${urls.length} production files found on ${URLS.page} – page layout changed?`);
  return urls.map((url) => ({ url, env: /\/pm\//.test(url) ? 'MAR' : 'TERRA', recent: [THIS_YEAR, THIS_YEAR - 1].some((y) => url.includes(String(y))) }));
}

// ---- parsing helpers ------------------------------------------------------------------------

/** "3.127,441" → 3127.441 */
const br = (s) => {
  if (s == null || s === '') return 0;
  const n = Number(String(s).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const rows = (text) => {
  const [head, ...body] = parseCsv(text);
  const cols = head.map((h) => h.replace(/^\[|\]$/g, '').trim());
  return body
    // some files wrap every whole line in quotes ("2021,01/2021,…,""279,931"",…") – unwrap those
    .map((r) => (r.length === 1 && r[0].includes(',') ? parseCsv(r[0])[0] : r))
    .filter((r) => r.length > 1)
    .map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
};
const col = (row, re) => {
  for (const k in row) if (re.test(k)) return row[k];
  return undefined;
};
/** "-21:20:01,787" → -21.333829 */
const dms = (s) => {
  const [d, m, sec] = String(s).split(':');
  const sign = d.trim().startsWith('-') ? -1 : 1;
  return sign * (Math.abs(Number(d)) + Number(m) / 60 + br(sec) / 3600);
};
const key = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const ptDate = (s) => {
  const m = String(s ?? '').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
/** Fields renamed or unitised since: older production is reported under the old name. */
const RENAMED = {
  LULA: 'TUPI', // renamed by ANP in 2020
  'SUL DE LULA': 'SUL DE TUPI',
  'BALEIA AZUL': 'JUBARTE', // Parque das Baleias unitised into Jubarte in 2019
  'BALEIA FRANCA': 'JUBARTE',
};
const fieldName = (s) => titleCase(String(s).trim()).replace(/\b(De|Do|Da|Dos|Das|E)\b/g, (w) => w.toLowerCase());

/** ANP legal entity → company group used across the app (licensees are legal entities). */
const COMPANY_ALIASES = [
  [/PETROBRAS|PETR[OÓ]LEO BRASILEIRO/i, 'Petrobras'], [/SHELL/i, 'Shell'], [/PETROGAL|GALP/i, 'Galp'], [/EQUINOR/i, 'Equinor'],
  [/TOTAL ?ENERGIES|TOTAL E&P/i, 'TotalEnergies'], [/REPSOL/i, 'Repsol Sinopec'], [/CNODC|CNPC/i, 'CNPC'], [/CNOOC/i, 'CNOOC'],
  [/PETRONAS/i, 'Petronas'], [/QATAR/i, 'QatarEnergy'], [/PPSA|PR[EÉ]-SAL PETR[OÓ]LEO/i, 'PPSA'], [/PRIO|PETRO RIO|PETRORIO/i, 'PRIO'],
  [/EXXON|ESSO/i, 'ExxonMobil'], [/CHEVRON/i, 'Chevron'], [/BP ENERGY|BP EXPLORA|^BP /i, 'BP'], [/ENAUTA|QUEIROZ GALV/i, 'Brava Energia'],
  [/3R |3R PETROLEUM|BRAVA/i, 'Brava Energia'], [/PETRORECONCAVO|PETROREC[OÔ]NCAVO/i, 'PetroReconcavo'], [/ORIGEM/i, 'Origem Energia'],
  [/SINOPEC/i, 'Sinopec'], [/ECOPETROL/i, 'Ecopetrol'], [/KAROON/i, 'Karoon'], [/TRIDENT/i, 'Trident Energy'], [/PERENCO/i, 'Perenco'],
  [/ENEVA/i, 'Eneva'], [/DEA |WINTERSHALL|HARBOUR/i, 'Harbour Energy'], [/MITSUI/i, 'Mitsui'], [/ONGC/i, 'ONGC'], [/PARTEX/i, 'Partex'],
];
function company(raw) {
  const s = String(raw ?? '').trim();
  for (const [re, name] of COMPANY_ALIASES) if (re.test(s)) return name;
  return titleCase(
    s.replace(/\s*-\s*[A-Z]{2,}$/, '')
      .replace(/\b(S\.?\/?A\.?|LTDA\.?|LIMITADA|EIRELI|ME|EPP)\b/gi, '')
      .replace(/\b(DO BRASIL|BRASIL|EXPLORA[ÇC][AÃ]O E PRODU[ÇC][AÃ]O( DE PETR[OÓ]LEO E G[AÁ]S)?|[OÓ]LEO E G[AÁ]S( NATURAL)?|PETR[OÓ]LEO E G[AÁ]S|E&P)\b/gi, '')
      .replace(/[.,]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase(),
  ) || s;
}

// ---- build ----------------------------------------------------------------------------------

export async function build() {
  const OUT = dataDir(REGION.id);
  const write = writer(OUT);
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  // ---- field register, outlines and licensees ------------------------------------------------
  const register = rows(await download(URLS.fields, { fresh: true }));
  const vertexRows = rows(await download(URLS.vertices, { fresh: true }));
  const licenseeRows = rows(await download(URLS.licensees, { fresh: true }));
  log(`register: ${register.length} fields, ${vertexRows.length} outline vertices, ${licenseeRows.length} licensee rows`);

  const rings = new Map(); // CODIGO_CAMPO → [[ [lon, lat], … ], …]
  for (const r of vertexRows) {
    const code = r.CODIGO_CAMPO;
    const list = rings.get(code) ?? [];
    const n = Number(r.NUM_VERTICE);
    const last = list[list.length - 1];
    if (!last || n <= last.n) list.push({ n, pts: [] });
    list[list.length - 1].n = n;
    list[list.length - 1].pts.push([round(dms(r.LONGITUDE), 6), round(dms(r.LATITUDE), 6)]);
    rings.set(code, list);
  }
  const geometryOf = (code) => {
    const polys = (rings.get(code) ?? [])
      .map(({ pts }) => (pts.length && (pts[0][0] !== pts[pts.length - 1][0] || pts[0][1] !== pts[pts.length - 1][1]) ? [...pts, pts[0]] : pts))
      .filter((r) => r.length >= 4)
      .map((r) => [r]);
    if (!polys.length) return null;
    return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
  };

  const licensees = new Map(); // CODIGO_CAMPO → [{company, share, entity, operator}]
  for (const r of licenseeRows) {
    const list = licensees.get(r.CODIGO_CAMPO) ?? [];
    list.push({ entity: r['RAZAO_SOCIAL/CONCESSIONARIO'], company: company(r['RAZAO_SOCIAL/CONCESSIONARIO']), share: br(r['PARTICIPACAO (%)']), operator: r.OPERADOR === 'S' });
    licensees.set(r.CODIGO_CAMPO, list);
  }
  // fields by normalised name – the production files only carry the name
  const byName = new Map();
  for (const r of register) byName.set(key(r.CAMPO), r);
  for (const r of vertexRows) if (!byName.has(key(r.CAMPO))) byName.set(key(r.CAMPO), { CODIGO_CAMPO: r.CODIGO_CAMPO, CAMPO: r.CAMPO, BACIA: r.BACIA, AMBIENTE: r.AMBIENTE, OPERADOR: r.OPERADOR });

  // ---- production ----------------------------------------------------------------------------
  const files = await productionFiles();
  log(`${files.length} production files (${files.filter((f) => f.recent).length} re-downloaded because they are still growing)`);
  const prod = new Map(); // field key → Map<monthIdx, {oil, cond, gas, water}>
  const meta = new Map(); // field key → {name, basin, state, env, installations:Set (recent)}
  const instProd = new Map(); // installation → Map<field key, o.e. in the last ~2 years> (to place it)
  const covered = { MAR: new Set(), TERRA: new Set() }; // months already read per environment (files overlap now and then)
  let read = 0;
  const queue = [...files];
  const texts = new Map();
  // download a few files in parallel, parse in file order
  const fetchNext = async () => {
    while (queue.length) {
      const f = queue.shift();
      texts.set(f.url, download(f.url, { fresh: f.recent }));
    }
  };
  await fetchNext();
  for (const f of files) {
    const data = rows(await texts.get(f.url));
    texts.delete(f.url);
    const monthsHere = new Set();
    for (const r of data) {
      const ma = String(col(r, /^M[eê]s\/Ano$/i) ?? '').match(/(\d{1,2})\/(\d{4})/);
      if (!ma) continue;
      const idx = monthIndex(Number(ma[2]), Number(ma[1]));
      if (covered[f.env].has(idx)) continue;
      monthsHere.add(idx);
      const name = col(r, /^Campo$/i);
      if (!name) continue;
      const k = RENAMED[key(name)] ?? key(name);
      const v = {
        oil: br(col(r, /Produ[çc][aã]o de [OÓ]leo/i)),
        cond: br(col(r, /Produ[çc][aã]o de Condensado/i)),
        gas: br(col(r, /Produ[çc][aã]o de G[aá]s Associado/i)) + br(col(r, /Produ[çc][aã]o de G[aá]s N[aã]o Associado/i)),
        water: br(col(r, /Produ[çc][aã]o de [AÁ]gua/i)),
      };
      if (!prod.has(k)) prod.set(k, new Map());
      const m = prod.get(k);
      const s = m.get(idx) ?? { oil: 0, cond: 0, gas: 0, water: 0 };
      for (const x in v) s[x] += v[x];
      m.set(idx, s);
      if (!meta.has(k)) meta.set(k, { name, basin: col(r, /^Bacia$/i), state: col(r, /^Estado$/i), env: f.env, installations: new Map() });
      const inst = col(r, /^Instala[çc][aã]o$/i);
      if (inst && !/n[aã]o informado/i.test(inst)) {
        meta.get(k).installations.set(inst, Math.max(meta.get(k).installations.get(inst) ?? 0, idx));
        if (f.env === 'MAR' && idx >= monthIndex(THIS_YEAR - 2, 1)) {
          if (!instProd.has(inst)) instProd.set(inst, { byField: new Map(), last: 0 });
          const ip = instProd.get(inst);
          ip.byField.set(k, (ip.byField.get(k) ?? 0) + v.oil + v.cond + v.gas / 1000);
          ip.last = Math.max(ip.last, idx);
        }
      }
    }
    for (const idx of monthsHere) covered[f.env].add(idx);
    read++;
    if (read % 20 === 0) log(`read ${read}/${files.length} files`);
  }

  // cut-off: the latest month whose total is at least 80 % of the median of the six months before
  const totalByMonth = new Map();
  for (const m of prod.values()) for (const [idx, v] of m) totalByMonth.set(idx, (totalByMonth.get(idx) ?? 0) + v.oil + v.cond + v.gas / 1000);
  const months = [...totalByMonth.keys()].sort((a, b) => a - b);
  let cutIdx = months[months.length - 1];
  for (let i = months.length - 1; i >= 6; i--) {
    const prev = months.slice(i - 6, i).map((m) => totalByMonth.get(m)).sort((a, b) => a - b);
    if (totalByMonth.get(months[i]) >= 0.8 * prev[3]) { cutIdx = months[i]; break; }
  }
  const cutoff = `${Math.floor(cutIdx / 12)}-${String((cutIdx % 12) + 1).padStart(2, '0')}`;
  log(`production months ${months.length}, cut-off ${cutoff}`);

  // ---- fields --------------------------------------------------------------------------------
  // "BÚZIOS_ECO" etc. = surplus volumes of a transfer-of-rights field (separate contract, same
  // reservoir): fold production and licensees into the base field, licensees weighted by output
  const baseOf = (k) => k.replace(/ ECO$/, '');
  for (const k of [...prod.keys()]) {
    const b = baseOf(k);
    if (b === k || !byName.has(b)) continue;
    const into = prod.get(b) ?? new Map();
    for (const [idx, v] of prod.get(k)) {
      const s = into.get(idx) ?? { oil: 0, cond: 0, gas: 0, water: 0 };
      for (const x in v) s[x] += v[x];
      into.set(idx, s);
    }
    prod.set(b, into);
    const last12 = (m) => [...(m ?? new Map())].filter(([idx]) => idx > (Math.max(...m.keys()) - 12)).reduce((a, [, v]) => a + v.oil + v.cond + v.gas / 1000, 0);
    const wEco = last12(prod.get(k)), wBase = Math.max(0, last12(into) - wEco);
    const codeB = byName.get(b).CODIGO_CAMPO, codeE = byName.get(k)?.CODIGO_CAMPO;
    if (codeE && licensees.has(codeE) && wEco + wBase > 0) {
      const merged = new Map();
      for (const [code, w] of [[codeB, wBase], [codeE, wEco]]) {
        for (const l of licensees.get(code) ?? []) {
          const e = merged.get(l.entity) ?? { ...l, share: 0 };
          e.share += (l.share * w) / (wEco + wBase);
          e.operator ||= l.operator;
          merged.set(l.entity, e);
        }
      }
      licensees.set(codeB, [...merged.values()]);
    }
    for (const [inst, idx] of meta.get(k)?.installations ?? []) meta.get(b)?.installations.set(inst, Math.max(idx, meta.get(b).installations.get(inst) ?? 0));
    for (const ip of instProd.values()) if (ip.byField.has(k)) { ip.byField.set(b, (ip.byField.get(b) ?? 0) + ip.byField.get(k)); ip.byField.delete(k); }
    prod.delete(k);
    byName.delete(k);
    log(`merged ${k} into ${b}`);
  }
  const allKeys = new Set([...prod.keys(), ...register.map((r) => key(r.CAMPO)).filter((k) => byName.has(k))]);
  const fieldFeatures = [];
  const fieldInfo = [];
  const prodById = new Map();
  let noGeometry = 0, noGeometryOe = 0;
  const unplaced = [];
  for (const k of allKeys) {
    const reg = byName.get(k);
    const m = meta.get(k);
    const monthly = [...(prod.get(k) ?? new Map())]
      .filter(([idx]) => idx <= cutIdx)
      .sort((a, b) => a[0] - b[0])
      .map(([idx, v]) => {
        const oil = v.oil / 1e6, cond = v.cond / 1e6, gas = v.gas / 1e6;
        return { y: Math.floor(idx / 12), m: (idx % 12) + 1, oil, gas, ngl: 0, cond, oe: oil + cond + gas, water: v.water / 1e6 };
      });
    const l12 = last12Of(monthly, cutIdx);
    const geometry = reg ? geometryOf(reg.CODIGO_CAMPO) : null;
    if (!geometry) {
      noGeometry++;
      noGeometryOe += l12.oe;
      const cum = monthly.reduce((t, p) => t + p.oe, 0);
      if (cum > 0) unplaced.push([m?.name ?? reg?.CAMPO, round(cum, 2), monthly.at(-1) ? `${monthly.at(-1).y}` : '']);
      continue; // no outline – cannot be placed on the map (counted in the summary note)
    }
    const name = fieldName(reg?.CAMPO ?? m?.name);
    const id = slug(name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')); // "Búzios" → "buzios", not "bu-zios"
    const lic = licensees.get(reg.CODIGO_CAMPO) ?? [];
    const operatorEntry = lic.find((l) => l.operator);
    const operator = operatorEntry?.company ?? (reg.OPERADOR ? company(reg.OPERADOR) : null);
    const liquids = l12.oil + l12.cond, gas = l12.gas;
    const cum = monthly.reduce((a, p) => ({ liq: a.liq + p.oil + p.cond, gas: a.gas + p.gas }), { liq: 0, gas: 0 });
    const [lq, gs] = liquids + gas > 0 ? [liquids, gas] : [cum.liq, cum.gas];
    const hc = lq + gs === 0 ? null : gs / (lq + gs) > 0.8 ? (l12.cond > l12.oil ? 'GAS/CONDENSATE' : 'GAS') : lq / (lq + gs) > 0.85 ? 'OIL' : 'OIL/GAS';
    const situacao = String(reg.SITUACAO_CAMPO ?? '');
    const status = l12.oe > 0 ? 'Producing' : /devolu|devolvid|encerr/i.test(situacao) ? 'Shut down' : /desenvolv/i.test(situacao) ? 'Approved for production' : monthly.length ? 'Shut down' : 'Unknown';
    const first = monthly.find((p) => p.oe > 0);
    const recentInst = [...(m?.installations ?? new Map())].filter(([, idx]) => cutIdx - idx < 12).map(([n]) => n);
    const props = {
      id: `br-field-${id}`,
      npdid: id,
      kind: 'field',
      country: 'BR',
      name,
      status,
      rawStatus: situacao || null,
      hc,
      area: reg.BACIA ?? m?.basin ?? null,
      basin: reg.BACIA ?? m?.basin ?? null,
      state: reg.ESTADO ?? m?.state ?? null,
      environment: /mar/i.test(reg.AMBIENTE ?? m?.env ?? '') ? 'Offshore' : 'Onshore',
      operator,
      startYear: first ? first.y : Number(String(reg.DATA_INICIO_PRODUCAO ?? '').slice(-4)) || null,
      oe12: round(l12.oe, 4),
      oil12: round(l12.oil + l12.cond, 4),
      gas12: round(l12.gas, 4),
      remainingOe: null,
      recoverableOe: null,
      url: null,
      areaKm2: areaKm2(geometry),
    };
    fieldFeatures.push(feature(geometry, props));
    prodById.set(id, monthly);
    const licList = lic.map((l) => ({ company: l.company, share: round(l.share, 3) }));
    fieldInfo.push({ ...props, licensees: licList.length ? licList : operator ? [{ company: operator, share: 100 }] : [], monthly });
    await write(`fields/${id}.json`, {
      npdid: id,
      name,
      note: 'Monthly production reported per well to ANP, summed per field. Gas = associated + non-associated gas.',
      description: [],
      images: [],
      reserves: null,
      licensees: lic.map((l) => ({ company: l.company, share: round(l.share, 3), sdfi: null })),
      legalEntities: lic.map((l) => ({ company: l.entity, share: round(l.share, 3), group: l.company })),
      operators: operator ? [{ company: operator, from: null, to: null }] : [],
      statusHistory: situacao ? [{ status: situacao, from: ptDate(reg.DATA_ASSINATURA), to: null }] : [],
      installations: recentInst,
      contract: reg.NOME_CONTRATO ?? null,
      round: reg.RODADA ?? null,
      investmentExpected: null,
      production: compactProduction(monthly),
    });
  }
  unplaced.sort((a, b) => b[1] - a[1]);
  if (unplaced.length) log(`largest fields without an outline (cumulative MSm³ o.e., last year): ${unplaced.slice(0, 12).map((u) => u.join(' ')).join('; ')}`);
  log(`fields: ${fieldFeatures.length} on the map, ${noGeometry} without outline (${round(noGeometryOe, 2)} MSm³ o.e. last 12 months)`);
  await write('fields.geojson', fc(fieldFeatures));
  await write('fieldpoints.geojson', fieldPoints(fieldFeatures));
  await write('discoveries.geojson', fc([]));

  // ---- pipelines & platforms from GEM / OOGPs ------------------------------------------------
  const pplFeatures = await gemPipelines(REGION, { exclude: new Set(nationalCountryNames('br')) });
  await write('pipelines.geojson', fc(pplFeatures));
  const fclFeatures = [...(await gemPlatforms(REGION, fieldFeatures)), ...installationFeatures(instProd, fieldFeatures, cutIdx)];
  await write('facilities.geojson', fc(fclFeatures));
  await write('wellbores.geojson', fc([]));
  await write('licences.geojson', fc([]));
  await write('quadrants.geojson', fc([]));

  // ---- companies & summary -------------------------------------------------------------------
  await write('companies.json', buildCompanies(fieldInfo, {
    cutoff,
    note: 'Equity production = field production × current share of the concession (ANP concessionaires, legal entities grouped by company).',
  }));
  const tot = last12Total(fieldFeatures.map((f) => f.properties));
  const perCountry = { BR: round(tot.oe, 3) };
  await write('summary.json', {
    country: 'BR',
    name: 'Brazil',
    source: 'ANP – Agência Nacional do Petróleo, Gás Natural e Biocombustíveis (dados abertos) · GEM pipelines · OOGPs platforms',
    licence: 'Open data (ANP) · CC BY 4.0 (GEM, OOGPs)',
    fetchedAt: new Date().toISOString(),
    productionCutoff: cutoff,
    note: `Monthly production per well reported to ANP, summed per field.${noGeometry ? ` ${noGeometry} fields without a published outline are left out (${round(noGeometryOe, 2)} MSm³ o.e. in the last 12 months).` : ''} Platforms are satellite detections (OOGPs); named platforms and terminals come from the OGIM layer.`,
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
    yearly: yearlyTotals(prodById),
    topFields: fieldFeatures
      .map((f) => f.properties)
      .filter((p) => p.oe12 > 0)
      .sort((a, b) => b.oe12 - a.oe12)
      .slice(0, 15)
      .map((p) => ({ id: p.id, name: p.name, oe12: p.oe12, hc: p.hc })),
    perCountry,
  });
  log(`done → br (last 12 months ${tot.oe} MSm³ o.e.)`);
}

/**
 * Offshore production installations (FPSOs, fixed platforms) named in the production reports. ANP
 * publishes no positions, so each is placed at the label point of the field it produces most from,
 * fanned out around it when a field has several – flagged as approximate.
 */
function installationFeatures(instProd, fieldFeatures, cutIdx) {
  const byKey = new Map(fieldFeatures.map((f) => [key(f.properties.name), f]));
  const perField = new Map();
  for (const [inst, ip] of instProd) {
    const [fieldKey] = [...ip.byField].sort((a, b) => b[1] - a[1])[0] ?? [];
    const field = byKey.get(fieldKey);
    if (!field) continue;
    perField.set(field, [...(perField.get(field) ?? []), { inst, ip }]);
  }
  const out = [];
  for (const [field, list] of perField) {
    const centre = labelPoint(field.geometry);
    list.sort((a, b) => a.inst.localeCompare(b.inst)).forEach(({ inst, ip }, i) => {
      const angle = (2 * Math.PI * i) / list.length;
      const r = list.length > 1 ? 0.04 : 0;
      const coord = [round(centre[0] + r * Math.cos(angle), 5), round(centre[1] + r * Math.sin(angle), 5)];
      const n = inst.toUpperCase();
      const category = /FPSO|FSO|PETROBRAS \d|^P-?\d|CIDADE DE|NAVIO|ALMIRANTE|MARIC[AÁ]|ITA[GJ]UA[IÍ]|SEPETIBA|GUANABARA|BACALHAU|ATLANTE|PIONEIRO|VALENTE|FRADE|PEREGRINO|POLVO|FORTE|ESPADARTE|CAPIXABA|ANITA|GARIBALDI|BRASIL|ESP[IÍ]RITO|ROSA|MARLIM|CARIOCA|SANTOS|MANGARATIBA|ILHABELA|SAQUAREMA|PARATY|MARTINS|ANGRA/.test(n) && !/PLATAFORMA|PCH|PNA|PGP|PCE|PPG|PUB|PCP|PVM|PRA|PDO|PAG|PXA|PMXL|PMLZ/.test(n) ? 'ship' : 'fixed';
      out.push(feature({ type: 'Point', coordinates: coord }, {
        id: `br-facility-${slug(inst.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''))}`,
        kind: 'facility',
        country: 'BR',
        name: titleCase(inst).replace(/\b(Fpso|Fso|Pch|Pna|Pgp|Pce|Ppg|Pub)\b/g, (w) => w.toUpperCase()),
        type: category === 'ship' ? 'Production unit (FPSO / FSO)' : 'Offshore production platform',
        category,
        phase: cutIdx - ip.last < 6 ? 'IN SERVICE' : 'NOT IN USE',
        active: cutIdx - ip.last < 6,
        surface: true,
        processing: true,
        belongsTo: field.properties.name,
        belongsToKind: 'FIELD',
        belongsToNpdid: field.properties.npdid,
        operator: field.properties.operator,
        functions: 'Position approximate: ANP publishes no coordinates – placed on the field it produces most from',
      }));
    });
  }
  log(`installations: ${out.length} offshore production units placed on their main field`);
  return out;
}

function last12Total(props) {
  const t = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
  for (const p of props) { t.oil += p.oil12 ?? 0; t.gas += p.gas12 ?? 0; t.oe += p.oe12 ?? 0; }
  for (const k in t) t[k] = round(t[k], 2);
  return t;
}

runIfMain(import.meta.url, build);
