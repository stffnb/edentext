// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The right-click menu's contents (Word's text menu). Drives a real body editor so the
// entries are built against a live selection, exactly as Editor.svelte does.
import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions, zoneExtensions } from '../../src/lib/editor/extensions';
import { buildContextMenu, type MenuEntry } from '../../src/lib/editor/contextMenuItems';
import { commentDraft } from '../../src/lib/editor/extensions/comment';
import { setAi } from '../../src/lib/storage/ai.svelte';

type N = any;

function makeEditor(content: N) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return new Editor({ element: el, extensions, content });
}

const para = (text: string, marks?: N[]): N => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] }],
});

const labels = (entries: MenuEntry[]) =>
  entries.filter((e): e is Extract<MenuEntry, { kind: 'item' }> => e.kind === 'item').map((e) => e.label);

const item = (entries: MenuEntry[], label: string) =>
  entries.find((e): e is Extract<MenuEntry, { kind: 'item' }> => e.kind === 'item' && e.label === label);

describe('context menu items', () => {
  it('disables cut/copy without a selection and enables them with one', () => {
    const editor = makeEditor(para('Hello world'));
    editor.commands.setTextSelection(3);
    expect(item(buildContextMenu(editor), 'Cut')!.disabled).toBe(true);
    expect(item(buildContextMenu(editor), 'Copy')!.disabled).toBe(true);

    editor.commands.setTextSelection({ from: 1, to: 6 });
    expect(item(buildContextMenu(editor), 'Cut')!.disabled).toBe(false);
    expect(item(buildContextMenu(editor), 'Copy')!.disabled).toBe(false);
    editor.destroy();
  });

  it('shows spelling suggestions in the first section, above the clipboard', () => {
    const editor = makeEditor(para('Helo'));
    const plain = buildContextMenu(editor);
    expect(labels(plain)).not.toContain('Hello');

    const withSpell = buildContextMenu(editor, {
      spell: { suggestions: ['Hello', 'Halo'], onReplace: () => {}, onAdd: () => {}, onIgnore: () => {} },
    });
    const names = labels(withSpell);
    expect(names.slice(0, 2)).toEqual(['Hello', 'Halo']);
    expect(names.indexOf('Ignore All')).toBeLessThan(names.indexOf('Cut'));
    editor.destroy();
  });

  it('offers edit/remove only when the cursor sits in a link', () => {
    const editor = makeEditor(para('Hello'));
    expect(labels(buildContextMenu(editor))).toContain('Link…');
    expect(labels(buildContextMenu(editor))).not.toContain('Remove Link');

    const linked = makeEditor(para('Hello', [{ type: 'link', attrs: { href: 'https://example.com' } }]));
    linked.commands.setTextSelection(3);
    const names = labels(buildContextMenu(linked));
    expect(names).toContain('Edit Link…');
    expect(names).toContain('Remove Link');
    editor.destroy();
    linked.destroy();
  });

  it('clears direct formatting through its entry', () => {
    const editor = makeEditor(para('Hello'));
    editor.commands.setTextSelection({ from: 1, to: 6 });
    editor.commands.setFontSize('20pt');
    expect(labels(buildContextMenu(editor))).toEqual(expect.arrayContaining(['Character…', 'Paragraph…']));
    item(buildContextMenu(editor), 'Clear Formatting')!.run();
    expect(JSON.stringify(editor.getJSON())).not.toContain('20pt');
    editor.destroy();
  });

  it('settles the changes the selection touches, and offers that only on a change', () => {
    const inserted = [{ type: 'insertion', attrs: { id: 'a', author: 'A', date: '2020-01-01T00:00:00Z' } }];
    const content = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'old ' }, { type: 'text', text: 'new', marks: inserted }, { type: 'text', text: ' tail' },
    ] }] };
    for (const [label, left] of [['Accept', 'old new tail'], ['Reject', 'old  tail']]) {
      const editor = makeEditor(content);
      editor.commands.setTextSelection(2);
      expect(item(buildContextMenu(editor), label)).toBeUndefined();
      editor.commands.setTextSelection({ from: 2, to: 8 });
      item(buildContextMenu(editor), label)!.run();
      expect(editor.state.doc.textContent).toBe(left);
      expect(JSON.stringify(editor.getJSON())).not.toContain('insertion');
      editor.destroy();
    }
  });

  it('comments the word at a bare caret, and only where there is one', () => {
    const editor = makeEditor(para('Hello world'));
    editor.commands.setTextSelection(9);
    expect(item(buildContextMenu(editor), 'Comment…')!.disabled).toBe(false);
    editor.commands.startCommentDraft();
    expect(commentDraft(editor.state)?.quote).toBe('world');
    expect(editor.state.selection.empty).toBe(true);
    const blank = makeEditor({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(item(buildContextMenu(blank), 'Comment…')!.disabled).toBe(true);
    editor.destroy();
    blank.destroy();
  });

  it('offers the table commands in a table, and they act', () => {
    const cell = (text: string): N => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
    const editor = makeEditor({ type: 'doc', content: [
      { type: 'table', content: [{ type: 'tableRow', content: [cell('a'), cell('b')] }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'after' }] },
    ] });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(buildContextMenu(editor).some((e) => e.kind === 'sub' && e.label === 'Insert')).toBe(false);
    editor.commands.setTextSelection(4);
    const entries = buildContextMenu(editor);
    const sub = (label: string) => entries.find((e): e is Extract<MenuEntry, { kind: 'sub' }> => e.kind === 'sub' && e.label === label)!;
    expect(item(entries, 'Merge cells')!.disabled).toBe(true);
    item(sub('Insert').items, 'Insert row below')!.run();
    expect(editor.state.doc.firstChild!.childCount).toBe(2);
    editor.commands.setTextSelection(4);
    // A move that cannot act is greyed and says why; one that can moves.
    const moves = sub('Move').items;
    expect(item(moves, 'Move row up')).toMatchObject({ disabled: true, title: expect.any(String) });
    item(moves, 'Move row down')!.run();
    expect(editor.state.doc.firstChild!.lastChild!.textContent).toBe('ab');
    item(sub('Select').items, 'Select table')!.run();
    expect(editor.state.selection.toJSON().type).toBe('node');
    item(sub('Delete').items, 'Delete table')!.run();
    expect(editor.state.doc.firstChild!.type.name).not.toBe('table');
    editor.destroy();
  });

  it('gives a picture its object menu, not the text menu', () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const editor = makeEditor({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src: png, wrap: 'inline' } }] }] });
    editor.commands.setNodeSelection(1);
    const entries = buildContextMenu(editor);
    const wrap = entries.find((e): e is Extract<MenuEntry, { kind: 'sub' }> => e.kind === 'sub' && e.label === 'Wrap Text')!;
    expect(wrap.items.find((e) => e.kind === 'item' && e.checked)).toMatchObject({ label: 'In line with text' });
    expect(labels(entries)).toEqual(expect.arrayContaining(['Paste', 'Paste without formatting', 'Delete', 'Insert Caption…', 'Edit Alt Text…']));
    expect(labels(entries)).not.toContain('Paragraph…');
    item(wrap.items, 'Behind text')!.run();
    expect(editor.state.doc.nodeAt(1)!.attrs.wrap).toBe('through');
    item(entries, 'Delete')!.run();
    expect(editor.state.doc.textContent).toBe('');
    editor.destroy();
  });

  it('offers the index, formula and field commands on the picked object', () => {
    const editor = makeEditor({ type: 'doc', content: [
      { type: 'tableOfContents', attrs: { index: 'toc' } },
      { type: 'paragraph', content: [
        { type: 'formula', attrs: { latex: 'x^2', display: false } },
        { type: 'dateTimeField', attrs: { kind: 'date', fixed: true, value: '2000-01-01T00:00:00' } },
      ] },
    ] });
    const at = (name: string) => { let pos = -1; editor.state.doc.descendants((n, p) => { if (n.type.name === name) pos = p; }); return pos; };
    editor.commands.setNodeSelection(at('tableOfContents'));
    expect(labels(buildContextMenu(editor))).toEqual(expect.arrayContaining(['Update entire index', 'Update page numbers only', 'Delete Index']));
    editor.commands.setNodeSelection(at('formula'));
    let sent: unknown = null;
    const listen = (e: Event) => (sent = (e as CustomEvent).detail);
    window.addEventListener('odf-edit-formula', listen);
    item(buildContextMenu(editor), 'Edit Formula…')!.run();
    window.removeEventListener('odf-edit-formula', listen);
    expect(sent).toMatchObject({ pos: at('formula'), latex: 'x^2' });
    editor.commands.setNodeSelection(at('dateTimeField'));
    item(buildContextMenu(editor), 'Update Field')!.run();
    expect(editor.state.doc.nodeAt(at('dateTimeField'))!.attrs.value).not.toBe('2000-01-01T00:00:00');
    editor.destroy();
  });

  it('resolves and deletes the comment under the caret', () => {
    const comment = { type: 'comment', attrs: { id: 'c1', author: 'A', date: '2020-01-01T00:00:00Z', text: 'note' } };
    const editor = makeEditor({ type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'plain ' }, { type: 'text', text: 'noted', marks: [comment] },
    ] }] });
    editor.commands.setTextSelection(2);
    expect(labels(buildContextMenu(editor))).not.toContain('Resolve Comment');
    editor.commands.setTextSelection(9);
    item(buildContextMenu(editor), 'Resolve Comment')!.run();
    expect(JSON.stringify(editor.getJSON())).toContain('"resolved":true');
    editor.commands.setTextSelection(9);
    expect(labels(buildContextMenu(editor))).toContain('Reopen Comment');
    item(buildContextMenu(editor), 'Delete Comment')!.run();
    expect(JSON.stringify(editor.getJSON())).not.toContain('"comment"');
    editor.destroy();
  });

  it('leaves the assistant out of a header or footer', () => {
    const el = document.body.appendChild(document.createElement('div'));
    const zone = new Editor({ element: el, extensions: zoneExtensions(''), content: para('Hello') });
    expect(buildContextMenu(zone).some((e) => e.kind === 'sub')).toBe(false);
    zone.destroy();
  });

  it('groups the AI actions in a submenu, greyed with a hint while the assistant is off', () => {
    const editor = makeEditor(para('Hello world'));
    const aiSub = () => buildContextMenu(editor).find((e): e is Extract<MenuEntry, { kind: 'sub' }> => e.kind === 'sub');
    setAi({ enabled: false });
    expect(aiSub()!.disabled).toBe(true);
    expect(aiSub()!.title).toMatch(/Settings/);

    setAi({ enabled: true });
    expect(aiSub()!.disabled).toBe(false);
    editor.commands.setTextSelection(3);
    expect(item(aiSub()!.items, 'Shorten')!.disabled).toBe(true);
    expect(item(aiSub()!.items, 'Open chat')!.disabled).toBeFalsy();
    editor.commands.setTextSelection({ from: 1, to: 6 });
    expect(item(aiSub()!.items, 'Shorten')!.disabled).toBe(false);
    editor.destroy();
  });
});
