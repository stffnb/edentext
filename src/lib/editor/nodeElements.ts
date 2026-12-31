// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PmNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';

type DomPlace = { node: Node; offset: number };
type Desc = { node?: PmNode; nodeDOM?: Node; size: number; children: Desc[]; domFromPos?: (pos: number, side: number) => DomPlace };

/** What view.nodeDOM(pos) gives for every node down to the text blocks, by position, in one
 *  walk: a lookup adds up all blocks before it, which for each block of a long text is quadratic. */
export function nodeElements(view: EditorView): Map<number, Node> {
  const out = new Map<number, Node>();
  const walk = (desc: Desc, at: number) => {
    for (const child of desc.children) {
      if (child.node && child.nodeDOM) {
        out.set(at, child.nodeDOM);
        if (!child.node.isTextblock) walk(child, at + 1);
      }
      at += child.node ? child.node.nodeSize : child.size;
    }
  };
  const root = (view.dom as HTMLElement & { pmViewDesc?: Desc }).pmViewDesc;
  if (root) walk(root, 0);
  return out;
}

/** view.domAtPos for the places inside one text block at `pos`, asked of the block itself: the
 *  view's own lookup starts at the document's first block each time. */
export function placesIn(view: EditorView, el: Element, node: PmNode, pos: number): (at: number, side: number) => DomPlace {
  const desc = (el as Element & { pmViewDesc?: Desc }).pmViewDesc;
  return desc?.node === node && desc.domFromPos
    ? (at, side) => desc.domFromPos!(at - pos - 1, side)
    : (at, side) => view.domAtPos(at, side);
}
