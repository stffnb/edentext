// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A long table of even rows across a page end: rows inserted or deleted above the break
// leave every row on a page's text area, none in a margin or the gap between sheets —
// at 100, 111 (device pixel ratio 2) and 150%, with a repeated header row and with a
// cell spanning rows above the break; and empty paragraphs with Enter and Backspace above one.
// `cutTable`: a table running over several pages of a columns section takes every table
// command as one table, and one undo takes it back once the pages have cut it anew.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/tableBreak.mjs`,
// the second check only with DOM_CASE=cut.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, MOD, openApp, previewServer, settle } from '../browser.mjs';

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
      await page.waitForFunction(() => !!document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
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

const ROWS = 170;
const cutDoc = () => ({
  type: 'doc',
  content: [
    para('Before'),
    { type: 'columns', attrs: { count: 2 }, content: [
      { type: 'table', attrs: { marginLeft: 0, marginRight: 2 }, content: Array.from({ length: ROWS }, (_, r) => ({ type: 'tableRow', content: ['a', 'b', 'c'].map((c) => ({
        type: 'tableCell', attrs: { colspan: 1, rowspan: 1 }, content: [para(`${c}${r}`), ...(c === 'b' && r % 3 === 0 ? [para('more'), para('lines')] : [])] })) })) },
      para('Tail'),
    ] },
    para('After'),
    para('Last'),
  ],
});

export async function cutTable(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'cut table: ');
  const calm = () => settle(page, true, 60_000, 700);
  // The first table with its parts joined, and the whole document as the reader has it.
  const read = () => page.evaluate(() => {
    const parts = [], blocks = [];
    const take = (b) => {
      const { joinPrev, sectionBreak, breakBefore, ...attrs } = b.attrs ?? {}, last = blocks.at(-1);
      if (joinPrev && last?.type === b.type) last.content.push(...(b.content ?? []));
      else blocks.push({ type: b.type, attrs, content: [...(b.content ?? [])] });
      if (b.type === 'table' && (joinPrev ? parts.length : !parts.length)) parts.push({ ...b, attrs });
    };
    for (const b of document.querySelector('.tiptap-host .tiptap').editor.getJSON().content) (b.type === 'columns' ? b.content : [b]).forEach(take);
    const same = (f) => new Set(parts.map((p) => JSON.stringify(f(p)))).size <= 1;
    const rows = parts.flatMap((p) => p.content);
    return {
      doc: JSON.stringify(blocks), order: blocks.map((b) => b.type === 'table' ? `T${b.content.length}` : JSON.stringify(b).match(/"text":"([^"]*)"/)?.[1] ?? '').join(' '),
      parts: parts.length, attrs: parts[0]?.attrs, evenAttrs: same((p) => p.attrs), rows: rows.length,
      cells: [...new Set(rows.map((r) => r.content.length))], widths: [...new Set(rows.map((r) => JSON.stringify(r.content.map((c) => c.attrs.colwidth))))],
      heights: [...new Set(rows.map((r) => r.attrs.height ?? r.attrs.rowHeight ?? r.attrs.minHeight ?? null))], fills: [...new Set(rows.flatMap((r) => r.content.map((c) => c.attrs.backgroundColor)))],
      lit: document.querySelectorAll('.tiptap-host .tiptap .tableWrapper.ProseMirror-selectednode').length,
      drawn: [...new Set([...document.querySelectorAll('.tiptap-host .tiptap .tableWrapper > table')].map((t) => Math.round(t.getBoundingClientRect().width)))],
    };
  });
  const caret = (text) => page.evaluate((text) => {
    const e = document.querySelector('.tiptap-host .tiptap').editor;
    let at = -1;
    e.state.doc.descendants((n, pos) => { if (n.isText && n.text === text) at = pos; });
    e.view.focus();
    e.chain().setTextSelection(at + 1).scrollIntoView().run();
  }, text);
  const command = (name, ...args) => page.evaluate(([name, args]) => document.querySelector('.tiptap-host .tiptap').editor.commands[name](...args), [name, args]);
  const cellBox = async (text) => { await caret(text); await page.waitForTimeout(300); return page.locator('.tiptap-host .tiptap td', { has: page.getByText(text, { exact: true }) }).last().boundingBox(); };
  const MID = `a${ROWS - 10}`;
  const all = (s) => s.parts > 1 && s.rows === ROWS && s.evenAttrs && s.drawn.length <= 2 && Math.max(...s.drawn) - Math.min(...s.drawn) <= 1;
  const pressed = async (key) => { await page.keyboard.press(`${MOD}+${key}`); await page.waitForTimeout(200); };
  const whole = async () => { await caret(MID); await command('selectTable'); };
  let undragged = [], dragged = [], columnLit = 0;
  const firstCells = () => page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap .tableWrapper > table')].map((t) => Math.round(t.querySelector('tr > *').getBoundingClientRect().width)));
  const column = async () => { await caret(MID); await command('selectColumn'); };
  const steps = {
    'a column more': [() => command('addColumnAfter'), (s) => all(s) && `${s.cells}` === '4'],
    'the alignment': [() => command('setTableAlign', 'right'), (s, b) => all(s) && s.attrs.marginLeft > b.attrs.marginLeft],
    'a style': [() => command('setTableStyle', 'Simple Grid'), (s) => all(s) && s.attrs.tableStyle === 'Simple Grid'],
    'a dragged column edge': [async () => {
      const box = await cellBox(MID), x = box.x + box.width, y = box.y + box.height / 2;
      undragged = await firstCells();
      await page.mouse.move(x - 12, y); await page.mouse.move(x - 1, y, { steps: 4 });
      await page.mouse.down(); await page.mouse.move(x + 20, y, { steps: 5 });
      dragged = await firstCells();
      await page.mouse.up();
    }, (s, b) => all(s) && dragged.length > 1 && Math.min(...dragged) > undragged[0] + 5 && Math.max(...dragged) - Math.min(...dragged) <= 1 && s.widths.length === 1 && s.widths[0] !== b.widths[0]],
    'autofit to the content': [() => command('autofitContent'), (s, b) => all(s) && s.widths.length === 1 && s.drawn[0] < b.drawn[0]],
    'a table width': [() => command('setTableWidth', 4), (s, b) => all(s) && s.drawn[0] < b.drawn[0]],
    'an indent': [() => command('setTableIndent', 1), (s, b) => all(s) && s.attrs.marginLeft !== b.attrs.marginLeft],
    'even rows': [async () => { await whole(); await command('distributeRows'); }, (s) => all(s) && s.heights.length === 1 && s.heights[0] != null],
    'a cell colour': [async () => { await whole(); await command('setCellAttribute', 'backgroundColor', '#ffcc00'); }, (s) => all(s) && `${s.fills}` === '#ffcc00'],
    'a font size': [async () => { await whole(); await command('setFontSize', '7pt'); }, (s) => all(s) && (s.doc.match(/"fontSize":"7pt"/g) ?? []).length >= ROWS * 3],
    'a column in bold, then in red': [async () => {
      await column(); await command('toggleBold'); await page.waitForTimeout(900); await command('setColor', '#ff0000'); await page.waitForTimeout(900);
      columnLit = await page.evaluate(() => document.querySelectorAll('.tiptap-host .tiptap .selectedCell').length);
    }, (s) => all(s) && columnLit === ROWS && (s.doc.match(/"#FF0000"/g) ?? []).length === ROWS, 2],
    'Delete Table': [() => command('deleteTable'), (s) => s.parts === 0],
    'Cut': [async () => { await whole(); await pressed('x'); }, (s) => s.parts === 0],
    'a paste of it': [async () => { await caret('Last'); await pressed('v'); }, (s, b) => (s.order.match(/T\d+/g) ?? []).length === (b.order.match(/T\d+/g) ?? []).length + 1 && (s.order.match(/T\d+/g) ?? []).every((t) => t === `T${ROWS}`)],
    'a drag at the handle': [async () => {
      await page.locator('.tiptap-host .tiptap td p', { hasText: /^a1$/ }).first().click();
      const handle = page.locator('.table-move-handle[data-overlay]'), grip = await handle.boundingBox();
      await handle.click();
      const drop = await page.locator('.tiptap-host .tiptap > p', { hasText: /^Before$/ }).boundingBox();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(grip.x + 20, grip.y + 20, { steps: 4 });
      await page.mouse.move(drop.x + 10, drop.y + 3, { steps: 12 }); await page.mouse.move(drop.x + 9, drop.y + 3);
      await page.mouse.up();
    }, (s) => s.order.startsWith(`T${ROWS} Before`)],
  };
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => !!document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.evaluate((doc) => document.querySelector('.tiptap-host .tiptap').editor.chain().setMeta('addToHistory', false).setContent(doc).run(), cutDoc());
    await calm();
    const start = await read();
    check(start.parts > 1, `a long table in a columns section runs over several pages (${start.parts} parts)`);
    await whole();
    const { lit } = await read();
    check(lit === start.parts, `a table selected whole shows every part as selected (${lit} of ${start.parts})`);
    for (const [name, [run, holds, undos = 1]] of Object.entries(steps)) {
      if (process.env.DOM_ONLY && !name.includes(process.env.DOM_ONLY)) continue;
      const before = await read();
      await caret(MID);
      await run();
      await calm();
      const now = await read();
      const { doc: _d, ...shown } = now;
      check(now.doc !== before.doc && holds(now, before), `${name} reaches every part of a table cut by pages (${JSON.stringify(shown).replace(/"attrs.*?},/, '').slice(0, 400)})`);
      for (let i = 0; i < undos; i++) await command('undo');
      await calm();
      const back = await read();
      check(back.doc === before.doc, `${undos > 1 ? undos : 'one'} undo takes ${name} back after the pages cut the table anew (${back.order}; ${back.parts} parts)`);
      if (back.doc !== before.doc) { await page.evaluate((doc) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(doc), cutDoc()); await calm(); }
    }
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
    if (process.env.DOM_CASE !== 'cut') await tableBreak(browser, port, check, pageErrors);
    await cutTable(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}
