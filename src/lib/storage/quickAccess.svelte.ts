// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { BAR_POSITIONS, cleanIds, type BarPosition } from '../components/ribbon/commandLists';
import { prefKey, prefs } from './prefs';

// The quick access bar: where it sits and its commands in order (`edentext-quick-access`,
// absent at the default: off and empty). An id this version or installation does not offer
// stays in the list, so it is back when its feature is.
const KEY = 'edentext-quick-access';

export type QuickAccess = { position: BarPosition; commands: string[] };

export function parseQuickAccess(raw: string | null): QuickAccess {
  let v: Partial<Record<keyof QuickAccess, unknown>> | null = null;
  try { v = JSON.parse(raw ?? 'null'); } catch { /* unreadable: the default */ }
  const position = BAR_POSITIONS.find((p) => p === v?.position) ?? 'off';
  return { position, commands: cleanIds(v?.commands) };
}

const read = () => parseQuickAccess(prefs.getItem(KEY));
let current = $state.raw(read());

// Another tab's change shows here too, and is not written over by the next one made here.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === prefKey(KEY) || e.key === null) current = read(); });
}

export const quickAccess = (): QuickAccess => current;

export function setQuickAccess(change: Partial<QuickAccess>): void {
  current = { ...current, ...change };
  try {
    if (current.position === 'off' && !current.commands.length) prefs.removeItem(KEY);
    else prefs.setItem(KEY, JSON.stringify(current));
  } catch { /* storage refused: it lasts as long as the tab */ }
}
