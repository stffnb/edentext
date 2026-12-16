// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// Where a page's text sits between its top and bottom margin: Word's Page Setup ▸ Layout ▸
// Vertical alignment (`w:vAlign` in the section's `w:sectPr`), per section. `both` spreads
// the blocks so the first starts at the top and the last ends at the bottom. Section 1's
// value lives here (`edentext-page-valign`, absent at `top`), later sections' in `HfSet.vAlign`.
export const PAGE_VALIGNS = ['top', 'center', 'bottom', 'both'] as const;
export type PageVAlign = (typeof PAGE_VALIGNS)[number];

const KEY = docKey('edentext-page-valign');

export function normalizeVAlign(raw: unknown): PageVAlign {
  return PAGE_VALIGNS.includes(raw as PageVAlign) ? raw as PageVAlign : 'top';
}

export function loadPageVAlign(): PageVAlign {
  return normalizeVAlign(docStore.getItem(KEY));
}

export function savePageVAlign(v: PageVAlign): void {
  if (v === 'top') docStore.removeItem(KEY);
  else docStore.setItem(KEY, v);
}
