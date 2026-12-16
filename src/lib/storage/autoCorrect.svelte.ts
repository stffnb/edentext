// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoCorrect options as a reactive singleton (same shape as notes.svelte.ts):
// the extension reads autoCorrect() on every keystroke, the dialog replaces it.

import { loadAutoCorrect, loadAutoCorrectEntries, loadAutoCorrectLists, saveAutoCorrect, saveAutoCorrectEntries, saveAutoCorrectLists, type AutoCorrectEntry, type AutoCorrectLists, type AutoCorrectOptions } from './autoCorrect';

let current = $state<AutoCorrectOptions>(loadAutoCorrect());

export function autoCorrect(): AutoCorrectOptions {
  return current;
}

export function setAutoCorrect(next: AutoCorrectOptions): void {
  current = next;
  saveAutoCorrect(current);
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
