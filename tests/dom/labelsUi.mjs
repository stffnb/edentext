// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// References ▸ Mail Merge ▸ Labels…: one label per record from the first free one on, each at
// its sheet's place on both pages. Alone: DOM_PORT=n [BROWSER=…] node tests/dom/labelsUi.mjs
import { fileURLToPath } from 'node:url';
import { checker, openApp, previewServer, settle } from '../browser.mjs';

const SHEET = { cols: 3, rows: 7, width: 63.5, height: 38.1, top: 15.15, left: 7.2, gapX: 2.55 }; // the fourth preset
const FIRST = 5, RECORDS = 25;

export async function labelsUi(page, check) {
  await page.locator('.ribbon-tab[data-tab="references"]').first().click();
  await page.locator('[data-cmd="mailMergeLabels"]:visible').first().click();
  const dialog = page.locator('dialog.labels-dialog');
  await dialog.locator('select').first().selectOption('3');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dialog.locator('.actions button').first().click()]);
  await chooser.setFiles({ name: 'l.csv', mimeType: 'text/csv', buffer: Buffer.from(`Name,Extra,City\n${Array.from({ length: RECORDS }, (_, i) => `N${i + 1},${i % 2 ? 'c/o' : ''},Town`).join('\n')}\n`) });
  await dialog.locator('textarea').fill('');
  for (const [i, column] of ['Name', 'Extra', 'City'].entries()) {
    if (i) await page.keyboard.press('Enter');
    await dialog.locator('.columns button', { hasText: column }).click();
  }
  const first = dialog.locator('.grid input').first();
  await first.fill(String(FIRST));
  await first.press('Tab');
  await dialog.locator('.primary').click();
  await page.waitForFunction(() => document.querySelector('.tiptap').editor.state.doc.textContent.startsWith('N1Town'), null, { timeout: 15_000 });
  await settle(page, true);
  const labels = await page.evaluate(() => {
    const paper = document.querySelector('.paper').getBoundingClientRect(), mm = 25.4 / 96;
    return [...document.querySelectorAll('.tiptap td')].map((td) => {
      const r = td.getBoundingClientRect();
      return { text: td.innerText.trim().replace(/\n+/g, '|'), x: (r.left - paper.left) * mm, y: (r.top - paper.top) * mm, w: r.width * mm, h: r.height * mm };
    }).filter((l) => l.text);
  });
  const off = labels.map((l, i) => {
    const at = i + FIRST - 1, perSheet = SHEET.cols * SHEET.rows, on = at % perSheet;
    const x = SHEET.left + (on % SHEET.cols) * (SHEET.width + SHEET.gapX);
    const y = Math.floor(at / perSheet) * (1143 * 25.4 / 96) + SHEET.top + Math.floor(on / SHEET.cols) * SHEET.height;
    return Math.max(Math.abs(l.x - x), Math.abs(l.y - y), Math.abs(l.w - SHEET.width), Math.abs(l.h - SHEET.height));
  });
  const worst = Math.max(...off);
  check(labels.length === RECORDS && worst < 0.5, `labels: each at its place on two sheets (${labels.length} labels, ${worst.toFixed(2)} mm off at most)`);
  check(labels[0]?.text === 'N1|Town' && labels[1]?.text === 'N2|c/o|Town', `labels: an empty line goes (${labels.slice(0, 2).map((l) => l.text).join(' ')})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(port);
  const { browser, page } = await openApp(port);
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForSelector('.ribbon-tab');
    await labelsUi(page, check);
  } catch (err) {
    check(false, `labels threw: ${err.message ?? err}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
