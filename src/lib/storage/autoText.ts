// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoText library's records: named blocks of text kept beside the documents, not in
// one, so they outlive the document that made them. Each entry is a record of its own in
// IndexedDB; a list in localStorage (an earlier version's, or a session's that got no
// database) is taken over from there. The live list is autoText.svelte.ts.

import type { JSONContent } from '@tiptap/core';
import { fnv1a } from '../utils/hash';
import { readStoredLists, storedListJson } from '../utils/orderedListTypes';
import { DB_WAIT, idbRequest, idbWrite, openDb } from './idb';
import { prefs, prefKey } from './prefs';

export type AutoTextContent = JSONContent[] | string;
export type AutoTextEntry = {
  id: string;
  name: string;
  /** Typed in the text, then F3; matched ignoring case. */
  shortcut: string;
  /** '' for an entry in none. A category exists as long as an entry names it. */
  category: string;
  /** The entry's nodes, or the HTML an entry stored before they were kept as JSON. */
  content: AutoTextContent;
};
export type AutoTextDraft = Omit<AutoTextEntry, 'id'>;

export const AUTOTEXT_KEY = 'edentext-autotext';
// Namespaced like the list, so an embedded editor has a library of its own.
const DB_NAME = prefKey(AUTOTEXT_KEY);
const STORE = 'entries';

/** An entry read from anywhere, or null for anything else; an older one's `html` is its content. */
export function readEntry(value: unknown): (AutoTextDraft & { id: string | null }) | null {
  const e = value as Record<string, unknown> | null;
  if (!e || typeof e !== 'object' || typeof e.name !== 'string') return null;
  const raw = Array.isArray(e.content) || typeof e.content === 'string' ? e.content : e.html;
  if (!Array.isArray(raw) && typeof raw !== 'string') return null;
  return {
    id: typeof e.id === 'string' && e.id ? e.id : null,
    name: e.name,
    shortcut: typeof e.shortcut === 'string' ? e.shortcut : '',
    category: typeof e.category === 'string' ? e.category : '',
    content: readStoredLists(raw) as AutoTextContent,
  };
}

// The id a listed entry gets from what it says, so two tabs taking the same list over at
// once, or one doing it again after an interruption, write the same record.
function listedId(e: AutoTextDraft): string {
  const text = JSON.stringify([e.name, e.shortcut, e.content]);
  return `l${fnv1a(text).toString(36)}-${fnv1a(`${text.length}${text.slice(text.length >> 1)}`).toString(36)}`;
}

/** The entries listed in localStorage; null where the list cannot be read. */
export function readListed(raw = listedRaw()): AutoTextEntry[] | null {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return null;
    return data.map(readEntry).filter((e) => !!e).map((e) => ({ ...e, id: e.id ?? listedId(e) }));
  } catch {
    return null;
  }
}
function listedRaw(): string | null {
  try { return prefs.getItem(AUTOTEXT_KEY); } catch { return null; }
}

/** Throws where localStorage is full or blocked. */
export function writeListed(list: AutoTextEntry[]): void {
  if (list.length) prefs.store(AUTOTEXT_KEY, JSON.stringify(storedListJson(list)));
  else prefs.removeItem(AUTOTEXT_KEY);
}

/** The first of `name`, `name (2)`, … that is free. */
export function freeName(name: string, taken: { has(name: string): boolean }): string {
  if (!taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name} (${n})`)) n++;
  return `${name} (${n})`;
}

async function withDb<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openDb(DB_NAME, STORE, DB_WAIT);
  try { return await run(db); } finally { db.close(); }
}
const all = async (db: IDBDatabase): Promise<AutoTextEntry[]> =>
  (await idbRequest<AutoTextEntry[]>(db, STORE, 'readonly', (s) => s.getAll())).map(readEntry).filter((e): e is AutoTextEntry => !!e?.id);
// Plain JSON: neither a proxy nor an attribute object without a prototype is stored.
const record = (e: AutoTextEntry): AutoTextEntry => JSON.parse(JSON.stringify(storedListJson(e)));

/** Every stored record. Throws where IndexedDB is blocked. */
export const readRecords = (): Promise<AutoTextEntry[]> => withDb(all);

/** The records under `ids`; one that is gone is left out. */
export const readRecordsOf = (ids: string[]): Promise<AutoTextEntry[]> => withDb(async (db) => {
  const out: AutoTextEntry[] = [];
  for (const id of ids) {
    const e = readEntry(await idbRequest(db, STORE, 'readonly', (s) => s.get(id)));
    if (e?.id) out.push(e as AutoTextEntry);
  }
  return out;
});

/** Writes new entries, all or none. */
export const addRecords = (entries: AutoTextEntry[]): Promise<void> =>
  withDb((db) => idbWrite(db, STORE, (s) => { for (const e of entries) s.put(record(e), e.id); }));

/** Changes the stored records of `entries` by `patch`, so what another tab changed meanwhile
 *  stays; one no longer stored is written whole. */
export const patchRecords = (entries: AutoTextEntry[], patch: Partial<AutoTextDraft>): Promise<void> =>
  withDb((db) => idbWrite(db, STORE, (s) => {
    for (const e of entries) {
      const req = s.get(e.id);
      req.onsuccess = () => { s.put(record({ ...(req.result ?? e), ...patch }), e.id); };
    }
  }));

export const deleteRecords = (ids: string[]): Promise<void> =>
  withDb((db) => idbWrite(db, STORE, (s) => { for (const id of ids) s.delete(id); }));

/**
 * Moves the list in localStorage into the records: written, read back and compared, and only
 * then removed. A record already there is left alone, and a name in use gets a number, so
 * nothing is replaced. Resolves true when it moved something; throws with the list in place.
 */
export async function takeOverListed(): Promise<boolean> {
  if (!listedRaw()) return false;
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks?.request ? locks.request(`${DB_NAME}-takeover`, move) : move();
}

async function move(): Promise<boolean> {
  const raw = listedRaw();
  const listed = readListed(raw);
  if (!raw || !listed) return false;
  await withDb(async (db) => {
    const there = new Map((await all(db)).map((e) => [e.id, e]));
    const names = new Set([...there.values()].map((e) => e.name));
    const add: AutoTextEntry[] = [];
    for (const e of listed) {
      const known = there.get(e.id);
      // An id of its own (not the listed one) may have been edited since: then both stay.
      const id = known && !sameEntry(known, e) ? listedId(e) : e.id;
      if (there.has(id)) continue;
      const entry = record({ ...e, id, name: freeName(e.name, names) });
      names.add(entry.name);
      there.set(id, entry);
      add.push(entry);
    }
    if (!add.length) return;
    await idbWrite(db, STORE, (s) => {
      for (const e of add) {
        const req = s.get(e.id);
        req.onsuccess = () => { if (!req.result) s.put(e, e.id); };
      }
    });
    const stored = new Map((await all(db)).map((e) => [e.id, e]));
    for (const e of add) {
      const back = stored.get(e.id);
      if (!back || JSON.stringify(back.content) !== JSON.stringify(readStoredLists(e.content))) throw new Error('The AutoText list did not read back as written');
    }
  });
  if (listedRaw() === raw) prefs.removeItem(AUTOTEXT_KEY);
  return true;
}
const sameEntry = (a: AutoTextEntry, b: AutoTextEntry): boolean =>
  a.name === b.name && a.shortcut === b.shortcut && a.category === b.category && JSON.stringify(a.content) === JSON.stringify(b.content);

/** The entry a typed shortcut names, matched as LibreOffice matches it: ignoring case. */
export function entryForShortcut(list: AutoTextEntry[], word: string): AutoTextEntry | null {
  const key = word.trim().toLowerCase();
  return key ? list.find((e) => e.shortcut.toLowerCase() === key) ?? null : null;
}

/** What of a wanted name and shortcut another entry than `own` already uses. */
export function autoTextClash(list: AutoTextEntry[], name: string, shortcut: string, own: string | null = null): { name: boolean; shortcut: AutoTextEntry | null } {
  const others = list.filter((e) => e.id !== own);
  return { name: others.some((e) => e.name === name.trim()), shortcut: entryForShortcut(others, shortcut) };
}

const collator = new Intl.Collator(undefined, { numeric: true });
export const sortEntries = (list: AutoTextEntry[]): AutoTextEntry[] => [...list].sort((a, b) => collator.compare(a.name, b.name));

export type AutoTextGroup = { category: string; entries: AutoTextEntry[] };
/** The entries by category, in the order of its names; those without one last. */
export function groupEntries(list: AutoTextEntry[]): AutoTextGroup[] {
  const groups = new Map<string, AutoTextEntry[]>();
  for (const e of list) {
    const group = groups.get(e.category);
    if (group) group.push(e);
    else groups.set(e.category, [e]);
  }
  return [...groups].map(([category, entries]) => ({ category, entries }))
    .sort((a, b) => Number(!a.category) - Number(!b.category) || collator.compare(a.category, b.category));
}

/** A typed category as the one it names, ignoring case, or as the new one it is. */
export function categoryNamed(list: AutoTextEntry[], typed: string): string {
  const name = typed.trim();
  return list.find((e) => e.category.toLowerCase() === name.toLowerCase())?.category ?? name;
}

// The text of content, up to `max` characters; a form control tells its title and items.
function textOf(content: AutoTextContent, max: number): string {
  if (typeof content === 'string') return new DOMParser().parseFromString(content, 'text/html').body.textContent ?? '';
  let out = '';
  const walk = (n: JSONContent) => {
    if (out.length > max) return;
    if (n.text) { out += n.text; return; }
    if (n.type === 'contentControl') {
      const { alias, text, placeholder, items } = n.attrs ?? {};
      const shown = Array.isArray(items) ? items.map((i) => i?.display) : [];
      out += [alias, text || placeholder, ...shown].filter(Boolean).join(' ');
    }
    n.content?.forEach(walk);
    out += ' ';
  };
  content.forEach(walk);
  return out;
}

/** The entry's text on one line, cut to `max` characters: a menu's preview of it. */
export function autoTextPreview(e: Pick<AutoTextEntry, 'content'>, max = 200): string {
  const text = textOf(e.content, max * 2).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Entries are replaced, never changed in place, so what one says is folded once.
const folded = new WeakMap<AutoTextEntry, string>();
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The entries holding every word of the query in name, shortcut, category or text, case and accents aside. */
export function searchEntries(list: AutoTextEntry[], query: string): AutoTextEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((e) => {
    let hay = folded.get(e);
    if (hay === undefined) folded.set(e, (hay = fold(`${e.name}\n${e.shortcut}\n${e.category}\n${textOf(e.content, Infinity)}`)));
    return words.every((w) => hay.includes(w));
  });
}
