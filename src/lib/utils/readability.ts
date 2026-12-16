// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PmNode } from 'prosemirror-model';

// Readability statistics for the statistics panels: sentences, words per sentence,
// syllables per word and a reading-ease score where the language has a formula
// (Flesch for English, Amstad's adaptation for German). Syllables are counted as vowel
// groups, the usual estimate; it is close for both languages, not exact.

export type ReadabilityFormula = 'flesch' | 'amstad';

export interface Readability {
  sentences: number;
  words: number;
  wordsPerSentence: number;
  /** Null where the script has no vowel letters to count (CJK, Arabic and the like). */
  syllablesPerWord: number | null;
  score: number | null;
  formula: ReadabilityFormula | null;
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
// A sentence ends at a run of terminal marks before a space or the paragraph's end.
const SENTENCE_END = /[.!?…。！？]+["'”’»)\]]*(?=\s|$)/gu;
const SENTENCE_END_AT_END = /[.!?…。！？]+["'”’»)\]]*$/u;
const LATIN = /\p{Script=Latin}|\p{Script=Greek}|\p{Script=Cyrillic}/u;
const VOWEL_GROUPS = /[aeiouyäöüàâæçéèêëîïôœùûÿáíóúýąęåøаеёиоуыэюяіїєαεηιουωάέήίόύώ]+/giu;

/** Syllables of one word, counted as vowel groups; English drops a silent final e. */
export function syllables(word: string, lang: string): number {
  const w = word.toLowerCase().replace(/['’-]/g, '');
  let n = w.match(VOWEL_GROUPS)?.length ?? 0;
  if (/^en/i.test(lang) && n > 1 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) n--;
  return Math.max(1, n);
}

/** The formula a document language has, if any. */
export function readabilityFormula(lang: string): ReadabilityFormula | null {
  return /^en\b/i.test(lang) ? 'flesch' : /^de\b/i.test(lang) ? 'amstad' : null;
}

/** Statistics over paragraphs of plain text; each non-empty paragraph ends a sentence. */
export function readabilityOf(paragraphs: string[], lang: string): Readability {
  let sentences = 0, words = 0, syl = 0, latinWords = 0;
  for (const p of paragraphs) {
    const found = p.match(WORD);
    if (!found) continue;
    words += found.length;
    for (const w of found) {
      if (!LATIN.test(w)) continue;
      latinWords++;
      syl += syllables(w, lang);
    }
    const ends = p.trim().match(SENTENCE_END)?.length ?? 0;
    // A heading or list item without a full stop is still one sentence.
    sentences += Math.max(1, ends + (SENTENCE_END_AT_END.test(p.trim()) ? 0 : 1));
  }
  const wordsPerSentence = sentences ? words / sentences : 0;
  // Syllables only count where most words are in an alphabet with vowels.
  const syllablesPerWord = latinWords && latinWords >= words / 2 ? syl / latinWords : null;
  const formula = syllablesPerWord == null || !words ? null : readabilityFormula(lang);
  let score: number | null = null;
  if (formula === 'flesch') score = 206.835 - 1.015 * wordsPerSentence - 84.6 * syllablesPerWord!;
  else if (formula === 'amstad') score = 180 - wordsPerSentence - 58.5 * syllablesPerWord!;
  if (score != null) score = Math.max(0, Math.min(100, score));
  return { sentences: words ? sentences : 0, words, wordsPerSentence, syllablesPerWord, score, formula };
}

/** The text blocks of a document, each a paragraph of plain text. */
export function textBlocks(doc: PmNode): string[] {
  const out: string[] = [];
  doc.descendants((node) => {
    if (!node.isTextblock) return true;
    out.push(node.textBetween(0, node.content.size, ' ', (leaf) => (leaf.type.name === 'hardBreak' ? ' ' : '')));
    return false;
  });
  return out;
}

const cache = new WeakMap<PmNode, Map<string, Readability>>();
/** A document's readability, kept per document and language. */
export function documentReadability(doc: PmNode, lang: string): Readability {
  let byLang = cache.get(doc);
  if (!byLang) cache.set(doc, (byLang = new Map()));
  let r = byLang.get(lang);
  if (!r) byLang.set(lang, (r = readabilityOf(textBlocks(doc), lang)));
  return r;
}
