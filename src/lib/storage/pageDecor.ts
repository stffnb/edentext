// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore, volatile } from './docScope';
import { storePictured, dropPictured } from './imageStore';
import { cmToPx, type PageMargins } from './pageMargins';
import { BORDER_LINES, type BorderLine } from '../editor/extensions/tableCellBorders';

// The page's own decoration: LibreOffice's Format ▸ Page Style ▸ Area and Borders, and
// its Format ▸ Watermark. All three are page-level and all three ride the page layout
// (the watermark rides the master page's header, where both word processors keep it),
// so they share one key. Every field is absent by default — a fresh document decorates
// nothing, and neither importer stamps a decoration on a file that has none.

const KEY = docKey('edentext-page-decor');

// A page border runs around the whole page, one width, colour and line for all four sides
// unless `sides` tells them apart, offset from the text by `paddingCm`.
// `line` absent is solid; widthPt is the total, as for a cell border. It surrounds the
// header and footer band unless `skipHeader`/`skipFooter` (Word's w:bordersDoNotSurround*,
// which ODF has no form for) say not to; both are absent when off.
// `from` 'page' (w:offsetFrom): `paddingCm` runs from the page's edge to the border instead,
// whatever the margins and zones. `pages` (w:display): only the section's first page, or the rest.
// `paddings`: the four distances where they differ, `paddingCm` being the top one.
// `sides`: the four lines where they differ, null for a side without one; widthPt, color and
// line are then the first drawn side's, and a side without a line has no distance of its own.
// `blankHeader`/`blankFooter`: the section has the zone, blank, so the border wraps its band all
// the same (both word processors do); a zone the file does not have leaves none.
export type PageBorder = {
  widthPt: number; color: string; paddingCm: number; line?: BorderLine; skipHeader?: true; skipFooter?: true;
  from?: 'page'; pages?: 'first' | 'rest'; blankHeader?: true; blankFooter?: true;
  paddings?: BorderPaddings; sides?: BorderSides;
};
export type BorderSide = Pick<PageBorder, 'widthPt' | 'color' | 'line'>;
export type BorderSides = [top: BorderSide | null, right: BorderSide | null, bottom: BorderSide | null, left: BorderSide | null];
export type BorderPaddings = [top: number, right: number, bottom: number, left: number];

export const borderPaddings = (b: PageBorder): BorderPaddings => b.paddings ?? [b.paddingCm, b.paddingCm, b.paddingCm, b.paddingCm];
export const borderSides = (b: PageBorder): BorderSides => b.sides ?? [b, b, b, b];

/** A border with another width or colour on the sides it has. */
export const restyleBorder = (b: PageBorder, next: Partial<BorderSide>): PageBorder =>
  ({ ...b, ...next, ...(b.sides ? { sides: b.sides.map((s) => s && { ...s, ...next }) as BorderSides } : {}) });

/** Where a page's header and footer band begin (cm from the page's edge), null without one. */
export type ZoneEdges = { headerCm: number | null; footerCm: number | null };

/** Whether a border shows on its section's first page, or on the ones after it. */
export const borderOn = (border: PageBorder | null, first: boolean): boolean =>
  !!border && (!border.pages || (border.pages === 'first') === first);

/** The width a border is drawn at; a double line needs room for its gap. */
export const borderLinePt = (b: BorderSide): number => (b.line === 'double' ? Math.max(b.widthPt, 2.25) : b.widthPt);

/** How far (px) a border's outer edge stands from each page edge. It rings the text area,
 *  grown by its paddings (fo:padding, w:space), and the header and footer band where `zones`
 *  has one, unless left out; `swap` is a left page of mirrored margins. The other lines end at
 *  the text area or band on a side without one (measured in LibreOffice, from the edge too). */
export function borderRing(border: PageBorder, m: PageMargins, zones: ZoneEdges, swap: boolean) {
  const byEdge = border.from === 'page', gaps = borderPaddings(border).map(cmToPx);
  // The gap is clear space: the line stands outside it (measured in LibreOffice).
  const at = borderSides(border).map((s, i) => (inner: number) =>
    (!s ? inner : byEdge ? gaps[i] : inner - (borderLinePt(s) * 96) / 72 - gaps[i]));
  // A blank zone pushes no text down, so past the margin the border stays around the text.
  const edge = (skip: boolean | undefined, zone: number | null, margin: number, blank: boolean | undefined) =>
    cmToPx((skip && !byEdge) || zone == null ? margin : blank ? Math.min(zone, margin) : zone);
  return {
    top: at[0](edge(border.skipHeader, zones.headerCm, m.top, border.blankHeader)),
    bottom: at[2](edge(border.skipFooter, zones.footerCm, m.bottom, border.blankFooter)),
    left: at[3](cmToPx(swap ? m.right : m.left)),
    right: at[1](cmToPx(swap ? m.left : m.right)),
  };
}

// LibreOffice's watermark dialog, field for field.
export type Watermark = {
  text: string;
  font: string;
  color: string;
  /** Degrees counter-clockwise from the baseline, as LibreOffice's dialog counts. */
  angle: number;
  /** Percent; 0 is opaque. */
  transparency: number;
  /** The size a file gives it, before it is turned; without one it is as wide as the text area. */
  widthPt?: number;
  heightPt?: number;
  /** A DOCX's `v:textpath trim`: Word fills the shape with the letters themselves. Without it,
   *  as in its own watermarks, they stay clear of the shape's edge, as the page draws them. */
  trim?: true;
};

// Word's picture watermark (Design ▸ Watermark ▸ Picture): centred on the text area behind
// the text of every page. `widthPt`/`heightPt` are its size at 100 %; `scale` is a percent of
// that, 0 being Word's Auto (as large as fits the text area). `washout` pales it. `original`
// is the file's own metafile behind a converted `src` (`keptPictureOf`), written back on save.
export type PictureMark = { src: string; widthPt: number; heightPt: number; scale: number; washout: boolean; original?: string };

export type PageDecor = {
  background: string | null;
  border: PageBorder | null;
  watermark: Watermark | null;
  /** Shown instead of a text watermark: a page has one watermark or the other. */
  picture?: PictureMark | null;
  /** The first section's first-page and even-page watermark where not the one above. */
  marks?: Omit<MarkSet, 'default'>;
};

/** One page's watermark, a text or a picture; a page without one is null. */
export type PageMark = { watermark: Watermark; picture?: null } | { watermark?: null; picture: PictureMark };
/** A section's watermarks by the kind of page, as its header parts hold them; a kind left
 *  out shows the default one (storage/pageMarks.ts). */
export type MarkSet = { default: PageMark | null; first?: PageMark | null; even?: PageMark | null };

export const EMPTY_PAGE_DECOR: PageDecor = { background: null, border: null, watermark: null };

// Word's scale choices; 0 is Auto.
export const PICTURE_MARK_SCALES = [0, 500, 200, 150, 100, 50] as const;

/** The size (pt) a picture watermark is drawn at on a text area of `areaW` × `areaH` pt. */
export function pictureMarkSize(p: PictureMark, areaW: number, areaH: number): { w: number; h: number } {
  if (p.scale > 0) return { w: (p.widthPt * p.scale) / 100, h: (p.heightPt * p.scale) / 100 };
  const k = Math.min(areaW / p.widthPt, areaH / p.heightPt);
  return { w: p.widthPt * k, h: p.heightPt * k };
}

/** A picture watermark as its dialog states it, read from the size a file draws it at: Word
 *  keeps that size alone and tells the scale by the picture's own size (`own`, pt). Drawn as
 *  no choice gives it, it counts as 100 %. */
export function pictureMarkScale(drawn: Area, own: Area | null, textAreas: Area[]): Pick<PictureMark, 'widthPt' | 'heightPt' | 'scale'> {
  const near = (a: Area) => Math.abs(a.w - drawn.w) < 0.3 && Math.abs(a.h - drawn.h) < 0.3;
  // A camera's picture may be stored on its side.
  for (const size of own ? [own, { w: own.h, h: own.w }] : []) {
    const { w: widthPt, h: heightPt } = boundedSize(size.w, size.h);
    for (const scale of [100, ...PICTURE_MARK_SCALES]) {
      const p = { src: '', washout: false, widthPt, heightPt, scale };
      if (scale ? near(pictureMarkSize(p, 0, 0)) : textAreas.some((a) => near(pictureMarkSize(p, a.w, a.h)))) return { widthPt, heightPt, scale };
    }
  }
  return { widthPt: drawn.w, heightPt: drawn.h, scale: 100 };
}
type Area = { w: number; h: number };

// Within 5000pt and to 0.1pt, its shape kept: a size read back through ODF's cm comes
// within a hundredth of a point.
function boundedSize(w: number, h: number): Area {
  const k = Math.min(1, 5000 / Math.max(w, h)), side = (v: number) => Math.max(1, Math.round(v * k * 10) / 10);
  return { w: side(w), h: side(h) };
}

// The watermark's aspect ratio, measured off LibreOffice's own shape.
const WATERMARK_RATIO = 4.487;

/** A text watermark's size (pt) before it is turned, on a text area `areaW` pt wide. */
export function watermarkSize(m: Watermark, areaW: number): { w: number; h: number } {
  return m.widthPt && m.heightPt ? { w: m.widthPt, h: m.heightPt } : { w: areaW, h: areaW / WATERMARK_RATIO };
}

/** The size a file gives a text watermark, nothing where it is the one it has by itself. */
export function ownWatermarkSize(widthPt: number, heightPt: number, textWidthsPt: number[]): Pick<Watermark, 'widthPt' | 'heightPt'> {
  if (!(widthPt > 0) || !(heightPt > 0)) return {};
  const auto = Math.abs(widthPt / WATERMARK_RATIO - heightPt) < 0.3 && textWidthsPt.some((w) => Math.abs(w - widthPt) < 0.3);
  return auto ? {} : { widthPt, heightPt };
}

/** Where a text watermark stands on its page (px), as the picture one: centred on the text area. */
export function watermarkBox(m: Watermark, page: { width: number; height: number }, margins: PageMargins, swap: boolean) {
  const left = cmToPx(swap ? margins.right : margins.left), right = cmToPx(swap ? margins.left : margins.right);
  const top = cmToPx(margins.top), aw = page.width - left - right, ah = page.height - top - cmToPx(margins.bottom);
  const pt = watermarkSize(m, aw * 0.75), w = pt.w / 0.75, h = pt.h / 0.75;
  return { left: left + (aw - w) / 2, top: top + (ah - h) / 2, w, h };
}

/** Where a picture watermark stands on its page (px): centred on the text area, as Word sets
 *  it relative to the margins; `swap` is a left page of mirrored margins. */
export function pictureMarkBox(p: PictureMark, page: { width: number; height: number }, m: PageMargins, swap: boolean) {
  const aw = page.width - cmToPx(m.left) - cmToPx(m.right), ah = page.height - cmToPx(m.top) - cmToPx(m.bottom);
  const pt = pictureMarkSize(p, aw * 0.75, ah * 0.75), w = pt.w / 0.75, h = pt.h / 0.75;
  return { left: cmToPx(swap ? m.right : m.left) + (aw - w) / 2, top: cmToPx(m.top) + (ah - h) / 2, w, h };
}

// LibreOffice's own defaults for a freshly switched-on border and watermark.
export const DEFAULT_PAGE_BORDER: PageBorder = { widthPt: 0.5, color: '#000000', paddingCm: 0.05 };
// w:space holds 31pt at most; 24pt is Word's own start for a border measured from the edge.
export const MAX_EDGE_CM = 1.09;
export const DEFAULT_EDGE_CM = 0.85;
export const DEFAULT_WATERMARK: Watermark = {
  text: '', font: 'Liberation Sans', color: '#c0c0c0', angle: 45, transparency: 50,
};

// Clamped and rounded to 2 dp: a border read back out of a file arrives through a
// unit conversion, and 0.2cm must compare equal to the 0.2cm that was written.
const clamp = (v: number, lo: number, hi: number) =>
  Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;

// A colour the exports can write verbatim: ODF and DOCX both take #RRGGBB only.
function hex(value: unknown, fallback: string | null): string | null {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : fallback;
}

const readSide = (s: Partial<BorderSide>): BorderSide => ({
  widthPt: clamp(Number(s.widthPt) || DEFAULT_PAGE_BORDER.widthPt, 0.25, 20),
  color: hex(s.color, DEFAULT_PAGE_BORDER.color)!,
  ...(s.line && s.line !== 'solid' && BORDER_LINES.includes(s.line) ? { line: s.line } : {}),
});

export function readBorder(raw: unknown): PageBorder | null {
  const b = raw as Partial<PageBorder> | null | undefined;
  if (!b || typeof b !== 'object') return null;
  const own = Array.isArray(b.sides) && b.sides.length === 4 ? b.sides.map((s) => (s && typeof s === 'object' ? readSide(s) : null)) : [];
  const at = Math.max(0, own.findIndex(Boolean)), { line, ...look } = own[at] ?? readSide(b);
  const gaps = (Array.isArray(b.paddings) && b.paddings.length === 4 ? b.paddings : []).map((v) => clamp(Number(v) || 0, 0, 5))
    .map((v, i, all) => (own[at] && !own[i] ? all[at] : v));
  const differ = own[at] && own.some((s) => JSON.stringify(s) !== JSON.stringify(own[at]));
  return {
    ...look,
    paddingCm: gaps[0] ?? clamp(Number(b.paddingCm) || 0, 0, 5),
    ...(line ? { line } : {}),
    ...(b.skipHeader === true ? { skipHeader: true as const } : {}),
    ...(b.skipFooter === true ? { skipFooter: true as const } : {}),
    ...(b.from === 'page' ? { from: b.from } : {}),
    ...(b.pages === 'first' || b.pages === 'rest' ? { pages: b.pages } : {}),
    ...(gaps.some((v) => v !== gaps[0]) ? { paddings: gaps as BorderPaddings } : {}),
    ...(differ ? { sides: own as BorderSides } : {}),
    ...(b.blankHeader === true ? { blankHeader: true as const } : {}),
    ...(b.blankFooter === true ? { blankFooter: true as const } : {}),
  };
}

function readWatermark(raw: unknown): Watermark | null {
  const w = raw as Partial<Watermark> | null | undefined;
  if (!w || typeof w !== 'object' || typeof w.text !== 'string' || !w.text) return null;
  return {
    text: w.text,
    font: typeof w.font === 'string' && w.font ? w.font : DEFAULT_WATERMARK.font,
    color: hex(w.color, DEFAULT_WATERMARK.color)!,
    angle: clamp(Number(w.angle) || 0, -180, 180),
    transparency: clamp(Number(w.transparency) || 0, 0, 100),
    ...(Number(w.widthPt) > 0 && Number(w.heightPt) > 0 ? { widthPt: clamp(Number(w.widthPt), 1, 5000), heightPt: clamp(Number(w.heightPt), 1, 5000) } : {}),
    ...(w.trim === true ? { trim: true as const } : {}),
  };
}

function readPicture(raw: unknown): PictureMark | null {
  const p = raw as Partial<PictureMark> | null | undefined;
  if (!p || typeof p !== 'object' || typeof p.src !== 'string' || !/^(data:image\/|idb:)/.test(p.src)) return null;
  const w = Number(p.widthPt), h = Number(p.heightPt);
  if (!(w > 0) || !(h > 0)) return null;
  const size = boundedSize(w, h);
  return {
    src: p.src, widthPt: size.w, heightPt: size.h,
    scale: Math.round(clamp(Number(p.scale) || 0, 0, 500)), washout: p.washout === true,
    ...(typeof p.original === 'string' && /^(?:data:[^;,]+;base64,|idb:)/.test(p.original) ? { original: p.original } : {}),
  };
}

/** A page's watermark, checked; the picture wins, as it is the one set last in either dialog. */
export function readMark(raw: unknown): PageMark | null {
  const d = raw as Partial<PageDecor> | null | undefined;
  const picture = readPicture(d?.picture);
  if (picture) return { picture };
  const watermark = readWatermark(d?.watermark);
  return watermark && { watermark };
}

/** The first-page and even-page watermarks of a set that differ from `running`. */
export function readMarkVariants(raw: unknown, running: PageMark | null): Omit<MarkSet, 'default'> {
  const m = raw as Partial<MarkSet> | null | undefined, out: Omit<MarkSet, 'default'> = {};
  for (const k of ['first', 'even'] as const) {
    if (m?.[k] === undefined) continue;
    const own = readMark(m[k]);
    if (JSON.stringify(own) !== JSON.stringify(running)) out[k] = own;
  }
  return out;
}

export function normalizePageDecor(raw: unknown): PageDecor {
  const d = raw as Partial<PageDecor> | null | undefined;
  if (!d || typeof d !== 'object') return EMPTY_PAGE_DECOR;
  const mark = readMark(d), marks = readMarkVariants(d.marks, mark);
  return {
    background: hex(d.background, null),
    border: readBorder(d.border),
    watermark: mark?.watermark ?? null,
    ...(mark?.picture ? { picture: mark.picture } : {}),
    ...(Object.keys(marks).length ? { marks } : {}),
  };
}

export function isEmptyPageDecor(d: PageDecor): boolean {
  return !d.background && !d.border && !d.watermark && !d.picture && !d.marks?.first && !d.marks?.even;
}

export function loadPageDecor(): PageDecor {
  try {
    const raw = docStore.getItem(KEY);
    return raw ? normalizePageDecor(JSON.parse(raw)) : EMPTY_PAGE_DECOR;
  } catch {
    return EMPTY_PAGE_DECOR;
  }
}

export function savePageDecor(decor: PageDecor): void {
  if (isEmptyPageDecor(decor)) { dropPictured(KEY); docStore.removeItem(KEY); }
  // A picture watermark goes to the image store as the body's pictures do (imageStore.ts).
  else storePictured(KEY, decor, (json) => docStore.setItem(KEY, JSON.stringify(json)), volatile);
}
