// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// cm. `mirrored` = ODF style:page-usage="mirrored" / Word's mirror margins: left and
// right are the inner/outer pair, and an even (left-hand) page swaps them.
// `gutter` is the binding allowance, already **inside** `left` (the inner margin when
// mirrored), as LibreOffice's fo:margin-left holds it: layout reads `left` alone, and only
// the margin fields and Word's w:pgMar (left without it) take it back out. `gutterTop`
// (absent when off) binds at the top instead: the gutter is then inside `top`.
export type PageMargins = {
  top: number; bottom: number; left: number; right: number; mirrored?: boolean; gutter?: number; gutterTop?: boolean;
};

export type MarginAxis = 'top' | 'bottom' | 'left' | 'right';

// The flag is absent, never false, when off: margins are compared whole, so a stored
// `mirrored: false` would read as a different page setup than an unmirrored one.
// Mirrored, the gutter binds inside, so one at the top moves to the left margin.
export function withMirrored(m: PageMargins, on: boolean): PageMargins {
  const { mirrored: _was, ...rest } = on && m.gutterTop ? withGutterTop(m, false) : m;
  return on ? { ...rest, mirrored: true } : rest;
}

// Mirrored, the left/right pair is the inner/outer one — the label the field carries.
export function marginAxisLabel(axis: MarginAxis, m: PageMargins): MarginAxis | 'inner' | 'outer' {
  if (!m.mirrored || (axis !== 'left' && axis !== 'right')) return axis;
  return axis === 'left' ? 'inner' : 'outer';
}

export const gutterOf = (m: PageMargins): number => m.gutter ?? 0;
// The margin the gutter is inside: the top one when the page binds there.
export const gutterEdge = (m: PageMargins): 'top' | 'left' => (m.gutterTop && !m.mirrored ? 'top' : 'left');

// What a margin field shows and what typing into it changes: the field of the gutter's
// edge is the margin without the gutter, which stays where it is.
export const shownMargin = (m: PageMargins, edge: MarginAxis): number =>
  edge === gutterEdge(m) ? Math.max(0, m[edge] - gutterOf(m)) : m[edge];
export const marginPatch = (m: PageMargins, edge: MarginAxis, cm: number): Partial<PageMargins> =>
  ({ [edge]: edge === gutterEdge(m) ? cm + gutterOf(m) : cm });
// A new gutter moves the text edge by the difference; 0 removes the key.
export function gutterPatch(m: PageMargins, cm: number): Partial<PageMargins> {
  const g = Math.round(Math.min(MAX_CM, Math.max(0, Number.isFinite(cm) ? cm : 0)) * 1000) / 1000;
  const edge = gutterEdge(m);
  return { [edge]: Math.max(0, m[edge] - gutterOf(m)) + g, gutter: g > 0 ? g : undefined };
}
// Moves the gutter to the top edge or back to the left one; the flag is absent when off.
export function gutterTopPatch(m: PageMargins, top: boolean): Partial<PageMargins> {
  const g = gutterOf(m), from = m.gutterTop ? 'top' : 'left', to = top && !m.mirrored ? 'top' : 'left';
  if (from === to) return { gutterTop: to === 'top' || undefined };
  return { [from]: Math.max(0, m[from] - g), [to]: m[to] + g, gutterTop: to === 'top' || undefined };
}
export function withGutterTop(m: PageMargins, top: boolean): PageMargins {
  const { gutterTop: _was, ...rest } = { ...m, ...gutterTopPatch(m, top) };
  return top && !m.mirrored ? { ...rest, gutterTop: true } : rest;
}

const KEY = docKey('edentext-page-margins');

// LibreOffice Writer's default page margins (Word uses 2.54cm all round). Only a new
// document gets these — an imported one always adopts its own page geometry.
export const DEFAULT_MARGINS: PageMargins = { top: 2, bottom: 2, left: 2, right: 2 };

// An imported margin is laid out as the file declares it — a back cover really does push
// its five lines to the page foot with a 21cm top. The only cap is that the page keeps a
// strip of text, or the flow would measure a column of no height at all.
export const MIN_CONTENT_CM = 1;

export function fitMargins(m: PageMargins, pageWidthCm: number, pageHeightCm: number): PageMargins {
  const pair = (a: number, b: number, page: number): [number, number] => {
    const room = Math.max(0, page - MIN_CONTENT_CM);
    const first = Math.min(Math.max(0, a), room);
    return [first, Math.min(Math.max(0, b), room - first)];
  };
  const [top, bottom] = pair(m.top, m.bottom, pageHeightCm);
  const [left, right] = pair(m.left, m.right, pageWidthCm);
  return { ...m, top, bottom, left, right };
}

export const PX_PER_CM = 96 / 2.54; // 37.795 — A4 @96dpi
export const cmToPx = (cm: number) => cm * PX_PER_CM;

const MIN_CM = 0;
const MAX_CM = 10;

function clampCm(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(MAX_CM, Math.max(MIN_CM, n));
}

export function loadPageMargins(): PageMargins {
  const raw = docStore.getItem(KEY);
  if (!raw) return { ...DEFAULT_MARGINS };
  try {
    const parsed = JSON.parse(raw);
    return {
      top:    typeof parsed.top    === 'number' ? clampCm(parsed.top)    : DEFAULT_MARGINS.top,
      bottom: typeof parsed.bottom === 'number' ? clampCm(parsed.bottom) : DEFAULT_MARGINS.bottom,
      left:   typeof parsed.left   === 'number' ? clampCm(parsed.left)   : DEFAULT_MARGINS.left,
      right:  typeof parsed.right  === 'number' ? clampCm(parsed.right)  : DEFAULT_MARGINS.right,
      ...(parsed.mirrored === true ? { mirrored: true } : {}),
      ...(typeof parsed.gutter === 'number' && parsed.gutter > 0 ? { gutter: clampCm(parsed.gutter) } : {}),
      ...(parsed.gutterTop === true ? { gutterTop: true } : {}),
    };
  } catch {
    return { ...DEFAULT_MARGINS };
  }
}

export function savePageMargins(m: PageMargins): void {
  docStore.setItem(KEY, JSON.stringify(m));
}

// Sets --user-margin-{top,bottom,left,right} (in px) on the document root, where
// they inherit down to .tiptap (see editor.css). Drives both the visual padding
// and the pagination math in pageBreaks.ts.
export function applyMarginVars(m: PageMargins): void {
  const root = document.documentElement.style;
  root.setProperty('--user-margin-top',    `${cmToPx(m.top)}px`);
  root.setProperty('--user-margin-bottom', `${cmToPx(m.bottom)}px`);
  root.setProperty('--user-margin-left',   `${cmToPx(m.left)}px`);
  root.setProperty('--user-margin-right',  `${cmToPx(m.right)}px`);
}
