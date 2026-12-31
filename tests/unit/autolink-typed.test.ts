// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Autolinking runs for typed text only; a typed URL followed by a space still links.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';

describe('autolink', () => {
  it('links a typed URL once a space follows it', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: '<p></p>' });
    editor.commands.insertContent('see www.example.com');
    editor.commands.insertContent(' ');
    const link = editor.getJSON().content?.[0].content?.find((n) => n.marks?.some((m) => m.type === 'link'));
    expect(link?.text).toBe('www.example.com');
    editor.destroy();
  });

  const linked = (editor: Editor) => JSON.stringify(editor.getJSON()).includes('"type":"link"');

  const links = (editor: Editor) => {
    const out: string[] = [];
    editor.state.doc.descendants((n) => { const m = n.marks.find((x) => x.type.name === 'link'); if (m) out.push(`${n.text}>${m.attrs.href}`); });
    return out.join(' ');
  };
  const typing = (content = '<p></p>') => new Editor({ element: document.createElement('div'), extensions, content });
  const key = (editor: Editor, name: string) => editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: name })));

  it.each([
    ['www.example.com,', 'www.example.com'], ['www.example.com.', 'www.example.com'], ['www.example.com…', 'www.example.com'],
    ['(www.example.com).', 'www.example.com'], ['www.example.com)', 'www.example.com'], ['„www.example.com“,', 'www.example.com'],
    ['https://example.com/a_(b)', 'https://example.com/a_(b)'], ['(https://example.com/a_(b)),', 'https://example.com/a_(b)'],
    ['ada@example.com;', 'ada@example.com'], ['z.B.', ''], ['…', ''], ['www.example.com,www', ''],
  ])('leaves the punctuation around an address out (%s)', (typed, want) => {
    const editor = typing();
    for (const c of `see ${typed}`) editor.view.dispatch(editor.state.tr.insertText(c));
    // Typed on, .co may still become .com; linkify takes … and curly quotes for an end.
    if (!/[“…]/.test(typed)) expect(links(editor)).toBe('');
    for (const end of [() => editor.view.dispatch(editor.state.tr.insertText(' ')), () => editor.commands.splitBlock()]) {
      const before = editor.state.doc;
      end();
      expect(links(editor).split('>')[0]).toBe(want);
      editor.commands.undo();
      editor.commands.setContent(before.toJSON());
      editor.commands.focus('end');
    }
    editor.destroy();
  });

  it('reads a text box and the paragraph it stands in apart', () => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    const editor = typing({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'next spring.' }, { type: 'textBox', content: [{ type: 'paragraph' }] }] }] } as never);
    editor.commands.setTextSelection(15);
    for (const c of 'Come and see www.example.com ') editor.view.dispatch(editor.state.tr.insertText(c));
    expect(links(editor)).toBe('www.example.com>https://www.example.com');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    for (const c of 'www.example.org ') editor.view.dispatch(editor.state.tr.insertText(c));
    expect(links(editor)).toBe('www.example.com>https://www.example.com www.example.org>https://www.example.org');
    editor.destroy();
  });

  it('links on leaving a cell with Tab what was typed last, and undo takes only the link', () => {
    const editor = typing('<table><tr><td><p></p></td><td><p>www.example.org</p></td><td><p></p></td></tr></table>');
    editor.commands.setTextSelection(4);
    editor.view.dispatch(editor.state.tr.insertText('www.example.com,'));
    key(editor, 'Tab');
    expect(links(editor)).toBe('www.example.com>https://www.example.com');
    expect(editor.state.selection.$from.parent.textContent).toBe('www.example.org');
    editor.commands.setTextSelection(editor.state.selection.to);
    key(editor, 'Tab');
    expect(links(editor)).toBe('www.example.com>https://www.example.com');
    editor.commands.undo();
    expect(links(editor)).toBe('');
    expect(editor.state.doc.textContent).toContain('www.example.com,');
    editor.destroy();
  });

  it('while recording leaves text that rejecting would keep', async () => {
    setRecordChanges(true);
    const editor = new Editor({ element: document.createElement('div'), extensions, content: '<p>see www.exampl</p>' });
    editor.commands.setTextSelection(15);
    editor.commands.insertContent('e.com');
    editor.commands.insertContent(' ');
    await Promise.resolve();
    expect(linked(editor)).toBe(false);
    setRecordChanges(false);
    editor.destroy();
  });

  it('while recording links what is all new, and rejecting takes it along', async () => {
    setRecordChanges(true);
    const editor = new Editor({ element: document.createElement('div'), extensions, content: '<p>see</p>' });
    editor.commands.setTextSelection(4);
    editor.commands.insertContent(' www.example.com');
    editor.commands.insertContent(' ');
    await Promise.resolve();
    expect(linked(editor)).toBe(true);
    setRecordChanges(false);
    editor.commands.rejectRevisions(true);
    expect(linked(editor)).toBe(false);
    editor.destroy();
  });

  it('while recording leaves the text between a move and its target alone', async () => {
    setRecordChanges(true);
    const editor = typing('<p>one</p><p>deeper bullet</p><p>two</p>');
    editor.commands.insertContentAt(10, '.');
    // A drop is one transaction that deletes at one end and inserts at the other.
    const { state } = editor, slice = state.doc.slice(1, 4);
    const tr = state.tr.delete(1, 4);
    const at = tr.mapping.map(state.doc.content.size - 1);
    editor.view.dispatch(tr.replace(at, at, slice).insertText(' ', tr.mapping.map(13)));
    await Promise.resolve();
   expect(links(editor)).toBe('');
    setRecordChanges(false);
    editor.destroy();
  });
});
