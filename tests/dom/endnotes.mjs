// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Endnotes, below the text (noteSettings.ts `runOn`) or on a page of their own: the vector PDF's
// pages hold what the editor's do.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/endnotes.mjs [part of a name]`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';
import { pdfPages } from '../smoke/pdfPages.mjs';
import { vectorHtml } from './rasterPdf.mjs';

export const HOST = '.tiptap-host .tiptap';
let n = 0;
const words = (count) => Array.from({ length: count }, () => `k${++n}k${'aeimlowt'.slice(0, (n * 7) % 9)}`).join(' ');
// Paragraphs of `length` words, each `every`th with a note of that kind, `long` words in it.
export function doc(count, length, { end = 0, foot = 0, long = 20, attrs = {} }) {
  const notes = [], content = Array.from({ length: count }, (_, i) => {
    const refs = [['endnote', end], ['footnote', foot]].filter(([, every]) => every && i % every === every - 1).map(([kind]) => {
      const id = `${kind}${i}`;
      notes.push({ type: 'note', attrs: { id, kind }, content: [{ type: 'text', text: words(long) }] });
      return { type: 'noteRef', attrs: { id, kind } };
    });
    return { type: 'paragraph', attrs, content: [{ type: 'text', text: words(length) }, ...refs, { type: 'text', text: ' x' }] };
  });
  return { type: 'doc', content: [...content, { type: 'noteSection', content: notes }] };
}
const kind = { numFormat: '1', startAt: 1, restart: 'document', position: 'page', prefix: '', suffix: '' };
export const settings = (runOn, position = 'page') => ({ footnote: { ...kind, position }, endnote: { ...kind, numFormat: 'i', ...(runOn ? { runOn: true } : {}) } });

export const DOCS = {
  'a short list below the text': [settings(true), () => doc(6, 60, { end: 2 })],
  'a list over several pages': [settings(true), () => doc(8, 60, { end: 1, long: 330 })],
  'a list of short notes over several pages': [settings(true), () => doc(130, 4, { end: 1, long: 9 })],
  'a list below the text, footnotes on its page': [settings(true), () => doc(6, 60, { end: 2, foot: 3 })],
  'a list over several pages, footnotes on its first': [settings(true), () => doc(8, 60, { end: 1, foot: 3, long: 150 })],
  'a list the text leaves no room for': [settings(true), () => doc(46, 5, { end: 23, long: 40 })],
  'a list on a page of its own': [settings(false), () => doc(6, 60, { end: 2, foot: 3 })],
  'a list over several pages of its own': [settings(false), () => doc(30, 40, { end: 1, foot: 7, long: 90 })],
  'below collected footnotes': [settings(true, 'document'), () => doc(20, 40, { end: 3, foot: 2, long: 90 })],
};

// The page each word stands on in the editor.
const livePages = (page) => page.evaluate((host) => {
  const range = document.createRange(), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect()), out = {};
  for (let t, w = document.createTreeWalker(document.querySelector(host), NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
    for (const m of t.data.matchAll(/k(\d+)k/g)) {
      range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
      const { top } = range.getBoundingClientRect();
      out[m[1]] = sheets.findIndex((s) => top < s.bottom) + 1;
    }
  }
  return { sheets: sheets.length, out };
}, HOST);

async function printed(page, name, check) {
  const live = await livePages(page), html = await vectorHtml(page);
  // The pages the print page ends itself, and what the first endnote draws.
  const own = await page.evaluate(async (html) => {
    const frame = document.body.appendChild(document.createElement('iframe')), doc = frame.contentDocument;
    doc.open(); doc.write(html); doc.close();
    await doc.fonts.ready;
    let at = 1;
    const out = {};
    const walk = (el) => {
      for (const c of el.childNodes) {
        if (c.nodeType === 3) for (const m of c.data.matchAll(/k(\d+)k/g)) out[m[1]] = at;
        else if (c.nodeType === 1) { walk(c); if (c.matches('.print-foot-breaks')) at++; }
      }
    };
    walk(doc.querySelector('.tiptap'));
    const rules = [...doc.querySelectorAll('.note[data-note-kind="endnote"]')].filter((e) => frame.contentWindow.getComputedStyle(e, '::after').content !== 'none');
    const held = rules.every((e) => frame.contentWindow.getComputedStyle(e).position === 'relative');
    frame.remove();
    return { out, rules: rules.length, held };
  }, html);
  const apart = (pages) => Object.keys(live.out).filter((k) => pages[k] !== live.out[k]).map((k) => `${k}: ${live.out[k]}/${pages[k] ?? '-'}`);
  const rules = await page.evaluate((host) => [...document.querySelectorAll(`${host} .note[data-note-kind="endnote"]`)].filter((e) => getComputedStyle(e, '::after').content !== 'none').length, HOST);
  const other = apart(own.out);
  check(!other.length && own.rules === rules && own.held, `the print page parts endnotes as the page does: ${name} (${JSON.stringify({ sheets: live.sheets, words: Object.keys(live.out).length, other: other.length, first: other.slice(0, 3), rules: [rules, own.rules, own.held] })})`);
  if (page.context().browser().browserType().name() !== 'chromium') return;
  const sheet = await page.context().browser().newPage({ locale: 'en-US', serviceWorkers: 'block' });
  await sheet.route('**/print-page', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  await sheet.goto(new URL('/print-page', page.url()).href, { waitUntil: 'load' });
  await sheet.evaluate(() => document.fonts.ready);
  const file = await sheet.pdf({ preferCSSPageSize: true });
  if (process.env.SHOTS) await (await import('node:fs/promises')).writeFile(`${process.env.SHOTS}/${name.replace(/\W+/g, '-')}.pdf`, file);
  const pages = pdfPages(file), pdf = {};
  pages.forEach(({ text }, i) => { for (const m of text.matchAll(/k(\d+)k/g)) pdf[m[1]] ??= i + 1; });
  await sheet.close();
  const wrong = apart(pdf);
  check(pages.length === live.sheets && !wrong.length, `the vector PDF's pages hold what the page's do: ${name} (${JSON.stringify({ pages: [live.sheets, pages.length], wrong: wrong.length, first: wrong.slice(0, 3) })})`);
}

const places = (page) => livePages(page).then(({ sheets, out }) => ({ sheets, last: Math.max(...Object.values(out)) }));
const undoKey = (page) => page.evaluate((host) => document.querySelector(host).editor.commands.undo(), HOST);

// In the editor: the dialog moves the list below the text and back, one step to undo; typing moves it on.
async function edited(page, check) {
  const own = await places(page);
  await page.click('[data-tab="references"]');
  await page.click('[data-cmd="noteOptions"]');
  await page.locator('dialog[open] [role="tab"]').nth(1).click();
  await page.selectOption('dialog[open] [data-endnote-position]', 'text');
  if (process.env.SHOTS) await page.locator('dialog[open]').screenshot({ path: `${process.env.SHOTS}/dialog.png` });
  await page.click('dialog[open] .actions .primary');
  await settle(page, true);
  const below = await places(page), gap = () => page.evaluate((host) => {
    const section = document.querySelector(`${host} .note-section`), above = [...document.querySelectorAll(`${host} > p`)].pop();
    const k = document.querySelector(host).getBoundingClientRect().width / document.querySelector(host).offsetWidth;
    return Math.round((section.querySelector('[data-note-kind="endnote"]').getBoundingClientRect().top - above.getBoundingClientRect().bottom) / k);
  }, HOST);
  check(own.last === below.last + 1 && Math.abs(await gap()) <= 1, `the dialog sets the endnotes right below the text (${JSON.stringify({ own, below, gap: await gap() })})`);
  await undoKey(page); await settle(page, true);
  const back = await places(page);
  await page.evaluate((host) => document.querySelector(host).editor.commands.redo(), HOST); await settle(page, true);
  check(JSON.stringify(back) === JSON.stringify(own) && (await places(page)).last === below.last, `one undo puts them on their own page again, a redo below (${JSON.stringify({ own, back })})`);
  await page.evaluate((host) => {
    const { editor } = document.querySelector(host), end = editor.state.doc.content.size - editor.state.doc.lastChild.nodeSize;
    editor.chain().focus().setTextSelection(end - 1).run();
  }, HOST);
  for (let i = 0; i < 40; i++) await page.keyboard.press('Enter');
  await settle(page, true);
  const typed = await places(page), typedGap = await gap();
  for (let i = 0; i < 40; i++) await page.keyboard.press('Backspace');
  await settle(page, true);
  const again = await places(page);
  check(typed.last > below.last && again.last === below.last && Math.abs(await gap()) <= 1, `lines typed above push them on, taken back they return (${JSON.stringify({ below, typed, typedGap, again })})`);
}

export async function endnotes(browser, port, check, pageErrors, only = '') {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'endnotes: ');
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    for (const [name, [notes, make]] of Object.entries(DOCS)) {
      if (!name.includes(only)) continue;
      await page.evaluate(([notes, body]) => {
        localStorage.clear();
        localStorage.setItem('edentext-notes', JSON.stringify(notes));
        localStorage.setItem('edentext-doc', JSON.stringify(body));
      }, [notes, make()]);
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector(`${HOST} .note`);
      await settle(page, true);
      await printed(page, name, check);
      if (name === 'a list on a page of its own') await edited(page, check);
    }
  } finally {
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await endnotes(browser, port, check, pageErrors, process.argv[2]);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
