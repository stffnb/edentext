// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import HardBreakBase from '@tiptap/extension-hard-break';

/** The sides a DOCX break may ask to be clear of a floating object. */
export const BREAK_CLEAR = /^(left|right|all)$/;

// The line break; `clear` is DOCX's w:clear, carried to its next save and not drawn.
export const HardBreak = HardBreakBase.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      clear: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-clear'),
        renderHTML: (attrs: Record<string, unknown>) => (attrs.clear ? { 'data-clear': String(attrs.clear) } : {}),
      },
    };
  },
});
