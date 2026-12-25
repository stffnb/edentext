// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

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

  // A full storage shows only as the write commits: the picture then stays in the document.
  it('confirms no picture whose write was not committed', async () => {
    vi.stubGlobal('indexedDB', { open: fakeIndexedDb({ full: true }).open });
    expect(await putImages(new Map([['refused', big('Q')]]), false)).toBe(false);
    expect(isStored('refused')).toBe(false);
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

  // A session's embedded fonts go by key as pictures do: a joiner waits for them, a save too.
  it('sends a session\'s fonts by key and hands each over as it arrives', async () => {
    const { fontRecords, awaitFonts, fontKeys, lackedFontKeys, stopAwaitingFonts } = await import('../../src/lib/collab/fonts');
    const face = (n: number) => ({ family: 'Kept', weight: 'normal' as const, style: n ? 'italic' as const : 'normal' as const, data: new Uint8Array(6000).fill(n + 1) });
    const records = fontRecords([face(0), face(1)]);
    const keyed = mapSrcs(records, (v) => (imageKey(v) ? IDB_SRC + imageKey(v) : v)) as typeof records;
    expect(JSON.stringify(keyed).length).toBeLessThan(400);
    const asked: string[] = [];
    fetchImagesWith((k) => asked.push(k));
    const got: number[][] = [];
    awaitFonts(keyed, (fonts) => got.push(fonts.map((f) => f.data[0])));
    expect(asked.length).toBe(2);
    expect(lackedFontKeys().length).toBe(2);
    holdImage(keyed[1].src.slice(IDB_SRC.length), records[1].src);
    expect(got).toEqual([[2]]);
    holdImage(keyed[0].src.slice(IDB_SRC.length), records[0].src);
    expect(got).toEqual([[2], [1, 2]]);
    expect(lackedFontKeys()).toEqual([]);
    // Still the session's fonts, which a missing one is counted apart from the pictures by.
    expect([...fontKeys()].sort()).toEqual(keyed.map((r) => r.src.slice(IDB_SRC.length)).sort());
    stopAwaitingFonts();
    expect(fontKeys().size).toBe(0);
    fetchImagesWith(null);
  });

  // The unsaved-changes sum compares a face by its content, computed once, not its bytes.
  it('sums a font by its content once', async () => {
    const { fontSum } = await import('../../src/lib/fonts/embeddedFonts');
    const face = (fill: number) => ({ family: 'F', weight: 'normal' as const, style: 'normal' as const, data: new Uint8Array(300_000).fill(fill) });
    const a = face(1);
    expect(fontSum(a)).toBe(fontSum(face(1)));
    expect(fontSum(a)).not.toBe(fontSum(face(2)));
    a.data[0] = 9;
    expect(fontSum(a)).toBe(fontSum(face(1)));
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
    // So does a session's view of the keys nobody could send, a font apart and in its own words.
    const { getSchema } = await import('@tiptap/core');
    const { extensions } = await import('../../src/lib/editor/extensions');
    const { lacking } = await import('../../src/lib/collab/pictures');
    const body = getSchema(extensions).nodeFromJSON(gone);
    const zone = { header: doc(para(img(`${IDB_SRC}g7`))) };
    expect(lacking(['a1', 'b2', 'c3', 'd4', 'e5'], new Set(), body, () => zone)).toEqual({ pictures: 2, fonts: 0 });
    expect(lacking(['a1', 'b2', 'g7', 'font1'], new Set(['font1']), body, () => zone)).toEqual({ pictures: 2, fonts: 1 });
    expect(lacking(['font1'], new Set(['font1']), body, () => zone)).toEqual({ pictures: 0, fonts: 1 });
    // A key named nowhere still counts, once.
    expect(lacking(['f6', 'zz'], new Set(), body, () => zone)).toEqual({ pictures: 2, fonts: 0 });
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

// A session's body names every large blob a node holds by key, at any depth of its attrs: a
// picture's own, a chart's parts, a picture bullet's; leaving puts them back.
describe('keyPictures', () => {
  it('keys a chart\'s parts and a bullet\'s pictures and puts them back', async () => {
    const { getSchema } = await import('@tiptap/core');
    const { EditorState } = await import('@tiptap/pm/state');
    const { extensions } = await import('../../src/lib/editor/extensions');
    const { keyPictures, unkeyPictures } = await import('../../src/lib/collab/pictures');
    const schema = getSchema(extensions);
    const object = { format: 'docx', kind: 'chart', type: 'bar', parts: [{ path: 'a.xml', type: 'x', data: 'PGM+' }, { path: 'b.xlsx', type: 'y', data: 'UEsDB'.repeat(2000) }] };
    const bulletImage = { src: big('R'), width: 9, height: 9, original: `data:image/x-wmf;base64,${'S'.repeat(6000)}` };
    const json = doc(para({ type: 'image', attrs: { src: 'data:image/png;base64,AA==', object } }),
      { type: 'bulletList', attrs: { bulletImage }, content: [{ type: 'listItem', content: [para({ type: 'text', text: 'x' })] }] });
    const state = EditorState.create({ schema, doc: schema.nodeFromJSON(json) });
    fetchImagesWith(() => {});
    const tr = keyPictures(state)!;
    const keyed = tr.doc.toJSON();
    expect(JSON.stringify(keyed)).not.toMatch(/UEsDB|RRRR|SSSS/);
    expect(keyed.content[0].content[0].attrs.object.parts[0].data).toBe('PGM+');
    expect(tr.getMeta('addToHistory')).toBe(false);
    const back = unkeyPictures(state.apply(tr))!;
    expect(back.doc.eq(state.doc)).toBe(true);
    fetchImagesWith(null);
  });
});

// A picture bullet drawn before its picture came gets it once it arrives.
describe('a session\'s picture bullet', () => {
  it('is drawn once its picture arrives', async () => {
    const { Editor } = await import('@tiptap/core');
    const { extensions } = await import('../../src/lib/editor/extensions');
    const { sessionPictures, PICTURE } = await import('../../src/lib/collab/pictures');
    const src = big('T'), key = imageKey(src)!;
    const pics = sessionPictures({ me: 1, send: () => {}, post: (done) => done(), peers: () => [2], unknown: () => false, heard: () => 0,
      incoming: () => false, changed: () => {}, arrived: () => {}, store: null });
    const editor = new Editor({ extensions, element: document.createElement('div') });
    editor.registerPlugin(pics.plugin);
    editor.commands.setContent({ type: 'doc', content: [{ type: 'bulletList', attrs: { bulletImage: { src: IDB_SRC + key, width: 9, height: 9 } },
      content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] }] });
    const ul = () => editor.view.dom.querySelector('ul')!;
    expect(ul().getAttribute('style') ?? '').not.toContain('--bullet-image');
    const enc = new TextEncoder(), k = enc.encode(key), body = enc.encode(src);
    const frame = new Uint8Array(13 + k.length + body.length), v = new DataView(frame.buffer);
    frame[0] = PICTURE; v.setUint32(1, 1); v.setUint32(5, k.length); frame.set(k, 9); v.setUint32(9 + k.length, 0); frame.set(body, 13 + k.length);
    expect(pics.receive(frame, 2)).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(ul().getAttribute('style')).toContain(`--bullet-image: url("${src}")`);
    // Given another picture, the list draws that one, not the decoration's.
    const other = 'data:image/png;base64,AAAA';
    editor.commands.command(({ tr }) => { tr.setNodeAttribute(0, 'bulletImage', { src: other, width: 9, height: 9 }); return true; });
    expect(ul().getAttribute('style')).not.toContain(src);
    expect(ul().getAttribute('style')).toContain(other);
    pics.close();
    editor.destroy();
  });
});

// A zone opened while start-up still reads its pictures back holds them as image-store keys:
// a copy or drag of it gets the stored pictures, and no key ever reaches the clipboard.
describe('a copy of stored pictures', () => {
  it('goes with the stored picture and never with a key', async () => {
    const idb = fakeIndexedDb();
    vi.stubGlobal('indexedDB', { open: idb.open });
    const { Editor } = await import('@tiptap/core');
    const { extensions } = await import('../../src/lib/editor/extensions');
    const { boxClipboardSerializer } = await import('../../src/lib/editor/extensions/textBox');
    const { selfContainedSerializer } = await import('../../src/lib/export/textExport');
    const { clipStoredPictures } = await import('../../src/lib/editor/paste');
    const src = big('Z'), lost = `${IDB_SRC}gone1`;
    const { json, blobs } = stashImages(doc(para({ type: 'text', text: 'Zone ' }, img(src), img(lost))));
    await putImages(blobs);
    const element = document.createElement('div');
    let editor: InstanceType<typeof Editor>;
    const serializer = { serializeFragment: (...a: any[]) => (selfContainedSerializer as any)(boxClipboardSerializer(editor.schema), () => element).serializeFragment(...a) };
    editor = new Editor({ extensions, element, content: json, editorProps: { clipboardSerializer: serializer as any } });
    editor.commands.selectAll();
    // The serializer alone (a drag, a browser without ClipboardItem): no key, the text kept.
    const plain = editor.view.serializeForClipboard(editor.state.selection.content()).dom.innerHTML;
    expect(plain).not.toContain(IDB_SRC);
    expect(plain).toContain('Zone');
    // A copy: the stored picture in place of its key, the one the store lost without one.
    const writes: any[] = [];
    vi.stubGlobal('ClipboardItem', class { constructor(public parts: Record<string, Blob | Promise<Blob>>) {} });
    vi.stubGlobal('navigator', { ...navigator, clipboard: { write: async (items: any[]) => { writes.push(items[0].parts); } } });
    const e = new Event('copy', { cancelable: true });
    expect(clipStoredPictures(editor.view, e, false)).toBe(true);
    expect(e.defaultPrevented).toBe(true);
    const html = await (await writes[0]['text/html']).text();
    expect(html).toContain(src);
    expect(html).not.toContain(IDB_SRC);
    // Nothing keyed, the event's own copy stands.
    editor.commands.setContent(doc(para({ type: 'text', text: 'plain' })));
    editor.commands.selectAll();
    expect(clipStoredPictures(editor.view, new Event('copy'), false)).toBe(false);
    // In a session a key is the session's, which waits for its picture there.
    editor.commands.setContent(json);
    editor.commands.selectAll();
    fetchImagesWith(() => {});
    expect(clipStoredPictures(editor.view, new Event('copy'), false)).toBe(false);
    fetchImagesWith(null);
    editor.destroy();
    vi.unstubAllGlobals();
  });
});
