import type { MapMode, WorldFuel, WorldLayers, WorldMetric } from '../types';
import { BALANCE_RAMP, FLOW_COLORS, VOLUME_RAMP } from '../map/world';

const MODES: { id: MapMode; label: string; hint: string }[] = [
  { id: 'regions', label: 'Infrastructure', hint: 'fields, platforms, pipelines … of the selected regions' },
  { id: 'world', label: 'World energy', hint: 'country production/consumption and trade flows only' },
  { id: 'both', label: 'Both', hint: 'world layers underneath the infrastructure' },
];

/** Switches between the regional infrastructure layers and the global energy layers (or shows both). */
export function MapModeControl({ mode, onChange }: { mode: MapMode; onChange: (mode: MapMode) => void }) {
  return (
    <div className="seg full mode-seg" role="group" aria-label="Map shows">
      {MODES.map((m) => (
        <button key={m.id} className={mode === m.id ? 'on' : ''} title={m.hint} onClick={() => onChange(m.id)}>{m.label}</button>
      ))}
    </div>
  );
}

const METRICS: { id: WorldMetric; label: string }[] = [
  { id: 'balance', label: 'Net balance' },
  { id: 'production', label: 'Production' },
  { id: 'consumption', label: 'Consumption' },
];
const FUELS: { id: WorldFuel; label: string }[] = [
  { id: 'total', label: 'Oil + gas' },
  { id: 'oil', label: 'Oil' },
  { id: 'gas', label: 'Gas' },
];

interface Props {
  world: WorldLayers;
  onChange: (patch: Partial<WorldLayers>) => void;
  onShowWorld?: () => void;
  /** hide the fuel row (the Countries tab has its own) */
  compact?: boolean;
}

/** Toggles + legend for the global country choropleth and the animated trade flows. */
export default function WorldControls({ world, onChange, onShowWorld, compact }: Props) {
  return (
    <div className="world-controls">
      <label className="switch-row">
        <input type="checkbox" checked={world.countries} onChange={() => onChange({ countries: !world.countries })} />
        <span className="switch" />
        <span>Producers &amp; consumers</span>
        <span className="muted small"> countries</span>
      </label>
      <label className="switch-row">
        <input type="checkbox" checked={world.flows} onChange={() => onChange({ flows: !world.flows })} />
        <span className="switch" />
        <span>Trade flows</span>
        <span className="muted small"> animated, exporter → importer</span>
      </label>
      {world.countries && (
        <div className="seg full" role="group" aria-label="Country colour">
          {METRICS.map((m) => (
            <button key={m.id} className={world.metric === m.id ? 'on' : ''} onClick={() => onChange({ metric: m.id })}>{m.label}</button>
          ))}
        </div>
      )}
      {!compact && (world.countries || world.flows) && (
        <div className="seg full" role="group" aria-label="Energy type">
          {FUELS.map((f) => (
            <button key={f.id} className={world.fuel === f.id ? 'on' : ''} onClick={() => onChange({ fuel: f.id })}>{f.label}</button>
          ))}
        </div>
      )}
      {world.countries && (
        <div className="legend">
          <div className="ramp-wrap">
            <div className="ramp" style={{ background: `linear-gradient(90deg, ${(world.metric === 'balance' ? BALANCE_RAMP : VOLUME_RAMP).map(([, c]) => c).join(',')})` }} />
            <div className="ramp-labels small muted">
              {world.metric === 'balance' ? (
                <><span>net importer</span><span>0</span><span>net exporter</span></>
              ) : (
                <><span>0</span><span>1 000</span><span>20 000</span></>
              )}
            </div>
            <div className="small muted">{world.metric === 'balance' ? 'Production − consumption, ±4 000 TWh/yr' : `${world.metric === 'production' ? 'Production' : 'Consumption'}, TWh/yr`}</div>
          </div>
        </div>
      )}
      {world.flows && (
        <>
          <label className="filter-control">
            <span>Minimum flow <b>{world.minFlowMtoe ? `${world.minFlowMtoe} Mtoe/yr` : 'Any'}</b></span>
            <input type="range" min="0" max="50" step="1" value={world.minFlowMtoe} onChange={(e) => onChange({ minFlowMtoe: Number(e.target.value) })} />
          </label>
          <div className="legend">
            <span><i className="line" style={{ background: FLOW_COLORS.oil }} />Oil (crude + products)</span>
            <span><i className="line" style={{ background: FLOW_COLORS.gas }} />Gas (pipeline + LNG)</span>
            <span className="muted">Width ∝ volume · dashes move from exporter to importer</span>
          </div>
        </>
      )}
      {onShowWorld && (world.countries || world.flows) && (
        <button className="link-btn small" onClick={onShowWorld}>Zoom to world</button>
      )}
    </div>
  );
}
