#!/usr/bin/env node
/**
 * Builds an annual country-level oil and gas production/consumption snapshot.
 * Values are energy-equivalent TWh/year from Our World in Data's fossil fuels dataset.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { makeLog, parseCsv, round } from './lib.mjs';

const OUT = path.resolve('public/data/countries.json');
const log = makeLog('countries');
const SERIES = [
  ['oil', 'production', 'oilProductionTwh', 'oilProductionYear'],
  ['oil', 'consumption', 'oilConsumptionTwh', 'oilConsumptionYear'],
  ['gas', 'production', 'gasProductionTwh', 'gasProductionYear'],
  ['gas', 'consumption', 'gasConsumptionTwh', 'gasConsumptionYear'],
];

async function fetchSeries(fuel, metric, valueKey, yearKey) {
  const url = `https://ourworldindata.org/grapher/fossil-fuels.csv?fuel=${fuel}&metric=${metric}&per_capita=total`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const rows = parseCsv(await response.text());
  const header = rows.shift();
  const entityIndex = header.indexOf('Entity');
  const codeIndex = header.indexOf('Code');
  const yearIndex = header.indexOf('Year');
  const valueIndex = header.findIndex((column) => column.toLowerCase() === fuel);
  if ([entityIndex, codeIndex, yearIndex, valueIndex].some((index) => index < 0)) {
    throw new Error(`${url}: unexpected CSV columns`);
  }

  const latest = new Map();
  for (const row of rows) {
    const [name, code, yearText, valueText] = [row[entityIndex], row[codeIndex], row[yearIndex], row[valueIndex]];
    const year = Number(yearText);
    const value = Number(valueText);
    if (!/^[A-Z]{3}$/.test(code ?? '') || !Number.isInteger(year) || !Number.isFinite(value)) continue;
    const prev = latest.get(code);
    if (!prev || year > prev.year) latest.set(code, { name, year, value: round(value, 3) });
  }
  log(`${fuel} ${metric}: ${latest.size} countries, latest year ${Math.max(...[...latest.values()].map((x) => x.year))}`);
  return { valueKey, yearKey, latest };
}

async function main() {
  const series = await Promise.all(SERIES.map(([fuel, metric, valueKey, yearKey]) => fetchSeries(fuel, metric, valueKey, yearKey)));
  const countries = new Map();
  for (const { valueKey, yearKey, latest } of series) {
    for (const [code, row] of latest) {
      if (!countries.has(code)) countries.set(code, { code, name: row.name });
      const country = countries.get(code);
      if (row.year > (country[yearKey] ?? 0)) {
        country[yearKey] = row.year;
        country[valueKey] = row.value;
      }
    }
  }
  const snapshot = {
    source: 'Energy Institute Statistical Review of World Energy (2026), extended with U.S. EIA data and processed by Our World in Data',
    sourceUrl: 'https://ourworldindata.org/fossil-fuels',
    licence: 'CC BY 4.0 (Our World in Data); original sources credited by OWID',
    fetchedAt: new Date().toISOString(),
    unit: 'TWh/year',
    note: 'Latest available annual values. Reference years can differ by country and by series; oil and gas are energy-equivalent totals, not physical volumes.',
    countries: [...countries.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(snapshot));
  log(`wrote ${snapshot.countries.length} countries → ${OUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
