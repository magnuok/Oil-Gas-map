import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `base` can be overridden for GitHub Pages, e.g. BASE=/oil-gas-map/ npm run build
export default defineConfig({
  base: process.env.BASE ?? '/',
  plugins: [react()],
});
