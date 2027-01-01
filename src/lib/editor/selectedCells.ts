// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { CommandManager, type AnyExtension, type CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Selection, TextSelection, type EditorState } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { numberingLook } from '../utils/orderedListTypes';
import { countOn, numberingIdAt } from './extensions/cellNumbering';

// A cell selection's own `$from`/`$to` span one of its cells. Commands and readers built on
// them (every list command) take the selected cells one by one, each as its text selected.

const FLOW = new Set(['paragraph', 'heading', 'bulletList', 'orderedList']);

/** The text of each selected cell in reading order, in several stretches around a table in it. */
function* cellTexts(doc: PMNode, sel: CellSelection): Generator<TextSelection> {
  const cells: number[] = [];
  sel.forEachCell((_cell, pos) => cells.push(pos));
  for (const pos of cells) {
    const cell = doc.nodeAt(pos)!;
    let at = pos + 1, from = at;
    for (let i = 0; i <= cell.childCount; i++) {
      const child = i < cell.childCount ? cell.child(i) : null;
      if (!child || !FLOW.has(child.type.name)) {
        const start = at > from && Selection.findFrom(doc.resolve(from), 1, true), end = start && Selection.findFrom(doc.resolve(at), -1, true);
        if (start && end) yield TextSelection.create(doc, start.from, end.to);
        from = at + (child?.nodeSize ?? 0);
      }
      at += child?.nodeSize ?? 0;
    }
  }
}

/** The state as seen from each selected cell; the state itself for any other selection. */
export function* cellStates<S extends EditorState>(state: S): Generator<S> {
  if (!(state.selection instanceof CellSelection)) return yield state;
  for (const selection of cellTexts(state.doc, state.selection)) yield Object.create(state, { selection: { value: selection } }) as S;
}

export function everyCell(state: EditorState, test: (cell: EditorState) => boolean): boolean {
  let any = false;
  for (const cell of cellStates(state)) if (any = true, !test(cell)) return false;
  return any;
}

export function someCell(state: EditorState, test: (cell: EditorState) => boolean): boolean {
  for (const cell of cellStates(state)) if (test(cell)) return true;
  return false;
}

type Run = (props: CommandProps) => boolean;
type Makers = Record<string, (...args: never[]) => Run>;

/** Runs a command on `selection` in a transaction of its own and adds that to `tr`: a lift reads
 *  the step maps before its own as its own. Its state keeps the plugins' (the style sheet). */
function runOn(run: Run, { tr, editor, view, dispatch }: CommandProps, selection: Selection): boolean {
  const now = editor.state;
  const state = Object.assign(Object.create(Object.getPrototypeOf(now)), now, { doc: tr.doc, selection, storedMarks: null }) as EditorState;
  const edit = state.tr, own = new CommandManager({ editor, state }).buildProps(edit, !!dispatch);
  own.view = view;
  if (!run(own)) return false;
  if (dispatch) for (const step of edit.steps) tr.step(step);
  return true;
}

/** Runs a command in each selected cell that `takes` it, as one edit that keeps the selection. */
const overCells = (run: Run, takes?: (cell: EditorState) => boolean): Run => (props) => {
  const { tr, dispatch } = props, sel = tr.selection;
  if (!(sel instanceof CellSelection)) return run(props);
  if (!dispatch) {
    for (const text of cellTexts(tr.doc, sel)) if (runOn(run, props, text)) return true;
    return false;
  }
  const steps = tr.steps.length;
  const texts = [...cellStates(props.state)].filter((s) => !takes || takes(s)).map((s) => s.selection);
  let done = false;
  for (const { from, to } of texts) {
    const map = tr.mapping.slice(steps);
    done = runOn(run, props, TextSelection.create(tr.doc, map.map(from), map.map(to))) || done;
  }
  const map = tr.mapping.slice(steps);
  tr.setSelection(CellSelection.create(tr.doc, map.map(sel.$anchorCell.pos), map.map(sel.$headCell.pos)));
  void props.state.tr; // a chained state reads its selection and document afresh here
  return done;
};

/** The selected cells' numbered lists of one look count on from the first of them, as the one
 *  list both word processors make of the selection. */
function countThrough({ tr }: CommandProps): void {
  const { selection } = tr;
  if (!(selection instanceof CellSelection)) return;
  const tablePos = selection.$anchorCell.before(-1);
  let look: string | null = null, first = 0, id: string | null = null;
  selection.forEachCell((cell, pos) => {
    let at: number | null = null;
    cell.forEach((child, offset) => { if (at == null && child.type.name === 'orderedList') at = pos + 1 + offset; });
    const list = at == null ? null : tr.doc.nodeAt(at);
    if (!list) return;
    if (look == null) [look, first] = [numberingLook(list.attrs), at!];
    else if (look === numberingLook(list.attrs)) countOn(tr, at!, id ??= numberingIdAt(tr, tablePos, first));
  });
}

const LIST_COMMANDS = new Set(`toggleBulletList toggleOrderedList setBulletChar setBulletImage setOrderedListType setListStyle
  indentListForward indentListBackward indentListMore indentListLess`.split(/\s+/));

/** Has an extension's list commands reach every selected cell (in place, as `withListParts`).
 *  `shows` tells whether a cell shows the kind a list button makes: the button takes the lists
 *  off where all do, else it gives the others one. */
export function withListsOverCells<T extends AnyExtension>(extension: T, shows: (state: EditorState, kind: 'bullet' | 'number') => boolean): T {
  const config = extension.config as { addCommands?: (this: unknown) => Makers };
  const make = config.addCommands;
  if (make) config.addCommands = function () {
    return Object.fromEntries(Object.entries(make.call(this)).map(([name, of]) => {
      if (!LIST_COMMANDS.has(name)) return [name, of];
      const kind = name === 'toggleBulletList' ? 'bullet' : name === 'toggleOrderedList' ? 'number' : null;
      if (!kind) return [name, (...args: never[]) => overCells(of(...args))];
      return [name, (...args: never[]) => (props: CommandProps) => {
        const off = !props.dispatch || shows(props.state, kind);
        const done = overCells(of(...args), (cell) => off || !shows(cell, kind))(props);
        if (done && !off && kind === 'number') countThrough(props);
        return done;
      }];
    }));
  };
  return extension;
}
