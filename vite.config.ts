import { defineConfig } from 'vite';
import { liveServer } from './scripts/liveServer.ts';

export default defineConfig({
  base: './', // works from any static folder, including GitHub Pages
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  worker: { format: 'es' },
  build: { rolldownOptions: { input: ['index.html', 'phase0.html'] } },
  server: { watch: { ignored: ['**/runs/**'] } },
  plugins: [liveServer()],
});
