// A portrait section and a landscape one, each with its own header and footer (the
// landscape one with a first-page header), through the raster PDF, the raster print and
// the vector PDF: every page must come out on its section's paper with its section's zones.
// The print pages are printed by Chromium itself (`page.pdf`), as the desktop app does.
import { zipSync, strToU8 } from 'fflate';
import { settle } from '../browser.mjs';
import { pdfPages } from './pdfPages.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const para = (text, sectPr = '') => `<w:p>${sectPr ? `<w:pPr>${sectPr}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const zone = (tag, text) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${tag} ${W}>${para(text)}</w:${tag}>`;
const sectPr = (refs, landscape) => `<w:sectPr>${refs}`
  + (landscape ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' : '<w:pgSz w:w="11906" w:h="16838"/>')
  + '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>'
  + (refs.includes('w:type="first"') ? '<w:titlePg/>' : '') + '</w:sectPr>';

export function sectionsDocx() {
  const portrait = Array.from({ length: 4 }, (_, i) => para(`Portrait body ${i + 1}`));
  const landscape = Array.from({ length: 50 }, (_, i) => para(`Landscape body ${i + 1}`));
  const ref = (kind, type, id) => `<w:${kind}Reference w:type="${type}" r:id="${id}"/>`;
  const body = [
    ...portrait.slice(0, -1),
    para('Portrait body 4', sectPr(ref('header', 'default', 'h1') + ref('footer', 'default', 'f1'), false)),
    ...landscape,
    sectPr(ref('header', 'default', 'h2') + ref('header', 'first', 'h3') + ref('footer', 'default', 'f2'), true),
  ].join('');
  const parts = { h1: ['header', 'Header Portrait'], f1: ['footer', 'Footer Portrait'], h2: ['header', 'Header Landscape'], h3: ['header', 'First Landscape'], f2: ['footer', 'Footer Landscape'] };
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + Object.entries(parts).map(([id, [tag]]) => `<Override PartName="/word/${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${tag}+xml"/>`).join('')
      + '</Types>',
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + Object.entries(parts).map(([id, [tag]]) => `<Relationship Id="${id}" Type="${REL}/${tag}" Target="${id}.xml"/>`).join('') + '</Relationships>',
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

// The print page an export hands to the seam, printed in a page of the app's origin, whose
// font and picture URLs it resolves.
async function printed(browser, page, port, click) {
  await page.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (html) => { window.__printHtml = html; }; });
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
    return html;
  });
  const pp = await browser.newPage();
  try {
    await pp.goto(`http://localhost:${port}/licenses.txt`);
    await pp.evaluate((h) => { document.open(); document.write(h); document.close(); }, html);
    await pp.waitForFunction(() => document.readyState === 'complete' && [...document.images].every((i) => i.complete));
    await pp.evaluate(() => document.fonts.ready);
    return pdfPages(await pp.pdf({ preferCSSPageSize: true }));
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
  await page.click('button:has-text("Raster PDF")');
  await page.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 });
  const raster = pdfPages(Buffer.from(await page.evaluate(() => window.__pdfBytes)));  await page.evaluate(() => { window.__pdfBytes = null; });
  const [p1, p2, ...rest] = raster;
  check(raster.length >= 3 && portraitA4(p1) && raster.slice(1).every(landscapeA4),
    `raster PDF: each page on its section's paper (${sizes(raster)})`);
  check(/Header Portrait/.test(p1?.text) && /Footer Portrait/.test(p1?.text) && !/Landscape/.test(p1?.text)
    && /First Landscape/.test(p2?.text) && !/Header Landscape|Portrait/.test(p2?.text)
    && rest.length > 0 && rest.every((p) => /Header Landscape/.test(p.text) && /Footer Landscape/.test(p.text) && !/Portrait/.test(p.text)),
  `raster PDF: each page shows its own section's header and footer (${zones(raster)})`);

  // Raster print, through the print preview: the same sheets as named pages.
  const print = await printed(browser, page, port, async () => {
    await fileTab();
    await page.click('button[data-cmd="print"]');
    await page.click('[data-print-go]');
  });
  check(print.length === raster.length && print.every((p, i) => near(p.w, raster[i].w) && near(p.h, raster[i].h)),
    `raster print: each page on its section's paper (${sizes(print)})`);

  // Vector PDF: the browser paginates; a section's named page carries paper and zones.
  const vector = await printed(browser, page, port, async () => { await fileTab(); await page.click('button:has-text("Vector PDF")'); });
  // A later section's first-page zones are not expressible there (export/CLAUDE.md).
  const land = vector.filter((p) => /Landscape body/.test(p.text));
  check(!vector.some((p) => p.text.includes('¶')), 'vector PDF: no paragraph mark in the text');
  check(vector.length >= 2 && portraitA4(vector[0]) && /Header Portrait/.test(vector[0].text) && /Footer Portrait/.test(vector[0].text)
    && land.length > 0 && land.every((p) => landscapeA4(p) && /Header Landscape/.test(p.text) && /Footer Landscape/.test(p.text) && !/Portrait/.test(p.text)),
  `vector PDF: each section's pages on its paper with its header and footer (${sizes(vector)}; ${zones(vector)})`);
}
