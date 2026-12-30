// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Fragment, type Node as PMNode, type NodeRange, type ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { MOVING } from './trackChanges';
import { MOVED_BLOCKS, type MovedBlocks } from './sectionMerge';
import { closeGroup } from '../undo';
import { keepEdgeSpacing } from '../edgeSpacing';
import { recordChanges } from '../../storage/trackChanges.svelte';
import { moveTableRow } from './tableReorder';
import { builtinStyleSheet, movedHeading, type StyleSheet } from '../../styles/styleSheet';

// Alt+Shift+Up/Down moves the selected paragraphs past the block before (after) them; in a
// list the items, in a table the rows. Alt+Shift+Left/Right promotes or demotes headings,
// or a list item's level. A move is one lift and put-back, which recording pairs as a move.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockMove: {
      /** Move the selected blocks, list items or table rows up (-1) or down (+1). */
      moveBlock: (dir: -1 | 1) => ReturnType;
      /** Promote (-1) or demote (+1) the selected headings, else the list items. */
      shiftOutlineLevel: (delta: -1 | 1) => ReturnType;
    };
  }
}

const isList = (n: PMNode) => n.type.name === 'bulletList' || n.type.name === 'orderedList';
const isCell = (n: PMNode) => n.type.spec.tableRole === 'cell' || n.type.spec.tableRole === 'header_cell';

// What moves: the list items the selection touches, else its blocks; 'row' in a table cell.
function movingRange($from: ResolvedPos, $to: ResolvedPos): NodeRange | 'row' | null {
  let list = -1, cell = -1;
  for (let d = $from.depth; d > 0 && list < 0 && cell < 0; d--) {
    if (isList($from.node(d))) list = d;
    else if (isCell($from.node(d))) cell = d;
  }
  if (cell > 0) return $to.depth >= cell && $to.node(cell - 2) === $from.node(cell - 2) ? 'row' : null;
  return (list > 0 ? $from.blockRange($to, isList) : null) ?? $from.blockRange($to);
}

export function moveBlocks(state: EditorState, dir: -1 | 1, dispatch?: (tr: Transaction) => void): boolean {
  const sel = state.selection;
  if (sel instanceof CellSelection) return moveTableRow(state, dir, dispatch);
  // A selected block is its own range; a selected inline node moves its paragraph.
  const block = sel instanceof NodeSelection && !sel.node.isInline;
  const range = block ? sel.$from.blockRange(sel.$to) : movingRange(sel.$from, sel.$to);
  if (range === 'row') return moveTableRow(state, dir, dispatch);
  if (!range) return false;
  const { parent, startIndex, endIndex } = range;
  const index = dir < 0 ? startIndex - 1 : endIndex;
  if (index < 0 || index >= parent.childCount) return false;
  const neighbour = parent.child(index);
  if (neighbour.type.name === 'noteSection') return false;
  // The parent must still hold its children in the new order (a list item opens with a paragraph).
  const kids: PMNode[] = [];
  parent.forEach((n) => kids.push(n));
  const moved = kids.splice(startIndex, endIndex - startIndex);
  kids.splice(dir < 0 ? startIndex - 1 : startIndex + 1, 0, ...moved);
  if (!parent.type.validContent(Fragment.from(kids))) return false;
  if (!dispatch) return true;
  const { start, end } = range;
  const content = state.doc.slice(start, end).content;
  const shift = dir < 0 ? -neighbour.nodeSize : neighbour.nodeSize;
  const tr = state.tr.delete(start, end);
  tr.insert(dir < 0 ? start - neighbour.nodeSize : start + neighbour.nodeSize, content);
  // Recorded, both places stand in the text until the move is settled.
  if (isList(parent) && !recordChanges()) keepEdgeSpacing(tr, parent.children, range.$from.start(range.depth));
  tr.setSelection(block ? NodeSelection.create(tr.doc, sel.from + shift) : TextSelection.create(tr.doc, sel.anchor + shift, sel.head + shift));
  // Each press its own undo step, however quickly they follow.
  closeGroup(tr);
  const lifted: MovedBlocks = { from: start, to: end, into: dir < 0 ? start - neighbour.nodeSize : end };
  dispatch(tr.setMeta(MOVING, true).setMeta(MOVED_BLOCKS, lifted).scrollIntoView());
  return true;
}

// The headings the selection touches, each one level up or down; null where one would leave 1…max.
function headingLevels(state: EditorState, delta: -1 | 1, max: number): { pos: number; node: PMNode; level: number }[] | null {
  const out: { pos: number; node: PMNode; level: number }[] = [];
  let other = false;
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.name === 'heading') out.push({ pos, node, level: (node.attrs.level as number) + delta });
    else other = true;
    return false;
  });
  if (!out.length || other || out.some((h) => h.level < 1 || h.level > max)) return null;
  return out;
}

export const BlockMove = Extension.create<{ maxLevel: number; sheet: () => StyleSheet }>({
  name: 'blockMove',

  addOptions() {
    return { maxLevel: 6, sheet: builtinStyleSheet };
  },

  addCommands() {
    return {
      moveBlock: (dir) => ({ state, dispatch }) => moveBlocks(state, dir, dispatch),
      shiftOutlineLevel: (delta) => ({ state, tr, dispatch, commands }) => {
        const plan = headingLevels(state, delta, this.options.maxLevel);
        if (plan) {
          // The style follows the level, as the navigator's promote does.
          if (dispatch) closeGroup(tr);
          if (dispatch) for (const h of plan) tr.setNodeMarkup(h.pos, undefined, { ...h.node.attrs, ...movedHeading(this.options.sheet(), h.node.attrs, delta) });
          return true;
        }
        if (!inListItem(state.selection.$from)) return false;
        return delta > 0 ? commands.indentListForward() : commands.indentListBackward();
      },
    };
  },
});

function inListItem($pos: ResolvedPos): boolean {
  for (let d = $pos.depth; d > 0; d--) {
    if ($pos.node(d).type.name === 'listItem') return true;
    if (isCell($pos.node(d))) return false;
  }
  return false;
}
