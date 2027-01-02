// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Random everyday edits under recording: rejecting all gives the document back after every
// edit, accepting all what the same edits give unrecorded, a crash and an edit lost from the
// record count as well.
import { it, expect, afterEach } from 'vitest';
import { edit, open } from '../trackChangesCases';
import { check, checkFile, checkSaved, js, oneByOne, randomEdits, run, STARTS, tableEdits, linkEdits, type Op } from '../trackChangesRandom';
import { closeEditors } from '../openEditors';
import { revisions, settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { hasXmllint, validateDocx } from '../schemaValidate';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { mulberry32 } from '../fuzzDoc';

afterEach(() => { setRecordChanges(false); closeEditors(); });

const KEPT: [string, string, ...Op[]][] = [
  ['a list on a block behind a struck mark', 'paras', ['delEnd', 0.09, 0.97], ['ulSel', 0.8, 0.9]],
  ['a heading on a block behind a struck mark', 'pics', ['backStart', 0.93, 0.16], ['h1', 0.82, 0.88]],
  ['Delete over struck text up to the next block', 'heads', ['selDel', 0.27, 0.76], ['delEnd', 0.6, 0.96]],
  ['dragging up to a block with a page break', 'breaks', ['move', 0.02, 0.93]],
  ['dragging over a struck paragraph mark', 'list', ['delEnd', 0.09, 0.94], ['move', 0.28, 0.97]],
  ['a new block above pasted ones', 'runs', ['paste3', 0.86, 0.35], ['insC', 0.41, 0.44]],
  ['another style on a pasted block', 'pics', ['pasteC', 0.09, 0.48], ['style', 0.93, 0.49]],
  ['another style on the first of pasted blocks', 'pics', ['delEnd', 0.11, 0.11], ['paste3', 0.71, 0.4], ['style', 0.5, 0.41]],
  ['pasting over a pasted block', 'breaks', ['paste2', 0.36, 0.21], ['insC', 0.86, 0.88], ['backStart', 0.91, 0.4], ['selPaste', 0.35, 0.35]],
  ['another style above new text in an empty block', 'blanks', ['paste2', 0.77, 0.22], ['selEnter', 0.1, 0.67], ['h1', 0.42, 0.73]],
  ['dragging from the end of a block to the start of one', 'paras', ['move', 0.68, 0.82]],
  ['dragging items of a numbered list', 'num', ['move', 0.32, 0.97]],
  ['deleting from in front of columns into them', 'columns', ['selDel', 0.05, 0.62]],
  ['Delete at the end of a paragraph in front of columns', 'columns', ['delEnd', 0.1, 0.15]],
  ['Backspace at the start of the paragraph below columns', 'columns', ['delEnd', 0.72, 0.5], ['backStart', 0.72, 0.5]],
  ['dragging text from columns and below them into the columns', 'columns', ['move', 0.58, 0.41]],
  ['centring blocks from one behind a struck mark', 'blanks', ['selPaste', 0.1, 0.88], ['center', 0.33, 0.58]],
];
it.each(KEPT)('%s', async (_name, start, ...ops) => expect(await check(start, ops)).toBeNull());

it('random formats of tables, rows and cells', async () => {
  for (const [start, ops] of tableEdits(1)) expect(await check(start, ops), JSON.stringify([start, ...ops])).toBeNull();
});

it('random links', async () => {
  for (const [start, ops] of linkEdits(1)) expect(await check(start, ops), JSON.stringify([start, ...ops])).toBeNull();
}, 30000);

// Beside the text struck with the old link, typing takes the one the text has now.
it.each([
  ['taken off', (e: any) => e.commands.unsetLink(), []],
  ['changed', (e: any) => e.commands.setLink({ href: 'https://b.example/' }), ['https://b.example/']],
])('typing at the start of text whose link was %s', async (_name, act, want) => {
  for (const front of [true, false]) {
    const e = open('<p><a href="https://a.example/">abcd</a></p><p>end</p>');
    setRecordChanges(true);
    await edit(e, [(x) => x.commands.setTextSelection({ from: 1, to: 5 }), act, (x) => { if (front) x.commands.setTextSelection(1); else x.commands.setTextSelection(x.state.selection.from); }, (x) => x.view.dispatch(x.state.tr.insertText('X'))]);
    setRecordChanges(false);
    const links: string[] = [];
    settledDoc(e.state.doc, true).descendants((n: any) => { for (const m of n.marks) links.push(m.attrs.href); });
    expect(links).toEqual(want);
  }
});

it('keeps a format change through an ODT whatever its author and comment hold', async () => {
  const e = open('<p>abcd</p><p>end</p>');
  setRecordChanges(true);
  await edit(e, [(x) => x.commands.setTextAlign('center')]);
  setRecordChanges(false);
  e.commands.commentRevision(revisions(e.state.doc)[0].id, 'why {this}; calc(1) $$');
  expect(revisions(e.schema.nodeFromJSON(await odt(e.getJSON()))).map((r) => [r.kind, r.comment])).toEqual([['formatChange', 'why {this}; calc(1) $$']]);
});

it.each<[string, (doc: any) => Promise<any>]>([
  ['a DOCX', (doc) => docx(doc)],
  ['an ODT', (doc) => odt(doc)],
])('random formats of tables, rows and cells through %s', async (_name, file) => {
  for (const [start, ops] of tableEdits(2)) if (!ops.some(([op]) => op === 'delRow')) {
    expect(await checkFile(start, ops, file), JSON.stringify([start, ...ops])).toEqual({ reject: null, accept: null });
  }
}, 30000);

// An empty new row beside formatting of its text, or crossed by a new column, stays recorded.
it.each<[string, ...Op[]]>([
  ['a new row then bold', ['insRow', 0.62, 0.99], ['bold', 0.98, 0.58]],
  ['a new row and a new column', ['insRow', 0.08, 0.25], ['insCol', 0.83, 0.77]],
])('through an ODT: %s', async (_name, ...ops) => expect(await checkFile('table', ops, odt)).toEqual({ reject: null, accept: null }));

it('one change after the other rejects as all at once, in any order', async () => {
  const e = open(STARTS.blanks);
  setRecordChanges(true);
  await edit(e, [(x) => run(x, ['insC', 0.16, 0.08], true), (x) => run(x, ['paste', 0.04, 0.33], true)]);
  setRecordChanges(false);
  // The record that guards the old block against the new one above it is no change to list.
  expect([...new Set(revisions(e.state.doc).map((r) => r.kind))]).toEqual(['insertion']);
  await edit(e, [(x) => { x.commands.setTextSelection(6); return x.commands.setTextAlign('right'); }]);
  for (let seed = 1; seed < 5; seed++) expect(js(oneByOne(e.state.doc, false, mulberry32(seed)))).toEqual(js(settledDoc(e.state.doc, false)));
});

const docx = async (doc: any) => importDocx(await buildDocx(doc, DEFAULT_MARGINS)).content;
// Pending changes saved and reopened settle as they would have before.
const IN_FILES: [string, string, ...Op[]][] = [
  ['a centred paragraph above another', 'paras', ['insC', 0.41, 0.64]],
  ['a centred paragraph above an item', 'nested', ['insC', 0.41, 0.64]],
  ['centred paragraphs pasted above another', 'runs', ['pasteC2', 0.8, 0.38], ['del', 0.49, 0.75]],
  ['a centred paragraph above an empty one', 'blanks', ['insC', 0.58, 0.08]],
  ['an item taken out of its list', 'num', ['ol', 0.35, 0.88]],
  ['the first item taken out of its list', 'list', ['ul', 0.4, 0.5]],
  ['an indented item', 'list', ['in', 0.74, 0.26]],
  ['an item moved out a level', 'nested', ['out', 0.45, 0.5]],
  ['a list of another type', 'nested', ['ol', 0.3, 0.95]],
  ['two lists joined by a change of type', 'num', ['ol', 0.54, 0.88]],
  ['a heading pasted above a paragraph now in a list', 'paras', ['ul', 0.43, 0.99], ['pasteC', 0.49, 0.14]],
  ['a page break of a struck paragraph', 'breaks', ['selDel', 0.97, 0.61]],
  ['a page break typed above a paragraph', 'pics', ['pb', 0.71, 0.52]],
  ['a page break behind text dropped above a paragraph', 'pics', ['move', 0.04, 0.82], ['pb', 0.71, 0.52]],
  ['a list with a number of its own below a struck mark', 'num', ['delEnd', 0.58, 0.35]],
  ['bold text in a paragraph now a heading', 'runs', ['h1', 0.8, 0.79]],
  ['bold text struck in a paragraph now a heading', 'runs', ['h1', 0.49, 0.45], ['selDel', 0.83, 0.11]],
  ['bold taken off text struck later', 'paras', ['color', 0.74, 0.75], ['selDel', 0.28, 0.43], ['back', 0.96, 0.43]],
  ['two paragraphs pasted over the start of a list', 'list', ['selPaste', 0.03, 0.58]],
  ['two paragraphs pasted over the end of an item up to another list', 'num', ['enter', 0.83, 0.26], ['selPaste', 0.28, 0.62]],
  ['a paragraph now in a list of another type than the one below it', 'list', ['delEnd', 0.03, 0.38], ['ol', 0.14, 0.97]],
];
const odt = async (doc: any) => importOdt(await buildOdt(doc, DEFAULT_MARGINS)).content;
it.each(IN_FILES)('through files: %s', async (_name, start, ...ops) => {
  for (const file of [docx, odt]) expect(await checkFile(start, ops, file)).toEqual({ reject: null, accept: null });
});

// The former format in an ODT is JSON of our own: nothing in it reaches a style but a value.
it.each([
  ['no paragraph', { old: { type: 'table', attrs: {} } }],
  ['a fetched picture', { old: { type: 'paragraph', attrs: { backgroundColor: 'url(https://example.org/x)' } } }],
  ['a second declaration', { old: { type: 'paragraph', attrs: { textAlign: 'left; position: fixed' } } }],
  ['no JSON', null],
])('an ODT with a former format that is %s', async (_name, record) => {
  const files = unzipSync(await buildOdt({ type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center', revFormat: { id: 'a', author: 'A', date: '', old: { type: 'paragraph', attrs: {} } } }, content: [{ type: 'text', text: 'x' }] }] } as never, DEFAULT_MARGINS));
  const content = strFromU8(files['content.xml']), value = (record ? JSON.stringify(record) : '{').replace(/"/g, '&quot;');
  const read = (xml: string) => importOdt(zipSync({ ...files, 'content.xml': strToU8(xml) })).content as any;
  expect(read(content).content[0].attrs.revFormat).toBeTruthy();
  const p = read(content.replace(/(edentext:format-change=")[^"]*/, (_m, a) => a + value)).content[0];
  expect(p.attrs.revFormat).toBeUndefined();
  expect(p.attrs.textAlign).toBe('center');
});

it.each([[], [{ type: 'deletion', attrs: { id: 'b', author: 'A', date: '' } }]])('an ODT whose former character format is a link', async (...struck: object[]) => {
  const mark = { type: 'formatChange', attrs: { id: 'a', author: 'A', date: '', old: [{ type: 'italic' }] } };
  const files = unzipSync(await buildOdt({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'bold' }, mark, ...struck] }, { type: 'text', text: 'y' }] }] } as never, DEFAULT_MARGINS));
  const content = strFromU8(files['content.xml']), link = JSON.stringify([{ type: 'link', attrs: { href: 'javascript:1' } }]).replace(/"/g, '&quot;');
  const old = (xml: string) => (importOdt(zipSync({ ...files, 'content.xml': strToU8(xml) })).content as any)
    .content[0].content[0].marks.find((m: any) => m.type === 'formatChange').attrs.old;
  expect(old(content)).toEqual([{ type: 'italic' }]);
  const own = struck.length ? /(old&quot;:)\[.*?\](?=})/ : /(edentext:old=")[^"]*/;
  expect(own.test(content)).toBe(true);
  expect(old(content.replace(own, (_m, a) => a + link))).toBeNull();
});

const ITEMS = '<ol><li><p>one</p></li><li><p>two</p></li><li><p>three</p></li></ol>';
it.each([
  ['a cell', `<table><tbody><tr><td>${ITEMS}</td></tr></tbody></table><p>t</p>`],
  ['a text box', `<p>a</p><div data-textbox style="width: 200px; min-height: 90px">${ITEMS}</div><p>t</p>`],
])('through files: an item taken out of its list in %s', async (_name, html) => {
  const e = open(html);
  let at = 0;
  e.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === 'two') at = pos + 1; });
  setRecordChanges(true);
  await edit(e, [(x) => x.commands.setTextSelection(at), (x) => x.commands.toggleOrderedList()]);
  setRecordChanges(false);
  expect(revisions(e.state.doc)).toHaveLength(1);
  const files = unzipSync(await buildDocx(e.getJSON() as never, DEFAULT_MARGINS));
  if (hasXmllint) expect(validateDocx(files)).toEqual([]);
  // The old numbering is the list's own.
  const ids = [...strFromU8(files['word/document.xml']).split('<mc:Fallback>')[0].matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1]);
  expect(ids).toHaveLength(3);
  expect(ids[1]).toBe(ids[0]);
  for (const file of [docx, odt]) expect(await checkSaved(e, file)).toEqual({ reject: null, accept: null });
});

it.each([17, 21])('rejecting gives the document back, accepting the edits, seed %i', async (seed) => {
  const bad: string[] = [];
  for (const [start, ops] of randomEdits(seed)) {
    const res = await check(start, ops);
    if (res) bad.push(`${JSON.stringify([start, ...ops])}: ${res}`);
  }
  expect(bad).toEqual([]);
}, 30000);
