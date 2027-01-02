// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import { Fragment, Mark as PMMark, type MarkType, type Attrs, NodeRange, Slice, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model';
import { closeGroup, isUndoRedo } from '../undo';
import { EditorState, NodeSelection, Plugin, PluginKey, type Selection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { resetOuterLines } from './tableEdges';
import { partsAt } from './tableParts';
import { editedCells, PASTED_CELLS } from './tableSelection';
import { CellSelection, TableMap, removeColumn, removeRow } from '@tiptap/pm/tables';
import { AddMarkStep, AttrStep, Mapping, type MapResult, RemoveMarkStep, ReplaceAroundStep, ReplaceStep, liftTarget, type Step, type StepMap } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { authorColor, authorColors } from '../authorColors';
import { inlineObject, markObject, type RevisionObject } from '../revisionObject';
import { sameColumns } from '../../utils/columnWidths';
import { opensSection } from '../../utils/sectionOpener';
import { JOINED_MARK, LIST_NODES, hasParagraphMark, joinText, nextParagraph } from './listJoin';
import { markupView } from '../../storage/markup.svelte';
import { settleFonts } from './blockFontSize';
import { floats } from './listMarker';
import { headingStyleName } from '../../styles/styleSheet';
import { redrawDoubles } from './softKeyboard';

// Recorded revisions, as both word processors keep them: an insertion is text marked as
// added, a deletion is text still in the document but marked as removed — nothing is
// dropped until a change is accepted. Two marks carry it (author, date and a shared id
// per change), so a revision survives every editing operation the way a comment does.
//
// ODF stores the pair in a <text:tracked-changes> registry and points at it from the
// body; a deletion's text lives in the registry, an insertion's stays inline. Word wraps
// runs in <w:ins>/<w:del> instead, keeping a deletion's text in <w:delText>. Both are
// probed — see docs/architecture/review.md.
//
// A paragraph mark is no text, so a mark cannot carry its change: the `revMark` attr of the
// block it ends does, holding the insertion, the deletion or both. A table row and a cell of
// a recorded column carry theirs the same way.
//
// A format change is the `formatChange` mark, which holds the marks its text had before;
// a block's own format change is its `revFormat` attr, and so is a table's, row's or cell's.

export type RevisionKind = 'insertion' | 'deletion' | 'formatChange';
type MarkedKind = 'insertion' | 'deletion';
const KINDS = ['insertion', 'deletion'] as const;

export type Revision = {
  kind: RevisionKind;
  id: string;
  author: string;
  date: string;
  from: number;
  to: number;
  /** The text the change covers — a deletion's is what would come back on reject; a
   *  paragraph mark in it reads as a newline. */
  text: string;
  /** What stands in it without text of its own, the first of several. */
  object?: RevisionObject;
  /** The inline stretches of the change, each within one textblock. */
  spans: [number, number][];
  /** The blocks whose paragraph mark belongs to the change, with the rows and cells. */
  marks: number[];
  /** Set when the change is a table's: its rows, or a column of cells. */
  table?: 'row' | 'column';
  /** A format change of a table's own: what it stands on, the outermost where it covers several. */
  part?: 'table' | 'row' | 'cell';
  /** A format change: the names of the marks that differ from what the text had. */
  changed?: string[];
  /** The header or footer it is in (`zoneRevisions`); its positions are that zone's. */
  zone?: string;
  /** Shared by the two halves of a move, the deletion where it was and the insertion where it went. */
  moveId?: string;
  /** Both halves are in the document: they show, and settle, as one change. */
  moved?: boolean;
  /** What a reviewer wrote on the change. */
  comment?: string;
};

export type RevisionAttrs = { id: string; author: string; date: string; moveId?: string; comment?: string };
/** What a cell counted by before an edit replaced its content, null for none. */
export type FormerCell = { formula: string | null; cellFormat: string | null };
export type RevMark = { insertion?: RevisionAttrs; deletion?: RevisionAttrs };
/** One list around a block, outermost first. */
export type ListLevel = { type: string; attrs: Record<string, unknown> };
/** A block's own format: its type, every attr that shows and the lists around it; `list`
 *  is absent where a file does not say. */
// `edge` says what the first block of a list records for the whole of it: that an edit joined
// the list to the one before it, or cut it off that one. `below` is a block new ones came above.
// A table's, row's or cell's holds only the attrs that differ, null for the default; `span` is
// the columns and rows of a merged cell a paste split.
export type BlockFormat = { type: string; attrs: Record<string, unknown>; list?: ListLevel[]; edge?: 'joined' | 'cut' | 'below'; span?: [number, number] };
export type RevFormat = RevisionAttrs & { old: BlockFormat | null };

// One compare records hundreds within a millisecond, so the count keeps them apart.
let revisionCount = 0;
export function newRevisionId(): string {
  return `r${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}${(++revisionCount).toString(36)}`;
}

// Whether the editor is recording. A document-level switch, like LibreOffice's Edit ▸
// Track Changes ▸ Record; the extension reads it through this option so the toolbar can
// flip it without rebuilding the editor.
export const RECORDING = new PluginKey<boolean>('trackChangesRecording');
// Set on an edit that passed unrecorded because it only moves content, so none is marked.
const MOVED = 'trackChangesMoved';
/** Set on a command that regroups what is there (columns, a split cell): nothing to record. */
export const REBUILDING = 'trackChangesRebuilding';
/** On deleted rows: the table with its position, the first row and the one after the last. */
export const DELETED_ROWS = 'trackChangesDeletedRows';
/** Set on a command that is no recorded change, its formats neither. */
export const UNRECORDED = 'trackChangesUnrecorded';
/** Set on an edit that takes content from one place to another, as a drop does. */
export const MOVING = 'trackChangesMoving';
/** Set on an edit whose every step is the user's, however it joins or splits blocks (Replace All). */
export const EDITING = 'trackChangesEditing';
/** Set on a plugin's appended transaction that completes the user's edit (the box Enter gives a
 *  checklist's next block): what it inserts is recorded as the user's, unlike a repair's. */
export const AUTHORED = 'trackChangesAuthored';

function revisionMark(name: RevisionKind, attr: string) {
  return Mark.create({
    name,
    // The range is fixed: typing at either end is its own change, as in Word.
    inclusive: false,
    excludes: '',
    // A record, no format: unsetAllMarks leaves it.
    clearable: false,

    addAttributes() {
      return {
        id: { default: '', parseHTML: (el) => el.getAttribute(attr) || '', renderHTML: (a) => ({ [attr]: String(a.id ?? '') }) },
        author: { default: '', parseHTML: (el) => el.getAttribute('data-rev-author') || '', renderHTML: (a) => ({ 'data-rev-author': String(a.author ?? '') }) },
        date: { default: '', parseHTML: (el) => el.getAttribute('data-rev-date') || '', renderHTML: (a) => ({ 'data-rev-date': String(a.date ?? '') }) },
        moveId: { default: null, parseHTML: (el) => el.getAttribute('data-rev-move'), renderHTML: (a) => (a.moveId ? { 'data-rev-move': String(a.moveId) } : {}) },
        comment: { default: null, parseHTML: (el) => el.getAttribute('data-rev-comment'), renderHTML: (a) => (a.comment ? { 'data-rev-comment': String(a.comment) } : {}) },
      };
    },

    parseHTML() {
      return [{ tag: `span[${attr}]` }];
    },

    renderHTML({ HTMLAttributes }) {
      return ['span', mergeAttributes(HTMLAttributes, { class: `pm-${name}` }), 0];
    },
  });
}

// A shared session keys a mark by its attrs, so two clients commenting one change at once
// leave a mark per version on its runs. They become one, the longer comment kept (as
// `mergeCommentVersions` does for comments).
export function mergeRevisionVersions(tr: Transaction): boolean {
  const revs = (node: PMNode) => node.marks.filter((m) => (m.type.name === 'insertion' || m.type.name === 'deletion') && m.attrs.id);
  const versions = new Map<string, PMMark[]>();
  tr.doc.descendants((node) => {
    if (!node.isText && !node.isLeaf) return true;
    for (const m of revs(node)) {
      const key = `${m.type.name}:${m.attrs.id}`, had = versions.get(key) ?? [];
      if (!had.some((v) => v.eq(m))) versions.set(key, [...had, m]);
    }
    return false;
  });
  const merged = new Map<string, PMMark>();
  for (const [key, all] of versions) {
    if (all.length < 2) continue;
    const comment = (m: PMMark) => String(m.attrs.comment ?? '');
    merged.set(key, all.reduce((a, b) => (comment(b).length > comment(a).length || (comment(b).length === comment(a).length && comment(b) > comment(a)) ? b : a)));
  }
  if (!merged.size) return false;
  const doc = tr.doc;
  doc.descendants((node, pos) => {
    if (!node.isText && !node.isLeaf) return true;
    for (const m of revs(node)) {
      const to = merged.get(`${m.type.name}:${m.attrs.id}`);
      if (to && !m.eq(to)) tr.removeMark(pos, pos + node.nodeSize, m).addMark(pos, pos + node.nodeSize, to);
    }
    return false;
  });
  tr.setMeta(RECORDING, true);
  return true;
}

export const Insertion = revisionMark('insertion', 'data-insertion');
/** A deletion's record of the cell its text stood in, read from JSON; null for anything else. */
export function readFormerCell(json: string | null | undefined): FormerCell | null {
  try {
    const cell = JSON.parse(json || 'null') as Record<string, unknown> | null;
    const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
    return cell && typeof cell === 'object' ? { formula: text(cell.formula), cellFormat: text(cell.cellFormat) } : null;
  } catch { return null; }
}
export const formerCellOf = (node: PMNode): FormerCell | null => (node.marks.find((m) => m.type.name === 'deletion')?.attrs.cell as FormerCell | null | undefined) ?? null;

// The struck content of a cell says what the cell counted by, so rejecting brings it back.
export const Deletion = revisionMark('deletion', 'data-deletion').extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      cell: {
        default: null,
        parseHTML: (el) => readFormerCell(el.getAttribute('data-rev-cell')),
        renderHTML: (a) => (a.cell ? { 'data-rev-cell': JSON.stringify(a.cell) } : {}),
      },
    };
  },
});

// `old` is the marks the text had, as JSON; null when the file does not say (ODF).
export const FormatChange = revisionMark('formatChange', 'data-format-change').extend({
  excludes: 'formatChange',
  addAttributes() {
    return {
      ...this.parent?.(),
      old: {
        default: null,
        parseHTML: (el) => { try { return JSON.parse(el.getAttribute('data-rev-old') ?? 'null'); } catch { return null; } },
        renderHTML: (a) => (a.old ? { 'data-rev-old': JSON.stringify(a.old) } : {}),
      },
    };
  },
});

/** Marks that say nothing about how text looks. */
export const UNFORMATTED_MARKS = new Set(['link', 'bookmark', 'comment', 'insertion', 'deletion', 'formatChange', 'symbol']);
const formatOf = (marks: readonly PMMark[]) => marks.filter((m) => !UNFORMATTED_MARKS.has(m.type.name));

/** Block attrs that say nothing about how a paragraph looks. */
export const UNFORMATTED_ATTRS = new Set(['revMark', 'revFormat', 'revFont', 'joinPrev', 'sectionBreak']);
export function blockFormat(type: string, attrs: Record<string, unknown>): BlockFormat {
  return { type, attrs: Object.fromEntries(Object.entries(attrs).filter(([k, v]) => !UNFORMATTED_ATTRS.has(k) && v != null)) };
}
/** Attrs of a table, row or cell that are no format: structure, content, the widths the
 *  layout measures and what only its file reads. */
const UNFORMATTED_TABLE = new Set([...UNFORMATTED_ATTRS, 'breakBefore', 'colspan', 'rowspan', 'colwidth', 'formula', 'cellFormat', 'linkSource', 'docxRaw', 'docxSdt']);
const partOf = (node: PMNode): 'table' | 'row' | 'cell' | null => {
  const role = node.type.spec.tableRole as string | undefined;
  return role === 'table' || role === 'row' ? role : role ? 'cell' : null;
};
/** What a table, row or cell had where it differs from what it has, or null. */
export function tableDifference(before: { type: string; attrs?: Record<string, unknown> }, now: { type: string; attrs?: Record<string, unknown> }, defaults: Record<string, unknown> = {}): BlockFormat | null {
  const value = (attrs: Record<string, unknown> | undefined, k: string) => (set(attrs?.[k] ?? defaults[k]) === set(defaults[k]) ? null : attrs![k]);
  const attrs = Object.fromEntries(Object.keys({ ...before.attrs, ...now.attrs })
    .filter((k) => !UNFORMATTED_TABLE.has(k) && set(value(before.attrs, k)) !== set(value(now.attrs, k))).map((k) => [k, value(before.attrs, k)]));
  return before.type !== now.type || Object.keys(attrs).length ? { type: before.type, attrs } : null;
}
/** Whether a recorded column runs through a merged cell, so that some row has no cell of it:
 *  LibreOffice's reject takes the whole table for one a file marks as a column (probed). */
export const columnThroughMerged = (rows: { attrs?: Record<string, unknown>; content?: { attrs?: Record<string, unknown> }[] }[]): boolean =>
  rows.some((row) => !row.attrs?.revMark && !row.content?.some((c) => c.attrs?.revMark));
const defaultsOf = (node: PMNode) => Object.fromEntries(Object.entries(node.type.spec.attrs ?? {}).map(([k, a]) => [k, a.default]));
const LISTS = new Set(['bulletList', 'orderedList']);
function listChain(doc: PMNode, pos: number): ListLevel[] {
  const $pos = doc.resolve(pos), out: ListLevel[] = [];
  for (let d = 1; d <= $pos.depth; d++) {
    const { type, attrs } = $pos.node(d);
    if (LISTS.has(type.name)) out.push({ type: type.name, attrs });
  }
  return out;
}
// Whether `pos` lies in an item without a paragraph of its own, as an edit that lifts the
// item above it leaves it: the lists are the same, the place is not.
function inBareItem(doc: PMNode, pos: number): boolean {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'listItem' && !$pos.node(d).firstChild!.isTextblock) return true;
  return false;
}
// A file states only the attrs that are set.
const set = (v: unknown) => (v == null || v === false ? '' : JSON.stringify(v));
export const sameLevel = (a: ListLevel, b: ListLevel) => a.type === b.type && Object.keys({ ...a.attrs, ...b.attrs }).every((k) => set(a.attrs[k]) === set(b.attrs[k]));
const sameLists = (a: ListLevel[] | undefined, b: ListLevel[]) => !a || (a.length === b.length && a.every((l, i) => sameLevel(l, b[i])));
// A heading saying it wears its level's own style wears the same as one that names none.
const formatAttr = (f: BlockFormat, k: string) => (k === 'styleName' && f.type === 'heading' ? f.attrs[k] || headingStyleName(Number(f.attrs.level) || 1) : f.attrs[k]);
export const sameBlockFormat = (a: BlockFormat, b: BlockFormat) => a.type === b.type
  && Object.keys({ ...a.attrs, ...b.attrs }).every((k) => JSON.stringify(formatAttr(a, k)) === JSON.stringify(formatAttr(b, k)));

// A file numbers each run and paragraph mark of one edit on its own: touching stretches
// by one author at one moment are one change, as both word processors show them.
function sameChange(prev: Revision, attrs: RevisionAttrs): boolean {
  if ((prev.moveId ?? null) !== (attrs.moveId ?? null) || (prev.comment ?? null) !== (attrs.comment ?? null)) return false;
  return prev.id === String(attrs.id ?? '') || (!!prev.date && prev.date === attrs.date && prev.author === attrs.author);
}

// Whether the lists around `at` are the two parts a table put there cut one list into.
function cutList(doc: PMNode, at: number): boolean {
  const { nodeBefore: a, nodeAfter: b } = doc.resolve(at);
  if (!a || !b || a.type !== b.type || !LISTS.has(a.type.name)) return false;
  const same = Object.keys(a.attrs).every((k) => k === 'start' || k === 'continueNumbering' || a.attrs[k] === b.attrs[k]);
  return same && (a.type.name !== 'orderedList' || !!b.attrs.continueNumbering);
}

// Joins the two parts, and within them what a cut in a nested list opened: an item starting
// with a list is the rest of the item before it.
function rejoinList(tr: Transaction, at: number): void {
  tr.join(at);
  for (let p = at - 1; p > 0; p--) {
    const { nodeBefore: a, nodeAfter: b } = tr.doc.resolve(p);
    const items = a?.type.name === 'listItem' && b?.type.name === 'listItem' && !b.firstChild!.isTextblock;
    if (!items && !(a && b && a.type === b.type && LISTS.has(a.type.name))) return;
    tr.join(p);
  }
}

const tableLine = (node: PMNode): 'row' | 'column' | null => {
  const role = node.type.spec.tableRole;
  return role === 'row' ? 'row' : role === 'cell' || role === 'header_cell' ? 'column' : null;
};

// What a change's card quotes of a run: its text, or what a field in it shows. A note's
// number is no word of the text, and a ruby's is its base.
const textOf = (node: PMNode, pos: number): string => node.text
  ?? (node.type.name === 'noteRef' ? '' : (node.type.spec.toText as ((p: { node: PMNode; pos: number }) => string) | undefined)?.({ node, pos })
    ?? (node.isAtom ? String(node.attrs.base ?? node.attrs.text ?? '') : ''));
const objectIn = (node: PMNode, pos: number) => (textOf(node, pos).trim() ? undefined : inlineObject(node));

// Every recorded change in document order, adjacent runs of one change merged, across a
// paragraph mark of it too. Text one author inserted and another struck through is in
// both: the insertion and its deletion.
// Kept per doc: the decorations and every review layer ask after each keystroke.
const revisionsOf = new WeakMap<PMNode, Revision[]>();
export function revisions(doc: PMNode): Revision[] {
  let list = revisionsOf.get(doc);
  if (!list) revisionsOf.set(doc, (list = collectRevisions(doc)));
  return list;
}

// Whether a step can bring a change into a document that had none: content or a mark
// carrying review markup, or a revision attribute. A step type unknown here can.
const REVIEW_MARKS = new Set(['insertion', 'deletion', 'formatChange']);
const reviewed = (node: PMNode) => !!(node.attrs.revMark || node.attrs.revFormat) || node.marks.some((m) => REVIEW_MARKS.has(m.type.name));
function addsReview(step: Step): boolean {
  if (step instanceof ReplaceStep || step instanceof ReplaceAroundStep) {
    let found = false;
    step.slice.content.descendants((node) => { found ||= reviewed(node); return !found; });
    return found;
  }
  if (step instanceof AddMarkStep) return REVIEW_MARKS.has(step.mark.type.name);
  if (step instanceof AttrStep) return step.attr === 'revMark' || step.attr === 'revFormat';
  return !(step instanceof RemoveMarkStep);
}

// Whether a block's record only guards its format against new blocks above it: no change to list.
function guardsOnly(doc: PMNode, pos: number): boolean {
  const node = doc.nodeAt(pos)!, old = (node.attrs.revFormat as RevFormat | null | undefined)?.old;
  return !!old && (old.edge ?? 'below') === 'below' && sameBlockFormat(blockFormat(node.type.name, node.attrs), old) && sameLists(old.list, listChain(doc, pos));
}

function collectRevisions(doc: PMNode): Revision[] {
  const out: Revision[] = [];
  const last: Record<RevisionKind, Revision | null> = { insertion: null, deletion: null, formatChange: null };
  // The changes whose paragraph mark closed the block before: they reach the next one's start.
  let bridging: Revision[] = [];
  const inline = (node: PMNode, pos: number) => {
    for (const kind of [...KINDS, 'formatChange'] as const) {
      const mark = node.marks.find((m) => m.type.name === kind);
      if (!mark) { last[kind] = null; continue; }
      const prev = last[kind];
      if (prev && sameChange(prev, mark.attrs as RevisionAttrs) && prev.to === pos) {
        const span = prev.spans[prev.spans.length - 1];
        if (span?.[1] === pos) span[1] = pos + node.nodeSize;
        else prev.spans.push([pos, pos + node.nodeSize]);
        prev.to = pos + node.nodeSize;
        prev.text += textOf(node, pos);
        prev.object ??= objectIn(node, pos);
        continue;
      }
      out.push(last[kind] = {
        kind,
        id: String(mark.attrs.id ?? ''),
        author: String(mark.attrs.author ?? ''),
        date: String(mark.attrs.date ?? ''),
        from: pos, to: pos + node.nodeSize, text: textOf(node, pos), object: objectIn(node, pos),
        spans: [[pos, pos + node.nodeSize]], marks: [],
        ...(mark.attrs.moveId ? { moveId: String(mark.attrs.moveId) } : {}),
        ...(mark.attrs.comment ? { comment: String(mark.attrs.comment) } : {}),
        ...(kind === 'formatChange' ? { changed: changedMarks(node, mark) } : {}),
      });
    }
  };
  const visit = (node: PMNode, pos: number): boolean => {
    if (!node.isTextblock) {
      const table = tableLine(node), rev = node.attrs.revMark as RevMark | null | undefined;
      if (table && rev) for (const kind of KINDS) {
        const attrs = rev[kind];
        if (attrs) out.push({ kind, ...attrs, from: pos, to: pos + node.nodeSize, text: '', spans: [], marks: [pos], table });
      }
      const part = partOf(node), format = node.attrs.revFormat as RevFormat | null | undefined;
      if (part && format) {
        const { id, author, date, comment } = format;
        out.push({ kind: 'formatChange', id, author, date, ...(comment ? { comment } : {}), from: pos, to: pos + node.nodeSize, text: '', spans: [], marks: [pos], changed: [], part });
      }
      return true;
    }
    for (const r of bridging) r.to = pos + 1;
    bridging = [];
    const format = node.attrs.revFormat as RevFormat | null | undefined;
    if (format && !(guardsOnly(doc, pos) && staysAbove(doc, pos, node, true))) {
      const { id, author, date, comment } = format;
      out.push({ kind: 'formatChange', id, author, date, ...(comment ? { comment } : {}), from: pos + 1, to: pos + node.nodeSize - 1, text: node.textContent, spans: [], marks: [pos], changed: [] });
    }
    node.forEach((child, offset) => {
      const at = pos + 1 + offset;
      // A line break or field is inline as text is, and a recorded one goes with its change;
      // so does a text box, with everything in it.
      const recorded = child.marks.some((m) => m.type.name === 'insertion' || m.type.name === 'deletion');
      if (child.isLeaf || recorded) { inline(child, at); return; }
      last.insertion = last.deletion = last.formatChange = null;
      child.descendants((n, p) => visit(n, at + 1 + p));
    });
    const end = pos + node.nodeSize - 1, marks = node.attrs.revMark as RevMark | null | undefined;
    for (const kind of KINDS) {
      const attrs = marks?.[kind];
      if (!attrs) { last[kind] = null; continue; }
      const prev = last[kind];
      if (prev && sameChange(prev, attrs) && prev.to === end) {
        prev.marks.push(pos);
        prev.text += '\n';
        prev.object ??= markObject(doc, pos, kind === 'deletion');
      } else {
        out.push(last[kind] = { kind, ...attrs, from: end, to: end, text: '', object: markObject(doc, pos, kind === 'deletion'), spans: [], marks: [pos] });
      }
      bridging.push(last[kind]!);
    }
    return false;
  };
  doc.descendants(visit);
  const list = gatherChanges(out, doc), halves = new Map<string, Set<RevisionKind>>();
  for (const { moveId, kind } of list) if (moveId) halves.set(moveId, (halves.get(moveId) ?? new Set()).add(kind));
  for (const r of list) if (r.moveId && halves.get(r.moveId)!.size === 2) r.moved = true;
  return list;
}

// What `picked` settles: each move in it with its other half.
function wholeChanges(list: Revision[], picked: Revision[]): Revision[] {
  const moves = new Set(picked.flatMap((r) => (r.moved ? [r.moveId] : [])));
  return moves.size ? list.filter((r) => picked.includes(r) || (r.moved && moves.has(r.moveId))) : picked;
}

// The marks a format change put on or took off `node`.
function changedMarks(node: PMNode, change: PMMark): string[] {
  const old = (change.attrs.old ?? []) as { type: string }[], now = formatOf(node.marks).map((m) => m.toJSON() as { type: string });
  const has = (list: unknown[], m: unknown) => list.some((o) => JSON.stringify(o) === JSON.stringify(m));
  return [...new Set([...now.filter((m) => !has(old, m)), ...old.filter((m) => !has(now, m))].map((m) => m.type))];
}

// A row or column change is one change over its lines in one table and all the text in them,
// which no adjacency in the document joins: elsewhere the same author and moment is another
// change, as a file's coarse dates and one compare's hunks have it. So is what one edit
// recorded under one id, and one format change over runs it left out.
function gatherChanges(list: Revision[], doc: PMNode): Revision[] {
  const hosts: Revision[] = [], lines = new Map<Revision, { table: number; from: number; to: number }[]>();
  const tableOf = (pos: number) => {
    const $pos = doc.resolve(pos);
    let depth = $pos.depth;
    while (depth > 0 && $pos.node(depth).type.spec.tableRole !== 'table') depth--;
    return depth ? $pos.before(depth) : -1;
  };
  const hostOf = (r: Revision) => hosts.find((h) => {
    if (h.kind !== r.kind) return false;
    if (r.kind === 'formatChange') return h.id === r.id || (!!h.part && !!r.part && sameChange(h, r) && lines.get(h)![0].table === tableOf(r.from + 1));
    return sameChange(h, r) && (h.id === r.id || lines.get(h)!.some((l) => (r.from >= l.from && r.to <= l.to) || (!!r.table && l.table === tableOf(r.from))));
  });
  for (const r of list) {
    if (!r.table && r.kind !== 'formatChange') continue;
    const host = hostOf(r) ?? r;
    if (host === r) { hosts.push(r); lines.set(r, []); }
    if (r.table) lines.get(host)!.push({ table: tableOf(r.from), from: r.from, to: r.to });
    else if (r.part && host === r) lines.get(r)!.push({ table: tableOf(r.from + 1), from: r.from, to: r.to });
  }
  return list.filter((r) => {
    const host = hostOf(r);
    if (!host || host === r) return true;
    host.spans.push(...r.spans);
    host.marks.push(...r.marks);
    host.text += r.text;
    host.object ??= r.object;
    if (r.changed) host.changed = [...new Set([...host.changed!, ...r.changed])];
    host.from = Math.min(host.from, r.from);
    host.to = Math.max(host.to, r.to);
    return false;
  });
}

/** The change the selection lies within — what the pane highlights and the bar thickens. */
export function revisionIdAt(state: EditorState, list?: Revision[]): string | null {
  const { from, to } = state.selection;
  // By range, not by the marks at the caret: both marks are non-inclusive, so a selection
  // over the whole change — what a click on the pane's card makes — carries none.
  const around = (list ?? revisions(state.doc)).filter((r) => r.from <= from && to <= r.to);
  // What a table's own format change lies around comes first.
  return (around.find((r) => !r.part) ?? around[around.length - 1])?.id ?? null;
}

/** Whether accepting or rejecting has something under the caret or selection. */
export function changesAt(state: EditorState): boolean {
  return targets(state, false).length > 0;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    trackChanges: {
      /** Accept the change under the cursor, or every one when `all`. */
      acceptRevisions: (all?: boolean) => ReturnType;
      /** Reject the change under the cursor, or every one when `all`. */
      rejectRevisions: (all?: boolean) => ReturnType;
      /** Accept every range of one change or several, as the reviewing pane lists them. */
      acceptRevision: (id: string | string[]) => ReturnType;
      /** Reject every range of one change or several. */
      rejectRevision: (id: string | string[]) => ReturnType;
      /** Write what a reviewer says on a change; empty takes it off. */
      commentRevision: (id: string, comment: string) => ReturnType;
    };
  }
}

function withIds(all: Revision[], id: string | string[]): Revision[] {
  const ids = [id].flat();
  return wholeChanges(all, all.filter((r) => ids.includes(r.id)));
}

// The revisions a command applies to: all of them, or the ones the selection touches
// (an empty selection takes the change the caret sits in).
function targets(state: EditorState, all: boolean): Revision[] {
  const list = revisions(state.doc);
  if (all) return list;
  // Cells are a range each.
  const touched = list.filter((r) => state.selection.ranges.some(({ $from: { pos: from }, $to: { pos: to } }) => (from === to ? r.from <= from && from <= r.to : r.from < to && from < r.to)));
  // A table's own format change around another change is not the one meant.
  const { from, to } = state.selection, inner = touched.filter((r) => !r.part || (from <= r.from && r.to <= to));
  return wholeChanges(list, inner.length ? inner : touched);
}

// Applying changes runs from the end, mapped. The RECORDING meta keeps the plugin's hands
// off it: without it the delete below is read as a fresh user deletion and marked up again.
// Changes by id — every range of each, which is what a paragraph boundary splits a change
// into and what the pane lists as a single revision.
function byId(state: EditorState, tr: Transaction, dispatch: unknown, id: string | string[], accept: boolean): boolean {
  const list = withIds(revisions(state.doc), id);
  if (!list.length) return false;
  if (dispatch) { closeGroup(tr); apply(tr, list, accept); }
  return true;
}

// An insertion and the deletion struck through it share their range, hence the mapping.
// Paragraph marks go last, from the end: whether a block merges or goes depends on the text
// left in it, and a merge takes over the mark of the block it swallowed.
// A recorded box is one change with all in it, so what it held is listed once it is settled.
function settleEverything(tr: Transaction, accept: boolean): void {
  for (let pass = 0, rest = revisions(tr.doc); rest.length && pass < 3; pass++, rest = revisions(tr.doc)) apply(tr, rest, accept);
}

function apply(tr: Transaction, list: Revision[], accept: boolean): void {
  const drop = accept ? 'deletion' : 'insertion';
  const doc = tr.doc, start = tr.steps.length, moved = () => tr.mapping.slice(start);
  const stretches = list.flatMap((r) => r.spans.map(([from, to]) => ({ r, from, to })));
  for (const { r, from: f, to: t } of stretches.sort((a, b) => b.from - a.from)) {
    const from = moved().map(f, 1), to = moved().map(t, -1);
    if (to <= from) continue;
    if (r.kind === drop) tr.delete(from, to);
    else {
      if (r.kind === 'formatChange' && !accept) restoreFormat(tr, from, to);
      if (r.kind === 'deletion') restoreCell(tr, from, to);
      unmark(tr, from, to, tr.doc.type.schema.marks[r.kind]);
    }
  }
  // A columns section the dropped change empties goes too: its last block has no paragraph
  // mark of its own to take it out.
  const sections: number[] = [];
  doc.forEach((node, pos) => {
    if (node.type.name !== 'columns') return;
    const end = pos + node.nodeSize;
    const inside = (r: Revision) => r.kind === drop && (r.spans.some(([from, to]) => from < end && to > pos) || r.marks.some((at) => at > pos && at < end));
    if (list.some(inside)) sections.push(pos);
  });
  const marks = list.flatMap((r) => (r.kind === 'formatChange' ? [] : r.marks.map((pos) => ({ pos, kind: r.kind as MarkedKind }))));
  marks.sort((a, b) => b.pos - a.pos || Number(a.kind === drop) - Number(b.kind === drop));
  for (const { pos, kind } of marks) {
    const { pos: at, deleted } = moved().mapResult(pos, 1);
    const rev = tr.doc.nodeAt(at)?.attrs.revMark as RevMark | null | undefined;
    if (deleted || !rev?.[kind]) continue;
    if (kind === drop && !(accept && holdsNew(doc, pos))) settleParagraphMark(tr, at, drop);
    else {
      const { [kind]: _gone, ...rest } = rev;
      tr.setNodeAttribute(at, 'revMark', Object.keys(rest).length ? rest : null);
    }
  }
  for (const pos of sections.reverse()) {
    const { pos: at, deleted } = moved().mapResult(pos, 1), node = tr.doc.nodeAt(at);
    if (deleted || node?.type.name !== 'columns') continue;
    let empty = true;
    node.descendants((child) => { empty &&= !child.isInline; return empty; });
    if (!empty) continue;
    let body = 0;
    tr.doc.forEach((child) => { if (child.type.name !== 'noteSection') body++; });
    if (body > 1) tr.delete(at, at + node.nodeSize);
    else tr.replaceWith(at, at + node.nodeSize, tr.doc.type.schema.nodes.paragraph.create());
  }
  if (!accept) for (const { pos } of marks) rejoinCut(tr, moved().map(pos, -1));
  // From the start: a block going back into a list joins the lists before it.
  const formats = list.flatMap((r) => (r.kind === 'formatChange' ? r.marks : []));
  for (const pos of formats.sort((a, b) => a - b)) settleBlockFormat(tr, moved().mapResult(pos, 1), accept);
  settleFonts(tr, doc, (pos) => moved().map(pos), accept);
  tr.doc.descendants((node, pos) => {
    if (node.isTextblock && node.attrs.revFormat && guardsOnly(tr.doc, pos) && !staysAbove(tr.doc, pos, node, true)) tr.setNodeAttribute(pos, 'revFormat', null);
    return true;
  });
  tr.setMeta(RECORDING, true);
}

// A struck row or column someone typed into stays for what is new in it.
function holdsNew(doc: PMNode, pos: number): boolean {
  const node = doc.nodeAt(pos)!, line = tableLine(node);
  if (!line) return false;
  let cells = [node];
  if (line === 'column') {
    const $pos = doc.resolve(pos), table = $pos.node(-1), start = $pos.start(-1), map = TableMap.get(table);
    const at = (row: number, col: number) => table.nodeAt(map.map[row * map.width + col])!, rows = [...Array(map.height).keys()];
    // A merged cell goes only with the last of its columns.
    const struck = (col: number) => rows.some((row) => at(row, col).attrs.colspan === 1 && !!(at(row, col).attrs.revMark as RevMark | null)?.deletion);
    const col = map.colCount(pos - start);
    cells = rows.filter((row) => {
      const { left, right } = map.findCell(map.map[row * map.width + col]);
      return right - left === 1 || [...Array(right - left).keys()].every((i) => struck(left + i));
    }).map((row) => at(row, col));
  }
  let fresh = false;
  for (const cell of cells) cell.descendants((n) => { fresh ||= n.marks.some((m) => m.type.name === 'insertion') && !n.marks.some((m) => m.type.name === 'deletion'); });
  return fresh;
}

// Puts back what each run of a format change held. Without a record it loses its direct
// formatting, as in LibreOffice after a reload (probed).
function restoreFormat(tr: Transaction, from: number, to: number): void {
  const { schema } = tr.doc.type;
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!isMarkable(node)) return true;
    const a = Math.max(pos, from), b = Math.min(pos + node.nodeSize, to);
    const change = node.marks.find((m) => m.type.name === 'formatChange');
    for (const mark of formatOf(node.marks)) tr.removeMark(a, b, mark);
    for (const old of (change?.attrs.old ?? []) as Record<string, unknown>[]) if (schema.marks[String(old.type)]) tr.addMark(a, b, schema.markFromJSON(old));
    return false;
  });
}

// Gives the cell around struck text the formula and number format it had with that text.
function restoreCell(tr: Transaction, from: number, to: number): void {
  let former: FormerCell | null = null;
  tr.doc.nodesBetween(from, to, (node) => { former ??= formerCellOf(node); });
  const $from = tr.doc.resolve(from);
  for (let d = $from.depth; former && d > 0; d--) {
    if (partOf($from.node(d)) !== 'cell') continue;
    for (const [attr, value] of Object.entries(former)) tr.setNodeAttribute($from.before(d), attr, value);
    return;
  }
}

function settleBlockFormat(tr: Transaction, { pos: at, deleted }: MapResult, accept: boolean): void {
  const node = tr.doc.nodeAt(at);
  const rev = node?.attrs.revFormat as RevFormat | null | undefined, old = rev?.old;
  if (deleted || !node || !rev) return;
  if (partOf(node)) { settleTableFormat(tr, at, accept ? null : old); return; }
  // New blocks still above it go on needing the format it has now.
  const guard = () => {
    const now = tr.doc.nodeAt(at)!;
    if (staysAbove(tr.doc, at, now)) recordBlockFormat(tr, at, tr.doc, at, { id: rev.id, author: rev.author, date: rev.date }, undefined, 'below');
  };
  if (accept || !old) { tr.setNodeAttribute(at, 'revFormat', null); guard(); return; }
  const kept = Object.fromEntries([...UNFORMATTED_ATTRS].map((k) => [k, node.attrs[k]]));
  tr.setNodeMarkup(at, tr.doc.type.schema.nodes[old.type], { ...old.attrs, ...kept, revFormat: null });
  if (old.edge === 'cut') {
    for (let d = tr.doc.resolve(at).depth; d > 0; d--) {
      const $at = tr.doc.resolve(at), before = $at.before(d);
      if (LISTS.has($at.node(d).type.name) && $at.pos === $at.start(d) + 1 && tr.doc.resolve(before).nodeBefore?.type === $at.node(d).type) { tr.join(before); return; }
    }
    return;
  }
  if (!sameLists(old.list, listChain(tr.doc, at)) || (old.list?.length && inBareItem(tr.doc, at))) restoreLists(tr, at, old.list!);
  else guard();
}

// Takes the record off a table, row or cell, and with `old` what it says back on.
function settleTableFormat(tr: Transaction, at: number, old: BlockFormat | null | undefined): void {
  if (!old) { tr.setNodeAttribute(at, 'revFormat', null); return; }
  const node = tr.doc.nodeAt(at)!, type = tr.doc.type.schema.nodes[old.type], defaults = defaultsOf(node);
  const back = Object.fromEntries(Object.entries(old.attrs).filter(([k]) => k in defaults && !UNFORMATTED_TABLE.has(k)).map(([k, v]) => [k, v ?? defaults[k]]));
  tr.setNodeMarkup(at, type && partOf(type.create()) === partOf(node) ? type : null, { ...node.attrs, ...back, revFormat: null });
  if (old.span) mergeBack(tr, at, old.span);
}

// Whether row or column `i` of a table is still a pending insertion, which a record's span leaves out.
function pendingLine(table: PMNode, map: TableMap, line: 'row' | 'column', i: number): boolean {
  const inserted = (node: PMNode) => !!(node.attrs.revMark as RevMark | null)?.insertion;
  if (line === 'row') return inserted(table.child(i));
  return Array.from({ length: map.height }, (_, row) => table.nodeAt(map.map[row * map.width + i])!).some((cell) => cell.attrs.colspan === 1 && inserted(cell));
}

// Merges the cell at `at` with those a paste split off it, with what is still in them.
function mergeBack(tr: Transaction, at: number, [cols, rows]: [number, number]): void {
  const $at = tr.doc.resolve(at), table = $at.node(-1), start = $at.start(-1), map = TableMap.get(table);
  const { left, top } = map.findCell(at - start);
  const reach = (line: 'row' | 'column', from: number, count: number, size: number) => {
    let end = from;
    for (let left = count; left > 0 && end < size; end++) if (!pendingLine(table, map, line, end)) left--;
    return end;
  };
  const right = reach('column', left, cols, map.width), bottom = reach('row', top, rows, map.height);
  const others = map.cellsInRect({ left, top, right, bottom }).filter((pos) => pos !== at - start);
  if (others.some((pos) => { const r = map.findCell(pos); return r.left < left || r.top < top || r.right > right || r.bottom > bottom; })) return;
  const widths = Array.from({ length: right - left }, (_, i) => {
    const pos = map.map[top * map.width + left + i];
    return (table.nodeAt(pos)!.attrs.colwidth as number[] | null)?.[left + i - map.findCell(pos).left];
  });
  const cells = others.map((pos) => table.nodeAt(pos)!), first = tr.steps.length;
  for (const pos of [...others].reverse()) tr.delete(start + pos, start + pos + table.nodeAt(pos)!.nodeSize);
  const here = tr.mapping.slice(first).map(at, 1);
  tr.setNodeMarkup(here, null, { ...tr.doc.nodeAt(here)!.attrs, colspan: right - left, rowspan: bottom - top, colwidth: widths.every((w) => w) ? widths : null });
  for (const cell of cells) {
    if (cell.childCount === 1 && !cell.firstChild!.content.size) continue;
    // An inserted text's paragraph goes with it: the mark before it does.
    const now = tr.doc.nodeAt(here)!, end = here + now.nodeSize - 1, insertion = wholly(cell, 'insertion');
    if (insertion && now.lastChild!.isTextblock) tr.setNodeAttribute(end - now.lastChild!.nodeSize, 'revMark', { ...now.lastChild!.attrs.revMark, insertion });
    tr.insert(end, cell.content);
  }
}

// Takes the block at `pos` out of its lists and back into `levels`, inside the lists beside it.
function restoreLists(tr: Transaction, pos: number, levels: ListLevel[]): void {
  const { nodes } = tr.doc.type.schema, start = tr.steps.length;
  const here = () => tr.mapping.slice(start).map(pos, 1);
  const rangeAt = (at: number) => {
    const $at = tr.doc.resolve(at);
    return new NodeRange($at, tr.doc.resolve(at + tr.doc.nodeAt(at)!.nodeSize), $at.depth);
  };
  while (listChain(tr.doc, here()).length) {
    const range = rangeAt(here()), target = liftTarget(range);
    if (target == null) return;
    tr.lift(range, target);
  }
  // What the block leaves of a numbered list after it counts on, as it did in one list.
  const after = here() + tr.doc.nodeAt(here())!.nodeSize, { nodeBefore: a } = tr.doc.resolve(here()), b = tr.doc.nodeAt(after);
  if (a?.type.name === 'orderedList' && b?.type === a.type && !b.attrs.continueNumbering) tr.setNodeAttribute(after, 'continueNumbering', true);
  if (!levels.length) return;
  tr.wrap(rangeAt(here()), levels.flatMap((l) => [{ type: nodes[l.type], attrs: l.attrs }, { type: nodes.listItem }]));
  const sameBeside = (a: PMNode | null | undefined, b: PMNode | null | undefined) => !!a && !!b && a.type === b.type;
  // Inner levels join the list and item before them; the block's own item stays its own.
  const first = tr.doc.resolve(here()).depth - levels.length * 2 + 1;
  for (let d = first; d < first + levels.length * 2 - 1; d++) {
    const $at = tr.doc.resolve(here()), at = $at.before(d);
    if (sameBeside(tr.doc.resolve(at).nodeBefore, $at.node(d))) tr.join(at);
  }
  for (let d = tr.doc.resolve(here()).depth - 1; d > 0; d--) {
    const $at = tr.doc.resolve(here());
    if (!LISTS.has($at.node(d).type.name)) continue;
    const at = $at.after(d);
    if (sameBeside(tr.doc.resolve(at).nodeAfter, $at.node(d))) tr.join(at);
  }
  rejoinCut(tr, here());
}

// Rejoins at `pos` and up from it what a removed block cut: an item starting with a list is
// the rest of the item before it, and of lists that meet, the second part of the first.
// Columns cut in two that would go on into each other are one again.
function rejoinCut(tr: Transaction, pos: number): void {
  const start = tr.steps.length, $pos = tr.doc.resolve(pos), points = [pos];
  for (let d = $pos.depth; d > 0; d--) if (LIST_NODES.has($pos.node(d).type.name) || $pos.node(d).type.name === 'columns') points.push($pos.after(d));
  for (const point of points) {
    const at = tr.mapping.slice(start).map(point), { nodeBefore: a, nodeAfter: b } = tr.doc.resolve(at);
    if (!a || !b || a.type !== b.type) continue;
    if (a.type.name === 'columns' && sameColumns(a.attrs, b.attrs) && !opensSection(b) && !b.firstChild!.attrs.joinPrev) { tr.join(at); continue; }
    const opensWithList = (a.type.name === 'listItem' && !b.firstChild!.isTextblock)
      || (LISTS.has(a.type.name) && !b.firstChild!.firstChild!.isTextblock);
    if (opensWithList || cutList(tr.doc, at)) rejoinList(tr, at);
  }
}

// Takes a mark out for the review. A block whose text all goes by changes still pending goes
// with its format, as it would once they are settled: the next one's stands for both.
function settleParagraphMark(tr: Transaction, pos: number, drop: MarkedKind): void {
  const doc = tr.doc, block = doc.nodeAt(pos)!, undoing = drop === 'insertion';
  const next = hasParagraphMark(block) ? nextParagraph(doc, pos + block.nodeSize - 1) : null;
  let pending = next !== null && block.content.size > 0 && !(undoing && keepsFirst(doc, pos));
  if (pending) block.forEach((node) => { pending &&= node.marks.some((m) => m.type.name === drop); });
  removeParagraphMark(tr, pos, undoing);
  if (!pending) return;
  const { type, attrs } = doc.resolve(next!).parent;
  if (sameLists(listChain(doc, pos), listChain(doc, next! - 1))) tr.setNodeMarkup(pos, type, attrs);
}

// Whether `second` is what an Enter in `first` opened: a page break or a box stays above the
// cut, all else passes on. An Enter taken back leaves the block that was there.
const ABOVE_CUT = /^(breakBefore|sectionBreak|joinPrev|backgroundColor|border.*|dropCap|hiddenMark|markRun)$/;
function splitFrom(first: PMNode, second: PMNode): boolean {
  return first.type === second.type && Object.keys(first.attrs).every((k) =>
    k === 'revMark' || k === 'revFormat' || k === 'revFont' || (second.attrs[k] == null && ABOVE_CUT.test(k)) || second.attrs[k] === first.attrs[k]);
}

// Whether the mark of the block at `pos` taken back leaves that block, with the text behind it.
// An Enter opens the block right below, with nothing around it to tear. A record on that
// block has to stay with it, as rejecting it brings the format back.
function keepsFirst(doc: PMNode, pos: number): boolean {
  const block = doc.nodeAt(pos)!, end = pos + block.nodeSize - 1, next = nextParagraph(doc, end);
  const nextBlock = next === end + 2 ? doc.resolve(next).parent : null;
  return !!nextBlock && !nextBlock.attrs.revFormat && (!nextBlock.content.size || splitFrom(block, nextBlock));
}

// A paragraph mark gone for good, as LibreOffice does it (probed): a block left empty goes
// and the next stays as it is; else the next one's text joins it, under the first block's
// format and the second's mark. Where nothing follows, the block just loses its mark.
function removeParagraphMark(tr: Transaction, pos: number, undoing = false): void {
  const block = tr.doc.nodeAt(pos)!, end = pos + block.nodeSize - 1;
  const line = tableLine(block);
  if (line) { removeTableLine(tr, pos, line, undoing); return; }
  const next = nextParagraph(tr.doc, end), $pos = tr.doc.resolve(pos);
  // Past the lists that hold only it: a list item alone in a cell can go with its list.
  let depth = $pos.depth;
  while (depth > 0 && LIST_NODES.has($pos.node(depth).type.name) && $pos.node(depth).childCount === 1) depth--;
  const halves = undoing && keepsFirst(tr.doc, pos);
  if (!block.content.size && !halves && (next !== null || $pos.node(depth).childCount > 1)) {
    tr.deleteRange(pos, pos + block.nodeSize);
    return;
  }
  const taken = next === null ? null : tr.doc.resolve(next).parent.attrs.revMark;
  const before = tr.steps.length;
  if (next !== null) joinText(tr, end, next);
  tr.setNodeAttribute(pos, 'revMark', tr.steps.length > before ? taken ?? null : null);
}

// The blocks nothing of which is left once a kind of change is out: all their text belongs
// to it, and so does a paragraph mark on either end. The page drops them in a view that
// hides the kind; a block with text left beside such a mark stays a block of its own.
// A note goes with its anchor.
export function goneBlocks(doc: PMNode): { pos: number; size: number; kind: RevisionKind }[] {
  const out: { pos: number; size: number; kind: RevisionKind }[] = [];
  const goneNotes = new Set<string>();
  let before: RevMark | null = null;
  doc.descendants((node, pos) => {
    const line = tableLine(node);
    if (line) for (const kind of KINDS) {
      if ((node.attrs.revMark as RevMark | null)?.[kind]) out.push({ pos, size: node.nodeSize, kind });
    }
    if (node.type.name === 'noteRef') for (const m of node.marks) goneNotes.add(`${m.type.name} ${node.attrs.id}`);
    if (node.type.name === 'note') for (const kind of KINDS) {
      if (goneNotes.has(`${kind} ${node.attrs.id}`)) out.push({ pos, size: node.nodeSize, kind });
    }
    if (!hasParagraphMark(node)) return true;
    const rev = node.attrs.revMark as RevMark | null;
    for (const kind of KINDS) {
      let all = !!(rev?.[kind] ?? before?.[kind]);
      node.forEach((child) => { all &&= child.marks.some((m) => m.type.name === kind); });
      if (all) out.push({ pos, size: node.nodeSize, kind });
    }
    before = rev;
    return true;
  });
  return out;
}

// Every piece of each change takes the comment. A mark of this kind excludes nothing, so the
// old one has to go first, and a mark step does not reach a text box.
function writeComment(tr: Transaction, list: Revision[], comment: string): void {
  const value = comment || null;
  for (const r of list) {
    if (r.kind === 'formatChange') for (const pos of r.marks) {
      const format = tr.doc.nodeAt(pos)!.attrs.revFormat as RevFormat;
      tr.setNodeAttribute(pos, 'revFormat', { ...format, comment: value ?? undefined });
    } else for (const pos of r.marks) {
      const rev = tr.doc.nodeAt(pos)!.attrs.revMark as RevMark;
      tr.setNodeAttribute(pos, 'revMark', { ...rev, [r.kind]: { ...rev[r.kind], comment: value ?? undefined } });
    }
    for (const [from, to] of r.spans) tr.doc.nodesBetween(from, to, (node, pos) => {
      const old = node.marks.find((m) => m.type.name === r.kind);
      if (!old) return true;
      const mark = old.type.create({ ...old.attrs, comment: value });
      if (node.isLeaf || node.isText) tr.removeMark(pos, pos + node.nodeSize, old).addMark(pos, pos + node.nodeSize, mark);
      else tr.setNodeMarkup(pos, null, node.attrs, mark.addToSet(old.removeFromSet(node.marks)));
      return !node.isLeaf && !node.isText;
    });
  }
  tr.setMeta(RECORDING, true);
}

/** The document with one change's comment written. */
export function commentedDoc(doc: PMNode, id: string, comment: string): PMNode {
  const tr = EditorState.create({ doc }).tr;
  writeComment(tr, withIds(revisions(doc), id), comment);
  return tr.doc;
}

/** The document with the changes named, or every one, accepted or rejected. */
export function settledDoc(doc: PMNode, accept: boolean, id?: string | string[]): PMNode {
  const { tr } = EditorState.create({ doc });
  if (id == null) settleEverything(tr, accept);
  else apply(tr, withIds(revisions(doc), id), accept);
  return tr.doc;
}

/** The document as a view hiding one kind of change shows it, with a range carried over. */
export function settledRange(doc: PMNode, accept: boolean, from: number, to: number): { doc: PMNode; from: number; to: number } {
  const state = EditorState.create({ doc }), tr = state.tr;
  settleEverything(tr, accept);
  const start = tr.mapping.map(from);
  return { doc: tr.doc, from: start, to: Math.max(start, tr.mapping.map(to, -1)) };
}

/** The text of a node as accepting would leave it: what a value or a sort key reads. */
export function liveText(node: PMNode): string {
  let out = '';
  node.descendants((child) => { if (child.isText && !child.marks.some((m) => m.type.name === 'deletion')) out += child.text; });
  return out;
}

/** The block's text before `$pos`, offsets kept: struck runs and atoms are no characters of it. */
export function typedText($pos: ResolvedPos): string {
  let out = '';
  $pos.parent.forEach((child, offset) => {
    const size = Math.min(child.nodeSize, $pos.parentOffset - offset);
    if (size <= 0) return;
    const hidden = !child.isText || child.marks.some((m) => m.type.name === 'deletion');
    out += hidden ? '\uFFFC'.repeat(size) : child.text!.slice(0, size);
  });
  return out;
}

// A row or column gone for good; with its last one the table goes.
function removeTableLine(tr: Transaction, pos: number, line: 'row' | 'column', undoing = false): void {
  const $pos = tr.doc.resolve(pos), depth = line === 'row' ? $pos.depth : $pos.depth - 1;
  const table = $pos.node(depth), tableStart = $pos.start(depth), map = TableMap.get(table);
  if ((line === 'row' ? map.height : map.width) === 1) {
    const at = $pos.before(depth);
    tr.delete(at, $pos.after(depth));
    if (undoing && cutList(tr.doc, at)) rejoinList(tr, at);
    return;
  }
  const rect = { map, table, tableStart, left: 0, top: 0, right: 0, bottom: 0 };
  if (line === 'row') removeRow(tr, rect, $pos.index(depth));
  else removeColumn(tr, rect, map.colCount(pos - tableStart));
  resetOuterLines(tr, table, tableStart - 1, line);
}

// Whether a block's last line has something of its own at its end, a text or an inline object
// rather than a line break or a frame the text runs round.
function endsInLine(block: PMNode): boolean {
  const last = block.lastChild;
  return !!last && last.type.name !== 'hardBreak' && !floats(last.type.name, last.attrs);
}

export const TrackChanges = Extension.create<{ recording: () => boolean; author: () => string; plain: () => boolean; locked: () => boolean; shown: (r: Revision) => boolean; filterKey: () => string }, { instead: Transaction | null }>({
  name: 'trackChanges',

  addOptions() {
    return { recording: () => false, author: () => '', plain: () => false, locked: () => false, shown: () => true, filterKey: () => '' };
  },

  addStorage() { return { instead: null }; },

  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor: { state, view } }) => {
        if (!this.options.recording() || this.options.locked()) return false;
        const end = markOverColumns(state), { from } = state.selection;
        if (end === null) return false;
        const tr = state.tr, author = this.options.author();
        markDeleted(tr, end, from, adjacentDeletion(state.doc, end, from, author) ?? revisionAttrs(author));
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(end, -1))).setMeta(RECORDING, true).scrollIntoView());
        return true;
      },
    };
  },

  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'tableRow', 'tableCell', 'tableHeader'],
      attributes: {
        revMark: {
          default: null,
          keepOnSplit: false,
          parseHTML: (el: HTMLElement) => {
            try { return JSON.parse(el.getAttribute('data-rev-mark') ?? 'null'); } catch { return null; }
          },
          renderHTML: (a: Record<string, unknown>) => (a.revMark ? { 'data-rev-mark': JSON.stringify(a.revMark) } : {}),
        },
      },
    }, {
      types: ['paragraph', 'heading', 'table', 'tableRow', 'tableCell', 'tableHeader'],
      attributes: {
        // Both halves of a split block were the block that changed.
        revFormat: {
          default: null,
          parseHTML: (el: HTMLElement) => {
            try { return JSON.parse(el.getAttribute('data-rev-format') ?? 'null'); } catch { return null; }
          },
          renderHTML: (a: Record<string, unknown>) => (a.revFormat ? { 'data-rev-format': JSON.stringify(a.revFormat) } : {}),
        },
      },
    }];
  },

  addCommands() {
    const open = () => !this.options.locked();
    // Settling is an undo step of its own, however soon it follows the edit it settles.
    return {
      acceptRevisions: (all = false) => ({ state, tr, dispatch }) => {
        const list = targets(state, all);
        if (!list.length || !open()) return false;
        if (dispatch) { closeGroup(tr); if (all) settleEverything(tr, true); else apply(tr, list, true); }
        return true;
      },
      rejectRevisions: (all = false) => ({ state, tr, dispatch }) => {
        const list = targets(state, all);
        if (!list.length || !open()) return false;
        if (dispatch) { closeGroup(tr); if (all) settleEverything(tr, false); else apply(tr, list, false); }
        return true;
      },
      acceptRevision: (id) => ({ state, tr, dispatch }) => open() && byId(state, tr, dispatch, id, true),
      rejectRevision: (id) => ({ state, tr, dispatch }) => open() && byId(state, tr, dispatch, id, false),
      commentRevision: (id, comment) => ({ state, tr, dispatch }) => {
        const list = withIds(revisions(state.doc), id);
        if (list.length && dispatch) writeComment(tr, list, comment);
        return list.length > 0;
      },
    };
  },

  // An edit the filter turned down follows at once as its recorded form, so what reads the
  // document or dispatches again right after an edit finds it there.
  dispatchTransaction({ transaction, next }) {
    this.storage.instead = null;
    next(transaction);
    const { instead } = this.storage;
    this.storage.instead = null;
    if (instead) this.editor.view.dispatch(instead);
  },

  addProseMirrorPlugins() {
    const options = this.options;
    // The mark cannot know the document's other authors, so the colour is a decoration
    // (`authorColors`). Cached on the doc — the walk is the whole document, and this runs
    // on every view update.
    let cache: { doc: PMNode; plain: boolean; palette: string; filter: string; set: DecorationSet } | null = null;
    // An IME composes over a selection in place: that composition's steps (ProseMirror's
    // `composition` meta) pass unrecorded, and once it ends what it took out of the selection
    // (`kept` is the rest) goes back struck through, in the same history event.
    let composed: { pos: number; slice: Slice; kept: [number, number]; id: unknown; changed: boolean } | null = null;
    const settle = (view: EditorView) => {
      if (!composed || view.composing) return;
      const { pos, slice, kept: [from, to], id, changed } = composed;
      composed = null;
      if (!changed || to - from === slice.size) return;
      const tr = view.state.tr;
      if (to > from) tr.delete(from, to);
      const at = tr.mapping.map(pos, -1);
      tr.insert(at, slice.content);
      markDeleted(tr, at, at + slice.size, revisionAttrs(options.author()));
      view.dispatch(tr.setMeta(RECORDING, true).setMeta('composition', id));
    };
    // It begins inside its insertion, so recording the first letter redraws nothing under it. A
    // selection over several blocks is struck first and written before, not behind: the browser
    // counts the composed text's place from where the selection began.
    const composeInserted = (view: EditorView) => {
      const { state } = view, author = options.author();
      const { insertion } = state.schema.marks;
      const struck = state.selection.empty ? null : markPureDelete(state.tr.deleteSelection(), state, author);
      if (!state.selection.empty && !struck) return;
      const tr = struck ?? state.tr;
      if (struck) tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(state.selection.from, -1)))).setMeta(RECORDING, true);
      const { $from } = tr.selection, marks = (struck ? null : state.storedMarks) ?? $from.marks();
      const own = adjacentInsertion(tr.doc, $from.pos, author) ?? revisionAttrs(author);
      const wanted = insertion.create(own).addToSet(marks.filter((m) => !['insertion', 'deletion', 'formatChange'].includes(m.type.name)));
      if (struck || state.storedMarks || !PMMark.sameSet(wanted, $from.marks())) view.dispatch(tr.setStoredMarks(wanted));
    };
    return [
      new Plugin({
        key: new PluginKey('revisionVersions'),
        appendTransaction: (trs, _old, state) => {
          if (!trs.some((t) => t.docChanged && t.getMeta(ySyncPluginKey))) return null;
          const tr = state.tr;
          return mergeRevisionVersions(tr) ? tr : null;
        },
      }),
      new Plugin({
        // A document without changes keeps none through steps that add none, so typing
        // there never walks it for its revisions: they are known to be none.
        state: {
          init: () => null,
          apply(tr, _value, old) {
            if (tr.docChanged && !revisions(old.doc).length && !tr.steps.some(addsReview)) revisionsOf.set(tr.doc, []);
            return null;
          },
        },
        props: {
          decorations(state) {
            // A document with no change carries no revision mark either, so nothing is gone.
            if (!revisions(state.doc).length) return DecorationSet.empty;
            // `plain` and the palette are in the key: a display mode, or an author elsewhere
            // in the document, changes what this draws without touching this doc.
            const plain = options.plain(), colors = authorColors(state.doc), palette = [...colors.keys()].join('\n');
            const filter = options.filterKey();
            if (cache?.doc === state.doc && cache.plain === plain && cache.palette === palette && cache.filter === filter) return cache.set;
            const list = plain ? [] : revisions(state.doc);
            const gone = goneBlocks(state.doc).map(({ pos, size, kind }) => Decoration.node(pos, pos + size, { class: `pm-gone-${kind}` }));
            const set = DecorationSet.create(state.doc, gone.concat(list.flatMap((r) => {
              // A change the view filter leaves out reads as accepted: its insertion plain, its deletion gone.
              if (filter && !options.shown(r)) return r.kind === 'formatChange' ? []
                : r.spans.map(([from, to]) => Decoration.inline(from, to, { class: r.kind === 'insertion' ? 'pm-off-ins' : 'pm-off-del' }));
              const cls = `pm-rev-${r.kind === 'insertion' ? 'ins' : 'del'}${r.moved ? ' pm-rev-move' : ''}`, color = authorColor(colors, r.author);
              if (r.kind === 'formatChange') return [
                ...r.spans.map(([from, to]) => Decoration.inline(from, to, { class: 'pm-rev-format', style: `--rev-color: ${color}` })),
                ...r.marks.map((pos) => Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { class: 'pm-block-format', style: `--rev-color: ${color}` })),
              ];
              return [
                ...r.spans.map(([from, to]) => Decoration.inline(from, to, { class: cls, style: `color: ${color}; --rev-color: ${color}` })),
                // A widget factory: a split view draws the decoration twice.
                ...r.marks.map((pos) => (tableLine(state.doc.nodeAt(pos)!) ? Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { class: `pm-line-${r.kind}`, style: `--rev-color: ${color}` }) : Decoration.widget(pos + state.doc.nodeAt(pos)!.nodeSize - 1, () => {
                  const el = document.createElement('span');
                  el.className = `pm-para-mark ${cls}${endsInLine(state.doc.nodeAt(pos)!) ? ' line-held' : ''}`;
                  el.style.color = color;
                  el.style.setProperty('--rev-color', color);
                  return el;
                }, { side: -1, key: `${r.kind}${pos}${color}${endsInLine(state.doc.nodeAt(pos)!)}` }))),
              ];
            })));
            cache = { doc: state.doc, plain, palette, filter, set };
            return set;
          },
        },
      }),
      new Plugin({
        key: RECORDING,
        props: {
          // A copy is text, not a change: it holds what the view reads as the document.
          transformCopied: (slice) => copiedSlice(slice, markupView().hideInsertions),
          handleDOMEvents: {
            compositionstart: (view) => {
              settle(view);
              const sel = view.state.selection;
              if (!options.recording()) return false;
              if (sel.empty || !inlineOnly(view.state.doc, sel.from, sel.to)) { if (redrawDoubles) composeInserted(view); return false; }
              composed = { pos: sel.from, slice: view.state.doc.slice(sel.from, sel.to), kept: [sel.from, sel.to], id: null, changed: false };
              return false;
            },
            // After ProseMirror has read the composition's last change (a microtask).
            compositionend: (view) => { setTimeout(() => settle(view)); return false; },
          },
        },
        // Typing is intercepted here rather than by a keymap: every path that inserts
        // text — a paste, an input rule, a drop — goes through appendTransaction, and
        // each would otherwise need its own hook.
        appendTransaction: (transactions, oldState, newState) => {
          if (composed) for (const t of transactions) {
            composed.pos = t.mapping.map(composed.pos, -1);
            for (const map of t.mapping.maps) composed.kept = keptThrough(map, composed.kept);
          }
          if (!transactions.some((t) => t.docChanged)) return null;
          // Our own accept/reject and the mark pass below must not recurse, and undo/redo
          // restore a recorded state: the history carries the marks along.
          if (transactions.some((t) => t.getMeta(UNRECORDED) || fromHistory(t))) return null;
          const tr = newState.tr;
          if (transactions.some((t) => t.getMeta(RECORDING))) {
            // A table style paints the cells again after a recorded paste.
            if (options.recording()) recordTableFormats(tr, transactions, revisionAttrs(options.author()));
            return tr.steps.length ? tr.setMeta(RECORDING, true) : null;
          }
          keepRecords(tr, transactions);
          recordMerged(tr, oldState.selection);
          if (!options.recording()) return tr.steps.length ? tr.setMeta(RECORDING, true) : null;
          const ranges = insertedRanges(transactions);
          const author = options.author(), fresh = revisionAttrs(author);
          const { insertion, deletion, formatChange } = newState.schema.marks;
          const composing = transactions.some((t) => t.getMeta('composition') != null);
          const moving = transactions.some(moves);
          for (const [from, to] of ranges) {
            // Anything freshly in the document is this author's insertion — never struck
            // through or another's, which typing inside such a run would inherit. Typing
            // joins the run it continues, so a sentence is one change.
            const attrs = (moving && movedOn(tr.doc, from, to, author)) || (composing && ownInsertion(tr.doc.nodeAt(from), author)) || (adjacentInsertion(tr.doc, from, author) ?? fresh);
            tr.removeMark(from, to, deletion).removeMark(from, to, insertion).removeMark(from, to, formatChange);
            markRange(tr, from, to, insertion.create(attrs));
            markInsertedParagraphs(tr, from, to, attrs);
            if (!transactions.some((t) => t.getMeta('uiEvent') || t.getMeta('paste'))) takeLiveLink(tr, from, to);
          }
          markInsertedLines(tr, ranges, fresh);
          recordTails(tr, transactions, fresh);
          recordFormats(tr, transactions, fresh);
          guardTails(tr, transactions, fresh);
          recordLinks(tr, transactions, fresh);
          // In the history with the edit it marks, so undo and redo take both together.
          return tr.steps.length ? tr.setMeta(RECORDING, true) : null;
        },

        // A deletion must not reach the document: mark the range instead. Text already
        // marked as the author's own insertion is simply removed, which is what both
        // word processors do.
        filterTransaction: (tr, state) => {
          if (!options.recording() || tr.getMeta(RECORDING) || tr.getMeta(UNRECORDED) || !tr.docChanged || fromHistory(tr) || rebuilds(tr)) return true;
          // A plugin's repair after an edit (the notes' own section, say) is no edit of
          // the user's; replayed, the repair would run again on the replay, without end.
          // It is filtered against the state the edit made, not the view's.
          if (state !== this.editor.view.state) return true;
          const composition = tr.getMeta('composition');
          if (composed && composition != null && (composed.id ?? composition) === composition) {
            composed.id = composition;
            composed.changed = true;
            return true;
          }
          const author = options.author();
          // A rule rewrites text with no change to show for it: only new text may go that
          // way (see autolink), everything else stays what was typed.
          const rule = state.plugins.find((p) => p.spec.isInputRules);
          const typed = rule && (tr.getMeta(rule) as { from: number; to: number; text: string } | undefined);
          if (typed && takesOthers(tr, author)) {
            this.storage.instead = state.tr.insertText(typed.text, typed.from, typed.to);
            return false;
          }
          // Taking back one's own pending text goes as it is (appendTransaction marks what
          // replaces it): a replay would break an IME's running composition.
          if (ownOnly(tr, author)) return true;
          const marked = markJoin(tr, state, author) ?? strikeRows(tr, state, author) ?? pasteCells(tr, state, author) ?? editCells(tr, state, author) ?? replayFittedDrop(tr, state, author) ?? replaceCutTable(tr, state, author) ?? replayTracked(tr, state, author)
            ?? replaceSelection(tr, state, author) ?? markPureDelete(tr, state, author) ?? (tr.getMeta('uiEvent') === 'paste' ? strikeSelection(tr, state, author) : null);
          // What passes and removes content only moves or rebuilds it (a sort, merged
          // cells): its output is no insertion either. A paste may reopen the block it goes into.
          if (!marked) { if (removes(tr) && tr.getMeta('uiEvent') !== 'paste') tr.setMeta(MOVED, true); return true; }
          const safe = keepsEdit(tr, marked, state) ? marked : strikeSelection(tr, state, author);
          if (!safe) { console.error('Recording would lose this edit: it passes unrecorded.'); return true; }
          guardTails(safe, [safe], revisionAttrs(author));
          carryMeta(tr, safe);
          // Text an edit leaves selected stays so with what is struck in it: a case cycled on.
          const held = tr.selection, back = tr.mapping.invert();
          if (held instanceof TextSelection && !held.empty && safe.selection.empty) {
            const [from, to] = [safe.mapping.map(back.map(held.from, -1), -1), safe.mapping.map(back.map(held.to, 1), 1)];
            safe.setSelection(TextSelection.between(safe.doc.resolve(from), safe.doc.resolve(to)));
          }
          this.storage.instead = safe.setMeta(RECORDING, true);
          return false;
        },
      }),
    ];
  },
});

// `slice` as settling it would leave it, with no record of the changes. Taken wholly from
// what settling removes (a struck word selected to reuse it), the text stays.
export function copiedSlice(slice: Slice, original: boolean): Slice {
  const gone = original ? 'insertion' : 'deletion';
  const markup = new Set(['insertion', 'deletion', 'formatChange']);
  const clean = (fragment: Fragment, drop: boolean): Fragment => {
    const out: PMNode[] = [];
    fragment.forEach((node) => {
      if (drop && node.isInline && node.marks.some((m) => m.type.name === gone)) return;
      const marks = node.marks.filter((m) => !markup.has(m.type.name));
      const attrs = { ...node.attrs };
      const mark = drop && hasParagraphMark(node) && !!(node.attrs.revMark as RevMark | null)?.[gone];
      for (const key of ['revMark', 'revFormat']) if (key in attrs) attrs[key] = null;
      const content = clean(node.content, drop);
      if (mark && !content.size) return;
      if (mark) attrs.revMark = node.attrs.revMark;
      // An item all of whose text is gone goes with it; a cell keeps an empty paragraph.
      if (!content.size && node.content.size && LIST_NODES.has(node.type.name)) return;
      out.push(node.isText ? node.mark(marks) : (!node.isTextblock && node.type.createAndFill(attrs, content, marks)) || node.type.create(attrs, content, marks));
    });
    return Fragment.fromArray(out);
  };
  let live = false;
  slice.content.descendants((node) => { live ||= node.isInline && !node.marks.some((m) => m.type.name === gone); });
  // What went may have been what an open side reached into.
  const content = joinGone(clean(slice.content, live)), open = Slice.maxOpen(content);
  return new Slice(content, Math.min(slice.openStart, open.openStart), Math.min(slice.openEnd, open.openEnd));
}

// Joins the blocks of a copy whose paragraph mark is gone (still on them) with the next one.
function joinGone(content: Fragment): Fragment {
  const marks: number[] = [];
  content.descendants((node, pos) => { if (node.isTextblock && node.attrs.revMark) marks.push(pos); return !node.isTextblock; });
  const first = content.firstChild;
  if (!marks.length || first!.type.spec.tableRole === 'row' || tableLine(first!) === 'column') return content;
  const { nodes, topNodeType } = first!.type.schema, items = first!.type.name === 'listItem', depth = items ? 1 : 0;
  const { tr } = EditorState.create({ doc: topNodeType.create(null, items ? nodes.bulletList.create(null, content) : content) });
  for (const pos of marks.reverse()) {
    const at = pos + depth, end = at + tr.doc.nodeAt(at)!.nodeSize - 1, next = nextParagraph(tr.doc, end);
    if (next !== null) joinText(tr, end, next);
    tr.setNodeAttribute(at, 'revMark', null);
  }
  return items ? tr.doc.firstChild!.content : tr.doc.content;
}

/** A range's text as a copy of it reads: what a dialog or a request takes from a selection. */
export function shownRange(doc: PMNode, from: number, to: number, block = '\n', leaf = ''): string {
  const { content } = copiedSlice(doc.slice(from, to), markupView().hideInsertions);
  return content.textBetween(0, content.size, block, leaf);
}

// What a mark step reaches: text and inline atoms.
const isMarkable = (node: PMNode) => node.isInline && node.isAtom;

// Neither format records a link as formatting, so text whose link an edit sets, changes or
// takes off is struck with the old one, and stands behind it as new text with the other. Text
// struck already keeps the link it had.
function recordLinks(tr: Transaction, transactions: readonly Transaction[], attrs: RevisionAttrs): void {
  const { link, bookmark, insertion, deletion, formatChange } = tr.doc.type.schema.marks;
  const onLink = (s: Step): s is AddMarkStep | RemoveMarkStep => (s instanceof AddMarkStep || s instanceof RemoveMarkStep) && s.mark.type === link;
  const was = new Map<number, readonly PMMark[]>();
  transactions.forEach((t, ti) => {
    // A renamed bookmark takes the links to it along.
    if (t.getMeta('appendedTransaction') || rebuilds(t) || t.steps.some((s) => (s instanceof AddMarkStep || s instanceof RemoveMarkStep) && s.mark.type === bookmark)) return;
    t.steps.forEach((step, i) => {
      if (!onLink(step)) return;
      const onward = [t.mapping.slice(i), ...transactions.slice(ti + 1).map((u) => u.mapping), tr.mapping];
      t.docs[i].nodesBetween(step.from, step.to, (node, pos) => {
        if (!node.isText) return true;
        for (let p = Math.max(pos, step.from); p < Math.min(pos + node.nodeSize, step.to); p++) {
          const at = onward.reduce((q, m) => m.map(q, 1), p);
          if (!was.has(at)) was.set(at, node.marks);
        }
        return false;
      });
    });
  });
  if (!was.size) return;
  const runs: { from: number; to: number; old: PMNode[] }[] = [], linkOf = (marks: readonly PMMark[]) => marks.filter((m) => m.type === link);
  const at = [...was.keys()].sort((a, b) => a - b);
  tr.doc.nodesBetween(at[0], at[at.length - 1] + 1, (node, pos) => {
    if (!node.isText) return true;
    if (node.marks.some((m) => m.type === deletion)) {
      for (let k = 0; k < node.nodeSize; k++) if (was.has(pos + k)) {
        tr.removeMark(pos + k, pos + k + 1, link);
        for (const old of linkOf(was.get(pos + k)!)) tr.addMark(pos + k, pos + k + 1, old);
      }
      return false;
    }
    if (node.marks.some((m) => (m.type === insertion && m.attrs.author === attrs.author))) return false;
    for (let k = 0; k < node.nodeSize; k++) {
      const marks = was.get(pos + k), last = runs[runs.length - 1];
      if (!marks || PMMark.sameSet(linkOf(marks), linkOf(node.marks))) continue;
      const piece = tr.doc.type.schema.text(node.text![k], deletion.create(attrs).addToSet(marks)), end = last?.old[last.old.length - 1];
      if (last?.to !== pos + k) runs.push({ from: pos + k, to: pos + k + 1, old: [piece] });
      else {
        last.to++;
        if (PMMark.sameSet(end!.marks, piece.marks)) last.old[last.old.length - 1] = tr.doc.type.schema.text(end!.text! + piece.text!, end!.marks);
        else last.old.push(piece);
      }
    }
    return false;
  });
  for (const { from, to, old } of runs.reverse()) {
    tr.removeMark(from, to, formatChange).removeMark(from, to, insertion).addMark(from, to, insertion.create(attrs));
    tr.insert(from, old);
  }
}

// Text typed beside text struck with the link an edit changed takes that link from it, where
// with the edit accepted it would take the one of the text before it, or else of the new text.
function takeLiveLink(tr: Transaction, from: number, to: number): void {
  const { link, insertion, deletion } = tr.doc.type.schema.marks, $from = tr.doc.resolve(from);
  if (to > $from.end() || !$from.parent.isTextblock) return;
  const linksOf = (node?: PMNode) => (node?.marks ?? []).filter((m) => m.type === link);
  const struck = (node: PMNode) => node.marks.find((m) => m.type === deletion)?.attrs.id as string | undefined;
  const before: PMNode[] = [], after: PMNode[] = [];
  $from.parent.forEach((node, offset) => {
    const at = $from.start() + offset;
    if (at + node.nodeSize <= from) before.unshift(node);
    else if (at >= to) after.push(node);
  });
  const behind = after.findIndex((n) => !struck(n)), ahead = before.findIndex((n) => !struck(n));
  const old = [...(ahead < 0 ? before : before.slice(0, ahead)), ...(behind < 0 ? after : after.slice(0, behind))], own = linksOf(tr.doc.nodeAt(from)!);
  const fresh = after[behind], id = fresh?.marks.find((m) => m.type === insertion)?.attrs.id;
  if (!id || !old.some((n) => struck(n) === id && PMMark.sameSet(linksOf(n), own))) return;
  tr.removeMark(from, to, link);
  for (const mark of linksOf(before[ahead] ?? fresh)) tr.addMark(from, to, mark);
}

// Every run a formatting step touched keeps the format it had before the edit: the first
// record stands, text the author just inserted is new anyway, and text back at its old
// format has no change left.
function recordFormats(tr: Transaction, transactions: readonly Transaction[], attrs: RevisionAttrs): void {
  const { formatChange } = tr.doc.type.schema.marks;
  const changeOf = (node: PMNode) => node.marks.find((m) => m.type === formatChange);
  const touched: [number, number][] = [], settled = new Set<number>(), blocks = new Map<number, BlockFormat>();
  recordTableFormats(tr, transactions, attrs);
  const record = (at: number, doc: PMNode, pos: number) => {
    const now = tr.doc.nodeAt(at), before = doc.nodeAt(pos)!;
    if (now && hasParagraphMark(now) && !blocks.has(at) && now.content.eq(before.content)) blocks.set(at, { ...blockFormat(before.type.name, before.attrs), list: listChain(doc, pos) });
    recordBlockFormat(tr, at, doc, pos, attrs, settled);
  };
  transactions.forEach((t, ti) => {
    if (t.getMeta('appendedTransaction')) return;
    if (t.getMeta(MOVED)) {
      const onward = [...transactions.slice(ti + 1).map((u) => u.mapping), tr.mapping];
      for (const [old, now] of movedBlocks(t.before, t.doc)) recordBlockFormat(tr, onward.reduce((at, m) => m.map(at, 1), now), t.before, old, attrs, settled);
    }
    t.steps.forEach((step, i) => {
      const on = retagged(step) ? t.docs[i].nodeAt((step as ReplaceAroundStep).from) : null;
      if (on && partOf(on)) return;
      const onward = [t.mapping.slice(i), ...transactions.slice(ti + 1).map((u) => u.mapping), tr.mapping];
      const final = (pos: number, assoc: number) => onward.reduce((at, m) => m.map(at, assoc), pos);
      const doc = t.docs[i];
      const block = formattedBlock(step, doc);
      if (block != null) { if (!bornIn(t, i, block)) record(final(block, 1), doc, block); return; }
      // What moves in or out of a list, or under another list type.
      if (step instanceof ReplaceAroundStep) {
        doc.nodesBetween(step.from, step.to, (node, pos) => {
          // In a text box: the paragraph holding the box is not touched.
          if (node.isTextblock && pos < step.from && pos + node.nodeSize > step.to) return true;
          // By its content: a paste into a paragraph's start puts text and walls before it.
          const $in = hasParagraphMark(node) ? tr.doc.resolve(final(pos + 1, 1)) : null;
          if ($in) {
            const at = $in.parent.isTextblock ? $in.before() : final(pos, 1), now = tr.doc.nodeAt(at);
            // A paste into the block's start rebuilds it, without the record of its mark.
            if (node.attrs.revMark && now && hasParagraphMark(now) && !now.attrs.revMark) tr.setNodeAttribute(at, 'revMark', node.attrs.revMark);
            record(at, doc, pos);
            recordCut(tr, at, attrs);
          }
          return !node.isTextblock;
        });
        return;
      }
      // Two lists that meet join into the first, which takes the second's attrs off its
      // blocks: its first block keeps them, the rest rejoin it when rejected.
      const joined = joinedList(step, doc);
      if (joined != null) {
        let first = -1;
        doc.nodeAt(joined)!.descendants((node, pos) => { if (first < 0 && hasParagraphMark(node)) first = joined + 1 + pos; return first < 0; });
        if (first >= 0) recordBlockFormat(tr, final(first, 1), doc, first, attrs, settled, 'joined');
        return;
      }
      if (!(step instanceof AddMarkStep || step instanceof RemoveMarkStep) || UNFORMATTED_MARKS.has(step.mark.type.name)) return;
      t.docs[i].nodesBetween(step.from, step.to, (node, pos) => {
        if (!isMarkable(node)) return true;
        const from = final(Math.max(pos, step.from), 1), to = final(Math.min(pos + node.nodeSize, step.to), -1);
        if (to <= from) return false;
        const mark = formatChange.create({ ...attrs, old: formatOf(node.marks).map((m) => m.toJSON()) });
        tr.doc.nodesBetween(from, to, (now, at) => {
          if (!isMarkable(now)) return true;
          const own = now.marks.some((m) => m.type.name === 'insertion' && m.attrs.author === attrs.author);
          if (!own && !changeOf(now)) tr.addMark(Math.max(at, from), Math.min(at + now.nodeSize, to), mark);
          return false;
        });
        touched.push([from, to]);
        return false;
      });
    });
  });
  for (const [from, to] of touched) tr.doc.nodesBetween(from, to, (node, at) => {
    if (!isMarkable(node)) return true;
    const old = changeOf(node)?.attrs.old as Record<string, unknown>[] | null | undefined;
    const schema = tr.doc.type.schema;
    if (old && PMMark.sameSet(formatOf(node.marks), PMMark.setFrom(old.map((m) => schema.markFromJSON(m))))) {
      tr.removeMark(Math.max(at, from), Math.min(at + node.nodeSize, to), formatChange);
    }
    return false;
  });
  carryFormats(tr, blocks, attrs);
}

// A block behind struck paragraph marks reads on from the first block before them with text
// left, whose format accepting keeps: what an edit changed on the block goes for that one too.
function carryFormats(tr: Transaction, blocks: Map<number, BlockFormat>, attrs: RevisionAttrs): void {
  const start = tr.steps.length, now = (pos: number) => tr.mapping.slice(start).map(pos, 1);
  for (const [pos, before] of blocks) {
    const at = now(pos), head = headOf(tr.doc, at);
    if (head == null || [...blocks.keys()].some((p) => now(p) === head)) continue;
    const block = tr.doc.nodeAt(at)!, to = blockFormat(block.type.name, block.attrs), list = listChain(tr.doc, at);
    if (sameBlockFormat(before, to) && sameLists(before.list, list)) continue;
    const doc = tr.doc, node = doc.nodeAt(head)!, first = tr.steps.length;
    const set = Object.fromEntries(Object.keys({ ...before.attrs, ...to.attrs })
      .filter((k) => JSON.stringify(before.attrs[k]) !== JSON.stringify(to.attrs[k])).map((k) => [k, to.attrs[k] ?? null]));
    tr.setNodeMarkup(head, before.type === to.type ? null : block.type, { ...node.attrs, ...set });
    if (!sameLists(before.list, list)) restoreLists(tr, head, list);
    recordBlockFormat(tr, tr.mapping.slice(first).map(head, 1), doc, head, attrs);
  }
}

// The block whose format the one at `pos` takes once the struck marks before it are gone.
function headOf(doc: PMNode, pos: number): number | null {
  let head: number | null = null;
  for (let at = pos; ;) {
    let before = -1;
    const $at = doc.resolve(at);
    for (let d = $at.depth; d >= 0 && before < 0; d--) {
      const i = $at.index(d);
      if (i > 0) {
        let end = $at.posAtIndex(i, d) - 1, node = $at.node(d).child(i - 1);
        while (LIST_NODES.has(node.type.name)) { node = node.lastChild!; end--; }
        if (!hasParagraphMark(node)) return head;
        before = end + 1 - node.nodeSize;
      } else if (d > 0 && !LIST_NODES.has($at.node(d).type.name)) return head;
    }
    if (before < 0) return head;
    const node = doc.nodeAt(before)!;
    if (!(node.attrs.revMark as RevMark | null)?.deletion || nextParagraph(doc, before + node.nodeSize - 1) !== at + 1) return head;
    let live = false;
    node.descendants((n) => { live ||= n.isInline && !n.marks.some((m) => m.type.name === 'deletion'); return !live; });
    if (live) head = before;
    at = before;
  }
}

// The author's own new item leaving a numbered list cuts it in two, and going away again it
// would leave them: the first block of the second part records that it was one list.
function recordCut(tr: Transaction, at: number, attrs: RevisionAttrs): void {
  const block = tr.doc.nodeAt(at);
  if (!block?.isTextblock || block.content.size) return;
  // Behind the item's text the Enter's mark is that text's, the new block has the one it had.
  const own = [block, blockBefore(tr.doc.resolve(at + 1))].some((n) => (n?.attrs.revMark as RevMark | null | undefined)?.insertion?.author === attrs.author);
  const a = tr.doc.resolve(at).nodeBefore, b = tr.doc.resolve(at + block.nodeSize).nodeAfter;
  if (!own) return;
  if (a?.type.name !== 'orderedList' || b?.type !== a.type || !Object.keys(a.attrs).every((k) => a.attrs[k] === b.attrs[k])) return;
  const first = blockStartingAt(tr.doc, at + block.nodeSize);
  if (first != null) recordBlockFormat(tr, first, tr.doc, first, attrs, undefined, 'cut');
}

// The blocks an edit that only moves content took out and put back, [before, after] in
// order: a delete at an item's end that lifts the sub-list after it, say.
function movedBlocks(before: PMNode, after: PMNode): [number, number][] {
  const start = before.content.findDiffStart(after.content), end = before.content.findDiffEnd(after.content);
  if (start == null || !end) return [];
  const blocks = (doc: PMNode, to: number) => {
    const out: [number, PMNode][] = [];
    doc.nodesBetween(Math.min(start, to), Math.max(start, to), (node, pos) => {
      if (hasParagraphMark(node) && pos >= start && pos + node.nodeSize <= to) out.push([pos, node]);
      return !node.isTextblock;
    });
    return out;
  };
  const gone = blocks(before, end.a), come = blocks(after, end.b);
  if (!gone.length || gone.length !== come.length || gone.some(([, n], k) => !n.content.eq(come[k][1].content))) return [];
  return gone.map(([pos], k) => [pos, come[k][0]]);
}

// The position of the paragraph or heading a step changes the format of, if any.
function formattedBlock(step: Step, doc: PMNode): number | null {
  const pos = step instanceof AttrStep ? (UNFORMATTED_ATTRS.has(step.attr) ? null : step.pos)
    : retagged(step) || swap(step, doc) ? (step as ReplaceStep).from : null;
  return pos != null && hasParagraphMark(doc.nodeAt(pos)!) ? pos : null;
}

// The second of two lists a step joins (its position), if it is such a join.
function joinedList(step: Step, doc: PMNode): number | null {
  if (!(step instanceof ReplaceStep) || step.slice.size || step.to - step.from !== 2) return null;
  const { nodeBefore: a, nodeAfter: b } = doc.resolve(step.from + 1);
  return a && b && a.type === b.type && LISTS.has(a.type.name) ? step.from + 1 : null;
}

// A position back through some maps of `mapping`; `slice(…).invert()` inverts all of them.
const mapBack = (mapping: Mapping, from: number, to: number, pos: number) =>
  mapping.maps.slice(from, to).reduceRight((p, map) => map.invert().map(p, 1), pos);

// Whether an earlier step of `t` opened the block at `pos`, as a split does its second half:
// what the same edit then sets on it is no change of a format it had.
function bornIn(t: Transaction, step: number, pos: number): boolean {
  return t.steps.slice(0, step).some((s, j) => {
    const at = mapBack(t.mapping, j + 1, step, pos);
    let born = false;
    s.getMap().forEach((_os, _oe, ns, ne) => { born ||= at >= ns && at < ne; });
    return born;
  });
}

// The first record stands, and a block back at it has no change left.
// `settled` holds the blocks an edit leaves at their record or as they were: a later step of
// the same edit starts from a halfway state, which is no format to go back to.
function recordBlockFormat(tr: Transaction, at: number, doc: PMNode, pos: number, attrs: RevisionAttrs, settled?: Set<number>, edge?: BlockFormat['edge']): void {
  const now = tr.doc.nodeAt(at), before = doc.nodeAt(pos)!;
  if (!now || !hasParagraphMark(now) || settled?.has(at)) return;
  // The author's own new block has no format to go back to (`guardTails` keeps the one behind).
  if (allNew(tr.doc, at) && (now.attrs.revMark as RevMark | null)?.insertion?.author === attrs.author) return;
  // A paste into the block's start rebuilds it, without its record.
  const held = now.attrs.revFormat as RevFormat | null, rec = held ?? (before.attrs.revFormat as RevFormat | null);
  const old = rec ? rec.old : { ...blockFormat(before.type.name, before.attrs), list: listChain(doc, pos), ...(edge ? { edge } : {}) };
  const bare = inBareItem(tr.doc, at), moved = rec ? bare : bare !== inBareItem(doc, pos);
  const same = !edge && !!old && !old.edge && !moved && sameBlockFormat(blockFormat(now.type.name, now.attrs), old) && sameLists(old.list, listChain(tr.doc, at));
  if (held && same) tr.setNodeAttribute(at, 'revFormat', null);
  if (same) settled?.add(at);
  else if (!held) tr.setNodeAttribute(at, 'revFormat', rec ?? { ...attrs, old });
}

// The records of the tables, rows and cells an edit formats.
function recordTableFormats(tr: Transaction, transactions: readonly Transaction[], attrs: RevisionAttrs): void {
  const seen = new Set<number>();
  transactions.forEach((t, ti) => {
    // Lines that come or go give the cells beside them other attrs, as a table style does after
    // them: no format of the user's, but a cell already recorded, or in a table whose style is, keeps what it had.
    if (t.getMeta(RECORDING)) return;
    const formats = !rebuilds(t) && !t.getMeta('appendedTransaction') && t.steps.every((s) => s instanceof AttrStep || s instanceof AddMarkStep || s instanceof RemoveMarkStep || retagged(s));
    t.steps.forEach((step, i) => {
      const on = step instanceof AttrStep ? step.pos : retagged(step) ? (step as ReplaceAroundStep).from : -1, holder = on < 0 ? null : t.docs[i].nodeAt(on);
      if (!holder || !partOf(holder)) return;
      const $on = t.docs[i].resolve(on), table = (partOf(holder) === 'cell' ? $on.node(-1).attrs.revFormat : null) as RevFormat | null;
      const styled = !formats && !!table?.old && ('tableStyle' in table.old.attrs || 'tableLook' in table.old.attrs);
      if (!formats && !styled && !holder.attrs.revFormat) return;
      const at = [...(formats ? [] : [t.mapping.slice(i)]), ...transactions.slice(ti + 1).map((u) => u.mapping), tr.mapping].reduce((p, m) => m.map(p, 1), on);
      if (seen.has(at)) return;
      seen.add(at);
      recordTableFormat(tr, at, holder, styled ? { id: table.id, author: table.author, date: table.date } : attrs);
    });
  });
}

// A table's, row's or cell's record: only what differs, so what an edit beside it changes on it
// since stays when it is rejected.
function recordTableFormat(tr: Transaction, at: number, before: PMNode, attrs: RevisionAttrs, span?: [number, number]): void {
  const now = tr.doc.nodeAt(at), $at = tr.doc.resolve(at);
  if (!now || partOf(now) !== partOf(before)) return;
  // In a table, row or column the author put in it goes when that is rejected.
  const own = (node: PMNode) => (node.attrs.revMark as RevMark | null | undefined)?.insertion?.author === attrs.author;
  if (partOf(now) === 'table' && now.children.every(own)) return;
  for (let d = $at.depth + 1; d > 0; d--) if (own(d > $at.depth ? now : $at.node(d)) && partOf(d > $at.depth ? now : $at.node(d))) return;
  const held = now.attrs.revFormat as RevFormat | null, rec = held ?? (before.attrs.revFormat as RevFormat | null);
  if (rec && !rec.old) return;
  const was = rec?.old ? { type: rec.old.type, attrs: { ...before.attrs, ...rec.old.attrs } } : { type: before.type.name, attrs: before.attrs };
  const merged = rec?.old?.span ?? span, diff = tableDifference(was, { type: now.type.name, attrs: now.attrs }, defaultsOf(now));
  const old = diff || merged ? { type: was.type, attrs: diff?.attrs ?? {}, ...(merged ? { span: merged } : {}) } : null;
  if (old || held) tr.setNodeAttribute(at, 'revFormat', old && { ...(rec ?? attrs), old });
}

// No edit of the user's: a command regrouping what is there, or a repair outside the history.
const rebuilds = (tr: Transaction) => !!tr.getMeta(REBUILDING) || tr.getMeta('addToHistory') === false;

// The recorded form of an edit is that edit to everyone else: a drop or paste, one of a group
// for undo, a step of its own. A plugin's own state (`name$`) stays, as it holds positions or
// steps of the edit itself: an input rule's undo.
function carryMeta(from: Transaction, to: Transaction): void {
  const { meta } = from as unknown as { meta: Record<string, unknown> };
  for (const [key, value] of Object.entries(meta)) {
    if (to.getMeta(key) === undefined && !(key.includes('$') && typeof value === 'object')) to.setMeta(key, value);
  }
}

// Undo and redo, and what other plugins append to them.
function fromHistory(tr: Transaction): boolean {
  const root = tr.getMeta('appendedTransaction') as Transaction | undefined;
  return isUndoRedo(tr) || (!!root && isUndoRedo(root));
}

// What the edits inserted, in the last transaction's coordinates: each step's range mapped
// through the steps and transactions after it. A plugin's repair only moves what is there
// (the notes rebuild their section), so what it puts back is no insertion of the user's.
export function insertedRanges(transactions: readonly Transaction[]): [number, number][] {
  const out: [number, number][] = [];
  transactions.forEach((t, ti) => {
    if ((t.getMeta('appendedTransaction') && !t.getMeta(AUTHORED)) || t.getMeta(MOVED) || rebuilds(t)) return;
    const later = transactions.slice(ti + 1).map((u) => u.mapping);
    for (let [from, to] of newRanges(t)) {
      for (const m of later) { from = m.map(from, 1); to = m.map(to, -1); }
      if (to > from) out.push([from, to]);
    }
  });
  return out;
}

// What the steps of `tr` from `first` on inserted, in its final document.
function newRanges(tr: Transaction, first = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let i = first; i < tr.steps.length; i++) {
    if (restyled(tr.steps[i], tr.docs[i]) || retagged(tr.steps[i])) continue;
    // A retagged node stays where it is, and its range with it.
    const rest = new Mapping(tr.steps.slice(i + 1).filter((s) => !retagged(s)).map((s) => s.getMap()));
    tr.steps[i].getMap().forEach((_os, _oe, ns, ne) => {
      const from = rest.map(ns, 1), to = rest.map(ne, -1);
      if (to > from) out.push([from, to]);
    });
  }
  return out;
}

// The node a step swaps whole for one of its type, and its replacement: a setNodeMarkup
// on a picture or a formula, or a command rebuilding a block (a sorted table).
function swap(step: Step, doc: PMNode): [PMNode, PMNode] | null {
  if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd || step.slice.content.childCount !== 1) return null;
  const old = doc.nodeAt(step.from), next = step.slice.content.firstChild!;
  // Text is content itself: a run swapped for another is an edit, never a restyle.
  return old && !old.isText && step.from + old.nodeSize === step.to && old.type === next.type ? [old, next] : null;
}

// A block's type set without its attrs (`clearNodes`, Enter at a heading's start) resets
// them, but what is recorded on a block is no format of it, and stays.
function keepRecords(tr: Transaction, transactions: readonly Transaction[]): void {
  transactions.forEach((t, ti) => t.steps.forEach((step, i) => {
    if (!retagged(step)) return;
    const pos = (step as ReplaceAroundStep).from, old = t.docs[i].nodeAt(pos)!;
    const at = [t.mapping.slice(i), ...transactions.slice(ti + 1).map((u) => u.mapping)].reduce((p, m) => m.map(p, 1), pos);
    const now = tr.doc.nodeAt(at);
    if (now?.isTextblock) for (const key of ['revMark', 'revFormat']) {
      if (old.attrs[key] && !now.attrs[key]) tr.setNodeAttribute(at, key, old.attrs[key]);
    }
  }));
}

// Merged cells lose what would have taken a recorded one out. What it held wholly as one
// change goes with that change: its blocks end in a recorded mark, as an empty cell adds
// nothing to a merge. The merged cell itself only stays on a line all its cells were on.
function recordMerged(tr: Transaction, before: Selection): void {
  const sel = tr.selection;
  if (!(before instanceof CellSelection) || before.$anchorCell.pos === before.$headCell.pos) return;
  if (!(sel instanceof CellSelection) || sel.$anchorCell.pos !== sel.$headCell.pos) return;
  const all: PMNode[] = [], cellPos = sel.$anchorCell.pos, merged = sel.$anchorCell.nodeAfter!;
  before.forEachCell((cell) => all.push(cell));
  const sources = all.filter((cell) => cell.childCount > 1 || cell.firstChild!.childCount);
  const marked: RevMark = { ...(merged.attrs.revMark as RevMark | null) };
  for (const kind of ['deletion', 'insertion'] as const) {
    if (!all.every((cell) => (cell.attrs.revMark as RevMark | null)?.[kind])) delete marked[kind];
    const goes = sources.flatMap((cell) => Array.from({ length: cell.childCount }, () => wholly(cell, kind)));
    if (merged.childCount !== goes.length) continue;
    let tail = goes.length;
    while (tail > 0 && goes[tail - 1]) tail--;
    merged.forEach((_block, offset, i) => {
      const attrs = i === goes.length - 1 ? null : i >= tail - 1 ? goes[Math.max(i, tail)] : goes[i];
      const at = cellPos + 1 + offset, block = tr.doc.nodeAt(at)!;
      if (attrs && block.isTextblock) tr.setNodeAttribute(at, 'revMark', { ...(block.attrs.revMark as RevMark | null), [kind]: attrs });
    });
  }
  if (Object.keys(marked).length !== Object.keys(merged.attrs.revMark ?? {}).length) {
    tr.setNodeAttribute(cellPos, 'revMark', Object.keys(marked).length ? marked : null);
  }
}

// The change of `kind` all of a cell's content lies under, if any.
function wholly(cell: PMNode, kind: MarkedKind): RevisionAttrs | null {
  let attrs: RevisionAttrs | null = null, whole = true;
  cell.forEach((block) => { whole &&= block.isTextblock; });
  cell.descendants((node) => {
    if (!node.isInline) return true;
    const mark = node.marks.find((m) => m.type.name === kind);
    whole &&= !!mark;
    attrs ??= (mark?.attrs ?? null) as RevisionAttrs | null;
    return false;
  });
  return whole ? attrs : null;
}

// A node given other attributes around the same content (`setNodeMarkup`).
function retagged(step: Step): boolean {
  return step instanceof ReplaceAroundStep && step.gapFrom - step.from === 1 && step.to - step.gapTo === 1 && step.slice.size === 2;
}

// A container rebuilt whole (a sorted table, an updated index): its content only moves.
function rebuilt(step: Step, doc: PMNode): boolean {
  const pair = swap(step, doc);
  return !!pair && !pair[0].isTextblock && !pair[0].isLeaf;
}

// A swap with other attributes only: no content changes hands. A node that lost its marks or
// shows another picture is a new one, however alike: a field put over a selected field.
function restyled(step: Step, doc: PMNode): boolean {
  const pair = swap(step, doc);
  return !!pair && pair[0].content.eq(pair[1].content) && PMMark.sameSet(pair[0].marks, pair[1].marks) && pair[0].attrs.src === pair[1].attrs.src;
}

// Whether a transaction takes anything out of the document, restyled nodes and blocks put
// above another aside.
function removes(tr: Transaction): boolean {
  let gone = false;
  tr.steps.forEach((s, i) => { if (!restyled(s, tr.docs[i]) && !retagged(s) && !(s instanceof ReplaceStep && putAbove(s, tr.docs[i]))) s.getMap().forEach((os, oe) => { if (oe > os) gone = true; }); });
  return gone;
}

// [from,to) is text of one textblock: what a replace command (find & replace, AutoText,
// a spelling suggestion) takes out, unlike a command moving blocks.
function inlineOnly(doc: PMNode, from: number, to: number): boolean {
  const $from = doc.resolve(from);
  return $from.parent.isTextblock && $from.sameParent(doc.resolve(to));
}

// What is left of [from,to) after a step: an end whose character the step replaced moves to
// that replacement's far side, so nothing the step put in counts as left.
function keptThrough(map: StepMap, [from, to]: [number, number]): [number, number] {
  let start = map.map(from, 1), end = map.map(to, -1);
  map.forEach((os, oe, ns, ne) => {
    if (from >= os && from < oe) start = ne;
    if (to > os && to <= oe) end = ns;
  });
  return [start, Math.max(start, end)];
}

// Whether a step takes out inline content that is not `author`'s pending insertion.
function takesOthers(tr: Transaction, author: string): boolean {
  let others = false;
  tr.steps.forEach((step, i) => step.getMap().forEach((from, to) => {
    if (to > from) tr.docs[i].nodesBetween(from, to, (node) => {
      if (!node.isInline) return true;
      others ||= !node.marks.some((m) => m.type.name === 'insertion' && String(m.attrs.author ?? '') === author);
      return false;
    });
  }));
  return others;
}

// Every step removes only text of one textblock that `author` inserted and nobody struck.
function ownOnly(tr: Transaction, author: string): boolean {
  return tr.steps.length > 0 && tr.steps.every((step, i) => {
    if (!(step instanceof ReplaceStep)) return false;
    if (step.to === step.from) return true;
    if (!inlineOnly(tr.docs[i], step.from, step.to)) return false;
    let own = true;
    tr.docs[i].nodesBetween(step.from, step.to, (node) => {
      if (!node.isInline) return true;
      const ins = node.marks.find((m) => m.type.name === 'insertion');
      if (!ins || String(ins.attrs.author ?? '') !== author || node.marks.some((m) => m.type.name === 'deletion')) own = false;
      return false;
    });
    return own;
  }) && tr.steps.some((s) => (s as ReplaceStep).to > (s as ReplaceStep).from);
}

// Each character, object and cell in a document. Blocks are no part of it: accepting a
// mark follows the file's rule, which merges them differently from a plain edit. Nor is a
// note: its body follows the anchor, through the notes' own repair. Nor a section left empty.
function tally(doc: PMNode, spans: boolean): Map<string, number> {
  const out = new Map<string, number>(), add = (key: string) => out.set(key, (out.get(key) ?? 0) + 1);
  doc.descendants((node) => {
    if (node.type.name === 'noteSection' || node.type.name === 'note') return;
    if (node.type.name === 'columns' && node.childCount === 1 && node.firstChild!.isTextblock && !node.firstChild!.content.size) return;
    if (node.isText) for (const char of node.text!) add(char);
    else if (/cell/.test(node.type.spec.tableRole ?? '')) add(spans ? `<cell ${node.attrs.colspan}x${node.attrs.rowspan}>` : '<cell>');
    else if (!node.isTextblock && !LIST_NODES.has(node.type.name) && node.type.spec.tableRole !== 'row') add(`<${node.type.name}>`);
  });
  return out;
}

// Whether accepting `marked` keeps all the edit leaves: losing the record of an edit is
// better than losing the edit. Text replaced within a block needs no such walk.
function keepsEdit(tr: Transaction, marked: Transaction, state: EditorState): boolean {
  const simple = tr.steps.every((s, i) => !(s instanceof ReplaceStep) || (inlineOnly(tr.docs[i], s.from, s.to) && (!s.slice.size || !!s.slice.content.firstChild!.isInline)));
  // The other parts of a replaced table stand untouched in the edit and struck in the replay.
  if (simple || marked.getMeta(WHOLE_CUT_TABLE)) return true;
  // Deleted rows take the record of a struck column in them along, so what a pure delete
  // leaves may hold cells, and wider ones, that settling its replay takes out.
  const deletes = isPureDelete(tr, state);
  const edited = tally(settledDoc(tr.doc, true), !deletes), kept = tally(settledDoc(marked.doc, true), !deletes);
  // A replay that changes nothing may only stand for what is gone anyway: a struck mark again.
  if (!marked.docChanged && [...kept].some(([key, count]) => (deletes ? (edited.get(key) ?? 0) < count : edited.get(key) !== count))) return false;
  return deletes && !marked.docChanged || [...edited].every(([key, count]) => (deletes && key === '<cell>') || (kept.get(key) ?? 0) >= count);
}

// A user edit that removes text — a delete, typing or pasting over a selection, Enter over
// one, a drop — replayed step by step: each removed range is struck through and stays, and
// what the step inserts lands after it as an insertion. Null for anything else.
function replayTracked(tr: Transaction, state: EditorState, author: string): Transaction | null {
  // Formatting steps ride along (find & replace with a format): applied, not recorded.
  const steps = tr.steps.filter((s): s is ReplaceStep => s instanceof ReplaceStep);
  if (tr.steps.some((s) => !(s instanceof ReplaceStep || s instanceof AddMarkStep || s instanceof RemoveMarkStep))) return null;
  const docs = tr.steps.flatMap((s, i) => (s instanceof ReplaceStep ? [tr.docs[i]] : []));
  const swapped = steps.map((s, i) => restyled(s, docs[i]));
  if (!steps.some((s, i) => !swapped[i] && s.to > s.from && !putAbove(s, docs[i]))) return null;
  const sel = state.selection, ui = tr.getMeta('uiEvent');
  // What a move takes out and puts in carry one id, each half's change its own.
  const moveId = moves(tr) ? newRevisionId() : null;
  const fresh = () => ({ ...revisionAttrs(author), ...(moveId ? { moveId } : {}) });
  // One step is the user's edit over the selection, unless it rebuilds a block whole.
  const user = (steps.length === 1 && !rebuilt(steps[0], docs[0])) || isPureDelete(tr, state) || ui === 'paste' || ui === 'cut' || !!moveId || !!tr.getMeta(EDITING)
    || (!sel.empty && steps[0].from === sel.from && steps[0].to === sel.to)
    || steps.every((s, i) => swapped[i] || s.to === s.from || inlineOnly(docs[i], s.from, s.to));
  if (!user) return null;
  const marked = state.tr, line = fresh();
  // A position of the document before the current step, in the marked one as it stands.
  let at: (p: number, assoc: number) => number = (p, a) => marked.mapping.map(p, a);
  let back: { pos: number; steps: number } | null = null;
  let i = -1;
  for (const step of tr.steps) {
    const prev = at;
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep) {
      const from = prev(step.from, 1), to = prev(step.to, -1);
      if (to > from) step instanceof AddMarkStep ? marked.addMark(from, to, step.mark) : marked.removeMark(from, to, step.mark);
      continue;
    }
    if (!(step instanceof ReplaceStep)) continue;
    if (swapped[++i]) {
      const before = marked.steps.length;
      marked.replace(prev(step.from, 1), prev(step.to, -1), step.slice);
      at = (p, a) => marked.mapping.slice(before).map(prev(p, a), a);
      continue;
    }
    const above = putAbove(step, docs[i]);
    let end = prev(step.to, step.to > step.from && !above ? -1 : 1);
    if (step.to > step.from && !above) {
      let from = prev(step.from, 1);
      const before = marked.steps.length;
      // The document's last blocks gone: the mark before them goes, as the last one cannot.
      if (end === marked.doc.content.size && marked.doc.resolve(from).nodeBefore?.isTextblock) { from--; end--; }
      // A join of two list items takes only the list's walls: the mark before them stands for it.
      else if (marked.doc.resolve(from).nodeBefore?.isTextblock && !step.slice.size && onlyWalls(marked.doc, from, end, author)) from--;
      const node = marked.doc.nodeAt(from);
      // Blocks taking an empty block's place go in front of it, where the plain edit puts them.
      const blank = !!node?.isTextblock && !node.content.size && from + node.nodeSize === end && !step.slice.openStart;
      if (end > from) markDeleted(marked, from, end, (moveId ? null : adjacentDeletion(marked.doc, from, end, author)) ?? (node && tableLine(node) ? line : fresh()));
      end = marked.mapping.slice(before).map(end, -1);
      back = { pos: marked.mapping.slice(before).map(from, 1), steps: marked.steps.length };
      if (blank && step.slice.size) end = back.pos;
    }
    const start = end;
    if (step.slice.size && !reopensOnly(step.slice) && !leavesEmpty(step, docs[i])) end = insertTracked(marked, start, step.to > step.from && !ui ? typedOnly(step.slice, marked.doc.resolve(start)) : step.slice, fresh(), above ? marked.doc.resolve(start).before() : start);
    const steady = marked.steps.length, { from, to } = step, size = step.slice.size;
    at = (p, a) => {
      // The end of what lies before a struck range stays before it: a column left of a column.
      if (p < from || (p === from && a < 0 && !size)) return prev(p, a);
      if (p > from + size) return prev(p - size + (to - from), a);
      // The fitted replace may close and reopen blocks before the slice.
      const fit = p > from ? Math.max(0, end - start - size) : 0;
      return marked.mapping.slice(steady).map(size ? Math.min(start + fit + (p - from), end) : end, a);
    };
  }
  // Backspace leaves the caret before the text it struck, so the next one strikes on;
  // everything else leaves it after, where the edit continues.
  const backspace = steps.length === 1 && !steps[0].slice.size && sel.empty && sel.head === steps[0].to;
  const caret = backspace && back ? marked.mapping.slice(back.steps).map(back.pos, -1) : at(tr.selection.head, 1);
  // A moved frame stays selected, as the edit leaves it.
  const held = tr.selection instanceof NodeSelection ? tr.selection.node : null, on = at(tr.selection.from, 1);
  const kept = !!held && marked.doc.nodeAt(on)?.type === held.type;
  marked.setSelection(kept ? NodeSelection.create(marked.doc, on) : TextSelection.near(marked.doc.resolve(caret)));
  if (tr.scrolledIntoView) marked.scrollIntoView();
  return marked;
}

// Whether a step puts blocks at a block's start by swapping its opening token: it takes
// nothing out, and a replay behind that token would leave an empty block above them.
function putAbove(step: ReplaceStep, doc: PMNode): boolean {
  return step.to - step.from === 1 && !!step.slice.openEnd && !step.slice.openStart && !!doc.resolve(step.from).nodeAfter?.isTextblock;
}

// A drop across lists is fitted by steps around what stays, which no replay can follow: the
// selection is struck, and goes in where the last step puts it, as one move.
function replayFittedDrop(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const sel = state.selection;
  if (tr.getMeta('uiEvent') !== 'drop' || sel.empty || !tr.steps.some((s) => s instanceof ReplaceAroundStep)) return null;
  const last = tr.steps[tr.steps.length - 1] as ReplaceStep | ReplaceAroundStep, moveId = newRevisionId();
  const target = tr.steps.slice(0, -1).reduceRight((pos, step) => step.getMap().invert().map(pos, 1), last.from);
  const marked = state.tr, slice = copiedSlice(sel.content(), false);
  markDeleted(marked, sel.from, sel.to, { ...revisionAttrs(author), moveId });
  const end = insertTracked(marked, marked.mapping.map(target), slice, { ...revisionAttrs(author), moveId });
  return marked.setSelection(TextSelection.near(marked.doc.resolve(end), -1));
}

// Deleting up to a list's second item replaces the first with an open list, up to a block's
// middle with that block's start: what remains, not new content, unlike an empty table. A split's slice holds two blocks.
function reopensOnly(slice: Slice): boolean {
  let inline = false;
  slice.content.descendants((n) => { inline ||= n.isInline; return !inline; });
  const first = slice.content.firstChild!;
  return !inline && slice.content.childCount === 1 && !slice.openStart && (LIST_NODES.has(first.type.name) || (first.isTextblock && !!slice.openEnd));
}

// A browser typing over blocks rebuilds the block it kept, with its lists: what lands in
// the text after the struck range is the typed text alone.
function typedOnly(slice: Slice, $at: ResolvedPos): Slice {
  let node = slice.content.childCount === 1 ? slice.content.firstChild : null;
  while (node && !node.isTextblock && node.childCount === 1) node = node.firstChild;
  return node?.isTextblock && $at.parent.inlineContent ? new Slice(node.content, 0, 0) : slice;
}

// A paste over cells replaces each row's run of them whole (prosemirror-tables'
// insertCells): each new cell takes, struck through before the pasted content, what the old
// cell at its column held. The table growing or merged cells splitting to fit is structure.
function pasteCells(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const isCell = (n: PMNode) => n.type.spec.tableRole === 'cell' || n.type.spec.tableRole === 'header_cell';
  const cellsOnly = (f: Fragment) => {
    let all = f.childCount > 0;
    f.forEach((n) => { all &&= isCell(n); });
    return all;
  };
  const isRow = (step: Step, doc: PMNode): step is ReplaceStep => {
    if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false;
    const $from = doc.resolve(step.from);
    return $from.parent.type.spec.tableRole === 'row' && $from.sameParent(doc.resolve(step.to))
      && cellsOnly(step.slice.content) && (step.to === step.from || cellsOnly(doc.slice(step.from, step.to).content));
  };
  // Where a cell spans down from above, a row's pasted cells replace none.
  const first = tr.steps.findIndex((s, i) => isRow(s, tr.docs[i]) && (s as ReplaceStep).to > (s as ReplaceStep).from);
  if (first < 0) return null;
  // Columns as they stand when the cells go in: a row's own cells may start behind a spanning one.
  const $table = tr.docs[first].resolve((tr.steps[first] as ReplaceStep).from), grid = TableMap.get($table.node(-1));
  const column = (pos: number) => grid.findCell(pos - $table.start(-1)).left, left = column($table.pos);
  // What stood where a pasted cell goes, a merged one taking the place of several.
  const under = (row: number, col: number, cell: PMNode): Fragment | null => {
    if (row >= grid.height || col >= grid.width) return null;
    const rect = { top: row, left: col, bottom: Math.min(grid.height, row + (cell.attrs.rowspan ?? 1)), right: Math.min(grid.width, col + span(cell)) };
    const held = grid.cellsInRect(rect).map((pos) => $table.node(-1).nodeAt(pos)!).filter((n) => n.childCount > 1 || !n.firstChild!.isTextblock || n.firstChild!.childCount);
    return held.length > 1 ? held.reduce((all, n) => all.append(n.content), Fragment.empty) : held[0]?.content ?? null;
  };
  const marked = state.tr, attrs = revisionAttrs(author), { insertion, deletion } = state.schema.marks;
  const span = (n: PMNode) => Number(n.attrs.colspan ?? 1) || 1;
  // Grid slots a pasted cell from a row above reaches down into.
  const reached = new Set<string>();
  // From the document before tr's next step to the marked one as it stands.
  let toMarked = new Mapping();
  for (const [i, step] of tr.steps.entries()) {
    const before = marked.steps.length, mapped = step.map(toMarked);
    if (!mapped || marked.maybeStep(mapped).failed) return null;
    if (isRow(step, tr.docs[i])) {
      const old = new Map<number, PMNode>();
      if (i >= first) tr.docs[i].slice(step.from, step.to).content.forEach((n, off) => old.set(column(mapBack(tr.mapping, first, i, step.from + off)), n));
      const cells: [number, PMNode | undefined, Fragment | null][] = [];
      const row = i >= first ? tr.docs[first].resolve(mapBack(tr.mapping, first, i, step.from)).index(-1) : grid.height;
      let pos = (mapped as ReplaceStep).from;
      let col = left;
      step.slice.content.forEach((n) => {
        while (reached.has(`${row} ${col}`)) col++;
        for (let r = 1; r < (n.attrs.rowspan ?? 1); r++) for (let c = 0; c < span(n); c++) reached.add(`${row + r} ${col + c}`);
        cells.push([pos, old.get(col), under(row, col, n)]);
        pos += n.nodeSize;
        col += span(n);
      });
      // Back to front, so each cell's position holds while the ones after it change.
      for (const [at, gone, held] of cells.reverse()) {
        const end = at + marked.doc.nodeAt(at)!.nodeSize - 1;
        marked.removeMark(at + 1, end, deletion).removeMark(at + 1, end, insertion).addMark(at + 1, end, insertion.create(attrs));
        // The cell still stands in an inserted or struck column.
        if (gone?.attrs.revMark) marked.setNodeAttribute(at, 'revMark', gone.attrs.revMark);
        if (!gone) continue;
        // The struck text runs on into the pasted paragraph, as typing over it would.
        const pasted = marked.doc.nodeAt(at)!.content;
        marked.replaceWith(at + 1, at + 1 + pasted.size, held ?? gone.content);
        editCell(marked, at, pasted, attrs, attrs);
        recordFormerCell(marked, at, gone, attrs.id);
      }
    }
    // A position in what the step put in maps to its copy in the marked document (mirror).
    const next = new Mapping();
    next.appendMap(step.getMap().invert());
    next.appendMapping(toMarked);
    marked.mapping.maps.slice(before).forEach((m, k) => next.appendMap(m, k ? undefined : 0));
    toMarked = next;
  }
  markGrownLines(marked, state.doc, tr.docs, tr.steps, attrs);
  recordPastedCells(marked, state, attrs);
  marked.setSelection(TextSelection.near(marked.doc.resolve(toMarked.map(tr.selection.to, -1)), -1));
  return marked;
}

// A merged cell starting in a deleted row and reaching below it moves down with its text, so the
// edit puts a cell in: the rows are struck instead, all but that cell's text.
function strikeRows(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const rows = tr.getMeta(DELETED_ROWS) as { table: PMNode; at: number; top: number; bottom: number } | undefined;
  if (!rows || state.doc.nodeAt(rows.at) !== rows.table) return null;
  const { table, at, top, bottom } = rows;
  const map = TableMap.get(table), stays = new Set(map.map.filter((pos) => { const r = map.findCell(pos); return r.top >= top && r.bottom > bottom; }));
  const own = (row: PMNode) => ownRecord((row.attrs.revMark as RevMark | null)?.insertion, author);
  if (!stays.size || table.children.slice(top, bottom).some(own)) return null;
  const marked = state.tr, attrs = revisionAttrs(author);
  const gone: [PMNode, number][] = [];
  table.forEach((row, offset, i) => { if (i >= top && i < bottom) gone.push([row, offset]); });
  for (const [row, offset] of gone.reverse()) {
    const cells: [number, number][] = [];
    row.forEach((cell, inner) => { if (!stays.has(offset + 1 + inner)) cells.push([at + 3 + offset + inner, at + 1 + offset + inner + cell.nodeSize]); });
    for (const [from, to] of cells.reverse()) if (to > from) markDeleted(marked, from, to, attrs);
    const pos = at + 1 + offset, rev = marked.doc.nodeAt(pos)!.attrs.revMark as RevMark | null;
    if (!rev?.deletion) marked.setNodeAttribute(pos, 'revMark', { ...rev, deletion: attrs });
  }
  return marked.setSelection(TextSelection.near(marked.doc.resolve(marked.mapping.map(state.selection.from))));
}

// Cells pasted past a table's edge grow it on the right and at the bottom: the rows and
// columns it gained are the paste's too.
function markGrownLines(marked: Transaction, before: PMNode, docs: PMNode[], steps: Step[], attrs: RevisionAttrs): void {
  const $at = docs[0].resolve((steps[0] as ReplaceStep).from);
  let depth = $at.depth;
  while (depth > 0 && $at.node(depth).type.spec.tableRole !== 'table') depth--;
  if (!depth) return;
  const at = $at.before(depth), table = marked.doc.nodeAt(at);
  if (table?.type.spec.tableRole !== 'table') return;
  const old = TableMap.get(before.nodeAt(at)!), map = TableMap.get(table);
  const insertion = { insertion: attrs };
  for (const cell of new Set(map.map)) {
    const { left, top } = map.findCell(cell);
    if (left >= old.width && top < old.height) marked.setNodeAttribute(at + 1 + cell, 'revMark', insertion);
  }
  table.forEach((_row, offset, i) => { if (i >= old.height) marked.setNodeAttribute(at + 1 + offset, 'revMark', insertion); });
}

// A pasted cell brings its own format and splits a merged one: the cell keeps what it had.
function recordPastedCells(marked: Transaction, state: EditorState, attrs: RevisionAttrs): void {
  const $cell = state.selection instanceof CellSelection ? state.selection.$anchorCell : state.selection.$head;
  let depth = $cell.depth;
  while (depth > 0 && $cell.node(depth).type.spec.tableRole !== 'table') depth--;
  const at = depth ? $cell.before(depth) : -1, before = $cell.node(depth), table = depth ? marked.doc.nodeAt(at) : null;
  if (table?.type !== before.type) return;
  const old = TableMap.get(before), map = TableMap.get(table);
  for (const pos of new Set(old.map)) {
    const { left, top, right, bottom } = old.findCell(pos), cell = map.map[top * map.width + left], now = map.findCell(cell);
    if (now.left !== left || now.top !== top) continue;
    const split = right - left > now.right - left || bottom - top > now.bottom - top;
    const count = (line: 'row' | 'column', from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i).filter((i) => !pendingLine(before, old, line, i)).length;
    recordTableFormat(marked, at + 1 + cell, before.nodeAt(pos)!, attrs, split ? [count('column', left, right), count('row', top, bottom)] : undefined);
  }
}

// Delete or text over a cell selection empties each cell: what it holds is struck through, and
// the text goes on behind it in the cell's last block, so accepting leaves no empty line above
// it. A cell ending in a list gets a paragraph below, the list's last mark going with either.
function editCells(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const sel = state.selection;
  if (!(sel instanceof CellSelection)) return null;
  // A deleted row, a picture or a table put over the cells other than by a paste is another change.
  const edited = editedCells(tr, sel);
  if (!edited) return null;
  const marked = state.tr, gone = revisionAttrs(author), fresh = revisionAttrs(author);
  let caret = -1;
  for (const pos of edited) {
    const left = tr.doc.nodeAt(tr.mapping.map(pos)), at = marked.mapping.map(pos);
    if (!left?.childCount || (!tr.getMeta(PASTED_CELLS) && !left.children.every((n) => n.isTextblock))) return null;
    // One's own insertion goes for good, which moves a caret already placed behind it.
    const steps = marked.steps.length, end = editCell(marked, at, left.content, gone, fresh);
    caret = Math.max(caret < 0 ? caret : marked.mapping.slice(steps).map(caret), end);
    if (left.attrs.formula !== marked.doc.nodeAt(at)!.attrs.formula) marked.setNodeAttribute(at, 'formula', left.attrs.formula);
    recordFormerCell(marked, at, state.doc.nodeAt(pos)!, gone.id);
  }
  if (caret >= 0) marked.setSelection(TextSelection.near(marked.doc.resolve(caret), -1));
  if (tr.scrolledIntoView) marked.scrollIntoView();
  return marked;
}

// Notes on the text struck as `id` in the cell at `at` what `before` counted by, where that changed.
function recordFormerCell(tr: Transaction, at: number, before: PMNode, id: string): void {
  const former: FormerCell = { formula: before.attrs.formula || null, cellFormat: before.attrs.cellFormat || null }, cell = tr.doc.nodeAt(at)!;
  if (former.formula === (cell.attrs.formula || null) && former.cellFormat === (cell.attrs.cellFormat || null)) return;
  cell.descendants((node, offset) => {
    const mark = node.isText && node.marks.find((m) => m.type.name === 'deletion' && m.attrs.id === id), pos = at + 1 + offset;
    if (mark) tr.removeMark(pos, pos + node.nodeSize, mark).addMark(pos, pos + node.nodeSize, mark.type.create({ ...mark.attrs, cell: former }));
  });
}

// The content of the cell at `at` struck through as `gone`, `left` put behind it as `fresh`:
// in the cell's last block, or below a list or before one, that end's own mark going with either
// answer. Returns where the new text ends, -1 where the cell is only emptied.
function editCell(tr: Transaction, at: number, left: Fragment, gone: RevisionAttrs, fresh: RevisionAttrs): number {
  const inside = () => at + tr.doc.nodeAt(at)!.nodeSize - 1;
  const ends = [tr.doc.nodeAt(at)!.lastChild!, left.firstChild!, left.lastChild!];
  // Only a plain paragraph runs on in that block, and takes its format: a heading stands below.
  const { paragraph } = tr.doc.type.schema.nodes, was = { ...ends[0].attrs, revMark: null, revFormat: null };
  const runsOn = ends[1].hasMarkup(paragraph, paragraph.create().attrs) || ends[1].hasMarkup(ends[0].type, was);
  const depth = runsOn && ends.every((n) => n.isTextblock) ? 1 : 0, text = left.childCount > 1 || left.firstChild!.content.size > 0;
  markDeleted(tr, at + 1, inside(), gone);
  if (!text && depth) return -1;
  const behind = depth ? null : lastBlock(tr.doc, at);
  const end = insertTracked(tr, inside() - depth, new Slice(left, depth, depth), fresh);
  if (behind !== null) {
    // The cell's last mark is no change in a file: the old one stands for both.
    const both = tr.doc.nodeAt(behind)!.content.size > 0;
    tr.setNodeAttribute(behind, 'revMark', { ...(both ? { insertion: fresh } : {}), deletion: gone });
    if (both) tr.setNodeAttribute(lastBlock(tr.doc, at)!, 'revMark', null);
  }
  return text ? end : -1;
}

// Where the last paragraph in the node at `pos` stands.
function lastBlock(doc: PMNode, pos: number): number | null {
  let last: number | null = null;
  doc.nodeAt(pos)!.descendants((node, at) => { if (hasParagraphMark(node)) last = pos + 1 + at; return !node.isTextblock; });
  return last;
}

// Typing, Enter or a paste over a selection reaching across list items or cells: one
// step that merges the blocks around the new content. The selection is struck through and
// what the edit left in its place lands after it, the merge left out.
function replaceSelection(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const sel = state.selection;
  const first = tr.steps[0] as Step & { from?: number; to?: number };
  // Only an edit that removes the selected content: a mark or a block attribute set over
  // the selection starts there too, and an object put in front of it leaves it standing.
  if (sel.empty || first.from !== sel.from || first.to === first.from || isPureDelete(tr, state) || !removes(tr) || !tr.mapping.mapResult(sel.from, 1).deletedAfter) return null;
  const slice = editedContent(tr.doc, tr.mapping.map(sel.from, -1), tr.mapping.map(sel.to, 1));
  const marked = state.tr;
  trackedReplace(marked, sel.from, sel.to, slice, author);
  const end = marked.mapping.map(sel.to, 1);
  marked.setSelection(TextSelection.near(marked.doc.resolve(end), -1));
  if (tr.scrolledIntoView) marked.scrollIntoView();
  return marked;
}

const WHOLE_CUT_TABLE = 'wholeCutTable';

// Content put over a selected table that is cut at a page: every part is struck as one
// change, and the content lands after the last one.
function replaceCutTable(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const sel = state.selection, first = tr.steps[0];
  if (!(sel instanceof NodeSelection && first instanceof ReplaceStep && first.slice.size && first.from === sel.from && first.to === sel.to)) return null;
  const parts = partsAt(state.doc, sel.from);
  const slice = parts && editedContent(tr.doc, tr.mapping.map(sel.from, -1), tr.mapping.map(sel.to, 1));
  if (!slice) return null;
  const marked = state.tr, gone = revisionAttrs(author);
  for (const { pos, node } of parts) markDeleted(marked, marked.mapping.map(pos), marked.mapping.map(pos + node.nodeSize), gone);
  const last = parts[parts.length - 1], at = marked.mapping.map(last.pos + last.node.nodeSize);
  const end = insertTracked(marked, at, slice, revisionAttrs(author));
  return marked.setMeta(WHOLE_CUT_TABLE, true).setSelection(TextSelection.near(marked.doc.resolve(end), -1)).scrollIntoView();
}

// The way out for an edit over a selection no replay follows, one reaching over struck lines
// into a table say: all that is selected is struck, and what the edit left there comes after it.
// Null for an edit that changes text elsewhere too.
function strikeSelection(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const { selection: sel, doc } = state;
  if (sel.empty || sel instanceof CellSelection || !tr.mapping.mapResult(sel.from, 1).deletedAfter) return null;
  const from = tr.mapping.map(sel.from, -1), to = tr.mapping.map(sel.to, 1), end = tr.doc.content.size;
  if (tr.doc.textBetween(0, from) !== doc.textBetween(0, sel.from) || tr.doc.textBetween(to, end) !== doc.textBetween(sel.to, doc.content.size)) return null;
  const marked = state.tr;
  trackedReplace(marked, sel.from, sel.to, tr.doc.textBetween(from, to, '', ' ') ? editedContent(tr.doc, from, to) : null, author);
  return marked.setSelection(TextSelection.near(marked.doc.resolve(marked.mapping.map(sel.to, 1)), -1)).scrollIntoView();
}

// What an edit left in [from,to): the inline content alone where it sits in one block —
// the blocks it merged are no part of it — else the whole range, splits included.
function editedContent(doc: PMNode, from: number, to: number): Slice | null {
  if (to <= from) return null;
  let first = -1, last = -1;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isInline) return true;
    if (first < 0) first = Math.max(pos, from);
    last = Math.min(pos + node.nodeSize, to);
    return false;
  });
  return first >= 0 && doc.resolve(first).sameParent(doc.resolve(last)) ? doc.slice(first, last) : doc.slice(from, to);
}

// Nothing in [from,to) but the walls of blocks: no text, no object and no mark or line.
function onlyWalls(doc: PMNode, from: number, to: number, author: string): boolean {
  let inline = false;
  if (to > from) doc.nodesBetween(from, to, (n) => { inline ||= n.isInline; return !inline; });
  return to > from && !inline && !deleteRanges(doc, from, to, author).blocks.length;
}

// Delete at an item's end: the paragraph mark alone is struck, the lists stay until it is
// accepted. The caret goes past it, so the next press takes the text behind.
function markJoin(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const join = tr.getMeta(JOINED_MARK) as [number, number] | undefined;
  if (!join) return null;
  const marked = state.tr;
  markDeleted(marked, join[0], join[1], adjacentDeletion(state.doc, join[0], join[1], author) ?? revisionAttrs(author));
  return marked.setSelection(TextSelection.create(marked.doc, marked.mapping.map(join[1]))).scrollIntoView();
}

// The end of the paragraph before the caret's, over an edge of columns: Backspace would move the
// block across that edge, which no record holds, so the mark between the two is struck instead.
function markOverColumns({ doc, selection: { $from, empty } }: EditorState): number | null {
  const { attrs } = $from.parent;
  if (!empty || $from.parentOffset || !hasParagraphMark($from.parent) || attrs.breakBefore || attrs.sectionBreak || attrs.dropCap || LIST_NODES.has($from.node(-1).type.name)) return null;
  const $end = TextSelection.findFrom(doc.resolve($from.before()), -1, true)?.$from;
  const section = ($pos: ResolvedPos) => ($pos.node(1).type.name === 'columns' ? $pos.before(1) : -1);
  return $end && section($end) !== section($from) && nextParagraph(doc, $end.pos) === $from.pos ? $end.pos : null;
}

// A delete made of other steps (a join): its ranges struck through, in the document it
// started from. Null when the transaction inserts as well, or takes out no inline content
// (a lift only unwraps blocks: structure, which passes unrecorded).
function markPureDelete(tr: Transaction, state: EditorState, author: string): Transaction | null {
  if (!isPureDelete(tr, state)) return null;
  const marked = state.tr;
  const attrs = revisionAttrs(author);
  let content = false;
  tr.steps.forEach((step, i) => {
    if (retagged(step)) return;
    // Mapping.invert ignores a slice's bounds: the maps before this step, copied.
    const back = new Mapping(tr.mapping.maps.slice(0, i)).invert();
    step.getMap().forEach((oldStart, oldEnd) => {
      const from = marked.mapping.map(back.map(oldStart, 1), 1), to = marked.mapping.map(back.map(oldEnd, -1), -1);
      let inline = false;
      if (to > from) marked.doc.nodesBetween(from, to, (n) => { inline ||= n.isInline; return !inline; });
      // A join takes a paragraph mark out; a lift's ReplaceAroundStep only unwraps.
      if (!inline && !(step instanceof ReplaceStep && deleteRanges(marked.doc, from, to, author).blocks.length)) return;
      content = true;
      markDeleted(marked, from, to, attrs);
    });
  });
  return content ? marked : null;
}

// The block before the one `$pos` opens, where `$pos` is the start of a textblock.
function blockBefore($pos: ReturnType<PMNode['resolve']>): PMNode | null {
  if ($pos.depth === 0 || !$pos.parent.isTextblock || $pos.parentOffset) return null;
  const sel = TextSelection.findFrom($pos.doc.resolve($pos.before()), -1, true);
  return sel?.$from.parent ?? null;
}

// The attrs of the insertion the text just before `pos` belongs to, when the same author
// made it — what makes consecutive typing one change rather than one per keystroke, over
// a paragraph just started too.
function adjacentInsertion(doc: PMNode, pos: number, author: string): RevisionAttrs | null {
  const $pos = doc.resolve(pos), before = pos > 0 ? $pos.nodeBefore : null;
  return ownInsertion(before, author) ?? ownRecord((blockBefore($pos)?.attrs.revMark as RevMark | null | undefined)?.insertion, author);
}
const ownInsertion = (node: PMNode | null | undefined, author: string) => ownRecord(node?.marks.find((m) => m.type.name === 'insertion')?.attrs, author);
function ownRecord(attrs: Attrs | RevisionAttrs | null | undefined, author: string): RevisionAttrs | null {
  if (!attrs || attrs.moveId || String(attrs.author ?? '') !== author) return null;
  return { id: String(attrs.id), author, date: String(attrs.date) };
}

const moves = (tr: Transaction) => tr.getMeta('uiEvent') === 'drop' || !!tr.getMeta(MOVING);

// The author's own moved text moved on: all of it, so it stays the other half of that move.
function movedOn(doc: PMNode, from: number, to: number, author: string): RevisionAttrs | null {
  let id: string | null | undefined, attrs: RevisionAttrs | null = null;
  const insertionOf = (node: PMNode) => node.marks.find((m) => m.type.name === 'insertion')?.attrs as RevisionAttrs | undefined;
  doc.nodesBetween(from, to, (node) => {
    if (!node.isInline) return true;
    const own = insertionOf(node), move = own?.author === author ? own.moveId ?? null : null;
    id = id === undefined || id === move ? move : null;
    attrs ??= own ?? null;
    return false;
  });
  if (!id) return null;
  let left = false;
  doc.descendants((node, pos) => { left ||= node.isInline && (pos < from || pos >= to) && insertionOf(node)?.moveId === id; return !left; });
  return left ? null : attrs;
}

// The attrs of the deletion right beside [from,to), when the same author made it — what
// makes a run of Backspace or Delete one change rather than one per key, across a
// paragraph mark too.
function adjacentDeletion(doc: PMNode, from: number, to: number, author: string): RevisionAttrs | null {
  const $from = doc.resolve(from), $to = doc.resolve(to);
  const atEnd = $to.parent.isTextblock && $to.parentOffset === $to.parent.content.size;
  const beside = [
    $from.nodeBefore?.marks.find((m) => m.type.name === 'deletion')?.attrs,
    $to.nodeAfter?.marks.find((m) => m.type.name === 'deletion')?.attrs,
    (blockBefore($from)?.attrs.revMark as RevMark | null | undefined)?.deletion,
    atEnd ? ($to.parent.attrs.revMark as RevMark | null | undefined)?.deletion : undefined,
  ];
  for (const attrs of beside) {
    if (attrs && !attrs.moveId && String(attrs.author ?? '') === author) return { id: String(attrs.id), author, date: String(attrs.date) };
  }
  return null;
}

// A delete of all a section or cell held, with the empty paragraph it cannot do without.
function leavesEmpty(step: Step, doc: PMNode): boolean {
  if (!(step instanceof ReplaceStep) || step.slice.size !== 2 || step.slice.openStart || !step.slice.content.firstChild?.isTextblock) return false;
  const $from = doc.resolve(step.from), $to = doc.resolve(step.to);
  return step.to > step.from && $from.depth > 0 && !$from.parent.inlineContent && $from.parentOffset === 0
    && $to.depth === $from.depth && $to.parentOffset === $to.parent.content.size;
}

// A transaction that only removes content (backspace, delete, cut) — a replacement
// inserts as well, and its insertion half must still run.
function isPureDelete(tr: Transaction, state: EditorState): boolean {
  if (!tr.steps.length) return false;
  return tr.doc.content.size < state.doc.content.size
    && tr.steps.every((step, i) => {
      // A merged cell a deleted column runs through only gets narrower.
      if (retagged(step) || leavesEmpty(step, tr.docs[i])) return true;
      let inserted = 0;
      step.getMap().forEach((_os, _oe, ns, ne) => { inserted += ne - ns; });
      return inserted === 0;
    });
}

function revisionAttrs(author: string): RevisionAttrs {
  return { id: newRevisionId(), author, date: new Date().toISOString() };
}

// A change's mark over a range. A mark step only reaches text and atoms, so a text box in
// the range takes it as well as the text in it.
function markRange(tr: Transaction, from: number, to: number, mark: PMMark): void {
  tr.addMark(from, to, mark);
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isInline && !node.isLeaf && pos >= from && pos + node.nodeSize <= to) tr.setNodeMarkup(pos, null, node.attrs, mark.addToSet(node.marks));
    return !node.isInline;
  });
}

// Its counterpart. A mark step undone marks leaves alone, so a text box is unmarked by itself.
export function unmark(tr: Transaction, from: number, to: number, mark: PMMark | MarkType): void {
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isInline && !node.isLeaf && pos >= from && pos + node.nodeSize <= to) tr.removeNodeMark(pos, mark);
  });
  tr.removeMark(from, to, mark);
}

// Strike [from,to) through as one change, the paragraph marks in it too; the author's own
// pending insertion inside goes for real, and what is already struck through stays as it is.
function markDeleted(tr: Transaction, from: number, to: number, attrs: RevisionAttrs): void {
  const { kept, own, blocks } = deleteRanges(tr.doc, from, to, attrs.author);
  for (const keep of kept) markRange(tr, keep[0], keep[1], tr.doc.type.schema.marks.deletion.create(attrs));
  const start = tr.steps.length;
  for (const range of [...own].reverse()) tr.delete(range[0], range[1]);
  for (const block of [...blocks].reverse()) {
    const at = tr.mapping.slice(start).map(block, 1);
    const rev = (tr.doc.nodeAt(at)?.attrs.revMark ?? null) as RevMark | null;
    if (rev?.deletion) continue;
    if (rev?.insertion?.author === attrs.author) removeOwnMark(tr, at, attrs);
    else tr.setNodeAttribute(at, 'revMark', { ...rev, deletion: attrs });
  }
}

// The block after one's own mark joins this one, whose format is what a plain edit leaves.
// A block rejecting would empty is really that second block, so it keeps its record.
function removeOwnMark(tr: Transaction, pos: number, attrs: RevisionAttrs): void {
  const doc = tr.doc, block = doc.nodeAt(pos)!, next = nextParagraph(doc, pos + block.nodeSize - 1);
  let inserted = block.content.size > 0;
  block.forEach((node) => { inserted &&= node.marks.some((m) => m.type.name === 'insertion'); });
  removeParagraphMark(tr, pos, true);
  if (!inserted || next === null) return;
  const second = doc.nodeAt(next - 1)!;
  if (splitFrom(block, second) && !second.attrs.revFormat && sameLists(listChain(doc, pos), listChain(doc, next - 1))) return;
  tr.setNodeAttribute(pos, 'revFormat', second.attrs.revFormat);
  recordBlockFormat(tr, pos, doc, next - 1, attrs);
}

// Each paragraph mark that came in with [from,to) is an insertion. A block split in two
// hands the mark it had to its second half, the one that now ends with it.
function markInsertedParagraphs(tr: Transaction, from: number, to: number, attrs: RevisionAttrs): void {
  const blocks: { pos: number; end: number; rev: unknown }[] = [];
  const $from = tr.doc.resolve(from), holder = $from.start($from.sharedDepth(to));
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock || !hasParagraphMark(node)) return true;
    // The paragraph around a text box the range lies in.
    if (pos + 1 < holder) return true;
    const end = pos + node.nodeSize - 1;
    // Before a table only what came in with the range can go again: it, or what split from it.
    const fresh = pos >= from || end + 1 < to;
    if (end >= from && end < to && (fresh || nextParagraph(tr.doc, end) !== null)) blocks.push({ pos, end, rev: node.attrs.revMark });
    return false;
  });
  if (!blocks.length) return;
  // A range of only the closing tokens a fitted replace adds holds no paragraph mark.
  const opened = nextParagraph(tr.doc, blocks[0].end);
  if (blocks.length === 1 && blocks[0].pos < from && blocks[0].end === from && (opened === null || opened > to)) return;
  for (const { pos } of blocks) tr.setNodeAttribute(pos, 'revMark', { insertion: attrs });
  // A block that came in whole is new, whatever it was before.
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.attrs.revFormat && pos >= from && pos + node.nodeSize <= to) tr.setNodeAttribute(pos, 'revFormat', null);
    return !node.isTextblock;
  });
  // The fitted replace gives that half the slice's attrs, which name another block's mark.
  const first = blocks[0].rev, after = nextParagraph(tr.doc, blocks[blocks.length - 1].end);
  const split = blocks[0].pos < from && after !== null && after <= to;
  // Blocks that came in whole behind it: the last one ends where the block did.
  const whole = blocks[0].pos < from && blocks[blocks.length - 1].pos >= from;
  if (split) tr.setNodeAttribute(tr.doc.resolve(after).before(), 'revMark', first ?? null);
  else if (first && whole) tr.setNodeAttribute(blocks[blocks.length - 1].pos, 'revMark', first);
  // Enter at a block's start: the block is the second half, and its format change with it.
  const head = tr.doc.nodeAt(blocks[0].pos)!;
  if (split && allNew(tr.doc, blocks[0].pos) && head.attrs.revFormat) {
    const pos = tr.doc.resolve(after).before(), { type, attrs: now } = tr.doc.nodeAt(pos)!, { old } = head.attrs.revFormat as RevFormat;
    // A page break stays above the cut, and its record with it.
    if (!old || !sameBlockFormat(blockFormat(type.name, now), old)) tr.setNodeAttribute(pos, 'revFormat', head.attrs.revFormat).setNodeAttribute(blocks[0].pos, 'revFormat', null);
  }
}

// The rows and the columns that came in whole: a column only as a new cell in every row
// but those a merged cell widens through it. One transaction's lines are one change.
function markInsertedLines(tr: Transaction, ranges: [number, number][], attrs: RevisionAttrs): void {
  const cells = new Map<number, number[]>();
  for (const [from, to] of ranges) {
    tr.doc.nodesBetween(from, to, (node, pos) => {
      const line = tableLine(node), whole = pos >= from && pos + node.nodeSize <= to;
      if (!line || !whole) return true;
      if (line === 'row') tr.setNodeAttribute(pos, 'revMark', { insertion: attrs });
      else {
        const $pos = tr.doc.resolve(pos), table = $pos.before($pos.depth - 1);
        cells.set(table, [...(cells.get(table) ?? []), pos - table - 1]);
      }
      return false;
    });
  }
  for (const [at, fresh] of cells) {
    const table = tr.doc.nodeAt(at)!, map = TableMap.get(table);
    const whole = (col: number) => Array.from({ length: map.height }, (_, row) => map.map[row * map.width + col])
      .every((cell) => fresh.includes(cell) || table.nodeAt(cell)!.attrs.colspan > 1);
    if (fresh.every((cell) => whole(map.colCount(cell)))) for (const cell of fresh) tr.setNodeAttribute(at + 1 + cell, 'revMark', { insertion: attrs });
  }
}

// The new content lands at `at` (after any text it replaces, which stays struck out),
// marked as an insertion. Returns where it ends.
// Blocks put above the one at `at` replace its opening token (`putAbove`), from `open` on.
function insertTracked(tr: Transaction, at: number, slice: Slice, attrs: RevisionAttrs, open = at): number {
  const before = tr.steps.length, doc = tr.doc;
  tr.replace(open, at, slice);
  // The ranges the fitted replace actually inserted: it may close and reopen blocks
  // around the slice, so its size says nothing about where the new content lies.
  const { insertion, deletion, formatChange } = tr.doc.type.schema.marks;
  const ranges = newRanges(tr, before);
  for (const [from, to] of ranges) {
    tr.removeMark(from, to, deletion).removeMark(from, to, insertion).removeMark(from, to, formatChange);
    markRange(tr, from, to, insertion.create(attrs));
    markInsertedParagraphs(tr, from, to, attrs);
  }
  markInsertedLines(tr, ranges, attrs);
  const end = tr.mapping.slice(before).map(at, 1);
  if (open < at) tr.setNodeAttribute(tr.doc.resolve(end).before(), 'revMark', doc.nodeAt(open)!.attrs.revMark);
  recordTail(tr, doc, at, end, (pos) => tr.mapping.slice(before).map(pos, 1), attrs);
  return end;
}

// Whether the textblock at `pos` came in whole, its mark included.
function allNew(doc: PMNode, pos: number): boolean {
  const node = doc.nodeAt(pos)!, end = pos + node.nodeSize - 1;
  return !!(node.attrs.revMark as RevMark | null)?.insertion && (!node.content.size || behindInserted(doc, end) < end);
}

// An edit of new blocks may change what they would hand to the first old one below them when
// rejected: that one records that its format stays.
function guardTails(tr: Transaction, transactions: readonly Transaction[], attrs: RevisionAttrs): void {
  const spots = new Set<number>(), own = tr.steps.length;
  transactions.forEach((t, ti) => {
    if (t.getMeta(MOVED) || rebuilds(t)) return;
    t.steps.forEach((step, i) => {
      const onward = [t.mapping.slice(i + 1), ...transactions.slice(ti + 1).map((u) => u.mapping), ...(t === tr ? [] : [tr.mapping.slice(0, own)])];
      const add = (pos: number) => spots.add(onward.reduce((p, m) => m.map(p, 1), pos));
      if (step instanceof AttrStep && !UNFORMATTED_ATTRS.has(step.attr)) add(step.pos);
      step.getMap().forEach((_os, _oe, _ns, ne) => add(ne));
    });
  });
  for (const spot of spots) {
    const $at = tr.doc.resolve(spot);
    let at = $at.parent.isTextblock ? $at.before() : spot, node = tr.doc.nodeAt(at);
    while (node && hasParagraphMark(node) && allNew(tr.doc, at)) { at += node.nodeSize; node = at < tr.doc.content.size ? tr.doc.nodeAt(at) : null; }
    if (node?.content.size && hasParagraphMark(node) && staysAbove(tr.doc, at, node)) recordBlockFormat(tr, at, tr.doc, at, attrs, undefined, 'below');
  }
}

// Whether rejecting would keep a new block above the one at `pos` in its stead, as the half
// an Enter opened, and under another format than `old`.
function staysAbove(doc: PMNode, pos: number, old: PMNode, recorded = false): boolean {
  const below = doc.nodeAt(pos)!, was = blockFormat(old.type.name, old.attrs);
  // Rejecting leaves it empty, where all its text is new.
  const bare = behindInserted(doc, pos + below.nodeSize - 1) === pos + 1;
  if (below.attrs.revFormat && !recorded) return false;
  for (let at = pos, node = doc.resolve(at).nodeBefore; node?.isTextblock; node = doc.resolve(at).nodeBefore) {
    if (!allNew(doc, at - node.nodeSize)) return false;
    // One of another kind goes, and the block above it meets the old one.
    const stays = !old.content.size || bare || splitFrom(node, below);
    if (stays && !sameBlockFormat(blockFormat(node.type.name, node.attrs), was)) return true;
    at -= node.nodeSize;
  }
  return false;
}

// Whether a slice brings a textblock, not only the walls of lists a wrapping splits.
function holdsBlock(slice: Slice): boolean {
  let found = false;
  slice.content.descendants((n) => { found ||= n.isTextblock; return !found; });
  return found;
}

// The same for the blocks the user's edits put in without taking anything out.
function recordTails(tr: Transaction, transactions: readonly Transaction[], attrs: RevisionAttrs): void {
  transactions.forEach((t, ti) => {
    if (t.getMeta('appendedTransaction') || t.getMeta(MOVED) || rebuilds(t)) return;
    t.steps.forEach((step, i) => {
      // A list pasted into text goes around what follows it there.
      const around = step instanceof ReplaceAroundStep && t.docs[i].resolve(step.from).parent.isTextblock;
      if (!around && !(step instanceof ReplaceStep && (step.to === step.from || putAbove(step, t.docs[i])))) return;
      if (!holdsBlock(step.slice)) return;
      const was = blockStartingAt(t.docs[i], behindInserted(t.docs[i], step.from));
      const block = was == null ? null : t.docs[i].nodeAt(was)!;
      // An Enter at a block's end leaves the first one, with its format.
      const enter = !!step.slice.openStart && step.slice.size === 2 * step.slice.openStart && t.docs[i].resolve(step.from).nodeAfter === null;
      if (!block || (enter && !block.attrs.revFormat)) return;
      const onward = [t.mapping.slice(i), ...transactions.slice(ti + 1).map((u) => u.mapping), tr.mapping];
      const map = (pos: number) => onward.reduce((p, m) => m.map(p, 1), pos);
      // The slice's last block took the place of the block's own opening, and of its mark.
      const tail = step.to > step.from && !around ? tr.doc.resolve(map(step.to)) : null;
      if (tail?.parent.isTextblock) tr.setNodeAttribute(tail.before(), 'revMark', block.attrs.revMark);
      recordTail(tr, t.docs[i], step.from, map(around ? step.gapFrom : step.to), map, attrs);
    });
  });
}

// Blocks put in at `at`, a block's start, hand what follows them (`end` in `tr`) to their last
// block or its list, and the first takes the mark: rejecting needs the format the block had.
function recordTail(tr: Transaction, doc: PMNode, at: number, end: number, map: (pos: number) => number, attrs: RevisionAttrs): void {
  const was = blockStartingAt(doc, behindInserted(doc, at)), $end = tr.doc.resolve(end);
  const now = $end.parent.isTextblock ? $end.before() : blockStartingAt(tr.doc, end);
  if (was == null || now == null || !hasParagraphMark(tr.doc.nodeAt(now)!) || !hasParagraphMark(doc.nodeAt(was)!)) return;
  // A block that is new as a whole goes when rejected.
  if (allNew(doc, was)) return;
  tr.setNodeAttribute(now, 'revFormat', doc.nodeAt(was)!.attrs.revFormat);
  recordBlockFormat(tr, now, doc, was, attrs);
  if (staysAbove(tr.doc, now, doc.nodeAt(was)!)) recordBlockFormat(tr, now, doc, was, attrs, undefined, 'below');
  // The blocks after it in its lists go along into the slice's lists: changes of theirs too.
  const $was = doc.resolve(was);
  let depth = 1;
  while (depth <= $was.depth && !LISTS.has($was.node(depth).type.name)) depth++;
  if (depth > $was.depth) return;
  doc.nodesBetween(was + doc.nodeAt(was)!.nodeSize, $was.after(depth), (node, pos) => {
    if (node.isTextblock) recordBlockFormat(tr, map(pos), doc, pos, attrs);
    return !node.isTextblock;
  });
}

// The start of the block `pos` lies in where only inserted text comes before it, else `pos`.
function behindInserted(doc: PMNode, pos: number): number {
  const $pos = doc.resolve(pos);
  if (!$pos.parent.isTextblock) return pos;
  let own = true;
  doc.nodesBetween($pos.start(), pos, (node) => { if (node.isInline) own &&= node.marks.some((m) => m.type.name === 'insertion'); return !node.isInline; });
  return own ? $pos.start() : pos;
}

// The textblock whose content `pos` opens, past the lists around it.
function blockStartingAt(doc: PMNode, pos: number): number | null {
  const $pos = doc.resolve(pos);
  if ($pos.parent.isTextblock) return $pos.parentOffset ? null : $pos.before();
  let node = $pos.nodeAfter, at = pos;
  while (node && !node.isTextblock) { node = node.firstChild; at++; }
  return node ? at : null;
}

/**
 * A replacement recorded by `author` whether or not recording is on: [from,to) struck
 * through, `slice` inserted after it. Either half may be empty.
 */
export function trackedReplace(tr: Transaction, from: number, to: number, slice: Slice | null, author: string): Transaction {
  const start = tr.steps.length;
  if (to > from) markDeleted(tr, from, to, revisionAttrs(author));
  if (slice?.size) insertTracked(tr, tr.mapping.slice(start).map(to), slice, revisionAttrs(author));
  return tr.setMeta(RECORDING, true);
}

/** The document with every change rejected, and where a position of it stands there. */
export function rejectedDoc(doc: PMNode): { doc: PMNode; map: (pos: number, assoc: number) => number } {
  const { tr } = EditorState.create({ doc });
  settleEverything(tr, false);
  return { doc: tr.doc, map: (pos, assoc) => tr.mapping.map(pos, assoc) };
}

/** Accepts the part of the changes that lies in [from,to); with `formats` the format changes alone. */
export function acceptWithin(tr: Transaction, from: number, to: number, formats: boolean): void {
  const inside = revisions(tr.doc).filter((r) => !formats || r.kind === 'formatChange')
    .map((r) => ({ ...r, spans: r.spans.filter(([a, b]) => a >= from && b <= to), marks: r.marks.filter((pos) => pos >= from && pos < to) }));
  apply(tr, inside.filter((r) => r.spans.length || r.marks.length), true);
}

/** `trackedReplace` with no content, over changes others recorded, where `working` is to be
 *  handed on as insertions: what is recorded as new stays that, and struck text is new as well. */
export function trackedAsNew(tr: Transaction, from: number, to: number, working: string, author: string): void {
  const { insertion } = tr.doc.type.schema.marks, attrs = revisionAttrs(author);
  const has = (node: PMNode, kind: MarkedKind) => node.marks.some((m) => m.type.name === kind);
  const eachIn = (see: (node: PMNode, from: number, to: number) => void) => tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isInline) see(node, Math.max(from, pos), Math.min(to, pos + node.nodeSize));
    return !node.isInline;
  });
  eachIn((node, a, b) => { if (has(node, 'deletion') && !has(node, 'insertion')) markRange(tr, a, b, insertion.create(attrs)); });
  for (const pos of deleteRanges(tr.doc, from, to, working).blocks) {
    const rev = tr.doc.nodeAt(pos)!.attrs.revMark as RevMark | null;
    if (rev?.deletion && !rev.insertion) tr.setNodeAttribute(pos, 'revMark', { ...rev, insertion: attrs });
  }
  trackedReplace(tr, from, to, null, working);
  eachIn((node, a, b) => {
    const own = node.marks.find((m) => m.type.name === 'deletion' && m.attrs.author === working);
    if (!own || !has(node, 'insertion')) return;
    unmark(tr, a, b, own);
  });
  for (const pos of deleteRanges(tr.doc, from, to, working).blocks) {
    const rev = tr.doc.nodeAt(pos)!.attrs.revMark as RevMark | null;
    if (rev?.insertion && rev.deletion?.author === working) tr.setNodeAttribute(pos, 'revMark', { insertion: rev.insertion });
  }
}

/** Hands the changes recorded under `working` to `author`; `swap` makes each the opposite one. */
export function claimRevisions(tr: Transaction, working: string, author: string, swap: boolean): void {
  const { marks } = tr.doc.type.schema;
  for (const r of revisions(tr.doc)) {
    if (r.author !== working || r.kind === 'formatChange') continue;
    const kind = swap ? (r.kind === 'insertion' ? 'deletion' : 'insertion') : r.kind;
    for (const pos of r.marks) {
      const { [r.kind as MarkedKind]: attrs, ...rest } = tr.doc.nodeAt(pos)!.attrs.revMark as RevMark;
      tr.setNodeAttribute(pos, 'revMark', { ...rest, [kind]: { ...attrs, author } });
    }
    for (const [from, to] of r.spans) tr.doc.nodesBetween(from, to, (node, pos) => {
      const old = node.marks.find((m) => m.type.name === r.kind && m.attrs.author === working);
      if (!old) return true;
      const mark = marks[kind].create({ ...old.attrs, author });
      if (node.isLeaf || node.isText) tr.removeMark(pos, pos + node.nodeSize, old).addMark(pos, pos + node.nodeSize, mark);
      else tr.setNodeMarkup(pos, null, node.attrs, mark.addToSet(old.removeFromSet(node.marks)));
      // A text box's own text carries the change as well.
      return !node.isLeaf && !node.isText;
    });
  }
}

/** Records the formatting steps `tr` holds as `author`'s, whether or not recording is on. */
export function trackedFormat(tr: Transaction, author: string): Transaction {
  recordFormats(tr, [tr], revisionAttrs(author));
  return tr.setMeta(RECORDING, true);
}

/** Gives the table, row or cell at `at` what `like` has where they differ, `author`'s record of it
 *  naming the one it had; with `keep` it stays as it is, over `like` as the record. */
export function trackedTableFormat(tr: Transaction, at: number, like: PMNode, author: string, keep: boolean): void {
  const node = tr.doc.nodeAt(at)!;
  const want = tableDifference({ type: like.type.name, attrs: like.attrs }, { type: node.type.name, attrs: node.attrs }, defaultsOf(node));
  if (!want) return;
  if (!keep) {
    const defaults = defaultsOf(node), attrs = Object.fromEntries(Object.entries(want.attrs).map(([k, v]) => [k, v ?? defaults[k]]));
    tr.setNodeMarkup(at, tr.doc.type.schema.nodes[want.type], { ...node.attrs, ...attrs });
  }
  recordTableFormat(tr, at, keep ? like : node, revisionAttrs(author));
}
/** Whether two tables, rows or cells in one place differ in format. */
export const tableRestyled = (a: PMNode, b: PMNode): boolean =>
  !!partOf(a) && !!tableDifference({ type: a.type.name, attrs: a.attrs }, { type: b.type.name, attrs: b.attrs }, defaultsOf(a));

// The parts of [from,to) a delete strikes through, the author's own pending insertions it
// removes outright (text already struck through is in neither), and the blocks whose
// paragraph mark lies inside, with the rows and cells it covers whole.
// Whether [from,to) takes the whole list or columns section `pos` lies in, so even its last
// block, whose mark has no next block to join, goes with it.
function wrapperTaken(doc: PMNode, pos: number, from: number, to: number): boolean {
  const $pos = doc.resolve(pos);
  if ($pos.depth < 1 || !WRAPPERS.has($pos.node(1).type.name)) return false;
  let inCell = false;
  for (let d = 2; d <= $pos.depth; d++) inCell ||= !!$pos.node(d).type.spec.tableRole;
  return !inCell && from <= $pos.before(1) && to >= $pos.after(1);
}
const WRAPPERS = new Set(['bulletList', 'orderedList', 'columns']);

function deleteRanges(doc: PMNode, from: number, to: number, author: string): { kept: [number, number][]; own: [number, number][]; blocks: number[] } {
  const kept: [number, number][] = [], own: [number, number][] = [], blocks: number[] = [];
  let cursor = from, rowEnd = 0;
  doc.nodesBetween(from, to, (node, pos) => {
    const line = tableLine(node);
    // A column goes cell by cell; a cell a longer range runs through only loses its text.
    const whole = line === 'row' ? pos >= from && pos + node.nodeSize <= to : pos === from && pos + node.nodeSize === to;
    if (line && whole && pos >= rowEnd) {
      blocks.push(pos);
      if (line === 'row') rowEnd = pos + node.nodeSize;
    }
    if (hasParagraphMark(node)) {
      const end = pos + node.nodeSize - 1;
      if (end >= from && end < to && (nextParagraph(doc, end) !== null || wrapperTaken(doc, pos, from, to))) blocks.push(pos);
    }
    // A picture or field is inline as text is: one still pending goes as its text would. A
    // text box the range lies in is only its place.
    if (!node.isInline || (from > pos && to < pos + node.nodeSize && !node.isText && !node.isLeaf)) return true;
    const s = Math.max(from, pos), e = Math.min(to, pos + node.nodeSize);
    const ins = node.marks.find((m) => m.type.name === 'insertion');
    const skip = ins && String(ins.attrs.author ?? '') === author ? own
      : node.marks.some((m) => m.type.name === 'deletion') ? [] : null;
    if (skip) {
      if (s > cursor) kept.push([cursor, s]);
      skip.push([s, e]);
      cursor = e;
    }
    return false;
  });
  if (cursor < to) kept.push([cursor, to]);
  return { kept, own, blocks };
}
