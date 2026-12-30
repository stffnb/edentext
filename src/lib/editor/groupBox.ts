// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The box of a group of frames follows its members (docs/architecture/frame-groups.md,
// "The group's box"): whatever changed a member's place or size, the group takes their union.
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { frameOffsets } from './extensions/image';
import { RECORDING } from './extensions/trackChanges';
import { isUndoRedo } from './undo';
import { liftPx } from '../utils/frameAlign';
import { turnedBox, unionOf } from '../utils/frameGroups';

type Box = { x: number; y: number; w: number; h: number };
const CM = 96 / 2.54;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

// The height (px) a box with a minimum height shows, its text having outgrown that; else 0.
// `settled`: before the edit being applied, which typed text is on the page ahead of; the
// wrapper keeps the height of the last layout until the box is fitted again.
function grownTo(view: EditorView | null, pos: number, node: PMNode | null, settled = false): number {
  if (!view || node?.type.name !== 'textBox' || node.attrs.fixedHeight) return 0;
  const el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement)) return 0;
  const h = settled ? parseFloat(el.style.height) || 0 : el.querySelector<HTMLElement>('.textbox-rotor')?.offsetHeight ?? 0;
  return h > num(node.attrs.height) + 0.5 ? h : 0;
}

// The members' turned boxes, cm from the group's corner; null where one has no size yet.
function memberBoxes(group: PMNode, pos: number, grown: (pos: number, node: PMNode) => number): Box[] | null {
  const boxes: Box[] = [];
  group.forEach((m, off) => {
    const a = m.attrs, h = Math.max(num(a.height), grown(pos + 1 + off, m));
    if (typeof a.width !== 'number' || (typeof a.height !== 'number' && !h)) return;
    const y = num(a.wrapOffsetY) - (m.type.name === 'textBox' && h > num(a.height) ? liftPx(a, h) / CM : 0);
    boxes.push(turnedBox({ x: num(a.wrapOffset), y, w: a.width / CM, h: h / CM }, num(a.rotation)));
  });
  return boxes.length === group.childCount ? boxes : null;
}

const alike = (a: Box[], b: Box[]): boolean => a.length === b.length
  && a.every((p, i) => (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(p[k] - b[i][k]) < 0.02));

// What places the group once its box starts `dx`/`dy` cm further on and is `w` px wide, `at`
// being where it shows (frameOffsets). A float stays in its column, one in the line in the line.
function movedPlace(a: Record<string, unknown>, at: ReturnType<typeof frameOffsets>, dx: number, dy: number, w: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const free = a.wrap === 'through' || typeof a.anchorPage === 'number';
  if (!free && (!a.wrap || a.wrap === 'inline')) {
    if (dy && a.vAlign === 'offset' && typeof a.wrapOffsetY === 'number') out.wrapOffsetY = r3(a.wrapOffsetY + dy);
    return out;
  }
  const x = (at?.x ?? num(a.wrapOffset)) + dx;
  const y = (at?.y ?? num(a.wrapOffsetY)) + dy;
  if (free) {
    if (dx) out.wrapOffset = r3(x);
    if (dy) out.wrapOffsetY = r3(y);
    return out;
  }
  const room = at ? Math.max(0, at.room + (num(a.width) - w) / CM) : Infinity;
  if (a.wrap === 'topBottom') {
    // A centred band, or one sharing its line at an end, has no x until its place asks for one.
    const centred = typeof a.wrapOffset !== 'number' && Math.abs(x - room / 2) < 0.02;
    if (!a.wrapAlign && at && !centred && (dx || typeof a.wrapOffset !== 'number')) out.wrapOffset = r3(x);
  } else if (at) {
    const kept = Math.min(Math.max(0, x), room), flush = a.wrap === 'right' ? room : 0;
    if (typeof a.wrapOffset === 'number' ? dx || kept < x : Math.abs(kept - flush) > 0.02) out.wrapOffset = r3(kept);
  } else if (dx && typeof a.wrapOffset === 'number') out.wrapOffset = r3(Math.max(0, x));
  if (dy) out.wrapOffsetY = r3(a.wrapFromPage || a.wrapFromBody ? y : Math.max(0, y));
  return out;
}

// Gives the group at `pos` the union of `boxes` as its box, the members counted from its new
// corner. By attribute steps, so the selection and what is recorded stay; returns the new boxes.
function fitGroup(tr: Transaction, pos: number, boxes: Box[], at: ReturnType<typeof frameOffsets>): Box[] {
  const group = tr.doc.nodeAt(pos)!, a = group.attrs, all = unionOf(boxes);
  const near = (v: number) => (Math.abs(v) < 0.002 ? 0 : v);
  const dx = near(all.x), dy = near(all.y), width = r3(all.w * CM), height = r3(all.h * CM);
  const set = (p: number, attrs: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(attrs)) if (tr.doc.nodeAt(p)!.attrs[k] !== v) tr.setNodeAttribute(p, k, v);
  };
  if (dx || dy) group.forEach((m, off) => set(pos + 1 + off, { wrapOffset: r3(num(m.attrs.wrapOffset) - dx), wrapOffsetY: r3(num(m.attrs.wrapOffsetY) - dy) }));
  set(pos, {
    ...movedPlace(a, at, dx, dy, width),
    ...(Math.abs(num(a.width) - width) > 0.05 ? { width } : {}), ...(Math.abs(num(a.height) - height) > 0.05 ? { height } : {}),
  });
  return boxes.map((b) => ({ ...b, x: b.x - dx, y: b.y - dy }));
}

// The groups this client's own transactions changed something inside of, with where each was
// before. One loaded, pasted or moved as a whole was in no place before and keeps its box.
function changedGroups(trs: readonly Transaction[], old: EditorState, state: EditorState): { pos: number; was: number; back: Mapping }[] {
  const mapping = new Mapping(trs.flatMap((t) => t.mapping.maps)), back = mapping.invert();
  const found = new Map<number, { pos: number; was: number; back: Mapping }>();
  let maps = 0;
  const look = (from: number, to: number) => state.doc.nodesBetween(Math.max(0, from), Math.min(to, state.doc.content.size), (n, pos) => {
    if (n.type.name !== 'frameGroup' || found.has(pos)) return n.type.name !== 'frameGroup';
    const was = back.map(pos);
    if (from > pos && old.doc.nodeAt(was)?.type.name === 'frameGroup') found.set(pos, { pos, was, back });
    return false;
  });
  for (const t of trs) t.steps.forEach((step, i) => {
    const rest = mapping.slice(++maps);
    const at = (step as unknown as { pos?: unknown }).pos;
    // An attribute step moves nothing, so its map names no range.
    if (typeof at === 'number') look(rest.map(at, 1), rest.map(at, 1) + 1);
    t.mapping.maps[i].forEach((_a, _b, from, to) => { const start = rest.map(from, -1); look(start, Math.max(start + 1, rest.map(to, 1))); });
  });
  return [...found.values()];
}

// A growing box's height is known once its text is laid out: the groups to look at again then.
type Due = { root: Transaction; groups: { pos: number; boxes: Box[] }[] } | null;
const key = new PluginKey<Due>('groupBox');

export function groupBoxPlugin(): Plugin {
  let shown: EditorView | null = null;
  return new Plugin<Due>({
    key,
    state: {
      init: () => null,
      apply(tr, due) {
        const next = tr.getMeta(key) as Due | undefined;
        if (next !== undefined) return next;
        if (!due || !tr.getMeta('appendedTransaction')) return null;
        return { ...due, groups: due.groups.map((g) => ({ ...g, pos: tr.mapping.map(g.pos) })) };
      },
    },
    appendTransaction(trs, old, state) {
      if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta(ySyncPluginKey) || isUndoRedo(t))) return null;
      const groups = changedGroups(trs, old, state);
      if (!groups.length) return null;
      // The view still draws the document before the change, and only on the first round.
      const view = shown?.state.doc === old.doc ? shown : null;
      const tr = state.tr;
      const again: { pos: number; boxes: Box[] }[] = [];
      for (const { pos, was, back } of groups) {
        const group = state.doc.nodeAt(pos)!;
        const before = memberBoxes(old.doc.nodeAt(was)!, was, (p, n) => grownTo(view, p, n, true));
        let boxes = memberBoxes(group, pos, (p) => { const o = back.map(p); return grownTo(view, o, old.doc.nodeAt(o), true); });
        if (!before || !boxes) continue;
        if (!alike(before, boxes)) boxes = fitGroup(tr, pos, boxes, view && frameOffsets(view, was));
        if (group.content.content.some((m) => m.type.name === 'textBox' && !m.attrs.fixedHeight)) again.push({ pos, boxes });
      }
      if (!tr.docChanged && !again.length) return null;
      return tr.setMeta(RECORDING, true).setMeta(key, again.length ? { root: trs[0].getMeta('appendedTransaction') ?? trs[0], groups: again } : null);
    },
    view(view) {
      shown = view;
      return {
        update(view) {
          const due = key.getState(view.state);
          if (!due) return;
          const tr = view.state.tr;
          for (const { pos, boxes } of due.groups) {
            const group = view.state.doc.nodeAt(pos);
            const now = group?.type.name === 'frameGroup' ? memberBoxes(group, pos, (p, n) => grownTo(view, p, n)) : null;
            if (now && !alike(boxes, now)) fitGroup(tr, pos, now, frameOffsets(view, pos));
          }
          // Part of the edit it follows: one undo step with it.
          if (tr.docChanged) view.dispatch(tr.setMeta(key, null).setMeta(RECORDING, true).setMeta('appendedTransaction', due.root));
        },
        destroy() { shown = null; },
      };
    },
  });
}
