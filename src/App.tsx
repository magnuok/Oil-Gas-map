import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapView from './map/MapView';
import LayerControl, { LayersPanel } from './components/LayerControl';
import Overview from './components/Overview';
import FeatureDetail from './components/FeatureDetail';
import Countries from './components/Countries';
import History from './components/History';
import TimelineBar from './components/TimelineBar';
import Search from './components/Search';
import Settings from './components/Settings';
import QuickFilters from './components/QuickFilters';
import Logo from './components/Logo';
import Nearby from './components/Nearby';
import VesselDetail from './components/VesselDetail';
import { useVessels } from './lib/ais';
import { compass as compassPoint, findNearby, formatKm, useGeolocation, type NearbyItem } from './lib/nearby';
import { useCompass } from './lib/compass';
import { requestNotifications, useProximityAlerts } from './lib/proximity';
import { CompanyDetail, CompanyList } from './components/Companies';
import { REGIONS, REGION_GROUPS, regionById, regionsInGroup, type RegionGroup } from './config/regions';
import { HISTORY_EVENTS, HISTORY_EVENTS_BY_ID } from './config/historyEvents';
import { FIRST_EVENT_YEAR, latestEventUpTo } from './lib/history';
import { useIsMobile } from './lib/useMobile';
import { useSheet } from './lib/sheet';
import { loadExtraSources, type ExtraSource } from './lib/extras';
import { countryName, type CountryOption } from './lib/countryNames';
import { loadLookup, loadTileIndex, lookupFeature, tilesUrl, type TileIndex } from './lib/tiles';
import { invalidateData, loadCompanies, loadCountries, loadCountryOutlines, loadHistory, loadSummary } from './lib/data';
import type { BaseProps, CompaniesFile, Company, CountriesFile, HistoryFile, HistoryState, LayerState, MapMode, Summary, WorldLayers } from './types';

const DEFAULT_LAYERS: LayerState = {
  mode: 'regions',
  visible: {
    fields: true,
    bubbles: true,
    discoveries: true,
    facilities: true,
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
type Tab = 'overview' | 'nearby' | 'companies' | 'countries' | 'history';
const TAB_LABELS: Record<Tab, string> = { overview: 'Overview', nearby: 'Near me', companies: 'Companies', countries: 'Countries', history: 'History' };
const TAB_HINTS: Partial<Record<Tab, string>> = { nearby: 'What is near your current location', history: 'Oil & gas production through time' };
/** Panels shown over the current tab: settings (theme + data sources) and – on phones – the map layers. */
type Overlay = 'settings' | 'layers';
const svg = (d: React.ReactNode) => (
  <svg className="tab-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
const TAB_ICONS: Record<Tab, React.ReactNode> = {
  overview: svg(<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>),
  nearby: svg(<><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2.5" fill="currentColor" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>),
  companies: svg(<><rect x="4" y="3" width="10" height="18" rx="1" /><path d="M14 9h6v12h-6M7 7h4M7 11h4M7 15h4" /></>),
  countries: svg(<><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>),
  history: svg(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
};
const GearIcon = () => svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>);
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

export default function App() {
  const params = new URLSearchParams(location.search);
  const [regions, setRegionsState] = useState(() => {
    const requested = params.get('region')?.split(',') ?? [];
    if (requested.includes('all')) return ALL_REGION_IDS;
    const available = REGIONS.filter((r) => r.available && requested.includes(r.id)).map((r) => r.id);
    return available.length ? available : ['no'];
  });
  const regionKey = regions.join(',');
  const nearbyRadiusRef = useRef(50);
  const regionsRef = useRef(regions);
  regionsRef.current = regions;
  const [layers, setLayers] = useState<LayerState>(loadLayerPrefs);
  const [summary, setSummary] = useState<Summary | null>(null);
  /** the per-region summaries behind `summary` – their per-country production feeds the country filter */
  const [regionSummaries, setRegionSummaries] = useState<Summary[]>([]);
  const [companies, setCompanies] = useState<CompaniesFile | null>(null);
  const [countryData, setCountryData] = useState<CountriesFile | null>(null);
  const [countryDataError, setCountryDataError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(params.get('company') ? 'companies' : params.get('country') ? 'countries' : params.get('year') ? 'history' : params.get('tab') === 'nearby' ? 'nearby' : 'overview');
  // ?tab=data is the old link to the Data tab – it now lives in Settings
  const [overlay, setOverlay] = useState<Overlay | null>(['data', 'settings'].includes(params.get('tab') ?? '') ? 'settings' : null);
  const [layersOpenDesktop, setLayersOpenDesktop] = useState(() => window.innerWidth > 800);
  const [companyId, setCompanyId] = useState<string | null>(params.get('company'));
  const [countryCode, setCountryCode] = useState<string | null>(params.get('country'));
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(location.search).get('id'));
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
  const [panelOpenDesktop, setPanelOpenDesktop] = useState(true);
  const mobile = useIsMobile();
  const sheet = useSheet(mobile);
  const { ensure: ensureSheet, limit: limitSheet } = sheet;
  /** Desktop: open the sidebar. Phone: make sure at least half of the bottom sheet is showing. */
  const setPanelOpen = useCallback((open: boolean) => {
    setPanelOpenDesktop(open);
    if (open) ensureSheet('half');
  }, [ensureSheet]);
  const panelOpen = panelOpenDesktop;
  /** Bumped when a data snapshot was rebuilt from the Data tab – everything derived from public/data reloads. */
  const [dataVersion, setDataVersion] = useState(0);
  // supplementary layer sources from the manifest; the user can switch each one off (layers.sources)
  const [extraSources, setExtraSources] = useState<ExtraSource[]>([]);
  useEffect(() => {
    loadExtraSources().then(setExtraSources).catch(() => setExtraSources([]));
  }, [dataVersion]);
  const activeExtras = useMemo(() => extraSources.filter((e) => layers.sources[e.id] !== false), [extraSources, layers.sources]);
  // layer sources that cover a selected region – listed as switches in the Layers panel
  // countries of the selected regions, largest producer first (national regions are one country each)
  const countryOptions = useMemo<CountryOption[]>(() => {
    const oe = new Map<string, number>();
    for (const s of regionSummaries) {
      const per = s.perCountry && Object.keys(s.perCountry).length ? Object.entries(s.perCountry) : [[s.country, s.last12?.oe ?? 0] as [string, number]];
      for (const [code, v] of per) if (/^[A-Z]{2}$/.test(code)) oe.set(code, (oe.get(code) ?? 0) + (Number(v) || 0));
    }
    return [...oe].map(([code, v]) => ({ code, name: countryName(code), oe12: v })).sort((a, b) => b.oe12 - a.oe12 || a.name.localeCompare(b.name));
  }, [regionSummaries]);
  // forget countries that are no longer in the selected regions
  useEffect(() => {
    if (!countryOptions.length || !layers.countries.length) return;
    const keep = layers.countries.filter((c) => countryOptions.some((o) => o.code === c));
    if (keep.length !== layers.countries.length) setLayers((l) => ({ ...l, countries: keep }));
  }, [countryOptions, layers.countries]);
  const countryFilter = useMemo(() => {
    if (!layers.countries.length) return null;
    const picked = countryOptions.filter((o) => layers.countries.includes(o.code));
    return { names: picked.map((o) => o.name), oe12: picked.reduce((a, o) => a + o.oe12, 0), of: countryOptions.length };
  }, [layers.countries, countryOptions]);
  const regionExtras = useMemo(() => extraSources.filter((e) => regions.some((r) => e.regions.includes(r))), [extraSources, regions]);
  const disabledSources = useMemo(() => extraSources.filter((e) => layers.sources[e.id] === false).map((e) => e.id), [extraSources, layers.sources]);
  // vector tiles + lookup files (scripts/build-tiles.mjs); the version is part of every URL
  const [tileIndex, setTileIndex] = useState<TileIndex | null>(null);
  const [tilesMissing, setTilesMissing] = useState(false);
  useEffect(() => {
    loadTileIndex().then((t) => { setTileIndex(t); setTilesMissing(!t); });
  }, [dataVersion]);
  const regionPicker = useRef<HTMLDetailsElement>(null);
  const index = useRef(new Map<string, GeoJSON.Feature>());
  const [, setIndexVersion] = useState(0);
  const pendingFly = useRef<string | null>(selectedId);
  /** props of the feature last clicked on the map – shown until the lookup with all properties is in */
  const clicked = useRef<BaseProps | null>(null);
  // The lookup (properties + bbox of every feature, no geometry) is only fetched when something needs
  // it: search, a selected feature, a shared link, the companies tab. Wells have a file of their own.
  const [lookupWanted, setLookupWanted] = useState(() => !!selectedId);
  const [wellsWanted, setWellsWanted] = useState(() => !!selectedId?.includes('-wellbore-'));
  /** Near me: a region was added around the user – re-centre once the new map has data (the map is re-created). */
  const pendingCenter = useRef<[number, number] | null>(null);

  /** Changing the selected coverage invalidates features and selections from the old map sources. */
  const setRegionSelection = useCallback((ids: string[]) => {
    const next = REGIONS.filter((r) => r.available && ids.includes(r.id)).map((r) => r.id);
    if (!next.length || (next.length === regions.length && next.every((id, i) => id === regions[i]))) return;
    index.current.clear();
    setIndexVersion((v) => v + 1);
    pendingFly.current = null;
    setSelectedId(null);
    setCompanyId(null);
    setSummary(null);
    setCompanies(null);
    setRegionsState(next);
  }, [regions]);

  const toggleRegion = (id: string) => {
    setRegionSelection(regions.includes(id) ? regions.filter((x) => x !== id) : [...regions, id]);
  };
  /** Group header checkbox: selects every region in the group, or clears the group if all are selected. */
  const toggleGroup = (group: RegionGroup) => {
    const ids = regionsInGroup(group).map((r) => r.id);
    const all = ids.every((id) => regions.includes(id));
    setRegionSelection(all ? regions.filter((id) => !ids.includes(id)) : [...new Set([...regions, ...ids])]);
  };
  const allRegions = ALL_REGION_IDS.every((id) => regions.includes(id));
  /** "Whole world": every available region at once; unchecking falls back to the default region. */
  const toggleWorld = () => setRegionSelection(allRegions ? ['no'] : ALL_REGION_IDS);
  const regionLabel = (() => {
    if (allRegions) return 'Whole world – all regions';
    if (regions.length === 1) return regionById(regions[0]).name;
    const groups = REGION_GROUPS.filter((g) => regionsInGroup(g).some((r) => regions.includes(r.id)));
    const wholeGroups = groups.filter((g) => regionsInGroup(g).every((r) => regions.includes(r.id)));
    if (groups.length === 1 && wholeGroups.length === 1) return `${groups[0]} (all)`;
    return `${regions.length} regions · ${groups.join(', ')}`;
  })();

  // the picker stays open for multi-select; close it when clicking anywhere else
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const el = regionPicker.current;
      if (el?.open && !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all(regions.map((id) => loadSummary(id)))
      .then((files) => { if (active) setRegionSummaries(files); return files; })
      .then((files) => { if (active) setSummary(mergeSummaries(files, ALL_REGION_IDS.every((id) => regions.includes(id)) ? 'Whole world' : undefined)); })
      .catch((error) => { console.error('Unable to load regional summaries', error); if (active) setSummary(null); });
    return () => { active = false; };
  }, [regionKey, dataVersion]);

  // company files (equity per field) are only needed for the Companies tab
  const companiesWanted = tab === 'companies';
  useEffect(() => {
    if (!companiesWanted) return;
    let active = true;
    Promise.all(regions.map((id) => loadCompanies(id)))
      .then((files) => { if (active) setCompanies(mergeCompanies(files)); })
      .catch((error) => { console.error('Unable to load regional companies', error); if (active) setCompanies(null); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionKey, dataVersion, companiesWanted]);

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

  // Keep the selected coverage and view in the URL so a view can be shared.
  useEffect(() => {
    const u = new URL(location.href);
    if (allRegions) u.searchParams.set('region', 'all');
    else if (regions.length !== 1 || regions[0] !== 'no') u.searchParams.set('region', regions.join(','));
    else u.searchParams.delete('region');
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
  }, [regionKey, selectedId, companyId, countryCode, tab, hist.year, overlay]);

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
    ensureSheet('half');
    if (next !== 'companies') setCompanyId(null);
    if (next !== 'history') setHist((h) => (h.playing ? { ...h, playing: false } : h));
    if (next === 'history' && historyData) setFlyTo({ bbox: WORLD_BBOX, key: Date.now() });
  };

  useEffect(() => {
    if (tab === 'companies' || selectedId) setLookupWanted(true);
    if (selectedId?.includes('-wellbore-')) setWellsWanted(true);
  }, [tab, selectedId]);
  useEffect(() => {
    if (!tileIndex || !lookupWanted) return;
    let stale = false;
    const parts = regions.flatMap((r) => [loadLookup(tileIndex, r), ...(wellsWanted ? [loadLookup(tileIndex, r, true)] : [])]);
    Promise.all(parts).then((lists) => {
      if (stale) return;
      for (const list of lists) for (const rec of list) index.current.set(rec.p.id, lookupFeature(rec));
      setIndexVersion((v) => v + 1);
      if (pendingFly.current && index.current.has(pendingFly.current)) {
        const f = index.current.get(pendingFly.current)!;
        pendingFly.current = null;
        setFlyTo({ bbox: bbox(f.geometry), key: Date.now(), instant: true });
      }
    });
    return () => { stale = true; };
  }, [tileIndex, lookupWanted, wellsWanted, regionKey]);
  // Near me added regions around the user: centre on the search circle once the new map is up
  useEffect(() => {
    if (!pendingCenter.current) return;
    const [lon, lat] = pendingCenter.current;
    pendingCenter.current = null;
    setFlyTo({ bbox: circleBbox(lon, lat, nearbyRadiusRef.current), key: Date.now() });
  }, [regionKey]);

  const select = useCallback((p: BaseProps | null) => {
    clicked.current = p;
    setSelectedId(p?.id ?? null);
    if (p) setPanelOpen(true);
  }, []);

  const pick = useCallback((id: string) => {
    const f = index.current.get(id);
    setSelectedId(id);
    setPanelOpen(true);
    if (f) limitSheet('half');
    if (f) setFlyTo({ bbox: bbox(f.geometry), key: Date.now() });
  }, [setPanelOpen, limitSheet]);

  /** Open a field from a story card – switching on its region first when it is not loaded. */
  const showField = useCallback(
    (id: string) => {
      if (index.current.has(id)) {
        pick(id);
        return;
      }
      const region = id.split('-')[0];
      if (!regions.includes(region)) setRegionSelection([...regions, region]);
      pendingFly.current = id;
      setSelectedId(id);
      setPanelOpen(true);
    },
    [regions, setRegionSelection, pick],
  );

  const rankById = new Map((companies?.companies ?? []).map((c, i) => [c.id, i] as const));
  const company = companyId && tab === 'companies' ? companies?.companies.find((c) => c.id === companyId) ?? null : null;
  const companyShares = company ? Object.fromEntries(company.fields.map((f) => [f.id, f.share])) : null;

  const pickCompany = useCallback(
    (id: string) => {
      setTab('companies');
      setCompanyId(id);
      setSelectedId(null);
      setOverlay(null);
      setPanelOpen(true);
      const c = companies?.companies.find((x) => x.id === id);
      if (c) {
        let b: [number, number, number, number] | null = null;
        for (const f of c.fields) {
          const g = index.current.get(f.id)?.geometry;
          if (!g) continue;
          const bb = bbox(g);
          b = b ? [Math.min(b[0], bb[0]), Math.min(b[1], bb[1]), Math.max(b[2], bb[2]), Math.max(b[3], bb[3])] : bb;
        }
        if (b) {
          limitSheet('half');
          setFlyTo({ bbox: b, key: Date.now() });
        }
      }
    },
    [companies, setPanelOpen, limitSheet],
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
  nearbyRadiusRef.current = nearbyRadius;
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
    const loc = geo.location;
    if (!loc || !centerOnFix.current) return;
    centerOnFix.current = false;
    setLayers((l) => (l.mode === 'world' ? { ...l, mode: 'regions' } : l));
    centerOnMe();
    // make sure the infrastructure around the user is on the map: add the regions the nearest features come from
    // (region bounding boxes overlap – Texas is inside the Mexico box – so the data decides, not the bbox)
    findNearby(loc, 50, 20)
      .then(({ items }) => {
        const missing = [...new Set(items.map((i) => i.region))].filter((id) => !regionsRef.current.includes(id));
        if (!missing.length) return;
        pendingCenter.current = [loc.lon, loc.lat];
        setRegionSelection([...regionsRef.current, ...missing]);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.location]);
  const pickNearby = useCallback(
    (item: NearbyItem) => {
      const need =
        item.kind === 'facility' ? (item.props.category === 'subsea' ? 'subsea' : 'facilities')
          : item.kind === 'field' ? 'fields' : item.kind === 'discovery' ? 'discoveries' : 'pipelines';
      setLayers((l) => (l.visible[need] && l.mode !== 'world' ? l : { ...l, mode: l.mode === 'world' ? 'regions' : l.mode, visible: { ...l.visible, [need]: true } }));
      if (regions.includes(item.region) && index.current.has(item.id)) {
        pick(item.id);
        return;
      }
      if (!regions.includes(item.region)) setRegionSelection([...regions, item.region]);
      clicked.current = item.props; // shown at once; the lookup with all properties follows
      pendingFly.current = item.id;
      setSelectedId(item.id);
      setPanelOpen(true);
    },
    [regions, setRegionSelection, pick, setPanelOpen],
  );

  const ais = useVessels(layers.tankers.on);
  const vesselMmsi = selectedId?.startsWith('ais-') ? Number(selectedId.slice(4)) : null;
  const selected = selectedId
    ? ((index.current.get(selectedId)?.properties as BaseProps | undefined) ??
      (clicked.current?.id === selectedId ? clicked.current : undefined) ??
      // a shared link to a ship (?id=ais-<mmsi>)
      (vesselMmsi != null ? ({ id: selectedId, kind: 'vessel', name: `MMSI ${vesselMmsi}`, country: '' } as BaseProps) : undefined))
    : undefined;
  /** A loading site from a ship's calls: open it when its region is on the map (OGIM sites only when loaded). */
  const pickSite = useCallback(
    (id: string) => {
      if (index.current.has(id)) pick(id);
      else if (!id.startsWith('ogim-')) showField(id);
    },
    [pick, showField],
  );

  const setMode = useCallback((mode: MapMode) => setLayers((l) => ({ ...l, mode })), []);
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
  /** Country picked on the map or in the Countries list: open its detail and make sure the choropleth is on. */
  const pickCountry = useCallback(
    (code: string | null, fly = false) => {
      setTab('countries');
      setCountryCode(code);
      setSelectedId(null);
      setCompanyId(null);
      setOverlay(null);
      setPanelOpen(true);
      if (!code) return;
      setLayers((l) => (l.world.countries && l.mode !== 'regions' ? l : { ...l, mode: l.mode === 'regions' ? 'world' : l.mode, world: { ...l.world, countries: true } }));
      if (!fly) return;
      limitSheet('half');
      loadCountryOutlines()
        .then((fc) => {
          const f = fc.features.find((x) => x.properties.code === code);
          if (!f) return;
          const b = bbox(f.geometry);
          // far-flung territories (France, USA, Russia across the antimeridian) make the outline bbox useless
          const wide = b[2] - b[0] > 100;
          setFlyTo({ bbox: wide ? [f.properties.lx, f.properties.ly, f.properties.lx, f.properties.ly] : b, key: Date.now() });
        })
        .catch(() => undefined);
    },
    [setPanelOpen, limitSheet],
  );
  const selectedRegion = selectedId
    ? regions.find((id) => selectedId.startsWith(`${id}-`)) ?? regions[0]
    : regions[0];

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
        ? selected.category === 'subsea' ? 'subsea' : 'facilities'
        : selected.kind === 'field' ? 'fields'
          : selected.kind === 'discovery' ? 'discoveries'
            : selected.kind === 'pipeline' ? 'pipelines'
              : selected.kind === 'wellbore' ? 'wellbores' : 'licences';
    const inactiveHidden = selected.kind === 'facility' && selected.active === false && !layers.showInactive;
    if (!layers.visible[need] || inactiveHidden) {
      setLayers((l) => ({ ...l, showInactive: l.showInactive || inactiveHidden, visible: { ...l.visible, [need]: true } }));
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
    if (overlay === 'settings' && !selected) {
      setOverlay(null);
      return;
    }
    setSelectedId(null);
    setOverlay('settings');
    setPanelOpen(true);
    ensureSheet('full');
  };
  const overlayShown = !selected && overlay;
  /** Open the region picker from elsewhere (the Overview title). */
  const openRegionPicker = () => {
    ensureSheet('full');
    setPanelOpen(true);
    // after the pointerdown that would close it
    window.setTimeout(() => { if (regionPicker.current) regionPicker.current.open = true; }, 0);
  };
  const regionPickerEl = (
    <details ref={regionPicker} className="region-picker" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) ensureSheet('full'); }}>
      <summary aria-label={`Regions: ${regionLabel}`} title={mobile ? regionLabel : undefined}>
        {mobile ? (
          <>
            {svg(<><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" /><path d="M9 4v14M15 6v14" /></>)}
            {regions.length > 1 && <span className="region-count">{allRegions ? 'All' : regions.length}</span>}
          </>
        ) : regionLabel}
      </summary>
      <div className="region-options">
        <label className="region-group-head region-world">
          <input type="checkbox" checked={allRegions} onChange={toggleWorld} />
          <span>🌍 Whole world</span>
          <span className="muted small">{regions.length}/{ALL_REGION_IDS.length}</span>
        </label>
        {REGION_GROUPS.map((group) => {
          const members = regionsInGroup(group);
          if (!members.length) return null;
          const on = members.filter((r) => regions.includes(r.id)).length;
          return (
            <div key={group} className="region-group">
              <label className="region-group-head">
                <input
                  type="checkbox"
                  checked={on === members.length}
                  ref={(el) => { if (el) el.indeterminate = on > 0 && on < members.length; }}
                  onChange={() => toggleGroup(group)}
                />
                <span>{group}</span>
                {members.length > 1 && <span className="muted small">{on}/{members.length}</span>}
              </label>
              {members.length > 1 && members.map((r) => (
                <label key={r.id} className="region-sub">
                  <input type="checkbox" checked={regions.includes(r.id)} onChange={() => toggleRegion(r.id)} />
                  <span>{r.name}</span>
                </label>
              ))}
            </div>
          );
        })}
      </div>
    </details>
  );

  return (
    <div
      ref={sheet.rootRef}
      className={`app theme-${layers.basemap}${historyOn ? ' has-timeline' : ''}${mobile ? ` is-mobile sheet-${sheet.snap}` : ''}`}
      style={mobile ? ({ '--sheet-h': `${sheet.height}px` } as React.CSSProperties) : undefined}
    >
      <MapView
        regions={regions}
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

      <aside className={`sidebar ${mobile || panelOpen ? 'open' : 'closed'}${selected ? ' has-detail' : ''}${overlayShown ? ' has-overlay' : ''}`}>
        {mobile && (
          <div className="sheet-handle" {...sheet.handleProps} role="button" aria-label="Resize panel" title="Drag or tap to resize">
            <span />
          </div>
        )}
        <header className="brand">
          <div className="logo" aria-hidden>
            <Logo size={30} />
          </div>
          <div>
            <h1>Crude Atlas</h1>
            <div className="muted small">The world's oil &amp; gas, on one map</div>
          </div>
          <button className="collapse" onClick={() => setPanelOpen(!panelOpen)} aria-label="Toggle panel">
            {panelOpen ? '‹' : '›'}
          </button>
        </header>
        <div className="toolbar">
          <div className="search-row">
            <Search
              index={index.current}
              hiddenSources={disabledSources}
              countries={layers.countries}
              onPick={pick}
              onFocus={() => {
                setLookupWanted(true);
                if (layers.visible.wellbores) setWellsWanted(true);
                if (mobile) ensureSheet('full');
              }}
            />
            {mobile && regionPickerEl}
            <button className={`icon-btn settings-btn${overlay === 'settings' && !selected ? ' on' : ''}`} onClick={toggleSettings} aria-label="Settings and data sources" title="Settings and data sources">
              <GearIcon />
            </button>
          </div>
          {!mobile && regionPickerEl}
          <div className="tabs" role="tablist">
            {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t && !overlayShown} className={tab === t && !overlayShown ? 'on' : ''} onClick={() => openTab(t)} title={TAB_HINTS[t]}>
                {TAB_ICONS[t]}
                <span>{TAB_LABELS[t]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="panel-scroll" ref={sheet.scrollRef}>
          {selected?.kind === 'vessel' && vesselMmsi != null ? (
            <VesselDetail
              mmsi={vesselMmsi}
              data={ais.data}
              backLabel={overlay === 'layers' && mobile ? 'Layers' : overlay === 'settings' ? 'Settings' : TAB_LABELS[tab]}
              onClose={() => setSelectedId(null)}
              onPickSite={pickSite}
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
              <LayersPanel state={layers} onChange={setLayers} extras={regionExtras} countryOptions={countryOptions} ais={ais} />
            </div>
          ) : tab === 'history' ? (
            <History data={historyData} error={historyError} state={hist} event={activeEvent} onChange={patchHist} onPickEvent={pickEvent} onShowField={showField} />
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
              <CompanyList data={companies} onPick={pickCompany} />
            )
          ) : (
            <Overview
              summary={summary}
              countryFilter={countryFilter}
              onClearCountries={() => setLayers((l) => ({ ...l, countries: [] }))}
              onPick={pick}
              onChangeRegion={openRegionPicker}
              nearMe={mobile && !nearPromptDismissed && geo.status === 'off' ? { onStart: () => { dismissNearPrompt(); onLocate(); }, onDismiss: dismissNearPrompt } : null}
            />
          )}
        </div>
      </aside>

      <LayerControl state={layers} onChange={setLayers} open={layersOpen} onToggle={toggleLayers} inline={mobile} extras={regionExtras} countryOptions={countryOptions} ais={ais} />

      {historyOn && (
        <TimelineBar
          from={timelineFrom}
          to={timelineTo}
          state={hist}
          activeEventId={activeEvent?.id ?? null}
          onChange={patchHist}
          onPickEvent={pickEvent}
          onClose={() => openTab('overview')}
        />
      )}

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
          <button onClick={() => openTab('overview')} aria-label="Back to today" title="Back to today">✕</button>
        </div>
      )}
      {!company && !historyOn && layers.mode !== 'regions' && (
        <div className="focus-chip">
          <b>World energy</b>{' '}
          <span className="chip-more">{layers.mode === 'world' ? '· infrastructure hidden' : '· on top of infrastructure'}</span>
          <button onClick={() => setMode('regions')} aria-label="Back to infrastructure only" title="Back to infrastructure only">✕</button>
        </div>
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

function mergeSummaries(files: Summary[], name?: string): Summary {
  if (files.length === 1) return files[0];
  const counts: Record<string, number> = {};
  const last12 = { oil: 0, gas: 0, ngl: 0, cond: 0, oe: 0 };
  const years = new Map<number, Summary['yearly'][number]>();
  for (const file of files) {
    for (const [key, count] of Object.entries(file.counts)) counts[key] = (counts[key] ?? 0) + count;
    for (const key of Object.keys(last12) as (keyof typeof last12)[]) last12[key] += file.last12[key] ?? 0;
    for (const row of file.yearly) {
      const previous = years.get(row.y);
      years.set(row.y, {
        y: row.y,
        oil: (previous?.oil ?? 0) + row.oil,
        gas: (previous?.gas ?? 0) + row.gas,
        ngl: (previous?.ngl ?? 0) + row.ngl,
        cond: (previous?.cond ?? 0) + row.cond,
        oe: (previous?.oe ?? 0) + row.oe,
        partial: Boolean(previous?.partial || row.partial),
        months: Math.max(previous?.months ?? 0, row.months),
      });
    }
  }
  const latest = [...files].sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt))[0];
  // the GEM regions all carry the same caveat with different numbers – say it once
  const gemNote = /^Field production is Global Energy Monitor/;
  const notes = [...new Set(files.map((file) => file.note).filter((n): n is string => !!n && !gemNote.test(n)))];
  if (files.some((file) => gemNote.test(file.note ?? ''))) {
    notes.push('In the Global Energy Monitor regions, field production is GEM\'s latest annual estimate per field (reference years vary), not reported monthly data, and covers only the units GEM has estimates for; platforms there are satellite detections without names or operators.');
  }
  return {
    ...latest,
    country: files.map((file) => file.country).join(','),
    name: name ?? files.map((file) => file.name).join(' + '),
    source: [...new Set(files.map((file) => file.source))].join('; '),
    licence: [...new Set(files.map((file) => file.licence))].join('; '),
    fetchedAt: latest.fetchedAt,
    productionCutoff: [...new Set(files.map((file) => file.productionCutoff))].join(' / '),
    note: notes.join(' '),
    counts,
    last12,
    yearly: [...years.values()].sort((a, b) => a.y - b.y),
    topFields: files.flatMap((file) => file.topFields).sort((a, b) => b.oe12 - a.oe12).slice(0, 15),
  };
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
