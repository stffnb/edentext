// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A dialog's collected changes: one step per field, run on a copy for what the fields show
// and on the document in one transaction once applied.

import type { ChainedCommands, Editor } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Mark } from '@tiptap/pm/model';
import type { ShownView } from '../utils/selectionFormat';
import { caretMarks } from './styleToggle';
import { repeatWhole } from './repeat';
import { closeGroup } from './undo';

export type DraftStep = (chain: ChainedCommands) => ChainedCommands;

const run = (chain: ChainedCommands, steps: DraftStep[]) => steps.reduce((c, step) => step(c), chain);

/** The editor as it would be with the steps applied to its present selection. */
export function draftView(editor: Editor, steps: DraftStep[]): ShownView & { state: EditorState } {
  if (!steps.length) return editor.view;
  let made: Transaction = editor.state.tr;
  run(editor.chain(), steps).command(({ tr }) => { made = tr.setMeta('preventDispatch', true); return true; }).run();
  const state = Object.create(editor.state, { doc: { value: made.doc }, selection: { value: made.selection }, storedMarks: { value: made.storedMarks } }) as EditorState;
  return { state, dom: editor.view.dom, nodeDOM: (pos) => editor.view.nodeDOM(pos) };
}

/** Whether a draft changes anything: the document, or what is typed next at a caret. */
export const draftChanges = (was: EditorState, now: EditorState): boolean =>
  !now.doc.eq(was.doc) || (now.selection.empty && !Mark.sameSet(caretMarks(now), caretMarks(was)));

/** The steps of a draft in the order they were made, each under its field's key. */
export type KeyedSteps<S> = { key: string; step: S }[];

/** Adds a field's step, in place of its earlier one unless `more`. The key's steps go once
 *  the field, as `shows` reads it, shows what it does without them. */
export function addStep<S>(steps: KeyedSteps<S>, key: string, step: S, shows: (steps: KeyedSteps<S>) => unknown, more = false): KeyedSteps<S> {
  const without = steps.filter((s) => s.key !== key);
  const next = [...(more ? steps : without), { key, step }];
  // An undefined value (a mixed selection) is told from null, which JSON would not.
  const text = (list: KeyedSteps<S>) => JSON.stringify([shows(list)], (_k, v) => (v === undefined ? '\0mixed' : v));
  return text(next) === text(without) ? without : next;
}

/** Applies the steps as one undo step; `focus` hands the keys back to the text. */
export function applyDraft(editor: Editor, steps: DraftStep[], focus: boolean): void {
  const chain = editor.chain().command(({ tr }) => { closeGroup(tr); return true; });
  run(focus ? chain.focus() : chain, steps).command(({ tr }) => { if (steps.length > 1) repeatWhole(tr); return true; }).run();
}
