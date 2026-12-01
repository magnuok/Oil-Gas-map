import { useCallback, useEffect, useRef, useState } from 'react';

export type CompassStatus = 'off' | 'waiting' | 'on' | 'denied' | 'unsupported';

type OrientationEvt = DeviceOrientationEvent & { webkitCompassHeading?: number };
type IOSOrientation = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * Which way the phone's top edge points (degrees from true/magnetic north, clockwise).
 * iOS: needs a permission prompt from a tap and gives `webkitCompassHeading`.
 * Android Chrome: `deviceorientationabsolute` gives alpha relative to north.
 */
export function useCompass() {
  const [status, setStatus] = useState<CompassStatus>('off');
  const [heading, setHeading] = useState<number | null>(null);
  const listener = useRef<{ type: string; fn: (e: Event) => void } | null>(null);
  const timeout = useRef(0);
  const last = useRef<number | null>(null);
  const frame = useRef(0);

  const detach = () => {
    if (listener.current) window.removeEventListener(listener.current.type, listener.current.fn);
    listener.current = null;
    window.clearTimeout(timeout.current);
    cancelAnimationFrame(frame.current);
  };

  const stop = useCallback(() => {
    detach();
    last.current = null;
    setHeading(null);
    setStatus('off');
  }, []);

  const start = useCallback(async () => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setStatus('unsupported');
      return;
    }
    const DOE = DeviceOrientationEvent as IOSOrientation;
    if (typeof DOE.requestPermission === 'function') {
      try {
        if ((await DOE.requestPermission()) !== 'granted') {
          setStatus('denied');
          return;
        }
      } catch {
        setStatus('denied');
        return;
      }
    }
    detach();
    setStatus('waiting');
    const type = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    const fn = (ev: Event) => {
      const e = ev as OrientationEvt;
      let h: number | null = null;
      if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) h = e.webkitCompassHeading;
      else if (e.absolute && e.alpha != null) h = 360 - e.alpha;
      if (h == null) return;
      // landscape: the top edge of the screen is no longer the top edge of the phone
      const screenAngle = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) || 0;
      h = (((h + screenAngle) % 360) + 360) % 360;
      window.clearTimeout(timeout.current);
      // re-render at most once per frame and only for changes of ≥ 2°
      const prev = last.current;
      if (prev != null && Math.abs(((h - prev + 540) % 360) - 180) < 2) return;
      last.current = h;
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        setHeading(h);
        setStatus('on');
      });
    };
    window.addEventListener(type, fn);
    listener.current = { type, fn };
    // desktops expose the API but never fire a usable event
    timeout.current = window.setTimeout(() => {
      if (last.current == null) {
        detach();
        setStatus('unsupported');
      }
    }, 4000);
  }, []);

  useEffect(() => detach, []);

  return { status, heading, start, stop };
}
