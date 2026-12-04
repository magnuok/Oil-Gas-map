/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public URL of the data bucket (Cloudflare R2), e.g. https://pub-….r2.dev – unset = bundled public/data */
  readonly VITE_DATA_URL?: string;
  /** .pmtiles URL of the background map – overrides <VITE_DATA_URL>/basemap/current.json (src/map/basemap.ts) */
  readonly VITE_BASEMAP_URL?: string;
}
