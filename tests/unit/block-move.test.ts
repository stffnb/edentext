// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Moving paragraphs, list items, table rows and columns (Alt+Shift+arrows, the table
// ribbon), shifting heading levels and selecting a table's parts: each one undo step,
// a merged cell never cut, and a recorded move reverted whole by rejecting it.
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { NodeSelection } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { extensions } from '../../src/lib/editor/extensions';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';

let editor: Editor;
afterEach(() => { setRecordChanges(false); editor?.destroy(); });

// A test that opens several closes each: an editor left open checks spelling after the DOM is gone.
const open = (html: string) => {
  editor?.destroy();
  return (editor = new Editor({ element: document.createElement('div'), extensions, content: html }));
};

// The caret into the text `text`, at its first character.
function caretAt(text: string) {
  let at = -1;
  editor.state.doc.descendants((n, pos) => { if (at < 0 && n.isText && n.text!.includes(text)) at = pos + n.text!.indexOf(text); });
  editor.commands.setTextSelection(at);
}

const blocks = () => { const out: string[] = []; editor.state.doc.forEach((n) => n.textContent && out.push(n.textContent)); return out; };
const items = () => { const out: string[] = []; editor.state.doc.descendants((n) => { if (n.type.name === 'listItem') out.push(n.firstChild!.textContent); }); return out; };
const table = (): PMNode => { let t: PMNode | null = null; editor.state.doc.descendants((n) => { t ??= n.type.name === 'table' ? n : null; return !t; }); return t!; };
// The table's text as a grid, a merged cell repeated over its slots.
const grid = () => {
  const t = table(), map = TableMap.get(t);
  return Array.from({ length: map.height }, (_, r) => Array.from({ length: map.width }, (_, c) => t.nodeAt(map.map[r * map.width + c])!.textContent).join(''));
};
const row = (...cells: string[]) => `<tr>${cells.join('')}</tr>`;
const td = (text: string, span = '') => `<td${span}><p>${text}</p></td>`;

describe('moving paragraphs and list items', () => {
  it('moves a paragraph past its neighbour and back in one undo step each', () => {
    open('<p>one</p><p>two</p><p>three</p>');
    caretAt('three');
    expect(editor.commands.moveBlock(-1)).toBe(true);
    expect(blocks()).toEqual(['one', 'three', 'two']);
    expect(editor.state.selection.$from.parent.textContent).toBe('three');
    editor.commands.moveBlock(-1);
    expect(blocks()).toEqual(['three', 'one', 'two']);
    expect(editor.commands.moveBlock(-1)).toBe(false);
    editor.commands.undo();
    expect(blocks()).toEqual(['one', 'three', 'two']);
  });

  it('moves every paragraph the selection touches', () => {
    open('<p>one</p><p>two</p><p>three</p>');
    editor.commands.setTextSelection({ from: 2, to: 7 });
    editor.commands.moveBlock(1);
    expect(blocks()).toEqual(['three', 'one', 'two']);
  });

  it('moves a list item with its sub-list among its siblings', () => {
    open('<ul><li><p>a</p></li><li><p>b</p><ul><li><p>b1</p></li></ul></li><li><p>c</p></li></ul>');
    caretAt('b');
    editor.commands.moveBlock(1);
    expect(items()).toEqual(['a', 'c', 'b', 'b1']);
    caretAt('b1');
    expect(editor.commands.moveBlock(-1)).toBe(false);
  });

  it('is recorded as a move that rejecting takes back', async () => {
    setRecordChanges(true);
    open('<p>one</p><p>two</p>');
    caretAt('two');
    editor.commands.moveBlock(-1);
    await Promise.resolve();
    const changes = revisions(editor.state.doc);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.every((r) => r.moveId)).toBe(true);
    editor.commands.rejectRevisions(true);
    expect(blocks()).toEqual(['one', 'two']);
  });
});

describe('outline levels', () => {
  it('promotes and demotes headings with their style, within the levels', () => {
    open('<h2>Head</h2><p>text</p>');
    caretAt('Head');
    editor.commands.shiftOutlineLevel(-1);
    expect(editor.state.doc.firstChild!.attrs).toMatchObject({ level: 1, styleName: 'Heading 1' });
    expect(editor.commands.shiftOutlineLevel(-1)).toBe(false);
    caretAt('text');
    expect(editor.commands.shiftOutlineLevel(1)).toBe(false);
  });

  it('nests a list item one level deeper', () => {
    open('<ul><li><p>a</p></li><li><p>b</p></li></ul>');
    caretAt('b');
    editor.commands.shiftOutlineLevel(1);
    expect(editor.state.doc.firstChild!.childCount).toBe(1);
    editor.commands.shiftOutlineLevel(-1);
    expect(editor.state.doc.firstChild!.childCount).toBe(2);
  });
});

describe('moving table rows and columns', () => {
  it('moves a row by Alt+Shift+Up from its cell and keeps the caret in it', () => {
    open(`<table>${row(td('a'), td('b'))}${row(td('c'), td('d'))}${row(td('e'), td('f'))}</table>`);
    caretAt('f');
    editor.commands.moveBlock(-1);
    expect(grid()).toEqual(['ab', 'ef', 'cd']);
    expect(editor.state.selection.$from.parent.textContent).toBe('f');
    editor.commands.undo();
    expect(grid()).toEqual(['ab', 'cd', 'ef']);
  });

  it('moves past a merged band whole and refuses to cut one', () => {
    open(`<table>${row(td('a'), td('b'))}${row(td('m', ' rowspan="2"'), td('c'))}${row(td('d'))}${row(td('e'), td('f'))}</table>`);
    caretAt('e');
    editor.commands.moveRow(-1);
    expect(grid()).toEqual(['ab', 'ef', 'mc', 'md']);
    caretAt('c');
    expect(editor.commands.moveRow(-1)).toBe(false);
    expect(editor.can().moveRow(1)).toBe(false);
  });

  it('keeps a header row first', () => {
    open(`<table><tr><th><p>h</p></th><th><p>H</p></th></tr>${row(td('a'), td('b'))}${row(td('c'), td('d'))}</table>`);
    caretAt('a');
    expect(editor.commands.moveRow(-1)).toBe(false);
    caretAt('h');
    expect(editor.commands.moveRow(1)).toBe(false);
    caretAt('c');
    expect(editor.commands.moveRow(-1)).toBe(true);
  });

  it('moves a column with its widths, a spanning cell past whole, and passes unrecorded', async () => {
    setRecordChanges(true);
    open(`<table>${row(td('a'), td('b'), td('c'))}${row(td('wide', ' colspan="2"'), td('x'))}</table>`);
    caretAt('c');
    editor.commands.moveColumn('left');
    await Promise.resolve();
    expect(grid()).toEqual(['cab', 'xwidewide']);
    expect(revisions(editor.state.doc)).toEqual([]);
    caretAt('a');
    expect(editor.commands.moveColumn('right')).toBe(false);
  });
});

describe('selecting a table\'s parts', () => {
  it('selects the cell, row, column and table around the caret', () => {
    open(`<table>${row(td('a'), td('b'))}${row(td('c'), td('d'))}</table>`);
    const count = () => (editor.state.selection as CellSelection).ranges.length;
    caretAt('d');
    editor.commands.selectRow();
    expect(editor.state.selection).toBeInstanceOf(CellSelection);
    expect(count()).toBe(2);
    editor.commands.selectCell();
    expect(count()).toBe(1);
    editor.commands.selectColumn();
    expect(count()).toBe(2);
    editor.commands.selectTable();
    expect((editor.state.selection as NodeSelection).node?.type.name).toBe('table');
    // A table selected whole is all its cells to the other table commands.
    editor.commands.selectRow();
    expect(count()).toBe(4);
  });

  it('moves a whole selected table past the paragraph before it', () => {
    open(`<p>x</p><table>${row(td('a'))}</table><p>y</p>`);
    caretAt('a');
    editor.commands.selectTable();
    editor.commands.moveBlock(-1);
    expect(editor.state.doc.firstChild!.type.name).toBe('table');
    expect((editor.state.selection as NodeSelection).node?.type.name).toBe('table');
  });
});

describe('whole rows and columns on the clipboard', () => {
  // jsdom has no ClipboardEvent: a cut event with a stand-in clipboard.
  const cut = () => {
    const store: Record<string, string> = {};
    const event = Object.assign(new Event('cut', { bubbles: true, cancelable: true }), {
      clipboardData: {
        clearData: () => {}, getData: (type: string) => store[type] ?? '',
        setData: (type: string, value: string) => { store[type] = value; },
      },
    });
    editor.view.dom.dispatchEvent(event);
    return store['text/html'] ?? '';
  };
  const paste = (html: string) => editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
  const tables = () => { let n = 0; editor.state.doc.descendants((x) => { if (x.type.name === 'table') n++; }); return n; };
  const three = `<table>${row(td('a'), td('b'))}${row(td('c'), td('d'))}${row(td('e'), td('f'))}</table><p>z</p>`;

  it('cuts whole rows out, pastes them above the caret\'s row, one undo step each', () => {
    open(three);
    caretAt('c');
    editor.commands.selectRow();
    const html = cut();
    expect(grid()).toEqual(['ab', 'ef']);
    caretAt('a');
    paste(html);
    expect(grid()).toEqual(['cd', 'ab', 'ef']);
    editor.commands.undo();
    expect(grid()).toEqual(['ab', 'ef']);
    editor.commands.undo();
    expect(grid()).toEqual(['ab', 'cd', 'ef']);
  });

  it('cuts whole columns and whole tables, and only empties a cell range', () => {
    open(three);
    caretAt('b');
    editor.commands.selectColumn();
    cut();
    expect(grid()).toEqual(['a', 'c', 'e']);
    editor.commands.selectTable();
    editor.commands.selectRow();
    cut();
    expect(tables()).toBe(0);
    open(three);
    caretAt('a');
    editor.commands.selectCell();
    cut();
    expect(grid()).toEqual(['b', 'cd', 'ef']);
  });

  it('overwrites a selected range, and refuses where the width or a merged cell is in the way', () => {
    open(three);
    caretAt('a');
    editor.commands.selectRow();
    const { dom } = editor.view.serializeForClipboard(editor.state.selection.content());
    caretAt('e');
    editor.commands.selectRow();
    paste(dom.innerHTML);
    expect(grid()).toEqual(['ab', 'cd', 'ab']);
    open(`<table>${row(td('x'), td('y'), td('w'))}</table>`);
    caretAt('x');
    paste(dom.innerHTML);
    expect(editor.state.doc.firstChild!.childCount).toBe(1);
    open(`<table>${row(td('m', ' rowspan="2"'), td('p'))}${row(td('q'))}</table>`);
    caretAt('q');
    paste(dom.innerHTML);
    expect(grid()).toEqual(['mp', 'mq']);
  });

  it('records cut and pasted rows as table changes', async () => {
    setRecordChanges(true);
    open(three);
    caretAt('c');
    editor.commands.selectRow();
    const html = cut();
    await Promise.resolve();
    expect(grid()).toEqual(['ab', 'cd', 'ef']);
    caretAt('a');
    paste(html);
    await Promise.resolve();
    expect(grid()).toEqual(['cd', 'ab', 'cd', 'ef']);
    expect(revisions(editor.state.doc).length).toBeGreaterThan(1);
  });
});
