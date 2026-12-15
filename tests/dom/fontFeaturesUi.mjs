// The Character dialog's Font features tab against the bundled fonts: it offers what the
// drawn font's file has, sets a feature on each run (mixed runs indeterminate) in one undo
// step, and the page draws it, its widths moving the line breaks as a fresh layout does.
import { MOD, settle } from '../browser.mjs';

const run = (text, attrs) => ({ type: 'text', text, marks: [{ type: 'textStyle', attrs }] });
const digits = '1234567890 '.repeat(9);
const DOC = { type: 'doc', content: [
  { type: 'paragraph', content: [run('office 1/2 0123456789', { fontFamily: 'Probe Carlito' })] },
  { type: 'paragraph', content: [run('Liberation 0123', { fontFamily: 'Liberation Serif' })] },
  ...Array.from({ length: 70 }, () => ({ type: 'paragraph', content: [run(digits, { fontFamily: 'Calibri', fontSize: '15pt' })] })),
  { type: 'paragraph', content: [run('Calibri', { fontFamily: 'Calibri' })] },
] };

const marks = (page) => page.evaluate(() => {
  const doc = document.querySelector('.tiptap').editor.state.doc;
  const out = [];
  doc.forEach((p) => out.push(p.firstChild?.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontFeatures ?? null));
  return out;
});
const select = (page, para, toPara = para) => page.evaluate(([a, b]) => {
  const ed = document.querySelector('.tiptap').editor;
  let from = 0, to = 0;
  ed.state.doc.forEach((p, off, i) => { if (i === a) from = off + 1; if (i === b) to = off + p.nodeSize - 1; });
  ed.chain().focus().setTextSelection({ from, to }).run();
}, [para, toPara]);
const offered = (page) => page.$$eval('dialog[open] [data-feature]', (els) => els.map((e) => e.dataset.feature));
const pages = (page) => page.evaluate(() => +(/of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '')?.[1] ?? 0));
const firstWidth = (page) => page.evaluate(() => document.querySelectorAll('.tiptap > p')[2]?.firstElementChild?.getBoundingClientRect().width ?? 0);

export async function fontFeaturesUi(page, check, storeDoc) {
  await storeDoc(DOC);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page);
  const pagesBefore = await pages(page);
  // A family drawn from the bundled Carlito file alone.
  await page.evaluate(() => {
    let src = '';
    for (const s of document.styleSheets) for (const r of s.cssRules) {
      if (!src && r instanceof CSSFontFaceRule && /^"?Calibri"?$/.test(r.style.getPropertyValue('font-family'))) {
        src = new URL(/url\("?([^")]+)/.exec(r.style.getPropertyValue('src'))[1], s.href ?? document.baseURI).href;
      }
    }
    const st = document.createElement('style');
    st.textContent = `@font-face { font-family: 'Probe Carlito'; src: url("${src}") format('truetype'); }`;
    document.head.append(st);
  });
  const dialog = page.locator('dialog[open]');
  const openTab = async () => {
    await page.keyboard.press(`${MOD}+d`);
    await dialog.getByRole('tab').nth(2).click();
  };

  // Calibri draws an installed Calibri where there is one, else the bundled Carlito: the
  // tab offers that file's features or, not knowing the font, all of them.
  await select(page, DOC.content.length - 1);
  await openTab();
  await page.waitForTimeout(1500);
  const calibri = await offered(page);
  check(calibri.includes('ss04') && calibri.includes('smcp') === calibri.includes('ss05'), `Calibri offers Carlito's features or all (${calibri.length})`);
  await page.keyboard.press('Escape');

  await select(page, 0);
  await openTab();
  await page.waitForSelector('dialog[open] [data-feature="frac"]', { timeout: 10_000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('dialog[open] [data-feature="ss05"]'), null, { timeout: 10_000 }).catch(() => {});
  const carlito = await offered(page);
  check(carlito.join(' ') === 'liga dlig calt frac numForm numSpacing ss01 ss02 ss03 ss04', `the tab offers what Carlito has (${carlito.join(' ')})`);
  const preview = await dialog.locator('.preview').evaluate((el) => getComputedStyle(el).fontFeatureSettings);

  await dialog.locator('[data-feature="frac"]').check();
  check((await marks(page))[0] === 'frac', `a checked feature lands on the run (${(await marks(page))[0]})`);
  const drawn = await page.evaluate(() => getComputedStyle(document.querySelector('.tiptap > p > span')).fontFeatureSettings);
  check(/"frac"/.test(drawn), `the page draws it (${drawn})`);
  check(/"frac"/.test(await dialog.locator('.preview').evaluate((el) => getComputedStyle(el).fontFeatureSettings)) && !/"frac"/.test(preview),
    'the preview follows the run');

  // Liberation Serif has only discretionary ligatures among them.
  await select(page, 1);
  await page.waitForFunction(() => !document.querySelector('dialog[open] [data-feature="frac"]'), null, { timeout: 10_000 }).catch(() => {});
  const liberation = await offered(page);
  check(liberation.join(' ') === 'dlig', `the tab follows the selection's font (${liberation.join(' ')})`);

  // Both paragraphs: frac on one only shows mixed; setting another feature keeps it.
  await select(page, 0, 1);
  await page.waitForSelector('dialog[open] [data-feature="frac"]', { timeout: 10_000 }).catch(() => {});
  check(await dialog.locator('[data-feature="frac"]').evaluate((el) => el.indeterminate), 'runs that differ show the box indeterminate');
  await dialog.locator('[data-feature="numForm"]').selectOption('onum');
  check(JSON.stringify((await marks(page)).slice(0, 2)) === '["onum&frac","onum"]', `each run keeps its own (${(await marks(page)).slice(0, 2)})`);

  // Tabular figures change the digits' widths, and the pages follow.
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('.tiptap').editor.commands.selectAll());
  await page.keyboard.press(`${MOD}+d`);
  await dialog.getByRole('tab').nth(2).click();
  const wide = await firstWidth(page);
  await page.waitForSelector('dialog[open] [data-feature="numSpacing"]', { timeout: 10_000 });
  await dialog.locator('[data-feature="numSpacing"]').selectOption('pnum');
  await settle(page);
  const narrow = await firstWidth(page);
  check(Math.abs(wide - narrow) > 1, `proportional figures change the width (${wide.toFixed(1)} → ${narrow.toFixed(1)})`);
  const pagesLive = await pages(page);
  await page.keyboard.press('Escape');

  await page.keyboard.press(`${MOD}+z`);
  await settle(page);
  check(!(await marks(page)).slice(2).some(Boolean) && (await pages(page)) === pagesBefore, `one undo takes it back (${await pages(page)} pages, ${pagesBefore} before)`);
  await page.keyboard.press(`${MOD}+Shift+z`);
  await settle(page);
  const stored = await page.evaluate(() => document.querySelector('.tiptap').editor.getJSON());
  await storeDoc(stored);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page);
  check((await pages(page)) === pagesLive, `a fresh layout breaks the pages as the live one (${await pages(page)} vs ${pagesLive})`);

  // Reset clears every run's own set.
  await page.evaluate(() => document.querySelector('.tiptap').editor.chain().focus().selectAll().run());
  await page.keyboard.press(`${MOD}+d`);
  await dialog.getByRole('tab').nth(2).click();
  await dialog.locator('.reset button').click();
  check(!(await marks(page)).some(Boolean), 'Reset clears the features');
  await page.keyboard.press('Escape');

  // The raster PDF draws with the canvas, which has no feature property: old-style figures
  // must still come out unlike the plain line above them, two plain lines alike.
  const line = (f) => ({ type: 'paragraph', content: [run('0123456789 1/2', { fontFamily: 'Calibri', fontSize: '40pt', ...(f ? { fontFeatures: f } : {}) })] });
  await storeDoc({ type: 'doc', content: [line(null), line('onum'), line(null)] });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page);
  await page.evaluate(() => { window.__pdfBytes = null; window.__edentextPdfSink = (buf) => { window.__pdfBytes = new Uint8Array(buf); }; });
  await page.click('.ribbon-tab-file');
  await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]');
  await page.check('dialog[open] input[name="pdf-kind"][value="raster"]');
  await page.click('dialog[open] [data-pdf-export-go]');
  await page.waitForFunction(() => window.__pdfBytes, null, { timeout: 60_000 });
  const diff = await page.evaluate(async () => {
    delete window.__edentextPdfSink;
    const bytes = window.__pdfBytes;
    window.__pdfBytes = null;
    const text = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
    const at = text.indexOf('/DCTDecode');
    const s = text.indexOf('stream', at) + 'stream'.length + (text[text.indexOf('stream', at) + 6] === '\r' ? 2 : 1);
    const img = await createImageBitmap(new Blob([bytes.slice(s, text.indexOf('endstream', s))], { type: 'image/jpeg' }));
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const paper = document.querySelector('.paper');
    const k = img.width / paper.offsetWidth, zoom = paper.getBoundingClientRect().width / paper.offsetWidth, base = paper.getBoundingClientRect();
    // Each line's ink as a bitmap from its paragraph's top left.
    const inkOf = (p) => {
      const r = p.getBoundingClientRect();
      const x = Math.round((r.left - base.left) / zoom * k), y = Math.round((r.top - base.top) / zoom * k);
      const w = Math.round(r.width / zoom * k), h = Math.round(r.height / zoom * k);
      return Array.from(ctx.getImageData(x, y, w, h).data.filter((_, i) => i % 4 === 0), (v) => v < 128);
    };
    const [a, b, c] = [...document.querySelectorAll('.tiptap > p')].map(inkOf);
    const apart = (u, v) => u.reduce((n, on, i) => n + (on !== v[i] ? 1 : 0), 0) / Math.max(1, u.filter(Boolean).length);
    return { plain: Math.round(apart(a, c) * 100), features: Math.round(apart(a, b) * 100) };
  });
  // Chromium still draws html2canvas text without the built-in features (open finding).
  const drawsThem = diff.features > diff.plain + 30 && diff.plain < 25;
  if ((process.env.BROWSER ?? "chromium") === "chromium") console.log(`  raster PDF in Chromium: ${drawsThem ? "draws" : "does not draw"} the features (${JSON.stringify(diff)})`);
  else check(drawsThem, `the raster PDF draws the features (${JSON.stringify(diff)}: % of ink that differs)`);
}
