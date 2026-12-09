import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { COVER_BOOKMARK, buildCover, type CoverDesign, type CoverGeometry } from '../templates/coverPages';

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

// The old cover out; the block it stood before keeps its break unless `keepBreak` is off.
function dropCover(tr: Transaction, keepBreak: boolean): void {
  const end = coverEnd(tr.doc);
  if (end === null) return;
  tr.delete(0, end);
  const first = tr.doc.firstChild;
  if (keepBreak || !first || !breaks(first)) return;
  // The empty paragraph that carried the break for a block that cannot (insertCoverPage) goes with it.
  const next = tr.doc.maybeChild(1);
  if (first.type.name === 'paragraph' && !first.content.size && next && !('breakBefore' in next.attrs)) tr.delete(0, first.nodeSize);
  else tr.setNodeMarkup(0, undefined, { ...first.attrs, breakBefore: null });
}

/** Puts a design at the document's start, followed by a page break, in place of an earlier cover. */
export function insertCoverPage(editor: Editor | null, design: CoverDesign, geometry?: CoverGeometry): boolean {
  if (!editor) return false;
  const { state } = editor;
  const tr = state.tr;
  dropCover(tr, true);
  const blocks = buildCover(design, geometry).map((json) => state.schema.nodeFromJSON(json));
  const first = tr.doc.firstChild;
  const size = blocks.reduce((s, b) => s + b.nodeSize, 0);
  if (first && 'breakBefore' in first.attrs) {
    if (!breaks(first)) tr.setNodeMarkup(0, undefined, { ...first.attrs, breakBefore: 'page' });
    tr.insert(0, blocks);
  } else {
    // A block that cannot carry a break (a list, a columns section) gets a paragraph that does.
    tr.insert(0, [...blocks, state.schema.nodes.paragraph.create({ breakBefore: 'page' })]);
  }
  // The title's placeholder selected, so typing fills it; else the caret after the cover.
  let target: number | null = null;
  tr.doc.nodesBetween(0, size, (n, pos) => {
    if (n.type.name === 'placeholderField' && hasCoverMark(n)) target = pos;
    return target === null;
  });
  tr.setSelection(target !== null ? NodeSelection.create(tr.doc, target) : TextSelection.near(tr.doc.resolve(size + 1)));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return true;
}

/** Takes the cover and the break after it out. */
export function removeCoverPage(editor: Editor | null): boolean {
  if (!editor || !hasCoverPage(editor.state.doc)) return false;
  const tr = editor.state.tr;
  dropCover(tr, false);
  tr.setSelection(TextSelection.atStart(tr.doc));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return true;
}
