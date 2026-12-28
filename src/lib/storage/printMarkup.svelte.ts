// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { prefs, onRestored } from './prefs';

// Whether a printout carries the review markup — the margin bar beside a changed or
// commented block, and the comment list after the document (`export/reviewPrint.ts`).
// A reactive singleton like trackChanges.svelte.ts: the Review tab flips it, the three
// export paths read it. On by default; both word processors offer the same switch.

const KEY = 'edentext-print-markup';

let current = $state(prefs.getItem(KEY) !== 'false');

export function printMarkup(): boolean {
  return current;
}

export function setPrintMarkup(on: boolean): void {
  current = on;
  if (on) prefs.removeItem(KEY);
  else prefs.setItem(KEY, 'false');
}

onRestored(KEY, () => { current = prefs.getItem(KEY) !== 'false'; });
