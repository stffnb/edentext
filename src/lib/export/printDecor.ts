// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The page decoration of the vector PDF. The engine cuts what the page's content draws in a
// page margin, but not a margin box: the top left corner one holds a picture of the whole
// page, behind the text and also with background printing off.

import { borderLinePt, borderOn, borderRing, type PageBorder, type ZoneEdges } from '../storage/pageDecor';
import { cmToPx, type PageMargins } from '../storage/pageMargins';

export type PageLook = { size: { w: number; h: number }; margins: PageMargins; zones: ZoneEdges; border: PageBorder | null };

function borderSvg(b: PageBorder, look: PageLook): string {
  const ring = borderRing(b, look.margins, look.zones, false), width = (borderLinePt(b) * 96) / 72;
  const w = cmToPx(look.size.w), h = cmToPx(look.size.h);
  // A stroke of `line` whose outer edge stands `inside` the border's.
  const rect = (inside: number, line: number, more = '') => {
    const d = inside + line / 2;
    return `<rect x="${ring.left + d}" y="${ring.top + d}" width="${Math.max(0, w - ring.left - ring.right - 2 * d)}" height="${Math.max(0, h - ring.top - ring.bottom - 2 * d)}" stroke-width="${line}"${more}/>`;
  };
  const lines = b.line === 'double' ? rect(0, width / 3) + rect((width * 2) / 3, width / 3)
    : rect(0, width, b.line === 'dotted' ? ` stroke-dasharray="0 ${width * 2}" stroke-linecap="round"`
      : b.line === 'dashed' ? ` stroke-dasharray="${width * 3} ${width * 2}"` : '');
  return `<g fill="none" stroke="${b.color}">${lines}</g>`;
}

/** The corner box drawing a page's decoration; it clears an inherited one where there is none. */
export function decorBox(look: PageLook, first: boolean): string {
  const art = borderOn(look.border, first) ? borderSvg(look.border!, look) : '';
  if (!art) return '@top-left-corner { content: none; }';
  const w = cmToPx(look.size.w), h = cmToPx(look.size.h);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${art}</svg>`;
  return `@top-left-corner { content: url("data:image/svg+xml,${encodeURIComponent(svg)}"); vertical-align: top; text-align: left; }`;
}

/** The sheet lets the corner boxes' pictures show through. */
export const DECOR_CSS = `
html, body, .paper { background: none !important; }
`;
