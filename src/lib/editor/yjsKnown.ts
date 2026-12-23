// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import * as Y from 'yjs';

// An update names every item its author deleted, a deleted block's text with it. Text that goes
// here only because its block did, and that the update does not name, was still on its way when
// the author wrote. Yjs merges both into one delete set, so the update's own is read before.

// Where such text arrives at the author, it goes with the block unread; a state sent later
// (`encodeState`) leaves it unnamed too, as its writer may not have heard of the block yet.

type Deletes = ReturnType<typeof Y.createDeleteSet>;
type Update = ReturnType<typeof Y.decodeUpdate>;
const named = new WeakMap<Y.Transaction, Update>();
const unread = new WeakMap<Y.Doc, Deletes>();

/** `Y.applyUpdate` for another client's update, keeping what it names as deleted. */
export function applyRemote(ydoc: Y.Doc, update: Uint8Array, origin: unknown): void {
  const { pendingStructs, pendingDs, clients } = ydoc.store;
  // A client without the text has none under way; an update waiting for another tells nothing.
  const read = !pendingStructs && !pendingDs && clients.size ? Y.decodeUpdate(update) : null;
  const before = (t: Y.Transaction) => { if (read) named.set(t, read); };
  const after = (t: Y.Transaction) => { if (named.has(t)) noteUnread(t); };
  ydoc.once('beforeTransaction', before);
  ydoc.on('afterTransaction', after);
  try { Y.applyUpdate(ydoc, update, origin); } finally {
    ydoc.off('beforeTransaction', before);
    ydoc.off('afterTransaction', after);
  }
}

/** Whether `t`'s author did not know the character at `clock` that went with its block; null
 *  where the update's own deletions are not known. */
export function unseenBy(t: Y.Transaction): ((client: number, clock: number) => boolean) | null {
  const ds = named.get(t)?.ds;
  return ds ? (client, clock) => !Y.isDeleted(ds, Y.createID(client, clock)) : null;
}

/** The clock up to which `t`'s author surely knew `client`'s text, as it named or wrote beside it. */
export function knownUpTo(t: Y.Transaction, client: number): number {
  const update = named.get(t);
  let clock = 0;
  if (!update) return clock;
  for (const d of update.ds.clients.get(client) ?? []) clock = Math.max(clock, d.clock + d.len);
  for (const s of update.structs) if (s instanceof Y.Item) for (const id of [s.origin, s.rightOrigin]) if (id?.client === client) clock = Math.max(clock, id.clock + 1);
  return clock;
}

// The text `t` brought into a block that was gone here, unless it came deleted.
function noteUnread(t: Y.Transaction): void {
  const unseen = unseenBy(t)!;
  const found = Y.createDeleteSet();
  t.deleteSet.clients.forEach((dels, client) => {
    const from = t.beforeState.get(client) ?? 0;
    const structs = t.doc.store.clients.get(client)!;
    for (const d of dels) {
      if (d.clock + d.len <= from) continue;
      for (let i = Y.findIndexSS(structs, Math.max(d.clock, from)); i < structs.length && structs[i].id.clock < d.clock + d.len; i++) {
        const it = structs[i];
        if (!(it instanceof Y.Item) || !(it.content instanceof Y.ContentString) || !(it.parent as Y.AbstractType<any>)._item?.deleted) continue;
        if (it.id.clock < from || !unseen(client, it.id.clock)) continue;
        found.clients.set(client, [...(found.clients.get(client) ?? []), { clock: it.id.clock, len: it.length } as never]);
      }
    }
  });
  if (found.clients.size) unread.set(t.doc, Y.mergeDeleteSets([unread.get(t.doc) ?? Y.createDeleteSet(), found]));
}

/** `Y.encodeStateAsUpdate`, but for text that arrived here in a block already gone: the block's
 *  deletion takes it on every client, and its writer sees that nobody here knew it. */
export function encodeState(ydoc: Y.Doc, sv?: Uint8Array): Uint8Array {
  const update = Y.encodeStateAsUpdate(ydoc, sv);
  const skip = unread.get(ydoc);
  if (!skip) return update;
  const all = Y.createDeleteSetFromStructStore(ydoc.store);
  const tail = encodeDeletes(all), at = update.length - tail.length;
  // An update still waiting for another is merged in: that one goes as it is.
  if (at < 0 || tail.some((x, i) => update[at + i] !== x)) return update;
  const kept = Y.createDeleteSet();
  all.clients.forEach((dels, client) => {
    const out = without(dels, skip.clients.get(client) ?? []);
    if (out.length) kept.clients.set(client, out as never);
  });
  const end = encodeDeletes(kept), out = new Uint8Array(at + end.length);
  out.set(update.subarray(0, at));
  out.set(end, at);
  return out;
}

type Range = { clock: number; len: number };
// Sorted ranges less other sorted ranges.
function without(from: Range[], cut: Range[]): Range[] {
  const out: Range[] = [];
  let k = 0;
  for (const { clock, len } of from) {
    const end = clock + len;
    let at = clock;
    while (k < cut.length && cut[k].clock + cut[k].len <= at) k++;
    for (let n = k; n < cut.length && cut[n].clock < end; n++) {
      if (cut[n].clock > at) out.push({ clock: at, len: cut[n].clock - at });
      at = Math.max(at, cut[n].clock + cut[n].len);
    }
    if (at < end) out.push({ clock: at, len: end - at });
  }
  return out;
}

// A delete set as Yjs writes it at an update's end: plain numbers, the highest client first.
function encodeDeletes(ds: Deletes): Uint8Array {
  const e = new Y.UpdateEncoderV1();
  const put = (n: number) => e.writeDsClock(n);
  put(ds.clients.size);
  for (const [client, dels] of [...ds.clients].sort((a, b) => b[0] - a[0])) {
    put(client);
    put(dels.length);
    for (const d of dels) { put(d.clock); put(d.len); }
  }
  return e.toUint8Array();
}
