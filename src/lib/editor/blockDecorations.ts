// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration } from '@tiptap/pm/view';

// A node decoration (an inline one with `inline`) by its offsets from the start of the
// top-level block holding it.
export type BlockDeco = { from: number; to: number; attrs: Record<string, string>; inline?: boolean };

// The node decorations each top-level block yields from its own content, kept per block
// node: an edit replaces only the blocks it touches, so no other block is walked again.
export function blockDecorations(doc: PMNode, cache: WeakMap<PMNode, BlockDeco[]>, of: (block: PMNode) => BlockDeco[]): Decoration[] {
  const decos: Decoration[] = [];
  doc.forEach((block, pos) => {
    let own = cache.get(block);
    if (!own) cache.set(block, (own = of(block)));
    for (const d of own) decos.push((d.inline ? Decoration.inline : Decoration.node)(pos + d.from, pos + d.to, d.attrs));
  });
  return decos;
}
