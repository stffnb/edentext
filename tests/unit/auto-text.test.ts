// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// LibreOffice's AutoText: a stored block of text, inserted by name or by typing its
// shortcut and pressing F3. The entries belong to the app, not to a document.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fakeIndexedDb } from '../fakeIdb';
import { Editor, getHTMLFromFragment } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import Heading from '@tiptap/extension-heading';
import ListItem from '@tiptap/extension-list-item';
import { BulletList } from '../../src/lib/editor/extensions/bulletList';
import { OrderedList } from '../../src/lib/editor/extensions/orderedList';
import { TextBox } from '../../src/lib/editor/extensions/textBox';
// A box's content takes a table (a floating table rides one), so the schema needs it.
import { Table, TableHeader, TableCell } from '@tiptap/extension-table';
import { ResizableTableRow } from '../../src/lib/editor/extensions/tableRow';
import { AutoText } from '../../src/lib/editor/extensions/autoText';
import { entryForShortcut } from '../../src/lib/storage/autoText';
import { addAutoText, autoTextEntries, removeAutoText } from '../../src/lib/storage/autoText.svelte';

const entry = { id: 'g', name: 'Greeting', shortcut: 'mfg', category: '', content: '<p>Yours, <strong>Ada</strong></p>' };

describe('the shortcut', () => {
  it('matches ignoring case, and only whole', () => {
    expect(entryForShortcut([entry], 'MFG')?.name).toBe('Greeting');
    expect(entryForShortcut([entry], 'mf')).toBeNull();
    expect(entryForShortcut([entry], '')).toBeNull();
  });
});

describe('expanding in the editor', () => {
  beforeEach(async () => {
    await removeAutoText(autoTextEntries().map((e) => e.id));
    await addAutoText([entry]);
  });

  function makeEditor(content: string) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    return new Editor({ element: el, extensions: [Document, Paragraph, Text, Bold, AutoText], content });
  }

  it('replaces the typed shortcut with the entry, marks and all', () => {
    const e = makeEditor('<p>Bye. mfg</p>');
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    expect(e.commands.expandAutoText()).toBe(true);
    expect(e.state.doc.textContent).toBe('Bye. Yours, Ada');
    expect(e.state.doc.lastChild!.lastChild!.marks[0]?.type.name).toBe('bold');
    e.destroy();
  });

  it('does nothing where the word at the caret names no entry', () => {
    const e = makeEditor('<p>Bye. mfx</p>');
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    expect(e.commands.expandAutoText()).toBe(false);
    expect(e.state.doc.textContent).toBe('Bye. mfx');
    e.destroy();
  });

  it('inserts an entry the library names, wherever the caret is', () => {
    const e = makeEditor('<p>Bye.</p>');
    e.commands.setTextSelection(e.state.doc.content.size - 1);
    expect(e.commands.insertAutoText(entry)).toBe(true);
    expect(e.state.doc.textContent).toBe('Bye.Yours, Ada');
    e.destroy();
  });
});

// An entry keeps the nodes themselves. Serialized to an HTML string a text box loses
// its place in the line: any block tag inside a <p> closes it, and the box holds blocks.
describe('an entry holding a text box', () => {
  const box = {
    type: 'textBox',
    attrs: { width: 160, height: 60 },
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'KASTEN' }] }],
  };
  const line = [{ type: 'paragraph', content: [{ type: 'text', text: 'vor ' }, box, { type: 'text', text: ' nach' }] }];

  (globalThis as any).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  function boxEditor(content: any[]) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    return new Editor({
      element: el,
      extensions: [Document, Paragraph, Text, Bold, Heading, BulletList, OrderedList, ListItem, TextBox,
        Table, ResizableTableRow, TableHeader, TableCell, AutoText],
      content: { type: 'doc', content },
    });
  }

  it('puts the box back where it stood in the line', () => {
    const src = boxEditor(line);
    const stored = src.state.doc.slice(0, src.state.doc.content.size).content.toJSON() as any[];
    const dst = boxEditor([{ type: 'paragraph' }]);
    dst.commands.insertAutoText({ content: stored });
    const para = dst.state.doc.child(0);
    expect(dst.state.doc.childCount).toBe(1);
    expect(para.content.child(1).type.name).toBe('textBox');
    src.destroy();
    dst.destroy();
  });

  it('would not, as an HTML string', () => {
    const src = boxEditor(line);
    const html = getHTMLFromFragment(src.state.doc.content, src.schema);
    const dst = boxEditor([{ type: 'paragraph' }]);
    dst.commands.insertAutoText({ content: html });
    expect(dst.state.doc.childCount).toBeGreaterThan(1);
    src.destroy();
    dst.destroy();
  });
});

describe('the library in the browser', () => {
  const KEY = 'edentext-autotext';
  const old = [{ name: 'Old', shortcut: 'o', html: '<p>hi</p>' }, { name: 'Two', shortcut: '', content: [{ type: 'paragraph' }] }];
  // Another tab, or the next start: the module read afresh over the same storage.
  async function tab() {
    vi.resetModules();
    const m = await import('../../src/lib/storage/autoText.svelte');
    await m.autoTextLoaded();
    return m;
  }
  const names = (m: { autoTextEntries(): { name: string }[] }) => m.autoTextEntries().map((e) => e.name);

  it('takes an old list over once, by two tabs at a time and after an interruption', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    localStorage.setItem(KEY, JSON.stringify(old));
    const [a] = await Promise.all([tab(), tab()]);
    expect(names(a)).toEqual(['Old', 'Two']);
    expect(a.autoTextEntries()[0]).toMatchObject({ shortcut: 'o', category: '', content: '<p>hi</p>' });
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(idb.data.size).toBe(2);
    // Written, but not removed: a rename since then stays, and nothing comes twice.
    localStorage.setItem(KEY, JSON.stringify(old));
    await a.updateAutoText([a.autoTextEntries()[0].id], { name: 'Renamed', category: 'Letters' });
    expect(names(await tab())).toEqual(['Renamed', 'Two']);
    expect(localStorage.getItem(KEY)).toBeNull();
    // An entry of another content under a name in use gets a number.
    localStorage.setItem(KEY, JSON.stringify([{ name: 'Two', shortcut: '', content: '<p>else</p>' }]));
    expect(names(await tab())).toEqual(['Renamed', 'Two', 'Two (2)']);
  });

  it('keeps the entries usable without a database, and moves them once there is one', async () => {
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked'); } });
    localStorage.setItem(KEY, JSON.stringify(old));
    const m = await tab();
    expect(m.autoTextLimited()).toBe(true);
    expect(await m.addAutoText([{ name: 'New', shortcut: '', category: 'C', content: '<p>x</p>' }])).toBe(true);
    expect(names(await tab())).toEqual(['New', 'Old', 'Two']);
    vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open });
    const next = await tab();
    expect(names(next)).toEqual(['New', 'Old', 'Two']);
    expect(next.autoTextLimited()).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
    vi.unstubAllGlobals();
  });
});
