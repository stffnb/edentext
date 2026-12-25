// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The Paragraph dialog's fields and the ribbon's show the value the page draws, a style's
// included, and stay blank (a checkbox half set) where the selected blocks differ. Clicking
// in and leaving changes nothing; a typed value, 0 too, reaches every block.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/paragraphFields.mjs`, SHOTS=dir for pictures.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, devServer, openApp } from '../browser.mjs';

const p = (text, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
const list = (...items) => [{ type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [i] })) }];
const lent = (text, attrs) => p(text, { styleName: 'Caption', ...attrs }); // 6pt above and below
const quote = (text, attrs) => p(text, { styleName: 'Quotations', ...attrs }); // 1 cm at the left, 14pt below

const KEYS = ['before', 'after', 'left', 'right', 'first', 'line', 'level', 'dir', 'same', 'widow', 'next', 'lines', 'hyphen', 'break', 'cap'];
// A document, the selection's first and last block, and what the fields show: blank ''; a
// checkbox true, false or 'mixed'.
const SHOWN = [
  ['a list whose style spaces it', list(lent('a'), lent('b'), lent('c')), 'a', 'c', { before: '6', after: '6' }],
  ['the caret in one item of it', list(lent('a'), lent('b')), 'b', '', { before: '6', after: '6' }],
  ['a lent space beside an own 0', list(lent('a'), lent('b', { spaceBefore: 0 })), 'a', 'b', { before: '', after: '6' }],
  ['items spaced differently', list(p('a'), p('b', { spaceBefore: 12, spaceAfter: 18 }), p('c')), 'a', 'c', { before: '', after: '' }],
  ['equal own spaces', list(p('a', { spaceAfter: 9 }), p('b', { spaceAfter: 9 })), 'a', 'b', { before: '0', after: '9' }],
  ['a style\'s indent', [quote('a'), quote('b')], 'a', 'b', { left: '1', after: '14' }],
  ['characters beside none', [p('a', { indentFirstChars: 2 }), p('b')], 'a', 'b', { first: '' }],
  ['two line spacings', [p('a', { lineHeight: '1.5' }), p('b', { lineHeight: 'min:14pt' })], 'a', 'b', { line: '' }],
  ['a heading beside text', [{ ...p('a'), type: 'heading', attrs: { level: 2 } }, p('b')], 'a', 'b', { level: null, next: 'mixed', before: '' }],
  ['two directions', [p('a', { dir: 'rtl' }), p('b')], 'a', 'b', { dir: null }],
  ['every flag mixed', [p('a', { contextualSpacing: true, widowControl: false, keepNext: true, keepLines: true, noHyphenation: true, breakBefore: 'page', dropCap: { lines: 3, length: 1, distance: 0, style: null } }), p('b')], 'a', 'b',
    { same: 'mixed', widow: 'mixed', next: 'mixed', lines: 'mixed', hyphen: 'mixed', break: 'mixed', cap: 'mixed' }],
  ['the rule set on all', list(p('a', { contextualSpacing: true, spaceAfter: 9 }), p('b', { contextualSpacing: true, spaceAfter: 9 })), 'a', 'b', { same: true, after: '9' }],
];
// Where the fields stand, by surface: the dialog's in reading order.
const NUMBER = { dialog: { left: 0, right: 1, first: 2, before: 3, after: 4 }, ribbon: { left: 'indentLeft', right: 'indentRight', before: 'spaceBefore', after: 'spaceAfter' } };

export async function paragraphFields(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'paragraph fields: ');
  const dialog = page.locator('dialog[aria-label="Paragraph"]');
  const box = (where, key) => (where === 'dialog' ? dialog.locator('.grid').first().locator('input[type="text"]').nth(NUMBER.dialog[key])
    : page.locator(`label[data-cmd="${NUMBER.ribbon[key]}"] input`));
  const load = async (content, from, to) => {
    await page.evaluate(([content, from, to]) => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      ed.commands.setContent({ type: 'doc', content });
      const at = (t) => { let r; ed.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === t) r = pos + 1; }); return r; };
      ed.chain().focus().setTextSelection(to ? { from: at(from), to: at(to) + 1 } : at(from)).run();
      if (!window.__docs) ed.on('transaction', ({ transaction }) => { if (transaction.docChanged) window.__docs++; });
      window.__docs = 1;
    }, [content, from, to]);
    await page.waitForTimeout(50);
  };
  const open = async () => { await page.evaluate(() => window.dispatchEvent(new Event('odf-open-paragraph-dialog'))); await dialog.waitFor({ state: 'visible' }); };
  const close = async () => { await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); await page.waitForTimeout(50); };
  const steps = () => page.evaluate(() => window.__docs - 1);
  const attrs = (...names) => page.evaluate((names) => {
    const out = [];
    document.querySelector('.tiptap-host .tiptap').editor.state.doc.descendants((n) => { if (n.isTextblock && n.textContent) out.push(names.map((k) => n.attrs[k] ?? '-').join('/')); });
    return out.join(' ');
  }, names);
  const read = (where) => page.evaluate(([where, keys, ribbon]) => {
    if (where === 'ribbon') return Object.fromEntries(Object.entries(ribbon).map(([k, cmd]) => [k, document.querySelector(`label[data-cmd="${cmd}"] input`).value]));
    const d = document.querySelector('dialog[aria-label="Paragraph"]');
    const [grid, flow, caps] = d.querySelectorAll('.panes > div');
    const texts = [...grid.querySelectorAll('input[type="text"]')].map((e) => e.value);
    const selects = [...grid.querySelectorAll('select:not(.unit)')].map((e) => (e.selectedIndex < 0 ? null : e.value));
    const ticks = [grid.querySelector('[type=checkbox]'), ...flow.querySelectorAll('[type=checkbox]'), caps.querySelector('[type=checkbox]')].map((e) => (e.indeterminate ? 'mixed' : e.checked));
    const [left, right, first, before, after] = texts;
    const values = [before, after, left, right, first, selects[3] ?? '', selects[2], selects[1], ...ticks];
    return Object.fromEntries(keys.map((k, i) => [k, values[i]]));
  }, [where, KEYS, NUMBER.ribbon]);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
    await page.locator('[role=tab]', { hasText: /^Layout$/ }).first().click();
    const wrong = [];
    const moved = [];
    for (const [name, content, from, to, want] of SHOWN) for (const where of ['dialog', 'ribbon']) {
      await load(content, from, to);
      if (where === 'dialog') await open();
      const got = await read(where);
      for (const [k, v] of Object.entries(want)) if (k in got && got[k] !== v) wrong.push(`${where}, ${name}: ${k} ${JSON.stringify(got[k])}, not ${JSON.stringify(v)}`);
      if (where === 'dialog' && process.env.SHOTS) for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await page.waitForTimeout(150);
        await page.screenshot({ path: `${process.env.SHOTS}/${name.replace(/\W+/g, '-')}-${colorScheme}.png` });
      }
      // In and out again by Enter and by Tab, blank or filled.
      for (const key of Object.keys(NUMBER[where])) for (const leave of ['Enter', 'Tab']) {
        await box(where, key).click();
        await page.keyboard.press(leave);
      }
      await page.waitForTimeout(50);
      if (await steps()) moved.push(`${where}, ${name}: ${await attrs('spaceBefore', 'spaceAfter', 'indent', 'indentRight', 'indentFirst')}`);
      if (where === 'dialog') await close();
    }
    check(wrong.length === 0, `the paragraph fields show what the page draws, blank where the selection differs${wrong.length ? ` (${wrong.length}): ${wrong.slice(0, 8).join(' | ')}` : ''}`);
    check(moved.length === 0, `clicking into a paragraph field and leaving it changes nothing${moved.length ? `: ${moved.slice(0, 4).join(' | ')}` : ''}`);

    const typed = [];
    const type = async (where, key, text) => { await box(where, key).click({ clickCount: 3 }); await page.keyboard.type(text); await page.keyboard.press('Enter'); await page.waitForTimeout(80); };
    const expect = async (what, got, want) => { if (got !== want) typed.push(`${what}: ${got}, not ${want}`); };
    for (const where of ['dialog', 'ribbon']) {
      await load(list(lent('a'), lent('b', { spaceBefore: 12 })), 'a', 'b');
      if (where === 'dialog') await open();
      await type(where, 'before', '0');
      await expect(`${where}, 0 into a blank field`, `${await attrs('spaceBefore')}, ${await steps()} step`, '0 0, 1 step');
      await type(where, 'after', '06');
      await expect(`${where}, the number shown`, `${await attrs('spaceAfter')}, ${await steps()} step, ${await box(where, 'after').inputValue()}`, '- -, 1 step, 6');
      await type(where, 'after', 'x');
      await expect(`${where}, no number`, await box(where, 'after').inputValue(), '6');
      if (where === 'dialog') await close();
      await load([quote('a'), quote('b')], 'a', 'b');
      if (where === 'dialog') await open();
      await type(where, 'left', '0');
      await expect(`${where}, 0 over a style's indent`, `${await attrs('indent')}, ${await box(where, 'left').inputValue()}`, '0 0, 0');
      if (where === 'dialog') await close();
    }
    // A half-set box ticks for all, and one that cannot change stays as it was.
    await load(SHOWN.find(([n]) => n === 'every flag mixed')[1], 'a', 'b');
    await open();
    await dialog.locator('.grid').first().locator('[type=checkbox]').click();
    await expect('a half-set box', `${await attrs('contextualSpacing')}, ${(await read('dialog')).same}`, 'true true, true');
    await close();
    check(typed.length === 0, `a typed paragraph value reaches every selected block, a refused one leaves the field as it was${typed.length ? `: ${typed.join(' | ')}` : ''}`);
  } finally {
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185) + 3;
  const server = await devServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await paragraphFields(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
