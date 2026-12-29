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

export async function phoneApp(browser, port, check, pageErrors) {
  if (!phoneOf(browser)) return;
  for (const part of [reopens]) await part(browser, port, check, pageErrors).catch((e) => check(false, `phone app, ${part.name}: ${String(e.message ?? e).slice(0, 300)}`));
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
