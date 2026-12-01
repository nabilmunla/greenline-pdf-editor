// 0.14.3 fix (E4): a file-system error whose text has "unreachable" in it (a network drive gone,
// a file name) was taken for a dead editing engine - the engine was ended and started again,
// the open tabs reloaded, for what was only a failed save.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.argv[2] = 'assets';
const { isFatal } = await import('../src/engine/host');

test('E4: Node\'s system errors are never fatal', () => {
  assert.equal(isFatal(Object.assign(new Error("ENETUNREACH: network is unreachable, open '\\\\srv\\jobs\\Tower B.pdf'"), { code: 'ENETUNREACH', syscall: 'open' })), false);
  assert.equal(isFatal(new Error("ENOENT: no such file, open 'unreachable notes.pdf'")), false);
});

test('E4: the engine\'s own failures still are', () => {
  assert.equal(isFatal(new WebAssembly.RuntimeError('unreachable')), true);
  assert.equal(isFatal(new Error('Aborted()')), true);
  assert.equal(isFatal(new Error('memory access out of bounds')), true);
  assert.equal(isFatal(new Error('RuntimeError: unreachable executed')), true);
});
