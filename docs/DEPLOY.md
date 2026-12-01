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

### 4. Later: app on Cloudflare Pages (needed if the repository becomes private)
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
