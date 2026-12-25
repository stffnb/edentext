// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Scrollbars that take room, as on Windows (headless and macOS ones float over the page): as
// typing or a zoom brings the vertical one, a page that fits stays without a sideways one, a
// wider page still scrolls sideways, a draft sheet under a sideways one fits above it, and a
// row of pages is fitted beside the vertical one. Playwright's Firefox gives its scrollbars no
// room by any setting, so there the pages are only checked for overflow.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/classicScrollbar.mjs`, on a build.
import { pathToFileURL } from 'node:url';
import * as playwright from 'playwright-core';
import { checker, collectErrors, pinLengthUnit, previewServer } from '../browser.mjs';

const BAR = 17;
const text = (n) => Array.from({ length: n }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `Paragraph ${i + 1} of a short report.` }] }));

// In a browser of its own: Playwright starts Chromium with every scrollbar hidden.
export async function classicScrollbar(port, check, pageErrors) {
  const name = process.env.BROWSER ?? 'chromium';
  const browser = pinLengthUnit(await playwright[name].launch(name === 'chromium' ? { args: ['--no-sandbox'], ignoreDefaultArgs: ['--hide-scrollbars'] } : {}));
  try { await run(browser, name !== 'firefox', port, check, pageErrors); } finally { await browser.close(); }
}

async function run(browser, classic, port, check, pageErrors) {
  // A page of its own with `n` paragraphs at `zoom` percent.
  const open = async (n, zoom, viewport) => {
    const context = await browser.newContext({ viewport, locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    collectErrors(page, pageErrors, 'classic scrollbar: ');
    await page.addInitScript(([doc, zoom]) => {
      localStorage.setItem('edentext-doc', doc);
      localStorage.setItem('edentext-zoom', zoom);
    }, [JSON.stringify({ type: 'doc', content: text(n) }), String(zoom)]);
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForSelector('.page-label', { timeout: 15_000 });
    await page.addStyleTag({ content: `::-webkit-scrollbar { width: ${BAR}px; height: ${BAR}px; }` });
    await page.waitForTimeout(500);
    return page;
  };
  // `x`, `y`: how far it scrolls each way; `v`, `h`: the room the bars take.
  const state = (page) => page.evaluate(() => {
    const e = document.querySelector('.editor');
    return { x: e.scrollWidth - e.clientWidth, y: e.scrollHeight - e.clientHeight, v: e.offsetWidth - e.clientWidth, h: e.offsetHeight - e.clientHeight };
  });
  const v = classic ? BAR : 0;
  const wheelZoom = async (page, delta, steps) => {
    const box = await page.locator('.editor').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 200);
    await page.keyboard.down('Control');
    for (let i = 0; i < steps; i++) await page.mouse.wheel(0, delta);
    await page.keyboard.up('Control');
    await page.waitForTimeout(700);
  };

  let page = await open(3, 60, { width: 1400, height: 950 });
  const before = await state(page);
  await page.evaluate(() => document.querySelector('.tiptap').editor.commands.focus('end'));
  for (let i = 0; i < 50; i++) await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.page-label').length > 1, null, { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(500);
  const typed = await state(page);
  check(before.y === 0 && typed.y > 0 && typed.v === v && typed.x === 0 && typed.h === 0,
    `typing onto page two brings no sideways scrollbar with the vertical one (${JSON.stringify(before)} → ${JSON.stringify(typed)})`);
  await wheelZoom(page, 20, 8);
  const out = await state(page);
  await wheelZoom(page, -20, 8);
  const back = await state(page);
  check(out.y === 0 && out.x === 0 && back.y > 0 && back.v === v && back.x === 0 && back.h === 0,
    `nor does zooming in until it shows (${JSON.stringify(out)} → ${JSON.stringify(back)})`);
  await wheelZoom(page, -30, 12);
  const wide = await state(page);
  check(wide.x > 100 && (!classic || wide.h === BAR), `a page wider than the window scrolls sideways (${JSON.stringify(wide)})`);
  await page.context().close();

  page = await open(3, 90, { width: 1400, height: 950 });
  await page.click('#ribbon-tab-view');
  await page.click('[data-cmd="view-draft"]');
  await page.waitForSelector('.paper[data-view="draft"]');
  await wheelZoom(page, -30, 14);
  const draft = await state(page);
  check(draft.x > 100 && draft.y === 0, `a short draft sheet wider than the window scrolls sideways alone (${JSON.stringify(draft)})`);
  await page.context().close();

  page = await open(320, 60, { width: 1500, height: 900 });
  await page.click('#ribbon-tab-view');
  await page.click('[data-cmd="pagesAcross"]');
  await page.locator('button', { hasText: '3 pages' }).click();
  await page.waitForSelector('.grid-canvas');
  await page.waitForTimeout(1000);
  const grid = await state(page);
  check(grid.y > 0 && grid.v === v && grid.x === 0, `three pages across are fitted beside the vertical scrollbar (${JSON.stringify(grid)})`);
  await page.context().close();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const pageErrors = [];
  try {
    await classicScrollbar(port, check, pageErrors);
    check(pageErrors.length === 0, `no page errors (${pageErrors.join('; ')})`);
  } finally {
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
