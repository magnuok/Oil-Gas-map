# Oil & Gas Map

Interactive map of oil & gas fields, infrastructure, companies and production – inspired by
[Electricity Maps](https://app.electricitymaps.com). Starts with the **Norwegian Continental Shelf**
(open data from Sodir) and is structured to grow to the whole world.

## Features
* Dark/light vector map (MapLibre GL) with toggleable layers: fields, **production bubbles**
  (area ∝ output), discoveries, platforms & plants (icons by type, gold ring = processing),
  subsea templates, pipelines (by medium & diameter), wellbores, production licences, quadrant grid.
* Click anything → fact box: status, operator, licensees, reserves, description, photos
  (Wikimedia Commons) and monthly/yearly **production charts** (kboe/d or MSm³).
* **Companies** tab: who produces? Treemap + ranking by equity production, operated production or
  net reserves, concentration (top-3 share, HHI). Click a company → its portfolio is highlighted on
  the map and bubbles shrink to its net share.
* Region overview: shelf production, oil/gas split, history since 1971, largest fields.
* Search, shareable URLs (`?id=no-field-43625`, `?company=aker-bp-asa`, `#map=zoom/lat/lng`),
  mobile bottom-sheet layout.

## Run
```bash
npm install
npm run dev
```

## Refresh the data snapshot
```bash
npm run fetch:no
```
(Behind an HTTPS proxy, Node ≥ 22.21 needs `NODE_USE_ENV_PROXY=1`.)
The snapshot is written to `public/data/no/` and committed, so the app is fully static and can be
hosted anywhere (e.g. GitHub Pages: `BASE=/oil-gas-map/ npm run build`).

## Structure
```
scripts/fetch-sodir.mjs   Sodir → normalised GeoJSON/JSON (fields, facilities, pipelines, companies …)
public/data/<region>/     static data snapshot per region
src/config/regions.ts     region registry (add UK, DK, NL, US-GoM … here)
src/map/                  MapLibre view, layer styles, facility icons
src/components/           sidebar panels, charts, companies, gallery, layer control
docs/DATA_SOURCES.md      open data providers (national regulators, OGIM, GEM …) and roadmap
```

## Data & licences
* Norway: © Norwegian Offshore Directorate (Sodir), [NLOD 2.0](https://data.norge.no/nlod/en/2.0).
* Photos: Wikimedia Commons – licence & author shown per image.
* Basemap: © OpenStreetMap contributors, © CARTO.

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) for the global data plan.
