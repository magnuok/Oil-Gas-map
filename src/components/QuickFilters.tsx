import type { LayerId, LayerState } from '../types';

/** Layers one tap away under the search box; the rest are in the Layers panel. */
const LAYER_CHIPS: { id: LayerId; label: string }[] = [
  { id: 'fields', label: 'Fields' },
  { id: 'facilities', label: 'Platforms & plants' },
  { id: 'pipelines', label: 'Pipelines' },
  { id: 'flaring', label: 'Gas flaring' },
  { id: 'wellbores', label: 'Wells' },
];

/** One-tap chips under the search box (like the category chips of Google Maps): oil / gas, producing, common layers. */
export default function QuickFilters({ state, onChange }: { state: LayerState; onChange: (patch: Partial<LayerState>) => void }) {
  const hc = state.hcFilter ?? 'all';
  const chip = (key: string, on: boolean, label: string, onClick: () => void, dot?: string) => (
    <button key={key} className={`quick-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick}>
      {dot && <i className="dot" style={{ background: dot }} />}
      {label}
    </button>
  );
  return (
    <div className="quick-filters" role="group" aria-label="Quick filters">
      {chip('oil', hc === 'oil', 'Oil', () => onChange({ hcFilter: hc === 'oil' ? 'all' : 'oil' }), '#22c55e')}
      {chip('gas', hc === 'gas', 'Gas', () => onChange({ hcFilter: hc === 'gas' ? 'all' : 'gas' }), '#ef4444')}
      {chip('producing', !!state.producingOnly, 'Producing', () => onChange({ producingOnly: !state.producingOnly }))}
      <span className="chip-sep" aria-hidden />
      {LAYER_CHIPS.map((l) => {
        // "Fields" covers both the outlines and the production bubbles
        if (l.id === 'fields') {
          const on = state.visible.fields || state.visible.bubbles;
          return chip(l.id, on, l.label, () => onChange({ visible: { ...state.visible, fields: !on, bubbles: !on } }));
        }
        return chip(l.id, state.visible[l.id], l.label, () => onChange({ visible: { ...state.visible, [l.id]: !state.visible[l.id] } }));
      })}
    </div>
  );
}
