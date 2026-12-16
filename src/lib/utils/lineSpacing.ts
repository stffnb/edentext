// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A paragraph's `lineHeight` comes in three kinds: a factor of the font's natural line
// ('1.5'), an exact height ('14pt': Word's "exactly", an ODF fo:line-height length) and a
// least height ('min:14pt': Word's "at least", ODF's style:line-height-at-least).
export const atLeastPt = (v: unknown): number | null => {
  const m = /^min:(\d+(?:\.\d+)?)pt$/.exec(String(v ?? ''));
  return m ? parseFloat(m[1]) : null;
};

export const atLeastValue = (pt: number): string => `min:${Math.round(pt * 100) / 100}pt`;

export const exactPt = (v: unknown): number | null => {
  const m = /^(\d+(?:\.\d+)?)pt$/.exec(String(v ?? ''));
  return m ? parseFloat(m[1]) : null;
};
