// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { pageRoomExtra } from '../editor/extensions/webColumn';
import { pageOfElement, readVerticalMargins } from '../editor/extensions/pageBreaks';

// What a line holds below its baseline, where a picture in the line stands: the descent of
// its font and the leading under it.
function belowBaseline(block: Element): number {
  const cs = getComputedStyle(block);
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return 0;
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const m = ctx.measureText('x');
  const line = parseFloat(cs.lineHeight);
  const leading = Number.isFinite(line) ? line - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent : 0;
  return m.fontBoundingBoxDescent + Math.max(0, leading / 2);
}

/**
 * The size a picture is inserted at: its own, held within the text area of the caret's (or
 * `pos`'s) page and section. In height the whole line has to fit there, as in Word and
 * LibreOffice, or the picture would run over the end of every page.
 */
export function fitPicture(editor: Editor, width: number, height: number, pos = editor.state.selection.from): { width: number; height: number } {
  const root = editor.view.dom as HTMLElement;
  const at = editor.view.domAtPos(Math.min(pos, editor.state.doc.content.size));
  const inner = at.node instanceof Element ? at.node.children[at.offset] ?? at.node : at.node.parentElement;
  let top: Element | null = inner;
  while (top?.parentElement && top.parentElement !== root) top = top.parentElement;
  const block = inner?.closest('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, pre') ?? top ?? root;
  // In a columns section a line is as wide as its column.
  const wide = (top?.classList.contains('columns-node') ? block : top ?? root) as HTMLElement;
  const cs = getComputedStyle(wide);
  const maxW = Math.floor(wide.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) + pageRoomExtra(wide));

  // A header or footer reads the body's pages too: its own editor has none.
  const body = root.closest('.tiptap-host') ? root : document.querySelector<HTMLElement>('.tiptap-host .tiptap') ?? root;
  const { grid } = readVerticalMargins(body);
  const page = body === root && top instanceof HTMLElement ? pageOfElement(editor.view, top, grid) : 1;
  const room = (p: number) => grid.contentBottomOf(p) - grid.contentTopOf(p);
  // It may move on to the section's next page, whose header can reach further.
  const maxH = Math.floor((grid.heightOf(page + 1) === grid.heightOf(page) ? Math.min(room(page), room(page + 1)) : room(page)) - Math.ceil(belowBaseline(block)));

  const scale = Math.min(1, maxW > 0 ? maxW / width : 1, maxH > 0 ? maxH / height : 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}
