import { useState } from 'react';
import { FACILITY_LABELS, FLARE_COLOR, HC_COLORS, HC_LABELS, PIPE_COLORS, PROD_RAMP } from '../config/colors';
import type { LayerId, LayerState } from '../types';
import type { ExtraSource } from '../lib/extras';
import type { CountryOption } from '../lib/countryNames';
import { fmt, msm3ToKboed } from '../lib/format';
import { iconDataUrl, PROCESSING_RING } from '../map/icons';
import { VESSEL_CATEGORIES, VESSEL_HINTS, VESSEL_LABELS, ago, type AisStatus, type VesselsFile } from '../lib/ais';
import { shipIconUrl } from '../map/vessels';

type Ais = { data: VesselsFile | null; status: AisStatus };

/** The layers most people want – always visible. */
const MAIN_LAYERS: { id: LayerId; label: string; hint?: string }[] = [
  { id: 'fields', label: 'Fields' },
  { id: 'bubbles', label: 'Production bubbles', hint: 'size = output' },
  { id: 'facilities', label: 'Platforms & plants' },
  { id: 'downstream', label: 'Refineries, LNG & terminals', hint: 'by capacity' },
  { id: 'pipelines', label: 'Pipelines' },
  { id: 'discoveries', label: 'Discoveries', hint: 'not yet developed' },
  { id: 'density', label: 'Infrastructure density', hint: 'glow when zoomed out' },
];
/** Specialist layers – folded away under "More layers". */
const MORE_LAYERS: { id: LayerId; label: string; hint?: string }[] = [
  { id: 'subsea', label: 'Subsea templates' },
  { id: 'flaring', label: 'Gas flaring', hint: 'satellite, size = volume' },
  { id: 'wellbores', label: 'Wellbores', hint: '~10k points' },
  { id: 'licences', label: 'Production licences' },
  { id: 'grid', label: 'Quadrant grid' },
];

/** Number of filters that hide something (shown as a badge on the Layers button). */
export function activeFilterCount(state: LayerState): number {
  return (state.minProductionKboed > 0 ? 1 : 0) + (state.minAreaKm2 > 0 ? 1 : 0) + (state.countries?.length ? 1 : 0);
}

const LayersIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <path d="M12 2 2 7l10 5 10-5-10-5z" /><path d="m2 17 10 5 10-5" /><path d="m2 12 10 5 10-5" />
  </svg>
);

interface Props {
  state: LayerState;
  onChange: (s: LayerState) => void;
  open: boolean;
  onToggle: () => void;
  /** supplementary layer sources (switchable under "Data sources") */
  extras?: ExtraSource[];
  /** countries with production in the data (country filter) */
  countryOptions?: CountryOption[];
  /** live tanker data (AIS) */
  ais?: Ais;
}

/**
 * Floating "Layers" button top-right. On desktop it drops down a panel; on phones the parent shows
 * {@link LayersPanel} inside the bottom sheet instead, so the map and its buttons stay visible.
 */
export default function LayerControl({ state, onChange, open, onToggle, inline, extras, countryOptions, ais }: Props & { inline: boolean }) {
  const filters = activeFilterCount(state);
  const showDrop = open && !inline;
  return (
    <div className={`layers ${showDrop ? 'open' : ''}${open ? ' active' : ''}`}>
      <button className="layers-toggle" onClick={onToggle} aria-expanded={open} aria-label="Map layers and filters">
        <LayersIcon />
        <span className="layers-label">Layers</span>
        {filters > 0 && <span className="layers-badge" title={`${filters} filter${filters > 1 ? 's' : ''} active`}>{filters}</span>}
        {showDrop && <span className="layers-close" aria-hidden>✕</span>}
      </button>
      {showDrop && (
        <div className="layers-body">
          <LayersPanel state={state} onChange={onChange} extras={extras} countryOptions={countryOptions} ais={ais} />
        </div>
      )}
    </div>
  );
}

/** Everything that changes what the map draws: mode, background, layers, colouring, filters, legend. */
export function LayersPanel({ state, onChange, extras = [], countryOptions = [], ais }: { state: LayerState; onChange: (s: LayerState) => void; extras?: ExtraSource[]; countryOptions?: CountryOption[]; ais?: Ais }) {
  const set = (patch: Partial<LayerState>) => onChange({ ...state, ...patch });
  const toggle = (id: LayerId) => set({ visible: { ...state.visible, [id]: !state.visible[id] } });
  const moreOn = MORE_LAYERS.filter((l) => state.visible[l.id]).length + (state.showInactive ? 1 : 0);
  const filters = activeFilterCount(state);
  // open the fold initially when something inside it is on; afterwards the user decides
  const [moreOpen] = useState(() => moreOn > 0);
  const row = (l: { id: LayerId; label: string; hint?: string }) => (
    <label key={l.id} className="switch-row">
      <input type="checkbox" checked={state.visible[l.id]} onChange={() => toggle(l.id)} />
      <span className="switch" />
      <span>{l.label}</span>
      {l.hint && <span className="muted small"> {l.hint}</span>}
    </label>
  );

  return (
    <div className="layers-panel">
      <div className="kicker">Background</div>
      <div className="seg full">
        <button className={state.imagery === 'map' ? 'on' : ''} onClick={() => set({ imagery: 'map' })}>Map</button>
        <button className={state.imagery === 'satellite' ? 'on' : ''} onClick={() => set({ imagery: 'satellite' })}>Satellite</button>
      </div>

      <div className="sep" />
      <TankerControls state={state} set={set} ais={ais} />

      {state.mode === 'world' && (
        <>
          <div className="sep" />
          <p className="small muted">The map shows world energy (country production, consumption and trade) – its settings are in the World energy tab.</p>
          <button className="btn" onClick={() => set({ mode: 'both' })}>Show fields &amp; platforms too</button>
        </>
      )}

      {state.mode !== 'world' && (
        <>
          <div className="sep" />
          <div className="kicker">Infrastructure</div>
          {MAIN_LAYERS.map(row)}
          <details className="more-layers" open={moreOpen}>
            <summary>
              More layers {moreOn > 0 && <span className="muted small">· {moreOn} on</span>}
            </summary>
            {MORE_LAYERS.map(row)}
            <label className="switch-row">
              <input type="checkbox" checked={state.showInactive} onChange={() => set({ showInactive: !state.showInactive })} />
              <span className="switch" />
              <span>Shut down / removed</span>
            </label>
          </details>

          <div className="sep" />
          <div className="kicker">Colour fields by</div>
          <div className="seg full">
            <button className={state.fieldColor === 'hc' ? 'on' : ''} onClick={() => set({ fieldColor: 'hc' })}>Hydrocarbon</button>
            <button className={state.fieldColor === 'production' ? 'on' : ''} onClick={() => set({ fieldColor: 'production' })}>Production</button>
          </div>
          <div className="legend">
            {state.fieldColor === 'hc' ? (
              Object.entries(HC_COLORS).map(([k, c]) => (
                <span key={k}><i style={{ background: c }} />{HC_LABELS[k]}</span>
              ))
            ) : (
              <div className="ramp-wrap">
                <div className="ramp" style={{ background: `linear-gradient(90deg, ${PROD_RAMP.map(([, c]) => c).join(',')})` }} />
                <div className="ramp-labels small muted">
                  <span>0</span><span>2</span><span>15</span><span>40+ MSm³ o.e./yr</span>
                </div>
              </div>
            )}
          </div>

          <div className="sep" />
          <div className="kicker filters-kicker">
            Filters
            {filters > 0 && (
              <button className="link-btn small" onClick={() => set({ minProductionKboed: 0, minAreaKm2: 0, countries: [] })}>Reset</button>
            )}
          </div>
          <label className="filter-control">
            <span>Minimum production <b>{state.minProductionKboed ? `${state.minProductionKboed} kboe/d` : 'Any'}</b></span>
            <input type="range" min="0" max="2000" step="25" value={state.minProductionKboed} onChange={(e) => set({ minProductionKboed: Number(e.target.value) })} />
          </label>
          <label className="filter-control">
            <span>Minimum field area <b>{state.minAreaKm2 ? `${state.minAreaKm2} km²` : 'Any'}</b></span>
            <input type="range" min="0" max="5000" step="25" value={state.minAreaKm2} onChange={(e) => set({ minAreaKm2: Number(e.target.value) })} />
          </label>
          <div className="small muted">Fields without polygon geometry remain visible.</div>

          {countryOptions.length > 1 && <CountryFilter state={state} set={set} options={countryOptions} />}

          {extras.length > 0 && (
            <details className="more-layers">
              <summary>
                Data sources {extras.some((e) => state.sources[e.id] === false) && <span className="muted small">· some off</span>}
              </summary>
              <div className="small muted">Supplementary datasets merged into the layers above.</div>
              {extras.map((e) => (
                <label key={e.id} className="switch-row" title={[e.attribution, e.licence].filter(Boolean).join(' · ')}>
                  <input
                    type="checkbox"
                    checked={state.sources[e.id] !== false}
                    onChange={() => set({ sources: { ...state.sources, [e.id]: state.sources[e.id] === false } })}
                  />
                  <span className="switch" />
                  <span>{e.label}</span>
                </label>
              ))}
            </details>
          )}

          {(state.visible.facilities || state.visible.downstream || state.visible.subsea || state.visible.pipelines || state.visible.flaring) && (
            <details className="legend-details">
              <summary>Map symbols</summary>
              {(state.visible.facilities || state.visible.downstream || state.visible.subsea) && (
                <div className="legend">
                  {Object.entries(FACILITY_LABELS)
                    .filter(([k]) => k !== 'other')
                    .map(([k, label]) => (
                      <span key={k} className="legend-icon"><img src={iconDataUrl(k)} alt="" />{label}</span>
                    ))}
                  <span className="legend-icon"><i className="ring" style={{ borderColor: PROCESSING_RING }} />Gold ring = processing</span>
                </div>
              )}
              {state.visible.flaring && (
                <div className="legend">
                  <span><i style={{ background: FLARE_COLOR, opacity: 0.7 }} />Flared gas, latest year (VIIRS) – circle area ∝ volume</span>
                </div>
              )}
              {state.visible.pipelines && (
                <div className="legend">
                  {Object.entries(PIPE_COLORS).map(([k, c]) => (
                    <span key={k}><i className="line" style={{ background: c }} />{k}</span>
                  ))}
                </div>
              )}
            </details>
          )}
        </>
      )}
    </div>
  );
}

/** Show only some countries (e.g. to compare the Netherlands and Denmark). */
function CountryFilter({ state, set, options }: { state: LayerState; set: (patch: Partial<LayerState>) => void; options: CountryOption[] }) {
  const picked = new Set(state.countries ?? []);
  const [q, setQ] = useState('');
  const toggle = (code: string) => {
    const next = new Set(picked);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    set({ countries: [...next] });
  };
  const shown = q.trim() ? options.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase())) : options;
  return (
    <details className="more-layers country-filter" open={picked.size > 0}>
      <summary>
        Countries <span className="muted small">· {picked.size ? `${picked.size} of ${options.length}` : `all ${options.length}`}</span>
      </summary>
      {options.length > 8 && (
        <input className="country-search" type="search" placeholder="Find a country…" value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      <div className="country-list">
        {shown.map((o) => (
          <label key={o.code} className="country-row">
            <input type="checkbox" checked={picked.has(o.code)} onChange={() => toggle(o.code)} />
            <span>{o.name}</span>
            <span className="muted small">{o.oe12 > 0 ? `${fmt(msm3ToKboed(o.oe12, 365), 0)} kboe/d` : ''}</span>
          </label>
        ))}
      </div>
      {picked.size > 0 && (
        <button className="link-btn small" onClick={() => set({ countries: [] })}>Show all countries</button>
      )}
    </details>
  );
}

/** Live tankers (AIS): on/off, which kinds, tracks, and how fresh the data is. */
function TankerControls({ state, set, ais }: { state: LayerState; set: (patch: Partial<LayerState>) => void; ais?: Ais }) {
  const t = state.tankers;
  const patch = (p: Partial<LayerState['tankers']>) => set({ tankers: { ...t, ...p } });
  const counts = ais?.data?.counts ?? {};
  return (
    <>
      <div className="kicker">Tankers <span className="muted small">· live AIS</span></div>
      <label className="switch-row">
        <input type="checkbox" checked={t.on} onChange={() => patch({ on: !t.on })} />
        <span className="switch" />
        <span>Oil &amp; gas tankers</span>
        {t.on && ais?.data && <span className="muted small"> updated {ago(Date.parse(ais.data.generatedAt) / 1000)}</span>}
      </label>
      {t.on && ais?.status === 'missing' && (
        <div className="small muted">No AIS data published yet – see “Live tankers” in docs/DEPLOY.md.</div>
      )}
      {t.on && ais?.status === 'loading' && <div className="small muted">Loading ship positions…</div>}
      {t.on && (
        <div className="tanker-cats">
          {VESSEL_CATEGORIES.map((c) => (
            <label key={c} className="tanker-row">
              <input type="checkbox" checked={t.cats[c]} onChange={() => patch({ cats: { ...t.cats, [c]: !t.cats[c] } })} />
              <img className="legend-ship" src={shipIconUrl(c)} alt="" />
              <span>{VESSEL_LABELS[c]}{VESSEL_HINTS[c] && <span className="muted small"> {VESSEL_HINTS[c]}</span>}</span>
              <span className="muted small">{counts[c] ?? ''}</span>
            </label>
          ))}
          <label className="switch-row">
            <input type="checkbox" checked={t.tracks} onChange={() => patch({ tracks: !t.tracks })} />
            <span className="switch" />
            <span>Tracks, last 48 h</span>
          </label>
          <div className="small muted">Click a ship for where it loaded and discharged. Positions move with course and speed between reports.</div>
        </div>
      )}
    </>
  );
}
