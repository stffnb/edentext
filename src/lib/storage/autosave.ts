// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { t } from '../i18n/i18n.svelte';
import { formatMoment } from './dateFormat.svelte';
import { IDB_SRC, stashImages, putImages, restoreImages, isStored, withHeldImages } from './imageStore';
import { dropUnstored, keepSnapshot, keepUnstored, listSnapshots, readSnapshot, readUnstored, shelveUnstored, type Parts, type Unstored } from './snapshots';
import { BEHIND, docDisk, docKey, docStore, documentReplaced, onPartsChanged, onRefused, otherDocumentsStored, partsUnkept, retryUnkept, storeDocKey, takeParts, unkeptParts, volatile } from './docScope';
import { onNotKept, storageBlocked, tabPrefs } from './prefs';
import { collabKey, embedded } from '../embed/mode';
import { featureOn } from '../features';
import type { Node as PMNode, Schema } from '@tiptap/pm/model';
import { readStoredLists } from '../utils/orderedListTypes';

const STORAGE_KEY = docKey('edentext-doc');
// Set while a stored document is being handed to the editor, cleared once the editor
// has actually come up (markDocumentLoaded). Finding it still set at load time means
// the last attempt hung or threw — reloading would only freeze again.
const BOOT_KEY = docKey('edentext-doc-loading');
// Where such a document is parked instead of being loaded, so nothing is lost and
// it can still be pulled out of the browser's storage.
const BROKEN_KEY = docKey('edentext-doc-broken');
// The version whose schema the stored document follows: what a newer one stored may hold
// attributes this one would drop (newerContent.ts).
const APP_KEY = docKey('edentext-doc-app');
export const writtenBy = (): string | null => docDisk.getItem(APP_KEY);
export function markWritten(): void {
  if (writtenBy() !== __APP_VERSION__) try { docDisk.setItem(APP_KEY, __APP_VERSION__); } catch { /* no room: at the next write */ }
}
const DEBOUNCE_MS = 1000;

let timeout: ReturnType<typeof setTimeout> | null = null;
// Hands out the document as last handed in, until it is written. A function, so a
// long document is serialized once per write, not once per keystroke.
let pending: (() => object) | null = null;
// Writes queue behind each other: an older write finishing after a newer one would
// store the older document and sweep the pictures the newer one just added.
let chain: Promise<void> = Promise.resolve();
// localStorage has a ~5 MB quota, which a long enough text alone exceeds: the user is
// told once that the document is no longer kept.
let notKeptTold = false;

type DocJson = { type?: string; attrs?: Record<string, unknown>; marks?: DocJson[]; content?: DocJson[] } & Record<string, unknown>;

/**
 * The document without the attributes that hold their schema default: a paragraph
 * spells out some thirty, mostly null, and loading fills each one back in.
 */
export function withoutDefaults(json: DocJson, schema: Schema): DocJson {
  const trim = (n: DocJson, spec: Record<string, { default?: unknown }> | undefined): DocJson => {
    const out: DocJson = { ...n };
    if (n.attrs && spec) {
      const attrs = Object.fromEntries(Object.entries(n.attrs).filter(([k, v]) => !(k in spec && spec[k].default === v)));
      if (Object.keys(attrs).length) out.attrs = attrs;
      else delete out.attrs;
    }
    if (n.marks) out.marks = n.marks.map((m) => trim(m, schema.marks[m.type!]?.spec.attrs));
    if (n.content) out.content = n.content.map((c) => trim(c, schema.nodes[c.type!]?.spec.attrs));
    return out;
  };
  return trim(json, schema.nodes[json.type!]?.spec.attrs);
}

// The same for a live document, each top-level block serialized once and kept by its
// node: a write after an edit converts only the blocks the edit replaced.
const slimBlocks = new WeakMap<PMNode, DocJson>();
export function docWithoutDefaults(doc: PMNode): DocJson {
  const { schema } = doc.type;
  const content: DocJson[] = [];
  doc.forEach((block) => {
    let slim = slimBlocks.get(block);
    if (!slim) slimBlocks.set(block, (slim = withoutDefaults(block.toJSON(), schema)));
    content.push(slim);
  });
  const { content: _blocks, ...shell } = doc.toJSON() as DocJson;
  return { ...withoutDefaults(shell, schema), ...(content.length ? { content } : {}) };
}

// With nothing to be stored, there is nothing to write: no copy, no pictures, no versions.
let blockedTimer: ReturnType<typeof setTimeout> | undefined;
export function saveDocument(json: () => object): void {
  if (volatile) {
    // Nobody chose this one: the browser refuses its storage, and no host holds the document.
    if (storageBlocked && !embedded && !collabKey) blockedTimer ??= setTimeout(() => warnNotKept(t().dialogs.autosaveBlocked), DEBOUNCE_MS);
    return;
  }
  pending = json;
  writeSoon();
}

function writeSoon(): void {
  if (timeout) clearTimeout(timeout);
  timeout = setTimeout(() => { chain = chain.then(write); }, DEBOUNCE_MS);
}

/** The document's keys whose value may name pictures of the image store. */
export const PICTURED = new Set(['edentext-doc', 'edentext-header', 'edentext-header-first', 'edentext-header-even', 'edentext-footer',
  'edentext-footer-first', 'edentext-footer-even', 'edentext-hf-sections', 'edentext-page-decor']);

// A part with its pictures inline, as the image store keeps none for a copy outside localStorage.
async function wholePart(name: string, raw: string): Promise<string> {
  if (!PICTURED.has(name) || !raw.includes(IDB_SRC)) return raw;
  try {
    const box = { value: JSON.parse(raw) };
    await restoreImages(box);
    return JSON.stringify(box.value);
  } catch { return raw; }
}
const wholeParts = <T extends string | null>(parts: [string, T][]) => Promise.all(parts.map(
  async ([name, raw]): Promise<[string, T]> => [name, raw === null ? raw : await wholePart(name, raw) as T]));

// The refused parts, in the record a start in another tab reads; `doc` is the refused text,
// null once it is stored. Written at once, then again where a part's pictures had to be read.
async function setAside(doc?: object | null): Promise<void> {
  partsDirty = false;
  const parts = unkeptParts();
  const text = doc === undefined ? {} : doc ? { doc } : { doc, versioned: false };
  await keepUnstored({ at: Date.now(), parts, ...text });
  const whole = await wholeParts(parts);
  if (whole.some(([, raw], i) => raw !== parts[i][1])) await keepUnstored({ parts: whole });
}
// How often the text went out at once (flushDocument).
let flushes = 0;
let partsDirty = false;
onPartsChanged(() => { if (!volatile) { partsDirty = true; writeSoon(); } });

async function write(): Promise<void> {
  const take = pending;
  if (!take) return partsDirty ? settleParts() : undefined;
  // A session's keys go back to their pictures, which no other tab could look up.
  const json = withHeldImages(take()).json;
  // Pictures go to IndexedDB and the JSON keeps a key; where that fails they stay
  // inline, which is the only thing localStorage ever held.
  const { json: slim, blobs } = stashImages(json);
  const before = flushes;
  const stashed = await putImages(blobs);
  // Put away meanwhile, the page has stored a newer text than this one.
  if (flushes !== before && pending !== take) return;
  const stored = store(stashed ? slim : json);
  if (!stored) await setAside(json);
  // Every few minutes one version is kept whole, pictures included — the store the
  // localStorage copy is swept against holds only what the open document still uses.
  void keepSnapshot(json, () => weightOf(slim, blobs));
  // Pending until stored, so a flush still has it; a newer document handed in
  // meanwhile stays pending for the write queued behind.
  if (stored && pending === take) {
    pending = null;
    documentReplaced(false);
  }
}

function weightOf(slim: object, blobs: Map<string, string>): number {
  let weight = JSON.stringify(slim).length;
  for (const data of blobs.values()) weight += data.length;
  return weight;
}

/** The document as it stands as a version, for one about to take its place; false when it did not fit. */
export function keepVersionNow(doc: PMNode): Promise<boolean> {
  const { json } = withHeldImages(docWithoutDefaults(doc)), { json: slim, blobs } = stashImages(json);
  return keepSnapshot(json, () => weightOf(slim, blobs), true);
}

// The tab is going away: no time for the IndexedDB round trip, so the JSON goes out
// at once and the pictures follow — an earlier save already holds all but the newest.
// Timer and pending stay, so a page revived from the back/forward cache writes again.
// Leaving, no notice would show, so none is spent on it.
export function flushDocument(leaving = false): void {
  retryUnkept();
  if (!pending) {
    if (partsDirty) settleParts();
    return;
  }
  const json = withHeldImages(pending()).json;
  const { json: slim, blobs } = stashImages(json);
  void putImages(blobs);
  // A picture the store has not confirmed may never land before the tab dies (one just
  // imported), so it stays inline — unless that overflows the quota.
  if (store(stashImages(json, isStored).json, false) || store(slim, !leaving)) {
    flushes++;
    documentReplaced(false);
  }
  else void setAside(json);
}

// Whether the stored document is behind the user's: 'text', or 'parts' for anything else of
// it; '' once it caught up, until the text kept meanwhile is gone. Null in every other case.
const BEHIND_KEY = docKey(BEHIND);
const behind = {
  get: () => docDisk.getItem(BEHIND_KEY) ?? tabPrefs.getItem(BEHIND_KEY),
  set(value: string) {
    if (this.get() === value) return;
    tabPrefs.removeItem(BEHIND_KEY);
    try { docDisk.setItem(BEHIND_KEY, value); } catch { docDisk.removeItem(BEHIND_KEY); tabPrefs.setItem(BEHIND_KEY, value); }
  },
  clear() { docDisk.removeItem(BEHIND_KEY); tabPrefs.removeItem(BEHIND_KEY); },
};

// Whether a text the storage refused may be kept, which the mark had no room to say.
let keptAside = false;

function caughtUp(): void {
  if (behind.get() === null && !keptAside) return;
  if (partsUnkept()) {
    behind.set('parts');
    return void setAside(null);
  }
  keptAside = false;
  behind.set('');
  void dropUnstored().then(() => { if (behind.get() === '') behind.clear(); });
}

// Parts were refused or stored with no newer text to write.
function settleParts(): void {
  partsDirty = false;
  if (behind.get() === 'text') void setAside();
  else caughtUp();
}

function store(json: object, warn = true): boolean {
  try {
    storeDocKey(STORAGE_KEY, JSON.stringify(json));
  } catch (err) {
    behind.set('text');
    keptAside = true;
    if (warn) warnStorageFull(STORAGE_KEY, err);
    return false;
  }
  markWritten();
  retryUnkept();
  caughtUp();
  return true;
}

/**
 * One warning for every part of the document that did not fit. Where other documents
 * share the storage, deleting them is the way out, so the warning says where they are.
 */
export function warnStorageFull(key: string, err: unknown): void {
  if (notKeptTold) return;
  console.error('[autosave] Could not save', key, err);
  warnNotKept(otherDocumentsStored() ? t().dialogs.autosaveQuotaOthers : t().dialogs.autosaveQuota);
}

function warnNotKept(text: string): void {
  if (notKeptTold) return;
  notKeptTold = true;
  alert(text);
}

// What the start itself writes is no change of the user's: only one made since is worth a word.
onRefused((key, err) => {
  if (navigator.userActivation?.hasBeenActive === false) return;
  if (behind.get() !== 'text') behind.set('parts');
  warnStorageFull(key, err);
});

// The user's own words and entries, once per page; a refused switch or view goes unsaid.
let entryTold = false;
onNotKept(() => { if (!entryTold) { entryTold = true; alert(t().dialogs.entryNotKept); } });

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushDocument(); });
  addEventListener('pagehide', () => flushDocument(true));
}

// A document that cannot be loaded is the one place the kept versions are offered:
// nothing in the UI points at them, so this is where a reader meets them. Newest first,
// one question each — the newest may be the one that broke.
async function offerSnapshot(): Promise<object | null> {
  for (const at of await listSnapshots()) {
    const when = formatMoment(at);
    if (!confirm(t().dialogs.openSnapshot(when))) continue;
    const doc = await readSnapshot(at);
    if (doc) return doc;
  }
  return null;
}

// The flag that a document is being handed to the editor; a full localStorage leaves it to
// the tab's own storage, or a document that freezes the editor would do so at every start.
const boot = {
  get: () => docDisk.getItem(BOOT_KEY) ?? tabPrefs.getItem(BOOT_KEY),
  set() { try { docDisk.setItem(BOOT_KEY, '1'); } catch { tabPrefs.setItem(BOOT_KEY, '1'); } },
  clear() { docDisk.removeItem(BOOT_KEY); tabPrefs.removeItem(BOOT_KEY); },
};

// Moves the document out of the next start's way. With no room for a second copy it leaves
// its key first, once a write is seen to pass; else it stays until a newer one takes its place.
function park(raw: string): void {
  try {
    try {
      docDisk.setItem(BROKEN_KEY, raw);
      docDisk.removeItem(STORAGE_KEY);
    } catch {
      docDisk.setItem(BROKEN_KEY, '');
      docDisk.removeItem(STORAGE_KEY);
      docDisk.setItem(BROKEN_KEY, raw);
    }
  } catch { /* nothing can be written */ }
}

/** The stored text as it is, null for none. */
export const storedText = (): string | null => docDisk.getItem(STORAGE_KEY);
/** Puts what this version can read of the stored text in its place; the whole one is kept elsewhere. */
export const replaceStoredText = (json: object): void => storeDocKey(STORAGE_KEY, JSON.stringify(json));
/** Has the next `loadDocument` ask about the stored text before it is opened. */
export const askBeforeLoading = (): void => boot.set();
/** The stored text as a version, with these parts; false when it did not fit. */
export async function keepStoredVersion(raw: string | null, parts: Parts): Promise<boolean> {
  try {
    const doc = JSON.parse(raw ?? '{"type":"doc"}') as object;
    await restoreImages(doc);
    return await keepSnapshot({ app: writtenBy() ?? undefined, ...doc, parts: await wholeParts(parts) }, () => raw?.length ?? 0, true);
  } catch { return false; }
}
/** Its last resort: where a document that blocked the start goes. */
export function setTextAside(raw: string): boolean {
  park(raw);
  return docDisk.getItem(BROKEN_KEY) === raw;
}
export { BROKEN_KEY };

// The record this tab has taken up or declined, over the reload that brings its parts.
const TAKEN_KEY = docKey('edentext-unstored-taken');

// The stores read their parts while the app loads, so other ones show only after a reload.
// Resolves only where the tab cannot carry them over one.
async function reloadWith(parts: [string, string][], at: number): Promise<void> {
  try {
    tabPrefs.store(TAKEN_KEY, String(at));
    if (!takeParts(parts)) return;
  } catch { return; }
  location.reload();
  await new Promise(() => {});
}

// The text stored so far as a version, with the parts the newer document replaces.
async function keepStored(raw: string, kept: Unstored): Promise<void> {
  try {
    const doc = JSON.parse(raw) as object;
    await restoreImages(doc);
    const parts: Parts = await wholeParts(kept.parts.map(([name]): [string, string | null] => [name, docDisk.getItem(docKey(name))]));
    if (await keepSnapshot({ ...doc, parts }, () => raw.length, true)) await keepUnstored({ versioned: true });
  } catch { /* unreadable: nothing to come back to */ }
}

// The stored text with its pictures, null where it is unreadable.
async function wholeStored(raw: string | null): Promise<object | null> {
  try {
    const doc = raw && JSON.parse(raw) as object;
    if (doc) await restoreImages(doc);
    return doc || null;
  } catch { return null; }
}

// What a full storage left behind is offered in place of the older document that is stored;
// declined, it is a version like any other. Where none could be kept, the user is told.
async function newerText(raw: string | null): Promise<object | null> {
  const was = behind.get();
  // Read without the mark too: a storage full to the last byte has no room for it.
  const kept = was === '' ? null : await readUnstored();
  const answered = tabPrefs.getItem(TAKEN_KEY) === String(kept?.at);
  tabPrefs.removeItem(TAKEN_KEY);
  if (!kept) {
    if (was === '') void dropUnstored();
    else void shelveUnstored(() => wholeStored(raw));
    if (was === null) return null;
    behind.clear();
    // Parts a reload carried over (`docScope.ts`) are none the user misses.
    if (was === 'text' || (was && !partsUnkept())) requestAnimationFrame(() => alert(t().dialogs.olderDocumentShown));
    return null;
  }
  if (!answered && kept.doc && raw && !confirm(t().dialogs.openNewerText(formatMoment(kept.at), featureOn('versionHistory')))) {
    await shelveUnstored();
    behind.clear();
    if (partsUnkept()) await reloadWith([], kept.at);
    return null;
  }
  if (!answered) {
    if (kept.doc && raw && !kept.versioned) await keepStored(raw, kept);
    const shown = await wholeParts(kept.parts.map(([name]): [string, string | null] => [name, docStore.getItem(docKey(name))]));
    if (shown.some(([, value], i) => value !== kept.parts[i][1])) {
      const blobs = new Map<string, string>();
      const slim = kept.parts.map(([name, value]): [string, string] => {
        if (!PICTURED.has(name)) return [name, value];
        const { json, blobs: found } = stashImages(JSON.parse(value));
        for (const [key, src] of found) blobs.set(key, src);
        return [name, JSON.stringify(json)];
      });
      await reloadWith(await putImages(blobs, false) ? slim : kept.parts, kept.at);
      requestAnimationFrame(() => alert(t().dialogs.olderDocumentShown));
    }
  }
  keptAside = true;
  if (!kept.doc) return null;
  boot.set();
  const doc = readStoredLists(kept.doc);
  // Still no room: it stays kept and is offered again at the next start.
  const { json: slim, blobs } = stashImages(doc);
  store(await putImages(blobs) ? slim : doc, false);
  return doc;
}

// `onLost`: the stored document was given up or unreadable, so the app starts empty and
// must drop that document's page setup, headers and styles along with it.
export async function loadDocument(onLost?: () => void): Promise<object | null> {
  const raw = docDisk.getItem(STORAGE_KEY);
  if (boot.get()) {
    boot.clear();
    // The user decides: a reload that cut a slow start short is the usual cause, and
    // another try costs nothing a reload would not fix. Given up, the document is parked
    // and the versions the autosave kept aside are offered in its place.
    if (!raw || !confirm(t().dialogs.documentNotLoaded)) {
      if (raw) park(raw);
      await shelveUnstored();
      behind.clear();
      const rescued = await offerSnapshot();
      if (!rescued) {
        onLost?.();
        return null;
      }
      // Under the same flag as any other document: one that freezes the editor again
      // brings this question back instead of repeating the freeze.
      boot.set();
      return rescued;
    }
  }
  const newer = volatile ? null : await newerText(raw);
  if (newer) return newer;
  if (!raw) return null;
  let doc: object;
  try {
    doc = readStoredLists(JSON.parse(raw));
  } catch {
    onLost?.();
    return null;
  }
  boot.set();
  const missing = await restoreImages(doc);
  if (missing) requestAnimationFrame(() => alert(t().dialogs.picturesNotRestored(missing)));
  return doc;
}

// Called once the editor is up and has laid out the document. Until then the boot
// flag stands, so a document that freezes the editor is skipped on the next load.
export function markDocumentLoaded(): void {
  boot.clear();
}

export function clearDocument(): void {
  docDisk.removeItem(STORAGE_KEY);
}
