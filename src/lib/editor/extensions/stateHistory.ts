// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { history, undoDepth } from '@tiptap/pm/history';
import { Plugin, type Transaction } from '@tiptap/pm/state';
import { Step, StepMap, StepResult } from '@tiptap/pm/transform';
import { untrack } from 'svelte';
import { isUndoRedo } from '../undo';
import { repeatLast } from '../repeat';

// A change to what the document holds beside its text, carried on the body's undo stack:
// the value before and after, under an id ("hf:section:zoneKey" for a header/footer,
// a watched store's id otherwise). It leaves the body untouched and maps no position, so the
// body's plugins see nothing and the history keeps it a group of its own.
export class StateStep extends Step {
  constructor(readonly id: string, readonly from: unknown, readonly to: unknown) {
    super();
  }
  apply(doc: PMNode) { return StepResult.ok(doc); }
  invert() { return new StateStep(this.id, this.to, this.from); }
  getMap() { return StepMap.empty; }
  map() { return this; }
  toJSON() { return { stepType: 'state', id: this.id, from: this.from, to: this.to }; }
}

export function pushState(body: Editor, id: string, from: unknown, to: unknown): void {
  body.view.dispatch(body.state.tr.step(new StateStep(id, from, to)));
}

// Bumped whenever the body's history starts afresh (a document loaded): a change begun
// before it must not land on the new document's stack.
let epoch = 0;
export function resetStateHistory(): void { epoch++; }
export function historyEpoch(): number { return epoch; }

// Changes still being gathered into one step; every undo or redo lands them first.
const pending = new Set<() => void>();
export function addPending(commit: () => void): void { pending.add(commit); }
export function removePending(commit: () => void): void { pending.delete(commit); }
export function flushPending(): void { for (const commit of pending) commit(); }

// Ctrl+Y with nothing to redo repeats the last action, as in Word.
const undoKeys = (run: (dir: 'undo' | 'redo') => boolean, repeat: () => boolean) => ({
  'Mod-z': () => run('undo'),
  'Shift-Mod-z': () => run('redo'),
  'Mod-y': () => run('redo') || repeat(),
  'Mod-я': () => run('undo'),
  'Shift-Mod-я': () => run('redo'),
});

type Fields = Record<string, unknown>;
type Watch = {
  id: string;
  read: () => Fields;
  json: (v: Fields) => string;
  write: (v: Fields) => void;
  // What the text changes with the store, in the same undo step.
  along?: (tr: Transaction, from: Fields, to: Fields) => void;
  body: () => Editor | null;
  base: string;
  seen: unknown[];
  from: string | null;
  epoch: number;
  timer?: ReturnType<typeof setTimeout>;
};
const watches = new Map<string, Watch>();

// While this holds, a watched store goes back to what it was, whichever control wrote it.
let held: () => boolean = () => false;
export function holdStates(when: () => boolean): void { held = when; }

// A store beside the text, put on the body's stack: `read` gives its values as they are
// (references, so a change shows without serializing), `toJSON` what a step keeps of them.
export function watchState(id: string, body: () => Editor | null, read: () => Fields, write: (v: Fields) => void, toJSON: (v: Fields) => unknown = (v) => v, along?: Watch['along']): Watch {
  const json = (v: Fields) => JSON.stringify(toJSON(v));
  const fields = untrack(read);
  const w: Watch = { id, read, json, write, along, body, base: json(fields), seen: Object.values(fields), from: null, epoch };
  watches.set(id, w);
  addPending(() => commitWatch(w));
  return w;
}

// Every header and footer zone by its id (`hf:<section>:<key>`), whose steps the zone editor writes.
let zones: () => [string, unknown][] = () => [];
export function shareZoneValues(fn: () => [string, unknown][]): void { zones = fn; }

// Each store's value as its steps carry it, by id: what a shared session starts from. A zone
// left out would reach a joiner only as the start file has it, without its pictures.
export function stateValues(): Map<string, unknown> {
  return new Map([
    ...[...watches.values()].map((w): [string, unknown] => [w.id, JSON.parse(w.json(untrack(w.read)))]),
    ...untrack(zones).map(([id, doc]): [string, unknown] => [id, doc ? JSON.parse(JSON.stringify(doc)) : null]),
  ]);
}

// Called from an effect, so it re-runs on any change to what `read` reaches. Changes
// gather for half a second into one step, so a value typed live is one step.
export function noteState(w: Watch): void {
  const fields = w.read();
  const now = w.json(fields);
  untrack(() => {
    w.seen = Object.values(fields);
    if (now === w.base) return;
    if (held()) return void w.write(JSON.parse(w.base));
    if (w.from === null) {
      w.from = w.base;
      w.epoch = epoch;
    }
    w.base = now;
    clearTimeout(w.timer);
    w.timer = setTimeout(() => commitWatch(w), 500);
  });
}

// A document just put in front of the reader brings its own values; that is no edit.
export function rebaseStates(): void {
  for (const w of watches.values()) {
    const fields = untrack(w.read);
    w.base = w.json(fields);
    w.seen = Object.values(fields);
    if (w.epoch !== epoch) w.from = null;
  }
}

// Lands a store's waiting change as its own step: another author's value arriving for it
// must not cover it, and the step must not take that value as this client's.
export function commitState(id: string): void {
  const w = watches.get(id);
  if (w) commitWatch(w);
}

function commitWatch(w: Watch): void {
  clearTimeout(w.timer);
  const from = w.from;
  w.from = null;
  const ed = w.body();
  if (from === null || from === w.base || w.epoch !== epoch || !ed || ed.isDestroyed) return;
  const was = JSON.parse(from), is = JSON.parse(w.base), tr = ed.state.tr.step(new StateStep(w.id, was, is));
  w.along?.(tr, was, is);
  ed.view.dispatch(tr);
}

const sameRefs = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The watched stores' changes not yet on the stack, as steps for a transaction that
 *  rides the text change they belong to (an appended one). */
export function takeStateSteps(): StateStep[] {
  const out: StateStep[] = [];
  for (const w of watches.values()) {
    if (w.from !== null) continue;
    const fields = untrack(w.read);
    const refs = Object.values(fields);
    if (sameRefs(refs, w.seen)) continue;
    w.seen = refs;
    const now = w.json(fields);
    if (now === w.base) continue;
    out.push(new StateStep(w.id, JSON.parse(w.base), JSON.parse(now)));
    w.base = now;
  }
  return out;
}

/** Puts what a control just wrote to the watched stores on the stack at once, as one undo
 *  step; `flushPending` before writing keeps earlier changes out of it. */
export function landStates(): void {
  const steps = takeStateSteps(), body = watches.get(steps[0]?.id)?.body();
  if (!body || body.isDestroyed) return;
  const tr = body.state.tr;
  for (const step of steps) tr.step(step);
  body.view.dispatch(tr);
}

// The body's undo keys, ahead of UndoRedo's: pending changes land before the step back.
// Typing lands them first too, and a store set in the same task as a text change (a
// renamed style and its retagged paragraphs) joins that change's step.
export const StateHistory = Extension.create({
  name: 'stateHistory',
  priority: 101,

  addProseMirrorPlugins() {
    const flush = () => { flushPending(); return false; };
    return [new Plugin({
      props: { handleDOMEvents: { keydown: flush, beforeinput: flush, paste: flush, drop: flush } },
      appendTransaction(trs, _old, state) {
        if (!trs.some((tr) => tr.docChanged && tr.getMeta('addToHistory') !== false && !isUndoRedo(tr))) return null;
        const steps = takeStateSteps();
        if (!steps.length) return null;
        const out = state.tr;
        for (const step of steps) out.step(step);
        return out;
      },
    })];
  },

  onTransaction({ transaction: tr }) {
    if (!isUndoRedo(tr)) return;
    for (const step of tr.steps) {
      const w = step instanceof StateStep ? watches.get(step.id) : undefined;
      if (!w) continue;
      w.write((step as StateStep).to as Fields);
      const fields = untrack(w.read);
      w.base = w.json(fields);
      w.seen = Object.values(fields);
    }
  },

  addKeyboardShortcuts() {
    return undoKeys((dir) => {
      flushPending();
      return this.editor.commands[dir]();
    }, () => repeatLast(this.editor));
  },
});

type Options = { body: () => Editor | null; id: string | (() => string) };
type Storage = { from: PMNode | null; epoch: number; depth: number; flush: () => void };

// The live zone editor's undo: one history for the whole document, as in both word
// processors. The zone's own history only groups its edits (same rules as the body's);
// each finished group lands on the body's stack, and undo/redo run there.
export const ZoneHistory = Extension.create<Options, Storage>({
  name: 'zoneHistory',

  addOptions() {
    return { body: () => null, id: '' };
  },

  addStorage() {
    return { from: null, epoch: 0, depth: 0, flush: () => {} };
  },

  addProseMirrorPlugins() {
    return [history()];
  },

  onTransaction({ transaction: tr, appendedTransactions }) {
    // An appended transaction can be the only change (a caret's bold written into an empty
    // block's paragraph mark), so the batch counts, from the root's document on.
    if (tr.getMeta('addToHistory') === false || ![tr, ...appendedTransactions].some((t) => t.docChanged)) return;
    const s = this.storage;
    // A new group closes the last; past the zone history's depth groups simply merge.
    const depth = undoDepth(this.editor.state);
    if (depth > s.depth) commit(this.options, s, tr.before);
    s.depth = depth;
    if (!s.from) {
      s.from = tr.before;
      s.epoch = epoch;
      s.flush = () => commit(this.options, s, this.editor.state.doc);
      addPending(s.flush);
    }
  },

  onDestroy() {
    this.storage.flush();
  },

  addCommands() {
    const run = (dir: 'undo' | 'redo') => () => ({ dispatch, tr }: { dispatch?: unknown; tr: Transaction }) => {
      const body = this.options.body();
      // Pending zone edits are an undo step, and once committed they end the redo branch.
      if (!dispatch) return dir === 'undo' ? !!this.storage.from || !!body?.can().undo() : !this.storage.from && !!body?.can().redo();
      // The body's step puts this zone's content back itself, under this command's own transaction.
      tr.setMeta('preventDispatch', true);
      flushPending();
      return !!body?.commands[dir]();
    };
    return { undo: run('undo'), redo: run('redo') };
  },

  addKeyboardShortcuts() {
    return undoKeys((dir) => this.editor.commands[dir](), () => repeatLast(this.editor));
  },
});

// A document loaded since the group began has a history of its own; it is not added there.
function commit({ body, id }: Options, s: Storage, to: PMNode): void {
  const from = s.from;
  s.from = null;
  removePending(s.flush);
  const ed = body();
  if (!from || !ed || ed.isDestroyed || s.epoch !== epoch || from.eq(to)) return;
  pushState(ed, typeof id === 'string' ? id : id(), from.toJSON(), to.toJSON());
}
