// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

// ProseMirror scans a set's whole child table for each block's decorations, quadratic in a
// long document. A set with no inline decoration of its own answers by bisection here; any
// other, and a prosemirror-view whose sets or decorations look different, keeps its method.

type Internals = { local: readonly Decoration[]; children: readonly (number | DecorationSet)[] };
type Lookup = (this: DecorationSet, offset: number, node: PMNode) => DecorationSet;

const proto = DecorationSet.prototype as unknown as { forChild: Lookup };
const stock = proto.forChild;
const empty = DecorationSet.empty as unknown as Internals;
const hasInline = new WeakMap<object, boolean>();

if (typeof stock === 'function' && Array.isArray(empty.local) && Array.isArray(empty.children) && 'inline' in Decoration.prototype) {
  proto.forChild = function (offset, node) {
    const { local, children } = this as unknown as Internals;
    let inline = hasInline.get(this);
    if (inline === undefined) hasInline.set(this, (inline = local.some((d) => (d as unknown as { inline: boolean }).inline)));
    if (inline || this === DecorationSet.empty || node.isLeaf) return stock.call(this, offset, node);
    // The table holds (offset, end, set) per child with decorations, in document order.
    let lo = 0, hi = children.length / 3;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((children[mid * 3] as number) < offset) lo = mid + 1;
      else hi = mid;
    }
    return lo * 3 < children.length && children[lo * 3] === offset ? (children[lo * 3 + 2] as DecorationSet) : DecorationSet.empty;
  };
}
