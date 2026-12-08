// Whether the accessibility check's pane is open: the Review tab, the island's review
// tools and the command search all toggle it; App.svelte mounts the pane.
let open = $state(false);

export function accessibilityOpen(): boolean { return open; }
export function setAccessibilityOpen(on: boolean): void { open = on; }
