// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The clipboard pane's history: copies and cuts, newest first, capped, in this tab's memory
// or, where the user wants it, kept in the browser for every tab; pasted back through the editor's own paste with their formatting.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { fakeIndexedDb } from '../fakeIdb';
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
import { ClipboardHistory, pasteClip, pasteClips } from '../../src/lib/editor/clipboardHistory.svelte';
import { clearClips, clipboardHistory, recordClip, removeClip } from '../../src/lib/storage/clips.svelte';
import { CLIP_LIMITS } from '../../src/lib/storage/clipStore';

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
    for (let i = 0; i < CLIP_LIMITS.count + 5; i++) recordClip(`<p>${i}</p>`, String(i));
    expect(clipboardHistory()).toHaveLength(CLIP_LIMITS.count);
    expect(texts()[0]).toBe(String(CLIP_LIMITS.count + 4));
    recordClip('', '  ');
    expect(texts()[0]).toBe(String(CLIP_LIMITS.count + 4));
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

describe('the history kept in the browser', () => {
  // Another tab, or the next start: the module read afresh over the same storage.
  async function tab() {
    vi.resetModules();
    const m = await import('../../src/lib/storage/clips.svelte');
    const all = m.clipboardHistory, copy = (...list: string[]) => { for (const t of list) m.recordClip(`<p>${t}</p>`, t); };
    await m.clipsSettled();
    return { ...m, copy, texts: () => all().map((i) => i.text) };
  }
  // Both tabs' turns and the channel between them.
  const settle = async (...tabs: { clipsSettled(): Promise<void> }[]) => {
    for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 15)); for (const t of tabs) await t.clipsSettled(); }
  };
  const disk = { full: false };
  let idb: ReturnType<typeof fakeIndexedDb>;
  let opened = 0;
  const stored = () => [...idb.data].filter(([k]) => k !== 'on').sort(([a], [b]) => (a < b ? 1 : -1)).map(([, v]) => (v as { text: string }).text);
  beforeEach(() => {
    localStorage.clear();
    disk.full = false;
    idb = fakeIndexedDb(disk);
    opened = 0;
    vi.stubGlobal('indexedDB', { open: () => { opened++; return idb.open(); } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // A test's tabs end with it, or they would hear the next one's.
    const channels: BroadcastChannel[] = [];
    vi.stubGlobal('BroadcastChannel', class extends BroadcastChannel { constructor(name: string) { super(name); channels.push(this); } });
    return () => { for (const c of channels) c.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); };
  });

  it('stores nothing until it is switched on, then what is listed and each new copy, in order', async () => {
    const a = await tab();
    a.copy('one', 'two');
    a.removeClip(a.clipboardHistory()[1].id);
    await a.clipsSettled();
    expect([opened, localStorage.getItem('edentext-clipboard-keep'), a.keepClips()]).toEqual([0, null, false]);
    a.copy('one');
    a.setKeepClips(true);
    a.copy('three', 'two');
    a.recordClip('<p>secret</p>', 'secret', true);
    a.recordClip('<img src="idb:k">', '');
    await a.clipsSettled();
    expect(a.texts()).toEqual(['', 'secret', 'two', 'three', 'one']);
    const next = await tab();
    expect(next.keepClips()).toBe(true);
    expect(next.texts()).toEqual(['two', 'three', 'one']);
    expect(next.clipboardHistory()[0]).toMatchObject({ html: '<p>two</p>', kind: 'text', thumb: null });
  });

  it('keeps the newest within its limits', async () => {
    const a = await tab();
    const { CLIP_LIMITS } = await import('../../src/lib/storage/clipStore');
    a.setKeepClips(true);
    a.copy(...Array.from({ length: 26 }, (_, i) => `c${i}`));
    await a.clipsSettled();
    expect(stored()).toEqual(a.texts());
    expect(stored()).toHaveLength(24);
    const before = { ...CLIP_LIMITS };
    Object.assign(CLIP_LIMITS, { item: 100, total: 180 });
    a.copy('x'.repeat(200), 'y'.repeat(40), 'z'.repeat(40));
    await a.clipsSettled();
    Object.assign(CLIP_LIMITS, before);
    // The large one is this tab's; the oldest make room for the rest.
    expect(a.texts()[2]).toHaveLength(200);
    expect(stored().map((t) => t[0])).toEqual(['z', 'y']);
  });

  it('deletes what is deleted here, in every tab, and brings nothing back', async () => {
    const a = await tab();
    a.copy('one', 'two', 'three');
    a.setKeepClips(true);
    await a.clipsSettled();
    const b = await tab();
    b.removeClip(b.clipboardHistory()[1].id);
    a.copy('four');
    await settle(a, b);
    expect([a.texts(), b.texts(), stored()]).toEqual(Array(3).fill(['four', 'three', 'one']));
    a.clearClips();
    await settle(a, b);
    expect([a.texts(), b.texts(), stored()]).toEqual([[], [], []]);
    b.copy('five');
    await settle(a, b);
    // Off here is off everywhere, also for a write of a tab that has not heard of it yet.
    a.setKeepClips(false);
    await settle(a, b);
    b.copy('six', 'seven');
    await settle(a, b);
    const { putClips } = await import('../../src/lib/storage/clipStore');
    expect(await putClips([{ id: '1-1-x', html: '', text: 'x' }], [])).toBe(false);
    expect([idb.data.size, localStorage.getItem('edentext-clipboard-keep'), b.keepClips()]).toEqual([0, null, false]);
    expect([a.texts(), b.texts()]).toEqual([['five'], ['seven', 'six', 'five']]);
    // On again: what the other tab never stored comes along, what this one deleted does not.
    a.clearClips();
    a.setKeepClips(true);
    await settle(a, b);
    expect(stored()).toEqual(['seven', 'six']);
    expect(a.texts()).toEqual(['seven', 'six']);
  });

  it('goes on in memory where the storage is full or blocked, and says so', async () => {
    const a = await tab();
    a.setKeepClips(true);
    await a.clipsSettled();
    disk.full = true;
    a.copy('one');
    await a.clipsSettled();
    expect([a.texts(), a.clipTrouble(), a.keepClips()]).toEqual([['one'], 'store', true]);
    disk.full = false;
    a.copy('two');
    await a.clipsSettled();
    expect([stored(), a.clipTrouble()]).toEqual([['two'], null]);
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked'); } });
    // Not deleted: it stays in sight. Switched off: the next start deletes it.
    a.removeClip(a.clipboardHistory()[0].id);
    await a.clipsSettled();
    expect([a.texts(), a.clipTrouble()]).toEqual([['two', 'one'], 'delete']);
    a.setKeepClips(false);
    a.copy('three');
    await a.clipsSettled();
    expect([a.texts()[0], a.clipTrouble(), stored()]).toEqual(['three', 'delete', ['two']]);
    a.setKeepClips(true);
    await a.clipsSettled();
    expect([a.keepClips(), a.clipTrouble()]).toEqual([false, 'store']);
    vi.stubGlobal('indexedDB', { open: idb.open });
    expect((await tab()).texts()).toEqual([]);
    expect(idb.data.size).toBe(0);
  });

  it('is not offered where documents are not kept, and goes with them', async () => {
    const a = await tab();
    a.copy('one');
    a.setKeepClips(true);
    await a.clipsSettled();
    localStorage.setItem('edentext-keep-documents', 'none');
    const b = await tab();
    expect([b.clipsKeepable, b.keepClips(), b.texts(), idb.data.size]).toEqual([false, false, [], 0]);
    b.setKeepClips(true);
    b.copy('two');
    await b.clipsSettled();
    expect([b.keepClips(), idb.data.size]).toEqual([false, 0]);
    localStorage.removeItem('edentext-keep-documents');
    expect((await tab()).keepClips()).toBe(false);
  });
});
