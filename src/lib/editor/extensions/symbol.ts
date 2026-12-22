// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Mark, mergeAttributes } from '@tiptap/core';
import { isSymbolFont } from '../../utils/symbolFonts';

// A character the file names by a symbol font and a code in it (DOCX w:sym, text set in
// Wingdings): the text holds its Unicode equivalent, the mark what to write back. Exports
// compare the two (`markedPieces`), so a character typed over it is saved as typed.
export const SymbolMark = Mark.create({
  name: 'symbol',
  inclusive: false,

  addAttributes() {
    return {
      font: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-symbol-font') ?? '',
        renderHTML: (a: Record<string, unknown>) => ({ 'data-symbol-font': String(a.font) }),
      },
      char: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-symbol') ?? '',
        renderHTML: (a: Record<string, unknown>) => ({ 'data-symbol': String(a.char) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-symbol]' }];
  },

  // Symbol's Greek and operators are in every text font; the picture fonts' are not.
  renderHTML({ mark, HTMLAttributes }) {
    const picture = isSymbolFont(mark.attrs.font) && !/^symbol/i.test(mark.attrs.font);
    return ['span', mergeAttributes(HTMLAttributes, picture ? { class: 'dingbat' } : {}), 0];
  },
});
