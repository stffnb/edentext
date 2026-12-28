// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { BAR_POSITIONS, cleanIds, type BarPosition } from '../components/ribbon/commandLists';
import { prefKey, prefs, onRestored } from './prefs';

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

// Another tab's change shows here too.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === prefKey(KEY) || e.key === null) current = read(); });
}

export const quickAccess = (): QuickAccess => current;

// Whether the last change here could not be stored: then this tab's list is the only one.
let unstored = false;

/** Changes what `change` names of the bar as it is stored now, another tab's last change included. */
export function changeQuickAccess(change: (now: QuickAccess) => Partial<QuickAccess>): void {
  const now = unstored ? current : read();
  current = { ...now, ...change(now) };
  try {
    if (current.position === 'off' && !current.commands.length) prefs.removeItem(KEY);
    else prefs.store(KEY, JSON.stringify(current));
    unstored = false;
  } catch { unstored = true; /* storage refused: it lasts as long as the tab */ }
}

onRestored(KEY, () => { current = read(); });
