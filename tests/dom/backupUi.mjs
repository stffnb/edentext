// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { ROOT, answerUnsaved, collectErrors } from '../browser.mjs';

// Back up and Restore through their UI: a browser with settings, AutoText and a template makes a
// file, its storage goes, the file brings everything back, without a reload, into a second open
// tab too. run.mjs calls it; a probe can call it alone (`shot` saves the dialogs).
export async function backupUi(main, check, shot = async () => {}) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block', acceptDownloads: true });
  try { await run(context, new URL('/', main.url()).href, check, shot); } finally { await context.close(); }
}

async function run(context, url, check, shot) {
  const errors = [];
  // Every browser by download, as those without a save picker do.
  await context.addInitScript(() => { delete window.showSaveFilePicker; });
  const openTab = async () => {
    const tab = await context.newPage();
    collectErrors(tab, errors);
    tab.on('dialog', (d) => d.accept().catch(() => {}));
    tab.setDefaultTimeout(15_000);
    await answerUnsaved(tab);
    await tab.goto(url);
    await tab.waitForSelector('.tiptap');
    return tab;
  };
  let page = await openTab();
  const dialog = () => page.locator('dialog.backup');
  const fromSettings = async (cmd) => {
    await page.locator('.qa-btn[title="Settings"]').click();
    // Its search finds the row and shows it.
    const search = page.locator('dialog[open] .side input');
    await search.fill('export settings');
    await search.press('Enter');
    await page.locator(`dialog[open] [data-cmd="${cmd}"]`).click();
    await dialog().waitFor();
  };
  const settled = () => page.waitForFunction(() => !document.querySelector('dialog.backup progress'));
  const status = () => dialog().locator('.state').innerText();
  const row = (part) => dialog().locator(`[data-part="${part}"]`).innerText().then((s) => s.replace(/\s+/g, ' '));
  const choose = async (file) => { await dialog().locator('input[type="file"]').setInputFiles(file); await settled(); };

  await page.evaluate(() => {
    const set = (k, v) => localStorage.setItem(`edentext-${k}`, v);
    set('theme', 'dark'); set('ruler', 'true'); set('ui-scale', '1.1'); set('user-dictionary', '["edenword"]');
    set('ai', JSON.stringify({ enabled: false, apiKey: 'SECRETKEY', commands: [{ name: 'Shorten', prompt: 'Shorter' }] }));
    set('autotext', JSON.stringify([{ id: 'a', name: 'Greeting', shortcut: 'dear', category: 'Letters', content: '<p>Dear <strong>Ada</strong></p>' }]));
  });
  await page.reload();
  await page.waitForSelector('.tiptap');
  await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'Source.docx', mimeType: 'application/octet-stream', buffer: readFileSync(`${ROOT}/tests/corpus/09-headerfooter.docx`) });
  await page.waitForFunction(() => /Parity Report/.test(document.querySelector('.paper')?.textContent ?? ''));
  await page.locator('.ribbon-tab-file').first().click();
  await page.locator('.ribbon-menu [data-cmd="saveMyTemplate"]').click();
  const name = page.locator('dialog[open]:has(.actions .primary) input:not([type])').last();
  await name.fill('Report');
  await name.press('Enter');
  await page.locator('.save-notice', { hasText: 'Report' }).waitFor({ timeout: 20_000 });

  await fromSettings('backupSettings');
  await dialog().locator('[data-part="templates"]').waitFor();
  check(/Entries: 1/.test(await row('autoText')) && /Templates: 1/.test(await row('templates')), 'backup: the dialog counts what goes in');
  check(/not encrypted/.test(await dialog().innerText()), 'backup: it says the file is not encrypted');
  await shot(page, 'backup');
  const [download] = await Promise.all([page.waitForEvent('download'), dialog().locator('[data-cmd="backup-save"]').click()]);
  const file = await download.path();
  check(/^EdenText-backup-\d{4}-\d\d-\d\d\.zip$/.test(download.suggestedFilename()), `backup: the file is named by date: ${download.suggestedFilename()}`);
  const inside = Object.values(unzipSync(readFileSync(file))).map((b) => Buffer.from(b).toString()).join();
  check(inside.includes('edenword') && !inside.includes('SECRETKEY'), 'backup: the dictionary is in the file, the key is not');
  await settled();
  check(/Saved/.test(await status()), 'backup: it says what was saved');

  // Another computer, as far as the app can tell.
  await page.goto('about:blank').catch(() => {});
  await page.close();
  const bare = await context.newPage();
  await bare.goto(new URL('/robots.txt', url).href).catch(() => {});
  await bare.evaluate(async () => {
    localStorage.clear(); sessionStorage.clear();
    for (const { name } of await indexedDB.databases()) await new Promise((done) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = done; });
  });
  await bare.close();
  const other = await openTab();
  page = await openTab();
  const typed = () => page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent);
  await page.evaluate(() => document.querySelector('.tiptap').editor.commands.insertContent('Unsaved words'));
  const look = (tab) => tab.evaluate(() => [document.documentElement.dataset.theme ?? document.documentElement.className, !!document.querySelector('.ruler')].join());
  const before = await look(other);

  // By the command search this time.
  await page.keyboard.press('Alt+q');
  await page.keyboard.type('restore settings');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await dialog().waitFor();
  check(await dialog().locator('[data-cmd="backup-restore"]').isDisabled(), 'restore: nothing to do before a file is chosen');
  await choose({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('nothing') });
  check(/not an EdenText backup/.test(await status()), 'restore: a foreign file is refused');
  await choose(file);
  check(/Entries: 1 · Folders: 1/.test(await row('autoText')) && /Templates: 1/.test(await row('templates')), 'restore: the dialog shows what the file holds');
  check(await page.evaluate(() => localStorage.getItem('edentext-theme')) !== 'dark', 'restore: choosing a file changes nothing');
  await shot(page, 'restore');
  await dialog().locator('[data-cmd="backup-restore"]').click();
  await dialog().locator('dl').waitFor();
  check((await dialog().locator('dl').innerText()).match(/Added: 1/g)?.length === 2, 'restore: it says what was added');
  await shot(page, 'restored');
  const stored = await page.evaluate(() => {
    const get = (k) => localStorage.getItem(`edentext-${k}`);
    return [get('theme'), get('ruler'), get('ui-scale'), get('user-dictionary'), JSON.parse(get('ai')).commands[0].name, 'apiKey' in JSON.parse(get('ai'))].join();
  });
  check(stored === 'dark,true,1.1,["edenword"],Shorten,false', `restore: the settings are back: ${stored}`);
  await page.waitForTimeout(400);
  const now = [await look(page), await look(other)];
  check(now[0] === now[1] && now[0] !== before, `restore: both tabs show them without a reload: ${before} to ${now}`);
  check(/Unsaved words/.test(await typed()), 'restore: the text being written stays');
  await page.keyboard.press('Escape');

  // The entry and the template work, in the tab that did not restore.
  page = other;
  await page.evaluate(() => { const e = document.querySelector('.tiptap').editor; e.commands.focus('end'); e.commands.insertContent('dear'); });
  await page.keyboard.press('F3');
  await page.waitForFunction(() => /Dear Ada/.test(document.querySelector('.tiptap').editor.state.doc.textContent));
  check(true, 'restore: the entry is typed by its shortcut in the other tab');
  await page.locator('.ribbon-tab-file').first().click();
  await page.locator('.ribbon-menu [data-cmd="newFromTemplate"]').click();
  await page.locator('dialog.gallery [data-own-name="Report"]').waitFor();
  check(true, 'restore: the template is in the gallery');
  await page.keyboard.press('Escape');

  await fromSettings('restoreSettings');
  await choose(file);
  await dialog().locator('[data-part="settings"] input').uncheck();
  await dialog().locator('[data-cmd="backup-restore"]').click();
  await dialog().locator('dl').waitFor();
  const again = await dialog().locator('dl').innerText();
  check(again.match(/Already there: 1/g)?.length === 2 && !/Settings/.test(again), 'restore: a second time adds nothing, and a part can be left out');
  check(errors.length === 0, `backup: no errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
}
