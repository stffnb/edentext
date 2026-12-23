// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The line numbers of the vector PDF: the ones the page shows, each hung on the text of its
// line, so it stays beside that text where the engine breaks a page or line elsewhere.

import { numberedBlocks, textLines } from '../utils/textLines';

type El = HTMLElement;

// The text nodes of a block, without what a frame or an editor widget in it holds.
function textNodes(block: El): Text[] {
  const skip = '.ProseMirror-widget, .image-node, .textbox-node, .print-frame, [data-textbox]';
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) =>
    n instanceof Text ? NodeFilter.FILTER_ACCEPT : (n as El).matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
  const out: Text[] = [];
  while (walk.nextNode()) out.push(walk.currentNode as Text);
  return out;
}
const textOf = (nodes: Text[]) => nodes.map((n) => n.data).join('');

// Every character of a block with the place it shows at, hidden ones left out.
function* characters(nodes: Text[]): Generator<{ at: number; rect: DOMRect }> {
  const range = document.createRange();
  let start = 0;
  for (const node of nodes) {
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = Array.from(range.getClientRects()).pop();
      if (rect?.height) yield { at: start + i, rect };
    }
    start += node.length;
  }
}

/** Hangs the page's line numbers on the print page's text; false where the page has none. */
export function placeLineNumbers(host: El): boolean {
  const live = document.querySelector<El>('.paper .tiptap-host:not([data-split-pane]) > .tiptap');
  const shown = live ? Array.from(live.closest('.paper')!.querySelectorAll<El>('.line-number-layer > .line-number')) : [];
  if (!live || !shown.length) return false;
  const k = live.getBoundingClientRect().width / live.offsetWidth || 1;
  const marks = shown.map((el) => { const r = el.getBoundingClientRect(); return { label: el.textContent ?? '', y: (r.top + r.bottom) / 2, right: r.right }; });
  const blocks = numberedBlocks(live), copies = numberedBlocks(host);
  const same = blocks.length === copies.length;
  let next = 0, copied = 0;
  for (const [n, block] of blocks.entries()) {
    if (next >= marks.length) break;
    const nodes = textNodes(block), text = textOf(nodes);
    // Without the text a view hides, a block may be missing or shorter on the print page.
    let c = n;
    if (!same) {
      c = copies.findIndex((b, i) => i >= copied && textOf(textNodes(b)) === text);
      if (c >= 0) copied = c + 1;
    }
    const copy = copies[c] as El | undefined;
    const spots: { at: number; end: number; label: string; left: number; tall: number }[] = [];
    const boxes = Array.from(block.getClientRects()), chars = characters(nodes);
    let char = chars.next();
    for (const line of textLines(block)) {
      const mark = marks[next];
      if (!mark || Math.abs((line.top + line.bottom) / 2 - mark.y) > 2) continue;
      next++;
      // The line's first character: those before it stand higher, or in the column before.
      const inLine = ({ rect: r }: { rect: DOMRect }) => { const y = (r.top + r.bottom) / 2; return y > line.top && y < line.bottom && (boxes.length < 2 || boxes.findIndex((b) => r.left < b.right && r.right > b.left) === line.column); };
      while (!char.done && !inLine(char.value)) char = chars.next();
      const at = char.done ? -1 : char.value.at;
      // Up to the end of its first word, where no letter pair is parted and no line ends before it.
      let end = at;
      while (!char.done && inLine(char.value) && /\S/.test(text[char.value.at])) { end = char.value.at + 1; char = chars.next(); }
      const height = (line.bottom - line.top) / k;
      // A picture in the line makes it taller than its text.
      spots.push({ at, end, label: mark.label, left: (mark.right - boxes[line.column].left) / k, tall: height > 1.5 * parseFloat(getComputedStyle(block).lineHeight) ? height : 0 });
    }
    if (!copy || !spots.length) continue;
    const into = textNodes(copy), whole = textOf(into);
    copy.style.position = 'relative';
    for (const { at, end, label, left, tall } of spots.reverse()) {
      const mark = document.createElement('span');
      mark.className = 'print-line-number';
      mark.setAttribute('aria-hidden', 'true');
      mark.style.left = `${Math.round(left * 100) / 100}px`;
      if (tall) mark.style.height = `${tall}px`;
      mark.appendChild(document.createElement('span')).textContent = label;
      let spot = at < 0 ? -1 : whole === text ? at : whole.indexOf(text.slice(at, at + 20));
      const node = spot < 0 ? undefined : into.find((t) => (spot < t.length ? true : ((spot -= t.length), false)));
      if (!node) { copy.prepend(mark); continue; }
      const range = document.createRange();
      range.setStart(node, Math.min(node.length, spot + end - at));
      range.insertNode(mark);
    }
  }
  return true;
}

/** As high as its line, whose middle the number stands at. */
export const NUMBERS_CSS = `
.print-line-number { position: absolute; width: 0; height: 1lh; display: inline-flex; align-items: center; justify-content: flex-end; direction: ltr; }
.print-line-number > span { font: 10pt/1 var(--font-serif); letter-spacing: 0; text-transform: none; text-indent: 0; white-space: nowrap; color: #000; }
`;
