// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Where an amount lines up at a decimal tab stop, one rule for the screen, print and files: at
// the decimal sign its text shows, else at its paragraph's other amounts' or the language's.
import { writerSigns } from './tableFormula';

// The first amount in a text: digits, in groups or not, and a sign closed by a dash ("12,-").
const AMOUNT = /(?:\d+(?:[ \u00a0\u202f'’]\d{3}(?!\d))*)?(?:[.,]\d+)+(?:[.,](?=[-–—]))?|\d+(?:[ \u00a0\u202f'’]\d{3}(?!\d))*(?:[.,](?=[-–—]))?/;

// The decimal sign a number shows, null where it may be grouping digits ("12.480") or is a date.
function signOfNumber(number: string): string | null {
  const signs = number.replace(/[^.,]/g, ''), last = signs.slice(-1), other = last === ',' ? '.' : ',';
  if (!signs) return null;
  if (new Set(signs).size > 1) return last;
  const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(number);
  if (signs.length > 1) return grouped ? other : null;
  return grouped && !number.startsWith('0') ? null : last;
}

/** What the amounts behind a paragraph's tabs say, null for nothing: first those at a decimal
 *  stop's own place, then any other. A line break is a '\n' in `text`. */
export function signOfText(text: string, stops: { align: string }[]): string | null {
  const seen = { own: [] as string[], any: [] as string[] };
  for (const line of text.split('\n')) {
    line.split('\t').slice(1).forEach((piece, i) => {
      const sign = signOfNumber(AMOUNT.exec(piece)?.[0] ?? '');
      if (sign) seen[stops[i]?.align === 'decimal' ? 'own' : 'any'].push(sign);
    });
  }
  const signs = seen.own.length ? seen.own : seen.any;
  const commas = signs.filter((s) => s === ',').length * 2;
  return commas === signs.length ? null : commas > signs.length ? ',' : '.';
}

const signs = new Map<string, string>();

/** The decimal sign of a language, as Writer has it. */
export function signOfLanguage(lang: unknown, fallback: string): string {
  if (typeof lang !== 'string' || !lang || lang === 'zxx') return fallback;
  let sign = signs.get(lang);
  if (sign === undefined) {
    // A file may name a tag that is none.
    try { sign = writerSigns(lang).decimal; } catch { sign = ''; }
    signs.set(lang, sign);
  }
  return sign || fallback;
}

/** Where a text lines up: in front of `at`. `from` is where a whole number ending there begins. */
export type DecimalPlace = { at: number; from?: number };

/** Null for the text's end. `own` is a character the stop itself names; `sign` is asked only
 *  for an amount that does not tell. A whole number ends at the stop, its unit behind it. */
export function decimalPlace(text: string, own: string | undefined, sign: () => string): DecimalPlace | null {
  const named = own ? text.indexOf(own) : -1;
  if (named >= 0) return { at: named };
  const found = AMOUNT.exec(text);
  if (!found) {
    const first = own ? -1 : text.search(/[.,]/);
    return first < 0 ? null : { at: first };
  }
  const [number] = found, signs = number.replace(/[^.,]/g, '');
  const shown = own || !signs ? null : signOfNumber(number) ?? (signs.length === 1 ? sign() : null);
  const at = shown ? number.lastIndexOf(shown) : -1;
  return at < 0 ? { at: found.index + number.length, from: found.index } : { at: found.index + at };
}
