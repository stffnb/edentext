// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Moving and sorting paragraphs, list items, table rows and columns (Alt+Shift+arrows, the table
// ribbon), shifting heading levels and selecting a table's parts: each one undo step,
// a merged cell never cut, and a recorded move reverted whole by rejecting it.
import { closeGroup } from '../../src/lib/editor/undo';
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { NodeSelection } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { extensions, zoneExtensions } from '../../src/lib/editor/extensions';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { revisions, settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import { setTableLanguage } from '../../src/lib/storage/tableOptions.svelte';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { formatSdt } from '../../src/lib/utils/docxSdt';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { sortSetup } from '../../src/lib/editor/extensions/tableSort';
import { sortScope } from '../../src/lib/editor/extensions/paragraphSort';
import { genDoc, int, maybe, mulberry32, pick } from '../fuzzDoc';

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
    expect(editor.can().moveRow(1)).toBe(true);
    caretAt('e');
    expect(editor.commands.moveRow(1)).toBe(true);
    caretAt('d');
    expect(editor.commands.moveRow(1)).toBe(false);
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
    expect(editor.commands.moveColumn('right')).toBe(true);
    expect(grid()).toEqual(['cba', 'xwidewide']);
  });

  it('trades rows or columns under a cell merged over both, which stays where it is', () => {
    open(`<table>${row(td('t'), td('a'), td('b'))}${row(td('u'), td('all', ' colspan="2" colwidth="20,30"'))}${row(td('v'), td('c'), td('d'))}</table>`);
    caretAt('b');
    expect(editor.commands.moveColumn('left')).toBe(true);
    expect(grid()).toEqual(['tba', 'uallall', 'vdc']);
    editor.state.doc.descendants((n) => { if (n.attrs.colspan === 2) expect(n.attrs.colwidth).toEqual([30, 20]); });

    open(`<table>${row(td('h'), td('i'))}${row(td('side', ' rowspan="3"'), td('a'))}${row(td('b'))}${row(td('c'))}</table>`);
    for (const [text, dir, order] of [['c', -1, 'acb'], ['c', 1, 'abc'], ['a', 1, 'bac'], ['a', -1, 'abc']] as const) {
      caretAt(text);
      expect(editor.commands.moveRow(dir)).toBe(true);
      expect(grid()).toEqual(['hi', ...[...order].map((c) => `side${c}`)]);
      expect(editor.state.selection.$from.parent.textContent).toBe(text);
    }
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

describe('the sort dialog of a table', () => {
  it('names the columns by the first row and remembers a sort under it', () => {
    const keys = [{ column: 0, descending: false, type: 'auto' as const }];
    open(`<p>a</p><table>${row(td('Name'), td('A heading far too long for a list'), td(''))}${row(td('Zoe'), td('1'), td('2'))}${row(td('Ada'), td('3'), td('4'))}</table>`);
    caretAt('Zoe');
    const { headers, ...rest } = sortSetup(editor.state);
    expect(rest).toEqual({ columns: 3, column: 0, headerRow: false });
    expect([headers[0], headers[1].length <= 24, headers[2]]).toEqual(['Name', true, '']);
    editor.commands.sortTable({ keys, headerRow: true });
    editor.commands.insertContentAt(1, 'typed above ');
    caretAt('Zoe');
    expect([grid()[1].slice(0, 3), sortSetup(editor.state).headerRow]).toEqual(['Ada', true]);
    editor.commands.sortTable({ keys, headerRow: false });
    expect(sortSetup(editor.state).headerRow).toBe(false);
    open(`<table>${row('<th><p>Name</p></th>')}${row(td('Zoe'))}</table>`);
    caretAt('Zoe');
    expect(sortSetup(editor.state).headerRow).toBe(true);
  });
});

describe('sorting paragraphs', () => {
  // From the first character of `from` to the last of `to`.
  const selectText = (from: string, to: string) => {
    const at = (text: string) => { caretAt(text); return editor.state.selection.from; };
    const start = at(from);
    editor.commands.setTextSelection({ from: start, to: at(to) + to.length });
  };
  const paras = (list: string[]) => list.map((x) => `<p>${x}</p>`).join('');
  const texts = (doc: PMNode = editor.state.doc) => { const out: string[] = []; doc.descendants((n) => { if (n.isTextblock) out.push(n.textContent); }); return out; };

  it.each([
    ['umlauts by the language', ['Zebra', 'Äpfel', 'Apfel', 'Birne'], {}, ['Apfel', 'Äpfel', 'Birne', 'Zebra']],
    ['numbers by value, before text', ['b', '10', '9', '1.000,5'], {}, ['9', '10', '1.000,5', 'b']],
    ['dates by the day they name', ['03.12.2025', '15.01.2024', '01.02.2026'], {}, ['15.01.2024', '03.12.2025', '01.02.2026']],
    ['chapters part by part', ['2.1.1', '1.10', '1.2', '1.2.3'], {}, ['1.2', '1.2.3', '1.10', '2.1.1']],
    ['numbers as text', ['9', '10', '100'], { type: 'text' as const }, ['10', '100', '9']],
    ['downwards, the empty one last', ['a', '', 'c', 'b'], { descending: true }, ['c', 'b', 'a', '']],
    ['under a header', ['Names', 'b', 'a'], { header: true }, ['Names', 'a', 'b']],
  ])('%s', (_name, given, options, want) => {
    setTableLanguage('de');
    open(paras([...given, 'end']));
    editor.commands.setTextSelection({ from: 2, to: editor.state.doc.content.size - 6 });
    expect(editor.commands.sortParagraphs(options)).toBe(true);
    expect(texts()).toEqual([...want, 'end']);
    // The same blocks stay selected, and one undo puts all back.
    expect(editor.can().sortParagraphs()).toBe(true);
    editor.commands.undo();
    expect(texts()).toEqual([...given, 'end']);
  });

  it('sorts the caret\'s list level, each item with what is under it', () => {
    open('<p>x</p><ol start="4"><li><p>b</p><ol><li><p>2</p></li><li><p>1</p></li></ol></li><li><p>a</p></li></ol>');
    caretAt('b');
    editor.commands.sortParagraphs();
    expect(items()).toEqual(['a', 'b', '2', '1']);
    expect(editor.state.selection.$from.parent.textContent).toBe('b');
    expect(editor.state.doc.child(1).attrs.start).toBe(4);
    caretAt('2');
    editor.commands.sortParagraphs();
    expect(items()).toEqual(['a', 'b', '1', '2']);
  });

  it('sorts paragraphs selected in a cell, else the rows below the header', () => {
    open(`<table><tr><th><p>name</p></th><th><p>n</p></th></tr>${row(td('z</p><p>y'), td('1'))}${row(td('c'), td('2'))}</table>`);
    selectText('z', 'y');
    editor.commands.sortParagraphs();
    expect(texts()).toEqual(['name', 'n', 'y', 'z', '1', 'c', '2', '']);
    caretAt('2');
    editor.commands.sortParagraphs({ descending: true });
    expect(texts()).toEqual(['name', 'n', 'c', '2', 'y', 'z', '1', '']);
    // The caret stays in its row, and what was typed just before stays when the sort is undone.
    editor.commands.insertContent('5');
    editor.commands.sortParagraphs();
    // Sorting what is in order is no step of its own.
    editor.commands.sortParagraphs();
    editor.commands.undo();
    expect(texts()).toEqual(['name', 'n', 'c', '52', 'y', 'z', '1', '']);
  });

  it('is off where something would not move whole', () => {
    const off = (html: string, from: string, to: string) => { open(html); selectText(from, to); return !editor.can().sortParagraphs(); };
    expect(off(paras(['a', 'b']), 'a', 'a')).toBe(true);
    expect(off(`<p>b</p><table>${row(td('x'))}</table><p>a</p>`, 'b', 'a')).toBe(true);
    expect(off('<p>b</p><ul><li><p>x</p></li></ul>', 'b', 'x')).toBe(true);
    open(paras(['b', 'a']));
    caretAt('b');
    expect(editor.can().sortParagraphs()).toBe(false);
    editor.view.dispatch(editor.state.tr.setNodeAttribute(3, 'sectionBreak', { type: 'nextPage' }));
    selectText('b', 'a');
    expect(editor.can().sortParagraphs()).toBe(false);
  });

  it('keeps a content control in one piece', () => {
    const control = { docxSdt: formatSdt([{ k: '1', pr: '', was: '' }]) };
    const controlled = (held: string[]) => {
      open('');
      editor.commands.setContent({ type: 'doc', content: ['x', 'c', 'b', 'a', 'y'].map((text) => ({ type: 'paragraph', attrs: held.includes(text) ? control : {}, content: [{ type: 'text', text }] })) });
      selectText('c', 'a');
      return editor.can().sortParagraphs();
    };
    for (const [held, can] of [['b', true], ['cba', true], ['xcbay', true], ['cb', false], ['xc', false], ['ay', false]] as const) expect(controlled([...held]), held).toBe(can);
  });

  it('sorts the paragraphs of one note, its own number staying in front', async () => {
    const note = (text: string, label: string | null) => ({ type: 'note', attrs: { id: 'n', kind: 'footnote', label }, content: [{ type: 'text', text }] });
    open('');
    editor.commands.setContent({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'x' }, { type: 'noteRef', attrs: { id: 'n', kind: 'footnote', label: '*' } }] },
      { type: 'noteSection', content: [note('c', '*'), note('a', null), note('b', null)] },
    ] });
    selectText('c', 'b');
    editor.commands.sortParagraphs();
    const notes = (section: any) => section.content.map((n: any) => [n.content[0].text, n.attrs.label]);
    const want = [['a', '*'], ['b', null], ['c', null]];
    expect(notes(editor.getJSON().content!.at(-1))).toEqual(want);
    expect(notes((await importDocx(await buildDocx(editor.getJSON(), DEFAULT_MARGINS))).content.content.at(-1))).toEqual(want);
  });

  it('sorts in a header and in a column section', () => {
    open('');
    editor.destroy();
    editor = new Editor({ element: document.createElement('div'), extensions: zoneExtensions('', true), content: `${paras(['b', 'a'])}<ul><li><p>2</p></li><li><p>1</p></li></ul>` });
    selectText('b', 'a');
    editor.commands.sortParagraphs();
    caretAt('2');
    editor.commands.sortParagraphs();
    expect(texts().slice(0, 4)).toEqual(['a', 'b', '1', '2']);
    open('');
    editor.commands.setContent({ type: 'doc', content: [{ type: 'columns', attrs: { count: 2 }, content: ['b', 'a'].map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }] });
    selectText('b', 'a');
    editor.commands.sortParagraphs();
    expect(texts().slice(0, 2)).toEqual(['a', 'b']);
  });

  it('takes a note, a comment and a page break along', () => {
    open(paras(['b', 'a', 'end']));
    caretAt('b');
    editor.commands.insertNote('footnote');
    selectText('a', 'a');
    editor.commands.addComment({ author: 'A', text: 'note' });
    editor.commands.setTextSelection(editor.state.selection.to);
    editor.view.dispatch(editor.state.tr.setNodeAttribute(editor.state.selection.$from.before(), 'breakBefore', 'page'));
    const before = editor.state.doc.child(1), notes = editor.state.doc.lastChild!.toJSON();
    selectText('b', 'a');
    editor.commands.sortParagraphs();
    expect(editor.state.doc.child(0).eq(before)).toBe(true);
    expect(editor.state.doc.child(1).textContent).toContain('b');
    expect(editor.state.doc.lastChild!.toJSON()).toEqual(notes);
  });

  // Whatever a recording left on the paragraph marks, a sort must only reorder what settling gives.
  it.each<[string, string, (settle: () => Promise<void>) => Promise<void>, string?]>([
    ['typed after a paragraph', paras(['m', 'end']), async (settle) => {
      editor.commands.setTextSelection(2);
      for (const text of ['z', 'c', 'a']) { editor.commands.splitBlock(); await settle(); editor.view.dispatch(editor.state.tr.insertText(text)); await settle(); }
    }],
    ['typed, only the last ones sorted', paras(['m', 'end']), async (settle) => {
      editor.commands.setTextSelection(2);
      for (const text of ['z', 'c', 'a']) { editor.commands.splitBlock(); await settle(); editor.view.dispatch(editor.state.tr.insertText(text)); await settle(); }
    }, 'c'],
    ['deleted among others', paras(['m', 'z', 'c', 'end']), async (settle) => { editor.commands.deleteRange({ from: 2, to: 5 }); await settle(); }],
    ['deleted, only the last ones sorted', paras(['m', 'x', 'z', 'c', 'end']), async (settle) => { editor.commands.deleteRange({ from: 2, to: 8 }); await settle(); }, 'z'],
  ])('keeps recorded paragraphs settling as before: %s', async (_name, html, act, first) => {
    const settle = () => new Promise<void>((r) => setTimeout(r));
    open(html);
    setRecordChanges(true);
    await act(settle);
    const { doc } = editor.state, from = doc.child(0).textContent, last = doc.child(doc.childCount - 2).textContent;
    const ids = (d: PMNode) => new Set(revisions(d).map((r) => r.id));
    const both = (d: PMNode) => [true, false].map((accept) => texts(settledDoc(d, accept)));
    const before = both(doc), changes = ids(doc);
    selectText(first ?? from, last);
    expect(editor.commands.sortParagraphs()).toBe(true);
    await settle();
    expect(texts()).not.toEqual(texts(doc));
    expect(ids(editor.state.doc)).toEqual(changes);
    both(editor.state.doc).forEach((after, i) => expect(after.slice().sort()).toEqual(before[i].slice().sort()));
  });

  it('is off where a recorded join would take in another paragraph', async () => {
    open(paras(['bx', 'yc', 'a']));
    setRecordChanges(true);
    editor.commands.deleteRange({ from: 2, to: 6 });
    await new Promise((r) => setTimeout(r));
    selectText('b', 'a');
    expect(editor.can().sortParagraphs()).toBe(false);
  });

  it.each<[string, (doc: any) => Promise<any>]>([
    ['DOCX', async (doc) => importDocx(await buildDocx(doc, DEFAULT_MARGINS)).content],
    ['ODT', async (doc) => (await importOdt(await buildOdt(doc, DEFAULT_MARGINS))).content],
  ])('saves sorted lists with their start value and the numbering that goes on: %s', async (_name, trip) => {
    open('<ol start="5"><li><p>c</p></li><li><p>a</p><ul><li><p>under</p></li></ul></li><li><p>b</p></li></ol><p>mid</p><ol data-continue-numbering="true"><li><p>z</p></li><li><p>y</p></li></ol><p>end</p>');
    for (const at of ['c', 'z']) { caretAt(at); editor.commands.sortParagraphs(); }
    open(await trip(editor.getJSON()));
    expect(items()).toEqual(['a', 'under', 'b', 'c', 'y', 'z']);
    expect(editor.state.doc.firstChild!.attrs.start).toBe(5);
    expect(editor.state.doc.child(2).attrs.continueNumbering).toBe(true);
  });
});

// jsdom has no ResizeObserver; the text box's view only fits its frame with one.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

describe('spacing that belongs to a place', () => {
  type Attrs = Record<string, unknown>;
  const p = (text: string, attrs: Attrs = {}) => ({ type: 'paragraph', attrs, content: text ? [{ type: 'text', text }] : [] });
  const item = (...content: object[]) => ({ type: 'listItem', content });
  const ul = (...content: object[]) => ({ type: 'bulletList', content });
  const load = (...content: object[]) => { open(''); editor.commands.setContent({ type: 'doc', content: [...content, p('end')] }); };
  // Every text with the space stated above and below it.
  const spaces = () => { const out: string[] = []; editor.state.doc.descendants((n) => { if (n.isTextblock) out.push(`${n.textContent} ${n.attrs.spaceBefore ?? '-'}/${n.attrs.spaceAfter ?? '-'}`); }); return out.slice(0, -1); };
  // What is drawn above and below each text: the live rule's drops count as 0.
  const drawn = () => { const out: string[] = []; for (const el of Array.from(editor.view.dom.querySelectorAll<HTMLElement>('p'))) out.push(`${el.classList.contains('pm-ctx-before') ? '^' : ''}${el.textContent}${el.classList.contains('pm-ctx-after') ? '_' : ''}`); return out; };
  const web = (...names: string[]) => ul(...names.map((n, i) => item(p(n, { ...(i ? {} : { spaceBefore: 12 }), ...(i < names.length - 1 ? {} : { spaceAfter: 12 }) }))));
  // One undo gives back the very document.
  const once = (run: () => void) => {
    const before = editor.getJSON();
    const { dispatch } = editor.view;
    editor.view.dispatch = (tr) => { closeGroup(tr); dispatch.call(editor.view, tr); };
    run();
    editor.view.dispatch = dispatch;
    const after = spaces();
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.commands.redo();
    return after;
  };

  it('stays at the ends of a sorted list, and a second sort changes nothing', () => {
    load(web('c', 'b', 'a'));
    caretAt('c');
    expect(once(() => editor.commands.sortParagraphs())).toEqual(['a 12/-', 'b -/-', 'c -/12']);
    const sorted = editor.state.doc;
    editor.commands.sortParagraphs();
    expect(editor.state.doc.eq(sorted)).toBe(true);
    editor.commands.sortParagraphs({ descending: true });
    expect(spaces()).toEqual(['c 12/-', 'b -/-', 'a -/12']);
    expect(editor.state.selection.$from.parent.textContent).toBe('c');
  });

  it('stays below a sub-list that comes last, under a header and in selected paragraphs', () => {
    load(ul(item(p('b'), ul(item(p('b1')))), item(p('c')), item(p('a', { spaceAfter: 9 }))));
    caretAt('c');
    editor.commands.sortParagraphs({ descending: true });
    expect(spaces()).toEqual(['c -/-', 'b -/-', 'b1 -/-', 'a -/9']);
    load(ul(item(p('b'), ul(item(p('b1')))), item(p('a', { spaceAfter: 9 }))));
    caretAt('b');
    editor.commands.sortParagraphs();
    expect(spaces()).toEqual(['a -/-', 'b -/-', 'b1 -/9']);
    load(p('Head', { spaceAfter: 20 }), p('c'), p('b'), p('a', { spaceAfter: 9 }));
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 6 });
    editor.commands.sortParagraphs({ header: true });
    expect(spaces()).toEqual(['Head -/20', 'a -/-', 'b -/-', 'c -/9']);
  });

  it('goes along where one item was formatted by itself', () => {
    load(ul(item(p('c', { spaceAfter: 4 })), item(p('b')), item(p('a', { spaceAfter: 9 }))));
    caretAt('c');
    editor.commands.sortParagraphs();
    expect(spaces()).toEqual(['a -/9', 'b -/-', 'c -/4']);
    // Of two items, only wider space outside them is the list's own.
    load(ul(item(p('b', { spaceAfter: 9 })), item(p('a'))));
    caretAt('a');
    editor.commands.sortParagraphs();
    expect(spaces()).toEqual(['a -/-', 'b -/9']);
  });

  it('stays when an item is moved or added at either end', () => {
    load(web('a', 'b', 'c'));
    caretAt('c');
    expect(once(() => editor.commands.moveBlock(-1))).toEqual(['a 12/-', 'c -/-', 'b -/12']);
    caretAt('a');
    expect(once(() => editor.commands.moveBlock(1))).toEqual(['c 12/-', 'a -/-', 'b -/12']);
    editor.commands.setTextSelection(editor.state.selection.$from.end());
    caretAt('b');
    editor.commands.setTextSelection(editor.state.selection.$from.end());
    expect(once(() => editor.commands.splitListItem('listItem'))).toEqual(['c 12/-', 'a -/-', 'b -/-', ' -/12']);
    caretAt('c');
    expect(once(() => editor.commands.splitListItem('listItem'))).toEqual([' 12/-', 'c -/-', 'a -/-', 'b -/-', ' -/12']);
  });

  it('stays when the first or last item goes', () => {
    const cut = (text: string) => { let at = 0, size = 0; editor.state.doc.descendants((n, pos) => { if (n.type.name === 'listItem' && n.textContent === text) { at = pos; size = n.nodeSize; } }); caretAt(text); editor.view.dispatch(editor.state.tr.delete(at, at + size)); };
    load(web('a', 'b', 'c', 'd'));
    expect(once(() => cut('d'))).toEqual(['a 12/-', 'b -/-', 'c -/12']);
    expect(once(() => cut('a'))).toEqual(['b 12/-', 'c -/12']);
    load(web('a', 'b', ''));
    editor.commands.setTextSelection(editor.state.doc.content.size - 8);
    expect(editor.state.selection.$from.parent.textContent).toBe('');
    expect(once(() => editor.commands.liftListItem('listItem'))).toEqual(['a 12/-', 'b -/12', ' -/12']);
    load(web('a', 'b', 'c', 'd'));
    expect(once(() => cut('b'))).toEqual(['a 12/-', 'c -/-', 'd -/12']);
    caretAt('c');
    expect(once(() => editor.commands.liftListItem('listItem'))).toEqual(['a 12/-', 'c -/-', 'd -/12']);
  });

  it('goes along with an item changing its level, and never to the next list', () => {
    const sub = () => load(ul(item(p('a'), ul(item(p('x')), item(p('y', { spaceAfter: 12 }))))));
    sub();
    caretAt('y');
    expect(once(() => editor.commands.liftListItem('listItem'))).toEqual(['a -/-', 'x -/-', 'y -/12']);
    sub();
    caretAt('y');
    editor.commands.setTextSelection(editor.state.selection.$from.end());
    editor.commands.splitListItem('listItem');
    expect(once(() => editor.commands.splitListItem('listItem'))).toEqual(['a -/-', 'x -/-', 'y -/-', ' -/12']);
    load(web('a', 'b', 'c'), ul(item(p('m')), item(p('n'))));
    const size = editor.state.doc.child(0).nodeSize;
    editor.commands.setTextSelection({ from: 3, to: size - 3 });
    expect(once(() => editor.view.dispatch(editor.state.tr.delete(0, size)))).toEqual(['m -/-', 'n -/-']);
  });

  it('stays with a page break before the first item', () => {
    load(p('top'), ul(item(p('c', { breakBefore: 'page' })), item(p('b')), item(p('a'))));
    const breaks = () => { const out: string[] = []; editor.state.doc.descendants((n) => { if (n.attrs.breakBefore) out.push(n.textContent); }); return out; };
    caretAt('c');
    editor.commands.sortParagraphs();
    expect([items(), breaks()]).toEqual([['a', 'b', 'c'], ['a']]);
    editor.commands.moveBlock(-1);
    expect([items(), breaks()]).toEqual([['a', 'c', 'b'], ['a']]);
  });

  it('is a table\'s outer line too, for rows and columns', () => {
    const side = (name: string, thick: boolean) => `data-border-${name}="${thick ? '3pt solid #FF0000' : '0.5pt solid #0000FF'}"`;
    const cell = (text: string, r: number, c: number) => `<td ${[side('top', !r), side('bottom', r === 2), side('left', !c), side('right', c === 2)].join(' ')}><p>${text}</p></td>`;
    open(`<table>${[2, 1, 0].map((n, r) => row(...[2, 1, 0].map((m, c) => cell(`${n}${m}`, r, c)))).join('')}</table><p>z</p>`);
    const lines = () => table().children.map((r) => r.children.map((c) => ['Top', 'Bottom', 'Left', 'Right'].filter((s) => String(c.attrs[`border${s}`]).startsWith('3')).map((s) => s[0]).join('')).join(' ')).join(' / ');
    const framed = lines();
    expect(framed).toBe('TL T TR / L  R / BL B BR');
    const before = editor.getJSON();
    caretAt('22');
    for (const [run, first] of [
      [() => editor.commands.sortTable({ keys: [{ column: 0, descending: false, type: 'auto' }], headerRow: false }), '020100'],
      [() => editor.commands.moveRow(1), '121110'], [() => editor.commands.moveColumn('right'), '212220'],
    ] as const) {
      run();
      expect([grid()[0], lines()]).toEqual([first, framed]);
      editor.commands.undo();
      expect(editor.getJSON()).toEqual(before);
      caretAt('22');
    }
  });

  it('is dropped live between the items of a list, across levels and lists standing together', () => {
    const tight = (name: string) => p(name, { spaceBefore: 6, spaceAfter: 6, contextualSpacing: true });
    load(p('top'), ul(item(tight('b'), ul(item(tight('b1')))), item(tight('a'))), { type: 'orderedList', content: [item(tight('n'))] });
    expect(drawn()).toEqual(['top', 'b_', '^b1_', '^a_', '^n', 'end']);
    caretAt('b');
    editor.commands.sortParagraphs();
    expect(drawn()).toEqual(['top', 'a_', '^b_', '^b1_', '^n', 'end']);
    caretAt('n');
    editor.commands.setTextSelection(editor.state.selection.$from.end());
    const listed = editor.getJSON();
    editor.commands.splitListItem('listItem');
    expect(drawn()).toEqual(['top', 'a_', '^b_', '^b1_', '^n_', '^', 'end']);
    // Out of the list it is plain text again.
    editor.commands.liftListItem('listItem');
    expect(drawn()).toEqual(['top', 'a_', '^b_', '^b1_', '^n', '', 'end']);
    expect(editor.state.selection.$from.parent.attrs.contextualSpacing).toBeNull();
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(listed);
  });
});

describe('sorting in random documents', () => {
  // Each paragraph with all it holds, whatever its place; numbers, the change on a paragraph's
  // mark and the space or page break at the ends of what is sorted may belong to another place after a sort.
  const held = (doc: PMNode) => {
    const out: string[] = [];
    const plain = (json: any): any => (json.type === 'noteRef' ? { type: 'noteRef', id: json.attrs.id }
      : { ...json, attrs: { ...json.attrs, revMark: null, spaceBefore: null, spaceAfter: null, breakBefore: null }, content: json.content?.map(plain) });
    doc.descendants((n) => {
      // A formula names the cells it reads by their new places, and may read others there.
      if (n.attrs.formula) { out.push('formula'); return false; }
      if (n.isTextblock) out.push(JSON.stringify(n.type.name === 'note' ? { id: n.attrs.id, content: n.content } : plain(n.toJSON())));
      return !n.isTextblock;
    });
    return out.sort();
  };
  const results = (doc: PMNode) => {
    const out: string[] = [];
    doc.descendants((n) => { if (n.attrs.formula) out.push(n.textContent); });
    return out.sort().join('|');
  };
  // The space or break each text states; a sort may only trade it at the two ends.
  const spacing = (doc: PMNode, side: string) => {
    const out: string[] = [];
    doc.descendants((n) => { if (n.isTextblock) out.push(`${n.textContent}|${n.attrs[side] ?? ''}`); return !n.isTextblock && !n.attrs.formula; });
    return out.sort();
  };
  const values = (list: string[]) => list.map((x) => x.slice(x.lastIndexOf('|'))).sort();

  it('keeps every block, changes nothing the second time and goes back in one undo', () => {
    const sorted: Record<string, number> = {};
    for (let seed = 1; seed <= 75; seed++) {
      const r = mulberry32(seed);
      open('');
      editor.commands.setContent({ type: 'doc', content: [...genDoc(r).content, ...genDoc(r).content.filter((n: any) => n.type !== 'noteSection')] });
      const texts: number[] = [];
      editor.state.doc.descendants((n, pos) => { if (n.isTextblock) texts.push(pos + 1); return !n.isTextblock; });
      for (let i = 0; i < 12; i++) {
        const from = int(r, 0, texts.length - 1), to = maybe(r, 0.4) ? from : Math.min(texts.length - 1, from + int(r, 1, 6));
        const $to = editor.state.doc.resolve(texts[to]);
        editor.commands.setTextSelection({ from: texts[from], to: to === from ? texts[from] : $to.end() });
        const scope = sortScope(editor.state);
        if (!scope) continue;
        const kind = scope.kind === 'table' ? 'rows' : scope.units[0].type.name;
        const options = { descending: maybe(r, 0.5), type: pick(r, ['auto', 'text', 'number'] as const), header: maybe(r, 0.2) };
        const before = editor.state.doc, where = `seed ${seed}, ${from}-${to}, ${JSON.stringify(options)}`;
        editor.commands.sortParagraphs(options);
        const after = editor.state.doc;
        after.check();
        if (after.eq(before)) continue;
        sorted[kind] = (sorted[kind] ?? 0) + 1;
        expect(held(after), where).toEqual(held(before));
        for (const side of ['spaceBefore', 'spaceAfter', 'breakBefore']) {
          const was = spacing(before, side), is = spacing(after, side);
          expect(values(is), `${side}: ${where}`).toEqual(values(was));
          expect(is.filter((x, i) => x !== was[i]).length, `${side}: ${where}`).toBeLessThanOrEqual(2);
        }
        editor.commands.sortParagraphs(options);
        // A row moved into what its own formula reads sorts by another result the next time.
        if (results(after) === results(before)) expect(editor.state.doc.eq(after), `sorted twice: ${where}`).toBe(true);
        else if (!editor.state.doc.eq(after)) editor.commands.undo();
        editor.commands.undo();
        expect(editor.getJSON(), `undone: ${where}`).toEqual(before.toJSON());
      }
    }
    for (const kind of ['paragraph', 'listItem', 'rows']) expect(sorted[kind], kind).toBeGreaterThan(20);
  });
});
