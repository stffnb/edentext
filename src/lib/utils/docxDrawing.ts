// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a DOCX picture or shape has that no attribute of its node holds, kept as one
// `docxDrawing` attribute: DrawingML by slot, the media it names, and the little of it that
// can be drawn (`d`). A slot goes back where the attributes in its key still say what they did.
import type { ShapeShadow } from './shapes';
import { asPictureOpacity } from './pictureLook';
import { fnv1a } from './hash';
import { keyOf, IDB_SRC, mapSrcs, shownSrc } from '../storage/imageStore';
import { asShapePreset, rgba, type DrawingMlPreset } from './shapes';
import type { ObjectPart } from './embeddedObject';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** The namespaces kept, by the prefix they are written with. */
const NS: Record<string, string> = {
  a: A,
  a14: 'http://schemas.microsoft.com/office/drawing/2010/main',
  asvg: 'http://schemas.microsoft.com/office/drawing/2016/SVG/main',
  adec: 'http://schemas.microsoft.com/office/drawing/2017/decorative',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  wp14: 'http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing',
};
const PREFIX = new Map(Object.entries(NS).map(([p, uri]) => [uri, p]));

export type DrawingEl = { n: string; a?: Record<string, string>; c?: DrawingEl[]; t?: string };
/** A media part, its data stored as any kept part's (storage/imageStore.ts); `rel`: its relationship type. */
export type DrawingPart = ObjectPart & { rel: string };
type Kept = { x: DrawingEl[]; k?: string; l?: string };
/** The colours a duotone gives a picture's black and its white. */
export type Duotone = [dark: string, light: string];
type Glow = { r: number; color: string; opacity: number };
/** What of it can be drawn: px and #rrggbb; `path` in the outline's 0…100 box, `tile` one tile of a picture fill. */
export type DrawingLook = { soft?: number; glow?: Glow; path?: string; preset?: DrawingMlPreset; tile?: [number, number]; duotone?: Duotone };
export type DocxDrawing = { name?: string; s: Record<string, Kept>; parts?: DrawingPart[]; d?: DrawingLook };
export type DrawingKind = 'image' | 'textBox';

type Attrs = Record<string, unknown> | null | undefined;
type Slot = { root: RegExp; image?: string[]; textBox?: string[] };
const LOOK = ['colorMode', 'opacity', 'brightness', 'contrast'];
const FILL = ['fillColor', 'fillGradient', 'fillOpacity'];
const FRAME = ['wrap', 'wrapSide'];
const PLACED = ['wrap', 'wrapOffset', 'wrapOffsetY', 'wrapAlign', 'wrapFromPage', 'wrapFromBody', 'anchorPage'];
/** The switches of a wp:anchor kept where they differ from what the export writes. */
export const ANCHOR_FLAGS: Record<string, RegExp> = { locked: /^(1|true)$/, layoutInCell: /^(0|false)$/, allowOverlap: /^(0|false)$/ };
const both = (root: RegExp, keys: string[]): Slot => ({ root, image: keys, textBox: keys });
// Each slot's elements and, per node type that has it, the attributes that overrule it.
const SLOTS: Record<string, Slot> = {
  hidden: both(/^wp:docPr$/, []),
  title: both(/^wp:docPr$/, ['alt']),
  docExt: both(/^a:extLst$/, ['alt']),
  locks: { root: /^a:picLocks$/, image: [] },
  // The anchor's switches, an attribute each; where a frame may stand goes with its placing.
  locked: both(/^wp:anchor$/, []),
  layoutInCell: both(/^wp:anchor$/, PLACED),
  allowOverlap: both(/^wp:anchor$/, PLACED),
  effectExtent: both(/^wp:effectExtent$/, ['width', 'height', 'rotation']),
  wrap: { root: /^wp:wrap(Tight|Through)$/, image: ['src', ...FRAME], textBox: ['shapeKind', 'shapePath', ...FRAME] },
  relW: both(/^wp14:sizeRelH$/, ['width']),
  relH: both(/^wp14:sizeRelV$/, ['height']),
  blip: { root: /^a:(alpha\w+|biLevel|blur|clrChange|clrRepl|duotone|fillOverlay|grayscl|hsl|lum|tint|extLst)$/, image: ['src'] },
  place: { root: /^a:(srcRect|stretch|tile)$/, image: ['src', 'crop'] },
  geom: { root: /^a:(prstGeom|custGeom)$/, image: [] },
  fill: { root: /^a:(solidFill|gradFill|blipFill|pattFill)$/, image: [], textBox: FILL },
  ln: { root: /^a:ln$/, image: ['border'], textBox: ['strokeColor', 'strokeWidthPt', 'strokeDash', 'arrowHeads', 'shapeKind', 'flipH', 'flipV'] },
  effect: both(/^a:effect(Lst|Dag)$/, ['shadow']),
  three: both(/^a:(scene3d|sp3d)$/, []),
  // The theme colours the plain attributes show, each with the colour it was read as.
  fillClr: both(/^a:srgbClr$/, []),
  lineClr: both(/^a:srgbClr$/, []),
  castClr: both(/^a:srgbClr$/, []),
  // The shape style's references (wps:style), and that the shown fill is the style's.
  refs: { root: /^a:(ln|fill|effect|font)Ref$/, textBox: [] },
  refFill: { root: /^a:fillRef$/, textBox: FILL },
  // The body's attributes and children, each attribute a slot of its own (`body@…`).
  bodyKids: { root: /^a:(scene3d|sp3d|flatTx)$/, textBox: [] },
  bodyWarp: { root: /^a:prstTxWarp$/, textBox: ['textWarp'] },
  bodyFit: { root: /^a:(normAutofit|spAutoFit)$/, textBox: ['fixedHeight', 'height'] },
};
/** The body attributes kept, with the attributes that overrule each. */
const BODY: Record<string, string[]> = {
  numCol: [], spcCol: [], rtlCol: [], upright: [], anchorCtr: [], forceAA: [], spcFirstLastPara: [], vertOverflow: [], horzOverflow: [],
  rot: [], wrap: ['width'], rIns: ['paddingCm'], lIns: ['paddingCm', 'strokeColor', 'strokeWidthPt'],
  tIns: ['paddingCm', 'paddingTopCm', 'strokeColor', 'strokeWidthPt'], bIns: ['paddingCm', 'paddingBottomCm', 'strokeColor', 'strokeWidthPt'], vert: ['textVertical'], anchor: ['textVAlign'],
};
const DEFAULTS: Record<string, unknown> = { fillColor: '#FFFFFF', strokeColor: '#000000', strokeWidthPt: 1, wrap: 'inline', shapeKind: 'textbox', textVAlign: 'top' };

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).filter(([, y]) => y != null).sort(([p], [q]) => (p < q ? -1 : 1))) : x)) ?? '';
function keyFor(attrs: Attrs, names: string[]): string {
  return fnv1a(names.map((n) => {
    // Left out is the node's default; a null fill or line is none.
    const v = attrs?.[n] === undefined ? DEFAULTS[n] : attrs[n];
    // A session names a large picture by its key, elsewhere it is the data itself.
    if (n === 'src' && typeof v === 'string') return v.startsWith(IDB_SRC) ? v.slice(IDB_SRC.length) : keyOf(v);
    return n in DEFAULTS ? stable(v) : v == null || v === false || v === 0 || v === '' ? '' : stable(v);
  }).join('|')).toString(36);
}
const keysOf = (slot: string, kind: DrawingKind): string[] | undefined =>
  slot.startsWith('body@') ? (kind === 'textBox' && Object.hasOwn(BODY, slot.slice(5)) ? BODY[slot.slice(5)] : undefined)
    : Object.hasOwn(SLOTS, slot) ? SLOTS[slot][kind] : undefined;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const TEXT = /^[^\u0000-\u001f\ufffe\uffff]{0,4096}$/;
const MAX_ELS = 8000;

// One element as stored, whoever wrote it: known namespaces, plain values, media by number.
function elOf(v: unknown, parts: number, left: { n: number }, depth = 0): DrawingEl | null {
  if (!isRecord(v) || typeof v.n !== 'string' || depth > 24 || --left.n < 0) return null;
  const [prefix, local, ...more] = v.n.split(':');
  if (more.length || !Object.hasOwn(NS, prefix) || !/^[A-Za-z]\w{0,63}$/.test(local ?? '')) return null;
  const a: Record<string, string> = {};
  for (const [k, val] of Object.entries(isRecord(v.a) ? v.a : {})) {
    if (typeof val !== 'string' || !TEXT.test(val)) continue;
    if (k === 'r:embed') { if (!/^\d{1,4}$/.test(val) || Number(val) >= parts) return null; } else if (!/^[A-Za-z]\w{0,63}$/.test(k)) continue;
    a[k] = val;
  }
  const c = Array.isArray(v.c) ? v.c.map((x) => elOf(x, parts, left, depth + 1)) : [];
  if (c.some((x) => !x)) return null;
  return { n: v.n, ...(Object.keys(a).length ? { a } : {}), ...(c.length ? { c: c as DrawingEl[] } : {}),
    ...(typeof v.t === 'string' && !c.length && TEXT.test(v.t) ? { t: v.t } : {}) };
}

function lookOf(v: unknown): DrawingLook | undefined {
  if (!isRecord(v)) return undefined;
  const px = (n: unknown) => (typeof n === 'number' && n > 0 && n < 2000 ? n : 0);
  const g = isRecord(v.glow) && /^#[0-9a-f]{6}$/i.test(String(v.glow.color)) && px(v.glow.r)
    ? { r: px(v.glow.r), color: String(v.glow.color), opacity: asPictureOpacity(v.glow.opacity) ?? 1 } : null;
  const preset = asShapePreset(v.preset);
  const tile = Array.isArray(v.tile) && v.tile.length === 2 && v.tile.every(px) ? v.tile as [number, number] : null;
  const duotone = Array.isArray(v.duotone) && v.duotone.length === 2 && v.duotone.every((c) => /^#[0-9a-f]{6}$/i.test(String(c))) ? v.duotone as Duotone : null;
  const d: DrawingLook = { ...(duotone ? { duotone } : {}), ...(px(v.soft) ? { soft: px(v.soft) } : {}), ...(g ? { glow: g } : {}),
    ...(typeof v.path === 'string' && /^[MLHVCSQTAZF-K\d\s.,e-]+$/i.test(v.path) ? { path: v.path } : {}), ...(preset ? { preset } : {}), ...(tile ? { tile } : {}) };
  return Object.keys(d).length ? d : undefined;
}

const checked = new WeakMap<object, DocxDrawing | null>();
/** The attribute (its JSON too) with only what is known, or null for nothing. */
export function asDocxDrawing(v: unknown): DocxDrawing | null {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (!isRecord(v)) return null;
  const known = checked.get(v);
  if (known !== undefined) return known;
  const parts = (Array.isArray(v.parts) ? v.parts : []) as DrawingPart[];
  const sound = parts.every((p) => isRecord(p) && typeof p.data === 'string' && /^[\w./+-]{1,120}$/.test(String(p.type)) && typeof p.path === 'string'
    && /^[\w:./-]{1,160}$/.test(String(p.rel)));
  const s: Record<string, Kept> = {};
  const left = { n: MAX_ELS };
  if (sound && isRecord(v.s)) {
    for (const [slot, kept] of Object.entries(v.s)) {
      const root = slot.startsWith('body@') && Object.hasOwn(BODY, slot.slice(5)) ? /^a:bodyPr$/ : Object.hasOwn(SLOTS, slot) ? SLOTS[slot].root : null;
      if (!root || !isRecord(kept) || !Array.isArray(kept.x)) continue;
      const x = kept.x.map((e) => elOf(e, parts.length, left));
      if (!x.length || x.some((e) => !e || !root.test(e.n))) continue;
      s[slot] = { x: x as DrawingEl[], ...(typeof kept.k === 'string' ? { k: kept.k } : {}), ...(typeof kept.l === 'string' ? { l: kept.l } : {}) };
    }
  }
  const d = lookOf(v.d);
  const name = typeof v.name === 'string' && v.name && TEXT.test(v.name) ? v.name.slice(0, 255) : undefined;
  const out = name || d || Object.keys(s).length
    ? { ...(name ? { name } : {}), s, ...(sound && parts.length ? { parts } : {}), ...(d ? { d } : {}) } : null;
  checked.set(v, out);
  if (out) checked.set(out, out);
  return out;
}

const current = (raw: DocxDrawing, slot: string, kind: DrawingKind, attrs: Attrs): DrawingEl[] | null => {
  const keys = keysOf(slot, kind), kept = raw.s[slot];
  return kept && keys && kept.k === keyFor(attrs, keys) ? kept.x : null;
};

/** The attribute without some slots, as an edit that sets the same value again leaves it. */
export function withoutDrawingSlots(v: unknown, ...slots: string[]): DocxDrawing | null {
  const raw = asDocxDrawing(v);
  if (!raw || !slots.some((k) => k in raw.s)) return raw;
  return asDocxDrawing({ ...raw, s: Object.fromEntries(Object.entries(raw.s).filter(([k]) => !slots.includes(k))) });
}

/** The attribute without a picture's duotone, as picking another colour mode leaves it. */
export function withoutDuotone(v: unknown): DocxDrawing | null {
  const raw = asDocxDrawing(v), blip = raw?.s.blip;
  const x = blip?.x.filter((e) => e.n !== 'a:duotone');
  if (!raw || !blip || x!.length === blip.x.length) return raw;
  const { duotone: _, ...d } = raw.d ?? {};
  return asDocxDrawing({ ...withoutDrawingSlots(raw, ...(x!.length ? [] : ['blip'])), d, ...(x!.length ? { s: { ...raw.s, blip: { ...blip, x } } } : {}) });
}

// ---- drawing ---------------------------------------------------------------

/** A shape's picture fill: an image URL for the whole shape, or one tile of it (px). */
export type PictureFill = { url: string; tile?: [number, number] };
export type DrawnLook = { duotone?: Duotone; soft?: number; glow?: Glow; path?: string; preset?: DrawingMlPreset; fill?: PictureFill; hidden?: boolean };
const NOTHING: DrawnLook = {};
/** What the page draws of the slots a node still has. */
export function drawnLook(kind: DrawingKind, attrs: Attrs): DrawnLook {
  const raw = attrs?.docxDrawing ? asDocxDrawing(attrs.docxDrawing) : null;
  if (!raw) return NOTHING;
  const { soft, glow, path, preset, duotone } = raw.d ?? {};
  const fill = kind === 'textBox' ? pictureFill(raw, current(raw, 'fill', kind, attrs)?.[0]) : null;
  return { ...(raw.s.effect ? { soft, glow } : {}), ...(raw.s.geom && kind === 'image' ? { path, preset } : {}),
    ...(duotone && !attrs?.colorMode && current(raw, 'blip', kind, attrs)?.some((e) => e.n === 'a:duotone') ? { duotone } : {}),
    ...(fill ? { fill } : {}), ...(raw.s.hidden ? { hidden: true } : {}) };
}

const fills = new WeakMap<DrawingEl, PictureFill>();
function pictureFill(raw: DocxDrawing, el: DrawingEl | undefined): PictureFill | null {
  const kid = (of: DrawingEl | undefined, n: string) => of?.c?.find((e) => e.n === n);
  const blip = el?.n === 'a:blipFill' ? kid(el, 'a:blip') : undefined;
  const id = blip?.a?.['r:embed'];
  if (!el || !blip || id == null) return null;
  const known = fills.get(el);
  if (known) return known;
  const part = (mapSrcs(raw.parts, shownSrc) as DrawingPart[])[Number(id)];
  if (!/^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/.test(part.type) || part.data.startsWith(IDB_SRC)) return null;
  const src = `data:${part.type};base64,${part.data}`;
  const sides = (e: DrawingEl | undefined) => ['l', 't', 'r', 'b'].map((k) => (Number(e?.a?.[k]) || 0) / 1000);
  const amt = kid(blip, 'a:alphaModFix')?.a?.amt;
  const opacity = amt != null ? Number(amt) / 100000 || 0 : 1;
  const tile = kid(el, 'a:tile') ? raw.d?.tile : undefined;
  // Which part of the picture shows, and where in the shape, in percent.
  const [cl, ct, cr, cb] = sides(kid(el, 'a:srcRect')), [l, t, r, b] = tile ? [0, 0, 0, 0] : sides(kid(kid(el, 'a:stretch'), 'a:fillRect'));
  const plain = opacity === 1 && ![cl, ct, cr, cb, l, t, r, b].some(Boolean);
  const url = plain ? src : `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 100 100" preserveAspectRatio="none">'
    + `<svg x="${l}" y="${t}" width="${Math.max(0, 100 - l - r)}" height="${Math.max(0, 100 - t - b)}" viewBox="${cl} ${ct} ${Math.max(0.1, 100 - cl - cr)} ${Math.max(0.1, 100 - ct - cb)}" preserveAspectRatio="none">`
    + `<image width="100" height="100" preserveAspectRatio="none" opacity="${opacity}" href="${src}"/></svg></svg>`)}`;
  const out = { url, ...(tile ? { tile } : {}) };
  fills.set(el, out);
  return out;
}

/** A picture fill as a box's CSS background, from the outer edge of its line. */
export const pictureFillCss = (f: PictureFill): string =>
  `url("${f.url}") 0 0 / ${f.tile ? f.tile.map((v) => `${v}px`).join(' ') : '100% 100%'} ${f.tile ? 'repeat' : 'no-repeat'} border-box`;

/** A glow as CSS drop shadows: three in turn, as one alone is faint at the outline. */
export const glowCss = (g: Glow): string =>
  Array(3).fill(`drop-shadow(0px 0px ${Math.round(g.r * 33) / 100}px ${rgba(g.color, g.opacity)})`).join(' ');
// ---- reading ---------------------------------------------------------------

export type DrawingReader = {
  /** A theme colour's own value, before the modifiers it is given. */
  scheme: (name: string) => string | undefined;
  /** The media part behind a relationship id. */
  part: (id: string) => DrawingPart | null;
};
const USE_LOCAL_DPI = /28A0092B-C50C-407E-A947-70E740481C1C/i;

/** Collects the slots of one picture or shape; an element it cannot keep whole is left out. */
export class DrawingCollector {
  private s: Record<string, Kept> = {};
  private parts: DrawingPart[] = [];
  private ids = new Map<string, number>();
  name?: string;
  look: DrawingLook = {};
  constructor(private reader: DrawingReader) {}

  private read(el: Element): DrawingEl | null {
    const prefix = PREFIX.get(el.namespaceURI ?? '');
    if (!prefix) return null;
    const a: Record<string, string> = {};
    for (const x of Array.from(el.attributes)) {
      if (x.namespaceURI === REL) {
        if (x.localName !== 'embed') return null;
        let at = this.ids.get(x.value);
        if (at == null) {
          const part = this.reader.part(x.value);
          if (!part) return null;
          this.ids.set(x.value, at = this.parts.push(part) - 1);
        }
        a['r:embed'] = String(at);
      } else if (!x.namespaceURI) a[x.localName] = x.value;
    }
    let n = `${prefix}:${el.localName}`;
    // A theme colour goes by value beside its slot, which the save links again (docxTheme.ts).
    if (n === 'a:schemeClr') {
      const hex = this.reader.scheme(a.val ?? '');
      if (!hex) return null;
      n = 'a:srgbClr';
      a.themeLink = a.val;
      a.val = hex.replace('#', '');
    }
    const c: DrawingEl[] = [];
    for (const kid of Array.from(el.children)) {
      const read = this.read(kid);
      // An extension of another kind goes alone; any other gap spoils the whole.
      if (read) c.push(read);
      else if (el.localName !== 'ext' && el.localName !== 'extLst') return null;
    }
    if (el.localName === 'extLst' && !c.length) return null;
    if (el.localName === 'ext' && el.namespaceURI === A && 'uri' in a && (!c.length || USE_LOCAL_DPI.test(a.uri))) return null;
    const t = el.children.length ? '' : el.textContent ?? '';
    return { n, ...(Object.keys(a).length ? { a } : {}), ...(c.length ? { c } : {}), ...(t.trim() ? { t } : {}) };
  }

  /** Keeps `els` in `slot`; says whether it could. */
  keep(slot: string, els: (Element | null | undefined)[]): boolean {
    const x = els.filter((e) => !!e).map((e) => this.read(e!));
    if (!x.length || x.some((e) => !e)) return false;
    this.s[slot] = { x: x as DrawingEl[] };
    return true;
  }

  /** Keeps which of `holders`' colours are the theme's, each by the colour it is `shown` as. */
  keepLinks(slot: string, holders: (Element | null | undefined)[], shown: (holder: Element) => string | undefined): void {
    const all = holders.filter((h) => !!h).map((h) => {
      const el = Array.from(h!.children).find((c) => c.namespaceURI === A && c.localName === 'schemeClr');
      return { hex: shown(h!)?.replace('#', ''), read: el ? this.read(el) : null };
    });
    const x = all.filter((e, i) => e.read && e.hex && !all.some((o, j) => o.hex === e.hex && (!o.read || j < i))).map(({ read, hex }): DrawingEl => {
      const c = read!.c?.filter((k) => k.n !== 'a:alpha');
      return { n: read!.n, a: { ...read!.a, shown: hex! }, ...(c?.length ? { c } : {}) };
    });
    if (x.length) this.s[slot] = { x };
  }

  /** Keeps attributes of an element, without its children. */
  keepAttrs(slot: string, n: string, a: Record<string, string>): void {
    this.s[slot] = { x: [{ n, a }] };
  }

  value(): DocxDrawing | null {
    const d = Object.keys(this.look).length ? this.look : undefined;
    return asDocxDrawing({ ...(this.name ? { name: this.name } : {}), s: this.s, ...(this.parts.length ? { parts: this.parts } : {}), ...(d ? { d } : {}) });
  }
}

/** Notes on every kept slot of the nodes in `value` what its node says now, once an import is done. */
export function keyDrawings(value: unknown): void {
  if (Array.isArray(value)) { value.forEach(keyDrawings); return; }
  if (!isRecord(value)) return;
  const attrs = isRecord(value.attrs) ? value.attrs : null;
  const raw = attrs && (value.type === 'image' || value.type === 'textBox') ? asDocxDrawing(attrs.docxDrawing) : null;
  if (raw) {
    const kind = value.type as DrawingKind;
    const s = Object.fromEntries(Object.entries(raw.s).map(([slot, kept]) => [slot, { ...kept, k: keyFor(attrs, keysOf(slot, kind) ?? []),
      ...(slot === 'blip' ? { l: keyFor(attrs, LOOK) } : {}) }]));
    value.attrs = { ...attrs, docxDrawing: { ...raw, s } };
  }
  for (const [k, v] of Object.entries(value)) if (k !== 'attrs' && k !== 'marks') keyDrawings(v);
}

/** The slots with a:spAutoFit: a box that keeps its height as the least one still grows with its text. */
export function withGrowingBody(v: unknown): DocxDrawing | null {
  const raw = asDocxDrawing(v);
  return asDocxDrawing({ ...raw, s: { ...raw?.s, bodyFit: { x: [{ n: 'a:spAutoFit' }] } } });
}

// ---- ODF contour -----------------------------------------------------------

type Point = [number, number];
const FULL = 21600; // a wrap polygon's box, whatever the frame's size

// An outline's points in its viewBox: draw:points, or the straight lines of a contour path.
function contourPoints(el: Element): Point[] {
  const at = (n: string) => Array.from(el.attributes).find((x) => x.localName === n)?.value ?? '';
  const [x0, y0, w, h] = at('viewBox').trim().split(/[\s,]+/).map(Number);
  if (!(w > 0 && h > 0)) return [];
  const pts: Point[] = [];
  if (el.localName === 'contour-polygon') {
    for (const [, x, y] of at('points').matchAll(/(-?[\d.]+),(-?[\d.]+)/g)) pts.push([Number(x), Number(y)]);
  } else {
    let x = 0, y = 0, start: Point = [0, 0];
    for (const [, c, rest] of at('d').matchAll(/([a-z])([^a-z]*)/gi)) {
      const n = (rest.match(/-?[\d.]+/g) ?? []).map(Number), rel = c === c.toLowerCase(), kind = c.toUpperCase();
      if (!'MLHVZ'.includes(kind)) return [];
      if (kind === 'Z') { [x, y] = start; pts.push(start); continue; }
      for (let i = 0; i < n.length; i += kind === 'M' || kind === 'L' ? 2 : 1) {
        const dx = kind === 'V' ? null : n[i], dy = kind === 'V' ? n[i] : kind === 'H' ? null : n[i + 1];
        if (dx != null) x = dx + (rel ? x : 0);
        if (dy != null) y = dy + (rel ? y : 0);
        if (kind === 'M' && !i) start = [x, y];
        pts.push([x, y]);
      }
    }
  }
  return pts.map(([x, y]): Point => [Math.round(((x - x0) / w) * FULL), Math.round(((y - y0) / h) * FULL)]);
}

/** ODF's text contour of a frame (style:wrap-contour) as the outline a DOCX has for it. */
export function drawingOfContour(el: Element, full: boolean, wrap: unknown, wrapSide: unknown): DocxDrawing | null {
  const kids = Array.from(el.children), outline = kids.find((c) => /^contour-(polygon|path)$/.test(c.localName));
  const round = /^(ellipse|circle)$/.test(el.localName)
    || kids.some((c) => c.localName === 'enhanced-geometry' && Array.from(c.attributes).some((a) => a.localName === 'type' && /(^|-)ellipse$/.test(a.value)));
  let pts = outline ? contourPoints(outline) : [];
  if (pts.length < 3) {
    pts = round ? Array.from({ length: 24 }, (_, i): Point => [1 - Math.cos((i * Math.PI) / 12), 1 - Math.sin((i * Math.PI) / 12)].map((v) => Math.round((v * FULL) / 2)) as Point)
      : [[0, 0], [0, FULL], [FULL, FULL], [FULL, 0]];
  }
  const [first, ...more] = pts;
  if (more.length && more[more.length - 1].join() !== first.join()) more.push(first);
  const dot = (n: string, [x, y]: Point): DrawingEl => ({ n, a: { x: String(x), y: String(y) } });
  const wrapText = wrapSide === 'largest' ? 'largest' : wrapSide ? 'bothSides' : wrap === 'right' ? 'left' : 'right';
  return asDocxDrawing({ s: { wrap: { x: [{ n: full ? 'wp:wrapThrough' : 'wp:wrapTight', a: { wrapText },
    c: [{ n: 'wp:wrapPolygon', a: { edited: '0' }, c: [dot('wp:start', first), ...more.map((p) => dot('wp:lineTo', p))] }] }] } } });
}

/** A shape's glow and soft edge (px) as the DOCX effects, the shadow it also casts among them. */
export function drawingOfEffects(glow: Glow | null, soft: number, shadow: ShapeShadow | null): DocxDrawing | null {
  if (!glow && !soft) return null;
  const emu = (v: number) => String(Math.round(v * 9525));
  const color = (c: string, opacity: number): DrawingEl => ({ n: 'a:srgbClr', a: { val: c.slice(1).toUpperCase() },
    ...(opacity < 1 ? { c: [{ n: 'a:alpha', a: { val: String(Math.round(opacity * 100000)) } }] } : {}) });
  const c: DrawingEl[] = [
    ...(glow ? [{ n: 'a:glow', a: { rad: emu(glow.r) }, c: [color(glow.color, glow.opacity)] }] : []),
    ...(shadow ? [{ n: 'a:outerShdw', a: { blurRad: emu(shadow.blur), dist: emu(Math.hypot(shadow.x, shadow.y)),
      dir: String(Math.round(((Math.atan2(shadow.y, shadow.x) * 180) / Math.PI + 360) % 360 * 60000)), algn: 'ctr', rotWithShape: '0' }, c: [color(shadow.color, shadow.opacity)] }] : []),
    ...(soft ? [{ n: 'a:softEdge', a: { rad: emu(soft) } }] : []),
  ];
  return asDocxDrawing({ s: { effect: { x: [{ n: 'a:effectLst', c }] } }, d: { ...(glow ? { glow } : {}), ...(soft ? { soft } : {}) } });
}

/** A shape's picture fill as DOCX has it: the whole picture stretched over it, or tiles of it. */
export function drawingOfPicture(url: string, tile: { px: [number, number]; scale: [number, number] } | null): DocxDrawing | null {
  const m = /^data:(image\/([a-z]+)(?:\+xml)?);base64,(.+)$/s.exec(url);
  if (!m) return null;
  const how: DrawingEl = tile ? { n: 'a:tile', a: { tx: '0', ty: '0', sx: String(Math.round(tile.scale[0] * 100000)), sy: String(Math.round(tile.scale[1] * 100000)), flip: 'none', algn: 'tl' } }
    : { n: 'a:stretch', c: [{ n: 'a:fillRect' }] };
  return asDocxDrawing({ s: { fill: { x: [{ n: 'a:blipFill', c: [{ n: 'a:blip', a: { 'r:embed': '0' } }, how] }] } },
    parts: [{ path: `word/media/fill.${m[2]}`, type: m[1], data: m[3], rel: `${REL}/image` }],
    ...(tile ? { d: { tile: tile.px.map((v) => Math.round(v * 100) / 100) } } : {}) });
}

/** The slots of both; only one may bring media. */
export function mergeDrawings(a: unknown, b: DocxDrawing): DocxDrawing | null {
  const raw = asDocxDrawing(a);
  return asDocxDrawing({ ...raw, ...b, s: { ...raw?.s, ...b.s }, d: { ...raw?.d, ...b.d } });
}

/** The outline text follows round a frame, for ODF: `points` in a box of 21600 each way. */
export function contourOf(kind: DrawingKind, attrs: Attrs): { full: boolean; points: string } | null {
  const raw = attrs?.docxDrawing ? asDocxDrawing(attrs.docxDrawing) : null, el = raw && current(raw, 'wrap', kind, attrs)?.[0];
  if (!el) return null;
  const pts = (el.c?.[0]?.c ?? []).map((p) => `${Math.round(Number(p.a?.x))},${Math.round(Number(p.a?.y))}`);
  return { full: el.n === 'wp:wrapThrough', points: pts.some((p) => p.includes('NaN')) ? '' : pts.join(' ') };
}

// ---- writing ---------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PART = '\uE038';
type Pending = Map<string, DrawingPart>;

function xmlOf(e: DrawingEl, ids: string[], outer = ''): string {
  const prefix = e.n.split(':')[0];
  const has = Object.entries(e.a ?? {});
  const names = (outer.includes(` ${prefix} `) ? '' : ` xmlns:${prefix}="${NS[prefix]}"`)
    + (has.some(([k]) => k === 'r:embed') ? ` xmlns:r="${REL}"` : '');
  const open = `<${e.n}${names}${has.map(([k, v]) => ` ${k}="${k === 'r:embed' ? ids[Number(v)] : esc(v)}"`).join('')}`;
  const inside = e.c?.map((x) => xmlOf(x, ids, `${outer} ${prefix} `)).join('') ?? esc(e.t ?? '');
  return inside ? `${open}>${inside}</${e.n}>` : `${open}/>`;
}
const EFFECTS = ['blur', 'fillOverlay', 'glow', 'innerShdw', 'outerShdw', 'prstShdw', 'reflection', 'softEdge'];
// The export's own marks after a generated name, which its later passes still read.
const marksIn = (name = '') => /[\uE030-\uE03F].*$/.exec(name)?.[0] ?? '';
const embeds = (e: DrawingEl): number[] => [...(e.a?.['r:embed'] != null ? [Number(e.a['r:embed'])] : []), ...(e.c ?? []).flatMap(embeds)];

/** Writes one node's kept slots into its generated DrawingML; its media waits in `pending`. */
export class DrawingWriter {
  private ids: string[];
  private constructor(private raw: DocxDrawing, private kind: DrawingKind, private attrs: Attrs, pending: Pending) {
    this.ids = (raw.parts ?? []).map((p) => {
      const key = `${fnv1a(p.data).toString(36)}${p.data.length.toString(36)}`;
      pending.set(key, p);
      return `${PART}${key}${PART}`;
    });
  }
  static of(kind: DrawingKind, attrs: Attrs, pending: Pending): DrawingWriter | null {
    const raw = attrs?.docxDrawing ? asDocxDrawing(attrs.docxDrawing) : null;
    return raw && new DrawingWriter(raw, kind, attrs, pending);
  }

  // Media a session has not sent yet cannot be written, nor what names it.
  private els(slot: string): DrawingEl[] | null {
    const x = current(this.raw, slot, this.kind, this.attrs);
    return x && !x.flatMap(embeds).some((i) => this.raw.parts![i].data.startsWith(IDB_SRC)) ? x : null;
  }
  private xml(list: DrawingEl[] | null, or = ''): string {
    return list ? list.map((e) => xmlOf(e, this.ids)).join('') : or;
  }

  /** The drawing round the graphic: its name, wrap outline, relative size and effect room. */
  frame(xml: string): string {
    const attr = (tag: string, k: string, v: string) => (new RegExp(`\\s${k}="[^"]*"`).test(tag)
      ? tag.replace(new RegExp(`(\\s${k}=")[^"]*"`), (_m, b: string) => `${b}${esc(v)}"`) : tag.replace(/\s*(\/?>)$/, (_m, end: string) => ` ${k}="${esc(v)}"${end}`));
    const extra = this.xml(this.els('docExt'));
    xml = xml.replace(/<wp:anchor\b[^>]*>/, (tag) => Object.keys(ANCHOR_FLAGS).reduce((t, k) => {
      const v = this.els(k)?.[0].a?.[k];
      return v == null ? t : attr(t, k, v);
    }, tag));
    xml = xml.replace(/<wp:docPr\b[^>]*?(?:\/>|>[\s\S]*?<\/wp:docPr>)/, (whole) => whole.replace(/^<wp:docPr\b[^>]*>/, (open) => {
      if (this.raw.name) open = attr(open, 'name', this.raw.name + marksIn(/\sname="([^"]*)"/.exec(open)?.[1]));
      const title = this.els('title')?.[0].a?.title;
      if (title != null) open = attr(open, 'title', title);
      return this.els('hidden') ? attr(open, 'hidden', '1') : open;
    }).replace(/\/>$|<\/wp:docPr>$/, (end) => (!extra ? end : end === '/>' && !/<\w+:hlinkClick/.test(whole) ? `>${extra}</wp:docPr>` : end === '/>' ? end : `${extra}${end}`)));
    const room = this.els('effectExtent'), wrap = this.els('wrap');
    if (room) xml = xml.replace(/<wp:effectExtent\b[^>]*?(?:\/>|><\/wp:effectExtent>)/, '').replace(/<wp:extent\b[^>]*?(?:\/>|><\/wp:extent>)/, (m) => m + this.xml(room));
    if (wrap) xml = xml.replace(/<wp:wrapSquare\b[^>]*?(?:\/>|>[\s\S]*?<\/wp:wrapSquare>)/, () => this.xml(wrap));
    const size = this.xml(this.els('relW')) + this.xml(this.els('relH'));
    const end = size ? xml.lastIndexOf('</wp:anchor>') : -1;
    return end < 0 ? xml : xml.slice(0, end) + size + xml.slice(end);
  }

  /** A pic:pic's fill and properties. */
  picture(xml: string): string {
    const blip = this.els('blip'), place = this.els('place');
    if (blip) {
      // The picture's own effects stand for the generated ones until its look is edited.
      const same = this.raw.s.blip.l === keyFor(this.attrs, LOOK);
      const rest = same ? blip : blip.map((e): DrawingEl => (e.n === 'a:extLst' ? { ...e, c: e.c?.filter((x) => !x.c?.some((y) => y.n === 'a14:imgProps')) } : e))
        .filter((e) => (e.n === 'a:extLst' ? !!e.c?.length : !(e.n === 'a:duotone' && this.attrs?.colorMode) && !/^a:(grayscl|biLevel|lum|alphaModFix)$/.test(e.n)));
      xml = xml.replace(/<a:blip\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:blip>)/, (_m, attrs: string, inner = '') => `<a:blip${attrs}>${same ? '' : inner}${this.xml(rest)}</a:blip>`);
    }
    if (place) xml = xml.replace(/<a:srcRect\b[^>]*?(?:\/>|><\/a:srcRect>)\s*<a:stretch>[\s\S]*?<\/a:stretch>/, () => this.xml(place));
    const locks = this.els('locks');
    if (locks) xml = xml.replace(/<pic:cNvPicPr\b[^>]*?(?:\/>|>[\s\S]*?<\/pic:cNvPicPr>)/, () => `<pic:cNvPicPr>${this.xml(locks)}</pic:cNvPicPr>`);
    if (this.raw.name) xml = xml.replace(/(<pic:cNvPr\b[^>]*?\sname=")([^"]*)"/, (_m, b: string, old: string) => `${b}${esc(this.raw.name!)}${marksIn(old)}"`);
    return xml.replace(/(<pic:spPr\b[^>]*>\s*<a:xfrm\b[\s\S]*?<\/a:xfrm>)\s*(<a:prstGeom\b[\s\S]*?<\/a:prstGeom>)([\s\S]*?)(<\/pic:spPr>)/, (_m, open: string, geom: string, tail: string, close: string) => {
      const ln = /<a:ln\b[\s\S]*?<\/a:ln>/.exec(tail)?.[0] ?? '', effect = /<a:effectLst>[\s\S]*?<\/a:effectLst>/.exec(tail)?.[0] ?? '';
      const own = tail.replace(ln, '').replace(effect, '');
      return open + this.geom(geom) + this.fill(own) + this.line(ln) + this.effects(effect) + close;
    });
  }

  geom(xml: string): string { return this.xml(this.els('geom'), xml); }
  fill(xml: string): string {
    const own = this.els('fill');
    if (own) return this.xml(own);
    const linked = this.linked(xml, 'fillClr');
    return this.els('refFill') ? linked.replace(/^<a:solidFill>/, `<a:solidFill themeRef="${this.refLinks()}">`) : linked;
  }
  line(xml: string): string { return this.xml(this.els('ln'), this.linked(xml, 'lineClr')); }
  // The generated colours that still are what a theme colour was read as, as that theme colour.
  private linked(xml: string, slot: string): string {
    const links = this.els(slot) ?? [];
    return links.length ? xml.replace(/<a:srgbClr val="(\w+)"(?:\/>|>((?:<a:alpha [^>]*\/>)?)<\/a:srgbClr>)/g, (all, hex: string, alpha = '') => {
      const e = links.find((l) => l.a?.shown?.toUpperCase() === hex.toUpperCase());
      if (!e) return all;
      const { shown: _, ...a } = e.a!;
      const c = [...(e.c ?? []), ...(alpha ? [{ n: 'a:alpha', a: { val: /val="(\d+)"/.exec(alpha)![1] } }] : [])];
      return xmlOf({ n: e.n, a, ...(c.length ? { c } : {}) }, this.ids, ' a ');
    }) : xml;
  }
  // The theme colours the style's references lean on: with others there, they say something else.
  private refLinks(): string {
    const of = (e: DrawingEl): string[] => [...(e.a?.themeLink ? [`${e.a.themeLink}.${e.a.val}`] : []), ...(e.c ?? []).flatMap(of)];
    return [...new Set(this.els('refs')?.flatMap(of))].join('_');
  }
  /** The shape's wps:style; its text colour goes where `body` has text without a colour of its own. */
  style(body: string): string {
    const refs = this.els('refs');
    if (!refs) return '';
    const bare = body.split(/<w:r[ >]/).slice(1).some((r) => r.includes('<w:t') && !/<w:color /.test(r.slice(0, r.indexOf('<w:t'))));
    const dark = (e: DrawingEl) => /^0{6}$/.test(e.c?.[0]?.a?.val ?? '') && !e.c?.[0]?.c;
    const own = refs.map((e): DrawingEl => (e.n === 'a:fontRef' && bare && !dark(e) ? { n: e.n, a: e.a } : e));
    return `<wps:style themeRef="${this.refLinks()}">${this.xml(own)}</wps:style>`;
  }
  /** Effects and 3-D: an edited shadow takes the kept one's place beside the others. */
  effects(xml: string): string {
    xml = this.linked(xml, 'castClr');
    const three = this.xml(this.els('three'));
    const now = this.els('effect');
    if (now) return this.xml(now) + three;
    const others = this.raw.s.effect?.x.find((e) => e.n === 'a:effectLst')?.c?.filter((e) => e.n !== 'a:outerShdw') ?? [];
    if (!others.length || others.flatMap(embeds).length) return xml + three;
    const cast = /<a:outerShdw\b[\s\S]*<\/a:outerShdw>/.exec(xml)?.[0] ?? '';
    const at = EFFECTS.indexOf('outerShdw');
    const [before, after] = [(i: number) => i < at, (i: number) => i > at].map((f) => others.filter((e) => f(EFFECTS.indexOf(e.n.slice(2)))));
    return `<a:effectLst>${this.xml(before)}${cast}${this.xml(after)}</a:effectLst>${three}`;
  }
  /** A shape's name in a group, which holds no wp:docPr of its own. */
  named(xml: string): string {
    return this.raw.name ? xml.replace(/(<wps:cNvPr\b[^>]*?\sname=")[^"]*"/, (_m, b: string) => `${b}${esc(this.raw.name!)}"`) : xml;
  }
  /** The shape's wps:bodyPr. */
  body(xml: string): string {
    return xml.replace(/^<wps:bodyPr\b([^>]*)>([\s\S]*)<\/wps:bodyPr>$/, (_m, attrs: string, inner: string) => {
      for (const k of Object.keys(BODY)) {
        const v = this.els(`body@${k}`)?.[0].a?.[k];
        if (v == null) continue;
        attrs = attrs.replace(new RegExp(`\\s${k}="[^"]*"`), '') + ` ${k}="${esc(v)}"`;
      }
      const warp = this.els('bodyWarp'), fit = this.els('bodyFit');
      if (warp) inner = inner.replace(/^(?:<a:prstTxWarp\b[\s\S]*?<\/a:prstTxWarp>)?/, () => this.xml(warp));
      if (fit) inner = inner.replace('<a:noAutofit/>', () => this.xml(fit));
      return `<wps:bodyPr${attrs}>${inner}${this.xml(this.els('bodyKids'))}</wps:bodyPr>`;
    });
  }
}

/** Puts the media the kept slots of a part's `xml` name under relationships of that part. */
export function relateDrawingParts(xml: string, pending: Pending, relate: (p: DrawingPart, key: string) => string): string {
  const ids = new Map<string, string>();
  return xml.replace(new RegExp(`${PART}(\\w+)${PART}`, 'g'), (_m, key: string) => {
    if (!ids.has(key)) ids.set(key, relate(pending.get(key)!, key));
    return ids.get(key)!;
  });
}
