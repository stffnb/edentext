// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { MenuEntry } from '../../editor/contextMenuItems';
import { t } from '../../i18n/i18n.svelte';
import { changeQuickAccess, quickAccess } from '../../storage/quickAccess.svelte';
import { MAX_COMMANDS, isFull, withCommand, withoutCommand } from './commandLists';

/** The entry putting a command on the quick access bar (switched on with it) or taking it off. */
export function barItem(id: string): MenuEntry {
  const m = t().quickAccess;
  const { commands, position } = quickAccess();
  if (position !== 'off' && commands.includes(id)) return { kind: 'item', label: m.remove, run: () => changeQuickAccess((now) => ({ commands: withoutCommand(now.commands, id) })) };
  const full = isFull(commands) && !commands.includes(id);
  return { kind: 'item', label: m.add, disabled: full, title: full ? m.full(MAX_COMMANDS) : undefined,
    run: () => changeQuickAccess((now) => ({ commands: withCommand(now.commands, id), position: now.position === 'off' ? 'above' : now.position })) };
}
