// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';

/** The text blocks a paragraph command changes: the caret's, else each one a range starts in or
 *  covers. A frame's text is not its anchor paragraph's, so that one stays out. */
export function selectedBlocks({ doc, selection }: Pick<EditorState, 'doc' | 'selection'>): { node: PMNode; pos: number }[] {
  const out = new Map<number, PMNode>();
  for (const { $from, $to } of selection.ranges) {
    if ($from.parent.isTextblock) out.set($from.before(), $from.parent);
    if ($from.pos < $to.pos) doc.nodesBetween($from.pos, $to.pos, (node, pos) => { if (node.isTextblock && pos >= $from.pos) out.set(pos, node); });
  }
  return [...out].map(([pos, node]) => ({ node, pos }));
}
