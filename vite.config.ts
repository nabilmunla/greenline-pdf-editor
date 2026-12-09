import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync } from 'node:fs';

// the build's name and look (src/ui/brand.ts): the public build's package.json carries its own
// "displayName" and "brand"; the company build has neither (PDF Editor, the company colours)
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const NAME = pkg.displayName || pkg.productName || 'PDF Editor';

export default defineConfig({
  // (the page's own title too: shown for a moment while the window opens, before the app names it)
  plugins: [react(), { name: 'app-name', transformIndexHtml: (html) => html.replace('<title>PDF Editor</title>', `<title>${NAME}</title>`) },
    // the interface languages' catalogs (src/i18n/<code>.json) go to dist/i18n as they are: the
    // main process hands the window its language's one, the engines read theirs (PLAN-I18N 2.1)
    { name: 'i18n-catalogs', generateBundle() {
      for (const f of readdirSync('src/i18n')) if (/^[a-z]{2}\.json$/.test(f)) this.emitFile({ type: 'asset', fileName: 'i18n/' + f, source: readFileSync('src/i18n/' + f) });
    } }],
  base: './',
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'esnext', chunkSizeWarningLimit: 4000 },
  optimizeDeps: { exclude: ['mupdf'] },
  define: {
    __APP_NAME__: JSON.stringify(NAME),
    __BRAND__: JSON.stringify(pkg.brand || ''),
  },
});
