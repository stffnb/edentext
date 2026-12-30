// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Mapping } from '@tiptap/pm/transform';
import { TableMap } from '@tiptap/pm/tables';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { cutTables, realPos, wholeTable } from './tableParts';
import { movedRefs, type RefMoves } from '../../utils/tableFormula';
import { isUndoRedo } from '../undo';

// A formula names cells by their place, so an edit that moves cells writes the formulas
// reading them anew, in the same undo step. An edit that knows where each row and column
// went says so (`moveRefs`); of any other the cells kept tell.

const key = new PluginKey('tableRefs');
export { key as tableRefsKey };

type Table = { node: PMNode; map: TableMap; real: (off: number) => number };

export const hasRefs = (table: PMNode): boolean => {
  let found = false;
  table.forEach((row) => row.forEach((cell) => { if (/\d/.test((cell.attrs.formula as string | null) ?? '')) found = true; }));
  return found;
};

// The document's tables, one cut at a page as the one it is.
function tablesOf(doc: PMNode, pick: (table: PMNode) => boolean): Table[] {
  const out: Table[] = [], cut = cutTables(doc);
  doc.descendants((node, pos) => {
    if (node.isTextblock) return false;
    if (node.type.name !== 'table') return;
    const parts = cut.find((p) => p.some((part) => part.pos === pos));
    if (parts && parts[0].pos !== pos) return false;
    const table = parts ? wholeTable(parts) : node, real = parts ? realPos(parts) : (p: number) => p;
    if (pick(table)) out.push({ node: table, map: TableMap.get(table), real: (off) => real(pos + 1 + off) });
    return false;
  });
  return out;
}

const cellsOf = (map: TableMap): number[] => [...new Set(map.map)];

export type Place = { table: number; row: number; col: number; pos: number; width: number };

// Whether an edit went beyond one paragraph's text, which alone moves no cell.
export const mayMove = (tr: Transaction): boolean => tr.steps.some((step, i) => {
  let beyond = false;
  step.getMap().forEach((from, to) => {
    const $from = tr.docs[i].resolve(from);
    beyond ||= !$from.parent.isTextblock || to > $from.end();
  });
  return beyond;
});

// Where the rows and columns of a table went whose `kept` cells are in the table `table` now.
export function movesOf(map: TableMap, kept: Map<number, Place>, table: number): RefMoves {
  const rows = Array<number | null>(map.height).fill(null), cols = Array<number | null>(map.width).fill(null);
  const right: (number | null)[] = [...cols];
  for (const [off, place] of kept) {
    if (place.table !== table) continue;
    const rect = map.findCell(off), span = rect.right - rect.left;
    rows[rect.top] ??= place.row;
    cols[rect.left] ??= place.col;
    if (span === place.width) for (let i = 1; i < span; i++) right[rect.left + i] ??= place.col + i;
  }
  return { rows, cols: cols.map((c, i) => c ?? right[i]) };
}

function followed(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  if (!trs.some(mayMove)) return null;
  const tables = tablesOf(old.doc, hasRefs);
  if (!tables.length) return null;
  const mapping = new Mapping();
  for (const tr of trs) mapping.appendMapping(tr.mapping);
  const now = tablesOf(state.doc, () => true);
  const at = new Map<number, Place>(), nodes = new Map<PMNode, Place | null>();
  now.forEach(({ node, map, real }, table) => {
    for (const off of cellsOf(map)) {
      const { top, left, right } = map.findCell(off), place = { table, row: top, col: left, pos: real(off), width: right - left };
      at.set(place.pos, place);
      const cell = node.nodeAt(off)!;
      nodes.set(cell, nodes.has(cell) ? null : place);
    }
  });
  const tr = state.tr;
  for (const { node, map, real } of tables) {
    const kept = new Map<number, Place>(), gone: number[] = [];
    for (const off of cellsOf(map)) {
      const inside = mapping.mapResult(real(off) + 1), place = inside.deletedAcross ? undefined : at.get(inside.pos - 1);
      if (place) kept.set(off, place); else gone.push(off);
    }
    // A table built anew keeps the cells themselves.
    const taken = new Set([...kept.values()].map((p) => p.pos));
    for (const off of gone) {
      const place = nodes.get(node.nodeAt(off)!);
      if (place && !taken.has(place.pos)) kept.set(off, place);
    }
    const moves = new Map<number, RefMoves>();
    const movesIn = (table: number): RefMoves => {
      const known = moves.get(table);
      if (known) return known;
      const made = movesOf(map, kept, table);
      moves.set(table, made);
      return made;
    };
    for (const [off, place] of kept) {
      const cell = node.nodeAt(off)!, formula = cell.attrs.formula as string | null, now = state.doc.nodeAt(place.pos);
      if (!formula || now?.attrs.formula !== formula) continue;
      const { top, left } = map.findCell(off);
      const text = movedRefs(formula, movesIn(place.table), { row: top, col: left });
      if (text !== formula) tr.setNodeAttribute(place.pos, 'formula', text);
    }
  }
  return tr.docChanged ? tr : null;
}

/** Writes the formulas of the table at `pos` anew for rows and columns moved within it;
 *  `before` is the table as it was. */
export function moveRefs(tr: Transaction, pos: number, before: PMNode, moves: RefMoves): void {
  tr.setMeta(key, true);
  if (!hasRefs(before)) return;
  const was = TableMap.get(before), table = tr.doc.nodeAt(pos)!, map = TableMap.get(table);
  for (const off of cellsOf(was)) {
    const formula = before.nodeAt(off)!.attrs.formula as string | null;
    if (!formula) continue;
    const { top, left } = was.findCell(off), row = moves.rows[top], col = moves.cols[left];
    if (row == null || col == null) continue;
    const text = movedRefs(formula, moves, { row: top, col: left });
    if (text !== formula) tr.setNodeAttribute(pos + 1 + map.map[row * map.width + col], 'formula', text);
  }
}

// Another client, an undo and the page flow bring their formulas along.
const settled = (tr: Transaction): boolean => !!tr.getMeta(ySyncPluginKey) || isUndoRedo(tr) || tr.getMeta('addToHistory') === false;

export const tableRefsPlugin = () => new Plugin({
  key,
  appendTransaction(trs, old, state) {
    if (!trs.some((tr) => tr.docChanged) || trs.some((tr) => tr.getMeta(key))) return null;
    const root = trs[0].getMeta('appendedTransaction') as Transaction | undefined;
    if (settled(root ?? trs[0]) || trs.every((tr) => !tr.docChanged || settled(tr))) return null;
    return followed(trs, old, state);
  },
});
