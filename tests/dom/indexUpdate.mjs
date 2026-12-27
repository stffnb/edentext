// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A contents whose rows set the chapter number off by a tab ("1<tab>Title") keeps doing so
// through an update, for new headings too. Saved as DOCX every row links to its heading, and
// the file opens with the rows where they stood, without the level styles made up for it.
// A row stays on a page that lacks room for its leading alone, on the page and in the vector PDF.
// A new contents lists headings in styles of their own, after a DOCX save too, and its dialog
// changes only what is changed in it: down to no heading level beside a listed style.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/indexUpdate.mjs`.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { vectorHtml } from './rasterPdf.mjs';
import { answerUnsaved, checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';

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
    'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault/><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>`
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

// A contents of double-spaced rows whose fourth fits the first page but for its leading, and
// single-line rows and paragraphs of a least height, each before a plain line.
const pageEndDocx = () => {
  const files = unzipSync(numberedContentsDocx());
  const spacing = (line, rule) => `<w:pPr><w:spacing w:line="${line}" w:lineRule="${rule}"/></w:pPr>`, p = (ppr, text, open = '', end = '') => `<w:p>${ppr}${open}${run(`<w:t>${text}</w:t>`)}${end}</w:p>`;
  const contents = (names, ppr) => names.map((n, i) => p(ppr, n, i ? '' : char('begin') + run('<w:instrText xml:space="preserve"> TOC \\h \\o "1-3" </w:instrText>') + char('separate'), i === names.length - 1 ? char('end') : '')).join('');
  const body = p(spacing(12860, 'exact'), 'Method') + contents(['Row1', 'Row2', 'Row3', 'Row4', 'Row5'], spacing(480, 'auto')) + p('', 'After')
    + contents(['Least1'], spacing(800, 'atLeast')) + p('', 'Plain1') + p(spacing(800, 'atLeast'), 'Least2') + p('', 'Plain2');
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/<w:body>[\s\S]*(?=<w:sectPr>)/, () => `<w:body>${body}`));
  return Buffer.from(zipSync(files));
};

// Headings, one of them in a style of its own, and a paragraph of a plain style, without a contents.
const ownStylesDocx = () => {
  const files = unzipSync(numberedContentsDocx()), styled = (id, text) => heading(1, text).replace('Heading1', id);
  const style = (id, ppr = '') => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${id}"/><w:basedOn w:val="Normal"/>${ppr}</w:style>`;
  files['word/styles.xml'] = strToU8(strFromU8(files['word/styles.xml']).replace('</w:styles>', () => `${style('Appendix', '<w:pPr><w:outlineLvl w:val="0"/></w:pPr>')}${style('Note')}</w:styles>`));
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/<w:body>[\s\S]*(?=<w:sectPr>)/, () => `<w:body>${heading(1, 'Intro')}${heading(2, 'Part')}${styled('Appendix', 'Annex')}${styled('Note', 'Remark')}`));
  return Buffer.from(zipSync(files));
};

export async function indexUpdate(browser, port, check, pageErrors) {
  const fresh = async () => {
    const tab = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    collectErrors(tab, pageErrors, 'index update: ');
    await answerUnsaved(tab);
    return tab;
  };
  let page = await fresh();
  const open = async (buffer, text = 'Method') => {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.setInputFiles('input.file-input[accept*=".odt"]',
      { name: 'numbered.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer });
    await page.waitForFunction((t) => document.querySelector('.tiptap-host .tiptap')?.textContent.includes(t), text, { timeout: 30_000 });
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
    return { rows: attrs.entries.map((e) => e.text), styles: attrs.levelStyles ?? null, at };
  });
  const saveDocx = async () => {
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await page.click('.ribbon-tab-file');
    await page.click('.ribbon-menu [data-cmd="saveAs"]');
    await page.click('dialog[open] [data-format="docx"]');
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('dialog[open] [data-save]')]);
    return readFile(await file.path());
  };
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

    const saved = await saveDocx();
    const parts = unzipSync(saved), xml = strFromU8(parts['word/document.xml']);
    const text = (p) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)</g)].map((m) => m[1]).join('');
    const paras = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];
    const links = paras.flatMap((p) => { const [, anchor] = /<w:hyperlink [^>]*w:anchor="([^"]*)"/.exec(p) ?? []; return anchor ? [text(paras.find((q) => q.includes(`w:name="${anchor}"`)) ?? '')] : []; });
    check(links.join() === 'Intro,Method,Sample,Result', `every row of the saved file links to its heading (${links.join()})`);

    await open(saved);
    const again = await contents();
    check(/w:styleId="TOC2"/.test(strFromU8(parts['word/styles.xml'])) && again.styles === null && JSON.stringify([again.rows, again.at]) === JSON.stringify([updated.rows, updated.at]),
      `reopened, the rows stand as before the save (${JSON.stringify([updated.at, again.at])})`);

    const command = (name, ...args) => page.evaluate(([n, a]) => { document.querySelector('.tiptap-host .tiptap').editor.commands[n](...a); }, [name, args]).then(() => settle(page, false, 30_000, 500));
    const listed = async () => (await contents()).rows.map((r) => r.split(/\s/).pop()).join();
    const asJson = () => page.evaluate(() => JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()));
    const inDialog = async (change) => {
      await page.evaluate(() => {
        let pos;
        document.querySelector('.tiptap-host .tiptap').editor.state.doc.forEach((n, at) => { if (n.type.name === 'tableOfContents') pos = at; });
        window.dispatchEvent(new CustomEvent('odf-edit-field', { detail: { pos, type: 'tableOfContents' } }));
      });
      await page.waitForSelector('dialog[open] .primary');
      await change?.();
      await page.click('dialog[open] .primary');
      await settle(page, false, 30_000, 500);
    };
    const level = 'dialog[open] input.num >> nth=0';
    await open(ownStylesDocx(), 'Remark');
    await command('setTextSelection', 1);
    await command('setTableOfContents');
    const inserted = await listed();
    await open(await saveDocx(), 'Remark');
    await page.click('.ribbon-tab:has-text("References")');
    await page.click('[data-cmd="tocUpdate"]');
    await page.click('dialog[open] .primary');
    await settle(page, false, 30_000, 500);
    check(inserted === 'Intro,Part,Annex' && await listed() === inserted, `a new contents lists a heading in a style of its own, saved as DOCX and updated too (${inserted}; ${await listed()})`);
    const untouched = await asJson();
    await inDialog();
    check(await asJson() === untouched, 'its dialog changes nothing by OK alone');
    await inDialog(async () => {
      await page.click('dialog[open] .styles .add');
      await page.selectOption('dialog[open] .style-row select', 'Note');
      await page.fill(level, '0');
    });
    const only = await listed();
    await command('undo');
    const undone = await listed();
    await inDialog(() => page.fill(level, '0'));
    check(only === 'Remark' && undone === inserted && await listed() === 'Intro,Annex', `level 0 lists the added style alone, and is level 1 without one (${only}; undone ${undone}; ${await listed()})`);
    const sides = await page.evaluate(() => {
      const { editor } = document.querySelector('.tiptap-host .tiptap');
      editor.state.doc.forEach((n, at) => { if (n.type.name === 'tableOfContents') editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'dir', 'rtl')); });
      const box = (part) => document.querySelector(`.tiptap-host .toc-entry .toc-${part}`).getBoundingClientRect(), all = document.querySelector('.tiptap-host .toc').getBoundingClientRect();
      return [all.right - box('text').right, box('page').left - all.left].map(Math.round);
    });
    check(sides.every((x) => Math.abs(x) <= 1), `right to left, a row starts at the right edge and its page number ends at the left (${sides} px off)`);

    await page.close();
    page = await fresh();
    await open(pageEndDocx(), 'Plain2');
    const placed = await page.evaluate(() => {
      const sheets = [...document.querySelectorAll('.page-sheet')].map((el) => el.getBoundingClientRect()), out = {};
      const walk = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT), range = document.createRange();
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        range.selectNodeContents(n);
        const { top, bottom } = range.getBoundingClientRect(), at = sheets.findIndex((r) => top >= r.top && bottom <= r.bottom);
        out[n.data.trim()] = { page: at + 1, y: (top + bottom) / 2 };
      }
      return out;
    });
    const pages = ['Row3', 'Row4', 'Row5', 'After'].map((name) => placed[name]?.page).join();
    check(pages === '1,1,2,2', `a contents row that lacks only its leading stays on the page (${pages})`);
    const below = [1, 2].map((i) => placed[`Plain${i}`].y - placed[`Least${i}`].y);
    check(below.every((v) => Math.abs(v - 15.3) < 1.5), `a least line height adds its room above the text, in a contents and a paragraph (${below.map((v) => v.toFixed(1))} px to the next line)`);
    const html = await vectorHtml(page);
    const tucked = await page.evaluate((h) => [...new DOMParser().parseFromString(h, 'text/html').querySelectorAll('.toc-entry')].filter((r) => /contain:\s*size/.test(r.getAttribute('style'))).map((r) => r.textContent.slice(0, 4)), html);
    check(tucked.join() === 'Row4', `the vector PDF keeps that row on its page (${tucked})`);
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
