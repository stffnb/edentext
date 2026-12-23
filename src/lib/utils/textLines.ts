// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The lines line numbering counts, for the layer beside the page and the vector PDF.

/** The blocks whose lines count: list items and column lines too, as in both word
 *  processors; a table, a frame or an index is not a numbered line in either. A text box
 *  rides a paragraph, and that paragraph's own line is what counts. */
export function numberedBlocks(body: ParentNode): HTMLElement[] {
  return Array.from(body.querySelectorAll<HTMLElement>(
    ':scope > :is(p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, blockquote),'
    + ' :scope > :is(ul, ol) li > p,'
    + ' :scope > .columns-node :is(p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10)',
  )).filter((b) => !b.closest('table'));
}

/** The lines a block renders, in screen px; `column` counts the boxes it is split into. */
export function textLines(block: Element): { top: number; bottom: number; left: number; column: number }[] {
  const range = document.createRange();
  range.selectNodeContents(block);
  let rects = Array.from(range.getClientRects()).filter((r) => r.height > 0);
  // A frame is no text line of its paragraph: a floated one's band would count as an
  // extra line, an in-line one's box as a second line beside the text it shares.
  // A paragraph left with no rect at all falls back to its own box — one line.
  const frames = block.querySelectorAll('.image-node[data-wrap], .textbox-node');
  if (frames.length) {
    const fr = Array.from(frames, (f) => f.getBoundingClientRect());
    rects = rects.filter((r) => !fr.some((f) =>
      r.top >= f.top - 1 && r.bottom <= f.bottom + 1 && r.left >= f.left - 1 && r.right <= f.right + 1));
  }
  if (!rects.length) {
    const r = block.getBoundingClientRect();
    return r.height > 0 ? [{ top: r.top, bottom: r.bottom, left: r.left, column: 0 }] : [];
  }
  // One rect per run per line. A run shifted off the baseline (super/subscript, a
  // formula, a rotated char) still overlaps its line's span, so rects merge into one
  // line while a rect mostly below the span (even at squeezed spacing) opens the next.
  // A paragraph running over columns has a box in each: its lines go column by column.
  const boxes = Array.from(block.getClientRects());
  const columnOf = (r: DOMRect) => (boxes.length < 2 ? 0 : Math.max(0, boxes.findIndex((b) => r.left < b.right && r.right > b.left)));
  const lines: ReturnType<typeof textLines> = [];
  let column = -1;
  for (const { r, c } of rects.map((r) => ({ r, c: columnOf(r) })).sort((a, b) => a.c - b.c || a.r.top - b.r.top)) {
    const cur = c === column ? lines[lines.length - 1] : undefined;
    column = c;
    const overlap = cur ? Math.min(cur.bottom, r.bottom) - Math.max(cur.top, r.top) : 0;
    if (cur && overlap > Math.min(cur.bottom - cur.top, r.height) / 2) {
      cur.top = Math.min(cur.top, r.top);
      cur.bottom = Math.max(cur.bottom, r.bottom);
      cur.left = Math.min(cur.left, r.left);
    } else {
      lines.push({ top: r.top, bottom: r.bottom, left: r.left, column: c });
    }
  }
  return lines;
}

/** Where the text column at a screen `x` begins in a section of columns: its distance from
 *  the first one's left edge and the gap before it, in px of the page. 0 is the leftmost. */
export function columnStart(section: Element, x: number, zoom: number): { left: number; gap: number } {
  const s = getComputedStyle(section), n = parseInt(s.columnCount, 10) || 1, gap = parseFloat(s.columnGap) || 0;
  const from = section.getBoundingClientRect().left / zoom + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft);
  const step = (parseFloat(s.width) - (s.boxSizing === 'border-box' ? parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) + parseFloat(s.borderLeftWidth) + parseFloat(s.borderRightWidth) : 0) + gap) / n;
  const at = Math.max(0, Math.min(n - 1, Math.floor((x / zoom - from + gap / 2) / step)));
  return { left: at * step, gap };
}
