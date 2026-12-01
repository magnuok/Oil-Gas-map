# Crude Atlas

**The world's oil & gas, on one map.** Crude Atlas is an interactive atlas of oil & gas fields,
infrastructure, companies, production and trade. It covers the **Norwegian Continental Shelf**
(Sodir), the **UK Continental Shelf** (NSTA) and – via Global Energy Monitor – the rest of the world
split into regions (Rest of Europe, Middle East, Russia & Caspian, Africa, Canada, United States,
Mexico, South & Central America, Asia, Australia & Oceania). Regions are grouped by continent in the
picker; select one, a whole continent, or any mix to compare them on one map.

## Features
* Vector map (MapLibre GL) in a **Paper** (default) or **Ink** theme, with toggleable layers: fields, **production bubbles**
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
* **Near me**: the ⦿ map button (or the *Near me* tab) uses the device's location (browser Geolocation API:
  GPS, Wi-Fi or cell) to show a live blue dot and list the fields, platforms, pipelines and discoveries within
  10–250 km, nearest first, with distance and compass direction ("You are above" for fields you are inside).
  The regions around you are loaded automatically. The position never leaves the device – no account or
  server needed. The search radius is drawn as a transparent circle on the map. Requires HTTPS (GitHub Pages is) or localhost.
  * **Compass**: on phones the list gets arrows that point the way to each feature from where the phone is
    facing, and the blue dot gets a view cone (iPhone asks for Motion & Orientation access).
  * **Proximity alerts**: *Alert me within* 5/10/25 km toasts (with vibration) when you come close to a field or
    platform you have not passed yet. Works while the app is open; a system notification is shown when the tab is in
    the background and the browser allows it (no push server, so nothing arrives once the app is closed).
  * **Open in Google Maps / Apple Maps** from any feature's fact box – driving directions for onshore plants
    and landfalls, a pin (satellite view in Apple Maps) for everything offshore.
* **Satellite view**: the globe button on the map (or *Background* in the Layers panel) swaps the map for
  satellite imagery (Esri World Imagery) with place names on top – Google Earth style.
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
| GEM regions: Rest of Europe (`eu`), Middle East (`me`), Russia & Caspian (`cis`), Africa (`af`), Canada (`ca`), United States (`us`), Mexico (`mx`), South & Central America (`sa`), Asia (`asia`), Australia & Oceania (`au`) | Global Energy Monitor GOGET/GOIT/GGIT + OOGPs platforms, CC BY 4.0 | one annual estimate per field (GEM) | field outlines, oil & gas pipelines, satellite-detected platforms. Country lists live in `scripts/gem-regions.mjs` |
| Country comparison / choropleth | Energy Institute / U.S. EIA via Our World in Data, CC BY 4.0 | annual oil & gas production and consumption, TWh | Natural Earth 1:110m outlines (public domain) |
| Trade flows | Energy Institute Statistical Review of World Energy (reproduced with attribution) | oil inter-area movements (crude, products; Mt/yr), gas trade by pipeline and LNG (bcm/yr) | – |
| History timeline | Our World in Data (Etemad & Luciani 1900–1979 via The Shift Project, Energy Institute, U.S. EIA), CC BY 4.0; U.S. EIA 1859–1899 (public domain) | annual oil & gas production per country 1859–today incl. USSR/Czechoslovakia/Yugoslavia, TWh | storyline events curated in `src/config/historyEvents.ts` |

## Run
```bash
npm install
npm run dev
```
The data snapshots in `public/data/` are committed, so the app works straight after cloning and the
GitHub Pages deployment (`.github/workflows/deploy.yml`, on every push to `main`) ships exactly the data that
is in the repository. Nothing refreshes automatically: rebuild a source locally when you want newer figures,
then commit and push to publish it.

## Refresh the data
Open **Settings** (the ⚙ button next to the search box) → **Data sources** in the running app (`npm run dev` or `npm run preview`). It lists every source with
the date it was fetched, its production cut-off and size, flags sources that are older than their usual
update interval, and has a **Refresh** button per source, per group and for everything. The build log
streams into the panel and the map reloads the affected layers when a snapshot is done – no restart needed.

Under the hood the tab calls `scripts/build.mjs` through a small Vite plugin (`scripts/data-admin-plugin.mjs`,
dev/preview servers only – a static build has no such endpoint and the tab then only shows the status).
The same thing from the command line:
```bash
npm run data:build no            # one source: no uk me eu cis af ca us mx sa asia au countries trade history
npm run data:build national      # groups: national (no uk), gem (all GEM regions), world (countries trade history), all
npm run data:build uk -- --force # accept a snapshot that fails the sanity checks (see below)
npm run data:index               # rebuild public/data/manifest.json from the snapshots on disk
npm run fetch:no                 # the old fetch:* names still work and route through build.mjs
```
How a refresh works (`scripts/build.mjs`):
1. the source's fetch script runs in-process and writes into the staging directory `.build/` (`DATA_OUT`);
2. the result is compared with the published snapshot – a build whose counts fell by more than 30 % or whose
   production cut-off went backwards is rejected (upstream schema change or truncated download);
3. the finished snapshot is moved into `public/data/` with a few renames, so the app never sees a half-written
   snapshot and a failed or cancelled build changes nothing;
4. `public/data/manifest.json` records what was fetched when, counts, size and the last error per source.

Sodir and NSTA publish monthly production about three weeks after month end, so refreshing them monthly is
plenty; the GEM feeds and the OWID / Energy Institute series change a few times a year.
(Behind an HTTPS proxy, Node ≥ 22.21 needs `NODE_USE_ENV_PROXY=1`. GEM needs Node ≥ 22.13 for the built-in
`node:sqlite`. GEM feeds (~170 MB) and the Energy Institute workbook are cached in `.cache/`.)

The built app is fully static. Pushing to `main` deploys it to GitHub Pages (`BASE=/<repo>/ npm run build`
in the workflow); Settings → Data sources on the published site shows the snapshot status but cannot refresh – that is
done locally and committed.

## Structure
```
scripts/build.mjs         refresh orchestrator: staging, sanity checks, atomic swap, manifest.json (CLI + Settings → Data sources)
scripts/sources.mjs       registry of refreshable sources (ids, groups, outputs, expected update interval)
scripts/data-admin-plugin.mjs  Vite dev/preview plugin: /__data/status|refresh|cancel|events for Settings → Data sources
scripts/lib.mjs           shared helpers: ArcGIS paging, GeoJSON, production/companies aggregation, DATA_OUT
scripts/xlsx.mjs          dependency-free .xlsx reader (zip + sheet XML) for the Energy Institute workbook
scripts/fetch-sodir.mjs   Sodir (NO) → normalised GeoJSON/JSON (fields, facilities, pipelines, companies …)
scripts/fetch-nsta.mjs    NSTA (UK) → same files
scripts/fetch-gem.mjs     Global Energy Monitor + OOGPs → one snapshot per GEM region
scripts/gem-regions.mjs   country lists of the GEM regions (ids match src/config/regions.ts)
scripts/fetch-countries.mjs OWID/Energy Institute/EIA → annual country production & consumption
scripts/fetch-trade.mjs   Natural Earth outlines + Energy Institute trade matrices → countries.geojson, trade.json
scripts/fetch-history.mjs OWID (Etemad & Luciani, EI, EIA) + EIA 1859–1899 → history.json (annual production per country)
public/data/<region>/     committed data snapshot per region; countries.json, countries.geojson,
                          trade.json, history.json are global; manifest.json describes all of them
src/config/regions.ts     region registry with continent groups (add DK, NL, US-GoM … here)
src/config/historyEvents.ts  curated storyline for the History timeline (year, place, text, Wikipedia link, field id)
src/map/                  MapLibre view, layer styles, facility icons, world layers (choropleth + animated flows), history bubbles/markers
src/components/           sidebar panels, charts, companies, countries, history + timeline bar, data tab, gallery, layer control
src/lib/dataAdmin.ts      client for the local refresh API (falls back to manifest.json when served statically)
docs/DATA_SOURCES.md      open data providers (national regulators, OGIM, GEM …) and roadmap
docs/BRAND.md             brand guide: mark, colours (Paper / Ink), typography, icon files in public/icons/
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
