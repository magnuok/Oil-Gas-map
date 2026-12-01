import type { LayerState } from '../types';

/** One-tap filters floating over the map: oil / gas fields and producing only. */
export default function QuickFilters({ state, onChange }: { state: LayerState; onChange: (patch: Partial<LayerState>) => void }) {
  const hc = state.hcFilter ?? 'all';
  const chip = (on: boolean, label: string, onClick: () => void, dot?: string) => (
    <button className={`quick-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick}>
      {dot && <i className="dot" style={{ background: dot }} />}
      {label}
    </button>
  );
  return (
    <div className="quick-filters" role="group" aria-label="Quick filters">
      {chip(hc === 'oil', 'Oil', () => onChange({ hcFilter: hc === 'oil' ? 'all' : 'oil' }), '#22c55e')}
      {chip(hc === 'gas', 'Gas', () => onChange({ hcFilter: hc === 'gas' ? 'all' : 'gas' }), '#ef4444')}
      {chip(!!state.producingOnly, 'Producing', () => onChange({ producingOnly: !state.producingOnly }))}
    </div>
  );
}
