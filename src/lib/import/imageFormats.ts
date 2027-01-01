// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Image formats, shared by both importers. An <img> renders only a fixed set, so the
// rest (WMF/EMF/SVM/TIFF/…) is decoded client-side (convertUnsupportedImages) or skipped
// with a warning. Resolved by extension, then by magic number so mislabels still work.
import { isPhoto } from '../utils/photo';
import { IMPORT_LIMITS, unzipWithinLimits } from './importLimits';

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  apng: 'image/apng',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  pjpeg: 'image/jpeg',
  pjp: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
};

export function imageExtOf(path: string): string {
  const bare = path.split(/[?#]/)[0];
  return bare.split('.').pop()?.toLowerCase() ?? '';
}

// A renderable mime from the magic number, or null (unknown/unrenderable). Only the
// formats browsers display are recognised — a metafile/TIFF signature returns null.
function sniffImageMime(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b.length < 4) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00) return 'image/x-icon';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
    && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
  }
  // SVG is XML text: look for an <svg root within the leading bytes.
  const head = String.fromCharCode(...b.subarray(0, Math.min(b.length, 256))).toLowerCase();
  if (head.includes('<svg')) return 'image/svg+xml';
  return null;
}

// A picture's own size in cm, what ODF's fo:clip lengths are measured against: a bitmap's
// pixels at the resolution it states (PNG pHYs, JPEG JFIF), 96dpi where it states none; a
// metafile's frame (EMF rclFrame, 0.01mm; a placeable WMF's box); an SVG's or EPS's width and height, CSS px at 96dpi.
// LibreOffice takes the screen's resolution there (128dpi probed on macOS). `inPixels`: a
// bitmap's pixels as they are.
export function imageSizeCm(b: Uint8Array, inPixels = false): { w: number; h: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const cm = (w: number, h: number, dx = 96, dy = dx) => (inPixels && w && h ? { w, h } : w && h && dx > 0 && dy > 0 ? { w: (w / dx) * 2.54, h: (h / dy) * 2.54 } : null);
  const mime = sniffImageMime(b);
  if (mime === 'image/png' && b.length >= 24) {
    for (let i = 8; i + 8 <= b.length;) {
      const len = u32(i), type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (type === 'pHYs' && b[i + 16] === 1) return cm(u32(16), u32(20), u32(i + 8) * 0.0254, u32(i + 12) * 0.0254);
      if (type === 'IDAT' || type === 'IEND') break;
      i += 12 + len;
    }
    return cm(u32(16), u32(20));
  }
  if (mime === 'image/jpeg') {
    let dpi: [number, number] | null = null;
    for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
      const marker = b[i + 1], len = u16(i + 2);
      if (marker === 0xe0 && String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]) === 'JFIF') {
        const unit = b[i + 11], x = u16(i + 12), y = u16(i + 14);
        if (unit === 1) dpi = [x, y];
        else if (unit === 2) dpi = [x * 2.54, y * 2.54];
      }
      // SOF0–SOF15, less DHT (c4), JPG (c8) and DAC (cc): height, then width.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return cm(u16(i + 7), u16(i + 5), ...(dpi ?? [96, 96]));
      i += 2 + len;
    }
    return null;
  }
  if (mime === 'image/gif' && b.length >= 10) return cm(b[6] | (b[7] << 8), b[8] | (b[9] << 8));
  if (isEmf(b, '') && b.length >= 40) {
    const d = new DataView(b.buffer, b.byteOffset, 40);
    const w = d.getInt32(32, true) - d.getInt32(24, true), h = d.getInt32(36, true) - d.getInt32(28, true);
    return w > 0 && h > 0 ? { w: w / 1000, h: h / 1000 } : null;
  }
  if (isWmfBytes(b)) return wmfSizeCm(b);
  if (isTiff(b, '')) {
    const t = tiffSize(b);
    return t && cm(t.w, t.h, t.dx, t.dy);
  }
  // EPS states its box in points, PCX its corners in pixels and a resolution.
  const eps = /%!PS[^]*?%%BoundingBox:\s*(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)/.exec(new TextDecoder('latin1').decode(b.subarray(0, 4096)))?.slice(1).map(Number);
  if (eps) return eps[2] > eps[0] && eps[3] > eps[1] ? { w: ((eps[2] - eps[0]) / 72) * 2.54, h: ((eps[3] - eps[1]) / 72) * 2.54 } : null;
  if (b.length > 128 && b[0] === 10 && b[1] <= 5 && b[2] === 1) {
    const le = (i: number) => b[i] | (b[i + 1] << 8), dpi = le(12) > 1 && le(14) > 1;
    return cm(Math.max(0, le(8) - le(4) + 1), Math.max(0, le(10) - le(6) + 1), dpi ? le(12) : 96, dpi ? le(14) : 96);
  }
  if (mime === 'image/svg+xml') {
    const root = /<svg\b[^>]*>/i.exec(new TextDecoder().decode(b.subarray(0, 4096)))?.[0] ?? '';
    const len = (name: string) => {
      const m = new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)\\s*(px|pt|pc|mm|cm|in)?\\s*["']`).exec(root);
      return m ? +m[1] * SVG_UNIT_CM[m[2] ?? 'px'] : NaN;
    };
    const w = len('width'), h = len('height');
    return w > 0 && h > 0 ? { w, h } : null;
  }
  return null;
}

/** The size ODF's contour is drawn against, the picture's own: a bitmap's in pixels (probed). */
export function contourSize(b: Uint8Array): { w: string; h: string } | null {
  const size = imageSizeCm(b, true), unit = /png|jpeg|gif/.test(sniffImageMime(b) ?? '') ? 'px' : 'cm';
  return size && { w: `${+size.w.toFixed(3)}${unit}`, h: `${+size.h.toFixed(3)}${unit}` };
}

// A TIFF's pixels and resolution from the first frame's directory; nothing is unpacked.
function tiffSize(b: Uint8Array): { w: number; h: number; dx?: number; dy?: number } | null {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49;
  const at = b.length >= 8 ? d.getUint32(4, le) : b.length;
  const tags = new Map<number, number>();
  if (at + 2 > b.length) return null;
  for (let i = 0, e = at + 2; i < d.getUint16(at, le) && e + 12 <= b.length; i++, e += 12) {
    const type = d.getUint16(e + 2, le), far = d.getUint32(e + 8, le);
    if (type === 3) tags.set(d.getUint16(e, le), d.getUint16(e + 8, le));
    else if (type === 4) tags.set(d.getUint16(e, le), far);
    else if (type === 5 && far + 8 <= b.length) tags.set(d.getUint16(e, le), d.getUint32(far, le) / d.getUint32(far + 4, le));
  }
  const unit = tags.get(296) ?? 2, per = unit === 2 ? 1 : unit === 3 ? 2.54 : NaN;
  const [w = 0, h = 0, x = NaN, y = x] = [256, 257, 282, 283].map((t) => tags.get(t));
  return { w, h, ...(x * per > 0 && y * per > 0 && x * y < Infinity ? { dx: x * per, dy: y * per } : {}) };
}

const SVG_UNIT_CM: Record<string, number> = { px: 2.54 / 96, pt: 2.54 / 72, pc: 2.54 / 6, mm: 0.1, cm: 1, in: 2.54 };

// The mime to render `bytes` (from `path`) as, or null when the browser can't display
// the format. Extension wins when renderable; otherwise the magic number is consulted.
export function displayableImageMime(bytes: Uint8Array, path: string): string | null {
  const byExt = MIME_BY_EXT[imageExtOf(path)];
  if (byExt) return byExt;
  return sniffImageMime(bytes);
}

type ToBase64 = { toBase64?: () => string };

export function bytesToBase64(bytes: Uint8Array): string {
  // The native encoder where the browser has one — a picture-heavy file spends a
  // quarter second in the loop below, which is only the fallback.
  const native = (bytes as Uint8Array & ToBase64).toBase64;
  if (native) return native.call(bytes);
  let bin = '';
  const chunk = 0x8000; // chunk so String.fromCharCode doesn't blow the call stack
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

// A JPEG's colour component count (4 = CMYK) and where its ICC profile segments sit.
// Marker walk up to the scan; a segment is 0xFF, marker, 2-byte length, payload.
function jpegHeader(b: Uint8Array): { components: number; icc: Array<[number, number]> } {
  const icc: Array<[number, number]> = [];
  let components = 0;
  let i = 2;
  while (i + 3 < b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    const len = (b[i + 2] << 8) | b[i + 3];
    // SOF0…SOF15 (not the DHT/JPG/DAC markers sharing the range) carry the component count.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      components = b[i + 9];
    } else if (marker === 0xe2 && String.fromCharCode(...b.subarray(i + 4, i + 15)) === 'ICC_PROFILE') {
      icc.push([i, i + 2 + len]);
    }
    i += 2 + len;
  }
  return { components, icc };
}

// Chromium colour-manages a CMYK JPEG through its embedded profile where LibreOffice and
// Word convert it naively — measured on a CMYK logo: its blue arrived (0,80,131) against
// LibreOffice's (0,32,183), its black as grey. Dropping the profile makes the two agree.
export function stripCmykIccProfile(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const { components, icc } = jpegHeader(bytes);
  if (components !== 4 || !icc.length) return bytes;
  const out = new Uint8Array(bytes.length - icc.reduce((n, [from, to]) => n + (to - from), 0));
  let at = 0;
  let kept = 0;
  for (const [from, to] of icc) {
    out.set(bytes.subarray(kept, from), at);
    at += from - kept;
    kept = to;
  }
  out.set(bytes.subarray(kept), at);
  return out;
}

// A base64 data-URI for a displayable image, or null when the format can't be shown.
export function imageDataUrl(bytes: Uint8Array, path: string): string | null {
  const mime = displayableImageMime(bytes, path);
  if (!mime) return null;
  return `data:${mime};base64,${bytesToBase64(mime === 'image/jpeg' ? stripCmykIccProfile(bytes) : bytes)}`;
}

// One inflate per opened file: the format pre-pass and the importer read the same
// archive, and a picture-heavy one costs a quarter second per pass.
const archives = new WeakMap<Uint8Array, Record<string, Uint8Array>>();

export function unzipArchive(bytes: Uint8Array): Record<string, Uint8Array> {
  const known = archives.get(bytes);
  if (known) return known;
  const files = unzipWithinLimits(bytes);
  archives.set(bytes, files);
  return files;
}

// ---- client-side decoding of formats the browser can't render ----------------

// A map from archive path to a decoded PNG data-URI, produced by the async pre-pass and
// consulted by the synchronous importers before they read the raw bytes.
export type ConvertedImages = Map<string, string>;

// TIFF: 'II*\0' (little-endian) or 'MM\0*' (big-endian), or a .tif/.tiff extension.
function isTiff(bytes: Uint8Array, path: string): boolean {
  const ext = imageExtOf(path);
  if (ext === 'tif' || ext === 'tiff') return true;
  return bytes.length >= 4
    && ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00)
      || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a));
}

// EMF: the record header's ' EMF' signature at byte 40, or a .emf extension.
function isEmf(bytes: Uint8Array, path: string): boolean {
  if (imageExtOf(path) === 'emf') return true;
  return bytes.length >= 44 && new DataView(bytes.buffer, bytes.byteOffset, 44).getUint32(40, true) === 0x464d4520;
}

export const PLACEABLE_KEY = 0x9ac6cdd7;

// A plain header: type 1 (memory) or 2 (disk), nine words long, version 1.0 or 3.0.
export function plainHeaderAt(d: DataView, at: number): boolean {
  if (d.byteLength < at + 18) return false;
  const type = d.getUint16(at, true), words = d.getUint16(at + 2, true), version = d.getUint16(at + 4, true);
  return (type === 1 || type === 2) && words === 9 && (version === 0x100 || version === 0x300);
}

export function isWmfBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 18) return false;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (bytes.length >= 40 && d.getUint32(0, true) === PLACEABLE_KEY) || plainHeaderAt(d, 0);
}

// The placeable header's bounding box in cm (bbox in logical units, `inch` of them per inch).
function wmfSizeCm(bytes: Uint8Array): { w: number; h: number } | null {
  if (bytes.length < 22) return null;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (d.getUint32(0, true) !== PLACEABLE_KEY) return null;
  const inch = d.getUint16(14, true);
  const w = Math.abs(d.getInt16(10, true) - d.getInt16(6, true)), h = Math.abs(d.getInt16(12, true) - d.getInt16(8, true));
  return inch && w && h ? { w: (w / inch) * 2.54, h: (h / inch) * 2.54 } : null;
}

// WMF: the placeable key or a plain metafile header, or a .wmf extension.
function isWmf(bytes: Uint8Array, path: string): boolean {
  return imageExtOf(path) === 'wmf' || isWmfBytes(bytes);
}

// True when the browser can't display the bytes directly but a lazy decoder can turn
// them into something it can (see convertImageToDataUrl).
export function isConvertibleImage(bytes: Uint8Array, path: string): boolean {
  return displayableImageMime(bytes, path) === null && (isTiff(bytes, path) || isEmf(bytes, path) || isWmf(bytes, path));
}

// RGBA pixels → a PNG data-URI via an offscreen canvas (browser only, which is where
// import runs). null when there's no 2D context or the dimensions are empty.
function rgbaToPngDataUrl(rgba: Uint8Array, w: number, h: number): string | null {
  if (!w || !h || !Number.isSafeInteger(w) || !Number.isSafeInteger(h)
    || w * h > IMPORT_LIMITS.convertedImagePixels || rgba.length > IMPORT_LIMITS.convertedImageBytes
    || rgba.length < w * h * 4) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const cctx = canvas.getContext('2d');
  if (!cctx) return null;
  cctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  return canvas.toDataURL('image/png');
}

type TiffResult = { pixels: number; png: Blob | null };
// One worker for a document's TIFFs, started with the first: unpacking takes up to 0.13 s
// per million pixels. `convert` gives null where no worker runs, and the caller does it itself.
class TiffWorker {
  private worker: Worker | null | undefined;
  convert(bytes: Uint8Array, maxPixels: number): Promise<TiffResult | null> {
    if (this.worker === undefined) {
      try {
        this.worker = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' ? null
          : new Worker(new URL('./tiffWorker.ts', import.meta.url), { type: 'module' });
      } catch { this.worker = null; }
    }
    const worker = this.worker;
    if (!worker) return Promise.resolve(null);
    return new Promise((done) => {
      worker.onmessage = (e: MessageEvent<TiffResult>) => done(e.data);
      worker.onerror = () => { this.close(); done(null); };
      worker.postMessage({ bytes, maxPixels });
    });
  }
  close(): void { this.worker?.terminate(); this.worker = null; }
}

// Decode a convertible format to a PNG data-URI, lazy-loading the decoder so it never
// enters the baseline bundle. null when it isn't convertible, decoding fails or `budget`
// has too few pixels left for it.
export async function convertImageToDataUrl(bytes: Uint8Array, path: string, budget: { pixels: number }, tiffs?: TiffWorker): Promise<string | null> {
  try {
    if (isTiff(bytes, path)) {
      const inWorker = await tiffs?.convert(bytes, budget.pixels);
      if (inWorker) {
        budget.pixels -= inWorker.pixels;
        return inWorker.png && `data:image/png;base64,${bytesToBase64(new Uint8Array(await inWorker.png.arrayBuffer()))}`;
      }
      const got = (await import('./tiff')).unpackTiff(bytes, budget.pixels);
      if (!got) return null;
      budget.pixels -= got.width * got.height;
      return got.rgba && rgbaToPngDataUrl(got.rgba, got.width, got.height);
    }
    if (isEmf(bytes, path)) {
      const svg = (await import('./emf')).emfToSvg(bytes);
      return svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;
    }
    if (isWmf(bytes, path)) {
      const svg = (await import('./wmf')).wmfToSvg(bytes);
      return svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;
    }
  } catch { /* corrupt/unsupported → the importer skips it with a warning */ }
  return null;
}

/** A picture file the browser cannot draw itself, as one it can; null where no decoder here knows it. */
export async function convertPictureFile(bytes: Uint8Array, name: string): Promise<string | null> {
  const tiffs = new TiffWorker();
  const url = await convertImageToDataUrl(bytes, name, { pixels: IMPORT_LIMITS.convertedImagePixels }, tiffs);
  tiffs.close();
  return url;
}

// Only archive entries in an image folder (ODF Pictures/ and an embedded object's
// ObjectReplacements/, DOCX word/media/) are probed.
function looksLikeMedia(path: string): boolean {
  return /(^|\/)(Pictures|media|ObjectReplacements)\//i.test(path);
}

// Pre-decode every convertible image in an .odt/.docx archive to a PNG data-URI, so the
// synchronous importer can resolve them. Lazy: the decoder is only imported when such an
// image is actually present, so ordinary documents load with zero extra cost.
// Only a TIFF's pixels are unpacked here and count towards `maxPixels`: a metafile becomes
// SVG, and what the browser reads itself it decodes when the picture is painted.
export async function convertUnsupportedImages(bytes: Uint8Array, maxPixels: number = IMPORT_LIMITS.convertedTotalPixels): Promise<ConvertedImages> {
  const out: ConvertedImages = new Map();
  const budget = { pixels: maxPixels };
  let files: Record<string, Uint8Array>;
  try { files = unzipArchive(bytes); } catch { return out; }
  const tiffs = new TiffWorker();
  for (const [path, data] of Object.entries(files)) {
    if (!looksLikeMedia(path) || !isConvertibleImage(data, path)) continue;
    const url = await convertImageToDataUrl(data, path, budget, tiffs);
    if (url) out.set(path, url);
  }
  tiffs.close();
  return out;
}

// A picture the editor can only show converted or as a placeholder rides its node as the
// file's own bytes (`original`), so a save writes it back unchanged into each format that
// reads it; elsewhere the shown picture goes out, unless that is only the placeholder.
const KEPT_PICTURES: Record<string, { mime: string; formats: ('docx' | 'odt')[] }> = {
  wmf: { mime: 'image/x-wmf', formats: ['docx', 'odt'] },
  emf: { mime: 'image/x-emf', formats: ['docx', 'odt'] },
  tiff: { mime: 'image/tiff', formats: ['docx', 'odt'] },
  eps: { mime: 'image/x-eps', formats: ['docx', 'odt'] },
  pcx: { mime: 'image/x-pcx', formats: ['docx', 'odt'] },
  pict: { mime: 'image/pict', formats: ['docx', 'odt'] },
  svm: { mime: 'image/x-svm', formats: ['odt'] },
  wdp: { mime: 'image/vnd.ms-photo', formats: ['docx'] },
  pdf: { mime: 'application/pdf', formats: ['odt'] },
  heic: { mime: 'image/heic', formats: ['odt'] },
  heif: { mime: 'image/heif', formats: ['odt'] },
  jxl: { mime: 'image/jxl', formats: ['odt'] },
};
const KEPT_EXTS: Record<string, string> = { hdp: 'wdp', jxr: 'wdp', pct: 'pict', pic: 'pict', epsf: 'eps', epsi: 'eps', hif: 'heif' };
// An extension a package gives to parts that are no pictures, whose type it would take on.
const NO_PICTURE_EXT = /^(xml|rels|vml|bin|odttf|fntdata|(doc|dot|xls|ppt)[xm]?|html?|txt|rtf)$/;
const keptPictureTypeOf = (ext: string): string => KEPT_PICTURES[ext]?.mime ?? `image/x-${ext}`;

// Any other picture goes by its extension, the program that reads it by its bytes.
function keptKind(bytes: Uint8Array, path: string, drawn: boolean): string | null {
  if (displayableImageMime(bytes, path)) return null;
  // A TIFF turned into a PNG lost nothing a page shows, so only an undrawn one is kept.
  if (isTiff(bytes, path)) return drawn ? null : 'tiff';
  if (isEmf(bytes, path)) return 'emf';
  if (isWmf(bytes, path)) return 'wmf';
  const head = String.fromCharCode(...bytes.subarray(0, 6)), ext = imageExtOf(path);
  if (ext === 'svm' || head === 'VCLMTF') return 'svm';
  if (head.startsWith('%PDF')) return 'pdf';
  if (head.startsWith('%!PS') || head.startsWith('\xc5\xd0\xd3\xc6')) return 'eps';
  const kind = KEPT_EXTS[ext] ?? ext;
  return /^[a-z0-9]{1,8}$/.test(kind) && !NO_PICTURE_EXT.test(kind) ? kind : 'img';
}

const keptUrls = new WeakMap<Uint8Array, string>();
// The `original` attr for the picture at `path`, or null when the browser shows it as it is.
// `drawn`: the editor shows it, converted. Its bytes are copied, never decoded.
export function keptPictureOf(bytes: Uint8Array | undefined, path: string | undefined, drawn: boolean): string | null {
  if (!bytes?.length || !path || bytes.length > IMPORT_LIMITS.convertedImageBytes) return null;
  const kind = keptKind(bytes, path, drawn);
  if (!kind) return null;
  const url = keptUrls.get(bytes) ?? `data:${keptPictureTypeOf(kind)};base64,${bytesToBase64(bytes)}`;
  keptUrls.set(bytes, url);
  return url;
}

/** The content type a package lists for a picture's extension. */
export const pictureTypeOf = (ext: string): string => MIME_BY_EXT[ext] ?? keptPictureTypeOf(ext);

// A node's kept picture as `format` writes it, or null where the shown picture goes out.
export function keptPictureFor(attrs: Record<string, unknown> | undefined, format: 'docx' | 'odt'): { bytes: Uint8Array; mime: string; ext: string } | null {
  const m = typeof attrs?.original === 'string' ? /^data:([^;,]+);base64,(.+)$/.exec(attrs.original) : null;
  if (!m) return null;
  const other = /^image\/x-([a-z0-9]{1,8})$/.exec(m[1])?.[1];
  const ext = Object.keys(KEPT_PICTURES).find((k) => KEPT_PICTURES[k].mime === m[1])
    ?? (other && !MIME_BY_EXT[other] && !NO_PICTURE_EXT.test(other) ? other : null);
  if (!ext || !((KEPT_PICTURES[ext]?.formats ?? ['odt']).includes(format) || isPlaceholderImage(attrs!.src))) return null;
  try {
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, mime: m[1], ext };
  } catch { return null; }
}

const PLACEHOLDER_LINE = 'stroke="#c2c2c8" stroke-dasharray="6 4"';
/** Whether a `src` is a box of `placeholderImage`, not a picture. */
export const isPlaceholderImage = (src: unknown): boolean =>
  isSvgDataUrl(src) && src.slice(0, 600).includes(encodeURIComponent(PLACEHOLDER_LINE));

// A frame whose picture cannot be shown — a chart, a metafile — as a labelled box at
// the drawing's own size, so the document keeps the space it reserves for it.
export function placeholderImage(label: string, widthPx: number, heightPx: number): string {
  const w = Math.max(8, Math.round(widthPx));
  const h = Math.max(8, Math.round(heightPx));
  const text = label.replace(/[<>&]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" fill="#f4f4f5" ${PLACEHOLDER_LINE}/>`
    + `<text x="${w / 2}" y="${h / 2}" fill="#8a8a90" font-family="sans-serif" font-size="13"`
    + ` text-anchor="middle" dominant-baseline="middle">${text}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// What holds a place no drawn node can: a drawing group's box in its line, an empty shape
// a text box cannot nest. A see-through picture of that size, which every format carries.
export const SPACER_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';

// Word reads no SVG, and not every version a WebP or AVIF, so they go into a .docx as pixels.
// The browser is the only renderer at hand, so the export draws them onto a canvas; off the
// main thread (the test suite) there is none and the caller keeps the picture.
const SVG_RASTER_SCALE = 2; // the picture is placed at CSS px, so raster at 2× for print

export function isSvgDataUrl(src: unknown): src is string {
  return typeof src === 'string' && src.startsWith('data:image/svg+xml');
}

// Below this a PNG is small enough to lose nothing; a photo above it takes many megabytes as one.
const LARGE_PHOTO_PIXELS = 1e6;

/** A picture drawn to PNG at twice the given size, a bitmap (`ownSize`) at its own pixels and,
 *  where it is a large opaque photo, to JPEG. */
export async function svgToPngDataUrl(src: string, widthPx: number, heightPx: number, ownSize = false): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(widthPx * SVG_RASTER_SCALE));
    canvas.height = Math.max(1, Math.round(heightPx * SVG_RASTER_SCALE));
    // Probed before the image is loaded, not after: jsdom has a document and an Image
    // whose onload never fires for a data URI, and awaiting that one hangs the caller.
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const img = new Image();
    await new Promise<void>((ok, fail) => {
      img.onload = () => ok();
      img.onerror = () => fail(new Error('svg'));
      img.src = src;
    });
    if (ownSize && img.naturalWidth && img.naturalWidth * img.naturalHeight <= IMPORT_LIMITS.convertedImagePixels) {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const photo = ownSize && canvas.width * canvas.height >= LARGE_PHOTO_PIXELS && isPhoto(ctx, canvas.width, canvas.height);
    return photo ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
