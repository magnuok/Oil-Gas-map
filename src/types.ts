export type FeatureKind = 'field' | 'discovery' | 'facility' | 'pipeline' | 'wellbore' | 'licence' | 'flare' | 'vessel';

/** Common properties – every feature from every region has these. */
export interface BaseProps {
  id: string;
  kind: FeatureKind;
  country: string;
  name: string;
  areaKm2?: number | null;
  /** Source id of a field – used as the file name of the lazily loaded detail file (`fields/<npdid>.json`). */
  npdid?: number | string;
  operator?: string | null;
  url?: string | null;
  [k: string]: unknown;
}

export interface Selected {
  props: BaseProps;
  /** lng/lat to fly to */
  center?: [number, number];
}

export interface ProductionSeries {
  t: string[]; // "YYYY-MM"
  oil: (number | null)[];
  gas: (number | null)[];
  ngl: (number | null)[];
  cond: (number | null)[];
  oe: (number | null)[];
  water: (number | null)[];
}

export interface FieldDetail {
  npdid: number | string;
  name: string;
  /** Caveats about the data (e.g. estimated / annual production) */
  note?: string;
  description: { heading: string; text: string }[];
  images: { url: string; title: string; thumb: string }[];
  reserves: null | {
    asOf: string | null;
    recoverable: Record<string, number | null>;
    remaining: Record<string, number | null>;
    inPlace: Record<string, number | null>;
  };
  licensees: { company: string; share: number; sdfi: number | null }[];
  operators: { company: string; from: string | null; to: string | null }[];
  statusHistory: { status: string; from: string | null; to: string | null }[];
  investmentExpected: { millNok: number; fixYear: number } | null;
  production: ProductionSeries | null;
  /** production units reporting for the field in the last 12 months (ANP) */
  installations?: string[];
  /** contract / licensing round (ANP) */
  contract?: string | null;
  round?: string | null;
}

export interface Summary {
  country: string;
  name: string;
  source: string;
  licence: string;
  fetchedAt: string;
  productionCutoff: string;
  /** Caveats about the data (coverage, estimates …) */
  note?: string;
  /** production last 12 months per country (ISO code → MSm³ o.e.), in multi-country regions */
  perCountry?: Record<string, number>;
  counts: Record<string, number>;
  last12: { oil: number; gas: number; ngl: number; cond: number; oe: number };
  yearly: { y: number; oil: number; gas: number; ngl: number; cond: number; oe: number; partial: boolean; months: number }[];
  topFields: { id: string; name: string; oe12: number; hc: string }[];
}

export type LayerId = 'density' | 'fields' | 'bubbles' | 'discoveries' | 'facilities' | 'downstream' | 'subsea' | 'flaring' | 'pipelines' | 'wellbores' | 'licences' | 'grid';

export type WorldMetric = 'balance' | 'production' | 'consumption';
export type WorldFuel = 'total' | 'oil' | 'gas';
/** Global (region-independent) layers: country production/consumption and trade flows. */
export interface WorldLayers {
  countries: boolean;
  flows: boolean;
  metric: WorldMetric;
  fuel: WorldFuel;
  /** hide trade flows smaller than this (million tonnes of oil equivalent per year) */
  minFlowMtoe: number;
}

/** What the map shows: regional infrastructure, the global energy layers, or both on top of each other. */
export type MapMode = 'regions' | 'world' | 'both';

export interface LayerState {
  mode: MapMode;
  visible: Record<LayerId, boolean>;
  fieldColor: 'hc' | 'production';
  showInactive: boolean;
  basemap: 'dark' | 'light';
  /** ISO codes of the countries shown (empty = all countries) */
  countries: string[];
  /** supplementary layer sources switched off by the user (id → false); missing = on */
  sources: Record<string, boolean>;
  /** what is under the data: the vector map or satellite imagery (Google Earth style) */
  imagery: 'map' | 'satellite';
  minProductionKboed: number;
  minAreaKm2: number;
  /** quick filter chips on the map */
  hcFilter: 'all' | 'oil' | 'gas';
  producingOnly: boolean;
  world: WorldLayers;
  /** live tankers from AIS (src/lib/ais.ts) */
  tankers: TankerLayers;
}

export interface TankerLayers {
  on: boolean;
  /** categories shown (shuttle, crude, lng, lpg, product) */
  cats: Record<'shuttle' | 'crude' | 'lng' | 'lpg' | 'product', boolean>;
  /** draw the 48 h tracks of every shown ship (the selected ship's track is always drawn) */
  tracks: boolean;
}

export interface CompanyField {
  id: string;
  name: string;
  share: number;
  operator: boolean;
  oe12: number;
  hc: string;
}
export interface Company {
  id: string;
  name: string;
  short: string;
  equity12: number;
  operated12: number;
  remainingNet: number;
  operatedFields: number;
  fields: CompanyField[];
  yearly: { y: number; oe: number }[];
}
export interface CompaniesFile {
  cutoff: string;
  note: string;
  companies: Company[];
}

export interface CountryEnergy {
  code: string;
  name: string;
  oilProductionTwh?: number;
  oilProductionYear?: number;
  oilConsumptionTwh?: number;
  oilConsumptionYear?: number;
  gasProductionTwh?: number;
  gasProductionYear?: number;
  gasConsumptionTwh?: number;
  gasConsumptionYear?: number;
}

export interface CountriesFile {
  source: string;
  sourceUrl: string;
  licence: string;
  fetchedAt: string;
  unit: string;
  note: string;
  countries: CountryEnergy[];
}

/** Country outline properties in public/data/countries.geojson (Natural Earth) */
export interface CountryOutlineProps {
  /** ISO 3166-1 alpha-3 */
  code: string;
  name: string;
  /** label point */
  lx: number;
  ly: number;
}

export type TradeFuel = 'crude' | 'products' | 'pipeline' | 'lng';
export interface TradeNode {
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** ISO3 when the node is a country */
  code?: string;
  /** EI regional aggregate such as "Other Asia Pacific" */
  aggregate?: boolean;
}
export interface TradeFlow {
  from: string;
  to: string;
  fuel: TradeFuel;
  year: number;
  value: number;
  unit: string;
  /** common energy scale for widths */
  mtoe: number;
}
export interface TradeFile {
  source: string;
  sourceUrl: string;
  licence: string;
  fetchedAt: string;
  years: { oil: number; gas: number };
  units: Record<string, string>;
  note: string;
  nodes: TradeNode[];
  flows: TradeFlow[];
}

// --- History timeline --------------------------------------------------------

/** One country (or historical entity such as the USSR) in public/data/history.json */
export interface HistorySeries {
  /** ISO3, or the entity name for historical states */
  code: string;
  name: string;
  lon: number;
  lat: number;
  /** year of oil[0] / gas[0] */
  from: number;
  /** TWh/year, null where the source has no value */
  oil: (number | null)[];
  gas: (number | null)[];
  /** values up to and including this year are approximate */
  approxUntil?: number;
}

export interface HistoryFile {
  source: string;
  sourceUrl: string;
  licence: string;
  fetchedAt: string;
  unit: string;
  note: string;
  from: number;
  to: number;
  /** world totals aligned to `from` */
  world: { oil: (number | null)[]; gas: (number | null)[] };
  countries: HistorySeries[];
}

export type HistoryEventKind = 'discovery' | 'technology' | 'industry' | 'geopolitics' | 'market' | 'disaster';

/** A curated storyline entry (src/config/historyEvents.ts) */
export interface HistoryEvent {
  id: string;
  year: number;
  title: string;
  place: string;
  lon: number;
  lat: number;
  kind: HistoryEventKind;
  text: string;
  /** background link (Wikipedia) */
  url?: string;
  /** feature id in one of the regional snapshots, e.g. "no-field-43506" */
  fieldId?: string;
  /** map zoom when flying to the event (default 4.5) */
  zoom?: number;
}

export type HistoryFuel = 'oil' | 'gas' | 'total';

/** Timeline UI state (owned by App, mirrored to the map) */
export interface HistoryState {
  year: number;
  fuel: HistoryFuel;
  /** id of the event shown in the story card */
  eventId: string | null;
  playing: boolean;
  /** years per second while playing */
  speed: number;
  /** fly to each event while playing */
  follow: boolean;
}

// --- Data snapshots (public/data/manifest.json, written by scripts/build.mjs) -------------

export type SourceGroup = 'national' | 'gem' | 'layers' | 'world';

/** A refreshable snapshot: a region directory or a set of global files (see scripts/sources.mjs). */
export interface DataSource {
  id: string;
  label: string;
  kind: 'region' | 'layer' | 'global';
  group: SourceGroup;
  /** layer sources: the map source their features are merged into (facilities, flares …) */
  target?: string;
  licence?: string;
  attribution?: string;
  url?: string;
  outputs: string[];
  /** the UI hints that the snapshot is probably outdated after this many days */
  staleAfterDays: number;
  note?: string;
}

export interface ManifestEntry extends Omit<DataSource, 'outputs'> {
  fetchedAt?: string;
  productionCutoff?: string | null;
  counts?: Record<string, number>;
  bytes?: number;
  files?: number;
  builtAt?: string;
  durationS?: number | null;
  lastError?: { at: string; message: string };
  /** layer sources: regions that have a file in public/data/extra/<id>/ */
  regions?: string[];
}

export interface DataManifest {
  schemaVersion: number;
  generatedAt: string | null;
  sources: Record<string, ManifestEntry>;
}

/** What is in the map view (MapView → Explore panel), from the production bubbles in the loaded tiles. */
export interface ViewStats {
  zoom: number;
  bounds: [number, number, number, number];
  /** fields in view, largest producer first (at most 300) */
  fields: ViewField[];
  fieldCount: number;
  producing: number;
  /** distinct countries of the fields in view */
  countries: number;
  /** production last 12 months of the fields in view, MSm³ o.e. */
  oe12: number;
  regions: { id: string; oe12: number; fields: number }[];
  operators: { name: string; oe12: number; fields: number }[];
}

export interface ViewField {
  id: string;
  name: string;
  hc: string;
  oe12: number;
  operator: string | null;
  region: string;
  country: string | null;
  lon: number;
  lat: number;
}
