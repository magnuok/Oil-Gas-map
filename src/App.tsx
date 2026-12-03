import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapView from './map/MapView';
import { facilityLayer } from './map/layers';
import LayerControl, { LayersPanel } from './components/LayerControl';
import Explore from './components/Explore';
import FeatureDetail from './components/FeatureDetail';
import Countries from './components/Countries';
import History from './components/History';
import TimelineBar from './components/TimelineBar';
import Search, { type SearchPick } from './components/Search';
import Settings from './components/Settings';
import QuickFilters from './components/QuickFilters';
import Logo from './components/Logo';
import Nearby from './components/Nearby';
import VesselDetail from './components/VesselDetail';
import { useVessels } from './lib/ais';
import { compass as compassPoint, formatKm, useGeolocation, type NearbyItem } from './lib/nearby';
import { useCompass } from './lib/compass';
import { requestNotifications, useProximityAlerts } from './lib/proximity';
import { CompanyDetail, CompanyList } from './components/Companies';
import { REGIONS, regionById } from './config/regions';
import { HISTORY_EVENTS, HISTORY_EVENTS_BY_ID } from './config/historyEvents';
import { FIRST_EVENT_YEAR, latestEventUpTo } from './lib/history';
import { useIsMobile } from './lib/useMobile';
import { useSheet } from './lib/sheet';
import { loadExtraSources, type ExtraSource } from './lib/extras';
import { countryName, type CountryOption } from './lib/countryNames';
import { loadLookup, loadTileIndex, lookupFeature, tilesUrl, type TileIndex } from './lib/tiles';
import { loadSearchMain, loadSearchMore, searchEntry, type SearchEntry } from './lib/search';
import { invalidateData, loadCompanies, loadCountries, loadCountryOutlines, loadHistory, loadSummary } from './lib/data';
import type { BaseProps, CompaniesFile, Company, CountriesFile, HistoryFile, HistoryState, LayerState, MapMode, Summary, ViewStats, WorldLayers } from './types';

const DEFAULT_LAYERS: LayerState = {
  mode: 'regions',
  visible: {
    density: true,
    fields: true,
    bubbles: true,
    discoveries: true,
    facilities: true,
    downstream: false,
    subsea: false,
    flaring: false,
    pipelines: true,
    wellbores: false,
    licences: false,
    grid: false,
  },
  fieldColor: 'hc',
  showInactive: false,
  basemap: 'light',
  sources: {},
  countries: [],
  imagery: 'map',
  minProductionKboed: 0,
  minAreaKm2: 0,
  hcFilter: 'all',
  producingOnly: false,
  world: { countries: true, flows: true, metric: 'balance', fuel: 'total', minFlowMtoe: 5 },
  tankers: { on: true, cats: { shuttle: true, crude: true, lng: true, lpg: false, product: false }, tracks: false },
};

const WORLD_BBOX: [number, number, number, number] = [-170, -55, 180, 75];
const ALL_REGION_IDS = REGIONS.filter((r) => r.available).map((r) => r.id);
/** Width of the navigation rail and the side panel on desktop (px) – keep in step with styles.css. */
const RAIL_W = 72;
const PANEL_W = 400;

type Tab = 'explore' | 'companies' | 'countries' | 'history' | 'nearby';
const TABS: Tab[] = ['explore', 'companies', 'countries', 'history', 'nearby'];
const TAB_LABELS: Record<Tab, string> = { explore: 'Explore', companies: 'Companies', countries: 'World energy', history: 'History', nearby: 'Near me' };
const TAB_HINTS: Record<Tab, string> = {
  explore: 'What is in view: production, largest fields and operators',
  companies: 'Who produces: companies ranked by production and reserves',
  countries: 'World energy: country production, consumption and trade flows',
  history: 'Oil & gas production through time',
  nearby: 'What is near your current location',
};
/** Panels shown over the current tab: settings (theme + data sources) and – on phones – the map layers. */
type Overlay = 'settings' | 'layers';
const svg = (d: React.ReactNode) => (
  <svg className="tab-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
const TAB_ICONS: Record<Tab, React.ReactNode> = {
  explore: svg(<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>),
  nearby: svg(<><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2.5" fill="currentColor" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>),
  companies: svg(<><rect x="4" y="3" width="10" height="18" rx="1" /><path d="M14 9h6v12h-6M7 7h4M7 11h4M7 15h4" /></>),
  countries: svg(<><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>),
  history: svg(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
};
const GearIcon = () => svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>);
const MenuIcon = () => svg(<><path d="M4 7h16M4 12h16M4 17h16" /></>);
/** How long playback lingers on a year that has a storyline event (ms) */
const EVENT_HOLD_MS = 2500;

function loadLayerPrefs(): LayerState {
  try {
    const s = JSON.parse(localStorage.getItem('ogm.layers') ?? 'null');
    if (s) return { ...DEFAULT_LAYERS, ...s, visible: { ...DEFAULT_LAYERS.visible, ...s.visible }, world: { ...DEFAULT_LAYERS.world, ...s.world }, tankers: { ...DEFAULT_LAYERS.tankers, ...s.tankers, cats: { ...DEFAULT_LAYERS.tankers.cats, ...s.tankers?.cats } }, sources: { ...s.sources }, countries: Array.isArray(s.countries) ? s.countries : [] };
  } catch {
    /* ignore */
  }
  return DEFAULT_LAYERS;
}

/** Region of a feature id ("no-field-43506" → "no"); OGIM / flaring ids carry no region. */
const regionOfId = (id: string) => {
  const r = id.split('-')[0];
  return ALL_REGION_IDS.includes(r) ? r : null;
};

/** Where the map starts without a #map= position: old ?region= links frame those regions, else the world. */
function startBounds(params: URLSearchParams): [number, number, number, number] {
  const requested = (params.get('region') ?? '').split(',').filter((id) => ALL_REGION_IDS.includes(id));
  if (!requested.length) return WORLD_BBOX;
  return requested.map((id) => regionById(id).bbox).reduce((b, r) => [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])]);
}

export default function App() {
  const params = new URLSearchParams(location.search);
  const [initialBounds] = useState(() => startBounds(params));
  const [layers, setLayers] = useState<LayerState>(loadLayerPrefs);
  /** summary.json of every region – small, loaded at start (region statistics, country filter) */
  const [summaries, setSummaries] = useState<Record<string, Summary>>({});
  /** companies.json per region – loaded when the Companies tab or a company is opened */
  const [companyFiles, setCompanyFiles] = useState<Record<string, CompaniesFile> | null>(null);
  const [companyScope, setCompanyScope] = useState<'world' | 'view'>('world');
  const [countryData, setCountryData] = useState<CountriesFile | null>(null);
  const [countryDataError, setCountryDataError] = useState<string | null>(null);
  const deepLink = !!(params.get('id') || params.get('company') || params.get('country') || params.get('year') || params.get('tab'));
  const [tab, setTab] = useState<Tab>(
    params.get('company') ? 'companies' : params.get('country') ? 'countries' : params.get('year') ? 'history' : params.get('tab') === 'nearby' ? 'nearby' : 'explore',
  );
  // ?tab=data is the old link to the Data tab – it now lives in Settings
  const [overlay, setOverlay] = useState<Overlay | null>(['data', 'settings'].includes(params.get('tab') ?? '') ? 'settings' : null);
  const [layersOpenDesktop, setLayersOpenDesktop] = useState(false);
  const [companyId, setCompanyId] = useState<string | null>(params.get('company'));
  const [countryCode, setCountryCode] = useState<string | null>(params.get('country'));
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('id'));
  const [flyTo, setFlyTo] = useState<{ bbox: [number, number, number, number]; key: number; zoom?: number; instant?: boolean } | null>(null);
  const [historyData, setHistoryData] = useState<HistoryFile | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [hist, setHist] = useState<HistoryState>(() => ({
    year: Number(params.get('year')) || FIRST_EVENT_YEAR,
    fuel: 'oil',
    eventId: null,
    playing: false,
    speed: 2,
    follow: true,
  }));
  const [hover, setHover] = useState<{ name: string; sub: string; x: number; y: number } | null>(null);
  const [view, setView] = useState<ViewStats | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const mobile = useIsMobile();
  // the map comes first: the panel opens when there is something to show (a link, a click, a tab)
  const [panelOpenDesktop, setPanelOpenDesktop] = useState(deepLink);
  const sheet = useSheet(mobile, deepLink ? 'half' : 'peek');
  const { ensure: ensureSheet, limit: limitSheet } = sheet;
  /** Desktop: open the side panel. Phone: make sure at least half of the bottom sheet is showing. */
  const setPanelOpen = useCallback((open: boolean) => {
    setPanelOpenDesktop(open);
    if (open) ensureSheet('half');
  }, [ensureSheet]);
  const panelOpen = mobile || panelOpenDesktop;
  const leftInset = mobile ? 0 : RAIL_W + (panelOpen ? PANEL_W + 12 : 0);
  /** Bumped when a data snapshot was rebuilt from Settings – everything derived from public/data reloads. */
  const [dataVersion, setDataVersion] = useState(0);
  // supplementary layer sources from the manifest; the user can switch each one off (layers.sources)
  const [extraSources, setExtraSources] = useState<ExtraSource[]>([]);
  useEffect(() => {
    loadExtraSources().then(setExtraSources).catch(() => setExtraSources([]));
  }, [dataVersion]);
  const activeExtras = useMemo(() => extraSources.filter((e) => layers.sources[e.id] !== false), [extraSources, layers.sources]);
  const disabledSources = useMemo(() => extraSources.filter((e) => layers.sources[e.id] === false).map((e) => e.id), [extraSources, layers.sources]);

  // every country with production in the data, largest producer first (country filter in Layers)
  const countryOptions = useMemo<CountryOption[]>(() => {
    const oe = new Map<string, number>();
    for (const s of Object.values(summaries)) {
      const per = s.perCountry && Object.keys(s.perCountry).length ? Object.entries(s.perCountry) : [[s.country, s.last12?.oe ?? 0] as [string, number]];
      for (const [code, v] of per) if (/^[A-Z]{2}$/.test(code)) oe.set(code, (oe.get(code) ?? 0) + (Number(v) || 0));
    }
    return [...oe].map(([code, v]) => ({ code, name: countryName(code), oe12: v })).sort((a, b) => b.oe12 - a.oe12 || a.name.localeCompare(b.name));
  }, [summaries]);
  const countryFilter = useMemo(() => {
    if (!layers.countries.length) return null;
    return { names: layers.countries.map((c) => countryOptions.find((o) => o.code === c)?.name ?? countryName(c)) };
  }, [layers.countries, countryOptions]);

  // vector tiles + lookup files (scripts/build-tiles.mjs); the version is part of every URL
  const [tileIndex, setTileIndex] = useState<TileIndex | null>(null);
  const [tilesMissing, setTilesMissing] = useState(false);
  useEffect(() => {
    loadTileIndex().then((t) => { setTileIndex(t); setTilesMissing(!t); });
  }, [dataVersion]);
  const index = useRef(new Map<string, GeoJSON.Feature>());
  const [indexVersion, setIndexVersion] = useState(0);
  const pendingFly = useRef<string | null>(selectedId);
  /** props of the feature last clicked on the map / picked in search – shown until the lookup with all properties is in */
  const clicked = useRef<BaseProps | null>(null);

  // --- lookups: full properties of the features of a region, fetched when one of them is opened --------
  const loadedLookups = useRef(new Set<string>());
  const ensureLookups = useCallback((regions: string[], wells = false) => {
    if (!tileIndex) return;
    const wanted = regions.flatMap((r) => [r, ...(wells ? [`${r}.wells`] : [])]).filter((k) => !loadedLookups.current.has(k) && k in tileIndex.lookupBytes);
    if (!wanted.length) return;
    for (const k of wanted) loadedLookups.current.add(k);
    Promise.all(wanted.map((k) => loadLookup(tileIndex, k.replace(/\.wells$/, ''), k.endsWith('.wells')))).then((lists) => {
      for (const list of lists) for (const rec of list) index.current.set(rec.p.id, lookupFeature(rec));
      setIndexVersion((v) => v + 1);
      if (pendingFly.current && index.current.has(pendingFly.current)) {
        const f = index.current.get(pendingFly.current)!;
        pendingFly.current = null;
        // a shared link jumps straight there; later picks fly
        setFlyTo({ bbox: bbox(f.geometry), key: Date.now(), instant: !viewRef.current });
      }
    });
  }, [tileIndex]);
  useEffect(() => {
    loadedLookups.current.clear();
    index.current.clear();
  }, [tileIndex]);
  // the selected feature's region (OGIM / flaring ids: from the clicked props or the search index)
  useEffect(() => {
    if (!selectedId || !tileIndex) return;
    const well = selectedId.includes('-wellbore-');
    const direct = (clicked.current?.id === selectedId && typeof clicked.current.region === 'string' ? clicked.current.region : null) ?? regionOfId(selectedId);
    if (direct) ensureLookups([direct], well);
    else searchEntry(tileIndex, selectedId).then((e) => e && ensureLookups([e.region]));
  }, [selectedId, tileIndex, ensureLookups]);

  // --- global search index --------------------------------------------------------------------------
  const [searchEntries, setSearchEntries] = useState<SearchEntry[]>([]);
  const [searchMoreLoading, setSearchMoreLoading] = useState(false);
  const searchRequested = useRef<TileIndex | null>(null);
  const ensureSearch = useCallback(() => {
    if (!tileIndex || searchRequested.current === tileIndex) return;
    searchRequested.current = tileIndex;
    setSearchMoreLoading(true);
    loadSearchMain(tileIndex).then((main) => {
      setSearchEntries(main);
      return loadSearchMore(tileIndex).then((more) => setSearchEntries([...main, ...more]));
    }).finally(() => setSearchMoreLoading(false));
  }, [tileIndex]);
  const wells = useMemo(
    () => (layers.visible.wellbores ? [...index.current.values()].map((f) => f.properties as BaseProps).filter((p) => p.kind === 'wellbore') : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [indexVersion, layers.visible.wellbores],
  );

  useEffect(() => {
    let active = true;
    Promise.all(ALL_REGION_IDS.map((id) => loadSummary(id).then((s) => [id, s] as const).catch(() => null)))
      .then((list) => { if (active) setSummaries(Object.fromEntries(list.filter((x): x is readonly [string, Summary] => !!x))); });
    return () => { active = false; };
  }, [dataVersion]);

  // company files (equity per field) are only needed for the Companies tab
  const companiesWanted = tab === 'companies' || !!companyId;
  useEffect(() => {
    if (!companiesWanted) return;
    let active = true;
    Promise.all(ALL_REGION_IDS.map((id) => loadCompanies(id).then((c) => [id, c] as const).catch(() => null)))
      .then((list) => { if (active) setCompanyFiles(Object.fromEntries(list.filter((x): x is readonly [string, CompaniesFile] => !!x))); });
    return () => { active = false; };
  }, [dataVersion, companiesWanted]);
  const viewRegionKey = view?.regions.map((r) => r.id).sort().join(',') ?? '';
  const allCompanies = useMemo(() => (companyFiles ? mergeCompanies(Object.values(companyFiles)) : null), [companyFiles]);
  const companies = useMemo(() => {
    if (!companyFiles || companyScope === 'world' || !viewRegionKey) return allCompanies;
    return mergeCompanies(viewRegionKey.split(',').map((r) => companyFiles[r]).filter(Boolean));
  }, [companyFiles, allCompanies, companyScope, viewRegionKey]);

  useEffect(() => {
    loadCountries()
      .then((data) => { setCountryData(data); setCountryDataError(null); })
      .catch((error) => {
        console.error('Unable to load country energy data', error);
        setCountryData(null);
        setCountryDataError('Country energy data could not be loaded. Refresh the data snapshot and try again.');
      });
  }, [dataVersion]);

  const onDataRefreshed = useCallback((sources: string[]) => {
    invalidateData();
    if (sources.includes('history')) setHistoryData(null);
    setDataVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('ogm.layers', JSON.stringify(layers));
    } catch {
      /* ignore */
    }
  }, [layers]);

  // Keep the view in the URL so it can be shared (the camera is in #map=).
  useEffect(() => {
    const u = new URL(location.href);
    u.searchParams.delete('region');
    if (selectedId) u.searchParams.set('id', selectedId);
    else u.searchParams.delete('id');
    if (companyId && tab === 'companies') u.searchParams.set('company', companyId);
    else u.searchParams.delete('company');
    if (countryCode && tab === 'countries') u.searchParams.set('country', countryCode);
    else u.searchParams.delete('country');
    if (tab === 'history') u.searchParams.set('year', String(hist.year));
    else u.searchParams.delete('year');
    if (overlay === 'settings') u.searchParams.set('tab', 'settings');
    else if (tab === 'nearby') u.searchParams.set('tab', tab);
    else u.searchParams.delete('tab');
    history.replaceState(null, '', u);
  }, [selectedId, companyId, countryCode, tab, hist.year, overlay]);

  // --- History timeline -------------------------------------------------------
  const historyOn = tab === 'history';
  useEffect(() => {
    if (!historyOn || historyData) return;
    loadHistory()
      .then((data) => {
        setHistoryData(data);
        setHistoryError(null);
        // first time the timeline opens: the story is global, so start from the whole world
        setFlyTo({ bbox: WORLD_BBOX, key: Date.now() });
      })
      .catch((error) => {
        console.error('Unable to load history data', error);
        setHistoryError('Historical production data could not be loaded. Run `npm run fetch:history` and try again.');
      });
  }, [historyOn, historyData]);
  const timelineFrom = Math.min(FIRST_EVENT_YEAR, historyData?.from ?? FIRST_EVENT_YEAR);
  const timelineTo = historyData?.to ?? new Date().getFullYear();
  const patchHist = useCallback((patch: Partial<HistoryState>) => setHist((h) => ({ ...h, ...patch })), []);
  const activeEvent = (hist.eventId ? HISTORY_EVENTS_BY_ID.get(hist.eventId) : undefined) ?? latestEventUpTo(hist.year);
  /** Jump the timeline to an event, show its story and fly there. */
  const pickEvent = useCallback((id: string) => {
    const e = HISTORY_EVENTS_BY_ID.get(id);
    if (!e) return;
    setHist((h) => ({ ...h, year: e.year, eventId: e.id, playing: false }));
    setSelectedId(null);
    setOverlay(null);
    setPanelOpen(true);
    limitSheet('half');
    setFlyTo({ bbox: [e.lon, e.lat, e.lon, e.lat], key: Date.now(), zoom: e.zoom ?? 4.5 });
  }, [setPanelOpen, limitSheet]);
  // playback: one year per tick, lingering on years with a storyline event (and flying there when following)
  const histRef = useRef(hist);
  histRef.current = hist;
  useEffect(() => {
    if (!historyOn || !hist.playing) return;
    // the story card should be visible while the story plays
    setSelectedId(null);
    let timer = 0;
    const tick = () => {
      const h = histRef.current;
      if (h.year >= timelineTo) {
        setHist((x) => ({ ...x, playing: false }));
        return;
      }
      const year = h.year + 1;
      const event = HISTORY_EVENTS.find((e) => e.year === year);
      if (event && h.follow) setFlyTo({ bbox: [event.lon, event.lat, event.lon, event.lat], key: Date.now(), zoom: event.zoom ?? 4.5 });
      setHist((x) => ({ ...x, year, eventId: event?.id ?? null }));
      timer = window.setTimeout(tick, 1000 / h.speed + (event ? EVENT_HOLD_MS : 0));
    };
    timer = window.setTimeout(tick, 1000 / hist.speed);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyOn, hist.playing, timelineTo]);
  useEffect(() => {
    if (!historyOn) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, select, textarea, button, a')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const step = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1);
        setHist((h) => ({ ...h, year: Math.min(timelineTo, Math.max(timelineFrom, h.year + step)), eventId: null, playing: false }));
        e.preventDefault();
      } else if (e.key === ' ') {
        setHist((h) => ({ ...h, playing: !h.playing }));
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [historyOn, timelineFrom, timelineTo]);
  const openTab = (next: Tab) => {
    setTab(next);
    setOverlay(null);
    setSelectedId(null);
    setPanelOpen(true);
    if (next !== 'companies') setCompanyId(null);
    if (next !== 'history') setHist((h) => (h.playing ? { ...h, playing: false } : h));
    if (next === 'history' && historyData) setFlyTo({ bbox: WORLD_BBOX, key: Date.now() });
  };
  /** Rail button: opens that tab, or closes the panel when it is already showing it. */
  const railTab = (next: Tab) => {
    if (panelOpenDesktop && tab === next && !selectedId && !overlay) {
      setPanelOpenDesktop(false);
      return;
    }
    if (next === 'nearby') {
      onLocate();
      return;
    }
    openTab(next);
  };

  const select = useCallback((p: BaseProps | null) => {
    clicked.current = p;
    setSelectedId(p?.id ?? null);
    if (p) setPanelOpen(true);
  }, [setPanelOpen]);

  /** Open a feature and fly to it – at once when its bbox is known, else as soon as its region's lookup is in. */
  const pick = useCallback((id: string, entry?: SearchEntry) => {
    const f = index.current.get(id);
    if (!f && entry) clicked.current = { id, name: entry.name, kind: entry.kind as BaseProps['kind'], region: entry.region, country: entry.country };
    setSelectedId(id);
    setPanelOpen(true);
    limitSheet('half');
    const box = f ? bbox(f.geometry) : entry?.bbox;
    // a point (a field's bubble, a platform): close enough to see it among its neighbours
    if (box) setFlyTo({ bbox: box, key: Date.now(), zoom: box[0] === box[2] && box[1] === box[3] ? (f ? 11 : 8) : undefined });
    else pendingFly.current = id;
  }, [setPanelOpen, limitSheet]);

  const rankById = new Map((allCompanies?.companies ?? []).map((c, i) => [c.id, i] as const));
  const company = companyId && tab === 'companies' ? allCompanies?.companies.find((c) => c.id === companyId) ?? null : null;
  const companyShares = company ? Object.fromEntries(company.fields.map((f) => [f.id, f.share])) : null;

  const pickCompany = useCallback(
    (id: string, entry?: SearchEntry) => {
      setTab('companies');
      setCompanyId(id);
      setSelectedId(null);
      setOverlay(null);
      setPanelOpen(true);
      limitSheet('half');
      const fly = (e?: SearchEntry) => { if (e) setFlyTo({ bbox: e.bbox, key: Date.now() }); };
      if (entry) fly(entry);
      else if (tileIndex) searchEntry(tileIndex, id).then(fly);
    },
    [setPanelOpen, limitSheet, tileIndex],
  );

  // --- Near me ------------------------------------------------------------------
  const geo = useGeolocation();
  const compass = useCompass();
  const [alertKm, setAlertKmState] = useState(() => {
    try { return Number(localStorage.getItem('ogm.alertKm')) || 0; } catch { return 0; }
  });
  const setAlertKm = useCallback((km: number) => {
    setAlertKmState(km);
    try { localStorage.setItem('ogm.alertKm', String(km)); } catch { /* ignore */ }
    if (km > 0) void requestNotifications();
  }, []);
  const [nearPromptDismissed, setNearPromptDismissed] = useState(() => {
    try { return localStorage.getItem('ogm.nearPrompt') === 'off'; } catch { return false; }
  });
  const dismissNearPrompt = useCallback(() => {
    setNearPromptDismissed(true);
    try { localStorage.setItem('ogm.nearPrompt', 'off'); } catch { /* ignore */ }
  }, []);
  const proximity = useProximityAlerts(geo.status === 'off' ? null : geo.location, alertKm, dataVersion);
  const toggleImagery = useCallback(() => setLayers((l) => ({ ...l, imagery: l.imagery === 'satellite' ? 'map' : 'satellite' })), []);
  /** fly to the first fix after the user asked for their location */
  const centerOnFix = useRef(false);
  const [nearbyRadius, setNearbyRadiusState] = useState(() => {
    try { return Number(localStorage.getItem('ogm.nearbyRadius')) || 50; } catch { return 50; }
  });
  /** Centre on the user with the whole search circle in view. */
  const centerOnMe = useCallback((km = nearbyRadius) => {
    const loc = geo.location;
    if (!loc) return;
    limitSheet('half');
    setFlyTo({ bbox: circleBbox(loc.lon, loc.lat, km), key: Date.now() });
  }, [geo.location, nearbyRadius, limitSheet]);
  /** Changing the radius also zooms the map so the whole circle is in view. */
  const setNearbyRadius = useCallback((km: number) => {
    setNearbyRadiusState(km);
    try { localStorage.setItem('ogm.nearbyRadius', String(km)); } catch { /* ignore */ }
    centerOnMe(km);
  }, [centerOnMe]);
  const startLocating = useCallback(() => {
    centerOnFix.current = true;
    geo.start();
  }, [geo.start]);
  /** Map button: start tracking, or (when already tracking) re-centre; either way show the Near me list. */
  const onLocate = useCallback(() => {
    setTab('nearby');
    setSelectedId(null);
    setCompanyId(null);
    setOverlay(null);
    setPanelOpen(true);
    if (geo.status === 'on' || geo.status === 'asking') {
      if (geo.status === 'on') centerOnMe();
    } else startLocating();
  }, [geo.status, centerOnMe, startLocating, setPanelOpen]);
  useEffect(() => {
    if (!geo.location || !centerOnFix.current) return;
    centerOnFix.current = false;
    setLayers((l) => (l.mode === 'world' ? { ...l, mode: 'regions' } : l));
    centerOnMe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.location]);
  const pickNearby = useCallback(
    (item: NearbyItem) => {
      const need =
        item.kind === 'facility' ? facilityLayer(item.props.category)
          : item.kind === 'field' ? 'fields' : item.kind === 'discovery' ? 'discoveries' : 'pipelines';
      setLayers((l) => (l.visible[need] && l.mode !== 'world' ? l : { ...l, mode: l.mode === 'world' ? 'both' : l.mode, visible: { ...l.visible, [need]: true } }));
      clicked.current = { ...item.props, region: item.region }; // shown at once; the lookup with all properties follows
      pick(item.id);
    },
    [pick],
  );

  const ais = useVessels(layers.tankers.on);
  const vesselMmsi = selectedId?.startsWith('ais-') ? Number(selectedId.slice(4)) : null;
  const selected = selectedId
    ? ((index.current.get(selectedId)?.properties as BaseProps | undefined) ??
      (clicked.current?.id === selectedId ? clicked.current : undefined) ??
      // a shared link to a ship (?id=ais-<mmsi>)
      (vesselMmsi != null ? ({ id: selectedId, kind: 'vessel', name: `MMSI ${vesselMmsi}`, country: '' } as BaseProps) : undefined))
    : undefined;

  const setMode = useCallback((mode: MapMode) => setLayers((l) => ({ ...l, mode })), []);
  /**
   * World energy is a mode of its own, tied to its tab (like History): opening the tab puts the country
   * choropleth and trade flows on the map, leaving it brings back the infrastructure map.
   */
  const lastWorldMode = useRef<MapMode>('world');
  useEffect(() => {
    if (layers.mode !== 'regions') lastWorldMode.current = layers.mode;
  }, [layers.mode]);
  useEffect(() => {
    if (tab === 'countries') {
      setLayers((l) =>
        l.mode !== 'regions' ? l : { ...l, mode: lastWorldMode.current, world: l.world.countries || l.world.flows ? l.world : { ...l.world, countries: true } },
      );
    } else setLayers((l) => (l.mode === 'regions' ? l : { ...l, mode: 'regions' }));
  }, [tab]);
  /** World sub-layer changes also switch the map mode so the result is visible (and infrastructure is not drowned). */
  const setWorld = useCallback(
    (patch: Partial<WorldLayers>) =>
      setLayers((l) => {
        const world = { ...l.world, ...patch };
        let mode = l.mode;
        if ((patch.countries || patch.flows) && mode === 'regions') mode = 'world';
        if (!world.countries && !world.flows && mode === 'world') mode = 'regions';
        return { ...l, mode, world };
      }),
    [],
  );
  const showWorld = useCallback(() => setFlyTo({ bbox: WORLD_BBOX, key: Date.now() }), []);
  /**
   * Country picked on the map, in the Countries list or in search: open its detail and fly there. From the
   * map and the list the choropleth is switched on; from search the map stays as it is.
   */
  const pickCountry = useCallback(
    (code: string | null, fly = false, showChoropleth = true) => {
      setTab('countries');
      setCountryCode(code);
      setSelectedId(null);
      setCompanyId(null);
      setOverlay(null);
      setPanelOpen(true);
      if (!code) return;
      if (showChoropleth) setLayers((l) => (l.world.countries ? l : { ...l, world: { ...l.world, countries: true } }));
      if (!fly) return;
      limitSheet('half');
      loadCountryOutlines()
        .then((fc) => {
          const f = fc.features.find((x) => x.properties.code === code);
          if (!f) return;
          const b = bbox(f.geometry);
          // far-flung territories (France, USA, Russia across the antimeridian) make the outline bbox useless
          const wide = b[2] - b[0] > 100;
          setFlyTo({ bbox: wide ? [f.properties.lx, f.properties.ly, f.properties.lx, f.properties.ly] : b, key: Date.now(), zoom: wide ? 3.5 : undefined });
        })
        .catch(() => undefined);
    },
    [setPanelOpen, limitSheet],
  );
  const flyRegion = useCallback((id: string) => {
    limitSheet('half');
    setFlyTo({ bbox: regionById(id).bbox, key: Date.now() });
  }, [limitSheet]);

  const onSearchPick = useCallback((p: SearchPick) => {
    if (p.type === 'feature') pick(p.entry.id, p.entry);
    else if (p.type === 'well') pick(p.id);
    else if (p.type === 'company') pickCompany(p.entry.id, p.entry);
    else if (p.type === 'country') pickCountry(p.code, true, false);
    else if (p.type === 'region') {
      setTab('explore');
      setSelectedId(null);
      setOverlay(null);
      setPanelOpen(true);
      flyRegion(p.id);
    }
  }, [pick, pickCompany, pickCountry, flyRegion, setPanelOpen]);

  const selectedRegion = selected && typeof selected.region === 'string' ? selected.region : (selectedId && regionOfId(selectedId)) || 'no';

  // If the user picks a feature on a layer that is hidden (e.g. a subsea template from a field's list),
  // make sure that layer is turned on.
  useEffect(() => {
    if (!selected) return;
    if (selected.kind === 'vessel') {
      if (!layers.tankers.on) setLayers((l) => ({ ...l, tankers: { ...l.tankers, on: true } }));
      return;
    }
    const need =
      selected.kind === 'facility'
        ? facilityLayer(selected.category)
        : selected.kind === 'field' ? 'fields'
          : selected.kind === 'discovery' ? 'discoveries'
            : selected.kind === 'pipeline' ? 'pipelines'
              : selected.kind === 'wellbore' ? 'wellbores'
                : selected.kind === 'flare' ? 'flaring' : 'licences';
    const inactiveHidden = selected.kind === 'facility' && selected.active === false && !layers.showInactive;
    if (!layers.visible[need] || inactiveHidden || layers.mode === 'world') {
      setLayers((l) => ({ ...l, mode: l.mode === 'world' ? 'both' : l.mode, showInactive: l.showInactive || inactiveHidden, visible: { ...l.visible, [need]: true } }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  /** Phones: layers open inside the bottom sheet (the map stays visible above). Desktop: a drop-down on the map. */
  const layersOpen = mobile ? overlay === 'layers' && !selected : layersOpenDesktop;
  const toggleLayers = () => {
    if (!mobile) {
      setLayersOpenDesktop((o) => !o);
      return;
    }
    if (overlay === 'layers' && !selected) {
      setOverlay(null);
      return;
    }
    setSelectedId(null);
    setOverlay('layers');
    sheet.setSnap('half');
  };
  const toggleSettings = () => {
    if (overlay === 'settings' && !selected && panelOpen) {
      setOverlay(null);
      return;
    }
    setSelectedId(null);
    setOverlay('settings');
    setPanelOpen(true);
    ensureSheet('full');
  };
  const overlayShown = !selected && overlay;
  const panelTitle = selected ? null : overlay === 'settings' ? 'Settings' : overlay === 'layers' ? 'Layers' : TAB_LABELS[tab];

  return (
    <div
      ref={sheet.rootRef}
      className={`app theme-${layers.basemap}${historyOn ? ' has-timeline' : ''}${mobile ? ` is-mobile sheet-${sheet.snap}` : ''}${!mobile && panelOpen ? ' panel-open' : ''}${!mobile && layersOpenDesktop ? ' layers-open' : ''}`}
      style={(mobile ? { '--sheet-h': `${sheet.height}px` } : { '--map-left': `${leftInset}px` }) as unknown as React.CSSProperties}
    >
      <MapView
        initialBounds={initialBounds}
        leftInset={leftInset}
        onView={setView}
        extras={activeExtras}
        disabledSources={disabledSources}
        tilesUrl={{ atlas: tileIndex ? tilesUrl(tileIndex) : null, wells: tileIndex ? tilesUrl(tileIndex, 'wells') : null }}
        layers={layers}
        selectedId={selectedId}
        onSelect={select}
        onPickCountry={(code) => pickCountry(code)}
        selectedCountry={tab === 'countries' ? countryCode : null}
        flyTo={flyTo}
        onHover={setHover}
        companyShares={companyShares}
        history={historyOn && historyData ? { data: historyData, year: hist.year, fuel: hist.fuel, eventId: activeEvent?.id ?? null } : null}
        onPickEvent={pickEvent}
        dataVersion={dataVersion}
        vessels={ais.data}
        bottomInset={mobile ? sheet.height : 0}
        userLocation={geo.location}
        locateStatus={geo.status}
        onLocate={onLocate}
        onToggleImagery={toggleImagery}
        heading={geo.location ? compass.heading : null}
        nearbyCircle={tab === 'nearby' && geo.location ? { lon: geo.location.lon, lat: geo.location.lat, km: nearbyRadius } : null}
      />

      {tilesMissing && (
        <div className="tiles-missing" role="status">
          Map data not built yet – run <code>npm run data:tiles</code> (the deploy workflow does this automatically).
        </div>
      )}

      {!mobile && (
        <nav className="rail" aria-label="Main">
          <button className="rail-logo" onClick={() => railTab('explore')} title="Crude Atlas – the world's oil & gas, on one map" aria-label="Crude Atlas">
            <Logo size={30} />
          </button>
          {TABS.map((t) => {
            const on = panelOpen && tab === t && !overlayShown && !selected;
            return (
              <button key={t} className={`rail-btn${on ? ' on' : ''}${tab === t && panelOpen ? ' current' : ''}`} onClick={() => railTab(t)} title={TAB_HINTS[t]} aria-pressed={on}>
                {TAB_ICONS[t]}
                <span>{TAB_LABELS[t]}</span>
              </button>
            );
          })}
          <button className={`rail-btn rail-bottom${overlay === 'settings' && panelOpen && !selected ? ' on' : ''}`} onClick={toggleSettings} title="Settings and data sources">
            <GearIcon />
            <span>Settings</span>
          </button>
        </nav>
      )}

      <div className="topbar">
        <Search
          entries={searchEntries}
          loadingMore={searchMoreLoading}
          wells={wells}
          countries={countryData?.countries ?? []}
          hiddenSources={disabledSources}
          countryFilter={layers.countries}
          onPick={onSearchPick}
          placeholder={mobile ? 'Fields, companies, countries…' : undefined}
          onFocus={() => {
            ensureSearch();
            if (layers.visible.wellbores) ensureLookups(ALL_REGION_IDS.filter((r) => tileIndex && `${r}.wells` in tileIndex.lookupBytes), true);
          }}
          leading={mobile ? (
            <button className="search-lead" onClick={toggleSettings} aria-label="Menu: settings and data sources" title="Settings and data sources">
              <MenuIcon />
            </button>
          ) : null}
        />
        {!historyOn && layers.mode !== 'world' && (
          <QuickFilters state={layers} onChange={(patch) => setLayers((l) => ({ ...l, ...patch }))} />
        )}
        {company && (
          <div className="focus-chip">
            Showing fields of <b>{company.short}</b>
            <button onClick={() => setCompanyId(null)} aria-label="Clear company focus">✕</button>
          </div>
        )}
        {!company && historyOn && (
          <div className="focus-chip">
            <b>History · {hist.year}</b>{' '}
            <span className="chip-more">{hist.year < timelineTo ? '· only infrastructure dated to this year or earlier is shown' : '· present day'}</span>
            <button onClick={() => openTab('explore')} aria-label="Back to today" title="Back to today">✕</button>
          </div>
        )}
        {!company && !historyOn && layers.mode !== 'regions' && (
          <div className="focus-chip">
            <b>World energy</b>{' '}
            <span className="chip-more">{layers.mode === 'world' ? '· infrastructure hidden' : '· on top of infrastructure'}</span>
            <button onClick={() => (tab === 'countries' ? setTab('explore') : setMode('regions'))} aria-label="Back to infrastructure only" title="Back to infrastructure only">✕</button>
          </div>
        )}
      </div>

      <aside className={`sidebar ${panelOpen ? 'open' : 'closed'}${selected ? ' has-detail' : ''}${overlayShown ? ' has-overlay' : ''}`} aria-hidden={!panelOpen}>
        {mobile ? (
          <>
            <div className="sheet-handle" {...sheet.handleProps} role="button" aria-label="Resize panel" title="Drag or tap to resize">
              <span />
            </div>
            <div className="toolbar">
              <div className="tabs" role="tablist">
                {TABS.map((t) => (
                  <button key={t} role="tab" aria-selected={tab === t && !overlayShown} className={tab === t && !overlayShown ? 'on' : ''} onClick={() => (t === 'nearby' ? onLocate() : openTab(t))} title={TAB_HINTS[t]}>
                    {TAB_ICONS[t]}
                    <span>{TAB_LABELS[t]}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          panelTitle && (
            <div className="panel-head">
              <span className="panel-title">{panelTitle}</span>
              <button className="panel-close" onClick={() => setPanelOpenDesktop(false)} aria-label="Close panel" title="Close panel">✕</button>
            </div>
          )
        )}
        <div className="panel-scroll" ref={sheet.scrollRef}>
          {selected?.kind === 'vessel' && vesselMmsi != null ? (
            <VesselDetail
              mmsi={vesselMmsi}
              data={ais.data}
              backLabel={overlay === 'layers' && mobile ? 'Layers' : overlay === 'settings' ? 'Settings' : TAB_LABELS[tab]}
              onClose={() => setSelectedId(null)}
              onPickSite={(id) => pick(id)}
              onFly={(lon, lat) => { limitSheet('half'); setFlyTo({ bbox: [lon, lat, lon, lat], key: Date.now(), zoom: 9 }); }}
            />
          ) : selected ? (
            <FeatureDetail props={selected} region={selectedRegion} index={index.current} onPick={pick} onPickCompany={pickCompany} onClose={() => setSelectedId(null)} backLabel={overlay === 'layers' && mobile ? 'Layers' : overlay === 'settings' ? 'Settings' : TAB_LABELS[tab]} />
          ) : overlay === 'settings' ? (
            <Settings
              basemap={layers.basemap}
              onBasemap={(basemap) => setLayers((l) => ({ ...l, basemap }))}
              onBack={() => setOverlay(null)}
              backLabel={TAB_LABELS[tab]}
              onDataRefreshed={onDataRefreshed}
            />
          ) : overlay === 'layers' && mobile ? (
            <div className="panel-body">
              <div className="overlay-head">
                <h2>Layers</h2>
                <button className="btn small" onClick={() => setOverlay(null)}>Done</button>
              </div>
              <LayersPanel state={layers} onChange={setLayers} extras={extraSources} countryOptions={countryOptions} ais={ais} />
            </div>
          ) : tab === 'history' ? (
            <History data={historyData} error={historyError} state={hist} event={activeEvent} onChange={patchHist} onPickEvent={pickEvent} onShowField={(id) => pick(id)} />
          ) : tab === 'nearby' ? (
            <Nearby
              status={geo.status}
              location={geo.location}
              error={geo.error}
              onStart={startLocating}
              onStop={geo.stop}
              onCenter={() => centerOnMe()}
              onPick={pickNearby}
              dataVersion={dataVersion}
              radius={nearbyRadius}
              onRadius={setNearbyRadius}
              compass={compass}
              alertKm={alertKm}
              onAlertKm={setAlertKm}
            />
          ) : tab === 'countries' ? (
            <Countries
              data={countryData}
              error={countryDataError}
              selected={countryCode}
              onSelect={(code) => pickCountry(code, true)}
              world={layers.world}
              mode={layers.mode}
              onModeChange={setMode}
              onWorldChange={setWorld}
              onShowWorld={showWorld}
            />
          ) : tab === 'companies' ? (
            company ? (
              <CompanyDetail company={company} rank={rankById.get(company.id) ?? 99} onBack={() => setCompanyId(null)} onPickField={pick} />
            ) : (
              <CompanyList
                data={companies}
                onPick={(id) => pickCompany(id)}
                scope={companyScope}
                onScope={setCompanyScope}
                scopeLabel={view && view.regions.length && view.zoom >= 2.5 ? (view.regions.length === 1 ? regionById(view.regions[0].id).name : `${view.regions.length} regions in view`) : null}
              />
            )
          ) : (
            <Explore
              view={view}
              summaries={summaries}
              onPick={pick}
              onPickField={(f) => pick(f.id, { id: f.id, name: f.name, kind: 'field', region: f.region, bbox: [f.lon, f.lat, f.lon, f.lat], country: f.country ?? '', sub: '', weight: f.oe12, key: '' })}
              onFlyRegion={flyRegion}
              nearMe={mobile && !nearPromptDismissed && geo.status === 'off' ? { onStart: () => { dismissNearPrompt(); onLocate(); }, onDismiss: dismissNearPrompt } : null}
              countryFilter={countryFilter}
              onClearCountries={() => setLayers((l) => ({ ...l, countries: [] }))}
            />
          )}
        </div>
      </aside>

      <LayerControl state={layers} onChange={setLayers} open={layersOpen} onToggle={toggleLayers} inline={mobile} extras={extraSources} countryOptions={countryOptions} ais={ais} />

      {historyOn && (
        <TimelineBar
          from={timelineFrom}
          to={timelineTo}
          state={hist}
          activeEventId={activeEvent?.id ?? null}
          onChange={patchHist}
          onPickEvent={pickEvent}
          onClose={() => openTab('explore')}
        />
      )}

      {proximity.alert && (
        <div className={`proximity-toast${proximity.alert.initial ? ' initial' : ''}`} role="status" key={proximity.alert.key}>
          <div className="proximity-text">
            {proximity.alert.initial ? (
              <>
                <b>Alerts on</b> · {proximity.alert.more + 1} field{proximity.alert.more ? 's' : ''}/platform{proximity.alert.more ? 's' : ''} already within {alertKm} km – you'll be told about new ones.
              </>
            ) : (
              <>
                {proximity.alert.item.inside ? 'You are above ' : 'Approaching '}
                <b>{proximity.alert.item.name}</b>
                {!proximity.alert.item.inside && ` · ${formatKm(proximity.alert.item.km)} ${proximity.alert.item.bearing != null ? compassPoint(proximity.alert.item.bearing) : ''}`}
                <div className="muted small">
                  {proximity.alert.item.detail}
                  {proximity.alert.more ? ` · +${proximity.alert.more} more` : ''}
                </div>
              </>
            )}
          </div>
          {!proximity.alert.initial && (
            <button className="btn small primary" onClick={() => { pickNearby(proximity.alert!.item); proximity.dismiss(); }}>Show</button>
          )}
          <button className="proximity-close" onClick={proximity.dismiss} aria-label="Dismiss">✕</button>
        </div>
      )}

      {hover && (
        <div className="hover-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <b>{hover.name}</b>
          <div className="muted small">{hover.sub}</div>
        </div>
      )}
    </div>
  );
}

function bbox(g: GeoJSON.Geometry): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') {
      const [x, y] = c as number[];
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  if (g.type === 'GeometryCollection') g.geometries.forEach((x) => walk('coordinates' in x ? x.coordinates : []));
  else walk(g.coordinates);
  return [w, s, e, n];
}

function mergeCompanies(files: CompaniesFile[]): CompaniesFile {
  if (files.length === 1) return files[0];
  const merged = new Map<string, Company>();
  for (const file of files) {
    for (const company of file.companies) {
      const previous = merged.get(company.id);
      if (!previous) {
        merged.set(company.id, company);
        continue;
      }
      const yearly = new Map<number, number>();
      for (const row of [...previous.yearly, ...company.yearly]) yearly.set(row.y, (yearly.get(row.y) ?? 0) + row.oe);
      merged.set(company.id, {
        ...previous,
        equity12: previous.equity12 + company.equity12,
        operated12: previous.operated12 + company.operated12,
        remainingNet: previous.remainingNet + company.remainingNet,
        operatedFields: previous.operatedFields + company.operatedFields,
        fields: [...previous.fields, ...company.fields].sort((a, b) => b.oe12 * b.share - a.oe12 * a.share),
        yearly: [...yearly.entries()].sort((a, b) => a[0] - b[0]).map(([y, oe]) => ({ y, oe })),
      });
    }
  }
  return {
    cutoff: [...new Set(files.map((file) => file.cutoff))].join(' / '),
    note: [...new Set(files.map((file) => file.note))].join(' '),
    companies: [...merged.values()].sort((a, b) => b.equity12 - a.equity12),
  };
}

/** Bounding box of a circle of `km` around a point. */
function circleBbox(lon: number, lat: number, km: number): [number, number, number, number] {
  const dLat = km / 110.574;
  const dLon = km / (111.32 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}
