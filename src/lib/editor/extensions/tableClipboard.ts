// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';
import { Mapping, StepMap } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { CellSelection, TableMap, __pastedCells, cellAround, handlePaste, isInTable, selectionCell, type Rect } from '@tiptap/pm/tables';
import { PASTED_CELLS, selectedRect, selectedTableNode } from './tableSelection';
import { partsAt, wholeColumns, wholeState, wholeTable } from './tableParts';
import { crossed } from './tableReorder';
import { resetOuterLines } from './tableEdges';
import { withoutEmptyRows } from './tableSplit';

// Whole rows and columns on the clipboard, as both word processors treat them: Cut takes
// them out of the table, and rows pasted at a caret go in above its row. A cell range
// keeps prosemirror-tables' own handling: Cut empties it, a paste overwrites it.

export const tableClipboardKey = new PluginKey('tableClipboard');

type CutPart = 'row' | 'column' | 'table';

/** Whether cells of a table cut in parts are selected, or a part of one as a node. */
export function inCutTable(state: EditorState): boolean {
  const { selection: sel } = state;
  const pos = selectedTableNode(sel) ?? (sel instanceof CellSelection ? sel.$anchorCell.before(-1) : null);
  return pos != null && !!partsAt(state.doc, pos);
}

/** What a Cut takes out whole: the selected rows, columns or table; null where only the
 *  cells empty (a cell range, or a merged cell crossing the selection's edge). */
export function cutPart(state: EditorState): CutPart | null {
  const sel = state.selection;
  if (selectedTableNode(sel) != null && inCutTable(state)) return 'table';
  if (!(sel instanceof CellSelection)) return null;
  const rows = sel.isRowSelection(), cols = sel.isColSelection();
  // All the cells of one part of a cut table are only some of its rows.
  if (rows && cols) return inCutTable(state) && !wholeColumns(state) ? 'row' : 'table';
  if (!rows && !cols) return null;
  const rect = selectedRect(state);
  const axis = rows ? 'row' : 'column';
  const [lo, hi] = rows ? [rect.top, rect.bottom] : [rect.left, rect.right];
  return crossed(rect.map, axis, lo) || crossed(rect.map, axis, hi) ? null : axis;
}

// The pasted rows when the slice is nothing but whole rows (or one whole table).
function pastedRows(slice: Slice): Fragment | null {
  let { content } = slice;
  const first = content.firstChild;
  if (content.childCount === 1 && first?.type.spec.tableRole === 'table') content = first.content;
  else if (slice.openStart > 1 || slice.openEnd > 1) return null;
  let rows = content.childCount > 0;
  content.forEach((n) => { if (n.type.spec.tableRole !== 'row') rows = false; });
  return rows ? Fragment.from(withoutEmptyRows(content.content)) : null;
}

function cut(editor: Editor, view: EditorView, event: ClipboardEvent): boolean {
  const part = view.editable ? cutPart(view.state) : null;
  const data = event.clipboardData;
  if (!part || !data) return false;
  const { dom, text } = view.serializeForClipboard(view.state.selection.content());
  event.preventDefault();
  data.clearData();
  data.setData('text/html', dom.innerHTML);
  data.setData('text/plain', text);
  const chain = editor.chain().command(({ tr }) => { tr.setMeta('uiEvent', 'cut'); return true; });
  (part === 'row' ? chain.deleteRow() : part === 'column' ? chain.deleteColumn() : chain.deleteTable()).scrollIntoView().run();
  return true;
}

// The frame stays around the table: pasted cells bring the lines of the place they came from.
function keepFrame(tr: Transaction, was: PMNode, pos: number): Transaction {
  const table = tr.doc.nodeAt(pos), sel = tr.selection;
  if (table?.type !== was.type || !(sel instanceof CellSelection)) return tr;
  const map = TableMap.get(table), old = TableMap.get(was), start = pos + 1;
  const put = map.rectBetween(sel.$anchorCell.pos - start, sel.$headCell.pos - start);
  const grown = map.width > old.width || map.height > old.height;
  // A merged cell the paste split left parts within the table.
  const split = (at: Rect) => {
    const was = old.findCell(old.map[at.top * old.width + at.left]);
    return was.bottom - was.top !== at.bottom - at.top || was.right - was.left !== at.right - at.left;
  };
  for (const axis of ['row', 'column'] as const) {
    resetOuterLines(tr, was, pos, axis, (at) => grown || split(at) || (at.top < put.bottom && at.bottom > put.top && at.left < put.right && at.right > put.left));
  }
  return tr;
}

// Rows pasted at a caret in a table as wide as they are go in above the caret's row. With
// a merged cell crossing that line the paste is refused: rows put there would split it.
function paste(view: EditorView, slice: Slice): boolean {
  const { state } = view;
  const sel = state.selection;
  if (sel instanceof CellSelection || sel instanceof NodeSelection) return false;
  const rows = pastedRows(slice);
  const $cell = rows && cellAround(sel.$from);
  if (!rows || !$cell || cellAround(sel.$to)?.pos !== $cell.pos) return false;
  const table = $cell.node(-1), tableStart = $cell.start(-1);
  const map = TableMap.get(table);
  const pasted = TableMap.get(table.type.create(table.attrs, rows));
  if (pasted.width !== map.width || pasted.problems) return false;
  const row = map.findCell($cell.pos - tableStart).top;
  if (crossed(map, 'row', row)) return true;
  let pos = tableStart;
  for (let r = 0; r < row; r++) pos += table.child(r).nodeSize;
  const tr = state.tr.insert(pos, rows), end = row + rows.childCount;
  resetOuterLines(tr, table, tableStart - 1, 'row', (at) => (at.top >= row && at.top < end) || at.top === end);
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
  return true;
}

// A merged cell copied alone, or one reaching below its table's rows, brings rows without a cell
// of their own. Where the table has none for them either, the cell goes in without those rows.
function fitCells(slice: Slice, table: PMNode, at: Rect | null, caret: number): Slice {
  const cells = __pastedCells(slice);
  if (!cells?.rows.some((row) => !row.childCount)) return slice;
  const map = TableMap.get(table), { top, left } = at ?? map.findCell(caret);
  const right = at?.right ?? left + cells.width, bottom = at?.bottom ?? top + cells.height;
  const bare = (r: number) => !cells.rows[(r - top) % cells.height].childCount
    && (r < map.height ? !map.map.slice(r * map.width, (r + 1) * map.width).some((pos, c) => (c < left || c >= right) && map.findCell(pos).top === r) : !left && right >= map.width);
  for (let r = top; r < bottom; r++) {
    if (bare(r)) return new Slice(Fragment.from(withoutEmptyRows(cells.rows.map((row) => table.type.schema.nodes.tableRow.create(null, row)))), 0, 0);
  }
  return slice;
}

// prosemirror-tables puts the cells it splits off a row-spanning one at a place counted from
// the table, not the document (isolateHorizontal): there a paste of cells runs on the table alone.
function pasteCells(view: EditorView, event: ClipboardEvent, slice: Slice): boolean {
  const { state } = view, sel = state.selection;
  if (!isInTable(state) || sel instanceof NodeSelection) return false;
  const $cell = selectionCell(state), start = $cell.start(-1), doc = $cell.node(-1);
  slice = fitCells(slice, doc, sel instanceof CellSelection ? selectedRect(state) : null, $cell.pos - start);
  if (!TableMap.get(doc).map.some((pos) => doc.nodeAt(pos)!.attrs.rowspan > 1)) {
    const paste = (tr: Transaction) => view.dispatch(keepFrame(tr, doc, start - 1).setMeta(PASTED_CELLS, true));
    return handlePaste({ state, dispatch: paste } as EditorView, event, slice);
  }
  const own = (pos: number) => pos - start;
  const selection = sel instanceof CellSelection ? CellSelection.create(doc, own(sel.$anchorCell.pos), own(sel.$headCell.pos)) : TextSelection.create(doc, own(sel.from), own(sel.to));
  let edit: Transaction | undefined;
  handlePaste({ state: EditorState.create({ doc, selection }), dispatch: (tr: Transaction) => { edit = tr; } } as EditorView, event, slice);
  if (!edit) return false;
  const tr = state.tr, shift = new Mapping([StepMap.offset(start)]), cells = edit.selection as CellSelection;
  for (const step of edit.steps) tr.step(step.map(shift)!);
  tr.setSelection(CellSelection.create(tr.doc, start + cells.$anchorCell.pos, start + cells.$headCell.pos));
  view.dispatch(keepFrame(tr, doc, start - 1).setMeta(PASTED_CELLS, true));
  return true;
}

// A paste over selected cells. Cells take their place (prosemirror-tables' own paste); anything
// else goes into each of them as into an empty paragraph, a list with its first item's bullet,
// and the cell keeps its shading, borders and width.
function pasteOverCells(view: EditorView, event: ClipboardEvent, slice: Slice): boolean {
  const { state } = view, sel = state.selection;
  if (!(sel instanceof CellSelection)) return false;
  if (__pastedCells(slice)) return pasteCells(view, event, slice);
  const empty = state.schema.nodes.tableCell.createAndFill()!;
  const fit = EditorState.create({ doc: empty, selection: TextSelection.create(empty, 1) }).tr;
  // Whole blocks stand in the cell as they are, with no empty paragraph above a table.
  const { content } = (slice.openStart && !slice.content.firstChild!.type.spec.tableRole ? fit.replaceSelection(slice) : fit.replace(0, empty.content.size, slice)).doc;
  const { tr } = state;
  sel.forEachCell((cell, pos) => {
    const at = tr.mapping.map(pos);
    tr.replaceWith(at + 1, at + cell.nodeSize - 1, content);
    if (cell.attrs.formula) tr.setNodeAttribute(at, 'formula', null);
  });
  view.dispatch(tr.setMeta(PASTED_CELLS, true));
  return true;
}

export function tableClipboardPlugin(editor: Editor): Plugin {
  return new Plugin({
    key: tableClipboardKey,
    props: {
      handlePaste: (view, event, slice) => paste(view, slice) || pasteOverCells(view, event, slice) || pasteCells(view, event, slice),
      transformCopied: (slice, view) => {
        if (wholeColumns(view.state)) return wholeState(view.state).selection.content();
        const node = selectedTableNode(view.state.selection);
        const parts = node == null ? undefined : partsAt(view.state.doc, node);
        return parts ? new Slice(Fragment.from(wholeTable(parts)), 0, 0) : slice;
      },
      handleDOMEvents: { cut: (view, event) => cut(editor, view, event) },
    },
  });
}
