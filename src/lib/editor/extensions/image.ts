// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { drawnZoom } from '../../utils/zoom';
import { boundedLength } from '../../import/importLimits';
import { pageRoomExtra } from './webColumn';
import { refusesEdit } from '../../collab/reading.svelte';
import { t } from '../../i18n/i18n.svelte';
import { featureOn } from '../../features';
import { formatLength } from '../../i18n/lengthUnit.svelte';
import { Node, mergeAttributes } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { DOMSerializer, type DOMOutputSpec, type Mark, type Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { AddMarkStep, RemoveMarkStep, ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { dropCursor } from '@tiptap/pm/dropcursor';
import { closeGroup } from '../undo';
import { IDB_SRC, awaitImage, mapSrcs, shownSrc } from '../../storage/imageStore';
import { cmToPx } from '../../storage/pageMargins';
import { changedRanges, type Range } from '../changedRanges';
import { RECORDING } from './trackChanges';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { bandInColumn, drawnColumn, setDown, readVerticalMargins, placeFrameSoon, placeInColumn, freeDragX, sinkFromPage, shownFromPage, sinkSideFloat, shiftToOffset, liftBand, bandRise } from './pageBreaks';
import { coordsAt } from './overlay';
import { arrangeMoves, frameSelectionPlugin, selectedFrames, shiftPickFrame, FrameSelection, deferToGroup, isGroupEvent, type Box, type FrameAlign, type FrameSpread } from '../frameSelection';
import { withTableDropBar } from './tableMove';
import { asChartData } from '../../utils/chartData';
import { asEmbeddedObject } from '../../utils/embeddedObject';
import { isPlaceholderImage, keptPictureFor } from '../../import/imageFormats';
import { linkedPicture } from '../../utils/linkedPicture';
import { openChartDialog } from '../chart';
import { movedFrameRaw } from '../../utils/docxTableRaw';
import { frameAlignAttr, fromSheet, shareAbove, xNote } from '../../utils/frameAlign';
import { asDocxDrawing, drawnLook } from '../../utils/docxDrawing';
import { dressPicture } from '../../utils/pictureOutline';
import { asLevel, asPictureBorder, asPictureOpacity, asPictureShadow, borderPx, duotoneCss, duotoneDefs, pictureFilter, pictureLookStyle, pictureOpacityCss, pictureShadowCss } from '../../utils/pictureLook';

// Inline, as-character image, or a floating text-wrapped frame (wrap = flow mode);
// width/height are doc px @96dpi, rotation CW degrees. Export → cm + ODF
// draw:transform/style:wrap. A floating image floats at its anchor; drag re-anchors it.

// 'inline' = as-character; 'left'/'right' = square wrap (text on the open side);
// 'topBottom' = no side wrap (text only above/below); 'through' = the text runs over
// or under it (`inFront` picks which), so the frame reserves nothing at all.
export type WrapMode = 'inline' | 'left' | 'right' | 'topBottom' | 'through';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    image: {
      setImage: (attrs: { src: string; alt?: string; width?: number | null; height?: number | null; rotation?: number; wrap?: WrapMode }) => ReturnType;
      setImageWrap: (wrap: WrapMode, inFront?: boolean) => ReturnType;
      setImageAttrs: (attrs: Record<string, unknown>) => ReturnType;
      restackFrame: (to: 'forward' | 'backward' | 'front' | 'back') => ReturnType;
      arrangeFrames: (how: FrameAlign | FrameSpread) => ReturnType;
      toggleCropMode: () => ReturnType;
    };
  }
}

export const MIN_SIZE_PX = 24;

// Corners keep aspect; edges (n/s/e/w) change one dimension only.
// Shared with textBox.ts, whose node view uses the same handle set.
export const HANDLES: { k: string; x: -1 | 0 | 1; y: -1 | 0 | 1; aspect: boolean }[] = [
  { k: 'nw', x: -1, y: -1, aspect: true },
  { k: 'n', x: 0, y: -1, aspect: false },
  { k: 'ne', x: 1, y: -1, aspect: true },
  { k: 'e', x: 1, y: 0, aspect: false },
  { k: 'se', x: 1, y: 1, aspect: true },
  { k: 's', x: 0, y: 1, aspect: false },
  { k: 'sw', x: -1, y: 1, aspect: true },
  { k: 'w', x: -1, y: 0, aspect: false },
];

export function parsePx(value: string | null): number | null {
  if (!value) return null;
  const n = parseFloat(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** A width or height within what a file can hold. */
export function parseSidePx(value: string | null): number | null {
  const n = parsePx(value);
  return n === null ? null : Math.round(boundedLength(n, 96 / 2.54));
}

export function parseCm(value: string | null): number | null {
  if (!value) return null;
  const n = parseFloat(value);
  return Number.isFinite(n) ? boundedLength(n, 1) : null;
}

// The share of each side a file cuts off the picture (Word's a:srcRect, ODF's fo:clip):
// the frame shows the rest, scaled to fill it.
export type Crop = { l: number; t: number; r: number; b: number };
export function cropOf(v: unknown): Crop | null {
  const c = v as Crop | null;
  if (!c || typeof c !== 'object') return null;
  const ok = [c.l, c.t, c.r, c.b].every((n) => typeof n === 'number' && n >= 0);
  return ok && c.l + c.r < 0.99 && c.t + c.b < 0.99 && (c.l || c.t || c.r || c.b) ? c : null;
}
const jsonAttr = (el: unknown, name: string): unknown => {
  try { return JSON.parse((el as HTMLElement).getAttribute(name) ?? 'null'); } catch { return null; }
};
const parseCrop = (v: string | null): Crop | null => {
  const [l, t, r, b] = (v ?? '').split(',').map(Number);
  return cropOf({ l, t, r, b });
};

// How the picture's colours are drawn: ODF's draw:color-mode, which is also LibreOffice's
// reading of Word's grayscale, black-and-white and washout effects. null = as stored.
export type ColorMode = 'greyscale' | 'mono' | 'watermark';
export const colorModeOf = (v: unknown): ColorMode | null =>
  v === 'greyscale' || v === 'mono' || v === 'watermark' ? v : null;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// The page text width, live from the vars the editor maintains (margins/orientation).
const COLUMN_WIDTH_CSS =
  'calc(var(--user-page-width) - var(--user-margin-left) - var(--user-margin-right))';

/** How far a frame reaches from the text's edge, unitless: a phone's web view scales one wider than its text (editor.css). */
export const frameReach = (width: number, offset: unknown): string =>
  String(Math.round(width + Math.max(0, typeof offset === 'number' ? cmToPx(offset) : 0)));

// An as-character image the file sizes to the column can land under a pixel over it once
// its cm/EMU width is in px: trim the width so the line holds it, keep the height. A truly
// wider one keeps its size and overhangs the margin, as LibreOffice draws it.
export function fitInlineImage(attrs: Record<string, unknown>, maxWidthPx: number): void {
  const w = attrs.width;
  if (typeof w !== 'number' || w <= maxWidthPx || w - maxWidthPx > 1) return;
  attrs.width = framePx(maxWidthPx);
}

// A frame size in doc px, from the cm or EMU the file states. Kept fractional — rounding
// a page-wide picture to whole pixels loses 0.3mm of height — but our own export
// quantizes to 0.001cm (0.04px), so a size that close to a whole pixel *is* one.
export function framePx(px: number): number {
  const whole = Math.round(px);
  return Math.abs(px - whole) < 0.05 ? whole : Math.round(px * 100) / 100;
}

// The gap a floating frame keeps to the text, in cm per side (Word's distT/B/L/R, ODF's
// fo:margin-*). A bare number, as older documents store it, is the gap beside the frame.
export type WrapGap = { top: number; right: number; bottom: number; left: number };
export function wrapGap(v: unknown): WrapGap {
  if (typeof v === 'number') return { top: 0, right: Math.max(0, v), bottom: 0, left: Math.max(0, v) };
  const g = (v && typeof v === 'object' ? v : {}) as Partial<WrapGap>;
  const n = (x: unknown) => (typeof x === 'number' && x > 0 ? Math.round(x * 1000) / 1000 : 0);
  return { top: n(g.top), right: n(g.right), bottom: n(g.bottom), left: n(g.left) };
}
/** The attr value for a gap: null where no side has one. */
export function wrapGapAttr(g: WrapGap): WrapGap | null {
  return g.top || g.right || g.bottom || g.left ? g : null;
}
// The sides a file's text takes beside a left or right frame where it names no single one:
// both, the wider, or LibreOffice's optimal. The page draws one side (a float), `wrap`.
export type WrapSide = 'both' | 'largest' | 'dynamic';
export const asWrapSide = (v: unknown): WrapSide | null => (v === 'both' || v === 'largest' || v === 'dynamic' ? v : null);
/** What a file writes for such a frame: the gap the page draws on the text's side, on both. */
export function sideGap(g: WrapGap | null, side: WrapSide | null): WrapGap | null {
  return g && side ? { ...g, left: Math.max(g.left, g.right), right: Math.max(g.left, g.right) } : g;
}
// A new frame's gap once it wraps: Word's 0.32cm beside a picture (LibreOffice's Graphics
// style has none, so the text touches it), and LibreOffice's Frame style 0.2cm all round.
export const PICTURE_WRAP_GAP: WrapGap = { top: 0, right: 0.32, bottom: 0, left: 0.32 };
export const BOX_WRAP_GAP: WrapGap = { top: 0.2, right: 0.2, bottom: 0.2, left: 0.2 };
export const parseWrapGap = (v: string | null): number | WrapGap | null => {
  const n = (v ?? '').trim().split(/\s+/).map(Number);
  if (n.length === 1) return Number.isFinite(n[0]) && n[0] > 0 ? n[0] : null;
  return n.length === 4 && n.every(Number.isFinite) ? wrapGapAttr(wrapGap({ top: n[0], right: n[1], bottom: n[2], left: n[3] })) : null;
};
export const wrapGapText = (v: unknown): string | null => {
  if (v == null) return null;
  if (typeof v === 'number') return String(v);
  const g = wrapGap(v);
  return `${g.top} ${g.right} ${g.bottom} ${g.left}`;
};
const gapPx = (cm: number) => Math.round(cmToPx(cm));

// A floating frame's margins from its wrapOffset: its left edge in the text column,
// measured against the live column vars an indented anchor cannot skew (a right float
// is placed from the far side). wrapOffsetY becomes a top margin — see the attr's note.
export function frameMargins(wrap: WrapMode, offsetCm: unknown, boxWidthPx: number, offsetYCm?: unknown, distCm?: unknown): string {
  const near = typeof offsetCm === 'number' ? `${Math.round(cmToPx(offsetCm))}px` : null;
  // The gap is the file's own (fo:margin-*, distT/B/L/R) and nothing where it declares
  // none — probed: LibreOffice wraps flush against a frame whose graphic style leaves the
  // margin out. Beside a side float only the text's side counts; the other is its offset.
  // The gap above never moves the frame off its offset (probed); sinkSideFloat keeps text out of it.
  const g = wrapGap(distCm);
  const bottom = `${gapPx(g.bottom)}px`;
  if (wrap === 'topBottom') {
    const y = typeof offsetYCm === 'number' && offsetYCm > 0 ? gapPx(offsetYCm) : 0;
    return `${y}px 0 ${bottom} ${near ?? '0'}`;
  }
  if (wrap === 'left') return `0 ${gapPx(g.right)}px ${bottom} ${near ?? '0'}`;
  const far = near == null ? '0' : `calc(${COLUMN_WIDTH_CSS} - ${near} - ${boxWidthPx}px)`;
  return `0 ${far} ${bottom} ${gapPx(g.left)}px`;
}

// A side float placed at an x of its own (see shiftToOffset), with the gap it keeps to
// the text. The shift last measured is kept on the element, so a re-applied wrap restores
// it at once instead of a frame late.
export function unstackFloat(el: HTMLElement, side: 'left' | 'right', offsetCm: unknown, distCm?: unknown): void {
  const kept = el.dataset.unstack?.split(':');
  if (typeof offsetCm !== 'number' || kept?.[0] !== `${side}${offsetCm}`) delete el.dataset.unstack;
  else [el.style.marginLeft, el.style.marginRight] = [kept[1], kept[2]];
  if (typeof offsetCm !== 'number') { delete el.dataset.floatX; return; }
  el.dataset.floatX = String(offsetCm);
  const g = wrapGap(distCm);
  el.dataset.floatGap = String(gapPx(side === 'right' ? g.left : g.right));
  // Deferred: a new node view is not in its paragraph yet, so its neighbours are unknown.
  requestAnimationFrame(() => shiftToOffset(el));
}

// What picking a wrap mode by hand drops: the offsets belong to the mode that was set,
// and so do the coordinate systems they were measured in (the page corner, a fixed
// page). `inFront` means something for run-through alone. Shared with textBox.ts.
// Behind and in front of the text are one mode, so a switch between them keeps the place.
export function droppedFrameAttrs(wrap: WrapMode, inFront: boolean, from: unknown): Record<string, unknown> {
  if (wrap === 'through' && from === 'through') return { inFront };
  return {
    wrapOffset: null,
    wrapOffsetY: null,
    wrapFromPage: false,
    wrapFromBody: false,
    wrapFromCarrier: false,
    anchorPage: null,
    wrapSide: null,
    inFront: wrap === 'through' && inFront,
  };
}

// Word's behind-text / in-front-of-text, ODF run-through: the text runs over or under
// the frame, so it reserves nothing. Absolute, it starts at the static position it was
// anchored at; placeInColumn or placeFromPage set the margins that reach its offsets.
export function applyRunThrough(el: HTMLElement, offsetCm: unknown, offsetYCm: unknown, inFront: boolean, fromPage = false, fromBody = false, rank: unknown = 0, fromCarrier = false): void {
  const px = (cm: unknown) => (typeof cm === 'number' ? Math.round(cmToPx(cm)) : 0);
  el.style.position = 'absolute';
  el.style.margin = `${px(offsetYCm)}px 0 0 ${px(offsetCm)}px`;
  el.style.zIndex = stackZ(inFront, rank, el.classList.contains('image-node'));
  // Which side of the text it lands on, for the header/footer layer's stacking.
  if (inFront) el.dataset.inFront = ''; else delete el.dataset.inFront;
  clearPagePlace(el);
  // A page-placed frame states its corner instead: placeFromPage turns the pair into
  // the margins that reach it, and pagination re-places it from these same numbers. A
  // header/footer zone places it by CSS from the same pair (HeaderFooterLayer).
  if (fromPage || fromBody) {
    if (fromBody) el.dataset.fromBody = '';
    el.dataset.pageX = String(px(offsetCm));
    el.dataset.pageY = String(px(offsetYCm));
    el.style.setProperty('--page-x', `${px(offsetCm)}px`);
    el.style.setProperty('--page-y', `${px(offsetYCm)}px`);
  } else {
    el.dataset.columnY = String(px(offsetYCm));
    if (typeof offsetCm === 'number') el.dataset.columnX = String(px(offsetCm));
    if (fromCarrier) el.dataset.fromCarrier = '';
  }
}

// A run-through frame with no x of its own, set against its column's far end or middle: its
// width decides the x (pageBreaks.ts), which in a header or footer CSS works out.
export function setAcross(el: HTMLElement, edge: 'left' | 'right' | 'center', offsetCm: unknown, widthPx: number): void {
  if (typeof offsetCm === 'number' || edge === 'left') return;
  el.dataset.columnSide = edge;
  if (el.dataset.pageX != null) el.style.setProperty('--page-x', edge === 'right' ? `calc(100% - ${widthPx}px)` : `calc(50% - ${widthPx / 2}px)`);
}

// A header's or footer's text does not wrap around a frame anchored in it (probed in
// LibreOffice: full-width and narrow, paragraph- and margin-relative): it runs through at its
// anchor, and its gap above is kept for the footer's band (HeaderFooterLayer).
export function runInZone(view: EditorView, el: HTMLElement, edge: 'left' | 'right' | 'center', offsetCm: unknown, offsetYCm: unknown, dist: unknown, rank: unknown): void {
  applyRunThrough(el, offsetCm, offsetYCm, true, false, false, rank);
  // Without an x of its own it stands where its wrap would in the body: at that edge of
  // the column or centred in it, whichever way its anchor paragraph is aligned.
  if (typeof offsetCm !== 'number') {
    if (edge === 'left') el.dataset.columnX = '0';
    else el.dataset.columnSide = edge;
  }
  // How far its gap reaches above its paragraph's top.
  el.dataset.zoneGap = String(gapPx(wrapGap(dist).top) - (typeof offsetYCm === 'number' ? gapPx(offsetYCm) : 0));
  if (el.isConnected) placeInColumn(view, el);
  else placeFrameSoon(view, el);
}

// A free frame's layer: in front of the text under the header layer (22), behind it over
// the sheets (-200), where every picture paints over every shape whatever their ranks, as
// LibreOffice paints them (frames.md). Past the caps the document order decides.
export function stackZ(inFront: boolean, rank: unknown, picture: boolean): string {
  const r = typeof rank === 'number' && rank > 0 ? rank : 0;
  return String(inFront ? 1 + Math.min(r, 20) : -150 + Math.min(r, 60) + (picture ? 70 : 0));
}

// A frame's rank among the stacking numbers its file part uses (ODF draw:z-index, DOCX
// relativeHeight, which runs into the billions): one above every lower-numbered frame
// anchored within STACK_REACH paragraphs, so the few frames that can overlap keep their
// order under stackZ's caps however many the part holds. Both importers read it this way.
const STACK_REACH = 3;
// A DOCX drop cap's framed letters (w:pPr/w:framePr w:dropCap) belong to the paragraph
// after them, which the import makes them part of: they count as no paragraph of their own.
const dropCapFrame = (p: Element): boolean => {
  const pPr = p.firstElementChild;
  if (pPr?.localName !== 'pPr') return false;
  for (const c of Array.from(pPr.children)) if (c.localName === 'framePr') return !!c.getAttributeNS(c.namespaceURI, 'dropCap');
  return false;
};
const partRanks = new WeakMap<Document, Map<Element, number>>();
export function stackRank(el: Element, ns: string | null, attr: string): number {
  const doc = el.ownerDocument;
  let ranks = partRanks.get(doc);
  if (!ranks) {
    const paras = new Map<Element, number>();
    const frames: { el: Element; v: number; at: number }[] = [];
    for (const e of Array.from(doc.querySelectorAll('*'))) {
      // A paragraph inside a frame's text counts as its anchor's.
      let p: Element | null = e.parentElement;
      while (p && !paras.has(p)) p = p.parentElement;
      if (!p && (e.localName === 'p' || e.localName === 'h') && !dropCapFrame(e)) paras.set(e, paras.size);
      const v = Number(e.getAttributeNS(ns, attr) ?? NaN);
      if (Number.isFinite(v)) frames.push({ el: e, v, at: p ? paras.get(p)! : paras.size });
    }
    frames.sort((a, b) => a.v - b.v);
    ranks = new Map();
    for (const [i, f] of frames.entries()) {
      let r = 0;
      for (let j = 0; j < i; j++) {
        const g = frames[j];
        if (g.v < f.v && Math.abs(g.at - f.at) <= STACK_REACH) r = Math.max(r, ranks.get(g.el)! + 1);
      }
      ranks.set(f.el, r);
    }
    partRanks.set(doc, ranks);
  }
  return ranks.get(el) ?? 0;
}

// A picture, a text box or shape, or a group of them: what is placed as one frame.
const isFrame = (type: string | undefined) => type === 'image' || type === 'textBox' || type === 'frameGroup';

// Whether a frame is out of the flow, where frames overlap and their order shows.
const isFreeFrame = (n: PMNode): boolean =>
  isFrame(n.type.name) && (n.attrs.wrap === 'through' || typeof n.attrs.anchorPage === 'number');

// One step past the next free frame in its layer (stackZ), or to that layer's end, as
// both word processors move one; every free frame is then renumbered from 0. Shared
// with text boxes, which it also reaches from a caret in their text. Returns false where
// the frame is already there or not free.
export function restackFrame(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, to: 'forward' | 'backward' | 'front' | 'back'): boolean {
  const sel = state.selection;
  const { $from } = sel;
  let from = sel instanceof NodeSelection ? sel.from : -1;
  for (let d = $from.depth; from < 0 && d > 0; d--) if ($from.node(d).type.name === 'textBox') from = $from.before(d);
  const node = from >= 0 ? state.doc.nodeAt(from) : null;
  if (!node || !isFreeFrame(node)) return false;
  const frames: { pos: number; node: PMNode }[] = [];
  state.doc.descendants((node, pos) => { if (isFreeFrame(node)) frames.push({ pos, node }); });
  const rank = (n: PMNode) => (n.attrs.zIndex as number) || 0;
  frames.sort((a, b) => rank(a.node) - rank(b.node) || a.pos - b.pos);
  const i = frames.findIndex((f) => f.pos === from);
  const layer = (f: { node: PMNode }) => (f.node.attrs.inFront === true ? 'front' : f.node.type.name);
  const peers = frames.map((f, k) => (layer(f) === layer(frames[i]) ? k : -1)).filter((k) => k >= 0);
  const at = peers.indexOf(i);
  const j = to === 'forward' ? peers[at + 1] : to === 'backward' ? peers[at - 1] : to === 'front' ? peers[peers.length - 1] : peers[0];
  if (j == null || j === i) return false;
  if (dispatch) {
    const [moved] = frames.splice(i, 1);
    frames.splice(j, 0, moved);
    const tr = state.tr;
    frames.forEach((f, k) => { if (rank(f.node) !== k) tr.setNodeAttribute(f.pos, 'zIndex', k); });
    dispatch(tr);
  }
  return true;
}

// A frame leaving run-through, or its page, takes no page place along.
// What a frame's x counts from by its file (frameAlign.ts): the sheet, or in a section of columns
// its column or the text area. A drag goes on from the place it shows, by its offsets alone.
export function markX(d: HTMLElement, a: Record<string, unknown>, dragged: boolean): void {
  if (!dragged && fromSheet(a)) d.dataset.sheetX = ''; else delete d.dataset.sheetX;
  if (d.dataset.bandX != null) d.style.position = d.style.left = '';
  for (const k of ['xFrom', 'xShare', 'xShift', 'xSides', 'bandX']) delete d.dataset[k];
  const note = dragged ? null : xNote(a), free = a.wrap === 'through';
  if (!note || (note.column ? !free : free && note.share == null)) return;
  d.dataset.xFrom = note.column ? 'column' : 'text';
  if (note.share != null) d.dataset.xShare = String(note.share);
  if (a.wrapSide) d.dataset.xSides = '';
  if (a.wrap !== 'topBottom' || typeof a.wrapOffset !== 'number' || a.wrapAlign) return;
  d.dataset.bandX = String(cmToPx(a.wrapOffset));
  requestAnimationFrame(() => bandInColumn(d));
}

export function clearPagePlace(el: HTMLElement): void {
  setDown(el);
  el.style.transform = '';
  delete el.dataset.zoneGap;
  delete el.dataset.fromBody;
  delete el.dataset.pageFloat;
  delete el.dataset.pageShare;
  delete el.dataset.bandY;
  delete el.dataset.bandLift;
  delete el.dataset.pageX;
  delete el.dataset.pageY;
  delete el.dataset.columnX;
  delete el.dataset.columnY;
  delete el.dataset.columnSide;
  delete el.dataset.fromCarrier;
  el.style.removeProperty('--page-x');
  el.style.removeProperty('--page-y');
}

// How far (screen px) frames may move together and keep FRAME_GRIP_PX of each on its
// sheet, which clips them sideways: a frame moved wholly off it could not be clicked
// again. One already further out may still move back in, never further out.
export const FRAME_GRIP_PX = 24;
export function onPaperRange(els: readonly Element[]): { x0: number; x1: number; y0: number; y1: number } {
  let x0 = -Infinity, x1 = Infinity, y0 = -Infinity, y1 = Infinity;
  for (const el of els) {
    const paper = el.closest<HTMLElement>('.paper');
    if (!paper) continue;
    const p = paper.getBoundingClientRect(), r = el.getBoundingClientRect();
    const grip = FRAME_GRIP_PX * (p.width / paper.offsetWidth || 1);
    const gx = Math.min(grip, r.width), gy = Math.min(grip, r.height);
    x0 = Math.max(x0, Math.min(0, p.left + gx - r.right));
    x1 = Math.min(x1, Math.max(0, p.right - gx - r.left));
    y0 = Math.max(y0, Math.min(0, p.top + gy - r.bottom));
    y1 = Math.min(y1, Math.max(0, p.bottom - gy - r.top));
  }
  return { x0, x1, y0, y1 };
}

// Drag a frame that is out of the flow. Its offsets count from a point the drag cannot
// move, so the pointer delta, kept to the sheet for it and `others` (onPaperRange), is added
// to them (a frame without an x comes with the one it shows, freeDragX). `done(null)` reports a click that never moved.
export function startFreeMove(
  event: MouseEvent,
  dom: HTMLElement,
  attrs: Record<string, unknown>,
  preview: (by: { x: number; y: number } | null) => void,
  done: (offsets: { wrapOffset: number; wrapOffsetY: number } | null) => void,
  others: readonly Element[] = [],
): void {
  event.preventDefault();
  event.stopPropagation();
  // The wrapper is axis-aligned, so its scaled/unscaled width ratio is the zoom.
  const zoom = dom.getBoundingClientRect().width / dom.offsetWidth || 1;
  const win = dom.ownerDocument.defaultView ?? window;
  const cm = (px: number) => Math.round((px * 2.54 * 1000) / 96) / 1000;
  const base = (v: unknown) => (typeof v === 'number' ? v : 0);
  const sx = event.clientX;
  const sy = event.clientY;
  const range = onPaperRange([dom, ...others]);
  let by = { x: 0, y: 0 };
  let moved = false;

  const move = (e: MouseEvent): void => {
    if (!e.buttons) { finish(); return; }
    by = { x: cm(clamp(e.clientX - sx, range.x0, range.x1) / zoom), y: cm(clamp(e.clientY - sy, range.y0, range.y1) / zoom) };
    moved = true;
    preview(by);
  };
  const finish = (): void => {
    win.removeEventListener('mousemove', move);
    win.removeEventListener('mouseup', finish);
    preview(null);
    done(moved
      ? { wrapOffset: base(attrs.wrapOffset) + by.x, wrapOffsetY: base(attrs.wrapOffsetY) + by.y }
      : null);
  };
  win.addEventListener('mousemove', move);
  win.addEventListener('mouseup', finish);
}

// The arrow keys nudge a selected frame that is not in the line by its offsets, `dx`/`dy`
// cm, as both word processors move one; a frame in the line is a character and leaves
// the keys to the caret. Offsets the frame lacks are read off where it stands.
// A picture's mirror as a CSS transform, '' for none.
export function flipCss(a: Record<string, unknown>): string {
  return a.flipH || a.flipV ? `scale(${a.flipH ? -1 : 1}, ${a.flipV ? -1 : 1})` : '';
}

// How far (px, page axes) a frame's offsets move so the part a crop from `c0` to `c1` keeps
// stays where it stood on the page, the frame becoming `w1`×`h1`: the kept part's middle
// moves through the mirror and the turn. A side float's x places its turned bounding box.
export function cropShift(a: Record<string, unknown>, c0: Crop, c1: Crop, w1: number, h1: number, sideFloat: boolean): { x: number; y: number } {
  const w0 = a.width as number, h0 = a.height as number;
  const fullW = w0 / (1 - c0.l - c0.r), fullH = h0 / (1 - c0.t - c0.b);
  let du = (fullW * (c1.l - c0.l - (c1.r - c0.r))) / 2, dv = (fullH * (c1.t - c0.t - (c1.b - c0.b))) / 2;
  if (a.flipH) du = -du;
  if (a.flipV) dv = -dv;
  const th = ((Number(a.rotation) || 0) * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th);
  const bw = (w: number, h: number) => (sideFloat ? Math.abs(w * cos) + Math.abs(h * sin) : w);
  return { x: du * cos - dv * sin - (bw(w1, h1) - bw(w0, h0)) / 2, y: du * sin + dv * cos - (h1 - h0) / 2 };
}

// The offsets a crop sets on the picture at `pos` (cropShift), only on an axis the picture
// is placed by: a picture in the line, set against its column's edge or aligned keeps its place.
export function cropOffsets(view: EditorView, pos: number, c1: Crop | null, w1: number, h1: number, x0?: number): { wrapOffset?: number; wrapOffsetY?: number } {
  const a = view.state.doc.nodeAt(pos)?.attrs, el = view.nodeDOM(pos);
  if (!a || !a.wrap || a.wrap === 'inline' || typeof a.width !== 'number' || typeof a.height !== 'number' || !(el instanceof HTMLElement)) return {};
  const none = { l: 0, t: 0, r: 0, b: 0 };
  const page = typeof a.anchorPage === 'number', free = a.wrap === 'through' || page || !!(view.dom as HTMLElement).closest('.hf-zone');
  const by = cropShift(a, cropOf(a.crop) ?? none, c1 ?? none, w1, h1, !free && (a.wrap === 'left' || a.wrap === 'right'));
  const cm = (v: number, px: number) => Math.round((v + (px * 2.54) / 96) * 1000) / 1000;
  const out: { wrapOffset?: number; wrapOffsetY?: number } = {};
  if (typeof a.wrapOffset === 'number' && !(a.wrap === 'topBottom' && a.wrapAlign)) out.wrapOffset = cm(by.x ? shownX(el, a.wrapOffset) : a.wrapOffset, by.x);
  else if (a.wrap === 'through' || page) out.wrapOffset = cm(x0 ?? freeDragX(view, el, a.wrapOffset), by.x);
  if (typeof a.wrapOffsetY === 'number' || a.wrapFromPage || a.wrapFromBody || a.wrap === 'through' || page) {
    out.wrapOffsetY = cm(typeof a.wrapOffsetY === 'number' ? a.wrapOffsetY : 0, by.y);
  }
  return out;
}

// Alt on a Mac, Ctrl elsewhere: the modifier ProseMirror's own drag copies with.
export const dragCopies = (e: MouseEvent): boolean => (/Mac|iP(hone|ad)/.test(navigator.platform) ? e.altKey : e.ctrlKey);

// A free drag's end: the frame at `pos` takes `attrs`, or with `copy` a copy carrying them
// lands right after it in its line and is selected, the original staying where it was.
export function freeMoveTr(state: EditorState, pos: number, attrs: Record<string, unknown>, copy: boolean): Transaction {
  const node = state.doc.nodeAt(pos)!;
  if (!copy) return atomAttrTr(state, pos, { ...node.attrs, ...attrs });
  const at = pos + node.nodeSize;
  const tr = state.tr.insert(at, node.type.create({ ...node.attrs, ...attrs }, node.content, node.marks));
  return tr.setSelection(NodeSelection.create(tr.doc, at));
}

// A drag on one of several selected free frames moves them all by the same distance
// (only the one under the pointer follows it live); a click without a move picks it alone.
export function startGroupMove(event: MouseEvent, view: EditorView, dom: HTMLElement, pos: number, attrs: Record<string, unknown>, preview: (by: { x: number; y: number } | null) => void): void {
  const x0 = freeDragX(view, dom, attrs.wrapOffset), y0 = (typeof attrs.wrapOffsetY === 'number' ? attrs.wrapOffsetY : 0) - liftCm(dom);
  const others = selectedFrames(view.state).filter((p) => p !== pos).map((p) => view.nodeDOM(p)).filter((el): el is HTMLElement => el instanceof HTMLElement);
  startFreeMove(event, dom, { ...attrs, wrapOffset: x0, wrapOffsetY: y0 }, preview, (offsets) => {
    const frames = selectedFrames(view.state);
    if (!offsets) {
      if (view.state.doc.nodeAt(pos)) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
      return;
    }
    const tr = view.state.tr;
    const by = { dx: offsets.wrapOffset - x0, dy: offsets.wrapOffsetY - y0 };
    if (moveFrames(view, tr, frames, frames.map(() => by))) view.dispatch(tr);
  }, others);
}

export const NUDGE_CM = 0.1;
export const NUDGE_FINE_CM = 0.026;
export function nudgeFrame(view: EditorView, dx: number, dy: number): boolean {
  const frames = selectedFrames(view.state);
  if (!frames.length || !view.editable) return false;
  // Kept to the sheet as a drag is; the range is in screen px, so through the zoom.
  const els = frames.filter((p) => frameOffsets(view, p)).map((p) => view.nodeDOM(p)).filter((el): el is HTMLElement => el instanceof HTMLElement);
  const paper = els[0]?.closest<HTMLElement>('.paper');
  const toCm = 2.54 / 96 / (paper ? paper.getBoundingClientRect().width / paper.offsetWidth || 1 : 1);
  const range = onPaperRange(els);
  dx = clamp(dx, range.x0 * toCm, range.x1 * toCm);
  dy = clamp(dy, range.y0 * toCm, range.y1 * toCm);
  if (!dx && !dy && els.length) return true;
  const tr = view.state.tr;
  if (!moveFrames(view, tr, frames, frames.map(() => ({ dx, dy })))) return false;
  view.dispatch(tr.scrollIntoView());
  return true;
}

// Each frame at `positions` that is not in the line moved by its `moves` (cm) through its
// offsets, in `tr` (on the view's document), the selection kept; false where none can move.
export function moveFrames(view: EditorView, tr: Transaction, positions: readonly number[], moves: readonly { dx: number; dy: number }[]): boolean {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  let moved = false;
  positions.forEach((pos, i) => {
    const at = frameOffsets(view, pos);
    const node = tr.doc.nodeAt(pos);
    if (!at || !node) return;
    const a = node.attrs;
    const { dx, dy } = moves[i];
    let { x, y } = at;
    // A float stays in its column and below its paragraph's top: CSS places it no further.
    if (!at.free) {
      x = clamp(x + dx, 0, at.room) - dx;
      if (!a.wrapFromPage && !a.wrapFromBody) y = Math.max(0, y + dy) - dy;
    }
    tr.setNodeMarkup(pos, undefined, { ...a, wrapOffset: r(x + dx), wrapOffsetY: r(y + dy) }, node.marks);
    moved = true;
  });
  const sel = view.state.selection;
  if (moved && sel instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, sel.from));
  return moved;
}

// Lines the selected frames up with each other, or spreads them at equal gaps, by
// their boxes on the page (Align in both word processors). Frames in the line of
// text keep their place.
export function arrangeFrames(view: EditorView | null, how: FrameAlign | FrameSpread, tr: Transaction | null): boolean {
  if (!view?.editable) return false;
  const free = selectedFrames(view.state).filter((pos) => { const a = view.state.doc.nodeAt(pos)?.attrs; return !!a?.wrap && a.wrap !== 'inline'; });
  if (free.length < (how === 'horizontal' || how === 'vertical' ? 3 : 2)) return false;
  if (!tr) return true;
  const boxes: Box[] = [];
  let zoom = 1;
  for (const pos of free) {
    const el = view.nodeDOM(pos);
    if (!(el instanceof HTMLElement)) return false;
    const b = el.getBoundingClientRect();
    zoom = b.width / el.offsetWidth || zoom;
    boxes.push({ left: b.left, top: b.top, width: b.width, height: b.height });
  }
  const cm = (px: number) => (px / zoom) * 2.54 / 96;
  return moveFrames(view, tr, free, arrangeMoves(boxes, how).map((m) => ({ dx: cm(m.dx), dy: cm(m.dy) })));
}

// A frame's x where its layout moved it off its offset (px in `xShift`: floatInColumn, xFromColumn).
const shownX = (el: HTMLElement, x: number): number => (Number(el.dataset.xShift) ? Math.round((x + (Number(el.dataset.xShift) * 2.54) / 96) * 1000) / 1000 : x);

// How far (cm) an aligned text box that has grown stands above its own offset (TextBoxView).
export const liftCm = (el: HTMLElement): number => Number(el.dataset.lift) || 0;

// The offsets (cm) of the frame at `pos` that is not in the line, as it stands: its own,
// or where it shows without them. `room` is how far right a float can go in its column.
export function frameOffsets(view: EditorView, pos: number): { x: number; y: number; room: number; free: boolean } | null {
  const node = view.state.doc.nodeAt(pos), a = node?.attrs;
  if (!node || !a || !isFrame(node.type.name) || !a.wrap || a.wrap === 'inline') return null;
  const el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement)) return null;
  const cm = (px: number) => Math.round((px * 2.54 * 1000) / 96) / 1000;
  const free = a.wrap === 'through' || typeof a.anchorPage === 'number';
  const w = typeof a.width === 'number' ? a.width : el.offsetWidth;
  const room = cm(Math.max(0, ((free ? null : drawnColumn(view, el)?.width) ?? frameRoomPx(el)) - w));
  const set = typeof a.wrapOffsetY === 'number' ? a.wrapOffsetY - liftCm(el) : null;
  if (free) return { x: freeDragX(view, el, a.wrapOffset), y: set ?? 0, room, free };
  const x = typeof a.wrapOffset === 'number' ? shownX(el, a.wrapOffset) : a.wrap === 'right' ? room : a.wrap === 'topBottom' ? cm(cmToPx(room) / 2) : 0;
  const paged = countsFromPage(el, a);
  // Where its place on the page is out of reach (text above it, the sheet's end), the one it shows at.
  const y = set != null && !paged ? set : shownFloatY(view, el, !paged ? 'paragraph' : a.wrapFromPage ? 'page' : 'margin');
  return { x, y: set != null && Math.abs(set - y) < 0.05 ? set : y, room, free };
}

// A float counted anew from `from`, standing where it does; null where only its block can count.
export function floatFrom(view: EditorView, pos: number, from: 'page' | 'margin' | 'paragraph'): Record<string, unknown> | null {
  const a = view.state.doc.nodeAt(pos)?.attrs, el = view.nodeDOM(pos);
  const ref = { wrapFromPage: from === 'page', wrapFromBody: from === 'margin' };
  if (!a || !['left', 'right', 'topBottom'].includes(a.wrap) || !(el instanceof HTMLElement) || !el.parentElement) return null;
  if (from !== 'paragraph' && !countsFromPage(el, ref)) return null;
  return { ...ref, wrapOffsetY: shownFloatY(view, el, from) };
}

// How far (cm) a float in the text shows below its page's, that page's body's or its block's top.
export function shownFloatY(view: EditorView, el: HTMLElement, from: 'page' | 'margin' | 'paragraph'): number {
  const rotor = el.querySelector<HTMLElement>('.image-rotor, .textbox-rotor');
  const turn = rotor ? Math.max(0, el.offsetHeight - rotor.offsetHeight) / 2 : 0;
  const block = el.parentElement!, box = block.getBoundingClientRect(), scale = box.width / block.offsetWidth || 1;
  const px = from === 'paragraph' ? (el.getBoundingClientRect().top - box.top) / scale : shownFromPage(view, el, from === 'margin');
  return Math.round(((px + turn) * 2.54 * 1000) / 96) / 1000;
}

// Where an as-char frame sits against the line (ODF style:vertical-pos/-rel, probed
// against LibreOffice): its bottom on the baseline by default, `text-*` against the
// character area, `offset` its top wrapOffsetY cm below the baseline.
export type InlineVAlign = 'middle' | 'below' | 'text-top' | 'text-middle' | 'text-bottom' | 'offset';

// An as-character frame's margins widen and heighten its place in the line, its bottom
// margin edge on the baseline (probed): CSS margins on an inline-block, as they stand.
// A spacing's extra (`--fx`, editor.css) rides above and below them.
export function inlineMargin(wrapDist: unknown): string {
  const g = wrapGap(wrapDist);
  return wrapGapAttr(g) ? `calc(${g.top}cm + ${FX}) ${g.right}cm calc(${g.bottom}cm + ${FX}) ${g.left}cm` : '';
}
const FX = 'var(--fx, 0px)';

export function inlineVerticalAlign(vAlign: unknown, boxHeightPx: number, offsetYCm: unknown): string {
  if (!boxHeightPx) return '';
  switch (vAlign) {
    case 'middle': return `calc(${-boxHeightPx / 2}px - ${FX})`;
    case 'below': return `calc(${-boxHeightPx}px - ${FX})`;
    case 'text-top': return 'text-top';
    case 'text-bottom': return 'text-bottom';
    // No CSS keyword centres on the character area; 0.36em stands in for half of
    // (ascent − descent), which Liberation Serif/Sans, Times and Arial all share.
    case 'text-middle': return `calc(0.36em - ${boxHeightPx / 2}px - ${FX})`;
    case 'offset':
      return typeof offsetYCm === 'number' ? `calc(${-(cmToPx(offsetYCm) + boxHeightPx)}px - ${FX})` : '';
    default: return '';
  }
}

// The top margin that sets a float leading its block `y` px below the block's flow top: its
// padding or margin, the space above, is part of that way.
const leadGap = (p: HTMLElement, y: number): number => {
  const cs = getComputedStyle(p);
  return Math.round(y - bandRise(p) - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.borderTopWidth) || 0));
};

// Whether a float's y counts from the page. In a cell or a box "page" is that cell or box, so
// there it counts from its block as any other.
const countsFromPage = (d: HTMLElement, a: Record<string, unknown>): boolean =>
  (a.wrapFromPage === true || a.wrapFromBody === true) && !d.closest('td, th, .textbox-content, .note');

// The offset counts from the anchor block's top, its space above included. Behind text or
// an earlier frame (the importers sink frames) that part is covered, so the rest is
// measured; a band leading the block rises by the space above, which editor.css hands down.
export function sinkToOffset(d: HTMLElement, y: unknown): number | null {
  const p = d.parentElement;
  if (!p) return null;
  const down = typeof y === 'number' && y > 0;
  let before = d.previousSibling;
  while (before instanceof Element && before.classList.contains('ProseMirror-separator')) before = before.previousSibling;
  const wrap = d.dataset.wrap === 'topBottom';
  const leads = wrap && (!before || (before instanceof HTMLElement && before.dataset.bandY != null));
  if (wrap) d.style.shapeOutside = '';
  if (leads) {
    d.dataset.bandY = String(down ? Math.round(cmToPx(y)) : 0);
    liftBand(d);
  } else { delete d.dataset.bandLift; delete d.dataset.bandY; }
  // A side float leading its block rises into the space above it, as a band does.
  if (!wrap && !before && (down || y === 0)) return leadGap(p, cmToPx(y));
  if (leads || !down) return down ? Math.round(cmToPx(y)) : null;
  let gap = Math.round(cmToPx(y));
  if (d.previousSibling) {
    d.style.marginTop = '0px';
    const box = p.getBoundingClientRect();
    const scale = box.width / p.offsetWidth || 1;
    // Only a band has to clear the line before it; any other frame may stand at its anchor's.
    gap = clamp(Math.round(cmToPx(y) - bandRise(p) - (d.getBoundingClientRect().top - box.top) / scale), wrap ? 6 : 0, pageContentHeightPx());
  }
  d.style.marginTop = `${gap}px`;
  // Lines run in the room above a band where they fit, between two bands too (probed in
  // LibreOffice); the block after the anchor reaches it where it doesn't clear (editor.css).
  if (wrap) d.style.shapeOutside = `inset(${gap}px 0 0 0) margin-box`;
  return gap;
}

// A frame set at its wrapOffsetY, which places the unrotated box: its top lies `turnPx`, half
// the turn's extra height, below the wrapper's. A side float's lines run beside the offset
// as Word keeps them (sinkSideFloat). One counted from the page is measured on it (sinkFromPage),
// one centred there or at its bottom by the height it has (`data-page-share`).
export function sinkFrame(view: EditorView, d: HTMLElement, attrs: { wrap?: unknown; wrapOffsetY?: unknown; wrapDist?: unknown; wrapFromPage?: unknown; wrapFromBody?: unknown }, turnPx: number): void {
  const y = attrs.wrapOffsetY, share = shareAbove(attrs);
  if ((typeof y === 'number' || share != null) && d.parentElement && countsFromPage(d, attrs)) {
    d.dataset.pageFloat = String(typeof y === 'number' ? cmToPx(y) - turnPx : 0);
    if (share != null) d.dataset.pageShare = String(share);
    if (!attrs.wrapFromPage) d.dataset.fromBody = '';
    if (attrs.wrap !== 'topBottom') d.dataset.gapTop = String(gapPx(wrapGap(attrs.wrapDist).top));
    sinkFromPage(view, d);
    return;
  }
  const at = typeof y === 'number' && turnPx > 0 ? Math.max(0, y - (turnPx * 2.54) / 96) : y;
  const gap = sinkToOffset(d, at);
  if (gap === null || (attrs.wrap !== 'left' && attrs.wrap !== 'right')) return;
  d.dataset.sinkY = String(cmToPx(at as number));
  d.dataset.gapTop = String(gapPx(wrapGap(attrs.wrapDist).top));
  setSideGap(d, gap);
}

function setSideGap(d: HTMLElement, gap: number): void {
  d.dataset.sinkGap = String(gap);
  if (gap > 0) { sinkSideFloat(d); return; }
  d.style.marginTop = `${gap}px`;
  d.style.shapeOutside = '';
}

// Pagination drops the space above of a block at a page top, which moves the float leading
// it off its offset, so each update sets such a float again.
const leadFloatsPlugin = (): Plugin => new Plugin({
  view: () => ({
    update(view) {
      for (const d of Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>('[data-sink-y]'))) {
        let before = d.previousSibling;
        while (before instanceof Element && before.classList.contains('ProseMirror-separator')) before = before.previousSibling;
        if (before || !d.parentElement) continue;
        const gap = leadGap(d.parentElement, Number(d.dataset.sinkY));
        if (String(gap) !== d.dataset.sinkGap) setSideGap(d, gap);
      }
    },
  }),
});

// A press on a frame or its handles is the node view's (stopEvent), so the browser moves no
// focus: without it the keys meant for the selected frame (Delete, undo, copy) go nowhere.
// A selected frame marks its page sheet, whose header and footer zones then let presses
// through to its handles (HeaderFooterLayer): it keeps its own stacking, behind them too.
export function pickFrame(el: HTMLElement | null, on = true): HTMLElement | null {
  const paper = on ? el?.closest<HTMLElement>('.paper') ?? null : el;
  paper?.classList.toggle('frame-picked', on);
  return on ? paper : null;
}

export function takeFocus(view: EditorView): void {
  if (!view.hasFocus()) view.focus();
}

// The document's JSON with each side-wrapped picture or box standing below where its wrapOffsetY
// puts it carrying that distance from its paragraph's top, which is what a file places a
// frame by. Rounded up, or the line ending at the frame's top would wrap beside it too.
type JsonNode = { type?: string; attrs?: Record<string, unknown>; content?: JsonNode[] };
export function withFloatOffsets<T extends JsonNode>(view: EditorView, json: T): T {
  const offsets: (number | null)[] = [];
  view.state.doc.descendants((node, pos) => {
    if (!isFrame(node.type.name)) return true;
    const a = node.attrs, el = view.nodeDOM(pos), block = el instanceof HTMLElement ? el.parentElement : null;
    let cm: number | null = null;
    if (block && (a.wrap === 'left' || a.wrap === 'right' || a.wrap === 'topBottom') && typeof a.anchorPage !== 'number' && !a.wrapFromPage && !a.wrapFromBody) {
      // Of a paragraph running on in the next column, its part in the first.
      const columns = !!block.closest('[style*="column-count"]'), box = (columns && block.getClientRects()[0]) || block.getBoundingClientRect();
      const scale = columns ? drawnZoom(view.dom) : box.width / block.offsetWidth || 1;
      const frame = el as HTMLElement, rotor = frame.querySelector<HTMLElement>('.image-rotor, .textbox-rotor');
      // The unrotated box's top, which is what a file's offset places.
      const at = frame.getBoundingClientRect(), beside = columns && (at.left > box.right || at.top > box.bottom);
      const px = beside ? 0 : (at.top - box.top) / scale + bandRise(block) + (rotor ? Math.max(0, frame.offsetHeight - rotor.offsetHeight) / 2 : 0);
      // An offset the frame stands at is kept as it is: a save moves nothing by rounding.
      if (px >= 1 + (typeof a.wrapOffsetY === 'number' ? Math.max(0, cmToPx(a.wrapOffsetY)) : 0)) cm = Math.ceil((px * 2.54 * 1000) / 96) / 1000;
    }
    offsets.push(cm);
    return node.type.name !== 'image';
  });
  if (!offsets.some((o) => o != null)) return json;
  let i = 0, sized = true;
  const walk = (n: JsonNode): JsonNode => {
    let at = n;
    if (isFrame(n.type)) {
      const y = offsets[i++];
      if (i > offsets.length) sized = false;
      if (y != null) at = movedFrameRaw(n, { ...n.attrs, wrapOffsetY: y });
    }
    return at.content ? { ...at, content: at.content.map(walk) } : at;
  };
  const out = walk(json) as T;
  // Another document than the view's (a template, an empty one) has no place here to read.
  return sized && i === offsets.length ? out : json;
}

// Where a float lands whose middle a drag of `dx` by `dy` screen px left at screen x `mid`,
// set once on the release: a side float takes the side of its middle (its gaps swap with it)
// and its left edge in the column as wrapOffset, flush within 4px; a band moves along its band.
function floatAcross(view: EditorView, pos: number, node: PMNode, mid: number, dx: number, dy: number): Record<string, unknown> | null {
  const { wrap, width: w, wrapDist: d } = node.attrs, el = view.nodeDOM(pos);
  if (!(el instanceof HTMLElement) || typeof w !== 'number' || node.attrs.wrapAlign) return null;
  if (wrap !== 'left' && wrap !== 'right' && wrap !== 'topBottom') return null;
  const box = (el.closest('td,th,.textbox-content') ?? el.closest('.tiptap')) as HTMLElement | null;
  if (!box || el.closest('[style*="column-count"], .hf-zone')) return null;
  const b = box.getBoundingClientRect(), s = b.width / box.offsetWidth || 1, cs = getComputedStyle(box);
  // Sideways on purpose only: a drag down the page wavers by more than 4px.
  if (Math.abs(dx / s) < Math.max(4, Math.abs(dy / s) / 2)) return null;
  const room = Math.max(0, shownRoomPx(el) - w);
  if (!room && el.closest('.paper[data-phone-flow]')) return null;
  const left = clamp((mid - b.left) / s - parseFloat(cs.borderLeftWidth) - parseFloat(cs.paddingLeft) - w / 2, 0, room);
  const cm = Math.round((left * 2.54 * 1000) / 96) / 1000;
  if (wrap === 'topBottom') return { wrapOffset: Math.abs(left - room / 2) < 4 ? null : cm };
  const side = left < room / 2 ? 'left' : 'right';
  const gap = side !== wrap && d && typeof d === 'object' ? { wrapDist: { ...d, left: d.right, right: d.left } } : null;
  return { wrap: side, wrapOffset: (side === 'left' ? left : room - left) < 4 ? null : cm, ...gap };
}

// The page text height in px, capping how tall an image can be stretched. Read live
// from the :root vars the editor maintains (orientation/margins change them). A frame in
// a header or footer may reach over the whole page.
export function pageContentHeightPx(frame?: Element): number {
  const cs = getComputedStyle(document.documentElement);
  if (frame?.closest('.hf-zone')) return parseFloat(cs.getPropertyValue('--user-page-height')) || 4000;
  const h =
    parseFloat(cs.getPropertyValue('--user-page-height')) -
    parseFloat(cs.getPropertyValue('--user-margin-top')) -
    parseFloat(cs.getPropertyValue('--user-margin-bottom'));
  return h > 0 ? h : 4000;
}

// Largest width a picture may take where `el` stands: the cell or text box holding it,
// else the page text column.
export const frameRoomPx = (el: Element | null): number => shownRoomPx(el) + pageRoomExtra(el);

// The same as it shows.
function shownRoomPx(el: Element | null): number {
  const box = (el?.closest('td,th,.textbox-content') ?? el?.closest('.tiptap')) as HTMLElement | null | undefined;
  if (!box) return 10000;
  const cs = getComputedStyle(box);
  const w = box.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0');
  // A box not laid out yet has no width to subtract its padding from: unknown, not narrow.
  return w > 0 ? Math.max(MIN_SIZE_PX, w) : 10000;
}

// setNodeMarkup replaces a leaf node outright, so the node selection maps off it and an
// attribute change would deselect the node. Put it back where it stood. Shared with
// textBox.ts and formula.ts; `marks` is the leaf's own, which the replacement drops.
export function atomAttrTr(state: EditorState, pos: number, attrs: Record<string, unknown>, marks?: readonly Mark[]): Transaction {
  const selected = state.selection instanceof NodeSelection && state.selection.from === pos;
  const tr = state.tr.setNodeMarkup(pos, undefined, attrs, marks);
  return selected ? tr.setSelection(NodeSelection.create(tr.doc, pos)) : tr;
}

/**
 * `base` with each picture carrying what it keeps for a save (`original`, `linked`, `object`) as data
 * attributes, for the editor's own clipboard: a paste here keeps them, other applications
 * ignore them, and neither the HTML export nor the assistant's view of the document has them.
 */
export function withKeptPictures(base: DOMSerializer): DOMSerializer {
  const { image, bulletList, textBox } = base.nodes;
  const nodes = { ...base.nodes };
  const drawingData = (node: PMNode): Record<string, string> => {
    const kept = asDocxDrawing(mapSrcs(node.attrs.docxDrawing, shownSrc));
    return kept ? { 'data-docx-drawing': JSON.stringify(kept) } : {};
  };
  if (image) nodes.image = (node: PMNode): DOMOutputSpec => {
    const [tag, attrs] = image(node) as [string, Record<string, string>];
    const original = shownSrc(node.attrs.original), object = asEmbeddedObject(mapSrcs(node.attrs.object, shownSrc));
    const linked = linkedPicture(node.attrs.linked);
    return [tag, { ...attrs, ...(original.startsWith('data:') ? { 'data-original': original } : {}), ...(linked ? { 'data-linked': linked } : {}),
      ...(object ? { 'data-object': JSON.stringify(object) } : {}), ...drawingData(node) }];
  };
  if (textBox) nodes.textBox = (node: PMNode): DOMOutputSpec => {
    const [tag, attrs, ...rest] = textBox(node) as [string, Record<string, string>, ...DOMOutputSpec[]];
    return [tag, { ...attrs, ...drawingData(node) }, ...rest] as DOMOutputSpec;
  };
  // A picture bullet's own metafile (utils/pictureBullet.ts) rides its list the same way.
  if (bulletList) nodes.bulletList = (node: PMNode): DOMOutputSpec => {
    const [tag, attrs, ...rest] = bulletList(node) as [string, Record<string, string>, ...DOMOutputSpec[]];
    const original = shownSrc((node.attrs.bulletImage as { original?: unknown } | null)?.original);
    return [tag, { ...attrs, ...(original.startsWith('data:') ? { 'data-bullet-original': original } : {}) }, ...rest] as DOMOutputSpec;
  };
  return new DOMSerializer(nodes, base.marks);
}

export const Image = Node.create({
  name: 'image',
  group: 'inline',
  inline: true,
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      // In a session a large picture's src is its key (`collab/pictures.ts`): the copy, the
      // clipboard and the vector PDF get the picture.
      src: { default: null, renderHTML: (a) => (a.src == null ? {} : { src: shownSrc(a.src) }) },
      alt: { default: '' },
      // A chart kept whole for its own format, the picture being what the editor shows
      // (utils/embeddedObject.ts). Only the editor's own clipboard carries it (`withKeptPictures`).
      object: {
        default: null,
        parseHTML: (el) => { try { return asEmbeddedObject(JSON.parse(el.getAttribute('data-object') ?? 'null')); } catch { return null; } },
        renderHTML: () => ({}),
      },
      // The file's own metafile behind a converted or placeholder picture, written back on
      // save (`keptPictureOf`, import/imageFormats.ts); replacing the picture drops it. Clipboard as `object`.
      original: {
        default: null,
        parseHTML: (el) => { const v = el.getAttribute('data-original'); return v && (keptPictureFor({ original: v }, 'docx') || keptPictureFor({ original: v }, 'odt')) ? v : null; },
        renderHTML: () => ({}),
      },
      // The address of a picture the file links to (utils/linkedPicture.ts), written back on save
      // as text and never loaded. Clipboard as `object`, taken only where the placeholder shows
      // it, so no pasted page can hide one behind a picture; replacing the picture drops it.
      linked: {
        default: null,
        parseHTML: (el) => (isPlaceholderImage(el.getAttribute('src')) ? linkedPicture(el.getAttribute('data-linked')) : null),
        renderHTML: () => ({}),
      },
      // What a DOCX says of the picture and no attribute does (utils/docxDrawing.ts), for its
      // next DOCX save; an outline, soft edge or glow in it is drawn (utils/pictureOutline.ts). Clipboard as `object`.
      docxDrawing: {
        default: null,
        parseHTML: (el) => asDocxDrawing(el.getAttribute('data-docx-drawing')),
        renderHTML: () => ({}),
      },
      // A chart's table (utils/chartData.ts), which the picture is drawn from and the chart
      // dialog edits. In the HTML too, so a copied chart stays a chart.
      chart: {
        default: null,
        parseHTML: (el) => { try { return asChartData(JSON.parse(el.getAttribute('data-chart') ?? 'null')); } catch { return null; } },
        renderHTML: (a) => (a.chart ? { 'data-chart': JSON.stringify(a.chart) } : {}),
      },
      // px @96dpi and CW degrees; kept off the width/height attrs (rendered via
      // inline style / data-rotation) so one place drives the node view.
      width: {
        default: null,
        parseHTML: el => parseSidePx(el.getAttribute('width') ?? (el as HTMLElement).style.width),
        renderHTML: () => ({}),
      },
      height: {
        default: null,
        parseHTML: el => parseSidePx(el.getAttribute('height') ?? (el as HTMLElement).style.height),
        renderHTML: () => ({}),
      },
      rotation: {
        default: 0,
        parseHTML: el => parsePx((el as HTMLElement).getAttribute('data-rotation')) ?? 0,
        renderHTML: () => ({}),
      },
      // Mirrored left to right / top to bottom before the rotation turns it, as DrawingML's
      // a:xfrm flipH/flipV and ODF's style:mirror="horizontal"/"vertical" do (probed).
      flipH: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-flip-h'),
        renderHTML: () => ({}),
      },
      flipV: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-flip-v'),
        renderHTML: () => ({}),
      },
      wrap: {
        default: 'inline',
        parseHTML: el => (el as HTMLElement).getAttribute('data-wrap') ?? 'inline',
        renderHTML: () => ({}),
      },
      // Where a floating frame sits in the text column: cm from the column's left edge
      // to the frame's left edge (Word's posOffset, ODF svg:x). null = flush to its side.
      wrapOffset: {
        default: null,
        parseHTML: el => parseCm((el as HTMLElement).getAttribute('data-wrap-offset')),
        renderHTML: () => ({}),
      },
      // How far below its anchor paragraph the frame sits, in cm (Word's positionV
      // posOffset, ODF svg:y). Drawn as the float's top margin; a side float's lines
      // still run beside that margin (sinkToOffset).
      wrapOffsetY: {
        default: null,
        parseHTML: el => parseCm((el as HTMLElement).getAttribute('data-wrap-offset-y')),
        renderHTML: () => ({}),
      },
      // The gap the file keeps between a floating frame and the text, in cm: a WrapGap,
      // or a number for the sides as older documents store it (see wrapGap). null =
      // none, which is what both render for a frame that declares none.
      wrapDist: {
        default: null,
        parseHTML: el => parseWrapGap((el as HTMLElement).getAttribute('data-wrap-dist')),
        renderHTML: () => ({}),
      },
      // The page a page-anchored frame is placed on (ODF text:anchor-page-number): a
      // cover graphic or a watermark, out of the text flow. wrapOffset/-Y are then the
      // frame's coordinates from that page's top-left corner, not from its column.
      anchorPage: {
        default: null,
        parseHTML: el => parsePx((el as HTMLElement).getAttribute('data-anchor-page')),
        renderHTML: () => ({}),
      },
      // Which end of its band a `topBottom` frame is set against (Word's positionH align,
      // ODF's style:horizontal-pos). Set only where two frames share the band, so they
      // sit side by side; a lone one fills the band, which is what the wrap means.
      wrapAlign: {
        default: null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-wrap-align') || null,
        renderHTML: () => ({}),
      },
      frameAlign: frameAlignAttr,
      crop: {
        default: null,
        parseHTML: el => parseCrop((el as HTMLElement).getAttribute('data-crop')),
        renderHTML: () => ({}),
      },
      colorMode: {
        default: null,
        parseHTML: el => colorModeOf((el as HTMLElement).getAttribute('data-color-mode')),
        renderHTML: () => ({}),
      },
      // The picture's outline, see-through share, levels and cast shadow (utils/pictureLook.ts).
      border: {
        default: null,
        parseHTML: el => asPictureBorder(jsonAttr(el, 'data-border')),
        renderHTML: () => ({}),
      },
      opacity: {
        default: null,
        parseHTML: el => asPictureOpacity(parseFloat((el as HTMLElement).getAttribute('data-opacity') ?? '')),
        renderHTML: () => ({}),
      },
      brightness: {
        default: null,
        parseHTML: el => asLevel(parseFloat((el as HTMLElement).getAttribute('data-brightness') ?? '')),
        renderHTML: () => ({}),
      },
      contrast: {
        default: null,
        parseHTML: el => asLevel(parseFloat((el as HTMLElement).getAttribute('data-contrast') ?? '')),
        renderHTML: () => ({}),
      },
      shadow: {
        default: null,
        parseHTML: el => asPictureShadow(jsonAttr(el, 'data-shadow')),
        renderHTML: () => ({}),
      },
      // Where an as-char frame sits against the line (see inlineVerticalAlign).
      // null = its bottom on the baseline, which is LibreOffice's and Word's default.
      vAlign: {
        default: null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-v-align') || null,
        renderHTML: () => ({}),
      },
      // The sides the file lets text take beside the frame, where not just one (WrapSide).
      wrapSide: {
        default: null,
        parseHTML: el => asWrapSide((el as HTMLElement).getAttribute('data-wrap-side')),
        renderHTML: () => ({}),
      },
      // Whether wrapOffsetY counts from the top of the page the anchor lands on rather
      // than from the anchor paragraph (Word's positionV relativeFrom="page", ODF's
      // style:vertical-rel="page") — how a cover page's own blocks are placed.
      wrapFromPage: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-wrap-from-page'),
        renderHTML: () => ({}),
      },
      // Whether wrapOffsetY counts from the top of the page's body text instead (Word's
      // relativeFrom="margin", ODF's "page-content"): how a header reaches into the body.
      wrapFromBody: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-wrap-from-body'),
        renderHTML: () => ({}),
      },
      // Whether a run-through frame's offsets count from the corner of the next in-line
      // frame of its paragraph (the box of a dissolved in-line group, which the line places).
      wrapFromCarrier: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-wrap-from-carrier'),
        renderHTML: () => ({}),
      },
      // The frame's place among the free frames (restackFrame): 0 up, ties in document
      // order. The files' draw:z-index / relativeHeight, ranked on import.
      zIndex: {
        default: 0,
        parseHTML: el => parsePx((el as HTMLElement).getAttribute('data-z-index')) ?? 0,
        renderHTML: () => ({}),
      },
      // A page-anchored frame's stacking against text (ODF style:run-through): default
      // "background" sits behind; a title page's own cover graphic sets "foreground".
      inFront: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-in-front'),
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'img[src]', getAttrs: el => {
      const src = el.getAttribute('src') ?? '';
      return /^(?:data:|idb:)/i.test(src) ? null : false;
    } }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const w = Number(node.attrs.width) || 0;
    const h = Number(node.attrs.height) || 0;
    const rot = Number(node.attrs.rotation) || 0;
    const wrap = (node.attrs.wrap as WrapMode) || 'inline';
    const offset = node.attrs.wrapOffset as number | null;
    const offsetY = node.attrs.wrapOffsetY as number | null;
    const va = h ? inlineVerticalAlign(node.attrs.vAlign, h, offsetY) : '';
    const crop = cropOf(node.attrs.crop);
    const flip = flipCss(node.attrs);
    const style = [
      w ? `width:${w}px` : '',
      h ? `height:${h}px` : '',
      rot || flip ? `transform:${[rot ? `rotate(${rot}deg)` : '', flip].filter(Boolean).join(' ')}` : '',
      va ? `vertical-align:${va}` : '',
      // object-view-box is Chromium's; the node view clips with a box instead.
      crop ? `object-view-box:inset(${crop.t * 100}% ${crop.r * 100}% ${crop.b * 100}% ${crop.l * 100}%)` : '',
      ...pictureLookStyle(node.attrs),
      drawnLook('image', node.attrs).hidden ? 'display:none' : '',
    ].filter(Boolean).join(';');
    const border = asPictureBorder(node.attrs.border);
    const shadow = asPictureShadow(node.attrs.shadow);
    return ['img', mergeAttributes(HTMLAttributes, {
      ...(style ? { style } : {}),
      ...(rot ? { 'data-rotation': String(rot) } : {}),
      ...(node.attrs.flipH ? { 'data-flip-h': '' } : {}),
      ...(node.attrs.flipV ? { 'data-flip-v': '' } : {}),
      ...(crop ? { 'data-crop': [crop.l, crop.t, crop.r, crop.b].join(',') } : {}),
      ...(colorModeOf(node.attrs.colorMode) ? { 'data-color-mode': node.attrs.colorMode } : {}),
      ...(border ? { 'data-border': JSON.stringify(border) } : {}),
      ...(asPictureOpacity(node.attrs.opacity) != null ? { 'data-opacity': String(node.attrs.opacity) } : {}),
      ...(asLevel(node.attrs.brightness) ? { 'data-brightness': String(node.attrs.brightness) } : {}),
      ...(asLevel(node.attrs.contrast) ? { 'data-contrast': String(node.attrs.contrast) } : {}),
      ...(shadow ? { 'data-shadow': JSON.stringify(shadow) } : {}),
      ...(wrap !== 'inline' ? { 'data-wrap': wrap } : {}),
      ...(offset != null ? { 'data-wrap-offset': String(offset) } : {}),
      ...(offsetY != null ? { 'data-wrap-offset-y': String(offsetY) } : {}),
      ...(node.attrs.wrapDist != null ? { 'data-wrap-dist': wrapGapText(node.attrs.wrapDist) } : {}),
      ...(node.attrs.wrapAlign ? { 'data-wrap-align': String(node.attrs.wrapAlign) } : {}),
      ...(node.attrs.vAlign ? { 'data-v-align': String(node.attrs.vAlign) } : {}),
      ...(node.attrs.anchorPage ? { 'data-anchor-page': String(node.attrs.anchorPage) } : {}),
      ...(node.attrs.inFront ? { 'data-in-front': '' } : {}),
      ...(node.attrs.zIndex ? { 'data-z-index': String(node.attrs.zIndex) } : {}),
      ...(node.attrs.wrapSide ? { 'data-wrap-side': String(node.attrs.wrapSide) } : {}),
      ...(node.attrs.wrapFromPage ? { 'data-wrap-from-page': '' } : {}),
      ...(node.attrs.wrapFromBody ? { 'data-wrap-from-body': '' } : {}),
      ...(node.attrs.wrapFromCarrier ? { 'data-wrap-from-carrier': '' } : {}),
    })];
  },

  addCommands() {
    return {
      setImage:
        attrs =>
        ({ commands, view, state }) => {
          // A picture sized for the page lands in a cell or a text box at the width that holds.
          const { width: w, height: h } = attrs;
          let at: globalThis.Node | null = null;
          try { at = view.domAtPos(state.selection.from).node; } catch { /* no view yet */ }
          const max = Math.floor(frameRoomPx(at instanceof Element ? at : at?.parentElement ?? null));
          const fit = typeof w === 'number' && typeof h === 'number' && w - max > 1
            ? { ...attrs, width: max, height: Math.round((h * max) / w) } : attrs;
          // Several frames are replaced, the text between them stays.
          if (state.selection instanceof FrameSelection) return commands.command(({ tr, dispatch }) => {
            if (dispatch) tr.replaceSelectionWith(this.type.create(fit), false);
            return true;
          });
          return commands.insertContent({ type: this.name, attrs: fit });
        },

      // Set attributes on the selected image, keeping it selected.
      setImageAttrs:
        (attrs) =>
        ({ state, dispatch }) => {
          const sel = state.selection;
          if (!(sel instanceof NodeSelection) || sel.node.type.name !== this.name) return false;
          if (dispatch) dispatch(atomAttrTr(state, sel.from, { ...sel.node.attrs, ...attrs }));
          return true;
        },

      // Set the wrap mode on the selected image, or group of frames (frameGroup.ts).
      setImageWrap:
        (wrap: WrapMode, inFront = false) =>
        ({ state, dispatch }) => {
          const sel = state.selection;
          if (!(sel instanceof NodeSelection) || (sel.node.type.name !== this.name && sel.node.type.name !== 'frameGroup')) return false;
          // Picking a side means "put it there", so the imported offset goes with it.
          // A frame the file never floated has no distance either; give it a new one's.
          const wrapDist = wrap === 'inline' ? sel.node.attrs.wrapDist : sel.node.attrs.wrapDist ?? PICTURE_WRAP_GAP;
          if (dispatch) {
            dispatch(atomAttrTr(state, sel.from,
              { ...sel.node.attrs, wrap, wrapDist, ...droppedFrameAttrs(wrap, inFront, sel.node.attrs.wrap) }));
          }
          return true;
        },

      restackFrame: (to) => ({ state, dispatch }) => restackFrame(state, dispatch, to),
      // Reads the frames' boxes on the page: run it first in a chain, on the view's document.
      arrangeFrames: (how) => ({ view, tr, dispatch }) => arrangeFrames(view, how, dispatch ? tr : null),

      // The selected picture's handles crop instead of scaling, until Enter, Escape or another selection.
      toggleCropMode: () => ({ state, dispatch }) => {
        const sel = state.selection;
        if (!(sel instanceof NodeSelection) || sel.node.type.name !== this.name) return false;
        if (dispatch) dispatch(state.tr.setMeta(cropModeKey, cropModeKey.getState(state) === sel.from ? null : sel.from));
        return true;
      },
    };
  },

  // A selected picture or box out of the line moves by 0.1cm (LibreOffice's step), with
  // Alt or Ctrl by a pixel; one in the line leaves the arrows to the caret.
  addKeyboardShortcuts() {
    const keys: Record<string, () => boolean> = {};
    const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as const;
    for (const [key, [x, y]] of Object.entries(dirs)) {
      for (const [mod, step] of [['', NUDGE_CM], ['Alt-', NUDGE_FINE_CM], ['Mod-', NUDGE_FINE_CM]] as const) {
        keys[mod + key] = () => nudgeFrame(this.editor.view, x * step, y * step);
      }
    }
    return keys;
  },

  addNodeView() {
    return ({ node, editor, getPos, view }) => new ImageView(node as PMNode, editor, getPos as () => number, view);
  },

  // The drop cursor paints a caret where a dragged-in image *file* lands; moving an
  // existing image uses the node view's live re-anchor drag, not PM's native node move.
  addProseMirrorPlugins() {
    return [withTableDropBar(dropCursor({ color: '#3b82f6', width: 2 })), imageLinePlugin(), behindTextPlugin(), leadBandsPlugin(), leadFloatsPlugin(), cropModePlugin(), frameSelectionPlugin(), offPagePlugin()];
  },
});

// A selected frame reaching past its sheet's side is shown whole, its handles too
// (`data-frame-out` lifts the sheet's clip), so one placed off the page by a file,
// picked in the navigator or by the keys, can be seen and dragged back.
const frameOutViews = new WeakMap<HTMLElement, Set<EditorView>>();
function offPagePlugin(): Plugin {
  return new Plugin({
    view(view) {
      let paper: HTMLElement | null = null;
      const set = (to: HTMLElement | null): void => {
        if (paper === to) return;
        for (const [p, add] of [[paper, false], [to, true]] as const) {
          if (!p) continue;
          const views = frameOutViews.get(p) ?? new Set<EditorView>();
          if (add) views.add(view); else views.delete(view);
          frameOutViews.set(p, views);
          p.toggleAttribute('data-frame-out', views.size > 0);
        }
        paper = to;
      };
      const update = (): void => {
        let out: HTMLElement | null = null;
        for (const pos of selectedFrames(view.state)) {
          const a = view.state.doc.nodeAt(pos)?.attrs, el = view.nodeDOM(pos);
          if (!a?.wrap || a.wrap === 'inline' || !(el instanceof HTMLElement)) continue;
          const p = el.closest<HTMLElement>('.paper'), r = el.getBoundingClientRect(), b = p?.getBoundingClientRect();
          if (p && b && (r.left < b.left || r.right > b.right)) out = p;
        }
        set(out);
      };
      update();
      return { update, destroy: () => set(null) };
    },
  });
}

// Crop mode: the position of the picture whose handles crop (`image-cropping`), or null. It
// ends when the picture is no longer the selection, and on Enter or Escape.
export const cropModeKey = new PluginKey<number | null>('cropMode');
export const isCropping = (state: EditorState): boolean => cropModeKey.getState(state) != null;
function cropModePlugin(): Plugin<number | null> {
  return new Plugin<number | null>({
    key: cropModeKey,
    state: {
      init: () => null,
      apply(tr, pos, _old, state) {
        const meta = tr.getMeta(cropModeKey);
        const at = meta !== undefined ? meta : pos == null ? null : tr.mapping.map(pos);
        const sel = state.selection;
        return at != null && sel instanceof NodeSelection && sel.from === at && sel.node.type.name === 'image' ? at : null;
      },
    },
    props: {
      decorations(state) {
        const at = cropModeKey.getState(state);
        const node = at == null ? null : state.doc.nodeAt(at);
        return node ? DecorationSet.create(state.doc, [Decoration.node(at!, at! + node.nodeSize, { class: 'image-cropping' })]) : null;
      },
      handleKeyDown(view, event) {
        if (!isCropping(view.state) || (event.key !== 'Enter' && event.key !== 'Escape')) return false;
        view.dispatch(view.state.tr.setMeta(cropModeKey, null));
        return true;
      },
    },
  });
}

// A band counts from its paragraph's top wherever its anchor stands (no offset is its top), so
// an edit that leaves text before one (typing, a drop, a wrap set) moves it to the block's front,
// bands top to bottom, where the importers set it (sinkOffsetFrames). Loads and remote steps pass.
function leadBandsPlugin(): Plugin {
  const placed = (n: PMNode) => isFrame(n.type.name)
    && !n.attrs.wrapFromPage && !n.attrs.wrapFromBody && typeof n.attrs.anchorPage !== 'number';
  const leads = (n: PMNode) => placed(n) && ['left', 'right', 'topBottom'].includes(n.attrs.wrap);
  const band = (n: PMNode) => placed(n) && n.attrs.wrap === 'topBottom';
  const bandY = (n: PMNode) => (typeof n.attrs.wrapOffsetY === 'number' ? n.attrs.wrapOffsetY : 0);
  return new Plugin({
    appendTransaction(trs, _old, state) {
      let ranges: Range[] = [];
      for (const t of trs) {
        ranges = ranges.map((r) => ({ from: t.mapping.map(r.from, -1), to: t.mapping.map(r.to, 1) }));
        if (t.docChanged && !t.getMeta(ySyncPluginKey) && !t.getMeta(RECORDING)) ranges.push(...changedRanges(t));
      }
      const blocks = new Set<number>();
      for (const r of ranges) state.doc.nodesBetween(r.from, r.to, (n, pos) => { if (n.isTextblock) blocks.add(pos); });
      let tr: Transaction | null = null;
      // From the end, so a move leaves the blocks before it where they were.
      for (const pos of [...blocks].sort((a, b) => b - a)) {
        const block = (tr?.doc ?? state.doc).nodeAt(pos)!;
        const kids: [PMNode, number][] = [];
        block.forEach((c, off) => kids.push([c, off]));
        let lead = 0;
        while (lead < kids.length && leads(kids[lead][0])) lead++;
        const moves = kids.slice(lead).filter(([c]) => band(c));
        if (!moves.length) continue;
        tr ??= state.tr;
        const selected = state.selection instanceof NodeSelection ? state.selection.node : null;
        for (const [c, off] of [...moves].reverse()) tr.delete(pos + 1 + off, pos + 1 + off + c.nodeSize);
        const { from, to } = state.selection;
        for (const [c, off] of moves) {
          let at = pos + 1;
          for (let i = 0, cur = tr.doc.nodeAt(pos)!; i < cur.childCount; i++) {
            const k = cur.child(i);
            if (!leads(k) || (band(k) && bandY(k) > bandY(c))) break;
            at += k.nodeSize;
          }
          tr.insert(at, c);
          // A selection on or in the band goes with it.
          const was = pos + 1 + off;
          if (c === selected) tr.setSelection(NodeSelection.create(tr.doc, at));
          else if (from > was && to < was + c.nodeSize) tr.setSelection(TextSelection.create(tr.doc, at + from - was, at + to - was));
        }
      }
      return tr;
    },
  });
}

// A frame behind the text paints under the page and the paragraphs over it, so the
// browser hit-tests those first and a click never reaches it — where both word
// processors let one be picked. The event goes to the frame's own node view, which
// selects and drags it as a click on any other frame does; text over it still wins,
// as the caret does there.
function behindTextPlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        mousedown(view, event) {
          const at = event.target;
          // The primary button only: a right-click keeps whatever the browser's own
          // context-menu handling does with the point.
          if (!view.editable || event.button !== 0) return false;
          if (at instanceof HTMLElement && at.closest(OUT_OF_FLOW)) return false;
          const hit = frameBehindPoint(view, event.clientX, event.clientY);
          if (!hit) return false;
          event.preventDefault();
          // A handle resizes, crops or turns; a text box tells its outline from its text by
          // the element hit; anywhere else on a picture is its image, which moves it.
          const frame = hit.closest(OUT_OF_FLOW)!;
          const own = hit.matches(HANDLE_SELECTOR) || frame.classList.contains('textbox-node');
          (own ? hit : frame.querySelector('img') ?? frame).dispatchEvent(new MouseEvent('mousedown', {
            clientX: event.clientX, clientY: event.clientY, button: 0, cancelable: true, bubbles: true,
            shiftKey: event.shiftKey, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
          }));
          return true;
        },
        // The page over such a frame would show its own cursor; the frame's is the one meant.
        mousemove(view, event) {
          const hit = view.editable && !event.buttons ? frameBehindPoint(view, event.clientX, event.clientY) : null;
          view.dom.style.cursor = hit ? getComputedStyle(hit).cursor : '';
          return false;
        },
      },
    },
  });
}

// A selected frame's handles show only while it is selected, and are its to take even
// where text runs over them, as in both word processors.
const HANDLE_SELECTOR = '.image-resize-handle, .image-rotate-handle';
// A frame out of the text's flow, which may lie under the text: run through or page-anchored.
const OUT_OF_FLOW = '[data-wrap="through"], [data-anchor-page]';

// The element hit in the topmost behind-text frame under the point, or null where text
// painted over it covers the point — the elements above it are walked in paint order.
// A shape's outline is an SVG path, and only it and the shape's text take the hit.
function frameBehindPoint(view: EditorView, x: number, y: number): Element | null {
  const doc = view.dom.ownerDocument;
  const hits = doc.elementsFromPoint(x, y);
  const handle = hits.find(el => el.matches(HANDLE_SELECTOR) && el.closest(OUT_OF_FLOW) && view.dom.contains(el));
  if (handle) return handle;
  for (const el of hits) {
    if (el.closest(OUT_OF_FLOW) && view.dom.contains(el)) return el;
    if (el instanceof HTMLElement && textUnder(el, x, y)) return null;
  }
  return null;
}

// Whether one of the element's own text runs covers the point: a hit on its box alone
// is the empty part of a line or a paragraph, which the frame under it may take.
function textUnder(el: HTMLElement, x: number, y: number): boolean {
  const range = el.ownerDocument.createRange();
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType !== 3 || !node.nodeValue?.trim()) continue;
    range.selectNodeContents(node);
    for (const r of Array.from(range.getClientRects())) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
  }
  return false;
}

// A line carrying nothing but as-character frames (pictures, boxes) is as tall as they are or
// the block's line height, whichever is more — no text descent hangs below it (probed
// against LibreOffice). Whitespace beside a frame adds none, which CSS cannot ask.
const imageLineKey = new PluginKey('imageLine');

// Hard breaks are the only line boundaries visible in the model, so a frame is taken
// as alone on its line when nothing but whitespace shares its break-delimited run —
// the image-plus-caption idiom. A soft wrap around it can't be seen from here.
function blockImageLines(node: PMNode, pos: number, decos: Decoration[]): void {
  let images: [number, number][] = [];
  let text = false;
  // 'true': a full-width float rides this block, so its successor clears the band;
  // 'anchored': every such float is page-anchored — the successor must not clear;
  // 'open': only full-width bands, so it runs in the room above one where it fits.
  let band: 'true' | 'anchored' | 'open' | null = null;
  let sideOrPair = false;
  let lineless = true, banded = false, sunk = false;
  // What the block opens with ahead of its text: a band, or frames with text beside them.
  let leading = true, led: '' | 'side' | null = null;
  const flush = () => {
    if (!text) for (const [at, size] of images) decos.push(Decoration.node(at, at + size, { class: 'image-line' }));
    images = [];
    text = false;
  };
  node.forEach((child, offset) => {
    if ((child.attrs.wrap ?? 'inline') === 'inline' && (!child.isText || child.text?.trim())) lineless = false;
    if (child.type.name === 'hardBreak') flush();
    else if (isFrame(child.type.name)) {
      const a = child.attrs, wrap = a.wrap ?? 'inline';
      if (wrap === 'left' || wrap === 'right' || a.wrapAlign) sideOrPair = true;
      // A box in the line is a frame like a picture: alone there it hangs no descent (probed).
      if (wrap === 'inline') images.push([pos + 1 + offset, child.nodeSize]);
      if (wrap === 'topBottom' && !a.anchorPage) { banded = true; sunk ||= a.wrapOffsetY > 0 || a.wrapFromPage || a.wrapFromBody; }
      if (wrap === 'inline') leading = false;
      else if (leading && wrap !== 'through' && !a.anchorPage) led = wrap === 'topBottom' ? '' : led ?? 'side';
      if (child.type.name === 'textBox') return;
      if (wrap === 'topBottom' && band !== 'true') band = a.anchorPage ? 'anchored' : 'true';
    } else if (child.isText ? child.text?.trim() : true) text = true;
    if (!isFrame(child.type.name)) leading = false;
  });
  flush();
  if (band === 'true' && !sideOrPair) band = 'open';
  // The attribute editor.css keys the clearing on — an attribute, since a `:has()`
  // there makes Chromium restyle the whole document on every insertion.
  if (band) decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-wrap-band': band }));
  // A list item's label stands with its text, not at the band (editor.css, tabStops.ts).
  if (led != null) decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-band-led': led }));
  // A band sunk below its line may stand beside later list items, whose labels float (editor.css).
  if (sunk) decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-band-over': '' }));
  // A block holding nothing but floats still has its one line, set below a band, a box's too (probed).
  if (lineless && (band || banded)) decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-band-lineless': '' }));
}

// A textblock holding an as-character box holds that box's paragraphs too.
const holdsBlocks = (block: PMNode): boolean => {
  for (let i = 0; i < block.childCount; i++) if (!block.child(i).isLeaf) return true;
  return false;
};

function imageLineDecorations(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    blockImageLines(node, pos, decos);
    return holdsBlocks(node);
  });
  return DecorationSet.create(doc, decos);
}

// Only the textblocks an edit touched are read again, the rest mapped: a keystroke would
// otherwise walk the whole document. A step that moves nothing (an attribute set in place)
// has no range to go by, so it reads them all.
const RANGED = [ReplaceStep, ReplaceAroundStep, AddMarkStep, RemoveMarkStep];
function mapImageLines(tr: Transaction, old: DecorationSet): DecorationSet {
  if (!tr.steps.every((s) => RANGED.some((type) => s instanceof type))) return imageLineDecorations(tr.doc);
  const set = old.map(tr.mapping, tr.doc);
  const [range] = changedRanges(tr);
  if (!range) return set;
  const { doc } = tr, stale: Decoration[] = [], fresh: Decoration[] = [];
  doc.nodesBetween(Math.max(0, range.from - 1), Math.min(doc.content.size, range.to + 1), (node, pos) => {
    if (!node.isTextblock) return true;
    const end = pos + node.nodeSize;
    stale.push(...set.find(pos, end).filter((d) => d.from >= pos && d.to <= end));
    blockImageLines(node, pos, fresh);
    return holdsBlocks(node);
  });
  return set.remove(stale).add(doc, fresh);
}

function imageLinePlugin(): Plugin {
  return new Plugin({
    key: imageLineKey,
    state: {
      init: (_, state) => imageLineDecorations(state.doc),
      apply: (tr, old) => (tr.docChanged ? mapImageLines(tr, old) : old),
    },
    props: { decorations(state) { return imageLineKey.getState(state); } },
  });
}

// What a group of frames shows of its own: nothing, over its whole box (frameGroup.ts).
const CLEAR_SRC = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const WAITING_SRC = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none"><rect width="1" height="1" fill="#e5e7eb"/></svg>')}`;

// Node view: a bounding-box wrapper (reserves the rotated footprint for text flow)
// holds a centered, rotated "rotor" with the <img>, eight resize handles (corners
// aspect-locked, edges single-axis) and a rotate grip — all rotating with the image.
// A group of frames (frameGroup.ts) is this view over a clear picture of the group's box,
// placed and wrapped like one, with the members' own views in `contentDOM` over it.
export class ImageView {
  dom: HTMLElement;
  contentDOM: HTMLElement | null = null;
  private picked: HTMLElement | null = null;
  private rotor: HTMLElement;
  private img: HTMLImageElement;
  private badge: HTMLElement;
  private border: HTMLElement;
  private crop: HTMLElement;
  private node: PMNode;
  private editor: Editor;
  // Handed in with the node: editor.view is not there yet while a saved document builds.
  private view: EditorView;
  private getPos: () => number;
  // Live offsets while a free drag runs (cm), added to the node's own by offX/offY.
  private dragBy: { x: number; y: number } | null = null;
  private dragX = 0;
  private unwait: (() => void) | null = null;
  private unwaitKept: (() => void)[] = [];

  constructor(node: PMNode, editor: Editor, getPos: () => number, view: EditorView) {
    this.node = node;
    this.editor = editor;
    this.view = view;
    this.getPos = getPos;

    this.dom = document.createElement('span');
    this.dom.className = 'image-node';
    const group = node.type.name === 'frameGroup';
    if (group) {
      this.dom.classList.add('frame-group');
      this.contentDOM = document.createElement('span');
      this.contentDOM.className = 'frame-members';
    }

    this.rotor = document.createElement('span');
    this.rotor.className = 'image-rotor';

    this.img = document.createElement('img');
    this.showSrc();
    this.img.alt = (node.attrs.alt as string) ?? '';
    // Pasted/HTML images may arrive without dimensions; adopt their natural size
    // (capped to the text column) so every image is explicitly sized.
    this.img.onload = () => this.adoptNaturalSize();
    // Dragging an image live re-anchors it to the text position under the cursor so the
    // surrounding text reflows in real time — inline and floating alike.
    // A group's press may come from a member a first click does not reach (deferToGroup).
    if (group) this.dom.addEventListener('mousedown', (e) => { if (!this.contentDOM!.contains(e.target as globalThis.Node) || isGroupEvent(e)) this.startReposition(e); });
    else this.img.addEventListener('mousedown', e => this.startReposition(e as MouseEvent));
    // A chart reopens its dialog on a double-click (editor/chart.ts).
    this.img.addEventListener('dblclick', (e) => {
      if (!featureOn('charts') || !asChartData(this.node.attrs.chart) || refusesEdit()) return;
      e.preventDefault();
      openChartDialog(this.getPos());
    });
    this.crop = document.createElement('span');
    this.crop.className = 'image-crop';
    this.crop.appendChild(this.img);
    this.rotor.appendChild(this.crop);
    this.border = document.createElement('span');
    this.border.className = 'image-border';
    this.rotor.appendChild(this.border);
    this.applyCrop();
    this.applyColorMode();
    this.applyFlip();

    for (const cfg of HANDLES) {
      const h = document.createElement('span');
      h.className = `image-resize-handle image-resize-${cfg.k}`;
      h.addEventListener('mousedown', e => this.startResize(e as MouseEvent, cfg));
      this.rotor.appendChild(h);
    }
    const rot = document.createElement('span');
    rot.className = 'image-rotate-handle';
    rot.addEventListener('mousedown', e => this.startRotate(e as MouseEvent));
    this.rotor.appendChild(rot);

    this.dom.appendChild(this.rotor);
    if (this.contentDOM) this.dom.appendChild(this.contentDOM);

    // Live "Width … × Height …" readout shown while resizing (on the axis-aligned
    // wrapper so it stays upright even when the image is rotated).
    this.badge = document.createElement('span');
    this.badge.className = 'image-size-badge';
    this.dom.appendChild(this.badge);

    this.applyLayout(this.attrW(), this.attrH(), this.attrRot());
    this.applyWrap();
    // The frame is not in the document yet, so a sunk one has nothing to measure against.
    requestAnimationFrame(() => this.sinkToOffset());
  }

  private showBadge(w: number, h: number): void {
    const len = (px: number) => formatLength((px * 2.54) / 96, true);
    this.badge.textContent = `${t().image.width} ${len(w)} × ${t().image.height} ${len(h)}`;
    this.badge.style.display = 'block';
  }

  private attrW(): number | null { const w = this.node.attrs.width; return typeof w === 'number' ? w : null; }
  private attrH(): number | null { const h = this.node.attrs.height; return typeof h === 'number' ? h : null; }
  private attrRot(): number { return this.contentDOM ? 0 : (this.node.attrs.rotation as number) || 0; }
  private attrWrap(): WrapMode { const w = this.node.attrs.wrap; return w === 'left' || w === 'right' || w === 'topBottom' || w === 'through' ? w : 'inline'; }
  // The wrapper's reserved (rotated) width, which applyLayout has just written.
  private boxWidth(): number { return parseFloat(this.dom.style.width) || this.attrW() || 0; }
  // The frame's offsets, carrying a running drag. Without one the attr passes through
  // as it stands: null means "no offset stated", which places the frame flush.
  private offX(): unknown { return this.dragBy ? this.dragX + this.dragBy.x : this.node.attrs.wrapOffset; }
  private offY(): unknown { const v = this.node.attrs.wrapOffsetY; return this.dragBy ? (typeof v === 'number' ? v : 0) + this.dragBy.y : v; }
  // A frame out of the flow is placed by those offsets alone, so it is dragged by them.
  private isFree(): boolean { return this.attrWrap() === 'through' || typeof this.node.attrs.anchorPage === 'number' || this.inZone(); }
  // Any frame of a zone's own that is not in its line is out of the zone's text flow.
  private inZone(): boolean {
    return this.attrWrap() !== 'inline' && !!(this.view.dom as HTMLElement).closest('.hf-zone');
  }
  // A zone's frame set against the page or its body text is out of the zone's flow: the
  // layer places it there and moves the body clear of it (HeaderFooterLayer).
  private pastZone(): boolean {
    const a = this.node.attrs;
    return this.attrWrap() !== 'inline' && (a.wrapFromBody === true || a.wrapFromPage === true)
      && !!(this.view.dom as HTMLElement).closest('.hf-zone');
  }

  // Size the rotor to w×h, rotate it about its centre, and grow the axis-aligned
  // wrapper to the rotated bounding box so the line reserves the right space.
  private applyLayout(w: number | null, h: number | null, deg: number): void {
    if (w && h) {
      this.rotor.style.width = `${w}px`;
      this.rotor.style.height = `${h}px`;
      // Out of the flow the offsets place the unrotated box, as both formats do.
      const rad = this.isFree() ? 0 : (deg * Math.PI) / 180;
      const bw = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
      const bh = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
      this.dom.style.width = `${bw}px`;
      this.dom.style.height = `${bh}px`;
      this.dom.style.setProperty('--frame-w', frameReach(bw, this.attrWrap() === 'inline' ? null : this.offX()));
      // The line aligns the frame's margin box, as LibreOffice does (probed with from-top).
      const g = wrapGap(this.node.attrs.wrapDist);
      this.dom.style.verticalAlign =
        inlineVerticalAlign(this.node.attrs.vAlign, bh + cmToPx(g.top + g.bottom), this.node.attrs.wrapOffsetY);
      // A frame alone on its line is the whole line, so where it sits against a baseline
      // no longer means anything — except an offset, which still lengthens the line.
      this.dom.dataset.vAlign = String(this.node.attrs.vAlign ?? '');
    } else {
      this.rotor.style.width = '';
      this.rotor.style.height = '';
      this.dom.style.width = '';
      this.dom.style.height = '';
      this.dom.style.verticalAlign = '';
    }
    this.rotor.style.transform = `translate(-50%, -50%) rotate(${deg}deg)`;
    this.dress(w, h);
  }

  // The outline, soft edge and glow a DOCX gives the picture; the line and the shadow follow
  // the outline then, in place of the frame's own.
  private dress(w = this.attrW(), h = this.attrH()): void {
    if (this.contentDOM) return;
    const a = this.node.attrs;
    const look = dressPicture(this.img, a, w, h, this.attrRot(), () => this.dress());
    const outlined = !!look && 'outlined' in look.dataset;
    this.crop.style.overflow = look ? 'visible' : '';
    this.crop.style.boxShadow = outlined ? '' : pictureShadowCss(asPictureShadow(a.shadow), this.attrRot());
    this.border.style.display = !outlined && asPictureBorder(a.border) ? '' : 'none';
  }

  // Float the wrapper per wrap mode so text flows beside it at its anchor paragraph
  // (left/right) or only above/below it (topBottom). The live re-anchor drag keeps it
  // where the text is.
  private applyWrap(): void {
    const d = this.dom;
    const wrap = this.attrWrap();
    // Mirrors renderHTML's data-wrap, so one selector reaches a floating frame in the
    // live view and in generated static HTML alike.
    if (wrap === 'inline') delete d.dataset.wrap; else d.dataset.wrap = wrap;
    d.style.float = '';
    d.style.display = drawnLook('image', this.node.attrs).hidden ? 'none' : '';
    d.style.clear = '';
    d.style.margin = '';
    d.style.shapeOutside = '';
    delete d.dataset.sinkGap;
    delete d.dataset.sinkY;
    delete d.dataset.gapTop;
    d.style.position = '';
    d.style.zIndex = '';
    d.style.top = '';
    d.style.left = '';
    this.rotor.style.top = '';
    clearPagePlace(d);
    const a = this.node.attrs;
    markX(d, a, !!this.dragBy);
    if (typeof a.anchorPage === 'number' && a.anchorPage > 0) {
      this.applyPageAnchor(a.anchorPage);
      return;
    }
    delete d.dataset.anchorPage;
    const edge = wrap === 'topBottom' ? (a.wrapAlign === 'left' || a.wrapAlign === 'right' ? a.wrapAlign : 'center') : wrap === 'right' ? 'right' : 'left';
    if (wrap !== 'through' && this.pastZone()) {
      applyRunThrough(d, this.offX(), this.offY(), true, a.wrapFromPage === true, a.wrapFromBody === true, a.zIndex);
      setAcross(d, edge, this.offX(), this.boxWidth());
      return;
    }
    if (wrap !== 'through' && this.inZone()) {
      runInZone(this.view, d, edge, this.offX(), this.offY(), a.wrapDist, a.zIndex);
      return;
    }
    if (wrap === 'through') {
      applyRunThrough(d, this.offX(), this.offY(), a.inFront === true, a.wrapFromPage === true, a.wrapFromBody === true, a.zIndex, a.wrapFromCarrier === true);
      // Deferred like sinkToOffset: the frame has to be laid out before its own page
      // can be read off the grid. Its column only needs it in the document, so a frame
      // already there (a drag, an edit) lands at once instead of a frame late.
      if (!a.wrapFromPage && !a.wrapFromBody && d.isConnected) placeInColumn(this.view, d);
      else placeFrameSoon(this.view, d);
      return;
    }
    if (wrap === 'left' || wrap === 'right') {
      d.style.float = wrap;
      d.style.margin = frameMargins(wrap, a.wrapOffset, this.boxWidth(), null, a.wrapDist);
      unstackFloat(d, wrap, a.wrapOffset, a.wrapDist);
      this.sinkToOffset();
    } else if (wrap === 'topBottom' && (a.wrapAlign === 'left' || a.wrapAlign === 'right')) {
      // Sharing its band with the frame set against the other end (the importers only
      // keep wrapAlign for such a pair): each floats to its own side, so both fit.
      d.style.float = a.wrapAlign;
      d.style.clear = a.wrapAlign;
      d.style.margin = frameMargins(wrap, null, 0, a.wrapOffsetY, a.wrapDist);
      this.sinkToOffset();
    } else if (wrap === 'topBottom') {
      // A full-width float (not display:block — which on an inline atom node view
      // disrupts ProseMirror's view + page-break spacer widgets): text can only flow
      // above/below it. applyLayout reset the width to the box; widen to the column here.
      d.style.float = 'left';
      d.style.clear = 'both';
      d.style.width = '100%';
      d.style.margin = frameMargins(wrap, null, 0, a.wrapOffsetY, a.wrapDist);
      this.sinkToOffset();
    } else d.style.margin = inlineMargin(a.wrapDist);
    // The wrapper spans the column, so the picture's own x is the rotor's place in it
    // (the rotor is centred by CSS); every other mode positions the wrapper itself.
    const x = wrap === 'topBottom' && !a.wrapAlign ? a.wrapOffset : null;
    this.rotor.style.left = typeof x === 'number'
      ? `${Math.round(cmToPx(x)) + (parseFloat(this.rotor.style.width) || 0) / 2}px` : '';
  }

  // Placed from its page's top-left corner, behind the text like the header layer's page
  // background — unless the file's own run-through says otherwise (inFront). Its paragraph
  // collapses to nothing (editor.css), so it takes no flow space either way. Both corners
  // come from the grid: a section on its own paper makes the pages differ in height, and
  // a page narrower than the sheet is centred in it rather than starting at its edge.
  private applyPageAnchor(page: number): void {
    const d = this.dom;
    d.dataset.anchorPage = String(page);
    const px = (cm: unknown) => Math.round(cmToPx(typeof cm === 'number' ? cm : 0));
    d.style.position = 'absolute';
    d.style.zIndex = stackZ(this.node.attrs.inFront === true, this.node.attrs.zIndex, true);
    const grid = readVerticalMargins(this.view.dom as HTMLElement).grid;
    d.style.left = `${grid.leftOf(page) + px(this.offX())}px`;
    d.style.top = `${grid.topOf(page) + px(this.offY())}px`;
  }

  // Only a frame in its text's flow sinks; one placed by its offsets (page, run-through) has no flow top.
  private sinkToOffset(): void {
    if (this.isFree() || this.attrWrap() === 'inline' || this.pastZone()) return;
    const turn = ((parseFloat(this.dom.style.height) || 0) - (parseFloat(this.rotor.style.height) || 0)) / 2;
    sinkFrame(this.view, this.dom, { ...this.node.attrs, wrap: this.attrWrap() }, turn);
  }

  // Drag an image to re-anchor it live to the text position under the cursor (text
  // reflows in real time, throttled): a float re-anchors on a line change, an inline
  // image to the exact character. Every move is recorded, grouped into one undo step: a
  // move left out of the history was rebased under the first, and undo kept both copies.
  // The press selects the image, as it does a shape, so its frame shows while it moves.
  private startReposition(event: MouseEvent): void {
    if (!this.editor.isEditable) return;
    const pos = this.getPos();
    if (typeof pos === 'number' && deferToGroup(this.view, pos, event)) return;
    if (typeof pos === 'number' && shiftPickFrame(this.view, pos, event)) return;
    const sel = this.view.state.selection;
    const together = typeof pos === 'number' && sel instanceof FrameSelection && sel.positions.includes(pos);
    // The right button opens the menu of all the frames picked together.
    if (together && event.button === 2) { event.preventDefault(); return; }
    if (together && this.isFree()) {
      takeFocus(this.view);
      startGroupMove(event, this.view, this.dom, pos, this.node.attrs, (by) => { this.dragBy = by; this.applyWrap(); });
      return;
    }
    if (typeof pos === 'number') this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos)));
    takeFocus(this.view);
    if (this.isFree()) { this.startFreeDrag(event); return; }
    event.preventDefault();
    event.stopPropagation();
    const view = this.view;
    const origPos = this.getPos();
    if (typeof origPos !== 'number') return;
    const win = this.dom.ownerDocument.defaultView ?? window;

    let curPos = origPos;
    let firstMove = true;
    // A copying drag leaves the original and moves a copy, made on the first move.
    let copy = dragCopies(event);
    const group = {}; // history merges transactions sharing a composition value
    let raf = 0;
    let lastX = event.clientX;
    let lastY = event.clientY;
    // Its middle at the press: the drop is counted from here, wherever it is re-anchored.
    const rotor = this.dom.querySelector('.image-rotor')?.getBoundingClientRect();

    const lineTop = (pos: number): number | null => {
      try { return coordsAt(view, pos).top; } catch { return null; }
    };

    // Re-anchor the image at the exact text position under the cursor (so it follows
    // line by line, not paragraph by paragraph), but only when the cursor's line differs
    // from the image's current line — a float won't move within a line, so skip churn.
    const step = (): void => {
      raf = 0;
      const found = view.posAtCoords({ left: lastX, top: lastY });
      if (!found) return;
      const target = found.pos;
      if (target === curPos || target === curPos + 1) return;
      const $t = view.state.doc.resolve(target);
      if (!$t.parent.isTextblock) return;
      // A float can't move within a line — skip re-anchoring until the cursor's line
      // changes; an inline image follows the cursor to the exact position.
      if (this.attrWrap() !== 'inline') {
        const curY = lineTop(curPos);
        const tgtY = lineTop(target);
        if (curY != null && tgtY != null && Math.abs(curY - tgtY) < 6) return;
      }
      const node = view.state.doc.nodeAt(curPos);
      if (!node || node.type !== this.node.type) return;
      try {
        const tr = view.state.tr;
        if (!copy) tr.delete(curPos, curPos + node.nodeSize);
        const ip = tr.mapping.map(target);
        // A float goes to the line it is dropped on: an offset from its old paragraph's
        // top would hold it there, and one counted from the page says nothing without it.
        const a = node.attrs, placed = this.attrWrap() !== 'inline' && (a.wrapOffsetY != null || a.wrapFromPage || a.wrapFromBody);
        tr.insert(ip, placed ? node.type.create({ ...a, wrapOffsetY: null, wrapFromPage: false, wrapFromBody: false, wrapFromCarrier: false }, node.content, node.marks) : node);
        tr.setSelection(NodeSelection.create(tr.doc, ip));
        tr.setMeta('composition', group);
        if (firstMove) closeGroup(tr);
        view.dispatch(tr);
        curPos = ip;
        firstMove = false;
        copy = false;
      } catch { /* target can't hold an inline image — ignore */ }
    };

    const move = (e: MouseEvent): void => {
      if (!e.buttons) { finish(); return; }
      lastX = e.clientX;
      lastY = e.clientY;
      if (!raf) raf = win.requestAnimationFrame(step);
    };
    // A release before the pending frame still drops the image where the pointer was last.
    const finish = (): void => {
      if (raf) { win.cancelAnimationFrame(raf); step(); }
      // Its place across the column follows the pointer too, set once on the release.
      const node = view.state.doc.nodeAt(curPos);
      const dx = lastX - event.clientX;
      const across = node?.type.name === 'image' && rotor ? floatAcross(view, curPos, node, rotor.left + rotor.width / 2 + dx, dx, lastY - event.clientY) : null;
      if (across) {
        const tr = atomAttrTr(view.state, curPos, { ...node!.attrs, ...across }).setMeta('composition', group);
        if (firstMove) closeGroup(tr);
        view.dispatch(tr);
      }
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', finish);
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', finish);
  }

  // A frame out of the flow moves by its own offsets instead of re-anchoring: nothing
  // wraps around it, so there is no text position to follow.
  private startFreeDrag(event: MouseEvent): void {
    this.dragX = freeDragX(this.view, this.dom, this.node.attrs.wrapOffset);
    const copy = dragCopies(event);
    startFreeMove(event, this.dom, { ...this.node.attrs, wrapOffset: this.dragX }, by => { this.dragBy = by; this.applyWrap(); },
      offsets => {
        const pos = this.getPos();
        if (offsets && typeof pos === 'number') this.view.dispatch(freeMoveTr(this.view.state, pos, offsets, copy));
      });
  }

  // A session key whose picture has not arrived shows a grey box of the picture's size,
  // so nothing reflows, until it comes.
  private showSrc(): void {
    this.unwait?.();
    this.unwait = null;
    const shown = shownSrc(this.node.attrs.src);
    const waiting = shown.startsWith(IDB_SRC);
    this.dom.classList.toggle('image-waiting', waiting);
    const url = this.contentDOM ? CLEAR_SRC : waiting ? WAITING_SRC : shown;
    if (this.img.getAttribute('src') !== url) this.img.src = url;
    if (waiting) this.unwait = awaitImage(shown.slice(IDB_SRC.length), () => { this.unwait = null; this.showSrc(); }, this.dom);
    // The file's own bytes behind it are asked for as well, so a save or a kept copy has them.
    // So are a chart's large parts (its workbook), named by key alike.
    for (const off of this.unwaitKept) off();
    this.unwaitKept = [];
    mapSrcs({ original: this.node.attrs.original, object: this.node.attrs.object, docxDrawing: this.node.attrs.docxDrawing }, (v) => {
      if (shownSrc(v).startsWith(IDB_SRC)) this.unwaitKept.push(awaitImage(v.slice(IDB_SRC.length), () => {}, this.dom));
      return v;
    });
  }

  destroy(): void {
    this.unwait?.();
    for (const off of this.unwaitKept) off();
    pickFrame(this.picked, false);
  }

  private adoptNaturalSize(): void {
    if (this.attrW() != null && this.attrH() != null || this.dom.classList.contains('image-waiting')) return;
    const nw = this.img.naturalWidth;
    const nh = this.img.naturalHeight;
    if (!nw || !nh) return;
    const maxW = this.boxMaxWidth();
    let w = nw;
    let h = nh;
    if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
    this.commit({ width: Math.round(w), height: Math.round(h) });
  }

  private boxMaxWidth(): number { return frameRoomPx(this.dom); }

  private commit(attrs: Record<string, unknown>): void {
    const pos = this.getPos();
    if (typeof pos !== 'number') return;
    this.view.dispatch(atomAttrTr(this.editor.state, pos, { ...this.node.attrs, ...attrs }));
  }

  private startResize(event: MouseEvent, cfg: typeof HANDLES[number]): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.editor.isEditable) return;

    const startW = this.rotor.offsetWidth;
    const startH = this.rotor.offsetHeight;
    if (!startW || !startH) return;
    if (this.dom.classList.contains('image-cropping')) { this.startCrop(event, cfg, startW, startH); return; }
    const aspect = startW / startH;
    const deg = this.attrRot();
    const th = (deg * Math.PI) / 180;
    const cosT = Math.cos(th);
    const sinT = Math.sin(th);
    // The wrapper is axis-aligned, so its scaled/unscaled width ratio is the zoom.
    const zoom = this.dom.getBoundingClientRect().width / this.dom.offsetWidth || 1;
    const maxW = this.boxMaxWidth();
    const maxH = pageContentHeightPx(this.dom);
    const sx = event.clientX;
    const sy = event.clientY;
    const win = this.dom.ownerDocument.defaultView ?? window;
    let lastW = startW;
    let lastH = startH;
    let moved = false;

    const move = (e: MouseEvent): void => {
      if (!e.buttons) { finish(); return; }
      // Un-rotate the screen delta onto the image's own axes so handles track the
      // pointer at any rotation.
      const dx = (e.clientX - sx) / zoom;
      const dy = (e.clientY - sy) / zoom;
      const lx = dx * cosT + dy * sinT;
      const ly = -dx * sinT + dy * cosT;
      if (cfg.aspect) {
        let w = clamp(startW + cfg.x * lx, MIN_SIZE_PX, maxW);
        let h = w / aspect;
        if (h > maxH) { h = maxH; w = h * aspect; }
        lastW = Math.round(w);
        lastH = Math.round(h);
      } else {
        if (cfg.x) lastW = Math.round(clamp(startW + cfg.x * lx, MIN_SIZE_PX, maxW));
        if (cfg.y) lastH = Math.round(clamp(startH + cfg.y * ly, MIN_SIZE_PX, maxH));
      }
      moved = true;
      this.applyLayout(lastW, lastH, deg);
      this.applyWrap();
      this.showBadge(lastW, lastH);
    };
    const finish = (): void => {
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', finish);
      this.badge.style.display = 'none';
      if (moved) this.commit({ width: lastW, height: lastH });
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', finish);
  }

  // In crop mode a handle moves its edge over the picture, which keeps its scale and place:
  // the share cut off that side follows, and the frame grows or shrinks with the kept part.
  private startCrop(event: MouseEvent, cfg: typeof HANDLES[number], startW: number, startH: number): void {
    const c0 = cropOf(this.node.attrs.crop) ?? { l: 0, t: 0, r: 0, b: 0 };
    const fullW = startW / (1 - c0.l - c0.r), fullH = startH / (1 - c0.t - c0.b);
    const th = (this.attrRot() * Math.PI) / 180;
    const zoom = this.dom.getBoundingClientRect().width / this.dom.offsetWidth || 1;
    const sx = event.clientX, sy = event.clientY;
    const win = this.dom.ownerDocument.defaultView ?? window;
    let last: { crop: Crop | null; width: number; height: number; wrapOffset?: number; wrapOffsetY?: number } | null = null;
    const x0 = freeDragX(this.view, this.dom, this.node.attrs.wrapOffset);
    // A side's share moves by the drag, from none to what leaves the other side and a handle's room.
    const share = (from: number, by: number, other: number, full: number) => clamp(from + by / full, 0, 1 - other - MIN_SIZE_PX / full);
    const move = (e: MouseEvent): void => {
      if (!e.buttons) { finish(); return; }
      const dx = (e.clientX - sx) / zoom, dy = (e.clientY - sy) / zoom;
      const lx = dx * Math.cos(th) + dy * Math.sin(th), ly = -dx * Math.sin(th) + dy * Math.cos(th);
      const c = { ...c0 };
      if (cfg.x < 0) c.l = share(c0.l, lx, c0.r, fullW);
      if (cfg.x > 0) c.r = share(c0.r, -lx, c0.l, fullW);
      if (cfg.y < 0) c.t = share(c0.t, ly, c0.b, fullH);
      if (cfg.y > 0) c.b = share(c0.b, -ly, c0.t, fullH);
      const crop = cropOf(c), width = framePx(fullW * (1 - c.l - c.r)), height = framePx(fullH * (1 - c.t - c.b));
      const pos = this.getPos();
      // The kept part stays put: the offsets follow the cut edge (cropOffsets), shown meanwhile as a shift.
      const offsets = typeof pos === 'number' ? cropOffsets(this.view, pos, crop, width, height, x0) : {};
      last = { crop, width, height, ...offsets };
      this.applyCrop(crop);
      this.applyLayout(width, height, this.attrRot());
      this.applyWrap();
      const a = this.node.attrs, px = (v: number | undefined, from: unknown) => (v == null ? 0 : cmToPx(v - (typeof from === 'number' ? from : 0)));
      const sx0 = offsets.wrapOffset == null ? 0 : px(offsets.wrapOffset, x0), sy0 = px(offsets.wrapOffsetY, a.wrapOffsetY);
      this.dom.style.translate = sx0 || sy0 ? `${sx0}px ${sy0}px` : '';
    };
    const finish = (): void => {
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', finish);
      this.dom.style.translate = '';
      if (last) this.commit(last);
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', finish);
  }

  private startRotate(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.editor.isEditable) return;

    const w = this.rotor.offsetWidth;
    const h = this.rotor.offsetHeight;
    const rect = this.dom.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const win = this.dom.ownerDocument.defaultView ?? window;
    // A grip that stands below the frame (`.grip-below`) points the other way.
    const up = this.dom.classList.contains('grip-below') ? 270 : 90;
    let lastDeg = this.attrRot();
    let moved = false;

    const move = (e: MouseEvent): void => {
      if (!e.buttons) { finish(); return; }
      // Handle sits above centre, so 0° is straight up; Shift snaps to 15°.
      let ang = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI + up;
      if (e.shiftKey) ang = Math.round(ang / 15) * 15;
      lastDeg = ((Math.round(ang) % 360) + 360) % 360;
      moved = true;
      this.applyLayout(w, h, lastDeg);
      this.applyWrap();
    };
    const finish = (): void => {
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', finish);
      if (moved) this.commit({ rotation: lastDeg });
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', finish);
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    // The picture is drawn from the attrs alone: an unchanged attrs object is the
    // picture already on the page, and rewriting it costs a layout per picture.
    const drawn = node.attrs === this.node.attrs;
    this.node = node;
    if (drawn) return true;
    this.showSrc();
    this.img.alt = (node.attrs.alt as string) ?? '';
    this.applyLayout(this.attrW(), this.attrH(), this.attrRot());
    this.applyCrop();
    this.applyColorMode();
    this.applyFlip();
    this.applyWrap();
    return true;
  }

  // The kept part fills the frame: the picture is drawn that much larger and shifted,
  // and the crop box cuts off the rest (a box, not object-view-box: every engine and
  // the raster PDF's html2canvas clip an overflow).
  private applyCrop(crop: unknown = this.node.attrs.crop): void {
    const c = cropOf(crop);
    const s = this.img.style;
    const w = c ? 1 - c.l - c.r : 1, h = c ? 1 - c.t - c.b : 1;
    s.position = c ? 'relative' : '';
    s.width = c ? `${100 / w}%` : '';
    s.height = c ? `${100 / h}%` : '';
    s.left = c ? `${(-100 * c.l) / w}%` : '';
    s.top = c ? `${(-100 * c.t) / h}%` : '';
  }

  // The mirror flips the cropped picture inside the rotor, so the handles keep their places.
  private applyFlip(): void {
    this.crop.style.transform = flipCss(this.node.attrs);
  }

  // The colour mode and levels filter the picture; the outline straddles the frame's edge
  // and the shadow is the frame's, as both formats draw them (utils/pictureLook.ts).
  private applyColorMode(): void {
    const a = this.node.attrs;
    const mode = colorModeOf(a.colorMode);
    if (mode) this.img.dataset.colorMode = mode;
    else delete this.img.dataset.colorMode;
    const duotone = duotoneCss(drawnLook('image', a).duotone);
    duotoneDefs(duotone, this.dom.ownerDocument.body);
    this.img.style.filter = [pictureFilter(a), duotone].filter(Boolean).join(' ');
    const op = pictureOpacityCss(a);
    this.img.style.opacity = op == null ? '' : String(op);
    const b = asPictureBorder(a.border);
    const w = borderPx(b);
    const bs = this.border.style;
    bs.inset = `${-w / 2}px`;
    bs.border = b ? `${w}px ${b.dash === 'dot' ? 'dotted' : b.dash ? 'dashed' : 'solid'} ${b.color}` : '';
    this.dress();
  }

  selectNode(): void {
    this.dom.classList.add('image-selected');
    this.picked = pickFrame(this.dom);
  }

  deselectNode(): void {
    this.dom.classList.remove('image-selected');
    this.picked = pickFrame(this.picked, false);
  }

  ignoreMutation(m: MutationRecord | { type: 'selection'; target: globalThis.Node }): boolean {
    return !this.contentDOM || m.type === 'selection' || m.type === 'attributes' || !this.contentDOM.contains(m.target);
  }

  // Keep ProseMirror out of all mouse handling on the image: startReposition owns the
  // drag (live re-anchor) for inline and floating images alike, and the resize/rotate
  // handles own theirs. Non-mouse events (keyboard, etc.) pass through to PM.
  stopEvent(event: Event): boolean {
    if (this.contentDOM?.contains(event.target as globalThis.Node) && !isGroupEvent(event)) return false;
    return event.type.startsWith('mouse');
  }
}
