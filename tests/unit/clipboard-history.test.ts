// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The clipboard pane's history: this tab's copies and cuts, newest first, capped, kept in
// memory only, and pasted back through the editor's own paste with their formatting.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import History from '@tiptap/extension-history';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { TextSelection } from '@tiptap/pm/state';
import { undoDepth } from '@tiptap/pm/history';
import * as Y from 'yjs';
import { extensions } from '../../src/lib/editor/extensions';
import { attachYjsUndo } from '../../src/lib/editor/undoYjs';
import { Image } from '../../src/lib/editor/extensions/image';
import { Deletion, FormatChange, Insertion, TrackChanges, revisions } from '../../src/lib/editor/extensions/trackChanges';
import {
  CLIPBOARD_HISTORY_MAX, ClipboardHistory, clearClips, clipboardHistory, pasteClip, pasteClips, recordClip, removeClip,
} from '../../src/lib/editor/clipboardHistory.svelte';

const texts = () => clipboardHistory().map((i) => i.text);

function editor(html: string) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return new Editor({ element: el, extensions: [Document, Paragraph, Text, Bold, ClipboardHistory], content: html });
}

beforeEach(() => clearClips());

describe('clipboard history', () => {
  it('lists newest first, moves a repeat up and keeps the last ones only', () => {
    recordClip('<p>a</p>', 'a');
    recordClip('<p>b</p>', 'b');
    recordClip('<p>a</p>', 'a');
    expect(texts()).toEqual(['a', 'b']);
    for (let i = 0; i < CLIPBOARD_HISTORY_MAX + 5; i++) recordClip(`<p>${i}</p>`, String(i));
    expect(clipboardHistory()).toHaveLength(CLIPBOARD_HISTORY_MAX);
    expect(texts()[0]).toBe(String(CLIPBOARD_HISTORY_MAX + 4));
    recordClip('', '  ');
    expect(texts()[0]).toBe(String(CLIPBOARD_HISTORY_MAX + 4));
  });

  it('deletes one item or all', () => {
    recordClip('<p>a</p>', 'a');
    recordClip('<p>b</p>', 'b');
    removeClip(clipboardHistory().find((i) => i.text === 'a')!.id);
    expect(texts()).toEqual(['b']);
    clearClips();
    expect(clipboardHistory()).toEqual([]);
  });

  it('tells pictures and tables apart for the preview', () => {
    recordClip('<p><img src="data:image/png;base64,AAAA"></p>', '');
    recordClip('<table><tr><td>x</td></tr></table>', 'x');
    expect(clipboardHistory().map((i) => i.kind)).toEqual(['table', 'picture']);
    expect(clipboardHistory()[1].thumb).toBe('data:image/png;base64,AAAA');
  });

  it('never writes what was copied to storage', () => {
    const local = vi.spyOn(Storage.prototype, 'setItem');
    const ed = editor('<p>secret <strong>text</strong></p>');
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1, 12)));
    ed.view.dom.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(texts()).toEqual(['secret text']);
    expect(local).not.toHaveBeenCalled();
    local.mockRestore();
    ed.destroy();
  });

  it('records a copy and pastes it back with its formatting', () => {
    // jsdom has no ClipboardEvent, which ProseMirror's pasteHTML makes.
    vi.stubGlobal('ClipboardEvent', class extends Event { clipboardData = null; });
    const ed = editor('<p>plain <strong>bold</strong></p><p>tail</p>');
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1, 11)));
    ed.view.dom.dispatchEvent(new Event('copy', { bubbles: true }));
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, ed.state.doc.content.size - 1)));
    pasteClip(ed.view, clipboardHistory()[0]);
    expect(ed.getHTML()).toBe('<p>plain <strong>bold</strong></p><p>tailplain <strong>bold</strong></p>');
    ed.destroy();
    vi.unstubAllGlobals();
  });

  it('pastes all as one undo step, and one item, a delete or a clear as theirs', async () => {
    vi.stubGlobal('ClipboardEvent', class extends Event { clipboardData = null; });
    // jsdom lays nothing out; a paste's scroll asks for rectangles.
    const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
    Range.prototype.getClientRects ??= () => [rect] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect ??= () => rect as DOMRect;
    const run = async (recording: boolean) => {
      const el = document.createElement('div');
      document.body.appendChild(el);
      const ed = new Editor({
        element: el,
        extensions: [Document, Paragraph, Text, Bold, History, Image, Table, TableRow, TableCell, TableHeader, ClipboardHistory,
          Insertion, Deletion, FormatChange, TrackChanges.configure({ recording: () => recording, author: () => 'Ada' })],
        content: '<p>start</p>',
      });
      clearClips();
      recordClip('<p>one <strong>bold</strong></p>', 'one bold');
      recordClip('<p><img src="data:image/png;base64,AAAA"></p>', '');
      recordClip('<table><tr><td><p>cell</p></td></tr></table>', 'cell');
      ed.commands.focus('end');
      const before = ed.getJSON(), depth = undoDepth(ed.state);
      // Each transaction a second after the last, so only the paste's own grouping joins them.
      let now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
      await pasteClips(ed.view, [...clipboardHistory()].reverse());
      clock.mockRestore();
      const after = ed.getJSON();
      const types: string[] = [];
      ed.state.doc.descendants((n) => { types.push(n.type.name + (n.marks.some((m) => m.type.name === 'bold') ? ':bold' : '')); });
      expect(types).toEqual(expect.arrayContaining(['text:bold', 'image', 'table']));
      if (recording) expect(revisions(ed.state.doc).every((r) => r.kind === 'insertion' && r.author === 'Ada')).toBe(true);
      expect(undoDepth(ed.state)).toBe(depth + 1);
      ed.commands.undo();
      expect(ed.getJSON()).toEqual(before);
      ed.commands.redo();
      expect(ed.getJSON()).toEqual(after);
      // One item right after is a step of its own; the list's edits leave the history alone.
      await pasteClip(ed.view, clipboardHistory()[2]);
      expect(undoDepth(ed.state)).toBe(depth + 2);
      removeClip(clipboardHistory()[0].id);
      clearClips();
      expect(undoDepth(ed.state)).toBe(depth + 2);
      ed.commands.undo();
      expect(ed.getJSON()).toEqual(after);
      ed.destroy();
    };
    await run(false);
    await run(true);
    vi.unstubAllGlobals();
  });

  it('pastes all as one step of this client in a shared session', async () => {
    vi.stubGlobal('ClipboardEvent', class extends Event { clipboardData = null; });
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    const ed = new Editor({ extensions, content: '<p>start</p>' });
    const undo = attachYjsUndo(ed, new Y.Doc());
    recordClip('<p>one <strong>bold</strong></p>', 'one bold');
    recordClip('<table><tr><td><p>cell</p></td></tr></table>', 'cell');
    ed.commands.focus('end');
    const before = ed.getJSON(), stack = undo.undoManager.undoStack.length;
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
    await pasteClips(ed.view, [...clipboardHistory()].reverse());
    clock.mockRestore();
    expect(ed.state.doc.textContent).toContain('cell');
    expect(undo.undoManager.undoStack.length).toBe(stack + 1);
    ed.commands.undo();
    expect(ed.getJSON()).toEqual(before);
    undo.detach();
    ed.destroy();
    vi.unstubAllGlobals();
  });
});
