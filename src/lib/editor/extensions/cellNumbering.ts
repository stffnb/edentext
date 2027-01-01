// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { numberingKey } from '../../utils/orderedListTypes';

// Numberings running over a table's cells: which lists count on from one another (as listStarts
// draws them), and their `numberingId`, which keeps two of one look apart.

type Part = { pos: number; list: PMNode };

let made = 0;
// Two clients of a shared session numbering a column each must not meet on one id.
const newNumberingId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${(made++).toString(36)}`;

/** The lists of each numbering of the table at `tablePos`, the one it starts with first. */
function numberings(doc: PMNode, tablePos: number): Part[][] {
  const all: Part[][] = [], last = new Map<string, Part[]>();
  doc.nodeAt(tablePos)!.forEach((row, at) => row.forEach((cell, offset) => {
    let before: Part[] | undefined;
    cell.forEach((list, inCell) => {
      if (list.type.name !== 'orderedList') return;
      const key = numberingKey(list.attrs);
      let parts = list.attrs.continueNumbering ? before ?? last.get(key) : undefined;
      if (!parts) all.push(parts = []);
      parts.push({ pos: tablePos + at + offset + inCell + 3, list });
      last.set(key, before = parts);
    });
  }));
  return all;
}

/** The id of the numbering the list at `pos` belongs to; one without gets it here. */
export function numberingIdAt(tr: Transaction, tablePos: number, pos: number): string {
  const parts = numberings(tr.doc, tablePos).find((p) => p.some((l) => l.pos === pos)) ?? [];
  const id = (tr.doc.nodeAt(pos)!.attrs.numberingId as string | null) ?? newNumberingId();
  for (const part of parts) if (part.list.attrs.numberingId !== id) tr.setNodeAttribute(part.pos, 'numberingId', id);
  return id;
}

export function countOn(tr: Transaction, pos: number, id: string): void {
  const { attrs } = tr.doc.nodeAt(pos)!;
  if (!attrs.continueNumbering) tr.setNodeAttribute(pos, 'continueNumbering', true);
  if (attrs.numberingId !== id) tr.setNodeAttribute(pos, 'numberingId', id);
}

/** The list at `to` starts the numbering the one at `from` started, which counts on from it. */
export function handStart(tr: Transaction, from: number, to: number): void {
  const { start, numberingId } = tr.doc.nodeAt(from)!.attrs;
  tr.setNodeMarkup(to, null, { ...tr.doc.nodeAt(to)!.attrs, start, continueNumbering: false });
  countOn(tr, from, numberingId as string);
}

const headless = (parts: Part[]) => !!parts[0].list.attrs.numberingId && !!parts[0].list.attrs.continueNumbering;

/** After cells traded places: a numbering whose first list now stands further down starts
 *  with the one on top, as in a file, where the numbers follow the paragraphs' order. */
export function keepStarts(tr: Transaction, tablePos: number, before: PMNode): void {
  const key = (parts: Part[]) => numberingKey(parts[0].list.attrs);
  const was = new Set(numberings(before, 0).filter(headless).map(key));
  const now = numberings(tr.doc, tablePos);
  now.forEach((parts, i) => {
    if (!headless(parts) || was.has(key(parts))) return;
    const first = now.slice(i + 1).find((p) => key(p) === key(parts));
    if (first) handStart(tr, first[0].pos, parts[0].pos);
  });
}

/** Pasted lists that bring their numbering's start are a numbering of their own, whose
 *  copies must not count into the original; without it they join the one they were cut from. */
export function ownNumberings(slice: Slice): Slice {
  const ids = new Map<string, string>();
  slice.content.descendants((n) => {
    const id = n.type.name === 'orderedList' && !n.attrs.continueNumbering && n.attrs.numberingId;
    if (id && !ids.has(id)) ids.set(id, newNumberingId());
  });
  if (!ids.size) return slice;
  const map = (content: Fragment): Fragment => {
    const nodes: PMNode[] = [];
    content.forEach((n) => {
      const id = ids.get(n.attrs.numberingId as string), inner = n.isTextblock ? n.content : map(n.content);
      nodes.push(n.isText ? n : id ? n.type.create({ ...n.attrs, numberingId: id }, inner, n.marks) : n.copy(inner));
    });
    return Fragment.from(nodes);
  };
  return new Slice(map(slice.content), slice.openStart, slice.openEnd);
}
