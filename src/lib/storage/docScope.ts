// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { pinNamed, sweepImages } from './imageStore';
import { collabKey, embedded } from '../embed/mode';
import { isTouchApp } from '../utils/phone';
import { prefKey, prefs, storageBlocked, tabPrefs, type Prefs } from './prefs';

// Which document this tab edits. Every document-scoped key hangs off the id, so two
// tabs never write over each other; the first document keeps the empty id, and with it
// the bare key names every earlier version wrote.

// Duplicating a tab copies its sessionStorage, so the copy lands on the same document.
// Telling a duplicate from a reload needs the navigation type — worth
// measuring per browser before anything relies on it.
const TAB_KEY = 'edentext-tab-doc';
// One marker per document: epoch ms while a tab holds it, the same stamp negated once
// the tab lets go. Only ever written by the tab that holds it, so no two tabs race over
// one key, and the stamp doubles as "when was this document last used".
const LIVE = 'edentext-live@';
// Which tabs are open comes from a Web Lock each one holds on its document, which the
// browser drops with the tab however it ends. Without Web Locks (an insecure origin) a
// marker is taken as abandoned well past the minute a hidden tab's timers are throttled to.
const LOCK = 'edentext-doc@';
const BEAT_MS = 60_000;
const STALE_MS = 10 * 60_000;
const MAX_DOCS = 10;

// Embedded, the full editor's documents on the same origin are none of this frame's: it lists none.
function markers(): Record<string, number> {
  const out: Record<string, number> = {};
  if (embedded || storageBlocked) return out;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(LIVE)) continue;
    const at = Number(localStorage.getItem(key));
    if (at) out[key.slice(LIVE.length)] = at;
  }
  return out;
}

/**
 * The document a fresh tab opens: a new one, as a word processor starts on an empty
 * page; the earlier ones are offered, not opened. The empty id is the first document —
 * a browser that has never run this editor has no marker at all.
 */
export function pickSlot(marks: Record<string, number>, now: number): string {
  if (!Object.keys(marks).length) return '';
  let id: string;
  do id = `d${now.toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`; while (id in marks);
  return id;
}

function mark(id: string, at: number): void {
  if (volatile) return;
  try {
    localStorage.setItem(LIVE + id, String(at));
  } catch { /* a full localStorage costs the marker, not the document */ }
}

// The document the installed app on a phone or tablet had open last. The system ends such an app
// in the background, sessionStorage with it, and the next start goes on with this document.
const APP_KEY = 'edentext-app-doc';
const touchApp = isTouchApp() && !collabKey && !storageBlocked;
// The locks held as the page began to load (index.html); absent where they are not known yet.
const heldAtStart = (): string[] | undefined => (globalThis as { __edentextLocks?: string[] }).__edentextLocks;
let undecided = false;
let resumed = false;

// That document, unless another window holds it, or it is to go once closed and was closed: an
// app that was ended never negated its marker. A shared file (`share`) starts a new document.
function lastOfApp(held = heldAtStart()): string | null {
  if (!touchApp || new URLSearchParams(location.search).has('share')) return null;
  const id = localStorage.getItem(APP_KEY);
  const at = id === null ? undefined : markers()[id];
  if (id === null || !at || loadRetention() === 'none') return null;
  if (at < 0 && (loadRetention() !== 'keep' || localStorage.getItem(keyOf(id, 'edentext-doc-protected')) === '1')) return null;
  if (!held) undecided = !!navigator.locks;
  return !held || held.includes(LOCK + id) ? null : id;
}

function resolve(): string {
  // An embedded or joining editor keeps nothing, so it claims no slot among the app's own documents.
  if (embedded || collabKey) return '';
  try {
    // The tab's own slot, unconditionally: after a reload — or a crash — it has to get
    // its document back, and nothing but this tab knows which one that was.
    const mine = sessionStorage.getItem(TAB_KEY);
    const last = mine === null ? lastOfApp() : null;
    resumed = last !== null;
    const id = mine ?? last ?? pickSlot(markers(), Date.now());
    // Refused, the id still holds for this page: the empty one may be another tab's.
    try { if (mine === null) sessionStorage.setItem(TAB_KEY, id); } catch { /* full */ }
    // Claimed here rather than from main.ts: the storage modules read their keys while
    // the import graph is walked, long before the first statement of main.ts runs.
    mark(id, Date.now());
    return id;
  } catch {
    return '';
  }
}

// Whether documents stay in this browser (app-wide): absent = kept, `'0'` = those no tab
// holds are dropped at the next start, `'none'` = never written at all. A password-protected
// document is dropped like `'0'`, since its copy here is unencrypted.
const KEEP_KEY = 'edentext-keep-documents';
export type Retention = 'keep' | 'closed' | 'none';

export function loadRetention(): Retention {
  const v = prefs.getItem(KEEP_KEY);
  return v === 'none' ? 'none' : v === '0' ? 'closed' : 'keep';
}

export function saveRetention(r: Retention): void {
  if (r === 'keep') prefs.removeItem(KEEP_KEY);
  else prefs.setItem(KEEP_KEY, r === 'none' ? 'none' : '0');
}

// Read once: the open document already sits in localStorage, so `'none'` takes effect
// at the next start, when the prune drops this tab's own copy too. Embedded, the host
// application holds the document, so none is kept here either; nor in a joined session, nor
// where the browser blocks its storage.
export const volatile = embedded || !!collabKey || storageBlocked || loadRetention() === 'none';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
  };
}

/**
 * Where this tab's document keys live: localStorage, or the page's memory when `volatile`.
 * A write throws where the storage is full; for a key whose loss its caller deals with.
 */
export const docDisk: Storage = volatile ? memoryStorage() : localStorage;

// What of this document the storage refused; the page goes on with these values, and the
// tab's own storage carries them over a reload (`UNKEPT_KEY`, read back below).
const unkept = new Map<string, string>();
const UNKEPT_KEY = 'edentext-unkept';
let partsChanged: () => void = () => {};
/** Who keeps the refused parts for a start in another tab (`autosave.ts`), told of each change to them. */
export function onPartsChanged(tell: () => void): void { partsChanged = tell; }
function carryUnkept(): void {
  partsChanged();
  if (unkept.size) tabPrefs.setItem(docKey(UNKEPT_KEY), JSON.stringify([...unkept]));
  else tabPrefs.removeItem(docKey(UNKEPT_KEY));
}
/** Whether a part of the document besides its text is not stored. */
export const partsUnkept = (): boolean => unkept.size > 0;
/** Those parts by name, as `docKey` has resolved them. */
export const unkeptParts = (): [string, string][] => [...unkept].map(([key, value]) => [nameOf(key), value]);
/** Takes these parts for the document's (none: only what is stored counts), for the reload that shows them; false when the tab cannot carry them over it. */
export function takeParts(parts: [string, string][]): boolean {
  unkept.clear();
  for (const [name, value] of parts) { unkept.set(docKey(name), value); pinNamed(value); }
  carryUnkept();
  try {
    return !parts.length || sessionStorage.getItem(prefKey(docKey(UNKEPT_KEY))) === JSON.stringify([...unkept]);
  } catch { return false; }
}
let refused: (key: string, err: unknown) => void = () => {};
/** Who tells the user that a part of the document was not stored (`autosave.ts`). */
export function onRefused(tell: typeof refused): void { refused = tell; }

// Another document has taken this one's place and its text is not stored yet: what it
// cannot store must not leave the replaced document's value behind for the next start.
let replacing = false;
export function documentReplaced(on = true): void { replacing = on; }

/** Stores one of the document's keys; throws where it did not fit. */
export function storeDocKey(key: string, value: string): void {
  try {
    docDisk.setItem(key, value);
  } catch (err) {
    if (replacing) docDisk.removeItem(key);
    throw err;
  }
  if (unkept.delete(key)) carryUnkept();
}

/** The document's keys for everything but its text: a write never throws, a refused one is tried again. */
export const docStore: Omit<Prefs, 'store' | 'keep'> = {
  getItem: (key) => unkept.get(key) ?? docDisk.getItem(key),
  setItem(key, value) {
    try {
      storeDocKey(key, value);
    } catch (err) {
      unkept.set(key, value);
      pinNamed(value);
      carryUnkept();
      refused(key, err);
    }
  },
  removeItem(key) {
    if (unkept.delete(key)) carryUnkept();
    docDisk.removeItem(key);
  },
};

/** Tries again what did not fit, as room may have been made since. */
export function retryUnkept(): void {
  for (const [key, value] of unkept) {
    try { storeDocKey(key, value); } catch (err) { refused(key, err); }
  }
}

export const docId = resolve();

// Every scoped name, gathered as the storage modules resolve their keys at load: the
// first document's keys carry no id, so this is the only way to find them all.
const scopedNames = new Set<string>();

/** The key this tab's document keeps `name` under. */
export function docKey(name: string): string {
  scopedNames.add(name);
  return docId === '' ? name : `${name}@${docId}`;
}
const nameOf = (key: string): string => (docId === '' ? key : key.slice(0, -docId.length - 1));

try {
  for (const [key, value] of volatile ? [] : JSON.parse(tabPrefs.getItem(docKey(UNKEPT_KEY)) ?? '[]')) { unkept.set(key, value); pinNamed(value); }
} catch { /* nothing carried over */ }

/**
 * Keep this tab's marker fresh, and sign it off when the tab goes away; `mark` writes none when
 * `volatile`. True = the page reloads into another document: the app's last one, where the locks
 * came in too late to tell (`undecided`), or a new one, where another window was faster.
 */
export async function startTabPresence(): Promise<boolean> {
  const hold = () => new Promise<never>(() => {});
  if (undecided) {
    const last = lastOfApp(await heldLocks());
    if (last !== null) { openDocument(last); return true; }
  }
  const mine = !resumed || !navigator.locks || await new Promise<boolean>((done) => {
    navigator.locks.request(LOCK + docId, { ifAvailable: true }, (lock) => { done(!!lock); return lock ? hold() : undefined; }).catch(() => done(true));
  });
  if (!mine) { freshSlot(); location.reload(); return true; }
  if (!resumed) navigator.locks?.request(LOCK + docId, hold).catch(() => {});
  if (touchApp && !volatile) {
    const last = () => { if (document.visibilityState === 'visible') try { localStorage.setItem(APP_KEY, docId); } catch { /* the next start is a new document's */ } };
    last();
    document.addEventListener('visibilitychange', last);
  }
  setInterval(() => mark(docId, Date.now()), BEAT_MS);
  addEventListener('pagehide', () => mark(docId, -Date.now()));
  // A page revived from the back/forward cache is holding its document again.
  addEventListener('pageshow', () => mark(docId, Date.now()));
  return false;
}

function dropDocument(id: string): void {
  const suffix = id && `@${id}`;
  const keys: string[] = id ? [] : [...scopedNames];
  for (let i = 0; id && i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.endsWith(suffix)) keys.push(key);
  }
  for (const key of keys) localStorage.removeItem(key);
  // Its pictures are swept the next time any document saves — the store is shared.
  if (typeof indexedDB === 'undefined') return;
  indexedDB.deleteDatabase(`edentext-snapshots${suffix}`);
  indexedDB.deleteDatabase(`edentext-fonts${suffix}`);
  indexedDB.deleteDatabase(`edentext-macros${suffix}`);
}

// Refused where the storage is blocked, and then no document is listed.
const heldLocks = async (): Promise<string[]> =>
  ((await navigator.locks.query().catch((): LockManagerSnapshot => ({}))).held ?? []).map((l) => l.name ?? '');

// Whether another tab holds `id`: its lock where the browser has them, else its marker.
async function heldBy(): Promise<(id: string, at: number) => boolean> {
  const now = Date.now();
  if (typeof navigator === 'undefined' || !navigator.locks) return (_, at) => at > 0 && now - at <= STALE_MS;
  const names = new Set(await heldLocks());
  return (id) => names.has(LOCK + id);
}

// The start's prune, which listing waits for so it never offers a document being dropped.
let pruning: Promise<void> = Promise.resolve();

/**
 * Drop every document no tab holds that is not to be kept, and every empty one — each
 * fresh tab mints one — then keep the newest MAX_DOCS. A held document is never
 * dropped, however old; neither is the first one for its age.
 */
export function pruneOldDocuments(): Promise<void> {
  return (pruning = prune());
}

async function prune(): Promise<void> {
  if (storageBlocked) return;
  const isHeld = await heldBy();
  let docs = Object.entries(markers()).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const drop = (id: string) => { dropDocument(id); localStorage.removeItem(LIVE + id); };
  // A reload keeps its own document, since the tab's id survives in sessionStorage —
  // unless nothing is to be stored, where the copy from before the switch goes too.
  if (volatile && !docs.some(([id]) => id === docId)) docs.push([docId, 0]);
  const keep = loadRetention() === 'keep';
  const forget = docs.filter(([id, at]) => (id === docId ? volatile : !isHeld(id, at)
    && (!keep || localStorage.getItem(keyOf(id, 'edentext-doc-protected')) === '1')));
  for (const [id] of forget) drop(id);
  // Their pictures go now, not at the next save that happens to have pictures of its own.
  if (forget.length) await sweepImages();
  docs = Object.entries(markers()).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  for (const [id, at] of docs) if (id !== docId && !isHeld(id, at) && isEmpty(id)) drop(id);
  docs = Object.entries(markers()).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  for (const [id, at] of docs.slice(MAX_DOCS)) if (id !== '' && id !== docId && !isHeld(id, at)) drop(id);
}

export interface BrowserDocument {
  id: string;
  /** Last used, epoch ms. */
  at: number;
  /** Open in this tab. */
  mine: boolean;
  /** Held by another live tab. */
  held: boolean;
  /** The name the user gave it, else the start of its text; empty for an empty one. */
  label: string;
}

function firstText(node: { text?: string; marks?: { type?: string }[]; content?: unknown[] }): string {
  if (node.text?.trim() && !node.marks?.some((m) => m.type === 'deletion')) return node.text.trim();
  for (const child of node.content ?? []) {
    const text = firstText(child as typeof node);
    if (text) return text;
  }
  return '';
}

/** The key document `id` keeps `name` under. */
export function keyOf(id: string, name: string): string { return id === '' ? name : `${name}@${id}`; }

type Json = { type?: string; content?: Json[] };

function storedDoc(id: string): Json | null {
  try {
    return JSON.parse(localStorage.getItem(keyOf(id, 'edentext-doc')) ?? 'null');
  } catch {
    return null;
  }
}

// `saveHfDoc` removes an empty zone's key, so any zone key left is content.
const ZONE_KEYS = ['header', 'header-first', 'header-even', 'footer', 'footer-first', 'footer-even', 'hf-sections']
  .map((z) => `edentext-${z}`);

/** Set while the stored document is behind what the user wrote (`autosave.ts`). */
export const BEHIND = 'edentext-doc-behind';

// Nothing in the body but the lone empty paragraph a new document is, and no zone.
function isEmpty(id: string): boolean {
  if (localStorage.getItem(keyOf(id, BEHIND))) return false;
  const c = storedDoc(id)?.content ?? [];
  const bodyEmpty = c.length === 0 || (c.length === 1 && c[0].type === 'paragraph' && !c[0].content?.length);
  return bodyEmpty && ZONE_KEYS.every((k) => localStorage.getItem(keyOf(id, k)) === null);
}

function labelOf(id: string): string {
  const name = localStorage.getItem(keyOf(id, 'edentext-doc-name'))?.trim();
  return name || firstText(storedDoc(id) ?? {}).slice(0, 80);
}

/** Whether this browser keeps a document besides this tab's. */
export function otherDocumentsStored(): boolean {
  return Object.keys(markers()).some((id) => id !== docId && storedDoc(id) !== null);
}

/** Every document this browser keeps, most recently used first; an empty one only while open. */
export async function listDocuments(): Promise<BrowserDocument[]> {
  await pruning;
  const isHeld = await heldBy();
  return Object.entries(markers())
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([id, at]) => ({
      id,
      at: Math.abs(at),
      mine: id === docId,
      held: id !== docId && isHeld(id, at),
      label: labelOf(id),
    }))
    .filter((d) => d.mine || d.held || !isEmpty(d.id));
}

/** Another stored document's body and its raw style sheet (Insert ▸ Text from File). */
export function storedDocument(id: string): { doc: Json; styles: unknown } | null {
  const doc = storedDoc(id);
  if (!doc) return null;
  let styles: unknown = null;
  try { styles = JSON.parse(localStorage.getItem(keyOf(id, 'edentext-styles')) ?? 'null'); } catch { /* the built-ins then */ }
  return { doc, styles };
}

/** Not a copy's: a broken or half-loaded text, what the storage refused, a comment still being written, the reader's place, and the file, which stays with the one bound to it. */
export const NOT_COPIED = new Set(['edentext-doc-loading', 'edentext-doc-broken', BEHIND, 'edentext-doc-file', 'edentext-comment-drafts', 'edentext-caret']);

/** This tab's document as stored, by the names `docKey` has resolved. */
export function documentEntries(): [string, string][] {
  return [...scopedNames].flatMap((name): [string, string][] => {
    const value = docStore.getItem(docKey(name));
    return value === null ? [] : [[name, value]];
  });
}

/**
 * Store a document as a new one of this browser's. `open`: make it the tab's, for the
 * reload that opens it (a joined session's); else it is listed as closed, as one New or
 * Open replaced. Null when it did not fit.
 */
export function keepAsNewDocument(values: Iterable<[string, string]>, open = true): string | null {
  if (storageBlocked) return null;
  // A closed copy never takes the first document's empty id, which this tab may hold.
  const id = pickSlot(open ? markers() : { ...markers(), [docId]: 1 }, Date.now());
  const written: string[] = [];
  try {
    for (const [name, value] of values) {
      written.push(keyOf(id, name));
      localStorage.setItem(keyOf(id, name), value);
    }
    localStorage.setItem(LIVE + id, String(open ? Date.now() : -Date.now()));
    if (open) sessionStorage.setItem(TAB_KEY, id);
    return id;
  } catch {
    for (const key of written) localStorage.removeItem(key);
    return null;
  }
}

/** The next load of this tab takes a new, empty slot instead of the one it has. */
export function freshSlot(): void {
  sessionStorage.removeItem(TAB_KEY);
}

/** Switch this tab to another document; the reload's pagehide saves and releases this one. */
export function openDocument(id: string): void {
  sessionStorage.setItem(TAB_KEY, id);
  location.reload();
}

/** Delete a document no tab holds, the first one included. */
export async function deleteDocument(id: string): Promise<void> {
  const doc = (await listDocuments()).find((d) => d.id === id);
  if (!doc || doc.mine || doc.held) return;
  dropDocument(id);
  localStorage.removeItem(LIVE + id);
}
