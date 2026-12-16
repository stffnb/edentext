// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Insert ▸ Quick Parts through its own menu: a selection saved as AutoText under a typed name,
// the entry inserted again from the AutoText submenu, and a field from the Field submenu.
// run.mjs calls it; a probe can call it alone (`shot` saves the open menu).
export async function quickPartsUi(page, check, shot) {
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const quiet = (ms = 200) => page.waitForTimeout(ms);
  const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  await page.evaluate(() => localStorage.removeItem('edentext-autotext'));
  await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run()`, { type: 'doc', content: [para('Kind regards'), para('End')] });
  await quiet(400);
  await page.locator('.ribbon-tab', { hasText: 'Insert' }).first().click();
  const button = page.locator('.ribbon button[data-cmd="autoText"]');
  const menu = page.locator('.ribbon-menu:has(.rb-sub-wrap)');
  const sub = (name) => menu.locator('.rb-sub-trigger', { hasText: name });
  const panel = (name) => menu.locator('.rb-sub-wrap', { has: page.locator('.rb-sub-trigger', { hasText: name }) }).locator('.rb-submenu');

  // Nothing stored yet: the submenu says so, and saving needs a selection.
  await ed('ed.chain().focus().setTextSelection(1).run()');
  await button.click();
  await sub('AutoText').hover();
  check(await panel('AutoText').isVisible(), 'quick parts: AutoText opens beside the menu on hover');
  check(await panel('AutoText').locator('.rb-menu-empty').count() === 1, 'quick parts: an empty library says so');
  check(await menu.locator('[data-cmd="autoTextSave"]').isDisabled(), 'quick parts: saving waits for a selection');
  await page.keyboard.press('Escape');

  // Save Selection as AutoText asks for a name and adds the entry.
  await ed('ed.chain().focus().setTextSelection({ from: 1, to: 13 }).run()');
  await button.click();
  await sub('AutoText').click();
  await menu.locator('[data-cmd="autoTextSave"]').click();
  const prompt = page.locator('dialog[open] input').first();
  await prompt.waitFor({ timeout: 5000 });
  await prompt.fill('Closing');
  await page.keyboard.press('Enter');
  await quiet(300);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('edentext-autotext') ?? '[]').map((e) => e.name));
  check(JSON.stringify(stored) === '["Closing"]', `quick parts: Save Selection as AutoText adds the entry (${JSON.stringify(stored)})`);

  // The entry inserts at the caret from the submenu, reached by keyboard.
  await ed('ed.chain().focus("end").run()');
  await button.click();
  await sub('AutoText').focus();
  await page.keyboard.press('ArrowRight');
  await quiet(100);
  const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
  check(focused === 'Closing', `quick parts: the arrow key enters the submenu on its first entry (${focused})`);
  check((await panel('AutoText').locator('button', { hasText: 'Closing' }).getAttribute('title')) === 'Kind regards', 'quick parts: an entry previews its text');
  if (shot) await page.screenshot({ path: shot, clip: await menuClip(page, menu, panel('AutoText')) });
  await page.keyboard.press('Enter');
  await quiet(300);
  const text = await ed('return ed.state.doc.textContent');
  check(text.endsWith('EndKind regards'), `quick parts: the entry inserts at the caret (${text})`);

  // Field ▸ the Field menu's own rows: a document property field at the caret.
  await button.click();
  await sub('Field').hover();
  await panel('Field').locator('button', { hasText: 'File name' }).click();
  await quiet(300);
  const fields = await ed('const k = []; ed.state.doc.descendants((n) => { if (n.type.name === "docInfoField") k.push(n.attrs.kind); }); return k;');
  check(JSON.stringify(fields) === '["fileName"]', `quick parts: Field inserts a field (${JSON.stringify(fields)})`);
  check(await menu.count() === 0, 'quick parts: the menu closes after a pick');
  await page.evaluate(() => localStorage.removeItem('edentext-autotext'));
}

// The menu and its open submenu together, with a margin.
async function menuClip(page, menu, panel) {
  const a = await menu.boundingBox();
  const b = await panel.boundingBox();
  const x = Math.min(a.x, b.x) - 12, y = Math.min(a.y, b.y) - 60;
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x + 12, height: Math.max(a.y + a.height, b.y + b.height) - y + 12 };
}
