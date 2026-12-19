// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Link to previous for the open header/footer zone: `HeaderFooterLayer.svelte` (the
// interactive one) publishes its state and toggle, the Header & Footer tab reads and runs them.
type HfLink = { zone: 'header' | 'footer'; section: number; linked: boolean };

let link = $state<HfLink | null>(null);
let toggle: (() => void) | null = null;

/** The open zone's state; `section` counts from 0, so 0 has nothing to link to. Null with no zone open. */
export function hfLink(): HfLink | null { return link; }
export function publishHfLink(next: HfLink | null, run: (() => void) | null): void {
  link = next;
  toggle = run;
}
export function toggleHfLink(): void { toggle?.(); }
