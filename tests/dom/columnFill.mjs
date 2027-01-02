// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A section's lines land in the same columns in every engine, where LibreOffice puts them
// (columnFill.ts): balanced with widow and orphan control, a widow-free paragraph without,
// a keep-with-next line moving on with the paragraph after it, a column break. Only
// Chromium applied CSS orphans/widows in columns, and Firefox ignored the column break.
import { zipSync, strToU8 } from 'fflate';
import { settle } from '../browser.mjs';
import { pdfPages } from '../smoke/pdfPages.mjs';
import { vectorHtml } from './rasterPdf.mjs';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const words = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore. ';
const run = (t, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const para = (inner, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const page = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>';
const cols = '<w:sectPr><w:type w:val="continuous"/>' + page + '<w:cols w:num="2" w:sep="1" w:space="708"/></w:sectPr>';
const single = '<w:sectPr><w:type w:val="continuous"/>' + page + '</w:sectPr>';

// Each section's paragraphs (the last carries the section) and a one-column line after it.
const SECTIONS = [
  // Five lines below two: one line alone would be an orphan, so two go to column 1.
  [[run('First line'), ''], [run('Marked words', '<w:em w:val="dot"/>'), ''], [run('Widow ' + words.repeat(2)), '']],
  // The same without widow control: the orphan stays.
  [[run('First line'), ''], [run('Marked words', '<w:em w:val="dot"/>'), ''], [run('Free ' + words.repeat(2)), '<w:widowControl w:val="0"/>']],
  // A title kept with the next paragraph would end column 1: it opens column 2.
  [[run('One'), ''], [run('Two'), ''], [run('Alpha ' + words.repeat(2)), ''], [run('Kept title'), '<w:keepNext/>'], [run('Beta ' + words.repeat(3)), '']],
  // A column break: what follows starts column 2, the section no longer balanced.
  [[run('Alpha ' + words), ''], ['<w:r><w:br w:type="column"/></w:r>' + run('Broken ' + words), ''], [run('Gamma ' + words.repeat(2)), '']],
];

const docx = (body) => {
  const styles = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif" w:cs="Liberation Serif"/><w:sz w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>`
    + '<w:pPrDefault><w:pPr><w:widowControl/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>';
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="st" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}<w:sectPr>${page}</w:sectPr></w:body></w:document>`,
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${styles}`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
};

export const fillDocx = () => docx(SECTIONS.map((ps, s) => ps.map(([inner, ppr], i) => para(inner, ppr + (i === ps.length - 1 ? cols : ''))).join('')
  + para(run(`Between ${s + 1}`), single)).join(''));

// Tables in columns: a balanced section's, with a repeated header row; one paging on over
// two pages, with a header row, a row of one cell across both columns and 1.5pt borders; one with a row
// taller than a column below a cell spanning two rows; a balanced one below space above.
const borders = (sz = 4) => ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="${sz}" w:space="0" w:color="000000"/>`).join('');
const cell = (paras) => `<w:tc><w:tcPr><w:tcW w:w="2200" w:type="dxa"/></w:tcPr>${paras.map((t) => para(run(t))).join('')}</w:tc>`;
const row = (cells, header = false) => `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.map(cell).join('')}</w:tr>`;
const table = (rows, sz) => `<w:tbl><w:tblPr><w:tblW w:w="4400" w:type="dxa"/><w:tblBorders>${borders(sz)}</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2200"/><w:gridCol w:w="2200"/></w:tblGrid>${rows.join('')}</w:tbl>`;
const rowsOf = (n, lines) => Array.from({ length: n }, (_, i) => row([Array.from({ length: lines(i) }, (_, l) => `R${i + 1} line ${l + 1}`), [`cell ${i + 1}`]]));

export const tableDocx = () => docx([
  para(run('Lead ' + words.repeat(4))) + table([row([['Head A'], ['Head B']], true), ...rowsOf(14, (i) => 2 + (i % 3))]) + para(run('End one'), cols),
  para(run('Between 1'), single),
  para(run('Lead ' + words.repeat(2))) + table([row([['Head E'], ['Head F']], true), ...rowsOf(40, (i) => 2 + (i % 4)).slice(0, 20), `<w:tr>${cell(['Wide one', 'Wide two']).replace('<w:tcPr>', '<w:tcPr><w:gridSpan w:val="2"/>')}</w:tr>`, ...rowsOf(40, (i) => 2 + (i % 4)).slice(20)], 12) + para(run('End two'), cols),
  para(run('Between 2'), single),
  para(run('Lead ' + words)) + table([...rowsOf(3, () => 3).map((r, i) => (i === 1 ? r.replace('<w:tcPr>', '<w:tcPr><w:vMerge w:val="restart"/>') : i === 2 ? r.replace(/<w:tcPr>.*?<\/w:tc>/, '<w:tcPr><w:tcW w:w="2200" w:type="dxa"/><w:vMerge/></w:tcPr><w:p/></w:tc>') : r)), row([Array.from({ length: 70 }, (_, l) => `Tall line ${l + 1}`), ['tall']]), ...rowsOf(3, () => 3)]) + para(run('End three'), cols),
  para(run('Between 3'), single),
  // Opening a page with space above it, which the section keeps as its padding.
  para(run('Opening'), '<w:pageBreakBefore/><w:spacing w:before="720" w:after="0"/>') + table([row([['Head C'], ['Head D']], true), ...rowsOf(12, () => 2)]) + para(run('End four'), cols),
  para(run('Between 4'), single),
  // A cell spanning two one-line rows, its text taller than both: the last row grows.
  para(run('Lead five')) + table([row([['Top'], ['x']]), row([Array.from({ length: 8 }, (_, l) => `Span line ${l + 1}`), ['one']]).replace('<w:tcPr>', '<w:tcPr><w:vMerge w:val="restart"/>'),
    row([['—'], ['two']]).replace(/<w:tcPr>.*?<\/w:tc>/, '<w:tcPr><w:tcW w:w="2200" w:type="dxa"/><w:vMerge/></w:tcPr><w:p/></w:tc>'), row([['After'], ['x']])]) + para(run('End five'), cols),
  para(run('Between 5'), single),
  // The same on the page, outside any columns.
  table([row([['Top'], ['x']]), row([Array.from({ length: 8 }, (_, l) => `Page span ${l + 1}`), ['one']]).replace('<w:tcPr>', '<w:tcPr><w:vMerge w:val="restart"/>'),
    row([['—'], ['two']]).replace(/<w:tcPr>.*?<\/w:tc>/, '<w:tcPr><w:tcW w:w="2200" w:type="dxa"/><w:vMerge/></w:tcPr><w:p/></w:tc>'), row([['After'], ['x']])]),
  para(run('End six')),
].join(''));

// A page table whose first cell spans 60 one-line rows, taller than a page, so the break
// falls inside the span: with fewer lines than the rows, and with more (the last row grows).
// `align` sets the spanning cell to the middle or bottom (w:vAlign).
export const spanCutDocx = (align = '', counts = [20, 80]) => docx(counts.map((n) => para(run(`Cut lead ${n}`)) + table([row([['Top'], ['x']]),
  ...Array.from({ length: 60 }, (_, i) => row([i ? [] : Array.from({ length: n }, (_, l) => `Cut ${n} span ${l + 1}`), [`r${n} ${i + 1}`]])
    .replace(/<w:tcPr>.*?<\/w:tcPr>(<w:p>|<\/w:tc>)/, (m, after) => `<w:tcPr><w:tcW w:w="2200" w:type="dxa"/><w:vMerge${i ? '' : ' w:val="restart"'}/>${align && !i ? `<w:vAlign w:val="${align}"/>` : ''}</w:tcPr>${after === '</w:tc>' ? '<w:p/></w:tc>' : after}`)),
  row([['After'], [`end ${n}`]])])).join('') + para(run('Cut end')));

// LibreOffice breaks both after the same rows (48 and 35 on their pages); the span takes the
// spacer row in, so its last row keeps its cells in their column, the grown one too. The
// longer cell's text breaks with its rows: 36 lines on the first page, 44 on the next.
// Set to the middle or bottom, a cell is aligned within its part on the first page (the
// shorter one's text 205pt or 410pt below its top), the longer one by the room left below
// its 36th line; its continuation stays at the top (LibreOffice's PDF).
export async function checkSpanAcrossPages({ page: tab, check }) {
  for (const [align, lead] of Object.entries({ '': 0, center: 273.3, bottom: 546.5 })) {
    await tab.setInputFiles('input.file-input[accept*=".odt"]',
      { name: `span-cut${align}.docx`, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: spanCutDocx(align) });
    await tab.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Cut end'), null, { timeout: 30_000 });
    await settle(tab, true);
    const got = await tab.evaluate(() => [20, 80].map((n) => {
      const table = [...document.querySelectorAll('.tiptap-host .tiptap table')].find((t) => t.textContent.includes(`Cut ${n} span 1`));
      const trs = [...table.querySelectorAll(':scope > tbody > tr')];
      const spacer = trs.findIndex((tr) => tr.hasAttribute('data-page-break-spacer'));
      const cell = table.querySelector('td[rowspan]');
      const at = (t) => [...table.querySelectorAll('td')].find((td) => td.textContent === t).getBoundingClientRect();
      const last = trs.filter((tr) => !tr.hasAttribute('data-page-break-spacer')).at(-2).getBoundingClientRect();
      const lines = [...table.querySelectorAll('p')].filter((p) => p.textContent.startsWith(`Cut ${n} span`)).map((p) => p.getBoundingClientRect());
      const text = lines.at(-1).bottom;
      // The spacer row fills the page gap: the cell's lines stop above it and go on level with the row below it.
      const gap = trs[spacer].getBoundingClientRect();
      const next = trs[spacer + 1].querySelector('p').getBoundingClientRect().top;
      const on = lines.find((l) => l.top >= gap.bottom - 1);
      const first = [...table.querySelectorAll('td')].find((td) => td.textContent === `r${n} 1`).querySelector('p').getBoundingClientRect();
      const z = table.getBoundingClientRect().width / table.offsetWidth;
      const part = lines.filter((l) => l.bottom <= gap.top + 1).at(-1).bottom;
      return { n, before: spacer - 1, column: Math.round(at(`r${n} 60`).left - at(`r${n} 1`).left), span: cell.rowSpan,
        end: Math.round(cell.getBoundingClientRect().bottom - last.bottom), grown: Math.round(last.height), fits: text <= last.bottom + 1,
        inGap: lines.filter((l) => l.bottom > gap.top + 1 && l.top < gap.bottom - 1).length, goesOn: on ? Math.round(on.top - next) : null,
        lead: Math.round((lines[0].top - first.top) / z * 10) / 10, below: Math.round((trs[spacer - 1].getBoundingClientRect().bottom - part) / z * 10) / 10 };
    }));
    // WebKit's rows come out a fraction lower: one more fits on a page, its part a row taller.
    check(Math.abs(got[0].before - 48) <= 1 && Math.abs(got[1].before - 35) <= 1 && got.every((g) => g.column === 0 && g.span === 61 && Math.abs(g.end) <= 1 && g.fits && !g.inGap
      && (align === 'center' ? Math.abs(g.lead - g.below) <= 1.5 : align === 'bottom' ? g.below <= 1.5 : g.lead === 0))
      && (got[0].before !== 48 || Math.abs(got[0].lead - lead) <= 2) && got[0].grown < 25 && got[1].grown > 300 && Math.abs(got[1].goesOn) <= 2,
      `a row span cut by a page (${align || 'top'}) takes the spacer row in, its last row whole and in its column, its own lines going on on the next page (${JSON.stringify(got)})`);
  }
}

// A table of three columns, its cell in column `col` spanning the first `rows` rows with `own` as its text,
// beside one line in each row; `lead` lines above it, twelve rows and six lines below.
const tallSpan = ({ rows, col, own, lead }) => {
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i)), p = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const cell = (attrs, ...content) => ({ type: 'tableCell', attrs, content }), row = (cells) => ({ type: 'tableRow', content: cells.filter(Boolean) });
  return { type: 'doc', content: [...list(lead, (i) => p(`Lead ${i}`)),
    { type: 'table', content: [...list(rows, (r) => row(list(3, (c) => (c !== col ? cell({}, p(`r${r}`)) : r ? null : cell({ rowspan: rows }, ...own.map(p)))))), ...list(12, (r) => row(list(3, () => cell({}, p(`below ${r}`)))))] },
    ...list(6, (i) => p(`After ${i}`))] };
};

// A cell keeps the rows it spans once no page cuts them any more, in the page and in the undo of what closed the cut.
export async function checkSpanKept({ page: tab, check }) {
  await tab.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), tallSpan({ rows: 60, col: 1, own: ['S'], lead: 5 }));
  await settle(tab, true, 60_000, 1000);
  const spans = () => tab.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap')].map((root) => {
    const at = (text) => [...root.querySelectorAll('td')].find((td) => td.textContent === text).getBoundingClientRect(), below = at('below 0').left;
    return [root.querySelector('td[rowspan], td[data-rowspan]')?.rowSpan ?? 1, Math.round(at('r59').left - below)];
  }));
  const cut = await spans();
  await tab.evaluate(() => document.querySelector('.tiptap').editor.chain().selectAll().setFontSize('6pt').run());
  await settle(tab, true, 60_000, 1000);
  const whole = await spans();
  await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
  await settle(tab, true, 60_000, 1000);
  const undone = await spans();
  check(cut[0][0] === 61 && whole[0][0] === 60 && undone[0][0] === 61 && [cut, whole, undone].every((g) => g[0][1] === 0), `a cell spans its own rows again once no page cuts them (${JSON.stringify({ cut, whole, undone })})`);
}

// A spanning cell taller than the page: the rows below it start under its text and break where the pages do.
export async function checkTallSpan({ page: tab, check }) {
  const got = {};
  for (const [name, c] of Object.entries({ 'two rows, first column': [2, 0, 262, 30], 'three rows, second': [3, 1, 262, 30], 'five rows, last': [5, 2, 155, 49], 'a long cell beside it in the last row': [3, 0, 600, 30, 300] })) {
    const [rows, col, words, lead, side = 0] = c, doc = tallSpan({ rows, col, lead, own: [Array.from({ length: words }, (_, i) => `k${1000 + i}kaeimlow`).join(' ')] });
    if (side) doc.content.find((n) => n.type === 'table').content[rows - 1].content.at(-1).content[0].content[0].text = Array.from({ length: side }, (_, i) => `s${1000 + i}kaeimlow`).join(' ');
    await tab.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), doc);
    await settle(tab, true, 60_000, 1000);
    got[name] = await tab.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap'), o = root.getBoundingClientRect(), z = o.width / root.offsetWidth, range = document.createRange();
      const off = [], pages = new Set();
      let end = 0, last = 0;
      for (let t, w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); (t = w.nextNode());) for (const m of t.data.matchAll(/\S+/g)) {
        range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
        const r = range.getBoundingClientRect(), top = (r.top - o.top) / z, bottom = (r.bottom - o.top) / z, page = Math.floor(top / 1143);
        if (top - page * 1143 < 70 || bottom - page * 1143 > 1052) off.push(m[0]);
        last = Math.max(last, page + 1);
        if (/^k\d+k/.test(m[0])) { end = bottom; pages.add(page); }
      }
      const next = [...root.querySelectorAll('td')].find((td) => td.textContent === 'below 0').getBoundingClientRect();
      return { off: off.length, pages: pages.size, empty: document.querySelectorAll('.page-sheet').length - last, below: Math.round((next.top - o.top) / z - end) };
    });
  }
  check(Object.values(got).every((g) => !g.off && !g.empty && g.pages > 1 && g.below >= -1 && g.below < 8), `the rows below a spanning cell taller than the page stand under its text, none past a page's end (${JSON.stringify(got)})`);
}

// The vector PDF parts the rows and the spanning cell where the page does: every word on its own page, none between
// two pages, the rows beside a cell on one page no further apart (Chromium shares out what the last one grows by).
export async function checkTallSpanPdf({ page: tab, check }) {
  const words = (n, from) => Array.from({ length: n }, (_, i) => `k${from + i}kaeimlow`).join(' ');
  const make = (rows, col, own, { lead = 30, side = 0, at = 0, head = false, notes = [] } = {}) => {
    const doc = tallSpan({ rows, col, lead, own: [words(own, 10_000)] }), table = doc.content.find((n) => n.type === 'table');
    let n = 40_000;
    const number = (node) => { if (node.type === 'text' && !/^k\d+k/.test(node.text)) node.text = `k${n++}k`; node.content?.forEach(number); };
    number(doc);
    const beside = (r) => table.content[r].content.at(col === 2 ? 0 : -1).content[0], cell = table.content[0].content[col].content[0];
    if (side) beside(at).content = [{ type: 'text', text: words(side, 20_000) }];
    for (const id of notes) (id === 'own' ? cell : beside(1)).content.push({ type: 'noteRef', attrs: { id, kind: 'footnote' } });
    if (head) { table.attrs = { repeatHeader: 1 }; table.content.unshift({ type: 'tableRow', content: [0, 1, 2].map(() => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Head' }] }] })) }); }
    if (notes.length) doc.content.push({ type: 'noteSection', content: notes.map((id) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [{ type: 'text', text: `k${n++}k` }] })) });
    return doc;
  };
  const cases = {
    'two rows, first column': make(2, 0, 160), 'three rows, second': make(3, 1, 262), 'five rows, last': make(5, 2, 420),
    'under a repeated header': make(3, 0, 262, { head: true }), 'with footnotes in it and beside it': make(3, 1, 262, { notes: ['own', 'side'] }),
    'a long cell in the second row': make(5, 0, 160, { side: 120, at: 1 }), 'a long cell in the last row': make(3, 0, 600, { side: 300, at: 2 }),
    'on one page': make(3, 0, 60, { lead: 5 }),
  };
  for (const [name, doc] of Object.entries(cases)) {
    await tab.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), doc);
    await settle(tab, true, 60_000, 1000);
    const { live, pages, between } = await tab.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap'), o = root.getBoundingClientRect(), z = o.width / root.offsetWidth, range = document.createRange(), live = {};
      let between = 0;
      for (let t, w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); (t = w.nextNode());) for (const m of t.parentElement.closest('.ProseMirror-widget') ? [] : t.data.matchAll(/k(\d+)k/g)) {
        range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
        const r = range.getBoundingClientRect(), top = (r.top - o.top) / z, page = Math.floor(top / 1143);
        if (top - page * 1143 < 70 || (r.bottom - o.top) / z - page * 1143 > 1055) between++;
        live[m[1]] = page + 1;
      }
      return { live, pages: document.querySelectorAll('.page-sheet').length, between };
    });
    const body = await vectorHtml(tab), sheet = await tab.context().browser().newPage({ serviceWorkers: 'block' });
    await sheet.route('**/print-page', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body }));
    await sheet.goto(new URL('/print-page', tab.url()).href, { waitUntil: 'load' });
    await sheet.evaluate(() => document.fonts.ready);
    // The rows beside a cell on one page follow each other line by line.
    const apart = await sheet.evaluate(() => { const rows = [...document.querySelector('.tiptap table').rows]; return Math.round(rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top); });
    const pdf = pdfPages(await sheet.pdf({ preferCSSPageSize: true })), at = {};
    await sheet.close();
    pdf.forEach((p, i) => { for (const m of p.text.matchAll(/k(\d+)k/g)) at[m[1]] = at[m[1]] ? 'twice' : i + 1; });
    const off = Object.keys(live).filter((k) => at[k] !== live[k]);
    check(!between && pdf.length === pages && !off.length && (name !== 'on one page' || apart < 25),
      `the vector PDF parts a tall spanning cell and its rows as the page does: ${name} (${JSON.stringify({ pages: [pages, pdf.length], between, apart, off: off.length, first: off.slice(0, 3).map((k) => [k, live[k], at[k]]) })})`);
  }
}

// Rows that move as one count their footnotes: a span, a table kept whole and a row that may not break
// fit a page only with the notes anchored in them, and the rows beside a spanning cell end above its notes.
export async function checkNotesBelowRows({ page: tab, check }) {
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const p = (text, note) => ({ type: 'paragraph', attrs: { lineHeight: 1, spaceBefore: 0, spaceAfter: 0 }, content: [{ type: 'text', text }, ...(note ? [{ type: 'noteRef', attrs: { id: note, kind: 'footnote' } }] : [])] });
  const cell = (attrs, ...content) => ({ type: 'tableCell', attrs, content }), row = (attrs, ...content) => ({ type: 'tableRow', attrs, content });
  const spans = (rowspan, every, own, total = 60) => list(total, (r) => row({}, cell({}, p(`a${r}`, r % every === 4 && `r${r}`)),
    ...(r === 3 ? [cell({ rowspan, colspan: 2 }, ...own)] : r > 3 && r < 3 + rowspan ? [] : [cell({}, p('b')), cell({}, p('c'))]), cell({}, p('d'))));
  const lines = (n, name) => list(n, (i) => p(`${name}${i}`, i % 8 === 7 && `${name}${i}`));
  const cases = {
    'a span': [spans(50, 9, [p('S')])],
    'a spanning cell with notes of its own': [spans(56, 9, lines(50, 's'))],
    'a table kept whole': [spans(4, 9, [p('S')], 49), { keepRows: true }],
    'a row kept whole': [[row({ cantSplit: true }, cell({}, ...lines(48, 'l')), cell({}, p('d')))]],
  };
  const got = {};
  for (const [name, [content, attrs = {}]] of Object.entries(cases)) {
    const body = [...list(40, (i) => p(`P${i}`)), { type: 'table', attrs, content }, p('After')];
    const ids = [...JSON.stringify(body).matchAll(/"id":"(\w+)"/g)].map((m) => m[1]);
    body.push({ type: 'noteSection', content: ids.map((id) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [{ type: 'text', text: 'Note' }] })) });
    await tab.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc), { type: 'doc', content: body });
    await settle(tab, true, 60_000, 1000);
    got[name] = await tab.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap'), o = root.getBoundingClientRect(), z = o.width / root.offsetWidth;
      const box = (el) => { const r = el.getBoundingClientRect(); return { top: (r.top - o.top) / z, bottom: (r.bottom - o.top) / z }; }, page = (b) => Math.floor(b.top / 1143);
      const notes = [...root.querySelectorAll('.note-section .note')], at = new Map(notes.map((n) => [n.dataset.noteId, box(n)]));
      const text = [...root.querySelectorAll('td p')].filter((p) => !p.closest('[data-page-break-spacer]')).map(box);
      return { notes: notes.length, pages: new Set([...at.values()].map(page)).size,
        covered: text.filter((t) => [...at.values()].some((n) => page(n) === page(t) && t.bottom > n.top + 1)).length,
        astray: [...root.querySelectorAll('td .note-ref')].filter((r) => page(box(r)) !== page(at.get(r.dataset.noteRef))).length };
    });
  }
  check(Object.values(got).every((g) => g.notes > 4 && g.pages > 1 && !g.covered && !g.astray), `table rows end above the footnotes of their page (${JSON.stringify(got)})`);
}

// Where a page cuts rows beside cells spanning them, one line closes the whole table and one opens it, nothing covers
// them and no text stands above the opening one; the rows keep their height and the spanning text fills each page.
export async function checkSpanLines({ page: tab, check }) {
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const p = (text) => ({ type: 'paragraph', attrs: { lineHeight: 1, spaceBefore: 0, spaceAfter: 0 }, content: [{ type: 'text', text }] });
  const cell = (attrs, ...content) => ({ type: 'tableCell', attrs, content });
  // Rows of `columns` cells, those in `spans` one cell over all rows with `own` in it.
  const rows = (columns, spans, own, rowHeight = null, attrs = {}) => list(60, (r) => ({ type: 'tableRow', attrs: { rowHeight }, content: list(columns, (c) => c)
    .filter((c) => !r || !spans.includes(c)).map((c) => cell({ ...attrs, rowspan: spans.includes(c) ? 60 : 1 }, ...(spans.includes(c) ? own : [p(`r${r}`)]))) }));
  const line = '3pt solid #000000', lines = list(140, (i) => p(`s${i}`));
  const cases = {
    'one in the middle': [rows(3, [1], [p('S')])],
    'right to left': [rows(4, [1, 2], [p('S')]), { dir: 'rtl' }],
    'two between three': [rows(5, [1, 3], [p('S')])],
    'below a repeated header': [[{ type: 'tableRow', content: list(3, () => cell({}, p('H'))) }, ...rows(3, [1], [p('S')])], { repeatHeader: 1 }],
    'more lines than the rows hold': [rows(2, [0], lines, 22), {}, 22.67],
    'beside rows without a height': [rows(2, [0], lines), {}, 19.08],
    'with thick lines': [rows(2, [0], lines, 22, { borderTop: line, borderBottom: line, borderLeft: line, borderRight: line }), {}, 26],
    'one long paragraph': [rows(2, [1], [p('word '.repeat(700))], 22), {}, 22.67],
  };
  const got = {};
  for (const [name, [content, attrs = {}, height = 0]] of Object.entries(cases)) {
    await tab.evaluate((content) => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content }),
      [...list(20, (i) => p(`P${i}`)), { type: 'table', attrs, content }, p('After')]);
    await settle(tab, true, 60_000, 1000);
    const g = got[name] = await tab.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap'), o = root.getBoundingClientRect(), z = o.width / root.offsetWidth, range = document.createRange();
      const box = (r) => ({ left: (r.left - o.left) / z, right: (r.right - o.left) / z, top: (r.top - o.top) / z, bottom: (r.bottom - o.top) / z });
      const table = root.querySelector('table'), all = box(table.getBoundingClientRect()), trs = [...table.querySelectorAll(':scope > tbody > tr')];
      const text = [...table.querySelectorAll('td p')].filter((e) => !e.closest('[data-page-break-spacer]')).flatMap((e) => { range.selectNodeContents(e); return [...range.getClientRects()].map(box); }).filter((t) => t.bottom - t.top > 5 && t.bottom - t.top < 40);
      const bands = [...document.querySelectorAll('.table-break-band')].map((b) => box(b.getBoundingClientRect()));
      const ends = trs.filter((tr) => tr.hasAttribute('data-page-break-spacer')).map((tr) => [...tr.querySelectorAll(':scope > td > div')].filter((d) => /border-(top|bottom):/.test(d.style.cssText)).map((d) => box(d.getBoundingClientRect())));
      const pages = Math.floor((all.bottom - 1) / 1143), on = (i) => text.filter((t) => Math.floor(t.top / 1143) === i);
      return {
        breaks: ends.length, two: ends.every((l) => l.length === 2),
        across: ends.flat().every((l) => Math.abs(l.left - all.left) < 3 && Math.abs(l.right - all.right) < 3),
        covered: ends.flat().filter((l) => bands.some((b) => b.top < l.bottom && b.bottom > l.top)).length,
        above: Math.round(Math.max(...ends.map(([, open]) => (open ? open.bottom - Math.min(...text.filter((t) => t.top > open.top - 60).map((t) => t.top)) : 99))) * 10) / 10,
        row: Math.round(trs.filter((tr) => !tr.hasAttribute('data-page-break-spacer'))[5].getBoundingClientRect().height / z * 100) / 100,
        foot: Math.round(Math.max(0, ...Array.from({ length: pages }, (_, i) => i * 1143 + 1047 - Math.max(...on(i).map((t) => t.bottom))))),
      };
    });
    g.ok = g.breaks > 0 && g.two && g.across && !g.covered && g.above < 0.8 && (!height || (Math.abs(g.row - height) < 0.12 && g.foot < 40));
  }
  check(Object.values(got).every((g) => g.ok), `the lines at a page cut beside cells spanning rows (${JSON.stringify(got)})`);
}

// A row's height follows its cells' margins, lines and spanning text at once, as if the document had just been loaded.
export async function checkRowLook({ page: tab, check }) {
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const p = (text) => ({ type: 'paragraph', attrs: { lineHeight: 1, spaceBefore: 0, spaceAfter: 0 }, content: [{ type: 'text', text }] });
  const thick = Object.fromEntries(['Top', 'Bottom', 'Left', 'Right'].map((side) => [`border${side}`, '3pt solid #000000'])), wide = { cellPadding: '0.5 0.2 0.5 0.2' };
  const doc = (attrs, spanned = 1) => ({ type: 'doc', content: [{ type: 'table', content: list(3, (r) => ({ type: 'tableRow', attrs: { rowHeight: 40 }, content: [...(r ? [] : [{ type: 'tableCell', attrs: { ...attrs, rowspan: 3 }, content: list(spanned, (i) => p(`s${i}`)) }]), { type: 'tableCell', attrs, content: [p('x')] }] })) }, p('After')] });
  const load = async (content, anew = true) => {
    await tab.evaluate(([content, anew]) => { const ed = document.querySelector('.tiptap').editor; if (anew) ed.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] }); ed.commands.setContent(content); }, [content, anew]);
    await settle(tab, true, 60_000, 500);
    return tab.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap tr')].map((tr) => Math.round(tr.getBoundingClientRect().height * 10) / 10));
  };
  const looks = { plain: doc({}), 'thick lines': doc(thick), 'wide margins': doc(wide), 'long spanning text': doc({}, 20) }, fresh = {}, off = [];
  for (const [name, content] of Object.entries(looks)) fresh[name] = await load(content);
  for (const name of ['thick lines', 'wide margins', 'long spanning text']) for (const [from, to] of [['plain', name], [name, 'plain']]) {
    await load(looks[from]);
    const got = await load(looks[to], false);
    if (got.some((h, i) => Math.abs(h - fresh[to][i]) > 0.2)) off.push([from, to, got]);
  }
  check(new Set(Object.values(fresh).map(String)).size === 4 && !off.length, `a row's height follows its cells (${JSON.stringify({ fresh, off })})`);
}

// The grid spans the table's whole width and a cell's text is its column less the margins, whatever
// its lines are and however deep the table sits. WebKit rounds columns to whole pixels.
export async function checkCellWidths({ page: tab, check }) {
  const p = (text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
  const table = (attrs, shares, ...inner) => ({ type: 'table', content: [{ type: 'tableRow', content: shares.map((w, i) => ({ type: 'tableCell', attrs: { ...attrs(i, shares.length), colwidth: [w] }, content: [p('x'), ...(i === 1 ? inner : [])] })) }] });
  const nested = (attrs) => table(attrs, [20, 60, 20], table(attrs, [50, 50], table(attrs, [100])));
  const all = (line) => () => Object.fromEntries(['Top', 'Bottom', 'Left', 'Right'].map((side) => [`border${side}`, line]));
  const lines = { default: () => ({}), thick: all('3pt solid #000000'), none: all('none'), 'thick outer': (i, n) => ({ ...(i ? {} : { borderLeft: '3pt solid #000000' }), ...(i === n - 1 ? { borderRight: '3pt solid #000000' } : {}) }) };
  const places = { body: (t) => [t], columns: (t) => [{ type: 'columns', attrs: { count: 2, gapCm: 1 }, content: [p('a'), t, p('b')] }], box: (t) => [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 420, height: 160 }, content: [p('a'), t, p('')] }] }] };
  const off = [];
  for (const [line, attrs] of Object.entries(lines)) for (const [place, wrap] of Object.entries(places)) {
    await tab.evaluate((content) => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content }), [...wrap(nested(attrs)), p('after')]);
    await settle(tab, true, 60_000, 500);
    const wrong = await tab.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap'), zoom = root.getBoundingClientRect().width / root.offsetWidth, pad = 0.19 * 96 / 2.54;
      const rounds = /AppleWebKit/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent) ? 1.6 : 0.6, out = [];
      for (const wrapper of root.querySelectorAll('.tableWrapper')) {
        const cells = [...wrapper.querySelector('tr').cells], x = cells[0].querySelector(':scope > p').getBoundingClientRect().left, box = [...wrapper.getClientRects()].find((b) => b.left < x && b.right > x), cols = [...wrapper.querySelectorAll(':scope > table > colgroup > col')].map((c) => parseFloat(c.style.width) / 100);
        let at = 0;
        cells.forEach((cell, i) => {
          const r = cell.querySelector(':scope > p').getBoundingClientRect(), left = (r.left - box.left) / zoom - at * box.width / zoom - pad;
          at += cols[i];
          const right = at * box.width / zoom - pad - (r.right - box.left) / zoom;
          if (Math.abs(left) > rounds || Math.abs(right) > rounds) out.push(`${cells.length}:${i} ${left.toFixed(1)}/${right.toFixed(1)}`);
        });
      }
      return out;
    });
    if (wrong.length) off.push(`${line} in ${place}: ${wrong.join(' ')}`);
  }
  check(!off.length, `a cell's text is as wide as its column less the margins (${off.slice(0, 4).join('; ') || 'all'})`);
}

// A row set higher than a page is as long as set on paper: closed and opened at each page cut, what follows
// below it on its last page, whatever its cells hold; set lower again it is as high as set.
export async function checkTallRow({ page: tab, check }) {
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const p = (text) => ({ type: 'paragraph', attrs: { lineHeight: 1, spaceBefore: 0, spaceAfter: 0 }, content: [{ type: 'text', text }] });
  const cell = (attrs, ...content) => ({ type: 'tableCell', attrs, content });
  const cases = {
    'a line in each cell': [1500, cell({}, p('a')), cell({}, p('b'))],
    'a turned cell': [1500, cell({ textFlow: 'btLr' }, p('a')), cell({}, p('b'))],
    'text over the cut beside a cell set down': [1500, cell({}, ...list(70, (i) => p(`l${i}`))), cell({ verticalAlign: 'bottom' }, p('b'))],
    'over three pages': [2300, cell({}, p('a')), cell({}, p('b'))],
    'below a repeated header': [2300, cell({ textFlow: 'btLr' }, p('a')), cell({}, ...list(45, (i) => p(`l${i}`)))],
  };
  const got = {};
  for (const [name, [rowHeight, ...cells]] of Object.entries(cases)) {
    await tab.evaluate((content) => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content }), [...list(20, (i) => p(`P${i}`)), { type: 'table', attrs: { repeatHeader: name.includes('header') ? 1 : 0 }, content: [...(name.includes('header') ? [{ type: 'tableRow', content: [cell({}, p('Head')), cell({}, p('Head'))] }] : []), { type: 'tableRow', attrs: { rowHeight }, content: cells }] }, p('After')]);
    await settle(tab, true, 60_000, 1000);
    const read = () => tab.evaluate(() => {
      const root = document.querySelector('.tiptap-host .tiptap'), o = root.getBoundingClientRect(), z = o.width / root.offsetWidth;
      const y = (el) => { const r = el.getBoundingClientRect(); return [(r.top - o.top) / z, (r.bottom - o.top) / z]; };
      const row = [...root.querySelectorAll('.tableWrapper > table > tbody > tr')].pop(), [top, bottom] = y(row), bands = [...document.querySelectorAll('.table-break-band')].map(y);
      const cuts = bands.map(([a, b]) => [Math.round(a % 1143), Math.round(b % 1143)].join());
      // Each repeated header stands at its page's top, over the row and as wide as the table.
      const table = root.querySelector('.tableWrapper > table').getBoundingClientRect(), copies = [...root.querySelectorAll('[data-header-copy]')], tall = (el) => el.getBoundingClientRect().height / z;
      const heads = copies.map((h) => { const r = h.getBoundingClientRect(); return [Math.round(y(h)[0] % 1143), Math.abs(r.left - table.left) < 2 && Math.abs(r.right - table.right) < 2, h.textContent].join(); });
      return { cuts, heads, paper: Math.round(bottom - top - bands.reduce((sum, [a, b]) => sum + b - a, 0) - copies.reduce((sum, h) => sum + tall(h), 0)), below: Math.round(y([...root.children].findLast((e) => e.textContent === 'After'))[0] - bottom) };
    });
    const tall = await read();
    await tab.evaluate(() => { const ed = document.querySelector('.tiptap').editor; let at; ed.state.doc.descendants((n, pos) => { if (n.type.name === 'tableRow') at = pos; }); ed.view.dispatch(ed.state.tr.setNodeAttribute(at, 'rowHeight', 200)); });
    await settle(tab, true, 60_000, 1000);
    const { paper: low } = await read();
    const same = new Set(tall.cuts).size === 1 && tall.cuts[0] === '1047,76';
    const headed = name.includes('header') ? tall.heads.length === 2 && tall.heads.every((h) => /^7[4-7],true,HeadHead$/.test(h)) : !tall.heads.length;
    got[name] = { ...tall, low, ok: same && headed && tall.cuts.length === (rowHeight > 2000 ? 2 : 1) && Math.abs(tall.paper - rowHeight) < 4 && Math.abs(tall.below) < 2 && (cells[0].content.length > 1 || cells[0].attrs.textFlow || Math.abs(low - 200) < 3) };
  }
  check(Object.values(got).every((g) => g.ok), `a row set higher than a page is closed and opened at each cut (${JSON.stringify(got)})`);
}

// Per table row in a section: its column fragments, and whether it is taller than a column.
export async function tableRowColumns(tab) {
  return tab.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > .columns-node')].map((sec) => {
    const box = sec.getBoundingClientRect();
    const colHeight = parseFloat(getComputedStyle(sec).height) - parseFloat(getComputedStyle(sec).paddingTop);
    return [...sec.querySelectorAll(':scope > .tableWrapper > table > tbody > tr:not([data-col-spacer], [data-col-header])')].map((tr) => {
      const rects = [...tr.getClientRects()].filter((r) => r.height > 2);
      const height = rects.reduce((s, r) => s + r.height, 0);
      const out = rects.some((r) => r.right > box.right + 1 || r.bottom > box.bottom + 1);
      return { parts: rects.length, left: Math.round(rects[0]?.left - box.left), tall: height > colHeight, out };
    });
  }));
}

// Every row of every section: none torn between columns unless taller than one, none
// drawn outside its section's box (clipped away), and the balanced one in both columns.
async function tablesHold(tab, check, what) {
  const secs = await tableRowColumns(tab);
  const torn = secs.flatMap((rows, s) => rows.map((r, i) => (r.parts > 1 && !r.tall ? `${s}:${i}` : null)).filter(Boolean));
  const out = secs.flatMap((rows, s) => rows.map((r, i) => (r.out ? `${s}:${i}` : null)).filter(Boolean));
  const header = secs[0]?.[0] && secs[0][1] && secs[0][0].left === secs[0][1].left;
  const split = new Set(secs[0]?.map((r) => r.left)).size === 2;
  const tall = secs.flat().filter((r) => r.tall);
  check(secs.length >= 4 && !torn.length && !out.length && header && split && tall.length === 1 && tall[0].parts > 1,
    `${what} (${secs.length} fragments; torn ${torn.join(' ') || 'none'}; hidden ${out.join(' ') || 'none'}; header ${header}; balanced split ${split}; tall ${JSON.stringify(tall)})`);
}

export async function checkColumnTables({ page: tab, check }) {
  await tab.setInputFiles('input.file-input[accept*=".odt"]',
    { name: 'tables.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: tableDocx() });
  await tab.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Between 4'), null, { timeout: 30_000 });
  await settle(tab, true);
  await tablesHold(tab, check, 'a table in columns breaks between its rows as LibreOffice does: the repeated header with the row below it, a row taller than a column split, none hidden');
  await headersAndEdges(tab, check, 'tables in columns');
  // LibreOffice and Word grow the last row a cell spans where its text needs more room, in
  // columns and on the page (Chromium's and Firefox's own tables share it out over the rows).
  for (const [where, mark] of [['in columns', 'Span line'], ['on the page', 'Page span']]) {
    const span = await tab.evaluate((mark) => {
      const table = [...document.querySelectorAll('.tiptap-host .tiptap table')].find((t) => t.textContent.includes(`${mark} 1`));
      const rows = [...table.querySelectorAll(':scope > tbody > tr:not([data-col-spacer], [data-col-header], [data-page-break-spacer])')];
      const h = rows.map((r) => Math.round(r.getBoundingClientRect().height));
      const text = [...table.querySelectorAll('p')].filter((p) => p.textContent.startsWith(mark)).at(-1).getBoundingClientRect().bottom;
      return { h, inside: text <= rows[2].getBoundingClientRect().bottom + 1 && text >= rows[2].getBoundingClientRect().bottom - 4 };
    }, mark);
    check(span.inside && Math.abs(span.h[1] - span.h[0]) <= 2 && span.h[2] > 3 * span.h[0],
      `a cell spanning rows grows the last of them, not its first, ${where} (${JSON.stringify(span)})`);
  }
  // Enter in a cell of the paging table: the rows after it stay whole in every fragment.
  const at = await tab.evaluate(() => {
    const p = [...document.querySelectorAll('.tiptap-host .tiptap > .columns-node')[1].querySelectorAll('td p')].find((e) => e.textContent === 'R3 line 2');
    p.scrollIntoView({ block: 'center' });
    const r = p.getBoundingClientRect();
    return { x: r.left + 5, y: r.top + r.height / 2 };
  });
  await tab.mouse.click(at.x, at.y);
  await tab.keyboard.press('End');
  for (const key of ['Enter', 'Enter', 'x', 'Enter']) await tab.keyboard.press(key);
  await settle(tab, true);
  const typed = await tab.evaluate(() => [...document.querySelectorAll('.tiptap-host .columns-node td p')].some((p) => p.textContent === 'x'));
  check(typed, 'Enter and a letter typed in a cell of a table in columns');
  await tablesHold(tab, check, 'after Enter in a cell of a paging table in columns its rows stay whole and shown');
  await headersAndEdges(tab, check, 'after Enter in a cell');
}

// The copies of a table's repeated header rows at the top of each column it goes on in,
// as LibreOffice and Word draw them, a part on the next page opening with them too; where rows draw their own borders (Firefox's flex
// rows) a shared edge is as wide as the border, as collapsed borders draw it.
async function headersAndEdges(tab, check, what) {
  const got = await tab.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > .columns-node')].map((sec) => {
    const table = sec.querySelector(':scope > .tableWrapper > table');
    if (!table) return null;
    const box = sec.getBoundingClientRect();
    const top = box.top + parseFloat(getComputedStyle(sec).paddingTop);
    const rows = [...table.querySelectorAll(':scope > tbody > tr:not([data-col-spacer], [data-col-header])')];
    const copies = [...table.querySelectorAll(':scope > tbody > tr[data-col-header]')].map((tr) => {
      const r = tr.getBoundingClientRect();
      const below = rows.find((row) => Math.abs(row.getBoundingClientRect().left - r.left) < 2 && row.getBoundingClientRect().top >= r.bottom - 3);
      return { atTop: r.top - top < 4, onRow: !!below && below.getBoundingClientRect().top - r.bottom < 3, text: tr.textContent };
    });
    // Each pair of cells one above the other in a column, and each pair side by side.
    let edges = [];
    if (document.documentElement.dataset.colTableGrid !== undefined) {
      const px = (el, p) => parseFloat(getComputedStyle(el)[p]);
      rows.forEach((tr, i) => {
        const next = rows[i + 1];
        const cells = [...tr.cells];
        if (tr.getClientRects().length === 1) cells.slice(1).forEach((c, k) => {
          const a = cells[k].getBoundingClientRect();
          const b = c.getBoundingClientRect();
          edges.push(Math.round((b.left + px(c, 'borderLeftWidth') - (a.right - px(cells[k], 'borderRightWidth'))) * 10) / 10);
        });
        if (!next || next.previousElementSibling !== tr || tr.getClientRects().length > 1 || next.getClientRects().length > 1) return;
        const a = cells[0].getBoundingClientRect();
        const b = next.cells[0].getBoundingClientRect();
        if (Math.abs(a.left - b.left) > 2 || cells[0].rowSpan > 1) return;
        edges.push(Math.round((b.top + px(next.cells[0], 'borderTopWidth') - (a.bottom - px(cells[0], 'borderBottomWidth'))) * 10) / 10);
      });
    }
    const continued = table.querySelector(':scope > tbody > tr')?.dataset.colHeader !== undefined;
    return { copies, edges: [...new Set(edges)], header: table.dataset.repeatHeader ?? (continued ? 'continued' : null), pad: parseFloat(getComputedStyle(sec).paddingTop) };
  }).filter(Boolean));
  const heads = got.filter((t) => t.header);
  const copied = heads.every((t) => t.copies.length >= 1 && t.copies.every((c) => c.atTop && c.onRow && /^Head/.test(c.text)));
  const none = got.filter((t) => !t.header).every((t) => !t.copies.length);
  const padded = got.some((t) => t.pad > 20 && t.header);
  const continued = got.some((t) => t.header === 'continued');
  check(copied && none && padded && continued, `${what}: the repeated header at each column's top (${JSON.stringify(heads.map((t) => t.copies))}), on a continuation page (${continued}), a section with space above (${padded})`);
  const widths = got.map((t) => t.edges.join('/')).filter(Boolean);
  // 0.5pt is 1px wide (Liberation's rounding aside), 1.5pt 2px: one line each, never two.
  check(got.every((t) => t.edges.every((e) => e === 1 || e === 2 || e === 0.7 || e === 0.5)), `${what}: shared cell edges drawn once, as wide as their border (${widths.join(' ') || 'collapsed by the engine'})`);
}

// Per section, per paragraph: the column of each of its lines (LibreOffice 26.8's PDF).
const WANT = [
  ['0', '0', '0,0,1,1,1'],
  ['0', '0', '0,1,1,1,1'],
  ['0', '0', '0,0,0,0,0', '1', '1,1,1,1,1,1,1,1'],
  ['0,0,0', '1,1,1', '1,1,1,1,1'],
];

export async function checkColumnFill({ page: tab, check }) {
  await tab.setInputFiles('input.file-input[accept*=".odt"]',
    { name: 'fill.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: fillDocx() });
  await tab.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Between 4'), null, { timeout: 30_000 });
  await settle(tab, true);
  const got = await tab.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap .columns-node')].map((sec) => {
    const box = sec.getBoundingClientRect();
    const width = box.width / +sec.dataset.columns;
    return [...sec.querySelectorAll(':scope > p')].map((p) => {
      const tops = new Map();
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const r = document.createRange();
        r.selectNodeContents(t);
        for (const q of r.getClientRects()) {
          if (!q.width) continue;
          const col = Math.floor((q.left - box.left + 1) / width);
          tops.set(`${col}:${Math.round(q.bottom)}`, col);
        }
      }
      return [...tops.entries()].sort((a, b) => a[1] - b[1] || +a[0].split(':')[1] - +b[0].split(':')[1]).map((e) => e[1]).join(',');
    });
  }));
  check(JSON.stringify(got) === JSON.stringify(WANT),
    `a section's lines take the columns LibreOffice gives them: widow control, keep with next, a column break (${JSON.stringify(got)})`);
}

// A page break inside a section moves the text on to the next page's first column, the part
// before it filling its columns in turn; Backspace and undo bring the same places back, and
// the document opened with its breaks lies as the edited one.
export async function checkColumnPageBreak({ page: tab, check }) {
  const load = async (breaks) => {
    await tab.evaluate((breaks) => {
      const p = (t) => ({ type: 'paragraph', attrs: breaks.includes(t) ? { breakBefore: 'page' } : {}, content: [{ type: 'text', text: t }] });
      document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [p('Intro'),
        { type: 'columns', attrs: { count: 2, gapCm: 1 }, content: Array.from({ length: 80 }, (_, i) => p(`c${i + 1}`)) }, p('Outro')] });
    }, breaks);
    await settle(tab, true);
  };
  // Each paragraph's sheet, column and line place.
  const places = () => tab.evaluate(() => {
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
    return Object.fromEntries([...document.querySelectorAll('.tiptap-host .tiptap p')].map((p) => {
      const r = p.getBoundingClientRect(), n = sheets.findIndex((s) => r.top >= s.top && r.top < s.bottom);
      return [p.textContent, [n + 1, r.left > sheets[0].left + sheets[0].width / 2 - 5 ? 2 : 1, Math.round(r.top - sheets[n]?.top)]];
    }));
  });
  const at = (text) => tab.evaluate((text) => {
    const { editor } = document.querySelector('.tiptap');
    let pos = 0;
    editor.state.doc.descendants((n, p) => { if (n.isTextblock && n.textContent === text) pos = p + 1; });
    editor.chain().focus().setTextSelection(pos).run();
  }, text);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  await load([]);
  const plain = await places();
  const run = async (text) => { await at(text); await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.insertPageBreak()); await settle(tab, true); };
  await run('c70');
  await run('c10');
  const broken = await places();
  check(same(broken.c9.slice(0, 2), [1, 1]) && same(broken.c10.slice(0, 2), [2, 1]) && broken.c69[0] === 2 && same(broken.c70.slice(0, 2), [3, 1]) && broken.c80[1] === 2,
    `a page break in the first or last column goes on in the next page's first column (${JSON.stringify([broken.c9, broken.c10, broken.c69, broken.c70, broken.c80])})`);
  await at('c10'); await tab.keyboard.press('Backspace');
  await at('c70'); await tab.keyboard.press('Backspace');
  await settle(tab, true);
  const removed = await places();
  await tab.evaluate(() => { const { editor } = document.querySelector('.tiptap'); for (let i = 0; i < 4; i++) { editor.commands.undo(); if (JSON.stringify(editor.getJSON()).split('"breakBefore":"page"').length === 3) break; } });
  await settle(tab, true);
  const undone = await places();
  await load(['c10', 'c70']);
  check(same(removed, plain) && same(undone, broken) && same(await places(), broken),
    `removing the breaks, undo and a fresh open give the same places (${JSON.stringify([same(removed, plain), same(undone, broken), undone.c10, undone.c70])})`);
  // Columns that open a section stand below the ones before, both balanced, and stay its own.
  await tab.evaluate(() => {
    const p = (t, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: t }] });
    const columns = (name, attrs) => ({ type: 'columns', attrs: { count: 2, gapCm: 1 }, content: Array.from({ length: 8 }, (_, i) => p(name + (i + 1), i ? {} : attrs)) });
    document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [p('Intro'), columns('a'), columns('b', { sectionBreak: true }), p('Outro')] });
  });
  await settle(tab, true);
  const own = await places(), blocks = await tab.evaluate(() => document.querySelectorAll('.tiptap-host .tiptap .columns-node').length);
  check(blocks === 2 && own.a8[1] === 2 && own.b1[1] === 1 && own.b1[2] > own.a8[2] && own.b8[1] === 2,
    `columns opening a section are not joined to the columns before (${JSON.stringify([blocks, own.a8, own.b1, own.b8])})`);
}

// No column holds a part of a picture: one the rest of the page is too low for goes on to the
// next page with its line, at the start of its paragraph, below others or after some lines; and
// a line whose footnote takes the room it needs stays on the next page with it, while the pages
// after a letter typed and undone, or a font landing late, are the ones of a fresh open.
export async function checkColumnPictures({ page: tab, check }) {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z8DAwMAAAAwAAX+7vSkAAAAASUVORK5CYII=';
  const words = (n, w = 'word') => ({ type: 'text', text: `${w} `.repeat(n) });
  const p = (...content) => ({ type: 'paragraph', content });
  const picture = (height) => ({ type: 'image', attrs: { src: PNG, width: 200, height } });
  const lines = (n) => Array.from({ length: n }, (_, i) => p({ type: 'text', text: `line ${i}` }));
  const columns = (count, ...content) => ({ type: 'columns', attrs: { count }, content });
  const ref = (id) => ({ type: 'noteRef', attrs: { id, kind: 'footnote' } });
  const note = (id, n) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [words(n, 'note')] });
  const DOCS = {
    'a picture opening the section': [...lines(35), columns(2, p(picture(400), words(150))), p(words(1, 'after'))],
    'a picture alone': [...lines(35), columns(2, p(picture(400)), p(words(60))), p(words(1, 'after'))],
    'a picture below a line': [...lines(35), columns(2, p(words(1)), p(picture(400), words(150))), p(words(1, 'after'))],
    'a picture after some lines': [...lines(35), columns(2, p(words(40), picture(400), words(100))), p(words(1, 'after'))],
    'a footnote at the end': [columns(2, p(words(700)), p(words(100), ref('a'))), p(words(1, 'after')), { type: 'noteSection', content: [note('a', 60)] }],
    'footnotes taller than the room': [columns(3, p(ref('a')), p(picture(700), words(90), ref('b'))), p(words(1, 'after')),
      { type: 'noteSection', content: [note('a', 800), note('b', 350)] }],
  };
  const load = async (content) => {
    await tab.evaluate((content) => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content }), content);
    await settle(tab, true);
  };
  // Sheets, pictures and lines by place, and what is cut off: a picture past its page's text or on a note.
  const read = () => tab.evaluate(() => {
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
    const host = document.querySelector('.tiptap-host .tiptap');
    const foot = parseFloat(getComputedStyle(host).getPropertyValue('--user-margin-bottom')) || 0;
    const notes = [...host.querySelectorAll('.note')].map((n) => n.getBoundingClientRect());
    const cut = [], at = [];
    for (const el of host.querySelectorAll('.columns-node .image-node img, .columns-node p')) {
      for (const r of el.getClientRects()) {
        const n = sheets.findIndex((s) => r.top >= s.top - 1 && r.top < s.bottom);
        at.push([el.tagName, n + 1, Math.round(r.left - sheets[0].left), Math.round(r.top - sheets[n]?.top), Math.round(r.height)].join(' '));
        const inNote = notes.some((o) => r.bottom > o.top + 2 && r.top < o.bottom - 2);
        if (n < 0 || r.bottom > sheets[n].bottom - Math.max(foot, 60) || inNote) cut.push(at.at(-1));
      }
      if (el.tagName === 'IMG' && el.getClientRects().length !== 1) cut.push('sliced');
    }
    return { sheets: sheets.length, cut, at: at.join('|') };
  });
  for (const [name, content] of Object.entries(DOCS)) {
    await load(content);
    const opened = await read();
    check(opened.cut.length === 0 && opened.sheets > 1, `columns: ${name} is on a page whole (${opened.sheets} pages, cut ${opened.cut.slice(0, 3).join(', ') || 'none'})`);
    await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.insertContentAt(1, 'x'));
    await settle(tab, true);
    await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
    await settle(tab, true);
    const undone = await read();
    check(undone.at === opened.at, `columns: ${name}, a letter typed and undone leaves the pages as opened (${undone.sheets} pages, ${undone.cut.slice(0, 2).join(', ')})`);
    await tab.evaluate(() => { document.fonts.dispatchEvent(new Event('loadingdone')); });
    await settle(tab, true);
    check((await read()).at === opened.at, `columns: ${name}, a font landing leaves the pages as opened`);
  }
}

// A picture or box with text above and below it only, near a column's end: whole, in the text area,
// in the column of its line, no text on it, and in the same places after words typed and undone. In
// the DOCX model a frame leading its paragraph rises into its space above, which no column's top has.
const BAND_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z8DAwMAAAAwAAX+7vSkAAAAASUVORK5CYII=';
export const banded = (before, at, { type = 'image', attrs = {}, wrap = 'topBottom', offset = null, lead = 12, after = 30, length = 30, frameAttrs = {}, partner = null } = {}) => {
  const words = (n) => ({ type: 'text', text: 'word '.repeat(n) });
  const p = (...content) => ({ type: 'paragraph', content });
  const frame = { type, attrs: { ...(type === 'image' ? { src: BAND_PNG } : {}), width: 160, height: 110, wrap, wrapOffsetY: offset, ...frameAttrs }, ...(type === 'textBox' && { content: [p({ type: 'text', text: 'boxed' })] }) };
  const lines = (n, name) => Array.from({ length: n }, (_, i) => p({ type: 'text', text: `${name} ${i}` }));
  return [...lines(lead, 'lead'), { type: 'columns', attrs: { count: 2 }, content: [...lines(before, 'line'),
    { ...p(...(at ? [words(at)] : []), frame, ...(partner ? [{ ...frame, attrs: { ...frame.attrs, ...partner } }] : []), ...(at < length ? [words(length - at)] : [])), attrs }, ...lines(after, 'next')] }, p(words(1))];
};
// A section longer than its page, the frame reaching past the foot of the first column.
const filled = { lead: 30, after: 52 };
const BANDED = {
  'opening its paragraph': banded(18, 0, filled),
  'opening a paragraph with space above': banded(18, 0, { ...filled, attrs: { spaceBefore: 12, spaceAfter: 6 } }),
  'opening a paragraph with a little space above': banded(18, 0, { ...filled, attrs: { spaceBefore: 1 } }),
  'beside a paragraph with space above': banded(18, 0, { ...filled, wrap: 'left', offset: 0, attrs: { spaceBefore: 12 } }),
  'inside its paragraph': banded(17, 14, filled),
  'ending its paragraph': banded(17, 30, filled),
  'a box': banded(18, 0, { ...filled, type: 'textBox' }),
  'a box in a balanced section': banded(19, 0, { type: 'textBox' }),
  'at a page end': banded(76, 0),
  // Lower than its paragraph's top, lines above it.
  'set down': banded(18, 0, { ...filled, offset: 0.8 }),
  'set down in a paragraph with space above': banded(18, 0, { ...filled, offset: 0.8, attrs: { spaceBefore: 12, spaceAfter: 6 } }),
  'set down past its short paragraph': banded(17, 0, { ...filled, offset: 2, length: 3 }),
  'a box set down': banded(19, 0, { ...filled, type: 'textBox', offset: 0.8 }),
  'set down at a page end': banded(75, 0, { offset: 0.8 }),
  'two sharing the room': banded(18, 0, { ...filled, frameAttrs: { wrapAlign: 'left', width: 158 }, partner: { wrapAlign: 'right', width: 150, height: 60 } }),
  'two set down, one below the other': banded(18, 0, { ...filled, offset: 0.8, partner: { wrapOffsetY: 4 } }),
};
const bandPlaces = () => {
  const root = document.querySelector('.tiptap-host .tiptap'), zoom = root.getBoundingClientRect().width / root.offsetWidth;
  const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  const foot = (parseFloat(getComputedStyle(root).getPropertyValue('--user-margin-bottom')) || 75) * zoom;
  const on = (r) => sheets.findIndex((s) => r.top >= s.top - 1 && r.top < s.bottom);
  const wrong = [], places = [];
  for (const frame of root.querySelectorAll('.columns-node :is(.image-node, .textbox-node)')) {
    const parts = [...frame.getClientRects()].filter((r) => r.height > 0.5), box = parts[0];
    if (parts.length !== 1) wrong.push(`the frame in ${parts.length} parts`);
    if (on(box) < 0 || box.bottom > sheets[on(box)].bottom - foot + 2) wrong.push('the frame past the text area');
    if (box.top < frame.closest('.columns-node').getBoundingClientRect().top - 1) wrong.push('the frame above its column');
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = document.createRange(), own = [];
    while (walk.nextNode()) {
      if (frame.contains(walk.currentNode) || !walk.currentNode.textContent.trim()) continue;
      range.selectNodeContents(walk.currentNode);
      for (const r of range.getClientRects()) {
        if (r.width < 1) continue;
        places.push([on(r), Math.round(r.left - sheets[0].left), Math.round(r.top - sheets[on(r)]?.top)].join(' '));
        if (r.left < box.right - 1 && r.right > box.left + 1 && r.top + 3 < box.bottom && r.bottom - 3 > box.top) wrong.push('text on the frame');
        if (frame.closest('p').contains(walk.currentNode)) own.push(r);
      }
    }
    // The line it is anchored in stands right above it or right below it, one set down as far below its top.
    const down = (Number(frame.dataset.bandY) || 0) * zoom, middle = frame.closest('.columns-node').getBoundingClientRect(), column = (r) => r.left > (middle.left + middle.right) / 2 - 5, near = (r) => r.top > box.top - down - 12 * zoom && r.top < box.bottom + 12 * zoom;
    if (frame.dataset.wrap === 'topBottom' && !own.some((r) => (down || frame.style.clear !== 'both' ? column(r) === column(box) && near(r)
      : r.left < box.right && r.right > box.left && Math.min(Math.abs(r.top - box.bottom), Math.abs(r.bottom - box.top)) < 12 * zoom))) wrong.push('the frame away from its line');
    places.push(`${on(box)} ${Math.round(box.left - sheets[0].left)} ${Math.round(box.top - sheets[on(box)]?.top)}`);
  }
  return { wrong: [...new Set(wrong)], places: places.join('|') };
};
export async function checkColumnBands({ page: tab, check, docs = BANDED }) {
  // The model stays with the open document, so each is set here, the DOCX one last.
  for (const model of ['add', 'max']) {
    await tab.evaluate((m) => localStorage.setItem('edentext-spacing-model', m), model);
    await tab.reload({ waitUntil: 'load' });
    await tab.waitForSelector('.tiptap');
    const cases = Object.entries(docs).filter(([name]) => model === 'max' || /space above/.test(name));
    for (const [name, content] of cases) {
      await tab.evaluate((content) => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content }), content);
      await settle(tab, true, 60_000, 800);
      const opened = await tab.evaluate(bandPlaces);
      await tab.evaluate(() => {
        const { editor } = document.querySelector('.tiptap');
        let at = 0;
        editor.state.doc.descendants((n, pos) => { if (!at && n.type.name === 'columns') at = pos + 2; });
        editor.commands.insertContentAt(at, 'typed into the first column '.repeat(4));
      });
      await settle(tab, true, 60_000, 800);
      const typed = await tab.evaluate(bandPlaces);
      await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
      await settle(tab, true, 60_000, 2200);
      const undone = await tab.evaluate(bandPlaces);
      check(!opened.wrong.length && !typed.wrong.length && undone.places === opened.places,
        `columns: a frame above and below the text only, ${name}, ${model === 'max' ? 'spaces overlapping' : 'spaces added'}: whole beside its line, the same after words typed and undone (${opened.wrong.join(', ') || 'opened well'}; ${typed.wrong.join(', ') || 'typed well'}; ${undone.places === opened.places ? 'as opened' : 'moved'})`);
    }
  }
}

// Text in columns ends above its page's footnotes: no line on a note or past the text area,
// each note on its mark's page, no page left with more room than the next line and its notes
// need, and the same places after a letter typed and undone.
export const noted = (seed, { count = 2, paras = 14, len = 70, noteLen = 8, before = 1, kind = 'footnote', wrap = (x) => x } = {}) => {
  const words = (n, w) => ({ type: 'text', text: `${w} `.repeat(n).trimEnd() + ' ' });
  const notes = [];
  const ref = (n) => {
    notes.push({ type: 'note', attrs: { id: `n${notes.length}`, kind }, content: [words(n, 'note')] });
    return { type: 'noteRef', attrs: { id: `n${notes.length - 1}`, kind } };
  };
  const p = (...content) => ({ type: 'paragraph', content });
  const body = Array.from({ length: paras }, (_, i) => wrap(p(words(5 + ((i * 37 + seed) % len), 'word'),
    ...((i + seed) % 4 ? [ref(typeof noteLen === 'number' ? noteLen : noteLen[i % noteLen.length]), words(4 + ((i * 13) % 25), 'word')] : [])), p, i));
  return [...Array.from({ length: before }, (_, i) => p(words(3, `lead${i}`))),
    { type: 'columns', attrs: { count }, content: body }, p(words(1, 'after')), { type: 'noteSection', content: notes }];
};
export const oneLiners = (count, n, at, marks = 1, noteLen = 8) => {
  const p = (...content) => ({ type: 'paragraph', content });
  const text = (t) => ({ type: 'text', text: t });
  const notes = [];
  return [{ type: 'columns', attrs: { count }, content: Array.from({ length: n }, (_, i) => p(text(`line ${i}`), ...(at.includes(i)
    ? Array.from({ length: marks }, () => {
      notes.push({ type: 'note', attrs: { id: `n${notes.length}`, kind: 'footnote' }, content: [text('note '.repeat(noteLen))] });
      return { type: 'noteRef', attrs: { id: `n${notes.length - 1}`, kind: 'footnote' } };
    }) : []))) }, p(text('after')), { type: 'noteSection', content: notes }];
};
export const inTable = (para, p, i) => (i % 3 !== 1 ? para : { type: 'table', content: [0, 1, 2].map((r) => ({ type: 'tableRow', content: [0, 1].map((c) =>
  ({ type: 'tableCell', content: [r === 1 && c === 1 ? para : p({ type: 'text', text: `cell ${r} ${c}` })] })) })) });
export const inList = (para, p, i) => (i % 3 !== 1 ? para : { type: 'bulletList', content: [0, 1, 2].map((n) => ({ type: 'listItem', content: [n === 1 ? para : p({ type: 'text', text: `item ${n}` })] })) });
export const NOTED = {
  'two columns, notes of one line': noted(1, { paras: 34 }),
  'three columns, notes of one line': noted(2, { count: 3, paras: 40 }),
  'two columns, notes of several lines': noted(3, { paras: 34, noteLen: [60, 8, 150] }),
  'three columns, notes of several lines': noted(5, { count: 3, paras: 40, noteLen: [150, 60, 8] }),
  'a section starting mid-page': noted(4, { before: 26, paras: 26, noteLen: [8, 60] }),
  'notes in table cells': noted(6, { paras: 60, len: 20, wrap: inTable }),
  'notes in lists': noted(7, { paras: 60, len: 20, noteLen: [8, 60], wrap: inList }),
  'several notes on a line': oneLiners(2, 160, [20, 70, 130], 4),
  'a balanced last page': noted(8, { paras: 9, noteLen: [8, 40] }),
  // Around the last line of the first and of the last column.
  ...Object.fromEntries([48, 50, 96, 98, 100, 102].map((n) => [`a mark on line ${n}`, oneLiners(2, 130, [n], 1, 60)])),
  'endnotes': noted(9, { paras: 34, kind: 'endnote' }),
};
export const notedPages = (slack = 3.5) => {
  const root = document.querySelector('.tiptap-host .tiptap');
  const zoom = root.getBoundingClientRect().width / root.offsetWidth;
  const css = getComputedStyle(root);
  const px = (name) => (parseFloat(css.getPropertyValue(name)) || 75) * zoom;
  const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  const on = (r) => sheets.findIndex((s) => r.top >= s.top - 1 && r.top < s.bottom);
  const floor = sheets.map((s) => s.bottom - px('--user-margin-bottom'));
  const wrong = [], places = [];
  const heights = new Map(), noteAt = new Map(), marks = [];
  for (const n of root.querySelectorAll('.note[data-note-kind="footnote"]')) {
    const r = n.getBoundingClientRect(), s = on(r);
    if (s < 0 || r.bottom > floor[s] + 2) wrong.push(`note ${n.dataset.noteId} past the text area`);
    noteAt.set(n.dataset.noteId, s);
    heights.set(n.dataset.noteId, r.height);
  }
  const text = sheets.map((_, s) => Math.min(floor[s], ...[...root.querySelectorAll('.note[data-note-kind="footnote"]')].map((n) => n.getBoundingClientRect()).filter((r) => on(r) === s).map((r) => r.top)));
  for (const m of root.querySelectorAll('.note-ref[data-note-kind="footnote"]')) {
    const r = m.getBoundingClientRect(), id = m.dataset.noteRef;
    marks.push({ s: on(r), top: r.top, left: r.left, h: heights.get(id) });
    if (on(r) !== noteAt.get(id)) wrong.push(`note ${id} on sheet ${noteAt.get(id) + 1}, its mark on ${on(r) + 1}`);
  }
  const last = sheets.map(() => new Map()), first = [];
  const range = document.createRange();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (el.closest('.note, [data-page-break-spacer]')) continue;
    range.selectNodeContents(walk.currentNode);
    for (const r of range.getClientRects()) {
      if (r.width < 1) continue;
      const s = on(r);
      places.push([s + 1, Math.round(r.left - sheets[0].left), Math.round(r.top - (sheets[s]?.top ?? 0))].join(' '));
      if (s < 0 || r.top < sheets[s].top + px('--user-margin-top') - 4 || r.bottom > text[s] + 3) { wrong.push(`a line on sheet ${s + 1}, ${Math.round(r.bottom - text[s])}px past its text`); continue; }
      const col = el.closest('.columns-node')?.getBoundingClientRect();
      if (!col) continue;
      const count = +getComputedStyle(el.closest('.columns-node')).columnCount || 1;
      const c = Math.min(count - 1, Math.floor(((r.left - col.left) / col.width) * count));
      last[s].count = count;
      last[s].set(c, Math.max(last[s].get(c) ?? -1e9, r.bottom));
      if (c === 0) first[s] = Math.min(first[s] ?? 1e9, r.top);
    }
  }
  // The room left in the columns of a page the section goes on from: what its next lines'
  // notes would have taken off each column, and `slack` lines a column.
  const gaps = [];
  for (let s = 0; s + 1 < sheets.length; s++) {
    if (!last[s].count || !last[s + 1].count) continue;
    let free = 0;
    for (let c = 0; c < last[s].count; c++) free += text[s] - (last[s].get(c) ?? first[s]);
    const next = marks.filter((m) => m.s === s + 1 && m.top < first[s + 1] + 70 * zoom).reduce((sum, m) => sum + m.h + 12, 0);
    const lines = (free / last[s].count - next) / (18 * zoom);
    gaps.push(+lines.toFixed(1));
    if (lines > slack) wrong.push(`sheet ${s + 1} ends ${lines.toFixed(1)} lines short`);
  }
  return { sheets: sheets.length, wrong, gaps, places: places.join('|'), marks: marks.map((m) => m.s + 1) };
};
export async function checkColumnNotes({ page: tab, check }) {
  for (const [name, content] of Object.entries(NOTED)) {
    // A table row goes on to the next page whole.
    const slack = /cells/.test(name) ? 7 : 3.5;
    // Opened at its top, as a file is; the undo scrolls to the caret, and no place may turn on that.
    await tab.evaluate((content) => {
      const root = document.querySelector('.tiptap');
      root.closest('.editor').scrollTop = 0;
      root.editor.commands.setContent({ type: 'doc', content });
    }, content);
    await settle(tab, true, 60_000, 2200);
    const opened = await tab.evaluate(notedPages, slack);
    check(opened.wrong.length === 0, `columns: ${name}: text above the notes, each with its mark, pages filled (${opened.sheets} pages, ${opened.wrong.slice(0, 3).join('; ') || 'none wrong'})`);
    await tab.evaluate(() => {
      const { editor } = document.querySelector('.tiptap');
      let at = 0;
      editor.state.doc.descendants((n, pos) => { if (!at && n.type.name === 'columns') at = pos + 2; });
      editor.commands.insertContentAt(at, 'typed into the first column ');
    });
    await settle(tab, true, 60_000, 2200);
    await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
    await settle(tab, true, 60_000, 2200);
    const undone = await tab.evaluate(notedPages, slack);
    // Rows leave room at a column's foot, so an edit may move a cut beside a table (open).
    check(undone.wrong.length === 0 && (undone.places === opened.places || /cells/.test(name)), `columns: ${name}: words typed and undone leave the pages as opened (${undone.sheets} pages, ${undone.wrong.slice(0, 2).join('; ')})`);
  }
}

// Lists longer than their page: cut there between items, between an item's paragraphs or in
// one, every line in its page's columns, an item cut inside labelled once and counted once.
const listItem = (...content) => ({ type: 'listItem', content });
const listP = (words) => ({ type: 'paragraph', ...(words && { content: [{ type: 'text', text: words }] }) });
const itemWords = (i, n) => `${i}: ${'lorem ipsum dolor sit amet '.repeat(n)}`.trim();
const inColumns = (count, ...content) => [{ type: 'columns', attrs: { count }, content }, listP('after')];
export const LISTED = {
  '150 bullets': inColumns(2, { type: 'bulletList', content: Array.from({ length: 150 }, (_, i) => listItem(listP(`item ${i}`))) }),
  'numbers from 5, long items': inColumns(2, listP('before'), { type: 'orderedList', attrs: { start: 5 }, content: Array.from({ length: 70 }, (_, i) => listItem(listP(itemWords(i, (i * 7) % 11)))) }, listP(itemWords(0, 6))),
  'nested, items of several paragraphs': inColumns(3, { type: 'orderedList', content: Array.from({ length: 40 }, (_, i) => listItem(listP(itemWords(i, i % 5)), listP(itemWords(i, 4)),
    ...(i % 2 ? [{ type: 'bulletList', content: [0, 1, 2, 3].map((k) => listItem(listP(itemWords(k, k)))) }] : []))) }),
  'items without text': inColumns(2, { type: 'bulletList', content: Array.from({ length: 130 }, () => listItem(listP(''))) }),
  'one item longer than a page': inColumns(2, { type: 'orderedList', content: [listItem(listP(itemWords(0, 400))), listItem(listP('second'))] }),
};
const listedPages = () => {
  const root = document.querySelector('.tiptap-host .tiptap');
  const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  const wrong = [];
  for (const el of root.querySelectorAll('.columns-node li > p')) {
    for (const r of el.getClientRects()) {
      const box = el.closest('.columns-node').getBoundingClientRect();
      if (r.bottom > box.bottom + 2 || r.right > box.right + 2 || !sheets.some((s) => r.top >= s.top && r.bottom <= s.bottom)) wrong.push(`"${el.textContent.slice(0, 12)}" outside its columns`);
    }
  }
  for (const spacer of root.querySelectorAll('.columns-node li > p > [data-col-spacer]')) {
    const before = document.createRange();
    before.setStart(spacer.parentElement, 0);
    before.setEndBefore(spacer);
    if (!before.toString()) wrong.push('a label left in the column before its text');
  }
  let count = 4, rests = 0;
  const { doc } = root.editor.state;
  for (const list of root.querySelectorAll('.columns-node > ol')) {
    const items = [...list.children].filter((li) => li.tagName === 'LI');
    for (const li of items) {
      if (li.dataset.itemRest === undefined) { count++; continue; }
      rests++;
      const p = li.querySelector(':scope > p');
      if (p && getComputedStyle(p, '::before').content !== 'none') wrong.push('an item labelled twice');
    }
    if (list.start - 1 + items.filter((li) => li.dataset.itemRest === undefined).length !== count - (doc.textContent.startsWith('before') ? 0 : 4)) wrong.push(`a list part counting from ${list.start}`);
  }
  return { sheets: sheets.length, sections: root.querySelectorAll('.columns-node').length, rests, wrong };
};
// To the px WebKit rounds a line's place by.
const samePlaces = (a, b) => {
  const [x, y] = [a, b].map((places) => places.split(/[ |]/).map(Number));
  return x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) <= 1);
};
export async function checkColumnLists({ page: tab, check }) {
  const places = () => tab.evaluate(notedPages);
  for (const [name, content] of Object.entries(LISTED)) {
    const whole = await tab.evaluate((content) => {
      const { editor } = document.querySelector('.tiptap');
      editor.commands.setContent({ type: 'doc', content });
      return editor.state.doc.textContent;
    }, content);
    await settle(tab, true, 60_000, 2200);
    const listed = await tab.evaluate(listedPages), opened = await places();
    const wrong = [...listed.wrong, ...opened.wrong];
    check(wrong.length === 0 && listed.sections > 1 && listed.sections >= listed.sheets - 1, `columns: list, ${name}: cut at each page end (${listed.sheets} pages, ${listed.sections} parts, ${listed.rests} items cut, gaps ${opened.gaps}, ${wrong.slice(0, 3).join('; ') || 'none wrong'})`);
    // Enter before the item that opens the second page, taken back.
    const typed = await tab.evaluate(() => {
      const { editor } = document.querySelector('.tiptap');
      const { doc } = editor.state;
      const before = JSON.stringify(doc.toJSON()).length;
      editor.commands.focus(doc.child(0).nodeSize - 3);
      editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Enter' })));
      return [before, JSON.stringify(editor.state.doc.toJSON()).length];
    });
    await settle(tab, true, 60_000, 2200);
    const entered = await tab.evaluate(listedPages);
    await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
    await settle(tab, true, 60_000, 2200);
    const undone = await places();
    check(typed[0] !== typed[1] && entered.wrong.length === 0 && undone.wrong.length === 0 && samePlaces(undone.places, opened.places), `columns: list, ${name}: Enter at the cut and undo leave the pages as opened (${undone.sheets} pages, ${[...entered.wrong, ...undone.wrong].slice(0, 3).join('; ')})`);
    const single = await tab.evaluate(() => {
      const { editor } = document.querySelector('.tiptap');
      editor.commands.focus(5);
      editor.commands.setColumns(1);
      return { json: JSON.stringify(editor.getJSON()), lists: editor.state.doc.content.content.filter((n) => /List$/.test(n.type.name)).length, text: editor.state.doc.textContent };
    });
    check(!single.json.includes('"joinPrev":true') && single.lists === 1 && single.text === whole, `columns: list, ${name}: one column again is one list (${single.lists})`);
  }
}

// The vector PDF's columns start with the words the page's do. Each word is numbered.
const numbered = () => {
  let n = 0;
  const words = (count) => Array.from({ length: count }, () => `k${++n}k${'aeimlowt'.slice(0, (n * 7) % 9)}`).join(' ');
  const text = (t, bold) => ({ type: 'text', text: t, ...(bold && { marks: [{ type: 'bold' }] }) });
  const p = (count, attrs = {}) => ({ type: 'paragraph', attrs, content: [text(words(count))] });
  const heading = () => ({ type: 'heading', attrs: { level: 2 }, content: [text(words(3))] });
  const formulas = () => ({ type: 'paragraph', content: Array.from({ length: 40 }, (_, i) => [text(`${words(3)} `), text(words(2), true), text(' '), ...(i % 2 ? [{ type: 'formula', attrs: { latex: 'x^{2}' } }] : []), text(' ')]).flat() });
  const row = () => ({ type: 'tableRow', content: [0, 1].map(() => ({ type: 'tableCell', content: [p(5)] })) });
  const list = () => ({ type: 'orderedList', content: Array.from({ length: 9 }, () => ({ type: 'listItem', content: [p(45)] })) });
  return { p, heading, formulas, list, table: (rows) => ({ type: 'table', content: Array.from({ length: rows }, row) }), columns: (count, ...content) => ({ type: 'columns', attrs: { count }, content }) };
};
const many = (count, make) => Array.from({ length: count }, make);
const PRINTED = {
  'two lines left for the last page': ({ p, columns }) => [...many(5, () => p(150)), columns(2, ...many(3, () => p(150)))],
  'three columns': ({ p, columns }) => [p(60), columns(3, ...[37, 91, 14, 122, 55, 68].map((c) => p(c))), p(20)],
  'one paragraph over all': ({ p, columns }) => [p(30), columns(3, p(170)), p(20)],
  'a part before a page break': ({ p, columns }) => [p(60), columns(2, p(150), p(100, { breakBefore: 'page' }), p(90)), p(20)],
  'headings with space above': ({ p, heading, columns }) => [p(60), columns(2, ...[50, 44, 70, 30].flatMap((c) => [heading(), p(c)])), p(20)],
  'a column break set by hand': ({ p, columns }) => [p(60), columns(2, p(120), p(60, { breakBefore: 'column', spaceBefore: '14pt' })), p(20)],
  'formulas and bold text at the cut': ({ p, formulas, columns }) => [p(60), columns(3, ...many(5, formulas)), p(20)],
  'a list': ({ p, list, columns }) => [p(100), columns(2, list()), p(20)],
  'a table whose rows part': ({ p, table, columns }) => [p(60), columns(2, p(40), table(14), p(130)), p(20)],
  'a table over several pages': ({ p, table, columns }) => [p(60), columns(2, p(300), table(50), p(200)), p(20)],
};
// Sections whose lines the engine shares out itself, as on the page: on a screen, with no page to end them, otherwise.
// WebKit balances a part there that fills its columns in turn.
const SHARED = new Set(['formulas and bold text at the cut', 'a table whose rows part']);
// The words that stand above the one before them, those of a table's cells aside: on the page, or
// on the print page `html`.
const columnStarts = async (html) => {
  const frame = html && document.body.appendChild(document.createElement('iframe')), doc = frame ? frame.contentDocument : document;
  if (frame) {
    frame.style.cssText = 'position: fixed; left: 0; top: 0; width: 1000px; height: 1200px;';
    doc.open(); doc.write(html); doc.close();
    await doc.fonts.ready;
  }
  const range = doc.createRange(), out = [];
  let bottom = -Infinity;
  for (let t, w = doc.createTreeWalker(doc.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
    if (t.parentElement.closest('table')) continue;
    for (const m of t.data.matchAll(/k(\d+)k/g)) {
      range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
      const r = range.getBoundingClientRect();
      if (r.bottom < bottom - 9) out.push(m[1]);
      bottom = r.bottom;
    }
  }
  frame?.remove();
  return out;
};
export async function checkColumnPrint({ page: tab, check }) {
  const engine = tab.context().browser().browserType().name();
  for (const [name, make] of Object.entries(PRINTED)) {
    await tab.evaluate((content) => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content }), make(numbered()));
    // The cursor out of the section, whose end is balanced only then.
    await tab.evaluate(() => document.querySelector('.tiptap').editor.commands.setTextSelection(1));
    await settle(tab, true, 60_000, 2200);
    const live = await tab.evaluate(columnStarts, null), sheets = await tab.locator('.page-sheet').count(), html = await vectorHtml(tab);
    if (engine === 'firefox') {
      check(!html.includes('break-before: column;"></span>'), `the print page forces no column break Firefox would leave as a line's end: ${name}`);
      continue;
    }
    const printed = SHARED.has(name) || (engine === 'webkit' && name === 'a part before a page break') ? live : await tab.evaluate(columnStarts, html);
    check(JSON.stringify(printed) === JSON.stringify(live), `the print page's columns start as the page's do: ${name} (${JSON.stringify({ live, printed })})`);
    if (engine !== 'chromium') continue;
    const sheet = await tab.context().browser().newPage({ locale: 'en-US', serviceWorkers: 'block' });
    await sheet.route('**/print-page', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await sheet.goto(new URL('/print-page', tab.url()).href, { waitUntil: 'load' });
    await sheet.evaluate(() => document.fonts.ready);
    const pages = pdfPages(await sheet.pdf({ preferCSSPageSize: true })), inTable = await tab.evaluate(() => [...document.querySelectorAll('.tiptap table')].flatMap((t) => [...t.textContent.matchAll(/k(\d+)k/g)].map((m) => m[1])));
    await sheet.close();
    const pdf = [], ofTable = new Set(inTable);
    let last = -Infinity;
    pages.forEach(({ runs }, i) => {
      let all = '';
      const at = [];
      for (const r of runs) { all += r.text; for (let c = 0; c < r.text.length; c++) at.push(r.y); }
      for (const m of all.matchAll(/k(\d+)k/g)) {
        if (ofTable.has(m[1])) continue;
        const y = i * 1e4 + at[m.index];
        if (y < last - 7) pdf.push(m[1]);
        last = y;
      }
    });
    check(pages.length === sheets && JSON.stringify(pdf) === JSON.stringify(live), `the vector PDF's columns start as the page's do: ${name} (${JSON.stringify({ pages: [sheets, pages.length], live, pdf })})`);
  }
}

// LibreOffice's lines per column at a section's balanced end: a paragraph no column need part
// stays whole, a kept heading with the text after it; only one taller than a page's column parts.
const BALANCED = [
  [2, [[2]], '2'], [2, [[3]], '3'], [2, [[4]], '2|2'], [2, [[5]], '3|2'], [2, [[3], [1]], '3|1'],
  [3, [[2]], '2'], [3, [[4]], '2|2'], [3, [[5]], '2|1|2'], [3, [[2], [3]], '2|3'],
  [2, [[2, { widowControl: false }]], '1|1'], [3, [[3, { widowControl: false }]], '1|1|1'],
  [2, [[1, { keepNext: true }], [2]], '3'], [2, [[1, { keepNext: true }], [3]], '4'], [2, [[1, { keepNext: true }], [4]], '3|2'], [3, [[1, { keepNext: true }], [3]], '4'],
  [2, [[1, { keepNext: true }], [1, { keepNext: true }], [2]], '4'], [2, [[4, { keepLines: true }], [4, { keepLines: true }]], '4|4'], [2, [[1], [4, { keepLines: true }], [1]], '5|1'],
];
export async function checkColumnBalance({ page: tab, check }) {
  const p = (lines, attrs = {}) => ({ type: 'paragraph', attrs, content: Array.from({ length: lines }, (_, i) => [...(i ? [{ type: 'hardBreak' }] : []), { type: 'text', text: `line ${i}` }]).flat() });
  const read = async (content) => {
    await tab.evaluate((c) => { const { editor } = document.querySelector('.tiptap'); editor.commands.setContent({ type: 'doc', content: c }); editor.commands.setTextSelection(1); }, content);
    await settle(tab, true, 60_000, 1500);
    return tab.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap .columns-node')].map((sec) => {
      const box = sec.getBoundingClientRect(), cols = [], range = document.createRange(), walker = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        range.selectNodeContents(t);
        const r = range.getBoundingClientRect(), col = Math.floor((r.left - box.left + 1) / (box.width / +sec.dataset.columns));
        cols[col] = (cols[col] ?? 0) + 1;
        if (r.bottom > box.bottom + 2) cols.over = (cols.over ?? 0) + 1;
      }
      return cols.join('|') + (cols.over ? ` over ${cols.over}` : '');
    }));
  };
  const between = (n) => p(1, n && n % 6 === 0 ? { breakBefore: 'page' } : {});
  const got = await read([between(0), ...BALANCED.flatMap(([count, ps], i) => [{ type: 'columns', attrs: { count }, content: ps.map((a) => p(...a)) }, between(i + 1)])]);
  check(JSON.stringify(got) === JSON.stringify(BALANCED.map((b) => b[2])), `balanced columns keep the lines together LibreOffice keeps (${JSON.stringify(got.map((g, i) => (g === BALANCED[i][2] ? 'ok' : `${i}: ${g}, not ${BALANCED[i][2]}`)).filter((g) => g !== 'ok'))})`);
  const tall = await read([p(1), { type: 'columns', attrs: { count: 2 }, content: [p(70, { keepLines: true })] }, p(1)]);
  check(JSON.stringify(tall) === '["35|35"]', `a paragraph kept together but taller than a column still parts (${JSON.stringify(tall)})`);
}

// A column ending in a hyphenated word breaks where the line does by itself and keeps the
// hyphen, on the page and in the vector PDF; so does the last one of a page.
export async function checkColumnHyphens({ page: tab, check }) {
  const engine = tab.context().browser().browserType().name();
  const long = 'internationalization characteristically misunderstandings telecommunications interchangeability responsibilities ', soft = 'inter\u00ADchange\u00ADability misunder\u00ADstandings telecom\u00ADmuni\u00ADcations responsi\u00ADbilities ';
  const p = (text, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] }), columns = (count, ...content) => ({ type: 'columns', attrs: { count }, content });
  const open = async (auto) => {
    await tab.evaluate((on) => { localStorage.setItem('edentext-hyphenation', on); localStorage.setItem('edentext-doc-language', 'en-US'); }, String(auto));
    await tab.reload({ waitUntil: 'load' });
    await tab.waitForSelector('.tiptap');
  };
  // Each column's last letters and the next one's first where a word parts, the hyphens drawn
  // there and whether the paragraph's own lines, unparted, break there too.
  const read = () => tab.evaluate(() => {
    const out = [], range = document.createRange(), host = document.querySelector('.tiptap-host .tiptap');
    const chars = (el) => {
      const all = [], walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) for (let i = 0; i < t.length; i++) {
        range.setStart(t, i); range.setEnd(t, i + 1);
        all.push({ c: t.data[i], r: [...range.getClientRects()].pop(), node: t });
      }
      return all;
    };
    const blocks = [...host.querySelectorAll('.columns-node p')], groups = [];
    for (const el of blocks) (el.dataset.joinPrev === 'true' && groups.length ? groups.at(-1) : (groups.push([]), groups.at(-1))).push(el);
    for (const group of groups) {
      const all = group.flatMap(chars), copy = group[0].cloneNode(false);
      copy.textContent = all.map((a) => a.c).join('');
      copy.style.cssText += `;position:absolute;left:0;top:0;width:${getComputedStyle(group[0]).width}`;
      host.append(copy);
      const own = chars(copy);
      copy.remove();
      for (let i = 1; i < all.length; i++) {
        const [a, b] = [all[i - 1], all[i]];
        if (!a.r || !b.r || !/[\p{L}\u00AD]/u.test(a.c) || !/\p{L}/u.test(b.c)) continue;
        if (b.r.top > a.r.top - 9 && b.r.top < a.r.top + 60 && b.r.left < a.r.left + 100) continue;
        out.push({ word: all.slice(i - 6, i).map((x) => x.c).join('') + '|' + all.slice(i, i + 4).map((x) => x.c).join(''),
          // Without a plan of ours (WebKit with soft hyphens) the engine breaks the line and draws it.
          hyphen: a.node.parentElement.closest('.columns-node').dataset.colPlan === undefined ? '"-"' : getComputedStyle(a.node.parentElement, '::after').content, natural: own[i].r.top > (own.slice(0, i).findLast((x) => x.r?.width)?.r.top ?? 0) + 9 });
      }
    }
    return out;
  });
  const list = (text) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [p(text)] }] });
  let parted = 0;
  for (const [name, auto, content] of [
    ['two columns', true, [p('x'), columns(2, p(long.repeat(7))), p('end')]],
    ['three columns, first-line indent', true, [p('x'), columns(3, p(long.repeat(8), { indentFirst: 1 })), p('end')]],
    ['justified', true, [p('x'), columns(3, p(long.repeat(8), { textAlign: 'justify' })), p('end')]],
    ['a list', true, [p('x'), columns(2, list(long.repeat(8))), p('end')]],
    ['over pages', true, [p('x'), columns(2, p(long.repeat(100))), p('end')]],
    ['soft hyphens', false, [p('x'), columns(3, p(soft.repeat(9)), p(soft.repeat(7))), p('end')]],
  ]) {
    await open(auto);
    await tab.evaluate((c) => { const { editor } = document.querySelector('.tiptap'); editor.commands.setContent({ type: 'doc', content: c }); editor.commands.setTextSelection(1); }, content);
    await settle(tab, true, 60_000, 1500);
    const got = await read();
    parted += got.length;
    check(got.every((g) => g.hyphen === '"-"' && g.natural), `a column ending in a hyphenated word ends where its line does, with the hyphen: ${name} (${JSON.stringify(got)})`);
    if (engine !== 'chromium' || !got.length) continue;
    const html = await vectorHtml(tab), sheet = await tab.context().browser().newPage({ locale: 'en-US', serviceWorkers: 'block' });
    await sheet.route('**/print-page', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await sheet.goto(new URL('/print-page', tab.url()).href, { waitUntil: 'load' });
    await sheet.evaluate(() => document.fonts.ready);
    const pdf = pdfPages(await sheet.pdf({ preferCSSPageSize: true })).map(({ runs }) => runs.map((r) => r.text).join('')).join('').replace(/\s/g, '');
    await sheet.close();
    const missing = got.filter(({ word }) => !new RegExp(`${word.split('|')[0].replace(/[\s\u00AD]/g, '').slice(-4)}[-\u2010\u00AD]`).test(pdf));
    check(!missing.length, `the vector PDF keeps the hyphen at the column's end: ${name} (${JSON.stringify(missing)}${missing.length ? pdf.slice(0, 1500) : ''})`);
  }
  check(parted > 3, `columns end in hyphenated words (${parted})`);
  await tab.evaluate(() => localStorage.clear());
}
