// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A picture its file only links to (utils/linkedPicture.ts) shows as a placeholder, and nothing
// asks its server for it: opening, copying, print preview, printing, both PDFs, saving, the
// HTML export and reloading. The saved file links to the same address again.
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/linkedPicture.mjs`.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { answerUnsaved, checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';

const FAR = 'http://linked.invalid/pic.png?a=1&b=2', TARGET = FAR.replace('&', '&amp;');
const P = 'http://schemas.openxmlformats.org/', R = `${P}officeDocument/2006/relationships`, O = 'urn:oasis:names:tc:opendocument:xmlns:';
const zip = (files) => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
const picture = (id) => `<w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="952500"/><wp:docPr id="${id}" name="p" descr="Linked"/><a:graphic><a:graphicData uri="${P}drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:link="rP"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const NS = `xmlns:w="${P}wordprocessingml/2006/main" xmlns:r="${R}" xmlns:wp="${P}drawingml/2006/wordprocessingDrawing" xmlns:a="${P}drawingml/2006/main" xmlns:pic="${P}drawingml/2006/picture"`;
const rels = (body) => `<Relationships xmlns="${P}package/2006/relationships">${body}</Relationships>`;
const LINK = `<Relationship Id="rP" Type="${R}/image" Target="${TARGET}" TargetMode="External"/>`;
const FILES = {
  docx: () => zip({
    '[Content_Types].xml': `<Types xmlns="${P}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`,
    '_rels/.rels': rels(`<Relationship Id="r" Type="${R}/officeDocument" Target="word/document.xml"/>`),
    'word/_rels/document.xml.rels': rels(`${LINK}<Relationship Id="rH" Type="${R}/header" Target="header1.xml"/>`),
    'word/_rels/header1.xml.rels': rels(LINK),
    'word/header1.xml': `<w:hdr ${NS}><w:p>${picture(2)}</w:p></w:hdr>`,
    'word/document.xml': `<w:document ${NS}><w:body><w:p><w:r><w:t>Linked in docx</w:t></w:r></w:p><w:p>${picture(1)}</w:p><w:sectPr><w:headerReference w:type="default" r:id="rH"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`,
  }),
  odt: () => zip({
    'content.xml': `<office:document-content xmlns:office="${O}office:1.0" xmlns:text="${O}text:1.0" xmlns:draw="${O}drawing:1.0" xmlns:svg="${O}svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"><office:body><office:text><text:p>Linked in odt</text:p><text:p><draw:frame svg:width="5cm" svg:height="2.5cm" text:anchor-type="as-char"><draw:image xlink:href="${TARGET}" xlink:type="simple"/></draw:frame></text:p></office:text></office:body></office:document-content>`,
  }),
};

export async function linkedPicture(browser, port, check, pageErrors) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  collectErrors(page, pageErrors, 'linked picture: ');
  await answerUnsaved(page);
  const asked = [];
  context.on('request', (r) => { if (r.url().includes('linked.invalid')) asked.push(r.url()); });
  // A load the page's policy stopped was asked for all the same.
  await page.addInitScript(() => {
    window.__blocked = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__blocked.push(e.blockedURI));
    window.showSaveFilePicker = undefined;
  });
  const seen = async (step, format) => {
    const blocked = await page.evaluate(() => window.__blocked.splice(0));
    check(!asked.length && !blocked.length, `linked picture, ${format}, ${step}: its server is not asked (${JSON.stringify([...asked.splice(0), ...blocked])})`);
  };
  const shown = () => page.evaluate(() => {
    const out = [];
    document.querySelector('.tiptap-host .tiptap')?.editor?.state.doc.descendants((n) => { if (n.type.name === 'image') out.push([n.attrs.linked, n.attrs.src.slice(0, 18)]); });
    return JSON.stringify(out);
  });
  const want = JSON.stringify([[FAR, 'data:image/svg+xml']]);
  try {
    for (const format of ['docx', 'odt']) {
      await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
      await page.waitForSelector('.tiptap-host .tiptap', { timeout: 15_000 });
      await page.setInputFiles('input.file-input[accept*=".odt"]', { name: `linked.${format}`, mimeType: 'application/octet-stream', buffer: FILES[format]() });
      await page.waitForFunction((f) => document.querySelector('.tiptap-host .tiptap')?.textContent.includes(`Linked in ${f}`), format, { timeout: 15_000 });
      await settle(page, true, 60_000, 800);
      check(await shown() === want, `linked picture, ${format}: the placeholder holds the address (${await shown()})`);
      await seen('open', format);

      const copied = await page.evaluate(() => {
        const { editor } = document.querySelector('.tiptap-host .tiptap');
        editor.commands.selectAll();
        const data = new DataTransfer();
        editor.view.dom.dispatchEvent(Object.defineProperty(new ClipboardEvent('copy', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
        // Parsed into the page, as a paste elsewhere would.
        const host = document.body.appendChild(document.createElement('div'));
        host.innerHTML = data.getData('text/html');
        const at = [...host.querySelectorAll('*')].flatMap((e) => [...e.attributes].filter((a) => a.value.includes('linked.invalid')).map((a) => a.name));
        setTimeout(() => host.remove(), 300);
        return at.join();
      });
      await page.waitForTimeout(400);
      check(copied === 'data-linked', `linked picture, ${format}: the clipboard has the address as plain data (${copied})`);
      await seen('copy', format);

      await page.click('.ribbon-tab-file');
      await page.click('.ribbon-menu [data-cmd="printPreview"]');
      await page.waitForSelector('dialog[open] [data-print-go]', { timeout: 15_000 });
      await page.waitForTimeout(800);
      await seen('print preview', format);
      await page.evaluate(() => { window.__out = null; window.__edentextPrintSink = (html) => { window.__out = html; }; });
      await page.click('dialog[open] [data-print-go]:enabled');
      await page.waitForFunction(() => window.__out, null, { timeout: 60_000 });
      check(!await page.evaluate(() => { const out = window.__out; delete window.__edentextPrintSink; window.__printDone?.(); return out.includes('linked.invalid'); }),
        `linked picture, ${format}: the printed page does not name the address`);
      await seen('print', format);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));

      for (const kind of ['vector', 'raster']) {
        await page.evaluate(() => {
          window.__out = null;
          window.__edentextPrintSink = (html) => { window.__out = html; };
          window.__edentextPdfSink = (buf) => { window.__out = new TextDecoder('latin1').decode(buf); };
        });
        await page.click('.ribbon-tab-file');
        await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]');
        await page.check(`dialog[open] input[name="pdf-kind"][value="${kind}"]`);
        await page.click('dialog[open] [data-pdf-export-go]');
        await page.waitForFunction(() => window.__out, null, { timeout: 60_000 });
        const names = await page.evaluate(() => { const out = window.__out; delete window.__edentextPrintSink; delete window.__edentextPdfSink; window.__printDone?.(); return out.includes('linked.invalid'); });
        check(!names, `linked picture, ${format}: the ${kind} PDF does not name the address`);
        await seen(`${kind} PDF`, format);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      }

      const download = async (cmd, kind, go) => {
        await page.click('.ribbon-tab-file');
        await page.click(`.ribbon-menu [data-cmd="${cmd}"]`);
        await page.click(`dialog[open] [data-format="${kind}"]`);
        const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click(`dialog[open] ${go}`)]);
        return readFile(await file.path());
      };
      check(!(await download('export', 'html', '[data-export]')).includes('linked.invalid'), `linked picture, ${format}: the HTML export does not name the address`);
      for (const to of ['docx', 'odt']) {
        const files = unzipSync(new Uint8Array(await download('saveAs', to, '[data-save]')));
        const names = Object.entries(files).filter(([n, b]) => /\.(xml|rels)$/.test(n) && strFromU8(b).includes(TARGET)).map(([n]) => n).sort().join();
        const parts = to === 'odt' ? (format === 'docx' ? 'content.xml,styles.xml' : 'content.xml') : `word/_rels/document.xml.rels${format === 'docx' ? ',word/_rels/header1.xml.rels' : ''}`;
        check(names === parts, `linked picture, ${format} saved as ${to}: links to the address again (${names})`);
        await seen(`save as ${to}`, format);
      }

      await page.waitForTimeout(1500);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction((f) => document.querySelector('.tiptap-host .tiptap')?.textContent.includes(`Linked in ${f}`), format, { timeout: 15_000 });
      await settle(page, true, 60_000, 800);
      check(await shown() === want, `linked picture, ${format}: a reload keeps the address (${await shown()})`);
      await seen('reload', format);
    }
    // The watch itself: a picture that does name the address is noticed.
    await page.evaluate((src) => { document.body.appendChild(new Image()).src = src; }, FAR);
    await page.waitForTimeout(500);
    check(asked.length + await page.evaluate(() => window.__blocked.length) > 0, 'linked picture: a load of the address would be noticed');
  } finally {
    await context.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4186);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, pageErrors } = await openApp(PORT);
  try {
    await linkedPicture(browser, PORT, check, pageErrors);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
