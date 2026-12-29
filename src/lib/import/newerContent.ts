// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { getSchema, type JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { extensions } from '../editor/extensions';
import { featureOn } from '../features';
import { t } from '../i18n/i18n.svelte';
import { BROKEN_KEY, askBeforeLoading, keepStoredVersion, markWritten, replaceStoredText, setTextAside, storedText, withoutDefaults, writtenBy } from '../storage/autosave';
import { NOT_COPIED, docKey, docStore, documentEntries, keepAsNewDocument, loadRetention, volatile } from '../storage/docScope';
import { keepEmbeddedFonts, loadEmbeddedFonts } from '../storage/embeddedFontStore';
import { HF_ZONE_KEYS, type HfSet } from '../storage/headerFooter';
import { keepSnapshot } from '../storage/snapshots';
import { schemaOfZones } from './repairContent';
import { hasUnknownAttrs, readablePart } from './repairNode';

// A stored document can hold nodes and marks of a newer version (a rolled-back server, an
// older desktop app). It opens without them, the whole one kept aside.

const ZONES = ['header', 'footer', 'header-first', 'footer-first', 'header-even', 'footer-even'].map((z) => `edentext-${z}`);
const SECTIONS = 'edentext-hf-sections';
type Kept = 'recent' | 'version' | 'broken' | null;

/** Whether `app` is a later version than this one; builds of one version have no order. */
export function isNewerApp(app: unknown): boolean {
  const [a, b] = [app, __APP_VERSION__].map((v) => /^(\d+)\.(\d+)\.(\d+)/.exec(String(v))?.slice(1).map(Number));
  const i = a && b ? a.findIndex((n, at) => n !== b[at]) : -1;
  return i >= 0 && a![i] > b![i];
}

const parsed = <T>(raw: string | null): T | null => { try { return JSON.parse(raw ?? 'null') as T | null; } catch { return null; } };

/** Says that content was left out, and where the whole document is. */
export function tellNewerContent(kept: Kept): void {
  const { dialogs, ribbon, browserDocs } = t();
  const place = kept === 'broken' ? `"${BROKEN_KEY}"`
    : kept && (kept === 'recent' || featureOn('versionHistory')) ? `${ribbon.tabs.file} ▸ ${kept === 'recent' ? browserDocs.title : browserDocs.versionsTitle}` : null;
  requestAnimationFrame(() => alert(dialogs.newerContent + (place ? `\n\n${dialogs.newerContentKept(place)}` : '')));
}

async function keepWhole(raw: string | null): Promise<Kept> {
  const parts = documentEntries().filter(([name]) => name !== 'edentext-doc' && !NOT_COPIED.has(name));
  // A closed copy goes at the next start where documents are not kept, or it is protected.
  if (loadRetention() === 'keep' && docStore.getItem(docKey('edentext-doc-protected')) !== '1') {
    const fonts = await loadEmbeddedFonts();
    const id = keepAsNewDocument([['edentext-doc', raw ?? '{"type":"doc"}'], ...parts], false);
    if (id !== null) {
      await keepEmbeddedFonts(id, fonts);
      return 'recent';
    }
  }
  if (await keepStoredVersion(raw, parts)) return 'version';
  return raw && setTextAside(raw) ? 'broken' : null;
}

/**
 * Before the app reads this tab's stored document: what this version does not know goes out
 * of it, once the whole one is kept. A text of which nothing is left stays, and the start asks.
 */
export async function settleNewerContent(): Promise<void> {
  if (volatile) return;
  const raw = storedText(), schema = getSchema(extensions), zoneSchema = schemaOfZones();
  const stored = parsed<JSONContent>(raw);
  const text = stored && readablePart(stored, schema);
  if (text === false) return askBeforeLoading();
  const parts: [string, JSONContent | HfSet[] | null][] = [];
  for (const name of ZONES) {
    const doc = parsed<JSONContent>(docStore.getItem(docKey(name)));
    const part = doc && readablePart(doc, zoneSchema);
    if (part !== null) parts.push([name, part || null]);
  }
  const sets = parsed<HfSet[]>(docStore.getItem(docKey(SECTIONS)));
  let changed = false;
  const sections = Array.isArray(sets) ? sets.map((set) => {
    const out = { ...set };
    for (const k of HF_ZONE_KEYS) {
      const part = set?.[k] ? readablePart(set[k] as JSONContent, zoneSchema) : null;
      if (part !== null) { out[k] = (part || null) as HfSet[typeof k]; changed = true; }
    }
    return out;
  }) : [];
  if (changed) parts.push([SECTIONS, sections]);
  // An attribute counts where a newer version wrote the document, and any the body knows is known.
  const unknown = isNewerApp(writtenBy()) && (hasUnknownAttrs(stored, schema)
    || ZONES.some((name) => hasUnknownAttrs(parsed(docStore.getItem(docKey(name))), schema))
    || (Array.isArray(sets) && sets.some((set) => HF_ZONE_KEYS.some((k) => hasUnknownAttrs(set?.[k], schema)))));
  if (!text && !parts.length && !unknown) return raw === null ? undefined : markWritten();
  const kept = await keepWhole(raw);
  // Not kept anywhere, it stays as stored until the user changes it.
  if (kept) {
    for (const [name, value] of parts) {
      if (value) docStore.setItem(docKey(name), JSON.stringify(value));
      else docStore.removeItem(docKey(name));
    }
    if (text) try { replaceStoredText(withoutDefaults(text, schema)); } catch { /* no room: read again at the next start */ }
    markWritten();
  }
  tellNewerContent(kept);
}

/** A document `loadDocument` or the version history hands over, as far as this version can read
 *  it; false where nothing is left. `listed`: it stays among the versions as it is. */
export async function readableDocument(doc: JSONContent, schema: Schema, listed = false): Promise<JSONContent | false> {
  const part = readablePart(doc, schema);
  if (part || (isNewerApp((doc as { app?: string }).app) && hasUnknownAttrs(doc, schema))) tellNewerContent(listed || await keepSnapshot(doc, () => JSON.stringify(doc).length, true) ? 'version' : null);
  return part ?? doc;
}
