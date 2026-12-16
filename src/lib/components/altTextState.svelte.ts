// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whether the alt text pane is open, and the latest request to describe a frame
// (`openAltText` in frameCommands.ts); App.svelte mounts AltTextPane.svelte.
let open = $state(false);
let request = $state<{ pos: number | null; n: number }>({ pos: null, n: 0 });

export function altTextOpen(): boolean { return open; }
export function setAltTextOpen(on: boolean): void { open = on; }
/** The frame asked for (`null`: the selected one); `n` counts requests, so a repeat is seen. */
export function altTextRequest(): { pos: number | null; n: number } { return request; }
export function requestAltText(pos: number | null): void {
  open = true;
  request = { pos, n: request.n + 1 };
}
