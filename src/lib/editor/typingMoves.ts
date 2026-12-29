// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { closeGroup } from './undo';

type Move = (tr: Transaction, state: EditorState) => boolean;

/** Moves the caret as `move` says; what follows is an undo step of its own. */
export function moveCaret(view: EditorView, move: Move): boolean {
  const { tr } = view.state;
  if (!view.editable || !move(tr, view.state)) return false;
  closeGroup(tr);
  view.dispatch(tr);
  return true;
}

/**
 * Text typed at a selected object goes where `move` puts the caret instead of taking the
 * object's place. The selection moves before the key's text is read or composed.
 */
export function typingMoves(move: Move): Plugin {
  const go = (view: EditorView): false => { moveCaret(view, move); return false; };
  return new Plugin({
    props: {
      handleDOMEvents: {
        keydown: (view, e) => (e.isComposing || e.keyCode === 229) && go(view),
        keypress: (view, e) => !!e.key && e.key.length === 1 && !((e.ctrlKey && !e.altKey) || e.metaKey) && go(view),
        compositionstart: go,
        // Text without a key (an emoji picker): the browser would still put it at the old place.
        beforeinput: (view, e) => {
          const text = e.data;
          if (e.inputType !== 'insertText' || !text || !moveCaret(view, move)) return false;
          e.preventDefault();
          const { from } = view.state.selection;
          const plain = () => view.state.tr.insertText(text).scrollIntoView();
          if (!view.someProp('handleTextInput', (f) => f(view, from, from, text, plain))) view.dispatch(plain());
          return true;
        },
      },
    },
  });
}
