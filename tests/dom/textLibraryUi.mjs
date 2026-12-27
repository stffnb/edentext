// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { answerUnsaved, checker, collectErrors, openApp, previewServer, until } from '../browser.mjs';

// The AutoText and templates pane in a browser context of its own: insert, search, fold, rename,
// duplicate and delete by mouse and keys, a template opened, a category on the quick access bar,
// a full library. run.mjs calls it; `node tests/dom/textLibraryUi.mjs` runs it alone (SHOTS=dir saves pictures).
export async function textLibraryUi(main, check, shots) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  try { await inPage(context, new URL('/', main.url()).href, check, shots); } finally { await context.close(); }
}

async function inPage(context, url, check, shots) {
  const errors = [], said = [];
  let accept = true;
  const page = await context.newPage();
  collectErrors(page, errors);
  page.on('dialog', (d) => { said.push(d.message()); (accept ? d.accept() : d.dismiss()).catch(() => {}); });
  page.setDefaultTimeout(10_000);
  await answerUnsaved(page);
  const load = async () => { await page.goto(url); await page.waitForSelector('.tiptap'); };
  await load();
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const text = () => ed('return ed.state.doc.textBetween(0, ed.state.doc.content.size, "|")');
  const para = (t) => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] });
  const fill = async (...content) => { await ed("ed.chain().setMeta('addToHistory', false).setContent(a).run()", { type: 'doc', content }); await page.waitForTimeout(300); };
  const pane = page.locator('.lib-pane');
  const row = (name) => pane.getByRole('treeitem', { name, exact: true });
  const act = async (name, id) => { await row(name).hover(); await row(name).locator(`[data-act="${id}"]`).click(); };
  const names = () => pane.locator('[role="treeitem"]').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')));
  const typed = async (value) => { const box = page.locator('dialog[open] input').last(); await box.waitFor(); await box.fill(value); await page.keyboard.press('Enter'); await page.waitForFunction(() => !document.querySelector('dialog[open]')); };
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
  const is = async (fn, label) => check(await until(fn, 4000), label);
  const shot = async (name) => { if (shots) { await page.mouse.move(700, 500); await page.waitForTimeout(250); await page.screenshot({ path: `${shots}/${name}.png` }); } };
  const store = (list) => page.evaluate((entries) => new Promise((done, fail) => {
    const open = indexedDB.open('edentext-autotext');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('entries', 'readwrite');
      for (const e of entries) tx.objectStore('entries').put(e, e.id);
      tx.oncomplete = () => { open.result.close(); done(); };
    };
  }), list);

  // Opened from the ribbon; empty sections say how to fill them.
  await fill(para('Kind regards'), para('End'));
  await page.locator('.ribbon-tab', { hasText: 'Insert' }).first().click();
  await page.locator('.ribbon [data-cmd="textLibrary"]').click();
  await pane.waitFor();
  check(await pane.locator('.hint').count() === 2, 'text library: both empty sections say how to fill them');
  await shot('empty');
  check(await pane.locator('[data-act="saveText"]').isDisabled(), 'text library: saving waits for a selection');

  // Saved from the selection through the dialog.
  await ed('ed.chain().focus().setTextSelection({ from: 1, to: 13 }).run()');
  await pane.locator('[data-act="saveText"]').click();
  await page.locator('dialog[open] [data-field="name"]').fill('Closing');
  await page.locator('dialog[open] [data-field="category"]').fill('Letters');
  await page.keyboard.press('Enter');
  await is(() => row('Closing').isVisible(), 'text library: the selection is saved and shown');
  const entry = (id, name, category, body) => ({ id, name, shortcut: '', category, content: [para(body)] });
  await store([entry('a', 'Opening', 'Letters', 'Dear Sir or Madam'), entry('b', 'Payment', 'Contracts', 'Payment is due within 14 days'), entry('c', 'Loose note', '', 'A café on the corner')]);
  await load();
  await is(async () => await pane.isVisible() && await row('Payment').isVisible(), 'text library: the pane is still open after a reload');

  // A click inserts at the caret as one undo step.
  await fill(para('Start '), para('End'));
  await ed('ed.chain().focus().setTextSelection(7).run()');
  const before = await text();
  await row('Payment').click();
  await is(async () => (await text()).startsWith('Start Payment is due within 14 days'), 'text library: a click inserts the entry at the caret');
  await is(() => page.evaluate(() => document.activeElement?.classList.contains('ProseMirror')), 'text library: the keys are back in the text');
  await ed('ed.commands.undo()');
  check(await text() === before, `text library: one undo takes it out (${await text()})`);
  check((await row('Payment').getAttribute('title')).includes('within 14 days'), 'text library: the tooltip shows the text');

  // Folding lasts over a reload; a search unfolds its hits, accents aside.
  await row('Contracts').click();
  await is(async () => await row('Contracts').getAttribute('aria-expanded') === 'false' && !await row('Payment').count(), 'text library: a click folds a category');
  await load();
  await is(async () => await row('Contracts').isVisible() && !await row('Payment').count() && await row('Closing').isVisible(), 'text library: it is still folded after a reload');
  const search = pane.locator('.search');
  await search.fill('due payment');
  await is(async () => await row('Payment').isVisible() && !await row('Closing').count(), 'text library: a search unfolds its hits');
  await search.fill('cafe');
  await is(() => row('Loose note').isVisible(), 'text library: accents do not matter');
  await search.fill('xyzzy');
  await is(async () => (await pane.locator('.notice').textContent()).trim() !== '' && !(await names()).length, 'text library: a search without hits says so');
  await search.fill('');
  await row('Contracts').click();

  // Rename, duplicate, delete.
  await act('Closing', 'rename');
  await typed('Greeting');
  await is(() => row('Greeting').isVisible(), 'text library: an entry is renamed');
  await act('Greeting', 'copy');
  await is(() => row('Greeting (2)').isVisible(), 'text library: a duplicate gets a number');
  accept = false;
  await act('Greeting (2)', 'delete');
  check(await row('Greeting (2)').count() === 1 && said.at(-1).includes('Greeting (2)'), 'text library: deleting asks first');
  accept = true;
  await act('Greeting (2)', 'delete');
  await is(async () => !await row('Greeting (2)').count(), 'text library: the entry is deleted');

  // Keys alone: search field, tree, folding, a row's buttons, F2, Delete, Enter.
  await search.focus();
  await page.keyboard.press('ArrowDown');
  await is(async () => await focused() === 'AutoText', 'text library: Down enters the tree');
  await page.keyboard.press('ArrowRight');
  await is(async () => await focused() === 'Contracts', 'text library: Right goes into an open group');
  await page.keyboard.press('ArrowLeft');
  await is(async () => !await row('Payment').count(), 'text library: Left folds it');
  await page.keyboard.press('ArrowRight');
  await is(() => row('Payment').isVisible(), 'text library: Right unfolds it');
  await page.keyboard.press('ArrowDown');
  await is(async () => await focused() === 'Payment', 'text library: Down goes to the entry');
  await page.keyboard.press('ArrowRight');
  await is(async () => await focused() === 'Rename: Payment', 'text library: Right goes to the row’s buttons');
  await page.keyboard.press('Escape');
  await is(async () => await focused() === 'Payment', 'text library: Escape goes back to the row');
  await page.keyboard.press('F2');
  await typed('Payment terms');
  await is(async () => await focused() === 'Payment terms', 'text library: F2 renames and the row keeps the keys');
  await ed('ed.commands.setTextSelection(1)');
  await page.keyboard.press('Enter');
  await is(async () => (await text()).startsWith('Payment is due'), 'text library: Enter inserts');
  check(await pane.locator('[role="treeitem"][tabindex="0"]').count() === 1, 'text library: the tree is one stop for Tab');

  // A header takes an entry too.
  const zone = page.locator('.hf-layer .hf-zone.hf-header').first();
  if (await zone.count()) {
    await zone.dblclick().catch(() => {});
    const inZone = () => page.evaluate(() => [...document.querySelectorAll('.tiptap')].slice(1).some((e) => e.textContent.includes('Dear Sir')));
    await page.waitForTimeout(400);
    if (await page.evaluate(() => document.querySelectorAll('.tiptap').length > 1)) {
      await row('Opening').click();
      await is(inZone, 'text library: an entry goes into the open header');
      await page.locator('.tiptap p', { hasText: 'End' }).last().dblclick();
      await is(() => page.evaluate(() => document.activeElement === document.querySelector('.tiptap')), 'text library: the body has the keys again');
    } else check(false, 'text library: the header did not open');
  } else check(false, 'text library: no header zone found');

  // A category on the quick access bar follows its new name and goes with the category.
  const pins = () => page.locator('.quick-bar [data-pin]').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
  await row('Letters').click({ button: 'right' });
  await page.getByText('Add to Quick Access Toolbar', { exact: true }).click();
  await is(async () => (await pins()).join() === 'Letters', 'text library: a category goes on the quick access bar');
  const pin = page.locator('.quick-bar [data-pin]').first();
  check(await pin.locator('svg').count() > 0 && await pin.getAttribute('aria-haspopup') === 'menu', 'text library: its button has an icon and opens a menu');
  await fill(para(''), para('End'));
  await ed('ed.commands.setTextSelection(1)');
  await pin.click();
  const menu = page.locator('.category-menu');
  await menu.waitFor();
  check((await menu.locator('button').allTextContents()).map((s) => s.trim()).join() === 'Greeting,Opening', 'text library: the menu lists the category’s entries');
  await shot('bar-menu');
  await menu.getByText('Opening').click();
  await is(async () => (await text()).startsWith('Dear Sir'), 'text library: its menu inserts');
  await act('Letters', 'category');
  await page.locator('.cm-menu').getByText('Rename category', { exact: true }).click();
  await typed('Mail');
  await is(async () => (await pins()).join() === 'Mail', 'text library: the button follows the new name');
  await load();
  await is(async () => (await pins()).join() === 'Mail', 'text library: and is there after a reload');
  await act('Mail', 'category');
  await page.locator('.cm-menu').getByText('Delete category', { exact: true }).click();
  await is(async () => !(await pins()).length && !await row('Mail').count() && await row('Greeting').isVisible(), 'text library: a deleted category leaves the bar, its entries stay');

  // The text's context menu saves the selection.
  await fill(para('Governing law'));
  await ed('ed.chain().focus().setTextSelection({ from: 1, to: 14 }).run()');
  await page.locator('.tiptap p').first().click({ button: 'right', position: { x: 20, y: 8 } });
  await page.locator('.cm-menu').getByText('Save Selection as AutoText…', { exact: true }).click();
  await page.locator('dialog[open] [data-field="name"]').fill('Law');
  await page.keyboard.press('Enter');
  await is(() => row('Law').isVisible(), 'text library: the context menu saves the selection');

  // The document as a template, duplicated, opened, deleted.
  await pane.locator('[data-act="saveTemplate"]').click();
  await typed('Contract');
  await is(() => row('Contract').isVisible(), 'text library: the document is kept as a template');
  await act('Contract', 'copy');
  await is(() => row('Contract (2)').isVisible(), 'text library: a template is duplicated');
  await act('Contract', 'delete');
  await is(async () => !await row('Contract').count(), 'text library: a template is deleted');
  await fill(para('Something else'));
  await row('Contract (2)').click();
  await is(async () => (await text()).startsWith('Governing law'), 'text library: a click opens a document from the template');
  await shot('light');

  // Read-only: nothing to insert into.
  await ed('ed.setEditable(false); ed.view.dispatch(ed.state.tr)');
  await is(async () => await row('Law').getAttribute('aria-disabled') === 'true', 'text library: a read-only text greys the entries');
  await ed('ed.setEditable(true)');

  if (shots) {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await shot('dark');
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    await page.setViewportSize({ width: 520, height: 800 });
    await shot('narrow');
    await page.setViewportSize({ width: 1400, height: 900 });
  }

  // A full library: only what is in view is drawn, and the keys reach both ends.
  await store(Array.from({ length: 4990 }, (_, i) => entry(`n${i}`, `Clause ${String(i).padStart(4, '0')}`, `Part ${String(i % 40).padStart(2, '0')}`, `Text of clause ${i} with some words`)));
  await load();
  await is(() => row('Part 00').isVisible(), 'text library: 5,000 entries load');
  const drawn = () => pane.locator('[role="treeitem"]').count();
  check(await drawn() < 120, `text library: a full library draws only what is in view (${await drawn()})`);
  const spent = await page.evaluate(async () => {
    const body = document.querySelector('.lib-pane .body');
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    let worst = 0;
    for (let i = 1; i <= 30; i++) {
      const at = performance.now();
      body.scrollTop = (body.scrollHeight * i) / 30;
      await frame(); await frame();
      worst = Math.max(worst, performance.now() - at);
    }
    return worst;
  });
  check(spent < 400, `text library: it scrolls without delay (worst step ${Math.round(spent)} ms)`);
  await row('AutoText').waitFor({ state: 'detached' });
  await search.focus();
  await page.keyboard.press('ArrowDown');
  await is(async () => await focused() === 'AutoText', 'text library: the keys reach the first row of a long tree');
  await page.keyboard.press('End');
  await is(async () => pane.locator('[role="treeitem"]').last().evaluate((e) => e === document.activeElement), 'text library: and the last');
  const asked = await page.evaluate(() => performance.now());
  await search.fill('clause 4711');
  await is(() => row('Clause 4711').isVisible(), 'text library: a search in 5,000 finds the one');
  const took = (await page.evaluate(() => performance.now())) - asked;
  check(took < 1500, `text library: and quickly (${Math.round(took)} ms)`);
  await search.fill('');
  await shot('many');

  if (shots) {
    await page.evaluate(() => localStorage.setItem('edentext-app-language', 'ar'));
    await load();
    await page.waitForTimeout(800);
    await shot('rtl');
  }
  check(!errors.length, `text library: no page errors (${errors.slice(0, 3).join(' | ')})`);
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await textLibraryUi(page, check, process.env.SHOTS);
  } catch (err) {
    check(false, `text library threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
