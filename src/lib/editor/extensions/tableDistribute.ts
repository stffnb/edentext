import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import { CellSelection, isInTable, selectedRect } from '@tiptap/pm/tables';
import { columnPercents, columnWeightsFromRow } from './tableView';
import { setColumnWeights } from './tableColumnResize';

// Distribute Columns / Rows Evenly, as both word processors offer it: over the selected
// cells' columns or rows, and over the whole table from a caret.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableDistribute: {
      distributeColumns: () => ReturnType;
      distributeRows: () => ReturnType;
    };
  }
}

/** `percents` with the columns `from`…`to` (exclusive) sharing their own total evenly. */
export function evenColumns(percents: number[], from: number, to: number): number[] {
  const share = percents.slice(from, to).reduce((a, b) => a + b, 0) / Math.max(1, to - from);
  return percents.map((p, i) => (i >= from && i < to ? share : p));
}

export const TableDistribute = Extension.create({
  name: 'tableDistribute',

  addCommands() {
    return {
      distributeColumns:
        () =>
        ({ state, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          const rect = selectedRect(state);
          const cells = state.selection instanceof CellSelection;
          const [from, to] = cells ? [rect.left, rect.right] : [0, rect.map.width];
          if (to - from < 2) return false;
          if (dispatch) {
            const tr = state.tr;
            const percents = columnPercents(columnWeightsFromRow(rect.table.firstChild));
            setColumnWeights(tr, rect.table, rect.tableStart, evenColumns(percents, from, to));
            dispatch(tr);
          }
          return true;
        },
      // Every row takes the height of the tallest, which is what LibreOffice does; the
      // rendered height is the only place a row's content height is known.
      distributeRows:
        () =>
        ({ state, dispatch, view }: CommandProps) => {
          if (!isInTable(state)) return false;
          const rect = selectedRect(state);
          const cells = state.selection instanceof CellSelection;
          const [from, to] = cells ? [rect.top, rect.bottom] : [0, rect.map.height];
          if (to - from < 2) return false;
          if (dispatch) {
            const rows: number[] = [];
            let pos = rect.tableStart;
            for (let r = 0; r < rect.table.childCount; r++) {
              if (r >= from && r < to) rows.push(pos);
              pos += rect.table.child(r).nodeSize;
            }
            // The attr is the height without the cells' vertical margins (tableRow.ts).
            let tallest = 0;
            for (const at of rows) {
              const el = view.nodeDOM(at);
              if (!(el instanceof HTMLElement) || el.querySelector('[data-page-break-spacer]')) continue;
              const cell = el.firstElementChild ? getComputedStyle(el.firstElementChild) : null;
              const pad = cell ? (parseFloat(cell.paddingTop) || 0) + (parseFloat(cell.paddingBottom) || 0) : 0;
              tallest = Math.max(tallest, el.offsetHeight - pad);
            }
            if (!tallest) return false;
            const tr = state.tr;
            for (const at of rows) tr.setNodeAttribute(at, 'rowHeight', Math.round(tallest));
            for (const at of rows) tr.setNodeAttribute(at, 'fixedHeight', false);
            dispatch(tr);
          }
          return true;
        },
    };
  },
});
