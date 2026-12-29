// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Fragment, Mark, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import type { HfDoc } from '../storage/headerFooter';
import { StateStep } from './extensions/stateHistory';
import { blockFormat, claimRevisions, RECORDING, sameBlockFormat, settledDoc, tableRestyled, trackedFormat, trackedReplace, trackedTableFormat, UNFORMATTED_ATTRS, UNFORMATTED_MARKS } from './extensions/trackChanges';
import { dateTimeFieldText, type DateTimeFieldAttrs } from './extensions/dateTimeField';
import { ZONE_SETTLED, zoneNodeOf, zoneNodes } from './zoneReview';

// Compare and merge: what separates this document from another, as recorded changes in this
// one. Blocks are aligned by their text, and those that differ word by word; hunks run from
// the end, so each still holds the positions of the document as it was.

type Hunk = { from: number; to: number; slice: Slice | null };
/** Two textblocks, or two tables, rows or cells paired, which may differ in format: `pos` is this one's; `edited` when their text differs too. */
type Pair = { pos: number; here: PMNode; there: PMNode; edited?: boolean };
type Token = { key: string; from: number; to: number; node?: PMNode };

// Past this the table costs more than the answer is worth: the stretch is replaced whole.
const MAX_CELLS = 16_000_000;
const CONTAINERS = new Set(['columns', 'bulletList', 'orderedList', 'listItem', 'tableRow', 'tableCell', 'tableHeader', 'taskList', 'taskItem']);
const WORD = /\s+|[\p{L}\p{N}_]+|./gu;

const struck = (node: PMNode) => node.marks.some((m) => m.type.name === 'deletion');

// A text box's text is its own: it is compared inside the box, not as the block's.
function shownText(node: PMNode): string {
  let text = '';
  node.descendants((child) => { if (child.isText && !struck(child)) text += child.text; return !child.isInline; });
  return text;
}

// A header cell is a cell: which of them it is, is its format.
const kind = (node: PMNode) => (node.type.name === 'tableHeader' ? 'tableCell' : node.type.name);

// What makes two blocks the same one: their kind and text. Format is left out, so a block
// differing only in that stays as it is here; a block with no text of its own is its JSON.
function blockKey(node: PMNode): string {
  if (node.isTextblock) return `${node.type.name}:${String(node.attrs.level ?? '')}:${shownText(node)}:${tokens(node, 0).map((t) => (t.key.startsWith('\0') ? t.key : '')).join('')}`;
  return node.textContent ? `${kind(node)}:${shownText(node)}` : JSON.stringify(node.toJSON());
}

// An atom's attrs its own plugin recounts after every edit: a caption's number, a citation's
// label. A figure added ahead renumbers the rest, which is no change of theirs.
const DERIVED: Record<string, string[]> = { sequenceField: ['number', 'chapter'], bibliographyEntry: ['text'] };

function atomKey(node: PMNode): Record<string, unknown> {
  // A note anchor is its kind: each file numbers its notes its own way.
  if (node.type.name === 'noteRef') return { kind: node.attrs.kind };
  // A date is what it shows; one kept up to date is its picture, whatever moment it holds.
  if (node.type.name === 'dateTimeField') return node.attrs.fixed ? { text: shownDate(node) } : { kind: node.attrs.kind, format: node.attrs.format };
  const derived = DERIVED[node.type.name];
  return derived ? Object.fromEntries(Object.entries(node.attrs).filter(([k]) => !derived.includes(k))) : node.attrs;
}

const shownDate = (node: PMNode) => dateTimeFieldText(node.attrs as DateTimeFieldAttrs);

// A .docx has no field for a date that stands still and keeps its text: where `other` reads
// just that behind the same start of a paragraph, it gets the field of `doc`.
function withFixedDates(doc: PMNode, other: PMNode): PMNode {
  const dates = new Map<string, PMNode>();
  const eachDate = (d: PMNode, see: (block: PMNode, pos: number, before: string) => void) => d.descendants((block, pos) => {
    if (block.isTextblock) see(block, pos + 1, `${block.type.name}:`);
    return true;
  });
  eachDate(doc, (block, _pos, start) => {
    let before = start;
    block.forEach((child) => {
      if (struck(child)) return;
      const date = child.type.name === 'dateTimeField' && child.attrs.fixed ? shownDate(child) : null;
      if (date) dates.set(`${before}\0${date}`, child);
      before += date ?? child.text ?? '\0';
    });
  });
  if (!dates.size) return other;
  const found: { from: number; to: number; field: PMNode }[] = [];
  eachDate(other, (block, pos, start) => {
    let shown = start;
    const at: number[] = [];
    block.forEach((child, offset) => {
      const text = child.text ?? '\0';
      for (let k = 0; k < text.length; k++) at[shown.length + k] = pos + offset + k;
      shown += text;
    });
    at[shown.length] = pos + block.content.size;
    for (const [key, field] of dates) {
      const plain = key.replace(/\0(?=[^\0]*$)/, '');
      const from = plain.length - shownDate(field).length;
      if (shown.startsWith(plain)) found.push({ from: at[from], to: at[plain.length], field });
    }
  });
  if (!found.length) return other;
  const { tr } = EditorState.create({ doc: other });
  for (const { from, to, field } of found.sort((a, b) => b.from - a.from)) {
    const marks = tr.doc.resolve(from + 1).marks();
    tr.replaceWith(from, to, field.type.create(field.attrs, null, marks));
  }
  return tr.doc;
}

// A textblock's words, spaces and atoms; `start` is the position of its content.
function tokens(block: PMNode, start: number): Token[] {
  const out: Token[] = [];
  block.forEach((child, offset) => {
    const at = start + offset;
    if (struck(child)) return;
    const attrs = atomKey(child);
    if (!child.isText) { out.push({ key: `\0${child.type.name}:${JSON.stringify(attrs)}`, from: at, to: at + child.nodeSize, node: child }); return; }
    for (const m of child.text!.matchAll(WORD)) out.push({ key: m[0], from: at + m.index, to: at + m.index + m[0].length });
  });
  return out;
}

// The index pairs of a longest common subsequence, in order.
function align(a: string[], b: string[]): [number, number][] {
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const pairs: [number, number][] = Array.from({ length: head }, (_, i) => [i, i]);
  const n = a.length - head - tail, m = b.length - head - tail;
  if (n && m && n * m <= MAX_CELLS) {
    const lengths = new Uint32Array((n + 1) * (m + 1)), at = (i: number, j: number) => i * (m + 1) + j;
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      lengths[at(i, j)] = a[head + i] === b[head + j] ? lengths[at(i + 1, j + 1)] + 1 : Math.max(lengths[at(i + 1, j)], lengths[at(i, j + 1)]);
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[head + i] === b[head + j]) pairs.push([head + i++, head + j++]);
      else if (lengths[at(i + 1, j)] >= lengths[at(i, j + 1)]) i++;
      else j++;
    }
  }
  for (let i = tail; i > 0; i--) pairs.push([a.length - i, b.length - i]);
  return pairs;
}

function diffText(block: PMNode, start: number, other: PMNode, out: Hunk[], same: Pair[]): void {
  const a = tokens(block, start), b = tokens(other, 0), pairs = align(a.map((t) => t.key), b.map((t) => t.key));
  let i = 0, j = 0;
  for (const [x, y] of [...pairs, [a.length, b.length] as [number, number]]) {
    // A text box kept in place: what differs is inside it.
    const box = a[x]?.node;
    if (box && !box.isLeaf && y < b.length) diffChildren(box, a[x].from + 1, b[y].node!, out, same);
    if (x > i || y > j) {
      const from = i ? a[i - 1].to : start, to = x > i ? a[x - 1].to : from;
      const slice = y > j ? new Slice(other.slice(b[j].from, b[y - 1].to).content, 0, 0) : null;
      out.push({ from: x > i ? a[i].from : from, to, slice });
    }
    i = x + 1;
    j = y + 1;
  }
}

// What two blocks in the same place share to be told apart inside: a table only while its
// shape holds; `own` keeps any other block apart.
function shape(node: PMNode, own: string): string {
  if (node.isTextblock) return `${node.type.name}:${String(node.attrs.level ?? '')}`;
  if (node.type.name === 'table') return `table:${node.childCount}:${node.firstChild?.childCount}`;
  if (node.type.name === 'tableRow') return `tableRow:${node.childCount}`;
  return CONTAINERS.has(node.type.name) ? kind(node) : `\0${own}`;
}

function diffChildren(parent: PMNode, start: number, other: PMNode, out: Hunk[], same: Pair[]): void {
  if (tableRestyled(parent, other)) same.push({ pos: start - 1, here: parent, there: other });
  const here: { node: PMNode; pos: number }[] = [], there: PMNode[] = [];
  parent.forEach((node, offset) => { here.push({ node, pos: start + offset }); });
  other.forEach((node) => { if (node.type.name !== 'noteSection') there.push(node); });
  const own = here.filter(({ node }) => node.type.name !== 'noteSection');
  const end = start + parent.content.size - (own.length < here.length ? here[here.length - 1].node.nodeSize : 0);
  const pairs = align(own.map(({ node }) => blockKey(node)), there.map(blockKey));
  // What lies between two blocks of one key, own[i,x) against there[j,y), each block taken
  // out or put in whole.
  const replace = (i: number, x: number, j: number, y: number) => {
    if (i === x && j === y) return;
    let from = i < own.length ? own[i].pos : end, to = i < x ? own[x - 1].pos + own[x - 1].node.nodeSize : from;
    // The new blocks go in ahead of the old: the last old block's mark then has a block after it to join.
    if (j < y) out.push({ from, to: from, slice: new Slice(Fragment.fromArray(there.slice(j, y)), 0, 0) });
    // The last block has no mark of its own to strike: the one before it goes in its stead.
    else if (to === end && i > 0 && own[i - 1].node.isTextblock && to > from) { from--; to--; }
    if (to > from) out.push({ from, to, slice: null });
  };
  let i = 0, j = 0;
  for (const [x, y] of [...pairs, [own.length, there.length] as [number, number]]) {
    // Between them, the blocks of one shape are compared inside, in order; the rest replaced.
    const inner = align(own.slice(i, x).map(({ node }, k) => shape(node, `a${k}`)), there.slice(j, y).map((node, k) => shape(node, `b${k}`)));
    for (const [a, b] of [...inner.map(([a, b]) => [a + i, b + j]), [x, y]]) {
      replace(i, a, j, b);
      if (a < x) {
        const { node, pos } = own[a];
        if (node.isTextblock) { same.push({ pos, here: node, there: there[b], edited: true }); diffText(node, pos + 1, there[b], out, same); }
        else diffChildren(node, pos + 1, there[b], out, same);
      }
      i = a + 1;
      j = b + 1;
    }
    // The same text: a textblock may differ in format, a container inside.
    if (x < own.length && y < there.length) {
      const { node, pos } = own[x];
      if (node.isTextblock) { same.push({ pos, here: node, there: there[y] }); diffText(node, pos + 1, there[y], out, same); }
      else if (shape(node, 'a') === shape(there[y], 'b')) diffChildren(node, pos + 1, there[y], out, same);
    }
    i = x + 1;
    j = y + 1;
  }
}

// The notes, paired in order where both documents have as many of each kind; else their
// text is left alone, as a note without its anchor cannot be inserted.
function diffNotes(doc: PMNode, other: PMNode, out: Hunk[], same: Pair[]): void {
  const section = (d: PMNode) => (d.lastChild?.type.name === 'noteSection' ? d.lastChild : null);
  const here = section(doc), there = section(other);
  if (!here || !there || here.childCount !== there.childCount) return;
  const start = doc.content.size - here.nodeSize + 1;
  here.forEach((note, offset, i) => {
    const theirs = there.child(i);
    if (theirs.attrs.kind !== note.attrs.kind) return;
    if (blockKey(note) === blockKey(theirs)) same.push({ pos: start + offset, here: note, there: theirs });
    else { same.push({ pos: start + offset, here: note, there: theirs, edited: true }); diffText(note, start + offset + 1, theirs, out, same); }
  });
}

// Each character and atom shown, with the format marks it carries; `skip` leaves out the
// text that comparing struck or inserted, so a block of edited text reads as one side.
function shownRuns(block: PMNode, start: number, skip?: string): { from: number; to: number; marks: readonly Mark[] }[] {
  const out: { from: number; to: number; marks: readonly Mark[] }[] = [];
  block.forEach((child, offset) => {
    const ours = (kind: string) => child.marks.some((m) => m.type.name === kind && m.attrs.author === WORKING);
    if ((struck(child) && !ours('deletion')) || (skip && ours(skip))) return;
    const at = start + offset, marks = child.marks.filter((m) => !UNFORMATTED_MARKS.has(m.type.name));
    if (child.isText) for (let k = 0; k < child.text!.length; k++) out.push({ from: at + k, to: at + k + 1, marks });
    else out.push({ from: at, to: at + child.nodeSize, marks });
  });
  return out;
}

// The blocks whose own format a change can record; a note's attrs are who it is.
const BLOCKS = new Set(['paragraph', 'heading']);
const sameMarks = (a: readonly Mark[], b: readonly Mark[]) => a.length === b.length && a.every((m) => b.some((n) => n.eq(m)));

// Gives the block at `pos` in `tr` the format of `like`: its runs' format marks and its own attrs.
function restyle(tr: Transaction, pos: number, like: PMNode, skip?: string): void {
  const block = tr.doc.nodeAt(pos)!, schema = tr.doc.type.schema;
  const mine = shownRuns(block, pos + 1, skip), theirs = shownRuns(like, 0);
  mine.forEach((run, k) => {
    const want = (theirs[k]?.marks ?? []).map((m) => schema.markFromJSON(m.toJSON()));
    if (sameMarks(run.marks, want)) return;
    for (const m of run.marks) if (!want.some((w) => w.eq(m))) tr.removeMark(run.from, run.to, m);
    for (const m of want) tr.addMark(run.from, run.to, m);
  });
  if (BLOCKS.has(block.type.name)) for (const [k, v] of Object.entries(like.attrs)) {
    if (!UNFORMATTED_ATTRS.has(k) && k in block.attrs && JSON.stringify(block.attrs[k]) !== JSON.stringify(v)) tr.setNodeAttribute(pos, k, v);
  }
}

// Whether a pair differs in format; tables, rows and cells are paired only where they do.
function restyled({ here, there }: Pair): boolean {
  if (!here.isTextblock) return true;
  const a = shownRuns(here, 0), b = shownRuns(there, 0);
  return (BLOCKS.has(here.type.name) && !sameBlockFormat(blockFormat(here.type.name, here.attrs), blockFormat(there.type.name, there.attrs)))
    || a.some((run, k) => !sameMarks(run.marks, b[k]?.marks ?? []));
}

// The format differences, recorded as format changes: `theirs` takes the file's format with
// this one's as the record; else this one's stays, recorded over the file's. Runs only once
// the text is recorded and before it is claimed: the file's side of an edited block is the
// block without the text comparing struck, this one's without the text it inserted.
function recordFormatDifferences(tr: Transaction, pairs: Pair[], author: string, theirs: boolean): void {
  // One change per block, as a hunk of text is one: each is accepted or rejected on its own.
  for (const p of pairs) {
    const at = tr.mapping.map(p.pos);
    if (!p.here.isTextblock) { trackedTableFormat(tr, at, p.there, author, !theirs); continue; }
    const [file, mine] = p.edited ? ['deletion', 'insertion'] : [undefined, undefined];
    const before = EditorState.create({ doc: tr.doc }).tr;
    if (!theirs) restyle(before, at, p.there, file);
    const edit = EditorState.create({ doc: before.doc }).tr;
    if (theirs) restyle(edit, at, p.there, file);
    else restyle(edit, at, p.here, mine);
    trackedFormat(edit, author);
    for (const step of [...before.steps, ...edit.steps]) tr.step(step);
  }
}

const WORKING = '\0compare';

/**
 * Records in `tr`, by `author`, what separates its document from `other`. `theirs` takes
 * this document as the older one: accepting gives `other`. Else this one is the newer:
 * accepting keeps it and rejecting gives `other`. Returns whether anything differs.
 */
export function recordDifferences(tr: Transaction, other: PMNode, author: string, theirs: boolean): boolean {
  const hunks: Hunk[] = [], same: Pair[] = [];
  other = withFixedDates(tr.doc, other);
  diffChildren(tr.doc, 0, other, hunks, same);
  diffNotes(tr.doc, other, hunks, same);
  const formats = same.filter((p) => p.edited || restyled(p));
  hunks.sort((a, b) => b.from - a.from || b.to - a.to);
  for (const { from, to, slice } of hunks) trackedReplace(tr, from, to, slice, WORKING);
  recordFormatDifferences(tr, formats, author, theirs);
  claimRevisions(tr, WORKING, author, !theirs);
  return hunks.length > 0 || formats.length > 0;
}

/**
 * The same for the headers and footers the pages show, each against the file's zone of
 * that id (`fileZone`; null = the file has it empty), written into the body's `tr` as
 * zone states, so one undo takes back body and zones. Returns whether any zone differs.
 */
export function recordZoneDifferences(tr: Transaction, fileZone: (id: string) => HfDoc, author: string, theirs: boolean): boolean {
  let differs = false;
  for (const { id, doc, node } of zoneNodes()) {
    const read = zoneNodeOf(fileZone(id));
    if (!read) continue;
    const zone = EditorState.create({ doc: node }).tr;
    if (!recordDifferences(zone, settledDoc(read, true), author, theirs)) continue;
    tr.step(new StateStep(id, doc, zone.doc.toJSON()));
    differs = true;
  }
  if (differs) tr.setMeta(RECORDING, true).setMeta(ZONE_SETTLED, true);
  return differs;
}
