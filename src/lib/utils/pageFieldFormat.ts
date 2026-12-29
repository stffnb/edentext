// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { formatOrdinal, type OrderedTypeDef } from './orderedListTypes';

// The number format of one page field, where it does not count as its section does: Word's
// `\*` switch, ODF's style:num-format on the field. '-1-' is Word's ArabicDash alone.
const SWITCHES: Record<string, string> = {
  '1': 'Arabic', i: 'roman', I: 'ROMAN', a: 'alphabetic', A: 'ALPHABETIC', aa: 'alphabetic', AA: 'ALPHABETIC', '-1-': 'ArabicDash',
};

/** A format as an attribute or a file gives it; null for none or one no field has. */
export const asPageFieldFormat = (v: unknown): string | null => (typeof v === 'string' && Object.hasOwn(SWITCHES, v) ? v : null);

/** The format a field instruction asks for; the first letter alone tells the case. */
export function pageFieldFormatOf(instr: string): string | null {
  for (const [, word] of instr.matchAll(/\\\*\s*([a-z]+)/gi)) {
    const kind = word.toLowerCase(), upper = word[0] !== kind[0];
    if (kind === 'roman') return upper ? 'I' : 'i';
    if (kind === 'alphabetic') return upper ? 'AA' : 'aa'; // z, aa, bb
    if (kind === 'arabic') return '1';
    if (kind === 'arabicdash') return '-1-';
  }
  return null;
}

/** The field instruction of a `pageNumber`/`pageCount` node. */
export function pageFieldInstr(type: string, format: unknown): string {
  const own = asPageFieldFormat(format);
  return (type === 'pageCount' ? 'NUMPAGES' : 'PAGE') + (own ? ` \\* ${SWITCHES[own]}` : '');
}

/** `n` in a field's own format. */
export const pageFieldNumber = (n: number, format: string): string =>
  (format === '-1-' ? `- ${n} -` : formatOrdinal(n, format as OrderedTypeDef['numFormat']));
