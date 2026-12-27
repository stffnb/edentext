// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The reader's own templates (File ▸ Save as My Template, New from Template): a real template
// file each, in IndexedDB. A template is two records written in one transaction: `m:<id>` holds
// the fields the gallery lists, `b:<id>` the file, which is read only when it is used.

import { sanitizeNameForFile } from './documentName';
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
};
export type OwnTemplateDraft = { name: string; ext: string; bytes: Uint8Array; preview: Picture | null };
/** Why nothing was stored. `name` = another template has it, and `replace` did not name that one. */
export type Refusal = 'tooLarge' | 'tooMany' | 'total' | 'name' | 'gone' | 'full' | 'blocked';
export type Stored = { ok: true; id: string } | { ok: false; why: Refusal };

export const OWN_TEMPLATES_DB = prefKey('edentext-own-templates');
const STORE = 'templates';
const meta = (id: string) => `m:${id}`;
const body = (id: string) => `b:${id}`;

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
  return { id: r.id, name: r.name, fileName: r.fileName, created: num(r.created), changed: num(r.changed), size: num(r.size), preview };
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

/** The file itself; null when it is gone. */
export const readTemplateBytes = (id: string): Promise<Uint8Array | null> =>
  withDb(async (db) => {
    const raw = await idbRequest<unknown>(db, STORE, 'readonly', (s) => s.get(body(id)));
    return raw instanceof Uint8Array ? raw : null;
  });

// Decided inside the transaction that writes, so two tabs cannot pass a limit or take a name
// together. `decide` returns why not, or does the writing.
async function write(decide: (list: OwnTemplate[], s: IDBObjectStore) => Refusal | null): Promise<Refusal | null> {
  let why: Refusal | null = null;
  try {
    await withDb((db) => idbWrite(db, STORE, (s) => {
      const req = everyMeta(s);
      req.onsuccess = () => {
        why = decide(listOf(req.result), s);
        if (why) s.transaction.abort();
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
    const record: OwnTemplate = {
      id, name, fileName: fileNameOf(name, draft.ext), created: list.find((e) => e.id === id)?.created ?? now, changed: now, size: bytes.length, preview: draft.preview,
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
      const done = await putTemplate({ name: own.name.slice(0, NAME_MAX - end.length) + end, ext: extensionOf(own.fileName), bytes, preview: own.preview });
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
