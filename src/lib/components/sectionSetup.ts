import type { EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/core';
import { findColumns, DEFAULT_COLUMN_GAP_CM } from '../editor/extensions/columns';
import { EMPTY_HF_SET, type HfSet, type PageSide } from '../storage/headerFooter';
import type { PageMargins } from '../storage/pageMargins';

// Page setup both chromes edit: the section the cursor is in, its own page setup, the
// margin presets and the columns around the cursor.

/** The section the cursor is in: every top-level block carrying `sectionBreak` opens the
 *  next one. 0 is the document's own first section, which has no HfSet of its own. */
export function sectionAt(state: EditorState): number {
  const at = state.selection.from;
  let n = 0;
  state.doc.forEach((node, pos) => {
    if (pos < at && node.attrs?.sectionBreak === true) n++;
  });
  return n;
}

/** A section's own setting, or null where it takes the document's. */
export function sectionValue<K extends keyof HfSet>(sections: HfSet[], section: number, key: K): HfSet[K] | null {
  return section > 0 ? sections[section - 1]?.[key] ?? null : null;
}

// A section without a set of its own shows the last one there is (the layers and the
// pass clamp to it), so the set made for it is a copy of that page setup, its zones linked.
function linkedAfter(prev: HfSet | undefined): HfSet {
  return { ...EMPTY_HF_SET, ...prev, pageNumberStart: null, startsOn: null, headerLinked: true, footerLinked: true };
}

/** The sets with one for every section up to `section`, each new one as described above. */
export function withSection(sections: HfSet[], section: number): HfSet[] {
  if (sections.length >= section) return sections;
  const out = sections.slice();
  while (out.length < section) out.push(linkedAfter(out[out.length - 1]));
  return out;
}

/** Sets a section's own page setup; its zones and every other section's stay as shown. */
export function withSectionProps(sections: HfSet[], section: number, props: Partial<HfSet>): HfSet[] {
  if (section < 1) return sections;
  const out = withSection(sections, section).slice();
  out[section - 1] = { ...out[section - 1], ...props };
  return out;
}

/** How a section begins: on the same page, the next one, or the next right or left one. */
export type SectionStart = 'continuous' | 'nextPage' | 'odd' | 'even';

// The blocks that can open a section (pageBreak.ts gives them the attrs), top level only.
const CARRIERS = new Set(['paragraph', 'heading', 'table', 'tableOfContents']);

/** Where section `index` opens: the top-level block carrying its marker. */
function sectionOpener(state: EditorState, index: number): { pos: number; node: PMNode } | null {
  let n = 0, found: { pos: number; node: PMNode } | null = null;
  state.doc.forEach((node, pos) => {
    if (found || node.attrs?.sectionBreak !== true) return;
    if (++n === index) found = { pos, node };
  });
  return found;
}

/** How section `index` (past the first) begins. */
export function sectionStartOf(state: EditorState, sections: HfSet[], index: number): SectionStart {
  const side = sectionValue(sections, index, 'startsOn');
  if (side) return side;
  return sectionOpener(state, index)?.node.attrs.breakBefore === 'page' ? 'nextPage' : 'continuous';
}

/** Makes section `index` begin as `start`: a page break on its first block, and the side
 *  it opens on in its set. Returns the sets, or null where the section has no opener. */
export function setSectionStart(editor: Editor, sections: HfSet[], index: number, start: SectionStart): HfSet[] | null {
  const at = sectionOpener(editor.state, index);
  if (!at) return null;
  const breakBefore = start === 'continuous' ? null : 'page';
  if (at.node.attrs.breakBefore !== breakBefore) {
    editor.view.dispatch(editor.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, breakBefore }));
  }
  const startsOn: PageSide | null = start === 'odd' || start === 'even' ? start : null;
  return startsOn || sectionValue(sections, index, 'startsOn') ? withSectionProps(sections, index, { startsOn }) : sections;
}

/** Opens a section at the cursor's top-level block. The sets of the sections after it move
 *  down one and the new one is linked to the section it was split from, as in both word
 *  processors. Returns the sets, or null where the block cannot open a section. */
/** The top-level block at the cursor that can open a new section: never the first. */
export function sectionBreakHere(state: EditorState): { pos: number; node: PMNode } | null {
  const $from = state.selection.$from;
  if ($from.depth < 1) return null;
  const pos = $from.before(1);
  const node = state.doc.nodeAt(pos);
  return node && pos > 0 && CARRIERS.has(node.type.name) && node.attrs.sectionBreak !== true ? { pos, node } : null;
}

export function insertSectionBreak(editor: Editor, sections: HfSet[], start: SectionStart): HfSet[] | null {
  const { state } = editor;
  const here = sectionBreakHere(state);
  if (!here) return null;
  const { pos, node } = here;
  const index = sectionAt(state) + 1;
  editor.view.dispatch(state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs, sectionBreak: true, breakBefore: start === 'continuous' ? null : 'page',
  }));
  let out = sections;
  if (out.length >= index) {
    out = out.slice();
    out.splice(index - 1, 0, linkedAfter(out[index - 2]));
  }
  return start === 'odd' || start === 'even' ? withSectionProps(out, index, { startsOn: start }) : out;
}

// Named after the value they set, so no preset hides what it does.
export const MARGIN_PRESETS: { key: 'normal' | 'narrow' | 'wide'; m: PageMargins }[] = [
  { key: 'normal', m: { top: 2, bottom: 2, left: 2, right: 2 } },
  { key: 'narrow', m: { top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 } },
  { key: 'wide', m: { top: 2.54, bottom: 2.54, left: 5.08, right: 5.08 } },
];

/** Count and gap of the columns section around the cursor; count 1 outside one. */
export function columnState(state: EditorState | null): { count: number; gapCm: number; inColumns: boolean } {
  const found = state && findColumns(state);
  return found
    ? { count: found.node.attrs.count as number, gapCm: found.node.attrs.gapCm as number, inColumns: true }
    : { count: 1, gapCm: DEFAULT_COLUMN_GAP_CM, inColumns: false };
}

/** The section starts both chromes offer, in the order of their Breaks menus. */
export const SECTION_STARTS: SectionStart[] = ['nextPage', 'continuous', 'odd', 'even'];
type StartLabels = { startsContinuous: string; startsOnAny: string; startsOnOdd: string; startsOnEven: string };
export const sectionStartLabel = (r: StartLabels, s: SectionStart): string =>
  ({ continuous: r.startsContinuous, nextPage: r.startsOnAny, odd: r.startsOnOdd, even: r.startsOnEven })[s];
