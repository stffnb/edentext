// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import * as Y from 'yjs';
import { unseenBy } from './yjsKnown';
import type { Copy } from './yjsRestore';
import { NEEDS_TRAILING_AFTER } from './extensions/trailingNode';

// A rewrite outside the undo stack (the columns flow splitting a section or a paragraph at a
// page, a repair) deletes text and writes it again as new items; Yjs's undo knows items, not
// text. This client's own rewrite joins the step it follows (`joinStep`), so an undo takes it
// back exactly. Another client's cannot: there the deleted items point to their copies through
// `redone`, as Yjs's own undo does for what it restores, and every undo and redo after follows
// them (`linkMoves`). docs/architecture/collab.md, "Moves".

type Tok = { item: Y.Item; off: number; key: string };
type El = { item: Y.Item; start: number; end: number; name: string };
type Fmt = { item: Y.Item; at: number; key: string };
// Matching text this long is a move even where not all of it came back.
const MOVED = 8;
type Walked = { toks: Tok[]; els: El[]; fmts: Fmt[] };

/** What a layout rewrite made, for the undo that follows its links. */
export class Moves {
  /** Elements whose link leads to one that took over their text but was there before. */
  readonly absorbed = new WeakSet<Y.Item>();
  /** Elements a rewrite made that copy none (a part split off): they go once left empty. */
  readonly made = new WeakSet<Y.Item>();
  /** An element made so and then deleted is one still where an undo puts it back. */
  restored(tr: Y.Transaction, deletions: Step['deletions']): void {
    Y.iterateDeletedStructs(tr, deletions, (s) => {
      const to = s instanceof Y.Item && s.redone && this.made.has(s) && Y.getItem(tr.doc.store, s.redone);
      if (to instanceof Y.Item) this.made.add(to);
    });
  }
}

// Cuts an item and its copies, down the chain, to the shortest of them; returns that length.
function cutAlike(tr: Y.Transaction, it: Y.Item): number {
  const chain = [it];
  let len = it.length;
  for (let x = it; x.redone && chain.length < 1000;) {
    const to = Y.getItem(tr.doc.store, x.redone) as Y.Item | Y.GC;
    if (!(to instanceof Y.Item)) break;
    x = Y.getItemCleanStart(tr, x.redone);
    chain.push(x);
    len = Math.min(len, x.length);
  }
  for (const x of chain) if (x.length > len) Y.getItemCleanStart(tr, Y.createID(x.id.client, x.id.clock + len));
  return len;
}

/**
 * Yjs puts a restored item behind its left neighbour's copy, taking the item that copy starts
 * with, and restores only the first part of an item a neighbour's link cuts. Cuts the texts a
 * step restores in, and their copies, so that each item has one copy as long as itself.
 */
export function alignBeside(tr: Y.Transaction, deletions: Step['deletions']): void {
  const texts = new Set<Y.XmlText>();
  Y.iterateDeletedStructs(tr, deletions, (s) => { if (s instanceof Y.Item && s.parent instanceof Y.XmlText) texts.add(s.parent); });
  for (const text of texts) for (let it = text._start; it; it = it.right) if (it.redone) cutAlike(tr, it);
}

/**
 * Yjs follows a link from an item's start and takes the item it reaches whole, as long as
 * that is; text typed onto a copy merges into it, and a later rewrite or undo cuts it up.
 * Cuts each linked item of a step, down the chain, where its copy's items begin and end.
 * Returns the elements the step reaches only through a join: they hold more than the
 * step's text, so they stay.
 */
export function alignLinks(tr: Y.Transaction, ranges: Y.UndoManager["undoStack"][number]["insertions"], moves: Moves): Set<Y.Item> {
  const work: Y.Item[] = [];
  Y.iterateDeletedStructs(tr, ranges, (s) => { if (s instanceof Y.Item && s.redone) work.push(s); });
  for (let n = 0; work.length && n < 100_000; n++) {
    const src = work.pop()!, whole = src.length;
    if (cutAlike(tr, src) < whole) work.push(Y.getItemCleanStart(tr, Y.createID(src.id.client, src.id.clock + src.length)));
  }
  const direct = new Set<Y.Item>(), joined = new Set<Y.Item>();
  Y.iterateDeletedStructs(tr, ranges, (s) => {
    if (!(s instanceof Y.Item)) return;
    let x = s, join = false;
    for (let n = 0; x.redone && n < 1000; n++) { join ||= moves.absorbed.has(x); x = Y.getItemCleanStart(tr, x.redone); }
    (join ? joined : direct).add(x);
  });
  for (const x of direct) joined.delete(x);
  return joined;
}

/** What a move tells the caller: an item now continues in `to` (`length` long from there). */
export type Moved = (from: Y.Item, to: Y.ID, length: number) => void;

// The id of an element, a note anchor's say, also of a deleted one.
const idOf = (el: Y.XmlElement): string => String((el._map.get('id')?.content as Y.ContentAny | undefined)?.arr?.at(-1) ?? '');

// Whole elements that went and came again elsewhere in the same parent (a sorted row, a dragged
// block), each with its equal: read from end to end, their text would pair with a neighbour's.
function movedWhole(before: Walked, after: Walked, went: (it: Y.Item) => boolean, came: (it: Y.Item) => boolean): [El, El][] {
  const outer = (w: Walked, is: (it: Y.Item) => boolean) => w.els.filter((e) => {
    const up = (e.item.parent as Y.AbstractType<any>)._item;
    return (e.end > e.start || e.name === 'tableRow') && is(e.item) && !(up && is(up)) && (e.item.content as Y.ContentType).type instanceof Y.XmlElement;
  });
  const gone = outer(before, went);
  if (!gone.length) return [];
  const look = (w: Walked, e: El) => JSON.stringify([w.toks.slice(e.start, e.end).map((t) => t.key), parts(w, e).map((x) => [x.name, x.start - e.start, x.end - e.start])]);
  const equal = new Map<string, El[]>();
  for (const e of outer(after, came)) { const k = look(after, e); equal.set(k, [...(equal.get(k) ?? []), e]); }
  return gone.flatMap((e): [El, El][] => {
    const all = equal.get(look(before, e)) ?? [], i = all.findIndex((f) => f.item.parent === e.item.parent);
    return i < 0 ? [] : [[e, all.splice(i, 1)[0]]];
  });
}
// An element and all in it, as `walk` lists them: the inner ones right before it.
function within(w: Walked, e: El): El[] {
  const to = w.els.indexOf(e);
  let from = to;
  while (from > 0 && holds(e.item, w.els[from - 1].item)) from--;
  return w.els.slice(from, to + 1);
}
// The same without the texts left empty: a new copy has none.
const parts = (w: Walked, e: El): El[] => within(w, e).filter((x) => x.name !== '#text' || x.end > x.start);
const holds = (box: Y.Item, it: Y.Item): boolean => { for (let x: Y.Item | null = it; x; x = (x.parent as Y.AbstractType<any>)._item) if (x === box) return true; return false; };
const nameOf = ({ content: c }: Y.Item): string => (c instanceof Y.ContentType && c.type instanceof Y.XmlElement ? c.type.nodeName : '');
function childrenOf(box: Y.Item, live: (it: Y.Item) => boolean): Y.Item[] {
  const out: Y.Item[] = [];
  for (let it = (box.content as Y.ContentType).type._start; it; it = it.right) if (live(it) && it.content instanceof Y.ContentType) out.push(it);
  return out;
}
// `w` without some of its elements.
function without(w: Walked, els: El[]): Walked {
  if (!els.length) return w;
  const out = new Set(els.flatMap((e) => within(w, e))), boxes = new Set(els.map((e) => e.item));
  const skip = new Set(els.flatMap((e) => w.toks.slice(e.start, e.end)));
  const at = [0];
  for (const t of w.toks) at.push(at.at(-1)! + (skip.has(t) ? 0 : 1));
  const inside = (it: Y.Item) => { for (let x: Y.Item | null = it; x; x = (x.parent as Y.AbstractType<any>)._item) if (boxes.has(x)) return true; return false; };
  return {
    toks: w.toks.filter((t) => !skip.has(t)), els: w.els.filter((e) => !out.has(e)).map((e) => ({ ...e, start: at[e.start], end: at[e.end] })),
    fmts: w.fmts.filter((f) => !inside(f.item)).map((f) => ({ ...f, at: at[f.at] })),
  };
}

function walk(type: Y.AbstractType<any>, live: (it: Y.Item) => boolean, leaf: (name: string) => boolean, out: Walked, top?: Set<Y.Item>, known?: (it: Y.Item, off: number) => boolean): void {
  for (let it = type._start; it; it = it.right) {
    if ((top && !top.has(it)) || !live(it)) continue;
    const c = it.content;
    if (c instanceof Y.ContentString) { for (let i = 0; i < it.length; i++) if (!known || known(it, i)) out.toks.push({ item: it, off: i, key: c.str[i] }); }
    else if (known && !known(it, 0)) continue;
    else if (c instanceof Y.ContentFormat) out.fmts.push({ item: it, at: out.toks.length, key: `${c.key}=${JSON.stringify(c.value)}` });
    else if (c instanceof Y.ContentEmbed) out.toks.push({ item: it, off: 0, key: `embed:${JSON.stringify(c.embed)}` });
    else if (c instanceof Y.ContentType) {
      const t = c.type;
      const name = t instanceof Y.XmlElement ? t.nodeName : '#text';
      const start = out.toks.length;
      if (t instanceof Y.XmlElement && leaf(name)) out.toks.push({ item: it, off: 0, key: `<${name} ${idOf(t)}>` });
      walk(t, live, leaf, out, undefined, known);
      out.els.push({ item: it, start, end: out.toks.length, name });
    }
  }
}

// The body's top-level items a transaction changed something in, and those between them.
function touched(tr: Y.Transaction, frag: Y.XmlFragment): Set<Y.Item> | null {
  const tops = new Set<Y.Item>();
  const topOf = (it: Y.Item) => {
    let x: Y.Item | null = it;
    while (x && x.parent !== frag) x = (x.parent as Y.AbstractType<any>)._item;
    if (x) tops.add(x);
    return !!x;
  };
  Y.iterateDeletedStructs(tr, tr.deleteSet, (s) => { if (s instanceof Y.Item) topOf(s); });
  if (!tops.size) return null;
  let wrote = false;
  tr.afterState.forEach((clock, client) => {
    const from = tr.beforeState.get(client) ?? 0;
    if (clock === from) return;
    const structs = tr.doc.store.clients.get(client)!;
    for (let i = Y.findIndexSS(structs, from); i < structs.length; i++) {
      const s = structs[i];
      if (s instanceof Y.Item && topOf(s)) wrote = true;
    }
  });
  if (!wrote) return null;
  const out = new Set<Y.Item>();
  let inside = false;
  let last: Y.Item | null = null;
  for (let it = frag._start; it; it = it.right) if (tops.has(it)) last = it;
  for (let it = frag._start; it; it = it.right) {
    inside ||= tops.has(it);
    if (inside) out.add(it);
    if (it === last) break;
  }
  return out;
}

type Step = Y.UndoManager['undoStack'][number];
type Deletes = Step['deletions'];

/** Meta of a write outside the history that settles for good (an orphan picture square): no
 *  undo of this client's may take it back, so its moves are linked, never joined. */
export const SETTLED = 'collabSettled';

/** Adds what `tr` inserted and deleted to `step`, so undoing or redoing it takes `tr` along. */
export function joinStep(step: Step, tr: Y.Transaction): void {
  const ins = Y.createDeleteSet();
  tr.afterState.forEach((clock, client) => {
    const from = tr.beforeState.get(client) ?? 0;
    // Plain clock ranges: the merge reads nothing else of a delete item.
    if (clock > from) ins.clients.set(client, [{ clock: from, len: clock - from } as never]);
  });
  step.insertions = Y.mergeDeleteSets([step.insertions, ins]);
  step.deletions = Y.mergeDeleteSets([step.deletions, tr.deleteSet]);
  // As the manager does for its own steps: what a step can restore stays uncollected.
  Y.iterateDeletedStructs(tr, tr.deleteSet, (s) => { if (s instanceof Y.Item) markKept(s); });
}

// Whether an element stands last in the body, before its notes, under one that needs a paragraph after it.
function endsBody(it: Y.Item): boolean {
  let l = it.left, r = it.right;
  while (l?.deleted) l = l.left;
  while (r && (r.deleted || nameOf(r) === 'noteSection')) r = r.right;
  return !r && !!l && NEEDS_TRAILING_AFTER.has(nameOf(l));
}

/**
 * Whether `tr` only filled up what an undo or redo left short: an empty paragraph under a table at
 * the end, a cell in a short row. Another's (`theirs`) counts only where nobody's own edit puts
 * these: under a table that stood last, into some rows of a table and not into all.
 */
export function addsFill(tr: Y.Transaction, theirs: boolean): boolean {
  const isNew = (it: Y.Item | null) => !!it && it.id.clock >= (tr.beforeState.get(it.id.client) ?? 0);
  if (tr.deleteSet.clients.size) return false;
  const rows = new Set<Y.Item>();
  let fills = false;
  for (const [client, clock] of tr.afterState) {
    const from = tr.beforeState.get(client) ?? 0;
    if (clock === from) continue;
    const structs = tr.doc.store.clients.get(client)!;
    for (let i = Y.findIndexSS(structs, from); i < structs.length; i++) {
      const it = structs[i];
      if (!(it instanceof Y.Item)) return false;
      const box = (it.parent as Y.AbstractType<any>)._item;
      if (it.parentSub !== null) { if (isNew(box)) continue; return false; }
      const type = it.content instanceof Y.ContentType ? it.content.type : null;
      if (type instanceof Y.XmlText) { if (isNew(box)) continue; return false; }
      if (!(type instanceof Y.XmlElement) || !/^(paragraph|listItem|tableRow|tableCell|tableHeader)$/.test(type.nodeName)) return false;
      fills = true;
      if (isNew(box)) continue;
      if (box && /^table(Cell|Header)$/.test(type.nodeName)) rows.add(box);
      else if (theirs && !(type.nodeName === 'paragraph' && !type._start && !box && endsBody(it))) return false;
    }
  }
  if (!theirs) return fills;
  const short = (row: Y.Item) => { for (let r = (row.parent as Y.AbstractType<any>)._start; r; r = r.right) if (!r.deleted && !rows.has(r)) return true; return false; };
  return fills && [...rows].every(short);
}

/** Counts `item` among what `step` deleted, so popping it restores the item. */
export function addDeleted(step: Step, item: Y.Item): void {
  const ds = Y.createDeleteSet();
  ds.clients.set(item.id.client, [{ clock: item.id.clock, len: item.length } as never]);
  step.deletions = Y.mergeDeleteSets([step.deletions, ds]);
  markKept(item);
}

/** The elements a rewrite made that deleting `item` leaves empty, innermost first; an
 *  attribute's old value is no content (a note anchor has nothing but attributes). */
export function madeEmptied(item: Y.Item, made: WeakSet<Y.Item>): Y.Item[] {
  const out: Y.Item[] = [];
  if (item.parentSub !== null) return out;
  for (let it = item; ;) {
    const parent = it.parent as Y.AbstractType<any>;
    const p = parent._item;
    if (!p || p.deleted || !made.has(p)) return out;
    for (let x = parent._start; x; x = x.right) if (!x.deleted && x !== it && x.countable) return out;
    out.push(p);
    it = p;
  }
}

/**
 * Links what another client's undo or redo put back to the deleted text or element it stands
 * before (Yjs writes it there), as that client's own links stay with it. A single letter may
 * be typed, so it counts only within an element that came back. An element this client's own undo
 * deleted (`mine`) no other's puts back: what stands before it is another copy, a repair's.
 * `earlier`: what this client's steps deleted, all but those that deleted the given element.
 */
export function linkRestored(tr: Y.Transaction, mine: WeakSet<Y.Item>, moved: Moved, earlier: (el: Y.Item) => Deletes): void {
  const fresh = (it: Y.Item) => it.id.clock >= (tr.beforeState.get(it.id.client) ?? 0);
  const link = (it: Y.Item, to: Y.Item) => {
    it.redone = to.id;
    markKept(it);
    markKept(to);
    if (it.parentSub === null && it.countable) moved(it, to.id, it.length);
  };
  tr.afterState.forEach((clock, client) => {
    const from = tr.beforeState.get(client) ?? 0;
    if (clock === from || client === tr.doc.clientID) return;
    const structs = tr.doc.store.clients.get(client)!;
    for (const s of structs.slice(Y.findIndexSS(structs, from))) {
      if (!(s instanceof Y.Item) || s.deleted || !s.rightOrigin || s.parentSub !== null) continue;
      const at = Y.getItem(tr.doc.store, s.rightOrigin) as Y.Item | Y.GC;
      if (!(at instanceof Y.Item) || at.parent !== s.parent) continue;
      if (s.content instanceof Y.ContentType) {
        // Several put back side by side all stand before the first of them.
        for (let x: Y.Item | null = at; x && (x.deleted || fresh(x)); x = x.right) {
          const pairs = x.deleted && !x.redone && !mine.has(x) && restoredAs(tr, x, s, earlier(x));
          if (!pairs) continue;
          for (const [it, to] of pairs) if (!it.redone) link(it, to);
          break;
        }
        continue;
      }
      if (s.length < 2 || !(s.content instanceof Y.ContentString) || !at.deleted || at.redone || !(at.content instanceof Y.ContentString)) continue;
      const off = s.rightOrigin.clock - at.id.clock;
      if (at.content.str.slice(off, off + s.length) !== s.content.str) continue;
      const it = Y.getItemCleanStart(tr, s.rightOrigin);
      if (it.length > s.length) Y.getItemCleanStart(tr, Y.createID(it.id.client, it.id.clock + s.length));
      link(it, s);
    }
  });
}

// Cuts the letters in an element where the ranges of `ds` begin and end.
function cutWithin(tr: Y.Transaction, el: Y.Item, ds: Deletes): void {
  for (let it = el.content instanceof Y.ContentType ? el.content.type._start : null; it; it = it.right) {
    cutWithin(tr, it, ds);
    const { client, clock } = it.id, end = clock + it.length;
    const cut = ds.clients.get(client)?.flatMap((r) => [r.clock, r.clock + r.len]).find((c) => c > clock && c < end);
    if (cut !== undefined) Y.getItemCleanStart(tr, Y.createID(client, cut));
  }
}

// What each item of a deleted element came back as in `to`, both cut alike; null where `to`
// holds anything the element did not. Text deleted before the element went stays unpaired;
// `before` names what of it is known.
function restoredAs(tr: Y.Transaction, el: Y.Item, to: Y.Item, before: Deletes): [Y.Item, Y.Item][] | null {
  const text = (it: Y.Item) => (it.content instanceof Y.ContentString ? it.content.str : null);
  type Pair = { it: Y.Item; to: Y.Item; at: number; len: number };
  const out = (it: Y.Item) => Y.isDeleted(before, it.id);
  if (before.clients.size) cutWithin(tr, el, before);
  const pairs: Pair[] = [];
  // A block changed (to a heading) before it came back: its parts already lead to the copies that go.
  const gone = (it: Y.Item): boolean => {
    let x: Y.Item | Y.GC = it;
    for (let n = 0; x instanceof Y.Item && x.redone && n < 1000; n++) x = Y.getItem(tr.doc.store, x.redone) as Y.Item | Y.GC;
    return x instanceof Y.Item && Y.isDeleted(tr.deleteSet, x.id);
  };
  // Whether an element inside came back empty that had been emptied before the whole one went.
  let bare = false;
  const match = (a: Y.Item, b: Y.Item): boolean => {
    const x = a.content, y = b.content;
    if (!(x instanceof Y.ContentType) || !(y instanceof Y.ContentType)) return false;
    const from = x.type, into = y.type;
    if ((from instanceof Y.XmlElement ? from.nodeName : '') !== (into instanceof Y.XmlElement ? into.nodeName : '')) return false;
    const mark = pairs.length;
    pairs.push({ it: a, to: b, at: 0, len: 1 });
    let it = from._start;
    for (let n = into._start; n; n = n.right) {
      if (n.deleted) continue;
      const str = text(n);
      for (let at = 0; at < n.length;) {
        for (; it; it = it.right) {
          if (!it.deleted || (it.redone && !gone(it)) || out(it)) continue;
          const old = text(it);
          if (old !== null && str !== null) {
            const len = Math.min(old.length, str.length - at);
            if (old.slice(0, len) !== str.slice(at, at + len) || (len < old.length && n.right && !n.right.deleted && n.right.countable && text(n.right) !== null)) continue;
            pairs.push({ it, to: n, at, len });
            at += len;
          } else if (n.content instanceof Y.ContentType) {
            if (!match(it, n)) continue;
            at = 1;
          } else if (it.content.constructor === n.content.constructor && old === null && JSON.stringify(it.content) === JSON.stringify(n.content)) {
            pairs.push({ it, to: n, at, len: n.length });
            at = n.length;
          } else continue;
          it = it.right;
          break;
        }
        if (!it && at < n.length) {
          if (!n.countable) break;
          pairs.length = mark;
          return false;
        }
      }
    }
    // An element back with other attributes is another one, as is one back without any text;
    // an empty text whose letters all went before is that text (no new element brings one).
    let left = from._start;
    while (left && from instanceof Y.XmlText && out(left)) left = left.right;
    const empty = !into._length && !!left;
    bare ||= empty;
    let alike = !empty || a !== el;
    into._map.forEach((n, key) => {
      const old = from._map.get(key);
      if (n.deleted) return;
      if (!old || JSON.stringify(old.content) !== JSON.stringify(n.content)) alike = false;
      else if (old.deleted && !old.redone) pairs.push({ it: old, to: n, at: 0, len: 1 });
    });
    if (!alike) pairs.length = mark;
    return alike;
  };
  if (!match(el, to) || (bare && !pairs.some((p) => text(p.it) !== null))) return null;
  const cut = (it: Y.Item, at: number, len: number) => {
    const x = Y.getItemCleanStart(tr, Y.createID(it.id.client, it.id.clock + at));
    if (x.length > len) Y.getItemCleanStart(tr, Y.createID(x.id.client, x.id.clock + len));
    return x;
  };
  const ids = pairs.map((p) => ({ a: p.it.id, b: Y.createID(p.to.id.client, p.to.id.clock + p.at), len: p.len }));
  return ids.map(({ a, b, len }) => [cut(Y.getItem(tr.doc.store, a) as Y.Item, 0, len), cut(Y.getItemCleanStart(tr, b), 0, len)]);
}

/** Keeps text of this client's another client deleted, and a block with it in it, or a copy of it
 *  (`linkRestored`): once collected, nothing tells what that client's undo puts back. Returns the
 *  text that went without its block and moved nowhere. */
export function keepOwn(tr: Y.Transaction): Deletes {
  const me = tr.doc.clientID, blocks = new Set<Y.Item>(), alone = Y.createDeleteSet();
  Y.iterateDeletedStructs(tr, tr.deleteSet, (s) => {
    if (!(s instanceof Y.Item) || (s.id.client !== me && !s.keep)) return;
    if (s.content instanceof Y.ContentString) {
      markKept(s);
      if (!s.redone && !(s.parent as Y.AbstractType<any>)._item?.deleted) alone.clients.set(s.id.client, [...(alone.clients.get(s.id.client) ?? []), { clock: s.id.clock, len: s.length } as never]);
    }
    for (let x: Y.Item | null = s; x?.deleted; x = (x.parent as Y.AbstractType<any>)._item) if (x.content instanceof Y.ContentType) blocks.add(x);
  });
  const keep = (it: Y.Item) => {
    it.keep = true;
    if (!(it.content instanceof Y.ContentType)) return;
    for (let x = it.content.type._start; x; x = x.right) if (Y.isDeleted(tr.deleteSet, x.id)) keep(x);
    it.content.type._map.forEach(keep);
  };
  for (const b of blocks) { markKept(b); keep(b); }
  return alone;
}

const markKept = (it: Y.Item) => { for (let x: Y.Item | null = it; x && !x.keep; x = (x.parent as Y.AbstractType<any>)._item) x.keep = true; };

/**
 * Yjs lets go of a cleared redo step's items and all they stood in, also what an undo step
 * left still needs. Keeps those again: what each deleted, its elements and all their copies.
 */
export function keepSteps(tr: Y.Transaction, steps: Step[]): void {
  const work: Y.Item[] = [], seen = new Set<Y.Item>();
  for (const step of steps) Y.iterateDeletedStructs(tr, step.deletions, (s) => { if (s instanceof Y.Item) work.push(s); });
  while (work.length) {
    for (let x: Y.Item | null = work.pop()!; x && !seen.has(x); x = (x.parent as Y.AbstractType<any>)._item) {
      seen.add(x);
      x.keep = true;
      // The copy may have been cut up since.
      for (let k = 0; x.redone && k < x.length;) {
        const at: number = x.redone.clock + k, to: Y.Item | Y.GC = Y.getItem(tr.doc.store, Y.createID(x.redone.client, at));
        if (to instanceof Y.Item) work.push(to);
        k += to.id.clock + to.length - at;
      }
    }
  }
}

/**
 * Points what `tr` deleted from the body at the copies it wrote of the same text, run by run,
 * where the text before and after it agrees from either end; elements at the element that
 * took them over. Text the author did not know has no copy and is passed over.
 */
export function linkMoves(tr: Y.Transaction, frag: Y.XmlFragment, leaf: (name: string) => boolean, moves: Moves | null, moved: Moved): Copy[] {
  const top = touched(tr, frag);
  if (!top) return [];
  const inserted = (it: Y.Item) => it.id.clock >= (tr.beforeState.get(it.id.client) ?? 0);
  const goneNow = (it: Y.Item) => it.deleted && Y.isDeleted(tr.deleteSet, it.id);
  const was: Walked = { toks: [], els: [], fmts: [] };
  const is: Walked = { toks: [], els: [], fmts: [] };
  const unseen = unseenBy(tr);
  walk(frag, (it) => !inserted(it) && (!it.deleted || goneNow(it)), leaf, was, top,
    unseen ? (it, off) => !it.deleted || !unseen(it.id.client, it.id.clock + off) : undefined);
  walk(frag, (it) => !it.deleted, leaf, is, top);
  const whole = movedWhole(was, is, goneNow, inserted);
  const before = without(was, whole.map(([e]) => e)), after = without(is, whole.map(([, e]) => e));
  const b = before.toks, a = after.toks;
  // Text that stayed pairs with itself alone, text that went with a new copy.
  const agree = (x: Tok, y: Tok) => (x.item === y.item ? x.off === y.off : x.key === y.key && goneNow(x.item) && inserted(y.item));
  let pre = 0;
  while (pre < b.length && pre < a.length && agree(b[pre], a[pre])) pre++;
  let suf = 0;
  while (suf < b.length - pre && suf < a.length - pre && agree(b[b.length - 1 - suf], a[a.length - 1 - suf])) suf++;
  const delta = a.length - b.length;
  const at = (i: number) => (i < pre ? i : i >= b.length - suf ? i + delta : -1);
  const boundary = (i: number) => (i <= pre ? i : i >= b.length - suf ? i + delta : -1);

  // Text typed meanwhile that a split left in the old block parts what moved past it: between
  // the ends that agree, only what went and what came is compared. A few letters could be
  // alike by chance, so they count only where all came back in another block.
  const moveOf = new Map<number, number>();
  const went: number[] = [], now: number[] = [];
  for (let i = pre; i < b.length - suf; i++) if (goneNow(b[i].item)) went.push(i);
  for (let j = pre; j < a.length - suf; j++) now.push(j);
  const boxOf = (t: Tok) => (t.item.parent as Y.AbstractType<any>)._item;
  const across = (x: Y.Item | null, y: Y.Item | null) => x !== y && !!((x && goneNow(x)) || (y && inserted(y)));
  // The second try is for a character of the old text that the new one happens to end or
  // start with (a full stop), which the binding leaves in place.
  for (const came of went.length ? [now.filter((j) => inserted(a[j].item)), now] : []) {
    let p = 0, q = 0;
    while (p < went.length && p < came.length && b[went[p]].key === a[came[p]].key) p++;
    while (q < went.length - p && q < came.length - p && b[went.at(-1 - q)!].key === a[came.at(-1 - q)!].key) q++;
    const all = p + q === went.length;
    const pair = (i: number, j: number) => { if (inserted(a[j].item) && across(boxOf(b[i]), boxOf(a[j]))) moveOf.set(i, j); };
    if (all || p >= MOVED) for (let n = 0; n < p; n++) pair(went[n], came[n]);
    if (all || q >= MOVED) for (let n = 1; n <= q; n++) pair(went.at(-n)!, came.at(-n)!);
    if (moveOf.size) break;
  }

  // Runs of characters: consecutive in one deleted item and in one client's new clocks.
  const runs: Copy[] = [];
  const same: [Tok, Tok][] = whole.flatMap(([e, f]) => was.toks.slice(e.start, e.end).map((t, k): [Tok, Tok] => [t, is.toks[f.start + k]]));
  b.forEach((x, i) => { const j = moveOf.get(i) ?? at(i); if (j >= 0) same.push([x, a[j]]); });
  for (const [i, [x, y]] of same.entries()) {
    if (!goneNow(x.item) || !inserted(y.item) || y.item === x.item) continue;
    const from = Y.createID(x.item.id.client, x.item.id.clock + x.off);
    const to = Y.createID(y.item.id.client, y.item.id.clock + y.off);
    const r = runs.at(-1);
    if (r && r.from.client === from.client && r.from.clock + r.len === from.clock && r.to.client === to.client && r.to.clock + r.len === to.clock
      && same[i - 1]?.[0].item === x.item) r.len++;
    else runs.push({ from, to, len: 1 });
  }
  // Without `moves` it only tells what `tr` moved.
  if (!moves) {
    return [...runs, ...whole.flatMap(([e, f]) => {
      const to = parts(is, f);
      return parts(was, e).flatMap(({ item, name }, k) => (leaf(name) ? [] : [{ from: item.id, to: to[k].item.id, len: 1 }]));
    })];
  }
  const pairs: [Y.Item, Y.Item][] = [];
  for (const r of runs) {
    const it = Y.getItemCleanStart(tr, r.from);
    if (it.length > r.len) Y.getItemCleanStart(tr, Y.createID(r.from.client, r.from.clock + r.len));
    if (it.redone) continue;
    it.redone = r.to;
    // The copy too: a link Yjs follows must not land on what the collector replaced.
    markKept(it);
    markKept(Y.getItem(tr.doc.store, r.to) as Y.Item);
    moved(it, r.to, r.len);
    if (it.content instanceof Y.ContentType) pairs.push([it, Y.getItem(tr.doc.store, r.to) as Y.Item]);
  }
  for (const [e, f] of whole) {
    const to = parts(is, f);
    parts(was, e).forEach(({ item }, k) => {
      if (item.redone) return;
      item.redone = to[k].item.id;
      markKept(item);
      markKept(to[k].item);
      moved(item, to[k].item.id, 1);
      pairs.push([item, to[k].item]);
    });
  }
  const taken = new Set<Y.Item>(pairs.map(([, to]) => to));

  // Elements: to the new one of their name starting at their first character's copy, else
  // (joined into one that was there) to the one of their name holding that copy.
  const fresh = after.els.filter((e) => inserted(e.item));
  for (const e of before.els) {
    if (!goneNow(e.item) || e.item.redone) continue;
    const s = moveOf.get(e.start) ?? boundary(e.start), end = e.end > e.start ? moveOf.get(e.end - 1) ?? at(e.end - 1) : boundary(e.end);
    if (s < 0 || end < 0) continue;
    const to = fresh.find((f) => !taken.has(f.item) && f.name === e.name && f.start === s && (e.end > e.start || f.end === s));
    let target = to?.item ?? null;
    if (!target && e.end > e.start) {
      for (let x: Y.Item | null = a[s].item; x; x = (x.parent as Y.AbstractType<any>)._item) {
        const c = x.content;
        if (c instanceof Y.ContentType && (c.type instanceof Y.XmlElement ? c.type.nodeName : '#text') === e.name) { target = x; break; }
      }
      if (target && inserted(target)) target = null;
      if (target) moves.absorbed.add(e.item);
    }
    if (!target) continue;
    taken.add(target);
    e.item.redone = target.id;
    markKept(e.item);
    markKept(target);
    moved(e.item, target.id, 1);
    pairs.push([e.item, target]);
  }

  // A cell without text left to tell it by (emptied by another client): to the one at its
  // place in the row its row went to.
  for (const [row, to] of [...pairs]) {
    if (!inserted(to) || nameOf(row) !== 'tableRow') continue;
    const cells = childrenOf(row, goneNow), next = childrenOf(to, (it) => !it.deleted);
    if (cells.length === next.length) cells.forEach((it, k) => {
      if (it.redone || taken.has(next[k]) || nameOf(it) !== nameOf(next[k])) return;
      taken.add(next[k]);
      it.redone = next[k].id;
      markKept(it);
      markKept(next[k]);
      moved(it, next[k].id, 1);
      pairs.push([it, next[k]]);
    });
  }

  for (const f of fresh) if (!taken.has(f.item)) moves.made.add(f.item);

  // A moved element's attributes, each to the new one under its key.
  for (const [from, to] of pairs) {
    if (!(from.content instanceof Y.ContentType) || !(to.content instanceof Y.ContentType) || !inserted(to)) continue;
    if (moves.made.has(from)) moves.made.add(to);
    const next = to.content.type._map;
    from.content.type._map.forEach((entry, key) => {
      const copy = next.get(key);
      if (entry.redone || !copy || copy.deleted || !inserted(copy) || !goneNow(entry)) return;
      entry.redone = copy.id;
      markKept(entry);
    });
  }

  // A mark's bounds, to the new bound of the same mark at the same place.
  const fmtAt = new Map<string, Fmt[]>();
  for (const f of after.fmts) if (inserted(f.item)) fmtAt.set(`${f.at}|${f.key}`, [...(fmtAt.get(`${f.at}|${f.key}`) ?? []), f]);
  for (const f of before.fmts) {
    const j = boundary(f.at);
    const to = j >= 0 ? fmtAt.get(`${j}|${f.key}`)?.shift() : undefined;
    if (!to || !goneNow(f.item) || f.item.redone) continue;
    f.item.redone = to.item.id;
    markKept(f.item);
    moved(f.item, to.item.id, 1);
  }
  return runs;
}
