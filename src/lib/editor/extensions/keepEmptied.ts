// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { isUndoRedo } from '../undo';

/** TipTap makes a document plain where an edit empties it with all its text selected. What an
 *  undo, a redo or another client leaves (an empty list or heading) is what stands there. */
export const KeepEmptied = Extension.create({
  name: 'keepEmptied',
  dispatchTransaction({ transaction, next }) {
    if (isUndoRedo(transaction) || transaction.getMeta(ySyncPluginKey)) transaction.setMeta('preventClearDocument', true);
    next(transaction);
  },
});
