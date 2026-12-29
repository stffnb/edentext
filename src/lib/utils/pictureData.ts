// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A picture file read for the document: a photo far larger than any page shows is
// resampled first, since every pixel rides along in the autosave and in both formats.

/** The longest side kept: 3000 px is 300 dpi over 25 cm, more than a page's text width. */
export const PICTURE_MAX_SIDE = 3000;

// Raster formats a canvas writes back as the same kind; GIF (animation) and SVG stay as they are.
const RESAMPLED: Record<string, string> = { 'image/jpeg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp', 'image/bmp': 'image/png' };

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

/** The picture as a data-URI and its pixel size, resampled where it is larger than the limit;
 *  null where the file cannot be read or neither the browser nor a decoder here knows it. */
export async function readPicture(file: Blob): Promise<{ src: string; width: number; height: number } | null> {
  try {
    const src = await asDataUrl(file);
    const img = await loaded(src);
    if (img?.naturalWidth && img.naturalHeight) return keptPicture(src, img, file.type);
    const other = await converted(file);
    const drawn = other && await loaded(other);
    return drawn && drawn.naturalWidth && drawn.naturalHeight ? keptPicture(other, drawn, /^data:([^;,]+)/.exec(other)![1]) : null;
  } catch { return null; }
}

function keptPicture(src: string, img: HTMLImageElement, mime: string): { src: string; width: number; height: number } {
  const natural = { src, width: img.naturalWidth, height: img.naturalHeight };
  const redrawn = REDRAWN[mime];
  const type = redrawn ?? RESAMPLED[mime];
  const size = downscaledSize(natural.width, natural.height);
  if (!type || (!redrawn && size.width === natural.width)) return natural;
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return natural;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, size.width, size.height);
  const smaller = canvas.toDataURL(type, 0.9);
  // A browser that cannot write the type hands back PNG; keep whichever is shorter.
  return redrawn || smaller.length < src.length ? { src: smaller, ...size } : natural;
}
