// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { readMark, readMarkVariants, type MarkSet, type PageDecor, type PageMark } from './pageDecor';
import type { HfSet } from './headerFooter';

// Which pages show which watermark. Both formats keep it in a header, so it belongs to a
// section and a kind of page; the first section's is the document's (`PageDecor`), a later
// one keeps a set of its own where it differs (`OwnLook.marks`).

export type MarkKind = keyof MarkSet;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function readMarks(raw: unknown): MarkSet {
  const running = readMark((raw as Partial<MarkSet> | null)?.default);
  return { default: running, ...readMarkVariants(raw, running) };
}

/** The first section's watermarks. */
export const documentMarks = (decor: PageDecor): MarkSet => ({ default: readMark(decor), ...decor.marks });

/** The document's decoration with the first section's watermarks replaced. */
export function withDocumentMarks(decor: PageDecor, marks: MarkSet): PageDecor {
  const { marks: _m, picture: _p, ...rest } = decor, { default: running, ...variants } = marks;
  return { ...rest, watermark: running?.watermark ?? null, ...(running?.picture ? { picture: running.picture } : {}),
    ...(Object.keys(variants).length ? { marks: variants } : {}) };
}

/** What a page of `kind` shows, `set` saying whether its section tells the kinds apart. */
export function markOf(marks: MarkSet, kind: MarkKind, set?: { differentFirstPage?: boolean; differentOddEven?: boolean } | null): PageMark | null {
  const apart = kind === 'first' ? set?.differentFirstPage : kind === 'even' && set?.differentOddEven;
  const own = apart ? marks[kind] : undefined;
  return own === undefined ? marks.default : own;
}

export const hasMark = (marks: MarkSet): boolean => !!(marks.default || marks.first || marks.even);

/** The watermark a dialog speaks of: the first one the document has. */
export function shownMark(decor: PageDecor, sections: HfSet[]): PageMark | null {
  for (const m of [documentMarks(decor), ...sections.map((s) => s.marks)]) {
    const mark = m && (m.default ?? m.first ?? m.even);
    if (mark) return mark;
  }
  return null;
}

/** Changes that watermark on the pages showing it. A first one goes on every page, and
 *  `next` null takes them all away. */
export function changeMark(decor: PageDecor, sections: HfSet[], next: PageMark | null): { decor: PageDecor; sections: HfSet[] } {
  const was = shownMark(decor, sections);
  if (!was || !next) {
    return { decor: withDocumentMarks(decor, { default: next }), sections: sections.some((s) => s.marks) ? sections.map(({ marks: _m, ...s }) => s) : sections };
  }
  const swap = (marks: MarkSet): MarkSet => {
    const out = { ...marks };
    for (const k of ['default', 'first', 'even'] as const) if (out[k] && same(out[k], was)) out[k] = next;
    return out;
  };
  return { decor: withDocumentMarks(decor, swap(documentMarks(decor))), sections: sections.map((s) => (s.marks ? { ...s, marks: swap(s.marks) } : s)) };
}
