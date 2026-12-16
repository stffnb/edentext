// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { MacroPayload } from '../export/macros';
import { openDb, idbRequest } from './idb';
import { docKey, volatile } from './docScope';

// The open document's macros (`export/macros.ts`), in IndexedDB beside its embedded fonts:
// a VBA project runs to megabytes, past what localStorage holds. One record per document,
// replaced on each open; a volatile tab keeps them in memory only.
const DB_NAME = docKey('edentext-macros');
const STORE = 'macros';
const KEY = 'current';

const request = <T>(db: IDBDatabase, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest) =>
  idbRequest<T>(db, STORE, mode, run);

export async function saveMacros(macros: MacroPayload | null): Promise<void> {
  if (volatile || typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb(DB_NAME, STORE);
    if (macros) await request(db, 'readwrite', (s) => s.put(macros, KEY));
    else await request(db, 'readwrite', (s) => s.delete(KEY));
    db.close();
  } catch { /* storage disabled or full: the macros last for this session */ }
}

export async function loadMacros(): Promise<MacroPayload | null> {
  if (volatile || typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb(DB_NAME, STORE);
    const macros = await request<MacroPayload | undefined>(db, 'readonly', (s) => s.get(KEY));
    db.close();
    return macros ?? null;
  } catch { return null; }
}
