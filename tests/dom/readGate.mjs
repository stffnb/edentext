// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The ribbon under Restrict Editing (read only), as a reader's tab sees it (RibbonGroup's gate
// is the same for both): on every tab, the contextual ones of a table, a picture and a text box
// too, each control in a closed gate is disabled, greys as a disabled ribbon button does (the
// pickers' triggers and captions too), and a click on it opens nothing and changes nothing.
// The gates that read stay open. Dark and light theme.
// Then the other ways to an edit (ruler, keys, double-click, cards, context menu) under every
// mode: nothing changes, nothing is offered that would be refused, and the status bar says why.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/readGate.mjs [routes]`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, devServer, openApp } from '../browser.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// Every visible control and picker caption in a ribbon gate, with its greying.
const controls = () => {
  const opacity = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
  const ref = document.querySelector('fieldset.ribbon-group:disabled .rb:disabled');
  return [...document.querySelectorAll('#ribbon-panel fieldset.ribbon-group')].flatMap((gate) =>
    [...gate.querySelectorAll('button, input, select, textarea, .rb-caption')].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest('[popover], .ribbon-menu')) return [];
      return [{
        group: gate.querySelector('.ribbon-group-label')?.textContent.trim(), closed: gate.disabled,
        name: el.closest('[data-cmd]')?.dataset.cmd ?? el.className.split(' ')[0] ?? el.tagName,
        control: !el.matches('.rb-caption'), inert: el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true',
        opacity: opacity(el), ref: ref ? opacity(ref) : null, x: r.x + r.width / 2, y: r.y + r.height / 2,
      }];
    }));
};

export async function readGate(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'read gate: ');
  const doc = () => page.evaluate(() => JSON.stringify(document.querySelector('.tiptap-host .tiptap').editor.getJSON()));
  const opened = () => page.evaluate(() => [...document.querySelectorAll('dialog[open], [role=menu], [role=dialog], .table-dropdown, :popover-open')]
    .filter((e) => e.getBoundingClientRect().width > 0).length);
  try {
    for (const theme of ['dark', 'light']) {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await page.evaluate((th) => {
        localStorage.clear();
        localStorage.setItem('edentext-theme', th);
        localStorage.setItem('edentext-ai', JSON.stringify({ enabled: false }));
      }, theme);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
      await page.evaluate((png) => {
        const ed = document.querySelector('.tiptap-host .tiptap').editor;
        ed.commands.setContent('<p>Hello world</p><p>Second</p>');
        const end = () => ed.chain().setTextSelection(ed.state.doc.content.size - 1);
        end().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run();
        end().insertContent({ type: 'image', attrs: { src: png, width: 40, height: 40 } }).run();
        end().insertTextBox().run();
        ed.commands.setTextSelection(1);
      }, PNG);
      await page.click('.ribbon-tab[data-tab="review"]');
      await page.click('[data-cmd="restrictEditing"]');
      await page.check('dialog[open] input[name="restrict-kind"][value="readOnly"]');
      await page.click('dialog[open] button[type="submit"]');
      await page.waitForFunction(() => document.querySelector('#ribbon-panel fieldset.read-gate:disabled'), null, { timeout: 5000 });
      const d0 = await doc();
      const seen = new Set(), faults = [];
      let closed = 0, open = 0, ref = null;
      for (const [ctx, node] of [['body', null], ['table', 'table'], ['picture', 'image'], ['text box', 'textBox']]) {
        const select = () => page.evaluate((name) => {
          const ed = document.querySelector('.tiptap-host .tiptap').editor;
          let pos = -1;
          if (name) ed.state.doc.descendants((n, p) => { if (pos < 0 && n.type.name === name) pos = p; });
          if (name === 'image') ed.commands.setNodeSelection(pos); else ed.commands.setTextSelection(name ? pos + (name === 'table' ? 4 : 2) : 1);
        }, node);
        await select();
        await page.waitForTimeout(200);
        const tabs = await page.$$eval('.ribbon-tab[data-tab]', (b) => b.map((x) => x.dataset.tab));
        for (const tab of tabs) {
          if (seen.has(tab)) continue;
          seen.add(tab);
          // A contextual tab is there only while its object is selected: selected again, as a
          // click on the tab before it can have moved the selection off it.
          if (!(await page.$(`.ribbon-tab[data-tab="${tab}"]`))) { await select(); await page.waitForSelector(`.ribbon-tab[data-tab="${tab}"]`, { timeout: 5000 }); }
          await page.click(`.ribbon-tab[data-tab="${tab}"]`);
          await page.waitForTimeout(100);
          const found = await page.evaluate(controls);
          ref ??= found.find((c) => c.ref !== null)?.ref ?? null;
          for (const c of found) {
            const where = `${theme} ${tab} ▸ ${c.group} ▸ ${c.name}`;
            if (!c.closed) { open++; continue; }
            closed++;
            if (c.control && !c.inert) faults.push(`${where}: not disabled`);
            // A disabled button is 0.4; the ribbon's fields grey to 0.5 of their own.
            if (ref === null || c.opacity > Math.max(ref, 0.5) + 0.01) faults.push(`${where}: not greyed (opacity ${c.opacity.toFixed(2)}, a disabled button ${ref?.toFixed(2)})`);
            // The click must land on this tab: a contextual one goes when its object loses the
            // selection (WebKit, after a click or Escape), and the ribbon falls back to Home.
            if ((await page.getAttribute(`.ribbon-tab[data-tab="${tab}"]`, 'aria-selected').catch(() => null)) !== 'true') {
              await select();
              await page.click(`.ribbon-tab[data-tab="${tab}"]`);
              await page.waitForTimeout(100);
            }
            const n0 = await opened();
            await page.mouse.click(c.x, c.y);
            await page.waitForTimeout(60);
            if ((await opened()) > n0) faults.push(`${where}: a click opened something (${await page.evaluate(() => `tab ${document.querySelector('.ribbon-tab[aria-selected="true"]')?.dataset.tab}, ${[...document.querySelectorAll('dialog[open], [role=menu], [role=dialog], .table-dropdown, :popover-open')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => `${e.tagName}.${e.className}`.slice(0, 60)).join(' + ')}`)})`);
            if ((await doc()) !== d0) faults.push(`${where}: a click changed the document`);
            await page.keyboard.press('Escape');
          }
        }
      }
      for (const ctx of ['tableDesign', 'tableLayout', 'pictureFormat', 'shapeFormat']) if (!seen.has(ctx)) faults.push(`${theme}: the ${ctx} tab never showed`);
      check(!faults.length && closed > 150 && open > 20,
        `read only, ${theme}: ${closed} controls in closed ribbon gates are disabled, grey and inert, ${open} in reading gates stay open${faults.length ? ` — ${faults.slice(0, 8).join('; ')}` : ''}`);
    }
  } finally {
    await page.close();
  }
}

const COMMENTED = { type: 'doc', content: [{ type: 'paragraph', content: [
  { type: 'text', text: 'Hello ' },
  { type: 'text', text: 'noted', marks: [{ type: 'comment', attrs: { id: 'c1', author: 'Ann', date: '2026-01-01T00:00:00Z', text: 'why', resolved: false, replies: [] } }] },
  { type: 'text', text: ' and ' },
  { type: 'text', text: 'added', marks: [{ type: 'insertion', attrs: { id: 'r1', author: 'Ben', date: '2026-01-01T00:00:00Z' } }] },
  { type: 'text', text: ' ' }, { type: 'variableField', attrs: { name: 'Client', text: 'Acme' } }] }] };

export async function restrictedRoutes(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'restricted routes: ');
  const ready = () => page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 60_000 });
  const state = () => page.evaluate(() => JSON.stringify([document.querySelector('.tiptap-host .tiptap').editor.getJSON(), localStorage.getItem('edentext-page-margins')]));
  const windows = () => page.evaluate(() => [...document.querySelectorAll('dialog[open], [role=dialog]:popover-open')].map((e) => e.getAttribute('aria-label') ?? e.textContent.trim().slice(0, 30)));
  const said = () => page.waitForSelector('[data-hint="reading"]', { timeout: 1500 }).then(() => true, () => false);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-ruler', 'true'); localStorage.setItem('edentext-doc-properties', JSON.stringify({ variables: [{ name: 'Client', value: 'Acme' }] })); });
    await page.reload({ waitUntil: 'load' });
    await ready();
    await page.evaluate((json) => document.querySelector('.tiptap-host .tiptap').editor.commands.setContent(json), COMMENTED);
    // WebKit alone goes back on it; the ribbon's buttons keep the focus after a press.
    await page.evaluate(() => { history.pushState(null, '', '#here'); document.querySelector('.ribbon-body button:not(:disabled)').focus(); });
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(400);
    check(page.url().endsWith('#here'), 'Backspace on a button stays in the document');
    for (const mode of ['comments', 'forms', 'readOnly']) {
      await page.waitForTimeout(1200);
      await page.evaluate((m) => localStorage.setItem('edentext-edit-restriction', JSON.stringify({ mode: m })), mode);
      await page.reload({ waitUntil: 'load' });
      await ready();
      await page.waitForSelector('.page-margin', { timeout: 10_000 });
      const was = await state(), faults = [];
      for (const [sel, key] of [['.page-margin', 'ArrowRight'], ['.handle', 'ArrowDown']]) {
        await page.focus(sel).catch(() => {});
        await page.keyboard.press(key);
      }
      await page.waitForTimeout(700);
      if ((await state()) !== was) faults.push('the rulers moved a margin');
      for (const [name, act] of [
        ['Ctrl+K', () => page.keyboard.press('ControlOrMeta+k')],
        ['a letter', () => page.keyboard.type('x')],
        ['a double-click on a field', () => page.dblclick('.tiptap-host .tiptap [data-variable-field]', { force: true })],
      ]) {
        await page.waitForSelector('[data-hint="reading"]', { state: 'detached', timeout: 6000 });
        await page.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; ed.commands.focus(); ed.commands.setTextSelection(2); });
        await act();
        // An uneditable view hands no key or double-click on, forms no press outside a control.
        if ((mode === 'comments' || name === 'a letter') && !(await said())) faults.push(`${name}: nothing says why`);
        if ((await windows()).length) faults.push(`${name} opened ${await windows()}`);
        if ((await state()) !== was) faults.push(`${name} changed the document`);
        await page.keyboard.press('Escape');
      }
      const card = (text) => page.evaluate((w) => [...document.querySelectorAll('button')].some((b) => b.getClientRects().length && b.closest('.actions, .head') && (b.getAttribute('aria-label') ?? b.textContent.trim()) === w), text);
      for (const [button, want] of [['Accept', false], ['Resolve', mode === 'comments'], ['Reply', mode === 'comments']]) {
        if ((await card(button)) !== want) faults.push(`a card ${want ? 'lacks' : 'offers'} ${button}`);
      }
      await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.setTextSelection({ from: 8, to: 11 }));
      await page.click('.tiptap-host .tiptap .pm-comment', { button: 'right' });
      const offered = await page.$$eval('.cm-menu > [role^="menuitem"]:not(:disabled):not([aria-haspopup])', (b) => b.map((x) => x.textContent.trim()));
      if (offered.some((x) => /^(Cut|Paste|Link|Paragraph|Clear)/.test(x)) || offered.some((x) => /comment/i.test(x)) !== (mode === 'comments')) faults.push(`the context menu offers ${offered.join(', ')}`);
      await page.keyboard.press('Escape');
      check(!faults.length, `restricted to ${mode}: rulers, keys, double-click, cards and context menu change and offer nothing${faults.length ? ` — ${faults.join('; ')}` : ''}`);
    }
  } finally {
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185) + 2;
  const server = await devServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    if (process.argv[2] !== 'routes') await readGate(browser, port, check, pageErrors);
    await restrictedRoutes(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
