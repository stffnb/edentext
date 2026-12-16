// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { AddMarkStep, RemoveMarkStep, ReplaceStep } from '@tiptap/pm/transform';
import type { Transaction } from '@tiptap/pm/state';

export type Range = { from: number; to: number };

// What a transaction touched, in its final document's positions: one span around all of
// it, carried through the maps once, since mapping each change through every later map is
// quadratic in steps (seconds for a format change across a long document).
export function changedRanges(tr: Transaction): Range[] {
  let lo = Infinity, hi = -Infinity;
  tr.mapping.maps.forEach((map, i) => {
    if (lo <= hi) { lo = map.map(lo, -1); hi = map.map(hi, 1); }
    map.forEach((_oldFrom, _oldTo, from, to) => { lo = Math.min(lo, from); hi = Math.max(hi, to); });
    // A mark step moves nothing, so its map is empty, yet a run's language may have changed.
    const step = tr.steps[i];
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) { lo = Math.min(lo, step.from); hi = Math.max(hi, step.to); }
  });
  return lo <= hi ? [{ from: lo, to: hi }] : [];
}

// True when a transaction only changed inline content inside single textblocks (typing,
// deleting within a block, marks): no block was added, removed or given other attributes,
// so whatever a plugin derives from the block structure alone still holds.
export function inlineEdit(tr: Transaction): boolean {
  return tr.steps.every((step, i) => {
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) return true;
    if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false;
    const $from = tr.docs[i].resolve(step.from);
    if (!$from.parent.isTextblock || step.to > $from.end()) return false;
    for (let k = 0; k < step.slice.content.childCount; k++) {
      // An inline node with content (a text box) brings blocks of its own.
      const node = step.slice.content.child(k);
      if (!node.isInline || !(node.isText || node.isLeaf)) return false;
    }
    return true;
  });
}
