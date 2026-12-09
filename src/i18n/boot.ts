// The window's language, set before any other module of the window runs (main.tsx imports this
// first: some texts are made when their module loads, tools.ts). <html lang dir> before React starts.
import { setLang, onMissing, lang, dir, type Catalog } from './index';

const g = (globalThis as unknown as { gcc?: { lang?: string; i18n?: Catalog | null; log?: (s: string) => void } }).gcc;
setLang(g?.lang || 'en', g?.i18n || null);
onMissing((key) => { try { g?.log?.('i18n: no ' + lang() + ' text for ' + JSON.stringify(key.slice(0, 80))); } catch { /* ignore */ } });
if (typeof document !== 'undefined') {
  document.documentElement.lang = lang();
  document.documentElement.dir = dir();
}
