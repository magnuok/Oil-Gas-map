# Oil & Gas Map

Interactive map of oil & gas fields, infrastructure, companies and production – inspired by
[Electricity Maps](https://app.electricitymaps.com). Covers the **Norwegian Continental Shelf**
(Sodir), the **UK Continental Shelf** (NSTA) and – via Global Energy Monitor – the rest of the world
split into regions (Rest of Europe, Middle East, Russia & Caspian, Africa, Canada, United States,
Mexico, South & Central America, Asia, Australia & Oceania). Regions are grouped by continent in the
picker; select one, a whole continent, or any mix to compare them on one map.

## Features
* Dark/light vector map (MapLibre GL) with toggleable layers: fields, **production bubbles**
  (area ∝ output), discoveries, platforms & plants (icons by type, gold ring = processing),
  subsea templates, pipelines (by medium & diameter), wellbores, production licences, quadrant grid.
* Click anything → fact box: status, operator, licensees, reserves, description, photos
  (Wikimedia Commons) and monthly/yearly **production charts** (kboe/d or MSm³).
* **Companies** tab: who produces? Treemap + ranking by equity production, operated production or
  net reserves, concentration (top-3 share, HHI). Click a company → its portfolio is highlighted on
  the map and bubbles shrink to its net share.
* **Countries** tab and **World energy** map layers: a country choropleth coloured by net balance
  (production − consumption), production or consumption for oil, gas or both, and **animated trade
  flows** (crude, oil products, pipeline gas, LNG) drawn as arcs from exporter to importer with
  width ∝ volume. A **Map shows** switch at the top of the Layers panel (and in the Countries tab)
  chooses between *Infrastructure*, *World energy* or *Both*, so the global layers never have to
  compete with fields and platforms. Click a country for its production/consumption and trading
  partners; rank the largest producers, consumers, net exporters and net importers.
* Map filters for minimum field production, minimum field-polygon area and minimum trade flow,
  useful when viewing several regions or the whole world.
* **History** tab: a timeline from the first drilled wells (1846) to today. Drag the year slider or
  press play; country bubbles grow and shrink with annual oil/gas production, a curated storyline of
  ~50 events (Drake Well, Baku, Spindletop, Masjed Soleyman, Ghawar, OPEC, Ekofisk, 1973, shale …)
  appears as markers and story cards with "follow the story" fly-overs, and dated fields, platforms
  and pipelines only appear once they existed. Per-year world totals and largest producers.
* Region overview: production, oil/gas split, history, largest fields.
* Search, shareable URLs (`?region=uk,eu&id=uk-field-buzzard`, `?company=aker-bp-asa`,
  `?country=RUS`, `?year=1973`, `#map=zoom/lat/lng`).
* **Phone layout (iPhone first)**: a draggable bottom sheet with three snap points (search bar only,
  half, full – drag the handle, tap it to cycle, or pull the list down from the top), safe-area
  aware for the notch and home indicator, 16px inputs so iOS does not zoom, larger touch targets,
  pinch-zoom without accidental rotation/tilt, a full-width Layers panel, a one-row History
  timeline above the sheet, and *Add to Home Screen* support (manifest + icons, standalone mode).

## Regions
| Region | Source | Production | Infrastructure |
|---|---|---|---|
| Norway (`no`) | Sodir FactPages/FactMaps, NLOD 2.0 | monthly per field since 1971, reserves | fields, discoveries, facilities, pipelines, wellbores, licences |
| United Kingdom (`uk`) | NSTA Open Data + PPRS, OGL v3 | monthly per field since 1975 | fields (with equity), platforms/FPSOs/terminals, subsea, pipelines, wellbores, licences |
| GEM regions: Rest of Europe (`eu`), Middle East (`me`), Russia & Caspian (`cis`), Africa (`af`), Canada (`ca`), United States (`us`), Mexico (`mx`), South & Central America (`sa`), Asia (`asia`), Australia & Oceania (`au`) | Global Energy Monitor GOGET/GOIT/GGIT + OOGPs platforms, CC BY 4.0 | one annual estimate per field (GEM) | field outlines, oil & gas pipelines, satellite-detected platforms. Country lists live in `scripts/fetch-gem.mjs` |
| Country comparison / choropleth | Energy Institute / U.S. EIA via Our World in Data, CC BY 4.0 | annual oil & gas production and consumption, TWh | Natural Earth 1:110m outlines (public domain) |
| Trade flows | Energy Institute Statistical Review of World Energy (reproduced with attribution) | oil inter-area movements (crude, products; Mt/yr), gas trade by pipeline and LNG (bcm/yr) | – |
| History timeline | Our World in Data (Etemad & Luciani 1900–1979 via The Shift Project, Energy Institute, U.S. EIA), CC BY 4.0; U.S. EIA 1859–1899 (public domain) | annual oil & gas production per country 1859–today incl. USSR/Czechoslovakia/Yugoslavia, TWh | storyline events curated in `src/config/historyEvents.ts` |

## Run
```bash
npm install
npm run dev
```

## Refresh the data snapshots
```bash
npm run fetch:no        # Norway  – scripts/fetch-sodir.mjs  (~2 min)
npm run fetch:uk        # UK      – scripts/fetch-nsta.mjs   (~3 min, 136k PPRS rows)
npm run fetch:gem       # all GEM regions – scripts/fetch-gem.mjs all (downloads ~170 MB once into .cache/)
node scripts/fetch-gem.mjs me   # …or a single GEM region (me, eu, cis, af, ca, us, mx, sa, asia, au)
npm run fetch:countries # country production/consumption (OWID)
npm run fetch:trade     # country outlines + oil/gas trade flows (Natural Earth, Energy Institute workbook)
npm run fetch:history   # annual country production 1859–today for the History timeline (OWID, EIA)
npm run fetch:world     # = fetch:countries + fetch:trade + fetch:history
npm run fetch:all
```
(Behind an HTTPS proxy, Node ≥ 22.21 needs `NODE_USE_ENV_PROXY=1`. `fetch:gem` needs Node ≥ 22.13 for
the built-in `node:sqlite`.)
Snapshots are written to `public/data/<region>/` and committed, so the app is fully static and can be
hosted anywhere (e.g. GitHub Pages: `BASE=/oil-gas-map/ npm run build`).

## Structure
```
scripts/lib.mjs           shared helpers: ArcGIS paging, GeoJSON, production/companies aggregation
scripts/xlsx.mjs          dependency-free .xlsx reader (zip + sheet XML) for the Energy Institute workbook
scripts/fetch-sodir.mjs   Sodir (NO) → normalised GeoJSON/JSON (fields, facilities, pipelines, companies …)
scripts/fetch-nsta.mjs    NSTA (UK) → same files
scripts/fetch-gem.mjs     Global Energy Monitor + OOGPs → one snapshot per GEM region (country lists inside)
scripts/fetch-countries.mjs OWID/Energy Institute/EIA → annual country production & consumption
scripts/fetch-trade.mjs   Natural Earth outlines + Energy Institute trade matrices → countries.geojson, trade.json
scripts/fetch-history.mjs OWID (Etemad & Luciani, EI, EIA) + EIA 1859–1899 → history.json (annual production per country)
public/data/<region>/     static data snapshot per region; public/data/{countries.json,countries.geojson,trade.json,history.json} are global
src/config/regions.ts     region registry with continent groups (add DK, NL, US-GoM … here)
src/config/historyEvents.ts  curated storyline for the History timeline (year, place, text, Wikipedia link, field id)
src/map/                  MapLibre view, layer styles, facility icons, world layers (choropleth + animated flows), history bubbles/markers
src/components/           sidebar panels, charts, companies, countries, history + timeline bar, gallery, layer control
docs/DATA_SOURCES.md      open data providers (national regulators, OGIM, GEM …) and roadmap
```

## Data & licences
* Norway: © Norwegian Offshore Directorate (Sodir), [NLOD 2.0](https://data.norge.no/nlod/en/2.0).
* United Kingdom: contains information provided by the North Sea Transition Authority,
  [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
* GEM regions: © [Global Energy Monitor](https://globalenergymonitor.org/) (GOGET, GOIT, GGIT) and the
  [OOGPs](https://doi.org/10.5281/zenodo.18350974) platform dataset, CC BY 4.0.
* Country production & consumption: [Our World in Data](https://ourworldindata.org/fossil-fuels) (CC BY 4.0),
  based on the Energy Institute Statistical Review and U.S. EIA.
* History timeline: Our World in Data (CC BY 4.0) – Energy Institute, Etemad & Luciani *World Energy
  Production 1800–1985* (machine-readable version by The Shift Project), U.S. EIA; U.S. 1859–1899 from
  the [U.S. EIA](https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=MCRFPUS1&f=A) (public domain).
* Trade flows: [Energy Institute Statistical Review of World Energy](https://www.energyinst.org/statistical-review),
  © Energy Institute, reproduced with attribution. Country outlines: [Natural Earth](https://www.naturalearthdata.com/), public domain.
* Photos: Wikimedia Commons – licence & author shown per image.
* Basemap: © OpenStreetMap contributors, © CARTO.

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) for the global data plan.
