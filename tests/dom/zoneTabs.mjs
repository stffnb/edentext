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
