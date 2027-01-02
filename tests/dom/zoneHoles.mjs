// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The page's text keeps clear of the frames anchored in its header or footer
// (editor/extensions/zoneHoles.ts). run.mjs calls it; alone: `DOM_PORT=n node tests/dom/zoneHoles.mjs`.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { checker, collectErrors, devServer, openApp, settle } from '../browser.mjs';
import { pdfPages } from '../smoke/pdfPages.mjs';
import { vectorHtml } from './rasterPdf.mjs';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  + ' xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8"?>';
const cm = (v) => Math.round(v * 360000);
const para = (t, pr = '') => `<w:p>${pr && `<w:pPr>${pr}</w:pPr>`}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const body = (n) => Array.from({ length: n }, (_, i) => para(`P${i + 1} ${'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu '.repeat(5)}`)).join('');
const table = (n, { width = 9638, head = '', pr = '' } = {}) => `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width / 2}"/>`.repeat(2)}</w:tblGrid>${Array.from({ length: n }, (_, i) =>
  `<w:tr>${i ? '' : head}${['a', 'b'].map((c) => `<w:tc><w:tcPr><w:tcW w:w="${width / 2}" w:type="dxa"/></w:tcPr>${para(`T${i}${c} cell`, i ? '' : pr)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
// A text box placed from the page, all in cm; `wrap` its wrap element's name and side.
const box = ([x, y, w, h], wrap = 'Square" wrapText="bothSides', behind = 0, from = 'page') => {
  const [name, ...rest] = wrap.split('"');
  return `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="1" behindDoc="${behind}" locked="0" layoutInCell="1" allowOverlap="1">`
    + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${cm(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${from}"><wp:posOffset>${cm(y)}</wp:posOffset></wp:positionV>`
    + `<wp:extent cx="${cm(w)}" cy="${cm(h)}"/><wp:wrap${name}${rest.length ? `${rest.join('"')}"` : ''}/><wp:docPr id="1" name="Box"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">`
    + `<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cm(w)}" cy="${cm(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>`
    + `<wps:txbx><w:txbxContent>${para('BOX')}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r></w:p>`;
};
const noted = (i) => body(1).replace('</w:p>', `<w:r><w:footnoteReference w:id="${i}"/></w:r></w:p>`);
const frame = '<w:framePr w:w="3402" w:h="1701" w:hRule="exact" w:hSpace="142" w:wrap="around" w:vAnchor="page" w:hAnchor="page" w:x="1134" w:y="1134"/>';

// A4, 3 cm above and below the text, 2 cm beside it; `zones` as [kind, type, xml].
export function docx(content, zones, mirror = false) {
  const part = (i) => `${zones[i][0]}${i}.xml`;
  const files = {
    // Its own paragraph defaults, or Word's spacing would stand in for the ones left out.
    'word/styles.xml': `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault/><w:pPrDefault/></w:docDefaults></w:styles>`,
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
      + `${zones.map(([kind], i) => `<Override PartName="/word/${part(i)}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="st" Type="${REL}/styles" Target="styles.xml"/>${zones.map(([kind], i) => `<Relationship Id="z${i}" Type="${REL}/${kind}" Target="${part(i)}"/>`).join('')}</Relationships>`,
    'word/document.xml': `${XML}<w:document ${NS}><w:body>${content}<w:sectPr>${zones.map(([kind, type], i) => `<w:${kind}Reference w:type="${type}" r:id="z${i}"/>`).join('')}`
      + `<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="${mirror ? 2268 : 1134}" w:bottom="1701" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>`
      + `${zones.some(([, type]) => type === 'first') ? '<w:titlePg/>' : ''}</w:sectPr></w:body></w:document>`,
  };
  if (mirror) {
    files['[Content_Types].xml'] = files['[Content_Types].xml'].replace('</Types>', '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/></Types>');
    files['word/_rels/document.xml.rels'] = files['word/_rels/document.xml.rels'].replace('</Relationships>', `<Relationship Id="s" Type="${REL}/settings" Target="settings.xml"/></Relationships>`);
    files['word/settings.xml'] = `${XML}<w:settings ${NS}><w:mirrorMargins/></w:settings>`;
  }
  const notes = [...content.matchAll(/footnoteReference w:id="(\d+)"/g)].map((m) => `<w:footnote w:id="${m[1]}">${para(`Note ${m[1]} text`)}</w:footnote>`).join('');
  if (notes) {
    files['[Content_Types].xml'] = files['[Content_Types].xml'].replace('</Types>', '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/></Types>');
    files['word/_rels/document.xml.rels'] = files['word/_rels/document.xml.rels'].replace('</Relationships>', `<Relationship Id="n" Type="${REL}/footnotes" Target="footnotes.xml"/></Relationships>`);
    files['word/footnotes.xml'] = `${XML}<w:footnotes ${NS}>${notes}</w:footnotes>`;
  }
  zones.forEach(([kind, , xml], i) => { files[`word/${part(i)}`] = `${XML}<w:${kind === 'header' ? 'hdr' : 'ftr'} ${NS}>${xml}</w:${kind === 'header' ? 'hdr' : 'ftr'}>`; });
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}

// The body's lines per page as [left, top, right, bottom] in cm, those lying on a frame of the
// page's zones, where the frames start, and the floats set.
const read = () => {
  const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  const k = sheets[0].width / 21, body = document.querySelector('.tiptap-host .tiptap'), range = document.createRange();
  const lines = sheets.map(() => []), over = [];
  const frames = [...document.querySelectorAll('.hf-layer .hf-zone :is(.textbox-node, p[data-frame-pr])')].map((f) => f.getBoundingClientRect());
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const text = walk.currentNode, end = text.data.trimEnd().length;
    if (!end) continue;
    range.setStart(text, 0);
    range.setEnd(text, end);
    for (const r of range.getClientRects()) {
      const p = sheets.findIndex((s) => r.top < s.bottom && r.bottom > s.top);
      if (p < 0 || r.width < 3) continue;
      const line = [r.left - sheets[p].left, r.top - sheets[p].top, r.right - sheets[p].left, r.bottom - sheets[p].top].map((v) => v / k), last = lines[p].at(-1);
      if (last && Math.abs(last[1] - line[1]) < 0.1 && line[0] - last[2] < 0.1) last[2] = Math.max(last[2], line[2]);
      else lines[p].push(line);
      if (frames.some((f) => r.left < f.right - 1 && r.right > f.left + 1 && r.top < f.bottom - 3 && r.bottom > f.top + 3)) over.push(text.data.slice(0, 12));
    }
  }
  // The zone's own words on a frame of it, and how many it has.
  const own = { on: 0, n: 0 };
  for (const zone of document.querySelectorAll('.hf-layer .hf-zone')) {
    const texts = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      if (texts.currentNode.parentElement.closest('.textbox-node, p[data-frame-pr]') || !texts.currentNode.data.trim()) continue;
      range.selectNodeContents(texts.currentNode);
      for (const r of range.getClientRects()) {
        own.n++;
        if (frames.some((f) => r.left < f.right - 1 && r.right > f.left + 1 && r.top < f.bottom - 3 && r.bottom > f.top + 3)) own.on++;
      }
    }
  }
  const at = frames.map((f) => (f.top - sheets[0].top) / k);
  return { lines, over, own, at, floats: body.querySelectorAll('[data-page-hole]').length };
};
const near = (a, b, by = 0.15) => Math.abs(a - b) < by;

const beside = (x) => box([x, 0, 6, 3], undefined, 0, 'paragraph').replace(/<\/w:p>$/, '<w:r><w:t>OWN words of the header</w:t></w:r></w:p>') + para('SECOND '.repeat(14));
const CASES = [
  ...[['left', 2], ['right', 13]].map(([side, x]) => [`a header's own text beside its box at the ${side}`, body(3), [['header', 'default', beside(x)]],
    (r) => r.own.n >= 3 && !r.own.on && near(r.at[0], 1)]),
  ['a box at the left of the header', body(3), [['header', 'default', box([2, 2, 6, 3])]], (r) => r.lines[0].slice(0, 5).every((l) => near(l[0], 8.32)) && near(r.lines[0][5][0], 2)],
  ['a box from within the first line down', body(20), [['header', 'default', box([2, 3.2, 6, 3])]], (r) => r.lines.length === 2 && r.lines.every((p) => p.slice(0, 5).every((l) => near(l[0], 8.32)))],
  // A tab laid out to its stop leaves the header the one line its text needs.
  ...[['', ''], [' with a page number', '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>']]
    .map(([name, field]) => [`a box under a header line with a tab${name}`, body(3), [['header', 'default', para('L').repeat(4)
      + para('A</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>' + '0'.repeat(90), '<w:tabs><w:tab w:val="right" w:pos="9638"/></w:tabs>').replace('</w:p>', `${field}</w:p>`)
      + box([2, 0.6, 6, 2], undefined, 0, 'margin').replace(/<\/w:p>$/, '<w:r><w:t>E</w:t></w:r></w:p>')]],
    (r) => near(r.lines[0][0][0], 2) && near(r.lines[0][0][1], 3.45) && r.lines[0].slice(1, 4).every((l) => near(l[0], 8.32))]),
  ['a box at the right', body(3), [['header', 'default', box([14, 2, 5, 3])]], (r) => r.lines[0].slice(0, 5).every((l) => l[2] < 13.75) && r.lines[0].some((l) => l[2] > 17)],
  ['a paragraph frame', body(3), [['header', 'default', para('F', frame) + para('')]], (r) => r.lines[0].slice(0, 5).every((l) => near(l[0], 8.25)) && near(r.lines[0][5][0], 2)],
  ['a paragraph frame with no text beside it', body(3), [['header', 'default', para('F', frame.replace('around', 'notBeside')) + para('')]], (r) => near(r.at[0], 2) && r.lines[0][0][1] > 4.95 && near(r.lines[0][0][0], 2)],
  ['text above and below only', body(3), [['header', 'default', box([2, 2, 6, 3], 'TopAndBottom')]], (r) => near(r.lines[0][0][1], 5)],
  ['no room beside the box', body(3), [['header', 'default', box([2, 2, 15.5, 3])]], (r) => near(r.lines[0][0][1], 5)],
  ['a box in the middle of the page', body(8), [['header', 'default', box([2, 6, 6, 2], 'TopAndBottom')]], (r) => r.lines[0].some((l) => near(l[1], 8)) && !r.lines[0].some((l) => l[1] > 5.9 && l[1] < 7.9)],
  ['a footer box', body(20), [['footer', 'default', box([2, 22, 6, 5])]], (r) => r.lines.length === 2 && near(r.lines[0].at(-1)[0], 8.32) && r.lines[0].at(-1)[1] > 25 && r.lines[0].at(-1)[3] < 26.8],
  ['a footer box, text above only', body(20), [['footer', 'default', box([2, 24, 6, 3], 'TopAndBottom')]], (r) => r.lines[0].at(-1)[3] < 24.1 && r.lines[0].at(-1)[1] > 22.5],
  ['the first page only', body(20), [['header', 'first', box([2, 2, 6, 3])], ['header', 'default', para('')]], (r) => near(r.lines[0][0][0], 8.32) && near(r.lines[1][0][0], 2)],
  ['a table over the end of the page', body(12) + table(40), [['header', 'default', box([2, 2, 6, 3])]], (r) => r.lines.length === 2 && r.lines[1][0][1] > 4.95 && r.lines[1].length > 8],
  ['a table that would run into the box', body(1) + table(8) + body(1), [['header', 'default', box([2, 6, 6, 3])]], (r) => r.lines.length === 1 && !r.lines[0].some((l) => l[1] > 5.5 && l[1] < 8.9)],
  // A table begins below a box in its way, whole, and stays beside one it has room beside.
  ...[['left', 2, {}, 5], ['right', 13, {}, 5], ['right, narrow', 13, { width: 4000 }, 3.45]].map(([side, x, set, top]) => [`a table that begins beside the box at the ${side}`, para('P1') + table(3, set) + body(1), [['header', 'default', box([x, 2, 6, 3])]],
    (r) => r.lines.length === 1 && near(r.lines[0][1][1], top, 0.1) && near(r.lines[0][1][0], 2.2) && near(r.lines[0][5][1], top + 0.9)]),
  ['twenty pages with the box on each', body(330), [['header', 'default', box([14, 2, 5, 8])]], (r) => r.lines.length > 15 && r.lines.slice(0, -1).every((p) => p.filter((l) => l[1] < 9.4).every((l) => l[2] < 13.75) && p.at(-1)[1] > 25)],
];
// Text runs through these, and nothing is set for them.
const NONE = [
  ['in front of the text', box([2, 2, 6, 3], 'None')], ['behind the text', box([2, 2, 6, 3], 'None', 1)], ['above the text', box([2, 1, 6, 1.5])],
];

// An ODT whose header has a 6 x 3 cm box at the right and its own text, and what its settings say of it.
const odt = (former) => {
  const ns = ['office', 'text', 'style', 'drawing:draw', 'xsl-fo-compatible:fo', 'svg-compatible:svg', 'config'].map((n) => n.split(':')).map(([uri, p = uri]) => `xmlns:${p}="urn:oasis:names:tc:opendocument:xmlns:${uri}:1.0"`).join(' ');
  const box = '<draw:frame draw:style-name="F" text:anchor-type="paragraph" svg:x="11cm" svg:y="0cm" svg:width="6cm" svg:height="3cm"><draw:text-box><text:p>BOX</text:p></draw:text-box></draw:frame>';
  const files = {
    mimetype: 'application/vnd.oasis.opendocument.text',
    'META-INF/manifest.xml': `${XML}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>${['content', 'styles', 'settings'].map((n) => `<manifest:file-entry manifest:full-path="${n}.xml" manifest:media-type="text/xml"/>`).join('')}</manifest:manifest>`,
    'content.xml': `${XML}<office:document-content ${ns} office:version="1.3"><office:body><office:text><text:p>P1 alpha</text:p></office:text></office:body></office:document-content>`,
    'styles.xml': `${XML}<office:document-styles ${ns} office:version="1.3"><office:automatic-styles><style:style style:name="F" style:family="graphic"><style:graphic-properties style:wrap="parallel" style:horizontal-pos="from-left" style:horizontal-rel="paragraph" style:vertical-pos="from-top" style:vertical-rel="paragraph"/></style:style>`
      + '<style:page-layout style:name="L"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="1cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/><style:header-style><style:header-footer-properties fo:min-height="1cm"/></style:header-style></style:page-layout></office:automatic-styles>'
      + `<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="L"><style:header><text:p>${box}${'OWN words '.repeat(30)}</text:p></style:header></style:master-page></office:master-styles></office:document-styles>`,
    'settings.xml': `${XML}<office:document-settings ${ns} office:version="1.3"><office:settings><config:config-item-set config:name="ooo:configuration-settings">${former == null ? '' : `<config:config-item config:name="UseFormerTextWrapping" config:type="boolean">${former}</config:config-item>`}</config:config-item-set></office:settings></office:document-settings>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
};

const left = ['header', 'default', box([2, 2, 6, 3])];
const PRINTED = [
  ['a box on each page', body(60), [left]],
  ['a box over the text, on each page', body(60), [['header', 'default', box([2, 2, 6, 3], 'TopAndBottom')]]],
  ['a table over three pages', body(3) + table(100), [left, ['footer', 'default', box([2, 24, 6, 3])]]],
  ['tables that begin beside the box, one with a repeated header row', para('P1') + table(60, { head: '<w:trPr><w:tblHeader/></w:trPr>' }) + table(3, { pr: '<w:pageBreakBefore/>' }) + body(1), [left]],
  ['a footer box over the text', body(60), [left, ['footer', 'default', box([4, 24, 12, 3], 'TopAndBottom')]]],
  // The page has room left below its text: the next page's float must not stand there.
  ['notes above a footer box', [1, 2, 3, 4, 5, 6].map((i) => body(8) + noted(i)).join(''), [left, ['footer', 'default', box([4, 24, 12, 3], 'TopAndBottom')]]],
  ['page breaks before paragraphs', body(2) + para('Q1 alpha beta', '<w:pageBreakBefore/>') + body(2) + para('Q2 alpha beta', '<w:pageBreakBefore/>'), [left]],
  ['two boxes', body(40), [['header', 'default', box([2, 2, 5, 3]) + box([14, 2, 5, 6])]]],
  ['mirrored margins', body(75), [left], true],
];

export async function zoneHoles(browser, port, check, pageErrors) {
  let page = null;
  // A fresh page each, or the app brings the last document back.
  const open = async (content, zones, mirror) => {
    await page?.context().close();
    page = await (await browser.newContext({ viewport: { width: 1200, height: 1300 }, locale: 'en-US', serviceWorkers: 'block' })).newPage();
    collectErrors(page, pageErrors, 'header holes: ');
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'x.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: typeof content === 'string' ? docx(content, zones, mirror) : content });
    await page.waitForFunction(() => /^(P1|T0)/.test(document.querySelector('.tiptap-host .tiptap').textContent), null, { timeout: 30_000 });
    await settle(page, true);
  };
  try {
    for (const [name, content, zones, ok] of CASES) {
      await open(content, zones);
      const r = await page.evaluate(read);
      check(ok(r) && !r.over.length, `${name}: the text keeps clear (${r.lines.length} pages, over ${JSON.stringify(r.over.slice(0, 3))}, ${JSON.stringify(r.lines[0].slice(0, 6).map((l) => l.map((v) => +v.toFixed(2))))})`);
    }
    for (const [name, xml] of NONE) {
      await open(body(3), [['header', 'default', xml]]);
      const r = await page.evaluate(read);
      check(near(r.lines[0][0][0], 2) && near(r.lines[0][0][1], 3) && !r.floats, `${name}: the text stays as it is (${r.floats} floats)`);
    }
    // An ODT decides itself whether its header's text keeps clear of the header's frames.
    for (const [name, former] of [['off', false], ['on', true], ['missing', null]]) {
      await open(odt(former));
      const r = await page.evaluate(read), through = former === false;
      // How far the header's first line reaches in the print page's picture of it, cm.
      const printed = await page.evaluate((html) => {
        const svg = /--page-art-\d+: url\("data:image\/svg\+xml,([^"]*)"/.exec(html)?.[1];
        const art = document.body.appendChild(document.importNode(new DOMParser().parseFromString(decodeURIComponent(svg ?? '%3Csvg/%3E'), 'image/svg+xml').documentElement, true));
        const text = document.evaluate('.//text()[contains(., "OWN") and not(ancestor::*[local-name() = "style"])]', art, null, 9).singleNodeValue, range = document.createRange();
        if (text) range.selectNodeContents(text);
        const rects = text ? [...range.getClientRects()] : [], x = Math.max(...rects.filter((q) => q.top < rects[0].top + 5).map((q) => q.right)) - art.getBoundingClientRect().left;
        art.remove();
        return x / 96 * 2.54;
      }, await vectorHtml(page));
      check(r.own.n && !!r.own.on === through && (through ? printed > 15 : printed < 13.1), `an ODT's former text wrapping ${name}: the header's text ${through ? 'runs through' : 'keeps clear of'} its box (${r.own.on} of ${r.own.n}, printed to ${printed.toFixed(1)} cm)`);
      if (!through) continue;
      await page.waitForTimeout(1500);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => /^P1/.test(document.querySelector('.tiptap-host .tiptap')?.textContent ?? ''), null, { timeout: 30_000 });
      await settle(page, true);
      const again = await page.evaluate(read);
      check(again.own.on === r.own.on, `after a reload it still does (${again.own.on} of ${again.own.n})`);
      await page.evaluate(() => { window.showSaveFilePicker = undefined; });
      await page.click('.ribbon-tab-file');
      await page.click('.ribbon-menu [data-cmd="saveAs"]');
      await page.click('dialog[open] [data-format="odt"]');
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] [data-save]')]);
      const settings = strFromU8(unzipSync(await readFile(await file.path()))['settings.xml']);
      check(/UseFormerTextWrapping"[^>]*>false</.test(settings), 'saved as ODT the file says so again');
    }
    // Typed text moves the lines beside the box; the floats stay with the page, and undo brings all back.
    await open(body(20), [['header', 'default', box([2, 2, 6, 3])]]);
    const before = await page.evaluate(read);
    await page.evaluate(() => { const { editor } = document.querySelector('.tiptap-host .tiptap'); editor.commands.insertContentAt(1, 'new words '.repeat(60)); });
    await settle(page, true);
    const typed = await page.evaluate(read);
    check(!typed.over.length && typed.lines.every((p) => p.slice(0, 5).every((l) => near(l[0], 8.32))), `after an edit every page's text keeps clear (over ${typed.over.length})`);
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.undo());
    await settle(page, true);
    const undone = await page.evaluate(read);
    check(JSON.stringify(undone.lines.map((p) => p.length)) === JSON.stringify(before.lines.map((p) => p.length)), 'undone, the lines stand as before');
    // A block replaced under the floats, as a change of its type does, keeps them.
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().setTextSelection(3).setNode('heading', { level: 2 }).run());
    await settle(page, true);
    const heading = await page.evaluate(read);
    check(!heading.over.length && near(heading.lines[0][0][0], 8.32), `a first paragraph made a heading keeps clear (${heading.lines[0][0][0].toFixed(2)} cm)`);
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.undo());
    await settle(page, true);
    const html = await vectorHtml(page);
    check((html.match(/data-page-hole/g) ?? []).length >= before.lines.length, 'the vector PDF\'s print page holds the same floats');
    // Each line of the vector PDF stands where the page has it, and no page is added.
    for (const [name, content, zones, mirror] of PRINTED) {
      await open(content, zones, mirror);
      const live = await page.evaluate(read), paper = await vectorHtml(page);
      check(!live.over.length, `${name}: the page keeps clear (over ${JSON.stringify(live.over.slice(0, 3))})`);
      // The box counts from the sheet, so a left page's margin does not move it.
      if (mirror) {
        const at = await page.evaluate((html) => [...html.matchAll(/--page-art-\d+: url\("data:image\/svg\+xml,([^"]*)"/g)].map((m) => {
          const art = document.body.appendChild(document.importNode(new DOMParser().parseFromString(decodeURIComponent(m[1]), 'image/svg+xml').documentElement, true));
          const text = document.evaluate('.//text()[contains(., "BOX") and not(ancestor::*[local-name() = "style"])]', art, null, 9).singleNodeValue, range = document.createRange();
          if (text) range.selectNodeContents(text);
          const x = text ? (range.getBoundingClientRect().left - art.getBoundingClientRect().left) / 96 * 2.54 : NaN;
          art.remove();
          return x;
        }), paper);
        check(at.length > 1 && at.every((x) => near(x, at[0], 0.05) && x > 2 && x < 3), `${name}: the box is printed at its place on both sides (${at.map((x) => x.toFixed(2))})`);
      }
      // Only Chromium prints to a file.
      if (browser.browserType().name() !== 'chromium') continue;
      const sheet = await browser.newPage();
      await sheet.setContent(paper, { waitUntil: 'load' });
      const pages = pdfPages(await sheet.pdf({ preferCSSPageSize: true }));
      await sheet.close();
      const cm = (pt) => pt / 72 * 2.54;
      const off = live.lines.flatMap((lines, p) => lines.filter(([left, top, , bottom]) => !pages[p]?.runs.some((r) => r.text.trim() && near(cm(r.x), left, 0.1) && cm(r.y) > top && cm(r.y) < bottom + 0.05))
        .map((l) => `${p + 1}:${l.slice(0, 2).map((v) => v.toFixed(1))}`));
      check(pages.length === live.lines.length && !off.length, `${name}: the vector PDF sets each line there too (${pages.length} of ${live.lines.length} pages, off ${off.length}: ${off.slice(0, 4).join(' ')})`);
    }
  } finally {
    await page?.context().close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DOM_PORT ?? 4941), { check, failures } = checker(), pageErrors = [];
  const server = await devServer(port), { browser } = await openApp(port);
  try {
    await zoneHoles(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
