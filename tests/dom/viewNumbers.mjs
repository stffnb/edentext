// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A file written from web view, where no page is laid out, holds the numbers and places it holds
// written from print layout: an index new or updated, page references and fields, floats' offsets.
// run.mjs calls it; alone: `DOM_PORT=n [BROWSER=webkit] node tests/dom/viewNumbers.mjs`.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { checker, openApp, previewServer } from '../browser.mjs';
import { openPhone, phoneOf, setDoc } from './phone.mjs';

const BODY = '.tiptap-host .tiptap';
const t = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="150"/>').toString('base64')}`;
const float = (wrap) => ({ type: 'image', attrs: { src: svg, width: 200, height: 150, wrap } });
const chapter = (n) => [
  { type: 'heading', attrs: { level: 1 }, content: [t(`Chapter ${n}`, ...(n === 4 ? [{ type: 'bookmark', attrs: { name: 'four' } }] : []))] },
  ...Array.from({ length: 34 }, (_, i) => p(t(`Paragraph ${n}.${i + 1}, long enough to take more than one line of a phone's screen.`))),
];
const DOC = {
  type: 'doc',
  content: [
    p(t('Start')),
    p(float('left'), float('right'), t('Beside two pictures there is some room for a text of a few lines on the page.')),
    ...[1, 2, 3, 4].flatMap(chapter),
    p(t('See page '), { type: 'crossRef', attrs: { name: 'four', format: 'page', text: '1' } }, t(' of '), { type: 'pageCount' }, t(', here '), { type: 'pageNumber' }),
  ],
};

export const toView = async (page, view) => {
  if ((await page.evaluate((b) => document.querySelector(b).closest('.paper').dataset.view ?? 'print', BODY)) === view) return;
  if (await page.$('.sb-view')) await page.click('.sb-view');
  else {
    await page.click('#ribbon-tab-view');
    await page.click(`[data-cmd="view-${view}"]`);
  }
  await page.waitForFunction(([b, v]) => (document.querySelector(b).closest('.paper').dataset.view ?? 'print') === v, [BODY, view]);
  await page.waitForTimeout(800);
};

/** What Save As writes, read back: each index row's text with its number, each field's, the floats' places. */
async function saved(page, format) {
  await page.evaluate(() => { window.showSaveFilePicker = undefined; document.querySelector('.ribbon-tab-file').click(); });
  await page.waitForSelector('.ribbon-menu [data-cmd="saveAs"]');
  await page.evaluate(() => document.querySelector('.ribbon-menu [data-cmd="saveAs"]').click());
  await page.click(`dialog[open] [data-format="${format}"]`);
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('dialog[open] [data-save]')]);
  const zip = unzipSync(await readFile(await file.path()));
  const xml = strFromU8(zip[format === 'docx' ? 'word/document.xml' : 'content.xml']);
  const bare = (s) => s.replace(/<w:instrText[^>]*>[^<]*<\/w:instrText>/g, '').replace(/<w:tab\/>|<text:tab\/>/g, '|').replace(/<[^>]+>/g, '');
  const paras = xml.match(format === 'docx' ? /<w:p[ >].*?<\/w:p>/gs : /<text:p[ >].*?<\/text:p>/gs).map(bare);
  return {
    rows: paras.filter((s) => /^Chapter \d\|/.test(s)),
    fields: paras.find((s) => s.startsWith('See page')),
    floats: format === 'docx' ? [...xml.matchAll(/<wp:positionV[^>]*>.*?<\/wp:positionV>/gs)].map((m) => bare(m[0])) : [...xml.matchAll(/<draw:frame[^>]*?svg:y="([^"]+)"/g)].map((m) => m[1]),
  };
}
const index = (page) => page.evaluate((b) => {
  let rows = null;
  document.querySelector(b).editor.state.doc.descendants((n) => { if (n.type.name === 'tableOfContents') rows = n.attrs.entries?.map((e) => `${e.text}|${e.page}`) ?? []; });
  return rows;
}, BODY);
const cmd = (page, name, ...args) => page.evaluate(([b, name, args]) => document.querySelector(b).editor.chain().focus()[name](...args).run(), [BODY, name, args]);

async function numbers(page, check, label) {
  const steps = async (view, format) => {
    await toView(page, view);
    await setDoc(page, DOC, 3);
    await page.waitForTimeout(view === 'print' ? 1500 : 300);
    await cmd(page, 'setTableOfContents');
    await page.waitForTimeout(view === 'print' ? 1500 : 0);
    const made = await saved(page, format);
    // Fifty paragraphs more before the chapters, then the index renewed.
    await page.evaluate((b) => {
      const { editor } = document.querySelector(b);
      let at = 0;
      editor.state.doc.forEach((n, pos) => { if (n.type.name === 'heading' && !at) at = pos; });
      editor.commands.insertContentAt(at, Array.from({ length: 50 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'More' }] })));
    }, BODY);
    await cmd(page, 'updateIndexes', 'pages');
    await page.waitForTimeout(view === 'print' ? 1500 : 0);
    const renewed = await saved(page, format);
    return { made, renewed, shown: await index(page), view: await page.evaluate((b) => document.querySelector(b).closest('.paper').dataset.view ?? 'print', BODY) };
  };
  for (const format of ['docx', 'odt']) {
    const print = await steps('print', format), web = await steps('web', format);
    check(print.made.rows.length === 4 && !/\|1$/.test(print.made.rows[3]) && print.made.rows.join() !== print.renewed.rows.join(), `${label}, ${format}: print layout numbers an index (${print.made.rows} → ${print.renewed.rows})`);
    check(web.view === 'web' && web.shown.join() === web.renewed.rows.join(), `${label}, ${format}: the view stays, its index shows the file's numbers (${web.view}, ${web.shown})`);
    for (const at of ['made', 'renewed']) {
      for (const what of ['rows', 'fields', 'floats']) {
        check(JSON.stringify(web[at][what]) === JSON.stringify(print[at][what]), `${label}, ${format}: web view saves the ${what} of an index ${at} as print layout does (${JSON.stringify(web[at][what])}, ${JSON.stringify(print[at][what])})`);
      }
    }
  }
}

/** Web view, read at chapter 4 with the caret at the start: what the count of pages and the dialogs' "Current page" say. */
async function counts(page, check, label) {
  await toView(page, 'print');
  await setDoc(page, DOC, 3);
  await page.waitForTimeout(1500);
  await toView(page, 'web');
  await page.evaluate((b) => {
    const { editor } = document.querySelector(b);
    editor.commands.insertContentAt(editor.state.doc.content.size, Array.from({ length: 120 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'More' }] })));
    const all = editor.view.dom.querySelectorAll('h1'), sc = editor.view.dom.closest('.editor');
    sc.scrollTop += all[all.length - 1].getBoundingClientRect().top - sc.getBoundingClientRect().top - 4;
  }, BODY);
  await page.waitForTimeout(300);
  const top = () => page.evaluate((b) => Math.round(document.querySelector(b).closest('.editor').scrollTop), BODY);
  const was = await top(), out = {};
  await page.evaluate(() => document.querySelector('.ribbon-tab-file').click());
  await page.waitForSelector('.ribbon-menu [data-cmd="docProperties"]');
  await page.evaluate(() => document.querySelector('.ribbon-menu [data-cmd="docProperties"]').click());
  await page.waitForTimeout(1500);
  out.stats = await page.evaluate(() => /Pages\s*(\d+)/.exec(document.querySelector('dialog[open]').textContent)?.[1]);
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('.ribbon-tab-file').click());
  await page.waitForSelector('.ribbon-menu [data-cmd="printPreview"]');
  await page.evaluate(() => document.querySelector('.ribbon-menu [data-cmd="printPreview"]').click());
  await page.waitForSelector('dialog[open]');
  await page.waitForTimeout(1500);
  out.current = await page.evaluate(() => /Current page \((\d+)\)/.exec(document.querySelector('dialog[open]').textContent)?.[1]);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  out.moved = Math.abs(await top() - was);
  await toView(page, 'print');
  await page.waitForTimeout(1000);
  out.print = await page.evaluate(() => /of (\d+)/.exec(document.querySelector('.statusbar').textContent)?.[1]);
  check(out.stats === out.print && out.current === '3' && out.moved < 3, `${label}: the properties count the pages, print knows the page read, the view stays at it (${JSON.stringify(out)})`);
}

export async function viewNumbers(browser, port, check, pageErrors) {
  if (phoneOf(browser)) {
    const { context, page } = await openPhone(browser, port, pageErrors, 'view numbers: ', null);
    try { await counts(page, check, 'phone'); await numbers(page, check, 'phone'); } finally { await context.close(); }
  }
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForSelector(BODY);
    await page.waitForFunction(() => !document.getElementById('splash'));
    await counts(page, check, 'desktop');
    await numbers(page, check, 'desktop');
  } finally { await context.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await viewNumbers(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
