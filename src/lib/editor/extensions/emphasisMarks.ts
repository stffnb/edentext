// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { AddMarkStep, RemoveMarkStep, ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { BlockDeco } from '../blockDecorations';
import { headingStyleName, resolveStyle, type StyleSheet } from '../../styles/styleSheet';
import { styleSheet } from '../../styles/sheet.svelte';
import { blockStyleName } from './paragraphStyle';
import { SHEET_CHANGED } from './listMarker';
import { changedRanges } from '../changedRanges';
import { isEmphasis } from './textEffects';

// Emphasis marks (textEffects.ts) on the page: CSS text-emphasis grows a line by an amount of
// each engine's own (Chromium +4.5pt, WebKit +6.9pt at 12pt), so in the editor each marked run
// is an `em-run` span growing its lines, or near the viewport an `em-ch` span per marked character
// that grows its line and draws its mark (an `em-gap` per stretch between, which only grows it).

const key = new PluginKey<State>('emphasisMarks');

// No mark on a space, punctuation or a control character, as CSS draws none there.
const BARE = /^[\p{Z}\p{P}\p{C}\s]*$/u;
const graphemes = (s: string) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (g) => g.segment);

function styleEmphasis(sheet: StyleSheet, name: unknown, family: 'paragraph' | 'character'): unknown {
  if (typeof name !== 'string' || !name || (family === 'character' && !sheet.character?.[name])) return undefined;
  return resolveStyle(sheet, name, family).text.emphasis;
}

/** The styles that set emphasis marks, as a key: what the spans depend on besides the runs. */
function emphasisStyles(sheet: StyleSheet = styleSheet()): string {
  const out: string[] = [];
  for (const family of ['paragraph', 'character'] as const) {
    for (const name of Object.keys(sheet[family] ?? {})) {
      const v = styleEmphasis(sheet, name, family);
      if (v != null) out.push(`${family[0]}${String(v)}${name}`);
    }
  }
  return out.join('|');
}

// Two nested `em-run` spans per run (each its own element, `nodeName`): editor.css raises the
// outer by the growth above and lowers the inner by the growth below, telling them by nesting.
const RUN = (from: number, to: number, cls = 'em-run'): BlockDeco => ({ from, to, attrs: { nodeName: 'span', class: cls }, inline: true });
// Inline atoms that show no text of their own to mark.
const UNMARKED = new Set(['hardBreak', 'image', 'frameGroup', 'formula', 'noteRef', 'indexEntry']);

// A run's own emphasis, else its character style's, else its paragraph style's; the cascade
// in the CSS decides what is drawn, so a span here too many only costs an element. A run is
// its two `RUN`s, or with `glyphs` its `em-ch` and `em-gap` spans alone (an atom keeps `RUN`s).
function textblockDecos(node: PMNode, at: number, out: BlockDeco[], sheet: StyleSheet, glyphs: boolean): void {
  let para: unknown;
  let paraRead = false;
  node.forEach((child, offset) => {
    const atom = !child.isText && child.isInline && child.isLeaf && !UNMARKED.has(child.type.name);
    if (!atom && (!child.isText || !child.text)) return;
    let e: unknown = child.marks.find((m) => m.type.name === 'textStyle')?.attrs.emphasis;
    if (e == null) e = styleEmphasis(sheet, child.marks.find((m) => m.type.name === 'charStyle')?.attrs.name, 'character');
    if (e == null) {
      if (!paraRead) { para = styleEmphasis(sheet, blockStyleName(node), 'paragraph'); paraRead = true; }
      e = para;
    }
    if (!isEmphasis(e)) return;
    let pos = at + 1 + offset;
    // An atom's text is its node view's: `markAtoms` puts the spans into it near the viewport.
    if (!glyphs || atom) {
      const cls = atom && glyphs ? 'em-run em-atom' : 'em-run';
      out.push(RUN(pos, pos + child.nodeSize, cls), RUN(pos, pos + child.nodeSize, cls));
      return;
    }
    // Both grow the line on their own: inside an `em-run` each character would split its spans.
    let gap = -1;
    for (const g of graphemes(child.text ?? '')) {
      if (BARE.test(g)) gap = gap < 0 ? pos : gap;
      else {
        if (gap >= 0) out.push({ from: gap, to: pos, attrs: { class: 'em-gap' }, inline: true });
        gap = -1;
        out.push({ from: pos, to: pos + g.length, attrs: { class: 'em-ch' }, inline: true });
      }
      pos += g.length;
    }
    if (gap >= 0) out.push({ from: gap, to: pos, attrs: { class: 'em-gap' }, inline: true });
  });
}

function emphasisBlocks(block: PMNode, glyphs: boolean): BlockDeco[] {
  const out: BlockDeco[] = [];
  const sheet = styleSheet();
  if (block.isTextblock) textblockDecos(block, 0, out, sheet, glyphs);
  else block.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    textblockDecos(node, pos + 1, out, sheet, glyphs);
    return false;
  });
  return out;
}

type State = { set: DecorationSet; live: [number, number] };
const LIVE = 'emphasisLive';

export const EmphasisMarks = Extension.create({
  name: 'emphasisMarks',

  addProseMirrorPlugins() {
    // The runs, which lay out the lines, everywhere; the marks, a span per character, only in the
    // top-level blocks near the viewport (`live`): tens of thousands of spans were restyled at
    // every pagination pass. Cached per block node, afresh when the styles that set marks change.
    let caches = [new WeakMap<PMNode, BlockDeco[]>(), new WeakMap<PMNode, BlockDeco[]>()], styles = emphasisStyles(), atoms = false;
    const of = (block: PMNode, glyphs: boolean) => {
      const cache = caches[+glyphs];
      let own = cache.get(block);
      if (!own) cache.set(block, (own = emphasisBlocks(block, glyphs)));
      atoms ||= glyphs && own.some((d) => d.attrs.class.includes('em-atom'));
      return own;
    };
    const inLive = (pos: number, end: number, live: [number, number]) => end > live[0] && pos < live[1];
    const build = (doc: PMNode, live: [number, number]): State => {
      const decos: Decoration[] = [];
      doc.forEach((block, pos) => {
        for (const d of of(block, inLive(pos, pos + block.nodeSize, live))) decos.push(Decoration.inline(pos + d.from, pos + d.to, d.attrs));
      });
      return { set: decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty, live };
    };
    // The top-level blocks touching [from, to) drawn afresh.
    const redraw = (doc: PMNode, set: DecorationSet, from: number, to: number, live: [number, number]) => {
      doc.nodesBetween(from, Math.min(to, doc.content.size), (block, pos) => {
        const end = pos + block.nodeSize;
        set = set.remove(set.find(pos, end));
        const own = of(block, inLive(pos, end, live));
        if (own.length) set = set.add(doc, own.map((d) => Decoration.inline(pos + d.from, pos + d.to, d.attrs)));
        return false;
      });
      return set;
    };
    return [new Plugin<State>({
      key,
      state: {
        init: (_, state) => build(state.doc, [0, 0]),
        apply: (tr, old) => {
          const live: [number, number] | undefined = tr.getMeta(LIVE);
          if (tr.getMeta(SHEET_CHANGED) && emphasisStyles() !== styles) {
            styles = emphasisStyles();
            caches = [new WeakMap(), new WeakMap()];
            return build(tr.doc, live ?? old.live);
          }
          if (live) {
            const set = old.live[0] < old.live[1] ? redraw(tr.doc, old.set, old.live[0], old.live[1], live) : old.set;
            return { set: redraw(tr.doc, set, live[0], live[1], live), live };
          }
          if (!tr.docChanged) return old;
          const mapped: [number, number] = [tr.mapping.map(old.live[0], -1), tr.mapping.map(old.live[1], 1)];
          // A step that maps no positions (a block's style set in place) may change any block.
          if (!tr.steps.every((s) => s instanceof ReplaceStep || s instanceof ReplaceAroundStep || s instanceof AddMarkStep || s instanceof RemoveMarkStep)) return build(tr.doc, mapped);
          // Only the top-level blocks an edit touched are drawn again.
          let set = old.set.map(tr.mapping, tr.doc);
          for (const { from, to } of changedRanges(tr)) set = redraw(tr.doc, set, from, to, mapped);
          return { set, live: mapped };
        },
      },
      props: { decorations: (state) => key.getState(state)?.set },
      view: (view) => {
        // A screen above the viewport to two below, widened by a scroll in strides, so most
        // frames change nothing (as highlights.ts paints).
        let frame = 0;
        const place = () => {
          frame = 0;
          if (view.isDestroyed) return;
          const st = key.getState(view.state);
          if (!st || st.set === DecorationSet.empty) return;
          if (atoms) fillEmphasis(view.dom as HTMLElement, '.em-atom .em-run');
          const near = nearView(view, 1, 2);
          if (near[0] >= st.live[0] && near[1] <= st.live[1]) return;
          view.dispatch(view.state.tr.setMeta(LIVE, nearView(view, 2, 4)).setMeta('addToHistory', false));
        };
        const schedule = () => { frame ||= requestAnimationFrame(place); };
        window.addEventListener('scroll', schedule, { capture: true, passive: true });
        window.addEventListener('resize', schedule);
        schedule();
        return {
          update: schedule,
          destroy() {
            window.removeEventListener('scroll', schedule, { capture: true });
            window.removeEventListener('resize', schedule);
            cancelAnimationFrame(frame);
          },
        };
      },
    })];
  },
});

// The document span of the top-level blocks from `above` screens over the viewport to `below`
// under it, by bisecting their rects; a page-grid cell is the view's viewport.
function nearView(view: EditorView, above: number, below: number): [number, number] {
  const doc = view.state.doc;
  const starts: number[] = [];
  doc.forEach((_, offset) => starts.push(offset));
  const cell = (view.dom as HTMLElement).closest('.page-cell')?.getBoundingClientRect();
  const top = cell?.top ?? 0, h = cell?.height ?? window.innerHeight;
  const rect = (i: number) => (view.nodeDOM(starts[i]) as Element | null)?.getBoundingClientRect?.();
  const bisect = (lo: number, before: (r: DOMRect) => boolean) => {
    for (let hi = starts.length; lo < hi;) {
      const mid = (lo + hi) >> 1, r = rect(mid);
      if (!r) return -1;
      if (before(r)) lo = mid + 1; else hi = mid;
    }
    return lo;
  };
  const first = bisect(0, (r) => r.bottom < top - above * h);
  const last = first < 0 ? -1 : bisect(first, (r) => r.top <= top + below * h);
  if (last < 0) return [0, doc.content.size];
  return [starts[first] ?? doc.content.size, starts[last] ?? doc.content.size];
}

/** How far above its glyphs the line box of a text node starts for marks over it (editor.css's
 *  `em-run`), in CSS px of the element: pagination measures lines by their glyphs. The
 *  spans of one run share it, so `memo` keeps it per run element. */
export function emphasisReach(text: Node, memo?: Map<Element, number>): number {
  // A character's span is raised by the growth above in its `::before`, which its siblings share.
  const ch = text.parentElement?.closest('.em-ch, .em-gap');
  let run = ch?.parentElement ?? text.parentElement?.closest('.em-run');
  if (!ch) run = run?.parentElement?.closest('.em-run') ?? run;
  if (!run) return 0;
  const known = memo?.get(run);
  if (known !== undefined) return known;
  // The outer span is raised by the growth above, which its relative `top` takes back.
  const reach = Math.max(0, parseFloat(ch ? getComputedStyle(ch, '::before').verticalAlign : getComputedStyle(run).top) || 0);
  memo?.set(run, reach);
  return reach;
}

/** A copy of the live page (the raster PDF, a thumbnail) with the `em-ch` spans the editor draws
 *  only near the viewport put into every run of `scope`, but for the text nodes in `keep`; also the
 *  editor's own atoms near the viewport (`.em-atom`), whose node views hold their text. */
export function fillEmphasis(host: HTMLElement, scope = '.em-run .em-run', keep?: Set<Node>): void {
  const texts: Text[] = [];
  host.querySelectorAll(scope).forEach((run) => {
    const walker = document.createTreeWalker(run, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
      if (t.data && !keep?.has(t) && !t.parentElement?.closest('.em-ch, rt') && !BARE.test(t.data)) texts.push(t);
    }
  });
  for (const t of texts) t.replaceWith(glyphSpans(t.data));
}

function glyphSpans(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const g of graphemes(text)) {
    if (BARE.test(g)) { frag.append(g); continue; }
    const span = document.createElement('span');
    span.className = 'em-ch';
    span.textContent = g;
    frag.append(span);
  }
  return frag;
}

const BLOCK = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
/** The same `em-ch` spans in static HTML of the document (the vector print), read from what the
 *  marks and styles rendered: a run's own value (`--em-mark`), its character style's, its block's. */
export function wrapEmphasis(host: HTMLElement, sheet: StyleSheet = styleSheet()): void {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const marked: Text[] = [];
  const blockOf = new Map<Element, unknown>();
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    const block = t.parentElement?.closest(BLOCK);
    if (!block || !t.data || BARE.test(t.data) || t.parentElement?.closest('rt')) continue;
    let e: unknown;
    for (let el = t.parentElement; el && el !== block && e == null; el = el.parentElement) {
      const own = el.style.getPropertyValue('--em-mark').trim();
      if (own) e = own !== 'none';
    }
    if (e == null) {
      const name = t.parentElement?.closest('[data-char-style]');
      if (name && block.contains(name)) e = styleEmphasis(sheet, name.getAttribute('data-char-style'), 'character');
    }
    if (e == null) {
      if (!blockOf.has(block)) {
        const level = /^H(\d+)$/.exec(block.tagName)?.[1];
        const name = block.getAttribute('data-style') || (level ? headingStyleName(+level) : 'Standard');
        blockOf.set(block, styleEmphasis(sheet, name, 'paragraph'));
      }
      e = blockOf.get(block);
    }
    if (e === true || isEmphasis(e)) marked.push(t);
  }
  for (const t of marked) {
    const run = document.createElement('span'), inner = document.createElement('span');
    run.className = inner.className = 'em-run';
    inner.append(glyphSpans(t.data));
    run.append(inner);
    t.replaceWith(run);
  }
}
