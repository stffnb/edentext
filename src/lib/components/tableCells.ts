// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { ChainedCommands, Editor } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { CellSelection } from '@tiptap/pm/tables';
import { cellsView, isInTable, selectedRect } from '../editor/extensions/tableSelection';
import { onTableParts, wholeState } from '../editor/extensions/tableParts';
import { DEFAULT_CELL_PADDING, cellPaddingAttr, parseCellPadding, type CellPadding } from '../editor/extensions/tableCellPadding';
import type { TableAlign } from '../editor/extensions/tableDistribute';
import type { CellTextFlow, CellVerticalAlign } from '../editor/extensions/tableCellAlign';
import type { IconName } from './ribbon/icons';
import { t } from '../i18n/i18n.svelte';
import { shortcutHint, type ShortcutId } from '../editor/shortcuts';
import { headerRowAttr, headerRowCount } from '../utils/headerRows';

// What the table chrome reads from the cells under the cursor, for the ribbon's table
// tabs and the floating table toolbar alike.

/** The selected cells, or the cursor's one, with their positions. */
function eachCell(state: EditorState, f: (cell: PMNode, pos: number) => void): void {
  const sel = cellsView(state).selection;
  if (sel instanceof CellSelection) {
    sel.forEachCell(f);
    return;
  }
  const from = sel.$from;
  for (let d = from.depth; d > 0; d--) {
    const role = from.node(d).type.spec.tableRole;
    if (role === 'cell' || role === 'header_cell') return f(from.node(d), from.before(d));
  }
}

/** One attribute over the selected cells: the shared value, '' if they disagree, null
 *  outside a cell. */
export function cellAttr(state: EditorState, name: string): string | null {
  const values = new Set<string | null>();
  eachCell(wholeState(state), (cell) => values.add((cell.attrs[name] as string) ?? null));
  if (values.size === 0) return null;
  return values.size > 1 ? '' : ([...values][0] ?? null);
}

const agreed = <T>(values: T[]): T | undefined => (values.every((v) => v === values[0]) ? values[0] : undefined);

/** What `read` finds in every selected cell, undefined where they differ. */
export function shownInCells<T>(state: EditorState, read: (cell: PMNode) => T): T | undefined {
  const values: T[] = [];
  eachCell(wholeState(state), (cell) => values.push(read(cell)));
  return agreed(values);
}

/** The same over the selected rows. */
export function shownInRows<T>(state: EditorState, read: (row: PMNode) => T): T | undefined {
  const whole = wholeState(state);
  if (!isInTable(whole)) return undefined;
  const { table, top, bottom } = selectedRect(whole);
  return agreed(Array.from({ length: bottom - top }, (_, i) => read(table.child(top + i))));
}

// A cell that never set its margins has its table's, else the format default.
const tablePadding = (state: EditorState): CellPadding => parseCellPadding(selectedRect(state).table.attrs.cellPadding) ?? DEFAULT_CELL_PADDING;

/** The selected cells' margins in cm, [top, right, bottom, left], each undefined where the
 *  cells differ. Null outside a table. */
export function cellPadding(state: EditorState): (number | undefined)[] | null {
  if (!isInTable(state)) return null;
  const base = tablePadding(state);
  return base.map((_, i) => shownInCells(state, (cell) => (parseCellPadding(cell.attrs.cellPadding) ?? base)[i]));
}

/** Sets one margin of the selected cells; each keeps its other three. */
export const setCellMargin = (side: number, cm: number) => onTableParts(({ tr, state }) => {
  if (!isInTable(state)) return false;
  const base = tablePadding(state);
  eachCell(state, (cell, pos) => {
    const own = parseCellPadding(cell.attrs.cellPadding) ?? base;
    tr.setNodeAttribute(pos, 'cellPadding', cellPaddingAttr(own.map((v, i) => (i === side ? cm : v)), base));
  });
  return true;
});

/** Changes each selected row's height from what it has: px (null: as the content needs) and
 *  whether that is exact. */
export const changeRowHeights = (change: (px: number | null, exact: boolean) => { px: number | null; exact: boolean }) => onTableParts(({ tr, state }) => {
  if (!isInTable(state)) return false;
  const { table, tableStart, top, bottom } = selectedRect(state);
  table.forEach((row, offset, i) => {
    if (i < top || i >= bottom) return;
    const { px, exact } = change(Number(row.attrs.rowHeight) || null, row.attrs.fixedHeight === true);
    tr.setNodeMarkup(tableStart + offset, undefined, { ...row.attrs, rowHeight: px, fixedHeight: px != null && exact });
  });
  return true;
});

/** The structural header: the leading rows repeated on every page the table continues on. */
export function repeatsHeader(state: EditorState): boolean {
  return isInTable(state) && headerRowCount(selectedRect(state).table.attrs.repeatHeader) > 0;
}

/** Repeat Header Rows, as Word's: the selected rows from the first one down repeat (else
 *  the first row, as for the whole table, which has no rows left to repeat them over);
 *  with them already repeating it is switched off. */
export function toggleRepeatHeader(c: ChainedCommands, state: EditorState): ChainedCommands {
  if (!isInTable(state)) return c;
  const rect = selectedRect(wholeState(state));
  const now = headerRowCount(rect.table.attrs.repeatHeader, rect.map.height);
  const want = rect.top === 0 && rect.bottom < rect.map.height ? rect.bottom : 1;
  return c.setTableAttributes({ repeatHeader: now && (now === want || rect.top > 0) ? null : headerRowAttr(want) });
}

/** Whether the selection's first row may break across pages (no `cantSplit`). */
export function rowMayBreak(state: EditorState): boolean {
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  return rect.table.child(rect.top).attrs.cantSplit !== true;
}

/** The three table alignments both table toolbars offer; named for the table, apart from
 *  the alignment grid's cell content. */
export const TABLE_ALIGNS: { key: TableAlign; cmd: string; icon: 'alignLeft' | 'alignCenter' | 'alignRight'; label: () => string }[] = [
  { key: 'left', cmd: 'Left', icon: 'alignLeft', label: () => t().table.tableLeft },
  { key: 'center', cmd: 'Center', icon: 'alignCenter', label: () => t().table.tableCenter },
  { key: 'right', cmd: 'Right', icon: 'alignRight', label: () => t().table.tableRight },
];

export type CellHAlign = 'left' | 'center' | 'right';

/** Where the cursor's paragraph sits across its line, as laid out: a style's alignment
 *  counts, and start/end resolve by its direction. Null for justified text. */
export function cellHAlign(view: EditorView): CellHAlign | null {
  const { $from } = view.state.selection;
  if (!$from.parent.isTextblock || $from.depth < 1) return null;
  const dom = view.nodeDOM($from.before());
  if (!(dom instanceof HTMLElement)) return null;
  const style = getComputedStyle(dom);
  const rtl = style.direction === 'rtl';
  const a = style.textAlign;
  if (a.includes('center')) return 'center';
  if (a === 'left' || a === 'right') return a;
  if (a === 'start' || a === 'end') return (a === 'end') !== rtl ? 'right' : 'left';
  return null;
}

/** Places the selected cells' content (or the cursor's cell's): the cell's vertical
 *  alignment and every paragraph's in it, as the table layout's alignment grid does. */
export function alignCells(editor: Editor, v: CellVerticalAlign | null, h: CellHAlign): void {
  editor.chain().focus().setCellAttribute('verticalAlign', v).command(onTableParts(({ tr, state }) => {
    eachCell(state, (cell, pos) => cell.descendants((n, p) => {
      if (n.type.spec.tableRole === 'table') return false;
      if (n.isTextblock && 'textAlign' in n.attrs) tr.setNodeAttribute(tr.mapping.map(pos + 1 + p), 'textAlign', h);
      return !n.isTextblock;
    }));
    return true;
  })).run();
}

// Word's alignment grid: rows place the content in the cell's height, columns across its
// lines. The sides are the page's, as the paragraph alignment buttons name them.
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
export const CELL_ALIGNS = (['top', 'middle', 'bottom'] as const).flatMap((vk) => (['left', 'center', 'right'] as const).map((h) => ({
  v: (vk === 'top' ? null : vk) as CellVerticalAlign | null,
  h: h as CellHAlign,
  cmd: `${cap(vk)}${cap(h)}`,
  icon: `cell${cap(vk)}${cap(h)}` as IconName,
  label: () => t().table.cellAlignGrid[`${vk}${cap(h)}` as `${typeof vk}${Capitalize<typeof h>}`],
})));

/** The grid entry the cursor's cell shows, if its content sits on one. */
export const cellAlignAt = (v: string | null, h: CellHAlign | null) => CELL_ALIGNS.find((a) => a.v === v && a.h === h);

/** A cell's text direction, as both table toolbars offer it. */
export const TEXT_FLOWS: { key: CellTextFlow | null; icon: IconName; label: () => string }[] = [
  { key: null, icon: 'textDirectionNone', label: () => t().table.textFlowNone },
  { key: 'tbRl', icon: 'textDirection', label: () => t().table.textFlowDown },
  { key: 'btLr', icon: 'textDirectionUp', label: () => t().table.textFlowUp },
];

type TableCommand = { key: string; icon: IconName; label: () => string; cmd: (c: ChainedCommands) => ChainedCommands; shortcut?: ShortcutId };

/** The Select menu: the cursor's cell, its rows, its columns, the whole table. */
export const TABLE_SELECTS: TableCommand[] = [
  { key: 'cell', icon: 'selectCell', label: () => t().table.selectCell, cmd: (c) => c.selectCell() },
  { key: 'row', icon: 'selectRow', label: () => t().table.selectRow, cmd: (c) => c.selectRow() },
  { key: 'column', icon: 'selectColumn', label: () => t().table.selectColumn, cmd: (c) => c.selectColumn() },
  { key: 'table', icon: 'selectTable', label: () => t().table.selectTable, cmd: (c) => c.selectTable() },
];

/** The selection's rows or columns past their neighbours (`tableReorder.ts`). */
export const TABLE_MOVES: TableCommand[] = [
  { key: 'rowUp', icon: 'moveRowUp', label: () => t().table.moveRowUp, cmd: (c) => c.moveRow(-1), shortcut: 'moveBlockUp' },
  { key: 'rowDown', icon: 'moveRowDown', label: () => t().table.moveRowDown, cmd: (c) => c.moveRow(1), shortcut: 'moveBlockDown' },
  { key: 'columnLeft', icon: 'moveColLeft', label: () => t().table.moveColumnLeft, cmd: (c) => c.moveColumn('left') },
  { key: 'columnRight', icon: 'moveColRight', label: () => t().table.moveColumnRight, cmd: (c) => c.moveColumn('right') },
];

/** Whether a move can run here; its tooltip names its key, or what stands in the way. */
export function tableMoveState(editor: Editor | null, m: TableCommand): { able: boolean; title: string } {
  if (!editor || !m.cmd(editor.can().chain()).run()) return { able: false, title: t().table.moveBlocked };
  return { able: true, title: m.shortcut ? `${m.label()} (${shortcutHint(m.shortcut)})` : m.label() };
}
