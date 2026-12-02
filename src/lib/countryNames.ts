/** ISO 3166-1 alpha-2 code → English country name (the data uses "UK" for the United Kingdom). */
const display = typeof Intl !== 'undefined' && 'DisplayNames' in Intl ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const SPECIAL: Record<string, string> = { UK: 'United Kingdom', XK: 'Kosovo' };

export function countryName(code: string): string {
  if (SPECIAL[code]) return SPECIAL[code];
  try {
    return display?.of(code) ?? code;
  } catch {
    return code;
  }
}

export interface CountryOption {
  code: string;
  name: string;
  /** production last 12 months, MSm³ o.e. */
  oe12: number;
}
