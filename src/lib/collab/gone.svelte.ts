// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Another person deleted the note, box or cell this one was typing in: a line says so a while.
const SHOWN_MS = 8000;
let shown = $state(0), told = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function tellGone(): void {
  shown = ++told;
  clearTimeout(timer);
  timer = setTimeout(() => { shown = 0; }, SHOWN_MS);
}

/** Which such line shows, by number; 0: none. */
export function goneNews(): number { return shown; }
