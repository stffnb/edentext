// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The quick access bar: every command on offer finds its control in whatever tab, runs from
// another tab with its state shown, opens its menu or picker at the bar's button; right click,
// the customise dialog and the settings rows fill it. The right click on a style (styleMenu). run.mjs calls it; `node tests/dom/quickAccess.mjs` runs it alone.
import { checker, openApp, previewServer, settle, until } from '../browser.mjs';

const KEY = 'edentext-quick-access';
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const row = (...texts) => ({ type: 'tableRow', content: texts.map((x) => ({ type: 'tableCell', content: [para(x)] })) });
const DOC = { type: 'doc', content: [para('Cherry'), para('Apple'), { type: 'table', content: [row('one', 'two'), row('three', 'four')] }, para('end')] };

export async function quickAccess(page, check) {
  await page.evaluate((doc) => {
    localStorage.clear();
    localStorage.setItem('edentext-doc', JSON.stringify(doc));
    sessionStorage.setItem('dom-staged-doc', JSON.stringify(doc));
  }, DOC);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page, true);

  // The list as another tab of the browser would write it: the bar follows without a reload.
  const put = async (position, commands) => {
    await page.evaluate(([k, v]) => {
      localStorage.setItem(k, v);
      window.dispatchEvent(new StorageEvent('storage', { key: k }));
    }, [KEY, JSON.stringify({ position, commands })]);
    await page.waitForTimeout(400);
  };
  const stored = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{"position":"off","commands":[]}'), KEY);
  const select = async (text, to = text) => {
    await page.evaluate(([a, b]) => {
      const { editor } = document.querySelector('.tiptap');
      const at = (x) => { let p = 0; editor.state.doc.descendants((n, i) => { if (n.isText && n.text === x) p = i; }); return p; };
      editor.chain().focus().setTextSelection({ from: at(a), to: at(b) + b.length }).run();
    }, [text, to]);
    await page.waitForTimeout(300);
  };
  const pin = (id) => page.locator(`[data-pin="${id}"]`);
  const pins = () => page.evaluate(() => [...document.querySelectorAll('[data-pin]')].map((b) => b.dataset.pin));
  const attr = (id, name) => pin(id).getAttribute(name);
  // Whether anything is to be seen on each button: its picture has a second colour.
  const faces = async () => {
    const out = [];
    for (const b of await page.locator('[data-pin]').all()) {
      const png = (await b.screenshot()).toString('base64');
      out.push(await b.evaluate(async (el, data) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
        g.drawImage(img, 0, 0);
        const px = g.getImageData(4, 4, img.width - 8, img.height - 8).data;
        let ink = 0;
        for (let i = 4; i < px.length; i += 4) if (Math.abs(px[i] - px[0]) + Math.abs(px[i + 1] - px[1]) + Math.abs(px[i + 2] - px[2]) > 40) ink++;
        return { id: el.dataset.pin, ink: ink > 5, name: !!el.querySelector('.name') };
      }, png));
    }
    return out;
  };
  const inText = () => page.evaluate(() => !!document.activeElement?.closest('.tiptap'));
  const openTab = () => page.locator('.ribbon-tab.active').getAttribute('data-tab');
  const customise = () => page.locator('dialog[open]:has([data-list="chosen"])');

  check(!await page.locator('.quick-bar, .backstage').count(), 'quick access: off at first, and nothing of it is rendered');

  // Right click on a command switches the bar on with it.
  await page.locator('.ribbon-body [data-cmd="bold"]').click({ button: 'right' });
  await page.getByText('Add to Quick Access Toolbar', { exact: true }).click();
  check(JSON.stringify(await stored()) === '{"position":"above","commands":["bold"]}' && await pin('bold').count() === 1,
    `quick access: a right click adds the command and shows the bar (${JSON.stringify(await stored())})`);

  // Every offered command has its control: in the open tab, out of sight, or in the File menu.
  await page.click('[data-quick-options]');
  await page.getByText('Customize Quick Access Toolbar…', { exact: true }).click();
  const offered = await customise().locator('[data-list="all"] [data-choice]').evaluateAll((els) => els.map((e) => e.dataset.choice));
  const groupOf = await customise().locator('[data-list="all"] [data-choice]').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.dataset.choice, e.closest('[role="group"]').getAttribute('aria-label')])));
  const nameless = await customise().locator('[data-list="all"] .text').evaluateAll((els) => els.filter((e) => !e.textContent.trim()).length);
  await page.keyboard.press('Escape');
  await select('one');
  const lost = [];
  const blank = [];
  const names = [];
  for (let i = 0; i < offered.length; i += 60) {
    await put('above', offered.slice(i, i + 60));
    lost.push(...await page.evaluate(() => [...document.querySelectorAll('[data-pin]')].filter((b) => b.title.endsWith('Not available at the cursor position')).map((b) => b.dataset.pin)));
    const drawn = await faces();
    blank.push(...drawn.filter((f) => !f.ink).map((f) => f.id));
    names.push(...drawn.filter((f) => f.name).map((f) => f.id));
  }
  check(!blank.length, `quick access: every button shows something (blank: ${blank.join(' ') || 'none'}; ${names.length} show their name: ${names.join(' ')})`);
  await put('above', ['autoText', 'autoTextSave']);
  const drawn = await page.locator('[data-pin] svg').evaluateAll((els) => els.map((e) => e.innerHTML));
  check(drawn.length === 2 && drawn[0] !== drawn[1], 'quick access: AutoText and saving to it each have a picture of their own');
  // Only the tabs of an object that is not selected may be missing.
  const there = await page.locator('.ribbon-tab-file, .ribbon-tab').evaluateAll((els) => els.map((e) => e.textContent.trim()));
  const stray = lost.filter((id) => there.includes(groupOf[id]));
  check(offered.length > 300 && !nameless, `quick access: ${offered.length} commands on offer, each with a name`);
  check(!stray.length && lost.length > 0, `quick access: each finds its control in the shown tabs, the open one or not (missing: ${stray.join(' ') || 'none'}; ${lost.length} of hidden tabs)`);

  const LIST = ['bold', 'sortParagraphs', 'sort-asc', 'fontColor', 'shapes', 'symbol', 'table', 'margins', 'spellLanguage', 'docProperties', 'insertAbove'];
  for (const position of ['above', 'below']) {
    const at = (text) => `quick access ${position}: ${text}`;
    await put(position, LIST);
    await select('Cherry');
    const bar = await page.locator('.quick-bar').boundingBox();
    const tabs = await page.locator('.ribbon-tabs').boundingBox();
    check(position === 'above' ? bar.y + bar.height <= tabs.y + 1 : bar.y > tabs.y + 60, at('in its place'));

    // A switch: acts on the text, shows it, and typing goes on.
    await pin('bold').click();
    await until(async () => await attr('bold', 'aria-pressed') === 'true', 3000);
    check(await attr('bold', 'aria-pressed') === 'true' && await page.locator('.tiptap strong').count() === 1 && await inText(), at('Bold acts, shows pressed and leaves the focus in the text'));
    await pin('bold').click();
    await until(async () => await attr('bold', 'aria-pressed') === null, 3000);
    check(await attr('bold', 'aria-pressed') === null, at('Bold off again'));

    // Greyed with its reason, then free, as the selection allows.
    check(await attr('sort-asc', 'aria-disabled') === 'true' && (await attr('insertAbove', 'title')).includes('Not available'), at('what the cursor does not allow is greyed and says why'));
    await select('Cherry', 'Apple');
    check(await attr('sort-asc', 'aria-disabled') === null, at('two paragraphs selected free the sort'));
    await pin('sort-asc').click();
    await page.waitForTimeout(200);
    check((await page.locator('.tiptap').innerText()).startsWith('Apple') && await inText(), at('an entry of a menu runs without the menu'));
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());

    // Menus and pickers, of the open tab and of closed ones: at the button, gone with a second press or Escape.
    await select('Cherry', 'Apple');
    const PANELS = { sortParagraphs: '.ribbon-menu', fontColor: '.color-dropdown', shapes: '.shape-menu', symbol: '.char-dropdown', table: '.table-dropdown', margins: '.ribbon-menu', spellLanguage: '.spelling-menu' };
    for (const [id, css] of Object.entries(PANELS)) {
      const panel = page.locator(`.ribbon :is(${css})`).filter({ visible: true }).first();
      const open = async () => { await pin(id).click(); await panel.waitFor({ timeout: 3000 }).catch(() => {}); return panel.boundingBox({ timeout: 500 }).catch(() => null); };
      const box = await open();
      const btn = await pin(id).boundingBox();
      check(!!box && Math.abs(box.x - btn.x) < 4 && box.y >= btn.y + btn.height - 1 && box.y < btn.y + btn.height + 12, at(`${id} opens at its button (${JSON.stringify(box)} at ${JSON.stringify(btn)})`));
      await pin(id).click();
      await page.waitForTimeout(200);
      const second = await panel.count();
      await open();
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      check(!second && !await panel.count() && await inText(), at(`${id} closes with a second press and with Escape, back in the text`));
    }

    // The modeless windows too; the button that opened one closes it, though the focus is in its field.
    await put(position, ['bold', 'link', 'bookmark', 'mailMergeSource']);
    for (const [id, css] of Object.entries({ link: '.lk', bookmark: '.bm' })) {
      await select('Cherry', 'Apple');
      const win = page.locator(css).filter({ visible: true });
      await pin(id).click();
      await win.waitFor({ timeout: 3000 }).catch(() => {});
      const box = await win.boundingBox({ timeout: 500 }).catch(() => null);
      const btn = await pin(id).boundingBox();
      await pin(id).click();
      await page.waitForTimeout(200);
      check(!!box && Math.abs(box.x - btn.x) < 4 && box.y >= btn.y + btn.height - 1 && box.y < btn.y + btn.height + 12 && !await win.count() && await inText(),
        at(`the ${id} window opens at its button and closes with a second press, back in the text (${JSON.stringify(box)} at ${JSON.stringify(btn)})`));
    }
    // Without a data source its button asks for the file; there is no menu yet.
    const chooser = page.waitForEvent('filechooser', { timeout: 3000 }).then(() => true, () => false);
    await pin('mailMergeSource').click();
    check(await chooser, at('the mail merge source asks for its file'));
    await put(position, LIST);

    // From the File menu a dialog; from a table's own tab a command, the open tab staying.
    await pin('docProperties').click();
    const dialog = page.locator('dialog[open]');
    await dialog.waitFor({ timeout: 5000 }).catch(() => {});
    check(await dialog.count() === 1, at('a File command opens its dialog'));
    await page.keyboard.press('Escape');
    await select('one');
    const tab = await openTab();
    await pin('insertAbove').click();
    await until(async () => await page.locator('.tiptap tr').count() === 3, 3000);
    check(await page.locator('.tiptap tr').count() === 3 && await openTab() === tab && await inText(), at('a table command runs with its tab closed'));
    await page.evaluate(() => document.querySelector('.tiptap').editor.commands.undo());
  }

  // By keyboard: one stop, arrows, Enter into the menu, Escape back to the button.
  await pin('bold').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('End');
  await page.keyboard.press('Home');
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight');
  const walked = await page.evaluate(() => document.activeElement?.dataset?.pin);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const inMenu = await page.evaluate(() => !!document.activeElement?.closest('.ribbon-menu'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(walked === 'margins' && inMenu && await page.evaluate(() => document.activeElement?.dataset?.pin) === 'margins',
    `quick access: arrows walk the bar, Enter goes into the menu, Escape back (${walked}, ${inMenu})`);

  // The dialog: search, add, move, remove, Cancel keeps nothing, OK all of it.
  await put('below', ['bold', 'italic']);
  const openDialog = async () => { await page.click('[data-quick-options]'); await page.getByText('Customize Quick Access Toolbar…', { exact: true }).click(); await customise().waitFor(); };
  const act = (name) => customise().locator(`[data-customize="${name}"]`).click();
  const chosen = () => customise().locator('[data-list="chosen"] [data-choice]').evaluateAll((els) => els.map((e) => e.dataset.choice).join());
  await openDialog();
  await customise().locator('input[type="search"]').fill('footnote');
  await customise().locator('[data-list="all"] [data-choice="footnote"]').click();
  await act('add');
  const added = await chosen();
  await act('down');
  const moved = await chosen();
  await customise().locator('[data-list="chosen"] [data-choice="bold"]').click();
  await act('remove');
  const removed = await chosen();
  check(added === 'bold,footnote,italic' && moved === 'bold,italic,footnote' && removed === 'italic,footnote', `quick access dialog: add, move, remove (${added} / ${moved} / ${removed})`);
  await act('cancel');
  check((await pins()).join() === 'bold,italic', 'quick access dialog: Cancel changes nothing');
  await openDialog();
  await act('clear');
  await customise().locator('[data-list="all"] [data-choice="footnote"]').dblclick();
  await act('ok');
  await page.waitForTimeout(200);
  check((await pins()).join() === 'footnote', `quick access dialog: Remove all, then a double click adds; OK keeps it (${await pins()})`);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.quick-bar');
  check((await pins()).join() === 'footnote', 'quick access: the bar outlives a reload');

  // Off from its own menu takes the bar and the hidden tabs away; the list stays.
  // The menu goes with the entry that was clicked: the keys go back to the text, also after
  // one that changes nothing.
  for (const [tab, menu, entry] of [['layout', 'margins', 'margins-normal'], ['home', 'changeCase', 'case-sentence']]) {
    await select('Apple');
    await page.locator(`.ribbon-tab[data-tab="${tab}"]`).click();
    await page.locator(`.ribbon-body [data-cmd="${menu}"]`).click();
    await page.locator(`.ribbon-menu [data-cmd="${entry}"]`).click();
    check(await until(inText, 2000), `quick access: the text has the keys after ${entry} in its menu`);
  }

  await pin('footnote').click({ button: 'right' });
  await page.getByText('Remove from Quick Access Toolbar', { exact: true }).click();
  check(!(await pins()).length && await page.locator('.quick-bar .hint').count() === 1, 'quick access: a right click removes; the empty bar says how to fill it');
  await page.click('[data-quick-options]');
  await page.locator('.pin-menu').getByText('Off', { exact: true }).click();
  await page.waitForTimeout(200);
  check(!await page.locator('.quick-bar, .backstage').count(), 'quick access: switched off again');
}

// A right click on a style, in the gallery, its menu or among the table styles, opens the style
// manager on it or gives it the formatting at the caret.
export async function styleMenu(page, check) {
  await page.evaluate((doc) => {
    const { editor } = document.querySelector('.tiptap');
    editor.commands.setContent(doc);
    editor.chain().focus().setTextSelection({ from: 1, to: 7 }).setColor('#c00000').setTextSelection(3).run();
  }, DOC);
  await page.waitForTimeout(300);
  const entry = (name) => page.locator('.pin-menu').getByRole('menuitem', { name, exact: true });
  const dialog = page.locator('dialog.styles[open]');
  const managed = async (what, name) => {
    await entry('Modify…').click();
    await dialog.waitFor();
    const at = await until(async () => (await dialog.locator('.entry.active').textContent()).includes(name), 2000);
    check(at, `Modify… on ${what} opens the style manager on it (${(await dialog.locator('.entry.active').textContent()).trim()})`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.waitForTimeout(150);
  };
  const typed = async (what, want) => {
    await page.keyboard.type('q');
    const text = await page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.firstChild.textContent);
    check(text === want, `keys after ${what} go to the text (${text})`);
  };
  await page.locator('.ribbon-tab[data-tab="home"]').click();
  const tile = page.locator('.gallery-strip [data-style="Heading 2"]');
  await tile.click({ button: 'right' });
  check(await page.locator('.pin-menu').getByRole('menuitem').count() > 3, 'a style’s menu keeps the entries for the quick access bar');
  await managed('a gallery style', 'Heading 2');
  await typed('the manager opened from a style', 'Chqerry');
  await tile.click({ button: 'right' });
  await entry('Update from selection').click();
  const color = await until(() => page.evaluate(() => {
    const p = document.querySelector('.tiptap > h2');
    return !!p && getComputedStyle(p).color === 'rgb(192, 0, 0)' && !p.querySelector('[style*="color"]');
  }), 3000);
  check(color, 'Update from selection gives the style the caret’s formatting');
  await typed('updating a style', 'Chqqerry');
  // The menu key brings the same menu, for the arrow keys. The command before it gives the text its focus late.
  await page.waitForTimeout(300);
  await tile.focus();
  await tile.dispatchEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 });
  await until(() => page.evaluate(() => !!document.activeElement?.closest('.pin-menu')), 3000);
  await page.keyboard.press('ArrowDown');
  check(await entry('Modify…').evaluate((el) => el === document.activeElement), 'the menu key’s menu takes the arrow keys');
  await page.keyboard.press('Escape');
  await page.locator('.gallery-more').click();
  await page.locator('.gallery-menu [data-family="character"]').first().click({ button: 'right' });
  const char = (await page.locator('.gallery-menu [data-family="character"]').first().textContent()).trim();
  await managed('a character style', char);
  check(await page.locator('.gallery-menu').count() === 0, 'the gallery’s menu is closed by then');
  await page.evaluate(() => {
    const { editor } = document.querySelector('.tiptap');
    let at = 0;
    editor.state.doc.descendants((n, i) => { if (n.isText && n.text === 'one') at = i; });
    editor.chain().focus().setTextSelection(at).run();
  });
  await page.locator('.ribbon-tab[data-tab="tableDesign"]').click();
  const table = page.locator('.tsp-strip [data-style]').last();
  await table.scrollIntoViewIfNeeded();
  const name = await table.getAttribute('title');
  await table.click({ button: 'right' });
  check(await page.locator('.pin-menu').getByRole('menuitem').count() === 1, 'a table style offers the manager alone');
  await managed('a table style', name);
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
    await quickAccess(page, check);
    await styleMenu(page, check);
    check(!pageErrors.length, `no page errors (${pageErrors.slice(0, 3).join(' | ')})`);
  } catch (err) {
    check(false, `quick access threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
