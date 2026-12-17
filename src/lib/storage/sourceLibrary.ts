// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The source library: bibliography records kept beside the documents, as LibreOffice's
// bibliography database and Word's master source list are. Imported files land here; a
// citation copies its record into the document, which is where the file keeps it.

import { isBibType, ODF_BIB_FIELDS, type BibSource } from '../editor/extensions/bibliographyEntry';
import { prefs } from './prefs';

const KEY = 'edentext-source-library';
const FIELDS = new Set<string>(ODF_BIB_FIELDS);

export function loadSourceLibrary(): BibSource[] {
  try {
    const raw = prefs.getItem(KEY);
    const data = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(data)) return [];
    return data.flatMap((e) => {
      const s = e as Partial<BibSource>;
      if (!s || typeof s.identifier !== 'string' || !s.identifier.trim()) return [];
      const fields = Object.fromEntries(Object.entries(s.fields ?? {})
        .filter(([k, v]) => FIELDS.has(k) && typeof v === 'string' && v.trim()));
      return [{ identifier: s.identifier.trim(), type: isBibType(s.type) ? String(s.type) : 'misc', fields }];
    });
  } catch {
    return [];
  }
}

export function saveSourceLibrary(list: BibSource[]): void {
  if (list.length) prefs.setItem(KEY, JSON.stringify(list));
  else prefs.removeItem(KEY);
}

const same = (a: BibSource, b: BibSource): boolean =>
  a.type === b.type && JSON.stringify(Object.entries(a.fields).sort()) === JSON.stringify(Object.entries(b.fields).sort());

/**
 * Imported records merged into the library: one the library holds already, by short name
 * and content, is skipped (so importing a file twice adds nothing); a new one under a short name already taken gets a letter after
 * it, so an import never overwrites a record.
 */
export function mergeSources(library: BibSource[], incoming: BibSource[]): { list: BibSource[]; added: number } {
  const list = [...library];
  let added = 0;
  for (const s of incoming) {
    // The same record under its name, or under the lettered name an earlier import gave it.
    if (list.some((x) => x.identifier.startsWith(s.identifier) && same(x, s))) continue;
    let id = s.identifier;
    for (let c = 98; list.some((x) => x.identifier === id); c++) id = `${s.identifier}${c <= 122 ? String.fromCharCode(c) : c - 122}`;
    list.push({ ...s, identifier: id });
    added++;
  }
  return { list, added };
}

/** The records whose short name, author, title, year or any other field holds every word of the query. */
export function searchSources<T extends BibSource>(list: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((s) => {
    const hay = [s.identifier, ...Object.values(s.fields)].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
