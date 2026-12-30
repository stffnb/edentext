// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The floating surfaces read at 4.5:1 in every theme: the hover hints over a link and a
// change, the context menu, a ribbon menu, the command search, the find bar, the link window,
// the header zone's tag and bar, a comment balloon, a form control's list and the table
// toolbar, and a form control's arrow on the page at 3:1. A surface that paints its own background must also set its own text colour (and
// the reverse), or one of the two follows the theme while the other stays put. run.mjs calls
// it; alone it runs on a dev server: `DOM_PORT=n node tests/dom/floatingContrast.mjs`.
import { pathToFileURL } from 'node:url';
import { MOD, checker, collectErrors, devServer, openApp } from '../browser.mjs';

const THEMES = ['light', 'dark', 'allBlack'];

// Runs in the page: each text under `root` below 4.5:1 against what it is drawn on. The
// backdrop is composited from the first opaque ancestor up, the text's colour mixed with
// the opacity of everything between it and the surface; a disabled control is exempt. With
// `min` 3 it measures a glyph (an element holding an svg drawn in currentColor) as well.
export function textContrast([where, root, min = 4.5]) {
  const rgb = (c) => {
    const v = (c.match(/[\d.]+/g) ?? []).map(Number);
    return c.startsWith('color(') ? [...v.slice(0, 3).map((x) => x * 255), v[3] ?? 1] : [...v.slice(0, 3), v[3] ?? 1];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = (c) => c.slice(0, 3).reduce((sum, v, i) => {
    v /= 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const backdrop = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = rgb(getComputedStyle(e).backgroundColor);
      if (c.length === 4 && c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    return layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255, 1]);
  };
  for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().endTime < Infinity) a.finish();
  const boxes = [...document.querySelectorAll(root)];
  if (!boxes.length) return [`${where}: ${root} not shown`];
  const out = [];
  for (const box of boxes) {
    for (const el of [box, ...box.querySelectorAll('*')]) {
      if (![...el.childNodes].some((n) => (n.nodeType === 3 && n.nodeValue.trim()) || (min < 4.5 && n.nodeName === 'svg'))) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || el.closest(':disabled, [aria-disabled="true"]')) continue;
      let alpha = 1;
      for (let e = el; e && e !== box.parentElement; e = e.parentElement) alpha *= parseFloat(getComputedStyle(e).opacity);
      const bg = backdrop(el), c = rgb(cs.color);
      const fg = over([c[0], c[1], c[2], c[3] * alpha], bg);
      const k = ratio(fg, bg);
      if (k < min) out.push(`${where}: "${el.textContent.trim().slice(0, 30)}" ${cs.color} on rgb(${bg.slice(0, 3).map(Math.round).join(', ')}) (${k.toFixed(2)})`);
    }
  }
  return out;
}

const DOC = { type: 'doc', content: [
  { type: 'paragraph', content: [
    { type: 'text', text: 'Plain words with ' },
    { type: 'text', text: 'a link', marks: [{ type: 'link', attrs: { href: 'https://example.com/a/page' } }] },
    { type: 'text', text: ' and ' },
    { type: 'text', text: 'inserted words', marks: [{ type: 'insertion', attrs: { id: 'r1', author: 'Ada Tip', date: '2026-08-14T10:00:00.000Z' } }] },
    { type: 'text', text: ' then a commented phrase here.' }] },
  // One change per colour of the author palette, so each meets its balloon in every theme.
  { type: 'paragraph', content: ['Bo', 'Cy', 'Di', 'Ed', 'Fay', 'Gus', 'Hal', 'Ivy'].flatMap((who, i) => [
    { type: 'text', text: ` ${who} ` },
    { type: 'text', text: `added ${i}`, marks: [{ type: 'insertion', attrs: { id: `r${i + 2}`, author: who, date: '2026-08-14T10:00:00.000Z' } }] }]) },
  { type: 'paragraph', content: [{ type: 'text', text: 'Tail' }] },
] };

// Automatic text on the document's own fills, one inside the other, which every theme draws in
// the ink that reads there (extensions/autoInk.ts); `red` keeps its colour.
const run = (text, ...marks) => ({ type: 'text', text, marks });
const hl = (color) => ({ type: 'highlight', attrs: { color } });
const inked = (color) => ({ type: 'textStyle', attrs: { color } });
const para = (content, attrs = {}) => ({ type: 'paragraph', attrs, content });
const cell = (backgroundColor, ...content) => ({ type: 'tableCell', attrs: { backgroundColor }, content });
const link = { type: 'link', attrs: { href: 'https://example.com/a/page' } };
const box = (attrs, text) => para([{ type: 'textBox', attrs: { width: 200, height: 40, ...attrs }, content: [para([run(text), run(' marked', hl('#1F3864'))])] }]);
export const INK_DOC = { type: 'doc', content: [
  para([run('plain '), run('yellow', hl('#FFFF99')), run(' navy', hl('#1F3864')), run(' auto', inked('auto'), hl('#FFFF99')), run(' red', inked('#C00000'), hl('#FFFF99')),
    run(' link', link), run(' marked link', link, hl('#FFFF99')), run(' added', { type: 'insertion', attrs: { id: 'k1', author: 'Di', date: '2026-08-14T10:00:00.000Z' } }, hl('#FFFF99'))]),
  para([run('shaded '), run('navy on shade', hl('#1F3864')), run(' link', link)], { backgroundColor: '#DDEBF7' }),
  para([run('dark shade '), run('yellow on dark', hl('#FFFF99'))], { backgroundColor: '#1F3864' }),
  { type: 'table', content: [
    { type: 'tableRow', content: [cell('#D9E2F3', para([run('light cell '), run('auto', inked('auto')), run(' red', inked('#C00000')), run(' navy', hl('#1F3864'))])),
      cell('#1F3864', para([run('dark cell '), run('yellow', hl('#FFFF99'))]), para([run('shaded in dark')], { backgroundColor: '#FFF2CC' }))] },
    { type: 'tableRow', content: [cell(null, para([run('bare cell')])), cell('#D9E2F3', { type: 'bulletList', content: [{ type: 'listItem', content: [para([run('item')])] }] },
      box({ fillColor: '#1F3864' }, 'dark box in light cell'))] }] },
  box({ fillColor: '#FFFFFF' }, 'white box'), box({ fillColor: null }, 'bare box'),
  para([run('Tail')]),
] };

export async function floatingContrast(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'contrast: ');
  const faults = [], seen = new Set();
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap-host .tiptap').editor, a), [fn, arg]);
  const measure = async (where, root, min) => {
    seen.add(where.split(' ').slice(1).join(' '));
    faults.push(...await page.evaluate(textContrast, [where, root, min]));
  };
  const reset = async () => { await page.keyboard.press('Escape'); await page.mouse.move(2, 600); await page.waitForTimeout(150); };
  try {
    for (const theme of THEMES) {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await page.evaluate((t) => { localStorage.setItem('edentext-theme', t); localStorage.setItem('edentext-ai', JSON.stringify({ enabled: false })); }, theme);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
      await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run()`, DOC);
      await ed(`let at = 0; ed.state.doc.descendants((n, p) => { if (n.isText && n.text.includes('commented')) at = p + n.text.indexOf('commented'); });
        ed.chain().focus().setTextSelection({ from: at, to: at + 16 }).addComment({ author: 'Ada Tip', text: 'A note on this' }).run()`);
      await page.waitForTimeout(400);
      const hover = async (sel) => {
        await page.mouse.move(2, 600);
        await page.locator(sel).first().hover();
        await page.waitForSelector('.link-tooltip', { timeout: 2000 }).catch(() => {});
      };
      await hover('.tiptap-host .tiptap a');
      await measure(`${theme} link hint`, '.link-tooltip');
      await hover('.tiptap-host .pm-insertion');
      await measure(`${theme} change hint`, '.link-tooltip');
      await measure(`${theme} comment balloon`, '.review-margin-layer .balloon');
      await reset();

      await page.locator('.tiptap-host .tiptap p').first().click({ button: 'right' });
      await page.waitForSelector('.cm-menu', { timeout: 3000 }).catch(() => {});
      await measure(`${theme} context menu`, '.cm-menu');
      await reset();

      await page.locator('.ribbon-tab', { hasText: 'Review' }).first().click();
      await page.click('.ribbon [data-cmd="markupDisplay"]');
      await page.waitForSelector('.ribbon-menu', { timeout: 3000 }).catch(() => {});
      await measure(`${theme} ribbon menu`, '.ribbon-menu');
      await reset();

      await page.locator('.cmd-search input').first().fill('table');
      await page.waitForSelector('#cmd-search-list', { timeout: 3000 }).catch(() => {});
      await measure(`${theme} command search`, '#cmd-search-list');
      await page.locator('.cmd-search input').first().fill('');
      await reset();

      await ed('ed.commands.setTextSelection(3); ed.commands.focus()');
      await page.keyboard.press(`${MOD}+f`);
      await page.waitForSelector('.find-bar', { timeout: 3000 }).catch(() => {});
      await measure(`${theme} find bar`, '.find-bar');
      await reset();

      await ed('ed.chain().focus().setTextSelection({ from: 1, to: 6 }).run()');
      await page.keyboard.press(`${MOD}+k`);
      await page.waitForSelector('[popover][role="dialog"]', { timeout: 3000 }).catch(() => {});
      await measure(`${theme} link window`, '[popover][role="dialog"]');
      await reset();

      await ed(`let tail = 0; ed.state.doc.descendants((n, p) => { if (n.isText && n.text === 'Tail') tail = p + 4; });
        ed.chain().setTextSelection(tail).insertContentControl('dropdown').run()`);
      const cc = page.locator('.tiptap-host .tiptap .pm-content-control').first();
      if (await cc.count()) {
        await cc.hover();
        await measure(`${theme} form control arrow`, '.pm-content-control > .cc-arrow', 3);
        await cc.click();
        await page.waitForSelector('.cc-popover', { timeout: 2000 }).catch(() => {});
        await measure(`${theme} form control list`, '.cc-popover');
        await reset();
      }

      await ed(`ed.chain().focus('end').insertTable({ rows: 2, cols: 2 }).run()`);
      await page.waitForSelector('.table-toolbar, .bar-tab', { timeout: 3000 }).catch(() => {});
      if (await page.locator('.bar-tab').count()) await page.locator('.bar-tab').hover();
      await page.waitForSelector('.table-toolbar', { timeout: 3000 }).catch(() => {});
      await measure(`${theme} table toolbar`, '.table-toolbar');
      await reset();

      await ed('ed.chain().focus().setTextSelection(1).run()');
      await page.locator('.ribbon-tab', { hasText: 'Insert' }).first().click();
      await page.click('.ribbon [data-cmd="header"]');
      await page.waitForSelector('.hf-active .tiptap', { timeout: 3000 }).catch(() => {});
      await measure(`${theme} header tag`, '.hf-tag');
      await measure(`${theme} header bar`, '.hf-bar');
      await page.locator('.hf-bar-done').click().catch(() => {});

      // The dark theme's sheet is the light one's. There an author's colour is not mixed to read.
      if (theme === 'dark') continue;
      const inkDoc = theme === 'light' ? JSON.parse(JSON.stringify(INK_DOC).replace('"type":"insertion"', '"type":"bold"')) : INK_DOC;
      await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run()`, inkDoc);
      await page.waitForTimeout(300);
      await measure(`${theme} text on document fills`, '.tiptap-host .tiptap');
      const kept = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap [data-color="#C00000"]')].map((e) => getComputedStyle(e.querySelector('.ink-dark') ?? e).color));
      if (kept.length !== 2 || kept.some((c) => c !== 'rgb(192, 0, 0)')) faults.push(`red on a light fill: ${kept.join(', ')}`);
    }
  } finally {
    await page.close();
  }
  check(faults.length === 0, `the floating surfaces (${[...seen].join(', ')}) read at 4.5:1 in ${THEMES.join(', ')}${faults.length ? ` (${faults.length}): ${faults.slice(0, 12).join(' | ')}` : ''}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185) + 2;
  const server = await devServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await floatingContrast(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
