// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { prefs, prefKey, onRestored } from './prefs';

// The user's own keys: shortcut id → combo in keymap syntax, only where it differs from the
// default (`editor/shortcuts.ts`). App-wide, for this browser; the key goes when none is left.

const KEY = 'edentext-shortcuts';

export function loadShortcutOverrides(): Record<string, string> {
  try {
    const raw = JSON.parse(prefs.getItem(KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]));
  } catch {
    return {};
  }
}

let overrides = $state<Record<string, string>>(loadShortcutOverrides());
let version = 0;

export function shortcutOverrides(): Readonly<Record<string, string>> { return overrides; }

/** Bumped on every change, so a keymap built from the overrides knows to rebuild. */
export function shortcutOverridesVersion(): number { return version; }

export function setShortcutOverrides(next: Record<string, string>): void {
  overrides = { ...next };
  version++;
  try {
    if (Object.keys(next).length) prefs.keep(KEY, JSON.stringify(next));
    else prefs.removeItem(KEY);
  } catch { /* full or blocked: the keys hold for this page */ }
}

/** Reads the stored keys again, as a test or another tab's change needs. */
export function reloadShortcutOverrides(): void {
  overrides = loadShortcutOverrides();
  version++;
}

// Another tab's change, in this mode's namespace only: an embedded editor's keys never reach the full one's.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === prefKey(KEY)) reloadShortcutOverrides(); });
onRestored(KEY, reloadShortcutOverrides);
