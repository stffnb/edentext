import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/core';
import { findColumns, DEFAULT_COLUMN_GAP_CM } from '../editor/extensions/columns';
import { EMPTY_HF_SET, HF_ZONE_KEYS, type HfDistances, type HfDoc, type HfSet, type HfZoneKey, type PageSide } from '../storage/headerFooter';
import type { PageFormat } from '../storage/pageFormat';
import type { Orientation } from '../storage/pageOrientation';
import type { PageMargins } from '../storage/pageMargins';

// Page setup both chromes edit: the section the cursor is in, its own page setup, the
// margin presets and the columns around the cursor.

// A top-level block opens a section by carrying `sectionBreak`; an imported columns block
// does through its first block, as the export and the pass count it.
const opensSection = (node: PMNode): boolean =>
  node.attrs?.sectionBreak === true || (node.type.name === 'columns' && node.firstChild?.attrs?.sectionBreak === true);

/** The section the cursor is in: every top-level block opening one starts the next.
 *  0 is the document's own first section, which has no HfSet of its own. */
export function sectionAt(state: EditorState): number {
  const at = state.selection.from;
  let n = 0;
  state.doc.forEach((node, pos) => {
    if (pos < at && opensSection(node)) n++;
  });
  return n;
}

/** The sections (1 = the first one past the document's own) whose opener an edit took
 *  away: joined into the block before it or deleted. Not a document replaced whole, and
 *  not an opener that only moved into a list, where its marker stays. */
export function removedSections(tr: Transaction): number[] {
  if (!tr.docChanged) return [];
  const before = tr.before;
  const whole = tr.steps.some((st) => {
    const r = st as unknown as { from?: number; to?: number };
    return r.from === 0 && r.to === before.content.size;
  });
  if (whole) return [];
  const marked = (doc: PMNode) => { let n = 0; doc.descendants((node) => { if (node.attrs?.sectionBreak === true) n++; }); return n; };
  const gone: number[] = [];
  let i = 0;
  before.forEach((node, pos) => {
    if (!opensSection(node)) return;
    i++;
    const $at = tr.doc.resolve(tr.mapping.map(pos, 1));
    if ($at.depth > 0 || !$at.nodeAfter || !opensSection($at.nodeAfter)) gone.push(i);
  });
  return gone.length && marked(before) - marked(tr.doc) === gone.length ? gone : [];
}

/** The first section's page setup, which the app holds outside the sets. */
export type FirstSection = DocSetup & { format: PageFormat; orientation: Orientation; zones: Record<HfZoneKey, HfDoc> };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Section `k`'s break is gone: the text before it joins that section and takes its page
 *  setup, as Word does when a section break is deleted. The merged section still begins
 *  where the one before began, and shows the zones section `k` showed. */
export function mergeSection(sections: HfSet[], first: FirstSection, k: number): { sections: HfSet[]; first: FirstSection } {
  const s = sections[k - 1];
  if (k < 1 || !s) return { sections, first };
  if (k > 1) {
    const prev = sections[k - 2];
    const merged: HfSet = {
      ...s, startsOn: prev.startsOn ?? null,
      headerLinked: !!s.headerLinked && !!prev.headerLinked, footerLinked: !!s.footerLinked && !!prev.footerLinked,
    };
    return { sections: [...sections.slice(0, k - 2), merged, ...sections.slice(k)], first };
  }
  const zones = Object.fromEntries(HF_ZONE_KEYS.map((z) =>
    [z, (z.startsWith('header') ? s.headerLinked : s.footerLinked) ? first.zones[z] : s[z]])) as Record<HfZoneKey, HfDoc>;
  const next: FirstSection = {
    margins: s.margins ?? first.margins, distances: s.distances ?? first.distances,
    differentFirstPage: s.differentFirstPage, differentOddEven: s.differentOddEven,
    format: s.format ?? first.format, orientation: s.orientation ?? first.orientation, zones,
  };
  // A later section that took the document's value keeps it as its own.
  const keys = (['margins', 'distances', 'format', 'orientation'] as const).filter((key) => !same(next[key], first[key]));
  const rest = sections.slice(1).map((r) => {
    const pin = Object.fromEntries(keys.filter((key) => r[key] == null).map((key) => [key, first[key]]));
    return keys.length ? { ...r, ...pin } : r;
  });
  return { sections: rest, first: next };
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

/** Whether a page setup change goes to the cursor's section or to every section. */
export type SetupScope = 'document' | 'section';

/** How many sections the body has: one more than its blocks carrying `sectionBreak`. */
export function sectionCount(doc: PMNode): number {
  let n = 1;
  doc.forEach((node) => { if (opensSection(node)) n++; });
  return n;
}

/** The set whose page setup section `section` (past the first) shows: its own, else the
 *  last one there is, as the layers and the pass clamp. */
export function shownSet(sections: HfSet[], section: number): HfSet | null {
  return section > 0 && sections.length ? sections[Math.min(section, sections.length) - 1] : null;
}

/** The page setup the first section holds outside the sets, as far as a scope can split it. */
export type DocSetup = { margins: PageMargins; distances: HfDistances; differentFirstPage: boolean; differentOddEven: boolean };
export type SetupPatch = { margins?: Partial<PageMargins>; distances?: Partial<HfDistances>; differentFirstPage?: boolean; differentOddEven?: boolean };

/** What section `section` shows of the scoped page setup. */
export function setupOf(sections: HfSet[], section: number, doc: DocSetup): DocSetup {
  const s = shownSet(sections, section);
  if (!s) return doc;
  return {
    margins: s.margins ?? doc.margins, distances: s.distances ?? doc.distances,
    differentFirstPage: s.differentFirstPage, differentOddEven: s.differentOddEven,
  };
}

// A set for each of `count` sections, so a change to one never reaches a section that
// only showed its set; the first made takes the document's flags, as its pages did.
function everySection(sections: HfSet[], count: number, doc: DocSetup): HfSet[] {
  if (sections.length >= count - 1) return sections;
  const out = sections.slice();
  if (!out.length) out.push({ ...linkedAfter(undefined), differentFirstPage: doc.differentFirstPage, differentOddEven: doc.differentOddEven });
  return withSection(out, count - 1);
}

const patchSet = (s: HfSet, doc: DocSetup, p: SetupPatch, own: boolean): HfSet => {
  const out = { ...s };
  if (p.margins) {
    if (own || s.margins) out.margins = { ...(s.margins ?? doc.margins), ...p.margins };
    if (s.marginsFirst) out.marginsFirst = { ...s.marginsFirst, ...p.margins };
  }
  if (p.distances) {
    if (own || s.distances) out.distances = { ...(s.distances ?? doc.distances), ...p.distances };
    if (s.distancesFirst) out.distancesFirst = { ...s.distancesFirst, ...p.distances };
  }
  if (p.differentFirstPage != null) out.differentFirstPage = p.differentFirstPage;
  if (p.differentOddEven != null) out.differentOddEven = p.differentOddEven;
  return out;
};

/** Applies a page setup change to section `section` of `count`, or to all of them. A
 *  section left out keeps what its pages show: where it took the document's value and the
 *  first section changes, it gets that value as its own. */
export function applySetup(sections: HfSet[], doc: DocSetup, section: number, count: number, scope: SetupScope, patch: SetupPatch): { sections: HfSet[]; doc: DocSetup } {
  const nextDoc: DocSetup = {
    margins: patch.margins ? { ...doc.margins, ...patch.margins } : doc.margins,
    distances: patch.distances ? { ...doc.distances, ...patch.distances } : doc.distances,
    differentFirstPage: patch.differentFirstPage ?? doc.differentFirstPage,
    differentOddEven: patch.differentOddEven ?? doc.differentOddEven,
  };
  if (scope === 'document' || count < 2) {
    return { sections: sections.map((s) => patchSet(s, doc, patch, false)), doc: nextDoc };
  }
  const all = everySection(sections, count, doc).slice();
  if (section > 0) {
    const i = Math.min(section, all.length) - 1;
    all[i] = patchSet(all[i], doc, patch, true);
    return { sections: all, doc };
  }
  const keep: SetupPatch = { ...(patch.margins ? { margins: {} } : {}), ...(patch.distances ? { distances: {} } : {}) };
  return { sections: all.map((s) => patchSet(s, doc, keep, true)), doc: nextDoc };
}

/** How a section begins: on the same page, the next one, or the next right or left one. */
export type SectionStart = 'continuous' | 'nextPage' | 'odd' | 'even';

// The blocks that can open a section (pageBreak.ts gives them the attrs), top level only.
const CARRIERS = new Set(['paragraph', 'heading', 'table', 'tableOfContents']);

/** Where section `index` opens: the top-level block carrying its marker. */
function sectionOpener(state: EditorState, index: number): { pos: number; node: PMNode } | null {
  let n = 0, found: { pos: number; node: PMNode } | null = null;
  state.doc.forEach((node, pos) => {
    if (found || !opensSection(node)) return;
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
