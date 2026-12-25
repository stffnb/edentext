// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The small IndexedDB wrapper the stores here share: one object store per database,
// opened per operation and closed again. No versioning beyond the first schema — a
// store that ever needs a second one gets its own database name instead.

/** `wait`: rejects after so many ms without an answer, for a store the user waits on; a
 *  browser may leave an open hanging, as long as a deletion elsewhere is pending for one. */
export function openDb(name: string, store: string, wait = 0): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(store);
    let late = false;
    const timer = wait ? setTimeout(() => { late = true; reject(new Error(`No answer from ${name}`)); }, wait) : undefined;
    req.onsuccess = () => {
      clearTimeout(timer);
      if (late) req.result.close();
      else resolve(req.result);
    };
    req.onerror = () => { clearTimeout(timer); reject(req.error); };
  });
}
/** How long the user's own libraries wait for their database. */
export const DB_WAIT = 5000;

export function idbRequest<T>(
  db: IDBDatabase, store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = run(db.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

/** A write of several steps, resolved once it is committed: a full storage shows only then. */
export function idbWrite(db: IDBDatabase, store: string, run: (s: IDBObjectStore) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('The write was aborted'));
    try {
      run(tx.objectStore(store));
    } catch (err) {
      tx.abort();
      reject(err);
    }
  });
}
