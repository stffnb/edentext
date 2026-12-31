// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The raster PDF draws what the page shows, in every engine (export/pdf.ts): the text at its
// margin, the page border, emphasis marks, a section's column line and the watermark at its
// angle, and formulas: html2canvas drew MathML blank (Chromium) or as loose text without bars
// (Firefox, WebKit), so each is a picture the browser typeset (formulaPicture.ts). Firefox once copied the page's CSP into html2canvas's frame, which then refused the
// stylesheet: no margins, no border, no marks. The page's JPEG is read back from the PDF bytes.
import { zipSync, strToU8 } from 'fflate';
import { readFile } from 'node:fs/promises';
import { settle } from '../browser.mjs';
import { pdfPages } from '../smoke/pdfPages.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const run = (t, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const para = (inner, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const page = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>';
const ring = `<w:pgBorders w:offsetFrom="page">${['top', 'left', 'bottom', 'right'].map((k) => `<w:${k} w:val="single" w:sz="24" w:space="24" w:color="0000FF"/>`).join('')}</w:pgBorders>`;
const words = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore. ';
// A watermark turned 45° and half transparent, in the header as both word processors keep it.
const M = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const mr = (t) => `<m:r><m:t>${t}</m:t></m:r>`;
const frac = `<m:f><m:num>${mr('a+b')}</m:num><m:den>${mr('c')}</m:den></m:f>`;
const root = `<m:rad><m:deg>${mr('3')}</m:deg><m:e><m:sSup><m:e>${mr('x')}</m:e><m:sup>${mr('2')}</m:sup></m:sSup></m:e></m:rad>`;
const cell = (t) => `<m:e>${mr(t)}</m:e>`;
const matrix = `<m:d><m:e><m:m><m:mr>${cell('1')}${cell('2')}</m:mr><m:mr>${cell('3')}${cell('4')}</m:mr></m:m></m:e></m:d>`;
const mark = '<w:r><w:pict><v:shape id="PowerPlusWaterMarkObject1" type="#_x0000_t136" style="position:absolute;width:400pt;height:100pt;rotation:315;z-index:-1" fillcolor="#c00000" stroked="f"><v:fill opacity=".5"/><v:textpath style="font-family:&quot;Liberation Sans&quot;;font-size:1pt" string="DRAFT"/></v:shape></w:pict></w:r>';

function rasterDocx() {
  const body = [
    para(run('Plain line above the marks.')),
    para(run('Marked words here', '<w:em w:val="dot"/>')),
    para(run(words.repeat(5)), `<w:sectPr><w:headerReference w:type="default" r:id="h1"/><w:type w:val="continuous"/>${page}${ring}<w:cols w:num="2" w:sep="1" w:space="708"/></w:sectPr>`),
    para(run('After the columns.')),
    para(run('Formulas ') + `<m:oMath ${M}>${frac}</m:oMath>` + run(' and ') + `<m:oMath ${M}>${root}</m:oMath>`),
    para(`<m:oMathPara ${M}><m:oMath>${matrix}</m:oMath></m:oMathPara>`),
    `<w:sectPr><w:headerReference w:type="default" r:id="h1"/><w:type w:val="continuous"/>${page}`
      + `${ring}</w:sectPr>`,
  ].join('');
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/h1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>',
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="h1" Type="${REL}/header" Target="h1.xml"/><Relationship Id="st" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    // Its own empty defaults, or Word's spacing would stand in for them.
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}><w:docDefaults><w:rPrDefault/><w:pPrDefault/></w:docDefaults></w:styles>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
    'word/h1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W}>${para(run('Raster header') + mark)}</w:hdr>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}

export async function checkRasterPdf({ page: tab, check }) {
  await tab.setInputFiles('input.file-input[accept*=".odt"]',
    { name: 'raster.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: rasterDocx() });
  await tab.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('After the columns'), null, { timeout: 30_000 });
  await settle(tab, true);
  // Colours html2canvas cannot parse (a comment's color-mix() tint, lab spaces) are plain in its copy.
  const odd = await tab.addStyleTag({ content: '.paper .tiptap p:first-child { text-decoration: underline color-mix(in srgb, #00f 50%, transparent); outline: 1px solid oklch(0.6 0.1 30 / 0.01); }' });
  await tab.evaluate(() => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = new Uint8Array(buf); }; });
  await tab.click('.ribbon-tab-file');
  await tab.click('[data-cmd="export"]'); await tab.click('dialog[open] [data-format="pdf"]'); await tab.click('dialog[open] [data-export]');
  await tab.check('dialog[open] input[name="pdf-kind"][value="raster"]');
  await tab.click('dialog[open] [data-pdf-export-go]');
  await tab.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 });
  await odd.evaluate((el) => el.remove());
  const got = await tab.evaluate(async () => {
    delete window.__edentextPdfSink;
    // The first page's JPEG, as jsPDF writes it: a DCTDecode stream.
    const bytes = window.__pdfBytes;
    const text = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
    const at = text.indexOf('/DCTDecode');
    const start = text.indexOf('stream', at) + 'stream'.length + (text[text.indexOf('stream', at) + 6] === '\r' ? 2 : 1);
    const img = await createImageBitmap(new Blob([bytes.slice(start, text.indexOf('endstream', start))], { type: 'image/jpeg' }));
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    const at2 = (x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [px[i], px[i + 1], px[i + 2]]; };
    const ink = ([r, g, b]) => r < 110 && g < 110 && b < 110;
    const blue = ([r, g, b]) => b > 150 && r < 90 && g < 90;
    const red = ([r, g, b]) => r > 150 && g < 190 && b < 190 && r - g > 50;
    // Editor geometry in page px, scaled to the image.
    const paper = document.querySelector('.paper');
    const zoom = paper.getBoundingClientRect().width / paper.offsetWidth;
    const k = img.width / paper.offsetWidth;
    const base = paper.getBoundingClientRect();
    const box = (r) => ({ left: (r.left - base.left) / zoom * k, right: (r.right - base.left) / zoom * k, top: (r.top - base.top) / zoom * k, bottom: (r.bottom - base.top) / zoom * k });
    const count = (x0, x1, y0, y1, test) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (test(at2(x, y))) n++; return n; };
    const ps = [...document.querySelectorAll('.tiptap-host .tiptap p')];
    const marked = ps.find((p) => p.textContent.startsWith('Marked'));
    const r = document.createRange();
    r.selectNodeContents(marked.querySelector('.em-ch')?.firstChild ?? marked);
    const glyphs = box(r.getClientRects()[0]);
    const line = box(marked.getBoundingClientRect());
    const body = box(ps[0].getBoundingClientRect());
    const margin = body.left;
    // Ink left of the margin on the body's lines: the text drawn from the page edge.
    const outside = count(Math.round(margin * 0.25), Math.round(margin - 4), Math.round(body.top), Math.round(line.bottom), ink);
    const inside = count(Math.round(margin), Math.round(margin + 200 * k), Math.round(body.top), Math.round(body.bottom), ink);
    // The marks sit above the glyphs, in the room the marks grow the line by.
    const dots = count(Math.round(glyphs.left), Math.round(line.right), Math.round(line.top + 1), Math.round(glyphs.top - 1), ink);
    // The page border runs down the left edge, outside the margin.
    let border = 0;
    for (let x = 0; x < margin; x++) border = Math.max(border, count(x, x + 1, 0, img.height, blue) / img.height);
    // The column line: a vertical run of ink in the middle of the section's gap.
    const sec = document.querySelector('.tiptap-host .tiptap .columns-node');
    const sb = box(sec.getBoundingClientRect());
    const mid = (sb.left + sb.right) / 2;
    let rule = 0;
    for (let x = Math.round(mid - 6 * k); x < mid + 6 * k; x++) rule = Math.max(rule, count(x, x + 1, Math.round(sb.top), Math.round(sb.bottom), ink) / (sb.bottom - sb.top));
    // The watermark at 45°: its red is spread over a square, not a band twice as turned.
    const reds = [];
    for (let y = 0; y < img.height; y += 4) for (let x = 0; x < img.width; x += 4) if (red(at2(x, y))) reds.push([x, y]);
    const span = (i) => Math.max(...reds.map((p) => p[i])) - Math.min(...reds.map((p) => p[i]));
    const strength = reds.length ? Math.min(...reds.map(([x, y]) => at2(x, y)[1])) : 255;
    // Each formula shows ink, a fraction its bar and a root its line: one row of ink across
    // the fraction or the radicand.
    const longest = (el) => {
      const b = box(el.getBoundingClientRect());
      const parts = el.tagName === 'mfrac' ? [el] : el.tagName === 'mroot' ? [el.firstElementChild] : [...el.children];
      const w = { left: Math.min(...parts.map((p) => box(p.getBoundingClientRect()).left)), right: Math.max(...parts.map((p) => box(p.getBoundingClientRect()).right)) };
      const dark = ([r, g, b]) => r < 160 && g < 160 && b < 160;
      let most = 0;
      for (let y = Math.round(b.top); y < b.bottom; y++) {
        let run = 0;
        for (let x = Math.round(b.left); x < b.right; x++) { run = dark(at2(x, y)) ? run + 1 : 0; most = Math.max(most, run); }
      }
      return Math.round((most / (w.right - w.left)) * 100);
    };
    const formulas = [...document.querySelectorAll('.tiptap-host .tiptap .formula')].map((f) => {
      const b = box(f.getBoundingClientRect());
      const bar = f.querySelector('mfrac, mroot, msqrt');
      return { ink: count(Math.round(b.left), Math.round(b.right), Math.round(b.top), Math.round(b.bottom), ink), bar: bar ? longest(bar) : null };
    });
    return { size: `${img.width}x${img.height}`, formulas, outside, inside, dots, border: Math.round(border * 100), rule: Math.round(rule * 100),
      mark: reds.length ? Math.round((span(0) / span(1)) * 100) / 100 : 0, strength };
  });
  await tab.evaluate(() => { window.__pdfBytes = null; });
  check(got.inside > 50 && got.outside === 0 && got.border > 60 && got.dots > 20,
    `the raster PDF keeps the margins, the page border and the emphasis marks (${JSON.stringify(got)})`);
  // Red over white at half strength keeps its green channel near 128 (#c00000), at a quarter near 191.
  check(got.rule > 60 && got.mark > 0.6 && got.mark < 1.6 && got.strength < 160,
    `the raster PDF draws the column line and the watermark at its angle and strength (${JSON.stringify(got)})`);
  check(got.formulas.length === 3 && got.formulas.every((f) => f.ink > 40 && (f.bar === null || f.bar > 70)),
    `the raster PDF draws each formula, its fraction bar and root line (${JSON.stringify(got.formulas)})`);
}

// A frame or formula selected while exporting prints as one that is not: no outline, no handles.
export async function checkRasterSelection({ page: tab, check }) {
  const p = (...content) => ({ type: 'paragraph', content }), t = (text) => ({ type: 'text', text });
  const src = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#8cf"/></svg>')}`;
  const pages = await tab.evaluate(async (doc) => {
    const { editor } = document.querySelector('.tiptap-host .tiptap');
    editor.commands.setContent(doc);
    const at = {};
    editor.state.doc.descendants((n, pos) => { at[n.type.name] ??= pos; });
    window.__select = (name) => editor.chain().focus()[name === 'image' || name === 'formula' ? 'setNodeSelection' : 'setTextSelection'](name === 'textBox' ? at.textBox + 3 : at[name] ?? 1).run();
    return Object.keys(at);
  }, { type: 'doc', content: [p(t('one')), p({ type: 'textBox', attrs: { width: 300, height: 80, wrap: 'topBottom' }, content: [p(t('in the box'))] }),
    p({ type: 'image', attrs: { src, width: 200, height: 100 } }), p(t('f '), { type: 'formula', attrs: { latex: 'x^2' } })] });
  await settle(tab, true);
  const drawn = {};
  for (const name of ['none', 'textBox', 'image', 'formula']) {
    await tab.evaluate((n) => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = new Uint8Array(buf); }; window.__select(n); }, name);
    await tab.waitForTimeout(300);
    await tab.click('.ribbon-tab-file');
    await tab.click('[data-cmd="export"]'); await tab.click('dialog[open] [data-format="pdf"]'); await tab.click('dialog[open] [data-export]');
    await tab.check('dialog[open] input[name="pdf-kind"][value="raster"]');
    await tab.click('dialog[open] [data-pdf-export-go]');
    await tab.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 });
    // How many pixels of the first page's JPEG are another colour than with nothing selected.
    drawn[name] = await tab.evaluate(async () => {
      const text = Array.from(window.__pdfBytes, (b) => String.fromCharCode(b)).join(''), at = text.indexOf('stream', text.indexOf('/DCTDecode')) + 6;
      const img = await createImageBitmap(new Blob([window.__pdfBytes.slice(at + (text[at] === '\r' ? 2 : 1), text.indexOf('endstream', at))], { type: 'image/jpeg' }));
      const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height), plain = window.__plain ??= data;
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if ([0, 1, 2].some((c) => Math.abs(data[i + c] - plain[i + c]) > 40)) n++;
      return n;
    });
  }
  await tab.evaluate(() => { delete window.__edentextPdfSink; delete window.__pdfBytes; delete window.__select; delete window.__plain; });
  check(pages.includes('formula') && Object.values(drawn).every((n) => n === 0), `the raster PDF shows no selection (pixels changed: ${JSON.stringify(drawn)})`);
}

// Turned text (cells both ways, at each place across the cell and over several rows; a box,
// a shape, Asian letters, a rotated run) is drawn where the page has it: the ink of each
// block in the PDF's picture covers what its letters cover on the page.
export async function checkRasterTurned({ page: tab, check }) {
  const p = (...content) => ({ type: 'paragraph', content }), t = (text) => ({ type: 'text', text });
  const cell = (attrs, ...content) => ({ type: 'tableCell', attrs, content });
  const long = 'A long text that wraps over a few lines of the cell';
  const table = (textFlow) => ({ type: 'table', content: [
    { type: 'tableRow', attrs: { rowHeight: 110 }, content: [null, 'middle', 'bottom'].map((verticalAlign) => cell({ textFlow, verticalAlign }, p(t('Physics yes')), p(t('two')))) },
    { type: 'tableRow', attrs: { rowHeight: 60 }, content: [cell({ textFlow, rowspan: 2 }, p(t(long))), cell({ textFlow, rowspan: 2 }, { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('item'))] }] }), cell({}, p(t('n')))] },
    { type: 'tableRow', attrs: { rowHeight: 60 }, content: [cell({}, p(t('n')))] }] });
  const box = (attrs, text = 'Box text one goes on') => ({ type: 'textBox', attrs: { width: 120, height: 110, ...attrs }, content: [p(t(text))] });
  await tab.evaluate((doc) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(doc), { type: 'doc', content: [table('btLr'), p(t('-')), table('tbRl'),
    p(box({ textVertical: 'up' }), box({ textVertical: 'down', textVAlign: 'middle' }), box({ textVertical: 'down', shapeKind: 'ellipse', fillColor: '#ddffdd', strokeColor: '#ddffdd' }), box({ textVertical: 'down' }, '縦書き文字、日本ABC')),
    p(t('Turned '), { type: 'text', text: 'rotated', marks: [{ type: 'textStyle', attrs: { textRotation: 90 } }] })] });
  await settle(tab, true);
  const live = await tab.evaluate(() => {
    const paper = document.querySelector('.paper').getBoundingClientRect(), range = document.createRange();
    const rel = (r) => [r.left - paper.left, r.top - paper.top, r.right - paper.left, r.bottom - paper.top].map((v) => v / (paper.width / 794));
    return [...document.querySelectorAll('.tiptap-host .tiptap :is([data-text-flow], .textbox-content, .ea-rot)')].map((el) => {
      range.selectNodeContents(el);
      const walk = document.createTreeWalker(el, 4), rects = [];
      while (walk.nextNode()) { range.selectNodeContents(walk.currentNode); rects.push(...range.getClientRects()); }
      return { text: el.textContent, box: rel(el.getBoundingClientRect()), ink: rel({ left: Math.min(...rects.map((r) => r.left)), top: Math.min(...rects.map((r) => r.top)), right: Math.max(...rects.map((r) => r.right)), bottom: Math.max(...rects.map((r) => r.bottom)) }), list: !!el.querySelector('li') };
    });
  });
  // The ink the raster PDF has in each block's box on its nth page.
  const draw = async (live, page = 0) => {
    await tab.evaluate(() => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = new Uint8Array(buf); }; });
    await tab.click('.ribbon-tab-file');
    await tab.click('[data-cmd="export"]'); await tab.click('dialog[open] [data-format="pdf"]'); await tab.click('dialog[open] [data-export]');
    await tab.check('dialog[open] input[name="pdf-kind"][value="raster"]');
    await tab.click('dialog[open] [data-pdf-export-go]');
    await tab.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 });
    return tab.evaluate(async ([blocks, page]) => {
      const text = Array.from(window.__pdfBytes, (b) => String.fromCharCode(b)).join(''), at = text.indexOf('stream', [...text.matchAll(/\/DCTDecode/g)][page].index) + 6;
      const img = await createImageBitmap(new Blob([window.__pdfBytes.slice(at + (text[at] === '\r' ? 2 : 1), text.indexOf('endstream', at))], { type: 'image/jpeg' }));
      const canvas = document.createElement('canvas');
      canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext('2d'), z = img.width / 794;
      ctx.drawImage(img, 0, 0);
      delete window.__edentextPdfSink; delete window.__pdfBytes;
      return blocks.map(({ box: [l, t, r, b] }) => {
        // Inside the cell's own lines.
        const x0 = Math.round((l + 2.5) * z), y0 = Math.round((t + 2.5) * z), w = Math.round((r - l - 5) * z), h = Math.round((b - t - 5) * z);
        const { data } = ctx.getImageData(x0, y0, w, h), out = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = 0; i < w * h; i++) if (data[i * 4 + 1] < 110) { const x = x0 + (i % w), y = y0 + Math.floor(i / w); out[0] = Math.min(out[0], x); out[1] = Math.min(out[1], y); out[2] = Math.max(out[2], x + 1); out[3] = Math.max(out[3], y + 1); }
        return out.map((v) => v / z);
      });
    }, [live, page]);
  };
  const drawn = await draw(live);
  // Letters keep a few px inside their line's box; a list's label stands before its text.
  const off = live.flatMap(({ text, ink, list }, i) => (drawn[i].every((v, k) => { const d = k < 2 ? v - ink[k] : ink[k] - v; return d > -3 && d < 13 || (list && d < 0 && d > -30); }) ? [] : [`${text}: ${ink.map(Math.round)} / ${drawn[i].map(Math.round)}`]));
  check(live.length === 15 && !off.length, `the raster PDF draws turned text where the page has it (${live.length} blocks; ${off.join('; ') || 'ok'})`);
  // On a row's later page the text stands in the row's part there, the rows as high as on the page and the repeated header above.
  const head = { type: 'tableRow', content: [cell({}, p(t('Head'))), cell({}, p(t('B')))] };
  await tab.evaluate((doc) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(doc), { type: 'doc', content: [...Array.from({ length: 35 }, () => p(t('-'))),
    { type: 'table', attrs: { repeatHeader: 1 }, content: [head, { type: 'tableRow', attrs: { rowHeight: 1000 }, content: [cell({ textFlow: 'btLr' }, p(t('Long '.repeat(15)))), cell({ textFlow: 'tbRl' }, p(t('b')))] }] }, p(t('After'))] });
  await settle(tab, true, 60_000, 1000);
  const second = await tab.evaluate(() => {
    const root = document.querySelector('.tiptap-host .tiptap'), o = root.getBoundingClientRect(), z = o.width / root.offsetWidth, range = document.createRange();
    return [root.querySelector('[data-header-copy] p'), root.querySelector('[data-text-flow] > p'), [...root.children].findLast((el) => el.textContent === 'After')].map((el) => {
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect(), ink = [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top].map((v, k) => v / z - (k % 2) * 1143);
      return { text: el.textContent.slice(0, 5), ink, box: ink.map((v, k) => v + (k < 2 ? -2.5 : 2.5)) };
    });
  });
  const shown = await draw(second, 1), astray = second.filter(({ ink }, i) => !shown[i].every((v, k) => Math.abs(v - ink[k]) < 13));
  check(second.every(({ ink }) => ink[1] > 70 && ink[3] < 1050) && !astray.length, `the raster PDF draws a row's later part as the page has it (${second.map(({ text, ink }, i) => `${text}: ${ink.map(Math.round)} / ${shown[i].map(Math.round)}`).join('; ')})`);
}

// The vector PDF's print page, as the export dialog hands it to the engine.
export async function vectorHtml(tab) {
  await tab.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (h) => { window.__printHtml = h; }; });
  await tab.click('.ribbon-tab-file');
  await tab.click('[data-cmd="export"]'); await tab.click('dialog[open] [data-format="pdf"]'); await tab.click('dialog[open] [data-export]');
  await tab.check('dialog[open] input[name="pdf-kind"][value="vector"]');
  await tab.click('dialog[open] [data-pdf-export-go]');
  await tab.waitForFunction(() => window.__printHtml, null, { timeout: 60_000 });
  return tab.evaluate(() => { delete window.__edentextPrintSink; return window.__printHtml; });
}

// The vector PDF's print page is the document's HTML without node views or decorations, so
// it takes their looks over: each list's label and start (a named list style's too), each
// label's own format (level, first portion, paragraph style; in a cell and a box), each
// formula's MathML and a shape's, a line's and WordArt's drawn layers.
export async function checkVectorPage({ page: tab, check }) {
  await tab.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    const t = (s) => ({ type: 'text', text: s });
    const li = (s, sub) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [t(s)] }, ...(sub ? [sub] : [])] });
    const box = (attrs, text) => ({ type: 'textBox', attrs: { width: 160, height: 80, ...attrs }, content: [{ type: 'paragraph', content: text ? [t(text)] : [] }] });
    const run = (s, ...marks) => ({ type: 'text', text: s, marks });
    const look = (attrs) => ({ type: 'textStyle', attrs });
    const item = (content, type = 'paragraph', attrs = {}) => ({ type: 'listItem', content: [{ type, attrs, content }] });
    const own = { fontFamily: 'Liberation Mono', fontWeight: 'bold', fontStyle: 'italic', fontSize: '20pt', color: '#c00000' };
    const labelled = [
      { type: 'orderedList', attrs: { markerFormat: own }, content: [item([t('level')]), item([t('centred')], 'paragraph', { textAlign: 'center' }),
        { type: 'listItem', content: [{ type: 'paragraph', content: [t('outer')] }, { type: 'orderedList', content: [item([t('plain sub')])] }] }] },
      { type: 'orderedList', attrs: { markerFormat: { fontFamily: 'Liberation Mono' } }, content: [item([t('font')])] },
      { type: 'bulletList', content: [item([run('portion', { type: 'bold' }, look({ fontSize: '18pt', color: '#0000c0' })), t(' plain')]), item([]),
        item([run('named', { type: 'charStyle', attrs: { name: 'Strong Emphasis' } })]), item([t('heading')], 'heading', { level: 1 })] },
    ];
    const boxed = { type: 'bulletList', content: [item([box({}, 'in line'), run('after a box', { type: 'italic' })])] };
    ed.commands.setContent({ type: 'doc', content: [
      { type: 'paragraph', content: [t('Formulas '), { type: 'formula', attrs: { latex: '\\frac{a+b}{c}' } }, t(' and '), { type: 'formula', attrs: { latex: '\\sqrt[3]{x^2}' } }] },
      { type: 'orderedList', attrs: { listStyleName: 'Outline I.A.1' }, content: [li('first', { type: 'orderedList', content: [li('sub')] }), li('second')] },
      { type: 'orderedList', attrs: { start: 4 }, content: [li('four')] },
      { type: 'paragraph', content: [box({ shapeKind: 'triangle', fillColor: '#ff0000' }, 'Tri'), box({ textWarp: 'textArchUp' }, 'Arch'), box({ shapeKind: 'line', height: 2, strokeColor: '#0000ff' })] },
      ...labelled, boxed,
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: labelled }] }] },
      { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, height: 200 }, content: labelled }] },
    ] });
  });
  await settle(tab, true);
  // What a page shows of each: the page's own looks are read the same way as the print page's.
  const live = await tab.evaluate(() => {
    window.__looks = (root, boxes) => ({
      lists: [...root.querySelectorAll('ol, ul')].map((l) => `${l.getAttribute('data-eff-list-style')}@${l.getAttribute('start') ?? ''}`),
      labels: [...root.querySelectorAll('li > :is(p, h1)')].map((b) => {
        const c = b.ownerDocument.defaultView.getComputedStyle(b, '::before');
        return [b.textContent, c.fontFamily, c.fontWeight, c.fontStyle, c.fontSize, c.color, c.float, c.lineHeight].join('|');
      }),
      formulas: [...root.querySelectorAll('.formula')].map((f) => Math.round(f.getBoundingClientRect().width)),
      layers: [...root.querySelectorAll(boxes)].map((b) => b.querySelectorAll('.textbox-outline, .textbox-line, .textbox-warp').length),
    });
    return window.__looks(document.querySelector('.tiptap-host .tiptap'), '.textbox-node');
  });
  await tab.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (h) => { window.__printHtml = h; }; });
  await vectorHtml(tab);
  // The print page in a frame of this page, so its fonts load as the print engine's would.
  const printed = await tab.evaluate(async () => {
    delete window.__edentextPrintSink;
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed; left:0; top:0; width:900px; height:1200px; border:0';
    document.body.appendChild(frame);
    frame.contentDocument.open(); frame.contentDocument.write(window.__printHtml); frame.contentDocument.close();
    window.__printHtml = null;
    await frame.contentDocument.fonts.ready;
    await new Promise((r) => setTimeout(r, 300));
    const root = frame.contentDocument.querySelector('.tiptap');
    const got = { ...window.__looks(root, 'div[data-textbox]'), latex: /\\frac|\\sqrt/.test(root.textContent) };
    frame.remove();
    delete window.__looks;
    return got;
  });
  check(JSON.stringify(printed.lists) === JSON.stringify(live.lists),
    `the vector PDF numbers each list as the page does (${JSON.stringify({ live: live.lists, printed: printed.lists })})`);
  const apart = live.labels.flatMap((l, i) => (l === printed.labels[i] ? [] : [[l, printed.labels[i]]]));
  check(live.labels.length === 32 && printed.labels.length === live.labels.length && !apart.length,
    `the vector PDF draws each list label in its own format as the page does (${live.labels.length} labels, apart: ${JSON.stringify(apart.slice(0, 4))})`);
  check(!printed.latex && printed.formulas.length === live.formulas.length && printed.formulas.every((w, i) => Math.abs(w - live.formulas[i]) <= 3),
    `the vector PDF typesets each formula as the page does (${JSON.stringify({ live: live.formulas, printed: printed.formulas, latex: printed.latex })})`);
  check(live.layers.slice(0, 3).join() === '1,1,1' && printed.layers.join() === live.layers.join(),
    `the vector PDF draws a shape's outline, a line and WordArt (${JSON.stringify({ live: live.layers, printed: printed.layers })})`);
  await checkVectorLooks({ page: tab, check });
}

// Styles whose lines, box, highlight, width and raise the page draws on each piece of text,
// fitted text, two lines in one, a turned run, a spread line and an exact row, in the body, a cell and a box.
const LOOKS = {
  Under: '<w:u w:val="double" w:color="C00000"/>', Lit: '<w:shd w:val="clear" w:color="auto" w:fill="FFFF00"/>',
  Boxed: '<w:bdr w:val="single" w:sz="8" w:space="1" w:color="0000FF"/>', Wide: '<w:w w:val="150"/>',
  Struck: '<w:strike/><w:u w:val="dotted"/>', Raised: '<w:vertAlign w:val="superscript"/>', Words: '<w:u w:val="words"/>',
};
function looksDocx() {
  const styles = Object.entries(LOOKS).map(([n, r]) => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="P${n}"><w:name w:val="P${n}"/><w:rPr>${r}</w:rPr></w:style>`
    + `<w:style w:type="character" w:customStyle="1" w:styleId="C${n}"><w:name w:val="C${n}"/><w:rPr>${r}</w:rPr></w:style>`).join('');
  const all = Object.keys(LOOKS).flatMap((n) => [
    para(run(`${n} style text `) + run('bold', '<w:b/>') + run(' off', '<w:u w:val="none"/><w:strike w:val="0"/><w:w w:val="100"/><w:vertAlign w:val="baseline"/>'), `<w:pStyle w:val="P${n}"/>`),
    para(run('Plain ') + run(`${n} by character`, `<w:rStyle w:val="C${n}"/>`) + run(' end'))]).join('');
  const fit = (t, w, id) => run(t, `<w:fitText w:val="${w}" w:id="${id}"/>`);
  const own = para(run('Fit ') + fit('spaced', 2880, 1) + run(' and ') + fit('narrow fitted words', 900, 2) + run(' end'))
    + para(run('Two ') + run('lines in one', '<w:eastAsianLayout w:id="3" w:combine="1" w:combineBrackets="round"/>') + run(' and ') + run('turned', '<w:eastAsianLayout w:id="4" w:vert="1"/>') + run(' end'))
    + para(run('Spread to the margin') + '<w:r><w:br/></w:r>' + run('and the rest'), '<w:jc w:val="both"/>');
  const tbl = (row, inner) => `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr>${row}<w:tc><w:tcPr><w:tcW w:w="9000" w:type="dxa"/></w:tcPr>${inner}</w:tc></w:tr></w:tbl>`;
  const body = all + own + tbl('', all + own) + para(run('Between'))
    + tbl('<w:trPr><w:trHeight w:val="600" w:hRule="exact"/></w:trPr>', ['one', 'two', 'three', 'four'].map((t) => para(run(`Exact ${t}`))).join('')) + para(run('After the row.'))
    + `<w:sectPr>${page}</w:sectPr>`;
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="s1" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}>${styles}</w:styles>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}

async function checkVectorLooks({ page: tab, check }) {
  await tab.setInputFiles('input.file-input[accept*=".odt"]',
    { name: 'looks.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: looksDocx() });
  await tab.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('After the row.'), null, { timeout: 30_000 });
  // The styled paragraphs in a text box too, and paragraphs a condition hides or leaves shown.
  await tab.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    const own = ed.getJSON().content.filter((n) => n.type === 'paragraph').slice(0, 14);
    const cond = (condition, text) => ({ type: 'paragraph', content: [{ type: 'hiddenParagraph', attrs: { condition } }, { type: 'text', text }] });
    const field = { type: 'paragraph', attrs: { styleName: 'PStruck' }, content: [{ type: 'text', text: 'Field ' }, { type: 'conditionalText', attrs: { condition: '1 == 1', then: 'in a line', else: '' } }] };
    const conds = [cond('1 == 1', 'Hidden by a condition'), cond('1 == 2', 'Shown by a condition')];
    ed.commands.insertContentAt(ed.state.doc.content.size, [field, ...conds,
      { type: 'bulletList', content: conds.map((p) => ({ type: 'listItem', content: [p] })) },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: conds }] }] },
      { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 400, height: 100 }, content: [...own, ...conds] }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Last line' }] }]);
  });
  await settle(tab, true);
  // Each block's text cut where its look changes: lines, colour behind, box, size, place and width.
  await tab.evaluate(() => {
    window.__looks = (root, k) => [...root.querySelectorAll('p')].filter((p) => !p.querySelector('p') && p.textContent.trim()).map((p) => {
      const view = p.ownerDocument.defaultView, base = p.getBoundingClientRect(), out = [];
      const walk = p.ownerDocument.createTreeWalker(p, 4);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        const look = [];
        for (let e = t.parentElement; e && e !== p; e = e.parentElement) {
          const c = view.getComputedStyle(e);
          if (c.textDecorationLine !== 'none') look.push(`${c.textDecorationLine} ${c.textDecorationStyle} ${c.textDecorationColor}`);
          // A field's faint shading is the screen's alone.
          if (!/^rgba\(0, 0, 0, 0/.test(c.backgroundColor)) look.push(c.backgroundColor);
          if (parseFloat(c.borderTopWidth)) look.push(`box ${c.borderTopColor} ${[c.borderLeftWidth, c.borderRightWidth].map((w) => (parseFloat(w) ? 'side' : 'open')).join(' ')}`);
        }
        const key = look.join(' / '), last = out[out.length - 1];
        const r = p.ownerDocument.createRange();
        r.selectNodeContents(t);
        const b = r.getBoundingClientRect();
        if (!t.data.replace(/[\u2060\s]/g, '')) continue;
        const spot = { text: t.data.trim(), key, x: Math.round((b.left - base.left) / k), y: Math.round((b.top - base.top) / k), w: Math.round(b.width / k), h: Math.round(b.height / k) };
        if (last && last.key === key && last.y === spot.y && last.h === spot.h) { last.text += ` ${spot.text}`; last.w = spot.x + spot.w - last.x; } else out.push(spot);
      }
      return { text: p.textContent.replace(/\u2060/g, ''), height: Math.round(base.height / k), out };
    });
  });
  const live = await tab.evaluate(() => {
    const paper = document.querySelector('.paper');
    const root = document.querySelector('.tiptap-host .tiptap'), k = paper.getBoundingClientRect().width / paper.offsetWidth;
    return { looks: window.__looks(root, k), exact: root.querySelector('tr[data-fixed-height]').getBoundingClientRect().height / k };
  });
  await vectorHtml(tab);
  const printed = await tab.evaluate(async () => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed; left:0; top:0; width:794px; height:1200px; border:0';
    document.body.appendChild(frame);
    frame.contentDocument.open(); frame.contentDocument.write(window.__printHtml); frame.contentDocument.close();
    window.__printHtml = null;
    await frame.contentDocument.fonts.ready;
    await new Promise((r) => setTimeout(r, 300));
    const root = frame.contentDocument.querySelector('.tiptap');
    const got = { looks: window.__looks(root, 1), exact: root.querySelector('tr[data-fixed-height]').getBoundingClientRect().height };
    frame.remove();
    delete window.__looks;
    return got;
  });
  const near = (a, b) => a.key === b.key && a.text === b.text && ['x', 'y', 'w', 'h'].every((n) => Math.abs(a[n] - b[n]) <= 2);
  // A box is taken out of its line, so its blocks are matched by their order all the same.
  const hidden = (l) => l.filter((b) => b.text.startsWith('Hidden by')).map((b) => b.height).join();
  check(hidden(live.looks) === '0,0,0,0' && hidden(printed.looks) === '0,0,0,0',
    `a paragraph its condition hides stays out of the vector PDF, in a list, a cell and a box too (${JSON.stringify({ live: hidden(live.looks), printed: hidden(printed.looks) })})`);
  const off = live.looks.flatMap((l, i) => {
    const p = printed.looks[i];
    if (p && l.text === p.text && Math.abs(l.height - p.height) <= 2 && l.out.length === p.out.length && l.out.every((s, j) => near(s, p.out[j]))) return [];
    return [{ text: l.text, live: l, printed: p }];
  });
  const boxed = live.looks.findLastIndex((l) => l.text.startsWith('Under style'));
  check(boxed > 14 && JSON.stringify(live.looks.slice(boxed, boxed + 14)) === JSON.stringify(live.looks.slice(0, 14)),
    `a text box draws its text in its styles' looks as the body does (${JSON.stringify(live.looks[boxed])})`);
  if (process.env.LOOKS_DEBUG) for (const o of off) console.log(JSON.stringify(o));
  check(live.looks.length === printed.looks.length && !off.length,
    `the vector PDF draws styles' lines, boxes, highlights, widths and raises, fitted text, East Asian layout and justified spaces as the page does (${live.looks.length} blocks, apart: ${JSON.stringify(off.map((o) => o.text)).slice(0, 600)})`);
  check(Math.abs(live.exact - printed.exact) <= 2, `the vector PDF keeps an exact row's height (${JSON.stringify([live.exact, printed.exact])})`);
}

// A turned cell's lines run as long as all rows it spans are high, exact, minimum or grown by
// a neighbour, on the page and in the vector PDF; text level in such a cell keeps its place.
export async function checkTurnedCells({ page: tab, check }) {
  const p = (...content) => ({ type: 'paragraph', attrs: { lineHeight: 1, spaceBefore: 0, spaceAfter: 0 }, content }), t = (text, bold) => ({ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) });
  const table = (first, span, attrs, lines = 1) => ({ type: 'table', content: [0, 1, 2, 3].map((r) => ({ type: 'tableRow', attrs, content: [
    ...(r === 0 ? [{ ...first, attrs: { ...first.attrs, rowspan: span } }] : r >= span ? [{ type: 'tableCell', content: [p(t('z'))] }] : []),
    { type: 'tableCell', content: Array.from({ length: r ? 1 : lines }, () => p(t('n'))) }] })) });
  const turned = (textFlow, ...more) => ({ type: 'tableCell', attrs: { textFlow }, content: [p(t('Physics', true), { type: 'hardBreak' }, t('Room 13'), ...more)] });
  const content = [];
  for (const flow of ['btLr', 'tbRl']) for (const fixedHeight of [true, false]) for (const span of [1, 2, 3]) content.push(table(turned(flow), span, { rowHeight: span === 1 ? 72 : 42, fixedHeight }), p(t('-')));
  content.push(table(turned('btLr'), 1, { rowHeight: 42 }, 5), p(t('-')));
  content.push(table({ type: 'tableCell', attrs: { verticalAlign: 'bottom' }, content: ['one', 'two', 'three', 'four'].map((w) => p(t(w))) }, 2, { rowHeight: 42, fixedHeight: true }), p(t('-')));
  await tab.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content });
  await settle(tab);
  // Lines a run takes across the cell, and whether the cell holds them.
  const read = (root) => [...root.querySelectorAll('[data-text-flow], td[rowspan="2"]:not([data-text-flow])')].map((td) => {
    const doc = td.ownerDocument, walk = doc.createTreeWalker(td, 4), range = doc.createRange(), box = td.getBoundingClientRect(), out = [];
    for (let n; (n = walk.nextNode());) {
      range.selectNodeContents(n);
      const rects = [...range.getClientRects()];
      out.push(new Set(rects.map((r) => Math.round(r.left))).size, rects.every((r) => r.top >= box.top - 3 && r.bottom <= box.bottom + 3) ? 'in' : 'out');
    }
    return out.join(' ');
  });
  const live = await tab.evaluate(`(${read})(document.querySelector('.tiptap-host .tiptap'))`);
  const html = await vectorHtml(tab);
  await tab.evaluate(async (html) => {
    const frame = document.createElement('iframe');
    frame.id = 'turned-print';
    frame.style.cssText = 'position:fixed;left:0;top:0;width:794px;height:1123px;border:0';
    frame.srcdoc = html;
    await new Promise((done) => { frame.onload = done; document.body.append(frame); });
    await frame.contentDocument.fonts.ready;
  }, html);
  const printed = await tab.evaluate(`(${read})(document.getElementById('turned-print').contentDocument)`);
  await tab.evaluate(() => document.getElementById('turned-print').remove());
  const want = [...Array(13).fill('1 in 1 in'), '1 in 1 in 1 in 1 in'].join('|');
  check(live.join('|') === want, `a cell's turned text runs on over all rows it spans (${live.join('|')})`);
  check(printed.join('|') === want, `and in the vector PDF as on the page (${printed.join('|')})`);
}

// Turned text in a cell a page cuts, by its rows, by its neighbour's lines or in one tall row,
// stands whole in the cell's part on the first page, or on the next where that is too short.
export async function checkTurnedAcrossPages({ page: tab, check }) {
  // The turned text is spaced: its line's shift (editor.css --line-shift) goes across the line.
  const p = (text, lineHeight = 1) => ({ type: 'paragraph', attrs: { lineHeight, spaceBefore: 0, spaceAfter: 0 }, content: [{ type: 'text', text }] }), cell = (attrs, ...content) => ({ type: 'tableCell', attrs, content });
  const row = (rowHeight, ...content) => ({ type: 'tableRow', attrs: { rowHeight }, content });
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const span = (textFlow, verticalAlign) => list(60, (r) => row(22, ...(r ? [] : [cell({ textFlow, verticalAlign, rowspan: 60 }, p('Turned text', 1.5))]), cell({}, p(`r${r}`))));
  const beside = (textFlow, h, lines) => [row(h, cell({ textFlow }, p('Turned text', 1.5)), cell({}, ...list(lines, (i) => p(`l${i}`))))];
  const cases = { up: [20, span('btLr')], down: [20, span('tbRl', 'middle')], header: [20, [row(null, cell({}, p('Head')), cell({}, p('B'))), ...span('btLr', 'bottom')], 1],
    low: [51, span('btLr')], lines: [20, beside('tbRl', null, 60)], tall: [20, beside('btLr', 1500, 1)] };
  const got = {};
  for (const [name, [lead, content, repeatHeader = null]] of Object.entries(cases)) {
    await tab.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content: [...list(lead, (i) => p(`P${i}`)), { type: 'table', attrs: { repeatHeader }, content }, p('After')] });
    await settle(tab, true, 60_000, 1000);
    got[name] = await tab.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap'), o = root.getBoundingClientRect(), z = o.width / root.offsetWidth, range = document.createRange();
      const td = root.querySelector('[data-text-flow]'), box = td.getBoundingClientRect();
      range.selectNodeContents(td.querySelector('p'));
      const r = range.getBoundingClientRect(), y = [(r.top - o.top) / z, (r.bottom - o.top) / z];
      const page = Math.floor(y[0] / 1143), inside = r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
      const after = [...root.querySelectorAll('p')].at(-1).getBoundingClientRect();
      return { page: page + 1, shown: inside && r.height > 50 && y[1] - page * 1143 < 1123 - 75 && y[0] - page * 1143 > 75, clean: !td.querySelector('[data-page-break-spacer]'), pages: Math.floor((after.top - o.top) / z / 1143) + 1 };
    });
  }
  const ok = Object.entries(got).every(([name, g]) => g.shown && g.clean && g.page === (name === 'low' ? 2 : 1) && g.pages === (name === 'low' ? 3 : 2));
  check(ok, `turned text in a cell a page cuts stands whole in one part of it (${JSON.stringify(got)})`);
}

// A cell spanning rows goes on in a cell of its own on each page of the vector PDF its rows run over: every part
// of the table has all its columns, with its shading and lines, and every word the page and the column it has on the page.
// A row set higher than a page is parted there as well, each page full at most and the table as long as on the page.
export async function checkVectorSpans({ page: tab, check }) {
  let n = 0;
  const text = () => ({ type: 'text', text: `k${++n}k` }), p = (note) => ({ type: 'paragraph', attrs: { lineHeight: 1, spaceBefore: 0, spaceAfter: 0 }, content: [text(), ...(note ? [{ type: 'noteRef', attrs: { id: note, kind: 'footnote' } }] : [])] });
  const list = (count, f) => Array.from({ length: count }, (_, i) => f(i)), cell = (attrs, ...content) => ({ type: 'tableCell', attrs, content });
  const span = (rowspan, lines, attrs = {}) => cell({ rowspan, backgroundColor: '#ffe0b0', ...attrs }, ...list(lines, () => p()));
  const rows = (count, make, rowHeight = 22) => list(count, (r) => ({ type: 'tableRow', attrs: { rowHeight }, content: make(r) })), one = (note) => cell({}, p(note));
  const turned = () => cell({ textFlow: 'btLr' }, p()), tall = (height, ...cells) => rows(1, () => cells, height);
  const cases = {
    'two side by side, one of them turned, below a repeated header': [20, () => [...rows(1, () => [one(), one(), one()]), ...rows(60, (r) => [...(r ? [] : [span(60, 5), span(60, 1, { textFlow: 'btLr' })]), one()])], { repeatHeader: 1 }, 2],
    'over three pages in the last column, with more text than a page': [20, () => rows(95, (r) => [one(), ...(r ? [] : [span(95, 90)])])],
    'between other columns and rows, with footnotes': [40, () => rows(60, (r) => [one(r % 9 === 4 && `r${r}`), ...(r === 3 ? [span(56, 2, { colspan: 2, verticalAlign: 'middle' })] : r > 3 && r < 59 ? [] : [one(), one()]), one()], null)],
    'as long as a page only without the footnotes beside it': [46, () => rows(60, (r) => [one(r % 9 === 4 && `r${r}`), ...(r === 3 ? [span(50, 2, { colspan: 2 })] : r > 3 && r < 53 ? [] : [one(), one()]), one()], null)],
    'turned, with a single row on its first page': [51, () => rows(60, (r) => [...(r ? [] : [span(60, 1, { textFlow: 'btLr' })]), one()])],
    'cut in a row beside it': [20, () => [20, 40, 40].map((lines, r) => ({ type: 'tableRow', content: [...(r ? [] : [span(3, 70)]), cell({}, ...list(lines, () => p()))] }))],
    'a row set higher than a page': [20, () => tall(1500, span(1, 1), one()), {}, 2],
    'a row set higher than two pages, a footnote, turned text and text over the page end': [20, () => [...rows(9, () => [cell({ colspan: 2 }, p()), one()], null), ...tall(2300, span(1, 45), turned(), one('r1'))]],
    'a row set higher than two pages below a repeated header, over an empty rest': [20, () => [...rows(1, () => [one(), one()], null), ...tall(2300, turned(), span(1, 45))], { repeatHeader: 1 }],
    'a row set higher than a page beside a cell spanning it': [20, () => [...rows(1, () => [span(3, 60), one()], null), ...tall(1500, one()), ...rows(1, () => [one()], null)], {}, 2],
  };
  for (const [name, [lead, make, attrs = {}, count = 3]] of Object.entries(cases)) {
    n = 0;
    const content = [...list(lead, () => p()), { type: 'table', attrs, content: make() }, p()], notes = JSON.stringify(content).match(/"id":"r\d+"/g) ?? [];
    if (notes.length) content.push({ type: 'noteSection', content: notes.map((id) => ({ type: 'note', attrs: { id: id.slice(6, -1), kind: 'footnote' }, content: [{ type: 'text', text: 'Note' }] })) });
    await tab.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content });
    await settle(tab, true, 60_000, 1000);
    // Each word's page and its distance from the text's left edge.
    const read = (root, pageOf) => {
      const range = root.ownerDocument.createRange(), out = {}, base = root.getBoundingClientRect(), z = base.width / root.offsetWidth, pad = parseFloat(getComputedStyle(root).paddingLeft);
      for (let t, w = root.ownerDocument.createTreeWalker(root, 4); (t = w.nextNode());) {
        const word = !t.parentElement.closest('.ProseMirror-widget') && t.data.match(/k(\d+)k/);
        if (!word) continue;
        range.selectNodeContents(t);
        const r = range.getBoundingClientRect();
        (out[word[1]] ??= []).push([pageOf(t, (r.top - base.top) / z), Math.round((r.left - base.left) / z - pad)]);
      }
      return out;
    };
    const live = await tab.evaluate(`(${read})(document.querySelector('.tiptap-host .tiptap'), (t, y) => Math.floor(y / 1143) + 1)`);
    // How long the table is on paper, without what lies between its parts.
    const paper = await tab.evaluate(() => {
      const tall = (el) => el.getBoundingClientRect().height, bands = [...document.querySelectorAll('.paper .table-break-band')], root = document.querySelector('.tiptap-host .tiptap');
      return Math.round((tall(root.querySelector('table')) - bands.reduce((sum, b) => sum + tall(b), 0)) * root.offsetWidth / root.getBoundingClientRect().width);
    });
    const html = await vectorHtml(tab);
    const drawn = async (html, read) => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;left:0;top:0;width:643px;height:1123px;border:0';
      frame.srcdoc = html;
      await new Promise((done) => { frame.onload = done; document.body.append(frame); });
      const doc = frame.contentDocument, root = doc.querySelector('.tiptap'), feet = [...doc.querySelectorAll('.print-foot-breaks')];
      await doc.fonts.ready;
      const printed = read(root, (t) => 1 + feet.filter((f) => f.compareDocumentPosition(t) & 4).length);
      const parts = [...root.querySelectorAll('table')].map((t) => {
        const cells = [...t.querySelectorAll('td')], shaded = cells.filter((c) => c.style.backgroundColor);
        const lined = shaded.every((c) => ['Top', 'Right', 'Bottom', 'Left'].every((side) => parseFloat(frame.contentWindow.getComputedStyle(c)[`border${side}Width`]) > 0));
        return { height: t.offsetHeight, whole: cells.reduce((sum, c) => sum + c.colSpan * c.rowSpan, 0) === t.rows.length * t.querySelectorAll('col').length, spans: shaded.length, lined };
      });
      // How long each page is that a foot ends.
      const longest = Math.max(...feet.map((f, i) => f.getBoundingClientRect().bottom - (i ? feet[i - 1].getBoundingClientRect().bottom : root.getBoundingClientRect().top)));
      frame.remove();
      return { printed, parts, longest };
    };
    // As one expression: the app's own policy allows no eval in the page.
    const { printed, parts, longest } = await tab.evaluate(`(${drawn})(${JSON.stringify(html)}, ${read})`);
    const off = list(n, (i) => i + 1).filter((k) => !printed[k]?.some(([page, x]) => page === live[k][0][0] && Math.abs(x - live[k][0][1]) < 7));
    const spans = name.startsWith('two') ? 2 : 1, long = parts.reduce((sum, t) => sum + t.height, 0), fits = longest < 973 && (!name.startsWith('a row set') || Math.abs(long - paper) < 8), pages = Math.max(...Object.values(live).map(([[page]]) => page));
    check(parts.length > 1 && parts.every((t) => t.whole && t.spans === spans && t.lined) && parts.length === count && !off.length && pages === count && fits,
      `a cell spanning rows goes on over the pages of the vector PDF: ${name} (${JSON.stringify({ pages, parts, long, paper, longest, off: off.length, first: off.slice(0, 3).map((k) => [k, live[k], printed[k]]) })})`);
  }
}

// A frame out of the text line stands on the print page where the page shows it, measured
// from its anchor paragraph: in the line (a turned picture too), wrapped at either side, across, free, and a group's members.
export async function checkVectorFrames({ page: tab, check }) {
  await tab.evaluate(() => {
    const ed = document.querySelector('.tiptap').editor;
    const text = (s) => ({ type: 'text', text: s });
    const para = (frames, s) => ({ type: 'paragraph', content: [...frames, text(s)] });
    const long = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. '.repeat(12);
    const src = 'data:image/gif;base64,R0lGODlhAQABAIAAAP8A/wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';
    const pic = (attrs) => ({ type: 'image', attrs: { src, width: 90, height: 60, ...attrs } });
    const box = (attrs) => ({ type: 'textBox', attrs: { width: 90, height: 60, ...attrs }, content: [{ type: 'paragraph', content: [text('Box')] }] });
    ed.commands.setContent({ type: 'doc', content: [
      para([], long),
      { type: 'paragraph', attrs: { textAlign: 'center' }, content: [text('In '), box({}), text(' the '), box({ shapeKind: 'ellipse', fillColor: '#ddffdd', strokeColor: '#ddffdd' }), text(' line'), pic({ rotation: 60 })] },
      para([pic({ wrap: 'right', wrapFromPage: true, wrapOffsetY: 9 }), box({ wrap: 'left', wrapFromBody: true, wrapOffsetY: 9 })], `A ${long}`),
      para([box({ wrap: 'topBottom', wrapAlign: 'right', wrapOffsetY: 0.5 })], `B ${long}`),
      para([pic({ wrap: 'through', wrapFromPage: true, wrapOffset: 0.5, wrapOffsetY: 20 }), box({ wrap: 'through', wrapOffset: 3, wrapOffsetY: 1, rotation: 30 })], `C ${long}`),
      para([{ type: 'frameGroup', attrs: { wrap: 'right', width: 200, height: 80 }, content: [pic({ wrap: 'through', wrapOffset: 0, wrapOffsetY: 0 }), box({ wrap: 'through', wrapOffset: 2.9, wrapOffsetY: 0.5 })] }], `D ${long}`),
    ] });
  });
  await settle(tab, true);
  await tab.evaluate(() => {
    window.__places = (root, frames, zoom = 1) => [...root.querySelectorAll(frames)].map((f) => {
      const p = f.parentElement.closest('.tiptap > p'), r = f.getBoundingClientRect(), b = p.getBoundingClientRect();
      return [(r.left - b.left) / zoom, (r.top - b.top) / zoom, r.width / zoom, r.height / zoom].map(Math.round);
    });
    window.__printHtml = null; window.__edentextPrintSink = (h) => { window.__printHtml = h; };
  });
  await vectorHtml(tab);
  const got = await tab.evaluate(async () => {
    delete window.__edentextPrintSink;
    const paper = document.querySelector('.paper');
    const live = window.__places(document.querySelector('.tiptap-host .tiptap'), '.image-node:not(.frame-group) .image-rotor, .textbox-rotor', paper.getBoundingClientRect().width / paper.offsetWidth);
    const frame = document.createElement('iframe');
    // The page's width without its side margins, which the print page holds as padding.
    frame.style.cssText = `position:fixed; left:0; top:0; width:${paper.offsetWidth}px; height:1200px; border:0`;
    document.body.appendChild(frame);
    frame.contentDocument.open(); frame.contentDocument.write(window.__printHtml); frame.contentDocument.close();
    await frame.contentDocument.fonts.ready;
    await new Promise((r) => setTimeout(r, 300));
    const printed = window.__places(frame.contentDocument.querySelector('.tiptap'), '.print-frame > :is(img, [data-textbox])');
    // The engine cuts a box at the edge of the element holding it.
    const cut = [...frame.contentDocument.querySelectorAll('object.print-frame')].filter((o) => {
      const b = o.querySelector('[data-textbox]').getBoundingClientRect(), r = o.getBoundingClientRect();
      return b.left < r.left - 1 || b.top < r.top - 1 || b.right > r.right + 1 || b.bottom > r.bottom + 1;
    }).length;
    frame.remove();
    delete window.__places; window.__printHtml = null;
    return { live, printed, cut };
  });
  check(!got.cut && got.live.length === 10 && got.printed.length === 10 && got.live.every((f, i) => f.every((v, j) => Math.abs(v - got.printed[i][j]) <= 2)),
    `the vector PDF places each wrapped, free and grouped frame, box and turned picture in the line as the page does (${JSON.stringify(got)})`);
  await checkFrameLayers(tab, check);
}

// Rules and shading of the blocks beside a frame: over or under it as on the page, whichever
// way it wraps, and each empty paragraph as high, after a band and in columns too.
async function checkFrameLayers(tab, check) {
  await tab.evaluate(() => {
    const src = 'data:image/gif;base64,R0lGODlhAQABAIAAAP8A/wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';
    const pic = (attrs) => ({ type: 'image', attrs: { src, width: 90, height: 64, ...attrs } });
    const box = (attrs) => ({ type: 'textBox', attrs: { width: 90, height: 64, ...attrs }, content: [{ type: 'paragraph' }] });
    const block = (...frames) => [{ type: 'paragraph', content: [...frames, { type: 'text', text: 'Task' }] },
      ...Array.from({ length: 4 }, () => ({ type: 'paragraph', attrs: { borderBottom: '1pt solid #000000', borderJoin: false } }))];
    const members = [pic({ wrap: 'through', wrapOffset: 0, wrapOffsetY: 0 })];
    document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
      ...block(pic({ wrap: 'right' }), box({ wrap: 'left' })), ...block(box({ wrap: 'right', shapeKind: 'ellipse', fillColor: '#ddffdd', strokeColor: '#ddffdd' })),
      ...block(pic({ wrap: 'through', wrapOffset: 4, wrapOffsetY: 0 }), box({ wrap: 'through', inFront: true, wrapOffset: 9, wrapOffsetY: 0 })),
      ...block({ type: 'frameGroup', attrs: { wrap: 'right', width: 90, height: 64 }, content: members }), ...block(pic({ wrap: 'topBottom' })),
      { type: 'columns', attrs: { count: 2 }, content: [...block(pic({ wrap: 'right' })), ...block(box({ wrap: 'left' }))] }, { type: 'paragraph', content: [{ type: 'text', text: 'End' }] },
    ] });
  });
  await settle(tab, true);
  const html = await vectorHtml(tab);
  const got = await tab.evaluate(async (html) => {
    // Which of the rules crossing a frame it covers, and each paragraph's place, down to the columns, and height.
    const read = (root, frames, zoom = 1) => {
      const doc = root.ownerDocument, ps = [...root.querySelectorAll('p')].filter((p) => !p.closest('.textbox-node, .print-frame'));
      const covers = [...root.querySelectorAll(frames)].map((f) => {
        f.scrollIntoView({ block: 'center' });
        const r = f.getBoundingClientRect(), x = (r.left + r.right) / 2;
        return ps.map((p) => p.getBoundingClientRect()).filter((b) => b.left < x && b.right > x && b.bottom > r.top + 4 && b.bottom < r.bottom - 4)
          .map((b) => +f.contains(doc.elementFromPoint(x, b.bottom - 0.4 * zoom))).join('');
      });
      // Its boxes' heights: WebKit leaves a sliver of a block opening a column in the one before.
      const top = ps[0].getBoundingClientRect().top;
      return { covers, places: ps.map((p) => [p.matches('.columns-node *, .columns-node ~ *') ? 0 : p.getBoundingClientRect().top - top, [...p.getClientRects()].reduce((h, r) => h + r.height, 0)].map((v) => Math.round(v / zoom))) };
    };
    const paper = document.querySelector('.paper'), live = document.querySelector('.tiptap-host .tiptap');
    const page = read(live, '.image-node:not(.frame-members *), .textbox-node', paper.getBoundingClientRect().width / paper.offsetWidth);
    const frame = document.createElement('iframe');
    frame.style.cssText = `position:fixed; left:0; top:0; width:${paper.offsetWidth}px; height:1200px; border:0`;
    document.body.appendChild(frame);
    frame.contentDocument.open(); frame.contentDocument.write(html); frame.contentDocument.close();
    await frame.contentDocument.fonts.ready;
    await new Promise((r) => setTimeout(r, 300));
    const printed = read(frame.contentDocument.querySelector('.tiptap'), '.print-frame:not(.print-frame *)');
    frame.remove();
    return { page, printed };
  }, html);
  check(got.page.covers.join().includes('1') && got.page.covers.join().includes('0') && JSON.stringify(got.page.covers) === JSON.stringify(got.printed.covers),
    `the vector PDF draws each frame over or under the rules beside it as the page does (${JSON.stringify([got.page.covers, got.printed.covers])})`);
  const off = got.page.places.map((b, i) => [i, b, got.printed.places[i]]).filter(([, b, p]) => b.some((v, j) => !(Math.abs(v - p?.[j]) <= 3)));
  check(got.page.places.length === got.printed.places.length && !off.length, `and sets the empty paragraphs after a band as low and in columns as high as the page does (${JSON.stringify(off)})`);
}

// Text on both sides of a frame (wrapBothSides.ts): both sides hold words, none lies under the
// frame, typing round a gap lands where the caret is and is one undo step that gives the document
// back, and the vector PDF's print page sets the page's lines.
export async function checkTextBothSides({ page: tab, check, mod }) {
  const rest = () => settle(tab, true, 30_000, 500);
  const json = () => tab.evaluate(() => JSON.stringify(document.querySelector('.tiptap').editor.getJSON()));
  const fill = (docx) => tab.evaluate((docx) => {
    const paper = document.querySelector('.paper');
    paper.toggleAttribute('data-justify-shrink', docx);
    // The plain one in a font of its own, not the one the document before left as the default.
    const text = (s, fontSize = docx ? '10pt' : '12pt') => ({ type: 'text', text: s, marks: [{ type: 'textStyle', attrs: { fontSize, ...(docx ? {} : { fontFamily: 'Arial' }) } }] });
    const box = { type: 'textBox', attrs: { width: 160, height: 90, wrap: 'left', wrapSide: 'both', wrapOffset: 6, wrapOffsetY: 1, wrapDist: 0.3 }, content: [{ type: 'paragraph', content: [text('Box')] }] };
    const some = (n) => 'The words beside this frame go on at its far\u00a0side and never under it. '.repeat(n);
    document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: ['left', 'justify'].map((textAlign) => (
      { type: 'paragraph', attrs: { textAlign }, content: [box, text(some(1)), text('Larger words here ', '20pt'), text(some(docx ? 8 : 6))] })) });
    // Every word outside the frames, from its paragraph's corner in unscaled px, with the frames.
    window.__words = (root, frames, zoom) => [...root.querySelectorAll(':scope > p')].map((p) => {
      const o = p.getBoundingClientRect(), at = (r) => ({ l: (r.left - o.left) / zoom, r: (r.right - o.left) / zoom, t: (r.top - o.top) / zoom, b: (r.bottom - o.top) / zoom });
      const words = [], range = p.ownerDocument.createRange(), walk = p.ownerDocument.createTreeWalker(p, 4);
      let open = false; // a word going on in the next text node
      while (walk.nextNode()) {
        const n = walk.currentNode;
        if (n.parentElement.closest(frames)) continue;
        for (const m of n.data.matchAll(/[^\s]+/g)) { range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const b = at(range.getBoundingClientRect()), last = words.at(-1); if (open && !m.index) { last.w += m[0]; last.r = b.r; } else words.push({ ...b, w: m[0] }); }
        if (n.data) open = !/\s$/.test(n.data);
      }
      return { words, frame: at(p.querySelector(frames).getBoundingClientRect()), width: o.width / zoom };
    });
  }, docx);
  const lay = () => tab.evaluate(() => {
    const paper = document.querySelector('.paper');
    return window.__words(document.querySelector('.tiptap-host .tiptap'), '.textbox-node', paper.getBoundingClientRect().width / paper.offsetWidth);
  });
  // What is wrong with a layout: a side without words, a word on the frame or past the margin.
  const faults = (paras) => paras.flatMap(({ words, frame: f, width }, i) => {
    const beside = words.filter((w) => w.t < f.b - 5 && w.b > f.t + 5);
    return [...['l', 'r'].filter((s) => beside.filter((w) => (s === 'l' ? w.r <= f.l + 1 : w.l >= f.r - 1)).length < 4).map((s) => `${i}: side ${s} empty`),
      ...beside.filter((w) => w.l < f.r - 1 && w.r > f.l + 1).map((w) => `${i}: ${w.w} under the frame`),
      ...words.filter((w) => w.r > width + 1.5).map((w) => `${i}: ${w.w} past the margin`)];
  });
  // As a DOCX sets it (small text, lines that may shrink), then plain; both again after the
  // other one, which must not show in them.
  const seen = [];
  for (const docx of [true, false, true, false]) {
    await fill(docx);
    await rest();
    const start = await lay(), first = faults(start), twice = seen.length > 1;
    if (twice) {
      const was = seen[docx ? 0 : 1].flatMap((p) => p.words), apart = start.flatMap((p) => p.words).filter((w, i) => Math.abs(w.l - was[i].l) > 0.05 || Math.abs(w.t - was[i].t) > 0.05);
      check(!apart.length, `the document open before does not move the text beside a frame${docx ? ', in a DOCX' : ''} (${apart.length} words elsewhere)`);
      continue;
    }
    seen.push(start);
    check(start.length === 2 && !first.length, `text runs on both sides of a frame, none under it${docx ? ', in a DOCX' : ''} (${first.slice(0, 4).join(', ') || 'ok'})`);
  }

  const typed = [];
  for (const off of [-3, 0, 1]) {
    const before = await json();
    // The caret by the space a line's gap hangs on: in the word before, at its end, at the far side.
    const want = await tab.evaluate((off) => {
      const { state, view, commands } = document.querySelector('.tiptap').editor;
      const gap = [...document.querySelectorAll('.tiptap [data-wrap-gap]:not([data-wrap-end])')].find((e) => parseFloat(e.style.marginRight) > 100);
      if (!gap) return null;
      const at = view.posAtDOM(gap, 0) + off, end = state.doc.firstChild.content.size + 1;
      commands.setTextSelection(at);
      view.focus();
      return `${state.doc.textBetween(1, at)}xy z${state.doc.textBetween(at, end)}`;
    }, off);
    if (want === null) { typed.push(`${off}: no gap`); continue; }
    await tab.keyboard.type('xy z', { delay: 20 });
    await rest();
    const got = await tab.evaluate(() => { const { doc } = document.querySelector('.tiptap').editor.state; return doc.textBetween(1, doc.firstChild.content.size + 1); });
    const bad = faults(await lay());
    await tab.keyboard.press(`${mod}+z`);
    await rest();
    const back = await json() === before;
    if (got !== want || bad.length || !back) typed.push(`${off}: ${got === want ? '' : 'text elsewhere '}${bad.slice(0, 2).join()} ${back ? '' : 'undo differs'}`);
  }
  check(!typed.length, `typing before, at and after a gap keeps both sides and is one undo step (${typed.join(' | ') || 'ok'})`);

  // The words the print page sets more than 2px from the page's, and what is wrong with its lines.
  const printed = async () => {
    const page = await lay();
    await vectorHtml(tab);
    const got = await tab.evaluate(async () => {
      const paper = document.querySelector('.paper'), frame = document.createElement('iframe');
      frame.style.cssText = `position:fixed; left:0; top:0; width:${paper.offsetWidth}px; height:1200px; border:0`;
      document.body.appendChild(frame);
      frame.contentDocument.open(); frame.contentDocument.write(window.__printHtml); frame.contentDocument.close();
      await frame.contentDocument.fonts.ready;
      await new Promise((r) => setTimeout(r, 300));
      const got = window.__words(frame.contentDocument.querySelector('.tiptap'), '.print-frame', 1);
      frame.remove();
      window.__printHtml = null;
      return got;
    });
    const moved = page.flatMap(({ words }, i) => words.filter((w, j) => { const p = got[i]?.words[j]; return !p || p.w !== w.w || Math.abs(p.l - w.l) > 2 || Math.abs(p.t - w.t) > 2; }).map((w) => `${i}: ${w.w}`));
    return { page, got, moved, text: `${moved.length} words elsewhere${moved.length ? `, ${moved.slice(0, 4).join(', ')}` : ''}` };
  };
  const both = await printed(), wrong = faults(both.got);
  check(!both.moved.length && !wrong.length, `the vector PDF sets the lines beside such a frame as the page does (${both.text}; ${wrong.slice(0, 3).join(', ') || 'ok'})`);

  // Words too long for the left side: the text's last line begins past the frame.
  await tab.evaluate(() => {
    const box = { type: 'textBox', attrs: { width: 200, height: 90, wrap: 'left', wrapSide: 'both', wrapOffset: 3.2, wrapOffsetY: 1, wrapDist: 0.3 }, content: [{ type: 'paragraph' }] };
    const text = { type: 'text', text: `${'Incomprehensibilities misunderstanding '.repeat(4)}Incomprehensibilities`, marks: [{ type: 'textStyle', attrs: { fontFamily: 'Arial', fontSize: '12pt' } }] };
    document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'justify' }, content: [box, text] }] });
  });
  await rest();
  const past = await printed(), last = past.page[0].words.at(-1), hole = past.page[0].frame;
  check(last.l >= hole.r && last.t < hole.b && !past.moved.length, `the vector PDF keeps a last line that begins past the frame there (${Math.round(last.l)} beside ${Math.round(hole.r)}; ${past.text})`);
  await tab.evaluate(() => { delete window.__words; });
}

// The vector PDF's footnotes: each page the editor ends in the text, a list or a table ends in
// a foot with its own notes, numbered, none on another, and fits the sheet; the table's header row
// opens each part of it.
export async function checkVectorNotes({ page: tab, check }) {
  await tab.evaluate(() => {
    const text = (s) => ({ type: 'text', text: s }), long = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. '.repeat(5);
    const para = (i) => ({ type: 'paragraph', content: [text(long), ...(i % 4 === 3 ? [{ type: 'noteRef', attrs: { id: `v${i}`, kind: 'footnote' } }] : []), text(' end')] });
    const some = (from, to) => Array.from({ length: to - from }, (_, n) => para(from + n));
    const note = (i, s) => ({ type: 'note', attrs: { id: `v${i}`, kind: 'footnote' }, content: [text(s)] });
    document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
      ...some(0, 14), { type: 'bulletList', content: some(14, 28).map((p) => ({ type: 'listItem', content: [p] })) },
      { type: 'table', attrs: { repeatHeader: true }, content: some(28, 44).map((p) => ({ type: 'tableRow', content: [{ type: 'tableCell', content: [p] }] })) }, ...some(44, 48),
      { type: 'noteSection', content: Array.from({ length: 48 }, (_, i) => i).filter((i) => i % 4 === 3).flatMap((i) => [note(i, `Note ${i}`), note(i, 'more')]) },
    ] });
  });
  await settle(tab, true);
  const pages = await tab.evaluate(() => document.querySelectorAll('.page-sheet').length);
  const html = await vectorHtml(tab);
  const got = await tab.evaluate((html) => {
    const root = new DOMParser().parseFromString(html, 'text/html').querySelector('.tiptap');
    const feet = [...root.querySelectorAll('.print-foot')];
    return {
      feet: feet.length, heads: [...root.querySelectorAll('table')].every((t) => t.tHead?.rows.length === 1), flowing: root.querySelectorAll('.note-section .note').length,
      apart: new Set(feet.flatMap((f) => [...f.querySelectorAll('.note')].map((n) => `${n.id} ${n.style.top}`))).size,
      numbers: feet.flatMap((f) => [...f.querySelectorAll('.note-marker')].map((m) => m.textContent)).join(),
      strays: feet.flatMap((f, i) => [...f.querySelectorAll('.note')].filter((n) => {
        const ref = root.querySelector(`[data-note-ref="${n.dataset.noteId}"]`), after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        return !after(ref, f) || (i && !after(feet[i - 1], ref));
      })).length,
    };
  }, html);
  check(got.feet === pages && got.heads && !got.flowing && !got.strays && got.apart === 24 && got.numbers === '1,2,3,4,5,6,7,8,9,10,11,12',
    `the vector PDF sets each footnote, numbered, at the foot of its page (${JSON.stringify({ pages, ...got })})`);
  // The space below the text's last block gives way to the notes: as many lines as the page holds, that space over the rest.
  const fill = (lines, pt = 0) => tab.evaluate(([lines, pt]) => {
    const para = (attrs, ...more) => ({ type: 'paragraph', attrs: { spaceBefore: 0, spaceAfter: 0, ...attrs }, content: [{ type: 'text', text: 'Line' }, ...more] });
    document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
      para({ spaceBefore: pt }, { type: 'noteRef', attrs: { id: 'last', kind: 'footnote' } }), ...Array.from({ length: lines }, () => para({})), para({ spaceAfter: 40 }),
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'last', kind: 'footnote' }, content: [{ type: 'text', text: 'Note' }] }] },
    ] });
  }, [lines, pt]).then(() => settle(tab, true)).then(() => tab.evaluate(() => document.querySelectorAll('.page-sheet').length));
  let lines = 10, over = 90;
  while (over - lines > 1) { const mid = (lines + over) >> 1; if (await fill(mid) === 1) lines = mid; else over = mid; }
  // The space above the first line takes the rest, to a quarter of a point.
  let pt = 0, more = 20;
  while (more - pt > 0.25) { const mid = (pt + more) / 2; if (await fill(lines, mid) === 1) pt = mid; else more = mid; }
  const single = await fill(lines, pt), foot = await tab.evaluate((html) => {
    const root = new DOMParser().parseFromString(html, 'text/html').querySelector('.tiptap');
    return [root.querySelectorAll('.print-foot .note').length, root.querySelectorAll('.print-foot-breaks').length, root.querySelectorAll('.note-section .note').length, parseFloat(root.querySelector('.print-foot')?.style.height) < 200].join();
  }, await vectorHtml(tab));
  check(single === 1 && lines > 10 && lines < 89 && foot === '1,0,0,true', `a footnote stands at the foot of a page whose last space is all the room left (${lines} lines and ${pt} pt; notes in the foot, further pages, loose notes, foot within the page: ${foot})`);

  // Far down a long document the foot still has the whole note's room.
  await tab.evaluate(() => {
    const text = (s) => ({ type: 'text', text: s });
    document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
      ...Array.from({ length: 30 }, () => ({ type: 'paragraph', attrs: { breakBefore: 'page' }, content: [text('page')] })),
      { type: 'paragraph', content: [text('anchor'), { type: 'noteRef', attrs: { id: 'far', kind: 'footnote' } }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'far', kind: 'footnote' }, content: [text('Far note')] }] },
    ] });
  });
  await settle(tab, true);
  const tall = await tab.evaluate(() => { const n = document.querySelector('.tiptap .note'); return n.offsetHeight; });
  const far = await vectorHtml(tab), room = await tab.evaluate((html) => {
    const note = new DOMParser().parseFromString(html, 'text/html').querySelector('.print-foot .note');
    return note && parseFloat(note.parentElement.style.height) - parseFloat(note.style.top);
  }, far);
  check(tall > 0 && room >= tall - 1, `a footnote on page 30 has its full room in the vector PDF (${room} of ${tall} px)`);

  // Under hyphenation the print page breaks its lines as the page does, and no page is taller than its sheet.
  await tab.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('edentext-hyphenation', 'true');
    localStorage.setItem('edentext-doc-language', 'en');
    const text = (s) => ({ type: 'text', text: s });
    const long = 'Typographical considerations notwithstanding, internationalization responsibilities characteristically necessitate comprehensive documentation. ';
    localStorage.setItem('edentext-doc', JSON.stringify({ type: 'doc', content: [
      ...Array.from({ length: 40 }, (_, i) => ({ type: 'paragraph', attrs: { textAlign: i % 2 ? 'justify' : 'left' }, content: [
        text('Word '.repeat(i % 7) + Array.from({ length: 3 + (i % 3) }, (_, n) => `${i}.${n} ${long}`).join('')), ...(i % 3 ? [] : [{ type: 'noteRef', attrs: { id: `h${i}`, kind: 'footnote' } }])] })),
      { type: 'noteSection', content: Array.from({ length: 14 }, (_, i) => ({ type: 'note', attrs: { id: `h${i * 3}`, kind: 'footnote' }, content: [text(long.repeat(1 + (i % 3)))] })) },
    ] }));
  });
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab, true);
  const print = await vectorHtml(tab), fit = await tab.evaluate(async (html) => {
    const live = document.querySelector('.tiptap-host .tiptap'), width = live.querySelector('p').getBoundingClientRect().width;
    const frame = document.body.appendChild(document.createElement('iframe')), doc = frame.contentDocument;
    frame.style.width = '1200px';
    doc.open(); doc.write(html); doc.close();
    await doc.fonts.ready;
    const paper = doc.querySelector('.paper'), sheet = 29.7 / 2.54 * 96 - 4 / 2.54 * 96;
    // The print page is a fraction of a px wider than its text, whose own margin takes that back.
    const spare = parseFloat(frame.contentWindow.getComputedStyle(doc.querySelector('.tiptap > p')).getPropertyValue('--sec-inset-right')) || 0;
    paper.style.setProperty('width', `${width + spare}px`, 'important');
    // How many words a line's end parts.
    const parted = (root) => {
      const range = root.ownerDocument.createRange();
      let count = 0, last = null;
      for (const p of root.querySelectorAll(':scope > p')) for (const n of p.childNodes) for (let i = 0; n.nodeType === 3 && i < n.length; i++) {
        range.setStart(n, i); range.setEnd(n, i + 1);
        const r = [...range.getClientRects()].pop();
        if (!r) continue;
        if (last && r.top > last.top + 5 && /\w/.test(last.c) && /\w/.test(n.data[i])) count++;
        last = { top: r.top, c: n.data[i] };
      }
      return count;
    };
    // The first letters of each page after the first.
    const starts = (root, ends) => [...root.querySelectorAll(ends)].filter((e) => !e.closest('.note-section')).map((e) => {
      const range = root.ownerDocument.createRange();
      range.setStartAfter(e); range.setEndAfter(root.lastChild);
      return range.toString().slice(0, 150);
    });
    let from = paper.getBoundingClientRect().top;
    const tall = [...doc.querySelectorAll('.print-foot')].map((f) => { const { bottom } = f.getBoundingClientRect(), h = bottom - from; from = bottom; return Math.round(h - sheet); });
    const text = doc.querySelector('.tiptap'), printed = starts(text, '.print-foot-breaks');
    const out = {
      sheets: document.querySelectorAll('.page-sheet').length, tall, words: parted(live), printed: parted(text),
      moved: starts(live, '[data-page-break-spacer]').filter((s, i) => s !== printed[i]).length,
    };
    frame.remove();
    return out;
  }, print);
  check(fit.sheets > 3 && fit.tall.length === fit.sheets && Math.max(...fit.tall) <= 0 && !fit.moved && fit.words > 5 && Math.abs(fit.words - fit.printed) <= fit.sheets,
    `under hyphenation the vector PDF parts words and ends its pages as the page does, each fitting its sheet (${JSON.stringify(fit)})`);
  await tab.evaluate(() => localStorage.clear());
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
}

// Each page of the vector PDF ends where the editor's does, though the leading of its last line hangs
// past the text area: where the print page ends its pages itself, where the engine does, and where
// the next, tighter line would fit in that leading's place. Only Chromium prints to a file here;
// the others show that a page ended by the print page is no taller than its sheet.
export async function checkVectorFill({ page: tab, check }) {
  const zone = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Head' }] }] };
  const own = { header: zone, footer: null, headerFirst: null, footerFirst: null, differentFirstPage: true };
  let n = 0;
  const words = (count) => Array.from({ length: count }, () => `k${++n}k${'aeimlowt'.slice(0, (n * 7) % 9)}`).join(' ');
  const paras = (count, attrs, tight) => Array.from({ length: count }, (_, i) => ({ type: 'paragraph', attrs: tight?.(i) ? { ...attrs, lineHeight: 1 } : attrs, content: [{ type: 'text', text: words(20 + (i * 17) % 60) }] }));
  const chapter = (i) => [{ type: 'paragraph', attrs: { spaceBefore: 60 + i * 2.7, sectionBreak: true, breakBefore: 'page', lineHeight: 1.6 }, content: [{ type: 'text', text: words(3) }] }, ...paras(12, { lineHeight: 1.6 })];
  const asian = (count, marks) => paras(count, {}).map((p) => ({ ...p, content: [{ type: 'text', text: p.content[0].text.replace(/k (?=k)/g, 'k 永和九年 '), ...(marks && { marks }) }] }));
  const docs = {
    'chapters with a first page of their own, spaces overlapping': { 'edentext-spacing-model': 'max', 'edentext-hf-sections': Array(7).fill(own), body: [...paras(4, { lineHeight: 1.6 }), ...[0, 1, 2, 3, 4, 5, 6].flatMap(chapter)] },
    'chapters, spaces adding up': { 'edentext-hf-sections': Array(7).fill(own), body: [...paras(4, { lineHeight: 1.6 }), ...[0, 1, 2, 3, 4, 5, 6].flatMap(chapter)] },
    'one spacing throughout': { body: paras(70, { lineHeight: 1.9 }) },
    'pages ending in a formatted run or before a space below': { body: paras(80, { lineHeight: 2.5, spaceAfter: 9 }, (i) => i % 5 > 1).map((p, i) => (i % 3 ? { ...p, content: [{ ...p.content[0], marks: [{ type: 'italic' }] }] } : p)) },
    'wide and single lines mixed': { body: paras(90, { lineHeight: 2.5 }, (i) => i % 5 > 1) },
    'on a line grid': { 'edentext-line-grid': { on: true, pitchPt: 18 }, body: asian(60) },
    'every space at half its width': { 'edentext-balance-spaces': 'true', body: asian(60) },
    'in the East Asian font of its language': { 'edentext-doc-language': 'zh-CN', body: asian(60, [{ type: 'bold' }]) },
  };
  for (const [name, { body, ...store }] of Object.entries(docs)) {
    await tab.evaluate((store) => {
      localStorage.clear();
      for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }, { ...store, 'edentext-doc': { type: 'doc', content: body } });
    await tab.reload({ waitUntil: 'load' });
    await tab.waitForSelector('.tiptap');
    await settle(tab, true);
    // The first word of each page.
    const live = await tab.evaluate(() => {
      const range = document.createRange(), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
      const first = [];
      for (const p of document.querySelectorAll('.tiptap-host .tiptap > p')) for (let t, w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
        for (const m of t.data.matchAll(/k(\d+)k/g)) {
          range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
          const { top } = range.getBoundingClientRect();
          first[sheets.findIndex((s) => top < s.bottom)] ??= +m[1];
        }
      }
      return first;
    });
    const html = await vectorHtml(tab);
    const fit = await tab.evaluate(async (html) => {
      const frame = document.body.appendChild(document.createElement('iframe')), doc = frame.contentDocument;
      frame.style.width = '1200px';
      doc.open(); doc.write(html); doc.close();
      await doc.fonts.ready;
      const paper = doc.querySelector('.paper');
      // The print page is a fraction of a px wider than its text, whose own margin takes that back.
      const spare = parseFloat(frame.contentWindow.getComputedStyle(doc.querySelector('.tiptap > p')).getPropertyValue('--sec-inset-right')) || 0;
      paper.style.setProperty('width', `${document.querySelector('.tiptap-host .tiptap > p').getBoundingClientRect().width + spare}px`, 'important');
      const [, top, , bottom] = html.match(/@page [^{]*\{ margin: ([\d.]+)cm ([\d.]+)cm ([\d.]+)cm/).map(Number);
      const area = (29.7 - top - bottom) / 2.54 * 96, starts = [], out = [];
      let from = paper.getBoundingClientRect().top;
      for (const f of doc.querySelectorAll('.print-foot-breaks')) {
        const { bottom: end } = f.getBoundingClientRect(), next = f.nextElementSibling, margin = parseFloat(frame.contentWindow.getComputedStyle(next).marginTop);
        out.push(end - from - area);
        starts.push(+next.textContent.match(/k(\d+)k/)[1]);
        from = next.getBoundingClientRect().top - margin - (parseFloat(frame.contentWindow.getComputedStyle(next).top) || 0);
      }
      frame.remove();
      return { over: Math.round(Math.max(0, ...out)), starts };
    }, html);
    const other = fit.starts.filter((k) => !live.includes(k));
    check(live.length > 4 && !other.length && fit.over <= 0, `the print page ends its pages where the page does, each fitting its sheet: ${name} (${JSON.stringify({ live, other, over: fit.over })})`);
    if (tab.context().browser().browserType().name() !== 'chromium') continue;
    const sheet = await tab.context().browser().newPage({ locale: 'en-US', serviceWorkers: 'block' });
    await sheet.route('**/print-page', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await sheet.goto(new URL('/print-page', tab.url()).href, { waitUntil: 'load' });
    await sheet.evaluate(() => document.fonts.ready);
    const pdf = pdfPages(await sheet.pdf({ preferCSSPageSize: true })).map((p) => +(p.text.match(/k(\d+)k/)?.[1] ?? 0));
    await sheet.close();
    check(pdf.join() === live.join(), `the vector PDF's pages start with the page's: ${name} (${JSON.stringify({ live, pdf })})`);
  }
  await tab.evaluate(() => localStorage.clear());
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
}

// Every word stands on the page of the vector PDF it has in the editor, with rows that end several pages: at any
// line, below their repeated header, a forbidding one on a page of its own, and the notes at the foot of their page.
export async function checkVectorRows({ page: tab, check }) {
  let n = 0;
  const words = (count) => Array.from({ length: count }, () => `k${++n}k${'aeimlowt'.slice(0, (n * 7) % 9)}`).join(' ');
  const text = (count) => ({ type: 'text', text: words(count) });
  const para = (count, attrs = {}, note) => ({ type: 'paragraph', attrs, content: [text(count), ...(note ? [{ type: 'noteRef', attrs: { id: note, kind: 'footnote' } }, { type: 'text', text: ` ${words(3)}` }] : [])] });
  const row = (cells, attrs = {}, type = 'tableCell') => ({ type: 'tableRow', attrs, content: cells.map((c) => (c.content ? c : { type, content: c })) });
  const tall = (count, attrs) => Array.from({ length: count }, (_, i) => row([Array.from({ length: 3 + (i % 3) }, (_, j) => para(30 + ((i * 7 + j * 13) % 50), attrs)), Array.from({ length: 2 + (i % 4) }, (_, j) => para(20 + ((i * 11 + j * 17) % 60), attrs))]));
  const head = () => row([[para(3)], [para(3)]], {}, 'tableHeader');
  const line = (pt) => `${pt}pt solid #000000`;
  const listed = (count) => Array.from({ length: count }, (_, i) => row([[{ type: 'orderedList', content: Array.from({ length: 6 }, (_, j) => ({ type: 'listItem', content: [para(35, { textAlign: 'justify' }, j === 3 ? `r${i}` : null)] })) }], [para(60)]]));
  const spanning = () => Array.from({ length: 3 }, () => [row([{ type: 'tableCell', attrs: { rowspan: 2 }, content: [para(150)] }, [para(90), para(50)]]), row([[para(120)]])]).flat();
  const kept = { keepNext: true, keepLines: true }, paras = (count) => Array.from({ length: count }, (_, i) => para(30 + ((i * 17) % 60)));
  const dot = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const framed = (type, attrs, more = 0) => ({ type: 'paragraph', content: [{ type, attrs, ...(type === 'textBox' && { content: [para(20)] }) }, ...(more ? [text(more)] : [])] });
  const docs = {
    'a row taller than its columns': () => [para(30), { type: 'columns', attrs: { count: 2 }, content: [para(40), { type: 'table', content: [row([Array.from({ length: 24 }, () => para(25)), [para(10)]]), row([[para(9)], [para(9)]])] }, para(90)] }, para(40)],
    'none, frames longer than the page': () => [para(30), framed('textBox', { width: 400, height: 1400, wrap: 'topBottom' }), para(90), framed('image', { src: dot, width: 400, height: 1400 }), para(60), framed('image', { src: dot, width: 200, height: 1400, wrap: 'left' }, 90), ...paras(6)],
    'none, a frame going on to the next page with its paragraph': () => [...paras(9), framed('textBox', { width: 300, height: 600, wrap: 'left' }, 70), ...paras(12), framed('image', { src: dot, width: 300, height: 600, wrap: 'topBottom' }, 40), ...paras(4)],
    'none, kept with the next by a style': { 'edentext-styles': { paragraph: { Lead: { name: 'Lead', parent: 'Standard', next: 'Standard', builtin: false, para: { keepNext: true }, text: {} }, Whole: { name: 'Whole', parent: 'Standard', next: 'Standard', builtin: false, para: { keepLines: true }, text: {} } } },
      make: () => Array.from({ length: 30 }, (_, i) => [para(5 + (i % 4) * 14), para(4, { styleName: 'Lead' }), para(75, i % 2 ? { styleName: 'Whole' } : {})]).flat() },
    'at any line': () => [para(30), { type: 'table', content: tall(10) }],
    'with wide line spacing': () => [para(30), { type: 'table', content: tall(8, { lineHeight: 1.8 }) }],
    'below a repeated header, some forbidding it': () => [para(30), { type: 'table', attrs: { repeatHeader: true }, content: [head(), ...tall(8).map((r, i) => (i % 2 ? { ...r, attrs: { cantSplit: true } } : r))] }],
    'between lines of several widths, a table inside': () => [para(30), { type: 'table', attrs: { repeatHeader: true }, content: [head(), ...tall(9)].map((r, i) => ({ ...r, content: r.content.map((c, j) => ({ ...c,
      attrs: { borderTop: line(i % 3 === 1 ? 4.5 : 0.5), borderBottom: line(i % 3 ? 0.5 : 4.5), borderLeft: line(j ? 2.25 : 6), borderRight: line(j ? 6 : 2.25) },
      content: i % 4 === 2 && j ? [...c.content, { type: 'table', content: [row([[para(25)], [para(40)]])] }, para(3)] : c.content })) })) }],
    'beside a cell spanning rows': () => [para(30), { type: 'table', content: spanning() }],
    'with lists and footnotes': () => [para(30), { type: 'table', attrs: { repeatHeader: true }, content: [head(), ...listed(5)] },
      { type: 'noteSection', content: Array.from({ length: 5 }, (_, i) => ({ type: 'note', attrs: { id: `r${i}`, kind: 'footnote' }, content: [text(25)] })) }],
    'with a space below the table, over many pages of notes': () => [para(30), { type: 'table', attrs: { marginBottom: 1.5 }, content: Array.from({ length: 30 }, (_, i) => row([[para(90 + ((i * 11) % 50), {}, `r${i}`), para(60)], [para(50)]])) },
      { type: 'noteSection', content: Array.from({ length: 30 }, (_, i) => ({ type: 'note', attrs: { id: `r${i}`, kind: 'footnote' }, content: [text(9)] })) }],
    'none, on one page opening with a space above': { 'edentext-spacing-model': 'max', make: () => [{ type: 'heading', attrs: { level: 1 }, content: [text(3)] }, para(30)] },
    'none, lines kept together and with the next block': () => Array.from({ length: 9 }, () => [...Array.from({ length: 6 }, () => para(40)), para(3, kept), para(75, kept), para(4, kept),
      { type: 'bulletList', content: Array.from({ length: 4 }, () => ({ type: 'listItem', content: [para(32, kept)] })) }, para(6)]).flat(),
    'none, a table with a space above opening a page of footnotes': () => [...Array.from({ length: 24 }, (_, i) => [para(60 + ((i * 7) % 12) * 12, {}, `r${i}`), { type: 'table', attrs: { marginTop: 0.6, keepRows: true }, content: Array.from({ length: 4 }, () => row([[para(20)], [para(20)]])) }]).flat(),
      { type: 'noteSection', content: Array.from({ length: 24 }, (_, i) => ({ type: 'note', attrs: { id: `r${i}`, kind: 'footnote' }, content: [text(40)] })) }],
    'none, a section going on the page with side margins of its own': { 'edentext-hf-sections': [2, 0].map((more) => ({ header: null, footer: null, headerFirst: null, footerFirst: null, differentFirstPage: false, margins: { top: 2, bottom: 2, left: 2 + more, right: 2 + more } })),
      make: () => [...paras(5), para(60, { sectionBreak: true }), ...paras(20), para(60, { sectionBreak: true, breakBefore: 'page' }), ...paras(12)] },
    'none, a footer whose line keeps a gap to the text': { 'edentext-footer': { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src: dot, width: 900, height: 5, wrap: 'left', wrapDist: { top: 1.2, right: 0, bottom: 0, left: 0 } } }, { type: 'text', text: 'Foot' }] }] }, make: () => paras(40) },
    'none, side margins that are no whole px': { 'edentext-hf-sections': [{ left: 2.11, right: 1.97 }, { left: 0.54, right: 0.53 }].map((m) => ({ header: null, footer: null, headerFirst: null, footerFirst: null, differentFirstPage: false, margins: { top: 2, bottom: 2, ...m } })),
      make: () => [...paras(5), para(60, { sectionBreak: true, breakBefore: 'page' }), ...Array.from({ length: 14 }, (_, i) => para(900 + i * 37))] },
    'none, pictures alone in their lines': () => Array.from({ length: 130 }, (_, i) => [framed('image', { src: dot, width: 300, height: 30 + (i * 37) % 50 }), ...(i % 3 ? [] : [para(4)])]).flat().concat(para(9)),
    'none, pages ending between the pictures of a paragraph': () => [para(40), ...[0, 1].map((boxes) => ({ type: 'paragraph', content: Array.from({ length: 30 }, (_, i) => [{ type: 'image', attrs: { src: dot, width: 500, height: 130 + i } }, ...(boxes ? [text(3)] : [])]).flat() })), para(9)],
    'none, frames above nothing but a blank line': () => Array.from({ length: 150 }, (_, i) => [para(8 + (i * 13) % 50), framed('textBox', { width: 400, height: 60 + (i * 37) % 170, wrap: 'topBottom' })]).flat().concat(para(9)),
    'none, frames hanging below their list items': () => [{ type: 'orderedList', content: Array.from({ length: 40 }, (_, i) => ({ type: 'listItem', content: [framed('image', { src: dot, width: 300, height: 90 + (i * 37) % 200, wrap: 'topBottom' }, 6 + (i * 5) % 9)] })) }, para(9)],
    'none, indexes over one page and several': () => [para(9), ...Array.from({ length: 14 }, (_, k) => ({ type: 'tableOfContents', attrs: { title: 'Contents', breakBefore: 'page', entries: Array.from({ length: k ? 28 + k * 2 : 150 }, (_, i) => ({ text: words(2), level: 1 + (i % 3), page: i })) } })), para(9, { breakBefore: 'page' })],
    'none, a heading with a space above opening a page after a list': { 'edentext-spacing-model': 'max', make: () => Array.from({ length: 20 }, (_, i) => [{ type: 'heading', attrs: { level: 1, breakBefore: 'page', spaceBefore: 24 }, content: [text(3)] },
      ...Array.from({ length: 30 + i }, () => para(4)), { type: 'bulletList', content: [{ type: 'listItem', content: [para(4, { spaceAfter: 24 })] }] }]).flat() },
    'none, sections of other heights opening with a space above within a page': { 'edentext-spacing-model': 'max',
      'edentext-hf-sections': Array.from({ length: 30 }, (_, i) => ({ margins: { top: 2, bottom: 2 + (i % 2) * 0.1, left: 2, right: 2 } })), 'edentext-margins': { top: 2, bottom: 2, left: 2, right: 2 },
      make: () => Array.from({ length: 31 }, (_, i) => [para(6, { spaceBefore: 24, ...(i ? { sectionBreak: true } : {}) }), ...Array.from({ length: 6 + (i % 5) }, () => para(30)), para(4, { spaceAfter: 24 })]).flat() },
    'none, full pages of footnotes before a section of another width opening with a space above': { 'edentext-spacing-model': 'max',
      'edentext-hf-sections': Array.from({ length: 24 }, (_, i) => ({ orientation: i % 2 ? 'portrait' : 'landscape' })),
      make: () => [...Array.from({ length: 25 }, (_, i) => [para(4, { spaceBefore: 24, ...(i ? { sectionBreak: true, breakBefore: 'page' } : {}) }, `r${i}`), ...Array.from({ length: (i % 2 ? 22 : 39) + (i >> 1) }, () => para(4)), para(4, { spaceAfter: (i % 3) * 12 })]).flat(),
        { type: 'noteSection', content: Array.from({ length: 25 }, (_, i) => ({ type: 'note', attrs: { id: `r${i}`, kind: 'footnote' }, content: [text(4)] })) }] },
    'none, repeated text beside a hidden deletion': { 'edentext-markup-mode': 'none', make: () => [...Array.from({ length: 40 }, (_, i) => {
      const [first, ...rest] = para(20 + (i * 5) % 9, {}, `r${i}`).content, gone = { type: 'text', text: 'gone away ', marks: [{ type: 'deletion', attrs: { id: `d${i}`, author: 'A', date: '2026-01-01T00:00:00Z' } }] };
      return { type: 'paragraph', content: [gone, ...rest, { type: 'text', text: first.text.replaceAll(' ', ' la la la la la la la la la la la la la la la la ') }] };
    }), { type: 'noteSection', content: Array.from({ length: 40 }, (_, i) => ({ type: 'note', attrs: { id: `r${i}`, kind: 'footnote' }, content: [text(9)] })) }] },
  };
  for (const [name, entry] of Object.entries(docs)) {
    n = 0;
    const { make, ...store } = typeof entry === 'function' ? { make: entry } : entry;
    await tab.evaluate((store) => {
      localStorage.clear();
      for (const [k, v] of Object.entries(store)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }, { ...store, 'edentext-doc': { type: 'doc', content: make() } });
    await tab.reload({ waitUntil: 'load' });
    await tab.waitForSelector('.tiptap');
    await settle(tab, true);
    const live = await tab.evaluate(() => {
      const range = document.createRange(), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect()), page = {}, root = document.querySelector('.tiptap-host .tiptap');
      for (let t, w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
        if (!t.parentElement.closest('.ProseMirror-widget')) for (const m of t.data.matchAll(/k(\d+)k/g)) {
          range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
          const { bottom } = range.getBoundingClientRect();
          page[m[1]] = 1 + sheets.findIndex((s) => bottom < s.bottom);
        }
      }
      const rows = [...new Set([...root.querySelectorAll(':is(td, th) [data-page-break-spacer]')].map((s) => [...s.closest('tr').querySelectorAll('p')].find((p) => !p.closest('.ProseMirror-widget')).textContent.match(/k\d+k/)[0]))];
      return { page, rows, pages: sheets.length };
    });
    const html = await vectorHtml(tab), printed = await tab.evaluate((html) => {
      const root = new DOMParser().parseFromString(html, 'text/html').querySelector('.tiptap');
      return { parts: [...root.querySelectorAll('tr.print-parts')].map((r) => r.textContent.match(/k\d+k/)?.[0]), feet: [...root.querySelectorAll('.print-foot')].filter((f) => f.querySelector('.note')).length, list: Math.max(0, ...[...root.querySelectorAll('ol')].map((l) => l.start)) };
    }, html);
    const whole = live.rows.filter((r) => !printed.parts.includes(r)), noted = name.includes('lists and footnotes');
    check(!name.startsWith('none') === (live.rows.length > 0) && !whole.length && (!noted || (printed.feet === 5 && printed.list > 1)), `the print page parts the rows the page parts: ${name} (${JSON.stringify({ rows: live.rows, whole, ...printed })})`);
    if (tab.context().browser().browserType().name() !== 'chromium') continue;
    const sheet = await tab.context().browser().newPage({ locale: 'en-US', serviceWorkers: 'block' });
    await sheet.route('**/print-page', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await sheet.goto(new URL('/print-page', tab.url()).href, { waitUntil: 'load' });
    await sheet.evaluate(() => document.fonts.ready);
    const pdf = pdfPages(await sheet.pdf({ preferCSSPageSize: true })), at = {};
    await sheet.close();
    pdf.forEach((p, i) => { for (const m of p.text.matchAll(/k(\d+)k/g)) (at[m[1]] ??= []).push(i + 1); });
    const off = Array.from({ length: n }, (_, i) => i + 1).filter((k) => !at[k]?.includes(live.page[k]));
    check(pdf.length === live.pages && !off.length, `the vector PDF ends its pages where the page does, rows parted: ${name} (${JSON.stringify({ live: live.pages, pdf: pdf.length, off: off.length, first: off.slice(0, 3).map((k) => [k, live.page[k], at[k]]) })})`);
  }
  await tab.evaluate(() => localStorage.clear());
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
}

// The print page's pictures back in the rules that draw them, and the one a page rule draws.
const withArt = (html) => {
  const art = new Map([...html.matchAll(/(--page-art-\d+): (url\("[^"]*"\));/g)].map((m) => [m[1], m[2]]));
  return html.replace(/content: var\((--page-art-\d+)\)/g, (all, name) => (art.has(name) ? `content: ${art.get(name)}` : all));
};
const pageArt = (html, rule) => decodeURIComponent(html.match(new RegExp(`${rule} \\{ margin: [^;]*;\\s+@top-left-corner \\{ content: url\\("data:image/svg\\+xml,([^"]*)"`))?.[1] ?? '');

// The vector PDF's page borders: one picture per kind of page, which must show the ring the
// page draws there. Page by page: a first page, another, and three sections of a page each,
// the second of them a left page of mirrored margins. The watermark is on all.
// Its line numbers stand beside the lines the page numbers.
export async function checkVectorDecor({ page: tab, check }) {
  await tab.evaluate(() => {
    const zone = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Head' }] }] };
    const edge = (pages) => ({ color: '#ff0000', widthPt: 1.5, paddingCm: 0.85, from: 'page', pages });
    const para = (text, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
    const open = { sectionBreak: true, breakBefore: 'page' };
    const store = {
      'edentext-doc': { type: 'doc', content: [para('Lorem ipsum dolor sit amet, consetetur. '.repeat(12)), { type: 'bulletList', content: [{ type: 'listItem', content: [para('A1 '.repeat(90))] }] }, para('A2', { breakBefore: 'page' }), para('B', open), para('C', open), para('D', open)] },
      'edentext-line-numbering': { on: true, interval: 2, distanceCm: 0.7, restart: 'page', countEmpty: true },
      'edentext-page-margins': { top: 2, bottom: 2, left: 3, right: 1.5, mirrored: true },
      'edentext-page-decor': { background: null, border: edge('first'), watermark: { text: 'Draft', font: 'Liberation Sans', color: '#c0c0c0', angle: 45, transparency: 50 }, picture: null },
      'edentext-hf-sections': [{ header: zone, distances: { header: 0.5, footer: 1.25 }, border: { color: '#0000ff', widthPt: 6, paddingCm: 0.1, line: 'double' } }, { border: { color: '#0000ff', widthPt: 6, paddingCm: 0.1 } }, { border: edge('rest') }],
    };
    localStorage.clear();
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, JSON.stringify(v));
  });
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab, true);
  const live = await tab.evaluate(() => {
    const paper = document.querySelector('.paper'), k = paper.getBoundingClientRect().width / paper.offsetWidth;
    const rings = [...document.querySelectorAll('.page-border')].map((b) => b.getBoundingClientRect());
    return [...document.querySelectorAll('.page-sheet')].map((s) => {
      const p = s.getBoundingClientRect(), b = rings.find((r) => r.top >= p.top && r.bottom <= p.bottom);
      return b ? [b.left - p.left, b.top - p.top, b.width, b.height].map((v) => Math.round(v / k)) : null;
    });
  });
  const html = withArt(await vectorHtml(tab));
  const marks = [];
  const printed = ['@page :first', '@page :left', '@page section1', '@page section2:left', '@page section3'].map((rule) => {
    const svg = pageArt(html, rule);
    const m = svg.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" stroke-width="([\d.]+)"/)?.slice(1).map(Number);
    marks.push(svg.includes('>Draft</text>'));
    return m ? [m[0] - m[4] / 2, m[1] - m[4] / 2, m[2] + m[4], m[3] + m[4]].map(Math.round) : null;
  });
  const far = Math.round(pageArt(html, '@page section1').match(/(?:inset|top): ([\d.]+)px/)?.[1]);
  check(far === 19, `the vector PDF has a plain header at its own distance from the edge (${far} px)`);
  check(marks.every(Boolean), `the vector PDF draws the watermark on every page (${marks})`);
  check(live.length === 5 && live.map((b) => (b ? 1 : 0)).join('') === '10110' && live.every((b, i) => (b ?? [0]).every((v, j) => Math.abs(v - (printed[i] ?? [0])[j]) <= 1) && !b === !printed[i]),
    `the vector PDF draws each page's border where the page does (${JSON.stringify({ live, printed })})`);
  const numbers = await tab.evaluate(async (html) => {
    const read = (root, zoom) => {
      const blocks = [...root.querySelectorAll('.tiptap > p, .tiptap li > p')].map((b) => b.getBoundingClientRect());
      return [...root.querySelectorAll('.line-number, .print-line-number > span')].map((n) => {
        const r = n.getBoundingClientRect(), y = (r.top + r.bottom) / 2, i = blocks.findIndex((b) => y > b.top && y < b.bottom);
        return [n.textContent, i, Math.round((r.right - blocks[i]?.left) / zoom), Math.round((y - blocks[i]?.top) / zoom)];
      });
    };
    const paper = document.querySelector('.paper'), frame = document.createElement('iframe');
    frame.style.cssText = `position:fixed; left:0; top:0; width:800px; height:1200px; border:0`;
    document.body.appendChild(frame);
    frame.contentDocument.open(); frame.contentDocument.write(html); frame.contentDocument.close();
    // As wide as makes the text's lines the page's; the sheet's padding is what both sides keep of the margins.
    const pad = getComputedStyle(frame.contentDocument.querySelector('.paper'));
    frame.style.width = `${paper.querySelector('.tiptap-host .tiptap > p').offsetWidth + parseFloat(pad.paddingLeft) + parseFloat(pad.paddingRight)}px`;
    await frame.contentDocument.fonts.ready;
    await new Promise((ok) => setTimeout(ok, 300));
    const printed = read(frame.contentDocument, 1);
    frame.remove();
    return { live: read(paper, paper.getBoundingClientRect().width / paper.offsetWidth), printed };
  }, html);
  check(numbers.live.length >= 4 && numbers.live.length === numbers.printed.length
    && numbers.live.every((n, i) => n.every((v, j) => (j < 2 ? v === numbers.printed[i][j] : Math.abs(v - numbers.printed[i][j]) <= 2))),
  `the vector PDF numbers the lines the page numbers (${JSON.stringify(numbers)})`);

  // Every column has its numbers at its own left, in the gap before a further one.
  await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
    { type: 'columns', attrs: { count: 2, gapCm: 1 }, content: Array.from({ length: 6 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'Lorem ipsum dolor sit amet. '.repeat(6) }] })) },
    { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
  ] }));
  await settle(tab, true);
  const columns = await tab.evaluate(() => {
    const section = document.querySelector('.tiptap .columns-node').getBoundingClientRect(), k = section.width / document.querySelector('.tiptap .columns-node').offsetWidth;
    const second = (section.width + 37.8 * k) / 2;
    return [...document.querySelectorAll('.line-number')].map((n) => { const r = n.getBoundingClientRect(), x = section.left + second; return r.right <= section.left ? 0 : r.right <= x && r.left >= x - 37.8 * k ? 1 : -1; });
  });
  const inPrint = [...(await vectorHtml(tab)).matchAll(/class="print-line-number"/g)].length;
  check(columns.join('').match(/^0+1+$/) && inPrint === columns.length, `each column's line numbers stand at its own left (${columns}; ${inPrint} in the vector PDF)`);

  // A section begun mid-page has its header from the next page on.
  await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: Array.from({ length: 30 }, (_, i) => (
    { type: 'paragraph', attrs: { sectionBreak: i === 3 }, content: [{ type: 'text', text: 'Lorem ipsum dolor sit amet. '.repeat(12) }] })) }));
  await settle(tab, true);
  const zone = await tab.evaluate((html) => {
    const root = new DOMParser().parseFromString(html, 'text/html').querySelector('.tiptap'), own = root.querySelector('[data-print-page]');
    return { own: own?.dataset.printPage, after: own?.previousElementSibling?.className, at: [...root.children].indexOf(own) };
  }, await vectorHtml(tab));
  check(zone.own === 'section1' && zone.after === 'print-foot print-foot-breaks' && zone.at > 4, `a section begun mid-page has its own zones from the next page in the vector PDF (${JSON.stringify(zone)})`);
}

// The vector PDF's headers and footers of more than one plain line are drawn as on the page, a
// page number apart as a margin box; tabs in the text, a cell and a text box stand at their stops.
// The fonts arrive after the first layout; Linux's stand-in for them has other widths.
export async function checkVectorZones({ page: tab, check }) {
  await tab.evaluate(() => {
    const text = (s, ...marks) => ({ type: 'text', text: s, marks: marks.map((type) => ({ type })) }), number = { type: 'pageNumber' };
    const para = (attrs, ...content) => ({ type: 'paragraph', attrs, content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
    const cell = (s) => ({ type: 'tableCell', content: [para({ tabStops: '2l;6r.' }, s)] });
    const table = (...cells) => ({ type: 'table', content: [{ type: 'tableRow', content: cells.map(cell) }] });
    const store = {
      'edentext-doc': { type: 'doc', content: [para({ tabStops: '3c;8r;11d;14l' }, 'Aa\tCentre\tRight\t12,5\tLeft'), para({ tabStops: '16r.' }, 'Chapter\t12'), table('c1\tc2\tc3', 'd1\td2\td3'),
        para({}, { type: 'textBox', attrs: { width: 300 }, content: [para({ tabStops: '2l;5r' }, 'e1\te2\te3')] })] },
      'edentext-header': { type: 'doc', content: [para({}, 'One'), para({ textAlign: 'center' }, text('Two', 'bold')), para({ textAlign: 'right' }, 'Three'),
        { type: 'orderedList', content: [{ type: 'listItem', content: [para({}, 'Four')] }] }, table('Five', 'Six')] },
      'edentext-footer': { type: 'doc', content: [para({ tabStops: '8c;16r' }, 'Left\tMid\tPage ', number, ' of ', { type: 'pageCount' }), para({}, 'Last')] },
      'edentext-page-decor': { background: '#fff0c0', border: null, watermark: null, picture: null },
    };
    localStorage.clear();
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, JSON.stringify(v));
  });
  const fonts = /\.(ttf|woff2)$/, late = async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); };
  await tab.route(fonts, late);
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab, true);
  await tab.unroute(fonts, late);
  const html = await vectorHtml(tab);
  const got = await tab.evaluate(async (html) => {
    const words = (root, from, zoom) => {
      const out = {}, walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const n = walk.currentNode, view = n.ownerDocument.defaultView;
        if (view.getComputedStyle(n.parentElement).visibility === 'hidden' || n.parentElement.closest('.hf-measure')) continue;
        for (const m of n.data.matchAll(/[A-Za-z\d,]+/g)) {
          const r = n.ownerDocument.createRange();
          r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
          const b = r.getClientRects()[0];
          if (b) out[m[0]] ??= [(b.left - from.left) / zoom, (b.top - from.top) / zoom].map(Math.round);
        }
      }
      return out;
    };
    const paper = document.querySelector('.paper'), zoom = paper.getBoundingClientRect().width / paper.offsetWidth;
    const sheet = document.querySelector('.page-sheet').getBoundingClientRect(), textLeft = paper.querySelector('.tiptap-host .tiptap > p').getBoundingClientRect();
    const svg = [...html.matchAll(/--page-art-\d+: url\("data:image\/svg\+xml,([^"]*)"/g)].map((m) => decodeURIComponent(m[1])).find((a) => a.includes('<foreignObject')) ?? '';
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed; left:0; top:0; border:0; height:1200px';
    // With a text box the print page holds its side margins as padding.
    frame.style.width = `${paper.offsetWidth}px`;
    document.body.appendChild(frame);
    const show = async (s) => {
      frame.contentDocument.open(); frame.contentDocument.write(s); frame.contentDocument.close();
      await frame.contentDocument.fonts.ready;
      await new Promise((ok) => setTimeout(ok, 300));
      return frame.contentDocument;
    };
    let doc = await show(html);
    const body = words(doc.querySelector('.tiptap'), doc.querySelector('.tiptap > p').getBoundingClientRect(), 1);
    doc = await show('<!doctype html><body style="margin:0"></body>');
    doc.body.append(doc.importNode(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement, true));
    await new Promise((ok) => setTimeout(ok, 300));
    const zones = words(doc.body, { left: 0, top: 0 }, 1);
    frame.remove();
    return {
      body, zones, fill: /<rect width="100%" height="100%" fill="#fff0c0"/.test(svg),
      liveBody: words(paper.querySelector('.tiptap-host .tiptap'), textLeft, zoom), liveZones: words(paper.querySelector('.hf-layer'), sheet, zoom),
      field: html.match(/@bottom-left \{ content: ([^;]*); [^}]*text-align: (\w+)/)?.slice(1).join(' ').replace(/\s+/g, ' '),
    };
  }, html);
  const off = (live, printed, names, down) => names.filter((w) => !live[w] || !printed[w] || Math.abs(live[w][0] - printed[w][0]) > 2 || (down && Math.abs(live[w][1] - printed[w][1]) > 2)).map((w) => `${w} ${live[w]} / ${printed[w]}`);
  const zones = off(got.liveZones, got.zones, ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Left', 'Mid', 'Last'], true);
  check(!zones.length && !!got.zones['1'] && !got.zones.Page, `the vector PDF draws each header and footer paragraph where the page has it (${zones.join('; ')})`);
  check(got.field === '"Page " counter(page) " of " counter(pages) right', `a page number after a right tab is a margin box ending at its stop (${got.field})`);
  check(got.fill, "the vector PDF has the page's background colour");
  const body = off(got.liveBody, got.body, ['Centre', 'Right', '12,5', 'Left', '12', 'c2', 'c3', 'd2', 'd3', 'e2', 'e3'], true);
  const inCell = got.liveBody.d2?.[0] - got.liveBody.d1?.[0];
  check(!body.length && Math.abs(inCell - 75.6) <= 2, `tabs stand at their own stops in the vector PDF, a second column's from its own edge (${inCell}; ${body.join('; ')})`);
}

// The vector PDF counts and heads each page as the editor does: a roman page first, then,
// a blank page before it, a section restarting at 1 whose first page has zones of its own,
// then one counting in letters. A header has more fields than the engine has margin boxes
// on its side of the sheet, one of them the page's chapter.
export async function checkVectorNumbers({ page: tab, check }) {
  await tab.evaluate(() => {
    const zone = (...content) => ({ type: 'doc', content: [{ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) }] });
    const number = { type: 'pageNumber' }, text = (n) => Array.from({ length: n }, () => ({ type: 'paragraph', content: [{ type: 'text', text: 'Lorem ipsum dolor sit amet. '.repeat(24) }] }));
    const open = (s) => ({ type: 'heading', attrs: { level: 1, sectionBreak: true, breakBefore: 'page' }, content: [{ type: 'text', text: s }, number] });
    const many = zone('Running', ...Array.from({ length: 9 }, () => ['\t', number]).flat(), '\t', { type: 'pageCount' }, '\t', { type: 'chapterField' });
    const store = {
      'edentext-doc': { type: 'doc', content: [...text(3), open('Two '), ...text(20), open('Three ')] },
      'edentext-page-numbering': { format: 'i', start: 1 },
      'edentext-footer': zone('Foot ', number),
      'edentext-hf-sections': [
        { header: many, footer: zone('Foot ', number), headerFirst: zone('Opening'), footerFirst: zone('Foot ', number), differentFirstPage: true, pageNumberStart: 1, pageNumberFormat: '1' },
        { header: zone('Last'), footer: zone('Foot ', number), pageNumberStart: 3, pageNumberFormat: 'A' }],
    };
    localStorage.clear();
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, JSON.stringify(v));
  });
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab, true);
  const live = await tab.evaluate(() => ({
    sheets: document.querySelectorAll('.page-sheet').length, blank: [...document.querySelectorAll('.page-sheet')].findIndex((s) => s.classList.contains('blank')) + 1,
    shown: [...document.querySelectorAll('.hf-layer .hf-footer [data-page-field]')].map((f) => f.textContent),
    chapters: [...document.querySelectorAll('.page-sheet')].map((_, i) => [...document.querySelectorAll('.hf-layer .hf-header [data-page-field="chapter"]')].map((f) => [f.textContent, f.getBoundingClientRect().top]).find(([, y]) => y > _.getBoundingClientRect().top && y < _.getBoundingClientRect().bottom)?.[0] ?? null),
    fields: [...document.querySelectorAll('.tiptap-host .tiptap [data-page-field]')].map((f) => f.textContent),
  }));
  const html = withArt(await vectorHtml(tab));
  const labels = html.match(/@counter-style edentext-sheets \{ system: fixed 1; symbols: ([^;]*);/)?.[1].replaceAll('"', '').split(' ') ?? [];
  const printed = await tab.evaluate((html) => {
    const root = new DOMParser().parseFromString(html, 'text/html').querySelector('.tiptap');
    return { names: [...root.children].map((e) => e.dataset.printPage ?? '').filter((n, i, all) => n !== all[i - 1]), fields: [...root.querySelectorAll('[data-page-field]')].map((f) => f.textContent) };
  }, html);
  check(live.blank === 2 && labels.length === live.sheets && labels.filter((_, i) => i + 1 !== live.blank).join() === live.shown.join() && /^i,1,2,(\d,)+C$/.test(live.shown.join()) && /content: "Foot " counter\(page, |content: counter\(page, /.test(html),
    `the vector PDF numbers its pages as the editor does (${JSON.stringify({ live, labels })})`);
  check(printed.fields.join() === live.fields.join() && live.fields.join() === '1,C', `a page number in the text prints as shown (${printed.fields})`);
  const rule = html.match(/@page section1 \{[^@]*(?:@[\w-]+ \{[^}]*\}\s*)+/)?.[0] ?? '', runs = [...rule.matchAll(/@[\w-]+ \{ content: ([^;]*);/g)].map((m) => m[1]);
  const names = html.match(/@counter-style chapter-1-header-0 \{ system: fixed 1; symbols: ([^;]*);/)?.[1].slice(1, -1).split('" "') ?? [];
  // Nine in the header, the tenth is the footer's.
  check(runs.filter((c) => c === 'counter(page, edentext-sheets)').length === 10 && runs.some((c) => c === 'counter(page, chapter-1-header-0)') && pageArt(html, '@page section1').includes(`>${live.sheets}<`),
    `a header prints every one of its fields (${runs.filter((c) => !c.startsWith('url')).join('; ')})`);
  check(live.chapters.some((c) => c) && live.chapters.every((c, i) => c === null || c === names[i]), `a chapter field prints each page's chapter (${JSON.stringify({ live: live.chapters, names })})`);
  const heads = printed.names.map((n) => ['Opening', 'Running', 'Last'].find((t) => pageArt(html, `@page ${n}`).includes(t)) ?? '');
  check(printed.names.join() === ',blank1,section1first,section1,section2' && heads.join() === ',,Opening,Running,Last', `a later section's first page has its own header, a blank page none (${JSON.stringify({ names: printed.names, heads })})`);
}

// RTF carries each formula's picture for a reader without RTF math (`\mmathPict`): the
// browser's own typesetting, drawn off screen at the formula's size.
export async function checkRtfFormulaPicture({ page: tab, check }) {
  await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Picture ' }, { type: 'formula', attrs: { latex: '\\frac{a+b}{\\sqrt{c}}' } }] }] }));
  await settle(tab, true);
  // A download, not the save picker a headless browser cannot answer.
  await tab.evaluate(() => { window.showSaveFilePicker = undefined; });
  await tab.click('.ribbon-tab-file');
  await tab.click('[data-cmd="export"]');
  await tab.click('dialog[open] [data-format="rtf"]');
  await tab.fill('dialog[open] .name-input', 'Formula');
  const [file] = await Promise.all([tab.waitForEvent('download', { timeout: 30_000 }), tab.click('dialog[open] [data-export]')]);
  const rtf = (await readFile(await file.path())).toString('latin1');
  const m = /\{\\mmathPict\{\\pict\\pngblip\\picw(\d+)\\pich(\d+)\\picwgoal(\d+)\\pichgoal(\d+)\s+([0-9a-f\s]+)\}\}/.exec(rtf);
  const got = m ? await tab.evaluate(async (hex) => {
    const bytes = new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
    const img = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    let ink = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128 && px[i] < 100) ink++;
    return { w: img.width, h: img.height, ink };
  }, m[5].replace(/\s/g, '')) : null;
  // A fraction over a root at 12pt: taller than a line, its ink a real share of the picture.
  const goal = m ? { w: +m[3] / 15, h: +m[4] / 15 } : null;
  check(!!got && got.ink > got.w * got.h * 0.03 && goal.h > 24 && goal.h < 80 && goal.w > 20 && goal.w < 120,
    `the RTF carries a formula's picture for a reader without math (${JSON.stringify({ got, goal })})`);
}

// What is wider than the page would lose its end and shrink the print of every page: stored
// table widths, a picture over the sheet's edge beside sections of other margins.
export async function checkVectorWidth({ page: tab, check }) {
  await tab.evaluate(() => {
    const text = (t, marks) => ({ type: 'text', text: t, marks });
    const para = (content, attrs = {}) => ({ type: 'paragraph', attrs, content });
    const cell = (t) => ({ type: 'tableCell', attrs: { colwidth: [900] }, content: [para([text(t)])] });
    const src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="700" height="200"><rect width="700" height="200" fill="red"/></svg>')}`;
    const picture = { type: 'image', attrs: { src, width: 700, height: 200, wrap: 'through', wrapOffset: 4, wrapOffsetY: 0 } };
    const box = { type: 'textBox', attrs: { width: 200 }, content: [para([text('Inner')])] };
    const store = {
      'edentext-doc': { type: 'doc', content: [para([picture, text('Lead')]), para([box]), { type: 'table', content: [{ type: 'tableRow', content: ['one', 'two', 'last'].map(cell) }] },
        para([text('gone', [{ type: 'deletion', attrs: { id: 1, author: 'A', date: '' } }])]), para([text('Next')], { sectionBreak: true, breakBefore: 'page' })] },
      'edentext-hf-sections': [{ margins: { top: 2, bottom: 2, left: 4, right: 4 } }],
    };
    localStorage.clear();
    for (const [k, v] of Object.entries(store)) localStorage.setItem(k, JSON.stringify(v));
  });
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab, true);
  const html = await vectorHtml(tab);
  const got = await tab.evaluate(async (html) => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    frame.style.cssText = 'position:fixed;left:0;top:0;border:0;width:794px;height:900px';
    const doc = frame.contentDocument;
    doc.open(); doc.write(html); doc.close();
    await doc.fonts.ready;
    const edge = (q) => { const e = doc.querySelector(q); return e && Math.round(e.getBoundingClientRect().right); };
    const gone = doc.querySelector('.pm-deletion'), inner = doc.querySelector('[data-textbox]');
    const out = { table: edge('.tiptap table'), frame: edge('.print-frame'), line: gone && frame.contentWindow.getComputedStyle(gone).textDecorationLine, extra: inner && Math.round(inner.closest('p').getBoundingClientRect().height - inner.getBoundingClientRect().height) };
    frame.remove();
    return out;
  }, html);
  check(got.table && got.table <= 794 && got.frame && got.frame <= 795, `the vector PDF keeps tables and pictures within the page (${JSON.stringify(got)})`);
  check(got.line === 'line-through' && got.extra >= 0 && got.extra < 10, `the vector PDF strikes deleted text and gives a box alone in its paragraph no second line (${JSON.stringify(got)})`);
}

// Where the vector PDF's print page starts a page or keeps blocks together, as the page does:
// each block by its text, with the break rules it is printed with.
// An index's rows stand and look on the print page as on the page: their level's direct
// formatting, its own tab stop, and a right indent that leaves the page number at its stop.
export async function checkVectorIndex({ page: tab, check }) {
  const rows = await (async () => {
    await tab.evaluate(() => {
      const long = 'One entry whose text is too long for the line it starts on, as its right indent ends that line early';
      const ed = document.querySelector('.tiptap').editor;
      const head = (level, text) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
      ed.commands.setContent({ type: 'doc', content: [
        { type: 'tableOfContents', attrs: { index: 'toc', maxLevel: 3, levelTabs: [null, 12],
          entries: [[long, 1], ['Two', 2], ['Three', 3]].map(([text, level]) => ({ text, level, page: 1 })),
          levelFormats: [{ para: { indentRight: 3, spaceBefore: 6 }, text: { underline: true, color: '#1155cc' } }, null, { para: { indent: 2, spaceAfter: 12 }, text: { fontSizePt: 15 } }] } },
        head(1, long), head(2, 'Two'), head(3, 'Three')] });
    });
    await settle(tab, true);
    const html = await vectorHtml(tab);
    return tab.evaluate(async (html) => {
      const looks = (toc) => { const o = toc.getBoundingClientRect(), z = o.width / toc.offsetWidth; return [...toc.querySelectorAll('.toc-entry')].map((r) => {
        const c = r.ownerDocument.defaultView.getComputedStyle(r), t = r.querySelector('.toc-text').getBoundingClientRect(), p = r.querySelector('.toc-page').getBoundingClientRect();
        return { at: [t.left - o.left, t.top - o.top, p.right - o.left, t.right - o.left].map((v) => v / z), edge: toc.offsetWidth, look: [c.color, c.textDecorationLine, c.fontSize].join('|') }; }); };
      const live = looks(document.querySelector('.tiptap-host .tiptap .toc'));
      const frame = document.body.appendChild(document.createElement('iframe'));
      frame.style.cssText = `position:fixed; left:0; top:0; width:${live[0].edge}px; height:1200px; border:0`;
      frame.contentDocument.open(); frame.contentDocument.write(html); frame.contentDocument.close();
      await frame.contentDocument.fonts.ready;
      const print = looks(frame.contentDocument.querySelector('.tiptap .toc'));
      frame.remove();
      return { live, print };
    }, html);
  })();
  const { live, print } = rows, near = (a, b) => Math.abs(a - b) < 1.5;
  check(live.length === 3 && near(live[0].at[2], live[0].edge) && near(live[1].at[2], (12 * 96) / 2.54) && near(live[2].at[2], live[2].edge)
    && live[0].at[3] < live[0].edge - (3 * 96) / 2.54 + 1.5 && live[0].at[3] > live[0].edge * 0.6,
    `page numbers end at their level's stop, past a right indent (${JSON.stringify(live.map((r) => r.at))})`);
  check(live[0].look === 'rgb(17, 85, 204)|underline|' + live[1].look.split('|')[2] && live.every((r, i) => r.look === print[i]?.look && r.at.every((v, k) => near(v, print[i].at[k]))),
    `the print page draws an index's rows as the page does (${JSON.stringify({ live, print })})`);
}

export async function checkVectorBreaks({ page: tab, check }) {
  await tab.evaluate(() => {
    const page = { breakBefore: 'page' };
    const para = (t, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: t }] });
    const columns = (...content) => ({ type: 'columns', attrs: { count: 2, gap: 1 }, content });
    const item = (...content) => ({ type: 'listItem', content });
    const cell = (...content) => ({ type: 'tableCell', content });
    localStorage.clear();
    localStorage.setItem('edentext-doc', JSON.stringify({ type: 'doc', content: [para('open', page), para('own', page),
      columns(para('columns', page), para('second', page)), { type: 'bulletList', content: [item(para('item')), item(para('later item', page))] },
      { type: 'table', attrs: { keepNext: true }, content: [{ type: 'tableRow', content: [cell(para('cell', page))] }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'heading' }] }, para('kept', { keepNext: true }),
      { type: 'heading', attrs: { level: 2, keepNext: false }, content: [{ type: 'text', text: 'loose' }] }, para('end')] }));
  });
  await tab.reload({ waitUntil: 'load' });
  await tab.waitForSelector('.tiptap');
  await settle(tab, true);
  const sheets = await tab.evaluate(() => document.querySelectorAll('.page-sheet').length);
  const html = await vectorHtml(tab);
  const got = await tab.evaluate((html) => {
    const frame = document.body.appendChild(document.createElement('iframe')), doc = frame.contentDocument;
    doc.open(); doc.write(html); doc.close();
    const looks = (e) => frame.contentWindow.getComputedStyle(e);
    const breaks = [...doc.querySelectorAll('.tiptap :is(p, .columns-node)')].filter((e) => looks(e).breakBefore === 'page').map((e) => (e.matches('p') ? e : e.querySelector('p')).textContent);
    const keeps = [...doc.querySelectorAll('.tiptap :is(p, h2, table)')].filter((e) => looks(e).breakAfter === 'avoid').map((e) => e.textContent);
    const whole = looks(doc.querySelector('.tiptap table')).breakInside;
    frame.remove();
    return { breaks, keeps, whole };
  }, html);
  check(sheets === 5 && [...new Set(got.breaks)].join() === 'own,columns,second,later item', `the vector PDF starts a page where the page does, in columns and lists too (${JSON.stringify({ sheets, ...got })})`);
  check(got.keeps.join() === 'cell,heading,kept' && got.whole === 'avoid', `a heading and a block set to keep with the next do so in the vector PDF (${JSON.stringify(got)})`);
  // The space above a manual break under each rule for page starts: on the page and in print.
  for (const [rule, kept] of [['true', [24, 24, 24, 24]], ['sections', [0, 24, 0, 0]], ['false', [0, 0, 0, 0]]]) {
    await tab.evaluate((rule) => {
      const doc = JSON.parse(localStorage.getItem('edentext-doc'));
      const space = (n) => { if (n.attrs?.breakBefore) n.attrs.spaceBefore = 18; n.content?.forEach(space); };
      space(doc);
      localStorage.setItem('edentext-doc', JSON.stringify(doc));
      localStorage.setItem('edentext-spacing-at-page-start', rule);
    }, rule);
    await tab.reload({ waitUntil: 'load' });
    await tab.waitForSelector('.tiptap');
    await settle(tab, true);
    const print = await vectorHtml(tab);
    const spaces = await tab.evaluate((html) => {
      const read = (root, view) => ['own', 'columns', 'second', 'later item'].map((t) => {
        let e = [...root.querySelectorAll('p')].find((p) => p.textContent === t), px = 0;
        for (; e && !e.matches('.tiptap'); e = e.matches('p') ? e.closest('.columns-node') : null) px += parseFloat(view.getComputedStyle(e).paddingTop) + parseFloat(view.getComputedStyle(e).marginTop);
        return Math.round(px);
      });
      const frame = document.body.appendChild(document.createElement('iframe')), doc = frame.contentDocument;
      doc.open(); doc.write(html); doc.close();
      const out = [read(document.querySelector('.tiptap-host .tiptap'), window), read(doc.querySelector('.tiptap'), frame.contentWindow)];
      frame.remove();
      return out;
    }, print);
    check(spaces.every((s) => s.join() === kept.join()), `the space above a page break shows alike on the page and in the vector PDF, rule ${rule} (${JSON.stringify(spaces)})`);
  }
}

// Lines end where the document lets them: no break at a non-breaking space, no justified word past
// the margin, one line before a manual break beside a frame, no word
// under the second of two frames. WebKit's whole-pixel widths keep it from shrinking lines.
export async function checkLineEnds({ page: tab, check, browser }) {
  const got = await tab.evaluate(async () => {
    const text = (s) => ({ type: 'text', text: s }), ed = document.querySelector('.tiptap').editor, paper = document.querySelector('.paper');
    const para = (textAlign, ...content) => ({ type: 'paragraph', attrs: { textAlign }, content });
    const frame = (width, height, wrapOffset, wrapOffsetY) => ({ type: 'textBox', attrs: { width, height, wrap: 'left', wrapOffset, wrapOffsetY, wrapDist: 0.1 }, content: [{ type: 'paragraph', content: [text('B')] }] });
    const some = 'The words beside this frame go on at its far\u00a0side and never under it. ';
    const shrank = paper.hasAttribute('data-justify-shrink');
    paper.setAttribute('data-justify-shrink', '');
    ed.commands.setContent({ type: 'doc', content: [
      para('left', frame(120, 90, 3.2, 0.01), frame(80, 80, 11.2, 0.48), text(some.repeat(9))),
      ...Array.from({ length: 16 }, (_, i) => para(i % 2 ? 'left' : 'justify', text(`${'i'.repeat(i + 1)} ${some.repeat(4)}`))),
      para('justify', frame(160, 90, 5, 0), text('A few short words'), { type: 'hardBreak' }, text('the second line'), { type: 'hardBreak' }, text('and the last one')),
    ] });
    await new Promise((r) => setTimeout(r, 1500));
    const range = document.createRange();
    const out = Array.from(document.querySelectorAll('.tiptap-host .tiptap > p'), (p) => {
      const o = p.getBoundingClientRect(), chars = [], walk = document.createTreeWalker(p, 4);
      while (walk.nextNode()) {
        const n = walk.currentNode;
        if (n.parentElement.closest('.textbox-node')) continue;
        for (let i = 0; i < n.data.length; i++) { range.setStart(n, i); range.setEnd(n, i + 1); chars.push({ c: n.data[i], r: range.getBoundingClientRect() }); }
      }
      const ink = chars.filter(({ c }) => c.trim());
      return {
        split: chars.filter(({ c }, i) => c === '\u00a0' && chars[i + 1].r.top > chars[i - 1].r.top + 5).length,
        past: Math.max(...ink.map(({ r }) => r.right - o.right)),
        lines: ink.filter(({ r }, i) => !i || r.top > ink[i - 1].r.top + 5).length,
        under: [...p.querySelectorAll('.textbox-node')].map((e) => e.getBoundingClientRect()).reduce((k, f) => k + ink.filter(({ r }) => r.left < f.right - 2 && r.right > f.left + 2 && r.top < f.bottom - 5 && r.bottom > f.top + 5).length, 0),
      };
    });
    paper.toggleAttribute('data-justify-shrink', shrank);
    return { split: out.reduce((n, p) => n + p.split, 0), past: Math.max(...out.map((p) => p.past)), lines: out.at(-1).lines, under: out[0].under, shrunk: document.querySelectorAll('.tiptap [style*="word-spacing: -"]').length };
  });
  check(!got.split && got.past < 1.5 && !got.under && got.lines === 3 && (browser === 'webkit' || got.shrunk > 1),
    `lines end at the margin and beside frames, none at a non-breaking space (${got.split} split, ${got.past.toFixed(1)}px past, ${got.lines} of 3 lines, ${got.under} letters under a frame, ${got.shrunk} shrunk)`);
}
