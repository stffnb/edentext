// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PmNode } from '@tiptap/pm/model';
import type { Decoration } from '@tiptap/pm/view';

const inOrder = (a: Decoration, b: Decoration) => a.from - b.from || b.to - a.to;

/** What turns one set's decorations into another's, apart from an equal start and end. */
export function decorationChanges(before: Decoration[], after: Decoration[], same: (a: Decoration, b: Decoration) => boolean): { gone: Decoration[]; added: Decoration[] } {
  const was = [...before].sort(inOrder), now = [...after].sort(inOrder), short = Math.min(was.length, now.length);
  const eq = (a: Decoration, b: Decoration) => a.from === b.from && a.to === b.to && same(a, b);
  let head = 0, tail = 0;
  while (head < short && eq(was[head], now[head])) head++;
  while (tail < short - head && eq(was[was.length - 1 - tail], now[now.length - 1 - tail])) tail++;
  return { gone: was.slice(head, was.length - tail), added: now.slice(head, now.length - tail) };
}

/** The text block, by position, that holds or is all these decorations stand on, or null. */
export function blockOfAll(doc: PmNode, decos: Decoration[]): number | null {
  if (!decos.length) return null;
  const { from, to } = decos[0], own = doc.nodeAt(from), $from = doc.resolve(from);
  const at = own?.isTextblock && from + own.nodeSize === to ? from : $from.parent.isTextblock ? $from.before() : -1;
  const end = at < 0 ? 0 : at + doc.nodeAt(at)!.nodeSize;
  return at >= 0 && decos.every((d) => d.from >= at && d.to <= end) ? at : null;
}
