import { useEffect, useState } from 'react';

/** Phone-sized layout: bottom sheet instead of sidebar. Keep in sync with the 800px breakpoint in styles.css. */
export const MOBILE_QUERY = '(max-width: 800px)';

export const isMobileNow = () => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches;

export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(isMobileNow);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const on = () => setMobile(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return mobile;
}
