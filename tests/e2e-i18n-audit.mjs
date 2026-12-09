// The layout checker catches what it is for (PLAN-I18N A23): defects planted in the window, each of
// which window.__i18nAudit() must report. (A real layout engine is needed - node has none - so this
// runs in the app's own window.)   xvfb-run -a node tests/e2e-i18n-audit.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { rmSync } from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
rmSync(join(process.env.HOME, '.config', 'PDF Editor', 'profile-i18n-audit'), { recursive: true, force: true });
const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=i18n-audit'] });
const win = await app.firstWindow();
for (let i = 0; i < 60 && !(await win.evaluate(() => !!window.__gcc)); i++) await sleep(200);
await sleep(800);
const kinds = (o) => win.evaluate((o) => window.__i18nAudit(o).map((f) => f.kind + ': ' + f.text), o);

// (a) a screen whose part is not on screen did not open: an error, not a pass over the whole window
let k = await kinds({ root: '.no-such-dialog' });
ok(k.length === 1 && /^error: the screen did not open/.test(k[0]), '(a) a screen that did not open is an error: ' + JSON.stringify(k));

// the planted page: fixed on screen, over the start screen
await win.evaluate(() => {
  const d = document.createElement('div');
  d.id = 'plant';
  d.style.cssText = 'position:fixed;left:40px;top:120px;width:600px;padding:20px;background:#fff;z-index:9999;display:flex;flex-direction:column;gap:20px';
  d.innerHTML = '<div title="a tooltip" style="width:120px"><span style="display:block;width:90px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Apply every redaction on the page</span></div>'
    + '<div style="display:flex;gap:4px"><button id="pl-spill" style="width:44px;white-space:nowrap;overflow:visible;padding:0">Remove hidden information</button><button>Next</button></div>';
  document.body.appendChild(d);
});
k = await kinds({ root: '#plant' });
// (b) an interface label cut with an ellipsis is a finding although an element above it has a tooltip
ok(k.some((x) => x.startsWith('ellipsis: Apply every redaction')), '(b) an ellipsis under a tooltip is caught: ' + JSON.stringify(k));
// (c) a label wider than its own fixed-width button, spilling over its neighbour without being clipped
ok(k.some((x) => x.startsWith('spill: Remove hidden information')), '(c) a label spilling out of its button is caught');

// (d) the ribbon down to icons only where there is room for its labels
await win.evaluate(() => document.querySelector('.ribbon')?.classList.add('fit4'));
k = await kinds({ root: '#plant', ribbonLabels: true });
ok(k.some((x) => x.startsWith('ribbon:')), '(d) the ribbon down to icons only is caught');
k = await kinds({ root: '#plant', ribbonLabels: false });
ok(!k.some((x) => x.startsWith('ribbon:')), '    and only where the rule applies (1920 wide, 100 %)');
await win.evaluate(() => document.querySelector('.ribbon')?.classList.remove('fit4'));

// the one named place an ellipsis may stay: the status bar hint (one line, whole in its tooltip) - counted
// (a status bar of its own in the planted page: with no file open the window shows no hint)
await win.evaluate(() => { const b = document.createElement('div'); b.className = 'statusbar'; b.style.width = '400px'; b.innerHTML = '<span class="s grow st" title="x"></span>'; b.firstChild.textContent = 'Click two points (snaps to line ends). Shift = 0/45/90°. After the first point, type a length and Enter.'; document.getElementById('plant').appendChild(b); });
k = await kinds({ root: '#plant' });
ok(k.some((x) => x.startsWith('hintcut:')) && !k.some((x) => x.startsWith('ellipsis:') && /Click two points/.test(x)), 'the status bar hint is counted, not failed');

await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
