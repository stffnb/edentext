// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A picture cut to a shape's outline, its soft edge and glow, as a DOCX has them
// (utils/docxDrawing.ts): one wrapper round the `<img>`, on the page and in the static HTML,
// and the same drawn on a canvas for the raster PDF, whose html2canvas knows none of it.
import { drawnLook, glowCss, type DrawnLook } from './docxDrawing';
import { asPictureBorder, asPictureShadow, borderPx, castShadows, canvasPicture, BAKE_SCALE } from './pictureLook';
import { dashArray, fitPath, outlineLayers, parseSvgPath, shadowCss } from './shapes';

const RECT = 'M 0 0 L 100 0 L 100 100 L 0 100 Z';
const SVG_NS = 'http://www.w3.org/2000/svg';

// The preset table is large: it loads once a picture asks for it.
let presets: typeof import('./shapePresets') | null = null;
// The outline at w × h px (0…100), a preset's drawn for that size as its corners keep their measure.
function outlineAt(look: DrawnLook, w: number, h: number, again?: () => void): string | null {
  if (look.preset && !presets && again) void import('./shapePresets').then((m) => { presets = m; again(); }, () => {});
  const path = (look.preset && presets?.presetGeometry(look.preset, w * 9525, h * 9525).path) || look.path;
  return path && outlineLayers(path).fills.length ? path : null;
}
const inPx = (path: string, w: number, h: number) => fitPath(parseSvgPath(path), 10000 / w, 10000 / h);
const filled = (path: string) => outlineLayers(path).fills.map((f) => f.d).join(' ');

/** The SVG primitives that fade an alpha towards its edge, half gone `rx`/`ry` inside it, named `soft`. */
export const softEdge = (rx: number, ry = rx): string =>
  `<feMorphology in="SourceAlpha" operator="erode" radius="${rx} ${ry}"/><feGaussianBlur stdDeviation="${rx / 2} ${ry / 2}" result="soft"/>`;
/** A soft edge's radius a w × h frame has room for. */
export const softRadius = (soft: number, w: number, h: number): number => Math.min(soft, w / 3, h / 3);

function softMask(path: string, w: number, h: number, soft: number): string {
  const r = softRadius(soft, w, h);
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="${SVG_NS}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<filter id="f" filterUnits="userSpaceOnUse" x="${-r}" y="${-r}" width="${w + 2 * r}" height="${h + 2 * r}">${softEdge(r)}</filter>`
    + `<path filter="url(#f)" d="${inPx(path, w, h)}"/></svg>`)}`;
}

/**
 * Wraps `img` in what its attributes draw beyond a rectangle, brings an existing wrapper up
 * to date or takes it away. Returns the wrapper; `again` runs once the preset table is in.
 */
export function dressPicture(img: HTMLElement, attrs: Record<string, unknown>, w: number | null, h: number | null, rotation: number, again?: () => void): HTMLElement | null {
  const look = drawnLook('image', attrs);
  let box = img.closest<HTMLElement>('.image-look');
  const own = w && h ? outlineAt(look, w, h, again) : null;
  if (!w || !h || !(own || look.soft || look.glow)) {
    box?.replaceWith(img);
    return null;
  }
  if (!box) {
    box = document.createElement('span');
    box.className = 'image-look';
    img.replaceWith(box);
    const shape = box.appendChild(document.createElement('span'));
    shape.className = 'image-shape';
    shape.appendChild(img);
  }
  const shape = box.firstElementChild as HTMLElement, s = shape.style;
  const b = asPictureBorder(attrs.border);
  const path = own ?? (look.soft || b ? RECT : null);
  s.clipPath = own && !look.soft ? `path("${inPx(filled(own), w, h)}")` : '';
  const mask = path && look.soft ? `url("${softMask(filled(path), w, h, look.soft)}")` : '';
  s.setProperty('-webkit-mask-image', mask);
  s.maskImage = mask;
  s.maskSize = mask ? '100% 100%' : '';
  s.maskRepeat = mask ? 'no-repeat' : '';
  const shadow = path ? asPictureShadow(attrs.shadow) : null;
  box.style.filter = [look.glow ? glowCss(look.glow) : '', shadow ? shadowCss(shadow, rotation) : ''].filter(Boolean).join(' ');
  // The line follows the outline, and fades with it.
  box.querySelector('.image-outline')?.remove();
  if (path) box.dataset.outlined = ''; else delete box.dataset.outlined;
  if (!b || !path) return box;
  const pen = document.createElementNS(SVG_NS, 'svg');
  pen.setAttribute('class', 'image-outline');
  pen.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const line = pen.appendChild(document.createElementNS(SVG_NS, 'path'));
  const px = borderPx(b), dashes = dashArray(b.dash, px);
  Object.entries({ d: inPx(outlineLayers(path).stroke, w, h), fill: 'none', stroke: b.color, 'stroke-width': String(px),
    ...(dashes ? { 'stroke-dasharray': dashes } : {}) }).forEach(([k, v]) => line.setAttribute(k, v));
  (look.soft ? shape : box).appendChild(pen);
  return box;
}

/** How far a frame's glow reaches past it, in px. */
export const glowReach = (look: DrawnLook): number => (look.glow ? Math.ceil(look.glow.r * 1.5) : 0);

/** A dressed picture (`.image-look`) into pixels, for a capture that draws no clip, mask or filter. */
export async function bakePicture(box: HTMLElement): Promise<void> {
  const shape = box.firstElementChild as HTMLElement, img = shape.querySelector('img');
  const w = box.offsetWidth, h = box.offsetHeight, k = BAKE_SCALE;
  if (!img || !w || !h) return;
  try {
    await img.decode();
    const nums = (box.style.filter.match(/-?[\d.]+px/g) ?? []).map((v) => Math.abs(parseFloat(v)));
    const pen = box.querySelector<SVGPathElement>('.image-outline path'), width = Number(pen?.getAttribute('stroke-width')) || 0;
    const pad = Math.ceil(3 * nums.reduce((a, b) => a + b, 0) + width + 1);
    const c = document.createElement('canvas');
    c.width = (w + 2 * pad) * k;
    c.height = (h + 2 * pad) * k;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(k, 0, 0, k, pad * k, pad * k);
    const clip = /^path\((?:evenodd, ?|nonzero, ?)?["'](.*)["']\)$/.exec(shape.style.clipPath)?.[1];
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    if (clip) ctx.clip(new Path2D(clip));
    ctx.globalAlpha = parseFloat(img.style.opacity || '1');
    ctx.drawImage(img, img.offsetLeft, img.offsetTop, img.offsetWidth, img.offsetHeight);
    ctx.restore();
    if (pen) {
      ctx.lineWidth = width;
      ctx.strokeStyle = pen.getAttribute('stroke') ?? '#000';
      ctx.setLineDash((pen.getAttribute('stroke-dasharray') ?? '').split(/[\s,]+/).map(Number).filter((n) => n > 0));
      ctx.stroke(new Path2D(pen.getAttribute('d') ?? ''));
    }
    const mask = /^url\(["']?(data:.*?)["']?\)$/.exec(shape.style.maskImage || shape.style.getPropertyValue('-webkit-mask-image'))?.[1];
    if (mask) {
      const fade = new Image();
      fade.src = mask;
      await fade.decode();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(fade, 0, 0, w, h);
    }
    box.replaceWith(await canvasPicture(castShadows(c, box.style.filter, k), pad, w, h));
  } catch { /* the picture prints as a rectangle */ }
}
