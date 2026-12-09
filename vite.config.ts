import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: process.env.BASE_PATH || (process.env.GITHUB_PAGES === 'true' ? '/V-inventory-sys-v2/' : '/'),
    plugins: [react(), tailwindcss()],
    build: {
      /**
       * The only chunk above the 500 kB default is `html2pdf` (913 kB), and it is
       * already behind a dynamic `import()` inside `renderContainerToPdfBlob`:
       * it is fetched when someone first exports a PDF, never on first paint.
       *
       * Lowering the build's chunk warning for that one lazy chunk is the honest
       * fix. The default warning was telling us about a file no user downloads on
       * a page load, which is noise that hides a real regression if the eager
       * bundle ever grows. The eager payload is guarded separately and strictly
       * by scripts/check-bundle-budget.mjs.
       */
      chunkSizeWarningLimit: 950,
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
