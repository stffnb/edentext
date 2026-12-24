// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { answerUnsaved, collectErrors, until } from '../browser.mjs';

// The clipboard pane through its own UI: two copies by key, the pane opened from Home ▸
// Clipboard's launcher, the older item pasted by a click with its formatting, then deleted
// and cleared. run.mjs calls it; a probe can call it alone (`shot` saves the pane).
export async function clipboardUi(page, check, MOD, shot) {
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const quiet = (ms = 200) => page.waitForTimeout(ms);
  const para = (...content) => ({ type: 'paragraph', content });
  const txt = (text, bold) => ({ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) });
  await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run()`,
    { type: 'doc', content: [para(txt('Alpha '), txt('bold', true)), para(txt('Beta plain')), para(txt('End'))] });
  await quiet(400);
  // The list lives as long as the tab: an earlier pass's copies are cleared before these two.
  const pane = page.locator('.clip-pane');
  // The launcher toggles the pane: clicked only while it is closed.
  const launcher = async () => {
    if (await pane.count()) return;
    await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    await page.locator('button[data-cmd="clipboardHistory"]').click();
  };
  await launcher();
  await pane.waitFor({ timeout: 5000 });
  if (await pane.locator('[data-clip="clearAll"]').isEnabled()) await pane.locator('[data-clip="clearAll"]').click();
  await pane.getByRole('button', { name: 'Close' }).click();
  await pane.waitFor({ state: 'detached', timeout: 5000 });
  const copy = async (from, to) => {
    await ed('ed.chain().focus().setTextSelection(a).run()', { from, to });
    // TipTap's focus lands a frame later; a key before it copies from the page body.
    await page.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
    await page.keyboard.press(`${MOD}+c`);
    await quiet();
  };
  await copy(1, 11);
  await copy(13, 23);
  await ed('ed.commands.focus("end")');
  await launcher();
  await pane.waitFor({ timeout: 5000 });
  const items = pane.locator('button.item');
  check(await pane.getByRole('heading', { name: 'Clipboard' }).count() === 1, 'clipboard pane: has its heading');
  check(await items.count() === 2, 'clipboard pane: lists both copies');
  check((await items.first().getAttribute('aria-label')) === 'Paste: Beta plain', 'clipboard pane: newest first, labelled');
  if (shot) await pane.screenshot({ path: shot });
  await items.nth(1).click();
  await quiet(400);
  const last = await ed('const p = ed.state.doc.lastChild; const o = []; p.forEach((n) => o.push([n.text, n.marks.map((m) => m.type.name).join()])); return o;');
  check(JSON.stringify(last) === JSON.stringify([['EndAlpha ', ''], ['bold', 'bold']]), `clipboard pane: the older item pastes with its formatting (${JSON.stringify(last)})`);
  // Paste all puts both in, oldest first, and one undo takes them out again, one redo back.
  const doc = () => ed('return JSON.stringify(ed.getJSON())');
  const before = await doc();
  await pane.locator('[data-clip="pasteAll"]').click();
  await quiet(400);
  const all = await ed('return ed.state.doc.lastChild.textContent');
  check(all === 'EndAlpha boldAlpha boldBeta plain', `clipboard pane: Paste all, oldest first (${all})`);
  const after = await doc();
  await page.keyboard.press(`${MOD}+z`);
  await quiet();
  check(await doc() === before, 'clipboard pane: one undo takes Paste all back whole');
  await page.keyboard.press(`${MOD}+Shift+z`);
  await quiet();
  check(await doc() === after, 'clipboard pane: one redo puts Paste all back whole');
  await page.keyboard.press(`${MOD}+z`);
  await quiet();
  check(await doc() === before, 'clipboard pane: the single paste before stays its own step');
  await pane.locator('[data-clip="delete"]').first().click();
  check(await items.count() === 1, 'clipboard pane: deletes an item');
  await pane.locator('[data-clip="clearAll"]').click();
  check(await items.count() === 0 && await pane.locator('.empty').count() === 1, 'clipboard pane: clears all');
  await pane.getByRole('button', { name: 'Close' }).click();

  // The copy's HTML in this engine: every style resolved (no var()), the look a word processor
  // shows, and pasted back here the same content; without our data-pm-style the look still holds.
  const sample = { type: 'doc', content: [
    { type: 'paragraph', attrs: { styleName: 'Title' }, content: [txt('Big title')] },
    { type: 'heading', attrs: { level: 2 }, content: [txt('Sub')] },
    { type: 'paragraph', attrs: { styleName: 'Quotations', textAlign: 'center' }, content: [txt('Quote '), txt('strong', true),
      { type: 'text', text: ' red', marks: [{ type: 'textStyle', attrs: { color: '#C9211E', fontFamily: 'Liberation Sans', fontSize: '15pt' } }] }] },
  ] };
  const trip = await page.evaluate((sample) => {
    const editor = document.querySelector('.tiptap-host .tiptap').editor;
    editor.chain().setMeta('addToHistory', false).setContent(sample).focus().selectAll().run();
    const want = JSON.stringify(editor.getJSON());
    const data = new DataTransfer();
    // Firefox's ClipboardEvent drops the init's clipboardData: the event carries it itself.
    const event = (type, d) => Object.defineProperty(new ClipboardEvent(type, { bubbles: true, cancelable: true }), 'clipboardData', { value: d });
    editor.view.dom.dispatchEvent(event('copy', data));
    const html = data.getData('text/html');
    const paste = (h) => {
      editor.chain().setMeta('addToHistory', false).setContent('<p></p>').focus('start').run();
      const d = new DataTransfer();
      d.setData('text/html', h);
      d.setData('text/plain', data.getData('text/plain'));
      editor.view.dom.dispatchEvent(event('paste', d));
      return editor.getJSON();
    };
    const back = JSON.stringify(paste(html));
    const theirs = html.replace(/ data-pm-style="[^"]*"/g, '');
    const foreign = paste(theirs);
    const runs = JSON.stringify(foreign);
    return { same: back === want, ...(back === want ? {} : { want, back }), vars: /var\(|--[a-z]/.test(theirs), sans: /Liberation Sans/.test(theirs),
      bold: /<strong|font-weight: ?(bold|700)/.test(theirs),
      foreign: { blocks: foreign.content.map((b) => b.attrs?.styleName ?? b.type).join(), bold: runs.includes('"bold"'), red: /#c9211e/i.test(runs) } };
  }, sample);
  check(trip.same && !trip.vars && trip.sans && trip.bold,
    `copy and paste in the editor keeps content, styles and formatting; the HTML part is resolved (${JSON.stringify(trip)})`);
  check(trip.foreign.bold && trip.foreign.red && /heading/.test(trip.foreign.blocks),
    `the copy's HTML without our attributes still carries bold, colour and the heading (${JSON.stringify(trip.foreign)})`);
  await keptInTabs(page, check, MOD, shot);
}

// Keeping the history, in two tabs of a context of its own: nothing is stored before the
// switch, a new tab and a reload list it in order, and deleting reaches the storage at once.
async function keptInTabs(main, check, MOD, shot) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  const errors = [];
  const openTab = async () => {
    const tab = await context.newPage();
    collectErrors(tab, errors);
    tab.setDefaultTimeout(8000);
    await answerUnsaved(tab);
    await tab.goto(new URL('/', main.url()).href);
    await tab.waitForSelector('.tiptap');
    return tab;
  };
  const showPane = async (tab) => {
    await tab.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    await tab.locator('button[data-cmd="clipboardHistory"]').click();
    await tab.locator('.clip-pane').waitFor();
  };
  const copy = async (tab, text) => {
    await tab.evaluate((text) => {
      const { editor } = document.querySelector('.tiptap');
      editor.chain().setMeta('addToHistory', false).setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }).focus().selectAll().run();
    }, text);
    await tab.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
    await tab.keyboard.press(`${MOD}+c`);
  };
  const listed = (tab) => tab.locator('.clip-pane .preview').allTextContents();
  // The texts stored, newest first; null without a database (asked for without making one).
  const stored = (tab) => tab.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === 'edentext-clipboard')) return null;
    return new Promise((done, fail) => {
      const open = indexedDB.open('edentext-clipboard');
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const all = open.result.transaction('items').objectStore('items').getAll();
        all.onsuccess = () => { open.result.close(); done(all.result.filter((c) => c.text).reverse().map((c) => c.text)); };
      };
    });
  });
  const eq = async (read, want, label) => {
    let got;
    await until(async () => JSON.stringify(got = await read()) === JSON.stringify(want), 4000);
    check(JSON.stringify(got) === JSON.stringify(want), `${label} (${JSON.stringify(got)})`);
  };
  try {
    const a = await openTab();
    await copy(a, 'One');
    await copy(a, 'Two');
    await showPane(a);
    const keep = (tab) => tab.locator('.clip-pane input[role="switch"]');
    const note = (tab) => tab.locator('.clip-pane .note').textContent();
    await eq(() => listed(a), ['Two', 'One'], 'clipboard kept: two copies listed');
    check(await stored(a) === null && !await keep(a).isChecked() && /never saved/.test(await note(a)), 'clipboard kept: off at first, nothing stored, and the note says so');
    await keep(a).focus();
    await a.keyboard.press('Space');
    await eq(() => stored(a), ['Two', 'One'], 'clipboard kept: switching on stores what is listed');
    check(/not encrypted/.test(await note(a)), 'clipboard kept: the note tells of the storage');
    if (shot) await a.locator('.clip-pane').screenshot({ path: shot.replace(/(\.\w+)$/, '-kept$1') });
    const b = await openTab();
    await showPane(b);
    await eq(() => listed(b), ['Two', 'One'], 'clipboard kept: a new tab lists them in order');
    await copy(b, 'Three');
    await eq(() => listed(a), ['Three', 'Two', 'One'], 'clipboard kept: a copy in one tab reaches the other');
    await a.locator('.clip-pane [data-clip="delete"]').nth(1).click();
    await eq(() => listed(b), ['Three', 'One'], 'clipboard kept: a deleted item goes in both tabs');
    await b.reload();
    await b.waitForSelector('.tiptap');
    if (!await b.locator('.clip-pane').count()) await showPane(b);
    await eq(() => listed(b), ['Three', 'One'], 'clipboard kept: a reload brings back what is left, in order');
    await b.locator('.clip-pane button.item').last().click();
    await eq(() => b.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent.includes('One')), true, 'clipboard kept: a stored item pastes');
    // The same switch in Settings, off: gone from the storage, still listed in the tab.
    await b.locator('.clip-pane .close').click();
    await a.locator('.qa-btn[title="Settings"]').click();
    const settings = a.locator('dialog[open]');
    await settings.getByRole('button', { name: 'Storage' }).or(settings.getByRole('tab', { name: 'Storage' })).first().click();
    const row = settings.locator('[data-setting="keepClips"] input');
    check(await row.isChecked(), 'clipboard kept: Settings shows the switch on');
    await row.click();
    await eq(() => stored(a), [], 'clipboard kept: switching off deletes what is stored');
    await a.keyboard.press('Escape');
    check(!await keep(a).isChecked() && (await listed(a)).length === 2, 'clipboard kept: the tab goes on listing its items');
    await copy(b, 'Four');
    await showPane(b);
    await eq(() => listed(b), ['Four', 'Three', 'One'], 'clipboard kept: the other tab goes on in memory');
    check((await stored(b)).length === 0 && !await keep(b).isChecked(), 'clipboard kept: and stores nothing any more');
    check(!errors.length, `clipboard kept: no page error (${errors.join(' | ')})`);
  } finally { await context.close(); }
}
