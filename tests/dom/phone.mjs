// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What the phone checks share: a page as a phone shows it, its keyboard, and a tab that is
// put away and killed. Pixel 7 in Chromium, iPhone 14 in WebKit; Firefox emulates neither.
import { devices } from 'playwright-core';
import { collectErrors } from '../browser.mjs';

const BODY = '.tiptap-host .tiptap';
const DEVICES = { chromium: 'Pixel 7', webkit: 'iPhone 14' };
export const phoneOf = (browser) => DEVICES[browser.browserType().name()];

/** A context of its own (storage, touch, size) with the app open in one tab. `view` is the one
    chosen before, null for none: the app then opens as a phone first shows it. */
export async function openPhone(browser, port, pageErrors, label = 'phone: ', view = 'print') {
  const context = await browser.newContext({ ...devices[phoneOf(browser)], locale: 'en-US', serviceWorkers: 'block' });
  // `__killed` is a tab the system ends: whatever it would still say on its way out is unheard.
  await context.addInitScript(() => {
    for (const type of ['pagehide', 'beforeunload', 'visibilitychange']) addEventListener(type, (e) => { if (window.__killed) e.stopImmediatePropagation(); }, true);
  });
  if (view) await context.addInitScript((view) => { try { localStorage['edentext-phone-view'] ??= view; } catch { /* a blank page */ } }, view);
  const tab = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    collectErrors(page, pageErrors, label);
    page.dialogs = [];
    page.on('dialog', (d) => { page.dialogs.push(d.message()); d.accept().catch(() => {}); });
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await ready(page);
    return page;
  };
  return { context, tab, page: await tab() };
}

export const ready = async (page) => {
  await page.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
  await page.waitForFunction(() => !document.getElementById('splash') && !localStorage.getItem('edentext-doc-loading'));
};

/** Puts the tab in the background, as an app switch does: the last event a phone promises. */
export const hide = (page) => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
});
export const show = (page) => page.evaluate(() => {
  delete document.visibilityState;
  delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
});

/** Ends a hidden tab without its unload events and brings it back, its session storage kept. */
export async function killAndRestore(page) {
  await page.evaluate(() => { window.__killed = true; });
  await page.reload({ waitUntil: 'load' });
  await ready(page);
}

/** The text of each block of the editor at `where`, the caret as `|`, an object as `*`, `/` between a box's own. */
export const lines = (page, where = BODY) => page.evaluate((where) => {
  const { doc, selection: { from, empty } } = document.querySelector(where).editor.state, out = [];
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    const text = (a, b) => n.textBetween(a, b, '/', '*'), at = from - pos - 1;
    out.push(empty && at >= 0 && at <= n.content.size ? `${text(0, at)}|${text(at, n.content.size)}` : text(0, n.content.size));
    return false;
  });
  return out;
}, where);

/** A new text, not recorded where changes are; `focus` is a position, a range or 'end'. */
export async function setDoc(page, content, focus = 'end') {
  await page.evaluate(([where, content, focus]) => {
    const { editor } = document.querySelector(where);
    editor.chain().setMeta('trackChangesUnrecorded', true).setContent(content).focus(focus.to ? 'start' : focus).run();
    if (focus.to) editor.commands.setTextSelection(focus);
  }, [BODY, content, focus]);
  await page.waitForTimeout(60);
}

/**
 * The keyboard on the screen. Android (Chromium, by CDP): each word is a composition,
 * keydown is 229 but for Enter. iOS (WebKit): keys as on a desktop, a suggestion replaces the word.
 */
export async function phoneKeyboard(page) {
  const android = page.context().browser().browserType().name() === 'chromium';
  const cdp = android ? await page.context().newCDPSession(page) : null;
  const key229 = () => cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: 229, key: 'Unidentified' });
  const pause = () => page.waitForTimeout(30);
  const compose = async (text, over) => {
    await key229();
    await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length, ...over });
  };
  const commit = async (text) => { await key229(); await cdp.send('Input.insertText', { text }); await pause(); };
  // Selects the last `n` characters before the caret in the page, as a suggestion does.
  const pick = (n) => page.evaluate((n) => { const s = getSelection(); for (let i = 0; i < n; i++) s.modify('extend', 'backward', 'character'); }, n);
  const kb = {
    android,
    compose,
    commit,
    /** Letter by letter; `open` leaves the composition under way. */
    async word(text, open = false) {
      if (!android) return page.keyboard.type(text);
      for (let i = 1; i <= text.length; i++) await compose(text.slice(0, i));
      if (!open) await commit(text);
      await pause();
    },
    /** A whole word at once: a swipe, or a suggestion tapped before anything is typed. */
    async swipe(text) {
      if (!android) return page.keyboard.insertText(text);
      await compose(text);
      await commit(text);
    },
    /** Words with the space after each, which the keyboard sends as text of its own. */
    async type(text) {
      for (const part of text.match(/\S+|\s/g) ?? []) await (part === ' ' ? kb.space() : kb.word(part));
    },
    space: () => (android ? commit(' ') : page.keyboard.press('Space')),
    /** The word before the caret for another, `word` being what stands there. */
    async replace(word, by) {
      await pick(word.length);
      if (android) return kb.swipe(by);
      await page.keyboard.insertText(by);
      return pause();
    },
    async enter() {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(android ? 60 : 250);
    },
    async backspace(n = 1) {
      for (let i = 0; i < n; i++) {
        if (android) await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: 229, key: 'Unidentified', commands: ['deleteBackward'] });
        else await page.keyboard.press('Backspace');
        await page.waitForTimeout(80);
      }
    },
  };
  return kb;
}

/** A finger on `page`: real touches with a CDP session (Chromium), else the pointer events of one. */
export function fingers(page, cdp) {
  const wait = (ms) => page.waitForTimeout(ms);
  const finger = (type, at) => (cdp
    ? cdp.send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[type], touchPoints: type === 'up' ? [] : [{ x: at[0], y: at[1] }] })
    : page.evaluate(([type, [x, y]]) => {
      // As with a real finger, what it went down on gets the rest.
      if (type === 'down') window.__down = document.elementFromPoint(x, y);
      (window.__down?.isConnected ? window.__down : document.body).dispatchEvent(new PointerEvent(`pointer${type}`, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, buttons: type === 'up' ? 0 : 1 }));
    }, [type, at]));
  const drag = async (from, by) => {
    await finger('down', from);
    for (let i = 1; i <= 8; i++) { await finger('move', [from[0] + (by[0] * i) / 8, from[1] + (by[1] * i) / 8]); await wait(25); }
    await finger('up', [from[0] + by[0], from[1] + by[1]]);
    await wait(400);
  };
  const box = (sel) => page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; }, sel);
  const mid = async (sel) => { const r = await box(sel); if (!r) throw new Error(`no ${sel}`); return [r.x + r.w / 2, r.y + r.h / 2]; };
  const tap = async (sel) => { await page.touchscreen.tap(...await mid(sel)); await wait(350); };
  return { finger, drag, box, mid, tap };
}
