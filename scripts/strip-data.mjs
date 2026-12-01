#!/usr/bin/env node
/**
 * After `vite build`: when the app reads its data from R2 (VITE_DATA_URL is set), drop the copy of
 * public/data that Vite put into dist/ – the deployed app is then a few MB instead of ~200 MB and
 * stays far below the static hosts' file limits (Cloudflare Pages: 20 000 files, 25 MiB per file).
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';

if (process.env.VITE_DATA_URL) {
  await rm(path.resolve('dist/data'), { recursive: true, force: true });
  console.log(`[strip-data] data is served from ${process.env.VITE_DATA_URL} – removed dist/data`);
}
