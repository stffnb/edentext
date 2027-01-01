// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/core';
import { HeldNode } from '../held';
import { tellGone } from '../../collab/gone.svelte';
import { focusInPlace, onInnerScroll, placeOver } from './overlay';
import { pageGapIn, rowOnPaper, whenPaged } from './pageBreaks';
import { holdPaper } from './scrollAnchor';
import { onWholeTable } from './tableParts';
import { selectedTable, tableOf } from './tableMove';
import { PX_PER_CM } from '../../storage/pageMargins';
import { pageTableWidth } from './webColumn';
import { t } from '../../i18n/i18n.svelte';

// The scale handle at a table's bottom end corner, as Word draws it: a drag scales the
// table's width (its margins, the columns keeping their shares) and every row with a set
// height by the same factor; a row of automatic height stays automatic. Shift keeps the
// proportions. One transaction, so one undo step. Not on a table nested in a cell.

export const tableScaleKey = new PluginKey('tableScale');

const MIN_WIDTH_CM = 1;
const MIN_ROW_PX = 16; // as tableRowResize.ts's drag
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Scales the table at `pos` (rendered `widthCm` wide) by `fx` across and `fy` down: the
 *  edge across from the handle stays, a centred table grows both ways. No room is taken
 *  past the text column, past a margin the table already hangs into. */
export function scaleTable(tr: Transaction, pos: number, widthCm: number, fx: number, fy: number, rtl: boolean): Transaction {
  const table = tr.doc.nodeAt(pos);
  if (table?.type.name !== 'table' || !(widthCm > 0)) return tr;
  const ml = Number(table.attrs.marginLeft) || 0, mr = Number(table.attrs.marginRight) || 0;
  const roomL = ml - Math.min(0, ml), roomR = mr - Math.min(0, mr);
  const centred = table.attrs.align === 'center';
  const room = centred ? 2 * Math.min(roomL, roomR) : rtl ? roomL : roomR;
  const width = Math.max(Math.min(MIN_WIDTH_CM, widthCm), Math.min(widthCm + room, widthCm * fx));
  const grow = width - widthCm;
  const attrs = centred ? { marginLeft: round3(ml - grow / 2), marginRight: round3(mr - grow / 2) }
    : rtl ? { marginLeft: round3(ml - grow) } : { marginRight: round3(mr - grow) };
  // A width dragged out is a fixed one (tableAutofit.ts).
  if (Math.abs(grow) > 0.001) tr.setNodeMarkup(pos, undefined, { ...table.attrs, ...attrs, autofit: null });
  if (Math.abs(fy - 1) > 0.001) {
    table.forEach((row: PMNode, offset: number) => {
      const h = Number(row.attrs.rowHeight) || 0;
      if (!h) return;
      const next = Math.max(MIN_ROW_PX, Math.round(h * fy * 100) / 100);
      tr.setNodeMarkup(pos + 1 + offset, undefined, { ...row.attrs, rowHeight: next });
    });
  }
  return tr;
}

// A table inside a cell has none: its width belongs to the cell.
function nested(view: EditorView, pos: number): boolean {
  const $pos = view.state.doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'tableCell' || $pos.node(d).type.name === 'tableHeader') return true;
  return false;
}

export function tableScalePlugin(editor: Editor): Plugin {
  return new Plugin({
    key: tableScaleKey,
    view(view) {
      const handle = document.createElement('div');
      handle.className = 'table-scale-handle';
      const outline = document.createElement('div');
      outline.className = 'table-scale-outline';
      let hovered: number | null = null;
      let shown: number | null = null;
      let drag: { table: HeldNode; box: DOMRect; widthCm: number; k: number; rtl: boolean; paper: number; x: number; y: number; fx: number; fy: number } | null = null;

      const tableEl = (pos: number) => (view.nodeDOM(pos) as HTMLElement | null)?.querySelector<HTMLElement>(':scope > table') ?? null;
      const place = () => {
        if (drag) return;
        const at = view.editable ? hovered ?? selectedTable(view) : null;
        shown = at != null && !nested(view, at) ? at : null;
        const table = shown == null ? null : tableEl(shown);
        const box = table?.getBoundingClientRect();
        if (!table || !box?.height) { handle.remove(); return; }
        const rtl = getComputedStyle(table).direction === 'rtl';
        if (!placeOver(view, handle, { left: rtl ? box.left : box.right, top: box.bottom, bottom: box.bottom })) { handle.remove(); return; }
        handle.classList.toggle('rtl', rtl);
        handle.style.height = '';
        handle.title = t().table.scaleHandle;
      };
      const hover = (e: MouseEvent) => {
        const at = tableOf(view, e.target as Element);
        if (at !== hovered) { hovered = at; place(); }
      };
      const leave = (e: MouseEvent) => {
        const to = e.relatedTarget as Node | null;
        if (drag || (to && (handle.contains(to) || view.dom.contains(to)))) return;
        if (hovered != null) { hovered = null; place(); }
      };
      const down = (e: PointerEvent) => {
        if (e.button !== 0 || shown == null) return;
        const table = tableEl(shown);
        if (!table) return;
        e.preventDefault();
        e.stopPropagation();
        focusInPlace(view);
        handle.setPointerCapture(e.pointerId);
        const box = table.getBoundingClientRect();
        // The zoom scales the page: its factor turns screen px back into layout px.
        const k = table.offsetWidth ? box.width / table.offsetWidth : 1;
        const widthCm = pageTableWidth(table) / PX_PER_CM;
        const node = view.state.doc.nodeAt(shown)!;
        // Its rows' height without what lies between pages: that is what the drag scales.
        let paper = 0;
        node.forEach((row, offset) => {
          const el = view.nodeDOM(shown! + 1 + offset);
          if (el instanceof HTMLElement) paper += rowOnPaper(view, el, row, node, el.offsetHeight);
        });
        drag = { table: new HeldNode(editor, shown, (theirs) => { end(e.pointerId); if (theirs) tellGone(); }), box, widthCm, k, rtl: getComputedStyle(table).direction === 'rtl', paper: paper || table.offsetHeight, x: e.clientX, y: e.clientY, fx: 1, fy: 1 };
        move(e);
      };
      const move = (e: PointerEvent) => {
        if (!drag) return;
        const { box, rtl, k, paper } = drag, table = drag.table.pos === null ? null : tableEl(drag.table.pos);
        const dx = (e.clientX - drag.x) * (rtl ? -1 : 1);
        drag.fx = Math.max(0.05, (box.width + dx) / box.width);
        let h = Math.max(0.05 * box.height, box.height + e.clientY - drag.y);
        const crossed = table ? pageGapIn(view, table, h / k) - pageGapIn(view, table, box.height / k) : 0;
        drag.fy = Math.max(0.05, 1 + ((h - box.height) / k - crossed) / paper);
        if (e.shiftKey) {
          drag.fx = drag.fy = Math.max(drag.fx, drag.fy);
          h = Math.max(0, box.height + (drag.fy - 1) * paper * k);
        }
        const w = box.width * drag.fx;
        const left = rtl ? box.right - w : box.left;
        placeOver(view, outline, { left, right: left + w, top: box.top, bottom: box.top + h });
      };
      const end = (pointer: number) => {
        drag?.table.release();
        drag = null;
        outline.remove();
        if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      };
      const up = (e: PointerEvent) => {
        if (!drag) return;
        const { widthCm, fx, fy, rtl, box, k } = drag, pos = drag.table.pos;
        end(e.pointerId);
        if (pos !== null && e.type === 'pointerup' && (Math.abs(fx - 1) > 0.001 || Math.abs(fy - 1) > 0.001)) {
          const { tr } = view.state;
          // Web view shows the table in another width than the page's: the drag's px count.
          const across = 1 + ((fx - 1) * box.width) / k / PX_PER_CM / widthCm;
          onWholeTable(tr, pos, (whole) => { scaleTable(whole.tr, whole.pos, widthCm, across, fy, rtl); });
          // The corner stays where it was released, the page with it.
          const free = holdPaper(view.dom);
          if (tr.docChanged) view.dispatch(tr);
          whenPaged(view, free);
        }
        place();
      };
      view.dom.addEventListener('mousemove', hover);
      view.dom.addEventListener('mouseleave', leave);
      handle.addEventListener('mouseleave', leave);
      handle.addEventListener('pointerdown', down);
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
      const stop = onInnerScroll(view, place);
      return {
        update(_view, prev) {
          if (hovered != null && !view.state.doc.eq(prev.doc)) hovered = null;
          place();
        },
        destroy() {
          stop();
          drag?.table.release();
          view.dom.removeEventListener('mousemove', hover);
          view.dom.removeEventListener('mouseleave', leave);
          handle.remove();
          outline.remove();
        },
      };
    },
  });
}
