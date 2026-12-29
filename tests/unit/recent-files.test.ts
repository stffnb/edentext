// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The recent-files list (storage/recentFiles.ts): dedupe, newest first, capped at
// eight, tolerant of corrupt localStorage, and never recording a handle-less file —
// nothing could reopen it. jsdom has no IndexedDB, so the handle store no-ops.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fakeIndexedDb } from '../fakeIdb';
import { pathHandle, pathOf } from '../../src/lib/storage/desktopFiles';
import { loadRecentFiles, rememberRecentFile, forgetRecentFile, forgetRecentFiles, getHandle, pruneRecentFiles, readRecentFile } from '../../src/lib/storage/recentFiles';

const KEY = 'edentext-recent-files';

// A stand-in for a picker handle; without IndexedDB it is matched by name only.
const stubHandle = () => ({ isSameEntry: async () => false }) as unknown as FileSystemFileHandle;

describe('recent files', () => {
  beforeEach(() => localStorage.clear());

  it('starts empty and survives corrupt or foreign values under its key', () => {
    expect(loadRecentFiles()).toEqual([]);
    localStorage.setItem(KEY, 'not json{');
    expect(loadRecentFiles()).toEqual([]);
    localStorage.setItem(KEY, '{"a":1}');
    expect(loadRecentFiles()).toEqual([]);
    localStorage.setItem(KEY, '[{"id":"x","name":"ok.odt","at":1},{"id":"y","at":2},null]');
    expect(loadRecentFiles().map((f) => f.name)).toEqual(['ok.odt']);
  });

  it('records nothing without a handle — there is nothing to reopen from', async () => {
    await rememberRecentFile('a.odt', null);
    expect(loadRecentFiles()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('remembers newest first and dedupes a same-named file, keeping its id', async () => {
    await rememberRecentFile('a.odt', stubHandle());
    await rememberRecentFile('b.odt', stubHandle());
    expect(loadRecentFiles().map((f) => f.name)).toEqual(['b.odt', 'a.odt']);

    const idA = loadRecentFiles()[1].id;
    await rememberRecentFile('a.odt', stubHandle());
    const list = loadRecentFiles();
    expect(list.map((f) => f.name)).toEqual(['a.odt', 'b.odt']);
    expect(list[0].id).toBe(idA);
  });

  it('keeps at most eight entries, dropping the oldest', async () => {
    for (let i = 1; i <= 10; i++) await rememberRecentFile(`f${i}.odt`, stubHandle());
    const names = loadRecentFiles().map((f) => f.name);
    expect(names).toHaveLength(8);
    expect(names[0]).toBe('f10.odt');
    expect(names).not.toContain('f1.odt');
    expect(names).not.toContain('f2.odt');
  });

  it('forgetRecentFile drops one entry, forgetRecentFiles removes the key', async () => {
    await rememberRecentFile('a.odt', stubHandle());
    await rememberRecentFile('b.odt', stubHandle());
    const idB = loadRecentFiles()[0].id;
    expect(forgetRecentFile(idB).map((f) => f.name)).toEqual(['a.odt']);
    forgetRecentFiles();
    expect(loadRecentFiles()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('readRecentFile reports a missing handle as gone', async () => {
    expect(await readRecentFile('nope')).toBe('gone');
  });

  describe('with a handle store', () => {
    beforeEach(() => vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open }));
    afterEach(() => vi.unstubAllGlobals());
    const names = () => loadRecentFiles().map((f) => f.name);

    it('keeps two files of one name apart, and one file once', async () => {
      await rememberRecentFile('report.docx', pathHandle('/a/report.docx'));
      const first = loadRecentFiles()[0].id;
      await rememberRecentFile('report.docx', pathHandle('/b/report.docx'));
      await rememberRecentFile('report.docx', pathHandle('/b/report.docx'));
      expect(names()).toEqual(['report.docx', 'report.docx']);
      // Another tab's document is bound to the first by this id.
      expect(pathOf((await getHandle(first))!)).toBe('/a/report.docx');
    });

    it('drops an entry without a handle, but none while the store gives no answer', async () => {
      await rememberRecentFile('a.odt', pathHandle('/a.odt'));
      const [a] = loadRecentFiles();
      localStorage.setItem(KEY, JSON.stringify([a, { id: 'dead', name: 'dead.odt', at: 1 }]));
      const working = indexedDB;
      vi.stubGlobal('indexedDB', { open: () => { throw new Error('no answer'); } });
      await pruneRecentFiles();
      expect(names()).toEqual(['a.odt', 'dead.odt']);
      expect(await readRecentFile(a.id)).toBe('denied');
      vi.stubGlobal('indexedDB', working);
      await pruneRecentFiles();
      expect(names()).toEqual(['a.odt']);
    });
  });
});
