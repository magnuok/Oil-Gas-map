const nf = (d: number) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: d, minimumFractionDigits: 0 });

export function fmt(v: unknown, digits = 1): string {
  if (v == null || v === '' || (typeof v === 'number' && Number.isNaN(v))) return '–';
  if (typeof v === 'number') return nf(digits).format(v);
  return String(v);
}

/** Title-case shouty SODIR strings: "IN SERVICE" → "In service" */
export function nice(v: unknown): string {
  if (v == null || v === '') return '–';
  const s = String(v);
  if (s !== s.toUpperCase()) return s;
  return s.charAt(0) + s.slice(1).toLowerCase();
}

export function year(d: unknown): string {
  return typeof d === 'string' && d.length >= 4 ? d.slice(0, 4) : '–';
}

/** 1 Sm³ = 6.2898 bbl. Million Sm³ o.e. per period → thousand boe/day */
export const SM3_TO_BBL = 6.2898;
export function msm3ToKboed(msm3: number, days: number) {
  return (msm3 * 1e6 * SM3_TO_BBL) / days / 1000;
}
export function daysInMonth(t: string) {
  const [y, m] = t.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
