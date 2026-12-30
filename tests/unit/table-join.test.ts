// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whole tables split, joined, converted and kept apart: Split Table and Ctrl+Enter in a
// table, the empty paragraph between two tables deleted, Backspace/Delete beside a table
// or an index, Shift+arrows across a table, several rows inserted, text to table and back.
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { extensions } from '../../src/lib/editor/extensions';
import { cutTables, wholeTable } from '../../src/lib/editor/extensions/tableParts';
import { isHeaderStyled } from '../../src/lib/editor/extensions/tableHeaderRow';
import { activeBorderPresets } from '../../src/lib/editor/extensions/tableCellBorders';
import { currentCellName, guessFormula } from '../../src/lib/editor/extensions/tableFormula';
import { alignCells, cellAttr, repeatsHeader, toggleRepeatHeader } from '../../src/lib/components/tableCells';
import { builtinTableStyles } from '../../src/lib/styles/tableStyles';

let editor: Editor;
afterEach(() => { setRecordChanges(false); editor?.destroy(); });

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
    expect((editor.state.selection as NodeSelection).node.type.name).toBe('table');
  });

  // As in Word: what is typed next goes into the first new line, beside where the caret was.
  // `m` spans rows 1 and 2, `w` columns 1 and 2.
  const MERGED = '<table><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>d</td><td rowspan="2">m</td><td>f</td></tr><tr><td>g</td><td>i</td></tr><tr><td colspan="2">w</td><td>l</td></tr></table>';
  it.each([
    ['b', 'b', 'addRowAfter', 'a,b,c/,X,/d,m,f/g,i/w,l'],
    ['b', 'b', 'addRowBefore', ',X,/a,b,c/d,m,f/g,i/w,l'],
    ['f', 'f', 'addRowAfter', 'a,b,c/d,m,f/,X/g,i/w,l'],
    ['m', 'm', 'addRowAfter', 'a,b,c/d,m,f/g,i/,X,/w,l'],
    ['i', 'i', 'addColumnBefore', 'a,b,,c/d,m,,f/g,X,i/w,,l'],
    ['g', 'g', 'addColumnAfter', 'a,,b,c/d,,m,f/g,X,i/w,l'],
    ['w', 'w', 'addColumnAfter', 'a,b,,c/d,m,,f/g,,i/w,X,l'],
    ['a', 'd', 'addRowAfter', 'a,b,c/d,m,f/X,/,/g,i/w,l'],
    ['a', 'b', 'addColumnBefore', 'X,,a,b,c/,,d,m,f/,,g,i/,,w,l'],
  ] as const)('from %s to %s, %s puts the caret into the new line, and undo back', (from, to, command, want) => {
    open(MERGED);
    caretAt(from);
    if (from !== to) {
      const cell = (text: string) => { caretAt(text); return editor.state.selection.$from.before(-1); };
      editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cell(from), cell(to))));
    }
    const { doc, selection } = editor.state;
    editor.commands[command]();
    editor.commands.insertContent('X');
    const rows: string[] = [];
    tables()[0].forEach((r) => rows.push(Array.from({ length: r.childCount }, (_, i) => r.child(i).textContent).join(',')));
    expect(rows.join('/')).toBe(want);
    while (!editor.state.doc.eq(doc)) expect(editor.commands.undo()).toBe(true);
    expect(editor.state.selection.toJSON()).toEqual(selection.toJSON());
  });

  it.each([['b', '<table><tr><td>a</td><td>b</td></tr></table>'], ['c', '<table><tr><td rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr></table>']])(
    'Tab past the last cell %s fills new rows from their first cell on', (last, html) => {
      open(html);
      caretAt(last);
      const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      for (const text of ['1', '2', '3', '4']) {
        expect(editor.view.someProp('handleKeyDown', (f) => f(editor.view, tab))).toBe(true);
        editor.commands.insertContent(text);
      }
      expect(tables()[0].textContent.slice(-4)).toBe('1234');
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
    // Runs that look the same are one text node, as an undo of a later edit would leave them.
    expect(editor.getJSON()).toEqual(editor.schema.nodeFromJSON(editor.getJSON()).toJSON());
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

// A table columnsFlow cut at a page (joinPrev) is one table to the reader and in the file.
describe('a table in parts, one per columns section', () => {
  const cut = () => {
    open('<p>x</p>');
    const cell = (t: string) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
    const part = (joinPrev: boolean, ...rows: string[]) => ({ type: 'columns', attrs: { count: 2 }, content: [
      { type: 'table', attrs: { joinPrev }, content: rows.map((r) => ({ type: 'tableRow', content: [...r].map(cell) })) }] });
    editor.chain().setMeta('addToHistory', false).setContent({ type: 'doc', content: [part(false, 'abc', 'def'), part(true, 'ghi'), part(true, 'jkl'), { type: 'paragraph' }] }).run();
  };
  const parts = () => { const out: string[] = []; editor.state.doc.descendants((n) => { if (n.type.name !== 'table') return true; const rows: string[] = []; n.forEach((r) => rows.push(Array.from({ length: r.childCount }, (_, i) => r.child(i).textContent || '_').join(''))); out.push(rows.join('/')); return false; }); return out; };

  it.each([
    ['a column before', 'h', 'addColumnBefore', ['a_bc/d_ef', 'g_hi', 'j_kl']],
    ['a column after', 'c', 'addColumnAfter', ['abc_/def_', 'ghi_', 'jkl_']],
    ['a column less', 'k', 'deleteColumn', ['ac/df', 'gi', 'jl']],
  ] as const)('gets %s in every part, and one undo takes it back', (_name, at, command, want) => {
    cut();
    const before = editor.getJSON();
    caretAt(at);
    expect(editor.commands[command]()).toBe(true);
    expect(parts()).toEqual(want);
    if (command.startsWith('add')) {
      const { $from } = editor.state.selection;
      expect([$from.parent.textContent, $from.node(-2).textContent.includes(at)]).toEqual(['', true]);
    }
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });

  it.each(['addColumnAfter', 'deleteColumn'] as const)('takes %s back in every part when the recorded change is rejected', async (command) => {
    cut();
    const before = parts();
    setRecordChanges(true);
    caretAt('h');
    editor.commands[command]();
    await Promise.resolve();
    setRecordChanges(false);
    expect(new Set(revisions(editor.state.doc).map((r) => r.kind)).size).toBe(1);
    editor.commands.rejectRevisions();
    expect(parts()).toEqual(before);
  });

  it('deletes the columns a cell selection spans, and the table with all of them', () => {
    cut();
    const cell = (t: string) => { caretAt(t); return editor.state.selection.$from.before(-1); };
    const pick = (a: string, b: string) => { const [from, to] = [cell(a), cell(b)]; editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, from, to))); };
    pick('a', 'b');
    editor.commands.deleteColumn();
    expect(parts()).toEqual(['c/f', 'i', 'l']);
    pick('i', 'i');
    editor.commands.deleteColumn();
    expect(parts()).toEqual([]);
  });

  // Alone in its section, a table leaves the empty paragraph the section needs.
  const alone = (cutUp: boolean) => {
    if (cutUp) return cut();
    open('<p>x</p>');
    editor.chain().setMeta('addToHistory', false).setContent(`<p>x</p><div data-columns="2">${T(['a', 'b'], ['g', 'h'])}</div><p>y</p>`).run();
    expect(editor.state.doc.child(1).childCount).toBe(1);
  };

  it.each([
    ['the table', true, 'deleteTable'], ['all its columns', true, 'deleteColumn'],
    ['an uncut one', false, 'deleteTable'], ['all columns of an uncut one', false, 'deleteColumn'],
  ] as const)('deletes %s whole, in one undo step, and a recorded deletion can be rejected or accepted', async (_name, cutUp, command) => {
    alone(cutUp);
    const before = editor.state.doc.toJSON();
    const run = () => {
      if (command === 'deleteColumn') {
        const cell = (t: string) => { caretAt(t); return editor.state.selection.$from.before(-1); };
        const [from, to] = [cell('g'), cell(cutUp ? 'i' : 'h')];
        editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, from, to)));
      } else caretAt('h');
      expect(editor.commands[command]()).toBe(true);
    };
    run();
    expect(parts()).toEqual([]);
    expect(editor.state.doc.childCount).toBe(cutUp ? 2 : 3);
    editor.commands.undo();
    expect(editor.state.doc.toJSON()).toEqual(before);
    for (const answer of ['rejectRevisions', 'acceptRevisions'] as const) {
      setRecordChanges(true);
      run();
      await Promise.resolve();
      setRecordChanges(false);
      expect(new Set(revisions(editor.state.doc).map((r) => r.kind))).toEqual(new Set(['deletion']));
      editor.commands[answer](true);
      if (answer === 'rejectRevisions') expect(editor.state.doc.toJSON()).toEqual(before);
      else expect(parts()).toEqual([]);
    }
  });

  it('goes whole by a key when selected as a node, and keeps its rows when one part\'s cells are', () => {
    cut();
    caretAt('h');
    editor.commands.selectTable();
    key('Delete');
    expect(parts()).toEqual([]);
    cut();
    const cell = (t: string) => { caretAt(t); return editor.state.selection.$from.before(-1); };
    const [from, to] = [cell('g'), cell('i')];
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, from, to)));
    key('Delete');
    expect(parts()).toEqual(['abc/def', '___', 'jkl']);
  });

  it('is as wide everywhere once pasted cells widened one part', () => {
    cut();
    caretAt('i');
    editor.view.pasteHTML(T(['1', '2', '3', '4', '5']), new Event('paste') as ClipboardEvent);
    expect(parts()).toEqual(['abc____/def____', 'gh12345', 'jkl____']);
  });

  // Every table command on the cut table against the same table in one piece.
  const ROWS = ['dca', 'abc', 'zyx', 'fgh', 'mno', 'bpq'];
  const load = (cutUp: boolean, rows = ROWS, record = false) => {
    editor?.destroy();
    open('<p>x</p>');
    const cell = (t: string) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
    const table = (joinPrev: boolean, part: string[]) => ({ type: 'table', attrs: { joinPrev, marginLeft: 1, marginRight: 1 }, content: part.map((r) => ({ type: 'tableRow', content: [...r].map(cell) })) });
    const section = (...content: object[]) => ({ type: 'columns', attrs: { count: 2 }, content });
    const end = { type: 'paragraph', content: [{ type: 'text', text: 'E' }] };
    const content = cutUp ? [section(table(false, rows.slice(0, 2))), section(table(true, rows.slice(2, 4))), section(table(true, rows.slice(4)), end)] : [section(table(false, rows), end)];
    editor.chain().setMeta('addToHistory', false).setContent({ type: 'doc', content: [{ type: 'paragraph' }, ...content, { type: 'paragraph' }] }).run();
    setRecordChanges(record);
  };
  /** The blocks of the body, the parts of a cut table as one. */
  const blocks = () => {
    const out: object[] = [], cuts = cutTables(editor.state.doc);
    editor.state.doc.descendants((n, pos) => {
      if (n.type.name === 'columns') return true;
      const own = cuts.find((c) => c.some((p) => p.pos === pos));
      if (!own) out.push(n.toJSON());
      else if (own[0].pos === pos) out.push(wholeTable(own).toJSON());
      return false;
    });
    return out;
  };
  const cellOf = (t: string) => { caretAt(t); return editor.state.selection.$from.before(-1); };
  const pick = { 'the caret in a later part': () => caretAt('h'), 'the table selected': () => { caretAt('h'); editor.commands.selectTable(); },
    'a column selected': () => { caretAt('h'); editor.commands.selectColumn(); } };
  const pen = { widthPt: 3, color: '#FF0000', line: 'solid' } as const;
  const STYLE = Object.entries(builtinTableStyles()).find(([, s]) => Object.keys(s.regions).length > 3)![0];
  const styled = () => editor.chain().setMeta('addToHistory', false).setTableStyle(STYLE).run();
  const ALL: Record<string, () => unknown> = {
    'a column more': () => editor.commands.addColumnAfter(),
    'a column less': () => editor.commands.deleteColumn(),
    'a row more': () => editor.commands.addRowBefore(),
    'a row less': () => editor.commands.deleteRow(),
    'a moved row': () => editor.commands.moveRow('up'),
    'a moved column': () => editor.commands.moveColumn('left'),
    'a style': () => editor.commands.setTableStyle(STYLE),
    'a style option': () => { styled(); return editor.commands.setTableLook('lastRow', true); },
    'a styled row more': () => { styled(); return editor.commands.addRowAfter(); },
    'the header row': () => editor.commands.toggleHeaderRowStyle(),
    'the header column': () => editor.commands.toggleHeaderColumnStyle(),
    'repeated rows': () => toggleRepeatHeader(editor.chain(), editor.state).run(),
    'borders': () => editor.commands.setTableBorders('outer', pen),
    'a cell colour': () => editor.commands.setCellAttribute('backgroundColor', '#ff0000'),
    'cell alignment': () => alignCells(editor, 'middle', 'right'),
    'table alignment': () => editor.commands.setTableAlign('right'),
    'even columns': () => editor.commands.distributeColumns(),
    'a sort': () => editor.commands.sortTable({ keys: [{ column: 0, type: 'text', descending: false }], headerRow: false }),
    'text': () => editor.commands.tableToText('tab'),
    'bold text': () => editor.commands.toggleBold(),
    'a font size': () => editor.commands.setFontSize('20pt'),
    'a paragraph format': () => editor.commands.setParagraphStyle('Title'),
    'line spacing': () => editor.commands.setLineHeight('2'),
    'an indent': () => editor.commands.indentMore(),
    'a heading': () => editor.commands.toggleHeading({ level: 1 }),
    'no table': () => editor.commands.deleteTable(),
    'a split': () => editor.commands.splitTable(),
  };
  describe.each(Object.entries(pick))('with %s', (where, select) => {
    it.each(Object.entries(ALL))('%s as on the uncut table, in one undo step', (_name, run) => {
      const got = [true, false].map((cutUp) => {
        load(cutUp);
        select();
        // What the command before the last one did is no part of the step.
        const before = blocks();
        const ok = run();
        const after = blocks();
        // All rows selected have nowhere to move, and a caret keeps bold or a size for the next letter.
        if (ok && !(where.includes('caret') && /bold|size/.test(_name))) expect(after).not.toEqual(before);
        editor.commands.undo();
        if (!_name.includes('style')) expect(blocks()).toEqual(before);
        return { ok, after };
      });
      expect(got[0]).toEqual(got[1]);
    });
  });

  it('shows header row, borders and values as the uncut table does', () => {
    const read = (at: string) => { caretAt(at); return [isHeaderStyled(editor.state, 'row'), repeatsHeader(editor.state), activeBorderPresets(editor.state, pen), currentCellName(editor.state), guessFormula(editor.state)]; };
    const got = [true, false].map((cutUp) => {
      load(cutUp, ['123', '456', '789', 'fgh', 'mno', 'bpq']);
      caretAt('h');
      editor.commands.toggleHeaderRowStyle();
      const header = [read('1'), read('7'), read('h')];
      editor.commands.selectTable();
      editor.commands.setTableBorders('outer', pen);
      const whole = [activeBorderPresets(editor.state, pen), cellAttr(editor.state, 'backgroundColor')];
      return [header, whole, read('7')];
    });
    expect(got[0]).toEqual(got[1]);
  });

  it('sums over all its parts', () => {
    const sums = [true, false].map((cutUp) => {
      load(cutUp, ['1a', '2b', '4c', '8d', '9e', 'xy']);
      cellOf('x');
      editor.commands.setCellFormula('SUM(ABOVE)');
      return cutTables(editor.state.doc).at(-1)?.at(-1)?.node.lastChild!.firstChild!.textContent ?? editor.state.doc.child(1).firstChild!.lastChild!.firstChild!.textContent;
    });
    expect(sums).toEqual(['24', '24']);
  });

  it.each([false, true])('is replaced whole by what is inserted over it (recorded: %s)', async (record) => {
    const got: object[][][] = [];
    for (const cutUp of [true, false]) {
      load(cutUp, ROWS, record);
      pick['the table selected']();
      const before = blocks();
      editor.commands.insertContent('new');
      await Promise.resolve();
      setRecordChanges(false);
      const shown = blocks();
      if (record) expect(new Set(revisions(editor.state.doc).filter((r) => r.kind === 'deletion').flatMap((r) => [...r.text])).size).toBe(15);
      editor.commands.undo();
      expect(blocks()).toEqual(before);
      editor.commands.redo();
      if (record) editor.commands.acceptRevisions(true);
      got.push([record ? [] : shown, blocks()]);
    }
    expect(got[0]).toEqual(got[1]);
  });

  it.each(['copy', 'cut', 'Delete', 'Backspace'])('%s takes a selected column of every part', (how) => {
    const got = [true, false].map((cutUp) => {
      load(cutUp);
      pick['a column selected']();
      const data = new Map<string, string>();
      if (how === 'copy' || how === 'cut') {
        const event = Object.assign(new Event(how, { bubbles: true, cancelable: true }), { clipboardData: { clearData: () => data.clear(), setData: (k: string, v: string) => data.set(k, v), getData: () => '' } });
        editor.view.dom.dispatchEvent(event);
        expect(new DOMParser().parseFromString(data.get('text/html') ?? '', 'text/html').body.textContent).toBe('acxhoq');
      } else editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: how, bubbles: true, cancelable: true }));
      return blocks();
    });
    expect(got[0]).toEqual(got[1]);
  });

  it('shows every part as selected when the table is', () => {
    load(true);
    pick['the table selected']();
    expect(editor.view.dom.querySelectorAll('.tableWrapper.ProseMirror-selectednode')).toHaveLength(3);
    caretAt('h');
    expect(editor.view.dom.querySelectorAll('.tableWrapper.ProseMirror-selectednode')).toHaveLength(0);
  });

  it('shows a selected column in every part, for one command after the other, until another selection', () => {
    load(true);
    pick['a column selected']();
    const shown = () => [...editor.view.dom.querySelectorAll('.selectedCell')].map((el) => el.textContent).join('');
    expect(shown()).toBe('acxhoq');
    editor.commands.toggleBold();
    editor.chain().focus().setCellAttribute('backgroundColor', '#ff0000').run();
    expect(shown()).toBe('acxhoq');
    expect(JSON.stringify(blocks()).match(/"bold"/g)).toHaveLength(6);
    expect(JSON.stringify(blocks()).match(/"backgroundColor":"#ff0000"/g)!.length).toBeGreaterThanOrEqual(6);
    const { $anchorCell } = editor.state.selection as CellSelection;
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, $anchorCell.pos)));
    expect(shown()).toHaveLength(1);
  });

  // As the flow does it: the table in the section after the opening paragraph, cut behind `rows` rows.
  const cutAfterRow = (rows: number) => {
    const table = editor.state.doc.child(1).firstChild!;
    let at = 4;
    for (let i = 0; i < rows; i++) at += table.child(i).nodeSize;
    return editor.state.tr.split(at, 2, [{ type: editor.schema.nodes.columns, attrs: editor.state.doc.child(1).attrs }, { type: table.type, attrs: { ...table.attrs, joinPrev: true } }]);
  };
  it.each([
    ['a column', () => { caretAt('h'); editor.commands.selectColumn(); }, 'acxhoq'],
    ['cells', () => { caretAt('h'); editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellOf('b'), cellOf('h')))); }, 'bc'],
  ] as const)('%s stay selected as cells when the pages cut the table between them', (_name, select, want) => {
    load(false);
    select();
    editor.view.dispatch(cutAfterRow(2).setMeta('addToHistory', false).setMeta('columnsFlowTx', true));
    expect(cutTables(editor.state.doc)[0]).toHaveLength(2);
    expect(editor.state.selection).toBeInstanceOf(CellSelection);
    editor.commands.toggleBold();
    let bold = '';
    editor.state.doc.descendants((n) => { if (n.marks.some((m) => m.type.name === 'bold')) bold += n.text; });
    expect(bold).toBe(want);
  });

  it('stays selected, and gives its attributes back to undo, when the pages cut it anew', () => {
    load(false);
    pick['the table selected']();
    editor.commands.setTableAttributes({ altTitle: 'x' });
    editor.view.dispatch(cutAfterRow(1).setMeta('addToHistory', false).setMeta('columnsFlowTx', true));
    const titles = () => cutTables(editor.state.doc)[0].map((p) => p.node.attrs.altTitle);
    expect(titles()).toEqual(['x', 'x']);
    expect((editor.state.selection as NodeSelection).node?.type.name).toBe('table');
    editor.commands.undo();
    expect(titles()).toEqual([null, null]);
    editor.commands.redo();
    expect(titles()).toEqual(['x', 'x']);
  });
});
