// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { NodeSelection, Plugin, TextSelection, type EditorState, type Selection, type Transaction } from '@tiptap/pm/state';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { CellSelection, TableMap, isInTable as cellsInTable, selectedRect as cellsRect } from '@tiptap/pm/tables';
import { AttrStep, ReplaceStep } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { isUndoRedo } from '../undo';
import { Extension, commands as core, type CommandProps } from '@tiptap/core';
import { onTableParts } from './tableParts';
import { emptyMarkOf, endMarkOf, setEmptyMark } from '../emptyMark';

// A table selected whole (the move handle's node selection) is, for every table command and
// toolbar state, all of its cells selected: prosemirror-tables reads a cell around the
// selection's head, which lies after the table, or in the cell of an outer one.

/** The position of the table the selection holds as a node, or null. */
export function selectedTableNode(sel: Selection): number | null {
  return sel instanceof NodeSelection && sel.node.type.spec.tableRole === 'table' ? sel.from : null;
}

/** Every cell of the table at `pos`, as one cell selection. */
export function allCells(doc: PMNode, pos: number): CellSelection {
  const map = TableMap.get(doc.nodeAt(pos)!);
  return CellSelection.create(doc, pos + 1 + map.map[0], pos + 1 + map.map[map.map.length - 1]);
}

/** The state as table commands should read it: a table node selection becomes all its cells. */
export function cellsView<S extends EditorState>(state: S): S {
  const pos = selectedTableNode(state.selection);
  if (pos == null) return state;
  return Object.create(state, { selection: { value: allCells(state.doc, pos) } }) as S;
}

export const isInTable = (state: EditorState) => cellsInTable(cellsView(state));
export const selectedRect = (state: EditorState) => cellsRect(cellsView(state));

type Command = (props: CommandProps) => boolean;

/** Transaction meta set while `onCells` runs a command over a table selected whole. */
export const WHOLE_TABLE = 'tableSelectedWhole';

/** Runs a command over all cells of a table selected whole, then selects the table again;
 *  a table cut in parts is one table to it. */
export function onCells(command: Command): Command {
  return onTableParts((props) => {
    const { tr } = props;
    const pos = selectedTableNode(tr.selection);
    if (pos == null) return command(props);
    const steps = tr.steps.length;
    tr.setSelection(allCells(tr.doc, pos));
    // A command's chained state reads the transaction's selection again on `tr`.
    void props.state.tr;
    const whole = tr.getMeta(WHOLE_TABLE);
    tr.setMeta(WHOLE_TABLE, true);
    const done = command(props);
    tr.setMeta(WHOLE_TABLE, whole);
    const at = tr.mapping.slice(steps).map(pos, -1);
    const sel = tr.selection;
    const same = !done || (sel instanceof CellSelection && sel.$anchorCell.before(sel.$anchorCell.depth - 1) === at);
    if (same && tr.doc.nodeAt(at)?.type.spec.tableRole === 'table') tr.setSelection(NodeSelection.create(tr.doc, at));
    return done;
  });
}

/** `onCells` over every command of an extension's `addCommands` record. */
export function onCellsAll<T extends Record<string, (...args: never[]) => Command>>(commands: T): T {
  return Object.fromEntries(Object.entries(commands).map(([name, make]) => [name, (...args: never[]) => onCells(make(...args))])) as T;
}

/** The selected cells whose content the edit replaces, by position before it; null where a step
 *  does anything else (a deleted row, merged cells). */
export function editedCells(tr: Transaction, sel: CellSelection): Set<number> | null {
  const cells: number[] = [], edited = new Set<number>();
  sel.forEachCell((_node, pos) => cells.push(pos));
  for (const [i, step] of tr.steps.entries()) {
    // A paste over a cell's formula takes that from the cell.
    if (step instanceof AttrStep && step.attr === 'formula' && tr.getMeta(PASTED_CELLS)) continue;
    if (!(step instanceof ReplaceStep)) return null;
    const cell = cells.find((pos) => {
      const at = tr.mapping.slice(0, i).map(pos), now = tr.docs[i].nodeAt(at);
      return /cell/.test(now?.type.spec.tableRole ?? '') && step.from > at && step.to > step.from && step.to < at + now!.nodeSize;
    });
    if (cell === undefined) return null;
    edited.add(cell);
  }
  return edited;
}

/** On a paste over selected cells: it replaces the cells themselves, or all they hold. */
export const PASTED_CELLS = 'pastedCells';

// Emptied or written over, a cell keeps the format of its last paragraph, as its end mark does
// in both word processors: a column of figures stays aligned right, a bold one bold. The edit
// leaves a default paragraph; pasted text with a format of its own keeps that.
function keepCellFormat(transactions: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  const sel = old.selection, edit = transactions.find((t) => t.docChanged);
  if (!(sel instanceof CellSelection) || !edit || edit.before !== old.doc || transactions.some((t) => isUndoRedo(t) || t.getMeta(ySyncPluginKey))) return null;
  if (!edit.getMeta(PASTED_CELLS) && !editedCells(edit, sel)) return null;
  const before = sel.$anchorCell.node(-1), start = sel.$anchorCell.start(-1), table = state.doc.nodeAt(start - 1);
  if (table?.type !== before.type) return null;
  const was = TableMap.get(before), map = TableMap.get(table), tr = state.tr;
  sel.forEachCell((cell, pos) => {
    const { left, top } = was.findCell(pos - start);
    let last = cell.lastChild!;
    if (left >= map.width || top >= map.height) return;
    const at = start + map.map[top * map.width + left] + 1, now = tr.doc.nodeAt(at);
    // Only text goes on in that paragraph: a list or a picture's frame stands on its own.
    if (now?.type.name !== 'paragraph' || !tr.doc.nodeAt(at - 1)!.lastChild!.isTextblock || !now.hasMarkup(now.type, now.type.create().attrs)) return;
    if (last.isTextblock) {
      const attrs = { ...last.attrs, revMark: null, revFormat: null };
      if (!now.hasMarkup(last.type, attrs)) tr.setNodeMarkup(at, last.type, attrs);
    }
    while (last.lastChild && !last.isTextblock) last = last.lastChild;
    if (last.isTextblock && !edit.getMeta(PASTED_CELLS)) setEmptyMark(tr, at, endMarkOf(last));
  });
  return tr.docChanged ? tr : null;
}

// Text typed over selected cells goes on in the format of the first character it replaces, as
// over text selected in a paragraph, or after text a recorded edit struck in that of its end;
// a paste brings its own. The text lands in the head cell.
function typedOverCells(view: EditorView, _from: number, _to: number, text: string): boolean {
  const { selection: sel, storedMarks, tr } = view.state;
  if (!(sel instanceof CellSelection) || storedMarks) return false;
  let marks: readonly Mark[] | null = null, struck: readonly Mark[] | null = null;
  view.state.doc.nodesBetween(sel.ranges[0].$from.pos, sel.ranges[0].$to.pos, (node) => {
    if (!marks && node.isText && node.marks.some((m) => m.type.name === 'deletion')) struck = node.marks;
    else if (!marks && node.isText) marks = node.marks;
    else if (!marks && node.isTextblock && !node.content.size) marks = emptyMarkOf(node);
    return !marks;
  });
  const kept = (marks ?? struck ?? [] as readonly Mark[]).filter((m) => m.type.spec.inclusive !== false && !REVISION_MARKS.has(m.type.name));
  // Stored marks last only at a caret, so the text goes in with them.
  if (kept.length) view.dispatch(tr.setStoredMarks(kept).insertText(text).scrollIntoView());
  return kept.length > 0;
}
const REVISION_MARKS = new Set(['insertion', 'deletion', 'formatChange']);

/** The ribbon's and menus' pickers save the selection's `from`/`to` and put it back before
 *  they apply. Of several ranges (cells, frames, a block) that is one, and a caret set anew
 *  loses its stored marks (a bold switched on), so the same range given back keeps the
 *  selection as it is. */
export const KeepCellSelection = Extension.create({
  name: 'keepCellSelection',
  addProseMirrorPlugins: () => [new Plugin({ appendTransaction: keepCellFormat, props: { handleTextInput: typedOverCells } })],
  addCommands() {
    return {
      setTextSelection: (position) => (props) => {
        const sel = props.tr.selection;
        const range = typeof position === 'number' ? { from: position, to: position } : position;
        const kept = sel.ranges.length > 1 || sel instanceof CellSelection || selectedTableNode(sel) != null || sel instanceof TextSelection;
        if (kept && range.from === sel.from && range.to === sel.to) return true;
        return core.setTextSelection(position)(props);
      },
    };
  },
});
