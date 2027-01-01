// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { TableMap } from '@tiptap/pm/tables';
import { HeldNode } from '../held';
import { focusInPlace } from './overlay';
import { pageGapIn, rowOnPaper, whenPaged } from './pageBreaks';
import { holdPaper } from './scrollAnchor';
import { tellGone } from '../../collab/gone.svelte';
import { rowExtraPx } from './tableRow';
import { DRAG_SLOP, caretAtClick, cellOfDOM, domCellAround, grabZone, tableColumnResizeKey } from './tableColumnResize';

// Row-height drag: changes the row above the grid line, min-height
// semantics (stored as `rowHeight` in tableRow.ts). Live preview is a meta-only
// Decoration.node (no history); yields to column resize at a corner.

const MIN_ROW_PX = 16; // smallest a row may be dragged to (content still protects it)

interface RowResizeState {
  activeRow: number; // doc pos directly before the active row, or -1
  dragging: boolean;
  previewHeight: number | null; // live drag height in unscaled document px
}

interface RowResizeAction {
  setActive?: number;
  setDragging?: boolean;
  setPreview?: number | null;
}

export const tableRowResizeKey = new PluginKey<RowResizeState>('tableRowResize');

// ─── Geometry helpers ────────────────────────────────────────────────────────

// Position directly before the row whose lower border is a cell's top or bottom one: the
// row above it, or the last row the cell spans. -1 at the table's top, and where a page
// break parts the cell from the row above.
function edgeRowPos(view: EditorView, cell: HTMLElement, side: 'top' | 'bottom'): number {
  const $cell = cellOfDOM(view, cell);
  if (!$cell) return -1;
  const table = $cell.node(-1);
  const start = $cell.start(-1);
  const rect = TableMap.get(table).findCell($cell.pos - start);
  const row = (side === 'top' ? rect.top : rect.bottom) - 1;
  if (row < 0) return -1;
  let pos = start;
  for (let i = 0; i < row; i++) pos += table.child(i).nodeSize;
  if (side === 'bottom') return pos;
  const above = rowDOM(view, pos)?.getBoundingClientRect();
  return above && cell.getBoundingClientRect().top - above.bottom < 2 ? pos : -1;
}

// The <tr> element for the row at `rowPos` (a before-row position).
function rowDOM(view: EditorView, rowPos: number): HTMLElement | null {
  let dom = view.domAtPos(rowPos + 1).node as HTMLElement | null;
  while (dom && dom.nodeName !== 'TR') dom = dom.parentNode as HTMLElement | null;
  return (dom as HTMLElement) ?? null;
}

// ─── Event handlers ────────────────────────────────────────────────────────

function handleMouseMove(view: EditorView, event: MouseEvent): void {
  if (!view.editable) return;
  const state = tableRowResizeKey.getState(view.state);
  if (!state || state.dragging) return;

  // Corner precedence: if a column border is active, don't claim a row border.
  const colState = tableColumnResizeKey.getState(view.state);
  if (colState && colState.activeHandle > -1) {
    if (state.activeRow !== -1) {
      view.dispatch(view.state.tr.setMeta(tableRowResizeKey, { setActive: -1 } as RowResizeAction));
    }
    return;
  }

  const target = domCellAround(event.target as HTMLElement | null);
  let row = -1;
  if (target) {
    const { top, bottom } = target.getBoundingClientRect();
    const zone = grabZone(bottom - top);
    if (bottom - event.clientY <= zone) row = edgeRowPos(view, target, 'bottom');
    else if (event.clientY - top <= zone) row = edgeRowPos(view, target, 'top');
  }

  if (row !== state.activeRow) {
    view.dispatch(view.state.tr.setMeta(tableRowResizeKey, { setActive: row } as RowResizeAction));
  }
}

function handleMouseDown(editor: Editor, view: EditorView, event: MouseEvent): boolean {
  // A second press at once is a double click on the text there: the browser's.
  if (!view.editable || event.detail > 1) return false;
  const state = tableRowResizeKey.getState(view.state);
  if (!state || state.activeRow === -1 || state.dragging) return false;

  const activeRow = state.activeRow;
  const rowNode = view.state.doc.nodeAt(activeRow);
  if (!rowNode || rowNode.type.name !== 'tableRow') return false;

  const drawn = rowDOM(view, activeRow);
  if (!drawn) return false;
  const tr = drawn;
  const startHeight = tr.offsetHeight; // unscaled document px (ignores CSS zoom)
  if (!startHeight) return false;
  // offsetHeight is unscaled; getBoundingClientRect is scaled by the .paper zoom.
  // Their ratio is the zoom factor, so the mouse delta (viewport px) converts back
  // to document px without walking the ancestor chain.
  const zoom = tr.getBoundingClientRect().height / startHeight || 1;

  // The attr is the height on paper, without what the row crosses between pages and what
  // its cells add to it.
  const table = view.state.doc.resolve(activeRow).parent;
  const onPaper = rowOnPaper(view, tr, rowNode, table, startHeight) + pageGapIn(view, tr, startHeight)
    - rowExtraPx(rowNode, table, !tr.nextElementSibling);
  const startY = event.clientY;
  let lastHeight = startHeight;
  let pendingHeight = startHeight;
  let moved = false;
  let rafPending = false;
  const win = view.dom.ownerDocument.defaultView ?? window;
  // Held on a line below the border, the page would scroll away under the pointer.
  const free = holdPaper(view.dom);

  view.dispatch(view.state.tr.setMeta(tableRowResizeKey, { setDragging: true } as RowResizeAction));

  // Others may edit meanwhile: the row is held, and its loss ends the drag.
  const row = new HeldNode(editor, activeRow, (theirs) => { finish(); if (theirs) tellGone(); });

  function flush(): void {
    rafPending = false;
    const st = tableRowResizeKey.getState(view.state);
    if (!st?.dragging || row.pos === null) return;
    view.dispatch(
      view.state.tr
        .setMeta(tableRowResizeKey, { setActive: row.pos, setDragging: true, setPreview: pendingHeight } as RowResizeAction)
        .setMeta('addToHistory', false),
    );
  }

  function move(e: MouseEvent): void {
    if (!e.buttons) {
      finish();
      return;
    }
    if (!moved && Math.abs(e.clientY - startY) < DRAG_SLOP) return;
    pendingHeight = Math.max(MIN_ROW_PX, Math.round(startHeight + (e.clientY - startY) / zoom));
    lastHeight = pendingHeight;
    moved = true;
    if (!rafPending) {
      rafPending = true;
      win.requestAnimationFrame(flush);
    }
  }

  function finish(): void {
    win.removeEventListener('mouseup', finish);
    win.removeEventListener('mousemove', move);
    const st = tableRowResizeKey.getState(view.state);
    const at = row.pos, node = at === null ? null : view.state.doc.nodeAt(at);
    row.release();
    if (!st?.dragging) return free();
    if (moved && node) {
      const px = onPaper + lastHeight - startHeight - pageGapIn(view, rowDOM(view, at!) ?? tr, lastHeight);
      const tx = view.state.tr.setNodeMarkup(at!, undefined, { ...node.attrs, rowHeight: Math.max(MIN_ROW_PX, Math.round(px)) });
      tx.setMeta(tableRowResizeKey, { setDragging: false, setPreview: null } as RowResizeAction);
      view.dispatch(tx);
    } else {
      view.dispatch(
        view.state.tr.setMeta(tableRowResizeKey, { setDragging: false, setPreview: null } as RowResizeAction),
      );
      if (!moved) caretAtClick(view, event);
    }
    whenPaged(view, free);
  }

  win.addEventListener('mouseup', finish);
  win.addEventListener('mousemove', move);
  event.preventDefault();
  // The press is taken from the browser, so the keys come to the text: Ctrl+Z undoes the drag.
  focusInPlace(view);
  return true;
}

// ─── Decorations: handle at the active row's bottom edge + live preview ───────

function rowDecorations(state: EditorState, activeRow: number, previewHeight: number | null): DecorationSet {
  const rowNode = state.doc.nodeAt(activeRow);
  if (!rowNode || rowNode.type.name !== 'tableRow') return DecorationSet.empty;
  const decos: Decoration[] = [];
  const dragging = tableRowResizeKey.getState(state)?.dragging;

  // Live preview: apply the dragged height through ProseMirror so it isn't reverted.
  if (dragging && previewHeight != null) {
    decos.push(
      Decoration.node(activeRow, activeRow + rowNode.nodeSize, { style: `height: ${previewHeight}px !important` }),
    );
  }

  // One handle per cell at the row's lower edge → a continuous line across the row.
  rowNode.forEach((cell, offset) => {
    const cellPos = activeRow + 1 + offset;
    // Per view: a split pane draws the same handle, and one node cannot be in both.
    decos.push(Decoration.widget(cellPos + cell.nodeSize - 1, () => {
      const handle = document.createElement('div');
      handle.className = 'row-resize-handle';
      return handle;
    }));
  });

  return DecorationSet.create(state.doc, decos);
}

// ─── Plugin / extension ──────────────────────────────────────────────────────

export const TableRowResize = Extension.create({
  name: 'tableRowResize',

  addProseMirrorPlugins() {
    return [
      new Plugin<RowResizeState>({
        key: tableRowResizeKey,
        state: {
          init: (): RowResizeState => ({ activeRow: -1, dragging: false, previewHeight: null }),
          apply(tr: Transaction, prev: RowResizeState): RowResizeState {
            const action = tr.getMeta(tableRowResizeKey) as RowResizeAction | undefined;
            if (action) {
              const next: RowResizeState = { ...prev };
              if ('setActive' in action) {
                next.activeRow = action.setActive ?? -1;
                next.dragging = false;
                next.previewHeight = null;
              }
              if ('setDragging' in action) next.dragging = !!action.setDragging;
              if ('setPreview' in action) next.previewHeight = action.setPreview ?? null;
              return next;
            }
            if (prev.activeRow > -1 && tr.docChanged) {
              const mapped = tr.mapping.map(prev.activeRow, -1);
              const node = tr.doc.nodeAt(mapped);
              if (!node || node.type.name !== 'tableRow') {
                return { activeRow: -1, dragging: prev.dragging, previewHeight: null };
              }
              return { ...prev, activeRow: mapped };
            }
            return prev;
          },
        },
        props: {
          attributes: (state): Record<string, string> => {
            const s = tableRowResizeKey.getState(state);
            return s && s.activeRow > -1 ? { class: 'row-resize-cursor' } : {};
          },
          handleDOMEvents: {
            mousemove: (view, event) => {
              handleMouseMove(view, event as MouseEvent);
              return false;
            },
            mouseleave: (view) => {
              const s = tableRowResizeKey.getState(view.state);
              if (s && s.activeRow > -1 && !s.dragging) {
                view.dispatch(view.state.tr.setMeta(tableRowResizeKey, { setActive: -1 } as RowResizeAction));
              }
              return false;
            },
            mousedown: (view, event) => handleMouseDown(this.editor, view, event as MouseEvent),
          },
          decorations: (state) => {
            const s = tableRowResizeKey.getState(state);
            if (s && s.activeRow > -1) return rowDecorations(state, s.activeRow, s.previewHeight);
            return null;
          },
        },
      }),
    ];
  },
});
