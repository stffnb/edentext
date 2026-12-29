// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A full storage warns once, the same for the body and the header or footer, and points
// at the other documents where there are any to delete.
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { fakeIndexedDb } from '../fakeIdb';

// A tab that ended takes its debounced write along: left running, it would store its older
// document over the next one's. IndexedDB's own timers run on, as in the browser.
let writes: ReturnType<typeof setTimeout>[] = [];
const closeEditors = () => { writes.forEach(clearTimeout); writes = []; };
beforeEach(() => {
  const start = setTimeout;
  vi.stubGlobal('setTimeout', (fn: () => void, ms?: number) => {
    const id = start(fn, ms);
    if (ms === 1000) writes.push(id);
    return id;
  });
});
afterEach(() => { closeEditors(); vi.unstubAllGlobals(); });

describe('a full storage', () => {
  it('warns once, naming the other documents when the browser keeps some', async () => {
    localStorage.clear();
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { t } = await import('../../src/lib/i18n/i18n.svelte');
    const { saveHfDoc } = await import('../../src/lib/storage/headerFooter');
    const { warnStorageFull } = await import('../../src/lib/storage/autosave');
    localStorage.setItem('edentext-live@other', String(Date.now()));
    localStorage.setItem('edentext-doc@other', '{"type":"doc","content":[]}');
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    saveHfDoc('header', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] });
    warnStorageFull('edentext-doc', new Error('full'));
    setItem.mockRestore();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(t().dialogs.autosaveQuotaOthers);
  });
});

// The editor on a storage that takes no write until `room` is made.
describe('a storage that refuses every write', () => {
  const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  let room: () => void;
  const load = async () => {
    closeEditors();
    vi.resetModules();
    return { save: await import('../../src/lib/storage/autosave'), scope: await import('../../src/lib/storage/docScope') };
  };
  // `tab`: the tab's own storage, which has a quota of its own, still takes a write; `only`: the keys refused.
  const fill = (tab = false, only = '') => {
    const local = localStorage, set = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if ((!tab || this === local) && k.startsWith(only)) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, k, v);
    });
    room = () => spy.mockRestore();
  };
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('confirm', vi.fn(() => false));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { room(); vi.restoreAllMocks(); });

  it('hands the stored document over at the start', async () => {
    localStorage.setItem('edentext-doc', JSON.stringify(doc('kept')));
    fill();
    const { save } = await load();
    expect(await save.loadDocument()).toEqual(doc('kept'));
    save.markDocumentLoaded();
    expect(alert).not.toHaveBeenCalled();
  });

  it('keeps a setting for the page, and stores it and the text once there is room', async () => {
    localStorage.setItem('edentext-page-orientation', 'portrait');
    const { save, scope } = await load();
    fill();
    scope.docStore.setItem('edentext-page-orientation', 'landscape');
    save.saveDocument(() => doc('newer'));
    save.flushDocument();
    expect(scope.docStore.getItem('edentext-page-orientation')).toBe('landscape');
    expect(localStorage.getItem('edentext-page-orientation')).toBe('portrait');
    expect(alert).toHaveBeenCalledTimes(1);
    room();
    save.flushDocument();
    expect(localStorage.getItem('edentext-page-orientation')).toBe('landscape');
    expect(JSON.parse(localStorage.getItem('edentext-doc')!)).toEqual(doc('newer'));
  });

  it('leaves nothing of a replaced document in place of what did not fit', async () => {
    localStorage.setItem('edentext-doc', JSON.stringify(doc('replaced')));
    localStorage.setItem('edentext-header', JSON.stringify(doc('its header')));
    const { save, scope } = await load();
    fill();
    scope.documentReplaced();
    scope.docStore.setItem('edentext-header', JSON.stringify(doc('new header')));
    save.saveDocument(() => doc('new'));
    save.flushDocument();
    expect([localStorage.getItem('edentext-doc'), localStorage.getItem('edentext-header')]).toEqual([null, null]);
  });

  it('parks a document that stopped the editor where no second copy fits, and only if a write passes', async () => {
    const big = JSON.stringify(doc('x'.repeat(3_000_000)));
    localStorage.setItem('edentext-doc', big);
    localStorage.setItem('edentext-doc-loading', '1');
    fill();
    let { save } = await load();
    expect(await save.loadDocument()).toBeNull();
    expect(localStorage.getItem('edentext-doc')).toBe(big);
    room();
    localStorage.setItem('edentext-doc-loading', '1');
    ({ save } = await load());
    expect(await save.loadDocument()).toBeNull();
    expect(localStorage.getItem('edentext-doc')).toBeNull();
    expect(localStorage.getItem('edentext-doc-broken')).toBe(big);
  });

  // The next start of the same tab: `on` answers the question.
  const restart = async (on: boolean) => {
    vi.stubGlobal('confirm', vi.fn(() => on));
    const next = await load();
    // Other parts of the document show after one reload of the tab.
    let again: () => void;
    const reloaded = new Promise<'reload'>((ok) => { again = () => ok('reload'); });
    vi.stubGlobal('location', { ...location, reload: () => again() });
    let doc = await Promise.race([next.save.loadDocument(), reloaded]);
    if (doc === 'reload') doc = await (await load()).save.loadDocument();
    (await import('../../src/lib/storage/autosave')).markDocumentLoaded();
    return doc;
  };

  it.each([true, false])('offers the text it had no room for at the next start (%s), and never loses the other', async (on) => {
    vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open });
    localStorage.setItem('edentext-doc', JSON.stringify(doc('older')));
    const { save } = await load();
    fill();
    save.saveDocument(() => doc('newer'));
    save.flushDocument();
    const { readUnstored, listSnapshots } = await import('../../src/lib/storage/snapshots');
    expect((await readUnstored())?.doc).toEqual(doc('newer'));
    expect(await restart(on)).toEqual(doc(on ? 'newer' : 'older'));
    expect(confirm).toHaveBeenCalledTimes(1);
    // Taken up without room it is offered again; declined it is a version.
    expect(await restart(false)).toEqual(doc('older'));
    expect(confirm).toHaveBeenCalledTimes(on ? 1 : 0);
    expect(await listSnapshots()).toHaveLength(on ? 2 : 1);
  });

  // The header as it is read in the next start of a new tab, and the versions with theirs.
  const HEADER = 'edentext-header';
  const inNewTab = async (on: boolean) => {
    // The closing tab's writes to IndexedDB land first.
    await (await import('../../src/lib/storage/snapshots')).readUnstored();
    sessionStorage.clear();
    sessionStorage.setItem('edentext-tab-doc', '');
    const text = await restart(on);
    const { docStore } = await import('../../src/lib/storage/docScope');
    const { listSnapshots, readSnapshot } = await import('../../src/lib/storage/snapshots');
    const versions = await Promise.all((await listSnapshots()).map(async (at) => {
      const { parts, ...doc } = await readSnapshot(at) as { parts?: [string, string][] };
      return { doc, header: Object.fromEntries(parts ?? [])[HEADER] };
    }));
    return { text, header: docStore.getItem(HEADER), versions };
  };

  it.each([true, false])('offers a new tab the whole document (%s), and keeps the other one whole as a version', async (on) => {
    vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open });
    localStorage.setItem('edentext-doc', JSON.stringify(doc('older')));
    localStorage.setItem(HEADER, '"older"');
    const { save, scope } = await load();
    fill(true);
    save.saveDocument(() => doc('newer'));
    save.flushDocument();
    // Changed after the text was set aside, it still belongs to it.
    scope.docStore.setItem(HEADER, '"newer"');
    save.flushDocument();
    const older = { doc: doc('older'), header: '"older"' }, newer = { doc: doc('newer'), header: '"newer"' };
    const [shown, other] = on ? [newer, older] : [older, newer];
    for (const _ of on ? [1, 2] : [1]) {
      const got = await inNewTab(on);
      expect([got.text, got.header]).toEqual([shown.doc, shown.header]);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(got.versions).toMatchObject([other]);
    }
    room();
    if (on) await restart(true);
    const got = await inNewTab(on);
    expect([got.text, got.header]).toEqual([shown.doc, shown.header]);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('gives a new tab the header that did not fit under a text that did, and no older one', async () => {
    vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open });
    const { save, scope } = await load();
    save.saveDocument(() => doc('text'));
    save.flushDocument();
    fill(true, HEADER);
    scope.docStore.setItem(HEADER, '"newer"');
    save.flushDocument();
    expect(await inNewTab(false)).toEqual({ text: doc('text'), header: '"newer"', versions: [] });
    room();
    const { docStore } = await import('../../src/lib/storage/docScope');
    docStore.setItem(HEADER, '"newest"');
    (await import('../../src/lib/storage/autosave')).flushDocument();
    expect((await inNewTab(false)).header).toBe('"newest"');
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([true, false])('makes what it could not read at the start a version instead of dropping it (text refused: %s)', async (text) => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    localStorage.setItem('edentext-doc', JSON.stringify(doc('older')));
    const { save, scope } = await load();
    fill(true, text ? '' : HEADER);
    scope.docStore.setItem(HEADER, '"newer"');
    if (text) save.saveDocument(() => doc('newer'));
    save.flushDocument();
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    // The next start gets no answer the first time it asks.
    await (await import('../../src/lib/storage/snapshots')).readUnstored();
    let asked = 0;
    vi.stubGlobal('indexedDB', { open: () => {
      if (asked++) return idb.open();
      const req: { error: Error; onerror?: () => void } = { error: new Error('no answer') };
      queueMicrotask(() => req.onerror?.());
      return req;
    } });
    sessionStorage.clear();
    sessionStorage.setItem('edentext-tab-doc', '');
    expect(await restart(false)).toEqual(doc('older'));
    const { listSnapshots, readSnapshot, readUnstored } = await import('../../src/lib/storage/snapshots');
    expect(await readUnstored()).toBeNull();
    const kept = await Promise.all((await listSnapshots()).map(readSnapshot));
    expect(kept).toEqual([{ ...doc(text ? 'newer' : 'older'), parts: [[HEADER, '"newer"']] }]);
  });

  it('asks nothing once the text was stored after all', async () => {
    vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open });
    const { save } = await load();
    fill();
    save.saveDocument(() => doc('refused'));
    save.flushDocument();
    room();
    save.saveDocument(() => doc('stored'));
    save.flushDocument();
    expect(await restart(false)).toEqual(doc('stored'));
    expect(confirm).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('says that changes may be missing where no newer text could be kept', async () => {
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => fn());
    localStorage.setItem('edentext-doc', JSON.stringify(doc('older')));
    const { save } = await load();
    fill(true);
    save.saveDocument(() => doc('newer'));
    save.flushDocument();
    expect(await restart(false)).toEqual(doc('older'));
    expect(alert).toHaveBeenCalledTimes(2);
    await restart(false);
    expect(alert).toHaveBeenCalledTimes(2);
  });

  it('carries a refused part of the document over a reload', async () => {
    localStorage.setItem('edentext-page-orientation', 'portrait');
    const { scope } = await load();
    fill(true);
    scope.docStore.setItem('edentext-page-orientation', 'landscape');
    expect((await load()).scope.docStore.getItem('edentext-page-orientation')).toBe('landscape');
  });

  it('tells the user once about words and entries of theirs, never about a switch', async () => {
    await load();
    const { prefs } = await import('../../src/lib/storage/prefs');
    const { saveAutoCorrectEntries } = await import('../../src/lib/storage/autoCorrect');
    fill();
    prefs.setItem('edentext-ruler', 'true');
    expect(alert).not.toHaveBeenCalled();
    saveAutoCorrectEntries([{ from: 'a', to: 'b' }]);
    saveAutoCorrectEntries([{ from: 'c', to: 'd' }]);
    expect(alert).toHaveBeenCalledTimes(1);
  });
});
