// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { odfNumFormatAttrs, type LetterSyncFormat } from '../utils/orderedListTypes';
import type { NoteNumFormat } from './noteSettings';
import { docKey, docStore } from './docScope';

// How the page-number field counts: Word's Insert ▸ Page Number ▸ Format Page Numbers,
// LibreOffice's page style ▸ Layout Settings. ODF keeps the format on the page layout
// (`style:num-format`) and the start on the first paragraph (`style:page-number`);
// Word keeps both in the section's `w:pgNumType`.

// Files also number pages 01, 02, in letters that repeat (z, aa, bb) and - 1 -, - 2 - (Word's
// numberInDash); a menu offers them only where they are in force.
export type PageNumFormat = NoteNumFormat | LetterSyncFormat | '01, 02, 03, ...' | '-1-';
export type PageNumbering = { format: PageNumFormat; start: number };

const KEY = docKey('edentext-page-numbering');

export const DEFAULT_PAGE_NUMBERING: PageNumbering = { format: '1', start: 1 };

// The five both word processors offer, in their own order.
export const PAGE_NUM_FORMATS: NoteNumFormat[] = ['1', 'i', 'I', 'a', 'A'];

const FILE_FORMATS: PageNumFormat[] = [...PAGE_NUM_FORMATS, 'aa', 'AA', '01, 02, 03, ...', '-1-'];
export const asPageNumFormat = (v: unknown): PageNumFormat => (FILE_FORMATS.includes(v as PageNumFormat) ? v as PageNumFormat : '1');

/** A page layout's number format; the dashes are its prefix and suffix, as ODF has no such format. */
export const odfPageNumAttrs = (f: PageNumFormat): string => (f === '-1-' ? 'style:num-format="1" style:num-prefix="- " style:num-suffix=" -"' : odfNumFormatAttrs(f));

/** The menus' formats: the five, with the one in force where a file brings another. */
export function pageFormatsFor(own: PageNumFormat | null | undefined): PageNumFormat[] {
  if (own === 'aa' || own === 'AA') return PAGE_NUM_FORMATS.map((f) => (f === own[0] ? own : f));
  return !own || PAGE_NUM_FORMATS.includes(own as NoteNumFormat) ? PAGE_NUM_FORMATS : [...PAGE_NUM_FORMATS, own];
}

// The number a page shows: counted from the nearest section at or above it that
// restarts numbering, else from the document's start. `starts[0]` is the document's;
// a section that counts on carries null.
export function printedPageNumber(
  page: number,
  section: number,
  starts: (number | null)[],
  firstPage: (index: number) => number,
): number {
  for (let i = Math.min(section, starts.length - 1); i > 0; i--) {
    const start = starts[i];
    if (start != null) return page - firstPage(i) + start;
  }
  return page - 1 + (starts[0] ?? 1);
}

// The section in force at a page's top, whose zones, margins and number the page shows: one
// opening below another's text (`shared`: section indices) takes over on the next page.
export function sectionAtTop(page: number, starts: number[], shared: number[]): number {
  return starts.reduce((at, start, k) => (start < page || (start === page && !shared.includes(k + 1)) ? k + 1 : at), 0);
}

// Mirrored margins and the left-page header follow the page *number*, not the sheet:
// probed, LibreOffice calls a page left when its number is even, so a document that
// restarts numbering on the wrong parity really does show two left pages in a row.
export const isLeftPage = (printed: number): boolean => printed % 2 === 0;

export function clampPageStart(n: number): number {
  return Number.isFinite(n) ? Math.min(9999, Math.max(1, Math.round(n))) : 1;
}

export function loadPageNumbering(): PageNumbering {
  try {
    const raw = docStore.getItem(KEY);
    if (!raw) return { ...DEFAULT_PAGE_NUMBERING };
    const data = JSON.parse(raw) as Partial<PageNumbering>;
    return {
      format: asPageNumFormat(data.format),
      start: clampPageStart(Number(data.start)),
    };
  } catch {
    return { ...DEFAULT_PAGE_NUMBERING };
  }
}

export function savePageNumbering(value: PageNumbering): void {
  if (value.format === '1' && value.start === 1) docStore.removeItem(KEY);
  else docStore.setItem(KEY, JSON.stringify(value));
}
