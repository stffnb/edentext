// A section's lines land in the same columns in every engine, where LibreOffice puts them
// (columnFill.ts): balanced with widow and orphan control, a widow-free paragraph without,
// a keep-with-next line moving on with the paragraph after it, a column break. Only
// Chromium applied CSS orphans/widows in columns, and Firefox ignored the column break.
import { zipSync, strToU8 } from 'fflate';
import { settle } from '../browser.mjs';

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
// two pages; one with a row taller than a column.
const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('');
const cell = (paras) => `<w:tc><w:tcPr><w:tcW w:w="2200" w:type="dxa"/></w:tcPr>${paras.map((t) => para(run(t))).join('')}</w:tc>`;
const row = (cells, header = false) => `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.map(cell).join('')}</w:tr>`;
const table = (rows) => `<w:tbl><w:tblPr><w:tblW w:w="4400" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2200"/><w:gridCol w:w="2200"/></w:tblGrid>${rows.join('')}</w:tbl>`;
const rowsOf = (n, lines) => Array.from({ length: n }, (_, i) => row([Array.from({ length: lines(i) }, (_, l) => `R${i + 1} line ${l + 1}`), [`cell ${i + 1}`]]));

export const tableDocx = () => docx([
  para(run('Lead ' + words.repeat(4))) + table([row([['Head A'], ['Head B']], true), ...rowsOf(14, (i) => 2 + (i % 3))]) + para(run('End one'), cols),
  para(run('Between 1'), single),
  para(run('Lead ' + words.repeat(2))) + table(rowsOf(40, (i) => 2 + (i % 4))) + para(run('End two'), cols),
  para(run('Between 2'), single),
  para(run('Lead ' + words)) + table([...rowsOf(3, () => 3), row([Array.from({ length: 70 }, (_, l) => `Tall line ${l + 1}`), ['tall']]), ...rowsOf(3, () => 3)]) + para(run('End three'), cols),
  para(run('Between 3'), single),
].join(''));

// Per table row in a section: its column fragments, and whether it is taller than a column.
export async function tableRowColumns(tab) {
  return tab.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > .columns-node')].map((sec) => {
    const box = sec.getBoundingClientRect();
    const colHeight = parseFloat(getComputedStyle(sec).height);
    return [...sec.querySelectorAll(':scope > .tableWrapper > table > tbody > tr:not([data-col-spacer])')].map((tr) => {
      const rects = [...tr.getClientRects()].filter((r) => r.height > 0.5);
      const height = rects.reduce((s, r) => s + r.height, 0);
      return { parts: rects.length, left: Math.round(rects[0]?.left - box.left), tall: height > colHeight };
    });
  }));
}

export async function checkColumnTables({ page: tab, check }) {
  await tab.setInputFiles('input.file-input[accept*=".odt"]',
    { name: 'tables.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: tableDocx() });
  await tab.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Between 3'), null, { timeout: 30_000 });
  await settle(tab, true);
  const secs = await tableRowColumns(tab);
  const torn = secs.flatMap((rows, s) => rows.map((r, i) => (r.parts > 1 && !r.tall ? `${s}:${i}` : null)).filter(Boolean));
  const header = secs[0]?.[0] && secs[0][1] && secs[0][0].left === secs[0][1].left;
  const tall = secs.flat().filter((r) => r.tall);
  check(secs.length >= 4 && !torn.length && header && tall.length === 1 && tall[0].parts > 1,
    `a table row in columns stays in one column, the repeated header with the row below it, a row taller than a column splits (${secs.length} fragments; torn ${torn.join(' ') || 'none'}; header ${header}; tall ${JSON.stringify(tall)})`);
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
