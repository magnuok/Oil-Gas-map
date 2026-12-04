# Licences – status before a commercial launch

Crude Atlas is free today. Before it charges money (Pro subscription, paid App Store app) every source must
allow commercial use. Status as of December 2026 – ✅ fine, ⚠️ to clarify, ❌ must change.

| Source | Used for | Licence | Commercial | Action |
|---|---|---|---|---|
| Sodir FactPages/FactMaps | Norway | NLOD 2.0 | ✅ | keep the credit |
| NSTA Open Data | UK | OGL v3 | ✅ | keep the credit |
| BOEM / BSEE | US Gulf | public domain | ✅ | – |
| OGIM v3.1 (EDF) incl. VIIRS flaring | plants, terminals, flaring | CC BY 4.0 | ✅ | keep the credit |
| Global Energy Monitor (GOGET/GOIT/GGIT), OOGPs | GEM regions | CC BY 4.0 "unless otherwise noted" | ✅ | keep the citation; don't add GEM datasets marked NC (e.g. methane plumes) |
| Natural Earth | outlines | public domain | ✅ | – |
| Wikimedia Commons photos | fact boxes | per image (CC0/CC BY/CC BY-SA – Commons has no NC) | ✅ | author + licence are shown per image |
| OpenStreetMap / Protomaps | basemap at launch | ODbL / BSD / OFL | ✅ | `BASEMAP=protomaps` (DEPLOY.md step 4) |
| Inter font | UI | SIL OFL | ✅ | self-hosted since Dec 2026 (no Google Fonts → no IP addresses sent to Google) |
| BarentsWatch AIS | tankers in Norwegian waters | NLOD, "Data levert av BarentsWatch" | ✅ | credit shown in the tanker fact box |
| **CARTO basemaps** | basemap today | non-commercial only | ❌ | switch to Protomaps before launch (ready) |
| **Esri World Imagery** | satellite layer | Esri terms; the keyless endpoint is not cleared for commercial apps | ❌ | ArcGIS Location Platform key (free tier, check current tile allowance) **or** drop the layer for launch |
| **Energy Institute Statistical Review** | trade flows (directly); country production/consumption and history (via OWID) | © EI: quoting with attribution is welcome, "extensive reproduction of tables" needs permission; data sourced from **S&P Global** may not be redistributed without S&P's authorisation. In the 2026 workbook the **gas trade tables (LNG, pipeline) cite S&P Global Energy**; oil trade cites FGE NexantECA | ❌/⚠️ | gas trade: needs permission (EI + S&P) or another source; oil trade and country totals: ask statisticalreview@energyinst.org; fallback for production/consumption: U.S. EIA international data (public domain) |
| **aisstream.io** | tankers worldwide | service is being shut down | ❌ | replace: BarentsWatch (Norway, free) + Digitraffic (Finland/Baltic, CC BY 4.0) for free coverage; worldwide needs a paid/quoted provider (e.g. Open Waters – aisstream-compatible API, commercial by quote) |
| Danish Energy Agency | Denmark | public data, no licence stated | ✅ | name the source (decided Dec 2026) |
| **ANP** | Brazil | "dados abertos", licence not stated on the pages read | ⚠️ | check dataset metadata on dados.gov.br |
| Our World in Data | country figures, history | CC BY 4.0 for OWID's own work; third-party data keeps its original terms | ⚠️ | follows the EI answer; Etemad & Luciani via The Shift Project: check its terms too |

Links to MarineTraffic / VesselFinder / Google Maps / Apple Maps are plain links (no data taken) – fine.
