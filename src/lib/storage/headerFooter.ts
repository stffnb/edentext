// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Header/footer content: one TipTap doc per zone (zoneExtensions schema).
// 'default' repeats on every page (odd pages when odd/even is on), 'first' overrides
// page 1, 'even' overrides even pages — also their precedence. null = empty zone.

import { withGutterTop, withMirrored, type PageMargins } from './pageMargins';
import type { PageFormat } from './pageFormat';
import type { Orientation } from './pageOrientation';
import type { PageNumFormat } from './pageNumbering';
import type { PageVAlign } from './pageVAlign';
import type { PageBorder, ZoneEdges } from './pageDecor';
import { splitSect } from './docxSection';
import { readOwnLook, type OwnLook } from './sectionLook';
import { docKey, docStore, volatile } from './docScope';
import { storePictured, dropPictured } from './imageStore';
import { readStoredLists, storedListJson } from '../utils/orderedListTypes';

export type HfZone = 'header' | 'footer';
export type HfVariant = 'default' | 'first' | 'even';
export type HfDoc = { type: 'doc'; content?: unknown[] } | null;

// One section's page setup: its zones and, where the file gives the section its own,
// its page margins. A document has one per section (a body block carrying
// `sectionBreak` starts the next one). `margins` null = the document's own.
export type HfSet = {
  // Names a section past the first for as long as it lives, wherever others go in before
  // it: a shared session holds its page setup and zones by it (editor/yjsSections.ts).
  uid?: string;
  header: HfDoc;
  footer: HfDoc;
  headerFirst: HfDoc;
  footerFirst: HfDoc;
  differentFirstPage: boolean;
  headerEven: HfDoc;
  footerEven: HfDoc;
  differentOddEven: boolean;
  margins?: PageMargins | null;
  // The section's first page, where its page style hands over to another after it
  // (ODF style:next-style-name — the title-page idiom). null = same as `margins`.
  marginsFirst?: PageMargins | null;
  // The section's own paper, where the file gives it one (Word's w:pgSz, ODF's page
  // layout): a landscape page for a wide table amid portrait ones. null = the
  // document's own.
  format?: PageFormat | null;
  orientation?: Orientation | null;
  // The page number this section restarts at (Word's w:pgNumType start, ODF's
  // style:page-number on the paragraph that switches master page). null = it counts on.
  pageNumberStart?: number | null;
  // How its page-number field counts, where the section disagrees with the document
  // (roman front matter before decimal body). null = the document's own format.
  pageNumberFormat?: PageNumFormat | null;
  // Its own edge→zone distances (ODF's page-layout margin, Word's w:pgMar
  // w:header/w:footer), where the section's page setup gives it others than the
  // document's; `distancesFirst` is its first page's where that hands over.
  distances?: HfDistances | null;
  distancesFirst?: HfDistances | null;
  // The side the section must open on (ODF `style:page-usage` right/left on its page
  // layout, Word's `w:type` oddPage/evenPage): where the flow would open it on the
  // other one, a blank page goes before it. null = wherever it falls.
  startsOn?: PageSide | null;
  // Where the text sits between the margins (Word's w:vAlign; storage/pageVAlign.ts).
  // null = at the top.
  vAlign?: Exclude<PageVAlign, 'top'> | null;
  // What its w:sectPr says that the editor does not draw, as XML (storage/docxSection.ts).
  docxSect?: string | null;
  // The zones' area boxes (ODF only), and its first page's where that hands over.
  frames?: HfFrames | null;
  framesFirst?: HfFrames | null;
  // "Link to previous" (Word's: a sectPr naming no reference of that kind): the section's
  // headers (footers), all three variants, are the previous section's. Its own copies are
  // kept equal to those (`linkZones`), so every reader of a set sees what the page shows.
  headerLinked?: boolean;
  footerLinked?: boolean;
  // Its own page border, line numbers and direction (storage/sectionLook.ts).
} & OwnLook;

// A zone's area as ODF's style:header-footer-properties draws it: per-side borders
// (canonical '<W>pt <line> #RRGGBB'), padding inside them and the gap to the body
// outside them, all cm. The area is at least its band less the gap; a `dynamic` gap
// (style:dynamic-spacing) shrinks as the area grows, so the band is max(band, area).
export type HfFrame = {
  border: { top: string | null; right: string | null; bottom: string | null; left: string | null };
  padding: { top: number; right: number; bottom: number; left: number };
  gap: number;
  dynamic?: boolean;
  background?: string; // '#RRGGBB', filling the area inside its borders
};
export type HfFrames = { header?: HfFrame | null; footer?: HfFrame | null };
// Section 1's frames and its first page's own margins and distances, which the app keeps beside its zones.
export type HfSetFrames = Pick<HfSet, 'frames' | 'framesFirst' | 'marginsFirst' | 'distancesFirst'>;
export const NO_HF_FRAMES: HfSetFrames = { frames: null, framesFirst: null, marginsFirst: null, distancesFirst: null };
export const pickHfFrames = (s: HfSetFrames | null | undefined): HfSetFrames =>
  ({ frames: s?.frames ?? null, framesFirst: s?.framesFirst ?? null, marginsFirst: s?.marginsFirst ?? null, distancesFirst: s?.distancesFirst ?? null });

export type PageSide = 'odd' | 'even';

export const EMPTY_HF_SET: HfSet = {
  header: null, footer: null,
  headerFirst: null, footerFirst: null, differentFirstPage: false,
  headerEven: null, footerEven: null, differentOddEven: false,
  margins: null, marginsFirst: null, format: null, orientation: null,
  distances: null, distancesFirst: null, startsOn: null, frames: null, framesFirst: null,
  pageNumberStart: null, pageNumberFormat: null,
};

/** What a section without a set goes on with: the last one's running setup, its zones linked,
 *  without its first page, page number start or start side. `docBorder`: the document's page
 *  border; one on first pages only ends here, one leaving them out is on every page. */
export function continuedSet(last: Partial<HfSet>, docBorder: PageBorder | null): HfSet {
  const { uid: _uid, ...set } = last, shown = set.border ?? docBorder;
  return {
    ...EMPTY_HF_SET, ...set, differentFirstPage: false, marginsFirst: null, distancesFirst: null, framesFirst: null,
    startsOn: null, pageNumberStart: null, docxSect: splitSect(set.docxSect), headerLinked: true, footerLinked: true,
    ...(shown && shown.pages ? { border: shown.pages === 'rest' ? { ...shown, pages: undefined } : false } : {}),
  };
}

/** The sets, section 1's first, with one for each of `count` sections. */
export function setPerSection(sets: HfSet[], count: number, docBorder: PageBorder | null): HfSet[] {
  const last = sets.at(-1);
  return last && count > sets.length ? [...sets, ...Array<HfSet>(count - sets.length).fill(continuedSet(last, docBorder))] : sets;
}

// The six zone docs of a set, in the order their measured heights travel from
// HeaderFooterLayer to Editor.svelte.
export const HF_ZONE_KEYS = ['header', 'footer', 'headerFirst', 'footerFirst', 'headerEven', 'footerEven'] as const;
export type HfZoneKey = (typeof HF_ZONE_KEYS)[number];
/** A page whose zones are another height (px) than their set's, its fields filled in. */
export type PageZones = { page: number; header: HfZoneKey; footer: HfZoneKey; headerPx: number; footerPx: number };

// A margin edit in the UI: the values that changed go to every section with margins of
// its own as well, or an imported book whose chapters each carry a pair would not move.
export function spreadMargins(sections: HfSet[], prev: PageMargins, next: PageMargins): HfSet[] {
  // The gutter moving between the left and the top margin moves it in every section's own pair.
  const flip = !!prev.gutterTop !== !!next.gutterTop;
  const keys = (['top', 'bottom', 'left', 'right', 'gutter'] as const)
    .filter((k) => prev[k] !== next[k] && !(flip && (k === 'top' || k === 'left')));
  const mirror = !!prev.mirrored !== !!next.mirrored;
  if (!keys.length && !mirror && !flip) return sections;
  const apply = (m: PageMargins | null | undefined) => {
    if (!m) return m;
    const set = { ...m, ...Object.fromEntries(keys.map((k) => [k, next[k]])) };
    if (set.gutter === undefined) delete set.gutter;
    return withMirrored(flip ? withGutterTop(set, !!next.gutterTop) : set, mirror ? !!next.mirrored : !!m.mirrored);
  };
  return sections.map((s) => ({ ...s, margins: apply(s.margins), marginsFirst: apply(s.marginsFirst) }));
}

/** The left margin (cm) of every section, its first page's included. */
export const leftMargins = (margins: PageMargins, sections?: readonly Pick<HfSet, 'margins' | 'marginsFirst'>[] | null): number[] =>
  [margins, ...(sections ?? []).flatMap((s) => [s.margins, s.marginsFirst])].flatMap((m) => (m ? [m.left] : []));

const LINKED_KEYS = [['headerLinked', ['header', 'headerFirst', 'headerEven']], ['footerLinked', ['footer', 'footerFirst', 'footerEven']]] as const;
export const sameDoc = (a: HfDoc, b: HfDoc) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Every set, section 1 first, with each linked zone the previous section's; the same
 *  array where nothing differs, so an effect running it settles. */
export function linkZones(sets: HfSet[]): HfSet[] {
  let out = sets;
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1];
    let s = out[i];
    for (const [flag, keys] of LINKED_KEYS) {
      if (!s[flag]) continue;
      for (const k of keys) if (!sameDoc(s[k], prev[k])) s = { ...s, [k]: prev[k] };
    }
    if (s !== out[i]) { if (out === sets) out = sets.slice(); out[i] = s; }
  }
  return out;
}

/** The section a zone of section `index` is edited in: the first one up the chain that
 *  is not linked to the one before it. */
export function zoneSource(sets: HfSet[], index: number, zone: HfZone): number {
  while (index > 0 && sets[index]?.[zone === 'header' ? 'headerLinked' : 'footerLinked']) index--;
  return index;
}

/** The set without the zones its switches hide, which it may hold for a later section. */
export function zonesInPlay(s: HfSet): HfSet {
  return {
    ...s, ...(s.differentFirstPage ? {} : { headerFirst: null, footerFirst: null }),
    ...(s.differentOddEven ? {} : { headerEven: null, footerEven: null }),
  };
}

export function hfSetIsEmpty(s: HfSet): boolean {
  return hfIsEmpty(s.header) && hfIsEmpty(s.footer)
    && hfIsEmpty(s.headerFirst) && hfIsEmpty(s.footerFirst)
    && hfIsEmpty(s.headerEven) && hfIsEmpty(s.footerEven);
}

// Sections past the first, in order. Persisted whole rather than per zone like
// section 1's, whose six docs each have their own key.
const EXTRA_KEY = docKey('edentext-hf-sections');

export const newSectionUid = (): string => Math.random().toString(36).slice(2, 12);
/** The sections, each with an id: a file and an older browser store have none. */
export const withUids = (sections: HfSet[]): HfSet[] => sections.map((s) => (s.uid ? s : { ...s, uid: newSectionUid() }));

export function loadExtraHfSections(): HfSet[] {
  const raw = docStore.getItem(EXTRA_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? withUids(parsed.map((s) => ({ ...EMPTY_HF_SET, ...readOwnLook(readStoredLists(s)) }))) : [];
  } catch {
    return [];
  }
}

// Pictures go to the image store as the body's do (`storePictured`).
function store(key: string, value: unknown): void {
  storePictured(key, storedListJson(value), (json) => docStore.setItem(key, JSON.stringify(json)), volatile);
}

export function saveExtraHfSections(sections: HfSet[]): void {
  if (sections.length) store(EXTRA_KEY, sections);
  else { dropPictured(EXTRA_KEY); docStore.removeItem(EXTRA_KEY); }
}

const KEYS: Record<HfZone, Record<HfVariant, string>> = {
  header: { default: docKey('edentext-header'), first: docKey('edentext-header-first'), even: docKey('edentext-header-even') },
  footer: { default: docKey('edentext-footer'), first: docKey('edentext-footer-first'), even: docKey('edentext-footer-even') },
};

// Whether page 1 uses its own header/footer (Word w:titlePg / ODF header-first).
const DIFFERENT_FIRST_KEY = docKey('edentext-hf-different-first');
// Whether even pages use their own header/footer (Word w:evenAndOddHeaders / ODF header-left).
const DIFFERENT_ODD_EVEN_KEY = docKey('edentext-hf-odd-even');

export function loadDifferentFirstPage(): boolean {
  return docStore.getItem(DIFFERENT_FIRST_KEY) === 'true';
}

export function saveDifferentFirstPage(on: boolean): void {
  if (on) docStore.setItem(DIFFERENT_FIRST_KEY, 'true');
  else docStore.removeItem(DIFFERENT_FIRST_KEY);
}

export function loadDifferentOddEven(): boolean {
  return docStore.getItem(DIFFERENT_ODD_EVEN_KEY) === 'true';
}

export function saveDifferentOddEven(on: boolean): void {
  if (on) docStore.setItem(DIFFERENT_ODD_EVEN_KEY, 'true');
  else docStore.removeItem(DIFFERENT_ODD_EVEN_KEY);
}

// Default distance from the page edge to the header/footer text; the body margin stays
// the body margin. Export/import convert to ODF's margin-to-header model (see
// export/odt.ts applyHfPostProcess).
export const HF_DISTANCE_CM = 1.25;

// Per-zone distance from the page edge to the header (from top) / footer (from
// bottom), in cm — user-configurable in the Layout panel.
export type HfDistances = { header: number; footer: number };

export const DEFAULT_HF_DISTANCES: HfDistances = { header: HF_DISTANCE_CM, footer: HF_DISTANCE_CM };

type ZoneSet = Pick<HfSet, HfZoneKey | 'differentFirstPage' | 'differentOddEven'>;

/** Where the bands of a section begin, on every page of one that has any (measured in
 *  LibreOffice): a title page without a header of its own counts too, and a blank zone
 *  that `border` says the section has. */
export function zoneEdges(z: ZoneSet, d: HfDistances, border?: PageBorder | null): ZoneEdges {
  const any = (all: HfDoc, title: HfDoc, even: HfDoc) =>
    [all, z.differentFirstPage && title, z.differentOddEven && even].some((doc) => doc && !hfIsEmpty(doc));
  return {
    headerCm: border?.blankHeader || any(z.header, z.headerFirst, z.headerEven) ? d.header : null,
    footerCm: border?.blankFooter || any(z.footer, z.footerFirst, z.footerEven) ? d.footer : null,
  };
}

/** A file's border measured from the text, with the zones it wraps though they are blank:
 *  those the file `has` that show nothing. */
export function wrapBlankZones(border: PageBorder | null, z: ZoneSet, has: Record<HfZone, boolean>): PageBorder | null {
  if (!border || border.from === 'page') return border;
  const shown = zoneEdges(z, DEFAULT_HF_DISTANCES);
  return {
    ...border,
    ...(has.header && !border.skipHeader && shown.headerCm == null ? { blankHeader: true as const } : {}),
    ...(has.footer && !border.skipFooter && shown.footerCm == null ? { blankFooter: true as const } : {}),
  };
}

const DIST_KEY = docKey('edentext-hf-distances');
const DIST_MIN = 0;
const DIST_MAX = 10;

export function clampHfDistance(n: number): number {
  if (!Number.isFinite(n)) return HF_DISTANCE_CM;
  return Math.min(DIST_MAX, Math.max(DIST_MIN, Math.round(n * 100) / 100));
}

export function loadHfDistances(): HfDistances {
  const raw = docStore.getItem(DIST_KEY);
  if (!raw) return { ...DEFAULT_HF_DISTANCES };
  try {
    const p = JSON.parse(raw);
    return {
      header: typeof p.header === 'number' ? clampHfDistance(p.header) : HF_DISTANCE_CM,
      footer: typeof p.footer === 'number' ? clampHfDistance(p.footer) : HF_DISTANCE_CM,
    };
  } catch {
    return { ...DEFAULT_HF_DISTANCES };
  }
}

export function saveHfDistances(d: HfDistances): void {
  docStore.setItem(DIST_KEY, JSON.stringify(d));
}

const FRAMES_KEY = docKey('edentext-hf-frames');

export function loadHfFrames(): HfSetFrames {
  try {
    const p = JSON.parse(docStore.getItem(FRAMES_KEY) ?? 'null');
    return pickHfFrames(p && typeof p === 'object' ? p : null);
  } catch {
    return { ...NO_HF_FRAMES };
  }
}

export function saveHfFrames(f: HfSetFrames): void {
  if (Object.values(f).some(Boolean)) docStore.setItem(FRAMES_KEY, JSON.stringify(f));
  else docStore.removeItem(FRAMES_KEY);
}

export function loadHfDoc(zone: HfZone, variant: HfVariant = 'default'): HfDoc {
  const raw = docStore.getItem(KEYS[zone][variant]);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && parsed.type === 'doc' ? readStoredLists(parsed) : null;
  } catch {
    return null;
  }
}

export function saveHfDoc(zone: HfZone, doc: HfDoc, variant: HfVariant = 'default'): void {
  const key = KEYS[zone][variant];
  if (hfIsEmpty(doc)) { dropPictured(key); docStore.removeItem(key); }
  else store(key, doc);
}

type ZoneNode = { type?: string; content?: ZoneNode[]; attrs?: Record<string, unknown> };

// Whether any zone shows a chapter field — only then does the layer need the
// heading→page map, which costs a DOM read per heading.
export function hfUsesChapterField(sets: HfSet[]): boolean {
  const has = (n: ZoneNode): boolean => n.type === 'chapterField' || !!n.content?.some(has);
  const inZone = (doc: HfDoc) => !!doc && has(doc as ZoneNode);
  return sets.some((s) => inZone(s.header) || inZone(s.footer) || inZone(s.headerFirst)
    || inZone(s.footerFirst) || inZone(s.headerEven) || inZone(s.footerEven));
}

// Empty = null or one text block without inline content AND without a visible box
// (a footer that is just a colored rule line has no text but must still render/export).
// Several blank lines are content: both word processors reserve each of them.
export function hfIsEmpty(doc: HfDoc): boolean {
  const blocks = doc?.content as ZoneNode[] | undefined;
  if ((blocks?.length ?? 0) > 1) return false;
  return !blocks?.some((b) => {
    if (b.type !== 'paragraph' && b.type !== 'heading') return true;
    if (b.content?.length) return true;
    const a = b.attrs ?? {};
    return !!((a.backgroundColor && a.backgroundColor !== 'transparent') || [a.borderTop, a.borderRight, a.borderBottom, a.borderLeft].some((b) => b && b !== 'none'));
  });
}
