// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Selection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { Mappable } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap';
import type * as Y from 'yjs';
import { MultiRangeSelection } from '../multiSelection';

// Block (column) selection, Alt+drag (Option+drag on a Mac) as in both word processors: the
// rectangle dragged takes, on every rendered line it crosses, the text between its two
// edges. It is a multi-range selection, so formatting acts on each slice; copy gives the
// slices line by line, Delete removes them and typing (an IME's too) replaces each with the
// text typed, and the keys after it type and Backspace on every line until the caret moves.
// A pasted column fills the slices row by row; Enter clears them and breaks the last.
export class BlockSelection extends MultiRangeSelection {
  map(doc: PmNode, mapping: Mappable): Selection {
    const s = super.map(doc, mapping);
    return s instanceof MultiRangeSelection ? new BlockSelection([...s.ranges]) : s;
  }

  eq(other: Selection): boolean {
    return other instanceof BlockSelection && super.eq(other);
  }

  // Undo and redo put a block back, not a plain multi-range selection.
  getBookmark(): SelectionBookmark {
    return new BlockBookmark(this.ranges.map((r) => [r.$from.pos, r.$to.pos]));
  }

  static from(doc: PmNode, spans: readonly (readonly [number, number])[]): Selection | null {
    const s = MultiRangeSelection.of(doc, spans);
    return s instanceof MultiRangeSelection ? new BlockSelection([...s.ranges]) : s;
  }
}

class BlockBookmark implements SelectionBookmark {
  constructor(readonly spans: [number, number][]) {}
  map(mapping: Mappable): SelectionBookmark {
    return new BlockBookmark(this.spans.map(([a, b]) => [mapping.map(a, 1), mapping.map(b, -1)]));
  }
  resolve(doc: PmNode): Selection {
    return BlockSelection.from(doc, this.spans) ?? TextSelection.near(doc.resolve(0));
  }
}

/** The slices' text, one line each, as a column copy gives it. */
export function blockText(state: EditorState): string | null {
  const sel = state.selection;
  if (!(sel instanceof BlockSelection)) return null;
  // Each slice's own content: the document's text would open a box's paragraph with a separator.
  return sel.ranges.map((r) => {
    const { content } = state.doc.slice(r.$from.pos, r.$to.pos);
    return content.textBetween(0, content.size, ' ', ' ');
  }).join('\n');
}

/** Every slice replaced by `text` (Delete: by nothing), the caret after the last one.
 *  An array gives each slice its own line, top to bottom; slices past its end are cleared. */
export function replaceBlock(state: EditorState, text: string | readonly string[]): Transaction | null {
  const sel = state.selection;
  if (!(sel instanceof BlockSelection)) return null;
  const tr = state.tr;
  const ranges = [...sel.ranges].sort((a, b) => b.$from.pos - a.$from.pos);
  ranges.forEach((r, i) => {
    const t = typeof text === 'string' ? text : text[ranges.length - 1 - i] ?? '';
    if (t) tr.insertText(t, r.$from.pos, r.$to.pos);
    else tr.delete(r.$from.pos, r.$to.pos);
  });
  const last = ranges[0];
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(last.$to.pos)));
  return tr.scrollIntoView();
}

// The carets typing goes on at once text went into a block: the last one is the selection's.
// A typed edit is keyed by the document it starts from, as recording drops it and applies
// a replay of its own from that same document; either one's mapping places the carets.
// `lead` is the caret the edit's last step ended at: the next edit starts there, as both
// undo backends join an edit to the one before only where its first step touches it.
type Carets = { at: number[]; head: number; lead: number };
const caretsKey = new PluginKey<Carets | null>('blockCarets');
const typedAt = new WeakMap<PmNode, number[]>();

function typeAt(view: EditorView, tr: Transaction, ends: number[]): boolean {
  typedAt.set(view.state.doc, ends);
  view.dispatch(tr);
  return true;
}

// Where the transaction's last step that moved text ends (a mark step moves none).
function lastEdit(tr: Transaction): number {
  for (let i = tr.steps.length - 1; i >= 0; i--) {
    let end = -1;
    tr.steps[i].getMap().forEach((_a, _b, _from, to) => { end = to; });
    if (end >= 0) return tr.mapping.slice(i + 1).map(end);
  }
  return -1;
}

function caretsAfter(tr: Transaction, carets: Carets | null, state: EditorState): Carets | null {
  const ends = typedAt.get(tr.before);
  let next: Carets | null = null;
  if (ends && tr.docChanged) {
    const at = ends.map((p) => tr.mapping.map(p, 1)).sort((a, b) => a - b);
    const last = lastEdit(tr);
    const lead = at.reduce((a, b) => (Math.abs(b - last) < Math.abs(a - last) ? b : a));
    next = { at, head: at[at.length - 1], lead };
  } else if (carets) {
    const map = (p: number) => tr.mapping.map(p, -1);
    next = { at: carets.at.map(map), head: map(carets.head), lead: map(carets.lead) };
  }
  const sel = state.selection;
  return next && next.at.length > 1 && sel.empty && sel.head === next.head ? next : null;
}

// Every caret, the lead first, then bottom to top; null where one has left its textblock.
function caretsHere(state: EditorState, from: number, to: number): number[] | null {
  const carets = caretsKey.getState(state);
  if (!carets || from !== carets.head || to !== from) return null;
  const all = [carets.lead, ...carets.at.filter((p) => p !== carets.lead).reverse()];
  return all.every((p) => state.doc.resolve(p).parent.isTextblock) ? all : null;
}

// In a shared session y-tiptap rebuilds the blocks another client changed and keeps only a
// selection's two ends, as its undo does: the slices and carets are kept as Yjs relative
// positions, taken before each remote change (and with each undo step), and put back after.
type YState = { doc: Y.Doc; type: Y.XmlFragment; binding: { mapping: Map<unknown, unknown> } };
type Kept = { spans: [Y.RelativePosition, Y.RelativePosition][]; carets: Y.RelativePosition[] | null; lead: number };
const keptKey = new PluginKey<Kept | null>('blockKept');

function ySync(state: EditorState): YState | null {
  const y = ySyncPluginKey.getState(state) as YState | undefined;
  return y?.binding && y.type && y.doc ? y : null;
}

function keep(state: EditorState): Kept | null {
  const y = ySync(state), sel = state.selection, carets = caretsKey.getState(state);
  if (!y || !(sel instanceof BlockSelection || carets)) return null;
  const rel = (p: number) => absolutePositionToRelativePosition(p, y.type, y.binding.mapping as never) as Y.RelativePosition;
  try {
    return {
      spans: sel instanceof BlockSelection ? sel.ranges.map((r) => [rel(r.$from.pos), rel(r.$to.pos)]) : [],
      carets: carets ? carets.at.map(rel) : null,
      lead: carets ? carets.at.indexOf(carets.lead) : 0,
    };
  } catch { return null; }
}

function putBack(state: EditorState, kept: Kept, tr: Transaction = state.tr): Transaction | null {
  const y = ySync(state);
  if (!y) return null;
  const abs = (r: Y.RelativePosition) => relativePositionToAbsolutePosition(y.doc, y.type, r, y.binding.mapping as never);
  if (kept.spans.length) {
    const spans = kept.spans.map(([a, b]) => [abs(a), abs(b)]).filter((s): s is [number, number] => s[0] != null && s[1] != null);
    const sel = BlockSelection.from(state.doc, spans);
    return sel instanceof BlockSelection ? tr.setSelection(sel) : null;
  }
  const at = kept.carets?.map(abs);
  if (!at || at.some((p) => p == null)) return null;
  return tr.setMeta(caretsKey, { at: at as number[], lead: kept.lead });
}

function sessionPlugin(): Plugin {
  let before: Kept | null = null;
  return new Plugin({
    key: keptKey,
    // The block a change starts from, for the undo step it opens.
    state: {
      init: (): Kept | null => null,
      apply: (tr, value, old) => (tr.docChanged ? (old.selection instanceof BlockSelection ? keep(old) : null) : value),
    },
    view(view) {
      let doc: Y.Doc | null = null, manager: Y.UndoManager | null = null;
      const remote = (t: Y.Transaction) => { if (!t.local) before = keep(view.state); };
      const added = ({ stackItem }: { stackItem: { meta: Map<unknown, unknown> } }) => {
        const kept = keptKey.getState(view.state);
        if (kept && !manager?.undoing && !manager?.redoing) stackItem.meta.set(keptKey, kept);
      };
      const popped = ({ stackItem, type }: { stackItem: { meta: Map<unknown, unknown> }; type: string }) => {
        const kept = stackItem.meta.get(keptKey) as Kept | undefined;
        const tr = type === 'undo' && kept && !view.isDestroyed ? putBack(view.state, kept) : null;
        if (tr) view.dispatch(tr);
      };
      const hook = () => {
        const y = ySync(view.state), um = (yUndoPluginKey.getState(view.state) as { undoManager?: Y.UndoManager } | undefined)?.undoManager ?? null;
        if (y?.doc !== doc) {
          doc?.off('beforeTransaction', remote);
          doc = y?.doc ?? null;
          doc?.on('beforeTransaction', remote);
        }
        if (um !== manager) {
          manager?.off('stack-item-added', added);
          manager?.off('stack-item-popped', popped);
          manager = um;
          manager?.on('stack-item-added', added);
          manager?.on('stack-item-popped', popped);
        }
      };
      hook();
      return {
        update: hook,
        destroy: () => {
          doc?.off('beforeTransaction', remote);
          manager?.off('stack-item-added', added);
          manager?.off('stack-item-popped', popped);
        },
      };
    },
    appendTransaction: (trs, _old, state) => {
      const kept = before;
      if (!kept || !trs.some((tr) => (tr.getMeta(ySyncPluginKey) as { isChangeOrigin?: boolean } | undefined)?.isChangeOrigin)) return null;
      before = null;
      return putBack(state, kept);
    },
  });
}

type Line = { top: number; bottom: number; left: number; right: number };

// The rendered lines of one textblock's DOM, from its text's client rects.
function linesOf(dom: Node): Line[] {
  const range = document.createRange();
  range.selectNodeContents(dom);
  const lines: Line[] = [];
  for (const r of Array.from(range.getClientRects())) {
    if (!r.width && !r.height) continue;
    const mid = (r.top + r.bottom) / 2;
    const line = lines.find((l) => mid >= l.top && mid <= l.bottom);
    if (line) {
      line.left = Math.min(line.left, r.left);
      line.right = Math.max(line.right, r.right);
    } else lines.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
  }
  return lines;
}

// A textblock's characters with their boxes, relative to the view's own corner, so one
// measuring serves a whole drag however far it scrolls.
type Char = { node: Text; at: number; len: number; left: number; right: number; top: number; bottom: number; rtl: boolean };
export type HitCache = WeakMap<Node, Char[]>;

function charsOf(view: EditorView, dom: Node, cache: HitCache): Char[] {
  const known = cache.get(dom);
  if (known) return known;
  const o = view.dom.getBoundingClientRect();
  const chars: Char[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);
  for (let node: Text | null; (node = walker.nextNode() as Text | null);) {
    const rtl = !!node.parentElement && getComputedStyle(node.parentElement).direction === 'rtl';
    for (let at = 0; at < node.length;) {
      const len = /[\uD800-\uDBFF]/.test(node.data[at]) && at + 1 < node.length ? 2 : 1;
      range.setStart(node, at);
      range.setEnd(node, at + len);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width || r.height) chars.push({ node, at, len, rtl, left: r.left - o.left, right: r.right - o.left, top: r.top - o.top, bottom: r.bottom - o.top });
      }
      at += len;
    }
  }
  cache.set(dom, chars);
  return chars;
}

// The place on a rendered line nearest x, from the characters' boxes: posAtCoords sees only
// what is on screen, and a line scrolled away is still part of the rectangle.
function posOnLine(view: EditorView, dom: Node, line: Line, x: number, cache: HitCache): number | null {
  const o = view.dom.getBoundingClientRect();
  const mid = (line.top + line.bottom) / 2 - o.top, cx = x - o.left;
  let best: Char | null = null, gap = Infinity;
  for (const c of charsOf(view, dom, cache)) {
    if (mid < c.top || mid > c.bottom) continue;
    const d = cx < c.left ? c.left - cx : cx > c.right ? cx - c.right : 0;
    if (d < gap) { gap = d; best = c; }
  }
  if (!best) return null;
  const after = (cx > (best.left + best.right) / 2) !== best.rtl;
  return view.posAtDOM(best.node, best.at + (after ? best.len : 0));
}

// The part of the window the view scrolls in, in client coordinates.
function scrollerOf(view: EditorView): HTMLElement {
  for (let el = view.dom.parentElement; el && el !== document.body; el = el.parentElement) {
    const s = getComputedStyle(el);
    if ((/auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight) || (/auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth)) return el;
  }
  return document.scrollingElement as HTMLElement ?? document.documentElement;
}

function visibleOf(el: HTMLElement): { left: number; top: number; right: number; bottom: number } {
  const win = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  if (el === document.scrollingElement || el === document.documentElement) return win;
  const r = el.getBoundingClientRect(), left = r.left + el.clientLeft, top = r.top + el.clientTop;
  return { left: Math.max(left, 0), top: Math.max(top, 0), right: Math.min(left + el.clientWidth, win.right), bottom: Math.min(top + el.clientHeight, win.bottom) };
}

/** The block selection of the rectangle from (x0, y0), where the drag started at document
 *  position `start`, to (x1, y1), in client coordinates; lines off screen count as well. */
export function blockSelectionAt(view: EditorView, start: number, x0: number, y0: number, x1: number, y1: number, cache: HitCache = new WeakMap()): Selection {
  const [left, right] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [top, bottom] = [Math.min(y0, y1), Math.max(y0, y1)];
  const { doc } = view.state;
  const seen = visibleOf(scrollerOf(view));
  const spans: [number, number][] = [];
  // A drag starting in a text box (an inline node in its paragraph) stays in the box's textblocks.
  const $s = doc.resolve(start);
  let depth = 0;
  for (let d = 1; d < $s.depth && !depth; d++) if ($s.node(d).isInline) depth = d;
  const base = $s.start(depth);
  $s.node(depth).descendants((node, off) => {
    const pos = base + off, dom = view.nodeDOM(pos);
    if (!dom) return false;
    // Whatever lies wholly above or below the rectangle is skipped, so a long document costs little.
    const box = dom instanceof Element ? dom.getBoundingClientRect() : null;
    if (box?.height && (box.bottom <= top || box.top >= bottom)) return false;
    if (!node.isTextblock) return true;
    const from = pos + 1, to = pos + 1 + node.content.size;
    for (const line of linesOf(dom)) {
      // A line the rectangle reaches into counts, as a drag ending on a line means it.
      if (line.bottom <= top || line.top >= bottom) continue;
      const mid = (line.top + line.bottom) / 2;
      const l = Math.max(left, line.left), r = Math.min(right, line.right);
      if (r <= l) continue;
      const at = (x: number) => {
        if (x >= seen.left && x <= seen.right && mid >= seen.top && mid <= seen.bottom) {
          const p = view.posAtCoords({ left: x, top: mid })?.pos;
          if (p != null && p >= from && p <= to) return p;
        }
        return Math.max(from, Math.min(to, posOnLine(view, dom, line, x, cache) ?? from));
      };
      const p = at(l), q = at(r);
      if (p !== q) spans.push([Math.min(p, q), Math.max(p, q)]);
    }
    return false;
  });
  spans.sort((p, q) => p[0] - q[0]);
  return (spans.length ? BlockSelection.from(doc, spans) : null) ?? TextSelection.create(doc, start);
}

// The other carets while typing goes on in every slice; the head is the browser's own.
function caretMarks(state: EditorState): DecorationSet | null {
  const carets = caretsKey.getState(state);
  if (!carets) return null;
  return DecorationSet.create(state.doc, carets.at.filter((p) => p !== carets.head).map((p) =>
    Decoration.widget(p, caretWidget, { key: 'block-caret', side: -1, marks: [], ignoreSelection: true })));
}

function caretWidget(): HTMLElement {
  const el = document.createElement('span');
  el.className = 'block-caret';
  return el;
}

// Alt (Option) let go after a press that began a block: Windows and Linux would take it for
// a lone Alt (Firefox's menu bar), so its keyup is swallowed, wherever the drag ended.
function swallowAltUp(): void {
  const off = () => {
    window.removeEventListener('keyup', up, true);
    window.removeEventListener('blur', off);
  };
  const up = (e: KeyboardEvent) => {
    if (e.key !== 'Alt') return;
    e.preventDefault();
    off();
  };
  window.addEventListener('keyup', up, true);
  window.addEventListener('blur', off);
}

// One Alt+drag: the start is kept in the view's own coordinates, so a wheel or the drag's
// own scrolling leaves it where it was; held past the scroller's edge the page scrolls on.
function dragBlock(view: EditorView, event: MouseEvent, start: number): void {
  const o = view.dom.getBoundingClientRect();
  const anchor = { x: event.clientX - o.left, y: event.clientY - o.top };
  let mx = event.clientX, my = event.clientY, frame = 0;
  const cache: HitCache = new WeakMap();
  const scroller = scrollerOf(view);
  const update = () => {
    if (view.isDestroyed) return;
    const r = view.dom.getBoundingClientRect();
    const sel = blockSelectionAt(view, start, r.left + anchor.x, r.top + anchor.y, mx, my, cache);
    if (!sel.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(sel));
  };
  const EDGE = 24;
  const speed = (d: number) => Math.sign(d) * Math.min(48, Math.ceil(Math.abs(d) / 2));
  const step = () => {
    frame = 0;
    const v = visibleOf(scroller);
    const dy = my < v.top + EDGE ? my - (v.top + EDGE) : my > v.bottom - EDGE ? my - (v.bottom - EDGE) : 0;
    const dx = mx < v.left + EDGE ? mx - (v.left + EDGE) : mx > v.right - EDGE ? mx - (v.right - EDGE) : 0;
    const before = [scroller.scrollLeft, scroller.scrollTop];
    if (dx || dy) scroller.scrollBy(speed(dx), speed(dy));
    update();
    if (scroller.scrollLeft !== before[0] || scroller.scrollTop !== before[1]) frame = requestAnimationFrame(step);
  };
  const later = () => { if (!frame) frame = requestAnimationFrame(step); };
  const move = (e: MouseEvent) => {
    mx = e.clientX;
    my = e.clientY;
    later();
  };
  // A quick drag can end before its frame: the release settles the block at once.
  const up = (e: MouseEvent) => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    window.removeEventListener('scroll', later, true);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    mx = e.clientX;
    my = e.clientY;
    update();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
  window.addEventListener('scroll', later, true);
}

// A view that cannot be edited (read only, reading along) takes no focus, so its block is
// copied and dropped from the window: copy is then enabled by cancelling `beforecopy`.
function readOnlyKeys(view: EditorView): () => void {
  const mine = (e: Event) => {
    if (view.isDestroyed || view.editable || !(view.state.selection instanceof BlockSelection)) return false;
    const t = e.target as HTMLElement | null;
    return !t?.closest?.('input, textarea, select, [contenteditable="true"]') || view.dom.contains(t);
  };
  const before = (e: Event) => { if (mine(e)) e.preventDefault(); };
  const copy = (e: Event) => { if (mine(e)) copyBlock(view, e as ClipboardEvent, false); };
  // Backspace on the page would be a browser's Back (WebKit's) and must edit nothing anyway.
  const key = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !mine(e)) return;
    if (e.key === 'Escape') endBlock(view);
    else if (e.key !== 'Backspace') return;
    e.preventDefault();
  };
  window.addEventListener('beforecopy', before, true);
  window.addEventListener('copy', copy, true);
  window.addEventListener('cut', copy, true);
  window.addEventListener('keydown', key, true);
  return () => {
    window.removeEventListener('beforecopy', before, true);
    window.removeEventListener('copy', copy, true);
    window.removeEventListener('cut', copy, true);
    window.removeEventListener('keydown', key, true);
  };
}

// Escape: the block (or the carets typing goes on at) ends at the caret, the text untouched.
function endBlock(view: EditorView): boolean {
  const sel = view.state.selection;
  if (sel instanceof BlockSelection) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, sel.ranges[sel.ranges.length - 1].$to.pos)));
    return true;
  }
  if (!caretsKey.getState(view.state)) return false;
  view.dispatch(view.state.tr.setMeta(caretsKey, 'end'));
  return true;
}

export const BlockSelect = Extension.create({
  name: 'blockSelect',
  addProseMirrorPlugins() {
    return [sessionPlugin(), new Plugin({
      key: caretsKey,
      state: {
        init: (): Carets | null => null,
        apply: (tr, carets, _old, state) => {
          const meta = tr.getMeta(caretsKey) as 'end' | { at: number[]; lead: number } | undefined;
          if (meta === 'end') return null;
          if (!meta) return caretsAfter(tr, carets, state);
          const at = [...meta.at].sort((a, b) => a - b);
          return caretsAfter(tr, { at, head: at[at.length - 1], lead: meta.at[meta.lead] ?? at[at.length - 1] }, state);
        },
      },
      view: (view) => {
        const off = readOnlyKeys(view);
        return { update: (v) => flushComposition(v), destroy: off };
      },
      // The other slices' places, kept mapped through the composition's own steps.
      appendTransaction: (trs) => {
        if (composing) for (const tr of trs) composing.at = composing.at.map((p) => tr.mapping.map(p, -1));
        return null;
      },
      props: {
        decorations: caretMarks,
        handleKeyDown(view, event) {
          if (event.isComposing) return false;
          if (event.key === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) return endBlock(view);
          if (event.key === 'Backspace' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            const { from, to } = view.state.selection;
            const all = caretsHere(view.state, from, to);
            const doc = view.state.doc;
            // One character back on every line, a surrogate pair whole; none at a line's start.
            const back = all?.map((p) => {
              const t = doc.resolve(p).nodeBefore;
              return t?.isText ? (/[\uDC00-\uDFFF]$/.test(t.text!) ? 2 : 1) : 0;
            });
            if (all && back!.every((n) => n > 0)) {
              const tr = view.state.tr;
              all.forEach((p, i) => tr.delete(tr.mapping.map(p - back![i]), tr.mapping.map(p)));
              return typeAt(view, tr.scrollIntoView(), all.map((p, i) => p - back![i]));
            }
          }
          if (!(view.state.selection instanceof BlockSelection)) return false;
          const enter = event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey;
          if (event.key !== 'Backspace' && event.key !== 'Delete' && !enter) return false;
          const tr = replaceBlock(view.state, '');
          if (tr && enter) tr.split(tr.selection.from).scrollIntoView();
          if (tr) view.dispatch(tr);
          return !!tr;
        },
        // A column pasted line by line; a single line goes into every slice, as typing does.
        handlePaste(view, event) {
          if (!(view.state.selection instanceof BlockSelection)) return false;
          const text = event.clipboardData?.getData('text/plain');
          if (!text) return false;
          const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
          const tr = replaceBlock(view.state, lines.length === 1 ? lines[0] : lines);
          if (tr) view.dispatch(tr.setMeta('uiEvent', 'paste'));
          return !!tr;
        },
        handleTextInput(view, from, to, text) {
          const sel = view.state.selection;
          if (sel instanceof BlockSelection) return typeAt(view, replaceBlock(view.state, text)!, sel.ranges.map((r) => r.$to.pos));
          // A composition's steps stay where it composes; what it commits goes to the others.
          const all = composing || view.composing ? null : caretsHere(view.state, from, to);
          if (!all) return false;
          const tr = view.state.tr;
          for (const p of all) tr.insertText(text, tr.mapping.map(p));
          return typeAt(view, tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(to))).scrollIntoView(), all);
        },
        handleDOMEvents: {
          // An IME composes in the last slice (or at the caret) once all are cleared; the
          // text it commits goes to the other places when the composition ends.
          compositionstart(view) {
            const sel = view.state.selection;
            if (!(sel instanceof BlockSelection)) {
              const all = caretsHere(view.state, sel.from, sel.to);
              if (all) composing = { at: all.filter((p) => p !== sel.head), data: null };
              return false;
            }
            const others = [...sel.ranges].sort((a, b) => a.$from.pos - b.$from.pos).slice(0, -1);
            const tr = replaceBlock(view.state, '')!;
            const at = others.map((r) => tr.mapping.map(r.$from.pos));
            const last = sel.ranges.reduce((a, b) => (b.$from.pos > a.$from.pos ? b : a));
            tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(last.$from.pos)));
            view.dispatch(tr);
            composing = { at, data: null };
            return false;
          },
          compositionend(view, event) {
            if (composing) composing.data = (event as CompositionEvent).data;
            setTimeout(() => flushComposition(view));
            return false;
          },
          mousedown(view, event) {
            if (event.button !== 0 || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
            // A picture, a box or a field keeps its own Alt/Option drag (a copy on a Mac).
            const own = (event.target as HTMLElement | null)?.closest?.('[contenteditable="false"], img');
            if (own && own !== view.dom && view.dom.contains(own)) return false;
            const start = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (!start) return false;
            event.preventDefault();
            swallowAltUp();
            view.focus();
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start.pos)));
            dragBlock(view, event, start.pos);
            return true;
          },
          copy: (view, event) => copyBlock(view, event as ClipboardEvent, false),
          cut: (view, event) => copyBlock(view, event as ClipboardEvent, true),
        },
      },
    })];
  },
});

let composing: { at: number[]; data: string | null } | null = null;
// The committed text goes to the other places, and typing goes on in all of them.
function flushComposition(view: EditorView): void {
  if (!composing || composing.data == null || view.composing) return;
  const { at, data } = composing;
  composing = null;
  if (!data) return;
  const tr = view.state.tr, head = view.state.selection.from;
  for (const p of [...at].sort((a, b) => b - a)) tr.insertText(data, p);
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(head)));
  typedAt.set(view.state.doc, [...at, head]);
  view.dispatch(tr);
}

// A column copy is plain text, a line per slice: what both word processors paste back.
function copyBlock(view: EditorView, event: ClipboardEvent, cut: boolean): boolean {
  const text = blockText(view.state);
  if (text == null || !event.clipboardData) return false;
  event.preventDefault();
  event.clipboardData.clearData();
  event.clipboardData.setData('text/plain', text);
  if (cut && view.editable) {
    const tr = replaceBlock(view.state, '');
    if (tr) view.dispatch(tr.setMeta('uiEvent', 'cut'));
  }
  return true;
}
