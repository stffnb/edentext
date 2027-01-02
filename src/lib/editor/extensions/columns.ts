// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { isUndoRedo } from '../undo';
import { REBUILDING } from './trackChanges';
import { emphasisReach } from './emphasisMarks';
import { carryPos } from '../shownChange';
import { mergeJoinedBlocks, mergeParts, seamDepth, wholeCopy } from '../joinParts';
import { LIST_NODES } from './listJoin';
import { drawnZoom } from '../../utils/zoom';
import { opensSection, sectionOpenerEl, sectionOpeners } from '../../utils/sectionOpener';
import { columnWidthsAttr, sameColumns } from '../../utils/columnWidths';

// A multi-column (newspaper) section: content flows through balanced CSS columns.
// The doc may hold it as adjacent equal-attr fragments (a "chain") so columnsFlow.ts
// can split/join across page breaks; export merges a chain into one section.

export const DEFAULT_COLUMN_GAP_CM = 0.5;
export const MAX_COLUMN_GAP_CM = 5;
export const MAX_COLUMN_COUNT = 8;
// The line between columns, as wide as Word draws its own.
export const COLUMN_RULE_PT = 0.75;

export interface ColumnsAttrs {
  count: number; // 2 to MAX_COLUMN_COUNT; a count-1 columns node never exists (1 unwraps)
  gapCm: number;
  /** A line between the columns (Word's `w:sep`, ODF `style:column-sep`). */
  separator?: boolean;
  /** Widths and gaps of unequal columns (utils/columnWidths.ts), which files keep and the page draws equal. */
  widths?: string | null;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    columns: {
      setColumns: (count: number) => ReturnType;
      setColumnGap: (gapCm: number) => ReturnType;
      setColumnSeparator: (on: boolean) => ReturnType;
    };
  }
}

// Fit margin for "does the first block fit the remaining page space": the
// balanced-height estimate undershoots real height by margins + line quantization.
// pageBreaks.ts and columnsFlow.ts MUST share this or split/push/join cycles forever.
export const COLUMNS_FIT_MARGIN_PX = 32;

// Below this many lines of leftover room, a boundary block splits at the block
// boundary instead of pulling a line or two over (not worth a paragraph split).
export const MIN_TAIL_LINES = 2;
export const DEFAULT_LINE_PX = 19;

// `up`: how far above the rect its line box starts, for emphasis marks over it. `column`:
// the left of the column's box a rect stands in, where its block runs over several.
export type LineRect = { left: number; right: number; top: number; height: number; up?: number; column?: number };

// Each rendered line, in document order — column 1's lines before column 2's: the top
// and height of its first rect, the left and right of all of them. A rect joins the line
// it overlaps by half the taller of the two, so a raised run is no line of its own.
export function groupLines(rects: LineRect[]): LineRect[] {
  const lines: LineRect[] = [];
  let band: { top: number; bottom: number; column?: number } | null = null;
  for (const r of rects) {
    const bottom = r.top + r.height;
    if (band && band.column === r.column) {
      const overlap = Math.min(band.bottom, bottom) - Math.max(band.top, r.top);
      if (overlap >= Math.max(band.bottom - band.top, r.height) / 2) {
        const line = lines[lines.length - 1];
        line.left = Math.min(line.left, r.left);
        line.right = Math.max(line.right, r.right);
        if (r.up && r.top - r.up < line.top) {
          line.height += line.top - (r.top - r.up);
          line.top = r.top - r.up;
        }
        continue;
      }
    }
    band = { top: r.top, bottom, column: r.column };
    const up = r.up ?? 0;
    lines.push({ left: r.left, right: r.right, top: r.top - up, height: r.height + up });
  }
  return lines;
}

// The rendered lines of `el`, in viewport coordinates.
// A text box's or formula's own text is no line of the block, so a split never lands in it.
// `before`: only the lines up to that element inside it.
export function lineRects(el: Element, before?: Element): LineRect[] {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const box = n.parentElement?.closest('.textbox-node, .formula');
      return box && el.contains(box) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  const rects: LineRect[] = [];
  const memo = new Map<Element, number>();
  const zoom = drawnZoom(el);
  // Two columns of one line each stand side by side as one line would.
  const boxes = Array.from(el.getClientRects()).filter((b) => b.height > 0);
  const columnOf = (r: DOMRect) => {
    const x = (r.left + r.right) / 2, off = (b: DOMRect) => Math.max(b.left - x, x - b.right, 0);
    return boxes.reduce((best, b) => (off(b) < off(best) ? b : best)).left;
  };
  let textNode: globalThis.Node | null;
  while ((textNode = walker.nextNode())) {
    if (!textNode.textContent) continue;
    if (before && !(before.compareDocumentPosition(textNode) & globalThis.Node.DOCUMENT_POSITION_PRECEDING)) break;
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const up = emphasisReach(textNode, memo) * zoom;
    for (const r of Array.from(range.getClientRects())) {
      if (r.width > 0 && r.height > 0) {
        rects.push({ left: r.left, right: r.right, top: r.top, height: r.height, ...(up > 0 && { up }), ...(boxes.length > 1 && { column: columnOf(r) }) });
      }
    }
  }
  return groupLines(rects);
}

// Median top-to-top line advance (viewport px); 0 when there are too few lines.
export function lineAdvance(lines: { top: number }[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const g = lines[i].top - lines[i - 1].top;
    if (g > 2) gaps.push(g);
  }
  gaps.sort((a, b) => a - b);
  return gaps.length ? gaps[gaps.length >> 1] : 0;
}

// The as-character frames of a paragraph, which no column holds a part of: each one's
// height and the text lines before it.
export function columnFrames(el: Element): { height: number; lines: number }[] {
  if (!/^(P|H\d+)$/.test(el.tagName)) return [];
  return Array.from(el.querySelectorAll<HTMLElement>('.image-node, .textbox-node'))
    .filter((f) => !f.style.float && !f.parentElement?.closest('.textbox-node') && !/absolute|fixed/.test(getComputedStyle(f).position))
    .map((f) => {
      const before = lineRects(el, f);
      const last = before.at(-1);
      const box = f.getBoundingClientRect();
      const beside = !!last && last.top + last.height / 2 > box.top && last.top + last.height / 2 < box.bottom + last.height;
      return { height: f.offsetHeight, lines: before.length - (beside ? 1 : 0) };
    });
}
// The tallest frame on the lines a page keeps together at the paragraph's start, one beside
// the text down to its lower edge: like its line, it goes on whole.
export function headFramePx(el: Element): number {
  return Math.max(headSidePx(el), headBandPx(el), ...columnFrames(el).filter((f) => f.lines < MIN_TAIL_LINES).map((f) => f.height));
}
const allBands = (el: Element): HTMLElement[] => Array.from(el.querySelectorAll<HTMLElement>('[data-wrap="topBottom"]'))
  .filter((f) => !!f.style.float && f.dataset.pageFloat == null && !f.parentElement?.closest('.textbox-node'));
// The bands of a block (a frame with text above and below it only) that stand under their own
// line; the others are its sunk ones.
export function bandsIn(el: Element): HTMLElement[] {
  return allBands(el).filter((f) => f.style.clear === 'both' && !f.closest('[data-band-over]'));
}
/** The bands of a block sunk below its top by an offset, or two sharing one band: lines run in
 *  the room above them where they fit, the following blocks' too. */
export function sunkBandsIn(el: Element): HTMLElement[] {
  return /^(P|H\d+)$/.test(el.tagName) ? allBands(el).filter((f) => f.style.clear !== 'both' || f.closest('[data-band-over]')) : [];
}
// The least room two frames sharing a band leave between them for words.
const WORD_ROOM_PX = 40;
/** Whether text runs beside a band: between two sharing one that leave room for it. */
export function textBeside(f: HTMLElement): boolean {
  if (f.style.clear === 'both' || !f.parentElement) return false;
  const pair = Array.from(f.parentElement.children).filter((c): c is HTMLElement => c instanceof HTMLElement && c.dataset.wrap === 'topBottom' && c.style.clear !== 'both');
  const width = pair.reduce((sum, c) => sum + c.offsetWidth + (parseFloat(getComputedStyle(c).marginLeft) || 0) + (parseFloat(getComputedStyle(c).marginRight) || 0), 0);
  return (f.parentElement.getClientRects()[0]?.width ?? 0) / drawnZoom(f) - width >= WORD_ROOM_PX;
}
/** How far a line spacing draws a block's lines, not its frames, off their place in the flow (editor.css). */
export function lineShift(p: Element, cs = getComputedStyle(p)): number {
  return cs.position === 'relative' ? parseFloat(cs.top) || 0 : 0;
}
/** How far below its block's place in the flow a float stands. */
export function belowBlock(f: HTMLElement, p: HTMLElement): number {
  const box = p.getBoundingClientRect();
  return (f.getBoundingClientRect().top - box.top) / (box.width / p.offsetWidth || 1) + lineShift(p);
}
/** Where the bands leading a block stand below its box's top, wherever each is drawn now, the
 *  block's space above being worth `rise`. `end` holds the distance below the band. */
export function leadBandTops(p: Element, rise: number): Map<HTMLElement, { top: number; free: number; end: number }> {
  const out = new Map<HTMLElement, { top: number; free: number; end: number }>();
  const own = getComputedStyle(p);
  const content = (parseFloat(own.paddingTop) || 0) + (parseFloat(own.borderTopWidth) || 0);
  let low = content;
  for (const f of Array.from(p.children)) {
    if (f.classList.contains('ProseMirror-separator')) continue;
    if (!(f instanceof HTMLElement) || f.dataset.bandY == null) break;
    const cs = getComputedStyle(f);
    // The least top a further one can have: below those before it, or beside its partner.
    const free = f.style.clear === 'both' ? low : content;
    const top = out.size ? Math.max(free, Math.round((Number(f.dataset.bandY) || 0) - rise))
      : content + (parseFloat(cs.marginTop) || 0) + (Number(f.dataset.bandLift) || 0) - rise;
    const end = top + f.offsetHeight + (parseFloat(cs.marginBottom) || 0);
    out.set(f, { top, free, end });
    low = Math.max(low, end);
  }
  return out;
}
/** The room a band takes from the text, its distances with it, in document px. */
export function bandPx(f: HTMLElement): number {
  return Math.max(0, bandRoom(f));
}
function bandRoom(f: HTMLElement): number {
  const cs = getComputedStyle(f);
  return (parseFloat(cs.marginTop) || 0) + f.offsetHeight + (parseFloat(cs.marginBottom) || 0);
}
/** How far a frame leading a block rises above its box: the block's space above, less what
 *  collapses with the space `below` the block before. As padding that space is in the box. */
export function spaceRise(p: Element, below?: number): number {
  if (p.closest('.paper')?.getAttribute('data-spacing-model') !== 'max') return 0;
  let prev = p.previousElementSibling;
  while (prev?.hasAttribute('data-col-spacer')) prev = prev.previousElementSibling;
  below ??= prev && !prev.hasAttribute('data-page-break-spacer') ? parseFloat(getComputedStyle(prev).marginBottom) || 0 : 0;
  return Math.max(0, (parseFloat(getComputedStyle(p).marginTop) || 0) - below);
}
/** The frame leading a block and what its rise is worth, wherever the block is drawn now: `flow`
 *  to add for its place in the flow, `top` on top of that where the block opens a column. */
export function leadLift(el: Element, below?: number): { frame: HTMLElement; flow: number; top: number } | null {
  const p = firstText(el);
  const frame = Array.from(p.children).find((c) => !c.classList.contains('ProseMirror-separator'));
  if (!(frame instanceof HTMLElement) || !frame.matches('[data-band-lift], [data-sink-y]')) return null;
  for (let t = frame.previousSibling; t; t = t.previousSibling) if (t instanceof Text && t.data) return null;
  const rise = spaceRise(p, p === el ? below : undefined);
  if (frame.dataset.bandLift != null) {
    const whole = bandRoom(frame) + (Number(frame.dataset.bandLift) || 0);
    const flow = Math.max(0, whole - rise);
    return { frame, flow: flow - bandPx(frame), top: Math.max(0, whole) - flow };
  }
  const cs = getComputedStyle(p);
  const y = Number(frame.dataset.sinkY) - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.borderTopWidth) || 0);
  const flow = Math.round(y - rise);
  return { frame, flow: flow - (Number(frame.dataset.sinkGap) || 0), top: Math.round(y) - flow };
}
function headBandPx(el: Element): number {
  if (el.tagName !== 'P') return 0;
  const lead = leadLift(el), sunk = sunkBandsIn(el);
  let px = 0, line = 0;
  if (sunk.length) {
    const tops = Array.from(leadBandTops(el, 0), ([f, at]) => ({ ...at, bottom: at.top + f.offsetHeight }));
    const first = lineRects(el)[0], height = first ? first.height / drawnZoom(el) : 0;
    px = Math.max(0, ...tops.map((t) => t.bottom));
    // The first line stands below them where it finds no room above.
    if (tops.some((t) => t.top < height)) line = height;
  }
  for (const f of bandsIn(el)) {
    const lines = lineRects(el, f);
    if (lines.length > MIN_TAIL_LINES) continue;
    const first = lineRects(el)[0];
    line = Math.max(line, first ? Math.max(1, lines.length) * first.height / drawnZoom(el) : 0);
    px += bandPx(f) + (lead?.frame === f ? lead.flow + lead.top : 0);
  }
  return px + line;
}
function headSidePx(el: Element): number {
  if (el.tagName !== 'P') return 0;
  const lead = leadLift(el);
  const reaches = Array.from(el.querySelectorAll<HTMLElement>('.image-node, .textbox-node'))
    .filter((f) => /^(left|right)$/.test(f.dataset.wrap ?? '') && !!f.style.float && !f.parentElement?.closest('.textbox-node'))
    .filter((f) => lineRects(el, f).length <= MIN_TAIL_LINES)
    .map((f) => {
      const cs = getComputedStyle(f);
      return (parseFloat(cs.marginTop) || 0) + f.offsetHeight + Math.min(0, parseFloat(cs.marginBottom) || 0) + (lead?.frame === f ? lead.flow + lead.top : 0);
    });
  return Math.max(0, ...reaches);
}

export const isListEl = (el: Element | null | undefined): boolean => !!el && /^[UO]L$/.test(el.tagName);
// The paragraph a list opens with, any other block itself.
export function firstText(el: Element): Element {
  let at: Element = el;
  while (/^([UO]L|LI)$/.test(at.tagName)) {
    const next = Array.from(at.children).find((c) => /^(P|H\d+|LI|[UO]L)$/.test(c.tagName));
    if (!next) return el;
    at = next;
  }
  return at;
}

// Whether a block keeps with the one after it, as pagination reads it (pageBreaks.ts).
export function keepsNext(el: Element | null | undefined): boolean {
  const kept = (el as HTMLElement | null | undefined)?.dataset?.keepNext;
  return kept === 'true' || (!!el && /^H\d+$/.test(el.tagName) && kept !== 'false');
}

// How many of these blocks keep with the next in a row from the first on; 0 where nothing follows them.
export function keptRun(blocks: ArrayLike<Element>): number {
  let n = 0;
  while (n < blocks.length && keepsNext(blocks[n])) n++;
  return n < blocks.length && (blocks[n] as HTMLElement).dataset.pageBreakBefore === undefined ? n : 0;
}

export function clampColumnCount(n: number): number {
  return Math.min(MAX_COLUMN_COUNT, Math.max(2, Math.round(n)));
}

export function clampColumnGap(g: number): number {
  return Math.min(MAX_COLUMN_GAP_CM, Math.max(0, g));
}

export { sameColumns };

// Whether columns block `b` right after `a` is the same columns running on: one that opens
// a section stands for itself.
export function columnsGoOn(a: PMNode, b: PMNode): boolean {
  return sameColumns(a.attrs, b.attrs) && !opensSection(b);
}

// The columns fragment enclosing the selection (any ancestor of the cursor).
export function findColumns(state: EditorState): { pos: number; node: PMNode } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === 'columns') return { pos: $from.before(d), node: n };
  }
  return null;
}

type Fragment = { pos: number; node: PMNode };

// The maximal run of adjacent equal-attr fragments containing the one at `pos` —
// the user-visible "section". Commands act on the whole chain.
export function columnsChain(state: EditorState, pos: number): Fragment[] {
  const all: Fragment[] = [];
  state.doc.forEach((node, offset) => {
    if (node.type.name === 'columns') all.push({ pos: offset, node });
  });
  const idx = all.findIndex((f) => f.pos === pos);
  if (idx < 0) return [];
  let lo = idx;
  while (
    lo > 0 &&
    all[lo - 1].pos + all[lo - 1].node.nodeSize === all[lo].pos &&
    columnsGoOn(all[lo - 1].node, all[lo].node)
  ) lo--;
  let hi = idx;
  while (
    hi + 1 < all.length &&
    all[hi].pos + all[hi].node.nodeSize === all[hi + 1].pos &&
    columnsGoOn(all[hi].node, all[hi + 1].node)
  ) hi++;
  return all.slice(lo, hi + 1);
}

const WRAPPABLE = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'table']);

// Whether a rendered block of a section opens a page: a paragraph by its own mark, a table
// by the one on its <table>, a list by its first item's first block.
export function opensPage(block: Element | null | undefined): boolean {
  for (let el = block; el; ) {
    if ((el as HTMLElement).dataset?.pageBreakBefore === 'page') return true;
    if (el.classList.contains('tableWrapper')) el = el.querySelector(':scope > table');
    else if (/^(UL|OL|LI)$/.test(el.tagName)) el = el.firstElementChild;
    else return false;
  }
  return false;
}

/** A rendered section's column setup, null for any other block. */
export const columnSetup = (el: Element | null): string | null => (el?.classList.contains('columns-node')
  ? ['columns', 'columnGap', 'columnSep', 'columnWidths'].map((k) => (el as HTMLElement).dataset[k] ?? '').join('|') : null);

// Whether `block` begins a section of the file, where Word 2013's layout keeps the space above
// a page break: it opens one (sectionOpener.ts), or the columns change above it.
export function startsSection(block: HTMLElement): boolean {
  const root = block.closest('.tiptap');
  const before = (el: Element) => {
    let prev = el.previousElementSibling;
    while (prev?.matches('.ProseMirror-widget, [data-page-break-spacer]')) prev = prev.previousElementSibling;
    return prev;
  };
  let top: HTMLElement = block;
  while (top.parentElement && top.parentElement !== root) {
    if (before(top)) return false;
    top = top.parentElement;
  }
  const prev = before(top);
  return !prev || sectionOpenerEl(top) !== null || columnSetup(prev) !== columnSetup(top);
}

function childArray(n: PMNode): PMNode[] {
  const out: PMNode[] = [];
  n.forEach((c) => out.push(c));
  return out;
}

// Where columns stood apart for a section break the edit took away. Joined with it, one undo
// parts them again; the flow's own join is no step of the history.
function healedColumns(trs: readonly Transaction[], old: EditorState, state: EditorState): number[] {
  const out: number[] = [];
  old.doc.forEach((node, pos) => {
    if (node.type.name !== 'columns' || !opensSection(node) || old.doc.resolve(pos).nodeBefore?.type !== node.type) return;
    const at = trs.reduce((p, tr) => tr.mapping.map(p), pos), $at = state.doc.resolve(at);
    if ($at.depth === 0 && $at.nodeBefore?.type === node.type && $at.nodeAfter?.type === node.type && columnsGoOn($at.nodeBefore, $at.nodeAfter)) out.push(at);
  });
  return [...new Set(out)];
}

// The parts marked joinPrev that no file can join to the block before them: that block is
// of another type, in another section (other columns) or in none, or there is none. Inside
// a list only what opens a part, down to the text the cut went through, goes on from before.
function strandedJoins(doc: PMNode): number[] {
  const out: number[] = [];
  const check = (node: PMNode, pos: number, before: PMNode | null | undefined) => {
    const joined = !!node.attrs.joinPrev && before?.type === node.type;
    if (node.attrs.joinPrev && !joined) out.push(pos);
    if (!LIST_NODES.has(node.type.name)) return;
    node.forEach((child, off, i) => check(child, pos + 1 + off, joined && i === 0 ? before!.lastChild : null));
  };
  let last: PMNode | null = null;
  let section: PMNode | null = null;
  doc.forEach((node, offset) => {
    if (node.type.name !== 'columns') {
      if (node.attrs.joinPrev) check(node, offset, null);
      last = section = null;
      return;
    }
    let before = section && columnsGoOn(section, node) ? last : null;
    node.forEach((child, off) => {
      check(child, offset + 1 + off, before);
      before = child;
    });
    last = before;
    section = node;
  });
  return out;
}

// The top-level range of the page section holding `pos` (utils/sectionOpener.ts): all of a
// document without section breaks.
function pageSectionAt(doc: PMNode, pos: number): { from: number; to: number } {
  const starts = sectionOpeners(doc).map((o) => o.top).filter((top) => top > 0);
  return { from: starts.findLast((top) => top <= pos) ?? 0, to: starts.find((top) => top > pos) ?? doc.content.size };
}

// With no selection, columns apply to the caret's page section, else to the whole
// document. Wrappable runs (absorbing existing sections) become one section each; boxes/TOCs
// stay between them. Replacements run bottom-up so earlier positions stay valid.
function applyToPageSection(state: EditorState, tr: Transaction, attrs: ColumnsAttrs): boolean {
  const range = pageSectionAt(state.doc, state.selection.from);
  const type = state.schema.nodes.columns;
  type Run = { from: number; to: number; blocks: PMNode[] };
  const runs: Run[] = [];
  let run: Run | null = null;
  state.doc.forEach((n, offset) => {
    if (offset < range.from || offset >= range.to) return;
    if (WRAPPABLE.has(n.type.name) || n.type.name === 'columns') {
      const blocks = n.type.name === 'columns' ? childArray(n) : [n];
      if (run) { run.to = offset + n.nodeSize; run.blocks.push(...blocks); }
      else run = { from: offset, to: offset + n.nodeSize, blocks };
    } else if (run) {
      runs.push(run);
      run = null;
    }
  });
  if (run) runs.push(run);
  if (!runs.length) return false;
  for (const r of [...runs].reverse()) {
    tr.replaceWith(r.from, r.to, type.create(attrs, mergeJoinedBlocks(r.blocks)));
  }
  return true;
}

// The selected blocks take `attrs` (null: one column) and every other block of the
// sections the selection touches keeps its own, so a section splits around the selection;
// runs of equal columns are regrouped. Fails on a box or index taking columns.
function applyToSelection(state: EditorState, tr: Transaction, attrs: ColumnsAttrs | null): boolean {
  const { from: selFrom, to: selTo, $from, $to } = state.selection;
  const chainOf = (pos: number) => (state.doc.nodeAt(pos)?.type.name === 'columns' ? columnsChain(state, pos) : null);
  // The sections touching the selected blocks, so equal runs regroup into one.
  const before = state.doc.resolve($from.before(1)).nodeBefore;
  const after = state.doc.resolve($to.after(1)).nodeAfter;
  const startChain = chainOf(before?.type.name === 'columns' ? $from.before(1) - before.nodeSize : $from.before(1));
  const endChain = chainOf(after?.type.name === 'columns' ? $to.after(1) : $to.before(1));
  const start = startChain ? startChain[0].pos : $from.before(1);
  const tail = endChain?.[endChain.length - 1];
  const end = tail ? tail.pos + tail.node.nodeSize : $to.after(1);
  type Item = { node: PMNode; attrs: ColumnsAttrs | null; sel: boolean };
  const items: Item[] = [];
  const add = (node: PMNode, pos: number, own: ColumnsAttrs | null) => {
    const sel = pos < selTo && pos + node.nodeSize > selFrom;
    const prev = items[items.length - 1];
    // A block columnsFlow cut at a page boundary is one block again.
    if (own && prev?.attrs && seamDepth(prev.node, node)) {
      prev.node = mergeParts(prev.node, node);
      prev.sel ||= sel;
    } else {
      items.push({ node, attrs: own, sel });
    }
  };
  state.doc.nodesBetween(start, end, (n, pos, parent) => {
    if (parent?.type.name !== 'doc') return false;
    if (n.type.name === 'columns') n.forEach((c, off) => add(c, pos + 1 + off, n.attrs as ColumnsAttrs));
    else add(n, pos, null);
    return false;
  });
  const same = (a: ColumnsAttrs | null, b: ColumnsAttrs | null) =>
    a && b ? sameColumns({ ...a }, { ...b }) : a === b;
  let changed = false;
  for (const it of items) {
    if (!it.sel) continue;
    if (!WRAPPABLE.has(it.node.type.name)) {
      if (attrs) return false;
      continue;
    }
    changed ||= !same(attrs, it.attrs);
    it.attrs = attrs;
  }
  if (!changed) return false;
  const out: PMNode[] = [];
  let at = start;
  let first = -1;
  let last = -1;
  for (let k = 0; k < items.length; ) {
    const a = items[k].attrs;
    let m = k + 1;
    while (a && m < items.length && same(a, items[m].attrs)) m++;
    const run = items.slice(k, m);
    if (a) at++;
    for (const it of run) {
      if (it.sel && first < 0) first = at;
      if (it.sel) last = at + it.node.nodeSize;
      at += it.node.nodeSize;
    }
    if (a) {
      at++;
      out.push(state.schema.nodes.columns.create(a, run.map((it) => it.node)));
    } else {
      out.push(items[k].node);
    }
    k = m;
  }
  tr.replaceWith(start, end, out);
  tr.setSelection(TextSelection.between(tr.doc.resolve(first + 1), tr.doc.resolve(last - 1)));
  return true;
}

export const Columns = Node.create({
  name: 'columns',
  // Own group (not `block`): only the doc admits it, so it can't nest in table
  // cells, list items, text boxes, or other columns sections.
  group: 'columns',
  content: '(paragraph | heading | bulletList | orderedList | table)+',
  // Not isolating/selectable: the section must feel like flowing text, not an
  // object — selection, Backspace, and joins cross fragment boundaries freely
  // (a join merges fragments; columnsFlow re-splits as needed).
  isolating: false,
  defining: true,
  selectable: false,

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'table', 'bulletList', 'orderedList', 'listItem'],
        attributes: {
          // Layout-internal: marks the second part of a paragraph, table or list that columnsFlow
          // split at a page boundary (joinParts.ts). Never rendered/parsed; export and unwrap
          // merge it back into its predecessor.
          joinPrev: {
            default: false,
            rendered: false,
            keepOnSplit: false,
          },
        },
      },
    ];
  },

  addAttributes() {
    return {
      count: {
        default: 2,
        parseHTML: el => {
          const n = parseInt((el as HTMLElement).getAttribute('data-columns') ?? '', 10);
          return Number.isFinite(n) ? clampColumnCount(n) : 2;
        },
        renderHTML: () => ({}),
      },
      separator: {
        default: false,
        parseHTML: el => (el as HTMLElement).getAttribute('data-column-sep') === 'true',
        renderHTML: () => ({}),
      },
      widths: {
        default: null as string | null,
        parseHTML: el => columnWidthsAttr((el as HTMLElement).getAttribute('data-column-widths')),
        renderHTML: attrs => (attrs.widths ? { 'data-column-widths': attrs.widths } : {}),
      },
      gapCm: {
        default: DEFAULT_COLUMN_GAP_CM,
        parseHTML: el => {
          const g = parseFloat((el as HTMLElement).getAttribute('data-column-gap') ?? '');
          return Number.isFinite(g) ? clampColumnGap(g) : DEFAULT_COLUMN_GAP_CM;
        },
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-columns]' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const a = node.attrs as ColumnsAttrs;
    return ['div', mergeAttributes(HTMLAttributes, {
      'data-columns': String(a.count),
      'data-column-gap': String(a.gapCm),
      ...(a.separator ? { 'data-column-sep': 'true' } : {}),
      class: 'columns-node',
      // The rule takes no room, so a section with a line lays out as one without.
      style: `column-count:${clampColumnCount(Number(a.count) || 2)};column-gap:${Number(a.gapCm) || 0}cm${a.separator ? `;column-rule:${COLUMN_RULE_PT}pt solid currentColor` : ''}`,
    }), 0];
  },

  // A part cut off a block that an edit then parted from it (a section's gap or count
  // changed under it, its predecessor removed) is a block of its own, as both files hold it.
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('strandedJoins'),
      props: { transformCopied: wholeCopy },
      appendTransaction(trs, old, state) {
        if (!trs.some((tr) => tr.docChanged)) return null;
        const stranded = strandedJoins(state.doc);
        const healed = trs.some((t) => isUndoRedo(t) || t.getMeta(ySyncPluginKey)) ? [] : healedColumns(trs, old, state);
        if (!stranded.length && !healed.length) return null;
        const tr = state.tr;
        for (const pos of healed.reverse()) tr.join(pos);
        for (const pos of stranded) tr.setNodeAttribute(tr.mapping.map(pos), 'joinPrev', false);
        return tr;
      },
    })];
  },

  // Enter in an empty block: the base chain lifts it out of the section, or splits
  // the fragment mid-run — a section must read as flowing text, so it only ever
  // splits the block. Core keymaps come later, so this binding is reached first.
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $cursor } = editor.state.selection as TextSelection;
        if (!$cursor || $cursor.parent.content.size) return false;
        if ($cursor.node(-1)?.type.name !== 'columns') return false;
        return editor.commands.splitBlock();
      },
    };
  },

  addCommands() {
    return {
      // A selection: its blocks get the columns, splitting a section it lies in (1
      // takes them out). A bare cursor in a section: 1 unwraps its whole chain, 2/3
      // update its count; elsewhere its page section, or a document without any, gets columns.
      setColumns:
        (count: number) =>
        ({ state, dispatch }) => {
          if (!state.schema.nodes.columns) return false;
          const found = findColumns(state);
          const { $from, $to, empty } = state.selection;
          if (!empty) {
            if ($from.depth < 1 || $to.depth < 1) return false;
            const gapCm = (found?.node.attrs.gapCm as number | undefined) ?? DEFAULT_COLUMN_GAP_CM;
            const separator = !!found?.node.attrs.separator;
            const n = clampColumnCount(count);
            const widths = found?.node.attrs.count === n ? found.node.attrs.widths as string | null : null;
            const tr = state.tr;
            if (!applyToSelection(state, tr, count <= 1 ? null : { count: n, gapCm, separator, widths })) return false;
            if (dispatch) dispatch(tr.setMeta(REBUILDING, true).scrollIntoView());
            return true;
          }
          if (found) {
            const range = pageSectionAt(state.doc, found.pos);
            const chain = columnsChain(state, found.pos).filter((f) => f.pos >= range.from && f.pos < range.to);
            if (dispatch) {
              const tr = state.tr;
              if (count <= 1) {
                const first = chain[0];
                const last = chain[chain.length - 1];
                const blocks = mergeJoinedBlocks(chain.flatMap((f) => childArray(f.node)));
                tr.replaceWith(first.pos, last.pos + last.node.nodeSize, blocks);
                tr.setSelection(TextSelection.near(tr.doc.resolve(carryPos(state.doc, tr.doc, $from.pos))));
              } else {
                const n = clampColumnCount(count);
                // Another number of columns makes them equal.
                const attrs = { ...found.node.attrs, count: n, widths: n === found.node.attrs.count ? found.node.attrs.widths : null };
                for (const f of chain) tr.setNodeMarkup(f.pos, undefined, attrs);
              }
              // A section's or the document's columns are page setup: the reader stays where they are.
              dispatch(tr.setMeta(REBUILDING, true));
            }
            return true;
          }
          if (count <= 1) return false;
          const attrs: ColumnsAttrs = { count: clampColumnCount(count), gapCm: DEFAULT_COLUMN_GAP_CM };
          const tr = state.tr;
          if (!applyToPageSection(state, tr, attrs)) return false;
          if (dispatch) {
            tr.setSelection(TextSelection.near(tr.doc.resolve(carryPos(state.doc, tr.doc, $from.pos))));
            dispatch(tr.setMeta(REBUILDING, true));
          }
          return true;
        },

      setColumnSeparator:
        (on: boolean) =>
        ({ state, dispatch }) => {
          const found = findColumns(state);
          if (!found) return false;
          if (dispatch) {
            const tr = state.tr;
            for (const f of columnsChain(state, found.pos)) tr.setNodeMarkup(f.pos, undefined, { ...f.node.attrs, separator: !!on });
            dispatch(tr);
          }
          return true;
        },

      setColumnGap:
        (gapCm: number) =>
        ({ state, dispatch }) => {
          const found = findColumns(state);
          if (!found || !Number.isFinite(gapCm)) return false;
          if (dispatch) {
            const tr = state.tr;
            const attrs = { ...found.node.attrs, gapCm: clampColumnGap(gapCm) };
            for (const f of columnsChain(state, found.pos)) tr.setNodeMarkup(f.pos, undefined, attrs);
            dispatch(tr);
          }
          return true;
        },
    };
  },
});
