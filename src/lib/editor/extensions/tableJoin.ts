// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type Editor } from '@tiptap/core';
import { Fragment, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { isInTable, selectedRect, selectedTableNode } from './tableSelection';
import { resetOuterLines } from './tableEdges';
import { partsAt, wholeColumns } from './tableParts';
import { crossed } from './tableReorder';
import { numberingKey } from '../../utils/orderedListTypes';
import { REBUILDING } from './trackChanges';
import { shortcutKeymap } from '../shortcutKeymap';
import { joinNextItem } from './listJoin';
import { removeBreak } from './pageBreak';
import { atEdge, columnIn, extendStep } from './tableSteps';

// Whole tables split, joined and kept apart: Split Table above the cursor's row, a page
// break there (Ctrl+Enter), the empty paragraph between two tables deleted joining them, and
// Backspace/Delete beside a table never taking it. See docs/architecture/table-editing.md.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableJoin: {
      /** Splits the table above the selection's first row; in the first row a paragraph
       *  goes before the table. `pageBreak` starts the lower part on a new page. */
      splitTable: (options?: { pageBreak?: boolean }) => ReturnType;
    };
  }
}

const isTable = (n: PMNode | null | undefined) => n?.type.spec.tableRole === 'table';
const width = (table: PMNode) => TableMap.get(table).width;

/** The rows below a split as a table of their own: the parts a table opens with stay above. */
function lowerPart(table: PMNode, rows: Fragment, pageBreak: boolean): PMNode {
  const attrs = { ...table.attrs, sectionBreak: null, repeatHeader: null, revMark: null, breakBefore: pageBreak ? 'page' : null };
  return table.type.create(attrs, rows, table.marks);
}

function splitTableAt(state: EditorState, tr: Transaction, pageBreak: boolean): boolean {
  if (!isInTable(state)) return false;
  const rect = selectedRect(state);
  // Selected whole or by columns, a table cut at a page splits before its first part.
  const node = wholeColumns(state) ? rect.tableStart - 1 : selectedTableNode(state.selection);
  const tablePos = (node != null && partsAt(state.doc, node)?.[0].pos) || rect.tableStart - 1;
  const { table } = rect;
  const $table = state.doc.resolve(tablePos);
  // A break reaches the file only from a body-level table; in a cell, a frame or a column
  // section both formats drop it (pageBreak.ts).
  if (pageBreak && $table.parent.type.name !== 'doc') return false;
  const row = rect.top;
  if (row > 0 && crossed(rect.map, 'row', row)) return false;
  const para = state.schema.nodes.paragraph.create();
  tr.setMeta(REBUILDING, true);
  if (row === 0) {
    tr.insert(tablePos, para);
    if (pageBreak) tr.setNodeAttribute(tablePos + para.nodeSize, 'breakBefore', 'page');
    tr.setSelection(TextSelection.create(tr.doc, tablePos + 1));
    return true;
  }
  const upper = table.copy(table.content.cut(0, rowOffset(table, row)));
  const lower = lowerPart(table, table.content.cut(rowOffset(table, row)), pageBreak);
  tr.replaceWith(tablePos, tablePos + table.nodeSize, [upper, para, lower]);
  resetOuterLines(tr, table, tablePos, 'row');
  resetOuterLines(tr, table, tablePos + upper.nodeSize + para.nodeSize, 'row');
  keepNumbers(tr, tablePos + upper.nodeSize + para.nodeSize);
  tr.setSelection(TextSelection.create(tr.doc, tablePos + upper.nodeSize + 1));
  return true;
}

// Cells count on only within one table (listStarts): what counted on from above the split
// keeps the number it stands at.
function keepNumbers(tr: Transaction, tablePos: number): void {
  const seen = new Set<string>();
  tr.doc.nodeAt(tablePos)!.forEach((row, at) => row.forEach((cell, offset) => {
    let first = true;
    cell.forEach((list, inCell) => {
      if (list.type.name !== 'orderedList') return;
      const look = numberingKey(list.attrs);
      if (first && list.attrs.continueNumbering && !seen.has(look)) tr.setNodeAttribute(tablePos + at + offset + inCell + 3, 'continueNumbering', null);
      seen.add(look);
      first = false;
    });
  }));
}

function rowOffset(table: PMNode, row: number): number {
  let off = 0;
  for (let i = 0; i < row; i++) off += table.child(i).nodeSize;
  return off;
}

/** Joins the tables around the empty paragraph at `paraPos`; the caret goes to the seam's
 *  side the key came from. False when the columns differ: the paragraph then stays. */
function joinAround(state: EditorState, tr: Transaction, $para: ResolvedPos, forward: boolean): boolean {
  const index = $para.index();
  const parent = $para.parent;
  const before = index > 0 ? parent.child(index - 1) : null;
  const after = index + 1 < parent.childCount ? parent.child(index + 1) : null;
  if (!isTable(before) || !isTable(after) || width(before!) !== width(after!)) return false;
  const start = $para.pos - before!.nodeSize;
  const cellType = state.schema.nodes.tableCell;
  // Only a table's first row may be a header (extensions/CLAUDE.md): the lower one's turns body.
  const rows: PMNode[] = [];
  after!.forEach((r) => rows.push(r.type.create(r.attrs, Fragment.fromArray(
    Array.from({ length: r.childCount }, (_, i) => r.child(i)).map((c) => (c.type.spec.tableRole === 'header_cell' ? cellType.create(c.attrs, c.content, c.marks) : c)),
  ), r.marks)));
  const joined = before!.type.create(before!.attrs, before!.content.append(Fragment.fromArray(rows)), before!.marks);
  tr.setMeta(REBUILDING, true);
  tr.replaceWith(start, $para.pos + $para.nodeAfter!.nodeSize + after!.nodeSize, joined);
  resetOuterLines(tr, before!, start, 'row', (at, end) => (end ? at.bottom : at.top) === before!.childCount);
  const seam = start + 1 + before!.content.size;
  const sel = Selection.findFrom(tr.doc.resolve(seam), forward ? 1 : -1, true);
  if (sel) tr.setSelection(sel);
  return true;
}

// Backspace at a block's start, Delete at its end, with a table or an index beside it.
function besideBlock(editor: Editor, forward: boolean): boolean {
  const { state, view } = editor;
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  const { $from } = sel;
  if (!$from.parent.isTextblock || $from.depth < 1) return false;
  if (forward ? $from.parentOffset !== $from.parent.content.size : $from.parentOffset !== 0) return false;
  const $para = state.doc.resolve($from.before());
  const index = $para.index();
  const parent = $para.parent;
  const neighbour = forward ? (index + 1 < parent.childCount ? parent.child(index + 1) : null) : (index > 0 ? parent.child(index - 1) : null);
  if (!neighbour) return false;
  const empty = $from.parent.content.size === 0;
  if (isTable(neighbour)) {
    if (!empty) return true; // a table is never taken by the key from beside it
    const other = forward ? (index > 0 ? parent.child(index - 1) : null) : (index + 1 < parent.childCount ? parent.child(index + 1) : null);
    if (!isTable(other)) return false; // the empty paragraph goes, as ProseMirror does it
    const tr = state.tr;
    // Different column counts keep the paragraph: it is the only place between the two.
    if (joinAround(state, tr, $para, forward)) view.dispatch(tr.scrollIntoView());
    return true;
  }
  if (neighbour.type.name === 'tableOfContents' && !empty) {
    // An index is selected first; the next press deletes the selection.
    const at = forward ? $para.pos + $para.nodeAfter!.nodeSize : $para.pos - neighbour.nodeSize;
    view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, at)).scrollIntoView());
    return true;
  }
  return false;
}

// Ahead of the list item's own Delete, which moves the next item instead of joining its text.
const deleteForward = (editor: Editor): boolean => besideBlock(editor, true)
  || removeBreak(editor.state, editor.view.dispatch, true) || joinNextItem(editor.state, editor.view.dispatch);

// Shift+arrow over a table from outside it: the head passes the whole table, so the text
// before (after) it stays selected; prosemirror-tables would make a cell selection of it.
function extendPast(editor: Editor, dir: 'up' | 'down' | 'left' | 'right'): boolean {
  const { state, view } = editor;
  const sel = state.selection;
  if (!(sel instanceof TextSelection)) return false;
  const forward = dir === 'down' || dir === 'right';
  const { $head, $anchor } = sel;
  let tablePos: number | null = null;
  // The outermost table around the head that does not also hold the anchor.
  for (let d = 1; d <= $head.depth && tablePos == null; d++) {
    if (isTable($head.node(d)) && !($anchor.depth >= d && $anchor.start(d) === $head.start(d))) tablePos = $head.before(d);
  }
  if (tablePos == null) {
    if (!$head.parent.isTextblock || !(dir === 'down' ? atEdge(view, 1) : dir === 'up' ? atEdge(view, -1) : view.endOfTextblock(dir))) return false;
    // The block the head leaves: the next one at the first level where it is not the last.
    for (let d = $head.depth - 1; d >= 0 && tablePos == null; d--) {
      const i = $head.index(d);
      const node = $head.node(d);
      if (forward ? i + 1 >= node.childCount : i === 0) continue;
      const next = node.child(forward ? i + 1 : i - 1);
      if (!isTable(next)) return false;
      tablePos = forward ? $head.after(d + 1) : $head.before(d + 1) - next.nodeSize;
    }
    if (tablePos == null) return false;
  }
  const table = state.doc.nodeAt(tablePos)!;
  if (sel.anchor > tablePos && sel.anchor < tablePos + table.nodeSize) return false;
  const past = Selection.findFrom(state.doc.resolve(forward ? tablePos + table.nodeSize : tablePos), forward ? 1 : -1, true);
  if (!past) return false;
  const head = dir === 'down' || dir === 'up' ? columnIn(view, past.head, forward ? 1 : -1) : past.head;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, sel.anchor, head)).scrollIntoView());
  return true;
}

export const TableJoin = Extension.create({
  name: 'tableJoin',
  // Ahead of the base keymap's Backspace/Delete and of prosemirror-tables' arrows.
  priority: 200,

  addCommands() {
    return {
      splitTable: (options) => ({ state, tr }) => splitTableAt(state, tr, !!options?.pageBreak),
    };
  },

  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor }) => besideBlock(editor, false),
      Delete: ({ editor }) => deleteForward(editor),
      'Mod-Delete': ({ editor }) => deleteForward(editor),
      'Shift-ArrowDown': ({ editor }) => extendPast(editor, 'down') || extendStep(editor.view, 1),
      'Shift-ArrowUp': ({ editor }) => extendPast(editor, 'up') || extendStep(editor.view, -1),
      'Shift-ArrowRight': ({ editor }) => extendPast(editor, 'right'),
      'Shift-ArrowLeft': ({ editor }) => extendPast(editor, 'left'),
    };
  },

  addProseMirrorPlugins() {
    return [shortcutKeymap(this.editor, { splitTable: (e) => (isInTable(e.state) ? e.commands.splitTable() || true : false) })];
  },
});
