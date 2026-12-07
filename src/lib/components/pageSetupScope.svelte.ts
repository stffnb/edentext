import { DEFAULT_HF_DISTANCES } from '../storage/headerFooter';
import { DEFAULT_MARGINS } from '../storage/pageMargins';
import type { DocSetup, SetupPatch, SetupScope } from './sectionSetup';

// The scope both chromes' page setup controls share: the section they speak of (the
// cursor's, or the edited header's or footer's), what its pages show, and whether a change
// goes to it alone. `App.svelte` keeps it current and applies the changes.
export const pageSetup = $state<{
  scope: SetupScope; section: number; count: number; shown: DocSetup; apply: (patch: SetupPatch) => void;
}>({
  scope: 'document', section: 0, count: 1,
  shown: { margins: DEFAULT_MARGINS, distances: DEFAULT_HF_DISTANCES, differentFirstPage: false, differentOddEven: false },
  apply: () => {},
});
