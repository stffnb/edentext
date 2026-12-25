// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { isInTable, selectedRect } from './tableSelection';
import { canSortTable, compareValues, hasHeaderRow, sortCollators, sortValue, type SortType } from './tableSort';
import { REBUILDING, type RevMark } from './trackChanges';
import { hasParagraphMark, nextParagraph } from './listJoin';
import { wholeListState } from './listParts';
import { closeGroup } from '../undo';
import { keepEdgeSpacing } from '../edgeSpacing';
import { parseSdt } from '../../utils/docxSdt';
import { tableLanguage, tableNumberLocale } from '../../storage/tableOptions.svelte';

// Sorts the selected paragraphs, the items of a list, or the rows of the table the caret is
// in. A sort is not recorded, as a table's is not; changes recorded before travel along.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    paragraphSort: {
      /** Sort what `sortScope` names; in a table its rows by the caret's column. */
      sortParagraphs: (options?: ParagraphSortOptions) => ReturnType;
    };
  }
}

export type ParagraphSortOptions = {
  descending?: boolean;
  type?: SortType;
  /** Keep the first paragraph where it is; a table's own header row stays by itself. */
  header?: boolean;
};

type Blocks = { kind: 'blocks'; start: number; units: PMNode[]; marks: Map<number, RevMark | null> };
export type SortScope = { kind: 'table' } | Blocks;

const isList = (n: PMNode) => n.type.name === 'bulletList' || n.type.name === 'orderedList';
const isCell = (n: PMNode) => n.type.spec.tableRole === 'cell' || n.type.spec.tableRole === 'header_cell';

/** What a sort would reorder at the selection, null where it cannot. */
export function sortScope(cut: EditorState): SortScope | null {
  const state = wholeListState(cut);
  const sel = state.selection, { $from, $to } = sel;
  const table = (): SortScope | null => (isInTable(state) && canSortTable(selectedRect(state).table) ? { kind: 'table' } : null);
  if (sel instanceof CellSelection || (sel instanceof NodeSelection && sel.node.type.spec.tableRole === 'table')) return table();
  if (sel.empty) {
    for (let d = $from.depth; d > 0; d--) {
      if (isCell($from.node(d))) return table();
      if (isList($from.node(d))) return blocks(state.doc, $from.start(d), childrenOf($from.node(d)));
    }
    return null;
  }
  const range = $from.blockRange($to);
  if (!range) return null;
  const units = childrenOf(range.parent).slice(range.startIndex, range.endIndex);
  // A selection that ends at a block's very start holds nothing of it; the notes stay last.
  let atStart = $to.parentOffset === 0 && $to.depth > range.depth;
  for (let d = range.depth + 1; d < $to.depth; d++) atStart &&= $to.index(d) === 0;
  if (atStart || units[units.length - 1]?.type.name === 'noteSection') units.pop();
  return blocks(state.doc, range.start, units);
}

function childrenOf(node: PMNode): PMNode[] {
  const out: PMNode[] = [];
  node.forEach((n) => out.push(n));
  return out;
}

function blocks(doc: PMNode, start: number, units: PMNode[]): Blocks | null {
  if (units.length < 2) return null;
  const [first] = units, item = first.type.name === 'listItem', note = first.type.name === 'note';
  // Only paragraphs, items of one list or the paragraphs of one note trade places.
  if (!units.every((u) => (item ? u.type === first.type : note ? u.type === first.type && u.attrs.id === first.attrs.id : hasParagraphMark(u)))) return null;
  const end = units.reduce((at, u) => at + u.nodeSize, start);
  // The second half of a paragraph cut at a page boundary belongs to the one before it.
  if (doc.resolve(end).nodeAfter?.attrs.joinPrev) return null;
  const texts: number[] = [], controls = new Map<string, Set<PMNode>>();
  let at = start, fixed = false;
  for (const unit of units) {
    const read = (node: PMNode, pos: number) => {
      if (node.attrs.sectionBreak || node.attrs.joinPrev) fixed = true;
      for (const { k } of node.attrs.docxSdt ? parseSdt(node.attrs.docxSdt) : []) controls.set(k, (controls.get(k) ?? new Set()).add(unit));
      if (hasParagraphMark(node)) texts.push(pos);
      return !node.isTextblock;
    };
    if (read(unit, at)) { const inner = at + 1; unit.descendants((node, pos) => read(node, inner + pos)); }
    at += unit.nodeSize;
  }
  // A content control around some of the blocks, or one and a neighbour, would end up in pieces.
  const cut = new Set([...controls].flatMap(([k, held]) => (held.size === units.length ? [] : [k])));
  if (fixed || [...cut].some((k) => controls.get(k)!.size > 1) || (cut.size && heldOutside(doc, start, end, cut))) return null;
  const marks = texts.length ? looseMarks(doc, texts) : new Map();
  return marks && { kind: 'blocks', start, units, marks };
}

function heldOutside(doc: PMNode, start: number, end: number, keys: Set<string>): boolean {
  let found = false;
  doc.descendants((node, pos) => {
    if (found || (pos >= start && pos < end)) return false;
    // A control around the whole list or cell holds the blocks through their parent.
    if (pos + node.nodeSize > start && pos < start) return true;
    found = !!node.attrs.docxSdt && parseSdt(node.attrs.docxSdt).some((e) => keys.has(e.k));
    return !node.isTextblock;
  });
  return found;
}

// A change on a paragraph mark joins that paragraph with the one after it when it is settled.
// Behind text that stays, followed by paragraphs that wholly go, the last of those can carry
// it instead; then each block settles alone, wherever it stands. Null where two texts would join.
function looseMarks(doc: PMNode, texts: number[]): Map<number, RevMark | null> | null {
  const out = new Map<number, RevMark | null>();
  const markOf = (pos: number) => (out.has(pos) ? out.get(pos)! : (doc.nodeAt(pos)!.attrs.revMark as RevMark | null)) ?? {};
  const kinds = ['insertion', 'deletion'] as const;
  // The change reaching into the first block may start several paragraphs before it.
  const reached = [...texts];
  for (let at = blockBefore(doc, texts[0]); at !== null; at = blockBefore(doc, at)) {
    if (!kinds.some((k) => markOf(at!)[k])) break;
    reached.unshift(at);
  }
  for (const pos of reached) {
    for (const kind of kinds) {
      const attrs = markOf(pos)[kind];
      if (!attrs || goesWhole(doc.nodeAt(pos)!, kind)) continue;
      for (let at = pos; ;) {
        const next = nextParagraph(doc, at + doc.nodeAt(at)!.nodeSize - 1);
        if (next === null || !goesWhole(doc.nodeAt(next - 1)!, kind)) return null;
        at = next - 1;
        if (markOf(at)[kind]) continue;
        const { [kind]: _moved, ...rest } = markOf(pos);
        out.set(pos, Object.keys(rest).length ? rest : null).set(at, { ...markOf(at), [kind]: attrs });
        break;
      }
    }
  }
  return out;
}

function goesWhole(block: PMNode, kind: 'insertion' | 'deletion'): boolean {
  return childrenOf(block).every((n) => n.marks.some((m) => m.type.name === kind));
}

// The paragraph whose mark runs into the one at `pos`.
function blockBefore(doc: PMNode, pos: number): number | null {
  let found: number | null = null;
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d >= 0 && found === null; d--) {
    if ($pos.index(d) === 0) continue;
    let node = $pos.node(d).child($pos.index(d) - 1), at = $pos.posAtIndex($pos.index(d) - 1, d);
    while (!node.isTextblock && node.childCount) { at += node.nodeSize - 1 - node.lastChild!.nodeSize; node = node.lastChild!; }
    if (!hasParagraphMark(node)) return null;
    found = at;
  }
  return found !== null && nextParagraph(doc, found + doc.nodeAt(found)!.nodeSize - 1) === pos + 1 ? found : null;
}

function sortedUnits(units: PMNode[], { descending = false, type = 'auto', header = false }: ParagraphSortOptions): PMNode[] {
  const loc = tableNumberLocale(), lang = tableLanguage(), coll = sortCollators(lang), key = { descending, type };
  const head = units.slice(0, header ? 1 : 0);
  // An item sorts by its own text, not by what is nested under it.
  const keyed = units.slice(head.length).map((unit) => ({ unit, value: sortValue(unit.type.name === 'listItem' ? unit.firstChild : unit, type, loc, lang) }));
  keyed.sort((a, b) => (!a.value.text || !b.value.text ? Number(!a.value.text) - Number(!b.value.text) : compareValues(a.value, b.value, key, coll)));
  const out = [...head, ...keyed.map((k) => k.unit)];
  if (units[0].type.name !== 'note') return out;
  // The note's number stands before whichever paragraph comes first.
  return out.map((n, i) => {
    const { label, text, markerTab } = units[i].attrs;
    return n.type.create({ ...n.attrs, label, text, markerTab }, n.content, n.marks);
  });
}

function sortBlocks(tr: Transaction, scope: Blocks, options: ParagraphSortOptions): void {
  const { start, marks } = scope, count = scope.units.length;
  if (sortedUnits(scope.units, options).every((u, i) => u.eq(scope.units[i]))) return;
  for (const [pos, mark] of marks) tr.setNodeAttribute(pos, 'revMark', mark);
  const $at = tr.doc.resolve(start), now = childrenOf($at.parent).slice($at.index(), $at.index() + count);
  const placed = sortedUnits(now, options);
  // What already stands right at either end is left alone, for others' carets and edits.
  let from = 0, to = count;
  while (from < to && placed[from].eq(now[from])) from++;
  while (to > from && placed[to - 1].eq(now[to - 1])) to--;
  const size = (list: PMNode[]) => list.reduce((sum, u) => sum + u.nodeSize, 0);
  const { empty, anchor } = tr.selection, at = start + size(now.slice(0, from));
  // A caret goes along with its item; selected blocks stay selected.
  const held = empty ? now.findIndex((_u, i) => anchor < start + size(now.slice(0, i + 1))) : -1;
  tr.replace(at, at + size(now.slice(from, to)), new Slice(Fragment.from(placed.slice(from, to)), 0, 0));
  if (held >= 0) tr.setSelection(TextSelection.create(tr.doc, anchor - size(now.slice(0, held)) + size(placed.slice(0, placed.indexOf(now[held])))));
  else tr.setSelection(TextSelection.between(tr.doc.resolve(start + 1), tr.doc.resolve(start + size(placed) - 1)));
  const head = options.header ? 1 : 0;
  keepEdgeSpacing(tr, now.slice(head), start + size(now.slice(0, head)));
  closeGroup(tr);
  tr.setMeta(REBUILDING, true).scrollIntoView();
}

export const ParagraphSort = Extension.create({
  name: 'paragraphSort',

  addCommands() {
    return {
      sortParagraphs: (options = {}) => ({ state, tr, dispatch, commands }) => {
        const scope = sortScope(state);
        if (!scope) return false;
        if (scope.kind === 'table') {
          const { left, table } = selectedRect(state);
          return commands.sortTable({ keys: [{ column: left, descending: !!options.descending, type: options.type ?? 'auto' }], headerRow: options.header || hasHeaderRow(table) });
        }
        if (dispatch) sortBlocks(tr, scope, options);
        return true;
      },
    };
  },
});
