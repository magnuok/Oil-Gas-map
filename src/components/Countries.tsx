import { useMemo, useState } from 'react';
import { fmt } from '../lib/format';
import type { CountriesFile, CountryEnergy } from '../types';

type Fuel = 'oil' | 'gas' | 'total';
type RankBy = 'production' | 'consumption';

const FUELS: { id: Fuel; label: string }[] = [
  { id: 'oil', label: 'Oil' },
  { id: 'gas', label: 'Gas' },
  { id: 'total', label: 'Oil + gas' },
];

function value(country: CountryEnergy, fuel: Fuel, rankBy: RankBy) {
  const suffix = rankBy === 'production' ? 'ProductionTwh' : 'ConsumptionTwh';
  const oil = country[`oil${suffix}` as keyof CountryEnergy] as number | undefined;
  const gas = country[`gas${suffix}` as keyof CountryEnergy] as number | undefined;
  if (fuel === 'oil') return oil;
  if (fuel === 'gas') return gas;
  return oil == null && gas == null ? undefined : (oil ?? 0) + (gas ?? 0);
}

function year(country: CountryEnergy, fuel: Fuel, rankBy: RankBy) {
  const suffix = rankBy === 'production' ? 'ProductionYear' : 'ConsumptionYear';
  const oilYear = country[`oil${suffix}` as keyof CountryEnergy] as number | undefined;
  const gasYear = country[`gas${suffix}` as keyof CountryEnergy] as number | undefined;
  if (fuel === 'oil') return oilYear;
  if (fuel === 'gas') return gasYear;
  return [
    oilYear == null ? null : `oil ${oilYear}`,
    gasYear == null ? null : `gas ${gasYear}`,
  ].filter(Boolean).join(', ') || undefined;
}

export default function Countries({ data, error }: { data: CountriesFile | null; error: string | null }) {
  const [fuel, setFuel] = useState<Fuel>('total');
  const [rankBy, setRankBy] = useState<RankBy>('production');

  const ranked = useMemo(
    () =>
      (data?.countries ?? [])
        .filter((country) => (value(country, fuel, rankBy) ?? 0) > 0)
        .sort((a, b) => (value(b, fuel, rankBy) ?? 0) - (value(a, fuel, rankBy) ?? 0))
        .slice(0, 20),
    [data, fuel, rankBy],
  );
  if (error) return <div className="panel-body">{error}</div>;
  if (!data) return <div className="panel-body muted">Loading country energy data…</div>;

  const productionMax = Math.max(...ranked.map((country) => value(country, fuel, 'production') ?? 0), 1);
  const consumptionMax = Math.max(...ranked.map((country) => value(country, fuel, 'consumption') ?? 0), 1);

  return (
    <div className="panel-body">
      <div className="kicker">Country comparison</div>
      <h2>Who produces vs consumes?</h2>
      <p className="muted small">{data.note}</p>

      <div className="seg full country-fuels" role="group" aria-label="Energy type">
        {FUELS.map((item) => (
          <button key={item.id} className={fuel === item.id ? 'on' : ''} onClick={() => setFuel(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="seg full country-rank-toggle" role="group" aria-label="Rank countries by">
        <button className={rankBy === 'production' ? 'on' : ''} onClick={() => setRankBy('production')}>Top producers</button>
        <button className={rankBy === 'consumption' ? 'on' : ''} onClick={() => setRankBy('consumption')}>Top consumers</button>
      </div>

      <div className="country-heading">
        <span>Country</span>
        <span>Production</span>
        <span>Consumption</span>
      </div>
      <ol className="country-rank">
        {ranked.map((country) => {
          const production = value(country, fuel, 'production') ?? 0;
          const consumption = value(country, fuel, 'consumption') ?? 0;
          const productionYear = year(country, fuel, 'production');
          const consumptionYear = year(country, fuel, 'consumption');
          return (
            <li key={country.code} className="country-row" title={`${country.name} · production ${productionYear || 'n/a'} · consumption ${consumptionYear || 'n/a'}`}>
              <span className="country-name">{country.name}</span>
              <span className="country-value">
                <i className="country-bar"><i style={{ width: `${(production / productionMax) * 100}%` }} /></i>
                <b>{production ? fmt(production, production < 100 ? 1 : 0) : '–'}</b>
              </span>
              <span className="country-value">
                <i className="country-bar consumption"><i style={{ width: `${(consumption / consumptionMax) * 100}%` }} /></i>
                <b>{consumption ? fmt(consumption, consumption < 100 ? 1 : 0) : '–'}</b>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="small muted right">TWh/year · values shown for each country’s latest available year</p>
      <p className="source small muted">
        Source: <a href={data.sourceUrl} target="_blank" rel="noreferrer">Our World in Data</a>. {data.source}. {data.licence}.
      </p>
    </div>
  );
}
