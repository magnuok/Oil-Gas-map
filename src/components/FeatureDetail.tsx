import { useEffect, useState, type ReactNode } from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { extraSource } from '../lib/extras';
import { FACILITY_COLORS, FACILITY_LABELS, FLARE_COLOR, HC_COLORS, HC_FALLBACK, HC_LABELS, PIPE_COLORS } from '../config/colors';
import { regionById } from '../config/regions';
import { loadFieldDetail } from '../lib/data';
import { fmt, msm3ToKboed, nice } from '../lib/format';
import type { BaseProps, FieldDetail } from '../types';
import ProductionChart from './ProductionChart';
import Gallery from './Gallery';
import { iconDataUrl } from '../map/icons';
import { companySlug } from '../lib/data';
import { mapAppLinks, representativePoint } from '../lib/nearby';

interface Props {
  /** label of the back button (the tab the detail was opened from) */
  backLabel?: string;
  props: BaseProps;
  region: string;
  /** all loaded features by id, used for cross links */
  index: Map<string, GeoJSON.Feature>;
  onPick: (id: string) => void;
  onPickCompany: (id: string) => void;
  onClose: () => void;
}

const KIND_LABEL: Record<string, string> = {
  field: 'Field',
  discovery: 'Discovery',
  facility: 'Facility',
  pipeline: 'Pipeline',
  wellbore: 'Wellbore',
  licence: 'Production licence',
  flare: 'Gas flaring site',
};

export default function FeatureDetail({ props: p, region, index, onPick, onPickCompany, onClose, backLabel = 'Overview' }: Props) {
  const color =
    p.kind === 'facility'
      ? FACILITY_COLORS[String(p.category)] ?? FACILITY_COLORS.other
      : p.kind === 'flare'
        ? FLARE_COLOR
      : p.kind === 'pipeline'
        ? PIPE_COLORS[String(p.medium)] ?? '#cbd5e1'
        : HC_COLORS[String(p.hc)] ?? HC_FALLBACK;

  return (
    <div className="panel-body">
      <div className="detail-head">
        <button className="back" onClick={onClose} aria-label={`Back to ${backLabel.toLowerCase()}`}>← {backLabel}</button>
      </div>
      <div className="kicker">
        {p.kind === 'facility' ? (
          <img className="kicker-icon" src={iconDataUrl(String(p.category), Boolean(p.processing))} alt="" />
        ) : (
          <i className="dot" style={{ background: color }} />
        )}
        {KIND_LABEL[p.kind]}
        {p.country ? ` · ${p.country}` : ''}
      </div>
      <h2>{p.name}</h2>
      <div className="badges">
        {p.status ? <Badge>{nice(p.status)}</Badge> : null}
        {p.phase ? <Badge>{nice(p.phase)}</Badge> : null}
        {p.hc ? <Badge color={color}>{HC_LABELS[String(p.hc)] ?? nice(p.hc)}</Badge> : null}
        {p.type ? <Badge>{nice(p.type)}</Badge> : null}
        {p.medium ? <Badge color={color}>{String(p.medium)}</Badge> : null}
      </div>

      {p.kind === 'field' && <FieldBody p={p} region={region} index={index} onPick={onPick} onPickCompany={onPickCompany} />}
      {p.kind === 'facility' && <FacilityBody p={p} region={region} index={index} onPick={onPick} />}
      {p.kind === 'discovery' && <DiscoveryBody p={p} region={region} index={index} onPick={onPick} />}
      {p.kind === 'pipeline' && <PipelineBody p={p} />}
      {p.kind === 'wellbore' && <WellboreBody p={p} />}
      {p.kind === 'licence' && <LicenceBody p={p} />}
      {p.kind === 'flare' && <FlareBody p={p} />}
      <SourceNote src={p.src} />

      <OpenInMaps p={p} geometry={index.get(p.id)?.geometry} />

      {p.url ? (
        <p className="small">
          <a href={String(p.url)} target="_blank" rel="noreferrer">Open fact page at the source ↗</a>
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Facilities on land can be driven to; everything else is shown as a place (satellite view in Apple Maps). */
const DRIVABLE = new Set(['onshore', 'landfall']);

function OpenInMaps({ p, geometry }: { p: BaseProps; geometry?: GeoJSON.Geometry }) {
  const point = representativePoint(geometry);
  if (!point) return null;
  const directions = p.kind === 'facility' && DRIVABLE.has(String(p.category));
  const links = mapAppLinks(point, p.name, directions);
  return (
    <div className="open-in">
      <span className="muted small">{directions ? 'Directions' : 'Open in'}</span>
      <a className="btn small" href={links.google} target="_blank" rel="noreferrer">Google Maps ↗</a>
      <a className="btn small" href={links.apple} target="_blank" rel="noreferrer">Apple Maps ↗</a>
    </div>
  );
}

function FieldBody({ p, region, index, onPick, onPickCompany }: { p: BaseProps; region: string; index: Props['index']; onPick: Props['onPick']; onPickCompany: Props['onPickCompany'] }) {
  const [d, setD] = useState<FieldDetail | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    setD(null);
    setErr(false);
    if (p.npdid) loadFieldDetail(region, p.npdid).then(setD).catch(() => setErr(true));
  }, [p.npdid, region]);

  const facilities = [...index.values()]
    .filter((f) => f.properties?.kind === 'facility' && f.properties.belongsToNpdid === p.npdid)
    .map((f) => f.properties as BaseProps)
    .sort((a, b) => Number(b.active) - Number(a.active) || Number(b.surface) - Number(a.surface) || a.name.localeCompare(b.name));

  const oe12 = Number(p.oe12 ?? 0);
  const source = regionById(region).sourceShort ?? 'source';
  return (
    <>
      <Gallery
        key={p.id}
        names={[`${p.name}`, ...facilities.filter((f) => f.surface && f.active).slice(0, 3).map((f) => niceName(f.name))]}
        extra={(d?.images ?? []).map((im) => ({ url: im.url, thumb: im.thumb, title: im.title, credit: source }))}
        extraCredit={source}
      />
      <div className="tiles">
        <Tile v={oe12 > 0 ? fmt(msm3ToKboed(oe12, 365), 1) : '–'} l="kboe/d (last 12 mo)" big />
        <Tile v={fmt(p.remainingOe, 1)} l="MSm³ o.e. remaining" />
        <Tile v={fmt(p.recoverableOe, 1)} l="MSm³ o.e. recoverable" />
      </div>

      <h3>Production</h3>
      {d ? <ProductionChart series={d.production} /> : err ? <div className="muted small">Could not load details.</div> : <Skeleton h={200} />}
      {d?.note ? <p className="muted small">{d.note}</p> : null}

      <Facts
        rows={[
          ['Operator', p.operator],
          ['Main area', p.area],
          ['Basin', p.basin !== p.area ? p.basin : null],
          ['State', p.state],
          ['Location', p.environment],
          ['Country', p.countryName],
          ['Status at source', p.rawStatus && p.rawStatus !== p.status ? p.rawStatus : null],
          ['Discovered', p.discoveryYear ? `${p.discoveryYear}${p.discoveryWell ? ` (well ${p.discoveryWell})` : ''}` : null],
          ['Production start', p.startYear],
          ['Water depth', p.waterDepth ? `${fmt(p.waterDepth, 0)} m` : null],
          ['Supply base', p.supplyBase],
          ['Production units', d?.installations?.length ? d.installations.join(', ') : null],
          ['Contract', d?.contract ? `${d.contract}${d.round ? ` (${d.round})` : ''}` : null],
          ['Expected investment', d?.investmentExpected ? `${fmt(d.investmentExpected.millNok, 0)} MNOK (${d.investmentExpected.fixYear} value)` : null],
        ]}
      />

      {d?.licensees?.length ? (
        <>
          <h3>Licensees</h3>
          <ul className="shares">
            {d.licensees.map((l) => (
              <li key={l.company} className="clickable" onClick={() => onPickCompany(companySlug(l.company))}>
                <span>{l.company}{l.company === p.operator ? <span className="op-badge">OP</span> : null}</span>
                <span className="share-bar"><span style={{ width: `${l.share}%` }} /></span>
                <span className="rank-v">{fmt(l.share, 2)} %</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {d?.reserves ? <Reserves r={d.reserves} /> : null}

      {facilities.length ? (
        <>
          <h3>Facilities <span className="muted small">({facilities.length})</span></h3>
          <ul className="links">
            {facilities.slice(0, 40).map((f) => (
              <li key={f.id} onClick={() => onPick(f.id)} className={f.active ? '' : 'inactive'}>
                <img className="list-icon" src={iconDataUrl(String(f.category), Boolean(f.processing))} alt="" />
                {f.name}
                <span className="muted small"> · {nice(f.type)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {d?.description?.length ? (
        <>
          <h3>About</h3>
          {d.description.map((x) => (
            <details key={x.heading} open={/development/i.test(x.heading)}>
              <summary>{x.heading}</summary>
              <p className="small">{x.text}</p>
            </details>
          ))}
        </>
      ) : null}
    </>
  );
}

function Reserves({ r }: { r: NonNullable<FieldDetail['reserves']> }) {
  const rows: [string, string][] = [
    ['oil', 'Oil (MSm³)'],
    ['gas', 'Gas (GSm³)'],
    ['ngl', 'NGL (Mt)'],
    ['cond', 'Condensate (MSm³)'],
    ['oe', 'Oil eq. (MSm³ o.e.)'],
  ];
  return (
    <>
      <h3>Reserves {r.asOf ? <span className="muted small">(as of {r.asOf})</span> : null}</h3>
      <table className="table">
        <thead>
          <tr><th /><th>Recoverable</th><th>Remaining</th></tr>
        </thead>
        <tbody>
          {rows.map(([k, label]) => (
            <tr key={k}>
              <td>{label}</td>
              <td>{fmt(r.recoverable[k], 2)}</td>
              <td>{fmt(r.remaining[k], 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function FacilityBody({ p, region, index, onPick }: { p: BaseProps; region: string; index: Props['index']; onPick: Props['onPick'] }) {
  const parentId = p.belongsToKind === 'FIELD' && p.belongsToNpdid ? `${region}-field-${p.belongsToNpdid}` : null;
  const parent = parentId ? (index.get(parentId)?.properties as BaseProps | undefined) : undefined;
  const [d, setD] = useState<FieldDetail | null>(null);
  useEffect(() => {
    setD(null);
    if (parent?.npdid) loadFieldDetail(region, parent.npdid).then(setD).catch(() => {});
  }, [parent?.npdid, region]);

  return (
    <>
      <Gallery key={p.id} names={[niceName(p.name)]} />
      <Facts
        rows={[
          ['Category', FACILITY_LABELS[String(p.category)]],
          ['Processing', p.processing ? 'Yes – processes oil/gas on site' : null],
          ['Functions', p.functions ? nice(p.functions) : null],
          ['Operator', p.operator],
          ['Belongs to', p.belongsTo ? `${nice(p.belongsTo)} (${nice(p.belongsToKind)})` : null],
          ['Pipeline system', p.system],
          ['Capacity', p.capacity],
          ['Products', p.commodity],
          ['Start-up', p.startup],
          ['Removed', p.removed],
          ['Design lifetime', p.designLifetime ? `${p.designLifetime} years` : null],
          ['Water depth', p.waterDepth ? `${fmt(p.waterDepth, 0)} m` : null],
          ['Fixed / moveable', nice(p.fixed)],
          ['Flaring observed', p.flaring],
          ['Nation', p.nation],
        ]}
      />
      {parent ? (
        <>
          <h3>
            Field production: <a className="link" onClick={() => onPick(parent.id)}>{parent.name}</a>
          </h3>
          {d ? <ProductionChart series={d.production} height={160} /> : <Skeleton h={160} />}
          <p className="muted small">Production is reported per field, not per facility.</p>
        </>
      ) : null}
    </>
  );
}

function DiscoveryBody({ p, region, index, onPick }: { p: BaseProps; region: string; index: Props['index']; onPick: Props['onPick'] }) {
  const fieldId = p.fieldNpdid ? `${region}-field-${p.fieldNpdid}` : null;
  return (
    <>
      <div className="tiles">
        <Tile v={fmt(p.recoverableOe, 2)} l="MSm³ o.e. recoverable (est.)" big />
        <Tile v={p.discoveryYear ? String(p.discoveryYear) : '–'} l="Discovery year" />
      </div>
      <Facts
        rows={[
          ['Operator', p.operator],
          ['Discovery well', p.discoveryWell],
          ['Area', p.area],
          [
            'Included in field',
            fieldId && index.has(fieldId) ? <a className="link" onClick={() => onPick(fieldId)}>{String(p.field)}</a> : p.field,
          ],
        ]}
      />
    </>
  );
}

function PipelineBody({ p }: { p: BaseProps }) {
  return (
    <Facts
      rows={[
        ['System', p.label ?? p.group],
        ['Pipeline no.', p.pipelineNo],
        ['From', nice(p.from)],
        ['To', nice(p.to)],
        ['Medium', p.medium],
        ['Diameter', p.dimension ? `${p.dimension}"` : null],
        ['Length', p.lengthKm ? `${fmt(p.lengthKm, 0)} km` : null],
        ['Capacity', p.capacity],
        ['Max water depth', p.waterDepth ? `${fmt(p.waterDepth, 0)} m` : null],
        ['Group', p.group !== p.label ? p.group : null],
        ['Belongs to', nice(p.belongsTo)],
        ['Start-up', p.startup ?? p.startYear],
        ['Operator', p.operator],
        ['Owner', p.owner],
      ]}
    />
  );
}

function WellboreBody({ p }: { p: BaseProps }) {
  return (
    <Facts
      rows={[
        ['Alias', p.alias],
        ['Purpose', nice(p.purpose)],
        ['Type', nice(p.wellType)],
        ['Content', nice(p.content)],
        ['Spudded', p.entry],
        ['Completed', p.completion],
        ['Operator', p.operator],
        ['Field', nice(p.field)],
        ['Discovery', p.discovery],
        ['Total depth (MD)', p.totalDepth ? `${fmt(p.totalDepth, 0)} m` : null],
        ['Water depth', p.waterDepth ? `${fmt(p.waterDepth, 0)} m` : null],
        ['Formation at TD', nice(p.formationTd)],
        ['Age at TD', nice(p.ageTd)],
        ['Drilling facility', p.rig],
      ]}
    />
  );
}

function LicenceBody({ p }: { p: BaseProps }) {
  return (
    <Facts
      rows={[
        ['Type', p.licenceType],
        ['Operator', p.operator],
        ['Licensees', p.licensees],
        ['Blocks', p.blocks],
        ['Fields', p.fields],
        ['Granted', p.granted],
        ['Valid to', p.validTo],
        ['Licensing round', p.round],
      ]}
    />
  );
}

function FlareBody({ p }: { p: BaseProps }) {
  const vols = (Array.isArray(p.vols) ? p.vols : []) as number[];
  const from = Number(p.from);
  const rows = vols.map((v, i) => ({ year: String(from + i), v }));
  const last = rows[rows.length - 1];
  const peak = rows.reduce((a, r) => (r.v > a.v ? r : a), rows[0] ?? { year: '–', v: 0 });
  return (
    <>
      <div className="tiles">
        <Tile v={fmt(last?.v ?? 0, 1)} l={`million m³ flared in ${last?.year ?? '–'}`} big />
        <Tile v={fmt(peak.v, 1)} l={`peak (${peak.year})`} />
      </div>
      {rows.length > 1 && (
        <div style={{ height: 150 }}>
          <ResponsiveContainer>
            <BarChart data={rows} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
              <XAxis dataKey="year" tick={{ fontSize: 10 }} interval={2} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v: number) => [`${fmt(v, 1)} million m³`, 'Flared']} />
              <Bar dataKey="v" fill={FLARE_COLOR} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <Facts
        rows={[
          ['Type', p.type],
          ['Location', p.offshore ? 'Offshore' : 'Onshore'],
          ['Operator', p.operator],
        ]}
      />
      <p className="muted small">
        Estimated from night-time satellite observations of the flame (VIIRS Nightfire). 1 bcm ≈ 6.3 million barrels of oil equivalent burnt
        without use.
      </p>
    </>
  );
}

/** Credit line for features that come from a supplementary layer source. */
function SourceNote({ src }: { src: unknown }) {
  const s = extraSource(src);
  if (!s) return null;
  return (
    <p className="small muted">
      Source: {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.attribution ?? s.label}</a> : s.attribution ?? s.label}
      {s.licence ? ` (${s.licence})` : ''}
    </p>
  );
}

// ---------------------------------------------------------------------------

function Facts({ rows }: { rows: [string, unknown][] }) {
  const shown = rows.filter(([, v]) => v != null && v !== '' && v !== '–');
  if (!shown.length) return null;
  return (
    <dl className="facts">
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v as ReactNode}</dd>
        </div>
      ))}
    </dl>
  );
}

function Tile({ v, l, big }: { v: string; l: string; big?: boolean }) {
  return (
    <div className={`tile${big ? ' big' : ''}`}>
      <div className="tile-v">{v}</div>
      <div className="tile-l">{l}</div>
    </div>
  );
}

function Badge({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span className="badge" style={color ? { borderColor: color, color } : undefined}>
      {children}
    </span>
  );
}

function Skeleton({ h }: { h: number }) {
  return <div className="skeleton" style={{ height: h }} />;
}

/** "OSEBERG A" → "Oseberg A" (keeps short codes like "FPSO" / single letters) */
function niceName(n: string) {
  return n
    .split(' ')
    .map((w) => (w.length <= 2 || /^(FPSO|FSU|PdQ|PDQ|DP|QP|LQ)$/i.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()))
    .join(' ');
}
