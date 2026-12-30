// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Turned text in a cell that runs over a page break (pageBreaks.ts): it stands whole in one of
// the cell's parts, its lines as long as that part (docs/architecture/row-spans.md).

/** A cell's part on one page: from its first page's top down, and the room for its text there. */
export type CellPart = { lead: number; height: number };

const px = (v: string) => parseFloat(v) || 0;

/** The cell's height that is not text: its padding and its half of the collapsed borders. */
export function cellChrome(cell: HTMLElement): number {
  const cs = getComputedStyle(cell), half = cs.borderCollapse === 'collapse' ? 2 : 1;
  return px(cs.paddingTop) + px(cs.paddingBottom) + (px(cs.borderTopWidth) + px(cs.borderBottomWidth)) / half;
}

// Whether the text, set in lines `height` long, fits the cell's width. Measured on a copy, as
// the page's own lines follow the part this decides on.
function fits(cell: HTMLElement, height: number, host: HTMLElement): boolean {
  const cs = getComputedStyle(cell);
  const probe = document.createElement('div');
  probe.className = 'tiptap';
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;left:0;top:0;height:0;min-height:0;overflow:hidden;visibility:hidden';
  const table = probe.appendChild(document.createElement('table'));
  const copy = table.appendChild(document.createElement('tbody')).appendChild(document.createElement('tr')).appendChild(cell.cloneNode(true) as HTMLElement);
  copy.style.cssText += `;display:block;overflow-wrap:normal;word-break:normal;box-sizing:content-box;padding:0;border:0;width:${cell.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight)}px;height:${height}px`;
  for (const [name, value] of [['--row-text', `${height}px`], ['--row-part', `${height}px`], ['--row-lead', '0px'], ['--row-rest', '0px']]) copy.style.setProperty(name, value);
  host.append(probe);
  const blocks = Array.from(copy.children).filter((k) => getComputedStyle(k).position !== 'absolute');
  const boxes = blocks.map((k) => k.getBoundingClientRect());
  // A word longer than the part would be broken in it.
  const range = document.createRange(), frame = copy.getBoundingClientRect();
  range.selectNodeContents(copy);
  const long = Array.from(range.getClientRects()).some((r) => r.top < frame.top - 1 || r.bottom > frame.bottom + 1);
  const used = boxes.length ? Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left)) : 0;
  const room = copy.getBoundingClientRect().width;
  probe.remove();
  return !long && used <= room + 0.5;
}

/** The part a cut cell's turned text stands in: the first it fits, else the tallest, so that
 *  a few px at a page's foot never hide it. */
export function turnedPart<P extends CellPart>(cell: HTMLElement, parts: P[], host: HTMLElement): P {
  return parts.find((p) => p.height > 0 && fits(cell, p.height, host))
    ?? parts.reduce((a, b) => (b.height > a.height ? b : a));
}
