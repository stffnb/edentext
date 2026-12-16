// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type * as Y from 'yjs';
import { editRestriction, setEditRestriction, type EditRestriction } from '../storage/editRestriction.svelte';
import { recordChanges, recordLock, setRecordChanges, setRecordLock, type RecordLock } from '../storage/trackChanges.svelte';

// Recording is the document's in a shared session: whoever switches it, or protects the
// changes, does so for everyone (docs/architecture/collab.md, Recording). The map `review`
// holds `record`, `lock` and `restrict` (Restrict Editing, which every client enforces on its
// own edits); it is outside the undo manager, so no undo lifts a lock or a restriction.

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Keeps this client's switch and lock equal to the session's. `fill`: this client brings
 * the document and its state; `write`: it may change them (a reader only follows).
 */
export function bindRecording(ydoc: Y.Doc, { write, fill }: { write: boolean; fill: boolean }): () => void {
  const map = ydoc.getMap<unknown>('review');
  const put = () => ydoc.transact(() => {
    const lock = recordLock();
    if (!same(map.get('lock'), lock)) map.set('lock', lock);
    if (map.get('record') !== recordChanges()) map.set('record', recordChanges());
    const restrict = editRestriction();
    if (!same(map.get('restrict'), restrict)) map.set('restrict', restrict);
  });
  // The lock first: under one the switch cannot go off, and a lock means recording.
  const take = () => {
    if (!map.has('record')) return;
    const lock = (map.get('lock') ?? null) as RecordLock | null;
    if (!same(recordLock(), lock)) setRecordLock(lock);
    const on = !!lock || map.get('record') === true;
    if (recordChanges() !== on) setRecordChanges(on);
    const restrict = (map.get('restrict') ?? null) as EditRestriction | null;
    if (!same(editRestriction(), restrict)) setEditRestriction(restrict);
  };
  if (fill) put();
  else take();
  const heard = (_e: unknown, t: Y.Transaction) => { if (!t.local) take(); };
  map.observe(heard);
  const stop = write ? $effect.root(() => {
    $effect(() => {
      const on = recordChanges(), lock = recordLock(), restrict = editRestriction();
      if (map.get('record') !== on || !same(map.get('lock'), lock) || !same(map.get('restrict'), restrict)) put();
    });
  }) : () => {};
  return () => { map.unobserve(heard); stop(); };
}
