// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { AUTHORED } from './trackChanges';

// A checklist: paragraphs (list items' too) that open with a checkbox form control and a
// space, as both word processors build one, so the box is a `w14:checkbox` content control
// in DOCX and a `loext:content-control` in ODF and a click ticks it (`contentControl.ts`).
// Enter in such a paragraph opens the next one with a fresh box; on an empty one it ends the list.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    checklist: {
      /** Gives every selected paragraph a box, or takes them off where all have one. */
      toggleChecklist: () => ReturnType;
    };
  }
}

const BLOCKS = new Set(['paragraph', 'heading']);

/** Whether a textblock opens with a checkbox control. */
export function isChecklistBlock(node: PMNode | null | undefined): boolean {
  const first = node?.firstChild;
  return !!node && BLOCKS.has(node.type.name) && first?.type.name === 'contentControl' && first.attrs.kind === 'checkbox';
}

// The paragraphs and headings the selection touches, with their positions.
function blocksOf(state: EditorState): { node: PMNode; pos: number }[] {
  const out: { node: PMNode; pos: number }[] = [];
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock) {
      if (BLOCKS.has(node.type.name)) out.push({ node, pos });
      return false;
    }
    return true;
  });
  return out;
}

// What a box takes up at a block's start: the control and one space after it.
function boxSize(block: PMNode): number {
  const after = block.childCount > 1 ? block.child(1) : null;
  return 1 + (after?.isText && after.text!.startsWith(' ') ? 1 : 0);
}

function addBox(tr: Transaction, pos: number): void {
  const schema = tr.doc.type.schema;
  const marks = tr.doc.nodeAt(pos)?.firstChild?.marks ?? [];
  tr.insert(pos + 1, [schema.nodes.contentControl.create({ kind: 'checkbox' }, null, marks), schema.text(' ', marks)]);
}

export function checklistActive(state: EditorState): boolean {
  const blocks = blocksOf(state);
  return blocks.length > 0 && blocks.every(({ node }) => isChecklistBlock(node));
}

const key = new PluginKey('checklist');
// Set by Enter in a box's paragraph for the transaction that splits it.
let entered = false;

export const Checklist = Extension.create({
  name: 'checklist',
  // Ahead of the list item's Enter, which would split the item before this one sees the key.
  priority: 1100,

  addCommands() {
    return {
      toggleChecklist: () => ({ state, tr, dispatch }) => {
        if (!state.schema.nodes.contentControl) return false;
        const blocks = blocksOf(state);
        if (!blocks.length) return false;
        if (!dispatch) return true;
        const off = blocks.every(({ node }) => isChecklistBlock(node));
        // From the end, so the positions before stay where they were.
        for (const { node, pos } of [...blocks].reverse()) {
          if (off) tr.delete(pos + 1, pos + 1 + boxSize(node));
          else if (!isChecklistBlock(node)) addBox(tr, pos);
        }
        return true;
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { state, view } = this.editor;
        const { $from, empty } = state.selection;
        if (!empty || !isChecklistBlock($from.parent)) return false;
        const block = $from.parent, start = $from.start();
        // A box with nothing after it: Enter takes the box off, as on an empty list item.
        if (!block.textContent.trim() && block.childCount <= 2) {
          const tr = state.tr.delete(start, start + boxSize(block));
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start)));
          return true;
        }
        // The caret in front of the box splits as anywhere; behind it, the new paragraph gets one.
        if ($from.parentOffset < boxSize(block)) return false;
        entered = true;
        queueMicrotask(() => { entered = false; });
        return false;
      },
    };
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      appendTransaction: (trs, _old, state) => {
        if (!entered || !trs.some((t) => t.docChanged)) return null;
        entered = false;
        const { $from } = state.selection;
        if (!BLOCKS.has($from.parent.type.name) || isChecklistBlock($from.parent) || $from.parentOffset !== 0) return null;
        // The block before the caret's, in its list item or beside it, held the box.
        let before = state.doc.resolve($from.before()).nodeBefore;
        if (!before && $from.depth > 1 && $from.node(-1).type.name === 'listItem') before = state.doc.resolve($from.before(-1)).nodeBefore?.firstChild ?? null;
        if (!isChecklistBlock(before)) return null;
        const tr = state.tr;
        addBox(tr, $from.before());
        return tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2)).setMeta(AUTHORED, true);
      },
    })];
  },
});
