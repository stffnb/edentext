// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { cleanGroups, type CommandGroup } from '../components/ribbon/commandLists';
import { prefKey, prefs, onRestored } from './prefs';

// The Favorites tab of the ribbon: its groups in order (`edentext-favorites`, absent while
// there are none). An id not on offer stays in its group, as in the quick access list.
const KEY = 'edentext-favorites';

export function parseFavorites(raw: string | null): CommandGroup[] {
  try { return cleanGroups(JSON.parse(raw ?? 'null')); } catch { return []; }
}

const read = () => parseFavorites(prefs.getItem(KEY));
let current = $state.raw(read());

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === prefKey(KEY) || e.key === null) current = read(); });
}

export const favorites = (): CommandGroup[] => current;

// Whether the last change here could not be stored: then this tab's groups are the only ones.
let unstored = false;

/** Changes the groups as they are stored now, another tab's last change included. */
export function changeFavorites(change: (now: CommandGroup[]) => CommandGroup[]): void {
  const groups = change(unstored ? current : read());
  // A sole group that was never named and holds nothing is as good as none.
  current = groups.some((g) => g.name || g.commands.length) ? groups : [];
  try {
    if (current.length) prefs.store(KEY, JSON.stringify(current));
    else prefs.removeItem(KEY);
    unstored = false;
  } catch { unstored = true; /* storage refused: it lasts as long as the tab */ }
}

onRestored(KEY, () => { current = read(); });
