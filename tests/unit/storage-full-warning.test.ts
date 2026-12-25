// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A full storage warns once, the same for the body and the header or footer, and points
// at the other documents where there are any to delete.
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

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
    vi.resetModules();
    return { save: await import('../../src/lib/storage/autosave'), scope: await import('../../src/lib/storage/docScope') };
  };
  const fill = () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    room = () => spy.mockRestore();
  };
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('confirm', vi.fn(() => false));
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { room(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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
});
