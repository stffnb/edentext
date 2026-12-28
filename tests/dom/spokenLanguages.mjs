// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The dictation menu's languages, those without a dictionary here included: Telugu chosen reaches
// the recognizer and its words the text. run.mjs calls it; alone: `DOM_PORT=n node tests/dom/spokenLanguages.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer } from '../browser.mjs';

const BODY = '.tiptap-host .tiptap';

export async function spokenLanguages(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 700 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'spoken languages: ');
  await page.addInitScript(() => {
    class FakeRecognition {
      constructor() { window.__rec = this; }
      start() { window.__recLang = this.lang; }
      stop() {}
      abort() {}
      hear(text) {
        const result = Object.assign([{ transcript: text }], { isFinal: true });
        this.onresult?.({ resultIndex: 0, results: Object.assign([result], { length: 1 }) });
      }
    }
    window.SpeechRecognition = window.webkitSpeechRecognition = FakeRecognition;
    localStorage.setItem('edentext-dictation', JSON.stringify({ consent: true }));
  });
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await page.waitForSelector(BODY, { timeout: 15_000 });
  await page.evaluate((s) => document.querySelector(s).editor.chain().setContent('<p>నమస్తే</p>').setTextSelection(7).focus().run(), BODY);
  await page.locator('.dictation .rb-split-caret, .dictation [aria-haspopup]').last().click();
  const menu = page.locator('.dictation .ribbon-menu');
  await menu.waitFor({ timeout: 3000 });
  const box = await menu.evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, high: innerHeight, scrolls: el.scrollHeight > el.clientHeight + 1, rows: el.querySelectorAll('button').length }; });
  check(box.top >= 0 && box.bottom <= box.high && box.scrolls && box.rows > 40, `the spoken languages stay in the window and scroll (${JSON.stringify(box)})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dictation-menu.png` });
  await menu.getByText('తెలుగు', { exact: true }).click();
  await page.locator('[data-cmd="dictate"]').first().click();
  await page.waitForFunction(() => window.__recLang, null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => { window.__rec.hear('మీరు ఎలా ఉన్నారు'); window.__rec.hear('new line'); });
  const got = await page.evaluate((s) => ({ lang: window.__recLang, text: document.querySelector(s).editor.getText() }), BODY);
  check(got.lang === 'te-IN' && got.text === 'నమస్తే మీరు ఎలా ఉన్నారు new line', `dictation hears Telugu, chosen in the menu (${JSON.stringify(got)})`);
  await page.close();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await spokenLanguages(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
