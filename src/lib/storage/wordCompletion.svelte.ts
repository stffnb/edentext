// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The word-completion options as a reactive singleton (like autoCorrect.svelte.ts):
// the extension reads them on every keystroke and adds each word it collects, the
// dialog replaces them.

import { collectWord } from '../utils/wordCompletion';
import { loadWordCompletion, saveWordCompletion, type WordCompletionOptions } from './wordCompletion';
import { volatile } from './docScope';
import { onRestored } from './prefs';

let current = $state<WordCompletionOptions>(loadWordCompletion());

export function wordCompletion(): WordCompletionOptions {
  return current;
}

export function setWordCompletion(next: WordCompletionOptions): void {
  current = next;
  saveWordCompletion(current);
}

/** One typed word remembered; a no-op where it is too short or already the newest. */
export function rememberWord(word: string): void {
  // The collected words are the document's own text, so nothing is collected when nothing is to be stored.
  if (volatile) return;
  const words = collectWord(current.words, word, current.minLength, current.maxEntries);
  if (words !== current.words) setWordCompletion({ ...current, words });
}

onRestored('edentext-word-completion', () => { current = loadWordCompletion(); });
