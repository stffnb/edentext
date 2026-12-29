// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { fakeIndexedDb } from '../fakeIdb';

// A document stored by a newer version: what this one does not know goes, its text stays,
// and the whole document is kept before anything can be written over it.
const text = (t: string, ...marks: string[]) => ({ type: 'text', text: t, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const P = (...content: object[]) => ({ type: 'paragraph', content });
const NEWER = {
  type: 'doc', content: [
    P(text('Known '), text('marked', 'bold', 'sparkle'), { type: 'badge', attrs: { text: ' badge' } }),
    { type: 'callout', content: [text('called '), text('out', 'bold')] },
    { type: 'board', content: [{ type: 'card', content: [P(text('card one'))] }, { type: 'card', content: [P(text('card two'))] }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [P(text('item'))] }, { type: 'taskItem', content: [P(text('task'))] }] },
  ],
};
const LINES = ['Known marked badge', 'called out', 'card one', 'card two', 'item', 'task'];
const schema = getSchema(extensions);
const lines = (json: object) => {
  const doc = schema.nodeFromJSON(json), out: string[] = [];
  doc.check();
  doc.descendants((n) => { if (n.isTextblock) out.push(n.textContent); });
  return out;
};
const said = vi.fn();

async function start() {
  vi.resetModules();
  const m = await import('../../src/lib/import/newerContent');
  await m.settleNewerContent();
  return import('../../src/lib/storage/autosave');
}
/** The closed copies of this browser, by id. */
const copies = () => Object.keys(localStorage).filter((k) => k.startsWith('edentext-doc@')).map((k) => k.slice('edentext-doc@'.length));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  said.mockClear();
  sessionStorage.setItem('edentext-tab-doc', '');
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
  vi.stubGlobal('alert', said);
  vi.stubGlobal('confirm', () => false);
  vi.stubGlobal('indexedDB', { open: fakeIndexedDb().open });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('a stored document of a newer version', () => {
  it('opens with what is known and stays whole as a closed document', async () => {
    const raw = JSON.stringify(NEWER), header = JSON.stringify({ type: 'doc', content: [{ type: 'banner', content: [text('Head')] }] });
    const sections = JSON.stringify([{ header: JSON.parse(header), footer: null }]);
    localStorage.setItem('edentext-doc', raw);
    localStorage.setItem('edentext-header', header);
    localStorage.setItem('edentext-hf-sections', sections);
    const { loadDocument } = await start();
    const doc = await loadDocument();
    expect(lines(doc!)).toEqual(LINES);
    expect(JSON.stringify(doc)).toContain('bold');
    const { loadHfDoc, loadExtraHfSections } = await import('../../src/lib/storage/headerFooter');
    for (const zone of [loadHfDoc('header'), loadExtraHfSections()[0].header]) expect(lines(zone!)).toEqual(['Head']);
    const [id, ...more] = copies();
    expect(more).toEqual([]);
    expect(localStorage.getItem(`edentext-doc@${id}`)).toBe(raw);
    expect(localStorage.getItem(`edentext-header@${id}`)).toBe(header);
    expect(localStorage.getItem(`edentext-hf-sections@${id}`)).toBe(sections);
    expect(said).toHaveBeenCalledTimes(1);
    await start();
    expect(copies()).toEqual([id]);
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('stays whole as a version where no closed document is kept', async () => {
    localStorage.setItem('edentext-keep-documents', '0');
    localStorage.setItem('edentext-doc', JSON.stringify(NEWER));
    const { loadDocument } = await start();
    expect(lines((await loadDocument())!)).toEqual(LINES);
    const { listSnapshots, readSnapshot } = await import('../../src/lib/storage/snapshots');
    expect(await readSnapshot((await listSnapshots())[0])).toMatchObject(NEWER);
    expect(copies()).toEqual([]);
  });

  it('is asked about, not replaced by an empty one, where nothing is readable', async () => {
    const raw = JSON.stringify({ type: 'doc', content: [{ type: 'drawing', attrs: { d: 1 } }] });
    const ask = vi.fn(() => true);
    vi.stubGlobal('confirm', ask);
    localStorage.setItem('edentext-doc', raw);
    const { loadDocument } = await start();
    await loadDocument();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('edentext-doc')).toBe(raw);
    ask.mockReturnValue(false);
    expect(await (await start()).loadDocument()).toBeNull();
    expect(localStorage.getItem('edentext-doc-broken')).toBe(raw);
  });

  it('leaves a document this version knows as it is', async () => {
    const raw = JSON.stringify({ type: 'doc', content: [P(text('a', 'bold'))] });
    localStorage.setItem('edentext-doc', raw);
    await start();
    expect(localStorage.getItem('edentext-doc')).toBe(raw);
    expect(said).not.toHaveBeenCalled();
  });

  const [major, minor] = __APP_VERSION__.split('.').map(Number);
  const [LATER, EARLIER] = [`${major}.${minor + 1}.0 (abc1234)`, '0.1.0'];
  const attrs = (more: object) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', attrs: more, content: [text('a')] }] });
  const ZONE = 'edentext-footer';
  it.each([['the text', attrs({ sparkle: 3 }), null], ['a mark', JSON.stringify({ type: 'doc', content: [P({ ...text('a'), marks: [{ type: 'textStyle', attrs: { sparkle: 'x' } }] } as never)] }), null],
    ['a footer', attrs({ indent: 1 }), attrs({ sparkle: true })]])('stays whole once where %s has an attribute only the newer version knows', async (_where, raw, zone) => {
    localStorage.setItem('edentext-doc', raw);
    if (zone) localStorage.setItem(ZONE, zone);
    localStorage.setItem('edentext-doc-app', LATER);
    await start();
    const [id] = copies();
    expect([localStorage.getItem(`edentext-doc@${id}`), localStorage.getItem(`${ZONE}@${id}`), localStorage.getItem(`edentext-doc-app@${id}`)]).toEqual([raw, zone, LATER]);
    await start();
    expect(copies()).toEqual([id]);
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('says nothing about attributes an earlier version, this one or none in particular wrote, or that are unset', async () => {
    for (const app of [EARLIER, __APP_VERSION__, null, 'x', LATER]) {
      localStorage.setItem('edentext-doc', attrs({ sparkle: app === LATER ? null : 3 }));
      if (app) localStorage.setItem('edentext-doc-app', app); else localStorage.removeItem('edentext-doc-app');
      await start();
      expect(localStorage.getItem('edentext-doc-app')).toBe(__APP_VERSION__);
    }
    expect([copies(), said.mock.calls]).toEqual([[], []]);
  });

  it('is told about when a newer version of it comes back from the history', async () => {
    vi.resetModules();
    const { readableDocument } = await import('../../src/lib/import/newerContent');
    const doc = JSON.parse(attrs({ sparkle: 3 }));
    for (const [app, times] of [[__APP_VERSION__, 0], [LATER, 1]] as const) {
      expect(await readableDocument({ app, ...doc }, schema, true)).toMatchObject(doc);
      expect(said).toHaveBeenCalledTimes(times);
    }
  });
});
