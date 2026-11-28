import { useCallback, useEffect, useRef, useState } from 'react';
import MapView from './map/MapView';
import type { SourceId } from './map/layers';
import LayerControl from './components/LayerControl';
import Overview from './components/Overview';
import FeatureDetail from './components/FeatureDetail';
import Search from './components/Search';
import { CompanyDetail, CompanyList } from './components/Companies';
import { REGIONS } from './config/regions';
import { loadCompanies, loadSummary } from './lib/data';
import type { BaseProps, CompaniesFile, LayerState, Summary } from './types';

const DEFAULT_LAYERS: LayerState = {
  visible: {
    fields: true,
    bubbles: true,
    discoveries: true,
    facilities: true,
    subsea: false,
    pipelines: true,
    wellbores: false,
    licences: false,
    grid: false,
  },
  fieldColor: 'hc',
  showInactive: false,
  basemap: 'dark',
};

function loadLayerPrefs(): LayerState {
  try {
    const s = JSON.parse(localStorage.getItem('ogm.layers') ?? 'null');
    if (s) return { ...DEFAULT_LAYERS, ...s, visible: { ...DEFAULT_LAYERS.visible, ...s.visible } };
  } catch {
    /* ignore */
  }
  return DEFAULT_LAYERS;
}

export default function App() {
  const [region, setRegion] = useState('no');
  const [layers, setLayers] = useState<LayerState>(loadLayerPrefs);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [companies, setCompanies] = useState<CompaniesFile | null>(null);
  const params = new URLSearchParams(location.search);
  const [tab, setTab] = useState<'overview' | 'companies'>(params.get('company') ? 'companies' : 'overview');
  const [companyId, setCompanyId] = useState<string | null>(params.get('company'));
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(location.search).get('id'));
  const [flyTo, setFlyTo] = useState<{ bbox: [number, number, number, number]; key: number } | null>(null);
  const [hover, setHover] = useState<{ name: string; sub: string; x: number; y: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const index = useRef(new Map<string, GeoJSON.Feature>());
  const [, setIndexVersion] = useState(0);
  const pendingFly = useRef<string | null>(selectedId);

  useEffect(() => {
    loadSummary(region).then(setSummary).catch(() => setSummary(null));
    loadCompanies(region).then(setCompanies).catch(() => setCompanies(null));
  }, [region]);

  useEffect(() => {
    try {
      localStorage.setItem('ogm.layers', JSON.stringify(layers));
    } catch {
      /* ignore */
    }
  }, [layers]);

  // keep ?id= in the URL so a selection can be shared
  useEffect(() => {
    const u = new URL(location.href);
    if (selectedId) u.searchParams.set('id', selectedId);
    else u.searchParams.delete('id');
    if (companyId && tab === 'companies') u.searchParams.set('company', companyId);
    else u.searchParams.delete('company');
    history.replaceState(null, '', u);
  }, [selectedId, companyId, tab]);

  const onData = useCallback((s: SourceId, fc: GeoJSON.FeatureCollection) => {
    if (s === 'fieldpoints') return; // same ids as fields
    for (const f of fc.features) if (f.properties?.id) index.current.set(f.properties.id, f);
    setIndexVersion((v) => v + 1);
    if (pendingFly.current && index.current.has(pendingFly.current)) {
      const f = index.current.get(pendingFly.current)!;
      pendingFly.current = null;
      setFlyTo({ bbox: bbox(f.geometry), key: Date.now() });
    }
  }, []);

  const select = useCallback((p: BaseProps | null) => {
    setSelectedId(p?.id ?? null);
    if (p) setPanelOpen(true);
  }, []);

  const pick = useCallback((id: string) => {
    const f = index.current.get(id);
    setSelectedId(id);
    setPanelOpen(true);
    if (f) setFlyTo({ bbox: bbox(f.geometry), key: Date.now() });
  }, []);

  const rankById = new Map((companies?.companies ?? []).map((c, i) => [c.id, i] as const));
  const company = companyId && tab === 'companies' ? companies?.companies.find((c) => c.id === companyId) ?? null : null;
  const companyShares = company ? Object.fromEntries(company.fields.map((f) => [f.id, f.share])) : null;

  const pickCompany = useCallback(
    (id: string) => {
      setTab('companies');
      setCompanyId(id);
      setSelectedId(null);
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
        if (b) setFlyTo({ bbox: b, key: Date.now() });
      }
    },
    [companies],
  );

  const selected = selectedId ? (index.current.get(selectedId)?.properties as BaseProps | undefined) : undefined;

  // If the user picks a feature on a layer that is hidden (e.g. a subsea template from a field's list),
  // make sure that layer is turned on.
  useEffect(() => {
    if (!selected) return;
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

  return (
    <div className={`app theme-${layers.basemap}`}>
      <MapView
        region={region}
        layers={layers}
        selectedId={selectedId}
        onSelect={select}
        onData={onData}
        flyTo={flyTo}
        onHover={setHover}
        companyShares={companyShares}
      />

      <aside className={`sidebar ${panelOpen ? 'open' : 'closed'}`}>
        <header className="brand">
          <div className="logo" aria-hidden>
            <svg viewBox="0 0 32 32" width="26" height="26"><circle cx="16" cy="16" r="15" fill="#f5a524" /><path d="M16 6c-4.5 6.5-6.5 9.5-6.5 12.5a6.5 6.5 0 0 0 13 0C22.5 15.5 20.5 12.5 16 6z" fill="#0f172a" /></svg>
          </div>
          <div>
            <h1>Oil &amp; Gas Map</h1>
            <div className="muted small">Fields, infrastructure &amp; production</div>
          </div>
          <button className="collapse" onClick={() => setPanelOpen(!panelOpen)} aria-label="Toggle panel">
            {panelOpen ? '‹' : '›'}
          </button>
        </header>
        <div className="toolbar">
          <select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region">
            {REGIONS.map((r) => (
              <option key={r.id} value={r.id} disabled={!r.available}>
                {r.name}{r.available ? '' : ' (coming soon)'}
              </option>
            ))}
          </select>
          <Search index={index.current} onPick={pick} />
          <div className="tabs" role="tablist">
            <button role="tab" className={tab === 'overview' ? 'on' : ''} onClick={() => { setTab('overview'); setSelectedId(null); }}>Overview</button>
            <button role="tab" className={tab === 'companies' ? 'on' : ''} onClick={() => { setTab('companies'); setSelectedId(null); }}>Companies</button>
          </div>
        </div>
        <div className="panel-scroll">
          {selected ? (
            <FeatureDetail props={selected} region={region} index={index.current} onPick={pick} onPickCompany={pickCompany} onClose={() => setSelectedId(null)} />
          ) : tab === 'companies' ? (
            company ? (
              <CompanyDetail company={company} rank={rankById.get(company.id) ?? 99} onBack={() => setCompanyId(null)} onPickField={pick} />
            ) : (
              <CompanyList data={companies} onPick={pickCompany} />
            )
          ) : (
            <Overview summary={summary} onPick={pick} />
          )}
        </div>
      </aside>

      <LayerControl state={layers} onChange={setLayers} />

      {company && (
        <div className="focus-chip">
          Showing fields of <b>{company.short}</b>
          <button onClick={() => setCompanyId(null)} aria-label="Clear company focus">✕</button>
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
