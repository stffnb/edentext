// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Unpacks a TIFF and packs it as PNG off the main thread: `pixels` is what it took of the
// document's budget, `png` null where it is refused or damaged.
import { unpackTiff } from './tiff';

self.onmessage = async (e: MessageEvent<{ bytes: Uint8Array; maxPixels: number }>) => {
  let pixels = 0, png: Blob | null = null;
  try {
    const got = unpackTiff(e.data.bytes, e.data.maxPixels);
    if (got) pixels = got.width * got.height;
    if (got?.rgba) {
      const canvas = new OffscreenCanvas(got.width, got.height);
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(got.rgba), got.width, got.height), 0, 0);
      png = await canvas.convertToBlob({ type: 'image/png' });
    }
  } catch { png = null; }
  self.postMessage({ pixels, png });
};
