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
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  arcgisQuery, areaKm2, buildCompanies, compactProduction, facilityCategory, fc, feature, fieldPoints, group, iso, last12Of,
  makeLog, monthIndex, num, parseCsv, round, titleCase, writer, yearlyTotals,
} from './lib.mjs';

const FS = 'https://factmaps.sodir.no/api/rest/services/DataService/Data/FeatureServer';
const FACTPAGES_CSV = (table) =>
  `https://factpages.sodir.no/public?/Factpages/external/tableview/${table}&rs:Command=Render&rc:Toolbar=false&rc:Parameters=f&rs:Format=CSV&Top100=false&IpAddress=not_used&CultureCode=en`;

const OUT = path.resolve('public/data/no');
const log = makeLog('sodir');
const write = writer(OUT);

/** Query a Sodir layer/table, paginating. Returns GeoJSON features (or attribute rows for tables). */
const query = (layerId, opts = {}) => arcgisQuery(`${FS}/${layerId}`, { ...opts, log });

async function getCsv(table) {
  const r = await fetch(FACTPAGES_CSV(table));
  if (!r.ok) throw new Error(`CSV ${table}: HTTP ${r.status}`);
  const text = (await r.text()).replace(/^\uFEFF/, '');
  const rows = parseCsv(text);
  const [head, ...body] = rows;
  log(`csv ${table}: ${body.length} rows`);
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

/** Simplifies polygons server side (~30 m) */
const SIMPLIFY = { maxAllowableOffset: '0.0003', geometryPrecision: '5' };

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
  const latestIdx = monthIndex(latest.y, latest.m);
  const last12 = (id) => last12Of(prodById.get(String(id)), latestIdx);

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
        areaKm2: areaKm2(f.geometry),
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
  await write('fieldpoints.geojson', fieldPoints(fieldFeatures));

  // ---- Companies (equity & operated production) ----------------------------
  // Equity production = Σ field production × current licence share. Historic series
  // are approximated with today's ownership (ownership changes over time are ignored).
  await write(
    'companies.json',
    buildCompanies(
      fieldFeatures.map(({ properties: p }) => ({
        ...p,
        licensees: (licBy.get(String(p.npdid)) ?? []).map((l) => ({ company: l.cmpLongName, share: l.fldCompanyShare })),
        monthly: prodById.get(String(p.npdid)),
      })),
      {
        cutoff: `${latest.y}-${String(latest.m).padStart(2, '0')}`,
        note: 'Equity production = field production × current licence share. Historic values use current ownership.',
      },
    ),
  );

  // ---- Shelf-wide summary ---------------------------------------------------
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
    yearly: yearlyTotals(prodById),
    topFields: top,
  });

  log('done →', OUT);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
