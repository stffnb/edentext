// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { fontPairDeclarations, naturalLineDeclarations } from '../../styles/styleSheet';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { markSizeOf, withoutMarkSize, type MarkJson } from '../../utils/markRun';

const markLineKey = new PluginKey<DecorationSet>('markLine');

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
          // The mark's own formatting where the block has text (markRun.ts): marks as a run
          // carries them, beyond the attrs above. Its size sets a line holding only the mark,
          // the one past a closing line break (editor.css, `--mark-size`).
          markRun: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              try {
                const v = JSON.parse(element.getAttribute('data-mark-run') ?? 'null');
                return Array.isArray(v) && v.length ? v : null;
              } catch { return null; }
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const run = attributes.markRun as MarkJson[] | null;
              if (!Array.isArray(run) || !run.length) return {};
              const size = markSizeOf(run);
              return size
                ? { 'data-mark-run': JSON.stringify(run), style: `--mark-size: ${size}` }
                : { 'data-mark-run': JSON.stringify(run) };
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

  // A line holding only a mark of its own size, after a closing line break, is set by the
  // mark: a zero-width widget in that size there (no CSS reaches the caret line's BR's
  // height). Found per top-level block, cached by node.
  addProseMirrorPlugins() {
    const cache = new WeakMap<PMNode, [number, string][]>();
    const ends = (block: PMNode): [number, string][] => {
      const out: [number, string][] = [];
      const visit = (n: PMNode, at: number) => {
        const size = markSizeOf(n.attrs.markRun as MarkJson[] | null);
        if (size && n.lastChild?.type.name === 'hardBreak') out.push([at + n.nodeSize - 1, size]);
      };
      if (block.isTextblock) visit(block, 0);
      else block.descendants((n, pos) => { if (n.isTextblock) { visit(n, pos + 1); return false; } return true; });
      return out;
    };
    const build = (doc: PMNode) => {
      const decos: Decoration[] = [];
      doc.forEach((block, pos) => {
        let own = cache.get(block);
        if (!own) cache.set(block, (own = ends(block)));
        for (const [at, size] of own) {
          decos.push(Decoration.widget(pos + at, () => {
            const span = document.createElement('span');
            span.className = 'pm-mark-line';
            span.style.fontSize = size;
            span.textContent = '​';
            return span;
          }, { side: -1, marks: [], key: `mark-line-${size}` }));
        }
      });
      return DecorationSet.create(doc, decos);
    };
    return [new Plugin({
      key: markLineKey,
      state: {
        init: (_, state) => build(state.doc),
        apply: (tr, set) => (tr.docChanged ? build(tr.doc) : set),
      },
      props: { decorations: (state) => markLineKey.getState(state) },
    })];
  },

  addCommands() {
    return {
      // A size set over the whole block reaches its mark too, as a selection holding it does.
      setBlockFontSize: (size: string | null) => ({ tr, dispatch }) => {
        let found = false;
        for (const { $from, $to } of tr.selection.ranges) {
          tr.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
            if (!this.options.types.includes(node.type.name)) return;
            found = true;
            if (dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, fontSize: size, markRun: withoutMarkSize(node.attrs.markRun) });
          });
        }
        return found;
      },
    };
  },
});
