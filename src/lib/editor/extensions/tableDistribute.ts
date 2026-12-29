// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { CellSelection, type TableMap } from '@tiptap/pm/tables';
import { isInTable, selectedRect, onCellsAll } from './tableSelection';
import { tableElements } from './tableParts';
import { PX_PER_CM } from '../../storage/pageMargins';
import { columnPercents, columnWeightsFromRow } from './tableView';
import { setColumnWeights } from './tableColumnResize';
import { laidOutOnPage, pageRoomExtra, pageTableWidth } from './webColumn';
import { rowTopBorderPt } from './tableRow';

// Distribute Columns / Rows Evenly, as both word processors offer it: over the selected
// cells' columns or rows, and over the whole table from a caret. Beside them the table's
// own geometry: alignment, exact width and indent (the autofits are tableAutofit.ts).

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableDistribute: {
      distributeColumns: () => ReturnType;
      distributeRows: () => ReturnType;
      setTableAlign: (align: TableAlign) => ReturnType;
      setTableWidth: (cm: number) => ReturnType;
      setTableIndent: (cm: number) => ReturnType;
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

/** The element drawn for the node at `pos`, that node and the element's width in cm on the page. A
 *  draft or a chained command reads a state the page does not show yet. */
export function drawnAt(view: EditorView | undefined, pos: number): { node?: PMNode; cm: number } | null {
  const el = view?.nodeDOM(pos);
  if (!(el instanceof HTMLElement)) return null;
  // The computed width is unscaled by the zoom and, unlike offsetWidth, not rounded to a px.
  const table = el.querySelector<HTMLElement>(':scope > table');
  return { node: (el as HTMLElement & { pmViewDesc?: { node?: PMNode } }).pmViewDesc?.node, cm: (table ? pageTableWidth(table) : (parseFloat(getComputedStyle(el).width) || 0) + pageRoomExtra(el)) / PX_PER_CM };
}
export const sideMargins = (table: PMNode) => (Number(table.attrs.marginLeft) || 0) + (Number(table.attrs.marginRight) || 0);

// The column (cm) the table at `pos` stands in, from what the page shows there: the table
// itself, or the paragraph it has yet to be put into a frame from or taken out in front of.
function columnAt(state: EditorState, view: EditorView | undefined, pos: number): number {
  const drawn = drawnAt(view, pos), $pos = state.doc.resolve(pos);
  if (!drawn?.cm) return 0;
  const box = $pos.parent.type.name === 'textBox' ? (Number($pos.parent.attrs.width) || 0) / PX_PER_CM : 0;
  if (drawn.node?.type.name !== 'table') return box || drawn.cm;
  const shown = box ? view!.state.doc.resolve(pos).parent : null;
  const wider = shown?.type.name === 'textBox' ? box - (Number(shown.attrs.width) || 0) / PX_PER_CM : 0;
  return drawn.cm + sideMargins(drawn.node) + wider;
}

/** The selected table's width, indent (cm) and alignment; the width of the column it sits
 *  in is the rendered table plus its margins, so the width needs a laid-out view. */
export function tableGeometry(state: EditorState, view?: EditorView): { width: number; indent: number; column: number; align: TableAlign } | null {
  if (!isInTable(state)) return null;
  const { table, tableStart } = selectedRect(state);
  const margins = sideMargins(table), drawn = columnAt(state, view, tableStart - 1);
  const align = (table.attrs.align as TableAlign | null) ?? 'left';
  return { width: drawn ? round3(drawn - margins) : 0, indent: Number(table.attrs.marginLeft) || 0, column: drawn || margins, align };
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
  const parts = tableElements(view, table, tableStart - 1);
  if (!parts.length) return null;
  return laidOutOnPage(parts, () => contentWidths(view, table, tableStart, map, parts, unwrapped));
}

function contentWidths(view: EditorView, table: PMNode, tableStart: number, map: TableMap, parts: HTMLElement[], unwrapped: boolean): number[] {
  const [dom] = parts;
  const styled = parts.flatMap((el) => [el, ...el.querySelectorAll<HTMLElement>(':scope > colgroup > col')]);
  const kept = styled.map((el) => el.getAttribute('style'));
  for (const el of styled) el.style.width = '';
  for (const el of parts) {
    el.style.width = unwrapped ? 'max-content' : '0';
    el.style.tableLayout = 'auto';
  }
  const widths = new Array<number>(map.width).fill(0);
  for (const pos of new Set(map.map)) {
    const cell = table.nodeAt(pos), el = view.nodeDOM(tableStart + pos);
    if (cell?.attrs.colspan === 1 && el instanceof HTMLElement) {
      const c = map.colCount(pos);
      widths[c] = Math.max(widths[c], el.getBoundingClientRect().width / (dom.getBoundingClientRect().width / dom.offsetWidth || 1));
    }
  }
  styled.forEach((el, i) => { const style = kept[i]; style == null ? el.removeAttribute('style') : el.setAttribute('style', style); });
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
            laidOutOnPage(tableElements(view, rect.table, rect.tableStart - 1), () => { for (const at of rows) {
              const el = view.nodeDOM(at);
              const row = state.doc.nodeAt(at);
              if (!(el instanceof HTMLElement) || !row || el.querySelector('[data-page-break-spacer]')) continue;
              const cell = el.firstElementChild ? getComputedStyle(el.firstElementChild) : null;
              const pad = cell ? (parseFloat(cell.paddingTop) || 0) + (parseFloat(cell.paddingBottom) || 0) : 0;
              const height = parseFloat(getComputedStyle(el).height) || el.offsetHeight;
              tallest = Math.max(tallest, height - pad - (rowTopBorderPt(row) * 96) / 72);
            } });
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
          // A width typed in is a fixed one: an autofit table would fit it away again.
          if (dispatch) placeSelected(tr, state, { ...placeTable(g.column - width, g.align, g.indent), autofit: null });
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
    });
  },
});
