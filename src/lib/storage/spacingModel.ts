// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// How the space between two blocks is measured. LibreOffice adds the upper block's
// space-below to the lower one's space-above ('add', its native ODF behaviour) but takes
// only the larger of the two for a Word document ('max') — probed, and per document.
// A DOCX adds them with Word's w:doNotUseHTMLParagraphAutoSpacing.
export type SpacingModel = 'add' | 'max';

/** Whether the page follows Word's other rules (tabs past the margin, cell text, hidden items):
 *  a DOCX or RTF does whichever model it has; one saved as ODT keeps its side rules outside. */
export const wordLayout = (model: SpacingModel, rulesOutside: boolean): boolean => model === 'max' || rulesOutside;
/** The same of a `.paper`. */
export const WORD_LAYOUT = ':is([data-spacing-model="max"], [data-rules-outside])';

const KEY = docKey('edentext-spacing-model');

export function loadSpacingModel(): SpacingModel {
  return docStore.getItem(KEY) === 'max' ? 'max' : 'add';
}

export function saveSpacingModel(m: SpacingModel): void {
  docStore.setItem(KEY, m);
}

// LibreOffice's "add spacing between paragraphs and tables at the beginning of pages"
// (ODF settings.xml AddParaTableSpacingAtStart, Word's w:suppressSpBfAfterPgBrk read the
// other way round). Off, the block that opens a page loses its space above however the
// page broke — probed: the same document renders its heading at 25.4mm with the option
// on and at 20.0mm with it off. On is the default both products write.
// 'sections' is Word 2013's layout (DOCX compatibilityMode 15, ODF TabOverSpacing without
// TabOverMargin): of the breaks a document asks for, only a section start keeps the space.
// A new document has it, since the DOCX saved from it is in that layout.
export type SpacingAtPageStart = boolean | 'sections';

const AT_START_KEY = docKey('edentext-spacing-at-page-start');
const TEXT_KEY = docKey('edentext-doc');
export const NEW_SPACING_AT_PAGE_START: SpacingAtPageStart = 'sections';

export function loadSpacingAtPageStart(): SpacingAtPageStart {
  const kept = docStore.getItem(AT_START_KEY);
  // A document stored without the key is an earlier version's, which left it out for `true`.
  if (kept == null) return docStore.getItem(TEXT_KEY) == null ? NEW_SPACING_AT_PAGE_START : true;
  return kept === 'sections' ? kept : kept !== 'false';
}

export function saveSpacingAtPageStart(on: SpacingAtPageStart): void {
  docStore.setItem(AT_START_KEY, String(on));
}
