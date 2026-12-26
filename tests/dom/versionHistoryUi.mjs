// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { join } from 'node:path';
import { MOD, ROOT, answerUnsaved, collectErrors, devServer, until } from '../browser.mjs';

// File ▸ Version history, in a browser context of its own: a version restored is one undo step
// that gives back the very document, recorded changes, notes, table, picture and comment
// included, and leaves the header alone; the text it replaces becomes a version itself; "open
// as new" leaves this document alone; protection locks it; a heavy picture drops no text.
// run.mjs calls it; a probe can call it alone. On a dev server of its own at `port`, whose page
// can import the modules of src/.
export async function versionHistoryUi(main, check, port) {
  const server = await devServer(port);
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  try { await inContext(context, `http://localhost:${port}/`, check); } finally {
    await context.close();
    if (server) process.kill(-server.pid);
  }
}

async function inContext(context, url, check) {
  const errors = [], page = await context.newPage();
  collectErrors(page, errors);
  page.on('dialog', (d) => d.accept().catch(() => {}));
  page.setDefaultTimeout(15_000);
  await answerUnsaved(page);
  await page.goto(url);
  await page.waitForSelector('.tiptap');

  const text = () => page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent);
  // Defaults spelled out or left out are the same document; the flow's own cuts are none of it.
  const doc = () => page.evaluate(() => JSON.stringify(document.querySelector('.tiptap').editor.getJSON()));
  const zones = () => page.evaluate(() => ['header', 'footer'].map((k) => localStorage.getItem(`edentext-${k}`)).join());
  const ids = () => page.evaluate(async () => (await import('/src/lib/storage/snapshots.ts')).listSnapshots());
  const dialog = page.locator('dialog[open]:has(li[data-version])');
  const open = async () => {
    await page.locator('.ribbon-tab-file').first().click();
    await page.locator('.ribbon-menu [data-cmd="versionHistory"]').click();
    await dialog.waitFor();
  };
  const button = (at, cmd) => dialog.locator(`li[data-version="${at}"] [data-cmd="${cmd}"]`);
  const restore = async (at) => { await open(); await button(at, 'versionRestore').click(); await dialog.waitFor({ state: 'detached' }); };
  // Longer than the history's grouping, so the next edit is a step of its own.
  const pause = () => page.waitForTimeout(900);

  // A document with a header, then everything a version has to bring back.
  await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/16-hf-variants.odt'));
  await until(async () => !!(await zones()).match(/text/));
  await page.evaluate(() => {
    const { editor } = document.querySelector('.tiptap');
    const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 40 });
    const src = canvas.toDataURL();
    editor.chain().focus('start').insertContent('<p>First version</p><table><tbody><tr><td><p>cell</p></td><td><p>two</p></td></tr></tbody></table><p>after</p>').run();
    editor.commands.insertContentAt(3, { type: 'image', attrs: { src, width: 60, height: 40 } });
    editor.chain().setTextSelection(8).insertNote('footnote').run();
    editor.commands.setTextSelection({ from: 10, to: 14 });
    editor.commands.addComment({ author: 'A', text: 'why' });
  });
  await until(async () => (await ids()).length > 0);
  const [first] = await ids();
  const v1 = await page.evaluate(async (at) => JSON.stringify(await (await import('/src/lib/storage/snapshots.ts')).readSnapshot(at)), first);
  const KINDS = ['image', 'table', 'note', 'comment'], missing = (json) => KINDS.filter((k) => !json.includes(`"type":"${k}"`));
  check(!missing(v1).length, `a version holds picture, table, note and comment${missing(v1).length ? ` — no ${missing(v1)}: ${[...new Set(v1.match(/"type":"\w+"/g))]}` : ''}`);

  await page.evaluate(async () => {
    (await import('/src/lib/storage/trackChanges.svelte.ts')).setRecordChanges(true);
    const { editor } = document.querySelector('.tiptap');
    editor.chain().focus('end').insertContent(' second text').run();
    editor.chain().setTextSelection({ from: 5, to: 7 }).deleteSelection().run();
  });
  await pause();
  const [before, zonesBefore, textBefore] = [await doc(), await zones(), await text()];
  check(/"insertion"/.test(before) && /"deletion"/.test(before) && !missing(before).length, 'the text to be replaced holds recorded changes');
  await restore(first);
  await pause();
  const restored = await doc();
  check(!/second text/.test(restored) && !/"insertion"|"deletion"/.test(restored) && !missing(restored).length,
    'restored with recording on: the version as it was, with no change recorded over it');
  check(await zones() === zonesBefore, 'restoring leaves header and footer');
  const versions = await ids();
  const kept = await page.evaluate(async (at) => JSON.stringify(await (await import('/src/lib/storage/snapshots.ts')).readSnapshot(at)), versions[0]);
  check(versions[0] > first && /second text/.test(kept), `the replaced text is a version of its own (${versions.length} versions)`);
  await page.keyboard.press(`${MOD}+z`);
  await pause();
  const undone = await doc();
  check(undone === before, `one undo gives back the very document${undone === before ? '' : ` — ${await page.evaluate(async ([a, b]) => (await import('/tests/normalize.ts')).firstDiff(JSON.parse(a), JSON.parse(b)), [before, undone])}`}`);
  check(await page.evaluate(() => { document.querySelector('.tiptap').editor.commands.redo(); return true; }) && await doc() === restored, 'and a redo the version');
  await page.keyboard.press(`${MOD}+z`);

  // Locked: changes protected, then each kind of restricted editing.
  for (const mode of ['recording', 'readOnly', 'comments', 'forms']) {
    await page.evaluate(async (m) => {
      const [track, edit] = [await import('/src/lib/storage/trackChanges.svelte.ts'), await import('/src/lib/storage/editRestriction.svelte.ts')];
      if (m === 'recording') track.setRecordLock({});
      else { track.setRecordLock(null); edit.setEditRestriction({ mode: m }); }
    }, mode);
    await open();
    const b = button(first, 'versionRestore');
    check(await b.isDisabled() && !!(await b.getAttribute('title')), `protected (${mode}): Restore is off and says why`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
  }
  await page.evaluate(async () => {
    (await import('/src/lib/storage/editRestriction.svelte.ts')).setEditRestriction(null);
    (await import('/src/lib/storage/trackChanges.svelte.ts')).setRecordChanges(false);
  });

  // As new: this document's stored copy is the one before.
  await pause();
  await until(async () => page.evaluate(() => /second text/.test(localStorage.getItem('edentext-doc') ?? '')));
  const stored = await page.evaluate(() => localStorage.getItem('edentext-doc'));
  await open();
  await Promise.all([page.waitForNavigation(), button(first, 'versionOpen').click()]);
  await page.waitForSelector('.tiptap');
  await until(async () => /First version/.test(await text()));
  check(!/second text/.test(await text()) && /First version/.test(await text()), 'opened as new: the version');
  check(await zones() === zonesBefore || !!(await page.evaluate(() => Object.keys(localStorage).some((k) => /^edentext-header@/.test(k)))), 'with the header');
  check(await page.evaluate(() => localStorage.getItem('edentext-doc')) === stored, 'and the document it came from is untouched');
  check(!textBefore.includes('undefined') && !errors.length, `version history: no page errors${errors.length ? ` — ${errors.slice(0, 3).join(' | ')}` : ''}`);
}

// The editor where the browser keeps nothing: a full storage, one that fills up under a stored
// document, a blocked one. It starts with what is stored, every step works for the page, one
// notice says so, and the next start shows the newest text, never the document that was replaced.
export async function fullStorageUi(main, check) {
  const url = new URL('/', main.url()).href;
  const stored = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Stored text' }] }] });
  for (const mode of ['full', 'filling', 'blocked']) {
    const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block', acceptDownloads: true });
    try {
      const errors = [], said = [], page = await context.newPage();
      collectErrors(page, errors);
      page.on('dialog', (d) => { if (d.type() === 'alert') said.push(d.message()); d.accept().catch(() => {}); });
      page.setDefaultTimeout(10_000);
      await answerUnsaved(page);
      await page.route('**/seed.html', (r) => r.fulfill({ contentType: 'text/html', body: 'seed' }));
      await page.goto(`${url}seed.html`);
      await page.evaluate((d) => localStorage.setItem('edentext-doc', d), stored);
      await page.addInitScript((m) => {
        window.showSaveFilePicker = undefined;
        const refuse = (name) => () => { throw new DOMException(m, name); };
        window.fillUp = () => { Storage.prototype.setItem = refuse('QuotaExceededError'); };
        if (m === 'full') window.fillUp();
        if (m !== 'blocked') return;
        for (const store of ['localStorage', 'sessionStorage']) Object.defineProperty(window, store, { configurable: true, get: refuse('SecurityError') });
        IDBFactory.prototype.open = refuse('SecurityError');
      }, mode);
      const text = () => page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent);
      const wide = () => page.evaluate(() => { const r = document.querySelector('.paper').getBoundingClientRect(); return r.width > r.height; });
      await page.goto(url);
      await page.waitForSelector('.tiptap');
      check(await text() === (mode === 'blocked' ? '' : 'Stored text') && !said.length, `${mode} storage: the editor starts with what it can read`);
      if (mode === 'filling') await page.evaluate(() => window.fillUp());

      await page.click('.tiptap');
      await page.keyboard.type('Typed ');
      check(await until(() => said.length > 0, 5000) && said.length === 1, `${mode} storage: a notice says that the document is not kept`);
      await page.click('[data-tab="layout"]');
      await page.locator('.ribbon-body [data-cmd="orientation"]').first().click();
      await page.locator('[data-cmd="orientation-landscape"]:visible').first().click();
      check(await until(wide, 3000), `${mode} storage: the page turns`);
      await page.click('.ribbon-tab-file');
      await page.click('.ribbon-menu [data-cmd="saveAs"]');
      await page.click('dialog[open] [data-format="odt"]');
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] [data-save]')]);
      check(/\.odt$/.test(file.suggestedFilename()), `${mode} storage: the document can be saved as a file`);
      await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/16-hf-variants.odt'));
      check(await until(async () => !/Typed/.test(await text()), 10_000), `${mode} storage: a file opens`);
      await page.waitForTimeout(1500);
      check(said.filter((s) => /storage|store anything/.test(s)).length === 1 && !errors.length,
        `${mode} storage: one notice in all, no page errors${errors.length ? ` — ${errors.slice(0, 2).join(' | ')}` : ''}`);
      await page.reload();
      await page.waitForSelector('.tiptap');
      const now = await text();
      check(mode === 'blocked' ? now === '' : now !== '' && !/Typed|Stored/.test(now), `${mode} storage: the next start shows the opened file, not the document it replaced`);
    } finally { await context.close(); }
  }
  await fullToTheByte(main, check, url, stored);
}

// localStorage filled up for real under a stored document: what was typed since is offered at
// the next start, in the same tab and in a new one, and taken up; declined, the older text shows.
async function fullToTheByte(main, check, url, stored) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  try {
    const errors = [], asked = [];
    let yes = false;
    const start = async (page) => {
      collectErrors(page, errors);
      page.on('dialog', (d) => { if (d.type() === 'confirm') asked.push(d.message()); (d.type() === 'confirm' && !yes ? d.dismiss() : d.accept()).catch(() => {}); });
      page.setDefaultTimeout(10_000);
      await answerUnsaved(page);
    };
    const text = async (page) => { await page.waitForSelector('.tiptap'); return page.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent); };
    let page = await context.newPage();
    await start(page);
    await page.route('**/seed.html', (r) => r.fulfill({ contentType: 'text/html', body: 'seed' }));
    await page.goto(`${url}seed.html`);
    await page.evaluate((d) => localStorage.setItem('edentext-doc', d), stored);
    await page.goto(url);
    await text(page);
    const type = async (words) => {
      await page.evaluate(() => {
        let filler = localStorage.getItem('filler') ?? '';
        for (let n = 1 << 23; n >= 1; n >>= 1) for (;;) {
          try { localStorage.setItem('filler', filler + 'x'.repeat(n)); filler += 'x'.repeat(n); } catch { break; }
        }
      });
      await page.click('.tiptap');
      await page.evaluate(() => document.querySelector('.tiptap').editor.commands.focus('end'));
      await page.keyboard.type(words);
      await page.waitForTimeout(2500);
    };
    await type(' and more words');
    await page.reload();
    check(await text(page) === 'Stored text' && asked.length === 1 && /older text/.test(asked[0]), `real quota: the next start asks, and declined shows the stored text (${JSON.stringify(asked)})`);
    await type(' and other words');
    // A header written after the text was set aside belongs to it all the same.
    await page.locator('.hf-zone.hf-header').first().dispatchEvent('dblclick');
    await page.waitForSelector('.hf-active .tiptap');
    await page.keyboard.type('Head');
    await page.locator('.hf-bar-done').click();
    await page.waitForTimeout(1500);
    yes = true;
    await page.reload();
    const taken = await text(page);
    check(taken === 'Stored text and other words' && asked.length === 2, `real quota: taken up, the newer text shows (${taken}, asked ${asked.length})`);
    await page.close();
    page = await context.newPage();
    await start(page);
    await page.route('**/seed.html', (r) => r.fulfill({ contentType: 'text/html', body: 'seed' }));
    await page.goto(`${url}seed.html`);
    await page.evaluate(() => { localStorage.removeItem('filler'); sessionStorage.setItem('edentext-tab-doc', ''); });
    await page.goto(url);
    // Its header needs one more load of the page.
    const head = await page.waitForFunction(() => [...document.querySelectorAll('.hf-zone.hf-header')].some((z) => z.textContent.includes('Head')), null, { timeout: 8000 }).then(() => true, () => false);
    check(await text(page) === 'Stored text and other words' && asked.length === 3 && head, `real quota: a new tab on the document is offered it too, with its header (${head}, asked ${asked.length})`);
    await page.waitForTimeout(500);
    await page.reload();
    check(await text(page) === 'Stored text and other words' && asked.length === 3 && !errors.length, `real quota: with room again it is stored and nothing more is asked${errors.length ? ` — ${errors.slice(0, 2).join(' | ')}` : ''}`);
  } finally { await context.close(); }
}
