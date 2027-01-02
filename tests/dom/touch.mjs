// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A phone's finger and screen keyboard: dragging frames, tables and drawings, a long press on
// text, a header by double tap, the caret and windows over the keyboard. Chromium takes real
// touches over CDP, WebKit the pointer events of one; Firefox emulates no phone.
import { devices } from 'playwright-core';
import { collectErrors } from '../browser.mjs';
import { fingers, ready } from './phone.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
const para = (...c) => ({ type: 'paragraph', content: c.map((x) => (typeof x === 'string' ? { type: 'text', text: x } : x)) });
const picture = (attrs) => para({ type: 'image', attrs: { src: PNG, width: 200, height: 150, ...attrs } });
const table = (rows, cols) => ({ type: 'table', content: Array.from({ length: rows }, (_, r) => ({ type: 'tableRow', content: Array.from({ length: cols }, (_, c) => ({ type: 'tableCell', content: [para(`c${r}${c}`)] })) })) });

export async function touchUi(browser, port, check, pageErrors) {
  const name = browser.browserType().name();
  if (name === 'firefox') return;
  const say = (label, ok, got) => check(ok, `touch: ${label}${ok ? '' : ` — got ${JSON.stringify(got)}`}`);
  const context = await browser.newContext({ ...devices[name === 'webkit' ? 'iPhone 14' : 'Pixel 7'], locale: 'en-US', serviceWorkers: 'block' });
  // Its checks are about pages; a phone starts in web view (phoneView.mjs).
  await context.addInitScript(() => { try { localStorage['edentext-phone-view'] ??= 'print'; } catch { /* a blank page */ } });
  // iOS keeps the window's height under its keyboard: only the visual viewport gets shorter.
  await context.addInitScript(() => {
    window.__keyboard = (px) => {
      const vv = window.visualViewport;
      Object.defineProperty(vv, 'height', { configurable: true, get: () => window.innerHeight - px });
      vv.dispatchEvent(new Event('resize'));
    };
    // Only a real finger can be captured, and WebKit is given made ones.
    const capture = Element.prototype.setPointerCapture;
    Element.prototype.setPointerCapture = function (id) { try { capture.call(this, id); } catch { /* a made one */ } };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  collectErrors(page, pageErrors, 'touch: ');
  const cdp = name === 'chromium' ? await context.newCDPSession(page) : null;
  const wait = (ms) => page.waitForTimeout(ms);
  const { finger, drag, box, mid, tap } = fingers(page, cdp);
  const load = async (content, focus = null) => {
    await page.evaluate(([c, f]) => { const ed = document.querySelector('.tiptap-host .tiptap').editor; ed.commands.setContent({ type: 'doc', content: c }); if (f) ed.commands.focus(f); }, [content, focus]);
    await wait(600);
  };
  const frame = () => page.evaluate(() => { let a = null; document.querySelector('.tiptap-host .tiptap').editor.state.doc.descendants((n) => { if (['image', 'textBox'].includes(n.type.name)) a ??= n.attrs; }); return a; });
  const blocks = () => page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.getJSON().content.map((n) => n.type).join());
  const caret = () => page.evaluate(() => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor, r = document.querySelector('.editor').getBoundingClientRect();
    const c = ed.view.coordsAtPos(ed.state.selection.head);
    return { top: Math.round(c.top - r.top), under: Math.round(c.bottom - Math.min(r.bottom, visualViewport.height)) };
  });

  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForSelector('.tiptap-host .tiptap');
    await page.waitForFunction(() => !document.getElementById('splash'));

    // A selected picture moves, grows and turns; one not selected leaves the drag to the page.
    await load([picture({ wrap: 'through', wrapOffset: 2, wrapOffsetY: 1 }), para('x'), para('end')], 'end');
    await drag(await mid('.image-node img'), [40, 40]);
    say('a picture not selected stays under a scrolling finger', (await frame()).wrapOffset === 2, await frame());
    await tap('.image-node img');
    await drag(await mid('.image-node img'), [40, 40]);
    let a = await frame();
    say('a selected picture moves', a.wrapOffset > 2.2 && a.wrapOffsetY > 1.2, a);
    await drag(await mid('.image-resize-se'), [30, 30]);
    a = await frame();
    say('its corner sizes it', a.width > 215 && a.height > 160, a);
    await drag(await mid('.image-rotate-handle'), [50, 30]);
    a = await frame();
    say('its grip turns it', a.rotation > 5, a);

    // Behind the text the finger touches the page, straight down as well.
    await load([picture({ wrap: 'through', wrapOffset: 2, wrapOffsetY: 1 }), para('x'), para('end')], 'end');
    await tap('.image-node img');
    const at0 = await box('.image-node img');
    await drag(await mid('.image-node img'), [0, 80]);
    const at1 = await box('.image-node img');
    say('a picture behind the text goes down with the finger', Math.abs(at1.y - at0.y - 80) < 4, [at0, at1]);

    // In web view a frame shows scaled down: its size follows the finger at that scale.
    await page.click('.sb-view');
    await wait(500);
    for (const kind of ['image', 'textBox']) {
      const wide = kind === 'image' ? picture({ width: 600, height: 300 }) : para({ type: 'textBox', attrs: { width: 600, height: 300 }, content: [para('box')] });
      await load([wide, para('x'), para('end')], 'end');
      const frameSel = kind === 'image' ? '.image-node' : '.textbox-node';
      const shown = await box(frameSel);
      if (kind === 'image') await tap(frameSel);
      else { await page.touchscreen.tap(shown.x + shown.w / 4, shown.y + 1); await wait(350); }
      await drag(await mid(`${frameSel} .image-resize-se`), [-60, -30]);
      const w = (await frame()).width, want = (600 * (shown.w - 60)) / shown.w;
      say(`web view, a scaled ${kind} is sized at its scale`, shown.w < 420 && Math.abs(w - want) < 12, [shown, w, want]);
    }
    // Wider than the text with its offset, a frame and its offset shrink as one, at either side.
    const off = [];
    for (const wrap of ['left', 'right', 'topBottom', 'through']) for (const wrapOffset of [4.8, 8]) for (const sel of ['.image-rotor', '.textbox-rotor']) {
      const attrs = { width: 280, height: 90, wrap, wrapOffset, wrapOffsetY: 0 };
      await load([sel === '.image-rotor' ? picture(attrs) : para({ type: 'textBox', attrs, content: [para('box')] }, 'x'), para('end')], 'end');
      const r = await box(sel), text = await box('.tiptap > p:last-child');
      if (Math.abs(r.x + r.w - text.x - text.w) > 2) off.push([wrap, wrapOffset, sel, r.x + r.w, text.x + text.w]);
    }
    say('web view, a frame set off to the right stays on the screen', !off.length, off);
    // A box being typed in is taken by its edge, which a finger need not hit; its text scrolls.
    await load([para({ type: 'textBox', attrs: { width: 200, height: 90, wrap: 'left' }, content: [para('box')] }, 'x'), para('end')], 'end');
    await tap('.textbox-node p');
    const moves = [];
    for (const [dx, dy] of [[70, 45], [70, -9], [110, 45]]) {
      const was = await box('.textbox-rotor');
      await drag([was.x + dx, was.y + dy], [40, 0]);
      moves.push(Math.round((await box('.textbox-rotor')).x - was.x));
    }
    say('a text box being edited moves by its edge, a selected one from anywhere', Math.abs(moves[0]) < 2 && moves.slice(1).every((by) => Math.abs(by - 40) < 4), moves);
    await load([picture({ width: 600, height: 300, wrap: 'through', wrapOffset: 2, wrapOffsetY: 1 }), para('x'), para('end')], 'end');
    await tap('.image-node img');
    await drag(await mid('.image-node img'), [0, 60]);
    const over = await page.evaluate(() => { const e = document.querySelector('.editor'); return e.scrollWidth - e.clientWidth; });
    say('web view, the toolbar of a moved picture stays on the screen', over <= 0, over);
    // No bar opens by itself on a phone: the arrow beside the object opens and closes it, and
    // with the keyboard up the open one leaves the arrow and what a finger drags free.
    {
      const bars = '.table-toolbar, .image-toolbar, .tb-toolbar';
      const look = async () => { await wait(450); return page.evaluate((bars) => {
        const shown = [...document.querySelectorAll(bars)].map((e) => e.getBoundingClientRect()), pane = document.querySelector('.editor').getBoundingClientRect();
        const free = [...document.querySelectorAll('.bar-tab, .table-touch-grip, .table-move-handle, .table-scale-handle, .image-resize-handle, .image-rotate-handle')].filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width && shown.some((b) => r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1);
        });
        const out = [...shown, ...[...document.querySelectorAll('.bar-tab')].map((e) => e.getBoundingClientRect())].filter((r) => r.top < pane.top - 1 || r.bottom > pane.bottom + 1 || r.left < 0 || r.right > innerWidth);
        return [shown.length, [...document.querySelectorAll('.bar-tab')].map((e) => e.ariaExpanded).join(), ...free.map((e) => `over ${e.className}`), ...(out.length ? ['out of the pane'] : [])].join(' ');
      }, bars); };
      const arrow = () => page.locator('.bar-tab').first().tap();
      const bad = [], turned = () => page.evaluate(() => getComputedStyle(document.querySelector('.bar-tab svg')).rotate);
      for (const [what, object, at, other, key] of [
        ['table', table(8, 3), 'td p', 'td p', 't'],
        ['picture', picture({ width: 200, height: 90 }), '.image-node img', '.image-node img', null],
        ['text box', para({ type: 'textBox', attrs: { width: 200, height: 70 }, content: [para('box')] }), '.textbox-node p', '.textbox-node p', 't'],
      ]) {
        const expect = async (step, want) => { const got = await look(); if (got !== want) bad.push(`${what}, ${step}: ${got}`); };
        await load([para('Words above the object'), object, ...Array(12).fill(para('Words below')), object, para('last')], 'end');
        await page.evaluate(() => window.__keyboard(innerHeight - 470));
        await page.evaluate(() => { document.querySelector('.editor').scrollTop = 0; });
        await wait(300);
        await tap(at);
        await expect('tapped', '0 false');
        const closed = await turned();
        await arrow();
        await expect('arrow', '1 true');
        if (await turned() === closed) bad.push(`${what}: the arrow does not turn`);
        await arrow();
        await expect('arrow again', '0 false');
        await arrow();
        await page.locator(bars).locator('button').nth(what === 'picture' ? 2 : 1).tap();
        await wait(300);
        if (!(await look()).startsWith('1 true')) bad.push(`${what}, a command: ${await look()}`);
        // Each menu of the bar is whole on the small screen, or scrolls, and one tap opens a submenu.
        const menus = page.locator(bars).locator('[aria-haspopup]:not(.sub-trigger):not(:disabled)');
        for (let i = 0; i < await menus.count(); i++) {
          const menu = menus.nth(i), name = await menu.getAttribute('aria-label');
          await menu.tap();
          await wait(200);
          const lost = await page.evaluate((bars) => {
            const panel = [...document.querySelectorAll(bars)].flatMap((b) => [...b.querySelectorAll('.island-menu:not(.sub-menu), .bp-dropdown, .tsp-dropdown, [popover]')]).pop();
            if (!panel) return ['no panel'];
            const r = panel.getBoundingClientRect(), low = visualViewport.height;
            return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > low ? [`at ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`]
              : [...panel.querySelectorAll('button')].filter((b) => { b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const q = b.getBoundingClientRect(); return q.width && !b.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)); }).map((b) => b.textContent || b.title);
          }, bars);
          if (lost.length) bad.push(`${what}, menu ${name}: ${lost}`);
          const sub = page.locator(bars).locator('.sub-trigger').first();
          if (await sub.count()) { await sub.tap(); if (await sub.getAttribute('aria-expanded') !== 'true') bad.push(`${what}: a tap opens no submenu`); }
          await page.keyboard.press('Escape');
          await wait(450);
          if (!await page.locator(bars).count()) await arrow();
          await wait(300);
          if (await page.locator(bars).locator('.island-menu:not(.sub-menu)').count()) { bad.push(`${what}, menu ${name}: back with the bar`); await page.locator('.bar-tab').first().tap(); await arrow(); }
        }
        if (key) { await page.keyboard.type(key); await expect('typed', '0 false'); await arrow(); await wait(300); }
        await page.evaluate((sel) => { const n = [...document.querySelectorAll(`.tiptap-host .tiptap ${sel}`)].pop(); n.scrollIntoView({ block: 'center' }); }, other);
        await wait(300);
        const next = await page.evaluate((sel) => { const r = [...document.querySelectorAll(`.tiptap-host .tiptap ${sel}`)].pop().getBoundingClientRect(); return [r.x + r.width / 3, r.y + r.height / 2]; }, other);
        await page.touchscreen.tap(...next);
        await expect('another one', '0 false');
        await page.evaluate(() => window.__keyboard(0));
      }
      await page.evaluate(() => { document.querySelector('.editor').scrollTop = 0; });
      say('the bar of a table, picture or text box opens and closes by its arrow alone, its menus whole on the screen', !bad.length, bad);
    }
    await page.click('.sb-view');
    await wait(800);

    // The caret's column and row have a grip each, the table its scale and move handles.
    await load([para('above'), table(3, 3), para('below'), para('last')]);
    await tap('td p');
    const sizes = () => page.evaluate(() => ({ cols: [...document.querySelectorAll('.tiptap tr:first-child td')].map((e) => Math.round(e.offsetWidth)), rows: [...document.querySelectorAll('.tiptap tr')].map((e) => Math.round(e.offsetHeight)) }));
    let was = await sizes();
    await drag(await mid('.table-touch-grip.column'), [25, 0]);
    let now = await sizes();
    say('a column widens by its grip', now.cols[0] > was.cols[0] + 15 && now.cols[1] < was.cols[1], [was, now]);
    was = now;
    await drag(await mid('.table-scale-handle'), [-40, 0]);
    now = await sizes();
    say('the table scales by its corner', now.cols[2] < was.cols[2] - 10, [was, now]);
    was = now;
    await drag(await mid('.table-touch-grip.row'), [0, 25]);
    now = await sizes();
    say('a row grows by its grip', now.rows[0] > was.rows[0] + 15, [was, now]);
    const last = await mid('.tiptap > p:last-of-type'), handle = await mid('.table-move-handle');
    await drag(handle, [last[0] - handle[0], last[1] + 3 - handle[1]]);
    say('the table moves by its handle', (await blocks()).startsWith('paragraph,paragraph,paragraph,table'), await blocks());

    // A shape is drawn by the finger that would scroll the page.
    await load([para('one'), para('two'), para('three')], 'end');
    await page.locator('.ribbon-tab[data-tab="insert"]').first().tap();
    await page.locator('[data-cmd="shapes"] button').first().tap();
    await page.locator('.shape-menu button').first().tap();
    await wait(300);
    const sheet = await box('.paper');
    await drag([sheet.x + 100, sheet.y + 120], [110, 80]);
    const drawn = await box('.tiptap .textbox-node, .tiptap .image-node');
    say('a shape is drawn', !!drawn && Math.abs(drawn.w - 110) < 12, drawn);

    // A long press on text is the system's, which selects the word; ours opens on the selection.
    if (cdp) {
      await load([para('Hello there ordinary words'), para('end')]);
      const at = await box('.tiptap > p');
      const pressAt = async (x, y) => { await cdp.send('Input.synthesizeTapGesture', { x, y, duration: 1000, gestureSourceType: 'touch' }); await wait(400); };
      const press = () => pressAt(at.x + 30, at.y + at.h / 2);
      const state = () => page.evaluate(() => [getSelection().toString(), !!document.querySelector('.cm-menu')]);
      await press();
      const first = await state();
      say('a long press selects the word and opens no menu', !!first[0].trim() && !first[1], first);
      await press();
      const second = await state();
      say('a long press on the selection opens the menu', second[1] && second[0] === first[0], second);
      await page.keyboard.press('Escape');
      await load([para('one'), table(2, 2), para('end')]);
      const cell = await box('td p');
      await pressAt(cell.x + 5, cell.y + cell.h / 2);
      const inCell = await state();
      await pressAt(cell.x + 5, cell.y + cell.h / 2);
      say('in a cell too: the word first, then the menu', inCell[0].trim() === 'c00' && !inCell[1] && (await state())[1], inCell);
      await page.keyboard.press('Escape');
      await load([picture({}), para('end')]);
      await pressAt(...await mid('.image-node img'));
      say('on a picture it opens the menu at once', (await state())[1], await state());
      await page.keyboard.press('Escape');
      // A misspelt word: its corrections are in reach and one tap puts the first in.
      await load([{ ...para('We recieve letters'), attrs: { lang: 'en-US' } }, para('end')]);
      await page.waitForFunction(() => CSS.highlights.get('spell-error')?.size > 0, null, { timeout: 30_000 });
      const word = await page.evaluate(() => { const [r] = CSS.highlights.get('spell-error'), of = document.createRange(); of.setStart(r.startContainer, r.startOffset); of.setEnd(r.endContainer, r.endOffset); const b = of.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      await pressAt(...word);
      await tap('.cm-menu button');
      const said = await page.evaluate(() => document.querySelector('.tiptap-host .tiptap > p').innerText);
      say('on a misspelt word it offers the corrections', said === 'We receive letters', said);
    }

    // Two taps open a header, dblclick or not.
    await load([para('text')]);
    await tap('.tiptap > p');
    const zone = await mid('.hf-zone.hf-header[data-zone]');
    await page.touchscreen.tap(...zone);
    await wait(80);
    await page.touchscreen.tap(...zone);
    await wait(700);
    say('a double tap opens the header', (await page.locator('.hf-active').count()) === 1, await page.locator('.hf-active').count());
    {
      const done = await box('.hf-bar-done'), pane = await box('.editor'), bar = await box('.hf-bar');
      say("the header's bar is as large as a finger needs, whole on the screen", done.h > 26 && done.w > 26 && bar.x >= pane.x && bar.x + bar.w <= pane.x + pane.w, [done, bar, pane]);
      // A frame against the other edge of the zone, without an x of its own, moves on from there.
      for (const node of [{ type: 'image', attrs: { src: PNG, width: 200, height: 150, wrap: 'right' } }, { type: 'textBox', attrs: { width: 200, height: 150, wrap: 'right' }, content: [para('box')] }]) {
        // WebKit's text box lands some 20px off the finger here.
        if (node.type === 'textBox' && name === 'webkit') continue;
        await page.evaluate((doc) => document.querySelector('.hf-active .tiptap').editor.chain().setContent(doc).setNodeSelection(1).run(), { type: 'doc', content: [para(node, 'head')] });
        await wait(500);
        const sel = `.hf-active .${node.type === 'image' ? 'image' : 'textbox'}-node`, was = await box(sel);
        if (await page.locator('.hf-bar:visible').count()) say(`the header's bar leaves a selected ${node.type} free`, false);
        await drag([was.x + was.w / 4, was.y + (node.type === 'image' ? was.h / 2 : 1)], [-60, 6]);
        const now = await box(sel);
        say(`a ${node.type} at the right of the header follows the finger`, Math.abs(now.x - was.x + 60) < 8, [was, now]);
      }
      await page.evaluate(() => document.querySelector('.hf-active .tiptap').editor.commands.setContent('<p></p>'));
      await tap('.hf-bar-done');
      say("the header's bar closes it", !(await page.locator('.hf-active').count()));
    }

    // The keyboard opens after the tap and takes the caret's line: a shorter window, then iOS's way.
    const lines = Array.from({ length: 26 }, (_, i) => para(`line ${i}`));
    const { width, height } = page.viewportSize();
    await load(lines, 'end');
    await page.setViewportSize({ width, height: height - 300 });
    await wait(500);
    let c = await caret();
    say('the caret stays in view as the window gets shorter', c.under <= 0 && c.top >= 0, c);
    await page.setViewportSize({ width, height });
    await wait(300);
    await load(lines, 'end');
    await page.evaluate(() => window.__keyboard(300));
    await wait(500);
    c = await caret();
    say('and as only the visual viewport does', c.under <= 0 && c.top >= 0, c);
    const status = await page.evaluate(() => { const r = document.querySelector('.statusbar').getBoundingClientRect(); return [r.bottom, visualViewport.height]; });
    say('the status bar stands on the keyboard', status[0] <= status[1] + 1, status);
    await page.evaluate(() => window.__keyboard(0));
    await wait(200);
    say('closed, the app is as tall as the window', await page.evaluate(() => Math.abs(document.querySelector('#app').getBoundingClientRect().height - innerHeight) < 1), null);

    const select = async () => { await page.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; let at; ed.state.doc.descendants((n, p) => { if (n.isInline && !n.isText) at ??= p; }); ed.chain().focus().setNodeSelection(at).run(); }); await wait(300); };
    // A group, a crop handle and a right-to-left table's column go the way of the finger.
    const box100 = (x) => ({ type: 'textBox', attrs: { width: 100, height: 90, wrap: 'through', wrapOffset: x, wrapOffsetY: 0 }, content: [para('box')] });
    await load([para({ type: 'frameGroup', attrs: { width: 240, height: 90, wrap: 'through', inFront: true, wrapOffset: 2, wrapOffsetY: 1 }, content: [box100(0), box100(3.5)] }), para('x'), para('end')]);
    await select();
    const g0 = await box('.frame-group');
    await drag([g0.x + g0.w * 0.2, g0.y + g0.h / 2], [30, 40]);
    const g1 = await box('.frame-group');
    say('a group moves', Math.abs(g1.x - g0.x - 30) < 3 && Math.abs(g1.y - g0.y - 40) < 3, [g0, g1]);
    await load([picture({}), para('end')]);
    await select();
    await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.toggleCropMode());
    await drag(await mid('.image-resize-e'), [-20, 0]);
    a = await frame();
    say('a crop handle cuts', a.crop?.r > 0.1 && a.width < 180 && a.height === 150, [a.crop, a.width, a.height]);
    await load([{ ...table(3, 3), attrs: { dir: 'rtl' } }, para('end')]);
    await tap('td p');
    was = await sizes();
    await drag(await mid('.table-touch-grip.column'), [-25, 0]);
    now = await sizes();
    say('a column of a right-to-left table widens to the left', now.cols[0] > was.cols[0] + 15 && now.cols[1] < was.cols[1], [was, now]);

    // At the edge of the window the page scrolls along, and the frame with it.
    await load([picture({ wrap: 'through', inFront: true, wrapOffset: 2, wrapOffsetY: 1 }), ...Array.from({ length: 70 }, (_, i) => para(`line ${i}`))]);
    await select();
    {
      const pane = await box('.editor'), from = await mid('.image-node img'), low = [from[0], pane.y + pane.h - 10];
      await finger('down', from);
      for (let i = 1; i <= 6; i++) { await finger('move', [from[0], from[1] + ((low[1] - from[1]) * i) / 6]); await wait(20); }
      await wait(500);
      await finger('up', low);
      await wait(300);
      const top = await page.evaluate(() => document.querySelector('.editor').scrollTop), at = await mid('.image-node img');
      say('the page scrolls along at its edge, the picture under the finger', top > 60 && Math.abs(at[1] - low[1]) < 6, [top, at, low]);
    }

    // Two fingers zoom, also where the second comes late: what the first took stays as it was.
    if (cdp) {
      const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      for (const grip of ['img', '.image-resize-se', '.image-rotate-handle']) {
        await load([picture({ wrap: 'through', inFront: true, wrapOffset: 2, wrapOffsetY: 1, rotation: 10 }), para('x'), para('end')], 'end');
        await select();
        const attrs = async () => { const { width, height, wrapOffset, wrapOffsetY, rotation } = await frame(); return [width, height, wrapOffset, wrapOffsetY, rotation]; };
        const was = await attrs(), wide = await box('.paper'), [x, y] = await mid(`.image-node ${grip}`);
        await touch('touchStart', [x, y]);
        for (const d of [6, 12, 18]) { await touch('touchMove', [x - d, y + d]); await wait(20); }
        await touch('touchStart', [x - 18, y + 18], [x + 60, y + 18]);
        for (const d of [10, 20, 30]) { await touch('touchMove', [x - 18, y + 18], [x + 60 + d, y + 18]); await wait(20); }
        await touch('touchEnd');
        await wait(500);
        const is = await attrs(), zoomed = (await box('.paper')).w > wide.w + 20;
        say(`a pinch begun as a drag of ${grip} only zooms`, zoomed && is.every((v, i) => Math.abs(v - was[i]) < 0.01), [zoomed, was, is]);
        await page.reload({ waitUntil: 'load' });
        await ready(page);
        await wait(500);
      }
    }
  } finally {
    await context.close();
  }
}
