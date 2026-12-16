// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { LINK_CARRIERS } from '../../utils/linkedSections';

// The source of a linked section (`utils/linkedSections.ts`) on each of its top-level blocks:
// a run of blocks naming one source is one section. Shown as a thin bar in the left margin;
// Update Link (context menu) replaces the run with the source's current text.
export const LinkedSection = Extension.create({
  name: 'linkedSection',

  addGlobalAttributes() {
    return [{
      types: [...LINK_CARRIERS],
      attributes: {
        linkSource: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-link-source') || null,
          renderHTML: (attrs) => (attrs.linkSource ? { 'data-link-source': attrs.linkSource, title: attrs.linkSource } : {}),
        },
      },
    }];
  },
});

/** Asks the app to refresh the linked section at the caret from its source. */
export const UPDATE_LINK_EVENT = 'edentext:update-link';

/** The source of the linked section the caret's top-level block belongs to, else null. */
export function linkAtCaret(state: { selection: { $from: { depth: number; node: (d: number) => { attrs: Record<string, unknown> } } } }): string | null {
  const { $from } = state.selection;
  if ($from.depth < 1) return null;
  const href = $from.node(1).attrs.linkSource;
  return typeof href === 'string' && href ? href : null;
}
