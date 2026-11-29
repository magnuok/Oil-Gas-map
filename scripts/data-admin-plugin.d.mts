import type { Plugin } from 'vite';

/** Vite plugin exposing the local data-refresh API used by the app's "Data" tab (dev & preview servers only). */
export function dataAdmin(): Plugin;
