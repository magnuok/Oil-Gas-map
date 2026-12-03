import { useCallback, useEffect, useRef, useState } from 'react';

/** Bottom-sheet snap points on phones: just the search bar, half the screen, or (almost) full screen. */
export type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];

/** Reads the iOS safe-area insets (notch / home indicator) once per resize. */
function safeAreas(): { top: number; bottom: number } {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const out = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
  probe.remove();
  return out;
}

function heights(): Record<Snap, number> {
  const vh = window.innerHeight;
  const safe = safeAreas();
  const peek = Math.round(78 + safe.bottom);
  const full = Math.round(vh - Math.max(safe.top, 12) - 8);
  const half = Math.round(Math.min(Math.max(vh * 0.48, peek + 160), full - 120));
  return { peek, half, full };
}

/**
 * State + gestures for the mobile bottom sheet. The current height is exposed as the CSS variable
 * `--sheet-h` on the app root, which the sheet, the timeline, chips and map controls all read.
 * While dragging we write the variable directly (no React render per frame).
 */
export function useSheet(enabled: boolean, initial: Snap = 'half') {
  const [snap, setSnapState] = useState<Snap>(initial);
  const [sizes, setSizes] = useState(() => (typeof window === 'undefined' ? { peek: 80, half: 400, full: 760 } : heights()));
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const sizesRef = useRef(sizes);
  sizesRef.current = sizes;

  useEffect(() => {
    const on = () => setSizes(heights());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);

  const apply = (h: number) => rootRef.current?.style.setProperty('--sheet-h', `${h}px`);

  const setSnap = useCallback((s: Snap) => {
    snapRef.current = s;
    setSnapState(s);
    apply(sizesRef.current[s]);
  }, []);

  /** Make sure at least `min` of the sheet is showing (e.g. half when something was selected). */
  const ensure = useCallback((min: Snap) => {
    if (ORDER.indexOf(snapRef.current) < ORDER.indexOf(min)) setSnap(min);
  }, [setSnap]);
  /** Lower the sheet to at most `max` (e.g. half when flying to something so it stays visible). */
  const limit = useCallback((max: Snap) => {
    if (ORDER.indexOf(snapRef.current) > ORDER.indexOf(max)) setSnap(max);
  }, [setSnap]);

  // ---- drag ---------------------------------------------------------------------------------
  const drag = useRef<{ y0: number; h0: number; h: number; lastY: number; lastT: number; v: number; moved: boolean } | null>(null);

  const start = useCallback((y: number) => {
    const h0 = sizesRef.current[snapRef.current];
    drag.current = { y0: y, h0, h: h0, lastY: y, lastT: performance.now(), v: 0, moved: false };
    rootRef.current?.classList.add('sheet-dragging');
  }, []);

  const move = useCallback((y: number) => {
    const d = drag.current;
    if (!d) return;
    const { peek, full } = sizesRef.current;
    const raw = d.h0 + (d.y0 - y);
    // rubber-band beyond the ends
    d.h = raw < peek ? peek - (peek - raw) * 0.3 : raw > full ? full + (raw - full) * 0.3 : raw;
    const t = performance.now();
    if (t > d.lastT) d.v = (d.lastY - y) / (t - d.lastT); // px/ms, positive = upwards
    d.lastY = y;
    d.lastT = t;
    if (Math.abs(y - d.y0) > 4) d.moved = true;
    apply(d.h);
  }, []);

  const end = useCallback(() => {
    const d = drag.current;
    drag.current = null;
    rootRef.current?.classList.remove('sheet-dragging');
    if (!d) return;
    if (!d.moved) {
      // a tap on the handle cycles peek → half → full → peek
      const i = ORDER.indexOf(snapRef.current);
      setSnap(ORDER[(i + 1) % ORDER.length]);
      return;
    }
    const projected = d.h + d.v * 180;
    const s = sizesRef.current;
    let best: Snap = 'half';
    for (const k of ORDER) if (Math.abs(s[k] - projected) < Math.abs(s[best] - projected)) best = k;
    setSnap(best);
  }, [setSnap]);

  /** Pointer handlers for the grab handle. */
  const handleProps = {
    onPointerDown: (e: React.PointerEvent) => {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      start(e.clientY);
    },
    onPointerMove: (e: React.PointerEvent) => move(e.clientY),
    onPointerUp: end,
    onPointerCancel: end,
  };

  // Pulling the content down while it is scrolled to the top drags the sheet (like iOS sheets).
  useEffect(() => {
    const el = scrollRef.current;
    if (!enabled || !el) return;
    let y0: number | null = null;
    let active = false;
    const ts = (e: TouchEvent) => {
      y0 = e.touches[0].clientY;
      active = false;
    };
    const tm = (e: TouchEvent) => {
      if (y0 == null) return;
      const y = e.touches[0].clientY;
      if (!active) {
        const pullingDown = y - y0 > 6 && el.scrollTop <= 0;
        const pushingUp = y0 - y > 6 && snapRef.current !== 'full' && el.scrollTop <= 0;
        if (!pullingDown && !pushingUp) {
          if (Math.abs(y - y0) > 6) y0 = null; // normal scroll, stop watching
          return;
        }
        active = true;
        start(y);
      }
      e.preventDefault();
      move(y);
    };
    const te = () => {
      if (active) end();
      y0 = null;
      active = false;
    };
    el.addEventListener('touchstart', ts, { passive: true });
    el.addEventListener('touchmove', tm, { passive: false });
    el.addEventListener('touchend', te);
    el.addEventListener('touchcancel', te);
    return () => {
      el.removeEventListener('touchstart', ts);
      el.removeEventListener('touchmove', tm);
      el.removeEventListener('touchend', te);
      el.removeEventListener('touchcancel', te);
    };
  }, [enabled, start, move, end]);

  return { snap, setSnap, ensure, limit, height: sizes[snap], rootRef, scrollRef, handleProps };
}
