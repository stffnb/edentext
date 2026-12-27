// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The Review tab's Spelling button: its picture goes to the next misspelt word, its menu switches
// the check off and on (one switch with Settings and the language "No spell check"), and with
// checking off the picture opens the menu and F7 asks. run.mjs calls it; alone:
// `DOM_PORT=n node tests/dom/spellingButton.mjs`, SHOTS=dir for pictures.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer, until } from '../browser.mjs';

const BODY = '.tiptap-host .tiptap';
const start = async (browser, port, { locale = 'en-US', config, stored = {}, ...opts } = {}) => {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale, serviceWorkers: 'block', ...opts });
  if (config) await page.route('**/edentext.config.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(config) }));
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await page.evaluate((stored) => {
    localStorage.clear();
    for (const [k, v] of Object.entries({ 'edentext-doc-language': 'en', 'edentext-ai': '{"enabled":false}', ...stored })) localStorage.setItem(k, v);
  }, stored);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector(BODY, { timeout: 15_000 });
  await page.evaluate((sel) => document.querySelector(sel).editor.chain().setContent('<p>A wrongg word</p><p>Another mistakke here</p>').setTextSelection(1).run(), BODY);
  await page.click('.ribbon-tab[data-tab="review"]');
  return page;
};

export async function spellingButton(browser, port, check, pageErrors) {
  const off = [];
  const same = (what, got, want) => { if (got !== want) off.push(`${what}: ${got}, not ${want}`); };
  const report = (text) => { check(off.length === 0, `${text}${off.length ? ` (${off.length}): ${off.slice(0, 8).join(' | ')}` : ''}`); off.length = 0; };
  let page = await start(browser, port);
  collectErrors(page, pageErrors, 'spelling button: ');
  const dialogs = [];
  let answer = true;
  page.on('dialog', (d) => { dialogs.push(d.message()); return answer ? d.accept() : d.dismiss(); });
  const waves = () => page.evaluate((sel) => {
    const st = document.querySelector(sel).editor.state;
    return st.plugins.find((p) => p.key.startsWith('spellCheck$')).getState(st).set.find().length;
  }, BODY);
  const checked = async (what, n) => { if (!await until(async () => await waves() === n, 15_000)) off.push(`${what}: ${await waves()} words marked, not ${n}`); };
  const selected = () => page.evaluate((sel) => { const { state } = document.querySelector(sel).editor; return state.doc.textBetween(state.selection.from, state.selection.to); }, BODY);
  const picture = page.locator('.ribbon-body [data-cmd="nextSpellingError"]');
  const arrow = page.locator('.ribbon-body [data-cmd="spellingMenu"]');
  const menu = page.locator('.ribbon-body .spelling-menu');
  const row = (name) => menu.locator(':scope > button', { hasText: name });
  const open = async () => { if (!await menu.count()) await arrow.click(); await menu.waitFor({ timeout: 3000 }); };
  const language = () => page.evaluate(() => localStorage.getItem('edentext-doc-language'));
  const own = () => page.evaluate((sel) => document.querySelector(sel).editor.state.doc.lastChild.attrs.lang, BODY);
  const ticked = async () => { await open(); const v = await row('Check spelling').getAttribute('aria-checked'); await page.keyboard.press('Escape'); return v; };
  const setting = async (flip) => {
    await page.click('.qa-btn[title="Settings"]');
    await page.locator('dialog[open] .nav-item', { hasText: 'Review' }).click();
    const input = page.locator('dialog[open] [data-setting="spelling"] input');
    if (flip) await input.click({ force: true });
    const v = await input.isChecked();
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
    return v;
  };
  const wordMenu = page.locator('.cm-menu', { hasText: 'Turn Off Spell Check' });
  try {
    // The picture goes to the errors; the menu lists everything in order.
    await checked('at first', 2);
    await picture.click();
    await wordMenu.waitFor({ timeout: 5000 });
    same('the first error', await selected(), 'wrongg');
    await page.keyboard.press('Escape');
    await open();
    const rows = await menu.locator(':scope > button, :scope > .rb-menu-label, :scope > .rb-sub-wrap > button').evaluateAll((els) => els.map((e) => e.textContent.replace(/[✓›]/g, '').trim()).join('|'));
    same('the menu', rows, 'Next spelling errorF7|Check spelling|Grammar|Spell-check language|For all text|For selection|Detect language automatically');
    await row('Next spelling error').click();
    await wordMenu.waitFor({ timeout: 5000 });
    same('the next error', await selected(), 'mistakke');
    same('the group at the end is gone', await page.locator('.ribbon-body :is(.lang-picker, .gr-toggle)').count(), 0);

    // Off at the word; the picture then opens the menu, where it goes on again.
    await wordMenu.locator('button', { hasText: 'Turn Off Spell Check' }).click();
    await checked('off at the word', 0);
    same('the keys after it', await page.evaluate(() => !!document.activeElement?.closest('.tiptap')), true);
    same('Settings after the word menu', await setting(), false);
    await picture.click();
    same('the picture with checking off', await menu.count(), 1);
    same('next error, off', await row('Next spelling error').isDisabled(), true);
    await row('Check spelling').click();
    await checked('on in the menu', 2);
    same('the language after off and on', await language(), 'en');
    same('Settings after the menu', await setting(), true);
    same('off in Settings', await setting(true), false);
    same('the menu after Settings', await ticked(), 'false');
    await setting(true);
    await checked('on in Settings', 2);
    report('the Spelling button goes to the errors, and its menu, the word menu and Settings switch one check');

    // "No spell check" is off too; on again brings the language back and leaves a paragraph's own.
    await page.click('.statusbar .lang-picker');
    await page.locator('.menu-layer').getByRole('menuitemcheckbox', { name: 'Deutsch', exact: true }).click();
    await page.click('.statusbar .lang-picker');
    await page.locator('.menu-layer').getByRole('menuitemcheckbox', { name: 'No spell check', exact: true }).click();
    await until(async () => await language() === 'none');
    same('the menu after No spell check', await ticked(), 'false');
    same('Settings after No spell check', await setting(), false);
    await page.evaluate((sel) => document.querySelector(sel).editor.chain().setTextSelection(20).setBlockLanguage('en-US').run(), BODY);
    await open();
    await row('Check spelling').click();
    await until(async () => await language() === 'de');
    same('the language back', `${await language()} ${await own()} ${await ticked()}`, 'de en-US true');
    await page.click('.statusbar .lang-picker');
    await page.locator('.menu-layer').getByRole('menuitemcheckbox', { name: 'English (US)', exact: true }).click();
    await checked('English again', 2);

    // F7 with checking off says so and offers to turn it on.
    await open();
    await row('Check spelling').click();
    await checked('off in the menu', 0);
    await page.evaluate((sel) => document.querySelector(sel).editor.commands.focus(1), BODY);
    dialogs.length = 0;
    answer = false;
    await page.keyboard.press('F7');
    await until(() => dialogs.length, 3000);
    same('F7 declined', `${dialogs.join()} ${await waves()}`, 'Spell check is off. Turn it on? 0');
    answer = true;
    await page.keyboard.press('F7');
    await checked('F7 accepted', 2);

    // By keyboard: the arrow, a submenu and back.
    await arrow.focus();
    await page.keyboard.press('Enter');
    await menu.waitFor({ timeout: 3000 });
    await menu.locator('[data-cmd="spellLanguage"]').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    same('into the submenu', await page.evaluate(() => document.activeElement?.textContent.trim()), 'No spell check');
    await page.keyboard.press('ArrowLeft');
    same('back to its row', await page.evaluate(() => document.activeElement?.dataset.cmd), 'spellLanguage');
    await page.keyboard.press('Escape');
    same('Escape', await menu.count(), 0);

    // The grammar row greys with its reason where no engine reads the language.
    await page.click('.statusbar .lang-picker');
    await page.locator('.menu-layer').getByRole('menuitemcheckbox', { name: 'Deutsch', exact: true }).click();
    await open();
    same('grammar in German', `${await row('Grammar').getAttribute('aria-disabled')} ${await row('Grammar').getAttribute('title')}`, 'true Grammar checking is only available for English.');
    await page.keyboard.press('Escape');

    // From the search, whatever tab is open.
    await page.click('.ribbon-tab[data-tab="home"]');
    await page.fill('.cmd-search input', 'Spell-check language');
    await page.click('#cmd-search-spellLanguage');
    await menu.locator('.rb-submenu:visible').waitFor({ timeout: 3000 }).catch(() => off.push('the search does not open the languages'));
    await page.keyboard.press('Escape');
    await page.fill('.cmd-search input', 'Check spelling');
    await page.click('#cmd-search-checkSpelling');
    await checked('off from the search', 0);

    // Restrict Editing greys both halves.
    await page.evaluate(() => localStorage.setItem('edentext-edit-restriction', JSON.stringify({ mode: 'readOnly' })));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector(BODY, { timeout: 15_000 });
    await page.click('.ribbon-tab[data-tab="review"]');
    same('restricted', `${await picture.isDisabled()} ${await arrow.isDisabled()}`, 'true true');
    report('"No spell check" is the same switch and on again restores the language; F7 asks, keys and search reach the menu');
    await page.close();

    // Pinned to the quick access bar the language list opens at its button, from another tab.
    page = await start(browser, port, { stored: { 'edentext-quick-access': JSON.stringify({ position: 'above', commands: ['spellLanguage', 'nextSpellingError'] }) } });
    collectErrors(page, pageErrors, 'spelling button, pinned: ');
    await checked('pinned, at first', 2);
    await page.click('.ribbon-tab[data-tab="home"]');
    await page.waitForTimeout(400);
    await page.click('[data-pin="spellLanguage"]');
    const list = page.locator('.spelling-menu .rb-submenu').filter({ visible: true });
    await list.waitFor({ timeout: 3000 }).catch(() => off.push('no list at the pinned button'));
    await list.getByRole('menuitemcheckbox', { name: 'Français', exact: true }).click();
    await until(async () => await language() === 'fr');
    same('picked at the pinned button', await language(), 'fr');
    report('a pinned spell-check language still opens its list at the button');
    await page.close();

    // The installation's switch greys the row with the reason; F7 gives it as well.
    page = await start(browser, port, { config: { spelling: { enabled: false } } });
    collectErrors(page, pageErrors, 'spelling button, host: ');
    const said = [];
    page.on('dialog', (d) => { said.push(d.message()); return d.accept(); });
    const reason = 'The administrator has turned spell checking off';
    await page.locator('.ribbon-body [data-cmd="nextSpellingError"]').click();
    const hostRow = page.locator('.spelling-menu [data-cmd="checkSpelling"]');
    same('the host row', [await hostRow.getAttribute('aria-checked'), await hostRow.getAttribute('aria-disabled'), await hostRow.getAttribute('title')].join(), `false,true,${reason}`);
    await hostRow.click({ force: true });
    same('a click on it', await page.evaluate(() => localStorage.getItem('edentext-spell-check')), null);
    await page.keyboard.press('Escape');
    await page.evaluate((sel) => document.querySelector(sel).editor.commands.focus(), BODY);
    await page.keyboard.press('F7');
    await until(() => said.length, 3000);
    same('F7', said.join(), reason);
    report("the installation's switch greys the check with its reason");
  } finally {
    await page.close();
  }
}

async function pictures(browser, port, dir) {
  for (const [locale, colorScheme, width] of [['en-US', 'light', 1600], ['en-US', 'dark', 1600], ['de-DE', 'light', 760], ['de-DE', 'dark', 1280], ['ar', 'light', 1600], ['ar', 'dark', 760]]) {
    const page = await start(browser, port, { locale, colorScheme, viewport: { width, height: 860 } });
    const shot = (what) => page.screenshot({ path: join(dir, `${what}-${locale}-${colorScheme}-${width}.png`) });
    await page.waitForTimeout(800);
    await shot('tab');
    await page.click('.ribbon-body [data-cmd="spellingMenu"]');
    await page.waitForTimeout(250);
    await shot('menu');
    await page.click('.ribbon-body [data-cmd="spellLanguage"]');
    await page.waitForTimeout(250);
    await shot('languages');
    await page.keyboard.press('Escape');
    await page.click('.ribbon-body [data-cmd="nextSpellingError"]');
    await page.waitForTimeout(500);
    await shot('word');
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await spellingButton(browser, port, check, pageErrors);
    if (process.env.SHOTS) await pictures(browser, port, process.env.SHOTS);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
