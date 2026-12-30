// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A paragraph mark of its own size beside text (`markRun`): the line holding only the mark,
// after a closing line break, is the mark's height, as both word processors set it. A big
// mark under small text and a small mark under big text give the same two lines; small text
// under a mark of its own size the two small ones.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/paragraphMark.mjs`.
import { pathToFileURL } from 'node:url';
import { zipSync, strToU8 } from 'fflate';
import { checker, collectErrors, devServer, openApp, settle } from '../browser.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
// Text at `run` half-points, a line break, the mark at `mark`.
const para = (mark, run, text) => `<w:p><w:pPr><w:rPr><w:sz w:val="${mark}"/></w:rPr></w:pPr>`
  + `<w:r><w:rPr><w:sz w:val="${run}"/></w:rPr><w:t>${text}</w:t></w:r><w:r><w:br/></w:r></w:p><w:p><w:r><w:t>Between</w:t></w:r></w:p>`;

export const markDocx = () => {
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="s" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    // Its own empty defaults, or Word's spacing would stand in for them.
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}><w:docDefaults><w:rPrDefault/><w:pPrDefault/></w:docDefaults></w:styles>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>`
      + para(72, 20, 'Big mark') + para(20, 72, 'Small mark') + para(20, 20, 'Plain')
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>',
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
};

// Each paragraph's height in unscaled px, by its text.
const heights = () => {
  const ps = [...document.querySelectorAll('.tiptap-host .tiptap p')];
  const of = (t) => ps.find((e) => e.textContent.replace(/\u200b/g, '') === t)?.offsetHeight ?? NaN;
  return { big: of('Big mark'), small: of('Small mark'), plain: of('Plain') };
};

// The mark's line past frames out of the line: alone in its paragraph as high as an empty one, after
// a line break a second line, behind text none; in the text, a cell and columns, and in a footer
// the frame's paragraph stands where it does once the footer is closed.
async function besideFrames(page, check) {
  const p = (...content) => ({ type: 'paragraph', content }), x = { type: 'text', text: 'x' };
  const box = (attrs) => ({ type: 'textBox', attrs: { width: 60, height: 30, ...attrs }, content: [p(x)] });
  const kinds = { box, picture: (attrs) => ({ type: 'image', attrs: { src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', width: 60, height: 30, ...attrs } }),
    group: (attrs) => ({ type: 'frameGroup', attrs: { width: 90, height: 40, ...attrs }, content: [box({ wrap: 'through', wrapOffset: 0, wrapOffsetY: 0 }), box({ wrap: 'through', wrapOffset: 0.7, wrapOffsetY: 0.2 })] }) };
  const cases = Object.entries(kinds).flatMap(([kind, of]) => ['through', 'left', 'right'].map((wrap) => [`${kind} ${wrap}`, of({ wrap, ...(wrap === 'through' ? { wrapOffset: 4, wrapOffsetY: 1 } : {}) })]));
  const after = Array(4).fill(p(x)), blocks = [p(), ...after, ...cases.flatMap(([, f]) => [[f], [x, { type: 'hardBreak' }, f], [x, f]].flatMap((c) => [p(...c), ...after]))];
  const put = (sel, content) => page.evaluate(([s, c]) => document.querySelector(s).editor.commands.setContent({ type: 'doc', content: c }), [sel, content]);
  const off = [];
  for (const [where, content, sel] of [['text', blocks, '.tiptap-host .tiptap > p'], ['columns', [{ type: 'columns', attrs: { count: 2 }, content: blocks }, p()], '.tiptap-host .columns-node > p'],
    ['cell', [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: blocks }] }] }, p()], '.tiptap-host td > p']]) {
    await put('.tiptap-host .tiptap', content);
    await page.waitForTimeout(800);
    const [line, ...seen] = await page.evaluate((s) => [...document.querySelectorAll(s)].filter((_, i) => i % 5 === 0).map((e) => e.offsetHeight), sel);
    cases.forEach(([name], i) => { const h = seen.slice(3 * i, 3 * i + 3); if ([1, 2, 1].some((n, k) => Math.abs(h[k] - n * line) > 1.5)) off.push(`${where}, ${name}: ${h.join('/')}`); });
  }
  const top = () => page.evaluate(() => [...document.querySelectorAll('.hf-footer .tiptap > p')].slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().top - document.querySelector('.paper').getBoundingClientRect().top)).join());
  await put('.tiptap-host .tiptap', [p(x)]);
  await page.waitForTimeout(800);
  for (const [name, frame] of cases) {
    await page.locator('.hf-layer .hf-zone.hf-footer').first().dblclick({ position: { x: 300, y: 8 } });
    await page.waitForSelector('.hf-active .tiptap');
    await put('.hf-active .tiptap', [p(x), p(frame)]);
    await page.waitForTimeout(400);
    const open = await top();
    await page.evaluate(() => document.querySelector('.hf-bar-done').click());
    await page.waitForTimeout(400);
    const closed = await top();
    if (!open || open !== closed) off.push(`footer, ${name}: ${open} open, ${closed} closed`);
  }
  check(!off.length, `past frames out of the line the paragraph mark keeps its line (${off.join('; ') || 'all'})`);
}

export async function paragraphMark(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'paragraph mark: ');
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.setInputFiles('input.file-input[accept*=".odt"]',
      { name: 'mark.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: markDocx() });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.textContent.includes('Plain'), null, { timeout: 30_000 });
    await settle(page, true);
    const h = await page.evaluate(heights);
    console.log('  mark lines:', JSON.stringify(Object.fromEntries(Object.entries(h).map(([k, v]) => [k, Math.round(v * 10) / 10]))));
    // A 36pt line is 26pt × 1.15 taller than a 10pt one: about 40px.
    check(Math.abs(h.big - h.small) < 1.5, `a big mark under small text and a small mark under big text set the same two lines (${h.big.toFixed(1)} vs ${h.small.toFixed(1)}px)`);
    check(h.big - h.plain > 35 && h.big - h.plain < 45, `the line holding only a 36pt mark is a 36pt line (${(h.big - h.plain).toFixed(1)}px over the 10pt one)`);

    // Typing on the mark's line takes nothing from the mark: the line keeps its height.
    const height = () => page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap p')].find((e) => e.textContent.startsWith('Big mark'))?.offsetHeight ?? NaN);
    const before = await height();
    await page.evaluate(() => {
      const editor = document.querySelector('.tiptap-host .tiptap').editor;
      let end = 0;
      editor.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === 'Big mark') end = pos + n.nodeSize - 1; });
      editor.commands.setTextSelection(end - 1);
      editor.commands.insertContent('x');
    });
    await settle(page, true);
    check(Math.abs(await height() - before) < 1.5, 'typing into the text leaves the mark\'s line as it was');
    await besideFrames(page, check);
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
    await paragraphMark(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
