// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// AutoCorrect of a word ended by Enter, Shift+Enter or Tab (text, list, cell, header, recorded),
// and the keys for the en and em dash. run.mjs calls it; alone: `DOM_PORT=n node tests/dom/wordKeys.mjs`.
import { pathToFileURL } from 'node:url';
import { MOD, checker, collectErrors, openApp, previewServer } from '../browser.mjs';

const BODY = '.tiptap-host .tiptap';

export async function wordKeys(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'word keys: ');
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('edentext-doc-language', 'en');
    localStorage.setItem('edentext-ai', '{"enabled":false}');
    localStorage.setItem('edentext-user-name', 'Ann');
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector(BODY, { timeout: 15_000 });
  const off = [];
  const blocks = (sel = BODY) => page.evaluate((s) => {
    const out = [];
    document.querySelector(s).editor.state.doc.descendants((n) => { if (n.isTextblock) out.push(n.textBetween(0, n.content.size, undefined, '|')); return !n.isTextblock; });
    return out.join(' / ');
  }, sel);
  const same = async (what, want, sel) => { const got = await blocks(sel); if (got !== want) off.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); };
  // TipTap's focus lands a frame later.
  const focused = () => page.waitForFunction((s) => document.activeElement === document.querySelector(s), BODY);
  const fresh = async (html = '<p></p>', at = 1) => {
    await page.evaluate(([s, html, at]) => document.querySelector(s).editor.chain().setContent(html).setTextSelection(at).focus().run(), [BODY, html, at]);
    await focused();
  };
  const keys = async (...list) => { for (const k of list) await (k.startsWith('>') ? page.keyboard.press(k.slice(1)) : page.keyboard.type(k)); };

  await fresh();
  await keys('A - b', '>Enter', 'take 1/2', '>Shift+Enter', 'and "c"', '>Enter', 'at http://x.org/a--b', '>Enter', 'end');
  await same('text', 'A – b / Take ½|and “c” / At http://x.org/a--b / end');
  await fresh();
  await keys('A - b', '>Enter', `>${MOD}+z`);
  await same('first undo', 'A - b / ');
  await fresh();
  await keys('1. A - b', '>Enter', 'c - d', '>Enter');
  await same('list', 'A – b / C – d / ');
  // The page draws the label typed, and the numbering menu marks and changes it.
  const drawn = () => page.evaluate((s) => [...document.querySelectorAll(`${s} ol > li > p`)].map((p) => {
    const style = getComputedStyle(p, '::before');
    return style.content + (p.closest('ol').dataset.listStyle ?? '');
  }).join(), BODY);
  const labels = {};
  for (const m of ['1)', '(1)', 'a)', '(a)']) {
    await fresh();
    await keys(`${m} First`, '>Enter', 'second', '>Enter', 'third', '>Tab');
    await same(m, 'First / Second / Third\t');
    labels[m] = await drawn();
    await page.click('.ribbon-tab[data-tab="home"]');
    await page.click('[data-cmd="numberingMenu"]');
    const marked = () => page.locator('.ribbon-menu button.selected .marker').allTextContents();
    await page.keyboard.press('Escape');
    await page.evaluate((s) => document.querySelector(s).editor.chain().setTextSelection(4).focus().run(), BODY);
    await page.click('[data-cmd="numberingMenu"]');
    if ((await marked()).join() !== m) off.push(`menu on ${m}: ${await marked()}`);
    await page.locator('.ribbon-menu button', { has: page.locator('.marker', { hasText: /^1\)$/ }) }).click();
    await page.click('[data-cmd="numberingMenu"]');
    if ((await marked()).join() !== '1)') off.push(`1) picked over ${m}: ${await marked()}`);
    await page.keyboard.press('Escape');
  }
  if (process.env.SWEEP_LOG) console.log(labels);
  await fresh();
  await keys('(1) First', '>Enter', `>${MOD}+z`);
  await same('undo of a list', '(1) First');
  await fresh('<table><tr><td><p></p></td><td><p>old - x</p></td></tr></table><p>y</p>', 4);
  await keys('A - b', '>Tab');
  await same('cell', 'A – b / old - x / y');
  await page.evaluate((s) => { const { editor } = document.querySelector(s); let at = 0; editor.state.doc.descendants((n, p) => { if (n.text === 'old - x') at = p + n.nodeSize; }); editor.commands.setTextSelection(at); }, BODY);
  await keys('>Enter');
  await same('text that was there', 'A – b / old - x /  / y');

  await fresh();
  await page.click('.ribbon-tab[data-tab="review"]');
  await page.click('.ribbon-body [data-cmd="trackChanges"]');
  await page.evaluate((s) => document.querySelector(s).editor.commands.focus(), BODY);
  await focused();
  await keys('A - b', '>Enter', 'c');
  await same('recorded', 'A – b / c');
  const marked = await page.evaluate((s) => {
    let all = true;
    document.querySelector(s).editor.state.doc.descendants((n) => { if (n.isText) all &&= n.marks.some((m) => m.type.name === 'insertion') && !n.marks.some((m) => m.type.name === 'deletion'); });
    return all;
  }, BODY);
  if (!marked) off.push('recorded: not all text is an insertion');
  await page.click('.ribbon-body [data-cmd="trackChanges"]');

  const zone = page.locator('.hf-header, .pb-header, .header-zone').first();
  if (await zone.count()) {
    await zone.dblclick({ timeout: 5000 }).catch(() => zone.dispatchEvent('dblclick'));
    await page.waitForTimeout(400);
    await keys('A - b', '>Enter', 'c');
    const text = await page.evaluate(() => document.activeElement?.closest('.ProseMirror')?.innerText.replace(/\s*\n\s*/g, ' / ').trim());
    if (text !== 'A – b / c') off.push(`header: ${JSON.stringify(text)}`);
    await keys('>Escape');
  } else off.push('no header zone found');
  check(off.length === 0, `AutoCorrect takes the word that Enter, a line break or Tab ends, once and only where it was typed${off.length ? `: ${off.join(' | ')}` : ''}`);
  off.length = 0;

  await fresh();
  const zoom = () => page.evaluate(() => [window.devicePixelRatio, localStorage.getItem('edentext-zoom')].join());
  const before = await zoom();
  await keys('a', '>Alt+Minus', 'b', '>Alt+Shift+Minus', 'c', '>Alt+NumpadSubtract', 'd');
  // A Mac types its own dash into the page where no key is bound: one each, never two.
  await same('dashes', 'a–b—c–d');
  if (await zoom() !== before) off.push('the dash keys changed the zoom');
  check(off.length === 0, `Alt+- and Alt+Shift+- type an en and an em dash${off.length ? `: ${off.join(' | ')}` : ''}`);
  await page.close();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await wordKeys(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
