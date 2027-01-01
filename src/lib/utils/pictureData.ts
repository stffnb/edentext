// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A picture file read for the document: a photo far larger than any page shows is
// resampled first, since every pixel rides along in the autosave and in both formats.

import { beforeLongStep, whileInserting } from './insertingPicture.svelte';

/** The longest side kept: 3000 px is 300 dpi over 25 cm, more than a page's text width. */
export const PICTURE_MAX_SIDE = 3000;

// Raster formats a canvas writes back as the same kind; GIF (animation) and SVG stay as they are.
const RESAMPLED: Record<string, string> = { 'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp', 'image/bmp': 'image/png' };

/** The size a picture of w × h keeps: its longest side at most `max`, the ratio unchanged. */
export function downscaledSize(w: number, h: number, max = PICTURE_MAX_SIDE): { width: number; height: number } {
  const f = Math.min(1, max / Math.max(w, h, 1));
  return { width: Math.max(1, Math.round(w * f)), height: Math.max(1, Math.round(h * f)) };
}

const asDataUrl = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const loaded = (src: string): Promise<HTMLImageElement | null> => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});

// Formats only some browsers draw (WebKit's): kept as one all of them do, or the document
// would show a gap elsewhere. A photo becomes a JPEG, a scan a PNG.
const REDRAWN: Record<string, string> = { 'image/heic': 'image/jpeg', 'image/heif': 'image/jpeg', 'image/tiff': 'image/png' };

// What the browser cannot draw goes through the decoders an opened file's pictures use.
async function converted(file: Blob): Promise<string | null> {
  const { convertPictureFile } = await import('../import/imageFormats');
  return convertPictureFile(new Uint8Array(await file.arrayBuffer()), file instanceof File ? file.name : '');
}

/** A picture's data-URI and pixel size, and the pixels the file had before any resampling. */
export type ReadPicture = { src: string; width: number; height: number; fileWidth: number; fileHeight: number };

/** The picture as a data-URI and its pixel size, resampled where it is larger than the limit;
 *  null where the file cannot be read or neither the browser nor a decoder here knows it. */
export async function readPicture(file: Blob): Promise<ReadPicture | null> {
  return whileInserting(() => read(file));
}

async function read(file: Blob): ReturnType<typeof readPicture> {
  try {
    const img = await drawable(file);
    if (img) return await keptPicture(file, img);
    const src = await converted(file);
    const other = src && await (await fetch(src)).blob(), drawn = other && await drawable(other);
    return drawn ? await keptPicture(other, drawn, src) : null;
  } catch { return null; }
}

// Drawn from the file itself: a photo as a data-URI is a string of many megabytes to parse.
async function drawable(file: Blob): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loaded(url);
    if (!img?.naturalWidth || !img.naturalHeight) return null;
    await img.decode().catch(() => {});
    return img;
  } finally { URL.revokeObjectURL(url); }
}

const PHOTO_MAX_EVEN = 0.4;
const FAR_SMALLER = 3;

// A photo repeats its left neighbour in hardly any pixel (measured up to 0.27), a page, chart
// or screenshot in more than half, one with a photo in it too; see-through pixels need PNG.
function isPhoto(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const px = new Uint32Array(ctx.getImageData(0, 0, w, h).data.buffer);
  let even = 0, seen = 0, all = 0xffffffff;
  for (let y = 0; y < h; y += 8) {
    for (let i = y * w + 1; i < (y + 1) * w; i++, seen++) if (px[i] === px[i - 1]) even++;
  }
  if (even >= seen * PHOTO_MAX_EVEN) return false;
  for (let i = 0; i < px.length; i++) all &= px[i];
  return all >>> 24 === 255;
}

async function keptPicture(file: Blob, img: HTMLImageElement, own?: string | null): Promise<ReadPicture> {
  const was = { fileWidth: img.naturalWidth, fileHeight: img.naturalHeight };
  const natural = async () => ({ src: own ?? await asDataUrl(file), width: img.naturalWidth, height: img.naturalHeight, ...was });
  const redrawn = REDRAWN[file.type];
  const type = redrawn ?? RESAMPLED[file.type];
  const size = downscaledSize(img.naturalWidth, img.naturalHeight);
  const smaller = size.width < img.naturalWidth || size.height < img.naturalHeight;
  if (!type || (!redrawn && !smaller)) return natural();
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return natural();
  ctx.imageSmoothingQuality = 'high';
  await beforeLongStep();
  ctx.drawImage(img, 0, 0, size.width, size.height);
  const bytes = (src: string) => src.length * 0.75;
  if (smaller && type === 'image/png' && isPhoto(ctx, size.width, size.height)) {
    await beforeLongStep();
    const jpeg = canvas.toDataURL('image/jpeg', 0.9);
    // The file's own size stands in for the PNG's, which takes far longer to write.
    const png = redrawn ? Infinity : file.size * (size.width / img.naturalWidth) ** 2;
    if (jpeg.startsWith('data:image/jpeg') && bytes(jpeg) * FAR_SMALLER < png) return { src: jpeg, ...size, ...was };
  }
  await beforeLongStep();
  const src = canvas.toDataURL(type, 0.9);
  // A browser that cannot write the type hands back PNG; keep whichever is shorter.
  return redrawn || bytes(src) < file.size ? { src, ...size, ...was } : natural();
}
