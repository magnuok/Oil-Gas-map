import { useEffect, useState, type ReactNode } from 'react';
import { SITE_KIND_LABEL, VESSEL_COLORS, VESSEL_LABELS, ago, estimatePosition, ladenState, navStatus, underway, visitResult, type Vessel, type VesselsFile, type Visit } from '../lib/ais';
import { shipIconUrl } from '../map/vessels';
import { fmt } from '../lib/format';

interface Props {
  mmsi: number;
  data: VesselsFile | null;
  backLabel: string;
  onClose: () => void;
  /** open a loading site (FPSO, terminal …) when it is on the map */
  onPickSite: (id: string) => void;
  onFly: (lon: number, lat: number) => void;
}

const fmtTime = (ts: number) =>
  new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';

const duration = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : s < 2 * 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} days`);

/** Fact box of a tanker: what it is, where it is going, where it loaded and discharged. */
export default function VesselDetail({ mmsi, data, backLabel, onClose, onPickSite, onFly }: Props) {
  const v = data?.vessels.find((x) => x.m === mmsi);
  // re-render now and then: the estimated position and "x min ago" move on
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);

  if (!v) {
    return (
      <div className="panel-body">
        <div className="detail-head">
          <button className="back" onClick={onClose}>← {backLabel}</button>
        </div>
        <h2>MMSI {mmsi}</h2>
        <p className="muted">{data ? 'This ship is not in the latest AIS update.' : 'Loading AIS data…'}</p>
      </div>
    );
  }

  const now = Date.now() / 1000;
  const moving = underway(v);
  const laden = ladenState(v);
  const [lon, lat] = estimatePosition(v, now);
  const visits = [...(v.v ?? [])].reverse();
  const color = VESSEL_COLORS[v.c];

  return (
    <div className="panel-body">
      <div className="detail-head">
        <button className="back" onClick={onClose} aria-label={`Back to ${backLabel.toLowerCase()}`}>← {backLabel}</button>
      </div>
      <div className="kicker">
        <img className="kicker-icon" src={shipIconUrl(v.c, moving)} alt="" style={{ transform: moving && v.cog != null ? `rotate(${v.hdg ?? v.cog}deg)` : undefined }} />
        {VESSEL_LABELS[v.c].replace(/s$/, '')} · live AIS
      </div>
      <h2>{v.n ?? `MMSI ${v.m}`}</h2>
      <div className="badges">
        <span className="badge" style={{ borderColor: color, color }}>{moving ? `${fmt(v.sog, 1)} kn` : navStatus(v.ns) ?? 'stopped'}</span>
        {laden && <span className="badge">{laden === 'laden' ? 'Laden' : 'In ballast'}</span>}
        {v.at && <span className="badge">At {SITE_KIND_LABEL[v.at.k]}</span>}
      </div>

      {v.at && (
        <p>
          At <SiteLink visit={v.at} onPickSite={onPickSite} /> since {fmtTime(v.at.a)} ({duration((v.at.l ?? now) - v.at.a)})
          {v.at.k === 'offshore' ? ' – loading oil offshore.' : '.'}
        </p>
      )}

      <dl className="facts">
        {(
          [
            ['Destination', v.dest ? <>{v.dest}{v.eta ? <span className="muted small"> · ETA {v.eta}</span> : null}</> : null],
            ['Last report', <>{ago(v.ts, now)} <span className="muted small">({fmtTime(v.ts)}{v.src ? `, ${v.src === 'barentswatch' ? 'BarentsWatch' : 'aisstream.io'}` : ''})</span></>],
            ['Position', moving && now - v.ts > 120 ? <span className="small">estimated from course {v.cog}° and speed{now - v.ts > 3600 ? ' (for the first hour after the report)' : ''}</span> : null],
            ['Draught', v.d ? <>{fmt(v.d, 1)} m{v.dmax && v.dmax > v.d ? <span className="muted small"> · deepest seen {fmt(v.dmax, 1)} m</span> : null}</> : null],
            ['Size', v.len ? `${v.len} × ${v.bm ?? '?'} m` : null],
            ['IMO / MMSI', <>{v.imo ?? '–'} / {v.m}{v.cs ? <span className="muted small"> · {v.cs}</span> : null}</>],
          ] as [string, ReactNode][]
        )
          .filter(([, x]) => x != null)
          .map(([k, x]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{x}</dd>
            </div>
          ))}
      </dl>

      <div className="kicker">Recent calls</div>
      {visits.length ? (
        <ul className="visit-list">
          {visits.map((x) => {
            const r = visitResult(x);
            return (
              <li key={`${x.s}-${x.a}`}>
                <span className={`visit-result ${r ?? 'unknown'}`}>{r === 'loaded' ? 'Loaded' : r === 'discharged' ? 'Discharged' : 'Called'}</span>{' '}
                at <SiteLink visit={x} onPickSite={onPickSite} /> <span className="muted small">· {SITE_KIND_LABEL[x.k]}</span>
                <div className="muted small">
                  {fmtTime(x.a)} – {x.d ? fmtTime(x.d) : 'now'}
                  {x.da != null && x.dd != null && x.da !== x.dd ? ` · draught ${fmt(x.da, 1)} → ${fmt(x.dd, 1)} m` : ''}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted small">No calls at a known field, terminal or refinery recorded yet. Calls are recorded as the ship is followed (stops within a few km of an FPSO, loading buoy, oil or LNG terminal or refinery on this map); loaded/discharged comes from the draught before and after.</p>
      )}

      <div className="open-in">
        <button className="btn small" onClick={() => onFly(lon, lat)}>Show on map</button>
        <a className="btn small" href={`https://www.marinetraffic.com/en/ais/details/ships/mmsi:${v.m}`} target="_blank" rel="noreferrer">MarineTraffic ↗</a>
        <a className="btn small" href={v.imo ? `https://www.vesselfinder.com/vessels/details/${v.imo}` : `https://www.vesselfinder.com/vessels/details/${v.m}`} target="_blank" rel="noreferrer">VesselFinder ↗</a>
      </div>
      <SourceLine data={data} v={v} />
    </div>
  );
}

function SiteLink({ visit, onPickSite }: { visit: Visit; onPickSite: Props['onPickSite'] }) {
  return (
    <button className="link-btn" onClick={() => onPickSite(visit.s)} title="Show on the map">
      {visit.n}
    </button>
  );
}

function SourceLine({ data, v }: { data: VesselsFile | null; v: Vessel }) {
  const src = data?.sources.find((s) => s.id === v.src);
  return (
    <p className="muted small source-note">
      AIS position data{src ? <> from <a href={src.url} target="_blank" rel="noreferrer">{src.label}</a>{src.licence ? ` (${src.licence})` : ''}</> : null}. Ship category is
      inferred from the AIS ship type, name, size and calls – not an official register. Updated {data ? ago(Date.parse(data.generatedAt) / 1000) : '–'}.
    </p>
  );
}
