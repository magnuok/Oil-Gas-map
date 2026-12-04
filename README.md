# Crude Atlas

**The world's oil & gas, on one map.** Crude Atlas is an interactive atlas of oil & gas fields,
infrastructure, companies, production and trade. It covers the **Norwegian Continental Shelf**
(Sodir), the **UK Continental Shelf** (NSTA), **Brazil** (ANP) and – via Global Energy Monitor – the rest of the world
split into regions (Rest of Europe, Middle East, Russia & Caspian, Africa, Canada, United States,
Mexico, South & Central America, Asia, Australia & Oceania). The map always shows the whole world and gets
more detailed as you zoom in – there is no region to pick, like Google Maps or Flightradar.

## Navigation
* **Search box at the top of the map** – fields, platforms, plants, pipelines, licences, flare sites, **companies**,
  **countries** and data regions of the whole world in one list (↑/↓ + Enter work). It reads a slim global search
  index (`tiles/lookup/search.json` + `search-more.json`, ~0.4 + 0.9 MB gzipped, fetched when the box gets focus).
* **Chips under the search box**: Oil / Gas / Producing filters and the most used layers (fields – outlines and
  production bubbles together –, platforms, pipelines, gas flaring, wells) one tap away; everything else is under **Layers** (top right).
* **Rail on the left** (desktop) or **tabs in the bottom sheet** (phones): *Explore*, *Companies*, *World energy*,
  *History*, *Near me*, and *Settings*. The panel opens only when there is something to show – a tab, a click on
  the map, a search result – and closes with ✕ or by pressing the same rail button again; the map comes first.
* **Explore = what is in view**: production, producing fields and countries, the largest fields and operators
  and the data regions behind the current map view, recomputed whenever the map comes to rest (from the
  production bubbles in the loaded tiles). Open a data region for its full statistics (history, reserves).

## Features
* Vector map (MapLibre GL) in a **Paper** (default) or **Ink** theme, with toggleable layers: fields, **production bubbles**
  (area ∝ output), discoveries, platforms & plants (icons by type, gold ring = processing), **refineries, LNG & terminals** (own toggle, off by default;
  smaller and fainter when zoomed out, sized by capacity – OGIM capacity converted to kboe/d),
  subsea templates, pipelines (by medium & diameter), wellbores, production licences, quadrant grid.
* **Supplementary data sources** merged into every region they cover and switchable under
  *Layers → Data sources*: OGIM refineries, LNG terminals, gas plants, petroleum terminals, compressor
  stations and named offshore platforms (replacing unnamed satellite detections), and a **gas flaring**
  layer (VIIRS, annual flared volume per site 2012–2025).
* Click anything → fact box: status, operator, licensees, reserves, description, photos
  (Wikimedia Commons) and monthly/yearly **production charts** (kboe/d or MSm³).
* **Companies** tab: who produces? Treemap + ranking by equity production, operated production or
  net reserves, concentration (top-3 share, HHI). Click a company → its portfolio is highlighted on
  the map and bubbles shrink to its net share.
* **World energy** tab – a mode of its own, like History: opening it puts a country choropleth coloured by net balance
  (production − consumption), production or consumption for oil, gas or both, and **animated trade
  flows** (crude, oil products, pipeline gas, LNG) drawn as arcs from exporter to importer with
  width ∝ volume on the map, and leaving it brings back the infrastructure map (*Keep fields & platforms on the
  map too* shows both). Click a country for its production/consumption and trading
  partners; rank the largest producers, consumers, net exporters and net importers.
* **Near me**: the ⦿ map button (or the *Near me* tab) uses the device's location (browser Geolocation API:
  GPS, Wi-Fi or cell) to show a live blue dot and list the fields, platforms, pipelines and discoveries within
  10–250 km, nearest first, with distance and compass direction ("You are above" for fields you are inside).
  The position never leaves the device – no account or
  server needed. The search radius is drawn as a transparent circle on the map. Requires HTTPS (GitHub Pages is) or localhost.
  * **Compass**: on phones the list gets arrows that point the way to each feature from where the phone is
    facing, and the blue dot gets a view cone (iPhone asks for Motion & Orientation access).
  * **Proximity alerts**: *Alert me within* 5/10/25 km toasts (with vibration) when you come close to a field or
    platform you have not passed yet. Works while the app is open; a system notification is shown when the tab is in
    the background and the browser allows it (no push server, so nothing arrives once the app is closed).
  * **Open in Google Maps / Apple Maps** from any feature's fact box – driving directions for onshore plants
    and landfalls, a pin (satellite view in Apple Maps) for everything offshore.
* **Live tankers (AIS)**: shuttle tankers, crude & large tankers, LNG carriers (and, switchable, LPG carriers and
  product/chemical tankers) as ship symbols that point along their course and keep moving between reports
  (dead reckoning for up to an hour). Every other kind of ship is filtered out. Click a ship for destination, ETA,
  draught (laden / in ballast) and its **recent calls**: stops within a few km of an FPSO/FSO/FSU, offshore loading
  buoy, oil or LNG terminal or refinery on the map, marked *loaded* or *discharged* from the draught before and
  after – i.e. where it picks up and where it delivers. Optional 48 h tracks. Data: `scripts/fetch-ais.mjs`
  (aisstream.io worldwide and/or BarentsWatch for Norwegian waters), published hourly (every 4 hours if the repository is private) by `.github/workflows/ais.yml`.
* **Satellite view**: the globe button on the map (or *Background* in the Layers panel) swaps the map for
  satellite imagery (Esri World Imagery) with place names on top – Google Earth style.
* Map filters for minimum field production, minimum field-polygon area and minimum trade flow,
  useful when viewing several regions or the whole world.
* **History** tab: a timeline from the first drilled wells (1846) to today. Drag the year slider or
  press play; country bubbles grow and shrink with annual oil/gas production, a curated storyline of
  ~50 events (Drake Well, Baku, Spindletop, Masjed Soleyman, Ghawar, OPEC, Ekofisk, 1973, shale …)
  appears as markers and story cards with "follow the story" fly-overs, and dated fields, platforms
  and pipelines only appear once they existed. Per-year world totals and largest producers.
* Companies: ranked for the whole world or for the data regions in view.
* Shareable URLs (`?id=uk-field-buzzard`, `?company=aker-bp-asa`, `?country=RUS`, `?year=1973`,
  `#map=zoom/lat/lng`). Old `?region=uk,eu` links still work: the map starts framed on those regions.
* **Phone layout (iPhone first)**: search bar and chips at the top, a draggable bottom sheet with three snap
  points (tabs only, half, full – drag the handle, tap it to cycle, or pull the list down from the top), safe-area
  aware for the notch and home indicator, 16px inputs so iOS does not zoom, larger touch targets,
  pinch-zoom without accidental rotation/tilt, a full-width Layers panel, a one-row History
  timeline above the sheet, and *Add to Home Screen* support (manifest + icons, standalone mode).

## Regions
| Region | Source | Production | Infrastructure |
|---|---|---|---|
| Norway (`no`) | Sodir FactPages/FactMaps, NLOD 2.0 | monthly per field since 1971, reserves | fields, discoveries, facilities, pipelines, wellbores, licences |
| United Kingdom (`uk`) | NSTA Open Data + PPRS, OGL v3 | monthly per field since 1975 | fields (with equity), platforms/FPSOs/terminals, subsea, pipelines, wellbores, licences |
| Denmark (`dk`) | Danish Energy Agency (Energistyrelsen): production workbook, field delineations, installations, licences (shapefiles, ED50/UTM 31N) | annual per field since 1972 (monthly figures are PDF only) | fields, 66 installations, licences; ownership from GEM; pipelines from GEM |
| USA – Gulf of America federal offshore (`gom`) | BOEM / BSEE data centers (OGOR-A production per completion, field register, block/platform/pipeline GIS, platform structures, lease owners), public domain | monthly per field since 1947 | fields (lease blocks merged into one outline), platforms with type (TLP, spar, semi, FPSO …) and names, pipelines, equity from current lease owners |
| Brazil (`br`) | ANP dados abertos (production per well, field register, outlines, concessionaires) | monthly per field since 1941 | fields with licensee shares, production units (FPSOs, approximate position), GEM pipelines |
| GEM regions: Rest of Europe (`eu`), Middle East (`me`), Russia & Caspian (`cis`), Africa (`af`), Canada (`ca`), United States (`us`), Mexico (`mx`), South & Central America (`sa`), Asia (`asia`), Australia & Oceania (`au`) | Global Energy Monitor GOGET/GOIT/GGIT + OOGPs platforms, CC BY 4.0 | one annual estimate per field (GEM) | field outlines, oil & gas pipelines, satellite-detected platforms. Country lists live in `scripts/gem-regions.mjs` |
| Country comparison / choropleth | Energy Institute / U.S. EIA via Our World in Data, CC BY 4.0 | annual oil & gas production and consumption, TWh | Natural Earth 1:110m outlines (public domain) |
| Supplementary layers (all regions) | OGIM v3.1 (EDF / MethaneSAT), CC BY 4.0 – incl. VIIRS Nightfire flare volumes | annual flared gas per site | refineries, LNG, gas plants, terminals, compressor stations, named offshore platforms, flare sites |
| Trade flows | Energy Institute Statistical Review of World Energy (reproduced with attribution) | oil inter-area movements (crude, products; Mt/yr), gas trade by pipeline and LNG (bcm/yr) | – |
| Live tankers | [aisstream.io](https://aisstream.io) (terrestrial AIS worldwide, free API key) and/or [BarentsWatch](https://www.barentswatch.no/) live AIS (Norwegian Coastal Administration, Norwegian waters incl. the shelf) | positions every hour (4 h if the repository is private), 48 h tracks, calls at loading sites | tankers only (AIS types 80–89 + gas carriers), categorised by name, size and calls |
| History timeline | Our World in Data (Etemad & Luciani 1900–1979 via The Shift Project, Energy Institute, U.S. EIA), CC BY 4.0; U.S. EIA 1859–1899 (public domain) | annual oil & gas production per country 1859–today incl. USSR/Czechoslovakia/Yugoslavia, TWh | storyline events curated in `src/config/historyEvents.ts` |

## Run
```bash
npm install
npm run dev        # builds the vector tiles first if public/data/tiles is missing (~30 s)
```

## How the app loads data (built for phones)
The snapshots in `public/data/<region>/` are the source of truth, but the app does not download them.
`scripts/build-tiles.mjs` turns them, plus the layer sources in `public/data/extra/`, into:

| File | What | When the app fetches it |
|---|---|---|
| `tiles/atlas.pmtiles` | vector tiles of every layer of every region (fields, bubbles, discoveries, facilities, pipelines, licences, grid, flares), zoom 0–10 | only the tiles in view, via HTTP range requests (PMTiles) – typically 100–400 kB per view, whatever the number of regions |
| `tiles/wells.pmtiles` | wellbores | only while the Wellbores layer is on |
| `tiles/lookup/search.json`, `search-more.json` | global search index: id, name, kind, region, bbox of every named feature + every company | when the search box gets focus (fields, discoveries, licences, companies first; platforms, pipelines, flares after) |
| `tiles/lookup/<region>.json` (+ `.wells.json`) | properties + bounding box of every feature, no geometry | on demand, per region: when one of its features is opened (click, search, shared link) |
| `tiles/index.json` | data version (part of every URL above), sizes | at start-up (1 kB) |
| `<region>/fields/<id>.json`, `summary.json`, `companies.json` | production series, region statistics, equity | when a field is opened / at start-up (all regions, ~90 kB) / Companies tab |

Switching layer sources on/off is a map filter, not a download. **Level of detail is ranked per tile**:
for fields, platforms & plants, pipelines and flare sites, every tile of zoom *z* holds only the most important
features in it (48–64 per tile: production and size for fields; production facilities with processing
(platforms, FPSOs, onshore plants) first, then refineries, LNG plants, terminals and gas plants by capacity,
then other platforms, subsea templates and compressor stations; diameter, name and length for pipelines;
flared volume for flare sites). A feature joins the map at the first zoom where it ranks in its tile, so busy
areas (Gulf of Mexico, Permian, North Sea) stay readable while sparse ones show their small fields early;
by zoom 7–8 everything is in. **Production bubbles** sit on the field's main processing installation (platform,
FPSO, onshore plant – from the facilities' *belongs to field* link) where there is one, else on the field:
production is reported per field, not per installation, so a field with several platforms keeps one bubble.
Below zoom 7 neighbouring producing fields **merge into one bubble** with their summed production
("Johan Sverdrup + 6 · 827 kboe/d"), biggest field first, so hubs and basins stand out; click one to zoom in
until its fields come apart. With an Oil/Gas, production, area or country filter, or a company in focus,
every field is shown on its own. Single bubbles keep fixed production thresholds (they also feed *Explore*),
wells start at zoom 7, shut-down features at 8. This keeps low-zoom tiles small (largest ~135 kB).
Zoomed out, an **infrastructure density** heatmap (active platforms & plants per 0.25° cell, log-scaled) shows
where the hidden detail is; it fades out by zoom 7 and can be switched off under *Layers*. Measured with an iPhone profile: whole world at start
≈ 350 kB of data, Norway ≈ 420 kB (before: 7.4 MB compressed / 44 MB parsed for the whole world).

A service worker (`public/sw.js`, production builds only) keeps tile ranges and data files the phone has
already fetched, capped at 1 500 tile ranges + 400 files, oldest first; nothing is downloaded ahead of time.
A new data build has a new version, so cached tiles are never mixed with newer data and old ones are dropped.

**Published data lives in Cloudflare R2** (see [docs/DEPLOY.md](docs/DEPLOY.md)): a monthly GitHub Action
rebuilds every source, the tiles and uploads a new version folder; an app built with `VITE_DATA_URL` reads
`current.json` from the bucket and ships without data (~2 MB). Without `VITE_DATA_URL` the app uses `public/data`.

The tiles are build output (`.gitignore`): the deploy workflow runs `npm run data:tiles`, and `build.mjs`
rebuilds them after every successful source refresh (`--no-tiles` to skip). The writer is pure JavaScript
(`geojson-vt` + `vt-pbf` + `scripts/pmtiles-writer.mjs`), so it runs on Windows, macOS, Linux and CI alike.
The data snapshots in `public/data/` are committed, so the app works straight after cloning and the
GitHub Pages deployment (`.github/workflows/deploy.yml`, on every push to `main`) ships exactly the data that
is in the repository. Nothing refreshes automatically: rebuild a source locally when you want newer figures,
then commit and push to publish it.

## Refresh the data
Open **Settings** (the ⚙ button at the bottom of the rail, ☰ in the search box on phones) → **Data sources** in the running app (`npm run dev` or `npm run preview`). It lists every source with
the date it was fetched, its production cut-off and size, flags sources that are older than their usual
update interval, and has a **Refresh** button per source, per group and for everything. The build log
streams into the panel and the map reloads the affected layers when a snapshot is done – no restart needed.

Under the hood the tab calls `scripts/build.mjs` through a small Vite plugin (`scripts/data-admin-plugin.mjs`,
dev/preview servers only – a static build has no such endpoint and the tab then only shows the status).
The same thing from the command line:
```bash
npm run data:build no            # one source: no uk br me eu cis af ca us mx sa asia au ogim flaring countries trade history
npm run data:build national      # groups: national (no uk br), gem (all GEM regions), layers (ogim flaring), world, all
npm run data:build uk -- --force # accept a snapshot that fails the sanity checks (see below)
npm run data:index               # rebuild public/data/manifest.json from the snapshots on disk
npm run data:remove ogim         # delete a source's published files + manifest entry (after enabled: false)
npm run data:tiles               # rebuild the vector tiles + lookups from what is in public/data
npm run data:publish             # upload a new data version to Cloudflare R2 (R2_* variables, docs/DEPLOY.md)
npm run data:pull                # download the live snapshots from R2 into public/data
npm run fetch:no                 # the old fetch:* names still work and route through build.mjs
```
How a refresh works (`scripts/build.mjs`):
1. the source's fetch script runs in-process and writes into the staging directory `.build/` (`DATA_OUT`);
2. the result is compared with the published snapshot – a build whose counts fell by more than 30 % or whose
   production cut-off went backwards is rejected (upstream schema change or truncated download);
3. the finished snapshot is moved into `public/data/` with a few renames, so the app never sees a half-written
   snapshot and a failed or cancelled build changes nothing;
4. `public/data/manifest.json` records what was fetched when, counts, size and the last error per source.

### Adding or removing a data source
Everything is driven by the registry in `scripts/sources.mjs`; the app reads which sources exist from
`manifest.json`, so it needs no change for a new layer source.
* **Supplementary layer** (adds features to existing map layers in every region it covers – plants,
  platforms, flares …): write `scripts/fetch-<name>.mjs` with `build()` that writes
  `extra/<id>/<region>.geojson` + `extra/<id>/index.json` (see `fetch-ogim.mjs`), add an entry with
  `kind: 'layer'`, `target` (map source, e.g. `facilities`) and licence/attribution, then
  `npm run data:build <id>`. A feature may list `supersedes: [ids]` to hide a less detailed one.
* **National region** (replaces GEM for a country): add an entry with `kind: 'region'`, `group: 'national'`
  and `countries`; the GEM regions and the layer sources then leave those countries to it (rebuild the
  affected GEM region with `--force`, its counts drop on purpose), and add the region to `src/config/regions.ts`.
  `fetch-gem.mjs` exports `gemPipelines()` / `gemPlatforms()` for national sources without their own
  pipeline or platform data.
* **Remove**: set `enabled: false` on the entry (it disappears from builds, the Data tab and the map; a
  national region's countries go back to GEM) and run `npm run data:remove <id>`. Users can also switch
  layer sources off on the map.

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
scripts/sources.mjs       registry of all data sources – add/remove/enable here (kinds: region, layer, global)
scripts/build-tiles.mjs   snapshots + layer sources → tiles/atlas.pmtiles, wells.pmtiles, lookup/<region>.json, lookup/search*.json
scripts/pmtiles-writer.mjs minimal PMTiles v3 writer (gzip tiles, leaf directories)
scripts/r2.mjs            publish / pull / prune data versions in Cloudflare R2 (S3 API)
.github/workflows/data-refresh.yml  monthly: fetch all sources → tiles → new version in R2
docs/DEPLOY.md            R2 bucket, CORS, API token, GitHub secrets, Cloudflare Pages
public/sw.js              service worker: caches tile ranges + data files within a fixed budget
scripts/remote-sqlite.mjs read tables of a remote SQLite/GeoPackage with HTTP range requests (OGIM, 3.8 GB)
scripts/fetch-ogim.mjs    OGIM → supplementary layers extra/ogim (plants, terminals, platforms) and extra/flaring
scripts/fetch-anp.mjs     ANP (Brazil) → region snapshot br
scripts/fetch-ens.mjs     Danish Energy Agency → region snapshot dk
scripts/shapefile.mjs     minimal shapefile reader + UTM → WGS84 and ED50 → WGS84 conversion
scripts/fetch-boem.mjs    BOEM/BSEE (US Gulf of America federal offshore) → region snapshot gom
scripts/filegdb.mjs       minimal Esri File Geodatabase reader (BOEM blocks, platforms, pipelines)
scripts/data-admin-plugin.mjs  Vite dev/preview plugin: /__data/status|refresh|cancel|events for Settings → Data sources
scripts/lib.mjs           shared helpers: ArcGIS paging, GeoJSON, production/companies aggregation, DATA_OUT
scripts/xlsx.mjs          dependency-free .xlsx reader (zip + sheet XML) for the Energy Institute workbook
scripts/fetch-sodir.mjs   Sodir (NO) → normalised GeoJSON/JSON (fields, facilities, pipelines, companies …)
scripts/fetch-nsta.mjs    NSTA (UK) → same files
scripts/fetch-gem.mjs     Global Energy Monitor + OOGPs → one snapshot per GEM region
scripts/gem-regions.mjs   country lists of the GEM regions (ids match src/config/regions.ts)
scripts/fetch-countries.mjs OWID/Energy Institute/EIA → annual country production & consumption
scripts/fetch-trade.mjs   Natural Earth outlines + Energy Institute trade matrices → countries.geojson, trade.json
scripts/fetch-ais.mjs     AIS (aisstream.io / BarentsWatch) → ais/vessels.json + tracks.json: tankers only, calls at loading sites
.github/workflows/ais.yml hourly (4-hourly if private): read BarentsWatch / listen to aisstream for 4 min, merge with the previous run, upload to R2 live/ais/
src/lib/ais.ts, src/map/vessels.ts, src/components/VesselDetail.tsx   tanker layer: loading, dead reckoning, icons, fact box
scripts/fetch-history.mjs OWID (Etemad & Luciani, EI, EIA) + EIA 1859–1899 → history.json (annual production per country)
public/data/extra/<id>/   supplementary layer per source: <region>.geojson + index.json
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
* Brazil: [ANP dados abertos](https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos) (Agência Nacional do
  Petróleo, Gás Natural e Biocombustíveis), open data with attribution.
* Plants, terminals, platforms and gas flaring: [OGIM v3.1](https://zenodo.org/records/24505991), Environmental
  Defense Fund / MethaneSAT, CC BY 4.0 (flare volumes: VIIRS Nightfire, Colorado School of Mines EOG).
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
* Basemap: © [OpenStreetMap](https://openstreetmap.org/copyright) contributors, © CARTO (development, non-commercial);
  before a commercial launch the self-hosted [Protomaps](https://protomaps.com) map on R2 (see docs/DEPLOY.md step 4).

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) for the global data plan.
