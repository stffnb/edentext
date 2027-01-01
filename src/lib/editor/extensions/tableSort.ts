// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { keepStarts } from './cellNumbering';
import { keepOuterLines } from './tableEdges';
import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { selectedRect, isInTable, onCellsAll } from './tableSelection';
import { cellGrid } from './tableFormula';
import { wholeState } from './tableParts';
import { remapSelection } from './tableReorder';
import { moveRefs } from './tableRefs';
import { closeGroup } from '../undo';
import { headerRowCount } from '../../utils/headerRows';
import { liveText } from './trackChanges';
import { rowsRead, type NumberLocale } from '../../utils/tableFormula';
import { parseCellValue } from '../../utils/cellFormat';
import { tableLanguage, tableNumberLocale } from '../../storage/tableOptions.svelte';

// LibreOffice's Table ▸ Sort and Word's Table Layout ▸ Sort: up to three keys, each
// with its own direction and sort type. `auto` is the detected type — a cell that
// reads as a number sorts numerically, anything else by the document's collation.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableSort: {
      sortTable: (options: TableSortOptions) => ReturnType;
    };
  }
}

export type SortType = 'auto' | 'number' | 'text';

export type SortKey = {
  /** 0-based grid column the rows are ordered by. */
  column: number;
  descending: boolean;
  type: SortType;
};

export type TableSortOptions = {
  /** The keys in order; the second decides only where the first ties. */
  keys: SortKey[];
  /** Keep the first row where it is, as both sort dialogs offer. */
  headerRow: boolean;
};

// A vertically merged cell belongs to more than one row, so there are no rows to
// reorder; both word processors refuse to sort such a table too.
export function canSortTable(table: PMNode): boolean {
  if (table.childCount < 2) return false;
  let ok = true;
  table.forEach((row) => row.forEach((cell) => {
    if (((cell.attrs.rowspan as number) ?? 1) > 1) ok = false;
  }));
  return ok;
}

/** Whether the table opens with a header row, which a sort then keeps on top. */
export const hasHeaderRow = (table: PMNode): boolean =>
  table.firstChild?.firstChild?.type.name === 'tableHeader' || headerRowCount(table.attrs.repeatHeader) > 0;

// The tables last sorted under a header row, by position: a session's memory, not the document's.
const headed = new PluginKey<readonly number[]>('tableSortHeader');

const HEADER_CHARS = 24;
/** What the sort dialog opens on: the table's columns and the cursor's, the text its first row
 *  gives each (shortened; '' for none), and whether a sort keeps that row on top. */
export function sortSetup(editorState: EditorState): { columns: number; column: number; headers: string[]; headerRow: boolean } {
  const state = wholeState(editorState), rect = selectedRect(state), grid = cellGrid(rect.table);
  const headers = Array.from({ length: rect.map.width }, (_, col) => {
    const cell = grid.nodeAt({ row: 0, col }), texts: string[] = [];
    cell?.descendants((n) => { if (n.isTextblock) texts.push(liveText(n)); return !n.isTextblock; });
    const text = Array.from(texts.join(' ').replace(/\s+/g, ' ').trim());
    return text.length > HEADER_CHARS ? `${text.slice(0, HEADER_CHARS - 1).join('').trimEnd()}…` : text.join('');
  });
  return { columns: rect.map.width, column: rect.left, headers, headerRow: hasHeaderRow(rect.table) || !!headed.getState(editorState)?.includes(rect.tableStart - 1) };
}

export type SortCollators = { natural: Intl.Collator; plain: Intl.Collator };

// Alphanumeric is the plain collation — it puts "10" before "2", which is the whole
// point of picking it over the detected type; detected, a number stays a number.
export function sortCollators(lang: string): SortCollators {
  return {
    natural: new Intl.Collator(lang, { numeric: true, sensitivity: 'variant' }),
    plain: new Intl.Collator(lang, { sensitivity: 'variant' }),
  };
}

export type SortValue = { text: string; num: number | null };

// 1.2.10 is a chapter, though a short date reads the same; 15.01.24 and 1.2.2010 are dates.
const isChapter = (text: string) => /^\d{1,2}\.\d{1,2}\.\d{1,2}$/.test(text) && text.length < 8;

/** What a cell or paragraph sorts by: its text as accepting would leave it, and the number,
 *  amount or date it reads as in the document's language. */
export function sortValue(node: PMNode | null | undefined, type: SortType, loc: NumberLocale, lang: string): SortValue {
  const text = node ? liveText(node).trim() : '';
  return { text, num: type === 'text' || isChapter(text) ? null : parseCellValue(text, loc, lang) };
}

export function compareValues(a: SortValue, b: SortValue, key: Pick<SortKey, 'descending' | 'type'>, coll: SortCollators): number {
  const dir = key.descending ? -1 : 1;
  if (a.num != null && b.num != null) return dir * (a.num - b.num);
  // Sorted numerically, a cell that is no number sorts last either way, as an empty
  // cell does in every spreadsheet.
  if (key.type === 'number') return a.num != null ? -1 : b.num != null ? 1 : 0;
  // Detected, a number goes ahead of text: the order a mixed column sorts in has to be
  // decided, and this is the one every spreadsheet takes.
  if (key.type === 'auto' && a.num != null) return -dir;
  if (key.type === 'auto' && b.num != null) return dir;
  return dir * (key.type === 'text' ? coll.plain : coll.natural).compare(a.text, b.text);
}

const isEmptyRow = (row: PMNode): boolean => {
  let empty = !row.textContent.trim();
  row.descendants((n) => { if (n.attrs.formula || (n.isLeaf && !n.isText && !n.isTextblock)) empty = false; return empty; });
  return empty;
};

/** Where the rows at the table's end begin that total the ones above them, with the empty rows
 *  around them; the row count for none. The rows before `first` stay put and are no items. */
export function totalsStart(table: PMNode, first: number): number {
  const count = table.childCount, grid = cellGrid(table);
  const rows = Array.from({ length: count }, (_, r) => Array.from({ length: grid.map.width }, (_, col) => {
    const formula = grid.nodeAt({ row: r, col })?.attrs.formula as string | null | undefined;
    return formula ? rowsRead(formula, r, count) : null;
  }));
  const reads = (r: number, q: number) => !!rows[r]?.some((f) => f?.reads.some((s) => s.top <= q && s.bottom >= q));
  const readsOthers = (r: number) => !!rows[r]?.some((f) => f?.reads.some((s) => s.top > r || s.bottom < r));
  // The formula of the row above moved down one row is an item's: a running balance, or one
  // rate all items read. Two taxes on one sum read a total.
  const goesOn = (r: number, col: number): boolean => {
    const own = rows[r][col]!, prev = r > first ? rows[r - 1][col] : null;
    return !!prev && prev.form === own.form && own.reads.some((s, i) => {
      const was = prev.reads[i];
      if (s.named || !was || (s.top <= r && s.bottom >= r)) return false;
      return s.top !== was.top || s.bottom !== was.bottom || (s.top === s.bottom && !readsOthers(s.top));
    });
  };
  let start = count;
  // A span with the own row in it is a share or a running total. A share of a total below is
  // told by that total reading the row.
  const totals = (r: number): boolean => rows[r].some((f, col) => !!f && f.reads.some((s) => {
    if (s.bottom < r) return s.bottom >= first && !goesOn(r, col);
    if (s.top <= r) return false;
    for (let q = Math.max(s.top, start); q <= Math.min(s.bottom, count - 1); q++) if (readsOthers(q) && !reads(q, r)) return true;
    return false;
  }));
  for (let r = count - 1; r >= first; r--) {
    if (isEmptyRow(table.child(r))) continue;
    if (!totals(r)) break;
    start = r;
  }
  while (start < count && start > first && isEmptyRow(table.child(start - 1))) start--;
  return start;
}

/** The rows in their new order. Of `selected` rows, from the first up to the end, only those
 *  are sorted; else all but the header and the totals at the end. */
export function sortedRows(
  table: PMNode,
  opts: TableSortOptions,
  loc: NumberLocale,
  coll: SortCollators,
  lang: string,
  selected?: { from: number; to: number },
): PMNode[] {
  const grid = cellGrid(table);
  const rows: PMNode[] = [];
  table.forEach((row) => rows.push(row));
  // Every repeated header row stays on top, not only the first.
  const head = opts.headerRow ? Math.max(1, headerRowCount(table.attrs.repeatHeader, rows.length)) : 0;
  const first = Math.max(head, selected?.from ?? 0), end = Math.max(first, selected?.to ?? totalsStart(table, head));
  const keys = opts.keys.filter((k) => k.column >= 0);
  if (!keys.length) return rows;
  const keyed = rows.slice(first, end).map((row, i) => ({
    row,
    cells: keys.map((k) => sortValue(grid.nodeAt({ row: first + i, col: k.column }), k.type, loc, lang)),
  }));
  // Stable, so rows sharing every key keep the order they were typed in.
  keyed.sort((a, b) => {
    for (let i = 0; i < keys.length; i++) {
      const c = compareValues(a.cells[i], b.cells[i], keys[i], coll);
      if (c) return c;
    }
    return 0;
  });
  return [...rows.slice(0, first), ...keyed.map((k) => k.row), ...rows.slice(end)];
}

export const TableSort = Extension.create({
  name: 'tableSort',

  addProseMirrorPlugins() {
    return [new Plugin<readonly number[]>({
      key: headed,
      state: {
        init: () => [],
        apply: (tr, old) => {
          const set = tr.getMeta(headed) as { table: number; on: boolean } | undefined;
          const kept = tr.docChanged && old.length ? old.map((p) => tr.mapping.map(p, -1)).filter((p) => tr.doc.nodeAt(p)?.type.name === 'table') : old;
          return set ? [...kept.filter((p) => p !== set.table), ...(set.on ? [set.table] : [])] : kept;
        },
      },
    })];
  },

  addCommands() {
    return onCellsAll({
      sortTable:
        (options: TableSortOptions) =>
        ({ state, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          const rect = selectedRect(state);
          if (!canSortTable(rect.table)) return false;
          if (dispatch) {
            // A caret or every row selected, as by a selected column, is the whole table.
            const picked = rect.bottom - rect.top, selected = picked > 1 && picked < rect.map.height ? { from: rect.top, to: rect.bottom } : undefined;
            const rows = sortedRows(rect.table, options, tableNumberLocale(), sortCollators(tableLanguage()), tableLanguage(), selected);
            const from = rect.tableStart - 1;
            const tr = state.tr.setMeta(headed, { table: from, on: options.headerRow });
            // Rows already in order are left alone: no step to undo, nothing unsaved.
            if (rows.every((row, i) => row === rect.table.child(i))) { dispatch(tr); return true; }
            const table = rect.table.type.create(rect.table.attrs, rows, rect.table.marks);
            tr.replaceWith(from, from + rect.table.nodeSize, table);
            keepStarts(tr, from, rect.table);
            keepOuterLines(tr, rect.table, from, 'row');
            const places = Array.from({ length: rows.length }, (_, r) => rows.indexOf(rect.table.child(r)));
            moveRefs(tr, from, rect.table, { rows: places, cols: Array.from({ length: rect.map.width }, (_, c) => c), moved: () => true });
            // The caret or the selected cells go along with their row.
            remapSelection(tr, state, rect, (r, c) => [places[r], c]);
            closeGroup(tr); // an undo step of its own, whatever was typed just before
            dispatch(tr);
          }
          return true;
        },
    });
  },
});
