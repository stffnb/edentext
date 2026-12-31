// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, type Transaction } from '@tiptap/pm/state';
import { pageDimsCm, type PageFormat } from '../storage/pageFormat';
import type { Orientation } from '../storage/pageOrientation';
import type { PageMargins } from '../storage/pageMargins';
import { realigned, xInColumn, type Span } from '../utils/frameAlign';
import { opensSection } from '../utils/sectionOpener';
import { isFrame } from './frameOrder';

type SectionPaper = { format?: PageFormat | null; orientation?: Orientation | null; margins?: PageMargins | null };
export type PaperSetup = { pageFormat: PageFormat; pageOrientation: Orientation; pageMargins: PageMargins; sections: SectionPaper[] };

function pageSpans(s: PaperSetup, section: number): { x: Span; y: Span } {
  const own = section && s.sections.length ? s.sections[Math.min(section, s.sections.length) - 1] : null;
  const { w, h } = pageDimsCm(own?.format ?? s.pageFormat, own?.orientation ?? s.pageOrientation), m = own?.margins ?? s.pageMargins;
  return { x: { start: m.left, end: w - m.right, total: w }, y: { start: m.top, end: h - m.bottom, total: h } };
}

// How far (cm) a frame `size` long at `at` from its page's edge moves on a changed page: one that
// lay on the page still does, one inside the text of a shorter page inside the text. One hanging
// over the edge was put there. `now` is where its offset takes it on the changed page.
function shift(was: Span, is: Span, at: number, now: number, size: number): number {
  const within = (from: number, to: number) => at >= from - 0.05 && at + size <= to + 0.05;
  const [from, to] = is.total < was.total && within(was.start, was.end) ? [is.start, is.end] : within(0, was.total) ? [0, is.total] : [now, now + size];
  return Math.max(from, Math.min(now, to - size)) - now;
}

/** Keeps the frames of the text that lay on their page on it as the page setup goes from `was`
 *  to `is`, in `tr`; one aligned to it or its text area stays aligned. A frame in a cell, a box
 *  or a column of its own goes with that one's width. */
export function fitFrames(tr: Transaction, was: PaperSetup, is: PaperSetup): void {
  const doc = tr.doc, sel = tr.selection;
  let section = 0, moved = false;
  doc.forEach((block, start) => {
    if (opensSection(block)) section++;
    const a = pageSpans(was, section), b = pageSpans(is, section);
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    const visit = (node: PMNode, pos: number): boolean => {
      if (node.type.name === 'table') return false;
      const at = node.attrs;
      if (!isFrame(node.type.name) || !at.wrap || at.wrap === 'inline' || at.wrapFromCarrier) return !isFrame(node.type.name);
      const sheet = typeof at.anchorPage === 'number', turn = ((Number(at.rotation) || 0) * Math.PI) / 180;
      const [w, h] = [at.width, at.height].map((v) => (typeof v === 'number' ? (v * 2.54) / 96 : 0));
      const bw = Math.abs(w * Math.cos(turn)) + Math.abs(h * Math.sin(turn)), bh = Math.abs(w * Math.sin(turn)) + Math.abs(h * Math.cos(turn));
      const next: Record<string, unknown> = {};
      const fit = (key: 'wrapOffset' | 'wrapOffsetY', axis: 'x' | 'y', page: boolean, size: number, turned: number) => {
        const off = at[key];
        if (typeof off !== 'number') return;
        const held = realigned(axis === 'x' ? 'h' : 'v', { ...at, ...next }, a[axis], b[axis], page);
        if (held) { if (held[key] !== off) Object.assign(next, held); return; }
        // The offset places the unturned box, its bounds stand round the same middle.
        const lead = off + (size - turned) / 2, by = shift(a[axis], b[axis], lead + (page ? 0 : a[axis].start), lead + (page ? 0 : b[axis].start), turned);
        if (Math.abs(by) > 0.001) next[key] = Math.round((off + by) * 1000) / 1000;
      };
      const free = at.wrap === 'through' || sheet;
      if (sheet || block.type.name !== 'columns' || !xInColumn(at)) fit('wrapOffset', 'x', sheet, free ? w : bw, bw);
      if (sheet || at.wrapFromPage || at.wrapFromBody) fit('wrapOffsetY', 'y', sheet || !!at.wrapFromPage, h, bh);
      if (Object.keys(next).length) { tr.setNodeMarkup(pos, undefined, { ...at, ...next }, node.marks); moved = true; }
      return false;
    };
    if (visit(block, start)) block.descendants((node, pos) => visit(node, start + 1 + pos));
  });
  if (moved && sel instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, sel.from));
}
