#!/usr/bin/env node
/**
 * USA – Gulf of America federal offshore (the US Outer Continental Shelf in the Gulf), from the Bureau of
 * Ocean Energy Management / Bureau of Safety and Environmental Enforcement data centers (public domain).
 * Writes the normalised region snapshot to public/data/gom/.
 *
 * Sources (www.data.boem.gov)
 *   - OGOR-A production: one row per well completion and month since 1947 (oil bbl, gas mcf, water bbl,
 *     lease, field code, operator) – one zip per period, summed per field here
 *   - Field & Reserves: appendix A (field ↔ area/block ↔ lease), appendix C (field names, e.g.
 *     "MARS-URSA" = MC807)
 *   - Mapping: block polygons (fields are drawn as the blocks of their leases), platforms, pipelines –
 *     Esri File Geodatabases read with scripts/filegdb.mjs
 *   - Platform structures (platstru/platloc): structure type (TLP, spar, semi, FPSO, fixed, caisson) and
 *     names such as "A (Mars)"
 *   - Lease owners (lseown) + company register: current ownership shares → equity production
 *
 * Units: oil/condensate bbl → MSm³ (0.158987 m³/bbl), gas mcf → GSm³ (28.3168 m³/mcf); liquids from gas
 * completions (product code G) count as condensate. Coordinates are NAD27 as published (tens of metres
 * from WGS84 in the Gulf – invisible at map scale).
 *
 * The GEM "United States" region leaves federal-offshore Gulf units, satellite platforms and OGIM
 * platforms to this region while it is enabled (the `area` of the gom entry in scripts/sources.mjs).
 *
 * Usage: node scripts/fetch-boem.mjs   (normally via scripts/build.mjs gom)
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  areaKm2, buildCompanies, compactProduction, dataDir, fc, feature, fieldPoints, last12Of, makeLog, monthIndex, round, runIfMain,
  titleCase, writer, yearlyTotals,
} from './lib.mjs';
import { zipEntries } from './xlsx.mjs';
import { findGdb, openFileGdb } from './filegdb.mjs';

const log = makeLog('boem');
const BASE = 'https://www.data.boem.gov';
const CACHE = path.resolve('.cache/boem');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; crude-atlas data build)' };
const THIS_YEAR = new Date().getUTCFullYear();
const BBL = 0.158987; // m³
const MCF = 28.3168; // m³
const REGION = { id: 'gom', countries: { 'United States': 'US' } };

// ---- downloads ------------------------------------------------------------------------------

async function download(rel, { fresh = false } = {}) {
  await mkdir(CACHE, { recursive: true });
  const p = path.join(CACHE, path.basename(rel));
  if (fresh || !existsSync(p)) {
    for (let i = 1; ; i++) {
      try {
        const r = await fetch(`${BASE}${rel}`, { headers: UA });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        await writeFile(p, Buffer.from(await r.arrayBuffer()));
        break;
      } catch (e) {
        if (i >= 4) throw new Error(`${BASE}${rel}: ${e.message}`);
        await new Promise((res) => setTimeout(res, 2000 * i));
      }
    }
  }
  return readFile(p);
}
/** First entry of a zip as text (BOEM zips hold one file). */
async function zipText(rel, opts) {
  const [[, read]] = zipEntries(await download(rel, opts));
  return read().toString('latin1');
}
/** Extract a zipped geodatabase once into .cache/boem/<name>/ and open it. */
async function gdb(rel) {
  const dir = path.join(CACHE, `${path.basename(rel, '.gdb.zip')}-gdb`); // the .gdb folder is inside
  if (!existsSync(dir)) {
    for (const [name, read] of zipEntries(await download(rel))) {
      if (name.endsWith('/')) continue;
      const p = path.join(dir, name);
      await mkdir(path.dirname(p), { recursive: true });
      await writeFile(p, read());
    }
  }
  return openFileGdb(findGdb(dir));
}

/** "a","b","c" lines (every BOEM delimited field is quoted) → arrays of trimmed strings */
const delimited = (text) =>
  text.split(/\r?\n/).filter(Boolean).map((l) => l.replace(/^"|"$/g, '').split('","').map((s) => s.trim()));

const blockKey = (area, block) => `${area.trim()}${Number(block)}`;
const fieldId = (code) => code.toLowerCase();
/** "MC807" → "MC 807" */
const codeLabel = (code) => code.replace(/^([A-Z]{2})0*(\d+)$/, '$1 $2');

/** BOEM legal entity → company group used across the app */
const COMPANY_ALIASES = [
  [/SHELL/i, 'Shell'], [/^BP |BP EXPLORATION|^BP$/i, 'BP'], [/CHEVRON|UNOCAL|TEXACO|^UNION OIL/i, 'Chevron'], [/EXXON|MOBIL /i, 'ExxonMobil'],
  [/ANADARKO|OCCIDENTAL|^OXY|KERR.?MC ?GEE/i, 'Occidental'], [/EQUINOR|STATOIL/i, 'Equinor'], [/MURPHY/i, 'Murphy Oil'], [/TALOS|FIELDWOOD|QUARTERNORTH|ENVEN|ENERGY XXI/i, 'Talos Energy'],
  [/LLOG/i, 'LLOG'], [/W ?& ?T/i, 'W&T Offshore'], [/HESS/i, 'Hess'], [/BHP|WOODSIDE/i, 'Woodside'], [/TOTAL/i, 'TotalEnergies'], [/\bENI\b/i, 'Eni'],
  [/REPSOL/i, 'Repsol'], [/INPEX/i, 'INPEX'], [/MITSUI/i, 'Mitsui'], [/ECOPETROL/i, 'Ecopetrol'], [/KOSMOS/i, 'Kosmos Energy'], [/BEACON OFFSHORE/i, 'Beacon Offshore'],
  [/CONOCO/i, 'ConocoPhillips'], [/APACHE|^APA /i, 'APA'], [/ARENA/i, 'Arena Energy'], [/CANTIUM/i, 'Cantium'], [/WALTER OIL/i, 'Walter Oil & Gas'], [/PETROBRAS/i, 'Petrobras'],
  [/NEXEN|CNOOC/i, 'CNOOC'], [/MARUBENI/i, 'Marubeni'], [/RIDGEWOOD/i, 'Ridgewood Energy'], [/DEEP ?GULF/i, 'Deep Gulf Energy'], [/HOUSTON ENERGY/i, 'Houston Energy'],
];
function company(raw) {
  const s = String(raw ?? '').trim();
  for (const [re, name] of COMPANY_ALIASES) if (re.test(s)) return name;
  return titleCase(s.replace(/[.,]/g, ' ').replace(/\b(L ?L ?C|INC|INCORPORATED|CORP|CORPORATION|COMPANY|CO|LTD|L ?P|USA|U ?S ?A|OF DELAWARE)\b/gi, '').replace(/\s+/g, ' ').trim().toLowerCase()) || s;
}

// ---- geometry helpers ------------------------------------------------------------------------

function simplify(line, tol) {
  if (line.length <= 2) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = line[a], [bx, by] = line[b];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let best = tol, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const t = l2 ? Math.max(0, Math.min(1, ((line[i][0] - ax) * dx + (line[i][1] - ay) * dy) / l2)) : 0;
      const d = Math.hypot(line[i][0] - (ax + t * dx), line[i][1] - (ay + t * dy));
      if (d > best) { best = d; idx = i; }
    }
    if (idx >= 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return line.filter((_, i) => keep[i]).map(([x, y]) => [round(x, 5), round(y, 5)]);
}
const roundRing = (r) => r.map(([x, y]) => [round(x, 5), round(y, 5)]);

/**
 * Union of adjacent lease blocks: block outlines share their edges, so every edge that occurs in both
 * directions is interior and dropped; the rest is chained into rings. Falls back to the separate
 * blocks when the edges do not close up (blocks that meet only at a corner work too).
 */
export function dissolve(polys) {
  const key = (p) => `${p[0]},${p[1]}`;
  const edges = new Map(); // "a|b" → [a, b] (directed)
  for (const poly of polys) {
    const ring = poly[0];
    let area = 0;
    for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    const r = area < 0 ? ring.slice().reverse() : ring; // counter-clockwise
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i], b = r[i + 1];
      if (key(a) === key(b)) continue;
      const back = `${key(b)}|${key(a)}`;
      if (edges.has(back)) edges.delete(back);
      else edges.set(`${key(a)}|${key(b)}`, [a, b]);
    }
  }
  const from = new Map();
  for (const e of edges.values()) from.set(key(e[0]), [...(from.get(key(e[0])) ?? []), e]);
  const rings = [];
  let left = edges.size;
  while (left > 0) {
    const startList = [...from.values()].find((l) => l.length);
    const first = startList.pop();
    left--;
    const ring = [first[0], first[1]];
    for (let guard = 0; key(ring[ring.length - 1]) !== key(ring[0]); guard++) {
      const next = from.get(key(ring[ring.length - 1]))?.pop();
      if (!next || guard > 100000) return null;
      left--;
      ring.push(next[1]);
    }
    rings.push(ring);
  }
  const signed = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };
  const inside = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; } return c; };
  const outers = rings.filter((r) => signed(r) > 0).map((r) => [r]);
  for (const hole of rings.filter((r) => signed(r) < 0)) outers.find((o) => inside(hole[0], o[0]))?.push(hole);
  return outers.length ? outers : null;
}

// ---- build ----------------------------------------------------------------------------------

export async function build() {
  const OUT = dataDir(REGION.id);
  const write = writer(OUT);
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  // ---- field register -------------------------------------------------------------------------
  const appendA = delimited(await zipText('/FieldReserves/Files/appendadelimit.zip', { fresh: true }));
  const appendC = delimited(await zipText('/FieldReserves/Files/appendcdelimit.zip', { fresh: true }));
  const fieldOfBlock = new Map(); // "MC807" (area+block) → field code
  const blocksOfField = new Map(); // field code → Set(block keys)
  const leasesOfField = new Map();
  for (const [area, block, field, lease] of appendA) {
    if (!field) continue;
    const k = blockKey(area, block);
    fieldOfBlock.set(k, field);
    if (!blocksOfField.has(field)) blocksOfField.set(field, new Set());
    blocksOfField.get(field).add(k);
    if (!leasesOfField.has(field)) leasesOfField.set(field, new Set());
    leasesOfField.get(field).add(lease);
  }
  const nameOf = new Map(appendC.map(([name, code]) => [code, titleCase(name.toLowerCase())]));
  log(`register: ${blocksOfField.size} fields, ${fieldOfBlock.size} blocks, ${nameOf.size} named fields`);

  // ---- block polygons -------------------------------------------------------------------------
  const blocks = (await gdb('/Mapping/Files/Blocks.gdb.zip')).read('BlockPolygons').rows;
  const blockGeom = new Map();
  for (const b of blocks) if (b.geometry && b.AREA_CODE && b.BLOCK_NUMBER) blockGeom.set(blockKey(b.AREA_CODE, b.BLOCK_NUMBER), b.geometry);
  log(`block polygons: ${blockGeom.size}`);

  // ---- production (OGOR-A) --------------------------------------------------------------------
  const page = (await (await fetch(`${BASE}/Main/OGOR-A.aspx`, { headers: UA })).text().catch(() => ''));
  // the current year's file exists before the page links it
  const files = [...new Set([...page.matchAll(/\/Production\/Files\/ogora[\d-]+delimit\.zip/g)].map((m) => m[0]).concat(`/Production/Files/ogora${THIS_YEAR}delimit.zip`))];
  if (files.length < 20) throw new Error(`only ${files.length} OGOR-A files found on ${BASE}/Main/OGOR-A.aspx – page changed?`);
  const prod = new Map(); // field code → Map<monthIdx, {oil, cond, gas, water}>
  const leaseRecent = new Map(); // lease → o.e. (m³) in the last ~2 years, for equity weights
  const operatorRecent = new Map(); // field → Map<operator, o.e.>
  const recentFrom = monthIndex(THIS_YEAR - 2, 1);
  for (const rel of files) {
    const years = rel.match(/ogora(\d{4})(?:-(\d{4}))?/);
    const recent = Number(years[2] ?? years[1]) >= THIS_YEAR - 1;
    const text = await zipText(rel, { fresh: recent }).catch((e) => (Number(years[1]) === THIS_YEAR ? '' : Promise.reject(e)));
    for (const r of delimited(text)) {
      const ym = r[2];
      if (!/^\d{6}$/.test(ym)) continue;
      const field = r[13];
      if (!field) continue;
      const idx = monthIndex(Number(ym.slice(0, 4)), Number(ym.slice(4, 6)));
      const liquids = Number(r[5]) * BBL, gas = Number(r[6]) * MCF, water = Number(r[7]) * BBL;
      if (!prod.has(field)) prod.set(field, new Map());
      const m = prod.get(field);
      const s = m.get(idx) ?? { oil: 0, cond: 0, gas: 0, water: 0 };
      if (r[4] === 'G') s.cond += liquids; else s.oil += liquids;
      s.gas += gas;
      s.water += water;
      m.set(idx, s);
      if (idx >= recentFrom) {
        const oe = liquids + gas / 1000;
        leaseRecent.set(r[0], (leaseRecent.get(r[0]) ?? 0) + oe);
        if (!operatorRecent.has(field)) operatorRecent.set(field, new Map());
        const ops = operatorRecent.get(field);
        ops.set(r[12], (ops.get(r[12]) ?? 0) + oe);
      }
    }
    log(`read ${path.basename(rel)}`);
  }
  // cut-off: latest month with at least 80 % of the median of the six months before (late reports)
  const total = new Map();
  for (const m of prod.values()) for (const [i, v] of m) total.set(i, (total.get(i) ?? 0) + v.oil + v.cond + v.gas / 1000);
  const months = [...total.keys()].sort((a, b) => a - b);
  let cutIdx = months[months.length - 1];
  for (let i = months.length - 1; i >= 6; i--) {
    const prev = months.slice(i - 6, i).map((x) => total.get(x)).sort((a, b) => a - b);
    if (total.get(months[i]) >= 0.8 * prev[3]) { cutIdx = months[i]; break; }
  }
  const cutoff = `${Math.floor(cutIdx / 12)}-${String((cutIdx % 12) + 1).padStart(2, '0')}`;
  log(`production: ${prod.size} fields, ${months.length} months, cut-off ${cutoff}`);

  // ---- lease owners -----------------------------------------------------------------------------
  const companies = new Map(delimited(await zipText('/Company/Files/compalldelimit.zip', { fresh: true })).map((r) => [r[0], r[2]]));
  const owners = new Map(); // lease → Map<company group, %>
  for (const r of delimited(await zipText('/Leasing/Files/lseowndelimit.zip', { fresh: true }))) {
    if (r[6] !== 'C') continue; // current owners only
    const lease = r[5], name = company(companies.get(r[4]) ?? r[4]), share = Number(r[9]) || 0;
    if (!owners.has(lease)) owners.set(lease, new Map());
    owners.get(lease).set(name, (owners.get(lease).get(name) ?? 0) + share);
  }
  // ownership is recorded per aliquot of a lease, so the raw shares can add up to more than 100 %
  for (const m of owners.values()) {
    const sum = [...m.values()].reduce((a, b) => a + b, 0);
    if (sum > 0) for (const [c, v] of m) m.set(c, (v / sum) * 100);
  }

  // ---- fields -----------------------------------------------------------------------------------
  const fieldFeatures = [], fieldInfo = [], prodById = new Map();
  let noGeometry = 0, dissolved = 0;
  for (const code of new Set([...blocksOfField.keys(), ...prod.keys()])) {
    const polys = [...(blocksOfField.get(code) ?? [])].map((k) => blockGeom.get(k)).filter(Boolean)
      .flatMap((g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates))
      .map((poly) => poly.map(roundRing));
    if (!polys.length) { noGeometry++; continue; }
    const merged = polys.length > 1 ? dissolve(polys) ?? polys : polys;
    if (merged !== polys || polys.length === 1) dissolved++;
    const geometry = merged.length === 1 ? { type: 'Polygon', coordinates: merged[0] } : { type: 'MultiPolygon', coordinates: merged };
    const monthly = [...(prod.get(code) ?? new Map())]
      .filter(([i]) => i <= cutIdx)
      .sort((a, b) => a[0] - b[0])
      .map(([i, v]) => {
        const oil = v.oil / 1e6, cond = v.cond / 1e6, gas = v.gas / 1e9;
        return { y: Math.floor(i / 12), m: (i % 12) + 1, oil, gas, ngl: 0, cond, oe: oil + cond + gas, water: v.water / 1e6 };
      });
    const l12 = last12Of(monthly, cutIdx);
    const cum = monthly.reduce((a, p) => ({ liq: a.liq + p.oil + p.cond, gas: a.gas + p.gas, cond: a.cond + p.cond, oil: a.oil + p.oil }), { liq: 0, gas: 0, cond: 0, oil: 0 });
    const [lq, gs, cd, ol] = l12.oe > 0 ? [l12.oil + l12.cond, l12.gas, l12.cond, l12.oil] : [cum.liq, cum.gas, cum.cond, cum.oil];
    const hc = lq + gs === 0 ? null : gs / (lq + gs) > 0.8 ? (cd > ol ? 'GAS/CONDENSATE' : 'GAS') : lq / (lq + gs) > 0.85 ? 'OIL' : 'OIL/GAS';
    const ops = [...(operatorRecent.get(code) ?? new Map())].sort((a, b) => b[1] - a[1]);
    const operator = ops[0] ? company(ops[0][0]) : null;
    // licensees: current lease owners, weighted by what each lease produced recently
    const leases = [...(leasesOfField.get(code) ?? [])];
    const weights = leases.map((l) => leaseRecent.get(l) ?? 0);
    const sumW = weights.reduce((a, b) => a + b, 0);
    const lic = new Map();
    leases.forEach((l, i) => {
      const w = sumW > 0 ? weights[i] / sumW : 1 / leases.length;
      for (const [c, s] of owners.get(l) ?? []) lic.set(c, (lic.get(c) ?? 0) + s * w);
    });
    const licensees = [...lic].map(([c, s]) => ({ company: c, share: round(s, 3) })).filter((x) => x.share > 0.01).sort((a, b) => b.share - a.share);
    const first = monthly.find((p) => p.oe > 0);
    const name = nameOf.get(code) ?? codeLabel(code);
    const id = fieldId(code);
    const props = {
      id: `gom-field-${id}`,
      npdid: id,
      kind: 'field',
      country: 'US',
      name,
      fullName: nameOf.has(code) ? `${name} (${codeLabel(code)})` : null,
      status: l12.oe > 0 ? 'Producing' : monthly.length ? 'Shut down' : 'Unknown',
      hc,
      area: 'Gulf of America (federal offshore)',
      operator,
      startYear: first?.y ?? null,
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
    fieldInfo.push({ ...props, licensees: licensees.length ? licensees : operator ? [{ company: operator, share: 100 }] : [], monthly });
    await write(`fields/${id}.json`, {
      npdid: id,
      name,
      note: 'Monthly production reported per well completion to BOEM/BSEE (OGOR-A), summed per field. Liquids from gas completions are shown as condensate. The outline is the set of lease blocks assigned to the field.',
      description: [],
      images: [],
      reserves: null,
      licensees: licensees.map((l) => ({ ...l, sdfi: null })),
      operators: operator ? [{ company: operator, from: null, to: null }] : [],
      statusHistory: [],
      blocks: [...(blocksOfField.get(code) ?? [])].sort(),
      investmentExpected: null,
      production: compactProduction(monthly),
    });
  }
  log(`fields: ${fieldFeatures.length} (${fieldFeatures.filter((f) => f.properties.oe12 > 0).length} producing), ${noGeometry} without block polygons, ${dissolved} with one merged outline`);
  await write('fields.geojson', fc(fieldFeatures));
  await write('fieldpoints.geojson', fieldPoints(fieldFeatures));
  await write('discoveries.geojson', fc([]));

  // ---- platforms ----------------------------------------------------------------------------------
  const fieldById = new Map(fieldFeatures.map((f) => [f.properties.npdid, f.properties]));
  const platstru = (await zipText('/Platform/Files/platstrufixed.zip', { fresh: true })).split(/\r?\n/);
  const typeOf = new Map(), blockOf = new Map();
  for (const l of platstru) {
    if (l.length < 40) continue;
    // the structure number is the digit run right before the type code: "A (Mars)   1TLP" = structure 1
    const t = l.slice(40).match(/(\d+)(CAIS|FIXED|WP|SEMI|SPAR|TLP|MTLP|MOPU|FPSO|STMP)\b/);
    if (!t) continue;
    const key = `${Number(l.slice(7, 16))}-${Number(t[1])}`;
    blockOf.set(key, blockKey(l.slice(0, 2), l.slice(2, 7)));
    typeOf.set(key, t[2]);
  }
  const nameOfStructure = new Map();
  for (const l of (await zipText('/Platform/Files/platlocfixed.zip', { fresh: true })).split(/\r?\n/)) {
    if (l.length < 40) continue;
    nameOfStructure.set(`${Number(l.slice(4, 11))}-${Number(l.slice(11, 14))}`, l.slice(22, 37).trim());
  }
  const platforms = (await gdb('/Mapping/Files/Platforms.gdb.zip')).read('Platforms').rows;
  const fclFeatures = [];
  for (const p of platforms) {
    if (!p.geometry) continue;
    const key = `${p.COMPLEX_ID_NUM}-${p.STRUCTURE_NUMBER}`;
    const type = typeOf.get(key) ?? null;
    const category = ['SPAR', 'TLP', 'MTLP', 'SEMI'].includes(type) ? 'floater' : type === 'FPSO' ? 'ship' : 'fixed';
    const raw = nameOfStructure.get(key) ?? p.STRUCTURE_NAME ?? '';
    const nick = raw.match(/\(([^)]+)\)/)?.[1]?.trim();
    const label = raw.replace(/\(.*$/, '').trim();
    const block = blockOf.get(key);
    const fieldCode = block ? fieldOfBlock.get(block) : null;
    const field = fieldCode ? fieldById.get(fieldId(fieldCode)) : null;
    const name = nick ? `${nick}${label && !nick.toUpperCase().includes(label.toUpperCase()) ? ` ${label}` : ''}` : `${block ? codeLabel(block) : 'Platform'} ${label}`.trim();
    fclFeatures.push(feature({ type: 'Point', coordinates: [round(p.geometry.coordinates[0], 5), round(p.geometry.coordinates[1], 5)] }, {
      id: `gom-facility-${key}`,
      kind: 'facility',
      country: 'US',
      name,
      type: { SPAR: 'Spar', TLP: 'Tension leg platform', MTLP: 'Mini TLP', SEMI: 'Semi-submersible', FPSO: 'FPSO', CAIS: 'Caisson', WP: 'Well protector', FIXED: 'Fixed platform', MOPU: 'Mobile production unit', STMP: 'Platform' }[type] ?? 'Platform',
      category,
      phase: p.REMOVAL_DATE ? 'REMOVED' : 'IN SERVICE',
      active: !p.REMOVAL_DATE,
      surface: true,
      processing: category !== 'fixed' || !!nick,
      belongsTo: field?.name ?? null,
      belongsToKind: field ? 'FIELD' : null,
      belongsToNpdid: field?.npdid ?? null,
      operator: field?.operator ?? null,
      startup: p.INSTALL_DATE ?? null,
      removed: p.REMOVAL_DATE ?? null,
      functions: block ? `Block ${codeLabel(block)}` : null,
    }));
  }
  log(`platforms: ${fclFeatures.length} (${fclFeatures.filter((f) => f.properties.active).length} in place)`);
  await write('facilities.geojson', fc(fclFeatures));

  // ---- pipelines ----------------------------------------------------------------------------------
  const MEDIUM = { GAS: 'Gas', BLKG: 'Gas', 'G/C': 'Gas', FLG: 'Gas', BLGH: 'Gas', CSNG: 'Gas', OIL: 'Oil', BLKO: 'Oil', BLOH: 'Oil', 'G/O': 'Oil/gas', 'O/W': 'Oil', COND: 'Condensate' };
  const PHASE = { ACT: 'IN SERVICE', 'A/C': 'IN SERVICE', OUT: 'NOT IN USE', ABN: 'DECOMMISSIONED', PABN: 'DECOMMISSIONED', PROP: 'FUTURE' };
  const ppl = (await gdb('/Mapping/Files/Pipelines.gdb.zip')).read('Pipelines').rows;
  const pplFeatures = [];
  for (const r of ppl) {
    const medium = MEDIUM[r.PROD_CODE];
    const phase = PHASE[r.STATUS_CODE];
    if (!r.geometry || !medium || !phase) continue; // service lines (gas lift, umbilicals, chemicals, water) and removed segments
    const lines = r.geometry.type === 'LineString' ? [r.geometry.coordinates] : r.geometry.coordinates;
    const simplified = lines.map((l) => simplify(l, 0.0003)).filter((l) => l.length >= 2);
    if (!simplified.length) continue;
    const dim = Number(String(r.PPL_SIZE_CODE ?? '').split('-').pop()) || null;
    pplFeatures.push(feature(simplified.length === 1 ? { type: 'LineString', coordinates: simplified[0] } : { type: 'MultiLineString', coordinates: simplified }, {
      id: `gom-pipeline-${r.SEGMENT_NUM}`,
      kind: 'pipeline',
      country: 'US',
      name: `Segment ${r.SEGMENT_NUM}${r.ROW_NUMBER ? ` (ROW ${r.ROW_NUMBER})` : ''}`,
      label: null,
      medium,
      phase,
      rawStatus: r.STATUS_CODE,
      dimension: dim,
      lengthKm: r.SEG_LENGTH ? round(r.SEG_LENGTH * 0.0003048, 1) : null,
      operator: r.SDE_COMPANY_DESG ? company(r.SDE_COMPANY_DESG) : null,
      group: r.PROD_CODE,
    }));
  }
  log(`pipelines: ${pplFeatures.length} segments (of ${ppl.length})`);
  await write('pipelines.geojson', fc(pplFeatures));
  await write('wellbores.geojson', fc([]));
  await write('licences.geojson', fc([]));
  await write('quadrants.geojson', fc([]));

  // ---- companies & summary ------------------------------------------------------------------------
  await write('companies.json', buildCompanies(fieldInfo, {
    cutoff,
    note: 'Equity production = field production × current lease ownership (BOEM lease owners, weighted by what each lease of the field produced in the last two years).',
  }));
  const t = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
  for (const p of fieldFeatures.map((f) => f.properties)) { t.oil += p.oil12; t.gas += p.gas12; t.oe += p.oe12; }
  for (const k in t) t[k] = round(t[k], 2);
  await write('summary.json', {
    country: 'US',
    name: 'Gulf of America (US federal offshore)',
    source: 'BOEM / BSEE data centers (OGOR-A production, field register, mapping, platform structures, lease owners)',
    licence: 'Public domain (US federal government)',
    fetchedAt: new Date().toISOString(),
    productionCutoff: cutoff,
    note: 'Monthly production per well completion reported to BOEM/BSEE, summed per field. Field outlines are the lease blocks assigned to each field. Only the federal Outer Continental Shelf – state waters and onshore are in the "United States" region (Global Energy Monitor).',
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
    perCountry: { US: t.oe },
  });
  log(`done → gom (last 12 months ${t.oe} MSm³ o.e.)`);
}

runIfMain(import.meta.url, build);
