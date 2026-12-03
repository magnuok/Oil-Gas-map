/**
 * Crude Atlas service worker – keeps what a phone has already downloaded, within a fixed budget.
 *
 *  - vector tiles (tiles/*.pmtiles?v=…): every HTTP range the map reads is stored under its own key
 *    (the Cache API cannot store 206 responses as such). URLs carry the data version, so cached
 *    ranges never mix with a newer build; ranges of older versions are dropped when a new one is seen.
 *  - lookup files (tiles/lookup/*.json?v=…): versioned, cache first.
 *  - field details, summaries, companies (unversioned JSON under data/): stale-while-revalidate.
 *
 * The tile cache is trimmed to MAX_TILE_ENTRIES (oldest first, ~20–40 MB); nothing is downloaded
 * ahead of time. App code, map styles and photos are left to the browser's normal HTTP cache.
 */
const TILE_CACHE = 'atlas-tiles-v1';
const DATA_CACHE = 'atlas-data-v1';
const MAX_TILE_ENTRIES = 1500;
const MAX_DATA_ENTRIES = 400;

/** Origin of the data host (Cloudflare R2) when it is not the app's own – passed as ?data= on registration. */
const DATA_ORIGIN = new URL(self.location.href).searchParams.get('data');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('atlas-') && ![TILE_CACHE, DATA_CACHE].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const own = url.origin === self.location.origin && url.pathname.includes('/data/');
  if (!own && url.origin !== DATA_ORIGIN) return;
  // live AIS positions change every few minutes – always from the network
  if (url.pathname.includes('/ais/')) return;
  if (url.pathname.endsWith('.pmtiles') && url.searchParams.has('v')) e.respondWith(rangeCached(req, url));
  else if (url.pathname.includes('/tiles/lookup/') && url.searchParams.has('v')) e.respondWith(cacheFirst(req, DATA_CACHE));
  else if (/\.json$/.test(url.pathname) && !/manifest\.json|tiles\/index\.json|current\.json/.test(url.pathname)) e.respondWith(staleWhileRevalidate(req));
});

let currentVersion = null;
async function rangeCached(req, url) {
  const range = req.headers.get('range');
  if (!range) return fetch(req);
  const version = url.searchParams.get('v');
  if (currentVersion !== version) {
    currentVersion = version;
    dropOtherVersions(version); // a new build was published – its ranges are different
  }
  // the Cache API ignores URL fragments – the range goes into the query string of the cache key
  const key = `${url.href}&__range=${encodeURIComponent(range)}`;
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(key);
  if (hit) {
    return new Response(hit.body, {
      status: 206,
      headers: { 'Content-Range': hit.headers.get('x-content-range'), 'Content-Type': hit.headers.get('content-type') ?? 'application/octet-stream' },
    });
  }
  const res = await fetch(req);
  if (res.status === 206) {
    const buf = await res.clone().arrayBuffer();
    const headers = { 'x-content-range': res.headers.get('content-range') ?? '', 'content-type': res.headers.get('content-type') ?? 'application/octet-stream' };
    cache.put(key, new Response(buf, { headers })).then(() => trim(TILE_CACHE, MAX_TILE_ENTRIES)).catch(() => {});
  }
  return res;
}

async function dropOtherVersions(version) {
  const cache = await caches.open(TILE_CACHE);
  for (const r of await cache.keys()) {
    if (new URL(r.url).searchParams.get('v') !== version) await cache.delete(r);
  }
}

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone()).then(() => trim(name, MAX_DATA_ENTRIES)).catch(() => {});
  return res;
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(DATA_CACHE);
  const hit = await cache.match(req);
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok) cache.put(req, res.clone()).then(() => trim(DATA_CACHE, MAX_DATA_ENTRIES)).catch(() => {});
      return res;
    })
    .catch(() => hit);
  return hit ?? fresh;
}

/** Keep at most `max` entries – cache.keys() lists them in insertion order, so the oldest go first. */
let trimming = false;
async function trim(name, max) {
  if (trimming) return;
  trimming = true;
  try {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
  } finally {
    trimming = false;
  }
}
