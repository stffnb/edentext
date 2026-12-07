import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { CellSelection } from '@tiptap/pm/tables';
import { isInTable, selectedRect, onCellsAll } from './tableSelection';
import { PX_PER_CM } from '../../storage/pageMargins';
import { columnPercents, columnWeightsFromRow } from './tableView';
import { setColumnWeights } from './tableColumnResize';
import { rowTopBorderPt } from './tableRow';

// Distribute Columns / Rows Evenly, as both word processors offer it: over the selected
// cells' columns or rows, and over the whole table from a caret. Beside them the table's
// own geometry: alignment, exact width and indent, and the two autofits.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableDistribute: {
      distributeColumns: () => ReturnType;
      distributeRows: () => ReturnType;
      setTableAlign: (align: TableAlign) => ReturnType;
      setTableWidth: (cm: number) => ReturnType;
      setTableIndent: (cm: number) => ReturnType;
      autofitWindow: () => ReturnType;
      autofitContent: () => ReturnType;
      setTableAttributes: (attrs: Record<string, unknown>) => ReturnType;
      setRowAttributes: (attrs: Record<string, unknown>) => ReturnType;
    };
  }
}

/** `percents` with the columns `from`…`to` (exclusive) sharing their own total evenly. */
export function evenColumns(percents: number[], from: number, to: number): number[] {
  const share = percents.slice(from, to).reduce((a, b) => a + b, 0) / Math.max(1, to - from);
  return percents.map((p, i) => (i >= from && i < to ? share : p));
}

export type TableAlign = 'left' | 'center' | 'right';
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** The table's margins with `free` cm beside it, placed by `align`; left keeps the indent `ml`. */
export function placeTable(free: number, align: TableAlign, ml: number): { marginLeft: number; marginRight: number } {
  const left = align === 'center' ? free / 2 : align === 'right' ? free : Math.min(ml, free);
  return { marginLeft: round3(left), marginRight: round3(free - left) };
}

/** The selected table's width, indent (cm) and alignment; the width of the column it sits
 *  in is the rendered table plus its margins, so the width needs a laid-out view. */
export function tableGeometry(state: EditorState, view?: EditorView): { width: number; indent: number; column: number; align: TableAlign } | null {
  if (!isInTable(state)) return null;
  const { table, tableStart } = selectedRect(state);
  const ml = Number(table.attrs.marginLeft) || 0, mr = Number(table.attrs.marginRight) || 0;
  const el = view?.nodeDOM(tableStart - 1);
  // The computed width is unscaled by the zoom and, unlike offsetWidth, not rounded to a px.
  const width = el instanceof HTMLElement ? (parseFloat(getComputedStyle(el).width) || 0) / PX_PER_CM : 0;
  const align = (table.attrs.align as TableAlign | null) ?? 'left';
  return { width: round3(width), indent: ml, column: width + ml + mr, align };
}

// One transaction placing the selected table: new margins, alignment and column weights.
export function placeSelected(tr: Transaction, state: EditorState, attrs: Record<string, unknown>, percents?: number[]): void {
  const { table, tableStart } = selectedRect(state);
  if (percents) setColumnWeights(tr, table, tableStart, percents);
  tr.setNodeMarkup(tableStart - 1, undefined, { ...tr.doc.nodeAt(tableStart - 1)!.attrs, ...attrs });
}

// Each column's min-content width (px): the table laid out at zero width with automatic
// layout gives every column the widest unbreakable content of its single-span cells;
// `unwrapped` lays it out at max-content instead, each column as wide as its longest line.
export function contentColumnWidths(view: EditorView, state: EditorState, unwrapped = false): number[] | null {
  const { table, tableStart, map } = selectedRect(state);
  const wrapper = view.nodeDOM(tableStart - 1);
  const dom = wrapper instanceof HTMLElement ? wrapper.querySelector<HTMLElement>(':scope > table') : null;
  if (!dom) return null;
  const cols = Array.from(dom.querySelectorAll<HTMLElement>(':scope > colgroup > col'));
  const kept = [dom.style.width, dom.style.tableLayout, ...cols.map((c) => c.style.width)];
  dom.style.width = unwrapped ? 'max-content' : '0';
  dom.style.tableLayout = 'auto';
  cols.forEach((c) => { c.style.width = ''; });
  const widths = new Array<number>(map.width).fill(0);
  for (const pos of new Set(map.map)) {
    const cell = table.nodeAt(pos), el = view.nodeDOM(tableStart + pos);
    if (cell?.attrs.colspan === 1 && el instanceof HTMLElement) {
      const c = map.colCount(pos);
      widths[c] = Math.max(widths[c], el.getBoundingClientRect().width / (dom.getBoundingClientRect().width / dom.offsetWidth || 1));
    }
  }
  [dom.style.width, dom.style.tableLayout] = kept;
  cols.forEach((c, i) => { c.style.width = kept[i + 2]; });
  // A column only spanned cells reach keeps its share relative to the measured columns;
  // a pixel each keeps rounding off a wrap.
  const fallback = columnPercents(columnWeightsFromRow(table.firstChild));
  const measured = widths.reduce((sum, w, i) => sum + (w ? fallback[i] ?? 0 : 0), 0);
  const perPercent = measured ? widths.reduce((sum, w) => sum + w, 0) / measured : dom.offsetWidth / 100;
  return widths.map((w, i) => (w ? w + 1 : (fallback[i] ?? 0) * perPercent));
}

export const TableDistribute = Extension.create({
  name: 'tableDistribute',

  addCommands() {
    return onCellsAll({
      // The innermost table the selection is in, or its selected rows: an attribute update over
      // the selection range would reach the tables nested in its cells too.
      setTableAttributes:
        (attrs) =>
        ({ state, tr, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          if (dispatch) placeSelected(tr, state, attrs);
          return true;
        },
      setRowAttributes:
        (attrs) =>
        ({ state, tr, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          const { table, tableStart, top, bottom } = selectedRect(state);
          if (dispatch) {
            let pos = tableStart;
            for (let r = 0; r < bottom; r++) {
              if (r >= top) tr.setNodeMarkup(pos, undefined, { ...table.child(r).attrs, ...attrs });
              pos += table.child(r).nodeSize;
            }
          }
          return true;
        },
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
            // The attr is the height without the cells' vertical margins and the top border a
            // minimum row adds (tableRow.ts). A tenth of a px: layout snaps to 1/64 px, so a
            // finer value would drift when the command runs again.
            let tallest = 0;
            for (const at of rows) {
              const el = view.nodeDOM(at);
              const row = state.doc.nodeAt(at);
              if (!(el instanceof HTMLElement) || !row || el.querySelector('[data-page-break-spacer]')) continue;
              const cell = el.firstElementChild ? getComputedStyle(el.firstElementChild) : null;
              const pad = cell ? (parseFloat(cell.paddingTop) || 0) + (parseFloat(cell.paddingBottom) || 0) : 0;
              const height = parseFloat(getComputedStyle(el).height) || el.offsetHeight;
              tallest = Math.max(tallest, height - pad - (rowTopBorderPt(row) * 96) / 72);
            }
            tallest = Math.round(tallest * 10) / 10;
            if (!(tallest > 0)) return false;
            const tr = state.tr;
            for (const at of rows) tr.setNodeAttribute(at, 'rowHeight', tallest);
            for (const at of rows) tr.setNodeAttribute(at, 'fixedHeight', false);
            dispatch(tr);
          }
          return true;
        },
      // Keeps the width: the margins' sum is shared out anew, so no layout is needed. A table
      // filling its column has nothing to align, and the importers keep no alignment there.
      setTableAlign:
        (align) =>
        ({ state, tr, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          const { table } = selectedRect(state);
          const ml = Number(table.attrs.marginLeft) || 0, mr = Number(table.attrs.marginRight) || 0;
          if (Math.abs(ml + mr) < 0.05) return false;
          if (dispatch) placeSelected(tr, state, { ...placeTable(ml + mr, align, 0), align: align === 'left' ? null : align });
          return true;
        },
      setTableWidth:
        (cm) =>
        ({ state, tr, dispatch, view }: CommandProps) => {
          const g = tableGeometry(state, view);
          if (!g || !g.width || !(cm > 0)) return false;
          const width = Math.max(1, Math.min(g.column, cm));
          if (dispatch) placeSelected(tr, state, placeTable(g.column - width, g.align, g.indent));
          return true;
        },
      // A left indent makes the table left-aligned, as in both word processors' dialogs.
      setTableIndent:
        (cm) =>
        ({ state, tr, dispatch, view }: CommandProps) => {
          const g = tableGeometry(state, view);
          if (!g || !g.width || !Number.isFinite(cm)) return false;
          const indent = Math.min(cm, g.column - 1);
          const right = Math.max(0, g.column - g.width - indent);
          if (dispatch) placeSelected(tr, state, { marginLeft: round3(indent), marginRight: round3(right), align: null });
          return true;
        },
      // Column weights are proportions, so the full width keeps them.
      autofitWindow:
        () =>
        ({ state, tr, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          if (dispatch) placeSelected(tr, state, { marginLeft: 0, marginRight: 0, align: null });
          return true;
        },
      autofitContent:
        () =>
        ({ state, tr, dispatch, view }: CommandProps) => {
          const g = tableGeometry(state, view);
          const widths = g?.width ? contentColumnWidths(view, state) : null;
          if (!g || !widths) return false;
          const sum = widths.reduce((a, b) => a + b, 0);
          const width = Math.min(g.column, sum / PX_PER_CM);
          if (dispatch) placeSelected(tr, state, placeTable(g.column - width, g.align, g.indent), widths.map((w) => (w / sum) * 100));
          return true;
        },
    });
  },
});
