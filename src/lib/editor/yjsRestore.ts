// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import * as Y from 'yjs';
import { changed, formatsOf, type Formats, type Mark } from './yjsFormats';
import { after as cameAfter } from './yjsTouched';

// A split, a join or a heading deletes text and writes it again. Yjs takes such a step back by
// its items alone: it restores what the step deleted, also where another client has since taken
// the copy out or on elsewhere. Here a step knows its copies, and a pop moves back only what
// still stands in them. docs/architecture/collab-conflicts.md, "Restored items".

type Step = Y.UndoManager['undoStack'][number];
/** A run of characters a step deleted, or an element, and the copy it wrote of it. */
export type Copy = { from: Y.ID; to: Y.ID; len: number };
// What stood beside a run's copy when it was written: `prev` the character before it (null at
// the start of its text), `last` whether it ended its text. What others put there since goes
// back with it.
type Edge = { prev?: Y.ID | null; last?: boolean };
// `had`: the marks on the copy when it was written; what others set there since goes back too.
// `alike`: the step moved the text without a change to them.
type Marked = { had?: Formats; alike?: boolean };
// `cut`: the text the run was taken from ended there, so it goes back to that text's end.
type Kept = Copy & Edge & Marked & { cut?: boolean };
type Deletes = ReturnType<typeof Y.createDeleteSet>;
// `box`: an element that holds others; a leaf counts as a character.
type Piece = { src: Y.Item; to: Y.Item; end: Y.Item; cut?: boolean; box?: boolean } & Edge & Marked;

const at = (id: Y.ID, n: number) => Y.createID(id.client, id.clock + n);
const itemAt = (tr: Y.Transaction, id: Y.ID): Y.Item | null => {
  const it = Y.getItem(tr.doc.store, id) as Y.Item | Y.GC;
  return it instanceof Y.Item ? Y.getItemCleanStart(tr, id) : null;
};
const boxOf = (it: Y.Item) => (it.parent as Y.AbstractType<any>)._item;

// Where an item stands after every later move and restore; with `len`, both cut alike.
function follow(tr: Y.Transaction, it: Y.Item): Y.Item {
  let x = it;
  for (let n = 0; x.redone && n < 1000; n++) {
    const next = itemAt(tr, x.redone);
    if (!next) break;
    x = next;
  }
  return x;
}

/** What each step on the stacks moved, by the text it moved. */
export class Copies {
  private of = new WeakMap<Step, Kept[]>();
  constructor(private leaf: (name: string) => boolean) {}
  /** What the pop that made a step put back: popping it takes that out again, whoever's it is. */
  readonly restored = new WeakMap<Step, Deletes>();

  /** Adds what a write joined to `step` moved; a copy moved on by the same step counts once.
   *  Without `tr`: only the step's own copies, moved on by a layout rewrite after an undo. */
  add(step: Step, moved: Copy[], store: Y.Doc['store'], tr?: Y.Transaction): void {
    const formats = formatsOf(), old = formatsOf(tr);
    const marksOf = (r: Copy): Marked => {
      if (!tr) return {};
      const had = formats(Y.getItem(store, r.to)), was = old(Y.getItem(store, r.from));
      return { had, alike: !!had && !!was && !Object.keys(changed(had, was)).length };
    };
    const runs: Kept[] = moved.map((r) => ({ ...r, ...marksOf(r), prev: before(store, r.to), last: endsText(store, at(r.to, r.len - 1)), cut: endsText(store, at(r.from, r.len - 1)) }));
    const out = this.of.get(step) ?? [];
    for (const run of runs) {
      for (let k = 0; k < run.len;) {
        const id = at(run.from, k);
        const i = out.findIndex((c) => c.to.client === id.client && c.to.clock <= id.clock && id.clock < c.to.clock + c.len);
        const own = i < 0 && Y.isDeleted(step.insertions, id);
        let len = 1;
        const last = () => !!run.last && k + len === run.len;
        const prev = k ? undefined : run.prev;
        if (i >= 0) {
          // The part of the earlier copy that moved on now ends at its new place.
          const c = out[i], d = id.clock - c.to.clock;
          len = Math.min(c.len - d, run.len - k);
          if (!tr) {
            const ds = Y.createDeleteSet();
            ds.clients.set(run.to.client, [{ clock: run.to.clock + k, len } as never]);
            step.insertions = Y.mergeDeleteSets([step.insertions, ds]);
          }
          out.splice(i, 1, ...[
            { from: c.from, to: c.to, len: d, prev: c.prev, cut: c.cut, had: c.had, alike: c.alike }, { from: at(c.from, d), to: at(run.to, k), len, prev, last: last(), cut: c.cut, had: tr ? run.had : c.had, alike: c.alike && (!tr || run.alike) },
            { from: at(c.from, d + len), to: at(c.to, d + len), len: c.len - d - len, last: c.last, cut: c.cut, had: c.had, alike: c.alike }].filter((x) => x.len > 0));
        } else {
          while (k + len < run.len && Y.isDeleted(step.insertions, at(run.from, k + len)) === own
            && !out.some((c) => c.to.client === id.client && c.to.clock === id.clock + len)) len++;
          if (!own && tr) out.push({ from: id, to: at(run.to, k), len, prev, last: last(), cut: run.cut, had: run.had, alike: run.alike });
        }
        k += len;
      }
    }
    this.of.set(step, out);
  }

  /** What a pop left to Yjs moved back, as the step it made knows it: a copy the step itself had
   *  deleted again is none, as no later pop puts it back. Cuts nothing. */
  returned(tr: Y.Transaction, step: Step): Copy[] {
    const { store } = tr.doc;
    const out: Copy[] = [];
    for (const c of this.of.get(step) ?? []) {
      for (let k = 0; k < c.len;) {
        const src = Y.getItem(store, at(c.from, k)) as Y.Item | Y.GC, off = c.from.clock + k - src.id.clock;
        let id = at(c.to, k), end = Y.getItem(store, id) as Y.Item | Y.GC;
        let len = Math.min(c.len - k, src.length - off, end.id.clock + end.length - id.clock);
        for (let n = 0; end instanceof Y.Item && end.redone && n < 1000; n++) {
          id = at(end.redone, id.clock - end.id.clock);
          end = Y.getItem(store, id) as Y.Item | Y.GC;
          len = Math.min(len, end.id.clock + end.length - id.clock);
        }
        if (Y.isDeleted(tr.deleteSet, id) && src instanceof Y.Item && src.redone) out.push({ from: id, to: at(src.redone, off), len });
        k += len;
      }
    }
    return out;
  }

  /** The step's copies as they stand now, cut so that each is one item. */
  pieces(tr: Y.Transaction, step: Step): Piece[] {
    const out: Piece[] = [];
    for (const c of this.of.get(step) ?? []) {
      for (let k = 0; k < c.len;) {
        const src = itemAt(tr, at(c.from, k)), to = itemAt(tr, at(c.to, k));
        if (!src || !to) { k++; continue; }
        // The shortest item down the chain is the piece; all of it is cut to that.
        let len = Math.min(src.length, to.length, c.len - k);
        for (let x: Y.Item | null = to, n = 0; x?.redone && n < 1000; n++) { x = itemAt(tr, x.redone); if (x) len = Math.min(len, x.length); }
        for (let x: Y.Item | null = src, n = 0; x && n < 1000; n++) { cut(tr, x, len); x = n ? (x.redone && itemAt(tr, x.redone)) : to; }
        out.push({ src, to, end: follow(tr, to), prev: k ? undefined : c.prev, last: !!c.last && k + len === c.len, cut: c.cut, had: c.had, alike: c.alike, box: this.isBox(src) });
        k += len;
      }
    }
    return out;
  }

  /** Whether a step wrote any of an item as a copy. */
  wrote(step: Step, { id, length }: Y.Item): boolean {
    return !!this.of.get(step)?.some((c) => c.to.client === id.client && c.to.clock < id.clock + length && id.clock < c.to.clock + c.len);
  }

  private isBox({ content }: Y.Item): boolean {
    return content instanceof Y.ContentType && !(content.type instanceof Y.XmlElement && this.leaf(content.type.nodeName));
  }
}

const cut = (tr: Y.Transaction, it: Y.Item, len: number) => { if (it.length > len) Y.getItemCleanStart(tr, at(it.id, len)); };

// Whether a character is the last live one of its text.
function endsText(store: Y.Doc['store'], id: Y.ID): boolean {
  const it = Y.getItem(store, id) as Y.Item | Y.GC;
  if (!(it instanceof Y.Item) || (it.lastId.clock !== id.clock && !it.deleted)) return false;
  let r = it.right;
  while (r && (r.deleted || !r.countable)) r = r.right;
  return !r;
}

// The live character before one in its text, null at the start.
function before(store: Y.Doc['store'], id: Y.ID): Y.ID | null | undefined {
  const it = Y.getItem(store, id) as Y.Item | Y.GC;
  if (!(it instanceof Y.Item) || !(it.parent instanceof Y.XmlText)) return undefined;
  if (it.id.clock < id.clock) return at(id, -1);
  let l = it.left;
  while (l && (l.deleted || !l.countable)) l = l.left;
  return l && l.lastId;
}

function drop({ deletions }: { deletions: Deletes }, it: Y.Item): void {
  const rs = deletions.clients.get(it.id.client);
  if (!rs) return;
  const from = it.id.clock, to = from + it.length;
  const out = rs.flatMap((r) => [[r.clock, Math.min(r.clock + r.len, from)], [Math.max(r.clock, to), r.clock + r.len]]
    .filter(([a, b]) => a < b).map(([a, b]) => ({ clock: a, len: b - a })));
  if (out.length) deletions.clients.set(it.id.client, out as never);
  else deletions.clients.delete(it.id.client);
}

/**
 * Takes out of a step what stood in an element whose last copy was collected: Yjs would look
 * for a place in it. Returns all the step deleted, for what must know what did not come back.
 */
export function dropLost(tr: Y.Transaction, step: Step): Deletes {
  const all = step.deletions;
  const lost: Y.Item[] = [];
  Y.iterateDeletedStructs(tr, step.deletions, (s) => {
    let box: Y.Item | Y.GC | null = s instanceof Y.Item && !s.redone ? boxOf(s) : null;
    if (!box?.deleted) return;
    for (let n = 0; box instanceof Y.Item && box.redone && n < 1000; n++) box = Y.getItem(tr.doc.store, box.redone) as Y.Item | Y.GC;
    if (!(box instanceof Y.Item && box.content instanceof Y.ContentType)) lost.push(s as Y.Item);
  });
  if (lost.length) step.deletions = Y.mergeDeleteSets([all]);
  for (const s of lost) drop(step, s);
  return all;
}

/** Items by their characters: one cut up after it was added counts with each of its parts. */
class Spans<T = true> {
  private of = new Map<number, { clock: number; end: number; val: T }[]>();
  private sorted = true;
  add(it: Y.Item, val: T): void {
    const rs = this.of.get(it.id.client) ?? [];
    this.sorted &&= !rs.length || rs.at(-1)!.clock < it.id.clock;
    rs.push({ clock: it.id.clock, end: it.id.clock + it.length, val });
    this.of.set(it.id.client, rs);
  }
  /** What the range holding an item was added with, and how far into it the item starts. */
  find(it: Y.Item): { val: T; off: number } | null {
    if (!this.sorted) this.of.forEach((rs) => rs.sort((a, b) => a.clock - b.clock));
    this.sorted = true;
    const rs = this.of.get(it.id.client) ?? [];
    let lo = 0, hi = rs.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (rs[mid].end <= it.id.clock) lo = mid + 1; else hi = mid; }
    const r = rs[lo];
    return r && r.clock <= it.id.clock ? { val: r.val, off: it.id.clock - r.clock } : null;
  }
  has(it: Y.Item): boolean { return !!this.find(it); }
  all(): T[] { return [...this.of.values()].flatMap((rs) => rs.map((r) => r.val)); }
}

/** A copy that goes back: `from` it `to` its original, `prev` as it stands now, by id as items are cut on the way. */
type Back = Copy & { end: Y.Item; src: Y.Item; wrote: Y.Item; prev?: Y.ID | null; last?: boolean };

/** What a pop does with the text its step wrote and moved. */
export type Pop = {
  /** Copies that go back: deleted once their original is restored, whoever's text. */
  back: Spans<Back>;
  /** Copies another client has since moved on: they stay where they are. */
  stay: Spans;
  /** Everything the step wrote, where it stands now. */
  going: Deletes;
  /** What it wrote by putting back text this client had deleted. */
  again: Deletes | null;
  /** Text that came to stand among the copies and went back along with them. */
  along: Copy[];
  /** Originals that go back to the end of their text. */
  cut: Spans;
  /** Whole elements that go back, each with its original. */
  whole: Copy[];
  /** By block the step wrote text into: where another's element parted that text. */
  parted: Map<Y.Item, Part>;
  /** Blocks another client split off behind a copy, each with the original it was part of. */
  split: Map<Y.Item, Y.Item>;
  /** Blocks the step moved that another has since turned into one of another kind, by the original. */
  turned: Map<Y.Item, Y.Item>;
  /** Originals that stay out (in those, or put back by another), with the copies that stand for them. */
  stood: Copy[];
  /** Marks another set or cleared on copies since, for the originals. */
  marks: Mark[];
};

// `from`: the first element another client put into the block; it and all behind it go back as
// they are, to the block of `src`: behind what `after` goes back to, or where `src` stood.
type Part = { from: Y.Item; src: Y.Item; after: Y.Item | null };

const setOf = (items: Iterable<Y.Item>): Deletes => {
  const ds = Y.createDeleteSet();
  for (const it of items) {
    const ranges = ds.clients.get(it.id.client) ?? [];
    ranges.push({ clock: it.id.clock, len: it.length } as never);
    ds.clients.set(it.id.client, ranges);
  }
  return Y.mergeDeleteSets([ds]);
};
// What `ranges` became, each item down the chain cut to the part that comes from there: Yjs
// merges copies side by side, and a pop takes a reached item whole.
export const written = (tr: Y.Transaction, ranges: Deletes): Deletes => {
  const work: Y.Item[] = [], out = new Set<Y.Item>();
  Y.iterateDeletedStructs(tr, ranges, (s) => { if (s instanceof Y.Item) work.push(s); });
  for (let n = 0; work.length && n < 100_000; n++) {
    const it = work.pop()!, to = it.redone && itemAt(tr, it.redone);
    if (!to) { out.add(it); continue; }
    if (to.length < it.length) work.push(Y.getItemCleanStart(tr, at(it.id, to.length)));
    else cut(tr, to, it.length);
    work.push(to);
  }
  return setOf(out);
};

/** What a repaired pop moved back to its originals. */
export function movedBack(store: Y.Doc['store'], pop: Pop): Copy[] {
  const moved: Copy[] = [];
  // By range, as the items themselves are cut and merged by now.
  for (const { from, to, len } of [...pop.back.all(), ...pop.whole]) {
    for (let k = 0; k < len;) {
      const copy = Y.getItem(store, at(from, k)) as Y.Item | Y.GC, src = Y.getItem(store, at(to, k)) as Y.Item | Y.GC;
      const off = to.clock + k - src.id.clock;
      const n = Math.min(len - k, copy.id.clock + copy.length - from.clock - k, src.length - off);
      if (copy.deleted && src instanceof Y.Item && src.redone) moved.push({ from: at(from, k), to: at(src.redone, off), len: n });
      k += n;
    }
  }
  return moved;
}

/** Tells the step a pop made what it moved and put back. */
export function notePop(tr: Y.Transaction, moved: Copy[], popped: Step, made: Step, copies: Copies): void {
  copies.add(made, moved, tr.doc.store, tr);
  const put: Y.Item[] = [];
  Y.iterateDeletedStructs(tr, popped.deletions, (s) => { if (s instanceof Y.Item && s.redone) { const to = Y.getItem(tr.doc.store, s.redone); if (to instanceof Y.Item) put.push({ id: s.redone, length: s.length } as Y.Item); } });
  copies.restored.set(made, setOf(put));
}

/** Whether what an item came back as still stands: Yjs also restores into what is deleted. */
export const isBack = (tr: Y.Transaction, src: Y.Item): boolean => !!src.redone && !follow(tr, src).deleted;

/** The original an item the step wrote goes back to, if it is a copy. */
export function originOf(tr: Y.Transaction, pop: Pop, it: Y.Item): Y.Item | null {
  const to = pop.back.find(it);
  return to && itemAt(tr, at(to.val.to, to.off));
}

/**
 * Before a pop: text whose copy another client has since deleted is not restored, and text it
 * moved on (an Enter inside the copy) neither restored nor deleted. An element that stays
 * (another's, or a note anchor `keeps` holds) keeps the text the step parted off behind it.
 * A copy among `waiting` was put back by a later step's undo, but had no place: its original
 * comes back for it.
 */
export function planPop(tr: Y.Transaction, step: Step, copies: Copies, keeps: (it: Y.Item) => boolean, waiting: Homeless[]): Pop {
  // Cuts the items where what waits begins and ends.
  for (const { back } of waiting) Y.iterateDeletedStructs(tr, back, () => {});
  const again = copies.restored.get(step);
  const pop: Pop = { back: new Spans(), stay: new Spans(), going: Y.createDeleteSet(), again: null, along: [], cut: new Spans(), whole: [], parted: new Map(), split: new Map(), turned: new Map(), stood: [], marks: [] };
  const formats = formatsOf();
  // An element the pop restores takes its text back from where its first letter stands now; what
  // another client has split off behind it stays split off.
  const firstBox = new Map<Y.Item, Y.Item | null>();
  // A copy another client took out leaves its place beside the next one.
  let edge: Edge = {}, behind: Back | null = null, before: Y.ID | null = null;
  const pieces = copies.pieces(tr, step), ends = new Set(pieces.map((p) => p.end));
  const kept = (l: Y.Item) => !l.deleted && l.content instanceof Y.ContentType && l.content.type instanceof Y.XmlElement
    && (!Y.isDeleted(step.insertions, l.id) || (!ends.has(l) && keeps(l)));
  // Whether an element that stays stands between a copy and the text it was parted from.
  const behindKept = (src: Y.Item, end: Y.Item): boolean => {
    const from = childOf(src), first = from && follow(tr, from);
    let found = false;
    for (let l = childOf(end)?.left; l; l = l.left) {
      if (l === first) return found;
      found ||= kept(l);
    }
    return false;
  };
  // The first element another put into the block a copy stands in since the step wrote there.
  const firstIn = new Map<Y.Item, Y.Item | null>();
  const part = (src: Y.Item, to: Y.Item, end: Y.Item): Part | null => {
    const child = childOf(end), block = child && boxOf(child), home = blockOf(src);
    if (!block || !home || !isBlock(block) || !isBlock(home) || block === follow(tr, home)) return null;
    if (!firstIn.has(block)) {
      let x: Y.Item | null = (block.content as Y.ContentType).type._start;
      if (!Y.isDeleted(step.insertions, block.id)) {
        const at = childOf(to);
        x = at && boxOf(at) === block ? at.right : null;
      }
      while (x && !(kept(x) && cameAfter(step, x))) x = x.right;
      firstIn.set(block, x);
    }
    const from = firstIn.get(block)!;
    if (!from) return null;
    let p = pop.parted.get(block);
    if (!p) pop.parted.set(block, p = { from, src, after: null });
    for (let l: Y.Item | null = child; l; l = l.left) if (l === from) return p;
    p.after = src;
    return null;
  };
  // Elements that stay out, as another client took them out: no place for text to go back to.
  const out = new Map<Y.Item, Y.Item>();
  const waits = (it: Y.Item) => waiting.filter((w) => Y.isDeleted(w.back, it.id));
  // What held a text that waits comes back with it.
  const holding = new Set<Y.Item>();
  for (const p of pieces) if (!p.box && p.end.deleted && waits(p.end).length) for (let x = boxOf(p.src); x; x = boxOf(x)) holding.add(x);
  // Elements this step moved that another's undo has put back where they stood before both.
  const settled = new Set<Y.Item>();
  const isSettled = (it: Y.Item) => { for (let x: Y.Item | null = it; x; x = boxOf(x)) if (settled.has(x)) return true; return false; };
  for (const p of pieces) if (p.box && putBack(tr, p)) settled.add(p.src);
  for (const { src, to, end, prev, last, cut, had, alike, box } of [...pieces.filter((p) => p.box), ...pieces.filter((p) => !p.box)]) {
    // What went back along with a step's copies is linked to where it went: it returns itself.
    const linked = !!src.redone && src.redone.client === to.id.client && src.redone.clock === to.id.clock;
    if (settled.size && isSettled(src)) {
      drop(step, src);
      if (!end.deleted) {
        pop.stay.add(end, true);
        pop.stood.push({ from: src.id, to: end.id, len: end.length });
      }
      continue;
    }
    if (box) {
      // One another client took out stays out, with all that stood in it.
      if (!end.deleted) {
        if (linked) unlink(src);
        pop.whole.push({ from: end.id, to: src.id, len: 1 });
      }
      else if (!holding.has(src) && !Y.isDeleted(step.deletions, end.id)) { drop(step, src); out.set(src, to); }
      continue;
    }
    if ((src.redone && !linked) || !src.deleted) { pop.stay.add(end, true); continue; }
    if (prev !== undefined && !(prev && before && prev.client === before.client && prev.clock === before.clock)) { edge = { prev }; behind = null; }
    before = to.lastId;
    if (end.deleted) {
      if (last && behind) behind.last = true;
      const held = waits(end);
      for (const w of held) release(w, end);
      if (held.length && linked) unlink(src);
      if (!held.length && !Y.isDeleted(step.deletions, end.id)) drop(step, src);
      continue;
    }
    // Still in the element the step wrote it into, that one's own copies followed.
    const text = boxOf(src), block = blockOf(src);
    const returns = (x: Y.Item | null) => !!x?.deleted && !x.redone && Y.isDeleted(step.deletions, x.id);
    // A block that comes back takes all its parts by where its first one stands, a text its letters.
    const whole = returns(block), unit = whole ? blockOf : boxOf, first = whole ? block : returns(text) ? text : null;
    const here = unit(end), into = unit(to);
    const home = boxOf(end) === (text && follow(tr, text)) && boxOf(to) !== text;
    const where = into && follow(tr, into);
    let from = where;
    if (first) {
      if (!firstBox.has(first)) firstBox.set(first, here);
      from = firstBox.get(first)!;
    }
    const wrote = block && out.get(block), now = wrote && blockOf(end);
    if (now && !pop.turned.has(block) && isBlock(now) && now.parent === block.parent && adjacent(now, wrote) && !inPlace(tr, step, block, wrote)) pop.turned.set(block, now);
    const behindTheirs = !home && !!part(src, to, end);
    if (!home && !(block && out.has(block)) && !behindTheirs && !behindKept(src, end) && (here === from || here === where || flowed(here, where))) {
      if (linked) unlink(src);
      behind = { from: end.id, to: src.id, len: end.length, end, src, wrote: to, prev: edge.prev ? endAt(tr, edge.prev)?.lastId ?? null : edge.prev, last };
      pop.back.add(end, behind);
      const now = had && formats(end);
      if (now) pop.marks.push({ id: src.id, len: end.length, marks: alike ? now : changed(had, now), all: alike });
      if (cut) pop.cut.add(src, true);
      edge = {};
    }
    else {
      drop(step, src);
      pop.stay.add(end, true);
      if (now) pop.stood.push({ from: src.id, to: end.id, len: end.length });
      // Right behind the copy or another part of it: one dragged off stays there.
      let l = whole ? here!.left : null;
      while (l?.deleted) l = l.left;
      if (l && (l === from || pop.split.get(l) === block)) pop.split.set(here!, block!);
    }
  }
  pop.going = written(tr, step.insertions);
  if (again) pop.again = written(tr, again);
  placeElements(tr, step, pop);
  return pop;
}

// The columns flow alone parts text over two sections (a paragraph at a page's end): nobody's
// edit, so the text still counts as standing where the step wrote it.
function flowed(a: Y.Item | null, b: Y.Item | null): boolean {
  const section = (it: Y.Item | null) => {
    for (let x = it; x; x = boxOf(x)) if (x.content instanceof Y.ContentType && x.content.type instanceof Y.XmlElement && x.content.type.nodeName === 'columns') return x;
    return null;
  };
  const x = section(a), y = section(b);
  return !!x && !!y && x !== y;
}

// What an item stands in or is among its block's children: its text, or the leaf itself.
const childOf = (it: Y.Item) => (it.parent instanceof Y.XmlText ? boxOf(it) : it);
const blockOf = (it: Y.Item) => { const c = childOf(it); return c && boxOf(c); };
const isBlock = (it: Y.Item) => it.content instanceof Y.ContentType && it.content.type instanceof Y.XmlElement && /^(paragraph|heading)$/.test(it.content.type.nodeName);

// Whether an element a step only moved stands again before what it was before that move: only
// another's undo of an earlier move writes it there.
function putBack(tr: Y.Transaction, { src, to, end }: Piece): boolean {
  if (end === to || end.deleted || !nameOf(src) || nameOf(src) !== nameOf(end) || end.parent !== src.parent || attributes(src) !== attributes(to)) return false;
  for (let a = end.right; a?.deleted; a = a.right) {
    let x: Y.Item | null = a;
    for (let n = 0; x && x !== src && n < 1000; n++) x = x.redone && itemAt(tr, x.redone);
    if (x === src && a !== src) return true;
  }
  return false;
}
const nameOf = ({ content: c }: Y.Item): string => (c instanceof Y.ContentType && c.type instanceof Y.XmlElement ? c.type.nodeName : '');
// The attributes an element had last, also of a deleted one.
const attributes = ({ content }: Y.Item): string => JSON.stringify([...(content as Y.ContentType).type._map].map(([k, it]) => [k, (it.content as Y.ContentAny).arr?.at(-1)]).sort());

const isCell = (it: Y.Item) => it.content instanceof Y.ContentType && it.content.type instanceof Y.XmlElement && /^table(Cell|Header)$/.test(it.content.type.nodeName);

// The side of `q` on which `p` stands with nothing live between them.
const adjacent = (p: Y.Item, q: Y.Item, over = (it: Y.Item) => it.deleted): 'right' | 'left' | null => {
  let x = q.right, y = q.left;
  while (x && x !== p && over(x)) x = x.right;
  while (y && y !== p && over(y)) y = y.left;
  return x === p ? 'right' : y === p ? 'left' : null;
};
// Whether a live element stands between two that parted them before the step, too: itself, or
// as the copy of one that stood between them.
const apart = (tr: Y.Transaction, step: Step, p: Y.Item, q: Y.Item): boolean => {
  const side = adjacent(p, q, () => true), live: Y.Item[] = [], old = new Set<Y.Item | null>();
  for (let x = side && q[side]; x && x !== p; x = x[side!]) {
    if (!x.deleted) live.push(x);
    if (!cameAfter(step, x)) old.add(x.deleted ? standIn(tr, x) : x);
  }
  return live.some((x) => old.has(x));
};
// Whether the step wrote its copy where the original stood (a list, a heading): then another
// moved it on since, else the step itself did (a sort).
const inPlace = (tr: Y.Transaction, step: Step, p: Y.Item, wrote: Y.Item): boolean => {
  let top: Y.Item | null = wrote;
  while (top && top.parent !== p.parent) top = boxOf(top);
  return !!top && !!adjacent(p, top, (it) => cameAfter(step, it) || Y.isDeleted(step.deletions, it.id)
    || (it.deleted && !it.redone && !Y.isDeleted(step.insertions, it.id) && !standIn(tr, it)));
};

// What stands beside a deleted block's place for it now: its copy or the list around that, or
// what holds its first letters, where another wrote it as a block of another kind.
function standIn(tr: Y.Transaction, p: Y.Item): Y.Item | null {
  let at: Y.Item | null = p.redone ? follow(tr, p) : null;
  if (!at && p.deleted && isBlock(p)) for (let t = (p.content as Y.ContentType).type._start; t && !at; t = t.right) {
    if (!(t.content instanceof Y.ContentType) || !(t.content.type instanceof Y.XmlText)) continue;
    for (let l = t.content.type._start; l && !at; l = l.right) if (l.redone) at = follow(tr, l);
  }
  if (at?.deleted) return null;
  while (at && at.parent !== p.parent) at = boxOf(at);
  return at;
}

// Whether a block written since the step still counts as one from before it: put back by a later
// sort undone, or written again (a heading).
const olderBlocks = (tr: Y.Transaction, step: Step) => {
  const again = new Map<Y.AbstractType<any>, Set<Y.Item>>();
  return (it: Y.Item): boolean => {
    const parent = it.parent as Y.AbstractType<any>;
    let now = again.get(parent);
    if (!now) {
      again.set(parent, now = new Set());
      for (let x = parent._start; x; x = x.right) if (!cameAfter(step, x)) {
        const stand = standIn(tr, x);
        if (stand) now.add(stand);
      }
    }
    return now.has(it);
  };
};

// An element the pop restores goes beside the one its text stands in now, where another
// client's Enter or join has since put elements between them.
function placeElements(tr: Y.Transaction, step: Step, pop: Pop): void {
  const behind = new Map<Y.Item, Y.Item>(), wasThere = olderBlocks(tr, step);
  // Text another typed among copies goes back with them (`carryAlong`), so it does not stay.
  const along = new Set(pop.back.all().map((b) => b.end.parent));
  const stays = (it: Y.Item): boolean => {
    if (it.deleted) return false;
    if (!(it.content instanceof Y.ContentType)) return it.countable && (pop.stay.has(it) || (!along.has(it.parent as Y.AbstractType<any>) && !Y.isDeleted(pop.going, it.id)));
    for (let x = it.content.type._start; x; x = x.right) if (stays(x)) return true;
    return false;
  };
  // Where Yjs puts it is right unless the list stays and it has to go to the list's other side.
  const moves = (p: Y.Item, q: Y.Item, top: Y.Item, late: boolean) => {
    const side = adjacent(p, top);
    return !side || (top !== q && stays(top) && side !== (late ? 'right' : 'left'));
  };
  // Blocks with no text elsewhere to follow stay beside the one they stood by, on their side of it.
  const own = new Map<Y.Item | null, Y.Item | null>();
  for (const b of pop.back.all()) if (!own.has(blockOf(b.src))) own.set(blockOf(b.src), blockOf(b.end));
  const elsewhere = (x: Y.Item, top: Y.Item) => { let q = own.get(x) ?? null; while (q && q !== top) q = boxOf(q); return own.has(x) && !q; };
  const place = (p: Y.Item, top: Y.Item, parent: Y.AbstractType<any>, left: Y.Item | null, late: boolean): Y.Item => {
    // Those it would pass on the way from where it stood.
    let to: Y.Item | null = p;
    while (to && to !== top) to = to.right;
    const side = p.parent === top.parent ? (to ? 'right' : 'left') : late ? 'right' : 'left', along: Y.Item[] = [];
    for (let x = p[side]; x?.deleted; x = x[side]) if (!x.redone && !elsewhere(x, top) && x.content instanceof Y.ContentType && Y.isDeleted(step.deletions, x.id) && !Y.isDeleted(step.insertions, x.id)) along.push(x);
    for (const it of side === 'right' ? [p, ...along] : [...along.reverse(), p]) left = insert(tr, it, parent, left);
    return left!;
  };
  // In the order they stood in, as several can go to one side of the same block.
  const firsts = new Map<Y.Item, Back>(), order = new Map<Y.Item, number>();
  for (const b of pop.back.all()) {
    const p = boxOf(b.src) && boxOf(boxOf(b.src)!);
    if (!p || firsts.has(p)) continue;
    firsts.set(p, b);
    if (!order.has(p)) for (let x = (p.parent as Y.AbstractType<any>)._start; x; x = x.right) order.set(x, order.size);
  }
  for (const [p, { end, src, prev, wrote }] of [...firsts].sort(([a], [b]) => order.get(a)! - order.get(b)!)) {
    const q = boxOf(end) && boxOf(boxOf(end)!);
    if (prev === undefined || !p.deleted || p.redone || !Y.isDeleted(step.deletions, p.id) || !q || q.deleted) continue;
    const up = boxOf(p), over = up && follow(tr, up);
    if (Y.isDeleted(pop.going, q.id)) {
      // Its text's block goes: beside what else stays there of a list the step made, in order.
      let top: Y.Item | null = q, late = false;
      for (; top && boxOf(top) !== over; top = boxOf(top)) for (let l = top.left; l && !late; l = l.left) late = stays(l);
      // A columns section holds whole blocks, which Yjs puts back in their order.
      if (!top || top.content instanceof Y.ContentType && (top.content.type as Y.XmlElement).nodeName === 'columns' || over?.deleted || (!over && top.parent !== p.parent) || !moves(p, q, top, late)) continue;
      if (!inPlace(tr, step, p, wrote) && !adjacent(p, top, (it) => it.deleted || (cameAfter(step, it) && !wasThere(it)))) continue;
      const left: Y.Item | null = late ? behind.get(top) ?? top : top.left, copy = place(p, top, top.parent as Y.AbstractType<any>, left, late);
      if (late) behind.set(top, copy);
      continue;
    }
    // Where what held it is gone for good, it goes where its text went, or that would go too.
    const homeless = !!over?.deleted && !Y.isDeleted(step.deletions, over.id) && isBlock(p) && isBlock(q);
    if (!homeless && (boxOf(q) !== over || (!over && p.parent !== q.parent))) continue;
    // With nothing live between the two, Yjs puts it back where it stood.
    if (!homeless && (adjacent(p, q) || (!cameAfter(step, q) && apart(tr, step, p, q)))) continue;
    // Moved by the step itself, its text only parted off since (Enter before it): the same.
    const into = blockOf(wrote);
    if (!homeless && into && into.parent === q.parent && adjacent(q, into) && !inPlace(tr, step, p, wrote)) continue;
    // Without a letter before it: on the side it stood on.
    let after = !!prev;
    for (let x = q.right; x && !after; x = x.right) after = x === p;
    const copy = place(p, q, q.parent as Y.AbstractType<any>, after ? behind.get(q) ?? q : q.left, after);
    if (after) behind.set(q, copy);
  }
}

/**
 * Text another client put among the copies (its own undo, a join) goes back with them, as with
 * any join: between two copies, or anywhere in an element the step made. Runs once the pop has
 * restored the originals, before it deletes the copies.
 */
export function carryAlong(tr: Y.Transaction, pop: Pop, copied: Copied): void {
  const boxes = new Set(pop.back.all().filter((b) => b.end.parent instanceof Y.XmlText).map((b) => b.end.parent as Y.XmlText));
  // What the pop has just restored stands where it belongs.
  const restored = (it: Y.Item) => it.id.client === tr.doc.clientID && it.id.clock >= (tr.beforeState.get(it.id.client) ?? 0);
  for (const box of boxes) {
    const goes = !!box._item && Y.isDeleted(pop.going, box._item.id);
    let left: Y.Item | null = null, run: Y.Item[] = [], ended = false, first = false;
    const move = (right: Y.Item | null) => {
      let items = run;
      run = [];
      if (!left && !right) return;
      // The bounds of a mark (a comment, a recorded deletion) go with the copy beside them.
      if (!goes && (left ? !right && !ended : !first)) {
        const text = left ? items.findIndex((it) => it.countable) : items.findLastIndex((it) => it.countable);
        if (text >= 0) items = left ? items.slice(0, text) : items.slice(text + 1);
      }
      if (!items.length) return;
      const spot = left ? endAt(tr, left.lastId) : follow(tr, right!);
      if (!spot || spot.deleted || !(spot.parent instanceof Y.XmlText)) return;
      let before = left ? spot : spot.left;
      for (const it of items) {
        const copy = insert(tr, it, spot.parent, before);
        if (it.countable) {
          pop.along.push({ from: it.id, to: copy.id, len: it.length });
          copied(it, copy.id, it.length);
        }
        it.delete(tr);
        before = copy;
      }
    };
    for (let it = box._start; it; it = it.right) {
      if (it.deleted || restored(it)) continue;
      const src = originOf(tr, pop, it);
      if (src) {
        const to = src.redone && boxOf(follow(tr, src)) !== box._item ? src : null;
        const { val, off } = pop.back.find(it)!, prev = off ? undefined : val.prev;
        // Of the text before the first copy, what stands behind the character that was there.
        first = prev !== undefined;
        if (!left && !goes && prev) {
          const cutAt = run.findIndex((x) => x.id.client === prev.client && x.lastId.clock === prev.clock);
          first = cutAt >= 0;
          run = run.slice(cutAt + 1);
        }
        move(to);
        left = to;
        ended = !!val.last && off + it.length === val.len;
      } else if (!Y.isDeleted(pop.going, it.id) || pop.stay.has(it)) run.push(it);
    }
    move(null);
  }
}

const unlink = (it: Y.Item): void => {
  it.redone = null;
  if (it.content instanceof Y.ContentType) it.content.type._map.forEach((attr) => { attr.redone = null; });
};

type Copied = (from: Y.Item, to: Y.ID, len: number) => void;

// Moves an item with all that lives in it behind `left`; what links to it follows.
function transplant(tr: Y.Transaction, pop: Pop, it: Y.Item, parent: Y.AbstractType<any>, left: Y.Item | null, copied: Copied): Y.Item {
  const copy = insert(tr, it, parent, left);
  if (it.countable) {
    pop.along.push({ from: it.id, to: copy.id, len: it.length });
    copied(it, copy.id, it.length);
  }
  if (it.content instanceof Y.ContentType) {
    const from = it.content.type, into = (copy.content as Y.ContentType).type;
    from._map.forEach((attr, key) => {
      if (attr.deleted || !(into instanceof Y.XmlElement)) return;
      into.setAttribute(key, (attr.content as Y.ContentAny).arr.at(-1));
      attr.redone = into._map.get(key)!.id;
    });
    let last: Y.Item | null = null;
    for (let x = from._start; x; x = x.right) if (!x.deleted) last = transplant(tr, pop, x, into, last, copied);
  }
  return copy;
}

/** Gives a block that came back the attributes others have set or cleared on the one it became. */
export function keepAttributes(tr: Y.Transaction, pop: Pop): void {
  const seen = new Set<Y.Item>();
  for (const { src, end } of pop.back.all()) {
    const was = blockOf(src), now = blockOf(end), to = was?.redone && follow(tr, was);
    if (!was || !now || !to || to.deleted || to === now || seen.has(was) || !isBlock(now) || !isBlock(to) || !Y.isDeleted(pop.going, now.id)) continue;
    seen.add(was);
    const el = (to.content as Y.ContentType).type as Y.XmlElement;
    ((now.content as Y.ContentType).type as Y.XmlElement)._map.forEach((attr, key) => {
      if (key === 'level') return;
      if (attr.deleted) el.removeAttribute(key);
      else if (!Y.isDeleted(pop.going, attr.id)) el.setAttribute(key, (attr.content as Y.ContentAny).arr.at(-1));
    });
  }
}

/** Moves what another's element parted from the text that went back into that text's block. */
export function moveParted(tr: Y.Transaction, pop: Pop, copied: Copied): void {
  for (const { from, src, after } of pop.parted.values()) {
    const home = blockOf(src), to = home && follow(tr, home);
    if (!to || to.deleted) continue;
    const into = (to.content as Y.ContentType).type;
    const child = (it: Y.Item) => { const x = follow(tr, it), c = x.parent instanceof Y.XmlText ? boxOf(x)! : x; return !x.deleted && boxOf(c) === to ? c : null; };
    let left = after && child(after);
    // Without text before it that went back: behind what stood before the original.
    for (let x = src.left; x && !left; x = x.left) if (x.countable) left = child(x);
    for (let x = src.parent instanceof Y.XmlText ? boxOf(src)!.left : null; x && !left; x = x.left) left = child(x);
    for (let x: Y.Item | null = from; x; x = x.right) {
      if (x.deleted) continue;
      left = transplant(tr, pop, x, into, left, copied);
      x.delete(tr);
    }
  }
}

/** Moves what another put into a copy that was empty (a cell's text cut before the sort) back with it. */
export function moveFilled(tr: Y.Transaction, pop: Pop, copied: Copied): void {
  const written = new Set(pop.back.all().filter((b) => isBack(tr, b.src)).map((b) => blockOf(b.end)));
  const stuck = new Set(pop.back.all().filter((b) => !isBack(tr, b.src)).map((b) => blockOf(b.end)));
  const stays = (it: Y.Item) => !Y.isDeleted(pop.going, it.id) || pop.stay.has(it) || stuck.has(it);
  // A text the step wrote whose letters are all another's by now.
  const theirs = (it: Y.Item) => {
    const type = it.content instanceof Y.ContentType && it.content.type instanceof Y.XmlText ? it.content.type : null;
    let any = false;
    for (let x = type?._start ?? null; x; x = x.right) if (!x.deleted && x.countable) { if (!stays(x)) return false; any = true; }
    return any;
  };
  const homes = new Map<Y.Item, Y.Item>();
  for (const { from, to } of pop.whole) {
    const now = itemAt(tr, from), was = itemAt(tr, to), home = was?.redone && follow(tr, was);
    if (now && home && !now.deleted && !home.deleted && home !== now && Y.isDeleted(pop.going, now.id)) homes.set(now, home);
  }
  for (const [now, home] of homes) {
    const into = (home.content as Y.ContentType).type;
    if (isCell(now)) {
      // A block another made of the cell's own (a heading), behind what went back before it.
      let left: Y.Item | null = null;
      for (let x = (now.content as Y.ContentType).type._start; x; x = x.right) {
        if (homes.has(x)) left = homes.get(x)!;
        if (x.deleted || !isBlock(x) || written.has(x) || !stays(x)) continue;
        left = transplant(tr, pop, x, into, left, copied);
        x.delete(tr);
      }
      continue;
    }
    if (written.has(now) || !isBlock(now) || !isBlock(home)) continue;
    let left = lastOf(into);
    for (let x = (now.content as Y.ContentType).type._start; x; x = x.right) {
      if (x.deleted || (!stays(x) && !theirs(x))) continue;
      left = transplant(tr, pop, x, into, left, copied);
      x.delete(tr);
    }
  }
}

/** Moves a block the step had moved back to its place where another has made it one of another kind. */
export function moveTurned(tr: Y.Transaction, pop: Pop, copied: Copied): void {
  for (const [src, now] of pop.turned) {
    if (now.deleted || adjacent(src, now)) continue;
    const to = transplant(tr, pop, now, src.parent as Y.AbstractType<any>, src, copied);
    src.redone ??= to.id;
    now.delete(tr);
  }
  // An earlier step finds the text it wrote by these links.
  for (const { from, to } of pop.stood) {
    const src = itemAt(tr, from), at = itemAt(tr, to), end = at && follow(tr, at);
    if (!src?.deleted || src.redone || !end || end.deleted || end.length !== src.length) continue;
    src.redone = end.id;
    const text = boxOf(src), into = boxOf(end);
    if (text?.deleted && into && src.parent instanceof Y.XmlText && end.parent instanceof Y.XmlText) text.redone ??= into.id;
  }
}

/** Moves the blocks split off from one that went back to another place behind it. */
export function moveSplit(tr: Y.Transaction, pop: Pop, copied: Copied): void {
  const last = new Map<Y.Item, Y.Item>();
  for (const [part, src] of pop.split) {
    const home = last.get(src) ?? follow(tr, src);
    if (home.deleted || part.deleted || home.parent !== part.parent) continue;
    let l = part.left;
    while (l && l !== home && (l.deleted || Y.isDeleted(pop.going, l.id))) l = l.left;
    if (l === home) { last.set(src, part); continue; }
    last.set(src, transplant(tr, pop, part, home.parent as Y.AbstractType<any>, home, copied));
    part.delete(tr);
  }
}

// A copy of an item put after `left`, linked as Yjs links what an undo restores.
function insert(tr: Y.Transaction, from: Y.Item, parent: Y.AbstractType<any>, left: Y.Item | null): Y.Item {
  const right = left ? left.right : parent._start;
  const id = Y.createID(tr.doc.clientID, Y.getState(tr.doc.store, tr.doc.clientID));
  const copy = new Y.Item(id, left, left && left.lastId, right, right && right.id, parent, null, from.content.copy());
  // A mark's bound is no copy a step knows: a redo restores the bound itself.
  if (!(from.content instanceof Y.ContentFormat)) from.redone = id;
  copy.keep = true;
  copy.integrate(tr, 0);
  return copy;
}

/** Yjs restores a step's text oldest first. Where what stood before a part comes back too, but as
 *  a later copy, that copy goes in first: the part would else lose its place behind it. */
export function restoreCopies(tr: Y.Transaction, step: Step): void {
  const will = (it: Y.Item) => it.deleted && !it.redone && it.countable && Y.isDeleted(step.deletions, it.id) && !Y.isDeleted(step.insertions, it.id);
  const first = new Set<Y.Item>();
  Y.iterateDeletedStructs(tr, step.deletions, (s) => {
    if (!(s instanceof Y.Item) || !(s.parent instanceof Y.XmlText) || !will(s)) return;
    for (let l = s.left; l && l.deleted && !will(l); l = l.left) {
      const now = l.redone ? follow(tr, l) : l;
      if (now.deleted && !(now !== l && will(now))) continue;
      if (now.deleted) first.add(now);
      break;
    }
  });
  for (const it of [...first].sort((a, b) => b.id.clock - a.id.clock)) {
    const box = follow(tr, boxOf(it)!);
    if (box.deleted) continue;
    const parent = (box.content as Y.ContentType).type;
    const there = (l: Y.Item): Y.Item | null => { let x: Y.Item | null = l; while (x && x.parent !== parent) x = x.redone && itemAt(tr, x.redone); return x; };
    let left = it.left;
    while (left && !there(left)) left = left.left;
    insert(tr, it, parent, left && there(left));
  }
}

/** Restores a step's text beside its neighbours where those have moved on since. */
export function placeRestored(tr: Y.Transaction, step: Step, pop: Pop): void {
  const todo: Y.Item[] = [], bounds: Y.Item[] = [], placed = new Set<Y.Item>();
  const put = (s: Y.Item, parent: Y.AbstractType<any>, left: Y.Item | null) => { placed.add(s); return insert(tr, s, parent, left); };
  const will = (it: Y.Item) => it.deleted && !it.redone && Y.isDeleted(step.deletions, it.id) && !Y.isDeleted(step.insertions, it.id);
  Y.iterateDeletedStructs(tr, step.deletions, (s) => {
    if (s instanceof Y.Item && s.parentSub === null && s.parent instanceof Y.XmlText && will(s)) (s.content instanceof Y.ContentFormat ? bounds : todo).push(s);
  });
  // An element the pop is about to delete is no place to go to: what stands there goes back too.
  const goes = (it: Y.Item) => Y.isDeleted(pop.going, boxOf(it)!.id);
  const mine = new Set(todo), done = new Set<Y.Item>();
  // A neighbour whose copy comes back too is put back first, else the two would change places.
  const bring = (s: Y.Item): Y.Item => {
    visit(s);
    return s.redone ? follow(tr, s) : put(s, s.parent as Y.AbstractType<any>, s.left);
  };
  const besideNext = (s: Y.Item) => {
    let r = s.right;
    while (r && (will(r) || !r.countable || follow(tr, r).deleted)) r = r.right;
    return !!r && adjacent(follow(tr, r), s) === 'right';
  };
  const visit = (s: Y.Item) => {
    if (done.has(s)) return;
    done.add(s);
    for (let l = s.left; l; l = l.left) if (mine.has(l)) { visit(l); break; }
    let box = boxOf(s);
    if (box && box.deleted && will(box)) {
      // The step made the text in a block that has gone since: both come back.
      const block = boxOf(box);
      if (block && !will(block) && follow(tr, block).deleted) revive(tr, box, null);
      return;
    }
    while (box?.deleted && box.redone) box = itemAt(tr, box.redone);
    const spot = beside(tr, s, will, goes, bring);
    if (spot?.after && pop.cut.has(s)) {
      for (let r = spot.it.right; r; r = r.right) if (!r.deleted && r.countable) { spot.it = r; spot.moved = true; }
    }
    if (!spot && box?.deleted) {
      const b = pop.back.all().find((x) => x.src === s);
      revive(tr, box, b ? blockOf(b.end) : null);
    }
    if (!spot || (!spot.moved && boxOf(spot.it) === box)) return;
    // Beside a neighbour still, with nothing live between, Yjs puts it back where it stood, in
    // order with what is deleted there.
    if (adjacent(spot.it, s) === (spot.after ? 'left' : 'right') || (!pop.cut.has(s) && besideNext(s))) return;
    put(s, spot.it.parent as Y.AbstractType<any>, spot.after ? spot.it : spot.it.left);
  };
  todo.forEach(visit);
  // A mark's bound beside text placed here goes there too: Yjs would put it where that stood.
  const bound = (f: Y.Item) => {
    if (done.has(f)) return;
    done.add(f);
    const next = (side: 'left' | 'right') => { let x = f[side]; while (x?.deleted && !placed.has(x) && !will(x)) x = x[side]; return x; };
    const l = next('left');
    if (l && will(l) && l.content instanceof Y.ContentFormat) bound(l);
    const r = l && placed.has(l) ? null : next('right'), beside = l && placed.has(l) ? l : r && placed.has(r) ? r : null;
    if (!beside) return;
    const spot = follow(tr, beside);
    f.redone = put(f, spot.parent as Y.AbstractType<any>, beside === l ? spot : spot.left).id;
  };
  bounds.forEach(bound);
}

/** What waits for an element to come back: `back` goes into it again, and what the
 *  step wrote in its place, `out`, leaves. */
export type Homeless = { back: Deletes; out: Deletes };

/**
 * What a popped step deleted from an element another client has since taken out: it has no
 * place to go back to until that one comes back. What has a copy left lives on in that one.
 * A note whose anchor waits is held back with it, as it would go again without one.
 */
export function homeless(tr: Y.Transaction, step: Step, deletions: Deletes, pop: Pop | null, copies: Copies): Homeless | null {
  const back: Y.Item[] = [], out: Y.Item[] = [], copied = Y.createDeleteSet();
  for (const { to, len } of [...(pop?.back.all() ?? []), ...(pop?.whole ?? [])]) copied.clients.set(to.client, [...(copied.clients.get(to.client) ?? []), { clock: to.clock, len } as never]);
  const kept = Y.mergeDeleteSets([copied]);
  // Whether what held an item, elements of the step itself aside, is gone.
  const homeGone = (s: Y.Item, own: Deletes) => {
    let box = boxOf(s);
    while (box && !box.redone && Y.isDeleted(own, box.id)) box = boxOf(box);
    return !!box && follow(tr, box).deleted;
  };
  const waits = (s: Y.Item | Y.GC, own: Deletes): s is Y.Item => s instanceof Y.Item && s.deleted && !s.redone && s.parentSub === null
    && (s.countable || s.content instanceof Y.ContentFormat) && homeGone(s, own);
  Y.iterateDeletedStructs(tr, deletions, (s) => { if (waits(s, deletions) && !Y.isDeleted(kept, s.id)) back.push(s); });
  if (!back.some((s) => s.countable)) return null;
  // Text the step moved here from elsewhere stays: it may be all that is left of it.
  Y.iterateDeletedStructs(tr, step.insertions, (s) => {
    if (waits(s, step.insertions) && !nested(s) && !copies.wrote(step, s)) out.push(s);
  });
  const ids = new Set(back.map((s) => idOf(s, 'noteRef')).filter(Boolean)), notes: Y.Item[] = [];
  Y.iterateDeletedStructs(tr, deletions, (s) => {
    if (ids.size && s instanceof Y.Item && s.parentSub === null) for (let x: Y.Item | null = s; x; x = boxOf(x)) if (ids.has(idOf(x, 'note'))) notes.push(s);
  });
  // Yjs would put one whose element had come back and gone again into that dead copy.
  step.deletions = Y.mergeDeleteSets([step.deletions]);
  for (const s of [...back, ...notes]) drop(step, s);
  return { back: setOf([...back, ...notes]), out: setOf(out) };
}
// Takes an item out of what waits, and what held nothing else of it.
function release({ back }: Homeless, it: Y.Item): void {
  drop({ deletions: back }, it);
  const box = boxOf(it);
  if (!box || !Y.isDeleted(back, box.id)) return;
  for (let x = (box.content as Y.ContentType).type._start; x; x = x.right) if (x.countable && Y.isDeleted(back, x.id)) return;
  release({ back, out: back }, box);
}
const nested = (it: Y.Item) => it.content instanceof Y.ContentType && !!it.content.type._start;
/** What waits and the popped step typed goes back no more; a copy of other text still does. */
export function forget(tr: Y.Transaction, { back }: Homeless, step: Step, copies: Copies): void {
  Y.iterateDeletedStructs(tr, step.insertions, (s) => { if (s instanceof Y.Item && Y.isDeleted(back, s.id) && !copies.wrote(step, s)) drop({ deletions: back }, s); });
}
/** The id of a note or anchor item, null for any other. */
export const idOf = (it: Y.Item, name: 'note' | 'noteRef'): string | null => (it.content instanceof Y.ContentType && it.content.type instanceof Y.XmlElement && it.content.type.nodeName === name
  ? String((it.content.type._map.get('id')?.content as Y.ContentAny | undefined)?.arr?.at(-1) ?? '') || null : null);

/** Puts homeless items into the elements that have come back meanwhile, a note once `anchored`,
 *  and takes out what the step wrote there; returns what is left. */
export function bringHome(tr: Y.Transaction, { back, out }: Homeless, copied: Copied, anchored: (id: string) => boolean): Homeless {
  const items: { s: Y.Item; depth: number }[] = [];
  Y.iterateDeletedStructs(tr, back, (s) => {
    if (!(s instanceof Y.Item) || s.redone) return;
    let depth = 0;
    for (let b = boxOf(s); b; b = boxOf(b)) depth++;
    items.push({ s, depth });
  });
  // An element goes in before what stood in it, an anchor before its note.
  items.sort((a, b) => +!!idOf(a.s, 'note') - +!!idOf(b.s, 'note') || a.depth - b.depth);
  const placed = new Map<Y.Item, Y.Item>();
  const place = (s: Y.Item): boolean => {
    const home = follow(tr, boxOf(s)!), note = idOf(s, 'note');
    if (home.deleted || (note && !anchored(note))) return false;
    const parent = (home.content as Y.ContentType).type;
    let left: Y.Item | null = null;
    for (let x = s.left; x && !left; x = x.left) {
      const to = placed.get(x) ?? (x.countable ? endAt(tr, x.lastId) : null);
      if (to && !to.deleted && to.parent === parent) left = to;
    }
    const copy = insert(tr, s, parent, left);
    placed.set(s, copy);
    copied(s, copy.id, s.length);
    if (s.content instanceof Y.ContentType) giveAttributes(s, copy);
    return true;
  };
  let left = items.map(({ s }) => s).filter((s) => !place(s));
  // What stands in a note was passed over before the note itself went in.
  if (placed.size) left = left.filter((s) => !place(s));
  const homes = new Set([...placed.values()].map(blockOf)), stays: Y.Item[] = [];
  Y.iterateDeletedStructs(tr, written(tr, out), (s) => {
    if (!(s instanceof Y.Item)) return;
    if (s.deleted) stays.push(s);
    else if (blockOf(s) && homes.has(blockOf(s))) s.delete(tr);
  });
  return { back: setOf(left), out: setOf(stays) };
}

// Gives an element's copy the attributes the element had when it went.
function giveAttributes(from: Y.Item, to: Y.Item): void {
  const el = (to.content as Y.ContentType).type;
  if (el instanceof Y.XmlElement) for (const [k, it] of (from.content as Y.ContentType).type._map) if (it.content instanceof Y.ContentAny) el.setAttribute(k, it.content.arr.at(-1));
}

// The text of a block another client removed once this one had emptied it gets that block back,
// unless it belongs to something else that went (a table cell, a note). It goes where the block
// its letters stand in now has moved to, `now`.
function revive(tr: Y.Transaction, text: Y.Item, now: Y.Item | null): void {
  const block = boxOf(text), up = block && boxOf(block), over = up && follow(tr, up);
  if (!block || over?.deleted || !(block.content instanceof Y.ContentType)) return;
  if (over && /^(tableRow|table|noteSection)$/.test((over.content as Y.ContentType).type instanceof Y.XmlElement ? ((over.content as Y.ContentType).type as Y.XmlElement).nodeName : '')) return;
  let to = follow(tr, block);
  if (to.deleted) {
    const old = to, parent = over ? (over.content as Y.ContentType).type : block.parent as Y.AbstractType<any>;
    const there = now && !now.deleted && now.parent === parent && isBlock(now) && !adjacent(now, old);
    to = insert(tr, old, parent, there ? now.left : old.parent === parent ? old : lastOf(parent));
    giveAttributes(old, to);
  }
  const parent = (to.content as Y.ContentType).type;
  let left = text.left;
  while (left && follow(tr, left).parent !== parent) left = left.left;
  insert(tr, text, parent, left && follow(tr, left));
}
const lastOf = (type: Y.AbstractType<any>) => { let l = type._start; while (l?.right) l = l.right; return l; };

// The nearest text beside a deleted item, where it stands now: before it, else after it.
function beside(tr: Y.Transaction, s: Y.Item, will: (it: Y.Item) => boolean, goes: (it: Y.Item) => boolean, bring: (it: Y.Item) => Y.Item): { it: Y.Item; after: boolean; moved: boolean } | null {
  for (const after of [true, false]) {
    for (let x = after ? s.left : s.right; x; x = after ? x.left : x.right) {
      if (will(x)) { if (after) return null; continue; }
      if (!x.countable && !x.redone) continue;
      // What began a text still there begins it again, wherever the text after it went.
      if (!after && !boxOf(s)?.deleted) return null;
      let end = after ? endAt(tr, x.lastId) : follow(tr, x);
      if (end && will(end) && end.parent instanceof Y.XmlText && !boxOf(end)?.deleted) end = bring(end);
      if (end && !end.deleted && end.parent instanceof Y.XmlText && !goes(end)) return { it: end, after, moved: !!x.redone };
    }
  }
  return null;
}

// The item a character ends now, cut there.
function endAt(tr: Y.Transaction, id: Y.ID): Y.Item | null {
  for (let n = 0; n < 1000; n++) {
    if (!(Y.getItem(tr.doc.store, id) instanceof Y.Item)) return null;
    const it = Y.getItemCleanEnd(tr, tr.doc.store, id);
    if (!it.redone) return it;
    id = at(it.redone, id.clock - it.id.clock);
  }
  return null;
}
