// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { overwriteOn } from '../overwrite.svelte';

/**
 * Overwrite mode: a typed character takes the place of the one after the caret, within
 * its paragraph's text (a line break, a field or the paragraph's end is not overwritten,
 * as in both word processors). A selection is replaced as always; so is an IME's text.
 * The next character goes first and the typing then runs its usual way, so AutoCorrect
 * and the input rules still see it; with recording on it is one replacing step.
 */
export const Overwrite = Extension.create({
  name: 'overwrite',

  addProseMirrorPlugins() {
    const recording = () => !!this.editor.extensionManager.extensions.find((e) => e.name === 'trackChanges')?.options.recording?.();
    return [
      new Plugin({
        props: {
          handleTextInput(view, from, to, text) {
            if (!overwriteOn() || from !== to || view.composing) return false;
            const $from = view.state.doc.resolve(from);
            const after = $from.nodeAfter;
            if (!after?.isText || !after.text) return false;
            // As many characters as were typed, by code point, none past this text node.
            const chars = Array.from(after.text).slice(0, Array.from(text).length).join('');
            if (!chars) return false;
            // Recording replays a removal a microtask later, past the typing: so the text
            // replaces the characters in one step, which it records as typing over them.
            if (recording()) {
              const tr = view.state.tr.insertText(text, from, from + chars.length);
              view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + text.length)));
              return true;
            }
            view.dispatch(view.state.tr.delete(from, from + chars.length));
            return false;
          },
        },
      }),
    ];
  },
});
