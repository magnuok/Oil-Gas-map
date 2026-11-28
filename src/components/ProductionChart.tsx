import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SERIES } from '../config/colors';
import { daysInMonth, fmt, msm3ToKboed } from '../lib/format';
import type { ProductionSeries } from '../types';

type Resolution = 'monthly' | 'yearly';
type Unit = 'kboed' | 'sm3';

const KEYS = [
  { key: 'oil', label: 'Oil', color: SERIES.oil },
  { key: 'cond', label: 'Condensate', color: SERIES.cond },
  { key: 'ngl', label: 'NGL', color: SERIES.ngl },
  { key: 'gas', label: 'Gas', color: SERIES.gas },
] as const;

interface Row {
  t: string;
  oil: number;
  gas: number;
  ngl: number;
  cond: number;
  partial?: boolean;
  months?: number;
}

/**
 * Stacked production chart. All products are shown in oil equivalents so they
 * can be stacked (1000 Sm³ gas = 1 Sm³ o.e.; Sodir reports gas in billion Sm³
 * and liquids in million Sm³, so the values are numerically equal in MSm³ o.e.).
 */
export default function ProductionChart({
  series,
  yearlyRows,
  defaultResolution = 'yearly',
  height = 200,
}: {
  series?: ProductionSeries | null;
  yearlyRows?: Row[];
  defaultResolution?: Resolution;
  height?: number;
}) {
  const [res, setRes] = useState<Resolution>(defaultResolution);
  const [unit, setUnit] = useState<Unit>('kboed');

  const data = useMemo(() => {
    let rows: (Row & { days: number })[] = [];
    if (series) {
      const monthly = series.t.map((t, i) => ({
        t,
        days: daysInMonth(t),
        oil: series.oil[i] ?? 0,
        gas: series.gas[i] ?? 0,
        ngl: series.ngl[i] ?? 0,
        cond: series.cond[i] ?? 0,
      }));
      if (res === 'monthly') rows = monthly;
      else {
        const by = new Map<string, Row & { days: number; n: number }>();
        for (const m of monthly) {
          const y = m.t.slice(0, 4);
          const r = by.get(y) ?? { t: y, days: 0, n: 0, oil: 0, gas: 0, ngl: 0, cond: 0 };
          r.days += m.days;
          r.n += 1;
          r.oil += m.oil;
          r.gas += m.gas;
          r.ngl += m.ngl;
          r.cond += m.cond;
          by.set(y, r);
        }
        rows = [...by.values()].map((r) => ({ ...r, partial: r.n < 12 }));
      }
    } else if (yearlyRows) {
      rows = yearlyRows.map((r) => ({ ...r, days: r.months && r.months < 12 ? r.months * 30.44 : 365 }));
    }
    return rows.map((r) => {
      const conv = (v: number) => (unit === 'kboed' ? msm3ToKboed(v, r.days) : v);
      return { t: r.t, partial: r.partial, oil: conv(r.oil), gas: conv(r.gas), ngl: conv(r.ngl), cond: conv(r.cond) };
    });
  }, [series, yearlyRows, res, unit]);

  if (!data.length) return <div className="muted small">No production reported.</div>;

  const unitLabel = unit === 'kboed' ? 'kboe/d' : res === 'monthly' ? 'MSm³ o.e./month' : 'MSm³ o.e./year';
  const visibleKeys = KEYS.filter((k) => data.some((d) => (d[k.key] ?? 0) > 0.0005));

  return (
    <div className="chart">
      <div className="chart-controls">
        {series ? (
          <div className="seg">
            <button className={res === 'yearly' ? 'on' : ''} onClick={() => setRes('yearly')}>Yearly</button>
            <button className={res === 'monthly' ? 'on' : ''} onClick={() => setRes('monthly')}>Monthly</button>
          </div>
        ) : (
          <span />
        )}
        <div className="seg">
          <button className={unit === 'kboed' ? 'on' : ''} onClick={() => setUnit('kboed')} title="Thousand barrels of oil equivalent per day">kboe/d</button>
          <button className={unit === 'sm3' ? 'on' : ''} onClick={() => setUnit('sm3')} title="Million standard cubic metres oil equivalent">MSm³</button>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} margin={{ top: 6, right: 4, left: -6, bottom: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis dataKey="t" tick={{ fontSize: 10, fill: 'var(--muted)' }} tickLine={false} axisLine={false} minTickGap={24}
            tickFormatter={(t: string) => (res === 'monthly' && series ? t.slice(0, 4) : t)} />
          <YAxis tick={{ fontSize: 10, fill: 'var(--muted)' }} tickLine={false} axisLine={false} width={44}
            tickFormatter={(v: number) => (v >= 1000 ? `${fmt(v / 1000, 1)}k` : fmt(v, v < 10 ? 1 : 0))} />
          <Tooltip
            contentStyle={{ background: 'var(--panel-solid)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: 'var(--text)', fontWeight: 600 }}
            formatter={(v: number, name: string) => [`${fmt(v, unit === 'kboed' ? 1 : 3)} ${unitLabel}`, name]}
            labelFormatter={(t: string, p) => (p?.[0]?.payload?.partial ? `${t} (partial year)` : t)}
          />
          {visibleKeys.map((k) => (
            <Area key={k.key} type="monotone" dataKey={k.key} name={k.label} stackId="1" stroke={k.color} fill={k.color}
              fillOpacity={0.55} strokeWidth={1.2} isAnimationActive={false} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
      <div className="chart-legend">
        {visibleKeys.map((k) => (
          <span key={k.key}><i style={{ background: k.color }} />{k.label}</span>
        ))}
        <span className="muted">{unitLabel}</span>
      </div>
    </div>
  );
}
