// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The alignment a file places a floating frame by ("right of the page", "bottom of the
// margin"), kept beside the offsets it came to so a save writes the same words. Each axis
// notes the place it was read with: moved since then, the frame has only its offsets.
export type AlignWord = [from: string, align: string];
type Kept = { from: string; align: string; at: string; size?: number };
type KeptX = { from: string; cm: number; at: string };
type FrameAlign = Partial<Record<'h' | 'v', Kept>> & { x?: KeptX };
type Attrs = Record<string, unknown> | null | undefined;
type Axis = 'h' | 'v';

const FROM: Record<Axis, RegExp> = {
  h: /^(page|margin|column|character|(left|right|inside|outside)Margin)$/,
  v: /^(page|margin|paragraph|line|(top|bottom|inside|outside)Margin)$/,
};
const ALIGN: Record<Axis, RegExp> = { h: /^(left|center|right|inside|outside)$/, v: /^(top|center|bottom|inside|outside)$/ };
const PLACE: Record<Axis, [string[], offset: string, size: string]> = {
  h: [['wrap', 'wrapOffset', 'wrapAlign', 'wrapFromCarrier', 'anchorPage'], 'wrapOffset', 'width'],
  v: [['wrapOffsetY', 'wrapFromPage', 'wrapFromBody', 'wrapFromCarrier', 'anchorPage'], 'wrapOffsetY', 'height'],
};

// An offset stands for the alignment only at the size it was worked out for.
function placeKey(axis: Axis, a: NonNullable<Attrs>): string {
  const [names, offset, size] = PLACE[axis];
  return [...names, ...(typeof a[offset] === 'number' ? [size] : [])].map((n) => (a[n] == null || a[n] === false ? '' : String(a[n]))).join('|');
}

/** Notes the file's words on a frame whose place is read, but for what the place says itself:
 *  in the text's width its wrap or alignment, `plain` where it has neither. `textWidth` is
 *  what a save counts that from. */
export function keepAlign(attrs: Record<string, unknown>, words: { h?: AlignWord | null; v?: AlignWord | null }, plain = 'left', textWidth = 'margin'): void {
  const out: Partial<Record<Axis, Kept>> = {};
  const said = typeof attrs.wrapOffset === 'number' ? null : /^(left|right)$/.test(String(attrs.wrap)) ? attrs.wrap : attrs.wrapAlign ?? plain;
  for (const axis of ['h', 'v'] as const) {
    const w = words[axis];
    if (axis === 'h' && w?.[0] === textWidth && w[1] === said) continue;
    if (w && FROM[axis].test(w[0]) && ALIGN[axis].test(w[1])) out[axis] = { from: w[0], align: w[1], at: placeKey(axis, attrs) };
  }
  if (out.h || out.v) attrs.frameAlign = { ...asFrameAlign(attrs.frameAlign), ...out };
}

/** The kept words of an axis, unless the frame was placed anew since. */
export function alignOf(axis: Axis, attrs: Attrs): AlignWord | null {
  const kept = asFrameAlign(attrs?.frameAlign)?.[axis];
  return kept && kept.at === placeKey(axis, attrs!) ? [kept.from, kept.align] : null;
}

/** Of what a page or its text area leaves over, the share standing above a frame that has no
 *  offset of its own, only the word: a floating table, whose height the text decides. */
export function shareAbove(attrs: Attrs): number | null {
  if (typeof attrs?.wrapOffsetY === 'number' || (attrs?.wrapFromPage !== true && attrs?.wrapFromBody !== true)) return null;
  const word = alignOf('v', attrs)?.[1];
  return word === 'center' ? 0.5 : word === 'bottom' || word === 'outside' ? 1 : null;
}

/** How far (px) a box drawn `shown` px high stands above its offset: that was worked out for
 *  its file's height, and one aligned at the bottom grows upwards, a centred one both ways. */
export function liftPx(attrs: Attrs, shown: number): number {
  const word = typeof attrs?.wrapOffsetY === 'number' ? alignOf('v', attrs)?.[1] : null;
  const share = word === 'center' ? 0.5 : word === 'bottom' || word === 'outside' ? 1 : 0;
  const by = shown - (asFrameAlign(attrs?.frameAlign)?.v?.size ?? (Number(attrs!.height) || shown));
  return share && Math.abs(by) >= 1 ? by * share : 0;
}

export const shareOf = (align: string): number => (align === 'center' ? 0.5 : /^(right|bottom|outside)$/.test(align) ? 1 : 0);

/** `next`, set on a frame of `was`, with what keeps it aligned at another size: its offset, less the share
 *  of the growth that stands above or left of it. An offset in `next` places it anew. */
export function keepAligned(was: NonNullable<Attrs>, next: Record<string, unknown>): Record<string, unknown> {
  let out = next;
  for (const axis of ['h', 'v'] as const) {
    const [names, offset, size] = PLACE[axis], word = alignOf(axis, was), kept = asFrameAlign(was.frameAlign)?.[axis];
    if (!word || !kept || typeof was[offset] !== 'number' || !(size in next) || names.some((n) => n in next && next[n] !== was[n])) continue;
    const share = shareOf(word[1]);
    const old = kept.size ?? Number(was[size]), high = Number(next[size]) || old, note: Kept = { from: kept.from, align: kept.align, at: '' };
    out = { ...out, [offset]: high === old ? was[offset] : Math.round(((was[offset] as number) - (share * (high - old) * 2.54) / 96) * 1000) / 1000 };
    if (!next[size]) note.size = old;
    out.frameAlign = { ...asFrameAlign(out.frameAlign ?? was.frameAlign), [axis]: { ...note, at: placeKey(axis, { ...was, ...out }) } };
  }
  return out;
}

// One axis of a page in cm: where its text starts and ends, and its length.
export type Span = { start: number; end: number; total: number };

// Where the band an alignment word counts from starts and ends; null for one the page does not set.
const bandOf = (from: string, s: Span): [number, number] | null => (from === 'page' ? [0, s.total] : /^(margin|column)$/.test(from) ? [s.start, s.end]
  : /^(top|left|inside)Margin$/.test(from) ? [0, s.start] : /^(bottom|right|outside)Margin$/.test(from) ? [s.end, s.total] : null);

/** What keeps an aligned frame so as its page's axis goes from `was` to `is`, its offset counted from the
 *  sheet (`page`) or from the text; null for one not aligned to either. */
export function realigned(axis: Axis, attrs: NonNullable<Attrs>, was: Span, is: Span, page: boolean): Record<string, unknown> | null {
  const word = alignOf(axis, attrs), offset = PLACE[axis][1], off = attrs[offset], a = word && bandOf(word[0], was), b = word && bandOf(word[0], is);
  if (!a || !b || typeof off !== 'number') return null;
  const share = shareOf(word![1]), at = ([from, to]: [number, number], s: Span) => from + share * (to - from) - (page ? 0 : s.start);
  const next = { ...attrs, [offset]: Math.round((off + at(b, is) - at(a, was)) * 1000) / 1000 }, kept = asFrameAlign(attrs.frameAlign)!;
  return { [offset]: next[offset], frameAlign: { ...kept, [axis]: { ...kept[axis], at: placeKey(axis, next) } } };
}

/** For a frame aligned in the text area: the share of it above the frame, and the px its offset, worked
 *  out from the page margins alone, takes off that; a header or footer may leave the page less. */
export function bodyAlign(attrs: Attrs): [share: number, px: number] | null {
  if (attrs?.wrapFromBody !== true || typeof attrs.wrapOffsetY !== 'number') return null;
  const word = alignOf('v', attrs), share = word?.[1] === 'center' ? 0.5 : word?.[1] === 'bottom' ? 1 : 0;
  const high = asFrameAlign(attrs.frameAlign)?.v?.size ?? Number(attrs.height);
  return share && word![0] === 'margin' && high > 0 ? [share, -share * high - (attrs.wrapOffsetY * 96) / 2.54] : null;
}

/** The height the file gives a box its text decides: dropped, it stays noted for its alignment. */
export function dropHeight(attrs: Record<string, unknown>, size = attrs.height): void {
  const v = alignOf('v', attrs) && asFrameAlign(attrs.frameAlign)!.v;
  delete attrs.height;
  if (v && typeof size === 'number') attrs.frameAlign = { ...asFrameAlign(attrs.frameAlign), v: { ...v, at: placeKey('v', attrs), size } };
}

// What places a floating frame, handed on by a picture to the box that frames it with its caption.
const BOX_KEYS = ['wrap', 'wrapOffset', 'wrapOffsetY', 'wrapSide', 'wrapDist', 'wrapAlign', 'inFront', 'zIndex', 'wrapFromPage', 'wrapFromBody', 'wrapFromCarrier', 'anchorPage', 'frameAlign'];

/** The place and width of a picture for the box around it, `height` high (null: its text decides), aligned
 *  as the picture was; and what that leaves the picture, each at its default in `specs`. */
export function framedPlace(pic: NonNullable<Attrs>, height: number | null, specs: Record<string, { default?: unknown }>): { box: Record<string, unknown>; inner: Record<string, unknown> } {
  // A picture without a place across its band is centred there, a box stands at the band's start.
  if (pic.wrap === 'topBottom' && typeof pic.wrapOffset !== 'number' && !pic.wrapAlign) {
    const centred: Record<string, unknown> = { ...pic, wrapAlign: 'center' }, kept = asFrameAlign(pic.frameAlign);
    if (alignOf('h', pic)) centred.frameAlign = { ...kept, h: { ...kept!.h, at: placeKey('h', centred) } };
    pic = centred;
  }
  const box: Record<string, unknown> = Object.fromEntries([...BOX_KEYS, 'width', 'height'].map((k) => [k, pic[k]]));
  if (height === null) dropHeight(box); else Object.assign(box, keepAligned(pic, { height }));
  return { box: { ...box, height }, inner: { ...pic, ...Object.fromEntries(BOX_KEYS.map((k) => [k, specs[k]?.default ?? null])), wrap: 'inline' } };
}

const PAGE_LEFT = /^(page|leftMargin)$/;
const X_FROM = /^(page|leftMargin|margin|column)$/;
const xKey = (a: NonNullable<Attrs>): string => ['wrapOffset', 'wrapFromCarrier', 'anchorPage'].map((n) => a[n] || (a[n] === 0 ? 0 : '')).join('|');

/** Notes an x the file counts from the sheet's left edge, where wrapOffset counts from the
 *  text's: the two differ by another width where margins mirror or sections share a zone. */
export function keepPageX(attrs: Record<string, unknown>, from: string, cm: number): void {
  if (typeof attrs.wrapOffset === 'number' && !attrs.wrapAlign && PAGE_LEFT.test(from)) attrs.frameAlign = { ...asFrameAlign(attrs.frameAlign), x: { from, cm, at: xKey(attrs) } };
}

/** Notes what an x read in a section of several columns counts from, where that is not what a
 *  plain wrapOffset does: from its column for a wrapped frame, from the text area for one the
 *  text runs through. */
export function keepColumnX(attrs: Record<string, unknown>, column: boolean): void {
  if (typeof attrs.wrapOffset !== 'number' || attrs.wrapFromCarrier || column === (attrs.wrap !== 'through')) return;
  const kept = asFrameAlign(attrs.frameAlign);
  if (!kept?.x) attrs.frameAlign = { ...kept, x: { from: column ? 'column' : 'margin', cm: attrs.wrapOffset, at: xKey(attrs) } };
}

/** What the frame's x counts from by its file: the column its anchor stands in, or the text
 *  area whatever its columns; `share` where a word sets it across that. Null without a note. */
export function xNote(attrs: Attrs): { column: boolean; share: number | null } | null {
  if (!attrs || !attrs.wrap || attrs.wrap === 'inline' || typeof attrs.anchorPage === 'number' || attrs.wrapFromCarrier === true) return null;
  const word = alignOf('h', attrs), x = asFrameAlign(attrs.frameAlign)?.x;
  if (word && word[0] !== 'character') {
    const share = /^(margin|column)$/.test(word[0]) ? (word[1] === 'center' ? 0.5 : /^(right|outside)$/.test(word[1]) ? 1 : 0) : null;
    return { column: word[0] === 'column', share };
  }
  return x && !attrs.wrapAlign && x.at === xKey(attrs) ? { column: x.from === 'column', share: null } : null;
}

/** Whether the frame's x counts from its column rather than from the text area. */
export const xInColumn = (attrs: Attrs): boolean => xNote(attrs)?.column ?? (attrs?.wrap !== 'through'
  || (typeof attrs.wrapOffset !== 'number' && !attrs.wrapAlign && attrs.wrapFromPage !== true && attrs.wrapFromBody !== true));

/** The kept x and what it counts from, unless the frame was moved since or no section has
 *  the left margin (`lefts`, cm) it was read with. */
export function pageXOf(attrs: Attrs, lefts: readonly number[]): { from: string; cm: number } | null {
  const x = asFrameAlign(attrs?.frameAlign)?.x;
  if (!x || !PAGE_LEFT.test(x.from) || attrs!.wrapAlign || x.at !== xKey(attrs!)) return null;
  const left = x.cm - (attrs!.wrapOffset as number);
  return lefts.some((l) => Math.abs(l - left) < 0.02) ? { from: x.from, cm: x.cm } : null;
}

/** Whether the frame stands where its file set it on the sheet, whatever the page's margins. */
export const fromSheet = (attrs: Attrs): boolean =>
  !!attrs && attrs.wrap !== 'inline' && (alignOf('h', attrs)?.[0] === 'page' || (PAGE_LEFT.test(asFrameAlign(attrs.frameAlign)?.x?.from ?? '') && asFrameAlign(attrs.frameAlign)!.x!.at === xKey(attrs)));

const ODF_REL: Record<Axis, Record<string, string>> = {
  h: { page: 'page', margin: 'page-content', column: 'paragraph', leftMargin: 'page-start-margin', rightMargin: 'page-end-margin' },
  v: { page: 'page', margin: 'page-content' },
};
/** The kept words as ODF's position and relation; null where ODF has none for them. */
export function odfAlign(axis: Axis, attrs: Attrs): string | null {
  const word = alignOf(axis, attrs), rel = word && ODF_REL[axis][word[0]];
  const pos = word && (axis === 'h' ? { left: 'left', center: 'center', right: 'right' } as Record<string, string>
    : { top: 'top', center: 'middle', bottom: 'bottom', outside: 'bottom' } as Record<string, string>)[word[1]];
  const name = axis === 'h' ? 'horizontal' : 'vertical';
  return rel && pos ? ` style:${name}-pos="${pos}" style:${name}-rel="${rel}"` : null;
}
/** The words an ODF frame is placed by, as DOCX names them. */
export function odfWord(axis: Axis, pos: string | undefined, rel: string | undefined): AlignWord | null {
  const from = Object.entries(ODF_REL[axis]).find(([, r]) => r === rel)?.[0];
  const align = pos === 'middle' ? 'center' : pos;
  return from && align && ALIGN[axis].test(align) ? [from, align] : null;
}

export function asFrameAlign(v: unknown): FrameAlign | null {
  if (!v || typeof v !== 'object') return null;
  const out: FrameAlign = {};
  const x = (v as FrameAlign).x;
  if (typeof x?.cm === 'number' && Number.isFinite(x.cm) && X_FROM.test(String(x.from)) && typeof x.at === 'string') out.x = { from: x.from, cm: x.cm, at: x.at };
  for (const axis of ['h', 'v'] as const) {
    const k = (v as Record<string, Partial<Kept> | undefined>)[axis];
    if (typeof k?.from === 'string' && typeof k.align === 'string' && typeof k.at === 'string'
      && FROM[axis].test(k.from) && ALIGN[axis].test(k.align)) out[axis] = { from: k.from, align: k.align, at: k.at, ...(typeof k.size === 'number' && k.size >= 0 ? { size: k.size } : {}) };
  }
  return out.h || out.v || out.x ? out : null;
}

/** The node attribute both frame nodes carry it in. */
export const frameAlignAttr = {
  default: null,
  parseHTML: (el: HTMLElement) => { try { return asFrameAlign(JSON.parse(el.getAttribute('data-frame-align') ?? 'null')); } catch { return null; } },
  renderHTML: (attrs: Record<string, unknown>) => (asFrameAlign(attrs.frameAlign) ? { 'data-frame-align': JSON.stringify(attrs.frameAlign) } : {}),
};

/** The side frames and bands leading a block in the order that lets CSS set each at its offset: by kind
 *  top to bottom, and a side frame behind the bands that would push it or that it would push.
 *  One with an x of its own overlaps the band before it (shiftToOffset), another only where it ends below that band (sinkRest). */
export function leadOrder<T extends { attrs?: Attrs }>(frames: readonly T[]): T[] {
  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  const y = (f: T) => Math.max(0, num(f.attrs?.wrapOffsetY) ?? 0), band = (f: T) => f.attrs?.wrap === 'topBottom';
  const bands = frames.filter(band).sort((a, b) => y(a) - y(b));
  // The editor's own frame without an offset keeps the band it stands under.
  const after = (f: T) => num(f.attrs?.wrapOffsetY) == null ? Math.max(0, ...frames.slice(0, frames.indexOf(f)).filter(band).map((b) => bands.indexOf(b) + 1))
    : bands.filter((b) => y(f) + (num(f.attrs?.wrapOffset) != null ? ((num(f.attrs?.height) ?? 0) * 2.54) / 96 : 0) > y(b)).length;
  const sides = frames.filter((f) => !band(f)).map((f) => ({ f, at: after(f) })).sort((a, b) => a.at - b.at || y(a.f) - y(b.f));
  return [null, ...bands].flatMap((b, i) => [...(b ? [b] : []), ...sides.filter((s) => s.at === i).map((s) => s.f)]);
}
