#!/usr/bin/env node
/**
 * Fetches open data for the Norwegian Continental Shelf (NCS) from the
 * Norwegian Offshore Directorate (Sokkeldirektoratet / Sodir) and writes
 * a static, normalised snapshot to public/data/no/.
 *
 * Sources (licence: Norwegian Licence for Open Government Data, NLOD 2.0):
 *   - ArcGIS FeatureServer: https://factmaps.sodir.no/api/rest/services/DataService/Data/FeatureServer
 *   - FactPages CSV:       https://factpages.sodir.no/
 *
 * Usage: npm run fetch:no
 */
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const FS = 'https://factmaps.sodir.no/api/rest/services/DataService/Data/FeatureServer';
const FACTPAGES_CSV = (table) =>
  `https://factpages.sodir.no/public?/Factpages/external/tableview/${table}&rs:Command=Render&rc:Toolbar=false&rc:Parameters=f&rs:Format=CSV&Top100=false&IpAddress=not_used&CultureCode=en`;

const OUT = path.resolve('public/data/no');
const PAGE = 2000;

const log = (...a) => console.log('[sodir]', ...a);

async function getJson(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (j.error) throw new Error(JSON.stringify(j.error));
      return j;
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await new Promise((res) => setTimeout(res, 1000 * i));
    }
  }
}

/** Query a layer/table, paginating. Returns GeoJSON features (or attribute rows for tables). */
async function query(layerId, { outFields = '*', where = '1=1', geometry = true, extra = {} } = {}) {
  const all = [];
  for (let offset = 0; ; offset += PAGE) {
    const params = new URLSearchParams({
      where,
      outFields,
      returnGeometry: String(geometry),
      resultOffset: String(offset),
      resultRecordCount: String(PAGE),
      orderByFields: 'OBJECTID',
      f: geometry ? 'geojson' : 'json',
      ...extra,
    });
    const j = await getJson(`${FS}/${layerId}/query?${params}`);
    const feats = geometry ? j.features : j.features.map((f) => f.attributes);
    all.push(...feats);
    const more = geometry ? j.properties?.exceededTransferLimit ?? feats.length === PAGE : j.exceededTransferLimit;
    if (!more || feats.length === 0) break;
  }
  log(`layer ${layerId}: ${all.length} records`);
  return all;
}

async function getCsv(table) {
  const r = await fetch(FACTPAGES_CSV(table));
  if (!r.ok) throw new Error(`CSV ${table}: HTTP ${r.status}`);
  const text = (await r.text()).replace(/^﻿/, '');
  const rows = parseCsv(text);
  const [head, ...body] = rows;
  log(`csv ${table}: ${body.length} rows`);
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const iso = (ms) => (ms == null ? null : new Date(ms).toISOString().slice(0, 10));
const num = (v) => (v == null || v === '' ? null : Number(v));
const round = (v, d = 3) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
const titleCase = (s) =>
  s == null ? null : s.toLowerCase().replace(/(^|[\s\-/(])([a-zæøå])/g, (m, p, c) => p + c.toUpperCase());

/** Round coordinates to ~1 m to keep files small. */
function roundCoords(c) {
  return typeof c[0] === 'number' ? [round(c[0], 5), round(c[1], 5)] : c.map(roundCoords);
}
const feature = (geometry, properties) => ({
  type: 'Feature',
  geometry: geometry && { ...geometry, coordinates: roundCoords(geometry.coordinates) },
  properties,
});
const fc = (features) => ({ type: 'FeatureCollection', features });

/** Simplifies polygons server side (~30 m) */
const SIMPLIFY = { maxAllowableOffset: '0.0003', geometryPrecision: '5' };

async function write(file, data) {
  const p = path.join(OUT, file);
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, JSON.stringify(data));
}

// ---------------------------------------------------------------------------

async function main() {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  // ---- Monthly production per field / discovery --------------------------
  const prodRows = await getCsv('field_production_monthly');
  /** npdid -> [{y,m,oil,gas,ngl,cond,oe,water}] */
  const prodById = new Map();
  for (const r of prodRows) {
    const id = r.prfNpdidInformationCarrier;
    if (!prodById.has(id)) prodById.set(id, []);
    prodById.get(id).push({
      y: +r.prfYear,
      m: +r.prfMonth,
      oil: num(r.prfPrdOilNetMillSm3),
      gas: num(r.prfPrdGasNetBillSm3),
      ngl: num(r.prfPrdNGLNetMillSm3),
      cond: num(r.prfPrdCondensateNetMillSm3),
      oe: num(r.prfPrdOeNetMillSm3),
      water: num(r.prfPrdProducedWaterInFieldMillSm3),
    });
  }
  for (const arr of prodById.values()) arr.sort((a, b) => a.y - b.y || a.m - b.m);

  // Latest month available across the shelf = data cut-off
  let latest = { y: 0, m: 0 };
  for (const r of prodRows) {
    const y = +r.prfYear, m = +r.prfMonth;
    if (y > latest.y || (y === latest.y && m > latest.m)) latest = { y, m };
  }
  const monthIndex = (y, m) => y * 12 + (m - 1);
  const latestIdx = monthIndex(latest.y, latest.m);

  function last12(id) {
    const arr = prodById.get(String(id)) ?? [];
    const s = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
    for (const p of arr) {
      if (latestIdx - monthIndex(p.y, p.m) < 12) for (const k in s) s[k] += p[k] ?? 0;
    }
    for (const k in s) s[k] = round(s[k], 4);
    return s;
  }

  // ---- Fields --------------------------------------------------------------
  const [fieldsRaw, reserves, descriptions, images, licensees, investments, statusHst, operatorHst] = await Promise.all([
    query(7100, { extra: SIMPLIFY }),
    query(7113, { geometry: false }),
    query(7102, { geometry: false, where: "fldCultureCode='en'" }),
    query(7106, { geometry: false }),
    query(7108, { geometry: false, where: 'fldLicenseeTo IS NULL' }),
    query(7107, { geometry: false }),
    query(7101, { geometry: false }),
    query(7110, { geometry: false }),
  ]);

  const group = (rows, key) => {
    const m = new Map();
    for (const r of rows) {
      const k = String(r[key]);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    return m;
  };
  const reservesBy = group(reserves, 'fldNpdidField');
  const descBy = group(descriptions, 'fldNpdidField');
  const imgBy = group(images, 'fldNpdidField');
  const licBy = group(licensees, 'fldNpdidField');
  const invBy = group(investments, 'fldNpdidField');
  const statusBy = group(statusHst, 'fldNpdidField');
  const operBy = group(operatorHst, 'fldNpdidField');

  const fieldFeatures = [];
  for (const f of fieldsRaw) {
    const p = f.properties;
    const id = String(p.fldNpdidField);
    const res = (reservesBy.get(id) ?? []).sort((a, b) => (b.fldVersion ?? 0) - (a.fldVersion ?? 0))[0];
    const statusRows = (statusBy.get(id) ?? []).sort((a, b) => (a.fldStatusFromDate ?? 0) - (b.fldStatusFromDate ?? 0));
    const startRow = statusRows.find((r) => /producing/i.test(r.fldStatus ?? ''));
    const prod = prodById.get(id) ?? [];
    const firstProd = prod.find((x) => (x.oe ?? 0) > 0);
    const l12 = last12(id);

    fieldFeatures.push(
      feature(f.geometry, {
        id: `no-field-${id}`,
        npdid: Number(id),
        kind: 'field',
        country: 'NO',
        name: titleCase(p.fldName),
        status: p.fldCurrentActivitySatus,
        hc: p.fldHcType,
        area: p.fldMainArea,
        operator: p.cmpLongName,
        discoveryYear: p.fldDiscoveryYear,
        discoveryWell: p.wlbName,
        supplyBase: p.fldMainSupplyBase,
        startYear: firstProd?.y ?? (startRow ? new Date(startRow.fldStatusFromDate).getUTCFullYear() : null),
        oe12: l12.oe,
        oil12: round(l12.oil + l12.cond + l12.ngl, 4),
        gas12: l12.gas,
        remainingOe: res ? round(res.fldRemainingOE) : null,
        recoverableOe: res ? round(res.fldRecoverableOE) : null,
        url: p.fldFactPageUrl,
      }),
    );

    // detail file (lazy loaded when the field is clicked)
    await write(`fields/${id}.json`, {
      npdid: Number(id),
      name: titleCase(p.fldName),
      description: (descBy.get(id) ?? []).map((d) => ({ heading: d.fldDescriptionHeading, text: d.fldDescriptionText })),
      images: (imgBy.get(id) ?? []).map((i) => ({ url: i.fldImageUrl, title: i.fldImageTitle, thumb: i.fldThumbnail })),
      reserves: res && {
        asOf: iso(res.fldDateOffResEstDisplay),
        recoverable: { oil: res.fldRecoverableOil, gas: res.fldRecoverableGas, ngl: res.fldRecoverableNGL, cond: res.fldRecoverableCondensate, oe: res.fldRecoverableOE },
        remaining: { oil: res.fldRemainingOil, gas: res.fldRemainingGas, ngl: res.fldRemainingNGL, cond: res.fldRemainingCondensate, oe: res.fldRemainingOE },
        inPlace: { oil: res.fldInplaceOil, assLiquid: res.fldInplaceAssLiquid, assGas: res.fldInplaceAssGas, freeGas: res.fldInplaceFreeGas },
      },
      licensees: (licBy.get(id) ?? [])
        .map((l) => ({ company: l.cmpLongName, share: l.fldCompanyShare, sdfi: l.fldSdfiShare }))
        .sort((a, b) => b.share - a.share),
      operators: (operBy.get(id) ?? [])
        .map((o) => ({ company: o.cmpLongName, from: iso(o.fldOperatorFrom), to: iso(o.fldOperatorTo) }))
        .sort((a, b) => (a.from ?? '').localeCompare(b.from ?? '')),
      statusHistory: statusRows.map((s) => ({ status: s.fldStatus, from: iso(s.fldStatusFromDate), to: iso(s.fldStatusToDate) })),
      investmentExpected: invBy.get(id)?.[0] ? { millNok: invBy.get(id)[0].fldInvestmentExpected, fixYear: invBy.get(id)[0].fldInvExpFixYear } : null,
      production: compactProduction(prod),
    });
  }
  await write('fields.geojson', fc(fieldFeatures));

  // ---- Discoveries (not yet fields) ---------------------------------------
  const discRaw = await query(7000, { extra: SIMPLIFY });
  const discRes = group(await query(7008, { geometry: false }), 'dscNpdidDiscovery');
  const discFeatures = discRaw
    .filter((f) => f.geometry)
    .map((f) => {
      const p = f.properties;
      const r = discRes.get(String(p.dscNpdidDiscovery))?.[0];
      return feature(f.geometry, {
        id: `no-discovery-${p.dscNpdidDiscovery}`,
        npdid: p.dscNpdidDiscovery,
        kind: 'discovery',
        country: 'NO',
        name: p.dscName,
        status: p.dscCurrentActivityStatus,
        hc: p.dscHcType,
        area: p.nmaName,
        operator: p.cmpLongName,
        discoveryYear: p.dscDiscoveryYear,
        discoveryWell: p.wlbName,
        field: titleCase(p.fldName),
        fieldNpdid: p.fldNpdidField,
        recoverableOe: r ? round(r.dscRecoverableOe) : null,
        url: p.dscFactPageUrl,
      });
    });
  await write('discoveries.geojson', fc(discFeatures));

  // ---- Facilities ----------------------------------------------------------
  const [fclRaw, fclFunctions] = await Promise.all([query(6000), query(6001, { geometry: false })]);
  const fnBy = group(fclFunctions, 'fclNpdidFacility');
  // Moveable units (drilling rigs, supply/dive vessels) have no meaningful fixed position → skip
  const fclFeatures = fclRaw
    .filter((f) => f.geometry && f.properties.fclFixedOrMoveable !== 'MOVEABLE')
    .map((f) => {
      const p = f.properties;
      return feature(f.geometry, {
        id: `no-facility-${p.fclNpdidFacility}`,
        npdid: p.fclNpdidFacility,
        kind: 'facility',
        country: 'NO',
        name: p.fclName,
        type: p.fclKind,
        category: facilityCategory(p.fclKind),
        phase: p.fclPhase,
        active: /IN SERVICE|INSTALLATION|FABRICATION|FUTURE/.test(p.fclPhase ?? ''),
        surface: p.fclSurface === 'Y',
        fixed: p.fclFixedOrMoveable,
        functions: (fnBy.get(String(p.fclNpdidFacility)) ?? []).map((x) => x.fclFunctionName).join(', ') || p.fclFunctions,
        processing: /PROCESSING/i.test((fnBy.get(String(p.fclNpdidFacility)) ?? []).map((x) => x.fclFunctionName).join(' ') || p.fclFunctions || ''),
        belongsTo: p.fclBelongsToName,
        belongsToKind: p.fclBelongsToKind,
        belongsToNpdid: p.fclNpdidBelongsTo,
        operator: p.fclCurrentOperatorName,
        waterDepth: p.fclWaterDepth,
        startup: iso(p.fclStartupDate),
        designLifetime: p.fclDesignLifetime,
        nation: p.fclNationName,
        url: p.fclFactPageUrl,
      });
    });
  await write('facilities.geojson', fc(fclFeatures));

  // ---- Pipelines -----------------------------------------------------------
  const pplRaw = await query(6100, { extra: { geometryPrecision: '5' } });
  const pplFeatures = pplRaw
    .filter((f) => f.geometry)
    .map((f) => {
      const p = f.properties;
      return feature(f.geometry, {
        id: `no-pipeline-${p.pplNpdidPipeline}`,
        npdid: p.pplNpdidPipeline,
        kind: 'pipeline',
        country: 'NO',
        name: p.pplName,
        label: p.pplMapLabel,
        medium: p.pplMedium,
        phase: p.pplCurrentPhase,
        from: p.fclNameFrom,
        to: p.fclNameTo,
        dimension: p.pplDimension,
        waterDepth: p.pplWaterDepth,
        group: p.pplMainGroupingName,
        belongsTo: p.pplBelongsToName,
        operator: p.cmpLongName,
        url: p.pplFactPageUrl,
      });
    });
  await write('pipelines.geojson', fc(pplFeatures));

  // ---- Wellbores (points; trimmed attributes) ------------------------------
  const wlbRaw = await query(5000, {
    outFields: [
      'wlbWellboreName', 'wlbNpdidWellbore', 'wlbPurpose', 'wlbStatus', 'wlbContent', 'wlbWellType',
      'wlbEntryDate', 'wlbCompletionDate', 'wlbField', 'wlbDiscovery', 'wlbDrillingOperator',
      'wlbTotalDepth', 'wlbWaterDepth', 'wlbFormationAtTd', 'wlbAgeAtTd', 'wlbDrillingFacility', 'wlbFactPageUrl',
    ].join(','),
  });
  const wlbFeatures = wlbRaw
    .filter((f) => f.geometry)
    .map((f) => {
      const p = f.properties;
      return feature(f.geometry, {
        id: `no-wellbore-${p.wlbNpdidWellbore}`,
        npdid: p.wlbNpdidWellbore,
        kind: 'wellbore',
        country: 'NO',
        name: p.wlbWellboreName,
        purpose: p.wlbPurpose,
        wellType: p.wlbWellType,
        status: p.wlbStatus,
        content: p.wlbContent,
        entry: iso(p.wlbEntryDate),
        completion: iso(p.wlbCompletionDate),
        field: p.wlbField,
        discovery: p.wlbDiscovery,
        operator: p.wlbDrillingOperator,
        totalDepth: p.wlbTotalDepth,
        waterDepth: p.wlbWaterDepth,
        formationTd: p.wlbFormationAtTd,
        ageTd: p.wlbAgeAtTd,
        rig: p.wlbDrillingFacility,
        url: p.wlbFactPageUrl,
      });
    });
  await write('wellbores.geojson', fc(wlbFeatures));

  // ---- Production licences (current) ---------------------------------------
  const licRaw = await query(3000, {
    outFields: 'prlName,prlNpdidLicence,prlActive,prlCurrentArea,prlDateGranted,prlDateValidTo,cmpLongName,prlLicensingActivityName,prlFactPageUrl,prlStatus,prlPhaseCurrent',
    extra: SIMPLIFY,
  }).catch(async () => query(3000, { extra: SIMPLIFY }));
  const licFeatures = licRaw
    .filter((f) => f.geometry && (f.properties.prlStatus ?? f.properties.prlActive) === 'ACTIVE')
    .map((f) => {
      const p = f.properties;
      return feature(f.geometry, {
        id: `no-licence-${p.prlNpdidLicence}`,
        npdid: p.prlNpdidLicence,
        kind: 'licence',
        country: 'NO',
        name: `PL ${p.prlName}`,
        status: p.prlStatus ?? p.prlActive,
        operator: p.cmpLongName,
        granted: iso(p.prlDateGranted),
        validTo: iso(p.prlDateValidTo),
        round: p.prlLicensingActivityName,
        url: p.prlFactPageUrl,
      });
    });
  await write('licences.geojson', fc(licFeatures));

  // ---- Blocks / quadrants grid --------------------------------------------
  const quadRaw = await query(1002, { extra: { geometryPrecision: '3', maxAllowableOffset: '0.01' } });
  await write(
    'quadrants.geojson',
    fc(quadRaw.filter((f) => f.geometry).map((f) => feature(f.geometry, { name: f.properties.qadName ?? '' }))),
  );

  // ---- Field label points (for production bubbles) ------------------------
  await write(
    'fieldpoints.geojson',
    fc(
      fieldFeatures
        .filter((f) => f.geometry)
        .map((f) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: roundCoords(labelPoint(f.geometry)) },
          properties: {
            id: f.properties.id,
            name: f.properties.name,
            hc: f.properties.hc,
            status: f.properties.status,
            oe12: f.properties.oe12,
            operator: f.properties.operator,
          },
        })),
    ),
  );

  // ---- Companies (equity & operated production) ----------------------------
  // Equity production = Σ field production × current licence share. Historic series
  // are approximated with today's ownership (ownership changes over time are ignored).
  const companies = new Map();
  const co = (name) => {
    if (!companies.has(name)) {
      companies.set(name, {
        name,
        short: shortName(name),
        equity12: 0,
        operated12: 0,
        remainingNet: 0,
        fields: [],
        yearly: new Map(),
      });
    }
    return companies.get(name);
  };
  for (const f of fieldFeatures) {
    const p = f.properties;
    const id = String(p.npdid);
    const lic = licBy.get(id) ?? [];
    const yearlyField = new Map();
    for (const x of prodById.get(id) ?? []) yearlyField.set(x.y, (yearlyField.get(x.y) ?? 0) + (x.oe ?? 0));
    for (const l of lic) {
      const c = co(l.cmpLongName);
      const share = (l.fldCompanyShare ?? 0) / 100;
      c.equity12 += p.oe12 * share;
      c.remainingNet += (p.remainingOe ?? 0) * share;
      c.fields.push({ id: p.id, name: p.name, share: round(l.fldCompanyShare, 3), operator: p.operator === l.cmpLongName, oe12: p.oe12, hc: p.hc });
      for (const [y, v] of yearlyField) c.yearly.set(y, (c.yearly.get(y) ?? 0) + v * share);
    }
    if (p.operator) co(p.operator).operated12 += p.oe12;
  }
  const companyList = [...companies.values()]
    .map((c) => ({
      ...c,
      id: slug(c.name),
      equity12: round(c.equity12, 4),
      operated12: round(c.operated12, 4),
      remainingNet: round(c.remainingNet, 3),
      operatedFields: c.fields.filter((x) => x.operator).length,
      fields: c.fields.sort((a, b) => b.oe12 * b.share - a.oe12 * a.share),
      yearly: [...c.yearly.entries()].sort((a, b) => a[0] - b[0]).map(([y, v]) => ({ y, oe: round(v, 4) })),
    }))
    .sort((a, b) => b.equity12 - a.equity12);
  await write('companies.json', {
    cutoff: `${latest.y}-${String(latest.m).padStart(2, '0')}`,
    note: 'Equity production = field production × current licence share. Historic values use current ownership.',
    companies: companyList,
  });

  // ---- Shelf-wide summary ---------------------------------------------------
  const yearly = new Map();
  for (const arr of prodById.values()) {
    for (const p of arr) {
      if (!yearly.has(p.y)) yearly.set(p.y, { y: p.y, oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0, months: new Set() });
      const s = yearly.get(p.y);
      for (const k of ['oil', 'gas', 'ngl', 'cond', 'oe']) s[k] += p[k] ?? 0;
      s.months.add(p.m);
    }
  }
  const top = fieldFeatures
    .map((f) => f.properties)
    .filter((p) => p.oe12 > 0)
    .sort((a, b) => b.oe12 - a.oe12)
    .slice(0, 15)
    .map((p) => ({ id: p.id, name: p.name, oe12: p.oe12, hc: p.hc }));
  await write('summary.json', {
    country: 'NO',
    name: 'Norwegian Continental Shelf',
    source: 'Norwegian Offshore Directorate (Sodir) – FactPages / FactMaps',
    licence: 'NLOD 2.0',
    fetchedAt: new Date().toISOString(),
    productionCutoff: `${latest.y}-${String(latest.m).padStart(2, '0')}`,
    counts: {
      fields: fieldFeatures.length,
      producingFields: fieldFeatures.filter((f) => f.properties.status === 'Producing').length,
      facilities: fclFeatures.length,
      activeFacilities: fclFeatures.filter((f) => f.properties.active).length,
      pipelines: pplFeatures.length,
      discoveries: discFeatures.length,
      wellbores: wlbFeatures.length,
    },
    last12: (() => {
      const s = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
      for (const f of fieldFeatures) {
        const id = String(f.properties.npdid);
        const l = last12(id);
        for (const k in s) s[k] += l[k];
      }
      for (const k in s) s[k] = round(s[k], 2);
      return s;
    })(),
    yearly: [...yearly.values()]
      .sort((a, b) => a.y - b.y)
      .map(({ months, ...s }) => ({ ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'y' ? v : round(v, 3)])), partial: months.size < 12, months: months.size })),
    topFields: top,
  });

  log('done →', OUT);
}

function shortName(n = '') {
  return n
    .replace(/\b(Norge|Norway|Norsk|Skandinavia|Energy|Upstream|Exploration|Petroleum|E&P|EP)\b/gi, ' ')
    .replace(/\b(AS|ASA|A\/S|AB|Ltd|Limited|GmbH|plc)\b\.?/gi, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || n;
}
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Point inside the largest polygon (centroid of its outer ring, nudged inside if needed). */
function labelPoint(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let best = null, bestA = -1;
  for (const poly of polys) {
    const a = Math.abs(ringArea(poly[0]));
    if (a > bestA) { bestA = a; best = poly; }
  }
  const ring = best[0];
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * f;
    y += (ring[j][1] + ring[i][1]) * f;
    a += f;
  }
  const c = a ? [x / (3 * a), y / (3 * a)] : ring[0];
  if (pointInRing(c, ring)) return c;
  // fallback: middle vertex pair midpoint that lies inside
  for (let i = 0; i < ring.length; i++) {
    const k = (i + Math.floor(ring.length / 2)) % ring.length;
    const m = [(ring[i][0] + ring[k][0]) / 2, (ring[i][1] + ring[k][1]) / 2];
    if (pointInRing(m, ring)) return m;
  }
  return ring[0];
}
function ringArea(r) {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return s / 2;
}
function pointInRing([x, y], r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Store production as column arrays to keep detail files small. */
function compactProduction(arr) {
  if (!arr.length) return null;
  const cols = { t: [], oil: [], gas: [], ngl: [], cond: [], oe: [], water: [] };
  for (const p of arr) {
    cols.t.push(`${p.y}-${String(p.m).padStart(2, '0')}`);
    for (const k of ['oil', 'gas', 'ngl', 'cond', 'oe', 'water']) cols[k].push(round(p[k], 5));
  }
  return cols;
}

function facilityCategory(kind = '') {
  const k = kind.toUpperCase();
  if (/FPSO|FSU|VESSEL|MOPUSTOR/.test(k)) return 'ship';
  if (/SPAR|SEMISUB|TLP/.test(k)) return 'floater';
  if (/JACKET|CONDEEP|CONCRETE|MONOTOWER|JACK-UP|DORIS/.test(k)) return 'fixed';
  if (/TEMPLATE|SUBSEA/.test(k)) return 'subsea';
  if (/ONSHORE/.test(k)) return 'onshore';
  if (/LANDFALL/.test(k)) return 'landfall';
  if (/LOADING/.test(k)) return 'loading';
  if (/WIND/.test(k)) return 'wind';
  return 'other';
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
