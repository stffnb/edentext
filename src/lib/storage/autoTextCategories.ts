// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An AutoText category is what its entries say, so renaming or deleting one changes each of
// them, and with them what names the category elsewhere: its button on the quick access bar
// or in the Favorites tab and its group in the pane.

import { autoTextEntries, updateAutoText, type AutoTextOutcome } from './autoText.svelte';
import { changeFavorites, favorites } from './favorites.svelte';
import { changeQuickAccess, quickAccess } from './quickAccess.svelte';
import { categoryGroup, foldedGroups, setFoldedGroups } from './textLibrary.svelte';

const PREFIX = 'autoTextIn-';
/** The command a category is on the bar as; null for any other command's id. */
export const categoryCommand = (category: string): string => `${PREFIX}${category}`;
export const categoryOfCommand = (id: string | null): string | null => (id?.startsWith(PREFIX) ? id.slice(PREFIX.length) : null);

function renamed(list: readonly string[], from: string, to: string | null): string[] {
  if (!list.includes(from)) return [...list];
  return [...new Set(list.flatMap((x) => (x !== from ? [x] : to === null ? [] : [to])))];
}

/** Gives every entry of `from` the category `to`; '' deletes the category and keeps its entries. */
export async function moveCategory(from: string, to: string): Promise<AutoTextOutcome> {
  const done = await updateAutoText(autoTextEntries().filter((e) => e.category === from).map((e) => e.id), { category: to });
  if (done !== 'stored') return done;
  const was = categoryCommand(from), is = to ? categoryCommand(to) : null;
  if (quickAccess().commands.includes(was)) changeQuickAccess((now) => ({ commands: renamed(now.commands, was, is) }));
  if (favorites().some((g) => g.commands.includes(was))) {
    changeFavorites((now) => {
      // A command stands once in all groups: where the new name has a button, the old one goes.
      const there = is !== null && now.some((g) => g.commands.includes(is));
      return now.map((g) => ({ ...g, commands: renamed(g.commands, was, there && !g.commands.includes(is) ? null : is) }));
    });
  }
  setFoldedGroups(renamed(foldedGroups(), categoryGroup(from), to ? categoryGroup(to) : null));
  return done;
}
