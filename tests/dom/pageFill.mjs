// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A page filled to its last line: the page count a document opens with is the one it has
// after Enter and Backspace at its end, at 100% and 75% (the pass's zoom read once rounded,
// and a line at the page end fitted or not by the page count); from an empty document, Enter
// until a second page and Backspace takes it away again.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/pageFill.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';

const ed = 'document.querySelector(".tiptap-host .tiptap").editor';
const lines = (n) => Array.from({ length: n }, (_, i) => `<p>line${i}</p>`).join('');

export async function pageFill(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'page fill: ');
  // The status bar's count, and the page each of the last two blocks starts on.
  const layout = () => page.evaluate(() => {
    const pages = +(/of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '')?.[1] ?? 0);
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect().top);
    const pageOf = (el) => sheets.filter((t) => el.getBoundingClientRect().top + 1 >= t).length;
    const blocks = [...document.querySelectorAll('.tiptap-host .tiptap > :not([data-page-break-spacer])')];
    return { pages, last: blocks.slice(-2).map(pageOf).join('/') };
  });
  const press = async (key) => { await page.keyboard.press(key); await settle(page, true, 30_000, 800); };
  const open = async (html, zoom) => {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate((z) => (z ? localStorage.setItem('edentext-zoom', String(z)) : localStorage.removeItem('edentext-zoom')), zoom);
    await page.reload({ waitUntil: 'load' });
    // The host is not in the page yet on a slow runner: wait for it, not throw on it.
    await page.waitForFunction(() => !!document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.evaluate(`${ed}.commands.setContent(${JSON.stringify(html)})`);
    await settle(page, true, 60_000, 1000);
    await page.evaluate(`${ed}.commands.focus('end')`);
  };
  try {
    // A heading and lines around a full page: one of them ends a hair past the text area.
    for (const [n, zoom] of [[48, 0], [49, 0], [50, 0], [51, 0], [50, 75]]) {
      await open(`<h1>Title</h1>${lines(n)}`, zoom);
      const opened = await layout();
      await press('Enter');
      await press('Backspace');
      const back = await layout();
      check(back.pages === opened.pages && back.last === opened.last,
        `a heading and ${n} lines${zoom ? ` at ${zoom}%` : ''} keep their pages through Enter and Backspace at the end (${JSON.stringify(opened)} → ${JSON.stringify(back)})`);
    }

    await open('<p></p>', 0);
    let n = 0;
    while ((await layout()).pages < 2 && n < 120) { await page.keyboard.press('Enter'); n++; await page.waitForTimeout(40); }
    await settle(page, true, 30_000, 800);
    const full = await layout();
    check(full.pages === 2 && full.last === '1/2', `Enter on a full page opens a second one with the new paragraph alone on it (${n} times, ${JSON.stringify(full)})`);
    await press('Backspace');
    const after = await layout();
    check(after.pages === 1 && after.last === '1/1', `Backspace on that second page removes it (${JSON.stringify(after)})`);
  } finally {
    await page.evaluate(() => localStorage.removeItem('edentext-zoom')).catch(() => {});
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await pageFill(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}
