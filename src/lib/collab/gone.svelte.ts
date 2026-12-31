// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Another person deleted the note, box or cell this one was typing in: a line says so a while.
const SHOWN_MS = 8000;
let shown = $state(false);
let timer: ReturnType<typeof setTimeout> | undefined;

export function tellGone(): void {
  shown = true;
  clearTimeout(timer);
  timer = setTimeout(() => { shown = false; }, SHOWN_MS);
}

export function goneNews(): boolean { return shown; }
