// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { MOD as KEY, answerUnsaved, checker, collectErrors, openApp, previewServer, until } from '../browser.mjs';

// The clipboard pane through its own UI: two copies by key, the pane opened from Home ▸
// Clipboard's launcher, the older item pasted by a click with its formatting, then deleted
// and cleared. run.mjs calls it (`shot` saves the pane); the picture passes run alone with
// `DOM_PORT=n node tests/dom/clipboardUi.mjs`.
export async function clipboardUi(page, check, MOD, shot) {
  const ed = (fn, arg) => page.evaluate(([f, a]) => new Function('ed', 'a', f)(document.querySelector('.tiptap').editor, a), [fn, arg]);
  const quiet = (ms = 200) => page.waitForTimeout(ms);
  const para = (...content) => ({ type: 'paragraph', content });
  const txt = (text, bold) => ({ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) });
  await ed(`ed.chain().setMeta('addToHistory', false).setContent(a).run()`,
    { type: 'doc', content: [para(txt('Alpha '), txt('bold', true)), para(txt('Beta plain')), para(txt('End'))] });
  await quiet(400);
  // The list lives as long as the tab: an earlier pass's copies are cleared before these two.
  const pane = page.locator('.clip-pane');
  // The launcher toggles the pane: clicked only while it is closed.
  const launcher = async () => {
    if (await pane.count()) return;
    await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    await page.locator('button[data-cmd="clipboardHistory"]').click();
  };
  await launcher();
  await pane.waitFor({ timeout: 5000 });
  if (await pane.locator('[data-clip="clearAll"]').isEnabled()) await pane.locator('[data-clip="clearAll"]').click();
  await pane.getByRole('button', { name: 'Close' }).click();
  await pane.waitFor({ state: 'detached', timeout: 5000 });
  const copy = async (from, to) => {
    await ed('ed.chain().focus().setTextSelection(a).run()', { from, to });
    // TipTap's focus lands a frame later; a key before it copies from the page body.
    await page.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
    await page.keyboard.press(`${MOD}+c`);
    await quiet();
  };
  await copy(1, 11);
  await copy(13, 23);
  await ed('ed.commands.focus("end")');
  await launcher();
  await pane.waitFor({ timeout: 5000 });
  const items = pane.locator('button.item');
  check(await pane.getByRole('heading', { name: 'Clipboard' }).count() === 1, 'clipboard pane: has its heading');
  check(await items.count() === 2, 'clipboard pane: lists both copies');
  check((await items.first().getAttribute('aria-label')) === 'Paste: Beta plain', 'clipboard pane: newest first, labelled');
  if (shot) await pane.screenshot({ path: shot });
  await items.nth(1).click();
  await quiet(400);
  const last = await ed('const p = ed.state.doc.lastChild; const o = []; p.forEach((n) => o.push([n.text, n.marks.map((m) => m.type.name).join()])); return o;');
  check(JSON.stringify(last) === JSON.stringify([['EndAlpha ', ''], ['bold', 'bold']]), `clipboard pane: the older item pastes with its formatting (${JSON.stringify(last)})`);
  // Paste all puts both in, oldest first, and one undo takes them out again, one redo back.
  const doc = () => ed('return JSON.stringify(ed.getJSON())');
  const before = await doc();
  await pane.locator('[data-clip="pasteAll"]').click();
  await quiet(400);
  const all = await ed('return ed.state.doc.lastChild.textContent');
  check(all === 'EndAlpha boldAlpha boldBeta plain', `clipboard pane: Paste all, oldest first (${all})`);
  const after = await doc();
  await page.keyboard.press(`${MOD}+z`);
  await quiet();
  check(await doc() === before, 'clipboard pane: one undo takes Paste all back whole');
  await page.keyboard.press(`${MOD}+Shift+z`);
  await quiet();
  check(await doc() === after, 'clipboard pane: one redo puts Paste all back whole');
  await page.keyboard.press(`${MOD}+z`);
  await quiet();
  check(await doc() === before, 'clipboard pane: the single paste before stays its own step');
  await pane.locator('[data-clip="delete"]').first().click();
  check(await items.count() === 1, 'clipboard pane: deletes an item');
  await pane.locator('[data-clip="clearAll"]').click();
  check(await items.count() === 0 && await pane.locator('.empty').count() === 1, 'clipboard pane: clears all');
  await pane.getByRole('button', { name: 'Close' }).click();

  // The copy's HTML in this engine: every style resolved (no var()), the look a word processor
  // shows, and pasted back here the same content; without our data-pm-style the look still holds.
  const sample = { type: 'doc', content: [
    { type: 'paragraph', attrs: { styleName: 'Title' }, content: [txt('Big title')] },
    { type: 'heading', attrs: { level: 2 }, content: [txt('Sub')] },
    { type: 'paragraph', attrs: { styleName: 'Quotations', textAlign: 'center' }, content: [txt('Quote '), txt('strong', true),
      { type: 'text', text: ' red', marks: [{ type: 'textStyle', attrs: { color: '#C9211E', fontFamily: 'Liberation Sans', fontSize: '15pt' } }] }] },
  ] };
  const trip = await page.evaluate((sample) => {
    const editor = document.querySelector('.tiptap-host .tiptap').editor;
    editor.chain().setMeta('addToHistory', false).setContent(sample).focus().selectAll().run();
    const want = JSON.stringify(editor.getJSON());
    const data = new DataTransfer();
    // Firefox's ClipboardEvent drops the init's clipboardData: the event carries it itself.
    const event = (type, d) => Object.defineProperty(new ClipboardEvent(type, { bubbles: true, cancelable: true }), 'clipboardData', { value: d });
    editor.view.dom.dispatchEvent(event('copy', data));
    const html = data.getData('text/html');
    const paste = (h) => {
      editor.chain().setMeta('addToHistory', false).setContent('<p></p>').focus('start').run();
      const d = new DataTransfer();
      d.setData('text/html', h);
      d.setData('text/plain', data.getData('text/plain'));
      editor.view.dom.dispatchEvent(event('paste', d));
      return editor.getJSON();
    };
    const back = JSON.stringify(paste(html));
    const theirs = html.replace(/ data-pm-style="[^"]*"/g, '');
    const foreign = paste(theirs);
    const runs = JSON.stringify(foreign);
    return { same: back === want, ...(back === want ? {} : { want, back }), vars: /var\(|--[a-z]/.test(theirs), sans: /Liberation Sans/.test(theirs),
      bold: /<strong|font-weight: ?(bold|700)/.test(theirs),
      foreign: { blocks: foreign.content.map((b) => b.attrs?.styleName ?? b.type).join(), bold: runs.includes('"bold"'), red: /#c9211e/i.test(runs) } };
  }, sample);
  check(trip.same && !trip.vars && trip.sans && trip.bold,
    `copy and paste in the editor keeps content, styles and formatting; the HTML part is resolved (${JSON.stringify(trip)})`);
  check(trip.foreign.bold && trip.foreign.red && /heading/.test(trip.foreign.blocks),
    `the copy's HTML without our attributes still carries bold, colour and the heading (${JSON.stringify(trip.foreign)})`);
  await picturePaste(page, check);
  await pictureRoutes(page, check);
  await copyWithoutApi(page, check);
  await keptInTabs(page, check, MOD, shot);
}

// Over plain HTTP there is no clipboard API: Copy link still reaches the clipboard, read back
// by a real paste.
async function copyWithoutApi(page, check) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    document.querySelector('.tiptap-host .tiptap').editor.chain().setContent('<p><a href="https://example.com/copied">address</a></p>').focus('start').run();
  });
  try {
    await page.locator('.tiptap-host .tiptap a').first().click({ button: 'right' });
    await page.locator('.cm-menu button', { hasText: /Copy link/i }).first().click();
    await page.evaluate(() => { document.body.append(Object.assign(document.createElement('textarea'), { id: 'probe', style: 'position:fixed;top:0;left:0;z-index:99999' })); document.getElementById('probe').focus(); });
    await page.keyboard.press(`${KEY}+V`);
    const got = await page.evaluate(() => document.getElementById('probe').value);
    check(got === 'https://example.com/copied', `Copy link without a clipboard API (${got.slice(0, 60)})`);
  } finally {
    await page.evaluate(() => { document.getElementById('probe')?.remove(); delete navigator.clipboard; });
  }
}

// A picture alone on the clipboard, as a phone's gallery copies it: Home ▸ Paste and the paste
// event both insert it, the event in a header too; text beside it wins.
export async function picturePaste(page, check) {
  const count = (sel = '.tiptap-host .tiptap') => page.evaluate((s) => {
    let n = 0;
    document.querySelector(s)?.editor.state.doc.descendants((node) => { if (node.type.name === 'image') n++; });
    return n;
  }, sel);
  const reset = () => page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 20 });
    canvas.getContext('2d').fillRect(0, 0, 40, 20);
    window.__png = await new Promise((done) => canvas.toBlob(done, 'image/png'));
    document.querySelector('.tiptap-host .tiptap').editor.chain().setMeta('addToHistory', false).setContent('<p>Here</p>').focus('end').run();
  });
  const event = (text, sel = '.tiptap-host .tiptap') => page.evaluate(([s, words]) => {
    const data = new DataTransfer();
    data.items.add(new File([window.__png], 'photo.png', { type: 'image/png' }));
    if (words) data.setData('text/plain', words);
    document.querySelector(s).dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: data }));
  }, [sel, text]);
  // The engines guard their clipboard differently: the read itself is stood in for.
  const button = async (parts) => {
    await page.evaluate((extra) => {
      const all = { ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, new Blob([v], { type: k })])), 'image/png': window.__png };
      Object.defineProperty(navigator.clipboard, 'read', { configurable: true, value: async () => [{ types: Object.keys(all), getType: async (k) => all[k] }] });
    }, parts);
    await page.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    await page.locator('button[data-cmd="paste"]').first().click();
    await page.locator('.rb-menu-wrap button', { hasText: /^\s*Paste\s*(Ctrl|⌘)/ }).first().click();
  };
  try {
    for (const [name, run, want] of [
      ['Home ▸ Paste, a picture alone', () => button({}), 1],
      ['Home ▸ Paste, a picture with its web address', () => button({ 'text/html': '<img src="https://far.invalid/a.png">' }), 1],
      ['Home ▸ Paste, a picture of copied text', () => button({ 'text/plain': 'words' }), 0],
      ['paste event, a picture alone', () => event(''), 1],
      ['paste event, a picture and its file address', () => event('content://media/external/images/7'), 1],
      ['paste event, a picture of copied text', () => event('words'), 0],
    ]) {
      await reset();
      await run();
      if (want) await until(async () => await count() > 0, 3000);
      await page.waitForTimeout(250);
      const got = await count();
      check(got === want, `picture paste: ${name} (${got} of ${want})`);
    }
    await reset();
    await page.locator('.hf-zone.hf-header').first().dblclick({ timeout: 4000 });
    const zone = '.hf-active .tiptap';
    await page.waitForSelector(zone, { timeout: 4000 });
    await event('', zone);
    await until(async () => await count(zone) > 0, 3000);
    check(await count(zone) === 1, `picture paste: into a header (${await count(zone)})`);
    await page.evaluate((s) => document.querySelector(s).editor.commands.undo(), zone);
    await page.keyboard.press('Escape');
  } finally { await page.evaluate(() => { delete navigator.clipboard.read; delete window.__png; }); }
}

// An uncompressed 2 × 2 grey TIFF, which only WebKit draws by itself.
function tiff() {
  const tags = [[256, 2], [257, 2], [258, 8], [259, 1], [262, 1], [273, 134], [277, 1], [278, 2], [279, 4], [284, 1]];
  const b = Buffer.alloc(138, 128);
  b.write('II*\0', 0, 'latin1');
  b.writeUInt32LE(8, 4);
  b.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, value], i) => { b.writeUInt16LE(tag, 10 + i * 12); b.writeUInt16LE(4, 12 + i * 12); b.writeUInt32LE(1, 14 + i * 12); b.writeUInt32LE(value, 18 + i * 12); });
  b.writeUInt32LE(0, 130);
  return b;
}

// Every way a picture file gets in, in a tab of its own: one the browser cannot decode is
// named and stops no other, a selected frame is replaced, a locked document stays as it is.
export async function pictureRoutes(main, check) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  const errors = [];
  const page = await context.newPage();
  collectErrors(page, errors);
  page.setDefaultTimeout(8000);
  await answerUnsaved(page);
  await page.goto(new URL('/', main.url()).href);
  await page.waitForSelector('.tiptap-host .tiptap');
  const BODY = '.tiptap-host .tiptap', ZONE = '.hf-active .tiptap';
  const prepare = () => page.evaluate((bytes) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 20 });
    canvas.getContext('2d').fillRect(0, 0, 40, 20);
    const src = canvas.toDataURL('image/png');
    const png = Uint8Array.from(atob(src.split(',')[1]), (c) => c.charCodeAt(0));
    window.__said = [];
    window.alert = (m) => window.__said.push(m);
    window.__file = (name) => (/tif$/.test(name) ? new File([new Uint8Array(bytes)], name, { type: 'image/tiff' })
      : /heic$/.test(name) ? new File(['not a picture'], name, { type: 'image/heic' }) : new File([png], name, { type: 'image/png' }));
    window.__fire = (sel, type, names, at) => {
      const data = new DataTransfer();
      for (const n of names) data.items.add(window.__file(n));
      const event = type === 'paste' ? new ClipboardEvent(type, { bubbles: true, cancelable: true }) : new DragEvent(type, { bubbles: true, cancelable: true, ...at });
      document.querySelector(sel).dispatchEvent(Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: data }));
      return event.defaultPrevented;
    };
    return src;
  }, [...tiff()]);
  const DATA = await prepare();
  const file = (name) => ({ name, mimeType: /heic$/.test(name) ? 'image/heic' : /tif$/.test(name) ? 'image/tiff' : 'image/png',
    buffer: /heic$/.test(name) ? Buffer.from('not a picture') : /tif$/.test(name) ? tiff() : Buffer.from(DATA.split(',')[1], 'base64') });
  const text = (t) => ({ type: 'text', text: t });
  const para = (...content) => ({ type: 'paragraph', content });
  const image = (alt) => ({ type: 'image', attrs: { src: DATA, alt, width: 40, height: 20 } });
  // The document as a line of words, a picture as <its alt text>.
  const shown = (sel = BODY) => page.evaluate((s) => {
    const { doc } = document.querySelector(s).editor.state;
    return doc.textBetween(0, doc.content.size, '|', (n) => (n.type.name === 'image' ? `<${n.attrs.alt}>` : ''));
  }, sel);
  const ed = (fn, arg, sel = BODY) => page.evaluate(([f, a, s]) => new Function('ed', 'a', f)(document.querySelector(s).editor, a), [fn, arg, sel]);
  const set = async (content, then = 'ed.commands.focus("end")') => {
    await ed('ed.chain().setMeta("addToHistory", false).setContent(a).run()', { type: 'doc', content });
    await ed(then);
    await page.evaluate(() => { window.__said = []; });
  };
  const fire = (type, names, sel = BODY, at) => page.evaluate((a) => window.__fire(...a), [sel, type, names, at]);
  const said = () => page.evaluate(() => window.__said.join(' / '));
  const is = async (name, want, message, sel = BODY) => {
    await until(async () => await shown(sel) === want && (message ? message.test(await said()) : true), 3000);
    await page.waitForTimeout(200);
    const got = [await shown(sel), await said()];
    check(got[0] === want && (message ? message.test(got[1]) : !got[1]), `picture routes: ${name} (${got.join(' · ')})`);
  };
  // What the clipboard holds, or the error a read of it ends in.
  const clip = (parts, error) => page.evaluate(([p, e]) => {
    const of = (type, v) => (v === 'png' || v === 'heic' ? window.__file(`x.${v}`).slice(0, 1e9, type) : new Blob([v], { type }));
    Object.defineProperty(navigator.clipboard, 'read', { configurable: true, value: async () => {
      if (e) throw new DOMException('no', e);
      return [{ types: Object.keys(p), getType: async (k) => { await new Promise((r) => setTimeout(r, window.__late ?? 0)); return of(k, p[k]); } }];
    } });
    Object.defineProperty(navigator.clipboard, 'readText', { configurable: true, value: async () => { if (e) throw new DOMException('no', e); return p['text/plain'] ?? ''; } });
  }, [parts, error]);
  const tab = (name) => page.locator(`.ribbon-tab[data-tab="${name}"]`).click();
  const button = async (plain) => {
    await tab('home');
    await page.locator('button[data-cmd="paste"]').first().click();
    if (plain) await page.locator('button[data-cmd="pastePlain"]').click();
    else await page.locator('.rb-menu-wrap button', { hasText: /^\s*Paste\s*(Ctrl|⌘)/ }).first().click();
  };
  const menu = async (sel, label) => {
    await page.locator(sel).first().click({ button: 'right' });
    const item = page.locator('.cm-item', { has: page.getByText(label, { exact: true }) });
    if (await item.count() !== 1) { await page.keyboard.press('Escape'); return false; }
    await item.click();
    return true;
  };
  const spot = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { clientX: r.left + 2, clientY: r.top + r.height / 2 }; }, sel);
  const step = async (name, run) => { try { await run(); } catch (err) { check(false, `picture routes: ${name} threw: ${err.message.split('\n')[0]}`); } };
  try {
    const NAMED = /a\.heic.*JPEG/;
    await step('paste', async () => {
      await set([para(text('Here'))]);
      await fire('paste', ['a.heic', 'b.png', 'c.tif', 'd.png']);
      await is('pasted files keep their order, a TIFF is converted, the unreadable one is named', 'Here<b.png><c.tif><d.png>', NAMED);
      const kinds = await ed('const o = []; ed.state.doc.descendants((n) => { if (n.type.name === "image") o.push(n.attrs.src.slice(0, 15)); }); return o.join();');
      check(kinds === Array(3).fill('data:image/png;').join(), `picture routes: a TIFF is kept as a PNG, in WebKit too (${kinds})`);
      await set([para(text('Here'))]);
      await clip({ 'image/heic': 'heic' });
      await button();
      await is('the menu names the format it cannot read', 'Here', /HEIC.*JPEG/);
    });
    // Resampled past 3000 px, an opaque photo is kept as a JPEG; everything else stays a PNG, and
    // one within the limit byte for byte.
    await step('large', async () => {
      const got = await page.evaluate(async () => {
        const draw = async (w, photo, clear) => {
          const c = Object.assign(document.createElement('canvas'), { width: w, height: 500 }), g = c.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, w, 500);
          g.fillStyle = '#222'; g.font = '20px Arial';
          for (let y = 30; y < 500; y += 30) g.fillText('The quick brown fox jumps over the lazy dog. '.repeat(9), 20, y);
          if (photo) {
            const d = g.getImageData(0, 0, w, 500);
            for (let i = 0; i < d.data.length; i++) if (i % 4 < 3) d.data[i] = 90 + (i / 4 % w) / 40 + Math.random() * 12;
            g.putImageData(d, 0, 0);
          }
          if (clear) g.clearRect(1600, 250, 1, 1);
          return new Promise((done) => c.toBlob(done, 'image/png'));
        };
        const files = { photo: await draw(3600, true), page: await draw(3600, false), clear: await draw(3600, true, true), small: await draw(900, true) };
        const own = window.__file;
        window.__file = (n) => new File([files[n]], `${n}.png`, { type: 'image/png' });
        window.__fire('.tiptap-host .tiptap', 'paste', Object.keys(files));
        window.__file = own;
        const pics = () => { const o = []; document.querySelector('.tiptap-host .tiptap').editor.state.doc.descendants((n) => { if (n.type.name === 'image') o.push(n.attrs.src); }); return o; };
        for (let i = 0; i < 100 && pics().length < 4; i++) await new Promise((r) => setTimeout(r, 50));
        // The same photo in a web page's HTML, as its data and behind an address.
        const url = await new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(files.photo); });
        const real = window.fetch;
        window.fetch = (to, init) => (String(to).startsWith('https://pictures.example/') ? Promise.resolve(new Response(files.photo, { headers: { 'content-type': 'image/png' } })) : real(to, init));
        const four = pics();
        const html = new DataTransfer();
        html.setData('text/html', `<p>x<img src="${url}"><img src="https://pictures.example/a.png"></p>`);
        document.querySelector('.tiptap-host .tiptap').dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: html }));
        for (let i = 0; i < 100 && pics().filter((s) => s.startsWith('data:image/jpeg')).length < 3; i++) await new Promise((r) => setTimeout(r, 50));
        window.fetch = real;
        const web = pics().slice(-2).map((s) => s.slice(5, 15)).join();
        const bytes = new Uint8Array(await files.small.arrayBuffer()), last = atob((four[3] ?? ',').split(',')[1]);
        return { web, kinds: four.map((s) => s.slice(5, s.indexOf(';'))).join(), same: last.length === bytes.length && bytes.every((b, i) => b === last.charCodeAt(i)) };
      });
      check(got.web === 'image/jpeg,image/jpeg', `picture routes: a large photo in pasted HTML is read as a file is (${got.web})`);
      check(got.kinds === 'image/jpeg,image/png,image/png,image/png' && got.same, `picture routes: a large photo is kept as a JPEG, a page or see-through one as a PNG, a small one as it is (${JSON.stringify(got)})`);
    });
    // A DOCX holds no WebP: a large opaque photo goes out as a JPEG, a sharp or see-through one as a
    // PNG. WebKit writes no WebP to test with.
    await step('webp', async () => {
      const kinds = await page.evaluate(() => {
        const draw = (photo, clear) => {
          const c = Object.assign(document.createElement('canvas'), { width: 1500, height: 700 }), g = c.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, 1500, 700);
          g.fillStyle = '#222'; g.fillRect(100, 100, 600, 300);
          if (photo) {
            const d = g.getImageData(0, 0, 1500, 700);
            for (let i = 0; i < d.data.length; i++) if (i % 4 < 3) d.data[i] = 90 + (i / 4 % 1500) / 20 + Math.random() * 30;
            g.putImageData(d, 0, 0);
          }
          if (clear) g.clearRect(600, 250, 200, 200);
          return c.toDataURL('image/webp', 1);
        };
        const srcs = [draw(true), draw(false), draw(true, true)];
        document.querySelector('.tiptap-host .tiptap').editor.chain().setContent({ type: 'doc', content: srcs.map((src) => ({ type: 'paragraph', content: [{ type: 'image', attrs: { src, width: 300, height: 140 } }] })) }).run();
        window.showSaveFilePicker = undefined;
        return srcs.map((s) => s.slice(5, 15)).join();
      });
      if (!kinds.includes('webp')) return;
      await page.locator('.ribbon-tab-file').first().click();
      await page.click('.ribbon-menu [data-cmd="saveAs"]');
      await page.click('dialog[open] [data-format="docx"]');
      const [saved] = await Promise.all([page.waitForEvent('download'), page.click('dialog[open] [data-save]')]);
      const files = unzipSync(await readFile(await saved.path()));
      const rels = new Map([...strFromU8(files['word/_rels/document.xml.rels']).matchAll(/<Relationship\b[^>]*>/g)].map(([r]) => [/ Id="([^"]+)"/.exec(r)[1], / Target="([^"]+)"/.exec(r)[1]]));
      const out = [...strFromU8(files['word/document.xml']).matchAll(/r:embed="([^"]+)"/g)].map((m) => rels.get(m[1]).split('.').pop()).join();
      check(/^jpe?g,png,png$/.test(out), `picture routes: saved as DOCX, a large WebP photo is a JPEG, a sharp and a see-through one a PNG (${out})`);
    });
    // A picture that takes a while says so, until it is in, has failed or another document is
    // open; typing goes on beside it, and a second tap meanwhile brings no second picture.
    await step('wait', async () => {
      const busy = () => page.locator('.busy').innerText();
      for (const [name, kind, meanwhile, want, message] of [
        ['a second tap and typing', 'png', async () => { await button(); await ed('ed.view.dispatch(ed.state.tr.insertText("!"))'); }, 'Here!<>'],
        ['an unreadable one', 'heic', () => {}, 'Here', /HEIC/],
        ['another document', 'png', async () => {
          await page.locator('.ribbon-tab-file').first().click();
          await page.locator('.ribbon-menu [data-cmd="newDocument"]').click();
          check(await until(async () => !(await busy()), 600), 'picture routes: waiting, another document: the notice goes with the old one');
        }, ''],
      ]) {
        await set([para(text('Here'))]);
        await page.evaluate((ms) => { window.__late = ms; }, want ? 900 : 3000);
        await clip({ [`image/${kind}`]: kind });
        await button();
        const said = await until(async () => (await busy()).includes('Inserting picture'), 800);
        await meanwhile();
        await is(`waiting, ${name}`, want, message);
        check(said && await until(async () => !(await busy()), 2500), `picture routes: waiting, ${name}: the status bar says so, then no longer (${said}, "${await busy()}")`);
        await page.waitForTimeout(want ? 700 : 2500);
        check(await shown() === want, `picture routes: waiting, ${name}: nothing comes after (${await shown()})`);
      }
      await page.evaluate(() => { delete window.__late; });
    });
    // The other ways in while the picture is read: it goes where it was meant for, whatever is
    // written, selected, locked or closed meanwhile, and the caret stays with the typing.
    await step('meanwhile', async () => {
      await page.evaluate(() => {
        const real = HTMLImageElement.prototype.decode;
        window.__undelay = () => { HTMLImageElement.prototype.decode = real; };
        HTMLImageElement.prototype.decode = function () { return new Promise((r) => setTimeout(r, 900)).then(() => real.call(this)); };
      });
      const look = (sel = BODY) => ed(`const o = []; ed.state.doc.descendants((n, p) => { if (n.type.name === 'image') o.push('<' + (n.attrs.alt || '') + '>'); else if (n.isText) o.push(n.text); else if (n.attrs.bulletImage) o.push('*'); }); return o.join('|') + ' @' + ed.state.selection.$from.parent.textContent;`, null, sel);
      const away = 'ed.view.dispatch(ed.state.tr.insertText("New ", 1)); ed.commands.focus("end")';
      const two = [para(text('Here'), image('old.png')), para(text('x'), image('other.png'), text('End'))];
      const replace = async () => {
        await ed('ed.chain().focus().setNodeSelection(5).run()');
        await tab('pictureFormat');
        await page.locator('[data-cmd="picture-replaceFile"]').setInputFiles(file('b.png'));
      };
      const bullet = async () => {
        await ed('ed.chain().focus().setTextSelection(3).run()');
        await tab('home');
        await page.locator('button[data-cmd="bulletsMenu"]').first().click();
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.bullet-menu button', { hasText: 'Picture…' }).click()]);
        await chooser.setFiles(file('b.png'));
      };
      const header = async () => {
        await page.locator('.hf-zone.hf-header').first().dblclick();
        await page.waitForSelector(ZONE);
        await ed('ed.chain().setContent("<p>Head</p>").focus("end").run()', null, ZONE);
        await fire('paste', ['b.png'], ZONE);
      };
      for (const [name, content, start, meanwhile, want, message, sel = BODY] of [
        ['Replace picture, another one selected', two, replace, 'ed.chain().setNodeSelection(9).run()', 'Here|<b.png>|x|<other.png>|End @xEnd'],
        ['Replace picture, typing elsewhere', two, replace, away, 'New Here|<b.png>|x|<other.png>|End @xEnd'],
        ['Replace picture, locked', two, replace, 'ed.setEditable(false)', 'Here|<old.png>|x|<other.png>|End @Here'],
        ['a picture bullet, typing elsewhere', [para(text('Here')), para(text('End'))], bullet, away, '*|New Here|End @End'],
        ['a picture bullet, locked', [para(text('Here'))], bullet, 'ed.setEditable(false)', 'Here @Here'],
        ['an open header', [para(text('Here'))], header, '', 'Head|<b.png> @Head', null, ZONE],
        ['a header closed', [para(text('Here'))], header, null, 'Here @Here', /header/],
      ]) {
        await set(content);
        await start();
        const notice = await until(async () => (await page.locator('.busy').innerText()).includes('Inserting picture'), 800);
        if (meanwhile) await ed(meanwhile);
        else if (meanwhile === null) await page.evaluate((s) => { document.querySelector(s).editor.commands.focus(); }, BODY).then(() => page.keyboard.press('Escape'));
        const gone = await until(async () => !(await page.locator('.busy').innerText()), 2500);
        await page.waitForTimeout(200);
        const got = [await look(sel), await said()];
        await ed('ed.setEditable(true)');
        check(got[0] === want && (message ? message.test(got[1]) : !got[1]) && notice && gone, `picture routes: meanwhile, ${name} (${got.join(' · ')}, notice ${notice}, gone ${gone})`);
        if (sel === ZONE) await page.keyboard.press('Escape');
      }
      await page.evaluate(() => window.__undelay());
    });
    await step('drop', async () => {
      await set([para(text('Here')), para(text('There'))]);
      await fire('drop', ['a.heic', 'b.png', 'd.png'], BODY, await spot(`${BODY} p`));
      await is('dropped files land where they were dropped, in order', '<b.png><d.png>Here|There', NAMED);
    });
    await step('insert', async () => {
      await tab('insert');
      const input = page.locator('input.file-input[accept="image/*"]');
      await set([para(text('Here'))]);
      await input.setInputFiles(file('a.heic'));
      await is('Insert ▸ Picture names the unreadable file', 'Here', NAMED);
      await set([para(text('Here'))]);
      await input.setInputFiles(file('c.tif'));
      await is('Insert ▸ Picture converts a TIFF', 'Here<c.tif>');
    });
    await step('replace', async () => {
      await set([para(text('Here'), image('old'))], 'ed.chain().focus().setNodeSelection(5).run()');
      await tab('pictureFormat');
      const input = page.locator('[data-cmd="picture-replaceFile"]');
      await input.waitFor({ state: 'attached' });
      await input.setInputFiles(file('a.heic'));
      await is('Replace picture names the unreadable file', 'Here<old>', NAMED);
      const look = () => ed('const p = ed.state.doc.nodeAt(5).attrs; return [p.wrap, p.width, p.rotation, ed.state.doc.nodeAt(5).marks.length].join();');
      for (const [alt, want] of [['A written description', 'A written description'], ['old.png', 'b.png']]) {
        const old = image(alt);
        await set([para(text('Here'), { ...old, attrs: { ...old.attrs, wrap: 'left', width: 60, rotation: 90 }, marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }] })], 'ed.chain().focus().setNodeSelection(5).run()');
        await tab('pictureFormat');
        await input.waitFor({ state: 'attached' });
        const had = await look();
        await page.evaluate(() => { window.__said = []; });
        await input.setInputFiles(file('b.png'));
        await until(async () => await ed('return ed.state.doc.nodeAt(5).attrs.height') === 30, 3000);
        await is(`Replace picture ${want === alt ? 'keeps a written description' : 'renames one named by its file'}`, `Here<${want}>`);
        check(await look() === had, `picture routes: Replace picture keeps wrap, width, turn and link (${had} → ${await look()})`);
      }
    });
    await step('bullet', async () => {
      await set([para(text('Here'))]);
      await tab('home');
      await page.locator('button[data-cmd="bulletsMenu"]').first().click();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.bullet-menu button', { hasText: 'Picture…' }).click()]);
      await chooser.setFiles(file('a.heic'));
      await is('a picture bullet names the unreadable file', 'Here', NAMED);
    });

    await step('frame', async () => {
      const PICK = 'ed.chain().focus().setNodeSelection(5).run()';
      for (const [how, run] of [['the paste event', () => fire('paste', ['b.png', 'd.png'])],
        ['the context menu', async () => { await clip({ 'image/png': 'png' }); check(await menu(`${BODY} .image-node`, 'Paste'), 'picture routes: a selected picture\'s menu has Paste'); }]]) {
        await set([para(text('Here'), image('old.png'), text('after'))], PICK);
        await run();
        await is(`${how} replaces a selected picture`, how === 'the paste event' ? 'Here<b.png><d.png>after' : 'Here<>after');
      }
      await set([para(text('Here'), image('old'), text('after'))], PICK);
      await clip({ 'text/html': '<b>bold</b>', 'text/plain': 'bold' });
      await menu(`${BODY} .image-node`, 'Paste without formatting');
      await is('text pasted from the menu replaces a selected picture', 'Herebold|after'.replace('|', ''));
      const box = { type: 'textBox', attrs: { width: 120, height: 40 }, content: [para(text('in'))] };
      await set([para(text('Here'), box, text('after'))], PICK);
      await clip({ 'image/png': 'png' });
      await button();
      await is('a picture replaces a selected text box', 'Here<>after');
      // Two frames picked together: both go, the words between them stay.
      await set([para(image('one'), text('between'), image('two'), text('after'))]);
      const nodes = page.locator(`${BODY} .image-node`);
      await nodes.nth(0).click();
      await nodes.nth(1).click({ modifiers: ['Shift'] });
      await clip({ 'image/png': 'png' });
      check(await menu(`${BODY} .image-node`, 'Paste'), 'picture routes: the menu of several frames has Paste');
      await is('a picture replaces several frames, not the text between them', '<>betweenafter');
    });

    await step('blocked', async () => {
      const coarse = (on) => page.evaluate((v) => {
        window.__media ??= window.matchMedia;
        window.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: v, addEventListener() {}, removeEventListener() {} } : window.__media.call(window, q));
      }, on);
      for (const [name, touch, error, want] of [['refused with a keyboard, the message names the key', false, 'NotAllowedError', /V/],
        ['refused on a touch device, it names no key', true, 'NotAllowedError', /^(?!.*(?:Ctrl|⌘|Shift)).*Insert . Picture/], ['another fault is not called a refusal', false, 'DataError', /could not be pasted/]]) {
        await set([para(text('Here'))]);
        await coarse(touch);
        await clip({}, error);
        await button();
        await is(name, 'Here', want);
      }
      await coarse(false);
    });

    await step('plain', async () => {
      await set([para(text('Here'))]);
      await clip({ 'image/png': 'png' });
      await button(true);
      await is('Paste without formatting inserts a picture alone', 'Here<>');
      await set([para(text('Here'))]);
      await clip({ 'image/png': 'png', 'text/html': '<b>words</b>', 'text/plain': 'words' });
      await button(true);
      await is('Paste without formatting prefers the text', 'Herewords');
      if (KEY === 'Meta') {
        await set([para(text('Here'))]);
        await clip({ 'image/png': 'png' });
        await page.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
        await page.keyboard.press('Meta+Shift+v');
        await is('its key does the same', 'Here<>');
      }
    });

    await step('places', async () => {
      const cell = (t) => ({ type: 'tableCell', content: [para(text(t))] });
      const inside = (word) => `ed.state.doc.descendants((n, p) => { if (n.isText && n.text === '${word}') ed.chain().focus().setTextSelection(p + n.nodeSize).run(); })`;
      const note = [para(text('Here'), { type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } }),
        { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' }, content: [text('Note')] }] }];
      for (const [name, content, word, want] of [
        ['a table cell', [{ type: 'table', content: [{ type: 'tableRow', content: [cell('A'), cell('B')] }] }, para(text('End'))], 'A', /^\|*A<b.png><d.png>\|+B\|+End$/],
        ['a text box', [para(text('Here'), { type: 'textBox', attrs: { width: 200, height: 90 }, content: [para(text('Box'))] })], 'Box', /Box<b.png><d.png>/],
        ['a footnote', note, 'Note', /^Here\|+Note<b.png><d.png>$/],
      ]) {
        await set(content, inside(word));
        await fire('paste', ['b.png', 'd.png']);
        await until(async () => want.test(await shown()), 3000);
        const got = await shown();
        check(want.test(got) && !await said(), `picture routes: two pictures into ${name} (${got})`);
      }
      await set([para(text('Here'))]);
      await tab('view');
      await page.locator('[data-cmd="splitView"]').first().click();
      const second = '.tiptap-host[data-split-pane] .tiptap';
      await page.waitForSelector(second);
      await page.locator(`${second} p`).first().click();
      await fire('paste', ['b.png', 'd.png'], second);
      await until(async () => (await shown()).includes('d.png'), 3000);
      await page.waitForTimeout(300);
      const kept = await page.evaluate((s) => document.querySelector(s) === document.activeElement, second);
      check(/<b.png><d.png>/.test(await shown()) && kept, `picture routes: two pictures into the second pane, which keeps the focus (${await shown()}, ${kept})`);
      await page.locator('[data-cmd="splitView"]').first().click();
      await page.waitForSelector(second, { state: 'detached' });
    });

    await step('recorded', async () => {
      await page.evaluate(() => localStorage.setItem('edentext-user-name', 'Ann'));
      await page.reload();
      await page.waitForSelector(BODY);
      await prepare();
      await tab('review');
      // The same picture put over itself is no change, so the first one is another.
      const first = image('first.png');
      first.attrs.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
      await set([para(text('Here'), first, text('after'))], 'ed.chain().focus().setNodeSelection(5).run()');
      await page.locator('[data-cmd="trackChanges"]').first().click();
      await ed('ed.chain().focus().setNodeSelection(5).run()');
      await fire('paste', ['b.png', 'd.png']);
      await until(async () => (await shown()).includes('d.png'), 3000);
      const marks = await ed('const o = []; ed.state.doc.descendants((n) => { if (n.isInline) o.push((n.attrs.alt || n.text) + ":" + n.marks.map((m) => m.type.name)); }); return o.join(" ");');
      check(['first.png:deletion', 'b.png:insertion', 'd.png:insertion', 'Here:', 'after:'].every((m) => marks.split(' ').includes(m)), `picture routes: while recording, the old picture is struck and both new ones are insertions (${marks})`);
      await page.locator('[data-cmd="trackChanges"]').first().click();
    });

    await step('zone', async () => {
      await set([para(text('Here'))]);
      await page.locator('.hf-zone.hf-header').first().dblclick();
      await page.waitForSelector(ZONE);
      await ed('ed.commands.setContent("<p>Head</p>")', null, ZONE);
      const taken = await fire('drop', ['a.heic', 'b.png'], ZONE, await spot(`${ZONE} p`));
      check(taken, 'picture routes: an open header takes a dropped picture');
      await is('a picture dropped into a header', '<b.png>Head', NAMED, ZONE);
      await ed('ed.chain().focus().setNodeSelection(1).run()', null, ZONE);
      await page.waitForFunction((s) => { const img = document.querySelector(`${s} .image-node img`); return img?.complete && img.naturalWidth; }, ZONE);
      const types = await page.evaluate(async (s) => {
        let got = null;
        Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async ([item]) => { got = item.types; } });
        document.querySelector(s).dispatchEvent(Object.defineProperty(new ClipboardEvent('copy', { bubbles: true, cancelable: true }), 'clipboardData', { value: new DataTransfer() }));
        delete navigator.clipboard.write;
        return got?.join() ?? '';
      }, ZONE);
      check(/image\/png/.test(types), `picture routes: a picture copied in a header is a bitmap on the clipboard too (${types})`);
      await page.keyboard.press('Escape');
    });

    await step('another document', async () => {
      await set([para(text('Here'))]);
      // Opened while the picture is still being read: it belongs to the document before.
      await page.evaluate((s) => {
        window.__fire(s, 'paste', ['b.png']);
        document.querySelector(s).editor.chain().setMeta('documentOpened', true).setContent('<p>Other</p>').run();
      }, BODY);
      await page.waitForTimeout(600);
      check(await shown() === 'Other', `picture routes: a picture still being read does not land in the document opened meanwhile (${await shown()})`);
      // Selected meanwhile: the picture replaces nothing the paste did not have selected.
      await set([para(text('Here'))]);
      await page.evaluate((s) => { window.__fire(s, 'paste', ['b.png']); document.querySelector(s).editor.commands.selectAll(); }, BODY);
      await is('text selected while the picture is read stays', 'Here<b.png>');
    });

    await step('watermark', async () => {
      await set([para(text('Here'))]);
      await tab('layout');
      await page.locator('[data-cmd="pageDecor"]').first().click();
      await page.locator('dialog[open] input[type="file"]').setInputFiles(file('a.heic'));
      await is('a picture watermark names the unreadable file', 'Here', NAMED);
      await page.keyboard.press('Escape');
    });
    await step('locked', async () => {
      await set([para(text('Here'))]);
      await page.evaluate((s) => { window.__fire(s, 'paste', ['a.heic', 'b.png']); document.querySelector(s).editor.setEditable(false); }, BODY);
      await page.waitForTimeout(700);
      const got = await shown();
      await page.evaluate((s) => document.querySelector(s).editor.setEditable(true), BODY);
      check(got === 'Here', `picture routes: locked while the picture is read, nothing comes in (${got})`);
    });
    for (const mode of ['readOnly', 'comments', 'forms']) await step(mode, async () => {
      await page.evaluate((m) => localStorage.setItem('edentext-edit-restriction', JSON.stringify({ mode: m })), mode);
      await page.reload();
      await page.waitForSelector(`${BODY} p`);
      await page.waitForTimeout(600); // the stored document is still settling
      await prepare();
      const before = await shown();
      await fire('paste', ['a.heic', 'b.png']);
      const taken = await fire('drop', ['a.heic', 'b.png'], BODY, await spot(`${BODY} p`));
      await page.waitForTimeout(700);
      const hint = await page.locator('[data-hint="reading"]').count();
      const got = [await shown(), await said(), taken, hint];
      check(got.join() === [before, '', true, 1].join(), `picture routes: restricted to ${mode}, a pasted and a dropped picture change nothing, and the status bar says why (${got.join(' · ')})`);
    });
    check(!errors.length, `picture routes: no page error (${errors.join(' | ')})`);
  } finally { await context.close(); }
}

// Keeping the history, in two tabs of a context of its own: nothing is stored before the
// switch, a new tab and a reload list it in order, and deleting reaches the storage at once.
async function keptInTabs(main, check, MOD, shot) {
  const context = await main.context().browser().newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  const errors = [];
  const openTab = async () => {
    const tab = await context.newPage();
    collectErrors(tab, errors);
    tab.setDefaultTimeout(8000);
    await answerUnsaved(tab);
    await tab.goto(new URL('/', main.url()).href);
    await tab.waitForSelector('.tiptap');
    return tab;
  };
  const showPane = async (tab) => {
    await tab.locator('.ribbon-tab', { hasText: 'Home' }).first().click();
    await tab.locator('button[data-cmd="clipboardHistory"]').click();
    await tab.locator('.clip-pane').waitFor();
  };
  const copy = async (tab, text) => {
    await tab.evaluate((text) => {
      const { editor } = document.querySelector('.tiptap');
      editor.chain().setMeta('addToHistory', false).setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }).focus().selectAll().run();
    }, text);
    await tab.waitForFunction(() => document.activeElement?.classList.contains('ProseMirror'));
    await tab.keyboard.press(`${MOD}+c`);
  };
  const listed = (tab) => tab.locator('.clip-pane .preview').allTextContents();
  // The texts stored, newest first; null without a database (asked for without making one).
  const stored = (tab) => tab.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === 'edentext-clipboard')) return null;
    return new Promise((done, fail) => {
      const open = indexedDB.open('edentext-clipboard');
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const all = open.result.transaction('items').objectStore('items').getAll();
        all.onsuccess = () => { open.result.close(); done(all.result.filter((c) => c.text).reverse().map((c) => c.text)); };
      };
    });
  });
  const eq = async (read, want, label) => {
    let got;
    await until(async () => JSON.stringify(got = await read()) === JSON.stringify(want), 4000);
    check(JSON.stringify(got) === JSON.stringify(want), `${label} (${JSON.stringify(got)})`);
  };
  try {
    const a = await openTab();
    await copy(a, 'One');
    await copy(a, 'Two');
    await showPane(a);
    const keep = (tab) => tab.locator('.clip-pane input[role="switch"]');
    const note = (tab) => tab.locator('.clip-pane .note').textContent();
    await eq(() => listed(a), ['Two', 'One'], 'clipboard kept: two copies listed');
    check(await stored(a) === null && !await keep(a).isChecked() && /never saved/.test(await note(a)), 'clipboard kept: off at first, nothing stored, and the note says so');
    await keep(a).focus();
    await a.keyboard.press('Space');
    await eq(() => stored(a), ['Two', 'One'], 'clipboard kept: switching on stores what is listed');
    check(/not encrypted/.test(await note(a)), 'clipboard kept: the note tells of the storage');
    if (shot) await a.locator('.clip-pane').screenshot({ path: shot.replace(/(\.\w+)$/, '-kept$1') });
    const b = await openTab();
    await showPane(b);
    await eq(() => listed(b), ['Two', 'One'], 'clipboard kept: a new tab lists them in order');
    await copy(b, 'Three');
    await eq(() => listed(a), ['Three', 'Two', 'One'], 'clipboard kept: a copy in one tab reaches the other');
    await a.locator('.clip-pane [data-clip="delete"]').nth(1).click();
    await eq(() => listed(b), ['Three', 'One'], 'clipboard kept: a deleted item goes in both tabs');
    await b.reload();
    await b.waitForSelector('.tiptap');
    if (!await b.locator('.clip-pane').count()) await showPane(b);
    await eq(() => listed(b), ['Three', 'One'], 'clipboard kept: a reload brings back what is left, in order');
    await b.locator('.clip-pane button.item').last().click();
    await eq(() => b.evaluate(() => document.querySelector('.tiptap').editor.state.doc.textContent.includes('One')), true, 'clipboard kept: a stored item pastes');
    // The same switch in Settings, off: gone from the storage, still listed in the tab.
    await b.locator('.clip-pane .close').click();
    await a.locator('.qa-btn[title="Settings"]').click();
    const settings = a.locator('dialog[open]');
    await settings.getByRole('button', { name: 'Storage' }).or(settings.getByRole('tab', { name: 'Storage' })).first().click();
    const row = settings.locator('[data-setting="keepClips"] input');
    check(await row.isChecked(), 'clipboard kept: Settings shows the switch on');
    await row.click();
    await eq(() => stored(a), [], 'clipboard kept: switching off deletes what is stored');
    await a.keyboard.press('Escape');
    check(!await keep(a).isChecked() && (await listed(a)).length === 2, 'clipboard kept: the tab goes on listing its items');
    await copy(b, 'Four');
    await showPane(b);
    await eq(() => listed(b), ['Four', 'Three', 'One'], 'clipboard kept: the other tab goes on in memory');
    check((await stored(b)).length === 0 && !await keep(b).isChecked(), 'clipboard kept: and stores nothing any more');
    check(!errors.length, `clipboard kept: no page error (${errors.join(' | ')})`);
  } finally { await context.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = +(process.env.DOM_PORT ?? 4185);
  const { check, failures } = checker();
  const server = await previewServer(PORT);
  const { browser, page, pageErrors } = await openApp(PORT);
  try {
    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForSelector('.tiptap');
    await picturePaste(page, check);
    await pictureRoutes(page, check);
    await copyWithoutApi(page, check);
    check(!pageErrors.length, `no uncaught page errors${pageErrors.length ? `: ${pageErrors.join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
