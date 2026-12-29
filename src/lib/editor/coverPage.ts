// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { EDITING } from './extensions/trackChanges';
import { COVER_BOOKMARK } from '../templates/builders';
import { buildCover, type CoverDesign, type CoverGeometry } from '../templates/coverPages';

// A cover page is the run of top-level blocks before the first page break, one of
// them carrying the `_CoverPage` bookmark. Both formats keep a bookmark and a break,
// so a cover read back from a file is found and replaced like one inserted here.

const marked = (n: PMNode) => n.marks.some((m) => m.type.name === 'bookmark' && m.attrs.name === COVER_BOOKMARK);

function hasCoverMark(node: PMNode): boolean {
  let found = marked(node);
  node.descendants((n) => { found ||= marked(n); return !found; });
  return found;
}

// A page break or a section start ends the cover.
const breaks = (block: PMNode) => block.attrs?.breakBefore === 'page' || block.attrs?.sectionBreak === true;

/** The cover's end (position after its last block), or null where the document has none. */
export function coverEnd(doc: PMNode): number | null {
  let end: number | null = null;
  let marked = false;
  let pos = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const block = doc.child(i);
    if (i > 0 && breaks(block)) { end = pos; break; }
    marked ||= hasCoverMark(block);
    pos += block.nodeSize;
  }
  return marked ? end : null;
}

export function hasCoverPage(doc: PMNode): boolean {
  return coverEnd(doc) !== null;
}

// A block's page break set or cleared in a transaction of its own: recording keeps a block
// attribute as a format change, which the replay of a replacement would drop.
function setBreak(editor: Editor, pos: number, value: 'page' | null): void {
  const node = editor.state.doc.nodeAt(pos);
  if (node) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, breakBefore: value }));
}

/** Puts a design at the document's start, followed by a page break, in place of an earlier cover. */
export function insertCoverPage(editor: Editor | null, design: CoverDesign, geometry?: CoverGeometry): boolean {
  if (!editor) return false;
  const old = coverEnd(editor.state.doc) ?? 0;
  const body = editor.state.doc.nodeAt(old);
  const carries = !!body && 'breakBefore' in body.attrs;
  if (body && carries && !breaks(body)) setBreak(editor, old, 'page');
  const { state } = editor;
  const tr = state.tr.delete(0, old);
  const blocks = buildCover(design, geometry).map((json) => state.schema.nodeFromJSON(json));
  const size = blocks.reduce((s, b) => s + b.nodeSize, 0);
  // A block that cannot carry a break (a list, a columns section) gets a paragraph that does.
  tr.insert(0, carries || !body ? blocks : [...blocks, state.schema.nodes.paragraph.create({ breakBefore: 'page' })]);
  // The title's placeholder selected, so typing fills it; else the caret after the cover.
  let target: number | null = null;
  tr.doc.nodesBetween(0, size, (n, pos) => {
    if (n.type.name === 'placeholderField' && hasCoverMark(n)) target = pos;
    return target === null;
  });
  tr.setSelection(target !== null ? NodeSelection.create(tr.doc, target) : TextSelection.near(tr.doc.resolve(size + 1)));
  // Every step is the user's: recorded, the old cover is struck and the new one inserted.
  editor.view.dispatch(tr.setMeta(EDITING, true).scrollIntoView());
  editor.view.focus();
  return true;
}

/** Takes the cover and the break after it out. */
export function removeCoverPage(editor: Editor | null): boolean {
  const end = editor ? coverEnd(editor.state.doc) : null;
  if (!editor || end === null) return false;
  const first = editor.state.doc.nodeAt(end);
  const next = first && editor.state.doc.nodeAt(end + first.nodeSize);
  let to = end;
  // The empty paragraph that carried the break for a block that cannot (insertCoverPage) goes with it.
  if (first && first.type.name === 'paragraph' && !first.content.size && breaks(first) && next && !('breakBefore' in next.attrs)) to += first.nodeSize;
  else if (first && breaks(first)) setBreak(editor, end, null);
  const tr = editor.state.tr.delete(0, to);
  tr.setSelection(TextSelection.atStart(tr.doc));
  editor.view.dispatch(tr.setMeta(EDITING, true).scrollIntoView());
  editor.view.focus();
  return true;
}
