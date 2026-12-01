import { useEffect, useRef } from 'react';
import maplibregl, { type FilterSpecification, type GeoJSONSource, type LayerSpecification, type Map as MLMap, type MapGeoJSONFeature, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BASEMAPS, INTERACTIVE_LAYERS, SOURCES, buildLayers, type SourceId } from './layers';
import type { ExtraSource } from '../lib/extras';
import { registerPmtiles } from '../lib/tiles';
import { loadCountries, loadCountryOutlines, loadTrade } from '../lib/data';
import { countryMetric } from '../lib/energy';
import type { BaseProps, HistoryFile, HistoryFuel, LayerState, CountriesFile } from '../types';
import { REGIONS, regionById } from '../config/regions';
import { addFacilityIcons } from './icons';
import { DASH_SEQUENCE, WORLD_INTERACTIVE, WORLD_LAYER_IDS, WORLD_SOURCES, addFlowArrowIcons, buildCountriesData, buildFlowsData, buildWorldLayers, type CountryFeatureProps, type FlowFeatureProps } from './world';
import { HISTORY_INTERACTIVE, HISTORY_LAYER_IDS, HISTORY_SOURCES, buildHistoryBubbles, buildHistoryEvents, buildHistoryLayers, type HistoryBubbleProps, type HistoryEventProps } from './history';
import { EVENT_KIND_LABELS } from '../config/historyEvents';

/** Timeline state mirrored to the map while the History tab is open */
export interface MapHistory {
  data: HistoryFile;
  year: number;
  fuel: HistoryFuel;
  eventId: string | null;
}

interface Props {
  regions: string[];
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
}

const COARSE = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

const PICK_ORDER = [HISTORY_INTERACTIVE[0], ...INTERACTIVE_LAYERS, HISTORY_INTERACTIVE[1], ...WORLD_INTERACTIVE];

/** A blank style used when ?basemap=none or when the basemap CDN is unreachable. */
const BLANK: StyleSpecification = {
  version: 8,
  glyphs: 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0b1220' } }],
};

const styleFor = (b: LayerState['basemap']) =>
  new URLSearchParams(location.search).get('basemap') === 'none' ? BLANK : BASEMAPS[b];

export default function MapView({ regions, extras, disabledSources, tilesUrl, layers, selectedId, onSelect, onPickCountry, selectedCountry, flyTo, onHover, companyShares, history, onPickEvent, dataVersion, bottomInset = 0 }: Props) {
  const insetRef = useRef(bottomInset);
  insetRef.current = bottomInset;
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const regionIdsRef = useRef(regions);
  regionIdsRef.current = regions;
  const extrasRef = useRef(extras);
  extrasRef.current = extras;
  const extrasKey = extras.map((e) => e.id).join(',');
  const scopeRef = useRef({ disabled: disabledSources, active: extras.map((e) => e.id) });
  scopeRef.current = { disabled: disabledSources, active: extras.map((e) => e.id) };
  const tilesUrlRef = useRef(tilesUrl);
  tilesUrlRef.current = tilesUrl;
  const attributionRef = useRef<maplibregl.AttributionControl | null>(null);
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
  const cb = useRef({ onSelect, onHover, onPickCountry, onPickEvent });
  cb.current = { onSelect, onHover, onPickCountry, onPickEvent };
  // world layer data (independent of the region, so it survives map re-creation)
  const worldCountries = useRef<{ polygons: GeoJSON.FeatureCollection; labels: GeoJSON.FeatureCollection; energy: CountriesFile } | null>(null);
  const worldFlowsFuel = useRef<string | null>(null);
  const dashTimer = useRef<number | null>(null);
  // `map.isStyleLoaded()` can still be false inside `style.load` (sprite/glyphs pending),
  // so we track style readiness ourselves to avoid skipping the initial layer setup.
  const styleReady = useRef(false);
  const firstInit = useRef(true);

  // --- init -----------------------------------------------------------------
  useEffect(() => {
    const regionConfigs = regions.map((id) => REGIONS.find((x) => x.id === id) ?? regionById(id));
    const bounds = regionConfigs.reduce(
      (box, r) => [
        Math.min(box[0], r.bbox[0]),
        Math.min(box[1], r.bbox[1]),
        Math.max(box[2], r.bbox[2]),
        Math.max(box[3], r.bbox[3]),
      ] as [number, number, number, number],
      [...regionConfigs[0].bbox] as [number, number, number, number],
    );
    registerPmtiles();
    selectedRef.current = null;
    appliedCountry.current = null;
    appliedShares.current = {};
    // `hash: 'map'` would keep the previous region's camera; only honour it on first mount
    if (!firstInit.current) window.history.replaceState(null, '', location.pathname + location.search);
    firstInit.current = false;
    const desktop = window.innerWidth > 800;
    const map = new maplibregl.Map({
      container: ref.current!,
      style: styleFor(layers.basemap),
      bounds,
      fitBoundsOptions: { padding: desktop ? { top: 40, bottom: 40, left: 420, right: 40 } : { top: 60, bottom: insetRef.current + 20, left: 16, right: 16 } },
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
    setAttribution(map);
    (window as unknown as { __map: MLMap }).__map = map;

    map.on('style.load', () => {
      styleReady.current = true;
      addFacilityIcons(map);
      addFlowArrowIcons(map);
      syncLayers(map);
    });
    map.on('error', (e) => {
      // Fall back to a blank background if the basemap style itself cannot load
      if (!map.isStyleLoaded() && /style/i.test(String(e.error?.message ?? ''))) map.setStyle(BLANK);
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
      else cb.current.onSelect(f ? asProps(f) : null);
    });

    return () => {
      styleReady.current = false;
      stopDashAnimation();
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regions.join(',')]);

  /** Credits for the selected regions and the layer sources that are switched on. */
  function setAttribution(map: MLMap) {
    const regionConfigs = regionIdsRef.current.map((id) => REGIONS.find((x) => x.id === id) ?? regionById(id));
    const credits = [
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

    // one vector source holds every infrastructure layer of every region (see scripts/build-tiles.mjs);
    // the wellbores have their own archive, only added (and downloaded) while that layer is on
    const urls = tilesUrlRef.current;
    if (!map.getSource(ATLAS) && urls.atlas) map.addSource(ATLAS, { type: 'vector', url: urls.atlas, promoteId: 'id' });
    if (!map.getSource(ATLAS_WELLS) && urls.wells && state.visible.wellbores) map.addSource(ATLAS_WELLS, { type: 'vector', url: urls.wells, promoteId: 'id' });

    // Remove + re-add our layers so paint/filter updates apply (cheap: geojson sources stay).
    if (showWorld) syncWorldSources(map);
    const worldSpecs = showWorld ? buildWorldLayers(state.world, state.basemap === 'dark') : [];
    if (history) syncHistorySources(map, history);
    const historySpecs = history ? buildHistoryLayers(history.fuel, state.basemap === 'dark') : [];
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
      if (history && (group === 'bubbles' || group === 'flaring')) continue;
      if (!map.getSource((layer as { source: string }).source)) continue;
      // place our layers below the basemap's place labels when possible
      const before = map.getStyle().layers?.find((l) => l.type === 'symbol' && /place|label/i.test(l.id) && !allSpecs.some((s) => s.layer.id === l.id))?.id;
      map.addLayer(layer, layer.type === 'symbol' ? undefined : before);
    }
    if (showWorld && state.world.flows) startDashAnimation(map);
    else stopDashAnimation();
    applySelected(map);
    applyShares(map);
  }

  /**
   * Layer specs from layers.ts name a GeoJSON-style source ("fields", "facilities" …); here they read
   * the matching source layer of the vector tiles, limited to the selected regions and to the layer
   * sources that are switched on.
   */
  function toAtlas<T extends LayerSpecification>(layer: T): T {
    const src = (layer as { source?: string }).source as SourceId | undefined;
    if (!src || !(src in SOURCES)) return layer;
    const { disabled, active } = scopeRef.current;
    const scope: unknown[] = ['all', ['in', ['get', 'region'], ['literal', regionIdsRef.current]]];
    if (disabled.length) scope.push(['!', ['in', ['coalesce', ['get', 'src'], ''], ['literal', disabled]]]);
    // a feature replaced by a layer source that is on (e.g. an unnamed satellite platform)
    scope.push(['!', ['in', ['coalesce', ['get', 'sup'], ''], ['literal', active]]]);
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
  const prevBasemap = useRef(layers.basemap);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (prevBasemap.current !== layers.basemap) {
      prevBasemap.current = layers.basemap;
      styleReady.current = false;
      map.setStyle(styleFor(layers.basemap)); // style.load → syncLayers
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo) return;
    const [w, s, e, n] = flyTo.bbox;
    const desktop = window.innerWidth > 800;
    const bottom = desktop ? 80 : Math.min(insetRef.current + 30, window.innerHeight - 140);
    const pad = { top: desktop ? 80 : 70, bottom, left: desktop ? 440 : 30, right: desktop ? 80 : 30 };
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
  return f.sourceLayer === 'fieldpoints' ? { ...p, kind: 'field' } : p;
}

function safeJson(v: string): unknown {
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

const twh = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v).toLocaleString('en')} TWh`);

function hoverText(f: MapGeoJSONFeature, state: LayerState): { name: string; sub: string } {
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
