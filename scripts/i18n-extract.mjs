// Interface texts (docs/PLAN-I18N.md 2.1): walks the code with the TypeScript parser and finds
//  - the keys: every t('...'), tc('ctx', '...'), tn(n, 'one', 'other') and <T k="..."> -> src/i18n/keys.json
//  - the bare texts: a literal that looks like words people read and does not go through them
//    (JSX text, title= / placeholder= / label=..., toasts, messages, thrown errors) - counted per
//    file against the ratchet src/i18n/bare.json, which may only go down (to 0)
//  - every literal with letters (for the English-unchanged guard, src/i18n/english-0.14.3.json)
//
//   node scripts/i18n-extract.mjs            writes keys.json, prints the bare counts per file
//   node scripts/i18n-extract.mjs --ratchet  also writes bare.json (after wrapping: counts went down)
//   node scripts/i18n-extract.mjs --list F   prints the bare texts of the files matching F
//   node scripts/i18n-extract.mjs --baseline writes english-0.14.3.json (once, on 0.14.3's code)
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const ts = require(join(ROOT, 'node_modules', 'typescript'));

/** the files whose texts people read */
export function sourceFiles(root = ROOT) {
  const files = [];
  const walk = (d, re, skip) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name);
      if (f.isDirectory()) { if (!skip || !skip.test(p)) walk(p, re, skip); } else if (re.test(f.name)) files.push(p);
    }
  };
  walk(join(root, 'src', 'ui'), /\.(tsx?|mjs)$/);
  walk(join(root, 'src', 'engine'), /\.(tsx?|mjs)$/, /vendor/);
  walk(join(root, 'electron'), /^[^.]+\.cjs$/, /engines/);
  return files.map((f) => relative(root, f).replace(/\\/g, '/')).sort();
}

const UI_ATTR = /^(title|placeholder|aria-label|label|alt|sub|hint|text|message|detail|tip|caption|name|okLabel|cancelLabel|ok|heading|desc|note|empty)$/;
const SKIP_ATTR = /^(className|class|style|key|id|type|role|data-.*|href|src|viewBox|d|fill|stroke|n|icon|ic|kind|value|htmlFor|accept|autoComplete|inputMode|target|rel|method|name_|ctx)$/;
const LOGCALL = /(^|\.)(log|warn|debug|info|trace|logLine|dbg|mark|time|timeEnd)$|^console\./;
const twoWords = /[A-Za-z][A-Za-z'’]+[ ,.:;…–-]+[A-Za-z][A-Za-z'’]+/;
const oneCap = /^[A-Z][a-z]{2,}[a-z…:.!?]*$/;
const codeLike = /^[.#<\[{(/\\]|[{};=<>]|\bpx\b|^\s*$|^[a-z0-9_./:-]+$|^[A-Z0-9_]+$|^(application|image|text)\/|^[a-z-]+( [a-z0-9-]+)+$|\\[dws]|^https?:|^[\w-]+\.(ttf|otf|ttc|TTF|OTF|TTC)$/;
/** the calls that translate: which arguments are the English texts */
const TCALLS = { t: [0], tc: [1], tn: [1, 2], nt: [0] };
/** the names a file took from the i18n module (import { t } from '../i18n'; const { t } = require('./i18n.cjs')) */
let imported = new Set();
const importsOf = (sf) => {
  const out = new Set();
  const see = (n) => {
    if (ts.isImportDeclaration(n) && /i18n/.test(n.moduleSpecifier.text) && n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings)) {
      for (const e of n.importClause.namedBindings.elements) if (TCALLS[(e.propertyName || e.name).text]) out.add(e.name.text);
    }
    if (ts.isVariableDeclaration(n) && n.initializer && /require\(['"][./]*i18n(\.cjs)?['"]\)/.test(n.initializer.getText()) && ts.isObjectBindingPattern(n.name)) {
      for (const e of n.name.elements) if (TCALLS[(e.propertyName || e.name).getText()]) out.add(e.name.getText());
    }
    ts.forEachChild(n, see);
  };
  see(sf);
  return out;
};
const tcall = (n) => {
  if (!ts.isCallExpression(n)) return null;
  const e = n.expression;
  const name = ts.isIdentifier(e) ? (imported.has(e.text) ? e.text : '') : ts.isPropertyAccessExpression(e) && e.expression.getText() === 'i18n' ? e.name.text : '';
  return TCALLS[name] ? name : null;
};
const norm = (s) => s.replace(/\s+/g, ' ').trim();
/** a text with its value names taken out ({name} and ${expr} both -> {}), for comparing wordings */
export const shape = (s) => norm(s).replace(/\{\w*\}/g, '{}');

export function extract(root = ROOT, only = null) {
  const keys = new Map();
  const bare = {};
  const all = new Set();
  const bad = [];
  for (const rel of sourceFiles(root)) {
    if (only && !only.test(rel)) continue;
    const src = readFileSync(join(root, rel), 'utf8');
    const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : rel.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS;
    const sf = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, kind);
    imported = importsOf(sf);
    // (in the engines a single capitalised word is a PDF name - /Root, /Annots - not a text)
    const engine = rel.startsWith('src/engine/');
    const list = [];
    const line = (node) => sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const key = (k, ctx, one, node) => {
      const id = (ctx ? ctx + '␟' : '') + k;
      const e = keys.get(id) || { k, ...(ctx ? { ctx } : {}), ...(one !== undefined ? { one } : {}), vars: [...new Set((k + ' ' + (one || '')).match(/\{\w+\}/g) || [])].map((v) => v.slice(1, -1)).sort(), at: [] };
      if (!e.at.includes(rel)) e.at.push(rel);
      keys.set(id, e);
      void node;
    };
    const ctx = (node) => {
      let n = node.parent, res = '';
      while (n) {
        if (ts.isJsxAttribute(n)) {
          const nm = n.name.getText();
          const tag = n.parent?.parent?.tagName?.getText?.();
          if (tag === 'T' && nm === 'k') return 'wrapped';
          if (SKIP_ATTR.test(nm)) return 'skip';
          if (UI_ATTR.test(nm)) res = res || 'attr';
          return res || 'jsxattr';
        }
        if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isLiteralTypeNode(n) || ts.isTypeNode?.(n)) return 'skip';
        if (ts.isCallExpression(n)) {
          const tn = tcall(n);
          if (tn) return TCALLS[tn].some((i) => n.arguments[i] === node) ? 'wrapped' : (tn === 'tc' && n.arguments[0] === node ? 'skip' : res);
          const callee = n.expression.getText();
          if (callee === 'require' || callee === 'import') return 'skip';
          if (LOGCALL.test(callee)) return 'log';
          if (/^(querySelector(All)?|closest|matches|getElementById|addEventListener|removeEventListener|setAttribute|getAttribute|test|match|replace|split|startsWith|endsWith|includes|indexOf|createElement|invoke|send|on|once|handle|postMessage|getContext|join)$/.test(callee.split('.').pop())) {
            if (n.arguments.length && n.arguments[0] === node) return 'skip';
          }
        }
        if (ts.isNewExpression(n) && /Error$/.test(n.expression.getText())) return 'error';
        if (ts.isBinaryExpression(n) && /^(===|!==|==|!=)$/.test(n.operatorToken.getText()) && (n.left === node || n.right === node)) return 'skip';
        if (ts.isCaseClause(n) && n.expression === node) return 'skip';
        if (ts.isElementAccessExpression(n) && n.argumentExpression === node) return 'skip';
        if (ts.isPropertyAssignment(n) && n.name === node) return 'skip';
        if (ts.isPropertyAssignment(n) && n.initializer === node) { const nm = n.name.getText().replace(/['"]/g, ''); if (UI_ATTR.test(nm) || /^(buttons|label|sublabel|toolTip|checkboxLabel|buttonLabel)$/.test(nm)) res = 'attr'; }
        if (ts.isFunctionLike(n) || ts.isSourceFile(n)) break;
        n = n.parent;
      }
      return res;
    };
    const visit = (node) => {
      if (ts.isCallExpression(node) && tcall(node)) {
        const tn = tcall(node);
        const a = node.arguments;
        const lit = (x) => x && (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x));
        if (tn === 't' || tn === 'nt') { if (lit(a[0])) key(a[0].text, '', undefined, node); else bad.push(`${rel}:${line(node)} t() of something not a plain text`); }
        if (tn === 'tc') { if (lit(a[0]) && lit(a[1])) key(a[1].text, a[0].text, undefined, node); else bad.push(`${rel}:${line(node)} tc() of something not a plain text`); }
        if (tn === 'tn') { if (lit(a[1]) && lit(a[2])) key(a[2].text, '', a[1].text, node); else bad.push(`${rel}:${line(node)} tn() of something not a plain text`); }
      }
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
        if (node.tagName.getText() === 'T') {
          const at = (nm) => node.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === nm);
          const k = at('k'), c = at('ctx');
          const val = (p) => (p?.initializer && ts.isStringLiteral(p.initializer) ? p.initializer.text : null);
          if (val(k) !== null) key(val(k), val(c) || '', undefined, node); else bad.push(`${rel}:${line(node)} <T> with no plain k=`);
        }
      }
      if (ts.isJsxText(node)) {
        const t = norm(node.text);
        if (/[A-Za-z]{2,}/.test(t)) { all.add(shape(t)); list.push({ line: line(node), cat: 'jsxText', text: t }); }
      } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
        const isTpl = ts.isTemplateExpression(node);
        const text = isTpl ? node.head.text + node.templateSpans.map((s) => '{}' + s.literal.text).join('') : node.text;
        if (/[A-Za-z]/.test(text) && text.length < 2000) all.add(shape(text));
        const k = ctx(node);
        if (k !== 'skip' && k !== 'wrapped' && k !== 'log' && /[A-Za-z]{2,}/.test(text)) {
          const natural = twoWords.test(text) && !codeLike.test(isTpl ? text.replace(/\{\}/g, 'x') : text);
          let cat = '';
          if (k === 'error') { if (natural || oneCap.test(text)) cat = 'error'; }
          else if (natural) cat = isTpl ? 'template' : (k === 'attr' ? 'attr' : 'sentence');
          else if (!engine && (oneCap.test(text) || (k === 'attr' && /^[A-Z]/.test(text) && !codeLike.test(text)))) cat = 'word';
          if (cat) list.push({ line: line(node), cat, text: norm(text) });
        }
        if (isTpl) { node.templateSpans.forEach((s) => visit(s.expression)); return; }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    bare[rel] = list;
  }
  return { keys: [...keys.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, v]) => v), bare, all, bad };
}

/** texts that look like words but stay as they are (key names, PDF names, product names):
 *  src/i18n/allow.json and allow-<task>.json (one per task, so tasks side by side never share one) */
export function allowList(root = ROOT) {
  const out = new Set();
  for (const f of readdirSync(join(root, 'src', 'i18n'))) if (/^allow(-[\w-]+)?\.json$/.test(f)) for (const s of JSON.parse(readFileSync(join(root, 'src', 'i18n', f), 'utf8'))) out.add(s);
  return out;
}
/** the reviewed rewrites (src/i18n/rewrites.json and rewrites-<task>.json): { removed, added } */
export function rewrites(root = ROOT) {
  const out = { removed: [], added: [] };
  for (const f of readdirSync(join(root, 'src', 'i18n'))) {
    if (!/^rewrites(-[\w-]+)?\.json$/.test(f)) continue;
    const r = JSON.parse(readFileSync(join(root, 'src', 'i18n', f), 'utf8'));
    out.removed.push(...(r.removed || []));
    out.added.push(...(r.added || []));
  }
  return out;
}
/** bare texts per file, the allow-list taken out */
export function bareCounts(x, root = ROOT) {
  const allow = allowList(root);
  const out = {};
  for (const [f, list] of Object.entries(x.bare)) {
    const n = list.filter((b) => !allow.has(b.text)).length;
    if (n) out[f] = n;
  }
  return out;
}

/** docs/i18n/GLOSSARY.md: the readable copy of src/i18n/glossary.json (written by --glossary) */
export function glossaryMd(root = ROOT) {
  const g = JSON.parse(readFileSync(join(root, 'src', 'i18n', 'glossary.json'), 'utf8'));
  const cell = (s) => String(s || '').replace(/\|/g, '\\|');
  const side = (x) => cell(x.use) + (x.avoid?.length ? ` (not: ${x.avoid.map(cell).join(', ')})` : '');
  const rows = g.terms.map((x) => `| ${cell(x.en)} | ${cell(x.means)} | ${side(x.ar)} | ${side(x.ml)} | ${side(x.ru)} |`);
  return `# Glossary - Arabic, Malayalam, Russian\n\nGenerated from \`src/i18n/glossary.json\` by \`node scripts/i18n-extract.mjs --glossary\` - edit the JSON, not this file.\n\n${g.note}\n\n${g.terms.length} terms.\n\n| English | Meaning | Arabic | Malayalam (beta) | Russian (beta) |\n|---|---|---|---|---|\n${rows.join('\n')}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--glossary')) {
    mkdirSync(join(ROOT, 'docs', 'i18n'), { recursive: true });
    writeFileSync(join(ROOT, 'docs', 'i18n', 'GLOSSARY.md'), glossaryMd());
    console.log('docs/i18n/GLOSSARY.md written');
    process.exit(0);
  }
  const x = extract();
  const counts = bareCounts(x);
  const listIx = process.argv.indexOf('--list');
  if (listIx > 0) {
    const re = new RegExp(process.argv[listIx + 1]);
    const allow = allowList();
    for (const [f, list] of Object.entries(x.bare)) if (re.test(f)) for (const b of list) if (!allow.has(b.text)) console.log(`${f}:${b.line}\t${b.cat}\t${b.text.slice(0, 160)}`);
    process.exit(0);
  }
  writeFileSync(join(ROOT, 'src', 'i18n', 'keys.json'), JSON.stringify(x.keys, null, 1) + '\n');
  if (process.argv.includes('--ratchet')) writeFileSync(join(ROOT, 'src', 'i18n', 'bare.json'), JSON.stringify(counts, null, 1) + '\n');
  if (process.argv.includes('--baseline')) {
    // ui: the texts people read at 0.14.3 (each must still be there, or be a reviewed rewrite);
    // all: every literal with letters then (a key's wording must be one of them, or a reviewed rewrite)
    const ui = [...new Set(Object.values(x.bare).flat().map((b) => shape(b.text)))].sort();
    const lines = (a) => a.map((s) => JSON.stringify(s)).join(',\n');
    writeFileSync(join(ROOT, 'src', 'i18n', 'english-0.14.3.json'), `{"ui": [\n${lines(ui)}\n],\n"all": [\n${lines([...x.all].sort())}\n]}\n`);
  }
  const sum = (re) => Object.entries(counts).filter(([f]) => re.test(f)).reduce((a, [, n]) => a + n, 0);
  for (const [f, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(5) + '  ' + f);
  console.log(`bare: src/ui ${sum(/^src\/ui/)}, src/engine ${sum(/^src\/engine/)}, electron ${sum(/^electron/)}; keys ${x.keys.length}`);
  for (const b of x.bad) console.log('BAD ' + b);
}
