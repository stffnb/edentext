// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The ribbon's font and size boxes over table cells and empty blocks, by mouse and keys:
// a format set in an empty cell, or over cells selected (dragged, Shift+click, Shift+arrow),
// reaches every selected cell, stays when the caret leaves and comes back, shows in the box
// and is what typing takes (emptyMark.ts, KeepCellSelection).
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/emptyMark.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, MOD, openApp, previewServer, settle } from '../browser.mjs';

const cellHtml = (text) => `<td><p>${text}</p></td>`;
const tableHtml = (rows) => `<table><tbody>${rows.map((r) => `<tr>${r.map(cellHtml).join('')}</tr>`).join('')}</tbody></table>`;
const DOC = `<p>Before</p>${tableHtml([['', ''], ['', '']])}<p>Middle</p>${tableHtml([['a0', 'a1', 'a2'], ['b0', 'b1', 'b2']])}<p>After</p><p></p><p></p><p>End</p>`;

export async function emptyMark(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'empty mark: ');
  const ed = 'document.querySelector(".tiptap-host .tiptap")?.editor';
  const fontBox = page.locator('.rb-combo-input[title="Font Name"]').first();
  const sizeBox = page.locator('.rb-combo-input[title="Font size"]').first();
  // The cell (table t, row r, column c) of the body, as a locator.
  const cell = (t, r, c) => page.locator('.tiptap-host .tiptap table').nth(t).locator('tr').nth(r).locator('td').nth(c);
  // A click on a point of the element nothing floats over (the table toolbar does).
  const clickIn = async (loc) => {
    await loc.scrollIntoViewIfNeeded();
    const at = await loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      for (let fy = 0.5; fy < 1; fy += 0.2) for (let fx = 0.1; fx < 1; fx += 0.1) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy;
        if (el.contains(document.elementFromPoint(x, y))) return { x, y };
      }
      return { x: r.left + 4, y: r.top + r.height / 2 };
    });
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(150);
  };
  const para = (text) => page.locator('.tiptap-host .tiptap p', { hasText: text }).first();
  // Each textblock's font attr and its text's own font, in document order.
  const model = () => page.evaluate(`(() => { const out = []; ${ed}.state.doc.descendants((n) => { if (!n.isTextblock) return true;
    const ts = n.firstChild?.marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
    out.push({ text: n.textContent, font: n.attrs.fontFamily, size: n.attrs.fontSize, run: ts.fontFamily ?? null, runSize: ts.fontSize ?? null,
      bold: (n.attrs.markRun ?? []).some((m) => m.type === 'bold') || !!n.firstChild?.marks.some((m) => m.type.name === 'bold') }); return false; }); return out; })()`);
  const typed = async (text) => { await page.keyboard.type(text); await page.waitForTimeout(150); };
  const pickFont = async (name) => {
    await fontBox.click();
    await page.locator('.rb-font-menu button', { hasText: name }).first().click();
    await page.waitForTimeout(200);
  };
  const typeInto = async (box, value) => { await box.click(); await box.fill(value); await box.press('Enter'); await page.waitForTimeout(200); };
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => !!document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.evaluate(`${ed}.commands.setContent(${JSON.stringify(DOC)})`);
    await settle(page, true);

    // A whole empty table dragged over, a font from the list, a size typed, bold.
    const a = await cell(0, 0, 0).boundingBox(), b = await cell(0, 1, 1).boundingBox();
    await page.mouse.click(a.x + 10, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    check(await page.evaluate(`'$anchorCell' in ${ed}.state.selection`), 'dragging over the empty table selects its cells');
    await pickFont('Courier New');
    await typeInto(sizeBox, '20');
    await page.keyboard.press(`${MOD}+b`);
    check(await fontBox.inputValue() === 'Courier New' && await sizeBox.inputValue() === '20', `the boxes show the cells' font and size (${await fontBox.inputValue()}, ${await sizeBox.inputValue()})`);
    let m = await model();
    check(m.slice(1, 5).every((c) => c.font === 'Courier New' && c.size === '20pt' && c.bold), `every empty cell carries font, size and bold (${JSON.stringify(m.slice(1, 5))})`);
    // Away and back: the box shows it, typing takes it.
    await clickIn(para('Middle'));
    await clickIn(cell(0, 1, 1));
    check(await fontBox.inputValue() === 'Courier New' && await sizeBox.inputValue() === '20', `back in a cell the boxes show its mark (${await fontBox.inputValue()}, ${await sizeBox.inputValue()})`);
    await typed('typed');
    const shown = await cell(0, 1, 1).locator('p').evaluate((p) => {
      // The typed text's own element: it now carries the mark's font too, a span around the bold.
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let el = p;
      while (w.nextNode()) if (w.currentNode.data.includes('typed')) { el = w.currentNode.parentElement; break; }
      return { family: getComputedStyle(p).fontFamily, size: getComputedStyle(p).fontSize, weight: getComputedStyle(el).fontWeight };
    });
    check(/Courier New/.test(shown.family) && Math.abs(parseFloat(shown.size) - 20 * 96 / 72) < 0.6 && +shown.weight >= 600,
      `typing there takes the mark (${JSON.stringify(shown)})`);

    // One empty cell at a caret, its font typed into the box.
    await clickIn(cell(0, 0, 0));
    await typeInto(fontBox, 'Georgia');
    await clickIn(para('Before'));
    await clickIn(cell(0, 0, 0));
    check(await fontBox.inputValue() === 'Georgia', `an empty cell keeps the font set at its caret (${await fontBox.inputValue()})`);
    await typed('g');
    m = await model();
    check(m[1].text === 'g' && m[1].font === 'Georgia' && m[1].bold, `typed text there is in it, still bold (${JSON.stringify(m[1])})`);

    // Cells with text: a column by Shift+click, a row by Shift+arrows.
    await clickIn(cell(1, 0, 1));
    await page.keyboard.down('Shift');
    await clickIn(cell(1, 1, 1));
    await page.keyboard.up('Shift');
    await pickFont('Verdana');
    m = await model();
    const second = m.filter((c) => /^[ab]\d$/.test(c.text));
    check(second.map((c) => c.run === 'Verdana').join() === 'false,true,false,false,true,false', `Shift+click over a column sets its cells' font, no other (${second.map((c) => c.run).join()})`);
    check(await fontBox.inputValue() === 'Verdana', 'the box shows the column\'s font');
    await clickIn(cell(1, 0, 0));
    await page.keyboard.press('End');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
    const cells = await page.evaluate(`'$anchorCell' in ${ed}.state.selection`);
    await typeInto(sizeBox, '14');
    m = await model();
    const row = m.filter((c) => /^a\d$/.test(c.text));
    check(cells && row.every((c) => c.runSize === '14pt' || c.size === '14pt'), `Shift+arrows across cells size every cell of the row (${row.map((c) => c.runSize ?? c.size).join()})`);

    // Two empty paragraphs selected with the text around them.
    await clickIn(para('After'));
    await page.keyboard.press('Home');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown');
    await pickFont('Trebuchet MS');
    await clickIn(para('Before'));
    m = await model();
    const tail = m.slice(-4);
    check(tail.slice(1, 3).every((c) => c.font === 'Trebuchet MS'), `the empty paragraphs of a selection keep its font (${tail.map((c) => c.font ?? c.run).join()})`);
    await page.keyboard.press(`${MOD}+z`);
    await page.waitForTimeout(200);
    m = await model();
    check(m.slice(-3, -1).every((c) => c.font !== 'Trebuchet MS'), 'undo takes the font off them again');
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
    await emptyMark(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}
