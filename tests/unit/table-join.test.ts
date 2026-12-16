// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whole tables split, joined, converted and kept apart: Split Table and Ctrl+Enter in a
// table, the empty paragraph between two tables deleted, Backspace/Delete beside a table
// or an index, Shift+arrows across a table, several rows inserted, text to table and back.
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { extensions } from '../../src/lib/editor/extensions';

let editor: Editor;
afterEach(() => editor?.destroy());

const open = (html: string) => (editor = new Editor({ element: document.createElement('div'), extensions, content: html }));
const row = (...cells: string[]) => `<tr>${cells.map((c) => `<td><p>${c}</p></td>`).join('')}</tr>`;
const T = (...rows: string[][]) => `<table>${rows.map((r) => row(...r)).join('')}</table>`;

function caretAt(text: string, end = false) {
  let at = -1;
  editor.state.doc.descendants((n, pos) => { if (at < 0 && n.isText && n.text!.includes(text)) at = pos + n.text!.indexOf(text) + (end ? text.length : 0); });
  editor.commands.setTextSelection(at);
}
// The empty paragraph at the body's top level, `n`th one.
function caretInEmpty(n = 0) {
  let at = -1, seen = 0;
  editor.state.doc.forEach((b, pos) => { if (at < 0 && b.type.name === 'paragraph' && !b.content.size && seen++ === n) at = pos + 1; });
  editor.commands.setTextSelection(at);
}
const shape = () => { const out: string[] = []; editor.state.doc.forEach((b) => out.push(b.type.name === 'table' ? `T${b.childCount}x${TableMap.get(b).width}` : `p:${b.textContent}`)); return out; };
const tables = () => { const out: PMNode[] = []; editor.state.doc.forEach((b) => { if (b.type.name === 'table') out.push(b); }); return out; };
const key = (k: string, mods: KeyboardEventInit = {}) => editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods }));

describe('split table', () => {
  it('splits above the cursor row with a paragraph between, the caret in it', () => {
    open(`<p>x</p>${T(['a', 'b'], ['c', 'd'], ['e', 'f'])}<p>y</p>`);
    caretAt('c');
    expect(editor.commands.splitTable()).toBe(true);
    expect(shape()).toEqual(['p:x', 'T1x2', 'p:', 'T2x2', 'p:y']);
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    expect(editor.state.selection.$from.depth).toBe(1);
  });

  it('in the first row puts a paragraph before the table', () => {
    open(`<p>x</p>${T(['a', 'b'], ['c', 'd'])}`);
    caretAt('b');
    editor.commands.splitTable();
    expect(shape().slice(0, 3)).toEqual(['p:x', 'p:', 'T2x2']);
  });

  it('refuses where a merged cell spans the row boundary', () => {
    open(`<table><tr><td rowspan="2"><p>a</p></td><td><p>b</p></td></tr><tr><td><p>d</p></td></tr></table>`);
    caretAt('d');
    expect(editor.can().splitTable()).toBe(false);
  });

  it('Ctrl+Enter splits with a page break before the lower part', () => {
    open(`${T(['a'], ['c'])}<p>y</p>`);
    caretAt('c');
    expect(editor.commands.insertPageBreak()).toBe(true);
    const [upper, lower] = tables();
    expect(upper.attrs.breakBefore).toBeFalsy();
    expect(lower.attrs.breakBefore).toBe('page');
  });

  it('no page break in a nested table, where neither format keeps one', () => {
    open(`<table><tr><td>${T(['a'], ['c'])}</td></tr></table>`);
    caretAt('c');
    expect(editor.can().insertPageBreak()).toBe(false);
    expect(editor.can().splitTable()).toBe(true);
  });
});

describe('deleting between tables', () => {
  for (const k of ['Delete', 'Backspace']) {
    it(`${k} in the empty paragraph joins tables of equal width`, () => {
      open(`${T(['a', 'b'])}<p></p>${T(['c', 'd'], ['e', 'f'])}<p>y</p>`);
      caretInEmpty();
      key(k);
      expect(shape()).toEqual(['T3x2', 'p:y']);
      const $sel = editor.state.selection.$from;
      expect($sel.parent.textContent).toBe(k === 'Delete' ? 'c' : 'b');
    });
  }

  it('keeps the paragraph between tables of different widths', () => {
    open(`${T(['a', 'b'])}<p></p>${T(['c'])}<p>y</p>`);
    caretInEmpty();
    key('Delete');
    key('Backspace');
    expect(shape()).toEqual(['T1x2', 'p:', 'T1x1', 'p:y']);
  });

  it('Enter at the start of a table right after a table opens a paragraph between', () => {
    open(`${T(['a'])}${T(['c'])}<p>y</p>`);
    caretAt('c');
    key('Enter');
    expect(shape()).toEqual(['T1x1', 'p:', 'T1x1', 'p:y']);
  });
});

describe('Backspace and Delete beside a table or an index', () => {
  it('never take a table from the paragraph beside it', () => {
    open(`<p>x</p>${T(['a'])}<p>y</p>`);
    caretAt('y');
    key('Backspace');
    key('Backspace');
    caretAt('x', true);
    key('Delete');
    key('Delete');
    expect(shape()).toEqual(['p:x', 'T1x1', 'p:y']);
  });

  it('select an index first and delete it on the second press', () => {
    const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    editor = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [p('x'), { type: 'tableOfContents', attrs: { entries: [] } }, p('y')] } });
    caretAt('y');
    key('Backspace');
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    key('Backspace');
    expect(shape().some((s) => s.startsWith('p:') && s === 'p:y')).toBe(true);
    let toc = false;
    editor.state.doc.forEach((b) => { toc ||= b.type.name === 'tableOfContents'; });
    expect(toc).toBe(false);
  });
});

describe('several rows and columns at once', () => {
  it('inserts as many rows (columns) as are selected', () => {
    open(T(['a', 'b'], ['c', 'd'], ['e', 'f']));
    const cellPos = (text: string) => { let at = -1; editor.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === 'tableCell' && n.textContent === text) at = p; }); return at; };
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellPos('a'), cellPos('c'))));
    editor.commands.addRowAfter();
    expect(tables()[0].childCount).toBe(5);
    expect(tables()[0].child(4).textContent).toBe('ef');
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellPos('a'), cellPos('b'))));
    editor.commands.addColumnBefore();
    expect(TableMap.get(tables()[0]).width).toBe(4);
    editor.commands.setTextSelection(editor.state.selection.from);
    caretAt('e');
    editor.commands.addRowBefore();
    expect(tables()[0].childCount).toBe(6);
    // A table selected whole by its handle is an object, not a band of lines: one.
    let at = -1;
    editor.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === 'table') at = p; });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
    editor.chain().focus().addColumnRight().addRowAfter().run();
    expect([tables()[0].childCount, TableMap.get(tables()[0]).width]).toEqual([7, 5]);
  });
});

describe('whole rows and columns by key, select all in a table', () => {
  const cellPos = (text: string) => { let at = -1; editor.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === 'tableCell' && n.textContent === text) at = p; }); return at; };
  const cells = (a: string, b: string) => editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellPos(a), cellPos(b))));

  it('Backspace deletes whole rows and columns, Delete only empties them', () => {
    open(`${T(['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i'])}<p>y</p>`);
    cells('d', 'f');
    key('Delete');
    expect([tables()[0].childCount, tables()[0].child(1).textContent]).toEqual([3, '']);
    cells('b', 'h');
    key('Backspace');
    expect([TableMap.get(tables()[0]).width, tables()[0].textContent]).toEqual([2, 'acgi']);
    cells('a', 'c');
    key('Backspace');
    expect(tables()[0].childCount).toBe(2);
    // A plain cell range only empties, as before.
    cells('g', 'g');
    key('Backspace');
    expect(tables()[0].textContent).toBe('i');
  });

  it('Ctrl+A steps from the cell to the table to the document', () => {
    open(`<p>x</p>${T(['ab', ''], ['c', 'd'])}<p>y</p>`);
    caretAt('ab');
    key('a', { ctrlKey: true });
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('ab');
    key('a', { ctrlKey: true });
    expect((editor.state.selection as NodeSelection).node?.type.name).toBe('table');
    key('a', { ctrlKey: true });
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([0, editor.state.doc.content.size]);
    // Ctrl+Tab types a tab in a cell, where Tab moves on.
    caretAt('c', true);
    key('Tab', { ctrlKey: true });
    expect(tables()[0].child(1).child(0).textContent).toBe('c\t');
    // An empty cell has no text to select first.
    editor.commands.setTextSelection(cellPos('') + 2);
    key('a', { ctrlKey: true });
    expect((editor.state.selection as NodeSelection).node?.type.name).toBe('table');
  });
});

describe('Shift+arrows across a table', () => {
  it('extends the text selection past the whole table', () => {
    open(`<p>x</p>${T(['a'], ['c'])}<p>y</p>`);
    caretAt('x', true);
    const anchor = editor.state.selection.anchor;
    // jsdom has no layout: put the head into the table as the browser's move would.
    caretAt('a', true);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, anchor, editor.state.selection.head)));
    key('ArrowDown', { shiftKey: true });
    const sel = editor.state.selection;
    expect(sel).toBeInstanceOf(TextSelection);
    expect(sel.anchor).toBe(anchor);
    expect(sel.$head.parent.textContent).toBe('y');
  });
});

describe('convert text and tables', () => {
  it('text to table by tabs and back, marks kept', () => {
    const p = (...content: object[]) => ({ type: 'paragraph', content });
    editor = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [
      p({ type: 'text', text: 'a\tb\tc' }), p({ type: 'text', text: 'd\t' }, { type: 'text', text: 'e', marks: [{ type: 'bold' }] }), p({ type: 'text', text: 'z' })] } });
    editor.commands.setTextSelection({ from: 2, to: 9 });
    expect(editor.commands.textToTable('tab')).toBe(true);
    expect(shape()).toEqual(['T2x3', 'p:z']);
    let bold = false;
    tables()[0].descendants((n) => { bold ||= n.marks.some((m) => m.type.name === 'bold'); });
    expect(bold).toBe(true);
    expect(editor.commands.tableToText('semicolon')).toBe(true);
    expect(shape()).toEqual(['p:a;b;c', 'p:d;e;', 'p:z']);
  });

  it('paragraphs fill the given number of columns row by row', () => {
    open('<p>1</p><p>2</p><p>3</p><p>z</p>');
    editor.commands.setTextSelection({ from: 1, to: 8 });
    editor.commands.textToTable('paragraph', 2);
    expect(shape()).toEqual(['T2x2', 'p:z']);
    editor.commands.tableToText('paragraph');
    expect(shape()).toEqual(['p:1', 'p:2', 'p:3', 'p:', 'p:z']);
  });

  it('refuses in a list item, where no table can go', () => {
    open('<ul><li><p>a\tb</p></li></ul>');
    editor.commands.setTextSelection(3);
    expect(editor.can().textToTable('tab')).toBe(false);
  });
});

describe('repeated header rows', () => {
  it('repeats the selected leading rows, and the toggle clears them', async () => {
    const { toggleRepeatHeader } = await import('../../src/lib/components/tableCells');
    open(T(['a'], ['b'], ['c']));
    const cellPos = (text: string) => { let at = -1; editor.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === 'tableCell' && n.textContent === text) at = p; }); return at; };
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellPos('a'), cellPos('b'))));
    toggleRepeatHeader(editor.chain(), editor.state).run();
    expect(tables()[0].attrs.repeatHeader).toBe(2);
    caretAt('a');
    toggleRepeatHeader(editor.chain(), editor.state).run();
    expect(tables()[0].attrs.repeatHeader).toBe(true);
    toggleRepeatHeader(editor.chain(), editor.state).run();
    expect(tables()[0].attrs.repeatHeader).toBeNull();
  });
});
