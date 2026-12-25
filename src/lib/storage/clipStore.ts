// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The kept clipboard history's records in IndexedDB, one per item. A marker record stands
// while keeping is on and goes with the items, so a tab that has not heard of the switch
// going off yet finds it missing in the same transaction and writes nothing.

import { DB_WAIT, idbWrite, openDb } from './idb';
import { prefKey } from './prefs';

export type StoredClip = { id: string; html: string; text: string };

export const CLIP_LIMITS = { count: 24, item: 5e6, total: 50e6 };
const DB_NAME = prefKey('edentext-clipboard');
const STORE = 'items';
const ON = 'on';

/** Sizes are in characters, as AutoText's are. */
export const clipSize = (c: { html: string; text: string }): number => c.html.length + c.text.length;

/** An item's id and record key: sorted by time, and telling the size without the record. */
export function clipId(at: number, size: number): string {
  return `${String(at).padStart(15, '0')}-${size}-${Math.random().toString(36).slice(2, 10)}`;
}
export const clipTime = (id: string): number => parseInt(id, 10);
const sizeIn = (id: string): number => +id.split('-')[1];

async function write(run: (s: IDBObjectStore) => void): Promise<void> {
  const db = await openDb(DB_NAME, STORE, DB_WAIT);
  try { await idbWrite(db, STORE, run); } finally { db.close(); }
}

export const markKeeping = (): Promise<void> => write((s) => { s.put({ id: ON }, ON); });

/** The stored items, all or those of `ids`, in no order; null where keeping is off. */
export async function readClips(ids?: string[]): Promise<StoredClip[] | null> {
  const all: StoredClip[] = [];
  await write((s) => {
    for (const req of ids ? [ON, ...ids].map((id) => s.get(id)) : [s.getAll()]) req.onsuccess = () => { all.push(...[req.result ?? []].flat()); };
  });
  if (!all.some((c) => c?.id === ON)) return null;
  return all.filter((c) => typeof c?.html === 'string' && typeof c.text === 'string' && clipTime(c.id) > 0);
}

/** Adds and deletes items, then deletes the oldest over the limits; false where keeping is off. */
export async function putClips(add: StoredClip[], gone: string[]): Promise<boolean> {
  let on = false;
  await write((s) => {
    const marker = s.get(ON);
    marker.onsuccess = () => {
      if (!(on = !!marker.result)) return;
      for (const id of gone) s.delete(id);
      for (const { id, html, text } of add) s.put({ id, html, text }, id);
      const keys = s.getAllKeys();
      keys.onsuccess = () => {
        let count = 0, total = 0;
        for (const id of (keys.result as string[]).filter((k) => k !== ON).sort().reverse()) {
          total += sizeIn(id);
          if (++count > CLIP_LIMITS.count || total > CLIP_LIMITS.total) s.delete(id);
        }
      };
    };
  });
  return on;
}

/** Deletes every item, with `off` the marker too, and tells the ids deleted. */
export async function dropClips(off = false): Promise<string[]> {
  let gone: string[] = [];
  await write((s) => {
    const keys = s.getAllKeys();
    keys.onsuccess = () => {
      gone = (keys.result as string[]).filter((k) => off || k !== ON);
      for (const id of gone) s.delete(id);
    };
  });
  return gone;
}
