// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A size stored in web view is the page's, not the window's: the same step on pages and in web
// view leaves the same file, on a phone and on a desktop whose window is wider than the page.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer } from '../browser.mjs';
import { toView } from './viewNumbers.mjs';
import { openPhone, ready, setDoc } from './phone.mjs';

const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });
const LONG = 'A cell with a good many words in it, enough of them to run over several lines on a phone and to be one or two on a page.';
const table = (attrs, cells, rows = 2) => ({ type: 'table', attrs, content: Array.from({ length: rows }, (_, r) => ({ type: 'tableRow', content: cells.map((c) => ({ type: 'tableCell', content: [para(r ? 'x' : c)] })) })) });

// What each step leaves of the first table, or of the picture: widths in cm, columns in per cent.
const STEPS = {
  'fit to contents': { doc: [table({}, ['a', 'some words', 'more']), para('end')], run: 'autofitContent' },
  'fit long contents': { doc: [table({}, [LONG, 'b', LONG]), para('end')], run: 'autofitContent' },
  'fit to window': { doc: [table({ marginLeft: 2, marginRight: 5 }, ['a', LONG]), para('end')], run: 'autofitWindow' },
  'fit with a side margin': { doc: [table({ marginLeft: 3, marginRight: 9 }, ['a', LONG]), para('end')], run: 'autofitContent' },
  'a width typed in': { doc: [table({}, ['a', 'b']), para('end')], run: 'setTableWidth', args: [9] },
  'an indent': { doc: [table({ marginRight: 4 }, ['a', 'b']), para('end')], run: 'setTableIndent', args: [2] },
  'a column width': { doc: [table({}, ['a', 'b', 'c']), para('end')], run: 'setColumnWidth', args: [3] },
  'a column fitted': { doc: [table({}, ['some words', 'b', 'c']), para('end')], run: 'fitColumn', args: [0] },
  'rows made even': { doc: [table({}, [LONG, 'b']), para('end')], run: 'distributeRows' },
  'a nested table fitted': { doc: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [para('a')] }, { type: 'tableCell', content: [table({}, ['in', 'a cell']), para('b')] }] }] }, para('end')], run: 'autofitContent', nested: true },
};

const act = (page, step) => page.evaluate(async ({ run, args = [], nested }) => {
  const ed = document.querySelector('.tiptap-host .tiptap').editor;
  const tables = [];
  ed.state.doc.descendants((n, pos) => { if (n.type.name === 'table') tables.push(pos); });
  ed.commands.setTextSelection(tables[nested ? 1 : 0] + 4);
  ed.commands[run](...args);
  await new Promise((r) => setTimeout(r, 100));
  const t = ed.state.doc.nodeAt(tables[nested ? 1 : 0]), w = [], rows = [];
  t.firstChild.forEach((c) => w.push(c.attrs.colwidth?.[0] ?? 1));
  t.forEach((r) => rows.push(Math.round(r.attrs.rowHeight ?? 0)));
  const sum = w.reduce((a, b) => a + b, 0);
  return { l: t.attrs.marginLeft ?? 0, r: t.attrs.marginRight ?? 0, cols: w.map((x) => Math.round((x / sum) * 1000) / 10), rows };
}, step);
const same = (a, b) => Math.abs(a.l - b.l) < 0.12 && Math.abs(a.r - b.r) < 0.12 && a.cols.every((c, i) => Math.abs(c - b.cols[i]) < 1.5) && a.rows.every((h, i) => Math.abs(h - b.rows[i]) < 3);

const tableOf = (page) => page.evaluate(() => { const a = document.querySelector('.tiptap-host .tiptap').editor.state.doc.firstChild.attrs; return { l: a.marginLeft ?? 0, r: a.marginRight ?? 0 }; });
const shown = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, sel);

export async function webSizes(browser, port, check, pageErrors) {
  const name = browser.browserType().name();
  const say = (what, ok, got) => check(ok, `web sizes, ${what}${ok ? '' : ` (${JSON.stringify(got)})`}`);
  const places = [];
  const desk = await browser.newContext({ viewport: { width: 1600, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  const deskPage = await desk.newPage();
  deskPage.setDefaultTimeout(10_000);
  collectErrors(deskPage, pageErrors, 'web sizes: ');
  await deskPage.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await ready(deskPage);
  places.push(['desktop', deskPage, desk]);
  if (name !== 'firefox') { const phone = await openPhone(browser, port, pageErrors, 'web sizes: '); places.push(['phone', phone.page, phone.context]); }

  for (const [where, page, context] of places) {
    try {
      const got = { print: {}, web: {} };
      for (const mode of ['print', 'web']) {
        await toView(page, mode);
        for (const [what, step] of Object.entries(STEPS)) {
          await setDoc(page, { type: 'doc', content: step.doc });
          got[mode][what] = await act(page, step);
        }
        // A picture wider than the page, put in and dragged out.
        await setDoc(page, { type: 'doc', content: [para('x'), para('end')] });
        got[mode].picture = await page.evaluate(async () => {
          const ed = document.querySelector('.tiptap-host .tiptap').editor;
          const bytes = await new Promise((r) => { const c = document.createElement('canvas'); c.width = 1600; c.height = 400; c.toBlob(r, 'image/png'); });
          const data = new DataTransfer();
          data.items.add(new File([bytes], 'a.png', { type: 'image/png' }));
          ed.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
          for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 50)); let w = 0; ed.state.doc.descendants((n) => { if (n.type.name === 'image') w = n.attrs.width; }); if (w) return w; }
          return 0;
        });
        // The scale handle and the outer edge dragged by the same way on the screen.
        await setDoc(page, { type: 'doc', content: [table({}, ['a', 'b']), para('end')] }, 3);
        await page.waitForTimeout(200);
        const h = await shown(page, '.table-scale-handle'), z = await page.evaluate(() => { const t = document.querySelector('.tiptap'); return t.getBoundingClientRect().width / t.offsetWidth; });
        if (h) {
          const by = -60 * z;
          await page.mouse.move(h.cx, h.cy);
          await page.mouse.down();
          await page.mouse.move(h.cx + by / 2, h.cy);
          await page.mouse.move(h.cx + by, h.cy);
          await page.mouse.up();
          await page.waitForTimeout(200);
        }
        got[mode].scale = await tableOf(page);
      }
      for (const what of Object.keys(STEPS)) say(`${where}, ${what}`, same(got.print[what], got.web[what]), [got.print[what], got.web[what]]);
      if (name !== 'firefox') say(`${where}, a wide picture put in`, got.print.picture > 300 && Math.abs(got.print.picture - got.web.picture) <= 1, [got.print.picture, got.web.picture]);
      say(`${where}, the scale handle`, got.print.scale.r > 1 && Math.abs(got.print.scale.r - got.web.scale.r) < 0.15, [got.print.scale, got.web.scale]);

      if (where === 'phone') {
        // A narrow table far from the edge keeps half the screen; a wide one takes its grips along.
        await setDoc(page, { type: 'doc', content: [table({ marginLeft: 6, marginRight: 7 }, ['one', 'two', 'three']), para('end')] });
        const narrow = await shown(page, '.tableWrapper');
        say('phone, a table between wide margins keeps half the screen', narrow.w > 170, narrow);
        await setDoc(page, { type: 'doc', content: [table({}, Array.from({ length: 12 }, (_, i) => `c${i}`)), para('end')] }, 3);
        await page.waitForTimeout(700);
        const grip = () => shown(page, '.table-touch-grip.column');
        const before = await grip();
        const swiped = await page.evaluate(async () => { const w = document.querySelector('.tableWrapper'); w.scrollLeft = 20; await new Promise((r) => setTimeout(r, 150)); return w.scrollLeft; });
        const after = await grip();
        say('phone, the grips go along with a swiped table', swiped > 10 && before && after && Math.abs(before.x - after.x - swiped) < 3, [before, after, swiped]);
      }
    } catch (e) { say(`${where} ran`, false, String(e).slice(0, 300)); }
    await context.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await webSizes(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
