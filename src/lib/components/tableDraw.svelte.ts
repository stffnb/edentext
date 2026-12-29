// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Draw Table and the Eraser (Insert ▸ Table), Word's pencil pair. The pencil drags a
// rectangle on the page into a one-cell table of that size, and a line drawn inside a
// table splits the cell under it there; the eraser merges the two cells either side of
// the line clicked. The mode stays on until Esc, a click off the page or the button again.

import { backLayer } from '../utils/backButton.svelte';
import type { Editor } from '@tiptap/core';
import { CellSelection } from '@tiptap/pm/tables';
import { TextSelection } from '@tiptap/pm/state';
import { t } from '../i18n/i18n.svelte';
import { selectedRect } from '../editor/extensions/tableSelection';
import { columnPercents, columnWeightsFromRow } from '../editor/extensions/tableView';
import { setColumnWeights } from '../editor/extensions/tableColumnResize';

export type TableDrawMode = 'pencil' | 'eraser';

const PX_PER_CM = 96 / 2.54;
const MIN_DRAG_PX = 8;
// How near a cell's edge a click must land for the eraser to take that line.
const EDGE_PX = 6;
// How far past that line the cell on its other side is looked up: less than a row zoomed out.
const OVER_PX = 2;

let mode = $state<TableDrawMode | null>(null);
let stop: (() => void) | null = null;

/** The pointer mode on, if any (for the buttons' pressed state). */
export const tableDrawMode = (): TableDrawMode | null => mode;

/** Turns `next` on, or off where it is on already. */
export function toggleTableDraw(editor: Editor, next: TableDrawMode): void {
  const was = mode;
  stop?.();
  if (was !== next) start(editor, next);
}

const cellAt = (editor: Editor, x: number, y: number): HTMLElement | null => {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('td, th') ?? null;
  return el && editor.view.dom.contains(el) ? el : null;
};

// The position of the cell node a cell element draws.
function cellPos(editor: Editor, el: HTMLElement): number | null {
  const inside = editor.state.doc.resolve(editor.view.posAtDOM(el, 0));
  for (let d = inside.depth; d > 0; d--) {
    if (['tableCell', 'tableHeader'].includes(inside.node(d).type.name)) return inside.before(d);
  }
  return null;
}

function start(editor: Editor, kind: TableDrawMode): void {
  const doc = document;
  const band = doc.createElement('div');
  band.className = kind === 'pencil' ? 'shape-draw-band' : 'shape-draw-band table-draw-line';
  const hint = doc.createElement('div');
  hint.className = 'shape-draw-hint';
  hint.textContent = kind === 'pencil' ? t().table.drawTableHint : t().table.eraserHint;
  doc.body.append(hint);
  doc.documentElement.classList.add(kind === 'pencil' ? 'table-drawing' : 'table-erasing');
  let from: { x: number; y: number; cell: HTMLElement | null } | null = null;

  const shape = (e: MouseEvent) => {
    const dx = e.clientX - from!.x, dy = e.clientY - from!.y;
    // Inside a table the pencil draws a straight line, across or down.
    if (from!.cell) return Math.abs(dx) >= Math.abs(dy)
      ? { left: Math.min(from!.x, e.clientX), top: from!.y, w: Math.abs(dx), h: 0 }
      : { left: from!.x, top: Math.min(from!.y, e.clientY), w: 0, h: Math.abs(dy) };
    return { left: Math.min(from!.x, e.clientX), top: Math.min(from!.y, e.clientY), w: Math.abs(dx), h: Math.abs(dy) };
  };
  const down = (e: MouseEvent) => {
    if (e.button !== 0) return;
    const paper = (e.target as Element | null)?.closest?.('.paper');
    if (!paper || !paper.contains(editor.view.dom)) { finish(); return; }
    e.preventDefault();
    e.stopPropagation();
    const cell = cellAt(editor, e.clientX, e.clientY);
    if (kind === 'eraser') { if (cell) erase(editor, cell, e.clientX, e.clientY); return; }
    from = { x: e.clientX, y: e.clientY, cell };
    doc.body.append(band);
    move(e);
  };
  const move = (e: MouseEvent) => {
    if (!from) return;
    const r = shape(e);
    Object.assign(band.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${Math.max(1, r.w)}px`, height: `${Math.max(1, r.h)}px` });
  };
  const up = (e: MouseEvent) => {
    if (!from) return;
    e.preventDefault();
    e.stopPropagation();
    const r = shape(e), start = from;
    from = null;
    band.remove();
    if (start.cell) splitAlong(editor, start.cell, r);
    else if (r.w >= MIN_DRAG_PX && r.h >= MIN_DRAG_PX) drawTable(editor, r);
  };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); } };
  const finish = () => {
    closed();
    window.removeEventListener('mousedown', down, true);
    window.removeEventListener('mousemove', move, true);
    window.removeEventListener('mouseup', up, true);
    window.removeEventListener('keydown', key, true);
    band.remove();
    hint.remove();
    doc.documentElement.classList.remove('table-drawing', 'table-erasing');
    stop = null;
    mode = null;
  };
  const closed = backLayer(finish);
  // Armed after the click that started it, which is still on its way up.
  setTimeout(() => {
    if (stop !== finish) return;
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mousemove', move, true);
    window.addEventListener('mouseup', up, true);
  });
  window.addEventListener('keydown', key, true);
  stop = finish;
  mode = kind;
}

const zoomOf = (editor: Editor) => {
  const dom = editor.view.dom as HTMLElement;
  return dom.getBoundingClientRect().width / (dom.offsetWidth || 1) || 1;
};

// A one-cell table at the paragraph under the rectangle's corner, as wide and tall as it
// and indented to where it starts (Word draws the outer box first).
function drawTable(editor: Editor, r: { left: number; top: number; w: number; h: number }): void {
  const hit = editor.view.posAtCoords({ left: r.left, top: r.top });
  if (!hit) return;
  if (!editor.chain().focus().setTextSelection(hit.pos).insertTable({ rows: 1, cols: 1, withHeaderRow: false }).run()) return;
  const zoom = zoomOf(editor);
  const cm = (px: number) => Math.round((px / zoom / PX_PER_CM) * 100) / 100;
  const { tableStart } = selectedRect(editor.state);
  const wrapper = editor.view.nodeDOM(tableStart - 1);
  const left = wrapper instanceof HTMLElement ? wrapper.getBoundingClientRect().left : r.left;
  editor.commands.setTableWidth(cm(r.w));
  if (r.left - left > 1) editor.commands.setTableIndent(cm(r.left - left));
  editor.commands.setRowHeight(cm(r.h));
}

// A line drawn in a cell splits it in two there: a line across into two rows, one down
// into two columns, the new column line put where the line was drawn.
function splitAlong(editor: Editor, el: HTMLElement, r: { left: number; top: number; w: number; h: number }): void {
  const across = r.w > 0;
  if ((across ? r.w : r.h) < MIN_DRAG_PX) return;
  const pos = cellPos(editor, el);
  if (pos == null) return;
  const box = el.getBoundingClientRect();
  const colspan = Number(editor.state.doc.nodeAt(pos)?.attrs.colspan) || 1;
  editor.chain().focus().setTextSelection(pos + 2).run();
  const col = selectedRect(editor.state).left;
  if (!editor.commands.splitCellInto(across ? 1 : 2, across ? 2 : 1) || across || colspan !== 1 || !(box.width > 0)) return;
  const share = Math.min(0.95, Math.max(0.05, (r.left - box.left) / box.width));
  const { view } = editor;
  const { table, tableStart } = selectedRect(view.state);
  const p = columnPercents(columnWeightsFromRow(table.firstChild));
  if (p.length < col + 2) return;
  const total = p[col] + p[col + 1];
  p[col] = total * share;
  p[col + 1] = total - p[col];
  const tr = view.state.tr;
  setColumnWeights(tr, table, tableStart, p);
  view.dispatch(tr);
}

// The eraser takes the cell line nearest the click: the cells either side merge, where
// they make a rectangle (merging an L shape is refused, as in both word processors).
function erase(editor: Editor, el: HTMLElement, x: number, y: number): void {
  const b = el.getBoundingClientRect();
  const edges = [
    { d: x - b.left, dx: -1, dy: 0 }, { d: b.right - x, dx: 1, dy: 0 },
    { d: y - b.top, dx: 0, dy: -1 }, { d: b.bottom - y, dx: 0, dy: 1 },
  ].sort((a, c) => a.d - c.d);
  const edge = edges[0];
  if (edge.d > EDGE_PX) return;
  const other = cellAt(editor, x + edge.dx * (edge.d + OVER_PX), y + edge.dy * (edge.d + OVER_PX));
  if (!other || other === el || other.closest('table') !== el.closest('table')) return;
  const a = cellPos(editor, el), c = cellPos(editor, other);
  if (a == null || c == null) return;
  const { state, view } = editor;
  view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, a, c)));
  if (!editor.commands.mergeCells()) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(a + 1))));
}
