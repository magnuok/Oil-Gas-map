/**
 * Runtime image lookup on Wikimedia Commons (CORS-enabled API, no key).
 * Many NCS photos on Commons come from Norsk Oljemuseum / Equinor and are CC0 / CC BY-SA.
 * Results are cached in memory + sessionStorage.
 */
export interface CommonsImage {
  title: string;
  thumb: string;
  full: string;
  page: string;
  artist: string;
  licence: string;
  description: string;
}

const API = 'https://commons.wikimedia.org/w/api.php';
const mem = new Map<string, Promise<CommonsImage[]>>();
const CONTEXT = '(platform OR plattform OR field OR feltet OR FPSO OR rig OR Nordsjøen OR "North Sea" OR Norskehavet OR Barentshavet OR Statoil OR Equinor OR oljemuseum OR terminal OR anlegg OR refinery OR raffinerie OR refinería OR raffineria OR LNG OR "gas plant" OR "oil field" OR oilfield)';

const strip = (html = '') => {
  const d = document.createElement('div');
  d.innerHTML = html;
  return (d.textContent ?? '').replace(/\s+/g, ' ').trim();
};

export function findImages(name: string, opts: { exact?: boolean; limit?: number } = {}): Promise<CommonsImage[]> {
  const clean = name.replace(/\s+/g, ' ').trim();
  const key = `${clean}|${opts.exact ? 1 : 0}`;
  if (mem.has(key)) return mem.get(key)!;
  try {
    const cached = sessionStorage.getItem(`ogm.img.${key}`);
    if (cached) {
      const p = Promise.resolve(JSON.parse(cached) as CommonsImage[]);
      mem.set(key, p);
      return p;
    }
  } catch {
    /* ignore */
  }

  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: String(opts.limit ?? 12),
    gsrsearch: `intitle:"${clean}" ${opts.exact ? '' : CONTEXT}`.trim(),
    prop: 'imageinfo',
    iiprop: 'url|extmetadata|mime',
    iiurlwidth: '640',
  });
  const p = fetch(`${API}?${params}`)
    .then((r) => (r.ok ? r.json() : { query: { pages: {} } }))
    .then((j) => {
      const pages = Object.values(j?.query?.pages ?? {}) as {
        title: string;
        index: number;
        imageinfo?: { thumburl: string; url: string; descriptionurl: string; mime: string; extmetadata?: Record<string, { value: string }> }[];
      }[];
      const words = clean.toLowerCase().split(' ');
      const out = pages
        .sort((a, b) => a.index - b.index)
        .filter((pg) => {
          const ii = pg.imageinfo?.[0];
          if (!ii || !/jpeg|png|webp/.test(ii.mime)) return false;
          const t = pg.title.toLowerCase();
          if (/\b(map|kart|logo|diagram|chart|graph|seismic|core)\b/.test(t)) return false;
          return words.every((w) => t.includes(w));
        })
        .map((pg) => {
          const ii = pg.imageinfo![0];
          const em = ii.extmetadata ?? {};
          return {
            title: pg.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''),
            thumb: ii.thumburl,
            full: ii.url,
            page: ii.descriptionurl,
            artist: strip(em.Artist?.value).slice(0, 80),
            licence: strip(em.LicenseShortName?.value),
            description: strip(em.ImageDescription?.value).slice(0, 240),
          };
        });
      try {
        sessionStorage.setItem(`ogm.img.${key}`, JSON.stringify(out));
      } catch {
        /* ignore */
      }
      return out;
    })
    .catch(() => []);
  mem.set(key, p);
  return p;
}
