// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The page decoration of the vector PDF. The engine cuts what the page's content draws in a
// page margin, but not a margin box: the top left corner one holds a picture of the whole
// page, behind the text and also with background printing off.

import { borderLinePt, borderOn, borderRing, pictureMarkBox, watermarkSize, type PageBorder, type PictureMark, type Watermark, type ZoneEdges } from '../storage/pageDecor';
import type { HfDistances } from '../storage/headerFooter';
import { IDB_SRC, shownSrc } from '../storage/imageStore';
import { cmToPx, type PageMargins } from '../storage/pageMargins';
import { esc } from './reviewPrint';

export type PageLook = { size: { w: number; h: number }; margins: PageMargins; zones: ZoneEdges; border: PageBorder | null; background: string | null; watermark: Watermark | null; picture: PictureMark | null };

const attr = (v: string) => esc(v).replace(/"/g, '&quot;');

function borderSvg(b: PageBorder, look: PageLook, swap: boolean): string {
  const ring = borderRing(b, look.margins, look.zones, swap), width = (borderLinePt(b) * 96) / 72;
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

// As PageDecorLayer draws them, below the border and the text.
function markSvg(look: PageLook, swap: boolean): string {
  const page = { width: cmToPx(look.size.w), height: cmToPx(look.size.h) };
  const src = look.picture ? shownSrc(look.picture.src) : '';
  if (look.picture && src && !src.startsWith(IDB_SRC)) {
    const p = pictureMarkBox(look.picture, page, look.margins, swap);
    return `<image x="${p.left}" y="${p.top}" width="${p.w}" height="${p.h}" preserveAspectRatio="none" href="${attr(src)}"${look.picture.washout ? ' style="filter: contrast(0.3) brightness(1.55)"' : ''}/>`;
  }
  const m = look.watermark;
  if (!m) return '';
  const { w, h } = watermarkSize(page, look.margins), x = page.width / 2, y = page.height / 2;
  return `<text x="${x - w / 2}" y="${y}" transform="rotate(${-m.angle} ${x} ${y})" dominant-baseline="central" textLength="${w}" lengthAdjust="spacingAndGlyphs"`
    + ` font-family="${attr(m.font)}, sans-serif" font-size="${h}" font-weight="700" fill="${m.color}" opacity="${1 - m.transparency / 100}">${esc(m.text)}</text>`;
}

/** The corner box drawing a page's decoration (`swap`: a left page of mirrored margins); it
 *  clears an inherited one where there is none. `zones` is the drawn header and footer. */
export function decorBox(look: PageLook, first: boolean, swap = false, zones = ''): string {
  const sheet = look.background ? `<rect width="100%" height="100%" fill="${attr(look.background)}"/>` : '';
  const art = sheet + markSvg(look, swap) + (borderOn(look.border, first) ? borderSvg(look.border!, look, swap) : '') + zones;
  if (!art) return '@top-left-corner { content: none; }';
  const w = cmToPx(look.size.w), h = cmToPx(look.size.h);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${art}</svg>`;
  return `@top-left-corner { content: url("data:image/svg+xml,${encodeURIComponent(svg)}"); vertical-align: top; text-align: left; }`;
}

/** The header and footer at their own distance from the page's edge, where a border rings them:
 *  the engine's middle of the margin would put its line through their text. */
export function zonePlace(d: HfDistances): string {
  return (['left', 'center', 'right'] as const).map((side) =>
    `@top-${side} { vertical-align: top; padding-top: ${d.header}cm; } @bottom-${side} { vertical-align: bottom; padding-bottom: ${d.footer}cm; }`).join(' ');
}

/** The sheet lets the corner boxes' pictures show through. */
export const DECOR_CSS = `
html, body, .paper { background: none !important; }
`;
