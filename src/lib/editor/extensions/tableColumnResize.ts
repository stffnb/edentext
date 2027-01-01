// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { TableMap, cellAround, pointsAtCell } from '@tiptap/pm/tables';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { focusInPlace } from './overlay';
import { pageTableWidth, setSideMargins } from './webColumn';
import { columnWeightsFromRow, columnPercents } from './tableView';
import { onWholeTable, partsAt } from './tableParts';
import { PX_PER_CM } from '../../storage/pageMargins';
import { inlineEdit } from '../changedRanges';
import { HeldNode } from '../held';
import { tellGone } from '../../collab/gone.svelte';

// Column resizing: an inner border trades width between its two columns
// (table width fixed); an outer edge moves the table's `marginLeft`/`marginRight` (cm)
// and the adjacent column. Live drag pokes the DOM; release writes the attrs.

const CELL_MIN_PX = 30; // smallest a column may be dragged to
// Resolution of the stored integer weights (percent × this). Only ratios matter.
const WEIGHT_SCALE = 100;

// Which border of the active cell is hovered: a column border, or the table's own
// left/right edge (the first/last column's outer side).
type EdgeSide = 'inner' | 'left' | 'right';

interface ResizeState {
  activeHandle: number; // doc pos of the cell owning the active border, or -1
  edge: EdgeSide;
  dragging: boolean;
}

type ResizeAction =
  | { setHandle: number; edge: EdgeSide; dragging?: boolean }
  | { setDragging: boolean };

const round3 = (v: number) => Math.round(v * 1000) / 1000;

// A CSS margin (our own output is cm, pasted HTML may be px) as cm; 0 when absent.
// Negative is real: a Word table hangs its left cell margin into the page margin.
function marginCm(value: string): number {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return 0;
  return value.trim().endsWith('px') ? round3(n / PX_PER_CM) : round3(n);
}

// Inline style for the static HTML paths: the wrapper-less <table> carries the margins
// itself, so its width must shrink by them (editor.css has it at width:100%).
function tableMarginStyle(attrs: Record<string, unknown>): Record<string, string> {
  const ml = Number(attrs.marginLeft) || 0;
  const mr = Number(attrs.marginRight) || 0;
  const mt = Number(attrs.marginTop) || 0;
  const mb = Number(attrs.marginBottom) || 0;
  const decls: string[] = [];
  if (ml || mr) decls.push(`margin-left: ${ml}cm`, `margin-right: ${mr}cm`, `width: calc(100% - ${round3(ml + mr)}cm)`);
  if (mt) decls.push(`margin-top: ${mt}cm`);
  if (mb) decls.push(`margin-bottom: ${mb}cm`);
  return decls.length ? { style: decls.join('; ') } : {};
}

export const tableColumnResizeKey = new PluginKey<ResizeState>('tableColumnResize');

// ─── DOM / geometry helpers (mirrors prosemirror-tables) ───────────────────

export function domCellAround(target: HTMLElement | null): HTMLElement | null {
  let el: HTMLElement | null = target;
  while (el && el.nodeName !== 'TD' && el.nodeName !== 'TH') {
    el = el.classList && el.classList.contains('ProseMirror') ? null : (el.parentNode as HTMLElement | null);
  }
  return el;
}

// How near a cell's border (screen px) the pointer takes hold of it: at most a quarter of
// the cell, so that its middle half always takes a click, however far the page is zoomed out.
export const grabZone = (cellSize: number): number => Math.min(5, cellSize / 4);

// The cell a cell element draws; null for the copies a page break puts into a table.
export function cellOfDOM(view: EditorView, cell: HTMLElement): ResolvedPos | null {
  if (cell.closest('[data-page-break-spacer]')) return null;
  try { return cellAround(view.state.doc.resolve(view.posAtDOM(cell, 0))); } catch { return null; }
}

// A press on a border drags it only past this many px; short of it, it is a click.
export const DRAG_SLOP = 3;

// The caret in the cell a click on its border landed in: the press was taken from the
// browser. Read inside the cell's nearest block, as the border and, in WebKit, the cell's
// margin may answer for a neighbour.
export function caretAtClick(view: EditorView, event: MouseEvent): void {
  if (event.shiftKey) return;
  const { clientX: x, clientY: y } = event;
  const away = (r: DOMRect) => Math.max(r.top - y, y - r.bottom, 0);
  const block = [...(domCellAround(event.target as HTMLElement | null)?.children ?? [])]
    .filter((el) => !el.matches('.column-resize-handle, .row-resize-handle, [data-page-break-spacer]'))
    .map((el) => el.getBoundingClientRect())
    .reduce<DOMRect | null>((best, r) => (best && away(best) <= away(r) ? best : r), null);
  const inside = (v: number, from: number, to: number) => {
    const inset = Math.min(2, (to - from) / 2);
    return Math.max(from + inset, Math.min(to - inset, v));
  };
  const at = view.posAtCoords(block
    ? { left: inside(x, block.left, block.right), top: inside(y, block.top, block.bottom) }
    : { left: x, top: y });
  if (at) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));
}

// The border at a cell's grid side: the cell that owns it plus which border it is. For
// "right" that's the cell itself, for "left" the cell before it, unless the border is
// the table's own outer edge (first/last column). cell -1 = none.
function borderAt(view: EditorView, cell: HTMLElement, side: 'left' | 'right'): { cell: number; edge: EdgeSide } {
  const none = { cell: -1, edge: 'inner' as EdgeSide };
  const $cell = cellOfDOM(view, cell);
  if (!$cell) return none;
  const map = TableMap.get($cell.node(-1));
  const start = $cell.start(-1);
  if (side === 'left') {
    const index = map.map.indexOf($cell.pos - start);
    if (index < 0) return none;
    return index % map.width === 0
      ? { cell: $cell.pos, edge: 'left' }
      : { cell: start + map.map[index - 1], edge: 'inner' };
  }
  const colspan = ($cell.nodeAfter?.attrs.colspan as number) ?? 1;
  const col = map.colCount($cell.pos - start) + colspan - 1;
  return { cell: $cell.pos, edge: col >= map.width - 1 ? 'right' : 'inner' };
}

// 'left' and 'right' name grid sides here: the first column's outer edge and the last
// one's. A right-to-left table draws them mirrored, so pointer positions are mirrored too.
function runsRtl(el: Element | null | undefined): boolean {
  const table = el?.closest('table');
  return !!table && getComputedStyle(table).direction === 'rtl';
}

function tableDOM(view: EditorView, tableStart: number): HTMLTableElement | null {
  let dom = view.domAtPos(tableStart).node as HTMLElement | null;
  while (dom && dom.nodeName !== 'TABLE') dom = dom.parentNode as HTMLElement | null;
  return (dom as HTMLTableElement) ?? null;
}

// What a drag moves before it is released: the elements of the table around the cell, one per
// part of a cut one, their columns by `<col>` and by variable (tableView.ts, editor.css).
function drawnTables(view: EditorView, $cell: ResolvedPos): HTMLTableElement[] {
  const pos = $cell.before(-1);
  return (partsAt(view.state.doc, pos) ?? [{ pos }]).map((p) => tableDOM(view, p.pos + 1)).filter((t) => t != null);
}
function drawColumns(tables: HTMLTableElement[], percents: number[]): void {
  for (const table of tables) {
    // Queried anew: the node view replaces its <col>s when it rebuilds.
    const cols = table.querySelectorAll<HTMLElement>(':scope > colgroup > col');
    percents.forEach((p, i) => {
      if (cols[i]) cols[i].style.width = `${p}%`;
      table.style.setProperty(`--col-${i + 1}`, `${p}%`);
    });
  }
}

// ─── Event handlers ────────────────────────────────────────────────────────

function handleMouseMove(view: EditorView, event: MouseEvent): void {
  if (!view.editable) return;
  const state = tableColumnResizeKey.getState(view.state);
  if (!state || state.dragging) return;

  const target = domCellAround(event.target as HTMLElement | null);
  let cell = -1;
  let edge: EdgeSide = 'inner';
  if (target) {
    const { left, right } = target.getBoundingClientRect();
    const zone = grabZone(right - left);
    const rtl = runsRtl(target);
    if (event.clientX - left <= zone) ({ cell, edge } = borderAt(view, target, rtl ? 'right' : 'left'));
    else if (right - event.clientX <= zone) ({ cell, edge } = borderAt(view, target, rtl ? 'left' : 'right'));
  }

  if (cell !== state.activeHandle || edge !== state.edge) {
    view.dispatch(view.state.tr.setMeta(tableColumnResizeKey, { setHandle: cell, edge } as ResizeAction));
  }
}

// Outer-edge drag: only the adjacent column gives up width, so every
// other gridline stays put. All lengths in unscaled document px; the edge stops at
// the text margin (margins never go negative) and at the column's minimum width.
export function edgeResize(
  percents: number[],
  tableWidth: number,
  marginLeftPx: number,
  marginRightPx: number,
  side: 'left' | 'right',
  dx: number,
): { marginLeftPx: number; marginRightPx: number; percents: number[] } {
  const abs = percents.map(p => (p / 100) * tableWidth);
  const i = side === 'left' ? 0 : abs.length - 1;
  const delta = side === 'left'
    ? Math.max(-marginLeftPx, Math.min(abs[i] - CELL_MIN_PX, dx))
    : Math.max(CELL_MIN_PX - abs[i], Math.min(marginRightPx, dx));
  abs[i] += side === 'left' ? -delta : delta;
  const total = abs.reduce((a, b) => a + b, 0);
  return {
    marginLeftPx: side === 'left' ? marginLeftPx + delta : marginLeftPx,
    marginRightPx: side === 'right' ? marginRightPx - delta : marginRightPx,
    percents: abs.map(w => (w / total) * 100),
  };
}

// Write per-column percentages into every cell's `colwidth` attribute as weights.
export function setColumnWeights(tr: Transaction, table: PMNode, start: number, percents: number[], keepAutofit = false): void {
  const map = TableMap.get(table);
  // Widths set by hand are fixed ones (tableAutofit.ts), or the next edit would fit them away.
  if (!keepAutofit && table.attrs.autofit) tr.setNodeMarkup(start - 1, undefined, { ...tr.doc.nodeAt(start - 1)!.attrs, autofit: null });
  const weights = percents.map((p) => Math.max(1, Math.round(p * WEIGHT_SCALE)));
  for (const pos of new Set(map.map)) {
    const cellNode = table.nodeAt(pos);
    if (!cellNode) continue;
    const colStart = map.colCount(pos);
    const span = (cellNode.attrs.colspan as number) ?? 1;
    const colwidth: number[] = [];
    for (let k = 0; k < span; k++) {
      colwidth.push(weights[colStart + k] ?? weights[weights.length - 1] ?? 1);
    }
    tr.setNodeMarkup(start + pos, undefined, { ...cellNode.attrs, colwidth });
  }
}

// The final widths of a drag, plus the table's own margins when an outer edge was
// dragged (sizes are unchanged, so both markups can share one transaction).
function commitColumnWidths(
  view: EditorView,
  activeHandle: number,
  finalPercents: number[],
  tableMargins?: { marginLeft: number; marginRight: number; align: null },
): void {
  const $cell = view.state.doc.resolve(activeHandle);
  const tr = view.state.tr;
  onWholeTable(tr, $cell.before(-1), ({ tr: whole, pos }) => {
    const table = whole.doc.nodeAt(pos)!;
    setColumnWeights(whole, table, pos + 1, finalPercents);
    if (tableMargins) whole.setNodeMarkup(pos, undefined, { ...table.attrs, ...tableMargins });
  });
  if (tr.docChanged) view.dispatch(tr);
}

// What a drag began on, held while others edit: its table and the pressed cell, or once that
// row is deleted the column in a row that is left. Without either the drag ends.
function holdBorder(editor: Editor, cellPos: number, edge: ResizeState['edge'], onGone: () => void) {
  const { doc } = editor.state, $cell = doc.resolve(cellPos), start = $cell.start(-1);
  const map = TableMap.get($cell.node(-1)), column = map.colCount(cellPos - start);
  const gone = (theirs: boolean) => { onGone(); if (theirs) tellGone(); };
  const cell = new HeldNode(editor, cellPos), table = new HeldNode(editor, start - 1, gone);
  return {
    /** The cell to write by, or null where the column went. */
    now(): number | null {
      const at = table.pos;
      if (at === null) return null;
      if (cell.pos !== null) return cell.pos;
      const grid = TableMap.get(editor.state.doc.nodeAt(at)!);
      if (edge === 'inner' && grid.width !== map.width) return null;
      return at + 1 + grid.map[edge === 'inner' ? column : 0];
    },
    /** Shows the border as dragged again after a redraw has lost it. */
    show(): void {
      const { view } = editor, at = this.now();
      if (at === null || tableColumnResizeKey.getState(view.state)?.activeHandle === at) return;
      view.dispatch(view.state.tr.setMeta(tableColumnResizeKey, { setHandle: at, edge, dragging: true } as ResizeAction));
    },
    release(): void { cell.release(); table.release(); },
  };
}

/** The columns' shares in the table around `cellPos`, and the ones beside that cell's end. */
function sharesAt(view: EditorView, cellPos: number): { percents: number[]; left: number } {
  const $cell = view.state.doc.resolve(cellPos), table = $cell.node(-1), map = TableMap.get(table);
  const span = ($cell.nodeAfter?.attrs.colspan as number) ?? 1;
  return { percents: columnPercents(columnWeightsFromRow(table.firstChild)), left: map.colCount(cellPos - $cell.start(-1)) + span - 1 };
}

// Drag of the table's left/right edge: moves that edge only (margin + adjacent column).
function startEdgeDrag(editor: Editor, view: EditorView, event: MouseEvent, cellPos: number, side: 'left' | 'right'): boolean {
  const $cell = view.state.doc.resolve(cellPos);
  const table = $cell.node(-1);
  const tableStart = $cell.start(-1);
  const startPercents = columnPercents(columnWeightsFromRow(table.firstChild));
  if (startPercents.length !== TableMap.get(table).width) return false;

  const dom = tableDOM(view, tableStart);
  if (!dom?.querySelector(':scope > colgroup')) return false;
  let tables = drawnTables(view, $cell);
  if (!dom.offsetWidth) return false;
  // offsetWidth is unscaled, getBoundingClientRect is scaled by the .paper zoom:
  // their ratio converts the mouse delta back to document px (mirrors tableRowResize).
  const zoom = dom.getBoundingClientRect().width / dom.offsetWidth || 1;
  const tableWidth = dom.closest('.paper[data-view="web"]') ? pageTableWidth(dom) : dom.offsetWidth; // unscaled document px

  const ml0 = (((table.attrs.marginLeft as number) || 0)) * PX_PER_CM;
  const mr0 = (((table.attrs.marginRight as number) || 0)) * PX_PER_CM;
  const startX = event.clientX;
  const rtl = runsRtl(dom);
  let moved = false;
  const win = view.dom.ownerDocument.defaultView ?? window;

  view.dispatch(view.state.tr.setMeta(tableColumnResizeKey, { setDragging: true } as ResizeAction));

  let dx = 0;
  const held = holdBorder(editor, cellPos, side, finish);
  function resized(percents: number[]) {
    if (!rtl) return edgeResize(percents, tableWidth, ml0, mr0, side, dx);
    const m = edgeResize(percents, tableWidth, mr0, ml0, side, -dx);
    return { marginLeftPx: m.marginRightPx, marginRightPx: m.marginLeftPx, percents: m.percents };
  }

  function move(e: MouseEvent): void {
    if (!e.buttons) {
      finish();
      return;
    }
    if (!moved && Math.abs(e.clientX - startX) < DRAG_SLOP) return;
    const at = held.now();
    if (at === null) return;
    held.show();
    if (!tables[0]?.isConnected) tables = drawnTables(view, view.state.doc.resolve(at));
    dx = (e.clientX - startX) / zoom;
    const last = resized(sharesAt(view, at).percents);
    for (const { parentElement: wrapper } of tables) {
      setSideMargins(wrapper!, last.marginLeftPx, last.marginRightPx, [`${last.marginLeftPx}px`, `${last.marginRightPx}px`]);
    }
    drawColumns(tables, last.percents);
    moved = true;
  }

  function finish(): void {
    win.removeEventListener('mouseup', finish);
    win.removeEventListener('mousemove', move);
    const st = tableColumnResizeKey.getState(view.state), at = held.now();
    held.release();
    if (st?.dragging) {
      if (moved && at !== null) {
        const last = resized(sharesAt(view, at).percents);
        commitColumnWidths(view, at, last.percents, {
          marginLeft: round3(last.marginLeftPx / PX_PER_CM),
          marginRight: round3(last.marginRightPx / PX_PER_CM),
          align: null,
        });
      }
      view.dispatch(view.state.tr.setMeta(tableColumnResizeKey, { setDragging: false } as ResizeAction));
      if (!moved) caretAtClick(view, event);
    }
  }

  win.addEventListener('mouseup', finish);
  win.addEventListener('mousemove', move);
  event.preventDefault();
  return true;
}

function handleMouseDown(editor: Editor, view: EditorView, event: MouseEvent): boolean {
  if (!view.editable) return false;
  const state = tableColumnResizeKey.getState(view.state);
  if (!state || state.activeHandle === -1 || state.dragging) return false;
  // The press is taken from the browser, so the keys come to the text here: Ctrl+Z after
  // the drag undoes it even where nothing in the page had the focus before.
  focusInPlace(view);
  if (state.edge !== 'inner') return startEdgeDrag(editor, view, event, state.activeHandle, state.edge);

  const activeHandle = state.activeHandle;
  const $cell = view.state.doc.resolve(activeHandle);
  const table = $cell.node(-1);
  const map = TableMap.get(table);
  const tableStart = $cell.start(-1);
  const { percents: startPercents } = sharesAt(view, activeHandle);
  if (startPercents.length !== map.width) return false;

  const dom = tableDOM(view, tableStart);
  if (!dom?.querySelector(':scope > colgroup')) return false;
  let tables = drawnTables(view, $cell);
  const contentWidth = dom.getBoundingClientRect().width;
  if (!contentWidth) return false;

  const startX = event.clientX;
  const sign = runsRtl(dom) ? -1 : 1;
  const minPct = (CELL_MIN_PX / contentWidth) * 100;
  let dx = 0;
  let moved = false;
  const win = view.dom.ownerDocument.defaultView ?? window;

  const held = holdBorder(editor, activeHandle, 'inner', finish);
  // The shares with the border moved by `dx`; null where no column is behind it any more.
  function resized(at: number): number[] | null {
    const { percents, left } = sharesAt(view, at);
    if (left + 1 >= percents.length) return null;
    const pair = percents[left] + percents[left + 1];
    const width = Math.max(minPct, Math.min(pair - minPct, percents[left] + sign * (dx / contentWidth) * 100));
    return percents.map((p, i) => (i === left ? width : i === left + 1 ? pair - width : p));
  }

  // Flag the drag so hover handling pauses and the column gets a dragging class.
  view.dispatch(view.state.tr.setMeta(tableColumnResizeKey, { setDragging: true } as ResizeAction));

  function move(e: MouseEvent): void {
    if (!e.buttons) {
      finish();
      return;
    }
    if (!moved && Math.abs(e.clientX - startX) < DRAG_SLOP) return;
    const at = held.now();
    if (at === null) return;
    held.show();
    if (!tables[0]?.isConnected) tables = drawnTables(view, view.state.doc.resolve(at));
    dx = e.clientX - startX;
    const percents = resized(at);
    if (percents) drawColumns(tables, percents);
    moved = true;
  }

  function finish(): void {
    win.removeEventListener('mouseup', finish);
    win.removeEventListener('mousemove', move);
    const st = tableColumnResizeKey.getState(view.state), at = held.now();
    held.release();
    if (st?.dragging) {
      const percents = moved && at !== null ? resized(at) : null;
      if (percents) commitColumnWidths(view, at!, percents);
      view.dispatch(view.state.tr.setMeta(tableColumnResizeKey, { setDragging: false } as ResizeAction));
      if (!moved) caretAtClick(view, event);
    }
  }

  win.addEventListener('mouseup', finish);
  win.addEventListener('mousemove', move);
  event.preventDefault();
  return true;
}

// A double click on a column's border (the right edge too) fits the column before it to
// its content, as both word processors do; the caret goes into that cell's table first.
function fitOnDoubleClick(editor: Editor, view: EditorView, event: MouseEvent): boolean {
  const state = tableColumnResizeKey.getState(view.state);
  if (event.detail < 2 || !view.editable || !state || state.activeHandle === -1 || state.edge === 'left') return false;
  const $cell = view.state.doc.resolve(state.activeHandle);
  const map = TableMap.get($cell.node(-1));
  const col = map.colCount($cell.pos - $cell.start(-1)) + (($cell.nodeAfter?.attrs.colspan as number) ?? 1) - 1;
  event.preventDefault();
  focusInPlace(view);
  view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(state.activeHandle + 1))));
  editor.commands.fitColumn(col);
  return true;
}

// ─── Decorations: the visible handle at the active column border ─────────────

function handleDecorations(state: EditorState, cell: number, edge: EdgeSide): DecorationSet {
  const decorations: Decoration[] = [];
  const $cell = state.doc.resolve(cell);
  const table = $cell.node(-1);
  if (!table) return DecorationSet.empty;
  const map = TableMap.get(table);
  const start = $cell.start(-1);
  const colspan = ($cell.nodeAfter?.attrs.colspan as number) ?? 1;
  const col = edge === 'left' ? 0 : map.colCount($cell.pos - start) + colspan - 1;
  const dragging = tableColumnResizeKey.getState(state)?.dragging;

  for (let row = 0; row < map.height; row++) {
    const index = col + row * map.width;
    // Skip cells that span across this border (irrelevant at the left edge) or that
    // merge into the row above.
    const spansBorder = edge !== 'left' && col < map.width - 1 && map.map[index] === map.map[index + 1];
    const mergedUp = row > 0 && map.map[index] === map.map[index - map.width];
    if (spansBorder || mergedUp) continue;

    const cellPos = map.map[index];
    const cellNode = table.nodeAt(cellPos);
    if (!cellNode) continue;
    // Widgets sit INSIDE the cell (which is the handle's positioning context).
    const pos = edge === 'left' ? start + cellPos + 1 : start + cellPos + cellNode.nodeSize - 1;
    const cls = edge === 'left' ? 'column-resize-handle left' : 'column-resize-handle';
    if (dragging) {
      decorations.push(
        Decoration.node(start + cellPos, start + cellPos + cellNode.nodeSize, {
          class: 'column-resize-dragging',
        }),
      );
    }
    // Per view: a split pane draws the same handle, and one node cannot be in both.
    decorations.push(Decoration.widget(pos, () => {
      const dom = document.createElement('div');
      dom.className = cls;
      return dom;
    }));
  }
  return DecorationSet.create(state.doc, decorations);
}

// ─── Plugin / extension ──────────────────────────────────────────────────────

// Tables found complete: a table node is immutable, so only one an edit rebuilt is read again.
const weighted = new WeakSet<PMNode>();

// A replace reaching into a table rebuilds the cell it lands in from the type's defaults,
// so that column loses the weight its other rows still carry, while a redo replaying the
// recorded step keeps it. The weight is read back from the column.
function refillColumnWeights(table: PMNode, start: number, tr: Transaction): void {
  const map = TableMap.get(table);
  const known: (number | null)[] = new Array(map.width).fill(null);
  const cells = new Map<number, PMNode>();
  for (const pos of new Set(map.map)) {
    const cell = table.nodeAt(pos);
    if (!cell) continue;
    cells.set(pos, cell);
    const at = map.colCount(pos);
    const cw = cell.attrs.colwidth as number[] | null;
    for (let k = 0; k < ((cell.attrs.colspan as number) ?? 1); k++) known[at + k] ??= cw?.[k] || null;
  }
  for (const [pos, cell] of cells) {
    const at = map.colCount(pos);
    const cw = cell.attrs.colwidth as number[] | null;
    const next = Array.from({ length: (cell.attrs.colspan as number) ?? 1 }, (_, k) => cw?.[k] || known[at + k]);
    if (next.every((w) => w) && next.some((w, k) => w !== cw?.[k])) {
      tr.setNodeMarkup(start + pos, undefined, { ...cell.attrs, colwidth: next });
    }
  }
}

export const TableColumnResize = Extension.create({
  name: 'tableColumnResize',

  // The table's own margins (cm, 0 = flush with the text area), set by the outer-edge
  // drag. Rendered on the wrapper by TableView; the inline style here serves the
  // static HTML paths (generateHTML → PDF export, clipboard round trip).
  addGlobalAttributes() {
    return [
      {
        types: ['table'],
        attributes: {
          marginLeft: {
            default: 0,
            parseHTML: (element: HTMLElement) => marginCm(element.style.marginLeft),
            renderHTML: (attributes: Record<string, unknown>) => tableMarginStyle(attributes),
          },
          marginRight: {
            default: 0,
            parseHTML: (element: HTMLElement) => marginCm(element.style.marginRight),
            renderHTML: () => ({}),
          },
          // 'center'/'right' (ODF table:align, Word's w:jc), null = left at marginLeft. The
          // margins place the table either way; the attr is what the file says it aligns by.
          align: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const a = element.getAttribute('data-align');
              return a === 'center' || a === 'right' ? a : null;
            },
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.align ? { 'data-align': String(attributes.align) } : {},
          },
          // The direction the columns run in where it is not the page's (Word's
          // w:bidiVisual, ODF style:writing-mode on the table); null follows the page.
          dir: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const d = element.getAttribute('dir');
              return d === 'rtl' || d === 'ltr' ? d : null;
            },
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.dir === 'rtl' || attributes.dir === 'ltr' ? { dir: String(attributes.dir) } : {},
          },
          // The space above/below the table (ODF fo:margin-top/-bottom on the table
          // style). Word has no equivalent: DOCX and RTF give it
          // to the paragraphs beside the table (export/tableSpace.ts).
          marginTop: {
            default: 0,
            parseHTML: (element: HTMLElement) => marginCm(element.style.marginTop),
            renderHTML: () => ({}),
          },
          marginBottom: {
            default: 0,
            parseHTML: (element: HTMLElement) => marginCm(element.style.marginBottom),
            renderHTML: () => ({}),
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<ResizeState>({
        key: tableColumnResizeKey,
        state: {
          init: (): ResizeState => ({ activeHandle: -1, edge: 'inner', dragging: false }),
          apply(tr: Transaction, prev: ResizeState): ResizeState {
            const action = tr.getMeta(tableColumnResizeKey) as ResizeAction | undefined;
            if (action && 'setHandle' in action) return { activeHandle: action.setHandle, edge: action.edge, dragging: !!action.dragging };
            if (action && 'setDragging' in action) return { ...prev, dragging: action.setDragging };
            if (prev.activeHandle > -1 && tr.docChanged) {
              let handle = tr.mapping.map(prev.activeHandle, -1);
              if (!pointsAtCell(tr.doc.resolve(handle))) handle = -1;
              return { activeHandle: handle, edge: prev.edge, dragging: prev.dragging };
            }
            return prev;
          },
        },
        props: {
          // Whole-editor cursor while a border is active (matches the handle).
          attributes: (state): Record<string, string> => {
            const s = tableColumnResizeKey.getState(state);
            return s && s.activeHandle > -1 ? { class: 'resize-cursor' } : {};
          },
          handleDOMEvents: {
            mousemove: (view, event) => {
              handleMouseMove(view, event as MouseEvent);
              return false;
            },
            mouseleave: (view) => {
              const s = tableColumnResizeKey.getState(view.state);
              if (s && s.activeHandle > -1 && !s.dragging) {
                view.dispatch(view.state.tr.setMeta(tableColumnResizeKey, { setHandle: -1, edge: 'inner' } as ResizeAction));
              }
              return false;
            },
            mousedown: (view, event) => fitOnDoubleClick(this.editor, view, event as MouseEvent) || handleMouseDown(this.editor, view, event as MouseEvent),
          },
          decorations: (state) => {
            const s = tableColumnResizeKey.getState(state);
            if (s && s.activeHandle > -1) return handleDecorations(state, s.activeHandle, s.edge);
            return null;
          },
        },
      }),
      new Plugin({
        appendTransaction: (trs, _old, state) => {
          // Typing inside a block rebuilds no cell.
          if (trs.every((t) => !t.docChanged || inlineEdit(t))) return null;
          const tr = state.tr;
          state.doc.descendants((node, pos) => {
            if (node.isTextblock) return false;
            if (node.type.name !== 'table') return true;
            if (weighted.has(node)) return false;
            const before = tr.steps.length;
            refillColumnWeights(node, pos + 1, tr);
            if (tr.steps.length === before) weighted.add(node);
            return false;
          });
          return tr.steps.length ? tr : null;
        },
      }),
    ];
  },
});
