// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import { Transform } from '@tiptap/pm/transform';

// A deletion from the start of one block to the start of another takes whole blocks. The
// library widens it past the cell, item or frame holding both too, and so replaces that
// container by a copy, which recording takes for an inserted one: here it stops inside.
function blocksBetween(doc: PMNode, from: number, to: number): [number, number] | null {
  const $from = doc.resolve(from), $to = doc.resolve(to), shared = $from.sharedDepth(to);
  if (!$from.parent.isTextblock || !$to.parent.isTextblock || $from.start() === $to.start() || $from.parentOffset || $to.parentOffset) return null;
  for (const $pos of [$from, $to]) for (let d = $pos.depth; d > shared; d--) if ($pos.node(d).type.spec.isolating) return null;
  const out = ($pos: typeof $from) => {
    let pos = $pos.pos;
    for (let d = $pos.depth; d > shared && pos === $pos.start(d); d--) pos = $pos.before(d);
    return pos;
  };
  return [out($from), out($to)];
}

const { deleteRange } = Transform.prototype;
Transform.prototype.deleteRange = function (from, to) {
  return deleteRange.call(this, ...(blocksBetween(this.doc, from, to) ?? [from, to] as [number, number]));
};
