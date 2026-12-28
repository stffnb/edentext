// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whether a selected table, picture or shape gets its small toolbar beside it, app-wide:
// the user's switch in Settings ▸ View, else the installation's default, else on. The
// ribbon's contextual tabs carry the same tools, so someone working from the ribbon alone can drop them.
import { hostDefaults } from './hostConfig.svelte';
import { prefs, onRestored } from './prefs';

const KEY = 'edentext-floating-toolbars'; // absent until the user flips the switch

function read(): boolean | null {
  const v = prefs.getItem(KEY);
  return v === 'true' ? true : v === 'false' ? false : null;
}

let stored = $state(read());

export function floatingToolbars(): boolean {
  return stored ?? hostDefaults().floatingToolbars ?? true;
}

export function setFloatingToolbars(on: boolean): void {
  stored = on;
  prefs.setItem(KEY, String(on));
}

onRestored(KEY, () => { stored = read(); });
