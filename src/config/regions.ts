/**
 * Regions (data "zones"). Each region is backed by a static data snapshot in
 * public/data/<id>/ produced by a fetch script in scripts/. All regions share
 * the same normalised schema (see src/types.ts), so adding a new country is a
 * matter of writing a new fetch script that outputs the same files.
 */
export interface Region {
  id: string;
  name: string;
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
  available: boolean;
  source?: string;
  /** Short attribution shown on the map */
  sourceShort?: string;
  sourceUrl?: string;
  licence?: string;
}

export const REGIONS: Region[] = [
  {
    id: 'no',
    name: 'Norway – Norwegian Continental Shelf',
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
    bbox: [-9, 49.5, 3.5, 62],
    available: true,
    source: 'North Sea Transition Authority (NSTA)',
    sourceShort: 'NSTA',
    sourceUrl: 'https://opendata-nstauthority.hub.arcgis.com/',
    licence: 'OGL v3',
  },
  {
    id: 'me',
    name: 'Middle East',
    bbox: [34, 12, 64, 40],
    available: true,
    source: 'Global Energy Monitor (GOGET / GOIT / GGIT) & OOGPs platforms',
    sourceShort: 'Global Energy Monitor',
    sourceUrl: 'https://globalenergymonitor.org/',
    licence: 'CC BY 4.0',
  },
  { id: 'dk', name: 'Denmark', bbox: [3, 54.5, 13, 58], available: false, source: 'Danish Energy Agency' },
  { id: 'nl', name: 'Netherlands', bbox: [2.5, 51, 7.5, 56], available: false, source: 'NLOG / TNO' },
  { id: 'us-gom', name: 'USA – Gulf of America', bbox: [-98, 23, -81, 31], available: false, source: 'BOEM / BSEE' },
  { id: 'br', name: 'Brazil', bbox: [-50, -30, -32, 2], available: false, source: 'ANP' },
  {
    id: 'world',
    name: 'Global coverage – GEM',
    bbox: [-170, -60, 180, 80],
    available: true,
    source: 'Global Energy Monitor (GOGET / GOIT / GGIT) & OOGPs platforms',
    sourceShort: 'Global Energy Monitor',
    sourceUrl: 'https://globalenergymonitor.org/',
    licence: 'CC BY 4.0',
  },
];

export const regionById = (id: string) => REGIONS.find((r) => r.id === id) ?? REGIONS[0];

export const DATA_BASE = `${import.meta.env.BASE_URL}data`;
