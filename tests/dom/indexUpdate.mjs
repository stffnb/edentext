// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A contents whose rows set the chapter number off by a tab ("1<tab>Title") keeps doing so
// through an update, for new headings too. Saved as DOCX every row links to its heading, and
// the file opens with the rows where they stood, without the level styles made up for it.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/indexUpdate.mjs`.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';

const run = (inner) => `<w:r>${inner}</w:r>`, char = (type) => run(`<w:fldChar w:fldCharType="${type}"/>`);
const row = (number, title, before = '', after = '') => `<w:p><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9638"/></w:tabs></w:pPr>${before}`
  + `${run(`<w:t>${number}</w:t>`)}${run('<w:tab/>')}${run(`<w:t>${title}</w:t>`)}${run('<w:tab/>')}${run('<w:t>1</w:t>')}${after}</w:p>`;
const heading = (level, text) => `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr>${run(`<w:t>${text}</w:t>`)}</w:p>`;

export const numberedContentsDocx = () => {
  const P = 'http://schemas.openxmlformats.org/', W = `xmlns:w="${P}wordprocessingml/2006/main"`, CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const rel = (type, target) => `<Relationship Id="${type}" Type="${P}officeDocument/2006/relationships/${type}" Target="${target}"/>`;
  const rels = (...list) => `<Relationships xmlns="${P}package/2006/relationships">${list.join('')}</Relationships>`;
  const files = {
    '[Content_Types].xml': `<Types xmlns="${P}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + ['document.main', 'styles', 'numbering'].map((t) => `<Override PartName="/word/${t.split('.')[0]}.xml" ContentType="${CT}.${t}+xml"/>`).join('') + '</Types>',
    '_rels/.rels': rels(rel('officeDocument', 'word/document.xml')),
    'word/_rels/document.xml.rels': rels(rel('styles', 'styles.xml'), rel('numbering', 'numbering.xml')),
    'word/styles.xml': `<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>`
      + [1, 2].map((l) => `<w:style w:type="paragraph" w:styleId="Heading${l}"><w:name w:val="heading ${l}"/><w:basedOn w:val="Normal"/>`
        + `<w:pPr><w:numPr><w:ilvl w:val="${l - 1}"/><w:numId w:val="1"/></w:numPr><w:outlineLvl w:val="${l - 1}"/></w:pPr></w:style>`).join('') + '</w:styles>',
    'word/numbering.xml': `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>`
      + ['%1', '%1.%2'].map((text, l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="Heading${l + 1}"/><w:lvlText w:val="${text}"/></w:lvl>`).join('')
      + '</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>',
    'word/document.xml': `<w:document ${W}><w:body>${row('1', 'Intro', char('begin') + run('<w:instrText xml:space="preserve"> TOC \\h \\o "1-3" </w:instrText>') + char('separate'))}`
      + `${row('2', 'Method', '', char('end'))}${heading(1, 'Intro')}${heading(1, 'Method')}`
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>',
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
};

export async function indexUpdate(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'index update: ');
  const open = async (buffer) => {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.setInputFiles('input.file-input[accept*=".odt"]',
      { name: 'numbered.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.textContent.includes('Method'), null, { timeout: 30_000 });
    await settle(page, true);
  };
  // The contents: its entries' texts, its level styles, and where each row's title and page begin.
  const contents = () => page.evaluate(() => {
    const { state } = document.querySelector('.tiptap-host .tiptap').editor, { attrs } = [...state.doc.content.content].find((n) => n.type.name === 'tableOfContents');
    const at = [...document.querySelectorAll('.tiptap-host .toc-entry')].map((entry) => {
      const words = [], walk = document.createTreeWalker(entry, NodeFilter.SHOW_TEXT), range = document.createRange(), left = entry.closest('.toc').getBoundingClientRect();
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        for (const m of n.data.matchAll(/[^\s.][^\s]*/g)) {
          range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
          const box = range.getBoundingClientRect();
          words.push(Math.round(box.left - left.left), Math.round(box.top - left.top));
        }
      }
      return words;
    });
    return { rows: attrs.entries.map((e) => e.text), styles: attrs.levelStyles ?? null, formats: attrs.levelFormats ?? null, at };
  });
  try {
    await open(numberedContentsDocx());
    const before = await contents();
    await page.evaluate(() => {
      const { editor } = document.querySelector('.tiptap-host .tiptap'), head = (level, text) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
      editor.commands.insertContentAt(editor.state.doc.content.size, [head(2, 'Sample'), head(1, 'Result')]);
      editor.commands.updateIndexes('all');
    });
    await settle(page);
    const updated = await contents();
    const want = ['1\tIntro', '2\tMethod', '2.1\tSample', '3\tResult'];
    check(before.rows.join() === want.slice(0, 2).join() && updated.rows.join() === want.join(), `an update keeps the tab behind a contents row's number, new headings too (${JSON.stringify(updated.rows)})`);
    // Titles of one level stand under each other, set off from the number.
    const titles = [0, 1, 3].map((i) => updated.at[i]?.[2] - updated.at[i]?.[0]);
    check(titles[0] > 12 && titles.every((x) => x === titles[0]) && titles[0] === before.at[0][2] - before.at[0][0], `their titles stay at the stop (${titles.join()} px behind the number)`);

    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await page.click('.ribbon-tab-file');
    await page.click('.ribbon-menu [data-cmd="saveAs"]');
    await page.click('dialog[open] [data-format="docx"]');
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('dialog[open] [data-save]')]);
    const saved = await readFile(await file.path());
    const parts = unzipSync(saved), xml = strFromU8(parts['word/document.xml']);
    const text = (p) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)</g)].map((m) => m[1]).join('');
    const paras = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];
    const links = paras.flatMap((p) => { const [, anchor] = /<w:hyperlink [^>]*w:anchor="([^"]*)"/.exec(p) ?? []; return anchor ? [text(paras.find((q) => q.includes(`w:name="${anchor}"`)) ?? '')] : []; });
    check(links.join() === 'Intro,Method,Sample,Result', `every row of the saved file links to its heading (${links.join()})`);

    await open(saved);
    const again = await contents();
    check(/w:styleId="TOC2"/.test(strFromU8(parts['word/styles.xml'])) && again.styles === null && JSON.stringify(again) === JSON.stringify(updated),
      `reopened, the rows stand as before the save (${JSON.stringify([updated.at, again.at])})`);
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
    await indexUpdate(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
