// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { TableMap } from '@tiptap/pm/tables';
import { tableRefsPlugin } from './tableRefs';
import { cutTables, realPos, wholeState, wholeTable } from './tableParts';
import { selectedRect, isInTable, onCellsAll } from './tableSelection';
import {
  evalFormula, parseCellNumber, readTypedFormula, shownFormula, formatCellNumber, refName,
  type CellRef, type NumberLocale,
} from '../../utils/tableFormula';
import { cellValue, commonCellFormat, formatCellValue, isCellFormat, parseCellValue, type CellFormat } from '../../utils/cellFormat';
import { numberRecognition, tableLanguage, tableNumberLocale } from '../../storage/tableOptions.svelte';
import { t } from '../../i18n/i18n.svelte';
import { liveText, UNRECORDED } from './trackChanges';

// A cell's formula, on the cell itself — which is where ODF puts it
// (`table:formula`), Word keeping it in a field inside the cell instead. The
// result is the cell's own text, recomputed here whenever the table changes.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableFormula: {
      /** Without a format the cell keeps its own, or takes the one of the cells it reads. */
      setCellFormula: (formula: string | null, format?: CellFormat | null) => ReturnType;
      /** The selected cells' number format (null or general: the general one). */
      setCellNumberFormat: (format: CellFormat | null) => ReturnType;
    };
  }
}

const key = new PluginKey('tableFormula');

export type CellGrid = {
  map: TableMap;
  nodeAt: (ref: CellRef) => PMNode | null;
  offsetAt: (ref: CellRef) => number | null;
};

export function cellGrid(table: PMNode): CellGrid {
  const map = TableMap.get(table);
  const offsetAt = (ref: CellRef): number | null => {
    if (ref.row < 0 || ref.col < 0 || ref.row >= map.height || ref.col >= map.width) return null;
    return map.map[ref.row * map.width + ref.col];
  };
  return {
    map,
    offsetAt,
    nodeAt: (ref) => {
      const off = offsetAt(ref);
      return off == null ? null : table.nodeAt(off);
    },
  };
}

// Every formula cell's result text, keyed by the cell's offset in the table. A
// reference to another formula resolves through it, so a chain settles in one pass; an
// error passes on to every formula reading the cell, and a cycle is one.
export function evaluateTable(table: PMNode, loc: NumberLocale, error: string, lang = 'en'): Map<number, string> {
  const { grid, resultOf, results } = tableReader(table, loc, error, lang);
  for (const off of new Set(grid.map.map)) if (table.nodeAt(off)?.attrs.formula) resultOf(off);
  return results;
}

function tableReader(table: PMNode, loc: NumberLocale, error: string, lang: string) {
  const grid = cellGrid(table);
  const results = new Map<number, string>();
  const cache = new Map<number, number | null>();
  const busy = new Set<number>();

  const valueOf = (ref: CellRef): number | null => {
    const off = grid.offsetAt(ref);
    const node = off == null ? null : table.nodeAt(off);
    if (off == null || !node) return null;
    if (!node.attrs.formula) return cellValue(liveText(node), node.attrs.cellFormat, loc, lang);
    const value = resultOf(off);
    if (value == null) throw new Error('cell');
    return value;
  };
  // A formula cell's value, null for an error.
  const resultOf = (off: number): number | null => {
    if (cache.has(off)) return cache.get(off) ?? null;
    if (busy.has(off)) return null;
    busy.add(off);
    const node = table.nodeAt(off)!, { top, left } = grid.map.findCell(off);
    const value = evalFormula(node.attrs.formula, {
      rows: grid.map.height, cols: grid.map.width, self: { row: top, col: left }, valueAt: valueOf, cellAt: grid.offsetAt,
    });
    busy.delete(off);
    cache.set(off, value);
    const format = isCellFormat(node.attrs.cellFormat) ? node.attrs.cellFormat : 'general';
    results.set(off, value == null ? error : formatCellValue(value, format, loc, lang));
    return value;
  };
  return { grid, valueOf, resultOf, results };
}

// What keeps the unit and the decimals of the cells it reads; a count or a product does not.
const KEEPS_FORMAT = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'ABS', 'ABOVE', 'BELOW', 'LEFT', 'RIGHT']);

// The number format `formula` in the cell `self` would share with the cells it reads: null
// where they differ, or where the format would hide digits of the result.
function commonFormat(table: PMNode, self: CellRef, formula: string): CellFormat | null {
  const names: string[] = formula.toUpperCase().match(/\b[A-Z]+\b/g) ?? [];
  if (/[*/%]/.test(formula) || !names.every((n) => KEEPS_FORMAT.has(n))) return null;
  const loc = tableNumberLocale(), lang = tableLanguage();
  const { grid, valueOf } = tableReader(table, loc, '', lang);
  const read = new Set<PMNode>();
  const value = evalFormula(formula, {
    rows: grid.map.height, cols: grid.map.width, self, cellAt: grid.offsetAt,
    valueAt: (ref) => {
      const cell = grid.nodeAt(ref), v = valueOf(ref);
      if (cell && v != null) read.add(cell);
      return v;
    },
  });
  if (value == null) return null;
  // A year heading a column of amounts says nothing about their format.
  const all = [...read], body = all.filter((c) => c.type.spec.tableRole !== 'header_cell');
  const format = commonCellFormat((body.length ? body : all).map((c) => ({ text: liveText(c), format: c.attrs.cellFormat })), loc, lang);
  if (!format || names.includes('AVERAGE')) return format;
  const shown = parseCellValue(formatCellValue(value, format, loc, lang), loc, lang);
  return shown != null && Math.abs(shown - value) <= 1e-9 * Math.max(1, Math.abs(value)) ? format : null;
}

// The cell the cursor sits in, as a document position.
function cellPosOf($pos: ResolvedPos): number | null {
  for (let d = $pos.depth; d > 0; d--) {
    const role = $pos.node(d).type.spec.tableRole;
    if (role === 'cell' || role === 'header_cell') return $pos.before(d);
  }
  return null;
}

// Replace a cell's text with `text`, keeping the first run's marks — a formula cell
// carries the formatting of the cell it was set in, as a field would.
function setCellText(tr: Transaction, cellPos: number, cell: PMNode, text: string): void {
  const first = cell.firstChild;
  if (!first || !first.isTextblock) return;
  const from = cellPos + 2;
  const to = from + first.content.size;
  if (text) tr.replaceWith(from, to, tr.doc.type.schema.text(text, first.firstChild?.marks));
  else if (to > from) tr.delete(from, to);
}

type Edit = { pos: number; cell: PMNode; text: string };

function formulaEdits(doc: PMNode, loc: NumberLocale, lang: string): Edit[] {
  const edits: Edit[] = [];
  const cut = cutTables(doc);
  doc.descendants((node, pos) => {
    // This runs on every edit, so the walk stops at the blocks a table cannot be in —
    // otherwise it visits every run of the document per keystroke.
    if (node.isTextblock) return false;
    if (node.type.name !== 'table') return;
    // A table cut at a page counts as the one table it is, at its first part.
    const parts = cut.find((p) => p.some((part) => part.pos === pos));
    if (parts && parts[0].pos !== pos) return false;
    const table = parts ? wholeTable(parts) : node, real = parts ? realPos(parts) : (p: number) => p;
    for (const [off, text] of evaluateTable(table, loc, t().table.formulaError, lang)) {
      const cell = table.nodeAt(off);
      if (cell && cell.textContent !== text) edits.push({ pos: real(pos + 1 + off), cell, text });
    }
    return false; // a table holds no table
  });
  return edits;
}

// From the last cell up, so the positions of the others hold: the results come in the order
// they are calculated in, a formula behind the ones it reads.
function writeResults(tr: Transaction): void {
  for (const { pos, cell, text } of formulaEdits(tr.doc, tableNumberLocale(), tableLanguage()).sort((a, b) => b.pos - a.pos)) setCellText(tr, pos, cell, text);
}

// LibreOffice's number recognition, applied where it applies it: on leaving the cell,
// a text that reads as a number is rewritten in the document's number format, or in the
// cell's own one.
function recognitionEdit(doc: PMNode, cellPos: number, loc: NumberLocale, lang: string): Edit | null {
  const cell = doc.nodeAt(cellPos);
  const role = cell?.type.spec.tableRole;
  if (!cell || (role !== 'cell' && role !== 'header_cell') || cell.attrs.formula) return null;
  return formatEdit(cell, cellPos, isCellFormat(cell.attrs.cellFormat) ? cell.attrs.cellFormat : null, loc, lang);
}

// A plain cell's number rewritten in `format` (null: the general one); null where its text
// is no number or recorded changes run through it.
function formatEdit(cell: PMNode, pos: number, format: CellFormat | null, loc: NumberLocale, lang: string, anyForm = format != null): Edit | null {
  if (liveText(cell) !== cell.textContent) return null;
  const value = anyForm ? parseCellValue(cell.textContent, loc, lang) : parseCellNumber(cell.textContent, loc);
  if (value == null) return null;
  const text = format ? formatCellValue(value, format, loc, lang) : formatCellNumber(value, loc);
  return text === cell.textContent ? null : { pos, cell, text };
}

export const TableFormula = Extension.create({
  name: 'tableFormula',

  addGlobalAttributes() {
    return [
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          formula: {
            default: null,
            parseHTML: (element: HTMLElement) => element.getAttribute('data-formula'),
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.formula ? { 'data-formula': attributes.formula } : {},
          },
          // The number format the cell prints its value in; absent = the general one.
          cellFormat: {
            default: null,
            parseHTML: (element: HTMLElement) => element.getAttribute('data-cell-format'),
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.cellFormat ? { 'data-cell-format': attributes.cellFormat } : {},
          },
        },
      },
    ];
  },

  addCommands() {
    return onCellsAll({
      setCellFormula:
        (formula: string | null, format?: CellFormat | null) =>
        ({ state, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          const rect = selectedRect(state);
          const off = cellGrid(rect.table).offsetAt({ row: rect.top, col: rect.left });
          if (off == null) return false;
          const pos = rect.tableStart + off;
          const cell = state.doc.nodeAt(pos);
          if (!cell) return false;
          if (dispatch) {
            const own = isCellFormat(cell.attrs.cellFormat) ? cell.attrs.cellFormat : null;
            const cellFormat = format !== undefined ? format
              : own ?? (formula ? commonFormat(rect.table, { row: rect.top, col: rect.left }, formula) : null);
            const tr = state.tr.setNodeMarkup(pos, undefined, {
              ...cell.attrs, formula: formula || null, cellFormat,
            });
            // The result goes in with the formula: recounted after it, outside the history,
            // it would take what stood in the cell with it for good.
            writeResults(tr);
            dispatch(tr.setMeta(UNRECORDED, true));
          }
          return true;
        },
      // LibreOffice's Table ▸ Number Format for any cell: a formula prints its result in it,
      // a plain cell's number is rewritten in it now and whenever recognition reads it.
      setCellNumberFormat:
        (format: CellFormat | null) =>
        ({ state, tr, dispatch }: CommandProps) => {
          if (!isInTable(state)) return false;
          if (!dispatch) return true;
          const rect = selectedRect(state);
          const loc = tableNumberLocale(), lang = tableLanguage();
          const cells = rect.map.cellsInRect(rect).map((off) => rect.tableStart + off).sort((a, b) => b - a);
          for (const pos of cells) {
            const cell = tr.doc.nodeAt(pos);
            if (!cell) continue;
            tr.setNodeMarkup(pos, undefined, { ...cell.attrs, cellFormat: format === 'general' ? null : format });
            const edit = cell.attrs.formula ? null : formatEdit(cell, pos, format === 'general' ? null : format, loc, lang, true);
            if (edit) setCellText(tr, pos, tr.doc.nodeAt(pos)!, edit.text);
          }
          return true;
        },
    });
  },

  addProseMirrorPlugins() {
    return [
      tableRefsPlugin(), // ahead of the recount, which reads the formulas
      new Plugin({
        key,
        appendTransaction(trs, oldState, newState) {
          const loc = tableNumberLocale();
          const tr = newState.tr;
          // Recognition first: it feeds the formulas that read the cell.
          let recognized = false;
          if (numberRecognition()) {
            const left = cellPosOf(oldState.selection.$from);
            const now = cellPosOf(newState.selection.$from);
            const moved = left == null ? null : trs.reduce((p, t) => t.mapping.map(p), left);
            if (moved != null && moved !== now) {
              const edit = recognitionEdit(newState.doc, moved, loc, tableLanguage());
              if (edit) {
                setCellText(tr, edit.pos, edit.cell, edit.text);
                recognized = true;
              }
            }
          }
          if (!recognized && !trs.some((t) => t.docChanged)) return null;
          writeResults(tr);
          return tr.steps.length ? tr.setMeta('addToHistory', false) : null;
        },
      }),
    ];
  },
});

// What the Formula dialog offers: Word guesses the numbers above the cell, and the
// ones to its left where there are none.
export function guessFormula(current: EditorState): string {
  const state = wholeState(current);
  if (!isInTable(state)) return '=SUM(ABOVE)';
  const rect = selectedRect(state);
  const grid = cellGrid(rect.table);
  const loc = tableNumberLocale();
  const numeric = (ref: CellRef): boolean => {
    const node = grid.nodeAt(ref);
    return !!node && !node.attrs.formula && cellValue(liveText(node), node.attrs.cellFormat, loc, tableLanguage()) != null;
  };
  if (rect.top > 0 && numeric({ row: rect.top - 1, col: rect.left })) return '=SUM(ABOVE)';
  if (rect.left > 0 && numeric({ row: rect.top, col: rect.left - 1 })) return '=SUM(LEFT)';
  return '=SUM(ABOVE)';
}

/** The number format the dialog proposes for `formula` in the cell the cursor is in. */
export function guessFormat(current: EditorState, formula: string): CellFormat | null {
  const state = wholeState(current);
  if (!isInTable(state)) return null;
  const rect = selectedRect(state);
  return commonFormat(rect.table, { row: rect.top, col: rect.left }, typedFormula(formula));
}

/** What the Formula dialog's field holds, as `setCellFormula` takes it. */
export const typedFormula = (text: string): string => readTypedFormula(text, tableNumberLocale());

// The cell the cursor is in, named the way a formula refers to it (LibreOffice shows
// this in its status bar).
export function currentCellName(current: EditorState): string | null {
  const state = wholeState(current);
  if (!isInTable(state)) return null;
  const rect = selectedRect(state);
  return refName({ row: rect.top, col: rect.left });
}

// The formula of the cell the cursor is in, '' when it has none.
export function currentCellFormula(current: EditorState): string {
  const state = wholeState(current);
  if (!isInTable(state)) return '';
  const rect = selectedRect(state);
  const node = cellGrid(rect.table).nodeAt({ row: rect.top, col: rect.left });
  const formula = node?.attrs.formula;
  return typeof formula === 'string' && formula ? `=${shownFormula(formula, tableNumberLocale())}` : '';
}

/** The number format the cell prints its result in, null for the general one. */
export function currentCellFormat(current: EditorState): CellFormat | null {
  const state = wholeState(current);
  if (!isInTable(state)) return null;
  const rect = selectedRect(state);
  const node = cellGrid(rect.table).nodeAt({ row: rect.top, col: rect.left });
  return isCellFormat(node?.attrs.cellFormat) ? node.attrs.cellFormat : null;
}
