// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { StyleSheet } from '../styles/styleSheet';
import { withLink } from './linkedSections';

// Insert ▸ Text from File: another document's body goes in at the caret, as a copy or
// as a linked section (`linkedSections.ts`), the way Word's Insert ▸ Text from File does.

type Block = { type: string; attrs?: Record<string, unknown> | null; content?: Block[] };

/** The sheet with every style of `from` this one has no style of that name for; a name both have keeps this document's. */
export function mergeStylesByName(into: StyleSheet, from: StyleSheet): StyleSheet {
  const add = <T>(a: Record<string, T>, b: Record<string, T>) => ({ ...b, ...a });
  return {
    ...into,
    paragraph: add(into.paragraph, from.paragraph),
    character: add(into.character, from.character),
    table: add(into.table, from.table),
    list: add(into.list, from.list),
  };
}

/** The blocks of a document body ready to go into another: no section marks (they index
 *  the target's header/footer sets) and no note section, which only ends a document: each
 *  anchor carries its note as a copied one does (`withNoteBodies`). */
export function insertableBlocks(blocks: Block[], href: string | null): Block[] {
  const notes = new Map<unknown, Block[]>();
  for (const note of blocks.filter((b) => b.type === 'noteSection').flatMap((b) => b.content ?? [])) {
    notes.set(note.attrs?.id, [...(notes.get(note.attrs?.id) ?? []), note]);
  }
  const carry = (b: Block): Block => {
    const own = b.type === 'noteRef' ? notes.get(b.attrs?.id) : undefined;
    if (own) {
      const [first, ...more] = own.map(({ attrs, content }) => ({ attrs: { ...attrs, id: undefined }, content }));
      return { ...b, attrs: { ...b.attrs, body: JSON.stringify(more.length ? { ...first, more } : first) } };
    }
    return b.content ? { ...b, content: b.content.map(carry) } : b;
  };
  const out = blocks
    .filter((b) => b.type !== 'noteSection')
    .map((b) => (notes.size ? carry(b) : b))
    .map((b) => {
      if (!b.attrs || !('sectionBreak' in b.attrs)) return b;
      const { sectionBreak: _drop, ...attrs } = b.attrs;
      return { ...b, attrs };
    });
  return withLink(out, href);
}

/** The [from, to) top-level indexes of the linked section around block `index`. */
export function linkedRunAround(blocks: readonly Block[], index: number): { from: number; to: number; href: string } | null {
  const href = blocks[index]?.attrs?.linkSource;
  if (typeof href !== 'string' || !href) return null;
  let from = index;
  let to = index + 1;
  while (from > 0 && blocks[from - 1].attrs?.linkSource === href) from--;
  while (to < blocks.length && blocks[to].attrs?.linkSource === href) to++;
  return { from, to, href };
}
