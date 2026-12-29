// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Content } from '@tiptap/core';
import type { PageFormat } from '../storage/pageFormat';
import type { PageMargins } from '../storage/pageMargins';
import type { Style } from '../styles/styleSheet';

// What a built-in template sets besides the content; applyTemplate (App.svelte)
// resets everything first, so an absent field keeps the app default.
export interface TemplateData {
  content: Content;
  format?: PageFormat;
  margins?: PageMargins;
  /** Named paragraph styles the template ships, merged over the built-ins. */
  styles?: Style[];
  foldMarks?: boolean;
  /** The page runs right to left; a letter's geometry stays left to right. */
  rtl?: boolean;
}

// name/description/build read t() at call time, so a template follows the UI locale.
export interface TemplateEntry {
  id: string;
  name: () => string;
  description: () => string;
  build: () => TemplateData;
}
