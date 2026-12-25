// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The Favorites tab: there while it holds a command, filled by right click and by the customise
// dialog, its commands run from closed tabs, which are rendered only while it is open.
// run.mjs calls it; `node tests/dom/favorites.mjs` runs it alone.
import { checker, openApp, previewServer, settle, until } from '../browser.mjs';

const KEY = 'edentext-favorites';
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const DOC = { type: 'doc', content: [para('Cherry'), para('Apple')] };

export async function favorites(page, check) {
  await page.evaluate((doc) => {
    localStorage.clear();
    localStorage.setItem('edentext-doc', JSON.stringify(doc));
    sessionStorage.setItem('dom-staged-doc', JSON.stringify(doc));
  }, DOC);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page, true);

  const put = async (key, value) => {
    await page.evaluate(([k, v]) => {
      localStorage.setItem(k, v);
      window.dispatchEvent(new StorageEvent('storage', { key: k }));
    }, [key, JSON.stringify(value)]);
    await page.waitForTimeout(400);
  };
  const stored = () => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '[]')).map((g) => `${g.name}:${g.commands.join()}`).join(' '), KEY);
  const tab = page.locator('[data-tab="favorites"]');
  const pin = (id) => page.locator(`.ribbon-body [data-pin="${id}"]`);
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.ribbon-body .ribbon-group:has([data-pin])')]
    .map((g) => `${g.querySelector('.ribbon-group-label').textContent}:${[...g.querySelectorAll('[data-pin]')].map((b) => b.dataset.pin)}`).join(' '));
  const openTab = () => page.locator('.ribbon-tab.active').getAttribute('data-tab');
  const selectAll = async () => {
    await page.evaluate(() => document.querySelector('.tiptap').editor.chain().focus().selectAll().run());
    await page.waitForTimeout(300);
  };
  const menu = (text) => page.locator('.pin-menu').getByText(text, { exact: true });

  check(!await tab.count(), 'favorites: no tab without a command');

  // Right click makes the tab with its first group, and takes both away again.
  await page.locator('.ribbon-body [data-cmd="bold"]').click({ button: 'right' });
  await menu('Add to Favorites').click();
  const order = await page.locator('.ribbon-tab').evaluateAll((els) => els.map((e) => e.dataset.tab).join());
  check(await stored() === ':bold' && order.endsWith('view,favorites') && await openTab() === 'home', `favorites: a right click makes the tab after View (${order})`);
  check(!await page.locator('.backstage').count(), 'favorites: while the tab is closed no other tab is rendered');
  await tab.click();
  check(await shown() === 'My Commands:bold', `favorites: the first group has a name (${await shown()})`);
  // In a narrow window the last tabs are scrolled to: the press takes the focus from the text,
  // and the strip must stand still under it.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 420, height: 800 });
  for (const id of ['view', 'favorites']) {
    await page.locator('.ribbon-tab[data-tab="home"]').click();
    await selectAll();
    await page.locator(`.ribbon-tab[data-tab="${id}"]`).click();
    check(await openTab() === id, `favorites: in a narrow window a click opens the tab ${id} scrolled into view (${await openTab()})`);
  }
  await page.setViewportSize(size);
  await pin('bold').click({ button: 'right' });
  check(await menu('Customize Favorites…').count() === 1 && !await menu('Customize Quick Access Toolbar…').count(), 'favorites: a right click in the tab offers its own dialog');
  await menu('Remove from Favorites').click();
  await page.waitForTimeout(200);
  check(!await tab.count() && await openTab() === 'home' && await page.evaluate((k) => localStorage.getItem(k), KEY) === null, 'favorites: emptied, the tab goes and Home opens');

  // Groups as stored; an id not on offer is kept unseen, a group without a command shows none.
  await put(KEY, [{ name: 'Write', commands: ['bold', 'from-later', 'shapes', 'margins', 'sort-asc'] }, { name: 'Empty', commands: [] }, { name: 'Pages', commands: ['docProperties', 'link', 'insertAbove'] }]);
  await tab.click();
  await selectAll();
  check(await shown() === 'Write:bold,shapes,margins,sort-asc Pages:docProperties,link,insertAbove', `favorites: groups in order, by name (${await shown()})`);
  const cells = await page.locator('.ribbon-body [data-pin]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.y)]));
  check(new Set(cells.slice(0, 3).map(([x]) => x)).size === 1 && cells[3][0] > cells[0][0] && cells[3][1] === cells[0][1], `favorites: three to a column (${JSON.stringify(cells)})`);

  await pin('bold').click();
  await until(async () => await pin('bold').getAttribute('aria-pressed') === 'true', 3000);
  check(await page.locator('.tiptap strong').count() === 2 && await pin('bold').getAttribute('aria-pressed') === 'true'
    && await page.evaluate(() => !!document.activeElement?.closest('.tiptap')), 'favorites: Bold acts, shows pressed and leaves the focus in the text');
  await pin('sort-asc').click();
  await page.waitForTimeout(200);
  check((await page.locator('.tiptap').innerText()).startsWith('Apple'), 'favorites: an entry of a menu runs');
  check(await pin('insertAbove').getAttribute('aria-disabled') === 'true', 'favorites: a command of a tab that is not there is greyed');

  // Menus, pickers and windows at the button, below the band as in any tab; a second press closes them.
  const band = await page.locator('.ribbon-body').boundingBox();
  for (const [id, css] of Object.entries({ shapes: '.ribbon .shape-menu', margins: '.ribbon .ribbon-menu', link: '.lk' })) {
    const panel = page.locator(css).filter({ visible: true });
    await pin(id).click();
    await panel.waitFor({ timeout: 3000 }).catch(() => {});
    const box = await panel.boundingBox({ timeout: 500 }).catch(() => null);
    const btn = await pin(id).boundingBox();
    await pin(id).click();
    await page.waitForTimeout(200);
    check(!!box && Math.abs(box.x - btn.x) < 4 && Math.abs(box.y - band.y - band.height) < 12 && !await panel.count(), `favorites: ${id} opens at its button and closes with a second press (${JSON.stringify(box)} at ${JSON.stringify(btn)})`);
  }

  // The same command on the bar and in the tab: both show its state.
  await put('edentext-quick-access', { position: 'above', commands: ['bold', 'margins'] });
  await selectAll();
  await page.waitForTimeout(300);
  check(await page.locator('[data-pin="bold"][aria-pressed="true"]').count() === 2, 'favorites: bar and tab show the same state');
  await put('edentext-quick-access', { position: 'off', commands: [] });

  // With several groups the right click asks for one.
  await page.click('[data-tab="home"]');
  await page.waitForTimeout(100);
  check(!await page.locator('.backstage').count(), 'favorites: closed again, nothing is rendered for it');
  await page.locator('.ribbon-body [data-cmd="align-right"]').click({ button: 'right' });
  await menu('Add to Favorites').click();
  await menu('Pages').click();
  check((await stored()).endsWith('Pages:docProperties,link,insertAbove,align-right'), `favorites: a right click adds into the picked group (${await stored()})`);

  // The dialog: switch, new group with its name, over into the neighbour, a group moved and removed; by keyboard.
  await put(KEY, [{ name: 'One', commands: ['bold', 'later', 'italic'] }, { name: 'Two', commands: ['underline'] }]);
  await tab.click();
  const dialog = page.locator('dialog[open]:has([data-list="chosen"])');
  const open = async () => { await pin('bold').click({ button: 'right' }); await menu('Customize Favorites…').click(); await dialog.waitFor(); };
  const rows = () => dialog.locator('[data-list="chosen"] [role="option"]').evaluateAll((els) => els.map((e) => e.dataset.choice ?? `[${e.textContent.trim()}]`).join(' '));
  const list = dialog.locator('[data-list="chosen"]');
  await open();
  check(await dialog.locator('[data-target="favorites"]').getAttribute('aria-selected') === 'true' && await rows() === '[One] bold italic [Two] underline', `favorites dialog: groups with their commands (${await rows()})`);
  await list.focus();
  for (const key of ['ArrowDown', 'ArrowDown', 'Alt+ArrowDown']) await page.keyboard.press(key);
  const over = await rows();
  await page.keyboard.press('Home');
  await page.keyboard.press('Alt+ArrowDown');
  const swapped = await rows();
  await page.keyboard.press('F2');
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  const named = await rows();
  await page.keyboard.press('Home');
  await page.keyboard.press('Delete');
  check(over === '[One] bold [Two] italic underline' && swapped === '[Two] italic underline [One] bold' && named === '[Two] italic underline [First] bold' && await rows() === '[First] bold',
    `favorites dialog: by keyboard over into the next group, a group moved, named, removed (${over} / ${swapped} / ${named} / ${await rows()})`);
  await dialog.locator('[data-customize="newGroup"]').click();
  await page.waitForTimeout(100);
  await page.keyboard.type('New');
  await dialog.locator('[data-list="all"] [data-choice="footnote"]').dblclick();
  check(await rows() === '[First] bold [New] footnote', `favorites dialog: a new group takes its name and the next command (${await rows()})`);
  await dialog.locator('[data-target="bar"]').click();
  const bar = await rows();
  await dialog.locator('[data-customize="cancel"]').click();
  check(bar === '' && await stored() === 'One:bold,later,italic Two:underline', 'favorites dialog: Cancel undoes all of it');
  await open();
  await list.locator('[data-group="1"]').click();
  await dialog.locator('[data-customize="remove"]').click();
  await dialog.locator('[data-customize="ok"]').click();
  await page.waitForTimeout(200);
  check(await stored() === 'One:bold,later,italic', `favorites dialog: OK keeps it, an unknown command with it (${await stored()})`);
  // Another tab adds a command while the dialog is open, and again while the menu is.
  const fromTab = async (...commands) => { await put(KEY, [{ name: 'One', commands }]); await put('edentext-quick-access', { position: 'above', commands }); };
  await fromTab('bold', 'italic');
  await open();
  await fromTab('bold', 'italic', 'link');
  await dialog.locator('[data-customize="ok"]').click();
  await page.waitForTimeout(200);
  const kept = await stored();
  await open();
  await dialog.locator('[data-list="all"] [data-choice="footnote"]').dblclick();
  await fromTab('italic', 'link');
  await dialog.locator('[data-customize="ok"]').click();
  await page.waitForTimeout(200);
  const both = await stored();
  await pin('italic').click({ button: 'right' });
  await put(KEY, [{ name: 'One', commands: ['italic', 'strike'] }]);
  await menu('Remove from Favorites').click();
  await page.waitForTimeout(200);
  const bars = await page.evaluate(() => JSON.parse(localStorage.getItem('edentext-quick-access')).commands.join());
  check(kept === 'One:bold,italic,link' && both === 'One:italic,link,footnote' && await stored() === 'One:strike' && bars === 'italic,link',
    `favorites: nothing another tab changed meanwhile is written over (${kept} / ${both} / ${await stored()} / ${bars})`);

  await page.reload({ waitUntil: 'load' });
  await tab.waitFor();
  check(await openTab() === 'home', 'favorites: the tab outlives a reload');
  await page.evaluate(() => localStorage.clear());
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page, pageErrors } = await openApp(port);
  await page.addInitScript(() => {
    const d = sessionStorage.getItem('dom-staged-doc');
    if (d !== null) { localStorage.setItem('edentext-doc', d); sessionStorage.removeItem('dom-staged-doc'); }
  });
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await favorites(page, check);
    check(!pageErrors.length, `no page errors (${pageErrors.slice(0, 3).join(' | ')})`);
  } catch (err) {
    check(false, `favorites threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
