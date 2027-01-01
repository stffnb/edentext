// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { EditorState, TextSelection, type Command, type Transaction } from '@tiptap/pm/state';
import { CellSelection, TableMap, type Rect } from '@tiptap/pm/tables';
import { selectedRect, WHOLE_TABLE } from './tableSelection';
import { resetOuterLines } from './tableEdges';
import { HEADER_SHADE } from './tableHeaderRow';
import { inheritedTableRaw } from '../../utils/docxTableRaw';
import { isListNode } from './listStyle';
import { countOn, handStart, numberingIdAt } from './cellNumbering';

type PmCommand = (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean;

// prosemirror-tables maps the table's cells through every step of the transaction, so an
// insert after other steps of a chain runs on a transaction of its own and is replayed.
const apart = (insert: PmCommand): PmCommand => (state, dispatch) => {
  if (!dispatch) return insert(state);
  const { tr } = state;
  return insert(EditorState.create({ doc: tr.doc, selection: tr.selection }), (own) => {
    for (const step of own.steps) tr.step(step);
    dispatch(tr);
  });
};

/**
 * A row or column insert whose new cells take the look of the line they were inserted from
 * (fill, borders, the paragraph's attrs, the row's height), as in LibreOffice; not its formula,
 * whose cell names would still read the old line.
 */
export function inheritingInsert(insert: PmCommand, axis: 'row' | 'column', side: 'before' | 'after'): Command {
  return (state, dispatch) => {
    if (!dispatch || !insert(state)) return insert(state);
    // A chained state shows the inserts made so far only once its `tr` was read.
    void state.tr;
    const rect = selectedRect(state);
    return apart(insert)(state, (tr) => {
      const at = side === 'after' ? (axis === 'row' ? rect.bottom : rect.right) : (axis === 'row' ? rect.top : rect.left);
      inherit(tr, rect.tableStart, axis, at, side === 'after' ? at - 1 : at + 1);
      // The new cells may copy an outer line that is inside the table for them, and what was
      // outermost no longer is where they were put outside it.
      const first = (r: Rect) => (axis === 'row' ? r.top : r.left), last = (r: Rect) => (axis === 'row' ? r.bottom : r.right);
      const size = axis === 'row' ? rect.map.height : rect.map.width;
      const isNew = (r: Rect) => first(r) === at && last(r) === at + 1;
      resetOuterLines(tr, rect.table, rect.tableStart - 1, axis, (r, end) => isNew(r)
        || (end ? at === size && last(r) === at : at === 0 && first(r) === 1));
      resetOuterLines(tr, rect.table, rect.tableStart - 1, axis === 'row' ? 'column' : 'row', isNew);
      dispatch(tr);
    });
  };
}

/**
 * As many rows (columns) as a cell selection spans, as both word processors insert: each
 * insert lands beside the same selected band. A table selected by its handle is an object, not a band: one.
 * The caret goes into the first new line, in the column (row) it was in, ready to type there.
 */
export function insertLines(insert: PmCommand, axis: 'row' | 'column', side: 'before' | 'after') {
  return ({ state, tr, dispatch }: { state: EditorState; tr: Transaction; dispatch?: (tr: Transaction) => void }): boolean => {
    const one = inheritingInsert(insert, axis, side);
    if (!dispatch || !one(state)) return one(state);
    const rect = selectedRect(state);
    const whole = !!tr.getMeta(WHOLE_TABLE);
    const count = state.selection instanceof CellSelection && !whole ? (axis === 'row' ? rect.bottom - rect.top : rect.right - rect.left) : 1;
    // A chained state reads the shared transaction, so each pass sees the one before.
    for (let i = 0; i < count; i++) one(state, dispatch);
    if (!whole) {
      const map = TableMap.get(tr.doc.nodeAt(rect.tableStart - 1)!);
      const [line, column] = axis === 'row' ? [side === 'after' ? rect.bottom : rect.top, rect.left] : [rect.top, side === 'after' ? rect.right : rect.left];
      tr.setSelection(TextSelection.near(tr.doc.resolve(rect.tableStart + map.map[line * map.width + column] + 1)));
    }
    return true;
  };
}

/** The caret into the first cell of the row it is in. */
export function caretToRowStart(tr: Transaction): boolean {
  const { $from } = tr.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.spec.tableRole === 'row') tr.setSelection(TextSelection.near(tr.doc.resolve($from.start(d) + 1)));
  }
  return true;
}

function inherit(tr: Transaction, tableStart: number, axis: 'row' | 'column', line: number, source: number) {
  const table = tr.doc.nodeAt(tableStart - 1);
  if (!table) return;
  const map = TableMap.get(table);
  const row = axis === 'row';
  const cellsOf = (l: number) => Array.from({ length: row ? map.width : map.height }, (_, k) => table.nodeAt(map.map[row ? l * map.width + k : k * map.width + l])!);
  const isHeader = (l: number) => cellsOf(l).every((c) => c.type.name === 'tableHeader' || c.attrs.backgroundColor === HEADER_SHADE);
  // Below a header row (or right of a header column) the new line is body: copy the next one.
  if (source === 0 && line === 1 && 2 < (row ? map.height : map.width) && isHeader(0)) source = 2;
  if (row && source >= 0 && source < table.childCount) {
    let pos = tableStart;
    for (let i = 0; i < line; i++) pos += table.child(i).nodeSize;
    tr.setNodeMarkup(pos, null, { ...table.child(source).attrs, revMark: null, revFormat: null, docxSdt: null, docxRaw: inheritedTableRaw('row', table.child(source).attrs.docxRaw) });
  }
  const done = new Set<number>(), lists: [number, number][] = [];
  for (let k = 0; k < (row ? map.width : map.height); k++) {
    const cellPos = map.map[row ? line * map.width + k : k * map.width + line];
    const srcPos = map.map[row ? source * map.width + k : k * map.width + source];
    // A merged cell spanning the new line was only widened; it is not new.
    if (srcPos === undefined || cellPos === srcPos || done.has(cellPos)) continue;
    done.add(cellPos);
    const cell = table.nodeAt(cellPos)!;
    const src = table.nodeAt(srcPos)!;
    const { colspan: _c, rowspan: _r, colwidth: _w, revMark: _rev, formula: _f, ...look } = src.attrs;
    tr.setNodeMarkup(tableStart + cellPos, null, { ...cell.attrs, ...look, revFormat: null, docxSdt: null, docxRaw: inheritedTableRaw('cell', look.docxRaw) });
    const para = cell.firstChild;
    const from = src.firstChild;
    if (para && from && para.type === from.type) tr.setNodeMarkup(tableStart + cellPos + 1, null, { ...from.attrs, revMark: null, revFormat: null, docxSdt: null });
    else if (row && para && from && isListNode(from)) lists.push([cellPos + 1, srcPos + 1]);
  }
  const steps = tr.steps.length;
  for (const [at, from] of lists) {
    const map = tr.mapping.slice(steps);
    inheritList(tr, tableStart - 1, map.map(tableStart + at), map.map(tableStart + from));
  }
}


/** The new cell at `at` opens with an item of the list its source cell opens with. In a numbering
 *  it counts on, or takes the start over where it stands above the list that had it. */
function inheritList(tr: Transaction, tablePos: number, at: number, source: number) {
  const list = tr.doc.nodeAt(source)!, item = list.firstChild!, text = item.firstChild;
  if (!text?.isTextblock) return;
  const empty = text.type.create({ ...text.attrs, revMark: null, revFormat: null, docxSdt: null });
  const made = list.type.create({ ...list.attrs, joinPrev: false }, item.type.create({ ...item.attrs, joinPrev: false }, empty));
  const numbered = list.type.name === 'orderedList', id = numbered ? numberingIdAt(tr, tablePos, source) : '';
  const grown = made.nodeSize - tr.doc.nodeAt(at)!.nodeSize;
  tr.replaceWith(at, at + made.nodeSize - grown, made);
  if (!numbered) return;
  countOn(tr, at, id);
  if (at < source && !list.attrs.continueNumbering) handStart(tr, source + grown, at);
}
