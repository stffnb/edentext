// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// After one visit the app starts without a network, and saves and opens a file there.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { devices } from 'playwright-core';
import { checker, openApp, previewServer } from '../browser.mjs';
import { lines, phoneOf, ready, setDoc } from './phone.mjs';

/** On a server of its own at `port`, which it stops: that is the lost network. */
export async function phoneOffline(browser, port, check) {
  if (!phoneOf(browser)) return;
  let server = await previewServer(port, true);
  const context = await browser.newContext({ ...devices[phoneOf(browser)], locale: 'en-US' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await ready(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    if (server) process.kill(-server.pid);
    server = null;
    await page.waitForTimeout(800);
    await page.goto('about:blank');
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await ready(page);
    check(true, 'offline: the app starts after one visit');
    await setDoc(page, '<p>Written without a network</p>');
    await page.evaluate(() => { window.showSaveFilePicker = undefined; document.querySelector('.ribbon-tab-file').click(); });
    await page.waitForSelector('.ribbon-menu [data-cmd="saveAs"]');
    await page.evaluate(() => document.querySelector('.ribbon-menu [data-cmd="saveAs"]').click());
    await page.click('dialog[open] [data-format="docx"]');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] [data-save]')]);
    const buffer = await readFile(await file.path());
    check(buffer.length > 1000, `offline: a document is saved (${buffer.length} bytes)`);
    await setDoc(page, '<p>Other</p>');
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: 'a.docx', mimeType: 'application/octet-stream', buffer });
    await page.waitForTimeout(500);
    const discard = page.locator('dialog[open] [data-choice="discard"], dialog[open] button:has-text("Don")').first();
    if (await discard.count()) await discard.click();
    await page.waitForTimeout(3000);
    const now = await lines(page);
    check(now.join().replace('|', '').includes('Written without a network'), `offline: the file opens (${now}; ${await page.evaluate(() => document.querySelector('dialog[open]')?.innerText.slice(0, 120) ?? 'no dialog')})`);
    // What was never fetched says so, blaming no script blocker.
    const says = [];
    page.on('dialog', (d) => says.push(d.message()));
    for (const cmd of ['print', 'export']) {
      says.length = 0;
      await page.evaluate(() => document.querySelector('.ribbon-tab-file').click());
      await page.waitForSelector(`.ribbon-menu [data-cmd="${cmd}"]`);
      await page.evaluate((cmd) => document.querySelector(`.ribbon-menu [data-cmd="${cmd}"]`).click(), cmd);
      // The kind of file, then the PDF's own window.
      if (cmd === 'export') for (let i = 0; i < 2; i++) { await page.locator('dialog[open] button', { hasText: /^Export$/ }).click(); await page.waitForTimeout(600); }
      for (let i = 0; i < 50 && !says.length; i++) await page.waitForTimeout(100);
      check(says.length === 1 && says[0].includes('there is no connection'), `offline: ${cmd} names the missing connection (${JSON.stringify(says)})`);
    }
  } catch (e) { check(false, `offline: ${String(e.message ?? e).slice(0, 200)}`); } finally {
    await context.close();
    if (server) process.kill(-server.pid);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const { browser } = await openApp(PORT);
  await phoneOffline(browser, PORT, check).finally(() => browser.close());
  process.exit(failures.length ? 1 : 0);
}
