// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Fragment, Mark, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import type { HfDoc } from '../storage/headerFooter';
import { StateStep } from './extensions/stateHistory';
import { acceptWithin, blockFormat, claimRevisions, RECORDING, rejectedDoc, revisions, type RevMark, sameBlockFormat, settledDoc, trackedAsNew, tableRestyled, trackedFormat, trackedReplace, trackedTableFormat, UNFORMATTED_ATTRS, UNFORMATTED_MARKS } from './extensions/trackChanges';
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

// The index pairs of a longest common subsequence, in order; a `weak` one of `a` pairs only
// where no other way is as good.
function align(a: string[], b: string[], weak?: boolean[]): [number, number][] {
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head] && !weak?.[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail] && !weak?.[a.length - 1 - tail]) tail++;
  const pairs: [number, number][] = Array.from({ length: head }, (_, i) => [i, i]);
  const n = a.length - head - tail, m = b.length - head - tail;
  if (n && m && n * m <= MAX_CELLS) {
    const lengths = new Uint32Array((n + 1) * (m + 1)), at = (i: number, j: number) => i * (m + 1) + j;
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      const skip = Math.max(lengths[at(i + 1, j)], lengths[at(i, j + 1)]);
      lengths[at(i, j)] = a[head + i] === b[head + j] ? Math.max(skip, lengths[at(i + 1, j + 1)] + (weak?.[head + i] ? 2 : 3)) : skip;
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[head + i] === b[head + j] && lengths[at(i, j)] === lengths[at(i + 1, j + 1)] + (weak?.[head + i] ? 2 : 3)) pairs.push([head + i++, head + j++]);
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

// Comparing over changes recorded here: the document as rejecting them leaves it, which is what
// the file is held against, what has to be accepted before it can be told apart, and the
// insertions the file has too.
type Over = { doc: PMNode; map: (pos: number, assoc: number) => number; settle: { from: number; to: number; formats: boolean }[]; known: [number, number][] };
/** A block compared: `node` as the file would have it, `here` the blocks that stand for it. */
type Own = { node: PMNode; pos: number; end: number; here: Side[]; recorded?: boolean; parts?: number; key?: string };
type Side = { node: PMNode; pos: number };
type Change = 'insertion' | 'deletion';

const isMarked = (node: PMNode, kind: Change) => node.marks.some((m) => m.type.name === kind);
const revMark = (node: PMNode) => node.attrs.revMark as RevMark | null | undefined;
const changed = new WeakMap<PMNode, boolean>();
function holdsChanges(node: PMNode): boolean {
  let found = changed.get(node);
  if (found === undefined) {
    found = !!(node.attrs.revMark || node.attrs.revFormat) || node.marks.some((m) => /^(insertion|deletion|formatChange)$/.test(m.type.name));
    for (let i = 0; !found && i < node.childCount; i++) found = holdsChanges(node.child(i));
    changed.set(node, found);
  }
  return found;
}

const every = (node: PMNode, test: (child: PMNode) => boolean) => { let all = true; node.forEach((child) => { all &&= test(child); }); return all; };
// Whether the block came in or goes as one, its paragraph marks included.
function wholly(node: PMNode, kind: Change): boolean {
  if (node.isTextblock || node.type.name === 'tableRow') return !!revMark(node)?.[kind] && (!node.isTextblock || every(node, (child) => isMarked(child, kind)));
  return node.type.name !== 'tableCell' && node.type.name !== 'tableHeader' && node.childCount > 0 && every(node, (child) => wholly(child, kind));
}
// Whether the paragraph mark that ends the block is a change, so the next one may join it.
function endsIn(node: PMNode, kind: Change): boolean {
  if (node.isTextblock) return !!revMark(node)?.[kind];
  return !!node.lastChild && CONTAINERS.has(node.type.name) && !node.type.spec.tableRole && endsIn(node.lastChild, kind);
}
const flat = ({ node, pos }: Side): Side | null => (node.isTextblock ? { node, pos } : node.childCount === 1 && !node.type.spec.tableRole ? flat({ node: node.firstChild!, pos: pos + 1 }) : null);

// The blocks at one level as rejecting leaves them: those that came in whole are none, and
// those an inserted paragraph mark parted are one.
function rejectedBlocks(list: Side[], over: Over): Own[] {
  const out: Own[] = [];
  // Each begins where the one before it ends: taking back an inserted block may keep its opening
  // for the next one's, which puts the place between them inside.
  let start = list.length ? over.map(list[0].pos, -1) : 0;
  for (let i = 0; i < list.length; i++) {
    const { node, pos } = list[i];
    if (!holdsChanges(node)) { out.push({ node, pos, end: pos + node.nodeSize, here: [list[i]] }); start = over.map(pos + node.nodeSize, -1); continue; }
    if (wholly(node, 'insertion')) continue;
    const first = i;
    while (i + 1 < list.length && endsIn(list[i].node, 'insertion')) i++;
    const end = list[i].pos + list[i].node.nodeSize, here = list.slice(first, i + 1);
    const $from = over.doc.resolve(start), to = over.map(end, -1), nodes: PMNode[] = [];
    for (let at = $from.pos, k = $from.index(); at < to && k < $from.parent.childCount; k++) { nodes.push($from.parent.child(k)); at += $from.parent.child(k).nodeSize; }
    start = to;
    for (const node of nodes) out.push({ node, pos, end, here, recorded: true, parts: nodes.length });
  }
  return out;
}

// The blocks at one level as accepting leaves them, for a merge: those struck whole are none,
// and those a struck paragraph mark joins are one, taken whole or not at all.
function acceptedBlocks(list: Side[]): Own[] {
  const out: Own[] = [];
  for (let i = 0; i < list.length; i++) {
    const { node, pos } = list[i], first = i;
    if (holdsChanges(node) && wholly(node, 'deletion')) continue;
    while (i + 1 < list.length && holdsChanges(list[i].node) && endsIn(list[i].node, 'deletion')) i++;
    const here = list.slice(first, i + 1), end = list[i].pos + list[i].node.nodeSize;
    out.push({ node, pos, end, here, ...(i > first && { key: acceptedKeys(here).join('\n') }) });
  }
  return out;
}

// What the blocks read as once accepted, a key as `blockKey` has it for each.
function acceptedKeys(list: Side[]): string[] {
  const keys: string[] = [];
  let first: PMNode | null = null, text = '', atoms = '';
  for (const { node } of list) {
    if (wholly(node, 'deletion')) continue;
    if (!node.isTextblock) { keys.push(blockKey(node)); continue; }
    first ??= node;
    text += shownText(node);
    atoms += tokens(node, 0).map((t) => (t.key.startsWith('\0') ? t.key : '')).join('');
    if (revMark(node)?.deletion) continue;
    keys.push(`${first.type.name}:${String(first.attrs.level ?? '')}:${text}:${atoms}`);
    first = null;
    text = atoms = '';
  }
  return keys;
}

// Whether two blocks without changes are the same, format included.
function sameBlocks(a: PMNode, b: PMNode): boolean {
  if (blockKey(a) !== blockKey(b) || shape(a, 'x') !== shape(b, 'x')) return false;
  const hunks: Hunk[] = [], pairs: Pair[] = [];
  if (a.isTextblock) { pairs.push({ pos: 0, here: a, there: b }); diffText(a, 1, b, hunks, pairs); }
  else diffChildren(a, 1, b, hunks, pairs);
  return !hunks.length && !pairs.some((p) => p.edited || restyled(p));
}

// Changes the file has too, at `list`'s level: found in it where nothing here is its like,
// they are accepted, being no difference. Returns whether there are any.
function settleShared(list: Side[], own: Own[], there: PMNode[], pairs: [number, number][], over: Over): boolean {
  const settled = over.settle.length, kept = pairs.filter(([x, y]) => !own[x].recorded || sameBlocks(own[x].node, there[y]));
  const theirs = there.map(blockKey);
  for (let i = 0; i < list.length; i++) {
    const first = i;
    while (i + 1 < list.length && (endsIn(list[i].node, 'insertion') || endsIn(list[i].node, 'deletion'))) i++;
    const from = list[first].pos, to = list[i].pos + list[i].node.nodeSize, chain = list.slice(first, i + 1);
    if (!chain.some(({ node }) => holdsChanges(node))) continue;
    const mine = own.flatMap((o, x) => (o.pos >= from && o.end <= to ? [x] : []));
    if (mine.length && mine.every((x) => kept.some(([k]) => k === x))) continue;
    const keys = acceptedKeys(chain);
    if (!keys.length || !chain.some(({ node }) => shownText(node))) continue;
    const before = kept.filter(([x]) => own[x].end <= from).at(-1)?.[1] ?? -1, after = kept.find(([x]) => own[x].pos >= to)?.[1] ?? there.length;
    for (let y = before + 1; y + keys.length <= after; y++) {
      if (!keys.every((key, k) => theirs[y + k] === key) || kept.some(([, k]) => k >= y && k < y + keys.length)) continue;
      over.settle.push({ from, to, formats: false });
      break;
    }
  }
  return over.settle.length > settled;
}

type Piece = { key: string; ranges: [number, number][]; weak: boolean; node?: PMNode };
// The words and atoms of the blocks that stand for one of the file's. Struck text is there as
// any other; what was inserted is weak, and none inside a word, which the file has in one.
function pieces(blocks: Side[]): Piece[] {
  const out: Piece[] = [];
  let run = '', at: number[] = [], inserted: { offset: number; piece: Piece }[] = [];
  const flush = () => {
    let next = 0;
    const put = (offset: number, inside: boolean) => { for (; next < inserted.length && inserted[next].offset <= offset; next++) if (!inside || inserted[next].offset === offset) out.push(inserted[next].piece); };
    put(0, false);
    for (const m of run.matchAll(WORD)) {
      const ranges: [number, number][] = [];
      for (let k = m.index; k < m.index + m[0].length; k++) {
        const last = ranges.at(-1);
        if (last?.[1] === at[k]) last[1]++; else ranges.push([at[k], at[k] + 1]);
      }
      out.push({ key: m[0], ranges, weak: false });
      put(m.index + m[0].length, true);
    }
    run = '';
    at = [];
    inserted = [];
  };
  for (const { node, pos } of blocks) node.forEach((child, offset) => {
    const from = pos + 1 + offset, weak = isMarked(child, 'insertion');
    if (weak && isMarked(child, 'deletion')) return;
    const atom = () => ({ key: `\0${child.type.name}:${JSON.stringify(atomKey(child))}`, ranges: [[from, from + child.nodeSize]] as [number, number][], weak, node: child });
    if (weak) {
      if (!child.isText) inserted.push({ offset: run.length, piece: atom() });
      else for (const m of child.text!.matchAll(WORD)) inserted.push({ offset: run.length, piece: { key: m[0], ranges: [[from + m.index, from + m.index + m[0].length]], weak } });
    } else if (child.isText) { for (let k = 0; k < child.text!.length; k++) at.push(from + k); run += child.text; }
    else { flush(); out.push(atom()); }
  });
  flush();
  return out;
}

// `diffText` over changes recorded here: `own`'s blocks against the one of the file.
function diffRecorded(own: Own, blocks: Side[], rejected: PMNode, other: PMNode, out: Hunk[], same: Pair[], over: Over): void {
  const a = pieces(blocks), b = tokens(other, 0), pairs = align(a.map((t) => t.key), b.map((t) => t.key), a.map((t) => t.weak));
  // The format is told apart only without a record of it, and in one block.
  const mine = shownRuns(rejected, 0), theirs = shownRuns(other, 0), words = tokens(rejected, 0);
  const runsAt = (runs: ReturnType<typeof shownRuns>, { from, to }: { from: number; to: number }) => runs.filter((r) => r.from >= from && r.to <= to);
  let agree = !BLOCKS.has(rejected.type.name) || sameBlockFormat(blockFormat(rejected.type.name, rejected.attrs), blockFormat(other.type.name, other.attrs));
  for (const [x, y] of align(words.map((t) => t.key), b.map((t) => t.key))) {
    const there = runsAt(theirs, b[y]);
    agree &&= runsAt(mine, words[x]).every((run, k) => sameMarks(run.marks, there[k]?.marks ?? []));
  }
  if (!agree) {
    const formats = blocks.some(({ node }) => node.attrs.revFormat || !every(node, (child) => !child.marks.some((m) => m.type.name === 'formatChange')));
    if (formats || blocks.length > 1) { over.settle.push({ from: own.pos, to: own.end, formats: blocks.length === 1 }); return; }
    same.push({ ...blocks[0], here: blocks[0].node, there: other, edited: true });
  }
  const atoms = words.filter((t) => t.node), strong = a.filter((t) => t.node && !t.weak);
  let i = 0, j = 0, end = blocks[0].pos + 1;
  for (const [x, y] of [...pairs, [a.length, b.length] as [number, number]]) {
    const gone: [number, number][] = [];
    for (; i < x; i++) {
      for (const [from, to] of a[i].ranges) {
        end = Math.max(end, to);
        if (a[i].weak) continue;
        const last = gone.at(-1);
        if (last?.[1] === from) last[1] = to; else gone.push([from, to]);
      }
    }
    if (y > j) out.push({ from: end, to: end, slice: new Slice(other.slice(b[j].from, b[y - 1].to).content, 0, 0) });
    for (const [from, to] of gone) out.push({ from, to, slice: null });
    if (x < a.length) {
      const { node, ranges, weak } = a[x], theirs = b[y].node;
      if (weak) over.known.push(...ranges);
      if (node && !node.isLeaf && theirs) {
        if (!holdsChanges(node)) diffChildren(node, ranges[0][0] + 1, theirs, out, same);
        else if (weak || !sameBlocks(atoms[strong.indexOf(a[x])]?.node ?? node, theirs)) over.settle.push({ from: ranges[0][0], to: ranges[0][1], formats: false });
      }
      end = Math.max(end, ranges.at(-1)![1]);
    }
    i = x + 1;
    j = y + 1;
  }
}

// A paired block that holds changes: left as it is where rejecting them gives the file's, else
// told apart word by word or inside; accepted first where neither can be.
function diffPaired(own: Own, there: PMNode, out: Hunk[], same: Pair[], over: Over): void {
  if (sameBlocks(own.node, there)) return;
  const [first] = own.here, blocks = own.here.length > 1 || own.node.isTextblock ? own.here.map(flat) : [];
  const rejected = flat({ node: own.node, pos: 0 }), other = flat({ node: there, pos: 0 });
  const columns = first.node.type.name === 'table' && !every(first.node, (row) => every(row, (cell) => !cell.attrs.revMark));
  if (own.parts === 1 && rejected && other && blocks.length && blocks.every((b) => b)) diffRecorded(own, blocks as Side[], rejected.node, other.node, out, same, over);
  else if (own.parts === 1 && own.here.length === 1 && first.node.type === own.node.type && !first.node.isTextblock && !columns && shape(own.node, 'a') === shape(there, 'b')) diffChildren(first.node, first.pos + 1, there, out, same, over, own.node);
  else {
    // Another count of rows, where some are in the file as well.
    const rows: Side[] = [], theirs: PMNode[] = [];
    if (first.node.type.name === 'table' && there.type === first.node.type && !columns) {
      first.node.forEach((node, offset) => { rows.push({ node, pos: first.pos + 1 + offset }); });
      there.forEach((row) => { theirs.push(row); });
      const mine = rejectedBlocks(rows, over);
      if (settleShared(rows, mine, theirs, align(mine.map(({ node }) => blockKey(node)), theirs.map(blockKey)), over)) return;
    }
    over.settle.push({ from: own.pos, to: own.end, formats: false });
  }
}

function diffChildren(parent: PMNode, start: number, other: PMNode, out: Hunk[], same: Pair[], over?: Over, rejected = parent): void {
  if (tableRestyled(rejected, other)) {
    if (parent.attrs.revFormat) over?.settle.push({ from: start - 1, to: start, formats: true });
    else same.push({ pos: start - 1, here: parent, there: other });
  }
  const here: Side[] = [], there: PMNode[] = [];
  parent.forEach((node, offset) => { here.push({ node, pos: start + offset }); });
  other.forEach((node) => { if (node.type.name !== 'noteSection') there.push(node); });
  const list = here.filter(({ node }) => node.type.name !== 'noteSection');
  const end = start + parent.content.size - (list.length < here.length ? here[here.length - 1].node.nodeSize : 0);
  const own = over ? rejectedBlocks(list, over) : acceptedBlocks(list);
  const pairs = align(own.map(({ node, key }) => key ?? blockKey(node)), there.map(blockKey));
  if (over && settleShared(list, own, there, pairs, over)) return;
  // What lies between two blocks of one key, own[i,x) against there[j,y), each block taken
  // out or put in whole.
  const replace = (i: number, x: number, j: number, y: number) => {
    if (i === x && j === y) return;
    let from = i < own.length ? own[i].pos : end, to = i < x ? own[x - 1].end : from;
    // The new blocks go in ahead of the old: the last old block's mark then has a block after it to join.
    if (j < y) out.push({ from, to: from, slice: new Slice(Fragment.fromArray(there.slice(j, y)), 0, 0) });
    // The last block has no mark of its own to strike: the one before it goes in its stead.
    else if (to === end && i > 0 && own[i - 1].node.isTextblock && to > from) { from = own[i - 1].end - 1; to--; }
    if (to > from) out.push({ from, to, slice: null });
  };
  let i = 0, j = 0;
  for (const [x, y] of [...pairs, [own.length, there.length] as [number, number]]) {
    // Between them, the blocks of one shape are compared inside, in order; the rest replaced.
    const inner = align(own.slice(i, x).map(({ node, key }, k) => (key === undefined ? shape(node, `a${k}`) : `\0a${k}`)), there.slice(j, y).map((node, k) => shape(node, `b${k}`)));
    for (const [a, b] of [...inner.map(([a, b]) => [a + i, b + j]), [x, y]]) {
      replace(i, a, j, b);
      if (a < x) {
        const { node, pos, recorded } = own[a];
        if (over && recorded) diffPaired(own[a], there[b], out, same, over);
        else if (node.isTextblock) { same.push({ pos, here: node, there: there[b], edited: true }); diffText(node, pos + 1, there[b], out, same); }
        else diffChildren(node, pos + 1, there[b], out, same);
      }
      i = a + 1;
      j = b + 1;
    }
    // The same text: a textblock may differ in format, a container inside.
    if (x < own.length && y < there.length && own[x].key === undefined) {
      const { node, pos, recorded } = own[x];
      if (over && recorded) diffPaired(own[x], there[y], out, same, over);
      else if (node.isTextblock) { same.push({ pos, here: node, there: there[y] }); diffText(node, pos + 1, there[y], out, same); }
      else if (shape(node, 'a') === shape(there[y], 'b')) diffChildren(node, pos + 1, there[y], out, same);
    }
    i = x + 1;
    j = y + 1;
  }
}

// The notes, paired in order where both documents have as many of each kind; else their
// text is left alone, as a note without its anchor cannot be inserted. Over recorded changes
// a note is one of the file's unless its anchor was inserted.
function diffNotes(doc: PMNode, other: PMNode, out: Hunk[], same: Pair[], over?: Over): void {
  const section = (d: PMNode) => (d.lastChild?.type.name === 'noteSection' ? d.lastChild : null);
  const here = section(doc), there = section(other);
  if (!here || !there) return;
  const start = doc.content.size - here.nodeSize + 1, added = new Set<unknown>(), own: Side[] = [];
  if (over) doc.descendants((node) => { if (node.type.name === 'noteRef' && isMarked(node, 'insertion')) added.add(node.attrs.id); });
  here.forEach((node, offset) => { if (!added.has(node.attrs.id)) own.push({ node, pos: start + offset }); });
  if (own.length !== there.childCount) return;
  own.forEach(({ node: note, pos }, i) => {
    const theirs = there.child(i);
    if (theirs.attrs.kind !== note.attrs.kind) return;
    if (over && holdsChanges(note)) {
      const node = over.doc.nodeAt(over.map(pos, 1));
      if (node?.type === note.type) diffPaired({ node, pos, end: pos + note.nodeSize, here: [{ node: note, pos }], recorded: true, parts: 1 }, theirs, out, same, over);
    } else if (blockKey(note) === blockKey(theirs)) same.push({ pos, here: note, there: theirs });
    else { same.push({ pos, here: note, there: theirs, edited: true }); diffText(note, pos + 1, theirs, out, same); }
  });
}

// Each character and atom shown, with the format marks it carries; `skip` leaves out the
// text that comparing struck or inserted, so a block of edited text reads as one side; `file`
// is the file's side over recorded changes, as rejecting those leaves it.
function shownRuns(block: PMNode, start: number, skip?: string, file = false): { from: number; to: number; marks: readonly Mark[] }[] {
  const out: { from: number; to: number; marks: readonly Mark[] }[] = [];
  block.forEach((child, offset) => {
    const ours = (kind: string) => child.marks.some((m) => m.type.name === kind && m.attrs.author === WORKING);
    if ((file ? isMarked(child, 'insertion') && !ours('insertion') : struck(child) && !ours('deletion')) || (skip && ours(skip))) return;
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
function restyle(tr: Transaction, pos: number, like: PMNode, skip?: string, asFile = false): void {
  const block = tr.doc.nodeAt(pos)!, schema = tr.doc.type.schema;
  const mine = shownRuns(block, pos + 1, skip, asFile), theirs = shownRuns(like, 0);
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
// block without the text comparing struck, this one's without the text it inserted. The
// pairs hold the positions of the document at step `start`.
function recordFormatDifferences(tr: Transaction, pairs: Pair[], author: string, theirs: boolean, start: number): void {
  // One change per block, as a hunk of text is one: each is accepted or rejected on its own.
  for (const p of pairs) {
    const at = tr.mapping.slice(start).map(p.pos);
    if (!p.here.isTextblock) { trackedTableFormat(tr, at, p.there, author, !theirs); continue; }
    const [file, mine] = p.edited ? ['deletion', 'insertion'] : [undefined, undefined];
    const before = EditorState.create({ doc: tr.doc }).tr;
    if (!theirs) restyle(before, at, p.there, file, true);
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
  if (!theirs && revisions(tr.doc).length) return compareRecorded(tr, other, author);
  const hunks: Hunk[] = [], same: Pair[] = [];
  other = withFixedDates(tr.doc, other);
  diffChildren(tr.doc, 0, other, hunks, same);
  diffNotes(tr.doc, other, hunks, same);
  return recordHunks(tr, hunks, same, author, theirs);
}

function recordHunks(tr: Transaction, hunks: Hunk[], same: Pair[], author: string, theirs: boolean, over = false): boolean {
  const formats = same.filter((p) => p.edited || restyled(p)), start = tr.steps.length;
  hunks.sort((a, b) => b.from - a.from || b.to - a.to);
  for (const { from, to, slice } of hunks) {
    if (!over) { trackedReplace(tr, from, to, slice, WORKING); continue; }
    if (slice) trackedReplace(tr, to, to, slice, WORKING);
    if (to > from) trackedAsNew(tr, from, to, WORKING, author);
  }
  recordFormatDifferences(tr, formats, author, theirs, start);
  claimRevisions(tr, WORKING, author, !theirs);
  return hunks.length > 0 || formats.length > 0;
}

const words = (doc: PMNode): string => {
  const out: string[] = [];
  doc.descendants((node) => { if (node.isTextblock && node.childCount) out.push(blockKey(node)); return !node.isTextblock && node.type.name !== 'noteSection'; });
  return out.join('\n');
};

// Comparing where changes are open: what rejecting them leaves is held against the file, so
// they stay as recorded and only what else differs comes to them. A change the file has too, or
// one in the way of a difference that cannot stand beside it, is accepted.
function compareRecorded(tr: Transaction, other: PMNode, author: string): boolean {
  const mine = settledDoc(tr.doc, true), { doc } = tr;
  other = withFixedDates(mine, other);
  if (!recordDifferences(EditorState.create({ doc: mine }).tr, other, author, false)) return false;
  const attempt = EditorState.create({ doc }).tr;
  for (let pass = 0; ; pass++) {
    const over: Over = { ...rejectedDoc(attempt.doc), settle: [], known: [] }, hunks: Hunk[] = [], same: Pair[] = [];
    const file = withFixedDates(over.doc, other);
    diffChildren(attempt.doc, 0, file, hunks, same, over, over.doc);
    diffNotes(attempt.doc, file, hunks, same, over);
    if (over.settle.length) {
      if (pass > 20) acceptWithin(attempt, 0, attempt.doc.content.size, false);
      else for (const { from, to, formats } of over.settle.sort((a, b) => b.from - a.from)) acceptWithin(attempt, from, to, formats);
      continue;
    }
    for (const [from, to] of over.known) {
      attempt.removeMark(from, to, attempt.doc.type.schema.marks.insertion);
      const node = attempt.doc.nodeAt(from)!;
      if (!node.isLeaf) attempt.setNodeMarkup(from, null, node.attrs, node.marks.filter((m) => m.type.name !== 'insertion'));
    }
    recordHunks(attempt, hunks, same, author, false, true);
    break;
  }
  // Should the two not lead where they must, the changes are accepted and all is recorded anew.
  if (words(settledDoc(attempt.doc, false)) !== words(other) || words(settledDoc(attempt.doc, true)) !== words(mine)) {
    acceptWithin(tr, 0, doc.content.size, false);
    recordDifferences(tr, other, author, false);
  } else for (const step of attempt.steps) tr.step(step);
  tr.setMeta(RECORDING, true);
  return true;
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
