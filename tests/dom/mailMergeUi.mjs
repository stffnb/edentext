// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The mail merge's record box, typing beside a line the previewed record drops, a column in
// conditional text's outcome, and the find
// bar's count after Replace All. Alone: DOM_PORT=n [BROWSER=…] node tests/dom/mailMergeUi.mjs
import { fileURLToPath } from 'node:url';
import { checker, openApp, previewServer } from '../browser.mjs';

export async function mailMergeUi(page, check, MOD) {
  const ed = (fn) => page.evaluate((f) => new Function('ed', f)(document.querySelector('.tiptap').editor), fn);
  const cmd = (c) => page.locator(`[data-cmd="${c}"]:visible`).first().click();
  await ed(`const f = (name) => ({ type: 'mergeField', attrs: { name } }), br = { type: 'hardBreak' };
    ed.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [f('A'), br, f('B'), br, f('C')] }, { type: 'paragraph', content: [{ type: 'text', text: 'a report, Report' }] }] });`);
  await page.locator('.ribbon-tab', { hasText: 'References' }).first().click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), cmd('mailMergeSource')]);
  await chooser.setFiles({ name: 's.csv', mimeType: 'text/csv', buffer: Buffer.from('A,B,C\none,two,three\nuno,,tre\n') });
  await page.locator('[data-cmd="mailMergePreview"]:not([disabled])').click();
  const box = page.locator('[data-cmd="mailMergeRecord"] input'), shown = [];
  for (const typed of ['2', '99', '']) {
    await box.fill(typed);
    await box.press('Enter');
    await page.waitForTimeout(150);
    shown.push(await box.inputValue());
  }
  check(shown.join() === '2,2,1', `mail merge: the record box shows the record in force (${shown})`);
  await box.fill('2');
  await box.press('Enter');
  // After the first break, before the hidden field and its break.
  await ed('ed.commands.focus(3)');
  await page.waitForTimeout(200);
  await page.keyboard.type('Q');
  await page.waitForTimeout(200);
  const typed = await ed(`return ed.getJSON().content[0].content.map((n) => n.text ?? n.attrs?.name ?? '/').join('')`);
  check(typed === 'A/QB/C', `mail merge: a letter beside a dropped line keeps the line breaks (${typed})`);
  // Conditional text whose texts take columns from the buttons, filled per record.
  await ed('ed.commands.focus("end"); window.dispatchEvent(new CustomEvent("odf-open-conditional-text"))');
  const dialog = page.locator('dialog[open]'), column = (name) => dialog.locator('.columns button', { hasText: name }).click();
  await column('B');
  await page.keyboard.type(' != ""');
  await dialog.locator('input').nth(1).fill('Dear ');
  await column('B');
  await dialog.locator('input').nth(2).fill('Hello ');
  await column('A');
  await dialog.locator('button.primary').click();
  // The field put in takes the keys a moment later, which would end in the page.
  await page.waitForTimeout(300);
  const outcomes = [];
  for (const n of ['1', '2']) {
    await box.fill(n);
    await box.press('Enter');
    await page.waitForTimeout(150);
    outcomes.push(await page.locator('.tiptap [data-conditional-text]').innerText());
  }
  check(outcomes.join('|') === 'Dear two|Hello uno', `mail merge: a condition's texts name columns (${outcomes.join('|')})`);
  await ed('ed.commands.undo()');
  await page.keyboard.press(`${MOD}+f`);
  const bar = page.locator('.find-bar');
  await bar.locator('input[placeholder="Find"]').fill('report');
  if (!(await bar.locator('input[placeholder^="Replace"]').count())) await bar.locator('.fb-expand').click();
  await bar.locator('input[placeholder^="Replace"]').fill('bill');
  await bar.locator('button', { hasText: /^All$/ }).click();
  await page.waitForTimeout(200);
  const said = [await bar.locator('.fb-count').innerText(), await ed('return ed.state.doc.lastChild.textContent')];
  check(said.join('|') === '2 replaced|a bill, Bill', `find bar: Replace All says how many (${said.join('|')})`);
  await page.keyboard.press('Escape');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForSelector('.ribbon-tab');
    await mailMergeUi(page, check, process.platform === 'darwin' ? 'Meta' : 'Control');
  } catch (err) {
    check(false, `mail merge threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
