// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The ribbon chrome swept generically. Against the dev server, so the page can import the
// command index (ribbon/commands.ts). In each selection context every visible control, every
// menu entry the command search reaches (`via`) and every context menu entry is run; each
// must raise no page or console error, close on Escape with the keys somewhere, leave a
// document the schema accepts and undo back to the document it found.
import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checker, devServer, openApp } from '../browser.mjs';

// What would leave the page or wait on the OS: file pickers, downloads, the print dialog,
// the microphone, and New, which replaces the document under test.
const SKIP = ['newDocument', 'open', 'save', 'saveAs', 'print',
  'exportText', 'exportMarkdown', 'exportHtml', 'exportRtf', 'exportEpub',
  'picture', 'picture-replace', 'picture-save', 'dictate', 'compareDocument', 'mergeDocument'];

// Each context's tabs walked control by control: all of them once with text selected,
// elsewhere the ones whose commands depend on the selection; `floating` is a frame's own
// toolbar, whose menus are walked entry by entry too.
const CONTEXTS = {
  text: null,
  empty: ['home', 'insert', 'references'],
  list: ['home'],
  cell: ['home', 'insert', 'tableDesign', 'tableLayout'],
  picture: ['home', 'pictureFormat', 'floating'],
  textBox: ['home', 'shapeFormat', 'floating'],
  note: ['home', 'insert', 'references'],
  header: ['home', 'insert', 'headerFooter'],
};

export async function sweepChrome({ port, check, only }) {
  const server = await devServer(port);
  const { browser, page, pageErrors } = await openApp(port);
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  const t0 = Date.now();
  const stats = { controls: 0, entries: 0, menu: 0, opened: 0 };
  const faults = [];
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.setItem('edentext-ai', JSON.stringify({ enabled: false })));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
    await install(page);
    await page.evaluate(() => window.__sweep.build());

    // One action: run in the page, then Escape for whatever it opened, then back.
    const step = async (ctx, where, kind, run) => {
      const e0 = pageErrors.length, c0 = consoleErrors.length;
      const r = await run();
      if (!r || r.skip) return;
      stats[kind]++;
      const what = `${where} ${r.name}`;
      const note = (msg) => faults.push(`${ctx} › ${what}: ${msg}`);
      if (process.env.SWEEP_LOG > 1) console.log(`    ${ctx} ${what}${r.opened ? ' (opened)' : ''}`);
      if (r.fault) note(r.fault);
      if (r.field && !r.changed) note('the field applies nothing');
      if (r.opened) {
        stats.opened++;
        const holds = (fn) => page.waitForFunction(fn, null, { timeout: 400 }).then(() => true, () => false);
        await page.keyboard.press('Escape');
        // A submenu or a picker's custom page closes a level per Escape.
        let closed = await holds(() => !window.__sweep.overlays().length);
        if (!closed) { await page.keyboard.press('Escape'); closed = await holds(() => !window.__sweep.overlays().length); }
        if (!closed) note(`Escape left ${(await page.evaluate(() => window.__sweep.overlays())).join(', ')} open`);
        // The app hands the keys back a task after the close.
        else if (!(await holds(() => !window.__sweep.lost()))) note('Escape left the keys on the page body');
        const back = await page.evaluate((c) => window.__sweep.restore(c), ctx);
        if (back) note(back);
      }
      if (pageErrors.length > e0) note(`page error ${pageErrors.slice(e0).join('; ').slice(0, 200)}`);
      if (consoleErrors.length > c0) note(`console error ${consoleErrors.slice(c0).join('; ').slice(0, 200)}`);
    };

    if (!only || only.test('features')) {
      const off = await featurePass(page, false);
      check(off.length === 0, `with the default flags no hidden feature shows in the ribbon, its menus, the context menu or the search${off.length ? `: ${off.join(', ')}` : ''}`);
      const on = await featurePass(page, true);
      check(on.length === 0, `with every flag on the search offers each hidden feature's commands${on.length ? `: ${on.join(', ')}` : ''}`);
      console.log(`  feature flags: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
    if (!only || only.test('windows')) {
      const out = [];
      for (const [lang, theme] of PASSES) out.push(...await windowsPass(page, lang, theme));
      if (process.env.SWEEP_LOG) out.forEach((f) => console.log(`  ✗ ${f}`));
      check(out.length === 0, `every dialog, pane and menu fits its box and reads at 2:1 in ${PASSES.map((p) => p.join('/')).join(', ')}${out.length ? ` (${out.length}): ${out.slice(0, 15).join(' | ')}` : ''}`);
      await page.evaluate(() => { localStorage.removeItem('edentext-shortcuts'); localStorage.setItem('edentext-app-language', 'en'); localStorage.setItem('edentext-theme', 'light'); });
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
      await install(page);
      await page.evaluate(() => window.__sweep.build());
      console.log(`  windows: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
    for (const [ctx, walk] of Object.entries(CONTEXTS)) {
      if (only && !only.test(ctx)) continue;
      if (!(await page.evaluate((c) => window.__sweep.enter(c), ctx))) { faults.push(`${ctx}: context not reached`); continue; }
      const tabs = [...await page.$$eval('.ribbon-tab', (els) => els.map((e) => e.dataset.tab)), 'floating'];
      for (const tab of tabs.filter((t) => (!walk && t !== 'floating') || walk?.includes(t))) {
        const n = await page.evaluate((tab) => window.__sweep.mark(tab), tab);
        if (process.env.SWEEP_LOG) console.log(`  ${ctx} ${tab}: ${n} controls`);
        for (let i = 0; i < n; i++) await step(ctx, `${tab}#${i}`, 'controls', () => page.evaluate(([i, c, t]) => window.__sweep.control(i, c, t), [i, ctx, tab]));
        if (tab !== 'floating') continue;
        for (let i = 0; i < n; i++) {
          const m = await page.evaluate(([i, c]) => window.__sweep.menuEntry(i, -1, c), [i, ctx]);
          for (let j = 0; j < m; j++) await step(ctx, `${tab}#${i}›${j}`, 'entries', () => page.evaluate(([i, j, c]) => window.__sweep.menuEntry(i, j, c), [i, j, ctx]));
        }
      }
      // Menu entries through the search box, as a user reaches them by name: the File menu's
      // and the fixed tabs' once, a contextual tab's in its own context.
      const ids = await page.evaluate((all) => window.__sweep.entries(all), !walk);
      for (const id of ids) await step(ctx, `search ${id}`, 'entries', () => page.evaluate(([id, c]) => window.__sweep.search(id, c), [id, ctx]));
      await page.evaluate((c) => window.__sweep.enter(c), ctx);
      const items = await page.evaluate((c) => window.__sweep.contextMenu(c, -1), ctx);
      for (let i = 0; i < items; i++) await step(ctx, `context menu #${i}`, 'menu', () => page.evaluate(([c, i]) => window.__sweep.contextMenu(c, i), [ctx, i]));
      if (process.env.SWEEP_LOG) console.log(`  ${ctx} done at ${((Date.now() - t0) / 1000).toFixed(1)} s (${ids.length} entries, ${items} in the context menu)`);
    }
    console.log(`  chrome sweep: ${stats.controls} controls, ${stats.entries} search entries, ${stats.menu} context menu entries run, ${stats.opened} opened a window or menu, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    if (process.env.SWEEP_LOG) faults.forEach((f) => console.log(`  ✗ ${f}`));
    check(pageErrors.length === 0, `the sweep's page raised no uncaught error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
    check(faults.length === 0, `every ribbon control, menu entry and context menu entry runs cleanly in every selection context${faults.length ? ` (${faults.length}): ${faults.slice(0, 20).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
}

// Runs in the page: each glyph or label under `root` within 2:1 of the colour behind it, a
// colour a control fixed instead of taking the theme's.
export function lowContrast([where, root = 'body']) {
  const rgb = (c) => {
    const v = (c.match(/[\d.]+/g) ?? []).map(Number);
    return c.startsWith('color(') ? [...v.slice(0, 3).map((x) => x * 255), v[3] ?? 1] : [...v.slice(0, 3), v[3] ?? 1];
  };
  const lum = (c) => c.slice(0, 3).reduce((sum, v, i) => {
    v /= 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const backdrop = (el) => {
    for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 4 && c[3] > 0.5) return c; }
    return [255, 255, 255, 1];
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || getComputedStyle(el).visibility === 'hidden') return false;
    for (let e = el; e; e = e.parentElement) if (parseFloat(getComputedStyle(e).opacity) < 0.6) return false;
    return true;
  };
  // A menu fades in: measured mid-fade it would pass as hidden, so its opening is run to the end.
  for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().endTime < Infinity) a.finish();
  // A shape stands on the shapes of its drawing painted before it; the first may fill the
  // whole drawing as its page, a backdrop rather than a mark. A shape in a colour of its own
  // on its drawing's own backdrop is the drawing's art (a cover preview's), which no theme changes.
  const fixed = (el) => /^#|^rgb/i.test(el.getAttribute('fill') ?? el.getAttribute('stroke') ?? '');
  const under = (el) => {
    const svg = el.closest('svg'), r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const before = [...svg.querySelectorAll('*')].filter((e) => e instanceof SVGGeometryElement && e.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    for (const e of before.reverse()) {
      const b = e.getBoundingClientRect(), c = rgb(getComputedStyle(e).fill);
      if (c.length === 4 && c[3] > 0.5 && b.left <= x && x <= b.right && b.top <= y && y <= b.bottom) return fixed(e) && fixed(el) ? null : c;
    }
    return backdrop(svg.parentElement);
  };
  const page = (el) => { const b = el.getBBox(), v = el.ownerSVGElement.viewBox.baseVal;
    return !el.previousElementSibling && !!v?.width && b.width >= v.width && b.height >= v.height; };
  const out = [];
  // The column previews' page frame is a hairline on purpose, in every theme, and a text
  // effect's sample letter (also a WordArt tile's) is in the colours the effect gives the document's text.
  // The page is the document's colours, but for the interface parts drawn on it (.ui-dir).
  for (const el of document.querySelectorAll(`${root} *:not(.col-preview > rect:first-child, .fx-sample)`)) {
    if ((el.closest('.paper') && !el.closest('.ui-dir')) || !shown(el)) continue;
    let fg;
    if (el instanceof SVGGeometryElement) {
      const cs = getComputedStyle(el);
      if ((cs.stroke === 'none' && cs.fill === 'none') || page(el)) continue;
      fg = rgb(cs.stroke !== 'none' ? cs.stroke : cs.fill);
    } else if ([...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())) {
      fg = rgb(getComputedStyle(el).color);
    } else continue;
    if (fg.length < 4 || fg[3] < 0.5) continue;
    const bg = el instanceof SVGElement ? under(el) : backdrop(el);
    if (!bg) continue;
    const r = ratio(fg, bg);
    const named = el.closest('[aria-label],[title]');
    if (r < 2) out.push(`${where}: ${named?.getAttribute('aria-label') || named?.title || el.textContent.trim().slice(0, 30)} (${r.toFixed(2)})`);
  }
  return out;
}

// Runs in the page: what under `root` is cut off — a part past the edge of the box that clips
// it (a scrolling box is no cut), past the window itself, or a label wider than its own box.
export function boxFaults([where, root]) {
  const box = document.querySelector(root);
  if (!box) return [`${where}: gone`];
  const out = [];
  const name = (el) => (el.getAttribute('aria-label') || el.title || el.textContent.trim().slice(0, 30) || el.className?.baseVal || el.className || el.tagName).toString().slice(0, 40);
  const rb = box.getBoundingClientRect();
  if (rb.left < -1 || rb.top < -1 || rb.right > innerWidth + 1 || rb.bottom > innerHeight + 1) out.push(`${where}: the window runs off the screen`);
  const cut = (o) => o === 'hidden' || o === 'clip';
  // A box scrolling up and down that also scrolls sideways: a part wider than its column.
  const sideways = (el, cs) => {
    if (!['auto', 'scroll'].includes(cs.overflowY) || !['auto', 'scroll'].includes(cs.overflowX) || el.scrollWidth <= el.clientWidth + 1) return;
    const r = el.getBoundingClientRect(), left = r.left + el.clientLeft, right = left + el.clientWidth;
    const wide = [...el.querySelectorAll('*')].find((c) => { const rc = c.getBoundingClientRect(); return rc.width > 1 && (rc.right > right + 1 || rc.left < left - 1); });
    out.push(`${where}: ${(el.className?.baseVal ?? el.className) || el.tagName} scrolls sideways (${el.scrollWidth} > ${el.clientWidth} px${wide ? `, ${name(wide)}` : ''})`);
  };
  sideways(box, getComputedStyle(box));
  for (const el of box.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    // A pane's width handle straddles its border by design; a glyph is drawn art.
    if (el.matches('[role="separator"]') || el.ownerSVGElement) continue;
    sideways(el, cs);
    let clip = null;
    for (let a = el.parentElement; a && a !== box.parentElement; a = a.parentElement) {
      const as = getComputedStyle(a);
      if (as.overflowX !== 'visible' || as.overflowY !== 'visible') { clip = [a, as]; break; }
    }
    const [a, as] = clip ?? [box, { overflowX: 'hidden', overflowY: 'hidden' }];
    // A submenu opens beside its menu: the window is what cuts it off.
    const ra = !clip && el.matches('.rb-submenu') ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : a.getBoundingClientRect();
    const outX = r.left < ra.left - 1 || r.right > ra.right + 1, outY = r.top < ra.top - 1 || r.bottom > ra.bottom + 1;
    if ((outX && !['auto', 'scroll'].includes(as.overflowX)) || (outY && !['auto', 'scroll'].includes(as.overflowY))) {
      out.push(`${where}: ${name(el)} cut off by its box`);
      continue;
    }
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join('');
    const text = !!own.trim();
    // A label a catalog or a number did not fill in.
    if (/\bundefined\b|\bNaN\b|\[object /.test(own + (el.getAttribute('title') ?? '') + (el.getAttribute('placeholder') ?? ''))) out.push(`${where}: ${name(el)} reads "${own.trim().slice(0, 40)}"`);
    if (text && cut(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && !(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) out.push(`${where}: ${name(el)} wider than its box`);
  }
  return out;
}

// The dialogs, windows, panes and menus a change of language or theme could break, each
// opened once per pass and every tab of it shown: nothing cut off, no label within 2:1.
// SWEEP_LANGS=all (or a list such as `fr,ja`) and SWEEP_WINDOWS=character narrow or widen
// a run, say after a dialog gains labels.
const LANGS = process.env.SWEEP_LANGS === 'all'
  ? readdirSync(new URL('../../src/lib/i18n/locales/', import.meta.url)).filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -3))
  : process.env.SWEEP_LANGS?.split(',');
const PASSES = LANGS ? LANGS.map((l, i) => [l, i % 2 ? 'light' : 'dark']) : [['en', 'dark'], ['de', 'light'], ['ar', 'dark']];
const ALL_WINDOWS = ['character', 'paragraph', 'styleManager', 'tableProperties', 'caption', 'crossRef', 'indexEntry', 'indexOptions', 'noteOptions',
  'formControl', 'link', 'bookmark', 'margins', 'pageSize', 'columns', 'pageNumberFormat', 'lineNumbers', 'export', 'pdfOptions',
  'settings', 'shortcutsHelp', 'docProperties', 'manageSources', 'zoneBar', 'accessibilityCheck', 'altText',
  'printPreview', 'chart', 'versionHistory', 'newFromTemplate', 'browserDocuments', 'protect', 'restrictEditing', 'collab', 'about',
  'autoCorrect', 'autoTextManage', 'wordCount', 'pageDecor', 'headingNumbering', 'tocOptions', 'dropCap-options',
  'userVariables', 'conditionalText', 'mailMergeLabels', 'coverPage', 'hfOptions', 'lineSpacingOptions', 'numberFormat', 'reviewSettings', 'positionMenu', 'spellLanguage'];
export const WINDOWS = process.env.SWEEP_WINDOWS ? process.env.SWEEP_WINDOWS.split(',') : ALL_WINDOWS;

async function windowsPass(page, lang, theme) {
  await page.evaluate(([lang, theme]) => {
    localStorage.setItem('edentext-app-language', lang);
    localStorage.setItem('edentext-theme', theme);
    // A key of the user's own, which the keyboard overview lists beside the default.
    localStorage.setItem('edentext-shortcuts', JSON.stringify({ superscript: 'Mod-Alt-Shift-p' }));
  }, [lang, theme]);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
  await install(page);
  await page.evaluate(() => window.__sweep.build());
  const out = [];
  for (const w of WINDOWS) {
    const where = `${lang}/${theme} ${w}`;
    const pages = await page.evaluate((w) => window.__sweep.openWindow(w), w);
    if (pages < 0) { out.push(`${where}: did not open`); continue; }
    for (let i = 0; i < Math.max(1, pages); i++) {
      const at = pages ? `${where} ${i + 1}` : where;
      if (pages) await page.evaluate((i) => window.__sweep.subPage(i), i);
      if (w !== 'zoneBar') out.push(...await page.evaluate(boxFaults, [at, '[data-window]']));
      out.push(...await page.evaluate(lowContrast, [at, '[data-window]']));
    }
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__sweep.closeWindow());
  }
  return out;
}

// The hidden features (features.ts): their commands are in the chrome, its menus and the
// search with every flag on, and nowhere with the defaults. Contexts that show them all:
// text selected, and a text box for the Shape Format tab's.
async function featurePass(page, on) {
  await page.evaluate((on) => localStorage.setItem('edentext-features', on ? 'all' : ''), on);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
  await install(page);
  await page.evaluate(() => window.__sweep.build());
  const a = await page.evaluate(() => window.__sweep.inventory('text'));
  const b = await page.evaluate(() => window.__sweep.inventory('textBox', ['shapeFormat']));
  const ids = new Set([...a.ids, ...b.ids]);
  const words = [...a.words, ...b.words];
  const out = [];
  for (const [feature, id, label] of await page.evaluate(() => window.__sweep.hidden())) {
    const control = [...ids].some((x) => x === id || x.startsWith(`${id}-`));
    // The search lists contextual commands only on their tab: asked with the text box selected.
    const found = await page.evaluate((id) => window.__sweep.finds(id), id);
    // A menu entry by its words: the label, maybe with a shortcut after it.
    const named = words.find((w) => w === label || w.startsWith(`${label} `));
    // On, the search is the one place every command shows (some sit in a dialog or a submenu).
    if (on ? !found : control || found || named) out.push(`${feature}:${id}${control ? ' control' : ''}${found ? ' search' : ''}${named ? ` menu "${named}"` : ''}`);
  }
  return out;
}

// The page side: the start document, the contexts, an action and the way back.
export function install(page) {
  return page.evaluate(async (skip) => {
    const SKIP = new Set(skip);
    // A mode no undo reaches: the view and the zoom.
    const RESTORE = { 'view-web': 'view-print', 'view-draft': 'view-print', 'view-outline': 'view-print',
      zoomIn: 'zoomReset', zoomOut: 'zoomReset', zoomPageWidth: 'zoomReset', zoomWholePage: 'zoomReset' };
    const { RIBBON_COMMANDS, CONTEXTUAL } = await import('/src/lib/components/ribbon/commands.ts');
    const { t } = await import('/src/lib/i18n/i18n.svelte.ts');
    const { FEATURE_COMMANDS } = await import('/src/lib/features.ts');
    const { closeGroup } = await import('/src/lib/editor/undo.ts');
    const body = () => document.querySelector('.tiptap-host .tiptap').editor;
    const active = () => document.querySelector('.hf-active .tiptap')?.editor ?? body();
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const tasks = async () => { for (let i = 0; i < 2; i++) await new Promise((r) => setTimeout(r)); };
    const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const usable = (el) => el?.isConnected && !el.disabled && shown(el) && !el.closest('fieldset[disabled]');
    const label = (el) => (el.dataset.cmd || el.closest('[data-cmd]')?.dataset.cmd || el.getAttribute('aria-label') || el.title || el.textContent).trim().slice(0, 40);
    const field = (el) => el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(el.type));
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z8DAwMAAAAwAAX+7vSkAAAAASUVORK5CYII=';
    const tabButton = (tab) => document.querySelector(`.ribbon-tab[data-tab="${tab}"]`);
    // A clipboard read answers when the engine likes (Firefox a while later): an action
    // waits for the reads it started, so its paste lands before the undo check.
    const reads = new Set();
    for (const name of ['read', 'readText']) {
      const own = navigator.clipboard?.[name]?.bind(navigator.clipboard);
      if (own) navigator.clipboard[name] = (...a) => { const p = own(...a); const done = p.then(tasks, tasks); reads.add(done); done.then(() => reads.delete(done)); return p; };
    }
    const S = window.__sweep = {
      build() {
        const ed = body();
        ed.commands.setContent('<p>Alpha beta gamma</p><p></p><ul><li><p>Item one</p></li></ul><p>Tail</p>');
        ed.chain().setTextSelection(ed.state.doc.content.size - 1).insertTable({ rows: 2, cols: 2 }).run();
        ed.chain().setTextSelection(ed.state.doc.content.size - 1).setImage({ src: PNG, width: 40, height: 40 }).run();
        ed.chain().setTextSelection(ed.state.doc.content.size - 1).insertTextBox().run();
        ed.chain().setTextSelection(6).insertNote('footnote').insertContent('Note text').run();
        let tail = 0;
        ed.state.doc.descendants((n, p) => { if (n.isText && n.text === 'Tail') tail = p + 4; });
        ed.chain().setTextSelection(tail).insertContentControl('checkbox').setTableOfContents().run();
      },
      // Puts the selection where the context wants it, the tab walked shown again; false
      // when the context is not there.
      async enter(ctx, tab) {
        S.closeAll();
        document.querySelector('.focus-exit')?.click();
        if (ctx !== 'header') document.querySelector('.hf-bar-done')?.click();
        const ed = body();
        const find = (test) => { let at = -1; ed.state.doc.descendants((n, p) => { if (at < 0 && test(n)) at = p; return at < 0; }); return at; };
        let ok = true;
        if (ctx === 'text') ok = ed.commands.setTextSelection({ from: 1, to: 11 });
        else if (ctx === 'empty') ok = ed.commands.setTextSelection(find((n) => n.type.name === 'paragraph' && !n.content.size) + 1);
        else if (ctx === 'cell') ok = ed.commands.setTextSelection(find((n) => n.type.name === 'tableCell' || n.type.name === 'tableHeader') + 2);
        else if (ctx === 'list') ok = ed.commands.setTextSelection(find((n) => n.type.name === 'listItem') + 3);
        else if (ctx === 'note') ok = ed.commands.setTextSelection(find((n) => n.type.name === 'note') + 2);
        else if (ctx === 'picture') ok = ed.commands.setNodeSelection(find((n) => n.type.name === 'image'));
        else if (ctx === 'textBox') ok = ed.commands.setNodeSelection(find((n) => n.type.name === 'textBox'));
        else if (ctx === 'header' && !document.querySelector('.hf-active .tiptap')) {
          ed.commands.setTextSelection(1);
          tabButton('insert')?.click();
          await frames();
          document.querySelector('.ribbon [data-cmd="header"]')?.click();
          await frames();
          ok = !!document.querySelector('.hf-active .tiptap');
        }
        // Tiptap focuses a frame later: waited for, or in WebKit it takes the keys from the
        // window the next control opens.
        if (ctx !== 'header') { ed.commands.focus(); await new Promise((r) => requestAnimationFrame(r)); }
        if (tab && tabButton(tab) && !tabButton(tab).classList.contains('active')) { tabButton(tab).click(); await frames(); }
        return ok;
      },
      // Shows a tab and marks its controls; returns how many.
      async mark(tab) {
        tabButton(tab)?.click();
        await frames();
        document.querySelectorAll('[data-sweep]').forEach((e) => e.removeAttribute('data-sweep'));
        const scope = tab === 'floating' ? ':is(.image-toolbar, .tb-toolbar)' : '.ribbon-body';
        const els = [...document.querySelectorAll(`${scope} :is(button, input, select)`)].filter(shown);
        els.forEach((e, i) => { e.dataset.sweep = String(i); });
        return els.length;
      },
      overlays() {
        const out = [];
        for (const el of document.querySelectorAll('dialog[open], :popover-open, [role="menu"], [role="listbox"], .ribbon-menu, .cm-menu')) {
          if (shown(el) && !el.closest('.paper')) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].find((c) => !c.startsWith('svelte-')) ?? ''}`);
        }
        return out;
      },
      lost: () => !document.activeElement || document.activeElement === document.body,
      closeAll() {
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
        document.querySelectorAll(':popover-open').forEach((p) => p.hidePopover?.());
        if (S.overlays().length) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      },
      // Runs `act` from the context's state; returns what it opened, or else the fault of
      // the way back at once, which saves a round trip for most controls.
      async run(name, ctx, tab, act) {
        S.ed = active();
        // Its own undo step: an edit landing late (a clipboard read) joins no earlier one.
        { const tr = S.ed.state.tr; closeGroup(tr); S.ed.view.dispatch(tr); }
        S.before = JSON.stringify(S.ed.getJSON());
        S.ctx = [ctx, tab];
        const pressed = act.el ? [act.el, act.el.getAttribute('aria-pressed')] : null;
        await act();
        await tasks();
        while (reads.size) await Promise.all(reads);
        S.undoToggle = pressed;
        const changed = JSON.stringify(S.ed.getJSON()) !== S.before;
        if (S.overlays().length) return { name, opened: true, changed };
        return { name, changed, fault: await S.restore() };
      },
      async control(i, ctx, tab) {
        // A context entered again (a zone reopened) draws the tab anew.
        if (!document.querySelector(`[data-sweep="${i}"]`)?.isConnected) await S.mark(tab);
        const el = document.querySelector(`[data-sweep="${i}"]`);
        if (!usable(el) || SKIP.has(el.dataset.cmd ?? '') || el.type === 'file') return { skip: true };
        // Pressed as the mouse does: focused first, as in Chromium, unless the control keeps
        // that off, and with a click that counts.
        const act = async () => {
          if (field(el)) return el.focus();
          el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
          if (el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1 }))) el.focus();
          el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
          const kept = () => document.activeElement === el && el.getAttribute('aria-expanded') !== 'true' && !S.overlays().length;
          for (let i = 0; i < 20 && kept(); i++) await new Promise((r) => setTimeout(r, i));
          act.kept = kept();
        };
        act.el = el;
        const r = await S.run(label(el), ctx, tab, act);
        return act.kept ? { ...r, fault: [r.fault, 'the click leaves the keys on the button'].filter(Boolean).join('; ') } : r;
      },
      // An entry of the menu floating control i opens: n < 0 counts them. A field is given
      // another value (a number one more, the next choice), which must reach the document.
      async menuEntry(i, n, ctx) {
        if (!document.querySelector(`[data-sweep="${i}"]`)?.isConnected) await S.mark('floating');
        const ctl = document.querySelector(`[data-sweep="${i}"]`);
        if (!usable(ctl) || !ctl.matches('[aria-haspopup]')) return n < 0 ? 0 : { skip: true };
        const open = () => [...document.querySelectorAll('.island-menu')].find(shown);
        if (!open()) { ctl.click(); await tasks(); }
        const items = [...(open()?.querySelectorAll('button, input, select') ?? [])].filter(usable);
        if (n < 0) { S.closeAll(); await tasks(); return items.length; }
        const el = items[n];
        if (!el || SKIP.has(el.dataset.cmd ?? '') || el.type === 'file') { S.closeAll(); return { skip: true }; }
        const name = `${label(ctl)} › ${(el.closest('label')?.textContent || label(el)).trim().slice(0, 30)}`;
        if (!field(el)) return S.run(name, ctx, 'floating', async () => el.click());
        const act = async () => {
          if (el instanceof HTMLSelectElement) el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
          else el.value = /^-?[\d.,]*$/.test(el.value) ? String((parseFloat(el.value.replace(',', '.')) || 0) + 1) : `${el.value}1`;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          await tasks();
          // The frame stays selected, so its toolbar takes the next field.
          act.lost = !body().state.selection.node;
        };
        const r = await S.run(name, ctx, 'floating', act);
        const fault = [r.fault, act.lost && 'the frame loses its selection'].filter(Boolean).join('; ');
        return { ...r, ...(fault ? { fault } : {}), field: true, name: `${r.name} (${JSON.stringify(el.value)})` };
      },
      // The search entries to run here: those reached through a menu, on a tab shown now.
      entries(all) {
        const shownTabs = [...document.querySelectorAll('.ribbon-tab')].map((e) => e.dataset.tab);
        return RIBBON_COMMANDS.filter((c) => c.via && !SKIP.has(c.id) && [c.tab].flat().some((x) => (x === null || !CONTEXTUAL.includes(x) ? all : shownTabs.includes(x))))
          .map((c) => c.id);
      },
      async search(id, ctx) {
        const cmd = RIBBON_COMMANDS.find((c) => c.id === id);
        const input = document.querySelector('.cmd-search input');
        input.focus();
        input.value = cmd.label(t());
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await frames();
        const row = document.getElementById(`cmd-search-${id}`);
        if (!row) {
          S.closeAll();
          // A command its feature hides, or one the search does not list for its own name.
          return document.querySelector(`.ribbon [data-cmd="${CSS.escape(id)}"]`) || [cmd.tab].flat()[0] === null
            ? { name: id, fault: 'the search does not list it under its own label' } : { skip: true };
        }
        const act = async () => { row.click(); await frames(); await frames(); };
        return S.run(id, ctx, null, act);
      },
      // The context menu at the selection: n < 0 counts its entries, else runs entry n.
      async contextMenu(ctx, n) {
        const ed = active();
        const { from } = ed.state.selection;
        // The caret in view first: an action before (a paste) may have scrolled it away.
        ed.commands.scrollIntoView();
        await frames();
        const at = ed.view.coordsAtPos(from);
        const target = ed.view.nodeDOM(from) instanceof Element ? ed.view.nodeDOM(from) : document.elementFromPoint(at.left + 1, at.top + 2);
        if (!target) throw new Error(`${ctx}: nothing under the caret at ${Math.round(at.left)},${Math.round(at.top)} (${innerWidth}x${innerHeight})`);
        target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.left + 1, clientY: at.top + 2, button: 2 }));
        await frames();
        const items = [...document.querySelectorAll('.cm-menu button')].filter(usable);
        if (n < 0) { S.closeAll(); await frames(); return items.length; }
        const el = items[n];
        if (!el || el.getAttribute('aria-haspopup') || SKIP.has(el.dataset.cmd ?? '')) { S.closeAll(); return { skip: true }; }
        // The entry's own words: it runs from the menu just opened.
        return S.run(el.textContent.trim().slice(0, 40), ctx, null, async () => el.click());
      },
      // Every command id the chrome shows here, menus opened, with the context menu's and
      // the File menu's words: what a hidden feature must be absent from.
      async inventory(ctx, tabs) {
        await S.enter(ctx);
        const ids = new Set(), words = new Set();
        const take = () => {
          document.querySelectorAll('[data-cmd]').forEach((e) => { if (shown(e) || e.classList.contains('rb-cmd')) ids.add(e.dataset.cmd); });
          document.querySelectorAll(':is(.ribbon-menu, .cm-menu, [role="menu"]) :is(button, [role^="menuitem"])').forEach((m) => shown(m) && words.add(m.textContent.replace(/\s+/g, ' ').trim()));
        };
        document.querySelector('.ribbon-tab-file')?.click();
        await tasks();
        take();
        S.closeAll();
        for (const tab of tabs ?? [...document.querySelectorAll('.ribbon-tab')].map((e) => e.dataset.tab)) {
          if (!tabButton(tab)) continue;
          await S.mark(tab);
          take();
          for (const el of [...document.querySelectorAll('.ribbon-body [aria-haspopup]')].filter(usable)) {
            el.click();
            await tasks();
            take();
            S.closeAll();
            await tasks();
          }
        }
        const { from } = body().state.selection;
        const at = body().view.coordsAtPos(from);
        document.elementFromPoint(at.left + 1, at.top + 2)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.left + 1, clientY: at.top + 2, button: 2 }));
        await frames();
        take();
        S.closeAll();
        return { ids: [...ids], words: [...words] };
      },
      // Runs a command as the search does: its tab or the File menu, its menu, its control;
      // a `direct` one as its key does.
      async runCmd(id) {
        const cmd = RIBBON_COMMANDS.find((c) => c.id === id);
        if (cmd.direct) {
          window.dispatchEvent(new CustomEvent('odf-run-shortcut', { detail: id }));
          return tasks();
        }
        const tab = [cmd.tab].flat().find((x) => x === null || tabButton(x));
        if (tab === null) document.querySelector('.ribbon-tab-file').click();
        else tabButton(tab)?.click();
        await tasks();
        for (const x of [cmd.via, id].filter(Boolean)) {
          const el = document.querySelector(`:is(.ribbon, dialog[open]) [data-cmd="${CSS.escape(x)}"]`);
          (el?.matches('button') ? el : el?.querySelector('button'))?.click();
          await tasks();
        }
      },
      // Opens one of WINDOWS, marks it `data-window` and returns how many tabs or sections it
      // shows (0: one page), -1 when nothing opened.
      async openWindow(w) {
        const ctx = { tableProperties: 'cell', caption: 'picture', altText: 'picture', positionMenu: 'textBox' }[w] ?? 'text';
        await S.enter(ctx);
        await frames();
        const ed = body();
        const before = new Set(S.windows());
        if (w === 'character') window.dispatchEvent(new Event('odf-open-character-dialog'));
        else if (w === 'paragraph') window.dispatchEvent(new Event('odf-open-paragraph-dialog'));
        else if (w === 'zoneBar') await S.enter('header');
        else if (w === 'styleManager') {
          // The gallery menu's foot opens the paragraph styles: tab stops and font features.
          tabButton('home')?.click();
          await frames();
          document.querySelector('.ribbon .gallery-more')?.click();
          await frames();
          document.querySelector('.ribbon .rb-menu-foot')?.click();
          await tasks();
        }
        else if (w === 'settings') document.querySelector(`.qa-btn[title="${t().settings.title}"]`)?.click();
        else if (w === 'formControl') {
          let at = -1;
          ed.state.doc.descendants((n, p) => { if (at < 0 && n.type.name === 'contentControl') at = p; });
          window.dispatchEvent(new CustomEvent('odf-form-control-dialog', { detail: { pos: at } }));
        } else if (w === 'pdfOptions') {
          // Export with PDF chosen goes on to the PDF options.
          await S.runCmd(w);
          document.querySelector('dialog[open] [data-export]')?.click();
          await tasks();
        } else await S.runCmd(w);
        await frames();
        const win = S.windows().find((e) => !before.has(e));
        if (!win) return -1;
        win.dataset.window = '';
        return win.querySelectorAll('[role="tablist"] button, [role="tab"], .nav-item').length;
      },
      subPage(i) {
        const el = document.querySelectorAll('[data-window] :is([role="tablist"] button, [role="tab"], .nav-item)')[i];
        el?.click();
        return tasks();
      },
      windows: () => [...document.querySelectorAll('dialog[open], [popover]:popover-open, .ribbon-menu, aside, .hf-bar, [class*="-pane"]')]
        .filter((e) => shown(e) && (!e.matches('[class*="-pane"]') || [...e.classList].some((c) => c.endsWith('-pane')))),
      async closeWindow() {
        document.querySelector('[data-window]')?.removeAttribute('data-window');
        S.closeAll();
        await tasks();
      },
      // The search's hits for a command's own label.
      async finds(id) {
        const cmd = RIBBON_COMMANDS.find((c) => c.id === id);
        const input = document.querySelector('.cmd-search input');
        input.focus();
        input.value = cmd.label(t());
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await tasks();
        const hit = !!document.getElementById(`cmd-search-${id}`);
        S.closeAll();
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return hit;
      },
      hidden: () => Object.entries(FEATURE_COMMANDS).flatMap(([f, ids]) => ids.map((id) => [f, id, RIBBON_COMMANDS.find((c) => c.id === id)?.label(t()) ?? id])),
      // Back to the state before the action: toggles off again, the view and zoom reset,
      // the document undone to what it was, the context's selection back.
      async restore() {
        // The keys come back a task after a window's close event, itself a task late.
        await tasks();
        const [el, was] = S.undoToggle ?? [];
        if (el?.isConnected && el.getAttribute('aria-pressed') !== was) { el.click(); await frames(); }
        const back = RESTORE[el?.dataset?.cmd];
        if (back) { document.querySelector(`.ribbon [data-cmd="${back}"]`)?.click(); await frames(); }
        let ed = S.ed;
        const faults = [];
        // A zone closed by its action left its edit on the body's stack (Remove Header).
        if (ed.isDestroyed) {
          body().commands.undo();
          await S.enter(...S.ctx);
          ed = active();
        }
        try { ed.state.doc.check(); } catch (e) { faults.push(`schema: ${e.message}`); }
        let n = 0;
        while (JSON.stringify(ed.getJSON()) !== S.before && n < 8 && ed.can().undo()) { ed.commands.undo(); n++; }
        if (JSON.stringify(ed.getJSON()) !== S.before) faults.push(`undo (${n} steps) does not restore the document`);
        await S.enter(...S.ctx);
        return faults.join('; ');
      },
    };
  }, SKIP);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const only = process.argv[2] ? new RegExp(`^(?:${process.argv[2]})$`) : null;
  await sweepChrome({ port: +(process.env.DOM_PORT ?? 4185) + 1, check, only });
  process.exit(failures.length ? 1 : 0);
}
