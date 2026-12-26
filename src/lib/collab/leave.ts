// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { withoutDefaults } from '../storage/autosave';
import { docDisk, documentEntries, freshSlot, keepAsNewDocument, volatile } from '../storage/docScope';
import { idbRequest, idbWrite, openDb } from '../storage/idb';
import { keepEmbeddedFonts } from '../storage/embeddedFontStore';
import { putImages, stashImages, withHeldImages } from '../storage/imageStore';
import { tabPrefs } from '../storage/prefs';

// Leaving a joined session (docs/architecture/collab.md, Storage). A joiner holds the
// document in memory only, so it either keeps it as a new document of this browser or
// drops it; both reload the tab without the link. New or Open keeps a replaced one the same way.

/** Set right before a reload the reader chose, so the unload warning stays out of it. */
export const unload = { quiet: false };

// Not a document's own: a broken or half-loaded copy, what the storage refused, and the file a joiner never had.
const SKIP = new Set(['edentext-doc', 'edentext-doc-loading', 'edentext-doc-broken', 'edentext-doc-behind', 'edentext-doc-file']);
// The values whose pictures come back from the image store when the copy opens (`restoreImages`).
const PICTURED = new Set(['edentext-doc', 'edentext-header', 'edentext-header-first', 'edentext-header-even', 'edentext-footer',
  'edentext-footer-first', 'edentext-footer-even', 'edentext-hf-sections', 'edentext-page-decor']);

/** Stores the open document, its stores, pictures (held ones too) and fonts as a new document for this tab. */
export function keepSessionCopy(editor: Editor): Promise<boolean> {
  return keepCopy(editor, true);
}

/**
 * The same as a closed document of this browser, for the one New or Open is about to
 * replace unsaved: it stays under Recent documents. Nothing where nothing is stored.
 */
export function keepReplacedCopy(editor: Editor): Promise<boolean> {
  // False also when anything on the way failed, so the caller can tell the reader.
  return volatile ? Promise.resolve(false) : keepCopy(editor, false).catch(() => false);
}

/**
 * An earlier version of this document (`storage/snapshots.ts`) as a closed document of
 * this browser, under this one's page setup, styles and zones; its id, or null when it did not fit.
 */
export function keepVersionCopy(doc: object): Promise<string | null> {
  return keepDoc(doc, false).catch(() => null);
}

/**
 * A mail merge's result (`utils/mailMerge.ts`) as a closed document of this browser under
 * this one's page setup, styles and zones, named `name`, without the data source; its id, or null.
 */
export function keepMergedCopy(editor: Editor, doc: Record<string, unknown>, name: string): Promise<string | null> {
  const json = withoutDefaults(withHeldImages(doc).json, editor.schema);
  return keepDoc(json, false, { 'edentext-doc-name': name, 'edentext-mail-merge': null }).catch(() => null);
}

async function keepCopy(editor: Editor, open: boolean): Promise<boolean> {
  return (await keepDoc(withoutDefaults(withHeldImages(editor.getJSON()).json, editor.schema), open)) !== null;
}

async function keepDoc(doc: object, open: boolean, own: Record<string, string | null> = {}): Promise<string | null> {
  const values: [string, string][] = [['edentext-doc', JSON.stringify(doc)]];
  // A session's stores hold this document alone; the browser's hold every document's.
  const stored = volatile ? Array.from({ length: docDisk.length }, (_, i): [string, string] => [docDisk.key(i)!, docDisk.getItem(docDisk.key(i)!)!]) : documentEntries();
  for (const [name, value] of stored) if (!SKIP.has(name) && !(name in own)) values.push([name, value]);
  for (const [name, value] of Object.entries(own)) if (value !== null) values.push([name, value]);
  const blobs = new Map<string, string>();
  const slim = values.map(([name, raw]): [string, string] => {
    // Pictures and a kept object's large parts into the image store.
    if (raw.length < 4096 || !PICTURED.has(name)) return [name, raw];
    try {
      const { json, blobs: found } = stashImages(JSON.parse(raw));
      for (const [k, v] of found) blobs.set(k, v);
      return [name, found.size ? JSON.stringify(json) : raw];
    } catch { return [name, raw]; }
  });
  // Pinned, not swept: no stored document names them until the keys below are written.
  const stashed = !blobs.size || await putImages(blobs, false);
  const id = keepAsNewDocument(stashed ? slim : values, open);
  if (id !== null) await keepEmbeddedFonts(id);
  return id;
}

/** Reloads this tab without the session link: into the kept copy, the tab's own document, or with `fresh` a new one. */
export function reloadAlone(fresh = false): void {
  unload.quiet = true;
  if (fresh) freshSlot();
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
}

/** What a joiner opens once it has left, carried over the reload: a file, a template (built in or the installation's) or a new document. */
export type Opening = { file: { bytes: Uint8Array; name: string; handle: FileSystemFileHandle | null } } | { template: string } | { blank: true };

// One entry per tab, named in its sessionStorage, so another tab loading meanwhile takes none.
const DB = 'edentext-opening';
const STORE = 'opening';
const TAB = 'edentext-opening';

export async function putOpening(opening: Opening): Promise<void> {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
  const db = await openDb(DB, STORE);
  try {
    await idbWrite(db, STORE, (s) => s.put(opening, id)).catch(() => {
      // A handle that cannot be cloned (the desktop app's path handle) goes without: Save asks where.
      if (!('file' in opening)) throw new Error('opening not stored');
      return idbWrite(db, STORE, (s) => s.put({ file: { ...opening.file, handle: null } }, id));
    });
  } finally { db.close(); }
  tabPrefs.store(TAB, id);
}

export async function takeOpening(): Promise<Opening | null> {
  const id = tabPrefs.getItem(TAB);
  if (!id) return null;
  tabPrefs.removeItem(TAB);
  const db = await openDb(DB, STORE);
  try {
    const opening = await idbRequest<Opening | undefined>(db, STORE, 'readonly', (s) => s.get(id));
    await idbRequest(db, STORE, 'readwrite', (s) => s.delete(id));
    return opening ?? null;
  } finally { db.close(); }
}
