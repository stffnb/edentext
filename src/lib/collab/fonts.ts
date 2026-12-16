// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EmbeddedFont } from '../fonts/embeddedFonts';
import { bytesToBase64 } from '../import/imageFormats';
import { IDB_SRC, awaitImage, heldImage, imageKey } from '../storage/imageStore';

// A session's embedded fonts go as pictures do (pictures.ts): the start file leaves them out
// and the shared doc's `meta.fonts` names each by its content key, so a joiner's text shows
// at once in a fallback face and each font comes once, in the bulk lane, then is drawn in.

/** A font as `meta.fonts` holds it: its bytes as a data-URI, which the session keys. */
export type FontRecord = { family: string; weight: EmbeddedFont['weight']; style: EmbeddedFont['style']; src: string };

const HEAD = 'data:font/sfnt;base64,';

export const fontRecords = (fonts: EmbeddedFont[]): FontRecord[] =>
  fonts.map((f) => ({ family: f.family, weight: f.weight, style: f.style, src: HEAD + bytesToBase64(f.data) }));

const keyIn = (r: FontRecord) => (r.src.startsWith(IDB_SRC) ? r.src.slice(IDB_SRC.length) : imageKey(r.src));
const dataOf = (r: FontRecord) => (r.src.startsWith(IDB_SRC) ? heldImage(r.src.slice(IDB_SRC.length)) : r.src);

// The keys of the fonts this client still waits for, which a save waits for as for pictures,
// and of all the session's fonts, which a missing one is counted apart from the pictures by.
let lacking = new Set<string>();
let named = new Set<string>();
/** The session's fonts as keys (`meta.fonts`). */
export const fontKeys = (): ReadonlySet<string> => named;
/** The fonts a joiner has not got yet, as session keys (`untilHeld`). */
export const lackedFontKeys = (): string[] => [...lacking];

let stop = () => {};
/** Stops waiting for a session's fonts, as when it ends. */
export const stopAwaitingFonts = (): void => stop();

/**
 * Asks for every font `records` names and calls `take` with all of them held so far, at
 * once when some are and again as each arrives, until `stopAwaitingFonts`.
 */
export function awaitFonts(records: FontRecord[], take: (fonts: EmbeddedFont[]) => void): void {
  stop();
  const held = () => records.flatMap((r): EmbeddedFont[] => {
    const src = dataOf(r);
    if (!src?.startsWith('data:')) return [];
    const data = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    return [{ family: r.family, weight: r.weight, style: r.style, data }];
  });
  named = new Set(records.map(keyIn).filter((k): k is string => !!k));
  lacking = new Set(records.filter((r) => !dataOf(r)).map(keyIn).filter((k): k is string => !!k));
  // Asked before the pictures: the root's box is in view, so a font comes first.
  const offs = [...lacking].map((key) => awaitImage(key, () => { lacking.delete(key); take(held()); }, document.documentElement));
  if (lacking.size < records.length) take(held());
  stop = () => { for (const off of offs) off(); lacking = new Set(); named = new Set(); stop = () => {}; };
}
