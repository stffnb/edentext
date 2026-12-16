// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { fontPairDeclarations, naturalLineDeclarations } from '../../styles/styleSheet';

// Font of the paragraph mark (Word's w:pPr/w:rPr, ODF the paragraph's own text
// properties): the block's CSS strut, so it sets every line's minimum height and what
// text typed into an empty one looks like. Size is a CSS length; null = style default.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockFontSize: {
      setBlockFontSize: (size: string | null) => ReturnType;
    };
  }
}

export const BlockFontSize = Extension.create({
  name: 'blockFontSize',

  addOptions() {
    return {
      types: ['paragraph', 'heading'] as string[],
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-block-font-size') || null,
            renderHTML: (attributes: Record<string, unknown>) => {
              if (!attributes.fontSize) return {};
              const size = String(attributes.fontSize);
              return {
                'data-block-font-size': size,
                style: `font-size: ${size}`,
              };
            },
          },
          fontFamily: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-block-font-family') || null,
            renderHTML: (attributes: Record<string, unknown>) => {
              if (!attributes.fontFamily) return {};
              const family = String(attributes.fontFamily);
              // Single spacing is this family's natural line height; the paragraph's own
              // spacing factor multiplies it (editor.css).
              return {
                'data-block-font-family': family,
                style: [...fontPairDeclarations(family, attributes.fontFamilyAsian as string | null), ...naturalLineDeclarations(family, true)].join('; '),
              };
            },
          },
          fontFamilyAsian: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-block-font-family-asian') || null,
            renderHTML: (attributes: Record<string, unknown>) => {
              if (!attributes.fontFamilyAsian) return {};
              const family = String(attributes.fontFamilyAsian);
              // With a western font too, that attribute renders the pair.
              return attributes.fontFamily
                ? { 'data-block-font-family-asian': family }
                : { 'data-block-font-family-asian': family, style: fontPairDeclarations(null, family).join('; ') };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setBlockFontSize: (size: string | null) => ({ commands }) => {
        return this.options.types
          .map((type) => commands.updateAttributes(type, { fontSize: size }))
          .some((r) => r);
      },
    };
  },
});
