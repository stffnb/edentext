// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Browser smoke test: boots the production build in headless Chromium and checks the
// paths jsdom cannot — the bundle boots, typing works, autosave survives a reload,
// a corpus document imports and paginates, a margin balloon holds its content. Fails on
// any uncaught page error.
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { ROOT, MOD, checker, collectErrors, previewServer, openApp, answerUnsaved } from '../browser.mjs';
import { checkSectionPdfs } from './pdfSections.mjs';
import { checkPdfNav } from './pdfNav.mjs';
import { checkReadOnly } from './readOnly.mjs';

const PORT = +(process.env.SMOKE_PORT ?? 4180);
const { check, failures } = checker();
const server = await previewServer(PORT);
const { browser, page, pageErrors } = await openApp(PORT);
let hostServer;

try {
  // Boot on a clean profile.
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 15_000 });
  check(true, 'app boots, editor mounts');

  // Typing and a keyboard command reach ProseMirror.
  check(await page.waitForFunction(() => document.activeElement?.classList.contains('tiptap'), null, { timeout: 5000 }).then(() => true, () => false),
    'the empty page takes the keys without a click');
  await page.click('.tiptap');
  await page.keyboard.type('Hello smoke ');
  await page.keyboard.press(`${MOD}+b`);
  await page.keyboard.type('bold');
  const strong = await page.evaluate(() => document.querySelector('.tiptap strong')?.textContent);
  check(strong === 'bold', 'typing + bold shortcut render');
  // The status-bar count follows a changed document a beat later, off the keystroke.
  await page.waitForFunction(() => /\b3 Words\b/.test(document.querySelector('.statusbar')?.textContent ?? ''),
    null, { timeout: 5_000 });
  check(true, 'word count follows the typing');

  // Field shading: every field takes the grey ground, and View ▸ Field Shadings drops
  // it. Probe spans, since the real fields need a caption and a header to exist.
  const shades = () => page.evaluate(() => {
    const host = document.createElement('p');
    host.innerHTML = ['class="cross-ref"', 'data-page-field="number"', 'data-datetime-field=""',
      'data-seq="table"', 'data-placeholder-field=""', 'class="pm-citation"']
      .map((spec) => `<span ${spec}>x</span>`).join('');
    document.querySelector('.paper').appendChild(host);
    const out = [...host.children].map((el) => getComputedStyle(el).backgroundColor);
    host.remove();
    return out;
  });
  const shadedOn = await shades();
  await page.click('button.ribbon-tab[data-tab="view"]');
  await page.click('button:has-text("Field Shadings")');
  const shadedOff = await shades();
  await page.click('button:has-text("Field Shadings")');
  await page.click('button.ribbon-tab[data-tab="home"]');
  check(shadedOn.every((c) => c !== 'rgba(0, 0, 0, 0)') && shadedOff.every((c) => c === 'rgba(0, 0, 0, 0)'),
    `field shading covers every field and switches off (${shadedOn[0]})`);

  // No ribbon control paints over another on any tab: View ▸ Show's stack wraps its fourth
  // toggle into a second column, which an engine sizing the stack to one column drew over
  // Split. Each control is cut to its scrolling ancestors, as the style gallery clips tiles.
  const overlaps = [];
  for (const tab of await page.$$eval('button.ribbon-tab[data-tab]', (ts) => ts.map((t) => t.dataset.tab))) {
    await page.click(`button.ribbon-tab[data-tab="${tab}"]`);
    overlaps.push(...await page.evaluate((tab) => {
      const shown = (el) => {
        const r = el.getBoundingClientRect();
        let [l, t, rt, b] = [r.left, r.top, r.right, r.bottom];
        for (let p = el.parentElement; p; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
          const q = p.getBoundingClientRect();
          [l, t, rt, b] = [Math.max(l, q.left), Math.max(t, q.top), Math.min(rt, q.right), Math.min(b, q.bottom)];
        }
        return rt - l > 1 && b - t > 1 && getComputedStyle(el).visibility !== 'hidden' ? { l, t, r: rt, b, el } : null;
      };
      const boxes = [...document.querySelectorAll('.ribbon-body :is(button, input, select)')].map(shown).filter(Boolean);
      const name = (el) => el.getAttribute('aria-label') || el.textContent.trim().slice(0, 20) || el.className;
      const out = [];
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
        if (a.el.contains(b.el) || b.el.contains(a.el)) return;
        if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1.5) out.push(`${tab}: ${name(a.el)} / ${name(b.el)}`);
      }));
      return out;
    }, tab));
  }
  await page.click('button.ribbon-tab[data-tab="home"]');
  check(overlaps.length === 0, `no ribbon control overlaps another on any tab${overlaps.length ? `: ${overlaps.slice(0, 6).join('; ')}` : ''}`);

  // Autosave (1s debounce) persists the document across a reload.
  await page.waitForFunction(() => (localStorage.getItem('edentext-doc') ?? '').includes('Hello smoke'),
    null, { timeout: 10_000 });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 15_000 });
  await page.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Hello smoke'),
    null, { timeout: 10_000 });
  check(true, 'autosave survives a reload');

  // A corpus document imports, renders its table and reports a page count.
  await page.setInputFiles('input.file-input[accept*=".odt"]', join(ROOT, 'tests/corpus/04-table.odt'));
  await page.waitForFunction(() => document.querySelector('.tiptap table td')?.textContent.trim(),
    null, { timeout: 30_000 });
  const pages = await page.evaluate(() => document.querySelector('.statusbar')?.textContent ?? '');
  check(/\d/.test(pages), 'ODT import renders table + statusbar page count');

  // Raster-PDF export over the loaded document: the seam in export/pdf.ts hands the
  // bytes to the sink instead of doc.save() (the download hangs in headless Chromium).
  await page.evaluate(() => {
    window.__edentextPdfSink = (buf) => {
      window.__pdfHead = String.fromCharCode(...new Uint8Array(buf, 0, 5));
      window.__pdfSize = buf.byteLength;
    };
  });
  await page.click('.ribbon-tab-file');
  await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]'); await page.check('dialog[open] input[name="pdf-kind"][value="raster"]'); await page.click('dialog[open] [data-pdf-export-go]');
  await page.waitForFunction(() => window.__pdfSize > 0, null, { timeout: 60_000 });
  const pdf = await page.evaluate(() => ({ head: window.__pdfHead, size: window.__pdfSize }));
  check(pdf.head === '%PDF-' && pdf.size > 20_000,
    `PDF export produces a PDF (${Math.round(pdf.size / 1024)} KB)`);
  // Each page on its own section's paper and with its zones, and the print options.
  await checkSectionPdfs({ browser, page, port: PORT, check });
  // The export dialog: bookmarks, links, info, any script's text and page ranges.
  await checkPdfNav({ page, check });

  // Margin balloons: every card's content stays inside its box and the column inside the
  // page. An unwrapped button row once pushed "Edit" clean out of the balloon, and a
  // comment of a few paragraphs pushed the cards under it off the sheet.
  // Leaving the page flushes a pending autosave over the key; let the debounce drain
  // before the key is written by hand.
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const p = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const m = (text, mark) => ({ type: 'paragraph', content: [{ type: 'text', text, marks: [mark] }] });
    const long = 'Donaudampfschifffahrtsgesellschaftskapitaenspatentpruefungsordnung';
    const essay = Array.from({ length: 16 }, (_, i) => `Absatz ${i + 1} eines sehr langen Kommentars, der ohne Deckel weit ueber das Seitenende hinaus reicht.`).join('\n\n');
    localStorage.setItem('edentext-app-language', 'de');
    localStorage.removeItem('edentext-markup-mode');
    localStorage.setItem('edentext-user-name', 'Ich Selbst');
    localStorage.setItem('edentext-doc-properties', JSON.stringify({ author: 'Fremde Autorin' }));
    // The flag the previous document's load left behind would send this one to
    // edentext-doc-broken and start the app empty.
    localStorage.removeItem('edentext-doc-loading');
    localStorage.setItem('edentext-doc', JSON.stringify({ type: 'doc', content: [
      p('Head.'),
      m('commented', { type: 'comment', attrs: { id: 'c1', author: 'Test Autor', date: '2026-03-04T05:06:07.000Z', text: 'Bitte kuerzen.', resolved: false, replies: [{ author: 'Zweiter Autor', date: '2026-03-05T05:06:07.000Z', text: 'Einverstanden, gekuerzt.' }] } }),
      m(long, { type: 'comment', attrs: { id: 'c2', author: 'Ein-Autor-Ohne-Leerzeichen-Im-Namen', date: '2026-03-04T05:06:07.000Z', text: long, resolved: false } }),
      m('lang kommentiert', { type: 'comment', attrs: { id: 'c3', author: 'Test Autor', date: '2026-03-04T05:06:07.000Z', text: essay, resolved: false } }),
      m('inserted', { type: 'insertion', attrs: { id: 'r1', author: 'Rev Autor', date: '2026-05-06T07:08:09.000Z' } }),
      m('gestrichen', { type: 'deletion', attrs: { id: 'r4', author: 'Rev Autor', date: '2026-05-06T07:08:09.000Z' } }),
      // Neither an empty block nor a row has a line at its start: their cards still show.
      { type: 'paragraph', attrs: { revMark: { insertion: { id: 'r2', author: 'Rev Autor', date: '2026-05-06T07:08:09.000Z' } } } },
      p('Zwischen.'),
      { type: 'table', content: [{ type: 'tableRow', attrs: { revMark: { insertion: { id: 'r3', author: 'Rev Autor', date: '2026-05-06T07:08:09.000Z' } } },
        content: [{ type: 'tableCell', content: [{ type: 'paragraph' }] }] }] },
      ...Array.from({ length: 6 }, (_, i) => p(`Absatz ${i + 1}.`)),
    ] }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.tiptap', { timeout: 15_000 });
  await page.waitForFunction(() => document.querySelectorAll('.balloon').length >= 7,
    null, { timeout: 15_000 }).catch(() => {});
  check(await page.evaluate(() => document.querySelectorAll('.balloon').length) === 7,
    'every change has its balloon, an empty paragraph and a table row too');
  // The edit box opens inside the card: floating, it would be clipped by the balloon.
  const menuSpill = async () => page.evaluate(() => {
    const out = [];
    const cards = [...document.querySelectorAll('.balloon')];
    // No card scrolls: an inactive one cuts its text short, the active one grows.
    const layer = document.querySelector('.review-margin-layer')?.getBoundingClientRect();
    for (const b of cards) {
      const box = b.getBoundingClientRect();
      if (b.scrollHeight > b.clientHeight + 1) out.push('card scrolls inside');
      if (b.scrollWidth > b.clientWidth + 1) out.push('card clips its content sideways');
      for (const el of b.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5)
          out.push(`<${el.tagName.toLowerCase()}> "${el.textContent.trim().slice(0, 16)}" outside the card`);
        if (r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5)
          out.push(`<${el.tagName.toLowerCase()}> "${el.textContent.trim().slice(0, 16)}" below the card`);
      }
      if (layer && (box.top < layer.top - 0.5 || box.bottom > layer.bottom + 0.5)) out.push('balloon hangs off the page');
    }
    const rects = cards.map((e) => e.getBoundingClientRect());
    // With the stack as it stood, for a failure on an engine this machine cannot run.
    const stood = () => cards.map((e, i) => `${Math.round(rects[i].top)}+${Math.round(rects[i].height)}${e.matches('.active') ? 'a' : ''}${e.matches('.fresh') ? 'f' : ''}${e.matches('.on-deck') ? 'd' : ''}`).join(' ');
    for (let i = 1; i < rects.length; i++) if (rects[i].top < rects[i - 1].bottom - 0.5) out.push(`balloon ${i} overlaps the one above [${stood()}; ${window.__balloonStill ? 'still' : 'still moving'}]`);
    // The leader belongs in the gap under its line, never across the letters.
    const anchor = document.querySelector('[data-comment="c1"]')?.getBoundingClientRect();
    const first = document.querySelector('.review-margin-layer path')?.getAttribute('d');
    if (layer && anchor && first && +first.split(' ')[2] < anchor.bottom - layer.top - 1)
      out.push('leader crosses its own line');
    return { count: cards.length, out: [...new Set(out)] };
  });
  // Judge the stack as a reader does, once it stands still: no card gliding and the same
  // boxes on two samples with frames drawn between them. A card's new height reaches the
  // stack with a frame, and a slow runner may draw none for longer than a sample apart.
  const settle = () => page.evaluate(async () => {
    const layer = document.querySelector('.review-margin-layer');
    let was = null;
    window.__balloonStill = false;
    for (const until = performance.now() + 10_000; performance.now() < until;) {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 100))));
      const now = [...document.querySelectorAll('.balloon')].map((e) => { const r = e.getBoundingClientRect(); return `${r.top},${r.height}`; }).join('|');
      if (now === was && !layer?.getAnimations({ subtree: true }).length) { window.__balloonStill = true; return; }
      was = now;
    }
  }).catch(() => {});
  await settle();
  const spill = await menuSpill();
  await page.click('.balloon .edit');
  await settle();
  const opened = await menuSpill();
  check(spill.count === 7 && spill.out.length === 0 && opened.out.length === 0,
    `margin balloons hold their content (${spill.count} balloons${[...spill.out, ...opened.out].length ? ': ' + [...spill.out, ...opened.out.map((o) => `with a card open, ${o}`)].join(', ') : ''})`);

  // The display modes, through the ribbon: no markup takes bars and balloons off the
  // page, and the full view brings the same ones back.
  const shown = () => page.evaluate(() => ({
    balloons: document.querySelectorAll('.balloon').length,
    bars: document.querySelectorAll('.change-bar-layer *').length,
  }));
  const pickMode = async (label) => {
    await page.locator('[role=tab], .ribbon-tabs button').filter({ hasText: /Überprüfen|Review/ }).first().click();
    await page.locator('button', { hasText: /Für Überarbeitung anzeigen|Display for review/ }).first().click();
    await page.locator('.ribbon-menu button', { hasText: label }).first().click();
    await settle();
    await settle();
  };
  const full = await shown();
  await pickMode(/Einfaches Markup|Simple markup/);
  const simple = await shown();
  check(simple.balloons === full.balloons, `simple markup keeps a card for what it hides (${simple.balloons}/${full.balloons})`);
  await pickMode(/Kein Markup|No markup/);
  const bare = await shown();
  await pickMode(/Alle Markups|All markup/);
  const back = await shown();
  check(full.balloons > 0 && full.bars > 0 && bare.balloons === 0 && bare.bars === 0
    && back.balloons === full.balloons && back.bars === full.bars,
    `no markup empties the margin and all markup fills it again (${full.balloons}/${full.bars} → ${bare.balloons}/${bare.bars} → ${back.balloons}/${back.bars})`);

  // What you record is yours, whoever wrote the file.
  await page.locator('.tiptap p', { hasText: 'Absatz 3.' }).click();
  await page.keyboard.press(`${MOD}+Shift+C`);
  await page.keyboard.type('x');
  await settle();
  const signed = await page.evaluate(() => [...document.querySelectorAll('.balloon')].map((b) => b.textContent).join(' '));
  check(signed.includes('Ich Selbst') && !signed.includes('Fremde Autorin'),
    'a recorded change carries the user name, not the file author');

  // A new comment is written beside its text, which no dialog covers, in a box that grows.
  const selectWord = (word) => page.evaluate((w) => {
    const node = [...document.querySelectorAll('.tiptap p')].find((p) => p.textContent === w)?.firstChild;
    const range = document.createRange();
    range.selectNodeContents(node);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }, word);
  const ask = () => page.evaluate(() => window.dispatchEvent(new Event('odf-new-comment')));
  const composer = '.balloon textarea[aria-label]';
  await page.locator('.tiptap p', { hasText: 'Absatz 5.' }).click();
  await selectWord('Absatz 5.');
  await settle();
  await ask();
  await page.waitForSelector(composer, { timeout: 5000 });
  const rows = (await page.locator(composer).boundingBox()).height;
  await page.keyboard.type('line one\nline two\nline three\nline four\nline five\nline six');
  await settle();
  const typed = await page.evaluate((sel) => {
    const box = document.querySelector(sel);
    return { focused: document.activeElement === box, scrolls: box.scrollHeight > box.clientHeight + 1, modal: !!document.querySelector('dialog[open]') };
  }, composer);
  const grown = (await page.locator(composer).boundingBox()).height;
  // The card being written lies at its line and the others deck around it, as for any active card.
  const held = (await menuSpill()).out.filter((o) => !o.includes('overlaps'));
  check(typed.focused && !typed.modal && !typed.scrolls && grown > rows && !held.length,
    `a new comment grows in the margin with no dialog (${rows}→${grown}px${held.length ? ': ' + held.join(', ') : ''})`);
  await page.keyboard.press(`${MOD}+Enter`);
  await settle();
  const added = await page.evaluate((sel) => ({
    open: !!document.querySelector(sel),
    body: [...document.querySelectorAll('.balloon .body')].some((b) => b.textContent.startsWith('line one\nline two')),
    marked: document.querySelector('.tiptap .pm-comment')?.closest('.tiptap')?.textContent.includes('Absatz 5.'),
  }), composer);
  check(!added.open && added.body && added.marked, 'the added comment keeps its lines and its text');

  await selectWord('Absatz 6.');
  await settle();
  await ask();
  await page.waitForSelector(composer, { timeout: 5000 });
  await page.keyboard.type('never mind');
  await page.keyboard.press('Escape');
  await settle();
  check(await page.evaluate((sel) => !document.querySelector(sel)
    && ![...document.querySelectorAll('.tiptap .pm-comment')].some((c) => c.textContent === 'Absatz 6.'), composer),
  'a cancelled comment leaves nothing behind');

  // An installation's templates (edentext.config.json): its files on another origin with
  // CORS, the built-in ones left out, a missing one leaving the open document alone.
  const tp = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(tp, pageErrors, '[templates] ');
  const told = [];
  tp.on('dialog', (d) => { told.push(d.message()); d.accept().catch(() => {}); });
  await answerUnsaved(tp);
  let templates = { builtIn: false, items: [
    { id: 'letter', name: { en: 'Company letter', de: 'Firmenbrief' }, description: 'With a table', url: 'https://files.example/t/letter.ott', preview: 'https://files.example/t/letter.png' },
    { id: 'gone', name: 'Missing', url: 'tpl/missing.dotx' },
  ] };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const cors = { 'access-control-allow-origin': '*' };
  await tp.route('**/edentext.config.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ templates }) }));
  await tp.route('https://files.example/t/letter.ott', (route) => route.fulfill({ headers: cors, contentType: 'application/vnd.oasis.opendocument.text-template', body: readFileSync(join(ROOT, 'tests/corpus/04-table.odt')) }));
  await tp.route('https://files.example/t/letter.png', (route) => route.fulfill({ headers: cors, contentType: 'image/png', body: png }));
  await tp.route('**/tpl/missing.dotx', (route) => route.fulfill({ status: 404, body: '' }));
  await tp.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await tp.waitForSelector('.tiptap', { timeout: 15_000 });
  await tp.locator('.tiptap-host .tiptap').first().click();
  await tp.keyboard.type('Keep me');
  const fromGallery = async (name) => {
    await tp.click('.ribbon-tab-file');
    await tp.click('.ribbon [data-cmd="newFromTemplate"]');
    await tp.waitForSelector('dialog.gallery[open] .tpl');
    // Previews arrive after the cards, fetched in the background; a missing one still fails below.
    await tp.waitForSelector('dialog.gallery[open] .tpl img', { timeout: 5_000 }).catch(() => {});
    const cards = await tp.$$eval('dialog.gallery[open] .tpl', (els) => els.map((e) => [e.querySelector('.name').textContent.trim(), e.querySelector('img')?.src.slice(0, 5) ?? '']));
    await tp.locator('dialog.gallery[open] .tpl', { hasText: name }).click();
    return cards;
  };
  await tp.waitForTimeout(300);
  const cards = await fromGallery('Missing');
  await tp.waitForFunction(() => !document.querySelector('.busy-indicator, .busy'), null, { timeout: 10_000 }).catch(() => {});
  await tp.waitForTimeout(500);
  check(JSON.stringify(cards) === JSON.stringify([['Company letter', 'blob:'], ['Missing', '']]),
    `templates: the gallery lists only the installation's entries, a preview from another origin as a picture (${JSON.stringify(cards)})`);
  check(told.some((m) => /could not be loaded/.test(m)) && (await tp.textContent('.tiptap-host .tiptap')).includes('Keep me'),
    `templates: a template that cannot be loaded leaves the document as it is (${told.join(' | ')})`);
  await fromGallery('Company letter');
  await tp.waitForFunction(() => document.querySelector('.tiptap table td')?.textContent.trim(), null, { timeout: 30_000 });
  const fresh = await tp.evaluate(() => [document.querySelector('.tiptap-host .tiptap').textContent.includes('Keep me'), document.querySelector('.doc-name-input')?.value]);
  check(!fresh[0] && fresh[1] === 'Company letter', `templates: a picked template opens as a new document under its name (${fresh})`);
  // `want`: the hit to wait for. Typed again while it is missing: right after a document
  // opened, the search at times shows nothing for what was typed.
  const searched = async (want = '') => {
    for (let i = 0; i < (want ? 5 : 1); i++) {
      await tp.fill('.cmd-search input', '');
      await tp.fill('.cmd-search input', 'template');
      if (await tp.waitForFunction((w) => [...document.querySelectorAll('#cmd-search-list [role="option"]')].some((e) => e.textContent.trim().startsWith(w)),
        want, { timeout: 3000 }).then(() => true, () => false)) break;
    }
    const hits = await tp.$$eval('#cmd-search-list [role="option"]', (els) => els.map((e) => e.textContent.trim()));
    await tp.keyboard.press('Escape');
    return hits;
  };
  const offered = await searched('New from template');
  check(offered.some((h) => /^New from template/.test(h)), `templates: the command search offers New from Template (${offered})`);
  // Save As offers the template formats beside the document ones, and only while templates are on.
  const saveAsFormats = async () => {
    await tp.click('.ribbon-tab-file');
    await tp.click('.ribbon [data-cmd="saveAs"]');
    const formats = await tp.$$eval('dialog.save-format[open] [data-format]', (els) => els.map((e) => e.dataset.format));
    await tp.keyboard.press('Escape');
    return formats.join();
  };
  const withTemplateFormats = await saveAsFormats();
  check(withTemplateFormats === 'odt,docx,ott,dotx', `templates: Save As offers .odt, .docx, .ott and .dotx (${withTemplateFormats})`);
  templates = { enabled: false };
  await tp.reload({ waitUntil: 'load' });
  await tp.waitForSelector('.tiptap', { timeout: 15_000 });
  await tp.click('.ribbon-tab-file');
  const fileCmds = await tp.evaluate(() => ['newFromTemplate', 'saveAs', 'newDocument'].map((c) => !!document.querySelector(`.ribbon [data-cmd="${c}"]`)));
  await tp.keyboard.press('Escape');
  const hits = await searched();
  const noTemplateFormats = await saveAsFormats();
  check(fileCmds.join() === 'false,true,true' && !hits.some((h) => /^New from template/.test(h)) && noTemplateFormats === 'odt,docx',
    `templates: enabled false takes New from Template out of the File menu and the search, and the template formats out of Save As (${fileCmds}; ${hits}; ${noTemplateFormats})`);
  await tp.close();

  // Offline: the service worker keeps the editor as its shell, even after another page of
  // the instance was opened. Read from the cache, as WebKit's offline mode skips the worker.
  const sw = await browser.newPage({ serviceWorkers: 'allow' });
  await sw.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await sw.evaluate(() => navigator.serviceWorker.ready);
  await sw.reload({ waitUntil: 'load' });
  await sw.goto(`http://localhost:${PORT}/licenses.txt`, { waitUntil: 'load' });
  await sw.waitForTimeout(500);
  const shell = await sw.evaluate(async () => (await caches.match('./', { ignoreVary: true }))?.text());
  check(/<div id="app"/.test(shell ?? ''), 'the service worker\'s shell stays the editor');
  await sw.context().close();

  // Embed mode: a host page on another origin drives the editor through public/embed.js.
  const host = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(host, pageErrors, '[embed] ');
  // The unfinished modern chrome, as a stored choice in the editor's frame; a built app ignores it.
  await host.addInitScript((port) => { if (location.port === String(port)) localStorage.setItem('embed:edentext-chrome', 'modern'); }, PORT);
  host.on('dialog', (d) => d.accept().catch(() => {}));
  await answerUnsaved(host);
  // A real server on another site (127.0.0.1 vs localhost): a routed page counts as a
  // public one, which Chromium may not let frame a loopback address.
  const hostPage = `<!doctype html><div id="c" style="height:950px"></div>
    <script type="module">
      import { EdenTextFrame } from '/embed.js';
      window.events = [];
      window.ed = new EdenTextFrame(document.getElementById('c'), { url: 'http://localhost:${PORT}/', user: 'Host', locale: 'en', accent: 'teal', ai: false, ruler: false });
      for (const t of ['dirty', 'saveRequest', 'warning', 'template']) ed.on(t, (m) => events.push(m));
      ed.ready.then(() => { window.isReady = true; }, (e) => { window.readyError = e.message; });
    </script>`;
  const hostFiles = {
    '/embed.js': ['text/javascript', () => readFileSync(join(ROOT, 'public/embed.js'))],
    '/table.odt': ['application/octet-stream', () => readFileSync(join(ROOT, 'tests/corpus/04-table.odt'))],
    '/': ['text/html', () => hostPage],
    '/below': ['text/html', () => `<!doctype html><div style="height:4000px"></div><iframe src="http://localhost:${PORT}/?embed=1" style="width:1200px;height:800px;border:0"></iframe>`],
    '/clipped': ['text/html', () => `<!doctype html><div style="height:375px;overflow:hidden"><iframe src="http://localhost:${PORT}/?embed=1" style="width:1100px;height:640px;border:0"></iframe></div>`],
    '/small': ['text/html', () => `<!doctype html><iframe src="http://localhost:${PORT}/?embed=1" style="width:120px;height:100px;border:0"></iframe>`],
    '/narrow': ['text/html', () => `<!doctype html><div id="c" style="width:500px;height:700px"></div>
      <script type="module">import { EdenTextFrame } from '/embed.js'; window.ed = new EdenTextFrame(document.getElementById('c'), { url: 'http://localhost:${PORT}/', loading: 'eager', ruler: true });
      ed.ready.then(() => { window.isReady = true; });</script>`],
    '/spelling': ['text/html', () => `<!doctype html><div id="c" style="height:950px"></div>
      <script type="module">import { EdenTextFrame } from '/embed.js'; window.ed = new EdenTextFrame(document.getElementById('c'), { url: 'http://localhost:${PORT}/', loading: 'eager', locale: 'en', spelling: false, defaults: { ruler: false } });
      ed.ready.then(() => { window.isReady = true; });</script>`],
    // A host that names its theme and announces its first document, loaded 2.5 s after ready; or never.
    '/first-document': ['text/html', () => `<!doctype html><div id="c" style="height:900px"></div>
      <script type="module">import { EdenTextFrame } from '/embed.js'; window.ed = new EdenTextFrame(document.getElementById('c'), { url: 'http://localhost:${PORT}/', loading: 'eager', theme: 'dark', awaitLoad: true });
      ed.ready.then(async () => { const doc = await (await fetch('/table.odt')).blob(); await new Promise((r) => setTimeout(r, 2500)); await ed.load(doc, 'table.odt'); window.isLoaded = true; });</script>`],
    '/no-document': ['text/html', () => `<!doctype html><div id="c" style="height:900px"></div>
      <script type="module">import { EdenTextFrame } from '/embed.js'; new EdenTextFrame(document.getElementById('c'), { url: 'http://localhost:${PORT}/', loading: 'eager', awaitLoad: true });</script>`],
    '/below-helper': ['text/html', () => `<!doctype html><div style="height:4000px"></div><div id="c" style="width:1200px;height:800px"></div>
      <script type="module">import { EdenTextFrame } from '/embed.js'; new EdenTextFrame(document.getElementById('c'), { url: 'http://localhost:${PORT}/' });</script>`],
  };
  hostServer = createServer((req, res) => {
    const [type, body] = hostFiles[new URL(req.url, 'http://x').pathname] ?? [];
    if (!type) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': type }).end(body());
  }).listen(PORT + 1, '127.0.0.1');
  await new Promise((r) => hostServer.once('listening', r));
  // embed.config.json names who may drive the editor: "self" turns this host away.
  let origins = ['self'];
  await host.route('**/embed.config.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ origins }) }));
  await host.goto(`http://127.0.0.1:${PORT + 1}/`);
  const refused = await host.waitForFunction(() => window.readyError, null, { timeout: 20_000 }).then((h) => h.jsonValue());
  check(/embed\.config\.json/.test(refused), `embed: a host embed.config.json does not name is turned away (${refused})`);
  origins = ['self', `http://127.0.0.1:${PORT + 1}`];
  await host.reload();
  await host.waitForFunction(() => window.isReady, null, { timeout: 20_000 });
  check(true, 'embed: a host embed.config.json names is accepted');
  const frame = host.frames().find((f) => f.url().includes('embed=1'));
  check(!!frame, 'embed: the editor boots in the iframe and answers init');
  const storedBefore = await frame.evaluate(() => [localStorage.getItem('edentext-doc'), sessionStorage.getItem('edentext-tab-doc')]);
  check(await frame.isVisible('.powered-by'), 'embed: "Powered by EdenText" shows in the status bar');
  // The link is the address NOTICE.md's term 1 names, query included; only edentext.app forwards it.
  const termAddress = readFileSync(join(ROOT, 'NOTICE.md'), 'utf8').match(/linked to `([^`]+)`[\s\S]*?such as `(\?[^`]+)`/).slice(1).join('');
  const noticeHref = await frame.getAttribute('a.powered-by', 'href');
  check(noticeHref === termAddress, `embed: the notice links to the address NOTICE.md names (${noticeHref}, ${termAddress})`);
  check(!/location\.replace/.test(readFileSync(join(ROOT, 'dist/index.html'), 'utf8')), 'a build without ATTRIBUTION_LANDING forwards nothing');
  const look = await frame.evaluate(() => [document.documentElement.dataset.accent, !!document.querySelector('[data-cmd="aiPane"]')]);
  check(look.join() === 'teal,false', `embed: init sets the accent and switches the assistant off (${look})`);
  const ribbonStored = await frame.evaluate(() => !!document.querySelector('.ribbon') && !document.querySelector('.toolbar-expanded'));
  await host.evaluate(() => ed.configure({ chrome: 'modern' }));
  const ribbonHost = await frame.evaluate(() => !!document.querySelector('.ribbon') && !document.querySelector('.toolbar-expanded'));
  check(ribbonStored && ribbonHost, `embed: a built app keeps the ribbon for a stored modern chrome and for chrome: 'modern' (${ribbonStored}, ${ribbonHost})`);
  // The host's ruler setting holds for the page and is not stored; the reader's own toggle still is.
  const rulers = () => frame.evaluate(() => [!!document.querySelector('.ruler'), !!document.querySelector('.vruler'), localStorage.getItem('embed:edentext-ruler')].join());
  const rulerOff = await rulers();
  await host.evaluate(() => ed.configure({ ruler: true }));
  await frame.waitForSelector('.vruler', { timeout: 5_000 }).catch(() => {});
  const rulerOn = await rulers();
  await frame.click('#ribbon-tab-view');
  await frame.click('.ribbon [data-cmd="ruler"]');
  await frame.waitForFunction(() => !document.querySelector('.vruler'), null, { timeout: 5_000 }).catch(() => {});
  const rulerToggled = await rulers();
  await frame.click('.ribbon [data-cmd="ruler"]');
  await frame.waitForSelector('.vruler', { timeout: 5_000 }).catch(() => {});
  const rulerBack = await rulers();
  await frame.click('#ribbon-tab-home');
  check(/^false,false,(true)?$/.test(rulerOff) && rulerOn === rulerOff.replace('false,false', 'true,true') && rulerToggled === 'false,false,false' && rulerBack === 'true,true,true',
    `embed: the host's ruler option shows and hides both rulers unstored, and the reader's View toggle is stored (${rulerOff}; ${rulerOn}; ${rulerToggled}; ${rulerBack})`);
  await frame.click('.ribbon-tab-file');
  const fileMenu = await frame.evaluate(() => ['open', 'newDocument', 'saveAs', 'newFromTemplate', 'save']
    .map((c) => !!document.querySelector(`.ribbon [data-cmd="${c}"]`)));
  await host.keyboard.press('Escape');
  check(fileMenu.join() === 'false,false,false,false,true', `embed: the File menu keeps Save and drops the file commands and templates (${fileMenu})`);

  check(await host.evaluate(async () => ed.load(await (await fetch('/table.odt')).blob(), 'table.odt')), 'embed: load answers ok');
  await frame.waitForFunction(() => document.querySelector('.tiptap table td')?.textContent.trim(), null, { timeout: 30_000 });
  check(true, 'embed: the loaded document renders');

  await frame.click('.tiptap p');
  await host.keyboard.type('Embedded ');
  await host.waitForFunction(() => events.some((m) => m.type === 'dirty' && m.dirty), null, { timeout: 5_000 });
  check(true, 'embed: an edit reports dirty');
  await frame.click('.tiptap p', { button: 'right' });
  await frame.waitForSelector('.cm-item', { timeout: 5_000 });
  const menu = await frame.$$eval('.cm-item', (items) => items.map((e) => e.textContent.trim()));
  await host.keyboard.press('Escape');
  check(menu.length > 0 && !menu.some((l) => /^AI/.test(l)), `embed: the context menu has no AI entry while the host switched it off (${menu.length} items)`);
  await frame.click('.qa-btn[aria-label="Settings"]');
  const sections = await frame.$$eval('dialog[open] .nav-item', (items) => items.map((e) => e.textContent.trim()));
  await host.keyboard.press('Escape');
  check(sections.length > 0 && !sections.some((l) => /^(AI|Storage)$/.test(l)), `embed: Settings shows neither AI nor browser storage (${sections})`);
  await host.keyboard.press(`${MOD}+s`);
  await host.waitForFunction(() => events.some((m) => m.type === 'saveRequest'), null, { timeout: 5_000 });
  check(true, 'embed: Save asks the host');

  const heads = await host.evaluate(async () => {
    const out = {};
    for (const f of ['odt', 'docx', 'pdf']) {
      const file = await ed.export(f);
      out[f] = [String.fromCharCode(...new Uint8Array(await file.slice(0, 4).arrayBuffer())), file.size, file.name];
    }
    return out;
  });
  check(heads.odt[0].startsWith('PK') && heads.docx[0].startsWith('PK') && heads.pdf[0] === '%PDF'
    && heads.odt[2].endsWith('.odt') && heads.docx[2].endsWith('.docx') && heads.pdf[2].endsWith('.pdf'),
  `embed: export returns odt, docx and pdf files (${JSON.stringify(heads)})`);
  // The exported DOCX reads back with the edit in it.
  await host.evaluate(async () => { const f = await ed.export('docx'); await ed.load(f); });
  await frame.waitForFunction(() => document.querySelector('.tiptap')?.textContent.includes('Embedded'), null, { timeout: 30_000 });
  check(true, 'embed: an exported file loads back with the edit');
  await host.evaluate(() => ed.markSaved());
  await host.waitForFunction(() => events.filter((m) => m.type === 'dirty').at(-1)?.dirty === false, null, { timeout: 5_000 });
  check(true, 'embed: markSaved clears dirty');
  // What a host is told as it saves while the reader types on: the last `dirty`, once the answer is in.
  const dirtyAfter = (fn) => host.evaluate(fn).then(() => host.evaluate(() => events.filter((m) => m.type === 'dirty').at(-1)?.dirty));
  await frame.click('.tiptap p');
  await host.evaluate(() => { events.length = 0; });
  await host.keyboard.type('Q');
  await host.keyboard.press(`${MOD}+s`);
  await host.waitForFunction(() => events.some((m) => m.type === 'saveRequest'), null, { timeout: 5_000 });
  const order = await host.evaluate(() => events.map((m) => `${m.type}${m.dirty ?? ''}`).join());
  check(order === 'dirtytrue,saveRequest', `embed: dirty goes out before the saveRequest of the same moment (${order})`);
  const saves = [];
  await host.evaluate(async () => { window.first = await ed.export('docx'); });
  await host.keyboard.type('R');
  saves.push(await dirtyAfter(() => ed.markSaved()));
  await host.evaluate(async () => { window.second = await ed.export('odt'); });
  await host.keyboard.type('S');
  await host.evaluate(() => ed.export('pdf'));
  saves.push(await dirtyAfter(() => ed.markSaved()));
  await host.evaluate(async () => { window.third = await ed.export('docx'); });
  saves.push(await dirtyAfter(() => ed.markSaved(second)), await dirtyAfter(() => ed.markSaved(third)), await dirtyAfter(() => ed.markSaved(first)));
  saves.push(await dirtyAfter(() => ed.markSaved()));
  check(saves.join() === 'true,true,true,false,true,false', `embed: markSaved holds for the stored export, not for what was typed since (${saves})`);
  // An upload of the document before, done once the next one is open and changed.
  await host.evaluate(async () => { window.first = await ed.export('docx'); await ed.load(await (await fetch('/table.odt')).blob(), 'table.odt'); });
  const reopened = await dirtyAfter(() => {});
  await frame.click('.tiptap p');
  await host.keyboard.type('T');
  const late = [reopened, await dirtyAfter(() => ed.markSaved()), await dirtyAfter(() => ed.markSaved(first)), await dirtyAfter(() => ed.configure({ name: 'other.odt' }))];
  check(late.join() === 'false,true,true,true', `embed: a late markSaved for the document before leaves this one's changes unsaved (${late})`);
  // The host's own template, handed over as bytes: New from Template comes back, Save As (and its templates) stays away.
  await host.evaluate(async () => ed.configure({ templates: { items: [{ id: 'own', name: 'Host letter', fileName: 'own.ott', bytes: await (await fetch('/table.odt')).arrayBuffer() }] } }));
  await frame.click('.ribbon-tab-file');
  const withTemplates = await frame.evaluate(() => ['newFromTemplate', 'saveAs'].map((c) => !!document.querySelector(`.ribbon [data-cmd="${c}"]`)));
  await frame.click('.ribbon [data-cmd="newFromTemplate"]');
  const gallery = await frame.$$eval('dialog.gallery[open] .tpl .name', (els) => els.map((e) => e.textContent.trim()));
  await frame.click('dialog.gallery[open] .tpl');
  await host.waitForFunction(() => events.some((m) => m.type === 'template'), null, { timeout: 15_000 }).catch(() => {});
  const chosen = await host.evaluate(() => events.find((m) => m.type === 'template'));
  check(withTemplates.join() === 'true,false' && gallery.join() === 'Host letter' && chosen?.template === 'own' && chosen?.name === 'Host letter',
    `embed: a host's template option offers its entries only, and the host hears the choice (${withTemplates}; ${gallery}; ${JSON.stringify(chosen)})`);
  await host.evaluate(() => ed.newDocument('blank.odt'));
  await frame.waitForFunction(() => !document.querySelector('.tiptap')?.textContent.trim(), null, { timeout: 10_000 });
  check(await host.evaluate(() => events.filter((m) => m.type === 'dirty').at(-1)?.dirty === false), 'embed: new starts an empty, unchanged document');

  await new Promise((r) => setTimeout(r, 1500)); // past the autosave debounce
  const storedAfter = await frame.evaluate(() => [localStorage.getItem('edentext-doc'), sessionStorage.getItem('edentext-tab-doc')]);
  check(JSON.stringify(storedAfter) === JSON.stringify(storedBefore), 'embed: the document is not kept in browser storage');
  await host.close();
  // A frame no wider than a phone has no ruler by default; the host's ruler: true wins, unstored.
  const narrow = await browser.newPage({ viewport: { width: 800, height: 800 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(narrow, pageErrors, '[embed narrow] ');
  await narrow.route('**/embed.config.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ origins }) }));
  await narrow.addInitScript((port) => { if (location.port === String(port)) localStorage.removeItem('embed:edentext-ruler'); }, PORT);
  await narrow.goto(`http://127.0.0.1:${PORT + 1}/narrow`);
  await narrow.waitForFunction(() => window.isReady, null, { timeout: 30_000 });
  const narrowFrame = narrow.frames().find((f) => f.url().includes('embed=1'));
  await narrowFrame.waitForSelector('.ruler', { timeout: 5_000 }).catch(() => {});
  const narrowRuler = await narrowFrame.evaluate(() => [innerWidth <= 600, !!document.querySelector('.ruler'), localStorage.getItem('embed:edentext-ruler')].join());
  check(narrowRuler === 'true,true,', `embed: ruler: true shows the ruler in a frame of 600 px or less without storing it (${narrowRuler})`);
  await narrow.close();

  await checkReadOnly(browser, { port: PORT, check, pageErrors });

  // The spell check switched off by the installation (edentext.config.json) and by a host
  // (spelling: false): no waves, no dictionary fetched, the browser's own check off as well.
  // `defaults` start the ruler hidden; the reader's own View ▸ Ruler is stored and wins after a reload.
  for (const via of ['file', 'embed']) {
    const pg = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    collectErrors(pg, pageErrors, `[spelling ${via}] `);
    pg.on('dialog', (d) => d.accept().catch(() => {}));
    if (via === 'file') await answerUnsaved(pg);
    const dictionaries = [];
    pg.on('request', (r) => { if (r.url().includes('/dictionaries/')) dictionaries.push(r.url()); });
    const config = via === 'file' ? { spelling: { enabled: false }, defaults: { ruler: false } } : {};
    await pg.route('**/edentext.config.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(config) }));
    await pg.route('**/embed.config.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ origins }) }));
    await pg.goto(via === 'file' ? `http://localhost:${PORT}/` : `http://127.0.0.1:${PORT + 1}/spelling`);
    if (via === 'embed') await pg.waitForFunction(() => window.isReady, null, { timeout: 30_000 });
    const ed = via === 'file' ? pg : pg.frames().find((f) => f.url().includes('embed=1'));
    await ed.waitForSelector('.tiptap', { timeout: 15_000 });
    await ed.locator('.tiptap-host .tiptap').first().click();
    await pg.keyboard.type('Thiss sentense iss wrongg. ');
    await new Promise((r) => setTimeout(r, 2000)); // past the check's pause and a dictionary's arrival
    const waves = () => ed.evaluate(() => [...(CSS.highlights?.get('spell-error') ?? [])].length
      + document.querySelectorAll('.pm-highlight-cover[data-highlight="spell-error"]').length);
    const off = [await waves(), dictionaries.length, await ed.evaluate(() => document.querySelector('.tiptap').getAttribute('spellcheck'))].join();
    let back = 'skipped';
    if (via === 'embed') {
      await pg.evaluate(() => ed.configure({ spelling: true }));
      back = await ed.waitForFunction(() => [...(CSS.highlights?.get('spell-error') ?? [])].length
        + document.querySelectorAll('.pm-highlight-cover[data-highlight="spell-error"]').length > 0, null, { timeout: 30_000 }).then(() => 'waves', () => 'none');
    }
    check(off === '0,0,false' && back !== 'none', `${via}: spelling switched off draws no waves, fetches no dictionary and keeps the browser's check off (${off}; host switches it back on: ${back})`);
    const key = via === 'file' ? 'edentext-ruler' : 'embed:edentext-ruler';
    const ruler = () => ed.evaluate((k) => [!!document.querySelector('.ruler'), localStorage.getItem(k)].join(), key);
    await ed.waitForFunction(() => !document.querySelector('.ruler'), null, { timeout: 5_000 }).catch(() => {});
    const preset = await ruler();
    await ed.click('#ribbon-tab-view');
    await ed.click('.ribbon [data-cmd="ruler"]');
    await ed.waitForSelector('.ruler', { timeout: 5_000 }).catch(() => {});
    const chosen = await ruler();
    await pg.reload();
    if (via === 'embed') await pg.waitForFunction(() => window.isReady, null, { timeout: 30_000 });
    const again = via === 'file' ? pg : pg.frames().find((f) => f.url().includes('embed=1'));
    await again.waitForSelector('.tiptap', { timeout: 15_000 });
    await new Promise((r) => setTimeout(r, 500));
    const reloaded = await again.evaluate((k) => [!!document.querySelector('.ruler'), localStorage.getItem(k)].join(), key);
    check(preset === 'false,' && chosen === 'true,true' && reloaded === 'true,true',
      `${via}: defaults start the ruler hidden unstored, and the reader's choice is stored and wins after a reload (${preset}; ${chosen}; ${reloaded})`);
    await pg.close();
  }

  // Same origin: a host page of the editor's own origin frames it. Full and embedded editor
  // share one localStorage, and each keeps its own preferences (storage/prefs.ts).
  {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
    const same = `http://localhost:${PORT}/same-origin-host`;
    await ctx.route('**/embed.config.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ origins: ['self'] }) }));
    await ctx.route(same, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><div id="c" style="height:950px"></div>
      <script type="module">import { EdenTextFrame } from '/embed.js';
      window.ed = new EdenTextFrame(document.getElementById('c'), { url: 'http://localhost:${PORT}/', loading: 'eager' });
      ed.ready.then(() => { window.isReady = true; });</script>` }));
    const full = await ctx.newPage();
    collectErrors(full, pageErrors, '[same-origin full] ');
    full.on('dialog', (d) => d.accept().catch(() => {}));
    // Zoom, a dictionary word, theme and language through the UI. `p` is the page or the
    // frame, `kb` the page whose keyboard reaches it; the menu is read before the language changes.
    const pick = async (p, kb, zoomIns, theme, language, word) => {
      for (let i = 0; i < zoomIns; i++) await p.click('.zoom-btn:last-of-type');
      await p.click('.tiptap');
      await kb.keyboard.press(`${MOD}+End`);
      await kb.keyboard.type(` ${word}`);
      let added = false;
      for (let tries = 0; tries < 30 && !added; tries++) {
        const at = await p.evaluate(() => {
          const r = getSelection().getRangeAt(0).getBoundingClientRect();
          const box = document.querySelector('.tiptap').getBoundingClientRect();
          return { x: r.left - box.left - 6, y: r.top - box.top + r.height / 2 };
        });
        await p.click('.tiptap', { button: 'right', position: at });
        const add = p.locator('.cm-item', { hasText: 'Add to Dictionary' });
        if (await add.count()) { await add.first().click(); added = true; break; }
        await kb.keyboard.press('Escape');
        await new Promise((r) => setTimeout(r, 500));
      }
      await p.click('.qa-btn[aria-label="Settings"]');
      await p.waitForSelector('dialog[open] [data-setting="theme"]', { timeout: 5_000 });
      await p.click(`dialog[open] [data-setting="theme"] button:nth-child(${theme})`);
      await p.selectOption('dialog[open] [data-setting="language"] select', language);
      await p.waitForFunction((l) => document.documentElement.lang === l, language, { timeout: 10_000 }).catch(() => {});
      await kb.keyboard.press('Escape');
      await new Promise((r) => setTimeout(r, 1500)); // past the autosave debounce
      return added;
    };
    const look = (p) => p.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.lang,
      document.querySelector('.zoom-pct')?.textContent.trim()].join());
    const keys = (p) => p.evaluate(() => Object.fromEntries(['edentext-zoom', 'edentext-theme', 'edentext-app-language', 'edentext-user-dictionary', 'edentext-doc']
      .flatMap((k) => [[k, localStorage.getItem(k)], [`embed:${k}`, localStorage.getItem(`embed:${k}`)]])));
    const docs = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('edentext-live@')).sort().join());

    await full.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await full.waitForSelector('.tiptap', { timeout: 30_000 });
    const fullAdded = await pick(full, full, 1, 2, 'fr', 'Smokewordfull');
    const fullLook = await look(full);
    const fullKeys = await keys(full);
    const fullDocs = await docs(full);

    const hostSame = await ctx.newPage();
    collectErrors(hostSame, pageErrors, '[same-origin embed] ');
    hostSame.on('dialog', (d) => d.accept().catch(() => {}));
    await hostSame.goto(same);
    await hostSame.waitForFunction(() => window.isReady, null, { timeout: 30_000 });
    let frame = hostSame.frames().find((f) => f.url().includes('embed=1'));
    const frameFresh = await look(frame);
    const embedAdded = await pick(frame, hostSame, 2, 3, 'de', 'Smokewordframe');
    const frameLook = await look(frame);
    const fullLive = await look(full);
    const both = await keys(full);
    check(fullAdded && embedAdded, `same origin: both editors add a word to their dictionary (${fullAdded}, ${embedAdded})`);
    check(frameFresh.split(',')[1] === 'en' && frameFresh.split(',')[0] !== fullLook.split(',')[0] && frameFresh.split(',')[2] === '100%', `same origin: the embedded editor starts without the full editor's theme and language (${frameFresh}; full ${fullLook})`);
    check(fullLive === fullLook, `same origin: a change in the frame leaves the open full editor as it was (${fullLive}; ${fullLook})`);
    await full.click('.zoom-btn:first-of-type');
    await full.click('.zoom-btn:last-of-type');
    const frameLive = await look(frame);
    check(frameLive === frameLook, `same origin: a change in the full editor leaves the open frame as it was (${frameLive}; ${frameLook})`);
    check(['edentext-zoom', 'edentext-theme', 'edentext-app-language', 'edentext-user-dictionary', 'edentext-doc'].every((k) => both[k] === fullKeys[k])
      && both['embed:edentext-zoom'] && both['embed:edentext-theme'] && both['embed:edentext-app-language'] === 'de'
      && JSON.parse(both['embed:edentext-user-dictionary'] ?? '[]').join() === 'Smokewordframe' && both['embed:edentext-doc'] === null,
    `same origin: the frame writes only embed: keys and no document (${JSON.stringify(both)})`);

    await full.reload({ waitUntil: 'load' });
    await full.waitForSelector('.tiptap', { timeout: 30_000 });
    const fullAfter = await look(full);
    const fullText = await full.evaluate(() => document.querySelector('.tiptap')?.textContent ?? '');
    check(fullAfter === fullLook && fullText.includes('Smokewordfull') && await docs(full) === fullDocs,
      `same origin: the full editor reloads with its own values and documents (${fullAfter}; ${fullLook})`);
    await hostSame.reload();
    await hostSame.waitForFunction(() => window.isReady, null, { timeout: 30_000 });
    frame = hostSame.frames().find((f) => f.url().includes('embed=1'));
    await frame.waitForFunction(() => document.documentElement.lang === 'de', null, { timeout: 10_000 }).catch(() => {});
    const frameAfter = await look(frame);
    const frameText = await frame.evaluate(() => document.querySelector('.tiptap')?.textContent ?? '');
    check(frameAfter === frameLook && !frameText.includes('Smokeword'),
      `same origin: the embedded editor reloads with its own values and no document (${frameAfter}; ${frameLook}; "${frameText.slice(0, 40)}")`);
    await ctx.close();
  }

  // The start screen (index.html, utils/splash.ts): never in an automated run's way; a
  // visitor sees it 1.4 s from the first paint, no input reaches the editor behind it, the
  // document's faces are in when it leaves, and then the editor takes clicks and keys.
  check(!(await page.$('#splash')), 'start screen: gone under automation');
  {
    const visit = await browser.newContext({ serviceWorkers: 'block', colorScheme: 'light' });
    // Input is judged by what happened while the screen stood, not by a snapshot after the
    // steps, which a slow runner sends partly after it left: the window listeners run before
    // index.html's guard (held), the document's only for events that got past it (leaked).
    await visit.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      const up = () => !!document.getElementById('splash');
      window.__held = [];
      window.__leaked = [];
      for (const k of ['keydown', 'beforeinput', 'input', 'wheel', 'pointerdown', 'click']) {
        addEventListener(k, () => { if (up()) window.__held.push(k); }, { capture: true });
        document.addEventListener(k, () => { if (up()) window.__leaked.push(k); }, { capture: true });
      }
      new MutationObserver((_, mo) => {
        if (window.__splashSeen && !up()) {
          window.__splashGone = performance.now();
          window.__textAtGone = document.querySelector('.tiptap')?.textContent;
          mo.disconnect();
        }
        window.__splashSeen ||= up();
      }).observe(document, { childList: true, subtree: true });
      // Every background the screen showed, frame by frame.
      window.__splashBgs = [];
      const sample = () => {
        const el = document.getElementById('splash');
        const bg = el && getComputedStyle(el).backgroundColor;
        if (bg && !window.__splashBgs.includes(bg)) window.__splashBgs.push(bg);
        if (!window.__splashGone) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    const v = await visit.newPage();
    await v.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
    const painted = await v.waitForSelector('#splash', { state: 'visible', timeout: 15_000 }).then(() => true, () => false);
    const standaloneBy = await v.locator('#splash').getByText('Powered by').isVisible().catch(() => false);
    await v.waitForFunction(() => document.querySelector('.tiptap'), null, { timeout: 15_000 });
    const initial = await v.evaluate(() => { document.querySelector('.tiptap').focus(); return document.querySelector('.tiptap').textContent; });
    const box = await v.evaluate(() => { const r = document.querySelector('.tiptap').getBoundingClientRect(); return { x: r.x + 40, y: r.y + 20 }; });
    await v.mouse.click(box.x, box.y);
    await v.mouse.wheel(0, 400);
    await v.keyboard.type('Held');
    await v.keyboard.press(`${MOD}+a`);
    await v.keyboard.press('Backspace');
    const gone = await v.waitForSelector('#splash', { state: 'detached', timeout: 15_000 }).then(() => true, () => false);
    // At least one key came while it stood; nothing got past the guard then, the text unchanged.
    const [heldWhileUp, inputLog] = await v.evaluate((t) => [window.__held.includes('keydown') && !window.__leaked.length
      && window.__textAtGone === t, `held ${window.__held.length}, leaked [${window.__leaked}], text ${JSON.stringify(window.__textAtGone)}`], initial);
    const stood = await v.evaluate(() => window.__splashGone - performance.getEntriesByName('first-contentful-paint')[0]?.startTime);
    const faces = await v.evaluate(() => ['400', '700', 'italic 400', 'italic 700'].every((f) => document.fonts.check(`${f} 12pt "Liberation Serif"`)));
    // The guard leaves with the screen: the very first event after it arrives.
    await v.evaluate(() => addEventListener('keydown', () => { window.__firstKey = true; }, { capture: true, once: true }));
    await v.keyboard.press('Shift');
    const first = await v.evaluate(() => !!window.__firstKey);
    const before = await v.evaluate(() => document.querySelector('.tiptap').textContent);
    await v.click('.tiptap');
    await v.keyboard.type('Through');
    const typed = await v.evaluate((t) => document.querySelector('.tiptap').textContent.length > t.length && document.querySelector('.tiptap').textContent.includes('Through'), before);
    check(painted && !standaloneBy && heldWhileUp && gone && stood >= 1390 && faces && first && typed,
      `start screen: shown 1.4 s, holds input back while up, leaves with the faces loaded, the first event after it arrives (${painted}, ${!standaloneBy}, ${heldWhileUp}: ${inputLog}, ${gone}, ${Math.round(stood)} ms, ${faces}, ${first}, ${typed})`);
    // A face that never arrives holds it no longer than 3 s from the navigation.
    const stalled = await visit.newPage();
    await stalled.route(/LiberationSerif-Bold-/, () => {});
    await stalled.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
    const stalledGone = await stalled.waitForSelector('#splash', { state: 'detached', timeout: 15_000 }).then(() => true, () => false);
    const capped = await stalled.evaluate(() => window.__splashGone);
    check(stalledGone && capped >= 2900 && capped < 4000, `start screen: a stalled font holds it 3 s at most (${stalledGone}, ${Math.round(capped)} ms)`);
    await stalled.close();
    // A slow stylesheet holds back neither the start screen's first paint nor lets the app show unstyled.
    const slowCss = await visit.newPage();
    await slowCss.route(/\/assets\/index-[^/]+\.css$/, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
    await slowCss.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
    const early = await (await slowCss.waitForFunction(() => document.querySelector('.tiptap') && [
      performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? Infinity,
      performance.getEntriesByType('resource').find((r) => /index-[^/]+\.css$/.test(r.name))?.responseEnd ?? 0,
      !!getComputedStyle(document.documentElement).getPropertyValue('--radius'),
    ], null, { timeout: 15_000 })).jsonValue();
    check(early[0] < early[1] - 500 && early[2], `start screen: paints before the app's stylesheet, the app waits for it (${early.map((n) => (typeof n === 'number' ? Math.round(n) : n))})`);
    await slowCss.close();
    // Embedded through embed.js in the host page above: the attribution case.
    await v.goto(`http://127.0.0.1:${PORT + 1}/`, { waitUntil: 'commit' });
    const framed = v.frameLocator('iframe').locator('#splash');
    const framedShown = await framed.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false);
    const framedBy = await framed.getByText('Powered by').isVisible().catch(() => false);
    const framedGone = await framed.waitFor({ state: 'detached', timeout: 15_000 }).then(() => true, () => false);
    check(framedShown && framedBy && framedGone, `start screen: shown with "Powered by" and removed in an embedding iframe (${framedShown}, ${framedBy}, ${framedGone})`);
    // A host's theme is the screen's from its first frame on a system in the other one; with
    // awaitLoad it stands until the host's first document is in, and goes soon after. The first
    // load of one face never settles, as in Firefox when it replaces its FontFaces meanwhile.
    await v.addInitScript(() => {
      const load = FontFaceSet.prototype.load;
      FontFaceSet.prototype.load = function (font, text) {
        if (window.__orphaned || !location.search.includes('awaitLoad') || !font.includes('Calibri')) return load.call(this, font, text);
        window.__orphaned = true;
        return new Promise(() => {});
      };
    });
    await v.goto(`http://127.0.0.1:${PORT + 1}/first-document`, { waitUntil: 'commit' });
    const docLoaded = await v.waitForFunction(() => window.isLoaded, null, { timeout: 20_000 }).then(() => true, () => false);
    const firstDoc = v.frames().find((f) => f.url().includes('embed=1'));
    const docGone = await firstDoc.waitForFunction(() => window.__splashGone, null, { timeout: 10_000 }).then(() => true, () => false);
    const [bgs, textAtGone, goneAt, orphaned] = await firstDoc.evaluate(() => [window.__splashBgs, window.__textAtGone, window.__splashGone, window.__orphaned]);
    check(docLoaded && orphaned, `embed: the host's load answers though a font load stays pending (${docLoaded}, ${orphaned})`);
    check(docGone && bgs.join() === 'rgb(47, 47, 49)' && textAtGone?.length > 0 && goneAt > 2500,
      `start screen: in the host's theme from its first frame, up until the host's first document is in (${docGone}, ${bgs}, ${textAtGone?.length} chars at ${Math.round(goneAt)} ms)`);
    // The host's theme stays when the system's scheme changes; configure still changes it.
    await v.emulateMedia({ colorScheme: 'dark' });
    await v.emulateMedia({ colorScheme: 'light' });
    const kept = await firstDoc.evaluate(() => document.documentElement.dataset.theme);
    await v.evaluate(() => ed.configure({ theme: 'allBlack' }));
    const configured = await firstDoc.evaluate(() => document.documentElement.dataset.theme);
    check(kept === 'dark' && configured === 'allBlack', `embed: the host's theme outlasts a system switch and configure changes it (${kept}, ${configured})`);
    // No load after awaitLoad: the screen goes all the same, about 10 s after the editor is up.
    await v.goto(`http://127.0.0.1:${PORT + 1}/no-document`, { waitUntil: 'commit' });
    await v.waitForTimeout(1000);
    const noDoc = v.frames().find((f) => f.url().includes('embed=1'));
    const noDocGone = await noDoc?.waitForFunction(() => window.__splashGone, null, { timeout: 20_000 }).then((h) => h.jsonValue(), () => 0);
    check(noDocGone > 9500 && noDocGone < 14_000, `start screen: awaitLoad without a load lets it go after its limit (${Math.round(noDocGone)} ms)`);
    // A frame too small for the whole wordmark (clipped on both axes) counts as seen once what it can show is in view.
    await v.goto(`http://127.0.0.1:${PORT + 1}/small`, { waitUntil: 'commit' });
    await v.waitForSelector('iframe');
    const small = await (await v.$('iframe')).contentFrame();
    const smallGone = await small?.waitForFunction(() => window.__splashGone, null, { timeout: 10_000 }).then(() => true, () => false);
    const smallAt = Math.round(await small?.evaluate(() => window.__splashGone ?? Infinity));
    await small?.locator('.tiptap').pressSequentially('Small');
    const smallTyped = await small?.evaluate(() => document.querySelector('.tiptap').textContent.includes('Small'));
    check(smallGone && smallAt < 2500 && smallTyped,
      `start screen: a 120×100 iframe in view lets it go in time and takes keys (${smallGone}, ${smallAt} ms, ${smallTyped})`);
    // A host that never shows the whole wordmark: a click in the frame counts as seeing it.
    await v.goto(`http://127.0.0.1:${PORT + 1}/clipped`, { waitUntil: 'commit' });
    await v.waitForTimeout(3000);
    const clipped = v.frames().find((f) => f.url().includes('embed=1'));
    const clippedUp = await clipped?.evaluate(() => !!document.getElementById('splash'));
    const clickedAt = await clipped?.evaluate(() => performance.now());
    await v.mouse.click(300, 100);
    await clipped?.waitForSelector('#splash', { state: 'detached', timeout: 5000 }).catch(() => {});
    const clippedStood = Math.round((await clipped?.evaluate(() => window.__splashGone ?? Infinity)) - clickedAt);
    check(clippedUp && clippedStood >= 1300 && clippedStood < 2500,
      `start screen: in a frame its host clips for good, a click plays it for 1.4 s and lets it go (${clippedUp}, ${clippedStood} ms)`);
    // An iframe loaded far below the fold keeps its screen until the reader scrolls there:
    // then it plays from the top, stands 1.4 s and goes, and the editor takes keys.
    await v.goto(`http://127.0.0.1:${PORT + 1}/below`, { waitUntil: 'commit' });
    await v.waitForTimeout(3500);
    const below = v.frames().find((f) => f.url().includes('embed=1'));
    const waiting = await below?.evaluate(() => [!!document.getElementById('splash'), !!document.querySelector('.tiptap')]);
    const scrolledAt = await below?.evaluate(() => performance.now());
    await v.evaluate(() => document.querySelector('iframe').scrollIntoView());
    const belowGone = await below?.waitForSelector('#splash', { state: 'detached', timeout: 10_000 }).then(() => true, () => false);
    const belowStood = Math.round((await below?.evaluate(() => window.__splashGone ?? performance.now())) - scrolledAt);
    await below?.click('.tiptap');
    await v.keyboard.type('Below');
    const belowTyped = await below?.evaluate(() => document.querySelector('.tiptap').textContent.includes('Below'));
    check(waiting?.[0] && waiting[1] && belowGone && belowStood >= 1300 && belowStood < 2500 && belowTyped,
      `start screen: an iframe below the fold shows it once scrolled to, 1.4 s, then takes keys (${waiting}, ${belowGone}, ${belowStood} ms, ${belowTyped})`);
    // The helper's frame is lazy: below the fold it does not load until the reader scrolls
    // there, and then shows the start screen like any other load.
    await v.goto(`http://127.0.0.1:${PORT + 1}/below-helper`, { waitUntil: 'commit' });
    await v.waitForTimeout(2000);
    const lazy = await v.evaluate(() => document.querySelector('iframe')?.loading);
    const notYet = !v.frames().some((f) => f.url().includes('embed=1'));
    await v.evaluate(() => document.querySelector('iframe').scrollIntoView());
    const lazyFramed = v.frameLocator('iframe').locator('#splash');
    const lazyShown = await lazyFramed.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false);
    const lazyGone = await lazyFramed.waitFor({ state: 'detached', timeout: 15_000 }).then(() => true, () => false);
    check(lazy === 'lazy' && notYet && lazyShown && lazyGone,
      `start screen: the helper's lazy frame below the fold loads and shows it once scrolled to (${lazy}, ${notYet}, ${lazyShown}, ${lazyGone})`);
    await visit.close();
  }
} catch (err) {
  check(false, `smoke run threw: ${err.message ?? err}`);
} finally {
  check(pageErrors.length === 0, pageErrors.length ? `no uncaught page errors — got: ${pageErrors.join(' | ')}` : 'no uncaught page errors');
  await browser.close();
  hostServer?.close();
  if (server) process.kill(-server.pid);
}
process.exit(failures.length ? 1 : 0);
