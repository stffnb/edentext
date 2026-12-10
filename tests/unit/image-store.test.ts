import { describe, it, expect, vi } from 'vitest';
import { stashImages, putImages, restoreImages, withHeldImages, holdImage, fetchImagesWith, mapSrcs, imageKey, lackedKeys, storePictured, isStored, IDB_SRC } from '../../src/lib/storage/imageStore';
import { asEmbeddedObject } from '../../src/lib/utils/embeddedObject';
import { pictureBulletAttr } from '../../src/lib/utils/pictureBullet';
import { normalizePageDecor } from '../../src/lib/storage/pageDecor';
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

  // A chart's large parts (its workbook) and a picture bullet's or watermark's pictures go the
  // way of a picture's: into the store, by key in a session, back for whatever leaves.
  const chart = () => ({ format: 'docx', kind: 'chart', type: 'bar', parts: [
    { path: 'word/charts/chart1.xml', type: 'application/xml', data: 'PGM+PC9jPg==' },
    { path: 'word/embeddings/sheet.xlsx', type: 'application/vnd.ms-excel', data: 'UEsDB'.repeat(2000) },
  ] });
  const bullets = (src: string, original?: string) => ({ type: 'bulletList', attrs: { bulletImage: { src, width: 9, height: 9, ...(original ? { original } : {}) } }, content: [] });
  const decor = (src: string, original: string) => ({ background: null, border: null, watermark: null, picture: { src, original, widthPt: 100, heightPt: 50, scale: 100, washout: false } });

  it('stores a chart\'s large parts, a picture bullet and a watermark and restores them', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    const json: any = doc(para({ type: 'image', attrs: { src: 'data:image/png;base64,AAAA', object: chart() } }),
      bullets(big('H'), `data:image/x-wmf;base64,${'W'.repeat(6000)}`));
    const { json: slim, blobs } = stashImages(json);
    const s = slim as any;
    expect(s.content[0].content[0].attrs.object.parts[0].data).toBe('PGM+PC9jPg==');
    expect(s.content[0].content[0].attrs.object.parts[1].data.startsWith(IDB_SRC)).toBe(true);
    expect(Object.values(s.content[1].attrs.bulletImage).filter((v) => String(v).startsWith(IDB_SRC)).length).toBe(2);
    expect(blobs.size).toBe(3);
    expect(JSON.stringify(slim).length).toBeLessThan(1000);
    await putImages(blobs, false);
    const back: any = JSON.parse(JSON.stringify(slim));
    expect(await restoreImages(back)).toBe(0);
    expect(back).toEqual(json);
    // A document stored before reads as it was, inline parts and all.
    const old: any = JSON.parse(JSON.stringify(json));
    expect(await restoreImages(old)).toBe(0);
    expect(old).toEqual(json);
    // Any stored value: the page's watermark.
    const mark = decor(big('J'), `data:image/x-emf;base64,${'K'.repeat(6000)}`);
    const { json: slimMark, blobs: markBlobs } = stashImages(mark);
    expect(normalizePageDecor(slimMark).picture?.original?.startsWith(IDB_SRC)).toBe(true);
    await putImages(markBlobs, false);
    const markBack: any = JSON.parse(JSON.stringify(slimMark));
    expect(await restoreImages(markBack)).toBe(0);
    expect(normalizePageDecor(markBack)).toEqual(normalizePageDecor(mark));
  });

  it('names a chart\'s parts and a bullet by key in a session and gets them back', () => {
    const json: any = doc(para({ type: 'image', attrs: { src: big('L'), object: chart() } }), bullets(big('M')));
    const asked: string[] = [];
    fetchImagesWith((k) => asked.push(k));
    const keyed = mapSrcs(json, (v) => { const key = imageKey(v); if (key) holdImage(key, v); return key ? IDB_SRC + key : v; }) as any;
    const object = keyed.content[0].content[0].attrs.object;
    expect(object.parts[1].data.startsWith(IDB_SRC)).toBe(true);
    // A start file's export writes no object whose bytes are not there: the picture goes alone.
    expect(asEmbeddedObject(object)).toBeNull();
    expect(asEmbeddedObject(chart())).not.toBeNull();
    // A bullet whose picture is still on its way keeps its key.
    expect(pictureBulletAttr(keyed.content[1].attrs.bulletImage)?.src).toBe(keyed.content[1].attrs.bulletImage.src);
    expect(withHeldImages(keyed)).toEqual({ json, missing: 0 });
    fetchImagesWith(null);
    fetchImagesWith((k) => asked.push(k));
    expect(lackedKeys(keyed).length).toBe(3);
    expect(asked.length).toBe(3);
    fetchImagesWith(null);
  });

  // "N pictures missing" counts pictures: one whose picture and original are both gone is one.
  it('counts a picture missing once however many of its keys are', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    const gone: any = doc(para({ type: 'image', attrs: { src: `${IDB_SRC}a1`, original: `${IDB_SRC}b2`, object: { ...chart(), parts: [{ path: 'x', type: 'y', data: `${IDB_SRC}c3` }] } } }),
      bullets(`${IDB_SRC}d4`, `${IDB_SRC}e5`), para(img(`${IDB_SRC}f6`)));
    expect(await restoreImages(JSON.parse(JSON.stringify(gone)))).toBe(3);
    fetchImagesWith(() => {});
    expect(withHeldImages(gone).missing).toBe(3);
    fetchImagesWith(null);
  });

  // A store's value (a zone, the watermark) is written at once, then again naming its new
  // pictures by key once the image store has them.
  it('writes a stored value at once and again once its pictures are stored', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    const mark = decor(big('N'), `data:image/x-emf;base64,${'P'.repeat(6000)}`);
    const writes: any[] = [];
    storePictured('decor-test', mark, (json) => writes.push(json));
    expect(writes[0]).toEqual(mark);
    await vi.waitFor(() => expect(writes.length).toBe(2));
    expect(isStored(writes[1].picture.src.slice(IDB_SRC.length))).toBe(true);
    expect(writes[1].picture.original.startsWith(IDB_SRC)).toBe(true);
    // Volatile (a session's tab): whole.
    storePictured('decor-test', mark, (json) => writes.push(json), true);
    expect(writes[2]).toBe(mark);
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

