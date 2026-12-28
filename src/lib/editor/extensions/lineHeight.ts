// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { LINE_SPACING, lineSpacingDeclarations } from '../../styles/styleSheet';

// A line spacing is proportional to the font's natural line height, not to the font
// size like CSS unitless line-height. The factor rides as a variable editor.css
// multiplies by the block's own natural line height (blockFontSize.ts).

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    lineHeight: {
      setLineHeight: (lineHeight: string) => ReturnType;
      unsetLineHeight: () => ReturnType;
    };
  }
}

export const LineHeight = Extension.create({
  name: 'lineHeight',

  addOptions() {
    return {
      types: ['paragraph', 'heading'] as string[],
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: [...this.options.types, 'note'],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const v = element.getAttribute('data-line-height') ?? '';
              return LINE_SPACING.test(v) ? v : null;
            },
            // A factor editor.css multiplies by the block's font's natural line height,
            // which is what a proportional spacing is proportional to — or a fixed height.
            renderHTML: (attributes: Record<string, unknown>) => {
              const raw = String(attributes.lineHeight ?? '');
              if (!LINE_SPACING.test(raw)) return {};
              return {
                'data-line-height': raw,
                style: lineSpacingDeclarations(raw).join('; '),
              };
            },
          },
          // Off the page's line grid (Word's w:snapToGrid="0", ODF's
          // style:snap-to-layout-grid="false"); null follows the grid.
          snapToGrid: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-snap-to-grid') === 'false' ? false : null,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.snapToGrid === false ? { 'data-snap-to-grid': 'false' } : {},
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setLineHeight: (lineHeight: string) => ({ commands }) => {
        return this.options.types
          .map((type) => commands.updateAttributes(type, { lineHeight }))
          .some((r) => r);
      },
      unsetLineHeight: () => ({ commands }) => {
        return this.options.types
          .map((type) => commands.resetAttributes(type, 'lineHeight'))
          .some((r) => r);
      },
    };
  },
});
