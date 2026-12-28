// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Numbered headings in text boxes count by themselves, through all boxes, and one without a
// number or on another level's count (`numLevel`) as it says: the page, the vector
// PDF's page and the raster PDF's bookmarks show the numbers the contents list has. A drawn
// number is a CSS counter no script can read, so each heading is pictured beside the same
// heading with its counters set to the expected number. run.mjs calls it; it also runs alone.
import { checker, openApp, previewServer, settle } from '../browser.mjs';

const text = (t) => ({ type: 'text', text: t });
const h = (level, t, numLevel = null) => ({ type: 'heading', attrs: { level, numLevel }, content: [text(t)] });
const p = (...content) => ({ type: 'paragraph', content });
const box = (attrs, ...content) => ({ type: 'textBox', attrs: { width: 220, height: 50, ...attrs }, content });
const item = (b) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [b] }] });
const free = (x, y) => ({ wrap: 'through', inFront: true, wrapOffset: x, wrapOffsetY: y });
const DOC = { type: 'doc', content: [
  { type: 'tableOfContents', attrs: { entries: null } },
  h(1, 'preface', 0), h(1, 'body'), p(box({}, h(1, 'inline'), h(2, 'under'))), h(1, 'body'),
  p(text('anchor'), box(free(9, 1), h(2, 'free'))), p(text('anchor'), box(free(9, -3), h(2, 'above'))),
  p(box({ rotation: 20 }, h(1, 'turned'))),
  p({ type: 'frameGroup', attrs: { width: 460, height: 120 }, content: [box(free(0, 0), h(2, 'group')), box(free(6, 1), h(2, 'group'))] }),
  p(box({ height: 110 }, item(h(1, 'listed')), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [h(2, 'cell')] }] }] }, h(4, 'skipped'))),
  item(p(text('item'), box({}, h(1, 'in item')))), h(2, 'body'),
  { ...p(box({}, h(1, 'page two'))), attrs: { pageBreakBefore: true } }, h(1, 'body'),
  h(2, 'plain', 0), h(1, 'on level 3', 3), h(2, 'body'), p(box({ height: 80 }, h(1, 'plain', 0), h(2, 'on level 1', 1))),
  h(1, 'appendix', 11), h(2, 'section', 12), p(box({ height: 80 }, h(2, 'box section', 12), h(1, 'box appendix', 11))), h(2, 'section', 12), h(1, 'appendix', 11), h(2, 'section', 12), h(1, 'body'),
] };
// '-': a heading of its own without a number, '' one a list numbers.
const NUMBERS = ['-', '1', '1', '1.1', '2', '1.2', '1.3', '2', '2.1', '2.2', '', '2.3', '2.3.1.1', '3', '2.1', '4', '3', '-', '3.1.1', '3.2', '-', '5',
  'Appendix A', 'A.1', 'A.1', 'Appendix B', 'A.2', 'Appendix B', 'B.1', '4'];
const HEADER = { type: 'doc', content: [h(1, 'header'), p(box({}, h(1, 'header box')))] };
const LEVELS = Array.from({ length: 10 }, (_, i) => ({ format: '1', prefix: '', suffix: ' ', displayLevels: i + 1, start: 1 }));
// A list of its own beside the chapters.
LEVELS.push({ format: 'A', prefix: 'Appendix ', suffix: ' ', displayLevels: 1, start: 1 }, { format: '1', prefix: '', suffix: ' ', displayLevels: 2, start: 1 });

// The pixels two pictures clearly differ in; a turned text's edges are never quite the same twice.
const differing = (page, a, b) => page.evaluate(async (pair) => {
  const [p, q] = await Promise.all(pair.map(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height).data;
  }));
  let n = 0;
  for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) > 96) n++;
  return n;
}, [a.toString('base64'), b.toString('base64')]);

// The headings under `root` whose drawn number is not the expected one.
async function wrongNumbers(page, root, numbers) {
  const paths = await page.evaluate((root) => Array.from(document.querySelectorAll(`${root} :is(h1, h2, h3, h4)`))
    .filter((el) => !el.closest('[data-page-break-spacer]')).map((el) => {
      const path = [];
      for (let at = el; at.parentElement; at = at.parentElement) path.unshift(`${at.localName}:nth-child(${Array.from(at.parentElement.children).indexOf(at) + 1})`);
      return path.join(' > ');
    }), root);
  if (paths.length !== numbers.length) return [`${paths.length} headings`];
  const off = [];
  for (const [i, path] of paths.entries()) {
    if (!numbers[i]) continue;
    if (numbers[i] === '-') {
      const content = await page.evaluate((path) => getComputedStyle(document.querySelector(path), '::before').content, path);
      if (content !== 'none') off.push(`${i}: ${content}`);
      continue;
    }
    // Both pictures at one scroll position, by place: a header is drawn anew while its page scrolls.
    const clip = await page.evaluate(async (path) => {
      const place = () => document.querySelector(path).getBoundingClientRect();
      if (place().top < 150 || place().bottom > innerHeight - 50) document.querySelector(path).scrollIntoView({ block: 'center' });
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
      const { x, y, width, height } = place();
      return { x, y, width, height };
    }, path);
    const drawn = await page.screenshot({ clip });
    // Set on the label itself, so it is shaped as the page's own.
    const letter = /^(?:Appendix )?([A-Z])/.exec(numbers[i])?.[1], base = letter ? 11 : 1;
    const set = numbers[i].replace(/^(Appendix )?[A-Z]/, String((letter ?? 'A').charCodeAt(0) - 64)).split('.')
      .flatMap((n, l) => [`edt-outline-${base + l} ${n}`, `edt-box-outline-${base + l} ${n}`]).join(' ');
    await page.evaluate((css) => { const s = new CSSStyleSheet(); s.replaceSync(css); document.adoptedStyleSheets = [s]; },
      `:root ${path}::before { counter-set: ${set} !important; }`);
    const other = await differing(page, drawn, await page.screenshot({ clip }));
    if (other > 12) off.push(`${i}: not ${numbers[i]}, ${other} px`);
    await page.evaluate(() => { document.adoptedStyleSheets = []; });
  }
  return off;
}

async function exportPdf(page, kind) {
  await page.evaluate(() => {
    window.__out = null;
    window.__edentextPrintSink = (html) => { window.__out = html; };
    window.__edentextPdfSink = (buf) => { window.__out = new TextDecoder('latin1').decode(buf); };
  });
  await page.click('.ribbon-tab-file');
  await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]');
  await page.check(`dialog[open] input[name="pdf-kind"][value="${kind}"]`);
  await page.click('dialog[open] [data-pdf-export-go]');
  await page.waitForFunction(() => window.__out, null, { timeout: 60_000 });
  const out = await page.evaluate(() => { delete window.__edentextPrintSink; delete window.__edentextPdfSink; window.__printDone?.(); return window.__out; });
  await page.keyboard.press('Escape');
  return out;
}

export async function boxHeadings(page, check) {
  await page.evaluate(([doc, header, outline]) => {
    localStorage.clear();
    localStorage.setItem('edentext-styles', JSON.stringify({ paragraph: {}, outline }));
    localStorage.setItem('edentext-doc', JSON.stringify(doc));
    sessionStorage.setItem('dom-staged-doc', JSON.stringify(doc));
    localStorage.setItem('edentext-header', JSON.stringify(header));
  }, [DOC, HEADER, LEVELS]);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page, true);
  const BODY = '.tiptap-host .tiptap';
  const words = await page.evaluate((sel) => {
    const out = [];
    document.querySelector(sel).editor.state.doc.descendants((n) => { if (n.type.name === 'heading') out.push(n.textContent); });
    return out;
  }, BODY);
  const titles = words.map((w, i) => `${NUMBERS[i].replace('-', '')} ${w}`.trim());
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const rows = await page.$$eval('.tiptap .toc-entry .toc-text', (els) => els.map((el) => el.textContent.replace(/\s+/g, ' ').trim()));
  check(same(rows, titles), `box headings: the contents number them by themselves (${rows.join(' | ')})`);
  const zone = await wrongNumbers(page, '.hf-layer .hf-header:first-child', ['1', '1']);
  check(!zone.length, `box headings: a header counts its own and its boxes' (${zone.join(', ')})`);
  for (const view of ['print', 'web', 'draft']) {
    if (view !== 'print') { await page.click('#ribbon-tab-view'); await page.click(`[data-cmd="view-${view}"]`); await settle(page); }
    const off = await wrongNumbers(page, BODY, NUMBERS);
    check(!off.length, `box headings: the ${view} view draws the contents' numbers (${off.join(', ')})`);
  }
  await page.click('[data-cmd="view-print"]');
  await settle(page);
  // The numbering button gives the first heading its number and takes it off again.
  await page.click('#ribbon-tab-home');
  await page.evaluate((sel) => document.querySelector(sel).editor.chain().focus().setTextSelection(4).run(), BODY);
  const button = async () => {
    await page.click('.ribbon [data-cmd="orderedList"]');
    return page.evaluate((sel) => {
      const el = document.querySelector(`${sel} h1`);
      return [el.dataset.numLevel ?? null, getComputedStyle(el, '::before').content !== 'none', document.querySelector('.ribbon [data-cmd="orderedList"]').classList.contains('active')].join();
    }, BODY);
  };
  const states = [await button(), await button()];
  check(same(states, [',true,true', '0,false,false']), `box headings: the numbering button gives a number and takes it off (${states.join(' | ')})`);
  await settle(page);
  const raster = await exportPdf(page, 'raster');
  const marks = [...raster.matchAll(/\/Title <FEFF([0-9A-F]+)>/g)].map((m) => m[1].match(/.{4}/g).map((c) => String.fromCharCode(parseInt(c, 16))).join(''));
  check(same(marks.slice(-titles.length), titles), `box headings: the PDF's bookmarks have the same numbers (${marks.join(' | ')})`);
  const html = await exportPdf(page, 'vector');
  const sheet = await page.context().browser().newPage();
  await sheet.setContent(html);
  const off = await wrongNumbers(sheet, '.tiptap', NUMBERS);
  check(!off.length, `box headings: the vector PDF's page draws them (${off.join(', ')})`);
  await sheet.close();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await boxHeadings(page, check);
  } catch (err) {
    check(false, `box headings threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
