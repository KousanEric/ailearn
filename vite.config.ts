import { defineConfig } from 'vitest/config';
import { liveServer } from './scripts/liveServer.ts';

export default defineConfig({
  base: './', // works from any static folder, including GitHub Pages
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  worker: { format: 'es' },
  build: { rolldownOptions: { input: ['index.html', 'rooms.html', 'matches.html', 'league.html'] } },
  // Only the trainer's own folder: public/runs must still be noticed.
  server: { watch: { ignored: [`${import.meta.dirname}/runs/**`] } },
  plugins: [liveServer()],
  test: { testTimeout: 60000 }, // several tests run real physics; a hot or busy laptop needs longer than 5 s
});
