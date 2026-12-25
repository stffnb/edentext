// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { t } from '../i18n/i18n.svelte';
import { formatMoment } from './dateFormat.svelte';
import { stashImages, putImages, restoreImages, isStored, withHeldImages } from './imageStore';
import { keepSnapshot, listSnapshots, readSnapshot } from './snapshots';
import { docDisk, docKey, documentReplaced, onRefused, otherDocumentsStored, retryUnkept, storeDocKey, volatile } from './docScope';
import { storageBlocked, tabPrefs } from './prefs';
import { collabKey, embedded } from '../embed/mode';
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
  if (timeout) clearTimeout(timeout);
  timeout = setTimeout(() => { chain = chain.then(write); }, DEBOUNCE_MS);
}

async function write(): Promise<void> {
  const take = pending;
  if (!take) return;
  // A session's keys go back to their pictures, which no other tab could look up.
  const json = withHeldImages(take()).json;
  // Pictures go to IndexedDB and the JSON keeps a key; where that fails they stay
  // inline, which is the only thing localStorage ever held.
  const { json: slim, blobs } = stashImages(json);
  const stashed = await putImages(blobs);
  const stored = store(stashed ? slim : json);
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
  if (!pending) return;
  const json = withHeldImages(pending()).json;
  const { json: slim, blobs } = stashImages(json);
  void putImages(blobs);
  // A picture the store has not confirmed may never land before the tab dies (one just
  // imported), so it stays inline — unless that overflows the quota.
  if (store(stashImages(json, isStored).json, false) || store(slim, !leaving)) documentReplaced(false);
}

function store(json: object, warn = true): boolean {
  try {
    storeDocKey(STORAGE_KEY, JSON.stringify(json));
  } catch (err) {
    if (warn) warnStorageFull(STORAGE_KEY, err);
    return false;
  }
  retryUnkept();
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
onRefused((key, err) => { if (navigator.userActivation?.hasBeenActive !== false) warnStorageFull(key, err); });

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
