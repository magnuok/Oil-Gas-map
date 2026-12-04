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
| **Esri World Imagery** | satellite layer | Esri terms; the keyless endpoint is not cleared for commercial apps | ⚠️ | ready: set the `ARCGIS_KEY` secret (DEPLOY.md step 5) – keyed service is licensed for commercial apps, ~2 M tiles/month free |
| **Energy Institute Statistical Review** | trade flows (directly); country production/consumption and history (via OWID) | Site terms (energyinst.org/terms): documents from the site are for "information purposes and solely for the private use" of its users; any other use or reproduction is "expressly forbidden without the written permission of the EI". The Review itself welcomes quoting with attribution, but "extensive reproduction of tables" needs permission, and **S&P Global**-sourced data (the 2026 gas trade tables) may not be redistributed without S&P's authorisation | ⚠️ | for now (free phase): cited as EI asks – "Source: Energy Institute Statistical Review of World Energy <edition>" in the World energy panel and first in the map credits in World energy / History mode. Before charging: written permission from statisticalreview@energyinst.org before a commercial launch (email drafted Dec 2026); fallback for production/consumption: U.S. EIA (public domain); gas trade likely needs a different source |
| **aisstream.io** | tankers worldwide | service is being shut down | ❌ | BarentsWatch (Norway, free) carries on alone – the script skips aisstream when its key is removed. Worldwide at launch: **Open Waters** (confirmed Dec 2026: Personal free, non-commercial, 50 vessels / 400°²; Fleet $49/mo – 500 vessels by MMSI/IMO; Region $99/mo – 2 000 vessels in 2 500°²; World $199/mo or $1 990/yr – unlimited; all paid plans commercial, 30-day trial; free commercial access for qualifying AIS-receiver contributors). `scripts/fetch-ais.mjs` already reads `AISSTREAM_URL`, so an aisstream-compatible endpoint is a configuration change |
| Danish Energy Agency | Denmark | public data, no licence stated | ✅ | name the source (decided Dec 2026) |
| **ANP** | Brazil | "dados abertos", licence not stated on the pages read | ⚠️ | check dataset metadata on dados.gov.br |
| Our World in Data | country figures, history | CC BY 4.0 for OWID's own work; third-party data keeps its original terms | ⚠️ | follows the EI answer; Etemad & Luciani via The Shift Project: check its terms too |

Links to MarineTraffic / VesselFinder / Google Maps / Apple Maps are plain links (no data taken) – fine.
