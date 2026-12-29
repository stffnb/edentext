// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { cellAround } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import { onInnerScroll, placeOver } from './overlay';

// A cell's borders are too thin for a finger and a drag inside a table scrolls, so where touch
// is the main pointer the caret's column and row get a grip each outside the table: one above
// its end border, one before its lower one. `touchDrag.ts` turns a drag on it into the
// border's own (tableColumnResize.ts, tableRowResize.ts).

export const GRIP = '.table-touch-grip';

const cells = new WeakMap<Element, { cell: HTMLElement; rtl: boolean }>();

/** Where the mouse would take the border a grip stands for. */
export function gripTarget(grip: Element): { el: Element; at: { x: number; y: number } } | null {
  const of = cells.get(grip);
  if (!of?.cell.isConnected) return null;
  const r = of.cell.getBoundingClientRect();
  return { el: of.cell, at: grip.classList.contains('row') ? { x: (r.left + r.right) / 2, y: r.bottom - 1 } : { x: of.rtl ? r.left + 1 : r.right - 1, y: (r.top + r.bottom) / 2 } };
}

function gripsView(view: EditorView) {
  const [column, row] = ['column', 'row'].map((kind) => {
    const el = document.createElement('div');
    el.className = `table-touch-grip ${kind}`;
    el.setAttribute('aria-hidden', 'true');
    return el;
  });
  if (typeof matchMedia !== 'function') return {};
  const coarse = matchMedia('(pointer: coarse)');
  const place = () => {
    const $cell = coarse.matches && view.editable ? cellAround(view.state.selection.$head) : null;
    const cell = $cell && view.nodeDOM($cell.pos);
    const table = cell instanceof HTMLElement ? cell.closest('table') : null;
    if (!(cell instanceof HTMLElement) || !table) { column.remove(); row.remove(); return; }
    const rtl = getComputedStyle(table).direction === 'rtl';
    const c = cell.getBoundingClientRect(), t = table.getBoundingClientRect();
    for (const el of [column, row]) { cells.set(el, { cell, rtl }); el.classList.toggle('rtl', rtl); }
    // A wide table swiped sideways: its column's border may be out of sight, its rows never.
    const w = table.parentElement!.getBoundingClientRect(), x = rtl ? c.left : c.right;
    if (x < w.left - 1 || x > w.right + 1) column.remove();
    else placeOver(view, column, { left: x, top: t.top, bottom: t.top });
    placeOver(view, row, { left: rtl ? Math.min(t.right, w.right) : Math.max(t.left, w.left), top: c.bottom, bottom: c.bottom });
    column.style.height = row.style.height = '';
  };
  coarse.addEventListener('change', place);
  const stop = onInnerScroll(view, place);
  return {
    update: place,
    destroy() {
      stop();
      coarse.removeEventListener('change', place);
      column.remove();
      row.remove();
    },
  };
}

export const TableTouchGrips = Extension.create({
  name: 'tableTouchGrips',
  addProseMirrorPlugins: () => [new Plugin({ key: new PluginKey('tableTouchGrips'), view: gripsView })],
});
