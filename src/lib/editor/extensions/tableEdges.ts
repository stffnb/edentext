// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A table's outer lines stand on its cells, as both importers read them. When rows or columns
// change places, a line only the outermost one has stays at the table's edge. A table style
// paints its own again (tableStyle.ts).

import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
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
 *  the header) or columns in a new order. Cells merged along the axis leave all as it is. */
export function keepOuterLines(tr: Transaction, was: PMNode, pos: number, axis: Axis): void {
  const span = axis === 'row' ? 'rowspan' : 'colspan';
  if (was.attrs.tableStyle || was.children.some((row) => row.children.some((c) => (c.attrs[span] ?? 1) > 1))) return;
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
