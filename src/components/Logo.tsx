/**
 * The Crude Atlas mark: an oil drop in front of a globe graticule. Colours follow the theme
 * (`--logo-drop`, `--logo-globe`, `--logo-highlight`) so the same component works on paper and ink.
 * Static exports live in public/icons/ (mark.svg, PNG app icons) – see docs/BRAND.md.
 */
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <g fill="none" stroke="var(--logo-globe)" strokeWidth="3.2" strokeLinecap="round">
        <circle cx="50" cy="54" r="34" />
        <ellipse cx="50" cy="54" rx="15" ry="34" />
        <line x1="16" y1="54" x2="84" y2="54" />
        <path d="M22 36 Q50 45 78 36M22 72 Q50 63 78 72" />
      </g>
      <path d="M50 18 C50 18 29 46 29 59 a21 21 0 0 0 42 0 C71 46 50 18 50 18Z" fill="var(--logo-drop)" stroke="var(--panel-solid)" strokeWidth="3.5" />
      <path d="M40 61 a10 10 0 0 0 9 10" fill="none" stroke="var(--logo-highlight)" strokeWidth="3.5" strokeLinecap="round" opacity=".55" />
    </svg>
  );
}
