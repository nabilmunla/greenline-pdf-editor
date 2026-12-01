// 0.14.3 fix (E12): a drawing engine that stopped answering a third time in ten minutes was left
// alone - still in the list of drawing engines, its call waiting for good, so every document open
// (sent to all of them) and every page given to it hung. And the tiles that failed on a drawing
// engine that was switched off were not asked for again.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
const bus = new EventTarget();
g.window = globalThis;
g.addEventListener = bus.addEventListener.bind(bus);
g.removeEventListener = bus.removeEventListener.bind(bus);
g.dispatchEvent = bus.dispatchEvent.bind(bus);
const kills: string[] = [];
const ports: MessagePort[] = [];
const port = () => { const ch = new MessageChannel(); ports.push(ch.port1, ch.port2); return ch.port1; };
let byName: Record<string, { attach: (p: MessagePort, restarted: boolean, code?: number) => void }> = {};
g.gcc = {
  renderers: 2, log: () => {}, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
  cacheGet: async () => null, cachePut: async () => {},
  // (the app ends the process and starts a new one: what waited on the old one fails)
  killEngine: async (name: string) => { kills.push(name); byName[name]?.attach(port(), true, 1); return true; },
};

const { renderers, checkStuck } = await import('../src/ui/engines');
const { tiles } = await import('../src/ui/tiles');
const [r0, r1] = renderers;
byName = { render0: r0, render1: r1 };

/** a tile call the engine never answers; then the window's 5-second look, past the tile limit */
async function stall(c: typeof r0) {
  const p = c.call('tile', ['doc', 0, 1, 0, 0, 512, 512]);
  const out = p.then(() => 'answered', (e: Error) => 'rejected: ' + e.message);
  checkStuck(performance.now() + 61_000);
  return Promise.race([out, new Promise((r) => setTimeout(() => r('still waiting'), 200))]);
}

test('E12: a third stall switches the drawing engine off (others left), or restarts it again (the only one)', async () => {
  try {
    r0.attach(port(), false);
    r1.attach(port(), false);
    // a tile that failed three times on the engine is given up on for a while
    const t = tiles as unknown as { failed: Map<string, number>; failedAt: Map<string, number>; givenUp(k: string): boolean };
    t.failed.set('doc|r0|b|0|1|0|0', 3); t.failedAt.set('doc|r0|b|0|1|0|0', Date.now());
    assert.equal(t.givenUp('doc|r0|b|0|1|0|0'), true);

    assert.match(String(await stall(r0)), /rejected: .*restarted/, 'first stall: restarted');
    assert.match(String(await stall(r0)), /rejected: .*restarted/, 'second stall: restarted');
    const third = String(await stall(r0));
    assert.match(third, /rejected: .*switched off/, 'third stall: what waited on it fails');
    assert.equal(renderers.includes(r0), false, 'taken out of the drawing engines');
    assert.deepEqual(kills, ['render0', 'render0', 'render0'], 'killed three times in all');
    // an open sent to every drawing engine settles (the one left answers)
    const r1Call = r1.call.bind(r1);
    (r1 as unknown as { call: unknown }).call = async (m: string) => (m === 'open' ? true : r1Call(m));
    const opened = await Promise.race([Promise.all(renderers.map((r) => r.call('open', ['doc']))).then(() => 'settled'), new Promise((r) => setTimeout(() => r('hung'), 200))]);
    assert.equal(opened, 'settled');
    (r1 as unknown as { call: unknown }).call = r1Call;
    // the tile given up on is asked for again
    assert.equal(t.givenUp('doc|r0|b|0|1|0|0'), false, 'tiles asked again after the engine was switched off');

    // the only drawing engine left: a third stall fails what waits and restarts it
    kills.length = 0;
    assert.match(String(await stall(r1)), /rejected/);
    assert.match(String(await stall(r1)), /rejected/);
    assert.match(String(await stall(r1)), /rejected/, 'third stall: the call does not wait for good');
    assert.deepEqual(kills, ['render1', 'render1', 'render1'], 'killed again the third time');
    assert.deepEqual(renderers, [r1], 'the only drawing engine stays');
  } finally {
    for (const p of ports) p.close();
  }
});
