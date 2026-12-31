// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { canJoin, canSplit } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TableMap } from '@tiptap/pm/tables';
import {
  readVerticalMargins, bandAt, anchorPagesOf, noteRestsOf, measureFootnotes, FORCE_PAGE_RECALC, LAYOUT_ANSWER, LAYOUT_RESTART, isSplitPane, isPageless, isDraft, draftFragmentTop, blockDeco, isBlockDeco, repairDecos, decoMapping,
  endsHyphenated, trueLineStart,
} from './pageBreaks';
import {
  sameColumnsAttrs, columnsChain, COLUMNS_FIT_MARGIN_PX, MIN_TAIL_LINES, DEFAULT_LINE_PX, headFitPx, keepsNext, keptRun, headFramePx, columnFrames, lineRects, lineAdvance, opensPage,
  isListEl, firstText, bandsIn, sunkBandsIn,
  type LineRect,
} from './columns';
import { continued, cutList, seamDepth } from '../joinParts';
import { SHEET_CHANGED } from './listMarker';
import { coordsAt } from './overlay';
import { tabStopsKey } from './tabStops';
import { inSession, writesLayout } from '../layoutWriter';
import { headerRowCount } from '../../utils/headerRows';
import { drawnZoom } from '../../utils/zoom';
import { changedRanges } from '../changedRanges';
import { balanceColumns, bandShift, brokenTextPx, fillColumns, flowPlaces, listLines, measureColumnBlocks, sectionBands, sideFrames, rowHeight, rowsTearInColumns, tablesWholeInColumns, ROW_LEAD_PX, headerRowsOf, tableRowEls, type ColumnPlan, type MeasuredBlock } from './columnFill';

// Cross-page column flow: keeps a columns chain's fragmentation in sync with the
// page grid (split an overflowing fragment at a block or line boundary and any before a
// manual page break, pull a fragment with room back) via layout-only transactions that never enter undo history.

const flowKey = new PluginKey<number>('columnsFlow');
export const FLOW_TX = 'columnsFlowTx';

// Split underfill guard: the balanced-height estimate (sum of block heights / count)
// ignores line quantization, so leave a little headroom.
const SAFETY_PX = 16;
// A pull-back (join) must fit by clearly more than the estimate error (~one line +
// margins), or a join whose real height exceeds the estimate re-splits forever.
const HYSTERESIS_PX = 40;
const MIN_BLOCK_PX = 16;
// The pause after an edit in which every section is cut afresh where a fresh open would cut
// it otherwise (`staleCut`): the join's HYSTERESIS_PX keeps a cut an edit made stale.
const RECUT_IDLE_MS = 1500;
// Height slack on the open last fragment: a freshly typed line must still fit
// column 1 before the next pass grows the decoration, or every line flashes into
// column 2 for one frame.
const OPEN_HEIGHT_SLACK_PX = 40;
// Pass budget per external change: a pass fixes what it can judge, the next measures
// the geometry it changed; bounded against estimate-driven oscillation. The op budget
// within a pass pages a whole section in one go — a split per page.
const MAX_FLOW_PASSES = 48;
const MAX_FLOW_OPS = 64;

type Fragment = { pos: number; node: PMNode };

// Live per-fragment view of the flow's decisions, for the dev Debug dump.
export type ColumnsFlowDebug = {
  timestamp: string;
  fragments: Array<{
    pos: number;
    blocks: number;
    page: number;
    top: number;
    availablePx: number;
    contentPx: number;
    usedPerColumnPx: number;
    count: number;
    hasNext: boolean;
    openAtDocEnd: boolean;
    decorated: boolean;
    firstBlockNeedPx: number;
    overflow: boolean;
    join: null | { needPx: number; headIsJoinPrev: boolean; roomPx: number; wouldJoin: boolean };
  }>;
};

const flowDebugAccessors = new WeakMap<EditorView, () => ColumnsFlowDebug | null>();

export function getColumnsFlowDebug(view: EditorView): ColumnsFlowDebug | null {
  return flowDebugAccessors.get(view)?.() ?? null;
}

// A block's flowed height in document px: the sum of its rects per column, less the column
// spacers in it. A text block broken between columns fills the first to its foot: blank room
// there beyond the cut's own headroom (a line's) is no text, so its lines count instead.
function blockHeightPx(el: Element, scale: number, bands: HTMLElement[], above = 0): number {
  let h = 0;
  for (const r of Array.from(el.getClientRects())) h += r.height;
  for (const s of Array.from(el.querySelectorAll('[data-col-spacer]'))) {
    for (const r of Array.from(s.getClientRects())) h -= r.height;
  }
  const lines = brokenTextPx(el, scale, bands, above);
  h = h / scale + bandShift(el, bands, scale, above);
  return lines !== null && h - lines > SAFETY_PX ? lines : h;
}

// A section's blocks, without the spacers placed between them.
function sectionBlocks(el: Element): HTMLElement[] {
  return Array.from(el.children).filter(
    (c) => !(c as HTMLElement).dataset?.pageBreakSpacer && !(c as HTMLElement).dataset?.colSpacer,
  ) as HTMLElement[];
}

// Room a column spacer leaves below itself: less than any line, more than the plan's error.
const SPACER_GAP_PX = 3;
// Painted places are 32-bit floats: the same lines add up a few 1e-4 px apart by how far the
// page is scrolled. Less than an engine's layout unit (1/64 px), so no whole px turns on it.
const MEASURE_NOISE_PX = 0.01;

// What fills the rest of a column so the next line opens the next one: a block, inside a
// paragraph too, since Firefox ignores a forced break there (probed). Between two table
// rows it is a row spanning the table's `columns`.
// `clear`: it stands below the column's side frame, or Firefox keeps the frame's room free
// beside the next column's first lines.
function columnSpacer(height: number, columns = 0, clear = false): HTMLElement {
  const el = document.createElement(columns ? 'tr' : 'div');
  el.dataset.colSpacer = 'true';
  el.setAttribute('contenteditable', 'false');
  el.style.height = `${height}px`;
  if (clear) el.style.clear = 'both';
  if (columns) {
    const cell = document.createElement('td');
    cell.colSpan = columns;
    // On the cell too: a flex row (Firefox, editor.css) is as tall as its cells.
    cell.style.height = `${height}px`;
    el.appendChild(cell);
  }
  return el;
}

// A table row as its copy at a column's top shows it: no caret, no selection tint, no
// resize handle; out of the table's rows (tableRowEls) by its mark.
function headerRowMarkup(row: HTMLElement): string {
  const copy = row.cloneNode(true) as HTMLElement;
  for (const el of Array.from(copy.querySelectorAll('.column-resize-handle'))) el.remove();
  for (const el of [copy, ...Array.from(copy.querySelectorAll<HTMLElement>('[class]'))]) {
    el.classList.remove('selectedCell', 'ProseMirror-selectednode');
    if (!el.classList.length) el.removeAttribute('class');
  }
  for (const el of Array.from(copy.querySelectorAll('[contenteditable]'))) el.removeAttribute('contenteditable');
  return copy.outerHTML;
}

function headerCopyRow(html: string): HTMLElement {
  const holder = document.createElement('tbody');
  holder.innerHTML = html;
  const row = (holder.firstElementChild as HTMLElement | null) ?? document.createElement('tr');
  row.dataset.colHeader = 'true';
  row.setAttribute('contenteditable', 'false');
  return row;
}

// WebKit keeps a row's and its lines' push past a column end they no longer meet once a
// spacer row above has moved them, and a cell laid out anew pushes again: only the table
// laid out whole (a moment's other width) gives the rows their own heights back.
function relayoutCells(section: HTMLElement): void {
  if (!rowsTearInColumns()) return;
  const tables = Array.from(section.querySelectorAll<HTMLElement>(':scope > .tableWrapper > table'));
  if (!tables.length) return;
  for (const t of tables) t.dataset.colRelayout = '';
  void section.offsetHeight;
  for (const t of tables) delete t.dataset.colRelayout;
  void section.offsetHeight;
}

// Whether a section's content reaches past its box: below it, or into a column to its side.
function spillsOut(el: HTMLElement, children: HTMLElement[]): boolean {
  const box = el.getBoundingClientRect();
  const last = children[children.length - 1];
  const rects = last ? Array.from(last.getClientRects()) : [];
  return rects.some((r) => r.bottom > box.bottom + 1 || r.left > box.right - 1 || r.right < box.left + 1);
}

// The first block after a list's opening one that breaks the page: the cut goes before it.
function breakInList(el: HTMLElement): HTMLElement | null {
  if (!isListEl(el)) return null;
  const opener = opensPage(el);
  const all = Array.from(el.querySelectorAll<HTMLElement>('li > [data-page-break-before="page"]')).filter((b) => !b.closest('td, th'));
  return all[opener ? 1 : 0] ?? null;
}

const isColumnBreak = (el: Element | null | undefined): boolean =>
  (el as HTMLElement | null)?.dataset?.pageBreakBefore === 'column';
const nextColumnTop = (flowPx: number, columnPx: number): number =>
  Math.ceil((flowPx - 0.5) / columnPx) * columnPx;

// Where each block starts and ends in the flow as poured into one column: block rects
// plus the collapsed inter-block margins (computed style, unscaled). The split counts
// blocks by the same measure the overflow test uses, or it leaves one block too many.
// A column break starts its block at the next multiple of `columnPx`, the next column's top.
function flowSpans(children: Element[], scale: number, columnPx = 0): { start: number[]; end: number[] } {
  const start: number[] = [];
  const end: number[] = [];
  const bands = sectionBands(children);
  // Text runs in the room above a sunk frame, in later blocks too, which no block's own height tells.
  const places = children.some((c) => sunkBandsIn(c).length) ? measureColumnBlocks(children as HTMLElement[], scale) : null;
  const flow = places && flowPlaces(places);
  let sum = 0;
  let prevMb = 0;
  for (let i = 0; i < children.length; i++) {
    const cs = getComputedStyle(children[i]);
    const mt = parseFloat(cs.marginTop) || 0;
    const mb = parseFloat(cs.marginBottom) || 0;
    if (i > 0) sum += Math.max(prevMb, mt);
    if (i > 0 && columnPx > 0 && isColumnBreak(children[i])) sum = nextColumnTop(sum, columnPx);
    start.push(sum);
    sum += flow ? flow[i].end - flow[i].start : blockHeightPx(children[i], scale, bands, prevMb);
    end.push(sum);
    prevMb = mb;
  }
  return { start, end };
}

// The band a chained continuation fills: it opens a page, so one still lying below a
// page's top (pageBreaks has yet to move it) lands on the next page.
function landingBand(vm: ReturnType<typeof readVerticalMargins>, top: number) {
  const band = bandAt(vm, top);
  return top <= band.start + 1 ? band : bandAt(vm, vm.grid.topOf(vm.grid.pageAt(top) + 1));
}

const FOOTNOTE_REF = '.note-ref[data-note-kind="footnote"]';
// Where each of a paragraph's lines ends below its top, measured top to top as linesWithin does.
function lineEnds(lines: LineRect[], advance: number, scale: number): number[] {
  let used = 0;
  return lines.map((l, n) => {
    const gap = n + 1 < lines.length ? (lines[n + 1].top - l.top) / scale : advance;
    return (used += gap > 2 && gap < advance * 3 ? gap : advance);
  });
}

// Total content height of a fragment's blocks as poured into one column flow.
function contentHeightPx(children: Element[], scale: number): number {
  const { end } = flowSpans(children, scale);
  return end.length ? end[end.length - 1] : 0;
}

// How many of `lines` a flow budget buys, measured top to top: a line carrying a
// raised run is taller than the rest, so one median advance for all of them is
// well short. `advance` stands in where the tops reset at a column break.
export function linesWithin(lines: LineRect[], budgetPx: number, advance: number, scale: number): number {
  let used = 0;
  for (let n = 1; n < lines.length; n++) {
    const gap = (lines[n].top - lines[n - 1].top) / scale;
    used += gap > 2 && gap < advance * 3 ? gap : advance;
    if (used > budgetPx) return n - 1;
  }
  return lines.length;
}

// The rendered rows of a table block (its TableView wrapper), or null when they do not
// line up with the node's rows.
function tableRows(blockEl: Element, table: PMNode): HTMLTableRowElement[] | null {
  const el = blockEl.querySelector(':scope > table');
  const rows = el ? tableRowEls(el) : [];
  return rows.length === table.childCount ? rows : null;
}

function rowHeights(rows: HTMLTableRowElement[], scale: number): number[] {
  return rows.map((r) => rowHeight(r) / scale);
}

// How many rows fill `count` columns of `columnPx`, the first from flow offset `startPx`:
// a row is never cut between two columns, so one that does not fit opens the next, `lead`
// down (the plan's spacer row and repeated header rows, columnFill.ts), if that leaves it room.
// A row broken over columns leaves up to a line (`line`) free at each column's end.
export function rowsWithin(heights: number[], startPx: number, columnPx: number, count: number, lead = 0, line = 0): number {
  let col = Math.floor(startPx / columnPx);
  let at = startPx - col * columnPx;
  let empty = at <= 0;
  let n = 0;
  for (const h of heights) {
    if (h > columnPx) {
      // Taller than a column: its section is left to the engine (data-col-free-rows), which
      // breaks it where it starts, on into the next columns; past the last one it is cut.
      const end = col * columnPx + at + h;
      if (end + (count - 1 - col) * line > count * columnPx) break;
      col = Math.floor(end / columnPx);
      at = end - col * columnPx;
      empty = at <= 0;
      n++;
      continue;
    }
    if (!empty && at + h > columnPx) { col++; at = lead + h > columnPx ? Math.min(lead, ROW_LEAD_PX) : lead; }
    if (col >= count) break;
    at += h;
    empty = false;
    n++;
  }
  return n;
}

// Where a table's rows open a column they go on in: below the spacer row's lead and the
// copy of its repeated header rows.
function rowLeadPx(rows: HTMLTableRowElement[], scale: number): number {
  const table = rows[0]?.closest('table');
  return ROW_LEAD_PX + (table ? headerRowsOf(table) : []).reduce((s, r) => s + rowHeight(r) / scale, 0);
}

// The tallest line step in a table's rows.
function rowLinePx(rows: HTMLTableRowElement[], scale: number): number {
  return rows.reduce((most, tr) => Math.max(most, ...Array.from(tr.querySelectorAll('p'), (p) => (lineAdvance(lineRects(p)) || 0) / scale)), DEFAULT_LINE_PX);
}
// Only a row taller than a column is broken over them.
const brokenLinePx = (rows: HTMLTableRowElement[], columnPx: number, scale: number) =>
  rowLinePx(rows.filter((tr) => rowHeight(tr) / scale > columnPx), scale);

// The header copies above a continuation's first row, which its rows start below.
function rowsTopPx(rows: HTMLTableRowElement[], scale: number): number {
  let px = 0;
  for (let tr = rows[0]?.previousElementSibling; tr instanceof HTMLTableRowElement && tr.dataset.colHeader; tr = tr.previousElementSibling) px += rowHeight(tr) / scale;
  return px;
}

// Whether a table may be cut above row `r`: no cell of the rows above reaches into it.
function rowBoundaryFree(map: TableMap, r: number): boolean {
  for (let c = 0; c < map.width; c++) {
    if (map.map[r * map.width + c] === map.map[(r - 1) * map.width + c]) return false;
  }
  return true;
}

const isList = (node: PMNode) => node.type.name === 'bulletList' || node.type.name === 'orderedList';

// The lines of a paragraph or a list, which a page end may part.
const cutLines = (el: Element): LineRect[] => (isListEl(el) ? listLines(el).map((l) => l.line) : el.tagName === 'P' ? lineRects(el) : []);

// Where the page after a fragment starts: the cut its blocks poured into columns of
// `columnPx` ask for past the last one. Null: they fit; undefined: they cannot be measured.
function pageCut(blocks: MeasuredBlock[] | null, columnPx: number, count: number) {
  const plan = blocks && fillColumns(blocks, columnPx, Infinity);
  return plan ? plan.cuts[count - 1] ?? null : undefined;
}

// A side frame or a band moves on with its paragraph and leaves its column short, which the blocks'
// heights do not tell: such a section is cut by its plan.
const hasSideFrame = (children: Element[]): boolean => children.some((c) => c.tagName === 'P' && (!!sideFrames(c)?.length || !!bandsIn(c).length || !!sunkBandsIn(c).length));

// The end of the section the caret writes in when only empty paragraphs follow it, else
// -1. That one fills column by column, so typing does not reshuffle its columns; every
// other section balances them, as both word processors draw the saved file.
function writingEnd(state: EditorState): number {
  const $head = state.doc.resolve(state.selection.head);
  if ($head.depth < 1 || $head.node(1).type.name !== 'columns') return -1;
  const chain = columnsChain(state, $head.before(1));
  const last = chain[chain.length - 1];
  const end = last.pos + last.node.nodeSize;
  let open = true;
  state.doc.forEach((n, off) => {
    if (off >= end && !(n.type.name === 'paragraph' && n.content.size === 0)) open = false;
  });
  return open ? end : -1;
}

export const ColumnsFlow = Extension.create({
  name: 'columnsFlow',

  addProseMirrorPlugins() {
    let rafId: number | null = null;
    let passes = 0;
    // Boundaries this budget has split at. A multi-line head is pulled back on an
    // estimate of two lines but can cost thirty, and the overflow branch then splits at
    // the very boundary the join removed — measured: four boundaries flip-flopping for
    // as long as the budget lasts. The join that undoes a split(pos) sits at pos + 1.
    // By the room the fragment had there: a cut made while the section stood lower on its page
    // (the layout above not settled yet) is undone once that room has clearly grown, and one
    // of a fragment that began elsewhere (`from`) says nothing of the one ending there now, unless it came back (`times`).
    const splitAt = new Map<number, { room: number; from: number; times: number }>();
    const madeSplit = (at: number, room: number, from: number) => splitAt.set(at, { room, from, times: (splitAt.get(at)?.times ?? 0) + 1 });
    // Cuts inside a block, by the boundary their join would remove, and how often this budget
    // made them. Joined and cut twice, the room came from the cut itself (a note gone to the
    // next page with its line), so the cut stands; once is a join on room found since.
    const cutsInside = new Map<number, number>();
    const cutInside = (pos: number, depth = 2) => cutsInside.set(pos + depth, (cutsInside.get(pos + depth) ?? 0) + 1);
    let decorations = DecorationSet.empty;
    // Edits of the document (not the flow's own ops): the pause after one cuts afresh once.
    let edits = 0;
    // Rewrites of the style sheet, which move lines and spacing under unchanged sections.
    let sheets = 0;
    let recutFor = 0;

    const plugin = new Plugin<number>({
      key: flowKey,
      // Counts external changes (user edits, margin/orientation changes) so the
      // view hook can reset the pass budget; the plugin's own transactions don't.
      state: {
        init: () => 0,
        apply(tr, value) {
          if (tr.docChanged) {
            // A fragment whose attrs change loses its height decoration to the mapping,
            // and its content pours into the next column until the next pass.
            let dropped = false;
            const mapping = decoMapping(tr);
            const mapped = decorations.map(mapping, tr.doc,
              { onRemove: (spec) => { dropped ||= isBlockDeco(spec); } });
            decorations = dropped ? repairDecos(decorations, mapped, tr, mapping, (n) => n.type.name === 'columns') : mapped;
            // An edit re-breaks the lines of its section: its spacers would stand mid-line
            // and be measured as line ends, so the next pass plans it without them.
            if (!tr.getMeta(FLOW_TX)) {
              edits++;
              for (const r of changedRanges(tr)) {
                const lo = tr.doc.resolve(Math.min(r.from, tr.doc.content.size));
                const hi = tr.doc.resolve(Math.min(r.to, tr.doc.content.size));
                const from = lo.depth ? lo.before(1) : r.from;
                const to = hi.depth ? hi.after(1) : r.to;
                const stale = decorations.find(from, to, (spec) => spec.colSpacer !== undefined || spec.colHead);
                if (stale.length) decorations = decorations.remove(stale);
              }
            }
          }
          if (tr.getMeta(SHEET_CHANGED)) {
            sheets++;
            decorations = decorations.remove(decorations.find(undefined, undefined, (spec) => spec.colSpacer !== undefined || spec.colHead));
          }
          // A pass of its own never refreshes the budget — not even the recalc the
          // decoration update asks for, or reflow and decorations pump each other forever.
          if (tr.getMeta(FLOW_TX)) return value;
          // Nor does the tab pass's recalc: it answers every doc change of ours, so counting
          // it lets a join/split pair at one boundary restart the budget forever.
          if (tr.getMeta(tabStopsKey)) return value;
          if (tr.docChanged || tr.getMeta(FORCE_PAGE_RECALC)) return value + 1;
          return value;
        },
      },
      props: {
        decorations() {
          return decorations;
        },
      },
      view(editorView) {
        if (tablesWholeInColumns()) document.documentElement.dataset.colTableGrid = '';
        if (isSplitPane(editorView)) return {};
        function fragments(): Fragment[] {
          const out: Fragment[] = [];
          editorView.state.doc.forEach((node, offset) => {
            if (node.type.name === 'columns') out.push({ pos: offset, node });
          });
          return out;
        }

        // Border-box top within .tiptap in document px (offsetTop chain — immune
        // to the .paper zoom transform, includes rendered spacers above). Draft view places
        // no spacer, so there it is where the page pass puts the fragment (NaN: not yet).
        function topWithin(el: HTMLElement): number {
          if (isDraft(editorView)) return draftFragmentTop(editorView, el) ?? NaN;
          let top = 0;
          let node: HTMLElement | null = el;
          while (node && node !== editorView.dom) {
            top += node.offsetTop;
            node = node.offsetParent as HTMLElement | null;
          }
          return top;
        }

        function getScale(): number {
          return drawnZoom(editorView.dom);
        }

        function dispatchFlow(tr: Transaction): void {
          if (tr.docChanged && !writesLayout(editorView)) return;
          editorView.dispatch(tr.setMeta('addToHistory', false).setMeta(FLOW_TX, true));
        }

        function hasNextInChain(frags: Fragment[], i: number): boolean {
          const next = frags[i + 1];
          return !!next &&
            next.pos === frags[i].pos + frags[i].node.nodeSize &&
            sameColumnsAttrs(frags[i].node, next.node);
        }

        // The most height a page leaves the fragment's columns: this one above its notes, or, unless
        // it opens this one, the next. The rests of long notes count, the fragment's own notes not.
        function mostRoom(el: HTMLElement, top: number, continued: boolean, page: number, vm: ReturnType<typeof readVerticalMargins>): number {
          const band = continued ? landingBand(vm, top) : bandAt(vm, top);
          const room = continued ? band.height : band.end - top;
          const rests = noteRestsOf(editorView), pages = anchorPagesOf(editorView);
          const above = Array.from(editorView.dom.querySelectorAll<HTMLElement>(FOOTNOTE_REF)).filter((ref) => el.compareDocumentPosition(ref) & globalThis.Node.DOCUMENT_POSITION_PRECEDING);
          const opens = room >= band.height - 1;
          const notesOn = (p: number, own: boolean) => {
            const px = above.reduce((sum, ref) => {
              const id = ref.dataset.noteRef ?? '', parted = rests?.parts.get(id);
              if (parted) return sum + (parted.landed < p || own ? parted.pages.get(p) ?? 0 : 0);
              return own && pages?.get(id) === p ? sum + heightOf(ref) : sum;
            }, 0);
            return px ? px + footnotesNow().sepSpace : 0;
          };
          // A lone row that may not part passed pages by: told by the first it could have opened.
          let before = isLone(el) && opens && !continued ? el.previousElementSibling : null;
          while (before instanceof HTMLElement && before.dataset.pageBreakSpacer) before = before.previousElementSibling;
          if (before instanceof HTMLElement) page = Math.min(page, vm.grid.pageAt(topWithin(before) + before.offsetHeight - 1) + 1);
          const here = room - notesOn(page, !opens);
          return opens ? here : Math.max(here, band.height - notesOn(page + 1, false));
        }

        // A row taller than all the columns of a page, in a fragment of its own, runs on in one
        // column, which pageBreaks.ts cuts between lines page by page like a table in the body.
        const isLone = (el: Element | null) => el instanceof HTMLElement && el.dataset.colLone !== undefined;
        function loneRow(el: HTMLElement, node: PMNode, children: HTMLElement[], pagePx: number, scale: number): boolean {
          const table = node.childCount === 1 && node.child(0).type.name === 'table' ? node.child(0) : null;
          const rows = table && children[0] ? tableRows(children[0], table) : null;
          if (!table || !rows) return false;
          const map = TableMap.get(table);
          for (let r = 1; r < rows.length; r++) if (rowBoundaryFree(map, r)) return false;
          let px = rowHeights(rows, scale).reduce((a, b) => a + b, 0) + rowsTopPx(rows, scale);
          // As the page pass stretched it already, less the tenth a row at the limit may swing by.
          if (isLone(el)) {
            for (const tr of rows) px -= Math.max(0, ...Array.from(tr.cells, (c) => Array.from(c.querySelectorAll<HTMLElement>('[data-page-break-spacer]')).reduce((a, s) => a + s.offsetHeight, 0)));
            px *= 1.1;
          }
          const count = Math.max(1, node.attrs.count as number);
          return px > pagePx && px + (count - 1) * rowLinePx(rows, scale) > count * pagePx;
        }
        // Whether a fragment goes on from a full page, and so opens the next.
        const goesOn = (frags: Fragment[], i: number) =>
          i > 0 && hasNextInChain(frags, i - 1) && !isLone(editorView.nodeDOM(frags[i - 1].pos) as Element | null);

        // True when nothing but empty paragraphs follows the fragment's chain (debug dump).
        function openAtDocEnd(frag: Fragment): boolean {
          let after = frag.pos + frag.node.nodeSize;
          let open = true;
          editorView.state.doc.forEach((n, off) => {
            if (off < after) return;
            // Its chain's continuation is judged via its own end; another section is content.
            if (off === after && n.type.name === 'columns' && sameColumnsAttrs(n, frag.node)) {
              after += n.nodeSize;
              return;
            }
            if (!(n.type.name === 'paragraph' && n.content.size === 0)) open = false;
          });
          return open;
        }

        // First document position on a line of the block spanning `from`–`to`. The line
        // starts at its right edge in Hebrew or Arabic, so both edges are probed and the
        // earlier position wins; an edge that is a hanging space hits nothing of the block.
        function lineStartPos(line: LineRect, from: number, to: number): number | null {
          const top = line.top + line.height / 2;
          const hits = [line.left + 1, line.right - 1]
            .map((left) => editorView.posAtCoords({ left, top })?.pos ?? -1)
            .filter((pos) => pos > from && pos < to);
          return hits.length ? Math.min(...hits) : null;
        }

        // The footnotes' heights, read once per run: no cut of the section changes them.
        let measured: ReturnType<typeof measureFootnotes> | null = null;
        const footnotesNow = () => (measured ??= measureFootnotes(editorView.dom as HTMLElement));
        // As the page pass counts it: one that goes on is drawn with the way between its parts.
        const heightOf = (ref: HTMLElement) => {
          const id = ref.dataset.noteRef ?? '', rests = noteRestsOf(editorView);
          return (rests && (rests.long.has(id) || rests.parts.has(id)) ? rests.heights.get(id) : undefined) ?? footnotesNow().heights.get(id) ?? 0;
        };
        // The pages of the fragments up to `i`: a continuation's is the one after, wherever it renders now.
        const chainPage = (pages: number[], i: number, continued: boolean, vm: ReturnType<typeof readVerticalMargins>, top: number) =>
          (pages[i] = continued && pages[i - 1] !== undefined ? pages[i - 1] + 1 : vm.grid.pageAt((continued ? landingBand(vm, top) : bandAt(vm, top)).start));
        // The room `roomPx` leaves a fragment above its page's footnotes: those of the text above it
        // and its own, as far as mark and note both fit; the first that does not is the `cut` above
        // its line. Never the notes the last pass found on the page: those follow the cut.
        type NoteRoom = { available: number; noted: boolean; cut: { block: number; px: number; row: number; line: number } | null };
        function noteRoom(el: HTMLElement, children: HTMLElement[], start: number[], end: number[], roomPx: number, page: number, pagePx: number, atPageTop: boolean, count: number, scale: number): NoteRoom {
          const all = Array.from(editorView.dom.querySelectorAll<HTMLElement>(FOOTNOTE_REF));
          if (!all.length) return { available: roomPx, noted: false, cut: null };
          const { sepSpace } = footnotesNow(), rests = noteRestsOf(editorView), pages = anchorPagesOf(editorView);
          let taken = 0, rest = 0, long = false;
          for (const ref of all) {
            if (!(el.compareDocumentPosition(ref) & globalThis.Node.DOCUMENT_POSITION_PRECEDING)) break;
            const id = ref.dataset.noteRef ?? '', parted = rests?.parts.get(id);
            // A rest's page follows from the pages before it, so its claim stands whatever is cut here.
            if (parted && parted.landed < page) rest += parted.pages.get(page) ?? 0;
            else if (!atPageTop && pages?.get(id) === page) taken += parted?.pages.get(page) ?? heightOf(ref);
          }
          taken += rest;
          const roomWith = (notes: number) => roomPx - (notes ? notes + sepSpace : 0);
          let available = roomWith(taken);
          for (let block = 0; block < children.length; block++) {
            const child = children[block];
            const refs = Array.from(child.querySelectorAll<HTMLElement>(FOOTNOTE_REF));
            if (!refs.length) continue;
            const lines = cutLines(child);
            const tail = isListEl(child) ? 1 : MIN_TAIL_LINES;
            const ends = lineEnds(lines, (lineAdvance(lines) || DEFAULT_LINE_PX * scale) / scale, scale);
            const rows = child.querySelector(':scope > table') ? tableRowEls(child.querySelector<HTMLTableElement>(':scope > table')!) : [];
            for (const ref of refs) {
              const h = heightOf(ref);
              if (!h) continue;
              const r = ref.getBoundingClientRect();
              const y = (r.top + r.bottom) / 2;
              const line = lines.findIndex((l) => y >= l.top - 2 && y <= l.top + l.height + 2 && r.left >= l.left - 2 && r.left <= l.right + 2);
              const row = rows.findIndex((tr) => tr.contains(ref));
              const rowEnd = row < 0 ? 0 : rowsTopPx(rows, scale) + rowHeights(rows.slice(0, row + 1), scale).reduce((a, b) => a + b, 0);
              const splits = line >= tail && lines.length > tail;
              const bottom = line >= 0 ? start[block] + ends[splits ? line : Math.min(tail, lines.length) - 1] : row >= 0 ? start[block] + rowEnd : end[block];
              const next = roomWith(taken + h);
              // Past a long note's anchor the notes wait for the pages its rest leaves them.
              if (long) continue;
              if (rests?.long.has(ref.dataset.noteRef ?? '')) {
                // The page ends with its line, at the foot of the last column, or where the note has its share.
                let last = block;
                while (last + 1 < children.length && keepsNext(children[last])) last++;
                const need = ((last > block || (line >= 0 && line >= lines.length - tail) ? end[last] : bottom) / count) + SAFETY_PX + 1;
                // Lines a column's end leaves out of the average.
                const spare = (2 * (count - 1) * (lineAdvance(lines) || DEFAULT_LINE_PX * scale)) / scale / count;
                if (need + spare <= next) {
                  available = Math.min(next, Math.max(need + spare, roomPx - rests.share * pagePx));
                  taken += h;
                  long = true;
                  continue;
                }
              }
              if (bottom / count <= next - SAFETY_PX) {
                taken += h;
                available = next;
                continue;
              }
              // Nothing before it to leave on a page it opens: anchor and note run over there,
              // or the note waits for the rest of another.
              if (atPageTop && block === 0 && !splits && row <= 0) {
                if (rest) continue;
                taken += h;
                available = Math.max(next, bottom / count + SAFETY_PX + 1);
                continue;
              }
              const px = splits ? start[block] + ends[line - 1] + 1 : row > 0 ? end[block] : start[block];
              return { available, noted: taken > 0, cut: { block, px, row: row > 0 ? row : 0, line: splits ? line : 0 } };
            }
          }
          return { available, noted: taken > 0, cut: null };
        }
        // What the notes of a block's first `n` lines (a table's first row, all of any other) take
        // off a page, the separator's band with them where the page has no notes yet.
        function headNotesPx(el: Element, n: number, noted: boolean): number {
          const refs = Array.from(el.querySelectorAll<HTMLElement>(FOOTNOTE_REF));
          if (!refs.length) return 0;
          const { sepSpace } = footnotesNow();
          const lines = cutLines(el).slice(0, n);
          const row = el.querySelector(':scope > table') ? tableRowEls(el.querySelector<HTMLTableElement>(':scope > table')!)[0] : null;
          let sum = 0;
          for (const ref of refs) {
            const r = ref.getBoundingClientRect();
            const y = (r.top + r.bottom) / 2;
            const at = row ? row.contains(ref) : !lines.length
              || lines.some((l) => y >= l.top - 2 && y <= l.top + l.height + 2 && r.left >= l.left - 2 && r.left <= l.right + 2);
            if (at) sum += heightOf(ref);
          }
          return sum && sum + (noted ? 0 : sepSpace);
        }
        // The same for a continuation's head: the `run` blocks kept with the next one whole, then `n` lines of that one.
        function runNotesPx(blocks: Element[], run: number, n: number, noted: boolean): number {
          let sum = 0;
          for (let i = 0; i <= run; i++) sum += headNotesPx(blocks[i], i < run ? Infinity : n, noted || sum > 0);
          return sum;
        }
        // The block a cut before `k` moves back to, so that no block kept with the next ends the page:
        // the run of them goes along, where it is no more than a page and leaves something behind.
        function beforeKept(children: Element[], k: number, spans: { start: number[] }, count: number, pagePx: number): number {
          if (k >= children.length || isColumnBreak(children[k])) return k;
          let from = k, to = k;
          while (from > 0 && keepsNext(children[from - 1])) from--;
          while (to + 1 < children.length && keepsNext(children[to])) to++;
          if (from < k && (spans.start[to] - spans.start[from]) / count > pagePx) from = k - 1;
          return from || k;
        }

        // The first frame in a fragment's paragraphs taller than its columns that a page without
        // notes (`pagePx`) holds. One opening a page has nothing above it to leave behind there.
        function tallFrameIn(children: Element[], roomPx: number, pagePx: number, atPageTop: boolean): { block: number; lines: number } | null {
          for (let block = 0; block < children.length; block++) {
            const f = columnFrames(children[block]).find((f) => f.height > roomPx && f.height <= pagePx
              && (!atPageTop || block > 0 || f.lines >= MIN_TAIL_LINES));
            if (f) return { block, lines: f.lines };
          }
          return null;
        }

        // Split the paragraph at `blockIndex` at the line consuming `budgetPx` (a
        // mid-paragraph page break); the second part is marked joinPrev so joins/export
        // restore the original. `force` takes at least one line for an over-tall paragraph.
        function splitParagraphInBlock(
          frag: Fragment, children: Element[], blockIndex: number, budgetPx: number,
          scale: number, force: boolean, atLine = Infinity,
        ): boolean {
          const block = frag.node.child(blockIndex);
          if (block.type.name !== 'paragraph') return false;
          const blockEl = children[blockIndex];
          if (!blockEl) return false;
          const lines = lineRects(blockEl);
          if (lines.length < 2) return false;
          const advance = (lineAdvance(lines) || DEFAULT_LINE_PX * scale) / scale;
          let budgetLines = Math.min(atLine, linesWithin(lines, budgetPx, advance, scale));
          if (budgetLines < MIN_TAIL_LINES) {
            if (!force) return false;
            budgetLines = 1;
          }
          const prefixLines = Math.min(Math.max(budgetLines, 1), lines.length - 1);
          // Two lines stay before the cut, as the budget demands: a two-line paragraph cut
          // after its first line (the last line never goes along) left one line behind, the
          // rest typed on below it, where the same paragraph opened afresh moves on whole.
          if (prefixLines < MIN_TAIL_LINES && !force) return false;
          let blockStart = frag.pos + 1;
          for (let j = 0; j < blockIndex; j++) blockStart += frag.node.child(j).nodeSize;
          const pos = lineStartOf(lines, prefixLines, blockStart + 1, blockStart + block.nodeSize - 1);
          if (pos === null) return false;
          const typesAfter = [
            { type: frag.node.type, attrs: frag.node.attrs },
            { type: block.type, attrs: continued(block) },
          ];
          if (!canSplit(editorView.state.doc, pos, 2, typesAfter)) return false;
          cutInside(pos);
          dispatchFlow(editorView.state.tr.split(pos, 2, typesAfter));
          return true;
        }

        // Cut the table at `blockIndex` after the rows that fill the columns from flow offset
        // `startPx`, at a boundary no row span crosses; the second part is marked joinPrev
        // like a paragraph's. `force` keeps at least one row for a table taller than the page.
        function splitTableInBlock(
          frag: Fragment, children: Element[], blockIndex: number, startPx: number,
          columnPx: number, count: number, scale: number, force: boolean, atRow = Infinity,
        ): boolean {
          const block = frag.node.child(blockIndex);
          const rows = children[blockIndex] && tableRows(children[blockIndex], block);
          if (!rows || rows.length < 2) return false;
          const fit = rowsWithin(rowHeights(rows, scale), startPx + rowsTopPx(rows, scale), columnPx, count, rowLeadPx(rows, scale), brokenLinePx(rows, columnPx, scale));
          const map = TableMap.get(block);
          let r = Math.min(fit, rows.length - 1, atRow);
          while (r > 0 && !rowBoundaryFree(map, r)) r--;
          if (r === 0 && force) {
            r = 1;
            while (r < rows.length && !rowBoundaryFree(map, r)) r++;
            if (r >= rows.length) return false;
          }
          if (r === 0) return false;
          let pos = frag.pos + 1;
          for (let j = 0; j < blockIndex; j++) pos += frag.node.child(j).nodeSize;
          pos += 1;
          for (let j = 0; j < r; j++) pos += block.child(j).nodeSize;
          const typesAfter = [
            { type: frag.node.type, attrs: frag.node.attrs },
            { type: block.type, attrs: continued(block) },
          ];
          // canSplit refuses any split inside an isolating table; both halves keep rows here.
          const tr = editorView.state.tr;
          try {
            tr.split(pos, 2, typesAfter);
          } catch {
            return false;
          }
          cutInside(pos);
          dispatchFlow(tr);
          return true;
        }

        // Cut the list at `blockIndex` at the line the page's columns end before, or `atLine`
        // where its footnotes ask for less: between two items or paragraphs, or in one. Every
        // level the cut goes through goes on marked joinPrev. `force`: one line at least stays.
        function splitListInBlock(
          frag: Fragment, children: HTMLElement[], blockIndex: number, startPx: number,
          available: number, count: number, scale: number, force: boolean, atLine = Infinity,
        ): boolean {
          const lines = listLines(children[blockIndex]);
          let start = frag.pos + 1;
          for (let j = 0; j < blockIndex; j++) start += frag.node.child(j).nodeSize;
          const blocks = measureColumnBlocks(children.slice(0, blockIndex + 1), scale);
          const cut = pageCut(blocks, available, count);
          let n: number;
          if (cut === undefined) {
            const rects = lines.map((l) => l.line);
            n = linesWithin(rects, count * (available - SAFETY_PX) - startPx, (lineAdvance(rects) || DEFAULT_LINE_PX * scale) / scale, scale);
          } else n = !cut ? lines.length : cut.block === blockIndex ? cut.unit : 0;
          n = Math.min(n, atLine);
          const { tr } = editorView.state;
          if (n >= lines.length && blockIndex < children.length - 1) {
            // Whole on the page: what follows opens the next.
            const boundary = start + frag.node.child(blockIndex).nodeSize;
            madeSplit(boundary + 1, available, frag.pos);
            dispatchFlow(tr.split(boundary, 1, [{ type: frag.node.type, attrs: frag.node.attrs }]));
            return true;
          }
          n = Math.min(n, lines.length - 1);
          const stay = blocks?.[blockIndex]?.stay;
          while (n > 0 && stay?.[n]) n--;
          if (n <= 0 && force) n = 1;
          if (n <= 0 || !lines[n]) return false;
          const pos = listLineStart(lines, n);
          if (pos === null) return false;
          const cutAt = cutList(tr, pos);
          if (!cutAt) return false;
          cutInside(cutAt.pos, cutAt.depth);
          dispatchFlow(tr);
          return true;
        }

        // Split the block at `blockIndex`, which starts at flow offset `startPx`, where the
        // page's columns of `available` px run out.
        function splitBlock(
          frag: Fragment, children: HTMLElement[], blockIndex: number, startPx: number,
          available: number, count: number, scale: number, force: boolean, cut: NoteRoom['cut'] = null,
        ): boolean {
          if (isList(frag.node.child(blockIndex))) return splitListInBlock(frag, children, blockIndex, startPx, available, count, scale, force, cut ? cut.line : Infinity);
          return frag.node.child(blockIndex).type.name === 'table'
            ? splitTableInBlock(frag, children, blockIndex, startPx, available, count, scale, force, cut ? cut.row : Infinity)
            : splitParagraphInBlock(frag, children, blockIndex, Math.min(count * (available - SAFETY_PX), cut ? cut.px : Infinity) - startPx, scale, force);
        }

        // What a continuation's head needs of the room left to be pulled back: a joinPrev
        // head one more line or row, a multi-line paragraph ~two line rows and a table its
        // first row (the overflow split hands the excess back), any other block its share.
        function headNeed(node: PMNode, next: Fragment, nextFirst: Element, count: number, scale: number) {
          const headBlock = next.node.child(0);
          const headIsJoinPrev = seamDepth(node.lastChild, headBlock) > 0;
          if (headBlock.type.name === 'table') {
            const first = tableRows(nextFirst, headBlock)?.[0];
            const row = first ? rowHeight(first) / scale + rowsTopPx([first], scale) : blockHeightPx(nextFirst, scale, []) / count;
            return { headIsJoinPrev, need: Math.max(row, MIN_BLOCK_PX), frame: 0 };
          }
          const text = firstText(nextFirst);
          const headLines = headBlock.type.name === 'paragraph' || isList(headBlock) ? lineRects(text) : [];
          const headAdvance = (lineAdvance(headLines) || DEFAULT_LINE_PX * scale) / scale;
          const need = headIsJoinPrev
            ? Math.max(headAdvance, MIN_BLOCK_PX)
            : headLines.length >= 2
              ? Math.max(MIN_TAIL_LINES * headAdvance, MIN_BLOCK_PX)
              : Math.max(blockHeightPx(text, scale, bandsIn(text)) / count, MIN_BLOCK_PX);
          return { headIsJoinPrev, need, frame: headFramePx(nextFirst) };
        }

        // A fragment's room for text (less the space above a page break keeps on the section,
        // `pad`), its blocks' places in the flow, and the cut its footnotes ask for.
        function roomOf(el: HTMLElement, children: HTMLElement[], top: number, continued: boolean, count: number, vm: ReturnType<typeof readVerticalMargins>, scale: number, page?: number) {
          const band = continued ? landingBand(vm, top) : bandAt(vm, top);
          const pad = parseFloat(getComputedStyle(el).paddingTop) || 0;
          const room = (continued ? band.height : band.end - top) - pad;
          const atPageTop = room + pad >= band.height - 1;
          const { start, end } = flowSpans(children, scale, room - SAFETY_PX);
          const { available, noted, cut } = noteRoom(el, children, start, end, room, page ?? vm.grid.pageAt(band.start), band.height, atPageTop, count, scale);
          return { available, noted, cut, pad, atPageTop, band, spans: available === room ? { start, end } : flowSpans(children, scale, available - SAFETY_PX) };
        }

        // Whether a cut stands where the document opened afresh would not cut: a continuation's
        // head that a fresh cut keeps on the page before (the overflow split's own units: the
        // collapsed margin and the block over the columns, a joinPrev head one more line, a
        // paragraph of more than two lines the two a cut leaves), short of the join's
        // hysteresis. Joins wait for that margin, since the same blocks measure a px or two
        // apart in a joined and a cut fragment (a block broken at a column end fills that
        // column to its foot) and joining on the fresh cut's own rule joined and split again.
        function staleCut(): boolean {
          measured = null;
          const frags = fragments();
          const vm = readVerticalMargins(editorView.dom);
          const scale = getScale(), pages: number[] = [];
          for (let i = 0; i + 1 < frags.length; i++) {
            if (!hasNextInChain(frags, i)) continue;
            const { pos, node } = frags[i];
            const el = editorView.nodeDOM(pos) as HTMLElement | null;
            const nextEl = editorView.nodeDOM(frags[i + 1].pos) as HTMLElement | null;
            const nextFirst = nextEl?.firstElementChild;
            if (!el || !nextFirst || opensPage(nextFirst) || !el.classList.contains('columns-node') || isLone(el) || isLone(nextEl)) continue;
            const top = topWithin(el);
            if (Number.isNaN(top)) continue;
            const children = sectionBlocks(el);
            if (children.length !== node.childCount) continue;
            const continued = goesOn(frags, i);
            const count = Math.max(1, node.attrs.count as number);
            const { available, noted, spans, cut } = roomOf(el, children, top, continued, count, vm, scale, chainPage(pages, i, continued, vm, top));
            if (cut) continue;
            const used = (spans.end[spans.end.length - 1] ?? 0) / count;
            const joined = seamDepth(node.lastChild, frags[i + 1].node.child(0)) > 0;
            // Blocks kept with the next count with its first lines.
            const heads = sectionBlocks(nextEl), run = joined ? 0 : keptRun(heads);
            const head = frags[i + 1].node.child(run), headEl = heads[run];
            if (head.type.name === 'table' || isColumnBreak(nextFirst)) continue;
            if (headFramePx(headEl) > available) continue;
            // A list goes line by line: more of it than stands here would fill these columns.
            if (isList(head) || hasSideFrame([...children, ...heads.slice(0, run + 1)])) {
              const all = pageCut(measureColumnBlocks([...children, ...heads.slice(0, run + 1)], scale), available - runNotesPx(heads, run, 1, noted), count);
              if (all === null || (all && all.block === children.length + run && all.unit > 0)) return true;
              continue;
            }
            const lines = head.type.name === 'paragraph' ? lineRects(headEl) : [];
            const advance = (lineAdvance(lines) || DEFAULT_LINE_PX * scale) / scale;
            let share: number;
            if (joined) share = advance / count;
            else {
              const last = children[children.length - 1];
              const gap = Math.max(parseFloat(getComputedStyle(last).marginBottom) || 0, parseFloat(getComputedStyle(nextFirst).marginTop) || 0);
              const above = run ? flowSpans(heads.slice(0, run + 1), scale).start[run] : 0;
              share = (gap + above + (lines.length > MIN_TAIL_LINES ? MIN_TAIL_LINES * advance : blockHeightPx(headEl, scale, bandsIn(headEl)))) / count;
            }
            if (used + share <= available - SAFETY_PX - runNotesPx(heads, run, joined ? 1 : MIN_TAIL_LINES, noted)) return true;
          }
          return false;
        }

        // One reflow pass: fix each out-of-sync boundary (merge a stray joinPrev part,
        // split an overflowing fragment, or pull a continuation back) and dispatch.
        // Convergence comes from re-running until quiescent.
        function reflow(): boolean {
          if (editorView.composing || !editorView.dom.isConnected) return false;
          const vm = readVerticalMargins(editorView.dom);
          const scale = getScale(), pages: number[] = [];
          let ops = 0;
          let fixedAt = -1;
          let i = 0;
          let frags = fragments();
          // An op changes the fragments; `again` keeps the index on the one it changed.
          const done = (again: boolean) => { ops++; frags = fragments(); if (again) { fixedAt = i; i--; } };

          pass: for (; i < frags.length && ops < MAX_FLOW_OPS; i++) {
            // After an op, only its own fragment and chained continuations are judged: a
            // continuation lands at a page top (a full page of room wherever it renders now),
            // anything else still sits where the layout before the op had left it.
            const continued = goesOn(frags, i);
            if (ops && !continued && i !== fixedAt) break;
            const { pos, node } = frags[i];

            // A joinPrev block inside a fragment (left over after a
            // fragment join) merges into its predecessor right away.
            let childPos = pos + 1;
            for (let j = 0; j < node.childCount; j++) {
              const child = node.child(j);
              const depth = j > 0 ? seamDepth(node.child(j - 1), child) : 0;
              if (depth && canJoin(editorView.state.doc, childPos)) {
                dispatchFlow(editorView.state.tr.join(childPos, depth));
                done(true);
                continue pass;
              }
              childPos += child.nodeSize;
            }

            const el = editorView.nodeDOM(pos) as HTMLElement | null;
            if (!el || !el.classList.contains('columns-node') || Number.isNaN(topWithin(el)) || isLone(el)) continue;

            // Its page's own content band (pageBreaks.ts): the section's header and
            // footer reach as far as they do, and its paper may be a different height.
            const top = topWithin(el);
            if (!continued) {
              // Mid-move (pageBreaks hasn't repositioned it yet) — measure next pass. offsetTop
              // is whole px, the band's start is not.
              const { start, end } = bandAt(vm, top);
              if (top < start - 1 || top >= end) continue;
            }
            const count = Math.max(1, node.attrs.count as number);
            const children = sectionBlocks(el);
            if (children.length !== node.childCount) continue;
            // A manual page break ends the fragment; pageBreaks.ts moves on what it opens.
            const broken = children.findIndex((c, j) => (j > 0 && opensPage(c)) || breakInList(c));
            const item = broken < 0 || (broken > 0 && opensPage(children[broken])) ? null : breakInList(children[broken]);
            if (item) {
              const { tr } = editorView.state;
              if (cutList(tr, editorView.posAtDOM(item, 0))) {
                dispatchFlow(tr);
                done(true);
                continue;
              }
            } else if (broken > 0) {
              let at = pos + 1;
              for (let j = 0; j < broken; j++) at += node.child(j).nodeSize;
              dispatchFlow(editorView.state.tr.split(at, 1, [{ type: node.type, attrs: node.attrs }]));
              done(true);
              continue;
            }
            const { available, noted, cut, atPageTop, band, spans } = roomOf(el, children, top, continued, count, vm, scale, chainPage(pages, i, continued, vm, top));
            // The rendered box height is our own decoration, so overflow and room
            // are judged from the content itself (per-column share of the flow).
            const usedPerColumn = (spans.end[spans.end.length - 1] ?? 0) / count;

            // The estimate averages the flow over the columns, but each column ends on
            // a whole line, so a fragment measuring exactly its slot still spills once
            // the decoration pins the height — split with the budget's own headroom. A
            // table's rows are whole boxes, so one ending the fragment is placed exactly, as is a list.
            const last = node.childCount - 1;
            const lastRows = node.child(last).type.name === 'table' ? tableRows(children[last], node.child(last)) : null;
            const sided = hasSideFrame(children);
            const fill = sided || (count > 1 && !lastRows && usedPerColumn > available - 2 * HYSTERESIS_PX)
              ? pageCut(measureColumnBlocks(children, scale), available, count) : undefined;
            const overflows = lastRows
              ? rowsWithin(rowHeights(lastRows, scale), spans.start[last] + rowsTopPx(lastRows, scale), available, count, rowLeadPx(lastRows, scale), brokenLinePx(lastRows, available, scale)) < lastRows.length
              : fill === undefined ? usedPerColumn > available - SAFETY_PX : fill !== null || (!sided && !isList(node.child(last)) && usedPerColumn > available - SAFETY_PX);
            // Lines the average has room for, the columns' ends not: they would stand past the last one.
            const spills = !!fill && !lastRows && !isList(node.child(last)) && usedPerColumn <= available - SAFETY_PX;
            // A picture no column here holds goes on to the next page, where one does.
            const tall = tallFrameIn(children, available, band.height, atPageTop);
            if (overflows || tall || cut) {
              // Overflow. Same first-block fit test (incl. margin) as pageBreaks'
              // push decision — the two must agree, or split/push/join cycle.
              const first = Math.max(headFitPx(children[0], count, scale), MIN_BLOCK_PX);
              if (first + COLUMNS_FIT_MARGIN_PX > available && !(atPageTop && sided)) {
                // Not even the first block's head fits. Mid-page, pageBreaks pushes the
                // fragment; at a page top pushing can't help — split the paragraph
                // or table at a line or row boundary instead.
                if (
                  atPageTop &&
                  splitBlock(frags[i], children, 0, 0, available, count, scale, true)
                ) {
                  done(false);
                }
                continue;
              }
              let k = 0;
              for (let j = 0; j < children.length - 1; j++) {
                if (spans.end[j] / count > available - SAFETY_PX || cut?.block === j) break;
                k = j + 1;
              }
              if ((sided || spills) && fill && !cut && !tall) {
                k = fill.block;
                if (fill.unit > 0 && (node.child(k).type.name === 'paragraph'
                  ? splitParagraphInBlock(frags[i], children, k, Infinity, scale, true, fill.unit)
                  : splitBlock(frags[i], children, k, spans.start[k], available, count, scale, true))) {
                  done(false);
                  continue;
                }
              } else if (tall && tall.block <= k) {
                k = tall.block;
                if (splitParagraphInBlock(frags[i], children, k, Infinity, scale, false, tall.lines)) {
                  done(false);
                  continue;
                }
              // Leftover room after k whole blocks: fill it with the boundary
              // block's first lines or rows rather than leaving it empty.
              } else if (k < node.childCount && splitBlock(frags[i], children, k, spans.start[k], available, count, scale, false, cut?.block === k ? cut : null)) {
                done(false);
                continue;
              }
              if (k === 0) continue;
              k = beforeKept(children, k, spans, count, band.height);
              let boundary = pos + 1;
              for (let j = 0; j < k; j++) boundary += node.child(j).nodeSize;
              const typesAfter = [{ type: node.type, attrs: node.attrs }];
              if (!canSplit(editorView.state.doc, boundary, 1, typesAfter)) continue;
              madeSplit(boundary + 1, available, pos);
              dispatchFlow(editorView.state.tr.split(boundary, 1, typesAfter));
              done(false);
              continue;
            }

            // Fits: pull the adjacent continuation back when its head would
            // clearly fit too (the overflow branch then re-splits further down).
            if (hasNextInChain(frags, i)) {
              const next = frags[i + 1];
              const nextEl = editorView.nodeDOM(next.pos) as HTMLElement | null;
              const nextFirst = nextEl?.firstElementChild;
              if (!nextFirst || opensPage(nextFirst)) continue;
              const joinPos = pos + node.nodeSize;
              const made = splitAt.get(joinPos);
              if ((made && (made.from === pos || made.times > 1) && available <= made.room + HYSTERESIS_PX) || (cutsInside.get(joinPos) ?? 0) > 1) continue; // this budget split here; see splitAt
              const { headIsJoinPrev, need: headPx, frame } = headNeed(node, next, nextFirst, count, scale);
              if (frame > available) continue;
              // A head kept with the next comes back only with that one's first lines.
              const heads = sectionBlocks(nextEl), run = headIsJoinPrev ? 0 : keptRun(heads);
              const need = run ? flowSpans(heads.slice(0, run + 1), scale).start[run] / count + Math.max(headFitPx(heads[run], count, scale), MIN_BLOCK_PX) : headPx;
              if ((sided || hasSideFrame(heads.slice(0, run + 1))) && pageCut(measureColumnBlocks([...children, ...heads.slice(0, run + 1)], scale), available - HYSTERESIS_PX, count) !== null) continue;
              // A head that breaks the column needs a column still free on this page.
              const used = isColumnBreak(nextFirst)
                ? nextColumnTop(usedPerColumn * count, available - SAFETY_PX) / count
                : usedPerColumn;
              if (used + need <= available - HYSTERESIS_PX - runNotesPx(heads, run, headIsJoinPrev ? 1 : MIN_TAIL_LINES, noted) && canJoin(editorView.state.doc, joinPos)) {
                // The depth rejoins the split block in the same step.
                const tr = editorView.state.tr;
                try {
                  tr.join(joinPos, 1 + seamDepth(node.lastChild, next.node.firstChild));
                } catch {
                  continue;
                }
                dispatchFlow(tr);
                done(true);
                continue;
              }
            }
          }
          return ops > 0;
        }

        // The plan of a fragment's columns (columnFill.ts) at the fixed `height`, or balanced
        // below it: the drawn height and a spacer before each column's first line. Null where
        // the plan cannot be drawn, which leaves the columns to the engine.
        // A spacer row's `table` is the table's position and `header` its repeated rows' count.
        type Drawn = { height: number; spacers: { pos: number; height: number; clear?: boolean; columns?: number; table?: number; header?: number }[] };
        // A font landing re-breaks lines at the same heights, so it drops every plan.
        let planned = new WeakMap<PMNode, { sig: string; drawn: Drawn | null }>();
        // A fragment whose plan spilled past its box once: the engine fills it from then on.
        let spilled = new WeakSet<PMNode>();
        let replanned = new WeakSet<PMNode>();
        let plannedFor = sheets;
        // The columns' ends in a hyphenated word, where the forced break drops the hyphen: at the
        // spacers, and where a page took the rest of the paragraph on (`col-hyphen`, editor.css).
        function hyphenEnds(widgets: Drawn['spacers'], frags: Fragment[]): number[] {
          const { doc } = editorView.state;
          const parts = (pos: number, next: string) => {
            const $pos = doc.resolve(pos);
            if (!$pos.parent.isTextblock || !$pos.parentOffset || !$pos.nodeBefore?.isText) return false;
            const el = editorView.nodeDOM($pos.before());
            return el instanceof HTMLElement && endsHyphenated(doc.textBetween(pos - 1, pos), next, getComputedStyle(el).hyphens);
          };
          const out = widgets.map((w) => w.pos).filter((pos) => parts(pos, doc.textBetween(pos, pos + 1)));
          frags.forEach((frag, i) => {
            if (!hasNextInChain(frags, i)) return;
            let pos = frag.pos + frag.node.nodeSize - 1;
            for (let at = frag.node.lastChild; at; at = at.isTextblock ? null : at.lastChild) pos--;
            let below = frags[i + 1].node.firstChild;
            while (below && !below.isTextblock) below = below.firstChild;
            if (below?.attrs.joinPrev && parts(pos, below.textContent.slice(0, 1))) out.push(pos);
          });
          return out;
        }
        function shift(drawn: Drawn | null, by: number): Drawn | null {
          return drawn && { height: drawn.height, spacers: drawn.spacers.map((s) => ({ ...s, pos: s.pos + by, ...(s.table !== undefined && { table: s.table + by }) })) };
        }
        // The first position on line `u` of a block's measured lines (from–to): searched by
        // the positions' coordinates, as a hit test misses a block scrolled out of view.
        function lineStartOf(lines: (LineRect | null)[], u: number, from: number, to: number): number | null {
          const lineOf = (pos: number) => {
            const c = coordsAt(editorView, pos);
            const y = (c.top + c.bottom) / 2;
            return lines.findIndex((l) => !!l && y >= l.top - 1 && y <= l.top + l.height + 1 && c.left >= l.left - 2 && c.left <= l.right + 2);
          };
          let lo = from;
          let hi = to;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (lineOf(mid) >= u) hi = mid;
            else lo = mid + 1;
          }
          const line = lines[u];
          const at = lineOf(lo) === u ? lo : line ? lineStartPos(line, from, to) : null;
          return at === null || !line ? at : trueLineStart(editorView, at, (box) => {
            const y = (box.top + box.bottom) / 2;
            return y >= line.top - 1 && y <= line.top + line.height + 1 && box.left >= line.left - 2 && box.left <= line.right + 2;
          });
        }
        // The text position a list's line `n` starts at.
        function listLineStart(lines: ReturnType<typeof listLines>, n: number): number | null {
          const { block, at } = lines[n];
          const from = editorView.posAtDOM(block, 0);
          if (at === 0) return from;
          return lineStartOf(lines.map((l) => (l.block === block ? l.line : null)), n, from, from + editorView.state.doc.resolve(from).parent.content.size);
        }
        function drawPlan(frag: Fragment, blocks: MeasuredBlock[], plan: ColumnPlan, height: number): Drawn | null {
          const spacers: Drawn['spacers'] = [];
          for (let c = 0; c < plan.cuts.length; c++) {
            const { block, unit, bare } = plan.cuts[c];
            let start = frag.pos + 1;
            for (let j = 0; j < block; j++) start += frag.node.child(j).nodeSize;
            const child = frag.node.child(block);
            const rows = blocks[block].rows;
            if (unit > 0 && rows) {
              // Between two rows, a spacer row reaching just past the end of the box's column.
              let at = start + 1;
              for (let r = 0; r < rows[unit]; r++) at += child.child(r).nodeSize;
              spacers.push({ pos: at, height: Math.round(height) - plan.heights[c] + ROW_LEAD_PX, columns: TableMap.get(child).width, table: start, header: bare ? 0 : blocks[block].headerRows });
              continue;
            }
            let at: number | null = start;
            const el = unit > 0 && isList(child) ? editorView.nodeDOM(start) : null;
            if (el instanceof HTMLElement) {
              const lines = listLines(el);
              at = lines[unit] ? listLineStart(lines, unit) : null;
              // Above the item or paragraph that starts there: its label moves on with it.
              const $at = at === null ? null : editorView.state.doc.resolve(at);
              for (let d = $at?.depth ?? 0; $at && d > 2 && at === $at.start(d); d--) at = $at.before(d);
            } else if (unit > 0) at = lineStartOf(blocks[block].lines, unit, start + 1, start + child.nodeSize - 1);
            if (at === null) return null;
            // The space below the block before stands above the spacer; reaching the column's
            // end it moves the next block on by itself.
            const below = unit === 0 ? blocks[block - 1].below : 0;
            const clear = plan.lows[c] > plan.heights[c] + below;
            const free = height - (clear ? plan.lows[c] : plan.heights[c] + below);
            const rest = Math.floor(free - SPACER_GAP_PX + MEASURE_NOISE_PX);
            const opener = unit === 0 ? editorView.nodeDOM(start) : null;
            // Firefox keeps a band opening its block in any room left above the column's end, unless
            // the block's space above goes over it: no gap then, or one that space reaches past.
            if (free > 0 && opener instanceof HTMLElement && opener.dataset.bandLed === '') {
              const gap = Math.min(SPACER_GAP_PX, (parseFloat(getComputedStyle(opener).marginTop) || 0) / 2);
              spacers.push({ pos: at, height: Math.ceil((free + Math.round(height) - height - gap) * 100) / 100, clear });
              continue;
            }
            if (rest > 0 || !below || clear) spacers.push({ pos: at, height: Math.max(0, rest), clear });
          }
          return { height, spacers };
        }
        function planFragment(frag: Fragment, el: HTMLElement, children: HTMLElement[], available: number, balanced: boolean, scale: number): Drawn | null {
          const { pos, node } = frag;
          const count = Math.max(1, node.attrs.count as number);
          let sig = `${balanced}|${Math.round(available)}|${scale}|${el.clientWidth}|`;
          const known = planned.get(node);
          // One drawn for other room does not count.
          const drawnNow = el.dataset.colPlan !== undefined && known?.sig.startsWith(sig);
          for (const c of children) sig += `|${c.offsetHeight}`;
          // A plan that spilled past its box (a line measured short): the engine's own fill shows
          // every line, so it takes this fragment over. Where the blocks changed since (a box laid
          // out late) it is planned once more.
          if (drawnNow && spillsOut(el, children)) {
            if (known?.sig === sig || replanned.has(node)) spilled.add(node);
            replanned.add(node);
          }
          if (spilled.has(node)) return null;
          if (known?.sig === sig) return shift(known.drawn, pos);
          const blocks = measureColumnBlocks(children, scale);
          // Rows fit the box's own whole-px height exactly, or one is torn by the fraction.
          if (blocks?.some((b) => b.rows)) {
            available = Math.round(available);
          }
          const plan: ColumnPlan | null = !blocks ? null
            : balanced ? balanceColumns(blocks, count, available) : fillColumns(blocks, available, count);
          // The space below a column's last block is part of the section's height, as far as the page goes.
          const ends = blocks && plan ? plan.heights.map((h, c) => {
            const cut = plan.cuts[c];
            return Math.min(available, h + (cut?.unit ? 0 : blocks[(cut?.block ?? blocks.length) - 1].below));
          }) : [];
          const drawn = blocks && plan ? drawPlan(frag, blocks, plan, balanced ? Math.ceil(Math.max(...plan.lows, ...plan.heights, ...ends) - MEASURE_NOISE_PX) + 1 : available) : null;
          // Kept relative to the fragment, so an edit above it reuses the plan.
          planned.set(node, { sig, drawn: shift(drawn, -pos) });
          return drawn;
        }

        // The live markup of a table's first `count` rows, to repeat at a column's top.
        function headerCopies(tablePos: number, count: number): string[] {
          const table = (editorView.nodeDOM(tablePos) as HTMLElement | null)?.querySelector(':scope > table');
          return table ? headerRowsOf(table).slice(0, count).map(headerRowMarkup) : [];
        }
        function headsFit(tablePos: number, count: number, partPos: number): boolean {
          const [table, part] = [tablePos, partPos].map((p) => (editorView.nodeDOM(p) as HTMLElement | null)?.querySelector(':scope > table'));
          if (!table || !part) return true;
          const rows = tableRowEls(part).slice(0, 1), heights = rowHeights([...headerRowsOf(table).slice(0, count), ...rows], getScale());
          // One running on over the pages needs a line below them.
          if (isLone(part.closest('.columns-node'))) heights.splice(-1, 1, rowLinePx(rows, getScale()));
          return heights.reduce((s, h) => s + h, ROW_LEAD_PX) <= readVerticalMargins(editorView.dom).contentHeight;
        }
        // A table part a page cut off (joinPrev, opening its section) repeats the header rows
        // of the table's first part, as both word processors repeat them on each new page, unless
        // they leave no room there for the part's first row.
        function continuationHeads(frags: Fragment[]): { pos: number; heads: string[] }[] {
          const out: { pos: number; heads: string[] }[] = [];
          let head: { pos: number; node: PMNode } | null = null;
          for (let i = 0; i < frags.length; i++) {
            const { pos, node } = frags[i];
            const adjacent = i > 0 && frags[i - 1].pos + frags[i - 1].node.nodeSize === pos;
            node.forEach((child, offset) => {
              const at = pos + 1 + offset;
              if (child.type.name !== 'table') { head = null; return; }
              if (!child.attrs.joinPrev || (offset === 0 && !adjacent)) { head = { pos: at, node: child }; return; }
              const count = head ? headerRowCount(head.node.attrs.repeatHeader, head.node.childCount) : 0;
              if (head && count && headsFit(head.pos, count, at)) out.push({ pos: at + 1, heads: headerCopies(head.pos, count) });
            });
          }
          return out;
        }
        // Firefox's flex rows (editor.css) place a table's cells by the order they come in: in a
        // table with merged cells each takes its share of the row, skips the columns a cell from
        // above spans and, spanning rows itself, is drawn on over the rows below.
        function mergedCellPlaces(sectionPos: number, scale: number): { from: number; to: number; style: string; afterSpan: boolean; spans: boolean }[] {
          const out: { from: number; to: number; style: string; afterSpan: boolean; spans: boolean }[] = [];
          const section = editorView.state.doc.nodeAt(sectionPos);
          section?.forEach((table, offset) => {
            if (table.type.name !== 'table') return;
            const tablePos = sectionPos + 1 + offset;
            const map = TableMap.get(table);
            if (new Set(map.map).size === map.map.length) return;
            const tableEl = (editorView.nodeDOM(tablePos) as HTMLElement | null)?.querySelector<HTMLElement>(':scope > table');
            if (!tableEl) return;
            const trs = tableRowEls(tableEl);
            const widths = Array.from({ length: map.width }, (_, k) => /^[\d.]+px$/.test(tableEl.style.getPropertyValue(`--col-${k + 1}`).trim())
              ? parseFloat(tableEl.style.getPropertyValue(`--col-${k + 1}`)) : NaN);
            const total = widths.reduce((a, b) => a + b, 0);
            const share = (from: number, to: number) => {
              let w = 0;
              for (let k = from; k < to; k++) w += widths[k];
              return Number.isFinite(total) && total > 0 ? `${Math.round((w / total) * 1e5) / 1e3}%` : `${Math.round(((to - from) / map.width) * 1e5) / 1e3}%`;
            };
            const grow = spanGrowth(table, trs, scale);
            const seen = new Set<number>();
            for (let r = 0; r < map.height; r++) {
              let end = 0;
              let first = true;
              for (let c = 0; c < map.width; c++) {
                const at = map.map[r * map.width + c];
                if (seen.has(at)) continue;
                seen.add(at);
                const rect = map.findCell(at);
                const cell = table.nodeAt(at);
                if (!cell) continue;
                let style = `box-sizing:border-box;flex:0 0 ${share(rect.left, rect.right)}`;
                if (grow[r] && rect.bottom - rect.top === 1) style += `;min-height:${grow[r]}px`;
                if (rect.left > end) style += `;margin-inline-start:${share(end, rect.left)}`;
                let spans = false;
                const dom = editorView.nodeDOM(tablePos + 1 + at);
                if (rect.bottom - rect.top > 1 && dom instanceof HTMLElement) {
                  // Drawn on in its own row's box (editor.css): a flex row in columns grows by a
                  // negative margin's overhang in Firefox.
                  let below = 0;
                  for (let k = r + 1; k < rect.bottom; k++) below += trs[k] ? rowHeight(trs[k]) / scale : 0;
                  const cs = getComputedStyle(dom);
                  const [start, end] = cs.direction === 'rtl' ? [cs.borderRightWidth, cs.borderLeftWidth] : [cs.borderLeftWidth, cs.borderRightWidth];
                  const bg = cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'var(--color-page-bg)' : cs.backgroundColor;
                  style += `;position:relative;--span-below:${Math.round(below * 100) / 100}px;--span-bb:${cs.borderBottomWidth};--span-bs:${start};--span-be:${end};--span-bg:${bg}`;
                  spans = true;
                }
                out.push({ from: tablePos + 1 + at, to: tablePos + 1 + at + cell.nodeSize, style, afterSpan: first && rect.left > 0, spans });
                end = rect.right;
                first = false;
              }
            }
          });
          return out;
        }
        // A cell spanning rows takes no part in its first row's height (editor.css); its text
        // taller than the rows it spans grows the last of them, as a table does: per row the
        // height its cells of one row then take, or 0.
        function spanGrowth(table: PMNode, trs: HTMLTableRowElement[], scale: number): number[] {
          const need = (cell: HTMLElement) => {
            const kids = Array.from(cell.children).filter((k) => getComputedStyle(k).position !== 'absolute');
            if (!kids.length) return 0;
            const cs = getComputedStyle(cell);
            const top = kids[0].getBoundingClientRect().top - (parseFloat(getComputedStyle(kids[0]).marginTop) || 0) * scale;
            const end = kids[kids.length - 1];
            const bottom = end.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(end).marginBottom) || 0) * scale;
            return (bottom - top) / scale + ['borderTopWidth', 'paddingTop', 'paddingBottom', 'borderBottomWidth'].reduce((sum, p) => sum + (parseFloat(cs[p as 'paddingTop']) || 0), 0);
          };
          const natural = trs.map((tr, k) => Math.max(Number(table.maybeChild(k)?.attrs.rowHeight) || 0,
            ...Array.from(tr.cells).filter((c) => c.rowSpan <= 1).map(need)));
          const grow = trs.map(() => 0);
          trs.forEach((tr, r) => {
            for (const cell of Array.from(tr.cells)) {
              const last = Math.min(r + cell.rowSpan, trs.length) - 1;
              if (last <= r) continue;
              let excess = need(cell);
              for (let k = r; k <= last; k++) excess -= natural[k];
              if (excess > 0.5) grow[last] = Math.max(grow[last], Math.ceil((natural[last] + excess) * 100) / 100);
            }
          });
          return grow;
        }
        function leadDecos(leads: { pos: number; heads: string[] }[]): Decoration[] {
          return leads.flatMap((l) => l.heads.map((html, k) => Decoration.widget(l.pos, () => headerCopyRow(html), {
            side: -9 + Math.min(k, 8), key: `col-lead:${k}:${html}`, colLeadRow: true, ...(k === 0 && { colLead: l.heads.join('') }),
          })));
        }

        // Sequential-fill heights: a fragment with a continuation spans its page slot;
        // an open last fragment hugs its content (plus slack) so typing fills column 1
        // first; any other last fragment balances. Where the plan can be drawn its columns
        // break where columnFill.ts says, alike in every engine.
        function updateDecorations(): void {
          const frags = fragments();
          const vm = readVerticalMargins(editorView.dom);
          const scale = getScale();
          const items: { from: number; to: number; height: number; plan: boolean; free: boolean; lone?: string }[] = [];
          const widgets: Drawn['spacers'] = [];
          // A continuation's header copies go in first, so its plan is measured with them;
          // its plan and spill memory are of the rows without them.
          const leads = continuationHeads(frags);
          const leadKey = leads.map((l) => `${l.pos}:${l.heads.join('')}`).join('|');
          const liveLeads = decorations.find(undefined, undefined, (spec) => spec.colLead !== undefined);
          if (leadKey !== liveLeads.map((d) => `${d.from}:${d.spec.colLead}`).join('|')) {
            const doc = editorView.state.doc;
            decorations = decorations.remove(decorations.find(undefined, undefined, (spec) => !!spec.colLeadRow)).add(doc, leadDecos(leads));
            for (const { node } of frags) {
              planned.delete(node);
              spilled.delete(node);
              replanned.delete(node);
            }
            editorView.dispatch(editorView.state.tr.setMeta(FLOW_TX, true).setMeta(FORCE_PAGE_RECALC, true).setMeta(LAYOUT_ANSWER, true));
            return;
          }

          const pages: number[] = [];
          for (let i = 0; i < frags.length; i++) {
            const { pos, node } = frags[i];
            const el = editorView.nodeDOM(pos) as HTMLElement | null;
            if (!el || !el.classList.contains('columns-node')) continue;
            // Draft view waits for the page pass to place a new fragment, keeping the heights.
            if (Number.isNaN(topWithin(el))) return;
            // A chained continuation spans a full page wherever it renders right now.
            const continued = goesOn(frags, i);
            const top = topWithin(el);
            if (!continued) {
              const { start, end } = bandAt(vm, top);
              // The spacer's height and the box's place are both rounded: passed over, a lone row went back to columns.
              if (top < start - 2 || top >= end) continue;
            }
            const children = sectionBlocks(el);
            const count = Math.max(1, node.attrs.count as number);
            const page = chainPage(pages, i, continued, vm, top);
            if (loneRow(el, node, children, mostRoom(el, top, continued, page, vm), scale)) {
              const gaps = `${count - 1} * ${getComputedStyle(el).columnGap}`;
              items.push({ from: pos, to: pos + node.nodeSize, height: NaN, plan: false, free: false, lone: `width:calc((100% - ${gaps}) / ${count})` });
              continue;
            }
            // The box is border-box: the space above a page break keeps on it is no room.
            const { pad, available: room } = roomOf(el, children, top, continued, count, vm, scale, page);
            const available = Math.max(0, room + pad);
            const hasTable = children.some((c) => c.querySelector(':scope > table'));

            let height: number;
            let drawn: Drawn | null = null;
            if (hasNextInChain(frags, i)) {
              height = available;
              drawn = planFragment(frags[i], el, children, available - pad, false, scale);
            } else if (pos + node.nodeSize === writingEnd(editorView.state)) {
              // Full single-flow content height: while it's below the page slot,
              // everything pours into column 1 (column 2 only once page 1 is full).
              const contentH = contentHeightPx(children, scale);
              height = Math.min(available, contentH + OPEN_HEIGHT_SLACK_PX);
              // A table's cut between rows comes from the plan here too.
              if (hasTable) {
                drawn = planFragment(frags[i], el, children, Math.round(height) - pad, false, scale);
              }
            } else {
              drawn = planFragment(frags[i], el, children, available - pad, true, scale);
              // The engine balances it; with a row taller than a column, its rows may break.
              if (!drawn) {
                if (hasTable) items.push({ from: pos, to: pos + node.nodeSize, height: NaN, plan: false, free: true });
                continue;
              }
              height = drawn.height + pad;
            }
            // Unplanned with a table (a row taller than a column): its rows may break, as both
            // word processors let one, or a row pushed on would run past the box's last column.
            const free = !drawn && hasTable;
            items.push({ from: pos, to: pos + node.nodeSize, height: Math.round(height), plan: !!drawn, free });
            if (drawn) widgets.push(...drawn.spacers);
          }

          // Against the live set, which edits map along: typing above a section moves its
          // positions, not its height. A split or join drops the decorations it replaces.
          // Clipped, not hidden: a hidden box is still a scroll container, and Firefox scrolled
          // it sideways to the caret typed into a column past its height, shifting the whole
          // section left until the document was opened again.
          const style = (height: number) => (Number.isNaN(height) ? '' : `height:${height}px;column-fill:auto;overflow:clip`);
          const keyOf = (blocks: string[], spacers: string[]) => blocks.join('|') + '#' + spacers.join('|');
          // Each cut's copy of its table's repeated header rows, as they render now.
          const heads = widgets.map((w) => (w.header && w.table !== undefined ? headerCopies(w.table, w.header) : []));
          const hyphens = hyphenEnds(widgets, frags);
          const cells = tablesWholeInColumns() ? items.flatMap((d) => mergedCellPlaces(d.from, scale)) : [];
          const key = keyOf(
            [...items.map((d) => `${d.from}:${d.to}:${d.lone ?? style(d.height)}:${d.plan}:${d.free}`), ...cells.map((c) => `${c.from}:${c.style}`)],
            [...widgets.map((w, i) => `${w.pos}:${w.height}${w.clear ? 'c' : ''}:${w.columns ?? 0}:${heads[i].join('')}`), ...leads.map((l) => `lead:${l.pos}:${l.heads.join('')}`), ...hyphens.map((pos) => `-${pos}`).sort()],
          );
          const found = decorations.find();
          const live = keyOf(
            [
              ...found.filter((d) => d.spec.block).map((d) => `${d.from}:${d.to}:${d.spec.block.style}:${d.spec.block['data-col-plan'] !== undefined}:${d.spec.block['data-col-free-rows'] !== undefined}`),
              ...found.filter((d) => d.spec.colCell !== undefined).map((d) => `${d.from}:${d.spec.colCell}`),
            ],
            [
              ...found.filter((d) => d.spec.colSpacer !== undefined).map((d) => `${d.from}:${d.spec.colSpacer}${d.spec.colClear ? 'c' : ''}:${d.spec.colSpacerColumns}:${d.spec.colHeads}`),
              ...found.filter((d) => d.spec.colLead !== undefined).map((d) => `lead:${d.from}:${d.spec.colLead}`),
              ...found.filter((d) => d.spec.colHyphen).map((d) => `-${d.to}`).sort(),
            ],
          );
          if (key === live) return;
          decorations = items.length || leads.length || hyphens.length
            ? DecorationSet.create(editorView.state.doc, [
              ...items.map((d) => blockDeco(d.from, d.to, { style: d.lone ?? style(d.height), ...(d.lone && { 'data-col-lone': '' }), ...(d.plan && { 'data-col-plan': '' }), ...(d.free && { 'data-col-free-rows': '' }) })),
              ...cells.map((c) => Decoration.node(c.from, c.to, { style: c.style, ...(c.afterSpan && { 'data-col-after-span': '' }), ...(c.spans && { 'data-col-span-rows': '' }) }, { colCell: c.style })),
              ...widgets.flatMap((w, i) => [
                Decoration.widget(w.pos, () => columnSpacer(w.height, w.columns, w.clear), {
                  side: -10, key: `col-spacer:${w.height}:${w.columns ?? 0}:${!!w.clear}`, colSpacer: w.height, colClear: !!w.clear, colSpacerColumns: w.columns ?? 0, colHeads: heads[i].join(''),
                }),
                // The header copies open the next column below the spacer row, as both word processors repeat them there.
                ...heads[i].map((html, k) => Decoration.widget(w.pos, () => headerCopyRow(html), {
                  side: -9 + Math.min(k, 8), key: `col-head:${k}:${html}`, colHead: true,
                })),
              ]),
              ...leadDecos(leads),
              ...hyphens.map((pos) => Decoration.inline(pos - 1, pos, { class: 'col-hyphen' }, { colHead: true, colHyphen: true })),
            ])
            : DecorationSet.empty;
          // Re-render + let pageBreaks re-measure the new box heights: an answer to its pass,
          // so its cycle memory stands.
          editorView.dispatch(
            editorView.state.tr.setMeta(FLOW_TX, true).setMeta(FORCE_PAGE_RECALC, true).setMeta(LAYOUT_ANSWER, true),
          );
          for (const { from: pos } of items) {
            const el = editorView.nodeDOM(pos);
            const node = editorView.state.doc.nodeAt(pos);
            if (el instanceof HTMLElement && node) relayoutChanged(el, pos, node);
          }
        }

        // Live analysis of every fragment (same math as reflow/updateDecorations),
        // exposed to the dev Debug dump via getColumnsFlowDebug.
        function buildDebug(): ColumnsFlowDebug | null {
          if (!editorView.dom.isConnected) return null;
          const frags = fragments();
          const vm = readVerticalMargins(editorView.dom);
          const scale = getScale();
          const out: ColumnsFlowDebug['fragments'] = [];
          for (let i = 0; i < frags.length; i++) {
            const { pos, node } = frags[i];
            const el = editorView.nodeDOM(pos) as HTMLElement | null;
            if (!el || !el.classList.contains('columns-node')) continue;
            const top = topWithin(el);
            const page = vm.grid.pageAt(top);
            const count = Math.max(1, node.attrs.count as number);
            const children = sectionBlocks(el);
            const { available } = roomOf(el, children, top, goesOn(frags, i), count, vm, scale);
            const contentPx = contentHeightPx(children, scale);
            const usedPerColumn = contentPx / count;
            const hasNext = hasNextInChain(frags, i);
            let join: ColumnsFlowDebug['fragments'][number]['join'] = null;
            if (hasNext) {
              const next = frags[i + 1];
              const nextEl = editorView.nodeDOM(next.pos) as HTMLElement | null;
              const nextFirst = nextEl?.firstElementChild;
              if (nextFirst) {
                const { headIsJoinPrev, need: needPx } = headNeed(node, next, nextFirst, count, scale);
                const roomPx = available - HYSTERESIS_PX - usedPerColumn;
                join = { needPx: Math.round(needPx), headIsJoinPrev, roomPx: Math.round(roomPx), wouldJoin: !opensPage(nextFirst) && usedPerColumn + needPx <= available - HYSTERESIS_PX };
              }
            }
            out.push({
              pos,
              blocks: node.childCount,
              page,
              top: Math.round(top),
              availablePx: Math.round(available),
              contentPx: Math.round(contentPx),
              usedPerColumnPx: Math.round(usedPerColumn),
              count,
              hasNext,
              openAtDocEnd: openAtDocEnd(frags[i]),
              decorated: /column-fill:\s*auto/.test(el.style.cssText),
              firstBlockNeedPx: Math.round(children[0] ? Math.max(headFitPx(children[0], count, scale), MIN_BLOCK_PX) : 0),
              overflow: usedPerColumn > available + 1,
              join,
            });
          }
          return { timestamp: new Date().toISOString(), fragments: out };
        }
        flowDebugAccessors.set(editorView, buildDebug);

        // Every chain back to one fragment each, so the next passes cut it as a fresh open
        // would: a join waits for HYSTERESIS_PX of room, which keeps a cut made on other
        // line breaks standing.
        function rejoinChains(): boolean {
          const frags = fragments();
          const tr = editorView.state.tr;
          for (let i = frags.length - 2; i >= 0; i--) {
            if (!hasNextInChain(frags, i)) continue;
            const { pos, node } = frags[i];
            try {
              tr.join(pos + node.nodeSize, 1 + seamDepth(node.lastChild, frags[i + 1].node.firstChild));
            } catch { /* this boundary stays */ }
          }
          if (!tr.docChanged) return false;
          // The joined fragment would inherit a page slot's height and clip its own lines.
          decorations = DecorationSet.empty;
          dispatchFlow(tr.setMeta(LAYOUT_RESTART, true));
          return true;
        }

        // A face that lands re-breaks the lines the cuts were measured on, in the section
        // or above it, so the flow starts over and no cut depends on when the face came; so
        // does a stale cut in the pause after an edit (RECUT_IDLE_MS).
        let startOver = false;
        let recutTimer: ReturnType<typeof setTimeout> | null = null;
        // Not in a session: the start-over rewrites every chain at a moment no edit chose, so
        // another client's typing meanwhile lands in fragments it deleted (the rescue cannot
        // follow a whole chain rejoined) and the rewrite joins whatever step tops the undo
        // stacks, a redo's too, which then no longer takes the columns back.
        function recutIfStale(): void {
          recutTimer = null;
          if (inSession(editorView) || isPageless(editorView) || editorView.composing || !editorView.dom.isConnected) return;
          if (staleCut()) { startOver = true; schedule(); }
        }
        // WebKit's relayout (relayoutCells) per section, again only once its content, the
        // decorations or the scale changed: 3 ms a time for a 300-row table, some 20 frames a key.
        let relaid = new WeakMap<HTMLElement, { node: PMNode; decos: string; scale: number }>();
        function relayoutChanged(el: HTMLElement, pos: number, node: PMNode): void {
          if (!rowsTearInColumns()) return;
          const decos = decorations.find(pos, pos + node.nodeSize)
            .map((d) => `${d.from - pos}:${d.spec.colSpacer ?? ''}:${d.spec.colHeads ?? d.spec.colLead ?? ''}:${d.spec.block?.style ?? ''}`).join('|');
          const last = relaid.get(el);
          const scale = getScale();
          if (last?.node === node && last.decos === decos && last.scale === scale) return;
          relaid.set(el, { node, decos, scale });
          relayoutCells(el);
        }
        const onFonts = () => { startOver = true; relaid = new WeakMap(); planned = new WeakMap(); schedule(); };
        const fontSet = typeof document === 'undefined' ? undefined : document.fonts;
        fontSet?.addEventListener?.('loadingdone', onFonts);

        function run() {
          rafId = null;
          measured = null;
          // Without pages a section is not cut into page fragments; the cuts it has stay.
          // Draft view's page pass still runs, and the cuts are its page starts.
          if (isPageless(editorView) && !isDraft(editorView)) return;
          if (startOver && !editorView.composing && editorView.dom.isConnected) {
            startOver = false;
            passes = 0;
            splitAt.clear();
            cutsInside.clear();
            if (rejoinChains()) return;
          }
          // Every frame after an update, budget or not: an edit or a new plan may have moved a row.
          if (rowsTearInColumns()) {
            for (const { pos, node } of fragments()) {
              const el = editorView.nodeDOM(pos);
              if (el instanceof HTMLElement) relayoutChanged(el, pos, node);
            }
          }
          // The budget covers the decoration update too: it asks for a page recalc, whose
          // new geometry can change the next height again — a pump of its own.
          if (passes >= MAX_FLOW_PASSES) return;
          passes++;
          if (reflow()) return; // geometry changes; decorations follow next pass
          updateDecorations();
        }

        // A pending frame stays: run reads the state it finds, and re-requesting on every
        // update let a dispatch from an earlier frame callback (pageBreaks' pass) push it
        // a frame on for as long as the keys come.
        function schedule() {
          if (rafId === null) rafId = requestAnimationFrame(run);
        }

        schedule();

        return {
          update(_view, prevState) {
            if (sheets !== plannedFor) {
              plannedFor = sheets;
              planned = new WeakMap();
              spilled = new WeakSet();
              replanned = new WeakSet();
            }
            // The caret entering or leaving an open section switches its fill too.
            if (
              flowKey.getState(prevState) !== flowKey.getState(editorView.state) ||
              writingEnd(prevState) !== writingEnd(editorView.state)
            ) {
              passes = 0; // fresh budget per external change
              // The positions go stale as other fragments move, so a boundary
              // can stay split until the next external change; map them through the
              // transactions if a fragment is ever left visibly short.
              splitAt.clear();
              cutsInside.clear();
            }
            if (edits !== recutFor) {
              recutFor = edits;
              if (recutTimer !== null) clearTimeout(recutTimer);
              recutTimer = setTimeout(recutIfStale, RECUT_IDLE_MS);
            }
            schedule();
          },
          // The plugin's state outlives this view, so a later one must find no frame pending.
          destroy() {
            if (rafId !== null) cancelAnimationFrame(rafId);
            if (recutTimer !== null) clearTimeout(recutTimer);
            rafId = null;
            fontSet?.removeEventListener?.('loadingdone', onFonts);
            flowDebugAccessors.delete(editorView);
          },
        };
      },
    });

    return [plugin];
  },
});
