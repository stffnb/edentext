// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, isPageless, isSplitPane, pageBreakKey, readVerticalMargins } from './pageBreaks';
import { rectOf, spaceWidth } from './justifyShrink';

// Text on both sides of a frame (`wrapSide: 'both'`), which no CSS float does: the frame stays
// the float it is but excludes no text, and each line beside it gets a gap at the word where
// the frame begins (docs/architecture/frames.md). Decorations only, nothing in the document.

export const wrapBothKey = new PluginKey<DecorationSet>('wrapBothSides');

/** A side narrower than this (1 inch) takes no text. */
export const MIN_SIDE = 96;

export interface Hole { left: number; right: number; top: number; bottom: number }
/** A block's words on one endless line, in px: each one's start and end there, and the count of
 *  spaces after it that a justified line stretches; `ends`, whether a manual break follows. */
export interface LineWords { start: number[]; end: number[]; blanks: number[]; ends: boolean[]; height: number[] }
export interface LineBox { left: number; right: number; first: number; top: number; align: 'left' | 'right' | 'center' | 'justify'; slack: number }
/** One stretch of a line: words `from`…`to`, starting at `x`, their spaces widened by `stretch`. */
export interface Piece { from: number; to: number; x: number; stretch: number; line: number }

/** Sets words into lines round the holes. Null where a word fits beside none of them;
 *  `besides`, whether any line met a hole; it stops at the first line below them all,
 *  unless the alignment needs every line. */
export function linesAround(w: LineWords, box: LineBox, holes: Hole[]): { pieces: Piece[]; bottom: number; done: number; beside: boolean } | null {
  const n = w.start.length, pieces: Piece[] = [];
  const all = box.align === 'right' || box.align === 'center';
  let k = 0, y = box.top, line = 0, beside = false;
  while (k < n) {
    if (!all && !holes.some((h) => h.bottom > y + 0.5)) break;
    let high = w.height[k], placed: Piece[] = [], next = k;
    // A line as tall as its tallest word may reach a hole the first word's line did not.
    for (let tries = 0; tries < 3; tries++) {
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
        const blanks = w.blanks.slice(a, next - 1).reduce((x, y) => x + y, 0);
        const full = box.align === 'justify' && next < n && !w.ends[next - 1] && blanks > 0;
        const x = l + (box.align === 'right' ? room : box.align === 'center' ? room / 2 : 0);
        placed.push({ from: a, to: next - 1, x, stretch: full ? room / blanks : 0, line });
      }
      if (free.length !== 1 || free[0][0] > left || free[0][1] < box.right) beside = true;
      const tall = Math.max(high, ...w.height.slice(k, next));
      if (tall === high) break;
      high = tall;
    }
    if (next === k) return null;
    pieces.push(...placed);
    k = next;
    y += high;
    line++;
  }
  return { pieces, bottom: y, done: k, beside };
}

type Word = { from: number; to: number; blanks: number; ends: boolean };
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
      if (cur) cur.to = at + child.nodeSize; else cur = { from: at, to: at + child.nodeSize, blanks: 0, ends: false };
      return;
    }
    const text = child.text ?? '';
    if (text.includes('\t') || OTHER_BREAKS.test(text)) ok = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === ' ') { close(); if (!out.length) ok = false; else out[out.length - 1].blanks++; continue; }
      if (cur) cur.to = at + i + 1; else cur = { from: at + i, to: at + i + 1, blanks: 0, ends: false };
      if (text[i] === '-' && /\p{L}/u.test(text[i - 1] ?? '') && /\p{L}/u.test(text[i + 1] ?? '')) close();
    }
  });
  close();
  return ok ? out : null;
}

type Frame = { pos: number; node: PmNode; el: HTMLElement; anchor: number; hole: Hole };
type Setting = { decos: Decoration[]; frames: Frame[] };

const GAP = 'data-wrap-gap';
const deco = (from: number, to: number, style: string, kind = GAP): Decoration => Decoration.inline(from, to, { [GAP]: '', [kind]: '', style }, { style });
const r2 = (v: number) => Math.round(v * 100) / 100;

/** The text of a block and where it stands without this extension's gaps. */
type Flow = { pos: number; node: PmNode; words: Word[]; set: LineWords; box: Omit<LineBox, 'top'>; head: number; foot: number; before: number; height: number } | { stop: true; before: number };

function flowOf(view: EditorView, node: PmNode, pos: number, aligns: Map<Node, string>, scale: number, prevBottom: number | null): { flow: Flow; bottom: number } | null {
  const el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement)) return null;
  const r = el.getBoundingClientRect();
  const before = prevBottom == null ? 0 : (r.top - prevBottom) / scale;
  if (!node.isTextblock) return { flow: { stop: true, before }, bottom: r.bottom };
  const words = wordsOf(node, pos);
  const cs = getComputedStyle(el);
  if (!words || cs.direction === 'rtl' || el.querySelector('.drop-cap')) return { flow: { stop: true, before }, bottom: r.bottom };
  const px = (k: keyof CSSStyleDeclaration) => parseFloat(cs[k] as string) || 0;
  const set: LineWords = { start: [], end: [], blanks: [], ends: [], height: [] };
  const strut = parseFloat(cs.lineHeight) || 0;
  let whole = true, at = 0, last: DOMRect | null = null, first = 0;
  for (const [i, w] of words.entries()) {
    const rects = rectOf(view, w.from, w.to);
    if (!rects.length) return { flow: { stop: true, before }, bottom: r.bottom };
    const a = rects[0], z = rects[rects.length - 1];
    const host = view.domAtPos(w.to, -1).node;
    const by = host.nodeType === 3 ? host.parentElement : (host as Element);
    // A word broken over two lines (hyphenated) counts its parts.
    const split = z.left < a.left && z.top > a.top;
    const width = (split ? rects.reduce((s, x) => s + x.width, 0) : Math.max(...rects.map((x) => x.right)) - a.left) / scale;
    if (last && a.left >= last.right - 1 && a.top < last.bottom) at += (a.left - last.left) / scale;
    else if (last) at = set.end[i - 1] + (by && words[i - 1].blanks ? spaceWidth(by) * words[i - 1].blanks : 0);
    else first = (a.left - r.left) / scale;
    set.start.push(at);
    set.end.push(at + width);
    set.blanks.push(w.blanks);
    set.ends.push(w.ends);
    set.height.push(Math.max(strut, (by && parseFloat(getComputedStyle(by).lineHeight)) || a.height / scale));
    if (rects.some((x) => x.left % 1 > 0.01)) whole = false;
    // The word after a broken one is measured from the words' sum.
    last = split ? new DOMRect(1e6, z.top, 0, z.height) : new DOMRect(a.left, a.top, width * scale, a.height);
  }
  const own = aligns.get(el) ?? 'left';
  const align = /^(right|end)$/.test(own) ? 'right' : own === 'center' || own === 'justify' ? own : 'left';
  const x = (r.left - view.dom.getBoundingClientRect().left) / scale;
  const left = x + px('paddingLeft') + px('borderLeftWidth');
  return {
    // WebKit gives a text's rects in whole pixels, up to one off at either end.
    flow: { pos, node, words, set, before, height: r.height / scale, head: px('paddingTop') + px('borderTopWidth'), foot: px('paddingBottom') + px('borderBottomWidth'),
      box: { left, right: x + r.width / scale - px('paddingRight') - px('borderRightWidth'), first: align === 'left' || align === 'justify' ? x + first : left + px('textIndent'), align, slack: whole ? 1.5 : 0.5 } },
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
    const used = p.x + (start[p.to + 1] - start[p.from]) + p.stretch * set.blanks.slice(p.from, p.to).reduce((a, b) => a + b, 0);
    const to = next?.line === p.line ? next.x : box.right - box.slack;
    const at = words[p.to + 1].from;
    // A line's end is marked for the vector PDF even where nothing is left of it (printWrap.ts).
    if (next?.line !== p.line) out.push(deco(at - 1, at, `margin-right:${r2(Math.max(0, to - used))}px`, 'data-wrap-end'));
    else if (to - used > 0.05) out.push(deco(at - 1, at, `margin-right:${r2(to - used)}px`));
  });
  if (box.align === 'right' || box.align === 'center') out.push(Decoration.node(pos, pos + node.nodeSize, { 'data-wrap-flush': '' }, { style: 'left' }));
}

const isBoth = (n: PmNode): boolean => (n.type.name === 'textBox' || n.type.name === 'image' || n.type.name === 'frameGroup')
  && n.attrs.wrapSide === 'both' && (n.attrs.wrap === 'left' || n.attrs.wrap === 'right');

const holds = new WeakMap<PmNode, boolean>();
function holdsBoth(n: PmNode): boolean {
  if (n.isText) return false;
  let hit = holds.get(n);
  if (hit === undefined) {
    hit = isBoth(n);
    for (let i = 0; !hit && i < n.childCount; i++) hit = holdsBoth(n.child(i));
    holds.set(n, hit);
  }
  return hit;
}

function candidates(doc: PmNode): { pos: number; node: PmNode }[] {
  const out: { pos: number; node: PmNode }[] = [];
  if (holdsBoth(doc)) doc.descendants((node, pos) => { if (isBoth(node)) out.push({ pos, node }); return holdsBoth(node); });
  return out;
}

export function computeWrapBoth(view: EditorView): Decoration[] {
  const { doc } = view.state;
  const found = candidates(doc);
  const paper = view.dom.closest('.paper');
  if (!found.length || !paper || isPageless(view)) return [];
  const root = view.dom.getBoundingClientRect();
  const scale = root.width / ((view.dom as HTMLElement).offsetWidth || 1);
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
  // The blocks beside a frame now or once the ones above them are shorter: by its own height at most.
  const near: HTMLElement[] = [];
  for (const f of frames) {
    let past = false;
    const until = live.get(f.anchor)! + (2 * f.hole.bottom - f.hole.top) * scale;
    doc.nodesBetween(f.anchor, doc.content.size, (node, pos) => {
      if (past || !node.isTextblock) return !past;
      const el = view.nodeDOM(pos);
      if (el instanceof HTMLElement) {
        near.push(el);
        past = el.getBoundingClientRect().top > until;
      }
      return false;
    });
  }
  const out: Decoration[] = [];
  // Their own alignment, which neither the last layout nor the measuring sets.
  paper.setAttribute('data-wrap-measure', 'align');
  const aligns = new Map<Node, string>(near.map((el) => [el, getComputedStyle(el).textAlign]));
  paper.setAttribute('data-wrap-measure', '');
  for (const f of frames) f.el.dataset.wrapTry = '';
  try {
    for (let i = 0; i < frames.length;) {
      const s = setCluster(view, frames, i, live, floats, aligns, scale);
      if (s.decos) {
        out.push(...s.decos);
        for (let j = i; j < s.next; j++) out.push(Decoration.node(frames[j].pos, frames[j].pos + frames[j].node.nodeSize, { 'data-wrap-both': '' }, { style: 'both' }));
      }
      i = s.next;
    }
  } finally {
    paper.removeAttribute('data-wrap-measure');
    for (const f of frames) delete f.el.dataset.wrapTry;
  }
  return out;
}

// The blocks beside a frame, and beside any other frame anchored in one of them.
function setCluster(view: EditorView, frames: Frame[], i: number, live: Map<number, number>, floats: { el: HTMLElement; r: DOMRect }[], aligns: Map<Node, string>, scale: number): { decos: Decoration[] | null; next: number } {
  const { doc } = view.state;
  const $a = doc.resolve(frames[i].anchor);
  let depth = $a.depth;
  while (depth > 0 && !/^table(Cell|Header)$/.test($a.node(depth).type.name)) depth--;
  const end = $a.end(depth);
  const holes: Hole[] = [], decos: Decoration[] = [];
  const top0 = live.get(frames[i].anchor)!;
  let next = i, ok = true, over = false, y = 0, prev: number | null = null;
  doc.nodesBetween(frames[i].anchor, end, (node, pos) => {
    if (over || pos < frames[i].anchor) return !over;
    if (!node.isTextblock && !node.isAtom && !/^(table|columns)/i.test(node.type.name)) return true;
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
      if (doc.resolve(pos).parent.type.name === 'listItem') decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-wrap-item': '' }, { style: 'item' }));
    }
    y = set.done < flow.words.length || !set.beside ? Math.max(y + flow.height, set.bottom) : set.bottom + flow.foot;
    return false;
  });
  const [t, b] = [Math.min(...holes.map((h) => h.top)), Math.max(...holes.map((h) => h.bottom))];
  if (floats.some(({ r }) => { const at = (r.top - top0) / scale; return r.height > 0 && at < b && at + r.height / scale > t; })) ok = false;
  return { decos: ok ? decos : null, next: Math.max(next, i + 1) };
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
              if (!tr.getMeta(LAYOUT_ANSWER)) drawn = new Map();
            }
            if (tr.getMeta(pageBreakKey)) placed++;
            return old === DecorationSet.empty ? old : old.map(decoMapping(tr), tr.doc);
          },
        },
        props: {
          decorations: (state) => wrapBothKey.getState(state),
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
            let decos: Decoration[];
            try { decos = computeWrapBoth(view); } catch { return; }
            const keyOf = (ds: Decoration[]) => ds.map((d) => `${d.from}-${d.to}:${d.spec.style}`).sort().join('|');
            const key = keyOf(decos);
            if (key === keyOf(was) || (drawn.get(key) ?? 0) >= MAX_REDRAWS) return;
            drawn.set(key, (drawn.get(key) ?? 0) + 1);
            view.dispatch(view.state.tr
              .setMeta(wrapBothKey, DecorationSet.create(view.state.doc, decos))
              .setMeta(FORCE_PAGE_RECALC, true)
              .setMeta(LAYOUT_ANSWER, true)
              .setMeta('addToHistory', false));
          };
          const schedule = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(calculate);
          };
          // A box is fitted to its text after it is drawn, and a frame dragged larger has no
          // transaction yet.
          const sizes = new ResizeObserver(() => { drawn = new Map(); schedule(); });
          let watched: HTMLElement[] = [];
          const watch = () => {
            const els = candidates(view.state.doc).map(({ pos }) => view.nodeDOM(pos)).filter((e) => e instanceof HTMLElement);
            for (const e of watched) if (!els.includes(e)) sizes.unobserve(e);
            for (const e of els) if (!watched.includes(e)) sizes.observe(e);
            watched = els;
          };
          watch();
          schedule();
          view.dom.addEventListener('compositionend', schedule);
          return {
            update() {
              const now = `${forced}:${placed}`;
              if (now === seen) return;
              seen = now;
              watch();
              schedule();
            },
            destroy() {
              sizes.disconnect();
              view.dom.removeEventListener('compositionend', schedule);
              if (rafId !== null) cancelAnimationFrame(rafId);
            },
          };
        },
      }),
    ];
  },
});
