// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { nodeElements } from '../nodeElements';
import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, decoMapping, hideLineSpacers, isSplitPane, isZoneSource, pageBreakKey } from './pageBreaks';

// LibreOffice's JustifyLinesWithShrinking (on for a DOCX in compatibilityMode 15): a justified
// line may take the next words by shrinking its spaces to 75%, when that deviates less than
// expanding them would (portxt.cxx, expansion weighted 1/1.7). CSS only expands, so such a
// line gets a negative word-spacing that lets it hold them; justification then fills it.
// The same pass spreads a justified line ending in a manual break, which CSS leaves ragged
// (storage/justifyBeforeBreak.ts): a positive word-spacing fills it to the width.

export const justifyShrinkKey = new PluginKey<DecorationSet>('justifyShrink');
export const wrapBothKey = new PluginKey<DecorationSet>('wrapBothSides');

/** Whether a node or one inside it passes the test, remembered per node. */
export function holding(test: (node: PmNode) => boolean): (node: PmNode) => boolean {
  const known = new WeakMap<PmNode, boolean>();
  const holds = (n: PmNode): boolean => {
    if (n.isText) return false;
    let hit = known.get(n);
    if (hit === undefined) {
      hit = test(n);
      for (let i = 0; !hit && i < n.childCount; i++) hit = holds(n.child(i));
      known.set(n, hit);
    }
    return hit;
  };
  return holds;
}
const holdsFrame = holding((n) => (n.type.name === 'textBox' || n.type.name === 'image' || n.type.name === 'frameGroup') && n.attrs.wrap !== 'inline');

/** The text drawn without these two extensions' spans while one of them measures it: a span
 *  splits words' widths and changes the hyphenation, so the result would hang on the last layout. */
let bare: { from: number; to: number } | null = null;
const spansIn = (set: DecorationSet, { from, to }: { from: number; to: number }) => set.find(from, to, (spec) => !spec.node);
export const undrawn = (set: DecorationSet | undefined): DecorationSet | undefined => (bare && set ? set.remove(spansIn(set, bare)) : set);
export function drawBare(view: EditorView, range: { from: number; to: number } | null): void {
  const split = range && [justifyShrinkKey, wrapBothKey].some((k) => spansIn(k.getState(view.state) ?? DecorationSet.empty, range).length);
  if (!split && !bare) return;
  bare = range;
  view.updateState(view.state);
}
/** As drawBare(view, null) where a transaction that draws the text again follows at once. */
const endBare = (): void => { bare = null; };

// The lines' choice, in px: `words` natural widths, `spaces[i]` what follows word i (0 after a
// hyphen a line may break at), `blanks[i]` its count of spaces, `widths[k]` what line k holds.
// Returns each line's first word and how much each of its spaces shrinks.
export interface ShrinkLine { start: number; shrink: number }
export function shrinkBreaks(words: number[], spaces: number[], blanks: number[], widths: number[], shrinking = true): ShrinkLine[] {
  const out: ShrinkLine[] = [];
  const EPS = 0.05;
  for (let a = 0; a < words.length;) {
    const avail = widths[Math.min(out.length, widths.length - 1)];
    const fill = (limit: number) => {
      let b = a + 1;
      let w = words[a];
      while (b < words.length && w + spaces[b - 1] + words[b] <= limit + EPS) { w += spaces[b - 1] + words[b]; b++; }
      return { b, w };
    };
    const nat = fill(avail);
    const line = { start: a, shrink: 0 };
    const count = (b: number) => blanks.slice(a, b - 1).reduce((x, y) => x + y, 0);
    const real = count(nat.b);
    if (shrinking && nat.b < words.length && real > 0) {
      const at = blanks.findIndex((x, i) => i >= a && x > 0);
      const s = spaces[at] / blanks[at];
      const ext = fill(avail + (real + 1) * s * 0.25);
      const n = count(ext.b);
      const over = ext.w - avail;
      if (ext.b > nat.b && over > 0) {
        const normal = s + (avail - nat.w) / real;
        const z0 = s / (s - over / n);
        const z1 = 1 + (normal - s) / 1.7 / s;
        if (z1 >= z0) { out.push({ start: a, shrink: over / n }); a = ext.b; continue; }
      }
    }
    out.push(line);
    a = nat.b;
  }
  return out;
}

let canvas: CanvasRenderingContext2D | null = null;
const spaceCache = new Map<string, number>();
export function spaceWidth(el: Element): number {
  const cs = getComputedStyle(el);
  const font = cs.font || `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  let w = spaceCache.get(font);
  canvas ??= document.createElement('canvas').getContext('2d');
  if (w == null && canvas) { canvas.font = font; w = canvas.measureText(' ').width; spaceCache.set(font, w); }
  return (w ?? 0) + (parseFloat(cs.letterSpacing) || 0);
}
/** A font that arrived, or another document's under the same name, has other widths. */
export const forgetSpaces = (): void => spaceCache.clear();

// A run of a line and the word-spacing it takes, in px: less to shrink, more to spread.
// `end` marks the spaces after a line, which take no width in Firefox (editor.css). 'whole' is
// the block itself, its automatic hyphenation off: Chromium parts a shrunk line's last word
// though it fits, and the model has no parted word in the lines after it either.
type Span = [from: number, to: number, px: number, end?: boolean | 'whole'];
type Word = { from: number; to: number; blanks: number };

// The words of a block (runs between plain spaces or after a hyphen between letters, an
// inline atom inside one), one list per stretch between manual line breaks, or null where
// the model does not hold: a tab.
function segmentsOf(node: PmNode, pos: number): Word[][] | null {
  const segs: Word[][] = [[]];
  let out = segs[0];
  let cur: Word | null = null;
  let ok = true;
  node.forEach((child, offset) => {
    const at = pos + 1 + offset;
    if (!child.isText) {
      if (child.type.name === 'tab') ok = false;
      if (child.type.name === 'hardBreak') { if (cur) out.push(cur); cur = null; segs.push(out = []); return; }
      // A picture or a text box stands beside the text, not in a word.
      if (child.type.name === 'image' || child.type.name === 'textBox' || child.type.name === 'frameGroup') { if (cur) out.push(cur); cur = null; return; }
      if (cur) cur.to = at + child.nodeSize; else cur = { from: at, to: at + child.nodeSize, blanks: 0 };
      return;
    }
    const text = child.text ?? '';
    if (text.includes('\t')) ok = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === ' ') { if (cur) { out.push(cur); cur = null; } if (out.length) out[out.length - 1].blanks++; continue; }
      if (cur) cur.to = at + i + 1; else cur = { from: at + i, to: at + i + 1, blanks: 0 };
      if (text[i] === '-' && /\p{L}/u.test(text[i - 1] ?? '') && /\p{L}/u.test(text[i + 1] ?? '')) { out.push(cur); cur = null; }
    }
  });
  if (cur) out.push(cur);
  return ok ? segs : null;
}

// A block without a manual line break: its one list of words.
function wordsOf(node: PmNode, pos: number): Word[] | null {
  const segs = segmentsOf(node, pos);
  return segs && segs.length === 1 ? segs[0] : null;
}

export function rectOf(view: EditorView, from: number, to: number): DOMRect[] {
  const a = view.domAtPos(from, 1);
  const b = view.domAtPos(to, -1);
  const r = document.createRange();
  r.setStart(a.node, a.offset);
  r.setEnd(b.node, b.offset);
  return Array.from(r.getClientRects()).filter((x) => x.width > 0 || x.height > 0);
}

// The words' natural widths and the spaces after them in px, each word's line start, and the
// line widths (the first line's less its indent), or null where a word cannot be measured.
type Measured = { lefts: number[]; rights: number[]; widths: number[]; spaces: number[]; blanks: number[]; starts: number[]; avail: number[] };
function measureWords(view: EditorView, words: Word[], el: HTMLElement, scale: number): Measured | null {
  const rects: { left: number; right: number }[] = [];
  for (const w of words) {
    const rs = rectOf(view, w.from, w.to);
    if (!rs.length) return null;
    // An inline atom brings its own box beside its text's; a word on two lines is out.
    if (rs.some((r, i) => i > 0 && r.right < rs[i - 1].left + 1 && r.top > rs[i - 1].top)) return null;
    rects.push({ left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)) });
  }
  const spaces = words.map((w) => {
    if (!w.blanks) return 0;
    const d = view.domAtPos(w.to, 1);
    const host = d.node.nodeType === 3 ? d.node.parentElement : (d.node as Element);
    return host ? spaceWidth(host) * w.blanks : 0;
  });
  const cs = getComputedStyle(el);
  // Unrounded (clientWidth is whole px): a line filled to a rounded-up width breaks.
  const box = el.getBoundingClientRect().width / scale;
  const content = box - ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight']
    .reduce((a, k) => a + (parseFloat(cs[k as 'paddingLeft']) || 0), 0);
  const indent = parseFloat(cs.textIndent) || 0;
  const starts: number[] = [0];
  for (let i = 1; i < rects.length; i++) if (rects[i].left < rects[i - 1].right - 1) starts.push(i);
  return { lefts: rects.map((r) => r.left / scale), rights: rects.map((r) => r.right / scale), widths: rects.map((r) => (r.right - r.left) / scale), spaces, blanks: words.map((w) => w.blanks), starts, avail: [content - indent, content] };
}

// Whether the browser broke the lines where the greedy model does. Its own word widths and
// spaces are off from the measured ones by up to a pixel a line (WebKit's rects and canvas
// space round apart), so a line it fills a hair past the measured width still counts.
function followsModel(m: Measured, avail: number[]): boolean {
  const starts = m.starts.join();
  return [0, -1, 1].some((d) => shrinkBreaks(m.widths, m.spaces, m.blanks, avail.map((w) => w + d), false).map((l) => l.start).join() === starts);
}

// One block's shrunk lines as spans relative to the block, or [] where the block's own
// layout does not follow the greedy model (a float beside it, a list label in the line).
function measureBlock(view: EditorView, node: PmNode, pos: number, el: HTMLElement, scale: number): Span[] {
  const words = wordsOf(node, pos);
  if (!words || words.length < 2) return [];
  const m = measureWords(view, words, el, scale);
  if (!m || !followsModel(m, m.avail)) return [];
  const lines = shrinkBreaks(m.widths, m.spaces, m.blanks, m.avail);
  const out: Span[] = [];
  lines.forEach((l, k) => {
    if (!l.shrink) return;
    const end = k + 1 < lines.length ? lines[k + 1].start - 1 : words.length - 1;
    out.push([words[l.start].from - pos, words[end].to - pos, -Math.round((l.shrink + 0.02) * 100) / 100]);
    if (k + 1 < lines.length && m.blanks[end]) {
      const to = words[end].to - pos;
      out.push([to, to + m.blanks[end], -Math.round((m.spaces[end] / m.blanks[end]) * 100) / 100, true]);
    }
  });
  if (out.length && getComputedStyle(el).hyphens === 'auto') out.unshift([0, node.nodeSize, 0, 'whole']);
  return out;
}

// The frames text runs beside, in the viewport, with their gaps.
type Float = { side: string; left: number; right: number; top: number; bottom: number };
function floatsOf(root: HTMLElement, scale: number): Float[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[style*="float: "]')).filter((e) => !e.parentElement!.closest('.textbox-content')).map((e) => {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e), px = (k: 'marginLeft' | 'marginRight' | 'marginBottom') => (parseFloat(cs[k]) || 0) * scale;
    return { side: cs.float, left: r.left - px('marginLeft'), right: r.right + px('marginRight'), top: r.top, bottom: r.bottom + px('marginBottom') };
  });
}
const beside = (floats: Float[], r: { top: number; bottom: number }): Float[] => floats.filter((f) => f.top < r.bottom - 1 && f.bottom > r.top + 1);

// The line before each manual break, spread to the full width as Word and LibreOffice do
// unless the document says not to: its spaces (a no-break one too) take the line's slack.
function measureBreakLines(view: EditorView, node: PmNode, pos: number, el: HTMLElement, scale: number, floats: Float[]): Span[] {
  const segs = segmentsOf(node, pos);
  if (!segs || segs.length < 2) return [];
  const out: Span[] = [];
  for (let s = 0; s < segs.length - 1; s++) {
    const words = segs[s];
    if (words.length < 2) continue;
    const m = measureWords(view, words, el, scale);
    if (!m) return [];
    // A later stretch starts on a line of its own, at the full width.
    const avail = s === 0 ? m.avail : [m.avail[1]];
    if (!followsModel(m, avail)) return [];
    const k = m.starts[m.starts.length - 1];
    const e = words.length - 1;
    const nbsp = node.textBetween(words[k].from - pos - 1, words[e].to - pos - 1).split('\u00a0').length - 1;
    const n = m.blanks.slice(k, e).reduce((a, b) => a + b, 0) + nbsp;
    if (!n) continue;
    // The line as drawn: the browser's own advances, which the summed word rects and canvas
    // spaces miss by up to a pixel (WebKit).
    const natural = m.rights[e] - m.lefts[k];
    // Beside a frame the line has the room up to it, or between two: read off the frames, since
    // WebKit gives a line just drawn anew where it stands without them.
    const near = beside(floats, rectOf(view, words[k].from, words[k].to)[0]), box = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const pad = (key: 'paddingLeft' | 'paddingRight') => (parseFloat(cs[key]) || 0) * scale;
    const from = box.left + pad('paddingLeft'), to = box.right - pad('paddingRight');
    const taken = Math.max(0, ...near.filter((f) => f.side === 'left').map((f) => f.right - from))
      + Math.max(0, ...near.filter((f) => f.side === 'right').map((f) => to - f.left));
    const room = avail[Math.min(m.starts.length - 1, avail.length - 1)] - taken / scale;
    const slack = room - natural;
    // Half a pixel short of the slack, so rounding never pushes the last word onto the next line.
    const px = Math.floor(((slack - 0.5) / n) * 100) / 100;
    if (px > 0) out.push([words[k].from - pos, words[e].to - pos, px]);
  }
  return out;
}

export const JustifyShrink = Extension.create({
  name: 'justifyShrink',

  addProseMirrorPlugins() {
    let rafId: number | null = null;
    let forced = 0;
    let seenForced = 0;
    // A block's spans hold while the block and its width do: pagination insets a section's
    // blocks after they were measured (mirrored or section margins), so the width is checked,
    // and the frames beside it, set to their places later too.
    type Measure = { spans: Span[]; size: string | null };
    let cache = new WeakMap<PmNode, Measure>();
    let placed = 0;
    let seenPlaced = 0;
    // A frame is set to its place after it is drawn, which no transaction tells: one more look.
    let later: ReturnType<typeof setTimeout> | undefined;
    // Which of the two the spans were measured for.
    let mode = '';
    return [
      new Plugin<DecorationSet>({
        key: justifyShrinkKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const next = tr.getMeta(justifyShrinkKey) as DecorationSet | undefined;
            if (next) return next;
            if (tr.getMeta(FORCE_PAGE_RECALC) && !tr.getMeta(LAYOUT_ANSWER)) { forced++; forgetSpaces(); }
            const gaps = tr.getMeta(wrapBothKey) as DecorationSet | undefined;
            if (tr.getMeta(pageBreakKey) || gaps) placed++;
            const mapped = old.map(decoMapping(tr), tr.doc);
            // A line has one of the two spacings: a block drawn with gaps loses these at once.
            if (!gaps || mapped === DecorationSet.empty) return mapped;
            return mapped.remove(mapped.find().filter((d) => {
              const $at = tr.doc.resolve(d.from + 1);
              return gaps.find($at.start(), $at.end()).some((g) => (g.spec as { attrs?: object }).attrs);
            }));
          },
        },
        props: {
          decorations: (state) => undrawn(justifyShrinkKey.getState(state)),
        },
        view(view) {
          if (isSplitPane(view) || isZoneSource(view)) return {};
          const calculate = () => {
            rafId = null;
            if (view.isDestroyed) return;
            // Measuring draws a block anew, which would break into the word being composed.
            if (view.composing) { clearTimeout(later); later = setTimeout(schedule, 200); return; }
            const paper = view.dom.closest('.paper');
            const on = !!paper?.hasAttribute('data-justify-shrink');
            const breaks = !!paper?.hasAttribute('data-justify-breaks');
            const live = justifyShrinkKey.getState(view.state) ?? DecorationSet.empty;
            if (`${on}${breaks}` !== mode) { cache = new WeakMap(); mode = `${on}${breaks}`; }
            if (!on && !breaks) {
              if (live !== DecorationSet.empty && live.find().length) {
                view.dispatch(view.state.tr.setMeta(justifyShrinkKey, DecorationSet.empty).setMeta(FORCE_PAGE_RECALC, true).setMeta(LAYOUT_ANSWER, true).setMeta('addToHistory', false));
              }
              return;
            }
            const dom = view.dom as HTMLElement;
            const scale = dom.offsetWidth ? dom.getBoundingClientRect().width / dom.offsetWidth : 1;
            if (!scale) return;
            const decos: Decoration[] = [];
            const framed = holdsFrame(view.state.doc);
            const floats = framed ? floatsOf(dom, scale) : [];
            const sizeOf = (el: HTMLElement) => {
              const r = el.getBoundingClientRect();
              return [r.width / scale * 100, ...beside(floats, r).flatMap((f) => [f.left - r.left, f.right - r.left, f.top - r.top, f.bottom - r.top])].map(Math.round).join();
            };
            const blocks: { node: PmNode; pos: number; hit?: Measure }[] = [];
            const own = { from: Infinity, to: 0 };
            let els = nodeElements(view);
            let restore = () => {};
            try {
              view.state.doc.descendants((node, pos) => {
                if (!node.isTextblock) return true;
                // Beside a frame with text on both sides wrapBothSides.ts sets the lines.
                const block = framed ? els.get(pos) : null;
                if (block instanceof HTMLElement && block.querySelector('[data-wrap-gap]')) return false;
                let hit = cache.get(node);
                const el = hit?.size == null ? null : els.get(pos);
                if (hit && hit.size !== (el instanceof HTMLElement ? sizeOf(el) : null)) hit = undefined;
                blocks.push({ node, pos, hit });
                if (!hit && live.find(pos + 1, pos + node.nodeSize - 1).length) {
                  own.from = Math.min(own.from, pos);
                  own.to = Math.max(own.to, pos + node.nodeSize);
                }
                return false;
              });
              if (own.to) { drawBare(view, own); els = nodeElements(view); }
              // A page break inside a block, and what it moves to its page's sides, stand
              // where the last layout had them. Only in what is measured: the page moves with them.
              const parted = blocks.flatMap((b) => {
                const el = b.hit ? null : els.get(b.pos);
                return el instanceof HTMLElement && el.querySelector('[data-page-break-spacer], .pb-shift') ? [el] : [];
              });
              if (parted.length) {
                const shown = parted.map(hideLineSpacers);
                dom.toggleAttribute('data-lines-measuring', true);
                restore = () => { shown.forEach((show) => show()); dom.removeAttribute('data-lines-measuring'); };
              }
              for (let { node, pos, hit } of blocks) {
                if (!hit) {
                  const el = els.get(pos);
                  if (!(el instanceof HTMLElement)) continue;
                  const cs = getComputedStyle(el);
                  if (cs.textAlign !== 'justify' || cs.direction === 'rtl') {
                    cache.set(node, { spans: [], size: null });
                    continue;
                  }
                  let broken = false;
                  node.forEach((c) => { if (c.type.name === 'hardBreak') broken = true; });
                  const spans = broken ? (breaks ? measureBreakLines(view, node, pos, el, scale, floats) : [])
                    : on ? measureBlock(view, node, pos, el, scale) : [];
                  hit = { spans, size: sizeOf(el) };
                  cache.set(node, hit);
                }
                for (const [f, t, px, end] of hit.spans) decos.push(end === 'whole' ? Decoration.node(pos + f, pos + t, { style: 'hyphens:manual' }, { px }) : Decoration.inline(pos + f, pos + t, end ? { 'data-line-end': '', style: `--line-space:${px}px` } : { style: `word-spacing:${px}px` }, { px }));
              }
            } catch { restore(); drawBare(view, null); return; }
            restore();
            // In the text's order: a set lists what lies on a block before what lies in one.
            const was = live.find().sort((a, b) => a.from - b.from || b.to - a.to);
            // Only what changed: building the whole set anew takes longer than all the measuring.
            const same = (a?: Decoration, b?: Decoration) => !!a && !!b && a.from === b.from && a.to === b.to && a.spec.px === b.spec.px;
            let head = 0, tail = 0;
            while (same(was[head], decos[head])) head++;
            while (tail < Math.min(was.length, decos.length) - head && same(was[was.length - 1 - tail], decos[decos.length - 1 - tail])) tail++;
            const gone = was.slice(head, was.length - tail), added = decos.slice(head, decos.length - tail);
            if (!gone.length && !added.length) { drawBare(view, null); return; }
            endBare();
            view.dispatch(view.state.tr
              .setMeta(justifyShrinkKey, live.remove(gone).add(view.state.doc, added))
              .setMeta(FORCE_PAGE_RECALC, true)
              .setMeta(LAYOUT_ANSWER, true)
              .setMeta('addToHistory', false));
          };
          const schedule = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(calculate);
          };
          const lookLater = () => {
            clearTimeout(later);
            if (holdsFrame(view.state.doc)) later = setTimeout(schedule, 200);
          };
          schedule();
          lookLater();
          return {
            update(_v, prev) {
              if (prev.doc === view.state.doc && forced === seenForced && placed === seenPlaced) return;
              if (forced !== seenForced) cache = new WeakMap();
              if (forced !== seenForced || prev.doc !== view.state.doc) lookLater();
              seenForced = forced;
              seenPlaced = placed;
              schedule();
            },
            destroy() {
              clearTimeout(later);
              if (rafId !== null) cancelAnimationFrame(rafId);
            },
          };
        },
      }),
    ];
  },
});
