// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The western text of a run whose western font is missing stands in that font's substitute,
// though its asian font is installed and has letters of its own (fontPairDeclarations).
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/fontPair.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, devServer, openApp, settle } from '../browser.mjs';

export async function fontPair(browser, port, check, pageErrors) {
  const context = await browser.newContext({ locale: 'en-US' }), page = await context.newPage();
  collectErrors(page, pageErrors);
  try {
    await page.goto(`http://localhost:${port}/`);
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor, null, { timeout: 30_000 });
    await compare(page, check);
  } finally { await context.close(); }
}

async function compare(page, check) {
  // The fixed-pitch face stands for an installed asian font: every one of its letters is as wide.
  await page.evaluate(async () => {
    const rule = [...document.styleSheets].flatMap((s) => [...s.cssRules]).find((r) => r instanceof CSSFontFaceRule && /LiberationMono-Regular/.test(r.style.getPropertyValue('src')));
    const url = rule.style.getPropertyValue('src').match(/url\(["']?([^"')]*LiberationMono-Regular[^"')]*)/)[1];
    document.fonts.add(await new FontFace('Zqx Mincho', `url("${new URL(url, rule.parentStyleSheet.href ?? location.href)}")`).load());
  });
  const text = 'Will it fill a line — “Müller”';
  const run = (attrs, t = text) => ({ type: 'paragraph', content: [{ type: 'text', text: t, marks: [{ type: 'textStyle', attrs }] }] });
  const fonts = ['Zqx Antiqua', 'Aptos ExtraBold'];
  await page.evaluate((content) => document.querySelector('.tiptap').editor.commands.setContent({ type: 'doc', content }), [
    ...fonts.flatMap((fontFamily) => [run({ fontFamily }), run({ fontFamily, fontFamilyAsian: 'Zqx Mincho' })]),
    run({ fontFamily: 'Zqx Antiqua', fontFamilyAsian: 'Zqx Mincho' }, '■■■■'), run({ fontFamily: 'Zqx Mincho' }, '■■■■'),
  ]);
  await settle(page, true);
  const widths = await page.evaluate(() => [...document.querySelectorAll('.tiptap-host .tiptap > p')].map((p) => {
    const r = document.createRange(); r.selectNodeContents(p.querySelector('span'));
    return +r.getBoundingClientRect().width.toFixed(1);
  }));
  const pairs = fonts.map((_, i) => widths.slice(2 * i, 2 * i + 2));
  check(pairs.every(([a, b]) => Math.abs(a - b) < 0.3), `a missing western font's text is as wide beside an installed asian font as alone (${pairs.map((p) => p.join('/')).join(' ')})`);
  check(Math.abs(widths.at(-1) - widths.at(-2)) < 0.3, `a symbol stays the asian font's (${widths.slice(-2).join('/')})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DOM_PORT ?? 4951), { check, failures } = checker(), pageErrors = [];
  const server = await devServer(port), { browser } = await openApp(port);
  try {
    await fontPair(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
