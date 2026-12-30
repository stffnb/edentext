// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A table's outer lines stand on its cells, as both importers read them. When rows or columns
// change places, a line only the outermost one has stays at the table's edge. A table style
// paints its own again (tableStyle.ts).

import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { TableMap, type Rect } from '@tiptap/pm/tables';
import { headerRowCount } from '../../utils/headerRows';
import { parseBorderAttr } from './tableCellBorders';

const SIDES = { row: ['borderTop', 'borderBottom'], column: ['borderLeft', 'borderRight'] } as const;
type Axis = keyof typeof SIDES;

// An unset border is the editor's thin grid line.
const width = (value: unknown) => {
  const line = parseBorderAttr(value as string | null);
  return line === 'none' ? 0 : line?.widthPt ?? 0.5;
};

/** Puts the outer lines of `was` back at the edges of the table now at `pos`, its rows (below
 *  the header) or columns in a new order. With merged cells the places tell. */
export function keepOuterLines(tr: Transaction, was: PMNode, pos: number, axis: Axis): void {
  if (was.attrs.tableStyle) return;
  if (was.children.some((row) => row.children.some((c) => (c.attrs.rowspan ?? 1) > 1 || (c.attrs.colspan ?? 1) > 1))) return resetOuterLines(tr, was, pos, axis, () => true);
  const head = axis === 'row' ? Math.max(was.firstChild?.firstChild?.type.name === 'tableHeader' ? 1 : 0, headerRowCount(was.attrs.repeatHeader, was.childCount)) : 0;
  const units = axis === 'row' ? was.children.slice(head).map((row) => row.children)
    : was.firstChild!.children.map((_c, i) => was.children.map((row) => row.child(i)));
  if (units.length < 2) return;
  SIDES[axis].forEach((side, end) => {
    const values = units.map((cells) => (cells.every((c) => c.attrs[side] === cells[0].attrs[side]) ? cells[0].attrs[side] as unknown : undefined));
    const [edge] = values.splice(end ? -1 : 0, 1), [inner] = values;
    if (edge === undefined || inner === undefined || edge === inner || values.some((v) => v !== inner)) return;
    if (units.length === 2 && width(edge) <= width(inner)) return;
    const outer = end ? units.length - 1 : 0, start = pos + 1;
    tr.doc.nodeAt(pos)!.forEach((row, rowAt, r) => row.forEach((cell, cellAt, c) => {
      if (r < head) return;
      const value = (axis === 'row' ? r - head : c) === outer ? edge : inner;
      if (cell.attrs[side] !== value) tr.setNodeAttribute(start + rowAt + 1 + cellAt, side, value);
    }));
  });
}

// Each cell once, with the place it covers and the first and last row (column) of that.
function spans(table: PMNode, axis: Axis): { cell: PMNode; pos: number; at: Rect; ends: [number, number] }[] {
  const map = TableMap.get(table);
  return [...new Set(map.map)].map((pos) => {
    const r = map.findCell(pos);
    return { cell: table.nodeAt(pos)!, pos, at: r, ends: axis === 'row' ? [r.top, r.bottom - 1] : [r.left, r.right - 1] };
  });
}

// The outer line of each side of `axis` and the line inside the table; null where they are no
// different, or where the outer one is on this side alone (a total's double line stays on it).
function linesOf(table: PMNode, axis: Axis): ({ edge: unknown; inner: unknown } | null)[] {
  const size = { row: table.childCount, column: TableMap.get(table).width };
  const outerOf = (a: Axis, end: number): unknown => {
    const at = spans(table, a).filter((c) => c.ends[end] === (end ? size[a] - 1 : 0));
    return at.every((c) => c.cell.attrs[SIDES[a][end]] === at[0].cell.attrs[SIDES[a][end]]) ? at[0].cell.attrs[SIDES[a][end]] : undefined;
  };
  const other = axis === 'row' ? 'column' : 'row';
  const across = [outerOf(other, 0), outerOf(other, 1)];
  const head = axis === 'row' ? Math.max(table.firstChild?.firstChild?.type.name === 'tableHeader' ? 1 : 0, headerRowCount(table.attrs.repeatHeader, table.childCount)) : 0;
  const innerOf = (a: Axis, end: number, from: number) => spans(table, a)
    .filter((c) => c.ends[end] >= from && c.ends[end] !== (end ? size[a] - 1 : 0)).map((c) => c.cell.attrs[SIDES[a][end]] as unknown);
  return [0, 1].map((end) => {
    const edge = outerOf(axis, end);
    if (edge === undefined || (outerOf(axis, 1 - end) !== edge && across.some((v) => v !== edge))) return null;
    const lines = [innerOf(axis, end, head), innerOf(axis, end, 0), innerOf(other, 0, 0)].find((l) => l.length) ?? [];
    const inner = lines.find((v) => lines.filter((x) => x === v).length > lines.length / 2);
    return inner === undefined || inner === edge ? null : { edge, inner };
  });
}

/** Rows (columns) came into the table at `pos` or left it since `was`: the outer lines of `was`
 *  go to the outermost cells, and a cell `inside` names, by its place and the side (0 the start),
 *  gets the inner line instead of an outer one it has within the table. */
export function resetOuterLines(tr: Transaction, was: PMNode, pos: number, axis: Axis, inside: (at: Rect, end: number) => boolean = () => false): void {
  const table = tr.doc.nodeAt(pos);
  if (was.attrs.tableStyle || table?.type !== was.type) return;
  const size = axis === 'row' ? table.childCount : TableMap.get(table).width;
  linesOf(was, axis).forEach((line, end) => {
    const side = SIDES[axis][end];
    if (line) for (const { cell, pos: cellPos, at, ends } of spans(table, axis)) {
      const value = ends[end] === (end ? size - 1 : 0) ? line.edge
        : cell.attrs[side] === line.edge && inside(at, end) ? line.inner : cell.attrs[side];
      if (value !== cell.attrs[side]) tr.setNodeAttribute(pos + 1 + cellPos, side, value);
    }
  });
}
