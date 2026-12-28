// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoText library as a reactive singleton: F3 and the menus read it at once, every change
// is stored first and shown then, so what is listed is what is kept. Another tab's changes come
// over a channel by id. Without a database the entries stay in the localStorage list.

import {
  AUTOTEXT_KEY, FOLDERS_ID, addRecords, deleteRecords, folderOf, inFolderOf, patchRecords, patched, readKeptFolders, readListed, readListedFolders, readRecords,
  readRecordsOf, sortEntries, takeOverListed, writeListed, type AutoTextDraft, type AutoTextEntry, type AutoTextPatch, type FolderChange,
} from './autoText';
import { autoTextLimit, type AutoTextLimit } from './autoTextLimits';
import { MAX_FOLDERS, allFolders, inFolder, type FolderPath } from './folders';
import { prefKey } from './prefs';

let current = $state.raw<AutoTextEntry[]>(sortEntries(readListed() ?? []));
// The entries that live in the localStorage list, and whether there is a database at all.
let listed = $state.raw<ReadonlySet<string>>(new Set(current.map((e) => e.id)));
// The folders kept on their own; every other one is there by an entry in it.
let kept = $state.raw<FolderPath[]>(readListedFolders());
const folders = $derived(allFolders(kept, current.map(folderOf)));
let database = $state(typeof indexedDB !== 'undefined');

export const autoTextEntries = (): AutoTextEntry[] => current;
/** Every folder, empty ones and those above others included, in the order of the tree. */
export const autoTextFolders = (): FolderPath[] => folders;
/** Whether entries are kept where only a few have room, the database being blocked or full. */
export const autoTextLimited = (): boolean => !database || listed.size > 0;

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(prefKey(AUTOTEXT_KEY));
// The folders' record goes along as one more id, which an earlier version finds no entry under.
const tell = (ids: string[]) => channel?.postMessage([...ids, FOLDERS_ID]);

// One thing at a time: a load never puts back what a change behind it took out.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run);
  queue = next.catch(() => {});
  return next;
}

async function load(): Promise<void> {
  let records: AutoTextEntry[] = [];
  let stored: FolderPath[] = [];
  let moved = false;
  if (typeof indexedDB !== 'undefined') {
    // A list that cannot be moved (a full storage) stays where it is, and usable.
    try { moved = await takeOverListed(); } catch { /* shown from the list below */ }
    try {
      ({ entries: records, folders: stored } = await readRecords());
      database = true;
    } catch { database = false; }
  }
  const known = new Set(records.map((e) => e.id));
  const rest = (readListed() ?? []).filter((e) => !known.has(e.id));
  listed = new Set(rest.map((e) => e.id));
  current = sortEntries([...records, ...rest]);
  kept = allFolders(stored, readListedFolders());
  if (moved) tell([...known]);
}
const loaded = inTurn(load);
/** Resolves once the stored entries are in. */
export const autoTextLoaded = (): Promise<void> => loaded;

// What stands under `ids` now, in place of what stood there.
function show(ids: string[], entries: AutoTextEntry[]): void {
  const gone = new Set(ids);
  current = sortEntries([...current.filter((e) => !gone.has(e.id)), ...entries]);
}
function writeList(ids: string[], entries: AutoTextEntry[], change: FolderChange = (list) => list): void {
  const gone = new Set(ids);
  // As it stands now: another tab without a database writes the same list.
  const next = [...(readListed() ?? current.filter((e) => listed.has(e.id))).filter((e) => !gone.has(e.id)), ...entries];
  writeListed(next, allFolders(change(readListedFolders())));
  listed = new Set(next.map((e) => e.id));
}
async function readFolders(): Promise<void> {
  kept = allFolders(database ? await readKeptFolders() : [], readListedFolders());
}

/** Whether a change was stored, or what refused it: the browser's storage or a limit. */
export type AutoTextOutcome = 'stored' | 'storage' | 'folders' | AutoTextLimit;

// Stored, then shown; nothing is changed where the storage or a limit refuses.
function change(run: () => Promise<{ ids: string[]; entries: AutoTextEntry[] } | Exclude<AutoTextOutcome, 'stored' | 'storage'>>): Promise<AutoTextOutcome> {
  return inTurn(async () => {
    try {
      const done = await run();
      if (typeof done === 'string') return done;
      const { ids, entries } = done;
      show(ids, entries);
      tell(ids);
      await readFolders().catch(() => {});
      return 'stored';
    } catch (err) {
      console.warn('[autotext] not stored:', err);
      return 'storage';
    }
  });
}

let seq = 0;
const newId = () => `e${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Adds entries, and `folders` that stay without one, all or none; the caller has seen to the names (`autoTextClash`). */
export function addAutoText(drafts: AutoTextDraft[], more: readonly FolderPath[] = []): Promise<AutoTextOutcome> {
  const entries: AutoTextEntry[] = drafts.map((d) => ({ ...d, id: newId() }));
  const ids = entries.map((e) => e.id);
  const keep: FolderChange | undefined = more.length ? (list) => [...list, ...more] : undefined;
  return change(async () => {
    const limit = autoTextLimit(current, entries);
    if (limit) return limit;
    if (database) await addRecords(entries, keep);
    else writeList([], entries, keep);
    return { ids, entries };
  });
}
/** Makes an empty folder. */
export const addAutoTextFolder = (path: FolderPath): Promise<AutoTextOutcome> => change(async () => {
  if (folders.length >= MAX_FOLDERS) return 'folders';
  const keep: FolderChange = (list) => [...list, path];
  if (database) await addRecords([], keep);
  else writeList([], [], keep);
  return { ids: [], entries: [] };
});

async function patch(own: AutoTextEntry[], by: AutoTextPatch, keep?: FolderChange): Promise<{ ids: string[]; entries: AutoTextEntry[] }> {
  const inList = own.filter((e) => listed.has(e.id)).map((e) => patched(e, by));
  const stored = own.filter((e) => !listed.has(e.id));
  if (stored.length || (keep && database)) await patchRecords(stored, by, keep);
  if (inList.length || (keep && (!database || readListedFolders().length))) writeList(inList.map((e) => e.id), inList, keep);
  return { ids: own.map((e) => e.id), entries: [...inList, ...(stored.length ? await readRecordsOf(stored.map((e) => e.id)) : [])] };
}
// A folder its last entry leaves stays, until it is deleted itself.
const staying = (own: AutoTextEntry[]): FolderChange => {
  const left = allFolders(own.map(folderOf));
  return (list) => [...list, ...left];
};

/** Changes what `by` names in the entries of these ids. */
export function updateAutoText(ids: string[], by: Partial<AutoTextDraft>): Promise<AutoTextOutcome> {
  return change(async () => {
    const wanted = new Set(ids);
    const own = current.filter((e) => wanted.has(e.id));
    // A name or a folder is always taken: it is what an entry over a limit is tidied up by.
    const limit = by.content && autoTextLimit(current, own.map((e) => ({ ...e, ...by })), own);
    if (limit) return limit;
    return patch(own, by, 'category' in by && own.some((e) => e.category) ? staying(own) : undefined);
  });
}

/** Gives the folder `from`, with all in it, the place `move` says (`relocation`), in one write. */
export function moveAutoTextFolder(from: FolderPath, move: (path: FolderPath) => FolderPath): Promise<AutoTextOutcome> {
  return change(async () => {
    const all = [...folders.filter((f) => inFolder(f, from)), from.slice(0, -1)];
    return patch(current.filter((e) => inFolder(folderOf(e), from)), (e) => inFolderOf(move(folderOf(e))), (list) => [...list, ...all].map(move));
  });
}

export function removeAutoText(ids: string[]): Promise<AutoTextOutcome> {
  return change(async () => {
    const wanted = new Set(ids);
    const own = current.filter((e) => wanted.has(e.id));
    const keep = own.some((e) => e.category) ? staying(own) : undefined;
    const inList = ids.filter((id) => listed.has(id));
    const stored = ids.filter((id) => !listed.has(id));
    if (stored.length) await deleteRecords(stored, keep);
    if (inList.length) writeList(inList, [], keep);
    return { ids, entries: [] };
  });
}

if (channel) {
  // Node's keeps a process alive for a listening channel.
  (channel as unknown as { unref?: () => void }).unref?.();
  channel.onmessage = (e: MessageEvent<string[]>) => void inTurn(async () => {
    try { show(e.data, await readRecordsOf(e.data)); await readFolders(); } catch { /* read again at the next start */ }
  });
}
// The localStorage list changed in another tab: one without a database, or an earlier version's.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === prefKey(AUTOTEXT_KEY)) void inTurn(load); });
