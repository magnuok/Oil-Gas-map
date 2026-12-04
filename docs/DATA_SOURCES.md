# Data sources

Goal: open (free, redistributable) data for oil & gas **infrastructure** (fields, platforms, pipelines,
wells, licences) and **production** (per field / per well, monthly), starting with Norway and growing to
the whole world. The app works on static snapshots ("cut-off" data), not real-time feeds.

Every region is produced by one script in `scripts/` that writes the same normalised files
(`fields.geojson`, `fields/<id>.json`, `facilities.geojson`, `pipelines.geojson`, `wellbores.geojson`,
`licences.geojson`, `discoveries.geojson`, `quadrants.geojson`, `fieldpoints.geojson`, `companies.json`,
`summary.json`) to `public/data/<region>/`. Shared helpers (ArcGIS paging, GeoJSON, production
aggregation, companies, and approximate field-polygon area in km²) live in `scripts/lib.mjs`. Units
follow Sodir: liquids in million Sm³, gas in billion Sm³, 1 000 Sm³ gas = 1 Sm³ o.e. Empty files are
fine for layers a source does not have.

Status legend: ✅ in use · 🟡 evaluated, planned · ⚪ candidate, not yet evaluated

---

## 1. In use

### ✅ Norway – Norwegian Offshore Directorate (Sodir, formerly NPD)
| | |
|---|---|
| Infrastructure | ArcGIS FeatureServer `https://factmaps.sodir.no/api/rest/services/DataService/Data/FeatureServer` (fields 7100, discoveries 7000, facilities 6000, pipelines 6100, wellbores 5000, licences 3000, quadrants 1002 + ~70 attribute tables) |
| Production | FactPages CSV `field_production_monthly` (oil, gas, NGL, condensate, o.e., produced water – **monthly per field**, from 1971) |
| Other | Reserves (7113), licensees (7108), operators (7110), field descriptions (7102), images (7106), expected investments (7107) |
| Licence | Norwegian Licence for Open Government Data (NLOD 2.0) – attribution "Sodir" |
| Script | `scripts/fetch-sodir.mjs` → `public/data/no/` |
| Update | Production monthly (~2-month lag). Re-run `npm run fetch:no` |

### ✅ United Kingdom – North Sea Transition Authority (NSTA)
| | |
|---|---|
| Infrastructure | ArcGIS Online feature services (org `NSTA_GIS`, base `https://services-eu1.arcgis.com/OZMfUznmLTnWccBc/arcgis/rest/services/`): `Offshore_hydrocarbon_fields_(WGS84)` (471 fields incl. current licensees + equity %), `UKCS offshore infrastructure surface points WGS84` (platforms, FPSOs, terminals, buoys), `UKCS_offshore_infrastructure_subsea_points_(WGS84)` (templates, manifolds, wellheads …), `UKCS_offshore_infrastructure_pipeline_linear_(WGS84)` (pipelines, umbilicals, risers), `UKCS_offshore_wellbore_top_holes_(WGS84)` (13 k wells), `UKCS offshore petroleum licences WGS84`, `UKCS_quadrants_(WGS84)` |
| Production | `UKCS_hydrocarbon_field_production_reports_PPRS_polygons_WGS84` layer 6 – PPRS **monthly per field** since 1975 (oil m³, associated/dry gas 10³ Sm³, condensate, injection, flaring, water). Some units are sub-fields ("BRAE-NORTH [Part of BRAE]") and are folded onto the field polygon |
| Not available | Reserves per field, discoveries (undeveloped), field descriptions/photos, operator history |
| Licence | Open Government Licence v3 – attribution "Contains information provided by the North Sea Transition Authority" |
| Script | `scripts/fetch-nsta.mjs` → `public/data/uk/`. Licensees are legal entities; they are grouped to companies via the licence layer's `LICORGGRP` + a small alias list |
| Update | PPRS monthly (~3–4-month lag; the cut-off is the last month with ≥ 80 % of the usual number of reports). Re-run `npm run fetch:uk` |
| Discovery | ArcGIS Online search `https://www.arcgis.com/sharing/rest/search?q=NSTA offshore fields type:"Feature Service"` lists all ~80 services (WGS84 / ETRS89 / ED50 variants) |

### ✅ Middle East and the rest of the world – Global Energy Monitor + OOGPs (no national open data)
| | |
|---|---|
| Fields | GEM **GOGET** GeoJSON feeds used by GEM's own maps: `https://raw.githubusercontent.com/GlobalEnergyMonitor/goit-ggit-interim-maps/main/trackers/ggit-goget/goget_areas_latest.geojson` (outlines, 26 MB) and `.../goget_map_latest.geojson` (centroids for units without an outline, 4 MB). Attributes: country, basin, status, fuel type, owner/parent with shares, operator, **latest annual production** (`ProdOil` million bbl/y, `ProdGas` million m³/y, with reference year), capacity, GEM wiki link |
| Pipelines | GEM **GOIT** (oil/NGL) and **GGIT** (gas): `https://raw.githubusercontent.com/GlobalEnergyMonitor/goit-ggit-data-ops/map-data/goit_map_latest.geojson` (72 MB), `.../ggit_map_latest.geojson` (67 MB) – name, status, fuel, diameter, length, capacity, owners, start year |
| Platforms | **OOGPs** – offshore platforms detected from Sentinel-1/2 2017–2023, Zenodo record 18350974 (`OOGPs_v1.0.0.zip`, 1 MB, GeoPackage). Position, country/EEZ, installation/removal date, VIIRS flaring flag – no names or operators |
| Regions | One snapshot per region, defined by a country list in `GEM_REGIONS` in `scripts/fetch-gem.mjs`: `me` Middle East, `eu` Rest of Europe (excl. NO/UK), `cis` Russia & Caspian, `af` Africa, `ca` Canada, `us` United States, `mx` Mexico, `sa` South & Central America, `asia` Asia, `au` Australia & Oceania. Every GEM country belongs to exactly one region (the script warns about unassigned countries); units shared with Norway or the UK are left to the national snapshots. Field outlines and pipelines are simplified (~50 m / ~400 m tolerance) in the large regions, which cut the former single world snapshot from 25 MB of fields to ~10 MB spread over ten files (Canada alone went from 9.5 to 1.8 MB) |
| Caveats | Production is **one annual estimate per field** (reference years differ; the script spreads it over 12 months so charts work and labels it). Covers only units GEM tracks. No wells, licences, reserves. Cross-border pipelines appear in each region they touch |
| Licence | GEM: CC BY 4.0 ("Global Oil and Gas Extraction Tracker, Global Energy Monitor, <release>"). OOGPs: CC BY 4.0. The GitHub feeds are GEM's interim map data, not a formal API – downloads are cached in `.cache/gem/` |
| Script | `scripts/fetch-gem.mjs <region>|all` → `public/data/<region>/`; `npm run fetch:gem` rebuilds all regions |
| Update | GOGET feed rebuilt daily from GEM's database; GEM publishes releases ~2×/year. Re-run `npm run fetch:gem` (delete `.cache/gem` to force re-download) |

### ✅ Country production and consumption – Energy Institute / U.S. EIA via Our World in Data
| | |
|---|---|
| Data | OWID's public fossil-fuels Grapher CSV, parameterized for annual oil and gas production and consumption |
| Underlying sources | Energy Institute *Statistical Review of World Energy*; U.S. EIA data extends coverage and recent years. OWID documents processing and citations on its [fossil fuels page](https://ourworldindata.org/fossil-fuels) |
| Measure | TWh/year, an energy-equivalent measure that allows oil and gas to be compared and summed; it is not a physical barrel or cubic-metre volume |
| Coverage | 219 country/territory codes in the current snapshot; each series uses its latest available year, which can vary |
| Licence | OWID charts/data CC BY 4.0; original source credits are included in the snapshot |
| Script | `scripts/fetch-countries.mjs` → `public/data/countries.json`; run `npm run fetch:countries` |
| In the app | Countries tab (rankings by production, consumption, net exports, net imports; country detail) and the **World energy → Producers & consumers** map layer: a choropleth of net balance / production / consumption for oil, gas or both, joined at runtime with the Natural Earth outlines below |

### ✅ Country outlines – Natural Earth 1:110m
| | |
|---|---|
| Data | `ne_110m_admin_0_countries.geojson` from the [natural-earth-vector](https://github.com/nvkelso/natural-earth-vector) repository; ISO 3166-1 alpha-3 (`ISO_A3`, falling back to `ISO_A3_EH` for France/Norway) and label points (`LABEL_X/Y`). Coordinates rounded to 0.01° → 166 KB |
| Licence | Public domain |
| Script | `scripts/fetch-trade.mjs` → `public/data/countries.geojson` |

### ✅ Oil and gas trade flows – Energy Institute Statistical Review of World Energy
| | |
|---|---|
| Data | The "all data" Excel workbook of the Statistical Review (2025 edition, `EI-Stats-Review-ALL-data.xlsx`, 15 MB; URL in `scripts/fetch-trade.mjs`). Sheets used: **Oil – Inter-area movements** (crude and products, million tonnes, exporter rows × importer columns), **Gas trade <year> – pipeline** and **Gas trade <year> – LNG** (billion cubic metres, importer rows × exporter columns). Parsed with the dependency-free reader in `scripts/xlsx.mjs` |
| Nodes | Countries are placed at their Natural Earth label point; EI aggregates such as "Other Europe", "Other CIS" or "West Africa" are placed by hand (`REGION_NODES`). Sub-total rows (Europe, CIS, Asia Pacific …) in the gas matrices are skipped. Flows < 0.05 are dropped |
| Scale | Flows carry a common `mtoe` value for widths: 1 Mt oil ≈ 1 Mtoe, 1 bcm gas ≈ 0.86 Mtoe (EI conversion factors) |
| Caveats | The oil matrix is partly regional (e.g. "Europe", "S. & Cent. America"), so intra-regional oil trade is invisible; LNG includes re-exports. Reference year is the edition year − 1. The EI download is behind a bot check – the script sends a browser-like user agent and fails loudly if it receives an HTML page instead (download manually to `.cache/ei/` in that case). The 2026 edition is currently gated behind an e-mail form |
| Licence | © Energy Institute; data may be reproduced with attribution ("Energy Institute Statistical Review of World Energy 2025") |
| Script | `scripts/fetch-trade.mjs` → `public/data/trade.json` (69 nodes, ~600 flows); `npm run fetch:trade` |
| In the app | **World energy → Trade flows**: arcs from exporter to importer (quadratic curve bowed to the right so opposite directions do not overlap), width ∝ Mtoe, oil green / gas red, moving dashes and arrowheads showing direction, minimum-flow slider; partners listed in the country detail |

### ✅ Historical production 1859–today – Our World in Data (Etemad & Luciani, Energy Institute, EIA) + U.S. EIA
| | |
|---|---|
| Data | The same OWID `fossil-fuels` Grapher CSV used for the country comparison, but the **full time series** (`?fuel=oil|gas&metric=production&per_capita=total`). Since the 2026 update OWID splices **Etemad & Luciani, *World Energy Production 1800–1985*** (machine-readable 1900–1979 for 127 countries, released by The Shift Project with the author's agreement) with the Energy Institute (1965–) and U.S. EIA, giving annual oil and gas production per country **1900–2025** in TWh, including historical entities (USSR 1900–1984, Czechoslovakia, Yugoslavia, East/West Germany, Serbia and Montenegro) |
| Before 1900 | **U.S. EIA "U.S. Field Production of Crude Oil", annual (series MCRFPUS1)** – 1859 (2 000 bbl) onwards, parsed from the dnav HTML table (the XLS is legacy BIFF; the API needs a key). Thousand barrels are scaled so the series joins OWID exactly in 1900 (~1.55 TWh per million bbl). **Russian Empire (Baku)**: no machine-readable series exists, so a handful of widely cited points (0.03 Mt 1870 · 0.4 Mt 1880 · 3.9 Mt 1890 · 8.3 Mt 1898; Yergin, Mir-Babayev) are interpolated and flagged `approxUntil: 1899`. World before 1900 = sum of the available series |
| Processing | Historical entities are kept only in years when none of their successor states reports (e.g. USSR until 1984, Russia/Kazakhstan/… from 1985) so nothing is double counted. Bubble positions come from the Natural Earth label points in `countries.geojson`; historical entities and micro-states are placed by hand. Series are stored as arrays aligned to a per-country `from` year (82 kB for 117 series) |
| Storyline | `src/config/historyEvents.ts` – ~50 curated events (year, place, coordinates, 2–3 sentences, Wikipedia link, optional field id in a regional snapshot such as `no-field-43506` Ekofisk). Facts, not data: edit freely |
| Timeline filter | Regional layers are filtered by year in History mode: fields by `discoveryYear`/`startYear` (complete for Sodir and NSTA, ~6 % for GEM), facilities by `startup`, pipelines by `startYear`/`startup`. Undated features are hidden in the past and shown only at the present day. Present-day production bubbles and the world choropleth are replaced by the historical country bubbles |
| Caveats | Energy terms (TWh); barrels/day and bcm shown in the app are approximate conversions (11.63 TWh/Mtoe, 7.33 bbl/t, 10.55 TWh/bcm). EI "oil" includes NGLs and other liquids; E&L is crude. Gas before 1970 is sparse outside the US |
| Licence | OWID CC BY 4.0 (cite "Energy Institute – Statistical Review of World Energy; Etemad & Luciani (1991); U.S. EIA – processed by Our World in Data"); EIA public domain |
| Script | `scripts/fetch-history.mjs` → `public/data/history.json`; `npm run fetch:history` (part of `fetch:world`). OWID CSVs and the EIA page are cached in `.cache/owid/` |
| Not found | Open per-country series 1860–1899 other than the US (Etemad & Luciani's book covers 1800+ but the Shift Project release starts in 1900); field-level discovery years world-wide (GEM has ~6 %; Wikidata P575/P571 and Wikipedia's lists of oil fields are CC BY-SA candidates for a curated giant-fields layer) |

### ✅ Denmark – Danish Energy Agency (Energistyrelsen)
| | |
|---|---|
| Production | "Monthly and yearly production" page: workbook `1972-<last year>.xlsx` with **annual** oil (thousand m³), gas (million Nm³) and water per field. Monthly figures exist only as PDF reports (SI and OFU units), so the app shows the annual totals as an even monthly profile (labelled) and the cut-off is the last full year |
| Fields | Shapefile "field delineations" (ED50 / UTM 31N → WGS84 in `scripts/shapefile.mjs`); fields delineated in parts ("South Arne – western part", "Halfdan (Igor area)") are merged. Workbook names that differ: Syd Arne = South Arne, Tyra SE = Tyra Southeast; Ravn has no outline |
| Facilities | Shapefile "offshore installations" (66): name, category, function, operator, start year, status, water depth |
| Licences / ownership | Shapefile "licences" (operator only) – shares from Global Energy Monitor where GEM has the field |
| Pipelines | Global Energy Monitor |
| Script | `scripts/fetch-ens.mjs` → `public/data/dk/`; Denmark leaves the GEM "Rest of Europe" region while enabled |

### 🟡 Netherlands – NLOG (TNO)
Production per field/well/facility and field outlines are behind NLOG's datacenter app (`/nlog-mapviewer-api/rest/…`).
That API is not documented for public reuse, so it is not used; to do: ask TNO/NLOG about a supported export or
use the downloads they offer under "Models, maps and datasets".

### ✅ USA – Gulf of America federal offshore – BOEM / BSEE
| | |
|---|---|
| Production | OGOR-A (www.data.boem.gov/Main/OGOR-A.aspx): **monthly per well completion since 1947** – oil (bbl), gas (mcf), water, lease, field code, operator. One zip per period; the current year's file is fetched even before the page links it. 2025: 1.95 million bbl/d oil, 2.1 bcf/d gas (matches EIA) |
| Fields | Field & Reserves appendix A (field ↔ area/block ↔ lease, 1 486 fields), appendix C (278 field names, e.g. MARS-URSA = MC807). Outlines = the field's lease blocks from `Mapping/Files/Blocks.gdb.zip`, merged into one polygon |
| Facilities | `Platforms.gdb.zip` (7 317 structures with install/removal dates), `platstru` (type: TLP, spar, semi, FPSO, fixed, caisson, well protector) and `platloc` (names such as "A (Mars)") |
| Pipelines | `Pipelines.gdb.zip` (15 589 segments; product, size, status, operator). Service lines (gas lift, umbilicals, chemicals, water) and removed segments are left out → ~11 500 |
| Companies | Current lease owners (`lseown`, normalised per lease – ownership is recorded per aliquot) + company register, weighted by what each lease of a field produced in the last two years |
| Files | Esri File Geodatabases are read by `scripts/filegdb.mjs` (no GDAL). Coordinates are NAD27 as published |
| Overlap | The `gom` entry in `scripts/sources.mjs` has an `area` (US, Gulf bbox, offshore): GEM "federal offshore" units, OOGPs and OGIM platforms there are left to this region; GEM keeps onshore and state waters |
| Licence | Public domain (US federal government) |
| Script | `scripts/fetch-boem.mjs` → `public/data/gom/` |

### ✅ Brazil – ANP (Agência Nacional do Petróleo, Gás Natural e Biocombustíveis)
| | |
|---|---|
| Production | *Produção de petróleo e gás natural por poço* – **monthly per well since 1941**, one CSV per period for offshore (`pm/producao-mar-*.csv`) and onshore (`pt/…/producao-terra-*-trim.csv`), ~130 files linked from <https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos/fase-de-desenvolvimento-e-producao>. Oil, condensate (m³), associated + non-associated gas ("Mm³" = thousand m³), water, injection; field, basin, state and production unit (FPSO) per row |
| Fields | `informacoes-sobre-campos/extracao-campo.csv` (register: operator, contract, round, status, start), `extracao-vertices.csv` (outline vertices, D:M:S), `extracao-campo-concessionarios.csv` (**licensees with shares** and operator flag) |
| Not available | Platform/FPSO positions (units are placed on the field they produce most from, flagged as approximate), reserves per field, wellbores (a well shapefile exists: `shapefile-de-pocos.zip`) |
| Quirks handled | Some files are Latin-1, some quote every whole line; overlapping periods are read once; renamed/unitised fields (Lula → Tupi, Baleia Azul/Franca → Jubarte) and "_ECO" surplus contracts (Búzios, Sépia, Itapu) are folded into the base field with licensee shares weighted by output |
| Licence | ANP open data (attribution) |
| Script | `scripts/fetch-anp.mjs` → `public/data/br/` (pipelines from GEM). Brazil is removed from the GEM `sa` region automatically while the source is enabled |
| Update | Monthly, ~2-month lag. Files for the current and previous year are re-downloaded on every build |

### ✅ Plants, terminals, platforms and gas flaring – OGIM v3.1 (supplementary layers)
| | |
|---|---|
| Data | [OGIM v3.1](https://zenodo.org/records/24505991) (EDF / MethaneSAT, 2026-11, CC BY 4.0), a 3.8 GB GeoPackage. `scripts/remote-sqlite.mjs` reads only the needed tables with HTTP range requests (~20 MB, cached in `.cache/ogim/<record>/`); the newest version is resolved through the concept record 7466757 |
| Layer `ogim` | Refineries (692), LNG terminals, gas processing plants (gathering *systems* left out), petroleum terminals, compressor stations (transmission, active only; shown from zoom 5) and offshore platforms → `extra/ogim/<region>.geojson`, merged into *Platforms & plants*. Duplicates within OGIM (same name < 5 km) and facilities a national snapshot already has are skipped; a named OGIM platform within 1 km of an unnamed OOGPs satellite detection replaces it (`supersedes`) – 1 500 platforms gained a name |
| Layer `flaring` | `Natural_Gas_Flaring_Detections`: VIIRS Nightfire flare sites with **annual flared gas 2012–2025** (sum 2025: 166 bcm, cf. World Bank GGFR 167 bcm). Sites with < 0.5 million m³ in each of the last three years are dropped (10 700 of 27 000 kept) → `extra/flaring/<region>.geojson`, its own map layer *Gas flaring* |
| Script | `scripts/fetch-ogim.mjs facilities|flaring` (registry ids `ogim`, `flaring`) |

### ✅ Photos – Wikimedia Commons (runtime)
Searched from the browser when a field/facility is opened (`src/lib/images.ts`). Many NCS photos are
from Norsk Oljemuseum (CC0) and Equinor/Statoil. Licence and author are shown per image.
Wikidata property **P11666** (Sodir field ID) links ~127 fields to Wikidata items (26 with an image) –
can be used for curated images later.

---

## 2. Global infrastructure

### ✅ OGIM – Oil and Gas Infrastructure Mapping database (EDF / MethaneSAT) – in use as layer sources, see section 1
* Zenodo: <https://zenodo.org/records/13259749> (v2.5.1, 2024). **Newer versions exist:** v2.7 (2025-03),
  v3.0 (2026-09) and **v3.1 (2026-11-24, `OGIM_v3.1.gpkg`, 3.8 GB)** – use the latest.
* Licence **CC BY 4.0**. Paper: Omara et al., ESSD 15, 3761 (2023), doi:10.5194/essd-15-3761-2023.
* ~6.7 M features worldwide (v2.5.1). Categories (from the v2.5.1 schema PDF): wells (4.5 M),
  offshore platforms, gathering & processing, LNG facilities, crude oil refineries, petroleum
  terminals, compressor stations, tank batteries, injection & disposal, pipelines (1.2 M km),
  **oil & gas fields, basins and licence blocks (polygons)**, and natural gas **flaring detections**
  (VIIRS, gas flared per year).
* Common attributes: country, on/offshore, region, facility name/ID, status (`OGIM_STATUS`),
  operator (not normalised to parent company), install date, capacity/throughput for some plants.
  Every record has `SRC_REF_ID` → `Data_Catalog` (which also flags sources with production data).
* **No production time series** – OGIM is an infrastructure database. Production must come from the
  national sources below (or GEM).
* Format: one GeoPackage (EPSG:4326), no per-region/per-category files (v3.1 record 24505991
  supports HTTP range requests, so GDAL `/vsicurl/` + `-spat` can extract a region without a full
  download). Zenodo returns 403 to Node's default user agent – send a curl-like UA.
* Plan: `scripts/fetch-ogim.mjs` (or a Python/GDAL step) that downloads the GPKG once, filters
  categories (platforms, processing, LNG, refineries, fields, major pipelines; wells only as density
  tiles), and builds **vector tiles (PMTiles via tippecanoe)** – far too large for GeoJSON.
  Countries with a dedicated national source (NO, UK, …) keep the richer national data; OGIM fills
  the rest of the world.

### ✅ Global Energy Monitor (GEM) – in use for all regions without a national source
* Global Oil and Gas Extraction Tracker (GOGET – fields/units with production & reserves, owners,
  operators), Global Gas Infrastructure Tracker, Global Oil Infrastructure Tracker (pipelines),
  Global Gas Plant Tracker, LNG terminals. <https://globalenergymonitor.org>
* Licence CC BY 4.0. The official download is behind a short registration form (Excel), but the
  GeoJSON feeds behind GEM's interactive maps are public on GitHub (URLs in section 1) and are what
  `scripts/fetch-gem.mjs` uses. LNG terminals / gas plants are not in those feeds yet.
* Especially valuable for the **company/ownership dimension** world-wide (parent companies,
  ownership shares) and for **field-level production estimates** outside OECD.
* Natural next step: GEM parent-company mapping for NO/UK licensees, and replacing a GEM region
  with a national snapshot (e.g. Denmark, Netherlands, US Gulf) by removing its countries from
  `GEM_REGIONS` and adding a fetch script.

### ⚪ OpenStreetMap
* `man_made=offshore_platform` (4 k world-wide), `man_made=pipeline` + `substance=gas|oil`,
  `industrial=oil|gas|refinery`, `man_made=petroleum_well` (343 k). ODbL licence (share-alike for
  derived databases). Good for onshore plants/terminals and as a gap-filler; quality varies. Query via
  Overpass or Geofabrik extracts (public Overpass mirrors were unreachable from the build machine).

### ⚪ Wikidata (CC0)
* ~5 800 oil fields (Q211748), 380 gas fields (Q1349255), 270 refineries (Q12353044) with coordinates;
  ~240 items in the Middle East. No production. Useful for names, links and photos (via Commons).

---

## 3. Production data – upstream sources by country

Production at field (or well) level is published by regulators. Priority order for the app:

| Country / basin | Publisher | Granularity | Infrastructure GIS | Licence | Status |
|---|---|---|---|---|---|
| Norway | Sodir FactPages | monthly / field | yes (ArcGIS) | NLOD | ✅ |
| United Kingdom (UKCS) | North Sea Transition Authority – Open Data hub + PPRS (Petroleum Production Reporting System) | monthly / field | yes (ArcGIS hub: fields, wells, pipelines, platforms, licences) | OGL v3 | ✅ |
| Denmark | Danish Energy Agency (Energistyrelsen) – annual production per field (monthly as PDF only) | annual / field | yes (DEA shapefiles) | open | ✅ |
| Netherlands | NLOG (TNO / Ministry of Economic Affairs) | monthly / field & well | yes | open | 🟡 |
| Germany | LBEG (Niedersachsen) annual report | annual / field | partial | open | ⚪ |
| USA – federal offshore Gulf of America | BOEM / BSEE data centers | monthly / well completion (OGOR-A since 1947) | blocks, platforms, pipelines (File Geodatabase) | public domain | ✅ (Pacific OCS not yet) |
| USA – onshore | State agencies (Texas RRC, NM OCD, ND DMR, …), EIA aggregates | monthly / lease/well | varies | public | ⚪ |
| Canada | Canada Energy Regulator, C-NLOPB (Newfoundland offshore), Alberta AER (ST-reports) | monthly | varies | open (varies) | ⚪ |
| Brazil | ANP dados abertos (production per well, field outlines, concessionaires) | monthly / well | fields (vertices CSV), wells (shapefile) | open | ✅ |
| Australia | NOPTA / NOPIMS (offshore), Geoscience Australia, state agencies | monthly/annual | yes | CC BY | ⚪ |
| Mexico | CNH (Comisión Nacional de Hidrocarburos) – SIH | monthly / field | yes | open | ⚪ |
| Argentina | Secretaría de Energía – Capítulo IV datasets | monthly / well | yes | open | ⚪ |
| Colombia | ANH | monthly / field | partial | open | ⚪ |
| Middle East (SA, AE, QA, KW, IQ, IR, OM, BH, YE, SY, IL, JO, LB) | no regulator data → GEM GOGET annual estimates + OOGPs platforms | annual / field (estimate) | partial (GEM outlines, GEM pipelines, satellite platforms) | CC BY 4.0 | ✅ |
| Kazakhstan, Russia, Africa, rest of Asia, Americas | rarely published at field level → GEM-based regions (`fetch-gem.mjs`: `cis`, `af`, `asia`, `ca`, `us`, `mx`, `sa`, `au`, `eu`) | annual | partial (GEM outlines, GEM pipelines, satellite platforms) | CC BY 4.0 | ✅ |

Country-level production and consumption are shown in the Countries tab and as a world choropleth,
and oil/gas trade flows as animated arcs, from the OWID and Energy Institute datasets described above.

**Company dimension:** national regulators publish licence shares (Sodir, NSTA, DEA, BOEM lease
ownership, ANP). GEM adds parent-company mapping. Equity production in the app = field production ×
licence share (current ownership; historic ownership changes are not yet applied).

---

## 4. Basemap & tiles
* Protomaps basemap (OpenStreetMap, ODbL, full planet to zoom 15) self-hosted as one PMTiles archive in our R2 bucket, styled in
  the Paper/Ink brand colours (`src/map/basemap.ts`, `.github/workflows/basemap.yml`). Free for commercial
  use. Selected with the repository variable `BASEMAP=protomaps`; until then the app uses CARTO Positron /
  Dark Matter (non-commercial only – switch before a commercial launch, docs/DEPLOY.md step 4).
  Fallback when the basemap cannot load: Natural Earth land/water.
* Satellite: Esri World Imagery – commercial use needs an ArcGIS licence (open issue before charging).
* Planned: EMODnet Bathymetry (WMTS, free) as an optional seabed layer.
