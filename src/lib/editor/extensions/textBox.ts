// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { pageRoomExtra } from './webColumn';
import { t } from '../../i18n/i18n.svelte';
import { formatLength } from '../../i18n/lengthUnit.svelte';
import { Node, mergeAttributes } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import TextAlign from '@tiptap/extension-text-align';
import type { Editor } from '@tiptap/core';
import { DOMSerializer, Fragment } from '@tiptap/pm/model';
import { inNote } from './notes';
import { onCells } from './tableSelection';
import type { DOMOutputSpec, Node as PMNode, ResolvedPos, Schema, Slice } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection, Plugin } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { startWrappedDrag } from './frameDrop';
import { placeFrameSoon, placeInColumn, placeTogether, freeDragX, repaginateResized } from './pageBreaks';
import { markHiddenText } from './boxOverflow';
import { frameAlignAttr, liftPx } from '../../utils/frameAlign';
import { posAtPoint } from './overlay';
import { HANDLES, MIN_SIZE_PX, liftCm, noteBodyAlign, markX, asWrapSide, type WrapSide, inlineMargin, clamp, frameReach, parsePx, parseSidePx, parseCm, frameMargins, parseWrapGap, wrapGapText, BOX_WRAP_GAP, type WrapGap, unstackFloat, pageContentHeightPx, sinkFrame, wrapGap, applyRunThrough, runInZone, setAcross, stackZ, clearPagePlace, startFreeMove, startGroupMove, freeMoveTr, dragCopies, droppedFrameAttrs, takeFocus, pickFrame, frameOffsets, withKeptPictures, type WrapMode } from './image';
import { IDB_SRC, awaitImage, mapSrcs, shownSrc } from '../../storage/imageStore';
import { FRAME_PLACED } from '../frameOrder';
import { typingMoves } from '../typingMoves';
import { FrameSelection, deferToGroup, shiftPickFrame } from '../frameSelection';
import { pictureShadowCss } from '../../utils/pictureLook';
import { asDocxDrawing, drawnLook, glowCss, pictureFillCss, withoutDrawingSlots, type DocxDrawing, type DrawnLook } from '../../utils/docxDrawing';
import { glowReach, softEdge, softRadius } from '../../utils/pictureOutline';
import { SHAPES, shapeWidthPx, asFillGradient, asOpacity, rgba, gradientCss, gradientLine, type FillGradient, asShapeShadow, shadowCss, type ShapeShadow, asStrokeDash, dashArray, dashBorder, type StrokeDash, shapePath, linePaths, pathHeadPaths, arrowHeadPx, isShapeKind, isLineKind, outlineLayers, shadeColor, asShapePreset, asTextArea, type PathHeads, type ShapeKind, type DrawingMlPreset, type TextArea } from '../../utils/shapes';
import type { ResolvedGeometry } from '../../utils/enhancedGeometry';
import { cmToPx } from '../../storage/pageMargins';
import { inkClass, normalizeColor } from '../../utils/color';
import { isPlaceholderImage } from '../../import/imageFormats';
import { linkedPicture } from '../../utils/linkedPicture';
import { asTextWarp, fontworkScale, isDrawnWarp, warpPath, type TextWarp } from '../../utils/textWarp';

// A text box / basic shape: a block-level frame with editable block content, a fill, a
// stroke, and the image's wrap model (inline = in-flow; left/right/topBottom float).
// Round-trips to ODF <draw:frame>/<draw:text-box>/<draw:custom-shape> and DOCX <wps:wsp>.

export type { ShapeKind };

// Vertical anchor of the text inside the frame (ODF draw:textarea-vertical-align,
// DOCX wps:bodyPr/@anchor t|ctr|b).
export type TextVAlign = 'top' | 'middle' | 'bottom';

// Fixed text inset inside the frame; exported as fo:padding / wps:bodyPr insets.
export const TEXTBOX_PADDING_CM = 0.15;
const SIDEWAYS_LR = typeof CSS !== 'undefined' && !!CSS.supports?.('writing-mode', 'sideways-lr');
const paddingPx = (cm: unknown) => ((typeof cm === 'number' ? cm : TEXTBOX_PADDING_CM) * 96) / 2.54;

// Extra per-axis inset that fits the text area into an ellipse's inscribed
// rectangle (half-axis / √2), so text follows the oval instead of the bbox.
const ELLIPSE_INSET_RATIO = (1 - 1 / Math.SQRT2) / 2;

const DEFAULT_WIDTH_PX = 280;
const DEFAULT_HEIGHT_PX = 96;
const CM_PX = 96 / 2.54;

// A width of 0 is the thinnest line there is (LibreOffice's default for drawn shapes), not none.
const strokePx = (pt: number): number => Math.max(0.5, pt * PX_PER_PT);

// LibreOffice strokes a box astride its edge and keeps text off the outer half, so a line
// ending at a band's top would drop below it: a file sets a stroked band that half lower (cm).
// Not an ODF text frame, whose border lies inside its box (the ODT legs check that).
export function bandStrokeCm(a: Record<string, unknown> | undefined): number {
  if (!a || a.wrap !== 'topBottom' || !a.strokeColor || a.wrapFromPage || a.wrapFromBody || typeof a.anchorPage === 'number' || (isShapeKind(a.shapeKind) && isLineKind(a.shapeKind))) return 0;
  const pt = typeof a.strokeWidthPt === 'number' ? a.strokeWidthPt : 1;
  return Math.ceil((pt / 2) * (2.54 / 72) * 1000) / 1000;
}

// A drawn shape's stroke straddles its edge too, and LibreOffice keeps a side-wrapped one's
// text off the outer half (probed, 6pt: 1.06mm further off); a frame's border lies inside it.
function sideStrokeGap(a: Record<string, unknown>): WrapGap {
  const g = wrapGap(a.wrapDist);
  const drawn = (isShapeKind(a.shapeKind) && a.shapeKind !== 'textbox' && !isLineKind(a.shapeKind)) || (typeof a.shapePath === 'string' && !!a.shapePath);
  if (!drawn || !a.strokeColor) return g;
  const half = ((typeof a.strokeWidthPt === 'number' ? a.strokeWidthPt : 1) / 2) * (2.54 / 72);
  return { top: g.top + half, right: g.right + half, bottom: g.bottom + half, left: g.left + half };
}

// The stroke a plain, rounded or elliptic box draws inside its edge (cm): its text inset starts
// behind it, as in an ODF text frame. An outline's stroke lies astride the edge and takes none.
export function innerStrokeCm(attrs: Record<string, unknown> | undefined): number {
  const a = attrs ?? {};
  if (a.strokeColor === null || a.strokeColor === '' || a.textWarp || a.shapePath || (isShapeKind(a.shapeKind) && (SHAPES[a.shapeKind].points || isLineKind(a.shapeKind)))) return 0;
  return ((typeof a.strokeWidthPt === 'number' ? Math.max(0, a.strokeWidthPt) : 1) * 2.54) / 72;
}

// Word keeps an inset clear of the half of the stroke that reaches into the box; LibreOffice
// counts it from the edge itself, over the whole stroke the editor draws inside.
export const WORD_STROKE_SHARE = 0.5;

// A shape's text insets (cm) as a file states them: with the `share` of the stroke its format
// counts into them, which `insideStroke` takes off what a file says.
export function edgeInsets(attrs: Record<string, unknown> | undefined, share = 1): { side: number; top: number; bottom: number } {
  const a = attrs ?? {}, stroke = innerStrokeCm(a) * share;
  const own = (v: unknown, or: number) => (typeof v === 'number' && v >= 0 ? v : or);
  const side = own(a.paddingCm, TEXTBOX_PADDING_CM), r = (v: number) => Math.round((v + stroke) * 1000) / 1000;
  return { side: r(side), top: r(own(a.paddingTopCm, side)), bottom: r(own(a.paddingBottomCm, side)) };
}
export const insideStroke = (attrs: Record<string, unknown>, cm: number, share = 1): number =>
  Math.round(Math.max(0, cm - innerStrokeCm(attrs) * share) * 1000) / 1000;

// The width a box's text runs in (cm): what a table in it is measured against.
export function boxTextWidthCm(attrs: Record<string, unknown> | undefined): number {
  const w = typeof attrs?.width === 'number' && attrs.width > 0 ? attrs.width : DEFAULT_WIDTH_PX;
  return Math.max(0.5, (w * 2.54) / 96 - 2 * edgeInsets(attrs).side);
}
// A fresh line is flat: both word processors drop one across the text, not down it.
const DEFAULT_LINE_HEIGHT_PX = 0;
const SVG_NS = 'http://www.w3.org/2000/svg';
let warpIds = 0;
let gradientIds = 0;
const PX_PER_PT = 96 / 72;

export interface TextBoxAttrs {
  width: number | null;
  height: number | null;
  rotation: number;
  alt: string;
  wrap: WrapMode;
  wrapOffset: number | null;  // cm from the text column's left edge
  wrapOffsetY: number | null; // cm below the anchor paragraph
  wrapSide: WrapSide | null;  // the sides the file lets text take, where not just one
  wrapFromPage: boolean;      // …or below the top of the page the anchor lands on
  wrapFromBody: boolean;      // …or below the top of that page's body text
  wrapFromCarrier: boolean;   // both from the next in-line frame of its paragraph
  inFront: boolean;           // over the text rather than behind it (run-through only)
  zIndex: number;             // place among the frames out of the line (frameOrder.ts)
  wrapDist: number | WrapGap | null; // cm of gap to the text (see wrapGap)
  wrapAlign: string | null;   // 'center'/'right' = set against the middle/far end
  paddingCm: number;          // inset ring around the text (ODF fo:padding)
  paddingTopCm: number | null;  // its top and bottom where they differ from the sides
  paddingBottomCm: number | null;  // (Word's tIns/bIns)
  shapeKind: ShapeKind;
  shapePath: string | null;   // a freeform's own outline, in the 0…100 box
  shapeTextArea: TextArea | null; // where its text goes, same box
  shapePreset: DrawingMlPreset | null; // a DrawingML preset it stays, shapePath its snapshot
  arrowHeads: PathHeads | null; // the ends of that outline carrying an arrow head
  flipV: boolean;             // a line runs bottom-left → top-right instead
  flipH: boolean;             // a line starts at the right, so its head ends on the left
  textVertical: boolean | 'up';  // true: top-to-bottom, right-to-left; 'up': bottom-to-top
  textVAlign: TextVAlign;     // where the text sits in a box taller than it is
  textWarp: TextWarp | null;  // WordArt's warp of the text (utils/textWarp.ts)
  fixedHeight: boolean;       // exactly `height` tall, clipping what overflows
  fillColor: string | null;
  strokeColor: string | null;
  strokeWidthPt: number;
  strokeDash: StrokeDash | null; // a dotted or dashed pen
  fillGradient: FillGradient | null; // a linear fill, drawn over fillColor (its first stop)
  shadow: ShapeShadow | null;  // a cast shadow
  fillOpacity: number | null;  // 0…1 for a see-through fill
  docxDrawing: DocxDrawing | null; // what a DOCX says beyond these (utils/docxDrawing.ts)
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    textBox: {
      insertTextBox: (attrs?: Partial<TextBoxAttrs>, content?: PMNode) => ReturnType;
      setTextBoxAttrs: (attrs: Partial<TextBoxAttrs>) => ReturnType;
      setTextBoxAlign: (align: string | null) => ReturnType;
    };
  }
}

// The text box enclosing the selection: a NodeSelection on one, or any ancestor of
// the cursor. Used by the commands and by the floating toolbar's visibility check.
export function findTextBox(state: EditorState): { pos: number; node: PMNode } | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.node.type.name === 'textBox') {
    return { pos: sel.from, node: sel.node };
  }
  const { $from } = sel;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (n.type.name === 'textBox') return { pos: $from.before(d), node: n };
  }
  return null;
}

// The depth of the text box a position sits in, or -1. The box is inline, so every
// ancestor from depth 1 has to be asked.
function boxDepthAt($p: { depth: number; node: (d: number) => PMNode }): number {
  for (let d = 1; d <= $p.depth; d++) if ($p.node(d).type.name === 'textBox') return d;
  return -1;
}

// A new box beside the block at a position: on the side its lines end, where it moves no line's
// start and no list marker, or above the text where it would take more than half of the column.
function besideAt(editor: Editor, pos: number, below: globalThis.Node | null, wide: number, height: number): Partial<TextBoxAttrs> {
  const { node } = editor.view.domAtPos(pos);
  const el = (node instanceof HTMLElement ? node : node.parentElement) ?? editor.view.dom;
  const cs = getComputedStyle(el);
  const column = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  const wrap = column > 0 && column < 2 * wide ? 'topBottom' : cs.direction === 'rtl' ? 'left' : 'right';
  const width = column > 0 ? Math.min(wide, Math.floor(column)) : wide;
  const y = wrap === 'topBottom' ? 0 : pastFloats(editor.view, el, below, wrap, width, height);
  return { width, wrap, wrapDist: BOX_WRAP_GAP, ...(y ? { wrapOffset: wrap === 'left' ? 0 : pxToCm(column - width), wrapOffsetY: pxToCm(y) } : {}) };
}

const pxToCm = (px: number) => Math.round((px * 2540) / 96) / 1000;

// How far below its block's top (or under the block `below`) a new box at that side clears the
// frames already floating there.
function pastFloats(view: EditorView, el: HTMLElement, below: globalThis.Node | null, side: 'left' | 'right', width: number, height: number): number {
  const box = el.getBoundingClientRect();
  const zoom = box.width / el.offsetWidth || 1;
  const w = width * zoom, gap = (BOX_WRAP_GAP.top + BOX_WRAP_GAP.bottom) * CM_PX * zoom;
  const left = side === 'left' ? box.left : box.right - w;
  const taken = [...view.dom.querySelectorAll('[data-wrap="left"], [data-wrap="right"]')].map((f) => f.getBoundingClientRect())
    .filter((r) => r.right > left && r.left < left + w).sort((a, b) => a.top - b.top);
  const start = below instanceof HTMLElement ? below.getBoundingClientRect().bottom : box.top;
  let top = start;
  for (const r of taken) if (r.bottom > top && r.top < top + height * zoom + gap) top = r.bottom + gap;
  return (top - start) / zoom;
}

// The start of a line's block, behind the frames that lead it: a float stands no higher than an earlier one.
function anchorStart($line: ResolvedPos): number {
  let at = $line.start();
  for (let n = $line.doc.nodeAt(at); n && at < $line.end() && (n.type.name === 'textBox' || n.type.name === 'image') && n.attrs.wrap !== 'inline'; n = $line.doc.nodeAt(at)) at += n.nodeSize;
  return at;
}

// Whether any text box in the fragment sits inside another. Both word processors refuse
// a box in a box, and neither format's writer has a place to put one.
function nestsBox(node: PMNode, inBox = false): boolean {
  let bad = false;
  node.forEach(child => {
    if (bad) return;
    const isBox = child.type.name === 'textBox';
    // A frame holding a table is a floating table, not a frame the file has to nest in:
    // a drawing in one of its cells is anchored in ordinary table text, and both
    // exporters write it as one.
    const floatingTable = isBox && child.childCount === 1 && child.firstChild?.type.name === 'table';
    if (isBox && inBox) bad = true;
    else if (nestsBox(child, !floatingTable && (inBox || isBox))) bad = true;
  });
  return bad;
}

// A round rectangle's corner is a sixth of its shorter side, both formats' default
// (DrawingML's adj 16667, ODF's modifier 3600 of 21600).
function shapeRadius(kind: ShapeKind, w: number, h: number): string {
  return kind === 'ellipse' ? '50%' : kind === 'roundRect' ? `${Math.round(Math.min(w, h) / 6)}px` : '0';
}

// A box's attributes as they are drawn: one of the wrong structure (a stored document, a shared
// session) counts as none, or drawing it would throw and leave an empty page.
function boxAttrs(raw: Record<string, unknown>): TextBoxAttrs {
  const a = raw as unknown as TextBoxAttrs;
  return {
    ...a, shapeKind: isShapeKind(a.shapeKind) ? a.shapeKind : 'textbox', fillGradient: asFillGradient(a.fillGradient), shadow: asShapeShadow(a.shadow),
    shapePath: typeof a.shapePath === 'string' ? a.shapePath : null, shapeTextArea: asTextArea(a.shapeTextArea), shapePreset: asShapePreset(a.shapePreset),
  };
}

// A shape's glow and shadow: drop shadows of a drawn outline, box shadows of a plain box.
function castCss(a: TextBoxAttrs, look: DrawnLook, drawn: boolean): string {
  const glow = look.glow ? glowCss(look.glow) : '';
  const cast = asShapeShadow(a.shadow);
  const shadow = cast ? (drawn ? shadowCss : pictureShadowCss)(cast, a.rotation) : '';
  return [glow, shadow].filter(Boolean).join(drawn ? ' ' : ', ');
}

// A plain box's background: its gradient or its colour, at the fill's opacity.
function fillCss(a: TextBoxAttrs, fill: string): string {
  const gradient = asFillGradient(a.fillGradient);
  return gradient ? gradientCss(gradient, a.fillOpacity ?? 1) : a.fillOpacity != null ? rgba(fill, a.fillOpacity) : fill;
}

// A box that paints its own outline — a preset polygon, a freeform, or a line, which
// is only its stroke. The box behind any of them stays bare.
function isDrawnShape(a: TextBoxAttrs): boolean {
  return !!SHAPES[a.shapeKind]?.points || !!a.shapePath || isLineKind(a.shapeKind) || drawsOutline(lookOf(a));
}
// html2canvas draws neither a soft edge nor a box-shadow's spread, so such a box is an outline too.
const drawsOutline = (look: DrawnLook): boolean => !!(look.soft || look.glow);
const lookOf = (a: TextBoxAttrs): DrawnLook => drawnLook('textBox', a as unknown as Record<string, unknown>);

// The outline of a box CSS draws, for one that is drawn as an outline (`drawsOutline`).
function boxPath(kind: ShapeKind, w: number, h: number): string {
  if (kind === 'ellipse') return 'M 0 50 A 50 50 0 0 1 100 50 A 50 50 0 0 1 0 50 Z';
  const r = kind === 'roundRect' ? Math.min(w, h) / 6 : 0, x = (100 * r) / w, y = (100 * r) / h;
  if (!r) return 'M 0 0 L 100 0 L 100 100 L 0 100 Z';
  const arc = (px: number, py: number) => `A ${x} ${y} 0 0 1 ${px} ${py}`;
  return `M 0 ${y} ${arc(x, 0)} L ${100 - x} 0 ${arc(100, y)} L 100 ${100 - y} ${arc(100 - x, 100)} L ${x} 100 ${arc(0, 100 - y)} Z`;
}

// The blocks a copied box carries, read back off the span the clipboard form is.
function clipboardContent(dom: HTMLElement, schema: Schema): Fragment {
  try {
    // A pasted linked picture is taken as outside a box: with its placeholder only (`linked`, image.ts).
    return Fragment.fromJSON(schema, JSON.parse(dom.getAttribute('data-tbx') || 'null', (k, v) =>
      (v && typeof v === 'object' && v.linked != null && !(isPlaceholderImage(v.src) && linkedPicture(v.linked)) ? { ...v, linked: null } : v)));
  } catch {
    return Fragment.empty;
  }
}

// A box holds blocks, and in an HTML string any block tag inside a `<p>` closes it — so
// a box copied to another window would arrive as loose paragraphs. It goes on the
// clipboard as an inline span instead, its blocks in an attribute as JSON, its text
// beside them for every reader that cannot take those back.
export function boxClipboardSerializer(schema: Schema): DOMSerializer {
  const base = DOMSerializer.fromSchema(schema);
  const box = base.nodes.textBox;
  const nodes = {
    ...base.nodes,
    textBox: (node: PMNode) => {
      const [, attrs] = box(node) as [string, Record<string, string>, 0];
      // A session's keys are its pictures, which another tab does not hold.
      return ['span', { ...attrs, 'data-tbx': JSON.stringify(mapSrcs(node.content.toJSON(), shownSrc)) },
        node.textBetween(0, node.content.size, ' ')] as DOMOutputSpec;
    },
  };
  return withKeptPictures(new DOMSerializer(nodes, base.marks));
}

export const TextBox = Node.create({
  name: 'textBox',
  // An inline node carrying block content, like the frame both formats write: it rides
  // a paragraph's content, so `inline` really is in the line and a box reaches a cell
  // or a list item through their paragraphs. A box inside a box is barred by a plugin.
  group: 'inline',
  inline: true,
  // Blocks and tables, as both formats' text boxes hold them. A frame holding nothing but
  // one table is how both word processors keep a floating table (Word's w:tblpPr).
  content: '(paragraph | heading | bulletList | orderedList | table)+',
  isolating: true,
  defining: true,
  draggable: true,
  selectable: true,

  // A box is only placed on purpose. ProseMirror's wrap and fit search skips a type with
  // required attributes; without this it reached a heading through a box (heading → list).
  onBeforeCreate() {
    this.editor.schema.nodes.textBox.hasRequiredAttrs = () => true;
  },

  addAttributes() {
    return {
      // px @96dpi like the image; height is a min-height (content grows the box) unless
      // `fixedHeight` says the box is that tall and clips the rest, as a word processor's is.
      width: {
        default: null,
        parseHTML: el => parseSidePx((el as HTMLElement).style.width),
        renderHTML: () => ({}),
      },
      height: {
        default: null,
        parseHTML: el => parseSidePx((el as HTMLElement).style.minHeight || (el as HTMLElement).style.height),
        renderHTML: () => ({}),
      },
      rotation: {
        default: 0,
        parseHTML: el => parsePx((el as HTMLElement).getAttribute('data-rotation')) ?? 0,
        renderHTML: () => ({}),
      },
      // The description a screen reader gives (DOCX docPr descr, ODF svg:desc), as a picture's.
      alt: {
        default: '',
        parseHTML: el => (el as HTMLElement).getAttribute('aria-label') ?? '',
        renderHTML: () => ({}),
      },
      wrap: {
        default: 'inline',
        parseHTML: el => (el as HTMLElement).getAttribute('data-wrap') ?? 'inline',
        renderHTML: () => ({}),
      },
      // Where the frame sits relative to its anchor, in cm — as on an image.
      wrapOffset: {
        default: null,
        parseHTML: el => parseCm((el as HTMLElement).getAttribute('data-wrap-offset')),
        renderHTML: () => ({}),
      },
      wrapOffsetY: {
        default: null,
        parseHTML: el => parseCm((el as HTMLElement).getAttribute('data-wrap-offset-y')),
        renderHTML: () => ({}),
      },
      // In front of the text rather than behind it (Word's behindDoc="0", ODF
      // style:run-through="foreground") — as on an image.
      inFront: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-in-front'),
        renderHTML: () => ({}),
      },
      // Its place among the free frames — as on an image.
      zIndex: {
        default: 0,
        parseHTML: el => parsePx((el as HTMLElement).getAttribute('data-z-index')) ?? 0,
        renderHTML: () => ({}),
      },
      // The sides the file lets text take beside it — as on an image.
      wrapSide: {
        default: null,
        parseHTML: el => asWrapSide((el as HTMLElement).getAttribute('data-wrap-side')),
        renderHTML: () => ({}),
      },
      // Whether wrapOffsetY counts from the top of the frame's page — as on an image.
      wrapFromPage: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-wrap-from-page'),
        renderHTML: () => ({}),
      },
      // Whether it counts from the top of the page's body text instead — as on an image.
      wrapFromBody: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-wrap-from-body'),
        renderHTML: () => ({}),
      },
      // Whether its offsets count from the next in-line frame — as on an image.
      wrapFromCarrier: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-wrap-from-carrier'),
        renderHTML: () => ({}),
      },
      // The gap to the text beside it, in cm — as on an image.
      wrapDist: {
        default: null,
        parseHTML: el => parseWrapGap((el as HTMLElement).getAttribute('data-wrap-dist')),
        renderHTML: () => ({}),
      },
      // 'center' = set against the middle of the column (ODF style:horizontal-pos): a
      // figure frame keeps it after the importer lifts it out of its anchor paragraph.
      wrapAlign: {
        default: null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-wrap-align') || null,
        renderHTML: () => ({}),
      },
      frameAlign: frameAlignAttr,
      // The file's own fo:padding (cm). A figure frame declares 0, and the default
      // ring would make every such box a little taller and its text a little inset.
      paddingCm: {
        default: TEXTBOX_PADDING_CM,
        parseHTML: el => parseCm((el as HTMLElement).getAttribute('data-padding')) ?? TEXTBOX_PADDING_CM,
        renderHTML: () => ({}),
      },
      paddingTopCm: {
        default: null,
        parseHTML: el => parseCm((el as HTMLElement).getAttribute('data-padding-top')),
        renderHTML: () => ({}),
      },
      paddingBottomCm: {
        default: null,
        parseHTML: el => parseCm((el as HTMLElement).getAttribute('data-padding-bottom')),
        renderHTML: () => ({}),
      },
      shapeKind: {
        default: 'textbox',
        parseHTML: el => {
          const k = (el as HTMLElement).getAttribute('data-shape');
          return isShapeKind(k) ? k : 'textbox';
        },
        renderHTML: () => ({}),
      },
      // A drawing this editor cannot author (a polygon, a curve, a connector's elbow):
      // the file's own outline, in the same 0…100 box a preset's points live in.
      shapePath: {
        default: null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-shape-path') || null,
        renderHTML: () => ({}),
      },
      // The text area of that outline: left, top, right, bottom in the same box.
      shapeTextArea: {
        default: null,
        parseHTML: el => asTextArea(((el as HTMLElement).getAttribute('data-shape-text-area') ?? '').split(' ').map(Number)),
        renderHTML: () => ({}),
      },
      // A DrawingML preset the outline came from, redrawn for whatever size the box takes.
      shapePreset: {
        default: null,
        parseHTML: el => {
          try { return asShapePreset(JSON.parse((el as HTMLElement).getAttribute('data-shape-preset') ?? 'null')); }
          catch { return null; }
        },
        renderHTML: () => ({}),
      },
      // Arrow heads on an open outline (a connector's ends): which of them carry one.
      arrowHeads: {
        default: null,
        parseHTML: el => {
          const v = (el as HTMLElement).getAttribute('data-arrow-heads');
          return v === 'start' || v === 'end' || v === 'both' ? v : null;
        },
        renderHTML: () => ({}),
      },
      // Which diagonal of the frame a line runs along — the one flag Word's `flipV`
      // and ODF's own endpoints both come down to.
      flipV: {
        default: false,
        parseHTML: el => (el as HTMLElement).getAttribute('data-flip-v') === 'true',
        renderHTML: () => ({}),
      },
      // Which end of that diagonal a line starts at — Word's `flipH`, ODF's endpoint order.
      flipH: {
        default: false,
        parseHTML: el => (el as HTMLElement).getAttribute('data-flip-h') === 'true',
        renderHTML: () => ({}),
      },
      // The text runs top-to-bottom, right-to-left instead of across (Word's
      // `w:bodyPr vert`, ODF's tb-rl writing mode on the frame's style), or with 'up'
      // bottom-to-top (`vert270`, LibreOffice's bt-lr).
      textVertical: {
        default: false,
        parseHTML: el => {
          const v = (el as HTMLElement).getAttribute('data-text-vertical');
          return v === 'up' ? 'up' : v === 'true';
        },
        renderHTML: () => ({}),
      },
      // WordArt: the text set along a curve (DrawingML `a:prstTxWarp`, ODF fontwork).
      textWarp: {
        default: null,
        parseHTML: el => asTextWarp((el as HTMLElement).getAttribute('data-text-warp')),
        renderHTML: () => ({}),
      },
      // Where the text sits in a box taller than the text: both formats anchor it
      // top, middle or bottom.
      fixedHeight: {
        default: false,
        parseHTML: el => (el as HTMLElement).hasAttribute('data-fixed-height'),
        renderHTML: () => ({}),
      },
      textVAlign: {
        default: 'top' as TextVAlign,
        parseHTML: el => {
          const v = (el as HTMLElement).getAttribute('data-text-valign');
          return v === 'middle' || v === 'bottom' ? v : 'top';
        },
        renderHTML: () => ({}),
      },
      fillColor: {
        default: '#FFFFFF',
        parseHTML: el => normalizeColor((el as HTMLElement).getAttribute('data-fill')) ?? null,
        renderHTML: () => ({}),
      },
      strokeColor: {
        default: '#000000',
        parseHTML: el => normalizeColor((el as HTMLElement).getAttribute('data-stroke')) ?? null,
        renderHTML: () => ({}),
      },
      // A dotted or dashed outline (DrawingML's a:prstDash, ODF's draw:stroke="dash").
      strokeDash: {
        default: null,
        parseHTML: el => asStrokeDash((el as HTMLElement).getAttribute('data-stroke-dash')),
        renderHTML: () => ({}),
      },
      // A linear gradient fill (DrawingML's a:gradFill, ODF's draw:fill="gradient").
      fillGradient: {
        default: null,
        parseHTML: el => {
          try { return asFillGradient(JSON.parse((el as HTMLElement).getAttribute('data-fill-gradient') ?? 'null')); }
          catch { return null; }
        },
        renderHTML: () => ({}),
      },
      // A see-through fill (DrawingML's a:alpha on it, ODF's draw:opacity).
      fillOpacity: {
        default: null,
        parseHTML: el => asOpacity(parseFloat((el as HTMLElement).getAttribute('data-fill-opacity') ?? '')),
        renderHTML: () => ({}),
      },
      // A cast shadow (DrawingML's a:outerShdw, ODF's draw:shadow / a frame's style:shadow).
      shadow: {
        default: null,
        parseHTML: el => {
          try { return asShapeShadow(JSON.parse((el as HTMLElement).getAttribute('data-shadow') ?? 'null')); }
          catch { return null; }
        },
        renderHTML: () => ({}),
      },
      strokeWidthPt: {
        default: 1,
        parseHTML: el => {
          const n = parseFloat((el as HTMLElement).getAttribute('data-stroke-width') ?? '');
          return Number.isFinite(n) ? n : 1;
        },
        renderHTML: () => ({}),
      },
      // What a DOCX says of the shape and no attribute does (utils/docxDrawing.ts), for its next DOCX save.
      docxDrawing: {
        default: null,
        parseHTML: (el) => asDocxDrawing((el as HTMLElement).getAttribute('data-docx-drawing')),
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'div[data-textbox]' },
      // The clipboard's inline form, whose blocks ride an attribute (see
      // boxClipboardSerializer); its own text is what the attribute already holds.
      // It names every fill and line there is; a null from an attribute's own parser would
      // leave the default, a white box with a black line.
      { tag: 'span[data-tbx]', getAttrs: () => ({ fillColor: null, strokeColor: null }), getContent: (dom, schema) => clipboardContent(dom as HTMLElement, schema) },
    ];
  },

  renderHTML({ HTMLAttributes, node }) {
    const a = { ...boxAttrs(node.attrs) };
    for (const key of ['width', 'height', 'rotation'] as const) a[key] = Number(a[key]) || 0;
    const fill = normalizeColor(a.fillColor);
    const stroke = normalizeColor(a.strokeColor);
    const look = lookOf(a), drawn = isDrawnShape(a);
    const style = [
      a.width ? `width:${a.width}px` : '',
      a.height ? (a.fixedHeight ? `height:${a.height}px;overflow:hidden` : `min-height:${a.height}px`) : '',
      // A polygon paints itself and a line is only its stroke, so the box behind
      // either of them stays bare.
      drawn ? '' : look.fill ? `background:${pictureFillCss(look.fill)}` : fill ? `background:${fillCss(a, fill)}` : '',
      stroke && !isDrawnShape(a)
        ? `border:${strokePx(a.strokeWidthPt)}px ${dashBorder(a.strokeDash)} ${stroke}` : '',
      a.shapeKind !== 'textbox' ? `border-radius:${shapeRadius(a.shapeKind, a.width || DEFAULT_WIDTH_PX, a.height || DEFAULT_HEIGHT_PX)}` : '',
      a.rotation ? `transform:rotate(${a.rotation}deg)` : '',
      look.hidden ? 'display:none' : '',
      asShapeShadow(a.shadow) || look.glow ? `${drawn ? 'filter' : 'box-shadow'}:${castCss(a, look, drawn)}` : '',
      `padding:${ringCss(a)}`,
      a.textVAlign !== 'top'
        ? `display:flex;flex-direction:column;justify-content:${a.textVAlign === 'middle' ? 'safe center' : 'safe flex-end'}` : '',
    ].filter(Boolean).join(';');
    return ['div', mergeAttributes(HTMLAttributes, {
      'data-textbox': '',
      style,
      ...(a.rotation ? { 'data-rotation': String(a.rotation) } : {}),
      ...(a.alt ? { role: 'img', 'aria-label': a.alt } : {}),
      ...(a.wrap !== 'inline' ? { 'data-wrap': a.wrap } : {}),
      ...(a.wrapOffset != null ? { 'data-wrap-offset': String(a.wrapOffset) } : {}),
      ...(a.wrapOffsetY != null ? { 'data-wrap-offset-y': String(a.wrapOffsetY) } : {}),
      ...(a.wrapDist != null ? { 'data-wrap-dist': wrapGapText(a.wrapDist)! } : {}),
      ...(a.wrapAlign ? { 'data-wrap-align': a.wrapAlign } : {}),
      ...(a.inFront ? { 'data-in-front': '' } : {}),
      ...(a.zIndex ? { 'data-z-index': String(a.zIndex) } : {}),
      ...(a.wrapSide ? { 'data-wrap-side': a.wrapSide } : {}),
      ...(a.wrapFromPage ? { 'data-wrap-from-page': '' } : {}),
      ...(a.wrapFromBody ? { 'data-wrap-from-body': '' } : {}),
      ...(a.wrapFromCarrier ? { 'data-wrap-from-carrier': '' } : {}),
      ...(a.shapeKind !== 'textbox' ? { 'data-shape': a.shapeKind } : {}),
      ...(a.shapePath ? { 'data-shape-path': a.shapePath } : {}),
      ...(a.shapeTextArea ? { 'data-shape-text-area': a.shapeTextArea.join(' ') } : {}),
      ...(a.shapePreset ? { 'data-shape-preset': JSON.stringify(a.shapePreset) } : {}),
      ...(a.arrowHeads ? { 'data-arrow-heads': a.arrowHeads } : {}),
      ...(a.flipV ? { 'data-flip-v': 'true' } : {}),
      ...(a.flipH ? { 'data-flip-h': 'true' } : {}),
      ...(a.textVertical ? { 'data-text-vertical': a.textVertical === 'up' ? 'up' : 'true' } : {}),
      ...(a.textVAlign !== 'top' ? { 'data-text-valign': a.textVAlign } : {}),
      ...(a.textWarp ? { 'data-text-warp': a.textWarp } : {}),
      ...(a.fixedHeight ? { 'data-fixed-height': '' } : {}),
      ...(fill ? { 'data-fill': fill } : {}),
      ...(stroke ? { 'data-stroke': stroke } : {}),
      ...(a.strokeWidthPt !== 1 ? { 'data-stroke-width': String(a.strokeWidthPt) } : {}),
      ...(a.strokeDash ? { 'data-stroke-dash': a.strokeDash } : {}),
      ...(a.fillGradient ? { 'data-fill-gradient': JSON.stringify(a.fillGradient) } : {}),
      ...(a.shadow ? { 'data-shadow': JSON.stringify(a.shadow) } : {}),
      ...(look.glow ? { 'data-glow': String(glowReach(look)) } : {}),
      ...(a.fillOpacity != null ? { 'data-fill-opacity': String(a.fillOpacity) } : {}),
      ...(a.paddingCm !== TEXTBOX_PADDING_CM ? { 'data-padding': String(a.paddingCm) } : {}),
      ...(a.paddingTopCm != null ? { 'data-padding-top': String(a.paddingTopCm) } : {}),
      ...(a.paddingBottomCm != null ? { 'data-padding-bottom': String(a.paddingBottomCm) } : {}),
    }), 0];
  },

  addCommands() {
    return {
      // A fresh text box beside the caret's paragraph, anchored at its start, at the side its
      // lines end on; attrs naming a wrap (a drawn shape) go where the caret is. The caret is
      // inside, with attrs the box selected. Inside a box it would nest: it follows that block.
      insertTextBox:
        (attrs?: Partial<TextBoxAttrs>, content?: PMNode) =>
        ({ state, dispatch, editor }) => {
          const type = state.schema.nodes.textBox;
          const paraType = state.schema.nodes.paragraph;
          // Content given goes in with the box, one insertion (a recorded change marks it whole).
          const para = content ?? paraType?.createAndFill();
          // Not in a note: both products refuse a frame there, and the ODT note body
          // holds inline content only.
          if (!type || !paraType || !para || inNote(state)) return false;
          const { $from } = state.selection;
          const nested = boxDepthAt($from) >= 0 && $from.depth >= 1;
          const $line = $from.parent.isTextblock ? $from : Selection.findFrom($from, 1, true)?.$from ?? $from;
          const at = nested ? $from.after(1) : attrs?.wrap ? state.selection.from : $line.parent.isTextblock ? anchorStart($line) : $line.pos;
          if (dispatch) {
            const width = attrs?.width ?? DEFAULT_WIDTH_PX, height = attrs?.height ?? DEFAULT_HEIGHT_PX;
            const place = attrs?.wrap ? { width } : besideAt(editor, at, nested ? editor.view.nodeDOM($from.before(1)) : null, width, height);
            const box = type.create({ ...attrs, ...place, height }, para);
            const tr = state.tr.insert(at, nested ? paraType.create(null, box) : box);
            // The box's own first text position: one more where a paragraph wraps it.
            tr.setSelection(attrs ? NodeSelection.create(tr.doc, at + (nested ? 1 : 0)) : TextSelection.create(tr.doc, at + (nested ? 3 : 2)));
            dispatch(tr.setMeta(FRAME_PLACED, true).scrollIntoView());
          }
          return true;
        },

      // The alignment of the paragraph an in-line box sits in — which is what places it,
      // and what both formats write. Its own command because the caret is usually inside
      // the box, where the generic one would align the box's own paragraph instead.
      setTextBoxAlign:
        (align: string | null) =>
        ({ state, dispatch }) => {
          const found = findTextBox(state);
          if (!found) return false;
          const $box = state.doc.resolve(found.pos);
          if (!$box.parent.type.spec.attrs?.textAlign) return false;
          if (dispatch) {
            dispatch(state.tr.setNodeMarkup($box.before(), undefined, { ...$box.parent.attrs, textAlign: align }));
          }
          return true;
        },

      // Update attrs of the selected box or the box enclosing the cursor.
      setTextBoxAttrs:
        (attrs: Partial<TextBoxAttrs>) =>
        ({ state, dispatch, view }) => {
          const found = findTextBox(state);
          if (!found) return false;
          if (dispatch) {
            const was = found.node.attrs as TextBoxAttrs;
            // A box turned into a line leaves the text, in front of it: as LibreOffice
            // draws a new line, and so that both its ends can be dragged anywhere. One the text
            // wrapped round stays where it shows.
            const frees = attrs.shapeKind && isLineKind(attrs.shapeKind) && !isLineKind(was.shapeKind)
              && was.wrap !== 'through' && !attrs.wrap;
            const shown = frees ? frameOffsets(view, found.pos) : null;
            const freed = frees ? { wrap: 'through' as const, ...droppedFrameAttrs('through', true, was.wrap),
              ...(shown ? { wrapOffset: shown.x, wrapOffsetY: shown.y } : {}) } : {};
            // A box that starts to wrap without a gap of its own takes a new frame's.
            const gap = attrs.wrap && attrs.wrap !== 'inline' && attrs.wrap !== 'through' && was.wrapDist == null && attrs.wrapDist === undefined
              ? { wrapDist: BOX_WRAP_GAP } : {};
            // A fill picked is the whole fill: it replaces a gradient, a pattern and a picture.
            const solid = 'fillColor' in attrs && !('fillGradient' in attrs) ? { fillGradient: null, ...(was.docxDrawing ? { docxDrawing: withoutDrawingSlots(was.docxDrawing, 'fill') } : {}) } : {};
            // Another height ends what an aligned box is moved up by (liftPx): it stays where it is shown.
            const dom = attrs.height !== undefined && attrs.height !== was.height && typeof was.wrapOffsetY === 'number' ? view.nodeDOM(found.pos) : null;
            const stay = dom instanceof HTMLElement && liftCm(dom) ? { wrapOffsetY: was.wrapOffsetY! - liftCm(dom) } : {};
            const tr = state.tr.setNodeMarkup(found.pos, undefined, { ...was, ...freed, ...gap, ...solid, ...stay, ...attrs });
            // As in commit(): a selected frame stays selected, its toolbar with it. A line
            // holds no text, so the caret it had moves out onto the frame.
            if (state.selection instanceof NodeSelection || isLineKind(attrs.shapeKind ?? was.shapeKind)) tr.setSelection(NodeSelection.create(tr.doc, found.pos));
            if (tr.doc.nodeAt(found.pos)?.attrs.wrap !== 'inline' && (!was.wrap || was.wrap === 'inline')) tr.setMeta(FRAME_PLACED, true);
            dispatch(tr);
          }
          return true;
        },
    };
  },

  // The frame holds editable blocks, so at its own first or last text position there is
  // no neighbouring one for the browser to walk to and the caret sits stuck. Step out to
  // the position the box occupies in its paragraph, which is where a character would be.
  addKeyboardShortcuts() {
    const escape = (dir: -1 | 1) => () => {
      const sel = this.editor.state.selection;
      if (!(sel instanceof TextSelection) || !sel.empty) return false;
      const $c = sel.$from;
      const d = boxDepthAt($c);
      if (d < 0) return false;
      const box = $c.node(d);
      const edge = dir < 0 ? Selection.atStart(box).from : Selection.atEnd(box).to;
      if (sel.from !== $c.start(d) + edge) return false;
      return this.editor.commands.setTextSelection(dir < 0 ? $c.before(d) : $c.after(d));
    };
    // Select-all inside a frame takes the frame's text, as in both word processors; with
    // all of it selected already the key goes on to the document.
    const selectAll = () => {
      const { state } = this.editor;
      const { $from, $to } = state.selection;
      const d = boxDepthAt($from);
      if (d < 0 || state.selection instanceof NodeSelection || boxDepthAt($to) !== d || $from.start(d) !== $to.start(d)) return false;
      const box = $from.node(d);
      const from = $from.start(d) + Selection.atStart(box).from;
      const to = $from.start(d) + Selection.atEnd(box).to;
      if (state.selection.from === from && state.selection.to === to) return false;
      return this.editor.commands.setTextSelection({ from, to });
    };
    // Escape leaves the text for the frame itself, selected; an open bar, dialog or menu
    // takes the key first, to close.
    const selectFrame = () => {
      if (Array.from(document.querySelectorAll('[role="dialog"], [role="menu"]')).some((el) => el.getClientRects().length)) return false;
      const sel = this.editor.state.selection;
      const d = sel instanceof NodeSelection ? -1 : boxDepthAt(sel.$from);
      return d >= 0 && this.editor.commands.setNodeSelection(sel.$from.before(d));
    };
    // Down from the frame's last line (or from the frame selected) goes on to the text it is
    // anchored in, up from its first line to before it; the browser would stop at its edge.
    const leave = (dir: -1 | 1) => () => {
      const { state, view } = this.editor;
      const sel = state.selection;
      let at: number;
      if (sel instanceof NodeSelection) {
        // A frame out of the line moves by the arrows instead (`nudgeFrame`).
        if (sel.node.type.name !== 'textBox' || frameOffsets(view, sel.from)) return false;
        at = dir < 0 ? sel.from : sel.to;
      } else {
        const d = boxDepthAt(sel.$head);
        if (d < 0 || !sel.empty || !view.endOfTextblock(dir < 0 ? 'up' : 'down')) return false;
        const $c = sel.$head;
        const box = $c.node(d);
        // Only from the box's first (last) textblock.
        const edge = $c.start(d) + (dir < 0 ? Selection.atStart(box).from : Selection.atEnd(box).to);
        if (edge !== (dir < 0 ? $c.start() : $c.end())) return false;
        at = dir < 0 ? $c.before(d) : $c.after(d);
      }
      view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(at), dir)).scrollIntoView());
      return true;
    };
    return { ArrowLeft: escape(-1), ArrowRight: escape(1), ArrowUp: leave(-1), ArrowDown: leave(1), 'Mod-a': selectAll, Escape: selectFrame };
  },

  addNodeView() {
    return ({ node, editor, getPos, view }) => new TextBoxView(node as PMNode, editor, getPos as () => number, view);
  },

  // Show the resize frame + handles (via .textbox-active) whenever the caret sits
  // inside a box, so a plain click into it reveals the editing frame like an image.
  addProseMirrorPlugins() {
    const clipboardSerializer = boxClipboardSerializer(this.editor.schema);
    return [
      typingMoves(intoEmptyBox),
      new Plugin({
        // A selection may not end inside a box it did not start in: deleting one
        // dissolves the frame and spills its text into the body. Grown to the box's
        // own bounds, the same delete takes the whole box, which is what both word
        // processors do.
        appendTransaction: (trs, _old, state) => {
          const sel = state.selection;
          if (!(sel instanceof TextSelection) || sel.empty) return null;
          const { $from, $to } = sel;
          const df = boxDepthAt($from);
          const dt = boxDepthAt($to);
          if (df === dt && (df < 0 || $from.start(df) === $to.start(df))) return null;
          const from = df < 0 ? sel.from : $from.before(df);
          const to = dt < 0 ? sel.to : $to.after(dt);
          return state.tr.setSelection(TextSelection.create(state.doc, from, to));
        },
        // A box in a box has nowhere to go in either format, so it never enters the
        // document. Only a step that carries one is worth the walk.
        filterTransaction: tr => {
          if (!tr.docChanged) return true;
          const carriesBox = tr.steps.some(step => {
            const slice = (step as unknown as { slice?: Slice }).slice;
            if (!slice) return false;
            let found = false;
            slice.content.descendants(n => {
              if (n.type.name === 'textBox') found = true;
              return !found;
            });
            return found;
          });
          return !carriesBox || !nestsBox(tr.doc);
        },
        // A box cut at its page's end (data-frame-cut) scrolls along with the caret; left, it
        // shows its beginning again, as it prints.
        view: () => ({
          update(view, prev) {
            const { selection } = view.state;
            if (view.state.doc !== prev.doc && view.dom.closest('.hf-zone')) markHiddenText([...view.dom.querySelectorAll<HTMLElement>('.textbox-node')]);
            if (boxDepthAt(prev.selection.$head) < 0 || prev.selection.eq(selection)) return;
            const at = boxDepthAt(selection.$head) < 0 ? null : view.domAtPos(selection.head).node;
            for (const el of view.dom.querySelectorAll('[data-frame-cut] .textbox-content')) if (!at || !el.contains(at)) el.scrollTop = 0;
          },
        }),
        props: {
          clipboardSerializer,
          // A frame selected whole stays on a stray keystroke, as in both word processors;
          // Delete, Backspace and Cut still take it. A picture is replaced, as there. An empty
          // one, as just drawn, has taken the text in by now (`intoEmptyBox`).
          handleTextInput: (view) => boxSelected(view.state),
          handleDOMEvents: {
            beforeinput(view, event) {
              if (!boxSelected(view.state) || !/^insert(Text|ReplacementText)?$/.test(event.inputType)) return false;
              event.preventDefault();
              return true;
            },
          },
          decorations(state) {
            const known = decoSets.get(state);
            if (known) return known;
            const { from, to } = state.selection;
            const selected = state.selection instanceof NodeSelection ? from : -1;
            const decos = boxRanges(state.doc).map(([pos, end]) => {
              const attrs: Record<string, string> = {};
              // Selected, or the caret inside: a caret just before the box is beside it,
              // which is where every zone's editor starts out.
              if (selected === pos || (from > pos && to < end)) attrs.class = 'textbox-active';
              // A frame nobody is editing is an atom to the browser. Left editable it
              // swallows the caret meant for the box's own place in the line — there is
              // no text position beside a box that starts its paragraph — and what is
              // typed there lands inside the frame.
              if (!(from > pos && to < end)) attrs.contenteditable = 'false';
              return Decoration.node(pos, end, attrs);
            });
            const set = DecorationSet.create(state.doc, decos);
            decoSets.set(state, set);
            return set;
          },
        },
      }),
    ];
  },
});

// After a press on a box's ring that started no drag, the box is selected again.
function keepPicked(view: EditorView, pos: () => number | undefined): void {
  let dragged = false;
  const drag = () => { dragged = true; };
  const up = () => {
    window.removeEventListener('dragstart', drag, true);
    setTimeout(() => {
      const at = pos();
      const sel = view.state.selection;
      if (dragged || typeof at !== 'number' || (sel instanceof NodeSelection && sel.from === at)) return;
      if (view.state.doc.nodeAt(at)?.type.name === 'textBox') view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)));
    });
  };
  window.addEventListener('dragstart', drag, true);
  window.addEventListener('mouseup', up, { capture: true, once: true });
}

// Puts the caret into the frame selected whole where it is still empty and can hold text.
function intoEmptyBox(tr: Transaction): boolean {
  const sel = tr.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'textBox' || isLineKind(sel.node.attrs.shapeKind)) return false;
  const only = sel.node.childCount === 1 ? sel.node.firstChild! : null;
  if (!only?.isTextblock || only.content.size) return false;
  tr.setSelection(TextSelection.create(tr.doc, sel.from + 2));
  return true;
}

const boxSelected = (state: EditorState) => state.selection instanceof NodeSelection && state.selection.node.type.name === 'textBox';

// Every view of a state asks for the same set, and a selection change keeps the doc:
// the walk runs once per doc and the set once per state, not once per pane.
const decoSets = new WeakMap<EditorState, DecorationSet>();
const boxesOf = new WeakMap<PMNode, [number, number][]>();
function boxRanges(doc: PMNode): [number, number][] {
  let out = boxesOf.get(doc);
  if (out) return out;
  out = [];
  // A box rides a paragraph's inline content, so the walk has to enter blocks.
  doc.descendants((node, pos) => {
    if (node.type.name !== 'textBox') return node.isBlock;
    out!.push([pos, pos + node.nodeSize]);
    return false;
  });
  boxesOf.set(doc, out);
  return out;
}

type Size = { w: number; h: number };

// A view still being built has no size, and the observer reports it once mounted; WebKit
// lays out the whole document even to answer 0 for a detached element.
const rotorSize = (el: HTMLElement): Size => el.isConnected ? { w: el.offsetWidth, h: el.offsetHeight } : { w: 0, h: 0 };

// One observer for every frame in the document: a per-view one is delivered in a
// callback of its own, so the browser lays the document out again between any two
// frames — 1.4 s on a document holding 450 of them.
const fitted = new WeakMap<Element, TextBoxView>();
let fitObserver: ResizeObserver | null = null;
// The preset table, loaded the first time a box needs it (`resolvePreset`).
let presetTable: typeof import('../../utils/shapePresets') | null = null;
let presetsLoading: Promise<void> | null = null;
const EMU_PER_PX = 9525;

function observeFit(rotor: HTMLElement, view: TextBoxView): void {
  fitted.set(rotor, view);
  // A round's reads before its writes: the size is offsetWidth's, which snaps to the
  // pixel grid the frame sits on and so is the rotor's own, not the observation's.
  fitObserver ??= new ResizeObserver((entries) => {
    const jobs = entries.map((e) => [fitted.get(e.target), rotorSize(e.target as HTMLElement)] as const);
    placeTogether(() => { for (const [view, size] of jobs) view?.refit(size); });
    // The body's boxes are looked at with each layout pass, a header's as they are sized.
    markHiddenText(entries.map((e) => e.target.parentElement!).filter((box) => box?.closest('.hf-zone')));
  });
  fitObserver.observe(rotor);
}

function unobserveFit(rotor: HTMLElement): void {
  fitObserver?.unobserve(rotor);
  fitted.delete(rotor);
}

// Node view: like ImageView, an axis-aligned wrapper reserves the rotated bounding box and
// a centered rotor carries fill/stroke/rotation plus the handles — but the rotor holds an
// editable contentDOM and auto-grows, so a ResizeObserver re-fits the wrapper.
class TextBoxView {
  dom: HTMLElement;
  private picked: HTMLElement | null = null;
  contentDOM: HTMLElement;
  private rotor: HTMLElement;
  private badge: HTMLElement;
  private node: PMNode;
  private editor: Editor;
  // The view this box renders in: a split or grid pane is its own, measured on its own.
  private view: EditorView;
  private getPos: () => number;
  private resizing = false;
  // Live offsets while a free drag runs (cm), added to the node's own by offX/offY.
  private dragBy: { x: number; y: number } | null = null;
  private dragX = 0;
  // The polygon outline, for a shape CSS cannot draw; null for the three it can.
  private outline: SVGSVGElement | null = null;
  // A preset's outline and text area for the size last drawn (`resolvePreset`).
  private live: { key: string; geo: ResolvedGeometry } | null = null;
  // The line and its arrow heads, for the kinds that are two endpoints, not a box.
  private unwaitKept: (() => void)[] = [];
  private lineSvg: SVGSVGElement | null = null;
  private lineEnds: HTMLElement[] = [];
  // A line's geometry while one of its ends is dragged, over the node's own attrs.
  private preview: Partial<TextBoxAttrs> | null = null;
  // The height (px) the box was last seen at, but for one being dragged.
  private shown = 0;
  // Half the height a turn adds to the wrapper, which a file's wrapOffsetY leaves out.
  private turn = 0;
  // Last text-area inset applied; guards the ResizeObserver feedback loop.
  private lastInset = '';
  // WordArt's warped copy of the text, shown while nobody edits the box.
  private warpSvg: SVGSVGElement | null = null;

  constructor(node: PMNode, editor: Editor, getPos: () => number, view: EditorView) {
    this.node = node;
    this.editor = editor;
    this.getPos = getPos;
    this.view = view;

    this.dom = document.createElement('div');
    this.dom.className = 'textbox-node';

    this.rotor = document.createElement('div');
    this.rotor.className = 'textbox-rotor';

    // Padding lives on the rotor, so the inset ring around the text is frame
    // (click-to-select) area rather than content.
    this.rotor.style.padding = ringCss(this.attrs());
    this.contentDOM = document.createElement('div');
    this.contentDOM.className = 'textbox-content';
    this.rotor.appendChild(this.contentDOM);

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
    // A line is grabbed by its two ends instead (CSS shows one set or the other).
    this.lineEnds = (['start', 'end'] as const).map(end => {
      const h = document.createElement('span');
      h.className = 'image-resize-handle textbox-line-end';
      h.addEventListener('mousedown', e => this.startEndpoint(e as MouseEvent, end));
      return this.rotor.appendChild(h);
    });

    this.dom.appendChild(this.rotor);

    this.badge = document.createElement('span');
    this.badge.className = 'image-size-badge';
    this.dom.appendChild(this.badge);

    // A mousedown on the frame ring (border, not the text area) object-selects the box
    // so it can be dragged/moved; clicks further inside place the caret and edit.
    this.dom.addEventListener('mousedown', e => this.onFrameMouseDown(e));

    // The rotor is out of flow and grows with its content; refit the wrapper to the
    // rotated bounding box whenever the rendered size changes (typing, resizing), and
    // re-fit an ellipse's text area to its now-current height.
    observeFit(this.rotor, this);

    this.applyAll();
  }

  private lift(): number { return this.shown ? Math.round(liftPx(this.node.attrs, this.shown) * 2540 / 96) / 1000 : 0; }

  // With the offset the box stands at: one aligned at the bottom or the middle has it moved up
  // by its share of what its text outgrew the file's height (liftPx).
  private attrs(): TextBoxAttrs {
    const a = this.node.attrs, up = this.lift();
    const own = up ? { ...a, wrapOffsetY: a.wrapOffsetY - up } : a;
    return boxAttrs(this.preview ? { ...own, ...this.preview } : own);
  }

  // The frame's offsets, carrying a running free drag (see ImageView).
  private offX(): unknown { return this.dragBy ? this.dragX + this.dragBy.x : this.attrs().wrapOffset; }
  // In the flow beside or between the text, where wrapOffsetY is a distance to sink by.
  private sinks(): boolean {
    const w = this.attrs().wrap;
    return (w === 'left' || w === 'right' || w === 'topBottom') && !this.inZone();
  }
  private offY(): unknown { const v = this.attrs().wrapOffsetY; return this.dragBy ? (typeof v === 'number' ? v : 0) + this.dragBy.y : v; }

  // Past its zone, as on an image (ImageView.pastZone).
  private pastZone(): boolean {
    const a = this.attrs();
    return (a.wrapFromBody || a.wrapFromPage) && this.inZone();
  }
  // Any box of a zone's own that is not in its line is out of the zone's text flow.
  // The mount, not editor.view: that is not there yet while a saved document builds.
  private inZone(): boolean {
    const el = this.editor.options.element as Element | { mount: HTMLElement } | null;
    const mount = el && 'mount' in el ? el.mount : el;
    return this.attrs().wrap !== 'inline' && !!mount?.closest?.('.hf-zone');
  }

  // A fixed box is exactly that tall and clips its overflow; any other grows with its text.
  // A drawn warp sets the box's text along its curve in an SVG over the box, in its first
  // run's look (the effects ride its text-shadow); the editable text shows instead while
  // the caret is in the box (`editor.css`). Any other warp leaves the plain text.
  private drawWarp(size?: Size): void {
    const a = this.attrs();
    if (!isDrawnWarp(a.textWarp) || isLineKind(a.shapeKind)) {
      this.warpSvg?.remove();
      this.warpSvg = null;
      delete this.dom.dataset.warp;
      return;
    }
    this.dom.dataset.warp = a.textWarp;
    const w = size?.w || a.width || DEFAULT_WIDTH_PX, h = size?.h || a.height || DEFAULT_HEIGHT_PX;
    if (!this.warpSvg) {
      this.warpSvg = document.createElementNS(SVG_NS, 'svg');
      this.warpSvg.setAttribute('class', 'textbox-warp');
      this.warpSvg.setAttribute('aria-hidden', 'true');
      this.rotor.appendChild(this.warpSvg);
    }
    const svg = this.warpSvg;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const walker = document.createTreeWalker(this.contentDOM, NodeFilter.SHOW_TEXT);
    let first = walker.nextNode();
    while (first && !first.textContent?.trim()) first = walker.nextNode();
    const el = first?.parentElement;
    const cs = el?.isConnected ? getComputedStyle(el) : null;
    const bends = fontworkScale(a.textWarp) === 'shape';
    const fs = Math.max(6, Math.min(parseFloat(cs?.fontSize ?? '') || 16, bends ? h / 4 : h / 2));
    const id = `warp-${++warpIds}`;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('id', id);
    path.setAttribute('d', warpPath(a.textWarp, w, h, fs));
    path.setAttribute('fill', 'none');
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('font-size', String(fs));
    text.setAttribute('text-anchor', 'middle');
    if (cs) {
      text.style.fontFamily = cs.fontFamily;
      text.style.fontWeight = cs.fontWeight;
      text.style.fontStyle = cs.fontStyle;
      text.style.fill = cs.color;
      text.style.textShadow = cs.textShadow;
    }
    const on = document.createElementNS(SVG_NS, 'textPath');
    on.setAttribute('href', `#${id}`);
    on.setAttribute('startOffset', '50%');
    on.textContent = this.node.textBetween(0, this.node.content.size, ' ', ' ').trim();
    svg.replaceChildren(path, text);
    text.appendChild(on);
    // Stretched along the whole curve, as both word processors fit WordArt to its path;
    // an arch or a circle keeps the font's size there.
    let len = 0;
    try { len = path.getTotalLength(); } catch { /* not laid out (jsdom) */ }
    if (len > 0 && on.textContent && !bends) {
      on.setAttribute('textLength', String(Math.round(len * 0.96)));
      on.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
  }

  private applyHeight(h: number | null): void {
    const fixed = this.attrs().fixedHeight && h != null;
    // Vertical text breaks its lines at the box's height, so that height is exact too.
    const exact = fixed || (!!this.attrs().textVertical && !!h);
    this.rotor.style.minHeight = !exact && h ? `${h}px` : '';
    this.rotor.style.height = exact ? `${h}px` : '';
    this.contentDOM.style.height = exact && !fixed ? '100%' : '';
    // The content clips, not the rotor: the resize handles sit on the rotor's edge.
    // Its edge is the inset's, where LibreOffice cuts the text too (probed).
    this.contentDOM.style.maxHeight = fixed ? '100%' : '';
    this.contentDOM.style.overflow = fixed ? 'clip' : '';
  }

  private applyAll(): void {
    const a = this.attrs();
    // A polygon shape paints its own fill and stroke, so the box behind it stays bare;
    // a line has no box at all, only the two endpoints it is drawn between.
    const own = !!SHAPES[a.shapeKind]?.points || !!a.shapePath;
    const line = isLineKind(a.shapeKind);
    const look = lookOf(a), poly = own || (drawsOutline(look) && !line);
    // A vertical line is a frame of no width, as a horizontal one is of no height.
    this.rotor.style.width = `${shapeWidthPx(a)}px`;
    this.applyHeight(a.height);
    this.dom.classList.toggle('textbox-is-line', line);
    // The outline covers the padding box, so the frame's own ring moves to the text
    // where a polygon draws it — applyShapeInset adds it back in.
    this.rotor.style.padding = own || line ? '0' : ringCss(a);
    const fill = normalizeColor(a.fillColor);
    const strokeColor = normalizeColor(a.strokeColor);
    this.rotor.style.background = poly || line ? 'transparent' : look.fill ? pictureFillCss(look.fill) : fill ? fillCss(a, fill) : 'transparent';
    // The text on a fill takes the ink that reads there, a warped line too (read below).
    this.contentDOM.className = `textbox-content ${line ? '' : look.fill ? inkClass('#FFFFFF') : inkClass(a.fillGradient ? a.fillGradient.stops.map((s) => s.color) : fill, a.fillOpacity ?? 1)}`.trim();
    // Plain black is an automatic line, which the allBlack theme draws light (editor.css).
    this.rotor.toggleAttribute('data-auto-line', strokeColor === '#000000');
    this.rotor.style.border = !poly && !line && strokeColor
      ? `${strokePx(a.strokeWidthPt)}px ${dashBorder(a.strokeDash)} ${strokeColor}`
      : 'none';
    this.rotor.style.borderRadius = shapeRadius(a.shapeKind, a.width || DEFAULT_WIDTH_PX, a.height || DEFAULT_HEIGHT_PX);
    this.rotor.style.transform = `translate(-50%, -50%) rotate(${a.rotation}deg)`;
    // A box drawn by its own background casts a box-shadow, which spares its text and handles
    // (and which html2canvas draws); a drawn outline casts the filter's.
    const boxed = !poly && !line;
    this.rotor.style.filter = boxed ? '' : castCss(a, look, true);
    this.rotor.style.boxShadow = boxed ? castCss(a, look, false) : '';
    this.awaitFill();
    // A line holds no text: the paragraph the schema requires stays in the document
    // (and in both exports' anchor), it just takes no room.
    this.contentDOM.style.display = line ? 'none' : '';
    this.drawWarp();
    // Vertical text: the browser flows it, so the box needs nothing but the mode.
    // WebKit has no sideways-lr: upward text reads top-down there (vertical-rl).
    this.contentDOM.style.writingMode = a.textVertical === 'up' && SIDEWAYS_LR ? 'sideways-lr'
      : a.textVertical ? 'vertical-rl' : '';
    // Said again for editor.css: a rule on [style*=…] with text under it restyles the whole
    // document at every inline style written above it.
    this.contentDOM.toggleAttribute('data-turned', !!a.textVertical);
    this.contentDOM.toggleAttribute('data-turned-up', a.textVertical === 'up' && SIDEWAYS_LR);
    this.contentDOM.style.boxSizing = a.textVertical ? 'border-box' : '';
    // Vertical anchor: the handles are absolute, so the rotor can flex its one child.
    this.rotor.style.display = a.textVAlign === 'top' && !a.textVertical ? '' : 'flex';
    this.rotor.style.flexDirection = 'column';
    // `safe`: text taller than a fixed box overflows from its top, as LibreOffice sets it.
    this.rotor.style.justifyContent = a.textVertical ? '' : a.textVAlign === 'middle' ? 'safe center' : a.textVAlign === 'bottom' ? 'safe flex-end' : '';
    // Vertical lines stack across the box, so the anchor counts across it too: top is the
    // side the first line stands on, the right one for top-to-bottom text (probed).
    const fromRight = !!a.textVertical && !(a.textVertical === 'up' && SIDEWAYS_LR);
    const far = a.textVAlign === 'bottom' ? !fromRight : fromRight;
    this.contentDOM.style.alignSelf = !a.textVertical ? '' : a.textVAlign === 'middle' ? 'center' : far ? 'flex-end' : 'flex-start';
    this.resolvePreset();
    this.applyOutline();
    this.applyLine();
    this.applyWrap();
    this.applyShapeInset();
    this.fitWrapper();
    // As on an image: a sunk frame measures what stands above it once it is in the document.
    if (this.sinks()) requestAnimationFrame(() => { if (this.sinks()) sinkFrame(this.view, this.dom, this.attrs(), this.turn); });
  }

  // A session's large picture fill may still be on its way: drawn once it is here, and the
  // other kept media asked for as well, so a save has them.
  private awaitFill(): void {
    this.unwaitKept.forEach((off) => off());
    this.unwaitKept = [];
    mapSrcs(this.attrs().docxDrawing, (v) => {
      if (shownSrc(v).startsWith(IDB_SRC)) this.unwaitKept.push(awaitImage(v.slice(IDB_SRC.length), () => this.applyAll(), this.dom));
      return v;
    });
  }

  // A line is drawn in real pixels, not the 0…100 box a polygon is stretched into: an
  // arrow head has to keep its shape however flat the frame is drawn.
  private applyLine(): void {
    const a = this.attrs();
    const w = a.width ?? DEFAULT_WIDTH_PX;
    const h = a.height ?? DEFAULT_LINE_HEIGHT_PX;
    const stroke = strokePx(a.strokeWidthPt);
    const headLen = arrowHeadPx(a.strokeWidthPt);
    // An outline's heads ride the same real-pixel layer, over the stretched outline.
    const paths = linePaths(a.shapeKind, w, h, a.flipV, headLen, a.flipH)
      ?? (a.shapePath && a.arrowHeads && a.strokeColor
        ? { line: '', heads: pathHeadPaths(this.live?.geo.path || a.shapePath, w, h, a.arrowHeads, headLen) } : null);
    if (!paths) {
      this.lineSvg?.remove();
      this.lineSvg = null;
      return;
    }
    if (!this.lineSvg) {
      this.lineSvg = document.createElementNS(SVG_NS, 'svg');
      this.lineSvg.setAttribute('class', 'textbox-line');
      this.rotor.insertBefore(this.lineSvg, this.rotor.firstChild);
    }
    const color = normalizeColor(a.strokeColor) ?? '#000000';
    // A frame of no height (the divider line both word processors write) would give the
    // SVG a zero-high viewport, and that turns rendering off entirely — the stroke needs
    // one of its own, which it then overflows by half as it does in any flat frame.
    const vh = Math.max(h, stroke);
    const vw = Math.max(w, stroke);
    this.lineSvg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    this.lineSvg.setAttribute('width', `${vw}`);
    this.lineSvg.setAttribute('height', `${vh}`);
    this.lineSvg.style.height = `${vh}px`;
    if (isLineKind(a.shapeKind)) {
      const [x1, y1] = [a.flipH ? w : 0, a.flipV ? h : 0];
      [[x1, y1], [w - x1, h - y1]].forEach(([x, y], i) => {
        this.lineEnds[i].style.left = `${x - 5}px`;
        this.lineEnds[i].style.top = `${y - 5}px`;
      });
    }
    this.lineSvg.replaceChildren();
    if (paths.line && isLineKind(a.shapeKind)) {
      // Wide enough to grab a hairline, and the one thing a line is hit on.
      const hit = document.createElementNS(SVG_NS, 'path');
      hit.setAttribute('d', paths.line);
      hit.setAttribute('stroke', 'transparent');
      hit.setAttribute('stroke-width', String(Math.max(stroke, 10)));
      this.lineSvg.appendChild(hit);
    }
    if (paths.line) {
      const line = document.createElementNS(SVG_NS, 'path');
      line.setAttribute('d', paths.line);
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', color);
      line.setAttribute('stroke-width', String(stroke));
      const dashes = dashArray(a.strokeDash, stroke);
      if (dashes) line.setAttribute('stroke-dasharray', dashes);
      this.lineSvg.appendChild(line);
    }
    for (const d of paths.heads) {
      const head = document.createElementNS(SVG_NS, 'path');
      head.setAttribute('d', d);
      head.setAttribute('fill', color);
      this.lineSvg.appendChild(head);
    }
  }

  // The outline of a shape CSS can't draw, behind the text. preserveAspectRatio="none"
  // stretches the 0…100 box to the frame, and non-scaling-stroke keeps the line even
  // width under that distortion.
  private applyOutline(): void {
    const a = this.attrs();
    const look = lookOf(a), w = a.width || DEFAULT_WIDTH_PX, h = a.height || DEFAULT_HEIGHT_PX;
    const d = this.live?.geo.path || shapePath(a.shapeKind, a.shapePath) || (drawsOutline(look) && !isLineKind(a.shapeKind) ? boxPath(a.shapeKind, w, h) : null);
    this.dom.classList.toggle('textbox-outlined', !!d);
    if (!d) {
      this.outline?.remove();
      this.outline = null;
      return;
    }
    if (!this.outline) {
      this.outline = document.createElementNS(SVG_NS, 'svg');
      this.outline.setAttribute('class', 'textbox-outline');
      this.outline.setAttribute('viewBox', '0 0 100 100');
      this.outline.setAttribute('preserveAspectRatio', 'none');
      this.rotor.insertBefore(this.outline, this.rotor.firstChild);
    }
    // Faces filled only, shaded or stroked only (`outlineLayers`) each take a path: the
    // fills in drawing order, then the lines over them.
    const { fills, stroke: lines } = outlineLayers(d);
    const fill = normalizeColor(a.fillColor);
    const stroke = normalizeColor(a.strokeColor) ?? 'none';
    // An outline none of whose parts closes is stroked only, whatever fill its style
    // declares — which is how both products draw a polyline.
    const grad = fill && a.fillGradient ? this.outlineGradient(a.fillGradient, w, h) : null;
    const [picture, soft] = this.outlineDefs(look, w, h);
    const layers = fills.map((f) => ({ d: f.d, fill: !f.d.includes('Z') ? 'none' : picture ?? (fill ? grad ?? shadeColor(fill, f.shade) : 'none'), stroke: 'none' }));
    if (layers.length === 1 && fills[0].d === lines) layers[0].stroke = stroke;
    else layers.push({ d: lines, fill: 'none', stroke });
    const paths = Array.from(this.outline.querySelectorAll(':scope > path'));
    layers.forEach((l, i) => {
      const p = paths[i] ?? this.outline!.appendChild(document.createElementNS(SVG_NS, 'path'));
      p.setAttribute('vector-effect', 'non-scaling-stroke');
      p.setAttribute('d', l.d);
      p.setAttribute('fill', l.fill);
      if (a.fillOpacity != null) p.setAttribute('fill-opacity', String(a.fillOpacity)); else p.removeAttribute('fill-opacity');
      p.setAttribute('stroke', l.stroke);
      p.setAttribute('stroke-width', String(strokePx(a.strokeWidthPt)));
      if (soft) p.setAttribute('filter', soft); else p.removeAttribute('filter');
      const dashes = dashArray(a.strokeDash, strokePx(a.strokeWidthPt));
      if (dashes) p.setAttribute('stroke-dasharray', dashes); else p.removeAttribute('stroke-dasharray');
    });
    paths.slice(layers.length).forEach((p) => p.remove());
  }

  // A picture fill's pattern and a soft edge's filter, in the stretched 0…100 viewBox;
  // returns the paint and the filter referring to them. Visible on its own: a zone's copies
  // share the ids, and the first is its hidden measure's.
  private outlineDefs(look: DrawnLook, w: number, h: number): [string | null, string | null] {
    const { fill, soft } = look;
    let defs = this.outline!.querySelector('defs');
    if (!fill && !soft) { defs?.remove(); return [null, null]; }
    if (!defs) {
      defs = this.outline!.insertBefore(document.createElementNS(SVG_NS, 'defs'), this.outline!.firstChild);
      defs.id = `tbx-defs-${++gradientIds}`;
    }
    const id = defs.id, r = softRadius(soft ?? 0, w, h), [rx, ry] = [(100 * r) / w, (100 * r) / h];
    const [tw, th] = fill?.tile ? [(100 * fill.tile[0]) / w, (100 * fill.tile[1]) / h] : [100, 100];
    defs.innerHTML = (fill ? `<pattern id="${id}-fill" style="visibility:visible" patternUnits="userSpaceOnUse" width="${tw}" height="${th}"><image width="${tw}" height="${th}" preserveAspectRatio="none"/></pattern>` : '')
      + (soft ? `<filter id="${id}-soft" filterUnits="userSpaceOnUse" x="${-rx}" y="${-ry}" width="${100 + 2 * rx}" height="${100 + 2 * ry}">${softEdge(rx, ry)}`
        + '<feComposite in="SourceGraphic" in2="soft" operator="in"/></filter>' : '');
    if (fill) defs.querySelector('image')!.setAttribute('href', fill.url);
    return [fill ? `url(#${id}-fill)` : null, soft ? `url(#${id}-soft)` : null];
  }

  // The outline's gradient, laid out in the box's pixels as CSS lays out the plain box's
  // and scaled into the stretched 0…100 viewBox; returns the paint referring to it.
  private outlineGradient(g: FillGradient, w: number, h: number): string {
    let el = this.outline!.querySelector('linearGradient');
    if (!el) {
      el = this.outline!.insertBefore(document.createElementNS(SVG_NS, 'linearGradient'), this.outline!.firstChild);
      el.id = `tbx-grad-${++gradientIds}`;
      el.setAttribute('gradientUnits', 'userSpaceOnUse');
    }
    const [x1, y1, x2, y2] = gradientLine(g.angle, w, h);
    Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => el!.setAttribute(k, String(v)));
    el.setAttribute('gradientTransform', `scale(${100 / w} ${100 / h})`);
    el.replaceChildren(...g.stops.map((s) => {
      const stop = document.createElementNS(SVG_NS, 'stop');
      stop.setAttribute('offset', String(s.pos));
      stop.setAttribute('stop-color', s.color);
      return stop;
    }));
    return `url(#${el.id})`;
  }

  // A preset is redrawn from its formulas at the size the box renders at, so a corner
  // or a depth keeps its measure however the box is stretched. The table loads once;
  // until then the snapshot in `shapePath` draws.
  private resolvePreset(size?: Size): void {
    const preset = this.attrs().shapePreset;
    if (!preset) { this.live = null; return; }
    if (!presetTable) {
      presetsLoading ??= import('../../utils/shapePresets').then((m) => { presetTable = m; });
      presetsLoading.then(() => { if (this.attrs().shapePreset) this.applyAll(); }, () => {});
      return;
    }
    const a = this.attrs();
    const { w, h } = size ?? { w: a.width ?? DEFAULT_WIDTH_PX, h: a.height ?? DEFAULT_HEIGHT_PX };
    if (!w || !h) return;
    const key = `${JSON.stringify(preset)} ${Math.round(w)} ${Math.round(h)}`;
    if (this.live?.key === key) return;
    const geo = presetTable.presetGeometry(preset, w * EMU_PER_PX, h * EMU_PER_PX);
    this.live = geo.path ? { key, geo } : null;
    this.applyOutline();
    this.applyLine();
  }

  // Pad the content into the shape's own text area — the ellipse's inscribed rectangle,
  // a polygon's `textArea` — so text stays inside the outline. The vertical inset feeds
  // back into the auto-grown height, so rewrite it only past a threshold; the
  // ResizeObserver then settles (every ratio below 0.5 converges).
  private applyShapeInset(size?: Size): void {
    const kind = this.attrs().shapeKind;
    const area = SHAPES[kind]?.textArea ?? (this.live ? this.live.geo.textArea : this.attrs().shapeTextArea);
    if (kind !== 'ellipse' && !area) {
      if (this.contentDOM.style.padding) this.contentDOM.style.padding = '';
      this.lastInset = '';
      return;
    }
    const { w, h } = size ?? rotorSize(this.rotor);
    if (!w || !h) return;
    const [l, t, r, b] = area
      ? [area[0] / 100, area[1] / 100, 1 - area[2] / 100, 1 - area[3] / 100]
      : [ELLIPSE_INSET_RATIO, ELLIPSE_INSET_RATIO, ELLIPSE_INSET_RATIO, ELLIPSE_INSET_RATIO];
    // Whole px: the inset feeds back into the height, and rounding is what settles it.
    // A polygon carries the frame's own ring here, its rotor having none.
    const ring = area ? paddingPx(this.attrs().paddingCm) : 0;
    const px = (v: number, base: number) => `${Math.round(v * base + ring)}px`;
    const inset = `${px(t, h)} ${px(r, w)} ${px(b, h)} ${px(l, w)}`;
    if (inset === this.lastInset) return;
    this.lastInset = inset;
    this.contentDOM.style.padding = inset;
  }

  // The wrapper's width before the ResizeObserver has measured the mounted rotor:
  // the attr size through the same rotation math (a construction-time margin computed
  // with 0 shoved a right float its whole width off the column).
  private wrapperWidth(): number {
    const set = parseFloat(this.dom.style.width);
    if (set) return set;
    const a = this.attrs();
    const rad = (a.rotation * Math.PI) / 180;
    const w = shapeWidthPx(a);
    return Math.abs(w * Math.cos(rad)) + Math.abs((a.height || 0) * Math.sin(rad));
  }

  // Size the wrapper to the rotor's rotated bounding box so surrounding text
  // reserves the right space (same math as ImageView.applyLayout).
  private fitWrapper(size?: Size): void {
    const { w, h } = size ?? rotorSize(this.rotor);
    // A straight line may be flat either way; only the detached frame has neither.
    if (isLineKind(this.attrs().shapeKind) ? !w && !h : !w || !h) return;
    // Out of the flow nothing is reserved and the offsets place the unrotated box, as
    // both formats do, so it turns about a centre that stays put.
    const rad = this.attrs().wrap === 'through' || this.inZone() ? 0 : (this.attrs().rotation * Math.PI) / 180;
    const bw = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
    const bh = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
    // A band-wrapped frame spans the column instead (applyWrap), which is what keeps
    // text off its sides; only its height is the frame's.
    const band = this.attrs().wrap === 'topBottom';
    this.dom.style.width = band ? '100%' : `${bw}px`;
    this.dom.style.height = `${bh}px`;
    this.dom.style.setProperty('--frame-w', frameReach(bw, this.attrs().wrap === 'inline' ? null : this.offX()));
    this.turn = Math.max(0, bh - h) / 2;
    if (band) this.placeInBand(this.attrs());
  }

  // Float per wrap mode, exactly like ImageView.applyWrap: an inline node leaves the
  // line by floating, never by becoming a block box.
  private applyWrap(): void {
    const d = this.dom;
    const a = this.attrs();
    // Mirrors renderHTML's data-wrap, so one selector reaches a floating frame in the
    // live view and in generated static HTML alike (as on an image).
    if (a.wrap === 'inline') delete d.dataset.wrap; else d.dataset.wrap = a.wrap;
    if (this.lift()) d.dataset.lift = String(this.lift()); else delete d.dataset.lift;
    d.style.float = '';
    d.style.clear = '';
    d.style.position = '';
    d.style.zIndex = '';
    d.style.display = lookOf(this.attrs()).hidden ? 'none' : '';
    d.style.verticalAlign = '';
    d.style.margin = '';
    d.style.shapeOutside = '';
    delete d.dataset.sinkGap;
    delete d.dataset.sinkY;
    delete d.dataset.gapTop;
    this.rotor.style.left = '';
    clearPagePlace(d);
    markX(d, this.node.attrs, !!this.dragBy);
    if (a.wrap !== 'inline') d.style.zIndex = stackZ(true, a.zIndex, false);
    const edge = a.wrap === 'right' || (a.wrap !== 'left' && a.wrapAlign === 'right') ? 'right' : a.wrap !== 'left' && a.wrapAlign === 'center' ? 'center' : 'left';
    if (a.wrap !== 'through' && this.pastZone()) {
      applyRunThrough(d, this.offX(), this.offY(), true, a.wrapFromPage, a.wrapFromBody, a.zIndex);
      setAcross(d, edge, this.offX(), this.wrapperWidth());
    } else if (a.wrap !== 'through' && this.inZone()) {
      runInZone(this.view, d, edge, this.offX(), this.offY(), a.wrapDist, a.zIndex);
    } else if (a.wrap === 'left' || a.wrap === 'right') {
      d.style.float = a.wrap;
      const dist = sideStrokeGap({ ...a });
      d.style.margin = frameMargins(a.wrap, a.wrapOffset, this.wrapperWidth(), null, dist);
      unstackFloat(d, a.wrap, a.wrapOffset, dist);
      sinkFrame(this.view, d, { ...a, wrapDist: dist }, this.turn);
    } else if (a.wrap === 'through') {
      // Behind the text, which is what a shape with no run-through of its own exports as
      // — and under a picture behind the text too (-1), which is the order LibreOffice
      // paints a cover page in; a box the file puts in front of the text sits above both.
      applyRunThrough(d, this.offX(), this.offY(), a.inFront === true, a.wrapFromPage === true, a.wrapFromBody === true, a.zIndex, a.wrapFromCarrier === true);
      noteBodyAlign(d, { ...a });
      setAcross(d, edge, this.offX(), this.wrapperWidth());
      // Deferred: the frame has to be laid out before its own page can be read. Its
      // column only needs it in the document, so one already there lands at once.
      if (!a.wrapFromPage && !a.wrapFromBody && d.isConnected) placeInColumn(this.view, d);
      else placeFrameSoon(this.view, d);
    } else if (a.wrap === 'topBottom') {
      // A full-width float, as on an image: text may only flow above and below it, and
      // a block box on an inline node view splits the paragraph's inline content into
      // anonymous ones, which loses the following page-break spacer.
      d.style.float = 'left';
      d.style.clear = 'both';
      d.style.width = '100%';
      d.style.margin = frameMargins('topBottom', null, 0, a.wrapOffsetY, a.wrapDist);
      sinkFrame(this.view, d, a, this.turn);
      this.placeInBand(a);
    } else {
      // In the line: a box is a character, its bottom margin edge on the baseline and its
      // margins taken into the line (probed). inline-block keeps ProseMirror's inline view
      // intact where a block box would not.
      d.style.display ||= 'inline-block';
      d.style.margin = inlineMargin(a.wrapDist);
    }
  }

  // Where the frame sits across a band it spans: the wrapper is the whole column, so
  // this moves the rotor, which CSS centres in it — which is already `center`.
  private placeInBand(a: TextBoxAttrs): void {
    const half = (parseFloat(this.rotor.style.width) || 0) / 2;
    if (typeof a.wrapOffset === 'number') {
      this.rotor.style.left = `${Math.round(cmToPx(a.wrapOffset)) + half}px`;
    } else if (a.wrapAlign === 'right') {
      this.rotor.style.left = `calc(100% - ${half}px)`;
    } else if (a.wrapAlign !== 'center') {
      this.rotor.style.left = `${half}px`;
    }
  }

  // The resize/rotate handles and the badge — always ours, never ProseMirror's.
  private isOwnUi(t: EventTarget | null): boolean {
    return (
      t instanceof HTMLElement &&
      (t.classList.contains('image-resize-handle') ||
        t.classList.contains('image-rotate-handle') ||
        t === this.badge)
    );
  }

  // Frame hit test: the border plus a few px of the inner padding ring
  // select the box; anywhere further inside is text area. An outline is hit where CSS
  // lets it be: on the shape but off its text. Rotation-aware (the point
  // is un-rotated into the rotor's own axes) and zoom-aware.
  private isFrameHit(e: MouseEvent): boolean {
    if (this.outline) return this.outline.contains(e.target as globalThis.Node);
    if (isLineKind(this.attrs().shapeKind)) return !!this.lineSvg?.contains(e.target as globalThis.Node);
    const r = this.rotor.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const zoom = this.dom.getBoundingClientRect().width / this.dom.offsetWidth || 1;
    const rad = (-this.attrs().rotation * Math.PI) / 180;
    const dx = (e.clientX - cx) / zoom;
    const dy = (e.clientY - cy) / zoom;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    const hw = this.rotor.offsetWidth / 2;
    const hh = this.rotor.offsetHeight / 2;
    const RING = 6;
    const inside = Math.abs(lx) <= hw + 2 && Math.abs(ly) <= hh + 2;
    const nearEdge = Math.abs(lx) >= hw - RING || Math.abs(ly) >= hh - RING;
    return inside && nearEdge;
  }

  // Whether the caret sits in this box's text — the one state in which the frame is
  // editable, and so the one in which the browser places a caret in it by itself.
  private editing(state: EditorState): boolean {
    const pos = this.getPos();
    return typeof pos === 'number' && state.selection.from > pos && state.selection.to < pos + this.node.nodeSize;
  }

  private onFrameMouseDown(e: MouseEvent): void {
    if (this.isOwnUi(e.target)) return;
    const pos = this.getPos();
    if (typeof pos !== 'number') return;
    const view = this.view;
    if (deferToGroup(view, pos, e)) return;
    const already = view.state.selection instanceof NodeSelection && view.state.selection.from === pos;
    if (this.isFrameHit(e)) {
      if (shiftPickFrame(view, pos, e)) return;
      const sel = view.state.selection;
      if (this.attrs().wrap === 'through' && sel instanceof FrameSelection && sel.positions.includes(pos)) {
        e.preventDefault();
        takeFocus(view);
        startGroupMove(e, view, this.dom, pos, this.node.attrs, (by) => { this.dragBy = by; this.applyWrap(); });
        return;
      }
      // The selected box is draggable, so the same press may start a native drag; one that
      // ends without a drag gets the selection back, which the browser's caret took.
      // Out of the flow the box moves by its own offsets, so its press is ours alone.
      const free = this.attrs().wrap === 'through' || this.inZone();
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
      if (!free && this.attrs().wrap !== 'inline') {
        takeFocus(view);
        startWrappedDrag(e, view, pos, dragCopies(e));
        return;
      }
      if (!already && free) e.preventDefault();
      else if (!already) keepPicked(view, () => this.getPos());
      takeFocus(view);
      if (free) {
        this.dragX = freeDragX(view, this.dom, this.attrs().wrapOffset);
        const copy = dragCopies(e);
        startFreeMove(e, this.dom, { ...this.attrs(), wrapOffset: this.dragX }, by => { this.dragBy = by; this.applyWrap(); },
          offsets => {
            const at = this.getPos();
            if (offsets && typeof at === 'number') this.editor.view.dispatch(freeMoveTr(this.editor.state, at, offsets, copy));
          });
      }
    } else if (!this.editing(view.state) || !e.isTrusted) {
      // Body click on a box nobody is editing: the frame is not editable yet, so the
      // browser places no caret in it. Do it ourselves at the click point — also for a
      // click handed on to a box behind the text, which the browser never saw.
      e.preventDefault();
      const from = pos + 1, to = pos + this.node.nodeSize - 1;
      const hit = posAtPoint(view, e.clientX, e.clientY)?.pos;
      const target = hit != null && hit >= from && hit <= to ? hit : from;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)));
      view.focus();
    }
  }

  private showBadge(w: number, h: number): void {
    const len = (px: number) => formatLength((px * 2.54) / 96, true);
    this.badge.textContent = `${t().image.width} ${len(w)} × ${t().image.height} ${len(h)}`;
    this.badge.style.display = 'block';
  }

  private commit(attrs: Partial<TextBoxAttrs>): void {
    const pos = this.getPos();
    if (typeof pos !== 'number') return;
    const { state } = this.editor;
    const tr = state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, ...attrs });
    // Replacing the node's markup maps a selection of it to a caret; the frame stays selected.
    if (state.selection instanceof NodeSelection && state.selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, pos));
    this.editor.view.dispatch(tr);
  }

  // Largest width the box may take: the page text column.
  private boxMaxWidth(): number {
    const box = this.dom.closest('.tiptap') as HTMLElement | null;
    if (!box) return 10000;
    const cs = getComputedStyle(box);
    const w = box.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0');
    return Math.max(MIN_SIZE_PX, (w || 10000) + pageRoomExtra(box));
  }

  // Drag math mirrors ImageView.startResize (zoom-aware, deltas un-rotated onto the
  // box's own axes); the committed height is a min-height, so content never clips.
  private startResize(event: MouseEvent, cfg: typeof HANDLES[number]): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.editor.isEditable) return;
    takeFocus(this.view);

    const startW = this.rotor.offsetWidth;
    const startH = this.rotor.offsetHeight;
    if (!startW || !startH) return;
    const aspect = startW / startH;
    const deg = this.attrs().rotation;
    const th = (deg * Math.PI) / 180;
    const cosT = Math.cos(th);
    const sinT = Math.sin(th);
    const zoom = this.dom.getBoundingClientRect().width / this.dom.offsetWidth || 1;
    const maxW = this.boxMaxWidth();
    const maxH = pageContentHeightPx(this.dom);
    const sx = event.clientX;
    const sy = event.clientY;
    const win = this.dom.ownerDocument.defaultView ?? window;
    let lastW = startW;
    let lastH = startH;
    let moved = false;
    this.resizing = true;

    const move = (e: MouseEvent): void => {
      if (!e.buttons) { finish(); return; }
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
      this.rotor.style.width = `${lastW}px`;
      this.applyHeight(lastH);
      this.applyShapeInset();
      this.fitWrapper();
      this.showBadge(lastW, lastH);
    };
    const finish = (): void => {
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', finish);
      this.badge.style.display = 'none';
      this.resizing = false;
      if (moved) this.commit({ width: lastW, height: lastH, ...(this.lift() ? { wrapOffsetY: this.attrs().wrapOffsetY } : {}) });
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', finish);
  }

  private startRotate(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.editor.isEditable) return;
    takeFocus(this.view);

    const rect = this.dom.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const win = this.dom.ownerDocument.defaultView ?? window;
    // A grip that stands below the frame (`.grip-below`) points the other way.
    const up = this.dom.classList.contains('grip-below') ? 270 : 90;
    let lastDeg = this.attrs().rotation;
    let moved = false;

    const move = (e: MouseEvent): void => {
      if (!e.buttons) { finish(); return; }
      let ang = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI + up;
      if (e.shiftKey) ang = Math.round(ang / 15) * 15;
      lastDeg = ((Math.round(ang) % 360) + 360) % 360;
      moved = true;
      this.rotor.style.transform = `translate(-50%, -50%) rotate(${lastDeg}deg)`;
      this.fitWrapper();
    };
    const finish = (): void => {
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', finish);
      if (moved) this.commit({ rotation: lastDeg });
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', finish);
  }

  // Drag one end of a line while the other stays put, as both word processors do. The
  // frame is the two ends' bounding box and the flips say which corner starts; a rotated
  // line's ends are rotated into it. Out of the flow the box's corner moves with them.
  private startEndpoint(event: MouseEvent, end: 'start' | 'end'): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.editor.isEditable) return;
    takeFocus(this.view);
    const a = this.attrs();
    const w = a.width ?? DEFAULT_WIDTH_PX;
    const h = a.height ?? DEFAULT_LINE_HEIGHT_PX;
    const th = (a.rotation * Math.PI) / 180;
    const turn = ([x, y]: number[]) => [
      w / 2 + (x - w / 2) * Math.cos(th) - (y - h / 2) * Math.sin(th),
      h / 2 + (x - w / 2) * Math.sin(th) + (y - h / 2) * Math.cos(th),
    ];
    const p0 = [a.flipH ? w : 0, a.flipV ? h : 0];
    const ends = [turn(p0), turn([w - p0[0], h - p0[1]])];
    const [moving, fixed] = end === 'start' ? [ends[0], ends[1]] : [ends[1], ends[0]];
    const free = a.wrap === 'through' || this.inZone();
    const view = this.view;
    if (free) this.dragX = freeDragX(view, this.dom, a.wrapOffset);
    const zoom = this.dom.getBoundingClientRect().width / this.dom.offsetWidth || 1;
    const cm = (px: number) => Math.round((px * 2.54 * 1000) / 96) / 1000;
    const sx = event.clientX;
    const sy = event.clientY;
    const win = this.dom.ownerDocument.defaultView ?? window;
    let geo: Partial<TextBoxAttrs> | null = null;
    let by = { x: 0, y: 0 };
    this.resizing = true;

    const move = (e: MouseEvent): void => {
      if (!e.buttons) { finish(); return; }
      let dx = moving[0] + (e.clientX - sx) / zoom - fixed[0];
      let dy = moving[1] + (e.clientY - sy) / zoom - fixed[1];
      if (e.shiftKey) {
        const len = Math.hypot(dx, dy);
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        dx = len * Math.cos(ang);
        dy = len * Math.sin(ang);
      }
      const p = [fixed[0] + dx, fixed[1] + dy];
      const [s, t] = end === 'start' ? [p, fixed] : [fixed, p];
      const nw = Math.round(Math.abs(t[0] - s[0]));
      const nh = Math.round(Math.abs(t[1] - s[1]));
      if (!nw && !nh) return;
      geo = { width: nw, height: nh, flipH: s[0] > t[0], flipV: s[1] > t[1], rotation: 0 };
      by = { x: cm(Math.min(s[0], t[0])), y: cm(Math.min(s[1], t[1])) };
      this.preview = geo;
      if (free) this.dragBy = by;
      this.applyAll();
      this.showBadge(nw, nh);
    };
    const finish = (): void => {
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', finish);
      this.badge.style.display = 'none';
      this.resizing = false;
      this.preview = null;
      this.dragBy = null;
      if (!geo) return;
      const y = a.wrapOffsetY;
      this.commit(free
        ? { ...geo, wrapOffset: this.dragX + by.x, wrapOffsetY: (typeof y === 'number' ? y : 0) + by.y }
        : geo);
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', finish);
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    // Everything applyAll writes comes from the attrs; text typed inside the box carries
    // the same attrs object, and the observer refits what that grows.
    const drawn = node.attrs === this.node.attrs;
    const retext = node !== this.node;
    this.node = node;
    // Never touch contentDOM children — ProseMirror owns them.
    if (!this.resizing && !drawn) this.applyAll();
    else if (retext && this.warpSvg) this.drawWarp();
    return true;
  }

  selectNode(): void {
    this.dom.classList.add('textbox-selected');
    this.picked = pickFrame(this.dom);
    // Draggable only while node-selected, so selecting text inside the box never
    // starts a native drag.
    this.dom.draggable = true;
  }

  deselectNode(): void {
    this.dom.classList.remove('textbox-selected');
    this.picked = pickFrame(this.picked, false);
    this.dom.draggable = false;
  }

  ignoreMutation(m: MutationRecord | { type: 'selection'; target: globalThis.Node }): boolean {
    // The ellipse inset padding we write to contentDOM is our own styling, not a content
    // edit — without this PM rebuilds the node view mid-resize and the wrapper collapses.
    if (m.type === 'attributes' && m.target === this.contentDOM) return true;
    return !this.contentDOM.contains(m.target);
  }

  // Mouse events on the frame ring/handles are ours (selection, resize, rotate);
  // clicks further inside pass through so ProseMirror places the caret and edits.
  stopEvent(event: Event): boolean {
    if (!event.type.startsWith('mouse')) return false;
    if (this.isOwnUi(event.target)) return true;
    // Every mouse event on a frame nobody is editing is ours: onFrameMouseDown has
    // placed the selection already, and ProseMirror would put it somewhere else.
    return this.isFrameHit(event as MouseEvent) || !this.editing(this.editor.state);
  }

  // What the shared observer reports, so nothing here reads the rotor back: one
  // frame's write between two reads is a forced layout per frame in the document.
  refit(size: Size): void {
    if (!this.resizing && size.h) this.shown = size.h;
    if (this.warpSvg) this.drawWarp(size);
    if (size.w && size.h) this.rotor.style.borderRadius = shapeRadius(this.attrs().shapeKind, size.w, size.h);
    this.resolvePreset(size);
    this.applyShapeInset(size);
    const height = this.dom.style.height;
    this.fitWrapper(size);
    if (this.dom.style.height !== height && this.attrs().wrap !== 'through') repaginateResized(this.view);
    // A right float's margin is computed from the wrapper width just set.
    this.applyWrap();
  }

  destroy(): void {
    this.unwaitKept.forEach((off) => off());
    unobserveFit(this.rotor);
    pickFrame(this.picked, false);
  }
}

export type TextBoxDebugEntry = {
  pos: number;
  attrs: TextBoxAttrs;
  textPreview: string;
  // What the node view actually rendered — to compare against the attrs when a
  // fill/stroke round-trips wrong (e.g. a stray blue background on import).
  rendered: { background: string; border: string } | null;
};

// Every textBox node's attrs plus its live rendered fill/stroke, for the dev Debug
// dump. Reads the .textbox-rotor's computed style via the view's DOM lookup.
// The inset ring as CSS: its top and bottom where the file gives them apart.
// A box of fixed height keeps it whatever its insets: a 0.08mm rule with Word's 0.127cm
// above and below is still 0.08mm tall in both word processors, with no room for text.
function ringCss(a: TextBoxAttrs): string {
  const px = (v: number) => `${v.toFixed(2)}px`;
  let top = paddingPx(a.paddingTopCm ?? a.paddingCm), bottom = paddingPx(a.paddingBottomCm ?? a.paddingCm);
  const h = a.height;
  if (a.fixedHeight && h != null && h > 0 && top + bottom > h) {
    const k = h / (top + bottom);
    top *= k; bottom *= k;
  }
  return `${px(top)} ${px(paddingPx(a.paddingCm))} ${px(bottom)}`;
}

// The document's JSON with every growing box's `shownHeight`, the height it renders at
// where that is above its own, else 0: a .docx writes it as the box's extent, ODT as the
// height of a frame without one and of a rotated box, which goes out as a shape.
type BoxJson = { type?: string; attrs?: Record<string, unknown>; content?: BoxJson[] };
export function withRenderedBoxHeights(view: EditorView): BoxJson {
  const heights: (number | null)[] = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'textBox') return true;
    const rotor = (view.nodeDOM(pos) as HTMLElement | null)?.querySelector?.<HTMLElement>('.textbox-rotor');
    const h = rotor?.offsetHeight ?? 0;
    heights.push(node.attrs.fixedHeight || !h ? null : h > (node.attrs.height ?? 0) + 0.5 ? h : 0);
    return false;
  });
  let i = 0;
  const walk = (n: BoxJson): BoxJson => {
    if (n.type === 'textBox') {
      const h = heights[i++];
      return h == null ? n : { ...n, attrs: { ...n.attrs, shownHeight: h } };
    }
    return n.content ? { ...n, content: n.content.map(walk) } : n;
  };
  return walk(view.state.doc.toJSON());
}

export function getTextBoxDebug(view: EditorView): TextBoxDebugEntry[] {
  const out: TextBoxDebugEntry[] = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'textBox') return;
    let rendered: TextBoxDebugEntry['rendered'] = null;
    const dom = view.nodeDOM(pos);
    const rotor = dom instanceof HTMLElement ? dom.querySelector('.textbox-rotor') : null;
    if (rotor && typeof getComputedStyle === 'function') {
      const cs = getComputedStyle(rotor);
      rendered = { background: cs.backgroundColor, border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}` };
    }
    out.push({
      pos,
      attrs: node.attrs as TextBoxAttrs,
      textPreview: (node.textContent ?? '').slice(0, 80),
      rendered,
    });
  });
  return out;
}

// A selected text box is one node whose range covers its own paragraphs, so the command
// would align the box's contents along with the block holding it — moving the frame and
// re-setting its text in one keystroke. With the frame selected only the block it sits
// in is meant; the caret inside the box still aligns that text.
export const TextAlignInFrames = TextAlign.extend({
  addCommands() {
    const base = this.parent?.() ?? {};
    const onBox = (align: string | null) => (props: CommandProps) =>
      props.state.selection instanceof NodeSelection
      && props.state.selection.node.type.name === 'textBox'
      && props.chain().setTextBoxAlign(align).run();
    // A table selected whole is aligned itself, as its move handle's selection is in both
    // word processors. One filling its column has no place to move to, and there is no
    // justified table: those align the text of every cell instead.
    const table = (props: CommandProps) => props.state.selection instanceof NodeSelection && props.state.selection.node.type.name === 'table';
    const onTable = (align: string | null) => (props: CommandProps) =>
      (align !== 'justify' && props.commands.setTableAlign((align ?? 'left') as 'left' | 'center' | 'right'))
      || onCells(align ? base.setTextAlign!(align) : base.unsetTextAlign!())(props);
    return {
      ...base,
      setTextAlign: (align: string) => (props: CommandProps) =>
        table(props) ? onTable(align)(props) : onBox(align)(props) || base.setTextAlign!(align)(props),
      unsetTextAlign: () => (props: CommandProps) =>
        table(props) ? onTable(null)(props) : onBox(null)(props) || base.unsetTextAlign!()(props),
    };
  },
});
