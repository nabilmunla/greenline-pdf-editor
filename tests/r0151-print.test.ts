// 0.15.1 fixes to printing (three reports from users of 0.15.0 on Windows):
//  P1 "the upload to the printer should be in the background": the Print panel waited on "Sending to
//     the printer…" until Windows said the job was in the printer's queue - ~170 s twice on a network
//     copier, then "the printer hasn't confirmed the job". The panel now closes once the print file is
//     made; the hand-over runs in the background with a note; the same print can't start twice.
//  P2 "the dialog keeps showing the settings of the printer used before": one paper / sides / colour
//     for every printer, never the printer's own papers or defaults. Now each printer's capabilities
//     and defaults (read from Windows), and what was chosen for that printer, kept per printer.
//  P3 "Enter doesn't print": Enter is now the panel's default button, except where Enter means
//     something else (a button, a dropdown list, a number box with a bad number).
//
// No DOM in the tests (as for the other print tests): the logic is in small modules driven here
// with stand-ins - two printers of different capabilities and defaults - plus the wiring read from
// the sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const dlg = () => src('src/ui/PrintDlg.tsx');
/** the body of `const go = async` in PrintDlg */
const goFn = () => { const s = dlg(); const a = s.indexOf('const go = async'); return s.slice(a, s.indexOf('\n  };\n', a)); };
const load = async <T>(m: string): Promise<T> => {
  try { return (await import(m)) as T; } catch (e) { assert.fail(`${m} is missing (${(e as Error).message.split('\n')[0]})`); }
};

// ------------------------------------------------------------------------------------------ P1
type Jobs = typeof import('../src/ui/printjobs');

test('P1: the panel closes once the print file is made - it no longer waits for the printer', () => {
  const go = goFn();
  assert.ok(go.length > 100, 'go() found');
  // (the only wait for the printer is inside the background job given to handOff)
  assert.ok(go.includes('handOff(') && !go.slice(0, go.indexOf('handOff(')).includes('gcc.printRun('), 'the hand-over to the printer is not awaited by the panel');
  assert.match(go, /handOff\(/, 'the hand-over goes to the background (printjobs.handOff)');
  assert.ok(go.indexOf('p.close()') > go.indexOf('handOff('), 'the panel closes after starting the hand-over');
  assert.match(go, /handoffRunning\(/, 'a print still being handed over is not started again');
});

test('P1: the hand-over runs in the background with a note; the same print cannot start twice', async () => {
  const J = await load<Jobs>('../src/ui/printjobs');
  const notes: { id: number; text: string; kind?: string }[] = [];
  const ended: [number, string | undefined, string | undefined][] = [];
  let seq = 0;
  const ui = {
    toast: (text: string, kind?: string) => { notes.push({ id: ++seq, text, kind }); return seq; },
    endToast: (id: number, text?: string, kind?: string) => { ended.push([id, text, kind]); },
  };
  const texts = { busy: 'Sending to the printer…', done: '8 pages sent to Copier.', failed: (r: string) => `Printing failed: ${r}.` };
  let answer!: (r: { ok: boolean; reason: string }) => void;
  let calls = 0;
  const run = () => { calls++; return new Promise<{ ok: boolean; reason: string }>((r) => { answer = r; }); };
  const key = 'doc1|copier|1-8';

  const t0 = Date.now();
  assert.equal(J.handOff(key, run, ui, texts), true, 'started');
  assert.ok(Date.now() - t0 < 50, 'handOff returns at once (the printer has not answered)');
  assert.deepEqual(notes, [{ id: 1, text: 'Sending to the printer…', kind: 'busy' }], 'a busy note in the corner');
  assert.equal(J.handoffRunning(key), true);
  // a second Print of the same print while it goes: refused, nothing sent
  assert.equal(J.handOff(key, run, ui, texts), false, 'the same print is not started again');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 1, 'one job only');
  // (another print meanwhile is fine)
  assert.equal(J.handOff('doc1|hp|1', () => Promise.resolve({ ok: true, reason: '' }), ui, { ...texts, done: '1 page sent to HP.' }), true);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(ended.find((e) => e[0] === 2), [2, '1 page sent to HP.', 'ok'], 'done: the note says so');

  // the copier never confirms: main's answer after its limit is the message of 0.15.0
  const late = "the printer hasn't confirmed the job - look at its print queue in Windows before printing again";
  answer({ ok: false, reason: late });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(ended.find((e) => e[0] === 1), [1, undefined, undefined], 'the busy note goes');
  const err = notes.find((n) => n.kind === 'err');
  assert.equal(err?.text, `Printing failed: ${late}.`, 'the same message as before, now as a note');
  assert.equal(J.handoffRunning(key), false, 'over: the same print can be sent again');
  assert.equal(J.handOff(key, () => Promise.resolve({ ok: false, reason: 'cancelled' }), ui, texts), true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(notes.filter((n) => n.kind === 'err').length, 1, 'cancelled in Windows\' dialog: nothing to say');
});

test('P1: without the app\'s endToast no busy note is left behind for good', async () => {
  const J = await load<Jobs>('../src/ui/printjobs');
  const kinds: (string | undefined)[] = [];
  const ui = { toast: (_t: string, kind?: string) => { kinds.push(kind); return kinds.length; } };
  assert.ok(J.handOff('k-noend', () => Promise.resolve({ ok: true, reason: '' }), ui, { busy: 'b', done: 'd', failed: (r) => r }));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(kinds, ['info', 'ok']);
});

test('P1: the app passes endToast to the Print panel (Dialogs, PrintDlg)', () => {
  assert.match(src('src/ui/Dialogs.tsx'), /<PrintDlg [^\n]*endToast=\{p\.endToast\}/, 'Dialogs hands it on');
  assert.match(dlg(), /endToast\?\(id: number/, 'PrintDlg takes it');
});

// ------------------------------------------------------------------------------------------ P2
type Caps = typeof import('../src/ui/printcaps');
const MM = 72 / 25.4;
const sz = (name: string, wmm: number, hmm: number) => ({ name, w: wmm * MM, h: hmm * MM });
/** a small HP office printer: A4 / Letter / A5 / Legal, two-sided, colour; its defaults Letter, one-sided, colour */
const HP = {
  papers: [sz('Letter', 215.9, 279.4), sz('A4', 210, 297), sz('A5', 148, 210), sz('Legal', 215.9, 355.6), sz('Envelope #10', 104.8, 241.3)],
  paper: sz('Letter', 215.9, 279.4), trays: ['Printer auto select', 'Manual Feed', 'Tray 1'], tray: 'Printer auto select',
  canDuplex: true, canColor: true, duplex: 'simplex' as const, color: true,
};
/** a network copier (PCL): up to A3, two-sided, colour; its defaults A3, long edge, black & white */
const COPIER = {
  papers: [sz('A4', 210, 297), sz('A3', 297, 420), sz('A5', 148, 210), sz('Tabloid', 279.4, 431.8)],
  paper: sz('A3', 297, 420), trays: ['Auto', 'Tray1', 'Bypass Tray'], tray: 'Auto',
  canDuplex: true, canColor: true, duplex: 'longEdge' as const, color: false,
};
/** a black & white one-sided printer */
const MONO = { papers: [sz('A4', 210, 297)], paper: sz('A4', 210, 297), canDuplex: false, canColor: false, duplex: null, color: null };

test('P2: each printer shows its own papers, sides and colour, and its own defaults', async () => {
  const C = await load<Caps>('../src/ui/printcaps');
  assert.deepEqual(C.viewOf(HP), { papers: ['A4', 'A5', 'Letter', 'Legal'], canDuplex: true, canColor: true });
  assert.deepEqual(C.viewOf(COPIER), { papers: ['A4', 'A3', 'A5', 'Tabloid / Ledger'], canDuplex: true, canColor: true });
  assert.deepEqual(C.viewOf(MONO), { papers: ['A4'], canDuplex: false, canColor: false });
  assert.deepEqual(C.choiceFor(HP, undefined), { paper: 'Letter', duplex: 'simplex', color: true });
  assert.deepEqual(C.choiceFor(COPIER, undefined), { paper: 'A3', duplex: 'longEdge', color: false });
  assert.deepEqual(C.choiceFor(MONO, { paper: 'A3', duplex: 'longEdge', color: true }), { paper: 'A4', duplex: 'simplex', color: false }, 'what it cannot do is never shown');
  // not known (not Windows, or not read): everything offered, the panel's defaults
  assert.equal(C.viewOf(null).papers.length > 5, true);
  assert.deepEqual(C.choiceFor(null, undefined), { paper: 'A4', duplex: 'simplex', color: true });
});

test('P2: printed on the HP with its own choices, then the copier picked: the copier\'s settings, not the HP\'s', async () => {
  const C = await load<Caps>('../src/ui/printcaps');
  // printed on the HP: A4 (its default is Letter), two-sided short edge, colour (its default)
  let kept = C.rememberFor(undefined, 'HP Office', HP, { paper: 'A4', duplex: 'shortEdge', color: true });
  assert.deepEqual(kept, { 'HP Office': { paper: 'A4', duplex: 'shortEdge' } }, 'only what differs from the HP\'s defaults is kept');
  // the copier picked next: its own defaults
  assert.deepEqual(C.choiceFor(COPIER, kept['Copier PCL']), { paper: 'A3', duplex: 'longEdge', color: false });
  // printed on the copier in colour, else its defaults
  kept = C.rememberFor(kept, 'Copier PCL', COPIER, { paper: 'A3', duplex: 'longEdge', color: true });
  assert.deepEqual(kept['Copier PCL'], { color: true });
  // back to the HP: what was chosen for it
  assert.deepEqual(C.choiceFor(HP, kept['HP Office']), { paper: 'A4', duplex: 'shortEdge', color: true });
  assert.deepEqual(C.choiceFor(COPIER, kept['Copier PCL']), { paper: 'A3', duplex: 'longEdge', color: true });
  // the copier's default changed in Windows to A4: followed (A3 was its default, never kept)
  assert.equal(C.choiceFor({ ...COPIER, paper: sz('A4', 210, 297) }, kept['Copier PCL']).paper, 'A4');
  // printed with the printer's defaults again: nothing kept for it
  kept = C.rememberFor(kept, 'Copier PCL', COPIER, { paper: 'A3', duplex: 'longEdge', color: false });
  assert.equal(kept['Copier PCL'], undefined);
  // defaults not known: what was chosen is kept whole
  assert.deepEqual(C.rememberFor({}, 'Lp', null, { paper: 'A4', duplex: 'simplex', color: true }), { Lp: { paper: 'A4', duplex: 'simplex', color: true } });
});

test('P2: the printer offered - this run\'s choice, unless Windows\' default printer was changed since', async () => {
  const C = await load<Caps>('../src/ui/printcaps');
  const l = [{ name: 'HP Office', isDefault: false }, { name: 'Copier PCL', isDefault: true }];
  assert.equal(C.pickPrinter(l, '', { name: '', def: '' }), 'Copier PCL', 'first time: Windows\' default');
  assert.equal(C.pickPrinter(l, '', { name: 'HP Office', def: 'Copier PCL' }), 'HP Office', 'the one chosen in this run');
  assert.equal(C.pickPrinter(l, '', { name: 'HP Office', def: 'HP Office' }), 'Copier PCL', 'the default was changed in Windows since: the new default');
  assert.equal(C.pickPrinter(l, 'HP Office', { name: '', def: '' }), 'HP Office', 'the one picked in the panel stays');
  assert.equal(C.pickPrinter(l, '', { name: 'Gone', def: 'Copier PCL' }), 'Copier PCL');
});

test('P2: Windows\' answer about a printer (PrinterSettings through PowerShell) is read into points', () => {
  const { parseCaps } = require('../electron/winprint.cjs');
  const out = JSON.stringify({
    papers: [{ n: 'A4', k: 9, w: 827, h: 1169 }, { n: 'A3', k: 8, w: 1169, h: 1654 }, { n: 'Custom', k: 0, w: 0, h: 0 }],
    trays: ['Auto', 'Tray1'], canDuplex: true, canColor: true,
    paper: { n: 'A3', k: 8, w: 1169, h: 1654 }, tray: 'Auto', color: false, duplex: 'Vertical',
  });
  const c = parseCaps(out);
  assert.equal(c.papers.length, 2, 'a size of 0 is left out');
  assert.ok(Math.abs(c.papers[1].w - 297 * MM) < 1 && Math.abs(c.papers[1].h - 420 * MM) < 1, 'A3 in points');
  assert.equal(c.paper.name, 'A3');
  assert.equal(c.duplex, 'longEdge', 'Vertical = flip on the long edge');
  assert.equal(parseCaps(JSON.stringify({ duplex: 'Horizontal', papers: { n: 'A4', k: 9, w: 827, h: 1169 } })).duplex, 'shortEdge');
  assert.equal(parseCaps(JSON.stringify({ duplex: 'Default' })).duplex, null, 'the driver\'s own: not known');
  assert.equal(c.color, false);
  assert.deepEqual(c.trays, ['Auto', 'Tray1']);
  assert.equal(parseCaps('null'), null, 'not a printer');
  assert.equal(parseCaps('garbage'), null);
  // (the name goes in through the environment, not into the script)
  const w = src('electron/winprint.cjs');
  assert.match(w, /\$env:GCC_PRINTER/);
  assert.match(w, /GCC_PRINTER: String\(name\)/);
});

test('P2: the panel reads the printer\'s settings when one is picked and keeps choices per printer', () => {
  const s = dlg();
  assert.match(s, /gcc\.printerCaps\(/, 'the printer\'s capabilities and defaults are asked for');
  assert.match(s, /choiceFor\(/, 'what it shows comes from that printer');
  assert.match(s, /\}, \[printer\]\);/, 'again whenever another printer is picked');
  assert.match(s, /rememberFor\(S\.printers, printer, caps/, 'choices kept per printer');
  assert.match(s, /viewOf\(caps\)/, 'its papers / sides / colour offered');
  assert.match(s, /pickPrinter\(/);
  const m = src('electron/main.cjs');
  assert.match(m, /ipcMain\.handle\('print:caps'/);
  assert.match(src('electron/preload.cjs'), /printerCaps: \(name\) => ipcRenderer\.invoke\('print:caps', name\)/);
});

// ------------------------------------------------------------------------------------------ P3
type Util = typeof import('../src/ui/dlgutil');
/** a stand-in element: in the Print panel unless said otherwise */
const el = (tagName: string, o: Record<string, unknown> = {}) => ({
  tagName, type: '', value: '', isContentEditable: false, getAttribute: (a: string) => (o.attrs as Record<string, string> | undefined)?.[a] ?? null,
  closest: (s: string) => (o.outside ? null : s === '.printdlg' ? {} : null), ...o,
});
const key = (target: unknown, o: Record<string, unknown> = {}) => ({ key: 'Enter', target: target as EventTarget, ...o });

test('P3: Enter prints - from the panel itself, the page list box, a check box, a good number', async () => {
  const U = await load<Util>('../src/ui/dlgutil');
  assert.equal(typeof U.enterPrints, 'function', 'dlgutil.enterPrints');
  const P = (e: ReturnType<typeof key>) => U.enterPrints(e, '.printdlg');
  assert.equal(P(key(el('DIV'))), true, 'the panel (its focus when it opens)');
  assert.equal(P(key(el('BODY'))), true);
  assert.equal(P(key(el('INPUT', { type: 'text', value: '1-5, 8' }))), true, 'the pages box: no other use of Enter there');
  assert.equal(P(key(el('INPUT', { type: 'checkbox' }))), true);
  assert.equal(P(key(el('INPUT', { type: 'number', value: '3', validity: { valid: true } }))), true, 'copies 3');
});

test('P3: Enter does not print where it means something else', async () => {
  const U = await load<Util>('../src/ui/dlgutil');
  const P = (e: ReturnType<typeof key>) => U.enterPrints(e, '.printdlg');
  assert.equal(P(key(el('SELECT'))), false, 'a dropdown list (open or not): Enter picks from it');
  assert.equal(P(key(el('BUTTON'))), false, 'a button: Enter presses that one (Cancel)');
  assert.equal(P(key(el('TEXTAREA'))), false);
  assert.equal(P(key(el('DIV', { attrs: { 'aria-expanded': 'true' } }))), false, 'a list open');
  assert.equal(P(key(el('INPUT', { type: 'number', value: '', validity: {} }))), false, 'an emptied number box');
  assert.equal(P(key(el('INPUT', { type: 'number', value: '1200', validity: { rangeOverflow: true } }))), false, '1200 copies (max 999)');
  assert.equal(P(key(el('DIV'), { ctrlKey: true })), false);
  assert.equal(P(key(el('DIV'), { isComposing: true })), false, 'an input method composing');
  assert.equal(P(key(el('DIV'), { repeat: true })), false, 'Enter held down: one print, not one per repeat');
  assert.equal(P(key(el('DIV'), { defaultPrevented: true })), false, 'taken by the box itself');
  assert.equal(P(key(el('DIV', { outside: true }))), false, 'not in the Print panel');
  assert.equal(P({ key: 'a', target: el('DIV') as unknown as EventTarget }), false);
});

test('P3: the Print panel runs Print on Enter (the button\'s own conditions), the pages box has no Enter of its own', () => {
  const s = dlg();
  assert.match(s, /enterPrints\(e, '\.printdlg'\)/, 'the panel listens for Enter');
  const h = s.slice(s.indexOf('enterPrints(e,'), s.indexOf('enterPrints(e,') + 400);
  assert.match(h, /void go\(false\)/, 'Enter = Print');
  assert.match(h, /busy|canPrint/, 'not while busy, nor when Print is greyed');
  assert.match(s, /addEventListener\('keydown'/);
  assert.match(s, /removeEventListener\('keydown'/);
  assert.match(s, /className="printdlg"/, 'the panel is the host');
  assert.doesNotMatch(src('src/ui/PagePick.tsx'), /onKeyDown/, 'the pages box does not use Enter itself');
});
