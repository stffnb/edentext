// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Writes site/about/sample.odt, the document the live editor on edentext.app/about opens,
// from scripts/site/sample.ts with the app's own exporter, as the showcase does.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, openApp, devServer } from '../../tests/browser.mjs';

const PORT = 4188;
const server = await devServer(PORT);
const { browser, page, pageErrors } = await openApp(PORT);
try {
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 30_000 });
  const b64 = await page.evaluate(async () => {
    const [{ buildOdt }, { exportArgs }, mod] = await Promise.all([
      import('/src/lib/export/odt.ts'), import('/scripts/showcase/lib.ts'), import('/scripts/site/sample.ts'),
    ]);
    const u8 = await buildOdt(...exportArgs(await mod.build()));
    let out = '';
    for (let i = 0; i < u8.length; i += 0x8000) out += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(out);
  });
  const file = join(ROOT, 'site/about/sample.odt');
  await writeFile(file, Buffer.from(b64, 'base64'));
  console.log(`${file}: ${b64.length * 3 / 4 | 0} B`);
} finally {
  if (pageErrors.length) console.log(`page errors: ${pageErrors.join(' | ')}`);
  await browser.close();
  if (server) process.kill(-server.pid);
}
