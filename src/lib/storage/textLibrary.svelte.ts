// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoText and templates pane: whether it is open and which groups are folded
// (`edentext-text-library`, absent at the default: closed, everything unfolded).

import { prefs } from './prefs';

const KEY = 'edentext-text-library';
const MAX_FOLDED = 1000;
type State = { open: boolean; folded: string[] };

function read(): State {
  let raw: Partial<Record<keyof State, unknown>> | null = null;
  try { raw = JSON.parse(prefs.getItem(KEY) ?? 'null'); } catch { /* unreadable: the default */ }
  const folded = Array.isArray(raw?.folded) ? raw.folded.filter((k): k is string => typeof k === 'string') : [];
  return { open: raw?.open === true, folded: folded.slice(0, MAX_FOLDED) };
}

let current = $state.raw(read());

function set(patch: Partial<State>): void {
  current = { ...current, ...patch };
  try {
    if (current.open || current.folded.length) prefs.setItem(KEY, JSON.stringify(current));
    else prefs.removeItem(KEY);
  } catch { /* lasts as long as the tab */ }
}

export const textLibraryOpen = (): boolean => current.open;
export const setTextLibraryOpen = (open: boolean): void => set({ open });

export const foldedGroups = (): readonly string[] => current.folded;
export const setFoldedGroups = (keys: Iterable<string>): void => set({ folded: [...new Set(keys)].slice(-MAX_FOLDED) });

/** An AutoText category's group in the pane. */
export const categoryGroup = (category: string): string => `c:${category}`;
