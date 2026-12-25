// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { openDb, idbRequest, idbWrite } from './idb';
import { docKey } from './docScope';
import { embedded } from '../embed/mode';

// Earlier versions of the autosaved document, in IndexedDB. The browser copy is one
// document deep: a bad edit, a failed load or a swept picture would otherwise take it
// with no way back. A snapshot holds the document's text — margins, styles and the
// header/footer belong to the open document and are left where they are.
const DB_NAME = docKey('edentext-snapshots');
const STORE = 'snapshots';
// Each version holds the pictures inline, unlike the localStorage copy, so the store pays
// for them: as many as fit BUDGET at the document's current weight, never under MIN_KEEP
// (what a failed load needs) nor over MAX_KEEP (a text-only document costs little).
const MIN_KEEP = 3;
const MAX_KEEP = 12;
const BUDGET = 32 * 1024 * 1024;
const EVERY_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;

/** How many versions a document of `weight` characters of JSON, pictures included, keeps. */
export function versionLimit(weight: number): number {
  return Math.max(MIN_KEEP, Math.min(MAX_KEEP, Math.floor(BUDGET / Math.max(1, weight))));
}

/**
 * Which of `times` stay when `limit` may: the newest half as taken, behind them the
 * newest that lie an hour apart, so the list reaches back hours rather than minutes.
 */
export function versionsToKeep(times: number[], limit: number): number[] {
  const all = [...times].sort((a, b) => b - a);
  const recent = all.slice(0, Math.ceil(limit / 2));
  const spaced: number[] = [];
  for (const at of all.slice(recent.length).reverse()) {
    if (!spaced.length || at - spaced[spaced.length - 1] >= HOUR_MS) spaced.push(at);
  }
  return [...recent, ...spaced.reverse().slice(0, limit - recent.length)];
}

let lastAt = 0;

// Embedded, the empty id would name the full editor's first document: no versions here.
async function withDb<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T | null> {
  if (embedded || typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb(DB_NAME, STORE);
    const out = await run(db);
    db.close();
    return out;
  } catch {
    return null;
  }
}

function keys(db: IDBDatabase): Promise<IDBValidKey[]> {
  return idbRequest<IDBValidKey[]>(db, STORE, 'readonly', (s) => s.getAllKeys());
}

/**
 * Take one, at most every EVERY_MS unless `now` asks for it, and thin the older ones
 * (`versionsToKeep`). Both are one transaction: a version the storage has no room for costs
 * none of the others, but the oldest beyond MIN_KEEP, one by one until it fits. False when it did not.
 */
export async function keepSnapshot(json: object, weigh: () => number = () => 0, now = false): Promise<boolean> {
  const at = Date.now();
  if (!now && at - lastAt < EVERY_MS) return false;
  lastAt = at;
  return !!await withDb(async (db) => {
    const all = (await keys(db)).map(Number);
    let keep = versionsToKeep([...all, at], versionLimit(weigh()));
    for (;;) {
      try {
        await idbWrite(db, STORE, (s) => {
          for (const old of all) if (!keep.includes(old)) s.delete(old);
          s.put(json, at);
        });
        return true;
      } catch (err) {
        if (keep.length <= MIN_KEEP) throw err;
        keep = keep.slice(0, -1);
      }
    }
  });
}

/** When each kept version was taken, newest first. */
export async function listSnapshots(): Promise<number[]> {
  return (await withDb(async (db) => (await keys(db)).map(Number).sort((a, b) => b - a))) ?? [];
}

export async function readSnapshot(at: number): Promise<object | null> {
  return withDb((db) => idbRequest<object | undefined>(db, STORE, 'readonly', (s) => s.get(at)))
    .then((doc) => doc ?? null);
}
