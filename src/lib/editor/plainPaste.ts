// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { getSplittedAttributes, type Editor } from '@tiptap/core';
import { Fragment, Slice, type Mark, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model';
import { Plugin, type EditorState } from '@tiptap/pm/state';
import { emptyMarkOf, isEmptyMarkBlock, withEmptyMark } from './emptyMark';

// The format a character typed at `$at` would take, the chosen one at the caret first (not
// where text is dropped elsewhere).
function typedMarks(state: EditorState, $at: ResolvedPos): readonly Mark[] {
  const { selection, storedMarks } = state;
  if ($at.pos === selection.from) {
    const marks = storedMarks ?? (selection.empty ? null : $at.marksAcross(selection.$to));
    if (marks?.length || storedMarks) return marks!;
  }
  return isEmptyMarkBlock($at.parent) ? emptyMarkOf($at.parent) : $at.marks();
}

// Plain text as the lines typed at the caret: each in the format set there and its
// paragraph's own, a blank line an empty paragraph, in a list each an item.
function plainTextSlice(text: string, $at: ResolvedPos, state: EditorState, editor: Editor): Slice {
  const { paragraph, listItem } = state.schema.nodes, { parent } = $at;
  const marks = typedMarks(state, $at), lines = text.split(/\r\n?|\n/);
  const split = (node: PMNode) => getSplittedAttributes(editor.extensionManager.attributes, node.type.name, node.attrs);
  // The break before the paragraph is its first line's alone.
  const own = parent.type === paragraph ? { ...split(parent), breakBefore: null, markRun: null } : null;
  // The last line holds the text after the caret, and with it the old paragraph mark.
  const $to = $at.pos === state.selection.from ? state.selection.$to : $at;
  const tail = $to.parentOffset < $to.parent.content.size;
  const blocks = lines.map((line, i) => {
    const last = tail && i === lines.length - 1;
    const block = paragraph.create(last && own ? { ...own, markRun: $to.parent.attrs.markRun } : own, line ? state.schema.text(line, marks) : null);
    return line || last ? block : withEmptyMark(block, marks);
  });
  const item = $at.depth > 2 && lines.length > 1 && $at.index(-1) === 0 ? $at.node(-1) : null;
  if (item?.type !== listItem) return new Slice(Fragment.from(blocks), 1, 1);
  return new Slice(Fragment.from($at.node(-2).copy(Fragment.from(blocks.map((b) => listItem.create(split(item), b))))), 3, 3);
}

/** ProseMirror's own reading drops blank lines and the format chosen at the caret. */
export const plainPaste = (editor: Editor): Plugin => new Plugin({
  props: { clipboardTextParser: (text, $at, _plain, view) => plainTextSlice(text, $at, view.state, editor) },
});
