import { useMemo, useState } from 'react';
import type { BaseProps } from '../types';

const ORDER: Record<string, number> = { field: 0, facility: 1, discovery: 2, pipeline: 3, licence: 4, wellbore: 5 };
const LABEL: Record<string, string> = {
  field: 'Field',
  facility: 'Facility',
  discovery: 'Discovery',
  pipeline: 'Pipeline',
  licence: 'Licence',
  wellbore: 'Wellbore',
};

export default function Search({ index, onPick }: { index: Map<string, GeoJSON.Feature>; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState(false);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    const out: { p: BaseProps; score: number }[] = [];
    for (const f of index.values()) {
      const p = f.properties as BaseProps;
      const n = String(p.name ?? '').toLowerCase();
      const i = n.indexOf(s);
      if (i < 0) continue;
      out.push({ p, score: (i === 0 ? 0 : 10) + (ORDER[p.kind] ?? 9) + (p.active === false ? 5 : 0) + n.length / 100 });
    }
    return out.sort((a, b) => a.score - b.score).slice(0, 12).map((x) => x.p);
  }, [q, index]);

  return (
    <div className="search">
      <input
        type="search"
        placeholder="Search fields, platforms, pipelines…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setTimeout(() => setFocus(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) {
            onPick(results[0].id);
            setQ('');
          }
        }}
      />
      {focus && results.length > 0 && (
        <ul className="search-results">
          {results.map((p) => (
            <li
              key={p.id}
              onMouseDown={() => {
                onPick(p.id);
                setQ('');
              }}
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
