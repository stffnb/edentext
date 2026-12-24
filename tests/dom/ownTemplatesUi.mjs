// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { readFileSync } from 'node:fs';
import { ROOT, answerUnsaved, collectErrors } from '../browser.mjs';

// The reader's own templates through their UI, in two tabs of a browser context of its own: a
// DOCX and an ODT document with header, page format, style and picture saved and used again, a
// protected one, a damaged one, a file added, renamed and deleted. run.mjs calls it; a probe can
// call it alone (`shot` saves the gallery).
export async function ownTemplatesUi(main, check, shot) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block', acceptDownloads: true });
  try { await inTabs(context, new URL('/', main.url()).href, check, shot); } finally { await context.close(); }
}

const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC';

async function inTabs(context, url, check, shot) {
  const errors = [], said = [];
  let accept = true;
  const openTab = async () => {
    const tab = await context.newPage();
    collectErrors(tab, errors);
    tab.on('dialog', (d) => { said.push(d.message()); (accept ? d.accept() : d.dismiss()).catch(() => {}); });
    tab.setDefaultTimeout(10_000);
    await answerUnsaved(tab);
    await tab.goto(url);
    await tab.waitForSelector('.tiptap');
    return tab;
  };
  const page = await openTab();
  const quiet = (ms = 300) => page.waitForTimeout(ms);
  const file = (name, buffer) => ({ name, mimeType: 'application/octet-stream', buffer });
  const gallery = page.locator('dialog.gallery');
  const card = (name) => gallery.locator(`[data-own-name="${name}"]`);
  const menu = async (cmd) => {
    await page.locator('.ribbon-tab-file').first().click();
    await page.locator(`.ribbon-menu [data-cmd="${cmd}"]`).click();
  };
  const openGallery = async () => { await menu('newFromTemplate'); await gallery.waitFor(); };
  const prompt = page.locator('dialog[open]:has(.actions .primary) input:not([type])').last();
  const saveAs = async (name) => { await menu('saveMyTemplate'); await prompt.fill(name); await prompt.press('Enter'); };
  const notice = (text) => page.locator('.save-notice', { hasText: text }).waitFor({ timeout: 20_000 });
  // What a template carries, from the tab's own store.
  const state = () => page.evaluate(() => {
    const get = (k) => JSON.parse(localStorage.getItem(`edentext-${k}`) ?? 'null');
    const brand = get('styles')?.paragraph?.Brand;
    const doc = JSON.stringify(document.querySelector('.tiptap').editor.getJSON());
    const text = (d) => JSON.stringify(d).match(/"text":"[^"]*"/g)?.join();
    return {
      header: text(get('header')), footer: text(get('footer')), format: localStorage.getItem('edentext-page-format'), margins: get('page-margins'),
      style: [brand?.text?.color?.toLowerCase(), brand?.text?.fontSizePt], styled: /"Brand"/.test(doc), picture: /"type":"image"/.test(doc),
      family: localStorage.getItem('edentext-doc-format') ?? 'odt', name: localStorage.getItem('edentext-doc-name'),
    };
  });
  const typed = (text) => page.evaluate((s) => document.querySelector('.tiptap').editor.commands.insertContentAt(1, s), text);
  const body = () => page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent);

  await openGallery();
  check(await gallery.locator('.quiet').count() === 1 && await gallery.locator('input[type="search"]').count() === 0, 'own templates: the empty section says how to add one, without a search');
  await page.keyboard.press('Escape');
  await gallery.waitFor({ state: 'hidden' });

  for (const format of ['docx', 'odt']) {
    await page.setInputFiles('input.file-input[accept*=".odt"]', file(`Source.${format}`, readFileSync(`${ROOT}/tests/corpus/09-headerfooter.${format}`)));
    await page.waitForFunction(() => /Parity Report/.test(document.querySelector('.paper')?.textContent ?? ''));
    await quiet(800);
    await page.evaluate((src) => {
      const ed = document.querySelector('.tiptap').editor;
      ed.commands.insertContentAt(0, [{ type: 'paragraph', attrs: { styleName: 'Brand' }, content: [{ type: 'text', text: 'Branded line' }] }, { type: 'paragraph', content: [{ type: 'image', attrs: { src, width: 90, height: 90 } }] }]);
    }, DOT);
    await quiet(1500);
    await page.evaluate(() => {
      const styles = JSON.parse(localStorage.getItem('edentext-styles'));
      styles.paragraph.Brand = { name: 'Brand', parent: 'Standard', next: null, builtin: false, para: {}, text: { color: '#c00000', fontSizePt: 20 } };
      localStorage.setItem('edentext-styles', JSON.stringify(styles));
      localStorage.setItem('edentext-page-format', 'A5');
    });
    await page.reload();
    await page.waitForSelector('.tiptap .image-node img');
    await quiet(1200);
    const before = await state();
    check(before.format === 'A5' && before.styled && before.picture && before.header, `own templates: the ${format} source is set up (${JSON.stringify(before)})`);
    const title = await page.title();
    await saveAs(`My ${format}`);
    await notice(`My ${format}`);
    check(await page.title() === title && (await state()).name === before.name, `own templates: saving a ${format} document leaves it as it was`);
    await typed('CHANGED ');
    await openGallery();
    check(await card(`My ${format}`).locator('img.thumb').evaluate((i) => i.decode().then(() => i.naturalWidth > 100 && i.naturalHeight > i.naturalWidth)).catch(() => false), `own templates: the ${format} one shows its first page`);
    if (shot) await gallery.screenshot({ path: shot.replace('.png', `-${format}.png`) });
    await card(`My ${format}`).locator('.tpl').click();
    await page.waitForFunction((n) => localStorage.getItem('edentext-doc-name') === n, `My ${format}`);
    await quiet(1500);
    const after = await state();
    check(JSON.stringify(after) === JSON.stringify({ ...before, name: `My ${format}` }), `own templates: a new document from the ${format} one has header, page, style and picture (${JSON.stringify(after)})`);
    check(!(await body()).includes('CHANGED'), `own templates: the ${format} one is as it was saved`);
  }

  // The stored file is a real template of the document's family.
  const kinds = await page.evaluate(() => new Promise((done, fail) => {
    const open = indexedDB.open('edentext-own-templates');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction('templates').objectStore('templates').getAll(IDBKeyRange.bound('m:', 'm:\uffff'));
      all.onsuccess = () => { open.result.close(); done(all.result.map((e) => e.fileName).sort()); };
    };
  }));
  check(JSON.stringify(kinds) === '["My docx.dotx","My odt.ott"]', `own templates: stored as template files (${kinds})`);

  // Another tab sees them; a name in use asks, and No leaves the prompt open.
  const second = await openTab();
  await second.locator('.ribbon-tab-file').first().click();
  await second.locator('.ribbon-menu [data-cmd="newFromTemplate"]').click();
  await second.locator('dialog.gallery [data-own-name="My odt"]').waitFor();
  await page.bringToFront();
  said.length = 0;
  accept = false;
  await saveAs('my ODT');
  await quiet();
  check(said.length === 1 && /My odt/.test(said[0]), `own templates: a name in use asks before replacing (${said})`);
  accept = true;
  await prompt.fill('Protected');

  // A protected document: encrypted in the store, without a picture, its password asked on use.
  await page.keyboard.press('Escape');
  await menu('protect');
  const secret = page.locator('dialog[open] input[type="password"]');
  await secret.first().fill('geheim');
  await secret.nth(1).fill('geheim');
  await secret.nth(1).press('Enter');
  await quiet();
  await saveAs('Protected');
  await notice('Protected');
  await second.locator('dialog.gallery [data-own-name="Protected"]').waitFor();
  check(await second.locator('dialog.gallery [data-own-name="Protected"] img').count() === 0, 'own templates: a protected one shows no picture, and appears in the other tab');
  await second.locator('dialog.gallery [data-own-name="Protected"] .tpl').click();
  const ask = second.locator('dialog[open] input[type="password"]');
  await ask.fill('geheim');
  await ask.press('Enter');
  await second.waitForFunction(() => /Branded line/.test(document.querySelector('.tiptap').textContent));
  check(true, 'own templates: a protected one opens with its password');
  await second.close();

  // A file added; one that is no document refused; a damaged one leaves the open document alone.
  await openGallery();
  const add = gallery.locator('input[type="file"]');
  said.length = 0;
  await add.setInputFiles(file('broken.odt', Buffer.from('not a document')));
  await quiet();
  check(said.length === 1 && await prompt.count() === 0, `own templates: a file that is no document is refused (${said})`);
  await add.setInputFiles(file('Added.docx', readFileSync(`${ROOT}/tests/corpus/01-flow.docx`)));
  await prompt.press('Enter');
  await card('Added').waitFor();
  await card('Added').locator('[data-own="rename"]').click();
  await prompt.fill('Renamed');
  await prompt.press('Enter');
  await card('Renamed').waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { delete window.showSaveFilePicker; }).then(() => card('Renamed').locator('[data-own="download"]').click())]);
  check(download.suggestedFilename() === 'Renamed.docx', `own templates: downloads as a file (${download.suggestedFilename()})`);
  await page.evaluate(() => new Promise((done) => {
    const open = indexedDB.open('edentext-own-templates');
    open.onsuccess = () => {
      const tx = open.result.transaction('templates', 'readwrite'), s = tx.objectStore('templates');
      s.getAll(IDBKeyRange.bound('m:', 'm:\uffff')).onsuccess = (e) => {
        const own = e.target.result.find((r) => r.name === 'Renamed');
        s.get(`b:${own.id}`).onsuccess = (b) => s.put(b.target.result.slice(0, 900), `b:${own.id}`);
      };
      tx.oncomplete = () => { open.result.close(); done(); };
    };
  }));
  const text = await body();
  said.length = 0;
  await card('Renamed').locator('.tpl').click();
  await quiet(1000);
  check(said.length === 1 && /template could not be loaded/.test(said[0]) && await body() === text, `own templates: a damaged one says so and leaves the document (${said})`);
  await openGallery();
  await card('Renamed').locator('[data-own="delete"]').click();
  await card('Renamed').waitFor({ state: 'detached' });
  check(await page.evaluate(() => document.activeElement?.dataset.own) === 'add', 'own templates: deleted after asking, the focus stays in the gallery');

  // Many of them: a search over names, the built-in ones included.
  await add.setInputFiles(file('Extra one.docx', readFileSync(`${ROOT}/tests/corpus/01-flow.docx`)));
  await prompt.press('Enter');
  await card('Extra one').waitFor();
  for (let i = 0; await gallery.locator('.tpl').count() < 13; i++) {
    await add.setInputFiles(file(`Extra ${i}.docx`, readFileSync(`${ROOT}/tests/corpus/01-flow.docx`)));
    await prompt.press('Enter');
    await card(`Extra ${i}`).waitFor();
  }
  await gallery.locator('input[type="search"]').fill('extra ONE');
  await quiet(100);
  check(await gallery.locator('.tpl').count() === 1, 'own templates: the search narrows the gallery');
  if (shot) { await gallery.locator('input[type="search"]').fill(''); await gallery.screenshot({ path: shot }); }

  // "Off" for kept documents: nothing new is offered, what is there stays in reach.
  await page.evaluate(() => localStorage.setItem('edentext-keep-documents', 'none'));
  await page.reload();
  await page.waitForSelector('.tiptap');
  await page.locator('.ribbon-tab-file').first().click();
  check(await page.locator('.ribbon-menu [data-cmd="saveMyTemplate"]').count() === 0, 'own templates: nothing is offered to save where nothing is kept');
  await page.locator('.ribbon-menu [data-cmd="newFromTemplate"]').click();
  await card('My odt').waitFor();
  check(await gallery.locator('[data-own="add"]').count() === 0 && await card('My odt').locator('[data-own="delete"]').count() === 1, 'own templates: those stored before can still be used and deleted');
  check(errors.length === 0, `own templates: no page errors (${errors.slice(0, 2)})`);
}
