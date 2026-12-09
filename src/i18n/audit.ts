// The layout checker (PLAN-I18N 2.7): window.__i18nAudit() lists, for what is on screen, words that
// would be hidden in a longer language - text cut off, an ellipsis on interface text, a control
// outside its dialog or the window, two controls on top of each other; in the pseudo-languages a
// text without brackets (a string that was missed); right to left, named parts on the wrong side, the
// page mirrored and a page range seen backwards ("10-2" for "2-10"); every value (a date, a number
// with its unit, a scale, a file name with its ending) with its letters in another order than written
// ("order"); interface text under 3 to 1 against what is behind it ("contrast"); a file's name not all
// on screen in its row ("name hidden", PLAN-I18N D5). Used by tests/e2e-i18n-layout.mjs; it changes nothing on screen.
import { isPseudo, dir } from './index';

export interface Finding { kind: 'cut' | 'ellipsis' | 'outside' | 'overlap' | 'unbracketed' | 'side' | 'mirrored' | 'spill' | 'ribbon' | 'error' | 'hintcut' | 'font' | 'order' | 'contrast' | 'name hidden'; text: string; where: string }
export interface AuditOpts {
  /** checked inside this element only (a dialog); default the whole window */
  root?: string;
  /** texts that may stay unbracketed in the pseudo-languages (regex sources: key names, units...) */
  allow?: string[];
  /** right to left: parts that must sit on one side - { sel, side } */
  sides?: { sel: string; side: 'left' | 'right' }[];
  /** parts that must stay left to right (the page) */
  ltr?: string[];
  /** the ribbon must show its labels here (1920 wide at 100 %, PLAN-I18N 2.7): stepped down to icons only is a finding */
  ribbonLabels?: boolean;
}

/** user data (file names, comments, a table read off the page, an AI answer), the page, the release
 *  notes (their own per-language files, A21) and the licence texts (they stay as written): their
 *  text is not the interface's */
const SKIP = '.pg, .viewer canvas, input, textarea, [contenteditable="true"], [data-user], svg, .nm, .nm + .pt, .pname, .crumb, .fn, .cm-text, .cm-main .faint, .tprev, .tblwrap, .whatsnew, pre.licences, script, style';
const CONTROL = 'button, input, select, textarea, a[href], [role="button"], label.check';

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
}
function where(el: Element): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
    const c = typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    parts.unshift(e.tagName.toLowerCase() + c);
  }
  return parts.join(' > ');
}
const ownText = (el: Element) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent || '').join('').replace(/\s+/g, ' ').trim();
function textRect(el: Element): DOMRect | null {
  const r = document.createRange();
  let box: DOMRect | null = null;
  for (const n of el.childNodes) {
    if (n.nodeType !== 3 || !(n.textContent || '').trim()) continue;
    r.selectNodeContents(n);
    const b = r.getBoundingClientRect();
    if (b.width < 1) continue;
    box = box ? new DOMRect(Math.min(box.left, b.left), Math.min(box.top, b.top), Math.max(box.right, b.right) - Math.min(box.left, b.left), Math.max(box.bottom, b.bottom) - Math.min(box.top, b.top)) : b;
  }
  return box;
}
/** a range or a list of ranges in a text ("2-10", "1-3, 5"), direction marks between its signs or not */
const RANGE = /\d+(?:[\u2066-\u2069]*(?:[-\u2013\u2014]|, ?)[\u2066-\u2069]*\d+)+/g;
/** the ranges of a text that are seen backwards: a number stands right of the next one on the same line */
function backwards(nodes: Node[]): string[] {
  const all = nodes.map((n) => n.textContent || '');
  const s = all.join('');
  const out: string[] = [];
  const at = (i: number): [Node, number] => { let k = 0; while (k < all.length - 1 && i >= all[k].length) i -= all[k++].length; return [nodes[k], i]; };
  const box = (i: number) => { const r = document.createRange(); const [n, o] = at(i); r.setStart(n, o); r.setEnd(n, o + 1); return r.getBoundingClientRect(); };
  for (const m of s.matchAll(RANGE)) {
    if (!/[-\u2013\u2014]/.test(m[0])) continue; // (numbers with commas only: not a range)
    const first = [...m[0].matchAll(/\d+/g)].map((x) => box(m.index + x.index));
    if (first.some((b, i) => i > 0 && Math.abs(b.top - first[i - 1].top) < b.height / 2 && b.left <= first[i - 1].left)) out.push(m[0]);
  }
  return out;
}
/** the same for a text shown by a box (what is typed in it, or its example): drawn once beside, as the box draws it */
function backwardsIn(text: string, like: Element, direction: string): string[] {
  const d = document.createElement('div');
  d.textContent = text;
  d.style.cssText = `position:fixed;top:0;left:0;visibility:hidden;white-space:pre;direction:${direction};font:${getComputedStyle(like).font}`;
  document.body.append(d);
  try { return backwards([...d.childNodes]); } finally { d.remove(); }
}
const clips = (cs: CSSStyleDeclaration) => /hidden|clip/.test(cs.overflowX + cs.overflowY);

// ---- values in their own order (PLAN-I18N D5, H7): what a value is written as, its letters must stand left to right
const UNIT = String.raw`(?:mm²?|cm²?|m[²³]?|km|ft|in|KB|MB|GB|px|pt|dpi|%|°)`;
const VALUE = new RegExp([
  String.raw`\d{1,4}[/.]\d{1,2}[/.]\d{1,4}(?:[,،]? ?\d{1,2}:\d{2}(?::\d{2})?(?: ?[AP]M)?)?`, // a date, with its time (a version too)
  String.raw`\d{1,2}:\d{2}(?::\d{2})?`, // a time
  String.raw`(?<![\w.:])\d+(?:\.\d+)?:\d+(?:\.\d+)?(?![\w:])`, // a scale: 1:50
  String.raw`(?:\d+ )?\d[\d/]*["']? ?= ?\d[\d/'"-]*`, // an imperial scale: 1/4" = 1'-0"
  String.raw`\d[\d.,]*[  ]?${UNIT}(?![\p{L}\d])`, // a number with its unit
  String.raw`[\w()-]+(?:[ .,&+-][\w()-]+)*\.(?:pdf|png|jpe?g|tiff?|docx?|xlsx?|csv|txt|json|zip)(?![\p{L}\d])`, // a file name with its ending
].join('|'), 'giu');
const MARK = /[⁦-⁩‎‏؜\s]/u;
/** the values of the text of an element (all of it, nested elements too) whose letters are not left to right on screen */
const boxes = new Map<Text, Element | null>();
function valueOrder(el: Element, add: (text: string) => void, only?: Element) {
  const text = el.textContent || '';
  if (!/[\d.]/.test(text) || text.length > 4000) return;
  const nodes: Text[] = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && !n.parentElement.closest('script, style, svg, option') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  for (let n = w.nextNode(); n; n = w.nextNode()) nodes.push(n as Text);
  // (the texts of two boxes - cells, buttons, flex items - are two values, not one: a line break between)
  const box = (n: Text) => {
    if (boxes.has(n)) return boxes.get(n)!;
    let b: Element | null = null;
    for (let e = n.parentElement; e && !b; e = e.parentElement) { const d = getComputedStyle(e).display; if (d !== 'inline' && d !== 'contents') b = e; }
    boxes.set(n, b);
    return b;
  };
  const starts: number[] = [];
  let s = '';
  nodes.forEach((n, k) => { if (k && box(nodes[k - 1]) !== box(n)) s += '\n'; starts.push(s.length); s += n.data; });
  if (!/[\d.]/.test(s)) return;
  const at = (i: number): [Text, number] => { let k = nodes.length - 1; while (k > 0 && starts[k] > i) k--; return [nodes[k], i - starts[k]]; };
  // (direction marks are not part of a value: the text they stand in is read without them, each letter keeps its place)
  const keep: number[] = [];
  let clean = '';
  for (let i = 0; i < s.length; i++) if (!/[⁦-⁩‎‏؜]/.test(s[i])) { keep.push(i); clean += s[i]; }
  const r = document.createRange();
  for (const m0 of clean.matchAll(VALUE)) {
    const first = keep[m0.index], last = keep[m0.index + m0[0].length - 1];
    const m = { index: first, 0: s.slice(first, last + 1) };
    const [a, ao] = at(first), [b, bo] = at(last);
    // (reported at the smallest element that holds the whole value, once)
    r.setStart(a, ao); r.setEnd(b, bo + 1);
    const top = r.commonAncestorContainer;
    if ((top.nodeType === 3 ? top.parentElement : (top as Element)) !== (only || el)) continue;
    const boxes: { c: string; b: DOMRect }[] = [];
    for (let i = m.index; i < m.index + m[0].length; i++) {
      if (MARK.test(s[i])) continue;
      const [nd, off] = at(i);
      r.setStart(nd, off); r.setEnd(nd, off + 1);
      const bb = r.getBoundingClientRect();
      if (bb.width >= 0.5) boxes.push({ c: s[i], b: bb });
    }
    let bad = false;
    for (let i = 1; i < boxes.length; i++) {
      const p = boxes[i - 1].b, q = boxes[i].b;
      if (Math.abs(q.top - p.top) < q.height / 2 && q.left < p.left - 0.5) bad = true;
    }
    if (bad) {
      // (the letters as they stand on screen, left to right, one line)
      const seen = [...boxes].sort((x, y) => Math.round(x.b.top / 4) - Math.round(y.b.top / 4) || x.b.left - y.b.left).map((x) => x.c).join('');
      add(`${m0[0]} is seen as ${seen}`);
    }
  }
}
/** the same for a text that is not on screen but shown by a box or a tooltip: drawn once beside, as it would be */
function valueOrderIn(text: string, like: Element, direction: string): string[] {
  const d = document.createElement('div');
  d.textContent = text;
  d.style.cssText = `position:fixed;top:0;left:0;visibility:hidden;white-space:pre;direction:${direction};font:${getComputedStyle(like).font}`;
  document.body.append(d);
  const out: string[] = [];
  try { valueOrder(d, (x) => out.push(x)); } finally { d.remove(); }
  return out;
}

// ---- contrast: the text against what is behind it
type RGB = [number, number, number];
let pen: CanvasRenderingContext2D | null = null;
const colours = new Map<string, [number, number, number, number]>();
function rgba(c: string): [number, number, number, number] {
  const known = colours.get(c);
  if (known) return known.slice() as [number, number, number, number];
  const got = rgbaOf(c);
  colours.set(c, got);
  return got.slice() as [number, number, number, number];
}
function rgbaOf(c: string): [number, number, number, number] {
  let m = /^rgba?\(([^)]+)\)$/.exec(c);
  if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? parseFloat(x) / 100 : Number(x))); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
  m = /^color\(srgb ([^ ]+) ([^ ]+) ([^ /]+)(?: \/ ([^ )]+))?\)$/.exec(c);
  if (m) return [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255, m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4])];
  pen ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!pen) return [0, 0, 0, 1];
  pen.clearRect(0, 0, 1, 1);
  pen.fillStyle = c;
  pen.fillRect(0, 0, 1, 1);
  const d = pen.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2], d[3] / 255];
}
const over = (t: [number, number, number, number], b: RGB): RGB => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3])) as RGB;
const lum = (c: RGB) => { const f = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
/** what is behind an element's text: its own and its parents' background colours laid one over the other; null where it is a picture or a gradient */
function behind(el: Element): RGB | null {
  const layers: [number, number, number, number][] = [];
  for (let e: Element | null = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.backgroundImage !== 'none') return null;
    const c = rgba(cs.backgroundColor);
    if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
  }
  let base: RGB = [255, 255, 255];
  for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
  return base;
}
/** the contrast of an element's own text against what is behind it (1 to 21); null where it cannot be told */
function contrastOf(el: Element): number | null {
  const bg = behind(el);
  if (!bg) return null;
  const cs = getComputedStyle(el);
  const fill = rgba((cs as unknown as { webkitTextFillColor?: string }).webkitTextFillColor || cs.color);
  let op = 1;
  for (let e: Element | null = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
  fill[3] *= op;
  if (fill[3] < 0.05) return null;
  const fg = over(fill, bg);
  const [a, b] = [lum(fg), lum(bg)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
/** the part of a file's name that is not inside every box that clips it (horizontally), as text; '' where all of it is in sight */
function hiddenName(el: Element): string {
  const text = el.textContent || '';
  const title = el.getAttribute('title') || '';
  const base = (title || text.split(' · ')[0]).split(/[\\/]/).pop()!.trim();
  const from = text.indexOf(base);
  if (!base || from < 0) return '';
  let lo = 0, hi = window.innerWidth;
  for (let a: Element | null = el; a && a !== document.documentElement; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (cs.overflowX === 'visible') continue;
    const r = a.getBoundingClientRect();
    lo = Math.max(lo, r.left); hi = Math.min(hi, r.right);
  }
  const nodes: Text[] = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) nodes.push(n as Text);
  let hidden = '';
  const r = document.createRange();
  let pos = 0;
  for (const n of nodes) {
    for (let k = 0; k < n.data.length; k++, pos++) {
      if (pos < from || pos >= from + base.length || /\s/.test(n.data[k])) continue;
      r.setStart(n, k); r.setEnd(n, k + 1);
      const b = r.getBoundingClientRect();
      if (b.left < lo - 1 || b.right > hi + 1) hidden += n.data[k];
    }
  }
  return hidden ? base : '';
}

export function audit(o: AuditOpts = {}): Finding[] {
  const out: Finding[] = [];
  boxes.clear();
  const seen = new Set<string>();
  const add = (f: Finding) => { const k = f.kind + '|' + f.where + '|' + f.text; if (!seen.has(k)) { seen.add(k); out.push(f); } };
  // (a screen whose part is not on screen did not open: an error, never a pass over the whole window)
  const found = o.root ? document.querySelector(o.root) : document.body;
  if (!found || !visible(found)) return [{ kind: 'error', text: 'the screen did not open: ' + o.root + ' is not on screen', where: o.root || 'body' }];
  const root = found;
  const allow = (o.allow || []).map((s) => new RegExp(s));
  const W = window.innerWidth, H = window.innerHeight;
  const all = [root, ...root.querySelectorAll('*')].filter((e) => !e.closest(SKIP) && visible(e));
  for (const el of all) {
    const text = ownText(el);
    // ---- words cut off
    if (text && /\p{L}/u.test(text)) {
      const cs = getComputedStyle(el);
      // (Arabic and Malayalam letters need the app's own font in the list: without it a PC that has none
      // shows boxes - the ribbon's tabs had their own list of fonts)
      for (const [re, fam] of [[/[\u0600-\u06ff]/, 'Noto Sans Arabic'], [/[\u0d00-\u0d7f]/, 'Noto Sans Malayalam']] as const) if (re.test(text) && !cs.fontFamily.includes(fam)) add({ kind: 'font', text: fam + ' is not among the fonts of: ' + text, where: where(el) });
      const tr = textRect(el);
      if (cs.textOverflow === 'ellipsis' && (el.scrollWidth > el.clientWidth + 1)) {
        // (allowed on user data - skipped above - and in one named place: the status bar's hint, one
        // line with its whole text in a tooltip; counted there, a finding anywhere else)
        if (el.matches('.statusbar .st')) add({ kind: 'hintcut', text, where: where(el) });
        else add({ kind: 'ellipsis', text, where: where(el) });
      } else if (clips(cs) && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2)) {
        add({ kind: 'cut', text, where: where(el) });
      } else if (tr) {
        for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
          const acs = getComputedStyle(a);
          if (/auto|scroll/.test(acs.overflowX + acs.overflowY)) break;
          if (!clips(acs)) continue;
          const ar = a.getBoundingClientRect();
          if (tr.right > ar.right + 1 || tr.left < ar.left - 1 || tr.bottom > ar.bottom + 2) add({ kind: 'cut', text, where: where(el) });
          break;
        }
        if (tr.right > W + 1 || tr.left < -1) add({ kind: 'outside', text, where: where(el) });
        // a label wider than its own box, spilling over what is next to it without being clipped
        if (cs.display !== 'inline' && cs.display !== 'contents') {
          const r = el.getBoundingClientRect();
          if (tr.right > r.right + 1 || tr.left < r.left - 1 || tr.bottom > r.bottom + 2) add({ kind: 'spill', text, where: where(el) });
        }
      }
    }
    // ---- a missed string: Latin letters outside the brackets of the pseudo-language
    if (isPseudo() && text) {
      // (a value that is itself a pseudo text nests brackets: taken out from the inside)
      let rest = text;
      for (let k = 0; k < 5 && /\[[^[\]]*\]/.test(rest); k++) rest = rest.replace(/\[[^[\]]*\]/g, ' ');
      rest = rest.trim();
      if (/[A-Za-z]{2,}/.test(rest) && !allow.some((re) => re.test(rest))) add({ kind: 'unbracketed', text: rest, where: where(el) });
    }
    if (isPseudo()) for (const a of ['title', 'placeholder', 'aria-label']) {
      const v = el.getAttribute(a);
      if (v && !/^\[/.test(v.trim()) && /[A-Za-z]{2,}/.test(v) && !allow.some((re) => re.test(v))) add({ kind: 'unbracketed', text: `${a}="${v}"`, where: where(el) });
    }
    // ---- a control outside its dialog or the window
    if (el.matches(CONTROL)) {
      const r = el.getBoundingClientRect();
      const box = el.closest('.modal')?.getBoundingClientRect();
      const lim = box || new DOMRect(0, 0, W, H);
      if (r.left < lim.left - 1 || r.right > lim.right + 1 || r.top < lim.top - 1 || r.bottom > lim.bottom + 1) {
        // (inside a scroll box it can be scrolled to)
        let scrolls = false;
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const acs = getComputedStyle(a); if (/auto|scroll/.test(acs.overflowX + acs.overflowY)) { scrolls = true; break; } }
        if (!scrolls) add({ kind: 'outside', text: ownText(el) || el.getAttribute('title') || el.tagName, where: where(el) });
      }
    }
    // ---- two controls / texts side by side on top of each other
    const kids = [...el.children].filter((k) => !k.closest(SKIP) && visible(k) && (k.matches(CONTROL) || ownText(k)) && getComputedStyle(k).position !== 'absolute' && getComputedStyle(k).position !== 'fixed');
    for (let i = 0; i < kids.length; i++) {
      const a = kids[i].getBoundingClientRect();
      for (let j = i + 1; j < kids.length; j++) {
        const b = kids[j].getBoundingClientRect();
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 2 && h > 2) add({ kind: 'overlap', text: (ownText(kids[i]) || kids[i].tagName) + ' / ' + (ownText(kids[j]) || kids[j].tagName), where: where(el) });
      }
    }
  }
  // ---- contrast: interface text (a file's name too) readable against what is behind it, 3 to 1 at least
  // (a page, a picture, a field's own text and a disabled control are not the interface's; text on a picture or a gradient cannot be told)
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!visible(el) || el.closest('.pg, .viewer canvas, input, textarea, [contenteditable="true"], [data-user], svg, script, style, pre.licences, .tblwrap, .tprev, :disabled, [aria-disabled="true"], .dis, .disabled')) continue;
    const text = ownText(el);
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    const c = contrastOf(el);
    if (c !== null && c < 3) add({ kind: 'contrast', text: `${c.toFixed(1)} to 1: ${text.slice(0, 80)}`, where: where(el) });
  }
  // ---- a file's name is all on screen in its row (the folder is cut first)
  for (const el of root.querySelectorAll('.fn, .rec-row b, .rec-file .nm')) {
    if (!visible(el)) continue;
    const base = hiddenName(el);
    if (base) add({ kind: 'name hidden', text: base, where: where(el) });
  }
  // ---- the ribbon shows its labels where there is room for them (1920 wide, 100 %)
  if (o.ribbonLabels && document.querySelector('.ribbon.fit4')) add({ kind: 'ribbon', text: 'the ribbon is down to icons only', where: '.ribbon' });
  // ---- right to left: named parts on their side; the page never mirrored; a page range never backwards
  if (dir() === 'rtl') {
    // (the release notes too: their texts are the app's; what is typed in a box, and its example, as it is shown)
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!visible(el)) continue;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        if (/^(text|search|)$/.test(el.getAttribute('type') || '') && !el.closest('.pg, [data-user]')) for (const x of backwardsIn(el.value || el.placeholder, el, getComputedStyle(el).direction)) add({ kind: 'order', text: x + ' in the box: ' + (el.value || el.placeholder), where: where(el) });
      } else if (!el.closest(SKIP) || el.closest('.whatsnew')) {
        const nodes = [...el.childNodes].flatMap((n) => (n.nodeType === 3 ? [n] : n.nodeName === 'BDI' ? [...n.childNodes].filter((x) => x.nodeType === 3) : []));
        if (nodes.length) for (const x of backwards(nodes)) add({ kind: 'order', text: x + ' in: ' + nodes.map((n) => n.textContent).join('').trim().slice(0, 160), where: where(el) });
      }
      const tip = el.getAttribute('title');
      if (tip && !el.closest(SKIP)) for (const x of backwardsIn(tip, el, 'rtl')) add({ kind: 'order', text: x + ' in the tooltip: ' + tip.slice(0, 160), where: where(el) });
      if (tip && !el.closest(SKIP)) for (const x of valueOrderIn(tip, el, 'rtl')) add({ kind: 'order', text: x + ' in the tooltip: ' + tip.slice(0, 160), where: where(el) });
      // every value, all of its letters left to right as written: a date, a number with its unit, a scale, a file name with its ending
      // (the names of files and the lines of comments are looked at too - only what a person typed, and the page, are not)
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.closest('.pg, .viewer canvas, [data-user], [contenteditable="true"], svg, script, style, .cm-text, .tblwrap, .tprev, pre.licences')) valueOrder(el, (x) => add({ kind: 'order', text: x, where: where(el) }));
    }
    for (const s of o.sides || []) {
      const el = document.querySelector(s.sel);
      if (!el || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      const mid = (r.left + r.right) / 2;
      if ((s.side === 'right') !== (mid > W / 2)) add({ kind: 'side', text: s.sel + ' should be on the ' + s.side, where: s.sel });
    }
  }
  for (const sel of o.ltr || []) {
    for (const el of document.querySelectorAll(sel)) if (getComputedStyle(el).direction !== 'ltr') add({ kind: 'mirrored', text: sel + ' runs right to left', where: where(el) });
  }
  return out;
}

if (typeof window !== 'undefined') (window as unknown as { __i18nAudit: typeof audit }).__i18nAudit = audit;
