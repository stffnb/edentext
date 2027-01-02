// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { sameColumns } from '../utils/columnWidths';
import { opensSection } from '../utils/sectionOpener';

// The blocks columnsFlow.ts cuts at a page end: every part but the first carries `joinPrev`.
// A list is cut level by level: its part opens with the marked rest of an item, and that with
// the marked rest of a paragraph or a sub-list, where the cut went through them.

/** How many levels a cut parted `prev` and `next` at: 0 where they are blocks of their own. */
export function seamDepth(prev: PMNode | null | undefined, next: PMNode | null | undefined): number {
  if (!prev || !next?.attrs.joinPrev || prev.type !== next.type) return 0;
  return 1 + seamDepth(prev.lastChild, next.firstChild);
}

/** `prev` with its part `next` joined on, at every level the cut went through. */
export function mergeParts(prev: PMNode, next: PMNode): PMNode {
  const last = prev.lastChild, first = next.firstChild;
  if (!last || !first || !seamDepth(last, first)) return prev.copy(prev.content.append(next.content));
  return prev.copy(prev.content.replaceChild(prev.childCount - 1, mergeParts(last, first)).append(next.content.cut(first.nodeSize)));
}

/** A run of blocks with the parts the flow cut off one joined back to it. */
export function mergeJoinedBlocks(blocks: PMNode[]): PMNode[] {
  const out: PMNode[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (seamDepth(prev, b)) out[out.length - 1] = mergeParts(prev, b);
    else out.push(b);
  }
  return out;
}

/** A copy with the sections the flow cut at page ends, and the blocks in them, whole again;
 *  one that starts in a cut block's rest is no part of a block elsewhere. */
export function wholeCopy(slice: Slice): Slice {
  const out: PMNode[] = [];
  slice.content.forEach((node) => {
    const prev = out[out.length - 1];
    if (node.type.name === 'columns' && prev?.type === node.type && sameColumns(prev.attrs, node.attrs) && !opensSection(node)) out[out.length - 1] = mergeParts(prev, node);
    else out.push(node);
  });
  const own = (node: PMNode): PMNode => {
    const first = node.firstChild, content = first && !node.isTextblock ? node.content.replaceChild(0, own(first)) : node.content;
    if (!node.attrs.joinPrev) return content.eq(node.content) ? node : node.copy(content);
    return node.type.create({ ...node.attrs, joinPrev: false }, content, node.marks);
  };
  if (out[0]) out[0] = own(out[0]);
  return new Slice(Fragment.from(out), slice.openStart, slice.openEnd);
}

/** The attrs of the part a block goes on with past a page: a break or section start stays with
 *  the first part, or every page would open the section again. */
export const continued = (block: PMNode) => ({ ...block.attrs, joinPrev: true, sectionBreak: null, breakBefore: null });

/** Cuts the list in a columns section, and the section, at the text position `pos`: through
 *  its paragraph, or before the outermost block that starts there. Null where nothing of the
 *  list would stay. */
export function cutList(tr: Transaction, pos: number): { pos: number; depth: number } | null {
  const $pos = tr.doc.resolve(pos);
  let at = pos, depth = $pos.depth;
  while (depth > 1 && at === $pos.start(depth)) at = $pos.before(depth--);
  if (depth < 2) return null;
  const typesAfter = [{ type: $pos.node(1).type, attrs: $pos.node(1).attrs as Record<string, unknown> }];
  for (let d = 2; d <= depth; d++) typesAfter.push({ type: $pos.node(d).type, attrs: continued($pos.node(d)) });
  try {
    tr.split(at, depth, typesAfter);
  } catch {
    return null;
  }
  return { pos: at, depth };
}
