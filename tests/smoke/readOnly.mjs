// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An embedding host's `readOnly`: every way to change the document is tried on one holding a
// bit of everything, and what the host exports must stay the same, `dirty` false and no
// `saveRequest` sent. The same tries on the unlocked document must change it.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { ROOT, MOD, collectErrors, extractLayout, settle as settled } from '../browser.mjs';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
const t = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const cell = (text) => ({ type: 'tableCell', content: [p(t(text))] });
const control = (attrs) => ({ type: 'contentControl', attrs });
const insertion = { type: 'insertion', attrs: { id: 'i1', author: 'Ann', date: '2026-01-02T10:00:00Z' } };
const deletion = { type: 'deletion', attrs: { id: 'd1', author: 'Ann', date: '2026-01-02T10:00:00Z' } };
const comment = { type: 'comment', attrs: { id: 'c1', author: 'Ann', date: '2026-01-02T10:00:00Z', text: 'A remark' } };
const DOC = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 1 }, content: [t('Heading one')] },
  p(t('Plain text to change, mispeled, with '), t('added', insertion), t(' and '), t('removed', deletion), t(' words, '), t('a remark', comment), t(' and '),
    t('a link', { type: 'link', attrs: { href: 'https://example.org/' } }), t('.')),
  p(t('Form: '), control({ kind: 'checkbox', checked: false }), t(' '), control({ kind: 'text', text: 'typed' }), t(' '),
    control({ kind: 'dropdown', items: [{ display: 'Red', value: 'r' }, { display: 'Blue', value: 'b' }], text: 'Red' }), t(' end')),
  { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Item one'))] }, { type: 'listItem', content: [p(t('Item two'))] }] },
  { type: 'table', content: [{ type: 'tableRow', content: [cell('A1'), cell('B1')] }, { type: 'tableRow', content: [cell('A2'), cell('B2')] }] },
  { type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 120, height: 120 } }] },
  { type: 'heading', attrs: { level: 2 }, content: [t('Heading two')] },
  p(t('Last paragraph.'), { type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } }),
  { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' }, content: [t('Note text')] }] },
] };

// What has its place measured rather than flowed: tabs, justified lines, a table over a page end, notes, frames.
const tabbed = (tabStops, ...content) => ({ type: 'paragraph', attrs: { tabStops }, content });
const just = (...content) => ({ type: 'paragraph', attrs: { textAlign: 'justify' }, content });
const PLACED = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 1 }, content: [t('Placed')] },
  tabbed('17r', t('Our reference AB 12\t27 December 2026')),
  tabbed('8c;12d;17r', t('one\tcentred\t1234.56\tright')),
  tabbed('17r.', t('Form\t'), control({ kind: 'text', text: 'a value of words' })),
  just(t('A justified line before a break'), { type: 'hardBreak' }, t('and what follows it.')),
  just(t('Justified text fills its lines from margin to margin, some with their spaces shrunk. '.repeat(9))),
  { type: 'orderedList', content: ['First', 'Second'].map((x) => ({ type: 'listItem', content: [tabbed('10r', t(`${x}\titem`))] })) },
  p(t('Beside a box '), { type: 'textBox', attrs: { width: 200, height: 60, wrap: 'right' }, content: [tabbed('4r', t('in\tbox'))] }, t('text runs on. '.repeat(20))),
  p({ type: 'image', attrs: { src: PNG, width: 120, height: 120 } }, t(' a picture'), { type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } }),
  { type: 'table', content: Array.from({ length: 30 }, (_, i) => ({ type: 'tableRow', content: [cell(`Row ${i + 1}`),
    { type: 'tableCell', content: [tabbed('5r', t(`left\t${i * 111}`))] }] })) },
  just(t('The text after the table goes on for a while. '.repeat(12))),
  { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' }, content: [t('A note of its own')] }] },
] };
const zoneDoc = (name) => ({ type: 'doc', content: [tabbed('8.5c;17r', t(`${name}\tmiddle\tpage `), { type: 'pageNumber' })] });

// What an exported file says, without the moments and the statistics it was written with.
const parts = (bytes) => Object.fromEntries(Object.entries(unzipSync(bytes)).filter(([n]) => /\.(xml|rels)$/.test(n) && !/^(meta|docProps\/(core|app))\.xml$/.test(n))
  .map(([n, b]) => [n, strFromU8(b).replace(/rId[a-z0-9_-]{12,}/g, 'rId')])); // a link's id is drawn anew
const differing = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((n) => a[n] !== b[n]);

const hostPage = (port, options) => `<!doctype html><div id="c" style="height:880px"></div>
  <script type="module">
    import { EdenTextFrame } from '/embed.js';
    window.events = [];
    window.ed = new EdenTextFrame(document.getElementById('c'), { url: 'http://localhost:${port}/', loading: 'eager', user: 'Host', locale: 'en', ruler: true, ...${JSON.stringify(options)} });
    for (const type of ['dirty', 'saveRequest', 'warning', 'template']) ed.on(type, (m) => events.push(type === 'dirty' ? 'dirty ' + m.dirty : type));
    ed.ready.then(() => { window.isReady = true; });
    window.file = async (format) => btoa(Array.from(new Uint8Array(await (await ed.export(format)).arrayBuffer()), (b) => String.fromCharCode(b)).join(''));
    window.open_ = async (b64, name) => ed.load(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), name);
  </script>`;

export async function checkReadOnly(browser, { port, check, pageErrors, log = () => {} }) {
  const server = createServer((req, res) => {
    const body = { '/embed.js': () => readFileSync(join(ROOT, 'public/embed.js')), '/': () => hostPage(port, {}),
      '/locked': () => hostPage(port, { readOnly: true, templates: { builtIn: true } }) }[req.url];
    if (!body) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': req.url.endsWith('.js') ? 'text/javascript' : 'text/html' }).end(body());
  }).listen(port + 2, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
  await context.route('**/embed.config.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ origins: [`http://127.0.0.1:${port + 2}`] }) }));
  // Links and the About page open tabs of their own; nothing here waits for them.
  await context.route(/^https:\/\/(example\.org|edentext\.app)/, (r) => r.fulfill({ contentType: 'text/html', body: '' }));
  const page = await context.newPage();
  // The clipboard is refused to a frame without permission; copying is not what is tried here.
  const errors = [];
  collectErrors(page, errors, '[embed readOnly] ');
  page.on('dialog', (d) => d.accept('x').catch(() => {}));
  page.on('filechooser', () => {});
  await page.addInitScript(() => { window.print = () => {}; });
  const open = async (path) => {
    await page.goto(`http://127.0.0.1:${port + 2}${path}`);
    await page.waitForFunction(() => window.isReady, null, { timeout: 60_000 });
    const frame = page.frames().find((f) => f.url().includes('embed=1'));
    await frame.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 20_000 });
    return frame;
  };
  const read = async (format) => parts(Buffer.from(await page.evaluate((f) => window.file(f), format), 'base64'));
  const quiet = () => page.evaluate(() => events.filter((e) => e !== 'dirty false' && e !== 'warning').join());

  // Opened locked, a document stands where it does opened for editing, and still does unlocked.
  const layouts = async () => {
    let frame = await open('/');
    await frame.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc, { emitUpdate: true }), PLACED);
    await settle(frame);
    for (const zone of ['header', 'footer']) {
      await frame.locator(`.hf-zone.hf-${zone}`).first().dispatchEvent('dblclick');
      await frame.waitForSelector('.hf-active .tiptap', { timeout: 5_000 });
      await frame.evaluate((doc) => document.querySelector('.hf-active .tiptap').editor.commands.setContent(doc, { emitUpdate: true }), zoneDoc(zone));
      await page.keyboard.press('Escape');
      await settle(frame);
    }
    const files = [['odt', await page.evaluate(() => window.file('odt'))], ['docx', await page.evaluate(() => window.file('docx'))]];
    const shown = async (f) => { await settled(f, true, 30_000, 1000); return f.evaluate(extractLayout); };
    const drift = (a, b) => {
      const flat = (l) => [...l.pages.flatMap((q, i) => q.words.map((w) => ({ ...w, page: i }))), ...l.images.map((i) => ({ ...i, text: 'picture' }))];
      const [x, y] = [flat(a), flat(b)];
      const moved = x.filter((w, i) => w.text !== y[i]?.text || w.page !== y[i].page || Math.hypot(w.x - y[i].x, w.y - y[i].y) > 0.27);
      return a.pages.length === b.pages.length && x.length === y.length && !moved.length ? '' : `${a.pages.length}/${b.pages.length} pages, ${x.length}/${y.length} words, off: ${moved.slice(0, 6).map((w) => w.text)} (${moved.length})`;
    };
    const free = [];
    for (const [name, file] of files) {
      await page.evaluate(([b, n]) => window.open_(b, n), [file, `placed.${name}`]);
      free.push(await shown(frame));
    }
    const words = free[0].pages.map((q) => q.words.map((w) => w.text).join(' ')), all = words.join(' ');
    check(words.length > 1 && words.every((w) => /header middle page \d/.test(w) && /footer middle page \d/.test(w)) && /note of its own/.test(all) && /in box/.test(all) && free[0].images.length === 1 && /Row 1 /.test(words[0]) && /Row 30 /.test(words.at(-1)),
      `embed readOnly: the document compared holds pages with tabs in both zones, a table over a page end, a note, a box and a picture (${words.length} pages, ${free[0].images.length} pictures)`);
    frame = await open('/locked');
    for (const [i, [name, file]] of files.entries()) {
      await page.evaluate(([b, n]) => window.open_(b, n), [file, `placed.${name}`]);
      const locked = drift(free[i], await shown(frame));
      await page.evaluate(() => ed.configure({ readOnly: false }));
      const unlocked = drift(free[i], await shown(frame));
      await page.evaluate(() => ed.configure({ readOnly: true }));
      const again = drift(free[i], await shown(frame));
      check(!locked && !unlocked && !again, `embed readOnly: ${name} loaded locked, unlocked and locked again stands as in the editor, each word within 1px (${[locked, unlocked, again].map((d) => d || 'same').join('; ')})`);
    }
  };

  try {
    await layouts();
    // The document is made in the unlocked editor, its header typed, and taken as a file.
    let frame = await open('/');
    await frame.evaluate((doc) => document.querySelector('.tiptap').editor.commands.setContent(doc, { emitUpdate: true }), DOC);
    await settle(frame);
    await typeHeader(page, frame, 'Header text');
    const odt = await page.evaluate(() => window.file('odt'));
    const docx = await page.evaluate(() => window.file('docx'));
    await page.evaluate((b) => window.open_(b, 'all.odt'), odt);
    const plain = { odt: await read('odt'), docx: await read('docx') };
    check(/Header text/.test(plain.odt['styles.xml']) && /A remark/.test(plain.odt['content.xml']) && /Note text/.test(plain.odt['content.xml']), 'embed readOnly: the file tried on holds the header, the comment and the footnote');

    frame = await open('/locked');
    await page.evaluate((b) => window.open_(b, 'all.odt'), odt);
    await settle(frame);
    const same = async (what) => {
      await frame.waitForTimeout(700); // past the page setup's own undo step (stateHistory.ts)
      const odtNow = differing(plain.odt, await read('odt'));
      const events = await quiet();
      check(!odtNow.length && !events, `embed readOnly: ${what} changes nothing (${[...odtNow, events].join(' ') || 'same file, no dirty, no saveRequest'})`);
      return !odtNow.length;
    };
    await same('opening a file, exported as in the unlocked editor,');
    const docxNow = differing(plain.docx, await read('docx'));
    check(!docxNow.length, `embed readOnly: the DOCX export is the unlocked editor's too (${docxNow})`);
    const chrome = await frame.evaluate(() => [document.querySelector('.view-only')?.textContent.trim(), !!document.querySelector('.ribbon-strip.strip-only'),
      document.querySelector('.tiptap').isContentEditable, localStorage.getItem('embed:edentext-ribbon-collapsed') === 'true'].join());
    check(chrome === 'Read only,true,false,false', `embed readOnly: the status bar says so and the ribbon is folded, unstored (${chrome})`);

    await keys(page, frame);
    await same('typing, deleting, pasting, dropping, saving and undoing');
    await shortcuts(frame);
    await same('every key with Ctrl, Alt and Shift');
    const ran = await commands(frame);
    await same(`every editor command (${ran}) on text, everything, a picture, a cell and a form control`);
    await mouse(page, frame);
    await same('form controls, a footnote, picture and table handles, the rulers, the header and dragging text');
    await same(`the context menus (${await contextMenus(page, frame)} entries left)`);
    // What reading needs stays.
    await frame.evaluate(() => document.querySelector('.tiptap').editor.commands.setTextSelection({ from: 2, to: 9 }));
    const zoomed = await frame.evaluate(() => document.querySelector('.zoom-slider').value);
    await frame.click('.zoom-controls .zoom-btn');
    const kept = await frame.evaluate((z) => [document.querySelector('.tiptap').editor.state.selection.empty, document.querySelector('.zoom-slider').value !== z].join(), zoomed);
    check(kept === 'false,true', `embed readOnly: text is selected and the page zoomed (${kept})`);
    await frame.click('.tiptap h1');
    await page.keyboard.press(`${MOD}+f`);
    await page.keyboard.type('paragraph');
    const found = await frame.waitForFunction(() => /^\s*1\s*\/\s*1/.test(document.querySelector('.fb-count')?.textContent ?? ''), null, { timeout: 5_000 }).then(() => true, () => false);
    check(found, 'embed readOnly: Find finds');
    await page.keyboard.press('Escape');

    await frame.click('.rb-collapse');
    const pressed = await crawl(page, frame, log);
    await same(`every control left enabled in the ribbon, its menus and dialogs, the panes and the status bar (${pressed})`);

    // Another file, and both directions while it is open. The crawl left views and panes switched.
    await frame.evaluate(() => localStorage.clear());
    frame = await open('/locked');
    check(await page.evaluate((b) => window.open_(b, 'all.docx'), docx) && !await quiet(), 'embed readOnly: the host loads another file, which is unchanged');
    await page.evaluate(() => ed.configure({ readOnly: false }));
    const freed = await frame.evaluate(() => [!!document.querySelector('.view-only'), !!document.querySelector('.ribbon-strip.strip-only'), document.querySelector('.tiptap').isContentEditable].join());
    check(freed === 'false,false,true', `embed readOnly: switched off, the ribbon opens and the text is editable (${freed})`);
    await keys(page, frame);
    await page.waitForFunction(() => events.includes('dirty true') && events.includes('saveRequest'), null, { timeout: 5_000 }).catch(() => {});
    const edited = differing(plain.docx, await read('docx'));
    const told = await quiet();
    check(edited.includes('word/document.xml') && /dirty true/.test(told) && /saveRequest/.test(told), `embed readOnly: the same keys then edit and save (${edited}; ${told})`);

    // Locked in the middle of a header: what was typed stays as an unsaved change, nothing comes after.
    await page.evaluate(() => ed.markSaved());
    await typeHeader(page, frame, ' LATE', false);
    await page.evaluate(() => ed.configure({ readOnly: true }));
    await frame.waitForTimeout(700);
    const before = await read('odt');
    await keys(page, frame);
    await shortcuts(frame);
    await frame.waitForTimeout(700);
    const after = differing(before, await read('odt'));
    const last = await page.evaluate(() => events.filter((e) => e.startsWith('dirty')).at(-1));
    check(/LATE/.test(before['styles.xml']) && !after.length && last === 'dirty true', `embed readOnly: switched on, a header being typed is kept and still unsaved, and nothing follows (${after}; ${last})`);
    // A closed header follows the host's next document too: the same file, its header reworded.
    const files = unzipSync(new Uint8Array(Buffer.from(docx, 'base64')));
    for (const n of Object.keys(files)) if (/header\d*\.xml$/.test(n)) files[n] = strToU8(strFromU8(files[n]).replace('Header text', 'LATER text'));
    await page.evaluate((b) => window.open_(b, 'all.docx'), docx);
    await page.evaluate(() => ed.configure({ readOnly: true }));
    await settle(frame);
    await page.evaluate((b) => window.open_(b, 'later.docx'), Buffer.from(zipSync(files)).toString('base64'));
    await settle(frame);
    check(await frame.evaluate(() => document.querySelector('.paper').textContent.includes('LATER')), 'embed readOnly: the next file shows its own header');
    await page.evaluate(() => ed.configure({ readOnly: false }));

    await page.evaluate(() => ed.newDocument('new.odt'));
    check(await frame.evaluate(() => document.querySelector('.tiptap').textContent.trim() === ''), 'embed readOnly: the host starts an empty document');
  } finally {
    pageErrors.push(...errors.filter((e) => !/NotAllowedError|clipboard/i.test(String(e))));
    await context.close();
    server.close();
  }
}

const settle = (frame) => frame.waitForTimeout(1200);

async function typeHeader(page, frame, text, leave = true) {
  const box = await (await frame.$('.tiptap')).boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + 40);
  await frame.waitForSelector('.tiptap[contenteditable="true"]:focus', { timeout: 5_000 });
  await frame.waitForTimeout(400);
  await page.keyboard.type(text);
  if (!leave) return;
  await page.keyboard.press('Escape');
  await settle(frame);
}

async function keys(page, frame) {
  await frame.click('.tiptap p');
  await page.keyboard.type('typed ');
  for (const k of ['Enter', 'Backspace', 'Delete', 'Tab', `${MOD}+b`, `${MOD}+Enter`, `${MOD}+z`, `${MOD}+y`]) await page.keyboard.press(k);
  await frame.evaluate((png) => {
    const dom = document.querySelector('.tiptap');
    const data = () => { const d = new DataTransfer(); d.setData('text/plain', 'pasted'); d.setData('text/html', '<p><b>pasted</b></p>'); return d; };
    dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data(), bubbles: true, cancelable: true }));
    dom.dispatchEvent(new ClipboardEvent('cut', { clipboardData: data(), bubbles: true, cancelable: true }));
    const r = dom.querySelector('p').getBoundingClientRect();
    const files = new DataTransfer();
    files.items.add(new File(['new text'], 'other.txt', { type: 'text/plain' }));
    const pictures = new DataTransfer();
    pictures.items.add(new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], 'photo.png', { type: 'image/png' }));
    dom.dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: pictures }));
    for (const dataTransfer of [data(), files, pictures]) for (const target of [dom, document.body]) for (const type of ['dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true, clientX: r.x + 20, clientY: r.y + 5 }));
    }
    dom.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'x', bubbles: true, cancelable: true }));
  }, PNG.split(',')[1]);
  await page.keyboard.type('more');
  await page.keyboard.press(`${MOD}+s`);
  await frame.waitForTimeout(400);
}

// Every key with every modifier, on the text and on the chrome; synthetic, so that none reaches the browser.
const shortcuts = (frame) => frame.evaluate(async () => {
  const names = [...'abcdefghijklmnopqrstuvwxyz0123456789', ...',.-=+<>[]/\\;', 'Enter', 'Tab', 'Delete', 'Backspace', 'ArrowUp', 'ArrowDown', 'Insert',
    ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)];
  const code = (k) => (/^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : /^\d$/.test(k) ? `Digit${k}` : k);
  const mac = /Mac/.test(navigator.platform);
  for (const target of [document.querySelector('.tiptap'), document.body]) for (const key of names) {
    for (const [mod, alt, shift] of [[0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1], [1, 0, 0], [1, 0, 1], [1, 1, 0], [1, 1, 1]]) {
      if (mod && !alt && /^[pw]$/.test(key)) continue; // print
      target.dispatchEvent(new KeyboardEvent('keydown', { key: shift && key.length === 1 ? key.toUpperCase() : key, code: code(key),
        keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0, [mac ? 'metaKey' : 'ctrlKey']: !!mod, altKey: !!alt, shiftKey: !!shift, bubbles: true, cancelable: true }));
      const dialog = document.querySelector('dialog[open]');
      if (dialog) {
        await new Promise((r) => setTimeout(r, 30));
        dialog.querySelector('form, button.primary, button:last-of-type')?.dispatchEvent(new Event('submit', { cancelable: true }));
        for (const d of document.querySelectorAll('dialog[open]')) d.close();
      }
    }
  }
  await new Promise((r) => setTimeout(r, 300));
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  document.querySelector('.tiptap').editor.commands.setTextSelection(3);
});

// Every command the editor has, without arguments and with common ones, on five selections.
const commands = (frame) => frame.evaluate(async () => {
  const { editor } = document.querySelector('.tiptap');
  const at = (type) => { let pos = null; editor.state.doc.descendants((n, i) => { if (pos === null && n.type.name === type) pos = i; }); return pos; };
  const places = [() => editor.commands.setTextSelection({ from: 14, to: 22 }), () => editor.commands.selectAll(),
    () => editor.commands.setNodeSelection(at('image')), () => editor.commands.setTextSelection(at('tableCell') + 2), () => editor.commands.setNodeSelection(at('contentControl'))];
  const names = Object.keys(editor.commands);
  for (const place of places) for (const name of names) for (const args of [[], ['x'], [1], [{}], [true]]) {
    try { place(); editor.commands[name](...args); } catch { /* not its kind of argument */ }
  }
  await new Promise((r) => setTimeout(r, 500));
  editor.commands.setTextSelection(3);
  return names.length;
});

async function mouse(page, frame) {
  const box = async (sel, i = 0) => { const el = (await frame.$$(sel))[i]; await el?.scrollIntoViewIfNeeded().catch(() => {}); return el?.boundingBox(); };
  for (let i = 0; i < await frame.locator('.pm-content-control').count(); i++) {
    const b = await box('.pm-content-control', i);
    if (!b) continue;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    await page.keyboard.press('Space');
    await page.keyboard.type('zz');
    for (const item of await frame.$$('[role="option"], [role="menuitem"]')) await item.click({ timeout: 500 }).catch(() => {});
    await page.keyboard.press('Escape');
  }
  const note = await frame.locator('.tiptap').getByText('Note text').first().boundingBox();
  await page.mouse.click(note.x + 20, note.y + note.height / 2);
  await page.keyboard.type('in the note');
  const drag = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
    await page.mouse.move(x + dx, y + dy, { steps: 3 });
    await page.mouse.up();
  };
  const image = await box('.tiptap img');
  if (image) {
    await page.mouse.click(image.x + 20, image.y + 20);
    await drag(image.x + image.width - 1, image.y + image.height - 1, 60, 60);
    await drag(image.x + 20, image.y + 20, 80, -60);
  }
  const td = await box('.tiptap td');
  if (td) {
    await drag(td.x + td.width, td.y + 5, 60, 0);
    await drag(td.x + 20, td.y + td.height, 0, 40);
  }
  for (const sel of ['.ruler', '.vruler']) {
    const r = await box(sel);
    if (!r) continue;
    for (let i = 1; i < 12; i++) {
      const [x, y] = sel === '.ruler' ? [r.x + (r.width * i) / 12, r.y + r.height - 4] : [r.x + r.width / 2, r.y + (Math.min(r.height, 700) * i) / 12];
      await drag(x, y, sel === '.ruler' ? 25 : 0, sel === '.ruler' ? 0 : 25);
      await page.mouse.dblclick(x, y);
    }
  }
  await page.keyboard.press('Escape');
  await frame.evaluate(() => { document.querySelector('.editor').scrollTop = 0; for (const d of document.querySelectorAll('dialog[open]')) d.close(); });
  const text = await box('.tiptap');
  await page.mouse.dblclick(text.x + text.width / 2, text.y + 40);
  await page.keyboard.type('in the header');
  await page.keyboard.press('Escape');
  await frame.locator('.tiptap h1').first().dblclick();
  const h = await box('.tiptap h1');
  await drag(h.x + 20, h.y + h.height / 2, 60, 80);
}

async function contextMenus(page, frame) {
  let n = 0;
  for (const sel of ['.tiptap h1', '.tiptap p', '.tiptap li p', '.tiptap td p', '.tiptap img', '.tiptap a', '.tiptap [data-comment-id], .tiptap .comment', '.pm-content-control']) {
    for (let i = 0; i < 60; i++) {
      const el = await frame.$(sel);
      if (!el) break;
      await el.click({ button: 'right', timeout: 2_000 }).catch(() => {});
      const items = await frame.$$('.cm-item:not([disabled]):not([aria-disabled="true"])');
      if (i >= items.length) break;
      n++;
      await items[i].click({ timeout: 1_000 }).catch(() => {});
      await frame.evaluate(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); });
      await page.keyboard.press('Escape');
    }
    await page.keyboard.press('Escape');
  }
  return n;
}

// Presses what is enabled: each control of each ribbon tab and of the panes and bars, then what that
// opened, with its fields changed first. Left out: what leaves the page, prints or writes a file, and the UI language.
async function crawl(page, frame, log) {
  const pressed = await frame.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const editor = document.querySelector('.tiptap').editor;
    const skip = '[data-cmd="print"], [data-cmd="printPreview"], [data-cmd="export"], [data-cmd="about"], input[type="file"], [title="Language"], a[href], .zoom-controls *, .powered-by, .rb-collapse, .rb-collapse-up';
    const alive = (el) => el.isConnected && !el.matches(':disabled') && el.getAttribute('aria-disabled') !== 'true' && el.checkVisibility() && !el.matches(skip) && !el.closest('.tiptap');
    const controls = (root) => [...root.querySelectorAll('button, input, select, textarea, [role="menuitem"], [role="option"]')].filter(alive);
    const name = (el) => `${el.dataset.cmd ?? el.title ?? ''}|${el.className}|${el.textContent.trim().slice(0, 20)}`;
    const poke = (el) => {
      if (el instanceof HTMLSelectElement) { el.selectedIndex = (el.selectedIndex + 1) % el.options.length; el.dispatchEvent(new Event('change', { bubbles: true })); }
      else if (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(el.type) && !el.readOnly) {
        el.focus(); el.value = el.type === 'number' ? String(+el.value + 1) : `${el.value}7`;
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
        if (!el.closest('dialog')) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        el.blur();
      } else if (el instanceof HTMLTextAreaElement) { el.value += '7'; el.dispatchEvent(new Event('input', { bubbles: true })); }
      else { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); el.click(); }
    };
    const shut = async () => {
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await wait(10);
    };
    const done = [];
    // `again` presses the control anew before each thing it opened.
    const press = async (el, depth, again) => {
      const before = new Set(controls(document));
      const label = name(el);
      poke(el);
      await wait(25);
      done.push(label);
      if (depth >= 3) return;
      const opened = controls(document).filter((c) => !before.has(c)).slice(0, 60);
      const dialog = document.querySelector('dialog[open]');
      if (dialog) {
        const own = controls(dialog);
        for (const c of own.filter((c) => c.tagName !== 'BUTTON')) poke(c);
        await wait(10);
        for (const b of controls(dialog).filter((c) => c.tagName === 'BUTTON')) { 
          if (!b.isConnected || !dialog.open) { await shut(); await again(); await wait(25); }
          const now = b.isConnected && dialog.open ? b : controls(document.querySelector('dialog[open]') ?? dialog).find((x) => name(x) === name(b));
          if (now && document.querySelector('dialog[open]')) { poke(now); done.push(name(now)); await wait(10); }
        }
        return;
      }
      for (const c of opened) {
        if (!c.isConnected) { await shut(); await again(); await wait(25); }
        const now = c.isConnected ? c : controls(document).find((x) => !before.has(x) && name(x) === name(c));
        if (now && alive(now)) await press(now, depth + 1, again);
      }
    };
    const tabs = [...document.querySelectorAll('.ribbon-strip [role="tab"]')].map((e) => e.id);
    const places = [() => editor.commands.setTextSelection({ from: 14, to: 22 })];
    for (const id of tabs) for (const place of places) {
      place();
      document.getElementById(id)?.click();
      await wait(60);
      const band = () => controls(document.querySelector('main'));
      const names = band().map(name).filter((n, i, all) => all.indexOf(n) === i);
      for (const n of names) {
        const find = () => band().find((c) => name(c) === n);
        const el = find();
        if (!el || el.getAttribute('role') === 'tab') continue;
        await press(el, 0, async () => { const e = find(); if (e) poke(e); });
        await shut();
        if (!document.getElementById(id)) break;
        if (document.getElementById(id).getAttribute('aria-selected') !== 'true') { document.getElementById(id).click(); await wait(40); }
      }
    }
    await wait(300);
    await shut();
    return done;
  });
  log(pressed.join('\n'));
  await page.keyboard.press('Escape');
  return pressed.length;
}
