import type { Map as MLMap } from 'maplibre-gl';
import { FACILITY_COLORS } from '../config/colors';

/**
 * Facility icons drawn on a canvas at runtime (no sprite sheet to maintain).
 * One icon per facility category; "-p" variants get a gold ring = has processing.
 */
export const ICON_CATEGORIES = ['fixed', 'ship', 'floater', 'subsea', 'onshore', 'landfall', 'loading', 'wind', 'refinery', 'lng', 'gasplant', 'terminal', 'compressor', 'other'] as const;
export type IconCategory = (typeof ICON_CATEGORIES)[number];

const PR = 2; // pixel ratio
export const PROCESSING_RING = '#fbbf24';

export function drawIcon(cat: string, processing = false, size = 26): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size * PR;
  const g = c.getContext('2d')!;
  g.scale(PR, PR);
  const s = size;
  const m = s / 2;
  const color = FACILITY_COLORS[cat] ?? FACILITY_COLORS.other;

  if (cat === 'subsea') {
    // small diamond
    g.translate(m, m);
    g.rotate(Math.PI / 4);
    const d = s * 0.26;
    g.fillStyle = color;
    g.strokeStyle = '#0b1220';
    g.lineWidth = 1.5;
    g.fillRect(-d, -d, d * 2, d * 2);
    g.strokeRect(-d, -d, d * 2, d * 2);
    return c;
  }

  const r = s * 0.42;
  if (processing) {
    g.beginPath();
    g.arc(m, m, r + 0.5, 0, Math.PI * 2);
    g.fillStyle = PROCESSING_RING;
    g.fill();
  }
  g.beginPath();
  g.arc(m, m, processing ? r - 2.2 : r, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 1.4;
  g.strokeStyle = 'rgba(11,18,32,0.9)';
  g.stroke();

  g.strokeStyle = '#0b1220';
  g.fillStyle = '#0b1220';
  g.lineWidth = 1.6;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const u = s / 26; // unit
  const P = (x: number, y: number) => [m + x * u, m + y * u] as const;
  const line = (...pts: (readonly [number, number])[]) => {
    g.beginPath();
    g.moveTo(...pts[0]);
    for (const p of pts.slice(1)) g.lineTo(...p);
    g.stroke();
  };

  switch (cat) {
    case 'fixed': {
      // deck + legs + derrick
      g.fillRect(...P(-6, -1), 12 * u, 2.5 * u);
      line(P(-4.5, 1.5), P(-5.5, 7));
      line(P(4.5, 1.5), P(5.5, 7));
      line(P(0, 1.5), P(0, 7));
      line(P(-2.5, -1), P(-0.5, -7), P(1.5, -1));
      line(P(-1.6, -4), P(0.6, -4));
      break;
    }
    case 'ship': {
      // ship-shaped hull (FPSO / FSU)
      g.beginPath();
      g.moveTo(...P(-8, 0));
      g.lineTo(...P(8, 0));
      g.lineTo(...P(6, 4));
      g.lineTo(...P(-6.5, 4));
      g.closePath();
      g.fill();
      g.fillRect(...P(-5.5, -3), 3 * u, 3 * u);
      line(P(3, 0), P(3, -6));
      line(P(3, -6), P(5.5, -3));
      break;
    }
    case 'floater': {
      // semi-sub / TLP: deck on columns + pontoon
      g.fillRect(...P(-7, -4), 14 * u, 2.5 * u);
      line(P(-4.5, -1.5), P(-4.5, 4));
      line(P(4.5, -1.5), P(4.5, 4));
      g.fillRect(...P(-7, 4), 14 * u, 2 * u);
      line(P(0, -4), P(0, -7.5));
      break;
    }
    case 'onshore': {
      // factory
      g.beginPath();
      g.moveTo(...P(-7, 6));
      g.lineTo(...P(-7, -1));
      g.lineTo(...P(-3, 2));
      g.lineTo(...P(-3, -1));
      g.lineTo(...P(1, 2));
      g.lineTo(...P(1, -1));
      g.lineTo(...P(4, 2));
      g.lineTo(...P(4, -7));
      g.lineTo(...P(7, -7));
      g.lineTo(...P(7, 6));
      g.closePath();
      g.fill();
      break;
    }
    case 'refinery': {
      // distillation columns + flare stack
      g.fillRect(...P(-6.5, -5), 3.2 * u, 11 * u);
      g.fillRect(...P(-2, -2), 3.2 * u, 8 * u);
      line(P(4, 6), P(4, -6));
      g.beginPath();
      g.moveTo(...P(4, -6));
      g.quadraticCurveTo(...P(6.5, -8), ...P(4.5, -9.5));
      g.stroke();
      line(P(-7.5, 6), P(7.5, 6));
      break;
    }
    case 'lng': {
      // spherical tank on legs
      g.beginPath();
      g.arc(...P(0, -1.5), 5 * u, 0, Math.PI * 2);
      g.fill();
      line(P(-4, 2), P(-5, 7));
      line(P(4, 2), P(5, 7));
      break;
    }
    case 'gasplant': {
      // vessel + pipe rack
      g.fillRect(...P(-6, -6), 4 * u, 12 * u);
      line(P(-2, -2), P(6, -2));
      line(P(-2, 2), P(6, 2));
      line(P(3, -2), P(3, 6));
      line(P(6, -6), P(6, 6));
      break;
    }
    case 'terminal': {
      // two storage tanks
      g.fillRect(...P(-7, -1), 6 * u, 7 * u);
      g.fillRect(...P(1, -4), 6 * u, 10 * u);
      g.strokeStyle = FACILITY_COLORS.terminal;
      line(P(-7, 1), P(-1, 1));
      line(P(1, -2), P(7, -2));
      break;
    }
    case 'compressor': {
      // turbine arrow through a ring
      g.beginPath();
      g.arc(...P(0, 0), 5 * u, 0, Math.PI * 2);
      g.stroke();
      line(P(-7, 0), P(5, 0));
      g.beginPath();
      g.moveTo(...P(7.5, 0));
      g.lineTo(...P(3.5, -3));
      g.lineTo(...P(3.5, 3));
      g.closePath();
      g.fill();
      break;
    }
    case 'landfall': {
      // pipe arriving at shore
      line(P(-7, -3), P(2, -3));
      g.beginPath();
      g.moveTo(...P(1, -6.5));
      g.lineTo(...P(6, -3));
      g.lineTo(...P(1, 0.5));
      g.closePath();
      g.fill();
      line(P(-7, 4), P(-3, 2.5), P(1, 4), P(5, 2.5), P(7, 3.5));
      break;
    }
    case 'loading': {
      // buoy
      g.beginPath();
      g.arc(...P(0, 1), 4.5 * u, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(...P(0, 1), 1.6 * u, 0, Math.PI * 2);
      g.fill();
      line(P(0, -3.5), P(0, -7.5));
      break;
    }
    case 'wind': {
      g.beginPath();
      g.arc(m, m - 2 * u, 1.4 * u, 0, Math.PI * 2);
      g.fill();
      for (const a of [-90, 30, 150]) {
        const rad = (a * Math.PI) / 180;
        line(P(0, -2), [m + Math.cos(rad) * 7 * u, m - 2 * u + Math.sin(rad) * 7 * u]);
      }
      line(P(0, -2), P(0, 8));
      break;
    }
    default: {
      g.beginPath();
      g.arc(m, m, 2.5 * u, 0, Math.PI * 2);
      g.fill();
    }
  }
  return c;
}

export function addFacilityIcons(map: MLMap) {
  for (const cat of ICON_CATEGORIES) {
    for (const p of [false, true]) {
      const id = `fc-${cat}${p ? '-p' : ''}`;
      if (map.hasImage(id)) continue;
      const cv = drawIcon(cat, p);
      const ctx = cv.getContext('2d')!;
      map.addImage(id, ctx.getImageData(0, 0, cv.width, cv.height), { pixelRatio: PR });
    }
  }
}

const cache = new Map<string, string>();
export function iconDataUrl(cat: string, processing = false) {
  const k = `${cat}-${processing}`;
  if (!cache.has(k)) cache.set(k, drawIcon(cat, processing, 20).toDataURL());
  return cache.get(k)!;
}
