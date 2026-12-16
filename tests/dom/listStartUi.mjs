// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A list style starting at 3: a list without a start of its own shows 3, Set Numbering Value
// offers 3, the context menu's Restart Numbering makes it start at 1 on the page, and that
// explicit 1 outlives a reload. run.mjs calls it; `node tests/dom/listStartUi.mjs` runs it alone.
import { checker, openApp, previewServer, settle } from '../browser.mjs';

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const list = (attrs, text) => ({ type: 'orderedList', attrs: { listStyleName: 'From3', ...attrs },
  content: [{ type: 'listItem', content: [para(text)] }, { type: 'listItem', content: [para(`${text} 2`)] }] });

export async function listStartUi(page, check) {
  await page.evaluate(([doc]) => {
    localStorage.clear();
    localStorage.setItem('edentext-styles', JSON.stringify({ paragraph: {}, list: { From3: { name: 'From3', levels: [{ kind: 'number', numType: 'decimal', startAt: 3 }] } } }));
    localStorage.setItem('edentext-doc', JSON.stringify(doc));
  }, [{ type: 'doc', content: [list({}, 'inherits'), para('between'), list({ start: 1 }, 'own')] }]);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page, true);
  const starts = () => page.evaluate(() => Array.from(document.querySelectorAll('.tiptap > ol')).map((ol) => ol.getAttribute('start')));
  check(JSON.stringify(await starts()) === '["3","1"]', `list start: the style's 3 where the list has none, its own 1 beside it (${JSON.stringify(await starts())})`);

  // Set Numbering Value offers what the item shows.
  const first = page.locator('.tiptap > ol').first().locator('p').first();
  await first.click();
  await first.click({ button: 'right' });
  await page.locator('[role="menuitem"]', { hasText: 'Set Numbering Value' }).click();
  const prompt = page.locator('dialog[open] input').first();
  await prompt.waitFor({ timeout: 5000 });
  check(await prompt.inputValue() === '3', `list start: Set Numbering Value offers 3 (${await prompt.inputValue()})`);
  await page.keyboard.press('Escape');

  // Restart Numbering starts it at 1, explicitly.
  await first.click({ button: 'right' });
  await page.locator('[role="menuitem"]', { hasText: 'Restart Numbering' }).click();
  await page.waitForTimeout(300);
  check(JSON.stringify(await starts()) === '["1","1"]', `list start: Restart Numbering shows 1 on a style starting at 3 (${JSON.stringify(await starts())})`);
  const attrs = () => page.evaluate(() => {
    const out = [];
    document.querySelector('.tiptap').editor.state.doc.forEach((n) => { if (n.type.name === 'orderedList') out.push(n.attrs.start); });
    return out;
  });
  check(JSON.stringify(await attrs()) === '[1,1]', `list start: both lists hold an explicit 1 (${JSON.stringify(await attrs())})`);

  // Autosave, reload: the explicit 1 stays.
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page, true);
  check(JSON.stringify(await starts()) === '["1","1"]', `list start: the restart outlives a reload (${JSON.stringify(await starts())})`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await listStartUi(page, check);
  } catch (err) {
    check(false, `list start threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
