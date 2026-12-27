// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The text on both sides of a frame on the vector PDF's print page: the lines the page set
// (`wrapBothSides.ts`) are taken over as they stand, so no other text width moves them.

import { livePage } from './printPlaces';
import { pairTexts, textNodes, textOf } from './printNumbers';
import { drawnZoom } from '../utils/zoom';

type El = HTMLElement;

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';

// What stands before each cut in a block's text: the first part of a line and how far the
// second begins from its start, a whole line, or text a manual break ends. `fill`: on a line
// justified to the margin, the end of its last word and how wide the words stand on the page.
type Cut = { from: number; to: number; kind: 'gap' | 'end' | 'break'; wide: number; lead: number; stretch: string; fill?: { to: number; wide: number } };

/** A place in a text by its count of characters; `after` the one before it, not before the next. */
function spot(nodes: Text[], at: number, after = false): [Text, number] | null {
  for (const n of nodes) {
    if (after ? at <= n.length && at > 0 : at < n.length) return [n, at];
    at -= n.length;
  }
  return null;
}

function cutsOf(block: El, nodes: Text[], k: number): Cut[] {
  const marks = new Map<number, Cut['kind']>();
  let at = 0, moved = -1;
  const starts = nodes.map((n) => { const s = at; at += n.length; return s; });
  nodes.forEach((n, i) => {
    const el = n.parentElement!.closest<El>('[data-wrap-gap]');
    if (!el) return;
    if (el.style.marginLeft) moved = starts[i];
    if (el.hasAttribute('data-wrap-end')) marks.set(starts[i] + n.length, 'end');
    else if (el.style.marginRight) marks.set(starts[i] + n.length, 'gap');
  });
  if (!marks.size && moved < 0) return [];
  for (const br of Array.from(block.querySelectorAll('br:not(.ProseMirror-widget, .ProseMirror-trailingBreak)'))) {
    if (br.closest(BLOCKS) !== block) continue;
    const i = nodes.findIndex((n) => n.compareDocumentPosition(br) & Node.DOCUMENT_POSITION_PRECEDING);
    marks.set(i < 0 ? at : starts[i], 'break');
  }
  // WebKit gives a character's place in whole pixels, exact only at the ends of its text node.
  const x = (pos: number, after = false): number => {
    const s = spot(nodes, pos, after);
    if (!s) return 0;
    const [n, i] = s, r = document.createRange();
    r.setStart(n, after && i < n.length ? i - 1 : after ? 0 : i);
    r.setEnd(n, after ? i : i ? i + 1 : n.length);
    const rects = Array.from(r.getClientRects());
    return (after ? rects[rects.length - 1]?.right : rects[0]?.left) ?? 0;
  };
  let from = 0;
  const ends = [...marks].sort((a, b) => a[0] - b[0]), text = textOf(nodes);
  // The text's last line has no mark at its end: cut too where it holds a gap or begins past the frame.
  const tail = ends[ends.length - 1];
  if (!tail || tail[1] === 'gap' || moved >= tail[0]) ends.push([at, 'break']);
  const justified = getComputedStyle(block).textAlign === 'justify';
  return ends.flatMap(([to, kind], i) => {
    const start = from, first = spot(nodes, start)?.[0].parentElement?.closest<El>('[data-wrap-gap]');
    from = to;
    if (to <= start) return [];
    const cut: Cut = { from: start, to, kind, wide: kind === 'gap' ? (x(to) - x(start)) / k : 0, lead: parseFloat(first?.style.marginLeft ?? '') || 0, stretch: first?.style.wordSpacing ?? '' };
    const last = start + text.slice(start, to).replace(/ +$/, '').length;
    if (justified && last > start && ends.slice(i).find(([, e]) => e !== 'gap')?.[1] === 'end') cut.fill = { to: last, wide: (x(last, true) - x(start)) / k };
    return [cut];
  });
}

const KEPT = '[id], .print-frame, :not(span, a, b, strong, i, em, u, s, sub, sup, mark, code, ins, del)';
// Taking text out leaves its emptied marks beside it, whose font would still raise a line.
function dropEmptied(part: El): void {
  for (const side of ['previousSibling', 'nextSibling'] as const) {
    for (let n = part[side]; n && !n.textContent; n = part[side]) {
      if (n instanceof Element && (n.matches(KEPT) || n.querySelector(KEPT))) break;
      n.remove();
    }
  }
}

/** Sets the lines beside such a frame as the page does; where the copy's text is not the
 *  page's, its frames go back to text on one side. */
export function placeWraps(host: El): void {
  const live = livePage(), frames = Array.from(host.querySelectorAll<El>('.print-frame[data-wrap-both]'));
  if (!live || !frames.length) return;
  const k = drawnZoom(live);
  const of = (root: El) => Array.from(root.querySelectorAll<El>(BLOCKS)).filter((b) => !b.closest('.textbox-node, [data-textbox]'));
  const work: { block: El; copy: El; into: Text[]; cuts: Cut[] }[] = [];
  for (const [block, copy] of pairTexts(of(live), of(host))) {
    if (!block.querySelector('[data-wrap-gap], [data-wrap-end]')) continue;
    const nodes = textNodes(block), into = copy ? textNodes(copy) : [];
    if (!copy || textOf(nodes) !== textOf(into)) {
      for (const f of frames) f.removeAttribute('data-wrap-both');
      return;
    }
    work.push({ block, copy, into, cuts: cutsOf(block, nodes, k) });
  }
  for (const { block, copy, into, cuts } of work) {
    if (block.hasAttribute('data-wrap-item')) copy.setAttribute('data-wrap-item', '');
    copy.style.textAlign = getComputedStyle(block).textAlign;
    // The lines beside the frame stay on its page.
    const lines = cuts.filter((c) => c.kind !== 'gap').length;
    if (lines > 1) copy.style.orphans = String(lines);
    if (!copy.querySelector('.print-frame[data-wrap-both]')) copy.style.breakBefore = 'avoid';
    for (const c of cuts.reverse()) {
      const a = spot(into, c.from), b = spot(into, c.to, true);
      if (!a || !b) continue;
      const range = document.createRange();
      range.setStart(...a);
      range.setEnd(...b);
      const part = document.createElement('span');
      part.className = 'print-wrap';
      if (c.kind === 'gap') part.style.width = `${Math.round(c.wide * 100) / 100}px`;
      if (c.lead) part.style.marginLeft = `${c.lead}px`;
      part.style.wordSpacing = c.stretch;
      part.append(range.extractContents());
      range.insertNode(part);
      dropEmptied(part);
      const end = c.fill && spot(textNodes(part), c.fill.to - c.from, true);
      if (c.fill && end) {
        const words = document.createElement('span');
        words.className = 'print-fill';
        words.style.width = `${Math.round(c.fill.wide * 100) / 100}px`;
        range.setStart(part, 0);
        range.setEnd(...end);
        words.append(range.extractContents());
        part.prepend(words);
        dropEmptied(words);
      }
      if (c.kind === 'end') part.after(document.createElement('br'));
    }
  }
}

// The part that ends a line takes no width, so nothing sends it to the next one. The editor's
// engine spreads what its measured word spacing leaves of a justified line; here it does too.
export const WRAP_CSS = `.print-wrap { display: inline-block; width: 0; text-indent: 0; text-align: left; white-space: pre; }
.print-fill { display: inline-block; text-align: justify; text-align-last: justify; }
`;
