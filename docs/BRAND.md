# Crude Atlas – brand guide

**Crude Atlas** – *The world's oil & gas, on one map.*

The identity is called **Paper atlas**: cream paper, ink-black type and an amber accent. It
deliberately looks like a printed atlas rather than a dark "trading terminal", which is what most
energy and map apps default to. The dark theme, **Ink**, inverts the same three colours.

## Mark

An oil drop in front of a globe graticule – *crude* and *atlas* in one shape.

| File | Use |
|---|---|
| `public/icons/mark.svg` | Master artwork on a cream tile (square, 100×100 viewBox). Favicon. |
| `public/icons/mark-transparent.svg` | Mark without tile – for placing on any background. |
| `public/icons/icon-192.png`, `icon-512.png` | PWA / Android icons. |
| `public/icons/maskable-512.png` | Android adaptive icon – artwork kept inside the 80 % safe zone. |
| `public/icons/apple-touch-icon.png` | iOS home-screen icon (180 px). |
| `public/icons/icon-1024.png` | App Store / Play Store listing icon (no transparency, no rounded corners – the stores add them). |
| `public/og.png` | 1200×630 social preview (Open Graph / Twitter). |
| `src/components/Logo.tsx` | The mark as a React component; colours follow the theme through CSS variables. |

Rules
* Minimum size 16 px. Below ~24 px the graticule becomes texture – that is fine, the drop still reads.
* Clear space around the mark: at least ¼ of its width.
* Do not rotate, add shadows, outline the globe in a second colour or recolour the drop outside the palette.
* On photos or busy maps use the tiled version (`mark.svg`), never the transparent one.

## Colour

| Token | Hex | Role |
|---|---|---|
| Paper | `#f3ecdc` | Background, icon tile, drop on Ink |
| Paper light | `#fbf7ee` | Panels, cards on Paper |
| Ink | `#15181f` | Text, drop on Paper |
| Amber | `#d9922a` | Globe graticule, brand accent on Paper |
| Amber deep | `#b9731b` | UI accent on Paper (links, active tabs, buttons) – darker for contrast on cream |
| Amber bright | `#f0a73a` | UI accent and globe on Ink |
| Warm grey | `#6b665c` (Paper) / `#a39c8d` (Ink) | Secondary text |

The CSS tokens live at the top of `src/styles.css` (`:root`, `.theme-light` = Paper, `.theme-dark` = Ink).
Text on an accent-coloured surface uses `--on-accent` (paper-light on Paper, ink on Ink).

The data colours are **not** brand colours and must not change with the theme: oil green
`#22c55e`, gas red `#ef4444`, condensate orange `#f97316`, oil & gas yellow `#eab308` and the
facility palette in `src/config/colors.ts`. The brand amber was chosen so it never competes with them.

## Typography

**Inter** (Google Fonts), weights 400–800.
* Wordmark: Inter 800, letter-spacing −0.02em, always "Crude Atlas" in title case, never all caps.
* Tagline: Inter 500, secondary colour.
* UI: 14 px body, 12 px small, 11 px uppercase "kicker" labels with +0.08em tracking.

Numbers use tabular figures (`font-variant-numeric: tabular-nums`).

## Voice

Short, factual, neutral. Units are explicit (kboe/d, MSm³, GSm³, TWh). The product explains
where data comes from and how old it is (see Settings → Data sources) rather than hiding caveats.

## Regenerating the assets

The PNGs are rendered from the SVG mark in the browser (canvas) and the OG image is drawn with
Inter loaded from Google Fonts. To regenerate after changing the mark: open a page with the
`markSvg` template from `src/components/Logo.tsx`, render it to canvases at 192/512/1024/180 px
(and at 80 % scale for the maskable icon), and save the PNGs into `public/icons/`.
