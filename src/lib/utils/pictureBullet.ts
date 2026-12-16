// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Picture bullets: a bullet list's `bulletImage` attr, `{ src, width, height }` with a
// data-URL src (or its `idb:` key) and the size in pt (0 = none given: the editor draws it at the font size,
// the exports at FALLBACK_PT). ODF writes text:list-level-style-image, DOCX w:numPicBullet.
// `original` is the file's own metafile behind a converted `src` (`keptPictureOf`).

import { keptPictureFor } from '../import/imageFormats';

export type PictureBullet = { src: string; width: number; height: number; original?: string };

// Neither format has a size-less picture bullet; 12pt is the body's default font size.
export const PICTURE_BULLET_FALLBACK_PT = 12;

export function pictureBulletAttr(raw: unknown): PictureBullet | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  // A large one may be its key: in a session until it arrives (`collab/pictures.ts`), in a
  // stored document whose picture the image store lost (`restoreImages`).
  if (typeof r.src !== 'string' || !/^(?:data:image\/[a-z0-9.+-]+[;,]|idb:[a-z0-9]+$)/i.test(r.src)) return null;
  const pt = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 10) / 10 : 0);
  const original = typeof r.original === 'string' && /^(?:data:[^;,]+;base64,|idb:)/.test(r.original) ? { original: r.original } : {};
  return { src: r.src, width: pt(r.width), height: pt(r.height), ...original };
}

// Both exports thread a level's marker through as one char; a picture bullet rides as a
// plane-15 private-use char that the final pass swaps for the picture (`pictureBulletOf`).
const byKey = new Map<string, string>();
const byChar = new Map<string, PictureBullet>();
const PUA_BASE = 0xf0000;

export function pictureBulletChar(pic: PictureBullet): string {
  const key = `${pic.width}|${pic.height}|${pic.src}|${pic.original ?? ''}`;
  let ch = byKey.get(key);
  if (!ch) {
    ch = String.fromCodePoint(PUA_BASE + byKey.size);
    byKey.set(key, ch);
    byChar.set(ch, pic);
  }
  return ch;
}

export function pictureBulletOf(ch: string): PictureBullet | null {
  return byChar.get(ch) ?? null;
}

// The marker char an export writes for a bullet list node: its picture's stand-in, else null.
export function pictureBulletCharOf(attrs: Record<string, unknown> | null | undefined): string | null {
  const pic = pictureBulletAttr(attrs?.bulletImage);
  return pic ? pictureBulletChar(pic) : null;
}

// The decoded bytes of a data URL, with the file extension its MIME type maps to.
export function pictureBulletBytes(src: string): { bytes: Uint8Array; mime: string; ext: string } | null {
  const m = /^data:(image\/[a-z0-9.+-]+)((?:;[^;,]*)*),([\s\S]*)$/i.exec(src);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  let bytes: Uint8Array;
  try {
    bytes = /;base64$/i.test(m[2]) ? Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]));
  } catch {
    return null;
  }
  const sub = mime.slice(6);
  const ext = sub === 'jpeg' ? 'jpg' : sub === 'svg+xml' ? 'svg' : sub.replace(/^x-/, '');
  return bytes.length ? { bytes, mime, ext } : null;
}

// The picture file `format` writes for a bullet: its kept metafile where that format reads
// it, else what it shows; DOCX reads no SVG bullet (the export rasterizes one beforehand).
export function pictureBulletFile(pic: PictureBullet, format: 'docx' | 'odt'): { bytes: Uint8Array; mime: string; ext: string } | null {
  const kept = keptPictureFor(pic, format);
  if (kept) return kept;
  const data = pictureBulletBytes(pic.src);
  return data && !(format === 'docx' && data.ext === 'svg') ? data : null;
}

// Size in pt to write for a picture bullet: its own, a missing side the other one, else
// the fallback square — as the editor draws it (bulletList.ts).
export function pictureBulletSize(pic: PictureBullet): { w: number; h: number } {
  const w = pic.width || pic.height || PICTURE_BULLET_FALLBACK_PT;
  const h = pic.height || pic.width || PICTURE_BULLET_FALLBACK_PT;
  return { w, h };
}
