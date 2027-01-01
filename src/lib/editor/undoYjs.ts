// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import type { EditorState, Plugin, Transaction } from '@tiptap/pm/state';
import type { ContentMatch, Schema } from '@tiptap/pm/model';
import { history, isHistoryTransaction } from '@tiptap/pm/history';
import * as Y from 'yjs';
import { restrictionMode } from '../storage/editRestriction.svelte';
import {
  ySyncPlugin, ySyncPluginKey, yUndoPlugin, yUndoPluginKey, prosemirrorToYXmlFragment,
  absolutePositionToRelativePosition, relativePositionToAbsolutePosition,
} from '@tiptap/y-tiptap';
import { StateStep, commitState, flushPending, stateValues } from './extensions/stateHistory';
import { pmUndo, setUndoBackend, STATE_RESTORED, STATE_THEIRS, type UndoBackend } from './undo';
import { changesText } from './shownChange';
import { describeTransaction, resetHistoryLog, syncHistoryLog } from '../utils/historyLog.svelte';
import { REPAIR_ORIGIN, attachRepair, bindingOf, repairKey, type Binding } from './yjsRepair';
import { RESCUED, attachRescue } from './yjsRescue';
import { withMarks } from './yjsMarks';
import './yjsRedo';
import { attachFormulas } from './yjsFormulas';
import { SECTIONS, sectionEntries, sectionsIn, zoneEntry, zonesFrom, zoneWrites, type SectionSet } from './yjsSections';
import { applyRemote, encodeState } from './yjsKnown';
import { Moves, SETTLED, addDeleted, addsFill, alignBeside, alignLinks, joinStep, keepOwn, keepSteps, linkMoves, linkRestored, madeEmptied } from './yjsMoves';
import { carryFormats, keepFormats, noteFormats, turnFormats, unchanged } from './yjsFormats';
import { made, reached, repaired, touch } from './yjsTouched';
import { Copies, bringHome, carryAlong, dropLost, forget, homeless, isBack, keepAttributes, moveFilled, moveParted, moveSplit, moveTurned, movedBack, notePop, originOf, placeRestored, planPop, restoreCopies, written, type Copy, type Homeless, type Pop } from './yjsRestore';
import { isSplitPane } from './extensions/pageBreaks';

// Origin of the side stores' writes into the shared doc (a `StateStep` mirrored).
const STATE_ORIGIN = Symbol('stateHistory');
// Origin of text an undo had no place for, put into the element that came back.
const RETURN_ORIGIN = Symbol('returned');

// Whether a block holds another client's live text or inline object. y-tiptap's own filter
// keeps every paragraph with content, so undoing an Enter left the new paragraph behind.
// Another client's empty element (a repair's cell padding a row) holds nothing of theirs;
// what `keeps` names (the last anchor of a note they wrote in) counts as theirs.
function holdsForeign(type: { _start: Y.Item | null }, foreign: (it: Y.Item) => boolean, leaf: (name: string) => boolean, keeps?: (it: Y.Item) => boolean): boolean {
  for (let it = type._start; it; it = it.right) {
    if (it.deleted) continue;
    if (it.content instanceof Y.ContentType) {
      const child = it.content.type;
      if (holdsForeign(child, foreign, leaf, keeps) || keeps?.(it)) return true;
      if (foreign(it) && child instanceof Y.XmlElement && leaf(child.nodeName)) return true;
    } else if (it.content instanceof Y.ContentString && foreign(it)) return true;
  }
  return false;
}

// Whether an element's live children, `gone` left out, fit its node's content; unknown
// elements count as fitting.
function fits(el: Y.XmlElement, gone: Y.Item | null, schema: Schema): boolean {
  let m: ContentMatch | null = schema.nodes[el.nodeName]?.contentMatch ?? null;
  if (!m) return true;
  for (let it = el._start; it && m; it = it.right) {
    if (it.deleted || it === gone || !(it.content instanceof Y.ContentType)) continue;
    const child = it.content.type;
    if (child instanceof Y.XmlElement) {
      const type = schema.nodes[child.nodeName];
      if (!type) return true;
      m = m.matchType(type);
    } else if (child instanceof Y.XmlText && child.length) m = m.matchType(schema.nodes.text);
  }
  return !!m?.validEnd;
}

// The parents an undo deletes along with `item`, as each would be left empty where no
// empty one fits (a list whose other items another client took out); null where a parent
// would be left holding something that no longer fits, so `item` stays. An empty note
// section stays, undrawn (yjsRepair.ts): other clients' notes come back into it.
function emptied(item: Y.Item, schema: Schema): Y.Item[] | null {
  const out: Y.Item[] = [];
  for (let it = item; ;) {
    const parent = it.parent;
    if (!(parent instanceof Y.XmlElement) || !parent._item || parent.nodeName === 'noteSection' || fits(parent, it, schema) || !fits(parent, null, schema)) return out;
    for (let x = parent._start; x; x = x.right) if (!x.deleted && x !== it && x.countable) return null;
    out.push(parent._item);
    it = parent._item;
  }
}

// Yjs puts what an undo or redo restores back as new items under the undoer's id; their
// ranges here keep the author of the text they restore, so the next undo still counts it
// as another client's. Per client id and sorted, as copies never overlap.
class Authors {
  private ranges = new Map<number, { clock: number; end: number; foreign: boolean }[]>();
  constructor(private ydoc: Y.Doc) {}
  // The first range of `client` that ends after `clock`.
  private from(client: number, clock: number): number {
    const rs = this.ranges.get(client) ?? [];
    let lo = 0, hi = rs.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (rs[mid].end <= clock) lo = mid + 1; else hi = mid; }
    return lo;
  }
  // Another client's item is foreign unless ranges here cover it as this client's text.
  foreign = (it: Y.Item): boolean => {
    const own = it.id.client === this.ydoc.clientID;
    const rs = this.ranges.get(it.id.client) ?? [];
    const end = it.id.clock + it.length;
    let covered = 0;
    for (let i = this.from(it.id.client, it.id.clock); i < rs.length && rs[i].clock < end; i++) {
      if (rs[i].foreign) return true;
      covered += Math.min(rs[i].end, end) - Math.max(rs[i].clock, it.id.clock);
    }
    return !own && covered < it.length;
  };
  // After an undo or redo: every item it restored, as its copy's range and whose text it is.
  restored(deletions: { clients: Map<number, { clock: number; len: number }[]> }): void {
    deletions.clients.forEach((dels, client) => {
      const structs = this.ydoc.store.clients.get(client);
      if (!structs) return;
      for (const d of dels) {
        for (let i = Y.findIndexSS(structs, d.clock); i < structs.length && structs[i].id.clock < d.clock + d.len; i++) {
          const it = structs[i];
          if (!(it instanceof Y.Item) || !it.redone) continue;
          this.copied(it, it.redone, it.length, true);
        }
      }
    });
  }
  // Counts an own item as another client's text from now on.
  adopt(it: Y.Item): void { this.add(it.id, it.length, true); }
  // A rewrite's copy of an item is as much another's as the item was, or this client's.
  // Part by part, as Yjs merges both authors' copies into one item.
  copied = (from: Y.Item, to: Y.ID, length: number, always = false): void => {
    const { client, clock } = from.id;
    const rs = this.ranges.get(client) ?? [];
    for (let k = 0, i = this.from(client, clock); k < length;) {
      const r = rs[i], inside = !!r && r.clock <= clock + k;
      const foreign = inside ? r.foreign : client !== this.ydoc.clientID;
      const end = Math.min(length, r ? (inside ? r.end : r.clock) - clock : length);
      if (inside) i++;
      if (always || (to.client === this.ydoc.clientID) === foreign) this.add(Y.createID(to.client, to.clock + k), end - k, foreign);
      k = end;
    }
  };
  private add(id: Y.ID, length: number, foreign: boolean): void {
    const rs = this.ranges.get(id.client) ?? [];
    const end = id.clock + length;
    const over = rs.filter((r) => r.clock < end && r.end > id.clock);
    if (over.length) { if (foreign) for (const r of over) r.foreign = true; return; }
    const at = rs.findIndex((r) => r.clock > id.clock);
    rs.splice(at < 0 ? rs.length : at, 0, { clock: id.clock, end, foreign });
    this.ranges.set(id.client, rs);
  }
}

type StackItem = Y.UndoManager['undoStack'][number];

// Another client's text an undo or redo deleted but could not put back: Yjs restores an item
// only into its parent or the parent's restored copy, and which copy another client's undo
// made is known to that client alone. Runs of it in document order.
function unrestored(ydoc: Y.Doc, deletions: StackItem['deletions'], foreign: (it: Y.Item) => boolean): string[] {
  const lost = new Set<Y.Item>();
  deletions.clients.forEach((dels, client) => {
    const structs = ydoc.store.clients.get(client);
    if (!structs) return;
    for (const d of dels) {
      for (let i = Y.findIndexSS(structs, d.clock); i < structs.length && structs[i].id.clock < d.clock + d.len; i++) {
        const it = structs[i];
        if (it instanceof Y.Item && it.deleted && !it.redone && it.content instanceof Y.ContentString && foreign(it)) lost.add(it);
      }
    }
  });
  const runs: string[] = [];
  for (const it of lost) {
    if (it.left && lost.has(it.left)) continue;
    let s = '';
    for (let x: Y.Item | null = it; x && (lost.has(x) || x.deleted); x = x.right) if (lost.has(x)) s += (x.content as Y.ContentString).str;
    runs.push(s);
  }
  return runs;
}

// Whether another live anchor in `el` than `ref` has this note's id.
function anchored(el: Y.XmlFragment, id: string, ref: Y.XmlElement | null): boolean {
  return el.toArray().some((c) => c instanceof Y.XmlElement && c !== ref
    && (c.nodeName === 'noteRef' ? String(c.getAttribute('id') ?? '') === id : anchored(c, id, ref)));
}

// The last anchor of a note that holds another client's text stays with it: the notes repair
// drops a note without its anchor, and the other's text in it.
function keepsNote(type: Y.XmlElement, frag: Y.XmlFragment, foreign: (it: Y.Item) => boolean, leaf: (name: string) => boolean): boolean {
  if (type.nodeName !== 'noteRef') return false;
  const id = String(type.getAttribute('id') ?? '');
  if (anchored(frag, id, type)) return false;
  for (const section of frag.toArray()) {
    if (!(section instanceof Y.XmlElement) || section.nodeName !== 'noteSection') continue;
    for (const note of section.toArray()) {
      if (note instanceof Y.XmlElement && String(note.getAttribute('id') ?? '') === id && holdsForeign(note, foreign, leaf)) return true;
    }
  }
  return false;
}

// prosemirror-history's own test: the edit touches the range the last one changed.
function adjacent(tr: Transaction, prev: number[] | null): boolean {
  if (!prev) return false;
  let hit = false;
  tr.mapping.maps[0].forEach((start, end) => {
    for (let i = 0; i < prev.length; i += 2) if (start <= prev[i + 1] && end >= prev[i]) hit = true;
  });
  return hit;
}
function rangesFor(tr: Transaction): number[] {
  const out: number[] = [];
  for (let i = tr.mapping.maps.length - 1; i >= 0 && !out.length; i--) tr.mapping.maps[i].forEach((_a, _b, from, to) => out.push(from, to));
  return out;
}
function mapRanges(ranges: number[] | null, tr: Transaction): number[] | null {
  if (!ranges || !tr.docChanged) return ranges;
  const out: number[] = [];
  for (let i = 0; i < ranges.length; i += 2) {
    const from = tr.mapping.map(ranges[i], 1), to = tr.mapping.map(ranges[i + 1], -1);
    if (from <= to) out.push(from, to);
  }
  return out;
}

// Page layout and styles lie in the map field by field and style by style, so two authors
// changing different ones keep both; any other store id is one key (a zone, the notes).
const FAMILIES = ['paragraph', 'character', 'table', 'list'];
type Fields = Record<string, unknown>;
const SPLIT = new Set(['layout', 'styles']);
const storeOf = (key: string) => (SPLIT.has(key.slice(0, key.indexOf('/'))) ? key.slice(0, key.indexOf('/')) : key);

function entries(id: string, value: unknown, places?: Y.Map<unknown>): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (id === 'layout') {
    for (const [k, v] of Object.entries(value as Fields)) {
      if (k !== 'sections') { out.set(`layout/${k}`, v); continue; }
      // Its own key says there is a list, also an empty one; each section is an entry (yjsSections.ts).
      out.set(SECTIONS, true);
      for (const [key, e] of sectionEntries(v as SectionSet[], places)) out.set(key, e);
    }
  }
  else if (id === 'styles') {
    for (const [k, v] of Object.entries((value as { sheet: Fields }).sheet)) {
      out.set(`styles/${k}`, FAMILIES.includes(k) ? Object.keys(v as Fields) : v);
      // A family's own key holds its names in order; a name is encoded, as it may hold a '/'.
      if (FAMILIES.includes(k)) for (const [name, style] of Object.entries(v as Fields)) out.set(`styles/${k}/${encodeURIComponent(name)}`, style);
    }
  } else out.set(id, value);
  return out;
}

// A store as the map holds it, in an order every client builds alike: fields sorted, styles
// in their family's order, a style missing there (added by two at once) after it by name.
function assemble(id: string, side: Y.Map<unknown>): unknown {
  if (!SPLIT.has(id)) return side.get(id) ?? null;
  const own = new Map<string, unknown>();
  for (const [k, v] of side.entries()) if (k.startsWith(`${id}/`)) own.set(k.slice(id.length + 1), v);
  const fields = [...own.keys()].filter((k) => !k.includes('/')).sort();
  if (id === 'layout') return Object.fromEntries(fields.map((k) => [k, k === 'sections' ? sectionsIn(side) : own.get(k)]));
  const sheet: Fields = {};
  for (const k of [...FAMILIES.filter((f) => own.has(f)), ...fields.filter((f) => !FAMILIES.includes(f))]) {
    if (!FAMILIES.includes(k)) { sheet[k] = own.get(k); continue; }
    const names = [...own.keys()].filter((n) => n.startsWith(`${k}/`)).map((n) => decodeURIComponent(n.slice(k.length + 1)));
    const order = (own.get(k) as string[]).filter((n) => names.includes(n));
    const rest = names.filter((n) => !order.includes(n)).sort();
    sheet[k] = Object.fromEntries([...order, ...rest].map((n) => [n, own.get(`${k}/${encodeURIComponent(n)}`)]));
  }
  return { sheet };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export { Y, applyRemote, encodeState };

export type YjsUndo = {
  ydoc: Y.Doc; undoManager: Y.UndoManager; detach: () => void;
  /** Who writes the repairs after remote changes (yjsRepair.ts); alone, this client. */
  setRepairer: (repairs: () => boolean) => void;
  /** Puts every store the map holds into effect: a joiner's, after its start snapshot. */
  applyState: () => void;
  /** Puts into effect again each store whose entries mention `text`, as a picture they name came. */
  refresh: (text: string) => void;
  /** Hears when the shared doc stops fitting this editor (no edits, no writes) and fits again. */
  onPause: (fn: (paused: boolean) => void) => void;
  /** Hears when an edit held inside a repair not yet shared no longer fits and is dropped. */
  onDrop: (fn: () => void) => void;
  /** Hears when the note, box or cell being typed in was deleted by another client. */
  onGone: (fn: () => void) => void;
};

/**
 * How store values go into the map and come out (a session names pictures by key there);
 * `pack`'s `share` is false for values every client already has from the start file.
 */
export type StoreCodec = { pack(value: unknown, share: boolean): unknown; unpack(value: unknown): unknown };
const PLAIN: StoreCodec = { pack: (v) => v, unpack: (v) => v };

// The binding and the undo manager have one view, the editor's: a split or grid pane
// would take the binding over on mount and destroy both when it closes.
function editorViewOnly(plugin: Plugin): Plugin {
  const view = plugin.spec.view;
  if (view) plugin.spec.view = (v) => (isSplitPane(v) ? {} : view(v));
  return plugin;
}

/**
 * The sync plugin writes nothing while the document looks like a new one and never looked
 * otherwise, so a client does not write before it has the text. With shared text there, such
 * a document is an edit (all text deleted) and goes out; a view without one still writes nothing.
 */
function sharesEmptied(plugin: Plugin, binding: Binding, frag: Y.XmlFragment): Plugin {
  const view = plugin.spec.view!;
  plugin.spec.view = (v) => {
    const inner = view(v);
    return {
      ...inner,
      update(now, was) {
        inner.update?.(now, was);
        const { doc } = now.state, blank = doc.type.createAndFill();
        if (doc === was.doc || !frag.length || !blank || doc.content.findDiffStart(blank.content) !== null) return;
        const { addToHistory } = ySyncPluginKey.getState(now.state)!;
        // Nothing differs any more where the plugin wrote it itself.
        binding.mux(() => frag.doc!.transact((t) => {
          t.meta.set('addToHistory', addToHistory);
          binding._prosemirrorChanged(doc);
        }, ySyncPluginKey));
      },
    };
  };
  return plugin;
}

/**
 * The body's undo on Yjs: the text in the fragment `body`, the stores beside it (`StateStep`
 * ids) in the map `state`, both under one manager that only takes back this client's edits.
 */
export function attachYjsUndo(
  editor: Editor, ydoc = new Y.Doc(), codec = PLAIN, repairs: () => boolean = () => true,
): YjsUndo {
  const frag = ydoc.getXmlFragment('body');
  const side = ydoc.getMap('state');
  const packed = (id: string, value: unknown, share: boolean) => entries(id, codec.pack(value, share), side);
  // The sections as this client last had them, by which its steps count.
  const sectionsOf = (layout: unknown) => ((layout as Fields | undefined)?.sections ?? []) as SectionSet[];
  let sections = sectionsOf(stateValues().get('layout'));
  const allEntries = () => {
    const all = stateValues();
    sections = sectionsOf(all.get('layout'));
    return [...all].flatMap(([id, v]) => (id.startsWith('hf:') ? [[zoneEntry(sections, id), codec.pack(v, false)] as [string, unknown]] : [...packed(id, v, false)]));
  };
  // The client that brings the text brings every store too, entry by entry, before the
  // history starts: a first write of old values would cover another's new ones. A joiner
  // only learns the pictures its start file gave the stores.
  if (frag.length === 0) {
    prosemirrorToYXmlFragment(withMarks(editor.state.doc), frag);
    ydoc.transact(() => { for (const [k, e] of allEntries()) side.set(k, e); });
  } else for (const [, v] of stateValues()) codec.pack(v, false);
  const leaf = (name: string) => !!editor.schema.nodes[name]?.isLeaf;
  const authors = new Authors(ydoc);
  // The step being undone or redone, and the other's text it could not put back.
  let popping: StackItem | null = null;
  const moves = new Moves();
  const copies = new Copies(leaf);
  let pop: Pop | null = null;
  // Text this pop leaves in place: another client's, or any the step did not write (others moved it there).
  const theirs = (it: Y.Item) => (!pop ? authors.foreign(it) : pop.stay.has(it) || (!takes(it) && (!Y.isDeleted(pop.going, it.id) || authors.foreign(it))));
  const takes = (it: Y.Item) => !!pop && (pop.back.has(it) || (!!pop.again && Y.isDeleted(pop.again, it.id)));
  // What the popped step wrote, where later undos and redos put it back.
  let going: StackItem['insertions'] | null = null;
  // Where that ends, from an item's start on; `none` for an item it did not write.
  const goingTo = (it: Y.Item, none = Infinity) => {
    const r = going?.clients.get(it.id.client)?.find((d) => d.clock <= it.id.clock && it.id.clock < d.clock + d.len);
    return r ? r.clock + r.len : none;
  };
  let carried = false;
  let joined = new Set<Y.Item>();
  let lost: string[] | null = null;
  // All the step being popped deleted, also what it can no longer put back.
  let took: StackItem['deletions'] | null = null;
  const um = new Y.UndoManager([frag, side], {
    trackedOrigins: new Set([ySyncPluginKey, STATE_ORIGIN]),
    captureTransaction: (t) => t.meta.get('addToHistory') !== false,
    // What a layout rewrite made goes once the undo leaves it empty.
    deleteFilter: (item) => {
      if (!deletes(item)) return false;
      for (const p of madeEmptied(item, moves.made)) p.delete(ydoc._transaction!);
      // So does a columns section the step reached only through a join.
      for (let p = !pop ? null : (item.parent as Y.AbstractType<any>)._item; p; p = (p.parent as Y.AbstractType<any>)._item) {
        const type = (p.content as Y.ContentType).type;
        if (joined.has(p) && !p.deleted && type instanceof Y.XmlElement && type.nodeName === 'columns' && !holdsForeign(type, (it) => it !== item, leaf)) p.delete(ydoc._transaction!);
      }
      return true;
    },
  });
  const keeps = (it: Y.Item, foreign: (it: Y.Item) => boolean) => it.content instanceof Y.ContentType && it.content.type instanceof Y.XmlElement && keepsNote(it.content.type, frag, foreign, leaf);
  // Whether an undo or redo deletes `item`: only this client's own text and what holds nothing else.
  function deletes(item: Y.Item): boolean {
    if (pop && !carried) {
      const t = ydoc._transaction!;
      carried = true;
      carryAlong(t, pop, authors.copied);
      moveParted(t, pop, authors.copied);
      moveFilled(t, pop, authors.copied);
      moveSplit(t, pop, authors.copied);
      moveTurned(t, pop, authors.copied);
      keepAttributes(t, pop);
    }
    if (pop?.stay.has(item)) return false;
    // A copy goes once its original is back, else it stays as the only one there is.
    const src = pop && originOf(ydoc._transaction!, pop, item);
    if (src) {
      if (isBack(ydoc._transaction!, src)) return true;
      pop!.stay.add(item, true);
      if (authors.foreign(src)) authors.adopt(item);
      return false;
    }
    // The attributes an element was made with go with it, or stay as it does.
    const holder = item.parentSub !== null && (item.parent as Y.AbstractType<any>)._item;
    if (holder && goingTo(holder, 0)) return false;
    if (!(item.content instanceof Y.ContentType)) {
      // Yjs merges what one client wrote side by side; only the step's own part goes.
      const end = goingTo(item);
      if (end < item.id.clock + item.length) Y.getItemCleanStart(ydoc._transaction!, Y.createID(item.id.client, end));
      if (takes(item)) return true;
      if (authors.foreign(item)) return false;
      if (!(item.content instanceof Y.ContentString)) return true;
      // The step's copy of another's text it could not put back (the part after an inline
      // node or Enter it put in) stays, as the other's from now on.
      const str = item.content.str;
      lost ??= took ? unrestored(ydoc, took, authors.foreign) : [];
      const whole = lost.findIndex((run) => run.includes(str));
      if (whole < 0) {
        // Written in one piece with this client's own: only that part stays, once.
        const n = lost.findIndex((run) => str.includes(run));
        if (n < 0) return true;
        const [run] = lost.splice(n, 1), at = str.indexOf(run), t = ydoc._transaction!;
        const cut = (off: number) => Y.getItemCleanStart(t, Y.createID(item.id.client, item.id.clock + off));
        const behind = at + run.length < str.length ? cut(at + run.length) : null;
        const part = at ? cut(at) : item;
        authors.adopt(part);
        if (behind && deletes(behind)) behind.delete(t);
        return part !== item && deletes(item);
      }
      const off = lost[whole].indexOf(str);
      lost.splice(whole, 1, ...[lost[whole].slice(0, off), lost[whole].slice(off + str.length)].filter(Boolean));
      authors.adopt(item);
      return false;
    }
    const type = item.content.type;
    if (joined.has(item)) return false;
    if (holdsForeign(type, theirs, leaf, (it) => keeps(it, theirs)) || keeps(item, theirs)) {
      keptNow.push(item);
      return false;
    }
    const parents = emptied(item, editor.schema);
    for (const p of parents ?? []) p.delete(ydoc._transaction!);
    return !!parents;
  }

  // A write outside the history that moved text (the columns flow, a repair): this client's
  // own joins the step last added (yjsMoves.ts); the rescue's, a settled square's and another
  // client's are linked.
  let current: StackItem | null = null;
  // The step the transaction just over made or added to.
  let fresh: StackItem | null = null;
  let rescuing = false;
  // Whether the body's last change, a rewrite aside, was this client's.
  let lastOwn = true;
  // Elements a pop kept only for another's text, by the step it made: once that client takes
  // its text out and drops them (its rescue), the step restores them as if it had deleted them.
  const kept = new WeakMap<Y.Item, StackItem>();
  let keptNow: Y.Item[] = [];
  const restoreDropped = (t: Y.Transaction) => Y.iterateDeletedStructs(t, t.deleteSet, (s) => {
    const step = s instanceof Y.Item ? kept.get(s) : undefined;
    if (step && (um.undoStack.includes(step) || um.redoStack.includes(step))) addDeleted(step, s as Y.Item);
  });
  // What undos and redos could not put back as another client had taken its element out, by
  // the step each made: it goes in once that element comes back.
  let waiting: { items: Homeless; step: StackItem | null }[] = [];
  let returning = false;
  const bringBack = () => {
    returning = false;
    if (editor.isDestroyed) return;
    ydoc.transact((t) => {
      waiting = waiting.filter((w) => {
        const from = Y.getState(ydoc.store, ydoc.clientID);
        const gone = Y.mergeDeleteSets([t.deleteSet]);
        w.items = bringHome(t, w.items, authors.copied, (id) => anchored(frag, id, null));
        // The step takes it along: popped again, it goes as it came.
        if (w.step) {
          const len = Y.getState(ydoc.store, ydoc.clientID) - from, ds = Y.createDeleteSet();
          if (len) ds.clients.set(ydoc.clientID, [{ clock: from, len } as never]);
          w.step.insertions = Y.mergeDeleteSets([w.step.insertions, ds]);
          Y.iterateDeletedStructs(t, t.deleteSet, (s) => { if (s instanceof Y.Item && !Y.isDeleted(gone, s.id)) addDeleted(w.step!, s); });
        }
        return w.items.back.clients.size > 0;
      });
    }, RETURN_ORIGIN);
  };
  // Copies written again outside the steps that made them.
  const movedOn = (runs: Copy[]) => { for (const step of [...um.undoStack, ...um.redoStack]) copies.add(step, runs, ydoc.store); };
  // What this client's undos and redos wrote, whoever's text: only this client can move it on
  // where another's change made meanwhile takes its block away.
  const putBack = Y.createDeleteSet();
  // What theirs wrote, for the same reason: that client moves it on, also this one's text.
  let theyPutBack = Y.createDeleteSet();
  // The elements this client's undos and redos deleted.
  const takenBack = new WeakSet<Y.Item>();
  const linkLayout = (t: Y.Transaction) => {
    if (editor.isDestroyed) return;
    if (t.origin === um) Y.iterateDeletedStructs(t, t.deleteSet, (s) => { if (s instanceof Y.Item && s.content instanceof Y.ContentType) takenBack.add(s); });
    if (t.origin === um) {
      const me = ydoc.clientID, clock = t.beforeState.get(me) ?? 0, len = (t.afterState.get(me) ?? 0) - clock;
      const ranges = putBack.clients.get(me) ?? [];
      if (len) putBack.clients.set(me, ranges);
      if (len) ranges.push({ clock, len } as never);
      if (popping) moves.restored(t, popping.deletions);
    }
    const body = t.changedParentTypes.has(frag as unknown as Y.AbstractType<Y.YEvent<any>>);
    if (!t.local) {
      // The repairer's filling after this client's undo is a part of it, as its own would be.
      const fills = body && lastOwn && !!current && (um.undoStack.at(-1) === current || um.redoStack.at(-1) === current) && addsFill(t, true);
      if (fills) joinStep(current!, t);
      else if (body) lastOwn = false;
      if (body) touch(t);
      restoreDropped(t);
      if (body && waiting.length && !returning) { returning = true; queueMicrotask(bringBack); }
    } else if (t.origin === um || (!rescuing && t.meta.get('addToHistory') !== false)) {
      if (body) lastOwn = true;
      if (pop) touch(t);
      if (fresh && popping) notePop(t, pop ? [...movedBack(t.doc.store, pop), ...pop.along] : copies.returned(t, popping), popping, fresh, copies);
      else if (body && fresh) copies.add(fresh, linkMoves(t, frag, leaf, null, authors.copied), ydoc.store, t);
      if (fresh && popping) turnFormats(popping, fresh);
      else if (fresh) noteFormats(t, fresh);
      if (fresh) made(fresh, !!pop, t);
      fresh = null;
      return;
    } else if (!rescuing && t.origin !== ySyncPluginKey && t.origin !== REPAIR_ORIGIN) return;
    // Another client's is linked by now (`linkRemote`). A rewrite after this client's own change
    // joins its step; one after another's or after an undo is linked, as steps before that one need it too.
    if (!t.local) return;
    if (rescuing || !lastOwn) touch(t);
    const joins = !rescuing && lastOwn && current && (um.undoStack.at(-1) === current || um.redoStack.at(-1) === current);
    if (joins && addsFill(t, false)) return joinStep(current!, t);
    const own = joins && (um.undoStack.at(-1) === current || !repaired(current!));
    if (own) {
      const runs = linkMoves(t, frag, leaf, null, authors.copied);
      if (runs.length) {
        joinStep(current!, t);
        copies.add(current!, runs, ydoc.store, t);
      }
    } else if (!own) linkMoves(t, frag, leaf, moves, authors.copied);
  };
  // Before the redraw, so the caret and the last range follow text moved by an Enter or a join.
  // Letters others deleted from a block that stayed.
  let theyTook = Y.createDeleteSet();
  const linkRemote = (t: Y.Transaction) => {
    if (t.local || editor.isDestroyed) return;
    const back = Y.createDeleteSet();
    linkRestored(t, takenBack, (it, to, len) => {
      back.clients.set(to.client, [...(back.clients.get(to.client) ?? []), { clock: to.clock, len } as never]);
      authors.copied(it, to, len);
    }, (el) => Y.mergeDeleteSets([theyTook, ...waiting.map((w) => w.items.back), ...[...um.undoStack, ...um.redoStack].map((s) => s.deletions)].filter((ds) => !Y.isDeleted(ds, el.id))));
    if (back.clients.size) theyPutBack = Y.mergeDeleteSets([theyPutBack, back]);
    linkMoves(t, frag, leaf, moves, authors.copied);
    const alone = keepOwn(t);
    if (alone.clients.size) theyTook = Y.mergeDeleteSets([theyTook, alone]);
  };
  ydoc.on('beforeObserverCalls', linkRemote);
  ydoc.on('afterTransaction', linkLayout);

  // y-tiptap's undo plugin destroys the manager whenever the plugin views rebuild, which
  // any later `registerPlugin` does (the session's cursors); it lives until `detach`.
  const destroy = um.destroy.bind(um);
  um.destroy = () => {};
  // The delete filter learns which step is popped (Yjs names it only after the deletions).
  for (const run of ['undo', 'redo'] as const) {
    const f = um[run].bind(um);
    um[run] = () => {
      // Its steps reach the editor as the session's own and pass Restrict Editing's filter.
      if (restrictionMode()) return null;
      const stack = run === 'undo' ? um.undoStack : um.redoStack;
      keptNow = [];
      fresh = null;
      const noPlace: Homeless[] = [];
      // Planned as Yjs takes a step, inside its transaction, so the step it makes takes these
      // restores along; one that changes nothing any more is passed over for the next.
      stack.pop = () => {
        const step = Array.prototype.pop.call(stack) as StackItem | undefined, t = ydoc._transaction!;
        popping = step ?? null;
        lost = null;
        carried = false;
        if (!step) return step;
        // A step popped again takes along what waited for it.
        waiting = waiting.filter((w) => w.step !== step);
        const waits = [...noPlace, ...waiting.map((x) => x.items)];
        for (const w of waits) forget(t, w, step, copies);
        joined = alignLinks(t, step.insertions, moves);
        // One nobody else's change reached goes Yjs's way.
        pop = reached(t, step, authors.foreign) ? planPop(t, step, copies, (it) => keeps(it, authors.foreign), waits) : null;
        pop?.marks.push(...unchanged(t, step));
        going = pop?.going ?? written(t, step.insertions);
        alignBeside(t, step.deletions);
        if (pop) placeRestored(t, step, pop);
        else restoreCopies(t, step);
        took = dropLost(t, step);
        const wait = homeless(t, step, took, pop, copies);
        if (wait) noPlace.push(wait);
        return step;
      };
      try {
        const out = f();
        if (out && current) for (const it of keptNow) kept.set(it, current);
        for (const items of noPlace) waiting.push({ items, step: out ? current : null });
        return out;
      } finally {
        delete (stack as { pop?: unknown }).pop; popping = null; pop = null; going = null; lost = null; took = null; joined = new Set();
        // The next edit opens a step of its own, however soon it comes: one reaching over an
        // undo would hold the text before it and its restored copy, and put both back.
        stop(); prev = null; composition = null;
      }
    };
  }

  // Yjs names the step it took back, null where it changed nothing, once it has put back and
  // deleted all: the marks on text another client moved follow in the same transaction.
  let taken: StackItem | null = null;
  Object.defineProperty(um, 'currStackItem', {
    configurable: true, get: () => taken,
    set: (step: StackItem | null) => {
      taken = step;
      const t = ydoc._transaction;
      if (!t || !popping || !pop) return;
      const kept = keepFormats(t, pop.marks), carried = carryFormats(t, popping);
      if (kept || carried) taken = popping;
    },
  });

  // Labels ride the stack items; one moved to the other stack keeps its own.
  let label = 'Edit';
  let moving: string | null = null;
  um.on('stack-item-updated', ({ stackItem }: { stackItem: StackItem }) => { current = fresh = stackItem; });
  um.on('stack-item-added', ({ stackItem }: { stackItem: Y.UndoManager['undoStack'][number] }) => {
    current = fresh = stackItem;
    if (!stackItem.meta.has('label')) stackItem.meta.set('label', um.undoing || um.redoing ? (moving ?? 'Edit') : label);
    syncHistoryLog();
  });
  um.on('stack-item-popped', ({ stackItem }: { stackItem: Y.UndoManager['undoStack'][number] }) => {
    authors.restored(stackItem.deletions);
    moving = (stackItem.meta.get('label') as string | undefined) ?? 'Edit';
    syncHistoryLog();
  });
  um.on('stack-cleared', () => {
    keepSteps(ydoc._transaction!, [...um.undoStack, ...um.redoStack]);
    syncHistoryLog();
  });

  // Steps are grouped as the history groups them: an edit away from the last one, or after
  // a pause, opens a new step; one composition (an image dragged along) stays one. Only
  // these rules end a step, not y-tiptap's stop on every edit outside the history.
  const stop = um.stopCapturing.bind(um);
  um.stopCapturing = () => {};
  let composition: unknown = null;
  let prev: number[] | null = null;
  // A redraw replaces every block an update touched, so `prev` is carried over it as shared
  // positions, read before the update as y-tiptap reads the caret; over an undo it is not.
  let shared: Y.RelativePosition[] | null = null;
  const share = (t: Y.Transaction) => {
    shared = null;
    if (!prev || t.origin === um || t.origin === ySyncPluginKey) return;
    try { shared = prev.map((p) => absolutePositionToRelativePosition(p, frag, binding.mapping)); } catch { /* inside a repair not yet shared */ }
  };
  const redrawn = (rel: Y.RelativePosition[]): number[] => {
    const at = rel.map((r) => relativePositionToAbsolutePosition(ydoc, frag, r, binding.mapping));
    return at.flatMap((from, i) => {
      const to = at[i + 1];
      return i % 2 || from === null || to === null || from > to ? [] : [from, to];
    });
  };
  const tracked = (tr: Transaction) => !tr.getMeta(ySyncPluginKey) && tr.getMeta(STATE_RESTORED) !== true && tr.getMeta('addToHistory') !== false;
  const before = ({ transaction: tr, nextState }: { transaction: Transaction; nextState: EditorState }) => {
    rescuing = !!tr.getMeta(RESCUED) || !!tr.getMeta(SETTLED);
    // One a filter turned down is no edit: what comes in its place (a recorded change) is.
    if (!tr.docChanged || !tracked(tr) || nextState === editor.state) return;
    // y-tiptap shares an edit with what it appends in one go, under the last one's flag: a
    // recount after it (a caption's number, a table formula) must not take it off the history.
    const sync = ySyncPluginKey.getState(nextState);
    if (sync) sync.addToHistory = true;
    label = describeTransaction(tr);
    const c = tr.getMeta('composition') ?? null;
    // What follows an edit once it is laid out (groupBox.ts) belongs to that edit.
    if (tr.getMeta('appendedTransaction') || (c !== null && c === composition)) um.lastChange = Date.now();
    else if (!adjacent(tr, prev)) stop();
    composition = c;
  };
  const track = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }) => {
    rescuing = false;
    if (transaction.docChanged && tracked(transaction)) prev = rangesFor(transaction);
    // The rescue takes the caret along with the word being typed: typing goes on there.
    else if (transaction.getMeta(RESCUED) && transaction.selectionSet) prev = rangesFor(transaction);
    else if (transaction.docChanged) prev = shared && transaction.getMeta(ySyncPluginKey) ? redrawn(shared) : mapRanges(prev, transaction);
    for (const t of appendedTransactions) prev = mapRanges(prev, t);
  };

  // A store change beside the text goes into the map, only the entries it changed; on its
  // own it is a step of its own, beside a text change it joins that one (a renamed style
  // and its paragraphs).
  const mirror = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }) => {
    const trs = [transaction, ...appendedTransactions];
    if (trs.some((t) => t.getMeta(STATE_RESTORED) === true || t.getMeta(ySyncPluginKey))) return;
    const steps = trs.flatMap((t) => t.steps.filter((s): s is StateStep => s instanceof StateStep));
    if (!steps.length) return;
    const alone = !trs.some((t) => t.docChanged);
    const layouts = steps.filter((s) => s.id === 'layout'), zones = steps.filter((s) => s.id.startsWith('hf:'));
    const was = layouts.length ? sectionsOf(layouts[0].from) : sections, now = layouts.length ? sectionsOf(layouts[layouts.length - 1].to) : sections;
    const keyOf = (s: StateStep) => (s.id.startsWith('hf:') ? zoneEntry(was, s.id) : s.id);
    // A zone the map has not seen yet gets its old value first, outside the history.
    ydoc.transact(() => { for (const s of steps) if (!SPLIT.has(s.id) && !side.has(keyOf(s))) side.set(keyOf(s), codec.pack(s.from, false)); });
    const puts = zoneWrites(side, was, now, zones, (v) => codec.pack(v, true));
    sections = now;
    if (alone) stop();
    ydoc.transact(() => {
      for (const [k, v] of puts) side.set(k, v);
      for (const s of steps) {
        if (s.id.startsWith('hf:')) continue;
        const from = packed(s.id, s.from, false), to = packed(s.id, s.to, true);
        for (const [k, v] of to) if ((!from.has(k) || !same(from.get(k), v)) && !(side.has(k) && same(side.get(k), v))) side.set(k, v);
        for (const k of from.keys()) if (!to.has(k) && side.has(k)) side.delete(k);
      }
    }, STATE_ORIGIN);
    if (alone) { stop(); prev = []; }
    // A reply's Undo wrote whole stores back; what others changed in them since stays.
    if (trs.some((t) => t.getMeta(STATE_RESTORED))) apply(steps.map((s) => (s.id.startsWith('hf:') ? zoneEntry(now, s.id) : s.id === 'layout' ? SECTIONS : s.id)));
  };

  // What an undo or another author put back in the map reaches the stores as a body
  // transaction of `StateStep`s, a whole store each, which their own listeners apply.
  const apply = (keys: Iterable<string>, theirs = false) => {
    const tr = editor.state.tr.setMeta(STATE_RESTORED, true).setMeta(STATE_THEIRS, theirs).setMeta('addToHistory', false);
    const all = [...keys], ids = new Set(all.map(storeOf));
    for (const id of ids) if (!id.startsWith('hf:')) tr.step(new StateStep(id, null, codec.unpack(assemble(id, side))));
    // Sections put in, taken out or linked: the zones the app holds by index move with them.
    const values = all.some((k) => k.startsWith(SECTIONS)) ? stateValues() : null;
    const held = values && { sets: sectionsOf(values.get('layout')), zone: (id: string) => values.get(id) };
    for (const [id, v] of zonesFrom(side, all, held, codec.unpack)) tr.step(new StateStep(id, null, v));
    if (values) sections = sectionsIn(side);
    if (tr.steps.length) editor.view.dispatch(tr);
  };
  const restore = (ev: Y.YMapEvent<unknown>, t: Y.Transaction) => {
    if (t.origin === STATE_ORIGIN || (t.local && t.origin !== um)) return;
    // One's own change still gathering goes into the map first, so both authors' entries
    // stay; its write is a transaction of its own, which Yjs runs after this observer.
    // So does a zone's open edit, before its section counts otherwise. The body is not drawn
    // anew yet: the binding would write what the update deleted there back (its mutex).
    if (!t.local) binding.mux(() => {
      for (const id of new Set([...ev.keysChanged].map(storeOf))) commitState(id);
      if ([...ev.keysChanged].some((k) => k.startsWith(SECTIONS))) flushPending();
    });
    // The body's observer redraws the document after this one; dispatching earlier would make
    // the binding write the document as drawn before the update back over it.
    const keys = [...ev.keysChanged];
    const after = (done: Y.Transaction) => {
      if (done !== t) return;
      ydoc.off('afterTransaction', after);
      apply(keys, !t.local);
    };
    ydoc.on('afterTransaction', after);
  };

  const backend: UndoBackend = {
    run(dir, _state, dispatch, tr) {
      const stack = dir === 'undo' ? um.undoStack : um.redoStack;
      if (!dispatch) return stack.length > 0;
      // The manager dispatches its own transaction; the command's own must not follow.
      tr?.setMeta('preventDispatch', true);
      if (!stack.length) return false;
      const before = editor.state;
      um[dir]();
      // As the history does, a step that changed the text or moved the caret shows it, also
      // out of view, where y-tiptap scrolls only to a caret already shown; one restoring a
      // side store (a header, the page setup) or the layout (columns) keeps the view.
      if (changesText(before, editor.state)) editor.view.dispatch(editor.state.tr.scrollIntoView());
      return true;
    },
    depths: () => ({ undo: um.undoStack.length, redo: um.redoStack.length }),
    isUndoRedo: (tr) => isHistoryTransaction(tr) || !!tr.getMeta(STATE_RESTORED)
      || !!(tr.getMeta(ySyncPluginKey) as { isUndoRedoOperation?: boolean } | undefined)?.isUndoRedoOperation,
    closeGroup: () => stop(),
    labels: () => ({
      undo: um.undoStack.map((s) => (s.meta.get('label') as string | undefined) ?? 'Edit'),
      redo: um.redoStack.map((s) => (s.meta.get('label') as string | undefined) ?? 'Edit'),
    }),
    reset: () => { um.clear(); prev = null; },
    opened: () => ydoc.transact(() => {
      const now = new Map(allEntries());
      for (const k of [...side.keys()]) if (!now.has(k)) side.delete(k);
      for (const [k, v] of now) if (!side.has(k) || !same(side.get(k), v)) side.set(k, v);
    }),
  };

  editor.unregisterPlugin('history');
  // Shared content that does not fit the schema pauses editing and writing, instead of
  // y-tiptap deleting it from the shared doc; it resumes with an update that fits.
  let heard: (paused: boolean) => void = () => {};
  const paused = (e: Error | null) => {
    if (e) console.error('collab: paused,', e.message);
    else console.info('collab: resumed');
    heard(!!e);
  };
  let invalid: (e: Error) => void = paused;
  const sync = ySyncPlugin(frag, { onInvalidContent: (e) => invalid(e) });
  const binding = bindingOf(sync);
  editorViewOnly(sharesEmptied(sync, binding, frag));
  let dropped: () => void = () => {}, gone: () => void = () => {};
  const repair = attachRepair(editor, ydoc, binding, paused, () => dropped(), () => gone());
  invalid = repair.pause;
  repair.setRepairer(repairs);
  let mayRepair = repairs;
  const formulas = attachFormulas(editor, ydoc, frag, () => mayRepair());
  editor.registerPlugin(formulas.plugin, (p, ps) => [p, ...ps]);
  editor.registerPlugin(repair.plugin, (p, ps) => [p, ...ps]);
  for (const run of ['undo', 'redo'] as const) {
    const f = um[run];
    um[run] = () => formulas.undo(f);
  }
  editor.registerPlugin(sync);
  const detachRescue = attachRescue(editor, ydoc, binding, um, (it) => (authors.foreign(it) || Y.isDeleted(theyPutBack, it.id)) && !Y.isDeleted(putBack, it.id), movedOn);
  editor.registerPlugin(editorViewOnly(yUndoPlugin({ undoManager: um })));
  editor.on('beforeTransaction', before);
  editor.on('transaction', mirror);
  editor.on('transaction', track);
  ydoc.on('beforeTransaction', share);
  side.observe(restore);
  setUndoBackend(backend);
  resetHistoryLog();

  return {
    ydoc, undoManager: um,
    setRepairer(fn) { mayRepair = fn; repair.setRepairer(fn); formulas.repair(); },
    onPause: (fn) => { heard = fn; },
    onDrop: (fn) => { dropped = fn; },
    onGone: (fn) => { gone = fn; },
    applyState: () => apply([...side.keys()]),
    refresh(text) {
      const keys = [...side.entries()].filter(([, v]) => JSON.stringify(v).includes(text)).map(([k]) => k);
      // An open zone's own edits go into the map first, so the refresh keeps them.
      flushPending();
      apply(keys);
    },
    detach() {
      repair.detach();
      formulas.detach();
      detachRescue();
      side.unobserve(restore);
      ydoc.off('beforeObserverCalls', linkRemote);
      ydoc.off('afterTransaction', linkLayout);
      ydoc.off('beforeTransaction', share);
      editor.off('beforeTransaction', before);
      editor.off('transaction', mirror);
      editor.off('transaction', track);
      // Together: the undo plugin's view needs the sync plugin while the views rebuild.
      editor.unregisterPlugin([yUndoPluginKey, ySyncPluginKey, repairKey, formulas.key]);
      editor.registerPlugin(history({ depth: 100, newGroupDelay: 500 }));
      setUndoBackend(pmUndo);
      destroy();
      resetHistoryLog();
    },
  };
}
