// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { TiptapNode } from 'odf-kit';
import { HF_DISTANCE_CM, HF_ZONE_KEYS, zonesInPlay, type HfSet } from '../storage/headerFooter';
import type { PageMargins } from '../storage/pageMargins';
import { pageDimsCm, type PageFormat } from '../storage/pageFormat';
import type { Orientation } from '../storage/pageOrientation';
import { wrapGap } from '../editor/extensions/image';
import { resolveStyle, type StyleSheet } from '../styles/styleSheet';

// LibreOffice keeps the body clear of a header's or footer's frames only with
// UseFormerTextWrapping off, which also runs the zone's own text through them, and a note's
// (probed): one switch for the whole file (docs/architecture/export.md).

const CM = 2.54 / 96;
const num = (v: unknown, or = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : or);
const isFrame = (n: TiptapNode): boolean => /^(image|textBox|frameGroup)$/.test(n.type) && /^(left|right|topBottom)$/.test(String(n.attrs?.wrap));

// Frames text wraps round, a box's own ones left out: they stand in the box.
function framesIn(node: TiptapNode): TiptapNode[] {
  if (isFrame(node)) return [node];
  return node.type === 'textBox' || node.type === 'frameGroup' ? [] : (node.content ?? []).flatMap(framesIn);
}

const noteFrames = (v: unknown, note = false): boolean => {
  if (Array.isArray(v)) return v.some((x) => noteFrames(x, note));
  if (!v || typeof v !== 'object') return false;
  const n = v as TiptapNode;
  return (note && !!n.type && isFrame(n)) || Object.values(n).some((x) => typeof x === 'object' && noteFrames(x, note || n.type === 'footnote'));
};

// A block's text in cm: how wide its widest line may run and how high it is, at least and at
// most, by rough character widths. A table's cells count no width: their text wraps round
// nothing outside them either way (probed).
type Extent = { width: number; low: number; high: number; align: string; indent: number; text: boolean };
function extentOf(block: TiptapNode, column: number, sheet: StyleSheet): Extent {
  if (block.type !== 'paragraph' && block.type !== 'heading') {
    const inner = (block.type === 'table' ? (block.content ?? []).map((row) => (row.content ?? []).map((cell) => stack(cell.content ?? [], column, sheet)))
      .map((cells) => ({ low: Math.max(0, ...cells.map((c) => c.low)), high: Math.max(0, ...cells.map((c) => c.high)) })) : [stack(block.content ?? [], column, sheet)]);
    return { width: column, low: inner.reduce((s, r) => s + r.low, 0), high: inner.reduce((s, r) => s + r.high, 0), align: 'left', indent: 0, text: block.type !== 'table' };
  }
  const a = block.attrs ?? {}, style = resolveStyle(sheet, String(a.styleName ?? (block.type === 'heading' ? `Heading ${a.level ?? 1}` : 'Standard')));
  const base = parseFloat(String(a.fontSize ?? '')) || style.text.fontSizePt || 12;
  let size = base, line = 0, width = 0, lines = 1;
  for (const n of block.content ?? []) {
    if (isFrame(n) || n.attrs?.wrap === 'through') continue;
    if (n.type === 'hardBreak') { width = Math.max(width, line); line = 0; lines++; continue; }
    const pt = parseFloat(String(n.marks?.find((m) => m.type === 'textStyle')?.attrs?.fontSize ?? '')) || base;
    size = Math.max(size, pt);
    if (n.type !== 'text') {
      line += num(n.attrs?.width) * CM || (pt * 4 * 2.54) / 72;
      size = Math.max(size, (num(n.attrs?.height) * 72) / 96);
      continue;
    }
    // A tab may take the text anywhere.
    for (const c of n.text ?? '') line += c === '\t' ? column : ((c > '\u2e7f' ? 1 : /[A-Z0-9MWmw@%]/.test(c) ? 0.8 : 0.58) * pt * 2.54) / 72;
  }
  width = Math.max(width, line);
  const indent = num(a.indent, num(style.para.indent)), high = (size * 2.54) / 72;
  const space = ((num(a.spaceBefore, num(style.para.spaceBefore)) + num(a.spaceAfter, num(style.para.spaceAfter))) * 2.54) / 72;
  lines += Math.floor(width / Math.max(1, column - indent));
  return { width: Math.min(width, column), low: high, high: lines * high * 1.3 * Math.max(1, num(parseFloat(String(a.lineHeight ?? '')), 1) || 1) + space, align: String(a.textAlign ?? style.para.textAlign ?? (a.dir === 'rtl' ? 'right' : '')), indent, text: width > 0 };
}
function stack(blocks: TiptapNode[], column: number, sheet: StyleSheet): { low: number; high: number } {
  const all = blocks.map((b) => extentOf(b, column, sheet));
  return { low: all.reduce((s, e) => s + e.low, 0), high: all.reduce((s, e) => s + e.high, 0) };
}

/** Whether the file has to say so for its text to keep clear of the zones' frames: one reaches into
 *  the text's area, and no zone's (or note's) own text stands beside a frame of its own. */
export function clearsZoneFrames(doc: TiptapNode, sets: (Partial<HfSet> | null | undefined)[], page: { margins: PageMargins; format: PageFormat; orientation: Orientation; rtl?: boolean; header?: number; footer?: number }, sheet: StyleSheet): boolean {
  let reaches = false;
  for (const set of sets) {
    if (!set) continue;
    const margins = set.margins ?? page.margins, { w, h } = pageDimsCm(set.format ?? page.format, set.orientation ?? page.orientation);
    const column = w - margins.left - margins.right, shown = zonesInPlay(set as HfSet);
    for (const key of HF_ZONE_KEYS) {
      const blocks = (shown[key]?.content ?? []) as TiptapNode[], head = key.startsWith('header');
      if (!blocks.some((b) => framesIn(b).length)) continue;
      const kind = head ? 'header' : 'footer', dist = set.distances?.[kind] ?? page[kind] ?? HF_DISTANCE_CM;
      const text = blocks.map((b) => extentOf(b, column, sheet));
      const sum = (from: number, to: number, end: 'low' | 'high') => text.slice(from, to).reduce((s, e) => s + e[end], 0);
      // Where a block's top stands on the page, at the highest and at the lowest.
      const top = (i: number): [number, number] => (head ? [dist + sum(0, i, 'low'), dist + sum(0, i, 'high')]
        : [h - dist - sum(i, text.length, 'high'), h - dist - sum(i, text.length, 'low')]);
      for (let i = 0; i < blocks.length; i++) for (const { type, attrs: a = {} } of framesIn(blocks[i])) {
        const gap = wrapGap(a!.wrapDist), high = num(a!.height) * CM, wide = num(a!.width) * CM, y = num(a!.wrapOffsetY);
        const placed = a!.wrapFromPage === true ? y : a!.wrapFromBody === true ? margins.top + y : null, at = top(i);
        // A box without a height of its own grows with its text.
        const tall = type === 'textBox' && a!.fixedHeight !== true ? 1.5 * high : high;
        const from = (placed ?? at[0] + y) - gap.top, to = (placed ?? at[1] + y) + tall + gap.bottom;
        const band = a!.wrap === 'topBottom', x = typeof a!.wrapOffset === 'number' ? a!.wrapOffset : a!.wrap === 'right' ? column - wide : 0;
        const [left, right] = [x - gap.left, x + wide + gap.right];
        if (!band && (right <= 0 || left >= column)) continue;
        if (to > margins.top + 0.05 && from < h - margins.bottom - 0.05) reaches = true;
        for (let j = 0; j < text.length; j++) {
          const t = text[j];
          // A band moves an empty line too. Text before a frame counted from its own paragraph stands above it.
          if (!t.text && (!band || blocks[j].type === 'table')) continue;
          const beside = placed != null ? top(j)[0] < to && top(j)[1] + t.high > from
            : j < i ? y < gap.top : j === i ? y - gap.top < t.high : y + tall + gap.bottom > sum(i, j, 'low');
          const align = t.align || (page.rtl ? 'right' : 'left');
          const start = align === 'right' ? column - t.width : align === 'center' ? (column - t.width) / 2 : t.indent;
          if (beside && (band || (start < right && start + t.width > left))) return false;
        }
      }
    }
  }
  return reaches && !noteFrames(doc);
}
