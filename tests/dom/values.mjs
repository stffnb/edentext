// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The values behind the chrome: what chrome.mjs opens, given values here. Against the dev
// server, so the page can import the modules it sets (length unit, keys). Each section is
// table-driven over the app's own lists: every length field in the unit chosen, every
// overridable key rebound, the field and form windows applying, cancelling and undoing.
import { pathToFileURL } from 'node:url';
import { checker, devServer, openApp } from '../browser.mjs';
import { WINDOWS, install } from './chrome.mjs';

// The windows, menus and tabs with length fields, by selection context: a command the
// search runs, an event a window opens on, a ribbon tab's own fields or every menu of a
// frame's floating toolbar.
const LENGTH_SURFACES = [
  ['text', 'cmd:margins'], ['text', 'cmd:pageSize'], ['text', 'cmd:hfOptions'], ['text', 'cmd:dropCap-options'],
  ['text', 'cmd:noteOptions'], ['text', 'cmd:pageDecor'], ['text', 'event:odf-open-tabs-dialog'], ['text', 'tab:layout'],
  ['columns', 'cmd:columns'], ['cell', 'cmd:cellMargins'], ['cell', 'event:odf-open-table-properties'], ['cell', 'tab:tableLayout'],
  ['picture', 'tab:pictureFormat'], ['picture', 'float'], ['textBox', 'tab:shapeFormat'], ['textBox', 'float'],
  ['header', 'tab:headerFooter'], ['text', 'styles'],
];
// Every form control kind, new and legacy, and every field edited in place (fieldEdit.ts)
// outside the hidden features, with the variant its window starts from.
const FIELD_ROUNDS = ['form:text', 'form:checkbox', 'form:dropdown', 'form:combobox', 'form:date', 'legacy:text', 'legacy:checkbox',
  'legacy:dropdown', 'dateTimeField', 'docInfoField:title', 'crossRef:text', 'tableOfContents:toc', 'tableOfContents:alphabetical', 'indexEntry'];
// One length typed in each unit: 0.5 in = 1.27 cm = 36 pt.
const TYPED = [['in', '0.5'], ['cm', '1.27'], ['pt', '36']];

export async function sweepValues({ port, check, only }) {
  const server = await devServer(port);
  const { browser, page, pageErrors } = await openApp(port);
  const t0 = Date.now();
  const lap = (what) => console.log(`  ${what}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.setItem('edentext-ai', JSON.stringify({ enabled: false })));
    await boot(page);

    if (!only || only.test('lengths')) {
      const out = await lengthPass(page);
      if (process.env.SWEEP_LOG) out.faults.forEach((f) => console.log(`  ✗ ${f}`));
      check(out.fields > 15 && out.faults.length === 0, `every length field (${out.fields} in ${LENGTH_SURFACES.length} surfaces) shows the unit chosen, reads a length typed in it as the same model value and labels no other unit${out.faults.length ? ` (${out.faults.length}): ${out.faults.slice(0, 12).join(' | ')}` : ''}`);
      lap('lengths');
    }
    if (!only || only.test('keys')) {
      const out = await keyPass(page);
      if (process.env.SWEEP_LOG) console.log(`  keys doing nothing visible here: ${out.unobserved.join(', ')}`);
      check(out.fired.length > 60 && out.bad.length === 0, `each overridable key (${out.fired.length} seen acting) runs its command on a new key and no longer on its default${out.bad.length ? ` (${out.bad.length}): ${out.bad.slice(0, 8).join(' | ')}` : ''}`);
      lap('keys');
      const ui = await keyDialog(page);
      check(ui.length === 0, `the keyboard overview sets a key, offers a swap for a taken one, refuses a reserved one, resets one and all, and its keys survive a reload${ui.length ? `: ${ui.join(' | ')}` : ''}`);
      lap('keyboard overview');
    }
    if (!only || only.test('settings')) {
      const out = await settingsPass(page);
      check(out.length === 0, `Settings: the icon colours tint the ribbon in both themes, the default font starts each new document and no open one, the document storage choice holds across reloads${out.length ? `: ${out.join(' | ')}` : ''}`);
      lap('settings');
      const found = await settingsSearch(page);
      check(found.length === 0, `Settings' search: focused on opening, a picked setting or shortcut shows its section with its control focused, a miss says so, Escape empties the box before it closes the dialog, and each row shown has its index entry under its own label${found.length ? `: ${found.join(' | ')}` : ''}`);
      lap('settings search');
      // Each window open while the language changes: its text as when opened in that language.
      const lang = [];
      const close = async () => { await page.keyboard.press('Escape'); await page.evaluate(() => window.__sweep.closeWindow()); };
      // A version's words are counted after its window opens.
      const text = async (l) => {
        await page.waitForFunction(() => !document.querySelector('[data-window] .meta:empty'), null, { timeout: 3000 }).catch(() => {});
        return page.evaluate((l) => window.__vals.windowText(l), l);
      };
      const differ = async (a, b) => JSON.stringify(await page.evaluate(([a, b]) => window.__vals.diffText(a, b), [a, b]));
      for (const w of WINDOWS.filter((w) => !['accessibilityCheck', 'altText', 'zoneBar', 'manageSources'].includes(w))) {
        if ((await page.evaluate((w) => window.__sweep.openWindow(w), w)) < 0) { lang.push(`${w}: did not open`); continue; }
        const en = await text();
        const live = await text('de');
        await close();
        await page.evaluate((w) => window.__sweep.openWindow(w), w);
        const fresh = await text();
        const back = await text('en');
        await close();
        if (live !== fresh) lang.push(`${w}: switched live it reads ${await differ(live, fresh)}`);
        else if (back !== en) lang.push(`${w}: switched back it reads ${await differ(back, en)}`);
      }
      check(lang.length === 0, `each window open while the interface language changes reads as it does opened in the new language, and back${lang.length ? ` (${lang.length}): ${lang.slice(0, 8).join(' | ')}` : ''}`);
      lap('language at runtime');
    }
    if (!only || only.test('ccArrow')) {
      const out = [];
      for (const kind of ['dropdown', 'combobox', 'date', 'checkbox', 'text']) {
        const r = await page.evaluate((k) => window.__vals.arrowRound(k), kind);
        if (r) out.push(`${kind}: ${r}`);
      }
      check(out.length === 0, `a list or date control's drop-down button shows on selection, opens the choices by click and Alt+Down, moves no text and never prints${out.length ? `: ${out.join(' | ')}` : ''}`);
    }
    if (!only || only.test('fields')) {
      const out = [];
      for (const f of FIELD_ROUNDS) {
        const r = await page.evaluate((f) => window.__vals.fieldRound(f), f);
        if (r) out.push(`${f}: ${r}`);
      }
      for (const kind of ['text', 'checkbox', 'dropdown', 'combobox', 'date']) {
        const r = await page.evaluate((k) => window.__vals.popoverRound(k), kind);
        if (r) out.push(`${kind} popover: ${r}`);
      }
      const props = await page.evaluate(() => window.__vals.docPropsRound());
      if (props) out.push(`document properties: ${props}`);
      check(out.length === 0, `each form control's and field's window shows the model: Cancel and an unchanged OK leave the document, a change applies and undoes in one step${out.length ? ` (${out.length}): ${out.join(' | ')}` : ''}`);
      lap('field windows');
    }
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  return pageErrors;
}

// A reload and the start document: chrome.mjs's, with values a unit change shows.
async function boot(page) {
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
  await install(page);
  await installValues(page);
  await page.evaluate(() => { window.__sweep.build(); window.__vals.setup(); });
}

// Settings that act beyond their dialog, through its own controls.
async function settingsPass(page) {
  const faults = [];
  const ui = (fn, arg) => page.evaluate(fn, arg);
  // Icon colours, in each theme: the Office-like palette has several tints, monochrome
  // none but the glyph's own colour, accent the accent colour alone; kept across a reload.
  for (const theme of ['light', 'dark']) {
    await ui((theme) => window.__vals.settingsRadio('general', 'theme', theme), theme);
    for (const mode of ['colorful', 'monochrome', 'accent']) {
      await ui((mode) => window.__vals.settingsRadio('general', 'icons', mode), mode);
      const r = await ui(() => window.__vals.tints());
      const ok = mode === 'colorful' ? r.tints.length >= 2 : mode === 'monochrome' ? r.tints.length === 0 : r.tints.length === 1 && r.tints[0] === r.accent;
      if (!ok) faults.push(`${theme} ${mode}: tints ${JSON.stringify(r)}`);
    }
  }
  await boot(page);
  if ((await ui(() => document.documentElement.dataset.iconColors)) !== 'accent') faults.push('the icon colours are lost on a reload');
  await ui(async () => { await window.__vals.settingsRadio('general', 'icons', 'colorful'); await window.__vals.settingsRadio('general', 'theme', 'light'); });
  // Default font: the open document keeps its sheet; New starts in the font.
  const before = await ui(() => window.__vals.sheet());
  await ui(() => window.__vals.settingsField('editing', 'fontName', 'Georgia'));
  await ui(() => window.__vals.settingsField('editing', 'fontSize', '11'));
  if ((await ui(() => window.__vals.sheet())) !== before) faults.push('setting the default font changes the open document');
  await ui(() => window.__vals.newDocument());
  const std = await ui(() => window.__vals.sheet());
  if (!/"fontFamily":"Georgia"/.test(std) || !/"fontSizePt":11\b/.test(std)) faults.push(`New does not start in the default font (${std.slice(0, 160)})`);
  const font = await ui(() => getComputedStyle(document.querySelector('.tiptap-host .tiptap p')).fontFamily);
  if (!/Georgia/.test(font)) faults.push(`a new document's text renders in ${font}`);
  await ui(() => window.__vals.settingsField('editing', 'fontName', ''));
  await ui(() => window.__vals.settingsField('editing', 'fontSize', ''));
  if (await ui(() => localStorage.getItem('edentext-default-font'))) faults.push('clearing the default font keeps it stored');
  // Storage: nothing kept drops the document at the next start; kept again, it stays.
  await ui(() => window.__vals.settingsRadio('storage', 'retention', 2));
  if (!(await ui(() => !!document.querySelector('dialog[open] .notice')))) faults.push('choosing to keep nothing says no restart is needed');
  await boot(page);
  await ui(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent('<p>Kept text</p>'));
  await page.waitForTimeout(1200);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
  if (await ui(() => document.querySelector('.tiptap-host .tiptap').textContent.includes('Kept text'))) faults.push('with nothing kept, a reload still brings the document back');
  await install(page);
  await installValues(page);
  await ui(() => window.__vals.settingsRadio('storage', 'retention', 0));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
  await ui(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent('<p>Kept text</p>'));
  await page.waitForTimeout(1200);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
  if (!(await ui(() => document.querySelector('.tiptap-host .tiptap').textContent.includes('Kept text')))) faults.push('kept again, a reload loses the document');
  await boot(page);
  return faults;
}

// Settings' search through real key presses: a setting by its label, a shortcut by its
// command, a miss; then every section's rows against the index (settingsIndex.ts).
async function settingsSearch(page) {
  const faults = [];
  const ui = (fn, arg) => page.evaluate(fn, arg);
  const box = 'dialog[open] .side input[role="combobox"]';
  const openIt = async () => {
    await ui(() => window.__sweep.closeAll());
    await ui(() => document.querySelector(`.qa-btn[title="${window.__vals.t().settings.title}"]`)?.click());
    await page.waitForSelector(box, { timeout: 3000 });
    await page.waitForTimeout(50);
  };
  const state = () => ui(() => {
    const at = document.activeElement;
    return { section: document.querySelector('dialog[open] .nav-item.active')?.textContent.trim(), row: at?.closest('[data-setting]')?.dataset.setting ?? null,
      lit: !!document.querySelector('dialog[open] .setting-found'), box: document.querySelector('dialog[open] .side input')?.value, hits: [...document.querySelectorAll('#settings-hits [role="option"]')].length,
      none: document.querySelector('#settings-hits .none')?.textContent ?? '' };
  });
  await openIt();
  if (!(await ui((box) => document.activeElement === document.querySelector(box), box))) faults.push('the search box is not focused on opening');
  const tries = await ui(() => {
    const m = window.__vals.t();
    return [['lengthUnit', m.ruler.unit, m.settings.sections.view], ['key-goToPage', m.keys.goToPage, m.settings.sections.shortcuts]];
  });
  for (const [id, label, sectionName] of tries) {
    await page.locator(box).fill('');
    await page.keyboard.type(label);
    await page.waitForTimeout(50);
    // The hit is walked to with the arrows, then picked with Enter.
    const at = await ui((label) => [...document.querySelectorAll('#settings-hits [role="option"] .label')].findIndex((o) => o.textContent === label), label);
    if (at < 0) { faults.push(`"${label}" lists no hit for ${id}`); continue; }
    for (let i = 0; i < at; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    const st = await state();
    if (st.section !== sectionName || st.row !== id || !st.lit || st.box) faults.push(`picking "${label}" gives ${JSON.stringify(st)}`);
    await page.locator(box).focus();
  }
  await page.keyboard.type('zzqxv');
  await page.waitForTimeout(50);
  const miss = await state();
  if (miss.hits || !miss.none) faults.push(`a miss shows ${JSON.stringify(miss)}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(50);
  const cleared = await state();
  if (cleared.box !== '' || !(await ui(() => !!document.querySelector('dialog[open] .side')))) faults.push(`Escape in a filled box: ${JSON.stringify(cleared)}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  if (await ui(() => !!document.querySelector('dialog[open] .side'))) faults.push('a second Escape leaves Settings open');
  // Each shown row: in the index, under the label it shows.
  await openIt();
  faults.push(...await ui(async () => {
    const { SETTINGS, shortcutEntries } = await import('/src/lib/components/settingsIndex.ts');
    const m = window.__vals.t();
    const all = new Map([...SETTINGS, ...shortcutEntries()].map((e) => [e.id, e]));
    const out = [];
    for (const nav of document.querySelectorAll('dialog[open] .nav-item')) {
      nav.click();
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
      for (const row of document.querySelectorAll('dialog[open] [data-setting]')) {
        const e = all.get(row.dataset.setting);
        const shown = (row.querySelector('.name') ?? row.querySelector('dt'))?.textContent.trim();
        if (!e) out.push(`row ${row.dataset.setting} is not indexed`);
        else if (shown !== e.label(m)) out.push(`row ${e.id} reads "${shown}", indexed as "${e.label(m)}"`);
      }
    }
    return out;
  }));
  await ui(() => window.__sweep.closeAll());
  return faults;
}

// Keys that leave the page or wait on the OS, and the two no key press can enter.
const KEY_SKIP = ['open', 'save', 'saveAs', 'print', 'dictate', 'aiDraft', 'pastePlain', 'textDirLtr', 'textDirRtl'];
const CODES = { '.': 'Period', ',': 'Comma', '-': 'Minus', '+': 'Equal', '/': 'Slash', '[': 'BracketLeft', ']': 'BracketRight', '`': 'Backquote' };
// A keymap combo as Playwright presses it, by the key's place.
const pw = (combo) => {
  const parts = combo.split(/-(?!$)/);
  let key = parts.pop();
  if (/^[a-z]$/i.test(key)) key = `Key${key.toUpperCase()}`;
  else if (/^\d$/.test(key)) key = `Digit${key}`;
  else key = CODES[key] ?? key;
  return [...parts.map((p) => ({ Mod: 'ControlOrMeta', Ctrl: 'Control', Alt: 'Alt', Shift: 'Shift' }[p])), key].join('+');
};

// Every overridable key: what its default does from a fixed start (document, selection,
// windows, view state), a free key does once the id is moved there, and the default then
// does something else. Ids that do nothing visible from this start are listed, not failed.
async function keyPass(page) {
  const out = { fired: [], unobserved: [], bad: [] };
  const ids = (await page.evaluate(() => window.__vals.keys.ids())).filter((id) => !KEY_SKIP.includes(id));
  const sig = () => page.evaluate(() => window.__vals.keys.sig());
  const press = async (combo) => { await page.keyboard.press(pw(combo)); await page.waitForTimeout(25); };
  const same = (a, b) => a.doc === b.doc && a.sel === b.sel && a.app === b.app;
  const reset = (id) => page.evaluate((id) => window.__vals.keys.reset(id), id);
  // Back to the start: Escape, the document again, and a view toggle pressed once more.
  const restore = async (id, combo, base) => {
    await page.keyboard.press('Escape');
    await reset(id);
    for (const again of [combo, 'Mod-0']) {
      if ((await sig()).app === base.app) return null;
      await press(again);
      await reset(id);
    }
    return (await sig()).app === base.app ? null : 'the view stays changed';
  };
  // A new document first: the styles an earlier pass left would hold only until the
  // newDocument key replaces them, and every key after it would start elsewhere.
  await press((await page.evaluate(() => window.__vals.keys.combos('newDocument')))[0]);
  await page.keyboard.press('Escape');
  for (const id of ids) {
    const [old, neu] = await page.evaluate((id) => window.__vals.keys.combos(id), id);
    await reset(id);
    const base = await sig();
    await press(old);
    const a = await sig();
    let r = await restore(id, old, base);
    if (r) { out.bad.push(`${id}: ${r}`); continue; }
    if (same(a, base)) { out.unobserved.push(id); continue; }
    await page.evaluate(([id, c]) => window.__vals.keys.bind(id, c), [id, neu]);
    await reset(id);
    await press(neu);
    const b = await sig();
    r = await restore(id, neu, base);
    await press(old);
    const c = await sig();
    r ||= await restore(id, old, base);
    await page.evaluate(() => window.__vals.keys.bind(null, null));
    const what = (x, y) => ['doc', 'sel', 'app'].filter((k) => x[k] !== y[k]).join('+');
    if (!same(a, b) || same(c, a) || r) out.bad.push(`${id} (${old} → ${neu}):${same(a, b) ? '' : ` the new key differs in ${what(a, b)}`}${same(c, a) ? ' the old key still runs it' : ''}${r ? ` ${r}` : ''}`);
    else out.fired.push(id);
  }
  return out;
}

// The keyboard overview's edit mode (Settings' Keyboard shortcuts section), through its
// buttons and real key presses.
async function keyDialog(page) {
  const faults = [];
  const ui = (fn, arg) => page.evaluate(fn, arg);
  const stored = () => ui(() => JSON.parse(localStorage.getItem('edentext-shortcuts') ?? '{}'));
  const wait = () => page.waitForTimeout(30);
  const button = (text) => ui((text) => { const el = [...document.querySelectorAll('dialog[open] .shortcuts button')].find((b) => b.textContent.trim() === text); el?.click(); return !!el; }, text);
  const open = async () => {
    await ui(() => { window.__sweep.closeAll(); document.querySelector('.tiptap-host .tiptap').editor.commands.focus(); });
    await page.keyboard.press(pw(await ui(() => window.__vals.keys.combos('shortcutsHelp')[0])));
    await page.waitForSelector('dialog[open] .shortcuts', { timeout: 3000 });
    await button('Change keys');
    await wait();
  };
  const capture = async (id, combo) => {
    await ui((id) => window.__vals.keys.row(id)?.querySelector('button.key')?.click(), id);
    await wait();
    await page.keyboard.press(pw(combo));
    await wait();
  };
  const FREE = 'Mod-Alt-Shift-F2';
  const [sub] = await ui(() => window.__vals.keys.combos('subscript'));
  const [sup] = await ui(() => window.__vals.keys.combos('superscript'));
  await open();
  await capture('superscript', FREE);
  let s = await stored();
  if (s.superscript !== FREE) faults.push(`a free key is not taken (${JSON.stringify(s)})`);
  if (!(await ui(() => window.__vals.keys.row('superscript')?.classList.contains('own')))) faults.push('a changed key does not show as changed');
  // Taken by another id: offered as a swap.
  await capture('superscript', sub);
  const msg = await ui(() => document.querySelector('dialog[open] .shortcuts .message')?.textContent ?? '');
  if (!msg || !(await button('Swap'))) faults.push(`a taken key offers no swap ("${msg}")`);
  await wait();
  s = await stored();
  if (s.superscript !== sub || s.subscript !== FREE) faults.push(`the swap gives ${JSON.stringify(s)}`);
  // The editor's own key: refused, nothing stored.
  await capture('superscript', 'Mod-b');
  if (JSON.stringify(await stored()) !== JSON.stringify(s)) faults.push(`a reserved key is taken (${JSON.stringify(await stored())})`);
  await page.keyboard.press('Escape');
  await wait();
  if (!(await ui(() => !!document.querySelector('dialog[open] .shortcuts')))) faults.push('Escape while capturing closes the overview');
  // Kept across a reload, read by the editor's keymap and by the ribbon's hint.
  await boot(page);
  s = await stored();
  if (s.subscript !== FREE) faults.push(`the keys are lost on a reload (${JSON.stringify(s)})`);
  // A fresh page may still be settling: the key gets a few tries before it counts as lost.
  let ran = false;
  for (let i = 0; i < 5 && !ran; i++) {
    await ui(() => window.__vals.keys.reset('subscript'));
    await page.keyboard.press(pw(FREE));
    await page.waitForTimeout(200);
    ran = await ui(() => document.querySelector('.tiptap-host .tiptap').editor.isActive('subscript'));
  }
  if (!ran) faults.push('after a reload the stored key does not run its command');
  await open();
  await ui(() => window.__vals.keys.row('superscript')?.querySelector('button.reset')?.click());
  await wait();
  s = await stored();
  if (s.superscript || s.subscript !== FREE) faults.push(`resetting one key leaves ${JSON.stringify(s)}`);
  await button('Reset all keys');
  await wait();
  if (Object.keys(await stored()).length) faults.push(`Reset all leaves ${JSON.stringify(await stored())}`);
  if (sup !== 'Mod-Shift-p') faults.push(`superscript's default is ${sup}`);
  await page.keyboard.press('Escape');
  await ui(() => window.__sweep.closeAll());
  return faults;
}

// Length fields: found as the fields whose value a change of unit rescales, or whose label
// names the cm symbol. Each is given one length in three units; the model must come out
// the same, and the field must show it back in each unit.
async function lengthPass(page) {
  const faults = [];
  let fields = 0;
  for (const [ctx, how] of LENGTH_SURFACES) {
    const where = `${ctx} ${how}`;
    const found = await page.evaluate(([c, h]) => window.__vals.discover(c, h), [ctx, how]);
    if (found.fault) { faults.push(`${where}: ${found.fault}`); continue; }
    if (process.env.SWEEP_LOG) console.log(`  ${where}: ${found.fields.map((f) => f.name).join(', ')}`);
    faults.push(...found.labels.map((l) => `${where}: label "${l}" names cm in inches`));
    for (const f of found.fields) {
      fields++;
      const snaps = [];
      for (const [unit, typed] of TYPED) {
        const r = await page.evaluate(([c, h, f, u, v]) => window.__vals.write(c, h, f, u, v), [ctx, how, f, unit, typed]);
        if (r.fault) { faults.push(`${where} ${f.name}: ${r.fault}`); break; }
        if (parseFloat(r.shown) !== parseFloat(typed)) faults.push(`${where} ${f.name}: typed ${typed} ${unit}, shows ${r.shown}`);
        snaps.push(r.model);
      }
      if (snaps.length === 3 && new Set(snaps).size > 1) faults.push(`${where} ${f.name}: 0.5 in, 1.27 cm and 36 pt write different values (${diff(snaps[0], snaps[1]) || diff(snaps[1], snaps[2])})`);
    }
  }
  await page.evaluate(() => window.__vals.unit('cm'));
  return { fields, faults };
}

const diff = (a, b) => {
  if (a === b) return '';
  let i = 0;
  while (a[i] === b[i]) i++;
  return `${a.slice(Math.max(0, i - 50), i + 30)} / ${b.slice(Math.max(0, i - 50), i + 30)}`;
};

// The page side, beside chrome.mjs's `__sweep`.
function installValues(page) {
  return page.evaluate(async () => {
    const LU = await import('/src/lib/i18n/lengthUnit.svelte.ts');
    const S = window.__sweep;
    const body = () => document.querySelector('.tiptap-host .tiptap').editor;
    const tasks = async (n = 2) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r)); };
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const labelOf = (el) => [el.closest('label')?.textContent, el.getAttribute('aria-label'), el.title, el.closest('[title]')?.title].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    // What a length writes to: the document and the page settings the app keeps.
    const VOLATILE = /^edentext-(doc|live|length-unit|ruler|chrome|ribbon|toolbar|ai)/;
    const model = () => JSON.stringify([
      JSON.stringify(body().getJSON()).replace(/"id":"[^"]*"/g, ''),
      Object.keys(localStorage).filter((k) => !VOLATILE.test(k)).sort().map((k) => [k, localStorage.getItem(k)]),
    ]);
    const CM = /(^|[\s(])cm/;
    const diffText = (a, b) => {
      const x = String(a).split('\n'), y = String(b).split('\n');
      const i = x.findIndex((l, k) => l !== y[k]);
      return [x[i], y[i]];
    };
    const SC = await import('/src/lib/editor/shortcuts.ts');
    const PB = await import('/src/lib/editor/extensions/pageBreaks.ts');
    const SH = await import('/src/lib/editor/extensions/stateHistory.ts');
    const SO = await import('/src/lib/storage/shortcuts.svelte.ts');
    const { SHORTCUT_GROUPS } = await import('/src/lib/components/shortcutList.ts');
    const { t } = await import('/src/lib/i18n/i18n.svelte.ts');
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z8DAwMAAAAwAAX+7vSkAAAAASUVORK5CYII=';
    let keyDoc = null;
    const keys = {
      ids: () => SC.SHORTCUT_IDS,
      // The default and a key no id has.
      combos: (id) => [SC.DEFAULT_SHORTCUTS[id], ['Mod-Alt-Shift-F2', 'Mod-Alt-Shift-F8', 'Alt-Shift-F11'].find((c) => !SC.shortcutConflict(id, c))],
      bind: (id, c) => SO.setShortcutOverrides(id ? { [id]: c } : {}),
      row(id) {
        const label = SHORTCUT_GROUPS.flatMap((g) => g.rows).find((r) => r.id === id)?.label(t());
        return [...document.querySelectorAll('dialog[open] .shortcuts .row')].find((el) => el.querySelector('dt')?.textContent === label);
      },
      // The document, the selection, and what is open or toggled around it.
      // Read once the pages have settled: a pass still pending would show the same act
      // half laid out, whichever key ran it.
      async sig() {
        const ed = body();
        // The edit's pause is for a typist: the pass it waits for runs now.
        if (PB.isPaginating(ed.view)) ed.view.dispatch(ed.state.tr.setMeta(PB.FORCE_PAGE_RECALC, true).setMeta('addToHistory', false));
        for (let i = 0; i < 100 && PB.isPaginating(ed.view); i++) await frames();
        await frames();
        const open = [...document.querySelectorAll('dialog[open], :popover-open, [role="menu"], [role="listbox"], .ribbon-menu, .cm-menu, aside, [class*="-pane"], .find-bar, .cmd-search [role="listbox"]')]
          .filter((e) => shown(e) && !e.closest('.paper')).map((e) => `${e.tagName}.${[...e.classList].filter((c) => !c.startsWith('svelte-')).join('.')}`);
        // Clock readings are masked: a date field stamped a minute later is the same act.
        const clock = (s) => s.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?|\b\d{1,2}:\d\d(:\d\d)?\b/g, 'T');
        return {
          doc: clock(JSON.stringify(ed.getJSON()).replace(/"id":"[^"]*"/g, '')),
          sel: `${ed.state.selection.from}-${ed.state.selection.to}`,
          app: [document.documentElement.className, document.body.className, document.querySelector('.paper')?.className, document.querySelector('.zoom-pct')?.textContent,
            !!document.querySelector('.sb-overwrite'), open.join('|'), clock(ed.view.dom.innerText), document.activeElement?.className, document.querySelectorAll('.pane-below').length,
            [...document.querySelectorAll('[aria-pressed="true"]')].map((e) => e.dataset.cmd || e.title).join(',')].join('#'),
        };
      },
      // A heading with a bold word, a field, a note and a picture; the word selected, or
      // the caret at the note for its jump.
      async reset(id) {
        S.closeAll();
        const ed = body();
        if (!keyDoc) {
          ed.commands.setContent('<p>First line</p><h2 style="text-align: center">Alpha <strong>beta</strong> gamma</h2><p>Second line here</p><p></p>');
          ed.chain().setTextSelection(4).insertDocInfoField('title').run();
          ed.chain().setTextSelection(6).insertNote('footnote').run();
          ed.chain().setTextSelection(ed.state.doc.content.size - 1).setImage({ src: PNG, width: 40, height: 40 }).run();
          keyDoc = ed.getJSON();
        }
        ed.commands.setContent(keyDoc);
        let at = 0;
        ed.state.doc.descendants((n, p) => { if (id === 'noteJump' ? n.type.name === 'noteRef' : n.isText && n.text.startsWith('beta')) at = p; });
        ed.commands.setTextSelection(id === 'noteJump' ? at + 1 : { from: at, to: at + 4 });
        // Tiptap focuses a frame later, which WebKit runs after these tasks: the start's
        // focus would otherwise land in the middle of the next key's reading.
        ed.commands.focus();
        await new Promise((r) => requestAnimationFrame(r));
        await tasks();
      },
    };
    const { styleSheet } = await import('/src/lib/styles/sheet.svelte.ts');
    const DT = await import('/src/lib/utils/dateTime.ts');
    const { setLocale } = await import('/src/lib/i18n/i18n.svelte.ts');
    const V = window.__vals = {
      keys,
      t,
      // Settings at a section: its dialog, opened from the quick access bar when closed.
      async settings(section) {
        let dlg = [...document.querySelectorAll('dialog[open]')].find((d) => d.querySelector('.nav-item'));
        if (!dlg) {
          // A window closed hears its close event a task later: then the click.
          S.closeAll();
          await tasks();
          document.querySelector(`.qa-btn[title="${t().settings.title}"]`)?.click();
          for (let i = 0; i < 50 && !dlg; i++) {
            await frames();
            dlg = [...document.querySelectorAll('dialog[open]')].find((d) => d.querySelector('.nav-item'));
          }
          if (!dlg) throw new Error('Settings did not open');
        }
        [...dlg.querySelectorAll('.nav-item')].find((b) => b.textContent.trim() === t().settings.sections[section])?.click();
        await frames();
        return dlg;
      },
      // A choice in a section: the theme or icon colour by its value, a radio by index.
      async settingsRadio(section, group, value) {
        const dlg = await V.settings(section);
        if (group === 'retention') dlg.querySelectorAll('input[name="retention"]')[value].click();
        else {
          const name = group === 'theme' ? t().appearance.title : t().settings.iconColors;
          const label = group === 'theme' ? t().appearance[value] : null;
          const buttons = [...dlg.querySelector(`[role="radiogroup"][aria-label="${name}"]`).querySelectorAll('button')];
          (label ? buttons.find((b) => b.textContent.trim() === label) : buttons[['colorful', 'monochrome', 'accent'].indexOf(value)]).click();
        }
        await frames();
      },
      async settingsField(section, which, value) {
        const dlg = await V.settings(section);
        const el = dlg.querySelector(`input[aria-label="${t().toolbarExpanded[which]}"]`);
        if (!el) throw new Error(`no ${which} in ${section}: ${[...dlg.querySelectorAll('input')].map((i) => i.getAttribute('aria-label')).join()} / ${dlg.querySelector('.nav-item.active')?.textContent}`);
        el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await frames();
      },
      // The tints the ribbon's glyphs take beside their own colour, and the accent.
      tints() {
        const tints = new Set();
        for (const el of document.querySelectorAll('.ribbon :is(.tint-s, .tint-f)')) {
          const btn = el.closest('button');
          if (!shown(el) || !btn || btn.disabled) continue;
          const cs = getComputedStyle(el);
          const c = el.classList.contains('tint-s') ? cs.stroke : cs.fill;
          if (c !== getComputedStyle(el.closest('svg')).color) tints.add(c);
        }
        const probe = document.createElement('span');
        probe.style.color = 'var(--w-accent)';
        document.querySelector('.ribbon').append(probe);
        const accent = getComputedStyle(probe).color;
        probe.remove();
        return { tints: [...tints], accent };
      },
      sheet: () => JSON.stringify(styleSheet().paragraph.Standard ?? styleSheet().paragraph),
      async newDocument() {
        S.closeAll();
        await S.runCmd('newDocument');
        await frames();
        document.querySelector('dialog[open] [data-choice="discard"]')?.click();
        await frames();
        await tasks();
      },
      // A field or form control put in an empty document, then its window opened three
      // times: Cancel and an OK with nothing changed leave the document as it was, a
      // changed value applies, and one undo takes it back.
      async fieldRound(name) {
        const ed = body();
        S.closeAll();
        await tasks();
        // Outside the history, so the undo checked below is the change's own.
        const quiet = () => ed.chain().setMeta('addToHistory', false);
        quiet().setContent('<h2>Target heading</h2><p>Some text here.</p>').run();
        ed.commands.setTextSelection(ed.state.doc.content.size - 2);
        const [what, kind] = name.split(':');
        const items = [{ display: 'One', value: '1' }, { display: 'Two', value: '2' }];
        if (what === 'form' || what === 'legacy') {
          quiet().insertContentControl(kind, { ...(/dropdown|combobox/.test(kind) ? { items } : {}), ...(what === 'legacy' ? { legacy: true, tag: 'Field1', alias: 'Help' } : {}) }).run();
        } else if (what === 'dateTimeField') quiet().insertDateTimeField({ kind: 'date', format: DT.defaultDateFormat('en'), fixed: false }).run();
        else if (what === 'docInfoField') quiet().insertDocInfoField(kind).run();
        else if (what === 'crossRef') quiet().insertCrossRef({ from: 1, to: 15, format: kind }).run();
        else if (what === 'tableOfContents') quiet().setTableOfContents(kind).run();
        else if (what === 'indexEntry') quiet().insertIndexEntry('Term', 'Key', '', '').run();
        // A contents list fills itself a moment after it is put in.
        await frames();
        await tasks(3);
        let pos = -1;
        const type = what === 'form' || what === 'legacy' ? 'contentControl' : what;
        ed.state.doc.descendants((n, p) => { if (pos < 0 && n.type.name === type) pos = p; });
        if (pos < 0) return 'not inserted';
        ed.commands.setNodeSelection(pos);
        // The history starts here, so an undo past the round shows.
        await tasks();
        const before = JSON.stringify(ed.getJSON());
        const open = async () => {
          const was = new Set(S.windows());
          if (type === 'contentControl') window.dispatchEvent(new CustomEvent('odf-form-control-dialog', { detail: { pos } }));
          else window.dispatchEvent(new CustomEvent('odf-edit-field', { detail: { pos, type } }));
          for (let i = 0; i < 20; i++) {
            await frames();
            const w = S.windows().find((e) => !was.has(e) && e.matches('dialog, aside, [role="dialog"]'));
            if (w) return w;
          }
          return null;
        };
        const button = (w, ok) => [...w.querySelectorAll('button')].filter(shown)
          .find((b) => (ok ? b.matches('.primary, .xr-apply') : [t().common.cancel, t().common.close].includes(b.textContent.trim())));
        const out = [];
        const now = () => JSON.stringify(ed.getJSON());
        const seen = () => now() + ed.view.dom.innerText;
        let w = await open();
        if (!w) return 'no window opens';
        button(w, false)?.click();
        await tasks(3);
        if (now() !== before) out.push(`Cancel changes ${diffText(now(), before)}`);
        w = await open();
        button(w, true)?.click();
        await tasks(3);
        // An updating date field takes the moment of its OK, as an update does.
        const moment = (s) => s.replace(/"value":"\d{4}-\d\d-\d\dT[^"]*"/g, '');
        if (moment(now()) !== moment(before)) out.push(`OK unchanged changes ${JSON.stringify(V.jsonDiff(before, now()))}`);
        quiet().setContent(JSON.parse(before)).run();
        await frames();
        const shownBefore = seen();
        // The first of its fields whose change shows (a choice may name the same target).
        const tried = [];
        for (let n = 0; n < 3; n++) {
          w = await open();
          const field = [...w.querySelectorAll('input[type="text"], input:not([type]), textarea, select')].filter((e) => shown(e) && !e.disabled)[n];
          if (!field) break;
          const label = field.getAttribute('aria-label') || field.closest('label')?.textContent.trim().slice(0, 30) || field.tagName;
          if (field instanceof HTMLSelectElement) field.selectedIndex = (field.selectedIndex + 1) % field.options.length;
          else field.value = `${field.value}X`;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.dispatchEvent(new Event('change', { bubbles: true }));
          await tasks();
          const ok = button(w, true);
          if (!ok || ok.disabled) { tried.push(`OK refuses a changed ${label}`); S.closeAll(); await tasks(); continue; }
          ok.click();
          await tasks(3);
          await frames();
          // A document property is no document content: its field shows it.
          if (seen() === shownBefore) { tried.push(`a changed ${label} does not apply`); S.closeAll(); await tasks(); continue; }
          if (now() !== before) {
            ed.commands.undo();
            if (now() !== before) out.push(`one undo does not take the change back: ${JSON.stringify(V.jsonDiff(before, now()))}`);
          }
          tried.length = 0;
          break;
        }
        out.push(...tried);
        S.closeAll();
        await tasks();
        return out.join('; ');
      },
      // A form control's value set through its popover (a checkbox by its click): the
      // control shows it, the popover closes, and one undo takes it back.
      async popoverRound(kind) {
        const ed = body();
        S.closeAll();
        const items = [{ display: 'One', value: '1' }, { display: 'Two', value: '2' }];
        ed.chain().setMeta('addToHistory', false).setContent('<p>Fill: </p>').setTextSelection(7)
          .insertContentControl(kind, /dropdown|combobox/.test(kind) ? { items } : {}).run();
        await frames();
        const before = JSON.stringify(ed.getJSON());
        const el = ed.view.dom.querySelector('.pm-content-control');
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        await tasks();
        const pop = document.querySelector('.cc-popover');
        const want = { text: 'Typed', combobox: 'Two', dropdown: 'Two', date: '2026-03-04', checkbox: '☒' }[kind];
        if (kind === 'checkbox') { if (pop) return 'a checkbox opens a popover'; }
        else if (!pop) return 'no popover opens';
        else if (kind === 'text') {
          const input = pop.querySelector('input');
          input.value = want;
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        } else if (kind === 'date') {
          const input = pop.querySelector('input[type="date"]');
          input.value = want;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        } else [...pop.querySelectorAll('.cc-item')].find((b) => b.textContent === want)?.click();
        await tasks();
        await frames();
        const out = [];
        const node = ed.state.doc.firstChild.lastChild;
        const value = kind === 'date' ? node?.attrs.date : kind === 'checkbox' ? el.textContent : node?.attrs.text;
        if (value !== want) out.push(`the value is ${JSON.stringify(value)}, not ${want}`);
        if (kind !== 'date' && document.querySelector('.cc-popover')) out.push('the popover stays open');
        document.querySelector('.cc-popover')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await tasks();
        if (document.querySelector('.cc-popover')) out.push('Escape leaves the popover open');
        ed.commands.undo();
        if (JSON.stringify(ed.getJSON()) !== before) out.push(`one undo does not restore it: ${JSON.stringify(V.jsonDiff(before, JSON.stringify(ed.getJSON())))}`);
        return out.join('; ');
      },
      // The drop-down button of a list or date control: none on a checkbox or text
      // field; shown while selected, out of flow, hidden in print; a click and Alt+Down open.
      async arrowRound(kind) {
        const ed = body();
        S.closeAll();
        const items = [{ display: 'One', value: '1' }, { display: 'Two', value: '2' }];
        ed.chain().setMeta('addToHistory', false).setContent('<p>Fill: </p>').setTextSelection(7)
          .insertContentControl(kind, /dropdown|combobox/.test(kind) ? { items } : {}).insertContent(' after').run();
        ed.commands.setTextSelection(1);
        await frames();
        const el = ed.view.dom.querySelector('.pm-content-control');
        const arrow = el.querySelector('.cc-arrow');
        const shownNow = () => !!arrow && getComputedStyle(arrow).display !== 'none';
        if (!/dropdown|combobox|date/.test(kind)) return arrow ? 'has a button' : '';
        if (!arrow) return 'no button';
        if (!arrow.getAttribute('aria-label')) return 'the button has no label';
        if (shownNow()) return 'the button shows while the control is not selected';
        const range = document.createRange();
        range.selectNodeContents(el.parentElement);
        const rects = () => JSON.stringify([el.getBoundingClientRect(), ...range.getClientRects()].map((r) => [r.left, r.top, r.width].map(Math.round)));
        const before = rects();
        let pos = -1;
        ed.state.doc.descendants((n, p) => { if (n.type.name === 'contentControl') pos = p; });
        ed.commands.setNodeSelection(pos);
        await frames();
        const out = [];
        if (!shownNow()) out.push('no button while selected');
        if (rects() !== before) out.push('the button moves text');
        // Print media: emulated by the rule, read back from the matching sheet.
        const printHides = [...document.styleSheets].some((sh) => { try { return [...sh.cssRules].some((r) => r.media?.mediaText === 'print' && r.cssText.includes('cc-arrow') && r.cssText.includes('none')); } catch { return false; } });
        if (!printHides) out.push('print shows the button');
        const ab = arrow.getBoundingClientRect();
        arrow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: ab.left + 2, clientY: ab.top + 2 }));
        await tasks();
        let pop = document.querySelector('.cc-popover');
        if (!pop) out.push('a click opens no choices');
        else if (kind === 'date') {
          const input = pop.querySelector('input[type="date"]');
          input.value = '2026-03-04';
          input.dispatchEvent(new Event('change', { bubbles: true }));
        } else [...pop.querySelectorAll('.cc-item')].find((b) => b.textContent === 'Two')?.click();
        await tasks();
        await frames();
        const node = ed.state.doc.nodeAt(pos);
        if ((kind === 'date' ? node?.attrs.date : node?.attrs.text) !== (kind === 'date' ? '2026-03-04' : 'Two')) out.push('picking does not set the value');
        S.closeAll();
        document.querySelector('.cc-popover')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await tasks();
        ed.chain().focus().setNodeSelection(pos).run();
        ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
        await tasks();
        pop = document.querySelector('.cc-popover');
        if (!pop) out.push('Alt+Down opens no choices');
        pop?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await tasks();
        return out.join('; ');
      },
      // File ▸ Properties' own properties: one of each type added, shown back, edited and
      // removed under Cancel (nothing kept) and under OK.
      async docPropsRound() {
        const stored = () => {
          const key = Object.keys(localStorage).find((k) => k.includes('edentext-doc-properties'));
          return JSON.stringify(JSON.parse(localStorage.getItem(key) ?? '{}').custom ?? []);
        };
        const open = async () => {
          S.closeAll();
          await tasks();
          await S.openWindow('docProperties');
          document.querySelector('[data-window]')?.removeAttribute('data-window');
          for (let i = 0; i < 30; i++) {
            await frames();
            const d = [...document.querySelectorAll('dialog[open]')].find((d) => d.querySelector('button.add'));
            if (d) return d;
          }
          return null;
        };
        const set = (el, v) => { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
        const rows = (d) => [...d.querySelectorAll(`.custom-grid input[aria-label="${t().docProps.propName}"]`)].map((name) => {
          const cells = [];
          for (let e = name.nextElementSibling; e && !e.matches('button.remove'); e = e.nextElementSibling) cells.push(e);
          return { name, type: cells[0], value: cells[1].matches('input') ? cells[1] : cells[1].querySelector('input'), remove: cells[1].nextElementSibling ?? cells.at(-1).nextElementSibling };
        });
        const out = [];
        const WANT = [['text', 'Plain'], ['number', '2.5'], ['boolean', 'true'], ['date', '2026-05-06']];
        let d = await open();
        if (!d) return 'Properties did not open';
        for (const [type, value] of WANT) {
          d.querySelector('button.add').click();
          await frames();
          const r = rows(d).at(-1);
          set(r.name, `My ${type}`);
          set(r.type, type);
          await frames();
          const v = rows(d).at(-1).value;
          if (type === 'boolean') { v.checked = true; v.dispatchEvent(new Event('change', { bubbles: true })); } else set(v, value);
          await frames();
        }
        d.querySelector('button.primary').click();
        await tasks();
        const want = JSON.stringify(WANT.map(([type, value]) => ({ name: `My ${type}`, type, value })));
        if (stored() !== want) out.push(`OK keeps ${stored()}`);
        d = await open();
        const shownBack = JSON.stringify(rows(d).map((r) => ({ name: r.name.value, type: r.type.value, value: r.value.type === 'checkbox' ? String(r.value.checked) : r.value.value })));
        if (shownBack !== want) out.push(`reopened it shows ${shownBack}`);
        // An edit and a removal, cancelled and then applied.
        for (const ok of [false, true]) {
          d = await open();
          set(rows(d)[0].value, 'Edited');
          rows(d)[1].remove.click();
          await frames();
          [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === (ok ? t().common.ok : t().common.cancel)).click();
          await tasks();
          const now = stored();
          const expect = ok ? JSON.stringify(JSON.parse(want).filter((_, i) => i !== 1).map((p, i) => (i === 0 ? { ...p, value: 'Edited' } : p))) : want;
          if (now !== expect) out.push(`${ok ? 'OK' : 'Cancel'} after an edit and a removal keeps ${now}`);
        }
        d = await open();
        d.querySelector('button.reset').click();
        await frames();
        d.querySelector('button.primary').click();
        await tasks();
        if (stored() !== '[]') out.push(`Clear keeps ${stored()}`);
        S.closeAll();
        return out.join('; ');
      },
      // Where two documents' JSON first part.
      jsonDiff(a, b) {
        let i = 0;
        while (a[i] === b[i]) i++;
        return [a.slice(Math.max(0, i - 60), i + 40), b.slice(Math.max(0, i - 60), i + 40)];
      },
      // A window's text, the clock's digits aside; `lang` switches the interface first.
      async windowText(lang) {
        if (lang) { await setLocale(lang); await frames(); }
        return document.querySelector('[data-window]')?.innerText.replace(/\d{1,2}[:.]\d{2}(:\d{2})?/g, '') ?? null;
      },
      diffText,
      // Values a unit change shows: a text box that floats, an indent, a page border.
      setup() {
        const ed = body();
        let box = -1;
        ed.state.doc.descendants((n, p) => { if (box < 0 && n.type.name === 'textBox') box = p; });
        ed.view.dispatch(ed.state.tr.setNodeMarkup(box, null, { ...ed.state.doc.nodeAt(box).attrs, wrap: 'square', wrapOffset: 1, wrapOffsetY: 0.5, paddingCm: 0.2 })
          .setNodeMarkup(0, null, { ...ed.state.doc.firstChild.attrs, indent: 1 }));
      },
      async unit(u) { LU.setLengthUnit(u); await frames(); },
      // Opens a surface; returns its pages: each a function showing it and listing its fields.
      async open(ctx, how) {
        if (ctx === 'columns') {
          await S.enter('text');
          body().commands.setColumns(2);
        } else await S.enter(ctx);
        await frames();
        const before = new Set(S.windows());
        const [kind, id] = how.split(':');
        let root = null;
        if (kind === 'tab') { await S.mark(id); root = document.querySelector('.ribbon-body'); }
        else if (kind === 'float') root = document.querySelector(':is(.image-toolbar, .tb-toolbar)');
        else if (kind === 'styles') {
          document.querySelector('.ribbon-tab[data-tab="home"]')?.click();
          await frames();
          document.querySelector('.gallery-more')?.click();
          await tasks();
          document.querySelector('.gallery-menu .rb-menu-foot')?.click();
          await frames();
          root = document.querySelector('dialog.styles[open]');
        } else {
          if (kind === 'event') window.dispatchEvent(new Event(id));
          else await S.runCmd(id);
          await frames();
          root = S.windows().find((e) => !before.has(e));
        }
        if (!root) return null;
        const inputs = () => [...root.querySelectorAll('input:not([type=checkbox], [type=radio], [type=file], [type=range]):not(:disabled)')].filter(shown);
        if (kind === 'float') {
          // Each menu of the toolbar is a page.
          const menus = [...root.querySelectorAll('[aria-haspopup]')].filter(shown);
          return menus.map((m) => async () => {
            if (!m.isConnected) return [];
            S.closeAll();
            await tasks();
            m.click();
            await tasks();
            const menu = [...document.querySelectorAll('.island-menu')].find(shown);
            return menu ? [...menu.querySelectorAll('input:not([type=checkbox], [type=radio]):not(:disabled)')].filter(shown) : [];
          });
        }
        const tabs = [...root.querySelectorAll('[role="tablist"] button, [role="tab"], .nav-item, .tabs button')].filter(shown);
        if (!tabs.length) return [async () => inputs()];
        return tabs.map((tab) => async () => { tab.click(); await tasks(); return inputs(); });
      },
      // The surface's length fields, found in cm and inches, and labels naming cm in inches.
      async discover(ctx, how) {
        const read = async (u) => {
          await V.unit(u);
          const pages = await V.open(ctx, how);
          if (!pages) return null;
          const out = [];
          for (let p = 0; p < pages.length; p++) {
            const els = await pages[p]();
            els.forEach((el, i) => out.push({ page: p, i, value: el.value, label: labelOf(el), name: `#${p}.${i} ${labelOf(el) || el.dataset.cmd || ''}` }));
          }
          const root = [...document.querySelectorAll('dialog[open], .ribbon-menu, .island-menu, .ribbon-body')].filter(shown);
          const labels = u === 'in' ? [...new Set(root.flatMap((r) => [...r.querySelectorAll('label, span, div, option, button, [title]')]
            .filter((e) => shown(e) && [...e.childNodes].some((n) => n.nodeType === 3 && /(^|[\s(])cm\b/.test(n.nodeValue)))
            .map((e) => e.textContent.trim().slice(0, 40))))] : [];
          S.closeAll();
          await tasks();
          return { out, labels };
        };
        const cm = await read('cm');
        if (!cm) return { fault: 'did not open' };
        const inch = await read('in');
        if (!inch) return { fault: 'did not open in inches' };
        // One a page: the sides of a margin or a gap share one handler.
        const fields = cm.out.filter((f) => {
          const g = inch.out.find((x) => x.page === f.page && x.i === f.i);
          const a = parseFloat(f.value), b = parseFloat(g?.value);
          return CM.test(f.label) || (a && b && Math.abs(a / b - 2.54) < 0.06);
        }).filter((f, i, all) => all.filter((g) => g.page === f.page).indexOf(f) < 1);
        return { fields, labels: inch.labels };
      },
      // Types `typed` in unit `u` into field f, then reads the model and the field again.
      async write(ctx, how, f, u, typed) {
        await V.unit(u);
        let pages = await V.open(ctx, how);
        let el = (await pages?.[f.page]?.())?.[f.i];
        if (!el) return { fault: `gone in ${u}` };
        el.focus();
        el.value = typed;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await tasks(3);
        await frames();
        // A page setup lands half a second later and moves the frames it leaves no room.
        SH.flushPending();
        const m = model();
        // A field still shown has redrawn; one whose menu closed on the change is reopened.
        if (!el.isConnected || !shown(el)) {
          S.closeAll();
          await tasks();
          pages = await V.open(ctx, how);
          el = (await pages?.[f.page]?.())?.[f.i];
        }
        const shownValue = el?.value ?? 'gone';
        S.closeAll();
        await tasks();
        return { model: m, shown: shownValue };
      },
    };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const only = process.argv[2] ? new RegExp(`^(?:${process.argv[2]})$`) : null;
  const errors = await sweepValues({ port: +(process.env.DOM_PORT ?? 4185) + 2, check, only });
  check(errors.length === 0, `the values sweep raised no page error${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  process.exit(failures.length ? 1 : 0);
}
