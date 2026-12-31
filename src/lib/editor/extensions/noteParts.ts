// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A footnote longer than its page goes on at the foot of the next ones (pageBreaks.ts,
// docs/architecture/notes.md).

import type { FootnoteBox } from './pageBreaks';

/** A note's lines over all its paragraphs: where each ends, in the px its anchor claims.
 *  `boxes`: each paragraph, its first line and where its lines begin in its own box. */
export type NoteLines = { ends: number[]; boxes: Map<FootnoteBox, { first: number; starts: number[] }> };
/** The lines `from` up to `to` of a note, at the foot of a page. */
export type NotePart = { page: number; from: number; to: number };
/** A stretch of a note paragraph's box and the document y it stands at. */
export type NoteStretch = { from: number; to: number; y: number };

/** The least number of lines a note begins with on its anchor's page, as in LibreOffice. */
const LEAST_LINES = 2;
const SLACK_PX = 0.5;
const GAP = '[data-note-gap]';

const lineEnd = (lines: NoteLines, line: number) => (line ? lines.ends[line - 1] : 0);
export const partHeight = (lines: NoteLines, { from, to }: { from: number; to: number }) => lineEnd(lines, to) - lineEnd(lines, from);
export const leastStart = (lines: NoteLines) => lines.ends[Math.min(LEAST_LINES, lines.ends.length) - 1] ?? 0;

/** Takes the gaps of the last layout out of the way until the answer is called: once a pass, as
 *  each turn lays a long note out anew. */
export function hideGaps(dom: HTMLElement): () => void {
  const gaps = Array.from(dom.querySelectorAll<HTMLElement>(GAP));
  for (const gap of gaps) gap.style.display = 'none';
  return () => { for (const gap of gaps.splice(0)) gap.style.display = ''; };
}

export function noteLines(boxes: FootnoteBox[], tops: (el: HTMLElement) => number[], scale: number): NoteLines {
  const out: NoteLines = { ends: [], boxes: new Map() };
  let above = 0;
  for (const box of boxes) {
    const read = tops(box.el), starts = read.length ? read.map((top) => (top - read[0]) / scale) : [0];
    out.boxes.set(box, { first: out.ends.length, starts });
    starts.forEach((_, i) => out.ends.push(above + (i + 1 < starts.length ? box.lead + starts[i + 1] : box.height)));
    above += box.height;
  }
  return out;
}

/** Gives a note's lines, or those from `line` on, their pages from its anchor's (`at`) on: `room(page)` is what each has left,
 *  `empty(page)` whether nothing is claimed there, so that every such page takes a line. */
export function partNote(lines: NoteLines, page: number, room: (page: number) => number, empty: (page: number) => boolean, line = 0, at = page): NotePart[] {
  const parts: NotePart[] = [], all = lines.ends.length;
  for (let from = line, pg = at; from < all && pg < page + 10_000; pg++) {
    const left = room(pg) + SLACK_PX;
    let to = from;
    while (to < all && partHeight(lines, { from, to: to + 1 }) <= left) to++;
    if (!from && to < Math.min(LEAST_LINES, all)) to = 0;
    if (to === from && pg > page && empty(pg)) to++;
    if (to > from) parts.push({ page: pg, from, to });
    from = to;
  }
  return parts;
}

/** Cuts the ways between a paragraph's stretches out of its box, for the eye and the mouse. */
export function clipOf(stretches: NoteStretch[], band: number): string {
  const x = '-9999px', right = '9999px', points: string[] = [];
  stretches.forEach((s, i) => {
    const top = `${Math.round(s.from) - (i ? band : 99)}px`, foot = `${Math.round(s.to) + (i + 1 < stretches.length ? 0 : 99)}px`;
    points.push(`${x} ${top}`, `${right} ${top}`, `${right} ${foot}`, `${x} ${foot}`);
  });
  return `polygon(${points.join(',')})`;
}

/** The way from a part's foot to the next page's, with the separator the rest opens with, over
 *  the note's padding (`sides`) as well. */
export function noteGap(height: number, sides: string): HTMLElement {
  const el = document.createElement('div');
  el.dataset.noteGap = '';
  el.style.height = `${height}px`;
  el.style.margin = sides;
  el.setAttribute('contenteditable', 'false');
  return el;
}
