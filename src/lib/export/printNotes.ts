// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The notes of the vector PDF. The print engine knows no footnotes, so the print page is laid
// out here first: each page of the editor ends in a foot that fills it and holds its notes,
// or a little above where the print page runs longer.

import { leadingBelow, noteRule, readVerticalMargins } from '../editor/extensions/pageBreaks';
import { shownPageNumbers } from '../editor/extensions/pageField';
import { heightSet } from '../editor/extensions/tableRow';
import { isLeftPage } from '../storage/pageNumbering';
import { sectionOpenerEl } from '../utils/sectionOpener';
import { textLines } from '../utils/textLines';
import { drawnZoom } from '../utils/zoom';
import { livePage } from './printPlaces';
import { characters, pairBlocks, pairTexts, spotIn, textNodes, textOf } from './printNumbers';

type El = HTMLElement;
/** The text area of a section's pages, in px, with the `spare` room only a page of the editor's may fill.
 *  `height` and `first` (its first page's): of a right page, of a left one. `firstWidth`: that of its first page, `firstPage` in the editor, where it has side margins of its own.
 *  `alone`: a page later sections begin on (`data-print-shared`) is named apart from its others, as are the editor's pages `apart`. */
type Sides = [right: number, left: number];
export type Sheet = { size: string; width: number; height: Sides; first: Sides; spare: number; firstWidth?: number; firstPage?: number; alone?: boolean; apart?: Set<number> };
// Where a page can end: before an element, or before a character of a paragraph.
type Spot = { before: El; text?: { node: Text; at: number }; hyphen?: boolean };
// A page's end in a row, or before it (`between`): the place in each of its cells and of those spanning
// there, none in one whose text ends before. `heights`: its parts' at either side, in a row set higher than a page.
type RowSpot = { row: HTMLTableRowElement; cells: Map<El, Spot>; between?: boolean; heights?: [number, number] };
// A page's end in the editor: what stands there, the one it ends, where the next goes on and what else stands there in a row.
type PageEnd = { spacer: El; page: number; open: number; beside: El[]; heights?: [number, number] };
// `late`: it stands on a page after its anchor's. `on`: it goes on from the page before.
type Item = { copy: El; height: number; page: number; late?: boolean; on?: boolean };

const SPACER = 'data-page-break-spacer';
// How much of a page stays free below its notes' place in the flow, px.
const SHORT = 6;
// Measured places differ in the last digits from one layout of a page to the next; never above the room.
const cut2 = (v: number) => Math.floor(v * 100 + 0.05) / 100;
const BREAKS = '[data-page-break-before], [data-opens-page]';
const BLOCK = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, .note', HOLDER = 'ul, ol, li, .note-section';
// What a note takes from the page, whatever list it stands in.
const INHERITED = ['font-family', 'font-size', 'font-weight', 'font-style', 'text-align', 'letter-spacing', 'word-spacing', 'text-transform', 'direction'];
// The sections whose pages the engine ends. One row running on over them (columnsFlow.ts) is parted
// here only beside the rest of a long footnote: a full page of it without may leave a blank one.
const engineColumns = (live: El) => (live.querySelector('[data-note-gap]') ? '.columns-node:not([data-col-lone])' : '.columns-node');
// Two letters of a script that hyphenates: a line broken between them ends in a hyphen.
const CASED = /^[\p{Lu}\p{Ll}]{2}$/u;
const SEPARATOR = ['above', 'weight', 'below', 'color', 'rel-width', 'align'].map((p) => `--note-sep-${p}`);

/** Writes each note's number before it, which the editor draws. */
export function numberNotes(host: El): void {
  for (const note of Array.from(host.querySelectorAll<El>('.note'))) {
    if (!note.dataset.noteNum) continue;
    const marker = document.createElement('span');
    marker.className = 'note-marker';
    marker.textContent = note.dataset.noteNum;
    note.prepend(marker);
  }
}

// Parts the copy of a note where the page parts it (noteParts.ts): what stands behind each gap, null
// where the copy has nothing there.
function partedCopy(note: El, copy: El, gaps: El[]): (El | null)[] {
  const nodes = textNodes(note).filter((n) => n.parentElement!.checkVisibility()), text = textOf(nodes), range = document.createRange();
  const spots = gaps.map((gap) => beforeFrame(gap, note, copy)
    ?? spotIn(copy, text, textOf(nodes.filter((n) => gap.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING)).length));
  return spots.reverse().map((spot) => {
    if (!spot) return null;
    const rest = copy.cloneNode(false) as El;
    range.setStart(spot.node, spot.at);
    range.setEnd(copy, copy.childNodes.length);
    rest.append(range.extractContents());
    copy.after(rest);
    partBox(copy, rest);
    return rest;
  }).reverse();
}

// Each footnote with the room it takes down to the next one, and the separator's.
function measuredNotes(live: El, copies: El[]): { items: Item[]; line: number } {
  const notes = Array.from(live.querySelectorAll<El>('.note-section .note'));
  if (notes.length !== copies.length) return { items: [], line: 0 };
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect(), k = drawnZoom(live);
  const items: Item[] = [];
  const below = new Map<number, number>();
  let line = 0;
  // Only beside a note that goes on over pages does one stand below its anchor's page.
  const parted = !!live.querySelector('[data-note-gap]');
  const anchorPage = (note: El) => {
    const anchor = live.querySelector<El>(`.note-ref[data-note-ref="${CSS.escape(note.dataset.noteId ?? '')}"]`);
    return anchor ? grid.pageAt((anchor.getBoundingClientRect().bottom - base.top) / k) : Infinity;
  };
  for (let i = notes.length - 1; i >= 0; i--) {
    if (getComputedStyle(notes[i]).position !== 'absolute') continue;
    // Its copy is moved within its lines (editor.css --line-shift) as it is.
    const shift = px(getComputedStyle(notes[i]).translate.split(' ')[1]);
    const top = (notes[i].getBoundingClientRect().top - base.top) / k - shift, page = grid.pageAt(top);
    const gaps = Array.from(notes[i].querySelectorAll<El>('[data-note-gap]')), parts = partedCopy(notes[i], copies[i], gaps);
    for (let j = gaps.length - 1; j >= 0; j--) {
      const y = (gaps[j].getBoundingClientRect().bottom - base.top) / k - shift, on = grid.pageAt(y), copy = parts[j];
      if (copy) items.unshift({ height: (below.get(on) ?? grid.contentBottomOf(on)) - y, copy, page: on, late: true, on: true });
      below.set(on, y);
    }
    items.unshift({ height: (below.get(page) ?? grid.contentBottomOf(page)) - top, copy: copies[i], page, ...(parted && page > anchorPage(notes[i]) ? { late: true, on: notes[i].dataset.noteGoesOn !== undefined } : {}) });
    below.set(page, top);
    if (notes[i].dataset.notePageFirst) line = -px(getComputedStyle(notes[i], '::after').top) - shift;
  }
  return { items, line };
}

// The rows of an index a page opens with, which their margin moves there (tableOfContents.ts).
const INDEX_ROW = '.toc-entry[style*="margin-top"]';

// A row set higher than a page or grown by a cell spanning into it (tableRow.ts), which the editor
// closes and opens at each page's end in it (pageBreaks.ts).
const GROWN_ROW = '.tiptap > .tableWrapper > table > tbody > tr[data-grown]', TALL_ROW = `tr[style*="--row-gap"], ${GROWN_ROW}`;
function tallParts(live: El, row: El): { top: number; bottom: number }[] {
  const box = row.getBoundingClientRect(), parts = [{ top: box.top, bottom: box.bottom }];
  const bands = Array.from(live.closest('.paper')!.querySelectorAll('.table-break-band'), (b) => b.getBoundingClientRect());
  const heads = Array.from(row.closest('table')!.querySelectorAll('[data-header-copy]'), (h) => h.getBoundingClientRect());
  for (const band of bands.filter((b) => b.top > box.top && b.bottom < box.bottom).sort((a, b) => a.top - b.top)) {
    parts[parts.length - 1].bottom = band.top;
    // A header repeated there has a place of its own.
    const head = heads.find((h) => Math.abs(h.top - band.bottom) < 3);
    parts.push({ top: head?.bottom ?? band.bottom, bottom: box.bottom });
  }
  return parts;
}

// The spacers the editor's pages end at, each with the page it ends and, in a row, those in its other cells.
// An index has none: the row its next page opens with stands for it. Beside a cell spanning rows it may be a row.
// A row set higher than a page stands for its own, which its cells' text need not reach.
function pageSpacers(live: El): PageEnd[] {
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect(), k = drawnZoom(live), out: PageEnd[] = [];
  let page = 1;
  for (const spacer of Array.from(live.querySelectorAll<El>(`[${SPACER}], ${INDEX_ROW}, ${TALL_ROW}`))) {
    if (spacer.closest('.textbox-node')) continue;
    if (spacer.matches(TALL_ROW)) {
      const parts = tallParts(live, spacer);
      parts.slice(1).forEach(({ top, bottom }, i) => {
        const open = (top - base.top) / k, next = grid.pageAt(open + 1), heights: PageEnd['heights'] = [(parts[i].bottom - parts[i].top) / k, (bottom - top) / k];
        const there = out.find((o) => o.page === next - 1);
        if (there) [there.heights, there.beside] = [heights, [...there.beside, spacer]];
        else if (next > page) out.push({ spacer, page, open, beside: [], heights });
        page = Math.max(page, next);
      });
      continue;
    }
    const box = spacer.getBoundingClientRect(), next = grid.pageAt(((spacer.matches(INDEX_ROW) ? box.top : box.bottom) - base.top) / k + 1);
    if (next <= page) {
      if (spacer.closest('tr') && !spacer.dataset.cellLead) out.find((o) => o.page === next - 1)?.beside.push(spacer);
      continue;
    }
    out.push({ spacer, page, open: (box.bottom - base.top) / k, beside: [] });
    page = next;
  }
  return out;
}

// What a spacer parts: the paragraph it stands in, in a formatted run too, or the box of the blocks beside it.
const partedBy = (spacer: El) => spacer.closest<El>(BLOCK) ?? spacer.parentElement!;

const px = (v: string) => parseFloat(v) || 0;
// How far below its place in the flow a block is drawn (editor.css, `top`).
const drawnShift = (cs: CSSStyleDeclaration) => (cs.position === 'relative' ? px(cs.top) : 0);

// The notes in the flow, below the text or on pages of their own.
const flowNotes = (live: El): El[] => Array.from(live.querySelectorAll<El>(':scope > .note-section > .note')).filter((n) => getComputedStyle(n).position !== 'absolute');

// Of those, the endnotes that run on below the text, whose further pages open with the separator (pageBreaks.ts).
function runningOn(notes: El[]): boolean[] {
  let on = false;
  return notes.map((n) => { on = n.dataset.noteKind === 'endnote' && (on || !!getComputedStyle(n).getPropertyValue('--run-on')); return on; });
}

// The last block in the flow, and the page it ends on.
function lastBlock(live: El): El | null {
  const note = flowNotes(live).pop();
  if (note) return note;
  let last = live.querySelector<El>(':scope > .note-section')?.previousElementSibling as El | null ?? live.lastElementChild as El | null;
  while (last?.matches('.ProseMirror-widget')) last = last.previousElementSibling as El | null;
  return last;
}
const lastPage = (live: El, last: El, grid: { pageAt(y: number): number }): number =>
  grid.pageAt((last.getBoundingClientRect().bottom - live.getBoundingClientRect().top) / drawnZoom(live) - leadingBelow(last) - 1);

/** How the editor's pages end: `over`, how far a line's leading reaches past a page's text area at most,
 *  by which the print page's is taller as its engine lets none, and `held`, how many pages end before
 *  the last: the print page has to end them all, or a line, a picture or a row would go on there.
 *  `hangs` are the pages whose last line hangs past their area whole, and how far. */
export function pageEnds(): { over: number; held: number; hangs: Map<number, number> } {
  const live = livePage(), slack = 0.5, hangs = new Map<number, number>();
  if (!live) return { over: slack, held: 0, hangs };
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect(), k = drawnZoom(live);
  let over = 0;
  const end = (block: El, bottom: number, page: number): void => {
    const cs = getComputedStyle(block), past = (bottom - base.top) / k - drawnShift(cs) - grid.contentBottomOf(page);
    if (!block.matches(BLOCK) || block.dataset.bandLineless != null) return;
    const leading = leadingBelow(block, cs);
    if (past <= leading + slack) over = Math.max(over, past);
    else if (past <= leading + px(cs.lineHeight)) hangs.set(page, Math.max(hangs.get(page) ?? 0, past));
  };
  const pages = pageSpacers(live);
  for (const { spacer, page, beside } of pages) {
    if (spacer.closest(engineColumns(live))) continue;
    for (const at of [spacer, ...beside]) {
      const parent = partedBy(at);
      let above = at.previousElementSibling as El | null;
      while (above?.matches('.ProseMirror-widget')) above = above.previousElementSibling as El | null;
      while (above?.matches('ul, ol, li') && above.lastElementChild) above = above.lastElementChild as El;
      if (parent.matches(BLOCK)) end(parent, at.getBoundingClientRect().top, page);
      else if (above) end(above, above.getBoundingClientRect().bottom, page);
    }
  }
  const last = lastBlock(live);
  if (last) end(last, last.getBoundingClientRect().bottom, lastPage(live, last, grid));
  return { over: over + slack, held: pages.length, hangs };
}

// The print page's copies of the editor's tables, whose rows hold a spacer row where a page ends; none where the numbers differ.
function pairTables(live: El, host: El): (table: HTMLTableElement) => HTMLTableElement | undefined {
  const tables = Array.from(live.querySelectorAll<HTMLTableElement>('.tableWrapper > table')), copies = Array.from(host.querySelectorAll<HTMLTableElement>('table'));
  return (table) => (tables.length === copies.length ? copies[tables.indexOf(table)] : undefined);
}
const rowIn = (table: HTMLTableElement | undefined, row: El): HTMLTableRowElement | undefined =>
  table?.rows[Array.from(row.closest('table')!.rows).filter((r) => !r.hasAttribute(SPACER)).indexOf(row as HTMLTableRowElement)];

/** Lets the engine end a page in the rows the editor's end in, and in a cell spanning rows; every other row
 *  stays whole. One taller than a page that opens its page there opens one here. */
export function partRows(host: El): void {
  const live = livePage();
  if (!live) return;
  const copyOf = pairTables(live, host), k = drawnZoom(live);
  // The engine would share a spanning cell's excess out over all its rows.
  for (const grown of Array.from(live.querySelectorAll<El>(GROWN_ROW))) {
    const row = rowIn(copyOf(grown.closest('table')!), grown);
    if (row) row.style.height = `${cut2(tallParts(live, grown).reduce((sum, p) => sum + p.bottom - p.top, 0) / k)}px`;
  }
  for (const spacer of Array.from(live.querySelectorAll<El>(`.tableWrapper [${SPACER}]`))) {
    for (let at = spacer.closest('tr'); at; at = at.parentElement!.closest('tr')) {
      const whole = at === spacer, next = whole ? at.nextElementSibling as El | null : at, row = next && rowIn(copyOf(at.closest('table')!), next);
      if (!row) continue;
      if (!whole) {
        row.classList.add('print-parts');
        const above = at.previousElementSibling ?? (at.closest('table')!.tHead ? null : at.closest('.tableWrapper')!.previousElementSibling);
        if (above?.hasAttribute(SPACER)) row.style.breakBefore = 'page';
      }
      const rows = Array.from(row.closest('table')!.rows);
      rows.slice(0, row.rowIndex).forEach((r, i) => {
        if (Array.from(r.cells).some((c) => i + c.rowSpan > row.rowIndex)) r.classList.add('print-parts');
      });
    }
  }
}

/** The blank line below a frame that hangs past its page there takes no room here: the engine
 *  would move the frame on with it. */
export function tuckBlankLines(host: El): void {
  const live = livePage();
  if (!live?.querySelector('[data-band-lineless]')) return;
  const pair = pairBlocks(live, host), { grid } = readVerticalMargins(live), base = live.getBoundingClientRect(), k = drawnZoom(live);
  for (const { spacer, page } of pageSpacers(live)) {
    let above = spacer.previousElementSibling as El | null;
    while (above?.matches('.ProseMirror-widget')) above = above.previousElementSibling as El | null;
    const copy = above?.dataset.bandLineless != null && pair.get(above);
    if (!copy) continue;
    const box = above!.getBoundingClientRect(), line = px(getComputedStyle(above!).lineHeight);
    if ((box.bottom - base.top) / k > grid.contentBottomOf(page)) copy.style.cssText += `;contain:size;height:${box.height / k - line}px`;
  }
}

// The cell of the body's own table a place stands in.
const outerCell = (el: El): El | null => {
  let cell: El | null = null;
  for (let at = el.closest<El>('td, th'); at; at = at.parentElement!.closest('td, th')) cell = at;
  return cell;
};

// The cells of the rows above that span into a row.
const spansInto = (row: HTMLTableRowElement): HTMLTableCellElement[] => Array.from(row.closest('table')!.rows).slice(0, row.rowIndex)
  .flatMap((r) => Array.from(r.cells).filter((c) => r.rowIndex + c.rowSpan > row.rowIndex));

// Whether a limit can part a row here: none a page repeats or a cell spans into.
const parts = (row: HTMLTableRowElement) => !row.closest('thead') && !Array.from(row.closest('table')!.rows).slice(0, row.rowIndex + 1)
  .some((r) => Array.from(r.cells).some((c) => c.rowSpan > 1 && r.rowIndex + c.rowSpan > row.rowIndex));

// The place before the frame a page's next line opens with, held by an empty text of its own; null where text opens it.
function beforeFrame(spacer: El, block: El, copy: El): Spot['text'] | null {
  const framesOf = (root: El, those: string, box: string) => Array.from(root.querySelectorAll<El>(those)).filter((f) => !f.parentElement!.closest(box));
  const live = framesOf(block, '.image-node, .textbox-node', '.image-node, .textbox-node'), copies = framesOf(copy, 'img, [data-textbox]', '[data-textbox]');
  const i = live.findIndex((f) => spacer.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING);
  if (i < 0 || live.length !== copies.length) return null;
  const between = document.createRange();
  between.setStartAfter(spacer);
  between.setEndBefore(live[i]);
  if (between.toString().trim()) return null;
  let at = copies[i];
  while (at.parentElement !== copy && at.parentElement!.childNodes.length === 1) at = at.parentElement!;
  const node = document.createTextNode('');
  at.before(node);
  return { node, at: 0 };
}

// Where the editor ends its pages, in the print page's own elements; null where a page ends in
// what cannot be parted here, a column for one.
function editorSpots(live: El, host: El): (Spot | RowSpot | null)[] {
  const pair = pairBlocks(live, host), tableOf = pairTables(live, host), notesOf = (root: El) => Array.from(root.querySelectorAll<El>('.note-section > .note'));
  for (const [note, copy] of pairTexts(notesOf(live), notesOf(host))) pair.set(note, copy);
  // A cell's paragraphs, which the body's own leave out.
  const pairCell = (cell: El | null) => {
    const row = cell?.parentElement, copy = row && rowIn(tableOf(row.closest('table')!), row)?.cells[(cell as HTMLTableCellElement).cellIndex];
    if (!copy) return;
    const texts = (root: El) => Array.from(root.querySelectorAll<El>(BLOCK)).filter((b) => !b.closest('.textbox-node, [data-textbox]'));
    for (const [block, own] of pairTexts(texts(cell!), texts(copy))) pair.set(block, own);
  };
  const indexes = Array.from(live.querySelectorAll<El>('.toc')), copyIndex = (index: El) => host.querySelectorAll<El>('.toc')[indexes.indexOf(index)] ?? index;
  const columns = [live, host].map((root) => Array.from(root.querySelectorAll<El>(':scope > .columns-node')));
  const copyOf = (el: El): El | null => {
    if (el.matches('.toc')) return copyIndex(el);
    if (el.tagName === 'TR') return rowIn(tableOf(el.closest('table')!), el) ?? null;
    if (el.matches('.tableWrapper')) return tableOf(el.querySelector('table')!) ?? null;
    // A part of a columns section may hold nothing but a table, whose text is not paired.
    if (el.matches(live.querySelector('[data-note-gap]') ? '.columns-node' : '.columns-node:not([data-col-lone])') && columns[0].length === columns[1].length) return columns[1][columns[0].indexOf(el)] ?? null;
    const block = Array.from(pair.keys()).find((b) => el.contains(b));
    let copy = (block && pair.get(block)) ?? null;
    for (let e: El | null = block ?? null; copy && e && e !== el; e = e.parentElement) copy = copy.parentElement;
    return copy;
  };
  const spotOf = (spacer: El): Spot | null => {
    if (spacer.matches(INDEX_ROW)) {
      const rows = (index: El) => Array.from(index.querySelectorAll<El>('.toc-entry'));
      const live = rows(spacer.closest<El>('.toc')!), copies = rows(copyIndex(spacer.closest<El>('.toc')!));
      return live.length === copies.length && !spacer.closest('.toc-cols') ? { before: copies[live.indexOf(spacer)] } : null;
    }
    const parent = partedBy(spacer), copy = pair.get(parent);
    let after = spacer.nextElementSibling as El | null;
    while (after?.matches('.ProseMirror-widget')) after = after.nextElementSibling as El | null;
    if (copy) {
      const nodes = textNodes(parent).filter((n) => n.parentElement!.checkVisibility()), above = nodes.filter((n) => spacer.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING);
      const text = beforeFrame(spacer, parent, copy) ?? spotIn(copy, textOf(nodes), textOf(above).length);
      return text && { before: copy, text, hyphen: !!spacer.previousElementSibling?.matches('.pb-hyphen') };
    }
    let el = !pair.has(parent) && after ? copyOf(after) : null;
    while (el?.matches('li, li > :is(ul, ol)') && !el.previousElementSibling && !el.closest('td, th, .columns-node')) el = el.parentElement;
    return el && !el.closest('thead') ? { before: el } : null;
  };
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect().top, k = drawnZoom(live), range = document.createRange();
  return pageSpacers(live).map(({ spacer, page, beside, heights }) => {
    if (spacer.closest(engineColumns(live))) return null;
    const all = [spacer, ...beside], own = all.filter((s) => s.tagName === 'TR' && !outerCell(s)), between = own.find((s) => s.hasAttribute(SPACER)), tall = heights && own.find((s) => s !== between);
    if (!between && !tall && !outerCell(spacer)) return spotOf(spacer);
    const cells = new Map<El, Spot>();
    let row = between ? spotOf(between)?.before : (tall && copyOf(tall)) ?? undefined;
    for (const at of all) {
      const cell = outerCell(at);
      if (!cell) continue;
      pairCell(cell);
      const spot = spotOf(at), into = spot && outerCell(spot.before) as HTMLTableCellElement | null;
      if (!into || cells.has(into)) continue;
      cells.set(into, spot);
      if (into.rowSpan === 1) row ??= into.parentElement!;
    }
    if (!(row instanceof HTMLTableRowElement) || row.closest('thead')) return null;
    // Turned text stands whole in one part of its cell, moved there by the end of the page before.
    const rows = Array.from(spacer.closest('.tiptap > .tableWrapper')?.querySelectorAll<HTMLTableRowElement>(`:scope > table > * > tr:not([${SPACER}])`) ?? []);
    for (const cell of [...spansInto(row), ...(between ? [] : Array.from(row.cells))]) {
      const box = cell.querySelector<El>(':scope > .print-turned'), own = rows[(cell.parentElement as HTMLTableRowElement).rowIndex]?.cells[cell.cellIndex];
      if (!box || !own) continue;
      range.selectNodeContents(own);
      const { top, bottom } = range.getBoundingClientRect();
      if (grid.pageAt(((top + bottom) / 2 - base) / k) === page + 1) cells.set(cell, { before: box });
    }
    return between || cells.size || tall ? { row, cells, between: !!between, heights } : null;
  });
}

// Parts a cell at a place in it, or leaves its later part empty.
function partCell<T extends El>(cell: T, spot?: Spot): T {
  const rest = cell.cloneNode(false) as T;
  if (!spot) return rest;
  const { before, text, hyphen } = spot, range = document.createRange(), chain: El[] = [];
  for (let el = text ? before : before.parentElement!; el !== cell; el = el.parentElement!) chain.unshift(el);
  if (text) range.setStart(text.node, text.at);
  else {
    range.setStartBefore(before);
    if (before.matches(`${BLOCK}, .print-turned`)) before.style.marginTop = before.style.paddingTop = '0';
    for (let el = before.previousElementSibling as El | null; el; el = el.matches(HOLDER) ? el.lastElementChild as El | null : null) el.style.marginBottom = '0';
  }
  range.setEnd(cell, cell.childNodes.length);
  const items = chain.map((el) => (el.matches('ol') ? Array.from(el.children).findIndex((li) => range.comparePoint(li, 0) >= 0 || li.contains(range.startContainer)) : -1));
  rest.append(range.extractContents());
  let at: El = rest;
  chain.forEach((el, i) => {
    at = at.firstElementChild as El;
    at.removeAttribute('id');
    if (items[i] > 0) at.setAttribute('start', String((el as HTMLOListElement).start + items[i]));
    if (el.matches('li') && el.firstElementChild) at.classList.add('print-goes-on');
    if (el === before) partText(el, at, hyphen);
  });
  return rest;
}

// The first column of each of a table's cells.
function columnsOf(table: HTMLTableElement): Map<Element, number> {
  const taken: boolean[][] = [], out = new Map<Element, number>();
  Array.from(table.rows).forEach((row, r) => {
    let at = 0;
    for (const cell of Array.from(row.cells)) {
      while (taken[r]?.[at]) at++;
      out.set(cell, at);
      for (let i = r; i < r + cell.rowSpan; i++) for (let j = at; j < at + cell.colSpan; j++) (taken[i] ??= [])[j] = true;
    }
  });
  return out;
}

// Parts the cells spanning into a row a page opens with: each goes on in a cell of that row, its text from the
// place it has there, so the table can end between the rows (putFoot).
function partSpans({ row, cells }: RowSpot): Spot {
  const spans = spansInto(row), columns = spans.length ? columnsOf(row.closest('table')!) : null;
  for (const cell of spans) {
    const spot = cells.get(cell), rest = partCell(cell, spot), above = row.rowIndex - (cell.parentElement as HTMLTableRowElement).rowIndex;
    rest.rowSpan = cell.rowSpan - above;
    cell.rowSpan = above;
    // The text that goes on does so from the top, however the cell sets it.
    if (spot && !(spot.before.matches('.print-turned'))) rest.style.verticalAlign = 'top';
    const column = columns!.get(cell)!;
    row.insertBefore(rest, Array.from(row.cells).find((c) => columns!.get(c)! > column) ?? null);
    columns!.set(rest, column);
  }
  return { before: row };
}

// Parts a row where a page of the editor ends in it, its later part becoming a row of its own.
function partRow({ row, cells, heights }: RowSpot): Spot {
  const later = row.cloneNode(false) as HTMLTableRowElement, own = Array.from(row.cells).filter((c) => c.rowSpan === 1);
  for (const cell of [...spansInto(row), ...Array.from(row.cells)]) if (!own.includes(cell)) cell.rowSpan++;
  for (const cell of own) {
    const rest = later.appendChild(partCell(cell, cells.get(cell)));
    for (const el of [cell, rest]) el.style.height = '';
  }
  [row, later].forEach((el, i) => { el.style.height = heights ? `${cut2(heights[i])}px` : ''; delete el.dataset.grown; });
  later.style.breakBefore = '';
  partBox(row, later);
  row.after(later);
  return partSpans({ row: later, cells });
}

// A plain box of blocks, a table of contents for one: neither columns nor a frame.
function stacked(el: El): boolean {
  const s = getComputedStyle(el);
  return s.display === 'block' && s.float === 'none' && s.position === 'static' && s.columnCount === 'auto' && s.breakInside === 'auto'
    && Array.from(el.children).every((c) => !getComputedStyle(c).display.startsWith('inline'));
}

// The last place at or above `limit` where a page can end, looked for among `root`'s children.
function cutAbove(root: El, from: number, limit: number): Spot | null {
  const rows = root instanceof HTMLTableElement ? Array.from(root.rows) : null;
  const joined = new Set(rows?.flatMap((row, i) => Array.from(row.cells).flatMap((c) => Array.from({ length: c.rowSpan - 1 }, (_, n) => i + n + 1))));
  // The rows a page repeats never stand alone at its foot.
  if (rows) for (let n = (root as HTMLTableElement).tHead?.rows.length ?? 0; n > 0; n--) joined.add(n);
  const children = rows ?? (Array.from(root.children) as El[]);
  let i = children.findIndex((c) => c.getBoundingClientRect().bottom > limit);
  if (i < 0) return null;
  const el = children[i];
  if (el.matches('ul, ol, li, table') || (el.matches('div:not(.note)') && stacked(el))) {
    const inner = cutAbove(el, from, limit);
    if (inner) return inner;
  } else if (el.matches(BLOCK) && el.dataset.keepLines !== 'true') {
    // Two lines at least on either page, in a row any.
    const least = el.closest('td, th') ? 1 : 2, lines = textLines(el), at = lines.findIndex((l) => l.bottom > limit), n = Math.min(at, lines.length - least);
    if (n >= least && lines[n].top > from + 1) {
      const nodes = textNodes(el), middle = (lines[n].top + lines[n].bottom) / 2;
      for (const c of characters(nodes)) {
        if (c.rect.bottom <= middle) continue;
        const text = textOf(nodes), parted = getComputedStyle(el).hyphens === 'auto' && CASED.test(text.slice(c.at - 1, c.at + 1));
        return { before: el, text: spotIn(el, text, c.at)!, hyphen: parted };
      }
    }
  }
  // A heading, or what its paragraph keeps to the next, moves on with it.
  while (i > 0 && (joined.has(i) || (!rows && children[i - 1].matches('h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, [data-keep-next="true"]')))) i--;
  return i > 0 && children[i].getBoundingClientRect().top > from + 1 ? { before: children[i] } : null;
}

// The row a limit falls in with the places its cells can end at above it; null where nothing would stay.
function rowAbove(root: El, limit: number): RowSpot | null {
  const row = Array.from(root.querySelectorAll<HTMLTableRowElement>(':scope > table > tbody > tr')).find((r) => {
    const { top, bottom } = r.getBoundingClientRect();
    return top < limit && bottom > limit;
  });
  if (!row || row.dataset.cantSplit === 'true' || heightSet(row) || !parts(row)) return null;
  const cells = new Map<El, Spot>(), { top } = row.getBoundingClientRect();
  let stays = false;
  for (const cell of Array.from(row.cells)) {
    const first = cell.firstElementChild as El | null, spot = cutAbove(cell, top, limit);
    if (spot) cells.set(cell, spot);
    else if (first && (cell.lastElementChild as El).getBoundingClientRect().bottom > limit) cells.set(cell, { before: first });
    stays ||= !!first && cells.get(cell)?.before !== first || !!cells.get(cell)?.text;
  }
  return stays && cells.size ? { row, cells } : null;
}

// A later page's end is cut first, so the second part, cloned, keeps the mark of one.
function partBox(whole: El, rest: El): void {
  rest.removeAttribute('id');
  for (const key of ['sectionBreak', 'pageBreakBefore', 'dropCap']) delete rest.dataset[key];
  whole.classList.add('print-cut');
  rest.classList.add('print-rest');
}

// The two parts of a paragraph a page ends in: the last line of the first is no last line.
function partText(whole: El, rest: El, hyphen?: boolean): void {
  const justified = getComputedStyle(whole).textAlign === 'justify', end = textNodes(whole).pop();
  if (hyphen) whole.append('-');
  else if (end && justified) end.data = end.data.trimEnd();
  if (justified && whole.lastElementChild?.tagName !== 'BR') whole.style.textAlignLast = 'justify';
  partBox(whole, rest);
}

// Ends a page: a paragraph or table goes on in a second one, as the page's parser ends a
// paragraph where a block begins and a table's own borders would frame the notes.
// Where a block begins with the floats that keep it clear of a header's frames (printHoles.ts).
const withHoles = (el: El): El => {
  while (el.previousElementSibling?.matches('[data-page-hole]')) el = el.previousElementSibling as El;
  return el;
};

// Takes the space below the last block above a place, in a list the one of its last paragraph.
function dropSpaceBelow(before: El, above: Element | null = withHoles(before).previousElementSibling): void {
  for (let el = above as El | null; el; el = el.matches('ul, ol, li') ? el.lastElementChild as El | null : null) el.style.marginBottom = '0';
}

// How far below its page's text area a table goes on under a header's frame, which no float clears for rows.
function rowGaps(live: El): number[] {
  const { grid } = readVerticalMargins(live);
  const holes = document.documentElement.style.getPropertyValue('--pb-zone-holes') !== '';
  return pageSpacers(live).map(({ spacer, open }) => (holes && spacer.closest('tr') ? open - grid.contentTopOf(grid.pageAt(open + 1)) : 0));
}

// `gap`: the room kept above the rows of a table that goes on.
function putFoot(foot: El, { before, text, hyphen }: Spot, forced: boolean, repeats: boolean, gap: number): void {
  if (!text && before.tagName !== 'TR') {
    // No space above the first block, in a list the one of its first paragraph; a manual break keeps its own.
    if (!forced) for (let el: El | null = before; el && !el.matches(BREAKS); el = el.matches(HOLDER) ? el.firstElementChild as El | null : null) {
      el.style.marginTop = '0';
      if (el.matches(BLOCK) && !el.matches('.note')) el.style.paddingTop = '0';
    }
    // No space below the last block, which could push an empty foot over the page's end.
    if (!foot.childElementCount) dropSpaceBelow(before);
    withHoles(before).before(foot);
    return;
  }
  const whole = text ? before : before.closest('table')!, rest = whole.cloneNode(false) as El;
  if (text) {
    const range = document.createRange();
    range.setStart(text.node, text.at);
    // The floats of the next page's header stand before its text: left here, they would take a place on this page.
    for (let el = text.at ? null : text.node.previousSibling; el instanceof Element && el.matches('[data-page-hole]'); el = el.previousSibling) range.setStartBefore(el);
    range.setEnd(whole, whole.childNodes.length);
    rest.append(range.extractContents());
  } else {
    before.style.breakBefore = '';
    const body = before.parentElement!.cloneNode(false);
    for (const part of Array.from(whole.querySelectorAll(repeats ? ':scope > :is(colgroup, thead)' : ':scope > colgroup'))) rest.append(part.cloneNode(true));
    rest.append(body);
    for (let row: Element | null = before, below; row; row = below) {
      below = row.nextElementSibling;
      body.appendChild(row);
    }
  }
  if (text) partText(whole, rest, hyphen);
  else partBox(whole, rest);
  if (gap) rest.style.setProperty('margin-top', `${cut2(gap)}px`, 'important');
  whole.after(foot, rest);
}

// The element an opening tag makes.
const boxOf = (tag: string): El => {
  const box = document.createElement('div');
  box.innerHTML = tag;
  return box.firstElementChild as El;
};

/** Ends the print page's pages where the editor's end, up to `held` (`pageEnds`) and the last note's, each
 *  with its footnotes. `css` and `tags` (paper, text host) are the print page's, `sheets` each section's text
 *  area; `carried` open sections whose next page is of another kind, begun at `data-print-section`. */
export async function placeNotes(host: El, css: string, sheets: Sheet[], tags: { paper: string; host: string }, { over, held }: { over: number; held: number }, carried: El[] = []): Promise<void> {
  const live = livePage();
  if (!live) return;
  let section = host.querySelector<El>('.note-section')!;
  if (!section) {
    section = host.appendChild(document.createElement('div'));
    section.className = 'note-section';
  }
  const { items, line } = measuredNotes(live, Array.from(section.querySelectorAll<El>('.note'))), [flowing] = flowNotes(live);
  // Notes in the flow go on as text, on a page of their own or below it; the footnotes wait in a section behind them.
  const list = flowing ? section : null;
  if (list) {
    if (!getComputedStyle(flowing).getPropertyValue('--run-on')) list.dataset.pageBreakBefore = 'page';
    section = document.createElement('div');
    section.className = 'note-section';
    list.after(section);
  }
  if (!items.length && !carried.length && !held) {
    if (!section.childElementCount) section.remove();
    return;
  }
  const { grid } = readVerticalMargins(live), ends = pageSpacers(live).map((s) => s.page), closing = lastBlock(live);
  // The last page ends in no spacer.
  if (closing) ends.push(lastPage(live, closing, grid));
  const gaps = rowGaps(live), found = editorSpots(live, host).map((s) => (s && list && !('row' in s) && !s.text && s.before === list.firstElementChild ? { before: list } : s)), needed = carried.length ? Infinity : Math.max(held, ...items.map((i) => i.page));
  if (list) section.append(...items.map((n) => n.copy));
  const running = new Set(list ? runningOn(flowNotes(live)).flatMap((on, i) => (on ? [list.children[i]] : [])) : []);
  const band = flowing ? px(getComputedStyle(flowing).getPropertyValue('--endnote-band')) : 0;
  // The separator a page begun at a spot in them opens with: none before the first.
  const ruleAt = ({ before, text }: Spot): El | undefined => {
    const above = before.previousElementSibling as El | null;
    if (!running.has(before) || (!text && !(above && running.has(above)))) return undefined;
    return noteRule(!!text || above?.dataset.noteId === before.dataset.noteId);
  };
  const looks = getComputedStyle(live);
  const look = [...INHERITED, ...SEPARATOR].map((p) => [p, looks.getPropertyValue(p)]).filter(([, v]) => v).map((p) => p.join(':')).concat('color:var(--color-page-text)').join(';');

  // The page in one length, out of sight, each section at its own width.
  const stage = document.body.appendChild(document.createElement('div'));
  stage.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
  const paper = boxOf(tags.paper);
  const style = document.createElement('style');
  // Columns filled in turn have no end of their own in one length, which a foot of notes needs.
  style.textContent = items.length ? `${css}\n.columns-node { height: var(--col-height, auto); }` : css;
  stage.attachShadow({ mode: 'open' }).append(style, paper);
  const children = Array.from(host.children) as El[], sheetOf = new Map<Element, number>(), forced = new Set<El>();
  let index = 0, area: El | null = null;
  for (const el of children) {
    const head = sectionOpenerEl(el), opens = !!head && index < sheets.length - 1, last = sheets[index];
    if (opens) index++;
    const other = sheets[index].width !== last.width || String(sheets[index].height) !== String(last.height);
    // A section of the same sheet goes on with the page it opens on, whatever its margins.
    const breaks = sheets[index].size !== last.size || (other && !!head?.matches('[data-page-break-before="page"]'));
    if (el !== children[0] && (breaks || el.matches(BREAKS))) forced.add(el);
    // Sections of one width stay in one box: spaces collapse across their border as on the page.
    if (!area || sheets[index].width !== last.width) {
      area = document.createElement('div');
      area.className = 'tiptap';
      area.dataset.emSpans = '';
      area.style.cssText = `width:${sheets[index].width}px;display:flow-root`;
      const outer = paper.appendChild(boxOf(tags.host));
      outer.append(area);
    }
    sheetOf.set(el, index);
    area.append(el);
  }
  const placed: { foot: El; spot: Spot; forced: boolean; carry?: number; shared?: { head: () => El; sheet: number; page: number; after: boolean }; repeats: boolean; gap: number; rule?: El }[] = [];
  try {
    await Promise.all(Array.from(paper.querySelectorAll('img'), (img) => img.decode().catch(() => {})));
    section.style.height = '0';
    section.style.overflow = 'hidden';
    // From the end, so the places found in the text still stand; the rows of later pages are the engine's.
    const spots = found.map((s) => (s && 'row' in s ? (s.between ? { before: s.row } : null) : s));
    for (let i = Math.min(found.length, needed) - 1; i >= 0; i--) { const s = found[i]; if (s && 'row' in s) spots[i] = s.between ? partSpans(s) : partRow(s); }
    // What goes on from a first page with side margins of its own takes the next page's width.
    for (const { firstPage } of sheets) {
      const i = firstPage ? ends.indexOf(firstPage) : -1, spot = i < 0 ? null : spots[i];
      const top = spot && (spot.text || spot.before.matches('li, li *')) ? children.find((el) => el.contains(spot.before)) : null;
      if (!spot || !top?.matches(`${BLOCK}, ul, ol`)) continue;
      const { before, text } = spot, holder = document.createElement('div');
      top.before(holder);
      holder.append(top);
      const rest = partCell(holder, spot).firstElementChild as El;
      holder.replaceWith(top, rest);
      delete rest.dataset.printFirst;
      rest.style.removeProperty('--sec-inset-right');
      sheetOf.set(rest, sheetOf.get(top)!);
      children.splice(children.indexOf(top) + 1, 0, rest);
      spots[i] = { before: rest };
      // The text cut in two is another node there, its paragraph too.
      let part = rest;
      while (text && !part.matches(BLOCK)) part = part.firstElementChild as El;
      if (text) for (const s of spots.slice(i + 1)) if (s?.before === before) {
        s.before = part;
        if (s.text?.node === text.node) s.text = { node: textNodes(part)[0], at: s.text.at - text.at };
      }
    }
    // In one length, a frame hanging below its page would push the next one's text aside.
    const opening = [...forced, ...spots.flatMap((s) => (s && !s.text && s.before.tagName !== 'TR' ? [s.before] : []))];
    for (const el of opening) withHoles(el).classList.add('print-opens');
    const topChild = (el: Element): El => (sheetOf.has(el) ? (el as El) : topChild(el.parentElement!));
    // A section of another width opens a box of its own: the block above it ends the box before.
    const blockAbove = (head: El): Element | null => head.previousElementSibling ?? (sheetOf.has(head) ? children[children.indexOf(head) - 1] ?? null : null);
    // Where the page before a spot ends, with the space below its last block (`end`) and without, and the one after it begins.
    const at = ({ before, text }: Spot): { end: number; bottom: number; start: number } => {
      const box = before.getBoundingClientRect(), shift = drawnShift(getComputedStyle(before));
      if (text) {
        const range = document.createRange(), tall = parseFloat(getComputedStyle(before).lineHeight);
        const lineOf = (node: Text, i: number) => {
          range.setStart(node, i);
          range.setEnd(node, Math.min(node.length, i + 1));
          const r = Array.from(range.getClientRects()).pop() ?? box, line = tall || r.height;
          return { top: r.top + (r.height - line) / 2 - shift, line, height: r.height };
        };
        if (!text.node.length) {
          // Before a frame: below what stands above it, a line of text or another frame.
          let above = text.node.previousSibling;
          while (above && !(above instanceof Element ? (above as El).offsetHeight : above.textContent)) above = above.previousSibling;
          const into = above instanceof Element && !above.matches('img, object, [data-textbox]') && above.textContent ? textNodes(above as El).pop() : above;
          const { top, line } = into instanceof Text ? lineOf(into, into.length - 1) : { top: (above as El | null)?.getBoundingClientRect().bottom ?? box.top - shift, line: 0 };
          return { end: top + line, bottom: top + line, start: top + line };
        }
        const { top: start, line } = lineOf(text.node, text.at), last = text.at ? lineOf(text.node, text.at - 1) : null;
        // A picture in the line that opens the next page lifts it off the one above, which ends this one.
        const end = last?.height && last.top + line < start ? last.top + line : start;
        return { end, bottom: end, start };
      }
      const head = withHoles(before), above = blockAbove(head);
      const start = head === before ? box.top - shift : Math.min(box.top - shift, head.getBoundingClientRect().top), cs = above && getComputedStyle(above);
      const bottom = cs ? above.getBoundingClientRect().bottom - drawnShift(cs) : start;
      return { end: cs ? Math.min(start, bottom + px(cs.marginBottom)) : start, bottom: Math.min(start, bottom), start };
    };
    // What a block opening a page takes above its box, its margin, or leaves out of it (`putFoot`).
    const leadOf = ({ before, text }: Spot): number => {
      let first: El | null = text ? null : before;
      while (first?.matches(HOLDER)) first = first.firstElementChild as El | null;
      if (!first?.matches(BLOCK)) return 0;
      const cs = getComputedStyle(first);
      return forced.has(before) || first.matches(BREAKS) ? px(cs.marginTop) : first.matches('.note') ? 0 : -px(cs.paddingTop);
    };
    const anchors = new Map(Array.from(paper.querySelectorAll<El>('[data-note-ref]'), (a) => [a.dataset.noteRef, a]));
    let left = items, owed = carried;
    const further: El[] = [];
    // The section a page begins in, where one begun mid-page has none of its own pages yet.
    const carry = ({ before }: Spot): number | undefined => {
      const top = children.indexOf(topChild(before)), opens = forced.has(before) && !!sectionOpenerEl(before);
      const passed = owed.filter((el) => children.indexOf(el) < top + (opens ? 0 : 1));
      owed = owed.slice(passed.length);
      return passed.length && !opens ? sheetOf.get(passed[passed.length - 1]) : undefined;
    };
    // Whether a section begins mid-page above a spot, on the page it ends.
    const shares = ({ before, text }: Spot) => owed.some((el) => el !== children[0] && (el !== before || text) && !forced.has(el) && children.indexOf(el) <= children.indexOf(topChild(before)));
    // The notes whose anchors stand above a spot, and the room they take.
    const due = ({ before, text }: Spot) => {
      const range = document.createRange();
      if (text) range.setStart(text.node, text.at);
      else range.setStartBefore(before);
      // A row's cells run side by side, so a later note may stand above.
      let above = true;
      const own = pages.findIndex((p) => p.spot?.before === before && p.spot.text?.node === text?.node && p.spot.text?.at === text?.at);
      const page = before === section ? ends[ends.length - 1] : ends[own] ?? ends[0] + placed.length;
      return left.filter(({ copy, late, page: ownPage }) => {
        if (late) return ownPage <= page;
        const a = anchors.get(copy.dataset.noteId);
        if (a) above = range.comparePoint(a, 0) < 0;
        return above;
      });
    };
    const roomOf = (notes: Item[]) => (notes.length ? notes.reduce((sum, n) => sum + n.height, line) : 0);
    const end: Spot = { before: section };
    const stops: Spot[] = [...Array.from(forced, (el) => ({ before: el })), end].filter((s, i, all) => all.findIndex((o) => o.before === s.before) === i);
    const layPages = () => (closing ? [...spots, null] : spots).map((spot, i) => ({ spot, from: i ? (spots[i - 1] ? at(spots[i - 1]!).start : null) : paper.getBoundingClientRect().top }));
    let pages = layPages();
    const heldTo = () => Math.max(...spots.slice(0, held).map((spot) => (spot ? at(spot).start : -Infinity)));
    // Measured again only where a row was parted: each place makes a Range, and the DOM updates them all.
    let reach = heldTo();
    // Parts the row a page's room ends in, above the notes it then has.
    const inRow = (limit: number): Spot | null => {
      for (let to = limit, tries = 0; tries < 12; tries++) {
        const cut = Array.from(paper.querySelectorAll<El>('.tiptap'), (a) => rowAbove(a, to)).find(Boolean);
        if (!cut) return null;
        const above = due({ before: cut.row }), inside = left.filter(({ copy }) => {
          const a = anchors.get(copy.dataset.noteId);
          if (!a || !cut.row.contains(a) || above.some((n) => n.copy === copy)) return false;
          const spot = cut.cells.get(outerCell(a)!);
          return !spot || due(spot).some((n) => n.copy === copy);
        });
        const room = limit - roomOf([...above, ...inside]);
        if (room < to - 0.5) { to = room; continue; }
        const spot = partRow(cut);
        [pages, reach] = [layPages(), heldTo()];
        return spot;
      }
      return null;
    };
    const topmost = paper.getBoundingClientRect().top, finals: { head: () => El; sheet: number; page: number; after: boolean }[] = [];
    let begin = topmost, sheet = 0, first = true, repeated = 0, lead = 0, opened: Spot | null = null, onPage = 0;
    // Left where the page's number is even, as its zones and so its room are.
    const { numbers } = shownPageNumbers(), side = (page: number) => (isLeftPage(numbers[page - 1] ?? page) ? 1 : 0);
    for (let guard = 0; (left.length || owed.length || begin < reach - 1) && guard < 5000; guard++) {
      // The engine may set a line beside a frame anew at any time, moving what follows.
      const next = pages.findIndex((p) => p.from !== null && p.from >= begin - 1), before = next > 0 ? spots[next - 1] : null;
      if (before && Math.abs(at(before).start - pages[next].from!) > 0.5) {
        if (opened) begin = at(opened).start;
        [pages, reach] = [layPages(), heldTo()];
      }
      // A little short of the page, as the engine's own line heights come out a pixel or two apart; the foot is
      // drawn that much lower: a `top` would make the last page overflow into one more.
      const own = pages.findIndex((p) => p.from !== null && Math.abs(p.from - begin) <= 1), tall = own < 0 ? 0 : grid.contentBottomOf(ends[own]) - grid.contentTopOf(ends[own]);
      onPage = own < 0 ? onPage + 1 : ends[own];
      const height: number = (first ? sheets[sheet].first : sheets[sheet].height)[side(onPage)] - repeated - lead;
      // Notes stand above the page's own footer, which may reach further than the section's.
      const clear = Math.min(height, own < 0 ? height - sheets[sheet].spare : tall - repeated - lead), bottom = begin + clear - SHORT;
      // A page that begins where the editor's does may be as full as the editor's, half a px of measuring aside.
      const full = own >= 0 ? begin + height + over + 0.5 : bottom;
      const fits = (s: Spot | null, limit = bottom): s is Spot => {
        if (!s) return false;
        const { end: e, bottom: text } = at(s), room = roomOf(due(s));
        return e > begin + 1 && (room ? text + room <= Math.min(limit, begin + clear + over - 0.25) : text <= Math.max(limit, begin + height));
      };
      const stop = stops.find((s) => at(s).start > begin + 1) ?? end, until = at(stop).start;
      const mine = own < 0 ? null : pages[own].spot;
      // A part of a row set higher than a page fills its page, whatever the engine made of the lines above it.
      const part = mine && !mine.text ? mine.before.previousElementSibling as El | null : null;
      if (part?.matches('tr.print-cut') && part.style.height) {
        const past = at(mine!).end - (begin + clear - roomOf(due(mine!)) - 1);
        if (past > 0) {
          for (const el of [part, ...Array.from(part.querySelectorAll<El>(':scope > * > .print-turned'))]) el.style.height = `${cut2(Math.max(0, px(el.style.height) - past))}px`;
          [pages, reach] = [layPages(), heldTo()];
        }
      }
      let spot: Spot | null = mine && at(mine).start < until - 1 && fits(mine, full) ? mine : fits(stop, full) ? stop : null;
      // The editor's own place, unless the page before took part of that page's text already.
      if (!spot) spot = pages.filter((p) => p.from !== null && p.from >= begin - 1 && p.from < begin + height && p.spot && at(p.spot).start < until && fits(p.spot, Math.abs(p.from - begin) <= 1 ? full : bottom)).pop()?.spot ?? null;
      if (!spot && until > bottom) {
        const parted = inRow(bottom);
        if (parted && fits(parted)) spot = parted;
      }
      // Columns the page ends in go on in the next one's, which only the engine lays out.
      const inColumns = !spot && Array.from(paper.querySelectorAll<El>(`${engineColumns(live)}, .toc-cols`)).some((c) => {
        const box = c.getBoundingClientRect();
        return box.top < bottom && box.bottom > bottom && !due({ before: c }).length;
      });
      for (let limit = left.length ? bottom : begin + clear, tries = 0; !spot && !inColumns && tries < 12; tries++) {
        const cut = Array.from(paper.querySelectorAll<El>('.tiptap'), (a) => cutAbove(a, begin, limit)).find(Boolean);
        if (!cut || at(cut).end <= begin + 1) break;
        if (fits(cut)) spot = cut;
        else limit = Math.min(limit - 1, bottom - roomOf(due(cut)));
      }
      if (!spot) {
        // A page the engine has to end itself, in a row or columns: its notes come on the next.
        if (bottom >= until) {
          if (stop === end) break;
          begin = until;
          opened = stop;
          const from = carry(stop);
          if (from !== undefined) stop.before.dataset.printSection = String(from);
          sheet = sheetOf.get(topChild(stop.before))!;
          first = !!sectionOpenerEl(stop.before);
          lead = leadOf(stop);
        } else [begin, first, lead, opened] = [bottom, false, 0, null];
        repeated = 0;
        continue;
      }
      // The engine takes a frame that hangs below its paragraph on past a break, unless the foot stands below it.
      const notes = due(spot), least = notes.length ? bottom - roomOf(notes) : begin + height + over, between = !spot.text && spot.before !== section;
      // The space below the text's last block gives way to the notes, as in the editor.
      if (!spot.text && notes.length && at(spot).end > least) dropSpaceBelow(spot.before, blockAbove(withHoles(spot.before)));
      const under = at(spot).end;
      // The space below such a frame falls away at the page's end.
      if (between && at(spot).start > least) for (const frame of Array.from(withHoles(spot.before).previousElementSibling?.querySelectorAll<El>('.print-frame, img') ?? [])) {
        if (getComputedStyle(frame).float !== 'none' && frame.getBoundingClientRect().bottom > under) frame.style.marginBottom = '0';
      }
      const below = at(spot).start, clears = between && below > under + 0.5 && below <= least;
      const room = notes.length ? Math.max(bottom - (clears ? below : under), roomOf(notes)) : 0;
      const foot = document.createElement('div');
      foot.className = `print-foot${spot.before === section ? '' : ' print-foot-breaks'}`;
      foot.style.cssText = `${look};height:${cut2(room)}px;translate:0 ${notes.length ? cut2(Math.max(0, begin + clear - (clears ? below : under) - room)) : 0}px${clears ? ';clear:both' : ''}`;
      const holder = spot.text ? spot.before.parentElement! : spot.before.tagName === 'TR' ? topChild(spot.before).parentElement! : spot.before.parentElement!;
      const h = holder.getBoundingClientRect(), cs = getComputedStyle(holder), page = topChild(spot.before).parentElement!.getBoundingClientRect();
      const inset = page.left - h.left - parseFloat(cs.paddingLeft) - parseFloat(cs.borderLeftWidth);
      // On paper, columns filled in turn take all the page is high, and the foot would come on the next.
      const above = between ? blockAbove(withHoles(spot.before)) as El | null : null;
      if (room && above?.matches('.columns-node') && getComputedStyle(above).columnFill === 'auto') {
        if (above.style.getPropertyValue('--col-height')) above.style.height = `${px(getComputedStyle(above).height) + 0.5}px`; // whole again: a row may fill it
        else above.style.columnFill = 'balance';
      }
      let top = room;
      for (const { copy, height: tall } of [...notes].reverse()) {
        top -= tall;
        // A note's own indents and its style's are its margins at the sides. Right-to-left text would keep a `right`, not the left.
        const own = getComputedStyle(copy), sides = px(own.marginLeft) + px(own.marginRight);
        copy.style.cssText += `;margin-block:0;top:${cut2(top)}px;left:${cut2(inset)}px;right:auto;width:${((first && sheets[sheet].firstWidth) || sheets[sheet].width) - sides}px`;
        foot.prepend(copy.cloneNode(true));
      }
      if (notes.length) (foot.firstElementChild as El).dataset.notePageFirst = 'true';
      if (notes[0]?.on) (foot.firstElementChild as El).dataset.noteGoesOn = '';
      // The page's first element, known once the feet stand.
      const last = placed.at(-1), from = opened?.before ?? (placed.length || begin > topmost ? null : children[0]);
      const apart = !!sheets[sheet].apart?.has(onPage);
      const head = !from || (!apart && !(sheets[sheet].alone && shares(spot))) ? undefined : last?.spot === opened ? () => last!.foot.nextElementSibling as El : () => from;
      // Its section goes on past it under the name its pages share, unless another one opens there.
      const after = apart && spot.before !== section && !(forced.has(spot.before) && sectionOpenerEl(spot.before));
      const shared = head && { head, sheet, page: onPage, after };
      const put = { foot, spot, forced: forced.has(spot.before), shared, carry: spot.before === section ? undefined : carry(spot), repeats: true, gap: 0, rule: ruleAt(spot) };
      placed.push(put);
      left = left.filter((n) => !notes.includes(n));
      if (spot.before === section) {
        // The rest of a note below the text's end has pages of its own.
        for (const page of new Set(left.filter((n) => n.late).map((n) => n.page))) {
          const more = foot.cloneNode(false) as El, own = left.filter((n) => n.late && n.page === page), high = sheets[sheet].height[side(page)] - SHORT;
          let y = high;
          for (const { copy, height: tall } of [...own].reverse()) {
            copy.style.cssText += `;margin-block:0;top:${cut2(y -= tall)}px;left:0;width:${sheets[sheet].width}px`;
            more.prepend(copy.cloneNode(true));
          }
          Object.assign((more.firstElementChild as El).dataset, { notePageFirst: 'true', ...(own[0].on ? { noteGoesOn: '' } : {}) });
          Object.assign(more.style, { height: `${cut2(high)}px`, translate: `0 ${SHORT}px` });
          (further.at(-1) ?? foot).classList.add('print-foot-breaks');
          further.push(more);
          left = left.filter((n) => !own.includes(n));
        }
        break;
      }
      begin = at(spot).start;
      opened = spot;
      lead = leadOf(spot) + (put.rule ? band : 0);
      repeated = spot.before.tagName === 'TR' ? spot.before.closest('table')!.tHead?.getBoundingClientRect().height ?? 0 : 0;
      sheet = sheetOf.get(topChild(spot.before))!;
      // A head that leaves no room for the row below it is not repeated (pageBreaks.ts).
      if (repeated && !spot.before.matches('.print-rest, .print-parts')) {
        const row = spot.before, own = left.filter(({ copy }) => row.contains(anchors.get(copy.dataset.noteId) ?? null));
        if (repeated + row.offsetHeight + roomOf(own) > sheets[sheet].height[side(onPage + 1)] - SHORT) [repeated, put.repeats] = [0, false];
      }
      if (spot.before.tagName === 'TR') {
        const gap = (gaps[spots.indexOf(spot)] ?? 0) - repeated;
        if (gap > 2) { put.gap = gap; lead += gap; }
      }
      first = forced.has(spot.before) && !!sectionOpenerEl(spot.before);
    }
    // The last page, which the loop has no more to do on.
    const final = placed.at(-1), number = ends[pages.findIndex((p) => p.from !== null && Math.abs(p.from - begin) <= 1)];
    if (final && final.spot === opened && final.spot.before !== section && sheets[sheet].apart?.has(number)) {
      finals.push({ head: () => final.foot.nextElementSibling as El, sheet, page: number, after: false });
    }
    for (const el of opening) withHoles(el).classList.remove('print-opens');
    // From the end, so the places found in the text still stand.
    for (const { foot, spot, forced: opens, carry, repeats, gap, rule } of placed.reverse()) {
      putFoot(foot, spot, opens, repeats, gap);
      if (rule) foot.after(rule);
      if (spot.before === section) foot.after(...further);
      if (carry !== undefined) (foot.nextElementSibling as El).dataset.printSection = String(carry);
    }
    for (const { foot, shared } of [...placed, ...finals.map((shared) => ({ foot: section, shared }))]) if (shared) {
      const { dataset } = shared.head(), next = shared.after ? foot.nextElementSibling as El | null : null;
      if (next) [next.dataset.printSection, next.dataset.printAfter] = [next.dataset.printSection ?? String(shared.sheet), ''];
      dataset.printSection ??= String(shared.sheet);
      dataset.printShared = String(shared.page);
    }
    for (const { copy } of items) if (!left.some((n) => n.copy === copy)) copy.remove();
  } finally {
    section.style.height = section.style.overflow = '';
    host.replaceChildren(...Array.from(paper.querySelectorAll<El>(':scope > .tiptap-host > .tiptap')).flatMap((a) => Array.from(a.childNodes)));
    stage.remove();
  }
  if (!section.childElementCount) section.remove();
}

export const NOTES_CSS = `
.paper .tiptap .print-cut:not(table) { border-bottom: 0 !important; }
.paper .tiptap .print-rest:not(table) { border-top: 0 !important; }
.paper .tiptap tr.print-cut > :is(td, th) { padding-bottom: 0 !important; }
.paper .tiptap tr.print-rest > :is(td, th) { padding-top: 0 !important; }
.paper .tiptap .print-goes-on > ::before { content: none !important; }
.paper .tiptap .print-cut { margin-bottom: 0 !important; padding-bottom: 0 !important; }
.paper .tiptap .print-rest { margin-top: 0 !important; padding-top: 0 !important; text-indent: 0 !important; }
.paper .tiptap .print-foot { position: relative; margin: 0; padding: 0; text-indent: 0; line-height: normal; break-inside: avoid; }
.paper .tiptap .print-opens { clear: both; }
.paper .tiptap .print-foot-breaks { break-after: page; }
.paper .tiptap > .note-section > .note[data-note-kind='footnote'] { position: static; }
`;
