// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { fontFileHas } from './fontFeatureSupport';

// Fonts embedded in an opened .odt/.docx, registered via the browser FontFace API so
// text renders in its original face even when the font isn't installed locally.
export interface EmbeddedFont {
  family: string;
  weight: 'normal' | 'bold';
  style: 'normal' | 'italic';
  data: Uint8Array;
}

// A face's content sum, once per font's bytes: the unsaved-changes sum compares fonts by it,
// since stringified a whole face runs to megabytes (a family of four 600 kB faces 130 ms).
const sums = new WeakMap<Uint8Array, string>();
export function fontSum(f: EmbeddedFont): string {
  let sum = sums.get(f.data);
  if (sum === undefined) {
    let h = 0x811c9dc5;
    for (let i = 0; i < f.data.length; i++) { h ^= f.data[i]; h = Math.imul(h, 0x01000193); }
    sum = `${(h >>> 0).toString(36)}${f.data.length.toString(36)}`;
    sums.set(f.data, sum);
  }
  return sum;
}

// De-obfuscate a Word `.odttf`: the first 32 bytes are XORed with the 16-byte fontKey
// GUID in reverse. In-place; returns the same array. No/short key ⇒ left untouched.
export function deobfuscateOdttf(data: Uint8Array, fontKey: string): Uint8Array {
  const hex = fontKey.replace(/[^0-9a-fA-F]/g, '');
  if (hex.length < 32) return data;
  const key = new Uint8Array(16);
  for (let i = 0; i < 16; i++) key[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  key.reverse();
  const n = Math.min(32, data.length);
  for (let i = 0; i < n; i++) data[i] ^= key[i % 16];
  return data;
}

// The faces this module added to document.fonts, tracked so a new document's set can
// replace the previous one (only the current document's fonts stay registered).
let registered: FontFace[] = [];
let current: EmbeddedFont[] = [];

// The open document's fonts, for the exporters to embed again. Kept even for a face the
// browser refused: a word processor may still read it.
export function embeddedFonts(): EmbeddedFont[] {
  return current;
}

/** Whether the open document embeds the family without a glyph for the character: another font
 *  draws it then, and the embedded one's height is not in its line. */
export function embeddedFontLacks(family: string, char: string): boolean {
  const faces = current.filter((f) => f.family.toLowerCase() === family.toLowerCase());
  return faces.length > 0 && faces.every((f) => fontFileHas(f.data, char) === false);
}

export function clearEmbeddedFonts(): void {
  if (typeof document !== 'undefined' && document.fonts) {
    for (const face of registered) {
      try { document.fonts.delete(face); } catch { /* already gone */ }
    }
  }
  registered = [];
  current = [];
}

// Register each font under its CSS family; an unreadable/blocked one is skipped so the
// rest still load. No-op without FontFace (jsdom/tests).
export async function registerEmbeddedFonts(fonts: EmbeddedFont[]): Promise<void> {
  clearEmbeddedFonts();
  current = fonts;
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return;
  for (const f of fonts) {
    try {
      const face = new FontFace(f.family, f.data as BufferSource, { weight: f.weight, style: f.style });
      await face.load();
      document.fonts.add(face);
      registered.push(face);
    } catch { /* skip an unreadable/blocked font */ }
  }
  // A face added once it has loaded fires no event in any engine, so the set is told:
  // text drawn before it (a restored document's) is measured again by every listener.
  if (registered.length) document.fonts.dispatchEvent(new Event('loadingdone'));
}
