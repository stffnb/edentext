// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Several recorded edits of a table in a row: no edit may pass without its record, and
// rejecting all gives the document back. Single edits stand in track-changes-invariants.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { cells, edit, open } from '../trackChangesCases';
import { closeEditors } from '../openEditors';
import { mulberry32 } from '../fuzzDoc';
import { openAndSave } from '../docxAudit';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx, validateOdt } from '../schemaValidate';
import { checkSaved } from '../trackChangesRandom';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';

const grid = (...rows: string[][]) => `<p>top</p><table><tbody>${rows.map((row) =>
  `<tr>${row.map((c) => `<td${c.length > 1 ? ` colspan="${c.length}"` : ''}><p>${c}</p></td>`).join('')}</tr>`).join('')}</tbody></table><p>zum</p>`;
const PLAIN = grid(['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']);
const TITLE = grid(['abc'], ['d', 'e', 'f']);
const LOW = grid(['a', 'b', 'c'], ['d', 'e', 'f'], ['gh', 'i']);
const DOWN = PLAIN.replace('<td><p>d', '<td rowspan="2"><p>d').replace('<td><p>g</p></td>', '');
// Thick around, thin inside.
let nth = 0;
const FRAMED = PLAIN.replace(/<td>/g, () => {
  const r = Math.floor(nth / 3), c = nth++ % 3;
  return `<td ${Object.entries({ top: !r, bottom: r === 2, left: !c, right: c === 2 }).map(([side, outer]) => `data-border-${side}="${outer ? '3pt' : '0.5pt'} solid #000000"`).join(' ')}>`;
});

type Act = (e: Editor) => unknown;
const over = (from: number, to: number, act: Act): Act => (e) => { cells(from, to)(e); return act(e); };
const at = (find: string, act: Act, to = ''): Act => (e) => {
  const pos = (text: string) => { let p = -1; e.state.doc.descendants((n, i) => { if (p < 0 && n.isText && n.text!.includes(text)) p = i + n.text!.indexOf(text); }); return p; };
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, pos(find), to ? pos(to) : pos(find))));
  return act(e);
};
const deleteRow: Act = (e) => e.commands.deleteRow();
const deleteColumn: Act = (e) => e.commands.deleteColumn();
const type: Act = (e) => e.commands.insertContent('new');
const paste = (html: string): Act => (e) => e.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
const CELLS = '<table><tbody><tr><td><p>P</p></td><td><p>Q</p></td></tr><tr><td><p>R</p></td><td><p>S</p></td></tr></tbody></table>';

// Widths are filled in as columns come and go; a new list draws its own id.
const shape = (e: Editor) => JSON.parse(JSON.stringify(e.getJSON(), (k, v) => (k === 'colwidth' || k === 'id' ? undefined : v)));

async function record(html: string, steps: Act[]) {
  const lost = vi.spyOn(console, 'error').mockImplementation(() => {});
  const e = open(html), before = shape(e);
  setRecordChanges(true);
  await edit(e, steps);
  setRecordChanges(false);
  const errors = lost.mock.calls.map(String);
  lost.mockRestore();
  const recorded = e.getJSON();
  e.commands.acceptRevisions(true);
  const accepted = e.state.doc.textContent;
  e.commands.setContent(recorded);
  e.commands.rejectRevisions(true);
  return { before, errors, accepted, rejected: shape(e) };
}

afterEach(() => { setRecordChanges(false); closeEditors(); });

describe('recorded edits of a table', () => {
  it.each<[string, string, Act[], string]>([
    ['a column, then the rows under a merged title', TITLE, [at('d', deleteColumn), at('e', deleteRow)], 'topabczum'],
    ['a column, then every old row beside a new one', PLAIN, [at('a', deleteColumn), at('h', (e) => e.commands.addRowAfter()), over(0, 8, deleteRow)], 'topzum'],
    ['a struck row again, its column struck since', TITLE, [at('d', deleteRow), over(2, 2, deleteColumn), over(1, 3, deleteRow)], 'topabczum'],
    ['a column with new text in a merged cell of it', LOW, [over(1, 2, deleteColumn), at('gh', type), at('a', deleteColumn)], 'topnewghzum'],
    ['text typed into a struck column', PLAIN, [at('b', deleteColumn), at('e', type)], 'topacdnewfgizum'],
    ['cells pasted past the edge', PLAIN, [at('i', paste(CELLS))], 'topabcdefghPQRSzum'],
    ['cells pasted over a new column', grid(['a', 'b'], ['d', 'e']), [at('a', (e) => e.commands.addColumnAfter()), at('a', paste(CELLS))], 'topPQbRSezum'],
    ['a list item pasted at the start of a cell', PLAIN, [at('e', paste('<ul><li><p>new</p></li></ul>'))], 'topabcdnewefghizum'],
    ['a table pasted over a selection out of the table', LOW, [at('i', paste(`${CELLS}<p>new</p>`), 'um')], 'topabcdefghPQRSnewum'],
    ['a row a merged cell starts in', DOWN, [at('e', deleteRow)], 'topabcdhizum'],
    ['two rows, the lower with such a cell', DOWN, [over(0, 4, deleteRow)], 'topdhizum'],
    ['rows and columns at the edges of a framed table', FRAMED, [at('i', (e) => e.commands.addRowAfter()), at('i', (e) => e.commands.addColumnAfter()), at('a', deleteRow), at('d', deleteColumn)], 'topefhizum'],
  ])('%s', async (_name, html, steps, accepted) => {
    const run = await record(html, steps);
    expect(run.errors).toEqual([]);
    expect(run.rejected).toEqual(run.before);
    expect(run.accepted).toBe(accepted);
  });

  // It stays merged when rejected: merging passes unrecorded.
  it('a cell merged over several keeps the text of all of them, struck, when pasted', async () => {
    const run = await record(PLAIN, [at('e', paste('<table><tbody><tr><td rowspan="2"><p>P</p></td><td><p>Q</p></td></tr><tr><td><p>R</p></td></tr></tbody></table>'))]);
    expect(run.errors).toEqual([]);
    expect(run.accepted).toBe('topabcdPQgRzum');
    expect(JSON.stringify(run.rejected).match(/"text":"[a-z]+"/g)!.map((t) => t.slice(8, -1)).join('')).toBe('topabcdehfgizum');
  });

  const MERGED = '<p>top</p><table><tbody><tr><td colspan="2"><p>ab</p></td><td><p>c</p></td></tr><tr><td rowspan="2"><p>dg</p></td><td><p>e</p></td><td><p>f</p></td></tr><tr><td><p>h</p></td><td><p>i</p></td></tr></tbody></table><p>zum</p>';
  const fill = (color: string): Act => (e) => e.commands.setCellAttribute('backgroundColor', color);
  // Name, table, edits, the parts recorded.
  it.each<[string, string, Act[], string[]]>([
    ['a cell shaded twice', PLAIN, [at('a', fill('#ff0000')), at('a', fill('#00ff00'))], ['cell']],
    ['several cells shaded', PLAIN, [over(0, 4, fill('#ff0000'))], ['cell']],
    ['a shading taken back', PLAIN, [at('a', fill('#ff0000')), at('a', fill(null as never))], []],
    ['a row height', PLAIN, [at('d', (e) => e.commands.updateAttributes('tableRow', { rowHeight: 80 }))], ['row']],
    ['a table style', PLAIN, [at('d', (e) => e.commands.updateAttributes('table', { tableStyle: 'TableGrid', align: 'center' }))], ['table']],
    ['a header row', PLAIN, [at('a', (e) => e.commands.toggleHeaderRow())], ['cell']],
    ['a shaded cell of a new row', PLAIN, [at('a', (e) => e.commands.addRowAfter()), over(3, 3, fill('#ff0000'))], []],
    ['cells pasted over one across columns', MERGED, [at('ab', paste(CELLS))], ['cell']],
    ['cells pasted over one across rows', MERGED, [at('dg', paste(CELLS))], ['cell']],
  ])('the format of %s', async (_name, html, steps, parts) => {
    const e = open(html), before = shape(e);
    setRecordChanges(true);
    await edit(e, steps);
    setRecordChanges(false);
    const edited = shape(e), formats = revisions(e.state.doc).filter((r) => r.kind === 'formatChange');
    expect([...new Set(formats.map((r) => r.part))]).toEqual(parts);
    e.view.dispatch(closeHistory(e.state.tr));
    e.commands.rejectRevisions(true);
    expect(shape(e)).toEqual(before);
    e.commands.undo();
    expect(shape(e)).toEqual(edited);
  });

  it('a cell of several shaded at once settles alone by its selection', async () => {
    const e = open(PLAIN);
    setRecordChanges(true);
    await edit(e, [at('a', fill('#ff0000')), at('i', fill('#00ff00'))]);
    setRecordChanges(false);
    at('a', (x) => x.commands.rejectRevisions(false))(e);
    const fills: string[] = [];
    e.state.doc.descendants((n) => { if (n.attrs.backgroundColor) fills.push(n.textContent + n.attrs.backgroundColor); });
    expect(fills).toEqual(['i#00ff00']);
    expect(revisions(e.state.doc).map((r) => r.part)).toEqual(['cell']);
  });

  it('any order of rows, columns, cells and typing', async () => {
    const r = mulberry32(4), pick = (n: number) => Math.floor(r() * n);
    const acts: (() => Act)[] = [
      () => type, () => (e) => e.commands.splitBlock(), () => (e) => e.commands.addRowAfter(), () => (e) => e.commands.addColumnBefore(),
      () => deleteRow, () => deleteColumn, () => (e) => e.commands.deleteSelection(),
      () => (e) => { cells(0, 0)(e); return paste(CELLS)(e); },
    ];
    for (let run = 0; run < 60; run++) {
      const html = [PLAIN, TITLE, LOW][run % 3], names: number[] = [];
      const steps = Array.from({ length: 2 + pick(5) }, (): Act => {
        const kind = pick(acts.length), act = acts[kind](), [a, b, caret] = [r(), r(), r() < 0.5];
        names.push(kind);
        return (e) => {
          let count = 0;
          e.state.doc.descendants((n) => { if (n.type.spec.tableRole === 'cell') count++; });
          if (!count) return;
          const from = Math.floor(a * count);
          cells(from, caret ? from : Math.floor(b * count))(e);
          if (caret) e.view.dispatch(e.state.tr.setSelection(TextSelection.near(e.state.doc.resolve(e.state.selection.from))));
          act(e);
        };
      });
      const { before, errors, rejected } = await record(html, steps);
      expect(errors, `run ${run}: ${names}`).toEqual([]);
      expect(rejected, `run ${run}: ${names}`).toEqual(before);
      closeEditors();
    }
  });
});

// What takes a formula's place goes with the formula it replaced: as recorded, beside other
// changes, and after a reload.
describe('a recorded change of a cell that counts', () => {
  const SUMS = '<p>top</p><table><tbody><tr><td><p>x</p></td><td><p>2</p></td></tr><tr><td><p>y</p></td><td><p>5</p></td></tr><tr><td><p>z</p></td><td data-formula="SUM(B1:B2)"><p>7</p></td></tr></tbody></table><p>zum</p>';
  const COUNTS = '<table><tbody><tr><td data-formula="B1*3"><p>6</p></td></tr></tbody></table>', ONE = '<table><tbody><tr><td><p>P</p></td></tr></tbody></table>';
  const above = at('y', (e) => e.commands.addRowBefore());
  const last = (e: Editor) => { let cell = e.state.doc; e.state.doc.descendants((n) => { if (n.type.spec.tableRole === 'cell') cell = n; }); return cell; };
  const count = at('2', (e) => e.view.dispatch(e.state.tr.insertText('4', e.state.selection.from, e.state.selection.from + 1)));
  // Name, edits, the cell's formula and text once accepted.
  it.each<[string, Act[], string | null, string]>([
    ['text pasted over it', [over(5, 5, paste('<p>new</p>'))], null, 'new'],
    ['a list pasted over it', [over(5, 5, paste('<ul><li><p>new</p></li></ul>'))], null, 'new'],
    ['a cell pasted over it', [over(5, 5, paste(ONE))], null, 'P'],
    ['a cell pasted at the caret', [at('7', paste(ONE))], null, 'P'],
    ['another formula pasted over it', [over(5, 5, paste(COUNTS))], 'B1*3', '6'],
    ['two pastes', [over(5, 5, paste(COUNTS)), over(5, 5, paste('<p>new</p>'))], null, 'new'],
    ['a paste, then a row above', [over(5, 5, paste('<p>new</p>')), above], null, 'new'],
  ])('%s', async (_name, steps, formula, text) => {
    const run = await record(SUMS, steps);
    expect(run.errors).toEqual([]);
    expect(run.rejected).toEqual(run.before);

    const e = open(SUMS);
    setRecordChanges(true);
    await edit(e, steps);
    setRecordChanges(false);
    expect(revisions(e.state.doc).filter((r) => r.kind === 'formatChange')).toEqual([]);
    const doc = e.getJSON() as never;
    const files = [doc, (await importDocx(await buildDocx(doc, DEFAULT_MARGINS))).content, (await importOdt(await buildOdt(doc, DEFAULT_MARGINS))).content];
    for (const [i, content] of files.entries()) {
      e.commands.setContent(content as never);
      const read = e.getJSON();
      e.commands.acceptRevisions(true);
      expect([last(e).attrs.formula, last(e).textContent], `accepted ${i}`).toEqual([formula, text]);
      e.commands.setContent(read);
      // The cell's change alone: a new row stays, and the sum reads past it.
      e.commands.rejectRevision(revisions(e.state.doc).filter((r) => !r.table).map((r) => r.id));
      count(e);
      expect(last(e).textContent, `rejected ${i}`).toBe('9');
    }
  });

  it.each<[string, Act]>([
    ['typing over the result', at('7', (e) => e.view.dispatch(e.state.tr.insertText('new', e.state.selection.from, e.state.selection.from + 1)))],
    ['deleting the result', at('7', (e) => e.commands.deleteRange({ from: e.state.selection.from, to: e.state.selection.from + 1 }))],
    ['emptying the cell', over(5, 5, (e) => e.commands.deleteSelection())],
  ])('%s only calculates it again', async (_name, act) => {
    const run = await record(SUMS, [act]);
    expect(run.accepted).toBe('topx2y5z7zum');
    expect(run.rejected).toEqual(run.before);
    const e = open(SUMS);
    setRecordChanges(true);
    await edit(e, [act]);
    expect(revisions(e.state.doc)).toEqual([]);
  });

  it('a result in a struck row stays struck', async () => {
    const e = open(SUMS);
    setRecordChanges(true);
    await edit(e, [at('z', deleteRow), count]);
    expect(revisions(e.state.doc).filter((r) => r.kind === 'deletion').map((r) => r.text)).toEqual(['2', 'z9']);
  });

  it('undo and redo find each state again', async () => {
    const e = open(SUMS), states = [e.getJSON()];
    setRecordChanges(true);
    for (const step of [over(5, 5, paste('<p>new</p>')), above, (x: Editor) => x.commands.rejectRevisions(true)]) {
      e.view.dispatch(closeHistory(e.state.tr));
      await edit(e, [step]);
      states.push(e.getJSON());
    }
    for (const state of states.slice(0, -1).reverse()) { e.commands.undo(); expect(e.getJSON()).toEqual(state); }
    for (const state of states.slice(1)) { e.commands.redo(); expect(e.getJSON()).toEqual(state); }
  });
});

// Settled after a reload as before it: a column no word processor could reject under a merged
// cell, and a merged cell cells were pasted over.
describe('lines and spans of merged cells through files', () => {
  const files: Record<string, (doc: never) => Promise<{ content: unknown }>> = {
    DOCX: async (doc) => { const bytes = await buildDocx(doc, DEFAULT_MARGINS); if (hasXmllint) expect(validateDocx(unzipSync(bytes))).toEqual([]); return importDocx(bytes); },
    ODT: async (doc) => { const bytes = await buildOdt(doc, DEFAULT_MARGINS); if (hasXmllint) expect(validateOdt(unzipSync(bytes))).toEqual([]); return importOdt(bytes); },
  };
  const SQUARE = '<p>top</p><table><tbody><tr><td colspan="2" rowspan="2"><p>ab</p></td><td><p>c</p></td></tr><tr><td><p>f</p></td></tr><tr><td><p>g</p></td><td><p>h</p></td><td><p>i</p></td></tr></tbody></table><p>zum</p>';
  it.each<[string, string, Act[], string]>([
    ['an empty column inserted', TITLE, [at('d', (e) => e.commands.addColumnAfter())], 'column'],
    ['a column with new text', TITLE, [at('d', (e) => e.commands.addColumnAfter()), over(2, 2, type)], 'column'],
    ['a column deleted', TITLE, [at('e', deleteColumn)], 'column'],
    ['cells pasted over a title', TITLE, [at('abc', paste(CELLS))], 'cell'],
    ['cells pasted over a square', SQUARE, [at('ab', paste(CELLS))], 'cell'],
    ['cells pasted over a square with a new column', SQUARE, [at('g', (e) => e.commands.addColumnAfter()), at('ab', paste(CELLS))], 'cell'],
    ['a row a merged cell starts in deleted', DOWN, [at('e', deleteRow)], 'row'],
  ])('%s', async (_name, html, steps, kind) => {
    const e = open(html), before = shape(e);
    setRecordChanges(true);
    await edit(e, steps);
    setRecordChanges(false);
    const doc = e.getJSON() as never;
    e.commands.acceptRevisions(true);
    const accepted = e.state.doc.textContent;
    for (const [name, file] of Object.entries(files)) {
      const { content } = await file(doc);
      e.commands.setContent(content as never);
      expect(revisions(e.state.doc).some((r) => (r.table ?? r.part) === kind), name).toBe(true);
      const read = e.getJSON();
      e.commands.acceptRevisions(true);
      expect(e.state.doc.textContent, name).toBe(accepted);
      e.commands.setContent(read);
      e.commands.rejectRevisions(true);
      const grid = (x: Editor | object): string[] => { const out: string[] = []; JSON.stringify('getJSON' in x ? x.getJSON() : x, (_k, v) => { if (v?.type === 'tableCell') out.push(`${v.attrs?.colspan ?? 1}x${v.attrs?.rowspan ?? 1}:${JSON.stringify(v).match(/"text":"[^"]*"/g)}`); return v; }); return out; };
      expect(grid(e), name).toEqual(grid(before));
    }
  });
});

// Accepting w:del in w:trPr takes the row with all it holds.
it('a DOCX marks no row deleted that holds text which stays', async () => {
  const deleted = async (act: Act) => {
    const e = open(DOWN);
    setRecordChanges(true);
    await edit(e, [act]);
    setRecordChanges(false);
    return strFromU8(unzipSync(await buildDocx(e.getJSON() as never, DEFAULT_MARGINS))['word/document.xml']).split(/<w:trPr>(?:(?!<\/w:trPr>).)*<w:del /).length - 1;
  };
  expect([await deleted(at('b', deleteRow)), await deleted(at('e', deleteRow)), await deleted(over(0, 4, deleteRow))]).toEqual([1, 0, 1]);
});

// w:tblPrChange, w:trPrChange and w:tcPrChange as Word writes them.
describe('the former format of a table in a DOCX', () => {
  const by = 'w:id="7" w:author="Ann" w:date="2025-01-02T03:04:05Z"', shd = (fill: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
  const tc = (text: string, tcPr = '') => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${tcPr}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const file = (tblPr: string, trPr: string, tcPr: string, tail = '') => docxOf(`<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/>${tblPr}</w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>`
    + `<w:tr>${trPr}${tc('a', `<w:vMerge w:val="restart"/>${tcPr}`)}${tc('b')}</w:tr><w:tr>${tc('', '<w:vMerge/>')}${tc('c')}</w:tr></w:tbl><w:p/>${tail}`);
  const parts = (e: Editor) => { const out: [string, unknown][] = []; e.state.doc.descendants((n) => { if (n.attrs.revFormat && !n.isTextblock) out.push([n.type.name, n.attrs.revFormat]); }); return out; };

  it.each<[string, Uint8Array, [string, object][]]>([
    ['a cell', file('', '', `${shd('FF0000')}<w:tcPrChange ${by}><w:tcPr><w:tcW w:w="1500" w:type="dxa"/>${shd('00FF00')}</w:tcPr></w:tcPrChange>`), [['tableCell', { backgroundColor: '#00FF00' }]]],
    ['a row', file('', `<w:trPr><w:cantSplit/><w:trPrChange ${by}><w:trPr/></w:trPrChange></w:trPr>`, ''), [['tableRow', { cantSplit: null }]]],
    ['a table', file(`<w:jc w:val="center"/><w:tblPrChange ${by}><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr></w:tblPrChange>`, '', ''), [['table', { align: null, marginLeft: null, marginRight: 9.45 }]]],
    ['a cell whose width alone changed', file('', '', `<w:tcPrChange ${by}><w:tcPr><w:tcW w:w="1500" w:type="dxa"/></w:tcPr></w:tcPrChange>`), []],
  ])('is read: %s', (_name, bytes, want) => {
    const e = open(importDocx(bytes).content as never);
    expect(parts(e).map(([type, rev]) => [type, (rev as { old: { attrs: object } }).old.attrs])).toEqual(want);
    for (const [, rev] of parts(e)) expect(rev).toMatchObject({ author: 'Ann', date: '2025-01-02T03:04:05' });
  });

  it('is written schema-valid and rejects to the same table after reopening', async () => {
    const act = (attrs: object, type: string): Act => (e) => e.commands.updateAttributes(type, attrs);
    const e = open(PLAIN);
    setRecordChanges(true);
    await edit(e, [over(0, 1, (x) => x.commands.setCellAttribute('backgroundColor', '#ff0000')), at('d', act({ rowHeight: 80 }, 'tableRow')), at('d', act({ align: 'center', altTitle: 'T' }, 'table')), at('i', (x) => x.commands.setCellAttribute('verticalAlign', 'middle'))]);
    setRecordChanges(false);
    const files = unzipSync(await buildDocx(e.getJSON() as never, DEFAULT_MARGINS));
    if (hasXmllint) expect(validateDocx(files)).toEqual([]);
    const xml = strFromU8(files['word/document.xml']);
    expect(['tblPrChange', 'trPrChange', 'tcPrChange'].map((tag) => xml.split(`<w:${tag} `).length - 1)).toEqual([1, 3, 9]);
    expect(await checkSaved(e, async (doc) => importDocx(await buildDocx(doc as never, DEFAULT_MARGINS)).content)).toEqual({ reject: null, accept: null });
  });

  // Word brings a table with records on some rows only back with narrow columns.
  it.each<[string, string, Act[], number[]]>([
    ['a row', PLAIN, [at('d', (e) => e.commands.updateAttributes('tableRow', { rowHeight: 80 }))], [1, 1, 1]],
    ['a cell', PLAIN, [at('e', (e) => e.commands.setCellAttribute('verticalAlign', 'middle'))], [1, 1, 1]],
    ['a row under a merged cell', TITLE, [at('d', (e) => e.commands.updateAttributes('tableRow', { rowHeight: 80 }))], [1, 1]],
    ['the table', PLAIN, [at('d', (e) => e.commands.updateAttributes('table', { align: 'center', marginLeft: 3, marginRight: 3 }))], [1, 1, 1]],
    ['a row beside a new and a struck one', PLAIN, [at('d', (e) => e.commands.addRowAfter()), at('g', deleteRow), at('a', (e) => e.commands.updateAttributes('tableRow', { rowHeight: 80 }))], [1, 1, 1, 1]],
    ['a row beside a new column', PLAIN, [at('b', (e) => e.commands.addColumnAfter()), at('d', (e) => e.commands.updateAttributes('tableRow', { rowHeight: 80 }))], [1, 1, 1]],
    ['a new row alone', PLAIN, [at('d', (e) => e.commands.addRowAfter())], [0, 0, 0, 0]],
    ['the table, with a new row', PLAIN, [at('d', (e) => e.commands.addRowAfter()), at('d', (e) => e.commands.updateAttributes('table', { align: 'center', marginLeft: 3, marginRight: 3 }))], [1, 1, 1, 1]],
  ])('is on every row and cell: %s', async (_name, html, steps, rows) => {
    const e = open(html);
    setRecordChanges(true);
    await edit(e, steps);
    setRecordChanges(false);
    const files = unzipSync(await buildDocx(e.getJSON() as never, DEFAULT_MARGINS)), xml = strFromU8(files['word/document.xml']);
    if (hasXmllint) expect(validateDocx(files)).toEqual([]);
    const [head, ...lines] = xml.split(/<w:tr[ >]/), count = (text: string, tag: string) => text.split(`<w:${tag}`).length - 1;
    expect(count(head, 'tblPrChange ')).toBe(rows[0]);
    expect(lines.map((row) => count(row, 'trPrChange '))).toEqual(rows);
    for (const [r, row] of lines.entries()) {
      const former = [...row.matchAll(/<w:tcPrChange .*?<\/w:tcPrChange>/g)].map((m) => m[0]);
      expect(former.length).toBe(rows[r] ? count(row, 'tc>') - count(row, '/w:tc>') : 0);
      for (const cell of former) expect(cell).toMatch(/<w:tcW [^>]*w:w="\d+"/);
    }
    const again = open(importDocx(zipSync(files)).content as never), changed = (x: Editor) => parts(x).map(([type]) => type);
    expect(changed(again)).toEqual(changed(e));
  });

  it('is what rows and cells had under a style of the file', async () => {
    const styles = `<w:style w:type="table" w:customStyle="1" w:styleId="House"><w:name w:val="House Look"/><w:tcPr>${shd('00FF00')}</w:tcPr></w:style>`;
    const bytes = docxOf(`<w:tbl><w:tblPr><w:tblStyle w:val="House"/><w:tblW w:w="2000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${tc('a')}</w:tr></w:tbl><w:p/>`, { styles });
    const { files } = await openAndSave(bytes, 'docx', (e) => {
      setRecordChanges(true);
      at('a', (x) => x.commands.updateAttributes('table', { align: 'center' }))(e);
      at('a', (x) => x.commands.setCellAttribute('backgroundColor', '#ff0000'))(e);
      setRecordChanges(false);
    });
    if (hasXmllint) expect(validateDocx(files)).toEqual([]);
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).not.toContain('carried-table-style');
    expect(xml).toMatch(/<w:tblPrChange .*<w:tcPrChange /);
    const e = open(importDocx(zipSync(files)).content as never);
    e.commands.rejectRevisions(true);
    const table = e.state.doc.firstChild!;
    expect([table.attrs.tableStyle, table.attrs.align, table.firstChild!.firstChild!.attrs.backgroundColor]).toEqual(['House Look', null, '#00FF00']);
  });
});
