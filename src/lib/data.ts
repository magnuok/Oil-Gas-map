import { DATA_BASE } from '../config/regions';
import type { CompaniesFile, CountriesFile, CountryOutlineProps, DataManifest, FieldDetail, HistoryFile, Summary, TradeFile } from '../types';

const cache = new Map<string, Promise<unknown>>();

function getJson<T>(url: string): Promise<T> {
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url, { cache: 'no-cache' }).then((r) => {
        if (!r.ok) throw new Error(`${url}: ${r.status}`);
        return r.json();
      }),
    );
  }
  return cache.get(url) as Promise<T>;
}

/** Forget cached files (all, or those under `${DATA_BASE}/<prefix>`) after a snapshot was rebuilt. */
export function invalidateData(prefix?: string) {
  if (!prefix) return cache.clear();
  const start = `${DATA_BASE}/${prefix}`;
  for (const url of [...cache.keys()]) if (url.startsWith(start)) cache.delete(url);
}

export const dataUrl = (region: string, file: string) => `${DATA_BASE}/${region}/${file}`;

export const loadSummary = (region: string) => getJson<Summary>(dataUrl(region, 'summary.json'));
export const loadFieldDetail = (region: string, npdid: number | string) => getJson<FieldDetail>(dataUrl(region, `fields/${npdid}.json`));
export const loadGeojson = (region: string, name: string) =>
  getJson<GeoJSON.FeatureCollection>(dataUrl(region, `${name}.geojson`));
export const loadCompanies = (region: string) => getJson<CompaniesFile>(dataUrl(region, 'companies.json'));
export const loadCountries = () => getJson<CountriesFile>(`${DATA_BASE}/countries.json`);
export const loadCountryOutlines = () =>
  getJson<GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, CountryOutlineProps>>(`${DATA_BASE}/countries.geojson`);
export const loadTrade = () => getJson<TradeFile>(`${DATA_BASE}/trade.json`);
export const loadHistory = () => getJson<HistoryFile>(`${DATA_BASE}/history.json`);
/** Always fetched fresh – it is the one file that tells how old everything else is. */
export const loadManifest = () =>
  fetch(`${DATA_BASE}/manifest.json`, { cache: 'no-store' }).then((r) => (r.ok ? (r.json() as Promise<DataManifest>) : null)).catch(() => null);

/** Same slug as scripts/fetch-sodir.mjs → company id */
export const companySlug = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
