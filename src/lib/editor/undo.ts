// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EditorState, Transaction } from '@tiptap/pm/state';
import { closeHistory, isHistoryTransaction, redo, redoDepth, undo, undoDepth } from '@tiptap/pm/history';
import { changesText } from './shownChange';

// The body's undo, behind one interface: ProseMirror's history alone, Yjs's undo manager
// in a shared session (only the user's own edits go back there). Everything reading the
// history goes through the backend in use.
export type UndoBackend = {
  run(dir: 'undo' | 'redo', state: EditorState, dispatch?: (tr: Transaction) => void, tr?: Transaction): boolean;
  depths(state: EditorState): { undo: number; redo: number };
  /** An undo or redo itself, and a side store put back by one (STATE_RESTORED). */
  isUndoRedo(tr: Transaction): boolean;
  /** This transaction starts a step of its own. */
  closeGroup(tr: Transaction): void;
  /** The stacks' labels, oldest first, where the backend keeps them itself. */
  labels?(): { undo: string[]; redo: string[] };
  /** A document loaded: nothing before it can be undone. */
  reset?(): void;
};

// prosemirror-state's bit for a transaction that scrolls to its selection.
const UPDATED_SCROLL = 4;

/** Meta of a body transaction carrying the side stores an undo put back (`StateStep`s); `'edit'`
 *  where that is an edit of the user's own (a reply's Undo), which a shared session passes on. */
export const STATE_RESTORED = 'stateRestored';

export const pmUndo: UndoBackend = {
  run: (dir, state, dispatch, tr) => {
    const before = tr && { doc: tr.doc, selection: tr.selection };
    const done = (dir === 'undo' ? undo : redo)(state, dispatch);
    // A step putting back only a side store (a header's text, the page setup) or the layout
    // (columns, a section's start) leaves the text and caret as they were: it keeps the view.
    // The history builds on the command's `tr` and flags it; the flag has no public way out.
    if (done && dispatch && tr && before && !changesText(before, tr)) (tr as unknown as { updated: number }).updated &= ~UPDATED_SCROLL;
    return done;
  },
  depths: (state) => ({ undo: undoDepth(state), redo: redoDepth(state) }),
  isUndoRedo: (tr) => isHistoryTransaction(tr) || !!tr.getMeta(STATE_RESTORED),
  closeGroup: (tr) => { closeHistory(tr); },
};

let active: UndoBackend = pmUndo;
export const undoBackend = (): UndoBackend => active;
export function setUndoBackend(b: UndoBackend): void { active = b; }

export const isUndoRedo = (tr: Transaction): boolean => active.isUndoRedo(tr);
export const closeGroup = (tr: Transaction): void => active.closeGroup(tr);

/** Meta of an edit in several transactions that is one undo step. */
export const ONE_STEP = 'oneStep';
/** Puts transactions with the same `id` into one undo step: both histories keep what a
 *  composition did together. */
export const inStep = (tr: Transaction, id: number): Transaction => tr.setMeta('composition', id).setMeta(ONE_STEP, true);
