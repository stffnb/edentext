// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A table's formulas go on reading the same cells when rows and columns come, go or move.
import { afterEach, describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { extensions, zoneExtensions } from '../../src/lib/editor/extensions';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { closeEditors } from '../openEditors';

afterEach(closeEditors);

// Name, quantity, price, total; below them the sum, a tenth of it and both.
const ITEMS = [['b', 2, 5], ['d', 3, 7], ['a', 4, 11], ['c', 5, 13]] as const;
const td = (text: string | number, formula = '') => `<td${formula && ` data-formula="${formula}"`}><p>${text}</p></td>`;
const HTML = `<table><tr>${['Item', 'Qty', 'Price', 'Total'].map((h) => td(h)).join('')}</tr>${ITEMS
  .map(([name, qty, price], i) => `<tr>${td(name)}${td(qty)}${td(price)}${td('', `B${i + 2}*C${i + 2}`)}</tr>`).join('')}
  <tr>${td('Net')}${td('')}${td('')}${td('', 'SUM(D2:D5)')}</tr><tr>${td('Tax')}${td('')}${td('')}${td('', 'ROUND(D6*0.1,2)')}</tr>
  <tr>${td('Gross')}${td('')}${td('')}${td('', 'D6+D7')}</tr></table><p>after</p>`;

const open = (exts = extensions as any[], html = HTML) => {
  const editor = new Editor({ element: document.createElement('div'), extensions: exts, content: html });
  editor.commands.setTextSelection(3);
  // Any edit counts the table the first time.
  editor.view.dispatch(editor.state.tr.insertText('!', editor.state.doc.content.size - 1).setMeta('addToHistory', false));
  return editor;
};
const tables = (doc: PMNode) => { const out: PMNode[] = []; doc.descendants((n) => { if (n.type.name === 'table') out.push(n); }); return out; };
const texts = (table: PMNode) => { const out: string[][] = []; table.forEach((row) => { const r: string[] = []; row.forEach((c) => { r.push(c.textContent); }); out.push(r); }); return out; };
const caret = (editor: Editor, text: string) => {
  let at = 0;
  editor.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === text) at = pos + 1; });
  editor.commands.setTextSelection(at);
};

// Every total is that of the amounts shown.
function right(editor: Editor, where: string) {
  const rows = texts(tables(editor.state.doc)[0]), col = (name: string) => rows[0].indexOf(name);
  const amount = (label: string) => Number(rows.find((r) => r[col('Item')] === label)![col('Total')]);
  let net = 0;
  for (const r of rows.slice(1)) if (r[col('Qty')]) {
    const total = Number(r[col('Qty')]) * Number(r[col('Price')]);
    expect(Number(r[col('Total')]), `${where}: ${r}`).toBe(total);
    net += total;
  }
  expect([amount('Net'), amount('Tax'), amount('Gross')], where).toEqual([net, expect.closeTo(net / 10), expect.closeTo(net * 1.1)]);
}

const EDITS: [string, string, (e: Editor) => boolean][] = [
  ...['b', 'd', 'c'].flatMap((name): [string, string, (e: Editor) => boolean][] => [
    ['row above', name, (e) => e.commands.addRowBefore()], ['row deleted', name, (e) => e.commands.deleteRow()],
  ]),
  ['row below', 'b', (e) => e.commands.addRowAfter()],
  ['row down', 'b', (e) => e.commands.moveRow(1)], ['row up', 'c', (e) => e.commands.moveRow(-1)],
  ['row out of the sum', 'c', (e) => e.commands.moveRow(1)],
  ['column before', 'Qty', (e) => e.commands.addColumnBefore()], ['column moved', 'Qty', (e) => e.commands.moveColumn('left')],
  ['column moved', 'Price', (e) => e.commands.moveColumn('right')], ['column split', 'Qty', (e) => e.commands.splitCellInto(2, 1)],
  ['row split', 'd', (e) => e.commands.splitCellInto(1, 2)],
];

describe.each([['the body', extensions as any[]], ['a header', zoneExtensions('', true) as any[]]])('in %s', (_, exts) => {
  it.each(EDITS)('formulas read the same cells after: %s (%s)', (name, at, edit) => {
    const editor = open(exts);
    right(editor, 'before');
    const before = editor.getJSON();
    caret(editor, at);
    expect(edit(editor)).toBe(true);
    if (name === 'row out of the sum') {
      const rows = texts(tables(editor.state.doc)[0]), net = rows.find((r) => r[0] === 'Net')!;
      expect(net[3]).toBe('75');
    } else if (!/split/.test(name)) right(editor, 'after');
    else expect(editor.state.doc.textContent).toContain('140');
    const after = editor.getJSON();
    if (exts !== extensions) return; // a zone's history is the document's
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.commands.redo();
    expect(editor.getJSON()).toEqual(after);
  });
});

it('a sort takes each line total along and leaves the sum its range', () => {
  const editor = open();
  caret(editor, 'b');
  const html = HTML.replace(/<tr><td><p>Net.*(?=<\/table>)/s, '').replace('<p>after</p>', '');
  editor.commands.setContent(html + '<p>x</p>');
  caret(editor, 'b');
  editor.commands.sortTable({ keys: [{ column: 0, descending: false, type: 'auto' }], headerRow: true });
  expect(texts(tables(editor.state.doc)[0]).map((r) => r.join(' '))).toEqual(['Item Qty Price Total', 'a 4 11 44', 'b 2 5 10', 'c 5 13 65', 'd 3 7 21']);
});

describe('a sort of the whole table', () => {
  const sum = ['Sum', '', 'SUM(C2:C4)'], items = [['c', 3, 'B2*2'], ['a', 1, 'B3*2'], ['b', 2, 'B4*2']];
  const table = (rows: (string | number)[][]) => `<table><tr>${['Name', 'In', 'Out'].map((h) => td(h)).join('')}</tr>${rows
    .map(([name, value, formula]) => `<tr>${td(name)}${td(value)}${td('', formula as string)}</tr>`).join('')}</table><p>x</p>`;
  const sorted = (rows: (string | number)[][], pick = (e: Editor) => caret(e, 'c'), descending = false) => {
    const editor = open(extensions, table(rows));
    pick(editor);
    const before = editor.getJSON();
    editor.commands.sortTable({ keys: [{ column: 0, descending, type: 'auto' }], headerRow: true });
    const out = texts(tables(editor.state.doc)[0]).slice(1);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    return out.map((r) => r.join(' ').trim());
  };
  const inOrder = ['a 1 2', 'b 2 4', 'c 3 6'];

  it.each<[string, (string | number)[][], string[]]>([
    ['a sum, its tax and both', [...items, sum, ['Mw', '', 'ROUND(C5*0.5,2)'], ['Both', '', 'C5+C6']], ['Sum  12', 'Mw  6', 'Both  18']],
    ['SUM(ABOVE)', [...items, ['Sum', '', 'SUM(ABOVE)']], ['Sum  12']],
    ['the gross first', [...items, ['Both', '', 'C6+C7'], ['Mw', '', 'C7*0.5'], sum], ['Both  18', 'Mw  6', 'Sum  12']],
    ['two rates of one sum', [...items, sum, ['M1', 0.5, 'B6*C5'], ['M2', 0.25, 'B7*C5']], ['Sum  12', 'M1 0.5 6', 'M2 0.25 3']],
    ['empty rows around it', [...items, ['', '', ''], sum, ['', '', '']], ['', 'Sum  12', '']],
  ])('leaves %s at the end', (_, rows, end) => {
    expect(sorted(rows)).toEqual([...inOrder, ...end]);
    expect(sorted(rows, undefined, true)).toEqual([...inOrder].reverse().concat(end));
  });

  it.each<[string, (string | number)[][], RegExp]>([
    ['shares of a sum below', [['c', 3, 'B2/B5'], ['a', 1, 'B3/B5'], ['b', 2, 'B4/B5'], ['Sum', 6, 'SUM(B2:B4)']], /^abcS$/],
    ['shares of all', [['c', 3, 'B2/SUM(B2:B4)'], ['a', 1, 'B3/SUM(B2:B4)'], ['b', 2, 'B4/SUM(B2:B4)']], /^abc$/],
    ['a running balance', [['c', 3, ''], ['a', 1, 'B3+C2'], ['b', 2, 'B4+C3'], ['d', 2, 'B5+C4'], sum], /^abcdS$/],
    ['one rate for all', [['c', 3, ''], ['b', 1, 'B3*B2'], ['a', 2, 'B4*B2']], /^abc$/],
  ])('takes for items: %s', (_, rows, order) => {
    expect(sorted(rows).map((r) => r[0] ?? '').join('')).toMatch(order);
  });

  it('sorts selected rows alone, as they are selected', () => {
    const cells = (from: number, to: number) => (e: Editor) => {
      const at = (r: number) => { let pos = 1; for (let i = 0; i < r; i++) pos += tables(e.state.doc)[0].child(i).nodeSize; return pos + 1; };
      e.commands.setCellSelection({ anchorCell: at(from), headCell: at(to) });
    };
    expect(sorted([...items, sum], cells(1, 2)).map((r) => r[0]).join('')).toBe('acbS');
    expect(sorted([...items, sum], cells(0, 4), true).map((r) => r[0]).join('')).toBe('cbaS');
    expect(sorted([...items, sum], cells(3, 4), true).map((r) => r[0]).join('')).toBe('caSb');
  });
});

it('a formula whose cell is gone is one in error, and undo brings it back', () => {
  const editor = open();
  caret(editor, 'Net');
  editor.commands.deleteRow();
  expect(texts(tables(editor.state.doc)[0]).slice(-2).every((r) => !/\d/.test(r[3]))).toBe(true);
  editor.commands.undo();
  right(editor, 'undone');
});

it('formulas reading ones below them leave the text around alone', () => {
  const editor = open(extensions, `<table>${['A3+1', 'A3+22', '', 'A5*2', ''].map((f, i) => `<tr>${td(f ? 'old result' : i === 2 ? 5 : 7, f)}</tr>`).join('')}</table><p>after the table</p>`);
  expect(texts(tables(editor.state.doc)[0]).flat()).toEqual(['6', '27', '5', '14', '7']);
  const chain = open(extensions, `<table>${['A2*10', 'A3*10', 'A4*10', ''].map((f) => `<tr>${td(f ? 'a long old result' : 7, f)}</tr>`).join('')}</table><p>after the table</p>`);
  expect(texts(tables(chain.state.doc)[0]).flat()).toEqual(['7000', '700', '70', '7']);
  expect(chain.state.doc.lastChild!.textContent).toBe('after the table!');
});

it('a table split and joined again', () => {
  const editor = open();
  caret(editor, 'Tax');
  editor.commands.splitTable();
  const [upper, lower] = tables(editor.state.doc);
  expect(texts(upper).at(-1)![3]).toBe('140');
  expect(texts(lower).every((r) => !/\d/.test(r[3]))).toBe(true);
});

// A direction counts what is added at its end, which the range it stands for does not.
const FILES: Record<string, (doc: any) => Promise<any>> = {
  ODT: async (doc) => importOdt(await buildOdt(doc)).content,
  DOCX: async (doc) => importDocx(await buildDocx(doc)).content,
};
const FEES = `<table><tr>${td('Fee')}${td('10')}</tr><tr>${td('Hire')}${td('20')}</tr><tr>${td('Sum')}${td('', 'SUM(ABOVE)')}</tr></table><p>after</p>`;
const MONTHS = `<table><tr>${td('10')}${td('20')}${td('', 'SUM(LEFT)*2')}</tr></table><p>after</p>`;
describe.each(Object.keys(FILES))('a total reopened from %s', (file) => {
  it.each<[string, string, string, (e: Editor) => boolean, string, string]>([
    ['a row below the last', FEES, 'Hire', (e) => e.commands.addRowAfter(), '30', '35'],
    ['a row above the total', FEES, 'Sum', (e) => e.commands.addRowBefore(), '30', '35'],
    ['a column after the last', MONTHS, '20', (e) => e.commands.addColumnAfter(), '60', '70'],
  ])('counts %s', async (_, html, at, edit, before, after) => {
    const editor = open(extensions, html);
    editor.commands.setContent(await FILES[file](editor.getJSON()));
    const total = () => texts(tables(editor.state.doc)[0]).at(-1)!.at(-1);
    expect(total()).toBe(before);
    caret(editor, at);
    expect(edit(editor)).toBe(true);
    const empty: number[] = [];
    tables(editor.state.doc)[0].descendants((n, pos) => { if (n.isTextblock && !n.content.size) empty.push(pos + 2); });
    for (const pos of empty.reverse()) editor.view.dispatch(editor.state.tr.insertText('5', pos));
    expect(total()).toBe(after);
  });
});
