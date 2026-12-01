import { useEffect, useState } from 'react';
import { findImages, type CommonsImage } from '../lib/images';

interface Extra {
  url: string;
  thumb?: string;
  title: string;
  credit?: string;
}

/**
 * Photo strip for a field / facility. Combines images supplied by the data source (e.g. Sodir field images)
 * with a Wikimedia Commons search. Click opens a lightbox with attribution.
 */
export default function Gallery({ names, extra = [], extraCredit }: { names: string[]; extra?: Extra[]; extraCredit?: string }) {
  const [imgs, setImgs] = useState<CommonsImage[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const key = names.join('|');

  useEffect(() => {
    let alive = true;
    setImgs(null);
    (async () => {
      const seen = new Set<string>();
      const all: CommonsImage[] = [];
      for (const n of names) {
        if (all.length >= 8) break;
        const r = await findImages(n);
        for (const i of r) if (!seen.has(i.full)) (seen.add(i.full), all.push(i));
      }
      if (alive) setImgs(all.slice(0, 8));
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const items: CommonsImage[] = [
    ...extra.map((e) => ({
      title: e.title,
      thumb: asImageSrc(e.thumb) || e.url,
      full: e.url,
      page: e.url,
      artist: e.credit ?? '',
      licence: '',
      description: '',
    })),
    ...(imgs ?? []),
  ];

  if (imgs === null && !extra.length) return <div className="gallery"><div className="skeleton" style={{ height: 120 }} /></div>;
  if (!items.length) return null;

  const cur = open != null ? items[open] : null;
  return (
    <>
      <div className="gallery">
        {items.map((im, i) => (
          <button key={im.full} className="gallery-item" onClick={() => setOpen(i)} title={im.title}>
            <img src={im.thumb} alt={im.title} loading="lazy" referrerPolicy="no-referrer" />
          </button>
        ))}
      </div>
      <div className="small muted gallery-credit">Photos: Wikimedia Commons{extra.length ? ` & ${extraCredit ?? 'source'}` : ''} – click for credits</div>
      {cur && (
        <div className="lightbox" onClick={() => setOpen(null)}>
          <figure onClick={(e) => e.stopPropagation()}>
            <img src={cur.thumb.startsWith('data:') ? cur.full : cur.thumb.replace(/\/\d+px-/, '/1280px-')} onError={(e) => ((e.target as HTMLImageElement).src = cur.thumb)} alt={cur.title} referrerPolicy="no-referrer" />
            <figcaption>
              <b>{cur.title}</b>
              {cur.description && <div className="small">{cur.description}</div>}
              <div className="small muted">
                {cur.artist && <>© {cur.artist} · </>}
                {cur.licence && <>{cur.licence} · </>}
                <a href={cur.page} target="_blank" rel="noreferrer">Source ↗</a>
              </div>
            </figcaption>
            <div className="lightbox-nav">
              <button onClick={() => setOpen((open! - 1 + items.length) % items.length)}>‹</button>
              <span className="small muted">{open! + 1} / {items.length}</span>
              <button onClick={() => setOpen((open! + 1) % items.length)}>›</button>
              <button onClick={() => setOpen(null)}>✕</button>
            </div>
          </figure>
        </div>
      )}
    </>
  );
}

/**
 * Sodir ships field thumbnails as bare base64 JPEG data, not as a URL. Turn that into a data: URI
 * so the browser does not request it as a (404) path.
 */
function asImageSrc(src?: string | null) {
  if (!src) return '';
  if (/^(https?:|data:|blob:|\/\/)/i.test(src)) return src;
  if (src.startsWith('/9j/')) return `data:image/jpeg;base64,${src}`;
  if (src.startsWith('iVBOR')) return `data:image/png;base64,${src}`;
  return src;
}
