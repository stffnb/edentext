// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { CellSelection, TableMap, tableNodeTypes } from '@tiptap/pm/tables';
import { isInTable, selectedRect } from './tableSelection';
import { sameColumnsAttrs } from './columns';

// A table columnsFlow cut at a page is several tables, each in its own columns section and
// all but the first marked joinPrev. One table to the reader: its columns change in all.

export type TablePart = { pos: number; node: PMNode };

/** The tables of the body cut in parts, each with its parts in document order. */
export function cutTables(doc: PMNode): TablePart[][] {
  const out: TablePart[][] = [];
  let section: PMNode | null = null;
  doc.forEach((node, offset) => {
    if (node.type.name !== 'columns') { section = null; return; }
    const first = node.firstChild, last = section?.lastChild;
    if (first?.type.name === 'table' && first.attrs.joinPrev && last?.type === first.type && sameColumnsAttrs(section!, node)) {
      const open = out[out.length - 1];
      const before = offset - 1 - last.nodeSize;
      if (open?.[open.length - 1].pos === before) open.push({ pos: offset + 1, node: first });
      else out.push([{ pos: before, node: last }, { pos: offset + 1, node: first }]);
    }
    section = node;
  });
  return out;
}

const width = (table: PMNode) => TableMap.get(table).width;

type Axis = 'before' | 'after' | 'columns';

// The cells of `map` to stand on for a command at columns `left` to `right`: in a row where
// none reaches over the edges the command acts on, or null.
function cellsAt(map: TableMap, left: number, right: number, axis: Axis): [number, number] | null {
  for (let r = 0; r < map.height; r++) {
    const from = map.map[r * map.width + left], to = map.map[r * map.width + right - 1];
    if ((axis === 'after' || map.findCell(from).left === left) && (axis === 'before' || map.findCell(to).right === right)) {
      return [axis === 'after' ? to : from, axis === 'before' ? from : to];
    }
  }
  return null;
}

type Run = (props: CommandProps) => boolean;

const partsAt = (doc: PMNode, table: number) => cutTables(doc).find((t) => t.some((p) => p.pos === table));

/** A column command run on every part of the table the selection is in. */
export const onTableParts = (run: Run, axis: Axis): Run => (props) => {
  const { state, tr, dispatch } = props;
  if (!dispatch || !isInTable(state)) return run(props);
  const { tableStart, left, right, map } = selectedRect(state);
  const own = tableStart - 1;
  const parts = partsAt(tr.doc, own);
  if (!parts) return run(props);
  const from = tr.mapping.maps.length;
  const tableAt = (pos: number) => {
    const at = tr.mapping.slice(from).map(pos), node = tr.doc.nodeAt(at);
    return node?.type.name === 'table' ? { start: at + 1, map: TableMap.get(node) } : null;
  };
  if (!run(props)) return false;
  const kept = tr.selection, keptFrom = tr.mapping.maps.length;
  const inserts = axis === 'before' || axis === 'after';
  const times = inserts ? (tableAt(own)?.map.width ?? 0) - map.width : 1;
  for (const { pos } of parts.filter((p) => p.pos !== own)) {
    for (let i = 0; i < times; i++) {
      const part = tableAt(pos);
      const cells = part && cellsAt(part.map, left, right, axis);
      if (!cells) break;
      const [a, b] = cells.map((c) => part.start + c);
      tr.setSelection(inserts ? TextSelection.near(tr.doc.resolve(a + 1)) : CellSelection.create(tr.doc, a, b));
      void state.tr; // a chained state reads its selection and document afresh here
      if (!run(props)) break;
    }
  }
  tr.setSelection(kept.map(tr.doc, tr.mapping.slice(keptFrom)));
  return true;
};

/** Pasted cells widen one part: the rows of the others get as many empty ones at their end. */
export function levelTableParts(state: EditorState): Transaction | null {
  const adds: [number, number][] = [];
  for (const parts of cutTables(state.doc)) {
    const most = Math.max(...parts.map((p) => width(p.node)));
    for (const { pos, node } of parts) {
      const map = TableMap.get(node), short = most - map.width;
      if (!short || map.problems) continue;
      node.forEach((row, off) => adds.push([pos + 1 + off + row.nodeSize - 1, short]));
    }
  }
  if (!adds.length) return null;
  const tr = state.tr, cell = tableNodeTypes(state.schema).cell;
  for (const [at, n] of adds.reverse()) tr.insert(at, Array.from({ length: n }, () => cell.createAndFill()!));
  return tr;
}
