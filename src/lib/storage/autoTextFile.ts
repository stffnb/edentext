// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The AutoText library as a file: what the manager exports and imports.

import type { Schema } from '@tiptap/pm/model';
import { foreignAutoText } from '../editor/autoTextContent';
import { storedListJson } from '../utils/orderedListTypes';
import { entryForShortcut, freeName, readEntry, type AutoTextDraft, type AutoTextEntry } from './autoText';

const FORMAT = 'edentext-autotext';
const VERSION = 1;

export function autoTextFile(entries: readonly AutoTextEntry[]): string {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    entries: entries.map(({ name, shortcut, category, content }) => ({ name, shortcut, category, content: storedListJson(content) })),
  });
}

/** `add` goes to `addAutoText`; the rest counts entries: already in the library, added
 *  without their shortcut as it is taken, and holding nothing this version can read. */
export type AutoTextImport = { add: AutoTextDraft[]; skipped: number; noShortcut: number; unreadable: number };

/** What a file adds to the library `own`, or null for one that is no AutoText file, is a
 *  newer version's or is broken anywhere: then nothing of it is taken. */
export function readAutoTextFile(text: string, own: readonly AutoTextEntry[], schema: Schema): AutoTextImport | null {
  let drafts: (AutoTextDraft | null)[];
  try {
    const file = JSON.parse(text);
    if (file?.format !== FORMAT || !(file.version >= 1 && file.version <= VERSION) || !Array.isArray(file.entries)) return null;
    drafts = file.entries.map(readEntry);
  } catch {
    return null;
  }
  const out: AutoTextImport = { add: [], skipped: 0, noShortcut: 0, unreadable: 0 };
  const library: AutoTextEntry[] = [...own];
  const names = new Set(own.map((e) => e.name));
  const said = (content: AutoTextDraft['content']) => JSON.stringify(foreignAutoText(content, schema));
  for (const draft of drafts) {
    const name = draft?.name.trim();
    if (!draft || !name) return null;
    const content = foreignAutoText(draft.content, schema);
    if (!content) { out.unreadable++; continue; }
    // Under its own name or the number an earlier import gave it.
    const same = library.filter((e) => e.name === name || (e.name.startsWith(`${name} (`) && /^\d+\)$/.test(e.name.slice(name.length + 2))));
    const json = JSON.stringify(content);
    if (same.some((e) => said(e.content) === json)) { out.skipped++; continue; }
    let shortcut = draft.shortcut.trim();
    if (entryForShortcut(library, shortcut)) { shortcut = ''; out.noShortcut++; }
    const add = { name: freeName(name, names), shortcut, category: draft.category.trim(), content };
    names.add(add.name);
    library.push({ ...add, id: '' });
    out.add.push(add);
  }
  return out;
}
