// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { NodeSelection, TextSelection, type EditorState, type Selection } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { CellSelection, TableMap, isInTable as cellsInTable, selectedRect as cellsRect } from '@tiptap/pm/tables';
import { Extension, commands as core, type CommandProps } from '@tiptap/core';
import { formatsOverParts, onTableParts } from './tableParts';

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

/** The ribbon's and menus' pickers save the selection's `from`/`to` and put it back before
 *  they apply. For cells selected (or a table selected whole) that is one cell, and a caret
 *  set anew loses its stored marks (a bold switched on), so the same range given back keeps
 *  the selection as it is. */
export const KeepCellSelection = Extension.create({
  name: 'keepCellSelection',
  addCommands() {
    return {
      ...formatsOverParts(),
      setTextSelection: (position) => (props) => {
        const sel = props.tr.selection;
        const range = typeof position === 'number' ? { from: position, to: position } : position;
        const kept = sel instanceof CellSelection || selectedTableNode(sel) != null || sel instanceof TextSelection;
        if (kept && range.from === sel.from && range.to === sel.to) return true;
        return core.setTextSelection(position)(props);
      },
    };
  },
});
