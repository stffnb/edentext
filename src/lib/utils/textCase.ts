// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Case rules shared by Change Case (editor/changeCase.ts) and the DOCX export (export/bakeCase.ts).
export type CaseChange = 'sentence' | 'lower' | 'upper' | 'capitalize' | 'toggle';
export const CASE_CHANGES: CaseChange[] = ['sentence', 'lower', 'upper', 'capitalize', 'toggle'];

const LETTER = /[\p{L}\p{M}]/u;
const WORDISH = /[\p{L}\p{M}\p{N}]/u;
const APOSTROPHE = /['’]/;
export const IN_WORD = /['’\p{L}\p{M}\p{N}]/u;
const SENTENCE_END = /[.!?…。！？]/u;
// What may stand between a sentence's end and its first letter.
const OPENING = /[\s"'“”‘’„«»‹›()[\]{}¡¿\-–—]/u;

// An apostrophe between letters keeps a word whole ("don't" stays one word).
function wordStart(text: string, i: number): boolean {
  const j = i - 1;
  if (j < 0) return true;
  if (APOSTROPHE.test(text[j])) return !(j > 0 && WORDISH.test(text[j - 1]));
  return !WORDISH.test(text[j]);
}

function sentenceStart(text: string, i: number): boolean {
  let j = i - 1;
  while (j >= 0 && OPENING.test(text[j])) j--;
  return j < 0 || SENTENCE_END.test(text[j]);
}

function casers(lang?: string) {
  const up = (s: string) => { try { return s.toLocaleUpperCase(lang); } catch { return s.toUpperCase(); } };
  const low = (s: string) => { try { return s.toLocaleLowerCase(lang); } catch { return s.toLowerCase(); } };
  return { up, low };
}

/** `text.slice(from, to)` in the new case, the text around it read for word and sentence starts. */
export function changeCase(text: string, from: number, to: number, mode: CaseChange, lang?: string): string {
  const { up, low } = casers(lang);
  const part = text.slice(from, to);
  if (mode === 'upper') return up(part);
  if (mode === 'lower') return low(part);
  let out = '';
  for (let i = from; i < to; i++) {
    const c = text[i];
    if (mode === 'toggle') out += c === up(c) ? low(c) : up(c);
    else if (!LETTER.test(c)) out += c;
    else if (mode === 'capitalize') out += wordStart(text, i) ? up(c) : low(c);
    else out += sentenceStart(text, i) ? up(c) : low(c);
  }
  return out;
}

/** A replacement in the capitals of the text it stands for: all of them, or the first letter's.
 *  One with a capital inside a word ("iPhone") has a spelling of its own and keeps it. */
export function caseLike(found: string, by: string, lang?: string): string {
  const { up, low } = casers(lang);
  if (/\p{Ll}\p{Lu}/u.test(by)) return by;
  // ß has no capital in everyday use: STRAßE is all capitals.
  if (/\p{L}.*\p{L}/su.test(found) && /\p{Lu}/u.test(found) && !/\p{Ll}/u.test(found.replace(/ß/g, ''))) return up(by);
  const first = (s: string) => /[\p{L}\p{N}]/u.exec(s);
  const a = first(found)?.[0], b = first(by);
  return a && b && a !== low(a) ? by.slice(0, b.index) + up(b[0]) + by.slice(b.index + b[0].length) : by;
}

/** What the `caps` look shows of `text.slice(from, to)`: CSS `capitalize` raises each word's
 *  first letter and leaves the others; `lowercase` lowers them all. */
export function shownCase(text: string, from: number, to: number, caps: 'lowercase' | 'capitalize', lang?: string): string {
  const { up, low } = casers(lang);
  if (caps === 'lowercase') return low(text.slice(from, to));
  let out = '';
  for (let i = from; i < to; i++) out += LETTER.test(text[i]) && wordStart(text, i) ? up(text[i]) : text[i];
  return out;
}

/** Shift+F3's next step: UPPERCASE from mixed text, then lowercase, then Capitalize Each Word
 *  (sentence case for a selection ending a sentence), then UPPERCASE again. */
export function nextCase(part: string, lang?: string): CaseChange {
  const { up, low } = casers(lang);
  const u = up(part), l = low(part);
  if (u === l) return 'upper';
  if (part === u) return 'lower';
  if (part === l) return SENTENCE_END.test(part.trim().slice(-1)) ? 'sentence' : 'capitalize';
  return 'upper';
}
