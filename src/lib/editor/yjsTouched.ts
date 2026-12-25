// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import * as Y from 'yjs';

// Which blocks another client's change reached, and when. Undo, redo and typing leave Yjs's
// own way (yjsRestore.ts, yjsRedo.ts) only there. Told by the transaction, never by client ids:
// those change with a rejoin, and an undo writes another's text again under this client's.

type Step = Y.UndoManager['undoStack'][number];
let now = 0;
const last = new WeakMap<Y.Item, number>();
const since = new WeakMap<Step, number>();

// The block an item stands for or in; null for the side stores.
function blockOf(it: Y.Item): Y.Item | null {
  let x: Y.Item | null = it;
  while (x && !(x.content instanceof Y.ContentType && x.content.type instanceof Y.XmlElement)) x = (x.parent as Y.AbstractType<any>)._item;
  return x;
}

/** Marks every block a transaction wrote in or deleted from. */
export function touch(tr: Y.Transaction): void {
  const at = ++now;
  const mark = (s: Y.Item | Y.GC) => {
    const block = s instanceof Y.Item && s.parent ? blockOf(s) : null;
    if (block) last.set(block, at);
    // An element put in or taken out reaches the block it stands in as well.
    const box = block === s && (s as Y.Item).parentSub === null ? (block!.parent as Y.AbstractType<any>)._item : null;
    if (box) last.set(box, at);
  };
  tr.afterState.forEach((clock, client) => {
    const from = tr.beforeState.get(client) ?? 0;
    if (clock === from) return;
    const structs = tr.doc.store.clients.get(client)!;
    for (let i = Y.findIndexSS(structs, from); i < structs.length; i++) mark(structs[i] as Y.Item | Y.GC);
  });
  Y.iterateDeletedStructs(tr, tr.deleteSet, mark);
}

/** Whether another client's change ever reached the block an item stands in. */
export const touched = (it: Y.Item): boolean => { const b = blockOf(it); return !!b && last.has(b); };

const known = new WeakMap<Step, Map<number, number>>();

/** Notes when a step was first made; one a repaired pop made is repaired in turn. */
export const made = (step: Step, repair: boolean, tr: Y.Transaction): void => {
  if (since.has(step)) return;
  since.set(step, repair ? -1 : now);
  known.set(step, tr.afterState);
};
/** Whether an item came after a step was first made. */
export const after = (step: Step, it: Y.Item): boolean => it.id.clock >= (known.get(step)?.get(it.id.client) ?? 0);
export const repaired = (step: Step): boolean => since.get(step) === -1;

/**
 * Whether a step wrote or deleted another's text, which Yjs would not take back, or a change of
 * others (or a repair after one) has since reached a block it wrote in.
 */
export function reached(tr: Y.Transaction, step: Step, foreign: (it: Y.Item) => boolean): boolean {
  const from = since.get(step) ?? -1;
  if (from < 0) return true;
  let hit = false;
  const next = (x: Y.Item) => (x.redone ? Y.getItem(tr.doc.store, x.redone) as Y.Item | Y.GC : null);
  const look = (s: Y.Item | Y.GC) => {
    // Every copy since, too; what is collected can no longer tell.
    for (let x: Y.Item | Y.GC | null = s, n = 0; x && !hit && n < 1000; n++) {
      if (!(x instanceof Y.Item)) { hit = true; return; }
      const block = blockOf(x);
      hit = !!block && foreign(x);
      // What went before its block was written again is put back into the block's copy.
      for (let b: Y.Item | Y.GC | null = block, k = 0; b instanceof Y.Item && !hit && k < 1000; k++, b = next(b)) hit = (last.get(b) ?? 0) > from;
      x = next(x);
    }
  };
  Y.iterateDeletedStructs(tr, step.insertions, look);
  // What stood in an element that is gone for good finds no way back: its copy has to stay.
  const homeless = (s: Y.Item | Y.GC) => {
    let box: Y.Item | Y.GC | null = s instanceof Y.Item && !s.redone ? (s.parent as Y.AbstractType<any>)._item : null;
    for (let n = 0; box instanceof Y.Item && box.redone && n < 1000; n++) box = next(box);
    hit ||= !!box?.deleted && !Y.isDeleted(step.deletions, box.id);
  };
  if (!hit) Y.iterateDeletedStructs(tr, step.deletions, (s) => { look(s); homeless(s); });
  return hit;
}
