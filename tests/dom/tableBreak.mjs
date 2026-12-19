// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A long table of even rows across a page end: rows inserted or deleted above the break
// leave every row on a page's text area, none in a margin or the gap between sheets —
// at 100, 111 (device pixel ratio 2) and 150%, with a repeated header row and with a
// cell spanning rows above the break; and empty paragraphs with Enter and Backspace above one.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/tableBreak.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';

const ed = 'document.querySelector(".tiptap-host .tiptap").editor';
const WIDTHS = [1300, 1000, 800, 4200, 950, 1750];

const para = (text) => ({
  type: 'paragraph',
  attrs: { fontFamily: 'Helvetica', fontSize: '10pt' },
  ...(text ? { content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] } : {}),
});
const cell = (from, span = 1, text = '', extra = {}, type = 'tableCell') => ({
  type, attrs: { colspan: span, rowspan: 1, colwidth: WIDTHS.slice(from, from + span), ...extra }, content: [para(text)],
});
const emptyRow = () => ({ type: 'tableRow', content: WIDTHS.map((_, i) => cell(i)) });

// Text above the table, then a header, a merged row, a label row and many empty rows.
function tableDoc({ header = false, span = false } = {}) {
  const rows = [
    { type: 'tableRow', content: WIDTHS.map((_, i) => cell(i, 1, `H${i}`, {}, header ? 'tableHeader' : 'tableCell')) },
    { type: 'tableRow', content: [cell(0, 6)] },
    { type: 'tableRow', content: [cell(0, 5, 'Label'), cell(5)] },
  ];
  for (let i = 0; i < 70; i++) rows.push(emptyRow());
  if (span) {
    rows[8].content[0] = cell(0, 1, '', { rowspan: 3 });
    for (const r of [9, 10]) rows[r].content = rows[r].content.slice(1);
  }
  return {
    type: 'doc',
    content: [
      ...Array.from({ length: 12 }, (_, i) => para(i % 3 ? '' : `Paragraph ${i}`)),
      { type: 'table', attrs: header ? { repeatHeader: true } : {}, content: rows },
      para('After'),
    ],
  };
}

export async function tableBreak(browser, port, check, pageErrors) {
  for (const [zoom, dpr] of [[100, 1], [111, 2], [150, 1]]) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: dpr, locale: 'en-US', serviceWorkers: 'block' });
    collectErrors(page, pageErrors, `table break ${zoom}%: `);
    // Every body paragraph and row (not a spacer, not a nested table's) inside one page's text area,
    // in document px; and the spacer rows the page break placed.
    const misplaced = () => page.evaluate(() => {
      const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
      const root = getComputedStyle(document.documentElement);
      const px = (v, d) => parseFloat(root.getPropertyValue(v)) || d;
      const scale = sheets[0].width / document.querySelector('.page-sheet').offsetWidth;
      const [top, bottom] = [px('--user-margin-top', 96) * scale, px('--user-margin-bottom', 96) * scale];
      const rows = [...document.querySelectorAll('.tiptap-host .tiptap > p, .tiptap-host .tiptap tr:not([data-page-break-spacer])')]
        .filter((el) => !el.parentElement.closest('td, th'));
      const out = [];
      rows.forEach((tr, i) => {
        const r = tr.getBoundingClientRect();
        if (r.height < 1) return;
        if (!sheets.some((s) => r.top >= s.top + top - 1 && r.bottom <= s.bottom - bottom + 1)) {
          out.push(`${tr.tagName.toLowerCase()} ${i} at ${((r.top - sheets[0].top) / scale).toFixed(1)}px`);
        }
      });
      return out;
    });
    // Caret into the n-th row of the table (well above the first break), then a command.
    const onRow = (n, command) => page.evaluate(([n, command]) => {
      const e = document.querySelector('.tiptap-host .tiptap').editor;
      let at = -1;
      e.state.doc.descendants((node, pos) => { if (at < 0 && node.type.name === 'table') at = pos; return at < 0; });
      const table = e.state.doc.nodeAt(at);
      let p = at + 1;
      for (let r = 0; r < n; r++) p += table.child(r).nodeSize;
      e.chain().setTextSelection(p + 3)[command]().run();
    }, [n, command]);
    try {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await page.evaluate((z) => localStorage.setItem('edentext-zoom', String(z)), zoom);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(`!!${ed}`, null, { timeout: 60_000 });
      for (const variant of [{}, { header: true }, { span: true }]) {
        const name = `${variant.header ? 'with a repeated header' : variant.span ? 'with a cell spanning rows' : 'plain'} at ${zoom}%${dpr > 1 ? ` (DPR ${dpr})` : ''}`;
        await page.evaluate((doc) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(doc), tableDoc(variant));
        await settle(page, true, 60_000, 800);
        const opened = await misplaced();
        check(opened.length === 0, `a long table ${name} opens with every row on a page's text area (${opened.slice(0, 3).join(', ')})`);
        const steps = [];
        for (const command of ['addRowAfter', 'addRowAfter', 'addRowAfter', 'deleteRow', 'deleteRow', 'deleteRow', 'deleteRow']) {
          await onRow(14, command);
          await settle(page, true, 30_000, 600);
          const bad = await misplaced();
          if (bad.length) steps.push(`${command}: ${bad.slice(0, 2).join(', ')}`);
        }
        check(steps.length === 0, `rows added and deleted above the break of a table ${name} keep every row on a page's text area (${steps.slice(0, 2).join('; ')})`);
      }
      // Even paragraphs: a paragraph added or joined above the break moves the next page's first.
      await page.evaluate((doc) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(doc),
        { type: 'doc', content: Array.from({ length: 70 }, (_, i) => para(i % 5 ? '' : `Line ${i}`)) });
      await settle(page, true, 60_000, 800);
      const steps = [];
      for (const key of ['Enter', 'Enter', 'Backspace', 'Backspace', 'Backspace']) {
        await page.evaluate(() => {
          const e = document.querySelector('.tiptap-host .tiptap').editor;
          e.commands.focus();
          e.commands.setTextSelection(e.state.doc.resolve(0).posAtIndex(6) + 1);
        });
        await page.keyboard.press(key);
        await settle(page, true, 30_000, 600);
        const bad = await misplaced();
        if (bad.length) steps.push(`${key}: ${bad.slice(0, 2).join(', ')}`);
      }
      check(steps.length === 0, `paragraphs added and joined above a page break at ${zoom}% keep every paragraph on a page's text area (${steps.slice(0, 2).join('; ')})`);
    } finally {
      await page.evaluate(() => localStorage.removeItem('edentext-zoom')).catch(() => {});
      await page.close();
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await tableBreak(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}
