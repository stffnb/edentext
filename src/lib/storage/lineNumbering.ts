// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// LibreOffice's Tools ▸ Line Numbering / Word's Layout ▸ Line Numbers. Off by default in
// both, so a fresh document writes nothing and neither importer stamps it on a file that
// declares none. ODF keeps it as one <text:linenumbering-configuration> in office:styles,
// Word as <w:lnNumType> in every w:sectPr (probed).

const KEY = docKey('edentext-line-numbering');

export type LineNumbering = {
  on: boolean;
  /** Only every nth line shows its number — LibreOffice's "Interval". */
  interval: number;
  /** Gap from the number to the text, in cm; null is Word's automatic one (autoDistanceCm). */
  distanceCm: number | null;
  /** Where the count starts over; `section` only comes from a file. */
  restart: 'continuous' | 'page' | 'section';
  /** The number the count begins at, absent at 1; from a file as well. */
  start?: number;
  /** Whether an empty line counts, as it does in both word processors by default. */
  countEmpty: boolean;
};

export const DEFAULT_LINE_NUMBERING: LineNumbering & { distanceCm: number } = {
  on: false, interval: 5, distanceCm: 0.5, restart: 'continuous', countEmpty: true,
};

/** Word's own gap where a section names none, narrower in columns (measured in its PDFs). */
export const autoDistanceCm = (inColumns: boolean): number => (inColumns ? 0.3175 : 0.635);

export function normalizeLineNumbering(raw: unknown): LineNumbering {
  const v = raw as Partial<LineNumbering> | null | undefined;
  if (!v || typeof v !== 'object') return DEFAULT_LINE_NUMBERING;
  const clamp = (n: unknown, lo: number, hi: number, fallback: number) => {
    const x = Number(n);
    return Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x * 100) / 100)) : fallback;
  };
  return {
    on: v.on === true,
    interval: Math.round(clamp(v.interval, 1, 100, DEFAULT_LINE_NUMBERING.interval)),
    distanceCm: v.distanceCm === null ? null : clamp(v.distanceCm, 0, 5, DEFAULT_LINE_NUMBERING.distanceCm),
    restart: v.restart === 'page' || v.restart === 'section' ? v.restart : 'continuous',
    countEmpty: v.countEmpty !== false,
    ...(Number(v.start) > 1 ? { start: Math.round(clamp(v.start, 1, 32767, 1)) } : {}),
  };
}

export function loadLineNumbering(): LineNumbering {
  try {
    const raw = docStore.getItem(KEY);
    return raw ? normalizeLineNumbering(JSON.parse(raw)) : DEFAULT_LINE_NUMBERING;
  } catch {
    return DEFAULT_LINE_NUMBERING;
  }
}

export function saveLineNumbering(ln: LineNumbering): void {
  if (!ln.on) docStore.removeItem(KEY);
  else docStore.setItem(KEY, JSON.stringify(ln));
}
