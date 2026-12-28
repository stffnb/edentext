// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { answerUnsaved, checker, collectErrors, openApp, previewServer, until } from '../browser.mjs';

// Folders in the AutoText and templates pane: made, renamed, moved by mouse, keys and Move to,
// deleted without their content, in a second tab, on the quick access bar, in the dialogs and
// in a full library. run.mjs calls it; alone: `node tests/dom/libraryFoldersUi.mjs` (SHOTS=dir).
export async function libraryFoldersUi(main, check, shots) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  try { await inPage(context, new URL('/', main.url()).href, check, shots); } finally { await context.close(); }
}

async function inPage(context, url, check, shots) {
  const errors = [], said = [];
  let accept = true;
  const open = async () => {
    const page = await context.newPage();
    collectErrors(page, errors);
    page.on('dialog', (d) => { said.push(d.message()); (accept ? d.accept() : d.dismiss()).catch(() => {}); });
    page.setDefaultTimeout(10_000);
    await answerUnsaved(page);
    return page;
  };
  const page = await open();
  const load = async (p = page) => { await p.goto(url); await p.waitForSelector('.tiptap'); await p.locator('.lib-pane').waitFor(); };
  await page.addInitScript(() => { if (!localStorage.getItem('edentext-text-library')) localStorage.setItem('edentext-text-library', '{"open":true}'); });
  await load();
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const text = () => ed('return ed.state.doc.textBetween(0, ed.state.doc.content.size, "|")');
  const para = (t) => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] });
  const is = async (fn, label) => { const ok = await until(fn, 4000); check(ok, `library folders: ${label}`); return ok; };
  const shot = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: `${shots}/${name}.png` }); } };
  const store = (list) => page.evaluate((entries) => new Promise((done, fail) => {
    const open = indexedDB.open('edentext-autotext');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('entries', 'readwrite');
      for (const e of entries) tx.objectStore('entries').put(e, e.id);
      tx.oncomplete = () => { open.result.close(); done(); };
    };
  }), list);
  const entry = (id, name, ...folder) => ({ id, name, shortcut: '', category: folder[0] ?? '', ...(folder.length > 1 ? { sub: folder.slice(1) } : {}), content: [para(`Text of ${name}`)] });
  // Each row as its level and name; the sections of templates left out.
  const treeOf = (p) => p.locator('.lib-pane [role="treeitem"]').evaluateAll((all) => all.map((e) => `${e.getAttribute('aria-level')} ${e.getAttribute('aria-label')}`).join('\n').split('\n1 ')[0]);
  const tree = () => treeOf(page);
  const forms = () => page.locator('.lib-pane [role="treeitem"]').evaluateAll((all) => all.map((e) => `${e.getAttribute('aria-level')} ${e.getAttribute('aria-label')}`).join('\n').split('\n1 ')[1]?.split('\n2 More')[0] ?? '');
  const row = (name, n = 0) => page.locator('.lib-pane').getByRole('treeitem', { name, exact: true }).nth(n);
  const box = async (name, n) => { await row(name, n).scrollIntoViewIfNeeded(); const b = await row(name, n).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const choose = (label) => page.locator('.cm-menu').getByText(label, { exact: true }).click();
  const menu = async (name, label, n) => { await row(name, n).click({ button: 'right' }); await choose(label); };
  const typed = async (value) => { const input = page.locator('dialog[open] input').first(); await input.waitFor(); await input.fill(value); await page.keyboard.press('Enter'); await page.waitForFunction(() => !document.querySelector('dialog[open]')); };
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
  const marked = () => page.locator('.lib-pane .row.drop').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')).join());
  const lift = async (name, n) => { const from = await box(name, n); await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 4, from.y + 9, { steps: 3 }); };
  const drag = async (name, onto, mark = onto) => {
    await lift(name);
    const to = await box(onto);
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await is(async () => await marked() === mark, `${name} over ${onto} marks ${mark || 'nothing'} (${await marked()})`);
    await page.mouse.up();
  };

  // Categories of an earlier version, one with a slash in it, are folders as they are.
  await store([entry('a', 'Opening', 'Letters'), entry('b', 'Payment', 'Contracts/Rent'), entry('c', 'Loose')]);
  await load();
  await is(async () => await tree() === '1 AutoText\n2 Contracts/Rent\n3 Payment\n2 Letters\n3 Opening\n2 No folder\n3 Loose', 'categories show as folders, a slash in a name is a name');

  // Made at the top and below another; empty, they are there after a reload.
  await row('AutoText').hover();
  await row('AutoText').locator('[data-act="newFolder"]').click();
  await typed('Archive');
  await is(async () => await focused() === 'Archive', 'a new folder has the keys');
  await menu('Letters', 'New subfolder…');
  await typed('Business');
  await menu('Business', 'New subfolder…');
  await typed('Urgent');
  await menu('Letters', 'New subfolder…');
  await page.locator('dialog[open] input').first().fill('BUSINESS');
  const asked = said.length;
  await page.keyboard.press('Enter');
  await is(() => said.length > asked && /already a folder/.test(said.at(-1)), 'a name that is taken is refused');
  await page.locator('dialog[open]').getByText('Cancel').click();
  await load();
  await is(async () => (await tree()).includes('2 Archive\n2 Contracts/Rent\n3 Payment\n2 Letters\n3 Business\n4 Urgent\n3 Opening'), 'empty folders last');

  // Dragged into a folder: nothing is inserted and nothing dropped into the text.
  await ed("ed.chain().setMeta('addToHistory', false).setContent(a).run()", { type: 'doc', content: [para('Body'), para('')] });
  const before = await text();
  const second = await open();
  await load(second);
  await drag('Opening', 'Business');
  await is(async () => (await tree()).includes('3 Business\n4 Urgent\n4 Opening'), 'an entry is dragged into a subfolder');
  await is(async () => (await treeOf(second)).includes('3 Business\n4 Urgent\n4 Opening'), 'another tab shows it there');
  await drag('Payment', 'Loose', 'No folder');
  await is(async () => (await tree()).endsWith('2 Contracts/Rent\n2 Letters\n3 Business\n4 Urgent\n4 Opening\n2 No folder\n3 Loose\n3 Payment'), 'onto an entry it goes where that one lies');
  await drag('Letters', 'Archive');
  await is(async () => (await tree()).includes('2 Archive\n3 Letters\n4 Business\n5 Urgent\n5 Opening\n2 Contracts/Rent'), 'a folder takes all in it along');
  await drag('Archive', 'Business', '');
  check((await tree()).includes('2 Archive\n3 Letters\n4 Business'), 'library folders: a folder does not go into its own subfolder');
  await lift('Loose');
  await page.mouse.move(700, 500, { steps: 5 });
  check(await marked() === '' && await page.locator('.ghost').count() === 1, 'library folders: nothing is marked over the page');
  await page.mouse.up();
  await page.waitForTimeout(150);
  check(await text() === before && !await page.locator('.ghost').count(), `library folders: a drop on the page changes no text (${await text()})`);

  // Escape ends a drag; the click that follows inserts nothing.
  await lift('Loose');
  const over = await box('Contracts/Rent');
  await page.mouse.move(over.x, over.y, { steps: 5 });
  await is(async () => await marked() === 'Contracts/Rent', 'the folder under the pointer is marked');
  await shot('drag-light');
  const was = await tree();
  await page.keyboard.press('Escape');
  await is(async () => await marked() === '' && !await page.locator('.ghost').count(), 'Escape cancels');
  await page.mouse.up();
  await page.waitForTimeout(150);
  check(await tree() === was && await text() === before, 'library folders: and changes nothing');

  // A folded folder unfolds under a waiting pointer.
  await row('Archive').click();
  await is(async () => !await row('Letters').count(), 'a folder folds');
  await lift('Loose');
  const rest = await box('Archive');
  await page.mouse.move(rest.x, rest.y, { steps: 5 });
  await is(async () => await row('Letters').isVisible(), 'it unfolds under a waiting pointer');
  await page.keyboard.press('Escape');
  await page.mouse.up();

  // By keys: cut and paste, Move to, and too deep a nesting refused.
  await row('Loose').focus();
  await page.keyboard.press('ControlOrMeta+x');
  await is(async () => /ready to be moved/.test(await page.locator('.lib-pane .notice').textContent()), 'cutting a row says what to do');
  await row('Urgent').focus();
  await page.keyboard.press('ControlOrMeta+v');
  await is(async () => (await tree()).includes('5 Urgent\n6 Loose') && await focused() === 'Loose', 'pasting puts it into the folder and keeps the keys');
  await is(async () => /Loose.*moved to.*Urgent/.test(await page.locator('.lib-pane .said').textContent()), 'and says so to a screen reader');
  await row('Archive').focus();
  await page.keyboard.press('Shift+F10');
  await choose('New subfolder…');
  await typed('Deep');
  await menu('Contracts/Rent', 'Move to…');
  await page.locator('dialog[open] select').waitFor();
  await shot('move-to');
  await page.locator('dialog[open] select').selectOption({ label: '\u2003\u2003\u2003\u2003Urgent' });
  await page.locator('dialog[open]').getByText('OK').click();
  await is(async () => (await tree()).includes('5 Urgent\n6 Contracts/Rent\n6 Loose'), 'Move to moves a folder five deep');
  await row('Deep').focus();
  await page.keyboard.press('ControlOrMeta+x');
  await row('Contracts/Rent').focus();
  await page.keyboard.press('ControlOrMeta+v');
  await is(async () => /at most 5 levels/.test(await page.locator('.lib-pane .notice').textContent()), 'no deeper than five');

  // On the bar, through renaming and moving; the menu offers the subfolders.
  await menu('Letters', 'Add to Quick Access Toolbar');
  await menu('Letters', 'Rename folder');
  await typed('Mail');
  const toTop = async (name) => { await row(name).focus(); await page.keyboard.press('ControlOrMeta+x'); await row('AutoText').focus(); await page.keyboard.press('ControlOrMeta+v'); };
  await toTop('Mail');
  await is(async () => (await tree()).includes('\n2 Mail\n3 Business\n4 Urgent\n5 Contracts/Rent\n5 Loose\n4 Opening'), 'a folder moves to the top');
  const pin = page.locator('.quick-bar [data-pin]');
  await is(async () => await pin.count() === 1 && await pin.getAttribute('aria-label') === 'Mail', 'its button follows name and place');
  await ed('ed.commands.setTextSelection(1)');
  await pin.focus();
  await page.keyboard.press('Enter');
  const items = () => page.locator('.category-menu [role="menuitem"]').evaluateAll((all) => all.map((e) => e.textContent.trim()).join());
  await is(async () => await items() === 'Business', 'its menu offers the subfolder');
  // The menu takes the keys a frame after it opens.
  await page.waitForFunction(() => document.activeElement?.closest('.category-menu'));
  await page.keyboard.press('ArrowRight');
  await is(async () => await items() === 'Business,Urgent,Opening', 'which unfolds in place');
  await shot('bar-menu');
  await page.locator('.category-menu').getByText('Opening').click();
  await is(async () => (await text()).startsWith('Text of Opening'), 'and inserts from there');

  // Two of one name become one after a question; a deleted folder leaves its content.
  await menu('Archive', 'New subfolder…');
  await typed('mail');
  accept = false;
  await toTop('mail');
  await is(() => /already a folder.*Merge/.test(said.at(-1)), 'two of one name are merged only after a question');
  check((await tree()).includes('2 Archive\n3 Deep\n3 mail'), 'library folders: refused, both stay');
  accept = true;
  await toTop('mail');
  await is(async () => !await row('mail').count() && (await tree()).includes('2 Mail\n3 Business'), 'then they are one');
  await row('Business').focus();
  await page.keyboard.press('Delete');
  await is(async () => /one level up/.test(said.at(-1)) && (await tree()).includes('2 Mail\n3 Urgent\n4 Contracts/Rent\n4 Loose\n3 Opening'), 'a deleted folder says so and leaves its content one level up');

  // The search says where a hit lies; the save dialog offers every folder.
  await page.locator('.lib-pane .search').fill('loose');
  await is(async () => await tree() === '1 AutoText\n2 Mail\n3 Urgent\n4 Loose' && await row('Loose').locator('.path').textContent() === 'Mail › Urgent', 'a hit shows its path');
  await shot('search');
  await page.locator('.lib-pane .search').fill('');
  await ed('ed.chain().focus().setTextSelection({ from: 1, to: 8 }).run()');
  await page.locator('.lib-pane [data-act="saveText"]').click();
  await page.locator('dialog[open] [data-field="name"]').fill('Saved');
  check((await page.locator('dialog[open] datalist option').evaluateAll((all) => all.map((o) => o.value))).includes('Mail › Urgent'), 'library folders: the dialog lists the subfolders');
  await page.locator('dialog[open] [data-field="category"]').fill('mail › urgent');
  await shot('save');
  // Not by Enter, which in WebKit only closes the field's list of suggestions.
  await page.locator('dialog[open] [data-save]').click();
  await is(async () => (await tree()).includes('3 Urgent\n4 Contracts/Rent\n4 Loose\n4 Saved'), 'an entry is saved into a subfolder');

  // The reader's own templates have folders alike.
  await page.locator('.lib-pane [data-act="saveTemplate"]').click();
  await typed('Lease');
  await is(async () => (await forms()).includes('2 My templates\n3 Lease'), 'a template is kept');
  await row('My templates').hover();
  await row('My templates').locator('[data-act="newFolder"]').click();
  await typed('Homes');
  await drag('Lease', 'Homes');
  await is(async () => (await forms()).includes('3 Homes\n4 Lease'), 'a template is dragged into a folder');
  await drag('Lease', 'Mail', '');
  await page.locator('.lib-pane [data-act="saveTemplate"]').click();
  await page.locator('dialog[open] input').fill('Sublease');
  await page.locator('dialog[open] select').selectOption({ label: '\u2003Homes' });
  await shot('save-template');
  await page.locator('dialog[open]').getByText('OK').click();
  await is(async () => (await forms()).includes('3 Homes\n4 Lease\n4 Sublease'), 'the dialog puts one into a folder');
  await menu('Homes', 'Delete folder');
  await is(async () => (await forms()).includes('2 My templates\n3 Lease\n3 Sublease'), 'deleting the folder keeps the templates');
  await menu('My templates', 'New folder…');
  await typed('Homes');
  await is(async () => (await treeOf(second)).includes('2 Mail\n3 Urgent') && await second.locator('.lib-pane').getByRole('treeitem', { name: 'Homes', exact: true }).count() === 1, 'the other tab followed it all');
  await second.close();
  await load();
  await is(async () => (await forms()).includes('3 Homes\n3 Lease') && (await tree()).includes('4 Saved'), 'all of it is there after a reload');
  await page.mouse.move(700, 500);
  await shot('light');
  if (shots) {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await shot('dark');
    await lift('Loose');
    const to = await box('Archive');
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await shot('drag-dark');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.evaluate(() => { document.documentElement.removeAttribute('data-theme'); localStorage.setItem('edentext-app-language', 'ar'); });
    await load();
    await page.waitForTimeout(600);
    await shot('rtl');
    await lift('Loose');
    const there = await box('Archive');
    await page.mouse.move(there.x, there.y, { steps: 5 });
    await shot('drag-rtl');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.evaluate(() => localStorage.setItem('edentext-app-language', 'en'));
  }

  // A full library: a drag scrolls at the edge, and a folder with half of it moves in one go.
  await store(Array.from({ length: 4980 }, (_, i) => entry(`n${i}`, `Clause ${String(i).padStart(4, '0')}`, i % 2 ? 'Zone' : 'Part', `Sub ${i % 40}`)));
  await load();
  await is(() => row('Part').isVisible(), '5,000 entries load');
  check(await page.locator('.lib-pane [role="treeitem"]').count() < 120, 'library folders: only the rows in view are drawn');
  await lift('Clause 0000');
  const pane = await page.locator('.lib-pane .body').boundingBox();
  await page.mouse.move(pane.x + 90, pane.y + pane.height - 5, { steps: 5 });
  const scrolled = () => page.locator('.lib-pane .body').evaluate((e) => e.scrollTop);
  const start = await scrolled();
  await is(async () => await scrolled() > start + 1000, 'a drag at the edge scrolls');
  const frames = await page.evaluate(() => new Promise((done) => { let worst = 0, last = performance.now(), n = 0; const step = (t) => { worst = Math.max(worst, t - last); last = t; if (++n < 40) requestAnimationFrame(step); else done(worst); }; requestAnimationFrame(step); }));
  check(frames < 400, `library folders: without delay (worst frame ${Math.round(frames)} ms)`);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.locator('.lib-pane .body').evaluate((e) => { e.scrollTop = 0; });
  await is(() => row('Part').isVisible(), 'back at the top');
  await row('Part').focus();
  await page.keyboard.press('ControlOrMeta+x');
  await row('Mail').focus();
  const at = Date.now();
  await page.keyboard.press('ControlOrMeta+v');
  const done = await until(async () => await row('Part').getAttribute('aria-level') === '3', 30_000);
  check(done && Date.now() - at < 8000, `library folders: a folder of 2,490 entries moves (${Date.now() - at} ms)`);
  const kept = await page.evaluate(() => new Promise((ok) => { const open = indexedDB.open('edentext-autotext'); open.onsuccess = () => { const all = open.result.transaction('entries').objectStore('entries').getAll(); all.onsuccess = () => { open.result.close(); ok([all.result.filter((e) => e.name).length, all.result.filter((e) => e.category === 'Mail' && e.sub?.[0] === 'Part').length].join()); }; }; }));
  check(kept === '4984,2490', `library folders: and none is lost (${kept})`);
  check(!errors.length, `library folders: no page errors (${errors.slice(0, 3).join(' | ')})`);
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await libraryFoldersUi(page, check, process.env.SHOTS);
  } catch (err) {
    check(false, `library folders threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
