// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';

// A block's own base direction (ODF style:writing-mode, Word w:bidi), overriding the
// page's (storage/writingMode.ts) — what a quoted Hebrew or Arabic paragraph in a
// left-to-right document needs. `dir` on the element is the whole rendering: it resolves
// the bidi run order and `text-align: start` follows it, so an unaligned block flips.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockDirection: {
      /** 'ltr'/'rtl' pin the direction; null falls back to the page's. */
      setTextDirection: (dir: 'ltr' | 'rtl' | null) => ReturnType;
    };
  }
}

const rtlIn = new WeakMap<PMNode, boolean>();

/** Whether a block in `node` runs right to left, one in a text box too. Kept per node, so an
 *  edit reads only the blocks it changed. */
export function hasRtlBlock(node: PMNode): boolean {
  let found = rtlIn.get(node);
  if (found === undefined) {
    found = node.attrs.dir === 'rtl' || node.children.some((n) => !n.isText && hasRtlBlock(n));
    rtlIn.set(node, found);
  }
  return found;
}

export const TextDirection = Extension.create({
  name: 'blockDirection',

  addOptions() {
    return {
      types: ['paragraph', 'heading'] as string[],
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: [...this.options.types, 'note', 'tableOfContents'],
        attributes: {
          dir: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const d = element.getAttribute('dir');
              return d === 'rtl' || d === 'ltr' ? d : null;
            },
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.dir === 'rtl' || attributes.dir === 'ltr' ? { dir: String(attributes.dir) } : {},
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setTextDirection: (dir) => ({ commands }) =>
        this.options.types
          .map((type) => commands.updateAttributes(type, { dir }))
          .some((r) => r),
    };
  },
});
