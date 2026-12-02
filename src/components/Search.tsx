import { useMemo, useState } from 'react';
import type { BaseProps } from '../types';

const ORDER: Record<string, number> = { field: 0, facility: 1, discovery: 2, pipeline: 3, licence: 4, flare: 5, wellbore: 6 };
const LABEL: Record<string, string> = {
  field: 'Field',
  facility: 'Facility',
  discovery: 'Discovery',
  pipeline: 'Pipeline',
  licence: 'Licence',
  wellbore: 'Wellbore',
  flare: 'Gas flaring',
};

export default function Search({ index, hiddenSources = [], countries = [], onPick, onFocus }: { index: Map<string, GeoJSON.Feature>; hiddenSources?: string[]; countries?: string[]; onPick: (id: string) => void; onFocus?: () => void }) {
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState(false);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    const out: { p: BaseProps; score: number }[] = [];
    for (const f of index.values()) {
      const p = f.properties as BaseProps;
      if (p.src && hiddenSources.includes(String(p.src))) continue;
      if (countries.length && p.country && !countries.includes(String(p.country))) continue;
      const n = String(p.name ?? '').toLowerCase();
      const i = n.indexOf(s);
      if (i < 0) continue;
      out.push({ p, score: (i === 0 ? 0 : 10) + (ORDER[p.kind] ?? 9) + (p.active === false ? 5 : 0) + n.length / 100 });
    }
    return out.sort((a, b) => a.score - b.score).slice(0, 12).map((x) => x.p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, index, index.size, hiddenSources.join(','), countries.join(',')]);

  const choose = (id: string) => {
    onPick(id);
    setQ('');
    // close the on-screen keyboard so the map is visible again
    (document.activeElement as HTMLElement | null)?.blur();
  };

  return (
    <div className="search">
      <input
        type="search"
        placeholder="Search fields, platforms, pipelines…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        enterKeyHint="search"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        onFocus={() => {
          setFocus(true);
          onFocus?.();
        }}
        onBlur={() => setTimeout(() => setFocus(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) choose(results[0].id);
        }}
      />
      {focus && results.length > 0 && (
        <ul className="search-results">
          {results.map((p) => (
            <li
              key={p.id}
              // keep the input focused on desktop until the click lands; pick on click so a
              // scroll gesture over the list on a phone does not select anything
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(p.id)}
            >
              <span>{p.name}</span>
              <span className="muted small">{LABEL[p.kind]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
