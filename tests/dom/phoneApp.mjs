// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The installed app on a phone: ended in the background it starts again on its last document.
// run.mjs calls it; alone: `DOM_PORT=n [BROWSER=webkit] node tests/dom/phoneApp.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, openApp, previewServer } from '../browser.mjs';
import { hide, lines, openPhone, phoneOf, ready, setDoc } from './phone.mjs';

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

export async function phoneApp(browser, port, check, pageErrors) {
  if (!phoneOf(browser)) return;
  for (const part of [reopens, goesBack]) await part(browser, port, check, pageErrors).catch((e) => check(false, `phone app, ${part.name}: ${String(e.message ?? e).slice(0, 300)}`));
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
