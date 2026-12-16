// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';

// A text selection ending where no text goes (between blocks, a table's start or rows, as
// focus(pos) or setTextSelection leave one) moves into the nearest text: its DOM caret lies
// there too, and before a table the browser typed into the table's wrapper.
export const CaretInText = Extension.create({
  name: 'caretInText',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('caretInText'),
        appendTransaction(transactions, _oldState, newState) {
          const sel = newState.selection;
          if (!(sel instanceof TextSelection) || (sel.$anchor.parent.inlineContent && sel.$head.parent.inlineContent)) return null;
          if (!transactions.some((tr) => tr.selectionSet)) return null;
          const fixed = TextSelection.between(sel.$anchor, sel.$head);
          return fixed.eq(sel) ? null : newState.tr.setSelection(fixed);
        },
      }),
    ];
  },
});
