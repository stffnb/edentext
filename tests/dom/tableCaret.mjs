// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A caret set at a raw position beside or inside a table but not in its text (focus(pos),
// setTextSelection: between blocks, the table's start, between rows) lands in text, so the
// browser's caret never sits in the table's wrapper and a typed letter reaches the document;
// the table selected whole types nothing there either.
// run.mjs calls it; `node tests/dom/tableCaret.mjs` runs it alone.
import { checker, openApp, previewServer, settle, until } from '../browser.mjs';

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const cell = (text) => ({ type: 'tableCell', content: [para(text)] });
const table = { type: 'table', content: [{ type: 'tableRow', content: [cell('a1'), cell('b1')] }, { type: 'tableRow', content: [cell('a2'), cell('b2')] }] };
const DOCS = { first: [table, para('after')], between: [para('before'), table, para('after')], last: [para('before'), table] };
const SPOTS = ['before', 'start', 'rows', 'after', 'node'];

export async function tableCaret(page, check) {
  for (const [where, content] of Object.entries(DOCS)) {
    for (const spot of SPOTS) {
      for (const how of ['focus', 'setTextSelection']) {
        // A node selection once; focus(0) is TipTap's "keep the selection".
        if ((spot === 'node' && how !== 'focus') || (where === 'first' && spot === 'before' && how === 'focus')) continue;
        const got = await page.evaluate(async ([content, spot, how]) => {
          const root = document.querySelector('.tiptap'), ed = root.editor;
          ed.commands.setContent({ type: 'doc', content });
          let at = -1;
          ed.state.doc.forEach((n, o) => { if (n.type.name === 'table' && at < 0) at = o; });
          const t = ed.state.doc.nodeAt(at);
          const pos = { before: at, start: at + 1, rows: at + 1 + t.child(0).nodeSize, after: at + t.nodeSize, node: at }[spot];
          if (spot === 'node') { ed.commands.setNodeSelection(pos); ed.view.focus(); }
          else if (how === 'focus') ed.commands.focus(pos);
          else { ed.commands.setTextSelection(pos); ed.view.focus(); }
          // TipTap's focus lands a frame later.
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          // What the browser types outside a cell, before the table view redraws it away.
          window.__wrapperTyped = 0;
          const loose = (n) => { const e = n?.nodeType === 1 ? n : n?.parentElement; return !!e?.closest('.tableWrapper') && !e.closest('td, th, caption'); };
          const watch = new MutationObserver((ms) => { for (const m of ms) if (loose(m.target) && (m.type === 'characterData' || [...m.addedNodes].some((a) => a.nodeType === 3))) window.__wrapperTyped++; });
          watch.observe(root, { childList: true, characterData: true, subtree: true });
          window.__wrapperWatch = watch;
          const d = document.getSelection();
          return { inline: ed.state.selection.$head.parent.inlineContent, loose: loose(d.anchorNode) || loose(d.focusNode), text: ed.state.doc.textContent };
        }, [content, spot, how]);
        await page.keyboard.type('q');
        await page.waitForTimeout(200);
        const after = await page.evaluate(() => {
          window.__wrapperWatch.disconnect();
          return { typed: window.__wrapperTyped, text: document.querySelector('.tiptap').editor.state.doc.textContent };
        });
        const label = spot === 'node' ? `table caret: the table selected whole (${where}) types nothing into its wrapper`
          : `table caret: ${how} ${spot} the table (${where}) puts the caret in text and types there`;
        check(spot === 'node' ? !got.loose && !after.typed : got.inline && !got.loose && !after.typed && after.text.length === got.text.length + 1,
          `${label} (in text ${got.inline}, browser caret in the wrapper ${got.loose}, typed into the wrapper ${after.typed}, ${JSON.stringify(got.text)} → ${JSON.stringify(after.text)})`);
      }
    }
  }
  await settle(page);
}

// Up and Down keep the caret's column over a table's edges and from cell to cell, as on any
// other lines: into the cell under (over) the caret, on the line facing it, and out again.
const LINE = 'one two three four five six seven eight nine ten eleven twelve thirteen';
const rows = (...r) => ({ type: 'table', content: r.map((cells) => ({ type: 'tableRow', content: cells.map((c) => (typeof c === 'string' ? cell(c) : c)) })) });
const EMPTY = { type: 'paragraph' };
const wide = (text, attrs) => ({ ...cell(text), attrs });
const TALL = 'x1 lorem ipsum dolor sit amet consetetur sadipscing elitr sed diam x2';
const flip = (n) => (n.type === 'paragraph' || n.type === 'table' ? { ...n, attrs: { ...n.attrs, dir: 'rtl' }, ...(n.content && { content: n.content.map(flip) }) } : n.content ? { ...n, content: n.content.map(flip) } : n);
// The place (share of the text's width) the caret starts at, the keys (d and u with Shift), the text each ends in.
const PIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60" fill="teal"/></svg>');
const withPic = (wrap, text) => ({ type: 'paragraph', content: [{ type: 'image', attrs: { src: PIC, width: 90, height: 60, wrap } }, { type: 'text', text }] });
const pictured = (wrap) => [[para(LINE), withPic(wrap, `${LINE}?`), para(`${LINE}!`)], 0.45, 'DDUU', [`${LINE}?`, `${LINE}!`, `${LINE}?`, LINE]];
const WALKS = {
  'a picture above its text': pictured('topBottom'),
  'a picture beside the text': pictured('right'),
  'a picture behind the text': pictured('behind'),
  'a plain table': [[para(LINE), rows(['a1', 'b1', 'c1'], ['a2', 'b2', 'c2']), para(`${LINE}!`)], 0.45, 'DDDUUU', [`b1`, `b2`, `${LINE}!`, `b2`, `b1`, LINE]],
  'the last column': [[para(LINE), rows(['a1', 'b1', 'c1'], ['a2', 'b2', 'c2']), para(`${LINE}!`)], 0.68, 'DDDUUU', [`c1`, `c2`, `${LINE}!`, `c2`, `c1`, LINE]],
  'merged cells': [[para(LINE), rows([wide('ab', { colspan: 2 }), 'c1'], ['a2', wide('b23', { rowspan: 2 }), 'c2'], ['a3', 'c3']), para(`${LINE}!`)], 0.45, 'DDDUUU', ['ab', 'b23', `${LINE}!`, 'b23', 'ab', LINE]],
  'a tall cell': [[para(LINE), rows(['a1', TALL, 'c1']), para(`${LINE}!`)], 0.45, 'DU', [`${TALL}@first`, LINE]],
  'a tall cell from below': [[para(LINE), rows(['a1', TALL, 'c1']), para(`${LINE}!`)], 0.45, 'U', [`${TALL}@last`], 'last'],
  'a nested table': [[para(LINE), rows(['a1', { type: 'tableCell', content: [rows(['n1', 'n2'], ['n3', 'n4']), para('under')] }, 'c1']), para(`${LINE}!`)], 0.55, 'DDDDUUUU', ['n2', 'n4', 'under', `${LINE}!`, 'under', 'n4', 'n2', LINE]],
  'empty lines around': [[para(LINE), EMPTY, EMPTY, rows(['a1', 'b1', 'c1'], ['a2', 'b2', 'c2']), EMPTY, para(`${LINE}!`)], 0.45, 'DDDDDDUUUUUU', ['', '', 'b1', 'b2', '', `${LINE}!`, '', 'b2', 'b1', '', '', LINE]],
  'turned text': [[para(LINE), rows(['a1', { ...wide('down', { textFlow: 'tbRl' }), content: [para('down'), para('down2')] }, wide('up', { textFlow: 'btLr' })], ['a2', 'b2', 'c2']), para(`${LINE}!`)], 0.45, 'DDDDUUUU', ['down', 'down2', 'b2', `${LINE}!`, 'b2', 'down2', 'down', LINE]],
  'pictures in the line': [[para(LINE), rows(['a1', { type: 'tableCell', content: [withPic('inline', 'b1')] }, 'c1'], ['a2', { type: 'tableCell', content: [{ type: 'paragraph', content: withPic('inline', 'b2').content.toReversed() }] }, 'c2']), para(`${LINE}!`)], 0.45, 'DDDUUU', ['b1', 'b2', `${LINE}!`, 'b2', 'b1', LINE]],
  'selecting past a picture above its text': [pictured('topBottom')[0], 0.45, 'dduu', pictured('topBottom')[3]],
  'selecting past a table': [[para(LINE), rows(['a1', 'b1', 'c1'], ['a2', 'b2', 'c2']), para(`${LINE}!`)], 0.45, 'du', [`${LINE}!`, LINE]],
  'selecting cells to the last row': [[para(LINE), rows(['a1', 'b1', 'c1'], ['a2', 'b2', 'c2']), para(`${LINE}!`)], 0.45, 'Dddd', ['b1', 'b2@cells', 'b2@cells', 'b2@cells']],
  'two tables in a row': [[para(LINE), rows(['a1', 'b1', 'c1']), rows(['d1', 'e1']), para(`${LINE}!`)], 0.45, 'DDDUUU', ['b1', 'd1', `${LINE}!`, 'd1', 'b1', LINE]],
};

export async function tableSteps(page, check) {
  for (const [name, [content, share, keys, want, from]] of Object.entries(WALKS)) {
    for (const rtl of [false, true]) {
      const x0 = await page.evaluate(async ([content, share, from]) => {
        const ed = document.querySelector('.tiptap').editor;
        ed.commands.setContent({ type: 'doc', content });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        // The text's own: a header's or footer's text is a .tiptap too.
        const ps = [...ed.view.dom.querySelectorAll(':scope > p')].filter((p) => p.textContent), p = ps.at(from === 'last' ? -1 : 0);
        const r = document.createRange(); r.selectNodeContents(p);
        const b = r.getBoundingClientRect(), rtl = getComputedStyle(p).direction === 'rtl';
        const at = ed.view.posAtCoords({ left: rtl ? b.right - share * p.clientWidth : b.left + share * p.clientWidth, top: b.top + b.height / 2 });
        ed.commands.setTextSelection(at.pos); ed.view.focus();
        return ed.view.coordsAtPos(at.pos).left;
      }, [rtl ? content.map(flip) : content, share, from]);
      const got = [], xs = [];
      for (const key of keys) {
        await page.keyboard.press(`${key < 'a' ? '' : 'Shift+'}Arrow${/d/i.test(key) ? 'Down' : 'Up'}`);
        await page.waitForTimeout(40);
        const [text, x] = await page.evaluate(() => {
          const { view, state } = document.querySelector('.tiptap').editor, { $head } = state.selection;
          const c = view.coordsAtPos($head.pos), first = view.coordsAtPos($head.start() + ($head.parent.firstChild?.type.name === 'image' ? 1 : 0), 1).top, last = view.coordsAtPos($head.end()).top;
          return [$head.parent.textContent + (state.selection.$headCell ? '@cells' : last - first < 5 || getComputedStyle(view.domAtPos($head.start()).node).writingMode !== 'horizontal-tb' ? '' : Math.abs(c.top - first) < 5 ? '@first' : Math.abs(c.top - last) < 5 ? '@last' : '@mid'), c.left];
        });
        got.push(text); xs.push(Math.round(x - x0));
      }
      const back = want.at(-1) === LINE;
      check(got.join('|') === want.join('|') && (!back || want.every((t, i) => !t.startsWith(LINE) || Math.abs(xs[i]) < 8)),
        `Up and Down keep the column: ${name}${rtl ? ', right to left' : ''} (${got.map((t, i) => `${t.replace(LINE, 'line').slice(0, 3)}${t.match(/@.*/) ?? ''} ${xs[i]}`).join(', ')})`);
    }
  }
}

// A click in the empty band beside a picture that stands above its text puts the caret in
// that text: with the caret elsewhere or the picture selected before, typing reaches it.
export async function bandClick(page, check) {
  const got = [];
  for (const picked of [false, true]) {
    for (const right of [false, true]) {
      const at = await page.evaluate(async ([content, picked, right]) => {
        const ed = document.querySelector('.tiptap').editor;
        ed.commands.setContent({ type: 'doc', content });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        let pos = 0;
        ed.state.doc.descendants((n, p) => { if (n.type.name === 'image') pos = p; });
        if (picked) ed.commands.setNodeSelection(pos); else ed.commands.setTextSelection(ed.state.doc.content.size - 1);
        ed.view.focus();
        const b = document.querySelector('.tiptap .image-node img').getBoundingClientRect();
        return [right ? b.right + 20 : b.left - 20, b.top + b.height / 2];
      }, [[para('above'), withPic('topBottom', 'below'), para('last')], picked, right]);
      await page.mouse.click(...at);
      await page.waitForTimeout(100);
      await page.keyboard.type('q');
      await page.waitForTimeout(150);
      got.push(await page.evaluate(() => {
        const { doc } = document.querySelector('.tiptap').editor.state;
        return doc.child(1).textContent + (doc.child(1).firstChild.type.name === 'image' ? '' : ' no picture') + doc.child(2).textContent;
      }));
    }
  }
  check(got.every((t) => t === 'qbelowlast'), `a click beside a picture above its text puts the caret there and types (${got.join(', ')})`);
}

// The Table Layout tab's dialogs open on the cell the caret is in now, and Cancel gives the
// text the keys back; the width buttons show the table's own setting as it changes.
export async function tableDialogs(page, check) {
  const num = (t) => ({ type: 'tableCell', content: [t ? para(t) : { type: 'paragraph' }] });
  await page.evaluate((content) => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content }), [
    { type: 'table', content: [['a', '5', ''], ['b', '6', ''], ['c', '', '']].map((r) => ({ type: 'tableRow', content: r.map(num) })) }, para('after')]);
  await settle(page);
  const cellAt = (i) => page.locator('.tiptap td').nth(i);
  const active = () => page.evaluate(() => document.activeElement?.classList.contains('tiptap'));
  await cellAt(0).click();
  await page.locator('.ribbon [role="tab"]', { hasText: /^\s*Table Layout\s*$/ }).click();
  const guesses = [], keys = [];
  for (const i of [2, 7, 5]) {
    await cellAt(i).click();
    await page.locator('.ribbon [data-cmd="tableFormula"]').click();
    const box = page.locator('.table-dialog .formula-dialog');
    guesses.push(await box.locator('input').inputValue());
    if (i === 5) await page.keyboard.press('Escape');
    else await box.locator('.formula-cancel').click();
    keys.push(await until(active, 3000));
  }
  check(guesses.join() === '=SUM(LEFT),=SUM(ABOVE),=SUM(LEFT)', `the formula dialog guesses for the caret's cell (${guesses})`);
  check(keys.every(Boolean), `leaving the formula dialog gives the text the keys back (${keys})`);
  const fit = page.locator('.ribbon [data-cmd="autofitContent"]');
  await fit.click();
  check(await until(async () => (await fit.getAttribute('aria-pressed')) === 'true', 3000), 'a width button shows as pressed once chosen');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page, pageErrors } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.tiptap');
    await settle(page, true);
    await tableCaret(page, check);
    await tableSteps(page, check);
    await bandClick(page, check);
    await tableDialogs(page, check);
  } catch (err) {
    check(false, `table caret threw: ${err.message ?? err}`);
  } finally {
    check(pageErrors.length === 0, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
