// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';

export const LIST_NODES = new Set(['listItem', 'bulletList', 'orderedList']);
export const hasParagraphMark = (node: ProseMirrorNode) => node.type.name === 'paragraph' || node.type.name === 'heading';

// What text flows through from block to block: a section of columns is no box.
const FLOWING = new Set([...LIST_NODES, 'columns']);

// The start of the textblock a paragraph mark at `end` runs into, null where none can: the
// last block of a cell, a frame or the document, one a table follows, or the first part of a
// block a page end cut (joinParts.ts).
export function nextParagraph(doc: ProseMirrorNode, end: number): number | null {
  const $end = doc.resolve(end);
  for (let depth = $end.depth; depth > 0; depth--) {
    const parent = $end.node(depth - 1), index = $end.index(depth - 1);
    if (index + 1 < parent.childCount) {
      let node = parent.child(index + 1), at = $end.after(depth);
      while (!node.isTextblock) {
        if (!FLOWING.has(node.type.name) || !node.childCount) return null;
        node = node.firstChild!;
        at++;
      }
      return hasParagraphMark(node) && !node.attrs.joinPrev ? at + 1 : null;
    }
    if (!FLOWING.has(parent.type.name)) return null;
  }
  return null;
}

/** Takes the text of the paragraph at `next` onto the end of the one before, with the sub-list
 *  it brings put on the one that end stands in. */
export function joinText(tr: Transaction, end: number, next: number): void {
  const steps = tr.steps.length;
  tr.delete(end, next);
  if (tr.steps.length === steps) return;
  for (let $end = tr.doc.resolve(end), d = $end.depth - 1; d > 1 && LIST_NODES.has($end.node(d).type.name); d--) {
    const list = $end.node(d), after = $end.after(d), below = tr.doc.resolve(after).nodeAfter;
    if (list.type.name === 'listItem' || below?.type !== list.type || $end.node(d - 1).type.name !== 'listItem') continue;
    if (!Object.keys(list.attrs).some((k) => k !== 'start' && list.attrs[k] !== below.attrs[k])) tr.join(after);
    break;
  }
}

/** The paragraph mark a `joinNextItem` takes out: `[end, next]`, for the recording. */
export const JOINED_MARK = 'joinedParagraphMark';

/** Delete at the end of a paragraph beside or in a list takes the next one's text in at once,
 *  as a word processor does; the base key would only move that paragraph into the item. */
export function joinNextItem(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from, empty } = state.selection;
  if (!empty || !hasParagraphMark($from.parent) || $from.parentOffset !== $from.parent.content.size) return false;
  const end = $from.pos, next = nextParagraph(state.doc, end);
  if (next === null || next === end + 2) return false;
  // An empty block goes whole and the next stays as it is; an item with a sub-list takes the text.
  if (!$from.parent.content.size && ($from.node(-1).type.name !== 'listItem' || $from.node(-1).childCount === 1)) return false;
  const tr = state.tr;
  joinText(tr, end, next);
  if (!tr.docChanged) return false;
  dispatch?.(tr.setMeta(JOINED_MARK, [end, next]).setSelection(TextSelection.create(tr.doc, end)).scrollIntoView());
  return true;
}
