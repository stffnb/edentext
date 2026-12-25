// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Mark, type Node as PMNode } from '@tiptap/pm/model';
import type { Selection } from '@tiptap/pm/state';
import { mergeParts, seamDepth } from './joinParts';

// Whether an undo or redo changed what the reader sees as text, and so shows it: the text,
// its formatting, a block's own attrs or the caret. Columns and section starts are the
// page's layout: a step changing only those keeps the reader's view, as page setup does.

// A block's attrs that place it on the pages rather than shape its text.
const LAYOUT_ATTRS = new Set(['breakBefore', 'sectionBreak', 'joinPrev']);

type Block = { node: PMNode; pos: number; parts: { pos: number; node: PMNode; seam?: number }[] };

// The body's blocks with every columns section unwrapped and the parts the flow cut off a
// block (`joinPrev`) joined back to it, each with where its parts start and the tokens (`seam`)
// a cut through a list's items added besides the block's own two.
function blocks(doc: PMNode): Block[] {
  const out: Block[] = [];
  const add = (node: PMNode, pos: number) => {
    const prev = out[out.length - 1];
    const depth = prev ? seamDepth(prev.node, node) : 0;
    if (depth) {
      prev.node = mergeParts(prev.node, node);
      prev.parts.push({ pos, node, seam: 2 * (depth - 1) });
    } else out.push({ node, pos, parts: [{ pos, node }] });
  };
  doc.forEach((child, off) => {
    if (child.type.name === 'columns') child.forEach((c, o) => add(c, off + 1 + o));
    else add(child, off);
  });
  // The empty paragraph that keeps a place for the caret after a section ending the body.
  const n = doc.childCount;
  if (n > 1 && doc.child(n - 2).type.name === 'columns' && doc.lastChild!.isTextblock && !doc.lastChild!.content.size) out.pop();
  return out;
}

function attrsSame(a: PMNode, b: PMNode): boolean {
  if (a.attrs === b.attrs) return true;
  for (const k of new Set([...Object.keys(a.attrs), ...Object.keys(b.attrs)])) {
    if (LAYOUT_ATTRS.has(k)) continue;
    if (JSON.stringify(a.attrs[k]) !== JSON.stringify(b.attrs[k])) return false;
  }
  return true;
}

const sameText = (a: PMNode, b: PMNode) =>
  a === b || (a.type === b.type && attrsSame(a, b) && Mark.sameSet(a.marks, b.marks) && a.content.eq(b.content));

// A position as its block's index and its offset into the block's joined content, which a
// columns section put around the block or taken off it leaves as it was.
function placeOf(list: Block[], pos: number): [number, number] {
  let lo = 0, hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid].pos <= pos) lo = mid; else hi = mid - 1;
  }
  const b = list[lo];
  if (!b) return [-1, pos];
  let before = 0;
  for (const p of b.parts) {
    before -= p.seam ?? 0;
    if (pos <= p.pos + p.node.nodeSize || p === b.parts[b.parts.length - 1]) return [lo, before + pos - p.pos];
    before += p.node.content.size;
  }
  return [lo, 0];
}

function posAt(list: Block[], [i, off]: [number, number]): number {
  const b = list[Math.min(i, list.length - 1)];
  if (!b || i < 0) return off;
  let before = 0;
  for (const p of b.parts) {
    before -= p.seam ?? 0;
    if (off - before <= p.node.nodeSize || p === b.parts[b.parts.length - 1]) return p.pos + off - before;
    before += p.node.content.size;
  }
  return b.pos;
}

/** `pos` of `a` carried to the same place in the text of `b`, which differs from it in its columns alone. */
export const carryPos = (a: PMNode, b: PMNode, pos: number): number =>
  Math.max(0, Math.min(b.content.size, posAt(blocks(b), placeOf(blocks(a), pos))));

/** Whether going from `a` to `b` changed the text, its formatting or the caret. */
export function changesText(a: { doc: PMNode; selection: Selection }, b: { doc: PMNode; selection: Selection }): boolean {
  if (a.doc === b.doc) return !a.selection.eq(b.selection);
  const la = blocks(a.doc), lb = blocks(b.doc);
  if (la.length !== lb.length) return true;
  for (let i = 0; i < la.length; i++) if (!sameText(la[i].node, lb[i].node)) return true;
  const sa = a.selection, sb = b.selection;
  if (sa.constructor !== sb.constructor) return true;
  const same = (x: number, y: number) => placeOf(la, x).join() === placeOf(lb, y).join();
  return !same(sa.anchor, sb.anchor) || !same(sa.head, sb.head);
}
