// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Whether a drawn picture is a photo, for which a JPEG is a fraction of the PNG.

const PHOTO_MAX_EVEN = 0.4;

// A photo repeats its left neighbour in hardly any pixel (measured up to 0.27), a page, chart
// or screenshot in more than half, one with a photo in it too; see-through pixels need PNG.
export function isPhoto(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const px = new Uint32Array(ctx.getImageData(0, 0, w, h).data.buffer);
  let even = 0, seen = 0, all = 0xffffffff;
  for (let y = 0; y < h; y += 8) {
    for (let i = y * w + 1; i < (y + 1) * w; i++, seen++) if (px[i] === px[i - 1]) even++;
  }
  if (even >= seen * PHOTO_MAX_EVEN) return false;
  for (let i = 0; i < px.length; i++) all &= px[i];
  return all >>> 24 === 255;
}
