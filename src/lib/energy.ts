import type { CountryEnergy, TradeFile, TradeFlow, TradeFuel, WorldFuel, WorldMetric } from '../types';

/** TWh/year for a fuel, or undefined when the country has no data for it. */
export function countryValue(country: CountryEnergy, fuel: WorldFuel, metric: 'production' | 'consumption'): number | undefined {
  const suffix = metric === 'production' ? 'ProductionTwh' : 'ConsumptionTwh';
  const oil = country[`oil${suffix}`];
  const gas = country[`gas${suffix}`];
  if (fuel === 'oil') return oil;
  if (fuel === 'gas') return gas;
  return oil == null && gas == null ? undefined : (oil ?? 0) + (gas ?? 0);
}

/** Production − consumption (TWh/year); positive = net exporter. */
export function countryBalance(country: CountryEnergy, fuel: WorldFuel): number | undefined {
  const production = countryValue(country, fuel, 'production');
  const consumption = countryValue(country, fuel, 'consumption');
  if (production == null && consumption == null) return undefined;
  return (production ?? 0) - (consumption ?? 0);
}

export function countryMetric(country: CountryEnergy, fuel: WorldFuel, metric: WorldMetric): number | undefined {
  return metric === 'balance' ? countryBalance(country, fuel) : countryValue(country, fuel, metric);
}

export function countryYear(country: CountryEnergy, fuel: WorldFuel, metric: 'production' | 'consumption'): string | undefined {
  const suffix = metric === 'production' ? 'ProductionYear' : 'ConsumptionYear';
  const oilYear = country[`oil${suffix}`];
  const gasYear = country[`gas${suffix}`];
  if (fuel === 'oil') return oilYear == null ? undefined : String(oilYear);
  if (fuel === 'gas') return gasYear == null ? undefined : String(gasYear);
  return [oilYear == null ? null : `oil ${oilYear}`, gasYear == null ? null : `gas ${gasYear}`].filter(Boolean).join(', ') || undefined;
}

export const FLOW_GROUP: Record<TradeFuel, 'oil' | 'gas'> = { crude: 'oil', products: 'oil', pipeline: 'gas', lng: 'gas' };
export const FLOW_LABELS: Record<TradeFuel, string> = { crude: 'crude oil', products: 'oil products', pipeline: 'pipeline gas', lng: 'LNG' };

export const flowsForFuel = (trade: TradeFile, fuel: WorldFuel): TradeFlow[] =>
  fuel === 'total' ? trade.flows : trade.flows.filter((f) => FLOW_GROUP[f.fuel] === fuel);

export const formatFlow = (f: TradeFlow) => `${f.value < 10 ? f.value.toFixed(1) : Math.round(f.value)} ${f.unit} ${FLOW_LABELS[f.fuel]}`;
