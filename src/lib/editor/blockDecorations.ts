// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// A node decoration (an inline one with `inline`) by its offsets from the start of the
// top-level block holding it.
export type BlockDeco = { from: number; to: number; attrs: Record<string, string>; inline?: boolean };

const decorationAt = (pos: number, d: BlockDeco): Decoration =>
  (d.inline ? Decoration.inline : Decoration.node)(pos + d.from, pos + d.to, d.attrs);

// The node decorations each top-level block yields from its own content, kept per block
// node: an edit replaces only the blocks it touches, so no other block is walked again.
export function blockDecorations(doc: PMNode, cache: WeakMap<PMNode, BlockDeco[]>, of: (block: PMNode) => BlockDeco[]): Decoration[] {
  const decos: Decoration[] = [];
  doc.forEach((block, pos) => {
    let own = cache.get(block);
    if (!own) cache.set(block, (own = of(block)));
    for (const d of own) decos.push(decorationAt(pos, d));
  });
  return decos;
}

const NONE: BlockDeco[] = [];
// The decorations of a node and all below it, where `own` answers from the node alone, at offset 0
// (false: nothing below it is asked). Kept at every level: a letter in a table reads its cell
// and row again and takes the other rows' as they are.
export function nestedDecorations(node: PMNode, cache: WeakMap<PMNode, BlockDeco[]>, own: (node: PMNode, out: BlockDeco[]) => boolean | void): BlockDeco[] {
  const kept = cache.get(node);
  if (kept) return kept;
  const out: BlockDeco[] = [];
  if (own(node, out) !== false) node.forEach((child, offset) => {
    if (child.isLeaf) return;
    for (const d of nestedDecorations(child, cache, own)) out.push({ ...d, from: offset + 1 + d.from, to: offset + 1 + d.to });
  });
  const decos = out.length ? out : NONE;
  cache.set(node, decos);
  return decos;
}

// A set of `blockDecorations` carried through a change: only the top-level blocks between the
// first and last one it touched are drawn anew, so typing costs no rebuild of a long document's.
export function mapBlockDecorations(set: DecorationSet, tr: Transaction, of: (block: PMNode) => BlockDeco[]): DecorationSet {
  const { doc, before } = tr;
  let from = doc.content.size, to = 0;
  tr.mapping.maps.forEach((map, i) => map.forEach((_a, _b, start, end) => {
    const rest = tr.mapping.slice(i + 1);
    from = Math.min(from, rest.map(start, -1));
    to = Math.max(to, rest.map(end, 1));
  }));
  // Marks and attributes change a block without moving a position, so blocks are compared too.
  const n = doc.childCount, m = before.childCount, stop = Math.min(n, m);
  let head = 0, tail = 0, pos = 0, end = doc.content.size;
  while (head < stop && doc.child(head) === before.child(head) && pos + doc.child(head).nodeSize < from) pos += doc.child(head++).nodeSize;
  while (tail < stop - head && doc.child(n - 1 - tail) === before.child(m - 1 - tail) && end - doc.child(n - 1 - tail).nodeSize > to) end -= doc.child(n - 1 - tail++).nodeSize;
  const next = set.map(tr.mapping, doc), fresh: Decoration[] = [];
  const stale = next.find(pos, end).filter((d) => d.from >= pos && d.to <= end);
  for (let i = head, at = pos; i < n - tail; at += doc.child(i++).nodeSize) for (const d of of(doc.child(i))) fresh.push(decorationAt(at, d));
  return stale.length || fresh.length ? next.remove(stale).add(doc, fresh) : next;
}
