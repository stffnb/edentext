// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// Where a paragraph's side rules stand. DOCX and RTF keep the text at its indent and draw
// the rule outside, by its space; ODF puts the rule at the indent and pushes the text in.
// An ODT says it in settings.xml (InvertBorderSpacing); a document with the rules inside gets
// its indents moved in the other formats' files (styles/ruledIndents.ts).

const KEY = docKey('edentext-rules-outside');

export function loadRulesOutside(): boolean {
  return docStore.getItem(KEY) === 'true';
}

export function saveRulesOutside(on: boolean): void {
  if (on) docStore.setItem(KEY, 'true');
  else docStore.removeItem(KEY);
}
