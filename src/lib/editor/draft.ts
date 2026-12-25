// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A dialog's collected changes: one step per field, run on a copy for what the fields show
// and on the document in one transaction once applied.

import type { ChainedCommands, Editor } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import type { ShownView } from '../utils/selectionFormat';
import { closeGroup } from './undo';

export type DraftStep = (chain: ChainedCommands) => ChainedCommands;

const run = (chain: ChainedCommands, steps: DraftStep[]) => steps.reduce((c, step) => step(c), chain);

/** The editor as it would be with the steps applied to its present selection. */
export function draftView(editor: Editor, steps: DraftStep[]): ShownView {
  if (!steps.length) return editor.view;
  let made: Transaction = editor.state.tr;
  run(editor.chain(), steps).command(({ tr }) => { made = tr.setMeta('preventDispatch', true); return true; }).run();
  return { state: { doc: made.doc, selection: made.selection }, dom: editor.view.dom, nodeDOM: (pos) => editor.view.nodeDOM(pos) };
}

/** Applies the steps as one undo step; `focus` hands the keys back to the text. */
export function applyDraft(editor: Editor, steps: DraftStep[], focus: boolean): void {
  const chain = editor.chain().command(({ tr }) => { closeGroup(tr); return true; });
  run(focus ? chain.focus() : chain, steps).run();
}
