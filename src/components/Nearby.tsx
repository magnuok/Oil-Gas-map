import { useEffect, useMemo, useState } from 'react';
import { compass, findNearby, formatKm, type LocateStatus, type NearbyItem, type UserLocation } from '../lib/nearby';
import { regionById } from '../config/regions';
import type { CompassStatus } from '../lib/compass';
import type { FeatureKind } from '../types';

const RADII = [10, 25, 50, 100, 250];
const ALERT_KM = [0, 5, 10, 25];
const KIND_FILTERS: { id: 'all' | FeatureKind; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'field', label: 'Fields' },
  { id: 'facility', label: 'Facilities' },
  { id: 'pipeline', label: 'Pipelines' },
  { id: 'discovery', label: 'Discoveries' },
];
const KIND_ICON: Record<string, string> = { field: '⬢', facility: '▲', pipeline: '〰', discovery: '◇' };

interface Props {
  status: LocateStatus;
  location: UserLocation | null;
  error: string | null;
  onStart: () => void;
  onStop: () => void;
  onCenter: () => void;
  onPick: (item: NearbyItem) => void;
  /** search radius in km (also drawn on the map) */
  radius: number;
  onRadius: (km: number) => void;
  /** bumped when data snapshots are rebuilt */
  dataVersion: number;
  compass: { status: CompassStatus; heading: number | null; start: () => void; stop: () => void };
  /** proximity alert distance in km, 0 = off */
  alertKm: number;
  onAlertKm: (km: number) => void;
}

/**
 * "Near me": what oil & gas infrastructure is around the device's current position.
 * The position stays in the browser – there is no account and nothing is uploaded.
 */
export default function Nearby({ status, location, error, onStart, onStop, onCenter, onPick, dataVersion, radius, onRadius: setRadius, compass: cmp, alertKm, onAlertKm }: Props) {
  const [kind, setKind] = useState<'all' | FeatureKind>('all');
  const [result, setResult] = useState<{ items: NearbyItem[]; regions: string[] } | null>(null);
  const [loading, setLoading] = useState(false);

  // Re-run the search when the position moved noticeably (≈ 1/20 of the radius), not on every GPS tick.
  const grid = radius / 20 / 111;
  const qLat = location ? Math.round(location.lat / grid) : null;
  const qLon = location ? Math.round(location.lon / grid) : null;
  useEffect(() => {
    if (!location) return;
    let active = true;
    setLoading(true);
    findNearby(location, radius)
      .then((r) => { if (active) setResult(r); })
      .catch((e) => console.error('Nearby search failed', e))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qLat, qLon, radius, dataVersion]);

  const items = useMemo(() => (result?.items ?? []).filter((i) => kind === 'all' || i.kind === kind), [result, kind]);
  const inside = items.filter((i) => i.inside);
  const around = items.filter((i) => !i.inside);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of result?.items ?? []) c[i.kind] = (c[i.kind] ?? 0) + 1;
    return c;
  }, [result]);

  if (status === 'off' && !location) {
    return (
      <div className="panel-body nearby">
        <div className="kicker">Near me</div>
        <h2>What's around you?</h2>
        <p className="muted">
          Use your phone's location to see the oil &amp; gas fields, platforms, terminals and pipelines near you –
          on a ferry across the North Sea, a flight over the Gulf or a road trip through Texas.
        </p>
        <button className="btn primary nearby-start" onClick={onStart}>📍 Show my location</button>
        <p className="muted small">
          Your position stays on this device: it is only used in the browser to centre the map and sort the list.
          Nothing is uploaded and no account is needed.
        </p>
      </div>
    );
  }

  return (
    <div className="panel-body nearby">
      <div className="kicker">Near me</div>
      <div className="nearby-head">
        <div>
          {location ? (
            <>
              <b>{location.lat.toFixed(4)}°, {location.lon.toFixed(4)}°</b>
              <div className="muted small">
                ±{formatKm(location.accuracy / 1000)} · {status === 'on' ? 'live' : 'last known'} ·{' '}
                {new Date(location.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </>
          ) : (
            <span className="muted">{status === 'asking' ? 'Finding your position…' : 'No position yet'}</span>
          )}
        </div>
        <div className="nearby-actions">
          {location && <button className="btn small" onClick={onCenter} title="Centre the map on me">Centre</button>}
          {location && (
            <button
              className={`btn small${cmp.status === 'on' || cmp.status === 'waiting' ? ' on' : ''}`}
              onClick={cmp.status === 'on' || cmp.status === 'waiting' ? cmp.stop : cmp.start}
              title="Point the arrows the way your phone is facing"
            >
              Compass
            </button>
          )}
          {status === 'on' || status === 'asking' ? (
            <button className="btn small" onClick={onStop} title="Stop tracking">Stop</button>
          ) : (
            <button className="btn small" onClick={onStart}>Retry</button>
          )}
        </div>
      </div>
      {error && <p className="nearby-error small">{error}</p>}
      {cmp.status === 'on' && cmp.heading != null && (
        <p className="nearby-facing small">
          <span className="compass-rose" style={{ transform: `rotate(${-cmp.heading}deg)` }} aria-hidden>N</span>
          Facing <b>{compass(cmp.heading)}</b> ({Math.round(cmp.heading)}°) – arrows point the way to go. Hold the phone flat, top edge forward.
        </p>
      )}
      {cmp.status === 'waiting' && <p className="muted small">Waiting for the compass…</p>}
      {cmp.status === 'denied' && <p className="nearby-error small">Compass access was denied. On iPhone: close and reopen the page, then allow Motion &amp; Orientation.</p>}
      {cmp.status === 'unsupported' && <p className="muted small">This device has no compass (it works on phones and tablets).</p>}

      {location && (
        <>
          <div className="seg nearby-radius" role="group" aria-label="Search radius">
            {RADII.map((r) => (
              <button key={r} className={r === radius ? 'on' : ''} onClick={() => setRadius(r)}>{r} km</button>
            ))}
          </div>
          <div className="seg nearby-kinds" role="group" aria-label="Show">
            {KIND_FILTERS.map((k) => (
              <button key={k.id} className={k.id === kind ? 'on' : ''} onClick={() => setKind(k.id)}>
                {k.label}{k.id !== 'all' && counts[k.id] ? ` ${counts[k.id]}` : ''}
              </button>
            ))}
          </div>

          <div className="nearby-alerts">
            <span className="small muted">Alert me within</span>
            <div className="seg" role="group" aria-label="Proximity alert distance">
              {ALERT_KM.map((km) => (
                <button key={km} className={km === alertKm ? 'on' : ''} onClick={() => onAlertKm(km)}>{km ? `${km} km` : 'Off'}</button>
              ))}
            </div>
          </div>

          {!result && loading && <p className="muted">Searching…</p>}
          {result && result.regions.length === 0 && (
            <p className="muted">There is no data coverage around this position yet.</p>
          )}
          {result && result.regions.length > 0 && items.length === 0 && !loading && (
            <p className="muted">Nothing within {radius} km. Try a larger radius.</p>
          )}

          {inside.length > 0 && (
            <>
              <h3>You are above</h3>
              <ul className="nearby-list">{inside.map((i) => <Row key={i.id} item={i} heading={cmp.heading} onPick={onPick} />)}</ul>
            </>
          )}
          {around.length > 0 && (
            <>
              <h3>Within {radius} km{loading ? ' · updating…' : ''}</h3>
              <ul className="nearby-list">{around.map((i) => <Row key={i.id} item={i} heading={cmp.heading} onPick={onPick} />)}</ul>
            </>
          )}
          {result && result.regions.length > 0 && (
            <p className="muted small">
              Searched {result.regions.map((r) => regionById(r).sourceShort ?? regionById(r).name).filter((v, i, a) => a.indexOf(v) === i).join(', ')} data
              {result.items.length >= 200 ? ' – showing the 200 nearest' : ''}. Wellbores and licences are not included.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Row({ item, heading, onPick }: { item: NearbyItem; heading: number | null; onPick: (item: NearbyItem) => void }) {
  return (
    <li onClick={() => onPick(item)}>
      <span className={`nearby-icon kind-${item.kind}`} aria-hidden>{KIND_ICON[item.kind] ?? '•'}</span>
      <span className="nearby-name">
        <b>{item.name}</b>
        <span className="muted small">{item.detail}{item.operator ? ` · ${item.operator}` : ''}</span>
      </span>
      <span className="nearby-dist">
        {item.inside ? 'here' : formatKm(item.km)}
        {item.bearing != null && <span className="muted small"> {compass(item.bearing)}</span>}
        {item.bearing != null && heading != null && (
          <span className="nearby-arrow" style={{ transform: `rotate(${item.bearing - heading}deg)` }} aria-label={`${Math.round(((item.bearing - heading + 540) % 360) - 180)}° from where you face`}>↑</span>
        )}
      </span>
    </li>
  );
}
