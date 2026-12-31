// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What the reviewing views call a recorded change without text: its card in the pane and beside
// the page names the object, in the body, a cell and a header.
// run.mjs calls it; alone: `DOM_PORT=n [BROWSER=webkit] node tests/dom/recordedNames.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';

const BODY = '.tiptap-host .tiptap';
const ZONE = '.hf-zone .tiptap[contenteditable="true"]';
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const t = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
let changes = 0;
const rev = (more = {}) => ({ id: `r${++changes}`, author: 'Ada', date: `2026-08-14T10:00:${String(changes % 60).padStart(2, '0')}.000Z`, ...more });
const marked = (node, kind, more) => ({ ...node, marks: [{ type: kind, attrs: rev(more) }] });
const image = { type: 'image', attrs: { src: PIC, width: 40, height: 20 } };
const box = (attrs = {}) => ({ type: 'textBox', attrs: { width: 100, height: 40, ...attrs }, content: [p(t('inside'))] });

const opened = async (browser, port, pageErrors, label, content, stored = {}) => {
  const context = await browser.newContext({ viewport: { width: 1500, height: 1200 }, locale: 'en-US', serviceWorkers: 'block' });
  await context.addInitScript((kept) => { for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v); },
    { 'edentext-doc': JSON.stringify({ type: 'doc', content }), 'edentext-user-name': 'Tester', ...stored });
  const page = await context.newPage();
  collectErrors(page, pageErrors, `${label}: `);
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await settle(page, true, 60_000, 500);
  return { page, close: () => context.close() };
};

export async function revisionCards(browser, port, check, pageErrors) {
  const chart = { ...image, attrs: { ...image.attrs, chart: { type: 'column', title: '', categories: ['a'], series: [{ name: 's', values: [1] }] } } };
  const inline = [[image, 'Picture'], [chart, 'Chart'], [box(), 'Text box'], [box({ shapeKind: 'ellipse' }), 'Shape'], [{ type: 'hardBreak' }, 'Line break'],
    [{ type: 'pageNumber' }, 'Page number'], [{ type: 'noteRef', attrs: { id: 'n1', kind: 'footnote', text: '1' } }, 'Footnote']];
  const content = [
    ...inline.map(([node]) => p(t('in '), marked(node, 'insertion'))),
    ...inline.slice(0, 6).map(([node]) => p(t('out '), marked(node, 'deletion'))),
    p(t('from '), marked(image, 'deletion', { moveId: 'm' })), p(t('to '), marked(image, 'insertion', { moveId: 'm' })),
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('cell '), marked(image, 'insertion'))] }] }] },
    { ...p(t('broken')), attrs: { revMark: { insertion: rev() } } }, { ...p(t('page two')), attrs: { breakBefore: 'page' } },
    { ...p(t('split')), attrs: { revMark: { insertion: rev() } } }, p(t('last')),
    { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote', text: '1' }, content: [t('the note')] }] },
  ];
  const names = inline.map(([, name]) => name);
  const want = [...names.map((n) => `Inserted ${n}`), ...names.slice(0, 6).map((n) => `Deleted ${n}`), 'Moved Picture', 'Moved Picture', 'Inserted Picture', 'Inserted Page break', 'Inserted ¶'];
  const cards = (page) => page.evaluate(() => [...document.querySelectorAll('.card:has(.quote)')].map((c) => `${c.querySelector('.kind').innerText} ${c.querySelector('.quote').innerText}`));
  for (const place of ['pane', 'balloons']) {
    const { page, close } = await opened(browser, port, pageErrors, `cards, ${place}`, content, { 'edentext-markup-change-place': place });
    try {
      // The pane lists a move once.
      const seen = await cards(page), listed = place === 'pane' ? want.filter((w, i) => !w.startsWith('Moved') || w !== want[i - 1]) : want, off = listed.findIndex((w, i) => w !== seen[i]);
      check(seen.length === listed.length && off < 0, `a change without text is named by its object, ${place} (${off < 0 ? seen.length : `${seen[off]} for ${listed[off]}`})`);
      if (place !== 'pane') continue;
      await page.click('[data-tab="review"]');
      await page.locator('.ribbon-body [data-cmd="trackChanges"]').first().click();
      await page.locator('.hf-zone.hf-header').first().dblclick();
      await page.waitForSelector(ZONE);
      await page.evaluate(([zone, node]) => document.querySelector(zone).editor.chain().focus('end').insertContent(node).run(), [ZONE, image]);
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      const zoned = (await cards(page)).filter((c) => c.startsWith('Header'));
      check(zoned.join() === 'Header · Inserted Picture', `so is one in a header (${zoned.join() || 'none'})`);
    } finally {
      await close();
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = +(process.env.DOM_PORT ?? 7971);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await revisionCards(browser, port, check, pageErrors);
    check(!pageErrors.length, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}
