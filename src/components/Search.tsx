import { useMemo, useRef, useState } from 'react';
import { REGIONS } from '../config/regions';
import { countryName } from '../lib/countryNames';
import { norm, type SearchEntry } from '../lib/search';
import type { BaseProps } from '../types';

/** What a search result leads to. */
export type SearchPick =
  | { type: 'feature'; entry: SearchEntry }
  | { type: 'company'; entry: SearchEntry }
  | { type: 'country'; code: string; name: string }
  | { type: 'region'; id: string }
  | { type: 'well'; id: string };

const ORDER: Record<string, number> = { country: 0, region: 1, company: 2, field: 3, facility: 4, discovery: 5, pipeline: 6, licence: 7, flare: 8, wellbore: 9 };
const LABEL: Record<string, string> = {
  country: 'Country',
  region: 'Data region',
  company: 'Company',
  field: 'Field',
  facility: 'Facility',
  discovery: 'Discovery',
  pipeline: 'Pipeline',
  licence: 'Licence',
  wellbore: 'Wellbore',
  flare: 'Gas flaring',
};

interface Result {
  key: string;
  kind: string;
  name: string;
  sub: string;
  score: number;
  pick: SearchPick;
}

interface Props {
  /** the global search index (lib/search.ts) – whatever part has loaded */
  entries: SearchEntry[];
  /** the second part (platforms, pipelines, flares) is still loading */
  loadingMore: boolean;
  /** wellbores in the loaded lookups (only while the Wellbores layer is on) */
  wells: BaseProps[];
  /** ISO3 → name of the countries in the energy data */
  countries: { code: string; name: string }[];
  /** layer sources switched off – their features are not offered */
  hiddenSources?: string[];
  /** country filter (ISO2) from Layers → Filters */
  countryFilter?: string[];
  onPick: (pick: SearchPick) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** button inside the box, left of the input (menu) */
  leading?: React.ReactNode;
  placeholder?: string;
}

/** The search box at the top of the map: features, companies, countries and data regions of the whole world. */
export default function Search({ entries, loadingMore, wells, countries, hiddenSources = [], countryFilter = [], onPick, onFocus, onBlur, leading, placeholder = 'Search fields, platforms, companies, countries…' }: Props) {
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const results = useMemo<Result[]>(() => {
    const s = norm(q.trim());
    if (s.length < 2) return [];
    const out: Result[] = [];
    // exact name first, then names starting with the query, then words starting with it, then anywhere
    const rank = (key: string) => {
      const i = key.indexOf(s);
      if (i < 0) return -1;
      if (key === s) return 0;
      if (i === 0) return 10;
      return /[\s\-–(/]/.test(key[i - 1]) ? 20 : 30;
    };
    for (const c of countries) {
      const r = rank(norm(c.name));
      if (r >= 0) out.push({ key: `country-${c.code}`, kind: 'country', name: c.name, sub: 'Production, consumption & trade', score: r + ORDER.country, pick: { type: 'country', code: c.code, name: c.name } });
    }
    for (const reg of REGIONS) {
      if (!reg.available) continue;
      const r = rank(norm(reg.name));
      if (r >= 0) out.push({ key: `region-${reg.id}`, kind: 'region', name: reg.name, sub: reg.sourceShort ?? reg.source ?? '', score: r + ORDER.region, pick: { type: 'region', id: reg.id } });
    }
    const hidden = new Set(hiddenSources);
    const countrySet = new Set(countryFilter);
    for (const e of entries) {
      const r = rank(e.key);
      if (r < 0) continue;
      if (e.src && hidden.has(e.src)) continue;
      if (countrySet.size && e.kind !== 'company' && e.country && !countrySet.has(e.country)) continue;
      const inactive = /shut down|inactive|removed|decommission|abandon/i.test(e.sub);
      out.push({
        key: e.id,
        kind: e.kind,
        name: e.name,
        sub: [e.sub, e.kind !== 'company' && e.country ? countryName(e.country) : ''].filter(Boolean).join(' · '),
        // within a rank: kind, then the bigger producer / processing plant first
        score: r + (ORDER[e.kind] ?? 9) + (inactive ? 4 : 0) - Math.min(0.99, Math.log10(1 + Math.max(0, e.weight)) / 3),
        pick: e.kind === 'company' ? { type: 'company', entry: e } : { type: 'feature', entry: e },
      });
    }
    for (const w of wells) {
      const r = rank(norm(String(w.name ?? '')));
      if (r >= 0) out.push({ key: w.id, kind: 'wellbore', name: String(w.name), sub: String(w.purpose ?? w.status ?? '').toLowerCase(), score: r + ORDER.wellbore, pick: { type: 'well', id: w.id } });
    }
    return out.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name)).slice(0, 14);
  }, [q, entries, wells, countries, hiddenSources.join(','), countryFilter.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (r: Result) => {
    onPick(r.pick);
    setQ('');
    setActive(0);
    // close the on-screen keyboard so the map is visible again
    input.current?.blur();
  };

  const open = focus && q.trim().length >= 2;
  return (
    <div className={`search${open ? ' open' : ''}`}>
      <div className="search-box">
        {leading}
        <svg className="search-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" />
        </svg>
        <input
          ref={input}
          type="search"
          placeholder={placeholder}
          aria-label="Search"
          value={q}
          onChange={(e) => { setQ(e.target.value); setActive(0); }}
          enterKeyHint="search"
          onFocus={() => { setFocus(true); onFocus?.(); }}
          onBlur={() => setTimeout(() => { setFocus(false); onBlur?.(); }, 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { setActive((a) => Math.min(results.length - 1, a + 1)); e.preventDefault(); }
            else if (e.key === 'ArrowUp') { setActive((a) => Math.max(0, a - 1)); e.preventDefault(); }
            else if (e.key === 'Enter' && results[active]) choose(results[active]);
            else if (e.key === 'Escape') { setQ(''); input.current?.blur(); }
          }}
        />
        {q && (
          <button className="search-clear" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(''); input.current?.focus(); }} aria-label="Clear search">✕</button>
        )}
      </div>
      {open && (
        <ul className="search-results" role="listbox">
          {results.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === active} className={i === active ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(r)} onMouseEnter={() => setActive(i)}>
              <span className={`search-kind kind-${r.kind}`}>{LABEL[r.kind] ?? r.kind}</span>
              <span className="search-text">
                <b>{r.name}</b>
                {r.sub && <span className="muted small">{r.sub}</span>}
              </span>
            </li>
          ))}
          {!results.length && <li className="search-empty muted small">{entries.length ? 'Nothing found' : 'Loading the search index…'}</li>}
          {loadingMore && entries.length > 0 && <li className="search-empty muted small">Loading platforms and pipelines…</li>}
        </ul>
      )}
    </div>
  );
}
