// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whether the spell check runs at all, app-wide: the user's switch in Settings ▸ Review,
// else the installation's default (`hostDefaults`), else on. An installation's
// `spelling: { enabled: false }` turns it off above the user, and no dictionary is fetched.
import { hostDefaults, hostSpelling } from '../storage/hostConfig.svelte';
import { prefs, onRestored } from '../storage/prefs';

const KEY = 'edentext-spell-check'; // absent until the user flips the switch

function read(): boolean | null {
  const v = prefs.getItem(KEY);
  return v === 'true' ? true : v === 'false' ? false : null;
}

let stored = $state(read());

/** The installation (file or embedding host) has switched the spell check off. */
export function spellingHostOff(): boolean {
  return hostSpelling().enabled === false;
}

/** The user's own choice, the installation's default, or on. */
export function spellingChosen(): boolean {
  return stored ?? hostDefaults().spelling ?? true;
}

/** Whether words are checked: what the user chose, unless the installation forbids it. */
export function spellingOn(): boolean {
  return !spellingHostOff() && spellingChosen();
}

export function setSpellingOn(on: boolean): void {
  stored = on;
  prefs.setItem(KEY, String(on));
}

onRestored(KEY, () => { stored = read(); });
