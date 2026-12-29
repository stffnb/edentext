// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { DB_WAIT, openDb, idbRequest } from './idb';
import { volatile } from './docScope';
import { pathHandle, pathOf } from './desktopFiles';
import { prefs, prefKey } from './prefs';

// The files this browser can reopen, most recent first. Name and time go in
// localStorage so the menu draws synchronously; the FileSystemFileHandle that reopens
// one is structured-cloneable but not JSON, so it lives in IndexedDB beside it.
const KEY = 'edentext-recent-files';
// Namespaced like the list, so an embedded editor's sweep never drops the full editor's handles.
const DB_NAME = prefKey('edentext-recent');
const STORE = 'handles';
const MAX = 8;

export type RecentFile = {
  /** Stable within this browser: the id of its handle record. */
  id: string;
  name: string;
  /** Epoch ms of the last open or save. */
  at: number;
};

export function loadRecentFiles(): RecentFile[] {
  try {
    const list = JSON.parse(prefs.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((f) => f && typeof f.name === 'string') : [];
  } catch {
    return [];
  }
}

function write(list: RecentFile[]): void {
  try {
    if (list.length) prefs.setItem(KEY, JSON.stringify(list));
    else prefs.removeItem(KEY);
  } catch { /* a full or blocked localStorage costs the list, not the save */ }
}

/**
 * Record a file as just used. Without a handle nothing can ever reopen the entry
 * (no File System Access API, or a template), so none is recorded. A handle already
 * in the list keeps its id — the same file opened twice is one entry, moved to the top.
 */
export async function rememberRecentFile(name: string, handle: FileSystemFileHandle | null): Promise<RecentFile[]> {
  const list = loadRecentFiles();
  // A file name tells of its content, so nothing is recorded while nothing is to be stored.
  if (!handle || volatile) return list;
  const existing = await findEntry(list, name, handle);
  const id = existing?.id ?? newId(list);
  const next = [{ id, name, at: Date.now() }, ...list.filter((f) => f.id !== id)].slice(0, MAX);
  write(next);
  await putHandle(id, handle);
  await sweepHandles(next);
  return next;
}

// Two files remembered within one millisecond must not share an id — the second
// would replace the first. A session counter keeps them apart; the check against
// the list covers ids from earlier sessions.
let seq = 0;
function newId(list: RecentFile[]): string {
  let id: string;
  do id = `f${Date.now().toString(36)}${(seq++).toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
  while (list.some((f) => f.id === id));
  return id;
}

/** Drop one entry (a dead one, on a failed reopen) and its stored handle. */
export function forgetRecentFile(id: string): RecentFile[] {
  const next = loadRecentFiles().filter((f) => f.id !== id);
  write(next);
  void sweepHandles(next);
  return next;
}

export function forgetRecentFiles(): void {
  write([]);
  void sweepHandles([]);
}

/** Drop every entry with no stored handle — nothing can reopen those. Run at startup. */
export async function pruneRecentFiles(): Promise<RecentFile[]> {
  const dead = new Set<string>();
  try {
    for (const f of loadRecentFiles()) if (!(await readHandle(f.id))) dead.add(f.id);
  } catch { /* no answer says nothing about an entry */ }
  const list = loadRecentFiles(), kept = list.filter((f) => !dead.has(f.id));
  if (kept.length !== list.length) write(kept);
  return kept;
}

// The entry of this very file, else one of its name that has lost its handle: another file of the
// same name keeps its own, as another tab's document may be bound to it by that id.
// isSameEntry is the only way to compare two handles; it is async, so this walks.
async function findEntry(list: RecentFile[], name: string, handle: FileSystemFileHandle): Promise<RecentFile | undefined> {
  let lost: RecentFile | undefined;
  for (const f of list) {
    const known = await readHandle(f.id).catch(() => undefined);
    if (known === null && f.name === name) lost ??= f;
    if (!known) continue;
    // A real handle throws when compared with a path handle.
    if (pathOf(known) || pathOf(handle) ? pathOf(known) === pathOf(handle) : await known.isSameEntry(handle)) return f;
  }
  return lost;
}

async function putHandle(id: string, handle: FileSystemFileHandle): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb(DB_NAME, STORE);
    // A path handle is stored as its path; it is not structured-cloneable.
    const path = pathOf(handle);
    await idbRequest(db, STORE, 'readwrite', (s) => s.put(path ? { path } : handle, id));
    db.close();
  } catch { /* no handle stored: the entry is then a name only */ }
}

export const getHandle = (id: string): Promise<FileSystemFileHandle | null> => readHandle(id).catch(() => null);

// Null where there is none; throws where the store gives no answer.
async function readHandle(id: string): Promise<FileSystemFileHandle | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openDb(DB_NAME, STORE, DB_WAIT);
  try {
    const handle = await idbRequest<FileSystemFileHandle | { path: string } | undefined>(db, STORE, 'readonly', (s) => s.get(id));
    return handle && 'path' in handle ? pathHandle(handle.path) : handle ?? null;
  } finally { db.close(); }
}

async function sweepHandles(list: RecentFile[]): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb(DB_NAME, STORE);
    const keys = await idbRequest<IDBValidKey[]>(db, STORE, 'readonly', (s) => s.getAllKeys());
    for (const key of keys) {
      if (!list.some((f) => f.id === String(key))) await idbRequest(db, STORE, 'readwrite', (s) => s.delete(key));
    }
    db.close();
  } catch { /* nothing to sweep */ }
}

/**
 * The bytes of a recent file. 'gone' = no handle, or the file no longer exists — the
 * entry is dead; 'denied' = read permission (re-asked after a reload) was not granted
 * this time, or the store gave no answer — the entry stays. Opening needs only 'read'; Save re-prompts on its own.
 */
export async function readRecentFile(id: string): Promise<{ bytes: Uint8Array; handle: FileSystemFileHandle; name: string } | 'gone' | 'denied'> {
  let handle: FileSystemFileHandle | null;
  try { handle = await readHandle(id); } catch { return 'denied'; }
  if (!handle) return 'gone';
  type Permissioned = FileSystemFileHandle & {
    queryPermission?: (d: { mode: string }) => Promise<PermissionState>;
    requestPermission?: (d: { mode: string }) => Promise<PermissionState>;
  };
  const h = handle as Permissioned;
  let state = (await h.queryPermission?.({ mode: 'read' })) ?? 'granted';
  if (state === 'prompt') state = (await h.requestPermission?.({ mode: 'read' })) ?? 'denied';
  if (state !== 'granted') return 'denied';
  try {
    const file = await handle.getFile();
    return { bytes: new Uint8Array(await file.arrayBuffer()), handle, name: file.name };
  } catch (err) {
    if ((err as DOMException)?.name === 'NotFoundError') return 'gone';
    throw err;
  }
}
