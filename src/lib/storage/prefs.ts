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

type Prefs = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Late-bound, so a test's stubbed storage counts; without one, nothing is read or kept.
// A write's error (quota, blocked storage) passes through; a blocked store reads as empty.
function over(store: () => Storage | undefined): Prefs {
  return {
    getItem: (key) => (storageBlocked ? null : store()?.getItem(prefKey(key)) ?? null),
    setItem: (key, value) => store()?.setItem(prefKey(key), value),
    removeItem: (key) => store()?.removeItem(prefKey(key)),
  };
}

/** The app's preferences: localStorage, in this mode's namespace. */
export const prefs: Prefs = over(() => globalThis.localStorage);

/** Keeps a preference where that is possible; else it lasts as long as the page. */
export function keepPref(key: string, value: string): void {
  try { prefs.setItem(key, value); } catch { /* full or blocked */ }
}

/** Per-tab state that is not a document's: sessionStorage, in this mode's namespace. */
export const tabPrefs: Prefs = over(() => globalThis.sessionStorage);
