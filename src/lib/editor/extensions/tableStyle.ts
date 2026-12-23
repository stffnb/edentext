// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { isInTable, selectedRect, onCellsAll } from './tableSelection';
import {
  DEFAULT_TABLE_LOOK, TABLE_REGIONS, parseTableLook, regionText, resolveTableCell, styleLook,
  tableLookAttr,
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

const same = (a: unknown, b: unknown) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

// A styled table that arrived (opened, pasted, restored) holds its paint already, and what
// differs from the style is a cell's own formatting. One without any paint (a template,
// an assistant's HTML) gets it wherever a cell says nothing itself.
function settleTable(tr: Transaction, tablePos: number, style: TableStyleDef): boolean {
  const paint = tablePaint(tr.doc.nodeAt(tablePos)!, style);
  if (paint.some(({ cell }) => cell.attrs.region)) {
    // Regions of another place (a pasted part of a table) are banded anew.
    if (paint.every(({ cell, next }) => same(cell.attrs.region, next.region))) return false;
    return writePaint(tr, tablePos, paint);
  }
  const painted = paint.some(({ cell, next }) => PAINT.some(key => next[key] && same(cell.attrs[key], next[key])));
  return writePaint(tr, tablePos, paint.map(({ pos, cell, next }) => ({
    pos, cell,
    next: Object.fromEntries(Object.entries(next).filter(([key]) => key === 'region' || (!painted && cell.attrs[key] == null))),
  })));
}

// Every table carrying a style name, with its position, nested ones included. Tables sit
// at block level, so the walk stops at textblocks.
// `split`: one part of a table columnsFlow cut at a page boundary (joinPrev). Its cells
// keep the paint of the whole table, which re-banding one part would shift.
function styledTables(doc: PMNode): { pos: number; node: PMNode; split: boolean }[] {
  const out: { pos: number; node: PMNode; split: boolean }[] = [];
  doc.descendants((node, pos, parent, index) => {
    if (node.type.name === 'table' && node.attrs.tableStyle) {
      const next = parent && index + 1 < parent.childCount ? parent.child(index + 1) : null;
      out.push({ pos, node, split: !!node.attrs.joinPrev || (next?.type === node.type && !!next.attrs.joinPrev) });
    }
    return node.isBlock && !node.isTextblock;
  });
  return out;
}

type StyledTable = ReturnType<typeof styledTables>[number];

// The old table each cell's content was in: that content survives a structural edit, and
// a table none of whose content was there before has arrived.
function tableOrigins(tables: StyledTable[]): Map<PMNode, StyledTable> {
  const origins = new Map<PMNode, StyledTable>();
  for (const t of tables) for (const block of cellBlocks(t.node)) origins.set(block, t);
  return origins;
}

const cellBlocks = (table: PMNode): PMNode[] =>
  table.children.flatMap(row => row.children.flatMap(cell => cell.children));

const shapeOf = (node: PMNode) =>
  `${node.attrs.tableStyle}|${node.attrs.tableLook}:${node.childCount}x${TableMap.get(node).width}`;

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
        for (const { pos, node, split } of styledTables(tr.doc)) {
          const name = node.attrs.tableStyle as string;
          const style = styles()[name], last = painted()[name];
          if (!style) continue;
          if (last !== undefined && last !== defs[name]) changed = paintTable(tr, pos, style) || changed;
          else if (!split) changed = settleTable(tr, pos, style) || changed;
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
        // Re-band a styled table when it gains or loses rows/columns. Deliberately not on
        // every transaction: repainting each change would undo a manually shaded cell.
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some(tr => tr.docChanged)) return null;
          const next = styledTables(newState.doc);
          if (!next.length) return null;
          const prev = styledTables(oldState.doc);
          const kept = new Set(prev.map(t => t.node));
          const fresh = next.filter(t => !kept.has(t.node) && !t.split);
          if (!fresh.length) return null;
          const origins = tableOrigins(prev);

          const tr = newState.tr;
          let changed = false;
          for (const { pos, node } of fresh) {
            const style = styles()[node.attrs.tableStyle as string];
            if (!style) continue;
            const block = cellBlocks(node).find(b => origins.has(b));
            const origin = block && origins.get(block);
            if (origin && shapeOf(origin.node) === shapeOf(node)) continue;
            // setNodeMarkup keeps node sizes, so the collected positions stay valid. Rejoined
            // parts of a split table hold the whole one's paint.
            changed = (origin && !origin.split ? paintTable : settleTable)(tr, pos, style) || changed;
          }
          return changed ? tr : null;
        },
      }),
    ];
  },
});
