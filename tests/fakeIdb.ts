// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A two-call IndexedDB in memory — what openDb/idbRequest (storage/idb.ts) ask for.
export function fakeIndexedDb() {
  const data = new Map<IDBValidKey, unknown>();
  const req = (result: unknown) => {
    const r: Record<string, unknown> = { result };
    queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
    return r;
  };
  const store = {
    put: (v: unknown, k: IDBValidKey) => { data.set(k, v); return req(undefined); },
    get: (k: IDBValidKey) => req(data.get(k)),
    getAll: () => req([...data.values()]),
    getAllKeys: () => req([...data.keys()]),
    delete: (k: IDBValidKey) => { data.delete(k); return req(undefined); },
  };
  // A transaction completes once the requests made in it are done.
  const transaction = () => {
    const tx: Record<string, unknown> = { objectStore: () => store, abort: () => (tx.onabort as (() => void) | undefined)?.() };
    setTimeout(() => (tx.oncomplete as (() => void) | undefined)?.());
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
