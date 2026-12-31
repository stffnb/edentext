// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, isPageless, isSplitPane, pageBreakKey, readVerticalMargins } from './pageBreaks';
import { placesIn } from '../nodeElements';
import { drawBare, forgetSpaces, holding, rectOf, spaceWidth, undrawn, wrapBothKey } from './justifyShrink';

// Text on both sides of a frame (`wrapSide: 'both'`), which no CSS float does: the frame stays
// the float it is but excludes no text, and each line beside it gets a gap at the word where
// the frame begins (docs/architecture/frames.md). Decorations only, nothing in the document.

/** A side narrower than this (1 inch) takes no text. */
export const MIN_SIDE = 96;

export interface Hole { left: number; right: number; top: number; bottom: number }
/** A block's words on one endless line, in px: each one's start and end there, and the count of
 *  spaces after it that a justified line stretches, `inner` that of the non-breaking ones in
 *  it, stretched too; `ends`, whether a manual break follows; `rise` and `drop`, how far a line
 *  holding it reaches above and below the baseline. */
export interface LineWords { start: number[]; end: number[]; blanks: number[]; inner: number[]; ends: boolean[]; rise: number[]; drop: number[] }
export interface LineBox { left: number; right: number; first: number; top: number; align: 'left' | 'right' | 'center' | 'justify'; slack: number }
/** One stretch of a line: words `from`…`to`, starting at `x`, their spaces widened by `stretch`. */
export interface Piece { from: number; to: number; x: number; stretch: number; line: number }

// The spaces of the words `from`…`to` a stretched line widens, without those after the last.
const spacesIn = (w: LineWords, from: number, to: number): number => {
  let n = w.inner[to];
  for (let i = from; i < to; i++) n += w.blanks[i] + w.inner[i];
  return n;
};

const lineHeight = (w: LineWords, from: number, to: number): number => Math.max(...w.rise.slice(from, to)) + Math.max(...w.drop.slice(from, to));

/** Sets words into lines round the holes. Null where a word fits beside none of them;
 *  `besides`, whether any line met a hole; it stops at the first line below them all,
 *  unless the alignment needs every line. */
export function linesAround(w: LineWords, box: LineBox, holes: Hole[]): { pieces: Piece[]; bottom: number; done: number; beside: boolean } | null {
  const n = w.start.length, pieces: Piece[] = [];
  const all = box.align === 'right' || box.align === 'center';
  let k = 0, y = box.top, line = 0, beside = false;
  while (k < n) {
    if (!all && !holes.some((h) => h.bottom > y + 0.5)) break;
    let high = lineHeight(w, k, k + 1), placed: Piece[] = [], next = k;
    // A line as tall as its tallest word may reach a hole the first word's line did not.
    for (;;) {
      const left = line ? box.left : box.first;
      let free: [number, number][] = [[left, box.right]];
      for (const h of holes) {
        if (h.top >= y + high - 0.5 || h.bottom <= y + 0.5) continue;
        free = free.flatMap(([l, r]): [number, number][] => (h.left >= r || h.right <= l ? [[l, r]] : [[l, h.left], [h.right, r]]))
          .filter(([l, r]) => r - l >= MIN_SIDE);
      }
      placed = [];
      next = k;
      for (const [l, r] of free) {
        if (next >= n || (next > k && w.ends[next - 1])) break;
        const a = next;
        while (next < n && w.end[next] - w.start[a] <= r - l - box.slack) { next++; if (w.ends[next - 1]) break; }
        if (next === a) continue;
        const room = r - l - box.slack - (w.end[next - 1] - w.start[a]);
        const blanks = spacesIn(w, a, next - 1);
        const full = box.align === 'justify' && next < n && !w.ends[next - 1] && blanks > 0;
        const x = l + (box.align === 'right' ? room : box.align === 'center' ? room / 2 : 0);
        placed.push({ from: a, to: next - 1, x, stretch: full ? room / blanks : 0, line });
      }
      if (free.length !== 1 || free[0][0] > left || free[0][1] < box.right) beside = true;
      const tall = next > k ? lineHeight(w, k, next) : 0;
      if (tall <= high) break;
      high = tall;
    }
    if (next === k) return null;
    pieces.push(...placed);
    // The hole may have sent the tall word on to the next line: this one is as high as what it holds.
    y += lineHeight(w, k, next);
    k = next;
    line++;
  }
  return { pieces, bottom: y, done: k, beside };
}

type Word = { from: number; to: number; blanks: number; inner: number; ends: boolean };
// Scripts that break lines without spaces or run right to left are left to the float.
const OTHER_BREAKS = /[\u0590-\u08ff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufb1d-\ufeff\uff00-\uffef]/;

function wordsOf(node: PmNode, pos: number): Word[] | null {
  const out: Word[] = [];
  let cur: Word | null = null, ok = true;
  const close = () => { if (cur) out.push(cur); cur = null; };
  node.forEach((child, offset) => {
    const at = pos + 1 + offset, name = child.type.name;
    if (!child.isText) {
      if (name === 'hardBreak') { close(); if (out.length && !out[out.length - 1].ends) out[out.length - 1].ends = true; else ok = false; return; }
      if (name === 'textBox' || name === 'image' || name === 'frameGroup') { if (child.attrs.wrap === 'inline' || cur || out.length) ok = false; return; }
      if (name === 'tab') ok = false;
      if (cur) cur.to = at + child.nodeSize; else cur = { from: at, to: at + child.nodeSize, blanks: 0, inner: 0, ends: false };
      return;
    }
    const text = child.text ?? '';
    if (text.includes('\t') || OTHER_BREAKS.test(text)) ok = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === ' ') { close(); if (!out.length) ok = false; else out[out.length - 1].blanks++; continue; }
      if (cur) cur.to = at + i + 1; else cur = { from: at + i, to: at + i + 1, blanks: 0, inner: 0, ends: false };
      if (text[i] === '\u00a0') cur.inner++;
      if (text[i] === '-' && /\p{L}/u.test(text[i - 1] ?? '') && /\p{L}/u.test(text[i + 1] ?? '')) close();
    }
  });
  close();
  return ok ? out : null;
}

type Frame = { pos: number; node: PmNode; el: HTMLElement; anchor: number; hole: Hole };
type Setting = { decos: Decoration[]; frames: Frame[] };

const GAP = 'data-wrap-gap';
const MEASURE = 'data-wrap-measure';
// Blocks no text beside a frame is set through.
const isStop = (node: PmNode): boolean => node.isAtom || /^(table|columns)/i.test(node.type.name);
type DecoSpec = { style: string; attrs: Record<string, string>; node?: boolean };
const deco = (from: number, to: number, style: string, kind = GAP): Decoration => {
  const attrs = { [GAP]: '', [kind]: '', style };
  return Decoration.inline(from, to, attrs, { style, attrs } satisfies DecoSpec);
};
const nodeDeco = (pos: number, node: PmNode, attr: string): Decoration => {
  const attrs = { [attr]: '' };
  return Decoration.node(pos, pos + node.nodeSize, attrs, { style: attr, attrs, node: true } satisfies DecoSpec);
};
const r2 = (v: number) => Math.round(v * 100) / 100;

function elementAt(places: ReturnType<typeof placesIn>, pos: number, side: -1 | 1): Element {
  const { node } = places(pos, side);
  return node.nodeType === 3 ? node.parentElement! : (node as Element);
}

// How far a line of the block that holds the text of `el` reaches above and below its baseline,
// measured: with two fonts or sizes in it that is more than either's line height.
const reaches = new Map<string, [number, number]>();
const FONT = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'lineHeight', 'verticalAlign'] as const;
function reachOf(block: Element, el: Element): [number, number] {
  const looks = [getComputedStyle(block), getComputedStyle(el)].map((cs) => FONT.map((k) => cs[k]));
  const key = looks.join('|');
  let got = reaches.get(key);
  if (!got) {
    const [line, text, mark] = ['div', 'span', 'span'].map((tag) => document.createElement(tag));
    [line, text].forEach((e, i) => FONT.forEach((k, j) => { e.style[k] = looks[i][j]; }));
    Object.assign(line.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre' });
    Object.assign(mark.style, { display: 'inline-block', width: '0', height: '0' });
    text.append('x');
    line.append(mark, text);
    document.body.append(line);
    const box = line.getBoundingClientRect(), base = mark.getBoundingClientRect().bottom;
    line.remove();
    reaches.set(key, got = [base - box.top, box.bottom - base]);
  }
  return got;
}

/** The text of a block and where it stands without this extension's gaps. */
type Flow = { pos: number; node: PmNode; words: Word[]; set: LineWords; box: Omit<LineBox, 'top'>; head: number; foot: number; before: number; height: number } | { stop: true; before: number };

function flowOf(view: EditorView, node: PmNode, pos: number, aligns: Map<Node, string>, scale: number, prevBottom: number | null): { flow: Flow; bottom: number } | null {
  const el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement)) return null;
  const r = el.getBoundingClientRect();
  const before = prevBottom == null ? 0 : (r.top - prevBottom) / scale;
  if (!node.isTextblock) return { flow: { stop: true, before }, bottom: r.bottom };
  const words = wordsOf(node, pos), places = placesIn(view, el, node, pos);
  const cs = getComputedStyle(el);
  if (!words || !aligns.has(el) || cs.direction === 'rtl' || el.querySelector('.drop-cap')) return { flow: { stop: true, before }, bottom: r.bottom };
  const px = (k: keyof CSSStyleDeclaration) => parseFloat(cs[k] as string) || 0;
  const set: LineWords = { start: [], end: [], blanks: [], inner: [], ends: [], rise: [], drop: [] };
  let whole = 0, at = 0, last: DOMRect | null = null, first = 0;
  for (const [i, w] of words.entries()) {
    const rects = rectOf(places, w.from, w.to);
    if (!rects.length) return { flow: { stop: true, before }, bottom: r.bottom };
    const a = rects[0], z = rects[rects.length - 1];
    // A word broken over two lines (hyphenated) counts its parts.
    const split = z.left < a.left && z.top > a.top;
    const width = (split ? rects.reduce((s, x) => s + x.width, 0) : Math.max(...rects.map((x) => x.right)) - a.left) / scale;
    if (last && a.left >= last.right - 1 && a.top < last.bottom) at += (a.left - last.left) / scale;
    else if (last) at = set.end[i - 1] + (words[i - 1].blanks ? spaceWidth(elementAt(places, words[i - 1].to, 1)) * words[i - 1].blanks : 0);
    else first = (a.left - r.left) / scale;
    set.start.push(at);
    set.end.push(at + width);
    set.blanks.push(w.blanks);
    set.inner.push(w.inner);
    set.ends.push(w.ends);
    // Each part of a word in several sizes counts for its line's height.
    let rise = 0, drop = 0;
    node.nodesBetween(w.from - pos - 1, w.to - pos - 1, (part, o) => {
      const [up, down] = reachOf(el, elementAt(places, Math.min(w.to, pos + 1 + o + part.nodeSize), -1));
      rise = Math.max(rise, up);
      drop = Math.max(drop, down);
      return false;
    });
    set.rise.push(rise);
    set.drop.push(drop);
    if (Math.abs(a.width / scale - Math.round(a.width / scale)) < 0.005) whole++;
    // The word after a broken one is measured from the words' sum.
    last = split ? new DOMRect(1e6, z.top, 0, z.height) : new DOMRect(a.left, a.top, width * scale, a.height);
  }
  const own = aligns.get(el)!;
  const align = /^(right|end)$/.test(own) ? 'right' : own === 'center' || own === 'justify' ? own : 'left';
  const x = (r.left - view.dom.getBoundingClientRect().left) / scale;
  const left = x + px('paddingLeft') + px('borderLeftWidth');
  return {
    // WebKit gives a text's rects in whole pixels, up to one off at either end, but for the
    // ends of a run: told by the widths, since they count from the block's own edge.
    flow: { pos, node, words, set, before, height: r.height / scale, head: px('paddingTop') + px('borderTopWidth'), foot: px('paddingBottom') + px('borderBottomWidth'),
      box: { left, right: x + r.width / scale - px('paddingRight') - px('borderRightWidth'), first: align === 'left' || align === 'justify' ? x + first : left + px('textIndent'), align, slack: whole * 4 > words.length ? 1.5 : 0.5 } },
    bottom: r.bottom,
  };
}

// The gaps of one block: at a line's start before its first word, else on the character
// before the word that goes on (its space), and where a line must end before CSS would.
function gapsOf(flow: Extract<Flow, { set: LineWords }>, pieces: Piece[], out: Decoration[]): void {
  const { words, set, box, node, pos } = flow;
  const { start } = set;
  pieces.forEach((p, i) => {
    const prev = pieces[i - 1], next = pieces[i + 1];
    const from = p.line ? box.left : box.first;
    if (prev?.line !== p.line && p.x - from > 0.05) {
      const w = words[p.from], text = node.textBetween(w.from - pos - 1, w.to - pos - 1);
      out.push(deco(w.from, w.from + ((/^.\p{M}*/su.exec(text) ?? [' '])[0].length), `margin-left:${r2(p.x - from)}px`));
    }
    if (p.stretch > 0.01) out.push(deco(words[p.from].from, words[p.to].to, `word-spacing:${r2(p.stretch)}px`));
    if (p.to + 1 >= words.length || set.ends[p.to]) return;
    const used = p.x + (start[p.to + 1] - start[p.from]) + p.stretch * spacesIn(set, p.from, p.to);
    const to = next?.line === p.line ? next.x : box.right - box.slack;
    const at = words[p.to + 1].from;
    // A line's end is marked for the vector PDF even where nothing is left of it (printWrap.ts).
    const space = box.align === 'justify' && set.blanks[p.to] ? `;--wrap-space:${r2((set.end[p.to] - start[p.to + 1]) / set.blanks[p.to])}px` : '';
    if (next?.line !== p.line) out.push(deco(at - 1, at, `margin-right:${r2(Math.max(0, to - used))}px${space}`, 'data-wrap-end'));
    else if (to - used > 0.05) out.push(deco(at - 1, at, `margin-right:${r2(to - used)}px`));
  });
  if (box.align === 'right' || box.align === 'center') out.push(nodeDeco(pos, node, 'data-wrap-flush'));
}

const isBoth = (n: PmNode): boolean => (n.type.name === 'textBox' || n.type.name === 'image' || n.type.name === 'frameGroup')
  && n.attrs.wrapSide === 'both' && (n.attrs.wrap === 'left' || n.attrs.wrap === 'right');

const holdsBoth = holding(isBoth);

function candidates(doc: PmNode): { pos: number; node: PmNode }[] {
  const out: { pos: number; node: PmNode }[] = [];
  if (holdsBoth(doc)) doc.descendants((node, pos) => { if (isBoth(node)) out.push({ pos, node }); return holdsBoth(node); });
  return out;
}

/** One frame's lines as measured, kept while its blocks and their places are the same: `seen`
 *  the blocks looked at from the anchor on, `decos` counted from it, null for text on one side. */
type Kept = { seen: { node: PmNode; at: number }[]; end: number | null; sig: string; decos: Decoration[] | null; count: number; top: number; bottom: number };
export type WrapCache = WeakMap<PmNode, Kept>;

// What a kept measurement hangs on besides the text: its blocks' places and its frames'.
function signature(view: EditorView, seen: Kept['seen'], frames: Frame[], i: number, scale: number, rects?: Map<Node, DOMRect>): string | null {
  const { anchor } = frames[i], { doc } = view.state;
  const out: number[] = [];
  let top = 0, last = anchor;
  for (const [n, { node, at }] of seen.entries()) {
    if (anchor + at >= doc.content.size || doc.nodeAt(anchor + at) !== node) return null;
    const el = view.nodeDOM(anchor + at);
    if (!(el instanceof HTMLElement)) return null;
    const r = rects ? rects.get(el) : el.getBoundingClientRect();
    if (!r) return null;
    if (!n) top = r.top;
    out.push(r.left, r.top - top, r.width, r.height);
    last = anchor + at;
  }
  for (let j = i; j < frames.length && frames[j].anchor <= last; j++) out.push(frames[j].anchor - anchor, ...Object.values(frames[j].hole).map((v) => v * scale));
  return out.map((v) => Math.round(v * 4)).join();
}

/** The gaps for every frame with text on both sides, but the `stopped` ones (by position). */
export function computeWrapBoth(view: EditorView, cache: WrapCache = new WeakMap(), stopped: Set<number> = new Set()): Decoration[] {
  const { doc } = view.state;
  const found = candidates(doc).filter((c) => !stopped.has(c.pos));
  const paper = view.dom.closest('.paper');
  if (!found.length || !paper || isPageless(view)) return [];
  const root = view.dom.getBoundingClientRect();
  // Unrounded, as offsetWidth is not: a page of 793.7px would make every line 0.3px too long.
  const scale = root.width / (parseFloat(getComputedStyle(view.dom).width) || 1);
  if (!scale) return [];
  const grid = readVerticalMargins(view.dom as HTMLElement).grid;
  const others = Array.from(view.dom.querySelectorAll<HTMLElement>('[style*="float"], .drop-cap')).filter((e) => !e.parentElement!.closest('.textbox-content'));
  const frames: Frame[] = [];
  for (const { pos, node } of found) {
    const el = view.nodeDOM(pos), $p = doc.resolve(pos);
    const block = el instanceof HTMLElement ? el.parentElement?.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10') : null;
    if (!(el instanceof HTMLElement) || !block || !$p.parent.isTextblock || el.style.float === '' || el.parentElement!.closest('.textbox-content, .columns-node')) continue;
    // Its place must not hang on the lines before it.
    let leads = true;
    $p.parent.forEach((c, o) => { if (o < $p.parentOffset && !(c.type.name === node.type.name || c.attrs.wrap)) leads = false; });
    if (!leads) continue;
    const r = el.getBoundingClientRect(), b = block.getBoundingClientRect(), cs = getComputedStyle(el), bs = getComputedStyle(block);
    const gap = Number(el.dataset.floatGap) || 0;
    const y = (r.top - root.top) / scale, high = r.height / scale;
    const page = grid.pageAt(y + 1);
    if (y + high > grid.contentBottomOf(page) + 1) continue;
    const left = (r.left - root.left) / scale - gap, right = (r.right - root.left) / scale + gap;
    const l = (b.left - root.left) / scale + parseFloat(bs.paddingLeft), e = (b.right - root.left) / scale - parseFloat(bs.paddingRight);
    if (left - l < MIN_SIDE || e - right < MIN_SIDE) continue;
    const top = (r.top - b.top) / scale;
    frames.push({ pos, node, el, anchor: $p.before(), hole: { left, right, top: top - (Number(el.dataset.gapTop) || 0), bottom: top + high + (parseFloat(cs.marginBottom) || 0) } });
  }
  if (!frames.length) return [];
  const live = new Map(frames.map((f) => [f.anchor, (view.nodeDOM(f.anchor) as HTMLElement).getBoundingClientRect().top]));
  const floats = others.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ el }) => !frames.some((f) => f.el === el));
  const kept = new Map<number, Kept>();
  let fresh = false;
  for (let i = 0; i < frames.length;) {
    const k = cache.get(doc.nodeAt(frames[i].anchor)!);
    const same = k && signature(view, k.seen, frames, i, scale) === k.sig
      && (k.end === null || blockEnd(doc, frames[i].anchor) - frames[i].anchor === k.end);
    if (same) kept.set(i, k);
    else fresh = true;
    i += same ? k.count : 1;
  }
  if (fresh) measure(view, frames, kept, cache, live, scale);
  const out: Decoration[] = [];
  for (const [i, k] of kept) {
    if (!k.decos || floats.some(({ r }) => { const at = (r.top - live.get(frames[i].anchor)!) / scale; return r.height > 0 && at < k.bottom && at + r.height / scale > k.top; })) continue;
    // `kept` holds places from the anchor on; the frames' own are the document's.
    out.push(...k.decos.map((d) => shifted(d, frames[i].anchor)));
    for (const f of frames.slice(i, i + k.count)) out.push(Decoration.node(f.pos, f.pos + f.node.nodeSize, { 'data-wrap-both': '' }, { style: 'both', node: true }));
  }
  return out;
}

const shifted = (d: Decoration, by: number): Decoration => {
  const { attrs, style, node } = d.spec as DecoSpec;
  return node ? Decoration.node(d.from + by, d.to + by, attrs, d.spec) : Decoration.inline(d.from + by, d.to + by, attrs, { ...d.spec, style });
};

// Where the text a frame can stand beside ends: its cell's end or the document's.
function blockEnd(doc: PmNode, anchor: number): number {
  const $a = doc.resolve(anchor);
  let depth = $a.depth;
  while (depth > 0 && !/^table(Cell|Header)$/.test($a.node(depth).type.name)) depth--;
  return $a.end(depth);
}

// Measures the frames not in `kept` with every gap off, each with those that share its lines.
function measure(view: EditorView, frames: Frame[], kept: Map<number, Kept>, cache: WrapCache, live: Map<number, number>, scale: number): void {
  const { doc } = view.state;
  // The blocks beside a frame now or once the ones above them are shorter: by its own height at
  // most. With them the ones beside a frame in one of these.
  const near = new Map<Node, DOMRect>(), blocks: HTMLElement[] = [], open: Frame[] = [];
  const range = { from: Infinity, to: 0 };
  const known = new Set([...kept].flatMap(([i, k]) => Array.from({ length: k.count }, (_, j) => i + j)));
  for (const [i, f] of frames.entries()) {
    if (known.has(i) && !near.has(view.nodeDOM(f.anchor)!)) continue;
    open.push(f);
    let past = false;
    const until = live.get(f.anchor)! + (2 * f.hole.bottom - f.hole.top) * scale;
    doc.nodesBetween(f.anchor, doc.content.size, (node, pos) => {
      if (past || pos < f.anchor || (!node.isTextblock && !isStop(node))) return !past;
      const el = view.nodeDOM(pos);
      if (el instanceof HTMLElement) {
        const r = near.get(el) ?? el.getBoundingClientRect();
        if (node.isTextblock && !near.has(el)) {
          blocks.push(el);
          range.from = Math.min(range.from, pos);
          range.to = Math.max(range.to, pos + node.nodeSize);
        }
        near.set(el, r);
        past = r.top > until;
      }
      return false;
    });
  }
  const aligns = new Map<Node, string>();
  // Marks for the stylesheet, no change of the text: the view must not read them as one.
  const { domObserver } = view as unknown as { domObserver: { stop(): void; start(): void } };
  try {
    if (blocks.length) drawBare(view, range);
    domObserver.stop();
    // Their own alignment, which neither the last layout nor the measuring sets.
    for (const el of blocks) el.setAttribute(MEASURE, 'align');
    for (const el of blocks) aligns.set(el, getComputedStyle(el).textAlign);
    for (const el of blocks) el.setAttribute(MEASURE, '');
    for (const f of open) f.el.dataset.wrapTry = '';
    for (let i = 0; i < frames.length;) {
      let k = kept.get(i);
      if (!k) {
        k = setCluster(view, frames, i, aligns, scale);
        kept.set(i, k);
        // What is kept is told apart by the layout before the measuring.
        k.sig = signature(view, k.seen, frames, i, scale, near) ?? '';
        if (k.sig) cache.set(doc.nodeAt(frames[i].anchor)!, k);
      }
      for (let j = i + 1; j < i + k.count; j++) kept.delete(j);
      i += k.count;
    }
  } finally {
    for (const el of blocks) el.removeAttribute(MEASURE);
    for (const f of open) delete f.el.dataset.wrapTry;
    domObserver.start();
    drawBare(view, null);
  }
}

// The blocks beside a frame, and beside any other frame anchored in one of them.
function setCluster(view: EditorView, frames: Frame[], i: number, aligns: Map<Node, string>, scale: number): Kept {
  const { doc } = view.state;
  const { anchor } = frames[i], end = blockEnd(doc, anchor);
  const holes: Hole[] = [], decos: Decoration[] = [], seen: Kept['seen'] = [];
  let next = i, ok = true, over = false, y = 0, prev: number | null = null;
  doc.nodesBetween(anchor, end, (node, pos) => {
    if (over || pos < anchor) return !over;
    if (!node.isTextblock && !isStop(node)) return true;
    seen.push({ node, at: pos - anchor });
    const got = flowOf(view, node, pos, aligns, scale, prev);
    if (!got) return false;
    const { flow } = got;
    prev = got.bottom;
    y += flow.before;
    if (next > i && !holes.some((h) => h.bottom > y + 0.5)) { over = true; return false; }
    for (; next < frames.length && frames[next].anchor === pos; next++) {
      const h = frames[next].hole;
      holes.push({ ...h, top: h.top + y, bottom: h.bottom + y });
    }
    if ('stop' in flow) { ok = false; over = true; return false; }
    const set = linesAround(flow.set, { ...flow.box, top: y + flow.head }, holes);
    if (!set) { ok = false; over = true; return false; }
    if (set.beside) {
      gapsOf(flow, set.pieces, decos);
      // An item's label, a float too, would stand behind the frame.
      if (doc.resolve(pos).parent.type.name === 'listItem') decos.push(nodeDeco(pos, node, 'data-wrap-item'));
    }
    y = set.done < flow.words.length || !set.beside ? Math.max(y + flow.height, set.bottom) : set.bottom + flow.foot;
    return false;
  });
  return { seen, end: over ? null : end - anchor, sig: '', decos: ok ? decos.map((d) => shifted(d, -anchor)) : null, count: Math.max(next - i, 1),
    top: Math.min(...holes.map((h) => h.top)), bottom: Math.max(...holes.map((h) => h.bottom)) };
}

/** The frames with text on both sides that text lies on all the same, by position: the browser
 *  set a line otherwise than measured. */
function covered(view: EditorView): number[] {
  return candidates(view.state.doc).flatMap(({ pos }) => {
    const el = view.nodeDOM(pos);
    if (!(el instanceof HTMLElement) || !el.hasAttribute('data-wrap-both')) return [];
    const f = el.getBoundingClientRect(), range = document.createRange();
    const box = el.closest('td, th') ?? view.dom;
    let block: Element | null = el.closest(TEXT_BLOCKS);
    for (; block && block.getBoundingClientRect().top < f.bottom; block = nextBlock(block, box)) {
      const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        if (walk.currentNode.parentElement!.closest('.textbox-node, .image-node')) continue;
        // A text's rect is higher than its line, and the space before a gap has no ink.
        const text = walk.currentNode.nodeValue!, from = text.search(/\S/);
        if (from < 0) continue;
        range.setStart(walk.currentNode, from);
        range.setEnd(walk.currentNode, text.trimEnd().length);
        for (const r of range.getClientRects()) {
          const slip = r.height / 4;
          if (r.width > 2 && r.left < f.right - 2 && r.right > f.left + slip && r.top < f.bottom - slip && r.bottom > f.top + slip) return [pos];
        }
      }
    }
    return [];
  });
}

const keyOf = (ds: Decoration[]) => ds.map((d) => `${d.from}-${d.to}:${d.spec.style}`).sort().join('|');

// The frames whose own lines differ between two layouts, or all where none can be told.
function alternating(doc: PmNode, a: Decoration[], b: Decoration[], stopped: Set<number>): number[] {
  const all = candidates(doc).map((c) => c.pos).filter((pos) => !stopped.has(pos));
  const starts = all.map((pos) => doc.resolve(pos).before());
  const own = (ds: Decoration[], i: number) => keyOf(ds.filter((d) => d.from >= starts[i] && d.from < (starts.find((s) => s > starts[i]) ?? Infinity)));
  const odd = all.filter((_, i) => own(a, i) !== own(b, i));
  return odd.length ? odd : all;
}

const TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
function nextBlock(el: Element, within: Element): Element | null {
  for (let e: Element | null = el; e && e !== within; e = e.parentElement) {
    for (let n = e.nextElementSibling; n; n = n.nextElementSibling) {
      const b = n.matches(TEXT_BLOCKS) ? n : n.querySelector(TEXT_BLOCKS);
      if (b) return b;
    }
  }
  return null;
}

export const WrapBothSides = Extension.create({
  name: 'wrapBothSides',

  addProseMirrorPlugins() {
    let rafId: number | null = null;
    let forced = 0, placed = 0, seen = '';
    // How often each layout was drawn since the last outside change: a frame settling on its
    // page may bring one back, one coming back again and again is a cycle.
    let drawn = new Map<string, number>();
    const MAX_REDRAWS = 3;
    // The frames that settle on no layout, or that text would lie on: text on one side until
    // something else changes.
    let stopped = new Set<number>();
    let cache: WrapCache = new WeakMap();
    return [
      new Plugin<DecorationSet>({
        key: wrapBothKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const next = tr.getMeta(wrapBothKey) as DecorationSet | undefined;
            if (next) return next;
            if (tr.docChanged || tr.getMeta(FORCE_PAGE_RECALC)) {
              forced++;
              if (!tr.getMeta(LAYOUT_ANSWER)) {
                drawn = new Map();
                stopped = new Set();
                // A font, a style or the zoom may have changed, not only the text.
                if (!tr.docChanged) { cache = new WeakMap(); reaches.clear(); forgetSpaces(); }
              }
            }
            if (tr.getMeta(pageBreakKey)) placed++;
            return old === DecorationSet.empty ? old : old.map(decoMapping(tr), tr.doc);
          },
        },
        props: {
          decorations: (state) => undrawn(wrapBothKey.getState(state)),
          handleDOMEvents: {
            // Selecting from one side to the other crosses the frame, where Firefox and
            // WebKit would lose the selection's start.
            mousedown(view, e) {
              const paper = view.dom.closest('.paper');
              if (!paper || e.button !== 0 || !view.dom.querySelector('[data-wrap-both]') || (e.target as Element).closest('.textbox-node, .image-node')) return false;
              paper.setAttribute('data-wrap-select', '');
              window.addEventListener('mouseup', () => paper.removeAttribute('data-wrap-select'), { once: true, capture: true });
              return false;
            },
          },
        },
        view(view) {
          if (isSplitPane(view)) return {};
          const calculate = () => {
            rafId = null;
            // A gap moving under a composition would end it; it is set once that is over.
            if (view.composing || view.isDestroyed) return;
            const live = wrapBothKey.getState(view.state) ?? DecorationSet.empty;
            const was = live.find();
            if (!was.length && !holdsBoth(view.state.doc)) return;
            const ends = keyOf(was);
            let decos: Decoration[], key: string;
            try {
              decos = computeWrapBoth(view, cache, stopped);
              key = keyOf(decos);
              if (key === ends) {
                const over = covered(view);
                if (!over.length) return;
                // The words may have changed unnoticed: measured anew before giving up.
                cache = new WeakMap();
                decos = computeWrapBoth(view, cache, stopped);
                key = keyOf(decos);
                if (key === ends) {
                  over.forEach((pos) => stopped.add(pos));
                  decos = computeWrapBoth(view, cache, stopped);
                }
              }
              if (key !== ends && (drawn.get(key) ?? 0) >= MAX_REDRAWS) {
                // Whichever of two layouts comes last must not decide: neither does.
                alternating(view.state.doc, was, decos, stopped).forEach((pos) => stopped.add(pos));
                decos = computeWrapBoth(view, cache, stopped);
              }
              key = keyOf(decos);
            } catch { return; }
            if (key === ends) return;
            drawn.set(key, (drawn.get(key) ?? 0) + 1);
            view.dispatch(view.state.tr
              .setMeta(wrapBothKey, DecorationSet.create(view.state.doc, decos))
              .setMeta(FORCE_PAGE_RECALC, true)
              .setMeta(LAYOUT_ANSWER, true)
              .setMeta('addToHistory', false));
            // Once more on what the browser made of it, which the page breaks may leave as it is.
            schedule();
          };
          const schedule = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(calculate);
          };
          // A box is fitted to its text after it is drawn, and a frame dragged larger has no
          // transaction yet.
          let sizes: ResizeObserver | null = null;
          let later: ReturnType<typeof setTimeout> | undefined;
          let watched: HTMLElement[] = [];
          const watch = () => {
            const els = candidates(view.state.doc).map(({ pos }) => view.nodeDOM(pos)).filter((e) => e instanceof HTMLElement);
            if (els.length && typeof ResizeObserver !== 'undefined') sizes ??= new ResizeObserver(schedule);
            for (const e of watched) if (!els.includes(e)) sizes?.unobserve(e);
            for (const e of els) if (!watched.includes(e)) sizes?.observe(e);
            watched = els;
          };
          watch();
          schedule();
          view.dom.addEventListener('compositionend', schedule);
          return {
            update() {
              // Whatever drew last (a mark, a font, a frame set to its place), the lines it left
              // are looked at once more.
              if (watched.length) { clearTimeout(later); later = setTimeout(schedule, 200); }
              const now = `${forced}:${placed}`;
              if (now === seen) return;
              seen = now;
              watch();
              schedule();
            },
            destroy() {
              clearTimeout(later);
              sizes?.disconnect();
              view.dom.removeEventListener('compositionend', schedule);
              if (rafId !== null) cancelAnimationFrame(rafId);
            },
          };
        },
      }),
    ];
  },
});
