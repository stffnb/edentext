// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The line numbers of the vector PDF: the ones the page shows, each hung on the text of its
// line, so it stays beside that text where the engine breaks a page or line elsewhere.

import { livePage } from './printPlaces';
import { numberedBlocks, textLines } from '../utils/textLines';
import { drawnZoom } from '../utils/zoom';

type El = HTMLElement;

// The text nodes of a block, without what a frame or an editor widget in it holds.
export function textNodes(block: El): Text[] {
  const skip = '.ProseMirror-widget, .print-line-number, .image-node, .textbox-node, .print-frame, [data-textbox]';
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) =>
    n instanceof Text ? NodeFilter.FILTER_ACCEPT : (n as El).matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
  const out: Text[] = [];
  while (walk.nextNode()) out.push(walk.currentNode as Text);
  return out;
}
export const textOf = (nodes: Text[]) => nodes.map((n) => n.data).join('');

/** The editor's paragraphs with their copies on the print page, which lacks the ones a view
 *  hides: by order where both have as many, else by their text. */
export function pairTexts(blocks: El[], copies: El[]): Map<El, El | undefined> {
  if (blocks.length === copies.length) return new Map(blocks.map((b, i) => [b, copies[i]]));
  const texts = copies.map((c) => textOf(textNodes(c)));
  let from = 0;
  return new Map(blocks.map((b) => {
    const c = texts.indexOf(textOf(textNodes(b)), from);
    if (c >= 0) from = c + 1;
    return [b, copies[c]];
  }));
}
export const pairBlocks = (live: El, host: El): Map<El, El | undefined> => pairTexts(numberedBlocks(live), numberedBlocks(host));

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
const JOINS = ['data-pjoin-prev', 'data-pjoin-next'], SPACES = ['pm-ctx-before', 'pm-ctx-after', 'pm-box-space'];
const FLOW = ['data-keep-next', 'data-keep-lines', 'data-widow-control'];
// The editor's paragraphs with their copies, those in tables too where both have as many.
function pairAll(live: El, host: El): Iterable<readonly [El, El | undefined]> {
  const of = (root: El) => Array.from(root.querySelectorAll<El>(BLOCKS)).filter((b) => !b.closest('.textbox-node, [data-textbox]'));
  const blocks = of(live), copies = of(host);
  return blocks.length === copies.length ? blocks.map((b, i) => [b, copies[i]] as const) : pairBlocks(live, host);
}

/** What a paragraph's style says of the page's end, as the editor decorates it: kept with the
 *  next, its lines kept together, no widow control. */
export function takeFlowFlags(host: El): void {
  const live = livePage();
  if (!live?.querySelector(FLOW.map((a) => `[${a}]`).join())) return;
  for (const [block, copy] of pairAll(live, host)) {
    for (const a of FLOW) if (copy && block.hasAttribute(a)) copy.setAttribute(a, block.getAttribute(a)!);
  }
}

/** What a paragraph's neighbours change of it, as the editor decorates it: borders of like ones
 *  drawn as one box, no space between two of a style. */
export function takeNeighbourLooks(host: El): void {
  const live = livePage();
  if (!live?.querySelector([...JOINS.map((a) => `[${a}]`), ...SPACES.map((c) => `.${c}`)].join())) return;
  for (const [block, copy] of pairAll(live, host)) {
    if (!copy) continue;
    for (const a of JOINS) if (block.hasAttribute(a)) copy.setAttribute(a, '');
    for (const c of SPACES) if (block.classList.contains(c)) copy.classList.add(c);
    const above = block.style.getPropertyValue('--after-above');
    if (above) copy.style.setProperty('--after-above', above);
  }
}

/** How a picture stands in its line on the page: alone there, no descent hangs below it. */
export function alignPictures(host: El): void {
  const live = livePage();
  if (!live?.querySelector('.image-node') || !host.querySelector('img')) return;
  for (const [block, copy] of pairAll(live, host)) {
    const shown = Array.from(block.querySelectorAll<El>('.image-node:not(.frame-group)')).filter((f) => !f.closest('.textbox-node, .ProseMirror-widget'));
    if (!shown.length || !copy) continue;
    const copies = Array.from(copy.querySelectorAll<El>('img')).filter((f) => !f.closest('[data-textbox]'));
    if (copies.length !== shown.length) continue;
    shown.forEach((f, i) => {
      const { display, verticalAlign, marginTop, marginBottom } = getComputedStyle(f);
      if (display === 'inline-block') Object.assign(copies[i].style, { verticalAlign, marginTop, marginBottom });
    });
  }
}

/** The space above a block a manual page break moves, which the page's rules may drop or
 *  shorten there and a columns section takes on itself (pageBreaks.ts). */
export function takeBreakSpaces(host: El): void {
  const live = livePage();
  if (!live?.querySelector('[data-page-break-spacer]')) return;
  const px = (v: string) => parseFloat(v) || 0;
  const of = (root: El) => Array.from(root.querySelectorAll<El>('[data-page-break-before="page"]')).filter((b) => !b.closest('table, .textbox-node, [data-textbox]'));
  const blocks = of(live), copies = of(host);
  if (blocks.length !== copies.length) return;
  blocks.forEach((block, i) => {
    const section = copies[i].closest<El>('[data-opens-page]'), from = section ? block.closest<El>('.columns-node') : block;
    if (!from || from === live.firstElementChild) return;
    let above = from.previousElementSibling as El | null;
    while (above?.dataset.pageBreakSpacer) above = above.previousElementSibling as El | null;
    // A list's last paragraph has the space below it.
    let below = 0;
    for (let el = above; el; el = el.matches('ul, ol, li') ? el.lastElementChild as El | null : null) below = Math.max(below, px(getComputedStyle(el).marginBottom));
    const cs = getComputedStyle(from), to = (section ?? copies[i]).style;
    to.setProperty('padding-top', cs.paddingTop, section ? '' : 'important');
    // An index opens its page with its title, whose space falls away above it.
    if (block.matches('.toc')) (copies[i].firstElementChild as El | null)?.style.setProperty('margin-top', '0');
    if (!section) to.setProperty('margin-top', `${Math.max(0, px(cs.marginTop) - below)}px`, 'important');
  });
}

/** Keeps a paragraph of three lines whole, as the editor does with two to stay and two to
 *  go on: the engine would leave its last line alone on the next page. */
export function keepShortBlocks(host: El): void {
  const live = livePage();
  if (!live) return;
  for (const [block, copy] of pairBlocks(live, host)) {
    if (copy && block.offsetHeight < 200 && block.dataset.widowControl !== 'false' && !block.closest('td, th') && textLines(block).length === 3) copy.style.breakInside = 'avoid';
  }
}

/** Breaks a paragraph where the editor takes a floated frame on to the next page with its line:
 *  the engine would move the frame alone and run the text on above it. */
export function breakBeforeFrames(host: El): void {
  const live = livePage();
  if (!live?.querySelector('[data-page-break-spacer]')) return;
  for (const [block, copy] of pairBlocks(live, host)) {
    if (!copy || block.closest('td, th, .columns-node')) continue;
    const spacers = Array.from(block.querySelectorAll<El>(':scope > [data-page-break-spacer]')), opens = block.previousElementSibling?.matches('[data-page-break-spacer]');
    if (!spacers.length && !opens) continue;
    const nodes = textNodes(block), text = textOf(nodes);
    const frames = Array.from(block.querySelectorAll<El>('.image-node, .textbox-node')).filter((f) => f.style.float && f.dataset.pageFloat == null);
    // The whole paragraph, where its first lines have the frame.
    const near = (parseFloat(getComputedStyle(block).lineHeight) || 24) * 1.5 * drawnZoom(block), top = block.getBoundingClientRect().top;
    if (opens && frames.some((f) => f.getBoundingClientRect().top - top < near)) copy.style.breakBefore = 'page';
    const broken: El[] = [];
    for (const spacer of spacers) {
      const end = spacer.getBoundingClientRect().bottom, line = 24 * drawnZoom(block);
      if (!frames.some((f) => Math.abs(f.getBoundingClientRect().top - end) < line && spacer.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      const before = textOf(nodes.filter((n) => n.compareDocumentPosition(spacer) & Node.DOCUMENT_POSITION_FOLLOWING)).length;
      const last = before ? spotIn(copy!, text, before - 1) : null;
      if (!last) continue;
      const stop = document.createElement('span');
      stop.style.cssText = 'display: block; break-before: page';
      const rest = last.at + 1 < last.node.length ? last.node.splitText(last.at + 1) : last.node.nextSibling;
      last.node.parentNode!.insertBefore(stop, rest);
      // A word broken there has its hyphen from the editor: the forced break draws none.
      if (spacer.previousElementSibling?.matches('.pb-hyphen')) broken.push(stop);
    }
    for (const stop of broken) stop.before('-');
  }
}

// The place of `text`'s character `at` in `whole`, which has a note's number more or a hidden run less; -1 where they part.
function alongside(text: string, whole: string, at: number): number {
  const like = 12;
  let i = 0, j = 0;
  while (i < at || (i === at && text[i] !== whole[j])) {
    if (text[i] === whole[j]) { i++; j++; continue; }
    let d = 1;
    for (; d <= Math.max(text.length - i, whole.length - j); d++) {
      if (whole.startsWith(text.slice(i, i + like), j + d)) { j += d; break; }
      if (text.startsWith(whole.slice(j, j + like), i + d)) { i += d; break; }
    }
    if (d > Math.max(text.length - i, whole.length - j) && text[i] !== whole[j]) return -1;
  }
  return j;
}

/** Where character `at` of a paragraph's text stands in its copy, whose text may be shorter. */
export function spotIn(copy: El, text: string, at: number): { node: Text; at: number } | null {
  const into = textNodes(copy), whole = textOf(into);
  let spot = at < 0 ? -1 : whole === text ? at : alongside(text, whole, at);
  if (spot < 0) return null;
  for (const node of into) {
    if (spot < node.length) return { node, at: spot };
    spot -= node.length;
  }
  return null;
}

// Every character of a block with the place it shows at, hidden ones left out.
export function* characters(nodes: Text[]): Generator<{ at: number; rect: DOMRect }> {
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
  const live = livePage();
  const shown = live ? Array.from(live.closest('.paper')!.querySelectorAll<El>('.line-number-layer > .line-number')) : [];
  if (!live || !shown.length) return false;
  const k = drawnZoom(live);
  const marks = shown.map((el) => { const r = el.getBoundingClientRect(); return { label: el.textContent ?? '', y: (r.top + r.bottom) / 2, right: r.right }; });
  let next = 0;
  for (const [block, copy] of pairBlocks(live, host)) {
    if (next >= marks.length) break;
    const nodes = textNodes(block), text = textOf(nodes);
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
    copy.style.position = 'relative';
    for (const { at, end, label, left, tall } of spots.reverse()) {
      const mark = document.createElement('span');
      mark.className = 'print-line-number';
      mark.setAttribute('aria-hidden', 'true');
      mark.style.left = `${Math.round(left * 100) / 100}px`;
      if (tall) mark.style.height = `${tall}px`;
      mark.appendChild(document.createElement('span')).textContent = label;
      const spot = spotIn(copy, text, at);
      if (!spot) { copy.prepend(mark); continue; }
      const range = document.createRange();
      range.setStart(spot.node, Math.min(spot.node.length, spot.at + end - at));
      range.insertNode(mark);
    }
  }
  return true;
}

/** As high as its line, whose middle the number stands at. */
export const NUMBERS_CSS = `
.print-line-number { position: absolute; width: 0; height: 1lh; display: inline-flex; align-items: center; justify-content: flex-end; direction: ltr; }
.print-line-number > span { font: 10pt/1 var(--font-serif); letter-spacing: 0; text-transform: none; text-indent: 0; white-space: nowrap; color: var(--color-page-text); }
`;
