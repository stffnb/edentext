// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { NodeSelection, Plugin, Selection, SelectionRange, TextSelection, type EditorState, type SelectionBookmark } from '@tiptap/pm/state';
import { Fragment, Slice, type Node as PmNode } from '@tiptap/pm/model';
import type { Mappable } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { featureOn } from '../features';

// Several pictures, text boxes and shapes selected at once (Shift+click), as both word
// processors pick objects to align, distribute or move together. Each range is one frame;
// one frame left is a plain NodeSelection. The DOM selection is hidden and the frames are
// outlined by a node decoration (`frame-multi`).

export const isFrame = (n: PmNode | null | undefined): boolean =>
  n?.type.name === 'image' || n?.type.name === 'textBox' || n?.type.name === 'frameGroup';

export class FrameSelection extends Selection {
  readonly positions: number[];

  constructor(doc: PmNode, positions: number[]) {
    const ranges = positions.map((p) => new SelectionRange(doc.resolve(p), doc.resolve(p + doc.nodeAt(p)!.nodeSize)));
    super(ranges[0].$from, ranges[ranges.length - 1].$to, ranges);
    this.positions = positions;
  }

  map(doc: PmNode, mapping: Mappable): Selection {
    // An attribute change replaces a leaf frame, whose start then maps to the replacement's
    // end when taken rightwards; text typed before it needs the rightward mapping.
    const kept = this.positions.map((p) => {
      const name = this.$from.doc.nodeAt(p)?.type.name;
      for (const at of [mapping.map(p, -1), mapping.map(p, 1)]) if (doc.nodeAt(at)?.type.name === name) return at;
      return -1;
    });
    return FrameSelection.of(doc, kept) ?? TextSelection.near(doc.resolve(Math.min(mapping.map(this.from), doc.content.size)));
  }

  content(): Slice {
    return new Slice(Fragment.from(this.positions.map((p) => this.$from.doc.nodeAt(p)!)), 0, 0);
  }

  eq(other: Selection): boolean {
    return other instanceof FrameSelection && other.positions.length === this.positions.length &&
      other.positions.every((p, i) => p === this.positions[i]);
  }

  toJSON(): { type: string; positions: number[] } {
    return { type: 'frames', positions: this.positions };
  }

  static fromJSON(doc: PmNode, json: { positions: number[] }): Selection {
    return FrameSelection.of(doc, json.positions) ?? TextSelection.near(doc.resolve(0));
  }

  getBookmark(): SelectionBookmark {
    return new FrameBookmark(this.positions);
  }

  // The frames at `positions` as a selection: one is a NodeSelection, none is null.
  static of(doc: PmNode, positions: readonly number[]): Selection | null {
    const ok = [...new Set(positions)].filter((p) => p >= 0 && p < doc.content.size && isFrame(doc.nodeAt(p))).sort((a, b) => a - b);
    if (!ok.length) return null;
    return ok.length === 1 ? NodeSelection.create(doc, ok[0]) : new FrameSelection(doc, ok);
  }
}

FrameSelection.prototype.visible = false;

class FrameBookmark implements SelectionBookmark {
  constructor(readonly positions: number[]) {}
  map(mapping: Mappable): SelectionBookmark {
    return new FrameBookmark(this.positions.map((p) => mapping.map(p, -1)));
  }
  resolve(doc: PmNode): Selection {
    return FrameSelection.of(doc, this.positions) ?? TextSelection.near(doc.resolve(0));
  }
}

try { Selection.jsonID('frames', FrameSelection); } catch { /* registered by an earlier copy */ }

// The frames the selection holds: one selected frame or a multi-selection.
export function selectedFrames(state: EditorState): number[] {
  const sel = state.selection;
  if (sel instanceof FrameSelection) return sel.positions;
  return sel instanceof NodeSelection && isFrame(sel.node) ? [sel.from] : [];
}

// Shift+click on a frame while frames are selected adds it, or takes it out again.
// Returns false (the click selects as usual) when no frame is selected yet.
export function shiftPickFrame(view: EditorView, pos: number, e: MouseEvent): boolean {
  if (!e.shiftKey || !view.editable || !featureOn('multiFrame')) return false;
  const have = selectedFrames(view.state);
  if (!have.length) return false;
  e.preventDefault();
  e.stopPropagation();
  const next = have.includes(pos) ? have.filter((p) => p !== pos) : [...have, pos];
  view.dispatch(view.state.tr.setSelection(FrameSelection.of(view.state.doc, next) ?? TextSelection.near(view.state.doc.resolve(pos))));
  if (!view.hasFocus()) view.focus();
  return true;
}

// A press on a member of a group that is not selected, nor one of its members, picks the
// group (a first click), and the group's own view takes the event (`isGroupEvent`).
const groupEvents = new WeakSet<Event>();
export const isGroupEvent = (e: Event): boolean => groupEvents.has(e);
export function deferToGroup(view: EditorView, pos: number, e: MouseEvent): boolean {
  const $pos = view.state.doc.resolve(pos);
  if ($pos.parent.type.name !== 'frameGroup') return false;
  const start = $pos.before(), end = $pos.after(), sel = view.state.selection;
  if ((sel instanceof NodeSelection && sel.from === start) || (sel.from > start && sel.to < end)) return false;
  groupEvents.add(e);
  return true;
}

export const frameSelectionPlugin = (): Plugin => new Plugin({
  props: {
    decorations(state) {
      const sel = state.selection;
      if (!(sel instanceof FrameSelection)) return null;
      return DecorationSet.create(state.doc, sel.ranges.map((r) => Decoration.node(r.$from.pos, r.$to.pos, { class: 'frame-multi' })));
    },
  },
});

export type Box = { left: number; top: number; width: number; height: number };
export type FrameAlign = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type FrameSpread = 'horizontal' | 'vertical';
export const FRAME_ALIGNS: FrameAlign[] = ['left', 'center', 'right', 'top', 'middle', 'bottom'];
export const FRAME_SPREADS: FrameSpread[] = ['horizontal', 'vertical'];

// How far each box moves to line up with the others (aligned to the edge or middle of
// their common bounds), or to stand at equal gaps between the outermost two, which stay.
export function arrangeMoves(boxes: readonly Box[], how: FrameAlign | FrameSpread): { dx: number; dy: number }[] {
  const moves = boxes.map(() => ({ dx: 0, dy: 0 }));
  if (boxes.length < 2) return moves;
  const across = how === 'left' || how === 'center' || how === 'right' || how === 'horizontal';
  const start = (b: Box) => (across ? b.left : b.top);
  const size = (b: Box) => (across ? b.width : b.height);
  const set = (i: number, d: number) => { if (across) moves[i].dx = d; else moves[i].dy = d; };
  const lo = Math.min(...boxes.map(start));
  const hi = Math.max(...boxes.map((b) => start(b) + size(b)));
  if (how === 'horizontal' || how === 'vertical') {
    if (boxes.length < 3) return moves;
    const order = boxes.map((b, i) => i).sort((a, b) => start(boxes[a]) + size(boxes[a]) / 2 - start(boxes[b]) - size(boxes[b]) / 2);
    const first = boxes[order[0]], last = boxes[order[order.length - 1]];
    const span = start(last) + size(last) - start(first);
    const gap = (span - order.reduce((s, i) => s + size(boxes[i]), 0)) / (order.length - 1);
    let at = start(first) + size(first) + gap;
    for (const i of order.slice(1, -1)) { set(i, at - start(boxes[i])); at += size(boxes[i]) + gap; }
    return moves;
  }
  boxes.forEach((b, i) => {
    const target = how === 'left' || how === 'top' ? lo : how === 'right' || how === 'bottom' ? hi - size(b) : (lo + hi) / 2 - size(b) / 2;
    set(i, target - start(b));
  });
  return moves;
}
