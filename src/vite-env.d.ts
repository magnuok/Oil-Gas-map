/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public URL of the data bucket (Cloudflare R2), e.g. https://pub-….r2.dev – unset = bundled public/data */
  readonly VITE_DATA_URL?: string;
}
