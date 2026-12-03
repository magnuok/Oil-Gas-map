import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, Treemap, XAxis, YAxis } from 'recharts';
import { COMPANY_COLORS, HC_COLORS, HC_FALLBACK } from '../config/colors';
import { fmt, msm3ToKboed } from '../lib/format';
import type { CompaniesFile, Company } from '../types';

type Metric = 'equity12' | 'operated12' | 'remainingNet';
const METRICS: { id: Metric; label: string; unit: string; conv: (v: number) => number; hint: string }[] = [
  { id: 'equity12', label: 'Equity production', unit: 'kboe/d', conv: (v) => msm3ToKboed(v, 365), hint: 'Field production × licence share, last 12 months' },
  { id: 'operated12', label: 'Operated', unit: 'kboe/d', conv: (v) => msm3ToKboed(v, 365), hint: 'Gross production from fields the company operates' },
  { id: 'remainingNet', label: 'Net reserves', unit: 'MSm³ o.e.', conv: (v) => v, hint: 'Remaining reserves × licence share' },
];

export function companyColor(rank: number) {
  return rank < COMPANY_COLORS.length ? COMPANY_COLORS[rank] : '#64748b';
}

/** List / treemap of all companies: who are the big players vs the long tail? */
const RANK_MAX = 150;

export function CompanyList({ data, onPick, scope = 'world', onScope, scopeLabel }: {
  data: CompaniesFile | null;
  onPick: (id: string) => void;
  /** whole world, or only the data regions in view */
  scope?: 'world' | 'view';
  onScope?: (s: 'world' | 'view') => void;
  /** name of what is in view ("Norway – …", "3 regions in view"); null when the map shows the world */
  scopeLabel?: string | null;
}) {
  const [metric, setMetric] = useState<Metric>('equity12');
  const m = METRICS.find((x) => x.id === metric)!;

  const ranked = useMemo(
    () => (data ? [...data.companies].filter((c) => c[metric] > 0).sort((a, b) => b[metric] - a[metric]) : []),
    [data, metric],
  );
  if (!data) return <div className="panel-body muted">Loading…</div>;

  const total = ranked.reduce((s, c) => s + c[metric], 0);
  const top = (n: number) => ranked.slice(0, n).reduce((s, c) => s + c[metric], 0) / total;
  // Herfindahl–Hirschman index (0–10 000) – a standard market concentration measure
  const hhi = ranked.reduce((s, c) => s + ((c[metric] / total) * 100) ** 2, 0);
  const rankOf = new Map(
    [...data.companies].sort((a, b) => b.equity12 - a.equity12).map((c, i) => [c.id, i] as const),
  );

  const TOP_N = 10;
  const treeData = [
    ...ranked.slice(0, TOP_N).map((c) => ({ name: c.short, id: c.id, size: m.conv(c[metric]), fill: companyColor(rankOf.get(c.id)!) })),
    ...(ranked.length > TOP_N
      ? [{ name: `${ranked.length - TOP_N} others`, id: '', size: m.conv(ranked.slice(TOP_N).reduce((s, c) => s + c[metric], 0)), fill: '#475569' }]
      : []),
  ];
  const max = ranked[0]?.[metric] ?? 1;

  return (
    <div className="panel-body">
      <div className="kicker">Companies</div>
      <h2>Who produces?</h2>
      {onScope && (
        <div className="seg full scope-seg" role="group" aria-label="Companies of">
          <button className={scope === 'world' || !scopeLabel ? 'on' : ''} onClick={() => onScope('world')}>Whole world</button>
          <button className={scope === 'view' && scopeLabel ? 'on' : ''} disabled={!scopeLabel} onClick={() => onScope('view')} title={scopeLabel ? `Data regions in view: ${scopeLabel}` : 'Zoom in to rank the companies of the regions in view'}>
            {scopeLabel && scope === 'view' ? scopeLabel : 'Regions in view'}
          </button>
        </div>
      )}
      <div className="seg full" style={{ margin: '6px 0 4px' }}>
        {METRICS.map((x) => (
          <button key={x.id} className={metric === x.id ? 'on' : ''} onClick={() => setMetric(x.id)}>{x.label}</button>
        ))}
      </div>
      <p className="muted small">{m.hint}. Data up to {data.cutoff}.</p>

      <div className="tiles">
        <div className="tile big">
          <div className="tile-v">{fmt(top(3) * 100, 0)} %</div>
          <div className="tile-l">held by top 3</div>
        </div>
        <div className="tile">
          <div className="tile-v">{ranked.length}</div>
          <div className="tile-l">companies</div>
        </div>
        <div className="tile" title="Herfindahl–Hirschman index: <1500 unconcentrated, >2500 highly concentrated">
          <div className="tile-v">{fmt(hhi, 0)}</div>
          <div className="tile-l">HHI concentration</div>
        </div>
      </div>

      <div className="treemap">
        <ResponsiveContainer width="100%" height={210}>
          <Treemap
            data={treeData}
            dataKey="size"
            isAnimationActive={false}
            stroke="var(--panel-solid)"
            content={<TreeCell onPick={onPick} total={treeData.reduce((s, d) => s + d.size, 0)} />}
          />
        </ResponsiveContainer>
      </div>

      <h3>Ranking <span className="muted small">({m.unit})</span></h3>
      <ol className="rank">
        {ranked.slice(0, RANK_MAX).map((c) => (
          <li key={c.id} onClick={() => onPick(c.id)} title={c.name}>
            <span className="rank-name">
              <i style={{ background: companyColor(rankOf.get(c.id)!) }} />
              {c.short}
            </span>
            <span className="rank-bar">
              <span style={{ width: `${Math.max(0.8, (c[metric] / max) * 100)}%`, background: companyColor(rankOf.get(c.id)!) }} />
            </span>
            <span className="rank-v">{fmt(m.conv(c[metric]), m.conv(c[metric]) < 10 ? 1 : 0)}</span>
          </li>
        ))}
      </ol>
      {ranked.length > RANK_MAX && <p className="small muted">Top {RANK_MAX} of {ranked.length} – search for any company by name.</p>}
      <p className="source small muted">{data.note} Petoro manages the Norwegian State's Direct Financial Interest (SDFI).</p>
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function TreeCell(props: any) {
  const { x, y, width, height, name, fill, id, size, onPick, total } = props;
  if (width <= 0 || height <= 0) return null;
  const pct = total ? (size / total) * 100 : 0;
  return (
    <g onClick={() => id && onPick(id)} style={{ cursor: id ? 'pointer' : 'default' }}>
      <rect x={x} y={y} width={width} height={height} fill={fill} fillOpacity={0.85} stroke="var(--panel-solid)" strokeWidth={2} rx={4} />
      {width > 46 && height > 28 && (
        <>
          <text x={x + 6} y={y + 16} fill="#0b1220" fontSize={12} fontWeight={700}>{name}</text>
          <text x={x + 6} y={y + 30} fill="#0b1220" fontSize={11} opacity={0.8}>{fmt(pct, pct < 10 ? 1 : 0)} %</text>
        </>
      )}
    </g>
  );
}

/** Company profile */
export function CompanyDetail({
  company,
  rank,
  onBack,
  onPickField,
}: {
  company: Company;
  rank: number;
  onBack: () => void;
  onPickField: (id: string) => void;
}) {
  const c = company;
  const color = companyColor(rank);
  const history = c.yearly.filter((y) => y.y >= 1990).map((y) => ({ t: String(y.y), v: msm3ToKboed(y.oe, 365) }));
  const maxNet = Math.max(...c.fields.map((f) => f.oe12 * f.share), 0.0001);

  return (
    <div className="panel-body">
      <div className="detail-head">
        <button className="back" onClick={onBack}>← All companies</button>
      </div>
      <div className="kicker"><i className="dot" style={{ background: color }} />Company · #{rank + 1} by equity production</div>
      <h2>{c.name}</h2>

      <div className="tiles">
        <div className="tile big">
          <div className="tile-v">{fmt(msm3ToKboed(c.equity12, 365), 1)}</div>
          <div className="tile-l">kboe/d equity (last 12 mo)</div>
        </div>
        <div className="tile">
          <div className="tile-v">{fmt(msm3ToKboed(c.operated12, 365), 0)}</div>
          <div className="tile-l">kboe/d operated</div>
        </div>
        <div className="tile">
          <div className="tile-v">{fmt(c.remainingNet, 1)}</div>
          <div className="tile-l">MSm³ o.e. net reserves</div>
        </div>
      </div>
      <p className="small muted">
        Partner in <b>{c.fields.length}</b> fields, operator of <b>{c.operatedFields}</b>. Fields where the company holds a share are
        highlighted on the map; bubble size = net production.
      </p>

      {history.some((h) => h.v > 0) && (
        <>
          <h3>Equity production history <span className="muted small">(current ownership)</span></h3>
          <div className="chart">
            <ResponsiveContainer width="100%" height={150}>
              <AreaChart data={history} margin={{ top: 6, right: 4, left: -6, bottom: 0 }}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="t" tick={{ fontSize: 10, fill: 'var(--muted)' }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis tick={{ fontSize: 10, fill: 'var(--muted)' }} tickLine={false} axisLine={false} width={44}
                  tickFormatter={(v: number) => (v >= 1000 ? `${fmt(v / 1000, 1)}k` : fmt(v, 0))} />
                <Tooltip contentStyle={{ background: 'var(--panel-solid)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
                  formatter={(v: number) => [`${fmt(v, 1)} kboe/d`, 'Equity']} />
                <Area dataKey="v" stroke={color} fill={color} fillOpacity={0.4} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      <h3>Field portfolio</h3>
      <ul className="portfolio">
        {c.fields.map((f) => {
          const net = f.oe12 * (f.share / 100);
          return (
            <li key={f.id} onClick={() => onPickField(f.id)}>
              <span className="rank-name">
                <i style={{ background: HC_COLORS[f.hc] ?? HC_FALLBACK }} />
                {f.name}
                {f.operator && <span className="op-badge" title="Operator">OP</span>}
              </span>
              <span className="muted small">{fmt(f.share, 1)} %</span>
              <span className="rank-bar"><span style={{ width: `${(net / (maxNet / 100)) * 100}%`, background: color }} /></span>
              <span className="rank-v">{net > 0 ? fmt(msm3ToKboed(net, 365), 1) : '–'}</span>
            </li>
          );
        })}
      </ul>
      <div className="small muted right">net kboe/d</div>
    </div>
  );
}
