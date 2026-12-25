// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type CommandProps } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { isInTable, selectedRect, onCellsAll } from './tableSelection';
import { columnPercents, columnWeightsFromRow } from './tableView';
import { contentColumnWidths, placeSelected, placeTable, tableGeometry } from './tableDistribute';
import { PX_PER_CM } from '../../storage/pageMargins';

// Row height and column width as numbers, as the table properties dialog and the Table
// Layout tab's Cell Size fields set them; the drags in tableRowResize.ts and
// tableColumnResize.ts write the same attrs.

/** Opens `TablePropertiesDialog.svelte` (`EventDialogs`); the detail names the tab. */
export const OPEN_TABLE_PROPERTIES_EVENT = 'odf-open-table-properties';
export type TablePropertiesTab = 'table' | 'row' | 'column' | 'cell' | 'borders';
export const openTableProperties = (tab: TablePropertiesTab = 'table') =>
  window.dispatchEvent(new CustomEvent(OPEN_TABLE_PROPERTIES_EVENT, { detail: tab }));

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableProperties: {
      /** The selected rows' height in cm (null: as the content needs); `exact` clips. */
      setRowHeight: (cm: number | null, exact?: boolean) => ReturnType;
      /** The selected columns' width in cm; the table grows or shrinks by the difference. */
      setColumnWidth: (cm: number) => ReturnType;
      /** Column `col` (grid index) as wide as its longest line, where the column it sits in allows. */
      fitColumn: (col: number) => ReturnType;
    };
  }
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** The first selected row's height in cm and whether it is exact; null outside a table. */
export function rowHeightOf(state: EditorState): { cm: number | null; exact: boolean } | null {
  if (!isInTable(state)) return null;
  const rect = selectedRect(state);
  const row = rect.table.child(rect.top);
  const px = Number(row.attrs.rowHeight) || 0;
  return { cm: px ? round2(px / PX_PER_CM) : null, exact: !!px && row.attrs.fixedHeight === true };
}

/** The selected columns' widths in cm, from the laid-out table; none without one. */
export function columnWidthsOf(state: EditorState, view?: EditorView): number[] {
  const g = tableGeometry(state, view);
  if (!g?.width) return [];
  const rect = selectedRect(state);
  const percents = columnPercents(columnWeightsFromRow(rect.table.firstChild));
  return Array.from({ length: rect.right - rect.left }, (_, i) => round2(((percents[rect.left + i] ?? 0) / 100) * g.width));
}
/** The first selected column's. */
export const columnWidthOf = (state: EditorState, view?: EditorView): number | null => columnWidthsOf(state, view)[0] ?? null;

export const TableProperties = Extension.create({
  name: 'tableProperties',

  addCommands() {
    return onCellsAll({
      setRowHeight:
        (cm, exact = false) =>
        ({ state, commands }: CommandProps) => {
          if (!isInTable(state) || (cm != null && !(cm > 0))) return false;
          const px = cm == null ? null : round2(cm * PX_PER_CM);
          return commands.setRowAttributes({ rowHeight: px, fixedHeight: px != null && exact });
        },
      // The other columns keep their width, as in both word processors; past the width
      // the table's column leaves, they give up the excess in proportion.
      setColumnWidth:
        (cm) =>
        ({ state, tr, dispatch, view }: CommandProps) => {
          const rect = isInTable(state) ? selectedRect(state) : null;
          return !!rect && widenColumns(state, tr, view, rect.left, rect.right, cm, !!dispatch);
        },
      // A double click on a column's border: the column as wide as its longest line, as
      // both word processors fit it, the table growing or shrinking by the change.
      fitColumn:
        (col) =>
        ({ state, tr, dispatch, view }: CommandProps) => {
          const widths = isInTable(state) && view ? contentColumnWidths(view, state, true) : null;
          if (!widths || !(col >= 0 && col < widths.length)) return false;
          return widenColumns(state, tr, view, col, col + 1, widths[col] / PX_PER_CM, !!dispatch);
        },
    });
  },
});

// Columns left…right (exclusive) set to `cm` each, the others keeping theirs.
function widenColumns(state: EditorState, tr: Transaction, view: EditorView | undefined, left: number, right: number, cm: number, apply: boolean): boolean {
  const g = tableGeometry(state, view);
  if (!g?.width || !(cm > 0)) return false;
  const rect = selectedRect(state);
  const widths = columnPercents(columnWeightsFromRow(rect.table.firstChild)).map((p) => (p / 100) * g.width);
  const picked = right - left;
  const width = Math.min(cm, (g.column - 0.1 * (widths.length - picked)) / picked);
  let others = 0;
  widths.forEach((w, i) => { if (i < left || i >= right) others += w; });
  const room = g.column - width * picked;
  const shrink = others > room ? room / others : 1;
  const next = widths.map((w, i) => (i >= left && i < right ? width : w * shrink));
  const total = next.reduce((a, b) => a + b, 0);
  if (apply) placeSelected(tr, state, placeTable(g.column - total, g.align, g.indent), next.map((w) => (w / total) * 100));
  return true;
}
