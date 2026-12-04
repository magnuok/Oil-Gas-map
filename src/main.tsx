import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { DATA_URL, resolveDataBase } from './config/regions';
import { resolveBasemap } from './map/basemap';
// Inter served with the app (SIL OFL) – no request to Google Fonts, which would send visitors' IP addresses to Google (GDPR)
import '@fontsource-variable/inter';
import './styles.css';

// the data version (and its folder) and the basemap archive must be known before the map is created
Promise.allSettled([resolveDataBase(), resolveBasemap()]).finally(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);

// Keep tiles and detail files the phone has already fetched (public/sw.js). Production builds only,
// so `npm run dev` always shows freshly rebuilt data.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // the worker also caches files from the data host (R2) when that is another origin
    const sw = `${import.meta.env.BASE_URL}sw.js${DATA_URL ? `?data=${encodeURIComponent(new URL(DATA_URL).origin)}` : ''}`;
    navigator.serviceWorker.register(sw, { scope: import.meta.env.BASE_URL }).catch(() => {});
  });
}
