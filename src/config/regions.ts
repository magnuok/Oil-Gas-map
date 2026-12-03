/**
 * Regions (data "zones"). Each region is backed by a static data snapshot in
 * public/data/<id>/ produced by a fetch script in scripts/. All regions share
 * the same normalised schema (see src/types.ts), so adding a new country is a
 * matter of writing a new fetch script that outputs the same files.
 *
 * Regions are grouped by continent in the picker; several regions can be shown
 * together. The GEM-backed regions are defined by country lists in scripts/gem-regions.mjs.
 */
export type RegionGroup = 'Europe' | 'Middle East' | 'Russia & Caspian' | 'Africa' | 'Americas' | 'Asia-Pacific';

export interface Region {
  id: string;
  name: string;
  /** Continent/area used to group regions in the picker */
  group: RegionGroup;
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
  available: boolean;
  source?: string;
  /** Short attribution shown on the map */
  sourceShort?: string;
  sourceUrl?: string;
  licence?: string;
}

const GEM = {
  source: 'Global Energy Monitor (GOGET / GOIT / GGIT) & OOGPs platforms',
  sourceShort: 'Global Energy Monitor',
  sourceUrl: 'https://globalenergymonitor.org/',
  licence: 'CC BY 4.0',
} as const;

export const REGION_GROUPS: RegionGroup[] = ['Europe', 'Middle East', 'Russia & Caspian', 'Africa', 'Americas', 'Asia-Pacific'];

export const REGIONS: Region[] = [
  {
    id: 'no',
    name: 'Norway – Norwegian Continental Shelf',
    group: 'Europe',
    bbox: [1.5, 56, 32, 74.5],
    available: true,
    source: 'Norwegian Offshore Directorate (Sodir)',
    sourceShort: 'Sodir',
    sourceUrl: 'https://factpages.sodir.no/',
    licence: 'NLOD 2.0',
  },
  {
    id: 'uk',
    name: 'United Kingdom – UKCS',
    group: 'Europe',
    bbox: [-9, 49.5, 3.5, 62],
    available: true,
    source: 'North Sea Transition Authority (NSTA)',
    sourceShort: 'NSTA',
    sourceUrl: 'https://opendata-nstauthority.hub.arcgis.com/',
    licence: 'OGL v3',
  },
  { id: 'eu', name: 'Rest of Europe', group: 'Europe', bbox: [-10, 35, 42, 71], available: true, ...GEM },
  {
    id: 'dk',
    name: 'Denmark',
    group: 'Europe',
    bbox: [3.2, 54.9, 9.5, 57.6],
    available: true,
    source: 'Danish Energy Agency (Energistyrelsen)',
    sourceShort: 'Danish Energy Agency',
    sourceUrl: 'https://ens.dk/en/energy-sources/oil-and-gas-related-data',
    licence: 'open data',
  },
  { id: 'nl', name: 'Netherlands', group: 'Europe', bbox: [2.5, 51, 7.5, 56], available: false, source: 'NLOG / TNO' },
  { id: 'me', name: 'Middle East', group: 'Middle East', bbox: [34, 12, 64, 40], available: true, ...GEM },
  { id: 'cis', name: 'Russia & Caspian', group: 'Russia & Caspian', bbox: [27, 36, 180, 78], available: true, ...GEM },
  { id: 'af', name: 'Africa', group: 'Africa', bbox: [-20, -36, 52, 38], available: true, ...GEM },
  { id: 'ca', name: 'Canada', group: 'Americas', bbox: [-141, 42, -52, 76], available: true, ...GEM },
  { id: 'us', name: 'United States (excl. federal Gulf)', group: 'Americas', bbox: [-168, 18, -66, 72], available: true, ...GEM },
  {
    id: 'gom',
    name: 'USA – Gulf of America (federal offshore)',
    group: 'Americas',
    bbox: [-97.5, 24.5, -82, 30.3],
    available: true,
    source: 'BOEM / BSEE data centers',
    sourceShort: 'BOEM/BSEE',
    sourceUrl: 'https://www.data.boem.gov/',
    licence: 'public domain',
  },
  { id: 'mx', name: 'Mexico', group: 'Americas', bbox: [-118, 14, -86, 33], available: true, ...GEM },
  { id: 'sa', name: 'South & Central America (excl. Brazil)', group: 'Americas', bbox: [-92, -56, -34, 24], available: true, ...GEM },
  {
    id: 'br',
    name: 'Brazil',
    group: 'Americas',
    bbox: [-74, -34, -32, 5],
    available: true,
    source: 'ANP – Agência Nacional do Petróleo (dados abertos)',
    sourceShort: 'ANP',
    sourceUrl: 'https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos',
    licence: 'open data',
  },
  { id: 'asia', name: 'Asia', group: 'Asia-Pacific', bbox: [60, -11, 146, 54], available: true, ...GEM },
  { id: 'au', name: 'Australia & Oceania', group: 'Asia-Pacific', bbox: [110, -48, 180, 0], available: true, ...GEM },
];

export const regionById = (id: string) => REGIONS.find((r) => r.id === id) ?? REGIONS[0];
export const regionsInGroup = (group: RegionGroup) => REGIONS.filter((r) => r.group === group && r.available);

/**
 * Where the data lives. Locally (npm run dev) and without VITE_DATA_URL: public/data next to the app.
 * With VITE_DATA_URL (e.g. the Cloudflare R2 bucket's public URL) the app first reads
 * `<VITE_DATA_URL>/current.json`, which names the folder of the newest published build
 * (scripts/r2.mjs) – call resolveDataBase() before anything loads data.
 */
export let DATA_BASE = `${import.meta.env.BASE_URL}data`;
export const DATA_URL: string | undefined = import.meta.env.VITE_DATA_URL?.replace(/\/$/, '') || undefined;

export async function resolveDataBase(): Promise<void> {
  if (!DATA_URL) return;
  try {
    const r = await fetch(`${DATA_URL}/current.json`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const current = (await r.json()) as { base: string };
    DATA_BASE = `${DATA_URL}/${current.base}`;
  } catch (e) {
    console.error(`Could not read ${DATA_URL}/current.json – falling back to bundled data`, e);
  }
}
