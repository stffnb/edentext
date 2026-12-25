// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The dialogs over DraftDialog.svelte: what is changed waits for OK, Enter in a field or
// Apply, one undo step each over all tabs; Cancel, Escape and a click beside drop it. Then
// what is each dialog's own: mixed selections, the caret's marks, the fields that depend on
// one another. The Paragraph dialog has its own cases in paragraphFields.mjs.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/draftDialogs.mjs`.
import { pathToFileURL } from 'node:url';
import { MOD, checker, collectErrors, devServer, openApp } from '../browser.mjs';

const t = (text, attrs, ...marks) => ({ type: 'text', text, marks: [...(attrs ? [{ type: 'textStyle', attrs }] : []), ...marks.map((m) => (typeof m === 'string' ? { type: m } : m))] });
const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) });

// Each dialog: how it opens, a document, the selection by text, a typed field (tab, place,
// value) and a second change on another tab.
const DIALOGS = {
  Character: {
    event: 'odf-open-character-dialog',
    doc: [p(t('aa'), t('bb', { fontSize: '20pt' })), p('last')],
    select: ['aabb', 4],
    field: (d) => ['Position and spacing', d.locator('.grid').nth(1).locator('input[type=number]').nth(1), '3'],
    other: (d) => ['Font', d.locator('.checks').first().locator('[type=checkbox]').first()],
  },
};

export async function draftDialogs(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'draft dialogs: ');
  let dialog;
  const quiet = (ms = 80) => page.waitForTimeout(ms);
  const load = async (content, text, length = 0) => {
    await page.evaluate(([content, text, length]) => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      ed.commands.setContent({ type: 'doc', content });
      let at; ed.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === text) at = pos + 1; });
      ed.chain().focus().setTextSelection(length ? { from: at, to: at + length } : at).run();
      if (!window.__docs) ed.on('transaction', ({ transaction }) => { if (transaction.docChanged) window.__docs++; });
      window.__docs = 1;
    }, [content, text, length]);
    await quiet(50);
  };
  const open = async (name, event) => {
    dialog = page.locator(`dialog[aria-label="${name}"]`);
    await page.evaluate((e) => window.dispatchEvent(new Event(e)), event);
    await dialog.waitFor({ state: 'visible' });
  };
  const button = (name) => dialog.getByRole('button', { name, exact: true });
  const press = async (name) => { await button(name).click(); await quiet(); };
  const tab = (name) => dialog.getByRole('tab', { name, exact: true }).click();
  const gone = async () => { await dialog.waitFor({ state: 'hidden' }); await quiet(); };
  const steps = () => page.evaluate(() => window.__docs - 1);
  const json = () => page.evaluate(() => JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()));
  const fill = async (field, text) => { await field.click({ clickCount: 3 }); await page.keyboard.type(text); };
  const undo = async () => { await page.keyboard.press(`${MOD}+z`); await quiet(); };
  let off = [];
  const same = (what, got, want) => { if (got !== want) off.push(`${what}: ${got}, not ${want}`); };
  const report = (what) => { check(!off.length, `${what}${off.length ? ` (${off.length}): ${off.slice(0, 8).join(' | ')}` : ''}`); off = []; };
  const TRACK = '/src/lib/storage/trackChanges.svelte.ts';
  const record = (on) => page.evaluate(async ([url, on]) => (await import(url)).setRecordChanges(on), [TRACK, on]);

  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });

    for (const [name, d] of Object.entries(DIALOGS)) {
      const start = async () => { await load(d.doc, ...d.select); await open(name, d.event); };
      const type = async () => { const [pane, field, text] = d.field(dialog); await tab(pane); await fill(field, text); return field; };
      const second = async () => { const [pane, box] = d.other(dialog); await tab(pane); await box.click(); };
      let done;
      for (const [how, leave] of [['OK', () => button('OK').click()], ['Enter', () => page.keyboard.press('Enter')]]) {
        await start();
        const before = await json();
        await type();
        same(`${how}, before it`, await steps(), 0);
        await leave();
        await gone();
        done ??= await json();
        same(`a value typed, then ${how}`, `${await steps()} step, ${await json() === done && done !== before}`, '1 step, true');
        same(`the caret after ${how}`, await page.evaluate(() => !!document.activeElement?.closest('.tiptap')), true);
        await undo();
        same(`undone after ${how}`, await json(), before);
      }
      for (const [how, leave] of [['Escape', () => page.keyboard.press('Escape')], ['Cancel', () => button('Cancel').click()], ['a click beside', () => page.mouse.click(5, 500)]]) {
        await start();
        const field = d.field(dialog)[1];
        const was = await field.inputValue();
        await type();
        await page.keyboard.press('Tab');
        await second();
        same(`Apply before ${how}`, await button('Apply').isEnabled(), true);
        await leave();
        await gone();
        await open(name, d.event);
        same(`${how} after a change`, `${await steps()} steps, ${await field.inputValue()}, Apply ${await button('Apply').isEnabled()}`, `0 steps, ${was}, Apply false`);
        await press('OK');
        await gone();
        same(`OK with nothing changed`, await steps(), 0);
      }
      for (const on of [false, true]) {
        await start();
        await record(on);
        const before = await json(), what = on ? 'recording, ' : '';
        await type();
        await page.keyboard.press('Tab');
        await second();
        same(`${what}two tabs drafted`, await steps(), 0);
        await press('Apply');
        const once = await json();
        same(`${what}two tabs applied`, `${once !== before}, open ${await dialog.isVisible()}, ${await d.field(dialog)[1].inputValue()}, Apply ${await button('Apply').isEnabled()}`,
          `true, open true, ${d.field(dialog)[2]}, Apply false`);
        await second();
        await press('OK');
        await gone();
        same(`${what}a second time`, (await json()) !== once, true);
        await undo();
        same(`${what}one undo`, (await json()) === once, true);
        await undo();
        same(`${what}two undos`, await json(), before);
        await record(false);
      }
      // Back to what it was is no change; no composition's Enter submits, and a selection
      // dragged out of a field does not close.
      await start();
      const [pane, field] = d.field(dialog);
      await second();
      await second();
      same('changed and changed back', await button('Apply').isEnabled(), false);
      await d.other(dialog)[1].press('Enter');
      await tab(pane);
      await field.evaluate((e) => e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
      const box = await field.boundingBox();
      await page.mouse.move(box.x + 20, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(5, 500, { steps: 3 });
      await page.mouse.up();
      await quiet();
      same('Enter on a checkbox or in a composition, a drag out', await dialog.isVisible(), true);
      // The document goes on beneath it, down to nothing.
      await type();
      await page.keyboard.press('Tab');
      await page.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; ed.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'new' }] }); });
      await quiet();
      await page.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; ed.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] }); });
      await quiet();
      if (await dialog.isVisible()) await press('OK');
      await gone();
      report(`the ${name} dialog writes on OK, Enter and Apply alone, one undo step each`);
    }

    await character();
  } finally {
    await page.close();
  }

  async function character() {
    const start = async (content, text, length) => { await load(content, text, length); await open('Character', DIALOGS.Character.event); await tab('Font'); };
    const [font, place] = ['Font', 'Position and spacing'];
    const checks = (i) => dialog.locator('.checks').first().locator('[type=checkbox]').nth(i);
    const tick = (box) => box.evaluate((e) => (e.indeterminate ? 'mixed' : e.checked));
    const sel = (pane, i) => dialog.locator('.grid').nth(pane).locator('select').nth(i);
    const picked = (s) => s.evaluate((e) => (e.selectedIndex < 0 ? null : e.value));
    const width = () => dialog.locator('.grid').nth(1).locator('input[type=text]').first();
    const num = (i) => dialog.locator('.grid').nth(1).locator('input[type=number]').nth(i);
    const swatch = (i) => dialog.locator('.color-bar').nth(i).evaluate((e) => getComputedStyle(e).backgroundColor);
    const runs = (...keys) => page.evaluate((keys) => {
      const out = [];
      document.querySelector('.tiptap-host .tiptap').editor.state.doc.descendants((n) => {
        if (!n.isText) return;
        const ts = n.marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
        out.push([n.text, ...n.marks.map((m) => m.type.name).filter((m) => m !== 'textStyle').sort(), ...keys.map((k) => ts[k] ?? '-')].join('/'));
      });
      return out.join(' ');
    }, keys);
    const RED = '1pt solid #ff0000', BLUE = '2pt dashed #0000ff';

    await start([p(t('aa', { color: '#ff0000', fontFamily: 'Arial', fontSize: '10pt', letterSpacing: '2pt' }, 'bold', 'italic', 'strike', 'superscript', { type: 'highlight', attrs: { color: '#ffff00' } }), t('bb', { fontSize: '20pt', caps: 'uppercase' }))], 'aabb', 4);
    same('bold, italic, strike over runs with and without', [await tick(checks(0)), await tick(checks(1)), await tick(checks(2))].join(), 'mixed,mixed,mixed');
    same('position, font and case of both', [await picked(sel(1, 0)), await picked(sel(0, 0)), await picked(sel(0, 2))].join(), ',,');
    same('the colours', [await swatch(0), await swatch(1)].join(' '), 'rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)');
    same('nothing touched', await button('Apply').isEnabled(), false);
    await checks(0).click();
    await press('Apply');
    same('bold alone', await runs('color', 'fontSize', 'letterSpacing', 'caps'), 'aa/bold/highlight/italic/strike/superscript/#ff0000/10pt/2pt/- bb/bold/-/20pt/-/uppercase');
    same('shown after Apply', `${await tick(checks(0))} ${await tick(checks(1))}`, 'true mixed');
    await press('Cancel');

    // Raised in part, and by a share of each run's size.
    await start([p(t('aa', { fontSize: '10pt' }), t('bb', { fontSize: '20pt', textPosition: 4 }))], 'aabb', 4);
    await tab(place);
    same('raised in part', `${await picked(sel(1, 0))}, ${await num(0).inputValue()}`, 'null, ');
    await sel(1, 0).selectOption('raised');
    await fill(num(0), '20');
    await page.keyboard.press('Enter');
    await gone();
    same('raised', await runs('textPosition'), 'aa/2 bb/4');

    // A mixed border shows blank; its width changes in each run's own.
    await start([p(t('aa', { textBorder: RED, textBorderPadding: 3 }), t('bb', { textBorder: BLUE }), t('cc'))], 'aabbcc', 6);
    await tab(place);
    same('a border in part', `"${await width().inputValue()}", ${await swatch(3)}`, '"", rgba(0, 0, 0, 0)');
    await fill(width(), '3');
    await page.keyboard.press('Enter');
    await gone();
    same('one width', await runs('textBorder', 'textBorderPadding'), 'aa/3pt solid #FF0000/3 bb/3pt dashed #0000FF/- cc/3pt solid #000000/-');

    // A bare caret: what is typed next, through Apply and OK, and dropped by Cancel.
    for (const [how, leave, want] of [
      ['OK', ['OK'], 'aa bold'], ['Apply, then Cancel', ['Apply', 'Cancel'], 'aa bold'], ['Apply, then OK', ['Apply', 'OK'], 'aa bold'], ['Cancel', ['Cancel'], 'aa'],
    ]) {
      await start([p('aa')], 'aa', 0);
      await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection(3));
      await checks(0).click();
      await sel(0, 2).selectOption('uppercase');
      same(`${how}: Apply at a caret`, await button('Apply').isEnabled(), true);
      for (const b of leave) {
        await press(b);
        if (b === 'Apply') same(`${how}: shown after Apply`, `${await tick(checks(0))}, ${await button('Apply').isEnabled()}`, 'true, false');
      }
      await gone();
      same(`${how}: no document step`, await steps(), 0);
      if (how.endsWith('Cancel')) await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').focus());
      await page.keyboard.type('xy');
      await quiet();
      same(`${how}: typed`, await runs('caps'), want === 'aa' ? 'aaxy/-' : 'aa/- xy/bold/uppercase');
    }
    // Another font in text of two scripts, which shows none before and after.
    await start([p(t('ab漢字', { fontFamilyAsian: 'SimSun' }))], 'ab漢字', 4);
    same('two scripts', await picked(sel(0, 0)), null);
    await sel(0, 0).selectOption('Georgia');
    await press('OK');
    await gone();
    same('a font over two scripts', await runs('fontFamily', 'fontFamilyAsian'), 'ab漢字/Georgia/SimSun');
    // An invalid number falls back; a style's own look stays unless changed.
    await start([p('aa')], 'aa', 2);
    await tab(place);
    await fill(num(1), '999');
    await page.keyboard.press('Tab');
    same('out of range', `${await num(1).inputValue()}, ${await button('Apply').isEnabled()}`, '0, false');
    await press('Cancel');
    report('the Character dialog shows what the runs agree on and writes only what was changed');
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185) + 4;
  const server = await devServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await draftDialogs(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
