import { useState } from 'react';
import { FACILITY_LABELS, FLARE_COLOR, HC_COLORS, HC_LABELS, PIPE_COLORS, PROD_RAMP } from '../config/colors';
import type { LayerId, LayerState } from '../types';
import type { ExtraSource } from '../lib/extras';
import { iconDataUrl, PROCESSING_RING } from '../map/icons';
import WorldControls, { MapModeControl } from './WorldControls';

const LAYERS: { id: LayerId; label: string; hint?: string }[] = [
  { id: 'fields', label: 'Fields' },
  { id: 'bubbles', label: 'Production bubbles', hint: 'size = output' },
  { id: 'discoveries', label: 'Discoveries', hint: 'not yet developed' },
  { id: 'facilities', label: 'Platforms & plants' },
  { id: 'subsea', label: 'Subsea templates' },
  { id: 'flaring', label: 'Gas flaring', hint: 'satellite, size = volume' },
  { id: 'pipelines', label: 'Pipelines' },
  { id: 'wellbores', label: 'Wellbores', hint: '~10k points' },
  { id: 'licences', label: 'Production licences' },
  { id: 'grid', label: 'Quadrant grid' },
];

export default function LayerControl({ state, onChange, onOpen, extras = [] }: { state: LayerState; onChange: (s: LayerState) => void; onOpen?: () => void; extras?: ExtraSource[] }) {
  const [open, setOpenState] = useState(window.innerWidth > 800);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    if (next) onOpen?.();
  };
  const set = (patch: Partial<LayerState>) => onChange({ ...state, ...patch });
  const toggle = (id: LayerId) => set({ visible: { ...state.visible, [id]: !state.visible[id] } });

  return (
    <div className={`layers ${open ? 'open' : ''}`}>
      <button className="layers-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 2 2 7l10 5 10-5-10-5z" /><path d="m2 17 10 5 10-5" /><path d="m2 12 10 5 10-5" />
        </svg>
        <span className="layers-label">Layers</span>
        {open && <span className="layers-close" aria-hidden>✕</span>}
      </button>
      {open && (
        <div className="layers-body">
          <div className="kicker">Map shows</div>
          <MapModeControl mode={state.mode} onChange={(mode) => set({ mode })} />

          {state.mode !== 'regions' && (
            <>
              <div className="sep" />
              <div className="kicker">World energy</div>
              <WorldControls world={state.world} onChange={(patch) => set({ world: { ...state.world, ...patch } })} />
            </>
          )}

          {state.mode !== 'world' && (
            <>
              <div className="sep" />
              <div className="kicker">Infrastructure</div>
              {LAYERS.map((l) => (
                <label key={l.id} className="switch-row">
                  <input type="checkbox" checked={state.visible[l.id]} onChange={() => toggle(l.id)} />
                  <span className="switch" />
                  <span>{l.label}</span>
                  {l.hint && <span className="muted small"> {l.hint}</span>}
                </label>
              ))}
              <label className="switch-row">
                <input type="checkbox" checked={state.showInactive} onChange={() => set({ showInactive: !state.showInactive })} />
                <span className="switch" />
                <span>Show shut down / removed</span>
              </label>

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
              {(state.visible.facilities || state.visible.subsea) && (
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

              {extras.length > 0 && (
                <>
                  <div className="sep" />
                  <div className="kicker">Data sources</div>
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
                </>
              )}

              <div className="sep" />
              <div className="kicker">Global filters</div>
              <label className="filter-control">
                <span>Minimum production <b>{state.minProductionKboed ? `${state.minProductionKboed} kboe/d` : 'Any'}</b></span>
                <input
                  type="range"
                  min="0"
                  max="2000"
                  step="25"
                  value={state.minProductionKboed}
                  onChange={(e) => set({ minProductionKboed: Number(e.target.value) })}
                />
              </label>
              <label className="filter-control">
                <span>Minimum field area <b>{state.minAreaKm2 ? `${state.minAreaKm2} km²` : 'Any'}</b></span>
                <input
                  type="range"
                  min="0"
                  max="5000"
                  step="25"
                  value={state.minAreaKm2}
                  onChange={(e) => set({ minAreaKm2: Number(e.target.value) })}
                />
              </label>
              <div className="small muted">Fields without polygon geometry remain visible.</div>
            </>
          )}

          <div className="sep" />
          <div className="kicker">Theme</div>
          <div className="seg full">
            <button className={state.basemap === 'light' ? 'on' : ''} onClick={() => set({ basemap: 'light' })}>Paper</button>
            <button className={state.basemap === 'dark' ? 'on' : ''} onClick={() => set({ basemap: 'dark' })}>Ink</button>
          </div>
        </div>
      )}
    </div>
  );
}
