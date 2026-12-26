// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { ResolvedPos } from '@tiptap/pm/model';
import { CellSelection, cellAround } from '@tiptap/pm/tables';
import { cellOfDOM } from './tableColumnResize';
import { selectColumns, wholeColumns } from './tableParts';

// The thin strips outside a table where both word processors' pointer turns into an
// arrow at the table: beside a row's start border a click selects the row, above the top
// border the column; a drag along the strip takes more. Outside the cells, so the
// border drags (which start inside them) and the move handle (above the corner) keep theirs.

export const tableSelectZoneKey = new PluginKey('tableSelectZone');

const ROW_ZONE = 10; // px beside the row's start border
const COL_ZONE = 6; // px above the top border, fewer zoomed out: a paragraph above the table lies there too

type Zone = { axis: 'row' | 'column'; $cell: ResolvedPos; rtl: boolean; box: DOMRect };

// The cell a strip under the pointer points at, if it lies in one of this view's tables' strips.
// A press on a table is never in its own strip: the coordinates are whole px, borders are not.
function zoneAt(view: EditorView, e: MouseEvent): Zone | null {
  const x = e.clientX, y = e.clientY;
  const over = (e.target as Element | null)?.closest?.('table');
  const probe = (px: number, py: number) => {
    const cell = view.root.elementFromPoint?.(px, py)?.closest('td, th') as HTMLElement | null;
    const table = cell?.closest('table');
    return cell && table && table !== over && view.dom.contains(table) ? { cell, box: table.getBoundingClientRect(), rtl: getComputedStyle(table).direction === 'rtl' } : null;
  };
  for (const dir of [1, -1]) {
    const hit = probe(x + dir * ROW_ZONE, y);
    if (!hit || (dir < 0) !== hit.rtl) continue;
    const gap = dir > 0 ? hit.box.left - x : x - hit.box.right;
    if (gap > 0 && gap <= ROW_ZONE) {
      const $cell = cellOfDOM(view, hit.cell);
      if ($cell) return { axis: 'row', $cell, rtl: hit.rtl, box: hit.box };
    }
  }
  const zone = COL_ZONE * Math.min(1, view.dom.getBoundingClientRect().width / view.dom.offsetWidth || 1);
  const hit = probe(x, y + zone);
  const gap = hit ? hit.box.top - y : 0;
  if (hit && gap > 0 && gap <= zone) {
    const $cell = cellOfDOM(view, hit.cell);
    if ($cell) return { axis: 'column', $cell, rtl: hit.rtl, box: hit.box };
  }
  return null;
}

const onHandle = (e: MouseEvent) => !!(e.target as Element | null)?.closest?.('.table-move-handle');

function select(view: EditorView, anchor: ResolvedPos, head: ResolvedPos, axis: Zone['axis']) {
  if (anchor.node(-1) !== head.node(-1)) return;
  const { tr, selection } = view.state;
  if (axis === 'row') tr.setSelection(CellSelection.rowSelection(anchor, head));
  else selectColumns(tr, anchor, head);
  if (!selection.eq(tr.selection) || (axis === 'column') !== wholeColumns(view.state)) view.dispatch(tr);
}

export function tableSelectZonePlugin(): Plugin {
  return new Plugin({
    key: tableSelectZoneKey,
    view(view) {
      const doc = view.dom.ownerDocument;
      const root = doc.documentElement;
      let shown: string | null = null;
      const show = (cls: string | null) => {
        if (cls === shown) return;
        if (shown) root.classList.remove(shown);
        if (cls) root.classList.add(cls);
        shown = cls;
      };
      let drag: Zone | null = null;
      const onMove = (e: MouseEvent) => {
        if (drag && drag.$cell.doc !== view.state.doc) drag = null;
        if (drag) {
          // Along the strip or over the table, the row (column) under the pointer.
          const { box } = drag, clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo + 2), hi - 2);
          const at = view.posAtCoords({ left: clamp(e.clientX, box.left, box.right), top: clamp(e.clientY, box.top, box.bottom) });
          const $head = at && cellAround(view.state.doc.resolve(at.pos));
          if ($head) select(view, drag.$cell, $head, drag.axis);
          return;
        }
        const zone = e.buttons || !view.editable || onHandle(e) ? null : zoneAt(view, e);
        show(zone ? (zone.axis === 'column' ? 'table-select-column' : zone.rtl ? 'table-select-row-rtl' : 'table-select-row') : null);
      };
      const onDown = (e: MouseEvent) => {
        // Alt/Option+drag is the block selection (blockSelect.ts), wherever it starts.
        if (e.button !== 0 || e.altKey || !view.editable || onHandle(e)) return;
        const zone = zoneAt(view, e);
        if (!zone) return;
        e.preventDefault();
        e.stopPropagation();
        view.focus();
        const $anchor = e.shiftKey && view.state.selection instanceof CellSelection ? view.state.selection.$anchorCell : zone.$cell;
        drag = { ...zone, $cell: $anchor };
        select(view, $anchor, zone.$cell, zone.axis);
        const up = () => { drag = null; doc.removeEventListener('mouseup', up, true); };
        doc.addEventListener('mouseup', up, true);
      };
      doc.addEventListener('mousemove', onMove, { passive: true });
      doc.addEventListener('mousedown', onDown, true);
      return {
        destroy() {
          doc.removeEventListener('mousemove', onMove);
          doc.removeEventListener('mousedown', onDown, true);
          show(null);
        },
      };
    },
  });
}
