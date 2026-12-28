// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { t } from '../i18n/i18n.svelte';
import { MAX_FOLDERS, MAX_FOLDER_DEPTH, cleanFolderName, folderClash, type FolderPath } from '../storage/folders';
import { isolated } from '../templates/own';
import { askText } from './PromptDialog.svelte';

// What the pane and the AutoText manager ask about a folder.

/** Asks for a new folder's name; its path, or null. */
export async function askNewFolder(folders: readonly FolderPath[], parent: FolderPath): Promise<FolderPath | null> {
  const m = t().folders;
  if (parent.length >= MAX_FOLDER_DEPTH) { alert(m.tooDeep(MAX_FOLDER_DEPTH)); return null; }
  if (folders.length >= MAX_FOLDERS) { alert(m.tooMany(MAX_FOLDERS)); return null; }
  for (let value = ''; ;) {
    const typed = await askText(m.name, value);
    const name = cleanFolderName(typed ?? '');
    if (!name) return null;
    if (!folderClash(folders, parent, name)) return [...parent, name];
    alert(m.taken);
    value = name;
  }
}

/** The path of `from` once it is called `name` in `parent`; where a folder there has the name,
 *  that one, if the reader wants the two to become one, else null. */
export function placeFor(folders: readonly FolderPath[], from: FolderPath, parent: FolderPath, name: string): FolderPath | null {
  const there = folderClash(folders, parent, name, from);
  return there && !confirm(t().folders.confirmMerge(isolated(there.at(-1)!))) ? null : there ?? [...parent, name];
}

/** Asks for another name for a folder; its new path, or null where it keeps the old one. */
export async function askFolderRename(folders: readonly FolderPath[], from: FolderPath): Promise<FolderPath | null> {
  const old = from.at(-1)!;
  for (let value = old; ;) {
    const typed = await askText(t().folders.name, value);
    const name = cleanFolderName(typed ?? '');
    if (!name || name === old || typed === value && value === old) return null;
    const to = placeFor(folders, from, from.slice(0, -1), name);
    if (to) return to;
    value = name;
  }
}

/** Asks before a folder goes, saying what becomes of what it holds. */
export const confirmFolderDelete = (path: FolderPath, holds: boolean): boolean =>
  confirm([t().folders.confirmDelete(isolated(path.at(-1)!)), holds && t().folders.contentStays].filter(Boolean).join('\n'));
