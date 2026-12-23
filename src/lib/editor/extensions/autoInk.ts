// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { blockDecorations, mapBlockDecorations, type BlockDeco } from '../blockDecorations';
import { TEXT_ATOMS } from './runBox';
import { inkClass, normalizeColor } from '../../utils/color';

// Names the ink that reads on a fill of the document's own: on shaded cells and blocks and
// on highlighted text, a class (utils/color.ts inkClass) that editor.css draws. Decorations,
// so no file or copy carries it (export/printLooks.ts names it in print); the fills of a style
// (styleSheet.ts, runBox.ts), a text box and the page name theirs where they are drawn.

/** The ink class of a block's own fill; stating none takes its style's fill off. */
export const blockInk = (fill: unknown): string =>
  inkClass(fill) || (normalizeColor(fill) === 'transparent' ? 'ink-none' : '');

function inksOf(block: PMNode): BlockDeco[] {
  const out: BlockDeco[] = [];
  const visit = (node: PMNode, from: number) => {
    const mark = node.isInline && (node.isText || TEXT_ATOMS.has(node.type.name))
      ? node.marks.find((m) => m.type.name === 'highlight') : undefined;
    const ink = mark ? inkClass(mark.attrs.color ?? 'yellow') : blockInk(node.attrs.backgroundColor);
    if (ink) out.push({ from, to: from + node.nodeSize, attrs: { class: ink }, inline: !!mark });
  };
  visit(block, 0);
  block.descendants((node, pos) => visit(node, pos + 1));
  return out;
}

export const AutoInk = Extension.create({
  name: 'autoInk',

  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>('autoInk');
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => DecorationSet.create(state.doc, blockDecorations(state.doc, new WeakMap(), inksOf)),
        apply: (tr, set) => (tr.docChanged ? mapBlockDecorations(set, tr, inksOf) : set),
      },
      props: { decorations: (state) => key.getState(state) },
    })];
  },
});
