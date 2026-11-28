import { useEffect, useRef } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MLMap, type MapGeoJSONFeature, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BASEMAPS, INTERACTIVE_LAYERS, LAYER_SOURCES, SOURCES, buildLayers, type SourceId } from './layers';
import { loadGeojson } from '../lib/data';
import type { BaseProps, LayerId, LayerState } from '../types';
import { REGIONS, regionById } from '../config/regions';
import { addFacilityIcons } from './icons';

interface Props {
  regions: string[];
  layers: LayerState;
  selectedId: string | null;
  onSelect: (p: BaseProps | null) => void;
  /** registers all loaded features (for search + fly-to) */
  onData: (source: SourceId, fc: GeoJSON.FeatureCollection) => void;
  flyTo: { bbox: [number, number, number, number]; key: number } | null;
  onHover: (info: { name: string; sub: string; x: number; y: number } | null) => void;
  /** field id → company share (0–100) when a company is in focus */
  companyShares: Record<string, number> | null;
}

/** A blank style used when ?basemap=none or when the basemap CDN is unreachable. */
const BLANK: StyleSpecification = {
  version: 8,
  glyphs: 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0b1220' } }],
};

const styleFor = (b: LayerState['basemap']) =>
  new URLSearchParams(location.search).get('basemap') === 'none' ? BLANK : BASEMAPS[b];

export default function MapView({ regions, layers, selectedId, onSelect, onData, flyTo, onHover, companyShares }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const regionIdsRef = useRef(regions);
  regionIdsRef.current = regions;
  const loaded = useRef(new Map<SourceId, GeoJSON.FeatureCollection>());
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const selectedRef = useRef<{ source: string; id: string } | null>(null);
  const selIdRef = useRef(selectedId);
  selIdRef.current = selectedId;
  const sharesRef = useRef(companyShares);
  sharesRef.current = companyShares;
  const cb = useRef({ onSelect, onData, onHover });
  cb.current = { onSelect, onData, onHover };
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
    // a new region means a new data snapshot – drop everything cached for the previous one
    loaded.current.clear();
    selectedRef.current = null;
    appliedShares.current = {};
    // `hash: 'map'` would keep the previous region's camera; only honour it on first mount
    if (!firstInit.current) history.replaceState(null, '', location.pathname + location.search);
    firstInit.current = false;
    const map = new maplibregl.Map({
      container: ref.current!,
      style: styleFor(layers.basemap),
      bounds,
      fitBoundsOptions: { padding: { top: 40, bottom: 40, left: window.innerWidth > 800 ? 420 : 20, right: 40 } },
      attributionControl: false,
      hash: 'map',
    });
    mapRef.current = map;
    styleReady.current = false;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: regionConfigs
          .map((r) => `Data © <a href="${r.sourceUrl ?? '#'}" target="_blank">${r.sourceShort ?? r.source ?? ''}</a>${r.licence ? ` (${r.licence})` : ''}`)
          .join(' · '),
      }),
    );
    (window as unknown as { __map: MLMap }).__map = map;

    map.on('style.load', () => {
      styleReady.current = true;
      addFacilityIcons(map);
      syncLayers(map);
    });
    map.on('error', (e) => {
      // Fall back to a blank background if the basemap style itself cannot load
      if (!map.isStyleLoaded() && /style/i.test(String(e.error?.message ?? ''))) map.setStyle(BLANK);
    });

    // hover
    let hovered: MapGeoJSONFeature | null = null;
    const clearHover = () => {
      if (hovered?.id != null) map.setFeatureState({ source: hovered.source, id: hovered.id }, { hover: false });
      hovered = null;
    };
    map.on('mousemove', (e) => {
      const f = pick(map, e.point);
      if (f?.id !== hovered?.id || f?.source !== hovered?.source) {
        clearHover();
        if (f && f.id != null) {
          map.setFeatureState({ source: f.source, id: f.id }, { hover: true });
          hovered = f;
        }
      }
      map.getCanvas().style.cursor = f ? 'pointer' : '';
      cb.current.onHover(f ? { ...hoverText(asProps(f)), x: e.point.x, y: e.point.y } : null);
    });
    map.on('mouseout', () => {
      clearHover();
      cb.current.onHover(null);
    });
    map.on('click', (e) => {
      const f = pick(map, e.point);
      cb.current.onSelect(f ? asProps(f) : null);
    });

    return () => {
      styleReady.current = false;
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regions.join(',')]);

  /** (Re)creates all sources & layers – called on style load and on layer state changes. */
  function syncLayers(map: MLMap) {
    if (!styleReady.current) return;
    const state = layersRef.current;
    const regionIds = regionIdsRef.current;
    const specs = buildLayers(state, !!sharesRef.current);

    // sources needed by visible layers
    const needed = new Set<SourceId>();
    (Object.keys(state.visible) as LayerId[]).forEach((l) => state.visible[l] && needed.add(LAYER_SOURCES[l]));
    needed.add('fields');
    needed.add('facilities');
    if (sharesRef.current) needed.add('fieldpoints');

    for (const s of needed) {
      if (!map.getSource(s)) {
        map.addSource(s, {
          type: 'geojson',
          data: loaded.current.get(s) ?? { type: 'FeatureCollection', features: [] },
          promoteId: 'id',
          ...(s === 'wellbores' ? { buffer: 32 } : {}),
        });
        if (!loaded.current.has(s)) {
          Promise.all(regionIds.map((id) => loadGeojson(id, SOURCES[s]))).then((collections) => {
            // the region (and thus the map) may have changed while this request was in flight
            if (mapRef.current !== map) return;
            const fc: GeoJSON.FeatureCollection = {
              type: 'FeatureCollection',
              features: collections.flatMap((collection) => collection.features),
            };
            loaded.current.set(s, fc);
            (map.getSource(s) as GeoJSONSource | undefined)?.setData(fc);
            cb.current.onData(s, fc);
            applySelected(map);
            applyShares(map);
          }).catch((error) => console.error(`Unable to load ${s} for ${regionIds.join(', ')}`, error));
        }
      }
    }

    // Remove + re-add our layers so paint/filter updates apply (cheap: geojson sources stay).
    for (const { layer } of specs) if (map.getLayer(layer.id)) map.removeLayer(layer.id);
    for (const { group, layer } of specs) {
      if (!state.visible[group]) continue;
      if (!map.getSource((layer as { source: string }).source)) continue;
      // place our layers below the basemap's place labels when possible
      const before = map.getStyle().layers?.find((l) => l.type === 'symbol' && /place|label/i.test(l.id) && !specs.some((s) => s.layer.id === l.id))?.id;
      map.addLayer(layer, layer.type === 'symbol' ? undefined : before);
    }
    applySelected(map);
    applyShares(map);
  }

  const appliedShares = useRef<Record<string, number>>({});
  function applyShares(map: MLMap) {
    const next = sharesRef.current ?? {};
    for (const src of ['fields', 'fieldpoints'] as const) {
      if (!map.getSource(src)) continue;
      for (const id of Object.keys(appliedShares.current)) if (!(id in next)) map.setFeatureState({ source: src, id }, { cshare: 0 });
      for (const [id, v] of Object.entries(next)) map.setFeatureState({ source: src, id }, { cshare: v });
    }
    appliedShares.current = next;
  }

  function applySelected(map: MLMap) {
    const prev = selectedRef.current;
    if (prev && map.getSource(prev.source)) map.setFeatureState(prev, { selected: false });
    if (prev && prev.source === 'fields' && map.getSource('fieldpoints')) map.setFeatureState({ source: 'fieldpoints', id: prev.id }, { selected: false });
    selectedRef.current = null;
    const selectedId = selIdRef.current;
    if (!selectedId) return;
    const kind = selectedId.split('-')[1];
    const source = kindToSource[kind];
    if (source && map.getSource(source)) {
      map.setFeatureState({ source, id: selectedId }, { selected: true });
      if (source === 'fields' && map.getSource('fieldpoints')) map.setFeatureState({ source: 'fieldpoints', id: selectedId }, { selected: true });
      selectedRef.current = { source, id: selectedId };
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
  }, [layers, !!companyShares]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && styleReady.current) applyShares(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyShares]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && styleReady.current) applySelected(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo) return;
    const [w, s, e, n] = flyTo.bbox;
    const desktop = window.innerWidth > 800;
    const pad = { top: 80, bottom: desktop ? 80 : window.innerHeight * 0.55, left: desktop ? 440 : 40, right: desktop ? 80 : 40 };
    if (w === e && s === n) map.flyTo({ center: [w, s], zoom: Math.max(map.getZoom(), 10), padding: pad, duration: 1200 });
    else map.fitBounds([w, s, e, n], { padding: pad, maxZoom: 11, duration: 1200 });
  }, [flyTo]);

  return <div ref={ref} className="map" />;
}

const kindToSource: Record<string, SourceId> = {
  field: 'fields',
  discovery: 'discoveries',
  facility: 'facilities',
  pipeline: 'pipelines',
  wellbore: 'wellbores',
  licence: 'licences',
};

function pick(map: MLMap, point: maplibregl.Point): MapGeoJSONFeature | undefined {
  const layers = INTERACTIVE_LAYERS.filter((l) => map.getLayer(l));
  if (!layers.length) return;
  const r = 6;
  const feats = map.queryRenderedFeatures(
    [
      [point.x - r, point.y - r],
      [point.x + r, point.y + r],
    ],
    { layers },
  );
  // queryRenderedFeatures returns top-most first; enforce our own priority
  feats.sort((a, b) => INTERACTIVE_LAYERS.indexOf(a.layer.id) - INTERACTIVE_LAYERS.indexOf(b.layer.id));
  return feats[0];
}

/** Bubbles (fieldpoints) carry a subset of field props – treat them as fields. */
function asProps(f: MapGeoJSONFeature): BaseProps {
  const p = f.properties as BaseProps;
  return f.source === 'fieldpoints' ? { ...p, kind: 'field' } : p;
}

function hoverText(p: BaseProps): { name: string; sub: string } {
  const kindLabel: Record<string, string> = {
    field: 'Field',
    discovery: 'Discovery',
    facility: 'Facility',
    pipeline: 'Pipeline',
    wellbore: 'Wellbore',
    licence: 'Production licence',
  };
  let sub = kindLabel[p.kind] ?? p.kind;
  if (p.kind === 'field' && typeof p.oe12 === 'number' && p.oe12 > 0) sub += ` · ${p.oe12.toFixed(2)} MSm³ o.e. last 12 mo`;
  else if (p.kind === 'facility') sub += ` · ${String(p.type ?? '').toLowerCase()}`;
  else if (p.kind === 'pipeline') sub += ` · ${p.medium ?? ''} ${p.dimension ? `${p.dimension}"` : ''}`;
  else if (p.status) sub += ` · ${String(p.status).toLowerCase()}`;
  return { name: p.name, sub };
}
