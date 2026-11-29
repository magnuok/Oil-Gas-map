import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dataAdmin } from './scripts/data-admin-plugin.mjs';

// `base` can be overridden for GitHub Pages, e.g. BASE=/crude-atlas/ npm run build
export default defineConfig({
  base: process.env.BASE ?? '/',
  plugins: [react(), dataAdmin()],
});
