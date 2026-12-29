// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Typing goes on in the text: after a mouse click on the ribbon, the quick access bar or the
// status bar, while the keyboard, a menu, a field and a tap keep the focus where they put it.
// run.mjs calls it; `node tests/dom/typingGoesOn.mjs` runs it alone. The chrome sweep
// (chrome.mjs) holds the same rule for every control of the ribbon.
import { checker, openApp, previewServer, settle, until } from '../browser.mjs';

const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });
const row = (...texts) => ({ type: 'tableRow', content: texts.map((x) => ({ type: 'tableCell', content: [para(x)] })) });

async function load(page, content) {
  await page.evaluate((doc) => {
    document.querySelector('.tiptap').editor.commands.setContent(doc);
  }, { type: 'doc', content });
  await settle(page);
}
const text = (page) => page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent);
const caret = (page, at) => page.evaluate(async (pos) => {
  const { editor } = document.querySelector('.tiptap');
  editor.view.focus();
  editor.commands.setTextSelection(pos);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}, at);

export async function chromeFocus(page, check) {
  await page.evaluate(() => {
    localStorage.setItem('edentext-quick-access', JSON.stringify({ position: 'above', commands: ['formattingMarks'] }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'edentext-quick-access' }));
  });
  await load(page, [para('Start'), { type: 'table', content: [row('one', 'two'), row('three', 'four')] }, para('end')]);
  const tab = (id) => page.locator(`.ribbon-tab[data-tab="${id}"]`).click();
  const at = () => page.evaluate(() => {
    const a = document.activeElement;
    return a?.closest('.tiptap') ? 'text' : a?.matches('input:not([type="range"])') ? 'field' : a?.closest('.ribbon, .statusbar') ? 'control' : 'nowhere';
  });
  const inText = () => until(async () => await at() === 'text', 2000);
  // Each click types a letter behind it: it must reach the text and press nothing again.
  const typesAfter = async (name, press) => {
    await caret(page, 6);
    const before = await text(page);
    await press();
    await page.waitForTimeout(150);
    await page.keyboard.type('x ');
    check(await until(async () => await text(page) === before.replace('Start', 'Startx '), 2000), `keys after ${name} go to the text (${JSON.stringify((await text(page)).slice(0, 12))}, focus ${await at()})`);
    await load(page, [para('Start'), { type: 'table', content: [row('one', 'two'), row('three', 'four')] }, para('end')]);
  };
  const cmd = (id) => page.locator(`.ribbon-body [data-cmd="${id}"]`).click();
  await typesAfter('a ribbon tab', () => tab('view'));
  for (const id of ['ruler', 'ruler', 'fieldShadings', 'zoomIn', 'zoomReset']) await typesAfter(id, () => cmd(id));
  await tab('home');
  for (const id of ['formattingMarks', 'formattingMarks']) await typesAfter(id, () => cmd(id));
  await typesAfter('a quick access button', () => page.locator('[data-pin="formattingMarks"]').click());
  await page.locator('[data-pin="formattingMarks"]').click();
  await typesAfter('the status bar’s zoom button', () => page.locator('.statusbar .zoom-btn').first().click());
  await typesAfter('the zoom slider let go of beside it', async () => {
    const b = await page.locator('.zoom-slider').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 8, b.y - 40, { steps: 3 });
    await page.mouse.up();
  });
  await page.evaluate(() => { const z = document.querySelector('.zoom-slider'); z.value = '100'; z.dispatchEvent(new Event('input', { bubbles: true })); });
  await typesAfter('the File menu opened and left with Escape', async () => {
    await page.locator('.ribbon-tab-file').click();
    await page.waitForTimeout(100);
    await page.keyboard.press('Escape');
  });
  await typesAfter('a command found by its name and Enter', async () => {
    for (let i = 0; i < 2; i++) {
      await page.locator('.cmd-search input').click();
      await page.keyboard.type('Ruler');
      await page.locator('#cmd-search-ruler').waitFor();
      await page.keyboard.press('Enter');
      await inText();
    }
  });

  // A cell selection outlives the click.
  await page.evaluate(() => {
    const { editor } = document.querySelector('.tiptap');
    const cells = [];
    editor.state.doc.descendants((n, p) => { if (n.type.name === 'tableCell') cells.push(p); });
    editor.view.focus();
    editor.commands.setCellSelection({ anchorCell: cells[0], headCell: cells[2] });
  });
  await tab('view');
  await cmd('ruler');
  check(await inText() && await page.evaluate(() => !!document.querySelector('.tiptap').editor.state.selection.$anchorCell), 'a click on a view switch keeps the cells selected');
  await cmd('ruler');
  await page.waitForTimeout(200);

  // What keeps the focus: a menu and its Escape by keyboard, a button pressed by a key, a field.
  await page.locator('.ribbon-body [data-cmd="ruler"]').focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  check(await at() === 'control', 'Space on a ribbon button leaves the focus on it');
  await page.keyboard.press('Space');
  await tab('insert');
  await page.locator('.table-trigger').click();
  await page.waitForTimeout(200);
  check(await at() !== 'text' && await page.locator('.table-trigger[aria-expanded="true"]').count() === 1, 'an open picker does not hand the keys to the text');
  await page.keyboard.press('Escape');
  check(await inText() && await page.locator('.table-trigger[aria-expanded="false"]').count() === 1, 'Escape closes it and does');
  await tab('home');
  await page.locator('.ribbon-body input:visible').first().click();
  await page.waitForTimeout(200);
  check(await at() === 'field', 'a field in the ribbon keeps the focus');
  await page.keyboard.press('Escape');

  // A tap must not bring up the screen keyboard.
  await caret(page, 6);
  await tab('view');
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    document.activeElement?.blur();
    const b = document.querySelector('.ribbon-body [data-cmd="ruler"]');
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  });
  await page.waitForTimeout(200);
  check(await at() !== 'text', 'a tap leaves the text without the focus');
  await cmd('ruler');

  // In a header the keys go back to the header.
  await tab('insert');
  await cmd('header');
  if (await page.locator('.ribbon-menu button:visible').count()) await page.locator('.ribbon-menu button:visible').first().click();
  await page.waitForSelector('.hf-active .tiptap');
  await tab('view');
  await cmd('ruler');
  check(await until(() => page.evaluate(() => !!document.activeElement?.closest('.hf-active .tiptap')), 2000), 'with a header open the keys go back to the header');
  await cmd('ruler');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    localStorage.removeItem('edentext-quick-access');
    window.dispatchEvent(new StorageEvent('storage', { key: 'edentext-quick-access' }));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page, pageErrors } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await settle(page, true);
    await chromeFocus(page, check);
  } catch (err) {
    check(false, `typing goes on threw: ${err.message ?? err}`);
  } finally {
    check(pageErrors.length === 0, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
