// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// LibreOffice's AutoText: a stored block of text, inserted by name or by typing its
// shortcut and pressing F3. The entries belong to the app, not to a document.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fakeIndexedDb } from '../fakeIdb';
import { Editor, getHTMLFromFragment, getSchema } from '@tiptap/core';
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
import { entryForShortcut, readEntry } from '../../src/lib/storage/autoText';
import { addAutoText, autoTextEntries, removeAutoText } from '../../src/lib/storage/autoText.svelte';
import { folderCommand, moveFolder } from '../../src/lib/storage/autoTextCategories';
import { changeFavorites, favorites } from '../../src/lib/storage/favorites.svelte';
import { changeQuickAccess, quickAccess } from '../../src/lib/storage/quickAccess.svelte';
import { folderGroup, foldedGroups, setFoldedGroups } from '../../src/lib/storage/textLibrary.svelte';
import { allOf } from '../../src/lib/components/ribbon/commandLists';
import { autoTextFile, readAutoTextFile } from '../../src/lib/storage/autoTextFile';
import { IDB_SRC, putImages } from '../../src/lib/storage/imageStore';
import { autoTextFromClip, autoTextFromNode, autoTextFromSelection, insertAutoTextEntry } from '../../src/lib/editor/autoTextContent';
import { extensions, zoneExtensions } from '../../src/lib/editor/extensions';
import { kitchenSinkDoc } from '../kitchenSink';
import { settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import { genDoc, mulberry32 } from '../fuzzDoc';
import { firstDiff } from '../normalize';

const entry = { id: 'g', name: 'Greeting', shortcut: 'mfg', category: '', content: '<p>Yours, <strong>Ada</strong></p>' };

describe('the shortcut', () => {
  it('matches ignoring case, and only whole', () => {
    expect(entryForShortcut([entry], 'MFG')?.name).toBe('Greeting');
    expect(entryForShortcut([entry], 'mf')).toBeNull();
    expect(entryForShortcut([entry], '')).toBeNull();
  });
});

describe('a category', () => {
  it('keeps its button and its fold under a new name and loses them when deleted', async () => {
    await removeAutoText(autoTextEntries().map((e) => e.id));
    await addAutoText([{ ...entry, category: 'Letters' }, { ...entry, name: 'Terms', shortcut: '', category: 'Contracts' }]);
    const [letters, mail, contracts] = ['Letters', 'Mail', 'Contracts'].map((name) => folderCommand([name]));
    changeQuickAccess(() => ({ position: 'above', commands: ['bold', letters, contracts] }));
    changeFavorites(() => [{ name: '', commands: [letters] }, { name: 'More', commands: ['italic'] }]);
    setFoldedGroups([folderGroup('text', ['Letters'])]);
    expect(await moveFolder(['Letters'], ['Mail'])).toBe('stored');
    expect(quickAccess().commands).toEqual(['bold', mail, contracts]);
    expect(favorites().map((g) => g.commands)).toEqual([[mail], ['italic']]);
    expect(foldedGroups()).toEqual([folderGroup('text', ['Mail'])]);
    // Into one that has a button already: one button stays.
    await moveFolder(['Mail'], ['Contracts']);
    expect(quickAccess().commands).toEqual(['bold', contracts]);
    await moveFolder(['Contracts'], null);
    expect(quickAccess().commands).toEqual(['bold']);
    expect(allOf(favorites())).toEqual(['italic']);
    expect(autoTextEntries().map((e) => e.category)).toEqual(['', '']);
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

  it('loses nothing where the storage is full', async () => {
    const disk = { full: false };
    const idb = fakeIndexedDb(disk);
    vi.stubGlobal('indexedDB', { open: idb.open });
    localStorage.clear();
    const m = await tab();
    const draft = { name: 'Kept', shortcut: '', category: '', content: '<p>x</p>' };
    expect(await m.addAutoText([draft])).toBe('stored');
    disk.full = true;
    const id = m.autoTextEntries()[0].id;
    expect(await m.addAutoText([{ ...draft, name: 'New' }, { ...draft, name: 'Newer' }])).toBe('storage');
    expect(await m.updateAutoText([id], { name: 'Changed' })).toBe('storage');
    expect(names(m)).toEqual(['Kept']);
    expect([...idb.data.values()]).toMatchObject([{ name: 'Kept' }]);
    // A list that cannot move over stays where it is, and usable.
    localStorage.setItem(KEY, JSON.stringify(old));
    expect(names(await tab())).toEqual(['Kept', 'Old', 'Two']);
    disk.full = false;
    expect(names(await tab())).toEqual(['Kept', 'Old', 'Two']);
    expect(localStorage.getItem(KEY)).toBeNull();
    vi.unstubAllGlobals();
  });

  it('keeps the entries usable without a database, and moves them once there is one', async () => {
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked'); } });
    localStorage.setItem(KEY, JSON.stringify(old));
    const m = await tab();
    expect(m.autoTextLimited()).toBe(true);
    expect(await m.addAutoText([{ name: 'New', shortcut: '', category: 'C', content: '<p>x</p>' }])).toBe('stored');
    const other = await tab();
    expect(names(other)).toEqual(['New', 'Old', 'Two']);
    // Two tabs at the same moment.
    await m.addAutoText([{ name: 'Here', shortcut: '', category: '', content: '<p>x</p>' }]);
    await other.addAutoText([{ name: 'There', shortcut: '', category: '', content: '<p>x</p>' }]);
    vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open });
    const next = await tab();
    expect(names(next)).toEqual(['Here', 'New', 'Old', 'There', 'Two']);
    expect(next.autoTextLimited()).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
    vi.unstubAllGlobals();
  });

  it('does without a database that never answers', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('indexedDB', { open: () => ({}) });
    localStorage.setItem(KEY, JSON.stringify(old));
    vi.resetModules();
    const m = await import('../../src/lib/storage/autoText.svelte');
    const added = m.addAutoText([{ name: 'New', shortcut: '', category: '', content: '<p>x</p>' }]);
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    expect(await added).toBe('stored');
    expect(names(m)).toEqual(['New', 'Old', 'Two']);
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('takes no more than its limits, and leaves what is over one usable', async () => {
    vi.resetModules();
    const { AUTOTEXT_LIMITS: limits } = await import('../../src/lib/storage/autoTextLimits');
    const before = { ...limits };
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    const m = await import('../../src/lib/storage/autoText.svelte');
    await m.autoTextLoaded();
    const draft = (name: string, size: number) => ({ name, shortcut: '', category: '', content: 'x'.repeat(size) });
    const id = (name: string) => m.autoTextEntries().find((e) => e.name === name)!.id;
    const kept = async (outcome: Promise<string>, refusal: string) => {
      const was = [...idb.data.values()];
      expect(await outcome).toBe(refusal);
      expect([...idb.data.values()]).toEqual(was);
      expect(m.autoTextEntries()).toHaveLength(was.length);
    };
    Object.assign(limits, { count: 3, entry: 1000, total: 2500 });
    try {
      expect(await m.addAutoText([draft('A', 900), draft('B', 900)])).toBe('stored');
      await kept(m.addAutoText([draft('C', 1000)]), 'entry');
      await kept(m.addAutoText([draft('C', 900)]), 'total');
      await kept(m.addAutoText([draft('C', 1), draft('D', 1)]), 'count');
      await kept(m.updateAutoText([id('A')], { content: 'y'.repeat(1000) }), 'entry');
      expect(await m.addAutoText([draft('C', 1)])).toBe('stored');
      // Over every limit already: renamed, moved, made smaller and deleted, but not enlarged.
      Object.assign(limits, { count: 1, entry: 100, total: 200 });
      expect(await m.updateAutoText([id('A')], { name: 'A2', category: 'Letters' })).toBe('stored');
      expect(await m.updateAutoText([id('A2')], { content: 'z'.repeat(800) })).toBe('stored');
      await kept(m.updateAutoText([id('A2')], { content: 'z'.repeat(850) }), 'entry');
      await kept(m.updateAutoText([id('C')], { content: 'z'.repeat(50) }), 'total');
      expect(await m.removeAutoText([id('B')])).toBe('stored');
    } finally {
      Object.assign(limits, before);
      vi.unstubAllGlobals();
    }
  });
});

describe('what an entry holds', () => {
  type Json = Record<string, any>;
  const text = (t: string, ...marks: Json[]): Json => ({ type: 'text', text: t, ...(marks.length ? { marks } : {}) });
  const p = (...content: Json[]): Json => ({ type: 'paragraph', content });
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  const dropDown = { type: 'contentControl', attrs: { kind: 'dropDown', alias: 'Size', items: [{ display: 'Small', value: 's' }, { display: 'Large', value: 'l' }], text: 'Small' } };
  const note = (t: string): Json => ({ type: 'noteRef', attrs: { id: 'n1', body: JSON.stringify({ attrs: {}, content: [text(t)] }) } });
  const comment = { type: 'comment', attrs: { id: 'c1', author: 'Ada', text: 'why' } };
  const rich = [
    p(text('Dear '), text('Ada', { type: 'bold' }, comment, { type: 'bookmark', attrs: { name: 'who' } }), note('NOTE'), dropDown),
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(text('cell'))] }] }] },
    p({ type: 'image', attrs: { src: PNG, width: 40 } }, { type: 'crossRef', attrs: { name: 'who' } }, text('up', { type: 'link', attrs: { href: '#who' } })),
  ];
  const open: Editor[] = [];
  function make(content: Json[], zone = false, into: HTMLElement | null = document.body): Editor {
    const element = document.createElement('div');
    into?.append(element);
    const e = new Editor({ element, extensions: zone ? zoneExtensions('', true) : extensions, content: { type: 'doc', content } });
    open.push(e);
    return e;
  }
  afterEach(() => { for (const e of open.splice(0)) e.destroy(); vi.unstubAllGlobals(); });

  it('takes a shortcut\'s entry back on its own, not with what was typed before', () => {
    const e = make([{ type: 'paragraph' }]);
    e.commands.insertContent('Bye. mfg');
    expect(e.commands.expandAutoText()).toBe(true);
    expect(e.state.doc.textContent).toBe('Bye. Yours, Ada');
    e.commands.undo();
    expect(e.state.doc.textContent).toBe('Bye. mfg');
  });

  const all = (e: Editor, type: string) => {
    const out: Json[] = [];
    e.state.doc.descendants((n) => { if (n.type.name === type) out.push(n); for (const m of n.marks) if (m.type.name === type) out.push(m); });
    return out;
  };
  // What of the rich content a document shows, `times` over.
  function expectRich(e: Editor, times = 1) {
    const each = (v: unknown) => Array(times).fill(v);
    e.state.doc.check();
    expect(all(e, 'bold')).toHaveLength(times);
    expect(all(e, 'tableCell').map((n) => n.textContent)).toEqual(each('cell'));
    expect(all(e, 'image').map((n) => n.attrs.src)).toEqual(each(PNG));
    expect(all(e, 'note').map((n) => n.textContent)).toEqual(each('NOTE'));
    expect(all(e, 'contentControl').map((n) => n.attrs)).toEqual(each(expect.objectContaining({ alias: 'Size', items: dropDown.attrs.items })));
  }
  const stored = (content: any) => readEntry(JSON.parse(JSON.stringify({ name: 'n', content })))!;
  // The whole body, without its note section.
  async function capture(e: Editor) {
    const last = e.state.doc.lastChild!;
    e.commands.setTextSelection({ from: 1, to: e.state.doc.content.size - (last.type.name === 'noteSection' ? last.nodeSize : 0) - 1 });
    return (await autoTextFromSelection(e))!;
  }

  it('survives storing and inserting twice, each time with ids of its own', async () => {
    const got = await capture(make(rich));
    expect(got.missing).toBe(0);
    const to = make([p()]);
    for (let i = 0; i < 2; i++) {
      to.commands.setTextSelection(1);
      expect(insertAutoTextEntry(to, stored(got.content))).toBe(true);
    }
    expectRich(to, 2);
    for (const [type, attr] of [['noteRef', 'id'], ['comment', 'id'], ['bookmark', 'name']]) {
      expect(new Set(all(to, type).map((n) => n.attrs[attr])).size, type).toBe(2);
    }
    // A reference and a link follow the bookmark they came with.
    const names = all(to, 'bookmark').map((m) => m.attrs.name);
    expect(all(to, 'crossRef').map((n) => n.attrs.name)).toEqual(names);
    expect(all(to, 'link').map((m) => m.attrs.href)).toEqual(names.map((n) => `#${n}`));
  });

  it('is no recorded deletion', async () => {
    const e = make([p(text('keep '), text('gone', { type: 'deletion', attrs: { id: 'd' } }), text('new', { type: 'insertion', attrs: { id: 'i' } }))]);
    const { content } = await capture(e);
    expect(JSON.stringify(content)).toMatch(/keep new/);
    expect(JSON.stringify(content)).not.toMatch(/gone|insertion/);
  });

  it('is what pasting a clipboard item gives, whatever the caret stands in', async () => {
    const from = make(rich);
    await capture(from);
    const { dom, text: plain } = from.view.serializeForClipboard(from.state.selection.content());
    const to = make([p(text('red', { type: 'textStyle', attrs: { fontFamily: 'Courier' } }))]);
    to.commands.setTextSelection(3);
    const got = (await autoTextFromClip(to, { html: dom.innerHTML, text: plain }))!;
    expect(JSON.stringify(got.content)).not.toContain('Courier');
    const target = make([p()]);
    insertAutoTextEntry(target, stored(got.content));
    expectRich(target);
    expect((await autoTextFromClip(to, { html: '', text: 'one\ntwo' }))!.content.map((n) => n.content?.[0].text)).toEqual(['one', 'two']);
  });

  it('is a form control with the attributes its dialog shows, put into the line', async () => {
    const e = make([p(text('a'), { ...dropDown, marks: [comment] })]);
    const got = (await autoTextFromNode(e, e.state.doc.nodeAt(2)!, { alias: 'Width' }))!;
    const to = make([p(text('abcd'))]);
    to.commands.setTextSelection(3);
    insertAutoTextEntry(to, stored(got.content));
    expect(to.state.doc.childCount).toBe(1);
    expect(to.state.doc.nodeAt(3)!.attrs).toMatchObject({ alias: 'Width', items: dropDown.attrs.items });
    expect(all(to, 'comment')).toEqual([]);
  });

  it('holds the pictures of a shared session itself, those of a note too', async () => {
    vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open });
    await putImages(new Map([['k1', PNG]]), false);
    const inNote = { type: 'noteRef', attrs: { id: 'n', body: JSON.stringify({ attrs: {}, content: [{ type: 'image', attrs: { src: `${IDB_SRC}k1` } }] }) } };
    const here = await capture(make([p({ type: 'image', attrs: { src: `${IDB_SRC}k1` } }, inNote)]));
    expect(here.missing).toBe(0);
    expect(JSON.stringify(here.content)).not.toContain(IDB_SRC);
    expect(JSON.stringify(here.content).split(PNG)).toHaveLength(3);
    expect((await capture(make([p({ type: 'image', attrs: { src: `${IDB_SRC}gone` } })]))).missing).toBe(1);
  });

  it('is refused with a word where it cannot stand, the typed shortcut left', async () => {
    const said = vi.fn();
    vi.stubGlobal('alert', said);
    const f3 = (e: Editor) => e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'F3' })));
    const box: Json = { type: 'textBox', attrs: { width: 100, height: 50 }, content: [p(text('in'))] };
    await addAutoText([{ ...entry, name: 'T', shortcut: 'toc', content: [{ type: 'tableOfContents' }] }, { ...entry, name: 'B', shortcut: 'box', content: [p(box)] }]);
    for (const [content, at, zone] of [
      [[p(text('toc'))], 'toc', true],
      [[p({ type: 'noteRef', attrs: { id: 'n1' } }), { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1' }, content: [text('toc')] }] }], 'toc', false],
      [[p({ ...box, content: [p(text('box'))] })], 'box', false],
    ] as [Json[], string, boolean][]) {
      const e = make(content, zone);
      e.state.doc.descendants((n, pos) => { if (n.text === at) e.commands.setTextSelection(pos + at.length); });
      const before = e.state.doc;
      expect(f3(e)).toBe(true);
      expect(e.state.doc.eq(before), at).toBe(true);
      const listed = autoTextEntries().find((x) => x.shortcut === at)!;
      expect(insertAutoTextEntry(e, listed)).toBe(false);
    }
    expect(said).toHaveBeenCalledTimes(3);
    // A header expands what it can hold, as the text does.
    const zone = make([p(text('mfg'))], true);
    zone.commands.setTextSelection(4);
    expect(f3(zone)).toBe(true);
    expect(zone.state.doc.textContent).toBe('Yours, Ada');
    expect(said).toHaveBeenCalledTimes(3);
  });

  it('goes into a header without what a header cannot hold, and into a note as its text', () => {
    const zone = make([p()], true);
    expect(insertAutoTextEntry(zone, { content: rich })).toBe(true);
    zone.state.doc.check();
    expect(zone.state.doc.textContent).toContain('Dear Ada');
    expect([all(zone, 'image').length, all(zone, 'tableCell').length, all(zone, 'contentControl').length]).toEqual([1, 1, 1]);
    expect(insertAutoTextEntry(zone, { content: [note('only')] })).toBe(false);

    const body = make([p(text('x'), note('ab'))]);
    const inside = () => { let at = 0; body.state.doc.descendants((n, pos) => { if (n.type.name === 'note') at = pos + 2; }); return at; };
    body.commands.setTextSelection(1);
    insertAutoTextEntry(body, { content: [note('ab')] });
    body.commands.setTextSelection(inside());
    insertAutoTextEntry(body, { content: [p(text('1')), p(text('2'))] });
    body.state.doc.check();
    expect(all(body, 'note').map((n) => n.textContent)).toContain('a12b');
  });

  it('keeps what the schema knows of content from another version', () => {
    const e = make([p()]);
    insertAutoTextEntry(e, { content: [{ type: 'futureBox', content: [p(text('in', { type: 'futureMark' }, { type: 'bold' }))] }, { type: 'listItem', content: [p(text('item'))] }] });
    e.state.doc.check();
    expect(e.state.doc.textContent).toBe('initem');
    expect(all(e, 'bold')).toHaveLength(1);
    expect(insertAutoTextEntry(e, { content: [{ type: 'futureLeaf' }] })).toBe(false);
  });

  describe('in a file', () => {
    const schema = getSchema(extensions);
    const own = (name: string, content: any, shortcut = '') => ({ id: name, name, shortcut, category: 'Letters', content });

    it('comes back whole, once, and beside another entry of its name', () => {
      const list = [own('Rich', rich, 'r'), own('Html', '<p>Yours, <strong>Ada</strong></p>'), own('All', kitchenSinkDoc().content)];
      const file = autoTextFile(list);
      const got = readAutoTextFile(file, [], schema)!;
      expect(got).toMatchObject({ skipped: 0, noShortcut: 0, unreadable: 0 });
      expect(got.add.map((e) => [e.name, e.shortcut, e.category])).toEqual(list.map((e) => [e.name, e.shortcut, 'Letters']));
      const to = make([p()]);
      insertAutoTextEntry(to, got.add[0]);
      expectRich(to);
      expect(readAutoTextFile(file, list, schema)).toMatchObject({ add: [], skipped: 3 });

      const other = [own('Rich', '<p>mine</p>'), own('Else', '<p>x</p>', 'R')];
      const beside = readAutoTextFile(file, other, schema)!;
      expect(beside.add.map((e) => e.name)).toEqual(['Rich (2)', 'Html', 'All']);
      expect([beside.noShortcut, beside.add[0].shortcut]).toEqual([1, '']);
      const after = [...other, ...beside.add.map((e, i) => ({ ...e, id: String(i) }))];
      expect(readAutoTextFile(file, after, schema)).toMatchObject({ add: [], skipped: 3 });
    });

    // Ids are given anew, a formula counts again; a section's break and link stay behind.
    const plain = (doc: any): Json => {
      const ids = new Map<unknown, string>(), own = (v: unknown) => ids.get(v) ?? (ids.set(v, `#${ids.size}`), ids.get(v)!);
      const walk = (n: Json): Json => {
        const { sectionBreak: _b, linkSource: _l, body: _n, ...attrs } = n.attrs ?? {};
        // The font of a block whose text all names one follows that text once edited (blockFontSize.ts).
        const runs = (n.content ?? []).filter((c: Json) => c.type === 'text');
        for (const k of ['fontSize', 'fontFamily']) {
          if (runs.length && k in attrs && runs.every((r: Json) => r.marks?.some((m: Json) => m.type === 'textStyle' && m.attrs[k]))) attrs[k] = null;
        }
        if (/^note(Ref)?$/.test(n.type)) attrs.id = own(attrs.id);
        const marks = (n.marks ?? []).filter((m: Json) => Object.values(m.attrs ?? { on: true }).some((v) => v !== null))
          .map((m: Json) => (m.type === 'comment' ? { ...m, attrs: { ...m.attrs, id: own(m.attrs.id) } } : m));
        return { ...n, attrs, marks, content: attrs.formula ? null : n.content?.map(walk) };
      };
      return walk(doc.toJSON());
    };

    it('comes back as it was selected, recorded changes accepted, whatever the document holds', async () => {
      for (let seed = 1; seed <= 50; seed++) {
        const { content } = genDoc(mulberry32(seed)), end = content.at(-1).type === 'noteSection' ? -1 : content.length;
        const from = make([p(text('A')), ...content.slice(0, end), p(text('Z')), ...content.slice(end)], false, null);
        const { add: [entry] } = readAutoTextFile(autoTextFile([own('A', (await capture(from)).content)]), [], schema)!;
        const to = make([p()], false, null);
        insertAutoTextEntry(to, entry);
        to.state.doc.check();
        expect(firstDiff(plain(settledDoc(from.state.doc, true)), plain(to.state.doc)), `seed ${seed}`).toBeNull();
        for (const e of open.splice(0)) e.destroy();
      }
    });

    it('is refused whole where it is broken, foreign or newer', () => {
      const file = JSON.parse(autoTextFile([own('A', [p(text('a'))])]));
      for (const bad of ['', '{', 'null', '[]', JSON.stringify({ ...file, format: 'x' }), JSON.stringify({ ...file, version: 2 }),
        JSON.stringify({ ...file, entries: {} }), JSON.stringify({ ...file, entries: [...file.entries, { name: 'B' }] }),
        JSON.stringify({ ...file, entries: [...file.entries, null] })]) {
        expect(readAutoTextFile(bad, [], schema), bad).toBeNull();
      }
    });

    it('brings nothing that runs, loads or breaks the editor', () => {
      const evil = 'javascript:alert(1)', far = 'https://evil.example/x.png';
      let deep: Json = p(text('deep'));
      for (let i = 0; i < 500; i++) deep = { type: 'futureBox', content: [deep] };
      const noteWith = (body: unknown): Json => ({ type: 'noteRef', attrs: { id: 'x', body } });
      const file = autoTextFile([
        own('Bad', [
          p(text('link', { type: 'link', attrs: { href: evil } }), { type: 'image', attrs: { src: far } }, { type: 'image', attrs: { src: `${IDB_SRC}other` } }),
          p(noteWith(JSON.stringify({ attrs: { indent: {} }, content: [text('n', { type: 'link', attrs: { href: evil } }), { type: 'image', attrs: { src: far } }] })), noteWith('{'), noteWith({ a: 1 })),
          { type: 'paragraph', attrs: { textAlign: { x: 1 }, backgroundColor: `red;background:url(${far})`, tabStops: 'x', dropCap: 7 }, content: [text('styled', { type: 'textStyle', attrs: { fontFamily: `a;background:url(${far})`, color: {} } })] },
          p({ type: 'contentControl', attrs: { kind: 'dropDown', items: [{ display: { x: 1 }, value: 2 }, null] } }),
          { type: '__proto__' }, { type: 'text', text: 5 }, 7,
        ] as any),
        own('Deep', [deep]), own('Empty', [{ type: 'futureLeaf' }]),
      ]);
      const got = readAutoTextFile(file, [], schema)!;
      expect(got.add.map((e) => e.name)).toEqual(['Bad']);
      expect(got.unreadable).toBe(2);
      expect(JSON.stringify(got.add)).not.toMatch(/javascript:|evil\.example|idb:/);
      const e = make([p()]);
      expect(insertAutoTextEntry(e, got.add[0])).toBe(true);
      e.state.doc.check();
      expect(e.state.doc.textContent).toContain('styled');
      expect(e.view.dom.innerHTML).not.toMatch(/javascript:|evil\.example/);
    });
  });
});
