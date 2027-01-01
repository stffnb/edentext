// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { JSONContent } from '@tiptap/core';
import type { Mark, ResolvedPos } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';

// The format at the caret for what goes in there beside typed text: fields, line breaks and
// other inline atoms, and the text typed right after an object that holds no format.

/** The marks of an inline atom going in at the caret or over the selection: the ones chosen
 *  there, as typed text takes them. */
export const atomMarks = (state: Pick<EditorState, 'storedMarks' | 'selection'>): readonly Mark[] =>
  state.storedMarks ?? state.selection.$to.marks();

/** `atom` in the format at the caret, but for the marks `skip` names. */
export function inCaretFormat(state: Pick<EditorState, 'storedMarks' | 'selection'>, atom: JSONContent, skip?: (mark: Mark) => boolean): JSONContent {
  const marks = atomMarks(state).filter((m) => !skip?.(m)).map((m) => ({ type: m.type.name, attrs: m.attrs }));
  return marks.length ? { ...atom, marks } : atom;
}

// Objects that show no run format, so neither an insert nor a file gives them one.
const FORMATLESS = new Set(['noteRef', 'image', 'textBox', 'frameGroup', 'indexEntry', 'hiddenParagraph']);

/** Where the objects without a format right before the caret begin; the caret itself if none do. */
export function beforeObjects($at: ResolvedPos): number {
  let pos = $at.pos;
  if (!$at.parent.isTextblock || $at.textOffset) return pos;
  for (let i = $at.index(); i > 0; i--) {
    const node = $at.parent.child(i - 1);
    if (!FORMATLESS.has(node.type.name) || node.marks.some((m) => m.type.spec.inclusive !== false)) break;
    pos -= node.nodeSize;
  }
  return pos;
}

/** The marks text typed at `$at` takes: behind a footnote reference, a picture or the like
 *  the ones of the text before it (at the block's start, after it). A link ends there. */
export function typingMarks($at: ResolvedPos): readonly Mark[] {
  const marks = $at.marks(), pos = beforeObjects($at);
  if (pos === $at.pos) return marks;
  const lender = pos > $at.start() ? $at.doc.resolve(pos).nodeBefore : $at.nodeAfter;
  return (lender?.marks ?? []).filter((m) => m.type.spec.inclusive !== false && m.type.name !== 'link')
    .reduce((set, m) => m.addToSet(set), marks);
}
