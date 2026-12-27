import { defineConfig } from 'vitest/config';
import { liveServer } from './scripts/liveServer.ts';

export default defineConfig({
  base: './', // works from any static folder, including GitHub Pages
  appType: 'mpa', // a missing file is a 404 here too, as on GitHub Pages, and not the first page
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  worker: { format: 'es' },
  build: { rolldownOptions: { input: ['index.html', 'class.html', 'train.html', 'rooms.html', 'matches.html', 'league.html'] } },
  // Only the trainer's own folder: public/runs must still be noticed.
  server: { watch: { ignored: [`${import.meta.dirname}/runs/**`] } },
  plugins: [liveServer()],
  test: { testTimeout: 60000 }, // several tests run real physics; a hot or busy laptop needs longer than 5 s
});
