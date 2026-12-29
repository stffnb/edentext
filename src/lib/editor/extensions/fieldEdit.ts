// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { refusesEdit } from '../../collab/reading.svelte';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

// Editing a field in place: a double-click on a date, a cross-reference, a citation, a
// document-information field, a variable or conditional text, an index or an index entry (and the context menu's Edit Field…) opens its
// dialog filled from the node; `EventDialogs.svelte` and `App.svelte` listen.

export const EDIT_FIELD_EVENT = 'odf-edit-field';
export const EDITABLE_FIELDS = new Set(['dateTimeField', 'crossRef', 'bibliographyEntry', 'docInfoField', 'variableField', 'conditionalText', 'tableOfContents', 'indexEntry']);

export type EditFieldDetail = { pos: number; type: string };

export function editField(pos: number, type: string): void {
  if (!refusesEdit()) window.dispatchEvent(new CustomEvent<EditFieldDetail>(EDIT_FIELD_EVENT, { detail: { pos, type } }));
}

export const FieldEdit = Extension.create({
  name: 'fieldEdit',

  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('fieldEdit'),
      props: {
        handleDoubleClickOn(view, _pos, node, nodePos) {
          if (!view.editable || !EDITABLE_FIELDS.has(node.type.name)) return false;
          editField(nodePos, node.type.name);
          return true;
        },
      },
    })];
  },
});
