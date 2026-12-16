// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

// Reaching a picture or a box by keyboard, as LibreOffice's Shift+F4 and its Tab between
// objects do: one floating out of the text has no caret position to arrow to.

const FRAMES = new Set(['image', 'textBox', 'frameGroup']);

/** Every picture and box in document order, by position. */
export function framePositions(doc: Editor['state']['doc']): number[] {
  const out: number[] = [];
  doc.descendants((node, pos) => {
    if (FRAMES.has(node.type.name)) out.push(pos);
    // A group is reached whole, as a click first picks it.
    return node.type.name !== 'frameGroup';
  });
  return out;
}

/** Selects the next (dir 1) or previous frame from the selection, round the end; false without one. */
export function selectFrame(editor: Editor, dir: 1 | -1): boolean {
  const { state } = editor;
  const all = framePositions(state.doc);
  if (!all.length) return false;
  const sel = state.selection;
  const on = sel instanceof NodeSelection && FRAMES.has(sel.node.type.name);
  const at = sel.from;
  const next = dir > 0
    ? all.find((p) => (on ? p > at : p >= at)) ?? all[0]
    : [...all].reverse().find((p) => p < at) ?? all[all.length - 1];
  return editor.chain().focus().setNodeSelection(next).scrollIntoView().run();
}

/** Selects the frame at `pos` (the navigator's objects), so its tab and keys apply to it. */
export function selectFrameAt(editor: Editor, pos: number): void {
  if (FRAMES.has(editor.state.doc.nodeAt(pos)?.type.name ?? '')) editor.chain().focus().setNodeSelection(pos).scrollIntoView().run();
}

/** Tab between frames, only while one is selected. */
export const tabFrame = (editor: Editor, dir: 1 | -1): boolean => {
  const sel = editor.state.selection;
  return sel instanceof NodeSelection && FRAMES.has(sel.node.type.name) && selectFrame(editor, dir);
};
