// Interface language of the main process (docs/PLAN-I18N.md 2.1): the same code as the window's
// (src/i18n/index.ts, bundled by scripts/build-engines.mjs to engines/i18n.cjs) and the same
// catalogs (dist/i18n/<code>.json). The language is fixed for a run: --lang= on the command line
// (or GCC_LANG, tests) wins and writes nothing; else settings.uiLang; else English.
'use strict';
const fs = require('fs');
const path = require('path');

let core = null;
try { core = require('./engines/i18n.cjs'); } catch (_) { /* not built: English below */ }
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_m, k) => (v && v[k] != null ? String(v[k]) : ''));
const english = {
  setLang() {}, lang: () => 'en', dir: () => 'ltr', normLang: () => 'en',
  t: (s, v) => fill(s, v), tc: (_c, s, v) => fill(s, v), tn: (n, one, other, v) => fill(n === 1 ? one : other, { ...v, n }),
};
const I = core || english;
let catalog = null;
let problem = '';

/** the code asked for: command line (or GCC_LANG), else the settings; unknown -> English */
function pick(argv, settings) {
  const a = (argv || []).find((x) => x.startsWith('--lang='));
  const code = a ? a.slice(7) : (process.env.GCC_LANG || (settings && settings.uiLang) || 'en');
  return I.normLang(code);
}
/** sets this run's language (once, at the start) and reads its catalog */
function init(argv, settings, distDir) {
  const code = pick(argv, settings);
  catalog = null;
  problem = '';
  if (!['en', 'xx', 'xr', 'xe'].includes(code)) {
    // (a catalog missing or damaged: the whole run is English, left to right - never English words in a
    // right-to-left window, nor a log line per text; the caller logs this once - PLAN-I18N A26)
    try { catalog = JSON.parse(fs.readFileSync(path.join(distDir, 'i18n', code + '.json'), 'utf8')); if (!catalog || typeof catalog !== 'object') throw new Error('not a catalog'); }
    catch (e) { problem = 'i18n: the ' + code + ' catalog could not be read (' + (e.code || e.message) + '), running in English'; catalog = null; I.setLang('en', null); return 'en'; }
  }
  I.setLang(code, catalog);
  return code;
}

module.exports = {
  init,
  pick,
  /** why the language asked for could not be used this run ('' when it could) */
  problem: () => problem,
  lang: () => I.lang(),
  dir: () => I.dir(),
  /** the catalog of this run's language (null: English or a pseudo-language) - handed to the window */
  catalog: () => catalog,
  t: (s, v) => I.t(s, v),
  tc: (c, s, v) => I.tc(c, s, v),
  tn: (n, one, other, v) => I.tn(n, one, other, v),
  /** the direction isolates of a right-to-left text taken out: for what leaves the app (PLAN-I18N A25) */
  plain: (s) => String(s ?? '').replace(/[\u2066-\u2069]/g, ''),
};
