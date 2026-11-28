# Oil & Gas Map

Interactive map of oil & gas fields, infrastructure, companies and production – inspired by
[Electricity Maps](https://app.electricitymaps.com). Covers the **Norwegian Continental Shelf**
(Sodir), the **UK Continental Shelf** (NSTA), the **Middle East**, and GEM-tracked countries
worldwide. Select several regions together to compare their fields and infrastructure on one map.

## Features
* Dark/light vector map (MapLibre GL) with toggleable layers: fields, **production bubbles**
  (area ∝ output), discoveries, platforms & plants (icons by type, gold ring = processing),
  subsea templates, pipelines (by medium & diameter), wellbores, production licences, quadrant grid.
* Click anything → fact box: status, operator, licensees, reserves, description, photos
  (Wikimedia Commons) and monthly/yearly **production charts** (kboe/d or MSm³).
* **Companies** tab: who produces? Treemap + ranking by equity production, operated production or
  net reserves, concentration (top-3 share, HHI). Click a company → its portfolio is highlighted on
  the map and bubbles shrink to its net share.
* **Countries** tab: compare annual oil and gas production with consumption; rank the largest
  producers or consumers worldwide.
* Map filters for minimum field production and minimum field-polygon area, useful when viewing
  several regions or global coverage.
* Region overview: production, oil/gas split, history, largest fields.
* Search, shareable URLs (`?region=uk&id=uk-field-buzzard`, `?company=aker-bp-asa`, `#map=zoom/lat/lng`),
  mobile bottom-sheet layout.

## Regions
| Region | Source | Production | Infrastructure |
|---|---|---|---|
| Norway (`no`) | Sodir FactPages/FactMaps, NLOD 2.0 | monthly per field since 1971, reserves | fields, discoveries, facilities, pipelines, wellbores, licences |
| United Kingdom (`uk`) | NSTA Open Data + PPRS, OGL v3 | monthly per field since 1975 | fields (with equity), platforms/FPSOs/terminals, subsea, pipelines, wellbores, licences |
| Middle East (`me`) | Global Energy Monitor GOGET/GOIT/GGIT + OOGPs platforms, CC BY 4.0 | one annual estimate per field (GEM) | field outlines, oil & gas pipelines, satellite-detected platforms |
| Global coverage (`world`) | Global Energy Monitor GOGET/GOIT/GGIT + OOGPs, CC BY 4.0 | annual field estimates | fields, oil & gas pipelines, satellite-detected platforms; excludes NO, UK and Middle East to avoid duplicates |
| Country comparison | Energy Institute / U.S. EIA via Our World in Data, CC BY 4.0 | annual oil & gas production and consumption, TWh | all countries with available data |

## Run
```bash
npm install
npm run dev
```

## Refresh the data snapshots
```bash
npm run fetch:no    # Norway  – scripts/fetch-sodir.mjs  (~2 min)
npm run fetch:uk    # UK      – scripts/fetch-nsta.mjs   (~3 min, 136k PPRS rows)
npm run fetch:me    # Middle East – scripts/fetch-gem.mjs me (downloads ~170 MB once into .cache/)
npm run fetch:world # Country energy totals + GEM data for the rest of the world
npm run fetch:countries # Refresh only country production/consumption data
npm run fetch:all
```
(Behind an HTTPS proxy, Node ≥ 22.21 needs `NODE_USE_ENV_PROXY=1`. `fetch:me` needs Node ≥ 22.13 for
the built-in `node:sqlite`.)
Snapshots are written to `public/data/<region>/` and committed, so the app is fully static and can be
hosted anywhere (e.g. GitHub Pages: `BASE=/oil-gas-map/ npm run build`).

## Structure
```
scripts/lib.mjs           shared helpers: ArcGIS paging, GeoJSON, production/companies aggregation
scripts/fetch-sodir.mjs   Sodir (NO) → normalised GeoJSON/JSON (fields, facilities, pipelines, companies …)
scripts/fetch-nsta.mjs    NSTA (UK) → same files
scripts/fetch-gem.mjs     Global Energy Monitor + OOGPs → Middle East and wider-world snapshots
scripts/fetch-countries.mjs OWID/Energy Institute/EIA → annual country production & consumption
public/data/<region>/     static data snapshot per region
src/config/regions.ts     region registry (add DK, NL, US-GoM … here)
src/map/                  MapLibre view, layer styles, facility icons
src/components/           sidebar panels, charts, companies, gallery, layer control
docs/DATA_SOURCES.md      open data providers (national regulators, OGIM, GEM …) and roadmap
```

## Data & licences
* Norway: © Norwegian Offshore Directorate (Sodir), [NLOD 2.0](https://data.norge.no/nlod/en/2.0).
* United Kingdom: contains information provided by the North Sea Transition Authority,
  [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
* Middle East: © [Global Energy Monitor](https://globalenergymonitor.org/) (GOGET, GOIT, GGIT) and the
  [OOGPs](https://doi.org/10.5281/zenodo.18350974) platform dataset, CC BY 4.0.
* Photos: Wikimedia Commons – licence & author shown per image.
* Basemap: © OpenStreetMap contributors, © CARTO.

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) for the global data plan.
