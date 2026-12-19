// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A DOCX paragraph frame (w:framePr) in a header stands where the file places it, out of
// the text's flow (paragraphFrame.ts): a letterhead's logo framed 7000 twips from the page's
// left edge, the address lines beside it from the zone's top, the body below the address
// and not below the logo; the same in the open zone. A frame aligned right by its width.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/paragraphFrames.mjs`.
import { pathToFileURL } from 'node:url';
import { zipSync, strToU8 } from 'fflate';
import { checker, collectErrors, devServer, openApp, settle } from '../browser.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
// A 1×1 grey PNG, drawn 60 × 18 mm.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==', 'base64');
const CX = 2160000, CY = 648000;
const picture = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${CX}" cy="${CY}"/><wp:docPr id="1" name="Logo"/>`
  + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr>'
  + `<pic:blipFill><a:blip r:embed="rIdP"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${CX}" cy="${CY}"/></a:xfrm>`
  + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
const para = (inner, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const run = (t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;

// Margins 1417 twips all round, the header 708 from the top; the footer holds a frame of
// 3000 twips aligned to the column's right, the footer's text beside it.
export const frameDocx = () => {
  const header = para(picture, '<w:framePr w:hSpace="141" w:wrap="around" w:vAnchor="text" w:hAnchor="page" w:x="7000" w:y="1"/>')
    + para(run('Address line one')) + para(run('Address line two')) + para(run('Address line three'));
  const footer = para(run('Framed note'), '<w:framePr w:w="3000" w:wrap="around" w:vAnchor="text" w:hAnchor="margin" w:xAlign="right"/>')
    + para(run('Footer text'));
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
      + '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>',
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdH" Type="${REL}/header" Target="header1.xml"/><Relationship Id="rIdF" Type="${REL}/footer" Target="footer1.xml"/></Relationships>`,
    'word/_rels/header1.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdP" Type="${REL}/image" Target="media/logo.png"/></Relationships>`,
    'word/header1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W}>${header}</w:hdr>`,
    'word/footer1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W}>${footer}</w:ftr>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${para(run('First line of the letter.'))}${para(run('Second line.'))}`
      + '<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="11906" w:h="16838"/>'
      + '<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>',
  };
  return Buffer.from(zipSync({ ...Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), 'word/media/logo.png': PNG }));
};

// Where things stand, in unscaled px from the page's left edge and the zone's top.
const measure = (live) => {
  const zone = document.querySelector(live ? '.hf-zone.hf-active.hf-header' : '.hf-layer .hf-zone.hf-header');
  const z = zone.getBoundingClientRect(), s = z.width / zone.offsetWidth;
  const pageLeft = z.left - 1417 / 15 * s;
  const img = zone.querySelector('img:not(.ProseMirror-separator)').getBoundingClientRect();
  const line = [...zone.querySelectorAll('p')].find((p) => p.textContent === 'Address line one').getBoundingClientRect();
  const body = [...document.querySelectorAll('.tiptap-host .tiptap p')].find((p) => p.textContent.startsWith('First line')).getBoundingClientRect();
  const foot = document.querySelector('.hf-layer .hf-zone.hf-footer');
  const f = foot.getBoundingClientRect();
  const note = [...foot.querySelectorAll('p')].find((p) => p.textContent === 'Framed note').getBoundingClientRect();
  const text = [...foot.querySelectorAll('p')].find((p) => p.textContent === 'Footer text').getBoundingClientRect();
  return {
    imgX: (img.left - pageLeft) / s, imgTop: (img.top - z.top) / s, imgBottom: (img.bottom - z.top) / s,
    lineX: (line.left - pageLeft) / s, lineTop: (line.top - z.top) / s, bodyTop: (body.top - z.top) / s,
    noteRight: (f.right - note.right) / s, noteWidth: note.width / s, noteTop: note.top, textTop: text.top, textX: (text.left - f.left) / s,
  };
};

export async function paragraphFrames(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'paragraph frames: ');
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.setInputFiles('input.file-input[accept*=".odt"]',
      { name: 'frames.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: frameDocx() });
    await page.waitForFunction(() => document.querySelector('.hf-layer .hf-zone.hf-header img:not(.ProseMirror-separator)')?.complete
      && document.querySelector('.tiptap-host .tiptap')?.textContent.includes('Second line'), null, { timeout: 30_000 });
    await settle(page, true);
    const logoX = 7000 / 15, logoH = CY / 9525;
    const at = await page.evaluate(measure, false);
    console.log('  header frame:', JSON.stringify(Object.fromEntries(Object.entries(at).map(([k, v]) => [k, Math.round(v * 10) / 10]))));
    check(Math.abs(at.imgX - logoX) < 2, `a header frame placed 7000 twips from the page's edge stands there (${at.imgX.toFixed(1)}px, want ${logoX.toFixed(1)})`);
    check(Math.abs(at.lineX - 1417 / 15) < 2 && at.lineTop < 3, `the address lines after it start at the zone's top left, beside it (x ${at.lineX.toFixed(1)}, top ${at.lineTop.toFixed(1)})`);
    check(Math.abs(at.imgTop) < 3 && Math.abs(at.imgBottom - at.imgTop - logoH) < 2, `the logo keeps its place and size (top ${at.imgTop.toFixed(1)}, ${(at.imgBottom - at.imgTop).toFixed(1)}px tall)`);
    check(at.bodyTop < at.imgBottom - 5, `the body starts below the address, not below the frame (${at.bodyTop.toFixed(1)} < ${at.imgBottom.toFixed(1)})`);
    check(Math.abs(at.noteRight) < 2 && Math.abs(at.noteWidth - 200) < 2, `a frame aligned right by its width ends at the column's edge (${at.noteRight.toFixed(1)}px off, ${at.noteWidth.toFixed(1)}px wide)`);
    check(Math.abs(at.noteTop - at.textTop) < 2 && at.textX < 2, 'the footer text runs beside that frame');

    await page.locator('.hf-layer .hf-zone.hf-header').dblclick();
    await page.waitForSelector('.hf-zone.hf-active.hf-header img:not(.ProseMirror-separator)', { timeout: 10_000 });
    await page.waitForTimeout(300);
    const live = await page.evaluate(measure, true);
    check(Math.abs(live.imgX - logoX) < 2 && live.lineTop < 3, `the open zone draws it in the same place (x ${live.imgX.toFixed(1)}, address top ${live.lineTop.toFixed(1)})`);
    await page.keyboard.press('Escape');
  } finally {
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185) + 3;
  const server = await devServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await paragraphFrames(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
