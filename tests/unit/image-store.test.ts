import { describe, it, expect, vi } from 'vitest';
import { stashImages, putImages, restoreImages, withHeldImages, holdImage, fetchImagesWith, mapSrcs, IDB_SRC } from '../../src/lib/storage/imageStore';
import { fakeIndexedDb } from '../fakeIdb';

const big = (fill: string) => `data:image/png;base64,${fill.repeat(5000)}`;

const doc = (...content: any[]) => ({ type: 'doc', content });
const img = (src: string) => ({ type: 'image', attrs: { src, width: 100 } });
const para = (...content: any[]) => ({ type: 'paragraph', content });

describe('stashImages', () => {
  it('replaces a large picture and keeps its other attrs', () => {
    const src = big('A');
    const json: any = doc(para(img(src)));
    const { json: slim, blobs } = stashImages(json);
    const out = (slim as any).content[0].content[0];
    expect(out.attrs.src.startsWith(IDB_SRC)).toBe(true);
    expect(out.attrs.width).toBe(100);
    expect([...blobs.values()]).toEqual([src]);
    // The caller's JSON is what the editor is still holding.
    expect(json.content[0].content[0].attrs.src).toBe(src);
  });

  it('leaves an icon and a non-data src inline', () => {
    const { json: slim, blobs } = stashImages(doc(para(img('data:image/png;base64,AAAA'), img('https://x/y.png'))));
    expect(blobs.size).toBe(0);
    expect((slim as any).content[0].content[0].attrs.src).toBe('data:image/png;base64,AAAA');
    expect((slim as any).content[0].content[1].attrs.src).toBe('https://x/y.png');
  });

  it('reaches a picture at any depth and dedupes by content', () => {
    const src = big('B');
    const cell = (...c: any[]) => ({ type: 'tableCell', content: c });
    const { json: slim, blobs } = stashImages(doc(
      { type: 'table', content: [{ type: 'tableRow', content: [cell(para(img(src)))] }] },
      { type: 'textBox', content: [para(img(src))] },
    ));
    expect(blobs.size).toBe(1);
    const keys = JSON.stringify(slim).match(new RegExp(`${IDB_SRC}[a-z0-9]+`, 'g'));
    expect(keys?.length).toBe(2);
    expect(new Set(keys).size).toBe(1);
  });

  // The file's own metafile behind a converted picture goes the same way as the picture, and
  // comes back from the store, a document stored before either still reading as it was.
  it('stores a kept original like the picture and restores both', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    const src = big('E'), original = `data:image/x-emf;base64,${'F'.repeat(6000)}`;
    const json: any = doc(para({ type: 'image', attrs: { src, original, width: 100 } }), para(img(big('G'))));
    const { json: slim, blobs } = stashImages(json);
    const attrs = (slim as any).content[0].content[0].attrs;
    expect([attrs.src, attrs.original].every((v: string) => v.startsWith(IDB_SRC))).toBe(true);
    expect(new Set(blobs.values())).toEqual(new Set([src, original, big('G')]));
    expect(json.content[0].content[0].attrs.original).toBe(original);
    await putImages(blobs, false);
    const back: any = JSON.parse(JSON.stringify(slim));
    expect(await restoreImages(back)).toBe(0);
    expect(back).toEqual(json);
    // A session names both by key too; whatever leaves the editor gets them back.
    fetchImagesWith(() => {});
    const keyed = mapSrcs(json, (v) => { const key = v.length > 4096 ? v.slice(-12) : null; if (key) holdImage(key, v); return key ? IDB_SRC + key : v; }) as any;
    expect(keyed.content[0].content[0].attrs.original).toBe(IDB_SRC + original.slice(-12));
    expect(withHeldImages(keyed)).toEqual({ json, missing: 0 });
    fetchImagesWith(null);
  });

  it('gives two different pictures two keys', () => {
    const { blobs } = stashImages(doc(para(img(big('C')), img(big('D')))));
    expect(blobs.size).toBe(2);
  });
});

describe('putImages', () => {
  it('sweeps what no document names any more, and nothing else', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    localStorage.clear();
    // A second document, stored by another tab and not open here.
    localStorage.setItem('edentext-doc@d2', JSON.stringify({ attrs: { src: `${IDB_SRC}theirs` } }));
    idb.data.set('theirs', big('B'));
    idb.data.set('orphan', big('C'));
    await putImages(new Map([['mine', big('A')]]));
    expect([...idb.data.keys()].sort()).toEqual(['mine', 'theirs']);
  });
});
