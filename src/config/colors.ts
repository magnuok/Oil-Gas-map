/** Shared colour palette (map + charts + legend). */
export const HC_COLORS: Record<string, string> = {
  OIL: '#22c55e',
  'OIL/GAS': '#eab308',
  'OIL/CONDENSATE': '#84cc16',
  GAS: '#ef4444',
  'GAS/CONDENSATE': '#f97316',
};
export const HC_FALLBACK = '#94a3b8';

export const HC_LABELS: Record<string, string> = {
  OIL: 'Oil',
  'OIL/GAS': 'Oil & gas',
  'OIL/CONDENSATE': 'Oil & condensate',
  GAS: 'Gas',
  'GAS/CONDENSATE': 'Gas & condensate',
};

export const PIPE_COLORS: Record<string, string> = {
  Gas: '#f87171',
  Oil: '#4ade80',
  Condensate: '#fb923c',
  'Oil/gas': '#facc15',
  Water: '#38bdf8',
  'Co2 injection': '#a78bfa',
};

export const FACILITY_COLORS: Record<string, string> = {
  fixed: '#38bdf8',
  ship: '#f472b6',
  floater: '#c084fc',
  subsea: '#a3a3a3',
  onshore: '#facc15',
  landfall: '#fde68a',
  loading: '#2dd4bf',
  wind: '#5eead4',
  refinery: '#fb923c',
  lng: '#818cf8',
  gasplant: '#f87171',
  terminal: '#a3e635',
  compressor: '#94a3b8',
  other: '#cbd5e1',
};
export const FACILITY_LABELS: Record<string, string> = {
  fixed: 'Fixed platform (jacket, concrete)',
  ship: 'FPSO / FSU (ship-shaped)',
  floater: 'Floating platform (semi, TLP, spar)',
  subsea: 'Subsea template',
  onshore: 'Onshore plant / terminal',
  landfall: 'Landfall',
  loading: 'Loading buoy',
  wind: 'Offshore wind',
  refinery: 'Refinery',
  lng: 'LNG terminal',
  gasplant: 'Gas / oil processing plant',
  terminal: 'Petroleum terminal / tank farm',
  compressor: 'Compressor station',
  other: 'Other',
};

/** Company palette (top companies get a fixed colour, rest grey) */
export const COMPANY_COLORS = ['#38bdf8', '#f59e0b', '#22c55e', '#e879f9', '#ef4444', '#14b8a6', '#a78bfa', '#f97316', '#84cc16', '#ec4899', '#06b6d4', '#eab308'];

/** Chart series colours */
export const SERIES = {
  oil: '#22c55e',
  gas: '#ef4444',
  ngl: '#a855f7',
  cond: '#f97316',
  water: '#38bdf8',
};

/** Sequential ramp for "production last 12 months" (MSm³ o.e.) */
export const PROD_RAMP: [number, string][] = [
  [0, '#1e293b'],
  [0.05, '#3b0764'],
  [0.5, '#7e22ce'],
  [2, '#db2777'],
  [5, '#f97316'],
  [15, '#facc15'],
  [40, '#fef9c3'],
];

/** Gas flaring sites (VIIRS): circle colour */
export const FLARE_COLOR = '#f97316';
