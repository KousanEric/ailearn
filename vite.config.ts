import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // works from any static folder, including GitHub Pages
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  worker: { format: 'es' },
  build: { rolldownOptions: { input: ['index.html', 'phase0.html'] } },
});
