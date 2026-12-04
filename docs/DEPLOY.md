# Deploying the data (Cloudflare R2) and the app

```
GitHub Actions ── monthly "Refresh data" ──▶ R2 bucket ◀── app (GitHub Pages now, Cloudflare Pages later)
  fetch sources → sanity checks → tiles      current.json → v<version>/…   reads current.json, then v<version>/…
```

* **Data**: `.github/workflows/data-refresh.yml` runs on the 3rd of every month (and on demand). It pulls the
  latest accepted snapshots from the bucket, rebuilds every source (a failing or suspicious source keeps its
  previous data), builds the vector tiles and uploads a new version folder; `current.json` is switched last,
  so the app never sees a half-uploaded version. The three newest versions are kept.
* **App**: built with `VITE_DATA_URL=<public bucket URL>` it contains no data (~2 MB) and reads
  `<VITE_DATA_URL>/current.json` at start-up. Without `VITE_DATA_URL` (local development, forks) it uses
  `public/data` as before.
* **Cost**: inside the R2 free tier (10 GB storage, 1 M writes, 10 M reads per month, free egress). A version is
  ~0.1 GB compressed; a publish is ~21 000 writes; a typical map session 20–150 reads.

## One-time setup

### 1. Cloudflare R2
1. Bucket: `crude-atlas-data-dev` (created). Later a production bucket, e.g. `crude-atlas-data`.
2. **Public access** – bucket → *Settings* → *Public Development URL* → enable `r2.dev`. Note the URL
   (`https://pub-<id>.r2.dev`). Good for development (rate-limited); before launch, connect a custom domain
   under *Custom Domains* instead and use that URL.
3. **CORS** – bucket → *Settings* → *CORS policy* → add:
   ```json
   [
     {
       "AllowedOrigins": ["https://magnuok.github.io", "http://localhost:5173", "http://localhost:4173"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["range", "if-match", "if-none-match"],
       "ExposeHeaders": ["Content-Range", "Content-Length", "ETag"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```
   Add the Cloudflare Pages / custom domain origin here when the app moves.
4. **API token** – R2 overview → *Manage R2 API Tokens* → *Create API token*: permission
   **Object Read & Write**, *Apply to specific buckets only* → `crude-atlas-data-dev`. Copy the
   *Access Key ID* and *Secret Access Key* (shown once).
5. Optional but recommended: *Billing* → notifications, so a usage spike is noticed (R2 has no hard cap).

### 2. GitHub repository settings
*Settings → Secrets and variables → Actions*:

| Kind | Name | Value |
|---|---|---|
| Secret | `R2_ACCESS_KEY_ID` | Access Key ID from step 1.4 |
| Secret | `R2_SECRET_ACCESS_KEY` | Secret Access Key from step 1.4 |
| Variable | `R2_ACCOUNT_ID` | `7c74c477742055dff359315029e45714` |
| Variable | `R2_BUCKET` | `crude-atlas-data-dev` |
| Variable | `DATA_URL` | the public bucket URL from step 1.2 – set it **after** the first successful publish |

### 3. First publish
*Actions → Refresh data → Run workflow* (sources `all`). The first run finds no snapshot in the bucket and
starts from the snapshots committed in `public/data`. Check that `<DATA_URL>/current.json` opens in a browser,
then set the `DATA_URL` variable; the next deploy builds the app without bundled data.

From a computer instead: `R2_ACCOUNT_ID=… R2_BUCKET=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… npm run data:publish`
(after `npm run data:tiles`). `node scripts/r2.mjs publish --dry-run` shows what would be uploaded.

### 4. Background map: CARTO now, Protomaps at launch
The app uses **CARTO** (Positron / Dark Matter) until the repository variable `BASEMAP` says otherwise. CARTO's
basemaps are free for **non-commercial use only**, so switch before the app is launched commercially (paid
plans, App Store). Everything for the switch is ready:

1. *Actions → Basemap → Run workflow* (see below; ~30–90 min, from then on ~$2/month in R2).
2. Check that `<DATA_URL>/basemap/current.json` opens in a browser.
3. *Settings → Secrets and variables → Actions → Variables*: `BASEMAP` = `protomaps`.
4. *Actions → Deploy → Run workflow* (or push to main). From now on the Basemap workflow also refreshes
   the map every quarter; before step 3 it only runs when started by hand.

Rolling back = delete the variable (or set it to `carto`) and redeploy.

**The Basemap workflow** streams the whole Protomaps planet build (OpenStreetMap, zoom 0–15 –
streets, buildings and place names down to street level, at least as detailed as the former CARTO map) into
the bucket as `basemap/planet-<build>.pmtiles` (~120–140 GB; rclone, nothing is stored on the runner), copies
the Noto fonts and sprites to `basemap/assets/`, then writes `basemap/current.json` and deletes older archives.
The app reads that file at start-up (`src/map/basemap.ts`) – no rebuild of the app is needed. Until it exists,
or if the archive cannot be read, the map shows simple land and water from the Natural Earth outlines. The
workflow repeats every quarter. Same secrets/variables as the data refresh; the existing CORS policy
(GET/HEAD, `range`) already covers it. A run takes roughly 30–90 minutes.

**Cost** (R2, beyond the free tier of 10 GB storage and 10 M reads a month): storage $0.015/GB-month ≈
**$2/month** for the planet; egress is free; every map tile a browser loads is one read ($0.36 per million
beyond the free 10 M – a typical session loads 100–300 tiles, so ~50 000 sessions a month fit in the free reads).
If traffic grows a lot, a Cloudflare Worker in front of the archive can serve and cache tiles at the edge
(Protomaps documents this).

Local development without a bucket: `VITE_BASEMAP_URL=<any .pmtiles URL> npm run dev`, e.g. a Protomaps
daily build (`https://build.protomaps.com/<YYYYMMDD>.pmtiles` – fine for testing, not for production traffic).

Licences: OpenStreetMap data (ODbL – the credit "© OpenStreetMap" is in the map attribution and must stay),
Protomaps schema/styles (BSD/CC0), Noto fonts (OFL). All free for commercial use.

### 5. Satellite layer: ArcGIS key
The satellite button uses Esri World Imagery. Without a key it reads Esri's old keyless endpoint, which is
not cleared for commercial apps. For launch:
1. Create a free account at <https://location.arcgis.com> (ArcGIS Location Platform).
2. Developer dashboard → *API keys* → *New API key*: privilege **Basemaps** only; under *Referrers* add the
   app's origins (e.g. `https://crudeatlas.com`, `https://magnuok.github.io`, `http://localhost:5173`) so the
   key – which is visible in the browser – cannot be used elsewhere. Set an expiry reminder if the dashboard
   asks for one (keys can expire; a new key = update the secret and redeploy).
3. GitHub → *Settings → Secrets and variables → Actions → Secrets*: `ARCGIS_KEY` = the key. Redeploy.
4. Open the app, switch to satellite and check that imagery **and** the place-name overlay load (the
   overlay's keyed URL – `ibasemaps-api.arcgis.com/…/Reference/World_Boundaries_and_Places` – is not in
   Esri's examples; if only it fails, tell us and it is moved to Esri's labels service).

Cost: tile usage beyond the free tier (Esri's pricing page: ~2 M tiles/month free, then ~$0.15 per 1 000 tiles –
check the current figures). A satellite session loads a few hundred tiles. Set a usage alert in the dashboard.
Attribution "Powered by Esri" + imagery providers is shown in the map credits and must stay.

### 6. Later: app on Cloudflare Pages (needed if the repository becomes private)
GitHub Pages on a private repository needs a paid GitHub plan; Cloudflare Pages is free for private
repositories. Cloudflare dashboard → *Workers & Pages* → *Create* → *Pages* → connect the repository:
build command `npm run build`, output directory `dist`, environment variables `VITE_DATA_URL=<bucket URL>`
and `NODE_VERSION=22`. Add the `*.pages.dev` origin to the bucket's CORS policy and disable the GitHub Pages
workflow. The data workflow stays on GitHub Actions (2 000 free minutes/month for private repositories; a
refresh takes ~15–20).

## Operating
* The monthly run builds the group `scheduled` (every source except those marked `manual` in
  `scripts/sources.mjs`). **Trade flows (Energy Institute) are yearly and by hand**: the EI blocks downloads
  from cloud servers and gates new editions behind a form. When a new Statistical Review is out (late June):
  download `EI-Stats-Review-ALL-data.xlsx` from energyinst.org, upload it in the Cloudflare dashboard to the
  bucket as `inputs/ei/EI-Stats-Review-ALL-data-<edition>.xlsx` (e.g. `…-2026.xlsx`), then *Run workflow*
  with sources `trade`. The run pulls `inputs/` into `.cache/` and the newest edition there is used.
* Re-run a single source: *Run workflow* with e.g. `br` or `ogim flaring`; `force` accepts a snapshot that
  fails the sanity checks (e.g. after a national source took countries away from a GEM region).
* Roll back: edit `current.json` in the bucket to point at an older `v…` folder (the last three are kept).
* The snapshots committed in `public/data` are only the starting point and the data for local development;
  the bucket's `snapshot/` folder is the live source of truth. `npm run data:pull` (with the R2 variables
  set) brings it to a local checkout.

## Live tankers (AIS)

The *Tankers* layer reads `live/ais/vessels.json` (and `tracks.json` when tracks are shown) from the bucket –
outside the versioned data, so it can change every few hours without a new data version.
`.github/workflows/ais.yml` runs every hour while the repository is public, every 4 hours when it is private: it downloads the previous run (`node scripts/r2.mjs pull-live`), reads
BarentsWatch and/or listens to aisstream.io for 4 minutes (`scripts/fetch-ais.mjs`), keeps the oil & gas tankers,
records their calls at loading sites and uploads the result (`push-live`, cached for 2 minutes). It needs the R2
settings above plus at least one AIS source:

| Kind | Name | Where to get it |
|---|---|---|
| Secret | `AISSTREAM_API_KEY` | free account at [aisstream.io](https://aisstream.io) → API keys. Worldwide, from volunteer coastal receivers: good near coasts and ports, gaps far offshore. |
| Secret | `BARENTSWATCH_CLIENT_ID` | [BarentsWatch](https://www.barentswatch.no/minside/) → *My page* → API clients → new client of type **AIS**. Norwegian waters incl. the shelf (the Coastal Administration's base stations and satellites) – this is where the shuttle tankers are. |
| Secret | `BARENTSWATCH_CLIENT_SECRET` | the secret of that client |
| Variable (optional) | `AIS_MINUTES` | minutes to listen to aisstream.io per run (default 4) |

Without an AIS source the workflow skips (a few seconds).

**Free-tier budget.** Actions are free for public repositories – then the workflow runs hourly. GitHub Free includes
2 000 Actions minutes a month for private repositories, every job rounded up to whole minutes; a private repository
automatically gets only the 4-hourly runs (the in-between hours are skipped at job level, at no cost): ~180 runs a month, a sparse
checkout (scripts + loading sites only) and ~1 billed minute per run with BarentsWatch alone (≈ 180 min/month),
~5 with aisstream added (≈ 900 min/month) – leaving room for the deploys and the monthly data refresh. Hourly
runs would cost ~4× that; check *Settings → Billing → Usage* before making the schedule denser.
R2: ~360 writes a month (free tier: 1 M); the app re-checks `vessels.json` every 15 minutes while open (reads: 10 M free).

Locally: `AISSTREAM_API_KEY=… npm run data:ais -- --minutes 5` writes `public/data/ais/` (gitignored), which
`npm run dev` serves; run it again to extend the visits and tracks. The app's map only shows ships whose last
report is at most 72 hours old; positions older than 6 hours are drawn faded.
