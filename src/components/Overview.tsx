import { HC_COLORS, HC_FALLBACK } from '../config/colors';
import { fmt, msm3ToKboed } from '../lib/format';
import type { Summary } from '../types';
import ProductionChart from './ProductionChart';

/** Region overview – shown when nothing is selected. */
interface Props {
  summary: Summary | null;
  onPick: (id: string) => void;
  /** opens the region picker */
  onChangeRegion?: () => void;
  /** phones: invite the user to try "Near me" (until they use it or say no) */
  nearMe?: { onStart: () => void; onDismiss: () => void } | null;
  /** the map is limited to some countries (Layers → Filters → Countries) */
  countryFilter?: { names: string[]; oe12: number; of: number } | null;
  onClearCountries?: () => void;
}

export default function Overview({ summary, onPick, onChangeRegion, nearMe, countryFilter, onClearCountries }: Props) {
  if (!summary) return <div className="panel-body muted">Loading…</div>;
  const l = summary.last12;
  const kboed = msm3ToKboed(l.oe, 365);
  const liquids = l.oil + l.cond + l.ngl;
  const max = summary.topFields[0]?.oe12 ?? 1;

  return (
    <div className="panel-body">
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
          <div>
            <b>{countryFilter.names.length <= 3 ? countryFilter.names.join(', ') : `${countryFilter.names.length} of ${countryFilter.of} countries`}</b>
            <span className="muted small"> · {fmt(msm3ToKboed(countryFilter.oe12, 365), 0)} kboe/d last 12 months</span>
          </div>
          <div className="small muted">The map shows only these countries; the figures below are for the whole region.</div>
          {onClearCountries && <button className="link-btn small" onClick={onClearCountries}>Show all countries</button>}
        </div>
      )}
      <div className="kicker">Region</div>
      {onChangeRegion ? (
        <button className="region-title" onClick={onChangeRegion} title="Change region">
          <h2>{summary.name}</h2>
          <span className="region-change">Change ▾</span>
        </button>
      ) : (
        <h2>{summary.name}</h2>
      )}
      <p className="muted small">
        Production last 12 months up to <b>{summary.productionCutoff}</b>
      </p>

      <div className="tiles">
        <div className="tile big">
          <div className="tile-v">{fmt(kboed / 1000, 2)}</div>
          <div className="tile-l">million boe/d</div>
        </div>
        <div className="tile">
          <div className="tile-v" style={{ color: HC_COLORS.OIL }}>{fmt(liquids, 1)}</div>
          <div className="tile-l">MSm³ liquids</div>
        </div>
        <div className="tile">
          <div className="tile-v" style={{ color: HC_COLORS.GAS }}>{fmt(l.gas, 1)}</div>
          <div className="tile-l">GSm³ gas</div>
        </div>
      </div>

      <div className="split-bar" title="Share of oil-equivalent production">
        <div style={{ flex: liquids, background: HC_COLORS.OIL }} />
        <div style={{ flex: l.gas, background: HC_COLORS.GAS }} />
      </div>
      <div className="split-legend small muted">
        <span>Liquids {fmt((liquids / l.oe) * 100, 0)} %</span>
        <span>Gas {fmt((l.gas / l.oe) * 100, 0)} %</span>
      </div>

      {summary.yearly.length > 1 ? (
        <>
          <h3>Historical production</h3>
          <ProductionChart yearlyRows={summary.yearly.map((y) => ({ ...y, t: String(y.y) }))} height={180} />
        </>
      ) : null}

      <h3>Largest producers <span className="muted small">(last 12 months)</span></h3>
      <ol className="rank">
        {summary.topFields.map((f) => (
          <li key={f.id} onClick={() => onPick(f.id)}>
            <span className="rank-name">
              <i style={{ background: HC_COLORS[f.hc] ?? HC_FALLBACK }} />
              {f.name}
            </span>
            <span className="rank-bar">
              <span style={{ width: `${(f.oe12 / max) * 100}%`, background: HC_COLORS[f.hc] ?? HC_FALLBACK }} />
            </span>
            <span className="rank-v">{fmt(msm3ToKboed(f.oe12, 365), 0)}</span>
          </li>
        ))}
      </ol>
      <div className="small muted right">kboe/d</div>

      <div className="stats small">
        <div><b>{summary.counts.producingFields}</b> producing fields of {summary.counts.fields}</div>
        <div><b>{fmt(summary.counts.activeFacilities, 0)}</b> active facilities</div>
        {summary.counts.discoveries ? <div><b>{summary.counts.discoveries}</b> discoveries</div> : null}
        {summary.counts.wellbores ? <div><b>{fmt(summary.counts.wellbores, 0)}</b> wellbores</div> : null}
        {summary.counts.pipelines ? <div><b>{fmt(summary.counts.pipelines, 0)}</b> pipelines</div> : null}
      </div>
      {summary.note ? <p className="muted small">{summary.note}</p> : null}

      <p className="source small muted">
        Source: {summary.source}. Licence {summary.licence}. Snapshot {summary.fetchedAt.slice(0, 10)}.
      </p>
    </div>
  );
}
