// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Mark, type MarkType, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model';
import { TextSelection, type EditorState, type Selection, type Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { isUndoRedo } from './undo';
import { placeIn } from './selectedBlocks';
import { atomMarks, beforeObjects, typingMarks } from './caretFormat';
import { emptyMarkRun, inMarkOrder, MARK_FONT_KEYS, type MarkJson } from '../utils/markRun';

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

/** The empty block's paragraph mark as marks, its font attrs in the textStyle: what a
 *  caret there types with, as Word's new run takes the mark's w:rPr. Text holding the size
 *  only by its block's attr would lose it to a join or a paste elsewhere. */
export function emptyMarkOf(node: PMNode): readonly Mark[] {
  let marks: readonly Mark[] = marksOf(node, emptyMarkRun(node.attrs.markRun as MarkJson[] | null));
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

/** The empty block `node` with `marks` as its paragraph mark. */
export function withEmptyMark(node: PMNode, marks: readonly Mark[]): PMNode {
  const attrs = attrsWith(node, marks);
  return attrs ? node.type.create(attrs) : node;
}

/** Sets the empty block at `pos` to carry `marks` as its paragraph mark. */
export function setEmptyMark(tr: Transaction, pos: number, marks: readonly Mark[]): boolean {
  const node = tr.doc.nodeAt(pos);
  if (!node || !isEmptyMarkBlock(node)) return false;
  const attrs = attrsWith(node, marks);
  if (attrs) tr.setNodeMarkup(pos, undefined, attrs);
  return !!attrs;
}

// The mark of a block with text follows a format changed right before it or over the whole
// text, so Enter does not bring back what was switched off there. A block whose mark is its
// text's holds none (markRun null) and gets one only for a font its own font attrs differ from.
function changeOwnMark(tr: Transaction, pos: number, next: (marks: readonly Mark[]) => readonly Mark[]): void {
  const node = tr.doc.nodeAt(pos)!, run = node.attrs.markRun as MarkJson[] | null;
  if (!run && !MARK_FONT_KEYS.some((k) => node.attrs[k])) return;
  const own = inMarkOrder(next(marksOf(node, run)).flatMap((m): MarkJson[] => {
    if (m.type.name !== 'textStyle') return run ? [m.toJSON() as MarkJson] : [];
    const attrs = Object.fromEntries(Object.entries(m.attrs).filter(([k, v]) => v != null
      && ((MARK_FONT_KEYS as readonly string[]).includes(k) ? v !== node.attrs[k] && (run || node.attrs[k]) : run)));
    return Object.keys(attrs).length ? [{ type: 'textStyle', attrs }] : [];
  }));
  const markRun = own.length ? own : null;
  if (JSON.stringify(markRun) !== JSON.stringify(run)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, markRun });
}

/** The mark of a block as marks: its own, else the format its text ends in, which such a
 *  mark shares. A link's look is the link's, and text a recorded change put into a block
 *  that was there is not the block's, so taking it back leaves nothing. */
export function endMarkOf(block: PMNode): readonly Mark[] {
  if (!block.content.size) return emptyMarkOf(block);
  const foreign = (block.attrs.revMark as { insertion?: unknown } | null)?.insertion ? ['link'] : ['link', 'insertion'];
  let last: PMNode | null = null;
  block.forEach((n) => { if (n.isText && !n.marks.some((m) => foreign.includes(m.type.name))) last = n; });
  const run = block.attrs.markRun as MarkJson[] | null;
  const own = run ? marksOf(block, run) : (last as PMNode | null)?.marks.filter((m) => m.type.spec.inclusive !== false) ?? [];
  return applyMarkChange(emptyMarkOf(block.type.create({ ...block.attrs, markRun: null })), [], own);
}

/** A block whose text an edit deletes keeps the format the text ended in as its mark, as both
 *  word processors do; of several blocks deleted together, the last one's. */
export function emptiedBlocks(trs: readonly Transaction[], state: EditorState): Transaction | null {
  const tr = state.tr;
  trs.forEach((t, k) => {
    if (!t.docChanged || t.getMeta(ySyncPluginKey) || isUndoRedo(t)) return;
    t.steps.forEach((step, i) => {
      if (!(step instanceof ReplaceStep) || step.to <= step.from || step.slice.size) return;
      const $from = t.docs[i].resolve(step.from), $to = t.docs[i].resolve(step.to);
      if (!$from.parent.isTextblock || !$to.parent.isTextblock || !t.docs[i].textBetween(step.from, step.to)) return;
      const pos = trs.slice(k + 1).reduce((p, later) => later.mapping.map(p, -1), t.mapping.slice(i + 1).map(step.from, -1));
      const $at = state.doc.resolve(pos);
      if ($at.depth && isEmptyMarkBlock($at.parent)) setEmptyMark(tr, $at.before(), endMarkOf($to.parent));
    });
  });
  if (!tr.docChanged) return null;
  return state.storedMarks ? tr.setStoredMarks(state.storedMarks) : tr;
}

export type EmptyPiece = { pos: number; node: PMNode; $pos: ResolvedPos };

/** The empty blocks a range selection holds, the one it starts or ends in among them. */
export function emptyPieces(state: EditorState | Transaction | { doc: PMNode; selection: Selection }): EmptyPiece[] {
  const { doc, selection } = state;
  if (selection.empty) return [];
  const out: EmptyPiece[] = [], seen = new Set<number>();
  for (const r of selection.ranges) {
    const from = r.$from.pos, to = r.$to.pos;
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock) return true;
      if (isEmptyMarkBlock(node) && from <= pos + 1 && pos + 1 <= to && !seen.has(pos)) {
        seen.add(pos);
        out.push({ pos, node, $pos: placeIn(doc, pos + 1) });
      }
      return false;
    });
  }
  return out;
}

/** Each empty block of a range selection gets `next` of its mark, and each block whose text
 *  the range holds whole, where it has a mark of its own. */
export function markEmptyPieces(tr: Transaction, next: (marks: readonly Mark[], $pos: ResolvedPos) => readonly Mark[]): number {
  const list = emptyPieces(tr);
  for (const p of list) setEmptyMark(tr, tr.mapping.map(p.pos), next(emptyMarkOf(p.node), p.$pos));
  const { doc, selection } = tr;
  if (!selection.empty) for (const r of selection.ranges) doc.nodesBetween(r.$from.pos, r.$to.pos, (node, pos) => {
    if (!node.isTextblock) return true;
    if (MARKED.has(node.type.name) && node.content.size && node.attrs.markRun && r.$from.pos <= pos + 1 && pos + 1 + node.content.size <= r.$to.pos) {
      changeOwnMark(tr, pos, (marks) => next(marks, doc.resolve(pos + 1)));
    }
    return false;
  });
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

// Text typed right before the paragraph mark in a format set at the caret.
function typedBeforeMark(trs: readonly Transaction[], old: EditorState, state: EditorState, $c: ResolvedPos): Transaction | null {
  const $old = (old.selection as { $cursor?: ResolvedPos | null }).$cursor, size = $c.parent.content.size;
  if (!old.storedMarks || !$old || !trs.some((t) => t.docChanged) || !MARKED.has($c.parent.type.name)) return null;
  if ($old.parentOffset !== $old.parent.content.size || !$old.parentOffset || $c.parentOffset !== size || size <= $old.parentOffset) return null;
  if (trs.reduce((p, t) => t.mapping.map(p, -1), $old.start()) !== $c.start()) return null;
  const tr = state.tr;
  changeOwnMark(tr, $c.before(), (marks) => applyMarkChange(marks, typingMarks($old), old.storedMarks!));
  return tr.docChanged ? tr.setStoredMarks(state.storedMarks) : null;
}

// A caret behind an object without a format types on in the one before it: what was chosen
// where the object went in, or held by the text it replaced, else the text's beside it.
function pastObjects(trs: readonly Transaction[], old: EditorState, state: EditorState, $c: ResolvedPos): Transaction | null {
  if (state.storedMarks || trs.some((t) => t.storedMarksSet) || !trs.some((t) => t.selectionSet || t.docChanged)) return null;
  const from = beforeObjects($c);
  if (from === $c.pos) return null;
  const { selection } = old;
  const inserted = selection instanceof TextSelection && trs.some((t) => t.docChanged)
    && trs.reduce((p, t) => t.mapping.map(p, -1), selection.from) >= from && trs.reduce((p, t) => t.mapping.map(p, 1), selection.to) === $c.pos;
  const marks = inserted && (old.storedMarks || !selection.empty) ? atomMarks(old) : typingMarks($c);
  return Mark.sameSet(marks, $c.marks()) ? null : state.tr.setStoredMarks(marks);
}

/** A transaction batch that changed the stored marks at a caret staying in an empty block
 *  writes the change into the block's mark (any format command's caret branch); one that
 *  brought the caret into such a block gives it the mark's marks to type with. */
export function emptyMarkTransaction(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  const sel = state.selection, $c = (sel as { $cursor?: ResolvedPos | null }).$cursor;
  if (!$c || $c.depth < 1) return null;
  if (!isEmptyMarkBlock($c.parent)) return typedBeforeMark(trs, old, state, $c) ?? pastObjects(trs, old, state, $c);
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
  const marks = emptyMarkOf($c.parent);
  return marks.length ? state.tr.setStoredMarks(marks) : null;
}
