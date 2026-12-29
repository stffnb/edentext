// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state';

/** Chromium, where a composition whose text is redrawn under it is written a second time. */
export const redrawDoubles = /Chrome\/\d/.test(navigator.userAgent);
const android = /Android \d/.test(navigator.userAgent);

// A Backspace that takes more than text of one block: at a block's start, over several blocks,
// cells or an object. The browser's own rebuilds the joined line with its looks as formatting.
function acrossBlocks({ selection: sel }: EditorState): boolean {
  if (!(sel instanceof TextSelection)) return true;
  return sel.empty ? sel.$from.parentOffset === 0 : !sel.$from.sameParent(sel.$to);
}

// The last letter typed before an object that opens or follows another: the browser puts a
// line break in its place. The text's start, or null.
function lastLetter({ selection: { $from, empty } }: EditorState): number | null {
  const { nodeBefore: before, nodeAfter: after } = $from;
  if (!empty || !before?.isText || !after || after.isText || [...before.text!].length > 1) return null;
  return $from.pos - before.nodeSize;
}

/**
 * What a phone's keyboard sends otherwise than a desktop's. Android names no key: Backspace
 * comes as `deleteContentBackward` alone, and every word is a composition.
 */
export const SoftKeyboard = Extension.create({
  name: 'softKeyboard',

  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handleDOMEvents: {
          beforeinput(view, event) {
            if (!android || event.inputType !== 'deleteContentBackward' || !event.cancelable || view.composing || !view.editable) return false;
            const letter = lastLetter(view.state);
            if (letter === null && !acrossBlocks(view.state)) return false;
            event.preventDefault();
            if (letter !== null) {
              view.dispatch(view.state.tr.delete(letter, view.state.selection.from).scrollIntoView());
              return true;
            }
            const key = new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true } as KeyboardEventInit);
            if (!view.someProp('handleKeyDown', (f) => f(view, key)) && !view.state.selection.empty) view.dispatch(view.state.tr.deleteSelection().scrollIntoView());
            return true;
          },
        },
      },
    })];
  },
});
