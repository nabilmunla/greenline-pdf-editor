// 0.14.3 F4 (#1): the file was saved by someone else (a colleague, a sync tool) after this tab opened
// it - its size or time on disk is not what this tab opened or last saved. Save asks first: "Save
// over their version?" - Cancel writes nothing and the tab stays unsaved. A file rewritten in place
// under the tab is not asked about (the save is refused, E1); Save As to another file never asks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
/** the file on disk as the window's stat sees it */
let disk = { size: 100, mtime: 1000 };
/** the answer to the question (0 = Save over it, 1 = Cancel) and the questions asked */
let answer = 1;
const asked: { message: string; buttons: string[] }[] = [];
g.gcc = {
  renderers: 2, log: () => {}, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
  dropTemp: async () => true, stat: async () => ({ ...disk, writable: true }), recoveryClear: async () => {},
  recoveryPath: async () => '/rec/x.pdf', recoveryMeta: async () => {}, enginesStart: async () => true, cacheGet: async () => null,
  cachePut: async () => {}, docsClosed: () => {},
  confirm: async (o: { message: string; buttons: string[] }) => { asked.push(o); return answer; },
  // (what the swap-in leaves on disk: the new size and time)
  commit: async () => { disk = { size: 120, mtime: 2000 }; return { ...disk, inPlace: false }; },
};
const { renderers, editor } = await import('../src/ui/engines');
const { PdfDoc } = await import('../src/ui/doc');
type Fn = (...a: unknown[]) => unknown;
const page = (k: number) => ({ w: 595, h: 842, rot: 0, label: String(k + 1) });
const stub = (c: unknown, impl: Record<string, Fn>) => { (c as { call: Fn }).call = async (m: unknown, a: unknown, out?: unknown) => { const f = impl[m as string]; if (!f) throw new Error('not stubbed: ' + m); return f(...((a as unknown[]) || []), out); }; };
const E1 = "Quay Wall.pdf was changed by another program while it was open here, so it can't be saved from this tab (the result would be a damaged file). Close the tab and open the file again.";
/** the editing engine: saves counted; `inPlace`: its open handle sees the file rewritten (E1) */
let saves = 0, inPlace = false;
stub(editor, {
  open: () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
  getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
  heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/Quay Wall.pdf' }),
  drawSnapshot: () => ({ path: '/work/draw.pdf' }),
  changedUnder: () => inPlace,
  save: (_id: unknown, _opts: unknown, out: unknown) => { saves++; if (inPlace) throw new Error(E1); return { $file: { path: String(out), size: 120 } }; },
});
renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
const QUESTION = 'This file was changed by someone else after you opened it. Save over their version?';

/** a tab on /Quay Wall.pdf as the window opens it (size from the engine, time from stat) */
async function tab() {
  disk = { size: 100, mtime: 1000 }; asked.length = 0; saves = 0; inPlace = false;
  const d = new PdfDoc('/Quay Wall.pdf');
  await d.load({ path: '/Quay Wall.pdf' });
  d.mtime = disk.mtime;
  d.dirty = true;
  return d;
}

test('F4: the file not changed on disk - Save does not ask', async () => {
  const d = await tab();
  try {
    assert.equal(await d.save(), true);
    assert.deepEqual(asked, []);
    assert.equal(saves, 1);
    // and after its own save, the next Save does not ask either
    d.dirty = true;
    assert.equal(await d.save(), true);
    assert.deepEqual(asked, []);
  } finally { await d.close(); }
});

test('F4: saved by someone else - Save asks; Cancel writes nothing and the tab stays unsaved', async () => {
  const d = await tab();
  try {
    disk = { size: 140, mtime: 5000 };
    answer = 1;
    assert.ok(!(await d.save()), 'not saved');
    assert.equal(asked.length, 1);
    assert.equal(asked[0].message, QUESTION);
    assert.deepEqual(asked[0].buttons, ['Save over it', 'Cancel']);
    assert.equal(saves, 0, 'nothing written');
    assert.equal(d.dirty, true, 'still unsaved');
    // only the time changed: asked too
    disk = { size: 100, mtime: 5000 };
    assert.ok(!(await d.save()));
    assert.equal(asked.length, 2);
  } finally { await d.close(); }
});

test('F4: saved by someone else - "Save over it" saves', async () => {
  const d = await tab();
  try {
    disk = { size: 140, mtime: 5000 };
    answer = 0;
    assert.equal(await d.save(), true);
    assert.equal(asked.length, 1);
    assert.equal(saves, 1);
    assert.equal(d.dirty, false);
  } finally { await d.close(); }
});

test('F4: Save As to another file never asks; rewritten in place is E1\'s refusal, not the question', async () => {
  const d = await tab();
  try {
    disk = { size: 140, mtime: 5000 };
    answer = 1;
    assert.equal(await d.save('/Quay Wall (copy).pdf'), true);
    assert.deepEqual(asked, []);
    assert.equal(saves, 1);
  } finally { await d.close(); }
  const e = await tab();
  try {
    disk = { size: 140, mtime: 5000 };
    inPlace = true;
    await assert.rejects(e.save(), /changed by another program while it was open here/);
    assert.deepEqual(asked, [], 'no question first');
  } finally { await e.close(); }
});
