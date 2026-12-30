// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node } from '@tiptap/core';
import { REBUILDING } from './trackChanges';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { Image, ImageView, frameOffsets } from './image';
import { FrameSelection, selectedFrames } from '../frameSelection';
import { layerOf, paintOrder, setPaintOrder } from '../frameOrder';
import { groupBoxPlugin } from '../groupBox';
import { closeGroup } from '../undo';
import { CLEAR_PICTURE, dissolveGroup, groupJson, memberJson, turnedBox, unionOf, type FrameJson } from '../../utils/frameGroups';

// A group of pictures and boxes placed as one frame (docs/architecture/frame-groups.md): the
// group carries a picture's placement attrs for the union of its members, each member runs
// through at its offsets from the group's corner. Its view is the picture's (ImageView).

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    frameGroup: {
      groupFrames: () => ReturnType;
      ungroupFrames: () => ReturnType;
    };
  }
}

const isFree = (n: PMNode) => n.attrs.wrap === 'through' || (typeof n.attrs.anchorPage === 'number' && n.attrs.anchorPage > 0);

const inGroup = (state: EditorState, pos: number) => state.doc.nodeAt(pos)!.type.name === 'frameGroup' || state.doc.resolve(pos).parent.type.name === 'frameGroup';

/** Why the selected frames cannot be one group: a chart (one in a group a file brought stays
 *  there), a group or a member of one, or a frame in the line or wrapped by the text. */
export function groupRefusal(state: EditorState): 'chart' | 'group' | 'wrap' | null {
  const frames = selectedFrames(state);
  if (frames.some((pos) => !!state.doc.nodeAt(pos)!.attrs.chart)) return 'chart';
  if (frames.length < 2) return null;
  return frames.some((pos) => inGroup(state, pos)) ? 'group' : frames.some((pos) => !isFree(state.doc.nodeAt(pos)!)) ? 'wrap' : null;
}

// The selected frames a group can be made of: two or more pictures or boxes out of the text.
function groupable(state: EditorState): number[] | null {
  const frames = selectedFrames(state);
  return frames.length < 2 || groupRefusal(state) ? null : frames;
}

// The group the selection is on or inside.
export function groupAt(state: EditorState): number | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.node.type.name === 'frameGroup') return sel.from;
  const $from = sel.$from;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'frameGroup') return $from.before(d);
  if (sel instanceof NodeSelection && $from.parent.type.name === 'frameGroup') return $from.before();
  return null;
}

// The selected free frames as one group where the first of them was anchored. Their boxes
// are read off the page, so each keeps its place, whatever it was placed from.
// Run first in a chain, on the view's document: `tr` gets the change, none only asks.
export function groupFrames(view: EditorView, tr: Transaction | null): boolean {
  const state = view.state;
  const frames = groupable(state);
  if (!frames || !view.editable) return false;
  if (!tr) return true;
  const boxes = frames.map((pos) => view.nodeDOM(pos));
  if (!boxes.every((el) => el instanceof HTMLElement)) return false;
  const rects = (boxes as HTMLElement[]).map((el) => ({ el, r: el.getBoundingClientRect() }));
  const zoom = rects[0].r.width / rects[0].el.offsetWidth || 1;
  const cm = (px: number) => (px / zoom) * 2.54 / 96;
  const cmBoxes = rects.map(({ r }) => ({ x: cm(r.left), y: cm(r.top), w: cm(r.width), h: cm(r.height) }));
  const all = unionOf(cmBoxes.map((b, i) => turnedBox(b, Number(state.doc.nodeAt(frames[i])!.attrs.rotation) || 0)));
  const first = state.doc.nodeAt(frames[0])!, at = frameOffsets(view, frames[0]);
  if (!at) return false;
  const fa = first.attrs;
  const px = (c: number) => Math.round((c * 96 / 2.54) * 1000) / 1000;
  const place: Record<string, unknown> = {
    wrap: 'through', inFront: layerOf(first) === 'front', zIndex: fa.zIndex ?? 0,
    wrapOffset: Math.round((at.x + all.x - cmBoxes[0].x) * 1000) / 1000,
    wrapOffsetY: Math.round((at.y + all.y - cmBoxes[0].y) * 1000) / 1000,
    wrapFromPage: fa.wrapFromPage === true, wrapFromBody: fa.wrapFromBody === true,
    ...(typeof fa.anchorPage === 'number' && fa.anchorPage > 0 ? { anchorPage: fa.anchorPage } : {}),
    width: px(all.w), height: px(all.h),
  };
  const members = frames.map((pos, i) => {
    const node = state.doc.nodeAt(pos)!;
    return memberJson(node.toJSON() as FrameJson, cmBoxes[i].x - all.x, cmBoxes[i].y - all.y, node.attrs.inFront === true);
  });
  const group = state.schema.nodeFromJSON(groupJson(place, members));
  for (const pos of [...frames].reverse()) tr.delete(pos, pos + state.doc.nodeAt(pos)!.nodeSize);
  const where = tr.mapping.map(frames[0], -1);
  tr.insert(where, group);
  // It lies where its topmost member did, as both word processors place a new group.
  const order = paintOrder(state.doc, frames[0]), top = order.filter((p) => frames.includes(p)).pop();
  const layer = layerOf(group);
  setPaintOrder(tr, order.filter((p) => p === top || !frames.includes(p)).map((p) => (p === top ? where : tr.mapping.map(p)))
    .filter((p) => layerOf(tr.doc.nodeAt(p)) === layer));
  // The frames regrouped, not removed and added: no change to record (each keeps its own).
  tr.setSelection(NodeSelection.create(tr.doc, where)).scrollIntoView().setMeta(REBUILDING, true);
  closeGroup(tr);
  return true;
}

// The selected group's members as frames of their own, nothing moving on the page, all of
// them selected.
export function ungroupFrames(view: EditorView, tr: Transaction | null): boolean {
  const state = view.state;
  const pos = groupAt(state);
  if (pos == null || !view.editable) return false;
  if (!tr) return true;
  const node = state.doc.nodeAt(pos)!;
  const json = node.toJSON() as FrameJson;
  // A group out of the text without an x shows one, which its members take on.
  const at = frameOffsets(view, pos);
  if (at && isFree(node)) json.attrs = { ...json.attrs, wrapOffset: at.x, wrapOffsetY: at.y };
  const nodes = dissolveGroup(json).map((n) => state.schema.nodeFromJSON(n));
  tr.replaceWith(pos, pos + node.nodeSize, nodes);
  // The members are selected, not a clear picture keeping the group's box.
  const positions: number[] = [];
  let p = pos;
  for (const n of nodes) { if (n.attrs.src !== CLEAR_PICTURE) positions.push(p); p += n.nodeSize; }
  const sel = FrameSelection.of(tr.doc, positions);
  if (sel) tr.setSelection(sel);
  tr.scrollIntoView().setMeta(REBUILDING, true);
  closeGroup(tr);
  return true;
}

export const FrameGroup = Node.create({
  name: 'frameGroup',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  content: '(image|textBox)+',

  addAttributes() {
    return (Image.config.addAttributes as () => Record<string, unknown>).call(this);
  },

  parseHTML() {
    return [{ tag: 'span.frame-group' }];
  },

  renderHTML(props) {
    const [, attrs] = (Image.config.renderHTML as (p: typeof props) => [string, Record<string, unknown>]).call(this, props);
    const { src: _src, ...rest } = attrs;
    return ['span', { ...rest, class: 'frame-group' }, 0];
  },

  addCommands() {
    return {
      groupFrames: () => ({ view, tr, dispatch }) => groupFrames(view, dispatch ? tr : null),
      ungroupFrames: () => ({ view, tr, dispatch }) => ungroupFrames(view, dispatch ? tr : null),
    };
  },

  addProseMirrorPlugins() {
    return [groupBoxPlugin()];
  },

  addNodeView() {
    return ({ node, editor, getPos, view }) => new ImageView(node as PMNode, editor, getPos as () => number, view);
  },
});
