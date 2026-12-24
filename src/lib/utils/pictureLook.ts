// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A picture's look beyond its pixels: its outline, its see-through share, brightness and
// contrast, its colour mode and its cast shadow (image.ts attrs), and how CSS draws them.
import { asShapeShadow, asStrokeDash, rgba, type ShapeShadow, type StrokeDash } from './shapes';

export type PictureBorder = { widthPt: number; color: string; dash: StrokeDash | null };
export function asPictureBorder(v: unknown): PictureBorder | null {
  const b = v as PictureBorder | null;
  return b && typeof b === 'object' && Number.isFinite(b.widthPt) && b.widthPt > 0 && /^#[0-9a-f]{6}$/i.test(String(b.color))
    ? { widthPt: Math.round(b.widthPt * 100) / 100, color: b.color, dash: asStrokeDash(b.dash) } : null;
}

/** A brightness or contrast in whole percent (−100…100), or null for none. */
export const asLevel = (v: unknown): number | null => {
  const n = typeof v === 'number' ? Math.round(Math.max(-100, Math.min(100, v))) : NaN;
  return Number.isFinite(n) && n !== 0 ? n : null;
};
/** A picture's opacity (0…1), null when it is opaque. */
export const asPictureOpacity = (v: unknown): number | null =>
  typeof v === 'number' && v >= 0 && v < 1 ? Math.round(v * 1000) / 1000 : null;

export const asPictureShadow = (v: unknown): ShapeShadow | null => asShapeShadow(v);
/** A picture's outline, shadow, opacity and levels as set, or null for a plain one. */
export function pictureLookOf(attrs: Record<string, unknown> | undefined): Record<string, unknown> | null {
  const look: Record<string, unknown> = {};
  const b = asPictureBorder(attrs?.border), sh = asPictureShadow(attrs?.shadow), o = asPictureOpacity(attrs?.opacity);
  if (b) look.border = b;
  if (sh) look.shadow = sh;
  if (o != null) look.opacity = o;
  for (const k of ['brightness', 'contrast'] as const) if (asLevel(attrs?.[k])) look[k] = asLevel(attrs?.[k]);
  return Object.keys(look).length ? look : null;
}
// The shadow the Shadow button casts: LibreOffice's default, 0.18cm down and right in grey,
// which both formats carry whole (ODF's frame shadow has no blur or opacity).
export const PICTURE_SHADOW: ShapeShadow = { x: 6.8, y: 6.8, blur: 0, color: '#808080', opacity: 1 };

const PX_PER_PT = 96 / 72;

// LibreOffice's adjustment (vcl Bitmap::Adjust): contrast is a slope about mid grey,
// luminance an offset. CSS has no offset, so a contrast then a brightness step make the same line.
function levelsCss(bright: number | null, contrast: number | null): string {
  if (!bright && !contrast) return '';
  const c = contrast ?? 0;
  const s = c >= 0 ? 128 / Math.max(0.5, 128 - 1.27 * c) : (128 + 1.27 * c) / 128;
  const o = (bright ?? 0) / 100 + 0.5 * (1 - s);
  const top = s + 2 * o;
  if (top <= 0) return 'brightness(0)';
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return `contrast(${r(s / top)}) brightness(${r(top)})`;
}

const MODE_FILTER: Record<string, string> = { greyscale: 'grayscale(1)', mono: 'grayscale(1) contrast(100)', watermark: 'brightness(2)' };

/** The CSS `filter` of a picture's levels and colour mode, '' for none. */
export function pictureFilter(a: Record<string, unknown>): string {
  return [levelsCss(asLevel(a.brightness), asLevel(a.contrast)), MODE_FILTER[String(a.colorMode)] ?? ''].filter(Boolean).join(' ');
}

/** The CSS opacity of a picture: its own times the watermark's 15%, null for opaque. */
export function pictureOpacityCss(a: Record<string, unknown>): number | null {
  const o = (asPictureOpacity(a.opacity) ?? 1) * (a.colorMode === 'watermark' ? 0.15 : 1);
  return o < 1 ? Math.round(o * 1000) / 1000 : null;
}

/** The pen width of a picture's outline in px, 0 for none. */
export const borderPx = (b: PictureBorder | null): number => (b ? b.widthPt * PX_PER_PT : 0);

/** A rectangular cast shadow as a CSS box-shadow, its offset kept on the page's axes. */
export function pictureShadowCss(s: ShapeShadow | null, rotation = 0): string {
  if (!s) return '';
  const r = (-rotation * Math.PI) / 180;
  const [x, y] = [s.x * Math.cos(r) - s.y * Math.sin(r), s.x * Math.sin(r) + s.y * Math.cos(r)].map((v) => Math.round(v * 100) / 100);
  return `${x}px ${y}px ${Math.round(s.blur * 100) / 100}px ${rgba(s.color, s.opacity)}`;
}

/** The look's declarations for the static HTML's `<img>`: its outline straddles the edge. */
export function pictureLookStyle(a: Record<string, unknown>): string[] {
  const b = asPictureBorder(a.border);
  const filter = pictureFilter(a);
  const op = pictureOpacityCss(a);
  const shadow = pictureShadowCss(asPictureShadow(a.shadow));
  const w = Math.round(borderPx(b) * 100) / 100;
  return [
    filter ? `filter:${filter}` : '',
    op != null ? `opacity:${op}` : '',
    b ? `outline:${w}px ${b.dash === 'dot' ? 'dotted' : b.dash ? 'dashed' : 'solid'} ${b.color};outline-offset:${-w / 2}px` : '',
    shadow ? `box-shadow:${shadow}` : '',
  ].filter(Boolean);
}

const SVG_XMLNS = 'http://www.w3.org/2000/svg';
const DUOTONE = /url\(["']?#duotone-([\da-f]{6})-([\da-f]{6})["']?\)/gi;
const LUMA = [0.2126, 0.7152, 0.0722];
const channels = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** A duotone as a CSS filter, whose element `duotoneDefs` puts into the document. */
export const duotoneCss = (colors: [string, string] | undefined): string =>
  (colors ? `url("#duotone-${colors.map((c) => c.slice(1).toLowerCase()).join('-')}")` : '');

/** Puts the SVG filters the duotones of `css` name into `root`, once each: every engine
 *  draws one by its id only. The luminance runs from the first colour to the second. */
export function duotoneDefs(css: string, root: HTMLElement): void {
  for (const [, dark, light] of css.matchAll(DUOTONE)) {
    const id = `duotone-${dark}-${light}`;
    if (root.querySelector(`#${id}`)) continue;
    const from = channels(dark), to = channels(light);
    const rows = from.map((v, i) => [...LUMA.map((l) => l * (to[i] - v)), 0, v].map((n) => +n.toFixed(5)).join(' '));
    const svg = document.createElementNS(SVG_XMLNS, 'svg');
    for (const [k, v] of Object.entries({ width: '0', height: '0', 'aria-hidden': 'true', style: 'position:absolute' })) svg.setAttribute(k, v);
    svg.innerHTML = `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${rows.join(' ')} 0 0 0 1 0"/></filter>`;
    root.appendChild(svg);
  }
}

// The steps of a `pictureFilter` or duotone on one pixel's channels (0…1), in turn.
function filterSteps(filter: string): ((p: number[]) => number[])[] {
  const luma = (p: number[]) => p[0] * LUMA[0] + p[1] * LUMA[1] + p[2] * LUMA[2];
  return [...filter.matchAll(/(grayscale|contrast|brightness)\(([\d.]+)\)|url\([^)]*\)/g)].flatMap(([all, name, by]) => {
    const f = Number(by);
    if (name === 'grayscale') return [(p: number[]) => { const l = luma(p); return p.map((v) => v + (l - v) * f); }];
    if (name) return [(p: number[]) => p.map((v) => (name === 'contrast' ? (v - 0.5) * f + 0.5 : v * f))];
    return [...all.matchAll(DUOTONE)].map(([, dark, light]) => {
      const from = channels(dark), to = channels(light);
      return (p: number[]) => { const l = luma(p); return from.map((v, i) => v + (to[i] - v) * l); };
    });
  });
}

/** Draw a picture with its filter baked in, for a capture that cannot apply CSS filters.
 *  By pixels, as WebKit's canvas has no filter either. */
export async function bakeFilter(img: HTMLImageElement, filter: string): Promise<void> {
  try {
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d'), steps = filterSteps(filter);
    if (!ctx || !steps.length || !c.width || !c.height) return;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, c.width, c.height), d = pixels.data;
    for (let i = 0; i < d.length; i += 4) {
      let p = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
      for (const step of steps) p = step(p).map((v) => Math.max(0, Math.min(1, v)));
      for (let k = 0; k < 3; k++) d[i + k] = p[k] * 255;
    }
    ctx.putImageData(pixels, 0, 0);
    img.src = c.toDataURL('image/png');
    img.style.filter = 'none';
    await img.decode();
  } catch { /* the picture prints unfiltered */ }
}

export const BAKE_SCALE = 2; // device pixels per CSS pixel of a baked shape, so it prints sharp

/** `src` with the `drop-shadow`s of a CSS filter cast in turn, by canvas shadows, which every
 *  engine has; `scale`: its device pixels per CSS pixel. */
export function castShadows(src: HTMLCanvasElement, filter: string, scale: number): HTMLCanvasElement {
  for (const [, shadow] of filter.matchAll(/drop-shadow\(((?:[^()]|\([^()]*\))*)\)/g)) {
    const [x = 0, y = 0, blur = 0] = (shadow.match(/-?[\d.]+px/g) ?? []).map((v) => parseFloat(v) * scale);
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d');
    if (!ctx) return src;
    ctx.shadowOffsetX = x;
    ctx.shadowOffsetY = y;
    // A filter's blur is the standard deviation, a canvas shadow's twice that.
    ctx.shadowBlur = 2 * blur;
    ctx.shadowColor = shadow.replace(/-?[\d.]+px/g, '').trim();
    ctx.drawImage(src, 0, 0);
    src = c;
  }
  return src;
}

/** A baked canvas as the `<img>` that stands for a w × h box, `pad` px past it on each side. */
export async function canvasPicture(c: HTMLCanvasElement, pad: number, w: number, h: number): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = c.toDataURL('image/png');
  img.style.cssText = `position:absolute;left:${-pad}px;top:${-pad}px;width:${w + 2 * pad}px;height:${h + 2 * pad}px;max-width:none;pointer-events:none`;
  await img.decode();
  return img;
}

/** A drawn shape's `drop-shadow` filter (`rotor`, its turning box) into pixels, for the
 *  raster path, which draws no CSS filter: each outline SVG becomes a picture of itself
 *  and its shadow, drawn in the box's own axes as the filter was; the text casts none. */
export async function bakeShapeShadow(rotor: HTMLElement): Promise<void> {
  const filter = rotor.style.filter;
  const w = rotor.clientWidth, h = rotor.clientHeight;
  const svgs = Array.from(rotor.children).filter((c): c is SVGSVGElement => c instanceof SVGSVGElement);
  if (!filter.includes('drop-shadow') || !svgs.length) return;
  const nums = (filter.match(/-?[\d.]+px/g) ?? []).map((v) => Math.abs(parseFloat(v)));
  const pad = Math.ceil(3 * nums.reduce((a, b) => a + b, 0) + 4);
  try {
    for (const svg of svgs) {
      const sw = Number(svg.getAttribute('width')) || w, sh = Number(svg.getAttribute('height')) || h;
      const copy = svg.cloneNode(true) as SVGSVGElement;
      copy.setAttribute('xmlns', SVG_XMLNS);
      copy.setAttribute('width', String(sw));
      copy.setAttribute('height', String(sh));
      copy.removeAttribute('style');
      const src = new Image();
      src.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
      await src.decode();
      const c = document.createElement('canvas');
      c.width = Math.ceil((sw + 2 * pad) * BAKE_SCALE);
      c.height = Math.ceil((sh + 2 * pad) * BAKE_SCALE);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(src, pad * BAKE_SCALE, pad * BAKE_SCALE, sw * BAKE_SCALE, sh * BAKE_SCALE);
      const img = await canvasPicture(castShadows(c, filter, BAKE_SCALE), pad, sw, sh);
      svg.replaceWith(img);
    }
    rotor.style.filter = 'none';
  } catch { /* the shape prints without its shadow */ }
}
