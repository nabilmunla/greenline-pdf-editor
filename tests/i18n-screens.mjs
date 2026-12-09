// Every screen of the window, and how to reach it the same way in every language (PLAN-I18N 2.7) -
// used by tests/e2e-i18n-layout.mjs; tests/i18n-screens.test.ts fails for a dialog kind, ribbon tab
// or side panel with no entry here. Reached through window.__gcc (dialog, ribbonTab, side) and
// English ids (data-cmd, data-tool), never through shown texts.
//
// entry: { id, doc (needs the sample file open; default true), root (checked inside it; default the
//          whole window), open(c) } - c: { E(fn, arg), win, app, sleep, dialog(obj), tab(id), side(k),
//          page(x, y): a point on page 1 in PDF units, esc(), theme('light'|'dark'), deep: made-up files in a long
//          made-up folder, freshDeep(), reload() }

const R = [100, 120, 300, 260];
// a reply to the note of the sample (once): the comment list and the properties panel then show a name beside a date and a count
const reply = (c) => c.E(async () => {
  const d = window.__gcc.active();
  const all = await d.annots(0);
  const note = all.find((a) => a.type === 'Text' && !a.irt && a.contents === 'Price this item');
  if (note && !all.some((a) => a.irt === note.id)) await d.create(0, { type: 'Text', irt: note.id, contents: 'Agreed - priced in the next issue', icon: 'Comment' });
});
// a measured length on the sheet (once): the totals then show a number with its unit
const measured = (c) => c.E(async () => {
  const d = window.__gcc.active();
  if ((await d.annots(0)).some((a) => a.kind === 'measure-length')) return;
  await d.create(0, { type: 'Line', rect: [90, 440, 310, 460], line: [[100, 450], [300, 450]], color: [0.1, 0.5, 0.2], bw: 1.5, kind: 'measure-length', subject: 'Length', contents: '9.172 m', autoLabel: true });
});
// the language bar over an open file, and the bar that says a restart is needed, in each theme (PLAN-I18N D5, H5)
const bar = (theme, restart) => ({
  id: `chooser:${restart ? 'restart' : 'bar'}-${theme}`,
  root: '[data-lang-chooser]',
  open: async (c) => {
    await c.theme(theme);
    await c.E(() => window.__gcc.langAsk(true));
    await c.sleep(300);
    if (restart) await c.win.locator(`[data-lang-chooser] [data-lang="${(await c.E(() => document.documentElement.lang)) === 'ru' ? 'ml' : 'ru'}"]`).click();
  },
});
/** a dialog by its kind: '$doc' / '$docId' stand for the open file */
const dlg = (k, extra = {}) => ({ id: 'dialog:' + k, root: '.modal', open: (c) => c.dialog({ k, ...extra }) });

export const SCREENS = [
  { id: 'start', doc: false, open: async () => {} },
  // the first-start language chooser: a card with no file open, a bar over an open file (PLAN-I18N 2.6)
  { id: 'chooser:card', doc: false, open: (c) => c.E(() => window.__gcc.langAsk(true)) },
  // the start screen with unsaved work from last time: a file's name beside its time (made-up files, written by the check)
  { id: 'start:recover', doc: false, open: async (c) => {
    await c.E(async () => {
      const pdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
      await window.gcc.recoveryWrite('d5-a', pdf, { name: 'Tower set - part 1.pdf', path: '/made-up/Tower set - part 1.pdf' });
      await window.gcc.recoveryWrite('d5-b', pdf, { name: 'Made-up tower set with a rather long name - part 12, east wing, level 3.pdf', path: '/made-up/b.pdf' });
    });
    await c.reload();
  } },
  { id: 'chooser:bar', open: (c) => c.E(() => window.__gcc.langAsk(true)) },
  { id: 'toolsearch', open: async (c) => { await c.win.keyboard.press('Alt+q'); await c.win.keyboard.type('sc'); } },
  ...['file', 'home', 'comment', 'measure', 'edit', 'organize', 'protect', 'ocr', 'ai', 'batch'].map((t) => ({ id: 'ribbon:' + t, open: (c) => c.tab(t) })),
  ...['pages', 'bookmarks', 'comments', 'totals', 'search', 'layers'].map((s) => ({ id: 'side:' + s, root: '.side', open: (c) => c.side(s) })),
  // the properties panel: a tool's style, then one markup of each kind selected
  { id: 'props:tool', root: '.props', open: async (c) => { await c.tab('comment'); await c.win.locator('[data-tool="rect"]').first().click(); } },
  { id: 'props:square', root: '.props', open: (c) => c.page(200, R[1] + 0.5) },
  { id: 'props:textbox', root: '.props', open: (c) => c.page(360, 150) },
  { id: 'props:note', root: '.props', open: (c) => c.page(510, 130) },
  { id: 'props:line', root: '.props', open: (c) => c.page(200, 400) },
  // a comment with a reply: in the list (name, date, count) and in the panel (the reply's name and date)
  { id: 'side:comments-reply', root: '.side', open: async (c) => { await reply(c); await c.side('comments'); await c.sleep(500); } },
  { id: 'props:reply', root: '.props', open: async (c) => { await reply(c); await c.page(510, 130); } },
  { id: 'side:totals-measured', root: '.side', open: async (c) => { await measured(c); await c.side('totals'); await c.sleep(500); } },
  // right-click menus
  { id: 'menu:page', open: async (c) => { await c.page(300, 600, { button: 'right' }); } },
  { id: 'menu:markup', open: async (c) => { await c.page(200, R[1] + 0.5); await c.page(200, R[1] + 0.5, { button: 'right' }); } },
  { id: 'menu:thumb', open: async (c) => { await c.side('pages'); await c.sleep(400); await c.win.locator('.side .thumb, .side [data-page]').first().click({ button: 'right' }); } },
  { id: 'menu:tab', open: async (c) => { await c.win.locator('.dtab').first().click({ button: 'right' }); } },
  // a long toast the app really shows: a measuring tool on a page with no scale
  // values inside a sentence keep their own order right to left (PLAN-I18N A25): a made-up name with a
  // bracket, a path, a range, a version and a size - for the owner's eye on the contact sheet
  { id: 'toast:values', open: (c) => c.E(() => window.__gcc.toastT('Saved {name}', { name: 'Sample (2).pdf' })) },
  { id: 'toast:values2', open: (c) => c.E(() => window.__gcc.toastT('Restoring {name}…', { name: 'C:\\Temp\\a.pdf 3–5 0.15.0 25 mm' })) },
  { id: 'toast:noscale', open: async (c) => { await c.tab('measure'); await c.win.locator('[data-tool="m-length"]').first().click(); } },
  // every dialog kind (App.tsx Dialog)
  dlg('password', { path: '/tmp/locked.pdf', doc: '$doc' }),
  dlg('calibrate', { page: 0, a: [100, 100], b: [300, 100] }),
  dlg('scale', { page: 0 }),
  // an imperial scale in force, and "Other 1:N" with a number typed
  { ...dlg('scale', { page: 0 }), id: 'dialog:scale-imperial', open: async (c) => {
    await c.E(() => window.__gcc.active().setData({ scales: { '*': { k: (0.0254 / 72) * 48, label: '1/4" = 1\'-0"', imperial: true } } }));
    await c.dialog({ k: 'scale', page: 0 });
    await c.win.locator('.modal .hrow input.input').first().fill('2,5');
  } },
  dlg('viewport', { page: 0, rect: R }),
  dlg('stamps'),
  dlg('copypages', { items: [] }),
  dlg('signature'),
  dlg('merge', { files: [] }),
  dlg('split'),
  // page lists in a box: the one the app puts in, and one typed on an Arabic keyboard (PLAN-I18N C7)
  { ...dlg('split'), id: 'dialog:split-ranges', open: async (c) => { await c.dialog({ k: 'split' }); await c.win.locator('.modal .seg button').nth(1).click(); } },
  // Split's list: a name with a range in it, and its ending
  { ...dlg('split'), id: 'dialog:split-list', open: async (c) => { await c.dialog({ k: 'split' }); await c.win.locator('.modal .seg button').nth(1).click(); await c.win.locator('.modal input.pgrange').fill('1, 2-3'); } },
  // files in a long made-up folder: the name stays in sight, the folder is cut
  { ...dlg('merge'), id: 'dialog:merge-long', open: (c) => c.dialog({ k: 'merge', files: c.deep }) },
  { ...dlg('compress'), id: 'dialog:compress-long', open: (c) => c.dialog({ k: 'compress', files: c.deep }) },
  // ... and after the job: each row says its size before and after (the files are written beside the made-up ones)
  { ...dlg('compress'), id: 'dialog:compress-done', open: async (c) => {
    c.freshDeep();
    await c.dialog({ k: 'compress', files: c.deep });
    await c.win.locator('.modal .btn.primary').last().click();
    await c.win.waitForSelector('.modal .frow .res', { timeout: 60000 });
    await c.sleep(1500);
  } },
  dlg('extract'),
  { ...dlg('extract'), id: 'dialog:extract-list', open: async (c) => { await c.dialog({ k: 'extract' }); await c.win.locator('.modal .row input.input').first().fill('1-2، 3'); } },
  dlg('rotate'),
  dlg('toPictures'),
  dlg('link', { page: 0, rect: R }),
  dlg('fromPictures', { files: ['/tmp/a.png', '/tmp/b.jpg'] }),
  dlg('insert', { at: 0 }),
  { ...dlg('insert', { at: 0, mode: 'replace' }), id: 'dialog:insert-replace' },
  dlg('compress', { files: [] }),
  dlg('marks', { batch: false }),
  { ...dlg('marks', { batch: true }), id: 'dialog:marks-batch' },
  dlg('protect'),
  dlg('ocr', {}),
  dlg('batch-ocr'),
  dlg('batch-flatten'),
  dlg('redact-search'),
  dlg('props'),
  dlg('print', { page: 0 }),
  dlg('counttag', { page: 0 }),
  dlg('settings'),
  dlg('count'),
  dlg('moved'),
  dlg('whatsnew', {}),
  dlg('licences'),
  dlg('report', { shot: null }),
  { ...dlg('report', { shot: null, lang: true }), id: 'dialog:report-lang' },
  dlg('ai-keys'),
  dlg('crop', { page: 0, rect: R }),
  dlg('table', { rows: [['Item', 'Qty', 'Rate'], ['A1', '2', '15.00']], page: 0, rect: R, docId: '$docId' }),
  dlg('export', { format: 'docx' }),
  { ...dlg('export', { format: 'xlsx' }), id: 'dialog:export-xlsx' },
  dlg('sheets'),
  dlg('about'),
  // the language bar and the restart bar, in the light and the dark theme (the text on the bar must be readable in both)
  bar('light', false), bar('dark', false), bar('light', true), bar('dark', true),
  // (last: a page stays selected) Rotate with a page selected has one choice more in its row (PLAN-I18N C9)
  { ...dlg('rotate'), id: 'dialog:rotate-selected', open: async (c) => { await c.side('pages'); await c.sleep(300); await c.win.locator('.side .thumb').first().click(); await c.dialog({ k: 'rotate' }); } },
];
