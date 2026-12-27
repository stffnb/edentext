// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A portrait section and a landscape one, each with its own header and footer (the
// landscape one with a first-page header), through the raster PDF, the raster print and
// the vector PDF: every page must come out on its section's paper with its section's zones.
// The print pages are printed by Chromium itself (`page.pdf`), as the desktop app does;
// Playwright prints to PDF in Chromium only, so elsewhere the raster print's sheets are read
// from its laid-out page and the vector print, which the engine paginates, goes unchecked.
import { zipSync, strToU8 } from 'fflate';
import { MOD, settle } from '../browser.mjs';
import { pdfPages } from './pdfPages.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const para = (text, sectPr = '') => `<w:p>${sectPr ? `<w:pPr>${sectPr}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const zone = (tag, text) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${tag} ${W}>${para(text)}</w:${tag}>`;
const sectPr = (refs, landscape) => `<w:sectPr>${refs}`
  + (landscape ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' : '<w:pgSz w:w="11906" w:h="16838"/>')
  + '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>'
  + (refs.includes('w:type="first"') ? '<w:titlePg/>' : '') + '</w:sectPr>';

// A recorded insertion and deletion, for what Print markup prints (`checkPrintMarkup`).
const REV = 'w:author="Ann" w:date="2026-01-01T00:00:00Z"';
const changed = '<w:p><w:r><w:t xml:space="preserve">Portrait body 1 </w:t></w:r>'
  + `<w:ins w:id="1" ${REV}><w:r><w:t>Insertedword</w:t></w:r></w:ins>`
  + `<w:del w:id="2" ${REV}><w:r><w:delText>Struckword</w:delText></w:r></w:del></w:p>`;

export function sectionsDocx() {
  const portrait = [changed, ...Array.from({ length: 3 }, (_, i) => para(`Portrait body ${i + 2}`))];
  const landscape = Array.from({ length: 50 }, (_, i) => para(`Landscape body ${i + 1}`));
  const ref = (kind, type, id) => `<w:${kind}Reference w:type="${type}" r:id="${id}"/>`;
  // Hidden text that, printed, takes the portrait section onto a second page.
  const hidden = `<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>${'Concealed words '.repeat(400)}</w:t></w:r></w:p>`;
  const body = [
    ...portrait.slice(0, -1),
    hidden,
    para('Portrait body 4', sectPr(ref('header', 'default', 'h1') + ref('footer', 'default', 'f1'), false)),
    ...landscape,
    sectPr(ref('header', 'default', 'h2') + ref('header', 'first', 'h3') + ref('footer', 'default', 'f2'), true),
  ].join('');
  const parts = { h1: ['header', 'Header Portrait'], f1: ['footer', 'Footer Portrait'], h2: ['header', 'Header Landscape'], h3: ['header', 'First Landscape'], f2: ['footer', 'Footer Landscape'] };
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
      + Object.entries(parts).map(([id, [tag]]) => `<Override PartName="/word/${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${tag}+xml"/>`).join('')
      + '</Types>',
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + `<Relationship Id="s" Type="${REL}/styles" Target="styles.xml"/>`
      + Object.entries(parts).map(([id, [tag]]) => `<Relationship Id="${id}" Type="${REL}/${tag}" Target="${id}.xml"/>`).join('') + '</Relationships>',
    // Its own empty defaults, or Word's spacing would stand in for them.
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}><w:docDefaults><w:rPrDefault/><w:pPrDefault/></w:docDefaults></w:styles>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
    ...Object.fromEntries(Object.entries(parts).map(([id, [tag, text]]) => [`word/${id}.xml`, zone(tag === 'header' ? 'hdr' : 'ftr', text)])),
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}

const A4 = [595.28, 841.89];
const near = (a, b) => Math.abs(a - b) < 1.5;
const landscapeA4 = (p) => near(p.w, A4[1]) && near(p.h, A4[0]);
const portraitA4 = (p) => near(p.w, A4[0]) && near(p.h, A4[1]);
const sizes = (pages) => pages.map((p) => `${Math.round(p.w)}x${Math.round(p.h)}`).join(' ');
const zones = (pages) => pages.map((p) => p.text.match(/(Header|First|Footer) ?\w+/g)?.join('+') ?? '-').join(' | ');

// How far each preview page's first block sits from where it sits on the live paper, in
// page px: a copy is sized once laid out, even when made before its window opened.
export async function previewDrift(pg) {
  await pg.waitForSelector('.print-preview [data-print-page] .paper', { timeout: 15_000 });
  return pg.evaluate(() => [...document.querySelectorAll('.print-preview [data-print-page]')].map((cell) => {
    const copy = cell.querySelector('.paper');
    const standIn = copy?.querySelector('[data-strip-top]');
    const block = standIn?.nextElementSibling;
    if (!block) return 0;
    const box = copy.getBoundingClientRect();
    const scale = box.width / copy.offsetWidth;
    return Math.round(Math.abs((block.getBoundingClientRect().top - box.top) / scale - +standIn.dataset.stripTop));
  }));
}

// The print page an export hands to the seam, printed in a page of the app's origin, whose
// font and picture URLs it resolves; outside Chromium its sheets (`.pg`) as laid out, if any.
// A desktop page (`desktopPage`) hands it to its printer stand-in instead.
async function printed(browser, page, port, click, keep) {
  await page.evaluate(() => { window.__printHtml = null; if (!window.edentextDesktop) window.__edentextPrintSink = (html) => { window.__printHtml = html; }; });
  await click();
  await page.waitForFunction(() => window.__printHtml, null, { timeout: 60_000 });
  // The page images are blob: URLs only this page can read: they travel as data URLs.
  const html = await page.evaluate(async () => {
    let html = window.__printHtml;
    for (const url of new Set(html.match(/blob:[^"]+/g) ?? [])) {
      const blob = await fetch(url).then((r) => r.blob());
      const data = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
      html = html.split(url).join(data);
    }
    delete window.__edentextPrintSink;
    window.__printDone?.();
    return html;
  });
  if (keep) keep.html = html;
  const pp = await browser.newPage();
  try {
    await pp.goto(`http://localhost:${port}/licenses.txt`);
    await pp.evaluate((h) => { document.open(); document.write(h); document.close(); }, html);
    await pp.waitForFunction(() => document.readyState === 'complete' && [...document.images].every((i) => i.complete));
    await pp.evaluate(() => document.fonts.ready);
    if (browser.browserType().name() === 'chromium') return pdfPages(await pp.pdf({ preferCSSPageSize: true }));
    const sheets = await pp.evaluate(() => [...document.querySelectorAll('.pg')]
      .map((el) => { const r = el.getBoundingClientRect(); return { w: r.width * 0.75, h: r.height * 0.75, text: '' }; }));
    return sheets.length ? sheets : null;
  } finally {
    await pp.close();
  }
}

export async function checkSectionPdfs({ browser, page, port, check }) {
  await page.setInputFiles('input.file-input[accept*=".odt"]',
    { name: 'sections.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: sectionsDocx() });
  await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Landscape body 50'), null, { timeout: 30_000 });
  await settle(page, true);
  const fileTab = () => page.click('.ribbon-tab-file');

  // Raster PDF: the editor's own pages, each cropped from its own sheet.
  await page.evaluate(() => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = Array.from(new Uint8Array(buf)); }; });
  await fileTab();
  await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]'); await page.check('dialog[open] input[name="pdf-kind"][value="raster"]'); await page.click('dialog[open] [data-pdf-export-go]');
  await page.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 });
  const raster = pdfPages(Buffer.from(await page.evaluate(() => window.__pdfBytes)));  await page.evaluate(() => { window.__pdfBytes = null; });
  const [p1, p2, ...rest] = raster;
  check(raster.length >= 3 && portraitA4(p1) && raster.slice(1).every(landscapeA4),
    `raster PDF: each page on its section's paper (${sizes(raster)})`);
  check(/Header Portrait/.test(p1?.text) && /Footer Portrait/.test(p1?.text) && !/Landscape/.test(p1?.text)
    && /First Landscape/.test(p2?.text) && !/Header Landscape|Portrait/.test(p2?.text)
    && rest.length > 0 && rest.every((p) => /Header Landscape/.test(p.text) && /Footer Landscape/.test(p.text) && !/Portrait/.test(p.text)),
  `raster PDF: each page shows its own section's header and footer (${zones(raster)})`);

  // Raster print: Ctrl/Cmd+P goes straight to the browser's print dialog with every page,
  // opening no window of ours; the same sheets as named pages.
  const kept = {};
  const print = await printed(browser, page, port, () => page.keyboard.press(`${MOD}+p`), kept);
  check(print.length === raster.length && print.every((p, i) => near(p.w, raster[i].w) && near(p.h, raster[i].h)),
    `raster print: each page on its section's paper (${sizes(print)})`);
  check(await page.evaluate(() => !document.querySelector('dialog[open]')) && !/grayscale/.test(kept.html),
    'Ctrl/Cmd+P prints with the default options and opens no window of ours');
  // Without the seam, File ▸ Print reaches the print frame's own print(): the browser's dialog.
  await page.evaluate(() => {
    window.__printCalled = false;
    window.__printSeen = new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach((n) => {
      if (n instanceof HTMLIFrameElement) n.contentWindow.print = () => { window.__printCalled = true; };
    })));
    window.__printSeen.observe(document.body, { childList: true });
  });
  await fileTab();
  await page.click('button[data-cmd="print"]');
  const called = await page.waitForFunction(() => window.__printCalled, null, { timeout: 60_000 }).then(() => true, () => false);
  await page.evaluate(() => window.__printSeen.disconnect());
  check(called && await page.evaluate(() => !document.querySelector('dialog[open]')), 'File ▸ Print calls the browser\'s print() directly');

  await checkPrintOptions({ browser, page, port, check, raster, fileTab });
  await checkDesktopPrint({ browser, port, check, raster });
  await checkPrintMarkup({ browser, page, port, check, fileTab });

  // Vector PDF: the browser paginates; a section's named page carries paper and zones.
  const vectorPage = {};
  const vector = await printed(browser, page, port, async () => { await fileTab(); await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]'); await page.check('dialog[open] input[name="pdf-kind"][value="vector"]'); await page.click('dialog[open] [data-pdf-export-go]'); }, vectorPage);
  // The engine lays the text out in the document's own styles, as the editor does.
  const sheet = await page.evaluate(() => document.getElementById('document-styles')?.textContent ?? '');
  check(sheet.length > 0 && vectorPage.html.includes(sheet), 'vector PDF: the print page carries the document\'s styles');
  if (!vector) return;
  const land = vector.filter((p) => /Landscape body/.test(p.text));
  check(!vector.some((p) => p.text.includes('¶')), 'vector PDF: no paragraph mark in the text');
  check(vector.length >= 2 && portraitA4(vector[0]) && /Header Portrait/.test(vector[0].text) && /Footer Portrait/.test(vector[0].text)
    && land.length > 1 && land.every((p) => landscapeA4(p) && !/Portrait/.test(p.text)) && /First Landscape/.test(land[0].text) && !/Header Landscape/.test(land[0].text)
    && land.slice(1).every((p) => /Header Landscape/.test(p.text) && /Footer Landscape/.test(p.text)),
  `vector PDF: each section's pages on its paper with its header and footer (${sizes(vector)}; ${zones(vector)})`);
}

// The print preview's options over the same portrait-then-landscape document
// (`printLayout.ts`). The preview counts the sheets the print then makes, each on the paper
// the options give it. `pg` is the browser page or the desktop stand-in.
function optionRunner({ browser, pg, port, check, open, desktop }) {
  return async (label, set, want) => {
    const kept = {};
    let previewed = '';
    const pdf = await printed(browser, pg, port, async () => {
      await open();
      await pg.waitForSelector('[data-print-go]');
      // The dialog keeps its settings between openings: each case starts from the defaults.
      await pg.selectOption('[data-print-parity]', 'all');
      await pg.check('.print-preview input[name="print-pages"][value="all"]');
      await pg.selectOption('[data-print-per-sheet]', '1');
      for (const box of ['[data-print-reverse]', '[data-print-gray]', '[data-print-hidden]']) await pg.uncheck(box);
      await set();
      await pg.waitForFunction(() => document.querySelector('[data-print-sheet] .cell'), null, { timeout: 15_000 });
      previewed = await pg.textContent('[data-print-count]');
      await pg.click('[data-print-go]');
    }, kept);
    const imgs = [...kept.html.matchAll(/<img[^>]*?style="([^"]*)"/g)].map((m) => m[1]);
    check(want(pdf, imgs, kept.html) && new RegExp(`\\b${pdf.length}\\b`).test(previewed),
      `${desktop ? 'desktop ' : ''}print options, ${label} (${sizes(pdf)}; preview "${previewed}")`);
  };
}

// In a browser the preview has the desktop window's options but printer, copies and sides,
// which the browser's dialog asks once its Print… opens it.
async function checkPrintOptions({ browser, page, port, check, raster, fileTab }) {
  const n = raster.length;
  const open = async () => { await fileTab(); await page.click('button[data-cmd="printPreview"]'); };
  const run = optionRunner({ browser, pg: page, port, check, open });
  await open();
  await page.waitForSelector('[data-print-go]');
  const drift = await previewDrift(page);
  check(drift.every((d) => d <= 1), `print preview: each page's text sits where the editor has it (off by ${drift} px)`);
  check(await page.locator('.print-preview :is([data-print-printer], [data-print-copies], [data-print-duplex])').count() === 0
    && await page.locator('.print-preview :is([data-print-range], [data-print-per-sheet])').count() === 2
    && /…$/.test((await page.textContent('[data-print-go]')).trim()),
  'print preview: range and pages per sheet here, printer, copies and sides left to the browser\'s dialog, Print… leads there');
  // The markup mode depends on Print markup: greyed out and out of the Tab order while it is off.
  const mode = '[data-print-markup-mode]';
  await page.uncheck('[data-print-markup]');
  const off = await page.isDisabled(mode);
  await page.check('[data-print-markup]');
  check(off && await page.isEnabled(mode), `print preview: Markup is disabled while Print markup is off (${off}), enabled again with it`);
  // A typed range is what the preview shows, and garbage only marks the field.
  await page.fill('[data-print-range]', 'x-');
  const bad = await page.getAttribute('[data-print-range]', 'aria-invalid') === 'true' && await page.isDisabled('[data-print-go]');
  await page.fill('[data-print-range]', '2-3');
  await page.selectOption('[data-print-parity]', 'even');
  await page.waitForFunction(() => document.querySelector('[data-print-page]')?.getAttribute('data-print-page') === '2', null, { timeout: 15_000 });
  check(bad && /\b1\D+1\b/.test(await page.textContent('[data-print-count]')),
    `print preview: a bad range marks its field and blocks Print (${bad}); 2-3, even, previews page 2 alone`);
  await page.selectOption('[data-print-parity]', 'all');
  await page.keyboard.press('Escape');
  await run('reversed', () => page.check('[data-print-reverse]'),
    (pdf) => pdf.length === n && landscapeA4(pdf[0]) && portraitA4(pdf[n - 1]));
  // Range, odd or even and pages per sheet combine as on the desktop.
  await run('pages 2-3, even', async () => {
    await page.fill('[data-print-range]', '2-3');
    await page.selectOption('[data-print-parity]', 'even');
  }, (pdf) => pdf.length === 1 && landscapeA4(pdf[0]));
  await run('pages 1-2, two to a sheet', async () => {
    await page.fill('[data-print-range]', '1-2');
    await page.selectOption('[data-print-per-sheet]', '2');
  }, (pdf, imgs) => pdf.length === 1 && landscapeA4(pdf[0]) && imgs.length === 2);
  const odd = Math.ceil(n / 2);
  await run('odd pages, grayscale', async () => {
    await page.selectOption('[data-print-parity]', 'odd');
    await page.check('[data-print-gray]');
  }, (pdf, imgs, html) => pdf.length === odd && portraitA4(pdf[0]) && /grayscale\(1\)/.test(html));
  // Hidden text printed: laid out as the formatting marks show it, one more portrait page.
  await run('hidden text', async () => {
    await page.check('[data-print-hidden]');
    await page.waitForFunction((k) => +document.querySelector('[data-print-count]')?.textContent.match(/\d+/g)?.at(-1) === k, n + 1, { timeout: 15_000 });
  }, (pdf) => pdf.length === n + 1 && portraitA4(pdf[0]) && portraitA4(pdf[1]) && landscapeA4(pdf[2]));
  check(await page.evaluate(() => !document.querySelector('.tiptap')?.closest('.show-formatting-marks')
    && !document.querySelector('.show-formatting-marks')), 'print options: the formatting marks are off again after printing hidden text');
}

// The desktop app's print window, with the bridge stood in for (`storage/desktopFiles.ts`):
// printer and copies, and the range and pages per sheet it asks for itself.
async function checkDesktopPrint({ browser, port, check, raster }) {
  const pg = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  try {
    await pg.addInitScript(() => {
      window.edentextDesktop = {
        takeOpenedFile: async () => null,
        printers: async () => [{ name: 'Other', displayName: 'Other printer', isDefault: false }, { name: 'Stub', displayName: 'Stub printer', isDefault: true }],
        // Held until the test has read the pages, whose blob: URLs go once the print is done.
        print: (html, opts) => new Promise((done) => { window.__printOpts = opts; window.__printHtml = html; window.__printDone = done; }),
      };
    });
    await pg.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await pg.waitForSelector('.tiptap', { timeout: 15_000 });
    await pg.setInputFiles('input.file-input[accept*=".odt"]',
      { name: 'sections.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: sectionsDocx() });
    await pg.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Landscape body 50'), null, { timeout: 30_000 });
    await settle(pg, true);
    // Ctrl/Cmd+P opens the window, the default printer chosen.
    const open = async () => { await pg.click('.tiptap'); await pg.keyboard.press(`${MOD}+p`); };
    await open();
    await pg.waitForSelector('[data-print-printer]');
    check(await pg.inputValue('[data-print-printer]') === 'Stub', 'desktop print: Ctrl/Cmd+P opens the print window with the default printer');
    const drift = await previewDrift(pg);
    check(drift.every((d) => d <= 1), `desktop print: each page's text sits where the editor has it (off by ${drift} px)`);
    await pg.keyboard.press('Escape');
    const run = optionRunner({ browser, pg, port, check, open, desktop: true });
    await run('pages 1-2 reversed, two copies on both sides', async () => {
      await pg.fill('[data-print-range]', '1-2');
      await pg.check('[data-print-reverse]');
      await pg.fill('[data-print-copies]', '2');
      await pg.selectOption('[data-print-duplex]', 'longEdge');
    }, (pdf) => pdf.length === 2 && landscapeA4(pdf[0]) && portraitA4(pdf[1]));
    const opts = await pg.evaluate(() => window.__printOpts);
    check(opts?.deviceName === 'Stub' && opts.copies === 2 && opts.duplex === 'longEdge' && opts.grayscale === false,
      `desktop print: printer, copies and sides reach the printer (${JSON.stringify(opts)})`);
    // Two to a sheet: the first page's paper turned, the portrait page beside the landscape one.
    const box = (style) => { const w = +/width: ([\d.]+)pt/.exec(style)[1], h = +/height: ([\d.]+)pt/.exec(style)[1]; return { w, h }; };
    await run('pages 1-2, two to a sheet', async () => {
      await pg.fill('[data-print-range]', '1-2');
      await pg.selectOption('[data-print-per-sheet]', '2');
    }, (pdf, imgs) => pdf.length === 1 && landscapeA4(pdf[0]) && imgs.length === 2
      && box(imgs[0]).w < box(imgs[0]).h && box(imgs[1]).w > box(imgs[1]).h);
    // Odd pages, four to a sheet, in grey: one portrait sheet per four of them.
    const odd = Math.ceil(raster.length / 2);
    await run('odd pages, four to a sheet, grayscale', async () => {
      await pg.selectOption('[data-print-parity]', 'odd');
      await pg.selectOption('[data-print-per-sheet]', '4');
      await pg.check('[data-print-gray]');
    }, (pdf, imgs, html) => pdf.length === Math.ceil(odd / 4) && pdf.every(portraitA4) && imgs.length === odd && /grayscale\(1\)/.test(html));
    check(await pg.evaluate(() => window.__printOpts?.grayscale === true), 'desktop print: grayscale reaches the printer');
    // Even pages of a range that holds none: nothing to print, and the window says so.
    await open();
    await pg.fill('[data-print-range]', '1');
    await pg.selectOption('[data-print-parity]', 'even');
    check(await pg.isDisabled('[data-print-go]') && await pg.isVisible('.print-preview [role="alert"]'),
      'desktop print: a choice without pages disables Print and says why');
  } finally {
    await pg.close();
  }
}

// How the recorded changes look under `sel`: whether the insertion is marked up (a colour
// or a line its paragraph has not) and whether the deleted text is laid out at all; with
// `marked` given, only that look (both marked or neither), else nothing.
function revLook([sel, marked]) {
  const root = document.querySelector(sel);
  const find = (word) => {
    const walk = document.createTreeWalker(root ?? document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) if (n.data.includes(word)) return n.parentElement;
    return null;
  };
  const ins = root && find('Insertedword'), del = root && find('Struckword');
  const p = ins?.closest('p');
  if (!ins || !p) return null;
  let lined = false;
  for (let e = ins; e && e !== p; e = e.parentElement) if (getComputedStyle(e).textDecorationLine !== 'none') lined = true;
  const look = { ins: lined || getComputedStyle(ins).color !== getComputedStyle(p).color, del: !!del && del.getClientRects().length > 0 };
  return marked == null || (look.ins === marked && look.del === marked) ? look : null;
}

// Print markup off prints the text as No markup shows it: insertions plain, deletions
// gone, in the preview, the direct print, the raster and the vector PDF alike, while the
// page and the stored Markup mode stay as they were.
async function checkPrintMarkup({ browser, page, port, check, fileTab }) {
  const live = '.editor .paper', copy = '.print-preview [data-print-page="1"] .paper';
  const open = async () => {
    await fileTab();
    await page.click('button[data-cmd="printPreview"]');
    await page.waitForSelector('[data-print-go]');
    await page.selectOption('[data-print-parity]', 'all');
    await page.check('.print-preview input[name="print-pages"][value="all"]');
    await page.selectOption('[data-print-per-sheet]', '1');
    for (const box of ['[data-print-reverse]', '[data-print-gray]', '[data-print-hidden]']) await page.uncheck(box);
  };
  // Waits for the look wanted (a copy is redone once the layout settles), else reads it as it is.
  const looks = (sel, marked) => page.waitForFunction(revLook, [sel, marked], { timeout: 15_000 })
    .then((h) => h.jsonValue(), () => page.evaluate(revLook, [sel, null]));
  await open();
  await page.check('[data-print-markup]');
  await page.selectOption('[data-print-markup-mode]', 'all');
  const on = await looks(copy, true);
  await page.uncheck('[data-print-markup]');
  const off = await looks(copy, false);
  check(on?.ins && on.del && off && !off.ins && !off.del,
    `print preview: All markup prints the changes marked (${JSON.stringify(on)}), Print markup off prints them as No markup (${JSON.stringify(off)})`);
  await page.keyboard.press('Escape');
  const after = await looks(live, true);
  check(after?.ins && after.del && await page.evaluate(() => localStorage.getItem('edentext-markup-mode') === null),
    `print markup off leaves the page's markup and the stored mode alone (${JSON.stringify(after)})`);

  // The direct print: the page is laid out without the markup while it is copied.
  await page.evaluate((sel) => {
    window.__printLook = null;
    window.__edentextPrintSink = () => {
      const p = document.querySelector(sel), del = [...p.querySelectorAll('.pm-deletion')].find((el) => el.textContent.includes('Struckword'));
      window.__printLook = { plain: p.hasAttribute('data-plain-markup'), del: !!del && del.getClientRects().length > 0 };
    };
  }, live);
  await page.keyboard.press(`${MOD}+p`);
  const direct = await page.waitForFunction(() => window.__printLook, null, { timeout: 60_000 }).then((h) => h.jsonValue(), () => null);
  await page.evaluate(() => { delete window.__edentextPrintSink; });
  check(direct?.plain && !direct.del, `direct print with Print markup off: no markup on the copied page (${JSON.stringify(direct)})`);

  // The raster PDF's text layer holds only what the page paints; the vector page is built settled.
  await page.evaluate(() => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = Array.from(new Uint8Array(buf)); }; });
  await fileTab();
  await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]'); await page.check('dialog[open] input[name="pdf-kind"][value="raster"]'); await page.click('dialog[open] [data-pdf-export-go]');
  await page.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 });
  const first = pdfPages(Buffer.from(await page.evaluate(() => window.__pdfBytes)))[0]?.text ?? '';
  await page.evaluate(() => { window.__pdfBytes = null; delete window.__edentextPdfSink; });
  const vector = {};
  await printed(browser, page, port, async () => { await fileTab(); await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]'); await page.check('dialog[open] input[name="pdf-kind"][value="vector"]'); await page.click('dialog[open] [data-pdf-export-go]'); }, vector);
  // The page's style sheet names the classes too: only its body counts.
  const body = vector.html.slice(vector.html.indexOf('<body'));
  const has = (text) => ['Insertedword', 'Struckword', 'pm-insertion'].filter((w) => text.includes(w)).join('+');
  check(has(first) === 'Insertedword' && has(body) === 'Insertedword',
    `raster and vector PDF with Print markup off: the inserted text plain, the deleted text gone (${has(first)}; ${has(body)})`);

  await open();
  await page.check('[data-print-markup]');
  await page.keyboard.press('Escape');
}
