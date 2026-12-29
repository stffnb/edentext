// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { STATE_RESTORED } from '../editor/undo';
import { setAiHostOff } from '../storage/ai.svelte';
import { setHostViewOnly, viewOnly } from '../storage/hostConfig.svelte';
import { restrictionMode } from '../storage/editRestriction.svelte';
import { spellController } from '../spell/controller';

// A tab joined through a read link (`#view=`) takes no input, greys editing controls
// (ReadGate), shows no squiggles and keeps the assistant off and the zones shut. Commands
// run even when not editable, so the filter refuses steps not from the shared doc.

let on = $state(false);

export const readingKey = new PluginKey('readOnly');

/** Whether this tab only reads: along in a session, or as its embedding host asked. */
export function reading(): boolean {
  return on || viewOnly();
}

/** Whether the text, its layout and its changes are held: a tab that only reads, or
 *  Restrict Editing in any mode (`comments`: apart from the one that allows those). What
 *  asks only the view (`isEditable`) misses comments and forms, whose view takes the caret. */
export function editsHeld(comments = false): boolean {
  const mode = restrictionMode();
  return reading() || (!!mode && !(comments && mode === 'comments'));
}

/** Asks the status bar to say why an edit did not happen (`App.svelte`). */
export const EDIT_REFUSED_EVENT = 'edentext-edit-refused';

/** `editsHeld` for a key or a double-click, which has no greyed control to show it. */
export function refusesEdit(): boolean {
  if (!editsHeld()) return false;
  window.dispatchEvent(new Event(EDIT_REFUSED_EVENT));
  return true;
}

export function setReading(editor: Editor, value: boolean): void {
  on = value;
  settle(editor);
}

/** An embedding host's `readOnly`. Its edits are refused by `EditRestriction`, whose mode
 *  it sets (`modeInForce`), so a session's updates and the host's `load` still go through. */
export function setViewOnly(editor: Editor, value: boolean): void {
  setHostViewOnly(value);
  settle(editor);
}

// Either reason keeps the tab read-only after the other has gone.
function settle(editor: Editor): void {
  setAiHostOff(reading());
  editor.setEditable(!reading());
  // The spell check drops or brings back its squiggles.
  spellController.refresh();
}

/** Refuses each transaction with steps that did not come from the shared doc. */
export const readOnlyFilter = () => new Plugin({
  key: readingKey,
  filterTransaction: (tr) => !tr.steps.length || !!tr.getMeta(ySyncPluginKey) || !!tr.getMeta(STATE_RESTORED),
});
