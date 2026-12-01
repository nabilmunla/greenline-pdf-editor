// MuPDF (mupdf.js 1.28) reports errors by throwing a JavaScript exception from inside its
// WebAssembly code. The C stack is never unwound when that happens: every error leaks a few
// dozen bytes of MuPDF's stack, and after roughly a thousand errors the stack runs into
// MuPDF's own data - the engine then corrupts memory ("memory access out of bounds", wrong
// results, or a damaged save). Measured: 1,178-1,478 errors on mupdf 1.28.1.
//
// So: (1) the engine code avoids calls that fail in normal use (checks first), and (2) every
// error that does happen is counted here. Once too many have happened, the engine asks to be
// restarted at a safe moment - long before the limit (see host.ts).
import type * as M from 'mupdf';
import { fixMupdfRefs } from './mupdf-refs';

let count = 0;
let depth = 0;
/** errors already counted (an error passes through every wrapper above where it was thrown) */
const seen = new WeakSet<object>();
let trace: ((method: string, e: unknown) => void) | null = null;
/** tests: see which calls fail */
export function traceMupdfErrors(f: ((method: string, e: unknown) => void) | null) { trace = f; }
/** errors thrown by MuPDF since this engine started */
export const mupdfErrors = () => count;
/**
 * MuPDF's C stack pointer (exported by the .wasm patched in mupdf-pre.mjs): after an error the
 * guard sets it back to where it was before the call - nothing leaks, the restart below stays a
 * backstop. Without it every error leaks (counted in `leaks`).
 */
// (read when needed: MuPDF.js may finish starting after this module is loaded)
let SP: WebAssembly.Global | null = null;
const sp = () => SP ?? (SP = ((globalThis as { $mupdfExports?: { sp?: WebAssembly.Global } }).$mupdfExports?.sp) ?? null);
let leaks = 0;
/** errors whose leaked stack could not be put back (without the patch: every one) */
export const mupdfLeaks = () => leaks;
/** the stack pointer now (tests; -1 without the patch) */
export const mupdfStack = () => (sp() ? (SP!.value as number) : -1);
/** restart well before the ~1,200 where corruption starts */
export const MUPDF_ERROR_LIMIT = 400;

const CLASSES = ['Document', 'PDFDocument', 'Page', 'PDFPage', 'PDFAnnotation', 'PDFWidget', 'PDFObject', 'PDFGraftMap', 'Font', 'Image', 'Pixmap', 'ColorSpace', 'Buffer', 'StructuredText', 'DrawDevice', 'Device', 'DisplayList', 'OutlineIterator', 'Link', 'Stream', 'Path', 'Text', 'DocumentWriter'];

/** one call into MuPDF, counted and its stack put back as the wrappers below do (shared by them) */
function run<T>(key: string, f: () => T): T {
  depth++;
  // (the stack pointer as it was before the outermost call: put back after an error)
  const sp0 = depth === 1 && sp() ? (SP!.value as number) : -1;
  // counted once, where it is first seen (not again by every wrapper it passes through)
  // 0.14.3 fix: counted at any depth - one caught inside another MuPDF call (a device callback)
  // never reached depth 1 and was not counted. (Its stack: the C frame that called back into JS
  // puts the pointer back when it returns - measured in ds143-guard-nested.)
  try { return f(); } catch (e) {
    const obj = typeof e === 'object' && e !== null;
    if (obj ? !seen.has(e) : depth === 1) {
      if (obj) seen.add(e);
      count++;
      if (trace) trace(key, e);
    }
    if (depth === 1) {
      if (sp0 >= 0 && SP) { if (SP.value !== sp0) SP.value = sp0; } else leaks++;
    }
    throw e;
  } finally {
    depth--;
    if (gcEvery && depth === 0) { calls++; if (++since >= gcEvery && !pending) { pending = true; setImmediate(collect).unref?.(); } }
  }
}
/**
 * A constructor (or any call) made outside a guarded method: `new mupdf.Image(...)` and the like
 * call MuPDF themselves and are not wrapped (a class can't be swapped for a wrapper in the module's
 * exports) - one that throws leaked its stack, uncounted (0.14.2 fix). Wrap such a call in
 * this at the places where a failure is expected.
 */
export function guarded<T>(fn: () => T): T { return run('new', fn); }

/**
 * Tests only (the stress run, tests/run-suites.sh stress; PLAN 10.19): the garbage collector forced
 * once n calls into MuPDF have been made, so what a wrapper lets go of is freed as early as it can
 * be. A wrapper's reference is dropped by its finalizer, which runs only between tasks - never inside
 * one synchronous call however often the collector runs - so the collection is made at the end of
 * the task the n-th call was in (a full one: a minor one leaves finalizers alone).
 * PDFED_GC_EVERY=n in the environment (the engines get it too), or gcEveryForTests(n); 0: off.
 */
let gcEvery = 0, calls = 0, since = 0, pending = false, collections = 0;
let gcNow: (() => void) | null = null;
export function gcEveryForTests(n: number) {
  gcEvery = n > 0 ? n : 0;
  if (gcEvery && !gcNow) {
    const g = (globalThis as { gc?: () => void }).gc;
    if (typeof g === 'function') gcNow = g;
    else {
      const get = (process as unknown as { getBuiltinModule(m: string): unknown }).getBuiltinModule;
      (get('node:v8') as { setFlagsFromString(f: string): void }).setFlagsFromString('--expose-gc');
      gcNow = (get('node:vm') as { runInNewContext(c: string): () => void }).runInNewContext('gc');
    }
  }
}
/** MuPDF calls and forced collections since the start (with the hook on) */
export const mupdfCalls = () => ({ calls, collections });
const collect = () => { pending = false; since = 0; collections++; gcNow?.(); };

let done = false;
/** count every error that comes out of MuPDF (each one leaked a little of its stack) */
export function guardMupdf(mupdf: typeof M) {
  if (done) return;
  done = true;
  // (the references fix reads the methods the guard is about to wrap: first - mu.ts did it already
  // when it was loaded)
  fixMupdfRefs(mupdf);
  if (typeof process !== 'undefined' && Number(process.env?.PDFED_GC_EVERY) > 0) gcEveryForTests(Number(process.env.PDFED_GC_EVERY));
  const lib = mupdf as unknown as Record<string, unknown>;
  for (const name of CLASSES) {
    const C = lib[name] as { prototype?: object } | undefined;
    if (!C || !C.prototype) continue;
    for (const proto of [C.prototype, C as object]) {
      for (const key of Object.getOwnPropertyNames(proto)) {
        if (key === 'constructor') continue;
        const d = Object.getOwnPropertyDescriptor(proto, key);
        if (!d || typeof d.value !== 'function' || !d.writable) continue;
        const f = d.value as (...a: unknown[]) => unknown;
        if ((f as { __guarded?: boolean }).__guarded) continue;
        const g = function (this: unknown, ...a: unknown[]) { return run(key, () => f.apply(this, a)); };
        (g as { __guarded?: boolean }).__guarded = true;
        try { Object.defineProperty(proto, key, { ...d, value: g }); } catch { /* frozen: leave it */ }
      }
    }
  }
}
