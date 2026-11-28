import { HISTORY_EVENTS } from '../config/historyEvents';
import type { HistoryEvent, HistoryFile, HistoryFuel, HistorySeries } from '../types';

/**
 * Approximate conversions from the TWh of the source. 1 Mtoe = 11.63 TWh; the Energy Institute uses
 * ~7.33 barrels per tonne of crude and ~10.5 TWh per billion m³ of gas. They are shown as "≈".
 */
export const TWH_PER_MTOE = 11.63;
export const BBL_PER_TONNE = 7.33;
export const TWH_PER_BCM = 10.55;
export const twhToMbd = (twh: number) => (twh / TWH_PER_MTOE) * BBL_PER_TONNE / 365;
export const twhToBcm = (twh: number) => twh / TWH_PER_BCM;

export function seriesValue(s: HistorySeries, fuel: HistoryFuel, year: number): number | null {
  const i = year - s.from;
  if (i < 0 || i >= s.oil.length) return null;
  const oil = s.oil[i], gas = s.gas[i];
  if (fuel === 'oil') return oil;
  if (fuel === 'gas') return gas;
  return oil == null && gas == null ? null : (oil ?? 0) + (gas ?? 0);
}

export function worldValue(h: HistoryFile, fuel: HistoryFuel, year: number): number | null {
  const i = year - h.from;
  if (i < 0 || i >= h.world.oil.length) return null;
  const oil = h.world.oil[i], gas = h.world.gas[i];
  if (fuel === 'oil') return oil;
  if (fuel === 'gas') return gas;
  return oil == null && gas == null ? null : (oil ?? 0) + (gas ?? 0);
}

export interface RankedProducer {
  code: string;
  name: string;
  value: number;
  /** share of the world total that year (0–1) */
  share: number;
  approx: boolean;
}

export function rankProducers(h: HistoryFile, fuel: HistoryFuel, year: number, limit = 10): RankedProducer[] {
  const world = worldValue(h, fuel, year) ?? 0;
  const rows: RankedProducer[] = [];
  for (const s of h.countries) {
    const value = seriesValue(s, fuel, year);
    if (value == null || value <= 0) continue;
    rows.push({ code: s.code, name: s.name, value, share: world > 0 ? value / world : 0, approx: (s.approxUntil ?? 0) >= year });
  }
  return rows.sort((a, b) => b.value - a.value).slice(0, limit);
}

/** Human-readable production: barrels per day for oil, bcm for gas, TWh when both are mixed. */
export function fmtEnergy(twh: number | null | undefined, fuel: HistoryFuel): string {
  if (twh == null) return '–';
  if (fuel === 'oil') {
    const mbd = twhToMbd(twh);
    return mbd >= 1 ? `≈ ${mbd.toFixed(mbd < 10 ? 1 : 0)} Mb/d` : `≈ ${Math.round(mbd * 1000).toLocaleString('en')} kb/d`;
  }
  if (fuel === 'gas') {
    const bcm = twhToBcm(twh);
    return `≈ ${bcm >= 100 ? Math.round(bcm).toLocaleString('en') : bcm.toFixed(1)} bcm/yr`;
  }
  return `${Math.round(twh).toLocaleString('en')} TWh/yr`;
}

export const FUEL_LABELS: Record<HistoryFuel, string> = { oil: 'Oil', gas: 'Gas', total: 'Oil + gas' };

/** The most recent storyline event up to and including `year` (events of the same year in list order). */
export function latestEventUpTo(year: number): HistoryEvent | null {
  let found: HistoryEvent | null = null;
  for (const e of HISTORY_EVENTS) {
    if (e.year > year) break;
    found = e;
  }
  return found;
}

export const FIRST_EVENT_YEAR = HISTORY_EVENTS[0].year;
