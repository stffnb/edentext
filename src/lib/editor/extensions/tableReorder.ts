// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { keepOuterLines } from './tableEdges';
import { Extension, type CommandProps, type Editor } from '@tiptap/core';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { CellSelection, TableMap, cellAround } from '@tiptap/pm/tables';
import { isInTable, selectedRect } from './tableSelection';
import { onTableParts, selectColumns } from './tableParts';
import { moveRefs } from './tableRefs';
import { REBUILDING } from './trackChanges';
import { selectionTableRtl } from './tableView';
import { closeGroup } from '../undo';
import type { RefMoves } from '../../utils/tableFormula';
import { headerRowCount } from '../../utils/headerRows';

// Rows and columns moved past their neighbour, and the table's parts selected whole.
// A move never cuts a merged cell: the selection's own band must have clean edges, and
// the neighbour is the smallest band of whole rows (columns) beside it.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableReorder: {
      /** Move the selected rows past the band above (-1) or below (+1). */
      moveRow: (dir: -1 | 1) => ReturnType;
      /** Move the selected columns past the band on the side the reader sees. */
      moveColumn: (side: 'left' | 'right') => ReturnType;
      selectCell: () => ReturnType;
      selectRow: () => ReturnType;
      selectColumn: () => ReturnType;
      selectTable: () => ReturnType;
    };
  }
}

type Axis = 'row' | 'column';
type Rect = ReturnType<typeof selectedRect>;

// Whether a merged cell crosses the grid line before row (column) `line`.
export function crossed(map: TableMap, axis: Axis, line: number): boolean {
  const n = axis === 'row' ? map.height : map.width;
  if (line <= 0 || line >= n) return false;
  const across = axis === 'row' ? map.width : map.height;
  for (let k = 0; k < across; k++) {
    const at = (i: number) => (axis === 'row' ? map.map[i * map.width + k] : map.map[k * map.width + i]);
    if (at(line - 1) === at(line)) return true;
  }
  return false;
}

const isHeader = (cell: PMNode | null | undefined) => cell?.type.spec.tableRole === 'header_cell';

// The first row (column) is a header that has to stay first: all header cells (a repeated
// first row too); a header column only counts below a header row.
function headerFixed(table: PMNode, map: TableMap, axis: Axis): boolean {
  const cellAt = (r: number, c: number) => table.nodeAt(map.map[r * map.width + c]);
  if (axis === 'row') {
    if (headerRowCount(table.attrs.repeatHeader)) return true;
    for (let c = 0; c < map.width; c++) if (!isHeader(cellAt(0, c))) return false;
    return true;
  }
  if (map.height < 2 || map.width < 2) return false;
  for (let r = 1; r < map.height; r++) if (!isHeader(cellAt(r, 0))) return false;
  return true;
}

// The band [lo, hi) to move and the neighbour band it trades places with, or null.
export function reorderPlan(rect: Rect, axis: Axis, dir: -1 | 1): { lo: number; hi: number; nlo: number; nhi: number } | null {
  const { map, table } = rect;
  const lo = axis === 'row' ? rect.top : rect.left;
  const hi = axis === 'row' ? rect.bottom : rect.right;
  const n = axis === 'row' ? map.height : map.width;
  if (crossed(map, axis, lo) || crossed(map, axis, hi)) return null;
  let nlo = lo, nhi = hi;
  if (dir < 0) {
    if (lo === 0) return null;
    nhi = lo;
    nlo = lo - 1;
    while (crossed(map, axis, nlo)) nlo--;
  } else {
    if (hi === n) return null;
    nlo = hi;
    nhi = hi + 1;
    while (crossed(map, axis, nhi)) nhi++;
  }
  if (Math.min(lo, nlo) === 0 && headerFixed(table, map, axis)) return null;
  return { lo, hi, nlo, nhi };
}

// Where a grid slot of the band or its neighbour lands after the swap.
function shifted(i: number, p: { lo: number; hi: number; nlo: number; nhi: number }): number {
  if (i >= p.lo && i < p.hi) return p.nlo < p.lo ? i - (p.nhi - p.nlo) : i + (p.nhi - p.nlo);
  if (i >= p.nlo && i < p.nhi) return p.nlo < p.lo ? i + (p.hi - p.lo) : i - (p.hi - p.lo);
  return i;
}

// The same for a formula's references.
function bandMoves(map: TableMap, axis: Axis, plan: { lo: number; hi: number; nlo: number; nhi: number }): RefMoves {
  const slots = (n: number, own: Axis) => Array.from({ length: n }, (_, i) => (own === axis ? shifted(i, plan) : i));
  return { rows: slots(map.height, 'row'), cols: slots(map.width, 'column'), moved: (own, i) => own === axis && i >= plan.lo && i < plan.hi };
}

// The selection after the move: each end in the same cell, now at its new grid slot.
export function remapSelection(tr: Transaction, before: EditorState, rect: Rect, slot: (r: number, c: number) => [number, number]) {
  const table = tr.doc.nodeAt(rect.tableStart - 1);
  if (!table) return;
  const map = TableMap.get(table);
  const relocate = (pos: number, cellPos: number) => {
    const { top, left } = rect.map.findCell(cellPos - rect.tableStart);
    const [r, c] = slot(top, left);
    return rect.tableStart + map.map[r * map.width + c] + (pos - cellPos);
  };
  const sel = before.selection;
  if (sel instanceof CellSelection) {
    tr.setSelection(CellSelection.create(tr.doc, relocate(sel.$anchorCell.pos, sel.$anchorCell.pos), relocate(sel.$headCell.pos, sel.$headCell.pos)));
    return;
  }
  const cellBefore = (pos: number) => {
    const $p = before.doc.resolve(pos);
    for (let d = $p.depth; d > 0; d--) {
      const role = $p.node(d).type.spec.tableRole;
      if ((role === 'cell' || role === 'header_cell') && d > 1 && $p.node(d - 2) === rect.table) return $p.before(d);
    }
    return null;
  };
  const a = cellBefore(sel.from), h = cellBefore(sel.to);
  if (a == null) return;
  const from = relocate(sel.from, a);
  const to = h === a ? relocate(sel.to, a) : from;
  tr.setSelection(TextSelection.create(tr.doc, from, to));
}

// Rows are nodes: lift the band out and put it back past its neighbour.
export function moveTableRow(state: EditorState, dir: -1 | 1, dispatch?: (tr: Transaction) => void): boolean {
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  const plan = reorderPlan(rect, 'row', dir);
  if (!plan) return false;
  if (!dispatch) return true;
  const rowPos = (i: number) => {
    let pos = rect.tableStart;
    for (let k = 0; k < i; k++) pos += rect.table.child(k).nodeSize;
    return pos;
  };
  const from = rowPos(plan.lo), to = rowPos(plan.hi);
  const rows = state.doc.slice(from, to).content;
  const tr = state.tr.delete(from, to);
  tr.insert(dir < 0 ? rowPos(plan.nlo) : rowPos(plan.nhi) - (to - from), rows);
  keepOuterLines(tr, rect.table, rect.tableStart - 1, 'row');
  moveRefs(tr, rect.tableStart - 1, rect.table, bandMoves(rect.map, 'row', plan));
  remapSelection(tr, state, rect, (r, c) => [shifted(r, plan), c]);
  closeGroup(tr);
  dispatch(tr.setMeta(REBUILDING, true).scrollIntoView());
  return true;
}

// Columns are no nodes: each row's cells are put back in their new grid order.
export function moveTableColumn(state: EditorState, dir: -1 | 1, dispatch?: (tr: Transaction) => void): boolean {
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  const plan = reorderPlan(rect, 'column', dir);
  if (!plan) return false;
  if (!dispatch) return true;
  const { map, table, tableStart } = rect;
  const tr = state.tr;
  // From the last row up, so the positions of the rows above stay as they were.
  const rowStarts: number[] = [];
  let pos = tableStart;
  table.forEach((row) => { rowStarts.push(pos); pos += row.nodeSize; });
  for (let r = table.childCount - 1; r >= 0; r--) {
    const row = table.child(r);
    const cells: { cell: PMNode; col: number }[] = [];
    row.forEach((cell, offset) => {
      const col = map.findCell(rowStarts[r] + 1 + offset - tableStart).left;
      cells.push({ cell, col: shifted(col, plan) });
    });
    const sorted = [...cells].sort((a, b) => a.col - b.col);
    if (sorted.every((c, i) => c === cells[i])) continue;
    tr.replaceWith(rowStarts[r] + 1, rowStarts[r] + row.nodeSize - 1, Fragment.from(sorted.map((c) => c.cell)));
  }
  keepOuterLines(tr, table, tableStart - 1, 'column');
  moveRefs(tr, tableStart - 1, table, bandMoves(map, 'column', plan));
  remapSelection(tr, state, rect, (r, c) => [r, shifted(c, plan)]);
  closeGroup(tr);
  dispatch(tr.setMeta(REBUILDING, true).scrollIntoView());
  return true;
}

// The cells from (top, left) to (bottom-1, right-1) of the selection's table.
function selectGrid(tr: Transaction, rect: Rect, top: number, left: number, bottom: number, right: number) {
  const { map, tableStart } = rect;
  const at = (r: number, c: number) => tr.doc.resolve(tableStart + map.map[r * map.width + c]);
  tr.setSelection(new CellSelection(at(top, left), at(bottom - 1, right - 1)));
}

function selecting(pick: (rect: Rect) => [number, number, number, number]) {
  return () => ({ state, tr, dispatch }: CommandProps) => {
    if (!isInTable(state)) return false;
    if (dispatch) {
      const rect = selectedRect(state);
      selectGrid(tr, rect, ...pick(rect));
    }
    return true;
  };
}

export const TableReorder = Extension.create({
  name: 'tableReorder',

  addCommands() {
    return {
      moveRow: (dir) => onTableParts(({ state, dispatch }) => moveTableRow(state, dir, dispatch)),
      // A side the reader sees: a right-to-left table's columns run mirrored.
      moveColumn: (side) => onTableParts(({ state, view, dispatch }) => {
        const rtl = !!view && isInTable(state) && selectionTableRtl(view, state.selection.from);
        return moveTableColumn(state, (side === 'left') !== rtl ? -1 : 1, dispatch);
      }),
      selectCell: () => ({ state, tr, dispatch }) => {
        if (!isInTable(state)) return false;
        if (dispatch) {
          const rect = selectedRect(state);
          const cell = state.selection instanceof CellSelection ? state.selection.$headCell.pos : null;
          const { top, left } = cell != null ? rect.map.findCell(cell - rect.tableStart) : rect;
          const pos = rect.tableStart + rect.map.map[top * rect.map.width + left];
          tr.setSelection(CellSelection.create(tr.doc, pos));
        }
        return true;
      },
      selectRow: selecting((r) => [r.top, 0, r.bottom, r.map.width]),
      // Of a table cut in parts in every part.
      selectColumn: () => ({ state, tr, dispatch }) => {
        if (!isInTable(state)) return false;
        if (dispatch) {
          const { map, tableStart, left, right } = selectedRect(state);
          const at = (c: number) => tr.doc.resolve(tableStart + map.map[c]);
          selectColumns(tr, at(left), at(right - 1));
        }
        return true;
      },
      // The table as a node, as its move handle selects it: every table command reads it as all its cells.
      selectTable: () => ({ state, tr, dispatch }) => {
        if (!isInTable(state)) return false;
        if (dispatch) tr.setSelection(NodeSelection.create(tr.doc, selectedRect(state).tableStart - 1));
        return true;
      },
    };
  },
});

/** Ctrl/Cmd+A in a table, as LibreOffice steps it: the cell's text, then the table, then
 *  the document (false: the key's own select-all). An empty cell goes to the table at once. */
export function selectAllStep(editor: Editor): boolean {
  const { state } = editor;
  const sel = state.selection;
  if (sel instanceof NodeSelection) return false;
  if (sel instanceof CellSelection) return editor.commands.selectTable();
  const $cell = cellAround(sel.$from);
  if (!$cell || cellAround(sel.$to)?.pos !== $cell.pos) return false;
  const cell = $cell.nodeAfter!;
  const whole = TextSelection.between(state.doc.resolve($cell.pos + 1), state.doc.resolve($cell.pos + cell.nodeSize - 1));
  if (!cell.textContent || (sel.from <= whole.from && sel.to >= whole.to)) return editor.commands.selectTable();
  editor.view.dispatch(state.tr.setSelection(whole));
  return true;
}
