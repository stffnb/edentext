// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The Character dialog's Font features tab against the bundled fonts: it offers what the
// drawn font's file has, sets a feature on each run (mixed runs indeterminate) in one undo
// step, and the page draws it, its widths moving the line breaks as a fresh layout does.
import { readFile } from 'node:fs/promises';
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
  const doc = document.querySelector('.tiptap-host .tiptap').editor.state.doc;
  const out = [];
  doc.forEach((p) => out.push(p.firstChild?.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontFeatures ?? null));
  return out;
});
const select = (page, para, toPara = para) => page.evaluate(([a, b]) => {
  const ed = document.querySelector('.tiptap-host .tiptap').editor;
  let from = 0, to = 0;
  ed.state.doc.forEach((p, off, i) => { if (i === a) from = off + 1; if (i === b) to = off + p.nodeSize - 1; });
  ed.chain().focus().setTextSelection({ from, to }).run();
}, [para, toPara]);
const offered = (page) => page.$$eval('dialog[open] [data-feature]', (els) => els.map((e) => e.dataset.feature));
const pages = (page) => page.evaluate(() => +(/of (\d+)/.exec(document.querySelector('.statusbar')?.textContent ?? '')?.[1] ?? 0));
const firstWidth = (page) => page.evaluate(() => document.querySelectorAll('.tiptap-host .tiptap > p')[2]?.firstElementChild?.getBoundingClientRect().width ?? 0);

export async function fontFeaturesUi(page, check, storeDoc) {
  // A fresh document: an earlier one's style sheet (a justified body text) or margins
  // would fill each line to the edge whatever the digits' widths.
  await page.goto(new URL('/', page.url()).href, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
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

  // The page draws the font's standard ligatures, as print and LibreOffice do, and the
  // caret still stops at each letter of one: its own place, the arrow keys, a click.
  await page.waitForFunction(() => document.fonts.check('16px "Probe Carlito"'));
  await page.evaluate(() => document.fonts.load('16px "Probe Carlito"'));
  const liga = await page.evaluate(() => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    const cs = getComputedStyle(document.querySelector('.tiptap-host .tiptap > p > span'));
    const xs = [2, 3, 4, 5].map((i) => Math.round(ed.view.coordsAtPos(1 + i).left * 10) / 10);
    return { ligatures: cs.fontVariantLigatures, settings: cs.fontFeatureSettings, xs };
  });
  check(liga.ligatures === 'normal' && liga.settings === 'normal' && liga.xs.every((x, i) => !i || x > liga.xs[i - 1]),
    `the page draws standard ligatures and the caret has a place at each of their letters (${JSON.stringify(liga)})`);
  // focus() puts the selection in a frame later where the page had no focus yet.
  await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().focus().setTextSelection(3).run());
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const steps = [];
  // The editor's state reads a moved caret on selectionchange, a task or more later.
  const headAt = (want) => page.waitForFunction((w) => document.querySelector('.tiptap-host .tiptap').editor.state.selection.head === w, want, { timeout: 1000 })
    .catch(() => {}).then(() => page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.state.selection.head));
  for (const [key, want] of [['ArrowRight', 4], ['ArrowRight', 5], ['ArrowRight', 6], ['ArrowLeft', 5]]) {
    await page.keyboard.press(key);
    steps.push(await headAt(want));
  }
  await page.mouse.click(liga.xs[1] + 1, await page.evaluate(() => { const r = document.querySelector('.tiptap-host .tiptap > p > span').getBoundingClientRect(); return r.top + r.height / 2; }));
  const clicked = await headAt(4);
  check(steps.join() === '4,5,6,5' && clicked === 4, `the arrow keys step through "ffi" letter by letter and a click lands inside it (${steps}, click ${clicked})`);

  const press = (name) => dialog.getByRole('button', { name, exact: true }).click();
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
  check(/"frac"/.test(await dialog.locator('.preview').evaluate((el) => getComputedStyle(el).fontFeatureSettings)) && !/"frac"/.test(preview) && !(await marks(page))[0],
    'the preview draws a feature the run has yet to get');
  await press('Apply');
  check((await marks(page))[0] === 'frac', `a checked feature lands on the run (${(await marks(page))[0]})`);
  const drawn = await page.evaluate(() => getComputedStyle(document.querySelector('.tiptap-host .tiptap > p > span')).fontFeatureSettings);
  check(/"frac"/.test(drawn), `the page draws it (${drawn})`);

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
  await press('Apply');
  check(JSON.stringify((await marks(page)).slice(0, 2)) === '["onum&frac","onum"]', `each run keeps its own (${(await marks(page)).slice(0, 2)})`);

  // Tabular figures change the digits' widths, and the pages follow.
  await page.keyboard.press('Escape');
  // A dialog's close event lands a few ms after the key: no hand is back within them.
  await page.waitForTimeout(100);
  await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.commands.selectAll());
  await page.keyboard.press(`${MOD}+d`);
  await dialog.getByRole('tab').nth(2).click();
  const wide = await firstWidth(page);
  await page.waitForSelector('dialog[open] [data-feature="numSpacing"]', { timeout: 10_000 });
  await dialog.locator('[data-feature="numSpacing"]').selectOption('pnum');
  await press('OK');
  await settle(page);
  const narrow = await firstWidth(page);
  check(Math.abs(wide - narrow) > 1, `proportional figures change the width (${wide.toFixed(1)} → ${narrow.toFixed(1)})`);
  const pagesLive = await pages(page);

  await page.keyboard.press(`${MOD}+z`);
  await settle(page);
  check(!(await marks(page)).slice(2).some(Boolean) && (await pages(page)) === pagesBefore, `one undo takes it back (${await pages(page)} pages, ${pagesBefore} before)`);
  await page.keyboard.press(`${MOD}+Shift+z`);
  await settle(page);
  const stored = await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.getJSON());
  await storeDoc(stored);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await settle(page);
  check((await pages(page)) === pagesLive, `a fresh layout breaks the pages as the live one (${await pages(page)} vs ${pagesLive})`);

  // Reset clears every run's own set.
  await page.evaluate(() => document.querySelector('.tiptap-host .tiptap').editor.chain().focus().selectAll().run());
  await page.keyboard.press(`${MOD}+d`);
  await dialog.getByRole('tab').nth(2).click();
  await dialog.locator('.reset button').click();
  await press('OK');
  check(!(await marks(page)).some(Boolean), 'Reset clears the features');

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
    const [a, b, c] = [...document.querySelectorAll('.tiptap-host .tiptap > p')].map(inkOf);
    const apart = (u, v) => u.reduce((n, on, i) => n + (on !== v[i] ? 1 : 0), 0) / Math.max(1, u.filter(Boolean).length);
    return { plain: Math.round(apart(a, c) * 100), features: Math.round(apart(a, b) * 100) };
  });
  const drawsThem = diff.features > diff.plain + 30 && diff.plain < 25;
  check(drawsThem, `the raster PDF draws the features (${JSON.stringify(diff)}: % of ink that differs)`);
  await fontFeatureFlows(page, check, storeDoc);
}

// Features through everything else that carries a run's format: the dialog with every
// feature offered, copy and paste (into another document too), the format painter,
// replace, styles made and changed in the Styles dialog and their round trip, the print
// preview and the vector PDF's print page.
async function fontFeatureFlows(page, check, storeDoc) {
  const para = (text, attrs) => ({ type: 'paragraph', content: [run(text, { fontFamily: 'Calibri', ...attrs })] });
  const DOC2 = { type: 'doc', content: [para('office 1/2 0123', { fontFeatures: 'onum' }), para('plain 1/2 0123', { fontFeatures: 'dlig' }),
    para('target 1/2 4567', {}), para('second 89', {})] };
  const load = async (d) => { await storeDoc(d); await page.reload({ waitUntil: 'load' }); await page.waitForSelector('.tiptap'); await settle(page); };
  const featsAt = (i) => page.evaluate((i) => {
    const out = [];
    document.querySelector('.tiptap-host .tiptap').editor.state.doc.child(i).forEach((n) => out.push(n.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontFeatures ?? ''));
    return out.join('|');
  }, i);
  const drawn = (i, word) => page.evaluate(([i, word]) => {
    const p = document.querySelectorAll('.tiptap-host .tiptap > p')[i];
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.includes(word)) return getComputedStyle(n.parentElement).fontFeatureSettings;
    return null;
  }, [i, word]);
  const textAt = (i) => page.evaluate((i) => document.querySelector('.tiptap-host .tiptap').editor.state.doc.child(i).textContent, i);
  const caret = (i, at = 'end') => page.evaluate(([i, at]) => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let pos = 0;
    ed.state.doc.forEach((p, off, k) => { if (k === i) pos = at === 'end' ? off + p.nodeSize - 1 : off + 1; });
    ed.chain().focus().setTextSelection(pos).run();
  }, [i, at]);
  const word = (i, text) => page.evaluate(([i, text]) => {
    const ed = document.querySelector('.tiptap-host .tiptap').editor;
    let from = 0;
    ed.state.doc.forEach((p, off, k) => { if (k === i) from = off + 1 + p.textContent.indexOf(text); });
    ed.chain().focus().setTextSelection({ from, to: from + text.length }).run();
    const a = ed.view.coordsAtPos(from), b = ed.view.coordsAtPos(from + text.length);
    return { x0: a.left, x1: b.left, y: (a.top + a.bottom) / 2 };
  }, [i, text]);
  const dialog = page.locator('dialog[open]');

  // Every feature offered (a font with no file here), in a language with long labels: the
  // tab fits the dialog's width and scrolls nowhere.
  await load({ type: 'doc', content: [{ type: 'paragraph', content: [run('office 0123', { fontFamily: 'Probe No File' })] }] });
  await page.evaluate(() => localStorage.setItem('edentext-app-language', 'el'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap');
  await word(0, 'office');
  await page.keyboard.press(`${MOD}+d`);
  await dialog.getByRole('tab').nth(2).click();
  await page.waitForSelector('dialog[open] [data-feature="ss20"]', { timeout: 10_000 }).catch(() => {});
  const fit = await page.evaluate(() => {
    const d = document.querySelector('dialog[open]');
    const wide = [...d.querySelectorAll('*')].filter((el) => el.scrollWidth > el.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowX));
    const sel = [...d.querySelectorAll('select[data-feature]')].map((s) => s.scrollWidth <= s.clientWidth + 24);
    return { n: d.querySelectorAll('[data-feature]').length, width: Math.round(d.getBoundingClientRect().width), sideways: wide.length, sel };
  });
  check(fit.n === 29 && fit.width < 900 && fit.sideways === 0, `with every feature offered the tab keeps the dialog's width (${JSON.stringify(fit)})`);
  await page.keyboard.press('Escape');
  await page.evaluate(() => localStorage.setItem('edentext-app-language', 'en'));

  // Copy and paste keep the run's features, in the document and in another one.
  await load(DOC2);
  await word(1, 'plain');
  await page.keyboard.press(`${MOD}+c`);
  await caret(3);
  await page.keyboard.press(`${MOD}+v`);
  await page.waitForTimeout(200);
  check((await featsAt(3)).endsWith('|dlig') && (await textAt(3)).endsWith('plain'), `a pasted run keeps its features (${await featsAt(3)})`);
  await load({ type: 'doc', content: [para('other document', {})] });
  await caret(0);
  await page.keyboard.press(`${MOD}+v`);
  await page.waitForTimeout(200);
  check((await featsAt(0)).endsWith('|dlig'), `pasted into another document, the run keeps its features (${await featsAt(0)})`);

  // The format painter carries them onto the painted word.
  await load(DOC2);
  await caret(1, 'start');
  await page.click('#ribbon-tab-home').catch(() => {});
  await page.locator('[data-cmd="formatPainter"]').first().click();
  const t = await word(2, 'target');
  await page.mouse.move(t.x0 + 0.5, t.y);
  await page.mouse.down();
  await page.mouse.move(t.x1 - 0.5, t.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  check((await featsAt(2)).startsWith('dlig|'), `the format painter paints the features (${await featsAt(2)})`);

  // Replace keeps the features of the text it replaces.
  await caret(0, 'start');
  await page.keyboard.press(`${MOD}+h`);
  await page.fill('.find-bar input[placeholder="Find"], input[placeholder="Find"]', 'office');
  await page.fill('input[placeholder="Replace"]', 'bureau');
  await page.waitForTimeout(300);
  await page.locator('button', { hasText: /^All$/ }).first().click();
  await page.waitForTimeout(200);
  check((await textAt(0)).startsWith('bureau') && (await featsAt(0)) === 'onum', `replaced text keeps its features (${await textAt(0)}: ${await featsAt(0)})`);
  // The format search finds a feature with no term, and an empty replacement adds one.
  await page.fill('input[placeholder="Find"]', '');
  await page.fill('input[placeholder="Replace"]', '');
  await page.click('.find-bar button[title="Search and replace formatting"]');
  const featureBoxes = page.locator('.find-bar select.fb-features');
  await featureBoxes.nth(0).selectOption('onum');
  await page.waitForTimeout(300);
  const found = (await page.locator('.find-bar .fb-count').textContent()).trim();
  await featureBoxes.nth(1).selectOption('tnum');
  await page.locator('.find-bar button', { hasText: /^All$/ }).first().click();
  await page.waitForTimeout(200);
  check(found === '1/1' && (await featsAt(0)) === 'onum&tnum' && (await featsAt(1)) === 'dlig', `the format search finds a font feature and the replacement adds one (${found}; ${await featsAt(0)})`);
  await page.click('.find-bar button[title="Search and replace formatting"]');
  await page.focus('input[placeholder="Find"]');
  await page.keyboard.press('Escape');

  // A paragraph style and a character style from the selection take the features, the
  // runs drop their own, and the Styles dialog changes them.
  const openStyles = async () => {
    await page.click('#ribbon-tab-home').catch(() => {});
    await page.locator('.gallery-more').first().click();
    await page.locator('.rb-menu-foot', { hasText: 'Manage' }).first().click().catch(() => page.locator('.rb-menu-foot').first().click());
    await page.waitForSelector('dialog[open] .family');
  };
  await caret(0, 'start');
  await openStyles();
  await dialog.getByRole('button', { name: 'New from selection' }).click();
  await page.waitForTimeout(200);
  const own0 = await featsAt(0);
  await dialog.locator('fieldset.features [data-feature="frac"]').check();
  await page.waitForTimeout(200);
  const para0 = await drawn(0, 'bureau');
  check(own0 === '' && /"onum"/.test(para0) && /"frac"/.test(para0), `a paragraph style from the selection takes the features and the Styles dialog adds one (${own0 || 'no own'}; ${para0})`);
  await dialog.locator('.family button', { hasText: 'Character' }).click();
  await word(1, 'plain');
  await dialog.getByRole('button', { name: 'New from selection' }).click();
  await page.waitForTimeout(200);
  const own1 = await featsAt(1);
  await dialog.locator('fieldset.features [data-feature="liga"]').uncheck();
  await page.waitForTimeout(200);
  const char1 = await drawn(1, 'plain');
  check(own1 === '|dlig' && /"dlig"/.test(char1) && /"liga" 0/.test(char1), `a character style from the selection takes the features, the selected run drops its own, and the dialog turns one off (${own1}; ${char1})`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // The print preview's page copies and the vector PDF's print page draw them.
  await page.click('.ribbon-tab-file');
  await page.click('[data-cmd="printPreview"]');
  await page.waitForSelector('.print-preview [data-print-page] .paper', { timeout: 30_000 });
  const previewed = await page.evaluate(() => {
    const p = document.querySelector('.print-preview [data-print-page] .paper');
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const out = {};
    for (let n = w.nextNode(); n; n = w.nextNode()) for (const k of ['bureau', 'plain']) if (n.nodeValue.includes(k)) out[k] = getComputedStyle(n.parentElement).fontFeatureSettings;
    return out;
  });
  check(/"frac"/.test(previewed.bureau) && /"dlig"/.test(previewed.plain), `the print preview draws the styles' features (${JSON.stringify(previewed)})`);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (html) => { window.__printHtml = html; }; });
  await page.click('.ribbon-tab-file');
  await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]');
  await page.check('dialog[open] input[name="pdf-kind"][value="vector"]');
  await page.click('dialog[open] [data-pdf-export-go]');
  await page.waitForFunction(() => window.__printHtml, null, { timeout: 60_000 });
  const html = await page.evaluate(() => { const h = window.__printHtml; delete window.__edentextPrintSink; window.__printDone?.(); return h; });
  const vector = await page.evaluate(async (h) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-3000px;width:900px;height:900px';
    document.body.append(f);
    f.contentDocument.open(); f.contentDocument.write(h); f.contentDocument.close();
    await new Promise((r) => setTimeout(r, 300));
    const out = {};
    const w = f.contentDocument.createTreeWalker(f.contentDocument.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) for (const k of ['bureau', 'plain', 'target']) if (n.nodeValue.includes(k)) out[k] = f.contentWindow.getComputedStyle(n.parentElement).fontFeatureSettings;
    f.remove();
    return out;
  }, html);
  check(/"onum"/.test(vector.bureau) && /"frac"/.test(vector.bureau) && /"dlig"/.test(vector.plain) && /"dlig"/.test(vector.target),
    `the vector PDF's print page draws the features (${JSON.stringify(vector)})`);

  // The styles' features survive a save and reopen in both formats.
  await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  for (const format of ['odt', 'docx']) {
    await page.click('.ribbon-tab-file');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.locator('.ribbon-menu [data-cmd="saveAs"]').click()
        .then(() => page.locator(`dialog[open] [data-format="${format}"]`).click({ timeout: 2_000 }).then(() => page.locator('dialog[open] [data-save]').click({ timeout: 2_000 }))),
    ]);
    const bytes = await readFile(await download.path());
    await page.setInputFiles('input.file-input[accept*=".odt"]', { name: `features.${format}`, mimeType: 'application/octet-stream', buffer: bytes });
    await page.waitForFunction(() => document.querySelector('.tiptap-host .tiptap')?.editor?.state.doc.textContent.includes('other') === false
      && document.querySelector('.tiptap-host .tiptap')?.editor?.state.doc.textContent.includes('bureau'), null, { timeout: 15_000 }).catch(() => {});
    await settle(page);
    const back = { bureau: await drawn(0, 'bureau'), plain: await drawn(1, 'plain') };
    // DOCX has no fractions (font-features.md, Limits).
    const ok = /"onum"/.test(back.bureau) && (format === 'docx' || /"frac"/.test(back.bureau)) && /"dlig"/.test(back.plain) && /"liga" 0/.test(back.plain);
    check(ok, `${format.toUpperCase()}: the styles' features come back (${JSON.stringify(back)})`);
  }
}
