import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { overwriteOn } from '../overwrite.svelte';

/**
 * Overwrite mode: a typed character takes the place of the one after the caret, within
 * its paragraph's text (a line break, a field or the paragraph's end is not overwritten,
 * as in both word processors). A selection is replaced as always; so is an IME's text.
 * The next character goes first and the typing then runs its usual way, so AutoCorrect
 * and the input rules still see it.
 */
export const Overwrite = Extension.create({
  name: 'overwrite',

  addProseMirrorPlugins() {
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
            if (chars) view.dispatch(view.state.tr.delete(from, from + chars.length));
            return false;
          },
        },
      }),
    ];
  },
});
