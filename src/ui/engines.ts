// The engines, each in its own background process (not in this window, so a file that
// exhausts an engine's memory can't take the window down):
//  - 2-4 PDFium processes draw page content (tiles) and read text positions
//  - 1 MuPDF process holds the open documents (every edit) and draws the markup layer
//  - 1 MuPDF process for long jobs (compress, merge, batch) so the open file stays responsive
// Files are read by the engines straight from disk, on demand.
import { EngineClient, hangLimit } from '../engine/rpc';
import { gcc } from './api';
import { APP_NAME } from './brand';
import { offOf } from '../engine/off';
import { t, td, nt } from '../i18n';

let started: Promise<void> | null = null;
export const renderers: EngineClient[] = [];
export const editor = new EngineClient(nt('Editing engine'));
export const batcher = new EngineClient(nt('Batch engine'));

const RENDERERS = gcc.renderers || Math.max(2, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
for (let i = 0; i < RENDERERS; i++) renderers.push(new EngineClient(nt('Drawing engine') + ' ' + (i + 1)));

const byName = new Map<string, EngineClient>([...renderers.map((r, i) => ['render' + i, r] as const), ['edit', editor], ['batch', batcher]]);

type RestartHook = (c: EngineClient, kind: 'render' | 'edit' | 'batch', code: number) => void | Promise<void>;
const hooks = new Set<RestartHook>();
/** run after an engine had to be restarted (reopen what it had open) */
export function onEngineRestart(f: RestartHook) { hooks.add(f); return () => { hooks.delete(f); }; }

window.addEventListener('message', (e: MessageEvent) => {
  // an engine that kept stopping is not started again (5 times in 2 minutes): what waits on it
  // fails with a message, and the window says what to do
  if (e.source === window && e.data?.type === 'engine-gaveup') {
    const c = byName.get(String(e.data.name));
    if (!c) return;
    gcc.log(`${c.name} gave up after repeated exits (${e.data.code})`);
    // a drawing engine, with others still going: taken out of the list (every page, search and
    // open goes to the others - left in, it was picked first as "least busy" and its pages
    // stayed blank)
    if (switchOff(c)) return;
    // (the editing engine holds the open files: without it nothing can be saved - the recovery
    // copies written so far bring the changes back after a restart)
    const msg = t('The {engine} keeps stopping ({code}), so it was not started again.', { engine: engineLabel(c).toLowerCase(), code: e.data.code }) + ' ' + (c === editor
      ? t('Close {app} and open it again – files with unsaved changes are offered back from their recovery copies.', { app: APP_NAME })
      : t('Save your work, then close {app} and open it again.', { app: APP_NAME }));
    c.fail(msg);
    window.dispatchEvent(new CustomEvent('gcc-engine-gaveup', { detail: msg }));
    return;
  }
  if (e.source !== window || !e.data || e.data.type !== 'engine-port' || !e.ports[0]) return;
  const { name, restarted, code } = e.data as { name: string; restarted: boolean; code: number };
  const c = byName.get(name);
  if (!c) return;
  c.attach(e.ports[0], restarted, code);
  if (restarted) {
    const kind = name === 'edit' ? 'edit' : name === 'batch' ? 'batch' : 'render';
    gcc.log(`engine ${name} restarted (exit ${code})`);
    for (const h of hooks) void Promise.resolve(h(c, kind, code)).catch((err) => gcc.log('restart hook: ' + err));
  }
});
/** an engine's name as shown: the English name (an id, also in logs) translated, a drawing engine's number kept */
function engineLabel(c: EngineClient) {
  const m = /^(.*?)( \d+)?$/.exec(c.name);
  return td(m ? m[1] : c.name) + (m && m[2] ? m[2] : '');
}
/** a drawing engine taken out of the list while others are left (false: it is the only one) */
function switchOff(c: EngineClient) {
  const k = renderers.indexOf(c);
  if (k < 0 || renderers.length < 2) return false;
  renderers.splice(k, 1);
  c.fail(t('{engine} was switched off', { engine: engineLabel(c) }));
  window.dispatchEvent(new CustomEvent('gcc-engine-gaveup', { detail: t('One of the drawing engines kept stopping and was switched off – the others carry on (pages may draw a little slower). Closing {app} and opening it again brings it back.', { app: APP_NAME }) }));
  return true;
}

/** an engine that has not loaded after this long is said so (antivirus checking the 100 MB
 *  engine files the first time can take a while; a normal start takes a second or two) */
const START_LIMIT_MS = 120_000;

/**
 * The first answer of an engine (it answers once it has loaded). One that fails to load is
 * started again by the app a moment later: asked again then, a few times, before giving up -
 * a file held for a moment (antivirus, low memory) must not end the session.
 */
async function firstAnswer(c: EngineClient, until: number): Promise<void> {
  for (let tries = 1; ; tries++) {
    let timer = 0;
    const left = until - performance.now();
    try {
      await Promise.race([
        c.call('memory'),
        new Promise((_, rej) => { timer = window.setTimeout(() => rej(Object.assign(new Error('timeout'), { timeout: true })), Math.max(0, left)); }),
      ]);
      return;
    } catch (e) {
      if ((e as { timeout?: boolean }).timeout || tries >= 4) {
        gcc.log(`${c.name} did not start: ${(e as Error).message || e}`);
        throw new Error((e as { timeout?: boolean }).timeout
          ? t('The PDF engines did not start within two minutes. Close {app} and open it again. If it happens again, your antivirus may be holding the program\'s files.', { app: APP_NAME })
          : t('The PDF engines could not start ({why}). Close {app} and open it again.', { why: String((e as Error).message || e).slice(0, 160), app: APP_NAME }));
      }
      gcc.log(`${c.name} failed to start (try ${tries}): ${(e as Error).message || e}`);
      // (the app starts a new engine 1.5 s after one dies on starting up)
      await new Promise((r) => window.setTimeout(r, 2500));
    } finally { window.clearTimeout(timer); }
  }
}

export function startEngines(): Promise<void> {
  if (started) return started;
  const job = (async () => {
    await gcc.enginesStart([...byName.keys()].map((name) => ({ name, role: name === 'edit' || name === 'batch' ? 'edit' : 'render' })));
    // first call to each answers once the engine has loaded
    const until = performance.now() + START_LIMIT_MS;
    await Promise.all([...byName.values()].map((c) => firstAnswer(c, until)));
  })();
  started = job;
  // a start that failed is not kept: asking again starts afresh (it was kept, failure and all)
  job.catch(() => { if (started === job) started = null; });
  return job;
}

/**
 * A drawing engine's memory only ever grows: one that has grown big keeps it until it stops (a PC
 * with four big scans open showed 355 MB of its 16 GB free). One left idle for a few minutes
 * with more than IDLE_HEAP gives it back: a planned restart (exit 75 - no message, no crash
 * report), the files reopened in the new one. (Not sooner: a dense sheet read in again takes
 * seconds, and that is what the next zoom would wait for.)
 */
const stored = (k: string) => { try { return Number(globalThis.localStorage?.getItem(k)) || 0; } catch { return 0; } };
const IDLE_HEAP = stored('pdfed-idle-heap') || 1.1 * 1024 ** 3;
const IDLE_MS = stored('pdfed-idle-ms') || 180_000;
const idleCheck = globalThis.setInterval(() => {
  if (!started) return;
  void (async () => {
    for (const c of renderers) {
      if (c.busy || performance.now() - c.lastUse < IDLE_MS) continue;
      const heap = await c.call<number>('heap').catch(() => 0);
      if (heap > IDLE_HEAP && !c.busy && performance.now() - c.lastUse >= IDLE_MS) {
        gcc.log(`${c.name}: idle with ${Math.round(heap / 2 ** 20)} MB - planned restart`);
        await c.call('exitNow').catch(() => {});
      }
    }
  })();
}, Math.min(30_000, IDLE_MS / 2));
// (a test run in Node must be able to end with this module loaded)
(idleCheck as unknown as { unref?: () => void }).unref?.();

// ---- PLAN 10.4: an engine that stops answering is said, and can be restarted
// Every 5 s the window looks at what each engine is running (rpc.ts `stuck`). One over its limit
// (hangLimit: 20 s for short calls and tiles, 120 s for the rest, none for the long jobs):
//  - a drawing engine is restarted at once (nothing of the person's is in it: the app reopens the
//    files there);
//  - the editing or batch engine is NEVER restarted unasked - the editing engine holds the undo
//    history, the batch engine a running job. The window says so ('gcc-engine-stuck', once for that
//    call) and the person decides: Keep waiting, or Restart it (killEngine).
// (tests shorten the times: localStorage pdfed-hang-short-ms / -long-ms / -check-ms)
export interface StuckNotice { engine: string; kind: 'edit' | 'batch'; ms: number; restart(): void }
const nameOf = (c: EngineClient) => { for (const [n, v] of byName) if (v === c) return n; return ''; };
/** end an engine's process: the app starts a new one and the window reopens its files */
export function killEngine(c: EngineClient) { return gcc.killEngine(nameOf(c)); }
const stuckKilled = new Set<EngineClient>();
/** when each drawing engine was last restarted for not answering (at most twice in ten minutes) */
const quietKills = new Map<EngineClient, number[]>();
/** true once after the person restarted a stuck engine (the message says what it cost) */
export const wasStuckKill = (c: EngineClient) => stuckKilled.delete(c);
/** the call of each engine already dealt with (restarted, or "Keep waiting"), and the call a notice shows for */
const dealt = new Map<EngineClient, number>();
const noticeFor = new Map<EngineClient, number>();
export function checkStuck(now = performance.now()) {
  const short = stored('pdfed-hang-short-ms') || 20_000;
  const long = stored('pdfed-hang-long-ms') || 120_000;
  for (const c of byName.values()) {
    const s = c.stuck(now);
    // (a notice whose call has answered meanwhile goes away)
    const shown = noticeFor.get(c);
    if (shown !== undefined && s?.id !== shown) { noticeFor.delete(c); window.dispatchEvent(new CustomEvent('gcc-engine-stuck-over', { detail: c.name })); }
    const drawing = c !== editor && c !== batcher;
    // (a drawing engine's tile gets three times the short limit: the heaviest sheets on a slow PC
    // with little memory free can take well over 20 s, and that engine is restarted unasked)
    if (!s || dealt.get(c) === s.id || s.ms < hangLimit(s.method, drawing ? short * 3 : short, long)) continue;
    dealt.set(c, s.id);
    gcc.log(`${c.name}: ${s.method} has not answered for ${Math.round(s.ms / 1000)} s`);
    if (drawing) {
      // (no endless loop: a page that really takes this long would be asked for again after the
      // restart and stop the new engine too - a third time in ten minutes, and that engine is
      // switched off when others are left)
      // 0.14.3 fix: left alone, it stayed in the list with its call waiting for good - every open
      // (sent to all drawing engines) and every page given to it hung. Now what waits on it fails;
      // the only drawing engine is restarted again
      const kills = (quietKills.get(c) ?? []).filter((at) => now - at < 600_000);
      quietKills.set(c, [...kills, now]);
      if (kills.length >= 2) {
        gcc.log(`${c.name}: stopped answering a third time in ten minutes`);
        if (!switchOff(c)) c.fail(t('{engine} stopped answering', { engine: engineLabel(c) }));
      }
      void killEngine(c);
      continue;
    }
    noticeFor.set(c, s.id);
    window.dispatchEvent(new CustomEvent<StuckNotice>('gcc-engine-stuck', { detail: { engine: c.name, kind: c === editor ? 'edit' : 'batch', ms: s.ms, restart: () => { stuckKilled.add(c); void killEngine(c); } } }));
  }
}
// ---- PLAN 10.5: the editing engine asks before it runs out of memory
// MuPDF's memory only grows and its ceiling is 2 GB. The engine cannot be restarted unasked (the undo
// history would go): its size is logged at 1 GB and 1.5 GB, and at 1.6 GB - once nothing is running
// in it - the window asks the person ('gcc-engine-memory'); "Not now" is asked once more at 1.8 GB,
// then not again until the engine has restarted (the status bar keeps a line, which asks again).
// (tests lower the limits: localStorage pdfed-edit-heap-ask / -ask2, in bytes)
let memLogged = 0, memAsked = 0;
onEngineRestart((c) => { if (c === editor) { memLogged = 0; memAsked = 0; } });
export interface MemoryAsk { heap: number; last: boolean }
export function checkEditorMemory() {
  const h = editor.heap;
  if (memLogged < 1 && h >= 1 * 2 ** 30) { memLogged = 1; gcc.log(`editing engine: ${Math.round(h / 2 ** 20)} MB of memory`); }
  if (memLogged < 2 && h >= 1.5 * 2 ** 30) { memLogged = 2; gcc.log(`editing engine: ${Math.round(h / 2 ** 20)} MB of memory (limit 2048)`); }
  if (editor.busy) return;
  const ask1 = stored('pdfed-edit-heap-ask') || 1.6 * 2 ** 30, ask2 = stored('pdfed-edit-heap-ask2') || 1.8 * 2 ** 30;
  const due = memAsked === 0 ? h >= ask1 : memAsked === 1 && h >= ask2;
  if (!due) return;
  memAsked++;
  gcc.log(`editing engine: ${Math.round(h / 2 ** 20)} MB of memory - the person is asked`);
  window.dispatchEvent(new CustomEvent<MemoryAsk>('gcc-engine-memory', { detail: { heap: h, last: memAsked === 2 } }));
}
const stuckTick = () => {
  if (started) try { checkStuck(); checkEditorMemory(); } catch (e) { gcc.log('engine check: ' + e); }
  const t = globalThis.setTimeout(stuckTick, stored('pdfed-hang-check-ms') || 5000);
  (t as unknown as { unref?: () => void }).unref?.();
};
{ const t = globalThis.setTimeout(stuckTick, 5000); (t as unknown as { unref?: () => void }).unref?.(); }

/** least busy drawing engine */
export function renderer(): EngineClient {
  let best = renderers[0];
  for (const r of renderers) if (r.busy < best.busy) best = r;
  return best;
}

// ---- PLAN 7.3 / 5.5: a merged or simplified page is read by one drawing engine only, on a PC short of memory
/** under this much free memory (bytes) when the window learns a page is merged / simplified, the page is pinned */
export const LOW_FREE = 2 * 2 ** 30;
// pin: engine 1 only; light: decided, spreads. Only pinHeavyPage decides - no page is judged by what
// an engine's heap did (PLAN 5.5: the probe cost 50 % on scrolling a set, and is gone)
const pageState = new Map<string, Map<number, 'pin' | 'light'>>();
const setState = (doc: string, page: number, v: 'pin' | 'light') => {
  let m = pageState.get(doc);
  if (!m) pageState.set(doc, m = new Map());
  m.set(page, v);
};
/** the PC's free memory, asked of the main process at most every 2 s */
let free: { at: number; v: Promise<number | undefined> } | null = null;
/** pin switched off (asked of the main process once; PDFED_OFF=pin): the rule never fires */
let pinOff: Promise<boolean> | null = null;
const pinSwitchedOff = () => pinOff ??= Promise.resolve(gcc.off?.()).then((v) => offOf(v).has('pin'), () => false);
/** (tests) ask for PDFED_OFF again */
export function forgetOff() { pinOff = null; }
/** the PC's free memory (bytes) if a merged / simplified page is to be pinned now (under LOW_FREE, pin not switched off), else null */
const freeIfLow = async (): Promise<number | null> => {
  try {
    if (await pinSwitchedOff()) return null;
    const now = Date.now();
    if (!free || now - free.at > 2000) free = { at: now, v: Promise.resolve(gcc.freemem?.()).catch(() => undefined) };
    const f = await free.v;
    return typeof f === 'number' && f < LOW_FREE ? f : null;
  } catch { return null; }
};
/** (tests) forget the free memory last asked */
export function forgetFree() { free = null; }
/** pages of the file pinned to drawing engine 1 (PLAN 5.0: the bench records it; 0 with 2 GB or more free) */
export function pinCount(doc: string): number {
  let n = 0;
  for (const v of pageState.get(doc)?.values() ?? []) if (v === 'pin') n++;
  return n;
}
/** the pages pinned per file, each with the PC's free memory (bytes) when it was pinned (the bench records it; empty when nothing was pinned) */
const pinLogs = new Map<string, { page: number; free: number }[]>();
export function pinLog(doc: string): { page: number; free: number }[] { return [...(pinLogs.get(doc) ?? [])]; }
/** the file is closed: its pages are no longer pinned (pins stay until then) */
export function clearPins(doc: string) { pageState.delete(doc); pinLogs.delete(doc); }
/** the window knows this page is heavy (merged / simplified) and no engine has read it yet: pinned if the PC has under LOW_FREE free */
export async function pinHeavyPage(doc: string, page: number): Promise<void> {
  if (pageState.get(doc)?.has(page)) return;
  const f = await freeIfLow();
  if (pageState.get(doc)?.has(page)) return;
  setState(doc, page, f === null ? 'light' : 'pin');
  if (f !== null) { let l = pinLogs.get(doc); if (!l) pinLogs.set(doc, l = []); l.push({ page, free: f }); }
}

/**
 * The drawing engine for a picture of one page. Before an engine can draw any part of a page
 * it reads the whole page in - seconds and ~800 MB for a dense A0 sheet - and keeps it. Drawing
 * engine 1 reads every page anyway (text, links, snap points), so a page's tiles go to engine 1
 * or to one partner engine (pages take turns between the others): with 4 engines a sheet is
 * held twice, not four times, and more drawings fit before engines have to start afresh.
 */
export function rendererFor(doc: string, page: number): EngineClient {
  // (PLAN 7.3: a merged / simplified page on a PC short of memory lives in engine 1 only)
  if (pageState.get(doc)?.get(page) === 'pin') return renderers[0];
  if (renderers.length <= 2) return renderer();
  let h = page * 31;
  for (let i = 0; i < doc.length; i++) h = (h * 33 + doc.charCodeAt(i)) >>> 0;
  const partner = renderers[1 + (h % (renderers.length - 1))];
  return partner.busy <= renderers[0].busy ? partner : renderers[0];
}

export const mu = <T,>(method: string, ...args: unknown[]) => editor.call<T>(method, args);
// The batch engine asks for a planned restart like the editing engine (MuPDF's error count near
// the point where it corrupts memory). It holds files across calls (a batch job's open file, an
// export), so it is let go only when it holds none and nothing is waiting on it; calls made
// while it starts again wait for the new one.
const held = new Set<string>();
let batchRecycle = false;
let restarting: Promise<void> | null = null;
batcher.onNotice = (n) => { if (n === 'recycle') { batchRecycle = true; recycleBatch(); } };
// (a new batch engine holds nothing: what the old one held went with it)
onEngineRestart((c) => { if (c === batcher) { held.clear(); batchRecycle = false; } });
/** PLAN 10.5: MuPDF's memory only grows - a batch engine that a big job has grown past this (600 MB)
 *  gives it back at the next moment it holds nothing and nothing waits: the planned restart above */
const batchTooBig = () => batcher.heap > (stored('pdfed-batch-heap') || 600 * 2 ** 20);
function recycleBatch() {
  if ((!batchRecycle && !batchTooBig()) || held.size || batcher.busy || restarting) return;
  if (!batchRecycle) gcc.log(`batch engine: ${Math.round(batcher.heap / 2 ** 20)} MB of memory - planned restart`);
  batchRecycle = false;
  restarting = (async () => {
    const back = new Promise<void>((res) => {
      const off = onEngineRestart((c) => { if (c === batcher) { off(); res(); } });
      window.setTimeout(() => { off(); res(); }, 5000);
    });
    gcc.log('batch engine: planned restart');
    await batcher.call('exitNow').catch(() => {});
    await back;
  })().finally(() => { restarting = null; });
}
async function batchCall<T>(method: string, args: unknown[], out?: boolean): Promise<T> {
  if (restarting) await restarting;
  const id = String(args[0]);
  if (method === 'close' || method === 'exportFinish' || method === 'exportEnd' || method === 'mergeFinish' || method === 'mergeEnd' || method === 'printPicFinish' || method === 'printPicEnd') held.delete(id);
  const r = batcher.call<T>(method, args, out);
  if (method === 'exportBegin' || method === 'mergeBegin' || method === 'printPicBegin') held.add(id);
  try {
    const v = await r;
    if (method === 'batchOpen') held.add(String(v));
    return v;
  } catch (e) {
    if (method === 'exportBegin' || method === 'mergeBegin' || method === 'printPicBegin') held.delete(id);
    throw e;
  } finally { recycleBatch(); }
}
/** stop a job the batch engine is running (a merge): at once, not queued behind it */
export const muBatchCancel = (job: string) => batcher.cancel(job);
export const muBatch = <T,>(method: string, ...args: unknown[]) => batchCall<T>(method, args);
/** a call whose finished file is written to a temp file by the engine */
export const muFile = <T,>(method: string, ...args: unknown[]) => editor.call<T>(method, args, true);
export const muBatchFile = <T,>(method: string, ...args: unknown[]) => batchCall<T>(method, args, true);
