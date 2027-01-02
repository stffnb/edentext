// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A page filled to its last line: the page count a document opens with is the one it has
// after Enter and Backspace at its end, at 100% and 75% (the pass's zoom read once rounded,
// and a line at the page end fitted or not by the page count); from an empty document, Enter
// until a second page and Backspace takes it away again. A line taller than a page, or a
// reference wrapping over more than one, stays on the page it opens; the text goes on below it.
// Blocks longer than a page fill their own section's text area on every page, also below a
// break of their own or with text beside a frame, and leave the notes their room. A frame
// longer than a page is cut at its end and what follows opens the next; a word broken over a page end keeps its hyphen.
// A block opening with a frame shows every line. A page's running title is its own, and leaves the text its room. A tall picture goes in at a size that fits. A table row over pages shows every line and starts where one fits.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/pageFill.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';
import { vectorHtml } from './rasterPdf.mjs';
import { pdfPages } from '../smoke/pdfPages.mjs';

const ed = 'document.querySelector(".tiptap-host .tiptap")?.editor';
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

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const words = (n) => 'word '.repeat(n);
const ref = (name) => `<span data-cross-ref="${name}" data-format="text" data-text="${words(1500)}"></span>`;

export async function tallLines(browser, port, check, pageErrors) {
  for (const [name, tall, pages] of [
    ['a picture taller than the page', `<br><img src="${PNG}" width="300" height="1500"><br>`, 3],
    // The height a tall picture is inserted at; its line is a few px higher.
    ['a picture as tall as the text area', `${words(60)}<img src="${PNG}" width="437" height="971"> `, 3],
    ['a letter taller than the page', '<br><span style="font-size: 900pt">A</span><br>', 3],
    ['two references of over a page each', `${words(30)}${ref('a')}${ref('b')}`, 4],
  ]) {
    // A page of its own each: one that never finishes its layout answers nothing, not even a close.
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    collectErrors(page, pageErrors, `${name}: `);
    const within = (work, ms) => Promise.race([work, new Promise((r) => setTimeout(() => r(null), ms))]);
    try {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await page.waitForFunction(() => !!document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
      const html = `<p>first</p><p>line${tall}after ${words(200)}</p><p>end</p>`;
      const got = await within((async () => {
        await page.evaluate(`${ed}.commands.setContent(${JSON.stringify(html)})`);
        await settle(page, true, 30_000, 1000);
        return page.evaluate(() => {
          const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
          const block = document.querySelectorAll('.tiptap-host .tiptap > p')[1];
          const range = document.createRange();
          const text = [...block.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).at(-1);
          range.selectNodeContents(text);
          const lines = [...range.getClientRects()];
          const tall = [...block.querySelectorAll('img, [style*="900pt"], [data-cross-ref]')].at(-1).getBoundingClientRect();
          return {
            pages: sheets.length,
            outside: lines.filter((l) => !sheets.some((s) => l.top >= s.top && l.bottom <= s.bottom)).length,
            above: lines.filter((l) => l.bottom < tall.bottom - 30).length,
          };
        });
      })().catch((err) => ({ error: String(err.message ?? err).slice(0, 200) })), 45_000);
      check(got?.pages >= pages && got.outside === 0 && got.above === 0,
        `${name} inside a paragraph is laid out, the text below it on the sheets (${JSON.stringify(got ?? 'the page hangs')})`);
    } finally {
      await within(page.close(), 5000);
    }
  }
}

const t = (text) => ({ type: 'text', text });
const p = (content, attrs = {}) => ({ type: 'paragraph', attrs, content: typeof content === 'string' ? [t(content)] : content });
const row = (cell) => ({ type: 'table', content: [{ type: 'tableRow', content: [cell, [p('b')]]
  .map((content) => ({ type: 'tableCell', content })) }] });
const opens = { breakBefore: 'page', sectionBreak: true };
const anchor = (id) => ({ type: 'noteRef', attrs: { id, kind: 'footnote' } });
const side = (width) => ({ type: 'image', attrs: { src: PNG, width, height: 150, wrap: 'left', align: 'left' } });
const plain = (n) => Array.from({ length: n }, (_, i) => p(`line${i}`));
const picture = { type: 'image', attrs: { src: PNG, width: 300, height: 1500 } };

export async function longBlocks(browser, port, check, pageErrors) {
  const land = [{ orientation: 'landscape' }];
  const narrow = [{ margins: { top: 0.7, bottom: 0.7, left: 2, right: 2 } }];
  const long = words(2600);
  // Pages, and the px a section's text keeps from its sheets' top and bottom (2 cm unless said).
  for (const [name, content, pages, sections, edge = 75] of [
    ['a paragraph below a page break of its own', [p('first'), p(long, { breakBefore: 'page' })], 4],
    ['a paragraph opening a landscape section', [p('first'), p(long, opens)], 4, land],
    ['a later paragraph of a landscape section', [p('first'), p('x', opens), p(long)], 4, land],
    ['a paragraph in a section of narrow margins', [p('first'), p('x', opens), p(long)], 4, narrow, 26],
    ['a table row in a section of narrow margins', [p('first'), p('x', opens), row([p(words(1300))])], 4, narrow, 26],
    ['a table row below a page break of its own', [p('first'), { ...row(Array.from({ length: 60 }, (_, i) => p(`c${i}`))), attrs: { breakBefore: 'page' } }], 3],
    ['a paragraph with notes on its later pages', [p([t(words(1000)), anchor('a'), t(words(500)), anchor('b'), t(words(1100))]),
      { type: 'noteSection', content: ['a', 'b'].map((id) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [t(words(60))] })) }], 4],
    ['a paragraph starting with a picture taller than the page', [p('first'), p([picture, t(` ${words(900)}`)]), p('end')], 4],
    ['a heading of several pages', [p('first'), { type: 'heading', attrs: { level: 6 }, content: [t(long)] }], 4],
    ['a paragraph whose text wraps a frame', [p('first'), p([side(150), t(long)])], 4],
    // The page ends beside the frame: the lines carried over run at full width.
    ['a paragraph whose page ends beside a frame', [...plain(44), p([side(170), t(words(144))]), ...plain(60), p('end')], 3],
    ['a frame over the page end, taken along by its line', [...plain(30), p([side(150), t(words(330)), side(150), t(long)])], 4],
  ]) {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    collectErrors(page, pageErrors, `${name}: `);
    await page.addInitScript(([d, s]) => {
      localStorage.setItem('edentext-doc', d);
      localStorage.setItem('edentext-page-margins', '{"top":2,"bottom":2,"left":2,"right":2}');
      if (s) localStorage.setItem('edentext-hf-sections', s);
    }, [JSON.stringify({ type: 'doc', content }), sections && JSON.stringify(sections)]);
    try {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await settle(page, true, 60_000, 1000);
      const got = await page.evaluate((edge) => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
        const root = document.querySelector('.tiptap-host .tiptap');
        const noteTop = [...root.querySelectorAll('.note')].map((n) => n.getBoundingClientRect().top);
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        // The free height below each sheet's last line, down to the text area's end.
        const free = sheets.map((s) => s.height);
        let outside = 0, first = 0;
        while (walk.nextNode()) {
          if (walk.currentNode.parentElement.closest('.note, [data-page-break-spacer]')) continue;
          range.selectNodeContents(walk.currentNode);
          for (const r of range.getClientRects()) {
            if (r.width < 1) continue;
            const i = sheets.findIndex((s) => r.top >= s.top + (sheets.indexOf(s) ? edge : 0) - 3 && r.bottom <= s.bottom - (sheets.indexOf(s) ? edge : 0) + 3);
            if (i < 0 || noteTop.some((n) => n < sheets[i].bottom && n > sheets[i].top && r.bottom > n + 2)) outside++;
            else if (!i) first++;
            if (i >= 0) free[i] = Math.min(free[i], sheets[i].bottom - edge - r.bottom);
          }
        }
        return { pages: sheets.length, first, outside, free: free.slice(1, -1).map(Math.round) };
      }, edge);
      const filled = /notes|picture|over the page end/.test(name) || got.free.every((f) => f < 45);
      const apart = !content[1].attrs?.breakBefore || got.first === 1;
      check(apart && got.pages === pages && got.outside === 0 && filled, `${name} fills its pages' text area and nothing else (${JSON.stringify(got)})`);
      if (/over the page end/.test(name)) {
        // The page ends once, right above the frame's line, and prints as many pages.
        const html = await vectorHtml(page), from = html.search(/<p[^>]*print-rest/);
        check(/print-foot-breaks[^>]*><\/div>$/.test(html.slice(0, from)) && /^<p[^>]*>[^<]{0,90}<span class="print-frame"/.test(html.slice(from)) && !/break-before: page[^<]*><\/span>/.test(html),
          `${name}, on the vector PDF's page too`);
        if (browser.browserType().name() === 'chromium') {
          await page.setContent(html, { waitUntil: 'load' });
          const printed = pdfPages(await page.pdf({ preferCSSPageSize: true })).length;
          check(printed === pages, `${name}, in as many printed pages (${printed})`);
        }
      }
    } finally {
      await context.close();
    }
  }
}

// Opens a document in a page of its own, `keys` in its storage.
async function opened(browser, port, pageErrors, name, content, keys = {}) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  collectErrors(page, pageErrors, `${name}: `);
  await page.addInitScript((k) => { for (const [key, v] of Object.entries(k)) localStorage.setItem(key, v); },
    { 'edentext-doc': JSON.stringify({ type: 'doc', content }), 'edentext-page-margins': '{"top":2,"bottom":2,"left":2,"right":2}', ...keys });
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await settle(page, true, 60_000, 1000);
  return { page, close: () => context.close() };
}

// A paragraph or list item opening with a frame: no line of it runs under the frame or past its
// page's text area, wherever on the page it stands, and the label stands with the first line.
export async function leadingFrames(browser, port, check, pageErrors) {
  const frame = (attrs, type = 'textBox') => ({ type, attrs: { width: 226.77, height: 56.69, wrap: 'topBottom', wrapDist: { top: 0, right: 0, bottom: 0.2, left: 0 }, wrapOffset: 0, paddingCm: 0, fixedHeight: true, ...attrs, ...(type === 'image' ? { src: PNG } : {}) }, ...(type === 'image' ? {} : { content: plain(2) }) });
  const block = (f, n = 40) => p([f, t(`after ${words(n)}`)], { widowControl: false });
  const list = (markerFormat, content, type = 'bulletList') => ({ type, attrs: { markerFormat }, content: [p([t('item')]), content].map((c) => ({ type: 'listItem', content: [c] })) });
  const kinds = [[null], [{ fontFamily: 'OpenSymbol' }], [{ fontSize: '20pt' }], [null, 'orderedList']];
  const lead = (n) => ({ type: 'paragraph', attrs: { breakBefore: 'page' }, content: Array.from({ length: n * 2 - 1 }, (_, i) => (i % 2 ? { type: 'hardBreak' } : t('lead'))) });
  const each = (fn) => kinds.flatMap(([format, type]) => ['textBox', 'image'].map((f) => list(format, fn(f), type)));
  const high = { height: 300, wrapOffsetY: 0.6 };
  for (const [name, content] of [
    ['a band', each((f) => block(frame({}, f)))],
    ['a band one line down', each((f) => block(frame({ wrapOffsetY: 0.6 }, f)))],
    ...['left', 'right'].map((wrap) => [`a frame beside its text (${wrap})`,
      kinds.flatMap(([format, type]) => [0, 0.9].map((wrapOffsetY) => list(format, block(frame({ wrap, wrapOffsetY }, format ? 'textBox' : 'image'), 60), type)))]),
    ['a band at the page end', Array.from({ length: 10 }, (_, i) => [lead(31 + (i >> 1)), i % 2 ? block(frame(high)) : list(kinds[1][0], block(frame(high)))]).flat()],
  ]) {
    const { page, close } = await opened(browser, port, pageErrors, name, content);
    try {
      const got = await page.evaluate(() => {
        const edge = 2 * 96 / 2.54, out = { blocks: 0, hidden: 0, outside: 0, label: 0 }, range = document.createRange();
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
        for (const f of document.querySelectorAll('.tiptap-host .tiptap :is(.textbox-node, .image-node)[data-wrap]')) {
          const el = f.parentElement, box = f.getBoundingClientRect(), after = [...el.childNodes].filter((n) => n.nodeType === 3);
          const rects = after.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()].filter((r) => r.width > 1); });
          out.blocks++;
          if (rects.some((r) => Math.min(r.right, box.right) - Math.max(r.left, box.left) > 3 && Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) > 3)) out.hidden++;
          if (rects.some((r) => !sheets.some((s) => r.top >= s.top + edge - 3 && r.bottom <= s.bottom - edge + 3))) out.outside++;
          const label = getComputedStyle(el, '::before');
          if (label.position === 'absolute' && Math.abs(el.getBoundingClientRect().top + parseFloat(label.top) - rects[0].top) > 14) out.label++;
          if (label.position !== 'absolute' && el.closest('li') && f.dataset.wrap === 'topBottom') out.label++;
        }
        return out;
      });
      check(got.blocks >= 8 && !got.hidden && !got.outside && !got.label, `${name} opening a block hides no line, keeps all on the page and its label with the text (${JSON.stringify(got)})`);
    } finally {
      await close();
    }
  }
}

// A page's running title names the last heading begun on it, at opening and after an edit below a
// paragraph split over the page end; a title as tall as this one also sets the page's text area,
// so one read wrong would lay the pages out again with every edit.
export async function runningTitles(browser, port, check, pageErrors) {
  const heading = (text) => ({ type: 'heading', attrs: { level: 1 }, content: [t(text)] });
  const footer = { type: 'doc', content: [1, 2, 3, 4].map(() => p([{ type: 'chapterField', attrs: { level: 1 } }])) };
  const { page, close } = await opened(browser, port, pageErrors, 'running titles',
    [heading('short'), ...plain(38), p(words(250)), heading(`long ${words(150)}`), ...plain(60)], { 'edentext-footer': JSON.stringify(footer) });
  try {
    const got = await page.evaluate(async () => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      const split = () => ed.view.dom.querySelector('p > [data-page-break-spacer]')?.offsetTop;
      const title = () => document.querySelector('.hf-layer .hf-footer').textContent.slice(0, 5);
      const out = { titles: [title()], ends: [split()], passes: [] };
      let count = 0, at = 0;
      ed.on('transaction', ({ transaction }) => { if (Object.keys(transaction.meta).some((k) => k.startsWith('pageBreaks'))) count++; });
      ed.state.doc.forEach((node, pos) => { if (node.type.name === 'heading') at = pos + node.nodeSize; });
      for (let i = 0; i < 4; i++) {
        count = 0;
        ed.view.dispatch(i % 2 ? ed.state.tr.delete(at, at + 3) : ed.state.tr.insert(at, ed.schema.nodes.paragraph.create(null, ed.schema.text('x'))));
        await new Promise((r) => setTimeout(r, 1200));
        out.titles.push(title());
        out.ends.push(split());
        out.passes.push(count);
      }
      return out;
    });
    check(got.titles.every((n) => n === 'short') && got.ends[0] > 0 && new Set(got.ends).size === 1 && got.passes.every((n) => n === 1),
      `the page before a long heading keeps its own running title and its end through edits, one pass each (${JSON.stringify(got)})`);
  } finally {
    await close();
  }
}

// A chapter's name behind a right tab stop stays on the line it fits; and a heading opening a page
// whose section has a bigger top margin than the document names that page's header.
export async function chapterNames(browser, port, check, pageErrors) {
  const heading = (text, attrs = {}) => ({ type: 'heading', attrs: { level: 1, ...attrs }, content: [t(text)] });
  const field = { type: 'chapterField', attrs: { level: 1 } }, zone = (...content) => ({ type: 'doc', content });
  const header = zone(p([field])), footer = zone(p([t('1\t\t'), field, t('\t ')], { tabStops: '8.5c;17r' }));
  const { page, close } = await opened(browser, port, pageErrors, 'chapter names',
    [heading('Genesis 1'), ...plain(3), heading('Exodus 20', { breakBefore: 'page', sectionBreak: true }), ...plain(3)], {
      'edentext-header': JSON.stringify(header), 'edentext-footer': JSON.stringify(footer),
      'edentext-hf-sections': JSON.stringify([{ header, footer, margins: { top: 6, bottom: 2, left: 2, right: 2 } }]),
    });
  try {
    const got = await page.evaluate(() => {
      const zones = (kind) => [...document.querySelectorAll(`.hf-layer .${kind}`)];
      return { heads: zones('hf-header').map((z) => z.textContent.trim()),
        lines: zones('hf-footer').map((z) => new Set([...z.querySelector('[data-page-field]').getClientRects()].map((r) => Math.round(r.top))).size) };
    });
    check(got.heads.join() === 'Genesis 1,Exodus 20' && got.lines.join() === '1,1',
      `a chapter's name stays on its tab's line, and a heading below a bigger margin opens its page (${JSON.stringify(got)})`);
  } finally {
    await close();
  }
}

// A header's or footer's line with a page number and text of other looks: the vector PDF prints each
// run in its own look at the place the page has it, the number right and read once on every page.
export async function mixedZoneLooks(browser, port, check, pageErrors) {
  const style = (attrs) => ({ type: 'textStyle', attrs }), run = (text, ...marks) => ({ type: 'text', text, marks });
  const num = (...marks) => ({ type: 'pageNumber', marks }), all = (...marks) => ({ type: 'pageCount', marks });
  const small = style({ fontSize: '8pt' }), big = style({ fontSize: '16pt' }), red = style({ color: '#c00000' }), lit = { type: 'highlight', attrs: { color: '#ffff00' } }, bold = { type: 'bold' };
  const zone = (...content) => JSON.stringify({ type: 'doc', content }), right = { textAlign: 'right' };
  const stored = {
    'edentext-header': zone(p([run('Page ', small), num(big), run(' of ', small), all(small), t(' gj')], right), p([run('Part ', red, bold), num(), run(' fj', { type: 'italic' })], { textAlign: 'center' }), p([t('Lit '), num(lit), t(' end')])),
    'edentext-footer': zone(p([run('Left', bold), t('\t'), run('S. ', small), num(bold)], { tabStops: '17r' }), p([run('Page ', bold), num()], { dir: 'rtl' })),
  };
  const { page, close } = await opened(browser, port, pageErrors, 'mixed zone looks', Array.from({ length: 11 }, (_, i) => p(`body${i}`, i ? { breakBefore: 'page' } : {})), stored);
  try {
    // Each run's first letter (pt from its sheet's corner), and how many letters a page's zones have.
    const live = await page.evaluate(() => [...document.querySelectorAll('.page-sheet')].map((s) => {
      const b = s.getBoundingClientRect(), k = b.width / 595.3, range = document.createRange(), at = [];
      let letters = 0;
      for (const z of document.querySelectorAll('.hf-layer .hf-zone')) {
        const r = z.getBoundingClientRect();
        if (r.top < b.top || r.bottom > b.bottom) continue;
        for (let n, w = document.createTreeWalker(z, NodeFilter.SHOW_TEXT); (n = w.nextNode());) {
          letters += n.data.replace(/\s/g, '').length;
          const i = n.data.search(/\S/);
          if (i < 0) continue;
          range.setStart(n, i); range.setEnd(n, i + 1);
          const c = range.getBoundingClientRect();
          at.push({ ch: n.data[i], x: (c.left - b.left) / k, top: (c.top - b.top) / k, bottom: (c.bottom - b.top) / k });
        }
      }
      return { letters, at };
    }));
    const html = await vectorHtml(page);
    check(live.length === 11 && live.every((l) => l.at.length > 12), `a header and footer of several looks are on every page (${live.map((l) => l.at.length)})`);
    if (browser.browserType().name() !== 'chromium') return;
    const sheet = await browser.newPage();
    await sheet.setContent(html, { waitUntil: 'load' });
    const pages = pdfPages(await sheet.pdf({ preferCSSPageSize: true }));
    await sheet.close();
    const off = live.flatMap(({ at, letters }, i) => {
      const runs = (pages[i]?.runs ?? []).filter((r) => r.y > 0 && r.y < pages[i].h).flatMap((r) => (r.text.trim() ? [{ ...r, text: r.text.trimStart(), lead: r.text !== r.text.trimStart() }] : []));
      const count = runs.map((r) => r.text.replace(/\s/g, '')).join('').replace(`body${i}`, '').length;
      // A picture's run starts with its blank, as wide as one at most.
      const lost = at.filter((a) => !runs.some((r) => r.text[0] === a.ch && a.x - r.x > -1 && a.x - r.x < (r.lead ? 5 : 1) && r.y > a.top && r.y < a.bottom));
      return [...lost.map((a) => `${i + 1}:${a.ch} ${a.x.toFixed(0)},${a.top.toFixed(0)}`), ...(count === letters ? [] : [`${i + 1}: ${count} of ${letters} letters`])];
    });
    check(pages.length === 11 && !off.length, `the vector PDF prints a zone's line of several looks as the page shows it (off ${off.length}: ${off.slice(0, 6).join(' | ')})`);
    check(pages.every(({ paints }) => /\b1 1 0 (rg|RG)\b/.test(paints) && /\s0?\.75\d* 0 0 rg\b/.test(paints)), 'its highlight and its colour too');
  } finally {
    await close();
  }
}

// A heading at a page's foot whose title makes that page's footer grow until it has no room there:
// it stands on the next page, no text under the footer, one pass an edit; and after any edit the
// pages are those a fresh start gives, so none keeps room its footer no longer takes.
export async function titleAtPageFoot(browser, port, check, pageErrors) {
  const heading = (text) => ({ type: 'heading', attrs: { level: 1 }, content: [t(text)] });
  const footer = { type: 'doc', content: [1, 2, 3].map(() => p([{ type: 'chapterField', attrs: { level: 1 } }])) };
  const content = [heading('short'), ...plain(141), heading(`long ${words(25)}`), ...plain(4), heading('next'), ...plain(150)];
  const { page, close } = await opened(browser, port, pageErrors, 'title at a page foot', content, { 'edentext-footer': JSON.stringify(footer) });
  // The page each heading stands on, how many blocks each page holds, and how far text runs
  // under a footer or a footer past its sheet.
  const layout = () => page.evaluate(() => {
    const root = document.querySelector('.tiptap-host .tiptap'), rect = (e) => e.getBoundingClientRect();
    const sheets = [...document.querySelectorAll('.page-sheet')].map(rect);
    const blocks = [...root.querySelectorAll(':scope > p, :scope > h1')];
    const pageOf = (b) => sheets.filter((s) => rect(b).top + 1 >= s.top).length;
    let over = 0;
    for (const f of document.querySelectorAll('.hf-layer .hf-footer .tiptap')) {
      const { top } = rect(f), sheet = sheets.find((s) => top > s.top && top < s.bottom);
      for (const b of blocks) if (rect(b).top < top && rect(b).bottom > top) over = Math.max(over, rect(b).bottom - top);
      for (const el of f.querySelectorAll('[data-page-field]')) over = Math.max(over, rect(el).right - sheet.right);
    }
    const held = {};
    for (const b of blocks) held[pageOf(b)] = (held[pageOf(b)] ?? 0) + 1;
    return { heads: blocks.filter((b) => b.tagName === 'H1').map(pageOf).join(), blocks: Object.values(held).join(), over: Math.round(over) };
  });
  const edit = async (fn, wait = 1200) => {
    const passes = await page.evaluate(async ([code, ms]) => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      const at = [];
      ed.state.doc.forEach((node, pos) => { if (node.type.name === 'heading') at.push([pos, pos + node.nodeSize]); });
      let count = 0;
      const seen = ({ transaction }) => { if (Object.keys(transaction.meta).some((k) => k.startsWith('pageBreaks'))) count++; };
      ed.on('transaction', seen);
      new Function('ed', 'at', code)(ed, at);
      await new Promise((r) => setTimeout(r, ms));
      ed.off('transaction', seen);
      return count;
    }, [fn, wait]);
    await settle(page, true, 30_000, 800);
    return passes;
  };
  try {
    const first = await layout();
    check(first.heads === '1,4,4' && first.over <= 1, `a heading whose title grows the footer over it opens the next page, no text under a footer (${JSON.stringify(first)})`);
    // The pass that checks a typed letter comes in the pause after it.
    const typed = [await edit('ed.view.dispatch(ed.state.tr.insertText("x", 12))', 2500), await edit('ed.view.dispatch(ed.state.tr.delete(12, 13))', 2500)];
    check(typed.every((n) => n === 1), `typing elsewhere lays the pages out once (${typed.join()} passes)`);
    const line = "ed.schema.nodes.paragraph.create(null, ed.schema.text('more'))";
    for (const [name, code] of [
      ['lines above it that leave it no room anyway', `ed.view.dispatch(ed.state.tr.insert(at[1][0], [${line}, ${line}, ${line}]))`],
      ['taking them away', 'ed.commands.undo()'],
      ['a shorter title', 'ed.view.dispatch(ed.state.tr.delete(at[1][0] + 5, at[1][1] - 1))'],
      ['its old title', 'ed.commands.undo()'],
      ['taking the heading away', 'ed.view.dispatch(ed.state.tr.delete(at[1][0], at[1][1]))'],
      ['bringing it back', 'ed.commands.undo()'],
    ]) {
      await edit(code);
      const edited = await layout();
      await page.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; window.__was = ed.getJSON(); });
      const fresh = await opened(browser, port, pageErrors, `title at a page foot, ${name}`, (await page.evaluate(() => window.__was)).content, { 'edentext-footer': JSON.stringify(footer) });
      const again = await fresh.page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect().top), held = {};
        for (const b of document.querySelectorAll('.tiptap-host .tiptap > p, .tiptap-host .tiptap > h1')) {
          const n = sheets.filter((s) => b.getBoundingClientRect().top + 1 >= s).length;
          held[n] = (held[n] ?? 0) + 1;
        }
        return Object.values(held).join();
      });
      await fresh.close();
      check(edited.over <= 1 && edited.blocks === again, `${name} gives the pages of a fresh start (${JSON.stringify(edited)}, fresh ${again})`);
    }
  } finally {
    await close();
  }
}

// A frame taller than a page is cut at the end of its text area and what follows opens the next
// page; a box over the text that would run off its sheet moves up.
export async function belowFrames(browser, port, check, pageErrors) {
  const box = (height) => ({ type: 'textBox', attrs: { width: 640, height, wrap: 'topBottom', align: 'left' }, content: plain(20) });
  const frame = (height) => p([box(height)]);
  const heading = { type: 'heading', attrs: { level: 2 }, content: [t('after')] };
  const diamond = { type: 'textBox', attrs: { width: 144, height: 96, wrap: 'inline', shapeKind: 'diamond', paddingCm: 0.15 }, content: plain(26) };
  const over = { type: 'textBox', attrs: { width: 300, height: 60, wrap: 'through' }, content: plain(30) };
  const tall = { type: 'textBox', attrs: { width: 400, height: 60, wrap: 'inline' }, content: plain(80) };
  // `page`: the sheet what follows the frame stands on, its line at `top` px of it.
  for (const [name, content, page_, top = 78, keys] of [
    ['a heading below a frame longer than a page', [...plain(4), frame(1500), heading, ...plain(3)], 3],
    ['a paragraph below a frame longer than a page', [...plain(4), frame(1500), p(`after ${words(60)}`), ...plain(3)], 3],
    ["the text of the long frame's own paragraph", [...plain(4), p([box(1500), t(`after ${words(500)}`)]), p('end')], 3],
    ['a paragraph below a box whose text is longer than a page', [...plain(4), p([tall]), p('after')], 3],
    ['a paragraph below a picture longer than a page', [...plain(4), p([{ type: 'image', attrs: { src: PNG, width: 300, height: 1500 } }]), p('after')], 3],
    // It grows in steps, each as its text area shrinks: the last one counts.
    ['a paragraph below a shape grown by its text', [...plain(4), p([diamond]), p('after')], 3],
    ['the anchor of a box over the text that would run off the sheet', [...plain(40), p([over, t('after')])], 1, false],
    ["what follows a band box alone in its paragraph, below that paragraph's own line", [...plain(1), frame(300), heading], 1, 508],
    ['what follows a band box that leaves no room for that line', [...plain(1), frame(945), heading], 2],
    // The first page has no header, so its text area is longer than the other pages'.
    ["a heading below a frame as tall as the section's first page", [frame(950), heading, ...plain(3)], 2, 157, {
      'edentext-hf-different-first': 'true', 'edentext-header': JSON.stringify({ type: 'doc', content: plain(6) }) }],
  ]) {
    const { page, close } = await opened(browser, port, pageErrors, name, content, keys);
    try {
      const got = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
        const root = document.querySelector('.tiptap-host .tiptap');
        const range = document.createRange();
        range.selectNodeContents([...root.querySelectorAll('p, h2')].filter((b) => !b.closest('.textbox-node') && b.textContent.includes('after')).at(-1));
        const f = root.querySelector('.textbox-node, .image-node'), box = f.getBoundingClientRect();
        const line = [...range.getClientRects()].find((r) => r.width > 1 && r.height < 60 && !(r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && f.dataset.wrap !== 'through'));
        const on = (r) => sheets.findIndex((s) => r.top >= s.top - 1 && r.bottom <= s.bottom + 1) + 1;
        const cut = f.matches('.image-node') || getComputedStyle(f.querySelector('.textbox-content')).overflowY !== 'visible'
          || f.querySelector('.textbox-content').scrollHeight <= box.height + 1;
        return { pages: sheets.length, sheet: on(line), top: Math.round(line.top - sheets[on(line) - 1]?.top), frame: on(box), cut };
      });
      check(got.pages === page_ && got.sheet === page_ && got.frame > 0 && got.cut && (!top || Math.abs(got.top - top) < 12),
        `${name} ${top ? 'opens the next page' : 'keeps it on the page'}, no frame past its sheet (${JSON.stringify(got)})`);
      if (content.some((b) => b.content?.[0] === tall)) {
        // The box scrolls along with the caret; left, it shows its beginning again, as it prints.
        const scrolled = () => page.evaluate(() => Math.round(document.querySelector('.tiptap-host .textbox-content').scrollTop));
        const caret = (inside) => page.evaluate((inside) => {
          const { editor } = document.querySelector('.tiptap-host .tiptap');
          let end = 1;
          if (inside) editor.state.doc.descendants((n, pos) => { if (n.type.name === 'textBox') end = pos + n.nodeSize - 2; });
          editor.chain().focus().setTextSelection(end).scrollIntoView().run();
        }, inside);
        await caret(true);
        await page.keyboard.type('x');
        const below = await scrolled();
        await caret(false);
        check(below > 100 && await scrolled() === 0, `a cut box follows the caret and shows its beginning once left (${below} px, then ${await scrolled()})`);
      }
    } finally {
      await close();
    }
  }
  // A cross-reference that wraps leaves its paragraph no line end to break at, so it moves on
  // whole and the heading above it goes along, wherever on the page they stand.
  const { page, close } = await opened(browser, port, pageErrors, 'heading above a wrapped reference', plain(3));
  try {
    const apart = [];
    for (let n = 42; n <= 52; n++) {
      await page.evaluate((content) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content }), [p([{ ...t(words(12)), marks: [{ type: 'bookmark', attrs: { name: 'far' } }] }]), ...plain(n), heading,
        { type: 'paragraph', attrs: { widowControl: false }, content: [t(`${words(8)} `), { type: 'crossRef', attrs: { name: 'far', kind: 'bookmark', format: 'text', text: words(12) } }, t(' end')] }]);
      await settle(page, true, 60_000, 300);
      const on = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
        const head = document.querySelector('.tiptap-host .tiptap h2'), ref = document.querySelector('.tiptap-host .tiptap .cross-ref');
        const top = (r) => sheets.findIndex((s) => r.top >= s.top - 1 && r.top <= s.bottom) + 1;
        return { head: top(head.getBoundingClientRect()), next: top(ref.getClientRects()[0]), lines: ref.getClientRects().length };
      });
      if (on.head !== on.next || on.lines < 2) apart.push([n, on]);
    }
    check(!apart.length, `a heading stays with a paragraph whose reference wraps (${JSON.stringify(apart)})`);
  } finally {
    await close();
  }
}

// Two frames above and below the text, put side by side, each stand at their own place, and no line
// stands in the rows they take, an empty one neither; two that would cover each other keep apart.
export async function bandsBeside(browser, port, check, pageErrors) {
  const cm = 96 / 2.54, page = { wrapFromPage: true };
  const box = (x, y, w, h, own = page) => ({ type: 'textBox', attrs: { width: w * cm, height: h * cm, wrap: 'topBottom', wrapOffset: x, wrapOffsetY: y, ...own }, content: [p('box')] });
  const blank = (n) => Array.from({ length: n }, () => p()), dist = { top: 0.2, bottom: 0.2, left: 0, right: 0 };
  // `tops`: where the frames stand, in cm from the sheet; the text begins at 2 cm. `gap`: kept above them.
  for (const [name, content, tops, gap = 0] of [
    ['one alone', [p([box(0, 4.5, 8, 2), t('one')]), ...blank(8), p('end')], [4.5]],
    // The fifth line ends at 4.43 cm: clear of the frame, not of its distance from the text.
    ['a distance above, from the page', [p([box(0, 4.5, 8, 2, { ...page, wrapDist: dist }), t('one')]), ...blank(8), p('end')], [4.5], 0.2],
    ['a distance above, from the paragraph', [p([box(0, 2.5, 8, 2, { wrapDist: dist }), t(words(300))])], [4.5], 0.2],
    ['from the page', [p([box(0, 4.5, 8, 3), box(10, 4.5, 6, 2), t(words(300))])], [4.5, 4.5]],
    ['the second lower and longer', [p([box(0, 4.5, 8, 2), box(10, 5.5, 6, 3), t('one')]), ...blank(8), p('end')], [4.5, 5.5]],
    ['the second higher', [p([box(0, 5.5, 8, 2), box(10, 4.5, 6, 2), t('one')]), ...blank(8), p('end')], [5.5, 4.5]],
    ['from the paragraph', [p([box(0, 2, 8, 3, {}), box(10, 2, 6, 2, {}), t(words(300))])], [4, 4]],
    ['in two paragraphs', [p([box(0, 4.5, 8, 3), t('one')]), p([box(10, 4.5, 6, 2), t(words(300))])], [4.5, 4.5]],
    ['covering each other', [p([box(0, 4.5, 8, 3), box(5, 5, 6, 2), t('one')]), p('end')], [4.5, 7.5]],
  ]) {
    const { page: tab, close } = await opened(browser, port, pageErrors, `bands ${name}`, content);
    try {
      const got = await tab.evaluate(([px, gap]) => {
        const host = document.querySelector('.tiptap-host .tiptap'), sheet = document.querySelector('.page-sheet').getBoundingClientRect();
        const frames = [...host.querySelectorAll('.textbox-rotor')].map((f) => f.getBoundingClientRect()), lines = [];
        for (const block of host.querySelectorAll(':scope > p')) {
          for (const n of block.childNodes) {
            if (n.nodeType !== 3 && !n.matches('br:last-child')) continue;
            const r = document.createRange();
            r.selectNode(n);
            lines.push(...(n.nodeType === 3 ? r.getClientRects() : [n.getBoundingClientRect()]));
          }
        }
        return { tops: frames.map((f) => Math.round(((f.top - sheet.top) / px) * 20) / 20), lines: lines.length,
          inside: lines.filter((l) => frames.some((f) => (gap ? l.bottom - 1 : (l.top + l.bottom) / 2) > f.top - gap * px && (l.top + l.bottom) / 2 < f.bottom)).length };
      }, [cm, gap]);
      check(got.lines > 1 && !got.inside && got.tops.every((y, i) => Math.abs(y - tops[i]) < 0.06), `bands side by side, ${name}: each at its place, no line beside them (${JSON.stringify(got)})`);
    } finally {
      await close();
    }
  }
}

// A frame the text wraps round stands its offset below its paragraph's top whatever the line
// spacing, two of them each at their own.
export async function spacedAnchors(browser, port, check, pageErrors) {
  const cm = 96 / 2.54, want = [], content = [];
  const box = (wrap, y) => ({ type: 'textBox', attrs: { width: 4 * cm, height: 2 * cm, wrap, wrapOffsetY: y }, content: [p('box')] });
  for (const lineHeight of ['1', '1.5', '2', '24pt', 'min:24pt']) for (const frames of [[['topBottom', 1.5]], [['left', 1.5]], [['topBottom', 1], ['topBottom', 5]]]) {
    content.push({ type: 'paragraph', attrs: { lineHeight, breakBefore: content.length ? 'page' : null }, content: [...frames.map((f) => box(...f)), t(words(60))] });
    for (const [wrap, y] of frames) want.push([lineHeight, wrap, y]);
  }
  // A header's frame counted from the page keeps its own place.
  const header = [p('Line'), p([{ ...box('left', 1), attrs: { width: 4 * cm, height: 0.5 * cm, wrap: 'left', wrapFromPage: true, wrapOffset: 2, wrapOffsetY: 1 } }])];
  const { page, close } = await opened(browser, port, pageErrors, 'frames of spaced paragraphs', content, { 'edentext-header': JSON.stringify({ type: 'doc', content: header }) });
  try {
    // Each paragraph opens its page, whose text begins where the first, single spaced, does.
    const got = await page.evaluate((cm) => {
      const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
      const lead = document.querySelector('.tiptap-host .tiptap > p').getBoundingClientRect().top - sheets[0].top;
      return [...document.querySelectorAll('.tiptap-host .tiptap .textbox-rotor')].map((f) => {
        const r = f.getBoundingClientRect(), s = sheets.find((s) => r.top >= s.top && r.top < s.bottom);
        return (r.top - s.top - lead) / cm;
      });
    }, cm);
    const off = want.flatMap((w, i) => (Math.abs(got[i] - w[2]) < 0.04 ? [] : [`${w.join(' ')}: ${got[i]?.toFixed(2)}`]));
    const inHeader = await page.evaluate((cm) => {
      const zone = [...document.querySelectorAll('.hf-zone:not(.hf-measure, .hf-measure *) .textbox-rotor')].find((f) => f.offsetHeight);
      return zone && (zone.getBoundingClientRect().top - document.querySelector('.page-sheet').getBoundingClientRect().top) / cm;
    }, cm);
    if (!(Math.abs(inHeader - 1) < 0.06)) off.push(`header: ${inHeader?.toFixed(2)}`);
    check(got.length === want.length && !off.length, `a frame stands its offset below the top of a spaced paragraph (${off.join(', ') || 'all'})`);
    // So it does on the vector PDF's page, against its paragraph's place before the lines' shift.
    await page.setContent(`${await vectorHtml(page)}<style>.tiptap > p { display: flow-root; }</style>`, { waitUntil: 'load' });
    const printed = await page.evaluate((cm) => [...document.querySelectorAll('.tiptap .print-frame')].map((f) => {
      const block = f.closest('p');
      return (f.getBoundingClientRect().top - block.getBoundingClientRect().top + (parseFloat(getComputedStyle(block).top) || 0)) / cm;
    }), cm);
    const moved = want.flatMap((w, i) => (Math.abs(printed[i] - w[2]) < 0.04 ? [] : [`${w.join(' ')}: ${printed[i]?.toFixed(2)}`]));
    check(printed.length === want.length && !moved.length, `the vector PDF's page too (${moved.join(', ') || 'all'})`);
  } finally {
    await close();
  }
}

// A side frame over a band and reaching below it, or all below it, stands at its offset, on any side and at any x,
// and hides no line: not below the band, in the next paragraph, or after an edit.
export async function sidesOverBand(browser, port, check, pageErrors) {
  const cm = 96 / 2.54;
  const box = ([wrap, y, wrapOffset = null, height = 2]) => ({ type: 'textBox', attrs: { width: 4 * cm, height: height * cm, wrap, wrapOffsetY: y, wrapOffset }, content: [p(`${wrap} ${y}`)] });
  const rows = [
    [['left', 1]], [['left', 1, 0]], [['left', 1, 3]], [['right', 1]], [['right', 1, 9]],
    [['left', 0, 3, 4]], [['right', 0, null, 4]], [['left', 1, 1], ['right', 1.5, 9]], [['left', 1, 0], ['left', 1, 6]],
    [['left', 4, 3]], [['right', 2.5, 9]],
  ];
  const content = rows.flatMap((row, i) => [5, 150].flatMap((n) => [{
    type: 'paragraph', attrs: { breakBefore: i || n > 5 ? 'page' : null }, content: [['topBottom', 0], ...row].map(box).concat(t(words(n))),
  }, p(words(60))]));
  const { page, close } = await opened(browser, port, pageErrors, 'side frames over a band', content);
  const faults = () => page.evaluate((cm) => {
    const root = document.querySelector('.tiptap-host .tiptap'), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
    const frames = [...root.querySelectorAll('.textbox-rotor')].map((f) => ({ name: f.textContent.trim(), r: f.getBoundingClientRect() }));
    const out = [], texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (const { name, r } of frames) {
      const n = sheets.findIndex((s) => r.top >= s.top && r.top < s.bottom), top = (r.top - sheets[n]?.top) / cm - 2;
      if (!(Math.abs(top - Number(name.split(' ')[1])) < 0.05)) out.push(`page ${n + 1} ${name}: ${top.toFixed(2)}`);
    }
    while (texts.nextNode()) {
      if (texts.currentNode.parentElement.closest('.textbox-rotor')) continue;
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      for (const l of range.getClientRects()) {
        const over = frames.find(({ r }) => Math.min(l.right, r.right) - Math.max(l.left, r.left) > 3 && Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top) > 3);
        if (over) out.push(`page ${sheets.findLastIndex((s) => s.top <= l.top) + 1} line under ${over.name}`);
      }
    }
    return [out.length, out.slice(0, 6).join(', ') || 'all'];
  }, cm);
  try {
    const first = await faults();
    check(first[0] === 0, `side frames over a band stand at their offsets and hide no line (${first[1]})`);
    await page.evaluate(() => { const { view } = document.querySelector('.tiptap-host .tiptap').editor; view.dispatch(view.state.tr.insertText('more ', view.state.doc.content.size - 1)); });
    await settle(page, true, 30_000, 1000);
    const then = await faults();
    check(then[0] === 0, `and still after an edit (${then[1]})`);
  } finally {
    await close();
  }
}

// Frames sharing a paragraph, or standing behind its text, each keep their own offset below its
// top: on short paragraphs, whose frames overlap before the pages are made, and when one is dragged.
export async function framesSharingParagraph(browser, port, check, pageErrors) {
  const cm = 96 / 2.54, text = t('some words ');
  const box = ([wrap, y, wrapOffset = null]) => ({ type: 'textBox', attrs: { width: 4 * cm, height: 2 * cm, wrap, wrapOffsetY: y, wrapOffset }, content: [p(`${wrap} ${y}`)] });
  const rows = [
    [['left', 1], ['right', 1.5]], [['right', 0], ['left', 1.5]], [['left', 1.5], ['left', 3]], [['right', 1.5], ['right', 1.5]],
    ['text', ['left', 2]], [['left', 1.5], 'text', ['right', 3]], ['text', ['right', 1.5], ['left', 0]],
    [['topBottom', 0], ['left', 3]], [['left', 3], ['topBottom', 0]], ['text', ['right', 0], ['topBottom', 3]],
    [['topBottom', 0], ['left', 1, 2]], [['topBottom', 0], ['left', 3.5], ['right', 4]], [['topBottom', 0.1], ['right', 0, 2]],
  ];
  const content = rows.map((row, i) => ({ type: 'paragraph', attrs: { breakBefore: i ? 'page' : null }, content: [...row.map((f) => (f === 'text' ? text : box(f))), t(words(5))] }));
  const { page, close } = await opened(browser, port, pageErrors, 'frames sharing a paragraph', [p('')]);
  // What each box says it wants against where it stands on its page, whose text begins at 2 cm.
  const places = () => page.evaluate((cm) => {
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
    return [...document.querySelectorAll('.tiptap-host .tiptap .textbox-rotor')].map((f) => {
      const r = f.getBoundingClientRect(), n = sheets.findIndex((s) => r.top >= s.top && r.top < s.bottom);
      return { page: n, name: f.textContent.trim(), top: (r.top - sheets[n]?.top) / cm - 2 };
    });
  }, cm);
  try {
    await page.evaluate((c) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: c }), content);
    await settle(page, true, 30_000, 1000);
    const got = await places();
    const off = got.filter((f) => !(Math.abs(f.top - Number(f.name.split(' ')[1])) < 0.05)).map((f) => `row ${f.page + 1} ${f.name}: ${f.top.toFixed(2)}`);
    check(got.length === rows.flat().filter((f) => f !== 'text').length && !off.length, `frames sharing a paragraph stand at their own offsets (${off.join(', ') || 'all'})`);

    const right = await page.locator('.tiptap-host .tiptap .textbox-rotor', { hasText: 'right 1.5' }).first().boundingBox();
    await page.mouse.move(right.x + 60, right.y + 1);
    await page.mouse.down();
    await page.mouse.move(right.x + 60, right.y + 1 + cm, { steps: 8 });
    await page.mouse.up();
    await settle(page, true, 30_000, 1000);
    const [left, moved] = (await places()).filter((f) => f.page === 0).sort((a, b) => a.name.localeCompare(b.name));
    check(Math.abs(left.top - 1) < 0.05 && Math.abs(moved.top - 2.5) < 0.2, `dragging one of two frames leaves the other (${left.top.toFixed(2)}, ${moved.top.toFixed(2)})`);

    // Under a band the two change their order in the paragraph as one is dragged lower than the other.
    const at = async (name) => (await page.locator('.tiptap-host .tiptap .textbox-rotor', { hasText: name }).first().boundingBox());
    await page.locator('.tiptap-host .tiptap .textbox-rotor', { hasText: 'left 3.5' }).first().scrollIntoViewIfNeeded();
    const was = [await at('left 3.5'), await at('right 4')];
    await page.mouse.move(was[0].x + 60, was[0].y + 1);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(was[0].x + 60, was[0].y + 1 + (i * 1.5 * cm) / 8); await page.waitForTimeout(40); }
    await page.mouse.up();
    await settle(page, true, 30_000, 1000);
    const now = [await at('left 3.5'), await at('right 4')];
    const by = now.map((b, i) => [b.x - was[i].x, b.y - was[i].y].map(Math.round));
    check(Math.abs(by[0][1] - 1.5 * cm) < 8 && !by[1][0] && !by[1][1], `a frame dragged past another under a band leaves it in place (${by.join(' | ')})`);

    // Dropped where another frame of the paragraph is, a frame is saved at the height it shows at.
    for (const pair of [[['topBottom', 1], ['left', 6]], [['topBottom', 1], ['right', 6]], [['left', 1], ['topBottom', 6]]]) {
      await page.evaluate((c) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: [c] }), p([...pair.map(box), t(words(20))]));
      await settle(page, true, 30_000, 1000);
      const name = pair[1].join(' ');
      await page.locator('.tiptap-host .tiptap .textbox-rotor', { hasText: pair[0].join(' ') }).first().scrollIntoViewIfNeeded();
      const from = await at(name);
      const saved = () => page.evaluate((n) => {
        let y = null;
        document.querySelector('.tiptap-host .tiptap').editor.state.doc.descendants((d) => { if (d.type.name === 'textBox' && d.textContent === n) y = d.attrs.wrapOffsetY; });
        return y;
      }, name);
      await page.mouse.move(from.x + 60, from.y + 1);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(from.x + 60, from.y + 1 - (i * 4.5 * cm) / 8); await page.waitForTimeout(40); }
      await page.mouse.up();
      await settle(page, true, 30_000, 1000);
      const y = await saved(), shown = (await places()).find((f) => f.name === name).top;
      await page.keyboard.press('ControlOrMeta+z');
      await settle(page, true, 30_000, 500);
      const back = await saved();
      check(y < 5 && Math.abs(y - shown) < 0.05 && back === 6, `a ${pair[1][0]} frame dropped on a ${pair[0][0]} one is saved where it shows, one undo step (${y}, ${shown.toFixed(2)}, ${back})`);
    }
  } finally {
    await close();
  }
}

// Two bands beside each other stay level where a frame hanging over from the block before pushes the
// first down, and no frame's margin comes back to a value a pass took from it (a rest of half a pixel).
export async function bandsBelowHangingFrame(browser, port, check, pageErrors) {
  const cm = 96 / 2.54;
  const box = (name, wrap, y, x, h) => ({ type: 'textBox', attrs: { width: 4 * cm, height: h * cm, wrap, wrapOffsetY: y, wrapOffset: x }, content: [p(name)] });
  const { page, close } = await opened(browser, port, pageErrors, 'bands below a hanging frame', [p('')]);
  const load = async (content) => {
    await page.evaluate((c) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: c }), content);
    await settle(page, true, 30_000, 1000);
  };
  try {
    await load([p([box('hanging', 'right', 0, 2, 3), t(words(4))]), p([box('first', 'topBottom', 0.1, 0, 4), box('second', 'topBottom', 0.1, 8, 4), t(words(40))])]);
    const top = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.tiptap-host .tiptap .textbox-rotor')].map((f) => [f.textContent.trim(), f.getBoundingClientRect()]).map(([n, r]) => [n, [r.top, r.bottom]])));
    check(top.first[0] >= top.hanging[1] - 1 && Math.abs(top.first[0] - top.second[0]) < 1.5, `two bands below a hanging frame stand level (${JSON.stringify(top)})`);

    await page.evaluate(() => {
      window.__margins = new Map();
      new MutationObserver((list) => {
        for (const { target: f } of list) {
          if (f.dataset?.restY == null) continue;
          const seen = window.__margins.get(f) ?? window.__margins.set(f, []).get(f);
          if (seen.at(-1) !== f.style.marginTop) seen.push(f.style.marginTop);
        }
      }).observe(document.querySelector('.tiptap-host .tiptap'), { subtree: true, attributes: true, attributeFilter: ['style'] });
    });
    await load(Array.from({ length: 30 }, (_, i) => p([box(`lead ${i}`, 'left', 2.6, 8.9, 3), t('some words in a line '.repeat(9)), box(`${i}`, 'right', 2.1 + i / 1000, null, 4), t(words(60))], { spaceAfter: i % 7 })));
    const back = await page.evaluate(() => [...window.__margins.values()].filter((m) => m.some((v, i) => m.indexOf(v) < i)).map((m) => m.join(' ')));
    check(!back.length, `each pass leaves a frame the offset it has (${back.slice(0, 3).join(', ') || 'all'})`);
  } finally {
    await close();
  }
}

// Text a box clips, at its fixed height or where its page ends, is marked at the edge on the
// screen and not in print; empty lines past the edge are no text; a header's box ends with its sheet.
export async function hiddenBoxText(browser, port, check, pageErrors) {
  const box = (content, attrs = {}) => p([{ type: 'textBox', attrs: { width: 300, height: 60, wrap: 'inline', ...attrs }, content }]);
  const fixed = { fixedHeight: true };
  const { page, close } = await opened(browser, port, pageErrors, 'hidden box text', [
    box(plain(80)), box(plain(20), fixed), box([...plain(2), ...Array.from({ length: 9 }, () => p())], fixed), box(plain(20)), ...plain(4),
  ], { 'edentext-header': JSON.stringify({ type: 'doc', content: [box(plain(80), { wrap: 'through' })] }) });
  try {
    const marks = (zone) => page.evaluate((zone) => {
      const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
      return [...document.querySelectorAll(zone ? '.hf-layer .hf-header .textbox-node' : '.tiptap-host .textbox-node')].map((b) => {
        const m = b.querySelector('.textbox-hidden-mark'), r = b.getBoundingClientRect();
        const on = sheets.some((s) => r.top >= s.top - 1 && r.bottom <= s.bottom + 1);
        return `${m && getComputedStyle(m).display !== 'none' && m.getAttribute('aria-label') ? 'marked' : 'plain'}${on ? '' : ' past its sheet'}`;
      });
    }, zone);
    const body = await marks(false), header = await marks(true);
    check(body.join() === 'marked,marked,plain,plain', `text clipped by a cut or a fixed box is marked, empty lines are not (${body})`);
    check(header.length > 1 && header.every((m) => m === 'marked'), `a header's box ends with every sheet and is marked (${header})`);
    await page.evaluate(() => {
      const { editor } = document.querySelector('.tiptap-host .tiptap');
      let at = 0, n = 0;
      editor.state.doc.descendants((node, pos) => { if (node.type.name === 'textBox' && ++n === 2) at = pos; });
      editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'fixedHeight', false));
    });
    await settle(page, true, 30_000, 800);
    const grown = await marks(false);
    check(grown[1] === 'plain', `a box that grows to its text loses the mark (${grown})`);
    check(!/textbox-hidden-mark"/.test(await vectorHtml(page)), 'the vector PDF has no mark');
    await page.emulateMedia({ media: 'print' });
    const printed = await marks(false);
    check(printed[0].startsWith('plain'), `no mark in print (${printed})`);
  } finally {
    await close();
  }
}

// A table row no page's columns hold together runs on in one column: every line on a sheet, in
// its text area, and the rows after it back in the columns; typed in and undone, the same.
export async function tallRowInColumns(browser, port, check, pageErrors) {
  const lines = (n, k) => Array.from({ length: n }, (_, i) => p(`${k}${i}`));
  const row = (...cells) => ({ type: 'tableRow', content: cells.map((content) => ({ type: 'tableCell', content })) });
  const content = [{ type: 'columns', attrs: { count: 3 }, content: [...plain(5),
    { type: 'table', content: [row(lines(200, 'tall'), lines(1, 'side')), row(lines(3, 'low'), lines(1, 'side'))] }] }, p('after')];
  const { page, close } = await opened(browser, port, pageErrors, 'row taller than its columns', content);
  const read = () => page.evaluate(() => {
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
    const range = document.createRange();
    let lost = 0;
    for (const b of document.querySelectorAll('.tiptap-host .tiptap p')) {
      range.selectNodeContents(b);
      const r = range.getClientRects()[0];
      const box = b.closest('.columns-node')?.getBoundingClientRect() ?? r;
      if (!sheets.some((s) => r.top >= s.top + 70 && r.bottom <= s.bottom - 70 && r.right <= s.right) || r.bottom > box.bottom + 2 || r.right > box.right + 2) lost++;
    }
    return { pages: sheets.length, lost };
  });
  try {
    const first = await read();
    check(first.lost === 0 && first.pages === 5, `a row taller than a page's columns shows every line in the text area (${JSON.stringify(first)})`);
    await page.locator('.tiptap-host .tiptap p', { hasText: /^tall120$/ }).click();
    await page.keyboard.type('x');
    await page.keyboard.press('ControlOrMeta+z');
    await settle(page, true, 60_000, 1000);
    const undone = await read();
    check(JSON.stringify(undone) === JSON.stringify(first), `typing in it and undoing leaves the same pages (${JSON.stringify(undone)})`);
  } finally {
    await close();
  }
}

// A row taller than a page that finds no room for a line where it would start: it opens the next
// page whole, no edge of it left behind, below body text and after a row that filled its columns.
export async function tallRowAtPageEnd(browser, port, check, pageErrors) {
  const row = (n, k) => ({ type: 'tableRow', content: [{ type: 'tableCell', content: Array.from({ length: n }, (_, i) => p(`${k}${i}`)) }] });
  const at = (page) => page.evaluate(() => {
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
    const tall = [...document.querySelectorAll('.tiptap-host .tiptap p')].find((e) => e.textContent === 'tall0'), row = tall.closest('tr').getBoundingClientRect();
    const on = (y) => sheets.findIndex((s) => y < s.bottom) + 1;
    return { row: on(row.top), line: on(tall.getBoundingClientRect().top), left: sheets[on(row.top) - 1].bottom - 75.6 - row.top };
  });
  let probe = await opened(browser, port, pageErrors, 'tall row at page end, probe', [...plain(5), { type: 'table', content: [row(120, 'tall')] }]);
  const [first, second] = await probe.page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > p')].slice(0, 2).map((e) => e.getBoundingClientRect().top));
  const left = (await at(probe.page)).left;
  await probe.close();
  const fill = 5 + Math.floor((left - 2) / (second - first));
  for (const [what, content] of [
    ['below body text', [...plain(fill), { type: 'table', content: [row(120, 'tall')] }]],
    ['in columns', [{ type: 'columns', attrs: { count: 2 }, content: [{ type: 'table', content: [row(20, 'first'), row(200, 'tall')] }] }, p('after')]],
  ]) {
    probe = await opened(browser, port, pageErrors, `tall row at page end, ${what}`, content);
    try {
      const got = await at(probe.page);
      check(got.row === 2 && got.line === 2, `a row taller than a page starts whole on the next one, ${what} (${JSON.stringify(got)})`);
    } finally {
      await probe.close();
    }
  }
}

// Rows taller than a page whose cells break at different heights: every line on a sheet, in its
// text area and above the page's notes, also those anchored in a later cell; edited, the same.
export async function tallRows(browser, port, check, pageErrors) {
  const filled = (from, count, attrs) => p(Array.from({ length: count }, (_, i) => `w${from + i}${'kaeimlowt'.slice(0, (i * 7) % 10)}`).join(' '), attrs);
  const table = (rows) => ({ type: 'table', content: rows.map((cells) => ({ type: 'tableRow', content: cells.map((content) => ({ type: 'tableCell', content })) })) });
  const wide = { lineHeight: 1.6 }, spaced = { spaceBefore: 5, spaceAfter: 8 };
  const uneven = [[3, 2], [4, 3], [5, 4], [3, 5], [4, 2], [5, 3], [3, 4], [4, 5], [5, 2], [3, 3], [4, 4], [5, 5]];
  const cell = (r, c, n, id, attrs = wide, step = 53) => Array.from({ length: n }, (_, i) => {
    const block = filled(r * 1000 + c * 500 + i * 80, 30 + ((r * 37 + c * step + i * 41) % 70), attrs);
    return id && i === 1 ? { ...block, content: [...block.content, anchor(id)] } : block;
  });
  const note = (id) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [t('a footnote of several lines '.repeat(12))] });
  for (const [name, content] of [
    ['uneven cells', [p('start'), table(uneven.map(([a, b], r) => [cell(r, 0, a + 1), cell(r, 1, b + 1)])), p('end')]],
    ['uneven cells of spaced paragraphs', [p('start'), table(uneven.map(([a, b], r) => [cell(r, 0, a + 2, '', spaced, 17), cell(r, 1, b + 2, '', spaced, 17)])), p('end')]],
    ['notes in the second cell', [p('start'), table(uneven.map(([a, b], r) => [cell(r, 0, a + 2), cell(r, 1, b, `n${r}`)])), p('end'),
      { type: 'noteSection', content: uneven.map((_, r) => note(`n${r}`)) }]],
  ]) {
    const { page, close } = await opened(browser, port, pageErrors, name, content);
    const read = () => page.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap');
      const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
      const notes = [...root.querySelectorAll('.note')].map((n) => n.getBoundingClientRect());
      const range = document.createRange();
      let [lost, covered] = [0, 0];
      const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        if (texts.currentNode.parentElement.closest('.note, [data-page-break-spacer]')) continue;
        range.selectNodeContents(texts.currentNode);
        for (const r of range.getClientRects()) {
          const on = sheets.find((s) => r.top >= s.top + 70 && r.bottom <= s.bottom - 70);
          if (!on) lost++;
          else if (notes.some((n) => n.top >= on.top && n.bottom <= on.bottom && r.bottom > n.top + 2)) covered++;
        }
      }
      return { pages: sheets.length, lost, covered };
    });
    try {
      const first = await read();
      check(first.lost === 0 && first.covered === 0, `rows taller than a page, ${name}: every line is in the text area (${JSON.stringify(first)})`);
      await page.locator('.tiptap-host .tiptap td p').nth(1).click();
      await page.keyboard.type('x');
      await page.keyboard.press('ControlOrMeta+z');
      await settle(page, true, 60_000, 1000);
      const undone = await read();
      check(JSON.stringify(undone) === JSON.stringify(first), `${name}: typing and undoing leaves the same pages (${JSON.stringify(undone)})`);
    } finally {
      await close();
    }
  }
}

export async function hyphenAtPageEnd(browser, port, check, pageErrors) {
  const long = 'internationalization characteristically misunderstandings telecommunications interchangeability responsibilities '.repeat(150);
  const keys = { 'edentext-hyphenation': 'true', 'edentext-doc-language': 'en-US' };
  for (const [name, content] of [
    ['a paragraph with a first-line indent', [p(long, { indentFirst: 1 })]],
    ['a paragraph with a hanging indent', [p(long, { indent: 2, indentFirst: -1 })]],
    ['a justified paragraph with a first-line indent', [p(long, { indentFirst: 1, textAlign: 'justify' })]],
    ['a paragraph beside a frame at the page end', [...plain(40), p([side(170), t(long)], { indentFirst: 1 }), p('end')]],
    ['a frame taken along by its line', [...plain(38), p([t(long.slice(0, 700)), side(150), t(long)], { indentFirst: 1 }), p('end')]],
  ]) {
    const { page, close } = await opened(browser, port, pageErrors, name, content, keys);
    try {
      const got = await page.evaluate(() => {
        const root = document.querySelector('.tiptap-host .tiptap');
        const probe = document.createElement('p');
        probe.style.cssText = 'position:absolute;width:60px;hyphens:auto';
        probe.textContent = 'internationalization';
        root.parentElement.append(probe);
        const drawn = probe.scrollWidth <= 70;
        probe.remove();
        const range = document.createRange();
        const hyphens = [...root.querySelectorAll('.pb-hyphen')].map((h) => {
          const walk = document.createTreeWalker(h.closest('p'), NodeFilter.SHOW_TEXT);
          let last = null;
          while (walk.nextNode()) if (h.compareDocumentPosition(walk.currentNode) & Node.DOCUMENT_POSITION_PRECEDING) last = walk.currentNode;
          range.setStart(last, last.length - 1);
          range.setEnd(last, last.length);
          const letter = range.getBoundingClientRect(), box = h.getBoundingClientRect();
          const size = parseFloat(getComputedStyle(h).fontSize);
          // The dash is all the box holds: a wider one draws it apart from its word.
          return [box.left - letter.right, box.width / size, parseFloat(getComputedStyle(h).textIndent) || 0].map((v) => +v.toFixed(2));
        });
        return { drawn, hyphens };
      });
      check(got.drawn ? got.hyphens.length > 0 && got.hyphens.every(([gap, width, indent]) => Math.abs(gap) < 1 && width < 0.5 && !indent) : !got.hyphens.length,
        `${name} draws the hyphen of a word over the page end at the word (${JSON.stringify(got)})`);
      if (/taken along/.test(name)) {
        const html = await vectorHtml(page);
        check(/\p{L}-<\/p><div class="print-foot/u.test(html) === got.drawn && !/--<\/p>|-<span style="[^"]*break-before/.test(html), `${name} keeps the hyphen on the vector PDF's page too`);
      }
    } finally {
      await close();
    }
  }
  const text = 'The internationalization of characteristically misunderstood telecommunications, interchangeability and the responsibilities of a manufacturer whose representatives overemphasize accountability in environmental sustainability reproduce extraordinary recommendations. ';
  const beside = (width, height) => ({ type: 'image', attrs: { src: PNG, width, height, wrap: 'left', align: 'left' } });
  const { page, close } = await opened(browser, port, pageErrors, 'layout passes', [p('')], keys);
  try {
    const passes = await page.evaluate(async (doc) => {
      const editor = document.querySelector('.tiptap-host .tiptap').editor;
      let n = 0;
      editor.on('transaction', ({ transaction }) => { if (Object.keys(transaction.meta).some((k) => k.startsWith('pageBreaks'))) n++; });
      editor.commands.setContent(doc);
      await new Promise((r) => setTimeout(r, 4000));
      return n;
    }, { type: 'doc', content: [...plain(37), p([beside(233, 150), t(text.repeat(2)), beside(253, 120), t(text.repeat(5))]), p([beside(233, 90), t(text.repeat(14))]), p('end')] });
    check(passes > 0 && passes <= 2, `hyphenated paragraphs beside pictures settle in two layout passes over a page end (${passes})`);
  } finally {
    await close();
  }
}

// A portrait screenshot goes in no taller than a page can hold with its line, nor wider than
// the text, on the caret's own paper: by Insert > Picture, pasted and dropped.
export async function insertedPictures(browser, port, check, pageErrors) {
  const text = words(400);
  for (const [name, content, block, max, store] of [
    ['on A4', [p('first'), p(text)], 1, [643, 971], {}],
    ['on A5', [p('first'), p(text)], 1, [408, 643], { 'edentext-page-format': 'A5' }],
    ['in a landscape section', [p('first'), p(text, opens)], 1, [971, 643], { 'edentext-hf-sections': '[{"orientation":"landscape"}]' }],
    ['in a heading', [p('first'), { type: 'heading', attrs: { level: 1 }, content: [] }], 1, [643, 971], {}],
  ]) {
    for (const way of name === 'on A4' ? ['insert', 'paste', 'drop'] : ['paste']) {
      const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
      const page = await context.newPage();
      collectErrors(page, pageErrors, `picture ${name}: `);
      await page.addInitScript((kept) => { for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v); },
        { 'edentext-doc': JSON.stringify({ type: 'doc', content }), 'edentext-page-margins': '{"top":2,"bottom":2,"left":2,"right":2}', ...store });
      try {
        await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
        await settle(page, true, 60_000, 800);
        const url = await page.evaluate(async ([way, block]) => {
          const canvas = Object.assign(document.createElement('canvas'), { width: 1080, height: 2400 });
          canvas.getContext('2d').fillRect(0, 0, 1080, 2400);
          const { editor } = document.querySelector('.tiptap-host .tiptap');
          let at = 0;
          editor.state.doc.forEach((node, pos, i) => { if (i === block) at = pos + 1 + Math.min(300, node.content.size); });
          editor.chain().focus().setTextSelection(at).run();
          if (way === 'insert') return canvas.toDataURL();
          const data = new DataTransfer();
          data.items.add(new File([await new Promise((r) => canvas.toBlob(r))], 'shot.png', { type: 'image/png' }));
          const { left, top } = editor.view.coordsAtPos(at);
          editor.view.dom.dispatchEvent(way === 'paste' ? Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data })
            : new DragEvent('drop', { dataTransfer: data, clientX: left + 1, clientY: top + 5, bubbles: true, cancelable: true }));
          return '';
        }, [way, block]);
        if (url) {
          await page.locator('[role=tab]').filter({ hasText: /^Insert$/ }).first().click();
          await page.locator('input[type=file][accept*="image"]').first()
            .setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') });
        }
        const picture = '.tiptap-host .tiptap .image-node img';
        await page.waitForSelector(picture, { timeout: 15_000 });
        await settle(page, true, 60_000, 800);
        const got = await page.evaluate((picture) => {
          const r = document.querySelector(picture).getBoundingClientRect();
          const sheet = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect()).find((s) => r.top >= s.top && r.top < s.bottom);
          return { width: Math.round(r.width), height: Math.round(r.height), below: Math.round((sheet?.bottom ?? 0) - 75 - r.bottom) };
        }, picture);
        check(got.width <= max[0] && got.height < max[1] && got.height > max[1] - 25 && got.below >= 0,
          `a tall picture by ${way} ${name} fits a page with its line (${JSON.stringify(got)})`);
      } finally {
        await context.close();
      }
    }
  }
}

// A block kept with the next goes on with it where the first lines of that one fit a page only
// without their footnotes: headings, kept paragraphs and captions before text, a list, a table
// or a section in columns, and at the foot of a section's last column.
export async function keptWithNotes(browser, port, check, pageErrors) {
  const h = (n, level = 1, mark = 'H') => ({ type: 'heading', attrs: { level }, content: [t(`${mark}${n}.`)] });
  const kept = (n) => p(`H${n}.`, { keepNext: true });
  const cell = (...content) => ({ type: 'tableCell', content });
  const table = (rows, attrs = {}) => ({ type: 'table', attrs, content: rows.map((content) => ({ type: 'tableRow', content })) });
  const cols = (content) => ({ type: 'columns', attrs: { count: 2, gapCm: 1 }, content });
  const cases = {
    'a heading and a paragraph with a note': (n, a) => [h(n), p([t(`P${n}.`), a()])],
    'a heading and a paragraph with two notes': (n, a) => [h(n), p([t(`P${n}.`), a(), t(' and'), a()])],
    'a heading and a long paragraph with a note in its first line': (n, a) => [h(n), p([t(`P${n}.`), a(), t(words(90))])],
    'a kept paragraph and one with two notes': (n, a) => [kept(n), p([t(`P${n}.`), a(), t(' and'), a()])],
    'two headings and a paragraph with two notes': (n, a) => [h(n), h(n, 2, 'I'), p([t(`P${n}.`), a(), t(' and'), a()])],
    'a heading with a note and a paragraph with one': (n, a) => [{ ...h(n), content: [t(`H${n}.`), a()] }, p([t(`P${n}.`), a()])],
    'a heading before a page break': (n) => [h(n), p(`P${n}.`, { breakBefore: 'page' })],
    'a page with a note already': (n, a) => [p([t('claims'), a()]), h(n), p([t(`P${n}.`), a(), t(' and'), a()])],
    'a caption and a table row with a note': (n, a) => [kept(n), table([[cell(p([t(`P${n}.`), a()])), cell(p('b'))], [cell(p('c')), cell(p('d'))]])],
    'a caption and a table kept whole with a note': (n, a) => [kept(n), table([[cell(p(`P${n}.`))], [cell(p([t('c'), a()]))]], { keepRows: true })],
    'a heading and a list item with a note': (n, a) => [h(n), { type: 'bulletList', content: [{ type: 'listItem', content: [p([t(`P${n}.`), a()])] }] }],
    'a heading and a section in columns with a note': (n, a) => [h(n), cols([p([t(`P${n}.`), a()]), ...plain(7)])],
    'a section in columns opening with a heading': (n, a) => [cols([h(n), p([t(`P${n}.`), a(), t(' and'), a()]), ...plain(12)])],
  };
  const inColumns = {
    'a heading at the foot of a section in columns': (n) => [h(n), p(`P${n}.`)],
    'a heading there and a paragraph with two notes': (n, a) => [h(n), p([t(`P${n}.`), a(), t(' and'), a()])],
  };
  const build = (make, first, last, within) => {
    const ids = [];
    const a = () => anchor(ids[ids.push(`k${ids.length}`) - 1]);
    const content = [];
    for (let n = first; n <= last; n++) {
      const start = p('start', { breakBefore: 'page' });
      content.push(...(within ? [start, cols([...plain(n), ...make(n, a), ...plain(12)])] : [start, ...plain(n - 1), ...make(n, a), p('tail')]));
    }
    return ended(content, ids);
  };
  const ended = (content, ids) => {
    if (ids.length) content.push({ type: 'noteSection', content: ids.map((id) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [t('a footnote')] })) });
    return content;
  };
  // The same by a fraction of a point: a row whose text fits and its space below does not
  // moves whole, and one a hair past the page end too.
  const spaced = (text) => cell(p(text, { spaceAfter: 6 }));
  const byPoints = {
    'a heading and a table row with space below its text': (n) => [h(n), table([[spaced(`P${n}.`), spaced('b')], [spaced('c'), spaced('d')]])],
    'a heading and a table row of plain lines': (n) => [h(n), table([[cell(p(`P${n}.`)), cell(p('b'))], [cell(p('c')), cell(p('d'))]])],
    'a heading and a table row of two lines': (n) => [h(n), table([[cell(p(`P${n}.`), p('b')), spaced('c')], [spaced('d'), spaced('e')]])],
  };
  const slide = (make) => Array.from({ length: 150 }, (_, i) => [p('start', { breakBefore: 'page', spaceAfter: i * 0.3 }), ...plain(45), ...make(i), p('tail')]).flat();
  for (const [name, content] of [
    ...Object.entries(cases).map(([name, make]) => [name, build(make, 40, 52)]),
    ...Object.entries(byPoints).map(([name, make]) => [name, slide(make)]),
    ...Object.entries(inColumns).map(([name, make]) => [name, build(make, 88, 102, true)]),
  ]) {
    const { page, close } = await opened(browser, port, pageErrors, name, content);
    try {
      // Per probe: the pages its marked blocks stand on, counted from the page it starts on.
      const got = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect().top);
        const walk = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        const out = {};
        let start = 0;
        while (walk.nextNode()) {
          const mark = /^(start$|[HIP](\d+)\.)/.exec(walk.currentNode.data);
          if (!mark) continue;
          range.selectNodeContents(walk.currentNode);
          const top = range.getClientRects()[0].top;
          const on = sheets.filter((s) => top >= s).length;
          if (mark[1] === 'start') start = on;
          else out[mark[2]] = (out[mark[2]] ?? '') + (on - start);
        }
        return Object.values(out);
      });
      // A heading above a page break has nothing to keep with: it stays where it fits.
      const apart = name === 'a heading before a page break';
      check(apart ? got.slice(0, -2).every((g) => g === '01')
        : got[0][0] === '0' && got.at(-1)[0] === '1' && got.every((g) => new Set(g).size === 1),
        `${name}: ${apart ? 'the heading stays' : 'they stay together'} at the page foot (${got.join(' ').replace(/(\d+)(?: \1\b)+/g, (all, g) => `${all.split(' ').length}x${g}`)})`);
    } finally {
      await close();
    }
  }
}

// A line left empty by a line break counts as one where a paragraph splits over the page end: the
// text before it stays though the empty line has no room, and one that opens the paragraph is kept.
export async function emptyLinesAtPageEnd(browser, port, check, pageErrors) {
  for (const [name, pattern, split, least] of [
    ['opening a paragraph', '-abcd', '0111', 1], ['twice in its middle', 'ab--cd', '0011', 3],
  ]) {
    const block = [...pattern].flatMap((c, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(c === '-' ? [] : [t(`${c}.`)])]);
    const content = Array.from({ length: 12 }, (_, i) => [p('start', { breakBefore: 'page' }), ...plain(41 + i), { type: 'paragraph', content: block }]).flat();
    const { page, close } = await opened(browser, port, pageErrors, `an empty line ${name}`, content);
    try {
      const got = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect().top);
        const walk = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT);
        const out = [], range = document.createRange();
        let start = 0;
        while (walk.nextNode()) {
          if (!/^(start|[a-d]\.)$/.test(walk.currentNode.data)) continue;
          range.selectNodeContents(walk.currentNode);
          const on = sheets.filter((s) => range.getClientRects()[0].top >= s).length;
          if (walk.currentNode.data === 'start') { start = on; out.push(''); } else out[out.length - 1] += on - start;
        }
        return out;
      });
      check(got.filter((g) => g === split).length >= least && got[0] === '0000' && got.at(-1) === '1111',
        `an empty line ${name} is a line of it at the page end (${got.join(' ')})`);
    } finally {
      await close();
    }
  }
}

// Lines of a fixed or least height, or set tighter than their font, fill the page to its last one, a
// larger run in them or not: a paragraph splits after as many as fit, below a kept one too, and prints so.
// A row that may break does so after any line of a cell. One that may not and is higher than a page
// leaves a paragraph's first line alone at the page end, never its last one at the top (LibreOffice),
// unless the paragraph has widow control off. Lines a page: 34 of 20pt.
export async function cellLinesAtPageEnd(browser, port, check, pageErrors) {
  const line = { lineHeight: '20pt' };
  const block = (i, n, attrs) => ({ type: 'paragraph', attrs: { ...line, ...attrs }, content: Array.from({ length: n }, (_, k) =>
    [...(k ? [{ type: 'hardBreak' }] : []), t(`c${i}${'abcde'[k]}.`)]).flat() });
  // Lines above in the cell, lines a paragraph, the row and paragraph attrs, the lines around the page end.
  const whole = { cantSplit: true }, off = { widowControl: false };
  const cases = [
    [1, 2, whole, {}, 'b|a'], [0, 2, whole, {}, 'b|a'], [2, 3, whole, {}, 'a|b'], [1, 3, whole, {}, 'c|a'], [0, 3, whole, {}, 'a|b'],
    [2, 4, whole, {}, 'd|a'], [3, 4, whole, {}, 'b|c'], [4, 5, whole, {}, 'e|a'], [0, 5, whole, {}, 'c|d'],
    [1, 2, whole, off, 'a|b'], [2, 3, whole, off, 'b|c'], [3, 4, whole, off, 'c|d'], [0, 2, {}, {}, 'a|b'], [1, 3, {}, {}, 'b|c'],
  ];
  const cell = ([o, n, attrs, own]) => ({ type: 'table', content: [{ type: 'tableRow', attrs, content: [{ type: 'tableCell', content: [
    ...Array.from({ length: o }, () => p('lead', line)), ...Array.from({ length: Math.ceil(48 / n) }, (_, i) => block(i, n, own)),
  ] }] }] });
  const { page, close } = await opened(browser, port, pageErrors, 'cell lines at the page end',
    cases.flatMap((c, i) => [p('start', { ...line, breakBefore: i ? 'page' : null }), cell(c)]),
    { 'edentext-page-margins': '{"top":2.54,"bottom":2.54,"left":2,"right":2}' });
  // The lines each page holds, a table at a time.
  const ends = (pages) => pages.map((s) => s.match(/c\d+[a-e]/g) ?? []).filter((l) => l.length);
  const parts = (pages) => {
    const all = ends(pages);
    return cases.map(() => { const [a, b] = all.splice(0, 2); return `${a?.at(-1)?.at(-1)}|${b?.[0]?.at(-1)}`; });
  };
  try {
    const shown = parts(await page.evaluate(() => {
      const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect().top);
      const walk = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT);
      const out = sheets.map(() => ''), range = document.createRange();
      while (walk.nextNode()) {
        if (!/^c\d+[a-e]\.$/.test(walk.currentNode.data)) continue;
        range.selectNodeContents(walk.currentNode);
        const r = range.getClientRects()[0];
        out[sheets.filter((s) => (r.top + r.bottom) / 2 >= s).length - 1] += walk.currentNode.data;
      }
      return out;
    }));
    const printed = browser.browserType().name() === 'chromium' ? await (async () => {
      await page.setContent(await vectorHtml(page), { waitUntil: 'load' });
      return parts(pdfPages(await page.pdf({ preferCSSPageSize: true })).map(({ text }) => text));
    })() : null;
    cases.forEach(([o, n, attrs, own, want], i) => {
      const name = `${n}-line paragraphs below ${o} in a row that may${attrs.cantSplit ? ' not' : ''} break${own.widowControl === false ? ', widow control off' : ''}`;
      check(shown[i] === want, `${name}: the page ends ${shown[i]} (${want})`);
      if (printed) check(printed[i] === want, `${name}: so does the vector PDF's (${printed[i]})`);
    });
  } finally {
    await close();
  }
}

// A right and a left page with headers and footers of their own height give the text the room theirs
// leave, by the page's number (one restarted too), the first page's own as well; the vector PDF alike.
export async function ownZoneHeights(browser, port, check, pageErrors) {
  const line = { lineHeight: '15pt' };
  const zone = (n) => JSON.stringify({ type: 'doc', content: Array.from({ length: n }, () => p('zone', { lineHeight: '16pt' })) });
  const rows = Array.from({ length: 200 }, (_, i) => p(`q${i}.`, line));
  const even = { 'edentext-hf-odd-even': 'true' };
  for (const [name, keys, want] of [
    ['footers', { ...even, 'edentext-footer': zone(12), 'edentext-footer-even': zone(1) }, [37, 48, 37, 48]],
    ['headers', { ...even, 'edentext-header': zone(12), 'edentext-header-even': zone(1) }, [37, 48, 37, 48]],
    ['headers and footers', { ...even, 'edentext-header': zone(9), 'edentext-header-even': zone(1), 'edentext-footer': zone(1), 'edentext-footer-even': zone(12) }, [40, 37, 40, 37]],
    ['footers from page number 2 on', { ...even, 'edentext-footer': zone(12), 'edentext-footer-even': zone(1), 'edentext-page-numbering': '{"format":"1","start":2}' }, [48, 37, 48, 37]],
    ['footers and a first page', { ...even, 'edentext-hf-different-first': 'true', 'edentext-footer': zone(12), 'edentext-footer-even': zone(1), 'edentext-footer-first': zone(6) }, [43, 48, 37, 48]],
  ]) {
    const { page, close } = await opened(browser, port, pageErrors, name, rows, keys);
    try {
      const got = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect().top);
        const out = sheets.map(() => 0);
        for (const el of document.querySelectorAll('.tiptap-host .tiptap > p')) out[sheets.filter((s) => el.getBoundingClientRect().top >= s).length - 1]++;
        return out;
      });
      check(String(got.slice(0, 4)) === String(want), `different ${name}: each page keeps its own room (${got.slice(0, 4)} lines, ${want})`);
      if (browser.browserType().name() === 'chromium') {
        await page.setContent(await vectorHtml(page), { waitUntil: 'load' });
        const printed = pdfPages(await page.pdf({ preferCSSPageSize: true })).map(({ text }) => (text.match(/q\d+\./g) ?? []).length);
        check(String(printed) === String(got), `different ${name}: so do the vector PDF's (${printed})`);
      }
    } finally {
      await close();
    }
  }
}

// Switching left pages of their own on and off, and text put in before them, leaves every page filled to
// its own footer with no text under it; undone, each page starts where it did.
export async function switchedZones(browser, port, check, pageErrors) {
  const zone = (n) => JSON.stringify({ type: 'doc', content: Array.from({ length: n }, () => p('zone', { lineHeight: '16pt' })) });
  const rows = (name, n) => Array.from({ length: n }, (_, i) => p(`${name}${i}`, { lineHeight: '15pt' }));
  for (const [name, keys] of [['', {}], [' with a first page', { 'edentext-hf-different-first': 'true', 'edentext-footer-first': zone(6) }]]) {
    const { page, close } = await opened(browser, port, pageErrors, `switched zones${name}`, rows('q', 280), { 'edentext-footer': zone(1), 'edentext-footer-even': zone(12), ...keys });
    // Each page's first line and footer lines, and the room between its last line and its footer.
    const look = async () => {
      await settle(page, true, 60_000, 500);
      return page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect().top), out = sheets.map(() => ({ texts: [], feet: [] }));
        const put = (sel, key) => { for (const el of document.querySelectorAll(sel)) { const r = el.getBoundingClientRect(); out[sheets.filter((s) => r.top >= s - 1).length - 1][key].push([el.textContent, r.top, r.bottom]); } };
        put('.tiptap-host .tiptap > p', 'texts');
        put('.hf-layer .hf-zone.hf-footer p', 'feet');
        return { starts: out.map((o) => `${o.texts[0]?.[0]}/${o.feet.length}`).join(), room: out.map((o) => Math.round(Math.min(...o.feet.map((f) => f[1])) - Math.max(...o.texts.map((t) => t[2])))) };
      });
    };
    const flip = () => page.locator('[data-cmd="differentOddEven"] input').click();
    const run = (fn, arg) => page.evaluate(([f, x]) => { (0, eval)(f)(document.querySelector('.tiptap-host .tiptap').editor, x); }, [fn.toString(), arg]);
    const undo = () => run((ed) => { ed.commands.undo(); });
    const put = () => run((ed, content) => { ed.commands.insertContentAt(0, content); }, rows('n', 48));
    try {
      await page.locator('.hf-layer .hf-zone.hf-footer').first().dblclick({ position: { x: 100, y: 5 } });
      const seen = [await look()];
      for (const step of [flip, put, undo, flip, undo, undo]) { await step(); seen.push(await look()); }
      const [off, on, moved, back, offAgain, onAgain, end] = seen.map((s) => s.starts);
      const bad = seen.flatMap(({ room }, i) => room.filter((r, n) => r < 0 || (r >= 20 && n < room.length - 1)).map((r) => `${i}: ${r}`));
      check(!bad.length && seen.every((s) => s.room.length >= 6), `switched left pages${name}: every page is filled to its own footer (${bad.slice(0, 6).join(', ') || 'none past or short'})`);
      check(on !== off && moved !== on && back === on && offAgain === off && onAgain === on && end === off, `switched left pages${name}: undone, the pages start where they did (${on} | ${end})`);
    } finally {
      await close();
    }
  }
}

// A picture aligned to the bottom of the text area ends above the footer its own page shows, or at the margin.
export async function picturesAtTextFoot(browser, port, check, pageErrors) {
  const line = { lineHeight: '15pt' }, y = 23.58, src = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#00c"/></svg>')}`;
  const zone = JSON.stringify({ type: 'doc', content: Array.from({ length: 12 }, () => p('zone', { lineHeight: '16pt' })) });
  for (const wrap of ['right', 'through']) {
    const picture = { type: 'image', attrs: { src, width: 80, height: 80, wrap, wrapOffset: wrap === 'through' ? 10 : null, wrapOffsetY: y, wrapFromBody: true, frameAlign: { v: { from: 'margin', align: 'bottom', at: `${y}||true|||80` } } } };
    const rows = Array.from({ length: 130 }, (_, i) => (i % 40 === 5 ? { ...p(`q${i}.`, line), content: [picture, { type: 'text', text: `q${i}.` }] } : p(`q${i}.`, line)));
    const { page, close } = await opened(browser, port, pageErrors, `${wrap} pictures`, rows, { 'edentext-hf-odd-even': 'true', 'edentext-footer': zone });
    try {
      const feet = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
        return [...document.querySelectorAll('.tiptap-host .tiptap .image-node')].map((el) => {
          const r = el.getBoundingClientRect();
          return Math.round(sheets.filter((s) => r.top >= s.top).at(-1).bottom - r.bottom);
        });
      });
      const [right, left, next] = feet;
      check(feet.length >= 3 && Math.abs(left - 76) <= 2 && right > 290 && Math.abs(next - right) <= 2, `${wrap} pictures at the text area's foot end above their own page's footer (${feet} px from the sheet's)`);
    } finally {
      await close();
    }
  }
}

// The reader's line may stand below a border or handle that moves it: the page does not follow it then.
export async function draggedEdges(browser, port, check, pageErrors) {
  const src = PNG, text = 'Some words of a paragraph long enough to wrap over several lines of the page. '.repeat(3), ran = [];
  const some = (n) => Array.from({ length: n }, (_, i) => p(`${i}. ${text}`));
  const row = (rowHeight) => ({ type: 'tableRow', attrs: { rowHeight }, content: [{ type: 'tableCell', content: [p('a')] }, { type: 'tableCell', content: [p('b')] }] });
  const held = (frame) => [...some(3), p([frame], { breakBefore: 'page' }), ...some(30)];
  const table = [...some(12), { type: 'table', content: [row(30), row(850), row(30)] }, ...some(30)];
  for (const [name, content, by, edge] of [
    ['row border up', table, -150], ['row border down', table, 60], ['table corner', table, 90, '.table-scale-handle'],
    ['picture in the line', held({ type: 'image', attrs: { src, width: 400, height: 850 } }), -150, '.image-node .image-resize-s'],
    ['text box band', held({ type: 'textBox', attrs: { width: 400, height: 850, fixedHeight: true, wrap: 'topBottom' }, content: [p('box')] }), -150, '.textbox-node .image-resize-s'],
  ]) {
    const { page, close } = await opened(browser, port, pageErrors, `${name} dragged`, content);
    const stand = () => page.evaluate((edge) => {
      const drawn = document.querySelector(edge ?? 'none')?.getBoundingClientRect(), sc = document.querySelector('.editor');
      const tall = [...document.querySelectorAll('.tiptap-host .tiptap tr')].filter((r) => r.querySelector('p'))[1]?.getBoundingClientRect();
      const at = drawn ? { x: drawn.left + drawn.width / 2, y: drawn.top + drawn.height / 2 } : { x: tall.left + 60, y: tall.bottom };
      return { ...at, scroll: sc.scrollTop, top: sc.getBoundingClientRect().top };
    }, edge);
    try {
      await page.evaluate(() => {
        const { editor } = document.querySelector('.tiptap-host .tiptap');
        editor.state.doc.descendants((n, pos) => { if (['image', 'textBox'].includes(n.type.name)) editor.commands.setNodeSelection(pos); });
      });
      await page.evaluate((d) => { document.querySelector('.editor').scrollTop += d; }, await stand().then((s) => s.y - s.top - 480));
      await page.waitForTimeout(400);
      let was = await stand();
      await page.mouse.move(was.x, was.y - 4);
      await page.mouse.move(was.x, was.y);
      await page.waitForTimeout(200);
      was = await stand();
      await page.mouse.move(was.x, was.y);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) {
        await page.mouse.move(was.x, was.y + (by * i) / 6);
        await page.waitForTimeout(60);
      }
      const during = await stand();
      await page.mouse.up();
      await settle(page, true, 20_000, 500);
      for (const [when, s] of [['during', during], ['after', await stand()]]) {
        // The table's corner is drawn while the pointer is over it only: there the page alone tells.
        const off = edge?.startsWith('.table') ? 0 : s.y - was.y - by;
        if (Math.abs(s.scroll - was.scroll) > 1 || Math.abs(off) > 3) ran.push(`${name} ${when}: ${Math.round(off)} px off, scrolled ${Math.round(s.scroll - was.scroll)}`);
      }
    } finally {
      await close();
    }
  }
  // Over a page end the height stored is the one on paper: the space between the pages is the layout's.
  const grew = [];
  const heads = { type: 'tableRow', attrs: { rowHeight: 40 }, content: ['H', 'H'].map((h) => ({ type: 'tableHeader', content: [p(h)] })) };
  for (const [name, rows, steps, attrs = {}] of [
    ['a row over two page ends', [row(30), row(1500), row(30)], [[-150, 1350], [60, 1410], [0, 1410], ['distribute', 1410], ['distribute', 1410]]],
    ['under a repeated header', [heads, row(1500), row(30)], [[-150, 1350], [60, 1410]], { repeatHeader: true }],
    ['the table corner', [row(100), row(1500), row(100)], [['corner', 1411.9]]],
  ]) {
    const { page, close } = await opened(browser, port, pageErrors, name, [...some(12), { type: 'table', attrs, content: rows }, ...some(30)]);
    const now = () => page.evaluate(() => {
      const view = document.querySelector('.tiptap-host .tiptap'), tr = [...view.querySelectorAll('tr')].filter((r) => r.pmViewDesc?.node?.type.name === 'tableRow')[1];
      const b = tr.getBoundingClientRect(), t = tr.closest('table').getBoundingClientRect(), high = [];
      view.editor.state.doc.descendants((n) => { if (n.type.name === 'tableRow') high.push(n.attrs.rowHeight); });
      return { x: b.left + 60, y: b.bottom, end: t.bottom, view: document.querySelector('.editor').getBoundingClientRect().top, high: high[1] };
    });
    try {
      for (const [how, want] of steps) {
        const by = how === 'corner' ? -100 : how === 'distribute' ? 0 : how, foot = how === 'corner' ? 'end' : 'y';
        await page.evaluate((d) => { document.querySelector('.editor').scrollTop += d; }, await now().then((s) => s[foot] - s.view - 480));
        await page.waitForTimeout(400);
        const was = await now();
        if (how === 'distribute') {
          await page.evaluate(() => {
            const { editor } = document.querySelector('.tiptap-host .tiptap'), at = [];
            editor.state.doc.descendants((n, pos) => { if (n.type.name === 'tableRow') at.push(pos + 3); });
            editor.chain().setTextSelection(at[0]).distributeRows().run();
          });
        } else {
          let [x, y] = [was.x, was.y];
          await page.mouse.move(x, was[foot] - 4);
          if (how === 'corner') {
            const b = await page.locator('.table-scale-handle').boundingBox();
            [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
          }
          await page.mouse.move(x, y);
          // Past the time a second press would be a double click.
          await page.waitForTimeout(600);
          await page.mouse.down();
          for (let i = 1; by && i <= 4; i++) await page.mouse.move(x, y + (by * i) / 4);
          await page.mouse.up();
        }
        await settle(page, true, 20_000, 500);
        const s = await now(), off = how === 'distribute' ? 0 : s[foot] - was[foot] - by;
        if (Math.abs(s.high - want) > 2 || Math.abs(off) > 3) grew.push(`${name} ${how}: ${s.high} px for ${want}, ${Math.round(off)} px off`);
      }
    } finally {
      await close();
    }
  }
  // Pressed while the text has no focus, a border does not take the page to the caret far above.
  const jumped = [];
  const { page, close } = await opened(browser, port, pageErrors, 'borders without focus', [...some(40), { type: 'table', content: [row(60), row(60)] }, ...some(20)]);
  try {
    for (const edge of ['column', 'outer', 'row']) {
      const at = await page.evaluate((edge) => {
        document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection(3);
        document.activeElement?.blur();
        const table = document.querySelector('.tiptap-host .tiptap table');
        table.scrollIntoView({ block: 'center' });
        const b = table.querySelectorAll('td')[edge === 'outer' ? 1 : 0].getBoundingClientRect();
        return edge === 'row' ? [b.left + 60, b.bottom - 1] : [b.right - 1, b.top + 30];
      }, edge);
      await page.waitForTimeout(600);
      const scroll = () => page.evaluate(() => document.querySelector('.editor').scrollTop);
      await page.mouse.move(at[0] - 20, at[1] - 10);
      await page.mouse.move(...at);
      await page.waitForTimeout(200);
      const was = await scroll();
      await page.mouse.down();
      await page.waitForTimeout(150);
      const by = (await scroll()) - was;
      await page.mouse.move(at[0] - 20, at[1], { steps: 3 });
      await page.mouse.up();
      if (Math.abs(by) > 1) jumped.push(`${edge} ${Math.round(by)}`);
    }
  } finally {
    await close();
  }
  check(!jumped.length, `a table border pressed without the focus in the text leaves the page where it is (${jumped.join(', ') || 'all'})`);
  check(!grew.length, `a height dragged or shared out over a page end is the one on paper (${grew.join('; ') || 'all'})`);
  check(!ran.length, `an edge that starts above the view stays at the pointer as it is dragged, the page too (${ran.join('; ') || 'all'})`);
}

// Dragged, a frame aligned in the text area moves by the pointer's way from where it shows; resized it stays
// aligned, cropped its kept part stays. One undo each, on a right and a left page of other header and footer.
export async function framesHeldInTextArea(browser, port, check, pageErrors) {
  const zone = (n) => JSON.stringify({ type: 'doc', content: Array.from({ length: n }, () => p('zone', { lineHeight: '16pt' })) });
  const src = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#00c"/></svg>')}`;
  const frame = (type, align, x, y) => ({ type, attrs: { width: 80, height: 80, wrap: 'through', inFront: true, wrapOffset: x, wrapOffsetY: y, wrapFromBody: true, frameAlign: { v: { from: 'margin', align, at: `${y}||true|||80` } }, ...(type === 'image' ? { src } : {}) },
    ...(type === 'textBox' ? { content: [p('b')] } : {}) });
  const frames = [frame('image', 'bottom', 2, 23.583), frame('textBox', 'bottom', 6, 23.583), frame('image', 'center', 10, 11.792), frame('textBox', 'center', 14, 11.792)];
  const rows = Array.from({ length: 70 }, (_, i) => p([...(i % 32 === 3 ? frames.flatMap((f) => [f, t('a ')]) : []), t(`q${i}.`)], { lineHeight: '15pt' }));
  const { page, close } = await opened(browser, port, pageErrors, 'held frames', rows,
    { 'edentext-hf-odd-even': 'true', 'edentext-header': zone(7), 'edentext-footer': zone(9), 'edentext-header-even': zone(3), 'edentext-footer-even': zone(14) });
  const FRAMES = '.tiptap-host .tiptap :is(.image-node, .textbox-node)', off = [];
  const look = (n) => page.evaluate(([sel, i]) => {
    const r = document.querySelectorAll(sel)[i].getBoundingClientRect(), host = document.querySelector('.tiptap-host').getBoundingClientRect();
    return { x: r.left - host.left, top: r.top - host.top, bottom: r.bottom - host.top, doc: JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()) };
  }, [FRAMES, n]);
  try {
    for (let n = 0; n < 8; n++) {
      const share = n % 4 < 2 ? 1 : 0.5, pageOf = n < 4 ? 'right' : 'left';
      for (const how of ['drag', 'size', ...(n % 2 ? [] : ['crop'])]) {
        await page.evaluate(([sel, i, crop]) => {
          const { editor } = document.querySelector('.tiptap-host .tiptap'), at = [];
          editor.state.doc.descendants((d, pos) => { if (d.type.name === 'image' || d.type.name === 'textBox') at.push(pos); });
          editor.chain().focus(undefined, { scrollIntoView: false }).setNodeSelection(at[i]).run();
          if (crop) editor.commands.toggleCropMode();
        }, [FRAMES, n, how === 'crop']);
        await page.waitForTimeout(300);
        const el = page.locator(FRAMES).nth(n);
        await el.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(200);
        const was = await look(n);
        const b = await (how === 'drag' ? el : el.locator('.image-resize-n')).boundingBox();
        const [x, y] = how === 'drag' ? [b.x + (n % 2 ? 1 : 40), b.y + 30] : [b.x + b.width / 2, b.y + b.height / 2];
        const by = how === 'drag' ? [-24, -50] : [0, how === 'size' ? -30 : 30];
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + by[0], y + by[1], { steps: 3 });
        await page.waitForTimeout(150);
        const during = await look(n);
        await page.mouse.up();
        await page.waitForTimeout(400);
        const now = await look(n);
        const want = how === 'drag' ? [was.top - 50, was.bottom - 50] : how === 'size' ? [was.top - 30 * share, was.bottom + 30 * (1 - share)] : [was.top + 30, was.bottom];
        for (const [when, r] of [['during', during], ['after', now]]) {
          if (Math.abs(r.top - want[0]) > 2 || Math.abs(r.bottom - want[1]) > 2) off.push(`${how} ${n} ${pageOf} ${when}: ${Math.round(r.top)}-${Math.round(r.bottom)} for ${want.map(Math.round).join('-')}`);
        }
        if (how === 'drag' && Math.abs(now.x - was.x + 24) > 2) off.push(`${how} ${n}: x by ${now.x - was.x}`);
        await page.evaluate(`${ed}.commands.undo()`);
        await page.waitForTimeout(300);
        const back = await look(n);
        if (back.doc !== was.doc || Math.abs(back.top - was.top) > 1) off.push(`${how} ${n} ${pageOf}: not undone`);
      }
    }
    // A caption's box, a pasted copy and a band picked in the menu start from where the frame shows too.
    for (let n = 0; n < 8; n++) {
      const share = n % 4 < 2 ? 1 : 0.5;
      for (const how of ['copy', 'band', ...(n % 2 ? [] : ['caption'])]) {
        await page.locator(FRAMES).nth(n).evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await settle(page, true, 20_000, 500);
        const was = await look(n);
        await page.evaluate(([i, how]) => {
          const { editor } = document.querySelector('.tiptap-host .tiptap'), at = [];
          editor.state.doc.descendants((d, pos) => { if (d.type.name === 'image' || d.type.name === 'textBox') at.push(pos); });
          editor.chain().focus(undefined, { scrollIntoView: false }).setNodeSelection(at[i]).run();
          if (how === 'caption') editor.commands.insertCaption({ category: 'figure', label: 'Figure', separator: ': ', text: 'A', above: false });
          if (how !== 'copy') return;
          const { dom } = editor.view.serializeForClipboard(editor.state.selection.content());
          editor.commands.setTextSelection(at[i] + editor.state.doc.nodeAt(at[i]).nodeSize);
          editor.view.pasteHTML(dom.innerHTML);
        }, [n, how]);
        if (how === 'band') {
          await page.locator('.image-toolbar, .tb-toolbar').locator('[data-cmd="wrapMenu"]').click();
          await page.locator('.island-menu [data-cmd="wrap-topBottom"]').click();
        }
        await page.waitForTimeout(500);
        const now = how === 'band' ? await page.evaluate(() => {
          const r = document.querySelector('.tiptap-host .tiptap :is(.image-selected, .textbox-selected, .textbox-active)').getBoundingClientRect(), host = document.querySelector('.tiptap-host').getBoundingClientRect();
          return { top: r.top - host.top, bottom: r.bottom - host.top };
        }) : await look(how === 'copy' ? n + 1 : n);
        const grown = how === 'caption' ? now.bottom - now.top - 80 : 0;
        if (Math.abs(now.top - was.top + grown * share) > 2 || (how === 'caption' && grown < 10)) off.push(`${how} ${n}: ${Math.round(now.top)}-${Math.round(now.bottom)} from ${Math.round(was.top)}-${Math.round(was.bottom)}`);
        await page.evaluate(`${ed}.commands.undo()`);
        await page.waitForTimeout(300);
        if ((await look(n)).doc !== was.doc) off.push(`${how} ${n}: not undone`);
      }
    }
    check(!off.length, `frames aligned in the text area are dragged, resized, cropped, captioned, copied and wrapped from where they show (${off.slice(0, 6).join('; ') || 'all'}${off.length > 6 ? `; ${off.length} in all` : ''})`);
  } finally {
    await close();
  }
  // One the text wraps round is held at the pointer too, while its text makes room, and stays there.
  const wrapped = (type, wrap) => { const f = frame(type, 'bottom', null, 23.583); return { ...f, attrs: { ...f.attrs, wrap, inFront: false } }; };
  const around = { 3: wrapped('textBox', 'left'), 38: wrapped('image', 'left'), 75: wrapped('textBox', 'topBottom') };
  const second = await opened(browser, port, pageErrors, 'wrapped held frames', Array.from({ length: 110 }, (_, i) => p([...(around[i] ? [around[i]] : []), t(`q${i}.`)], { lineHeight: '15pt' })),
    { 'edentext-hf-odd-even': 'true', 'edentext-header': zone(7), 'edentext-footer': zone(9), 'edentext-header-even': zone(3), 'edentext-footer-even': zone(14) });
  const place = (n) => second.page.evaluate(([sel, i]) => {
    const el = document.querySelectorAll(sel)[i], r = el.querySelector('.image-rotor, .textbox-rotor').getBoundingClientRect(), host = document.querySelector('.tiptap-host').getBoundingClientRect();
    return { x: r.left - host.left, y: r.top - host.top, left: r.left, top: r.top, doc: JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()) };
  }, [FRAMES, n]);
  const lost = [];
  try {
    for (let n = 0; n < 3; n++) for (const by of [[0, -60], [150, -150]]) {
      await second.page.locator(FRAMES).nth(n).evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await settle(second.page, true, 20_000, 500);
      const was = await place(n), [x, y] = [was.left + (n === 1 ? 40 : 1), was.top + 30];
      await second.page.mouse.move(x, y);
      await second.page.mouse.down();
      await second.page.mouse.move(x + by[0], y + by[1], { steps: 5 });
      await second.page.waitForTimeout(300);
      const during = await place(n);
      await second.page.mouse.up();
      await settle(second.page, true, 20_000, 500);
      for (const [when, r] of [['during', during], ['after', await place(n)]]) {
        if (Math.abs(r.x - was.x - by[0]) > 2 || Math.abs(r.y - was.y - by[1]) > 2) lost.push(`${n} ${when}: ${Math.round(r.x - was.x)}/${Math.round(r.y - was.y)} for ${by.join('/')}`);
      }
      await second.page.evaluate(`${ed}.commands.undo()`);
      await settle(second.page, true, 20_000, 500);
      if ((await place(n)).doc !== was.doc) lost.push(`${n}: not undone`);
    }
    check(!lost.length, `wrapped frames aligned in the text area stay at the pointer and land there (${lost.join('; ') || 'all'})`);
  } finally {
    await second.close();
  }
  // Dragged past the first line in view, which goes to another page or below it, the page stands still under the
  // pointer; only the wheel moves it, and the frame lands where it is released.
  const words = 'Some words of a paragraph long enough to wrap over several lines of the page. '.repeat(5), ran = [];
  const zones = { 'edentext-hf-odd-even': 'true', 'edentext-header': zone(7), 'edentext-footer': zone(9), 'edentext-header-even': zone(3), 'edentext-footer-even': zone(14) };
  const inLines = Array.from({ length: 110 }, (_, i) => p([...(i === 45 ? [wrapped('textBox', 'topBottom')] : []), t(`q${i}.`)], { lineHeight: '15pt' }));
  const inText = (wrap) => Array.from({ length: 26 }, (_, i) => p([...(i === 12 ? [{ type: 'image', attrs: { src, width: 80, height: 80, wrap, wrapOffsetY: 0.5 } }] : []), t(`q${i}. ${words}`)]));
  for (const [name, content, keys, by, wheel] of [['aligned band', inLines, zones, -60, 0], ['band', inText('topBottom'), {}, -150, 0], ['band and wheel', inText('topBottom'), {}, 60, 300], ['side and wheel', inText('left'), {}, -60, -500]]) {
    const { page: held, close: shut } = await opened(browser, port, pageErrors, `${name} dragged`, content, keys);
    const stand = () => held.evaluate((sel) => {
      const r = document.querySelector(sel).querySelector('.image-rotor, .textbox-rotor').getBoundingClientRect();
      return { left: r.left, top: r.top, y: r.top - document.querySelector('.tiptap-host').getBoundingClientRect().top, scroll: document.querySelector('.editor').scrollTop };
    }, FRAMES);
    try {
      await held.locator(FRAMES).evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await settle(held, true, 20_000, 500);
      const was = await stand(), x = was.left + (name === 'aligned band' ? 1 : 40), y = was.top + 30;
      await held.mouse.move(x, y);
      await held.mouse.down();
      for (let i = 1; i <= 8; i++) {
        await held.mouse.move(x, y + (by * i) / 8);
        await held.waitForTimeout(60);
      }
      if (wheel) await held.mouse.wheel(0, wheel);
      await held.waitForTimeout(700);
      const during = await stand();
      await held.mouse.up();
      await settle(held, true, 20_000, 500);
      for (const [when, r] of [['during', during], ['after', await stand()]]) {
        const rolled = r.scroll - was.scroll;
        if (Math.abs(rolled - wheel) > 2 || Math.abs(r.y - was.y - by - rolled) > 2) ran.push(`${name} ${when}: moved ${Math.round(r.y - was.y)} for ${by + wheel}, scrolled ${Math.round(rolled)}`);
      }
    } finally {
      await shut();
    }
  }
  check(!ran.length, `the page stands still under a dragged frame but for the wheel (${ran.join('; ') || 'all'})`);
  // A band at the text area's foot whose anchor has no line's room above it goes to the next page with its
  // paragraph: no text runs into the footer, and it is dragged there.
  const wide = [];
  for (const [at, aligned, y] of [[44, true, 23.583], [47, false, 23.583], [46, false, 12]]) {
    const band = wrapped('textBox', 'topBottom');
    Object.assign(band.attrs, { wrapOffsetY: y, ...(aligned ? {} : { frameAlign: null }) });
    const { page: low, close: shut } = await opened(browser, port, pageErrors, 'band at the last lines', Array.from({ length: 100 }, (_, i) => p([...(i === at ? [band] : []), t(`q${i}.`)], { lineHeight: '15pt' })));
    const stand = () => low.evaluate((sel) => {
      const sheets = [...document.querySelectorAll('.page-sheet')].map((e) => e.getBoundingClientRect()), foot = (2 * 96) / 2.54;
      const over = (r) => { const on = sheets.findLast((q) => q.top <= r.top + 1); return Math.round(r.bottom - on.bottom + foot); };
      const el = document.querySelector(sel), r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, down: r.top - document.querySelector('.tiptap-host').getBoundingClientRect().top, page: sheets.filter((q) => q.top <= r.top + 1).length, over: Math.max(over(r), ...[...document.querySelectorAll('.tiptap-host .tiptap > p')].map((e) => over(e.getBoundingClientRect()))) };
    }, FRAMES);
    try {
      await low.locator(FRAMES).evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await settle(low, true, 20_000, 500);
      const was = await stand();
      await low.mouse.move(was.left + 1, was.top + 30);
      await low.mouse.down();
      await low.mouse.move(was.left + 1, was.top - 30, { steps: 5 });
      await low.waitForTimeout(300);
      await low.mouse.up();
      await settle(low, true, 20_000, 500);
      const now = await stand();
      const by = [now.top - was.top, now.down - was.down];
      if (was.page !== 2 || was.over > 2 || now.over > 2 || by.some((d) => Math.abs(d + 60) > 2)) wide.push(`${at}: page ${was.page}, ${was.over} and ${now.over} px over, dragged ${by.map(Math.round)}`);
    } finally {
      await shut();
    }
  }
  check(!wide.length, `a band without room at the page's last lines goes to the next page with its text (${wide.join('; ') || 'all'})`);
}

export async function setLinesAtPageEnd(browser, port, check, pageErrors) {
  const big = { type: 'text', text: 'big', marks: [{ type: 'textStyle', attrs: { fontSize: '20pt' } }] };
  for (const [lineHeight, fit, run] of [['12pt', 60], ['12pt', 60, big], ['10pt', 72], ['18.2pt', 40], ['min:18.2pt', 40], ['0.82', 64]]) {
    const name = `lines of ${lineHeight}${run ? ' with a larger run' : ''}`;
    const block = (n) => ({ type: 'paragraph', attrs: { lineHeight }, content: Array.from({ length: n }, (_, i) =>
      [...(i ? [{ type: 'hardBreak' }] : []), t(`q${i}.`), ...(run && i % 3 === 1 ? [run] : [])]).flat() });
    const filled = (n) => Array.from({ length: n }, (_, i) => p('start', { lineHeight, ...(i ? {} : { breakBefore: 'page' }) }));
    const { page, close } = await opened(browser, port, pageErrors, name,
      [...filled(fit - 10), block(30), ...filled(fit - 4), p('kept', { lineHeight, keepNext: true }), block(6)]);
    try {
      const pages = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect().top);
        const walk = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT);
        const out = sheets.map(() => ''), range = document.createRange();
        while (walk.nextNode()) {
          if (!/^(kept|q\d+\.)$/.test(walk.currentNode.data)) continue;
          range.selectNodeContents(walk.currentNode);
          const r = range.getClientRects()[0];
          out[sheets.filter((s) => (r.top + r.bottom) / 2 >= s).length - 1] += walk.currentNode.data;
        }
        return out.filter(Boolean);
      });
      const lines = (from, to) => Array.from({ length: to - from }, (_, i) => `q${from + i}.`).join('');
      check(pages.join('|') === [lines(0, 10), lines(10, 30), `kept${lines(0, 3)}`, lines(3, 6)].join('|'),
        `${name}: a page takes all that fit (${pages.map((s) => s.split('.').length - 1).join(', ')} at the ends)`);
      if (browser.browserType().name() === 'chromium') {
        await page.setContent(await vectorHtml(page), { waitUntil: 'load' });
        const printed = pdfPages(await page.pdf({ preferCSSPageSize: true })).map(({ text }) => (text.match(/kept|q\d+\./g) ?? []).join('')).filter(Boolean);
        check(printed.join('|') === pages.join('|'), `${name}: the vector PDF's pages end there too (${printed.map((s) => s.split('.').length - 1).join(', ')})`);
      }
    } finally {
      await close();
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await pageFill(browser, port, check, pageErrors);
    await tallLines(browser, port, check, pageErrors);
    await longBlocks(browser, port, check, pageErrors);
    await belowFrames(browser, port, check, pageErrors);
    await leadingFrames(browser, port, check, pageErrors);
    await runningTitles(browser, port, check, pageErrors);
    await titleAtPageFoot(browser, port, check, pageErrors);
  await chapterNames(browser, port, check, pageErrors);
  await mixedZoneLooks(browser, port, check, pageErrors);
    await hiddenBoxText(browser, port, check, pageErrors);
    await tallRowInColumns(browser, port, check, pageErrors);
    await tallRowAtPageEnd(browser, port, check, pageErrors);
    await keptWithNotes(browser, port, check, pageErrors);
    await emptyLinesAtPageEnd(browser, port, check, pageErrors);
    await setLinesAtPageEnd(browser, port, check, pageErrors);
    await cellLinesAtPageEnd(browser, port, check, pageErrors);
    await ownZoneHeights(browser, port, check, pageErrors);
    await switchedZones(browser, port, check, pageErrors);
    await bandsBeside(browser, port, check, pageErrors);
    await spacedAnchors(browser, port, check, pageErrors);
    await framesSharingParagraph(browser, port, check, pageErrors);
    await sidesOverBand(browser, port, check, pageErrors);
    await bandsBelowHangingFrame(browser, port, check, pageErrors);
    await picturesAtTextFoot(browser, port, check, pageErrors);
    await framesHeldInTextArea(browser, port, check, pageErrors);
    await hyphenAtPageEnd(browser, port, check, pageErrors);
    await insertedPictures(browser, port, check, pageErrors);
    await captionedPictures(browser, port, check, pageErrors);
    await spacedBlocksAtPageEnd(browser, port, check, pageErrors);
    await recordedViews(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}

// No line stands past its page's text area wherever paragraphs with space above fall on the page.
export async function spacedBlocksAtPageEnd(browser, port, check, pageErrors) {
  const content = Array.from({ length: 24 }, (_, i) => ({
    type: 'paragraph', attrs: i ? { spaceBefore: 9, spaceAfter: 5 } : {}, content: [{ type: 'text', text: `Block ${i} ${'and a few more words '.repeat(16)}` }],
  }));
  const { page, close } = await opened(browser, port, pageErrors, 'spaced blocks', content);
  const past = [];
  try {
    for (let space = 0; space <= 36; space += 3) {
      await page.evaluate((spaceBefore) => {
        const { view } = document.querySelector('.tiptap-host .tiptap').editor;
        view.dispatch(view.state.tr.setNodeAttribute(0, 'spaceBefore', spaceBefore));
      }, space);
      await settle(page, true, 60_000, 300);
      const over = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
        const margin = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--user-margin-bottom'));
        const texts = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT);
        let most = -Infinity;
        while (texts.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(texts.currentNode);
          for (const r of range.getClientRects()) {
            const sheet = sheets.findLast((s) => s.top <= r.top);
            if (sheet && r.width > 1 && texts.currentNode.data.trim()) most = Math.max(most, r.bottom - (sheet.bottom - margin));
          }
        }
        return most;
      });
      if (over > 1) past.push(`${space}pt: ${over.toFixed(1)}px`);
    }
    check(!past.length, `no line of a paragraph with space above stands past its page's text area (${past.join(', ') || 'none'})`);
  } finally {
    await close();
  }
}

// A view without markup shows the page as the settled document has it, also after more typing:
// a struck paragraph, row, list item or note leaves no gap; the original view, inserted ones.
export async function recordedViews(browser, port, check, pageErrors) {
  const long = 'and a few more words '.repeat(20);
  const line = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const table = { type: 'table', content: Array.from({ length: 6 }, (_, i) => ({ type: 'tableRow', content: [0, 1].map((j) => ({ type: 'tableCell', content: [line(`row ${i}.${j}`)] })) })) };
  const list = { type: 'bulletList', content: Array.from({ length: 4 }, (_, i) => ({ type: 'listItem', content: [line(`item ${i}`)] })) };
  const noted = { type: 'paragraph', content: [{ type: 'text', text: 'noted' }, { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote', text: '1' } }] };
  const notes = { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote', text: '1' }, content: [{ type: 'text', text: 'the note' }] }] };
  const content = [...Array.from({ length: 5 }, (_, i) => line(`Block ${i} ${long}`)), table, list, noted, ...Array.from({ length: 14 }, (_, i) => line(`Later ${i} ${long}`)), notes];
  const lines = () => {
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect()), out = [];
    for (const el of document.querySelectorAll('.tiptap-host .tiptap :is(p, .note)')) {
      const { top, bottom, height } = el.getBoundingClientRect(), i = sheets.findLastIndex((s) => s.top <= top);
      if (height) out.push(`${el.innerText.slice(0, 9)} p${i + 1} ${Math.round(top - sheets[i]?.top)}-${Math.round(bottom - sheets[i]?.top)}`);
    }
    return out;
  };
  for (const [mode, settling] of [['none', 'acceptRevisions'], ['original', 'rejectRevisions']]) {
    const { page, close } = await opened(browser, port, pageErrors, `recorded, ${mode}`, content, { 'edentext-markup-mode': mode, 'edentext-user-name': 'Tester' });
    // One edit at a time: the recorder answers each after the event.
    const edit = async (from, to, then) => {
      await page.evaluate(([from, to, then]) => {
        const { editor } = document.querySelector('.tiptap-host .tiptap'), at = {};
        editor.state.doc.descendants((n, pos) => { for (const w of [from, to]) if (n.isText && n.text.startsWith(w)) at[w] ??= pos; });
        const chain = editor.chain().focus().setTextSelection({ from: at[from], to: at[to] });
        then.reduce((c, [name, ...args]) => c[name](...args), chain).run();
      }, [from, to, then]);
      await page.waitForTimeout(100);
    };
    try {
      await page.click('[data-tab="review"]');
      await page.locator('.ribbon-body [data-cmd="trackChanges"]').first().click();
      await edit('Block 1', 'Block 3', [['deleteSelection']]);
      await edit('row 2.0', 'row 2.0', [['deleteRow']]);
      await edit('item 1', 'item 2', [['deleteSelection']]);
      await edit('noted', 'Later 0', [['deleteSelection']]);
      await edit('Later 2', 'Later 2', [['insertContent', 'New words'], ['splitBlock']]);
      await edit('row 4.0', 'row 4.0', [['addRowAfter']]);
      for (let i = 0; i < 3; i++) await edit('Block 0', 'Block 0', [['insertContent', 'x']]);
      await settle(page, true, 60_000, 500);
      const shown = await page.evaluate(lines);
      await page.evaluate((name) => document.querySelector('.tiptap-host .tiptap').editor.commands[name](true), settling);
      await settle(page, true, 60_000, 500);
      const settled = await page.evaluate(lines), i = settled.findIndex((l, n) => l !== shown[n]);
      check(settled.length > 30 && i < 0 && shown.length === settled.length, `the ${mode} view places every block as the settled document does (${i < 0 ? `${shown.length} for ${settled.length} blocks` : `${shown[i]} for ${settled[i]}`})`);
    } finally {
      await close();
    }
  }
}

// A caption stands under its picture in every section of a document whose pages differ in width.
export async function captionedPictures(browser, port, check, pageErrors) {
  const src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const shown = (attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'image', attrs: { src, width: 300, height: 100 } }] });
  const content = [shown(), shown({ textAlign: 'center' }), shown(opens), shown({ textAlign: 'center' }), shown(opens), shown({ textAlign: 'right' })];
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  collectErrors(page, pageErrors, 'captioned pictures: ');
  await page.addInitScript((kept) => { for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v); }, {
    'edentext-doc': JSON.stringify({ type: 'doc', content }), 'edentext-page-margins': '{"top":2,"bottom":2,"left":2,"right":2}',
    'edentext-hf-sections': '[{"orientation":"landscape"},{"orientation":"portrait"}]',
  });
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await settle(page, true, 60_000, 800);
    await page.evaluate(() => {
      const { editor } = document.querySelector('.tiptap-host .tiptap');
      const at = [];
      editor.state.doc.descendants((node, pos) => { if (node.type.name === 'image') at.push(pos); });
      for (const pos of at.reverse()) editor.chain().setNodeSelection(pos).insertCaption({ category: 'figure', text: 'A' }).run();
    });
    await settle(page, true, 60_000, 800);
    const off = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap .image-node img')].map((img) => {
      const range = document.createRange();
      range.selectNodeContents(img.closest('p').nextElementSibling);
      const picture = img.getBoundingClientRect(), text = range.getBoundingClientRect();
      return Math.round(Math.min(Math.abs(text.left - picture.left), Math.abs(text.left + text.right - picture.left - picture.right) / 2));
    }));
    check(off.length === 6 && off.every((px) => px <= 3), `each caption stands under its picture on portrait, landscape and portrait pages (${JSON.stringify(off)})`);
  } finally {
    await context.close();
  }
}

// A section on a new page without a page setup of its own goes on with the running one: both its
// pages look like the page before them, not like the first page of the setup it goes on with.
export async function continuedSection(browser, port, check, pageErrors) {
  const text = (t, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: t, marks: [{ type: 'insertion', attrs: { id: t, author: 'Di', date: '2026-08-14T10:00:00.000Z' } }] }] });
  const zone = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
  const mark = (t) => ({ watermark: { text: t, angle: 45, color: '#c0c0c0', transparency: 50, font: 'Liberation Sans' } });
  const border = { widthPt: 3, color: '#0000ff', paddingCm: 0.3, pages: 'first' };
  const [margins, marginsFirst] = [{ top: 2, bottom: 2, left: 3, right: 2 }, { top: 5, bottom: 2, left: 5, right: 4 }];
  const pages = [text('one'), text('two', { breakBefore: 'page' }), text('three', opens), text('four', { breakBefore: 'page' })];
  const setups = {
    "the document's setup": [pages, {
      'edentext-page-margins': margins, 'edentext-hf-frames': { marginsFirst }, 'edentext-hf-different-first': true,
      'edentext-header': zone('running'), 'edentext-header-first': zone('opening'),
      'edentext-page-decor': { background: null, border, ...mark('RUN'), marks: { first: mark('FIRST') } },
    }],
    'the setup of the section before': [[text('zero'), { ...pages[0], attrs: opens }, ...pages.slice(1)], {
      'edentext-page-margins': { top: 2, bottom: 2, left: 2, right: 2 },
      'edentext-hf-sections': [{ header: zone('running'), headerFirst: zone('opening'), differentFirstPage: true, margins, marginsFirst, border, marks: { default: mark('RUN'), first: mark('FIRST') } }],
    }],
  };
  for (const [name, [content, kept]] of Object.entries(setups)) {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    collectErrors(page, pageErrors, 'continued section: ');
    await page.addInitScript((all) => { for (const [k, v] of Object.entries(all)) localStorage.setItem(k, JSON.stringify(v)); },
      { ...kept, 'edentext-doc': { type: 'doc', content }, 'edentext-line-numbering': { on: true, interval: 1, distanceCm: null, restart: 'page' } });
    try {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await settle(page, true, 60_000, 800);
      const looks = (await page.evaluate(() => [...document.querySelectorAll('.page-sheet')].map((sheet) => {
        const s = sheet.getBoundingClientRect();
        const on = (sel) => [...document.querySelectorAll(sel)].map((el) => [el, el.getBoundingClientRect()])
          .filter(([, r]) => r.height && r.top + r.height / 2 >= s.top && r.top + r.height / 2 < s.bottom);
        const at = ([, r]) => [r.left - s.left, r.top - s.top].map(Math.round).join();
        return { text: on('.tiptap-host .tiptap > p').map(at).join(' '), border: on('.page-border').length, mark: on('.watermark').map(([el]) => el.textContent.trim()).join(),
          number: on('.line-number').map(at).join(' '), bar: on('.change-bar').map(at).join(' ') };
      }))).slice(-4).map((l) => JSON.stringify(l));
      const [first, running, ...rest] = looks, numbers = (l) => l.match(/\d+/g) ?? [];
      // Within the px rounding moves a place by.
      const same = (l) => l.replace(/\d+/g, '') === running.replace(/\d+/g, '') && numbers(l).every((n, i) => Math.abs(n - numbers(running)[i]) <= 1);
      check(looks.length === 4 && !same(first) && rest.every(same),
        `a new section without a page setup goes on with ${name}, not its first page (${looks.join(' ')})`);
    } finally {
      await context.close();
    }
  }
  // Only Chromium prints to a file.
  if (browser.browserType().name() === 'chromium') {
    await continuedPrint(browser, port, check, pageErrors);
    await widerSectionPrint(browser, port, check, pageErrors);
  }
}

// A section begun mid-page whose text reaches further out than the page's own: in the vector PDF every
// word stands where the editor shows it, as does text, a table or a frame in the margins. The engine drops what is beside the page's area and shrinks the rest.
async function widerSectionPrint(browser, port, check, pageErrors) {
  const word = (t, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: t }] });
  const at = (left, right, more = {}) => ({ top: 2, bottom: 2, left, right, ...more }), mid = { sectionBreak: true }, far = { textAlign: 'right' }, next = { breakBefore: 'page' };
  const rows = (name, n) => Array.from({ length: n }, (_, i) => word(`${name}${i}x`)), item = (content) => ({ type: 'listItem', content: [content] });
  const note = { type: 'noteRef', attrs: { id: 'n', kind: 'footnote' } }, footnote = { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n', kind: 'footnote' }, content: [{ type: 'text', text: 'below' }] }] };
  const table = { type: 'table', content: [{ type: 'tableRow', content: ['cella', 'cellb'].map((t) => ({ type: 'tableCell', content: [word(t)] })) }] };
  const box = (wrap, t) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 120, height: 50, wrap, wrapOffset: 0 }, content: [word(t)] }] });
  const lines = [word('one'), word('two', mid), word('far', far), word('three', next)], zone = (t) => ({ type: 'doc', content: [word(t)] });
  const mirrored = { mirrored: true }, wide = at(1, 1), narrow = at(6, 6);
  const cases = {
    'left side': [at(5, 2), at(2, 2), lines],
    'both sides': [narrow, wide, lines],
    'right-to-left': [at(6, 5), wide, lines.map((p) => ({ ...p, attrs: { ...p.attrs, dir: 'rtl' } })), { 'edentext-page-rtl': true }],
    'landscape': [narrow, wide, lines, { 'edentext-page-orientation': 'landscape' }, { orientation: 'landscape' }],
    'mirrored margins': [at(6, 3, mirrored), at(1, 1, mirrored), [...rows('a', 55), word('two', mid), word('far', far), ...rows('b', 50)]],
    'a first page with margins of its own': [at(3, 2), at(3, 2), lines, { 'edentext-hf-frames': { marginsFirst: narrow }, 'edentext-hf-different-first': true }],
    'a table, frames, a footnote and zones': [narrow, wide, [{ ...word('one'), content: [...word('one').content, note] }, word('two', mid), table, box('left', 'boxed'), box('right', 'framed'), word('three', next), footnote],
      { 'edentext-header': zone('above') }, { header: zone('above') }],
    'a list over the page end': [narrow, wide, [word('one'), { type: 'bulletList', content: Array.from({ length: 70 }, (_, i) => item(word(`i${i}x`, i ? {} : mid))) }]],
  };
  // Hanging into the side margins, a later page's being narrow; a frame past the paper is cut there.
  const deep = at(5, 5), last = word('three', { ...opens, ...next });
  const hung = (left, right, n = 1) => ({ type: 'table', attrs: { marginLeft: left, marginRight: right }, content: Array.from({ length: n }, (_, i) => ({ type: 'tableRow', content: ['l', 'r'].map((t) => ({ type: 'tableCell', content: [word(`${t}${i}x`)] })) })) });
  const over = (x, t) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 120, height: 50, wrap: 'through', wrapFromPage: true, wrapOffset: x, wrapOffsetY: 8 }, content: [word(t)] }, { type: 'text', text: 'beside' }] });
  const margin = {
    'negative indents': [deep, wide, [word('one'), word('in', { indent: -4 }), word('out', { ...far, indentRight: -4 }), last]],
    'a table over the page end': [deep, wide, [word('one'), hung(-3, -3, 70), word('end'), last]],
    'a hanging list over the page end': [deep, wide, [word('one'), { type: 'bulletList', attrs: { indent: -4 }, content: Array.from({ length: 60 }, (_, i) => item(word(`i${i}x`))) }, last]],
    'frames, one past the paper': [deep, wide, [word('one'), over(-4.5, 'boxed'), over(11, 'framed'), over(14.5, 'past'), word('end'), last]],
    'a frame past the paper on the only page': [deep, null, [word('one'), over(14.5, 'past'), word('end')]],
    'text and tables beside mirrored margins': [at(5, 2, mirrored), null, [word('one'), word('in', { indent: -4 }), ...rows('a', 60), hung(-1, -4), ...rows('b', 50)]],
    "text beside a first page's own margins": [at(3, 3), null, [word('one'), word('in', { indent: -4 }), ...rows('a', 55), word('out', { indent: -2 })], { 'edentext-hf-frames': { marginsFirst: narrow }, 'edentext-hf-different-first': true }],
  };
  // In the top and bottom margins, where the engine cuts the text's area: each at its height, on its page alone.
  const colours = ['#0a3c5a', '#5a0a3c'], inMargin = (y, t, more = {}) => ({ type: 'textBox', attrs: { width: 120, height: 50, wrap: 'through', wrapFromPage: true, wrapOffset: t === 'boxed' ? 6 : 11, wrapOffsetY: y, fillColor: colours[t === 'boxed' ? 0 : 1], ...more }, content: [word(t)] });
  const holding = (boxes, attrs = {}) => ({ type: 'paragraph', attrs, content: [...boxes, { type: 'text', text: 'anchor' }] });
  const picture = { type: 'image', attrs: { src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', width: 90, height: 40, anchorPage: 2, wrapOffset: 6, wrapOffsetY: 0.5 } };
  const about = (boxes) => [at(2, 2), null, [...rows('a', 55), holding(boxes), ...rows('b', 60)]];
  const upright = {
    'frames in the top and bottom margin': about([inMargin(0.4, 'boxed'), inMargin(28.2, 'framed')]),
    'frames in those of the first page': [at(2, 2), null, [holding([inMargin(0.4, 'boxed'), inMargin(28.2, 'framed')]), word('end')]],
    'frames partly in them': about([inMargin(1.5, 'boxed'), inMargin(27, 'framed')]),
    'frames over the page before their anchor': [at(2, 2), null, [...rows('a', 46), holding([inMargin(-5, 'boxed', { wrapFromPage: false })], next), word('end')]],
    'turned frames in them': about([inMargin(0.8, 'boxed', { rotation: 30 }), inMargin(26.6, 'framed', { rotation: 30 })]),
    'a page-anchored picture on a later page': [at(2, 2), null, [word('one'), { type: 'paragraph', content: [picture] }, ...rows('a', 90)]],
  };
  // A link's own text is not its frame's: what the margins' picture shows stays told and linked in the text.
  const linked = (id, more) => ({ ...picture, attrs: { ...picture.attrs, anchorPage: null, wrap: 'through', wrapFromPage: true, alt: id, ...more }, marks: [{ type: 'link', attrs: { href: `https://${id}.example/` } }] });
  upright['linked frames in them and in the text'] = about([linked('top'), linked('bottom', { wrapOffsetY: 28 }), linked('within', { wrapOffsetY: 15 }), linked('bound', { anchorPage: 2, wrapOffset: 15 }), inMargin(0.4, 'boxed')]);
  // The notes end where the page does, their last line on it.
  const noted = (t, id) => ({ type: 'paragraph', content: [{ type: 'text', text: t }, { type: 'noteRef', attrs: { id, kind: 'footnote' } }] });
  const noteOf = (id, n) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: Array.from({ length: n }, (_, i) => [{ type: 'text', text: `${id}${i}x` }, { type: 'hardBreak' }]).flat().slice(0, -1) });
  upright['footnotes, one over three pages'] = [at(2, 2), null, [noted('refa', 'n'), noted('refb', 'm'), ...rows('a', 90), { type: 'noteSection', content: [noteOf('n', 2), noteOf('m', 110)] }]];
  // A page aligned at the centre, the bottom or spread: its text, columns and frames where the page moves them, its notes at the foot.
  const before = (t, ...boxes) => ({ type: 'paragraph', content: [...boxes, { type: 'text', text: t }] });
  upright['text aligned at the centre, the bottom and spread'] = [at(2, 2), null, [noted('cova', 'n'), before('covb', inMargin(3, 'boxed', { wrapFromPage: false, wrap: 'left' })), before('covc', inMargin(0, 'inline', { wrap: null, fillColor: null })), word('covd'),
    word('bota', opens), word('botb'), word('botc', next), table, word('spra', opens), noted('sprb', 'm'), { type: 'columns', attrs: { count: 2 }, content: rows('k', 7) }, word('sprc'),
    word('pagea', opens), before('pageb', inMargin(15, 'framed')), word('topa', opens), { type: 'noteSection', content: [noteOf('n', 2), noteOf('m', 1)] }],
  { 'edentext-page-valign': 'center', 'edentext-hf-sections': ['bottom', 'both', 'center', null].map((vAlign) => ({ vAlign })) }];
  const told = { 'linked frames in them and in the text': { alts: 'bottom,bound,boxed,top,within', links: 'bottom 2 dot,bound 2 dot,top 2 dot,within 2 whole' } };
  for (const [name, [margins, own, content, kept = {}, set = {}]] of Object.entries({ ...cases, ...margin, ...upright })) {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    collectErrors(page, pageErrors, 'wider section: ');
    await page.addInitScript((all) => { for (const [k, v] of Object.entries(all)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); },
      { 'edentext-page-margins': margins, 'edentext-hf-sections': own ? [{ margins: own, ...set }] : [], ...kept, 'edentext-doc': { type: 'doc', content } });
    try {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await settle(page, true, 60_000, 800);
      const words = await page.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect()), range = document.createRange(), found = [];
        const walker = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const text = walker.currentNode.data.trim();
          if (!/^[a-z]+\d*x?$/.test(text) || walker.currentNode.parentElement.closest('.ProseMirror-widget')) continue;
          range.selectNodeContents(walker.currentNode);
          const r = range.getBoundingClientRect(), on = sheets.findLastIndex((s) => r.top >= s.top);
          if (r.left >= sheets[on].right) continue;
          const turned = !!walker.currentNode.parentElement.closest('.textbox-rotor[style*="rotate("]:not([style*="rotate(0deg)"])');
          found.push({ text, on, x: (r.left - sheets[on].left) * 0.75, y: (r.top - sheets[on].top) * 0.75, size: parseFloat(getComputedStyle(walker.currentNode.parentElement).fontSize) * 0.75, turned });
        }
        return found;
      });
      const html = await vectorHtml(page), sheet = await context.newPage();
      await sheet.setContent(html, { waitUntil: 'load' });
      const bytes = await sheet.pdf({ preferCSSPageSize: true, tagged: true }), printed = pdfPages(bytes);
      if (told[name]) {
        const objects = new Map([...bytes.toString('latin1').matchAll(/(?:^|\n)(\d+) 0 obj\s*(.*?)\s*endobj/gs)].map((m) => [m[1], m[2]]));
        const links = [...objects.values()].filter((o) => /\/Type\s*\/Page\b/.test(o)).flatMap((o, i) => [...(o.match(/\/Annots\s*\[(.*?)\]/s)?.[1] ?? '').matchAll(/(\d+) 0 R/g)].map((m) => {
          const link = objects.get(m[1]), box = link.match(/\/Rect\s*\[(.*?)\]/s)[1].trim().split(/\s+/).map(Number);
          return `${link.match(/https:\/\/(\w+)/)?.[1]} ${i + 1} ${box[2] - box[0] > 60 ? 'whole' : 'dot'}`;
        }));
        const alts = [...objects.values()].flatMap((o) => o.match(/\/Alt\s*\((.*?)\)/)?.[1] ?? []);
        const high = await page.evaluate(() => (document.querySelector('.tiptap-host .image-node[data-anchor-page]').getBoundingClientRect().top - document.querySelectorAll('.page-sheet')[1].getBoundingClientRect().top) / 96 * 2.54);
        check(String(alts.sort()) === told[name].alts && String(links.sort()) === told[name].links, `the vector PDF tags and links ${name} (${alts}; ${links})`);
        check(Math.abs(high - 0.5) < 0.05, `a linked picture bound to a page stands on it at its height (${high.toFixed(2)} cm)`);
      }
      const off = words.flatMap(({ text, on, x, y, size, turned }) => {
        // A kerned word is drawn in several runs.
        const run = printed[on]?.runs.find((r, i, all) => r.text.trim() && all.slice(i, i + 8).filter((o) => Math.abs(o.y - r.y) < 1).map((o) => o.text).join('').trim().startsWith(text));
        if (name in upright) {
          const fill = text === 'boxed' || text === 'framed' ? colours[text === 'boxed' ? 0 : 1].match(/\w\w/g).map((v) => String(parseInt(v, 16) / 255).slice(1, 5)).join('\\d* 0?') : null;
          const beside = fill ? printed.flatMap(({ paints }, i) => (i !== on && new RegExp(fill).test(paints) ? [i + 1] : [])) : [];
          if (beside.length) return [`${text} also on page ${beside}`];
          if (turned) return printed[on]?.text.replace(/\s/g, '').includes(text) ? [] : [`${text} missing on page ${on + 1}`];
          // A line's baseline stands 0.9 of the font's size below its top.
          if (run && Math.abs(run.y - y - 0.9 * size) > 1.5) return [`${text} ${(run.y - y - 0.9 * size).toFixed(1)} pt off its height`];
        }
        return !run ? [`${text} missing on page ${on + 1}`] : Math.abs(run.x - x) > 1 ? [`${text} at ${run.x.toFixed(1)} for ${x.toFixed(1)} pt`] : [];
      });
      if (printed.some(({ text }) => text.includes('¶'))) off.push('a paragraph mark in the text');
      check(words.length > 2 && !off.length && printed.length === Math.max(...words.map((w) => w.on)) + 1, `the vector PDF has all text of ${name in upright ? 'the page with' : name in margin ? 'the side margins' : 'a section begun mid-page and wider than the page'}, ${name} (${off.length} of ${words.length} off: ${off.slice(0, 3).join('; ')})`);
    } finally {
      await context.close();
    }
  }
}

// The same in the vector PDF: a first section of one page, then one of two pages without a page
// setup of its own, or beginning on that page. Also: text wider than the page's own is not cut.
async function continuedPrint(browser, port, check, pageErrors) {
  const text = (t, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: t }] });
  const zone = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
  const border = { widthPt: 3, color: '#0000ff', paddingCm: 0.3, pages: 'first' }, next = { breakBefore: 'page' };
  const [margins, marginsFirst] = [{ top: 2, bottom: 2, left: 3, right: 2 }, { top: 5, bottom: 2, left: 5, right: 4 }];
  const stored = { 'edentext-page-margins': { top: 2, bottom: 2, left: 2, right: 2 }, 'edentext-hf-sections': [{ header: zone('running'), headerFirst: zone('opening'), differentFirstPage: true, margins, marginsFirst, border }] };
  const own = { 'edentext-page-margins': margins, 'edentext-hf-frames': { marginsFirst }, 'edentext-hf-different-first': true,
    'edentext-header': zone('running'), 'edentext-header-first': zone('opening'), 'edentext-page-decor': { background: null, border, watermark: null } };
  const pages = [text('three', opens), text('four', next)], onPage = [text('three', { sectionBreak: true }), text('four', next)];
  const first = 'opening 5.0 one 5.0/5.0 border', three = 'running 3.0 three 3.0/2.0', four = 'running 3.0 four 3.0/2.0';
  const cases = {
    "the document's setup": [[text('one'), ...pages], own, [first, three, four]],
    'the setup of the section before': [[text('zero'), text('one', opens), ...pages], stored, [first, three, four]],
    'that setup from the middle of its page': [[text('zero'), text('one', opens), ...onPage], stored, ['opening 5.0 one 5.0/5.0 three 3.0/5.5 border', four]],
  };
  for (const [name, [content, kept, want]] of Object.entries(cases)) {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    collectErrors(page, pageErrors, 'continued print: ');
    await page.addInitScript((all) => { for (const [k, v] of Object.entries(all)) localStorage.setItem(k, JSON.stringify(v)); }, { ...kept, 'edentext-doc': { type: 'doc', content } });
    try {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await settle(page, true, 60_000, 800);
      const html = await vectorHtml(page), sheet = await context.newPage();
      await sheet.setContent(html, { waitUntil: 'load' });
      const cm = (pt) => pt / 72 * 2.54;
      // A line's baseline stands 0.38 cm below its top.
      const printed = pdfPages(await sheet.pdf({ preferCSSPageSize: true })).slice(-want.length).map(({ runs, paints }) => {
        const lines = new Map();
        for (const { text: t, x, y } of runs) if (t.trim()) { const k = Math.round(y), l = lines.get(k); lines.set(k, l ? { ...l, t: l.t + t } : { t, x, y }); }
        const said = [...lines.values()].sort((a, b) => a.y - b.y).map(({ t, x, y }) => `${t} ${cm(x).toFixed(1)}${/ing$/.test(t) ? '' : `/${(cm(y) - 0.38).toFixed(1)}`}`);
        return said.concat(/\b0 0 1 RG\b/.test(paints) ? 'border' : []).join(' ');
      });
      check(printed.join('; ') === want.join('; '), `the vector PDF goes on with ${name}, not its first page (${printed.join('; ')})`);
    } finally {
      await context.close();
    }
  }
}

// The paper stays unpainted until the editor is in it: Chromium pays for one first painted
// empty with a slower frame on every key of a long document.
export async function emptyPaper(browser, port, check, pageErrors) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  collectErrors(page, pageErrors, 'empty paper: ');
  await page.addInitScript(() => {
    new MutationObserver((_, seen) => {
      const paper = document.querySelector('.paper');
      if (!paper) return;
      seen.disconnect();
      window.__paper = [paper.querySelector('.tiptap') ? 'with editor' : 'empty', getComputedStyle(paper).visibility];
    }).observe(document, { childList: true, subtree: true });
  });
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await settle(page, true, 60_000, 800);
    const seen = await page.evaluate(() => [...window.__paper, getComputedStyle(document.querySelector('.paper')).visibility]);
    check(seen.join() === 'empty,hidden,visible', `the paper shows only once the editor is in it (${seen})`);
  } finally {
    await context.close();
  }
}
