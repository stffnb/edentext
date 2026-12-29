// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The installed app on a phone: ended in the background it starts again on its last document, its
// Back button closes what is open, and what other apps share reaches it.
// run.mjs calls it; alone: `DOM_PORT=n [BROWSER=webkit] node tests/dom/phoneApp.mjs`.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { devices } from 'playwright-core';
import { checker, collectErrors, openApp, previewServer } from '../browser.mjs';
import { hide, killAndRestore, lines, openPhone, phoneOf, ready, setDoc } from './phone.mjs';

/** Makes the pages of `context` the installed app's windows. */
export const asInstalled = (context) => context.addInitScript(() => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (q) => (q.includes('display-mode: standalone') ? { ...real('all'), matches: true, addEventListener() {}, removeEventListener() {} } : real(q));
});

async function reopens(browser, port, check, pageErrors) {
  const { context, page: first, tab } = await openPhone(browser, port, pageErrors, 'phone app: ');
  let page = first;
  // The system ends the hidden app without a word; closed by hand it says goodbye.
  const end = async (killed = true) => {
    await hide(page);
    if (killed) await page.evaluate(() => { window.__killed = true; });
    await page.close();
  };
  const text = async (p) => (await lines(p)).join('/').replace('|', '');
  const write = async (t) => { await setDoc(page, `<p>${t}</p>`); await page.waitForTimeout(100); };
  try {
    await write('In a tab');
    await end();
    page = await tab();
    check(await text(page) === '', `a browser tab starts empty (${await text(page)})`);
    await page.close();

    await asInstalled(context);
    page = await tab();
    await write('Letter in the app');
    await page.evaluate(() => { const s = document.querySelector('.tiptap-host .tiptap').editor; s.commands.insertContent(' and more'); });
    await end();
    page = await tab();
    check(await text(page) === 'Letter in the app and more' && !page.dialogs.length, `phone app: ended in the background, it starts on its document (${await text(page)}; asked ${page.dialogs.length})`);
    check(!(await page.locator('aside.resume').count()), 'phone app: and offers no other');

    // Where the reader was, the caret elsewhere, with no keyboard, and the same after the layout.
    await setDoc(page, Array.from({ length: 200 }, (_, i) => `<p>Line ${i} of a long letter</p>`).join(''), 2200);
    const first = () => page.evaluate(() => {
      const sc = document.querySelector('.editor'), top = sc.getBoundingClientRect().top + 2;
      const p = [...document.querySelectorAll('.tiptap-host .tiptap p')].find((p) => p.getBoundingClientRect().top >= top);
      const { editor } = document.querySelector('.tiptap-host .tiptap');
      return { line: p?.textContent, y: Math.round(p?.getBoundingClientRect().top - top), caret: editor.state.selection.head, focus: editor.isFocused };
    });
    await page.waitForTimeout(1500);
    await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap p')][120].scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(400);
    for (const how of ['app', 'tab']) {
      const was = await first();
      if (how === 'app') { await end(); page = await tab(); } else { await hide(page); await killAndRestore(page); }
      const seen = [await first()];
      for (let i = 0; i < 12; i++) { await page.waitForTimeout(150); seen.push(await first()); }
      check(/Line 1[12]\d/.test(was.line) && seen.every((s) => s.line === was.line && Math.abs(s.y - was.y) <= 2 && s.caret === was.caret && !s.focus),
        `phone app: ${how === 'app' ? 'it' : 'a tab the system ended'} opens where one was reading (${JSON.stringify([was, seen[0], seen.at(-1)])})`);
    }
    await write('Letter in the app and more');

    const second = await tab();
    check(await text(second) === '', `phone app: a second window leaves the document to the first (${await text(second)})`);
    await second.evaluate(() => { window.__killed = true; });
    await second.close();
    // The window used last counts, also the one gone back to.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await end(false);
    page = await tab();
    check((await text(page)).startsWith('Letter'), `phone app: closed by hand it starts on it too (${await text(page)})`);

    // Kept only while open: an ended app has not closed its document, a closed one has.
    await page.evaluate(() => { localStorage['edentext-keep-documents'] = '0'; });
    await end();
    page = await tab();
    check((await text(page)).startsWith('Letter'), `phone app: unkept, an ended app's document is still open (${await text(page)})`);
    await end(false);
    page = await tab();
    check(await text(page) === '', `phone app: unkept, a closed one is gone (${await text(page)})`);
    await page.evaluate(() => { delete localStorage['edentext-keep-documents']; });

    // The locks known only after the app has picked its document.
    await write('Late answer');
    await end();
    await context.addInitScript(() => Object.defineProperty(window, '__edentextLocks', { get: () => undefined, set() {}, configurable: true }));
    page = await tab();
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.textContent === 'Late answer').catch(() => {});
    check(await text(page) === 'Late answer', `phone app: also where the answer about other windows is late (${await text(page)})`);
  } finally { await context.close(); }
}

async function goesBack(browser, port, check, pageErrors) {
  const { context, page } = await openPhone(browser, port, pageErrors, 'phone back: ');
  const url = page.url();
  const wait = (ms = 250) => page.waitForTimeout(ms);
  const back = async () => { await page.goBack().catch(() => {}); await wait(400); };
  const depth = () => page.evaluate(() => history.state?.edentextLayers ?? 0);
  const has = (sel) => page.locator(sel).filter({ visible: true }).count();
  const file = async () => { await page.locator('.ribbon-tab-file').tap(); await page.waitForSelector('.ribbon-menu [data-cmd="saveAs"]'); await wait(); };
  const command = async (tab, cmd) => {
    await page.locator('.ribbon-tab', { hasText: new RegExp(`^${tab}$`) }).first().tap();
    await page.locator(`.ribbon [data-cmd="${cmd}"]`).first().tap();
    await wait(500);
  };
  const home = async (what) => check(page.url() === url && await depth() === 0, `phone back: ${what} leaves no entry (${page.url()}, ${await depth()})`);
  const leaves = async (what) => {
    await back();
    check(page.url() === 'about:blank', `phone back: ${what}, Back leaves (${page.url()})`);
    await page.goto(url, { waitUntil: 'load' });
    await ready(page);
    await wait(500);
  };
  try {
    await setDoc(page, '<h1>One</h1><p>Text here</p>');
    await file();
    await back();
    check(!(await has('.ribbon-menu')) && page.url() === url, 'phone back: a menu');
    await home('a menu');

    await file();
    await page.locator('.ribbon-menu [data-cmd="saveAs"]').tap();
    await page.waitForSelector('dialog[open]');
    await wait(500);
    check(await depth() === 1, `phone back: a menu's dialog takes over its entry (${await depth()})`);
    await page.keyboard.press('Escape');
    await wait(900);
    check(!(await has('dialog[open]')), 'phone back: Escape closes the dialog');
    await home('a dialog closed by Escape');
    await leaves('with nothing open');

    await setDoc(page, '<h1>One</h1><p>Text here</p>');
    await command('View', 'navigator');
    await file();
    check(await depth() === 2, `phone back: a menu over a pane (${await depth()})`);
    await back();
    check(!(await has('.ribbon-menu')) && await has('.navigator-pane') === 1, 'phone back: first the menu');
    await back();
    check(!(await has('.navigator-pane')) && page.url() === url, 'phone back: then the pane');

    // The search bar: what is typed goes on, and Back closes the bar.
    await command('Home', 'find');
    await page.keyboard.type('Text');
    check(await page.evaluate(() => document.activeElement?.value) === 'Text', 'phone back: typing in the search bar goes on');
    await back();
    check(!(await has('.find-bar, .find-replace, [class*="find"] input')), 'phone back: the search bar');

    await page.locator('.hf-zone.hf-header').first().dblclick();
    await page.waitForSelector('.hf-active .tiptap');
    await page.keyboard.type('Head');
    await wait();
    await back();
    check(!(await has('.hf-active .tiptap')) && (await page.locator('.hf-zone.hf-header').first().innerText()).includes('Head'), 'phone back: the header is left, its text kept');
    await home('the header');

    // Modes that end by Escape end by Back too.
    const modes = {
      'focus mode': ['.focus-exit', () => document.querySelector('.ribbon [data-cmd="focusMode"]').click()],
      cropping: ['.image-cropping', () => { const { editor } = document.querySelector('.tiptap-host .tiptap'); editor.commands.setContent(`<p>x</p><img src="${document.createElement('canvas').toDataURL()}">`); let at = 0; editor.state.doc.descendants((n, p) => { if (n.type.name === 'image') at = p; }); editor.chain().setNodeSelection(at).toggleCropMode().run(); }],
      'drawing a table': ['.shape-draw-hint', () => document.querySelector('[data-cmd="drawTable"]').click()],
      'drawing a shape': ['.shape-draw-hint', () => document.querySelector('.shape-tile').click()],
    };
    for (const [what, [sel, start]] of Object.entries(modes)) {
      if (what === 'focus mode') await page.locator('.ribbon-tab', { hasText: /^View$/ }).first().tap();
      if (what.startsWith('drawing')) { await page.locator('.ribbon-tab', { hasText: /^Insert$/ }).first().tap(); await page.locator(what.endsWith('table') ? '.ribbon [data-cmd="table"] button' : '.ribbon .shape-btn').first().tap(); await wait(400); }
      await page.evaluate(start);
      await wait(400);
      const on = await has(sel);
      await back();
      check(on === 1 && !(await has(sel)) && page.url() === url, `phone back: ${what} (${on}, ${page.url()})`);
      await home(what);
    }

    // A dialog that holds against Escape holds against Back, which then asks again.
    await file();
    await page.locator('.ribbon-menu [data-cmd="saveAs"]').tap();
    await page.waitForSelector('dialog[open]');
    await page.evaluate(() => { window.__hold = (e) => e.preventDefault(); document.querySelector('dialog[open]').addEventListener('cancel', window.__hold); });
    await wait(300);
    await back();
    check(await has('dialog[open]') === 1 && await depth() === 1, `phone back: a dialog that refuses stays (${await depth()})`);
    await page.evaluate(() => document.querySelector('dialog[open]').removeEventListener('cancel', window.__hold));
    await back();
    check(!(await has('dialog[open]')), 'phone back: and goes once it may');

    // The address changed while something was open (a session left) stays changed.
    await file();
    await page.evaluate(() => history.replaceState(history.state, '', '?a=1'));
    await page.keyboard.press('Escape');
    await wait(500);
    check(page.url().endsWith('?a=1'), `phone back: the address stays as it is (${page.url()})`);
    await page.evaluate((u) => history.replaceState(history.state, '', u), url);

    await file();
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    await wait(800);
    await home('a reload with a menu open');
    await leaves('after a reload');

    await page.goto(`${url}?embed=1`, { waitUntil: 'load' });
    await wait(1500);
    const n = await page.evaluate(() => history.length);
    await page.evaluate(() => document.body.append(Object.assign(document.createElement('dialog'), { id: 'x' })) ?? document.getElementById('x').showModal());
    await wait(400);
    check(await page.evaluate(() => history.length) === n, 'phone back: an embedded editor leaves the history alone');
  } finally { await context.close(); }
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC', 'base64');

/** Posts what an app shares to the worker, from another site's page as the system does. */
async function share(page, site, port, { title = '', text = '', files = [] }) {
  await page.goto(site);
  await page.fill('[name=title]', title);
  await page.fill('[name=text]', text);
  await page.setInputFiles('[name=files]', files);
  await Promise.all([page.waitForURL((u) => u.origin === `http://localhost:${port}` && u.pathname === '/'), page.click('button')]);
  await ready(page);
  await page.waitForTimeout(700);
}

// On a server of its own at `port`, stopped halfway: that is the lost network.
async function shared(browser, port, check, pageErrors) {
  port += 1;
  // The other site: a page of its own origin, without the app's Content-Security-Policy.
  const other = createServer((req, res) => res.setHeader('Content-Type', 'text/html').end(`<form method="post" enctype="multipart/form-data"
    action="http://localhost:${port}/share-target"><input name="title"><textarea name="text"></textarea><input name="other" value="unasked">
    <input type="file" name="files" multiple><button>Go</button></form>`));
  await new Promise((done) => other.listen(0, 'localhost', done));
  const site = `http://localhost:${other.address().port}/`;
  let server = await previewServer(port, true);
  const context = await browser.newContext({ ...devices[phoneOf(browser)], locale: 'en-US' });
  await asInstalled(context);
  const tab = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.said = [];
    page.on('dialog', (d) => { if (d.type() !== 'beforeunload') page.said.push(d.message()); d.accept().catch(() => {}); });
    collectErrors(page, pageErrors, 'share: ');
    return page;
  };
  const text = async (p) => (await lines(p)).join('/').replace('|', '');
  const answer = async (p, id) => { await p.locator(`dialog[open] [data-choice="${id}"]`).tap(); await p.waitForTimeout(500); };
  const waiting = (p) => p.evaluate(async () => (await (await caches.open('edentext-share')).keys()).length);
  try {
    let page = await tab();
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await ready(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await setDoc(page, '<p>Mine</p>', 3);
    await page.waitForTimeout(1300);
    // A document to share: this one, saved.
    await page.evaluate(() => { window.showSaveFilePicker = undefined; document.querySelector('.ribbon-tab-file').click(); });
    await page.waitForSelector('.ribbon-menu [data-cmd="saveAs"]');
    await page.evaluate(() => document.querySelector('.ribbon-menu [data-cmd="saveAs"]').click());
    await page.click('dialog[open] [data-format="docx"]');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] [data-save]')]);
    const docx = { name: 'Shared letter.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await readFile(await file.path()) };
    await setDoc(page, '<p>Mine changed</p>', 5);
    await page.waitForTimeout(100);

    // The window that has the document open is taken over by the share, as on Android.
    await share(page, site, port, { title: 'News', text: 'https://example.org/a' });
    check(await page.locator('dialog[open] [data-choice="insert"]').count() === 1 && await text(page) === 'Mine changed', `share: text asks before it goes into a document (${await text(page)})`);
    await answer(page, 'insert');
    const both = await text(page);
    check(both === 'MineNews/https://example.org/a changed', `share: at the caret (${both})`);
    check(page.url() === `http://localhost:${port}/` && await waiting(page) === 0, `share: taken, nothing is kept (${page.url()}, ${await waiting(page)})`);
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    await page.waitForTimeout(700);
    check(await text(page) === both && !(await page.locator('dialog[open]').count()), `share: not taken again after a reload (${await text(page)})`);

    // A document: the question before unsaved work goes, and staying keeps it.
    await share(page, site, port, { files: [docx] });
    check(await page.locator('dialog[open] [data-choice="discard"]').count() === 1, 'share: a document asks before it replaces unsaved work');
    await answer(page, 'cancel');
    check(await text(page) === both, `share: cancelled, the work stays (${await text(page)})`);
    await share(page, site, port, { files: [docx, { ...docx, name: 'Second letter.docx' }] });
    await answer(page, 'discard');
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap').textContent === 'Mine').catch(() => {});
    check(await text(page) === 'Mine', `share: the document opens (${await text(page)})`);
    check(await page.getByText('Only “\u2068Shared letter.docx\u2069” was opened').or(page.getByText('Only “Shared letter.docx” was opened')).count() === 1, 'share: of several documents it says which one opened');

    // The app is started by it, without a network: a new document, the last one stays as it is.
    process.kill(-server.pid);
    server = null;
    await page.waitForTimeout(800);
    await hide(page);
    await page.evaluate(() => { window.__killed = true; });
    await page.close();
    page = await tab();
    await share(page, site, port, { files: [{ name: 'dot.png', mimeType: 'image/png', buffer: PNG }] });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap img')).catch(() => {});
    check(await page.locator('.tiptap-host .tiptap img[src^="data:"], .tiptap-host .tiptap img[src^="blob:"]').count() === 1 && await text(page) === '*', `share: a picture starts the app offline in a new document (${await text(page)})`);
    // A picture alone is unsaved work too.
    await share(page, site, port, { text: 'Second' });
    await answer(page, 'new');
    check(await page.locator('dialog[open] [data-choice="save"]').count() === 1, 'share: a new document asks for the picture before it');
    await answer(page, 'discard');
    check(await text(page) === 'Second', `share: then takes the text (${await text(page)})`);

    await share(page, site, port, { files: [{ name: 'broken.docx', mimeType: docx.mimeType, buffer: Buffer.from('PK\x03\x04 broken') }] });
    await page.waitForTimeout(800);
    check(page.said.length === 1 && await text(page) === 'Second', `share: a broken file is told and changes nothing (${JSON.stringify(page.said)}, ${await text(page)})`);
    page.said.length = 0;
    await share(page, site, port, { files: Array.from({ length: 21 }, (_, i) => ({ name: `${i}.png`, mimeType: 'image/png', buffer: PNG })) });
    check(page.said.length === 1 && page.said[0].includes('did not arrive') && await waiting(page) === 0, `share: too much is refused (${JSON.stringify(page.said)})`);
  } finally {
    await context.close();
    other.close();
    if (server) process.kill(-server.pid);
  }
}

export async function phoneApp(browser, port, check, pageErrors) {
  if (!phoneOf(browser)) return;
  for (const part of [reopens, goesBack, shared]) await part(browser, port, check, pageErrors).catch((e) => check(false, `phone app, ${part.name}: ${String(e.message ?? e).slice(0, 300)}`));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await phoneApp(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors (${pageErrors.join(' | ').slice(0, 400)})`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
