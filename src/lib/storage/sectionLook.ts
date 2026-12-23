// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { readBorder, type MarkSet, type PageBorder } from './pageDecor';
import { readMarks } from './pageMarks';
import { normalizeLineNumbering, type LineNumbering } from './lineNumbering';

// The page border, watermarks, line numbers and direction of a section past the first. The first one's
// are the document's (pageDecor.ts, lineNumbering.ts, writingMode.ts); a later section
// keeps only what it has otherwise, so one storing nothing shows the document's.

/** null or absent = the document's; a `border` of false is no border where it has one. */
export type OwnLook = { border?: PageBorder | false | null; marks?: MarkSet | null; lineNumbering?: LineNumbering | null; rtl?: boolean | null };
export type Look = { border: PageBorder | null; marks: MarkSet; lineNumbering: LineNumbering; rtl: boolean };

const KEYS = ['border', 'marks', 'lineNumbering', 'rtl'] as const;

/** What a section shows. */
export function lookOf(own: OwnLook | null | undefined, doc: Look): Look {
  return {
    border: own?.border === false ? null : own?.border ?? doc.border,
    marks: own?.marks ?? doc.marks,
    lineNumbering: own?.lineNumbering ?? doc.lineNumbering,
    rtl: own?.rtl ?? doc.rtl,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a section showing `look` keeps of its own under the document's. */
export function ownLook(look: Look, doc: Look): OwnLook {
  const lines = look.lineNumbering.on || doc.lineNumbering.on;
  return {
    ...(same(look.border, doc.border) ? {} : { border: look.border ?? false }),
    ...(same(look.marks, doc.marks) ? {} : { marks: look.marks }),
    ...(lines && !same(look.lineNumbering, doc.lineNumbering) ? { lineNumbering: look.lineNumbering } : {}),
    ...(look.rtl === doc.rtl ? {} : { rtl: look.rtl }),
  };
}

/** The sets without their own value of `key`: one set for the whole document wins. */
export function dropOwn<T extends OwnLook>(sections: T[], key: keyof OwnLook): T[] {
  if (!sections.some((s) => s[key] != null)) return sections;
  return sections.map((s) => { const { [key]: _own, ...rest } = s; return rest as T; });
}

/** A line numbering change: on, off or a restart is every section's; any other value
 *  changes in the sections that number their lines their own way too. */
export function changeLines<T extends OwnLook>(sections: T[], patch: Partial<LineNumbering>): T[] {
  if ('on' in patch) return dropOwn(sections, 'lineNumbering');
  return sections.map((s) => (s.lineNumbering ? { ...s, lineNumbering: { ...s.lineNumbering, ...patch } } : s));
}

/** A set showing what it does now once the document's values change. */
export function keepLook<T extends OwnLook>(set: T, was: Look, now: Look): T {
  if (same(was, now)) return set;
  const { border: _b, marks: _m, lineNumbering: _l, rtl: _r, ...rest } = set;
  return { ...rest, ...ownLook(lookOf(set, was), now) } as T;
}

/** A stored set with these values checked as the document's own are. */
export function readOwnLook<T extends object>(set: T): T {
  if (!set || !KEYS.some((k) => k in set)) return set;
  const { border, marks, lineNumbering, rtl, ...rest } = set as T & OwnLook;
  return {
    ...rest,
    ...(border === false ? { border } : readBorder(border) ? { border: readBorder(border) } : {}),
    ...(marks ? { marks: readMarks(marks) } : {}),
    ...(lineNumbering ? { lineNumbering: normalizeLineNumbering(lineNumbering) } : {}),
    ...(typeof rtl === 'boolean' ? { rtl } : {}),
  } as T;
}
