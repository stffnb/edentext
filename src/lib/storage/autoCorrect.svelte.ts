// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoCorrect options as a reactive singleton (same shape as notes.svelte.ts):
// the extension reads autoCorrect() on every keystroke, the dialog replaces it.

import { hostDefaults } from './hostConfig.svelte';
import { onRestored } from './prefs';
import { AUTOCORRECT_KEYS, DEFAULT_AUTOCORRECT, autoCorrectStored, loadAutoCorrect, loadAutoCorrectEntries, loadAutoCorrectLists, saveAutoCorrect, saveAutoCorrectEntries, saveAutoCorrectLists, type AutoCorrectEntry, type AutoCorrectLists, type AutoCorrectOptions } from './autoCorrect';

// The user's options once they changed one; until then all on, or all off where the
// installation's `defaults.autoCorrect` is false.
let own = $state<AutoCorrectOptions | null>(autoCorrectStored() ? loadAutoCorrect() : null);
const preset = $derived<AutoCorrectOptions>(hostDefaults().autoCorrect === false
  ? Object.fromEntries(AUTOCORRECT_KEYS.map((k) => [k, false])) as AutoCorrectOptions
  : DEFAULT_AUTOCORRECT);

export function autoCorrect(): AutoCorrectOptions {
  return own ?? preset;
}

export function setAutoCorrect(next: AutoCorrectOptions): void {
  own = next;
  saveAutoCorrect(next);
}

let entries = $state<AutoCorrectEntry[]>(loadAutoCorrectEntries());

export function autoCorrectEntries(): AutoCorrectEntry[] {
  return entries;
}

export function setAutoCorrectEntries(next: AutoCorrectEntry[]): void {
  entries = next;
  saveAutoCorrectEntries(next);
}

let lists = $state<AutoCorrectLists>(loadAutoCorrectLists());

export function autoCorrectLists(): AutoCorrectLists {
  return lists;
}

export function setAutoCorrectLists(next: AutoCorrectLists): void {
  lists = next;
  saveAutoCorrectLists(next);
}

onRestored('edentext-autocorrect', () => { own = autoCorrectStored() ? loadAutoCorrect() : null; });
onRestored('edentext-autocorrect-entries', () => { entries = loadAutoCorrectEntries(); });
onRestored('edentext-autocorrect-lists', () => { lists = loadAutoCorrectLists(); });
