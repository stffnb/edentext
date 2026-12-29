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
