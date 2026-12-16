// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PmNode } from '@tiptap/pm/model';
import { documentReadability } from '../utils/readability';
import { t } from '../i18n/i18n.svelte';

export type StatRow = { label: string; value: string; hint?: string };

// The readability rows every statistics panel (status bar, Review tab, island) adds under
// the counts. The score shows only where the document language has a formula.
export function readabilityRows(doc: PmNode, language: string): StatRow[] {
  const r = documentReadability(doc, language);
  const s = t().status;
  if (!r.words) return [];
  const rows: StatRow[] = [
    { label: s.sentences, value: s.num(r.sentences) },
    { label: s.wordsPerSentence, value: s.dec(r.wordsPerSentence) },
  ];
  if (r.syllablesPerWord != null) rows.push({ label: s.syllablesPerWord, value: s.dec(r.syllablesPerWord) });
  if (r.score != null && r.formula) {
    rows.push({ label: s.readingEase(r.formula === 'flesch' ? 'Flesch' : 'Amstad'), value: s.num(Math.round(r.score)), hint: s.readingEaseHint });
  }
  return rows;
}
