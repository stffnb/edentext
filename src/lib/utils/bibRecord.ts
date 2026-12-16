// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What every bibliography import shares: a DOI, a page range, a short name made up for a
// record whose file named none. ODF has no DOI field, so a DOI becomes the record's
// doi.org address, or a note beside an address the record already has.

import type { BibFields, BibSource } from '../editor/extensions/bibliographyEntry';

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>]+)/;

/** The DOI in a text — bare, `doi:` or a doi.org address — or null. */
export function doiOf(text: string): string | null {
  const s = text.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  let m = DOI_RE.exec(s)?.[1] ?? null;
  if (!m) return null;
  try { m = decodeURIComponent(m); } catch { /* kept as written */ }
  return m.replace(/[.,;)\]]+$/, '');
}

export const doiUrl = (doi: string): string => `https://doi.org/${doi}`;

/** Puts a DOI into the record: as its address, else as a note. */
export function addDoi(fields: BibFields, doi: string): void {
  if (!fields.url) fields.url = doiUrl(doi);
  else if (!fields.url.includes(doi) && !(fields.note ?? '').includes(doi)) {
    fields.note = fields.note ? `${fields.note}; doi:${doi}` : `doi:${doi}`;
  }
}

/** "12--34", "12-34", "12 – 34" all as "12–34"; a single page or anything else kept. */
export function pageRange(s: string): string {
  return s.trim().replace(/^(\w+)\s*(?:-+|–|—)\s*(\w+)$/, '$1–$2');
}

/** A short name for a record that has none: first author's surname and the year. */
export function sourceKey(fields: BibFields): string {
  const first = (fields.author ?? fields.editor ?? '').split(';')[0].trim();
  const surname = (first.includes(',') ? first.split(',')[0] : first.split(/\s+/).pop() ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]/g, '');
  const word = surname || (fields.title ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/\s+/).find((w) => /[A-Za-z]{3,}/.test(w))?.replace(/[^A-Za-z0-9]/g, '') || 'Source';
  return `${word}${fields.year ?? ''}`;
}

/** Short names made unique within a list: the second "Smith2001" becomes "Smith2001b". */
export function uniqueKeys(sources: BibSource[], taken: Iterable<string> = []): BibSource[] {
  const seen = new Set(taken);
  return sources.map((s) => {
    let id = s.identifier;
    for (let c = 98; seen.has(id); c++) id = `${s.identifier}${c <= 122 ? String.fromCharCode(c) : c - 122}`;
    seen.add(id);
    return id === s.identifier ? s : { ...s, identifier: id };
  });
}
