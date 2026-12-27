// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A shown header lays its tabs out as the opened one does (layOutZoneTabs beside the tab stop
// plugin). run.mjs calls it; alone: `DOM_PORT=n node tests/dom/zoneTabs.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, devServer, openApp, settle } from '../browser.mjs';
import { docx } from './zoneHoles.mjs';

const LONG = '27. December 2026 at noon, a longer value';
// Stop (cm), its kind and the text behind the tab; the text is 17 cm wide.
const CASES = [
  [8.5, 'center', 'Mid'], [8.5, 'center', LONG], [15.8, 'center', LONG], [16.8, 'center', LONG], [17, 'right', LONG],
  [16, 'decimal', '1.5'], [16, 'decimal', '1234.56'], [16.8, 'decimal', '1234.567891'], [8, 'decimal', '1234.56'], [8, 'decimal', 'no number'], [16, 'decimal', LONG],
  [18, 'right', 'past'], [18.5, 'center', 'past'], [16, 'right', LONG.repeat(3)], [8.5, 'center', LONG.repeat(3)],
];
const para = (t, pr) => `<w:p><w:pPr>${pr}</w:pPr><w:r><w:t>L</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>${t}</w:t></w:r></w:p>`;
const header = (more = '') => CASES.map(([cm, kind, t]) => para(t, `${more}<w:tabs><w:tab w:val="${kind}" w:pos="${Math.round(cm * 567)}"/></w:tabs>`)).join('');

// Where each header line's text behind the tab starts and ends, cm from the line's start, and its lines and the paragraph's.
const read = (in_) => {
  const zone = document.querySelector(in_ ?? '.hf-zone.hf-header'), k = document.querySelector('.page-sheet').getBoundingClientRect().width / 21;
  return [...zone.querySelectorAll('p[data-tab-stops]')].map((p) => {
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), range = document.createRange();
    let seen = false, set = false;
    while (walk.nextNode()) {
      const n = walk.currentNode, at = seen ? 0 : n.data.indexOf('\t') + 1;
      if (at || n.data.includes('\t')) seen = true;
      if (!seen || at >= n.data.length) continue;
      if (!set) { range.setStart(n, at); set = true; }
      range.setEnd(n, n.data.length);
    }
    const rects = [...range.getClientRects()].filter((r) => r.width), left = p.getBoundingClientRect().left;
    return [(Math.min(...rects.map((r) => r.left)) - left) / k, (Math.max(...rects.map((r) => r.right)) - left) / k, Math.round((Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top))) / 20), Math.round(p.offsetHeight / 20)].map((v) => +v.toFixed(2));
  });
};

export async function zoneTabs(browser, port, check, pageErrors) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 1300 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  collectErrors(page, pageErrors, 'header tabs: ');
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    const compare = async (name) => {
      const shown = await page.evaluate(read);
      const zone = page.locator('.hf-zone.hf-header').first();
      await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
      await page.waitForSelector('.hf-zone.hf-header .tiptap');
      await settle(page);
      const open = await page.evaluate(read);
      const off = CASES.flatMap((c, i) => (shown[i]?.every((v, j) => Math.abs(v - open[i][j]) < 0.05) ? [] : [[...c, shown[i], open[i]]]));
      check(shown.length === CASES.length && !off.length, `${name}: a shown header's tabs stand as the opened one's (off: ${JSON.stringify(off)})`);
      await page.keyboard.press('Escape');
    };
    for (const [name, text, more] of [['from a DOCX, right to left', 'P0', '<w:bidi/>'], ['from a DOCX', 'P1', '']]) {
      await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'x.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: docx(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>${header(more)}`, [['header', 'default', header(more)]]) });
      await page.waitForFunction((text) => document.querySelector('.tiptap-host .tiptap').textContent.startsWith(text), text, { timeout: 30_000 });
      await settle(page, true);
      await compare(name);
      if (more) continue;
      // Past the line end a segment ends or is centred at its stop, on the one line it had.
      const [right, middle] = (await page.evaluate(read, '.tiptap-host .tiptap')).slice(11, 13);
      check(Math.abs(right[1] - 18) < 0.06 && Math.abs((middle[0] + middle[1]) / 2 - 18.5) < 0.06 && right[3] === 1 && middle[3] === 1, `text behind a stop past the line end stands at it on its line (${JSON.stringify([right, middle])})`);
    }
    // In any other document a stop past the line end is drawn at it.
    await page.waitForTimeout(1500);
    await page.evaluate(() => localStorage.setItem('edentext-spacing-model', 'add'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => /^P1/.test(document.querySelector('.tiptap-host .tiptap')?.textContent ?? ''), null, { timeout: 30_000 });
    await settle(page, true);
    check(await page.evaluate(() => !document.querySelector('[data-spacing-model="max"]')), 'the document counts as no Word document');
    await compare('from another document');
  } finally { await context.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DOM_PORT ?? 4951), { check, failures } = checker(), pageErrors = [];
  const server = await devServer(port), { browser } = await openApp(port);
  try {
    await zoneTabs(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
