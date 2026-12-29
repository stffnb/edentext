// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A phone ends a hidden tab without a word: what was written up to the switch, in the text, the
// header, a note, or an alternative text, is there again, and nothing asks about a failed start.
// run.mjs calls it; alone: `DOM_PORT=n [BROWSER=webkit] node tests/dom/phoneSafety.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, openApp, previewServer } from '../browser.mjs';
import { hide, killAndRestore, lines, openPhone, phoneKeyboard, phoneOf, ready, setDoc, show } from './phone.mjs';

const BODY = '.tiptap-host .tiptap';
const p = (...content) => ({ type: 'paragraph', content });
const picture = { type: 'image', attrs: { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=', width: 40, height: 40 } };

export async function phoneSafety(browser, port, check, pageErrors) {
  if (!phoneOf(browser)) return;
  const { context, page } = await openPhone(browser, port, pageErrors, 'phone safety: ');
  const kept = async (what, text, where) => {
    await hide(page);
    await killAndRestore(page);
    const got = (await lines(page, where)).join('/').replace('|', '');
    check(got.includes(text) && !page.dialogs.length, `phone, ${what} outlives a killed tab (${got}${page.dialogs.map((d) => `; asked: ${d.slice(0, 60)}`)})`);
    page.dialogs.length = 0;
  };
  try {
    let k = await phoneKeyboard(page);
    await setDoc(page, { type: 'doc', content: [p()] }, 1);
    await k.type('Hallo ');
    await k.word('welt', true);
    await kept('a word still being composed', 'Hallo welt');

    k = await phoneKeyboard(page);
    await setDoc(page, { type: 'doc', content: [p({ type: 'text', text: 'Text' })] });
    await page.evaluate((b) => document.querySelector(b).editor.commands.insertNote('footnote'), BODY);
    await page.waitForTimeout(200);
    await k.type('Note da');
    await kept('a footnote', 'Note da');

    k = await phoneKeyboard(page);
    await page.locator('.hf-zone.hf-header').first().dblclick();
    await page.waitForSelector('.hf-active .tiptap');
    await k.type('Kopf da');
    await hide(page);
    await killAndRestore(page);
    const head = await page.locator('.hf-zone.hf-header').first().innerText();
    check(head.includes('Kopf da'), `phone, the header outlives a killed tab (${head.trim()})`);

    await setDoc(page, { type: 'doc', content: [p(picture)] });
    await page.evaluate((b) => document.querySelector(b).editor.chain().focus().setNodeSelection(1).run(), BODY);
    await page.locator('.ribbon-tab.contextual').first().tap();
    await page.locator('.ribbon [data-cmd="altText"]').tap();
    await page.locator('.alt-text-pane textarea').fill('A red square');
    await hide(page);
    await killAndRestore(page);
    const alt = await page.evaluate((b) => { let a; document.querySelector(b).editor.state.doc.descendants((n) => { a ??= n.attrs.alt || undefined; }); return a; }, BODY);
    check(alt === 'A red square', `phone, an alternative text just written outlives a killed tab (${alt})`);

    // Put away and brought back, the page goes on as it was.
    await setDoc(page, { type: 'doc', content: [p()] }, 1);
    k = await phoneKeyboard(page);
    await k.word('eins');
    await hide(page);
    await show(page);
    await k.space();
    await k.word('zwei');
    check((await lines(page)).join() === 'Eins zwei|', `phone, writing goes on after an app switch (${await lines(page)})`);

    // Opened and put away before it could draw a frame: no failed start to ask about.
    await hide(page);
    await page.evaluate(() => { sessionStorage.setItem('no-frames', '1'); window.__killed = true; });
    await page.addInitScript(() => { if (sessionStorage.getItem('no-frames')) window.requestAnimationFrame = () => 0; });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction((b) => document.querySelector(b)?.editor, BODY, { polling: 50 });
    await page.waitForTimeout(200);
    await hide(page);
    await page.waitForTimeout(50);
    await page.evaluate(() => { sessionStorage.removeItem('no-frames'); window.__killed = true; });
    page.dialogs.length = 0;
    await page.reload({ waitUntil: 'load' });
    await ready(page);
    const got = (await lines(page)).join();
    check(!page.dialogs.length && got.includes('Eins zwei'), `phone, an app put away while it opened starts without a question (${got}; ${page.dialogs})`);
  } finally { await context.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await phoneSafety(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
