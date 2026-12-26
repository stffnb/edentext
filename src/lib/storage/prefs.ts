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
