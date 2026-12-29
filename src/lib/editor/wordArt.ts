// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { fitPicture } from '../components/pictureFit';
import { presetAttrs, type TextEffectPreset } from './extensions/textEffects';
import { findTextBox } from './extensions/textBox';

// Insert ▸ WordArt: large bold text in a borderless box, in one of these looks — a fill
// with an outline, a shadow or a glow, each one the text effects draw and both formats
// keep. The warp is the Shape Format tab's Transform (utils/textWarp.ts).
const SHADOW = { color: '#000000', alpha: 0.4, dxPt: 2.12, dyPt: 2.12, blurPt: 4 };
export const WORDART_STYLES: TextEffectPreset[] = [
  { color: '#4472C4', textShadow: SHADOW },
  { color: '#FFFFFF', textOutline: { color: '#4472C4', widthPt: 1 } },
  { color: '#ED7D31', textOutline: { color: '#843C0C', widthPt: 0.75 } },
  { color: '#1F3864', textOutline: { color: '#9DC3E6', widthPt: 1.5 }, textShadow: SHADOW },
  { color: '#000000', textGlow: { color: '#FFC000', alpha: 0.6, radiusPt: 8 } },
  { color: '#70AD47', textGlow: { color: '#A9D18E', alpha: 0.6, radiusPt: 8 } },
  { color: '#FFFFFF', textOutline: { color: '#2F5597', widthPt: 0.5 }, textGlow: { color: '#2F5597', alpha: 0.6, radiusPt: 5 } },
  { color: '#C00000', textOutline: { color: '#000000', widthPt: 0.5 }, textShadow: { color: '#000000', alpha: 0.6, dxPt: 0, dyPt: 2, blurPt: 1 } },
];

const WORDART_PT = 36;

/** Inserts WordArt in `style` at the caret, its sample text selected so typing replaces it. */
export function insertWordArt(editor: Editor, style: TextEffectPreset, text: string): boolean {
  const { schema } = editor.state;
  const look = schema.marks.textStyle?.create({ ...presetAttrs(style), fontSize: `${WORDART_PT}pt` });
  const bold = schema.marks.bold?.create();
  if (!look) return false;
  const para = schema.nodes.paragraph.create({ textAlign: 'center' }, schema.text(text, bold ? [bold, look] : [look]));
  return editor.chain().focus()
    .insertTextBox({ width: fitPicture(editor, 420, 1).width, height: 90, fillColor: null, strokeColor: null, paddingCm: 0.1, textVAlign: 'middle' }, para)
    .command(({ tr }) => {
      const pos = tr.selection.from;
      if (tr.doc.nodeAt(pos)?.type.name !== 'textBox') return false;
      tr.setSelection(TextSelection.create(tr.doc, pos + 2, pos + 2 + text.length));
      return true;
    })
    .run();
}

/** Text selected inside a box (WordArt or not) takes a gallery look rather than a new box. */
export function restylesWordArt(editor: Editor | null): boolean {
  return !!editor && !editor.state.selection.empty && !!findTextBox(editor.state);
}

/** A WordArt gallery pick: restyles the selected text in a box, else inserts new WordArt. */
export function pickWordArt(editor: Editor, style: TextEffectPreset, text: string): boolean {
  return restylesWordArt(editor)
    ? editor.chain().focus().applyTextEffectPreset(style).run()
    : insertWordArt(editor, style, text);
}
