import { useState } from 'react';
import { HC_COLORS, HC_FALLBACK } from '../config/colors';
import { regionById } from '../config/regions';
import { fmt, msm3ToKboed } from '../lib/format';
import type { Summary, ViewField, ViewStats } from '../types';
import Overview from './Overview';

interface Props {
  view: ViewStats | null;
  /** summary.json of every region (loaded at start, small) */
  summaries: Record<string, Summary>;
  onPick: (id: string) => void;
  /** a field of the in-view list (its position is known, so the map can fly there at once) */
  onPickField: (f: ViewField) => void;
  /** fly to a data region (from the region list) */
  onFlyRegion: (id: string) => void;
  /** phones: invite the user to try "Near me" (until they use it or say no) */
  nearMe?: { onStart: () => void; onDismiss: () => void } | null;
  /** the map is limited to some countries (Layers → Filters → Countries) */
  countryFilter?: { names: string[] } | null;
  onClearCountries?: () => void;
}

/** "In view": what the map currently shows – production, largest fields and operators, and the data regions behind it. */
const kb = (oe12: number) => {
  const v = msm3ToKboed(oe12, 365);
  return fmt(v, v > 0 && v < 10 ? 1 : 0);
};

export default function Explore({ view, summaries, onPick, onPickField, onFlyRegion, nearMe, countryFilter, onClearCountries }: Props) {
  const [regionId, setRegionId] = useState<string | null>(null);
  if (regionId && summaries[regionId]) {
    return <Overview summary={summaries[regionId]} onPick={onPick} onBack={() => setRegionId(null)} onShowOnMap={() => onFlyRegion(regionId)} />;
  }

  const kboed = view ? msm3ToKboed(view.oe12, 365) : 0;
  const top = view?.fields.filter((f) => f.oe12 > 0).slice(0, 10) ?? [];
  const max = top[0]?.oe12 ?? 1;
  const opMax = view?.operators[0]?.oe12 ?? 1;
  const place = !view
    ? 'Loading…'
    : view.regions.length === 0
      ? 'Nothing here'
      : view.zoom < 2.5
        ? 'The world'
        : view.regions.length === 1
          ? regionById(view.regions[0].id).name
          : `${view.regions.length} data regions`;

  return (
    <div className="panel-body explore">
      {nearMe && (
        <div className="near-prompt">
          <div className="near-prompt-text">
            <b>What's around you?</b>
            <div className="small muted">See the nearest fields, platforms and pipelines – with distance and direction.</div>
          </div>
          <div className="near-prompt-actions">
            <button className="btn primary" onClick={nearMe.onStart}>Show near me</button>
            <button className="btn" onClick={nearMe.onDismiss}>Not now</button>
          </div>
        </div>
      )}
      {countryFilter && (
        <div className="country-banner">
          <div><b>{countryFilter.names.length <= 3 ? countryFilter.names.join(', ') : `${countryFilter.names.length} countries`}</b></div>
          <div className="small muted">The map shows only these countries (Layers → Filters).</div>
          {onClearCountries && <button className="link-btn small" onClick={onClearCountries}>Show all countries</button>}
        </div>
      )}

      <div className="kicker">In view</div>
      <h2>{place}</h2>
      {view && view.regions.length === 0 ? (
        <p className="muted">No oil or gas fields in this part of the map. Zoom out, or search for a field, company or country.</p>
      ) : view ? (
        <>
          <div className="tiles">
            <div className="tile big">
              <div className="tile-v">{kboed >= 1000 ? fmt(kboed / 1000, 2) : fmt(kboed, 0)}</div>
              <div className="tile-l">{kboed >= 1000 ? 'million boe/d' : 'kboe/d'} produced</div>
            </div>
            <div className="tile">
              <div className="tile-v">{fmt(view.producing, 0)}</div>
              <div className="tile-l">producing fields</div>
            </div>
            <div className="tile">
              <div className="tile-v">{fmt(view.countries, 0)}</div>
              <div className="tile-l">{view.countries === 1 ? 'country' : 'countries'}</div>
            </div>
          </div>
          {view.zoom < 4 && <p className="small muted">Zoomed out the map shows the larger fields only; smaller ones appear as you zoom in.</p>}

          {top.length > 0 && (
            <>
              <h3>Largest fields here <span className="muted small">(kboe/d, last 12 months)</span></h3>
              <ol className="rank">
                {top.map((f) => (
                  <li key={f.id} onClick={() => onPickField(f)}>
                    <span className="rank-name">
                      <i style={{ background: HC_COLORS[f.hc] ?? HC_FALLBACK }} />
                      {f.name}
                    </span>
                    <span className="rank-bar">
                      <span style={{ width: `${(f.oe12 / max) * 100}%`, background: HC_COLORS[f.hc] ?? HC_FALLBACK }} />
                    </span>
                    <span className="rank-v">{kb(f.oe12)}</span>
                  </li>
                ))}
              </ol>
            </>
          )}

          {view.operators.length > 1 && (
            <>
              <h3>Largest operators here <span className="muted small">(gross, kboe/d)</span></h3>
              <ol className="rank static">
                {view.operators.slice(0, 8).map((o) => (
                  <li key={o.name} title={`${o.fields} producing field${o.fields === 1 ? '' : 's'} in view`}>
                    <span className="rank-name">{o.name}</span>
                    <span className="rank-bar"><span style={{ width: `${(o.oe12 / opMax) * 100}%`, background: 'var(--accent)' }} /></span>
                    <span className="rank-v">{kb(o.oe12)}</span>
                  </li>
                ))}
              </ol>
            </>
          )}

          <h3>Data regions here</h3>
          <ul className="region-list">
            {view.regions.map((r) => {
              const s = summaries[r.id];
              return (
                <li key={r.id}>
                  <button onClick={() => setRegionId(r.id)} disabled={!s}>
                    <span className="region-list-name">
                      <b>{s?.name ?? regionById(r.id).name}</b>
                      <span className="muted small">{regionById(r.id).sourceShort ?? ''}{s ? ` · ${fmt(msm3ToKboed(s.last12.oe, 365), 0)} kboe/d in total` : ''}</span>
                    </span>
                    <span className="region-list-go" aria-hidden>›</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="small muted">Open a region for its full statistics: production history, reserves and largest producers.</p>
        </>
      ) : null}
    </div>
  );
}
