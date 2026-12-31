// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Every window, pane and menu at a small phone's two sizes: inside the screen, and each of
// its controls on the screen or a scroll away. Opened as chrome.mjs's sweep opens them.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, devServer, openApp } from '../browser.mjs';
import { install, WINDOWS } from './chrome.mjs';
import { ready } from './phone.mjs';

const SIZES = [[360, 640], [640, 360]];
const CONTEXTS = { text: ['home', 'insert', 'layout', 'references', 'review', 'view'], cell: ['tableDesign', 'tableLayout'], picture: ['pictureFormat', 'floating'], textBox: ['shapeFormat', 'floating'] };

// In the page: what of the open overlays the screen does not show and no scroll brings.
function unreachable() {
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const name = (el) => `${el.tagName.toLowerCase()}${[...el.classList].filter((c) => !c.startsWith('s-') && !c.startsWith('svelte-')).slice(0, 2).map((c) => `.${c}`).join('')}`;
  const W = innerWidth, H = innerHeight, out = [];
  const roots = [...document.querySelectorAll('dialog[open], :popover-open, [role="menu"], [role="listbox"], .ribbon-menu, .cm-menu, [data-window]')].filter((e) => shown(e) && !e.closest('.paper'));
  for (const root of roots.filter((r) => !roots.some((o) => o !== r && o.contains(r) && r.getBoundingClientRect().height <= o.getBoundingClientRect().height))) {
    const scrolls = (e) => /auto|scroll/.test(getComputedStyle(e).overflowY + getComputedStyle(e).overflowX);
    for (const el of root.querySelectorAll('button, input, select, textarea, a[href], [role="menuitem"], [role="option"], [role="tab"]')) {
      if (el.disabled || !shown(el) || getComputedStyle(el).pointerEvents === 'none' || el.matches('input[type="file"], [aria-hidden="true"], [aria-hidden="true"] *')) continue;
      // Only a scroller a finger can move counts: any other box is put back as it was.
      const fixed = [];
      for (let e = el.parentElement; e; e = e.parentElement) if (!scrolls(e) && e !== document.documentElement) fixed.push([e, e.scrollTop, e.scrollLeft]);
      el.scrollIntoView({ block: 'center', inline: 'center' });
      fixed.forEach(([e, t, l]) => { if (e.scrollTop !== t) e.scrollTop = t; if (e.scrollLeft !== l) e.scrollLeft = l; });
      const r = (el.matches('input[type="checkbox"], input[type="radio"]') && el.closest('label') || el).getBoundingClientRect();
      const x = (Math.max(0, r.left) + Math.min(W, r.right)) / 2, y = (Math.max(0, r.top) + Math.min(H, r.bottom)) / 2;
      const inside = r.right > 4 && r.left < W - 4 && r.bottom > 4 && r.top < H - 4;
      const hit = inside ? document.elementFromPoint(x, y) : null;
      const held = hit && (el.contains(hit) || hit.contains(el) && root.contains(hit) || hit.closest('label')?.contains(el) || hit.closest('.rb-submenu') && !el.closest('.rb-submenu')); // an open submenu lies over its menu's rows
      if (!held || r.top < -4 && r.height < H || r.bottom > H + 4 && r.height < H) out.push(`${name(root)} ${name(el)} "${(el.dataset.cmd ?? el.title ?? '').slice(0, 24) || el.textContent.trim().slice(0, 24)}" ${[r.left, r.top, r.right, r.bottom].map(Math.round)}${hit ? ` under ${name(hit)}` : ''}`);
    }
  }
  return out;
}

// Windows and tools with a field to type in: it stays above a keyboard that takes 300 px, in
// Android's way (a shorter window) and iOS's (a shorter visual viewport).
const FIELDS = 'input:not([type=checkbox], [type=radio], [type=range], [type=file]), textarea, [contenteditable=true]';
const TYPED = ['link', 'margins', 'pageSize', 'tableProperties', 'docProperties', 'styleManager', 'paragraph', 'noteOptions', 'printPreview', 'pageDecor', 'mailMergeLabels'];
const TOOLS = [['home', 'find'], ['insert', 'table'], ['insert', 'symbol'], ['review', 'newComment'], ['view', 'navigator'], ['insert', 'textLibrary']];
// A window just closed takes its history entry back (backButton.svelte.ts); a reload meanwhile is aborted.
async function reload(page) {
  await page.waitForTimeout(250);
  await page.reload({ waitUntil: 'load' });
}

async function overKeyboard(page, [width, height]) {
  const out = [];
  let seen = 0;
  const fields = async (where) => {
    await page.waitForTimeout(400);
    const n = await page.evaluate((q) => { window.__fields = [...document.querySelectorAll(q)].filter((f) => f.getClientRects().length && getComputedStyle(f).visibility !== 'hidden' && !f.disabled && !f.readOnly && !f.closest('.paper') && f.closest('dialog, [popover], [role=dialog], [role=menu], [data-window], aside, .ribbon-menu, .comment-composer, [class*=pane], [class*=picker]')); return window.__fields.length; }, FIELDS);
    if (!n) out.push(`${where}: no field`);
    for (const i of new Set([0, n - 1])) for (const ios of n ? [false, true] : []) {
      seen++;
      await page.evaluate((i) => window.__fields[i].focus(), i);
      if (ios) await page.evaluate(() => window.__keyboard(300)); else await page.setViewportSize({ width, height: height - 300 });
      await page.waitForTimeout(250);
      const place = () => page.evaluate((i) => {
        const f = window.__fields[i], r = f.getBoundingClientRect(), H = visualViewport.height;
        const hit = document.elementFromPoint((Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, (Math.max(0, r.top) + Math.min(H, r.bottom)) / 2);
        return document.activeElement === f && r.top >= -1 && r.bottom <= H + 1 && r.left >= 0 && !!hit && (f.contains(hit) || hit.contains(f)) ? '' : [r.left, r.top, r.bottom, H].map(Math.round).join('/');
      }, i);
      // The window follows the keyboard late on a busy machine.
      let at = await place();
      for (let n = 0; at && n < 20; n++) { await page.waitForTimeout(100); at = await place(); }
      if (at) out.push(`${where} ${ios ? 'iOS' : 'Android'} field ${i + 1}/${n} at ${at}`);
      if (ios) await page.evaluate(() => window.__keyboard(0)); else await page.setViewportSize({ width, height });
      await page.waitForTimeout(100);
    }
  };
  for (const w of TYPED) {
    if (await page.evaluate((w) => window.__sweep.openWindow(w), w).catch(() => -1) < 0 && !await page.waitForSelector('dialog[open]', { timeout: 5000 }).catch(() => null)) { out.push(`${w}: not opened`); continue; }
    await fields(w);
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.__sweep.closeWindow(); window.__sweep.closeAll(); });
  }
  for (const [tab, cmd] of TOOLS) {
    await reload(page);
    await ready(page);
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().insertContent('some words').selectAll().run());
    await page.locator(`.ribbon-tab[data-tab="${tab}"]`).first().tap();
    await page.locator(`[data-cmd="${cmd}"]`).first().evaluate((e) => (e.matches('button') ? e : e.querySelector('button') ?? e).click());
    await fields(cmd);
  }
  return [seen, out];
}

export async function phoneScreens(browser, port, check, pageErrors) {
  const server = await devServer(port);
  try {
    for (const [width, height] of SIZES) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: browser.browserType().name() !== 'firefox', deviceScaleFactor: 1, locale: 'en-US', serviceWorkers: 'block' });
      await context.addInitScript(() => { window.__keyboard = (px) => { Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => innerHeight - px }); visualViewport.dispatchEvent(new Event('resize')); }; });
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      collectErrors(page, pageErrors, 'phone screens: ');
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await page.waitForSelector('.tiptap-host .tiptap', { timeout: 60_000 });
      await install(page);
      await page.evaluate(() => window.__sweep.build());
      const found = new Map(), missing = [];
      let opened = 0;
      const look = async (where) => {
        opened++;
        for (const f of await page.evaluate(unreachable)) if (!found.has(f)) found.set(f, where);
      };
      for (const w of WINDOWS) {
        let pages = await page.evaluate((w) => window.__sweep.openWindow(w), w).catch(() => -1);
        // The preview draws its pages before it shows.
        if (w === 'printPreview' && pages < 0) pages = await page.waitForSelector('dialog[open]', { timeout: 5000 }).then(() => page.waitForTimeout(500)).then(() => 0, () => -1);
        if (pages < 0) { missing.push(w); await page.evaluate(() => window.__sweep.closeAll()); continue; }
        for (let i = 0; i < Math.max(1, pages); i++) {
          if (pages) { await page.evaluate((i) => window.__sweep.subPage(i), i); await page.waitForTimeout(30); }
          await look(pages ? `${w} ${i + 1}` : w);
        }
        await page.keyboard.press('Escape');
        await page.evaluate(() => window.__sweep.closeWindow());
      }
      if (height > width) {
        const [seen, covered] = await overKeyboard(page, [width, height]);
        check(seen > 40 && !covered.length, `phone screens: the field in use stays above the screen keyboard (${seen} tried${covered.length ? `, ${covered.length} not: ${covered.slice(0, 10).join(' | ')}` : ''})`);
      }
      for (const [ctx, tabs] of Object.entries(CONTEXTS)) {
        for (const tab of tabs) {
          // Afresh, so no pane an earlier tab opened lies over the text.
          await reload(page);
          await page.waitForSelector('.tiptap-host .tiptap');
          await install(page);
          await page.evaluate(async (c) => { window.__sweep.build(); await window.__sweep.enter(c); }, ctx);
          const n = await page.evaluate((tab) => window.__sweep.mark(tab), tab);
          for (let i = 0; i < n; i++) {
            const r = await page.evaluate(([i, c, t]) => window.__sweep.control(i, c, t), [i, ctx, tab]).catch((e) => ({ name: String(e).slice(0, 80) }));
            if (!r?.opened) continue;
            await look(`${ctx} ${tab} ${r.name}`);
            await page.keyboard.press('Escape');
            await page.evaluate((c) => { window.__sweep.closeAll(); return window.__sweep.restore(c); }, ctx).catch(() => {});
          }
        }
        await page.evaluate((c) => window.__sweep.enter(c), ctx);
        if (await page.evaluate((c) => window.__sweep.contextMenu(c, -1), ctx)) await look(`${ctx} context menu`);
        await page.evaluate(() => window.__sweep.closeAll());
      }
      if (process.env.SWEEP_LOG) { console.log(`  ${width}x${height}: ${opened} opened, not opened: ${missing}`); found.forEach((at, f) => console.log(`  ✗ ${at}: ${f}`)); }
      check(opened > 90 && !found.size, `phone screens, ${width}x${height}: each control of every window and menu can be reached (${opened} opened${found.size ? `, ${found.size} not: ${[...found].slice(0, 12).map(([f, at]) => `${at}: ${f}`).join(' | ')}` : ''})`);
      await context.close();
    }
  } finally { if (server) process.kill(-server.pid); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await phoneScreens(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally { await browser.close(); }
  process.exit(failures.length ? 1 : 0);
}
