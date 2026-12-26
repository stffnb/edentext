// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';

/**
 * Text over a selection across blocks that comes without a key press (emoji picker, dictation,
 * a character the layout has no key for). ProseMirror replaces such a selection itself only on
 * a key press; the browser's own replacement rebuilds the joined line's nodes from their HTML,
 * where a chart is only its picture.
 */
export const TypeOver = Extension.create({
  name: 'typeOver',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            beforeinput(view, event) {
              const { selection: sel } = view.state, text = event.data;
              if (event.inputType !== 'insertText' || !text || view.composing || !view.editable) return false;
              if (!(sel instanceof TextSelection) || sel.$from.sameParent(sel.$to)) return false;
              event.preventDefault();
              const plain = () => view.state.tr.insertText(text).scrollIntoView();
              if (!view.someProp('handleTextInput', (f) => f(view, sel.from, sel.to, text, plain))) view.dispatch(plain());
              return true;
            },
          },
        },
      }),
    ];
  },
});
