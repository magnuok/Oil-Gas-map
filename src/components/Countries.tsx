import { useEffect, useMemo, useState } from 'react';
import { fmt } from '../lib/format';
import { loadTrade } from '../lib/data';
import { FLOW_GROUP, countryBalance, countryValue, countryYear, formatFlow } from '../lib/energy';
import type { CountriesFile, CountryEnergy, MapMode, TradeFile, TradeFlow, WorldFuel, WorldLayers } from '../types';
import WorldControls from './WorldControls';

type RankBy = 'production' | 'consumption' | 'exporters' | 'importers';

const FUELS: { id: WorldFuel; label: string }[] = [
  { id: 'oil', label: 'Oil' },
  { id: 'gas', label: 'Gas' },
  { id: 'total', label: 'Oil + gas' },
];
const FUEL_LABEL: Record<WorldFuel, string> = { oil: 'Oil', gas: 'Gas', total: 'Oil + gas' };
const RANKS: { id: RankBy; label: string }[] = [
  { id: 'production', label: 'Producers' },
  { id: 'consumption', label: 'Consumers' },
  { id: 'exporters', label: 'Net exporters' },
  { id: 'importers', label: 'Net importers' },
];

function rankValue(country: CountryEnergy, fuel: WorldFuel, rankBy: RankBy) {
  if (rankBy === 'production' || rankBy === 'consumption') return countryValue(country, fuel, rankBy);
  const net = countryBalance(country, fuel);
  if (net == null) return undefined;
  return rankBy === 'exporters' ? net : -net;
}

interface Props {
  data: CountriesFile | null;
  error: string | null;
  /** ISO3 of the country shown in detail */
  selected: string | null;
  onSelect: (code: string | null) => void;
  world: WorldLayers;
  mode: MapMode;
  onModeChange: (mode: MapMode) => void;
  onWorldChange: (patch: Partial<WorldLayers>) => void;
  onShowWorld: () => void;
}

export default function Countries({ data, error, selected, onSelect, world, mode, onModeChange, onWorldChange, onShowWorld }: Props) {
  const fuel = world.fuel;
  const onMap = mode !== 'regions' && (world.countries || world.flows);
  const [rankBy, setRankBy] = useState<RankBy>('production');
  const [trade, setTrade] = useState<TradeFile | null>(null);
  useEffect(() => {
    loadTrade().then(setTrade).catch((e) => console.error('Unable to load trade flows', e));
  }, []);

  const ranked = useMemo(
    () =>
      (data?.countries ?? [])
        .filter((country) => (rankValue(country, fuel, rankBy) ?? 0) > 0)
        .sort((a, b) => (rankValue(b, fuel, rankBy) ?? 0) - (rankValue(a, fuel, rankBy) ?? 0))
        .slice(0, 20),
    [data, fuel, rankBy],
  );
  if (error) return <div className="panel-body">{error}</div>;
  if (!data) return <div className="panel-body muted">Loading country energy data…</div>;

  const country = selected ? data.countries.find((c) => c.code === selected) : null;
  if (country) return <CountryDetail country={country} fuel={fuel} trade={trade} data={data} onBack={() => onSelect(null)} onPick={onSelect} />;

  const productionMax = Math.max(...ranked.map((c) => countryValue(c, fuel, 'production') ?? 0), 1);
  const consumptionMax = Math.max(...ranked.map((c) => countryValue(c, fuel, 'consumption') ?? 0), 1);

  return (
    <div className="panel-body">
      <div className="kicker">Country comparison</div>
      <h2>Who produces vs consumes?</h2>
      <p className="muted small">{data.note}</p>

      <div className="seg full country-fuels" role="group" aria-label="Energy type">
        {FUELS.map((item) => (
          <button key={item.id} className={fuel === item.id ? 'on' : ''} onClick={() => onWorldChange({ fuel: item.id })}>
            {item.label}
          </button>
        ))}
      </div>

      <div className="world-card">
        <div className="kicker">On the map</div>
        <WorldControls world={world} onChange={onWorldChange} onShowWorld={onShowWorld} compact />
        {onMap && (
          <label className="small muted keep-infra">
            <input type="checkbox" checked={mode === 'both'} onChange={() => onModeChange(mode === 'both' ? 'world' : 'both')} />
            Keep fields &amp; platforms on the map too
          </label>
        )}
      </div>

      <div className="seg full country-rank-toggle" role="group" aria-label="Rank countries by">
        {RANKS.map((r) => (
          <button key={r.id} className={rankBy === r.id ? 'on' : ''} onClick={() => setRankBy(r.id)}>{r.label}</button>
        ))}
      </div>

      <div className="country-heading">
        <span>Country</span>
        <span>Production</span>
        <span>Consumption</span>
      </div>
      <ol className="country-rank">
        {ranked.map((c) => {
          const production = countryValue(c, fuel, 'production') ?? 0;
          const consumption = countryValue(c, fuel, 'consumption') ?? 0;
          return (
            <li key={c.code}>
              <button
                className="country-row"
                title={`${c.name} · production ${countryYear(c, fuel, 'production') || 'n/a'} · consumption ${countryYear(c, fuel, 'consumption') || 'n/a'}`}
                onClick={() => onSelect(c.code)}
              >
                <span className="country-name">{c.name}</span>
                <span className="country-value">
                  <i className="country-bar"><i style={{ width: `${(production / productionMax) * 100}%` }} /></i>
                  <b>{production ? fmt(production, production < 100 ? 1 : 0) : '–'}</b>
                </span>
                <span className="country-value">
                  <i className="country-bar consumption"><i style={{ width: `${(consumption / consumptionMax) * 100}%` }} /></i>
                  <b>{consumption ? fmt(consumption, consumption < 100 ? 1 : 0) : '–'}</b>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="small muted right">TWh/year · latest available year per country · click a country for details</p>
      <Sources data={data} trade={trade} />
    </div>
  );
}

/** " 2026" from a source text that names the Statistical Review edition, else "" */
const edition = (source: string) => {
  const y = source.match(/World Energy\s*\(?(20\d\d)\)?/)?.[1];
  return y ? ` ${y}` : '';
};

function Sources({ data, trade }: { data: CountriesFile; trade: TradeFile | null }) {
  return (
    <p className="source small muted">
      Source: <a href="https://www.energyinst.org/statistical-review" target="_blank" rel="noreferrer">Energy Institute Statistical Review of World Energy{edition(data.source)}</a>, extended with U.S. EIA data and processed by <a href={data.sourceUrl} target="_blank" rel="noreferrer">Our World in Data</a>.
      {trade && (
        <> Trade flows – source: <a href={trade.sourceUrl} target="_blank" rel="noreferrer">Energy Institute Statistical Review of World Energy{edition(trade.source)}</a> (oil {trade.years.oil}, gas {trade.years.gas}).</>
      )}
    </p>
  );
}

function CountryDetail({ country, fuel, trade, data, onBack, onPick }: {
  country: CountryEnergy;
  fuel: WorldFuel;
  trade: TradeFile | null;
  data: CountriesFile;
  onBack: () => void;
  onPick: (code: string) => void;
}) {
  const net = countryBalance(country, fuel);
  const inFuel = (f: TradeFlow) => fuel === 'total' || FLOW_GROUP[f.fuel] === fuel;
  const exports = trade?.flows.filter((f) => f.from === country.code && inFuel(f)).sort((a, b) => b.mtoe - a.mtoe) ?? [];
  const imports = trade?.flows.filter((f) => f.to === country.code && inFuel(f)).sort((a, b) => b.mtoe - a.mtoe) ?? [];
  const nodes = new Map((trade?.nodes ?? []).map((n) => [n.id, n]));

  return (
    <div className="panel-body">
      <div className="detail-head">
        <button className="back" onClick={onBack}>‹ All countries</button>
      </div>
      <div className="kicker">Country</div>
      <h2>{country.name}</h2>
      {net != null && (
        <div className="badges">
          <span className={`badge ${net >= 0 ? 'exporter' : 'importer'}`}>
            {FUEL_LABEL[fuel]}: net {net >= 0 ? 'exporter' : 'importer'} · {fmt(Math.abs(net), 0)} TWh/yr
          </span>
        </div>
      )}

      <div className="country-heading">
        <span></span>
        <span>Production</span>
        <span>Consumption</span>
      </div>
      <ol className="country-rank">
        {(['oil', 'gas', 'total'] as WorldFuel[]).map((f) => {
          const production = countryValue(country, f, 'production');
          const consumption = countryValue(country, f, 'consumption');
          const max = Math.max(production ?? 0, consumption ?? 0, 1);
          return (
            <li key={f} className={`country-row static ${f === fuel ? 'on' : ''}`} title={`production ${countryYear(country, f, 'production') || 'n/a'} · consumption ${countryYear(country, f, 'consumption') || 'n/a'}`}>
              <span className="country-name">{FUEL_LABEL[f]}</span>
              <span className="country-value">
                <i className="country-bar"><i style={{ width: `${((production ?? 0) / max) * 100}%` }} /></i>
                <b>{production != null ? fmt(production, production < 100 ? 1 : 0) : '–'}</b>
              </span>
              <span className="country-value">
                <i className="country-bar consumption"><i style={{ width: `${((consumption ?? 0) / max) * 100}%` }} /></i>
                <b>{consumption != null ? fmt(consumption, consumption < 100 ? 1 : 0) : '–'}</b>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="small muted right">TWh/year · latest available year per series</p>

      {trade && (exports.length > 0 || imports.length > 0) ? (
        <>
          <FlowList title={`${FUEL_LABEL[fuel]} exports to`} flows={exports} partner={(f) => f.to} nodes={nodes} onPick={onPick} />
          <FlowList title={`${FUEL_LABEL[fuel]} imports from`} flows={imports} partner={(f) => f.from} nodes={nodes} onPick={onPick} />
          <p className="small muted">{trade.note}</p>
        </>
      ) : trade ? (
        <p className="small muted">No country-level trade flows in the Energy Institute tables for this country – it is part of a regional aggregate such as “Other Europe”.</p>
      ) : null}
      <Sources data={data} trade={trade} />
    </div>
  );
}

function FlowList({ title, flows, partner, nodes, onPick }: {
  title: string;
  flows: TradeFlow[];
  partner: (f: TradeFlow) => string;
  nodes: Map<string, { name: string; code?: string }>;
  onPick: (code: string) => void;
}) {
  if (!flows.length) return null;
  const max = Math.max(...flows.map((f) => f.mtoe), 0.1);
  return (
    <>
      <div className="kicker flow-title">{title}</div>
      <ol className="country-rank">
        {flows.slice(0, 15).map((f) => {
          const id = partner(f);
          const node = nodes.get(id);
          return (
            <li key={`${f.fuel}-${id}`}>
              <button className="country-row flow-row" onClick={() => node?.code && onPick(id)} disabled={!node?.code}>
                <span className="country-name">{node?.name ?? id}</span>
                <span className="country-value">
                  <i className={`country-bar ${FLOW_GROUP[f.fuel]}`}><i style={{ width: `${(f.mtoe / max) * 100}%` }} /></i>
                </span>
                <span className="flow-text">{formatFlow(f)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
