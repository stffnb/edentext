// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Incremental layout equals a fresh one. Every pass of the page and column layout may keep
// what an earlier one placed (a layout key, a plan per node, decorations mapped through an
// edit, an announcement readers measure on), and each such shortcut is right only while its
// key holds everything the result depends on. So: a seeded series of edits around a page
// break (typed, pasted, deleted, moved, undone; paragraph settings, lists, page and section
// breaks, notes, pictures, rows, columns, merged cells, Replace All, recorded changes, zoom,
// a section's page) and after each, every text the pages paint, every picture, text box,
// table cell, table-break band and header or footer zone must stand where a second tab,
// handed the same document afresh, paints it; and the edited tab must keep the page's own
// rule (pageBreaks' debug problems: no line in a gap or a margin). Twelve documents at 111%
// and 100%, then every kind of edit once ('tour'), print and PDF after edits ('print'), the
// split view ('split'), a face landing after the columns were planned ('fontLate'), a layout
// healed without an edit ('heal'), layout changes without an edit ('triggers'), a section
// losing lines above its cut ('columnsPull'), a block let back beside a float ('besideFloat') and text typed past a section's page
// ('columnsTyping'). The second tab is handed the document as a file
// holds it (`whole`).
// run.mjs calls it; alone: `DOM_PORT=n node tests/dom/layoutConsistency.mjs`. CONSISTENCY_ONLY=name
// runs one document or part; CONSISTENCY_STEPS=n and CONSISTENCY_SEEDS=1,2,3 widen the series
// (the hunt, docs/headless-testing.md); CONSISTENCY_ZOOM=n one zoom for all; CONSISTENCY_DUMP=dir
// keeps a failing step's document (and the one before it); CONSISTENCY_LOG=1 names every step;
// CONSISTENCY_FROM=k reopens the edited tab before step k; CONSISTENCY_DOC=path runs a document
// of one's own, masked.
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { checker, collectErrors, openApp, previewServer, settle, MOD } from '../browser.mjs';

const ED = '.tiptap-host .tiptap';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNgYGD4z8DAwMAAAAwAAX+7vSkAAAAASUVORK5CYII=';

const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
const para = (t, attrs = {}, extra = []) => ({ type: 'paragraph', attrs, content: [text(t), ...extra] });
const field = { type: 'pageNumber' };
const cell = (t, type = 'tableCell') => ({ type, attrs: { colspan: 1, rowspan: 1 }, content: [para(t)] });
const ring = (color) => ({ color, line: 'solid', widthPt: 1.5, paddingCm: 0.3 });
const numbers = (own) => ({ on: true, interval: 1, distanceCm: 0.5, restart: 'continuous', countEmpty: true, ...own });
const zone = (...content) => ({ type: 'doc', content: content.map((c) => ({ type: 'paragraph', content: c })) });

// Page borders by place and pages, a page each but for C1 below B2: only B and C have a header, E a blank one.
const borderPlaces = () => {
  const edge = (color, pages) => ({ color, widthPt: 1.5, paddingCm: 0.85, from: 'page', pages });
  const zoned = { header: zone([text('Head')]), distances: { header: 0.5, footer: 1.25 } };
  return {
    doc: { type: 'doc', content: [para('A1'), para('A2', { breakBefore: 'page' }), para('B1', { sectionBreak: true, breakBefore: 'page' }), para('B2', { breakBefore: 'page' }),
      para('C1', { sectionBreak: true }), para('C2', { breakBefore: 'page' }), para('D1', { sectionBreak: true, breakBefore: 'page' }), para('D2', { breakBefore: 'page' }),
      para('E1', { sectionBreak: true, breakBefore: 'page' })] },
    store: {
      'edentext-page-decor': JSON.stringify({ background: null, border: edge('#ff0000', 'first'), watermark: null, picture: null }),
      'edentext-hf-sections': JSON.stringify([
        { ...zoned, border: { color: '#0000ff', widthPt: 6, paddingCm: 0.1 } },
        { ...zoned, border: edge('#00aa00', 'first') },
        { border: edge('#00aa00', 'rest') },
        { distances: zoned.distances, border: { color: '#0000ff', widthPt: 6, paddingCm: 0.1, blankHeader: true } },
      ]),
    },
  };
};

// Each document: its body, the stored page setup it opens with, and the blocks the edits
// work on ('top': the body's blocks; 'rows': the table's rows; 'cols': the columns section's).
const DOCS = {
  paragraphs: () => ({
    doc: {
      type: 'doc',
      content: Array.from({ length: 64 }, (_, i) => {
        if (i === 30) return { type: 'heading', attrs: { level: 2 }, content: [text(`Heading ${i}`)] };
        if (i === 41) return para(`Kept lines ${i} `.repeat(14), { keepLines: true });
        return para(`Line ${i} `, i % 6 === 0 ? { keepNext: true } : {}, i % 4 === 0 ? [text(' page '), field] : []);
      }),
    },
    scope: 'top',
  }),
  table: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 6 }, (_, i) => para(`Intro ${i}`)),
        { type: 'table', attrs: { repeatHeader: true }, content: [
          { type: 'tableRow', content: ['Alpha', 'Beta', 'Gamma'].map((t) => cell(t, 'tableHeader')) },
          ...Array.from({ length: 60 }, (_, i) => ({ type: 'tableRow', content: [cell(`a${i}`), cell(`b${i}`), cell(`c${i} `, 'tableCell')] })),
        ] },
        para('After the table'),
      ],
    },
    scope: 'rows',
  }),
  columns: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 30 }, (_, i) => para(`Before ${i}`)),
        { type: 'columns', attrs: { count: 2 }, content: Array.from({ length: 70 }, (_, i) => para(`Col ${i}`, {}, i % 9 === 0 ? [text(' p'), field] : [])) },
        ...Array.from({ length: 6 }, (_, i) => para(`End ${i}`)),
      ],
    },
    scope: 'cols',
  }),
  sections: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 56 }, (_, i) => para(`Portrait ${i}`, {}, i % 5 === 0 ? [text(' p'), field] : [])),
        para('Wide 0', { breakBefore: 'page', sectionBreak: true }),
        ...Array.from({ length: 50 }, (_, i) => para(`Wide ${i + 1}`, {}, i % 5 === 0 ? [text(' p'), field] : [])),
      ],
    },
    store: {
      'edentext-hf-sections': JSON.stringify([{}, { orientation: 'landscape', pageNumberStart: 7 }]),
      'edentext-hf-different-first': 'true',
      'edentext-hf-odd-even': 'true',
      'edentext-header': JSON.stringify(zone([text('Odd head '), field])),
      'edentext-header-first': JSON.stringify(zone([text('First head')])),
      'edentext-header-even': JSON.stringify(zone([text('Even head '), field])),
      'edentext-footer': JSON.stringify(zone([text('Foot '), field])),
    },
    scope: 'top',
  }),
  // Paragraphs of several lines: the break splits one, two lines kept on either side.
  lines: () => ({
    doc: { type: 'doc', content: Array.from({ length: 24 }, (_, i) => para(`Long ${i} words `.repeat(i % 3 ? 22 : 9))) },
    scope: 'top',
  }),
  // Pictures floated beside their text near the break, and line numbers counted per page.
  frames: () => ({
    doc: {
      type: 'doc',
      content: Array.from({ length: 60 }, (_, i) => (i % 7 === 5
        ? { type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 90, height: 60, wrap: 'left' } }, text(`Beside ${i} `.repeat(6))] }
        : para(`Framed ${i}`))),
    },
    store: { 'edentext-line-numbering': JSON.stringify({ on: true, interval: 1, distanceCm: 0.5, restart: 'page', countEmpty: true }) },
    scope: 'top',
  }),
  // Sections with their own page border, line numbers and direction: one opening mid-page, one
  // with neither, one of columns filling from the right.
  sectionLooks: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 60 }, (_, i) => para(`A${i + 1}`)),
        ...Array.from({ length: 50 }, (_, i) => para(`B${i + 1}`, i ? {} : { sectionBreak: true })),
        ...Array.from({ length: 6 }, (_, i) => para(`C${i + 1}`, i ? {} : { sectionBreak: true, breakBefore: 'page' })),
        { type: 'columns', attrs: { count: 2 }, content: Array.from({ length: 130 }, (_, i) => para(`D${i + 1}`, i ? {} : { sectionBreak: true, breakBefore: 'page' })) },
      ],
    },
    store: {
      'edentext-page-decor': JSON.stringify({ background: null, border: ring('#ff0000'), watermark: null, picture: null }),
      'edentext-line-numbering': JSON.stringify(numbers({})),
      'edentext-header': JSON.stringify(zone([text('Head '), field])),
      'edentext-hf-sections': JSON.stringify([
        { border: ring('#0000ff'), lineNumbering: numbers({ interval: 2, distanceCm: 1, restart: 'section', start: 5 }) },
        { border: false, lineNumbering: numbers({ on: false }) },
        { border: ring('#00aa00'), lineNumbering: numbers({ restart: 'page', start: 3 }), rtl: true },
      ].map((s) => ({ header: zone([text('Head '), field]), ...s }))),
    },
    scope: 'top',
  }),
  // A section with zones, margins and a number of its own opening near a page's foot, and one
  // below it on the next: edits move their start on to the next page and back.
  midPageZones: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 36 }, (_, i) => para(`A${i + 1}`)),
        ...Array.from({ length: 60 }, (_, i) => para(`B${i + 1} ${'words '.repeat(i ? 1 : 60)}`, i ? {} : { sectionBreak: true })),
        ...Array.from({ length: 60 }, (_, i) => para(`C${i + 1}`, i ? {} : { sectionBreak: true })),
      ],
    },
    store: {
      'edentext-header': JSON.stringify(zone([text('One '), field])),
      'edentext-hf-sections': JSON.stringify([
        { header: zone([text('Two '), field], [text('second')], [text('third')], [text('fourth')]), headerFirst: zone([text('Title '), field]),
          differentFirstPage: true, pageNumberStart: 10, margins: { top: 3, bottom: 3, left: 2, right: 2 } },
        { header: zone([text('Three '), field]) },
      ]),
    },
    scope: 'top',
  }),
  notes: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 70 }, (_, i) => para(`Noted ${i}`, {}, i % 5 === 3 ? [{ type: 'noteRef', attrs: { id: `n${i}`, kind: 'footnote' } }] : [])),
        { type: 'noteSection', content: Array.from({ length: 70 }, (_, i) => i)
          .filter((i) => i % 5 === 3)
          .map((i) => ({ type: 'note', attrs: { id: `n${i}`, kind: 'footnote' }, content: [text(`Note of ${i}`)] })) },
      ],
    },
    scope: 'top',
  }),
  // Rows of several lines, some kept whole on one page.
  tallRows: () => ({
    doc: {
      type: 'doc',
      content: [
        para('Before the table'),
        { type: 'table', content: Array.from({ length: 24 }, (_, i) => ({ type: 'tableRow', attrs: i % 3 === 1 ? { cantSplit: true } : {},
          content: [cell(`Row ${i} `.repeat(i % 2 ? 30 : 8)), cell(`b${i}`)] })) },
        para('After the table'),
      ],
    },
    scope: 'rows',
  }),
  // A table in some of the outer table's cells.
  nested: () => ({
    doc: {
      type: 'doc',
      content: [{ type: 'table', content: Array.from({ length: 40 }, (_, i) => ({ type: 'tableRow', content: [
        i % 4 === 2
          ? { type: 'tableCell', attrs: { colspan: 1, rowspan: 1 }, content: [para(`Outer ${i}`), { type: 'table', content: [0, 1, 2].map((j) => ({ type: 'tableRow', content: [cell(`in${i}.${j}`), cell(`x${j}`)] })) }] }
          : cell(`Outer ${i}`),
        cell(`o${i}`),
      ] })) }],
    },
    scope: 'rows',
  }),
  // One list across the page break.
  list: () => ({
    doc: { type: 'doc', content: [para('Intro'), { type: 'bulletList', content: Array.from({ length: 70 }, (_, i) => ({ type: 'listItem', content: [para(`Item ${i}`)] })) }] },
    scope: 'items',
  }),
  // Text boxes beside and between lines near the break.
  boxes: () => ({
    doc: {
      type: 'doc',
      content: Array.from({ length: 60 }, (_, i) => (i % 8 === 6
        ? { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 150, height: 70, wrap: i % 16 === 6 ? 'left' : 'topBottom' }, content: [para(`Box ${i}`)] }, text(`Boxed ${i} `.repeat(5))] }
        : para(`Plain ${i}`))),
    },
    scope: 'top',
  }),
  endnotes: () => ({
    doc: {
      type: 'doc',
      content: [
        ...Array.from({ length: 50 }, (_, i) => para(`Ended ${i}`, {}, i % 4 === 1 ? [{ type: 'noteRef', attrs: { id: `e${i}`, kind: 'endnote' } }] : [])),
        { type: 'noteSection', content: Array.from({ length: 50 }, (_, i) => i).filter((i) => i % 4 === 1)
          .map((i) => ({ type: 'note', attrs: { id: `e${i}`, kind: 'endnote' }, content: [text(`Endnote of ${i} `.repeat(i % 8 === 1 ? 12 : 1))] })) },
      ],
    },
    scope: 'top',
  }),
};

// A document of one's own (a debug dump's or a JSON file), its letters and digits masked in
// memory: CONSISTENCY_DOC=path. The edits work on its first table's rows, else its blocks.
if (process.env.CONSISTENCY_DOC) {
  const raw = JSON.parse(readFileSync(process.env.CONSISTENCY_DOC, 'utf8'));
  const mask = (n) => (Array.isArray(n) ? n.map(mask) : n && typeof n === 'object'
    ? Object.fromEntries(Object.entries(n).map(([k, v]) => [k, k === 'text' && typeof v === 'string' ? v.replace(/\p{L}/gu, 'x').replace(/\p{N}/gu, '0') : mask(v)]))
    : n);
  const doc = mask(raw.doc ?? raw);
  for (const k of Object.keys(DOCS)) delete DOCS[k];
  DOCS.own = () => ({ doc, scope: doc.content.some((n) => n.type === 'table') ? 'rows' : 'top' });
}

// mulberry32: the same series on every run and engine.
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Runs in the page: every painted text's line box and every table-break band, by sheet,
// in document px from the sheet's corner.
function painted(pane = 0) {
  const paper = document.querySelectorAll('.paper')[pane];
  const sheets = [...paper.querySelectorAll('.page-sheet')];
  const rects = sheets.map((s) => s.getBoundingClientRect());
  const scale = rects[0].width / sheets[0].offsetWidth;
  const place = (r) => {
    const cy = r.top + r.height / 2;
    let p = rects.findIndex((s) => cy >= s.top - 1 && cy <= s.bottom + 1);
    const s = rects[p] ?? rects[0];
    return { p, x: Math.round((r.left - s.left) / scale), y: Math.round((r.top - s.top) / scale) };
  };
  const seen = (el) => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : !!el.getClientRects().length);
  const out = [];
  const walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.nodeValue.trim();
    if (!t || !seen(n.parentElement)) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      out.push({ t: t.slice(0, 24), ...place(r) });
    }
  }
  // Boxes by their rectangle: table-break bands, pictures, text boxes and groups, every
  // table cell (where its borders stand), and the header and footer zones as drawn.
  const boxes = [
    ['<band>', '.table-break-band'],
    ['<img>', '.tiptap-host .tiptap img'],
    ['<box>', '.tiptap-host .tiptap .textbox-node, .tiptap-host .tiptap .frame-group'],
    ['<cell>', '.tiptap-host .tiptap td, .tiptap-host .tiptap th'],
    ['<hf>', '.hf-layer .hf-zone'],
    ['<border>', '.page-border'],
  ];
  for (const [t, sel] of boxes) {
    for (const b of paper.querySelectorAll(sel)) {
      const r = b.getBoundingClientRect();
      if (r.height > 0 && seen(b)) out.push({ t: t === '<border>' ? `<border ${b.style.borderColor}>` : t, ...place(r), h: Math.round(r.height / scale), w: Math.round(r.width / scale) });
    }
  }
  out.sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x || (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  return { sheets: sheets.length, items: out };
}

// Runs in the page: each sheet's border colour, each paragraph's sheet and line number with its
// distance from the text ('-' = none), and where the zones and columns stand on their sheet.
function looks() {
  const sheets = [...document.querySelectorAll('.paper .page-sheet')].map((s) => s.getBoundingClientRect());
  const sheetOf = (r) => sheets.findIndex((s) => r.top + r.height / 2 >= s.top && r.top + r.height / 2 <= s.bottom);
  const box = (el) => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect(); };
  const mid = (r) => r.top + r.height / 2;
  const borders = sheets.map(() => 'none');
  for (const b of document.querySelectorAll('.page-border')) borders[sheetOf(b.getBoundingClientRect())] = b.style.borderColor;
  const marks = [...document.querySelectorAll('.line-number')].map((m) => ({ t: m.textContent, r: m.getBoundingClientRect() }));
  const lines = {};
  for (const p of document.querySelectorAll('.tiptap-host .tiptap p')) {
    const r = box(p), side = r.left > sheets[0].left + sheets[0].width / 2 ? 'right' : 'left';
    const m = marks.filter((k) => Math.abs(mid(k.r) - mid(r)) < 3).map((k) => (p.closest('.columns-node') ? k.t : `${k.t}@${Math.round(r.left - k.r.right)}`));
    lines[p.textContent] = `p${sheetOf(r) + 1} ${p.closest('.columns-node') ? `${side} ` : ''}${m.join('/') || '-'}`;
  }
  const heads = [...document.querySelectorAll('.hf-layer .hf-header p')].map((p) => (box(p).left > sheets[0].left + sheets[0].width / 2 ? 'right' : 'left'));
  return { borders, lines, heads };
}

// The document as a file holds it: the column flow's page cuts joined again (adjacent
// sections of equal columns one section, a paragraph or table cut at a page one block), so
// the fresh tab cuts its sections itself instead of keeping the cuts the edits left. Columns
// that open a section stay apart: amid columns no block opens one, and setContent drops the break.
function whole(doc) {
  const opens = (b) => b.attrs?.sectionBreak === true || (['columns', 'bulletList', 'orderedList', 'listItem'].includes(b.type) && !!b.content?.length && opens(b.content[0]));
  const same = (a, b) => ['count', 'gapCm', 'separator'].every((k) => (a.attrs?.[k] ?? null) === (b.attrs?.[k] ?? null));
  const content = [];
  for (const b of doc.content ?? []) {
    const prev = content[content.length - 1];
    if (b.type === 'columns' && prev?.type === 'columns' && same(prev, b) && !opens(b)) content[content.length - 1] = { ...prev, content: [...prev.content, ...b.content] };
    else content.push(b);
  }
  const join = (blocks) => blocks.reduce((out, b) => {
    const prev = out[out.length - 1];
    if (b.attrs?.joinPrev && prev?.type === b.type) out[out.length - 1] = { ...prev, content: [...(prev.content ?? []), ...(b.content ?? [])] };
    else out.push(b);
    return out;
  }, []);
  return { ...doc, content: join(content).map((b) => (b.type === 'columns' ? { ...b, content: join(b.content) } : b)) };
}

// What the two tabs paint differently, a few entries of it; '' when nothing.
function differences(a, b) {
  const out = [];
  if (a.sheets !== b.sheets) out.push(`${a.sheets} sheets, afresh ${b.sheets}`);
  const key = (i) => `${i.t}@${i.p}`;
  const unmatched = [...b.items];
  for (const i of a.items) {
    const k = unmatched.findIndex((j) => key(j) === key(i) && Math.abs(j.x - i.x) <= 2 && Math.abs(j.y - i.y) <= 2
      && Math.abs((j.h ?? 0) - (i.h ?? 0)) <= 2 && Math.abs((j.w ?? 0) - (i.w ?? 0)) <= 2);
    if (k >= 0) unmatched.splice(k, 1);
    else out.push(`"${i.t}" p${i.p + 1} ${i.x},${i.y}${i.h ? ` ${i.w}x${i.h}` : ''} drawn`);
    if (out.length > 4) break;
  }
  for (const j of unmatched.slice(0, Math.max(0, 6 - out.length))) out.push(`"${j.t}" p${j.p + 1} ${j.x},${j.y}${j.h ? ` ${j.w}x${j.h}` : ''} afresh`);
  return out.join('; ');
}

// The edited tab's blocks of a scope, each with its start position, and the index of the
// first one on the second sheet (the page break the edits gather around).
function blocksOf(scope) {
  const e = document.querySelector('.tiptap-host .tiptap').editor;
  const doc = e.state.doc;
  const list = [];
  if (scope === 'top') doc.forEach((n, off) => { if (n.type.name !== 'noteSection') list.push({ pos: off, size: n.nodeSize }); });
  else {
    doc.descendants((n, pos) => {
      if (list.length) return false;
      if ((scope === 'rows' && n.type.name === 'table') || (scope === 'cols' && n.type.name === 'columns') || (scope === 'items' && n.type.name === 'bulletList')) {
        n.forEach((c, off) => list.push({ pos: pos + 1 + off, size: c.nodeSize }));
        return false;
      }
      return true;
    });
  }
  const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
  let at = list.findIndex((b) => {
    const el = e.view.nodeDOM(b.pos);
    if (!(el instanceof HTMLElement)) return false;
    const r = el.getBoundingClientRect();
    return sheets.length > 1 && r.top >= sheets[1].top - 1;
  });
  if (at < 0) at = Math.floor(list.length / 2);
  const section = scope === 'top' ? list.findIndex((b) => doc.nodeAt(b.pos)?.attrs.sectionBreak === true) : -1;
  return { blocks: list.map((b) => b.pos), at, section };
}

// The first text position in the block at pos (a row's first cell, a list item's paragraph).
function textIn([sel, pos]) {
  const doc = document.querySelector(sel).editor.state.doc;
  const node = doc.nodeAt(pos);
  if (!node || node.isTextblock) return pos + 1;
  let at = null;
  node.descendants((c, off) => {
    if (at !== null) return false;
    if (c.isTextblock) { at = pos + 1 + off + 1; return false; }
    return true;
  });
  return at ?? pos + 1;
}

// The page's own rule for where text may stand (pageBreaks' debug problems: no block, row or
// line in a gap between sheets or a margin of the text area), whatever a fresh layout says.
function pageProblems(sel) {
  const snap = document.querySelector(sel).pageBreakDebug?.();
  if (!snap) return ['no page-break snapshot'];
  // A pass that kept the layout of an edit leaves its snapshot older than the document: said, not a fault.
  return snap.problems.some((p) => !p.startsWith('the document changed after')) ? snap.problems : [];
}

// What the edits do. Each gets the tab, the block's position, its first text position and a
// counter; the ones on a table's rows read 'pos' as the row's.
// A ribbon command; one the ribbon offers disabled where the caret is (a section break in a
// columns section) is not an edit there: its reason comes back.
const ribbon = async (tab, tabId, cmd, item) => {
  await tab.click(`#ribbon-tab-${tabId}`);
  await tab.click(`[data-cmd="${cmd}"]`);
  if (!item) return;
  if (await tab.locator(item).first().isDisabled()) { await tab.keyboard.press('Escape'); return 'disabled here'; }
  await tab.click(item);
};
const run = (tab, fn, ...args) => tab.evaluate(([sel, src, args]) => {
  const e = document.querySelector(sel).editor;
  return new Function('e', 'args', src)(e, args);
}, [ED, `return (${fn})(e, ...args)`, args]);
// The block's paragraph or heading around a text position.
const blockAt = `(e, at) => { const $p = e.state.doc.resolve(at); return { pos: $p.before(), node: $p.parent }; }`;
const nearest = (type) => `(e, pos, attr) => { let best = null;
  e.state.doc.descendants((n, p) => { if (n.type.name === '${type}' && (!attr || n.attrs[attr]) && (best === null || Math.abs(p - pos) < Math.abs(best.pos - pos))) best = { pos: p, node: n }; });
  return best; }`;

const EDITS = {
  // A copy of a one-line block: its end, Enter, a text of the same length.
  enter: async ({ tab, end, n, focusAt }) => { await focusAt(end); await tab.keyboard.press('Enter'); await tab.keyboard.type(`New ${n}`); },
  paste: async ({ tab, end, n, focusAt }) => { await focusAt(end); await run(tab, (e, n) => e.view.pasteHTML(`<p>P${n}</p><p>Pasted ${n}</p>`), n); },
  delete: ({ tab, pos }) => run(tab, (e, pos) => e.view.dispatch(e.state.tr.delete(pos, pos + e.state.doc.nodeAt(pos).nodeSize)), pos),
  move: async ({ tab, at, rnd, focusAt }) => { await focusAt(at); await run(tab, (e, d) => e.commands.moveBlock(d), rnd() < 0.5 ? -1 : 1); },
  // One letter into the block's text: the same height, the pass's quickest way out.
  type: async ({ tab, at, focusAt }) => { await focusAt(at + 2); await tab.keyboard.type('x'); },
  // Text only, a line longer: the pass may skip a block's edit only while its height holds.
  grow: async ({ tab, at, rows, focusAt }) => { await focusAt(at + 1); await tab.keyboard.type(' grow'.repeat(rows ? 6 : 18)); },
  // In place, no position moves: the block's first two letters (a table's: its header row's,
  // which every page after the first repeats).
  replace: ({ tab, pos, rows }) => run(tab, (e, pos, rows) => {
    const from = rows ? e.state.doc.resolve(pos).before() + 4 : pos + 1;
    const was = e.state.doc.textBetween(from, from + 2);
    e.view.dispatch(e.state.tr.insertText(was === 'Zq' ? 'Yq' : 'Zq', from, from + 2));
  }, pos, rows),
  bold: ({ tab, pos, rows }) => run(tab, (e, pos, rows) => {
    const from = rows ? e.state.doc.resolve(pos).before() + 4 : pos + 1;
    e.chain().setTextSelection({ from, to: from + 2 }).toggleBold().run();
  }, pos, rows),
  undo: async ({ tab, at, focusAt }) => { await focusAt(at); await tab.keyboard.press(`${MOD}+z`); },
  redo: async ({ tab, at, focusAt }) => { await focusAt(at); await tab.keyboard.press(`${MOD}+Shift+z`); },
  // Paragraph settings in place, as the ribbon sets them.
  keepLines: ({ tab, at }) => run(tab, `(e, at) => { const b = (${blockAt})(e, at); e.view.dispatch(e.state.tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, keepLines: !b.node.attrs.keepLines })); }`, at),
  keepNext: ({ tab, at }) => run(tab, `(e, at) => { const b = (${blockAt})(e, at); e.view.dispatch(e.state.tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, keepNext: !b.node.attrs.keepNext })); }`, at),
  breakBefore: async ({ tab, at, focusAt }) => { await focusAt(at); await run(tab, (e) => e.commands.togglePageBreakBefore()); },
  align: async ({ tab, at, n, focusAt }) => { await focusAt(at); await run(tab, (e, a) => e.commands.setTextAlign(a), ['justify', 'center', 'right', 'left'][n % 4]); },
  fontSize: async ({ tab, at, n, focusAt }) => { await focusAt(at); await run(tab, (e, s) => e.commands.setBlockFontSize(s), ['16pt', null, '9pt'][n % 3]); },
  list: async ({ tab, at, focusAt }) => { await focusAt(at); await run(tab, (e) => e.commands.toggleBulletList()); },
  // A manual page break at a block's end, a section break before it, and one of either taken away.
  pageBreak: async ({ tab, end, focusAt }) => { await focusAt(end); await run(tab, (e) => e.commands.insertPageBreak()); },
  section: async ({ tab, at, n, focusAt }) => { await focusAt(at); return ribbon(tab, 'layout', 'breaks', `[data-cmd="sectionBreak-${['nextPage', 'continuous'][n % 2]}"]`); },
  unbreak: async ({ tab, pos, focusAt }) => {
    const b = await run(tab, `(e, pos) => { let best = null;
      e.state.doc.forEach((n, p) => { if (p > 0 && n.isTextblock && (n.attrs.breakBefore || n.attrs.sectionBreak) && (best === null || Math.abs(p - pos) < Math.abs(best - pos))) best = p; });
      return best; }`, pos);
    if (b === null) return 'no break';
    await focusAt(b + 1);
    await tab.keyboard.press('Backspace');
  },
  // The section's page as the ribbon sets it, with the caret in it.
  sectionSetup: async ({ tab, at, n, focusAt }) => {
    await focusAt(at);
    if (n % 2) return ribbon(tab, 'layout', 'orientation', `[data-cmd="orientation-${n % 4 === 1 ? 'landscape' : 'portrait'}"]`);
    return ribbon(tab, 'layout', 'margins', `[data-cmd="margins-${n % 4 === 2 ? 'narrow' : 'normal'}"]`);
  },
  // A footnote at a block's end with a line of text, one grown to several lines, one deleted.
  note: async ({ tab, end, n, focusAt }) => { await focusAt(end); await run(tab, (e) => e.commands.insertNote('footnote')); await tab.keyboard.type(`Note ${n}`); },
  noteGrow: async ({ tab, pos, focusAt }) => {
    const nt = await run(tab, `(e, pos) => { const n = (${nearest('note')})(e, pos); return n && { end: n.pos + n.node.nodeSize - 1 }; }`, pos);
    if (!nt) return 'no note';
    await focusAt(nt.end);
    await tab.keyboard.type(' more text'.repeat(14));
  },
  noteDelete: async ({ tab, pos }) => {
    const ok = await run(tab, `(e, pos) => { const r = (${nearest('noteRef')})(e, pos); return r ? e.commands.deleteNote(r.node.attrs.id) : false; }`, pos);
    if (!ok) return 'no note';
  },
  // A picture at a block's end, one resized, one wrapped another way.
  image: async ({ tab, end, n, focusAt }) => {
    await focusAt(end);
    await run(tab, (e, src, wrap) => e.commands.insertContent({ type: 'image', attrs: { src, width: 160, height: 110, wrap } }), PNG, ['inline', 'left', 'topBottom', 'right'][n % 4]);
  },
  imageSize: async ({ tab, pos }) => {
    const ok = await run(tab, `(e, pos) => { const i = (${nearest('image')})(e, pos); if (!i) return false;
      const k = i.node.attrs.width > 150 ? 0.6 : 1.7;
      return e.chain().setNodeSelection(i.pos).setImageAttrs({ width: Math.round(i.node.attrs.width * k), height: Math.round(i.node.attrs.height * k) }).run(); }`, pos);
    if (!ok) return 'no picture';
  },
  imageWrap: async ({ tab, pos, n }) => {
    const ok = await run(tab, `(e, pos, w) => { const i = (${nearest('image')})(e, pos); return i ? e.chain().setNodeSelection(i.pos).setImageWrap(w).run() : false; }`, pos, ['left', 'topBottom', 'inline', 'right', 'through'][n % 5]);
    if (!ok) return 'no picture';
  },
  // Every digit 1 the document has, one character longer, and back on the next time.
  replaceAll: ({ tab, n }) => run(tab, (e, grow) => {
    e.commands.setSearch({ term: grow ? '1' : '1#', matchCase: true, wholeWord: false, useRegex: false });
    e.commands.replaceAll(grow ? '1#' : '1');
    e.commands.clearSearch();
  }, n % 2 === 1),
  // Changes recorded (a word typed, a block deleted), then all accepted or rejected.
  track: async ({ tab, at, n, focusAt }) => {
    await ribbon(tab, 'review', 'trackChanges');
    await focusAt(at + 1);
    await tab.keyboard.type(' tracked words'.repeat(4));
    await focusAt(at);
    await tab.keyboard.press('Delete');
    await settle(tab, true, 30_000, 400);
    await ribbon(tab, 'review', n % 2 ? 'rejectAll' : 'acceptAll');
    await ribbon(tab, 'review', 'trackChanges');
  },
  zoom: async ({ tab, n }) => { await ribbon(tab, 'view', n % 2 ? 'zoomIn' : 'zoomOut'); },
  // A table's columns and cells.
  addCol: async ({ tab, at, focusAt }) => { await focusAt(at); await run(tab, (e) => e.commands.addColumnAfter()); },
  // Never the last two columns: the table would go, and the edits with it.
  deleteCol: async ({ tab, pos, at, focusAt }) => {
    if ((await run(tab, (e, pos) => e.state.doc.nodeAt(pos).childCount, pos)) < 3) return 'two columns';
    await focusAt(at);
    await run(tab, (e) => e.commands.deleteColumn());
  },
  merge: ({ tab, pos }) => run(tab, (e, pos) => {
    const row = e.state.doc.nodeAt(pos);
    if (!row || row.childCount < 2) return false;
    return e.chain().setCellSelection({ anchorCell: pos + 1, headCell: pos + 1 + row.child(0).nodeSize }).mergeCells().run();
  }, pos),
  split: async ({ tab, pos, focusAt }) => {
    const c = await run(tab, `(e, pos) => { let best = null;
      e.state.doc.descendants((n, p) => { if ((n.type.name === 'tableCell' || n.type.name === 'tableHeader') && (n.attrs.colspan > 1 || n.attrs.rowspan > 1) && (best === null || Math.abs(p - pos) < Math.abs(best - pos))) best = p; });
      return best; }`, pos);
    if (c === null) return 'no merged cell';
    await focusAt(c + 2);
    await run(tab, (e) => e.commands.splitCell());
  },
  rowHeight: async ({ tab, at, n, focusAt }) => { await focusAt(at); await run(tab, (e, h) => e.commands.setRowHeight(h), n % 2 ? 2.5 : null); },
  cantSplit: ({ tab, pos }) => run(tab, (e, pos) => {
    const row = e.state.doc.nodeAt(pos);
    e.view.dispatch(e.state.tr.setNodeMarkup(pos, undefined, { ...row.attrs, cantSplit: !row.attrs.cantSplit }));
  }, pos),
};
const BASE = {
  top: ['enter', 'enter', 'paste', 'delete', 'move', 'type', 'grow', 'replace', 'bold', 'undo', 'redo'],
  rows: ['addRow', 'addRow', 'deleteRow', 'moveRow', 'type', 'grow', 'replace', 'bold', 'undo', 'redo'],
};
const MORE = {
  top: ['keepLines', 'keepNext', 'breakBefore', 'align', 'fontSize', 'list', 'pageBreak', 'unbreak', 'section', 'sectionSetup',
    'note', 'noteGrow', 'noteDelete', 'image', 'imageSize', 'imageWrap', 'replaceAll', 'track', 'zoom'],
  rows: ['addCol', 'deleteCol', 'merge', 'split', 'rowHeight', 'cantSplit', 'replaceAll', 'track', 'zoom', 'note'],
};
EDITS.addRow = async ({ tab, at, focusAt }) => { await focusAt(at); await run(tab, (e) => e.commands.addRowAfter()); };
EDITS.deleteRow = async ({ tab, at, focusAt }) => { await focusAt(at); await run(tab, (e) => e.commands.deleteRow()); };
EDITS.moveRow = EDITS.move;

export async function layoutConsistency(browser, port, check, pageErrors) {
  // CONSISTENCY_ONLY=a,b: those documents and parts; 'docs' stands for every document (a document of one's own runs alone).
  const only = process.env.CONSISTENCY_ONLY?.split(',') ?? (process.env.CONSISTENCY_DOC ? ['docs'] : undefined);
  const want = (name) => !only || only.includes(name) || (only.includes('docs') && name in DOCS);
  const stepsPer = +(process.env.CONSISTENCY_STEPS ?? 8);
  // The hunt: CONSISTENCY_SEEDS=1,2,3 runs every document once per seed.
  const seeds = (process.env.CONSISTENCY_SEEDS ?? process.env.CONSISTENCY_SEED ?? '156').split(',').map(Number);
  // Documents alternate between 111% and 100%; CONSISTENCY_ZOOM sets one for all.
  const zoomOf = (i) => (process.env.CONSISTENCY_ZOOM ? +process.env.CONSISTENCY_ZOOM : i % 2 ? 100 : 111);
  const ctxA = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block' });
  const ctxB = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2, locale: 'en-US', serviceWorkers: 'block' });
  const [tab, fresh] = [await ctxA.newPage(), await ctxB.newPage()];
  collectErrors(tab, pageErrors, 'layout consistency: ');
  collectErrors(fresh, pageErrors, 'layout consistency (fresh): ');
  // A document and its page setup into a tab, from a clean store.
  const open = async (page, doc, store, zoom = 111) => {
    // The store is written from a page of the app's origin that is not the app: the app,
    // unloading, saves what it still has pending over it (a document a face just landed in).
    await page.goto(`http://localhost:${port}/LICENSE`, { waitUntil: 'load' });
    await page.evaluate(([doc, store, zoom]) => {
      // The first document slot, whose keys these are.
      sessionStorage.setItem('edentext-tab-doc', '');
      localStorage.clear();
      localStorage.setItem('edentext-length-unit', 'cm');
      localStorage.setItem('edentext-features', 'all');
      localStorage.setItem('edentext-user-name', 'Tester');
      localStorage.setItem('edentext-zoom', String(zoom));
      localStorage.setItem('edentext-doc', JSON.stringify(doc));
      for (const [k, v] of Object.entries(store ?? {})) localStorage.setItem(k, v);
    }, [doc, store, zoom]);
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction((sel) => !!document.querySelector(sel)?.editor, ED, { timeout: 60_000 });
    await settle(page, true, 60_000, 800);
  };
  // The page setup the edited tab keeps beside its document (zoom included; a section merged away drops its own).
  const setup = () => tab.evaluate(() => Object.fromEntries(Object.keys(localStorage)
    .filter((k) => k.startsWith('edentext-') && k !== 'edentext-doc').sort().map((k) => [k, localStorage.getItem(k)])));
  let synced = '';
  // The edited tab's document, set afresh in the other tab, both painted; and the edited
  // tab against the page's own rule, whatever the fresh one paints.
  const compare = async () => {
    const own = await tab.evaluate(pageProblems, ED);
    const json = await tab.evaluate((sel) => document.querySelector(sel).editor.getJSON(), ED);
    const store = await setup();
    if (own.length) {
      // Whether the document opened afresh breaks it too: then the rule, not the edit, is off.
      await open(fresh, json, store, store['edentext-zoom']);
      synced = '';
      const theirs = await fresh.evaluate(pageProblems, ED);
      return `the edited tab breaks the page's rule: ${own.slice(0, 3).join('; ')} (afresh: ${theirs.slice(0, 3).join('; ') || 'none'})`;
    }
    if (JSON.stringify(store) !== synced) {
      synced = JSON.stringify(store);
      await open(fresh, whole(json), store, store['edentext-zoom']);
    } else {
      await fresh.evaluate(([sel, json]) => document.querySelector(sel).editor.commands.setContent(json), [ED, whole(json)]);
      await settle(fresh, true, 30_000, 800);
    }
    // The fresh tab cuts its sections itself, so it keeps the page's rule as well.
    const theirs = await fresh.evaluate(pageProblems, ED);
    if (theirs.length) return `the document opened afresh breaks the page's rule: ${theirs.slice(0, 3).join('; ')}`;
    const drawn = await tab.evaluate(painted);
    const diff = differences(drawn, await fresh.evaluate(painted));
    if (!diff) return '';
    // Which side is off: the document reloaded from the store is the layout from scratch.
    await open(fresh, whole(json), store, store['edentext-zoom']);
    const freshDrawn = await fresh.evaluate(painted);
    const reloaded = differences(drawn, freshDrawn);
    return reloaded ? `the edited tab: ${reloaded}` : `the tab the document was set into: ${diff}`;
  };
  // The caret at pos, the keyboard in the document (not on the ribbon button last clicked,
  // where a typed space would click it again).
  const focusAt = async (pos) => {
    await tab.evaluate(([sel, pos]) => {
      const e = document.querySelector(sel).editor;
      e.view.focus();
      e.commands.setTextSelection(pos);
    }, [ED, pos]);
    await tab.waitForFunction((sel) => document.querySelector(sel).contains(document.activeElement), ED, { timeout: 5000 });
  };
  // One edit of a kind at block i of the scope, its label for a report.
  const edit = async (kind, scope, i, at0, n, rnd) => {
    const { blocks } = await tab.evaluate(blocksOf, scope);
    const pos = blocks[Math.max(0, Math.min(blocks.length - 1, i))];
    const at = await tab.evaluate(textIn, [ED, pos]);
    const end = await tab.evaluate(([sel, at]) => document.querySelector(sel).editor.state.doc.resolve(at).end(), [ED, at]);
    const state = () => Promise.all([tab.evaluate((sel) => JSON.stringify(document.querySelector(sel).editor.getJSON()), ED), setup()]).then(JSON.stringify);
    const before = await state();
    const skipped = await EDITS[kind]({ tab, pos, at, end, n, rnd, rows: scope === 'rows', focusAt });
    await tab.keyboard.press('Escape').catch(() => {});
    await settle(tab, true, 30_000, 800);
    const idle = !skipped && (await state()) === before;
    return { label: `${kind} at ${i - at0 >= 0 ? '+' : ''}${i - at0}${skipped ? ` (${skipped})` : idle ? ' (changed nothing)' : ''}`, idle };
  };
  try {
    let d = -1;
    for (const [name, make] of Object.entries(DOCS)) {
      d++;
      if (!want(name)) continue;
      for (const seed of seeds) {
        const { doc, store, scope } = make();
        const zoom = zoomOf(d);
        await open(tab, doc, store, zoom);
        await open(fresh, doc, store, zoom);
        synced = JSON.stringify(await setup());
        const opened = await compare();
        const where = `${name} at ${zoom}%${seeds.length > 1 ? ` seed ${seed}` : ''}`;
        check(!opened, `${where}: the document opens as it paints afresh (${opened})`);
        if (opened) continue;
        const rnd = random(seed + name.length);
        const kinds = [...BASE[scope === 'rows' ? 'rows' : 'top'], ...MORE[scope === 'rows' ? 'rows' : 'top']];
        const steps = [];
        for (let s = 0; s < stepsPer; s++) {
          const found = await tab.evaluate(blocksOf, scope);
          // A section's opening block is the other place a page starts.
          const at0 = found.section > 0 && rnd() < 0.5 ? found.section : found.at;
          // Above, at or below the break: from three blocks before it to two after.
          const i = Math.max(0, Math.min(found.blocks.length - 2, at0 - 3 + Math.floor(rnd() * 6)));
          const kind = kinds[Math.floor(rnd() * kinds.length)];
          // CONSISTENCY_FROM=k reopens the edited tab before step k: whether a finding needs the steps before.
          if (s + 1 === +process.env.CONSISTENCY_FROM) {
            const st = await setup();
            await open(tab, await tab.evaluate((sel) => document.querySelector(sel).editor.getJSON(), ED), st, st['edentext-zoom']);
          }
          let label;
          const before = process.env.CONSISTENCY_DUMP ? { doc: await tab.evaluate((sel) => document.querySelector(sel).editor.getJSON(), ED), store: await setup() } : null;
          try { ({ label } = await edit(kind, scope, i, at0, s + 1, rnd)); } catch (err) { steps.push(`step ${s + 1} ${kind}: threw ${String(err.message ?? err).split('\n')[0]}`); break; }
          if (process.env.CONSISTENCY_LOG) console.log(`  ${name} seed ${seed} step ${s + 1}: ${label}`);
          const diff = await compare();
          // A difference stays once made; the next steps would only repeat it.
          if (diff) {
            steps.push(`step ${s + 1} ${label}: ${diff}`);
            // CONSISTENCY_DUMP=dir keeps the document and setup the step left, to open by hand.
            if (process.env.CONSISTENCY_DUMP) {
              const json = await tab.evaluate((sel) => document.querySelector(sel).editor.getJSON(), ED);
              writeFileSync(`${process.env.CONSISTENCY_DUMP}/${name}-${seed}-${s + 1}.json`, JSON.stringify({ doc: json, store: await setup(), before }));
            }
            break;
          }
        }
        check(steps.length === 0, `${where}: after each of ${stepsPer} edits around a page break the pages paint as afresh (${steps.join(' | ')})`);
      }
    }
    // Every further kind of edit once, in order, around the first page break: the random
    // series above may miss one on a given seed.
    if (want('tour')) {
      for (const [name, scope] of [['paragraphs', 'top'], ['table', 'rows']]) {
        const { doc, store } = DOCS[name] ? DOCS[name]() : {};
        if (!doc) continue;
        await open(tab, doc, store);
        await open(fresh, doc, store);
        synced = JSON.stringify(await setup());
        const off = [];
        let n = 0;
        for (const kind of MORE[scope]) {
          n++;
          const found = await tab.evaluate(blocksOf, scope);
          const i = Math.max(0, found.at - 1);
          let label, idle;
          try { ({ label, idle } = await edit(kind, scope, i, found.at, n, random(n))); } catch (err) { off.push(`${kind}: threw ${String(err.message ?? err).split('\n')[0]}`); continue; }
          // Each kind must change something here, or it proves nothing.
          if (idle) off.push(label);
          const diff = await compare();
          if (diff) {
            off.push(`${label}: ${diff}`);
            // The next kind starts from the document as it opens.
            await open(tab, doc, store);
            await open(fresh, doc, store);
            synced = JSON.stringify(await setup());
          }
        }
        check(off.length === 0, `${name}: after each of ${MORE[scope].length} further kinds of edit the pages paint as afresh (${off.join(' | ')})`);
      }
    }
    // Printing after edits: what the edited tab prints is what the document opened afresh
    // prints. Print (the preview's button) rasters the live pages, so its pages are compared
    // by their ink on a coarse grid; the vector PDF is built from the document and its setup.
    if (want('print')) {
      const { doc, store } = DOCS.sections();
      await open(tab, doc, store);
      const rnd = random(7);
      const done = [];
      for (const [n, kind] of ['grow', 'enter', 'note', 'pageBreak', 'image', 'keepNext', 'grow', 'track'].entries()) {
        const found = await tab.evaluate(blocksOf, 'top');
        done.push((await edit(kind, 'top', Math.max(0, found.at - 1 - (n % 3)), found.at, n + 1, rnd)).label);
      }
      const json = await tab.evaluate((sel) => document.querySelector(sel).editor.getJSON(), ED);
      const store2 = await setup();
      await open(fresh, json, store2, store2['edentext-zoom']);
      const raster = async (page) => {
        await page.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (h) => { window.__printHtml = h; }; });
        await page.click('.ribbon-tab-file');
        await page.click('[data-cmd="printPreview"]');
        await page.click('dialog[open] [data-print-go]');
        await page.waitForFunction(() => window.__printHtml, null, { timeout: 120_000 });
        return page.evaluate(async () => {
          const html = window.__printHtml;
          delete window.__edentextPrintSink;
          const out = [];
          for (const [, src] of html.matchAll(/<img[^>]*src="([^"]+)"/g)) {
            const img = await createImageBitmap(await (await fetch(src)).blob());
            const cv = document.createElement('canvas');
            cv.width = 100; cv.height = 141;
            const ctx = cv.getContext('2d');
            ctx.drawImage(img, 0, 0, 100, 141);
            const px = ctx.getImageData(0, 0, 100, 141).data;
            out.push(Array.from({ length: 100 * 141 }, (_, i) => Math.round((px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3)));
          }
          return { pages: out, sheets: document.querySelectorAll('.paper .page-sheet').length };
        });
      };
      const [a, b] = [await raster(tab), await raster(fresh)];
      const off = a.pages.map((p, i) => (b.pages[i] ? p.filter((v, k) => Math.abs(v - b.pages[i][k]) > 48).length : -1));
      check(a.pages.length === b.pages.length && a.pages.length === a.sheets && off.every((n) => n === 0),
        `after ${done.join(', ')} the printed pages are those of the document opened afresh (${a.pages.length} printed of ${a.sheets} pages, afresh ${b.pages.length}; grid cells off per page ${off.join(',')})`);
      const vector = async (page) => {
        await page.keyboard.press('Escape');
        await page.evaluate(() => { window.__printHtml = null; window.__edentextPrintSink = (h) => { window.__printHtml = h; }; });
        await page.click('.ribbon-tab-file');
        await page.click('[data-cmd="export"]'); await page.click('dialog[open] [data-format="pdf"]'); await page.click('dialog[open] [data-export]');
        await page.check('dialog[open] input[name="pdf-kind"][value="vector"]');
        await page.click('dialog[open] [data-pdf-export-go]');
        await page.waitForFunction(() => window.__printHtml, null, { timeout: 60_000 });
        return page.evaluate(() => { const h = window.__printHtml; delete window.__edentextPrintSink; return h; });
      };
      const [va, vb] = [await vector(tab), await vector(fresh)];
      // WebKit's computed lengths differ in the fifth decimal of a pixel.
      const rounded = (html) => html.replace(/\d+\.\d+(?=px)/g, (n) => (+n).toFixed(3));
      check(rounded(va) === rounded(vb), `after the same edits the vector PDF's page is the one the document opened afresh makes (${va.length} and ${vb.length} chars)`);
    }
    // A page's header is its first section's; one opening below takes over on the next page.
    if (want('midPageZones')) {
      const { doc, store } = DOCS.midPageZones();
      await open(tab, doc, store, 100);
      const heads = await tab.evaluate(() => [...document.querySelectorAll('.hf-layer .hf-header')].map((z) => z.innerText.trim().split(/\n+/)[0]));
      check(heads.join() === 'One 1,Two 11,Three 12,Three 13', `a section opening mid-page shows its header and number from the next page (${heads.join()})`);
    }
    // What each section shows where the first one's border and line numbers are not its own:
    // absolute, as the comparison above would pass two tabs both wrong.
    if (want('sectionLooks')) {
      const { doc, store } = DOCS.sectionLooks();
      await open(tab, doc, store, 100);
      const [red, blue, green] = ['rgb(255, 0, 0)', 'rgb(0, 0, 255)', 'rgb(0, 170, 0)'];
      const pick = (l, ...keys) => keys.map((k) => `${k} ${l.lines[k]}`).join(', ');
      const first = await tab.evaluate(looks);
      check(first.borders.join() === [red, red, blue, 'none', green, green].join(), `each page shows the border of the section it starts with (${first.borders.join(' ')})`);
      const got = pick(first, 'A1', 'A60', 'B1', 'B2', 'C1');
      check(got === 'A1 p1 1@19, A60 p2 60@19, B1 p2 -, B2 p2 6@38, C1 p4 -', `lines are numbered by their own section (${got})`);
      const cols = [first.lines.D1, first.lines.D130, first.heads.join()];
      check(/^p5 right 3\b/.test(cols[0]) && /^p6 left \d/.test(cols[1]) && cols[2] === 'left,left,left,left,left,left',
        `a right-to-left section fills its columns from the right, its header text stays the document's way, its pages count from its start (${cols.join(' | ')})`);
      // The second section pushed onto the third page, then below that page's top.
      const at = (t) => tab.evaluate(([sel, t]) => {
        let pos = 0;
        document.querySelector(sel).editor.state.doc.descendants((n, p) => { if (n.isTextblock && n.textContent === t) pos = p + 1; });
        return pos;
      }, [ED, t]);
      await tab.evaluate(([sel, pos]) => document.querySelector(sel).editor.commands.insertContentAt(pos - 1, Array.from({ length: 60 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', text: `N${i}` }] }))), [ED, await at('A60')]);
      await settle(tab, true, 30_000, 800);
      const moved = await tab.evaluate(looks);
      check(moved.borders.join() === [red, red, red, blue, 'none', green, green].join() && /^p3 120@/.test(moved.lines.A60) && moved.lines.B2 === 'p3 6@38',
        `a section moved to another page takes its border and numbers along (${moved.borders.join(' ')}; ${pick(moved, 'A60', 'B2')})`);
      await focusAt(await at('A60'));
      await tab.keyboard.press(`${MOD}+z`);
      await settle(tab, true, 30_000, 800);
      await focusAt(await at('B1'));
      await tab.keyboard.press('Backspace');
      await settle(tab, true, 30_000, 800);
      const joined = await tab.evaluate(looks);
      await tab.keyboard.press(`${MOD}+z`);
      await settle(tab, true, 30_000, 800);
      const undone = await tab.evaluate(looks);
      // Not the columns and what follows them: WebKit cuts a column a line earlier after an undo.
      const differ = Object.keys({ ...first.lines, ...undone.lines }).filter((k) => k && !/^D/.test(k) && first.lines[k] !== undone.lines[k]);
      check(joined.borders.join() === [blue, blue, blue, 'none', green, green].join() && undone.borders.join() === first.borders.join() && !differ.length,
        `a deleted section break leaves one border and count, undo brings both back (${joined.borders.join(' ')}; ${undone.borders.join(' ')}; ${differ.slice(0, 5).map((k) => `${k} ${first.lines[k]} → ${undone.lines[k]}`).join(', ')})`);
      const places = borderPlaces();
      await open(tab, places.doc, places.store, 100);
      const rings = await tab.evaluate(() => {
        const rects = [...document.querySelectorAll('.page-border')].map((b) => [b.getBoundingClientRect(), b.style.borderColor]);
        return [...document.querySelectorAll('.paper .page-sheet')].map((el) => {
          const s = el.getBoundingClientRect(), [b, color] = rects.find(([r]) => r.top > s.top && r.bottom < s.bottom) ?? [];
          return b ? [color, ...[b.left - s.left, b.top - s.top, s.right - b.right, s.bottom - b.bottom].map((v) => Math.round(v))].join(' ') : 'none';
        });
      });
      // 0.85 cm from the page's edge; or 0.1 cm and the 6 pt line outside the 2 cm margins and the header at 0.5 cm.
      const [edge, round] = ['32 32 32 32', '64 7 64 64'];
      check(rings.join() === [`${red} ${edge}`, 'none', `${blue} ${round}`, `${blue} ${round}`, 'none', 'none', `${green} ${edge}`, `${blue} ${round}`].join(),
        `a border stands at the page's edge or around its section's text and header, on the pages it is for (${rings.join(', ')})`);
    }
    // The split view: edits typed into the second pane; both panes (page fields, line
    // numbers counted per page) paint as the document opened afresh does.
    if (want('split')) {
      const { doc } = DOCS.paragraphs();
      await open(tab, doc, { 'edentext-line-numbering': JSON.stringify({ on: true, interval: 1, distanceCm: 0.5, restart: 'page', countEmpty: true }) });
      await ribbon(tab, 'view', 'splitView');
      await tab.waitForSelector('.tiptap-host[data-split-pane] .tiptap', { timeout: 10_000 });
      await settle(tab, true, 30_000, 800);
      synced = '';
      const off = [];
      const opened = await compare() || differences(await tab.evaluate(painted, 1), await fresh.evaluate(painted, 0));
      if (opened) off.push(`as split: ${opened}`);
      for (let s = 0; s < 8 && !off.length; s++) {
        // A paragraph of the second pane just above or at its second sheet's top, clicked at its end.
        const box = await tab.evaluate((s) => {
          const paper = document.querySelectorAll('.paper')[1];
          const sheet = paper.querySelectorAll('.page-sheet')[1].getBoundingClientRect();
          const ps = [...paper.querySelectorAll('.tiptap > p')];
          const k = ps.findIndex((p) => p.getBoundingClientRect().top >= sheet.top - 1);
          const p = ps[Math.max(0, k - 2 + (s % 3))];
          p.scrollIntoView({ block: 'center' });
          const r = p.getBoundingClientRect();
          return { x: r.left + 4, y: r.top + r.height / 2 };
        }, s);
        await tab.mouse.click(box.x, box.y);
        await tab.keyboard.press('End');
        if (s % 3 === 0) { await tab.keyboard.press('Enter'); await tab.keyboard.type(`Split ${s}`); }
        else if (s % 3 === 1) await tab.keyboard.type(' grow'.repeat(18));
        else await tab.keyboard.press(`${MOD}+z`);
        await settle(tab, true, 30_000, 800);
        const diff = await compare();
        const second = diff || differences(await tab.evaluate(painted, 1), await fresh.evaluate(painted, 0));
        if (second) { off.push(`step ${s + 1}: ${diff ? `first pane: ${diff}` : `second pane: ${second}`}`); break; }
      }
      check(off.length === 0, `edits in the split view's second pane: both panes paint as afresh (${off.join(' | ')})`);
      await ribbon(tab, 'view', 'splitView');
    }
    // A section's cut after its page lost a line above it: in the pause after the edit the
    // continuation's head is pulled back where a cut made afresh keeps it (the join waits
    // for more room, which kept the head on the next page, where the document opened
    // afresh has it in the last column).
    if (want('columnsPull')) {
      const { doc, store } = DOCS.columns();
      await open(tab, doc, store);
      await open(fresh, doc, store);
      synced = JSON.stringify(await setup());
      const off = [];
      for (const name of ['Col 3', 'Col 4', 'Col 5', 'Col 6']) {
        await run(tab, (e, name) => {
          let at = -1;
          e.state.doc.descendants((n, pos) => { if (at < 0 && n.type.name === 'paragraph' && n.textContent === name) at = pos; });
          e.view.dispatch(e.state.tr.delete(at, at + e.state.doc.nodeAt(at).nodeSize));
        }, name);
        await settle(tab, true, 30_000, 800);
        // The pause after the edit cuts the section afresh where its cut went stale.
        await tab.waitForTimeout(1_700);
        await settle(tab, true, 30_000, 800);
        const diff = await compare();
        if (diff) { off.push(`${name} deleted: ${diff}`); break; }
      }
      check(off.length === 0, `columns losing a line at a time above their cut: the pages paint as afresh (${off.join(' | ')})`);
    }
    // Text typed into a section's last column past its height: the paragraph cut at the page
    // keeps two lines above the cut, and the section's box must not scroll to the caret (Firefox scrolled a hidden-overflow box 4 px sideways, the whole
    // section drawn off its columns until the document was opened again).
    if (want('columnsTyping')) {
      const { doc, store } = DOCS.columns();
      await open(tab, doc, store);
      await open(fresh, doc, store);
      synced = JSON.stringify(await setup());
      const at = await tab.evaluate((sel) => {
        const e = document.querySelector(sel).editor;
        let end = -1;
        e.state.doc.forEach((n, pos) => { if (end < 0 && n.type.name === 'columns') end = pos + n.nodeSize - 2; });
        return end;
      }, ED);
      await focusAt(at);
      await tab.keyboard.type(' grow'.repeat(18));
      await settle(tab, true, 30_000, 800);
      // Scrolled, or a box a caret could scroll (content reaching past its sides).
      const scrolled = await tab.evaluate(() => [...document.querySelectorAll('.columns-node')].map((e) => {
        const was = `${e.scrollLeft},${e.scrollTop}`;
        e.scrollLeft = 50;
        const could = e.scrollLeft;
        e.scrollLeft = 0;
        return was !== '0,0' || could ? `${was} (could ${could})` : '';
      }).filter(Boolean));
      const diff = await compare();
      check(!scrolled.length && !diff, `text typed into a section's last column past its page: no line left alone above the cut, the section on its columns (scrolled ${scrolled.join(' ') || 'none'}; ${diff})`);
    }
    // A face that lands after the columns flow planned its fragments with the fallback's
    // lines: the plans must go with the font, or the columns keep the fallback's cuts.
    if (want('fontLate')) {
      const { doc, store } = DOCS.columns();
      await open(tab, doc, store);
      await open(fresh, doc, store);
      synced = JSON.stringify(await setup());
      await tab.route('**/Carlito-*', async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); await r.continue(); });
      try {
        await tab.evaluate((sel) => document.querySelector(sel).editor.chain().selectAll().setFontFamily('Calibri').run(), ED);
        // The flow plans with the fallback before the face arrives.
        await tab.waitForTimeout(1200);
        const early = await tab.evaluate(() => document.fonts.status);
        await settle(tab, true, 30_000, 800);
        const diff = await compare();
        check(!diff && early === 'loading', `a face landing after the columns were planned: the pages paint as afresh (fonts ${early} at the first plan; ${diff})`);
      } finally {
        await tab.unroute('**/Carlito-*');
      }
    }
    // A layout gone wrong with nothing to answer (a rule no pass knows of, drawn here as a
    // block above the break grown by what the first block below it gave up) is set right in
    // the pause after the next edit, even one the pause skips because no block moved.
    if (want('heal')) {
      const doc = { type: 'doc', content: Array.from({ length: 64 }, (_, i) => para(`Heal ${i}`)) };
      await open(tab, doc);
      // Where page 1's lowest block ends, in document px from the sheet's top: as opened, it
      // is the lowest a block may end there.
      const lowest = () => tab.evaluate(() => {
        const s1 = document.querySelector('.page-sheet').getBoundingClientRect();
        const scale = s1.width / document.querySelector('.page-sheet').offsetWidth;
        let low = 0;
        for (const p of document.querySelectorAll('.tiptap > p')) {
          const r = p.getBoundingClientRect();
          if (r.top >= s1.top && r.top < s1.bottom) low = Math.max(low, r.bottom);
        }
        return (low - s1.top) / scale;
      });
      const opened = await lowest();
      const overhang = async () => (await lowest()) - opened;
      // Page 1's text area ends less than a line below its lowest block as opened.
      const line = await tab.evaluate(() => document.querySelector('.tiptap > p').getBoundingClientRect().height
        / (document.querySelector('.page-sheet').getBoundingClientRect().width / document.querySelector('.page-sheet').offsetWidth));
      await tab.evaluate(() => {
        const sheets = [...document.querySelectorAll('.page-sheet')].map((s) => s.getBoundingClientRect());
        const ps = [...document.querySelectorAll('.tiptap > p')];
        const first = ps.findIndex((p) => p.getBoundingClientRect().top >= sheets[1].top - 1);
        const style = document.createElement('style');
        style.textContent = `.tiptap > p:nth-of-type(${first - 2}) { padding-bottom: 40px } .tiptap > p:nth-of-type(${first + 1}) { margin-top: -40px }`;
        document.head.append(style);
      });
      await tab.waitForTimeout(500);
      const broken = await overhang();
      // The page's own rule sees it too, as it must every edit's.
      const flagged = await tab.evaluate(pageProblems, ED);
      check(flagged.some((p) => /bottom margin|gap below/.test(p)), `a block pushed into the bottom margin breaks the page's rule (${flagged.slice(0, 2).join('; ')})`);
      // A letter into the document's first block: as tall as before, far above the break.
      await focusAt(3);
      await tab.keyboard.type('x');
      await tab.waitForTimeout(2500);
      const healed = await overhang();
      check(broken > line && healed < line,
        `a layout gone wrong without an edit to answer heals in the pause after the next one (page 1 reaching ${broken.toFixed(1)} px past its opened end, ${healed.toFixed(1)} after a letter elsewhere and a pause; a line ${line.toFixed(1)} px)`);
    }
    // What changes the layout without a document edit must set a pass going all the same:
    // after each, the pages paint as the document opened afresh with the same setup does.
    if (want('triggers')) {
      const ribbon = async (tabId, cmd, item) => {
        await tab.click(`#ribbon-tab-${tabId}`);
        await tab.click(`[data-cmd="${cmd}"]`);
        if (item) await tab.click(item);
      };
      const TRIGGERS = [
        ['zoom in', () => ribbon('view', 'zoomIn').then(() => tab.click('[data-cmd="zoomIn"]'))],
        ['zoom back', () => ribbon('view', 'zoomOut').then(() => tab.click('[data-cmd="zoomOut"]'))],
        ['a narrower window', () => tab.setViewportSize({ width: 900, height: 700 })],
        ['the window back', () => tab.setViewportSize({ width: 1400, height: 1000 })],
        ['narrow margins', () => ribbon('layout', 'margins', '[data-cmd="margins-narrow"]')],
        ['landscape', () => ribbon('layout', 'orientation', '[data-cmd="orientation-landscape"]')],
        ['portrait', () => ribbon('layout', 'orientation', '[data-cmd="orientation-portrait"]')],
        ['normal margins', () => ribbon('layout', 'margins', '[data-cmd="margins-normal"]')],
        ['line numbers', () => ribbon('layout', 'lineNumbers', '.ribbon-menu button:nth-child(3)')],
        ['no line numbers', () => ribbon('layout', 'lineNumbers', '.ribbon-menu button:nth-child(1)')],
        ['hyphenation', () => ribbon('layout', 'hyphenation')],
        // Hyphenated by another language's patterns.
        ['the document language', async () => {
          await tab.click('.statusbar .lang-picker');
          await tab.locator('.statusbar .menu-layer').getByRole('menuitemcheckbox', { name: /Deutsch|German/ }).first().click();
        }],
        ['draft view and back', () => ribbon('view', 'view-draft').then(() => ribbon('view', 'view-print'))],
        ['web view and back', () => ribbon('view', 'view-web').then(() => ribbon('view', 'view-print'))],
        ['formatting marks', () => tab.keyboard.press('Control+F10')],
        ['a header of three lines', async () => {
          await ribbon('insert', 'header');
          await tab.waitForSelector('.hf-zone .tiptap[contenteditable="true"]', { timeout: 5000 });
          await tab.keyboard.type('Head');
          for (let i = 0; i < 3; i++) await tab.keyboard.press('Enter');
          await tab.keyboard.press('Escape');
        }],
        // Calibri is the bundled face's family (Carlito's files): a family no face declares loads nothing.
        ['a face still to load', () => tab.evaluate((sel) => document.querySelector(sel).editor.chain().selectAll().setFontFamily('Calibri').run(), ED)],
      ];
      // Long words, so hyphenation moves line breaks; paragraphs of several lines, so a page splits one.
      const doc = { type: 'doc', content: Array.from({ length: 30 }, (_, i) => para(`Trigger ${i} extraordinarily comprehensive internationalization `.repeat(i % 3 ? 7 : 3))) };
      await open(tab, doc);
      await open(fresh, doc);
      synced = JSON.stringify(await setup());
      const off = [];
      for (const [label, fire] of TRIGGERS) {
        try { await fire(); } catch (err) { off.push(`${label}: could not fire (${String(err.message ?? err).split('\n')[0]})`); continue; }
        await settle(tab, true, 30_000, 800);
        const diff = await compare();
        if (diff) off.push(`${label}: ${diff}`);
      }
      check(off.length === 0, `after each change of layout without an edit the pages paint as afresh (${TRIGGERS.length} triggers${off.length ? `: ${off.join(' | ')}` : ''})`);
    }
    // Lines that shrink their spaces are measured from the text alone: a face arriving late or
    // the layout before (its spans, page breaks, parts moved to a page's sides) changes none.
    // A block beside a float of the block before it, pushed on by text above and let back by an
    // undo: the spacer before it stood below the float, where the block found no room again.
    if (want('besideFloat')) {
      const many = (n, own = {}) => para('Words that fill a few lines beside it. '.repeat(n), own);
      const tall = { type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 200, height: 320, wrap: 'inline' } }] };
      const small = (n) => ({ type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 200, height: n, wrap: 'inline' } }] });
      const cases = {
        'a picture': [tall],
        'a picture with space above': [{ ...tall, attrs: { spaceBefore: 18 } }],
        'kept lines': [many(28, { keepLines: true, spaceBefore: 6, spaceAfter: 12 })],
        'a heading kept with a picture': [{ type: 'heading', attrs: { level: 2 }, content: [text('Heading')] }, small(270)],
        'a table': [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [220] }, content: [tall] }] }] }],
        'a section in columns': [{ type: 'columns', attrs: { count: 2 }, content: [tall] }],
        'a list': [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ ...tall }] }] }],
      };
      const off = [];
      for (const [name, blocks] of Object.entries(cases)) for (const model of ['add', 'max']) {
        const float = { type: 'image', attrs: { src: PNG, width: 200, height: 300, wrap: 'left' } };
        const doc = { type: 'doc', content: [...Array.from({ length: 28 }, (_, i) => para(`Line ${i}`)), { type: 'paragraph', content: [float, text('Beside the float')] },
          ...blocks, ...Array.from({ length: 6 }, (_, i) => para(`After ${i}`))] };
        await open(tab, doc, { 'edentext-spacing-model': model }, 100);
        const before = await tab.evaluate(painted);
        await tab.evaluate((sel) => document.querySelector(sel).editor.commands.insertContentAt(0, Array.from({ length: 8 }, () => ({ type: 'paragraph' }))), ED);
        await settle(tab, true, 30_000, 800);
        const { sheets } = await tab.evaluate(painted);
        await tab.evaluate((sel) => document.querySelector(sel).editor.commands.undo(), ED);
        await settle(tab, true, 30_000, 800);
        const diff = differences(await tab.evaluate(painted), before);
        if (diff || sheets < 2) off.push(`${name}, ${model}: ${diff || 'not pushed on'}`);
      }
      check(!off.length, `a block pushed on from beside a float comes back beside it${off.length ? ` (${off.join(' | ')})` : ''}`);
    }
    if (want('shrunk')) {
      const rnd = random(1), words = 'a of the solid little table golden garden nothing between different remember however suddenly wonder passage is and to in she was it that all key door under upon first other round'.split(' ');
      const doc = { type: 'doc', content: Array.from({ length: 240 }, () => ({ type: 'paragraph', attrs: { textAlign: 'justify', indentFirst: 0.6 },
        content: [{ type: 'text', text: Array.from({ length: 90 }, () => words[Math.floor(rnd() * words.length)]).join(' ') }] })) };
      await open(tab, doc, { 'edentext-hyphenation': 'true', 'edentext-doc-language': 'en-GB', 'edentext-justify-shrink': 'true',
        'edentext-page-margins': JSON.stringify({ top: 2, bottom: 2, left: 2, right: 3.1, mirrored: true }) }, 100);
      const lines = () => tab.evaluate((sel) => {
        const spans = [...document.querySelectorAll(`${sel} [style*="word-spacing: -"]`)];
        const parted = spans.filter((s) => { const tops = [...s.getClientRects()].map((r) => r.top); return Math.max(...tops) - Math.min(...tops) > 5; });
        return { shrunk: spans.length, parted: parted.length, shifted: document.querySelectorAll(`${sel} .pb-shift`).length,
          at: spans.map((s) => s.textContent.slice(0, 20)).join('|') };
      }, ED);
      const first = await lines(), before = await tab.evaluate(painted);
      await tab.evaluate(() => document.fonts.dispatchEvent(new Event('loadingdone')));
      await settle(tab, true, 30_000, 800);
      const second = await lines(), diff = differences(before, await tab.evaluate(painted));
      // WebKit's whole-pixel widths keep it from shrinking lines.
      check((process.env.BROWSER === 'webkit' || first.shrunk > 60) && !first.parted && !second.parted && first.at === second.at && !diff,
        `lines with shrunk spaces hold their words and stay when measured again (${first.shrunk} then ${second.shrunk} lines, ${first.parted} and ${second.parted} parted, ${first.shifted} moved parts${diff ? `: ${diff}` : ''})`);
      // Typing holds the pages' pass back, though the edited block's lines and tabs are set anew
      // at each key: what the pause then lays out is what measuring everything again gives.
      const off = [];
      for (const [label, extra] of [['a shrunk paragraph', null], ['a paragraph with a centred tab', { type: 'paragraph', attrs: { tabStops: '8c' }, content: [{ type: 'text', text: 'Left\tmiddle' }] }]]) {
        await tab.evaluate(([sel, extra]) => {
          const e = document.querySelector(sel).editor, d = e.state.doc;
          let at = 0; for (let i = 0; i < 120; i++) at += d.child(i).nodeSize;
          if (extra) e.commands.insertContentAt(at, extra);
          e.chain().setTextSelection(extra ? at + 1 + extra.content[0].text.length : at + 200).focus().run();
        }, [ED, extra]);
        await tab.keyboard.type('and then some more words come into it '.repeat(extra ? 1 : 3), { delay: 20 });
        await settle(tab, true, 30_000, 800);
        const typed = await tab.evaluate(painted);
        await tab.evaluate(() => document.fonts.dispatchEvent(new Event('loadingdone')));
        await settle(tab, true, 30_000, 800);
        const moved = differences(typed, await tab.evaluate(painted));
        if (moved) off.push(`${label}: ${moved}`);
      }
      check(!off.length, `the lines typed into stand where measuring them again sets them${off.length ? ` (${off.join(' | ')})` : ''}`);
      // A header typed into has the body laid out anew only where it takes more or less room.
      const head = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] }), para = (t, attrs) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: t }] });
      await open(tab, { type: 'doc', content: [para('First section'), para('Second section', { sectionBreak: true, breakBefore: 'page' })] },
        { 'edentext-header': JSON.stringify(head('One')), 'edentext-hf-sections': JSON.stringify([{ header: head('Two') }]) }, 2);
      const zone = tab.locator('.hf-zone.hf-header').nth(1);
      await zone.scrollIntoViewIfNeeded();
      await zone.dblclick({ force: true });
      await tab.keyboard.type('Head', { delay: 20 });
      await settle(tab, true, 30_000, 800);
      await tab.evaluate((sel) => {
        window.passes = 0;
        document.querySelector(sel).editor.on('transaction', ({ transaction: t }) => { if (t.getMeta('forcePageBreakRecalc')) window.passes++; });
      }, ED);
      await tab.keyboard.type('er of it', { delay: 60 });
      await settle(tab, true, 30_000, 800);
      const same = await tab.evaluate(() => window.passes);
      for (let i = 0; i < 4; i++) await tab.keyboard.press('Enter');
      await settle(tab, true, 30_000, 800);
      const grown = await tab.evaluate(() => window.passes);
      check(same === 0 && grown > 0, `typing in a header lays the body out only where the header grows (${same} passes, then ${grown})`);
    }
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { check, failures } = checker();
  const port = +(process.env.DOM_PORT ?? 4185);
  const server = await previewServer(port);
  const { browser, pageErrors } = await openApp(port);
  try {
    await layoutConsistency(browser, port, check, pageErrors);
    check(pageErrors.length === 0, `no uncaught page error${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  } finally {
    await browser.close();
    if (server) process.kill(-server.pid);
  }
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
}
