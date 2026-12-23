import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Works from the root of a domain as well as from a folder on GitHub Pages.
  base: './',
  plugins: [react()],
  build: { target: 'es2023', chunkSizeWarningLimit: 900 },
});
