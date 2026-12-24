// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// How much the AutoText library takes: every entry is held in memory, pictures included.
// A limit refuses only what would grow beyond it; what is over one already stays as it is.

import type { AutoTextDraft, AutoTextEntry } from './autoText';

/** Sizes in characters, which is what a picture's data weighs in bytes. */
export const AUTOTEXT_LIMITS = { count: 5000, entry: 10e6, total: 200e6 };
/** The largest file read at all: a full library with its JSON around it. */
export const AUTOTEXT_FILE_MAX = 300e6;
export type AutoTextLimit = keyof typeof AUTOTEXT_LIMITS;

// The characters a value holds, without writing it out as JSON.
function charsIn(value: unknown): number {
  if (typeof value === 'string') return value.length;
  if (!value || typeof value !== 'object') return 4;
  let n = 2;
  for (const [key, v] of Object.entries(value)) n += key.length + charsIn(v);
  return n;
}
// Entries are replaced, never changed in place.
const sizes = new WeakMap<AutoTextDraft, number>();
function sizeOf(e: AutoTextDraft): number {
  let size = sizes.get(e);
  if (size === undefined) sizes.set(e, (size = charsIn(e)));
  return size;
}

/** The limit that putting `next` in the place of `old` would break, or null. */
export function autoTextLimit(library: readonly AutoTextEntry[], next: readonly AutoTextDraft[], old: readonly AutoTextEntry[] = []): AutoTextLimit | null {
  const sum = (list: readonly AutoTextDraft[]) => list.reduce((n, e) => n + sizeOf(e), 0);
  if (next.length > old.length && library.length - old.length + next.length > AUTOTEXT_LIMITS.count) return 'count';
  if (next.some((e, i) => sizeOf(e) > Math.max(AUTOTEXT_LIMITS.entry, old[i] ? sizeOf(old[i]) : 0))) return 'entry';
  const grown = sum(next) - sum(old);
  return grown > 0 && sum(library) + grown > AUTOTEXT_LIMITS.total ? 'total' : null;
}
