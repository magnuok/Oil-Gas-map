# Data sources

Goal: open (free, redistributable) data for oil & gas **infrastructure** (fields, platforms, pipelines,
wells, licences) and **production** (per field / per well, monthly), starting with Norway and growing to
the whole world. The app works on static snapshots ("cut-off" data), not real-time feeds.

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

### ✅ Photos – Wikimedia Commons (runtime)
Searched from the browser when a field/facility is opened (`src/lib/images.ts`). Many NCS photos are
from Norsk Oljemuseum (CC0) and Equinor/Statoil. Licence and author are shown per image.
Wikidata property **P11666** (Sodir field ID) links ~127 fields to Wikidata items (26 with an image) –
can be used for curated images later.

---

## 2. Global infrastructure

### 🟡 OGIM – Oil and Gas Infrastructure Mapping database (EDF / MethaneSAT)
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
* Format: one GeoPackage (EPSG:4326) + schema PDF + data-source PDF.
* Plan: `scripts/fetch-ogim.mjs` (or a Python/GDAL step) that downloads the GPKG once, filters
  categories (platforms, processing, LNG, refineries, fields, major pipelines; wells only as density
  tiles), and builds **vector tiles (PMTiles via tippecanoe)** – far too large for GeoJSON.
  Countries with a dedicated national source (NO, UK, …) keep the richer national data; OGIM fills
  the rest of the world.

### 🟡 Global Energy Monitor (GEM)
* Global Oil and Gas Extraction Tracker (GOGET – fields/units with production & reserves, owners,
  operators), Global Gas Infrastructure Tracker, Global Oil Infrastructure Tracker (pipelines),
  Global Gas Plant Tracker, LNG terminals. <https://globalenergymonitor.org>
* Licence CC BY 4.0. Download is free but behind a short registration form (Excel/GeoJSON).
* Especially valuable for the **company/ownership dimension** world-wide (parent companies,
  ownership shares) and for **field-level production estimates** outside OECD.

### ⚪ OpenStreetMap
* `man_made=offshore_platform`, `man_made=pipeline` + `substance=gas|oil`, `industrial=oil|gas`,
  refineries. ODbL licence (share-alike for derived databases). Good for onshore plants/terminals
  and as a gap-filler; quality varies. Query via Overpass or Geofabrik extracts.

---

## 3. Production data – upstream sources by country

Production at field (or well) level is published by regulators. Priority order for the app:

| Country / basin | Publisher | Granularity | Infrastructure GIS | Licence | Status |
|---|---|---|---|---|---|
| Norway | Sodir FactPages | monthly / field | yes (ArcGIS) | NLOD | ✅ |
| United Kingdom (UKCS) | North Sea Transition Authority – Open Data hub + PPRS (Petroleum Production Reporting System) | monthly / field | yes (ArcGIS hub: fields, wells, pipelines, platforms, licences) | OGL v3 | 🟡 next |
| Denmark | Danish Energy Agency (Energistyrelsen) – monthly/annual production per field | monthly / field | yes (GEUS / DEA GIS) | open | 🟡 |
| Netherlands | NLOG (TNO / Ministry of Economic Affairs) | monthly / field & well | yes | open | 🟡 |
| Germany | LBEG (Niedersachsen) annual report | annual / field | partial | open | ⚪ |
| USA – federal offshore (Gulf of America, Pacific) | BOEM / BSEE data center | monthly / lease & well | yes (platforms, pipelines, leases) | public domain | 🟡 |
| USA – onshore | State agencies (Texas RRC, NM OCD, ND DMR, …), EIA aggregates | monthly / lease/well | varies | public | ⚪ |
| Canada | Canada Energy Regulator, C-NLOPB (Newfoundland offshore), Alberta AER (ST-reports) | monthly | varies | open (varies) | ⚪ |
| Brazil | ANP – Painel Dinâmico / dados abertos (production per well & field) | monthly / well | yes (blocks, fields) | open | 🟡 |
| Australia | NOPTA / NOPIMS (offshore), Geoscience Australia, state agencies | monthly/annual | yes | CC BY | ⚪ |
| Mexico | CNH (Comisión Nacional de Hidrocarburos) – SIH | monthly / field | yes | open | ⚪ |
| Argentina | Secretaría de Energía – Capítulo IV datasets | monthly / well | yes | open | ⚪ |
| Colombia | ANH | monthly / field | partial | open | ⚪ |
| Kazakhstan, Middle East, Russia, Africa | rarely published at field level → use GEM GOGET estimates + country totals | annual | – | – | ⚪ |

**Country-level fallbacks** (for the world choropleth / ranking): Energy Institute *Statistical Review
of World Energy* (annual, free download), JODI Oil & Gas World Database (monthly, by country),
U.S. EIA International Energy Statistics (API, public domain), IEA (mostly paid).

**Company dimension:** national regulators publish licence shares (Sodir, NSTA, DEA, BOEM lease
ownership, ANP). GEM adds parent-company mapping. Equity production in the app = field production ×
licence share (current ownership; historic ownership changes are not yet applied).

---

## 4. Basemap & tiles
* CARTO Dark Matter / Positron vector styles (free with attribution, fair-use).
  Alternatives without limits: OpenFreeMap, Protomaps (self-hosted PMTiles).
* Planned: EMODnet Bathymetry (WMTS, free) as an optional seabed layer.
