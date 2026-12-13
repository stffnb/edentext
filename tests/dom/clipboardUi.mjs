// The clipboard pane through its own UI: two copies by key, the pane opened from Home ▸
// Clipboard's launcher, the older item pasted by a click with its formatting, then deleted
// and cleared. run.mjs calls it; a probe can call it alone (`shot` saves the pane).
export async function clipboardUi(page, check, MOD, shot) {
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const quiet = (ms = 200) => page.waitForTimeout(ms);
  const para = (...content) => ({ type: 'paragraph', content });
  const txt = (text, bold) => ({ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) });
  await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run()`,
    { type: 'doc', content: [para(txt('Alpha '), txt('bold', true)), para(txt('Beta plain')), para(txt('End'))] });
  await quiet(400);
  const copy = async (from, to) => {
    await ed('ed.chain().focus().setTextSelection(a).run()', { from, to });
    // TipTap's focus lands a frame later; a key before it copies from the page body.
    await page.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
    await page.keyboard.press(`${MOD}+c`);
    await quiet();
  };
  await copy(1, 11);
  await copy(13, 23);
  await ed('ed.commands.focus("end")');
  await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
  await page.locator('button[data-cmd="clipboardHistory"]').click();
  const pane = page.locator('.clip-pane');
  await pane.waitFor({ timeout: 5000 });
  const items = pane.locator('button.item');
  check(await pane.getByRole('heading', { name: 'Clipboard' }).count() === 1, 'clipboard pane: has its heading');
  check(await items.count() === 2, 'clipboard pane: lists both copies');
  check((await items.first().getAttribute('aria-label')) === 'Paste: Beta plain', 'clipboard pane: newest first, labelled');
  if (shot) await pane.screenshot({ path: shot });
  await items.nth(1).click();
  await quiet(400);
  const last = await ed('const p = ed.state.doc.lastChild; const o = []; p.forEach((n) => o.push([n.text, n.marks.map((m) => m.type.name).join()])); return o;');
  check(JSON.stringify(last) === JSON.stringify([['EndAlpha ', ''], ['bold', 'bold']]), `clipboard pane: the older item pastes with its formatting (${JSON.stringify(last)})`);
  // Paste all puts both in, oldest first, and one undo takes them out again, one redo back.
  const doc = () => ed('return JSON.stringify(ed.getJSON())');
  const before = await doc();
  await pane.locator('[data-clip="pasteAll"]').click();
  await quiet(400);
  const all = await ed('return ed.state.doc.lastChild.textContent');
  check(all === 'EndAlpha boldAlpha boldBeta plain', `clipboard pane: Paste all, oldest first (${all})`);
  const after = await doc();
  await page.keyboard.press(`${MOD}+z`);
  await quiet();
  check(await doc() === before, 'clipboard pane: one undo takes Paste all back whole');
  await page.keyboard.press(`${MOD}+Shift+z`);
  await quiet();
  check(await doc() === after, 'clipboard pane: one redo puts Paste all back whole');
  await page.keyboard.press(`${MOD}+z`);
  await quiet();
  check(await doc() === before, 'clipboard pane: the single paste before stays its own step');
  await pane.locator('button.del').first().click();
  check(await items.count() === 1, 'clipboard pane: deletes an item');
  await pane.locator('[data-clip="clearAll"]').click();
  check(await items.count() === 0 && await pane.locator('.empty').count() === 1, 'clipboard pane: clears all');
  await pane.getByRole('button', { name: 'Close' }).click();
}
