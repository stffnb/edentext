// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { listContext } from '../editor/extensions/indent';
import { someCell } from '../editor/selectedCells';
import type { LineStyle } from '../editor/extensions/textEffects';
import { setShownUnderline } from '../editor/shownFormat';

// Character and paragraph commands both chromes run with more to them than one call.

export const LINE_STYLES: LineStyle[] = ['solid', 'double', 'dotted', 'dashed', 'wavy'];

/** The mark has to exist before its line style means anything, so this turns it on too. */
export function setLineStyle(editor: Editor, mark: 'underline' | 'strike', style: LineStyle): void {
  setLineAttrs(editor, mark, { lineStyle: style });
}

/** The underline's own colour (null: the text's); like the line style, it turns the line on. */
export function setUnderlineColor(editor: Editor, color: string | null): void {
  setLineAttrs(editor, 'underline', { lineColor: color });
}

/** A thick or words-only underline, on or off; like the line style, it turns the line on. */
export function setUnderlineKind(editor: Editor, kind: 'lineBold' | 'lineWords', on: boolean): void {
  setLineAttrs(editor, 'underline', { [kind]: on || null });
}

function setLineAttrs(editor: Editor, mark: 'underline' | 'strike', attrs: Record<string, unknown>): void {
  const chain = editor.chain().focus();
  // A bare caret inside a line restyles that whole run, not just the next typed text.
  // With no run to extend over (an empty line) the mark is only stored, and moving
  // the selection would drop it.
  const caret = editor.state.selection.empty && editor.isActive(mark) ? editor.state.selection.from : null;
  if (caret !== null) chain.extendMarkRange(mark);
  // The underline starts from the line the text shows, a style's included (shownFormat.ts).
  if (mark === 'underline') chain.command(setShownUnderline(attrs));
  else chain.setMark(mark, attrs);
  if (caret !== null) chain.command(({ tr, commands }) => tr.selection.empty || commands.setTextSelection(caret));
  chain.run();
}

/** In a list the point steps a level (the Tab keymap's commands); elsewhere the
 *  paragraph's left indent steps. */
export function changeIndent(editor: Editor, dir: 1 | -1): void {
  const chain = editor.chain().focus();
  if (someCell(editor.state, (s) => listContext(s).inList)) (dir > 0 ? chain.indentListForward() : chain.indentListBackward()).run();
  else (dir > 0 ? chain.indentMore() : chain.indentLess()).run();
}

/** Whether `changeIndent` would change anything, for the buttons' disabled state. */
export function canChangeIndent(editor: Editor | null, dir: 1 | -1): boolean {
  if (!editor) return false;
  const can = editor.can();
  if (someCell(editor.state, (s) => listContext(s).inList)) return dir > 0 ? can.indentListForward() : can.indentListBackward();
  return dir > 0 ? can.indentMore() : can.indentLess();
}
