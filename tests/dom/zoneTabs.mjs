// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A shown header lays its tabs out as the opened one does (layOutZoneTabs beside the tab stop
// plugin). run.mjs calls it; alone: `DOM_PORT=n node tests/dom/zoneTabs.mjs`.
import { pathToFileURL } from 'node:url';
import { answerUnsaved, checker, collectErrors, devServer, openApp, settle } from '../browser.mjs';
import { docx } from './zoneHoles.mjs';

const LONG = '27. December 2026 at noon, a longer value';
// Stop (cm), its kind and the text behind the tab; the text is 17 cm wide.
const CASES = [
  [8.5, 'center', 'Mid'], [8.5, 'center', LONG], [15.8, 'center', LONG], [16.8, 'center', LONG], [17, 'right', LONG],
  [16, 'decimal', '1.5'], [16, 'decimal', '1234.56'], [16.8, 'decimal', '1234.567891'], [8, 'decimal', '1234.56'], [8, 'decimal', 'no number'], [16, 'decimal', LONG],
  [18, 'right', 'past'], [18.5, 'center', 'past'], [16, 'right', LONG.repeat(3)], [8.5, 'center', LONG.repeat(3)],
  [8, 'decimal', '1.234,56'], [8, 'decimal', '1,234.56'], [8, 'decimal', '1.234.567'],
];
const endOf = (rows, text) => rows[CASES.findIndex((c) => c[0] === 8 && c[2] === text)]?.[1];
const para = (t, pr) => `<w:p><w:pPr>${pr}</w:pPr><w:r><w:t>L</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>${t}</w:t></w:r></w:p>`;
const header = (more = '') => CASES.map(([cm, kind, t]) => para(t, `${more}<w:tabs><w:tab w:val="${kind}" w:pos="${Math.round(cm * 567)}"/></w:tabs>`)).join('');

// Where each header line's text behind the tab starts and ends, cm from the line's start, and its lines and the paragraph's.
const OPEN = '.hf-zone.hf-header .tiptap[contenteditable="true"]';
const read = (in_) => {
  const zone = document.querySelector(in_ ?? '.hf-zone.hf-header'), k = document.querySelector('.page-sheet').getBoundingClientRect().width / 21;
  return [...zone.querySelectorAll('p')].filter((p) => p.textContent.includes('\t') && !p.querySelector('p')).map((p) => {
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), range = document.createRange();
    let seen = false, set = false;
    while (walk.nextNode()) {
      const n = walk.currentNode, at = seen ? 0 : n.data.indexOf('\t') + 1;
      if (at || n.data.includes('\t')) seen = true;
      if (!seen || at >= n.data.length) continue;
      if (!set) { range.setStart(n, at); set = true; }
      range.setEnd(n, n.data.length);
    }
    const rects = [...range.getClientRects()].filter((r) => r.width), left = p.getBoundingClientRect().left;
    return [(Math.min(...rects.map((r) => r.left)) - left) / k, (Math.max(...rects.map((r) => r.right)) - left) / k, Math.round((Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top))) / 20), Math.round(p.offsetHeight / 20)].map((v) => +v.toFixed(2));
  });
};

// Lines on the default stops (1.27 cm): the text before the tab, and what the paragraph has.
const TEXTS = ['Mi', 'Milwauke', 'Milwaukee off', 'Milwaukee offici', 'Milwaukee office numbe', 'Milwaukee office number an'];
const KINDS = {
  'no indent': '', indented: '<w:ind w:left="400"/>', 'right to left': '<w:bidi/>', hanging: '<w:ind w:left="900" w:hanging="500"/>', 'behind its last stop': '<w:tabs><w:tab w:val="left" w:pos="300"/></w:tabs>',
  'indented, with a stop': '<w:tabs><w:tab w:val="left" w:pos="1500"/></w:tabs><w:ind w:left="400"/>', centred: '<w:jc w:val="center"/>', 'right-aligned, with a stop': '<w:tabs><w:tab w:val="left" w:pos="3000"/></w:tabs><w:jc w:val="right"/>',
};
const line = (t, pr) => `<w:p><w:pPr>${pr}</w:pPr><w:r><w:t>${t}</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>X</w:t></w:r></w:p>`;
const plain = Object.values(KINDS).flatMap((pr) => TEXTS.map((t) => line(t, pr))).join('');
const table = `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="9000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="9000" w:type="dxa"/></w:tcPr>${plain}</w:tc></w:tr></w:tbl>`;

// Lines beside a box of 3 x 5 cm at the margin, in centimetres from it: where the text behind the tab
// belongs, its end for a stop under the box at the right.
const BESIDE = [['right', 17, 'Page 1'], ['right', 15, 'Page 1'], ['right', 12, 'Page 1'], ['center', 8.5, 'Middle'], ['center', 14.5, 'Middle text'], ['decimal', 16, '12.50'], ['decimal', 9, '12.50']];
const DRAW = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape', emu = (cm) => cm * 360000;
const square = (side) => `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>${side}</wp:align></wp:positionH>`
  + `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${emu(3)}" cy="${emu(5)}"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="1" name="Box"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="${DRAW}"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/>`
  + `<a:ext cx="${emu(3)}" cy="${emu(5)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent><w:p/></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
const besideBox = (side) => `<w:p>${square(side)}</w:p>${BESIDE.map(([kind, cm, t]) => para(t, `<w:tabs><w:tab w:val="${kind}" w:pos="${Math.round(cm * 567)}"/></w:tabs>`)).join('')}`;
// A line's place off, or its second line; the decimals take half a centimetre behind the sign.
const offBeside = (rows, side) => BESIDE.flatMap(([kind, cm, t], i) => {
  const [from, to, , lines] = rows[i] ?? [], tail = kind === 'decimal' ? 0.42 : kind === 'center' ? (to - from) / 2 : 0;
  const want = side === 'right' ? Math.min(cm + tail, 14) : Math.min(cm + tail, 17);
  return lines === 1 && Math.abs(to - want) < 0.07 ? [] : [[kind, cm, t, rows[i]]];
});
// What stands before a decimal stop, where a comma and where a point is the language's sign.
const AMOUNTS = [
  ['396,84', '396'], ['12.480', '12.480', '12'], ['12,480', '12', '12,480'], ['1.50', '1'], ['(12.480)', '(12.480', '(12'], ['-12.480,00', '-12.480'],
  ['396 EUR', '396'], ['12.480 EUR', '12.480', '12'], ['EUR 12,50', 'EUR 12'], ['12 %', '12'], ['31.12.2026', '31.12.2026'], ['12:30', '12'], ['12 480,50', '12 480'], ['none', 'none'],
];
const AT9 = '<w:tab w:val="decimal" w:pos="5103"/>';
// Last, another amount of the paragraph tells.
const amounts = AMOUNTS.map(([t]) => para(t, `<w:tabs>${AT9}</w:tabs>`)).join('')
  + `<w:p><w:pPr><w:tabs>${AT9}<w:tab w:val="decimal" w:pos="7938"/></w:tabs></w:pPr><w:r><w:t>L</w:t></w:r><w:r><w:tab/><w:t>12.480</w:t><w:tab/><w:t>1.50</w:t></w:r></w:p>`;
// How far (cm) from the stop at 9 cm each line's `want` ends.
const offStop = ([want, in_]) => {
  const k = document.querySelector('.page-sheet').getBoundingClientRect().width / 21;
  return [...document.querySelector(in_).querySelectorAll('p')].filter((p) => p.textContent.includes('\t')).map((p, i) => {
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), chars = [], range = document.createRange();
    while (walk.nextNode()) for (let j = 0; j < walk.currentNode.length; j++) chars.push([walk.currentNode, j]);
    const [n, j] = chars[p.textContent.indexOf('\t') + want[i].length];
    range.setStart(n, j); range.setEnd(n, j + 1);
    return Math.round(((range.getBoundingClientRect().right - p.getBoundingClientRect().left) / k - 9) * 100) / 100;
  });
};

export async function zoneTabs(browser, port, check, pageErrors) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 1300 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  collectErrors(page, pageErrors, 'header tabs: ');
  await answerUnsaved(page);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    const compare = async (name) => {
      const shown = await page.evaluate(read);
      const zone = page.locator('.hf-zone.hf-header').first();
      await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
      await page.waitForSelector(OPEN);
      await settle(page);
      const open = await page.evaluate(read, OPEN);
      const off = CASES.flatMap((c, i) => (shown[i]?.every((v, j) => Math.abs(v - open[i][j]) < 0.05) ? [] : [[...c, shown[i], open[i]]]));
      check(shown.length === CASES.length && !off.length, `${name}: a shown header's tabs stand as the opened one's (off: ${JSON.stringify(off)})`);
      // Cents end at one place however the thousands are grouped; a grouped whole number ends at the stop.
      const ends = [shown, open].map((rows) => ['1234.56', '1.234,56', '1,234.56', '1.234.567'].map((t) => endOf(rows, t)));
      check(ends.every(([plain, de, en, whole]) => Math.abs(de - plain) < 0.05 && Math.abs(en - plain) < 0.05 && (name.includes('right to left') || Math.abs(whole - 8) < 0.05)), `${name}: grouped numbers line up at a decimal stop (${JSON.stringify(ends)})`);
      await page.keyboard.press('Escape');
    };
    for (const [kind, side] of [['header', 'right'], ['header', 'left'], ['footer', 'right'], ['footer', 'left']]) {
      const text = `B${kind}${side}`, sel = `.hf-zone.hf-${kind}`, open = `${sel} .tiptap[contenteditable="true"]`;
      await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'x.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: docx(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`, [[kind, 'default', besideBox(side)]]) });
      await page.waitForFunction((text) => document.querySelector('.tiptap-host .tiptap').textContent.startsWith(text), text, { timeout: 30_000 });
      await settle(page, true);
      const shown = offBeside(await page.evaluate(read, sel), side), zone = page.locator(sel).first();
      await zone.dispatchEvent('dblclick');
      await page.waitForSelector(open);
      await settle(page);
      const live = offBeside(await page.evaluate(read, open), side);
      check(!shown.length && !live.length, `a ${kind}'s text at a tab stop beside a box at the ${side} keeps its line and ends before it (shown off: ${JSON.stringify(shown)}, opened: ${JSON.stringify(live)})`);
      await page.keyboard.press('Escape');
    }
    // The table ends its header: opening it, WebKit's focus came between a command and its transaction.
    for (const [name, xml] of [['lines', plain], ['a table', table]]) {
      const text = `D${name}`;
      await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'x.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: docx(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>${xml}`, [['header', 'default', xml]]) });
      await page.waitForFunction((text) => document.querySelector('.tiptap-host .tiptap').textContent.startsWith(text), text, { timeout: 30_000 });
      await settle(page, true);
      const [shown, body] = [await page.evaluate(read), await page.evaluate(read, '.tiptap-host .tiptap')];
      const zone = page.locator('.hf-zone.hf-header').first();
      await zone.dblclick({ position: { x: 60, y: 30 }, timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
      await page.waitForSelector(OPEN);
      await settle(page);
      const open = await page.evaluate(read, OPEN), names = Object.keys(KINDS).flatMap((k) => TEXTS.map((t) => `${k}: ${t}`));
      const off = (rows) => names.flatMap((n, i) => (Math.abs(rows[i]?.[0] - body[i]?.[0]) < 0.04 ? [] : [`${n} ${rows[i]?.[0]} for ${body[i]?.[0]}`])).slice(0, 6);
      check(!off(shown).length && !off(open).length, `default tab stops, ${name}: a header has them where the text has (shown: ${JSON.stringify(off(shown))}, opened: ${JSON.stringify(off(open))})`);
      const want = names.flatMap((n, i) => (/^(no indent|behind)/.test(n) && !/stop: Mi$/.test(n) && Math.abs(body[i][0] / 1.27 - Math.round(body[i][0] / 1.27)) > 0.03 ? [`${n} ${body[i][0]}`] : []));
      check(!want.length, `default tab stops, ${name}: the text behind the tab stands on one (${JSON.stringify(want)})`);
      await page.keyboard.press('Escape');
    }
    for (const [name, text, more] of [['from a DOCX, right to left', 'P0', '<w:bidi/>'], ['from a DOCX', 'P1', '']]) {
      await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'x.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: docx(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>${header(more)}`, [['header', 'default', header(more)]]) });
      await page.waitForFunction((text) => document.querySelector('.tiptap-host .tiptap').textContent.startsWith(text), text, { timeout: 30_000 });
      await settle(page, true);
      await compare(name);
      if (more) continue;
      // Past the line end a segment ends or is centred at its stop, on the one line it had.
      const [right, middle] = (await page.evaluate(read, '.tiptap-host .tiptap')).slice(11, 13);
      check(Math.abs(right[1] - 18) < 0.06 && Math.abs((middle[0] + middle[1]) / 2 - 18.5) < 0.06 && right[3] === 1 && middle[3] === 1, `text behind a stop past the line end stands at it on its line (${JSON.stringify([right, middle])})`);
    }
    // An amount that does not tell its decimal sign goes by the language, a changed one at once.
    const load = async (text, xml) => {
      await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'x.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: docx(`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>${xml}`, [['header', 'default', xml]]) });
      await page.waitForFunction((text) => document.querySelector('.tiptap-host .tiptap').textContent.startsWith(text), text, { timeout: 30_000 });
      await settle(page, true);
    };
    await load('P2', amounts);
    for (const [lang, label, col] of [['de', 'Deutsch', 1], ['en', 'English (US)', 2]]) {
      await page.click('.statusbar .lang-picker');
      await page.locator('.menu-layer > .cm-menu').getByRole('menuitemcheckbox', { name: label, exact: true }).first().click();
      await page.waitForFunction((l) => localStorage.getItem('edentext-doc-language') === l, lang);
      await settle(page, true);
      const want = [...AMOUNTS.map((a) => a[col] ?? a[1]), '12'];
      for (const in_ of ['.tiptap-host .tiptap', '.hf-zone.hf-header']) {
        const by = await page.evaluate(offStop, [want, in_]);
        check(by.length === want.length && by.every((v) => Math.abs(v) < 0.05), `${lang}, ${in_}: amounts stand at a decimal stop by the language's sign (cm off: ${JSON.stringify(by)})`);
      }
    }
    await load('P1', header());
    // In any other document a stop past the line end is drawn at it.
    await page.waitForTimeout(1500);
    await page.evaluate(() => { localStorage.setItem('edentext-spacing-model', 'add'); localStorage.removeItem('edentext-rules-outside'); });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => /^P1/.test(document.querySelector('.tiptap-host .tiptap')?.textContent ?? ''), null, { timeout: 30_000 });
    await settle(page, true);
    check(await page.evaluate(() => !document.querySelector('[data-spacing-model="max"], [data-rules-outside]')), 'the document counts as no Word document');
    await compare('from another document');
  } finally { await context.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DOM_PORT ?? 4951), { check, failures } = checker(), pageErrors = [];
  const server = await devServer(port), { browser } = await openApp(port);
  try {
    await zoneTabs(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
