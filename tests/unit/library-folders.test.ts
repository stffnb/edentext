// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Folders of the AutoText entries and of the reader's own templates: what is kept under any
// name, over every change, an interruption, two tabs and an earlier version's reading.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSchema } from '@tiptap/core';
import { fakeIndexedDb } from '../fakeIdb';
import { mulberry32 } from '../fuzzDoc';
import { extensions } from '../../src/lib/editor/extensions';
import { autoTextFile, readAutoTextFile } from '../../src/lib/storage/autoTextFile';
import { MAX_FOLDERS, MAX_FOLDER_DEPTH, FOLDER_NAME_MAX, allFolders, folderKey, folderLabel, folderNamed, inFolder, moveProblem, relocation, type FolderPath } from '../../src/lib/storage/folders';

const KEY = 'edentext-autotext';
const ODD = ['A/B', 'A › B', '["A","B"]', 'a\\b', '  padded ', 'p:["x"]', 'e\u0301', '\u200f', 'c:'];
const text = (name: string, ...folder: string[]) =>
  ({ name, shortcut: '', category: folder[0] ?? '', ...(folder.length > 1 ? { sub: folder.slice(1) } : {}), content: `<p>${name}</p>` });

const disk = { full: false };
let idb: ReturnType<typeof fakeIndexedDb>;
beforeEach(() => {
  disk.full = false;
  localStorage.clear();
  idb = fakeIndexedDb(disk);
  vi.stubGlobal('indexedDB', { open: idb.open });
  vi.stubGlobal('IDBKeyRange', { bound: (lower: string, upper: string) => ({ lower, upper }) });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// The modules read afresh over the same storage: another tab, or the next start.
async function tab() {
  vi.resetModules();
  const m = await import('../../src/lib/storage/autoText.svelte');
  const { folderOf } = await import('../../src/lib/storage/autoText');
  const c = await import('../../src/lib/storage/autoTextCategories');
  const bar = await import('../../src/lib/storage/quickAccess.svelte');
  const pane = await import('../../src/lib/storage/textLibrary.svelte');
  await m.autoTextLoaded();
  return {
    ...m, ...c, ...bar, ...pane,
    all: () => Object.fromEntries(m.autoTextEntries().map((e) => [e.name, folderLabel(folderOf(e))])),
    folders: () => m.autoTextFolders().map(folderLabel),
    id: (name: string) => m.autoTextEntries().find((e) => e.name === name)!.id,
  };
}

describe('AutoText folders', () => {
  it('leaves entries of an earlier version and any name as they are', async () => {
    const old = ODD.map((category, i) => ({ id: `e${i}`, ...text(`T${i}`, category) }));
    for (const e of old) idb.data.set(e.id, e);
    const before = JSON.stringify([...idb.data]);
    const m = await tab();
    expect(m.autoTextEntries().map((e) => e.category)).toEqual(ODD);
    expect(m.autoTextFolders().map((f) => f.length)).toEqual(ODD.map(() => 1));
    expect(JSON.stringify([...idb.data])).toBe(before);
    // A folder below each, and its button and fold survive its new place.
    for (const name of ODD) {
      expect(await m.addAutoTextFolder([name, 'Sub'])).toBe('stored');
      expect(m.folderOfCommand(m.folderCommand([name]))).toEqual([name]);
      expect(m.folderOfCommand(m.folderCommand([name, name]))).toEqual([name, name]);
    }
    const next = await tab();
    expect(next.autoTextEntries().map((e) => e.category)).toEqual(ODD);
    expect(next.autoTextFolders()).toHaveLength(2 * ODD.length);
  });

  it('makes, renames, moves, merges and deletes folders with all in them', async () => {
    const m = await tab();
    await m.addAutoText([text('Hello', 'Letters'), text('Bye', 'Letters', 'Business'), text('Due', 'Contracts', 'Terms'), text('Loose')]);
    await m.addAutoTextFolder(['Letters', 'Business', 'Empty']);
    m.changeQuickAccess(() => ({ position: 'above', commands: ['bold', m.folderCommand(['Letters']), m.folderCommand(['Letters', 'Business'])] }));
    m.setFoldedGroups([m.folderGroup('text', ['Letters', 'Business'])]);
    expect(await m.moveFolder(['Letters'], ['Contracts', 'Mail'])).toBe('stored');
    const moved = { Bye: 'Contracts › Mail › Business', Due: 'Contracts › Terms', Hello: 'Contracts › Mail', Loose: '' };
    expect(m.all()).toEqual(moved);
    expect(m.folders()).toEqual(['Contracts', 'Contracts › Mail', 'Contracts › Mail › Business', 'Contracts › Mail › Business › Empty', 'Contracts › Terms']);
    expect(m.quickAccess().commands.slice(1).map((id) => folderLabel(m.folderOfCommand(id)!))).toEqual(['Contracts › Mail', 'Contracts › Mail › Business']);
    expect(m.foldedGroups()).toEqual([m.folderGroup('text', ['Contracts', 'Mail', 'Business'])]);
    expect((await tab()).all()).toEqual(moved);
    // Into one of the same name, but for case: the two are one, with what lies below.
    await m.addAutoTextFolder(['Post', 'BUSINESS']);
    await m.moveFolder(['Contracts', 'Mail'], ['Post']);
    expect(m.all().Bye).toBe('Post › BUSINESS');
    expect(m.folders()).toEqual(['Contracts', 'Contracts › Terms', 'Post', 'Post › BUSINESS', 'Post › BUSINESS › Empty']);
    // Deleted: one level up, its own button gone, the ones below still there.
    await m.moveFolder(['Post'], null);
    expect(m.all()).toEqual({ Bye: 'BUSINESS', Due: 'Contracts › Terms', Hello: '', Loose: '' });
    expect(m.quickAccess().commands.slice(1)).toEqual([m.folderCommand(['BUSINESS'])]);
    // One that an entry leaves stays, empty.
    await m.updateAutoText([m.id('Bye')], { category: '', sub: undefined });
    await m.removeAutoText([m.id('Due')]);
    expect((await tab()).folders()).toEqual(['BUSINESS', 'BUSINESS › Empty', 'Contracts', 'Contracts › Terms']);
  });

  it('changes nothing where a move is not stored', async () => {
    const m = await tab();
    await m.addAutoText([text('One', 'A', 'B'), text('Two', 'A')]);
    await m.addAutoTextFolder(['A', 'C']);
    const before = JSON.stringify([...idb.data]);
    disk.full = true;
    expect(await m.moveFolder(['A'], ['Z'])).toBe('storage');
    expect(await m.moveFolder(['A'], null)).toBe('storage');
    expect(await m.addAutoTextFolder(['Y'])).toBe('storage');
    expect(JSON.stringify([...idb.data])).toBe(before);
    expect([m.all(), m.folders()]).toEqual([{ One: 'A › B', Two: 'A' }, ['A', 'A › B', 'A › C']]);
  });

  it('works without a database, and moves over once there is one', async () => {
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked'); } });
    const m = await tab();
    await m.addAutoTextFolder(['Empty', 'Sub']);
    await m.addAutoText([text('One', 'A', 'B')]);
    await m.moveFolder(['A'], ['Empty', 'A']);
    const want = ['Empty', 'Empty › A', 'Empty › A › B', 'Empty › Sub'];
    expect((await tab()).folders()).toEqual(want);
    vi.stubGlobal('indexedDB', { open: idb.open });
    const next = await tab();
    expect([next.folders(), next.all()]).toEqual([want, { One: 'Empty › A › B' }]);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect((await tab()).folders()).toEqual(want);
  });

  it('keeps two tabs in step, and what one changed while the other moved the folder', async () => {
    const a = await tab(), b = await tab();
    await a.addAutoText([text('One', 'A')]);
    await a.addAutoTextFolder(['Empty']);
    await vi.waitFor(() => expect(b.folders()).toEqual(['A', 'Empty']));
    // The second change starts from a list that has not heard of the first.
    const id = b.id('One');
    await a.moveFolder(['A'], ['Empty', 'A']);
    await b.updateAutoText([id], { name: 'New' });
    await vi.waitFor(() => { expect(a.all()).toEqual({ New: 'Empty › A' }); expect(b.all()).toEqual({ New: 'Empty › A' }); });
    await b.moveFolder(['Empty'], null);
    await vi.waitFor(() => expect(a.folders()).toEqual(['A']));
  });

  it('loses no entry and no folder over any run of moves', async () => {
    const random = mulberry32(7), pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    let paths: FolderPath[] = Array.from({ length: 40 }, () => Array.from({ length: Math.floor(random() * 5) }, () => pick(['a', 'A', 'b', 'a/b', 'a › b'])));
    for (let i = 0; i < 400; i++) {
      const folders = allFolders(paths);
      const from = pick(folders), parent = pick([[], ...folders]);
      if (!from || moveProblem(folders, from, parent)) continue;
      const move = relocation(folders, from, random() < 0.2 ? from.slice(0, -1) : [...parent, from.at(-1)!]);
      const next = paths.map(move);
      next.forEach((path, n) => {
        if (!inFolder(paths[n], from)) expect(path).toBe(paths[n]);
        expect(path.length).toBeLessThanOrEqual(MAX_FOLDER_DEPTH);
      });
      paths = next;
    }
    expect(paths).toHaveLength(40);
  });

  it('reads a typed folder by its label, and nothing into a new name', () => {
    const folders = allFolders([['Letters', 'Business'], ['A › B'], ['x/y']]);
    expect(folderNamed('letters › business', folders)).toEqual(['Letters', 'Business']);
    expect(folderNamed('Letters › New  one', folders)).toEqual(['Letters', 'New one']);
    expect(folderNamed('A › B', folders)).toEqual(['A › B']);
    expect(folderNamed('x/z', folders)).toEqual(['x/z']);
    expect(folderNamed('  ', folders)).toEqual([]);
  });
});

describe('the AutoText file', () => {
  const schema = getSchema(extensions);
  const own = [text('One', 'A/B', 'C › D'), text('Two', 'A/B'), text('Three')].map((e, i) => ({ ...e, id: String(i) }));

  it('carries folders, empty ones too, and shows an earlier version the outermost', () => {
    const file = autoTextFile(own, allFolders([['A/B', 'C › D'], ['Empty', 'Below']]));
    const read = readAutoTextFile(file, [], schema)!;
    expect(read.add.map((e) => [e.name, e.category, e.sub])).toEqual([['One', 'A/B', ['C › D']], ['Two', 'A/B', undefined], ['Three', '', undefined]]);
    expect(read.folders.map(folderKey)).toContain('["Empty","Below"]');
    const raw = JSON.parse(file);
    expect([raw.format, raw.version, raw.entries.map((e: { category: string }) => e.category)]).toEqual([KEY, 1, ['A/B', 'A/B', '']]);
  });

  it('takes an earlier version\'s file as it was', () => {
    const file = JSON.stringify({ format: KEY, version: 1, entries: ODD.map((c, i) => ({ name: `T${i}`, shortcut: '', category: c, content: '<p>x</p>' })) });
    expect(readAutoTextFile(file, [], schema)!.add.map((e) => [e.category, e.sub])).toEqual(ODD.map((c) => [c.trim(), undefined]));
  });

  it('bounds what a foreign file can make, and drops no entry for it', () => {
    const deep = Array.from({ length: 5000 }, () => 'x');
    const entries = [
      { ...text('Deep', 'T'), sub: deep }, { ...text('Long', 'T'), sub: ['y'.repeat(1e6)] }, { ...text('Odd', 'T'), sub: [1, null, {}] }, { ...text('Not a list', 'T'), sub: 'abc' }, { ...text('No category'), sub: ['x'] },
      ...Array.from({ length: MAX_FOLDERS + 50 }, (_, i) => text(`N${i}`, 'T', `f${i}`)),
    ];
    const folders = [...Array.from({ length: 1e5 }, (_, i) => [`k${i}`]), 'x', null, [[]]];
    const read = readAutoTextFile(JSON.stringify({ format: KEY, version: 1, entries, folders }), [], schema)!;
    expect(read.add).toHaveLength(entries.length);
    expect(read.add[0].sub).toHaveLength(MAX_FOLDER_DEPTH - 1);
    expect(read.add[1].sub![0]).toHaveLength(FOLDER_NAME_MAX);
    expect(read.add.slice(2, 5).map((e) => e.sub)).toEqual([undefined, undefined, undefined]);
    expect(allFolders(read.add.map((e) => [e.category, ...(e.sub ?? [])]).filter((p) => p[0]), read.folders).length).toBeLessThanOrEqual(MAX_FOLDERS);
    expect(read.raised).toBeGreaterThan(50);
  });
});

describe('template folders', () => {
  const draft = (name: string, folder?: string[]) => ({ name, ext: 'ott', bytes: new Uint8Array([1]), preview: null, folder });
  async function gallery() {
    vi.resetModules();
    const m = await import('../../src/lib/storage/ownTemplates.svelte');
    await m.ownTemplatesLoaded();
    return { ...m, all: () => Object.fromEntries(m.ownTemplates().map((e) => [e.name, folderLabel(e.folder ?? [])])), names: () => m.templateFolders().map(folderLabel) };
  }

  it('hold templates, stay when empty and move with all in them', async () => {
    idb.data.set('m:old', { id: 'old', name: 'Old', fileName: 'Old.ott', created: 1, changed: 1, size: 1 });
    const m = await gallery(), other = await gallery();
    expect(m.all()).toEqual({ Old: '' });
    const first = await m.saveOwnTemplate(draft('Lease', ['Contracts', 'Rent']));
    if (!first.ok) throw new Error('not stored');
    await m.copyOwnTemplate(first.id);
    await m.saveOwnTemplate(draft('Lease'), first.id);
    await m.addOwnFolder(['Empty']);
    await m.moveOwnTemplate('old', ['Contracts']);
    expect(m.all()).toEqual({ Lease: 'Contracts › Rent', 'Lease (2)': 'Contracts › Rent', Old: 'Contracts' });
    disk.full = true;
    expect(await m.moveOwnFolder(['Contracts'], ['Empty', 'Contracts'])).toBe('full');
    expect(m.all().Old).toBe('Contracts');
    disk.full = false;
    expect(await m.moveOwnFolder(['Contracts'], ['Empty', 'Contracts'])).toBeNull();
    expect(m.names()).toEqual(['Empty', 'Empty › Contracts', 'Empty › Contracts › Rent']);
    await m.moveOwnFolder(['Empty', 'Contracts'], null);
    await vi.waitFor(() => expect(other.all()).toEqual({ Lease: 'Empty › Rent', 'Lease (2)': 'Empty › Rent', Old: 'Empty' }));
    for (const e of m.ownTemplates()) await m.deleteOwnTemplate(e.id);
    expect((await gallery()).names()).toEqual(['Empty', 'Empty › Rent']);
    // What a version without folders lists has no trace of them.
    expect([...idb.data.keys()]).toEqual(['folders']);
  });
});
