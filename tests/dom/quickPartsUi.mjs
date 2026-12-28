// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { readFileSync } from 'node:fs';
import { answerUnsaved, collectErrors, until } from '../browser.mjs';

// The AutoText library through its own UI, in two tabs of a browser context of its own: saved
// from a selection, a copied item and a form control, found, changed, inserted, written to a
// file and read back. run.mjs calls it; a probe can call it alone (`shot` saves the open menu).
export async function quickPartsUi(main, check, MOD, shot) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block', acceptDownloads: true });
  try { await inTabs(context, new URL('/', main.url()).href, check, MOD, shot); } finally { await context.close(); }
}

async function inTabs(context, url, check, MOD, shot) {
  const errors = [];
  const openTab = async () => {
    const tab = await context.newPage();
    collectErrors(tab, errors);
    tab.on('dialog', (d) => d.accept().catch(() => {}));
    tab.setDefaultTimeout(8000);
    await answerUnsaved(tab);
    await tab.goto(url);
    await tab.waitForSelector('.tiptap');
    return tab;
  };
  const page = await openTab();
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const quiet = (ms = 200) => page.waitForTimeout(ms);
  const para = (text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
  const fill = async (...content) => { await ed("ed.chain().setMeta('addToHistory', false).setContent(a).run()", { type: 'doc', content }); await quiet(300); };
  const select = (from, to) => ed('ed.chain().focus().setTextSelection(a).run()', { from, to });
  const button = page.locator('.ribbon button[data-cmd="autoText"]');
  const menu = page.locator('.ribbon-menu:has(.rb-sub-wrap)');
  const sub = (name) => menu.locator('.rb-sub-trigger', { hasText: name });
  const panel = (name) => menu.locator('.rb-sub-wrap', { has: page.locator('.rb-sub-trigger', { hasText: name }) }).locator('.rb-submenu');
  const dialog = page.locator('dialog[open]').last();
  const field = (name) => dialog.locator(`[data-field="${name}"]`);
  const act = (name) => dialog.locator(`[data-autotext="${name}"]`);
  const row = (name) => dialog.locator('.row', { hasText: name });
  const closed = () => page.waitForFunction(() => !document.querySelector('dialog[open]'));
  const openMenu = async () => {
    await page.locator('.ribbon-tab', { hasText: 'Insert' }).first().click();
    await button.click();
    await sub('AutoText').click();
  };
  const command = async (cmd) => { await openMenu(); await menu.locator(`[data-cmd="${cmd}"]`).click(); await dialog.waitFor(); };
  const stored = () => page.evaluate(() => new Promise((done, fail) => {
    const open = indexedDB.open('edentext-autotext');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const all = open.result.transaction('entries').objectStore('entries').getAll();
      all.onsuccess = () => { open.result.close(); done(all.result.filter((e) => e.name !== undefined).map((e) => [e.name, e.shortcut, e.category].join('|')).sort()); };
    };
  }));
  const eq = (got, want, label) => check(JSON.stringify(got) === JSON.stringify(want), `${label} (${JSON.stringify(got)})`);

  // Nothing stored yet: the submenu says so, and saving needs a selection.
  await fill(para('Kind regards'), para('End'));
  await page.locator('.ribbon-tab', { hasText: 'Insert' }).first().click();
  await ed('ed.chain().focus().setTextSelection(1).run()');
  await button.click();
  await sub('AutoText').hover();
  check(await panel('AutoText').isVisible(), 'quick parts: AutoText opens beside the menu on hover');
  check(await panel('AutoText').locator('.rb-menu-empty').count() === 1, 'quick parts: an empty library says so');
  check(await menu.locator('[data-cmd="autoTextSave"]').isDisabled(), 'quick parts: saving waits for a selection');
  await page.keyboard.press('Escape');

  // Save Selection as AutoText suggests the text's first words and stores what is typed.
  await select(1, 13);
  await command('autoTextSave');
  check(await field('name').inputValue() === 'Kind regards', 'quick parts: the first words are offered as the name');
  await field('name').fill('Closing');
  await field('shortcut').fill('kr');
  await field('category').fill('Letters');
  await page.keyboard.press('Enter');
  await closed();
  eq(await stored(), ['Closing|kr|Letters'], 'quick parts: Save Selection as AutoText adds the entry');
  await quiet();
  check(await page.evaluate(() => document.activeElement?.classList.contains('ProseMirror')), 'quick parts: the keys go back to the text');

  // A name or shortcut in use is said under its field, and nothing is stored.
  await command('autoTextSave');
  await field('name').fill('Closing');
  await field('shortcut').fill('KR');
  check(await dialog.locator('[role="alert"]').count() === 2 && await dialog.locator('[data-save]').isDisabled(), 'quick parts: a taken name and shortcut are both reported');
  await field('name').fill('Regards');
  await field('shortcut').fill('');
  await field('category').fill('letters');
  await dialog.locator('[data-save]').click();
  await closed();
  eq(await stored(), ['Closing|kr|Letters', 'Regards||Letters'], 'quick parts: a category is matched whatever its case');

  // Kept over a reload. The entry inserts at the caret from the submenu, reached by keyboard.
  await page.reload();
  await page.waitForSelector('.tiptap');
  await fill(para('Kind regards'), para('End'));
  await page.locator('.ribbon-tab', { hasText: 'Insert' }).first().click();
  await ed('ed.chain().focus("end").run()');
  await button.click();
  await sub('AutoText').focus();
  await page.keyboard.press('ArrowRight');
  await quiet(100);
  const focused = await page.evaluate(() => document.activeElement?.querySelector('.rb-entry')?.textContent);
  check(focused === 'Closing', `quick parts: the arrow key enters the submenu on its first entry (${focused})`);
  check(await panel('AutoText').locator('.rb-menu-own').innerText() === 'Letters', 'quick parts: the menu groups by category');
  check((await panel('AutoText').locator('button', { hasText: 'Closing' }).getAttribute('title')) === 'Kind regards', 'quick parts: an entry previews its text');
  if (shot) await page.screenshot({ path: shot, clip: await menuClip(page, menu, panel('AutoText')) });
  // On a phone's width neither side of the menu has room: still in the window, the row in sight.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const size = page.viewportSize();
  await page.setViewportSize({ width: 420, height: 800 });
  await button.scrollIntoViewIfNeeded();
  await button.click();
  await sub('AutoText').click();
  await quiet(200);
  const [sheet, rowBox] = [await panel('AutoText').boundingBox(), await sub('AutoText').boundingBox()];
  check(sheet.x >= 0 && sheet.x + sheet.width <= 420 && sheet.y >= rowBox.y + rowBox.height - 1, `quick parts: the submenu stays in a narrow window (${JSON.stringify(sheet)})`);
  await page.setViewportSize(size);
  await page.keyboard.press('Escape');
  await button.click();
  await sub('AutoText').focus();
  await page.keyboard.press('ArrowRight');
  await quiet(100);
  await page.keyboard.press('Enter');
  await quiet(300);
  const text = await ed('return ed.state.doc.textContent');
  check(text.endsWith('EndKind regards'), `quick parts: the entry inserts at the caret (${text})`);

  // Document Property ▸ the Field menu's own rows: a document property field at the caret.
  await button.click();
  await sub('Document Property').hover();
  await panel('Document Property').locator('button', { hasText: 'File name' }).click();
  await quiet(300);
  eq(await ed('const k = []; ed.state.doc.descendants((n) => { if (n.type.name === "docInfoField") k.push(n.attrs.kind); }); return k;'), ['fileName'], 'quick parts: Document Property inserts a field');
  check(await menu.count() === 0, 'quick parts: the menu closes after a pick');

  // The manager: found by its words, renamed, given a shortcut and another category; the
  // second tab shows it at once.
  const other = await openTab();
  await other.locator('.ribbon-tab', { hasText: 'Insert' }).first().click();
  await other.locator('.ribbon button[data-cmd="autoText"]').click();
  await other.locator('.rb-sub-trigger', { hasText: 'AutoText' }).click();
  await other.locator('[data-cmd="autoTextManage"]').click();
  await other.locator('dialog[open] .row').nth(1).waitFor();
  await page.bringToFront();
  await fill(para('New wording'));
  await select(1, 12);
  await command('autoTextManage');
  await dialog.locator('.row').first().waitFor(); // the entries are read from the database
  await dialog.locator('.search').fill('REGARDS closing');
  await dialog.locator('.row').nth(1).waitFor({ state: 'detached' });
  // A row is skipped (content-visibility) until its first frame, and innerText reads '' then.
  eq((await dialog.locator('.row .row-text').allTextContents()).map((t) => t.trim()), ['Closing'], 'autotext: the search takes every word, in name or text');
  await field('name').fill('Regards');
  check(await act('save').isDisabled() && await dialog.locator('[role="alert"]').count() === 1, 'autotext: renaming to a used name is refused');
  await field('name').fill('Ending');
  await field('shortcut').fill('end');
  await field('category').fill('Mail');
  await page.keyboard.press('Enter');
  await dialog.locator('.search').fill('');
  await dialog.locator('.cat', { hasText: 'Mail' }).waitFor();
  eq(await stored(), ['Ending|end|Mail', 'Regards||Letters'], 'autotext: name, shortcut and category change');
  check(await other.locator('dialog[open] .row', { hasText: 'Ending' }).waitFor().then(() => true, () => false), 'autotext: the other tab shows the change without a reload');

  // Both tabs change the same entry, each another field of it.
  await row('Ending').click();
  await field('name').fill('Final');
  await other.bringToFront();
  await other.locator('dialog[open] .row', { hasText: 'Ending' }).click();
  await other.locator('dialog[open] [data-field="shortcut"]').fill('fin');
  await other.keyboard.press('Enter');
  await until(async () => String(await stored()).includes('|fin|'));
  await page.bringToFront();
  await field('name').press('Enter');
  await until(async () => String(await stored()).includes('Final'));
  eq(await stored(), ['Final|fin|Mail', 'Regards||Letters'], 'autotext: a change of the other tab to the same entry stays');
  await field('name').fill('Ending');
  await field('shortcut').fill('end');
  await field('shortcut').press('Enter');
  await until(async () => String(await stored()).includes('Ending|end|'));

  // Replaced by the selection, on a second click.
  await row('Ending').click();
  await act('replace').click();
  await act('replace').click();
  check(await dialog.locator('.preview', { hasText: 'New wording' }).waitFor().then(() => true, () => false), 'autotext: Replace with selection changes the content');

  // A category renamed, then deleted: its entries stay.
  await dialog.locator('[data-category="rename"]').first().click();
  await dialog.locator('input').fill('Post');
  await page.keyboard.press('Enter');
  await dialog.locator('.cat', { hasText: 'Post' }).waitFor();
  eq(await stored(), ['Ending|end|Mail', 'Regards||Post'], 'autotext: a category is renamed');
  await dialog.locator('.cat', { hasText: 'Post' }).locator('[data-category="delete"]').click();
  await dialog.locator('.icon.danger').click();
  await dialog.locator('.cat', { hasText: 'No folder' }).waitFor();
  eq(await stored(), ['Ending|end|Mail', 'Regards||'], 'autotext: deleting a category keeps its entries');

  // Written to a file, one entry deleted, and the file read back.
  const [download] = await Promise.all([page.waitForEvent('download'), act('export').click()]);
  const file = readFileSync(await download.path());
  await row('Regards').click();
  await act('delete').click();
  await act('delete').click();
  await row('Regards').waitFor({ state: 'detached' });
  const read = (buffer, name = 'library.json') => dialog.locator('input[type="file"]').setInputFiles({ name, mimeType: 'application/json', buffer });
  await read(file);
  await row('Regards').waitFor();
  const said = await dialog.locator('[role="status"]').innerText();
  check(/Added: 1 .*Already there: 1/.test(said), `autotext: the import adds what is missing and says so (${said})`);
  await read(Buffer.from('{"format":"other"}'), 'other.json');
  check(await dialog.locator('.notice.warn', { hasText: 'other.json' }).waitFor().then(() => true, () => false) && (await stored()).length === 2, 'autotext: a foreign file is refused by name');

  const large = { type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(10.1e6) }] };
  await read(Buffer.from(JSON.stringify({ format: 'edentext-autotext', version: 1, entries: [{ name: 'Small', content: [para('s')] }, { name: 'Large', content: [large] }] })));
  check(await dialog.locator('.notice.warn', { hasText: /at most 10 MB.*Nothing was added/ }).waitFor().then(() => true, () => false) && (await stored()).length === 2, 'autotext: an import over a limit names it and adds nothing');

  // A cell said to span a billion columns must not hang the editor.
  const cell = { type: 'tableCell', attrs: { colspan: 1e9, rowspan: 1e9 }, content: [para('Wide')] };
  await read(Buffer.from(JSON.stringify({ format: 'edentext-autotext', version: 1, entries: [{ name: 'Hostile', content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell] }] }] }] })));
  await row('Hostile').click();
  await act('insert').click();
  await closed();
  const spans = await ed('const s = []; ed.state.doc.descendants((n) => { if (n.type.name === "tableCell") s.push(n.attrs.colspan, n.attrs.rowspan); }); return s;');
  check(spans.length === 2 && spans.every((n) => n <= 1000), `autotext: an absurd span from a file is bounded (${spans})`);

  // The clipboard pane: a real copy of a text box and a table, found and saved whole.
  const box = { type: 'textBox', content: [para('In the box')] };
  const plain = (words) => ({ type: 'tableCell', content: [para(words)] });
  await fill({ type: 'paragraph', content: [{ type: 'text', text: 'Before ' }, box] }, { type: 'table', content: [{ type: 'tableRow', content: [plain('Fee'), plain('100')] }] }, para('After'));
  const copy = async (sel) => {
    await ed(`ed.chain().focus()${sel}.run()`);
    await page.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
    await quiet();
    await page.keyboard.press(`${MOD}+c`);
    await quiet();
  };
  await copy('.setTextSelection({ from: 2, to: 6 })');
  await copy('.selectAll()');
  await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
  await page.locator('button[data-cmd="clipboardHistory"]').click();
  const pane = page.locator('.clip-pane');
  await pane.locator('.search').fill('fee');
  check(await pane.locator('button.item').count() === 1, 'clipboard pane: the search narrows the items');
  await pane.locator('[data-clip="save"]').click();
  await field('name').fill('Copied');
  await page.keyboard.press('Enter');
  await closed();
  await pane.locator('.close').click();
  await fill(para(''));
  await command('autoTextManage');
  await row('Copied').dblclick();
  await closed();
  const kinds = await ed('const k = []; ed.state.doc.descendants((n) => { if (n.isText) k.push(n.text.trim()); else if (["textBox", "table"].includes(n.type.name)) k.push(n.type.name); }); return k;');
  eq(kinds, ['Before', 'textBox', 'In the box', 'table', 'Fee', '100', 'After'], 'autotext: a copied item keeps its text box and table');

  // A drop-down list saved from its dialog with the items just typed, and used again.
  await fill({ type: 'paragraph', content: [{ type: 'contentControl', attrs: { kind: 'dropdown', alias: 'Court', items: [{ display: 'Local court', value: 'L1' }] } }] });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('odf-form-control-dialog', { detail: { pos: 1 } })));
  await dialog.locator('textarea').fill('Local court\nRegional court');
  await dialog.locator('[data-form="autoText"]').click();
  await field('name').waitFor();
  check(await field('name').inputValue() === 'Court', 'autotext: a form control offers its title as the name');
  await page.keyboard.press('Enter');
  await field('name').waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await closed();
  await fill(para('At the '));
  await ed('ed.chain().focus("end").run()');
  await openMenu();
  await panel('AutoText').locator('button', { hasText: 'Court' }).click();
  await quiet(300);
  const lists = await ed('const k = []; ed.state.doc.descendants((n) => { if (n.type.name === "contentControl") k.push(n.attrs.items.map((i) => `${i.display}=${i.value}`).join()); }); return k;');
  eq(lists, ['Local court=L1,Regional court=Regional court'], 'autotext: a saved drop-down list brings its items');
  eq(errors, [], 'autotext: no page error');
}

// The menu and its open submenu together, with a margin.
async function menuClip(page, menu, panel) {
  const a = await menu.boundingBox();
  const b = await panel.boundingBox();
  const x = Math.min(a.x, b.x) - 12, y = Math.min(a.y, b.y) - 60;
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x + 12, height: Math.max(a.y + a.height, b.y + b.height) - y + 12 };
}
