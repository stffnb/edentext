// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Endnotes, below the text (noteSettings.ts `runOn`) or on a page of their own: the vector PDF's
// pages hold what the editor's do.
// In the views without pages every note stands below the text (docs/architecture/views.md).
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/endnotes.mjs [part of a name]`.
import { pathToFileURL } from 'node:url';
import { checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';
import { pdfPages } from '../smoke/pdfPages.mjs';
import { vectorHtml } from './rasterPdf.mjs';

export const HOST = '.tiptap-host .tiptap';
let n = 0;
const words = (count) => Array.from({ length: count }, () => `k${++n}k${'aeimlowt'.slice(0, (n * 7) % 9)}`).join(' ');
// Paragraphs of `length` words, each `every`th with a note of that kind, `long` words in it.
// The words are counted anew, so a case holds the same text alone as after the others.
export function doc(count, length, { end = 0, foot = 0, long = 20, attrs = {} }) {
  n = 0;
  const notes = [], content = Array.from({ length: count }, (_, i) => {
    const refs = [['endnote', end], ['footnote', foot]].filter(([, every]) => every && i % every === every - 1).map(([kind]) => {
      const id = `${kind}${i}`;
      notes.push({ type: 'note', attrs: { id, kind }, content: [{ type: 'text', text: words(long) }] });
      return { type: 'noteRef', attrs: { id, kind } };
    });
    return { type: 'paragraph', attrs, content: [{ type: 'text', text: words(length) }, ...refs, { type: 'text', text: ' x' }] };
  });
  return { type: 'doc', content: [...content, { type: 'noteSection', content: notes }] };
}
const kind = { numFormat: '1', startAt: 1, restart: 'document', position: 'page', prefix: '', suffix: '' };
export const settings = (runOn, position = 'page') => ({ footnote: { ...kind, position }, endnote: { ...kind, numFormat: 'i', ...(runOn ? { runOn: true } : {}) } });

// Every word `pick` takes becomes a Hebrew one.
const HEBREW = ['שלום', 'עולם', 'ספר', 'בית', 'ילד', 'מים', 'שמש', 'ארץ'];
export function mixed(body, pick, word = (i) => HEBREW[i % 8]) {
  let i = 0;
  const walk = (node) => {
    if (node.text) node.text = node.text.split(' ').map((w) => (/^k\d/.test(w) && pick(++i) ? word(i) : w)).join(' ');
    node.content?.forEach(walk);
  };
  walk(body);
  return body;
}
// Its paragraphs hold a line as wide as the text, to a 64th of a px.
const full = () => {
  const body = mixed(doc(5, 430, {}), (i) => i % 8 === 0);
  body.content[4].content.push({ type: 'noteRef', attrs: { id: 'e', kind: 'endnote' } });
  body.content[5].content.push({ type: 'note', attrs: { id: 'e', kind: 'endnote' }, content: [{ type: 'text', text: 'Short' }] });
  return body;
};

const margins = (left, right) => ({ top: 2, bottom: 2, left, right, mirrored: true });
const MIRRORED = { 'edentext-page-margins': JSON.stringify(margins(4, 1.5)) };
// Its last paragraphs are a section of their own.
const lastSection = () => {
  const body = doc(8, 150, { end: 1, long: 220 });
  body.content[5].attrs = { breakBefore: 'page', sectionBreak: true };
  return body;
};
const bare = settings(true);
Object.assign(bare.endnote, { bareSeparator: true, bareContinuation: true });

export const DOCS = {
  'a short list below the text': [settings(true), () => doc(6, 60, { end: 2 })],
  'a list over several pages': [settings(true), () => doc(8, 60, { end: 1, long: 330 })],
  'a list of short notes over several pages': [settings(true), () => doc(130, 4, { end: 1, long: 9 })],
  'a list below the text, footnotes on its page': [settings(true), () => doc(6, 60, { end: 2, foot: 3 })],
  'a list whose separators the file left empty': [bare, () => doc(8, 60, { end: 1, long: 330 })],
  'a list over several pages, footnotes on its first': [settings(true), () => doc(8, 60, { end: 1, foot: 3, long: 150 })],
  'a list the text leaves no room for': [settings(true), () => doc(46, 5, { end: 23, long: 40 })],
  'a list on a page of its own': [settings(false), () => doc(5, 60, { end: 2, foot: 3 })],
  'a list over several pages of its own': [settings(false), () => doc(30, 40, { end: 1, foot: 7, long: 90 })],
  'lines as wide as the text': [settings(true), full],
  'mirrored margins': [settings(true), () => doc(8, 150, { end: 1, long: 220 }), MIRRORED],
  'a last section with mirrored margins of its own': [settings(true), lastSection, { ...MIRRORED, 'edentext-hf-sections': JSON.stringify([{ margins: margins(5, 2.5) }]) }],
  'below collected footnotes': [settings(true, 'document'), () => doc(20, 40, { end: 3, foot: 2, long: 90 })],
};

// The page each word stands on in the editor.
const livePages = (page) => page.evaluate((host) => {
  const range = document.createRange(), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect()), out = {};
  for (let t, w = document.createTreeWalker(document.querySelector(host), NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
    for (const m of t.data.matchAll(/k(\d+)k/g)) {
      range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
      const { top } = range.getBoundingClientRect();
      out[m[1]] = sheets.findIndex((s) => top < s.bottom) + 1;
    }
  }
  return { sheets: sheets.length, out };
}, HOST);

// The separators atop the further pages of endnotes below the text, `page:over the full width:drawn`,
// and those due: one a page, the full width where the page's first word belongs to a note begun before.
const separators = (page) => page.evaluate((host) => {
  const root = document.querySelector(host), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  const pageOf = (y) => sheets.findIndex((s) => y < s.bottom) + 1, range = document.createRange(), due = new Map();
  const notes = [...root.querySelectorAll('.note[data-note-kind="endnote"]')], drawn = !document.documentElement.style.getPropertyValue('--endnote-rule-on').includes('none');
  if (notes[0] && getComputedStyle(notes[0]).getPropertyValue('--run-on')) for (const note of notes) {
    let begun = 0;
    for (let t, w = document.createTreeWalker(note, NodeFilter.SHOW_TEXT); (t = w.nextNode());) for (const m of t.data.matchAll(/k\d+k/g)) {
      range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
      const r = range.getBoundingClientRect(), at = pageOf(r.top);
      begun ||= at;
      if (!due.has(at)) due.set(at, [begun < at, r.top, r.left]);
      due.get(at)[2] = Math.min(due.get(at)[2], r.left);
    }
  }
  const inset = notes[0] ? parseFloat(getComputedStyle(notes[0]).paddingLeft) : 0;
  const width = root.querySelector('.note-section')?.getBoundingClientRect().width, found = [...root.querySelectorAll('.note-rule')].map((el) => {
    const box = el.getBoundingClientRect(), at = pageOf(box.top), cs = getComputedStyle(el, '::after'), k = width / el.parentElement.closest('.note-section').offsetWidth;
    // The line's own room, right above the page's first line, from the text's edge on.
    const placed = Math.abs(box.width - width) < 2 && due.has(at) && due.get(at)[1] - box.bottom > -1 && due.get(at)[1] - box.bottom < 6 * k
      && Math.abs(box.left + inset * k - due.get(at)[2]) < 3;
    return `${at}:${cs.display === 'none' ? el.hasAttribute('data-goes-on') : Math.abs(parseFloat(cs.width) * k - width) < 2}:${cs.display !== 'none'}${placed ? '' : ' misplaced'}`;
  });
  return { due: [...due].slice(1).map(([at, [on]]) => `${at}:${on}:${drawn}`), found };
}, HOST);

async function printPdf(page, html, name) {
  const sheet = await page.context().browser().newPage({ locale: 'en-US', serviceWorkers: 'block' });
  await sheet.route('**/print-page', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  await sheet.goto(new URL('/print-page', page.url()).href, { waitUntil: 'load' });
  await sheet.evaluate(() => document.fonts.ready);
  const file = await sheet.pdf({ preferCSSPageSize: true });
  if (process.env.SHOTS) await (await import('node:fs/promises')).writeFile(`${process.env.SHOTS}/${name.replace(/\W+/g, '-')}.pdf`, file);
  await sheet.close();
  return pdfPages(file);
}
async function printed(page, name, check) {
  const lines = await separators(page);
  check(JSON.stringify(lines.due) === JSON.stringify(lines.found), `each further page of endnotes below the text opens with a separator: ${name} (${JSON.stringify(lines)})`);
  const live = await livePages(page), html = await vectorHtml(page);
  // The pages the print page ends itself, and what the first endnote draws: WebKit reports a content
  // for a pseudo-element that is not there, so --run-on is asked too.
  const own = await page.evaluate(async (html) => {
    const frame = document.body.appendChild(document.createElement('iframe')), doc = frame.contentDocument;
    doc.open(); doc.write(html); doc.close();
    await doc.fonts.ready;
    let at = 1;
    const out = {}, atop = [];
    const walk = (el) => {
      for (const c of el.childNodes) {
        if (c.nodeType === 3) for (const m of c.data.matchAll(/k(\d+)k/g)) out[m[1]] = at;
        else if (c.matches?.('.note-rule')) {
          const cs = frame.contentWindow.getComputedStyle(c, '::after');
          atop.push(`${at}:${c.hasAttribute('data-goes-on')}:${cs.display !== 'none'}`);
        } else if (c.nodeType === 1) { walk(c); if (c.matches('.print-foot-breaks')) at++; }
      }
    };
    walk(doc.querySelector('.tiptap'));
    const rules = [...doc.querySelectorAll('.note[data-note-kind="endnote"]')].filter((e) => frame.contentWindow.getComputedStyle(e).getPropertyValue('--run-on') && frame.contentWindow.getComputedStyle(e, '::after').content !== 'none');
    const held = rules.every((e) => frame.contentWindow.getComputedStyle(e).position === 'relative');
    frame.remove();
    return { out, atop, rules: rules.length, held };
  }, html);
  const apart = (pages) => Object.keys(live.out).filter((k) => pages[k] !== live.out[k]).map((k) => `${k}: ${live.out[k]}/${pages[k] ?? '-'}`);
  const rules = await page.evaluate((host) => [...document.querySelectorAll(`${host} .note[data-note-kind="endnote"]`)].filter((e) => getComputedStyle(e).getPropertyValue('--run-on') && getComputedStyle(e, '::after').content !== 'none').length, HOST);
  const other = apart(own.out);
  check(JSON.stringify(own.atop) === JSON.stringify(lines.due), `the print page sets the same separators: ${name} (${own.atop})`);
  check(!other.length && own.rules === rules && own.held, `the print page parts endnotes as the page does: ${name} (${JSON.stringify({ sheets: live.sheets, words: Object.keys(live.out).length, other: other.length, first: other.slice(0, 3), rules: [rules, own.rules, own.held] })})`);
  if (page.context().browser().browserType().name() !== 'chromium') return;
  const pages = await printPdf(page, html, name), pdf = {};
  pages.forEach(({ text }, i) => { for (const m of text.matchAll(/k(\d+)k/g)) pdf[m[1]] ??= i + 1; });
  const wrong = apart(pdf);
  check(pages.length === live.sheets && !wrong.length, `the vector PDF's pages hold what the page's do: ${name} (${JSON.stringify({ pages: [live.sheets, pages.length], wrong: wrong.length, first: wrong.slice(0, 3) })})`);
}

const places = (page) => livePages(page).then(({ sheets, out }) => ({ sheets, last: Math.max(...Object.values(out)) }));
const undoKey = (page) => page.evaluate((host) => document.querySelector(host).editor.commands.undo(), HOST);

// In the editor: the dialog moves the list below the text and back, one step to undo; typing moves it on.
async function edited(page, check) {
  const own = await places(page);
  await position(page, 'text');
  const below = await places(page), gap = () => page.evaluate((host) => {
    const section = document.querySelector(`${host} .note-section`), above = [...document.querySelectorAll(`${host} > p`)].pop();
    const k = document.querySelector(host).getBoundingClientRect().width / document.querySelector(host).offsetWidth;
    return Math.round((section.querySelector('[data-note-kind="endnote"]').getBoundingClientRect().top - above.getBoundingClientRect().bottom) / k);
  }, HOST);
  check(own.last === below.last + 1 && Math.abs(await gap()) <= 1, `the dialog sets the endnotes right below the text (${JSON.stringify({ own, below, gap: await gap() })})`);
  await undoKey(page); await settle(page, true);
  const back = await places(page);
  await page.evaluate((host) => document.querySelector(host).editor.commands.redo(), HOST); await settle(page, true);
  check(JSON.stringify(back) === JSON.stringify(own) && (await places(page)).last === below.last, `one undo puts them on their own page again, a redo below (${JSON.stringify({ own, back })})`);
  await page.evaluate((host) => {
    const { editor } = document.querySelector(host), end = editor.state.doc.content.size - editor.state.doc.lastChild.nodeSize;
    editor.chain().focus().setTextSelection(end - 1).run();
  }, HOST);
  for (let i = 0; i < 40; i++) await page.keyboard.press('Enter');
  await settle(page, true);
  const typed = await places(page), typedGap = await gap();
  for (let i = 0; i < 40; i++) await page.keyboard.press('Backspace');
  await settle(page, true);
  const again = await places(page);
  check(typed.last > below.last && again.last === below.last && Math.abs(await gap()) <= 1, `lines typed above push them on, taken back they return (${JSON.stringify({ below, typed, typedGap, again })})`);
}

// Where the notes stand: each one's box in order, the text's end, and the lines drawn before them.
const listed = (page) => page.evaluate((host) => {
  const root = document.querySelector(host), base = root.getBoundingClientRect().top, section = root.querySelector('.note-section');
  const text = [...root.children].filter((e) => e !== section && e.getClientRects().length).pop();
  const shown = [...section.children].filter((e) => e.getClientRects().length);
  const line = (el, pseudo) => { const cs = getComputedStyle(el, pseudo); return cs.content !== 'none' && cs.content !== 'normal' && cs.display !== 'none'; };
  // WebKit reports a content for a pseudo-element that is not there, so the rule that draws it is asked.
  const ruled = (e) => (e.hasAttribute('data-note-page-first') || !!getComputedStyle(e).getPropertyValue('--run-on')) && line(e, '::after');
  const state = root.editor.state.plugins.find((p) => p.key.startsWith('pageBreaks$')).getState(root.editor.state);
  return {
    end: text.getBoundingClientRect().bottom - base, paper: document.querySelector('.paper').getBoundingClientRect().bottom - base,
    boxes: shown.map((e) => { const r = e.getBoundingClientRect(); return [r.top - base, r.bottom - base]; }),
    marks: shown.map((e) => e.querySelector('.note-marker')?.textContent).join(' '),
    lines: (section.getClientRects().length && line(section, '::before') ? 1 : 0) + shown.filter(ruled).length,
    starts: state.draftStarts,
  };
}, HOST);
const inOrder = ({ end, paper, boxes }) => boxes.length > 0 && boxes.every(([top, bottom], i) => bottom > top && top >= (i ? boxes[i - 1][1] : end) - 1 && bottom <= paper + 1);

async function open(page, notes, body, more = {}) {
  await page.evaluate(([notes, body, more]) => {
    localStorage.clear();
    localStorage.setItem('edentext-notes', JSON.stringify(notes));
    localStorage.setItem('edentext-doc', JSON.stringify(body));
    for (const k in more) localStorage.setItem(k, more[k]);
  }, [notes, body, more]);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector(`${HOST} p`, { state: 'attached' });
  await settle(page, true);
}
async function turnTo(page, view) {
  await page.click('#ribbon-tab-view');
  await page.click(`[data-cmd="view-${view}"]`);
  await page.waitForFunction((v) => (document.querySelector('.paper')?.dataset.view ?? 'print') === v, view);
  await settle(page, true);
}
const press = async (page, selector) => {
  const at = page.locator(`${HOST} ${selector}`).first();
  await at.scrollIntoViewIfNeeded();
  const b = await at.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(500);
};
const caret = (page) => page.evaluate((host) => {
  // The side ProseMirror scrolls to: an anchor may end its line, the caret then opens the next.
  const { view, state } = document.querySelector(host).editor, { $from } = state.selection, { top, bottom } = view.coordsAtPos($from.pos, 1);
  const covered = document.querySelector('[data-sticky-top]')?.getBoundingClientRect().bottom ?? 0;
  return { type: $from.parent.type.name, id: $from.parent.attrs.id ?? null, seen: top >= covered && bottom <= innerHeight };
}, HOST);
const onScreen = (page, selector) => page.locator(`${HOST} ${selector}`).first().evaluate((el) => {
  const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!hit && el.contains(hit);
});

async function viewed(page, check) {
  const perPage = settings(true);
  perPage.footnote.restart = 'page';
  const body = doc(24, 60, { end: 11, foot: 3 });
  body.content.splice(1, 0, { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Head' }, { type: 'noteRef', attrs: { id: 'h', kind: 'footnote' } }] });
  body.content.at(-1).content.unshift({ type: 'note', attrs: { id: 'h', kind: 'footnote' }, content: [{ type: 'text', text: 'Of the heading' }] });
  // A frame counted from its page's top, two pages into the text.
  const src = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"/>').toString('base64')}`;
  body.content[16].content.unshift({ type: 'image', attrs: { src, width: 80, height: 60, wrap: 'through', wrapFromPage: true, wrapOffset: 3, wrapOffsetY: 5 } });
  const frame = () => page.evaluate((host) => { const el = document.querySelector(`${host} .image-node`); return Math.round(el.getBoundingClientRect().top - el.closest('p').getBoundingClientRect().top); }, HOST);
  await open(page, perPage, body);
  const print = await livePages(page), marks = (await listed(page)).marks, way = await frame();
  const bad = [];
  for (const view of ['draft', 'web']) {
    if (view !== 'draft') await open(page, perPage, body);
    await turnTo(page, view);
    const switched = await listed(page), kept = await frame();
    await page.evaluate((host) => { const { editor } = document.querySelector(host); let at = 0; editor.state.doc.forEach((n, o, i) => { if (i === 16) at = o + 40; }); editor.chain().focus().setTextSelection(at).insertContent('w').run(); }, HOST);
    await settle(page, true);
    const edited = await frame();
    await undoKey(page);
    await settle(page, true);
    if (Math.abs(kept - way) > 2 || Math.abs(edited - way) > 2) bad.push(`${view}: the frame from ${way} to ${kept}, edited ${edited}`);
    await turnTo(page, 'print');
    const pages = await livePages(page);
    if (JSON.stringify(pages) !== JSON.stringify(print)) bad.push(`${view}: print layout differs after it`);
    await open(page, perPage, body, { 'edentext-view-mode': view });
    const opened = await listed(page), at = await frame();
    for (const [how, l] of [['switched to', switched], ['opened in', opened]]) if (!inOrder(l) || l.lines !== 1) bad.push(`${how} ${view}: ${l.lines} lines, ${JSON.stringify(l.boxes.slice(0, 3))} after ${l.end}`);
    if (Math.abs(at) > 2) bad.push(`opened in ${view}: the frame ${at} from its line`);
    if (view === 'draft') {
      if (opened.marks !== marks) bad.push(`draft counts ${opened.marks}, print layout ${marks}`);
      if (JSON.stringify(opened.starts) !== JSON.stringify(switched.starts) || opened.starts.length !== print.sheets - 1) bad.push(`draft starts ${opened.starts} for ${print.sheets} pages`);
    }
    await press(page, '.note-ref[data-note-ref="footnote20"]');
    const note = await caret(page), seen = await onScreen(page, '.note[data-note-id="footnote20"] .note-marker');
    await page.keyboard.type('Typed ');
    const typed = await page.locator(`${HOST} .note[data-note-id="footnote20"]`).textContent();
    await press(page, '.note[data-note-id="footnote20"] .note-marker');
    const back = await caret(page);
    if (note.id !== 'footnote20' || !seen || !typed.includes('Typed ') || back.type !== 'paragraph' || !back.seen) bad.push(`${view}: anchor to note ${JSON.stringify({ note, seen, typed: typed.slice(0, 12) })} and back`);
    // A new note, then its anchor taken out again.
    const count = opened.boxes.length;
    await page.evaluate((host) => { const { editor } = document.querySelector(host); editor.chain().focus().setTextSelection(30).insertNote('footnote').run(); }, HOST);
    await page.keyboard.type('New');
    await settle(page, true);
    const more = await listed(page);
    await page.evaluate((host) => {
      const { editor } = document.querySelector(host), { id } = editor.state.selection.$from.parent.attrs;
      let at = 0;
      editor.state.doc.descendants((n, o) => { if (n.type.name === 'noteRef' && n.attrs.id === id) at = o; });
      editor.chain().focus().deleteRange({ from: at, to: at + 1 }).run();
    }, HOST);
    await settle(page, true);
    const less = await listed(page);
    if (!inOrder(more) || more.boxes.length !== count + 1 || !inOrder(less) || less.boxes.length !== count) bad.push(`${view}: ${count} notes, ${more.boxes.length} with a new one, ${less.boxes.length} without`);
  }
  await open(page, perPage, body, { 'edentext-view-mode': 'outline' });
  await press(page, '.note-ref[data-note-ref="h"]');
  const outline = await listed(page), note = await caret(page);
  if (!inOrder(outline) || note.id !== 'h') bad.push(`outline: ${JSON.stringify({ note, boxes: outline.boxes.slice(0, 3) })}`);
  else {
    await press(page, '.note[data-note-id="h"] .note-marker');
    if ((await caret(page)).type !== 'heading') bad.push('outline: no way back to the heading');
  }
  check(!bad.length, `without pages every note stands below the text, is reached from its anchor and written in, and the pages come back as they were (${bad.join('; ') || 'draft, web, outline'})`);

  await open(page, settings(false), doc(6, 60, { end: 2 }), { 'edentext-view-mode': 'web' });
  const alone = await listed(page);
  check(inOrder(alone) && alone.lines === 1, `web view sets a line before a list of endnotes alone (${alone.lines})`);

  // The first endnote's anchor taken out as a recorded deletion, which No Markup hides.
  const gone = doc(6, 30, { end: 2 });
  gone.content[1].content.find((n) => n.type === 'noteRef').marks = [{ type: 'deletion', attrs: { author: 'A', date: '2026-01-01T00:00:00Z' } }];
  const drawn = {};
  for (const mode of ['all', 'none', 'original']) {
    await open(page, settings(true), gone, { 'edentext-markup-mode': mode });
    const { boxes, lines } = await listed(page), { sheets } = await livePages(page);
    drawn[mode] = [boxes.length, lines, sheets].join();
  }
  check(drawn.all === '3,1,1' && drawn.none === '2,1,1' && drawn.original === '3,1,1', `the line before the endnotes stays with the first one a review view shows (notes, lines, pages: ${JSON.stringify(drawn)})`);
}

// The side of each separator and of the notes' numbers, `kind page:left:right` in px off the text's edges.
const sidesOf = (frame, live) => frame.evaluate(({ live, host }) => {
  const root = document.querySelector(live ? host : '.tiptap'), out = [], rtl = [], base = root.getBoundingClientRect(), k = live ? base.width / root.offsetWidth : 1;
  const cs = getComputedStyle(root), left = base.left + parseFloat(cs.paddingLeft) * k, right = base.right - parseFloat(cs.paddingRight) * k;
  for (const el of root.querySelectorAll('.note, .note-rule')) {
    const held = el.matches('[data-note-page-first], .note-rule') || !!getComputedStyle(el).getPropertyValue('--run-on'), a = getComputedStyle(el, '::after'), box = el.getBoundingClientRect();
    const mark = el.querySelector('.note-marker')?.getBoundingClientRect();
    if (mark?.width) rtl.push(`${el.dataset.noteId}:${Math.round((mark.left - left) / k)}:${Math.round((right - mark.right) / k)}`);
    if (!held || a.display === 'none') continue;
    // A footnote's is a part of its box's background, the others' the box itself.
    const part = a.backgroundImage === 'none' ? 1 : parseFloat(a.backgroundSize) / 100, whole = parseFloat(a.width), width = whole * part;
    const from = (box.left - left) / k + parseFloat(a.left) + (parseFloat(a.marginLeft) || 0) + (part < 1 ? (whole - width) * parseFloat(a.backgroundPositionX) / 100 : 0);
    out.push(`${el.dataset.noteKind ?? 'further'}:${Math.round(from)}:${Math.round((right - left) / k - from - width)}`);
  }
  return { out: out.sort(), rtl: rtl.sort() };
}, { live, host: HOST });

// Both separators stand at the side the settings name, whatever way the page and the notes run
// (LibreOffice's PDF of the same ODT); the number stands where its note's text begins.
async function sided(page, check) {
  const bad = [];
  const near = (a, b) => a.length === b.length && a.every((s, i) => { const x = s.split(':'), y = b[i].split(':'); return x[0] === y[0] && Math.abs(x[1] - y[1]) <= 2 && Math.abs(x[2] - y[2]) <= 2; });
  for (const align of ['left', 'center', 'right']) for (const [pageRtl, dir] of [[true, null], [true, 'ltr'], [false, 'rtl']]) {
    const notes = settings(true), body = doc(6, 60, { end: 2, foot: 3, long: 230 });
    if (align !== 'left') notes.separator = { relWidthPercent: 25, weightPt: 0.5, spaceAboveCm: 0.1, spaceBelowCm: 0.1, align, color: '#000000' };
    for (const note of body.content.at(-1).content) Object.assign(note.attrs, { dir }, note.attrs.id === 'endnote1' ? { indent: 2, indentFirst: 0, indentRight: 1 } : {});
    await open(page, notes, body, { 'edentext-page-rtl': String(pageRtl) });
    const live = await sidesOf(page, true), name = `${align}, page ${pageRtl ? 'rtl' : 'ltr'}, notes ${dir ?? 'as the page'}`;
    const rules = live.out.filter((s) => !/^further:-?[01]:-?[01]$/.test(s)).map((s) => s.split(':'));
    if (!['endnote', 'footnote'].every((kind) => rules.some(([k]) => k === kind)) || !rules.every(([, l, r]) => (align === 'left' ? Math.abs(l) <= 1 && r > 300 : align === 'right' ? Math.abs(r) <= 1 && l > 300 : Math.abs(l - r) <= 2 && l > 200))) bad.push(`${name}: ${live.out}`);
    // Firefox hangs a line's last space, 3px, out of Latin text set right-to-left, a body paragraph's too.
    const atRight = dir ? dir === 'rtl' : pageRtl;
    if (!live.rtl.every((s) => { const [id, l, r] = s.split(':'); return id === 'endnote1' || Math.abs(atRight ? r : l) <= 4; })) bad.push(`${name}: numbers ${live.rtl}`);
    // The print page at its text's width.
    const html = await vectorHtml(page), sheet = await page.context().browser().newPage({ viewport: { width: 643, height: 971 }, serviceWorkers: 'block' });
    await page.keyboard.press('Escape');
    await sheet.setContent(html);
    await sheet.evaluate(() => document.fonts.ready);
    const print = await sidesOf(sheet, false);
    await sheet.close();
    if (!near(live.out, print.out) || !near(live.rtl, print.rtl)) bad.push(`${name}: print page ${print.out} ${print.rtl} for ${live.out} ${live.rtl}`);
  }
  check(!bad.length, `the separators and numbers of the notes keep their sides in right-to-left text, on the page and in print (${bad.slice(0, 3).join('; ') || 'nine cases'})`);
}

// A line cut short above a page change in a note, `last words before|first after`: the next word had room.
const shortLines = (page) => page.evaluate((host) => {
  const root = document.querySelector(host), range = document.createRange(), out = [], k = root.getBoundingClientRect().width / root.offsetWidth;
  for (const spacer of root.querySelectorAll('.note [data-page-break-spacer]')) {
    const note = spacer.closest('.note'), words = [[], []];
    for (let t, w = document.createTreeWalker(note, NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
      if (t.parentElement.closest('.ProseMirror-widget')) continue;
      for (const m of t.data.matchAll(/\S+/g)) {
        range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
        words[spacer.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_PRECEDING ? 0 : 1].push({ text: m[0], box: range.getBoundingClientRect() });
      }
    }
    const last = words[0].at(-1), next = words[1][0], line = words[0].filter((w) => Math.abs(w.box.top - last.box.top) < 6);
    const cs = getComputedStyle(note), width = note.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)) * k, taken = Math.max(...line.map((w) => w.box.right)) - Math.min(...line.map((w) => w.box.left));
    if (taken + next.box.width + 6 * k < width) out.push(`${last.text}|${next.text}`);
  }
  return out;
}, HOST);

// A note parted by a page end keeps whole lines once its lines break elsewhere, words taken out above among them.
async function rewrapped(page, check) {
  // Lines of `doc` hold nine words each, a whole round of its lengths: broken anew they would begin as before.
  const uneven = (word) => mixed(doc(6, 60, { end: 2, long: 430 }), (i) => (i * i) % 11 < 4, word);
  const bad = [], kinds = {
    'left-to-right': [uneven(() => 'lorem'), null],
    'Hebrew words': [uneven(), null],
    'right-to-left': [uneven(), 'rtl'],
  };
  for (const [name, [body, dir]] of Object.entries(kinds)) {
    for (const note of body.content.at(-1).content) note.attrs.dir = dir;
    await open(page, settings(true), body);
    const seen = [await shortLines(page)], parts = await page.locator(`${HOST} .note [data-page-break-spacer]`).count();
    await page.evaluate((host) => {
      const { editor } = document.querySelector(host), { noteId } = document.querySelector(`${host} .note [data-page-break-spacer]`).closest('.note').dataset;
      let at = 0;
      editor.state.doc.descendants((n, pos) => { if (n.type.name === 'note' && n.attrs.id === noteId) at = pos + 1; });
      editor.chain().focus().setTextSelection(at).run();
    }, HOST);
    for (let i = 0; i < 8; i++) { for (let n = 0; n < 11; n++) await page.keyboard.press('Delete'); await settle(page, true, undefined, 700); seen.push(await shortLines(page)); }
    const edited = await livePages(page), json = await page.evaluate((host) => document.querySelector(host).editor.getJSON(), HOST);
    await open(page, settings(true), json);
    const anew = await livePages(page);
    if (!parts || seen.some((s) => s.length) || JSON.stringify(edited) !== JSON.stringify(anew)) bad.push(`${name}: ${parts} parted, ${JSON.stringify(seen.flat().slice(0, 3))}, pages ${edited.sheets}/${anew.sheets}`);
  }
  check(!bad.length, `a note parted by a page end keeps whole lines when they break anew (${bad.join('; ') || Object.keys(kinds).join(', ')})`);
}

// How many lines of a note each page change leaves on the page before and carries over.
const parted = (page) => page.evaluate((host) => {
  const range = document.createRange(), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  return [...document.querySelectorAll(`${host} .note[data-note-kind="endnote"]`)].flatMap((note) => {
    const pages = [];
    for (let t, last = -9, w = document.createTreeWalker(note, NodeFilter.SHOW_TEXT); (t = w.nextNode());) for (const m of t.data.matchAll(/k\d+k/g)) {
      range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
      const { top } = range.getBoundingClientRect();
      if (Math.abs(top - last) > 3) { const at = sheets.findIndex((s) => top < s.bottom); pages[at] = (pages[at] ?? 0) + 1; last = top; }
    }
    const lines = pages.filter(Boolean);
    return lines.length > 1 ? [lines.join('+')] : [];
  });
}, HOST);

// A note's style says how its lines part at a page end, as LibreOffice reads the file.
async function kept(page, check) {
  const style = (name, para) => ({ name, parent: 'Standard', next: null, para, text: { fontSizePt: 10 } }), found = {};
  const styles = JSON.stringify({ paragraph: { Guarded: style('Guarded', {}), Loose: style('Loose', { widowControl: false }), Whole: style('Whole', { keepLines: true }) } });
  for (const styleName of ['Guarded', 'Loose', 'Whole']) {
    const splits = [];
    for (const lead of [30, 40, 50]) {
      const body = doc(60, 3, { end: 1, long: 34 });
      body.content[0].content[0].text = words(lead);
      for (const note of body.content.at(-1).content) note.attrs.styleName = styleName;
      await open(page, settings(true), body, { 'edentext-styles': styles });
      splits.push(...await parted(page));
      if (lead === 30) await printed(page, `notes in a style: ${styleName}`, check);
    }
    found[styleName] = splits;
  }
  const lone = (l) => l.some((s) => s.split('+').includes('1'));
  check(!lone(found.Guarded) && lone(found.Loose) && !found.Whole.length, `a note's style says how its lines part at a page end (${JSON.stringify(found)})`);
}

const position = async (page, where) => {
  await page.click('[data-tab="references"]');
  await page.click('[data-cmd="noteOptions"]');
  await page.locator('dialog[open] [role="tab"]').nth(1).click();
  await page.selectOption('dialog[open] [data-endnote-position]', where);
  await page.click('dialog[open] .actions .primary');
  await settle(page, true);
};

// A page reference names the page its target itself stands on, late in a paragraph or a note going over
// two, wherever the list stands; a click shows the target, in the PDF its link leads to that page.
async function referred(page, check) {
  const body = doc(4, 700, { end: 1, long: 700 }), notes = body.content[4].content, names = [];
  const mark = (node, name) => {
    const all = node.content[0].text.split(' '), late = all.splice(600);
    node.content.splice(0, 1, { type: 'text', text: `${all.join(' ')} ` }, { type: 'text', text: late[0], marks: [{ type: 'bookmark', attrs: { name } }] }, { type: 'text', text: ` ${late.slice(1).join(' ')}` });
    names.push([name, 'bookmark']);
  };
  body.content.slice(0, 4).forEach((p, i) => mark(p, `text${i}`));
  notes.forEach((p, i) => { mark(p, `inNote${i}`); names.push([p.attrs.id, 'note']); });
  body.content.unshift({ type: 'paragraph', content: names.flatMap(([name, kind]) => [{ type: 'crossRef', attrs: { name, kind, format: 'page', text: '?' } }, { type: 'text', text: ' ' }]) });
  await open(page, settings(false), body);
  const read = () => page.evaluate((host) => {
    const root = document.querySelector(host), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
    return [...root.querySelectorAll('[data-cross-ref]')].map((ref) => {
      const name = ref.dataset.crossRef, { top } = root.querySelector(`[data-note-ref="${name}"], [data-bookmark="${name}"]`).getClientRects()[0];
      return [name, +ref.textContent, sheets.findIndex((s) => top < s.bottom) + 1];
    });
  }, HOST);
  const agree = async (where) => {
    await page.waitForTimeout(500);
    const found = await read();
    check(found.length === 12 && found.every(([, shown, on]) => shown === on), `a page reference names its target's own page, the list ${where} (${found.map((f) => f.join(':'))})`);
    return found;
  };
  const own = await agree('on its own page');
  await position(page, 'text');
  const below = await agree('below the text');
  check(own.some(([, a], i) => a !== below[i][1]), 'moving the list changes a page named');
  for (const [name] of [names[0], names[3], names[5], names[10]]) {
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator(`${HOST} [data-cross-ref="${name}"]`).click({ modifiers: ['ControlOrMeta'] });
    await page.waitForTimeout(900);
    const shown = await page.evaluate(([host, name]) => {
      const el = document.querySelector(`${host} [data-note-ref="${name}"], ${host} [data-bookmark="${name}"]`), r = el.getClientRects()[0];
const at = document.elementFromPoint(r.left + r.width / 2, (r.top + r.bottom) / 2);
      return !!at && (el.contains(at) || at.contains(el)) || [r.top, innerHeight];
    }, [HOST, name]);
    check(shown === true, `a click on a reference shows its target: ${name} (${shown})`);
  }
  if (page.context().browser().browserType().name() !== 'chromium') return;
  const { text, jumps } = (await printPdf(page, await vectorHtml(page), 'references'))[0], due = below.map(([, , on]) => on);
  check(text.trim().startsWith(due.join(' ')) && due.every((on, i) => jumps[i]?.[1] === on), `the vector PDF's references name and lead to those pages (${JSON.stringify({ due, text: text.slice(0, 30), jumps: jumps.slice(0, 12) })})`);
}

export async function endnotes(browser, port, check, pageErrors, only = '') {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', serviceWorkers: 'block' });
  collectErrors(page, pageErrors, 'endnotes: ');
  try {
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    for (const [name, [notes, make, more = {}]] of Object.entries(DOCS)) {
      if (!name.includes(only)) continue;
      await open(page, notes, make(), more);
      await printed(page, name, check);
      if (name === 'a list on a page of its own') await edited(page, check);
    }
    if ('right-to-left'.includes(only)) await sided(page, check);
    if ('rewrapped'.includes(only)) await rewrapped(page, check);
    if ('styles'.includes(only)) await kept(page, check);
    if ('references'.includes(only)) await referred(page, check);
    if ('views'.includes(only)) await viewed(page, check);
  } finally {
    await page.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await endnotes(browser, port, check, pageErrors, process.argv[2]);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  process.exit(failures.length ? 1 : 0);
}
