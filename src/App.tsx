import { useCallback, useEffect, useRef, useState } from 'react';
import MapView from './map/MapView';
import type { SourceId } from './map/layers';
import LayerControl from './components/LayerControl';
import Overview from './components/Overview';
import FeatureDetail from './components/FeatureDetail';
import Countries from './components/Countries';
import Search from './components/Search';
import { CompanyDetail, CompanyList } from './components/Companies';
import { REGIONS } from './config/regions';
import { loadCompanies, loadCountries, loadSummary } from './lib/data';
import type { BaseProps, CompaniesFile, Company, CountriesFile, LayerState, Summary } from './types';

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
  minProductionKboed: 0,
  minAreaKm2: 0,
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
  const params = new URLSearchParams(location.search);
  const [regions, setRegionsState] = useState(() => {
    const requested = params.get('region')?.split(',') ?? [];
    const available = REGIONS.filter((r) => r.available && requested.includes(r.id)).map((r) => r.id);
    return available.length ? available : ['no'];
  });
  const regionKey = regions.join(',');
  const [layers, setLayers] = useState<LayerState>(loadLayerPrefs);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [companies, setCompanies] = useState<CompaniesFile | null>(null);
  const [countryData, setCountryData] = useState<CountriesFile | null>(null);
  const [countryDataError, setCountryDataError] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'companies' | 'countries'>(params.get('company') ? 'companies' : 'overview');
  const [companyId, setCompanyId] = useState<string | null>(params.get('company'));
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(location.search).get('id'));
  const [flyTo, setFlyTo] = useState<{ bbox: [number, number, number, number]; key: number } | null>(null);
  const [hover, setHover] = useState<{ name: string; sub: string; x: number; y: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const regionPicker = useRef<HTMLDetailsElement>(null);
  const index = useRef(new Map<string, GeoJSON.Feature>());
  const [, setIndexVersion] = useState(0);
  const pendingFly = useRef<string | null>(selectedId);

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
    if (regionPicker.current) regionPicker.current.open = false;
  };

  useEffect(() => {
    let active = true;
    Promise.all(regions.map((id) => loadSummary(id)))
      .then((files) => { if (active) setSummary(mergeSummaries(files)); })
      .catch((error) => { console.error('Unable to load regional summaries', error); if (active) setSummary(null); });
    Promise.all(regions.map((id) => loadCompanies(id)))
      .then((files) => { if (active) setCompanies(mergeCompanies(files)); })
      .catch((error) => { console.error('Unable to load regional companies', error); if (active) setCompanies(null); });
    return () => { active = false; };
  }, [regionKey]);

  useEffect(() => {
    loadCountries()
      .then((data) => { setCountryData(data); setCountryDataError(null); })
      .catch((error) => {
        console.error('Unable to load country energy data', error);
        setCountryData(null);
        setCountryDataError('Country energy data could not be loaded. Refresh the data snapshot and try again.');
      });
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
    if (regions.length !== 1 || regions[0] !== 'no') u.searchParams.set('region', regions.join(','));
    else u.searchParams.delete('region');
    if (selectedId) u.searchParams.set('id', selectedId);
    else u.searchParams.delete('id');
    if (companyId && tab === 'companies') u.searchParams.set('company', companyId);
    else u.searchParams.delete('company');
    history.replaceState(null, '', u);
  }, [regionKey, selectedId, companyId, tab]);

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
  const selectedRegion = selectedId
    ? regions.find((id) => selectedId.startsWith(`${id}-`)) ?? regions[0]
    : regions[0];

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
        regions={regions}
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
          <details ref={regionPicker} className="region-picker">
            <summary>{regions.length === 1 ? REGIONS.find((r) => r.id === regions[0])?.name : `${regions.length} regions selected`}</summary>
            <div className="region-options">
              {REGIONS.filter((r) => r.available).map((r) => (
                <label key={r.id}>
                  <input type="checkbox" checked={regions.includes(r.id)} onChange={() => toggleRegion(r.id)} />
                  <span>{r.name}</span>
                </label>
              ))}
            </div>
          </details>
          <Search index={index.current} onPick={pick} />
          <div className="tabs" role="tablist">
            <button role="tab" className={tab === 'overview' ? 'on' : ''} onClick={() => { setTab('overview'); setSelectedId(null); }}>Overview</button>
            <button role="tab" className={tab === 'companies' ? 'on' : ''} onClick={() => { setTab('companies'); setSelectedId(null); }}>Companies</button>
            <button role="tab" className={tab === 'countries' ? 'on' : ''} onClick={() => { setTab('countries'); setSelectedId(null); setCompanyId(null); }}>Countries</button>
          </div>
        </div>
        <div className="panel-scroll">
          {selected ? (
            <FeatureDetail props={selected} region={selectedRegion} index={index.current} onPick={pick} onPickCompany={pickCompany} onClose={() => setSelectedId(null)} />
          ) : tab === 'countries' ? (
            <Countries data={countryData} error={countryDataError} />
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

function mergeSummaries(files: Summary[]): Summary {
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
  return {
    ...latest,
    country: files.map((file) => file.country).join(','),
    name: files.map((file) => file.name).join(' + '),
    source: [...new Set(files.map((file) => file.source))].join('; '),
    licence: [...new Set(files.map((file) => file.licence))].join('; '),
    fetchedAt: latest.fetchedAt,
    productionCutoff: [...new Set(files.map((file) => file.productionCutoff))].join(' / '),
    note: files.map((file) => file.note).filter(Boolean).join(' '),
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
