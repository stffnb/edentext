import type * as Y from 'yjs';
import { recordChanges, recordLock, setRecordChanges, setRecordLock, type RecordLock } from '../storage/trackChanges.svelte';

// Recording is the document's in a shared session: whoever switches it, or protects the
// changes, does so for everyone (docs/architecture/collab.md, Recording). The map `review`
// holds `record` and `lock`; it is outside the undo manager, so no undo lifts a lock.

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
  });
  // The lock first: under one the switch cannot go off, and a lock means recording.
  const take = () => {
    if (!map.has('record')) return;
    const lock = (map.get('lock') ?? null) as RecordLock | null;
    if (!same(recordLock(), lock)) setRecordLock(lock);
    const on = !!lock || map.get('record') === true;
    if (recordChanges() !== on) setRecordChanges(on);
  };
  if (fill) put();
  else take();
  const heard = (_e: unknown, t: Y.Transaction) => { if (!t.local) take(); };
  map.observe(heard);
  const stop = write ? $effect.root(() => {
    $effect(() => {
      const on = recordChanges(), lock = recordLock();
      if (map.get('record') !== on || !same(map.get('lock'), lock)) put();
    });
  }) : () => {};
  return () => { map.unobserve(heard); stop(); };
}
