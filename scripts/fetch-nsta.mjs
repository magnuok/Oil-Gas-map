#!/usr/bin/env node
/**
 * Fetches open data for the UK Continental Shelf (UKCS) from the North Sea Transition
 * Authority (NSTA) Open Data hub and writes a static, normalised snapshot to public/data/uk/
 * (same schema as the Norwegian snapshot – see scripts/fetch-sodir.mjs and src/types.ts).
 *
 * Source: ArcGIS Online feature services published by NSTA_GIS
 *   https://opendata-nstauthority.hub.arcgis.com/
 *   https://services-eu1.arcgis.com/OZMfUznmLTnWccBc/arcgis/rest/services/
 * Licence: Open Government Licence v3 (OGL) – attribution "Contains information provided by
 *          the North Sea Transition Authority".
 *
 * Production comes from the Petroleum Production Reporting System (PPRS): monthly per field
 * since 1975 (oil m³, associated/dry gas 10³ Sm³, condensate m³, produced water m³ …).
 * Converted to the Sodir conventions used by the app: liquids in million Sm³, gas in billion Sm³,
 * oil equivalent = oil + condensate + gas (1 000 Sm³ gas = 1 Sm³ o.e.). Gas is reported net of
 * re-injection. NGL is not reported separately in the UK and is left empty.
 *
 * Usage: npm run fetch:uk
 */
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  arcgisQuery, areaKm2, buildCompanies, compactProduction, distKm, fc, feature, fieldPoints, iso, labelPoint,
  last12Of, makeLog, monthIndex, pointInGeometry, round, slug, titleCase, writer, yearlyTotals,
} from './lib.mjs';

const BASE = 'https://services-eu1.arcgis.com/OZMfUznmLTnWccBc/arcgis/rest/services';
const LAYERS = {
  fields: ['Offshore_hydrocarbon_fields_(WGS84)', 0],
  licences: ['UKCS offshore petroleum licences WGS84', 0],
  surface: ['UKCS offshore infrastructure surface points WGS84', 1],
  subsea: ['UKCS_offshore_infrastructure_subsea_points_(WGS84)', 1],
  pipelines: ['UKCS_offshore_infrastructure_pipeline_linear_(WGS84)', 1],
  wells: ['UKCS_offshore_wellbore_top_holes_(WGS84)', 0],
  quadrants: ['UKCS_quadrants_(WGS84)', 0],
  pprs: ['UKCS_hydrocarbon_field_production_reports_PPRS_polygons_WGS84', 6],
};

const OUT = path.resolve('public/data/uk');
const COUNTRY = 'UK';
const log = makeLog('nsta');
const write = writer(OUT);
const query = (key, opts = {}) => {
  const [svc, id] = LAYERS[key];
  return arcgisQuery(`${BASE}/${encodeURIComponent(svc)}/FeatureServer/${id}`, { ...opts, log });
};
/** Simplifies geometries server side (~30 m) */
const SIMPLIFY = { maxAllowableOffset: '0.0003', geometryPrecision: '5' };

// ---- Vocabulary mapping to the shared schema -------------------------------

const FIELD_STATUS = (s = '') =>
  /^PRODUCING/.test(s) ? 'Producing'
    : /CEASED|POST-COP/.test(s) ? 'Shut down'
      : /SUSPENDED/.test(s) ? 'Production suspended'
        : /CONSTRUCTION|APPROV/.test(s) ? 'Approved for production'
          : titleCase(s);
const HC = { OIL: 'OIL', GAS: 'GAS', COND: 'GAS/CONDENSATE' };
const AREA = { CNS: 'Central North Sea', NNS: 'Northern North Sea', SNS: 'Southern North Sea', WOS: 'West of Shetland', IS: 'Irish Sea', EIS: 'East Irish Sea', MB: 'Moray Firth' };
const MEDIUM = { GAS: 'Gas', OIL: 'Oil', CONDENSATE: 'Condensate', 'MIXED HYDROCARBONS': 'Oil/gas', WATER: 'Water', SEAWATER: 'Water', CHEMICAL: 'Chemicals', METHANOL: 'Chemicals' };
const PIPE_PHASE = { ACTIVE: 'IN SERVICE', PROPOSED: 'FUTURE' };
const SURFACE_CATEGORY = (t = '') =>
  /FPSO|FSO/.test(t) ? 'ship' : /PLATFORM/.test(t) ? 'fixed' : /TERMINAL/.test(t) ? 'onshore' : /SBM|BUOY/.test(t) ? 'loading' : 'other';
const SUBSEA_TYPES = ['TEMPLATE', 'MANIFOLD', 'WELLHEAD', 'STORAGE TANK'];

/** Acronyms that title-casing would mangle. */
const ACRONYMS = new Set(['BP', 'CNOOC', 'CNR', 'TAQA', 'NEO', 'ENI', 'EOG', 'RWE', 'OMV', 'INEOS', 'DNO', 'BHP', 'UK', 'E&P', 'JX', 'NSMP', 'EDF', 'IOG', 'MOL', 'SSE', 'U.K.', 'KUFPEC', 'LLC', 'PLC', 'BV', 'B.V.', 'NV', 'N.V.', 'SA', 'AS', 'ASA', 'GDF', 'CCS', 'II', 'III', 'IV', 'ONE-DYAS', 'TOTALENERGIES']);
const FIX = { TOTALENERGIES: 'TotalEnergies', CALENERGY: 'CalEnergy', 'ONE-DYAS': 'ONE-Dyas', ENQUEST: 'EnQuest', 'NEXT+': 'NEXT+' };
function companyName(s) {
  if (!s || /^unknown$/i.test(s)) return null;
  return s
    .trim()
    .split(/\s+/)
    .map((w) => {
      const u = w.toUpperCase();
      if (FIX[u]) return FIX[u];
      if (ACRONYMS.has(u) || ACRONYMS.has(u.replace(/[()]/g, ''))) return u;
      return titleCase(w);
    })
    .join(' ');
}
/** First significant word of a company name – used to tie "CNOOC INTERNATIONAL" to "CNOOC PETROLEUM EUROPE LIMITED". */
const companyKey = (s) => (s ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').trim().split(/\s+/)[0] ?? '';

/**
 * NSTA lists licensees as legal entities ("NEO NEXT+ ENERGY DELTA LIMITED", "CHRYSAOR NORTH SEA
 * LIMITED") but the app ranks *companies*. Entities are folded onto their group using (1) the
 * licence layer, where LICORG ↔ LICORGGRP gives an explicit mapping for single-group licences,
 * (2) a first-word match against all known group names, (3) a few well-known aliases.
 */
const GROUP_ALIAS = { PREMIER: 'HARBOUR ENERGY PLC', CHRYSAOR: 'HARBOUR ENERGY PLC', SICCAR: 'ITHACA ENERGY', ESSO: 'EXXONMOBIL INTERNATIONAL', NOBLE: 'CHEVRON CORPORATION', CENTRICA: 'SPIRIT ENERGY', MAERSK: 'TOTALENERGIES UPSTREAM UK LIMITED' };
const GROUP_DISPLAY = {
  'BP EXPLORATION': 'BP', 'SHELL PLC': 'Shell', 'HARBOUR ENERGY PLC': 'Harbour Energy', 'NEO NEXT+ ENERGY': 'NEO NEXT+ Energy', 'NEO ENERGY GROUP': 'NEO NEXT+ Energy',
  'TAQA EUROPA B.V.': 'TAQA', 'CNOOC INTERNATIONAL': 'CNOOC', 'TOTALENERGIES UPSTREAM UK LIMITED': 'TotalEnergies', 'EQUINOR ASA': 'Equinor', 'APACHE CORPORATION': 'Apache',
  'ITHACA ENERGY': 'Ithaca Energy', 'ENQUEST PLC': 'EnQuest', 'PERENCO OIL & GAS': 'Perenco', 'SERICA ENERGY': 'Serica Energy', 'DANA PETROLEUM LIMITED': 'Dana Petroleum',
  'CNR INTERNATIONAL': 'CNR International', 'SPIRIT ENERGY': 'Spirit Energy', 'INEOS INDUSTRIES': 'INEOS', 'REPSOL RESOURCES UK': 'Repsol', 'EXXONMOBIL INTERNATIONAL': 'ExxonMobil',
  'CHEVRON CORPORATION': 'Chevron', 'ENI UK LIMITED': 'Eni', 'ADURA ENERGY': 'Adura Energy', 'PRAX GROUP': 'Prax', 'ONE-DYAS': 'ONE-Dyas', 'DNO NORTH SEA': 'DNO', 'CONOCOPHILLIPS': 'ConocoPhillips',
  'WINTERSHALL NOORDZEE': 'Wintershall Noordzee', 'KELLAS MIDSTREAM': 'Kellas Midstream', 'ANASURIA OPERATING COMPANY LIMITED': 'Anasuria Operating Company', 'CENTRICA STORAGE HOLDINGS': 'Centrica Storage',
};
function makeGrouper(licenceRows, extraGroupNames) {
  const legalToGroup = new Map();
  const groups = new Set(extraGroupNames.filter(Boolean).map((g) => g.trim().toUpperCase()));
  for (const l of licenceRows) {
    if (!l.LICORGGRP) continue;
    const grps = l.LICORGGRP.split(/,\s*/).map((g) => g.trim().toUpperCase()).filter(Boolean);
    grps.forEach((g) => groups.add(g));
    if (grps.length === 1 && l.LICORG) {
      for (const o of l.LICORG.split(/,\s*(?=[A-Z0-9])/)) legalToGroup.set(o.replace(/\s*\([A-Z0-9]+\)\s*$/, '').trim().toUpperCase(), grps[0]);
    }
  }
  const groupByKey = new Map();
  for (const g of groups) if (!groupByKey.has(companyKey(g))) groupByKey.set(companyKey(g), g);
  const groupOf = (legal) => {
    if (!legal) return null;
    const u = legal.trim().toUpperCase();
    if (groups.has(u)) return u;
    const key = companyKey(u);
    return legalToGroup.get(u) ?? GROUP_ALIAS[key] ?? groupByKey.get(key) ?? u;
  };
  /** Display name for a legal entity or group */
  const display = (legal) => {
    const g = groupOf(legal);
    if (!g) return null;
    return GROUP_DISPLAY[g] ?? companyName(g.replace(/\b(PLC|LIMITED|LTD|B\.V\.|HOLDINGS|GROUP)\b\.?/g, '').replace(/\s+/g, ' ').trim());
  };
  return { groupOf, display };
}

/**
 * PPRS reports some fields as sub-units: "BRAE-NORTH [Part of BRAE]", "ALISON [CENTRICA]",
 * "RAVENSPURN N[pt.of RAVENSPURN]", "CAISTER [BUNTER]". Fold them onto the field polygon name.
 */
function pprsFieldName(raw, known) {
  const n = raw.trim().toUpperCase();
  if (known.has(n)) return n;
  const m = n.match(/^(.*?)\s*\[\s*(.*?)\s*\]\s*$/);
  if (m) {
    const part = m[2].match(/^(?:PART|PT\.?)\s*OF\s+(.+)$/i);
    if (part && known.has(part[1].trim())) return part[1].trim();
    if (known.has(`${m[1]} ${m[2]}`)) return `${m[1]} ${m[2]}`;
    if (known.has(m[1])) return m[1];
    if (part) return part[1].trim();
    return m[1];
  }
  const paren = n.replace(/\s*\(.*\)\s*$/, '');
  if (known.has(paren)) return paren;
  return n;
}

const yearOf = (s) => (s && /^\d{4}/.test(s) ? Number(s.slice(0, 4)) : null);

// ---------------------------------------------------------------------------

async function main() {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  // ---- Fields (polygons, current licensees & equity) ---------------------
  const [fieldsAll, licRaw, surfaceRaw, subseaRaw] = await Promise.all([
    query('fields', { extra: SIMPLIFY }),
    query('licences', { extra: SIMPLIFY }),
    query('surface'),
    query('subsea', { where: `INF_TYPE IN (${SUBSEA_TYPES.map((t) => `'${t}'`).join(',')})` }),
  ]);
  const fieldsRaw = fieldsAll.filter((f) => f.geometry);
  const fieldNames = new Set(fieldsRaw.map((f) => f.properties.FIELDNAME.trim().toUpperCase()));
  const company = makeGrouper(
    licRaw.map((f) => f.properties),
    [...fieldsRaw.map((f) => f.properties.CURR_OPER), ...surfaceRaw.map((f) => f.properties.REP_GROUP)],
  );

  // ---- Monthly production per field (PPRS) --------------------------------
  const pprsRows = await query('pprs', {
    geometry: false,
    outFields: 'FIELDNAME,FIELDAREA,LOCATION,PERIODYR,PERIODMNTH,OILPRODM3,AGASPROKSM,DGASPROKSM,GASINJVOL,GCONDVOL,WATPRODVOL',
  });
  /** Rows per calendar month – used to detect the last month with (near) complete reporting. */
  const rowsPerMonth = new Map();
  /** field name -> month index -> row */
  const prodByName = new Map();
  const areaByName = new Map();
  for (const r of pprsRows) {
    const y = Number(r.PERIODYR), m = Number(r.PERIODMNTH);
    if (!y || !m) continue;
    const name = pprsFieldName(r.FIELDNAME, fieldNames);
    const idx = monthIndex(y, m);
    rowsPerMonth.set(idx, (rowsPerMonth.get(idx) ?? 0) + 1);
    if (!prodByName.has(name)) prodByName.set(name, new Map());
    if (r.FIELDAREA && !areaByName.has(name)) areaByName.set(name, r.FIELDAREA);
    const byMonth = prodByName.get(name);
    const p = byMonth.get(idx) ?? { y, m, oil: 0, gas: 0, ngl: null, cond: 0, oe: 0, water: 0, gross: 0, inj: 0 };
    p.oil += (r.OILPRODM3 ?? 0) / 1e6; // m³ → MSm³
    p.gross += ((r.AGASPROKSM ?? 0) + (r.DGASPROKSM ?? 0)) / 1e6; // 10³ Sm³ → GSm³
    p.inj += (r.GASINJVOL ?? 0) / 1e6;
    p.cond += (r.GCONDVOL ?? 0) / 1e6;
    p.water += (r.WATPRODVOL ?? 0) / 1e6;
    byMonth.set(idx, p);
  }
  const prodById = new Map();
  for (const [name, byMonth] of prodByName) {
    const arr = [...byMonth.values()].sort((a, b) => a.y - b.y || a.m - b.m);
    for (const p of arr) {
      p.gas = Math.max(0, p.gross - p.inj);
      p.oe = p.oil + p.cond + p.gas;
      delete p.gross;
      delete p.inj;
    }
    prodById.set(name, arr);
  }

  // Cut-off = latest month whose row count is ≥ 80 % of the month three months earlier
  // (operators report with a lag, so the most recent month is usually incomplete).
  const months = [...rowsPerMonth.keys()].sort((a, b) => b - a);
  const latestIdx = months.find((i) => (rowsPerMonth.get(i) ?? 0) >= 0.8 * (rowsPerMonth.get(i - 3) ?? Infinity)) ?? months[0];
  const latest = { y: Math.floor(latestIdx / 12), m: (latestIdx % 12) + 1 };
  const cutoff = `${latest.y}-${String(latest.m).padStart(2, '0')}`;
  log(`production cut-off ${cutoff} (${pprsRows.length} PPRS rows, ${prodById.size} units)`);
  const last12 = (name) => last12Of(prodById.get(name), latestIdx);

  const fieldFeatures = [];
  const fieldInfo = []; // for companies.json
  for (const f of fieldsRaw) {
    const p = f.properties;
    const key = p.FIELDNAME.trim().toUpperCase();
    const id = slug(key);
    // Licensees are legal entities; fold them onto company groups and merge shares.
    const byGroup = new Map();
    const legalEntities = [];
    for (let i = 1; i <= 20; i++) {
      const c = p[i === 1 ? 'CURRLIC' : `CURRLIC${i}`];
      const e = p[i === 1 ? 'EQUITY' : `EQUITY${i}`];
      if (!c) continue;
      const g = company.display(c);
      byGroup.set(g, (byGroup.get(g) ?? 0) + (Number(e) || 0));
      legalEntities.push({ company: companyName(c), share: round(Number(e), 3) ?? 0, group: g });
    }
    const licensees = [...byGroup].map(([name, share]) => ({ company: name, share: round(share, 3) })).sort((a, b) => b.share - a.share);
    const operator = company.display(p.CURR_OPER);
    const prod = prodById.get(key) ?? [];
    const firstProd = prod.find((x) => (x.oe ?? 0) > 0);
    const l12 = last12(key);
    const name = titleCase(key);

    fieldFeatures.push(
      feature(f.geometry, {
        id: `uk-field-${id}`,
        npdid: id,
        kind: 'field',
        country: COUNTRY,
        name,
        status: FIELD_STATUS(p.STATUS),
        rawStatus: titleCase(p.STATUS),
        hc: HC[p.FIELDTYPE] ?? p.FIELDTYPE,
        area: AREA[areaByName.get(key)] ?? areaByName.get(key) ?? null,
        areaKm2: areaKm2(f.geometry),
        operator,
        discoveryYear: yearOf(p.DISC_DATE),
        discoveryWell: p.DISC_WELL?.replace(/\s+/g, ' ').trim() ?? null,
        startYear: yearOf(p.PROD_DATE) ?? firstProd?.y ?? null,
        waterDepth: p.DEPTH_M != null && p.DEPTH_M !== '' ? round(Number(p.DEPTH_M), 0) : null,
        determination: titleCase(p.DET_STATUS),
        oe12: l12.oe,
        oil12: round(l12.oil + l12.cond, 4),
        gas12: l12.gas,
        remainingOe: null,
        recoverableOe: null,
        url: null,
      }),
    );
    fieldInfo.push({ id: `uk-field-${id}`, name, npdid: id, operator, oe12: l12.oe, remainingOe: null, hc: HC[p.FIELDTYPE] ?? p.FIELDTYPE, licensees, monthly: prod });

    await write(`fields/${id}.json`, {
      npdid: id,
      name,
      description: [],
      images: [],
      reserves: null,
      licensees: licensees.map((l) => ({ ...l, sdfi: null })),
      legalEntities,
      operators: [
        ...(p.ORIG_OP && company.display(p.ORIG_OP) !== operator ? [{ company: companyName(p.ORIG_OP), from: yearOf(p.DISC_DATE) ? `${yearOf(p.DISC_DATE)}` : null, to: null }] : []),
        { company: operator, from: null, to: null },
      ],
      statusHistory: [{ status: titleCase(p.STATUS), from: null, to: null }],
      investmentExpected: null,
      production: compactProduction(prod),
    });
  }
  await write('fields.geojson', fc(fieldFeatures));

  // No separate "discoveries" dataset is published for the UKCS
  await write('discoveries.geojson', fc([]));

  // ---- Facilities: surface installations + selected subsea structures ------
  const fieldByKey = new Map(fieldFeatures.map((f) => [f.properties.name.toUpperCase(), f]));
  const fieldKeys = [...fieldByKey.keys()].sort((a, b) => b.length - a.length);
  const fieldCentres = fieldFeatures.map((f) => ({ f, c: labelPoint(f.geometry) }));

  /** Facility → field: by name, else by polygon containment, else nearest field within 10 km. */
  function hostField(name, desc, pt) {
    const txt = `${name ?? ''} ${desc ?? ''}`.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ');
    const byName = fieldKeys.find((k) => new RegExp(`(^| )${k.replace(/[^A-Z0-9 ]/g, ' ')}( |$)`).test(txt));
    if (byName) return fieldByKey.get(byName);
    const inside = fieldFeatures.find((f) => pointInGeometry(pt, f.geometry));
    if (inside) return inside;
    let best = null, bestD = 10;
    for (const { f, c } of fieldCentres) {
      const d = distKm(pt, c);
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  }
  const facilityProps = (p, pt, { category, surface }) => {
    const host = hostField(p.NAME, p.DESCRIPTIO, pt);
    return {
      id: `uk-facility-${p.FEATURE_ID ?? p.GlobalID ?? p.OBJECTID}`,
      kind: 'facility',
      country: COUNTRY,
      name: p.NAME?.trim() || p.DESCRIPTIO?.trim() || p.INF_TYPE,
      type: p.INF_TYPE,
      category,
      phase: p.STATUS,
      active: /ACTIVE|PRECOMMISSIONED/.test(p.STATUS ?? ''),
      surface,
      functions: p.DESCRIPTIO && p.DESCRIPTIO.trim().toUpperCase() !== (p.NAME ?? '').trim().toUpperCase() ? p.DESCRIPTIO.trim() : null,
      processing: surface && /FPSO|TERMINAL/.test(p.INF_TYPE ?? ''),
      belongsTo: host?.properties.name ?? null,
      belongsToKind: host ? 'FIELD' : null,
      belongsToNpdid: host?.properties.npdid ?? null,
      operator: company.display(p.REP_GROUP),
      system: p.PIPE_SYS ?? null,
      startup: iso(p.START_DATE),
      nation: 'United Kingdom',
      url: null,
    };
  };
  const fclFeatures = [
    ...surfaceRaw.filter((f) => f.geometry).map((f) => feature(f.geometry, facilityProps(f.properties, f.geometry.coordinates, { category: SURFACE_CATEGORY(f.properties.INF_TYPE), surface: true }))),
    ...subseaRaw.filter((f) => f.geometry).map((f) => feature(f.geometry, facilityProps(f.properties, f.geometry.coordinates, { category: 'subsea', surface: false }))),
  ];
  await write('facilities.geojson', fc(fclFeatures));

  // ---- Pipelines (hydrocarbon & service lines; umbilicals/risers/rock dumps skipped) ---
  const pplRaw = await query('pipelines', { where: "INF_TYPE='PIPELINE'", extra: { maxAllowableOffset: '0.0006', geometryPrecision: '5' } });
  const pplFeatures = pplRaw
    .filter((f) => f.geometry)
    .map((f) => {
      const p = f.properties;
      const dim = p.DIAMETERMM ? round(p.DIAMETERMM / 25.4, 0) : null;
      return feature(f.geometry, {
        id: `uk-pipeline-${p.FEATURE_ID ?? p.GlobalID ?? p.OBJECTID}`,
        kind: 'pipeline',
        country: COUNTRY,
        name: p.PIPE_NAME?.trim() || p.DESCRIPTIO?.trim() || p.NSTAPIPNO,
        label: dim && dim >= 16 ? p.PIPE_SYS ?? null : null,
        pipelineNo: p.NSTAPIPNO,
        medium: MEDIUM[p.FLUID?.trim()] ?? (p.FLUID && p.FLUID.trim() && !/^(0|N\/A|NO VALUE)$/.test(p.FLUID.trim()) ? titleCase(p.FLUID.trim()) : null),
        phase: PIPE_PHASE[p.STATUS] ?? p.STATUS,
        dimension: dim,
        lengthKm: p.LENGTH_M ? round(p.LENGTH_M / 1000, 1) : null,
        group: p.PIPE_SYS ?? null,
        operator: company.display(p.REP_GROUP),
        startup: p.START_DATE && p.START_DATE > -60000000000 ? iso(p.START_DATE) : null,
        url: null,
      });
    });
  await write('pipelines.geojson', fc(pplFeatures));

  // ---- Wellbores (top-hole positions) --------------------------------------
  const wlbRaw = await query('wells', {
    outFields: 'WELLREGNO,NAME,SPUDDATE,COMPLEDATE,ORIGINTENT,CURRWELLIN,WELLOPSTAT,TARGETFLD,SUBAREAOP,TDMDDEPM,WATDEP_M,FLUIDTYPES,FACILITY,PLATFORM,DEVTYPE,TD_AGE',
  });
  const seenWells = new Map();
  const wlbFeatures = wlbRaw
    .filter((f) => f.geometry && f.properties.WELLREGNO)
    .map((f) => {
      const p = f.properties;
      const reg = p.WELLREGNO.replace(/\s+/g, '');
      let id = slug(reg);
      const n = (seenWells.get(id) ?? 0) + 1;
      seenWells.set(id, n);
      if (n > 1) id += `-${n}`;
      const fluids = (p.FLUIDTYPES ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      const hc = fluids.filter((x) => x !== 'WATER');
      const content = !fluids.length ? null
        : hc.includes('OIL') && hc.includes('GAS') ? 'OIL/GAS'
          : hc.includes('OIL') ? 'OIL'
            : hc.includes('GAS') && hc.includes('CONDENSATE') ? 'GAS/CONDENSATE'
              : hc.includes('GAS') ? 'GAS'
                : hc.includes('CONDENSATE') ? 'GAS/CONDENSATE'
                  : 'WATER';
      const nd = (v) => (v && !/^No Data/i.test(v) ? v : null);
      return feature(f.geometry, {
        id: `uk-wellbore-${id}`,
        kind: 'wellbore',
        country: COUNTRY,
        name: reg,
        alias: nd(p.NAME),
        purpose: (p.CURRWELLIN ?? p.ORIGINTENT ?? '').toUpperCase() || null,
        wellType: (p.ORIGINTENT ?? '').toUpperCase() || null,
        status: p.WELLOPSTAT?.replace('Decomissioned', 'Decommissioned') ?? null,
        content,
        entry: iso(p.SPUDDATE),
        completion: iso(p.COMPLEDATE),
        field: nd(p.TARGETFLD) ? titleCase(p.TARGETFLD) : null,
        operator: company.display(nd(p.SUBAREAOP)),
        totalDepth: p.TDMDDEPM ?? null,
        waterDepth: p.WATDEP_M != null ? round(p.WATDEP_M, 0) : null,
        ageTd: nd(p.TD_AGE),
        rig: nd(p.FACILITY) ?? nd(p.PLATFORM),
        url: null,
      });
    });
  await write('wellbores.geojson', fc(wlbFeatures));

  // ---- Licences (extant production/exploration licences) -------------------
  const seenLic = new Map();
  const licFeatures = licRaw
    .filter((f) => f.geometry)
    .map((f) => {
      const p = f.properties;
      let id = slug(p.LICREF ?? String(p.OBJECTID));
      const n = (seenLic.get(id) ?? 0) + 1;
      seenLic.set(id, n);
      if (n > 1) id += `-${n}`;
      return feature(f.geometry, {
        id: `uk-licence-${id}`,
        kind: 'licence',
        country: COUNTRY,
        name: p.LICREF,
        status: /extant/i.test(p.LICSTATUS ?? '') ? 'ACTIVE' : (p.LICSTATUS ?? '').toUpperCase(),
        licenceType: p.LICTYPE,
        operator: company.display(p.ADMORG),
        operatorGroup: p.LICORGGRP ? p.LICORGGRP.split(/,\s*/).map((g) => company.display(g)).join(', ') : null,
        licensees: p.LICORG ? p.LICORG.split(/,\s*(?=[A-Z0-9])/).map((s) => companyName(s.replace(/\s*\([A-Z0-9]+\)\s*$/, ''))).join(', ') : null,
        blocks: p.BLOCKREF ?? null,
        fields: p.FIELDS ? titleCase(p.FIELDS) : null,
        granted: iso(p.LICSTARTDT),
        validTo: iso(p.LICENDDT),
        round: p.RNDNO ? `${p.RNDTYPE ?? 'Offshore'} licensing round ${p.RNDNO}` : null,
        url: p.URL ?? null,
      });
    });
  await write('licences.geojson', fc(licFeatures));

  // ---- Quadrant grid --------------------------------------------------------
  const quadRaw = await query('quadrants', { extra: { geometryPrecision: '3', maxAllowableOffset: '0.01' } }).catch((e) => (log('quadrants unavailable:', e.message), []));
  await write(
    'quadrants.geojson',
    fc(
      quadRaw
        .filter((f) => f.geometry)
        .map((f) => feature(f.geometry, { name: String(f.properties.QUADRANT ?? f.properties.QUAD_NO ?? f.properties.NAME ?? Object.values(f.properties).find((v) => typeof v === 'string' || typeof v === 'number') ?? '') })),
    ),
  );

  // ---- Field label points (for production bubbles) ------------------------
  await write('fieldpoints.geojson', fieldPoints(fieldFeatures));

  // ---- Companies -----------------------------------------------------------
  await write(
    'companies.json',
    buildCompanies(fieldInfo, {
      cutoff,
      note: 'Equity production = field production × current licence equity (NSTA field data). Historic values use current ownership. Reserves are not published per field in the UK.',
    }),
  );

  // ---- Summary ---------------------------------------------------------------
  const top = fieldFeatures
    .map((f) => f.properties)
    .filter((p) => p.oe12 > 0)
    .sort((a, b) => b.oe12 - a.oe12)
    .slice(0, 15)
    .map((p) => ({ id: p.id, name: p.name, oe12: p.oe12, hc: p.hc }));
  const last12All = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
  for (const name of prodById.keys()) {
    const l = last12(name);
    for (const k in last12All) last12All[k] += l[k];
  }
  for (const k in last12All) last12All[k] = round(last12All[k], 2);
  await write('summary.json', {
    country: COUNTRY,
    name: 'United Kingdom Continental Shelf',
    source: 'North Sea Transition Authority (NSTA) – Open Data / PPRS',
    licence: 'OGL v3',
    fetchedAt: new Date().toISOString(),
    productionCutoff: cutoff,
    counts: {
      fields: fieldFeatures.length,
      producingFields: fieldFeatures.filter((f) => f.properties.status === 'Producing').length,
      facilities: fclFeatures.length,
      activeFacilities: fclFeatures.filter((f) => f.properties.active).length,
      pipelines: pplFeatures.length,
      discoveries: 0,
      wellbores: wlbFeatures.length,
    },
    // Totals include onshore fields reported in PPRS (e.g. Wytch Farm) that have no offshore polygon.
    last12: last12All,
    yearly: yearlyTotals(prodById),
    topFields: top,
  });

  log('done →', OUT);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
