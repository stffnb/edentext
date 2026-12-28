// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A variable's description: typed in the dialog, the tooltip of its field, kept over a reload
// and by no copy of the text. run.mjs calls it; alone: `DOM_PORT=n node tests/dom/variableNotes.mjs`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer } from '../browser.mjs';

const BODY = '.tiptap-host .tiptap';
const NOTE = 'Who the <b>letter</b> is for';

export async function variableNotes(browser, port, check, pageErrors) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'variable descriptions: ');
  page.on('dialog', (d) => d.accept());
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
  await page.waitForSelector(BODY, { timeout: 15_000 });
  const open = () => page.evaluate(() => window.dispatchEvent(new CustomEvent('odf-open-variables')));
  const dialog = page.locator('dialog[open][aria-label="Variables"]');
  await page.locator(BODY).click();
  await open();
  await dialog.getByLabel('Name').fill('client');
  await dialog.getByLabel('Value', { exact: true }).fill('Smith');
  await dialog.getByLabel('Description').fill(NOTE);
  if (process.env.SHOTS) await dialog.screenshot({ path: `${process.env.SHOTS}/variables.png` });
  await dialog.getByRole('button', { name: 'Insert', exact: true }).click();
  const field = page.locator(`${BODY} [data-variable-field="client"]`);
  await field.hover();
  const got = await page.evaluate((s) => { const ed = document.querySelector(s).editor; return { title: document.querySelector(`${s} [data-variable-field]`).title, html: ed.getHTML(), text: ed.getText().trim() }; }, BODY);
  check(got.title === NOTE && got.text === 'Smith' && !got.html.includes('letter'), `a variable's description is its field's tooltip and stays out of the text (${JSON.stringify(got)})`);
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector(BODY, { timeout: 15_000 });
  await open();
  const kept = await dialog.getByLabel('Description').inputValue();
  check(kept === NOTE, `the description is there after a reload (${JSON.stringify(kept)})`);
  await dialog.getByLabel('Description').fill('');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  if (await field.count()) {
    await page.mouse.move(5, 5);
    await field.hover();
    check(await field.getAttribute('title') === null, 'a description removed takes the tooltip with it');
  } else check(false, 'the field is there after a reload');
  await page.close();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await variableNotes(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
