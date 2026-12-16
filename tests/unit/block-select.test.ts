// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Block (column) selection: copy gives the slices line by line, Delete removes each,
// typing replaces each, a pasted column fills them row by row, and every one of them is recorded while recording.
import { afterEach, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { open, select } from '../trackChangesCases';
import { BlockSelection, blockText, replaceBlock } from '../../src/lib/editor/extensions/blockSelect';
import { revisions } from '../../src/lib/editor/extensions/trackChanges';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';

const editors: Editor[] = [];
afterEach(() => { while (editors.length) editors.pop()!.destroy(); setRecordChanges(false); });

// Columns 2–4 of each of three lines: "bcd", "fgh", "jkl".
function columns() {
  const e = open('<p>abcde</p><p>efghi</p><p>ijklm</p>');
  editors.push(e);
  const spans: [number, number][] = [[2, 5], [9, 12], [16, 19]];
  e.view.dispatch(e.state.tr.setSelection(BlockSelection.from(e.state.doc, spans)!));
  return e;
}
const paras = (e: Editor) => e.state.doc.content.content.map((p) => p.textContent);
const settled = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

describe('block selection', () => {
  it('copies the slices one line each', () => {
    expect(blockText(columns().state)).toBe('bcd\nfgh\njkl');
  });

  it('keeps itself through an edit elsewhere', () => {
    const e = columns();
    e.view.dispatch(e.state.tr.insertText('x', 1));
    expect(e.state.selection).toBeInstanceOf(BlockSelection);
    expect(blockText(e.state)).toBe('bcd\nfgh\njkl');
  });

  it('deletes each slice, and typing replaces each', () => {
    const e = columns();
    e.view.dispatch(replaceBlock(e.state, '')!);
    expect(paras(e)).toEqual(['ae', 'ei', 'im']);
    const f = columns();
    f.view.dispatch(replaceBlock(f.state, '-')!);
    expect(paras(f)).toEqual(['a-e', 'e-i', 'i-m']);
  });

  it('pastes a column row by row, one line into every slice, and Enter breaks the last', () => {
    const paste = (e: Editor, text: string) => e.view.someProp('handlePaste', (f) => f(e.view,
      { clipboardData: { getData: () => text } } as unknown as ClipboardEvent, e.state.doc.slice(0)));
    for (const [text, want] of [['1\n2\n3\n', ['a1e', 'e2i', 'i3m']], ['1\r\n2', ['a1e', 'e2i', 'im']], ['x', ['axe', 'exi', 'ixm']]] as const) {
      const e = columns();
      expect(paste(e, text)).toBe(true);
      expect(paras(e)).toEqual(want);
      e.commands.undo();
      expect(paras(e)).toEqual(['abcde', 'efghi', 'ijklm']);
    }
    const e = columns();
    expect(e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'Enter' })))).toBe(true);
    expect(paras(e)).toEqual(['ae', 'ei', 'i', 'm']);
    e.commands.undo();
    expect(paras(e)).toEqual(['abcde', 'efghi', 'ijklm']);
  });

  it('undoes a column delete and a column typing in one step each', () => {
    for (const text of ['', 'xy']) {
      const e = columns();
      e.view.dispatch(replaceBlock(e.state, text)!);
      expect(e.commands.undo()).toBe(true);
      expect(paras(e)).toEqual(['abcde', 'efghi', 'ijklm']);
      expect(e.commands.redo()).toBe(true);
      expect(paras(e)).toEqual(text ? ['axye', 'exyi', 'ixym'] : ['ae', 'ei', 'im']);
    }
  });

  it('goes on typing and backspacing on every line until the caret moves, undone in one step', () => {
    const input = (e: Editor, t: string) => {
      const { from, to } = e.state.selection;
      return e.view.someProp('handleTextInput', (f) => f(e.view, from, to, t, () => e.state.tr.insertText(t, from, to)));
    };
    const backspace = (e: Editor) => e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'Backspace' })));
    const e = columns();
    for (const t of 'xyz') expect(input(e, t)).toBe(true);
    expect(backspace(e)).toBe(true);
    expect(paras(e)).toEqual(['axye', 'exyi', 'ixym']);
    expect(e.commands.undo()).toBe(true);
    expect(paras(e)).toEqual(['abcde', 'efghi', 'ijklm']);
    const f = columns();
    input(f, 'x');
    const head = f.state.selection.head;
    select(f, 1);
    select(f, head);
    expect(input(f, 'y')).toBeFalsy();
  });

  it('shows a caret on every other line while typing goes on, and Escape ends either mode untouched', () => {
    const input = (e: Editor, t: string) => {
      const { from, to } = e.state.selection;
      return e.view.someProp('handleTextInput', (f) => f(e.view, from, to, t, () => e.state.tr.insertText(t, from, to)));
    };
    const escape = (e: Editor) => e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'Escape' })));
    const e = columns();
    expect(escape(e)).toBe(true);
    expect(e.state.selection).not.toBeInstanceOf(BlockSelection);
    expect(paras(e)).toEqual(['abcde', 'efghi', 'ijklm']);
    expect(escape(e)).toBeFalsy();
    const f = columns();
    input(f, 'x');
    expect(f.view.dom.querySelectorAll('.block-caret')).toHaveLength(2);
    expect(escape(f)).toBe(true);
    expect(f.view.dom.querySelectorAll('.block-caret')).toHaveLength(0);
    expect(input(f, 'y')).toBeFalsy();
    expect(paras(f)).toEqual(['axe', 'exi', 'ixm']);
  });

  it('comes back as a block when a change to it is undone', () => {
    const e = columns();
    e.commands.toggleBold();
    e.commands.undo();
    expect(e.state.selection).toBeInstanceOf(BlockSelection);
    expect(blockText(e.state)).toBe('bcd\nfgh\njkl');
  });

  it('copies the slices of a text box without a separator before them', () => {
    const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const e = open({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 60 }, content: [p('abcd'), p('efgh')] }] }] });
    editors.push(e);
    const spans: [number, number][] = [];
    e.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent.length === 4) spans.push([pos + 2, pos + 4]); });
    e.view.dispatch(e.state.tr.setSelection(BlockSelection.from(e.state.doc, spans)!));
    expect(blockText(e.state)).toBe('bc\nfg');
  });

  it('keeps a slice across a table and a list, copying each cell slice on its own line', () => {
    const e = open('<table><tr><td><p>abcd</p></td><td><p>wxyz</p></td></tr></table><ul><li><p>lmno</p></li></ul>');
    editors.push(e);
    const spans: [number, number][] = [];
    e.state.doc.descendants((n, pos) => { if (n.isTextblock) spans.push([pos + 2, pos + 4]); return !n.isTextblock; });
    e.view.dispatch(e.state.tr.setSelection(BlockSelection.from(e.state.doc, spans)!));
    expect(blockText(e.state)).toBe('bc\nxy\nmn');
    e.view.dispatch(replaceBlock(e.state, '')!);
    expect(e.state.doc.textContent).toBe('adwzlo');
    e.commands.undo();
    expect(e.state.doc.textContent).toBe('abcdwxyzlmno');
  });

  it('records each slice while recording', async () => {
    setRecordChanges(true);
    const e = columns();
    e.view.dispatch(replaceBlock(e.state, '')!);
    await settled();
    expect(e.state.doc.textContent).toBe('abcdeefghiijklm');
    expect(revisions(e.state.doc).filter((r) => r.kind === 'deletion')).toHaveLength(3);
  });
});
