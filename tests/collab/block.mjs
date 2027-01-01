// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A block selection (Alt+drag) with two clients on one Yjs doc, relayed as in undo.mjs: the
// block and the carets typing goes on at stay through the other client's edits, the typing
// reaches it, and undo takes back only this client's typing and puts the block back. Selected
// cells, frames and finds likewise.
// Dev server, any engine (BROWSER).
import { MOD, checker, collectErrors, devServer, openApp, until, answerUnsaved } from '../browser.mjs';

const PORT = +(process.env.COLLAB_PORT ?? 4391);
const { check, failures } = checker();
const server = await devServer(PORT);
const { browser, page: a, pageErrors } = await openApp(PORT);
const b = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' })).newPage();
collectErrors(b, pageErrors, 'B: ');
b.on('dialog', (d) => d.accept().catch(() => {}));
await answerUnsaved(b);
const open = async (page, mode) => {
  await page.goto(`http://localhost:${PORT}/?undo=${mode}`, { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('edentext-user-name', 'Client'); });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__undoYjs && document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
};
await open(a, 'yjs');
await open(b, 'yjs-join');
await a.waitForFunction(() => window.__yjsUndo);
const outbox = (page) => page.evaluate(() => {
  window.__yOut = [];
  window.__yjsUndo.ydoc.on('update', (u, origin) => { if (origin !== 'relay') window.__yOut.push([...u]); });
});
const state = await a.evaluate(() => [...window.__undoYjs.Y.encodeStateAsUpdate(window.__yjsUndo.ydoc)]);
await b.evaluate((s) => {
  const { Y, attachYjsUndo } = window.__undoYjs;
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, Uint8Array.from(s), 'relay');
  window.__yjsUndo = attachYjsUndo(document.querySelector('.tiptap-host .tiptap').editor, ydoc);
  window.__yjsUndo.setRepairer(() => false);
}, state);
await outbox(a);
await outbox(b);
const relay = async () => {
  for (const [from, to] of [[a, b], [b, a]]) {
    const out = await from.evaluate(() => window.__yOut.splice(0));
    if (out.length) await to.evaluate((us) => { for (const u of us) window.__undoYjs.applyRemote(window.__yjsUndo.ydoc, Uint8Array.from(u), 'relay'); }, out);
  }
  await a.waitForTimeout(150);
};
const pause = async () => { await a.waitForTimeout(700); await relay(); await relay(); };
const texts = (page) => page.evaluate(() => { const o = []; document.querySelector('.tiptap-host .tiptap').editor.state.doc.forEach((n) => o.push(n.textContent)); return o.join('|'); });
const sel = (page) => page.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor, s = ed.state.selection; return s.constructor.name + ' ' + s.ranges.map((r) => ed.state.doc.textBetween(r.$from.pos, r.$to.pos)).join('|'); });
const rectOf = (page, word) => page.evaluate((word) => {
  const w = document.createTreeWalker(document.querySelector('.tiptap-host .tiptap'), NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { const i = n.data.indexOf(word); if (i < 0) continue; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word.length); const b = r.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; }
  return null;
}, word);
const drag = async (page, w0, w1) => {
  await page.bringToFront();
  const r0 = await rectOf(page, w0), r1 = await rectOf(page, w1);
  await page.keyboard.down('Alt');
  await page.mouse.move(r0.left + 2, r0.top + 3); await page.mouse.down();
  await page.mouse.move(r1.right - 2, r1.bottom - 3, { steps: 5 }); await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(200);
};
const both = async () => [await texts(a), await texts(b)];
const body = (page) => page.locator('.tiptap-host .tiptap').first();
const caretCount = (page) => page.evaluate(() => document.querySelectorAll('.tiptap-host .block-caret').length);

try {
  await body(a).click();
  for (const [i, t] of ['00 1111 99', '00 2222 99', '00 3333 99'].entries()) { if (i) await a.keyboard.press('Enter'); await a.keyboard.type(t); }
  await pause();
  await until(async () => (await texts(b)) === '00 1111 99|00 2222 99|00 3333 99' || (await relay(), false));
  // B edits the start of line 2 while A holds a block.
  await drag(a, '1111', '3333');
  check((await sel(a)) === 'BlockSelection 1111|2222|3333', `A selects a block (${await sel(a)})`);
  { const r = await rectOf(b, '2222'); await b.mouse.click(r.left - 40, (r.top + r.bottom) / 2); }
  await b.keyboard.press('Home');
  await b.keyboard.type('BB');
  await pause();
  check((await sel(a)) === 'BlockSelection 1111|2222|3333', `A's block stays through B's edit (${await sel(a)})`);
  await a.keyboard.type('xy');
  await pause();
  let [ta, tb] = await both();
  check(ta === '00 xy 99|BB00 xy 99|00 xy 99' && tb === ta, `A types into every slice, B sees it (${ta} / ${tb})`);
  check((await caretCount(a)) === 2, `A shows a caret on each other line (${await caretCount(a)})`);
  // B types at line 1's start; A goes on typing in every line.
  await b.evaluate(() => { const ed = document.querySelector('.tiptap-host .tiptap').editor; ed.commands.focus(); ed.commands.setTextSelection(1); });
  await b.keyboard.type('C');
  await pause();
  await a.keyboard.type('z');
  await a.keyboard.press('Backspace');
  await a.keyboard.type('w');
  await pause();
  [ta, tb] = await both();
  check(ta === 'C00 xyw 99|BB00 xyw 99|00 xyw 99' && tb === ta, `A's typing goes on in every line through B's edits (${ta} / ${tb})`);
  check((await caretCount(a)) === 2, `A's other carets stay after B's edits (${await caretCount(a)})`);
  // A's undo takes back A's typing alone.
  for (let i = 0; i < 4 && (await texts(a)) !== 'C00 1111 99|BB00 2222 99|00 3333 99'; i++) { await a.keyboard.press(`${MOD}+z`); await pause(); }
  [ta, tb] = await both();
  check(ta === 'C00 1111 99|BB00 2222 99|00 3333 99' && tb === ta, `A's undo takes back only A's block typing (${ta} / ${tb})`);
  check((await sel(a)).startsWith('BlockSelection 1111|2222|3333'), `A's undo puts the block back (${await sel(a)})`);
  // B selects a block and deletes while A types elsewhere.
  await drag(b, '1111', '3333');
  const bSel = await sel(b), bText = await texts(b);
  { const r = await rectOf(a, '3333'); await a.mouse.click(r.right + 40, (r.top + r.bottom) / 2); }
  await a.keyboard.press(`${MOD}+End`);
  await a.keyboard.type('!');
  await pause();
  check((await sel(b)) === bSel && bSel.startsWith('BlockSelection'), `B's block stays through A's typing (${await sel(b)} / ${bSel})`);
  await b.keyboard.press('Delete');
  await pause();
  [ta, tb] = await both();
  const cut = bSel.slice(bSel.indexOf(' ') + 1).split('|');
  check(ta === bText.split('|').map((l, i) => l.replace(cut[i], '')).join('|') + '!' && tb === ta, `B's delete reaches A (${ta} / ${tb})`);
  await b.keyboard.press(`${MOD}+z`);
  await pause();
  [ta, tb] = await both();
  check(ta === 'C00 1111 99|BB00 2222 99|00 3333 99!' && tb === ta, `B's undo gives the slices back, A's mark stays (${ta} / ${tb})`);
  // Selected cells or frames, the size box open on them, while B types before them, or takes one away.
  const on = (page, fn, arg) => page.evaluate(([f, x]) => (0, eval)(f)(document.querySelector('.tiptap-host .tiptap').editor, x), [fn.toString(), arg]);
  const P = (...content) => ({ type: 'paragraph', content }), T = (text) => ({ type: 'text', text });
  const box = (t) => ({ type: 'textBox', attrs: { width: 160, height: 60 }, content: [P(T(t))] });
  const table = { type: 'table', content: ['a', 'b', 'c'].map((r) => ({ type: 'tableRow', content: [1, 2].map((c) => ({ type: 'tableCell', content: [P(T(r + c))] })) })) };
  const content = [P(T('before')), table, P(T('o '), box('x1'), T(' m '), box('x2')), P(T('last'))];
  await a.locator('.ribbon-tab:has-text("Home")').first().click();
  for (const [what, type, gone, want] of [['cells', 'tableCell', false, 'a1,b1,c1'], ['frames', 'textBox', false, 'x1,x2'], ['cells', 'tableCell', true, '']]) {
    await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, content);
    await pause();
    await on(a, async (ed, type) => {
      const at = [];
      ed.state.doc.descendants((n, pos) => { if (n.type.name === type) at.push(pos); });
      if (type === 'tableCell') return void ed.commands.setCellSelection({ anchorCell: at[4], headCell: at[0] });
      const { FrameSelection } = await import('/src/lib/editor/frameSelection.ts');
      ed.view.dispatch(ed.state.tr.setSelection(new FrameSelection(ed.state.doc, at)));
    }, type);
    const size = a.locator('.ribbon .rb-combo-input').nth(1);
    await size.click();
    await size.fill('30');
    await on(b, (ed, gone) => { const t = ed.state.doc.child(1), at = ed.state.doc.child(0).nodeSize; if (gone) ed.commands.deleteRange({ from: at, to: at + t.nodeSize }); else ed.view.dispatch(ed.state.tr.insertText('Q', 1)); }, gone);
    await relay();
    await size.press('Enter');
    await a.waitForTimeout(300);
    const got = await on(a, (ed) => { const hit = []; ed.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.attrs.fontSize === '30pt')) hit.push(n.text); }); return hit.join(); });
    const line = await a.evaluate(async () => +!!(await import('/src/lib/collab/gone.svelte.ts')).goneNews());
    check(got === want && line === +gone, `a size for several ${what} ${gone ? 'B deleted is not written, and a line says so' : 'reaches each through B\'s typing'} (${got}, ${line} line)`);
  }
  // Selected cells or frames stay just those through B's edit: the next command reaches no more and no less.
  const grid = { type: 'table', content: ['a', 'b', 'c', 'd'].map((r) => ({ type: 'tableRow', content: [1, 2, 3].map((c) => ({ type: 'tableCell', content: [P(T(r + c))] })) })) };
  const held = [P(T('before')), grid, P(T('o '), box('x1'), T(' m '), box('x2'), T(' n ')), P(T('p '), box('x3')), P(T('last'))];
  // What B does: types before the text `at`, or runs a table command in that cell, or deletes the node around it.
  const types = (at) => ({ at, name: `types at ${at}` }), runs = (at, run) => ({ at, run, name: `${run} at ${at}` }), cuts = (at, cut) => ({ at, cut, name: `deletes the ${cut} of ${at}` });
  const CELLS = 'b1,b2,c1,c2', FRAMES = 'x1,x2,x3';
  for (const [what, act, want] of [
    ['cells', types('before'), CELLS], ['cells', types('b1'), 'Qb1,b2,c1,c2'], ['cells', types('c2'), 'b1,b2,c1,Qc2'], ['cells', types('a2'), CELLS],
    ['cells', runs('a1', 'addRowBefore'), CELLS], ['cells', runs('a1', 'deleteRow'), CELLS], ['cells', runs('b1', 'addRowAfter'), 'b1,b2,,,c1,c2'],
    ['cells', runs('b1', 'deleteRow'), 'c1,c2'], ['cells', runs('c1', 'deleteRow'), 'b1,b2'], ['cells', runs('b1', 'deleteColumn'), 'b2,c2'], ['cells', cuts('a1', 'table'), null],
    ['finds', types('before'), 'b1,c1'], ['finds', types('b2'), 'b1,c1'], ['finds', runs('b1', 'deleteRow'), 'c1'],
    ['frames', types('before'), FRAMES], ['frames', types('x2'), 'x1,Qx2,x3'], ['frames', types('o '), FRAMES], ['frames', cuts('x1', 'textBox'), 'x2,x3'], ['frames', cuts('x3', 'textBox'), 'x1,x2'],
  ]) {
    await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, held);
    await relay(); await relay();
    await on(a, async (ed, what) => {
      const at = [];
      ed.state.doc.descendants((n, pos) => { if (n.type.name === (what === 'frames' ? 'textBox' : 'tableCell')) at.push(pos); });
      if (what === 'cells') return void ed.commands.setCellSelection({ anchorCell: at[7], headCell: at[3] });
      if (what === 'finds') {
        const { MultiRangeSelection } = await import('/src/lib/editor/multiSelection.ts'), spans = [];
        ed.state.doc.descendants((n, pos) => { if (n.text === 'b1' || n.text === 'c1') spans.push([pos, pos + 2]); });
        return void ed.view.dispatch(ed.state.tr.setSelection(MultiRangeSelection.of(ed.state.doc, spans)));
      }
      const { FrameSelection } = await import('/src/lib/editor/frameSelection.ts');
      ed.view.dispatch(ed.state.tr.setSelection(new FrameSelection(ed.state.doc, at)));
    }, what);
    await on(b, (ed, { at, run, cut }) => {
      let pos = -1;
      ed.state.doc.descendants((n, p) => { if (n.isText && n.text === at) pos = p; });
      if (run) return void ed.chain().setTextSelection(pos).focus()[run]().run();
      if (!cut) return void ed.view.dispatch(ed.state.tr.insertText('Q', pos));
      const $p = ed.state.doc.resolve(pos);
      for (let d = $p.depth; d; d--) if ($p.node(d).type.name === cut) return void ed.view.dispatch(ed.state.tr.delete($p.before(d), $p.after(d)));
    }, act);
    await relay(); await relay();
    const now = await on(a, (ed) => {
      const s = ed.state.selection, texts = [];
      if (s.forEachCell) s.forEachCell((n) => texts.push(n.textContent)); else if (s.positions) for (const p of s.positions) texts.push(ed.state.doc.nodeAt(p).textContent);
      else if (!s.empty) for (const r of s.ranges) texts.push(ed.state.doc.textBetween(r.$from.pos, r.$to.pos));
      ed.commands.toggleBold();
      const bold = [];
      ed.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === 'bold')) bold.push(n.text); });
      return [texts.length ? texts.join() : null, bold.join()];
    });
    await relay();
    const marked = (want ?? '').split(',').filter(Boolean).join();
    check(now[0] === want && now[1] === marked && (await texts(a)) === (await texts(b)), `${what} selected, B ${act.name}: ${want ?? 'none'} (${now[0]}; bold ${now[1]})`);
  }
  // A's undo of a row deleted gives its cells back selected, as outside a session.
  await on(a, (ed, content) => { ed.commands.setContent({ type: 'doc', content }); }, held);
  await pause();
  const cellsOf = (ed) => { const t = []; ed.state.selection.forEachCell?.((n) => t.push(n.textContent)); return t.join(); };
  await on(a, (ed) => {
    const at = [];
    ed.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') at.push(pos); });
    ed.chain().setCellSelection({ anchorCell: at[3], headCell: at[7] }).run();
    ed.chain().focus().deleteRow().run();
  });
  await pause();
  await a.keyboard.press(`${MOD}+z`);
  await pause();
  check((await on(a, cellsOf)) === CELLS, `A's undo of deleted rows selects their cells again (${await on(a, cellsOf)})`);
} catch (e) {
  check(false, `threw: ${e.message}`);
}
check(!pageErrors.length, `no page errors ${pageErrors.slice(0, 3).join(' / ')}`);
await browser.close();
if (server) process.kill(-server.pid);
process.exit(failures.length ? 1 : 0);
