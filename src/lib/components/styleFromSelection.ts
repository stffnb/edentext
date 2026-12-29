// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { blockStyleName } from '../editor/extensions/paragraphStyle';
import { DEFAULT_STYLE, propsFromBlock, resolveStyle, styleDelta } from '../styles/styleSheet';
import { putStyle, styleSheet } from '../styles/sheet.svelte';

// Styles made or updated from the formatting at the cursor: the style manager's buttons and
// the right click on a style in the ribbon.

// The cursor's block, with the marks of its first text run.
export function blockFormatting(editor: Editor) {
  const node = editor.state.selection.$from.parent;
  const first = node.firstChild;
  return {
    node,
    current: blockStyleName(node as never),
    shown: propsFromBlock(node as never, (first?.marks ?? []) as never),
  };
}

// The marks of the selection's first run — the raw material for a character style.
export function runFormatting(editor: Editor) {
  const { from, to, empty } = editor.state.selection;
  const marks = empty
    ? editor.state.storedMarks ?? editor.state.selection.$head.marks()
    : (editor.state.doc.nodeAt(from) ?? editor.state.doc.nodeAt(Math.max(0, to - 1)))?.marks ?? [];
  return propsFromBlock({ attrs: {} }, marks as never).text;
}

// Drop the direct marks the new style now carries, then apply it — as in LibreOffice.
export function applyCharStyle(editor: Editor, name: string, text: ReturnType<typeof runFormatting>) {
  if (!text) return;
  const chain = editor.chain().focus();
  if (text.bold) chain.unsetBold();
  if (text.italic) chain.unsetItalic();
  if (text.underline) chain.unsetUnderline();
  if (text.strike) chain.unsetStrike();
  if (text.fontFamily) chain.unsetFontFamily();
  if (text.fontFamilyAsian) chain.unsetFontFamilyAsian();
  if (text.fontSizePt != null) chain.unsetFontSize();
  if (text.color) chain.unsetColor();
  if (text.fontFeatures) chain.setMark('textStyle', { fontFeatures: null });
  chain.removeEmptyTextStyle().setCharacterStyle(name).run();
}

/** Gives the style the formatting at the cursor and applies it there. */
export function updateStyleFromSelection(editor: Editor, family: 'paragraph' | 'character', name: string): void {
  const sheet = styleSheet();
  const style = sheet[family][name];
  if (!style) return;
  if (family === 'character') {
    const text = runFormatting(editor);
    putStyle({ ...style, text: { ...style.text, ...text } }, 'character');
    applyCharStyle(editor, name, text);
    return;
  }
  const own = styleDelta(blockFormatting(editor).shown, resolveStyle(sheet, style.parent ?? DEFAULT_STYLE));
  putStyle({ ...style, para: { ...style.para, ...own.para }, text: { ...style.text, ...own.text } });
  editor.commands.setParagraphStyle(name);
  editor.commands.clearDirectFormatting();
}
