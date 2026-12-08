// Picture bullets: a bullet list's `bulletImage` attr, `{ src, width, height }` with a
// data-URL src and the size in pt (0 = none given: the editor draws it at the font size,
// the exports at FALLBACK_PT). ODF writes text:list-level-style-image, DOCX w:numPicBullet.

export type PictureBullet = { src: string; width: number; height: number };

// Neither format has a size-less picture bullet; 12pt is the body's default font size.
export const PICTURE_BULLET_FALLBACK_PT = 12;

export function pictureBulletAttr(raw: unknown): PictureBullet | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.src !== 'string' || !/^data:image\/[a-z0-9.+-]+[;,]/i.test(r.src)) return null;
  const pt = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v * 10) / 10 : 0);
  return { src: r.src, width: pt(r.width), height: pt(r.height) };
}

// Both exports thread a level's marker through as one char; a picture bullet rides as a
// plane-15 private-use char that the final pass swaps for the picture (`pictureBulletOf`).
const byKey = new Map<string, string>();
const byChar = new Map<string, PictureBullet>();
const PUA_BASE = 0xf0000;

export function pictureBulletChar(pic: PictureBullet): string {
  const key = `${pic.width}|${pic.height}|${pic.src}`;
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
  const m = /^data:(image\/[a-z0-9.+-]+)(;base64)?,([\s\S]*)$/i.exec(src);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  let bytes: Uint8Array;
  try {
    bytes = m[2] ? Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]));
  } catch {
    return null;
  }
  const sub = mime.slice(6);
  const ext = sub === 'jpeg' ? 'jpg' : sub === 'svg+xml' ? 'svg' : sub.replace(/^x-/, '');
  return bytes.length ? { bytes, mime, ext } : null;
}

// Size in pt to write for a picture bullet: its own, a missing side the other one, else
// the fallback square — as the editor draws it (bulletList.ts).
export function pictureBulletSize(pic: PictureBullet): { w: number; h: number } {
  const w = pic.width || pic.height || PICTURE_BULLET_FALLBACK_PT;
  const h = pic.height || pic.width || PICTURE_BULLET_FALLBACK_PT;
  return { w, h };
}
