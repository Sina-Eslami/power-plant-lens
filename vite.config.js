import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the production build also works when opened from any sub-path.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { open: true },
});
