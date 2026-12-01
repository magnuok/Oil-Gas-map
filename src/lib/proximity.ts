import { useCallback, useEffect, useRef, useState } from 'react';
import { findNearby, type NearbyItem, type UserLocation } from './nearby';

export interface ProximityAlert {
  key: number;
  /** nearest newly reached feature */
  item: NearbyItem;
  /** how many more were reached at the same time */
  more: number;
  /** first check after switching alerts on: a summary of what is already in range */
  initial?: boolean;
}

/** Things worth an alert: fields, and facilities you could see (no subsea templates, nothing removed). */
const alertWorthy = (i: NearbyItem) =>
  i.kind === 'field' || (i.kind === 'facility' && i.props.category !== 'subsea' && i.props.active !== false);

const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

/** Ask for system notifications (Android / desktop; on iPhone only for an app added to the home screen). */
export async function requestNotifications() {
  if (!canNotify() || Notification.permission !== 'default') return;
  try { await Notification.requestPermission(); } catch { /* ignore */ }
}

/**
 * Raises an alert when the user comes within `km` of a field or platform they have not been
 * alerted about in this session. Runs while the app is open (a web page gets no position in the
 * background on iPhone), with a vibration and – when the page is hidden and permission was given –
 * a system notification.
 */
export function useProximityAlerts(location: UserLocation | null, km: number, dataVersion: number) {
  const [alert, setAlert] = useState<ProximityAlert | null>(null);
  const seen = useRef<Set<string> | null>(null);

  // a new distance means a fresh start: what is already inside is summarised, not alerted one by one
  useEffect(() => { seen.current = null; setAlert(null); }, [km]);

  const grid = km > 0 ? km / 10 / 111 : 1;
  const qLat = location ? Math.round(location.lat / grid) : null;
  const qLon = location ? Math.round(location.lon / grid) : null;
  useEffect(() => {
    if (!location || km <= 0) return;
    let active = true;
    findNearby(location, km, 100).then(({ items }) => {
      if (!active) return;
      const hits = items.filter(alertWorthy);
      if (!seen.current) {
        seen.current = new Set(hits.map((i) => i.id));
        if (hits.length) setAlert({ key: Date.now(), item: hits[0], more: hits.length - 1, initial: true });
        return;
      }
      const fresh = hits.filter((i) => !seen.current!.has(i.id));
      if (!fresh.length) return;
      for (const i of fresh) seen.current.add(i.id);
      const item = fresh[0];
      setAlert({ key: Date.now(), item, more: fresh.length - 1 });
      try { navigator.vibrate?.([120, 60, 120]); } catch { /* ignore */ }
      if (canNotify() && Notification.permission === 'granted' && document.visibilityState === 'hidden') {
        try {
          new Notification(item.inside ? `You are above ${item.name}` : `${item.name} is ${Math.round(item.km)} km away`, {
            body: [item.detail, fresh.length > 1 ? `+${fresh.length - 1} more nearby` : ''].filter(Boolean).join(' · '),
            tag: `crude-atlas-${item.id}`,
            icon: `${import.meta.env.BASE_URL}icons/icon-192.png`,
          });
        } catch { /* some mobile browsers only allow notifications from a service worker */ }
      }
    }).catch(() => undefined);
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qLat, qLon, km, dataVersion]);

  // toasts go away by themselves
  useEffect(() => {
    if (!alert) return;
    const t = window.setTimeout(() => setAlert(null), alert.initial ? 6000 : 15000);
    return () => window.clearTimeout(t);
  }, [alert]);

  const dismiss = useCallback(() => setAlert(null), []);
  return { alert, dismiss };
}
