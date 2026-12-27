// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { EditorView } from '@tiptap/pm/view';
import { refreshCrossRefs } from './crossReference';
import { refreshDocInfo } from './docInfoField';
import { refreshUserFields } from './userFields';
import { renumberCaptions } from './caption';
import { dateTimeFieldText, type DateTimeFieldAttrs } from './dateTimeField';
import { editorModule } from '../../modules';

// Update Fields (F9, References ▸ Update all fields): every index regenerates, every
// cross-reference resolves again, every automatic date/time shows the moment now and
// every title, author or file name field, variable and conditional text the document's
// current value.
// Nothing is written where nothing changed, so it is safe to press at any time.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    updateFields: {
      updateFields: () => ReturnType;
    };
  }
}

// An automatic date/time stores no text, only its format: its DOM is all there is to renew.
// A leaf atom's DOM changes are ignored by the view, so this costs no transaction.
function renewDateTimes(view: EditorView): void {
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'dateTimeField') return !node.isInline;
    if (node.attrs.fixed) return false;
    const dom = view.nodeDOM(pos);
    const text = dateTimeFieldText(node.attrs as DateTimeFieldAttrs);
    if (dom && dom.textContent !== text) dom.textContent = text;
    return false;
  });
}

export const UpdateFields = Extension.create({
  name: 'updateFields',

  addCommands() {
    return {
      updateFields:
        () =>
        ({ editor, dispatch }) => {
          if (!dispatch) return true;
          // Deferred: the index update dispatches through its node views, outside this command.
          queueMicrotask(() => {
            if (editor.isDestroyed) return;
            renumberCaptions(editor.view);
            if ('updateIndexes' in editor.commands) editor.commands.updateIndexes('all');
            refreshCrossRefs(editor);
            renewDateTimes(editor.view);
            refreshDocInfo(editor);
            refreshUserFields(editor);
            editorModule?.updateFields?.();
          });
          return true;
        },
    };
  },
});
