// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The Paragraph dialog's fields and the ribbon's show the value the page draws, a style's
// included, and stay blank (a checkbox half set) where the selected blocks differ. Clicking
// in and leaving changes nothing; a typed value, 0 too, reaches every block. The dialog's
// changes wait for OK or Apply, one undo step over all its tabs; Cancel drops them.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/paragraphFields.mjs`, SHOTS=dir for pictures.
import { pathToFileURL } from 'node:url';
import { MOD, checker, collectErrors, devServer, openApp, settle } from '../browser.mjs';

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
  const button = (name) => dialog.getByRole('button', { name, exact: true });
  const apply = async () => { if (await button('Apply').isEnabled()) await button('Apply').click(); await page.waitForTimeout(50); };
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
    // Recording changes asks for a name first.
    await page.addInitScript(() => {
      localStorage.setItem('edentext-user-name', 'Ann');
      const style = (name, para) => ({ name, parent: 'Standard', next: null, para, text: {} });
      localStorage.setItem('edentext-styles', JSON.stringify({ paragraph: { Kept: style('Kept', { keepLines: true }), Loose: style('Loose', { widowControl: false }),
        Ruled: style('Ruled', { borderTop: '3pt solid #FF0000', borderBottom: '3pt solid #FF0000', borderLeft: '3pt solid #FF0000', borderPadding: 6, spaceAfter: 0 }) } }));
    });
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
      for (const key of Object.keys(NUMBER[where])) for (const leave of where === 'dialog' ? ['Tab'] : ['Enter', 'Tab']) {
        await box(where, key).click();
        await page.keyboard.press(leave);
      }
      if (where === 'dialog') {
        if (await button('Apply').isEnabled()) moved.push(`${name}: Apply is on`);
        await box(where, 'before').click();
        await page.keyboard.press('Enter'); // OK
        await dialog.waitFor({ state: 'hidden' });
      }
      await page.waitForTimeout(50);
      if (await steps()) moved.push(`${where}, ${name}: ${await attrs('spaceBefore', 'spaceAfter', 'indent', 'indentRight', 'indentFirst')}`);
    }
    check(wrong.length === 0, `the paragraph fields show what the page draws, blank where the selection differs${wrong.length ? ` (${wrong.length}): ${wrong.slice(0, 8).join(' | ')}` : ''}`);
    check(moved.length === 0, `clicking into a paragraph field and leaving it changes nothing${moved.length ? `: ${moved.slice(0, 4).join(' | ')}` : ''}`);

    const typed = [];
    const type = async (where, key, text) => { await box(where, key).click({ clickCount: 3 }); await page.keyboard.type(text); await page.keyboard.press(where === 'dialog' ? 'Tab' : 'Enter'); if (where === 'dialog') await apply(); await page.waitForTimeout(80); };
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
    await apply();
    await expect('a half-set box', `${await attrs('contextualSpacing')}, ${(await read('dialog')).same}`, 'true true, true');
    await close();
    check(typed.length === 0, `a typed paragraph value reaches every selected block, a refused one leaves the field as it was${typed.length ? `: ${typed.join(' | ')}` : ''}`);

    // The draft: what is typed, picked and ticked waits for OK or Apply.
    const off = [];
    const same = (what, got, want) => { if (got !== want) off.push(`${what}: ${got}, not ${want}`); };
    const tab = (name) => dialog.getByRole('tab', { name, exact: true }).click();
    const fill = async (key, text) => { await box('dialog', key).click({ clickCount: 3 }); await page.keyboard.type(text); };
    const undo = async () => { await page.keyboard.press(`${MOD}+z`); await page.waitForTimeout(80); };
    const gone = async () => { await dialog.waitFor({ state: 'hidden' }); await page.waitForTimeout(80); };
    const spaced = () => list(p('a', { spaceAfter: 9 }), p('b', { spaceBefore: 12, spaceAfter: 18 }), p('c'));
    const SPACES = ['spaceBefore', 'spaceAfter'];

    for (const [how, leave] of [['OK', () => button('OK').click()], ['Enter', () => page.keyboard.press('Enter')]]) {
      await load(spaced(), 'a', 'c');
      await open();
      await fill('before', '7');
      same(`${how}, before it`, await steps(), 0);
      await leave();
      await gone();
      same(`a value typed, then ${how}`, `${await attrs(...SPACES)}, ${await steps()} step`, '7/9 7/18 7/-, 1 step');
    }
    for (const [how, leave] of [['Escape', () => page.keyboard.press('Escape')], ['Cancel', () => button('Cancel').click()], ['a click beside', () => page.mouse.click(5, 500)]]) {
      await load(spaced(), 'a', 'c');
      await open();
      await fill('after', '3');
      await page.keyboard.press('Tab');
      await fill('before', '7');
      await leave();
      await gone();
      await open();
      same(`${how} after a change`, `${await steps()} steps, before "${await box('dialog', 'before').inputValue()}", Apply ${await button('Apply').isEnabled()}`, '0 steps, before "", Apply false');
      await close();
    }

    // A style's keep together and its widow control switched off, each overruled by the block:
    // the boxes show it, the page breaks by it, and the style's own value again stores nothing.
    const row = (text, attrs) => p(text, { lineHeight: '20pt', spaceBefore: 0, spaceAfter: 0, ...attrs });
    const rows = (n) => Array.from({ length: n }, () => row('x'));
    const long = (styleName) => ({ ...row('', { styleName }), content: ['l0', 'l1', 'l2', 'l3', 'l4', 'l5'].flatMap((text, i) => [...(i ? [{ type: 'hardBreak' }] : []), { type: 'text', text }]) });
    const tops = async (pick) => {
      await settle(page, true, 30_000, 600);
      return page.evaluate((last) => {
        const ps = [...document.querySelectorAll('.tiptap-host .tiptap > p')];
        const walk = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT), out = [];
        for (let n; (n = walk.nextNode());) if (last ? ps.at(-1).contains(n) : n.data === 'x') { const r = document.createRange(); r.selectNodeContents(n); out.push(r.getBoundingClientRect().top); }
        return out;
      }, pick);
    };
    const firstGap = (ys) => { const i = ys.findIndex((y, k) => k && y - ys[k - 1] > 60); return i < 0 ? 0 : i; };
    await load(rows(60), 'x');
    const full = firstGap(await tops(false));
    for (const [style, tick, key, left, split, attr] of [['Kept', 2, 'lines', 4, [0, 4], 'keepLines'], ['Loose', 0, 'widow', 1, [1, 0], 'widowControl']]) {
      await load([...rows(full - left), long(style)], 'l0l1l2l3l4l5');
      const shown = (await tops(true), await open(), (await read('dialog'))[key]), was = firstGap(await tops(true));
      const flip = async () => { await tab('Line and page breaks'); await dialog.locator('.flow [type=checkbox]').nth(tick).click(); await apply(); };
      const own = async () => (await attrs(attr)).split(' ').at(-1);
      await flip();
      const now = `${(await read('dialog'))[key]} ${await own()} ${firstGap(await tops(true))}`;
      await flip();
      same(`${style} overruled`, `${shown} ${was}, ${now}, ${(await read('dialog'))[key]} ${await own()} ${firstGap(await tops(true))}`,
        `${key === 'lines'} ${split[0]}, ${key !== 'lines'} ${key !== 'lines'} ${split[1]}, ${key === 'lines'} - ${split[0]}`);
      await close();
    }

    // A block without its style's rules draws none, and its like neighbours close their boxes.
    const none = { borderTop: 'none', borderBottom: 'none', borderLeft: 'none' };
    await load([p('a', { styleName: 'Ruled' }), p('b', { styleName: 'Ruled', ...none }), p('c', { styleName: 'Ruled', borderLeft: 'none' }), p('d', { styleName: 'Ruled' }), p('e', { styleName: 'Ruled' })], 'a');
    same('rules taken off the style\'s', await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap p')].map((el) => {
      const cs = getComputedStyle(el);
      return `${el.textContent}${['Top', 'Bottom', 'Left'].map((k) => (parseFloat(cs[`border${k}Width`]) > 0 ? k[0] : '-')).join('')}${parseFloat(cs.paddingBottom) > 0 ? '+' : ''}`;
    }).join(' ')), 'aTBL+ b--- cTB-+ dT-L e-BL+');

    // Every tab at once, with and without change recording: one step, and a second Apply is another.
    // By its button: the preview the suite runs on serves no module of src/.
    const record = async (on) => {
      await page.locator('[role=tab]', { hasText: /^Review$/ }).first().click();
      await page.locator('button[data-cmd="trackChanges"], [data-cmd="trackChanges"] button').first().click();
      await page.waitForTimeout(80);
      same('change recording', await page.locator('[data-cmd="trackChanges"].active, [data-cmd="trackChanges"][aria-pressed="true"]').count() > 0, on);
      await page.locator('[role=tab]', { hasText: /^Layout$/ }).first().click();
    };
    for (const recording of [false, true]) {
      await load([p('a'), p('b')], 'a', 'b');
      if (recording) await record(true);
      const what = recording ? 'recording, ' : '';
      const NAMES = ['level', 'indentRight', 'keepNext', 'dropCap', ...SPACES];
      const now = async () => (await attrs(...NAMES)).replaceAll('[object Object]', 'cap');
      const before = await now();
      await open();
      await dialog.locator('select').nth(2).selectOption('2');
      same(`${what}keep with next beside a drafted level`, (await read('dialog')).next, false);
      await fill('right', '1');
      await tab('Line and page breaks');
      await dialog.locator('.flow [type=checkbox]').nth(1).click();
      await tab('Drop caps');
      await dialog.locator('.caps [type=checkbox]').first().click();
      same(`${what}three tabs drafted`, `${await now()}, ${await steps()} steps`, `${before}, 0 steps`);
      await button('Apply').click();
      await page.waitForTimeout(80);
      const once = await now();
      same(`${what}three tabs applied`, `${once}, open ${await dialog.isVisible()}, Apply ${await button('Apply').isEnabled()}`, '2/1/-/cap/-/- 2/1/-/cap/-/-, open true, Apply false');
      await tab('Indents and spacing');
      await fill('before', '5');
      await button('OK').click();
      await gone();
      same(`${what}a second time`, await now(), '2/1/-/cap/5/- 2/1/-/cap/5/-');
      await undo();
      same(`${what}one undo`, await now(), once);
      await undo();
      same(`${what}two undos`, await now(), before);
    }
    await record(false);

    // An option no block takes does not stay standing.
    await load([{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('a')] }] }] }], 'a');
    await open();
    await dialog.locator('select').nth(2).selectOption('2');
    await page.waitForTimeout(50);
    same('a level in a cell', `"${(await read('dialog')).level}", Apply ${await button('Apply').isEnabled()}`, '"", Apply false');
    await close();

    // Back to what it was is no change; Enter submits from a typed field alone, never mid-composition.
    await load([p('a', { indent: 1.27 }), p('b', { indent: 1.27 }), p('x')], 'a', 'b');
    await open();
    const unit = dialog.locator('select.unit').first();
    await unit.selectOption('chars');
    same('characters', `${await box('dialog', 'left').inputValue()}, Apply ${await button('Apply').isEnabled()}`, '3, Apply true');
    await unit.selectOption('cm');
    const rule = dialog.locator('.grid').first().locator('[type=checkbox]');
    await rule.click();
    await rule.click();
    same('changed and changed back', `${await box('dialog', 'left').inputValue()}, Apply ${await button('Apply').isEnabled()}`, '1.27, Apply false');
    await rule.press('Enter');
    await box('dialog', 'before').evaluate((e) => e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
    await page.waitForTimeout(80);
    same('Enter on a checkbox and in a composition leaves it open', await dialog.isVisible(), true);
    // The text and the selection move on beneath the dialog: OK writes where the selection is.
    await fill('before', '4');
    await page.keyboard.press('Tab');
    await page.evaluate(() => {
      const ed = document.querySelector('.tiptap-host .tiptap').editor;
      ed.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'new' }] });
      let at; ed.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === 'x') at = pos + 1; });
      ed.commands.setTextSelection(at);
    });
    await page.waitForTimeout(80);
    same('fields after the selection moved', `${await box('dialog', 'left').inputValue()}, ${await box('dialog', 'before').inputValue()}`, '0, 4');
    await button('Tabs…').click();
    await gone();
    same('the Tabs button', `${await attrs('spaceBefore')}, tabs open ${await page.locator('dialog[open]').count()}`, '- - - 4, tabs open 1');
    await page.keyboard.press('Escape');
    check(off.length === 0, `the paragraph dialog writes on OK and Apply alone, in one undo step${off.length ? ` (${off.length}): ${off.slice(0, 8).join(' | ')}` : ''}`);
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
