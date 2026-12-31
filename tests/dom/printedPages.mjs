// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Contents and index rows name a page by the number it prints: a roman part, then two parts
// that each count from 1. Of two rows with the same number each leads to its own heading, and
// the RTF and the vector PDF write the index rows as the page shows them.
// A first page with margins of its own prints with them.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/printedPages.mjs`.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { zipSync, strToU8 } from 'fflate';
import { answerUnsaved, checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';
import { vectorHtml } from './rasterPdf.mjs';

const field = (code, shown = '') => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>`
  + `${shown && `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r>`}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const heading = (text, { fresh = true, marks = '' } = {}) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/>${fresh ? '<w:pageBreakBefore/>' : ''}</w:pPr>${marks}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const section = (numbers) => `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/><w:pgNumType ${numbers}/></w:sectPr>`;
const apple = field('XE "apple"');

export const printedPagesDocx = () => {
  const P = 'http://schemas.openxmlformats.org/', W = `xmlns:w="${P}wordprocessingml/2006/main"`, CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const rels = (type, target) => `<Relationships xmlns="${P}package/2006/relationships"><Relationship Id="r" Type="${P}officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`;
  const files = {
    '[Content_Types].xml': `<Types xmlns="${P}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Override PartName="/word/document.xml" ContentType="${CT}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${CT}.styles+xml"/></Types>`,
    '_rels/.rels': rels('officeDocument', 'word/document.xml'),
    'word/_rels/document.xml.rels': rels('styles', 'styles.xml'),
    'word/styles.xml': `<w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>`,
    'word/document.xml': `<w:document ${W}><w:body><w:p>${field('TOC \\o "1-3"', 'x')}</w:p><w:p>${field('INDEX \\e "\t"', 'x')}</w:p>`
      + heading('Preface', { marks: apple }) + heading('Thanks', { marks: apple + field('XE "apple" \\t "see also pear"') + field('XE "quince" \\t "see pear"') })
      + `<w:p><w:pPr>${section('w:fmt="lowerRoman"')}</w:pPr></w:p>` + heading('Chapter', { fresh: false, marks: apple }) + heading('Next', { marks: field('XE "pear"') })
      + `<w:p><w:pPr>${section('w:start="1"')}</w:pPr></w:p>` + heading('Annex', { fresh: false, marks: apple }) + `${section('w:start="1"')}</w:body></w:document>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
};

const CONTENTS = 'Preface ii, Thanks iii, Chapter 1, Next 2, Annex 1';
const INDEX = 'apple ii, iii, 1, 1; see also pear | pear 2 | quince see pear';

// The print dialog's "Background graphics", off as browsers have it, leaves out nothing of the
// document: fills, shading, highlights and light text print as with it on.
async function printedColours(browser, page, check) {
  await page.evaluate(() => {
    const text = (t, ...marks) => ({ type: 'text', text: t, marks }), p = (attrs, ...content) => ({ type: 'paragraph', attrs, content });
    const box = (attrs) => ({ type: 'textBox', attrs: { width: 120, height: 40, ...attrs }, content: [p({}, text('Box'))] });
    const fillGradient = { angle: 90, stops: [{ pos: 0, color: '#ff8800' }, { pos: 1, color: '#0088ff' }] }, at = (wrapOffset) => ({ wrap: 'through', wrapOffset, wrapOffsetY: 0 });
    const cell = (attrs) => ({ type: 'tableCell', attrs, content: [p({}, text('Cell'))] });
    document.querySelector('.tiptap-host .tiptap').editor.commands.setContent({ type: 'doc', content: [
      p({}, text('Light title', { type: 'textStyle', attrs: { color: '#ffe066' } })), p({ backgroundColor: '#ddeeff' }, text('Shaded')), p({}, text('Marked', { type: 'highlight', attrs: { color: '#ffff00' } })),
      p({}, box({ fillColor: '#228833' })), p({}, box({ fillGradient })), p({}, box({ fillGradient, shapeKind: 'ellipse' })),
      p({}, { type: 'frameGroup', attrs: { width: 300, height: 40 }, content: [box({ fillColor: '#cc4400', ...at(0) }), box({ fillColor: '#88bb44', ...at(4) })] }),
      { type: 'table', content: [{ type: 'tableRow', content: [cell({ backgroundColor: '#ddeecc' }), cell({ diagonalDown: '1pt solid #ff0000' })] }] },
    ] });
  });
  await settle(page, true);
  const html = await vectorHtml(page), sheet = await browser.newPage();
  await sheet.setContent(html, { waitUntil: 'load' });
  const dropped = await sheet.evaluate(() => [...document.querySelectorAll('.tiptap *')].filter((e) => getComputedStyle(e).printColorAdjust !== 'exact').length);
  check(dropped === 0, `the vector PDF keeps every colour whatever the print dialog says (${dropped} elements left to it)`);
  // Only Chromium prints to a file: what the pages draw, their streams unpacked.
  if (browser.browserType().name() === 'chromium') {
    const drawn = async (printBackground) => {
      const pdf = await sheet.pdf({ preferCSSPageSize: true, printBackground }), out = [];
      for (let at = 0; (at = pdf.indexOf('stream\n', at)) >= 0; at += 7) {
        try { out.push(inflateSync(pdf.subarray(at + 7), { finishFlush: 2 }).toString('latin1')); } catch { /* the word in endstream, or not packed */ }
      }
      return out.filter((t) => / rg$/m.test(t)).join('\n');
    };
    const on = await drawn(true), off = await drawn(false);
    check(on.length > 0 && on === off, `its pages draw the same without background graphics (${on.length} and ${off.length} characters)`);
  }
  await sheet.close();
}

// A page style of its own margins that hands over to another, which opens the text and a later section.
const coverOdt = () => {
  const O = 'urn:oasis:names:tc:opendocument:xmlns:', NS = ['office', 'style', 'text'].map((n) => `xmlns:${n}="${O}${n}:1.0"`).join(' ') + ` xmlns:fo="${O}xsl-fo-compatible:1.0"`;
  const layout = (name, [top, right, bottom, left]) => `<style:page-layout style:name="${name}"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="${top}cm" fo:margin-right="${right}cm" fo:margin-bottom="${bottom}cm" fo:margin-left="${left}cm"/></style:page-layout>`;
  const part = (name) => `<text:p text:style-name="P">${name}</text:p><text:p>${'long '.repeat(1500)}</text:p><text:p>${name} end</text:p>`;
  const files = {
    mimetype: 'application/vnd.oasis.opendocument.text',
    'content.xml': `<office:document-content ${NS}><office:automatic-styles><style:style style:name="P" style:family="paragraph" style:master-page-name="First"/></office:automatic-styles><office:body><office:text>${part('One')}${part('Two')}</office:text></office:body></office:document-content>`,
    'styles.xml': `<office:document-styles ${NS}><office:automatic-styles>${layout('L1', [3, 3, 2, 4])}${layout('L2', [1.5, 1, 1.5, 2])}</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="L1"/><style:master-page style:name="First" style:page-layout-name="L2" style:next-style-name="Standard"/></office:master-styles></office:document-styles>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
};

// A first page with margins of its own prints with them, in the first section and in a later
// one, and the paragraph it ends in goes on between the next page's.
async function printedCover(page, check) {
  await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'cover.odt', mimeType: 'application/vnd.oasis.opendocument.text', buffer: coverOdt() });
  await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.textContent.includes('Two end'), null, { timeout: 30_000 });
  await settle(page, true);
  const html = await vectorHtml(page);
  const got = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html'), css = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('');
    // What the sheet's own padding takes of the side margins counts to them.
    const pad = (side) => parseFloat(css.match(new RegExp(`width: auto !important;[^}]*padding-${side}: ([\\d.]+)cm`))?.[1] ?? 0), pads = [0, pad('right'), 0, pad('left')];
    const margins = (name) => css.match(new RegExp(`@page ${name}\\s*\\{ margin: ([^;]*);`))?.[1].split(' ').map((v, i) => Math.round((parseFloat(v) + pads[i]) * 10) / 10).join(' ') ?? 'none';
    const parts = [...doc.querySelectorAll('.tiptap > p')].filter((p) => p.textContent.startsWith('long')).map((p) => p.dataset.printPage ?? '');
    return { pages: [':first', '', 'section1first', 'section1'].map(margins), parts };
  }, html);
  check(got.pages.join(' | ') === '1.5 1 1.5 2 | 3 3 2 4 | 1.5 1 1.5 2 | 3 3 2 4', `a first page prints between margins of its own, a later section's too (${got.pages.join(' | ')})`);
  check(got.parts.join('|') === '||section1first|section1', `the paragraph it ends in goes on between the next page's (${got.parts.join('|')})`);
}

export async function printedPages(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'printed pages: ');
  await answerUnsaved(page);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.setInputFiles('input.file-input[accept*=".odt"]',
      { name: 'pages.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: printedPagesDocx() });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.textContent.includes('Annex'), null, { timeout: 30_000 });
    await settle(page, true);
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.updateIndexes());
    await settle(page, true);
    // Each index's rows, its page column after the text.
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.tiptap-host .toc')].map((t) => [...t.querySelectorAll('.toc-entry')]
      .map((r) => `${r.querySelector('.toc-text').textContent} ${r.querySelector('.toc-page')?.textContent ?? ''}`.trim())));
    const [contents = [], index = []] = await rows();
    check(contents.join(', ') === CONTENTS, `the contents name each page by its printed number (${contents.join(', ')})`);
    check(index.join(' | ') === INDEX, `so does the index, two pages printing 1 apart (${index.join(' | ')})`);
    const at = [];
    for (const name of ['Annex', 'Chapter']) {
      await page.locator('.tiptap-host .toc-entry', { hasText: name }).first().click();
      at.push(await page.waitForFunction((name) => document.querySelector('.tiptap-host .tiptap').editor.state.selection.$from.parent.textContent === name, name, { timeout: 5_000 }).then(() => name, () => '?'));
    }
    check(at.join() === 'Annex,Chapter', `of two rows printing 1 each leads to its own heading (${at.join()})`);

    const html = await vectorHtml(page);
    const printed = await page.evaluate((html) => [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.toc-entry')].map((r) => r.textContent.replace(/[.\s]+/g, ' ').trim()), html);
    check(printed.join(' | ') === `${CONTENTS.replaceAll(', ', ' | ')} | ${INDEX}`, `the vector PDF prints the same rows (${printed.join(' | ')})`);
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await page.click('.ribbon-tab-file');
    await page.click('[data-cmd="export"]');
    await page.click('dialog[open] [data-format="rtf"]');
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('dialog[open] [data-export]')]);
    const rtf = await readFile(await file.path(), 'latin1');
    const lines = rtf.split('\\par').filter((l) => l.includes('\\tab '));
    const written = lines.map((l) => l.replace(/^[\s\S]*\\tx\d+ /, '').replace(/^\{\\field.*\\fldrslt\{([^{}]*)\}+/, '$1').replace('\\tab ', ' '));
    check(written.join(' | ') === printed.join(' | ') && lines.every((l) => /\\tqr(\\tl\w+)?\\tx\d+ /.test(l)), `the RTF too, each page column on a right tab (${written.join(' | ')})`);
    await printedColours(browser, page, check);
    await printedCover(page, check);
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
    await printedPages(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
