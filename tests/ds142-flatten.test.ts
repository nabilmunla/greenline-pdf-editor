// 0.14.2 fix (D5): Flatten deleted hidden markups and hidden form fields
// without burning them in (their content was simply lost), and "Flatten all" also took kinds that
// have nothing to burn in - a file attachment went, and its file with it.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

const FILE = new TextEncoder().encode('quantities, rev B');

function arr(d: mupdf.PDFDocument, xs: number[]) { const a = d.newArray(); for (const x of xs) a.push(x); return a; }

/** a page with a visible red square, a hidden blue square (/F 2), a hidden text field with a value
 *  and a file attachment holding a file */
function mixed(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const p = d.loadPage(0) as mupdf.PDFPage;
  const vis = p.createAnnotation('Square');
  vis.setRect([100, 100, 300, 300]); vis.setColor([1, 0, 0]); vis.setInteriorColor([1, 0, 0]); vis.update();
  const hid = p.createAnnotation('Square');
  hid.setRect([350, 100, 450, 200]); hid.setColor([0, 0, 1]); hid.setInteriorColor([0, 0, 1]); hid.setFlags(2); hid.update();
  const fa = p.createAnnotation('FileAttachment');
  fa.setRect([500, 700, 520, 720]);
  fa.setFileSpec(d.addEmbeddedFile('bill.txt', 'text/plain', FILE, new Date(0), new Date(0)));
  fa.update();
  const pageObj = d.findPage(0);
  const w = d.addObject(d.newDictionary());
  w.put('Type', d.newName('Annot')); w.put('Subtype', d.newName('Widget')); w.put('FT', d.newName('Tx'));
  w.put('T', d.newString('ref')); w.put('V', d.newString('secret 42')); w.put('F', 2);
  w.put('Rect', arr(d, [100, 500, 300, 530])); w.put('P', pageObj);
  pageObj.get('Annots').push(w);
  const form = d.newDictionary(); const fields = d.newArray(); fields.push(w); form.put('Fields', fields);
  d.getTrailer().get('Root').put('AcroForm', form);
  return d.saveToBuffer('').asUint8Array().slice();
}

function red(d: mupdf.Document): number {
  const pix = d.loadPage(0).toPixmap(mupdf.Matrix.scale(0.5, 0.5), mupdf.ColorSpace.DeviceRGB, false, false);
  const px = pix.getPixels();
  let n = 0;
  for (let i = 0; i < px.length; i += 3) if (px[i] > 200 && px[i + 1] < 80 && px[i + 2] < 80) n++;
  return n;
}

test('D5: Flatten all burns in the visible markup and keeps hidden ones, hidden fields and file attachments', () => {
  mu.open('fl5', mixed());
  let n: number;
  let after: Uint8Array;
  try {
    n = mu.flatten('fl5', null, { widgets: true });
    after = mu.save('fl5', {}) as unknown as Uint8Array;
  } finally { mu.close('fl5'); }
  assert.equal(n, 1, 'one markup burnt in');
  const d = mupdf.Document.openDocument(after, 'application/pdf') as mupdf.PDFDocument;
  const p = d.loadPage(0) as mupdf.PDFPage;
  const annots = p.getAnnotations();
  const kinds = annots.map((a) => a.getType() + (a.getFlags() & 2 ? ' hidden' : ''));
  assert.ok(!kinds.includes('Square'), 'the visible square left /Annots: ' + kinds);
  assert.ok(red(d) > 1000, 'and is drawn in the page content');
  assert.ok(kinds.includes('Square hidden'), 'the hidden square is kept: ' + kinds);
  const fa = annots.find((a) => a.getType() === 'FileAttachment');
  assert.ok(fa, 'the file attachment is kept: ' + kinds);
  const bytes = d.getEmbeddedFileContents(fa!.getFileSpec());
  assert.deepEqual(bytes && [...bytes.asUint8Array()], [...FILE], 'with its file');
  const w = p.getWidgets().find((x) => x.getObject().get('T').asString() === 'ref');
  assert.ok(w, 'the hidden field is kept');
  assert.equal(w!.getObject().get('V').asString(), 'secret 42', 'with its value');
  const fields = d.getTrailer().get('Root').get('AcroForm').get('Fields');
  const names: string[] = [];
  for (let i = 0; i < fields.length; i++) names.push(fields.get(i).get('T').asString());
  assert.ok(names.includes('ref'), '/AcroForm still lists the hidden field');
});

// 0.14.2 fix (D6): batch flatten took markups on a layer off the page and put
// back only the ones it baked - hidden ones and replies on a layer were deleted, and a visible one
// with no appearance stream was dropped too.

/** a page whose markups sit on a layer (turned on): visible with an appearance, visible with none,
 *  hidden, a reply - and, with no layer, a hidden one and a file attachment */
function layered(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const ocg = d.addObject(d.newDictionary());
  ocg.put('Type', d.newName('OCG')); ocg.put('Name', d.newString('Markups'));
  const ocp = d.newDictionary(); const ocgs = d.newArray(); ocgs.push(ocg); ocp.put('OCGs', ocgs);
  const D = d.newDictionary(); const on = d.newArray(); on.push(ocg); D.put('ON', on); ocp.put('D', D);
  d.getTrailer().get('Root').put('OCProperties', ocp);
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const p = d.loadPage(0) as mupdf.PDFPage;
  const sq = (nm: string, r: number[], flags = 0, oc = true) => {
    const a = p.createAnnotation('Square');
    a.setRect(r); a.setColor([1, 0, 0]); a.setInteriorColor([1, 0, 0]); a.setFlags(flags); a.update();
    a.getObject().put('NM', d.newString(nm));
    if (oc) a.getObject().put('OC', ocg);
    return a;
  };
  sq('oc-ap', [100, 100, 200, 200]);
  const noap = sq('oc-noap', [300, 100, 400, 200]);
  sq('oc-hidden', [100, 400, 200, 500], 2);
  const plainHidden = sq('hidden', [300, 400, 400, 500], 2, false);
  const reply = sq('oc-reply', [100, 600, 200, 700]);
  reply.getObject().put('IRT', plainHidden.getObject());
  const fa = p.createAnnotation('FileAttachment');
  fa.setRect([500, 700, 520, 720]);
  fa.setFileSpec(d.addEmbeddedFile('bill.txt', 'text/plain', FILE, new Date(0), new Date(0)));
  fa.update();
  fa.getObject().put('NM', d.newString('attach'));
  const bytes = d.saveToBuffer('').asUint8Array().slice();
  // the one with no appearance stream: taken off after the save (update() would make one again)
  const d2 = mupdf.Document.openDocument(bytes, 'application/pdf') as mupdf.PDFDocument;
  const list = d2.findPage(0).get('Annots');
  for (let i = 0; i < list.length; i++) { const a = list.get(i).resolve(); if (a.get('NM').asString() === 'oc-noap') a.delete('AP'); }
  void noap;
  return d2.saveToBuffer('').asUint8Array().slice();
}

/** red at (x, y) - from the top left, as mupdf.js placed the markups - when drawn without markups */
function redAt(d: mupdf.Document, x: number, y: number): boolean {
  const pix = d.loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, false);
  const w = pix.getWidth(), px = pix.getPixels();
  const i = (Math.round(y) * w + Math.round(x)) * 3;
  return px[i] > 200 && px[i + 1] < 80 && px[i + 2] < 80;
}

test('D6: batch flatten bakes visible layer markups (with or without an appearance) and keeps the rest', () => {
  const src = layered();
  {
    const s = mupdf.Document.openDocument(src, 'application/pdf') as mupdf.PDFDocument;
    const a = s.findPage(0).get('Annots');
    for (let i = 0; i < a.length; i++) if (a.get(i).resolve().get('NM').asString() === 'oc-noap') assert.ok(a.get(i).resolve().get('AP').isNull(), 'the test markup has no appearance');
  }
  const out = mu.batchFlatten(src);
  const d = mupdf.Document.openDocument(out, 'application/pdf') as mupdf.PDFDocument;
  const list = d.findPage(0).get('Annots');
  const names: string[] = [];
  if (list.isArray()) for (let i = 0; i < list.length; i++) names.push(list.get(i).resolve().get('NM').asString());
  assert.ok(!names.includes('oc-ap') && !names.includes('oc-noap'), 'the visible layer markups were baked off the list: ' + names);
  assert.ok(redAt(d, 150, 150), 'the layer markup with an appearance is drawn in the content');
  assert.ok(redAt(d, 350, 150), 'the layer markup with no appearance is drawn in the content (made first)');
  for (const k of ['oc-hidden', 'oc-reply', 'hidden', 'attach']) assert.ok(names.includes(k), k + ' is still in the file: ' + names);
  const fa = (d.loadPage(0) as mupdf.PDFPage).getAnnotations().find((a) => a.getType() === 'FileAttachment');
  const bytes = fa && d.getEmbeddedFileContents(fa.getFileSpec());
  assert.deepEqual(bytes && [...bytes.asUint8Array()], [...FILE], 'the attachment keeps its file');
});

// 0.14.2 fix (D23): a held reply was put back even when the markup it answers was baked off the page,
// leaving a reply whose /IRT named a markup no longer there.

test('D23: batch flatten leaves out a held reply to a baked markup; a reply to a held one stays', () => {
  const s = mupdf.Document.openDocument(layered(), 'application/pdf') as mupdf.PDFDocument;
  const p = s.loadPage(0) as mupdf.PDFPage;
  const by = (nm: string) => p.getAnnotations().find((a) => a.getObject().get('NM').asString() === nm)!.getObject();
  const ocAp = by('oc-ap'), ocReply = by('oc-reply');
  const ocg = ocAp.get('OC');
  const add = (nm: string, r: number[], flags: number, oc: boolean, irt: mupdf.PDFObject) => {
    const a = p.createAnnotation('Square');
    a.setRect(r); a.setColor([1, 0, 0]); a.setFlags(flags); a.update();
    a.getObject().put('NM', s.newString(nm));
    if (oc) a.getObject().put('OC', ocg);
    a.getObject().put('IRT', irt);
    return a.getObject();
  };
  // a visible markup with no layer: MuPDF's bake draws it and takes it off the list
  const plain = p.createAnnotation('Square');
  plain.setRect([300, 600, 400, 700]); plain.setColor([1, 0, 0]); plain.update();
  plain.getObject().put('NM', s.newString('plain'));
  add('oc-orphan', [100, 300, 150, 350], 0, true, ocAp);
  add('hidden-orphan', [300, 300, 350, 350], 2, false, plain.getObject());
  add('oc-reply2', [450, 300, 500, 350], 0, true, ocReply);
  const src = s.saveToBuffer('').asUint8Array().slice();
  const out = mu.batchFlatten(src);
  const d = mupdf.Document.openDocument(out, 'application/pdf') as mupdf.PDFDocument;
  const list = d.findPage(0).get('Annots');
  const names: string[] = [];
  const nums = new Set<number>();
  if (list.isArray()) for (let i = 0; i < list.length; i++) { names.push(list.get(i).resolve().get('NM').asString()); nums.add(list.get(i).asIndirect()); }
  for (const k of ['oc-orphan', 'hidden-orphan', 'oc-ap', 'plain']) assert.ok(!names.includes(k), k + ' is not on the page: ' + names);
  for (const k of ['oc-reply', 'oc-reply2', 'hidden', 'oc-hidden', 'attach']) assert.ok(names.includes(k), k + ' is still in the file: ' + names);
  for (let i = 0; i < list.length; i++) {
    const irt = list.get(i).resolve().get('IRT');
    if (!irt.isNull()) assert.ok(nums.has(irt.asIndirect()), list.get(i).resolve().get('NM').asString() + ' answers a markup on the page');
  }
});
