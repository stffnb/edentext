// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { embedded } from '../embed/mode';

// Every preference goes through here, never to localStorage directly (prefs.test.ts scans
// for it). Embedded, each key gets `embed:` in front: on a host of the editor's own origin
// the frame and the full editor share one localStorage, and neither may read or overwrite
// the other's settings. No fallback to the bare key, either way. The head script in
// index.html follows the same rule before the first paint.
export const PREF_PREFIX = embedded ? 'embed:' : '';

/** The key a preference is stored under in this mode; a `storage` event names this one. */
export const prefKey = (key: string): string => PREF_PREFIX + key;

/** The browser refuses the page its storage (cookies blocked): nothing can be read or kept. */
export const storageBlocked = (() => {
  try { return globalThis.localStorage === null; } catch { return true; }
})();

/** `setItem` never throws: refused, the value lasts as long as the page. `store` throws;
 *  `keep`, for what the user typed in, is `setItem` with a word to them (`onNotKept`). */
export type Prefs = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { store: Storage['setItem']; keep: Storage['setItem'] };

let notKept: () => void = () => {};
/** Who tells the user that an entry of theirs was not stored (`autosave.ts`). */
export function onNotKept(tell: () => void): void { notKept = tell; }

// Late-bound, so a test's stubbed storage counts; without one, nothing is read or kept.
// A foreign value under trial (`asIfStored`).
let trial: { key: string; value: string | null } | null = null;

function over(storage: () => Storage | undefined): Prefs {
  // What the storage refused, with what it holds instead: another tab's later value wins.
  const unkept = new Map<string, { value: string; behind: string | null }>();
  const read = (key: string) => {
    try { return storageBlocked ? null : storage()?.getItem(prefKey(key)) ?? null; } catch { return null; }
  };
  const store = (key: string, value: string) => { storage()?.setItem(prefKey(key), value); unkept.delete(key); };
  const setItem = (key: string, value: string): boolean => {
    try { store(key, value); return true; } catch { unkept.set(key, { value, behind: read(key) }); return false; }
  };
  return {
    getItem(key) {
      if (trial?.key === key) return trial.value;
      const held = unkept.get(key), stored = read(key);
      return held && held.behind === stored ? held.value : stored;
    },
    setItem: (key, value) => void setItem(key, value),
    keep(key, value) { if (!setItem(key, value) && !storageBlocked) notKept(); },
    removeItem(key) {
      unkept.delete(key);
      try { storage()?.removeItem(prefKey(key)); } catch { /* blocked: nothing is stored */ }
    },
    store,
  };
}

/** The app's preferences: localStorage, in this mode's namespace. */
export const prefs: Prefs = over(() => globalThis.localStorage);

/** Per-tab state that is not a document's: sessionStorage, in this mode's namespace. */
export const tabPrefs: Prefs = over(() => globalThis.sessionStorage);

/** What `run` makes of `value` as if it were stored under `key`: a file's value read by the key's own loader. */
export function asIfStored<T>(key: string, value: string | null, run: () => T): T {
  const was = trial;
  trial = { key, value };
  try { return run(); } finally { trial = was; }
}

// A restored backup changes preferences behind the stores that read them at load: each says here
// how it reads its key again, in this tab and, told over a channel, in every other one, which
// would otherwise write its old value back.
const rereads = new Map<string, Set<() => void>>();
export function onRestored(key: string, reread: () => void): () => void {
  const all = rereads.get(key) ?? new Set();
  rereads.set(key, all.add(reread));
  return () => void all.delete(reread);
}
const reread = (keys: readonly string[]) => { for (const key of keys) for (const run of rereads.get(key) ?? []) run(); };

const news = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(prefKey('edentext-restored'));
if (news && typeof window !== 'undefined') {
  // Node's keeps a process alive for a listening channel.
  (news as unknown as { unref?: () => void }).unref?.();
  // The word can come before the value (Firefox); the storage event comes once the value is there.
  const due = new Set<string>();
  news.onmessage = (e: MessageEvent<unknown>) => {
    if (!Array.isArray(e.data)) return;
    for (const key of e.data) due.add(prefKey(key));
    reread(e.data);
  };
  window.addEventListener('storage', (e) => { if (e.key && due.delete(e.key)) reread([e.key.slice(prefKey('').length)]); });
}

/** Stores these preferences, all or none: false where the storage refuses one, and the earlier values are back. */
export function restorePrefs(values: ReadonlyMap<string, string>): boolean {
  const before = [...values.keys()].map((key) => [key, prefs.getItem(key)] as const);
  try {
    for (const [key, value] of values) prefs.store(key, value);
  } catch {
    // Removed first, which makes room for what was there.
    for (const [key] of before) prefs.removeItem(key);
    for (const [key, value] of before) if (value !== null) prefs.setItem(key, value);
    return false;
  }
  reread([...values.keys()]);
  news?.postMessage([...values.keys()]);
  return true;
}
