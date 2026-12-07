import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { MIN_SIZE_PX, cropOf, droppedFrameAttrs, framePx, frameRoomPx, pageContentHeightPx, wrapGap, wrapGapAttr, type WrapGap, type WrapMode } from '../editor/extensions/image';
import { t } from '../i18n/i18n.svelte';
import { parseDecimal } from '../i18n/number';

// Wrap, stacking and text gap of a picture or a shape, for the ribbon's frame tabs and
// the floating frame toolbars alike.

export type FrameKind = 'picture' | 'shape';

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
  return (kind === 'picture' ? t().image : t().textBox)[WRAP_KEY[choice as keyof typeof WRAP_KEY] ?? 'wrapTopBottom'];
}

/** Picking a mode by hand drops the offsets of the one it replaces. */
export function setFrameWrap(editor: Editor | null, kind: FrameKind, choice: WrapChoice, current: WrapMode): void {
  const mode: WrapMode = choice === 'behind' || choice === 'front' ? 'through' : choice;
  if (kind === 'picture') editor?.chain().focus().setImageWrap(mode, choice === 'front').run();
  else editor?.chain().focus().setTextBoxAttrs({ wrap: mode, ...droppedFrameAttrs(mode, choice === 'front', current) }).run();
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

export function setFrameGap(editor: Editor | null, kind: FrameKind, wrapDist: unknown, side: keyof WrapGap, raw: string): void {
  const v = parseDecimal(raw);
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

/** One side typed in cm; with `keep` the other follows at the frame's ratio. */
export function setPictureSize(editor: Editor | null, side: 'width' | 'height', raw: string, keep: boolean): void {
  const a = selectedPicture(editor), cm = parseDecimal(raw);
  const w = a?.width, h = a?.height;
  if (isNaN(cm) || typeof w !== 'number' || typeof h !== 'number') return;
  const px = framePx(Math.max(MIN_SIZE_PX, Math.min(200, cm) * PX_PER_CM));
  const other = framePx(Math.max(MIN_SIZE_PX, side === 'width' ? (h * px) / w : (w * px) / h));
  const next = side === 'width' ? { width: px, height: keep ? other : h } : { height: px, width: keep ? other : w };
  editor?.chain().focus().setImageAttrs(next).run();
}

// The size the picture's own pixels give its kept part at 96dpi, fitted like an inserted one.
export function resetPictureSize(editor: Editor | null): void {
  const a = selectedPicture(editor);
  const dom = a && editor ? editor.view.nodeDOM(editor.state.selection.from) : null;
  const img = dom instanceof HTMLElement ? dom.querySelector('img') : null;
  if (!a || !img?.naturalWidth || !img.naturalHeight) return;
  const c = cropOf(a.crop) ?? { l: 0, t: 0, r: 0, b: 0 };
  const w = img.naturalWidth * (1 - c.l - c.r), h = img.naturalHeight * (1 - c.t - c.b);
  const fit = Math.min(1, frameRoomPx(dom as HTMLElement) / w, pageContentHeightPx(dom as HTMLElement) / h);
  editor?.chain().focus().setImageAttrs({ width: Math.max(MIN_SIZE_PX, Math.round(w * fit)), height: Math.max(MIN_SIZE_PX, Math.round(h * fit)) }).run();
}

/** Another file in the same frame: place, width and wrap stay, the height follows the new ratio. */
export function replacePicture(editor: Editor | null, file: File | undefined): void {
  if (!file || !selectedPicture(editor)) return;
  const reader = new FileReader();
  reader.onload = () => {
    const src = reader.result as string, probe = new Image();
    probe.onload = () => {
      const w = selectedPicture(editor)?.width;
      if (typeof w !== 'number' || !probe.naturalWidth) return;
      editor?.chain().focus().setImageAttrs({ src, alt: file.name, crop: null, height: framePx(Math.max(MIN_SIZE_PX, (w * probe.naturalHeight) / probe.naturalWidth)) }).run();
    };
    probe.src = src;
  };
  reader.readAsDataURL(file);
}

// The share cut off each side, typed in percent of the picture; the frame shrinks or grows
// with the kept part, so the picture keeps its scale, as both word processors crop.
export const CROP_SIDES = [['t', 'top'], ['b', 'bottom'], ['l', 'left'], ['r', 'right']] as const;
export function setPictureCrop(editor: Editor | null, side: 'l' | 't' | 'r' | 'b', raw: string): void {
  const a = selectedPicture(editor), pct = parseDecimal(raw);
  const w = a?.width, h = a?.height;
  if (isNaN(pct) || typeof w !== 'number' || typeof h !== 'number') return;
  const c = cropOf(a!.crop) ?? { l: 0, t: 0, r: 0, b: 0 };
  const n = { ...c, [side]: Math.max(0, Math.min(90, pct)) / 100 };
  if (n.l + n.r > 0.95 || n.t + n.b > 0.95) return;
  editor?.chain().focus().setImageAttrs({
    crop: cropOf(n),
    width: framePx(Math.max(MIN_SIZE_PX, (w * (1 - n.l - n.r)) / (1 - c.l - c.r))),
    height: framePx(Math.max(MIN_SIZE_PX, (h * (1 - n.t - n.b)) / (1 - c.t - c.b))),
  }).run();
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
