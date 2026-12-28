// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An AutoText folder is what its entries say, so renaming, moving or deleting one changes each
// of them, and with them what names the folder elsewhere: its button on the quick access bar
// or in the Favorites tab and its group in the pane.

import { autoTextFolders, moveAutoTextFolder, type AutoTextOutcome } from './autoText.svelte';
import { changeFavorites, favorites } from './favorites.svelte';
import { inFolder, readFolderPath, relocation, samePath, type FolderPath } from './folders';
import { changeQuickAccess, quickAccess } from './quickAccess.svelte';
import { moveFolded } from './textLibrary.svelte';

// An outermost folder's id is its name, as it was when there were no others.
const TOP = 'autoTextIn-', BELOW = 'autoTextAt-';
/** The command a folder is on the bar as. */
export const folderCommand = (path: FolderPath): string => (path.length === 1 ? `${TOP}${path[0]}` : `${BELOW}${JSON.stringify(path)}`);
/** The folder a command stands for; null for any other command's id. */
export function folderOfCommand(id: string | null): FolderPath | null {
  if (id?.startsWith(TOP)) return [id.slice(TOP.length)];
  if (!id?.startsWith(BELOW)) return null;
  try {
    const path = readFolderPath(JSON.parse(id.slice(BELOW.length)));
    return path.length ? path : null;
  } catch { return null; }
}

/** Makes the folder `from` the folder `to`, with all in it; null deletes it, and what it holds
 *  moves one level up. Where a name is taken, the two folders become one. */
export async function moveFolder(from: FolderPath, to: FolderPath | null): Promise<AutoTextOutcome> {
  const move = relocation(autoTextFolders(), from, to ?? from.slice(0, -1));
  const done = await moveAutoTextFolder(from, move);
  if (done !== 'stored') return done;
  const renamed = (id: string): string | null => {
    const path = folderOfCommand(id);
    if (!path || !inFolder(path, from)) return id;
    return to === null && samePath(path, from) ? null : folderCommand(move(path));
  };
  const all = (ids: readonly string[]) => [...new Set(ids.map(renamed).filter((id) => id !== null))];
  const touched = (ids: readonly string[]) => ids.some((id) => renamed(id) !== id);
  if (touched(quickAccess().commands)) changeQuickAccess((now) => ({ commands: all(now.commands) }));
  if (favorites().some((g) => touched(g.commands))) {
    changeFavorites((now) => {
      // A command stands once in all groups: where the new name has a button, the old one goes.
      const there = new Set(now.flatMap((g) => g.commands).filter((id) => renamed(id) === id));
      const free = (id: string) => { const next = renamed(id); return next === id || (next !== null && !there.has(next) && !!there.add(next)); };
      return now.map((g) => ({ ...g, commands: all(g.commands.filter(free)) }));
    });
  }
  moveFolded('text', from, (path) => (to === null && samePath(path, from) ? null : move(path)));
  return done;
}
