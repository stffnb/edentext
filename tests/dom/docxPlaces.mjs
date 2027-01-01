// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Where a DOCX puts its text, measured against Word's own PDF of the same constructs: each case
// is a small file, its words are found on the page in mm from the sheet's corner.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/docxPlaces.mjs [part of a name]`.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';
import { pdfPages } from '../smoke/pdfPages.mjs';
import { vectorHtml } from './rasterPdf.mjs';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
const run = (t, rpr = '') => `<w:r>${rpr && `<w:rPr>${rpr}</w:rPr>`}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (inner, ppr = '') => `<w:p>${ppr && `<w:pPr>${ppr}</w:pPr>`}${inner}</w:p>`;
const item = (t, ppr = '', after = '', ind = '') => p(run(t), `${ppr}<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>${after}${ind}`);
// Margins of 25 mm on A4, 1418 twips all round.
const sect = (inner = '') => `<w:sectPr>${inner}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/>`;
const section = (type, cols = '') => p('', `${sect(`<w:type w:val="${type}"/>`)}${cols}</w:sectPr>`);

export const docx = ({ body, styles = '', numbering = '', footnotes = '', picture, last = sect('<w:type w:val="continuous"/>'), settings = '' }) => {
  const parts = { document: `<w:body>${body}${last}</w:sectPr></w:body>`, numbering, footnotes,
    styles: '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>'
      + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${styles}`,
    settings: settings + '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' };
  const names = Object.keys(parts).filter((k) => parts[k]);
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files = {
    '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="gif" ContentType="image/gif"/>${
      names.map((n) => `<Override PartName="/word/${n}.xml" ContentType="${TYPE}${n === 'document' ? 'document.main' : n}+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
      names.slice(1).map((n, i) => `<Relationship Id="r${i + 1}" Type="${REL}/${n}" Target="${n}.xml"/>`).join('')}${picture ? `<Relationship Id="rPic" Type="${REL}/image" Target="media/dot.gif"/>` : ''}</Relationships>`,
  };
  for (const n of names) files[`word/${n}.xml`] = `${head}<w:${n} ${NS}>${parts[n]}</w:${n}>`;
  const dot = picture ? { 'word/media/dot.gif': new Uint8Array(Buffer.from(picture, 'base64')) } : {};
  return Buffer.from(zipSync({ ...Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), ...dot }));
};

// A repeated header row 212 mm high over a row of 49 mm; the page holds 247 mm.
const headTable = (t, rule) => '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid>'
  + [[t, 12000, '<w:tblHeader/>'], [`${t}-row`, 2800, rule]].map(([w, h, pr]) => `<w:tr><w:trPr>${pr}<w:trHeight w:val="${h}"${pr ? ' w:hRule="exact"' : ''}/></w:trPr>`
    + `<w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr>${p(run(w))}</w:tc></w:tr>`).join('') + '</w:tbl>';
const NUMBERS = '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>'
  + '<w:pPr><w:ind w:left="357" w:hanging="357"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>';
const note = (id, t, ppr = '') => `<w:footnote w:id="${id}">${p(`<w:r><w:footnoteRef/></w:r>${run(` ${t}`)}`, ppr)}</w:footnote>`;
const ref = (id) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`;

// A box over the whole text width, `y` mm below its paragraph's top, square-wrapped.
const wideBox = (id, t, y, align) => `<w:r><w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="${id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>`
  + `<wp:positionH relativeFrom="margin"><wp:align>${align}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${y * 36000}</wp:posOffset></wp:positionV><wp:extent cx="5760000" cy="1080000"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="${id}" name="Box ${id}"/>`
  + '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/>'
  + `<wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${p(run(t))}</w:txbxContent></wps:txbx><wps:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
const boxesDown = (align) => p(run('Head')) + p([['Third', 90], ['First', 10], ['Fourth', 130], ['Second', 50]].map(([t, y], i) => wideBox(i + 1, t, y, align)).join('')) + p(run('End'), '<w:pageBreakBefore/>');
// A picture over the page's width with text above and below, `y` mm from the sheet's top.
const pageBand = (y, high) => '<w:r><w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'
  + `<wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${y * 36000}</wp:posOffset></wp:positionV><wp:extent cx="5400000" cy="${high * 36000}"/><wp:wrapTopAndBottom/><wp:docPr id="1" name="Strip"/>`
  + '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="Strip"/><pic:cNvPicPr/></pic:nvPicPr>'
  + `<pic:blipFill><a:blip xmlns:r="${REL}" r:embed="rPic"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5400000" cy="${high * 36000}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;

// A box 30 mm wide, 7 mm below its paragraph's top, `pos` mm or a word across from `from`.
const placedBox = (id, t, wrap, from, pos) => wideBox(id, t, 7, 'left').replace(/<wp:positionH.*?<\/wp:positionH>/, `<wp:positionH relativeFrom="${from}">${typeof pos === 'number' ? `<wp:posOffset>${pos * 36000}</wp:posOffset>` : `<wp:align>${pos}</wp:align>`}</wp:positionH>`)
  .replace('cx="5760000" cy="1080000"', 'cx="1080000" cy="360000"').replace(/<wp:wrapSquare[^>]*>/, wrap === 'none' ? '<wp:wrapNone/>' : '$&');
// Two columns of 73.75 mm, at 25 and 111.25: word, wrap, column of the anchor, reference, x and
// where it stands. A wrapped frame set into the other column stays at its own one's nearer edge.
const IN_COLUMNS = [['Nm1', 'none', 1, 'margin', 'right', 155], ['Sc1', 'square', 1, 'column', 10, 35], ['Sm1', 'square', 1, 'margin', 10, 35], ['Smid', 'square', 1, 'margin', 'center', 68.75], ['Sr1', 'square', 1, 'margin', 'right', 68.75],
  ['Nc2', 'none', 2, 'column', 10, 121.25], ['Ncr', 'none', 2, 'column', 'right', 155], ['Nml', 'none', 2, 'margin', 'left', 25], ['Nmo', 'none', 2, 'margin', 100, 125],
  ['Sc2', 'square', 2, 'column', 10, 121.25], ['Smo', 'square', 2, 'margin', 100, 125], ['Sm2', 'square', 2, 'margin', 10, 111.25], ['Sp2', 'square', 2, 'page', 40, 111.25], ['Spo', 'square', 2, 'page', 130, 130]];
const inColumn = (col) => IN_COLUMNS.filter((c) => c[2] === col).map(([t, wrap, , from, pos], i) => p(placedBox(col * 20 + i, t, wrap, from, pos) + run(`at${t}`), '<w:spacing w:after="1000"/>')).join('');

// Paragraphs of 5 mm in two columns of 75 mm, under a kept heading opening page 2.
const ROW = '<w:spacing w:line="283" w:lineRule="exact"/>';
const TWO = '<w:cols w:num="2" w:space="567"/>';
const sideBox = (id, t, high) => placedBox(id, t, 'square', 'column', 0).replace(/<wp:posOffset>252000</, '<wp:posOffset>0<').replace('cy="360000"', `cy="${high * 36000}"`);
const SPACED = '<w:spacing w:after="200" w:line="283" w:lineRule="exact"/>';
const freeBox = (id, t, fromX, x, fromY, y) => placedBox(id, t, 'none', fromX, x).replace(/<wp:positionV.*?<\/wp:positionV>/, `<wp:positionV relativeFrom="${fromY}"><wp:posOffset>${y * 36000}</wp:posOffset></wp:positionV>`);
const COLUMN_BREAK = '<w:r><w:br w:type="column"/></w:r>';

const MAGENTA = 'R0lGODlhAQABAIAAAP8A/wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';

// `at`: word → [page, x, y], null where it is not held.
export const CASES = {
  'a side frame a column has no room for opens the next with its paragraph, under the heading kept with the section': {
    docx: { body: p(run('Start')) + p(run('Kept'), `<w:keepNext/><w:pageBreakBefore/>${ROW}`) + p(run('Hint'), `<w:keepNext/>${ROW}`) + section('continuous')
      + [...Array(120)].map((_, i) => p((i === 43 ? sideBox(1, 'Tall', 40) : '') + run(`h${i + 1}`), ROW)).join('') + section('continuous', TWO) + p(run('End')) },
    at: { Kept: [2, 25, null], h1: [2, 25, null], h43: [2, 25, null], Tall: [2, 110, null], h44: [2, 143, null], h53: [2, 110, null], h90: [2, 110, null], h91: [3, 25, null] },
  },
  'a side frame behind a column break stands in the column it opens, one above the break stays whole in its own': {
    docx: { body: p(run('Start')) + section('continuous') + p(run('one'), ROW) + p(sideBox(1, 'Low', 20) + run('beside'), ROW) + p(COLUMN_BREAK + sideBox(2, 'Next', 15) + run('two'), ROW) + p(run('three'), ROW)
      + section('continuous', TWO) + p(run('End')) },
    at: { one: [1, 25, null], Low: [1, 25, null], beside: [1, 58, null], Next: [1, 110, null], two: [1, 143, null], three: [1, 143, null], End: [1, 25, null] },
  },
  'the space below the last paragraph of the longest column is part of the section, broken by hand or not': {
    docx: { body: p(run('Start')) + section('continuous') + [1, 2, 3].map((n) => p(run(`a${n}`), SPACED)).join('') + p(COLUMN_BREAK + run('a4'), SPACED) + section('continuous', TWO) + p(run('Mid')) + section('continuous')
      + [1, 2, 3].map((n) => p(run(`b${n}`), SPACED)).join('') + section('continuous', TWO) + p(run('End')) },
    at: { a1: [1, 25, null], a4: [1, 110, null], Mid: [1, 25, 55.2], b3: [1, 110, null], End: [1, 25, 76.9] },
  },
  'a frame off the text stands where its file puts it, below its column or above it': {
    docx: { body: p(run('Start')) + [...Array(4)].map(() => p(run('x'), ROW)).join('') + section('continuous') + p(freeBox(1, 'Low', 'page', 150, 'page', 240) + freeBox(2, 'Under', 'column', 10, 'paragraph', 60) + run('one'), ROW)
      + p(COLUMN_BREAK + freeBox(3, 'High', 'page', 150, 'page', 10) + freeBox(4, 'Over', 'column', 10, 'paragraph', -10) + run('two'), ROW) + p(freeBox(5, 'Tall', 'page', 50, 'page', 120).replace('cy="360000"', 'cy="1440000"').replace('behindDoc="0"', 'behindDoc="1"') + run('three'), ROW) + section('continuous', TWO) + p(run('End')) },
    at: { one: [1, 25, null], two: [1, 110, null], Low: [1, 150, 240], Under: [1, 35, 109.7], High: [1, 150, 10], Over: [1, 120, 39.7], Tall: [1, 50, 120], End: [1, 25, 59.5] },
    // The print page's text, one page of it, laid out by the engine at hand: from `Start` as in the editor.
    async then(page, check) {
      // Firefox prints no manual column break.
      const firefox = page.context().browser().browserType().name() === 'firefox';
      const words = ['Start', 'one', 'Low', 'Under', ...(firefox ? [] : ['two', 'Over', 'Tall', 'End'])], now = (await page.evaluate(places, [words, []])).at, html = await vectorHtml(page), sheet = await page.context().browser().newPage({ viewport: { width: 794, height: 900 } });
      await sheet.setContent(html, { waitUntil: 'load' });
      await sheet.emulateMedia({ media: 'print' });
      const drawn = await sheet.evaluate((words) => {
        const walk = document.createTreeWalker(document.querySelector('.tiptap'), NodeFilter.SHOW_TEXT), out = {};
        for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const w of words) if (n.data.trim() === w) {
          const r = document.createRange(); r.selectNodeContents(n);
          const box = r.getBoundingClientRect(); out[w] ??= [box.left / 96 * 25.4, box.top / 96 * 25.4];
        }
        return out;
      }, words);
      await sheet.close();
      const off = words.filter((w) => !drawn[w] || [0, 1].some((i) => Math.abs(drawn[w][i] - drawn.Start[i] - now[w][i + 1] + now.Start[i + 1]) > 1));
      check(!off.length, `DOCX places: so does the vector PDF, its text as in the editor${off.length ? ` (${off.map((w) => `${w} ${drawn[w]?.map((v) => v.toFixed(1))} for ${now[w].map((v) => v.toFixed(1))}`).join('; ')}; Start ${drawn.Start})` : ''}`);
    },
  },
  'a floating table over the whole line goes on over the page': {
    docx: { body: p(run('Head')) + '<w:tbl><w:tblPr><w:tblpPr w:leftFromText="180" w:rightFromText="180" w:vertAnchor="text" w:tblpY="1"/><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid>'
      + [...Array(30)].map((_, i) => `<w:tr><w:trPr><w:trHeight w:val="567" w:hRule="exact"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="9000" w:type="dxa"/></w:tcPr>${p(run(`R${i + 1}`))}</w:tc></w:tr>`).join('') + `</w:tbl>${p(run('End'))}` },
    at: { Head: [1, 25, 25], R1: [1, null, 29.5], R24: [1, null, 259.5], R25: [2, null, 25], End: [2, 25, 85] },
  },
  'a picture in the bottom margin takes no line of the text, and the numbers after it stand at their items': {
    docx: { body: p(pageBand(275, 12) + run('Head')) + [...Array(60)].map((_, i) => item(`N${i + 1}`)).join(''), numbering: NUMBERS, picture: MAGENTA },
    at: { Head: [1, 25, 25], N1: [1, 31.3, null], N54: [1, 31.3, null], N55: [2, 31.3, 25] },
    async then(page, check) {
      const html = await vectorHtml(page);
      // The page's own art laid out as the printer does; an engine without page margin boxes keeps the picture in the text.
      const drawn = await page.evaluate(([html, file]) => {
        const arts = [...html.matchAll(/url\("data:image\/svg\+xml,([^"]*)"/g)].map((m) => decodeURIComponent(m[1])).filter((svg) => svg.includes(file));
        if (!('CSSMarginRule' in window)) return { arts: arts.length, text: html.split(file).length - 1 };
        return { at: arts.flatMap((svg) => {
          const host = document.body.appendChild(Object.assign(document.createElement('div'), { innerHTML: svg })), from = host.firstElementChild.getBoundingClientRect();
          const boxes = [...host.querySelectorAll('img')].map((i) => i.getBoundingClientRect()).map((r) => [r.left - from.left, r.top - from.top]);
          host.remove();
          return boxes;
        }).map((xy) => xy.map((v) => v / 96 * 25.4)) };
      }, [html, MAGENTA]);
      check(drawn.at ? drawn.at.length === 1 && Math.abs(drawn.at[0][0]) < 0.6 && Math.abs(drawn.at[0][1] - 275) < 0.6 : !drawn.arts && drawn.text === 1, `DOCX places: the vector PDF draws it there once (${JSON.stringify(drawn)})`);
      // Only Chromium prints to a file.
      if (page.context().browser().browserType().name() !== 'chromium') return;
      const sheet = await page.context().browser().newPage({ viewport: { width: 794, height: 900 } });
      await sheet.setContent(html, { waitUntil: 'load' });
      const pages = pdfPages(await sheet.pdf({ preferCSSPageSize: true }));
      await sheet.close();
      const digits = pages.flatMap((q) => q.runs.filter((r) => /\d/.test(r.text)).map((r) => r.x / 72 * 25.4));
      check(pages.length === 2 && pages[0].text.includes('N54') && !pages[0].text.includes('N55'), `DOCX places: its pages end where the editor's do (${pages.length}: ${pages[0].text.slice(-12)})`);
      check(digits.length > 60 && digits.every((x) => x > 24.4 && x < 40), `DOCX places: each number stands before its item (${Math.min(...digits).toFixed(1)} to ${Math.max(...digits).toFixed(1)} mm)`);
    },
  },
  'boxes of one paragraph written in another order than they stand, at the right': {
    docx: { body: boxesDown('right') }, at: { First: [1, null, 39.5], Second: [1, null, 79.5], Third: [1, null, 119.5], Fourth: [1, null, 159.5], End: [2, 25, 25] },
  },
  'boxes of one paragraph written in another order than they stand, in the middle': {
    docx: { body: boxesDown('center') }, at: { First: [1, null, 39.5], Second: [1, null, 79.5], Third: [1, null, 119.5], Fourth: [1, null, 159.5], End: [2, 25, 25] },
  },
  'fifty lines of Aptos 11pt, by its typographic metrics': {
    docx: { body: [...Array(50)].map((_, i) => p(run(`A${i + 1}`, '<w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/>'))).join('') }, at: { A1: [1, 25, 25], A50: [1, 25, 257.2] },
  },
  'a heading of a level HTML has no tag for starts a page and stays with the next block': {
    docx: { styles: [6, 7, 10].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`).join(''),
      body: p(run('ONE')) + p(run('SEVEN'), '<w:pStyle w:val="Heading7"/><w:pageBreakBefore/>') + p(run('TEN'), '<w:pStyle w:val="Heading10"/><w:pageBreakBefore/>')
        + [6, 7, 10].map((n) => p(run(`F${n}`), `<w:pageBreakBefore/><w:spacing w:after="13150"/>`) + p(run(`K${n}`), `<w:pStyle w:val="Heading${n}"/>`)
          + p(run(`N${n}`), '<w:spacing w:before="200"/>')).join('') },
    at: { ONE: [1, 25, null], SEVEN: [2, 25, 24.7], TEN: [3, 25, 24.7], K6: [5, 25, 24.7], K7: [7, 25, 24.7], K10: [9, 25, 24.7] },
  },
  'a page break before a later list item in columns': {
    docx: { numbering: NUMBERS, body: p(run('Head')) + section('continuous') + ['N1', 'N2', 'N3'].map((t) => item(t)).join('') + item('N4', '<w:pageBreakBefore/>')
      + ['N5', 'N6', 'N7'].map((t) => item(t)).join('') + section('continuous', '<w:cols w:num="2" w:space="708"/>') + p(run('After')) },
    // Taken out, the list and its section are one again; set again by its key, they part again.
    then: async (page, check) => {
      const state = () => page.evaluate(() => {
        const lists = [...document.querySelectorAll('.tiptap ol')], items = lists.flatMap((l) => [...l.children]).filter((li) => li.textContent);
        return [lists.length, items.length, document.querySelectorAll('.page-sheet').length].join();
      });
      const press = async (key) => {
        await page.evaluate(() => {
          const { editor } = document.querySelector('.tiptap');
          let at = 0;
          editor.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'N4') at = pos; });
          editor.chain().focus().setTextSelection(at).run();
        });
        await page.keyboard.press(key);
        await settle(page, true);
      };
      const parted = await state();
      await press('Backspace');
      const one = await state();
      await press('ControlOrMeta+Enter');
      check(`${parted} ${one} ${await state()}` === '2,7,2 1,7,1 2,7,2', `DOCX places: the break in the columns' list goes with Backspace and comes with Ctrl+Enter (lists, items, pages: ${parted} ${one} ${await state()})`);
    },
    at: { N3: [1, 31.3, null], N4: [2, 31.3, 25.0], N5: [2, 31.3, null], N6: [2, 117.6, 25.0], After: [2, 25, null] },
  },
  'footnotes at the indent of their style and their own, the text right after the number': {
    docx: { styles: '<w:style w:type="paragraph" w:styleId="Hung"><w:name w:val="Hung"/><w:pPr><w:ind w:left="567" w:hanging="283"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>',
      footnotes: note(1, `STYLE ${'goes on and on '.repeat(9)}`, '<w:pStyle w:val="Hung"/>') + note(2, `OWN ${'goes on and on '.repeat(9)}`, '<w:pStyle w:val="Hung"/><w:ind w:left="1134" w:hanging="283"/>'),
      body: p(run('One') + ref(1)) + p(run('Two') + ref(2)) },
    at: { STYLE: [1, 32.4, null], OWN: [1, 42.4, null] },
    lines: { STYLE: 35, OWN: 45 },
  },
  'a line with a boxed run takes the rule and its gap above and below': {
    docx: { body: p(run('ONE')) + p(run('BOXED', '<w:bdr w:val="single" w:sz="12" w:space="2" w:color="C55A11"/>') + run(' text')) + p(run('NEXT')) },
    at: { ONE: [1, 25, 24.7], BOXED: [1, 26.2, 30.5], NEXT: [1, 25, 36.1] },
  },
  'a header row leaving no room for a next row that may not break starts a page': {
    docx: { body: p(run('Before')) + headTable('HEAD', '<w:cantSplit/>') + p(run('After')) + p('', '<w:pageBreakBefore/>') + headTable('LOOSE', '') },
    at: { Before: [1, 25, 24.7], HEAD: [2, 27, 24.8], 'HEAD-row': [3, 27, 24.8], LOOSE: [4, 27, 29.3] },
  },
  'the shading and rule of a list item start at its number': {
    docx: { numbering: NUMBERS, body: item('FILL', '', '<w:shd w:val="clear" w:color="auto" w:fill="1F3864"/>') + p(run('gap'))
      + p(run('RULED'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="4" w:color="FF0000"/></w:pBdr>') },
    at: { FILL: [1, 31.3, 24.7], RULED: [1, 31.3, 33.7] },
    then: async (page, check) => {
      // The edge of the box, of the text and the number's ink, the first two in mm from the sheet's side.
      const got = await page.evaluate(() => ['FILL', 'RULED'].map((t) => {
        const el = [...document.querySelectorAll('.tiptap li > p')].find((e) => e.textContent === t), range = document.createRange();
        range.selectNodeContents(el);
        const sheet = document.querySelector('.page-sheet').getBoundingClientRect(), mm = 210 / sheet.width;
        return [el, range].map((e) => ((e.getBoundingClientRect().left - sheet.left) * mm).toFixed(1)).concat(getComputedStyle(el, '::before').color).join(' ');
      }));
      check(got.join(' | ') === '25.0 31.3 rgb(255, 255, 255) | 23.1 31.3 rgb(0, 0, 0)', `DOCX places: the box starts at the number, which reads on its fill (${got.join(' | ')})`);
    },
  },
  'a centred, right or decimal stop after a list number': {
    docx: { numbering: NUMBERS, body: ['center', 'right', 'decimal', 'left'].map((v, i) =>
      item(`T${i + 1}.55 x`, '', `<w:tabs><w:tab w:val="${v}" w:pos="3402"/></w:tabs>`, '<w:ind w:left="0" w:firstLine="0"/>')).join('') },
    at: { 'T1.55': [1, 79, 24.7], 'T2.55': [1, 73, 29.2], 'T3.55': [1, 80.4, 33.7], 'T4.55': [1, 85.1, 38.2] },
  },
  'a line spacing of its own in a footnote': {
    docx: {
      footnotes: ['w:line="480" w:lineRule="atLeast"', 'w:line="240"', 'w:line="480"', 'w:line="240"', 'w:line="480" w:lineRule="exact"', 'w:line="240"']
        .map((s, i) => note(i + 1, `FN${i + 1}`, `<w:spacing ${s}/>`)).join(''),
      body: p(run('Text') + [1, 2, 3, 4, 5, 6].map(ref).join('')),
    },
    at: { FN1: [1, 28, 236.7], FN2: [1, 28, 241.2], FN3: [1, 28, 245.7], FN4: [1, 28, 254.6], FN5: [1, 28, 262.4], FN6: [1, 28, 267.5] },
  },
  'the leader of a wrapped contents entry': {
    docx: { body: p(run('Head')) },
    at: { Head: [1, 25, 24.7] },
    then: async (page, check) => {
      const got = await page.evaluate(async () => {
        const text = `${'a heading that goes on '.repeat(5)}and ends`;
        document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
          { type: 'tableOfContents', attrs: { title: '', entries: [{ text, level: 1, page: 9 }] } }, { type: 'paragraph' }] });
        await new Promise((r) => setTimeout(r, 500));
        const [words, leader, number] = ['text', 'leader', 'page'].map((c) => {
          const range = document.createRange();
          range.selectNodeContents(document.querySelector(`.toc-${c}`));
          return [...range.getClientRects()].at(-1);
        });
        return { lines: words.top > document.querySelector('.toc-text').getBoundingClientRect().top + 5, before: leader.left - words.right, after: number.left - leader.right };
      });
      check(got.lines && Math.abs(got.before) < 2 && got.after >= -1 && got.after < 8,
        `DOCX places: the leader runs from the last word of a wrapped entry to its number (${JSON.stringify(got)})`);
    },
  },
  'a frame between columns counts its x from its column, the text area or the sheet, as its file says': {
    docx: { body: inColumn(1) + p(`<w:r><w:br w:type="column"/></w:r>${run('Next')}`) + inColumn(2) + section('continuous', '<w:cols w:num="2" w:space="708"/>') + p(run('End')) },
    at: { Next: [1, 111.25, null], ...Object.fromEntries(IN_COLUMNS.map(([t, , , , , x]) => [t, [1, x, null]])) },
    then: async (page, check) => {
      const words = IN_COLUMNS.map(([t]) => t), all = async () => (await page.evaluate(places, [words, []])).at;
      const xs = async () => { await settle(page, true); const at = await all(); return words.map((w) => +at[w][1].toFixed(1)); };
      const pick = (t) => page.evaluate((w) => {
        const { editor } = document.querySelector('.tiptap');
        let at = -1;
        editor.state.doc.descendants((n, pos) => { if (n.type.name === 'textBox' && n.textContent === w) at = pos; });
        editor.chain().focus().setNodeSelection(at).run();
      }, t);
      const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.3);
      const was = await xs(), bad = [];
      // An arrow key moves each on from where it stands, and undo brings it back.
      for (const [t, , , , , x] of IN_COLUMNS) {
        const left = x > 150 || x === 68.75;
        await pick(t);
        await page.keyboard.press(left ? 'ArrowLeft' : 'ArrowRight');
        const to = was.map((v, i) => v + (words[i] === t ? (left ? -1 : 1) : 0)), got = await xs();
        if (!same(got, to)) bad.push(`${t} moved ${got}`);
        await page.keyboard.press('ControlOrMeta+z');
        const back = await xs();
        if (!same(back, was)) bad.push(`${t} back ${back}`);
      }
      check(!bad.length, `DOCX places: the arrow keys and undo move a frame between columns from where it stands${bad.length ? ` (${bad.join('; ')} for ${was})` : ''}`);
      // Without the column break the first paragraphs of the second column end the first one.
      await page.evaluate(() => {
        const { editor } = document.querySelector('.tiptap'), { doc, tr } = editor.state, cut = [];
        doc.descendants((n, pos) => { if (n.isTextblock && /^at(Sm1|Smid|Sr1)|(Sm1|Smid|Sr1)at/.test(n.textContent)) cut.push([pos, pos + n.nodeSize]); else if (n.attrs.breakBefore === 'column') tr.setNodeAttribute(pos, 'breakBefore', null); });
        for (const [from, to] of cut.reverse()) tr.delete(from, to);
        editor.view.dispatch(tr);
      });
      await settle(page, true);
      const moved = await all();
      check(Math.abs(moved.Nc2?.[1] - 35) < 0.6, `DOCX places: a frame whose anchor goes to the other column goes with it (${moved.Nc2?.map((v) => v.toFixed(1))})`);
    },
  },
  // Drawn by the editor's own plan (columnFill.ts): only Chromium breaks a column by itself.
  'a column break follows paragraphs and list items with space below them': {
    docx: { body: p(run('First')) + item('L1') + item('L2') + p(`<w:r><w:br w:type="column"/></w:r>${run('Next')}`) + item('M1') + [1, 2, 3, 4].map((n) => p(run(`B${n}`))).join('') + section('continuous', '<w:cols w:num="2" w:space="708"/>') + p(run('End')),
      numbering: NUMBERS, styles: '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="400"/></w:pPr></w:style>' },
    at: { First: [1, 25, null], Next: [1, 111.25, 25], B4: [1, 111.25, null] },
    then: async (page, check) => {
      const planned = () => page.evaluate(() => document.querySelector('.columns-node').dataset.colPlan !== undefined);
      const opened = await planned();
      // The style's space grows as the style dialog writes it: the document's sheet, then a pass.
      await page.evaluate(() => {
        const sheet = document.getElementById('document-styles'), { view } = document.querySelector('.tiptap').editor;
        sheet.textContent = sheet.textContent.replace(/(--space-after|margin-bottom): *20pt/g, '$1: 40pt');
        view.dispatch(view.state.tr.setMeta('forcePageBreakRecalc', true).setMeta('sheetChanged', true));
      });
      await settle(page, true);
      const { at } = await page.evaluate(places, [['Next', 'B1', 'B2'], []]), gap = at.B2[2] - at.B1[2];
      check(opened && await planned() && Math.abs(at.Next[1] - 111.25) < 0.6 && gap > 17, `DOCX places: the columns are planned with the space below, a style's new one too (${opened}, ${at.Next}, ${gap})`);
    },
  },
  'a frame at the end of a column keeps its size': {
    docx: { body: [...Array(28)].map((_, i) => p(run(`A${i}`))).join('') + p(placedBox(90, 'Low', 'none', 'column', 10) + run('atLow')) + [...Array(30)].map((_, i) => p(run(`B${i}`))).join('') + section('continuous', '<w:cols w:num="2" w:space="708"/>') + p(run('End')) },
    at: { Low: [1, null, null] },
    then: async (page, check) => {
      const got = await page.evaluate(async () => {
        const el = [...document.querySelectorAll('.textbox-node')].find((e) => e.textContent === 'Low');
        let writes = 0;
        const seen = new MutationObserver(() => writes++);
        seen.observe(el, { attributes: true });
        await new Promise((r) => setTimeout(r, 500));
        seen.disconnect();
        return { w: el.offsetWidth, h: el.offsetHeight, writes };
      });
      check(got.w < 130 && got.h < 60 && !got.writes, `DOCX places: a frame reaching past its column's end keeps its size and rests (${JSON.stringify(got)})`);
    },
  },
  'an index in two columns longer than its page': {
    docx: { body: p(run('Head')) },
    at: { Head: [1, 25, 24.7] },
    then: async (page, check) => {
      const got = await page.evaluate(async () => {
        const entries = [...Array(150)].map((_, i) => ({ text: `Term ${i}`, level: 1, page: i + 1 }));
        document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content: [
          { type: 'tableOfContents', attrs: { title: '', index: 'alphabetical', columns: 2, entries } }, { type: 'paragraph' }] });
        await new Promise((r) => setTimeout(r, 1500));
        return [...document.querySelectorAll('.toc-cols')].map((b) => {
          const x = [...b.querySelectorAll('.toc-entry')].map((e) => Math.round(e.getBoundingClientRect().left)), at = [...new Set(x)];
          return at.map((v) => x.filter((w) => w === v).length);
        });
      });
      const [full, rest] = got;
      check(got.length === 2 && full.length === 2 && full[0] === full[1] && rest.length === 2 && rest[0] - rest[1] < 2,
        `DOCX places: the index fills two columns a page and balances the last (${JSON.stringify(got)})`);
    },
  },
};

// Each word asked for: its page from 1 and its corner in mm; and where a block's second line begins.
const places = ([words, starts]) => {
  const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect()), mm = 210 / sheets[0].width;
  const of = (r) => { const i = sheets.findIndex((s) => r.top >= s.top - 1 && r.top < s.bottom); return i < 0 ? null : [i + 1, (r.left - sheets[i].left) * mm, (r.top - sheets[i].top) * mm]; };
  const at = {}, second = {};
  const walk = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT);
  let open = null; // the word whose block's second line is still to come, and the first one's top
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    for (const m of n.data.matchAll(/\S+/g)) {
      const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      const box = r.getClientRects()[0];
      if (!box) continue;
      if (open && box.top > open.top + 5) { second[open.word] = of(box)?.[1]; open = null; }
      if (starts.includes(m[0])) open = { word: m[0], top: box.top };
      if (words.includes(m[0])) at[m[0]] ??= of(box);
    }
  }
  return { at, second };
};

// A frame with text above and below it near a page's foot, hung from its paragraph under a space
// above or placed on the page its paragraph goes on to: no line in a margin, the next page begun
// at its top, and all of it in the same place saved and opened again, twice, in either format.
// So is one at that page's very top between two lines, and a free one there set beside the text. A box that grows is as tall as its own
// lines, whatever the spacing of the paragraph holding it.
const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const bandDoc = (type, place) => {
  const onPage = place !== 'hung', attrs = { lineHeight: '1.5', spaceBefore: place === 'top' ? 0 : 8, spaceAfter: 0 }, text = (t, n) => ({ type: 'text', text: t.repeat(n) });
  const p = (...content) => ({ type: 'paragraph', attrs, content });
  const band = { type, attrs: { ...(type === 'image' ? { src: DOT } : {}), width: 160, height: type === 'image' ? 120 : place === 'hung' ? 118 : 24, wrap: place === 'beside' ? 'through' : 'topBottom', wrapOffset: 3, wrapOffsetY: { hung: 3.6, placed: 22, top: 0, beside: 16 }[place], wrapFromBody: onPage && place !== 'beside' },
    ...(type === 'image' ? {} : { content: [{ type: 'paragraph', content: [text('Box ', 20)] }] }) };
  if (place === 'top') return { type: 'doc', content: [...Array(18).fill(p(text('x', 1))), p(text('Lorem ipsum dolor sit amet ', 16)), p(text('Beside the frame ', 66), band, text('Beside the frame ', 94))] };
  if (place === 'beside') return { type: 'doc', content: [...Array(18).fill(p(text('x', 1))), p(text('Lorem ipsum dolor sit amet ', 16)), p(band, text('Beside the frame ', 300)), p(text('Lorem ipsum dolor sit amet ', 16))] };
  return { type: 'doc', content: onPage
    ? [...Array(19).fill(p(text('x', 1))), p(text('Beside the frame ', 100), band, text('Beside the frame ', 300)), p(text('Lorem ipsum dolor sit amet ', 16))]
    : [...Array(18).fill(p(text('x', 1))), p(text('Lorem ipsum dolor sit amet ', 16)), p(text('Beside the frame ', 160)), p(band, text('Lorem ipsum dolor sit amet ', 16)), p(text('Lorem ipsum dolor sit amet ', 16))] };
};
const bandLayout = () => {
  const host = document.querySelector('.tiptap-host .tiptap'), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  const cs = getComputedStyle(host), head = parseFloat(cs.paddingTop), foot = sheets[0].height - parseFloat(cs.paddingBottom);
  const of = (r) => { const i = sheets.findIndex((s) => r.top >= s.top - 1 && r.top < s.bottom + 20); return [i + 1, r.left - sheets[i].left, r.top - sheets[i].top, r.bottom - sheets[i].top]; };
  const lines = [], walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.parentElement.closest('.textbox-node')) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.width > 1) lines.push(of(r));
  }
  const starts = sheets.map((_, i) => Math.min(...lines.filter((l) => l[0] === i + 1).map((l) => l[2])));
  const frame = of(host.querySelector('.image-rotor, .textbox-rotor').getBoundingClientRect());
  return { places: [frame, ...lines], pages: sheets.length, past: frame[3] - foot,
    out: lines.filter((l) => l[2] < head - 3 || l[3] > foot + 5).length + starts.slice(2).filter((y) => y > head + 5).length };
};
function filing(page, port) {
  const fresh = async (model) => {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate((m) => { localStorage.clear(); if (m) localStorage.setItem('edentext-spacing-model', m); }, model);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap-host .tiptap');
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  };
  const save = async (format) => {
    await page.click('.ribbon-tab-file');
    await page.click('.ribbon-menu [data-cmd="saveAs"]');
    await page.click(`dialog[open] [data-format="${format}"]`);
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('dialog[open] [data-save]')]);
    return readFile(await file.path());
  };
  const calm = () => settle(page, true, 60_000, 800);
  const open = async (format, buffer, word) => {
    await fresh();
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: `reopened.${format}`, mimeType: 'application/octet-stream', buffer });
    await page.waitForFunction((w) => document.querySelector('.tiptap-host .tiptap')?.textContent.includes(w), word);
    await calm();
  };
  return { fresh, save, calm, open };
}
async function bandsReopened(page, port, check) {
  const { fresh, save, calm, open } = filing(page, port);
  for (const [type, place, model] of [['image', 'hung', 'max'], ['textBox', 'hung', 'max'], ['image', 'placed', 'max'], ['textBox', 'placed', 'add'], ['image', 'top', 'add'], ['image', 'beside', 'max']]) {
    await fresh(model);
    await page.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(d), bandDoc(type, place));
    await calm();
    if (place === 'beside') {
      await page.evaluate(() => {
        const { editor } = document.querySelector('.tiptap-host .tiptap');
        editor.state.doc.descendants((n, pos) => { if (n.type.name === 'image') editor.chain().focus().setNodeSelection(pos).run(); });
      });
      await page.waitForTimeout(200);
      const menu = page.locator('.image-toolbar [data-cmd="wrapMenu"]');
      if (!(await menu.count())) await page.locator('.bar-tab').click();
      await menu.click();
      await page.locator('.island-menu [data-cmd="wrap-left"]').click();
      await calm();
    }
    const was = await page.evaluate(bandLayout), files = { docx: await save('docx'), odt: await save('odt') }, off = [];
    if (was.out || was.places[0][0] !== 2 || was.past > 0.6) off.push(`${was.out} lines out of place, frame on page ${was.places[0][0]}, ${was.past.toFixed(1)}px past its text`);
    for (const format of ['docx', 'odt']) for (const round of [1, 2]) {
      await open(format, files[format], 'Lorem');
      const now = await page.evaluate(bandLayout);
      const at = now.places.length === was.places.length ? was.places.findIndex((a, i) => a.some((v, k) => Math.abs(v - now.places[i][k]) > 1.1)) : 0;
      if (at >= 0 || now.out) off.push(`${format} ${round}: ${at ? `line ${at}` : 'the frame'} ${now.places[at]?.map(Math.round)} for ${was.places[at]?.map(Math.round)}`);
      if (round === 1) files[format] = await save(format);
    }
    check(!off.length, `a frame ${{ hung: "at a page's foot, hung from its paragraph", placed: "at a page's foot, placed on the page", top: "at a page's top", beside: 'set beside the text of a later page' }[place]} (${type}, spaces ${model}) leaves the text in its area and stands there reopened${off.length ? ` (${off.join('; ')})` : ''}`);
  }
}

// Space above the block a page break stands before, in a new document: kept, and in the ODT saved
// from it. The DOCX has Word 2013's layout, which leaves it out there but not where a section starts.
const breakDoc = () => {
  const p = (text, attrs = {}) => ({ type: 'paragraph', attrs: { spaceBefore: 24, ...attrs }, content: [{ type: 'text', text }] });
  const page = { breakBefore: 'page' };
  return { type: 'doc', content: [p('Lorem'), p('Under'), p('Broken', page), p('Below'), { ...p('Heading', page), type: 'heading', attrs: { level: 1, ...page } },
    { type: 'bulletList', content: ['Item', 'Paged'].map((t, i) => ({ type: 'listItem', content: [p(t, i ? page : {})] })) }, p('Section'), p('End')] };
};
const breakTops = () => {
  const { editor } = document.querySelector('.tiptap-host .tiptap'), out = {}, head = parseFloat(getComputedStyle(editor.view.dom).paddingTop);
  const sheets = [...document.querySelectorAll('.page-sheet')].map((e) => e.getBoundingClientRect());
  editor.state.doc.descendants((n, pos) => {
    if (!n.isText) return;
    const range = document.createRange(), at = editor.view.domAtPos(pos, 1);
    range.selectNodeContents(at.node);
    const y = range.getBoundingClientRect().top, i = sheets.findIndex((s) => y >= s.top - 1 && y < s.bottom);
    out[n.text] = [i + 1, Math.round((y - sheets[i].top - head) * 10) / 10];
  });
  return out;
};
async function breaksReopened(page, port, check) {
  const { fresh, save, calm, open } = filing(page, port);
  await fresh();
  await page.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(d), breakDoc());
  await page.evaluate(() => {
    const { editor } = document.querySelector('.tiptap-host .tiptap');
    editor.state.doc.descendants((n, pos) => { if (n.text === 'Section') editor.chain().focus().setTextSelection(pos).run(); });
  });
  await page.click('#ribbon-tab-layout');
  await page.click('[data-cmd="breaks"]');
  await page.click('[data-cmd="sectionBreak-nextPage"]');
  await calm();
  const was = await page.evaluate(breakTops), off = [], broken = ['Broken', 'Heading', 'Paged'];
  for (const word of [...broken, 'Section', 'Under']) if (was[word][1] < 12) off.push(`${word} at ${was[word]}`);
  const files = { docx: await save('docx'), odt: await save('odt') };
  for (const format of ['docx', 'odt']) {
    await open(format, files[format], 'Lorem');
    const now = await page.evaluate(breakTops);
    for (const word of Object.keys(was)) {
      if (format === 'docx' && (word === 'Below' || word === 'Item')) continue;
      const dropped = format === 'docx' && broken.includes(word);
      if (now[word]?.[0] !== was[word][0] || (dropped ? now[word][1] >= 12 : Math.abs(now[word][1] - was[word][1]) > 1.1)) off.push(`${format}: ${word} at ${now[word]} for ${was[word]}`);
    }
  }
  check(!off.length, `the space above a block opening a page stays in the ODT and follows Word's layout in the DOCX (${off.join('; ') || JSON.stringify(was)})`);
}

// Frames another float pushes down, in the text, a cell, columns and a box: a save keeps the
// offset they have, where one lowered by the text typed before it is written as it stands.
const PUSHED_KINDS = {
  picture: { type: 'image', attrs: { src: DOT } },
  chart: { type: 'image', attrs: { src: DOT, chart: { kind: 'bar', stacked: false, title: '', legend: false, categories: ['A', 'B'], series: [{ name: 'S', color: '#4472C4', values: [1, 2] }] } } },
  box: { type: 'textBox', attrs: {}, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Box' }] }] },
  shape: { type: 'textBox', attrs: { shapeKind: 'ellipse', strokeColor: '#4472C4', strokeWidth: 1, fixedHeight: true }, content: [{ type: 'paragraph' }] },
};
const pushedDoc = (kind, place) => {
  const room = place === 'body' ? 600 : place === 'columns' ? 280 : 230, wide = Math.round(room * 0.65);
  const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });
  const frame = (alt, wrap, wrapOffsetY, k = kind) => ({ ...PUSHED_KINDS[k], attrs: { ...PUSHED_KINDS[k].attrs, alt, width: wide, height: 90, wrap, wrapOffsetY } });
  // Behind 'side' and 'band' the float of the block before; 'second' and 'under' share a block.
  const inner = [p('Typed before the frame, so that it stands lower. '.repeat(4), frame('typed', 'left', 0.1), 'six'), p('Between'), p(frame('first', 'left', 0.1, 'picture'), 'Lorem'), p(frame('side', 'right', 0.3), 'one'), p('Between'), p(frame('tall', 'left', 0.2, 'picture'), 'two'), p(frame('band', 'topBottom', 0.4), 'three'),
    p(frame('own', 'left', 0.5, 'picture'), frame('second', 'right', 0.6), 'four'), p(frame('top', 'topBottom', 0.2, 'picture'), frame('under', 'topBottom', 0.7), 'five')];
  const wrapped = { body: inner, cell: [{ type: 'table', content: [{ type: 'tableRow', content: [230, 230].map((w, i) => ({ type: 'tableCell', attrs: { colwidth: [w + 12] }, content: i ? [p('Next')] : inner })) }] }],
    columns: [{ type: 'columns', attrs: { count: 2 }, content: inner }], textbox: [p({ type: 'textBox', attrs: { width: 250, height: 700, wrap: 'left' }, content: inner }, 'Beside')] }[place];
  return { type: 'doc', content: [p('Head'), ...wrapped, p('End')] };
};
const frameOffsets = () => {
  const out = {};
  document.querySelector('.tiptap-host .tiptap').editor.state.doc.descendants((n) => { if (n.attrs.wrap && n.attrs.alt) out[n.attrs.alt] = [n.attrs.wrapOffsetY, n.attrs.wrap]; });
  return out;
};
async function pushedReopened(page, port, check, only = '') {
  const { fresh, save, calm, open } = filing(page, port);
  for (const [kind, place] of [['picture', 'body'], ['box', 'cell'], ['chart', 'columns'], ['shape', 'body'], ['picture', 'textbox']]) {
    if (only && !`${place} ${kind}`.includes(only)) continue;
    await fresh();
    await page.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(d), pushedDoc(kind, place));
    await calm();
    const was = await page.evaluate(frameOffsets), files = {}, off = [];
    // The DOCX export writes the pictures of a text box into its line.
    const formats = place === 'textbox' ? ['odt'] : ['docx', 'odt'];
    for (const format of formats) files[format] = await save(format);
    for (const format of formats) {
      let typed = null;
      for (const round of [1, 2, 3]) {
        await open(format, files[format], 'Lorem');
        const now = await page.evaluate(frameOffsets);
        for (const [name, [y, wrap]] of Object.entries(was)) {
          const [at, as] = now[name] ?? [];
          const held = name === 'typed' ? at > 0.5 && Math.abs(at - (typed ?? at)) < 0.02 : Math.abs((at ?? 0) - (y ?? 0)) < 0.02;
          if (!held || as !== wrap) off.push(`${format} ${round} ${name} ${at} ${as} for ${name === 'typed' ? typed ?? 'its line' : y}`);
          if (name === 'typed') typed = at;
        }
        if (round < 3) files[format] = await save(format);
      }
    }
    check(!off.length, `frames pushed down by another keep their offset over three saves (${kind}, ${place})${off.length ? ` (${off.join('; ')})` : ''}`);
  }
}

// Frames set above their paragraph's top: drawn at that top, as with offset 0, and keeping the
// offset over three saves and a move sideways; a move down starts from where they show.
const aboveDoc = (kind, place, up) => {
  const wide = place === 'body' ? 200 : 100, text = (t) => ({ type: 'text', text: t });
  const frame = (alt, wrap, y, k = kind) => ({ ...PUSHED_KINDS[k], attrs: { ...PUSHED_KINDS[k].attrs, alt, width: wide, height: 60, wrap, wrapOffsetY: up ? y : 0 } });
  const p = (...content) => ({ type: 'paragraph', attrs: { spaceBefore: 6 }, content });
  const inner = [p(text('Lorem')), p(frame('left', 'left', -0.8), text('Beside it runs the text of its paragraph. '.repeat(3))), p(text('Between. '.repeat(20))), p(frame('right', 'right', -0.3), text('Beside it runs the text of its paragraph. '.repeat(3))),
    p(text('Between. '.repeat(20))), p(frame('first', 'topBottom', 0, 'picture'), frame('band', 'topBottom', -1.2), text('Under both.'))];
  return { type: 'doc', content: [...(place === 'body' ? inner : [{ type: 'table', content: [{ type: 'tableRow', content: [260, 260].map((w, i) => ({ type: 'tableCell', attrs: { colwidth: [w] }, content: i ? [p(text('Next'))] : inner })) }] }]), p(text('End'))] };
};
const frameLayout = () => {
  const host = document.querySelector('.tiptap-host .tiptap'), top = host.getBoundingClientRect().top, out = [];
  const add = (r) => out.push([r.left, r.top - top, r.width]);
  for (const el of host.querySelectorAll('.image-rotor, .textbox-rotor')) add(el.getBoundingClientRect());
  for (const el of host.querySelectorAll('p')) {
    if (el.closest('.textbox-node')) continue;
    const range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement.closest('.textbox-node')) { range.selectNodeContents(n); for (const r of range.getClientRects()) if (r.width > 1) add(r); }
  }
  return out;
};
// A band's offset counts from its own paragraph, also where a side frame of the one before
// reaches down beside it.
async function bandBeside(page, port, check) {
  const { fresh, calm } = filing(page, port);
  const frame = (wrap, width, height, wrapOffsetY) => ({ ...PUSHED_KINDS.picture, attrs: { ...PUSHED_KINDS.picture.attrs, wrap, width, height, wrapOffsetY } });
  const p = (...content) => ({ type: 'paragraph', content }), text = (t) => ({ type: 'text', text: t });
  for (const spaceBefore of [0, 12]) {
    await fresh();
    await page.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(d),
      { type: 'doc', content: [p(frame('left', 140, 80, 0), text('One')), { ...p(frame('topBottom', 140, 40, 3), text('Two')), attrs: { spaceBefore } }, p(text('Three')), p(text('Four'))] });
    await calm();
    const y = await page.evaluate(() => {
      const ps = [...document.querySelectorAll('.tiptap-host .tiptap > p')], [side, band] = [...document.querySelectorAll('.tiptap-host .image-rotor')].map((e) => e.getBoundingClientRect());
      return { band: band.top - ps[0].getBoundingClientRect().bottom, side: side.bottom - ps[0].getBoundingClientRect().bottom };
    });
    check(y.side > 30 && Math.abs(y.band - 113.4) < 1.6, `a band 3cm under its paragraph's top beside a side frame of the one before, ${spaceBefore}pt above (${y.band.toFixed(1)}px, the side frame ends at ${y.side.toFixed(1)}px)`);
  }
}
async function aboveReopened(page, port, check) {
  const { fresh, save, calm, open } = filing(page, port);
  for (const [kind, place] of [['picture', 'body'], ['picture', 'cell'], ['box', 'body'], ['shape', 'cell'], ['chart', 'body']]) {
    const off = [], drawn = async (up) => {
      await fresh();
      await page.evaluate((d) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(d), aboveDoc(kind, place, up));
      await calm();
      return page.evaluate(frameLayout);
    };
    const same = (a, b) => a.length === b.length && a.every((r, i) => r.every((v, k) => Math.abs(v - b[i][k]) < 1.1));
    const plain = await drawn(false), was = await drawn(true), offsets = await page.evaluate(frameOffsets), files = {};
    if (!same(plain, was)) off.push(`drawn at ${was.slice(0, 4).map((r) => Math.round(r[1]))} for ${plain.slice(0, 4).map((r) => Math.round(r[1]))}`);
    for (const format of ['docx', 'odt']) files[format] = await save(format);
    for (const format of ['docx', 'odt']) for (const round of [1, 2, 3]) {
      await open(format, files[format], 'Lorem');
      const now = await page.evaluate(frameOffsets), at = await page.evaluate(frameLayout);
      for (const [name, [y, wrap]] of Object.entries(offsets)) if (Math.abs((now[name]?.[0] ?? 9) - y) > 0.011 || now[name][1] !== wrap) off.push(`${format} ${round} ${name} ${now[name]} for ${y}`);
      if (!same(was, at)) off.push(`${format} ${round} drawn at ${at.slice(0, 4).map((r) => Math.round(r[1]))} for ${was.slice(0, 4).map((r) => Math.round(r[1]))}`);
      if (round < 3) files[format] = await save(format);
    }
    await page.evaluate(() => {
      const { editor } = document.querySelector('.tiptap-host .tiptap');
      let at = -1;
      editor.state.doc.descendants((n, pos) => { if (n.attrs.alt === 'left') at = pos; });
      editor.chain().focus().setNodeSelection(at).run();
    });
    const y = async (key) => { await page.keyboard.press(key); return (await page.evaluate(frameOffsets)).left[0]; };
    const moved = [await y('ArrowRight'), await y('ArrowDown')];
    if (Math.abs(moved[0] + 0.8) > 0.011 || Math.abs(moved[1] - 0.1) > 0.011) off.push(`moved right and down to ${moved}`);
    check(!off.length, `frames above their paragraph keep their offset over three saves and stand at its top (${kind}, ${place})${off.length ? ` (${off.join('; ')})` : ''}`);
  }
}

// A pasted table over three pages, its cells filled to within half a pixel: every line, the
// repeated header's too, stands after saving and opening where it stood before.
async function tablesReopened(page, port, check) {
  const { fresh, save, calm, open } = filing(page, port);
  const text = (n) => `P${n} ${'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore '.repeat(3)}`;
  const rows = Array.from({ length: 16 }, (_, i) => `<tr><td>${text(2 * i)}</td><td>${text(2 * i + 1)}</td></tr>`).join('');
  const lines = () => {
    const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect()), out = [];
    for (const p of document.querySelectorAll('.tiptap-host td p, .tiptap-host th p')) {
      const range = document.createRange();
      range.selectNodeContents(p);
      for (const top of new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => r.top))) {
        const own = [...range.getClientRects()].filter((r) => r.top === top), i = sheets.findIndex((s) => top >= s.top - 1 && top < s.bottom);
        out.push([i + 1, Math.min(...own.map((r) => r.left)) - sheets[i]?.left, top - sheets[i]?.top, Math.max(...own.map((r) => r.right)) - sheets[i]?.left]);
      }
    }
    return out;
  };
  await fresh();
  await page.evaluate((html) => document.querySelector('.tiptap-host .tiptap').editor.view.pasteHTML(html),
    `<table><thead><tr><th>Name</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table>`);
  await calm();
  const was = await page.evaluate(lines), files = { docx: await save('docx'), odt: await save('odt') }, off = [];
  const heads = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host table')].filter((t) => t.textContent.startsWith('Name')).length);
  if (heads !== was.at(-1)[0] || heads < 3) off.push(`${heads} headers on ${was.at(-1)[0]} pages`);
  for (const format of ['docx', 'odt']) {
    await open(format, files[format], 'Lorem');
    const now = await page.evaluate(lines);
    const at = was.findIndex((a, i) => !now[i] || a.some((v, k) => Math.abs(v - now[i][k]) > 1));
    if (at >= 0 || now.length !== was.length) off.push(`${format}: ${now.length} lines for ${was.length}, line ${at} ${now[at]?.map(Math.round)} for ${was[at]?.map(Math.round)}`);
  }
  check(!off.length, `a pasted table stands after saving and opening where it stood before${off.length ? ` (${off.join('; ')})` : ''}`);
}

// A section counting from 1 again after an odd sheet: Word opens it on the next one, LibreOffice
// (an ODT) leaves a sheet blank, as either does where the section asks for a side.
async function restartsReopened(browser, page, port, check) {
  const { save, open } = filing(page, port);
  const file = (type, settings = '') => docx({ settings, body: ['one', 'two', 'three'].map((w, i) => p(run(w), i ? '<w:pageBreakBefore/>' : '')).join('') + section('nextPage') + p(run('anew')) + p(run('last'), '<w:pageBreakBefore/>'),
    last: `${sect(`<w:type w:val="${type}"/>`)}<w:pgNumType w:start="1"/>` });
  const shown = async () => {
    const [sheets, blank, at] = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.page-sheet')], anew = [...document.querySelectorAll('.tiptap-host .tiptap p')].find((e) => e.textContent === 'anew').getBoundingClientRect().top;
      return [all.length, all.findIndex((s) => s.classList.contains('blank')) + 1, all.findIndex((s) => anew < s.getBoundingClientRect().bottom) + 1];
    });
    const html = await vectorHtml(page), sheet = await browser.newPage();
    await sheet.setContent(html, { waitUntil: 'load' });
    const pdf = await sheet.pdf({ preferCSSPageSize: true }).catch(() => null); // Chromium alone prints to a file
    await sheet.close();
    return `${sheets} ${blank} ${at}${pdf ? ` ${pdfPages(pdf).length}` : ''}`;
  };
  const off = [], see = async (name, format, bytes, want) => {
    await open(format, bytes, 'last');
    const got = await shown();
    if (!want.startsWith(got)) off.push(`${name}: ${got} for ${want}`);
  };
  await see('a side asked for', 'docx', file('oddPage'), '6 4 5 6');
  await see('even pages of their own', 'docx', file('nextPage', '<w:evenAndOddHeaders/>'), '6 4 5 6');
  await see('opened', 'docx', file('nextPage'), '5 0 4 5');
  const saved = { docx: await save('docx'), odt: await save('odt') };
  for (const format of ['docx', 'odt']) await see(`saved as ${format}`, format, saved[format], '5 0 4 5');
  const parts = unzipSync(saved.odt);
  parts['settings.xml'] = strToU8(strFromU8(parts['settings.xml']).replace(/<config:config-item config:name="Edentext[^>]*>[^<]*<\/config:config-item>/g, ''));
  await see('an ODT as LibreOffice writes it', 'odt', Buffer.from(zipSync({ ...parts, mimetype: [parts.mimetype, { level: 0 }] })), '6 4 5 6');
  check(!off.length, `a DOCX section counting from 1 again opens on the next sheet, an ODT's on one of its number's side${off.length ? ` (${off.join('; ')})` : ''}`);
}

export async function docxPlaces(browser, port, check, pageErrors, only = null) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  collectErrors(page, pageErrors);
  for (const [name, c] of Object.entries(CASES)) {
    if (only && !name.includes(only)) continue;
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'places.docx', mimeType: 'application/octet-stream', buffer: docx(c.docx) });
    await page.waitForFunction((w) => document.querySelector('.tiptap')?.textContent.includes(w), Object.keys(c.at)[0]);
    await settle(page, true);
    const got = await page.evaluate(places, [Object.keys(c.at), Object.keys(c.lines ?? {})]);
    const off = [];
    for (const [w, [pg, x, y]] of Object.entries(c.at)) {
      const g = got.at[w];
      if (!g || g[0] !== pg || (x !== null && Math.abs(g[1] - x) > 0.6) || (y !== null && Math.abs(g[2] - y) > 0.6)) off.push(`${w} ${g?.map((v) => +v.toFixed(1))} for ${[pg, x, y]}`);
    }
    for (const [w, x] of Object.entries(c.lines ?? {})) if (!(Math.abs(got.second[w] - x) <= 0.6)) off.push(`second line of ${w} at ${got.second[w]?.toFixed(1)} for ${x}`);
    check(!off.length, `DOCX places: ${name}${off.length ? ` (${off.join('; ')})` : ''}`);
    await c.then?.(page, check);
  }
  if (!only || 'reopened'.includes(only)) await bandsReopened(page, port, check);
  if (!only || 'breaks reopened'.includes(only)) await breaksReopened(page, port, check);
  if (!only || 'pushed reopened'.includes(only)) await pushedReopened(page, port, check);
  if (!only || 'band beside'.includes(only)) await bandBeside(page, port, check);
  if (!only || 'above reopened'.includes(only)) await aboveReopened(page, port, check);
  if (!only || 'tables reopened'.includes(only)) await tablesReopened(page, port, check);
  if (!only || 'restarts reopened'.includes(only)) await restartsReopened(browser, page, port, check);
  await page.close();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await docxPlaces(browser, port, check, pageErrors, process.argv[2]);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
