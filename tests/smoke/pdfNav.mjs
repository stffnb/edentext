// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// File ▸ Export as PDF… on a document with headings at three levels over three pages, an
// external link, an internal one to a bookmark, a contents and a list of figures, a footnote, header and footer, RTL and CJK
// text, a heading in a table cell, a heading with a note anchor and one with hidden text,
// and document properties: the raster file's bookmarks, links, info and text, for all pages
// and for a range, and the range field's refusals, also against pages added in web view.
import { zipSync, strToU8 } from 'fflate';
import { settle } from '../browser.mjs';
import { pdfNavigation, pdfPages } from './pdfPages.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const run = (t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (inner, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const h = (lvl, t) => p(run(t), `<w:pStyle w:val="Heading${lvl}"/>`);
const fld = (instr, result) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const brk = '<w:r><w:br w:type="page"/></w:r>';
const hstyle = (n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${36 - n * 4}"/></w:rPr></w:style>`;

function navDocx() {
  const body = [
    h(1, 'Intro Äpfel'),
    p(`${run('See ')}<w:hyperlink r:id="L1">${run('external site')}</w:hyperlink>${run(' and ')}<w:hyperlink w:anchor="target">${run('jump there')}</w:hyperlink>${run(' with a note')}<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>`),
    p(fld('TOC \\o "3-3"', 'Deep three')),
    p(fld('TOC \\c "Figure"', 'Figure 1: A view')),
    p(run('مرحبا بالعالم'), '<w:bidi/>'),
    p(run('سلام ABC عليكم'), '<w:bidi/>'),
    p(run('日本語のテキスト')),
    `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc>${h(2, 'Cell heading')}</w:tc></w:tr></w:tbl>`,
    p(brk),
    p(`${run('Second level')}<w:r><w:rPr><w:vanish/></w:rPr><w:t xml:space="preserve"> unseen</w:t></w:r>`, '<w:pStyle w:val="Heading2"/>'),
    p(run('Body on page two')),
    p(brk),
    h(1, 'Chapter Two'),
    p(`${run('Deep three')}<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="2"/></w:r>`, '<w:pStyle w:val="Heading3"/>'),
    p(`<w:bookmarkStart w:id="0" w:name="target"/>${run('Target here')}<w:bookmarkEnd w:id="0"/>`),
    p(run('Figure ') + fld('SEQ Figure \\* ARABIC', '1') + run(': A view')),
    '<w:sectPr><w:headerReference w:type="default" r:id="H1"/><w:footerReference w:type="default" r:id="F1"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>',
  ].join('');
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
      + '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>'
      + '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
      + '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
      + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
      + '</Types>',
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'docProps/core.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Navigation (Prüfung) 日本</dc:title><dc:creator>Zoë Author</dc:creator><dc:subject>Bookmarks and links</dc:subject><cp:keywords>pdf, outline</cp:keywords></cp:coreProperties>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + `<Relationship Id="L1" Type="${REL}/hyperlink" Target="https://example.org/ä?q=(1)" TargetMode="External"/>`
      + `<Relationship Id="S1" Type="${REL}/styles" Target="styles.xml"/>`
      + `<Relationship Id="N1" Type="${REL}/footnotes" Target="footnotes.xml"/>`
      + `<Relationship Id="H1" Type="${REL}/header" Target="header1.xml"/>`
      + `<Relationship Id="F1" Type="${REL}/footer" Target="footer1.xml"/>`
      + '</Relationships>',
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[1, 2, 3].map(hstyle).join('')}</w:styles>`,
    'word/footnotes.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${W}><w:footnote w:id="1">${p(`<w:r><w:footnoteRef/></w:r>${run(' Footnote text')}`)}</w:footnote><w:footnote w:id="2">${p(`<w:r><w:footnoteRef/></w:r>${run(' Heading note')}`)}</w:footnote></w:footnotes>`,
    'word/header1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W}>${p(run('Header Text'))}</w:hdr>`,
    'word/footer1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W}>${p(run('Footer Text'))}</w:ftr>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}

// The dialog's file through the PDF seam, or the range field's error.
async function exportPdf(page, range) {
  await page.evaluate(() => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = Array.from(new Uint8Array(buf)); }; });
  await page.click('.ribbon-tab-file');
  await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]');
  await page.check('input[name="pdf-kind"][value="raster"]');
  if (range === null) await page.check('input[name="pdf-pages"][value="all"]');
  else await page.fill('[data-pdf-range]', range);
  if (await page.$('[data-pdfa]')) await page.uncheck('[data-pdfa]');
  await page.click('[data-pdf-export-go]');
  const done = await Promise.race([
    page.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 }).then(() => 'pdf'),
    page.waitForSelector('dialog[open] p.error', { timeout: 60_000 }).then(() => 'error'),
  ]);
  if (done === 'error') {
    await page.click('dialog[open] .actions button:not(.primary)');
    return null;
  }
  return Buffer.from(await page.evaluate(() => window.__pdfBytes));
}

export async function checkPdfNav({ page, check }) {
  await page.setInputFiles('input.file-input[accept*=".odt"]',
    { name: 'navigation.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: navDocx() });
  await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Target here'), null, { timeout: 30_000 });
  await settle(page, true);
  const bookmarks = (nav) => nav.outline.map((o) => `${o.title}@${o.depth}:${o.page + 1}`).join(', ');
  const links = (nav) => nav.links.map((l) => `${l.page + 1}→${l.url ?? (l.dest === null ? '?' : l.dest + 1)}`).sort().join(', ');

  const all = await exportPdf(page, null);
  const nav = pdfNavigation(all);
  const text = pdfPages(all).map((p) => p.text);
  check(nav.xrefOk && nav.pages === 3, `PDF navigation: an update the xref finds, ${nav.pages} pages`);
  check(bookmarks(nav) === 'Intro Äpfel@1:1, Cell heading@2:1, Second level@2:2, Chapter Two@1:3, Deep three@2:3',
    `PDF navigation: bookmarks follow the body's headings, nested by level, a cell's among them, no note number or hidden text (${bookmarks(nav)})`);
  check(links(nav) === '1→1, 1→3, 1→3, 1→3, 1→https://example.org/%C3%A4?q=(1), 3→3',
    `PDF navigation: a note anchor and an internal link land on their pages, a contents' and a figure list's row on what they list, an external link keeps its URL (${links(nav)})`);
  check(nav.info.title === 'Navigation (Prüfung) 日本' && nav.info.author === 'Zoë Author' && nav.info.subject === 'Bookmarks and links' && nav.info.keywords === 'pdf, outline' && !!nav.lang,
    `PDF navigation: title, author, subject, keywords and language from the properties (${JSON.stringify({ ...nav.info, lang: nav.lang })})`);
  // Right-to-left text goes out in display order, as readers expect, a left-to-right word in it too.
  check(text[0]?.includes([...'مرحبا بالعالم'].reverse().join('')) && text[0].includes('مكيلع ABC مالس') && text[0].includes('日本語のテキスト') && text[0].includes('Footnote text')
    && text.every((t) => t.includes('Header Text') && t.includes('Footer Text')),
  `PDF text: Arabic, Japanese, the footnote and each page's header and footer read back (${text.map((t) => t.slice(0, 60)).join(' | ')})`);

  const some = await exportPdf(page, '1, 3');
  const part = some && pdfNavigation(some);
  check(part?.xrefOk && part.pages === 2 && bookmarks(part) === 'Intro Äpfel@1:1, Cell heading@2:1, Chapter Two@1:2, Deep three@2:2' && links(part) === '1→1, 1→2, 1→2, 1→2, 1→https://example.org/%C3%A4?q=(1), 2→2',
    `PDF range 1, 3: two pages, bookmarks and links on the pages kept (${part && `${bookmarks(part)}; ${links(part)}`})`);
  const refused = [];
  for (const r of ['3-1', '9', '', '0', 'a']) if (await exportPdf(page, r)) refused.push(JSON.stringify(r));
  check(!refused.length, `PDF range: reversed, out-of-range, empty and non-numeric ranges are refused (${refused.join(', ') || 'all'})`);

  // Pages added in web view, where the count is the last layout's: the range is checked
  // against the pages the export lays out.
  await page.click('#ribbon-tab-view');
  await page.click('[data-cmd="view-web"]');
  await page.waitForSelector('.paper[data-pageless]');
  const before = await page.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    const json = JSON.stringify(ed.getJSON());
    for (let i = 0; i < 2; i++) {
      let end = 0;
      ed.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === 'Target here') end = pos + n.nodeSize - 1; });
      ed.chain().focus().setTextSelection(end).insertPageBreak().run();
    }
    return json;
  });
  const added = await exportPdf(page, '5');
  const late = added && pdfNavigation(added);
  check(late?.pages === 1, `PDF range in web view: a page added there can be exported (${late ? `${late.pages} pages` : 'refused'})`);
  await page.evaluate((json) => {
    const ed = document.querySelector('.tiptap').editor;
    for (let k = 0; k < 5 && JSON.stringify(ed.getJSON()) !== json; k++) ed.commands.undo();
  }, before);
  await page.click('#ribbon-tab-view');
  await page.click('[data-cmd="view-print"]');
  await page.waitForSelector('.paper:not([data-pageless])');
}
