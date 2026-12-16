// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Focus mode's dimming (docs/architecture/views.md): the textblock holding the caret
// carries `pm-focus-current`, and editor.css fades every other one while `.paper` has
// `data-focus-dim`. A class only, so no line moves and no layout pass runs.
export const focusDimKey = new PluginKey<boolean>('focusDim');

export const FocusDim = Extension.create({
  name: 'focusDim',

  addProseMirrorPlugins() {
    return [
      new Plugin<boolean>({
        key: focusDimKey,
        state: {
          init: () => false,
          apply: (tr, on) => tr.getMeta(focusDimKey) ?? on,
        },
        props: {
          decorations(state) {
            if (!focusDimKey.getState(state)) return null;
            const $head = state.selection.$head;
            if (!$head.parent.isTextblock || $head.depth === 0) return null;
            const from = $head.before();
            return DecorationSet.create(state.doc, [Decoration.node(from, from + $head.parent.nodeSize, { class: 'pm-focus-current' })]);
          },
        },
      }),
    ];
  },
});
