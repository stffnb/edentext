// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Boots the desktop app on ../dist and checks what the main process owns:
// the app:// origin, the native save picker, and external links staying outside.
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { previewDrift } from '../tests/smoke/pdfSections.mjs';

// APP=<packaged binary> checks a built app instead of this checkout. playwright-core
// sits in the root node_modules and cannot find this electron itself.
// An own profile: a running EdenText holds the single-instance lock of the default one.
const profile = `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'edentext-smoke-'))}`;
const app = await electron.launch(
  process.env.APP
    ? { executablePath: process.env.APP, args: [profile] }
    : { executablePath: createRequire(import.meta.url)('electron'), args: ['.', profile], cwd: import.meta.dirname },
);
const errors = [];
try {
  const page = await app.firstWindow();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForSelector('.ProseMirror', { timeout: 30_000 });
  assert.equal(await page.evaluate(() => location.origin), 'app://edentext');
  assert.equal(await page.evaluate(() => typeof window.showSaveFilePicker), 'function');

  await page.click('.ProseMirror');
  await page.keyboard.type('Hallo');
  assert.match(await page.locator('.ProseMirror').innerText(), /Hallo/);

  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => void globalThis.opened.push(url);
  });
  await page.evaluate(() => window.open('https://example.invalid/', '_blank'));
  await page.waitForTimeout(500);
  assert.equal(app.windows().length, 1, 'external link opened an app window');
  assert.deepEqual(await app.evaluate(() => globalThis.opened), ['https://example.invalid/']);

  // The page gets the clipboard and installed fonts, and nothing it does not use.
  const granted = await page.evaluate(async () => {
    await navigator.clipboard.writeText('x');
    return [await navigator.clipboard.readText(), (await queryLocalFonts()).length > 0, await Notification.requestPermission()];
  });
  assert.deepEqual(granted, ['x', true, 'denied']);

  // The print page, served with its own script-free policy, still renders to PDF.
  const pdf = await page.evaluate(async () => {
    const bytes = await window.edentextDesktop.printToPdf('<p>Druck</p>');
    return new TextDecoder().decode(bytes.slice(0, 5));
  });
  assert.equal(pdf, '%PDF-');

  // The raster print's pages are the window's blob: pictures; the print page resolves them.
  const image = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 40 });
    c.getContext('2d').fillRect(0, 0, 40, 40);
    const url = URL.createObjectURL(await new Promise((r) => c.toBlob(r, 'image/jpeg')));
    const bytes = await window.edentextDesktop.printToPdf(`<img src="${url}">`);
    return /\/Subtype\s*\/Image/.test(new TextDecoder('latin1').decode(bytes));
  });
  assert.ok(image, 'blob: picture missing from the print page');

  // Print: the app's window lists the printers; a printer or settings it did not list are refused.
  const printers = await page.evaluate(() => window.edentextDesktop.printers());
  assert.ok(Array.isArray(printers) && printers.every((p) => typeof p.name === 'string' && typeof p.isDefault === 'boolean'));
  const refused = await page.evaluate(async () => Promise.all([
    window.edentextDesktop.print('<p>x</p>', { deviceName: '\u0000no such printer', copies: 1, duplex: 'simplex', grayscale: false }),
    window.edentextDesktop.print('<p>x</p>', { deviceName: 'x', copies: 0, duplex: 'simplex', grayscale: false }),
  ].map((p) => p.then(() => 'printed', (e) => String(e.message)))));
  assert.match(refused[0], /No printer named/);
  assert.match(refused[1], /EINVAL/);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+p' : 'Control+p');
  await page.waitForSelector('.print-preview[open] :is([data-print-printer], [role="alert"])', { timeout: 15_000 });
  assert.equal(await page.locator('.print-preview [data-print-printer] option').count(), printers.length);
  // The preview's page copy, made before the window opened, still has the text where the page has it.
  assert.ok((await previewDrift(page)).every((d) => d <= 1), 'print preview: text shifted against the page');
  await page.keyboard.press('Escape');

  // The service worker cannot register on app://; main.ts swallows that.
  assert.deepEqual(errors.filter((e) => !/service ?worker/i.test(e)), []);
  console.log('desktop smoke ok');
} finally {
  // Skip the unload guard the typed text arms.
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
