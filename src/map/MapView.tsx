import { useEffect, useRef } from 'react';
import maplibregl, { type FilterSpecification, type GeoJSONSource, type LayerSpecification, type Map as MLMap, type MapGeoJSONFeature, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CLUSTER_UNTIL, INTERACTIVE_LAYERS, SATELLITE, SOURCES, buildLayers, darkMap, type SourceId } from './layers';
import { BASEMAP_SOURCE, basemapStyle, fallbackStyle, glyphsUrl } from './basemap';
import type { ExtraSource } from '../lib/extras';
import { registerPmtiles } from '../lib/tiles';
import { loadCountries, loadCountryOutlines, loadTrade } from '../lib/data';
import { countryMetric } from '../lib/energy';
import type { BaseProps, HistoryFile, HistoryFuel, LayerState, CountriesFile, ViewStats } from '../types';
import { REGIONS, regionById } from '../config/regions';
import { addFacilityIcons } from './icons';
import { DASH_SEQUENCE, WORLD_INTERACTIVE, WORLD_LAYER_IDS, WORLD_SOURCES, addFlowArrowIcons, buildCountriesData, buildFlowsData, buildWorldLayers, type CountryFeatureProps, type FlowFeatureProps } from './world';
import { HISTORY_INTERACTIVE, HISTORY_LAYER_IDS, HISTORY_SOURCES, buildHistoryBubbles, buildHistoryEvents, buildHistoryLayers, type HistoryBubbleProps, type HistoryEventProps } from './history';
import { EVENT_KIND_LABELS } from '../config/historyEvents';
import type { LocateStatus, UserLocation } from '../lib/nearby';
import { VESSEL_INTERACTIVE, VESSEL_LAYER_IDS, VESSEL_SOURCES, addVesselIcons, buildTrackData, buildVesselData, buildVesselLayers, type VesselFeatureProps } from './vessels';
import { VESSEL_LABELS, loadTracks, type TracksFile, type VesselsFile } from '../lib/ais';

/** Timeline state mirrored to the map while the History tab is open */
export interface MapHistory {
  data: HistoryFile;
  year: number;
  fuel: HistoryFuel;
  eventId: string | null;
}

interface Props {
  /** where the map starts when the URL has no #map= position */
  initialBounds: [number, number, number, number];
  /** px of the map covered on the left by the side panel (desktop) */
  leftInset?: number;
  /** what is in view (fields, production, regions) – reported when the map comes to rest */
  onView?: (v: ViewStats) => void;
  /** supplementary layer sources that are switched on (credits; their features are in the tiles) */
  extras: ExtraSource[];
  /** layer sources the user switched off – their features are filtered out */
  disabledSources: string[];
  /** pmtiles:// URLs of the vector tiles (null until tiles/index.json is loaded); wells = wellbores only */
  tilesUrl: { atlas: string | null; wells: string | null };
  layers: LayerState;
  selectedId: string | null;
  onSelect: (p: BaseProps | null) => void;
  /** a country was clicked on the world choropleth (ISO3) */
  onPickCountry: (code: string) => void;
  /** ISO3 of the country highlighted on the choropleth */
  selectedCountry: string | null;
  flyTo: { bbox: [number, number, number, number]; key: number; zoom?: number; instant?: boolean } | null;
  onHover: (info: { name: string; sub: string; x: number; y: number } | null) => void;
  /** field id → company share (0–100) when a company is in focus */
  companyShares: Record<string, number> | null;
  /** null = timeline off */
  history: MapHistory | null;
  /** a storyline marker was clicked */
  onPickEvent: (id: string) => void;
  /** incremented when a snapshot was rebuilt – all loaded sources are fetched again */
  dataVersion: number;
  /** px of the map covered by the mobile bottom sheet (0 on desktop) */
  bottomInset?: number;
  /** device position (Near me) – drawn as a blue dot */
  userLocation?: UserLocation | null;
  locateStatus?: LocateStatus;
  /** the "locate me" map button was pressed */
  onLocate?: () => void;
  /** the satellite/map toggle on the map was pressed */
  onToggleImagery?: () => void;
  /** compass heading of the device (degrees), shown as a view cone on the user dot */
  heading?: number | null;
  /** Near me search radius drawn around the user */
  nearbyCircle?: { lon: number; lat: number; km: number } | null;
  /** live tankers (AIS) – drawn while layers.tankers.on */
  vessels?: VesselsFile | null;
}

/** Camera from a #map=zoom/lat/lon[/bearing/pitch] link at page load (MapLibre's hash format). */
const START_CAMERA = (() => {
  const m = typeof location !== 'undefined' ? location.hash.match(/map=([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)(?:\/(-?[\d.]+))?(?:\/([\d.]+))?/) : null;
  if (!m) return null;
  return { zoom: Number(m[1]), center: [Number(m[3]), Number(m[2])] as [number, number], bearing: Number(m[4] ?? 0), pitch: Number(m[5] ?? 0) };
})();

const COARSE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

const PICK_ORDER = [...VESSEL_INTERACTIVE, HISTORY_INTERACTIVE[0], ...INTERACTIVE_LAYERS, HISTORY_INTERACTIVE[1], ...WORLD_INTERACTIVE];

/** A blank style used with ?basemap=none. */
const blank = (): StyleSpecification => ({
  version: 8,
  glyphs: glyphsUrl(),
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0b1220' } }],
});

/** set when the vector basemap failed to load (archive missing, offline) – the fallback land/water map is used from then on */
let basemapFailed = false;

/** The Energy Institute's requested citation for Statistical Review data (world energy, trade flows, history). */
const EI_CREDIT = 'Source: <a href="https://www.energyinst.org/statistical-review" target="_blank">Energy Institute Statistical Review of World Energy</a>';
const styleFor = (s: Pick<LayerState, 'basemap' | 'imagery'>): StyleSpecification | string =>
  new URLSearchParams(location.search).get('basemap') === 'none'
    ? blank()
    : s.imagery === 'satellite'
      ? { ...SATELLITE, glyphs: glyphsUrl() }
      : basemapStyle(s.basemap, basemapFailed);
const styleKey = (s: Pick<LayerState, 'basemap' | 'imagery'>) => `${s.basemap}/${s.imagery}`;

export default function MapView({ initialBounds, leftInset = 0, onView, extras, disabledSources, tilesUrl, layers, selectedId, onSelect, onPickCountry, selectedCountry, flyTo, onHover, companyShares, history, onPickEvent, dataVersion, bottomInset = 0, userLocation = null, locateStatus = 'off', onLocate, onToggleImagery, nearbyCircle = null, heading = null, vessels = null }: Props) {
  const vesselsRef = useRef(vessels);
  vesselsRef.current = vessels;
  const tracksRef = useRef<TracksFile | null>(null);
  const vesselTimer = useRef<number | null>(null);
  const insetRef = useRef(bottomInset);
  insetRef.current = bottomInset;
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const leftRef = useRef(leftInset);
  leftRef.current = leftInset;
  /** regions with fields in view – for the map credits */
  const regionIdsRef = useRef<string[]>([]);
  const extrasRef = useRef(extras);
  extrasRef.current = extras;
  const extrasKey = extras.map((e) => e.id).join(',');
  const scopeRef = useRef({ disabled: disabledSources, active: extras.map((e) => e.id) });
  scopeRef.current = { disabled: disabledSources, active: extras.map((e) => e.id) };
  const tilesUrlRef = useRef(tilesUrl);
  tilesUrlRef.current = tilesUrl;
  const attributionRef = useRef<maplibregl.AttributionControl | null>(null);
  /** world/history mode the map credits were last built for */
  const creditKeyRef = useRef('');
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const historyRef = useRef(history);
  historyRef.current = history;
  const selectedRef = useRef<{ sourceLayer: string; id: string } | null>(null);
  const selIdRef = useRef(selectedId);
  selIdRef.current = selectedId;
  const selCountryRef = useRef(selectedCountry);
  selCountryRef.current = selectedCountry;
  const appliedCountry = useRef<string | null>(null);
  const sharesRef = useRef(companyShares);
  sharesRef.current = companyShares;
  const cb = useRef({ onSelect, onHover, onPickCountry, onPickEvent, onLocate, onToggleImagery, onView });
  cb.current = { onSelect, onHover, onPickCountry, onPickEvent, onLocate, onToggleImagery, onView };
  const imageryBtn = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef(heading);
  headingRef.current = heading;
  const circleRef = useRef(nearbyCircle);
  circleRef.current = nearbyCircle;
  const userMarker = useRef<maplibregl.Marker | null>(null);
  const locateBtn = useRef<HTMLButtonElement | null>(null);
  const userLocRef = useRef(userLocation);
  userLocRef.current = userLocation;
  const locateStatusRef = useRef(locateStatus);
  locateStatusRef.current = locateStatus;
  // world layer data (independent of the region, so it survives map re-creation)
  const worldCountries = useRef<{ polygons: GeoJSON.FeatureCollection; labels: GeoJSON.FeatureCollection; energy: CountriesFile } | null>(null);
  const worldFlowsFuel = useRef<string | null>(null);
  const dashTimer = useRef<number | null>(null);
  // `map.isStyleLoaded()` can still be false inside `style.load` (sprite/glyphs pending),
  // so we track style readiness ourselves to avoid skipping the initial layer setup.
  const styleReady = useRef(false);

  // --- init -----------------------------------------------------------------
  useEffect(() => {
    registerPmtiles();
    selectedRef.current = null;
    appliedCountry.current = null;
    appliedShares.current = {};
    const desktop = window.innerWidth > 800;
    const map = new maplibregl.Map({
      container: ref.current!,
      style: styleFor(layers),
      // a shared #map= position wins; read once at load, since a first map instance (React strict mode)
      // rewrites the hash with its own start view before the real one is created
      ...(START_CAMERA ? { center: START_CAMERA.center, zoom: START_CAMERA.zoom, bearing: START_CAMERA.bearing, pitch: START_CAMERA.pitch } : { bounds: initialBounds }),
      fitBoundsOptions: { padding: desktop ? { top: 110, bottom: 40, left: leftRef.current + 40, right: 40 } : { top: 120, bottom: insetRef.current + 20, left: 16, right: 16 } },
      // phones: no accidental rotation/tilt with two fingers, and keep the canvas light on retina screens
      pitchWithRotate: desktop,
      dragRotate: desktop,
      touchPitch: desktop,
      maxPitch: desktop ? 60 : 0,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      attributionControl: false,
      hash: 'map',
    });
    mapRef.current = map;
    styleReady.current = false;
    if (!desktop) map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false, showCompass: desktop }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    map.addControl(
      new MapButtons([
        { className: 'imagery-btn', html: GLOBE_SVG, onClick: () => cb.current.onToggleImagery?.(), ref: (btn) => { imageryBtn.current = btn; paintImagery(btn, layersRef.current.imagery); } },
        { className: 'locate-btn', onClick: () => cb.current.onLocate?.(), ref: (btn) => { locateBtn.current = btn; paintLocate(btn, locateStatusRef.current); } },
      ]),
      'bottom-right',
    );
    userMarker.current = null;
    placeUserMarker(map);
    // a control of a previous map instance (React strict mode mounts twice) cannot be removed from this one
    attributionRef.current = null;
    setAttribution(map);
    (window as unknown as { __map: MLMap }).__map = map;

    map.on('style.load', () => {
      styleReady.current = true;
      addFacilityIcons(map);
      addFlowArrowIcons(map);
      addVesselIcons(map);
      syncLayers(map);
    });
    map.on('error', (e) => {
      // The vector basemap archive cannot be read (not published yet, offline …): switch to the land/water
      // fallback once. If a style itself cannot load, end with a blank background.
      const sourceId = (e as { sourceId?: string }).sourceId;
      if (sourceId === BASEMAP_SOURCE && !basemapFailed) {
        basemapFailed = true;
        console.warn('Basemap unavailable – using the simple land/water map', e.error);
        map.setStyle(fallbackStyle(layersRef.current.basemap));
      } else if (!map.isStyleLoaded() && !basemapFailed && /style/i.test(String(e.error?.message ?? ''))) {
        // the CARTO style itself cannot load (CDN down, offline): land/water fallback
        basemapFailed = true;
        map.setStyle(fallbackStyle(layersRef.current.basemap));
      }
    });

    // hover
    let hovered: MapGeoJSONFeature | null = null;
    const clearHover = () => {
      if (hovered?.id != null) map.setFeatureState({ source: hovered.source, sourceLayer: hovered.sourceLayer, id: hovered.id }, { hover: false });
      hovered = null;
    };
    map.on('mousemove', (e) => {
      const f = pick(map, e.point);
      if (f?.id !== hovered?.id || f?.source !== hovered?.source || f?.sourceLayer !== hovered?.sourceLayer) {
        clearHover();
        if (f && f.id != null) {
          map.setFeatureState({ source: f.source, sourceLayer: f.sourceLayer, id: f.id }, { hover: true });
          hovered = f;
        }
      }
      map.getCanvas().style.cursor = f ? 'pointer' : '';
      cb.current.onHover(f ? { ...hoverText(f, layersRef.current), x: e.point.x, y: e.point.y } : null);
    });
    map.on('mouseout', () => {
      clearHover();
      cb.current.onHover(null);
    });
    map.on('click', (e) => {
      // flows and history bubbles are hover-only: a click goes to what is underneath
      const f = pick(map, e.point, (layerId) => layerId !== 'world-flows-hit' && layerId !== 'history-bubbles-circle');
      if (f?.source === WORLD_SOURCES.countries) cb.current.onPickCountry((f.properties as CountryFeatureProps).code);
      else if (f?.source === HISTORY_SOURCES.events) cb.current.onPickEvent((f.properties as HistoryEventProps).id);
      else if (f?.sourceLayer === 'prodclusters' && Number(f.properties.n) > 1) {
        // a merged bubble: zoom in until its fields come apart
        const [w, s, e, n] = String(f.properties.bb).split(',').map(Number);
        const desktop = window.innerWidth > 800;
        const pad = { top: desktop ? 120 : 130, bottom: desktop ? 80 : Math.min(insetRef.current + 30, window.innerHeight - 140), left: desktop ? leftRef.current + 40 : 30, right: desktop ? 80 : 30 };
        map.fitBounds([w, s, e, n], { padding: pad, maxZoom: CLUSTER_UNTIL + 1, minZoom: Math.min(CLUSTER_UNTIL, map.getZoom() + 2) } as maplibregl.FitBoundsOptions);
      } else cb.current.onSelect(f ? asProps(f) : null);
    });

    // what is in view: recomputed when the map comes to rest after a move or new tiles
    let viewDirty = true;
    map.on('moveend', () => { viewDirty = true; });
    map.on('sourcedata', (e) => { if (e.sourceId === ATLAS && e.isSourceLoaded) viewDirty = true; });
    map.on('idle', () => {
      if (!viewDirty || !map.getSource(ATLAS)) return;
      viewDirty = false;
      const v = viewStats(map);
      const key = v.regions.map((r) => r.id).join(',');
      if (key !== regionIdsRef.current.join(',')) {
        regionIdsRef.current = v.regions.map((r) => r.id);
        setAttribution(map);
      }
      cb.current.onView?.(v);
    });

    return () => {
      styleReady.current = false;
      stopDashAnimation();
      stopVesselTimer();
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Credits for the regions in view, the layer sources that are switched on and the world data in use. */
  function setAttribution(map: MLMap) {
    const regionConfigs = regionIdsRef.current.map((id) => REGIONS.find((x) => x.id === id) ?? regionById(id));
    const credits = [
      // World energy / History: country figures and trade flows come from the Energy Institute – credited first
      ...(layersRef.current.mode !== 'regions' || historyRef.current ? [EI_CREDIT] : []),
      ...regionConfigs.map((r) => `Data © <a href="${r.sourceUrl ?? '#'}" target="_blank">${r.sourceShort ?? r.source ?? ''}</a>${r.licence ? ` (${r.licence})` : ''}`),
      ...extrasRef.current
        .filter((e) => regionIdsRef.current.some((r) => e.regions.includes(r)))
        .map((e) => `<a href="${e.url ?? '#'}" target="_blank">${e.attribution ?? e.label}</a>${e.licence ? ` (${e.licence})` : ''}`),
    ];
    if (attributionRef.current) map.removeControl(attributionRef.current);
    attributionRef.current = new maplibregl.AttributionControl({ compact: true, customAttribution: [...new Set(credits)].join(' · ') });
    map.addControl(attributionRef.current);
    // the credit list is long: start collapsed (the ⓘ button opens it) instead of covering the map
    requestAnimationFrame(() => map.getContainer().querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
  }

  /** (Re)creates all sources & layers – called on style load and on layer state changes. */
  function syncLayers(map: MLMap) {
    if (!styleReady.current) return;
    const state = layersRef.current;
    const history = historyRef.current;
    const specs = buildLayers(state, !!sharesRef.current, history ? { year: history.year, present: history.data.to } : undefined);
    const showRegions = state.mode !== 'world';
    // the timeline replaces the present-day world layers with its own bubbles
    const showWorld = state.mode !== 'regions' && !history;
    const creditKey = `${state.mode}|${!!history}`;
    if (creditKey !== creditKeyRef.current) {
      creditKeyRef.current = creditKey;
      setAttribution(map);
    }

    // one vector source holds every infrastructure layer of every region (see scripts/build-tiles.mjs);
    // the wellbores have their own archive, only added (and downloaded) while that layer is on
    const urls = tilesUrlRef.current;
    if (!map.getSource(ATLAS) && urls.atlas) map.addSource(ATLAS, { type: 'vector', url: urls.atlas, promoteId: 'id' });
    if (!map.getSource(ATLAS_WELLS) && urls.wells && state.visible.wellbores) map.addSource(ATLAS_WELLS, { type: 'vector', url: urls.wells, promoteId: 'id' });

    // Remove + re-add our layers so paint/filter updates apply (cheap: geojson sources stay).
    if (showWorld) syncWorldSources(map);
    const worldSpecs = showWorld ? buildWorldLayers(state.world, darkMap(state)) : [];
    if (history) syncHistorySources(map, history);
    const historySpecs = history ? buildHistoryLayers(history.fuel, darkMap(state)) : [];
    for (const id of [...WORLD_LAYER_IDS, ...HISTORY_LAYER_IDS]) if (map.getLayer(id)) map.removeLayer(id);
    for (const { layer } of specs) if (map.getLayer(layer.id)) map.removeLayer(layer.id);
    // world layers go underneath the regional data, the timeline on top
    const allSpecs = [
      ...worldSpecs.map((layer) => ({ group: 'world' as const, layer })),
      ...(showRegions ? specs.map(({ group, layer }) => ({ group, layer: toAtlas(layer) })) : []),
      ...historySpecs.map((layer) => ({ group: 'history' as const, layer })),
    ];
    for (const { group, layer } of allSpecs) {
      if (group !== 'world' && group !== 'history' && !state.visible[group]) continue;
      // present-day production bubbles make no sense in 1950 – the timeline's country bubbles take their place
      if (history && (group === 'bubbles' || group === 'flaring' || group === 'density')) continue;
      if (!map.getSource((layer as { source: string }).source)) continue;
      // place our layers below the basemap's place labels when possible
      const before = map.getStyle().layers?.find((l) => l.type === 'symbol' && /place|label/i.test(l.id) && !allSpecs.some((s) => s.layer.id === l.id))?.id;
      map.addLayer(layer, layer.type === 'symbol' ? undefined : before);
    }
    applyCircle(map);
    if (showWorld && state.world.flows) startDashAnimation(map);
    else stopDashAnimation();
    applySelected(map);
    applyShares(map);
    syncVessels(map);
  }

  // --- live tankers ------------------------------------------------------------
  const vesselsShown = () => {
    const t = layersRef.current.tankers;
    return !!t?.on && !historyRef.current && !!vesselsRef.current;
  };
  const selectedMmsi = () => (selIdRef.current?.startsWith('ais-') ? Number(selIdRef.current.slice(4)) : null);

  /** Sources + layers of the tankers, on top of everything else; starts the movement timer. */
  function syncVessels(map: MLMap) {
    if (!styleReady.current) return;
    for (const id of VESSEL_LAYER_IDS) if (map.getLayer(id)) map.removeLayer(id);
    if (!vesselsShown()) {
      stopVesselTimer();
      return;
    }
    for (const id of Object.values(VESSEL_SOURCES)) {
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: id === VESSEL_SOURCES.vessels ? 'id' : undefined });
    }
    for (const layer of buildVesselLayers(darkMap(layersRef.current))) map.addLayer(layer);
    const t = layersRef.current.tankers;
    if (t.tracks || selectedMmsi() != null) {
      loadTracks().then((tracks) => {
        tracksRef.current = tracks;
        if (mapRef.current === map) updateVessels(map, true);
      });
    }
    updateVessels(map, true);
    startVesselTimer(map);
  }

  /** Move every ship to its estimated position now (and redraw the tracks, which end there). */
  function updateVessels(map: MLMap, withTracks = false) {
    const data = vesselsRef.current;
    const src = map.getSource(VESSEL_SOURCES.vessels) as GeoJSONSource | undefined;
    if (!data || !src) return;
    const { cats, tracks } = layersRef.current.tankers;
    const now = Date.now() / 1000;
    src.setData(buildVesselData(data.vessels, cats, now));
    if (withTracks) {
      const only = tracks ? null : selectedMmsi();
      const trackSrc = map.getSource(VESSEL_SOURCES.tracks) as GeoJSONSource | undefined;
      trackSrc?.setData(tracks || only != null ? buildTrackData(tracksRef.current, data.vessels, cats, only, now) : { type: 'FeatureCollection', features: [] });
    }
  }

  function startVesselTimer(map: MLMap) {
    if (vesselTimer.current != null) return;
    let n = 0;
    vesselTimer.current = window.setInterval(() => {
      if (mapRef.current !== map || !map.getSource(VESSEL_SOURCES.vessels)) return stopVesselTimer();
      if (document.hidden) return;
      // ships move a few metres per second: a step every 3 s is smooth enough at any zoom a person uses
      updateVessels(map, ++n % 10 === 0);
    }, 3000);
  }
  function stopVesselTimer() {
    if (vesselTimer.current != null) window.clearInterval(vesselTimer.current);
    vesselTimer.current = null;
  }


  /**
   * Layer specs from layers.ts name a GeoJSON-style source ("fields", "facilities" …); here they read
   * the matching source layer of the vector tiles, limited to the layer
   * sources that are switched on.
   */
  function toAtlas<T extends LayerSpecification>(layer: T): T {
    const src = (layer as { source?: string }).source as SourceId | undefined;
    if (!src || !(src in SOURCES)) return layer;
    const { disabled, active } = scopeRef.current;
    const scope: unknown[] = ['all'];
    if (disabled.length) scope.push(['!', ['in', ['coalesce', ['get', 'src'], ''], ['literal', disabled]]]);
    // a feature replaced by a layer source that is on (e.g. an unnamed satellite platform)
    scope.push(['!', ['in', ['coalesce', ['get', 'sup'], ''], ['literal', active]]]);
    const countries = layersRef.current.countries ?? [];
    if (countries.length) scope.push(['in', ['coalesce', ['get', 'country'], ''], ['literal', countries]]);
    const own = (layer as { filter?: unknown }).filter;
    if (own) scope.push(own);
    return { ...layer, source: sourceOf(src), 'source-layer': src, filter: scope as FilterSpecification } as T;
  }

  /** History sources: one bubble per country for the selected year and the storyline markers up to it. */
  function syncHistorySources(map: MLMap, history: MapHistory) {
    for (const [id, promoteId] of [[HISTORY_SOURCES.bubbles, 'code'], [HISTORY_SOURCES.events, 'id']] as const) {
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId });
    }
    (map.getSource(HISTORY_SOURCES.bubbles) as GeoJSONSource).setData(buildHistoryBubbles(history.data, history.fuel, history.year));
    (map.getSource(HISTORY_SOURCES.events) as GeoJSONSource).setData(buildHistoryEvents(history.year, history.eventId));
  }

  /** Year changes while dragging the slider: update data + filters in place instead of rebuilding every layer. */
  function applyHistoryYear(map: MLMap) {
    const history = historyRef.current;
    if (!history || !styleReady.current || !map.getSource(HISTORY_SOURCES.bubbles)) return;
    syncHistorySources(map, history);
    const specs = buildLayers(layersRef.current, !!sharesRef.current, { year: history.year, present: history.data.to });
    for (const { layer } of specs) {
      const l = toAtlas(layer);
      if (map.getLayer(l.id) && 'filter' in l) map.setFilter(l.id, l.filter as FilterSpecification);
    }
  }

  /** Lazily loads the global country / trade data the first time the world layers are switched on. */
  function syncWorldSources(map: MLMap) {
    const world = layersRef.current.world;
    const ensure = (id: string, promoteId: string) => {
      const created = !map.getSource(id);
      if (created) map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId });
      return { source: map.getSource(id) as GeoJSONSource, created };
    };
    if (world.countries) {
      const polygons = ensure(WORLD_SOURCES.countries, 'code');
      const labels = ensure(WORLD_SOURCES.labels, 'code');
      if (worldCountries.current) {
        if (polygons.created) polygons.source.setData(worldCountries.current.polygons);
        if (labels.created) labels.source.setData(worldCountries.current.labels);
      } else {
        Promise.all([loadCountryOutlines(), loadCountries()])
          .then(([outlines, energy]) => {
            worldCountries.current = { ...buildCountriesData(outlines, energy), energy };
            if (mapRef.current === map && map.getSource(WORLD_SOURCES.countries)) {
              polygons.source.setData(worldCountries.current.polygons);
              labels.source.setData(worldCountries.current.labels);
              applySelected(map);
            }
          })
          .catch((error) => console.error('Unable to load country outlines', error));
      }
    }
    if (world.flows) {
      const flows = ensure(WORLD_SOURCES.flows, 'id');
      const nodes = ensure(WORLD_SOURCES.nodes, 'id');
      const key = world.fuel;
      if (worldFlowsFuel.current !== key || flows.created || nodes.created) {
        worldFlowsFuel.current = key;
        loadTrade()
          .then((trade) => {
            if (mapRef.current !== map || worldFlowsFuel.current !== key || !map.getSource(WORLD_SOURCES.flows)) return;
            const data = buildFlowsData(trade, world.fuel);
            flows.source.setData(data.flows);
            nodes.source.setData(data.nodes);
          })
          .catch((error) => console.error('Unable to load trade flows', error));
      }
    } else worldFlowsFuel.current = null;
  }

  function startDashAnimation(map: MLMap) {
    if (dashTimer.current != null) return;
    let step = 0;
    const tick = () => {
      if (mapRef.current !== map || !map.getLayer('world-flows-dash')) {
        dashTimer.current = null;
        return;
      }
      step = (step + 1) % DASH_SEQUENCE.length;
      map.setPaintProperty('world-flows-dash', 'line-dasharray', DASH_SEQUENCE[step]);
      dashTimer.current = window.setTimeout(tick, 70);
    };
    dashTimer.current = window.setTimeout(tick, 70);
  }
  function stopDashAnimation() {
    if (dashTimer.current != null) window.clearTimeout(dashTimer.current);
    dashTimer.current = null;
  }

  const appliedShares = useRef<Record<string, number>>({});
  function applyShares(map: MLMap) {
    const next = sharesRef.current ?? {};
    if (!map.getSource(ATLAS)) return;
    for (const sourceLayer of ['fields', 'fieldpoints'] as const) {
      for (const id of Object.keys(appliedShares.current)) if (!(id in next)) map.setFeatureState({ source: ATLAS, sourceLayer, id }, { cshare: 0 });
      for (const [id, v] of Object.entries(next)) map.setFeatureState({ source: ATLAS, sourceLayer, id }, { cshare: v });
    }
    appliedShares.current = next;
  }

  function applySelected(map: MLMap) {
    if (map.getSource(WORLD_SOURCES.countries)) {
      if (appliedCountry.current) map.setFeatureState({ source: WORLD_SOURCES.countries, id: appliedCountry.current }, { selected: false });
      if (selCountryRef.current) map.setFeatureState({ source: WORLD_SOURCES.countries, id: selCountryRef.current }, { selected: true });
      appliedCountry.current = selCountryRef.current;
    }
    const prev = selectedRef.current;
    const hasAtlas = !!map.getSource(ATLAS);
    if (prev && map.getSource(sourceOf(prev.sourceLayer))) {
      map.setFeatureState({ source: sourceOf(prev.sourceLayer), sourceLayer: prev.sourceLayer, id: prev.id }, { selected: false });
      if (prev.sourceLayer === 'fields') map.setFeatureState({ source: ATLAS, sourceLayer: 'fieldpoints', id: prev.id }, { selected: false });
    }
    selectedRef.current = null;
    const selectedId = selIdRef.current;
    if (!selectedId || !hasAtlas) return;
    // ids look like "<region>-<kind>-…"; OGIM / flaring ids are "ogim-…" / "flare-…"
    const kind = selectedId.startsWith('ogim-') ? 'facility' : selectedId.startsWith('flare-') ? 'flare' : selectedId.split('-')[1];
    const sourceLayer = kindToSource[kind];
    if (sourceLayer && map.getSource(sourceOf(sourceLayer))) {
      map.setFeatureState({ source: sourceOf(sourceLayer), sourceLayer, id: selectedId }, { selected: true });
      if (sourceLayer === 'fields') map.setFeatureState({ source: ATLAS, sourceLayer: 'fieldpoints', id: selectedId }, { selected: true });
      selectedRef.current = { sourceLayer, id: selectedId };
    }
  }

  // --- react to state changes -----------------------------------------------
  const prevBasemap = useRef(styleKey(layers));
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (prevBasemap.current !== styleKey(layers)) {
      prevBasemap.current = styleKey(layers);
      styleReady.current = false;
      map.setStyle(styleFor(layers)); // style.load → syncLayers
      if (imageryBtn.current) paintImagery(imageryBtn.current, layers.imagery);
    } else {
      syncLayers(map);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, !!companyShares, !!history, history?.fuel]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && history) applyHistoryYear(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history?.year, history?.eventId, history?.data]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && styleReady.current) applyShares(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyShares]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && styleReady.current) applySelected(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, selectedCountry]);

  // new AIS file, or a ship (de)selected: redraw ships and tracks
  useEffect(() => {
    const map = mapRef.current;
    if (map && styleReady.current) syncVessels(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vessels, selectedId?.startsWith('ais-') ? selectedId : null]);

  // a layer source was switched on/off: new filters and credits (the features are already in the tiles)
  const scopeKey = `${extrasKey}|${disabledSources.join(',')}`;
  const firstScope = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (firstScope.current) { firstScope.current = false; return; }
    if (!map) return;
    setAttribution(map);
    if (styleReady.current) syncLayers(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);

  // new tiles (first load or a rebuilt snapshot): swap the vector source; world/trade layers reload lazily
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (dataVersion) { worldCountries.current = null; worldFlowsFuel.current = null; }
    if (!styleReady.current) return;
    for (const src of [ATLAS, ATLAS_WELLS]) {
      if (!map.getSource(src)) continue;
      for (const l of map.getStyle().layers ?? []) if ((l as { source?: string }).source === src) map.removeLayer(l.id);
      map.removeSource(src);
    }
    syncLayers(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tilesUrl.atlas, tilesUrl.wells, dataVersion]);

  // --- user position ---------------------------------------------------------
  function placeUserMarker(map: MLMap) {
    const loc = userLocRef.current;
    if (!loc) {
      userMarker.current?.remove();
      userMarker.current = null;
      return;
    }
    if (!userMarker.current) {
      const el = document.createElement('div');
      el.className = 'user-dot';
      el.innerHTML = '<span class="user-cone"></span>';
      userMarker.current = new maplibregl.Marker({ element: el }).setLngLat([loc.lon, loc.lat]).addTo(map);
    }
    userMarker.current.setLngLat([loc.lon, loc.lat]);
    const el = userMarker.current.getElement();
    el.title = `You are here (±${Math.round(loc.accuracy)} m)`;
    el.classList.toggle('stale', locateStatusRef.current !== 'on');
    const h = headingRef.current;
    el.classList.toggle('has-heading', h != null);
    // rotate with the map's bearing so the cone points the right way on a rotated map
    if (h != null) el.style.setProperty('--heading', `${h - map.getBearing()}deg`);
  }
  /** Transparent disc + dashed ring for the Near me radius, drawn underneath the infrastructure. */
  function applyCircle(map: MLMap) {
    if (!styleReady.current) return;
    const c = circleRef.current;
    const data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: c ? [circlePolygon(c.lon, c.lat, c.km)] : [] };
    const src = map.getSource('nearby-circle') as GeoJSONSource | undefined;
    if (src) src.setData(data);
    else map.addSource('nearby-circle', { type: 'geojson', data });
    const below = map.getStyle().layers?.find((l) => 'source' in l && Object.keys(SOURCES).includes(String(l.source)))?.id;
    if (!map.getLayer('nearby-circle-fill')) {
      map.addLayer({ id: 'nearby-circle-fill', type: 'fill', source: 'nearby-circle', paint: { 'fill-color': '#2f7de1', 'fill-opacity': 0.08 } }, below);
      map.addLayer({ id: 'nearby-circle-line', type: 'line', source: 'nearby-circle', paint: { 'line-color': '#2f7de1', 'line-width': 2, 'line-opacity': 0.8, 'line-dasharray': [3, 2] } }, below);
    }
  }
  useEffect(() => {
    if (mapRef.current) applyCircle(mapRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearbyCircle?.lon, nearbyCircle?.lat, nearbyCircle?.km]);

  useEffect(() => {
    if (mapRef.current) placeUserMarker(mapRef.current);
    if (locateBtn.current) paintLocate(locateBtn.current, locateStatus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userLocation, locateStatus, heading]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo) return;
    const [w, s, e, n] = flyTo.bbox;
    const desktop = window.innerWidth > 800;
    const bottom = desktop ? 80 : Math.min(insetRef.current + 30, window.innerHeight - 140);
    const pad = { top: desktop ? 120 : 130, bottom, left: desktop ? leftRef.current + 40 : 30, right: desktop ? 80 : 30 };
    // shared links jump straight there: an animated flight loads tiles for every zoom level on the way
    const duration = flyTo.instant ? 0 : 1200;
    if (w === e && s === n) map.flyTo({ center: [w, s], zoom: flyTo.zoom ?? Math.max(map.getZoom(), 10), padding: pad, duration });
    else map.fitBounds([w, s, e, n], { padding: pad, maxZoom: 11, duration });
  }, [flyTo]);

  return <div ref={ref} className="map" />;
}

/** Vector sources (scripts/build-tiles.mjs): every infrastructure layer, and the wellbores apart. */
const ATLAS = 'atlas';
const ATLAS_WELLS = 'atlas-wells';
const sourceOf = (sourceLayer: string) => (sourceLayer === 'wellbores' ? ATLAS_WELLS : ATLAS);

const kindToSource: Record<string, SourceId> = {
  field: 'fields',
  discovery: 'discoveries',
  facility: 'facilities',
  pipeline: 'pipelines',
  wellbore: 'wellbores',
  licence: 'licences',
  flare: 'flares',
};

function pick(map: MLMap, point: maplibregl.Point, include: (layerId: string) => boolean = () => true): MapGeoJSONFeature | undefined {
  const layers = PICK_ORDER.filter((l) => include(l) && map.getLayer(l));
  if (!layers.length) return;
  // fingers are less precise than a mouse pointer
  const r = COARSE ? 14 : 6;
  const feats = map.queryRenderedFeatures(
    [
      [point.x - r, point.y - r],
      [point.x + r, point.y + r],
    ],
    { layers },
  );
  // queryRenderedFeatures returns top-most first; enforce our own priority
  feats.sort((a, b) => PICK_ORDER.indexOf(a.layer.id) - PICK_ORDER.indexOf(b.layer.id));
  return feats[0];
}

/** Bubbles (fieldpoints) carry a subset of field props – treat them as fields. */
function asProps(f: MapGeoJSONFeature): BaseProps {
  // vector tiles store arrays/objects as JSON strings
  const p = Object.fromEntries(
    Object.entries(f.properties).map(([k, v]) => [k, typeof v === 'string' && (v.startsWith('[') || v.startsWith('{')) ? safeJson(v) : v]),
  ) as BaseProps;
  if (f.sourceLayer === 'prodclusters') return { ...p, id: String(p.top ?? p.id), kind: 'field' };
  return f.sourceLayer === 'fieldpoints' ? { ...p, kind: 'field' } : p;
}

function safeJson(v: string): unknown {
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

/**
 * Fields in view, from the production bubbles in the loaded tiles (whatever layers are shown). At low
 * zoom the tiles hold only the larger fields (scripts/build-tiles.mjs), which carry almost all output.
 */
function viewStats(map: MLMap): ViewStats {
  const b = map.getBounds();
  const w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
  const lonIn = (x: number) => {
    if (e - w >= 360) return true;
    let v = x;
    while (v < w) v += 360;
    while (v > w + 360) v -= 360;
    return v <= e;
  };
  const seen = new Set<string>();
  const fields: ViewStats['fields'] = [];
  for (const f of map.querySourceFeatures(ATLAS, { sourceLayer: 'fieldpoints' })) {
    const p = f.properties as Record<string, unknown>;
    const id = String(p.id ?? f.id ?? '');
    if (!id || seen.has(id) || f.geometry.type !== 'Point') continue;
    seen.add(id);
    const [x, y] = f.geometry.coordinates;
    if (y < s || y > n || !lonIn(x)) continue;
    if (p.status === 'Shut down') continue;
    fields.push({ id, name: String(p.name ?? ''), hc: String(p.hc ?? ''), oe12: Number(p.oe12) || 0, operator: p.operator ? String(p.operator) : null, region: String(p.region ?? ''), country: p.country ? String(p.country) : null, lon: x, lat: y });
  }
  fields.sort((a, b) => b.oe12 - a.oe12);
  const byRegion = new Map<string, { id: string; oe12: number; fields: number }>();
  const byOperator = new Map<string, { name: string; oe12: number; fields: number }>();
  for (const f of fields) {
    const r = byRegion.get(f.region) ?? { id: f.region, oe12: 0, fields: 0 };
    r.oe12 += f.oe12;
    r.fields++;
    byRegion.set(f.region, r);
    if (f.operator && f.oe12 > 0) {
      const o = byOperator.get(f.operator) ?? { name: f.operator, oe12: 0, fields: 0 };
      o.oe12 += f.oe12;
      o.fields++;
      byOperator.set(f.operator, o);
    }
  }
  return {
    zoom: map.getZoom(),
    bounds: [w, s, e, n],
    fields: fields.slice(0, 300),
    fieldCount: fields.length,
    producing: fields.filter((f) => f.oe12 > 0).length,
    countries: new Set(fields.map((f) => f.country).filter(Boolean)).size,
    oe12: fields.reduce((a, f) => a + f.oe12, 0),
    regions: [...byRegion.values()].sort((a, b) => b.oe12 - a.oe12 || b.fields - a.fields),
    operators: [...byOperator.values()].sort((a, b) => b.oe12 - a.oe12).slice(0, 10),
  };
}

const twh = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v).toLocaleString('en')} TWh`);

function hoverText(f: MapGeoJSONFeature, state: LayerState): { name: string; sub: string } {
  if (f.source === VESSEL_SOURCES.vessels) {
    const p = f.properties as VesselFeatureProps;
    const label = VESSEL_LABELS[p.cat].replace(/s$/, '');
    const speed = p.sog != null && p.sog >= 1 ? ` · ${p.sog.toFixed(1)} kn` : ' · stopped';
    return { name: p.name, sub: `${label}${speed}${p.dest ? ` → ${p.dest}` : ''}` };
  }
  if (f.source === HISTORY_SOURCES.bubbles) {
    const p = f.properties as HistoryBubbleProps;
    return { name: p.name, sub: p.sub };
  }
  if (f.source === HISTORY_SOURCES.events) {
    const p = f.properties as HistoryEventProps;
    return { name: p.title, sub: `${p.year} · ${EVENT_KIND_LABELS[p.kind as keyof typeof EVENT_KIND_LABELS] ?? p.kind} · click for the story` };
  }
  if (f.source === WORLD_SOURCES.flows) {
    const p = f.properties as FlowFeatureProps;
    return { name: p.name, sub: p.sub };
  }
  if (f.source === WORLD_SOURCES.countries) {
    const p = f.properties as CountryFeatureProps;
    const { fuel } = state.world;
    const c = { code: p.code, name: p.name, oilProductionTwh: p.oilProd ?? undefined, gasProductionTwh: p.gasProd ?? undefined, oilConsumptionTwh: p.oilCons ?? undefined, gasConsumptionTwh: p.gasCons ?? undefined };
    const net = countryMetric(c, fuel, 'balance');
    const fuelLabel = fuel === 'total' ? 'oil + gas' : fuel;
    return {
      name: p.name,
      sub: `${fuelLabel} · produces ${twh(countryMetric(c, fuel, 'production'))} · consumes ${twh(countryMetric(c, fuel, 'consumption'))}${net == null ? '' : ` · net ${net >= 0 ? 'exporter' : 'importer'} ${twh(Math.abs(net))}`}`,
    };
  }
  if (f.sourceLayer === 'prodclusters') {
    const n = Number(f.properties.n) || 1;
    const kboed = Math.round(Number(f.properties.oe12) * 17.23);
    return n > 1
      ? { name: `${f.properties.name} + ${n - 1} more field${n > 2 ? 's' : ''}`, sub: `${kboed.toLocaleString('en')} kboe/d together · click to zoom in` }
      : { name: String(f.properties.name), sub: `Field · ${kboed.toLocaleString('en')} kboe/d` };
  }
  const p = asProps(f);
  const kindLabel: Record<string, string> = {
    field: 'Field',
    discovery: 'Discovery',
    facility: 'Facility',
    pipeline: 'Pipeline',
    wellbore: 'Wellbore',
    licence: 'Production licence',
    flare: 'Gas flaring',
  };
  let sub = kindLabel[p.kind] ?? p.kind;
  if (p.kind === 'field' && typeof p.oe12 === 'number' && p.oe12 > 0) sub += ` · ${p.oe12.toFixed(2)} MSm³ o.e. last 12 mo`;
  else if (p.kind === 'facility') sub += ` · ${String(p.type ?? '').toLowerCase()}`;
  else if (p.kind === 'flare') sub = `Gas flaring · ${Number(p.latest ?? 0).toFixed(1)} million m³ in ${Number(p.from) + (Array.isArray(p.vols) ? p.vols.length : 1) - 1}`;
  else if (p.kind === 'pipeline') sub += ` · ${p.medium ?? ''} ${p.dimension ? `${p.dimension}"` : ''}`;
  else if (p.status) sub += ` · ${String(p.status).toLowerCase()}`;
  return { name: p.name, sub };
}

/** Map buttons that stay visible on phones: satellite/map toggle and "Near me" location. */
class MapButtons implements maplibregl.IControl {
  private el: HTMLDivElement | null = null;
  constructor(private buttons: { className: string; html?: string; onClick: () => void; ref: (btn: HTMLButtonElement) => void }[]) {}
  onAdd() {
    const el = document.createElement('div');
    el.className = 'maplibregl-ctrl maplibregl-ctrl-group locate-ctrl';
    for (const b of this.buttons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = b.className;
      btn.innerHTML = b.html ?? '<span class="ico" aria-hidden="true"></span>';
      btn.addEventListener('click', b.onClick);
      el.appendChild(btn);
      b.ref(btn);
    }
    this.el = el;
    return el;
  }
  onRemove() {
    this.el?.remove();
    this.el = null;
  }
}

const GLOBE_SVG =
  '<svg class="ico-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8">' +
  '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M4.5 7.5h15M4.5 16.5h15"/></svg>';

function paintImagery(btn: HTMLButtonElement, imagery: LayerState['imagery']) {
  btn.classList.toggle('on', imagery === 'satellite');
  const label = imagery === 'satellite' ? 'Show the map' : 'Show satellite imagery';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

/** 64-gon approximating a circle of `km` around a point (good enough at any latitude below ~85°). */
function circlePolygon(lon: number, lat: number, km: number): GeoJSON.Feature<GeoJSON.Polygon> {
  const ring: [number, number][] = [];
  const dLat = km / 110.574;
  const dLon = km / (111.32 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    ring.push([lon + dLon * Math.sin(a), lat + dLat * Math.cos(a)]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

function paintLocate(btn: HTMLButtonElement, status: LocateStatus) {
  btn.classList.toggle('on', status === 'on');
  btn.classList.toggle('asking', status === 'asking');
  const label = status === 'on' ? 'Show what is near me' : status === 'asking' ? 'Finding your position…' : 'Show my location';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}
