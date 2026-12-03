/**
 * The global search index built by scripts/build-tiles.mjs (tiles/lookup/search.json + search-more.json):
 * every named feature of every region and every company, with a bounding box – enough to search the
 * whole world and fly to a result without downloading the (much larger) per-region lookup files.
 *
 * search.json holds fields, discoveries, licences and companies (~0.4 MB gzipped) and is fetched when
 * the search box gets focus; search-more.json (platforms, pipelines, flares) follows right after.
 */
import { DATA_BASE } from '../config/regions';
import type { TileIndex } from './tiles';

/** [id, name, kind, region(s), bbox ([lon, lat] for points), country, subtitle, weight, layer source?] */
type Row = [string, string, string, string, number[], string, string, number, string?];

export interface SearchEntry {
  id: string;
  name: string;
  /** feature kind, or 'company' */
  kind: string;
  /** region of a feature; a company lists every region it has fields in (comma-separated) */
  region: string;
  bbox: [number, number, number, number];
  country: string;
  sub: string;
  weight: number;
  /** supplementary layer source (OGIM, flaring) – hidden when the user switched it off */
  src?: string;
  /** lower-case name without accents, for matching */
  key: string;
}

/** Lower case without accents: "Ærfugl" and "aerfugl" don't match, but "Sao Paulo" finds "São Paulo". */
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const toEntry = ([id, name, kind, region, b, country, sub, weight, src]: Row): SearchEntry => ({
  id,
  name,
  kind,
  region,
  bbox: (b.length === 2 ? [b[0], b[1], b[0], b[1]] : b) as [number, number, number, number],
  country,
  sub,
  weight,
  src,
  key: norm(name),
});

const files = new Map<string, Promise<SearchEntry[]>>();
function load(index: TileIndex, part: 'search' | 'search-more'): Promise<SearchEntry[]> {
  if (!(part in index.lookupBytes)) return Promise.resolve([]);
  const url = `${DATA_BASE}/tiles/lookup/${part}.json?v=${index.version}`;
  if (!files.has(url)) {
    files.set(
      url,
      fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<Row[]>) : []))
        .then((rows) => rows.map(toEntry))
        .catch(() => []),
    );
  }
  return files.get(url)!;
}

/** Fields, discoveries, licences and companies. */
export const loadSearchMain = (index: TileIndex) => load(index, 'search');
/** Platforms, plants, pipelines and flare sites. */
export const loadSearchMore = (index: TileIndex) => load(index, 'search-more');

/** id → entry over both parts (whatever has been loaded so far is enough for most look-ups). */
export async function searchEntry(index: TileIndex, id: string): Promise<SearchEntry | undefined> {
  const main = await loadSearchMain(index);
  const hit = main.find((e) => e.id === id);
  if (hit) return hit;
  return (await loadSearchMore(index)).find((e) => e.id === id);
}
