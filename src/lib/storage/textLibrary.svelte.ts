// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoText and templates pane: whether it is open and which groups are folded
// (`edentext-text-library`, absent at the default: closed, everything unfolded).

import { inFolder, readFolderPath, type FolderPath } from './folders';
import { prefs, onRestored } from './prefs';

const KEY = 'edentext-text-library';
const MAX_FOLDED = 1000;
type State = { open: boolean; folded: string[] };

export function loadTextLibrary(): State {
  let raw: Partial<Record<keyof State, unknown>> | null = null;
  try { raw = JSON.parse(prefs.getItem(KEY) ?? 'null'); } catch { /* unreadable: the default */ }
  const folded = Array.isArray(raw?.folded) ? raw.folded.filter((k): k is string => typeof k === 'string') : [];
  return { open: raw?.open === true, folded: folded.slice(0, MAX_FOLDED) };
}

let current = $state.raw(loadTextLibrary());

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

// An outermost AutoText folder's group is its name, as it was when there were no others.
const BELOW = { text: 'p:', forms: 'f:' };
export type LibrarySection = keyof typeof BELOW;
/** A folder's group in the pane; '' for the AutoText entries in none. */
export const folderGroup = (section: LibrarySection, path: FolderPath): string =>
  section === 'text' && path.length < 2 ? `c:${path[0] ?? ''}` : BELOW[section] + JSON.stringify(path);
function folderOfGroup(section: LibrarySection, key: string): FolderPath | null {
  if (section === 'text' && key.startsWith('c:')) return key.length > 2 ? [key.slice(2)] : null;
  if (!key.startsWith(BELOW[section])) return null;
  try { return readFolderPath(JSON.parse(key.slice(2))); } catch { return null; }
}
/** Takes along which groups are folded when the folder `from` moves; null for one that is gone. */
export function moveFolded(section: LibrarySection, from: FolderPath, move: (path: FolderPath) => FolderPath | null): void {
  setFoldedGroups(current.folded.flatMap((key) => {
    const path = folderOfGroup(section, key);
    if (!path?.length || !inFolder(path, from)) return [key];
    const next = move(path);
    return next?.length ? [folderGroup(section, next)] : [];
  }));
}

onRestored(KEY, () => { current = loadTextLibrary(); });
