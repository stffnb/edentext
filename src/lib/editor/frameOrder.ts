// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Which frame lies over which (docs/architecture/frames.md, "Stacking order"): a frame's rank
// `zIndex` within its layer, ties in document order.
import { Fragment, type Node as PMNode, type ResolvedPos, type Slice } from '@tiptap/pm/model';
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { FrameSelection } from './frameSelection';
import { closeGroup } from './undo';
import { memberJson, type FrameJson } from '../utils/frameGroups';
import { drawnZoom } from '../utils/zoom';
import { readVerticalMargins } from './extensions/pageBreaks';
import { bodyAlign } from '../utils/frameAlign';

/** The highest rank with a z-index of its own in front of the text (stackZ). */
export const TOP_RANK = 19;
/** Transaction meta: the frame selected before and after it moved in the document, or a new one was put in. */
export const FRAME_PLACED = 'framePlaced';

// A picture, a text box or shape, or a group of them: what is placed as one frame.
export const isFrame = (type: string | undefined): boolean => type === 'image' || type === 'textBox' || type === 'frameGroup';
const rankOf = (n: PMNode | null): number => (typeof n?.attrs.zIndex === 'number' ? n.attrs.zIndex : 0);

/** Where the frames right after `$at` end that the text wraps round at a place counted from the
 *  page or its margins (not in a cell, box or note): a paragraph further down could not reach it. */
export function placedFramesEnd($at: ResolvedPos): number {
  let end = $at.pos;
  for (let d = $at.depth; d > 0; d--) if ($at.node(d).type.spec.isolating) return end;
  if ($at.textOffset) return end;
  for (let i = $at.index(), at = end; i < $at.parent.childCount; i++) {
    const { type, attrs, nodeSize } = $at.parent.child(i), paged = typeof attrs.anchorPage === 'number';
    if (!isFrame(type.name) || !(paged || attrs.wrapFromPage || attrs.wrapFromBody)) break;
    at += nodeSize;
    if (!paged && attrs.wrap !== 'through') end = at;
  }
  return end;
}

// Blocks pasted ahead of such a frame go in behind it, as Enter leaves it where it stands.
function passPlacedFrames(view: EditorView, slice: Slice): boolean {
  const { tr, selection } = view.state, end = placedFramesEnd(selection.$from);
  if (selection.empty && slice.content.childCount > 1 && end > selection.from) view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)));
  return false;
}

// The layer a frame is stacked in, null in the line. One the text wraps round lies among those
// in front of the text, as both formats number it; behind the text pictures lie over shapes.
export function layerOf(n: PMNode | null): 'front' | 'picture' | 'shape' | null {
  if (!n || !isFrame(n.type.name)) return null;
  const { wrap, anchorPage, inFront } = n.attrs;
  if (wrap !== 'through' && typeof anchorPage !== 'number') return wrap && wrap !== 'inline' ? 'front' : null;
  return inFront === true ? 'front' : n.type.name === 'textBox' ? 'shape' : 'picture';
}

/** The frames of the layer the one at `at` lies in, lowest first; a group's members only among themselves. */
export function paintOrder(doc: PMNode, at: number): number[] {
  const layer = layerOf(doc.nodeAt(at));
  const found: { pos: number; rank: number }[] = [];
  const $at = doc.resolve(at), group = $at.parent.type.name === 'frameGroup' ? $at.start() : 0;
  if (layer) (group ? $at.parent : doc).descendants((n, pos) => {
    if (layerOf(n) === layer) found.push({ pos: group + pos, rank: rankOf(n) });
    return n.type.name !== 'frameGroup';
  });
  return found.sort((a, b) => a.rank - b.rank || a.pos - b.pos).map((f) => f.pos);
}

/** Gives the frames at `order` ranks that paint them in it: raising as few as needed, or with
 *  `anew` (and where a rank would pass the highest one) counted from 0. */
export function setPaintOrder(tr: Transaction, order: readonly number[], anew = false): void {
  let rank = 0, last = -1;
  const ranks = order.map((pos) => {
    if (pos < last) rank++;
    last = pos;
    return (rank = anew ? rank : Math.max(rank, rankOf(tr.doc.nodeAt(pos))));
  });
  if (!anew && rank > TOP_RANK) { setPaintOrder(tr, order, true); return; }
  order.forEach((pos, i) => { if (rankOf(tr.doc.nodeAt(pos)) !== ranks[i]) tr.setNodeAttribute(pos, 'zIndex', ranks[i]); });
}

// One step past the next frame in its layer, or to that layer's end, as both word processors
// move one. Shared with text boxes, which it also reaches from a caret in their text. Returns
// false where the frame is already there or in the line.
export function restackFrame(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, to: 'forward' | 'backward' | 'front' | 'back'): boolean {
  const sel = state.selection;
  const { $from } = sel;
  let from = sel instanceof NodeSelection ? sel.from : -1;
  for (let d = $from.depth; from < 0 && d > 0; d--) if ($from.node(d).type.name === 'textBox') from = $from.before(d);
  if (from < 0) return false;
  const order = paintOrder(state.doc, from);
  const i = order.indexOf(from);
  if (i < 0) return false;
  const j = to === 'forward' ? i + 1 : to === 'backward' ? i - 1 : to === 'front' ? order.length - 1 : 0;
  if (j === i || j < 0 || j >= order.length) return false;
  if (dispatch) {
    order.splice(i, 1);
    order.splice(j, 0, from);
    const tr = state.tr;
    setPaintOrder(tr, order, true);
    dispatch(tr);
  }
  return true;
}

// The frames a copy of nothing else holds, all out of the line; null for any other slice.
function onlyFrames(content: Fragment): PMNode[] | null {
  const only = content.childCount === 1 ? content.firstChild! : null;
  if (only?.type.name === 'paragraph') return onlyFrames(only.content);
  const frames = content.content.filter((n) => layerOf(n));
  return frames.length && frames.length === content.childCount ? frames : null;
}

// Copied frames as members of the group whose members `picked` are selected: placed where those
// are, wherever they were copied from. Null where one cannot be: a group, a chart in a group without.
function joinGroup(group: PMNode, picked: readonly PMNode[], copied: readonly PMNode[]): PMNode[] | null {
  const charts = group.content.content.some((m) => m.attrs.chart);
  if (copied.some((n) => n.type.name === 'frameGroup' || (n.attrs.chart && !charts))) return null;
  const least = (nodes: readonly PMNode[], k: string) => Math.min(...nodes.map((n) => Number(n.attrs[k]) || 0));
  const dx = least(picked, 'wrapOffset') - least(copied, 'wrapOffset'), dy = least(picked, 'wrapOffsetY') - least(copied, 'wrapOffsetY');
  return copied.map((n) => n.type.schema.nodeFromJSON(memberJson(n.toJSON() as FrameJson,
    (Number(n.attrs.wrapOffset) || 0) + dx, (Number(n.attrs.wrapOffsetY) || 0) + dy, picked[0].attrs.inFront === true)));
}

// Frames out of the line pasted while such a frame is selected go in behind it, and are
// selected: replacing it, a copy would seem to do nothing. Any other paste replaces it.
function pasteBeside(view: EditorView, slice: Slice): boolean {
  const { state } = view, { ranges } = state.selection, copied = onlyFrames(slice.content);
  const taken = ranges.map((g) => g.$from.nodeAfter);
  if (!copied || state.selection.empty || !ranges.every((g, i) => layerOf(taken[i]) && taken[i]!.nodeSize === g.$to.pos - g.$from.pos)) return false;
  const { $to } = ranges[ranges.length - 1];
  const takes = ($p: ResolvedPos, nodes: PMNode[]) => $p.parent.canReplace($p.index(), $p.index(), Fragment.from(nodes));
  let frames = copied, at = $to.pos;
  if ($to.parent.type.name === 'frameGroup') {
    const members = joinGroup($to.parent, taken as PMNode[], copied);
    if (members && takes($to, members)) frames = members;
    else at = $to.after();
  }
  // A box takes no box.
  if (!takes(state.doc.resolve(at), frames)) return false;
  const tr = state.tr.insert(at, frames);
  let end = at;
  const placed = frames.map((n) => (end += n.nodeSize) - n.nodeSize);
  tr.setSelection(FrameSelection.of(tr.doc, placed)!);
  closeGroup(tr);
  view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
  // Recorded, the insertion's mark replaces a box whole and the selection with it.
  const picked = FrameSelection.of(view.state.doc, placed);
  if (picked && !view.state.selection.eq(picked)) view.dispatch(view.state.tr.setSelection(picked));
  return true;
}

const PASTE_STEP_CM = 0.5;
// Pasted frames that would lie exactly on one there already stand a little below and beside
// it, all by the same distance. Side floats and bands without an x make room by themselves.
// `pageAt`: the page a position stands on, for frames counted from it whatever their paragraph.
function shiftPasted(tr: Transaction, added: readonly number[], pageAt: (pos: number) => number): void {
  const place = (pos: number) => {
    const n = tr.doc.nodeAt(pos)!, { wrap, anchorPage, wrapFromPage, wrapFromBody, wrapOffset: x, wrapOffsetY: y } = n.attrs;
    const paged = typeof anchorPage === 'number';
    if (!layerOf(n) || (wrap !== 'through' && !paged && typeof x !== 'number')) return null;
    const $at = tr.doc.resolve(pos);
    // In a cell or a box "page" is that cell or box, so there it counts from its block.
    const ofPage = (wrapFromPage || wrapFromBody) && $at.depth === 1;
    return { on: ofPage ? `on ${pageAt(pos)} ${wrap === 'through'} ${!!wrapFromPage}` : paged ? `page ${anchorPage}` : `${$at.start()} ${wrap === 'through'} ${!!wrapFromPage} ${!!wrapFromBody}`, x: Number(x ?? 0), y: Number(y ?? 0), held: !!bodyAlign(n.attrs) };
  };
  const there: NonNullable<ReturnType<typeof place>>[] = [], mine: typeof there = [];
  tr.doc.descendants((n, pos) => {
    // One cut while recording is still there, struck through.
    const p = isFrame(n.type.name) && !n.marks.some((m) => m.type.name === 'deletion') ? place(pos) : null;
    if (p) (added.includes(pos) ? mine : there).push(p);
    return n.type.name !== 'frameGroup' || added.some((a) => a > pos && a < pos + n.nodeSize);
  });
  let by = 0;
  while (mine.some((m) => there.some((t) => t.on === m.on && Math.abs(t.x - m.x - by) < 0.05 && Math.abs(t.y - m.y - (m.held ? 0 : by)) < 0.05))) by += PASTE_STEP_CM;
  if (by) for (const pos of added) {
    const p = place(pos);
    if (p) tr.setNodeAttribute(pos, 'wrapOffset', Math.round((p.x + by) * 1000) / 1000);
    // One aligned in the text area stays so.
    if (p && !p.held) tr.setNodeAttribute(pos, 'wrapOffsetY', Math.round((p.y + by) * 1000) / 1000);
  }
}

// A frame that moves to another place in the document keeps what it lies over and under, though
// ties go by document order; a pasted, copied or new one lies over the others, as in both
// word processors.
export function frameOrderPlugin(): Plugin {
  let shown: EditorView | null = null;
  return new Plugin({
    view(view) { shown = view; return { destroy() { shown = null; } }; },
    props: { handlePaste: (view, _event, slice) => pasteBeside(view, slice) || passPlacedFrames(view, slice) },
    appendTransaction(trs, old, state) {
      if (!trs.some((t) => t.docChanged && (t.getMeta(FRAME_PLACED) || ['drop', 'paste'].includes(t.getMeta('uiEvent') as string)))) return null;
      const mapping = new Mapping(trs.flatMap((t) => t.mapping.maps));
      const tr = state.tr;
      const was = old.selection, now = state.selection;
      // Recorded, a move leaves the frame struck where it was, right under the moved one.
      const stays = mapping.map(was.from), struck = (n: PMNode | null) => !!n?.marks.some((m) => m.type.name === 'deletion');
      if (was instanceof NodeSelection && now instanceof NodeSelection && was.node.type === now.node.type
        && layerOf(was.node) && layerOf(was.node) === layerOf(now.node)
        && (mapping.mapResult(was.from).deletedAfter || (!struck(was.node) && struck(state.doc.nodeAt(stays))))) {
        const order = paintOrder(old.doc, was.from).flatMap((p) => (p !== was.from ? mapping.map(p) : struck(state.doc.nodeAt(stays)) ? [stays, now.from] : now.from));
        const layer = layerOf(now.node);
        setPaintOrder(tr, order.filter((p) => layerOf(state.doc.nodeAt(p)) === layer));
      } else {
        const fresh = new Map<string, number[]>();
        mapping.maps.forEach((map, i) => map.forEach((_from, _to, start, end) => {
          const rest = mapping.slice(i + 1);
          const a = rest.map(start, -1), b = Math.min(rest.map(end, 1), state.doc.content.size);
          if (b > a) state.doc.nodesBetween(a, b, (n, pos) => {
            const layer = layerOf(n);
            if (!layer || pos < a || pos >= b) return true;
            const list = fresh.get(layer) ?? fresh.set(layer, []).get(layer)!;
            if (!list.includes(pos)) list.push(pos);
            // A group comes as one frame: its members keep their places in it.
            return n.type.name !== 'frameGroup';
          });
        }));
        for (const added of fresh.values()) {
          const order = paintOrder(state.doc, added[0]);
          setPaintOrder(tr, [...order.filter((p) => !added.includes(p)), ...order.filter((p) => added.includes(p))]);
        }
        if (trs.some((t) => t.getMeta('uiEvent') === 'paste')) {
          // The view still draws the document before the paste.
          const back = mapping.invert(), view = shown;
          shiftPasted(tr, [...fresh.values()].flat(), (pos) => {
            try {
              const dom = view!.dom as HTMLElement;
              return readVerticalMargins(dom).grid.pageAt((view!.coordsAtPos(back.map(pos)).top - dom.getBoundingClientRect().top) / drawnZoom(dom));
            } catch { return 1; }
          });
        }
      }
      return tr.docChanged ? tr : null;
    },
  });
}
