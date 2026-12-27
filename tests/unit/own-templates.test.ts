// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The reader's own templates (File ▸ Save as My Template): the store with its limits, over
// a storage that is blocked or full, and between two tabs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeIndexedDb } from '../fakeIdb';

const MB = 1024 * 1024;
const PICTURE = { type: 'image/png', bytes: new Uint8Array([7]) };
const draft = (name: string, bytes = new Uint8Array([1, 2, 3]), ext = 'ott') => ({ name, ext, bytes, preview: PICTURE });

// The module read afresh over the same storage: another tab, or the next start.
async function tab() {
  vi.resetModules();
  const m = await import('../../src/lib/storage/ownTemplates.svelte');
  const store = await import('../../src/lib/storage/ownTemplates');
  await m.ownTemplatesLoaded();
  return { ...m, ...store, names: () => m.ownTemplates().map((e) => e.name) };
}

describe('own templates', () => {
  const disk = { full: false };
  let idb: ReturnType<typeof fakeIndexedDb>;
  beforeEach(() => {
    disk.full = false;
    idb = fakeIndexedDb(disk);
    vi.stubGlobal('indexedDB', { open: idb.open });
    vi.stubGlobal('IDBKeyRange', { bound: (lower: string, upper: string) => ({ lower, upper }) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('stores, lists without the bytes, replaces, renames and deletes', async () => {
    const m = await tab();
    const first = await m.saveOwnTemplate(draft(' Letter 10 '));
    await m.saveOwnTemplate(draft('Letter 2', undefined, 'dotx'));
    expect(m.names()).toEqual(['Letter 2', 'Letter 10']);
    const [, letter] = m.ownTemplates();
    expect(first).toEqual({ ok: true, id: letter.id });
    expect(letter).toMatchObject({ fileName: 'Letter 10.ott', size: 3, preview: PICTURE });
    expect(letter).not.toHaveProperty('bytes');
    // A name in use, whatever its case, is refused unless that very one is to be replaced.
    expect(await m.saveOwnTemplate(draft('LETTER 10', new Uint8Array([9])))).toEqual({ ok: false, why: 'name' });
    expect([...(await m.readTemplateBytes(letter.id))!]).toEqual([1, 2, 3]);
    expect(await m.saveOwnTemplate(draft('Letter 10', new Uint8Array([9]), 'dotm'), letter.id)).toEqual({ ok: true, id: letter.id });
    expect(m.ownTemplates()[1]).toMatchObject({ fileName: 'Letter 10.dotm', size: 1, created: letter.created });
    expect([...(await m.readTemplateBytes(letter.id))!]).toEqual([9]);
    expect(await m.renameOwnTemplate(letter.id, 'letter 2')).toBe('name');
    expect(await m.renameOwnTemplate(letter.id, 'A/B')).toBeNull();
    expect(m.ownTemplates()[0]).toMatchObject({ name: 'A/B', fileName: 'AB.dotm', preview: PICTURE });
    expect(await m.deleteOwnTemplate(letter.id)).toBeNull();
    expect(m.names()).toEqual(['Letter 2']);
    expect(idb.data.size).toBe(2);
    expect(await m.renameOwnTemplate(letter.id, 'Gone')).toBe('gone');
  });

  it('copies a template with its file under a free name', async () => {
    const t = await tab();
    const first = await t.saveOwnTemplate(draft('Letter'));
    if (!first.ok) throw new Error('not stored');
    await t.copyOwnTemplate(first.id);
    const again = await t.copyOwnTemplate(first.id);
    expect(t.names()).toEqual(['Letter', 'Letter (2)', 'Letter (3)']);
    expect(again.ok && await t.readTemplateBytes(again.id)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await t.copyOwnTemplate('gone')).toEqual({ ok: false, why: 'gone' });
  });

  it('keeps to its limits and deletes nothing for a new one', async () => {
    const m = await tab();
    expect(await m.saveOwnTemplate(draft('Big', new Uint8Array(50 * MB + 1)))).toEqual({ ok: false, why: 'tooLarge' });
    const record = (i: number, size: number) => idb.data.set(`m:${i}`, { id: String(i), name: `T${i}`, fileName: `T${i}.ott`, created: 1, changed: 1, size });
    for (let i = 0; i < 10; i++) record(i, 50 * MB - (i ? 0 : 3));
    expect((await m.saveOwnTemplate(draft('Fits'))).ok).toBe(true);
    expect(await m.saveOwnTemplate(draft('Over', new Uint8Array(1)))).toEqual({ ok: false, why: 'total' });
    // Replacing counts the new file in place of the old one.
    expect((await m.saveOwnTemplate(draft('T1', new Uint8Array(1)), '1')).ok).toBe(true);
    for (let i = 0; i < 199; i++) record(i, 1);
    expect(m.names()).toHaveLength(11);
    expect(await m.saveOwnTemplate(draft('One more'))).toEqual({ ok: false, why: 'tooMany' });
    expect((await m.saveOwnTemplate(draft('T5'), '5')).ok).toBe(true);
    expect(m.names()).toHaveLength(200);
  });

  it('changes nothing where the storage is full or blocked', async () => {
    const m = await tab();
    await m.saveOwnTemplate(draft('Kept'));
    const [kept] = m.ownTemplates();
    disk.full = true;
    expect(await m.saveOwnTemplate(draft('New'))).toEqual({ ok: false, why: 'full' });
    expect(await m.saveOwnTemplate(draft('Kept', new Uint8Array([7])), kept.id)).toEqual({ ok: false, why: 'full' });
    expect([...(await m.readTemplateBytes(kept.id))!]).toEqual([1, 2, 3]);
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked'); } });
    expect(await m.saveOwnTemplate(draft('New'))).toEqual({ ok: false, why: 'blocked' });
    expect(await m.deleteOwnTemplate(kept.id)).toBe('blocked');
    expect(m.names()).toEqual(['Kept']);
    expect((await tab()).names()).toEqual([]);
  });

  it('keeps two tabs in step', async () => {
    const a = await tab(), b = await tab();
    await a.saveOwnTemplate(draft('Shared'));
    await vi.waitFor(() => expect(b.names()).toEqual(['Shared']));
    // The store decides about a name, not a list that has not heard yet.
    expect((await a.saveOwnTemplate(draft('Race'))).ok).toBe(true);
    expect(await b.saveOwnTemplate(draft('Race'))).toEqual({ ok: false, why: 'name' });
    await b.deleteOwnTemplate(b.ownTemplates().find((e) => e.name === 'Shared')!.id);
    await vi.waitFor(() => expect(a.names()).toEqual(['Race']));
  });

  it('follows the installation and "Off" for kept documents', async () => {
    const on = await tab();
    expect(on.ownTemplateOffer()).toEqual({ gallery: true, shown: true, save: true });
    const offer = async (templates: unknown) => {
      const m = await tab();
      (await import('../../src/lib/storage/hostConfig.svelte')).setEmbedHostConfig('templates', templates);
      return m.ownTemplateOffer();
    };
    expect(await offer({ save: false })).toEqual({ gallery: true, shown: false, save: false });
    expect(await offer({ enabled: false })).toEqual({ gallery: false, shown: false, save: false });
    expect(await offer({ builtIn: false })).toEqual({ gallery: false, shown: true, save: true });
    // What was stored before stays in reach.
    await on.saveOwnTemplate(draft('Mine'));
    expect(await offer({ save: false })).toEqual({ gallery: true, shown: true, save: false });
    expect(await offer({ builtIn: false })).toEqual({ gallery: true, shown: true, save: true });
    expect(await offer({ builtIn: false, save: false })).toEqual({ gallery: true, shown: true, save: false });
    expect(await offer({ enabled: false })).toEqual({ gallery: false, shown: false, save: false });
    const { saveRetention } = await import('../../src/lib/storage/docScope');
    saveRetention('none');
    expect((await tab()).ownTemplateOffer()).toEqual({ gallery: true, shown: true, save: false });
  });
});
