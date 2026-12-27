// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The spelling language menu: its list sets the whole document's language and clears what
// paragraphs and runs name, one undo step for both; its submenu sets the paragraph or the
// selection. In a header the list reaches the body and the zones, the submenu the zone alone.
// The settings' document language and the assistant's set_language without a range do as the list.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/languageMenu.mjs`, SHOTS=dir for pictures.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MOD, checker, collectErrors, devServer, openApp } from '../browser.mjs';

const text = (t, lang) => ({ type: 'text', text: t, ...(lang ? { marks: [{ type: 'textStyle', attrs: { lang } }] } : {}) });
const para = (lang, ...content) => ({ type: 'paragraph', attrs: { lang }, content });
const MIXED = [para(null, text('plain')), para('fr-FR', text('bonjour')), para(null, text('one '), text('dos', 'es-ES'))];
const PLAIN = [para(null, text('plain')), para(null, text('second'))];
// What `state` reads: paragraph languages, run languages, the caret.
const OWN = '-,fr-FR,-|es-ES';
const BODY = '.tiptap-host .tiptap';

export async function languageMenu(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'language menu: ');
  const off = [];
  const same = (what, got, want) => { if (got !== want) off.push(`${what}: ${got}, not ${want}`); };
  const language = () => page.evaluate(() => ['', '-other'].map((k) => localStorage.getItem(`edentext-doc-language${k}`) ?? '-').join('/'));
  const own = () => page.evaluate((sel) => {
    const runs = [], blocks = [];
    document.querySelector(sel).editor.state.doc.descendants((n) => {
      if (n.isTextblock) blocks.push(n.attrs.lang ?? n.attrs.langAsian ?? '-');
      for (const m of n.marks) if (m.type.name === 'textStyle') runs.push(m.attrs.lang ?? m.attrs.langAsian ?? '-');
    });
    return `${blocks}|${runs}`;
  }, BODY);
  const selection = () => page.evaluate((sel) => { const s = document.querySelector(sel).editor.state.selection; return `${s.from}-${s.to}`; }, BODY);
  const steps = () => page.evaluate(() => window.__docs);
  // Longer than a store's change gathers before it lands as a step (stateHistory.ts).
  const landed = () => page.waitForTimeout(700);
  const load = async (content, from, to = from) => {
    await page.evaluate(([sel, content, from, to]) => {
      const ed = document.querySelector(sel).editor;
      ed.commands.setContent({ type: 'doc', content });
      ed.chain().focus().setTextSelection({ from, to }).run();
      if (window.__docs === undefined) ed.on('transaction', ({ transaction }) => { if (transaction.docChanged) window.__docs++; });
      window.__docs = 0;
    }, [BODY, content, from, to]);
    await landed();
  };
  const picker = () => page.locator('.statusbar .lang-picker');
  const menu = page.locator('.menu-layer > .cm-menu');
  const sub = menu.locator('.cm-sub');
  const open = async () => { await page.waitForTimeout(350); await picker().click(); await menu.waitFor(); };
  const openSub = async () => { await menu.locator('.cm-subwrap > button').click(); await sub.waitFor(); };
  const entry = (list, name) => list.getByRole('menuitemcheckbox', { name, exact: true });
  const ticks = (list) => list.locator(':scope > [aria-checked="true"]').allTextContents().then((l) => l.map((s) => s.trim()).filter((s) => !/automatically/.test(s)).join('+') || 'none');
  const forDocument = async (name) => { await open(); await entry(menu.locator(':scope'), name).first().click(); await landed(); };
  const forPlace = async (name) => { await open(); await openSub(); await entry(sub, name).click(); await landed(); };
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(200); };
  // The assistant's provider: calls set_language with `call`, then answers.
  let call = {}, asked = 0;
  await page.route('http://mock.test/**', (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const done = JSON.parse(route.request().postData() ?? '{}').messages?.at(-1)?.role === 'tool';
    const delta = done ? { content: 'All set.' } : { tool_calls: [{ index: 0, id: 'c1', function: { name: 'set_language', arguments: JSON.stringify(call) } }] };
    return route.fulfill({ status: 200, headers: { ...headers, 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n` });
  });
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-user-name', 'Tester'); localStorage.setItem('edentext-doc-language', 'en'); localStorage.setItem('edentext-doc-language-tag', 'en-US'); localStorage.setItem('edentext-ai', JSON.stringify({ enabled: true, provider: 'openai', endpoint: 'http://mock.test/v1', model: 'm' })); });
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector(BODY, { timeout: 15_000 });

    // The ticks: the document's language in the list, the cursor's in the submenu.
    await load(MIXED, 10);
    await open();
    const headings = await menu.locator(':scope > button[disabled]').allTextContents();
    same('the heading', headings.map((s) => s.trim()).join('+'), 'For all text');
    same('ticked for the document', await ticks(menu), 'English (US)');
    same('the submenu', (await menu.locator('.cm-subwrap > button').textContent()).trim(), 'For paragraph');
    await openSub();
    same('ticked for the paragraph', await ticks(sub), 'Français');
    await page.keyboard.press('Escape');
    same('the button', (await picker().textContent()).trim(), 'Français');
    await load(MIXED, 2, 12);
    await open();
    same('the submenu over a selection', (await menu.locator('.cm-subwrap > button').textContent()).trim(), 'For selection');
    await openSub();
    same('ticked over two languages', await ticks(sub), 'none');
    await page.keyboard.press('Escape');

    // The whole document: overrides go with it, one step back and forth, the caret in place.
    await load(MIXED, 10);
    await forDocument('Deutsch');
    same('for all text', `${await language()} ${await own()} ${await selection()}`, 'de/- -,-,-| 10-10');
    await key(`${MOD}+z`);
    same('undone', `${await language()} ${await own()}`, `en/- ${OWN}`);
    await key(`${MOD}+Shift+z`);
    same('redone', `${await language()} ${await own()}`, 'de/- -,-,-|');
    await key(`${MOD}+z`);

    // The language it already has: nothing to clear, no step. With overrides it clears them.
    await load(PLAIN, 3);
    await forDocument('English (US)');
    same('the same language again', `${await steps()} steps, ${await language()}, tag ${await page.evaluate(() => localStorage.getItem('edentext-doc-language-tag'))}`, '0 steps, en/-, tag en-US');
    await load(MIXED, 3);
    await forDocument('English (US)');
    same('the same language over others', await own(), '-,-,-|');
    await key(`${MOD}+z`);
    same('those undone', `${await language()} ${await own()}`, `en/- ${OWN}`);

    // While changes are recorded it is none of them; a paragraph's own language is one.
    const recorded = () => page.evaluate((sel) => (JSON.stringify(document.querySelector(sel).editor.getJSON()).match(/"type":"formatChange"|"revFormat":\{/g) ?? []).length, BODY);
    await load(MIXED, 10);
    await key(`${MOD}+Shift+c`);
    await forDocument('Deutsch');
    same('for all text, recording', `${await language()} ${await own()} ${await recorded()} changes`, 'de/- -,-,-| 0 changes');
    await key(`${MOD}+z`);
    same('undone, recording', `${await language()} ${await own()}`, `en/- ${OWN}`);
    await forPlace('Deutsch');
    same('for the paragraph, recording', `${await own()} ${await recorded()} changes`, '-,de-DE,-|es-ES 1 changes');
    await key(`${MOD}+z`);
    await key(`${MOD}+Shift+c`);

    // Without overrides the language alone is the step; typing before it stays.
    await load(PLAIN, 6);
    await page.keyboard.type('er');
    await forDocument('No spell check');
    same('no spell check', await language(), 'none/-');
    await open();
    same('ticked without a check', await ticks(menu), 'No spell check');
    await page.keyboard.press('Escape');
    await page.evaluate((sel) => document.querySelector(sel).editor.commands.focus(), BODY);
    await page.waitForTimeout(100);
    await key(`${MOD}+z`);
    same('no spell check undone', `${await language()} ${await page.evaluate((sel) => document.querySelector(sel).textContent, BODY)}`, 'en/- plainersecond');

    // An East Asian language leads, the western one stays beside it.
    await load(MIXED, 3);
    await forDocument('日本語 (no dictionary)');
    same('Japanese for all text', `${await language()} ${await own()}`, 'ja-JP/en-US -,-,-|');
    await key(`${MOD}+z`);
    same('Japanese undone', `${await language()} ${await own()}`, `en/- ${OWN}`);

    // The submenu: the paragraph at a caret, the run of a selection, the document untouched.
    await load(PLAIN, 3);
    await forPlace('Deutsch');
    same('for the paragraph', `${await language()} ${await own()}`, 'en/- de-DE,-|');
    await key(`${MOD}+z`);
    same('the paragraph undone', await own(), '-,-|');
    await load(PLAIN, 2, 4);
    await forPlace('Deutsch');
    same('for the selection', `${await language()} ${await own()} ${await selection()}`, 'en/- -,-|de-DE 2-4');

    // Home's Text Direction button: out of sight in a left-to-right document, where the search
    // still sets it; there once a paragraph or the document's language runs right to left.
    const dirOff = [];
    const dirs = async (what, want) => {
      const got = await page.evaluate((sel) => {
        const button = document.querySelector('.ribbon [data-cmd="textDir"]');
        return `${button.getClientRects().length ? 'shown' : 'hidden'} ${document.querySelector(sel).editor.state.doc.firstChild.attrs.dir ?? '-'}`;
      }, BODY);
      if (got !== want) dirOff.push(`${what}: ${got}, not ${want}`);
    };
    const search = async (id, words) => {
      await page.fill('.cmd-search input', words);
      await page.click(`#cmd-search-${id}`);
      await page.waitForTimeout(300);
    };
    await page.click('.ribbon-tab:text-is("Home")');
    await load(PLAIN, 3);
    await dirs('left to right', 'hidden -');
    await search('textDir-rtl', 'Text direction');
    await dirs('set from the search', 'shown rtl');
    await page.click('.ribbon [data-cmd="textDir"]');
    await page.click('.ribbon [data-cmd="textDir-ltr"]');
    await page.waitForTimeout(200);
    await dirs('set back in its menu', 'hidden ltr');
    await load(PLAIN, 3);
    await forDocument('العربية');
    await dirs('an Arabic document', 'shown -');
    await key(`${MOD}+z`);
    await dirs('undone', 'hidden -');
    await load([{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 60 }, content: [{ type: 'paragraph', attrs: { dir: 'rtl' } }] }] }], 1);
    await dirs('a paragraph in a text box', 'shown -');

    // In a header, from both pickers: the submenu takes the zone's paragraph, the list all of it.
    await load(MIXED, 3);
    await page.click('.ribbon-tab:text-is("Insert")');
    await page.click('[data-cmd="header"]');
    if (await page.locator('.ribbon-menu').isVisible().catch(() => false)) await page.locator('.ribbon-menu button').first().click();
    const zone = page.locator('.hf-zone .tiptap[contenteditable="true"]');
    await zone.waitFor({ timeout: 5000 });
    await page.keyboard.type('Head');
    await landed();
    await page.click('.ribbon-tab:text-is("Review")');
    // The Review tab's Spelling menu holds both lists as submenus.
    const ribbon = page.locator('.spelling-menu');
    const ribbonList = async (which) => {
      await page.click('.ribbon-body [data-cmd="spellingMenu"]');
      await ribbon.locator('.rb-sub-trigger').nth(which).click();
      return ribbon.locator('.rb-submenu').nth(which).locator('.menu-scroll');
    };
    const places = {
      status: { all: async () => { await open(); return menu; }, here: async () => { await open(); await openSub(); return sub; } },
      ribbon: { all: () => ribbonList(0), here: () => ribbonList(1) },
    };
    for (const [where, name, code] of [['status', 'Deutsch', 'de'], ['ribbon', 'Français', 'fr']]) {
      await entry(await places[where].here(), 'Italiano').click();
      await landed();
      same(`a header's paragraph (${where})`, `${await language()} ${await own()} ${await zone.locator('p').first().getAttribute('lang')}`, `en/- ${OWN} it-IT`);
      const list = await places[where].all();
      same(`ticked in a header (${where})`, (await ticks(list)).replace(/^✓/, ''), 'English (US)');
      await entry(list, name).click();
      await landed();
      same(`set from a header (${where})`, `${await language()} ${await own()} ${await zone.locator('p').first().getAttribute('lang')}`, `${code}/- -,-,-| null`);
      same(`the header stays open (${where})`, await page.evaluate(() => !!document.activeElement?.closest('.hf-zone')), true);
      await key(`${MOD}+z`);
      same(`undone from a header (${where})`, `${await language()} ${await own()} ${await zone.locator('p').first().getAttribute('lang')}`, `en/- ${OWN} it-IT`);
      await key(`${MOD}+z`);
      same(`the header's paragraph undone (${where})`, `${await zone.locator('p').first().getAttribute('lang')} ${await zone.textContent()}`, 'null Head');
    }

    // The settings and the assistant take the list's way, a closed header's own language too.
    await open();
    await openSub();
    await entry(sub, 'Italiano').click();
    await landed();
    await page.evaluate((sel) => document.querySelector(sel).editor.commands.focus(10), BODY);
    await page.keyboard.press('Escape');
    await zone.waitFor({ state: 'detached', timeout: 5000 }).catch(() => off.push('the header stays open'));
    const header = () => page.evaluate(() => /"lang":"([^"]+)"/.exec(localStorage.getItem('edentext-header') ?? '')?.[1] ?? '-');
    const all = async () => `${await language()} ${await own()} ${await header()}`;
    const setting = page.locator('dialog[open] [data-setting="spellLanguage"] select');
    const settings = async () => {
      await page.click('.qa-btn[title="Settings"]');
      await page.locator('dialog[open] .nav-item', { hasText: 'Review' }).click();
      await setting.waitFor({ timeout: 5000 });
    };
    const ask = async (args) => {
      call = args;
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('edentext-ai-chat', { detail: { prefill: 'Set the language', send: true } })));
      await page.waitForFunction((n) => [...document.querySelectorAll('.ai-pane')].some((p) => p.textContent.split('All set.').length > n), ++asked, { timeout: 10_000 });
      await landed();
    };
    const undo = async () => {
      await page.evaluate((sel) => document.querySelector(sel).editor.commands.focus(), BODY);
      await key(`${MOD}+z`);
      await landed();
    };
    await landed();
    same('before the settings', await all(), `en/- ${OWN} it-IT`);
    await settings();
    await setting.selectOption('de');
    await landed();
    same('set in the settings', await all(), 'de/- -,-,-| -');
    await page.keyboard.press('Escape');
    await undo();
    same('undone from the settings', await all(), `en/- ${OWN} it-IT`);
    await ask({ language: 'French' });
    same('set by the assistant', await all(), 'fr/- -,-,-| -');
    await undo();
    same("the assistant's undone", await all(), `en/- ${OWN} it-IT`);
    await ask({ language: 'de-DE', from: 1 });
    same("the assistant's paragraph", await all(), 'en/- de-DE,fr-FR,-|es-ES it-IT');
    await undo();

    // Restrict Editing greys the settings' language as it does the menu. The opened file is in
    // Hebrew, which is not on offer: Text Direction shows all the same.
    await page.evaluate(() => {
      localStorage.setItem('edentext-doc-language', 'none');
      localStorage.setItem('edentext-doc-language-tag', 'he-IL');
    });
    await page.evaluate(() => localStorage.setItem('edentext-edit-restriction', JSON.stringify({ mode: 'readOnly' })));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector(BODY, { timeout: 15_000 });
    await page.click('.ribbon-tab:text-is("Home")');
    await dirs('a Hebrew file', 'shown -');
    check(dirOff.length === 0, `Home's Text Direction button shows only where something runs right to left, and the search works it either way${dirOff.length ? `: ${dirOff.join(' | ')}` : ''}`);
    await settings();
    same('restricted', `${await setting.isDisabled()} ${await picker().isDisabled()}`, 'true true');
    check(off.length === 0, `the spelling language menu sets all text, its submenu the paragraph or selection, one undo step each, the settings and the assistant as the list${off.length ? ` (${off.length}): ${off.slice(0, 8).join(' | ')}` : ''}`);
  } finally {
    await page.close();
  }
}

async function pictures(browser, port, dir) {
  for (const locale of ['en-US', 'de-DE', 'ar']) for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, locale, colorScheme, serviceWorkers: 'block' });
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForSelector(BODY);
    await page.evaluate(([sel, content]) => document.querySelector(sel).editor.chain().setContent({ type: 'doc', content }).setTextSelection(10).run(), [BODY, MIXED]);
    await page.click('.statusbar .lang-picker');
    await page.locator('.menu-layer .cm-subwrap > button').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(dir, `menu-${locale}-${colorScheme}.png`) });
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185) + 3;
  const server = await devServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await languageMenu(browser, port, check, pageErrors);
    if (process.env.SHOTS) await pictures(browser, port, process.env.SHOTS);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
