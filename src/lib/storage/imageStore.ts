// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { openDb, idbRequest, idbWrite } from './idb';
import { fnv1a } from '../utils/hash';
import type { EditorState, Transaction } from '@tiptap/pm/state';

// The document's pictures, out of the autosaved JSON and into IndexedDB. localStorage's
// ~5 MB quota is a handful of photos, and a document that exceeds it stops saving; the
// JSON keeps a short key in each `src` instead, and only that is small enough to fit.
// Where IndexedDB is unavailable the data-URIs stay inline, exactly as they were.
const DB_NAME = 'edentext-images';
const STORE = 'images';
export const IDB_SRC = 'idb:';

// Below this a picture is an icon, and one round trip through IndexedDB costs more
// than the bytes save.
const MIN_STASH_CHARS = 4096;

// Content key: FNV-1a over the head, the tail and the length, not the whole data-URI —
// a photo is megabytes, and this runs on every autosave. Two different pictures
// agreeing on all three is not something a document produces.
export function keyOf(src: string): string {
  const sample = src.length <= 8192 ? src : src.slice(0, 4096) + src.slice(-4096);
  return `${fnv1a(sample).toString(36)}${src.length.toString(36)}`;
}

/** The attributes holding a picture's bytes as a data-URI: the one shown and the file's own
 *  behind a converted one (`original`, import/imageFormats.ts). Each is stored and keyed alike. */
export const PICTURE_ATTRS = ['src', 'original'] as const;

// A kept object's part (`ObjectPart`, utils/embeddedObject.ts: a chart's XML, its workbook)
// holds its bytes as bare base64 in `data`. A large one is stored and keyed as a picture is,
// as this data-URI, so the store, the wire and the joiner's store all take it unchanged.
const PART_HEAD = 'data:application/octet-stream;base64,';
const isPart = (o: Record<string, unknown>) => typeof o.path === 'string' && typeof o.type === 'string' && typeof o.data === 'string';

// A node's JSON (or a node's attrs' owner): the picture a missing key is counted against.
const isNode = (o: Record<string, unknown>) => typeof o.type === 'string' && !!o.attrs && typeof o.attrs === 'object';

/**
 * `value` with each picture attribute (`PICTURE_ATTRS`, at any depth: a node's, a bullet's,
 * a watermark's) and each large part's `data` swapped by `fn`, copied only along what
 * changed. `fn` sees a part as a data-URI (or its key), never bare base64. `owner` is the
 * nearest node holding it, else the object itself. Walks arrays and plain objects (a store's
 * value, a document's JSON, a node's attrs), never bytes or class instances.
 */
function mapBlobs(value: unknown, fn: (src: string, owner: object) => string, owner?: object): unknown {
  if (Array.isArray(value)) {
    const out = value.map((v) => mapBlobs(v, fn, owner));
    return out.some((v, i) => v !== value[i]) ? out : value;
  }
  // Node attributes have no prototype at all.
  const proto = value && typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  if (proto !== Object.prototype && proto !== null) return value;
  const o = value as Record<string, unknown>;
  const here = isNode(o) ? o : owner;
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(o)) {
    let next: unknown;
    if ((PICTURE_ATTRS as readonly string[]).includes(k) && typeof v === 'string') next = fn(v, here ?? o);
    else if (k === 'data' && typeof v === 'string' && isPart(o)) next = mapPart(v, (src) => fn(src, here ?? o));
    else next = mapBlobs(v, fn, here);
    if (next !== v) (out ??= { ...o })[k] = next;
  }
  return out ?? value;
}
function mapPart(data: string, fn: (src: string) => string): string {
  if (data.startsWith(IDB_SRC)) {
    const next = fn(data);
    return next.startsWith(PART_HEAD) ? next.slice(PART_HEAD.length) : next;
  }
  if (data.length + PART_HEAD.length < MIN_STASH_CHARS) return data;
  const uri = PART_HEAD + data, next = fn(uri);
  return next === uri ? data : next.startsWith(PART_HEAD) ? next.slice(PART_HEAD.length) : next;
}

/**
 * `value` with each picture (and large part, `mapBlobs`) swapped by `fn`, copied only along
 * what changed. Walks arrays and plain objects (a store's value, a document's JSON, a node's attrs).
 */
export const mapSrcs = (value: unknown, fn: (src: string) => string): unknown => mapBlobs(value, (src) => fn(src));

/**
 * The document (or any stored value) with its large pictures replaced by `idb:` keys, plus
 * those pictures. A structural copy: only the objects on the path to a picture are
 * rebuilt, so the caller's JSON is untouched.
 */
export function stashImages<T>(json: T, stash: (key: string) => boolean = () => true): { json: T; blobs: Map<string, string> } {
  const blobs = new Map<string, string>();
  const out = mapSrcs(json, (src) => {
    if (!src.startsWith('data:') || src.length < MIN_STASH_CHARS) return src;
    const key = keyOf(src);
    if (!stash(key)) return src;
    blobs.set(key, src);
    return IDB_SRC + key;
  });
  return { json: out as T, blobs };
}

// Keys this session has seen the store hold — the ones a JSON may name even when the
// tab dies before the next write lands.
const confirmed = new Set<string>();
export const isStored = (key: string): boolean => confirmed.has(key);

// Whether this session has anything in the store. Without it a document whose last
// picture was just deleted would skip the sweep below and leave its bytes behind.
let inUse = false;

// The store is shared across this browser's documents, so a key may only go when no
// stored document names it any more. A list per document would go stale for every one
// no tab has opened since; a regex over localStorage on each debounced save.
function referenced(): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < localStorage.length; i++) {
    const raw = localStorage.getItem(localStorage.key(i)!) ?? '';
    for (const [, key] of raw.matchAll(/idb:([a-z0-9]+)/g)) out.add(key);
  }
  return out;
}

// Keys a header or footer put this session: its JSON names them only once the write
// lands, so a sweep in between would take them. The next session's sweep can.
const pinned = new Set<string>();
/** Keeps the pictures a value names that localStorage has no room for, where the sweep looks for names. */
export function pinNamed(raw: string): void {
  for (const [, key] of raw.matchAll(/idb:([a-z0-9]+)/g)) pinned.add(key);
}

// Per storage key, the latest write of `storePictured`: an older one's late rewrite is dropped.
const latestWrite = new Map<string, object>();

/**
 * Stores a value holding pictures (a header, the page's watermark) as the body's are: the
 * write is at once, naming the pictures the store has confirmed and keeping the others
 * inline until it has, then once more naming those too. `volatile` writes it whole.
 */
export function storePictured(key: string, value: unknown, write: (json: unknown) => void, volatile = false): void {
  const token = {};
  latestWrite.set(key, token);
  write(volatile ? value : stashImages(value, isStored).json);
  if (volatile) return;
  const blobs = new Map<string, string>();
  for (const [k, v] of stashImages(value).blobs) if (!isStored(k)) blobs.set(k, v);
  if (blobs.size) void putImages(blobs, false).then((ok) => { if (ok && latestWrite.get(key) === token) write(stashImages(value, isStored).json); });
}

/** Forgets a key `storePictured` wrote, as when its value is removed: no late rewrite brings it back. */
export const dropPictured = (key: string): void => { latestWrite.delete(key); };

/**
 * Write the pictures and, with `sweep`, drop every key no document references any more.
 */
export async function putImages(blobs: Map<string, string>, sweep = true): Promise<boolean> {
  if (!blobs.size && !inUse) return true;
  if (typeof indexedDB === 'undefined') return false;
  inUse = blobs.size > 0;
  try {
    const db = await openDb(DB_NAME, STORE);
    const known = await idbRequest<IDBValidKey[]>(db, STORE, 'readonly', (s) => s.getAllKeys());
    for (const [key, src] of blobs) {
      if (!known.includes(key)) await idbWrite(db, STORE, (s) => s.put(src, key));
      confirmed.add(key);
      if (!sweep) pinned.add(key);
    }
    if (!sweep) { db.close(); return true; }
    // Not from the stored copy yet, so the sweeper's own pictures come from `blobs`.
    const live = referenced();
    for (const key of known) {
      if (blobs.has(String(key)) || live.has(String(key)) || pinned.has(String(key))) continue;
      confirmed.delete(String(key));
      await idbRequest(db, STORE, 'readwrite', (s) => s.delete(key));
    }
    db.close();
    return true;
  } catch {
    return false;
  }
}

/** Drop every key no document references, as after deleting documents. */
export function sweepImages(): Promise<boolean> {
  inUse = true;
  return putImages(new Map());
}

// Pictures a shared session holds (`collab/pictures.ts`): there the document names each
// large one by its key, `idb:<key>`, and the bytes travel beside it, once per client.
const held = new Map<string, string>();
const waiting = new Map<string, Set<() => void>>();
let wanted: ((key: string) => void) | null = null;
// Where each awaited picture shows, so a session asks for those nearest the viewport first.
const places = new Map<string, Set<Element>>();
let waits = 0;
let told: ((waiting: boolean) => void) | null = null;

/** The key a session holds this data-URI under, or null when it is small enough to stay inline. */
export const imageKey = (src: unknown): string | null =>
  typeof src === 'string' && src.startsWith('data:') && src.length >= MIN_STASH_CHARS ? keyOf(src) : null;

/** Whether `value` holds a picture or part large enough to be keyed (`imageKey`). */
export function holdsLargeBlob(value: unknown): boolean {
  let found = false;
  mapSrcs(value, (src) => { found ||= imageKey(src) !== null; return src; });
  return found;
}

/** Holds a picture; true when it is new here. Whoever waits for it is told. */
export function holdImage(key: string, src: string): boolean {
  if (held.has(key)) return false;
  held.set(key, src);
  places.delete(key);
  for (const fn of waiting.get(key) ?? []) fn();
  waiting.delete(key);
  return true;
}
export const heldImage = (key: string): string | undefined => held.get(key);

/** What a `src` shows: the held picture for a session key, anything else as it is. */
export function shownSrc(src: unknown): string {
  const s = typeof src === 'string' ? src : '';
  return (s.startsWith(IDB_SRC) && held.get(s.slice(IDB_SRC.length))) || s;
}

/** Calls `fn` once a key's picture arrives and asks the session for it; `at` shows it meanwhile. Returns the unsubscribe. */
export function awaitImage(key: string, fn: () => void, at?: Element): () => void {
  const set = waiting.get(key) ?? new Set();
  waiting.set(key, set.add(fn));
  if (at) places.set(key, (places.get(key) ?? new Set()).add(at));
  wanted?.(key);
  return () => { set.delete(fn); if (at) places.get(key)?.delete(at); };
}

/** How far in px the nearest place showing a key's awaited picture is from the viewport; Infinity when none shows. */
export function distanceOf(key: string): number {
  let best = Infinity;
  for (const el of places.get(key) ?? []) {
    const r = el.getBoundingClientRect();
    if (!el.isConnected || (!r.width && !r.height)) continue;
    best = Math.min(best, r.bottom < 0 ? -r.bottom : r.top > innerHeight ? r.top - innerHeight : 0);
  }
  return best;
}

/** The session keys in `value` no one here holds yet, each asked for. */
export function lackedKeys(value: unknown): string[] {
  const keys = new Set<string>();
  if (wanted) mapSrcs(value, (src) => {
    const key = src.startsWith(IDB_SRC) ? src.slice(IDB_SRC.length) : '';
    if (key && !held.has(key)) keys.add(key);
    return src;
  });
  for (const key of keys) wanted?.(key);
  return [...keys];
}

/** How many pictures (nodes, `withHeldImages`) in `value` name one of `keys`, and which keys they name. */
export function picturesNaming(value: unknown, keys: ReadonlySet<string>): { pictures: number; named: Set<string> } {
  const owners = new Set<object>(), named = new Set<string>();
  mapBlobs(value, (src, owner) => {
    const key = src.startsWith(IDB_SRC) ? src.slice(IDB_SRC.length) : '';
    if (keys.has(key)) { owners.add(owner); named.add(key); }
    return src;
  });
  return { pictures: owners.size, named };
}

/** Whether `value` names a picture by an image-store key: outside a session only, whose keys are its own. */
export function namesStoredKey(value: unknown): boolean {
  if (wanted) return false;
  let found = false;
  mapSrcs(value, (src) => { found ||= src.startsWith(IDB_SRC); return src; });
  return found;
}

/**
 * Takes every key left in serialized HTML out (`root`, a copy's or drag's): a key means
 * something to this app alone. An attribute that is one goes, one holding JSON (a chart's
 * parts, a text box's content) keeps its pictures' places empty; the picture shows its alt text.
 */
export function dropKeysIn(root: ParentNode): void {
  for (const el of Array.from(root.querySelectorAll('*'))) {
    for (const { name, value } of Array.from(el.attributes)) {
      if (!value.includes(IDB_SRC)) continue;
      if (value.startsWith(IDB_SRC)) { el.removeAttribute(name); continue; }
      try {
        el.setAttribute(name, JSON.stringify(mapSrcs(JSON.parse(value), (src) => (src.startsWith(IDB_SRC) ? '' : src))));
      } catch { /* not JSON: text that merely mentions it */ }
    }
  }
}

/** Who shows that something waits for pictures (`untilHeld`). */
export function showWaitingWith(fn: ((waiting: boolean) => void) | null): void { told = fn; }

/** Resolves true once every key is held, false when `lost` says one cannot come or the session ends. */
export async function untilHeld(keys: string[], lost: () => boolean): Promise<boolean> {
  if (keys.every((k) => held.has(k))) return true;
  if (!waits++) told?.(true);
  try {
    while (keys.some((k) => !held.has(k))) {
      if (!wanted || lost()) return false;
      await new Promise((ok) => setTimeout(ok, 200));
    }
    return true;
  } finally {
    if (!--waits) told?.(false);
  }
}

/** The session that fetches missing pictures, or null; null also lets go of every held one. */
export function fetchImagesWith(fn: ((key: string) => void) | null): void {
  wanted = fn;
  if (!fn) held.clear();
}

/**
 * The document with every held session key back as its picture, for whatever leaves the
 * editor (a file, autosave). `missing` counts the pictures (nodes) a key no one here holds
 * belongs to, one each however many of its keys are missing.
 */
export function withHeldImages<T>(json: T): { json: T; missing: number } {
  if (!held.size && !wanted) return { json, missing: 0 };
  const lacking = new Set<object>();
  const out = mapBlobs(json, (src, owner) => {
    if (!src.startsWith(IDB_SRC)) return src;
    const data = held.get(src.slice(IDB_SRC.length));
    if (!data) lacking.add(owner);
    return data ?? src;
  });
  return { json: out as T, missing: lacking.size };
}

/**
 * The pictures the store holds for the keys in `value`: `put` swaps each such key, in
 * `value` or anything newer naming them, for its picture (copied only along what changed).
 * `missing` counts the pictures (nodes, `withHeldImages`) left with a key the store lacks:
 * they keep it, and show as a grey box instead of quietly dropping the reader's content.
 */
export async function storedImagesOf(value: unknown): Promise<{ put: <T>(v: T) => T; of: (src: string) => string; missing: number }> {
  const keys = new Map<string, Set<object>>();
  mapBlobs(value, (src, owner) => {
    if (src.startsWith(IDB_SRC)) { const key = src.slice(IDB_SRC.length); keys.set(key, (keys.get(key) ?? new Set()).add(owner)); }
    return src;
  });
  if (!keys.size) return { put: (v) => v, of: (src) => src, missing: 0 };
  inUse = true;
  const found = new Map<string, string>();
  try {
    if (typeof indexedDB === 'undefined') throw new Error('no IndexedDB');
    const db = await openDb(DB_NAME, STORE);
    for (const key of keys.keys()) {
      const src = await idbRequest<string | undefined>(db, STORE, 'readonly', (s) => s.get(key));
      if (src) {
        found.set(key, src);
        confirmed.add(key);
      }
    }
    db.close();
  } catch { found.clear(); }
  const lacking = new Set<object>();
  for (const [key, owners] of keys) if (!found.has(key)) for (const o of owners) lacking.add(o);
  const of = (src: string) => (src.startsWith(IDB_SRC) && found.get(src.slice(IDB_SRC.length))) || src;
  const put = <T>(v: T): T => (found.size ? mapBlobs(v, of) as T : v);
  return { put, of, missing: lacking.size };
}

/**
 * The transaction swapping every picture `fn` changes in an editor's doc (a picture's own,
 * its original, a chart's parts, a bullet's: any `mapSrcs` reaches), outside the history; null when none.
 */
export function srcsSwapped(state: EditorState, fn: (src: string) => string): Transaction | null {
  const tr = state.tr;
  state.doc.descendants((n, pos) => {
    const next = mapSrcs(n.attrs, fn) as Record<string, unknown>;
    if (next !== n.attrs) for (const k of Object.keys(next)) if (next[k] !== n.attrs[k]) tr.setNodeAttribute(pos, k, next[k]);
  });
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
}

/** Puts the pictures back from the store, into `json` itself (`storedImagesOf`); returns how many it lacked. */
export async function restoreImages(json: object): Promise<number> {
  const { put, missing } = await storedImagesOf(json);
  const value = put(json);
  if (value !== json) Object.assign(json, value);
  return missing;
}
