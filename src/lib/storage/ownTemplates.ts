// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The reader's own templates (File ▸ Save as My Template, New from Template): a real template
// file each, in IndexedDB. A template is two records written in one transaction: `m:<id>` holds
// the fields the gallery lists, `b:<id>` the file, which is read only when it is used.
// `folders` holds those that stay though empty.

import { sanitizeNameForFile } from './documentName';
import { MAX_FOLDERS, allFolders, folderKey, inFolder, placeFolder, readFolderPath, readFolders, type FolderPath } from './folders';
import { DB_WAIT, idbRequest, idbWrite, openDb } from './idb';
import { prefKey } from './prefs';

export const MAX_TEMPLATE_MB = 50;
export const MAX_TEMPLATES = 200;
export const MAX_TEMPLATES_MB = 500;
const MB = 1024 * 1024;
export const NAME_MAX = 120;

/** Bytes, not a Blob: WebKit's private windows store none in IndexedDB. */
export type Picture = { type: string; bytes: Uint8Array };
export type OwnTemplate = {
  id: string; name: string; fileName: string; created: number; changed: number; size: number;
  /** A picture of the first page; without one the gallery draws its sketch. */
  preview: Picture | null;
  /** The names of the folders leading to it; absent outside any. */
  folder?: FolderPath;
};
/** Without a `folder` a template replaced stays in its own. */
export type OwnTemplateDraft = { name: string; ext: string; bytes: Uint8Array; preview: Picture | null; folder?: FolderPath };
/** Why nothing was stored. `name` = another template has it, and `replace` did not name that one. */
export type Refusal = 'tooLarge' | 'tooMany' | 'total' | 'name' | 'gone' | 'full' | 'blocked' | 'folders';
export type Stored = { ok: true; id: string } | { ok: false; why: Refusal };

export const OWN_TEMPLATES_DB = prefKey('edentext-own-templates');
const STORE = 'templates';
const meta = (id: string) => `m:${id}`;
const body = (id: string) => `b:${id}`;
// Outside `m:`, so a version without folders does not see it.
const FOLDERS = 'folders';

const fold = (name: string) => name.trim().toLowerCase();
export const templateNamed = (list: OwnTemplate[], name: string): OwnTemplate | null =>
  list.find((e) => fold(e.name) === fold(name)) ?? null;

export const extensionOf = (fileName: string): string => /\.([a-z]+)$/i.exec(fileName)?.[1].toLowerCase() ?? '';
const fileNameOf = (name: string, ext: string) => `${sanitizeNameForFile(name) || 'template'}.${ext}`;

function readMeta(raw: unknown): OwnTemplate | null {
  const r = raw as Partial<OwnTemplate> | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.fileName !== 'string') return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const { type, bytes } = r.preview ?? {};
  const preview = typeof type === 'string' && type.startsWith('image/') && bytes instanceof Uint8Array ? { type, bytes } : null;
  const folder = readFolderPath(r.folder);
  return { id: r.id, name: r.name, fileName: r.fileName, created: num(r.created), changed: num(r.changed), size: num(r.size), preview, ...(folder.length ? { folder } : {}) };
}

const collator = new Intl.Collator(undefined, { numeric: true });
const listOf = (raw: unknown[]): OwnTemplate[] =>
  raw.map(readMeta).filter((e): e is OwnTemplate => !!e).sort((a, b) => collator.compare(a.name, b.name));
const everyMeta = (s: IDBObjectStore) => s.getAll(IDBKeyRange.bound('m:', 'm:\uffff'));

async function withDb<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openDb(OWN_TEMPLATES_DB, STORE, DB_WAIT);
  try { return await run(db); } finally { db.close(); }
}

/** Every template's fields, by name. Throws where IndexedDB is blocked. */
export const readTemplates = (): Promise<OwnTemplate[]> =>
  withDb(async (db) => listOf(await idbRequest<unknown[]>(db, STORE, 'readonly', everyMeta)));

export const templateFolder = (e: OwnTemplate): FolderPath => e.folder ?? [];
/** Every folder: those kept on their own and those a template is in. */
const foldersOf = (list: OwnTemplate[], kept: FolderPath[]) => allFolders(kept, list.map(templateFolder));
/** Every template's fields and every folder, each in order. */
export const readTemplateLibrary = (): Promise<{ list: OwnTemplate[]; folders: FolderPath[] }> =>
  withDb(async (db) => {
    const list = listOf(await idbRequest<unknown[]>(db, STORE, 'readonly', everyMeta));
    return { list, folders: foldersOf(list, readFolders(await idbRequest(db, STORE, 'readonly', (s) => s.get(FOLDERS)))) };
  });

/** The file itself; null when it is gone. */
export const readTemplateBytes = (id: string): Promise<Uint8Array | null> =>
  withDb(async (db) => {
    const raw = await idbRequest<unknown>(db, STORE, 'readonly', (s) => s.get(body(id)));
    return raw instanceof Uint8Array ? raw : null;
  });

// Decided inside the transaction that writes, so two tabs cannot pass a limit or take a name
// together. `decide` returns why not, or does the writing.
// A folder its last template leaves stays, until it is deleted itself; `folders` changes them.
async function write(decide: (list: OwnTemplate[], s: IDBObjectStore, folders: FolderPath[]) => Refusal | null, change = (folders: FolderPath[]) => folders): Promise<Refusal | null> {
  let why: Refusal | null = null;
  try {
    await withDb((db) => idbWrite(db, STORE, (s) => {
      const req = everyMeta(s);
      req.onsuccess = () => {
        const kept = s.get(FOLDERS);
        kept.onsuccess = () => {
          const list = listOf(req.result), was = foldersOf(list, readFolders(kept.result));
          why = decide(list, s, was);
          if (why) return s.transaction.abort();
          const folders = allFolders(change(was));
          if (folders.length || was.length) s.put({ folders }, FOLDERS);
        };
      };
    }));
    return why;
  } catch (err) {
    if (why) return why;
    console.warn('[templates] not stored:', err);
    return (err as DOMException | null)?.name === 'QuotaExceededError' ? 'full' : 'blocked';
  }
}

const newId = () => `my-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** Stores a template, in place of the one with the id `replace`, whose id and first date it keeps. */
export async function putTemplate(draft: OwnTemplateDraft, replace: string | null = null): Promise<Stored> {
  if (draft.bytes.length > MAX_TEMPLATE_MB * MB) return { ok: false, why: 'tooLarge' };
  const id = replace ?? newId();
  const name = draft.name.trim().slice(0, NAME_MAX);
  // A view of a larger buffer would be stored with all of it.
  const bytes = draft.bytes.slice();
  const why = await write((list, s) => {
    const others = list.filter((e) => e.id !== id);
    if (templateNamed(others, name)) return 'name';
    if (others.length >= MAX_TEMPLATES) return 'tooMany';
    if (others.reduce((sum, e) => sum + e.size, bytes.length) > MAX_TEMPLATES_MB * MB) return 'total';
    const now = Date.now();
    const folder = draft.folder ?? list.find((e) => e.id === id)?.folder ?? [];
    const record: OwnTemplate = {
      id, name, fileName: fileNameOf(name, draft.ext), created: list.find((e) => e.id === id)?.created ?? now, changed: now, size: bytes.length, preview: draft.preview,
      ...(folder.length ? { folder } : {}),
    };
    s.put(record, meta(id));
    s.put(bytes, body(id));
    return null;
  });
  return why ? { ok: false, why } : { ok: true, id };
}

/** Stores a copy of a template under the first of `name (2)`, `name (3)`, … that is free. */
export async function copyTemplate(id: string): Promise<Stored> {
  try {
    const own = (await readTemplates()).find((e) => e.id === id);
    const bytes = own && await readTemplateBytes(id);
    if (!own || !bytes) return { ok: false, why: 'gone' };
    for (let n = 2; ; n++) {
      const end = ` (${n})`;
      const done = await putTemplate({ name: own.name.slice(0, NAME_MAX - end.length) + end, ext: extensionOf(own.fileName), bytes, preview: own.preview, folder: own.folder });
      if (done.ok || done.why !== 'name') return done;
    }
  } catch { return { ok: false, why: 'blocked' }; }
}

export async function renameTemplate(id: string, to: string): Promise<Refusal | null> {
  const name = to.trim().slice(0, NAME_MAX);
  return write((list, s) => {
    const own = list.find((e) => e.id === id);
    if (!own) return 'gone';
    if (templateNamed(list.filter((e) => e.id !== id), name)) return 'name';
    s.put({ ...own, name, fileName: fileNameOf(name, extensionOf(own.fileName)) }, meta(id));
    return null;
  });
}

export const deleteTemplate = (id: string): Promise<Refusal | null> =>
  write((_list, s) => { s.delete(meta(id)); s.delete(body(id)); return null; });

export const moveTemplate = (id: string, folder: FolderPath): Promise<Refusal | null> =>
  write((list, s) => {
    const own = list.find((e) => e.id === id);
    if (!own) return 'gone';
    s.put({ ...own, folder: [...folder] }, meta(id));
    return null;
  });
/** Makes an empty folder. */
export const addTemplateFolder = (path: FolderPath): Promise<Refusal | null> =>
  write((_list, _s, folders) => (folders.length >= MAX_FOLDERS && !folders.some((f) => folderKey(f) === folderKey(path)) ? 'folders' : null), (folders) => [...folders, path]);
/** Makes folders, as many as there may be. */
export const keepTemplateFolders = (paths: readonly FolderPath[]): Promise<Refusal | null> =>
  write(() => null, (folders) => {
    const known = new Set(folders.map(folderKey));
    return [...folders, ...paths.map((p) => placeFolder(known, p)).filter((p) => p.length)];
  });
/** Gives the folder `from`, with all in it, the place `move` says (`relocation`), in one write. */
export const moveTemplateFolder = (from: FolderPath, move: (path: FolderPath) => FolderPath): Promise<Refusal | null> =>
  write((list, s) => {
    for (const e of list) if (inFolder(templateFolder(e), from)) s.put({ ...e, folder: [...move(templateFolder(e))] }, meta(e.id));
    return null;
  }, (folders) => folders.map(move));
