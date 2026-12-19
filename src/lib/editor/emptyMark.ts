// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Mark, type MarkType, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model';
import type { EditorState, Selection, Transaction } from '@tiptap/pm/state';
import { emptyMarkRun, MARK_FONT_KEYS, type MarkJson } from '../utils/markRun';

// The paragraph mark of a block without text is all the block holds, so formatting set
// there stays on the block as both word processors keep it: the font pair and size as the
// block's font attrs (its strut), every other mark in `markRun`. A caret entering such a
// block takes the mark as its stored marks, so typing and the ribbon show it.

const MARKED = new Set(['paragraph', 'heading']);

export const isEmptyMarkBlock = (node: PMNode): boolean => MARKED.has(node.type.name) && node.isTextblock && node.content.size === 0;

const marksOf = (node: PMNode, run: readonly MarkJson[] | null): Mark[] => {
  const out: Mark[] = [];
  for (const m of run ?? []) {
    try { out.push(Mark.fromJSON(node.type.schema, m)); } catch { /* a mark this schema lacks */ }
  }
  return Mark.setFrom(out) as Mark[];
};

/** What a caret in the empty block types with: its mark beyond the font attrs. */
export function caretMarksOf(node: PMNode): readonly Mark[] {
  return marksOf(node, emptyMarkRun(node.attrs.markRun as MarkJson[] | null));
}

/** The empty block's paragraph mark as marks, its font attrs in the textStyle. */
export function emptyMarkOf(node: PMNode): readonly Mark[] {
  let marks: readonly Mark[] = caretMarksOf(node);
  const ts = node.type.schema.marks.textStyle as MarkType | undefined;
  const font = Object.fromEntries(MARK_FONT_KEYS.filter((k) => node.attrs[k]).map((k) => [k, node.attrs[k]]));
  if (ts && Object.keys(font).length) marks = ts.create({ ...ts.isInSet(marks)?.attrs, ...font }).addToSet(marks);
  return marks;
}

// The block's attrs once its mark is `marks`; null where nothing changes.
function attrsWith(node: PMNode, marks: readonly Mark[]): Record<string, unknown> | null {
  const ts = marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
  const next: Record<string, unknown> = { ...node.attrs, markRun: emptyMarkRun(marks.map((m) => m.toJSON() as MarkJson)) };
  for (const k of MARK_FONT_KEYS) next[k] = typeof ts[k] === 'string' && ts[k] ? ts[k] : null;
  const same = [...MARK_FONT_KEYS, 'markRun'].every((k) => JSON.stringify(next[k] ?? null) === JSON.stringify(node.attrs[k] ?? null));
  return same ? null : next;
}

/** Sets the empty block at `pos` to carry `marks` as its paragraph mark. */
export function setEmptyMark(tr: Transaction, pos: number, marks: readonly Mark[]): boolean {
  const node = tr.doc.nodeAt(pos);
  if (!node || !isEmptyMarkBlock(node)) return false;
  const attrs = attrsWith(node, marks);
  if (attrs) tr.setNodeMarkup(pos, undefined, attrs);
  return !!attrs;
}

export type EmptyPiece = { pos: number; node: PMNode; $pos: ResolvedPos };

/** The empty blocks a range selection holds, the one it starts or ends in among them. */
export function emptyPieces(state: EditorState | Transaction | { doc: PMNode; selection: Selection }): EmptyPiece[] {
  const { doc, selection } = state;
  if (selection.empty) return [];
  const out: EmptyPiece[] = [];
  for (const r of selection.ranges) {
    const from = r.$from.pos, to = r.$to.pos;
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock) return true;
      if (isEmptyMarkBlock(node) && from <= pos + 1 && pos + 1 <= to && !out.some((p) => p.pos === pos)) {
        out.push({ pos, node, $pos: doc.resolve(pos + 1) });
      }
      return false;
    });
  }
  return out;
}

/** Each empty block of a range selection gets `next` of its mark. */
export function markEmptyPieces(tr: Transaction, next: (marks: readonly Mark[], $pos: ResolvedPos) => readonly Mark[]): number {
  const list = emptyPieces(tr);
  for (const p of list) setEmptyMark(tr, tr.mapping.map(p.pos), next(emptyMarkOf(p.node), p.$pos));
  return list.length;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** `base` with what changed from `before` to `after`: marks added, replaced or removed,
 *  textStyle attrs one by one (a caret's marks hold no block font, so the rest stays). */
export function applyMarkChange(base: readonly Mark[], before: readonly Mark[], after: readonly Mark[]): readonly Mark[] {
  let out = base;
  const types = new Set([...before, ...after].map((m) => m.type));
  for (const type of types) {
    const a = type.isInSet(before), b = type.isInSet(after);
    if (type.name === 'textStyle') {
      const attrs: Record<string, unknown> = { ...type.isInSet(out)?.attrs };
      let changed = false;
      for (const k of new Set([...Object.keys(a?.attrs ?? {}), ...Object.keys(b?.attrs ?? {})])) {
        if (same(a?.attrs[k], b?.attrs[k])) continue;
        attrs[k] = b?.attrs[k] ?? null;
        changed = true;
      }
      if (!changed) continue;
      out = type.removeFromSet(out);
      if (Object.values(attrs).some((v) => v != null)) out = type.create(attrs).addToSet(out);
    } else if (b && !(a && a.eq(b))) out = b.addToSet(out);
    else if (a && !b) out = type.removeFromSet(out);
  }
  return out;
}

/** A transaction batch that changed the stored marks at a caret staying in an empty block
 *  writes the change into the block's mark (any format command's caret branch); one that
 *  brought the caret into such a block gives it the mark's marks to type with. */
export function emptyMarkTransaction(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  const sel = state.selection, $c = (sel as { $cursor?: ResolvedPos | null }).$cursor;
  if (!$c || !isEmptyMarkBlock($c.parent) || $c.depth < 1) return null;
  const setMarks = trs.some((t) => t.storedMarksSet);
  const oldC = (old.selection as { $cursor?: ResolvedPos | null }).$cursor;
  let mapped = oldC?.pos ?? -1;
  for (const t of trs) mapped = t.mapping.map(mapped);
  if (setMarks && oldC && mapped === $c.pos && isEmptyMarkBlock(oldC.parent)) {
    const before = old.storedMarks ?? oldC.marks(), after = state.storedMarks ?? $c.marks();
    const tr = state.tr;
    if (!setEmptyMark(tr, $c.before(), applyMarkChange(emptyMarkOf($c.parent), before, after))) return null;
    return tr.setStoredMarks(state.storedMarks);
  }
  if (setMarks || state.storedMarks || !trs.some((t) => t.selectionSet || t.docChanged)) return null;
  const marks = caretMarksOf($c.parent);
  return marks.length ? state.tr.setStoredMarks(marks) : null;
}
