// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Every picture of a page shows the words that stand on it, where they stand, footnotes, endnotes and
// a picture held to the page included: the print preview, the navigator's thumbnails, the raster PDF and the raster print.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/pageCopies.mjs [part of a name]`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';
import { doc, HOST, settings } from './endnotes.mjs';

const inColumns = (body) => {
  const notes = body.content.at(-1), text = body.content.slice(0, -1);
  return { ...body, content: [text[0], { type: 'columns', attrs: { columnCount: 2 }, content: text.slice(1, -1) }, text.at(-1), notes] };
};
// A blue picture at the document's start that a file holds to page `anchorPage`.
const withPagedPicture = (anchorPage, body) => {
  const src = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#0000c0"/></svg>')}`;
  const picture = { type: 'image', attrs: { src, width: 200, height: 100, wrap: 'through', anchorPage, wrapOffset: 5, wrapOffsetY: 0.4 } };
  return { ...body, content: [{ type: 'paragraph', content: [picture] }, ...body.content] };
};
const DOCS = {
  'a picture held to a later page': [settings(true), () => withPagedPicture(4, doc(40, 60, { foot: 5 }))],
  'footnotes on every page': [settings(true), () => doc(40, 60, { foot: 2 })],
  'footnotes, endnotes below the text': [settings(true), () => doc(40, 60, { foot: 3, end: 2, long: 40 })],
  'footnotes, endnotes on their own page': [settings(false), () => doc(40, 60, { foot: 3, end: 2, long: 40 })],
  'a long document': [settings(false), () => withPagedPicture(30, doc(140, 60, { foot: 3, end: 2, long: 40 }))],
  'footnotes of a column section': [settings(true), () => inColumns(doc(40, 60, { foot: 3, end: 5 }))],
};

// In the page: each `k…k` word and picture of `root` inside `frame`, as [x, y, width, height] in the sheet's own px.
export const wordsIn = `(root, frame, width) => {
  const range = document.createRange(), at = frame.getBoundingClientRect(), k = at.width / width, out = {};
  for (let t, w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
    for (const m of t.data.matchAll(/k(\\d+)k/g)) {
      range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
      const r = range.getBoundingClientRect();
      if (r.width && r.top >= at.top - 1 && r.bottom <= at.bottom + 1) out[m[1]] = [(r.left - at.left) / k, (r.top - at.top) / k, r.width / k, r.height / k];
    }
  }
  root.querySelectorAll('.image-node img').forEach((img, i) => {
    const r = img.getBoundingClientRect();
    if (r.width && r.top >= at.top && r.bottom <= at.bottom) out['picture' + i] = [(r.left - at.left) / k, (r.top - at.top) / k, r.width / k, r.height / k];
  });
  return out;
}`;
export const live = (page) => page.evaluate(([host, fn]) => {
  const words = (0, eval)(fn), root = document.querySelector(host);
  return [...document.querySelectorAll('.paper-scaler .page-sheet')].map((s) => words(root, s, s.offsetWidth));
}, [HOST, wordsIn]);

// What a copy leaves out, adds or sets elsewhere, over all pages.
export function apart(pages, copies) {
  const wrong = [];
  pages.forEach((want, i) => {
    const got = copies[i] ?? {};
    for (const k of new Set([...Object.keys(want), ...Object.keys(got)])) {
      const a = want[k], b = got[k];
      if (!a || !b || Math.abs(a[0] - b[0]) > 3 || Math.abs(a[1] - b[1]) > 3) wrong.push(`${i + 1}:${k} ${!b ? 'missing' : !a ? 'extra' : `${Math.round(b[0] - a[0])},${Math.round(b[1] - a[1])}`}`);
    }
  });
  return { pages: pages.length, words: pages.reduce((n, p) => n + Object.keys(p).length, 0), wrong: wrong.length, first: wrong.slice(0, 4) };
}

export async function preview(page, count) {
  await page.click('.ribbon-tab-file');
  await page.click('[data-cmd="printPreview"]');
  const out = [];
  for (let i = 1; i <= count; i++) {
    await page.waitForSelector(`.print-preview [data-print-page="${i}"] .paper .tiptap`, { timeout: 30_000 });
    await page.waitForTimeout(80);
    out.push(await page.evaluate(([i, fn]) => {
      const cell = document.querySelector(`.print-preview [data-print-page="${i}"]`), paper = cell.querySelector('.paper');
      return (0, eval)(fn)(paper, cell, paper.querySelector('.page-sheet').offsetWidth);
    }, [i, wordsIn]));
    if (i < count) await page.locator('.print-preview .bar button').nth(1).click();
  }
  return out;
}

export async function thumbnails(page, count) {
  await page.evaluate((s) => document.querySelector(s).editor.commands.focus(), HOST);
  await page.keyboard.press('F5');
  await page.click('.navigator-pane [role="tab"]#nav-tab-pages');
  const out = [];
  for (let i = 1; i <= count; i++) {
    const tile = `.thumbs .tile[data-page="${i}"]`;
    for (let n = 0; n < 40 && !(await page.locator(tile).count()); n++) {
      await page.evaluate(() => { document.querySelector('.thumbs').scrollTop += 150; });
      await page.waitForTimeout(50);
    }
    await page.waitForSelector(`${tile} .paper .tiptap`, { state: 'attached', timeout: 10_000 });
    await page.waitForTimeout(80);
    out.push(await page.evaluate(([tile, fn]) => {
      const sheet = document.querySelector(`${tile} .sheet`), paper = sheet.querySelector('.paper');
      return (0, eval)(fn)(paper, sheet, paper.querySelector('.page-sheet').offsetWidth);
    }, [tile, wordsIn]));
  }
  await page.keyboard.press('F5');
  return out;
}

// A search lists the page a footnote's word stands on and marks the word in its thumbnail.
async function searched(page) {
  await page.keyboard.press('F5');
  const [word, sheet] = await page.evaluate((host) => {
    const note = document.querySelectorAll(`${host} .note[data-note-kind="footnote"]`)[2], at = note.getBoundingClientRect().top;
    return [/k\d+k\w*/.exec(note.textContent)[0], [...document.querySelectorAll('.paper-scaler .page-sheet')].findIndex((s) => at < s.getBoundingClientRect().bottom) + 1];
  }, HOST);
  await page.locator('.navigator-pane input[type="search"], .navigator-pane input[type="text"]').first().fill(word);
  await page.waitForTimeout(600);
  await page.click('.navigator-pane [role="tab"]#nav-tab-pages');
  await page.waitForFunction(() => CSS.highlights?.get('search-match-thumb')?.size, null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll('.thumbs .tile').length === 1, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
  const got = await page.evaluate(() => ({
    tiles: [...document.querySelectorAll('.thumbs .tile')].map((t) => +t.dataset.page),
    marked: [...CSS.highlights?.get('search-match-thumb') ?? []].filter((r) => r.startContainer.isConnected).map((r) => { const at = document.createRange(); at.setStart(r.startContainer, r.startOffset); at.setEnd(r.endContainer, r.endOffset); return at.toString(); }),
  }));
  await page.locator('.navigator-pane input[type="search"], .navigator-pane input[type="text"]').first().fill('');
  await page.keyboard.press('F5');
  return { word, sheet, ...got };
}

// The share of each page's words that have ink in its picture, by the source of the pictures.
export const inked = (page, pages, from) => page.evaluate(async ([pages, from]) => {
  let blobs;
  if (from === 'print') {
    const srcs = [...new DOMParser().parseFromString(window.__printHtml, 'text/html').images].map((i) => i.src);
    blobs = await Promise.all(srcs.map((s) => fetch(s).then((r) => r.blob())));
  } else {
    const bytes = window.__pdfBytes, text = new TextDecoder('latin1').decode(bytes);
    blobs = [...text.matchAll(/\/DCTDecode[\s\S]*?stream\r?\n/g)].map((m) => {
      const start = m.index + m[0].length;
      return new Blob([bytes.slice(start, text.indexOf('endstream', start))], { type: 'image/jpeg' });
    });
  }
  const blank = [];
  for (const [i, words] of pages.entries()) {
    if (!blobs[i]) { blank.push(`${i + 1}: no picture`); continue; }
    const img = await createImageBitmap(blobs[i]), cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const k = img.width / document.querySelectorAll('.paper-scaler .page-sheet')[i].offsetWidth;
    for (const [w, [x, y, wd, h]] of Object.entries(words)) {
      const { data } = ctx.getImageData(Math.round(x * k), Math.round(y * k), Math.max(1, Math.round(wd * k)), Math.max(1, Math.round(h * k)));
      let dark = 0;
      for (let p = 0; p < data.length; p += 4) if (data[p] < 130) dark++;
      if (dark < 8) blank.push(`${i + 1}:${w}`);
    }
  }
  return { pages: pages.length, pictures: blobs.length, blank: blank.length, first: blank.slice(0, 4) };
}, [pages, from]);

export async function rasterPdf(page) {
  await page.evaluate(() => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = new Uint8Array(buf); }; });
  await page.click('.ribbon-tab-file');
  await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]');
  await page.check('dialog[open] input[name="pdf-kind"][value="raster"]');
  await page.click('dialog[open] [data-pdf-export-go]');
  await page.waitForFunction(() => window.__pdfBytes, null, { timeout: 120_000 });
}

export async function pageCopies(browser, port, check, pageErrors, only = '') {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'page copies: ');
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
      const pages = await live(page), ok = (r) => r.pages > 3 && r.words > 500 && !r.wrong;
      const shown = apart(pages, await preview(page, pages.length));
      check(ok(shown), `the print preview shows each page's words in their place: ${name} (${JSON.stringify(shown)})`);
      // Each list of the preview stands on its label's line.
      const off = await page.evaluate(() => [...document.querySelectorAll('.print-preview label.row')].map((l) => {
        const [a, b] = [l.querySelector('span'), l.querySelector('select')].map((e) => e.getBoundingClientRect());
        return Math.round(Math.abs((a.top + a.bottom - b.top - b.bottom) / 2));
      }));
      check(off.length > 1 && off.every((d) => d <= 4), `the print preview's lists stand beside their labels: ${name} (${off} px)`);
      // Its Print… button prints the pages as pictures.
      await page.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (h) => { window.__printHtml = h; }; });
      await page.click('.print-preview [data-print-go]');
      await page.waitForFunction(() => window.__printHtml, null, { timeout: 120_000 });
      const print = await inked(page, pages, 'print');
      check(print.pictures === pages.length && !print.blank, `the raster print draws each page's words: ${name} (${JSON.stringify(print)})`);
      const small = apart(pages, await thumbnails(page, pages.length));
      check(ok(small), `the thumbnails show each page's words in their place: ${name} (${JSON.stringify(small)})`);
      if (name === 'footnotes on every page') {
        const hit = await searched(page);
        check(`${hit.tiles}` === `${hit.sheet}` && `${hit.marked}` === hit.word, `a search marks a footnote's word in its page's thumbnail (${JSON.stringify(hit)})`);
      }
      await rasterPdf(page);
      const pdf = await inked(page, pages, 'pdf');
      check(pdf.pictures === pages.length && !pdf.blank, `the raster PDF draws each page's words: ${name} (${JSON.stringify(pdf)})`);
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
    await pageCopies(browser, port, check, pageErrors, process.argv[2]);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
