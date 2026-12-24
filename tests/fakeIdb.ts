// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A two-call IndexedDB in memory — what openDb/idbRequest (storage/idb.ts) ask for. While
// `disk.full`, a transaction that put anything is rolled back and aborts instead of completing.
export function fakeIndexedDb(disk = { full: false }) {
  const data = new Map<IDBValidKey, unknown>();
  const req = (result: unknown) => {
    const r: Record<string, unknown> = { result };
    queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
    return r;
  };
  let puts = 0;
  const store = {
    put: (v: unknown, k: IDBValidKey) => { puts++; data.set(k, v); return req(undefined); },
    get: (k: IDBValidKey) => req(data.get(k)),
    getAll: (range?: { lower: string; upper: string }) =>
      req([...data].filter(([k]) => !range || (String(k) >= range.lower && String(k) <= range.upper)).map(([, v]) => v)),
    getAllKeys: () => req([...data.keys()]),
    delete: (k: IDBValidKey) => { data.delete(k); return req(undefined); },
  };
  // A transaction completes once the requests made in it are done; one aborted is rolled back.
  const transaction = () => {
    const before = [...data], putsBefore = puts;
    let aborted = false;
    const undo = () => { data.clear(); for (const [k, v] of before) data.set(k, v); };
    const tx: Record<string, unknown> = {
      abort: () => { aborted = true; undo(); (tx.onabort as (() => void) | undefined)?.(); },
      error: null,
    };
    tx.objectStore = () => ({ ...store, transaction: tx });
    setTimeout(() => {
      if (aborted) return;
      const failed = disk.full && puts > putsBefore;
      if (failed) { undo(); tx.error = new DOMException('full', 'QuotaExceededError'); }
      (tx[failed ? 'onabort' : 'oncomplete'] as (() => void) | undefined)?.();
    });
    return tx;
  };
  const db = { transaction, createObjectStore: () => {}, close: () => {} };
  return {
    data,
    open: () => {
      const r: Record<string, unknown> = { result: db };
      queueMicrotask(() => {
        (r.onupgradeneeded as (() => void) | undefined)?.();
        (r.onsuccess as (() => void) | undefined)?.();
      });
      return r;
    },
  };
}
