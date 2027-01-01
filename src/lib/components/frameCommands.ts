// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { refusesEdit } from '../collab/reading.svelte';
import type { Editor } from '@tiptap/core';
import { NodeSelection, type EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { findTextBox } from '../editor/extensions/textBox';
import { freeDragX, isPageless, readVerticalMargins } from '../editor/extensions/pageBreaks';
import { MIN_SIZE_PX, atomAttrTr, cropOf, cropOffsets, droppedFrameAttrs, floatFrom, frameOffsets, framePx, frameRoomPx, shownFloatY, pageContentHeightPx, wrapGap, wrapGapAttr, type WrapGap, type WrapMode } from '../editor/extensions/image';
import { landWrapped, landingAt, outlineOf } from '../editor/extensions/frameDrop';
import { groupRefusal } from '../editor/extensions/frameGroup';
import { FRAME_PLACED } from '../editor/frameOrder';
import { HeldNode } from '../editor/held';
import { closeGroup } from '../editor/undo';
import { recordChanges } from '../storage/trackChanges.svelte';
import { t } from '../i18n/i18n.svelte';
import { parseDecimal } from '../i18n/number';
import { lengthAttrs, parseLength, withUnit } from '../i18n/lengthUnit.svelte';
import { openMenu, toggleMenu } from './ribbon/menu.svelte';
import { changedPicture, readPictureOrTell, stillThere, takesPictures } from './pictureFile';
import { requestAltText } from './altTextState.svelte';
import { withoutDrawingSlots, withoutDuotone } from '../utils/docxDrawing';
import { boxHeads, isLineKind, isOpenOutline, isShapeKind, lineKindFor, pathHeadsFor, type PathHeads, type ShapeKind } from '../utils/shapes';

// Wrap, stacking and text gap of a picture or a shape, for the ribbon's frame tabs and
// the floating frame toolbars alike.

export type FrameKind = 'picture' | 'shape';

// A double-click on a selected frame: the ribbon opens its Format tab and takes the event;
// without a ribbon the frame toolbar opens its size or position menu.
export const OPEN_FRAME_PROPERTIES_EVENT = 'edentext-frame-properties';

export function openFrameProperties(editor: Editor | null, target: EventTarget | null): boolean {
  const sel = editor?.state.selection;
  if (!editor || !(sel instanceof NodeSelection) || !(target instanceof Node)) return false;
  const kind: FrameKind | null = sel.node.type.name === 'image' ? 'picture' : sel.node.type.name === 'textBox' ? 'shape' : null;
  if (!kind || !editor.view.nodeDOM(sel.from)?.contains(target) || refusesEdit()) return false;
  const e = new CustomEvent<FrameKind>(OPEN_FRAME_PROPERTIES_EVENT, { detail: kind, cancelable: true });
  const menu = kind === 'picture' ? 'picture-size' : 'shape-position';
  if (window.dispatchEvent(e) && openMenu() !== menu) toggleMenu(menu);
  return true;
}

// The two run-through entries are one mode, told apart by which side of the text the
// frame lands on — as in Word's layout options, whose "tight" no browser can draw.
export type WrapChoice = WrapMode | 'behind' | 'front';
export const WRAP_CHOICES: WrapChoice[] = ['inline', 'left', 'right', 'topBottom', 'behind', 'front'];

export function wrapChoice(wrap: WrapMode, inFront: boolean): WrapChoice {
  return wrap === 'through' ? (inFront ? 'front' : 'behind') : wrap;
}

const WRAP_KEY = { inline: 'wrapInline', left: 'wrapLeft', right: 'wrapRight', topBottom: 'wrapTopBottom', behind: 'wrapBehind', front: 'wrapFront' } as const;
/** A wrap choice's name; a side wrap names what stands at the side, a picture or a box. */
export function wrapLabel(kind: FrameKind, choice: WrapChoice): string {
  return (kind === 'picture' ? t().image : t().textBox)[wrapIcon(choice)];
}
/** A wrap choice's icon, named as its label's key. */
export function wrapIcon(choice: WrapChoice): (typeof WRAP_KEY)[keyof typeof WRAP_KEY] {
  return WRAP_KEY[choice as keyof typeof WRAP_KEY] ?? 'wrapTopBottom';
}

/** Picks a wrap mode for the selected frame. */
export function setFrameWrap(editor: Editor | null, kind: FrameKind, choice: WrapChoice, current: WrapMode): void {
  const sel = editor?.state.selection;
  const pos = !editor ? null : kind === 'picture' ? (sel instanceof NodeSelection ? sel.from : null) : findTextBox(editor.state)?.pos ?? null;
  const mode = wrapMode(choice), group = {}; // history merges transactions sharing a composition value
  const set = (place: Record<string, unknown> = {}) => {
    const chain = editor?.chain().focus().setMeta('composition', group).command(({ tr }) => { closeGroup(tr); return true; });
    if (kind === 'picture') chain?.setImageWrap(mode, choice === 'front', place).run();
    else chain?.setTextBoxAttrs({ wrap: mode, ...droppedFrameAttrs(mode, choice === 'front', current), ...place }).run();
  };
  if (pos == null) set(); else wrapInPlace(editor!.view, pos, choice, set, { group });
}

const wrapMode = (choice: WrapChoice): WrapMode => (choice === 'behind' || choice === 'front' ? 'through' : choice);

/** Has `set` give the frame at `pos` the wrap `choice` and its place: out of the line it stays where
 *  it shows, or as near as its text leaves room; one on the other side of a picked side goes to that
 *  edge. `atOnce`: no change a frame later. Its new position. */
export function wrapInPlace(view: EditorView, pos: number, choice: WrapChoice, set: (place?: Record<string, unknown>) => void, { group, atOnce = false }: { group?: object; atOnce?: boolean } = {}): number {
  const mode = wrapMode(choice), a = view.state.doc.nodeAt(pos)?.attrs, free = !!a && (a.wrap === 'through' || typeof a.anchorPage === 'number');
  const shown = a && (free || a.wrap !== mode) ? frameOffsets(view, pos) : null;
  // Of a header's or footer's own frames a side only names the edge it stands at.
  const zone = !!(view.dom as HTMLElement).closest('.hf-zone');
  if (!shown || mode === 'inline' || (mode === 'through' ? a!.wrap === 'through' : zone)) { set(); return pos; }
  const el = view.nodeDOM(pos) as HTMLElement;
  if (mode === 'through') {
    keepInPlace(view, pos, () => set({ wrapOffset: shown.x, wrapOffsetY: free ? shown.y : shownFloatY(view, el, 'paragraph') }), group, atOnce);
  } else if (!free) {
    const { wrapOffsetY, wrapFromPage, wrapFromBody } = a!, x = shown.x, half = (x < shown.room / 2) === (mode === 'left');
    set({ wrapOffset: mode === 'topBottom' || (half && x > 0 && x < shown.room) ? x : null, wrapOffsetY, wrapFromPage, wrapFromBody });
  } else if (recordChanges()) {
    // Recorded, the frame keeps its anchor: one change to track, no move.
    const r = outlineOf(el).getBoundingClientRect(), land = landingAt(view, pos, r, true, { picked: mode, here: true });
    set(land ? { wrapOffset: land.attrs.wrapOffset, wrapOffsetY: land.attrs.wrapOffsetY } : {});
  } else {
    // The paragraph of its own a page-placed picture has took no room (setFrameAnchor); a tool's
    // paragraph numbers need it.
    return landWrapped(view, pos, mode, set, group, !atOnce && typeof a!.anchorPage === 'number');
  }
  return pos;
}

// Over or under the other free frames; only those overlap, so a frame in the flow has none.
export const ORDERS = ['forward', 'backward', 'front', 'back'] as const;
export type FrameOrder = (typeof ORDERS)[number];
export const ORDER_LABEL: Record<FrameOrder, () => string> = {
  forward: () => t().image.orderForward,
  backward: () => t().image.orderBackward,
  front: () => t().image.orderFront,
  back: () => t().image.orderBack,
};
export const ORDER_ICON = { forward: 'orderForward', backward: 'orderBackward', front: 'orderFront', back: 'orderBack' } as const;

// Bring Forward's and Send Backward's menus: a step, the layer's end, then over or under
// the text, which is the wrap's in-front or behind mode.
export type LayerStep = FrameOrder | 'textFront' | 'textBehind';
export const LAYER_MENUS = { forward: ['forward', 'front', 'textFront'], backward: ['backward', 'back', 'textBehind'] } as const;
export const LAYER_LABEL: Record<LayerStep, () => string> = {
  ...ORDER_LABEL, textFront: () => t().image.orderTextFront, textBehind: () => t().image.orderTextBehind,
};
export const LAYER_ICON = { ...ORDER_ICON, forward: 'layerForward', backward: 'layerBackward', textFront: 'wrapFront', textBehind: 'wrapBehind' } as const;

/** Which steps would change the selected frame; over or under the text only where it is not already. */
export function layerSteps(editor: Editor | null): Record<LayerStep, boolean> {
  const f = selectedFrame(editor);
  const choice = f ? wrapChoice(f.node.attrs.wrap as WrapMode, f.node.attrs.inFront === true) : null;
  const can = (o: FrameOrder) => !!editor && editor.can().restackFrame(o);
  return { forward: can('forward'), backward: can('backward'), front: can('front'), back: can('back'), textFront: !!f && choice !== 'front', textBehind: !!f && choice !== 'behind' };
}

export function applyLayerStep(editor: Editor | null, kind: FrameKind, step: LayerStep): void {
  if (step === 'textFront' || step === 'textBehind') {
    const f = selectedFrame(editor);
    if (f) setFrameWrap(editor, kind, step === 'textFront' ? 'front' : 'behind', f.node.attrs.wrap as WrapMode);
  } else editor?.chain().focus().restackFrame(step).run();
}

// Align ▸ for several selected frames (frameSelection.ts): six alignments, then the two spreads.
export const ARRANGES = ['left', 'center', 'right', 'top', 'middle', 'bottom', 'horizontal', 'vertical'] as const;
export type FrameArrange = (typeof ARRANGES)[number];
export const ARRANGE_LABEL: Record<FrameArrange, () => string> = {
  left: () => t().image.alignLeft,
  center: () => t().image.alignCenter,
  right: () => t().image.alignRight,
  top: () => t().image.alignTop,
  middle: () => t().image.alignMiddle,
  bottom: () => t().image.alignBottom,
  horizontal: () => t().image.distributeHorizontally,
  vertical: () => t().image.distributeVertically,
};

// The space the frame keeps to the text, per side: only a frame the text wraps has one.
export const GAP_SIDES: (keyof WrapGap)[] = ['top', 'bottom', 'left', 'right'];
export const GAP_LABEL: Record<keyof WrapGap, () => string> = {
  top: () => t().image.gapTop,
  bottom: () => t().image.gapBottom,
  left: () => t().image.gapLeft,
  right: () => t().image.gapRight,
};

export function hasWrapGap(wrap: WrapMode): boolean {
  return wrap !== 'inline' && wrap !== 'through';
}

// A field in the wrap, crop and position menus (toolbar/MenuFields.svelte): a number field,
// or a list with `options` ([value, label]); `hint` says why it is `disabled`.
export type MenuField = {
  cmd: string; label: string; value: number | string; step?: number | string; min?: number | string; max?: number | string;
  options?: [string, string][]; disabled?: boolean; hint?: string; set: (raw: string) => void;
};

// The four sides in two columns: top over bottom, then left over right.
const GRID_SIDES = ['top', 'left', 'bottom', 'right'] as const;
export function gapFields(editor: Editor | null, kind: FrameKind, wrapDist: unknown): MenuField[] {
  const g = wrapGap(wrapDist);
  return GRID_SIDES.map((side) => ({
    cmd: `wrapGap-${side}`,
    label: withUnit(t().toolbarExpanded.hfField(GAP_LABEL[side]())),
    ...lengthAttrs(g[side], 0, 10),
    set: (raw: string) => setFrameGap(editor, kind, wrapDist, side, raw),
  }));
}

export function setFrameGap(editor: Editor | null, kind: FrameKind, wrapDist: unknown, side: keyof WrapGap, raw: string): void {
  const v = parseLength(raw);
  if (isNaN(v)) return;
  const next = wrapGapAttr({ ...wrapGap(wrapDist), [side]: Math.max(0, Math.min(10, v)) });
  if (kind === 'picture') editor?.chain().focus().setImageAttrs({ wrapDist: next }).run();
  else editor?.chain().focus().setTextBoxAttrs({ wrapDist: next }).run();
}

// The selected picture's attrs for the size, crop and replace controls, or null.
export function selectedPicture(editor: Editor | null): Record<string, unknown> | null {
  const sel = editor?.state.selection;
  return sel instanceof NodeSelection && sel.node.type.name === 'image' ? sel.node.attrs : null;
}

const PX_PER_CM = 96 / 2.54;
export const pictureCm = (px: unknown): number => (typeof px === 'number' ? Math.round((px / PX_PER_CM) * 100) / 100 : 0);

/** One side typed as a length; with `keep` the other follows at the frame's ratio. */
export function setPictureSize(editor: Editor | null, side: 'width' | 'height', raw: string, keep: boolean): void {
  const a = selectedPicture(editor), cm = parseLength(raw);
  const w = a?.width, h = a?.height;
  if (isNaN(cm) || typeof w !== 'number' || typeof h !== 'number') return;
  const px = framePx(Math.max(MIN_SIZE_PX, Math.min(200, cm) * PX_PER_CM));
  const other = framePx(Math.max(MIN_SIZE_PX, side === 'width' ? (h * px) / w : (w * px) / h));
  const next = side === 'width' ? { width: px, height: keep ? other : h } : { height: px, width: keep ? other : w };
  editor?.chain().focus().setImageAttrs(next).run();
}

// The selected picture's node view and the size its own pixels give the part a crop keeps, at 96dpi.
function pictureNatural(editor: Editor | null, crop: unknown): { dom: HTMLElement; w: number; h: number } | null {
  const dom = editor && selectedPicture(editor) ? editor.view.nodeDOM(editor.state.selection.from) : null;
  const img = dom instanceof HTMLElement ? dom.querySelector('img') : null;
  if (!img?.naturalWidth || !img.naturalHeight) return null;
  const c = cropOf(crop) ?? { l: 0, t: 0, r: 0, b: 0 };
  return { dom: dom as HTMLElement, w: img.naturalWidth * (1 - c.l - c.r), h: img.naturalHeight * (1 - c.t - c.b) };
}

// That size fitted to the cell, box or column, as an inserted picture is.
function originalSize(editor: Editor | null, crop: unknown): { width: number; height: number } | null {
  const n = pictureNatural(editor, crop);
  if (!n) return null;
  const fit = Math.min(1, frameRoomPx(n.dom) / n.w, pageContentHeightPx(n.dom) / n.h);
  return { width: Math.max(MIN_SIZE_PX, Math.round(n.w * fit)), height: Math.max(MIN_SIZE_PX, Math.round(n.h * fit)) };
}

/** The width as a share of the picture's own size, in percent, as both word processors scale. */
export function pictureScale(editor: Editor | null): number | null {
  const a = selectedPicture(editor), n = pictureNatural(editor, a?.crop);
  return n && typeof a?.width === 'number' ? Math.round((a.width / n.w) * 1000) / 10 : null;
}
export function setPictureScale(editor: Editor | null, raw: string): void {
  const pct = parseDecimal(raw), n = pictureNatural(editor, selectedPicture(editor)?.crop);
  if (isNaN(pct) || pct <= 0 || !n) return;
  const f = Math.min(pct, 1000) / 100;
  editor?.chain().focus().setImageAttrs({ width: framePx(Math.max(MIN_SIZE_PX, n.w * f)), height: framePx(Math.max(MIN_SIZE_PX, n.h * f)) }).run();
}

/** Back to the picture as its file has it: no crop, turn, mirror or effect. `withSize` also
 *  restores its own size; without, it keeps its width and an uncropped one its file's ratio. */
export function resetPicture(editor: Editor | null, withSize = false): void {
  const pic = selectedPicture(editor), n = pictureNatural(editor, null);
  if (!pic) return;
  const size = withSize ? originalSize(editor, null)
    : cropOf(pic.crop) && n && typeof pic.width === 'number' ? { height: framePx(Math.max(MIN_SIZE_PX, (pic.width * n.h) / n.w)) } : null;
  editor?.chain().focus().setImageAttrs({
    crop: null, rotation: 0, flipH: false, flipV: false, colorMode: null,
    border: null, opacity: null, brightness: null, contrast: null, shadow: null, ...size,
    ...(pic.docxDrawing ? { docxDrawing: withoutDrawingSlots(withoutDuotone(pic.docxDrawing), 'geom', 'effect', 'effectExtent', 'three', 'ln', 'place') } : {}),
  }).run();
}

/** Another file in the same frame (`changedPicture`), wherever the selection is once it is read. */
export async function replacePicture(editor: Editor | null, file: File | undefined): Promise<void> {
  if (!editor || !file || !selectedPicture(editor) || !takesPictures(editor)) return;
  const held = new HeldNode(editor, editor.state.selection.from);
  try {
    const pic = await stillThere(editor, readPictureOrTell(file));
    const at = pic && takesPictures(editor) ? held.take() : null;
    if (!pic || at === null) return;
    const { state, view } = editor;
    view.dispatch(atomAttrTr(state, at, changedPicture(state.doc.nodeAt(at)!.attrs, pic, file.name)));
    if (selectedPicture(editor)) view.focus();
  } finally { held.release(); }
}

// The share cut off each side, typed in percent of the picture; the frame shrinks or grows
// with the kept part, so the picture keeps its scale, as both word processors crop.
export const CROP_SIDES = [['t', 'top'], ['b', 'bottom'], ['l', 'left'], ['r', 'right']] as const;
// The crop per side in percent of the picture, for the Crop menu of both chromes.
export function cropFields(editor: Editor | null, pic: Record<string, unknown> | null): MenuField[] {
  const c = cropOf(pic?.crop) ?? { l: 0, t: 0, r: 0, b: 0 };
  return GRID_SIDES.map((name) => CROP_SIDES.find((s) => s[1] === name)!).map(([key, name]) => ({
    cmd: `crop-${name}`,
    label: GAP_LABEL[name](),
    value: pic ? Math.round(c[key] * 1000) / 10 : '',
    step: 1, min: 0, max: 90,
    set: (raw: string) => setPictureCrop(editor, key, raw),
  }));
}
export function setPictureCrop(editor: Editor | null, side: 'l' | 't' | 'r' | 'b', raw: string): void {
  const a = selectedPicture(editor), pct = parseDecimal(raw);
  const w = a?.width, h = a?.height;
  if (isNaN(pct) || typeof w !== 'number' || typeof h !== 'number') return;
  const c = cropOf(a!.crop) ?? { l: 0, t: 0, r: 0, b: 0 };
  const n = { ...c, [side]: Math.max(0, Math.min(90, pct)) / 100 };
  if (n.l + n.r > 0.95 || n.t + n.b > 0.95) return;
  const crop = cropOf(n);
  const width = framePx(Math.max(MIN_SIZE_PX, (w * (1 - n.l - n.r)) / (1 - c.l - c.r)));
  const height = framePx(Math.max(MIN_SIZE_PX, (h * (1 - n.t - n.b)) / (1 - c.t - c.b)));
  // The kept part stays where it stood: a placed picture's offsets follow the cut edge.
  const offsets = cropOffsets(editor!.view, editor!.state.selection.from, crop, width, height);
  editor?.chain().focus().setImageAttrs({ crop, width, height, ...offsets }).run();
}

// Turning and mirroring a picture, as both word processors offer them. A mirror is taken
// across the page's axis, so a turned picture's angle runs the other way after it.
const turn = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
export function rotatePicture(editor: Editor | null, by: number): void {
  const a = selectedPicture(editor);
  if (a) editor?.chain().focus().setImageAttrs({ rotation: turn(((a.rotation as number) || 0) + by) }).run();
}
export function setPictureRotation(editor: Editor | null, raw: string): void {
  const v = parseDecimal(raw);
  if (!isNaN(v) && selectedPicture(editor)) editor?.chain().focus().setImageAttrs({ rotation: turn(v) }).run();
}
export function flipPicture(editor: Editor | null, axis: 'flipH' | 'flipV'): void {
  const a = selectedPicture(editor);
  if (a) editor?.chain().focus().setImageAttrs({ [axis]: !a[axis], rotation: turn(-((a.rotation as number) || 0)) }).run();
}

// Where a frame is placed: as a character in the line, against its paragraph (it moves with
// the text), or on a page of its own (it stays there whatever the text does; pictures only,
// as LibreOffice's page anchor, `anchorPage`). Offsets in cm, read off the frame as it stands.
export type FrameAnchor = 'char' | 'paragraph' | 'page';
export type FrameFrom = 'paragraph' | 'margin' | 'page';
export function selectedFrame(editor: Editor | null): { pos: number; node: PMNode } | null {
  if (!editor) return null;
  const sel = editor.state.selection;
  if (sel instanceof NodeSelection && sel.node.type.name === 'image') return { pos: sel.from, node: sel.node };
  return findTextBox(editor.state);
}

// The alt text pane (AltTextPane.svelte, docked by App.svelte): on the frame at `pos`, else the selected one.
export function openAltText(pos: number | null = null): void {
  requestAltText(pos);
}
/** Where the alt text belongs: a selected picture, group or box, else the box around the caret. */
export function altTextTarget(editor: Editor | null): number | null {
  if (!editor) return null;
  const sel = editor.state.selection;
  if (sel instanceof NodeSelection && 'alt' in sel.node.attrs) return sel.from;
  return findTextBox(editor.state)?.pos ?? null;
}

export function frameAnchor(a: Record<string, unknown>): FrameAnchor {
  return typeof a.anchorPage === 'number' ? 'page' : a.wrap === 'inline' || !a.wrap ? 'char' : 'paragraph';
}
export function frameFrom(a: Record<string, unknown>): FrameFrom {
  return a.wrapFromPage ? 'page' : a.wrapFromBody ? 'margin' : 'paragraph';
}
export function shownFrameOffsets(editor: Editor | null): { x: number; y: number } | null {
  const f = selectedFrame(editor);
  const at = f && editor ? frameOffsets(editor.view, f.pos) : null, own = f?.node.attrs.wrapOffsetY;
  // One above its paragraph shows at that paragraph's top and keeps its offset, so that is named.
  return at && at.y === 0 && own < 0 ? { ...at, y: own } : at;
}
// The Position menu: anchor and reference over the two offsets, in one grid (toolbar/MenuFields.svelte).
// A frame in the line has no offsets, one anchored to its page no other reference.
export function positionFields(editor: Editor | null, kind: FrameKind): MenuField[] {
  const place = selectedFrame(editor);
  const anchor = place ? frameAnchor(place.node.attrs) : 'char';
  const offsets = place ? shownFrameOffsets(editor) : null;
  const picksFrom = !!offsets && anchor !== 'page';
  const offset = (axis: 'x' | 'y', key: 'wrapOffset' | 'wrapOffsetY', label: string): MenuField => ({
    cmd: `framePos-${axis}`, label: withUnit(t().toolbarExpanded.hfField(label)),
    ...lengthAttrs(offsets ? offsets[axis] : null, -100, 100), disabled: !offsets, hint: place ? t().image.posNeedsFloat : undefined,
    set: (raw: string) => setFrameOffset(editor, key, raw),
  });
  return [
    { cmd: 'frameAnchor', label: t().image.anchor, value: anchor, disabled: !place,
      options: [['char', t().image.anchorChar], ['paragraph', t().image.anchorPara], ...(kind === 'picture' ? [['page', t().image.anchorPage]] as [string, string][] : [])],
      set: (v: string) => setFrameAnchor(editor, v as FrameAnchor) },
    { cmd: 'framePos-from', label: t().image.posFrom, value: place ? frameFrom(place.node.attrs) : 'paragraph', disabled: !picksFrom, hint: place ? t().image.posNeedsFloat : undefined,
      options: [['paragraph', t().image.fromParagraph], ['margin', t().image.fromMargin], ['page', t().image.fromPage]],
      set: (v: string) => setFrameFrom(editor, v as FrameFrom) },
    offset('x', 'wrapOffset', t().image.posHorizontal),
    offset('y', 'wrapOffsetY', t().image.posVertical),
    ...(place?.node.type.name === 'textBox' ? [bandAlignField(editor, place.node.attrs)] : []),
  ];
}
// Where a box wrapped top and bottom sits across its band; a picture keeps that only from
// an imported pair. A picked side drops an x placed by coordinate, which would win over it.
function bandAlignField(editor: Editor | null, a: Record<string, unknown>): MenuField {
  return {
    cmd: 'frameAlign', label: t().align.section, value: String(a.wrapAlign ?? 'left'),
    disabled: a.wrap !== 'topBottom', hint: t().textBox.alignNeedsTopBottom,
    options: [['left', t().align.left], ['center', t().align.center], ['right', t().align.right]],
    set: (v: string) => setFrameAttrs(editor, { wrapAlign: v === 'left' ? null : v, wrapOffset: null }),
  };
}
function setFrameAttrs(editor: Editor | null, attrs: Record<string, unknown>): void {
  const f = selectedFrame(editor);
  if (!f) return;
  if (f.node.type.name === 'image') editor?.chain().focus().setImageAttrs(attrs).run();
  else editor?.chain().focus().setTextBoxAttrs(attrs).run();
}
export function setFrameOffset(editor: Editor | null, axis: 'wrapOffset' | 'wrapOffsetY', raw: string): void {
  const v = parseLength(raw);
  if (!isNaN(v) && selectedFrame(editor)) setFrameAttrs(editor, { [axis]: Math.round(Math.max(-100, Math.min(100, v)) * 1000) / 1000 });
}
// A new reference keeps the frame where it stands: its offsets are recounted from there.
export function setFrameFrom(editor: Editor | null, from: FrameFrom): void {
  const f = selectedFrame(editor);
  if (!f || !editor || frameFrom(f.node.attrs) === from) return;
  const float = floatFrom(editor.view, f.pos, from);
  if (float) setFrameAttrs(editor, float);
  else if (f.node.attrs.wrap === 'through') keepInPlace(editor.view, f.pos, () => setFrameAttrs(editor, { wrapFromPage: from === 'page', wrapFromBody: from === 'margin' }));
}
export function setFrameAnchor(editor: Editor | null, to: FrameAnchor): void {
  const f = selectedFrame(editor), view = editor?.view;
  if (!f || !view || frameAnchor(f.node.attrs) === to) return;
  const kind: FrameKind = f.node.type.name === 'image' ? 'picture' : 'shape';
  if (to === 'char') { setFrameWrap(editor, kind, 'inline', f.node.attrs.wrap as WrapMode); return; }
  if (to === 'paragraph') {
    // Off its page the frame stands at its anchor; out of the line it wraps on the left, as a new float does.
    if (typeof f.node.attrs.anchorPage === 'number') keepInPlace(view, f.pos, () => setFrameAttrs(editor, { anchorPage: null }));
    else setFrameWrap(editor, kind, 'left', f.node.attrs.wrap as WrapMode);
    return;
  }
  const el = view.nodeDOM(f.pos);
  // Web and draft view show no page to anchor to.
  if (kind !== 'picture' || !(el instanceof HTMLElement) || isPageless(view)) return;
  // On the page it shows on, at the place it shows at, counted from that page's corner.
  const host = view.dom as HTMLElement, r = el.getBoundingClientRect(), h = host.getBoundingClientRect();
  const zoom = h.width / host.offsetWidth || 1;
  const x = (r.left - h.left) / zoom, y = (r.top - h.top) / zoom;
  const grid = readVerticalMargins(host).grid, page = grid.pageAt(y);
  const cm = (px: number) => Math.round((px * 2.54 * 1000) / 96) / 1000;
  const attrs = {
    anchorPage: page, wrap: 'through', inFront: f.node.attrs.wrap === 'through' ? f.node.attrs.inFront : true,
    wrapOffset: cm(x - grid.leftOf(page)), wrapOffsetY: cm(y - grid.topOf(page)), wrapFromPage: false, wrapFromBody: false, wrapFromCarrier: false,
  };
  // A paragraph holding a page-anchored frame takes no room (editor.css), so one with text
  // too would lay that text over the next: the frame gets a paragraph of its own before it, as on import.
  const $f = view.state.doc.resolve(f.pos), para = $f.parent;
  if ($f.depth > 0 && para.type.name === 'paragraph' && para.childCount > 1) {
    const at = $f.before();
    const tr = view.state.tr.delete(f.pos, f.pos + f.node.nodeSize)
      .insert(at, para.type.create(null, f.node.type.create({ ...f.node.attrs, ...attrs }, null, f.node.marks)));
    view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at + 1)).setMeta(FRAME_PLACED, true).scrollIntoView());
    view.focus();
    return;
  }
  setFrameAttrs(editor, attrs);
}

// Re-anchors a frame placed by its offsets where it stands: the new origin is read off the frame
// once placed (a page-placed one a frame later), and the offsets take the difference back, which
// the history merges into the same undo step; `atOnce` does it now.
function keepInPlace(view: EditorView, pos: number, apply: () => void, group?: object, atOnce = false): void {
  // Against the editor, not the window: applying it may scroll the view in between.
  const at = () => shownAt(view, view.nodeDOM(pos));
  const was = at();
  apply();
  const frame = view.state.doc.nodeAt(pos);
  if (!was || isPageless(view)) return;
  const settle = (): void => {
    const now = at(), a = view.state.doc.nodeAt(pos)?.attrs;
    if (!now || !a || view.state.doc.nodeAt(pos) !== frame) return;
    const cm = (v: unknown, px: number) => Math.round(((typeof v === 'number' ? v : 0) + (px * 2.54) / 96) * 1000) / 1000;
    const dx = was.left - now.left, dy = was.top - now.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const picked = view.state.selection instanceof NodeSelection && view.state.selection.from === pos;
    const el = view.nodeDOM(pos) as HTMLElement, noted = el.dataset.xFrom != null;
    const x = noted && Math.abs(dx) < 1 ? a.wrapOffset : cm(noted ? freeDragX(view, el, a.wrapOffset) : a.wrapOffset, dx);
    const tr = view.state.tr.setNodeMarkup(pos, null, { ...a, wrapOffset: x, wrapOffsetY: cm(a.wrapOffsetY, dy) });
    if (group) tr.setMeta('composition', group);
    view.dispatch(picked ? tr.setSelection(NodeSelection.create(tr.doc, pos)) : tr);
  };
  if (atOnce) settle(); else requestAnimationFrame(settle);
}

// The top left corner of a drawn frame's outline in the editor, in its unscaled px (a
// picture's band is as wide as its column).
function shownAt(view: EditorView, el: Node | null): { left: number; top: number } | null {
  if (!(el instanceof HTMLElement)) return null;
  const host = view.dom as HTMLElement, r = outlineOf(el).getBoundingClientRect(), h = host.getBoundingClientRect(), zoom = h.width / host.offsetWidth || 1;
  return { left: (r.left - h.left) / zoom, top: (r.top - h.top) / zoom };
}

// A line's or an open outline's arrow heads. A line's are its kind (its head is always at
// its end, and mirroring it moves that end); an open outline's ride `arrowHeads`.
export type HeadChoice = 'none' | 'start' | 'end' | 'both';
export function shapeHeadChoices(a: Record<string, unknown> | null): HeadChoice[] {
  if (!a || !isShapeKind(a.shapeKind)) return [];
  if (isLineKind(a.shapeKind)) return ['none', 'end', 'both'];
  return typeof a.shapePath === 'string' && isOpenOutline(a.shapePath) ? ['none', 'start', 'end', 'both'] : [];
}
export function shapeHeads(a: Record<string, unknown>): HeadChoice {
  const { start, end } = boxHeads(a.shapeKind as ShapeKind, (a.arrowHeads as PathHeads | null) ?? null, (a.shapePath as string | null) ?? null);
  return start && end ? 'both' : start ? 'start' : end ? 'end' : 'none';
}
export function setShapeHeads(editor: Editor | null, a: Record<string, unknown>, to: HeadChoice): void {
  const [start, end] = [to === 'start' || to === 'both', to === 'end' || to === 'both'];
  const attrs = isLineKind(a.shapeKind as ShapeKind) ? { shapeKind: lineKindFor(start, end) } : { arrowHeads: pathHeadsFor(start, end) };
  editor?.chain().focus().setTextBoxAttrs(attrs).run();
}

/** Why Group is off for the selected frames, for its tooltip. */
export function groupHint(state: EditorState): string | undefined {
  const why = groupRefusal(state), m = t().image;
  return why ? { chart: m.groupNoCharts, group: m.groupNoGroups, wrap: m.groupNoWrapped }[why] : undefined;
}
