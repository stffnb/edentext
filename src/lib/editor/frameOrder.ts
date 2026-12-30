// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Which frame lies over which (docs/architecture/frames.md, "Stacking order"): a frame's rank
// `zIndex` within its layer, ties in document order.
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';

/** The highest rank with a z-index of its own in front of the text (stackZ). */
export const TOP_RANK = 19;
/** Transaction meta: the frame selected before and after it moved in the document, or a new one was put in. */
export const FRAME_PLACED = 'framePlaced';

// A picture, a text box or shape, or a group of them: what is placed as one frame.
export const isFrame = (type: string | undefined): boolean => type === 'image' || type === 'textBox' || type === 'frameGroup';
const rankOf = (n: PMNode | null): number => (typeof n?.attrs.zIndex === 'number' ? n.attrs.zIndex : 0);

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

// A frame that moves to another place in the document keeps what it lies over and under, though
// ties go by document order; a pasted, copied or new one lies over the others, as in both
// word processors.
export function frameOrderPlugin(): Plugin {
  return new Plugin({
    appendTransaction(trs, old, state) {
      if (!trs.some((t) => t.docChanged && (t.getMeta(FRAME_PLACED) || ['drop', 'paste'].includes(t.getMeta('uiEvent') as string)))) return null;
      const mapping = new Mapping(trs.flatMap((t) => t.mapping.maps));
      const tr = state.tr;
      const was = old.selection, now = state.selection;
      if (was instanceof NodeSelection && now instanceof NodeSelection && was.node.type === now.node.type
        && layerOf(was.node) && layerOf(was.node) === layerOf(now.node) && mapping.mapResult(was.from).deletedAfter) {
        const order = paintOrder(old.doc, was.from).map((p) => (p === was.from ? now.from : mapping.map(p)));
        const layer = layerOf(now.node);
        setPaintOrder(tr, order.filter((p) => layerOf(state.doc.nodeAt(p)) === layer));
      } else {
        const fresh = new Map<string, number[]>();
        mapping.maps.forEach((map, i) => map.forEach((_from, _to, start, end) => {
          const rest = mapping.slice(i + 1);
          const a = rest.map(start, -1), b = Math.min(rest.map(end, 1), state.doc.content.size);
          if (b > a) state.doc.nodesBetween(a, b, (n, pos) => {
            const layer = layerOf(n);
            if (!layer || pos < a || pos >= b) return;
            const list = fresh.get(layer) ?? fresh.set(layer, []).get(layer)!;
            if (!list.includes(pos)) list.push(pos);
          });
        }));
        for (const added of fresh.values()) {
          const order = paintOrder(state.doc, added[0]);
          setPaintOrder(tr, [...order.filter((p) => !added.includes(p)), ...order.filter((p) => added.includes(p))]);
        }
      }
      return tr.docChanged ? tr : null;
    },
  });
}
