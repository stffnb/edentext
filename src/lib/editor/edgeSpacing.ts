// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The space above the first and below the last of several items or paragraphs often belongs to
// the place, not to the text: lists from web pages and files state it there alone. When the
// units change places it stays, as the page break before the first does; a unit formatted by
// itself elsewhere takes its spacing along.

import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { blockStyleName, currentSheet } from './extensions/paragraphStyle';
import { resolveStyle } from '../styles/styleSheet';

type Side = 'breakBefore' | 'spaceBefore' | 'spaceAfter';
type End = { node: PMNode; offset: number };

// What stands first or last in a unit on the page: an item's own text, or its sub-list's.
function endOf(unit: PMNode, side: Side): End | null {
  let node = unit, offset = 0;
  while (!node.isTextblock) {
    if (!/^listItem$|List$/.test(node.type.name) || !node.childCount) return null;
    const child = side !== 'spaceAfter' ? node.firstChild! : node.lastChild!;
    offset += side !== 'spaceAfter' ? 1 : node.nodeSize - 1 - child.nodeSize;
    node = child;
  }
  return { node, offset };
}

// The edge's value and that of all others, null where these differ or name another style. Of
// two units either could be the formatted one: only the wider space, outside, is the place's.
function edgeOf(units: readonly PMNode[], side: Side): { edge: unknown; inner: unknown } | null {
  const ends = units.map((u) => endOf(u, side)?.node);
  if (ends.length < 2 || !ends.every((n) => n && blockStyleName(n) === blockStyleName(ends[0]!))) return null;
  const values = ends.map((n) => n!.attrs[side] as unknown);
  const [edge] = values.splice(side !== 'spaceAfter' ? 0 : -1, 1), [inner] = values;
  if (edge === inner || values.some((v) => v !== inner)) return null;
  if (side === 'breakBefore') return (edge === 'page' || edge === 'column') && !inner ? { edge, inner } : null;
  const usual = resolveStyle(currentSheet(), blockStyleName(ends[0]!)).para[side];
  return units.length > 2 || Number(edge ?? usual ?? 0) > Number(inner ?? usual ?? 0) ? { edge, inner } : null;
}

/** Puts the spacing of the edges of `was` back there, after its units, `count` of them now,
 *  took a new order or got one more; they stand at `start` in the transaction's document. */
export function keepEdgeSpacing(tr: Transaction, was: readonly PMNode[], start: number, count = was.length): void {
  for (const side of ['breakBefore', 'spaceBefore', 'spaceAfter'] as const) {
    const found = edgeOf(was, side);
    if (!found) continue;
    const $start = tr.doc.resolve(start), first = $start.index();
    for (let i = 0, at = start; i < count; i++) {
      const unit = $start.parent.child(first + i), end = endOf(unit, side);
      const value = i === (side !== 'spaceAfter' ? 0 : count - 1) ? found.edge : found.inner;
      if (end && end.node.attrs[side] !== value) tr.setNodeAttribute(at + end.offset, side, value);
      at += unit.nodeSize;
    }
  }
}
