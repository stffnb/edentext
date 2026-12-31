// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, Selection } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { Mapping, StepMap } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { coordsAt, stickyCover } from './overlay';
import { drawnZoom } from '../../utils/zoom';
import { redraws } from '../yjsPlaces';

// The reader's place (extensions/CLAUDE.md): the first line shown whole
// and its height in the scroller, taken when the reader or a command scrolls. A change of
// layout (page setup, view, marks, fonts, a pass) or of the text above it puts that line
// back where it stood, so the text being read stays put as the pages flow around it.

// `pos` null: the top of the paper, while it is in view (a header growing pushes the text
// down from there, and holding a line instead would take the top of the page out of view).
type Anchor = { pos: number | null; top: number; doc: PmNode; scale: number };
type Tracker = { view: EditorView; anchor: Anchor | null; dirty: boolean; expectTop: number; due: boolean; settle: number; seen: number | null; theirs: boolean };

// The pause after a scroll before the place is taken: taking it costs 2 ms on a long
// document (docs/architecture/perf.md), once a frame while the reader scrolls.
const SETTLE_MS = 100;

const trackers = new WeakMap<EditorView, Tracker>();

// The view's own scroller; none in the page grid, whose cells keep their own places.
function scrollerOf(view: EditorView): HTMLElement | null {
  const sc = view.dom.isConnected ? view.dom.closest<HTMLElement>('.editor') : null;
  return sc && !sc.parentElement?.classList.contains('grid') ? sc : null;
}

const scaleOf = (view: EditorView) => drawnZoom(view.dom);

function record(t: Tracker): void {
  const { view } = t;
  const sc = scrollerOf(view);
  t.anchor = null;
  clearTimeout(t.settle);
  t.settle = 0;
  if (!sc) return;
  t.expectTop = sc.scrollTop;
  const box = sc.getBoundingClientRect();
  const top = box.top + stickyCover(view.dom);
  const rect = view.dom.getBoundingClientRect();
  if (rect.top >= top) {
    t.anchor = { pos: null, top: rect.top - box.top, doc: view.state.doc, scale: scaleOf(view) };
    return;
  }
  const x = (Math.max(rect.left, box.left) + Math.min(rect.right, box.right)) / 2;
  // Down from the scroller's top past a margin or a page gap to the first line shown whole.
  for (let y = top + 2; y < box.bottom; y += 16) {
    const hit = view.posAtCoords({ left: x, top: y });
    if (!hit) continue;
    const text = inText(view, hit.pos);
    const at = coordsAt(view, text, 1);
    if (at.top < top - 2) continue;
    const pos = lineStart(view, text, at.top);
    t.anchor = { pos, top: coordsAt(view, pos, 1).top - box.top, doc: view.state.doc, scale: scaleOf(view) };
    return;
  }
}

// A hit beside a cell's or list item's text (WebKit's on a column's border) moves into that
// text: a handle drawn at the cell's end would shift the coordinates there by a row.
function inText(view: EditorView, pos: number): number {
  const $pos = view.state.doc.resolve(pos);
  if (!$pos.depth || $pos.parent.inlineContent) return pos;
  const near = Selection.near($pos, $pos.nodeBefore ? -1 : 1).$head;
  return near.parent.inlineContent ? near.pos : pos;
}

// The first position on the line `pos` is drawn on: a rewrap moves a line's middle to
// another line, its start stays at the start of one.
function lineStart(view: EditorView, pos: number, lineTop: number): number {
  const $pos = view.state.doc.resolve(pos);
  if (!$pos.parent.isTextblock) return pos;
  let lo = $pos.start(), hi = pos;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (coordsAt(view, mid, 1).top >= lineTop - 1) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// Content shrinking under the scroller pulls its offset back to the end: no reader's move.
const clamped = (sc: HTMLElement, t: Tracker) =>
  sc.scrollTop < t.expectTop && sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 1;

// The scrollers whose paper stays put, by how many hold it.
const still = new WeakMap<Element, number>();

/** Keeps the paper `el` lies on where it is, whatever its text does, until the result is called:
 *  a frame dragged through the text would else have the page scroll away under the pointer. */
export function holdPaper(el: Element): () => void {
  const sc = el.closest('.editor');
  if (!sc) return () => {};
  still.set(sc, (still.get(sc) ?? 0) + 1);
  let held = true;
  return () => {
    if (held) still.set(sc, still.get(sc)! - 1);
    held = false;
  };
}

function correct(t: Tracker): void {
  t.due = false;
  if (!t.dirty) return;
  t.dirty = false;
  const { view, anchor } = t;
  const sc = scrollerOf(view);
  if (!sc || view.isDestroyed) return;
  // Scrolled since (the caret shown, a jump, a zoom), nothing to hold or the paper held: that is the new place.
  if (!anchor || still.get(sc) || anchor.doc !== view.state.doc || (sc.scrollTop !== t.expectTop && !clamped(sc, t))
    || Math.abs(scaleOf(view) - anchor.scale) > 1e-3) return record(t);
  let at;
  try { at = anchor.pos === null ? view.dom.getBoundingClientRect() : coordsAt(view, anchor.pos, 1); } catch { return record(t); }
  if (!at.top && !at.bottom) return;
  const shift = at.top - sc.getBoundingClientRect().top - anchor.top;
  if (Math.abs(shift) >= 0.5) sc.scrollTop += shift;
  t.expectTop = sc.scrollTop;
}

// How far each scroller was moved by edits and layout: to hold the reader's place, to show the
// caret, or by the text ending sooner. `seen` is its offset at the last scroll event; an own
// edit that moves no text above needs no count (it would force a layout for each letter).
const moved = new WeakMap<Element, number>();
function countMoved(t: Tracker): void {
  const sc = scrollerOf(t.view);
  if (!sc) return;
  moved.set(sc, (moved.get(sc) ?? 0) + sc.scrollTop - (t.seen ?? sc.scrollTop));
  t.seen = sc.scrollTop;
}

/** How far the reader has scrolled what `el` lies in: a drag adds it to the pointer's travel. */
export function readerScroll(el: Element): { x: number; y: number } {
  const sc = el.closest('.editor');
  return { x: sc?.scrollLeft ?? 0, y: sc ? sc.scrollTop - (moved.get(sc) ?? 0) : 0 };
}

// After the transactions of this task and the scroll a command makes to the caret.
function schedule(t: Tracker): void {
  t.dirty = true;
  if (t.due) return;
  t.due = true;
  queueMicrotask(() => { correct(t); countMoved(t); });
}

// A block replaced around the anchor (another client's edit arrives as whole blocks) keeps
// the anchor as far into it as it was, where mapping would push it to the block's end.
function mapInside(pos: number, mapping: Mapping): number {
  for (const map of mapping.maps) {
    let inside: number | null = null;
    map.forEach((from, to, start, end) => {
      if (inside === null && from < pos && pos < to) inside = start + Math.min(pos - from, end - start);
    });
    pos = inside ?? map.map(pos);
  }
  return pos;
}

// Every block replaced is a new document, unless its text stayed (the document put into columns).
function newDoc(map: StepMap, before: PmNode, after: PmNode): boolean {
  let whole = false;
  map.forEach((from, to) => { if (from === 0 && to === before.content.size) whole = true; });
  return whole && before.textContent !== after.textContent;
}

/** Holds the reader's place across a change that moves the text without a transaction (the ruler). */
export function holdScrollAnchor(view: EditorView | null | undefined): void {
  const t = view && trackers.get(view);
  if (t) schedule(t);
}

/** The first line in view and its height in the scroller; null at the top of the paper. */
export function readerPlace(view: EditorView): { pos: number; top: number } | null {
  const t = trackers.get(view);
  if (!t) return null;
  record(t);
  return t.anchor && t.anchor.pos !== null ? { pos: t.anchor.pos, top: t.anchor.top } : null;
}

/** Scrolls so that place is shown again; held there while the pages are laid out. */
export function toReaderPlace(view: EditorView, { pos, top }: { pos: number; top: number }): void {
  const t = trackers.get(view), sc = scrollerOf(view);
  if (!t || !sc) return;
  sc.scrollTop += coordsAt(view, pos, 1).top - sc.getBoundingClientRect().top - top;
  record(t);
}

export const ScrollAnchor = Extension.create({
  name: 'scrollAnchor',

  addProseMirrorPlugins() {
    const live = new Set<Tracker>();
    return [
      new Plugin({
        // Keeps the anchor on its text through every edit; one above it, or a layout
        // transaction (a pass, a forced recalc), may move that text.
        appendTransaction(trs) {
          for (const t of live) {
            for (const tr of trs) {
              t.theirs ||= redraws(tr);
              const a = t.anchor;
              if (!a || a.doc !== tr.before) continue;
              if (!tr.docChanged) { if (!tr.selectionSet) t.dirty = true; continue; }
              // A new document (every block replaced, other text) keeps none of the text being read:
              // the scroll stays and the place is taken anew, never held on what now stands there.
              if (tr.steps.some((s, i) => newDoc(s.getMap(), tr.docs[i], tr.docs[i + 1] ?? tr.doc))) { t.anchor = null; t.dirty = true; continue; }
              if (a.pos === null) { a.doc = tr.doc; continue; }
              let first = Infinity;
              tr.mapping.maps.forEach((map, i) => map.forEach((_s, _e, from) => {
                first = Math.min(first, tr.mapping.slice(i + 1).map(from, -1));
              }));
              a.pos = mapInside(a.pos, tr.mapping);
              a.doc = tr.doc;
              if (first <= a.pos) t.dirty = true;
            }
          }
          return null;
        },
        view(view) {
          const t: Tracker = { view, anchor: null, dirty: false, expectTop: 0, due: false, settle: 0, seen: null, theirs: false };
          trackers.set(view, t);
          live.add(t);
          // ProseMirror holds the scroll itself where an engine lacks overflow-anchor; this does.
          (view.dom as HTMLElement).style.overflowAnchor = 'none';
          const onScroll = (e: Event) => {
            const sc = scrollerOf(view);
            if (!sc || e.target !== sc) return;
            t.seen = sc.scrollTop;
            if (sc.scrollTop === t.expectTop || clamped(sc, t)) return;
            // A change landing before then finds the scroller moved and takes the place anew.
            clearTimeout(t.settle);
            t.settle = window.setTimeout(() => { if (!view.isDestroyed) record(t); }, SETTLE_MS);
          };
          const doc = view.dom.ownerDocument;
          doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
          const first = requestAnimationFrame(() => record(t));
          return {
            update() {
              if (t.dirty) schedule(t);
              else if (t.theirs) queueMicrotask(() => countMoved(t));
              t.theirs = false;
            },
            destroy() {
              cancelAnimationFrame(first);
              clearTimeout(t.settle);
              doc.removeEventListener('scroll', onScroll, { capture: true });
              live.delete(t);
              trackers.delete(view);
            },
          };
        },
      }),
    ];
  },
});
