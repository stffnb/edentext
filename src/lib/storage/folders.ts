// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Folders of the AutoText library and of the reader's own templates. A folder is the list of
// names leading to it, never one string: any character may stand in a name. Two spelled alike
// but for case count as one when typed or moved, and stay two where they already are.

export type FolderPath = readonly string[];
export const MAX_FOLDER_DEPTH = 5;
export const MAX_FOLDERS = 500;
export const FOLDER_NAME_MAX = 120;

/** What a path is compared and stored as a key by. */
export const folderKey = (path: FolderPath): string => JSON.stringify(path);
export const samePath = (a: FolderPath, b: FolderPath): boolean => a.length === b.length && inFolder(a, b);
/** Whether `path` is `folder` or lies below it. */
export const inFolder = (path: FolderPath, folder: FolderPath): boolean => folder.every((name, i) => path[i] === name);

const SEPARATOR = ' › ';
/** A path as it is shown, and read back only by `folderNamed`. */
export const folderLabel = (path: FolderPath): string => path.join(SEPARATOR);

/** A typed or foreign name as a folder may have it; '' for none. */
export const cleanFolderName = (name: string): string =>
  [...name.slice(0, 10 * FOLDER_NAME_MAX).replace(/[\s\p{Cc}]+/gu, ' ').trim()].slice(0, FOLDER_NAME_MAX).join('').trim();

/** A stored path, up to its first name that is none; no more than `max` deep. */
export function readFolderPath(raw: unknown, max = MAX_FOLDER_DEPTH): string[] {
  if (!Array.isArray(raw)) return [];
  const names = raw.slice(0, max);
  const end = names.findIndex((n) => typeof n !== 'string' || !n.trim());
  return end < 0 ? names : names.slice(0, end);
}
/** The folders kept on their own, as a record or a file holds them (`{ folders }`). */
export function readFolders(raw: unknown): FolderPath[] {
  const list = (raw as { folders?: unknown } | null | undefined)?.folders;
  return Array.isArray(list) ? list.slice(0, 10 * MAX_FOLDERS).map((p) => readFolderPath(p)).filter((p) => p.length) : [];
}

const collator = new Intl.Collator(undefined, { numeric: true });
/** By name at each level, a folder before what is in it. */
export function comparePaths(a: FolderPath, b: FolderPath): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const by = collator.compare(a[i], b[i]) || Number(a[i] > b[i]) - Number(a[i] < b[i]);
    if (by) return by;
  }
  return a.length - b.length;
}
/** Every folder the paths name, those above included, each once and in order. */
export function allFolders(...lists: Iterable<FolderPath>[]): FolderPath[] {
  const all = new Map<string, FolderPath>();
  for (const list of lists) {
    for (const path of list) {
      for (let p = path; p.length && !all.has(folderKey(p)); p = p.slice(0, -1)) all.set(folderKey(p), p);
    }
  }
  return [...all.values()].sort(comparePaths);
}

const alike = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** The folder in `parent` that has the name already, whatever its case; `own` aside. */
export const folderClash = (folders: readonly FolderPath[], parent: FolderPath, name: string, own: FolderPath | null = null): FolderPath | null =>
  folders.find((f) => f.length === parent.length + 1 && inFolder(f, parent) && alike(f[parent.length], name) && !(own && samePath(f, own))) ?? null;

/** How paths change when the folder `from` becomes `to`: where a name is there already, the
 *  two become one. A folder deleted is moved so to the one above it. */
export function relocation(folders: readonly FolderPath[], from: FolderPath, to: FolderPath): (path: FolderPath) => FolderPath {
  const others = folders.filter((f) => !inFolder(f, from));
  const known = new Map<string, FolderPath>();
  return (path) => {
    if (!inFolder(path, from)) return path;
    const key = folderKey(path);
    let next = known.get(key);
    if (!next) {
      next = [];
      for (const name of [...to, ...path.slice(from.length)]) {
        const place: FolderPath = next;
        const there = others.some((f) => samePath(f, [...place, name])) ? null : folderClash(others, place, name);
        next = there ?? [...place, name];
      }
      known.set(key, next);
    }
    return next;
  };
}

/** Why `from` cannot go into `parent`: it is or lies in it, or its levels would be too many. */
export function moveProblem(folders: readonly FolderPath[], from: FolderPath, parent: FolderPath): 'self' | 'depth' | null {
  if (inFolder(parent, from)) return 'self';
  const deepest = folders.reduce((n, f) => (inFolder(f, from) ? Math.max(n, f.length) : n), from.length);
  return parent.length + deepest - from.length + 1 > MAX_FOLDER_DEPTH ? 'depth' : null;
}

/** The folder a typed label names: one there is, a new one below it, or a new one at the top. */
export function folderNamed(text: string, folders: readonly FolderPath[]): FolderPath {
  const typed = text.trim();
  if (!typed) return [];
  const there = folders.find((f) => folderLabel(f) === typed) ?? folders.find((f) => alike(folderLabel(f), typed));
  if (there) return there;
  const above = folders.filter((f) => alike(typed.slice(0, folderLabel(f).length + SEPARATOR.length), folderLabel(f) + SEPARATOR))
    .sort((a, b) => folderLabel(b).length - folderLabel(a).length)[0];
  const rest = above ? typed.slice(folderLabel(above).length).split(SEPARATOR.trim()) : [typed];
  return [...(above ?? []), ...rest.map(cleanFolderName).filter(Boolean)];
}

/** `names` as a folder there may be: itself, or the nearest one above it once there are too
 *  many. `known` holds the keys of all folders and takes the new ones; the outermost `free`
 *  levels always may be made. */
export function placeFolder(known: Set<string>, names: FolderPath, free = 0): FolderPath {
  for (let n = 1; n <= names.length; n++) {
    const key = folderKey(names.slice(0, n));
    if (known.has(key)) continue;
    if (n > free && known.size >= MAX_FOLDERS) return names.slice(0, n - 1);
    known.add(key);
  }
  return names;
}
