// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoText library as a file: what the manager exports and imports.

import type { Schema } from '@tiptap/pm/model';
import { foreignAutoText } from '../editor/autoTextContent';
import { storedListJson } from '../utils/orderedListTypes';
import { entryForShortcut, folderOf, freeName, inFolderOf, readEntry, type AutoTextDraft, type AutoTextEntry } from './autoText';
import { MAX_FOLDERS, MAX_FOLDER_DEPTH, allFolders, cleanFolderName, folderKey, placeFolder, readFolders, type FolderPath } from './folders';

export const AUTOTEXT_FORMAT = 'edentext-autotext';
// Still 1 with folders: a version that knows only categories reads the file, and shows what
// lies in subfolders in their category.
export const AUTOTEXT_VERSION = 1;
// An earlier version's file may hold a longer category than can be typed now.
const CATEGORY_MAX = 1000;

/** The library's file piece by piece, so a large one can be written without a pause. */
export function* autoTextFileParts(entries: readonly AutoTextEntry[], folders: readonly FolderPath[] = []): Generator<string> {
  yield `{"format":"${AUTOTEXT_FORMAT}","version":${AUTOTEXT_VERSION},"entries":[`;
  for (const [i, { name, shortcut, category, sub, content }] of entries.entries()) {
    yield (i ? ',' : '') + JSON.stringify({ name, shortcut, category, sub, content: storedListJson(content) });
  }
  yield `]${folders.length ? `,"folders":${JSON.stringify(folders)}` : ''}}`;
}
export const autoTextFile = (entries: readonly AutoTextEntry[], folders: readonly FolderPath[] = []): string => [...autoTextFileParts(entries, folders)].join('');

/** `add` goes to `addAutoText`; the rest counts entries: already in the library, added
 *  without their shortcut as it is taken, holding nothing this version can read, and put
 *  into a higher folder than the file says, as there are too many levels or folders. */
export type AutoTextImport = { add: AutoTextDraft[]; folders: FolderPath[]; skipped: number; noShortcut: number; unreadable: number; raised: number };

/** What a file adds to the library `own`, or null for one that is no AutoText file, is a
 *  newer version's or is broken anywhere: then nothing of it is taken. */
export function readAutoTextFile(text: string, own: readonly AutoTextEntry[], schema: Schema, there: readonly FolderPath[] = []): AutoTextImport | null {
  const steps = readAutoTextSteps(text, own, schema, there);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The same, giving way after each entry; yields how many are read. */
export function* readAutoTextSteps(text: string, own: readonly AutoTextEntry[], schema: Schema, there: readonly FolderPath[] = []): Generator<number, AutoTextImport | null> {
  let drafts: (AutoTextDraft | null)[];
  let kept: FolderPath[];
  let deep: Set<number>;
  try {
    const file = JSON.parse(text);
    if (file?.format !== AUTOTEXT_FORMAT || !(file.version >= 1 && file.version <= AUTOTEXT_VERSION) || !Array.isArray(file.entries)) return null;
    drafts = file.entries.map(readEntry);
    deep = new Set(file.entries.flatMap((e: { sub?: unknown }, i: number) => (Array.isArray(e?.sub) && e.sub.length >= MAX_FOLDER_DEPTH ? [i] : [])));
    kept = readFolders(file);
  } catch {
    return null;
  }
  const out: AutoTextImport = { add: [], folders: [], skipped: 0, noShortcut: 0, unreadable: 0, raised: 0 };
  const known = new Set(allFolders(there, own.map(folderOf)).map(folderKey));
  // The folder where it may be made, else the nearest one above it. A category always may, as before there were folders.
  const place = (path: FolderPath): FolderPath => {
    const [top, ...below] = path;
    return placeFolder(known, [top.trim().slice(0, CATEGORY_MAX), ...below.map(cleanFolderName).filter(Boolean)], 1);
  };
  const library: AutoTextEntry[] = [...own];
  const names = new Set(own.map((e) => e.name));
  const said = (content: AutoTextDraft['content']) => JSON.stringify(foreignAutoText(content, schema));
  for (const [i, draft] of drafts.entries()) {
    yield i;
    const name = draft?.name.trim();
    if (!draft || !name) return null;
    const content = foreignAutoText(draft.content, schema);
    if (!content) { out.unreadable++; continue; }
    // Under its own name or the number an earlier import gave it.
    const same = library.filter((e) => e.name === name || (e.name.startsWith(`${name} (`) && /^\d+\)$/.test(e.name.slice(name.length + 2))));
    const json = JSON.stringify(content);
    if (same.some((e) => said(e.content) === json)) { out.skipped++; continue; }
    let shortcut = draft.shortcut.trim();
    if (entryForShortcut(library, shortcut)) { shortcut = ''; out.noShortcut++; }
    const from = folderOf(draft), folder = draft.category.trim() ? place(from) : [];
    if (deep.has(i) || (folder.length && folder.length < from.length)) out.raised++;
    const add = { name: freeName(name, names), shortcut, content, ...inFolderOf(folder) };
    names.add(add.name);
    library.push({ ...add, id: '' });
    out.add.push(add);
  }
  for (const path of kept) {
    if (known.size >= MAX_FOLDERS) break;
    const folder = path[0].trim() ? place(path) : [];
    if (folder.length) out.folders.push(folder);
  }
  return out;
}
