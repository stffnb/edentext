// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A footnote longer than its page goes on at the foot of the next ones (noteParts.ts).
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/longNotes.mjs [part of a name]`.
import { pathToFileURL } from 'node:url';
import { MOD, checker, collectErrors, openApp, previewServer, settle } from '../browser.mjs';
import { pdfPages } from '../smoke/pdfPages.mjs';
import { doc, HOST, settings } from './endnotes.mjs';
import { apart, inked, live, preview, rasterPdf, thumbnails } from './pageCopies.mjs';
import { vectorHtml } from './rasterPdf.mjs';

// `count` paragraphs of `length` words, a note of `long` words at the one `at`, short ones at `more`.
function text(count, length, at, long, more = []) {
  const out = doc(count, length, { foot: 1, long: 25 }), notes = out.content.at(-1).content, keep = new Set([at, ...more]);
  out.content.slice(0, -1).forEach((p, i) => { if (!keep.has(i)) p.content.splice(1, 1); });
  out.content.at(-1).content = notes.filter((_, i) => keep.has(i));
  const note = out.content.at(-1).content.find((n) => n.attrs.id === `footnote${at}`);
  note.content[0].text = Array.from({ length: long }, (_, i) => `k${50_000 + i}k${'aeimlowt'.slice(0, (i * 7) % 9)}`).join(' ');
  return out;
}
// The long note's text in pieces of `every` words, between them what prints unlike the page has it.
function mixed(body, every = 9, kinds = 5) {
  const note = body.content.at(-1).content.find((n) => n.content[0].text.length > 5000), words = note.content[0].text.split(' ');
  const between = [
    { type: 'formula', attrs: { latex: '\\frac{a+b}{c}' } },
    { type: 'dateTimeField', attrs: { value: '2026-12-31T10:00:00', fixed: true } },
    { type: 'text', text: 'a link', marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }] },
    { type: 'text', text: 'added words', marks: [{ type: 'insertion', attrs: { author: 'A', date: '2026-12-31T10:00:00Z' } }] },
    { type: 'text', text: 'deleted words', marks: [{ type: 'deletion', attrs: { author: 'A', date: '2026-12-31T10:00:00Z' } }] },
  ];
  note.content = [];
  for (let i = 0; i < words.length; i += every) note.content.push({ type: 'text', text: `${words.slice(i, i + every).join(' ')} ` }, between[(i / every) % kinds]);
  return body;
}
// Every text of body and notes with a long deletion after each few words.
function struck(body) {
  const change = { type: 'deletion', attrs: { author: 'A', date: '2026-12-31T10:00:00Z' } };
  const walk = (n) => {
    if (n.type === 'paragraph' || n.type === 'note') {
      n.content = n.content.flatMap((t) => (t.type !== 'text' ? [t] : t.text.match(/(\S+\s*){1,4}|\s+/g).flatMap((part) => [{ ...t, text: part }, { type: 'text', text: 'words that were taken out again '.repeat(3), marks: [change] }])));
    } else n.content?.forEach(walk);
  };
  walk(body);
  return body;
}
const shaded = (body) => { for (const n of body.content.at(-1).content) n.attrs.backgroundColor = '#ffff00'; return body; };
// A new section from paragraph `at` on.
const section = (body, at) => { Object.assign(body.content[at].attrs = { ...body.content[at].attrs }, { breakBefore: 'page', sectionBreak: true }); return body; };
const LANDSCAPE = { orientation: 'landscape' }, PORTRAIT = { orientation: 'portrait' }, SMALL = { orientation: 'portrait', format: 'A5' };
// The first section's orientation and what the later one says of its paper.
const PAPER = {
  'on landscape paper behind A4': ['portrait', LANDSCAPE],
  'on A5 behind A4': ['portrait', SMALL],
  'from A4 on to landscape paper': ['portrait', LANDSCAPE],
  'from A4 on to A5': ['portrait', SMALL],
  'from landscape paper on to A4, of two paragraphs': ['landscape', PORTRAIT],
  'from A4 on past a blank page': ['portrait', { ...SMALL, startsOn: 'odd' }],
};
// Paragraphs `from` up to `to` in a section of `count` columns.
const columned = (body, from, to, count) => { const inner = body.content.slice(from, to); body.content.splice(from, to - from, { type: 'columns', attrs: { count, gapCm: 1 }, content: inner }); return body; };
const secondLong = (body) => { body.content.at(-1).content[1].content[0].text += Array.from({ length: 900 }, (_, i) => ` k${40_000 + i}kw`).join(''); return body; };
// Paragraphs `from` up to `to` as the cells of a table, a row of two after the other.
const celled = (body, from, to, attrs = {}, rowAttrs = {}) => {
  const cells = body.content.slice(from, to).map((p) => ({ type: 'tableCell', content: [p] })), rows = [];
  for (let i = 0; i < cells.length; i += 2) rows.push({ type: 'tableRow', attrs: rowAttrs, content: cells.slice(i, i + 2) });
  if (attrs.repeatHeader) rows.unshift({ type: 'tableRow', content: [0, 1].map(() => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Head' }] }] })) });
  body.content.splice(from, to - from, { type: 'table', attrs, content: rows });
  return body;
};
// Paragraph `at` with `count` words behind its anchor.
const longer = (body, at, count, from = 30_000 + at * 1000) => { body.content[at].content.at(-1).text = Array.from({ length: count }, (_, i) => ` k${from + i}kw`).join(''); return body; };
const listed = (body, from, to) => { const items = body.content.slice(from, to).map((p) => ({ type: 'listItem', content: [p] })); body.content.splice(from, to - from, { type: 'bulletList', content: items }); return body; };
export const DOCS = {
  'from a row\'s first cell': () => celled(text(30, 40, 12, 1300), 4, 24),
  'from the higher second cell of a row': () => celled(text(30, 40, 11, 1300), 4, 24),
  'from a row that may not part, under a repeated header': () => celled(text(30, 40, 12, 1300), 4, 24, { repeatHeader: 1 }, { cantSplit: true }),
  'from the second cell of a row that parts': () => celled(longer(longer(text(20, 60, 5, 1300), 4, 250), 5, 100), 4, 12),
  'from the second cell of a row that parts, under a repeated header': () => celled(longer(longer(text(20, 60, 5, 1300), 4, 250), 5, 100), 4, 12, { repeatHeader: 1 }),
  'from both cells of a row that parts': () => celled(longer(longer(secondLong(longer(text(20, 60, 4, 1300, [5]), 4, 0)), 4, 200), 5, 200), 4, 12),
  'from a list item': () => listed(text(30, 40, 8, 1300), 4, 24),
  'over three pages': () => text(16, 60, 3, 1300),
  'before the notes of the next pages': () => text(16, 60, 3, 1300, [6, 7, 8, 9, 10, 11, 12]),
  'from a page\'s first line': () => text(60, 12, 0, 1300),
  'from the first line of a long paragraph': () => { const d = text(40, 30, 14, 1300); d.content[14].content.at(-1).text = ` ${'more words '.repeat(120)}`; return d; },
  'a second one that waits for it': () => {
    const d = text(40, 12, 9, 1300, [10]);
    const second = d.content.at(-1).content[1].content[0];
    second.text = second.text.split(' ').concat(Array.from({ length: 700 }, (_, i) => `k${40_000 + i}kw`)).join(' ');
    return d;
  },
  'holding formulas, fields, links and changes': () => mixed(text(16, 60, 3, 900)),
  'its deletions hidden': () => mixed(text(16, 60, 3, 900)),
  'long deletions hidden in text and note': () => struck(text(16, 200, 3, 1300)),
  'long deletions hidden in two columns': () => columned(struck(text(16, 200, 3, 1300)), 0, 16, 2),
  'a formula after every word': () => mixed(text(16, 60, 3, 500), 1, 1),
  'shaded': () => shaded(text(16, 60, 3, 1300, [6, 9])),
  'past the end of the text': () => text(5, 60, 4, 1500),
  'on landscape paper behind A4': () => section(text(18, 60, 6, 700), 4),
  'on A5 behind A4': () => section(text(18, 60, 6, 210), 4),
  'from A4 on to landscape paper': () => section(text(18, 60, 3, 1300, [5]), 4),
  'from A4 on to A5': () => section(text(18, 60, 3, 1300, [5]), 4),
  'from landscape paper on to A4, of two paragraphs': () => {
    const d = section(text(18, 60, 3, 1300), 4), [note] = d.content.at(-1).content, words = note.content[0].text.split(' ');
    d.content.at(-1).content = [words.slice(0, 700), words.slice(700)].map((part) => ({ ...note, content: [{ type: 'text', text: part.join(' ') }] }));
    return d;
  },
  'in two columns, from the first': () => columned(text(30, 60, 1, 1300), 0, 30, 2),
  'in two columns below text, from the first, a second one waiting': () => columned(secondLong(text(30, 60, 5, 1300, [6])), 4, 26, 2),
  'in two columns below text, from the last, a second one waiting': () => columned(secondLong(text(30, 60, 7, 1300, [8])), 4, 26, 2),
  'in two columns, short ones on its line and later pages': () => {
    const d = text(30, 60, 5, 1300, [6, 7, 8, 9, 12, 15, 18]), notes = d.content.at(-1).content;
    notes.push({ type: 'note', attrs: { id: 'beside', kind: 'footnote' }, content: [{ type: 'text', text: 'k39000k beside it' }] });
    d.content[5].content.splice(2, 0, { type: 'noteRef', attrs: { id: 'beside', kind: 'footnote' } });
    notes.splice(1, 0, notes.pop());
    return columned(d, 0, 30, 2);
  },
  'in three columns, from the last': () => columned(text(30, 60, 8, 1300), 0, 30, 3),
  'from the text above into three columns': () => columned(text(24, 60, 2, 1300), 4, 24, 3),
  'from a table in three low columns that repeats its header': () => columned(celled(text(90, 10, 20, 1300), 6, 80, { repeatHeader: 1 }), 2, 14, 3),
  'above a table in two columns that repeats its header': () => columned(celled(text(150, 4, 4, 1300), 6, 140, { repeatHeader: 1 }), 2, 14, 2),
  'above a row higher than its page\'s two columns': () => columned(celled(longer(text(20, 20, 1, 1300), 4, 80), 4, 12), 2, 7, 2),
  'above a row higher than its page\'s two columns, under a repeated header': () => columned(celled(longer(text(20, 20, 1, 1300), 4, 300), 4, 12, { repeatHeader: 1 }), 2, 7, 2),
  'above a whole row higher than its page\'s two columns, under a repeated header': () => columned(celled(longer(text(20, 20, 1, 1300), 4, 300), 4, 12, { repeatHeader: 1 }, { cantSplit: true }), 4, 5, 2),
  'above a table in three columns that opens with a row higher than them': () => columned(celled(longer(text(20, 20, 1, 1300), 2, 60), 2, 12), 2, 5, 3),
  ...Object.fromEntries([[2, 84], [3, 52], [3, 84]].map(([count, words]) => [`above a whole row of ${words} words higher than its page's ${count} columns`,
    () => columned(celled(longer(text(20, 20, 1, 1300), 2, words), 2, 12, {}, { cantSplit: true }), 2, 5, count)])),
  'from A4 on past a blank page': () => section(text(18, 60, 3, 1300), 4),
};

export const state = (page) => page.evaluate((host) => {
  const root = document.querySelector(host), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  const k = root.getBoundingClientRect().width / root.offsetWidth, range = document.createRange();
  const pages = sheets.map(() => ({ body: -Infinity, note: Infinity, foot: Infinity, ids: [] })), at = {};
  let off = 0;
  for (let t, w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
    const note = t.parentElement.closest('.note');
    for (const m of t.data.matchAll(/k(\d+)k/g)) {
      range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
      const r = range.getBoundingClientRect(), p = sheets.findIndex((s) => r.top >= s.top + 40 * k && r.bottom <= s.bottom - 40 * k);
      if (p < 0 || r.left < sheets[p].left + 40 * k || r.right > sheets[p].right - 40 * k) { off++; continue; }
      at[m[1]] = p + 1;
      if (!note) { pages[p].body = Math.max(pages[p].body, r.bottom); continue; }
      pages[p].note = Math.min(pages[p].note, r.top); pages[p].foot = Math.min(pages[p].foot, (sheets[p].bottom - r.bottom) / k);
      if (pages[p].ids.at(-1) !== note.dataset.noteId) pages[p].ids.push(note.dataset.noteId);
    }
  }
  const long = Object.keys(at).filter((w) => +w >= 50_000).map((w) => at[w]);
  const gaps = [...root.querySelectorAll('[data-note-gap]')], first = root.querySelector('p').getBoundingClientRect();
  const mixed = new Set(sheets.map((s) => Math.round(s.width))).size > 1 || !!root.querySelector('.columns-node, .tableWrapper, .textbox-node, li');
  return {
    off, sheets: sheets.length, at, over: pages.filter((p) => p.body > p.note + 1).length, parts: [...new Set(long)], ordered: long.every((p, i) => !i || p >= long[i - 1]),
    room: [...new Set(long)].map((p) => Math.round((pages[p - 1].note - pages[p - 1].body) / k)), feet: [...new Set(long)].map((p) => Math.round(pages[p - 1].foot)), ids: pages.map((p) => p.ids),
    ruled: gaps.length > 0 && gaps.every((g) => { const r = g.getBoundingClientRect(), text = mixed ? g.closest('.note').getBoundingClientRect() : first, w = parseFloat(getComputedStyle(g, '::after').width) * k; return Math.abs(r.left - text.left) < 2 && Math.abs(w - text.width) < 2; }),
  };
}, HOST);

// How many header cells stand on each page, and the pages of the row that runs on in one column.
const headed = (page) => page.evaluate((host) => {
  const root = document.querySelector(host), sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  const pageOf = (y) => sheets.findIndex((s) => y >= s.top && y < s.bottom), heads = sheets.map(() => 0), row = root.querySelector('[data-col-lone]')?.getBoundingClientRect();
  for (const cell of root.querySelectorAll('td, th')) {
    const { top, bottom } = cell.getBoundingClientRect();
    if (cell.textContent === 'Head' && bottom > top) heads[pageOf((top + bottom) / 2)]++;
  }
  return { heads, row: row ? sheets.flatMap((s, i) => (i >= pageOf(row.top + 1) && i <= pageOf(row.bottom - 1) ? [i] : [])) : [] };
}, HOST);

// Clicks the word and says whether the caret came to stand in it.
const clicked = async (page, word) => {
  const spot = () => page.evaluate(([host, word]) => {
    const range = document.createRange();
    for (let t, w = document.createTreeWalker(document.querySelector(host), NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
      const i = t.data.indexOf(`k${word}k`);
      if (i < 0) continue;
      range.setStart(t, i); range.setEnd(t, i + `k${word}k`.length);
      const r = range.getBoundingClientRect();
      if (r.top < 250 || r.bottom > innerHeight - 100) scrollOf(t.parentElement).scrollBy(0, r.top - 500);
      const b = range.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }
    function scrollOf(el) { while (el && !(el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement; return el ?? document.scrollingElement; }
  }, [HOST, word]);
  await spot(); await page.waitForTimeout(150);
  const { x, y } = await spot();
  await page.mouse.click(x, y);
  // The editor takes the browser's selection a moment later.
  return page.waitForFunction(([host, word]) => {
    const { state } = document.querySelector(host).editor, { $from } = state.selection;
    const i = $from.parent.textBetween(0, $from.parent.content.size, undefined, '\ufffc').indexOf(`k${word}k`);
    return i >= 0 && $from.parentOffset >= i && $from.parentOffset <= i + `k${word}k`.length;
  }, [HOST, word], { timeout: 1500 }).then(() => true, () => false);
};

// Every picture of a page has the words that stand on it and the line a part goes on below, none under the note's box.
async function copied(page, check) {
  const pages = await live(page), rules = await page.evaluate((host) => {
    const sheets = [...document.querySelectorAll('.paper-scaler .page-sheet')], k = sheets[0].getBoundingClientRect().width / sheets[0].offsetWidth;
    return [...document.querySelectorAll(`${host} [data-note-gap]`)].map((gap) => {
      const box = gap.getBoundingClientRect(), cs = getComputedStyle(gap, '::after'), y = box.bottom - (parseFloat(cs.bottom) + parseFloat(cs.height)) * k;
      const i = sheets.findIndex((s) => y < s.getBoundingClientRect().bottom), at = sheets[i].getBoundingClientRect();
      return [i, (box.left - at.left) / k, (y - at.top) / k, parseFloat(cs.width)];
    });
  }, HOST);
  const shown = apart(pages, await preview(page, pages.length));
  check(shown.words > 500 && !shown.wrong, `the print preview shows each part of a long note on its page (${JSON.stringify(shown)})`);
  const marked = pages.map((words, i) => ({ ...words, ...Object.fromEntries(rules.filter((r) => r[0] === i).flatMap(([, x, y, w]) => Array.from({ length: 9 }, (_, n) => [`rule${n}`, [x + 5 + (n * (w - 30)) / 8, y - 1, 20, 3]]))) }));
  await page.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (h) => { window.__printHtml = h; }; });
  await page.click('.print-preview [data-print-go]');
  await page.waitForFunction(() => window.__printHtml, null, { timeout: 120_000 });
  const print = await inked(page, marked, 'print');
  check(rules.length > 1 && print.pictures === pages.length && !print.blank, `the raster print draws them and the line above (${JSON.stringify(print)})`);
  const small = apart(pages, await thumbnails(page, pages.length));
  check(small.words > 500 && !small.wrong, `the thumbnails show them (${JSON.stringify(small)})`);
  await rasterPdf(page);
  const pdf = await inked(page, marked, 'pdf');
  check(pdf.pictures === pages.length && !pdf.blank, `the raster PDF draws them and the line above (${JSON.stringify(pdf)})`);
}

// In the views without pages the note stands whole in the flow: line below line, nothing over it.
async function viewed(page, check, name, at) {
  for (const view of ['web', 'draft', 'outline']) {
    await page.click('#ribbon-tab-view');
    await page.click(`[data-cmd="view-${view}"]`);
    await page.waitForFunction((v) => document.querySelector('.paper')?.dataset.view === v, view);
    await settle(page);
    const s = await page.evaluate((host) => {
      const root = document.querySelector(host), k = root.getBoundingClientRect().width / root.offsetWidth, range = document.createRange();
      const paper = root.closest('.paper').getBoundingClientRect(), tops = [], note = [...root.querySelectorAll('.note')].filter((n) => n.textContent.includes('k50000k') || n.textContent.length > 4000);
      const body = Math.max(...[...root.querySelectorAll(':scope > p')].filter((p) => p.offsetHeight).map((p) => p.getBoundingClientRect().bottom));
      let words = 0, out = 0;
      for (const n of note) for (let t, w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
        for (const m of t.data.matchAll(/k(\d+)k/g)) {
          range.setStart(t, m.index); range.setEnd(t, m.index + m[0].length);
          const r = range.getBoundingClientRect();
          words++; if (r.left < paper.left || r.right > paper.right || r.top < body) out++;
          if (tops.at(-1) !== r.top) tops.push(r.top);
        }
      }
      const steps = tops.slice(1).map((y, i) => (y - tops[i]) / k), line = steps.toSorted((a, b) => a - b)[steps.length >> 1];
      return { words, out, lines: tops.length, uneven: steps.filter((v) => v < line - 2 || v > line * 1.6).length, clip: note.map((n) => getComputedStyle(n).clipPath).find((c) => c !== 'none') };
    }, HOST);
    check(s.words > 1000 && !s.out && !s.uneven && !s.clip, `the ${view} view shows the note whole, line below line: ${name} (${JSON.stringify(s)})`);
    const words = Object.keys(at).filter((w) => +w >= 50_000);
    for (const word of [words[4], words[words.length >> 1], words.at(-3)]) check(await clicked(page, word), `a click in it lands there in the ${view} view (${word})`);
    for (const key of ['ArrowUp', 'ArrowDown']) await page.keyboard.press(key);
    check(await page.evaluate((host) => document.querySelector(host).editor.state.selection.$from.parent.type.name === 'note', HOST), `the caret stays in it (${view})`);
  }
  await page.click('#ribbon-tab-view');
  await page.click('[data-cmd="view-print"]');
  await page.waitForFunction(() => !document.querySelector('.paper[data-pageless]'));
  await settle(page, true);
  check(JSON.stringify((await state(page)).at) === JSON.stringify(at), `back in the print layout every word stands on its page: ${name}`);
}

export async function open(page, body, markup = 'all', paper = null) {
  await page.evaluate(([notes, body, markup, paper]) => {
    localStorage.clear();
    if (paper) {
      localStorage.setItem('edentext-page-orientation', paper[0]);
      localStorage.setItem('edentext-hf-sections', JSON.stringify([paper[1]]));
    }
    localStorage.setItem('edentext-markup-mode', markup);
    localStorage.setItem('edentext-notes', JSON.stringify(notes));
    localStorage.setItem('edentext-doc', JSON.stringify(body));
  }, [settings(false), body, markup, paper]);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector(`${HOST} p`, { state: 'attached' });
  await settle(page, true);
}

// A row higher than its page's columns, in one of its own over the pages, and what follows it.
const words = (count, from) => ({ type: 'paragraph', content: [{ type: 'text', text: Array.from({ length: count }, (_, i) => `k${from + i}k${'aeimlowt'.slice(0, (i * 7) % 9)}`).join(' ') }] });
const tallRow = (count, rows, { header = false, note = false, after = [] } = {}) => {
  let from = 1000;
  const para = (n) => words(n, (from += 1000)), cell = (content) => ({ type: 'tableCell', content: [content] });
  const above = [para(40), para(40)], body = rows.map((n) => ({ type: 'tableRow', content: [cell(para(n)), cell(para(2))] }));
  if (header) body.unshift({ type: 'tableRow', content: [0, 1].map(() => cell({ type: 'paragraph', content: [{ type: 'text', text: 'Head' }] })) });
  if (note) above[0].content.push({ type: 'noteRef', attrs: { id: 'n1', kind: 'footnote' } });
  const content = [...above, { type: 'columns', attrs: { count, gapCm: 1 }, content: [{ type: 'table', attrs: header ? { repeatHeader: 1 } : {}, content: body }, ...after.map(para)] }, para(40), para(40)];
  if (note) content.push({ type: 'notes', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote' }, content: para(30).content }] });
  return { type: 'doc', content };
};
const TALL = {
  'a row the rest of the page is too low for, in three columns under a repeated header': () => tallRow(3, [147, 30, 8], { header: true }),
  'rows, in two columns': () => tallRow(2, [135, 20, 20, 20, 20, 20, 20]),
  'a second one and text, above a footnote': () => tallRow(2, [155, 155], { header: true, note: true, after: [50, 50] }),
  'text, in two columns': () => tallRow(2, [135], { after: [50, 50, 50, 50] }),
};
async function checkTallRows({ page, check, only }) {
  for (const [name, make] of Object.entries(TALL).filter(([n]) => `below a tall row: ${n}`.includes(only))) {
    await open(page, make());
    const s = await state(page), { heads, row } = await headed(page), total = JSON.stringify(make()).match(/k\d+k/g).length;
    await page.waitForTimeout(500);
    check(!s.off && !s.over && Object.keys(s.at).length === total && row.length > 1 && JSON.stringify((await state(page)).at) === JSON.stringify(s.at), `every word stands on a page and rests, below a tall row: ${name} (${JSON.stringify({ off: s.off, over: s.over, sheets: s.sheets, row })})`);
    if (heads.some(Boolean)) check(row[0] === 0 && heads[0] === 2, `the header stands with the tall row on the page it starts on: ${name} (${JSON.stringify({ heads, row })})`);
  }
}

export async function checkLongNotes({ page, check, only = '' }) {
  if (!only) await checkWhole({ page, check });
  await checkTallRows({ page, check, only });
  for (const [name, make] of Object.entries(DOCS).filter(([n]) => n.includes(only))) {
    await open(page, make(), name.includes('deletions hidden') ? 'none' : 'all', PAPER[name]);
    const s = await state(page), { at, ...told } = s;
    check(!s.off && !s.over && s.ordered && s.parts.length > 1 && s.parts.every((p, i) => p === s.parts[0] + i + (name.includes('blank') && i ? 1 : 0)), `a long footnote goes on over the pages, clear of their text: ${name} (${JSON.stringify(told)})`);
    check(s.ruled && Math.max(...s.feet) - Math.min(...s.feet) < 20 && s.ids.every((ids) => new Set(ids).size === ids.length), `each part stands at its page's foot below a line: ${name} (${s.feet})`);
    // Where rows pass over the pages of the rest, the vector PDF sets them on the first one still.
    if (page.context().browser().browserType().name() === 'chromium' && !name.includes('may not part')) {
      const sheet = await page.context().browser().newPage({ serviceWorkers: 'block' }), body = await vectorHtml(page), pdf = {};
      await sheet.route('**/print-page', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body }));
      await sheet.goto(new URL('/print-page', page.url()).href, { waitUntil: 'load' });
      await sheet.evaluate(() => document.fonts.ready);
      const pages = pdfPages(await sheet.pdf({ preferCSSPageSize: true }));
      await sheet.close();
      pages.forEach(({ text }, i) => { for (const m of text.matchAll(/k(\d+)k/g)) pdf[m[1]] = pdf[m[1]] ? 'twice' : i + 1; });
      const wrong = Object.keys(at).filter((w) => pdf[w] !== at[w]);
      check(pages.length === s.sheets && !wrong.length, `the vector PDF parts the note as the page does: ${name} (${JSON.stringify({ pages: [s.sheets, pages.length], wrong: wrong.length, first: wrong.slice(0, 3).map((w) => [w, at[w], pdf[w]]) })})`);
      if (name.includes('higher than') && name.includes('repeated header')) {
        const { heads, row } = await headed(page), printed = pages.map(({ text }) => (text.match(/Head/g) ?? []).length);
        check(row.length > 2 && row.every((p) => heads[p]) && JSON.stringify(printed) === JSON.stringify(heads), `the header stands on every page of the row, in the PDF too: ${name} (${JSON.stringify({ row, heads, printed })})`);
      }
    }
    if (name.startsWith('a formula')) {
      // The note's hang drew it over the word before.
      const least = await page.evaluate((host) => Math.min(...[...document.querySelectorAll(`${host} .note .formula`)].map((f) => f.querySelector('math').getBoundingClientRect().left - f.getBoundingClientRect().left)), HOST);
      check(least > -1, `a formula in a note stands in its own box (${least})`);
    }
    if (name === 'shaded') await copied(page, check);
    if (['over three pages', 'from A4 on to A5'].includes(name)) await viewed(page, check, name, at);
    if (name === 'in two columns, from the first') {
      const early = Object.keys(at).filter((w) => at[w] === 1 && +w < 50_000);
      check(await clicked(page, early[8]), 'a click in a column above the note lands there');
      await page.keyboard.type('typed words that push the line of the note on '.repeat(6), { delay: 15 });
      await settle(page, true);
      const typed = await state(page), cuts = () => page.evaluate((host) => JSON.stringify([...document.querySelectorAll(`${host} > .columns-node`)].map((el) => [el.offsetTop, el.offsetHeight, el.textContent.length])), HOST), held = await cuts();
      await page.waitForTimeout(1500);
      check(!typed.off && !typed.over && typed.ordered && held === await cuts() && JSON.stringify((await state(page)).at) === JSON.stringify(typed.at), `typed in above, the columns part anew and rest (${JSON.stringify({ off: typed.off, over: typed.over, parts: typed.parts })})`);
    }
    if (name === 'from A4 on to A5') {
      // Where it goes is told by its own section's width: taken short it widens, and back it is as before.
      const told = JSON.stringify(at), long = await page.evaluate((host) => document.querySelector(host).editor.getJSON(), HOST);
      for (const cut of [150, 0]) {
        await page.evaluate(([host, long, cut]) => {
          const { editor } = document.querySelector(host), body = structuredClone(long);
          if (cut) { const [text] = body.content.at(-1).content[0].content; text.text = text.text.split(' ').slice(0, cut).join(' '); }
          editor.commands.setContent(body);
        }, [HOST, long, cut]);
        await settle(page, true);
        const now = await state(page);
        if (cut) check(!now.off && now.parts.length === 1 && !await page.evaluate((host) => document.querySelector(`${host} .note[style*="note-cut"]`), HOST), `taken short, it has its section's width (${now.parts})`);
        else check(JSON.stringify(now.at) === told, 'long again, it stands as before');
      }
    }
    if (name !== 'over three pages') continue;
    await checkCutCaret({ page, check }, at);
    const second = Object.keys(at).filter((w) => at[w] === s.parts[1]), body = second.filter((w) => +w < 50_000), rest = second.filter((w) => +w >= 50_000);
    check(await clicked(page, body[3]), 'a click on the text between two parts of a note lands in the text');
    check(await clicked(page, rest[30]), 'a click in the part that goes on lands in the note');
    await page.keyboard.type('typed words that push the rest of the note on '.repeat(4), { delay: 0 });
    await settle(page, true);
    const typed = await state(page);
    check(!typed.off && !typed.over && typed.ordered && typed.parts.length === s.parts.length, `typed in, it parts anew (${JSON.stringify({ off: typed.off, over: typed.over, parts: typed.parts })})`);
    check(await clicked(page, Object.keys(at).filter((w) => at[w] === 1 && +w < 50_000)[8]), 'a click above the note lands in the text');
    await page.keyboard.type('typed words above the note that push its line down '.repeat(5), { delay: 0 });
    await settle(page, true);
    const pushed = await state(page);
    await page.waitForTimeout(500);
    check(!pushed.off && !pushed.over && pushed.ordered && JSON.stringify((await state(page)).at) === JSON.stringify(pushed.at), `typed in above, the note keeps to the pages and the layout rests (${JSON.stringify({ off: pushed.off, over: pushed.over, parts: pushed.parts })})`);
    for (let i = 0; i < 8; i++) {
      if (!await page.evaluate((host) => document.querySelector(host).textContent.includes('typed words'), HOST)) break;
      await page.evaluate((host) => document.querySelector(host).editor.commands.undo(), HOST);
    }
    await settle(page, true);
    const back = await state(page);
    check(JSON.stringify(back.at) === JSON.stringify(at), 'taken back, every word stands on its page again');
  }
}

// At a page's last line, of the text and of a note, the end key keeps the caret on that line and in view, the start
// key at the next page's first one; what is typed or composed there goes between the two words.
async function checkCutCaret({ page, check }, at) {
  const cuts = [(w) => +w < 50_000, (w) => +w >= 50_000].map((of) => { const own = Object.keys(at).filter(of), i = own.findIndex((w, i) => i && at[w] > at[own[i - 1]] && +w === +own[i - 1] + 1); return [own[i - 1], own[i]]; });
  const [END, HOME] = MOD === 'Meta' ? ['Meta+ArrowRight', 'Meta+ArrowLeft'] : ['End', 'Home'];
  const text = () => page.evaluate((host) => document.querySelector(host).editor.state.doc.textContent, HOST), whole = await text();
  const drawn = (word) => page.evaluate(([host, word]) => {
    const { focusNode: n, focusOffset: o } = getSelection(), range = document.createRange(), view = document.querySelector('.editor').getBoundingClientRect();
    if (n.nodeType !== 3) return 'beside the gap';
    range.setStart(n, o ? o - 1 : 0); range.setEnd(n, o || 1);
    const at = [...range.getClientRects()].at(-1);
    for (let t, w = document.createTreeWalker(document.querySelector(host), NodeFilter.SHOW_TEXT); (t = w.nextNode());) {
      const i = t.data.indexOf(`k${word}k`);
      if (i < 0) continue;
      range.setStart(t, i); range.setEnd(t, i + 5);
      const r = range.getBoundingClientRect();
      return Math.abs(r.top - at.top) > 4 ? 'another line' : r.top < view.top || r.bottom > view.bottom ? 'out of view' : 'there';
    }
  }, [HOST, word]);
  for (const [last, first] of cuts) {
    for (const [key, word] of [[END, last], [HOME, first]]) {
      const go = async () => { const ok = await clicked(page, word); await page.keyboard.press(key); await page.waitForTimeout(200); return ok; };
      const went = await go();
      // ProseMirror writes a caret behind an uneditable element anew in WebKit, on the next page.
      if (key === END && page.context().browser().browserType().name() !== 'webkit') { const where = await drawn(word); check(went && where === 'there', `the end key at a page's last line stays on it (k${word}k: ${where})`); }
      const cdp = page.context().browser().browserType().name() === 'chromium' && await page.context().newCDPSession(page);
      for (const by of ['typed', ...(cdp ? ['composed'] : [])]) {
        if (by === 'composed') {
          await go();
          for (const t of ['z', 'zq', 'zqz']) { await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length }); await page.waitForTimeout(60); }
          await cdp.send('Input.insertText', { text: 'zqz' });
        } else await page.keyboard.type('zqz', { delay: 20 });
        await settle(page, true);
        const now = await text(), i = now.indexOf('zqz');
        check(now.length === whole.length + 3 && new RegExp(`k${last}k\\w* zqzk${first}k`).test(now), `${by} there, letters stand between the two pages (${key}: "${now.slice(i - 12, i + 12)}")`);
        for (let n = 0; n < 5 && await text() !== whole; n++) await page.evaluate((host) => document.querySelector(host).editor.commands.undo(), HOST);
        await settle(page, true);
      }
    }
  }
}

// On A4 behind a section too low for it, a note that fits its page stays whole.
async function checkWhole({ page, check }) {
  // Lines that the columns' average had room for, but not their ends, were cut off beside the last one.
  await open(page, columned(doc(18, 60, { foot: 2, long: 9 }), 0, 18, 3));
  const short = await state(page);
  check(!short.off && !short.over, `three columns above short footnotes show every word (${JSON.stringify({ off: short.off, over: short.over })})`);
  await open(page, section(text(18, 60, 6, 440), 4), 'all', ['landscape', PORTRAIT]);
  const s = await state(page), gaps = await page.evaluate((host) => document.querySelectorAll(`${host} [data-note-gap]`).length, HOST);
  check(!s.off && !s.over && s.parts.length === 1 && !gaps, `a footnote that fits its own section's page stays whole (${JSON.stringify({ off: s.off, parts: s.parts, gaps })})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker(), port = Number(process.env.DOM_PORT ?? 4840), proc = await previewServer(port);
  const { browser, page, pageErrors } = await openApp(port);
  collectErrors(page, pageErrors);
  try {
    await page.goto(`http://localhost:${port}/`);
    await checkLongNotes({ page, check, only: process.argv[2] });
    check(!pageErrors.length, `no page error (${pageErrors.slice(0, 2)})`);
  } finally { await browser.close(); if (proc) process.kill(-proc.pid); }
  process.exit(failures.length ? 1 : 0);
}
