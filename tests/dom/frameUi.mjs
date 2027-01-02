// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Pointer and dialog work on pictures and tables, held to generic invariants: a value typed
// into a menu or dialog applies, shows again when it is reopened, and as many undos as it
// took steps give the document back. run.mjs calls it; a probe can call it alone.
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { ROOT, settle } from '../browser.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAIAAAD/gAIDAAAACXBIWXMAACcQAAAnEAGUaVEZAAAAoUlEQVR42u3QMQ0AAAgDsAmb/yALC3w8TaqgmZajKJAlS5YsWbIUyJIlS5YsWQpkyZIlS5YsBbJkyZIlS5YCWbJkyZIlS4EsWbJkyZKlQJYsWbJkyVIgS5YsWbJkKZAlS5YsWbIUyJIlS5YsWQpkyZIlS5YsBbJkyZIlS5YCWbJkyZIlS4EsWbJkyZKlQJYsWbJkyVIgS5YsWbJkKZAl69sCV9fW0Q6QbmMAAAAASUVORK5CYII=';

export async function frameAndTableUi(page, check, MOD, units = ['in']) {
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const quiet = (ms = 200) => page.waitForTimeout(ms);
  const json = () => ed('return JSON.stringify(ed.getJSON())');
  const load = async (doc) => { await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run(); ed.view.dom.closest('.editor').scrollTop = 0;`, doc); await quiet(500); };
  const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
  const escape = async () => { await page.keyboard.press('Escape'); await quiet(100); };
  // As many undos as steps were taken, each its own key press.
  const undoAll = async (steps) => { for (let i = 0; i < steps; i++) { await page.keyboard.press(`${MOD}+z`); await quiet(120); } await quiet(); };
  const near = (a, b) => Math.abs(parseFloat(a) - parseFloat(b)) < 0.06;

  // A block of side-wrapped frames alone is one line high, as an empty one; behind text they add none.
  {
    const frames = ['left', 'right'].flatMap((wrap) => [{ type: 'image', attrs: { src: PNG, width: 40, height: 60, wrap } }, { type: 'textBox', attrs: { width: 40, height: 60, wrap }, content: [para('B')] }]);
    const block = (...content) => ({ type: 'paragraph', attrs: { textAlign: 'left' }, content });
    // Text that all but fills the line, too.
    const texts = [5, 60, 76, 80, 84, 88].map((n) => ({ type: 'text', text: 'a'.repeat(n) }));
    const heights = async (blocks) => { await load({ type: 'doc', content: blocks.flatMap((b) => [b, para('x'), para('x'), para('x'), para('x')]) });
      return ed(`return [...ed.view.dom.children].filter((_, i) => i % 5 === 0).map((e) => Math.round(e.getBoundingClientRect().height));`); };
    const alone = await heights([block(), ...frames.map((f) => block(f)), block(...frames)]);
    const bare = await heights(texts.map((t) => block(t))), beside = [];
    for (const f of frames) beside.push(await heights(texts.map((t) => block(t, f))));
    const oneLine = beside.every((h) => h.every((v, i) => v === bare[i]));
    check(alone.every((h) => h === alone[0]) && oneLine, `a paragraph of side-wrapped frames alone is a line high (${alone.join(' ')}), and behind text they add none (${bare.join(' ')} | ${beside.map((h) => h.join(' ')).join(' | ')})`);
  }

  // Two frames in a cell too narrow for both: at its own offsets over the cell's edge on one side,
  // and one of the other side that drops below stands where a file with that offset puts it.
  for (const type of ['image', 'textBox']) {
    const frame = (width, attrs) => ({ type, attrs: { ...(type === 'image' ? { src: PNG } : {}), width, height: 54, wrap: 'left', ...attrs }, ...(type === 'image' ? {} : { content: [para('x')] }) });
    const cell = (colwidth, ...content) => ({ type: 'tableCell', attrs: { colwidth: [colwidth] }, content: [{ type: 'paragraph', content }] });
    const tops = async (attrs) => {
      await load({ type: 'doc', content: [para('Above'), { type: 'table', content: [{ type: 'tableRow', content: [cell(130, frame(100, { wrapOffset: -0.25 }), frame(60, attrs), { type: 'text', text: 'Beside' }), cell(400, { type: 'text', text: 'Next' })] }] }, para('Below')] });
      return ed(`const p = ed.view.dom.querySelector('td p'), b = p.getBoundingClientRect(), z = b.width / p.offsetWidth, shift = parseFloat(getComputedStyle(p).top) || 0; return [...p.querySelectorAll(':scope > [data-wrap]')].map((e) => (e.getBoundingClientRect().top - b.top) / z + shift);`);
    };
    const cm = (px) => px * 2.54 / 96, off = [];
    for (const y of [0.1, 1, 2.5]) off.push((await tops({ wrapOffset: 2.6, wrapOffsetY: y }))[1] - y * 96 / 2.54);
    const [, dropped] = await tops({ wrap: 'right', wrapOffsetY: 0.1 }), [, again] = await tops({ wrap: 'right', wrapOffsetY: cm(dropped) });
    check(off.every((d) => Math.abs(d) < 1) && dropped > 40 && Math.abs(again - dropped) < 1, `the second ${type} of a narrow cell stands at its offset (off by ${off.map((d) => d.toFixed(1)).join(' ')} px; dropped ${dropped.toFixed(1)}, set there ${again.toFixed(1)})`);
  }

  // A frame the text wraps round lands where its outline was dropped, whichever part was grabbed:
  // across the column, a little down, in no cell its middle is not in, over a right-to-left line; one undo.
  for (const type of ['image', 'textBox']) {
    const frame = (attrs) => ({ type, attrs: { ...(type === 'image' ? { src: PNG } : { strokeColor: '#000000', strokeWidth: 1 }), width: 160, height: 120, wrap: 'right', ...attrs }, ...(type === 'image' ? {} : { content: [para('Box')] }) });
    const text = (dir) => ({ ...para('Lorem ipsum dolor sit amet '.repeat(16)), attrs: { dir } });
    const cell = (t) => ({ type: 'tableCell', content: [para(t)] });
    const table = { type: 'table', content: [{ type: 'tableRow', content: [cell('cell '.repeat(90)), cell('d')] }] };
    const doc = (attrs, dir = null, ...after) => [text(dir), { type: 'paragraph', attrs: { dir }, content: [frame(attrs), { type: 'text', text: 'Beside the frame '.repeat(14) }] }, ...after, text(dir), text(dir), text(dir)];
    const outline = () => page.locator(`.tiptap-host .${type === 'image' ? 'image' : 'textbox'}-rotor`).first().boundingBox();
    const off = [], where = () => ed(`let at; ed.state.doc.descendants((n, p) => { if (n.type.name === '${type}') at = ed.state.doc.resolve(p); }); return at.depth > 1 ? at.node(-1).type.name : '';`);
    for (let [name, content, dx, dy, inCell] of [
      ['to the other side', doc({ wrapOffsetY: 1.5 }), -420, 0],
      ['down a line', doc({ wrapOffsetY: 1.5 }), 0, 30],
      ['up and in', doc({}), -60, -50],
      ['over a table', doc({}, null, table), 0, 40],
      ['into a cell', doc({ width: 60, height: 40 }, null, table), null, null, true],
      ['a band', doc({ wrap: 'topBottom', wrapOffset: 4 }), 90, 150],
      ['right to left', doc({ wrap: 'left', wrapOffsetY: 1.5 }, 'rtl'), 300, 60],
    ]) {
      await load({ type: 'doc', content });
      const was = await json(), b = await outline();
      if (inCell) {
        const c = await page.locator('.tiptap-host td').first().boundingBox();
        dx = Math.round(c.x + c.width / 2 - b.x - b.width / 2); dy = Math.round(c.y + c.height / 2 - b.y - b.height / 2);
      }
      // A picture near its foot, a box on its upper edge.
      const x = b.x + b.width / 2, y = type === 'image' ? b.y + b.height - 6 : b.y + 1;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 10 });
      await page.mouse.up();
      await quiet(400);
      const now = await outline(), home = await where();
      await undoAll(1);
      const undone = (await json()) === was;
      if (Math.abs(now.x - b.x - dx) > 3 || Math.abs(now.y - b.y - dy) > 3 || !undone || (home === 'tableCell') !== !!inCell) off.push(`${name}: ${Math.round(now.x - b.x)}/${Math.round(now.y - b.y)} for ${dx}/${dy} ${home} undo ${undone}`);
    }
    check(!off.length, `a wrapped ${type} lands where its outline is dropped, one undo back (${off.join('; ') || 'all'})`);
  }

  // Where the text area of the A4 page a 120px frame's middle lies on lets it stand, `y` down the editor.
  const onPage = async (y) => {
    const [head, foot] = await ed('const s = getComputedStyle(ed.view.dom); return [parseFloat(s.paddingTop), parseFloat(s.paddingBottom)];');
    const page0 = Math.floor((y + 60) / 1143) * 1143;
    return Math.max(page0 + head, Math.min(y, page0 + 1122.5 - foot - 120));
  };

  // Another wrap keeps a frame where it shows, over the text and back beside it, as near as a wrapped
  // one can stand, on a later page than its paragraph starts on too (`lead` lines above it); a side
  // picked against its place takes that side's edge. One undo each, which shows it where it was.
  for (const type of ['image', 'textBox']) {
    const doc = ({ lead = 0, ...attrs }) => ({ type: 'doc', content: [...Array(lead).fill(para('x')), para('Lorem ipsum dolor sit amet '.repeat(16)), { type: 'paragraph', content: [
      { type, attrs: { ...(type === 'image' ? { src: PNG } : {}), width: 160, height: 120, ...attrs }, ...(type === 'image' ? {} : { content: [para('Box')] }) },
      { type: 'text', text: 'Beside the frame '.repeat(lead ? 160 : 20) }] }, ...Array(3).fill(para('Lorem ipsum dolor sit amet '.repeat(16)))] });
    // In the editor, which a selection may scroll; `short` of the column's right edge, whatever margins the page has.
    const outline = () => ed(`const h = ed.view.dom.getBoundingClientRect(), pad = parseFloat(getComputedStyle(ed.view.dom).paddingRight) * h.width / ed.view.dom.offsetWidth, r = ed.view.dom.querySelector('.${type === 'image' ? 'image' : 'textbox'}-rotor').getBoundingClientRect(); return { x: r.left - h.left, y: r.top - h.top, short: h.right - pad - r.right };`);
    const off = [], free = { wrap: 'through', inFront: true };
    for (const [attrs, ...picks] of [
      [{ wrap: 'right' }, 'front', 'right', 'behind', 'topBottom'],
      [{ wrap: 'topBottom', wrapOffsetY: 0.5 }, 'front', 'topBottom'],
      [{ wrap: 'left', wrapOffset: 3, wrapOffsetY: 1.5 }, 'topBottom', 'left'],
      [{ wrap: 'right', wrapOffsetY: 1, rotation: 30 }, 'front', 'right'],
      [{ ...free, wrapOffset: 3, wrapOffsetY: 7 }, 'left', 'behind'],
      [{ ...free, wrapOffset: 3, wrapOffsetY: -2 }, 'topBottom', 'front'],
      [{ ...free, wrapOffset: 3, wrapOffsetY: 7 }, 'right!'],
      [{ ...free, wrapOffset: 3, wrapOffsetY: 14, lead: 38 }, 'topBottom'],
      // A picture's band is centred, a box stands at its start.
      type === 'image' ? [{ anchorPage: 1, ...free, wrapOffset: 4, wrapOffsetY: 9 }, 'left'] : [{ wrap: 'topBottom', width: 280 }, 'right!'],
    ]) {
      await load(doc(attrs));
      const b = await outline();
      for (const pick of picks) {
        const was = await json(), choice = pick.replace('!', ''), stood = await outline();
        await ed(`let p; ed.state.doc.descendants((n, q) => { if (n.type.name === '${type}') p = q; }); ed.chain().focus().setNodeSelection(p).run();`);
        await quiet(150);
        const menu = page.locator('.image-toolbar, .tb-toolbar').locator('[data-cmd="wrapMenu"]');
        if (!(await menu.count())) await page.locator('.bar-tab').click();
        await menu.click();
        await page.locator(`.island-menu [data-cmd="wrap-${choice}"]`).click();
        await quiet(300);
        const now = await outline(), then = await json(), dx = now.x - b.x, y = attrs.lead ? await onPage(b.y) : b.y;
        await undoAll(1);
        const back = await outline(), undone = (await json()) === was && Math.hypot(back.x - stood.x, back.y - stood.y) < 2;
        await page.keyboard.press(`${MOD}+Shift+z`);
        await quiet();
        if (Math.abs(pick === choice ? dx : now.short) > 3 || Math.abs(now.y - y) > 3 || !undone || (await json()) !== then) off.push(`${JSON.stringify(attrs)} ${pick}: ${Math.round(dx)}/${Math.round(now.y - y)}, ${Math.round(now.short)} from the edge, undo ${undone}`);
      }
    }
    check(!off.length, `another wrap keeps the ${type} where it shows, one undo each (${off.join('; ') || 'all'})`);
  }

  // Top and bottom picked for a frame over a later page, or a band dragged there, stands where it showed:
  // moved into the page's text area. Any spacing, on the app's own page and on a file's with wider
  // margins; `rest` blocks follow, or a short paragraph, so that no text is on the page it shows on.
  for (const [setup, file] of [['the default page', null], ["a file's page", 'docs/showcase/thesis.docx']]) for (const type of ['image', 'textBox']) {
    const off = [];
    if (type === 'image') {
      if (file) await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, file));
      else {
        await page.evaluate(() => localStorage.clear());
        await page.reload({ waitUntil: 'load' });
      }
      await page.waitForFunction((f) => document.querySelector('.tiptap') && (!f || document.querySelector('.tiptap').textContent.trim()), file);
      await settle(page, true);
    }
    for (const [lineHeight, spaceAfter] of type === 'image' ? [['1', 0], ['1.5', 0], ['1', 8], ['1.5', 8]] : [['1.5', 8]]) {
      for (const drag of [false, true]) for (const [lead, y, rest = 3] of drag ? [[30, 500]] : [[24, 0.3], [34, 14], [36, 18], [38, 14], ...(spaceAfter ? [] : [[24, 14, 0]])]) {
        const spaced = (n) => ({ ...n, attrs: { lineHeight, spaceBefore: 0, spaceAfter } });
        await load({ type: 'doc', content: [...Array(lead).fill(spaced(para('x'))), spaced(para('Lorem ipsum dolor sit amet '.repeat(16))), spaced({ type: 'paragraph', content: [
          { type, attrs: { ...(type === 'image' ? { src: PNG } : {}), width: 160, height: 120, ...(drag ? { wrap: 'topBottom', wrapOffset: 3 } : { wrap: 'through', inFront: true, wrapOffset: 3, wrapOffsetY: y }) }, ...(type === 'image' ? {} : { content: [para('Box')] }) },
          { type: 'text', text: 'Beside the frame '.repeat(rest ? 160 : 20) }] }), ...Array(rest).fill(spaced(para('Lorem ipsum dolor sit amet '.repeat(16))))] });
        const rotor = `.${type === 'image' ? 'image' : 'textbox'}-rotor`;
        const top = () => ed(`return ed.view.dom.querySelector('${rotor}').getBoundingClientRect().top - ed.view.dom.getBoundingClientRect().top;`);
        const was = await json();
        let b = await top();
        const foot = await ed('const h = ed.view.dom.getBoundingClientRect(), all = [...ed.view.dom.querySelectorAll("p")]; return all.at(-1).getBoundingClientRect().bottom - h.top;');
        if (drag) {
          // Clear of the pane's edges, where a drag scrolls along.
          await ed(`const pane = ed.view.dom.closest('.editor'); pane.scrollTop += ed.view.dom.querySelector('${rotor}').getBoundingClientRect().top - pane.getBoundingClientRect().top - 60;`);
          await quiet();
          const r = await page.locator(`.tiptap ${rotor}`).first().boundingBox();
          const x = r.x + 80, at = type === 'image' ? r.y + 60 : r.y + 1;
          await page.mouse.move(x, at);
          await page.mouse.down();
          await page.mouse.move(x, at + y, { steps: 10 });
          await page.mouse.up();
          b += y;
        } else {
          await ed(`let p; ed.state.doc.descendants((n, q) => { if (n.type.name === '${type}') p = q; }); ed.chain().focus().setNodeSelection(p).run();`);
          await quiet(150);
          const menu = page.locator('.image-toolbar, .tb-toolbar').locator('[data-cmd="wrapMenu"]');
          if (!(await menu.count())) await page.locator('.bar-tab').click();
          await menu.click();
          await page.locator('.island-menu [data-cmd="wrap-topBottom"]').click();
        }
        await quiet(drag ? 1000 : 600);
        const now = await top(), want = Math.min(await onPage(b), await onPage(Math.floor(foot / 1143) * 1143 + 1000));
        await undoAll(1);
        if (Math.abs(now - want) > 3 || (await json()) !== was) off.push(`${lineHeight}/${spaceAfter} ${drag ? 'drag' : `${lead}/${y}${rest ? '' : ' alone'}`}: ${Math.round(now)} for ${Math.round(want)}`);
      }
    }
    check(!off.length, `a band on a later page stands where the ${type} showed, at any spacing, on ${setup} (${off.join('; ') || 'all'})`);
  }

  // A picture dragged away and back by the mouse stays under the box lying over it.
  {
    await load({ type: 'doc', content: [para('Lorem ipsum dolor sit amet '.repeat(8)), { type: 'paragraph', content: [
      { type: 'image', attrs: { src: PNG, width: 260, height: 180, wrap: 'left' } },
      { type: 'textBox', attrs: { width: 90, height: 40, wrap: 'through', inFront: true, wrapOffset: 1, wrapOffsetY: 1, fillColor: '#ffff00' }, content: [para('Over')] },
      { type: 'text', text: 'Beside the picture '.repeat(60) }] }, para('After')] });
    const box = (sel) => page.locator(`.tiptap-host ${sel}`).first().boundingBox();
    const onTop = async () => { const b = await box('.textbox-node'); return page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.textbox-node, .image-node')?.className.split(' ')[0] ?? 'text', [b.x + b.width - 6, b.y + 6]); };
    // The middle of the picture's foot goes to `x`, `y`.
    const dragTo = async (x, y) => {
      const p = await box('.image-node');
      await page.mouse.move(p.x + p.width / 2, p.y + p.height - 15);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 10 });
      await quiet(100);
      await page.mouse.up();
      await quiet();
    };
    const p0 = await box('.image-node'), seen = [await onTop()];
    await dragTo(p0.x + 450, p0.y + 200);
    await dragTo(p0.x + p0.width / 2, p0.y + 40);
    const p1 = await box('.image-node'), b1 = await box('.textbox-node');
    seen.push(await onTop());
    const over = b1.x < p1.x + p1.width && b1.y < p1.y + p1.height && b1.y + b1.height > p1.y;
    check(over && seen.every((s) => s === 'textbox-node'), `a picture dragged away and back stays under the box over it (${over}, ${seen.join(' ')})`);
  }

  // The floating picture toolbar: every field of its menus, a wrap and a stacking choice.
  {
    const pic = (alt, attrs) => ({ type: 'image', attrs: { src: PNG, width: 120, height: 90, alt, ...attrs } });
    await load({ type: 'doc', content: [para('Lorem ipsum dolor sit amet '.repeat(8)),
      { type: 'paragraph', content: [pic('main', { wrap: 'through', inFront: false, wrapOffset: 2, wrapOffsetY: 1 }),
        pic('other', { wrap: 'through', inFront: false, wrapOffset: 3, wrapOffsetY: 1.5 }), { type: 'text', text: 'Beside the pictures '.repeat(10) }] }, para('After')] });
    const start = await json();
    const attrs = () => ed(`let r = null; ed.state.doc.descendants((n) => { if (n.attrs.alt === 'main') r = n.attrs; }); return JSON.stringify({ ...r, src: 0 });`);
    const select = async () => { await ed(`let p = null; ed.state.doc.descendants((n, pos) => { if (n.attrs.alt === 'main') p = pos; }); ed.chain().focus().setNodeSelection(p).run();`); await quiet(150); };
    const openMenu = async (menu) => { await select(); await page.locator(`.image-toolbar [data-cmd="${menu}"]`).click(); };
    const field = (cmd) => page.locator(`.island-menu label[data-cmd="${cmd}"] input`);
    const bad = [];
    let steps = 0;
    const setEach = async (menu, delta = {}) => {
      await openMenu(menu);
      const cmds = await page.locator('.island-menu label[data-cmd] input:not([type=checkbox]):not(:disabled)')
        .evaluateAll((els) => els.map((e) => e.closest('[data-cmd]').dataset.cmd));
      await escape();
      for (const cmd of cmds) {
        await openMenu(menu);
        const v0 = parseFloat(await field(cmd).inputValue());
        const v1 = String(Math.round(((isNaN(v0) ? 0 : v0) + (delta[cmd] ?? 1)) * 100) / 100);
        const was = await attrs();
        await field(cmd).fill(v1);
        await field(cmd).press('Enter');
        await quiet();
        await escape();
        const changed = (await attrs()) !== was;
        if (changed) steps++;
        await openMenu(menu);
        const shown = await field(cmd).inputValue();
        await escape();
        if (!changed || !near(shown, v1)) bad.push(`${cmd} ${v0}→${v1}: shown ${shown}, changed ${changed}`);
      }
      return cmds.length;
    };
    const fields = [await setEach('cropMenu'), await setEach('positionMenu', { 'framePos-x': 0.5, 'framePos-y': 0.5 }),
      await setEach('pictureSizeMenu', { 'picture-rotation': 15 })];
    // Over the other picture, then a band with its gaps; each choice one step.
    const choose = async (menu, cmd, key) => {
      const was = JSON.parse(await attrs())[key];
      await openMenu(menu);
      await page.locator(`.island-menu [data-cmd="${cmd}"]`).click();
      await quiet();
      await escape();
      const now = JSON.parse(await attrs())[key];
      if (now === was) bad.push(`${cmd}: ${key} stays ${was}`); else steps++;
    };
    await choose('orderMenu', 'order-forward', 'zIndex');
    await choose('wrapMenu', 'wrap-topBottom', 'wrap');
    fields.push(await setEach('wrapMenu'));
    await undoAll(steps);
    const back = (await json()) === start;
    check(!bad.length && back && fields.every((n) => n >= 2),
      `every field of the picture toolbar's menus applies and shows again, ${steps} undos give the document back (${fields.join('/')} fields; ${bad.join('; ') || 'all shown'}; back ${back})`);
  }

  // The ribbon's Position menu on a picture and a box sharing their paragraph with text: each
  // offset, reference and anchor applies, shows again and is one undo step; a new anchor or
  // reference leaves the frame where it stands; lines inserted above move a frame anchored
  // in its paragraph and leave one anchored to its page.
  {
    const frames = { picture: { type: 'image', attrs: { src: PNG, width: 120, height: 90, alt: 'P' } },
      box: { type: 'textBox', attrs: { width: 140, height: 80, alt: 'P' }, content: [para('box')] } };
    const bad = [];
    for (const [kind, frame] of Object.entries(frames)) {
      await load({ type: 'doc', content: [para('Lorem ipsum dolor sit amet '.repeat(8)), { type: 'paragraph', content: [{ type: 'text', text: 'abc ' },
        { ...frame, attrs: { ...frame.attrs, wrap: 'through', inFront: true, wrapOffset: 2, wrapOffsetY: 1 } }, { type: 'text', text: 'Beside the frame '.repeat(12) }] }] });
      const start = await json();
      const pos = () => ed(`let p = null; ed.state.doc.descendants((n, at) => { if (n.attrs.alt === 'P' && p == null) p = at; }); return p;`);
      // Against the editor, not the window: a step may scroll the view.
      const box = async () => ed(`const r = ed.view.nodeDOM(a).getBoundingClientRect(), h = ed.view.dom.getBoundingClientRect(); return [r.left - h.left, r.top - h.top];`, await pos());
      const open = async () => {
        await ed(`ed.chain().focus().setNodeSelection(a).run()`, await pos());
        await quiet(150);
        await page.locator('.ribbon-tab', { hasText: /Format$/ }).first().click();
        await page.locator('.ribbon [data-cmd="positionMenu"]').click();
      };
      const item = (cmd) => page.locator(`.ribbon-menu [data-cmd="${cmd}"] :is(input, select)`);
      let steps = 0;
      // Offsets first, then the reference and anchor choices (the last one ends on the page where a picture can).
      for (const [cmd, value, stays] of [['framePos-x', '2.5'], ['framePos-y', '1.5'], ['framePos-from', 'margin', true], ['framePos-from', 'page', true], ['framePos-from', 'paragraph', true],
        ['frameAnchor', 'page', true], ['frameAnchor', 'paragraph', true], ['frameAnchor', 'page', true]]) {
        await open();
        const f = item(cmd);
        if (await f.isDisabled() || (await f.inputValue()) === value || !(await f.evaluate((e, v) => e.tagName !== 'SELECT' || [...e.options].some((o) => o.value === v), value))) { await escape(); continue; }
        const was = await json(), at = await box();
        if (cmd === 'framePos-x' || cmd === 'framePos-y') { await f.fill(value); await f.press('Enter'); } else await f.selectOption(value);
        await quiet(400);
        const shown = await item(cmd).inputValue(), now = await box();
        await escape();
        if ((await json()) === was || (stays ? shown !== value : !near(shown, value))) bad.push(`${kind} ${cmd}=${value}: shown ${shown}`);
        else steps++;
        if (stays && Math.hypot(now[0] - at[0], now[1] - at[1]) > 1.5) bad.push(`${kind} ${cmd}=${value} moved it by ${Math.round(now[0] - at[0])},${Math.round(now[1] - at[1])}`);
      }
      const anchored = JSON.parse(await json()).content.some((b) => (b.content ?? []).some((n) => n.attrs?.anchorPage));
      const at = await box();
      await ed(`ed.chain().insertContentAt(0, [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }, { type: 'paragraph' }]).run()`);
      await ed('ed.commands.focus()');
      await quiet(500);
      const dy = (await box())[1] - at[1];
      if (anchored ? Math.abs(dy) > 1 : dy < 20) bad.push(`${kind} ${anchored ? 'on its page' : 'in its paragraph'} moved ${Math.round(dy)}px for two lines above`);
      await undoAll(steps + 1);
      if ((await json()) !== start) bad.push(`${kind}: ${steps + 1} undos do not give the document back`);
    }
    check(!bad.length, `the ribbon's Position menu applies each field as one undo step, a new anchor or reference keeps a picture or box in place, and a page anchor holds when text moves (${bad.join('; ') || 'all held'})`);

    // A wrapped frame's arrows and offsets count from where it shows: a step moves it by that step alone,
    // and its shown place typed back leaves it there.
    const off = [], deg = (rotation) => ({ wrap: 'right', wrapOffsetY: 1, rotation });
    for (const [name, kind, attrs] of [['turned right box', 'box', deg(30)], ['turned right picture', 'picture', deg(90)], ['band box', 'box', { wrap: 'topBottom' }],
      ['band box at the right', 'box', { wrap: 'topBottom', wrapAlign: 'right', wrapOffsetY: 1 }], ['band picture', 'picture', { wrap: 'topBottom', wrapOffsetY: 1 }]]) {
      await load({ type: 'doc', content: [para('Lorem ipsum dolor '.repeat(8)), { type: 'paragraph', content: [{ ...frames[kind], attrs: { ...frames[kind].attrs, ...attrs } }, { type: 'text', text: 'Beside the frame '.repeat(12) }] }] });
      const place = () => ed(`const r = ed.view.dom.querySelector('.image-rotor, .textbox-rotor').getBoundingClientRect(), h = ed.view.dom.getBoundingClientRect(); return [r.left - h.left, r.top - h.top];`);
      const moved = async (what, dx, dy, act) => {
        await ed(`let p; ed.state.doc.descendants((n, at) => { if (n.attrs.alt === 'P') p = at; }); ed.chain().focus().setNodeSelection(p).run();`);
        const was = await place();
        await act();
        await quiet(150);
        const now = await place(), d = [now[0] - was[0] - dx, now[1] - was[1] - dy];
        if (Math.hypot(...d) > 1.5) off.push(`${name} ${what}: ${d.map(Math.round)}px off`);
      };
      const typeBack = (cmd) => async () => {
        await page.locator('.ribbon-tab', { hasText: /Format$/ }).first().click();
        await page.locator('.ribbon [data-cmd="positionMenu"]').click();
        const f = page.locator(`.ribbon-menu [data-cmd="${cmd}"] input`), v = await f.inputValue();
        await f.fill('');
        await f.fill(v);
        await f.press('Enter');
        await escape();
      };
      await moved('x typed', 0, 0, typeBack('framePos-x'));
      await ed('ed.commands.undo()');
      await moved('down', 0, 3.78, () => page.keyboard.press('ArrowDown'));
      const right = name === 'band box';
      await moved('across', right ? 3.78 : -3.78, 0, () => page.keyboard.press(right ? 'ArrowRight' : 'ArrowLeft'));
      await moved('y typed', 0, 0, typeBack('framePos-y'));
    }
    check(!off.length, `an arrow moves a wrapped frame by its step and its shown offset typed back leaves it there (${off.join('; ') || '5 frames'})`);
  }

  // Enter ahead of a wrapped box counted from the page leaves it where it stands.
  {
    const seen = [];
    for (const wrap of ['left', 'topBottom']) {
      await load({ type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'textBox', attrs: { width: 150, height: 90, wrap, wrapOffsetY: 4.5, wrapFromPage: true }, content: [para('inside')] }] }, para('End')] });
      await ed('ed.chain().focus().setTextSelection(1).run();');
      for (let i = 0; i < 7; i++) await page.keyboard.press('Enter');
      await page.keyboard.type('Dear');
      await quiet(900);
      seen.push(await ed(`const b = ed.view.dom.querySelector('.textbox-rotor').getBoundingClientRect(), h = ed.view.dom.getBoundingClientRect();
        return ((b.top - h.top) / (h.width / ed.view.dom.offsetWidth)) * 2.54 / 96;`));
    }
    check(seen.every((v) => Math.abs(v - 4.5) < 0.1), `a box placed from the page stays there as Enter is pressed ahead of it (${seen.map((v) => v.toFixed(2)).join(', ')} cm)`);
  }

  // A wrapped box counted from the page: there on its anchor's page as text above moves it on, a
  // paragraph split over the break included; a new reference keeps it; a click lands in its text.
  {
    const bad = [];
    const long = para('Lorem ipsum dolor sit amet consectetur '.repeat(20));
    for (const wrap of ['left', 'topBottom']) {
      await load({ type: 'doc', content: [para('First'), { type: 'paragraph', content: [
        { type: 'textBox', attrs: { width: 150, height: 90, wrap, wrapOffsetY: 15, wrapFromPage: true }, content: [para('inside')] }, ...long.content] }, long, long, long] });
      const y = () => ed(`const b = ed.view.dom.querySelector('.textbox-rotor').getBoundingClientRect(), h = ed.view.dom.getBoundingClientRect();
        return (((b.top - h.top) / (h.width / ed.view.dom.offsetWidth)) % 1143) * 2.54 / 96;`);
      const at = async (what) => { await quiet(900); const v = await y(); if (Math.abs(v - 15) > 0.1) bad.push(`${wrap} ${what}: ${v.toFixed(2)} cm`); };
      await at('opened');
      for (let i = 0; i < 9; i++) {
        await ed('ed.commands.insertContentAt(1, a)', 'Lorem ipsum dolor sit amet consectetur '.repeat(i < 5 ? 25 : 5));
        await quiet(900);
        // Past its place on the first page the anchor's line holds it.
        if (i > 5) await at(`text above ${i}`);
      }
      await undoAll(9);
      await at('undone');
      for (const from of ['margin', 'paragraph', 'margin', 'page']) {
        await ed(`let p = null; ed.state.doc.descendants((n, pos) => { if (n.type.name === 'textBox') p = pos; }); ed.chain().focus().setNodeSelection(p).run();`);
        await quiet(150);
        await page.locator('.ribbon-tab', { hasText: /Format$/ }).first().click();
        await page.locator('.ribbon [data-cmd="positionMenu"]').click();
        await page.locator('.ribbon-menu [data-cmd="framePos-from"] select').selectOption(from);
        await at(`from ${from}`);
        await escape();
      }
      await ed('ed.commands.setTextSelection(1)');
      await page.locator('.tiptap .textbox-content p').first().click();
      await quiet();
      if ((await ed('return ed.state.selection.$from.parent.textContent')) !== 'inside') bad.push(`${wrap}: a click misses its text`);
    }
    check(!bad.length, `a wrapped box counted from the page stays there while text above grows, after undo and with a new reference, and takes clicks (${bad.join('; ') || 'all held'})`);
  }

  // A floating table its file sets at the middle or bottom of the page stays there as its text
  // grows and through undo, and page 2's text starts as far below its sheet's top as page 1's
  // (the margins are those of the document opened before).
  {
    const bad = [];
    const cell = (t) => ({ type: 'tableCell', content: [para(t)] });
    for (const [align, share] of [['center', 0.5], ['bottom', 1]]) {
      await load({ type: 'doc', content: [para('First'), { type: 'paragraph', content: [{ type: 'textBox',
        attrs: { width: 220, wrap: 'left', wrapFromPage: true, borderWidth: 0, paddingCm: 0, frameAlign: { v: { from: 'page', align, at: '|true|||' } } },
        content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('A'), cell('B')] }] }] }] }, ...Array.from({ length: 70 }, (_, i) => para(`Line ${i}`))] });
      const at = async (what) => {
        await quiet(900);
        const [stands, first, next, tall] = await ed(`const dom = ed.view.dom, h = dom.getBoundingClientRect(), z = h.width / dom.offsetWidth;
          const t = dom.querySelector('.textbox-node table').getBoundingClientRect(), y = (r) => (r - h.top) / z;
          const p = [...dom.querySelectorAll(':scope > p')].map((e) => y(e.getBoundingClientRect().top));
          return [(y(t.top) + (t.height / z) * a) / 1123, p[0], p.find((v) => v > 1123) - 1143, t.height / z];`, share);
        if (Math.abs(stands - share) > 0.003 || Math.abs(next - first) > 6) bad.push(`${align} ${what}: at ${stands.toFixed(3)} of the page, page 1 from ${first.toFixed(1)}px, page 2 from ${next.toFixed(1)}px`);
        return tall;
      };
      const low = await at('opened');
      // By command: at the bottom of the page the footer's zone takes the click.
      await ed("let p = null; ed.state.doc.descendants((n, pos) => { if (p == null && n.type.name === 'tableCell') p = pos; }); ed.chain().focus().setTextSelection(p + 3).run();");
      for (let i = 0; i < 3; i++) { await page.keyboard.press('Enter'); await page.keyboard.type('more'); }
      if ((await at('typed')) < low + 30) bad.push(`${align}: the table did not grow`);
      // Typing groups by its pace and Enter capitalises the word, so undo goes on until both are gone.
      for (let i = 0; i < 8 && await ed("return /more/i.test(ed.getText());"); i++) await undoAll(1);
      if (Math.abs((await at('undone')) - low) > 1) bad.push(`${align}: undo left it grown`);
    }
    // One on every page of a longer document: each gap follows from the pages before it.
    await load({ type: 'doc', content: Array.from({ length: 14 }, (_, i) => [
      { type: 'paragraph', attrs: { breakBefore: i % 2 ? 'page' : null, spaceBefore: 12 }, content: [{ type: 'text', text: `Part ${i}` }] },
      { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 220, wrap: 'left', wrapFromPage: true, borderWidth: 0, paddingCm: 0,
        frameAlign: { v: { from: 'page', align: i % 2 ? 'bottom' : 'center', at: '|true|||' } } }, content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('A'), cell('B')] }] }] },
      { type: 'text', text: 'Text beside the table. '.repeat(20) }] }, ...Array.from({ length: 11 }, () => para('Text that runs past the table. '.repeat(9)))]).flat() });
    await quiet(1500);
    // A page's first line stands up to half its extra leading above the margin; a gap off is a line.
    const off = await ed('return ed.view.dom.pageBreakDebug().problems.filter((p) => /^block/.test(p) && !(parseFloat((/starts ([\\d.]+)px into the top/.exec(p) ?? [])[1]) < 4));');
    if (off.length) bad.push(`one on every page: ${off.slice(0, 2).join(', ')}`);
    check(!bad.length, `a floating table centred on its page or at the bottom stays so while its text grows and is undone (${bad.join('; ') || 'both held'})`);
  }

  // So does a growing text box, whose place was worked out for the height its file wrote (30px);
  // given another height or resized by a handle it stays aligned.
  {
    const bad = [];
    for (const [align, share, y] of [['center', 0.5, 14.453], ['bottom', 1, 28.906]]) {
      await load({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', content: Array.from({ length: 5 }, (_, i) => para(`Row ${i}`)),
        attrs: { width: 220, wrap: 'through', inFront: true, wrapOffset: 4, wrapOffsetY: y, wrapFromPage: true, frameAlign: { v: { from: 'page', align, at: `${y}|true||||`, size: 30 } } } }] }, para('Text')] });
      const at = async (what) => {
        await quiet(500);
        const [top, tall] = await ed(`const h = ed.view.dom.getBoundingClientRect(), z = h.width / ed.view.dom.offsetWidth, r = ed.view.dom.querySelector('.textbox-rotor').getBoundingClientRect();
          return [(r.top - h.top) / z, r.height / z];`);
        if (Math.abs(top + tall * share - 1123 * share) > 2) bad.push(`${align} ${what}: ${top.toFixed(1)} + ${tall.toFixed(1)}`);
        return [top, tall];
      };
      const [, low] = await at('opened');
      await ed("ed.chain().focus().setTextSelection(ed.state.doc.firstChild.nodeSize - 4).run();");
      for (let i = 0; i < 3; i++) { await page.keyboard.press('Enter'); await page.keyboard.type('more'); }
      if ((await at('typed'))[1] < low + 30) bad.push(`${align}: the box did not grow`);
      for (let i = 0; i < 8 && await ed("return /more/i.test(ed.getText());"); i++) await undoAll(1);
      await at('undone');
      await ed('ed.chain().setNodeSelection(1).setTextBoxAttrs({ height: 300 }).run();');
      if ((await at('height set'))[1] < low + 20) bad.push(`${align}: the height was not set`);
      await undoAll(1);
      await at('height undone');
      if (share === 1) continue;
      await ed('ed.commands.setNodeSelection(1)');
      await quiet(200);
      const h = await page.locator('.tiptap .textbox-node .image-resize-s').boundingBox();
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(h.x + h.width / 2, h.y + 40, { steps: 4 });
      await page.mouse.up();
      if ((await at('resized'))[1] < low + 20) bad.push(`${align}: the handle did not resize it`);
    }
    check(!bad.length, `a growing text box centred on its page or at the bottom stays so while its text grows and is undone, and at another size (${bad.join('; ') || 'all held'})`);
  }

  await heldEdges(page, check, MOD);

  // The table properties dialog, in each length unit (inch by default: the rest of the run is in cm): every field and list of the table, row,
  // column and cell tabs, then a double diagonal from the borders tab.
  for (const unit of units) {
    if (unit !== 'cm') {
      await page.evaluate((u) => localStorage.setItem('edentext-length-unit', u), unit);
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.tiptap');
    }
    const cell = (t) => ({ type: 'tableCell', content: [para(t)] });
    await load({ type: 'doc', content: [para('Before'), { type: 'table', content: [
      { type: 'tableRow', content: [cell('a1'), cell('12.5'), cell('c1')] }, { type: 'tableRow', content: [cell('a2'), cell('7'), cell('c2')] }] }, para('After')] });
    const start = await json();
    const dialog = page.locator('dialog[open]:has([data-tab])');
    const target = page.locator('.tiptap table td').nth(1);
    const open = async (tab) => {
      await target.click({ button: 'right' });
      await page.getByRole('menuitem', { name: /Table properties/i }).click({ timeout: 3000 });
      await dialog.locator(`[data-tab="${tab}"]`).click();
    };
    const close = async () => { await dialog.getByRole('button', { name: 'OK', exact: true }).click(); await quiet(150); };
    const pane = () => dialog.locator('.panes > :not(.off)');
    const bad = [];
    let steps = 0, tried = 0;
    await target.click();
    for (const tab of ['table', 'row', 'column', 'cell']) {
      await open(tab);
      const count = await pane().locator('input[type=text], select').count();
      await close();
      for (let i = 0; i < count; i++) {
        await open(tab);
        const f = pane().locator('input[type=text], select').nth(i);
        const info = await f.evaluate((e) => ({ off: e.disabled, tag: e.tagName, value: e.value,
          options: e.tagName === 'SELECT' ? [...e.options].filter((o) => !o.disabled).map((o) => o.value) : null }));
        if (info.off) { await close(); continue; }
        const was = await json();
        let want;
        if (info.options) await f.selectOption(want = info.options[(info.options.indexOf(info.value) + 1) % info.options.length]);
        else {
          want = String(Math.round(((parseFloat(info.value) || 0.5) + (unit === 'in' ? 0.2 : 0.5)) * 100) / 100);
          await f.fill(want);
          await f.press('Tab');
        }
        await quiet();
        await close();
        tried++;
        // A value the table refuses (a width past the column it fills) is shown as it stands.
        if ((await json()) === was) {
          await open(tab);
          const kept = await pane().locator('input[type=text], select').nth(i).inputValue();
          await close();
          if (kept !== info.value) bad.push(`${tab} #${i} refused ${want}: shown ${kept}, not ${info.value}`);
          continue;
        }
        steps++;
        const reopened = await open(tab).then(() => true, () => false);
        const shown = reopened ? await pane().locator('input[type=text], select').nth(i).inputValue() : 'no dialog';
        if (reopened) await close(); else await escape();
        // Each change undone at once, so the next field meets the table as it began.
        await undoAll(1);
        const undone = (await json()) === was;
        if ((info.options ? shown !== want : !near(shown, want)) || !undone) bad.push(`${tab} #${i} ${info.value}→${want}: shown ${shown}, undone ${undone}`);
      }
    }
    await open('borders');
    await pane().locator('select').first().selectOption('double');
    await pane().locator('[data-diagonal="diagonalDown"]').click();
    await quiet();
    await close();
    const diagonal = await ed(`let d = null; ed.state.doc.descendants((n) => { if (n.type.name === 'tableCell' && n.attrs.diagonalDown) d = n.attrs.diagonalDown; }); return d;`);
    await open('borders');
    const lit = await pane().locator('[data-diagonal="diagonalDown"]').getAttribute('aria-pressed');
    await close();
    await undoAll(1);
    const back = (await json()) === start;
    check(!bad.length && back && steps > tried / 2 && /double/.test(diagonal ?? '') && lit === 'true',
      `the table properties dialog in ${unit} shows what it applied and an undo takes each back (${steps} of ${tried} applied; ${bad.join('; ') || 'all shown'}; diagonal ${diagonal} lit ${lit}; back ${back})`);
  }
  if (units.some((u) => u !== 'cm')) {
    await page.evaluate(() => localStorage.setItem('edentext-length-unit', 'cm'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
  }

  // The floating table bar sits where it covers no line with content: above the table where
  // that is free, else under it where that is free and in view, else above, opened there by
  // the tab beside the table.
  {
    const cell = (t) => ({ type: 'tableCell', content: [para(t)] });
    const table = { type: 'table', content: [{ type: 'tableRow', content: [cell('x'), cell('y')] }] };
    const blank = { type: 'paragraph' };
    const box = { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 240, height: 90 }, content: [para('Boxed words')] }] };
    const pic = { type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 120, height: 90 } }] };
    const cases = [
      ['text both sides', [para('Above'), table, para('Below')], 'above', false],
      ['text above, blank line below', [para('Above'), table, blank], 'below', true],
      ['table at the page start', [table, para('Below')], 'above', true],
      ['text box above, text below', [box, table, para('Below')], 'above', false],
      ['picture above, text below', [pic, table, para('Below')], 'above', false],
      ['blank lines above, text below', [para('Intro'), blank, blank, blank, table, para('Below')], 'above', true],
    ];
    const bad = [];
    for (const [name, content, want, clear] of cases) {
      await load({ type: 'doc', content });
      await page.evaluate(() => document.querySelector('.tiptap table').scrollIntoView({ block: 'center' }));
      await ed(`let p = 0; ed.state.doc.descendants((n, pos) => { if (!p && n.type.name === 'tableCell') p = pos + 2; }); ed.chain().focus().setTextSelection(p).run();`);
      await quiet(300);
      if (await page.locator('.bar-tab').count()) await page.locator('.bar-tab').hover();
      await page.waitForSelector('.table-toolbar', { timeout: 3000 }).catch(() => {});
      await quiet(300);
      const got = await page.evaluate(() => {
        const el = document.querySelector('.table-toolbar');
        if (!el) return { side: 'none', hits: [] };
        const bar = el.getBoundingClientRect();
        const t = document.querySelector('.tiptap table').getBoundingClientRect();
        const rects = [];
        const walk = document.createTreeWalker(document.querySelector('.tiptap'), NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode());) {
          if (!n.textContent.trim() || n.parentElement.closest('table')) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          for (const q of r.getClientRects()) rects.push([n.textContent.trim().slice(0, 12), q]);
        }
        for (const e of document.querySelectorAll('.tiptap img, .tiptap .textbox-node, .tiptap .formula')) rects.push([e.tagName, e.getBoundingClientRect()]);
        const hits = rects.filter(([, r]) => r.width && r.height && r.bottom > bar.top + 1 && r.top < bar.bottom - 1
          && r.right > bar.left && r.left < bar.right).map(([what]) => what);
        const side = bar.bottom <= t.top + 1 ? 'above' : bar.top >= t.bottom - 1 ? 'below' : 'over';
        return { side, hits };
      });
      if (got.side !== want || (clear && got.hits.length)) bad.push(`${name}: ${got.side}${got.hits.length ? ` over ${got.hits.join('/')}` : ''}`);
    }
    await page.keyboard.press('Escape');
    check(!bad.length, `the table bar sits on the side where it covers no text (${bad.join('; ') || `${cases.length} cases`})`);
  }

  // With text on both sides a tab beside the table or text box stands for its bar: the pointer
  // goes straight from the object to each line above and a click lands there; on the tab it
  // opens the bar, which goes once left. Selected cells, a selected frame and a bar that covers
  // nothing need no tab.
  {
    const cell = (t) => ({ type: 'tableCell', content: [para(t)] });
    const table = (rows) => ({ type: 'table', content: Array.from({ length: rows }, () => ({ type: 'tableRow', content: [cell('x'), cell('y')] })) });
    const box = (wrap, ...text) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 240, height: 60, wrap }, content: [para('x')] }, ...text] });
    const beside = { type: 'text', text: 'Words beside the frame that go on past its line. '.repeat(4) };
    const size = page.viewportSize(), bad = [];
    for (const [name, object, width] of [['table', table(3)], ['one row', table(1)], ['box', box('inline')], ['box on the right', box('right', beside)], ['table on a narrow window', table(3), 390], ['box on a narrow window', box('inline'), 390]]) {
      const say = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${name}, ${what}: ${JSON.stringify(got)}`); };
      const bar = page.locator('.table-toolbar, .tb-toolbar'), tab = page.locator('.bar-tab');
      const shown = async () => { await quiet(500); return [await bar.count(), await tab.count()]; };
      const inside = page.locator('.tiptap-host .tiptap :is(td, .textbox-node) p').first();
      await page.setViewportSize({ width: width ?? size.width, height: size.height });
      await load({ type: 'doc', content: [para('First words'), para('Above the object'), object, para('Below')] });
      for (const line of ['Above the object', 'First words']) {
        await inside.click();
        say('pressed', await shown(), [0, 1]);
        const from = await inside.boundingBox(), to = await page.locator('.tiptap-host .tiptap > p', { hasText: line }).boundingBox();
        await page.mouse.move(from.x + 5, from.y + from.height / 2);
        await page.mouse.move(to.x + 30, to.y + to.height / 2, { steps: 10 });
        await quiet(500);
        await page.mouse.down();
        await page.mouse.up();
        say(`click on ${line}`, await ed('return ed.state.selection.$head.parent.textContent'), line);
      }
      await inside.click();
      say('pressed once more', await shown(), [0, 1]);
      await tab.hover();
      say('on the tab', await shown(), [1, 1]);
      // On to the bar and into a menu of it, which stays with the pointer elsewhere.
      const b = await bar.boundingBox();
      await page.mouse.move(b.x + 40, b.y + b.height / 2, { steps: 5 });
      say('on the bar', await shown(), [1, 1]);
      const trigger = await bar.locator('[aria-haspopup]').last().elementHandle(), away = [size.width > 1000 && !width ? 5 : 380, size.height - 60];
      await trigger.click();
      await page.mouse.move(...away);
      say('menu open', await shown(), [1, 1]);
      // Closed by its own button: Escape in a text box would go on to select the box.
      await trigger.click();
      await page.mouse.move(...away);
      say('left', await shown(), [0, 1]);
      // A press closes the bar the pointer opened, for as long as it rests there.
      const arrow = async () => [...await shown(), await tab.getAttribute('aria-expanded'), await tab.evaluate((e) => getComputedStyle(e.querySelector('svg')).rotate)];
      const closed = await arrow();
      await tab.hover();
      const open = await arrow();
      await tab.click();
      const spot = await tab.boundingBox();
      await page.mouse.move(spot.x + spot.width / 2 + 2, spot.y + spot.height / 2);
      say('pressed again', await arrow(), closed);
      if (open[2] !== 'true' || open[3] === closed[3]) bad.push(`${name}, the arrow looks the same: ${open}`);
      await tab.click();
      say('a third press', await arrow(), open);
      await page.mouse.move(...away);
      say('left again', await shown(), [0, 1]);
      await ed(`let at = -1; ed.state.doc.descendants((n, pos) => { if (at < 0 && /tableCell|textBox/.test(n.type.name)) at = pos; });
        if (ed.state.doc.nodeAt(at).type.name === 'textBox') ed.commands.setNodeSelection(at); else ed.commands.setCellSelection({ anchorCell: at });`);
      say('selected', await shown(), [1, 0]);
      await load({ type: 'doc', content: [para('Intro'), ...Array(6).fill({ type: 'paragraph' }), object, para('Below')] });
      await inside.click();
      await page.keyboard.type('t');
      if (!width) say('blank lines above', await shown(), [1, 0]);
    }
    await page.setViewportSize(size);
    check(!bad.length, `a table's and a text box's bar leave the lines above free (${bad.join('; ') || 'all'})`);
  }

  // A document that begins with a table opens without the bar, which would lie over the
  // letterhead; a press in the table brings it, and one more document opened takes it away.
  {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const file = Buffer.from(zipSync(Object.fromEntries(Object.entries({
      '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      '_rels/.rels': `<Relationships xmlns="${REL}"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      'word/document.xml': `<w:document ${W}><w:body><w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="6000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Opened cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/></w:body></w:document>`,
    }).map(([name, xml]) => [name, strToU8(xml)]))));
    const bar = async () => { await quiet(1200); return page.locator('.table-toolbar').count(); };
    const cell = page.locator('.tiptap-host .tiptap td', { hasText: 'Opened cell' });
    const openFile = async () => {
      await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'table.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: file });
      await cell.waitFor({ timeout: 15000 });
      return bar();
    };
    const got = { opened: await openFile() };
    await cell.click();
    got.pressed = await bar();
    got.again = await openFile();
    await page.reload({ waitUntil: 'load' });
    await cell.waitFor({ timeout: 30000 });
    got.reloaded = await bar();
    await ed(`ed.commands.focus()`);
    await page.keyboard.press('End');
    got.typed = await bar();
    check(JSON.stringify(got) === '{"opened":0,"pressed":1,"again":0,"reloaded":0,"typed":1}', `a document opening with a table shows the table bar once the table is worked in (${JSON.stringify(got)})`);
  }

  // A double click on a column's border fits the column before it; the scale handle's drag
  // scales the table; one undo each.
  {
    const cell = (t) => ({ type: 'tableCell', content: [para(t)] });
    await load({ type: 'doc', content: [para('Before'), { type: 'table', content: [{ type: 'tableRow', content: [cell('x'), cell('y')] }] }, para('After')] });
    // As drawn: the attrs are weights, which a scale keeps.
    const widths = () => page.locator('.tiptap table td').evaluateAll((tds) => tds.map((td) => Math.round(td.getBoundingClientRect().width)).join('/'));
    const w0 = await widths();
    await page.evaluate(() => document.querySelector('.tiptap table').scrollIntoView({ block: 'center' }));
    await quiet(200);
    const first = await page.locator('.tiptap table td').first().boundingBox();
    for (const dx of [-6, -2]) await page.mouse.move(first.x + first.width + dx, first.y + first.height / 2);
    const armed = await page.waitForSelector('.tiptap.resize-cursor', { timeout: 3000 }).then(() => true, () => false);
    await page.mouse.dblclick(first.x + first.width - 2, first.y + first.height / 2);
    await quiet();
    const fitted = await widths();
    await undoAll(1);
    const fitUndone = await widths();
    const fitBack = fitUndone === w0;
    await page.locator('.tiptap table td').first().click();
    const handle = page.locator('.table-scale-handle');
    const h = await handle.boundingBox().catch(() => null);
    let scaled = 'no handle';
    if (h) {
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(h.x - 80, h.y + 20, { steps: 6 });
      await page.mouse.up();
      await quiet();
      scaled = await widths();
      await undoAll(1);
    }
    const scaleBack = (await widths()) === w0;
    const [a0] = w0.split('/').map(Number), [a1] = fitted.split('/').map(Number);
    check(armed && a1 < a0 && fitBack && scaled !== w0 && scaled !== 'no handle' && scaleBack,
      `a column border's double click fits its column and the scale handle scales the table, one undo each (${w0} → fit ${fitted}, armed ${armed}, undone ${fitUndone}; scaled ${scaled}, back ${scaleBack})`);
  }

  // Insert ▸ Blank Page adds two pages. Backspace joining the text into the empty block a break
  // stands before keeps the break; at the blank page's own start it takes its break alone.
  {
    const pages = () => page.evaluate(() => +(/of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '')?.[1] ?? 0));
    const blocks = () => ed(`return ed.state.doc.childCount + ':' + ed.state.doc.textContent`);
    const backspaceAt = async (index) => {
      await ed(`let pos = 0; for (let i = 0; i < a; i++) pos += ed.state.doc.child(i).nodeSize; ed.chain().focus().setTextSelection(pos + 1).run();`, index);
      await page.keyboard.press('Backspace');
      await quiet(800);
      return `${await blocks()} ${await pages()}p`;
    };
    await load({ type: 'doc', content: [para('One'), para('Two')] });
    const start = await json();
    await ed(`ed.chain().focus().setTextSelection(4).run()`);
    await page.getByRole('tab', { name: 'Insert', exact: true }).click();
    await page.locator('[data-cmd="blankPage"]').click();
    await quiet(800);
    const blank = `${await blocks()} ${await pages()}p`;
    const joined = await backspaceAt(3);
    const unbroken = await backspaceAt(1);
    await undoAll(3);
    const back = (await json()) === start;
    await page.getByRole('tab', { name: 'Home', exact: true }).click();
    check(blank === '4:OneTwo 3p' && joined === '3:OneTwo 3p' && unbroken === '3:OneTwo 2p' && back,
      `a blank page adds two pages; Backspace into a break's empty block keeps the break, at the blank page takes it alone (${blank}, ${joined}, ${unbroken}; back ${back})`);
  }

  // A run-through frame keeps its place through its paragraph's alignment, the ribbon's
  // buttons and their undo and redo: sampled every frame, it never strays from it, by no
  // fraction either (the static place is measured with it). In a split view the other pane's
  // copy stays too; in a header the shown copies do, and its undo leaves the body's scroll.
  {
    const frames = [{ type: 'image', attrs: { src: PNG, width: 120, height: 90, alt: 'behind', wrap: 'through', inFront: false } },
      { type: 'textBox', attrs: { width: 140, height: 80, alt: 'front', wrap: 'through', inFront: true, wrapOffset: 9, wrapOffsetY: 0.5, wrapFromPage: true }, content: [para('box')] }];
    const anchored = { type: 'paragraph', content: [...frames, { type: 'text', text: 'Anchor' }] };
    const sel = '.tiptap .image-node, .tiptap .textbox-node';
    const where = () => page.evaluate((sel) => Array.from(document.querySelectorAll(sel), (el) => el.closest('.hf-measure') ? null : el)
      .filter(Boolean).map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top]; }), sel);
    const strays = [];
    const sample = async (label, steps, act) => {
      const home = await where();
      for (const step of steps) {
        await page.evaluate((sel) => {
          const out = window.__frameTrail = [], t0 = performance.now();
          const tick = () => {
            out.push(Array.from(document.querySelectorAll(sel), (el) => el.closest('.hf-measure') ? null : el).filter(Boolean)
              .map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top]; }));
            if (performance.now() - t0 < 700) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }, sel);
        if (step === 'undo') await page.keyboard.press(`${MOD}+z`);
        else if (step === 'redo') await page.keyboard.press(`${MOD}+Shift+z`);
        else await act(step);
        await quiet(800);
        const trail = await page.evaluate(() => window.__frameTrail);
        const off = Math.max(...trail.flatMap((at) => at.flatMap((p, i) => [Math.abs(p[0] - home[i][0]), Math.abs(p[1] - home[i][1])])));
        if (!(off <= 0.1) || trail.length < 10) strays.push(`${label} ${step} ${off.toFixed(2)}px over ${trail.length} frames`);
      }
      return home.length;
    };
    const ribbon = (step) => page.locator(`[data-cmd="align-${step}"]`).first().click();
    await load({ type: 'doc', content: [para('Lorem ipsum dolor sit amet '.repeat(6)), anchored, para('After')] });
    await ed(`ed.chain().focus().setTextSelection(ed.state.doc.child(0).nodeSize + ed.state.doc.child(1).nodeSize - 1).run()`);
    const body = await sample('body', ['right', 'center', 'undo', 'redo', 'justify', 'left'], ribbon);
    // Two panes on the document: the alignment set in the lower one.
    await page.evaluate(() => localStorage.setItem('edentext-split', 'true'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await quiet(1000);
    await load({ type: 'doc', content: [para('Lorem ipsum dolor sit amet '.repeat(6)), anchored, para('After')] });
    await page.locator('.editor').nth(1).locator('.tiptap p').nth(1).click({ position: { x: 300, y: 5 } });
    const panes = await sample('split', ['right', 'center', 'undo'], ribbon);
    await page.evaluate(() => localStorage.setItem('edentext-split', 'false'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await quiet(1000);
    // A header on three pages, its frames realigned and undone in the open zone: page 2's,
    // the body scrolled down to it and the caret on page 1.
    await load({ type: 'doc', content: Array.from({ length: 30 }, (_, i) => para(`Body ${i} `.repeat(40))) });
    await ed('ed.commands.setTextSelection(3)');
    const scroller = '.tiptap-host .tiptap';
    const scrolled = () => page.evaluate((s) => Math.round(document.querySelector(s).closest('.editor').scrollTop), scroller);
    await page.evaluate((s) => {
      const sc = document.querySelector(s).closest('.editor');
      const zone = [...document.querySelectorAll('.hf-zone.hf-header')].filter((z) => !z.closest('.hf-measure'))[1];
      zone.setAttribute('data-probe', '');
      sc.scrollTop += zone.getBoundingClientRect().top - sc.getBoundingClientRect().top - 150;
    }, scroller);
    await quiet(500);
    const zone = page.locator('.hf-zone[data-probe]');
    await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
    await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
    await page.evaluate((doc) => document.querySelector('.hf-active .tiptap').editor.chain().setMeta('addToHistory', false).setContent(doc).focus().setTextSelection(3).run(),
      { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Head ' }, ...frames, { type: 'text', text: 'Anchor' }] }] });
    await quiet(1000);
    const top = await scrolled();
    // An open zone selects its own tab; the alignment is on Home.
    await page.locator('.ribbon-tab[data-tab="home"]').click();
    const zones = await sample('header', ['right', 'center', 'undo', 'redo', 'left'], ribbon);
    const kept = await scrolled();
    await page.locator('.hf-bar-done').click();
    await quiet(500);
    check(body === 2 && panes === 4 && zones >= 6 && !strays.length,
      `a picture behind and a box in front stay put through the anchor's alignment, its undo and redo, in both panes and in a header's shown copies (${body}/${panes}/${zones} frames; ${strays.join('; ') || 'none strayed'})`);
    check(top > 300 && Math.abs(kept - top) <= 1, `the undo in a header pages below the caret keeps the body's scroll (${top} → ${kept})`);
  }

  // Settings ▸ View's switch drops the toolbar beside a table, picture and text box, keeps the
  // ribbon's contextual tab, and holds through a reload; switched back on, they return.
  {
    const cell = (t) => ({ type: 'tableCell', content: [para(t)] });
    const doc = { type: 'doc', content: [para('Before'), { type: 'table', content: [{ type: 'tableRow', content: [cell('x'), cell('y')] }] },
      { type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 120, height: 90, alt: 'pic' } }] },
      { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 200, height: 80 }, content: [para('Boxed')] }] }, para('After')] };
    const objects = [['table', 'tableCell', 2, '.table-toolbar', 'tableLayout'], ['picture', 'image', 0, '.image-toolbar', 'pictureFormat'],
      ['text box', 'textBox', 2, '.tb-toolbar', 'shapeFormat']];
    // What shows for each object once it is selected: its floating toolbar or the tab that
    // stands for it over text, its ribbon tab.
    const shown = async () => {
      await load(doc);
      const out = [];
      for (const [name, node, inside, bar, tab] of objects) {
        await ed(`let p = -1; ed.state.doc.descendants((n, pos) => { if (p < 0 && n.type.name === a[0]) p = pos; });
          if (a[1]) ed.chain().focus().setTextSelection(p + a[1]).run(); else ed.chain().focus().setNodeSelection(p).run();`, [node, inside]);
        await quiet(400);
        out.push(`${name}: ${await page.locator(`${bar}, .bar-tab`).count() ? 'bar' : 'no bar'}, ${await page.locator(`.ribbon-tab[data-tab="${tab}"]`).count() ? 'tab' : 'no tab'}`);
      }
      // The open header's bar follows the switch too; the zone itself still opens.
      await page.locator('.hf-layer .hf-zone.hf-header').first().dblclick();
      await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
      await quiet(300);
      out.push(`header: ${await page.locator('.hf-bar').count() ? 'bar' : 'no bar'}, ${await page.locator('.ribbon-tab[data-tab="headerFooter"]').count() ? 'tab' : 'no tab'}`);
      await page.locator('.ribbon-body [data-cmd="closeHf"]').click();
      await quiet(300);
      return out.join('; ');
    };
    const flip = async () => {
      await page.locator('.qa-btn[title="Settings"]').click();
      await page.locator('dialog[open] nav').getByRole('button', { name: 'View', exact: true }).click();
      await page.locator('dialog[open] [data-setting="floatingToolbars"] input').click();
      await escape();
    };
    const on = await shown();
    await flip();
    const off = await shown();
    const stored = await page.evaluate(() => localStorage.getItem('edentext-floating-toolbars'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    const reloaded = await shown();
    await flip();
    const back = await shown();
    const all = (v) => [...objects.map(([name]) => name), 'header'].map((name) => `${name}: ${v}, tab`).join('; ');
    check(on === all('bar') && off === all('no bar') && stored === 'false' && reloaded === off && back === on,
      `the floating toolbars switch hides the table, picture, text box and header bars, keeps their ribbon tabs and holds through a reload (on ${on} | off ${off} | stored ${stored} | reloaded ${reloaded} | back ${back})`);
  }

  // Shape Format ▸ Position: a box wrapped top and bottom is set right across its band, which
  // drops its x; wrapped beside the text the choice is greyed.
  {
    await load({ type: 'doc', content: [para('Before'), { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 150, height: 60, wrap: 'topBottom', wrapOffset: 1 }, content: [para('Boxed')] }] }, para('After')] });
    const select = () => ed(`let p = -1; ed.state.doc.descendants((n, pos) => { if (p < 0 && n.type.name === 'textBox') p = pos; }); ed.chain().focus().setNodeSelection(p).run();`);
    const box = () => ed(`let r = null; ed.state.doc.descendants((n) => { r ??= n.type.name === 'textBox' ? n.attrs : null; }); return { wrapAlign: r.wrapAlign, wrapOffset: r.wrapOffset };`);
    const menu = async () => {
      await select();
      await quiet(300);
      await page.locator('.ribbon-tab[data-tab="shapeFormat"]').click();
      await page.locator('.ribbon-body [data-cmd="positionMenu"]').click();
      return page.locator('.ribbon-menu label[data-cmd="frameAlign"] select');
    };
    let pick = await menu();
    await pick.selectOption('right');
    await quiet(400);
    const set = await box();
    const edges = await page.evaluate(() => {
      const b = document.querySelector('.tiptap .textbox-rotor')?.getBoundingClientRect();
      const p = document.querySelector('.tiptap > p')?.getBoundingClientRect();
      return b && p ? Math.round(p.right - b.right) : null;
    });
    await escape();
    await ed(`let p = -1; ed.state.doc.descendants((n, pos) => { if (p < 0 && n.type.name === 'textBox') p = pos; }); ed.chain().setNodeSelection(p).setTextBoxAttrs({ wrap: 'left' }).run();`);
    pick = await menu();
    const greyed = await pick.isDisabled();
    await escape();
    check(set.wrapAlign === 'right' && set.wrapOffset == null && edges !== null && Math.abs(edges) <= 2 && greyed,
      `Shape Format ▸ Position sets a top-and-bottom box against the column's right edge, drops its x and greys beside the text (${JSON.stringify(set)}, ${edges}px from the edge, greyed ${greyed})`);
  }

  // Header & Footer ▸ Link to previous: greyed in the first section; in the second it starts
  // linked, unlinks to a copy of its own, and links back after asking. Section 1 runs over two
  // pages, so its second page shows the running header whether or not the first page differs.
  {
    await load({ type: 'doc', content: [para('Page one'), { type: 'paragraph', attrs: { breakBefore: 'page' }, content: [{ type: 'text', text: 'Page two' }] },
      { type: 'paragraph', attrs: { breakBefore: 'page', sectionBreak: true }, content: [{ type: 'text', text: 'Page three' }] }] });
    await quiet(800);
    const open = async (i) => {
      await page.locator('.hf-layer .hf-zone.hf-header').nth(i).dblclick();
      await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
      await quiet(300);
    };
    const btn = page.locator('.ribbon-body [data-cmd="hfLinkPrevious"]');
    const state = async () => `${await btn.isDisabled() ? 'greyed' : 'on'}/${await btn.getAttribute('aria-pressed')}`;
    const zoneText = () => page.evaluate(() => document.querySelector('.hf-active .tiptap')?.textContent);
    await open(1);
    await page.evaluate(() => document.querySelector('.hf-active .tiptap').editor.commands.setContent('<p>Head</p>'));
    const first = await state();
    await page.locator('.ribbon-body [data-cmd="closeHf"]').click();
    await quiet(300);
    await open(2);
    const second = await state();
    await btn.click();
    await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
    await quiet(400);
    const unlinked = `${await state()} ${await zoneText()}`;
    await page.evaluate(() => document.querySelector('.hf-active .tiptap').editor.commands.setContent('<p>Two</p>'));
    await quiet(200);
    const asked = [];
    page.once('dialog', (d) => { asked.push(d.type()); d.accept().catch(() => {}); });
    await btn.click();
    await page.waitForSelector('.hf-active .tiptap', { timeout: 5000 });
    await quiet(400);
    const relinked = `${await state()} ${await zoneText()}`;
    await page.locator('.ribbon-body [data-cmd="closeHf"]').click();
    await quiet(300);
    check(first.startsWith('greyed') && second === 'on/true' && unlinked === 'on/false Head' && relinked === 'on/true Head' && asked.join() === 'confirm',
      `Header & Footer ▸ Link to previous is greyed in section 1 and unlinks and relinks section 2's header (${first} | ${second} | ${unlinked} | ${relinked} | asked ${asked.join() || 'nothing'})`);
  }
}

// A handle's drag leaves the edge opposite it where it was, while it lasts and after, in one undo step;
// a frame centred across stays centred.
export async function heldEdges(page, check, MOD) {
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const para = (...content) => ({ type: 'paragraph', content });
  const text = (n) => ({ type: 'text', text: 'Some words that run beside the frame. '.repeat(n) });
  const src = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 40; c.height = 20; c.getContext('2d').fillRect(0, 0, 40, 20); return c.toDataURL(); });
  const make = {
    box: (a) => ({ type: 'textBox', attrs: { width: 160, height: 90, ...a }, content: [para({ type: 'text', text: 'Box' })] }),
    image: (a) => ({ type: 'image', attrs: { src, width: 160, height: 80, ...a } }),
  };
  const free = { wrap: 'through', inFront: true, wrapOffset: 5, wrapOffsetY: 1.5 }, side = { wrap: 'right', wrapOffset: 8, wrapOffsetY: 1.5 };
  const cases = [
    ['ellipse in front', 'box', { ...free, shapeKind: 'ellipse' }, 'w nw se'],
    ['WordArt in front', 'box', { ...free, textWarp: 'textWave1' }, 'nw'],
    ['picture behind', 'image', { ...free, inFront: false }, 'n ne'],
    ['from the page', 'image', { ...free, wrapFromPage: true, wrapOffset: 6, wrapOffsetY: 7 }, 'nw'],
    ['from the margins', 'box', { ...free, wrapFromBody: true, wrapOffsetY: 5 }, 'nw'],
    ['turned', 'box', { ...free, rotation: 30 }, 'w n'],
    ['turned picture', 'image', { ...free, rotation: 90 }, 'e'],
    ['right box moved before', 'box', side, 'nw e'],
    ['right box at the edge', 'box', { wrap: 'right', wrapOffsetY: 1.5 }, 'w n e'],
    ['left picture', 'image', { wrap: 'left', wrapOffset: 3, wrapOffsetY: 1.5 }, 'n sw'],
    ['turned left picture', 'image', { wrap: 'left', wrapOffset: 3, wrapOffsetY: 2.5, rotation: 30 }, 'w'],
    ['right picture at its text\'s top', 'image', { wrap: 'right', wrapOffsetY: 0 }, 'n'],
    ['band', 'image', { wrap: 'topBottom', wrapOffset: 4, wrapOffsetY: 1.5 }, 'nw'],
    ['band box', 'box', { wrap: 'topBottom', wrapOffset: 4, wrapOffsetY: 1.5 }, 'nw'],
    ['centred band', 'image', { wrap: 'topBottom', wrapOffsetY: 1.5 }, 'w', { centred: true }],
    ['in a cell', 'box', free, 'nw', { cell: true }],
    ['in a cell, right', 'image', { wrap: 'right', wrapOffset: 4, wrapOffsetY: 1.5 }, 'w n', { cell: true }],
    ['behind a box\'s text', 'image', { ...free, inFront: false, wrapOffset: 3, wrapOffsetY: 1 }, 'nw', { box: true }],
    ['right to left', 'box', free, 'w e', { rtl: true }],
    ['at 150 %', 'box', free, 'nw', { zoom: 1 }],
  ];
  // The point opposite the handle, px in the editor.
  const read = (k) => ed(`const r = [...ed.view.dom.querySelectorAll(':is(.image-selected, .textbox-selected) > :is(.image-rotor, .textbox-rotor)')].pop(), h = ed.view.dom.getBoundingClientRect(), z = h.width / ed.view.dom.offsetWidth, b = r.getBoundingClientRect();
    const cs = getComputedStyle(r), w = parseFloat(cs.width), t = parseFloat(cs.height), m = new DOMMatrix(cs.transform), x = a.includes('w') ? w / 2 : a.includes('e') ? -w / 2 : 0, y = a.includes('n') ? t / 2 : a.includes('s') ? -t / 2 : 0;
    return [(b.left + b.width / 2 - h.left) / z + m.a * x + m.c * y, (b.top + b.height / 2 - h.top) / z + m.b * x + m.d * y, w, t, (b.left + b.width / 2 - h.left) / z];`, k);
  const bad = [];
  let n = 0;
  for (const [name, kind, attrs, handles, opt = {}] of cases) {
    if (opt.zoom) { for (let i = 0; i < 5; i++) await page.keyboard.press(`${MOD}+=`); await page.waitForTimeout(300); }
    for (const k of handles.split(' ')) {
      n++;
      const anchor = para(make[kind](attrs), text(12));
      if (opt.rtl) anchor.attrs = { dir: 'rtl' };
      await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run(); ed.view.dom.closest('.editor').scrollTop = 0;`, { type: 'doc', content: [para(text(8)),
        opt.box ? para({ ...make.box({ ...free, wrapOffset: 1, width: 460, height: 260 }), content: [para(text(1)), para(make[kind](attrs), text(6))] }, text(12)) : opt.cell ? { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [para(text(1))] }, { type: 'tableCell', attrs: { colwidth: [420] }, content: [anchor] }] }] } : anchor, para(text(6))] });
      await page.waitForTimeout(120);
      await ed(`let at; ed.state.doc.descendants((c, p) => { if (at == null && c.type.name === a) at = p; return at == null; }); ed.chain().focus().setNodeSelection(at).run();`, kind === 'box' ? 'textBox' : kind);
      await page.waitForTimeout(60);
      const before = await ed('return JSON.stringify(ed.getJSON())'), was = await read(k);
      const h = await page.locator(`.tiptap-host .tiptap .image-resize-${k}:visible`).first().boundingBox({ timeout: 2000 }).catch(() => null);
      if (!h) { bad.push(`${name} ${k}: no handle`); continue; }
      const x = h.x + h.width / 2, y = h.y + h.height / 2;
      const turn = ((attrs.rotation ?? 0) * Math.PI) / 180, lx = k.includes('w') ? -30 : k.includes('e') ? 30 : 0, ly = k.includes('n') ? -24 : k.includes('s') ? 24 : 0;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + lx * Math.cos(turn) - ly * Math.sin(turn), y + lx * Math.sin(turn) + ly * Math.cos(turn), { steps: 4 });
      await page.waitForTimeout(60);
      const during = await read(k);
      await page.mouse.up();
      await page.waitForTimeout(120);
      const after = await read(k);
      for (const [when, q] of [['during', during], ['after', after]]) {
        const d = [opt.centred ? q[4] - was[4] : q[0] - was[0], q[1] - was[1]];
        if (Math.hypot(...d) > 1.5) bad.push(`${name} ${k} ${when}: ${d.map((v) => v.toFixed(1))}`);
      }
      if (Math.abs(after[2] - was[2]) + Math.abs(after[3] - was[3]) < 12) bad.push(`${name} ${k}: not resized`);
      await page.keyboard.press(`${MOD}+z`);
      await page.waitForTimeout(40);
      if (await ed('return JSON.stringify(ed.getJSON())') !== before) bad.push(`${name} ${k}: not one undo step`);
    }
    if (opt.zoom) { await page.keyboard.press(`${MOD}+0`); await page.waitForTimeout(300); }
  }
  check(!bad.length, `a handle leaves the edge opposite it in place (${bad.join('; ') || `${n} drags`})`);
}
