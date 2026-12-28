// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A TIFF's first frame as RGBA pixels. The decoder takes every size and count a file states
// as it stands, so the frame's directory is read here first and only a bounded one is handed on.
import * as UTIF from 'utif2';
import { IMPORT_LIMITS, inflateWithin } from './importLimits';

// Bytes per value of the field types 1 (BYTE) to 13 (IFD).
const TYPE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
// Fields that send the decoder into further directories (sub-images, EXIF, GPS, maker notes)
// or pick a camera's raw format; none belongs to the picture shown.
const HIDDEN = new Set([45, 271, 330, 34665, 34853, 37500, 50740, 50885, 61440]);
// Uncompressed, fax, LZW, JPEG, deflate and PackBits: what a picture in a document uses.
const COMPRESSIONS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 32773, 32946]);
const DEFLATE = new Set([8, 32946]);
const JPEG = new Set([6, 7]);

export type TiffFrame = { buffer: ArrayBuffer; width: number; height: number };

// The largest frame a JPEG stream declares, 0 where it declares none. A height of 0 is
// stated later in the stream, so it counts as the largest there is.
function jpegPixels(b: Uint8Array): number {
  let most = 0;
  for (let i = b.indexOf(0xff); i >= 0 && i + 9 < b.length; i = b.indexOf(0xff, i + 1)) {
    const marker = b[i + 1], components = b[i + 9];
    if (marker < 0xc0 || marker > 0xcf || marker === 0xc4 || marker === 0xc8 || marker === 0xcc || components < 1 || components > 4) continue;
    most = Math.max(most, ((b[i + 5] << 8 | b[i + 6]) || 0xffff) * (b[i + 7] << 8 | b[i + 8]));
  }
  return most;
}

/** The first frame's size and a copy of the file that holds only that frame, or null where
 *  the file is damaged, of a kind no document picture has, or beyond the import limits. */
export function tiffFrame(bytes: Uint8Array): TiffFrame | null {
  const data = new Uint8Array(bytes);
  const view = new DataView(data.buffer);
  const le = view.getUint16(0) === 0x4949;
  if (view.getUint16(2, le) !== 42) return null;
  const start = view.getUint32(4, le);
  const count = view.getUint16(start, le);
  const fields = new Map<number, { type: number; num: number; at: number }>();
  let stated = 0;
  for (let i = 0; i < count; i++) {
    const at = start + 2 + i * 12;
    const tag = view.getUint16(at, le), type = view.getUint16(at + 2, le), num = view.getUint32(at + 4, le);
    if (HIDDEN.has(tag)) { view.setUint16(at, 0); view.setUint32(at + 4, 0); continue; }
    const size = (TYPE_BYTES[type] ?? 0) * num;
    // Values lie in the file and hardly ever share a place, so a larger sum is a false count.
    if ((stated += size) > 4 * data.length) return null;
    fields.set(tag, { type, num, at: size > 4 ? view.getUint32(at + 8, le) : at + 8 });
  }
  // Further frames are not shown, and a chain of them may lead back to itself.
  view.setUint32(start + 2 + count * 12, 0);

  const value = (tag: number, i = 0): number => {
    const f = fields.get(tag);
    if (!f || i >= f.num) return NaN;
    return f.type === 3 ? view.getUint16(f.at + 2 * i, le) : f.type === 4 || f.type === 13 ? view.getUint32(f.at + 4 * i, le) : NaN;
  };
  const optional = (tag: number, fallback: number) => (fields.has(tag) ? value(tag) : fallback);
  const width = value(256), height = value(257);
  const bits = optional(258, 1) * optional(277, 1);
  const compression = optional(259, 1);
  const bytesOf = (w: number, h: number) => Math.ceil((w * bits) / 8) * h;
  // Written so that a missing or absurd number (NaN, Infinity) fails too.
  if (!(width > 0 && height > 0 && bits > 0 && width * height <= IMPORT_LIMITS.convertedImagePixels
    && bytesOf(width, height) <= IMPORT_LIMITS.convertedImageBytes
    && value(262) <= 8 && COMPRESSIONS.has(compression))) return null;

  // The decoder works through every strip or tile, each at the full size it is stated to have.
  const tiled = fields.has(322);
  const places = tiled || !fields.has(273) ? 324 : 273, lengths = tiled || !fields.has(279) ? 325 : 279;
  const parts = fields.get(places)?.num ?? 0;
  const partHeight = tiled ? value(323) : Math.min(optional(278, height), height);
  const partWidth = tiled ? value(322) : width;
  const across = Math.ceil(width / partWidth), down = Math.ceil(height / partHeight);
  const worked = bytesOf(partWidth, partHeight) * (tiled ? across * down : parts);
  if (!(parts > 0 && partHeight > 0 && worked <= 2 * IMPORT_LIMITS.convertedImageBytes)) return null;

  let packed = 0, unpacked = 0, pixels = 0;
  const header = fields.has(513) ? data.subarray(value(513), value(513) + value(514)) : null;
  for (let i = 0; i < parts; i++) {
    // A single uncompressed strip often states no size; the decoder derives it.
    const length = fields.has(lengths) ? value(lengths, i) : 0;
    if (!((packed += length) <= 4 * data.length)) return null;
    if (compression === 1) continue;
    const at = value(places, i), part = data.subarray(at, at + length);
    if (DEFLATE.has(compression)) unpacked += inflateWithin(part.subarray(2, -4), 2 * IMPORT_LIMITS.convertedImageBytes - unpacked).length;
    if (JPEG.has(compression)) pixels += jpegPixels(part) || (header && jpegPixels(header)) || width * height;
    if (pixels > 2 * IMPORT_LIMITS.convertedImagePixels) return null;
  }
  return { buffer: data.buffer, width, height };
}

export function tiffRgba(frame: TiffFrame): Uint8Array | null {
  const [first] = UTIF.decode(frame.buffer);
  if (!first) return null;
  UTIF.decodeImage(frame.buffer, first);
  return UTIF.toRGBA8(first);
}

/** A picture's first frame within `maxPixels`: its pixels, null where they cannot be read.
 *  Null altogether where the frame is refused, before anything of it is unpacked. */
export function unpackTiff(bytes: Uint8Array, maxPixels: number): { width: number; height: number; rgba: Uint8Array | null } | null {
  const frame = tiffFrame(bytes);
  if (!frame || frame.width * frame.height > maxPixels) return null;
  let rgba: Uint8Array | null = null;
  try { rgba = tiffRgba(frame); } catch { /* damaged pixels still count as tried */ }
  const bytesNeeded = frame.width * frame.height * 4;
  return { width: frame.width, height: frame.height, rgba: rgba && rgba.length >= bytesNeeded ? rgba.subarray(0, bytesNeeded) : null };
}
