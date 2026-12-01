// 0.14.3 fix (E29): a Stop that reached the engine before the merge began was wiped by mergeBegin,
// and the merge then ran to its end.
// The host runs here in this process with a fake port, as in cancel.test.ts.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mstop-'));
process.env.TMPDIR = scratch; process.env.TEMP = scratch; process.env.TMP = scratch;
process.argv[2] = 'assets';

type Fn = (e: { data: any; ports?: any[] }) => void;
const parent: { fns: Fn[]; sent: any[] } = { fns: [], sent: [] };
(process as any).parentPort = { on(_ev: string, f: Fn) { parent.fns.push(f); }, postMessage(m: unknown) { parent.sent.push(m); } };

const mupdf = await import('mupdf');
const { startHost, editHandlers, isCancelled } = await import('../src/engine/host');

const waiting = new Map<number, (m: any) => void>();
const listeners: Fn[] = [];
const port = {
  on(ev: string, f: Fn) { if (ev === 'message') listeners.push(f); },
  postMessage(m: any) { const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m); } },
  start() {},
};
const post = (data: unknown) => { for (const f of listeners) f({ data }); };
let seq = 1;
const call = (method: string, ...args: unknown[]) => new Promise<any>((res) => { const id = seq++; waiting.set(id, res); post({ id, method, args }); });

startHost('edit', editHandlers());
for (let i = 0; i < 400 && !parent.sent.some((m) => m.type === 'ready'); i++) await new Promise((r) => setTimeout(r, 25));
assert.ok(parent.sent.some((m) => m.type === 'ready'), 'the host came up');
for (const f of parent.fns) f({ data: { type: 'port' }, ports: [port] });

function makePdf(n: number): string {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  for (let i = 0; i < n; i++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, `BT /F1 18 Tf 72 700 Td (SHEET ${i}) Tj ET`));
  const file = path.join(scratch, `m-${n}.pdf`);
  fs.writeFileSync(file, d.saveToBuffer('compress').asUint8Array());
  return file;
}

test('E29: a Stop sent before mergeBegin stops the merge; a later job runs', async () => {
  const small = makePdf(3);
  post({ cancel: 'early' });
  const b = await call('mergeBegin', 'early');
  assert.equal(b.ok, false, 'the merge did not begin');
  assert.match(String(b.error), /The merge was stopped\./);
  assert.equal(isCancelled('early'), false, 'the mark is cleared');
  assert.equal((await call('mergeBegin', 'later')).ok, true);
  const r = await call('mergeAdd', 'later', 'small.pdf', { $file: { path: small } });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.value, { pages: 3, total: 3 });
  assert.equal((await call('mergeEnd', 'later')).ok, true);
});

test.after(() => { fs.rmSync(scratch, { recursive: true, force: true }); setTimeout(() => process.exit(0), 50); });
