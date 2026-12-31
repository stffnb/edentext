// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { DEFAULT_HF_DISTANCES } from '../storage/headerFooter';
import { DEFAULT_MARGINS } from '../storage/pageMargins';
import type { PageMargins } from '../storage/pageMargins';
import type { DocSetup, SetupPatch, SetupScope } from './sectionSetup';

// The scope both chromes' page setup controls share: the section they speak of (the
// cursor's, or the edited header's or footer's), what its pages show, and whether a change
// goes to it alone. `App.svelte` keeps it current and applies the changes.
export const pageSetup = $state<{
  scope: SetupScope; section: number; count: number; shown: DocSetup;
  // Whether that section still is there: while a menu or field is open it stays the one it
  // was opened on. Gone, a write is dropped and a line says so.
  // `caret`: the same for the part the caret was in, whose columns are changed.
  there: (caret?: boolean) => boolean;
  // `span`: these sections alone, whatever the scope (a ruler drag).
  apply: (patch: SetupPatch, span?: [number, number]) => void;
  // The first section's first page's own margins alone.
  firstMargins: (margins: PageMargins) => void;
  // What changed from the document's margins, in every section and first page (mirroring).
  spreadMargins: (next: PageMargins) => void;
}>({
  scope: 'document', section: 0, count: 1,
  shown: { margins: DEFAULT_MARGINS, distances: DEFAULT_HF_DISTANCES, differentFirstPage: false, differentOddEven: false },
  there: () => true,
  apply: () => {},
  firstMargins: () => {},
  spreadMargins: () => {},
});
