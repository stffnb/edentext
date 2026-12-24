// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { TableMap } from '@tiptap/pm/tables';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { STATE_RESTORED } from '../undo';
import { isInTable, selectedRect, onCellsAll } from './tableSelection';
import { cutTables, onWholeTable, realPos, wholeTable } from './tableParts';
import {
  DEFAULT_TABLE_LOOK, TABLE_REGIONS, parseTableLook, regionText, resolveTableCell, styleLook,
  stylePaints, tableLookAttr,
  type TableLook, type TableRegion, type TableStyle as TableStyleDef,
} from '../../styles/tableStyles';
import type { TextProps } from '../../styles/styleSheet';

// Word/LibreOffice table styles: the link lives on the table (`tableStyle`), fill and
// borders are materialized into cell attrs (so export/PDF/clipboard need nothing), and
// each cell records its regions in `region` — the hook the generated CSS keys text on.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableStyle: {
      setTableStyle: (name: string | null) => ReturnType;
      setTableLook: (region: TableRegion, on: boolean) => ReturnType;
      reapplyTableStyle: () => ReturnType;
      refreshTableStyles: () => ReturnType;
    };
  }
}

export type TableStyleOptions = { styles: () => Record<string, TableStyleDef> };

// The style attrs a table style owns; clearing it resets exactly these.
const CLEARED = {
  backgroundColor: null, region: null,
  borderTop: null, borderRight: null, borderBottom: null, borderLeft: null,
};

const PAINT = Object.keys(CLEARED).filter(key => key !== 'region');

type CellPaint = { pos: number; cell: PMNode; next: Record<string, unknown> };

// What `style` gives each cell of a table (null: the cleared attrs).
function tablePaint(table: PMNode, style: TableStyleDef | null): CellPaint[] {
  const look = parseTableLook(table.attrs.tableLook);
  const map = TableMap.get(table);
  return [...new Set(map.map)].map(pos => {
    const cell = table.nodeAt(pos)!;
    if (!style) return { pos, cell, next: CLEARED };
    const box = map.findCell(pos);
    const paint = resolveTableCell(style, {
      row: box.top, col: box.left,
      rowSpan: box.bottom - box.top, colSpan: box.right - box.left,
      rows: map.height, cols: map.width,
    }, look);
    return { pos, cell, next: {
      backgroundColor: paint.fill,
      region: paint.regions.length ? paint.regions.join(' ') : null,
      ...paint.borders,
    } };
  });
}

// Write a table's cell attrs from `style` (null clears them). Only changed cells are
// touched, so re-running is a no-op — the condition the re-band plugin relies on.
function paintTable(tr: Transaction, tablePos: number, style: TableStyleDef | null): boolean {
  const table = tr.doc.nodeAt(tablePos);
  return !!table && writePaint(tr, tablePos, tablePaint(table, style));
}

function writePaint(tr: Transaction, tablePos: number, paint: CellPaint[]): boolean {
  let changed = false;
  for (const { pos, cell, next } of paint) {
    if (Object.keys(next).every(key => cell.attrs[key] === next[key])) continue;
    tr.setNodeMarkup(tablePos + 1 + pos, undefined, { ...cell.attrs, ...next });
    changed = true;
  }
  return changed;
}

// Leaves out what a cell has of its own: a value other than the one the style painted there
// before (`was`), or, for a cell without a known past, one `style` never gives its areas.
function keepOwn(paint: CellPaint[], style: TableStyleDef, was?: (p: CellPaint) => Record<string, unknown> | undefined): CellPaint[] {
  return paint.map(p => {
    const { attrs } = p.cell, before = was?.(p);
    const own = (key: string) => before && key in before
      ? !same(attrs[key], before[key]) : !stylePaints(style, attrs.region, key, attrs[key]);
    return { ...p, next: Object.fromEntries(Object.entries(p.next).filter(([key]) => key === 'region' || !own(key))) };
  });
}

// A table whose style was `last` until now takes the new definition.
function restyleTable(tr: Transaction, tablePos: number, style: TableStyleDef, last: TableStyleDef): boolean {
  const table = tr.doc.nodeAt(tablePos)!;
  const before = new Map(tablePaint(table, last).map(p => [p.pos, p]));
  const painted = [...before.values()].some(({ cell, next }) =>
    cell.attrs.region || PAINT.some(key => next[key] && same(cell.attrs[key], next[key])));
  if (!painted) return settleTable(tr, tablePos, style);
  return writePaint(tr, tablePos, keepOwn(tablePaint(table, style), last, p => before.get(p.pos)!.next));
}

const same = (a: unknown, b: unknown) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

// A styled table that arrived (opened, pasted, restored) holds its paint already, and what
// differs from the style is a cell's own formatting. One without any paint (a template,
// an assistant's HTML) gets it wherever a cell says nothing itself.
function settleTable(tr: Transaction, tablePos: number, style: TableStyleDef): boolean {
  const paint = tablePaint(tr.doc.nodeAt(tablePos)!, style);
  if (paint.some(({ cell }) => cell.attrs.region)) {
    // Regions of another place (a pasted part of a table) are banded anew.
    if (paint.every(({ cell, next }) => same(cell.attrs.region, next.region))) return false;
    return writePaint(tr, tablePos, keepOwn(paint, style));
  }
  const painted = paint.some(({ cell, next }) => PAINT.some(key => next[key] && same(cell.attrs[key], next[key])));
  return writePaint(tr, tablePos, paint.map(({ pos, cell, next }) => ({
    pos, cell,
    next: Object.fromEntries(Object.entries(next).filter(([key]) => key === 'region' || (!painted && cell.attrs[key] == null))),
  })));
}

// Every table carrying a style name, with its position, nested ones included. Tables sit
// at block level, so the walk stops at textblocks. One cut in parts (tableParts.ts) is the
// table they make up, `real` leading from a position in it to the document's.
type StyledTable = { pos: number; node: PMNode; parts: PMNode[]; real: (pos: number) => number };

function styledTables(doc: PMNode): StyledTable[] {
  const out: StyledTable[] = [];
  const cut = cutTables(doc);
  doc.descendants((node, pos) => {
    if (node.type.name === 'table' && node.attrs.tableStyle) {
      const parts = cut.find((t) => t.some((p) => p.pos === pos));
      if (!parts) out.push({ pos, node, parts: [node], real: (p) => p });
      else if (parts[0].pos === pos) out.push({ pos, node: wholeTable(parts), parts: parts.map((p) => p.node), real: realPos(parts) });
    }
    return node.isBlock && !node.isTextblock;
  });
  return out;
}

const unchanged = (a: StyledTable, b: StyledTable) => a.parts.length === b.parts.length && a.parts.every((p, i) => p === b.parts[i]);

// The old table each cell's content was in: that content survives a structural edit, and
// a table none of whose content was there before has arrived.
function tableOrigins(tables: StyledTable[]): Map<PMNode, StyledTable> {
  const origins = new Map<PMNode, StyledTable>();
  for (const t of tables) for (const block of cellBlocks(t.node)) origins.set(block, t);
  return origins;
}

const cellBlocks = (table: PMNode): PMNode[] =>
  table.children.flatMap(row => row.children.flatMap(cell => cell.children));

// Whether `table` still has the grid and look of `old`, each cell in its place. Rows an
// edit left alone are the same node, so typing compares one row.
function sameGrid(old: PMNode, table: PMNode): boolean {
  if (old.childCount !== table.childCount || ['tableStyle', 'tableLook'].some(key => old.attrs[key] !== table.attrs[key])) return false;
  const changed: PMNode[] = [];
  for (let r = 0; r < table.childCount; r++) {
    const was = old.child(r), row = table.child(r);
    if (was === row) continue;
    if (was.childCount !== row.childCount) return false;
    for (let c = 0; c < row.childCount; c++) {
      const a = was.child(c), b = row.child(c);
      if (a.attrs.colspan !== b.attrs.colspan || a.attrs.rowspan !== b.attrs.rowspan) return false;
      if (a !== b) changed.push(b);
    }
  }
  if (changed.length < 2) return true;
  // A cell of the old table elsewhere in it: a sort, a moved row or column.
  const known = new Set(old.children.flatMap(row => row.children));
  return !changed.some(cell => known.has(cell));
}

// What the style had painted on each cell of `tables`, looked up for a cell of the new
// document: by its mapped position, or by the node itself where its row was put elsewhere.
// A value the edit itself changed has no past.
function paintBefore(tables: StyledTable[], transactions: readonly Transaction[], styleOf: (table: PMNode) => TableStyleDef) {
  const byPos = new Map<number, CellPaint>(), byNode = new Map<PMNode, CellPaint>();
  for (const { pos, node, real } of tables) {
    for (const p of tablePaint(node, styleOf(node))) {
      byNode.set(p.cell, p);
      // Just inside the cell, which survives new cell attrs.
      let at: number | null = real(pos + 1 + p.pos) + 1;
      for (const tr of transactions) {
        const to = tr.mapping.mapResult(at, 1);
        if (to.deleted) { at = null; break; }
        at = to.pos;
      }
      if (at !== null) byPos.set(at - 1, p);
    }
  }
  return (pos: number, cell: PMNode): Record<string, unknown> | undefined => {
    const old = byPos.get(pos) ?? byNode.get(cell);
    return old && Object.fromEntries(Object.entries(old.next).filter(([key]) => same(old.cell.attrs[key], cell.attrs[key])));
  };
}

export function activeTableStyle(state: EditorState): string | null {
  if (!isInTable(state)) return null;
  return (selectedRect(state).table.attrs.tableStyle as string | null) ?? null;
}

// The cursor's table's options, for the checkbox states (and the gallery previews).
export function activeTableLook(state: EditorState): TableLook {
  if (!isInTable(state)) return { ...DEFAULT_TABLE_LOOK };
  return parseTableLook(selectedRect(state).table.attrs.tableLook);
}

// Which options the style actually paints — the rest are shown disabled, as in Word.
export function styleRegions(style: TableStyleDef | undefined): TableRegion[] {
  return style ? TABLE_REGIONS.filter(r => !!style.regions[r]) : [];
}

// The text formatting the cursor's cell inherits from its table style — what the CSS
// paints. Drives the Bold button's heading-like behaviour in a styled header row.
export function cellRegionText(state: EditorState, styles: Record<string, TableStyleDef>): TextProps {
  const { $from } = state.selection;
  let regions: unknown = null;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    const role = node.type.spec.tableRole;
    if (role === 'cell' || role === 'header_cell') regions = node.attrs.region;
    else if (role === 'table') return regionText(styles[node.attrs.tableStyle as string], regions);
  }
  return {};
}

// `name` undefined re-applies the table's current style (after a structural change).
function applyStyle(styles: () => Record<string, TableStyleDef>, name?: string | null) {
  return ({ state, tr, dispatch }: CommandProps): boolean => {
    if (!isInTable(state)) return false;
    const { table, tableStart } = selectedRect(state);
    const wanted = name === undefined ? (table.attrs.tableStyle as string | null) : name;
    const style = wanted ? styles()[wanted] ?? null : null;
    if (wanted && !style) return false; // unknown style: leave the table alone
    if (!dispatch) return true;
    const tablePos = tableStart - 1;
    // Assigning a style adopts the options it is about (a column-banded style switches
    // the bands to columns); a re-apply after a structural change leaves them alone.
    const attrs: Record<string, unknown> = { ...table.attrs };
    if (table.attrs.tableStyle !== wanted) attrs.tableStyle = wanted;
    if (name !== undefined && style?.look) {
      attrs.tableLook = tableLookAttr(styleLook(style, parseTableLook(table.attrs.tableLook)));
    }
    if (attrs.tableStyle !== table.attrs.tableStyle || attrs.tableLook !== table.attrs.tableLook) {
      tr.setNodeMarkup(tablePos, undefined, attrs);
    }
    paintTable(tr, tablePos, style);
    dispatch(tr);
    return true;
  };
}

export const TableStyle = Extension.create<TableStyleOptions>({
  name: 'tableStyle',

  addOptions() {
    return { styles: () => ({}) };
  },

  addGlobalAttributes() {
    return [
      {
        types: ['table'],
        attributes: {
          tableStyle: {
            default: null as string | null,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-table-style'),
            renderHTML: (attrs: Record<string, unknown>) =>
              attrs.tableStyle ? { 'data-table-style': String(attrs.tableStyle) } : {},
          },
          // Word's Table Style Options; null = the default look (parseTableLook).
          tableLook: {
            default: null as string | null,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-table-look'),
            renderHTML: (attrs: Record<string, unknown>) =>
              attrs.tableLook == null ? {} : { 'data-table-look': String(attrs.tableLook) },
          },
        },
      },
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          region: {
            default: null as string | null,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-region'),
            renderHTML: (attrs: Record<string, unknown>) =>
              attrs.region ? { 'data-region': String(attrs.region) } : {},
          },
        },
      },
    ];
  },

  // The definitions last painted, by name: only a changed one repaints its tables.
  addStorage() {
    return { painted: {} as Record<string, string> };
  },

  addCommands() {
    const painted = () => this.storage.painted as Record<string, string>;
    const styles = () => this.options.styles();
    return onCellsAll({
      setTableStyle: (name: string | null) => applyStyle(styles, name),
      // Toggle one Table Style Option and repaint the table under the new look.
      setTableLook: (region: TableRegion, on: boolean) => ({ state, tr, dispatch }: CommandProps) => {
        if (!isInTable(state)) return false;
        if (!dispatch) return true;
        const { table, tableStart } = selectedRect(state);
        const tablePos = tableStart - 1;
        const look = { ...parseTableLook(table.attrs.tableLook), [region]: on };
        tr.setNodeMarkup(tablePos, undefined, { ...table.attrs, tableLook: tableLookAttr(look) });
        paintTable(tr, tablePos, styles()[table.attrs.tableStyle as string] ?? null);
        dispatch(tr);
        return true;
      },
      reapplyTableStyle: () => applyStyle(styles),
      // The registry or the document changed: a table whose style reads differently than at
      // the last call is repainted, any other one only settled.
      refreshTableStyles: () => ({ tr, dispatch }: CommandProps) => {
        let changed = false;
        const defs = Object.fromEntries(Object.entries(styles()).map(([name, def]) => [name, JSON.stringify(def)]));
        for (const { pos, node } of styledTables(tr.doc)) {
          const name = node.attrs.tableStyle as string;
          const style = styles()[name], last = painted()[name];
          if (!style) continue;
          onWholeTable(tr, pos, (whole) => {
            changed = (last !== undefined && last !== defs[name] ? restyleTable(whole.tr, whole.pos, style, JSON.parse(last)) : settleTable(whole.tr, whole.pos, style)) || changed;
          });
        }
        if (dispatch) Object.assign(painted(), defs);
        if (changed && dispatch) dispatch(tr);
        return changed;
      },
    });
  },

  addProseMirrorPlugins() {
    const styles = () => this.options.styles();
    return [
      new Plugin({
        key: new PluginKey('tableStyleReband'),
        // Re-band a styled table when its grid changes or its cells change places; what a
        // cell has of its own stays. Not on every transaction, which only costs time.
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some(tr => tr.docChanged)) return null;
          const next = styledTables(newState.doc);
          if (!next.length) return null;
          const prev = styledTables(oldState.doc);
          const fresh = next.filter(t => !prev.some(p => unchanged(p, t)));
          if (!fresh.length) return null;
          const origins = tableOrigins(prev);
          // An undo or another writer brings a table painted for its grid already.
          const brought = transactions.some(tr => tr.getMeta(ySyncPluginKey) || tr.getMeta(STATE_RESTORED) || isHistoryTransaction(tr));
          let before: ReturnType<typeof paintBefore> | undefined;

          const tr = newState.tr;
          let changed = false;
          for (const { pos, node, real } of fresh) {
            const style = styles()[node.attrs.tableStyle as string];
            if (!style) continue;
            const block = cellBlocks(node).find(b => origins.has(b));
            const origin = block && origins.get(block);
            if (origin && sameGrid(origin.node, node)) continue;
            // setNodeMarkup keeps node sizes, so the collected positions stay valid.
            if (!origin) { onWholeTable(tr, pos, (whole) => { changed = settleTable(whole.tr, whole.pos, style) || changed; }); continue; }
            const paint = tablePaint(node, style);
            if (brought && paint.every(({ cell, next }) => same(cell.attrs.region, next.region))) continue;
            before ??= paintBefore(prev.filter(t => !next.some(n => unchanged(n, t))), transactions,
              table => styles()[table.attrs.tableStyle as string] ?? style);
            const own = keepOwn(paint, style, p => before!(real(pos + 1 + p.pos), p.cell));
            onWholeTable(tr, pos, (whole) => { changed = writePaint(whole.tr, whole.pos, own) || changed; });
          }
          return changed ? tr : null;
        },
      }),
    ];
  },
});
