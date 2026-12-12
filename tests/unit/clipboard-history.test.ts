// The clipboard pane's history: this tab's copies and cuts, newest first, capped, kept in
// memory only, and pasted back through the editor's own paste with their formatting.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import { TextSelection } from '@tiptap/pm/state';
import {
  CLIPBOARD_HISTORY_MAX, ClipboardHistory, clearClips, clipboardHistory, pasteClip, recordClip, removeClip,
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
});
