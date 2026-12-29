// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Several tabs, several documents: the one thing jsdom cannot show, since it has no
// second tab. Two pages in one browser context share localStorage and have their own
// sessionStorage each — exactly what two tabs of the same browser are.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { ROOT, checker, collectErrors, previewServer, openApp, answerUnsaved } from '../browser.mjs';

const PORT = +(process.env.TABS_PORT ?? 4183);
const URL = `http://localhost:${PORT}/`;
const { check, failures } = checker();
const server = await previewServer(PORT);
const { browser, page, pageErrors } = await openApp(PORT);
// openApp's page has a context of its own; the tabs need to share one.
await page.close();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' });

const settle = (p) => p.waitForTimeout(1500);
const text = (p) => p.textContent('.tiptap');

async function openTab() {
  const p = await ctx.newPage();
  p.on('dialog', (d) => d.accept().catch(() => {}));
  await answerUnsaved(p);
  collectErrors(p, pageErrors);
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForSelector('.tiptap', { timeout: 15_000 });
  return p;
}

async function type(p, s) {
  await p.click('.tiptap p');
  await p.keyboard.type(s);
  await settle(p);
}

try {
  const a = await openTab();
  await a.evaluate(() => localStorage.clear());
  await a.reload({ waitUntil: 'load' });
  await a.waitForSelector('.tiptap');
  await type(a, 'Alpha');

  const b = await openTab();
  check(!(await text(b)).includes('Alpha'), 'a second tab starts on its own empty document');
  await type(b, 'Beta');
  check((await text(a)).includes('Alpha') && !(await text(a)).includes('Beta'), 'the first tab keeps its own text');

  const keys = await a.evaluate(() => Object.fromEntries(Object.keys(localStorage)
    .filter((k) => k.startsWith('edentext-doc'))
    .map((k) => [k, localStorage.getItem(k) ?? ''])));
  const scoped = Object.keys(keys).find((k) => k.startsWith('edentext-doc@'));
  check(keys['edentext-doc']?.includes('Alpha'), 'the first document keeps the unsuffixed key');
  check(!!scoped && keys[scoped].includes('Beta'), `the second document has its own key (${scoped})`);

  for (const p of [a, b]) {
    await p.reload({ waitUntil: 'load' });
    await p.waitForSelector('.tiptap');
    await settle(p);
  }
  check((await text(a)).includes('Alpha') && (await text(b)).includes('Beta'), 'both tabs keep their document across a reload');

  // The unsaved mark is each document's own and outlives a reload: there for typed text and an
  // edited file, gone for a new document, an opened file and a saved one.
  const marked = async (p) => { await p.waitForTimeout(800); return !!(await p.$('.doc-dirty')); };
  const reloaded = async (p) => { await p.reload({ waitUntil: 'load' }); await p.waitForSelector('.tiptap'); return marked(p); };
  const u = await openTab();
  const marks = { typed: await marked(a), other: await marked(b), fresh: await reloaded(u) };
  await u.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/04-table.odt'));
  await u.waitForSelector('.tiptap table', { timeout: 30_000 });
  await settle(u);
  marks.opened = await reloaded(u);
  await u.locator('.tiptap table td').first().click();
  await u.keyboard.type('More');
  marks.edited = await reloaded(u);
  marks.again = await reloaded(u);
  await u.evaluate(() => { window.showSaveFilePicker = undefined; });
  await u.click('.ribbon-tab-file');
  await u.locator('.ribbon-menu [data-cmd="saveAs"]').click();
  await Promise.all([u.waitForEvent('download', { timeout: 30_000 }),
    u.locator('dialog.save-format[open] [data-format="odt"]').click().then(() => u.locator('dialog[open] [data-save]').click())]);
  await settle(u);
  marks.saved = await reloaded(u);
  check(JSON.stringify(marks) === '{"typed":true,"other":true,"fresh":false,"opened":false,"edited":true,"again":true,"saved":false}',
    `the unsaved mark outlives a reload, per document (${JSON.stringify(marks)})`);
  await u.close();

  // An open tab holds its document's lock, and its end releases it however it came: the
  // marker is set back to held, as a tab that ended with no pagehide leaves it.
  const bId = await b.evaluate(() => sessionStorage.getItem('edentext-tab-doc'));
  const locks = await a.evaluate(async () => (await navigator.locks.query()).held.map((l) => l.name));
  check(locks.includes(`edentext-doc@${bId}`), `an open tab holds its document's lock (${locks.join(', ')})`);
  // A fresh tab starts empty; the document a closed tab held is offered, not opened.
  await b.close();
  await a.evaluate((id) => localStorage.setItem(`edentext-live@${id}`, String(Date.now())), bId);
  const c = await openTab();
  await settle(c, true);
  check(!(await text(c)).trim(), 'a new tab starts on an empty document');
  await c.getByRole('button', { name: 'Beta' }).click();
  await c.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Beta'));
  check(true, 'the resume card reopens the document the closed tab held');

  // A header's picture and a picture watermark load as image-store keys and come back
  // after start-up (slowed here, their store alone: the editor itself waits for the versions'
  // store); a save started at once still writes their bytes.
  await ctx.addInitScript(() => {
    const slow = +(localStorage.getItem('test-slow-idb') ?? 0);
    if (!slow) return;
    const ms = slow > 1 ? slow : 1500;
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const req = get.call(this, key);
      if (this.name !== 'images') return req;
      return new Proxy(req, {
        set(t, p, v) { t[p] = p === 'onsuccess' ? (e) => setTimeout(() => v.call(t, e), ms) : v; return true; },
        get(t, p) { const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; },
      });
    };
  });
  const picKeys = await c.evaluate(async () => {
    const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; };
    const keyOf = (s) => { const x = s.length <= 8192 ? s : s.slice(0, 4096) + s.slice(-4096); return fnv(x).toString(36) + s.length.toString(36); };
    // Noise does not compress, so each PNG is well past the 4 kB that goes to the store in every engine.
    const png = (seed) => {
      const cv = Object.assign(document.createElement('canvas'), { width: 96, height: 96 });
      const g = cv.getContext('2d'), img = g.createImageData(96, 96);
      for (let i = 0; i < img.data.length; i++) img.data[i] = (i * seed * 2654435761) >>> 24;
      g.putImageData(img, 0, 0);
      return cv.toDataURL('image/png');
    };
    const pics = [png(7), png(13)], out = pics.map(keyOf);
    const db = await new Promise((r) => { const q = indexedDB.open('edentext-images', 1); q.onupgradeneeded = () => q.result.createObjectStore('images'); q.onsuccess = () => r(q.result); });
    await Promise.all(pics.map((p, i) => new Promise((r) => { const q = db.transaction('images', 'readwrite').objectStore('images').put(p, out[i]); q.onsuccess = r; })));
    db.close();
    const id = sessionStorage.getItem('edentext-tab-doc'), at = (k) => (id ? `${k}@${id}` : k);
    localStorage.setItem(at('edentext-header'), JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src: `idb:${out[0]}`, width: 48, height: 48 } }] }] }));
    localStorage.setItem(at('edentext-page-decor'), JSON.stringify({ background: null, border: null, watermark: null, picture: { src: `idb:${out[1]}`, widthPt: 36, heightPt: 36, scale: 100, washout: false } }));
    localStorage.setItem('test-slow-idb', '1');
    return out;
  });
  await c.reload({ waitUntil: 'load' });
  await c.waitForSelector('.tiptap');
  const early = await c.evaluate(() => ({
    mark: !!document.querySelector('.picture-mark'),
    broken: [...document.querySelectorAll('img')].some((i) => i.getAttribute('src')?.startsWith('idb:')),
  }));
  check(!early.broken, 'no picture shows as its image-store key while start-up restores it');
  await c.evaluate(() => { window.showSaveFilePicker = undefined; });
  await c.click('.ribbon-tab-file');
  await c.locator('.ribbon-menu [data-cmd="saveAs"]').click();
  const [file] = await Promise.all([
    c.waitForEvent('download', { timeout: 30_000 }),
    c.locator('dialog.save-format[open] [data-format="odt"]').click().then(() => c.locator('dialog[open] [data-save]').click()),
  ]);
  const files = unzipSync(new Uint8Array(await readFile(await file.path())));
  const xml = ['content.xml', 'styles.xml'].map((n) => strFromU8(files[n])).join('');
  const pictures = Object.keys(files).filter((n) => n.startsWith('Pictures/'));
  check(!early.mark && pictures.length >= 2 && !xml.includes('idb:') && !picKeys.some((k) => xml.includes(k)),
    `a save started before start-up restored the pictures writes them (${pictures.length} pictures${early.mark ? ', but the restore had already finished' : ''})`);
  check(await c.evaluate(() => document.querySelector('.picture-mark')?.getAttribute('src')?.startsWith('data:image/png')),
    'the picture watermark shows once it is back');
  // The header opened and copied from before its picture came back: the clipboard gets the
  // picture, never its key.
  await c.evaluate(() => localStorage.setItem('test-slow-idb', '6000'));
  await c.reload({ waitUntil: 'load' });
  await c.waitForSelector('.tiptap');
  await c.evaluate(() => {
    window.__copied = [];
    navigator.clipboard.write = async (items) => { for (const it of items) if (it.types.includes('text/html')) window.__copied.push(await (await it.getType('text/html')).text()); };
  });
  await c.locator('.hf-layer .hf-zone.hf-header:not(.hf-active)').first().dblclick();
  await c.waitForSelector('.hf-active .tiptap');
  const keyedZone = await c.evaluate(() => JSON.stringify(document.querySelector('.hf-active .tiptap').editor.getJSON()).includes('idb:'));
  await c.keyboard.press('ControlOrMeta+a');
  await c.keyboard.press('ControlOrMeta+c');
  const copied = await c.waitForFunction(() => window.__copied[0], null, { timeout: 15_000 }).then((h) => h.jsonValue(), () => '');
  check(keyedZone && copied.includes('data:image/png') && !copied.includes('idb:'),
    `a header copied while start-up restores its picture puts the picture on the clipboard, not its key (${keyedZone ? 'keyed' : 'already back'}, ${copied.length} chars)`);
  // Still open when the picture comes back: the zone's editor gets it, not only once it closes.
  const backOpen = await c.waitForFunction(() => {
    const ed = document.querySelector('.hf-active .tiptap')?.editor;
    return ed && !JSON.stringify(ed.getJSON()).includes('idb:') && document.querySelector('.hf-active .tiptap .image-node img')?.getAttribute('src')?.startsWith('data:image/png');
  }, null, { timeout: 20_000 }).then(() => true, () => false);
  check(backOpen, 'a header still open when start-up brings its picture back shows it and holds no key');
  await c.keyboard.press('Escape');
  await c.evaluate(() => localStorage.removeItem('test-slow-idb'));
} catch (err) {
  check(false, `tabs run threw: ${err.message ?? err}`);
} finally {
  check(pageErrors.length === 0, pageErrors.length ? `no uncaught page errors — got: ${pageErrors.join(' | ')}` : 'no uncaught page errors');
  await browser.close();
  if (server) process.kill(-server.pid);
}
process.exit(failures.length ? 1 : 0);
