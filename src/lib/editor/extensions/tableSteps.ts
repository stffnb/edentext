// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { CellSelection, nextCell, TableMap } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import { floats } from './listMarker';

// Up and Down over a table's edges and from cell to cell keep the caret's column. The
// browsers go to the next text in document order instead, which is a row's first cell, or
// stop before a frame at a paragraph's start. See docs/architecture/table-editing.md.

type Dir = -1 | 1;
interface Target { node: PMNode; pos: number; table: boolean }

// The column a run of Up/Down began in, held over short and empty lines; `stepping` while
// the selection change a key causes is still to come. Once a step was made here (`own`) the
// browser's own goal is lost, so the run's further steps from block to block are too.
const goals = new WeakMap<EditorView, { x: number; stepping: boolean; own: boolean }>();

const isTable = (node: PMNode) => node.type.spec.tableRole === 'table';
const isCell = (node: PMNode) => /cell$/.test(node.type.spec.tableRole ?? '');
// Gecko steps past frames itself and keeps its column.
const gecko = typeof CSS !== 'undefined' && CSS.supports('-moz-appearance: none');
const holdsFloat = (node: PMNode) => !gecko && node.isTextblock && node.children.some((n) => floats(n.type.name, n.attrs));
const boxOf = (view: EditorView, pos: number) => {
  const dom = view.nodeDOM(pos);
  return dom instanceof HTMLElement && dom.getClientRects().length ? dom : null;
};

// The textblock a step into `node` reaches: in a table the cell at `x` of the row met first.
function enter(view: EditorView, node: PMNode, pos: number, dir: Dir, x: number): Target | null {
  if (isTable(node)) {
    const hit = enterRow(view, node, pos, dir > 0 ? 0 : node.childCount - 1, dir, x);
    return hit && { ...hit, table: true };
  }
  if (node.isTextblock) return boxOf(view, pos) && { node, pos, table: false };
  if (node.isAtom || !node.childCount || node.type.spec.isolating && !isCell(node)) return null;
  const child = dir > 0 ? node.firstChild! : node.lastChild!;
  return enter(view, child, dir > 0 ? pos + 1 : pos + node.nodeSize - 1 - child.nodeSize, dir, x);
}

// A row a view hides (a deleted one in the final view) has no boxes and is passed.
function enterRow(view: EditorView, table: PMNode, tablePos: number, row: number, dir: Dir, x: number): Target | null {
  const map = TableMap.get(table);
  for (let r = row; r >= 0 && r < map.height; r += dir) {
    let best: { at: number; off: number } | null = null;
    for (const at of new Set(map.map.slice(r * map.width, (r + 1) * map.width))) {
      const box = boxOf(view, tablePos + 1 + at)?.getBoundingClientRect();
      if (!box) continue;
      const off = Math.max(box.left - x, x - box.right, 0);
      if (!best || off < best.off) best = { at, off };
    }
    if (best) return enter(view, table.nodeAt(best.at)!, tablePos + 1 + best.at, dir, x);
  }
  return null;
}

// What lies past the caret's block: null where no table or paragraph with a frame out of the
// line is entered or left, unless `any`.
function targetPast(view: EditorView, dir: Dir, x: number, any: boolean): Target | null {
  const { $head } = view.state.selection;
  let left = holdsFloat($head.parent);
  for (let d = $head.depth - 1; d >= 0; d--) {
    const node = $head.node(d);
    const i = $head.index(d) + dir;
    if (i >= 0 && i < node.childCount) {
      const next = node.child(i);
      const hit = enter(view, next, dir > 0 ? $head.after(d + 1) : $head.before(d + 1) - next.nodeSize, dir, x);
      return hit && (any || left || hit.table || holdsFloat(hit.node)) ? hit : null;
    }
    if (isCell(node)) {
      const table = $head.node(d - 2), tablePos = $head.before(d - 2);
      const rect = TableMap.get(table).findCell($head.before(d) - tablePos - 1);
      const hit = enterRow(view, table, tablePos, dir > 0 ? rect.bottom : rect.top - 1, dir, x);
      if (hit) return hit;
      left = true;
      d -= 2;
    } else if (node.type.spec.isolating) return null;
  }
  return null;
}

const turned = (view: EditorView, pos: number) => getComputedStyle(boxOf(view, pos)!).writingMode !== 'horizontal-tb';

// Where the caret is drawn at a place beside text or an object in the line, else null: a frame
// out of the line stands elsewhere, a mark drawing nothing has no box.
function beside(view: EditorView, at: number): { left: number; top: number; bottom: number; object: boolean } | null {
  const $at = view.state.doc.resolve(at), { nodeBefore, nodeAfter } = $at;
  if (nodeAfter?.isText || nodeBefore?.isText) return { ...view.coordsAtPos(at, nodeAfter?.isText ? 1 : -1), object: false };
  for (const node of [nodeAfter, nodeBefore]) {
    if (!node?.isInline || node.type.name === 'hardBreak' || floats(node.type.name, node.attrs)) continue;
    const box = boxOf(view, node === nodeAfter ? at : at - node.nodeSize)?.getBoundingClientRect();
    if (!box?.width) continue;
    const rtl = getComputedStyle(boxOf(view, $at.before())!).direction === 'rtl';
    return { left: (node === nodeAfter) === rtl ? box.right : box.left, top: box.top, bottom: box.bottom, object: true };
  }
  return null;
}
// 0 where nothing is laid out.
const caretLeft = (view: EditorView, at: number) =>
  (boxOf(view, view.state.doc.resolve(at).before()) ? (beside(view, at) ?? view.coordsAtPos(at)).left : 0);

// The places on the block's first line (going up: its last).
function lineFacing(view: EditorView, { node, pos }: Target, dir: Dir): { at: number; left: number }[] {
  const start = pos + 1, end = start + node.content.size;
  if (turned(view, pos)) return [];
  const spots: number[] = [];
  const add = (at: number) => { spots.push(at); };
  node.forEach((child, offset) => {
    if (!child.isText) add(start + offset);
    else for (const { index } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(child.text!)) add(start + offset + index);
  });
  add(end);
  if (dir < 0) spots.reverse();
  const found: { at: number; left: number }[] = [];
  let line = null as { top: number; bottom: number } | null;
  for (const at of spots) {
    const { nodeBefore, nodeAfter } = view.state.doc.resolve(at);
    const stop = (dir > 0 ? nodeAfter : nodeBefore)?.type.name === 'hardBreak';
    const box = beside(view, at) ?? (stop ? { ...view.coordsAtPos(at, 1), object: false } : null);
    if (!box) continue;
    // A picture in the line is taller than the line's text and shares only its foot with it.
    const mid = (box.top + box.bottom) / 2;
    if (line && (box.object ? box.bottom <= line.top || box.top >= line.bottom : mid < line.top || mid > line.bottom)) break;
    line = { top: Math.min(line?.top ?? box.top, box.top), bottom: Math.max(line?.bottom ?? box.bottom, box.bottom) };
    found.push({ at, left: box.left });
    if (stop) break;
  }
  return found;
}

// The place nearest to `x` on the line facing the step.
function placeInLine(view: EditorView, target: Target, dir: Dir, x: number): number {
  let best = { at: dir > 0 ? target.pos + 1 : target.pos + 1 + target.node.content.size, off: Infinity };
  for (const { at, left } of lineFacing(view, target, dir)) {
    const off = Math.abs(left - x);
    if (off < best.off) best = { at, off };
  }
  return best.at;
}

// Whether the head is on its block's outermost line. An object taller than the text, in the
// line or out of it, is no line of its own, as endOfTextblock has it, which also asks a
// selection's outer ends. Turned text has no lines to step over: browsers go sideways there.
export function atEdge(view: EditorView, dir: Dir): boolean {
  const { $head, $from, $to } = view.state.selection;
  const pos = $head.before();
  if (boxOf(view, pos)) {
    if (turned(view, pos)) return true;
    if ($head.pos !== (dir < 0 ? $from : $to).pos || $head.parent.children.some((n) => !n.isText && n.type.name !== 'hardBreak')) {
      const line = lineFacing(view, { node: $head.parent, pos, table: false }, dir < 0 ? 1 : -1);
      return !line.length || (dir < 0 ? $head.pos <= line.at(-1)!.at : $head.pos >= line.at(-1)!.at);
    }
  }
  return view.endOfTextblock(dir < 0 ? 'up' : 'down');
}

/** Up or Down where it enters, leaves or moves within a table, or a paragraph with a frame
 *  out of the line; false leaves the key alone. */
export function tableStep(view: EditorView, dir: Dir): boolean {
  const { state } = view;
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty || !sel.$head.parent.isTextblock || !atEdge(view, dir)) return false;
  const goal = goals.get(view);
  const x = goal?.x ?? caretLeft(view, sel.head);
  const target = targetPast(view, dir, x, !!goal?.own);
  if (!target) return false;
  if (goal) goal.own = true;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, placeInLine(view, target, dir, x))).scrollIntoView());
  return true;
}

/** Where a selection reaching the textblock around `at` by a step ends: the run's column. */
export function columnIn(view: EditorView, at: number, dir: Dir): number {
  const $at = view.state.doc.resolve(at), goal = goals.get(view);
  if (!boxOf(view, $at.before())) return at;
  if (goal) goal.own = true;
  return placeInLine(view, { node: $at.parent, pos: $at.before(), table: false }, dir, goal?.x ?? caretLeft(view, view.state.selection.head));
}

/** Shift+Up or Down past a frame out of the line, within the body or one cell; false leaves
 *  the key alone. Tables are `extendPast`'s (tableJoin.ts); selected cells stay at its edge. */
export function extendStep(view: EditorView, dir: Dir): boolean {
  const { selection: sel, doc, tr } = view.state;
  if (sel instanceof CellSelection) return !nextCell(sel.$headCell, 'vert', dir);
  if (!(sel instanceof TextSelection) || !sel.$head.parent.isTextblock || !atEdge(view, dir)) return false;
  const goal = goals.get(view);
  const target = targetPast(view, dir, goal?.x ?? caretLeft(view, sel.head), !!goal?.own);
  const cellAt = ($pos: ResolvedPos) => { for (let d = $pos.depth; d > 0; d--) if (isCell($pos.node(d))) return $pos.before(d); return -1; };
  if (!target || target.table || cellAt(doc.resolve(target.pos + 1)) !== cellAt(sel.$head)) return false;
  view.dispatch(tr.setSelection(TextSelection.create(doc, sel.anchor, columnIn(view, target.pos + 1, dir))).scrollIntoView());
  return true;
}

/** Keeps the column of a run of Up/Down presses; any other key, click or change ends it. */
export const columnGoalPlugin = () => new Plugin({
  props: {
    handleDOMEvents: {
      keydown: (view, event) => {
        const { selection } = view.state;
        const step = (event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.altKey && !event.ctrlKey && !event.metaKey;
        if (!step || !(selection instanceof TextSelection) || !event.shiftKey && !selection.empty) goals.delete(view);
        else {
          const goal = goals.get(view);
          goals.set(view, { x: goal?.x ?? caretLeft(view, selection.head), stepping: true, own: !!goal?.own });
        }
        return false;
      },
      mousedown: (view) => { goals.delete(view); return false; },
      focus: (view) => { goals.delete(view); return false; },
    },
  },
  view: () => ({
    update: (view, prev) => {
      const goal = goals.get(view);
      if (!goal || prev.doc === view.state.doc && prev.selection.eq(view.state.selection)) return;
      if (goal.stepping && prev.doc === view.state.doc) goal.stepping = false;
      else goals.delete(view);
    },
  }),
});
