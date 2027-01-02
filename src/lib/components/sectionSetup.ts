// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { TextSelection, type EditorState } from '@tiptap/pm/state';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/core';
import { findColumns, DEFAULT_COLUMN_GAP_CM, MAX_COLUMN_COUNT } from '../editor/extensions/columns';
export { MAX_COLUMN_COUNT };
import { SECTION_SETUP, type SectionPart } from '../editor/extensions/sectionMerge';
import { StateStep, flushPending } from '../editor/extensions/stateHistory';
import { EMPTY_HF_SET, HF_ZONE_KEYS, continuedSet, linkZones, newSectionUid, pickHfFrames, zoneSource, type HfDistances, type HfDoc, type HfSet, type HfZoneKey, type PageSide } from '../storage/headerFooter';
import { documentLook, firstSectionOwn, type FirstSectionOwn } from '../storage/pageLayout.svelte';
import { keepLook, lookOf, type Look } from '../storage/sectionLook';
import { withSectType } from '../storage/docxSection';
import type { PageFormat } from '../storage/pageFormat';
import type { Orientation } from '../storage/pageOrientation';
import { gutterPatch, type PageMargins } from '../storage/pageMargins';
import type { PageNumbering } from '../storage/pageNumbering';
import type { PageNumFormat } from '../storage/pageNumbering';
import { opensSection, sectionAtPos, sectionOpenerIn, sectionOpeners, sectionSpot } from '../utils/sectionOpener';
export { removedSections } from '../utils/sectionOpener';

// Page setup both chromes edit: the section the cursor is in, its own page setup, the
// margin presets and the columns around the cursor.

/** The section the cursor is in (`utils/sectionOpener.ts` says what opens one).
 *  0 is the document's own first section, which has no HfSet of its own. */
export function sectionAt(state: EditorState): number {
  return sectionAtPos(state.doc, state.selection.from);
}

/** The first section's page setup, which the app holds outside the sets. */
export type FirstSection = DocSetup & FirstSectionOwn & { format: PageFormat; orientation: Orientation; numbering: PageNumbering; zones: Record<HfZoneKey, HfDoc>; look: Look };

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
      ...s, startsOn: prev.startsOn ?? null, docxSect: withSectType(s.docxSect, prev.docxSect),
      headerLinked: !!s.headerLinked && !!prev.headerLinked, footerLinked: !!s.footerLinked && !!prev.footerLinked,
    };
    return { sections: [...sections.slice(0, k - 2), merged, ...sections.slice(k)], first };
  }
  const next = asFirst(s, first);
  return { sections: sections.slice(1).map((set) => underFirst(set, first, next)), first: next };
}

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** The zones that differ between two lists of sections, the first one included, as steps for
 *  the undo stack; the page setup beside them goes there through its own watch. */
export function zoneSteps(before: readonly Partial<HfSet>[], after: readonly Partial<HfSet>[]): StateStep[] {
  const steps: StateStep[] = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    for (const key of HF_ZONE_KEYS) {
      const from = before[i]?.[key] ?? null, to = after[i]?.[key] ?? null;
      if (!same(from, to)) steps.push(new StateStep(`hf:${i}:${key}`, plain(from), plain(to)));
    }
  }
  return steps;
}

// Section `s` as the document's own first one.
function asFirst(s: HfSet, first: FirstSection): FirstSection {
  const zones = Object.fromEntries(HF_ZONE_KEYS.map((z) =>
    [z, (z.startsWith('header') ? s.headerLinked : s.footerLinked) ? first.zones[z] : s[z]])) as Record<HfZoneKey, HfDoc>;
  return {
    margins: s.margins ?? first.margins, distances: s.distances ?? first.distances,
    differentFirstPage: s.differentFirstPage, differentOddEven: s.differentOddEven,
    vAlign: s.vAlign ?? null, ...pickHfFrames(s),
    docxSect: withSectType(s.docxSect, first.docxSect),
    format: s.format ?? first.format, orientation: s.orientation ?? first.orientation, zones,
    // Its page numbers too: a start or format of its own, else it counts on as before.
    numbering: { start: s.pageNumberStart ?? first.numbering.start, format: s.pageNumberFormat ?? first.numbering.format },
    look: lookOf(s, first.look),
  };
}

// A later section that took the document's value keeps it as its own.
function underFirst(set: HfSet, first: FirstSection, next: FirstSection): HfSet {
  const keys = (['margins', 'distances', 'format', 'orientation'] as const).filter((key) => !same(next[key], first[key]));
  const r = keepLook(set, first.look, next.look);
  const pin = Object.fromEntries(keys.filter((key) => r[key] == null).map((key) => [key, first[key]]));
  const format = r.pageNumberFormat == null && next.numbering.format !== first.numbering.format ? { pageNumberFormat: first.numbering.format } : null;
  return keys.length || format ? { ...r, ...pin, ...format } : r;
}

// A part cut off a section goes on as one without a set does.
const cutOff = (s: HfSet, first: FirstSection): HfSet => ({ ...continuedSet(s, first.look.border), uid: newSectionUid() });

// All a section's pages show, comparable between two sections.
const shownKey = (s: HfSet, first: FirstSection): string => JSON.stringify([
  asFirst({ ...s, headerLinked: false, footerLinked: false }, { ...first, docxSect: null }),
  s.startsOn ?? null, s.pageNumberStart ?? null, s.docxSect ?? null,
], (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** The page setups in the order of `parts` (of `count` sections before), each section showing
 *  what it showed. With `join`, a part put beside one it only continues becomes one with it:
 *  `joined` lists those parts. */
export function arrangeSections(sections: HfSet[], first: FirstSection, count: number, parts: SectionPart[], join: boolean): { sections: HfSet[]; first: FirstSection; joined: number[] } {
  const own: HfSet = {
    ...EMPTY_HF_SET, uid: newSectionUid(), ...first.zones, differentFirstPage: first.differentFirstPage, differentOddEven: first.differentOddEven,
    vAlign: first.vAlign, ...pickHfFrames(first), docxSect: withSectType(first.docxSect),
  };
  const all = linkZones([own, ...everySection(sections, count, first)]);
  const joined: number[] = [];
  const kept: { from: number; set: HfSet }[] = [];
  parts.forEach(({ section, copy, beside }, i) => {
    const set = copy ? cutOff(all[section], first) : all[section], prev = kept[kept.length - 1];
    if (join && prev && !beside && shownKey(cutOff(prev.set, first), first) === shownKey(set, first)) joined.push(i);
    else kept.push({ from: section, set });
  });
  // Two neighbours are linked where the same section's zone reached both before.
  const linked = (zone: 'header' | 'footer', i: number) => zoneSource(all, kept[i].from, zone) === zoneSource(all, kept[i - 1].from, zone);
  const rest = kept.slice(1).map(({ set }, i): HfSet => ({ ...set, headerLinked: linked('header', i + 1), footerLinked: linked('footer', i + 1) }));
  if (kept[0].from === 0) return { sections: rest, first, joined };
  const next = asFirst({ ...kept[0].set, headerLinked: false, footerLinked: false }, first);
  // What the new first section has as well is the document's again.
  const free = (s: HfSet): HfSet => ({
    ...s, ...Object.fromEntries((['margins', 'distances', 'format', 'orientation'] as const).filter((k) => same(s[k], next[k])).map((k) => [k, null])),
    ...(s.pageNumberFormat === next.numbering.format ? { pageNumberFormat: null } : {}),
  });
  const restart = kept[0].set.pageNumberStart != null && first.numbering.start !== 1 ? first.numbering.start : null;
  return { first: next, joined, sections: rest.map((set, i) =>
    free(underFirst(kept[i + 1].from === 0 && !parts.find((p) => p.section === 0)?.copy && restart ? { ...set, pageNumberStart: restart } : set, first, next))) };
}

/** A section's own setting, or null where it takes the document's. */
export function sectionValue<K extends keyof HfSet>(sections: HfSet[], section: number, key: K): HfSet[K] | null {
  return section > 0 ? sections[section - 1]?.[key] ?? null : null;
}

// A section without a set of its own shows the last one there is (the layers and the pass
// clamp to it), so its new set copies that page setup, its zones linked; after the first
// section, what the layout holds. Only the set's own first page shows its first-page zones.
function linkedAfter(prev: HfSet | undefined): HfSet {
  return { ...continuedSet(prev ?? firstSectionOwn(), documentLook().border), uid: newSectionUid() };
}

/** The sets with one for every section up to `section`, each new one as described above. */
export function withSection(sections: HfSet[], section: number): HfSet[] {
  if (sections.length >= section) return sections;
  const out = sections.slice();
  while (out.length < section) out.push(linkedAfter(out[out.length - 1]));
  return out;
}

/** Sets one section's own page setup, of `count`; its zones and every other section's stay
 *  as shown: a later one without a set showed the last there is, so it gets its own first. */
export function withSectionProps(sections: HfSet[], section: number, props: Partial<HfSet>, count: number): HfSet[] {
  if (section < 1) return sections;
  const out = withSection(sections, Math.max(section, count - 1)).slice();
  out[section - 1] = { ...out[section - 1], ...props };
  return out;
}

/** The first section's paper, orientation and page-number format: the document's own values. */
export type FirstOwn = { format: PageFormat; orientation: Orientation; pageNumberFormat: PageNumFormat };

/** Gives the first section a value of its own (`doc` its setup, `was` the document's
 *  values before the change): every later section that took the document's value for a
 *  changed key keeps the old one, so only the first section's pages change. The caller
 *  then sets the document's value. */
export function pinForFirst(sections: HfSet[], count: number, doc: DocSetup, was: FirstOwn, props: { [K in keyof FirstOwn]?: FirstOwn[K] | null }): HfSet[] {
  const keys = (Object.keys(props) as (keyof FirstOwn)[]).filter((k) => props[k] != null && props[k] !== was[k]);
  if (!keys.length || count < 2) return sections;
  return everySection(sections, count, doc).map((s) => {
    const pin = Object.fromEntries(keys.filter((k) => s[k] == null).map((k) => [k, was[k]]));
    return Object.keys(pin).length ? { ...s, ...pin } : s;
  });
}

/** Whether a page setup change goes to the cursor's section or to every section. */
export type SetupScope = 'document' | 'section';

/** How many sections the body has: one more than its openers. */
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
export type DocSetup = { margins: PageMargins; distances: HfDistances; differentFirstPage: boolean; differentOddEven: boolean } & Pick<HfSet, 'marginsFirst' | 'distancesFirst'>;
/** `gutter`: moves the text edge of every pair of margins by its own difference (`gutterPatch`). */
export type SetupPatch = { margins?: Partial<PageMargins>; gutter?: number; distances?: Partial<HfDistances>; differentFirstPage?: boolean; differentOddEven?: boolean };

/** What section `section` shows of the scoped page setup. Without a set of its own it has no
 *  first page apart; for the whole document it says what the set it goes on with does. */
export function setupOf(sections: HfSet[], section: number, doc: DocSetup, scope: SetupScope = 'section'): DocSetup {
  const s = shownSet(sections, section);
  if (scope === 'section' && section > sections.length) return { ...setupOf(sections, section, doc, 'document'), differentFirstPage: false };
  if (!s) return doc;
  return {
    margins: s.margins ?? doc.margins, distances: s.distances ?? doc.distances,
    differentFirstPage: s.differentFirstPage, differentOddEven: s.differentOddEven,
  };
}

// A set for each of `count` sections, so a change to one never reaches a section that
// only showed its set; the first made takes the document's left pages, as its pages did.
function everySection(sections: HfSet[], count: number, doc: DocSetup): HfSet[] {
  if (sections.length >= count - 1) return sections;
  const out = sections.slice();
  if (!out.length) out.push({ ...linkedAfter(undefined), differentOddEven: doc.differentOddEven });
  return withSection(out, count - 1);
}

const patchMargins = (m: PageMargins, p: SetupPatch): PageMargins =>
  ({ ...m, ...p.margins, ...(p.gutter != null ? gutterPatch(m, p.gutter) : {}) });

const patchSet = (s: HfSet, doc: DocSetup, p: SetupPatch, own: boolean): HfSet => {
  const out = { ...s };
  if (p.margins || p.gutter != null) {
    if (own || s.margins) out.margins = patchMargins(s.margins ?? doc.margins, p);
    if (s.marginsFirst) out.marginsFirst = patchMargins(s.marginsFirst, p);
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
    margins: patch.margins || patch.gutter != null ? patchMargins(doc.margins, patch) : doc.margins,
    distances: patch.distances ? { ...doc.distances, ...patch.distances } : doc.distances,
    differentFirstPage: patch.differentFirstPage ?? doc.differentFirstPage,
    differentOddEven: patch.differentOddEven ?? doc.differentOddEven,
    marginsFirst: doc.marginsFirst && patchMargins(doc.marginsFirst, patch),
    distancesFirst: doc.distancesFirst && { ...doc.distancesFirst, ...patch.distances },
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
  const keep: SetupPatch = { ...(patch.margins || patch.gutter != null ? { margins: {} } : {}), ...(patch.distances ? { distances: {} } : {}) };
  return { sections: all.map((s) => patchSet(s, doc, keep, true)), doc: nextDoc };
}

/** Applies a page setup change to sections `from` to `to` alone, whatever the scope: a
 *  ruler drag changes the sections the selection spans, never the rest. A first page with
 *  margins of its own keeps them: the ruler sets those on that page. */
export function applySetupSpan(sections: HfSet[], doc: DocSetup, from: number, to: number, count: number, patch: SetupPatch): { sections: HfSet[]; doc: DocSetup } {
  let out = { sections, doc };
  for (let i = from; i <= to; i++) out = applySetup(out.sections, out.doc, i, count, 'section', patch);
  return {
    sections: out.sections.map((s, i) => (s.marginsFirst ? { ...s, marginsFirst: (sections[i] ?? s).marginsFirst } : s)),
    doc: { ...out.doc, marginsFirst: doc.marginsFirst },
  };
}

/** How a section begins: on the same page, the next one, or the next right or left one. */
export type SectionStart = 'continuous' | 'nextPage' | 'odd' | 'even';

// The blocks that can open a section (pageBreak.ts gives them the attrs), top level only.
const CARRIERS = new Set(['paragraph', 'heading', 'table', 'tableOfContents']);

/** Where section `index` opens: the block carrying its marker. */
function sectionOpener(state: EditorState, index: number): { pos: number; node: PMNode } | null {
  return sectionOpeners(state.doc)[index - 1] ?? null;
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
  const startsOn: PageSide | null = start === 'odd' || start === 'even' ? start : null;
  const was = sectionValue(sections, index, 'docxSect'), docxSect = withSectType(was);
  const out = startsOn || sectionValue(sections, index, 'startsOn') || docxSect !== was
    ? withSectionProps(sections, index, { startsOn, ...(was ? { docxSect } : {}) }, sectionCount(editor.state.doc)) : sections;
  // The text edit carries the sets, as a break put in does: one step to undo.
  if (at.node.attrs.breakBefore !== breakBefore) {
    flushPending();
    editor.view.dispatch(editor.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, breakBefore }).setMeta(SECTION_SETUP, out));
  }
  return out;
}

/** Where a section can open at the cursor, never before the document's first block: at its
 *  top-level block or its columns' one, in a list at the outermost item. `split` is how many
 *  levels around it part there, since a section opens with the first block of each. */
export function sectionBreakHere(state: EditorState): { pos: number; split: number } | null {
  return sectionBreakAt(state.doc, state.selection.$from);
}
function sectionBreakAt(doc: PMNode, $from: ResolvedPos): { pos: number; split: number } | null {
  if ($from.depth < 1) return null;
  let depth = $from.node(1).type.name === 'columns' ? 2 : 1;
  if (LISTS.has($from.node(depth)?.type.name) && $from.depth > depth + 1) depth++;
  if ($from.depth < depth) return null;
  let pos = $from.before(depth);
  const block = sectionSpot(doc.nodeAt(pos)!, pos)?.node;
  if (!block || !CARRIERS.has(block.type.name) || block.attrs.sectionBreak === true) return null;
  // The rest of a block its columns cut at a page end: the section opens before all of it.
  if (block.attrs.joinPrev) {
    const before = TextSelection.findFrom(doc.resolve(pos), -1, true);
    return before && sectionBreakAt(doc, before.$from);
  }
  let split = depth - 1;
  for (; split > 0 && $from.index(split) === 0; split--) pos--;
  return pos > 0 ? { pos, split } : null;
}
const LISTS = new Set(['bulletList', 'orderedList']);

/** Opens a section at the cursor's top-level block. The sets of the sections after it move
 *  down one and the new one is linked to the section it was split from, as in both word
 *  processors. The edit carries the sets for `SectionMerge` to land with it. Returns them, or
 *  null where the block cannot open a section. */
export function insertSectionBreak(editor: Editor, sections: HfSet[], start: SectionStart): HfSet[] | null {
  // A change still gathering is a step before this one.
  flushPending();
  const { state } = editor;
  const here = sectionBreakHere(state);
  if (!here) return null;
  const index = sectionAt(state) + 1;
  const tr = state.tr;
  let { pos } = here;
  if (here.split > 0) {
    tr.split(pos, here.split);
    pos += 2 * here.split;
  }
  const opener = sectionSpot(tr.doc.nodeAt(pos)!, pos)!;
  const $list = tr.doc.resolve(opener.pos), list = $list.depth > 1 ? $list.node(-1) : null;
  // The list after the break counts on, as one list across a section break does.
  if (list && LISTS.has(list.type.name) && ($list.before(-1) < pos || list.attrs.joinPrev)) {
    tr.setNodeMarkup($list.before(-1), undefined, {
      ...list.attrs, ...(list.attrs.joinPrev ? { joinPrev: false } : {}), ...(list.type.name === 'orderedList' ? { continueNumbering: true } : {}),
    });
  }
  const count = sectionCount(state.doc);
  let out = sections.length < count ? sections : sections.slice(0, count - 1);
  if (out.length >= index) {
    out = out.slice();
    out.splice(index - 1, 0, linkedAfter(out[index - 2]));
  }
  if (start === 'odd' || start === 'even') out = withSectionProps(out, index, { startsOn: start }, count + 1);
  // Shown once pagination has moved the caret's block to the new section's page.
  editor.view.dispatch(tr.setNodeMarkup(opener.pos, undefined, {
    ...opener.node.attrs, sectionBreak: true, breakBefore: start === 'continuous' ? null : 'page',
  }).setMeta(SECTION_SETUP, out).scrollIntoView());
  return out;
}

// Named after the value they set, so no preset hides what it does.
export const MARGIN_PRESETS: { key: 'normal' | 'narrow' | 'wide'; m: PageMargins }[] = [
  { key: 'normal', m: { top: 2, bottom: 2, left: 2, right: 2 } },
  { key: 'narrow', m: { top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 } },
  { key: 'wide', m: { top: 2.54, bottom: 2.54, left: 5.08, right: 5.08 } },
];

/** Count and gap of the columns section around the cursor; count 1 outside one. */
export function columnState(state: EditorState | null): { count: number; gapCm: number; separator: boolean; inColumns: boolean } {
  const found = state && findColumns(state);
  return found
    ? { count: found.node.attrs.count as number, gapCm: found.node.attrs.gapCm as number, separator: !!found.node.attrs.separator, inColumns: true }
    : { count: 1, gapCm: DEFAULT_COLUMN_GAP_CM, separator: false, inColumns: false };
}

/** The section starts both chromes offer, in the order of their Breaks menus. */
export const SECTION_STARTS: SectionStart[] = ['nextPage', 'continuous', 'odd', 'even'];
type StartLabels = { startsContinuous: string; startsOnAny: string; startsOnOdd: string; startsOnEven: string };
export const sectionStartLabel = (r: StartLabels, s: SectionStart): string =>
  ({ continuous: r.startsContinuous, nextPage: r.startsOnAny, odd: r.startsOnOdd, even: r.startsOnEven })[s];
