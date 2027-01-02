// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Mapping, ReplaceStep, StepMap } from '@tiptap/pm/transform';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { COLUMNS_FIT_MARGIN_PX, belowBlock, headFramePx, leadBandTops, lineShift, opensPage, spaceRise, startsSection } from './columns';
import { columnParts, headFitPx } from './columnFill';
import { isLeftPage, printedPageNumber, sectionAtTop } from '../../storage/pageNumbering';
import { holeElement, holeKey, holesFor, readZoneHoles, type HoleFloat, type ZoneHole } from './zoneHoles';
import { PX_PER_CM } from '../../storage/pageMargins';
import { RESYNC_NOTES, setNoteAnchorPages } from './notes';
import { coordsAt } from './overlay';
import { clipOf, hideGaps, leastStart, noteGap, noteLines, partHeight, partNote, type NoteLines, type NotePart, type NoteStretch } from './noteParts';
import { markHiddenText } from './boxOverflow';
import { revealCaretAfterLayout } from '../revealCaret';
import { emphasisReach } from './emphasisMarks';
import { parseBorderAttr } from './tableCellBorders';
import { growRows, heightSet, minRowPx, rowGap } from './tableRow';
import { headerRowCount } from '../../utils/headerRows';
import { opensSection, sectionOpenerEl } from '../../utils/sectionOpener';
import { drawnZoom, frameFit } from '../../utils/zoom';
import { type CellPart, cellChrome, turnedPart } from './turnedParts';
import { WORD_LAYOUT } from '../../storage/spacingModel';

export type PageBreakDebugSnapshot = {
  timestamp: string;
  layout: {
    PAGE_HEIGHT: number;
    PAGE_GAP: number;
    PAGE_MARGIN_TOP: number;
    PAGE_MARGIN_BOTTOM: number;
    CONTENT_HEIGHT: number;
    CYCLE: number;
  };
  numPages: number;
  // Each page's sheet and text area in document px, as the pass placed them (notes taken off).
  pages: Array<{ page: number; top: number; contentTop: number; contentBottom: number; bottom: number }>;
  leaves: Array<{
    index: number;
    tag: string;
    kind: 'atomic' | 'splittable';
    // inTableCell = leaf lives in a cell of a too-tall row (content split). tableRow
    // = leaf is a whole table row (columns = colspan to bridge; isFirstRow breaks
    // before the wrapper rather than mid-table).
    inTableCell: boolean;
    tableRow: { columns: number; isFirstRow: boolean } | null;
    naturalTop: number;
    naturalHeight: number;
    textPreview: string;
    intraSpacerHeights: number[];
    effectiveTop: number;
    effectiveBottom: number;
    pageOfTop: number;
    pageOfBottom: number;
    contentStart: number;
    contentEnd: number;
    overflowsPageEnd: boolean;
  }>;
  placements: Array<{
    leafIndex: number;
    docPos: number | null;
    height: number;
    reason: string;
    // How the gap was bridged: 'table-row' = borderless <tr> spacer inside the
    // table (columns = its colspan), 'block' = normal <div> block spacer,
    // 'none' = no spacer emitted (e.g. an over-tall leaf that couldn't be pushed).
    spacerKind: 'block' | 'table-row' | 'none';
    columns: number | null;
  }>;
  renderedSpacers: Array<{
    height: number;
    offsetTopInDoc: number;
    viewportTop: number;
  }>;
  // In-cell table page breaks (where a too-tall cell's content flows across a page).
  // Unscaled document px relative to .tiptap's top — same values handed to
  // Editor.svelte via pm-pagecount to render the mask + gap overlay.
  tableBreakBands: TableBreakBand[];
  // Live snapshot of the rendered table-break overlay + table geometry, to check the
  // band-layer actually masks the table borders bleeding through each gap. Rects are
  // unscaled doc px relative to .tiptap (same space as leaves/bands). null before mount.
  overlay: OverlayDebug | null;
  // Where the rows and blocks are drawn now (document px, from their painted rects), and
  // what of that disagrees with the pages: filled in live by the debug accessor.
  drawn: Array<{ kind: 'block' | 'row'; pos: number | null; tag: string; top: number; bottom: number; page: number }>;
  problems: string[];
};

export type OverlayDebug = {
  scale: number;          // measured .paper transform scale (1 at 100% zoom)
  paperFound: boolean;
  bandLayerFound: boolean;
  // .band-layer's top/left in doc px relative to .tiptap. Should be ~(0,0): a non-zero
  // value means the overlay's coordinate origin is offset from the page, so every band
  // is painted off its intended gap (a prime suspect for "mask present but not covering").
  bandLayerOrigin: { top: number; left: number } | null;
  // Resolved page colours, to confirm the mask is opaque and the right colour.
  cssVars: { pageBg: string; pageBorder: string; bg: string };
  // Rendered .table-break-band mask rects (one per band) + their paint-relevant styles.
  bands: Array<{
    top: number; left: number; right: number; bottom: number;
    width: number; height: number; background: string; zIndex: string; position: string;
  }>;
  // Rendered .page-gap-stripe rects.
  stripes: Array<{ top: number; left: number; right: number; bottom: number; height: number }>;
  // Every <table> in the doc: its rendered box + the x of each vertical cell border
  // (the lines that bleed). A table taller than CONTENT_HEIGHT spans page gaps, so its
  // verticalEdges are exactly the lines a band must cover in each gap.
  tables: Array<{
    top: number; left: number; right: number; bottom: number;
    borderColor: string;
    verticalEdges: number[];
  }>;
};

// One page boundary crossed by a single continuous table box. All values are unscaled
// document px relative to .tiptap's top; Editor.svelte renders the mask + gap overlay
// from them inside the zoomed .paper. Carried on the pm-pagecount event detail.
export type TableBreakBand = {
  // Rounded openY (page-content-top where the table resumes) — the dedup id, so two
  // columns breaking at the same boundary collapse to one band.
  key: number;
  closeY: number;     // content-end of the closing page (band/mask top)
  height: number;     // bandSpan = marginBottom + gap + marginTop
  // True when the break falls between whole table rows: the spacer row draws the table's
  // own close/open lines there, so only the gap stripe is painted (a mask would double
  // them). False for in-cell splits.
  rowBreak: boolean;
  // Whether the table draws borders: only then does the mask close and reopen it.
  lines: boolean;
  left: number;       // the table's box left (mask left)
  width: number;      // the table's box width (mask width)
  marginBottom: number;
  gap: number;
};

// Below this no frame reaches past any page's text area worth the name (cutTallFrames).
const MIN_CUT_PX = 150;

const debugAccessors = new WeakMap<EditorView, () => PageBreakDebugSnapshot | null>();
const paginating = new WeakMap<EditorView, () => boolean>();

// True while a pass is running or one is queued: work that redraws the view waits for
// a false, or it pays for the redraw of the pass behind it.
export function isPaginating(view: EditorView): boolean {
  return paginating.get(view)?.() ?? false;
}

/** Calls `then` once the pages stand, with false when the document changed before. */
export function whenPaged(view: EditorView, then: (same: boolean) => void): void {
  const { doc } = view.state;
  let frames = 0;
  const wait = (): void => {
    if (view.isDestroyed || !view.state.doc.eq(doc)) return then(false);
    if (++frames < 120 && (frames < 3 || isPaginating(view))) requestAnimationFrame(wait);
    else then(true);
  };
  requestAnimationFrame(wait);
}

const frameResized = new Set<EditorView>();
// A frame that grew after a pass had measured it (its observer reports later than the pass
// runs) needs another. A pass still due reads it as it is by then.
export function repaginateResized(view: EditorView): void {
  if (!paginating.has(view) || frameResized.has(view)) return;
  frameResized.add(view);
  requestAnimationFrame(() => {
    frameResized.delete(view);
    if (view.isDestroyed || isPaginating(view)) return;
    view.dispatch(view.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true).setMeta(LAYOUT_ANSWER, true));
  });
}

const pageGaps = new WeakMap<EditorView, (el: HTMLElement, px: number) => number>();
/** What lies between pages in the `px` down from the top of a table or one of its rows: page margins,
 *  notes, sheet gaps and repeated header rows. None in a table in a cell, whose rows cross without. */
export function pageGapIn(view: EditorView, el: HTMLElement, px: number): number {
  return pageGaps.get(view)?.(el, px) ?? 0;
}
/** A drawn row's height (px) without what it crosses between pages, which the layout adds
 *  to the height a row is set to. */
export function rowOnPaper(view: EditorView, tr: HTMLElement, row: PMNode, table: PMNode, drawn: number): number {
  const set = Number(row.attrs.rowHeight) ? minRowPx(row, table, !tr.nextElementSibling) : 0;
  return set && drawn <= set + rowGap(tr) + 1.05 ? set : drawn - pageGapIn(view, tr, drawn);
}

// The page the last pass put each footnote's anchor on.
const noteAnchorPages = new WeakMap<EditorView, Map<string, number>>();
export function anchorPagesOf(view: EditorView): Map<string, number> | undefined {
  return noteAnchorPages.get(view);
}
/** What the last pass gave the notes that go on: `heights` as their anchors claim them, a long
 *  one's first lines alone, `share` the most of a page they take, `parts` in px by note and page. */
export type NoteRests = { heights: Map<string, number>; long: Set<string>; share: number; parts: Map<string, { landed: number; pages: Map<number, number> }> };
const noteRests = new WeakMap<EditorView, NoteRests>();
export function noteRestsOf(view: EditorView): NoteRests | undefined {
  return noteRests.get(view);
}

// One footnote waiting for a place at the foot of its anchor's page.
// `lead` is the space above it below another note, part of `height`; `before` its own, which
// stands alone at the head of a page's notes.
export type FootnoteBox = { id: string; el: HTMLElement; height: number; before: number; after: number; lead: number };
// Every footnote, in anchor order, at the height it renders at. They are out of the flow at a
// fixed width, so the height stands whatever page they land on. `sepSpace`: the separator's own
// band; its three lengths are registered (@property in editor.css), so they read back in px.
// A footnote for its page's foot: out of the flow there, listed below the text in draft view
// (editor.css), whose pass counts it at the foot all the same.
function atPageFoot(cs: CSSStyleDeclaration): boolean {
  return cs.position === 'absolute' || !!cs.getPropertyValue('--page-foot');
}

export function measureFootnotes(dom: HTMLElement): { footnotes: FootnoteBox[]; heights: Map<string, number>; sepSpace: number } {
  const footnotes: FootnoteBox[] = Array
    .from(dom.querySelectorAll<HTMLElement>('.note[data-note-kind="footnote"]'))
    .filter((el) => atPageFoot(getComputedStyle(el)))
    .map((el) => {
      const cs = getComputedStyle(el);
      return { id: el.dataset.noteId ?? '', el, height: el.offsetHeight, before: parseFloat(cs.marginTop) || 0, after: parseFloat(cs.marginBottom) || 0, lead: 0 };
    });
  // Out of the flow the margins of two notes do not collapse: the space between two
  // is taken into the lower one's height, where the note above ends.
  footnotes.forEach((n, i) => {
    const above = footnotes[i - 1]?.after ?? 0;
    n.lead = Math.max(above, n.before);
    n.height += n.lead;
  });
  // A note of several paragraphs is one box per paragraph under one id; the anchor claims the sum.
  const heights = new Map<string, number>();
  for (const n of footnotes) heights.set(n.id, (heights.get(n.id) ?? 0) + n.height);
  const cs = getComputedStyle(dom);
  const sepSpace = (['--note-sep-above', '--note-sep-weight', '--note-sep-below'] as const)
    .reduce((sum, name) => sum + (parseFloat(cs.getPropertyValue(name)) || 0), 0);
  return { footnotes, heights, sepSpace };
}

// How far draft view's list pushes each endnote down: the footnotes above it and their line,
// which print layout has at the pages' feet.
function pushedByFootnotes(section: HTMLElement, scale: number): Map<HTMLElement, number> | null {
  const notes = Array.from(section.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('note'));
  if (!notes.some((el) => getComputedStyle(el).getPropertyValue('--page-foot'))) return null;
  const out = new Map<HTMLElement, number>();
  const above = section.previousElementSibling;
  let margin = above ? parseFloat(getComputedStyle(above).marginBottom) || 0 : 0;
  let bottom = section.getBoundingClientRect().top / scale - margin;
  for (const el of notes) {
    const cs = getComputedStyle(el);
    if (cs.getPropertyValue('--page-foot') || !el.getClientRects().length) continue;
    const box = el.getBoundingClientRect(), top = bottom + Math.max(margin, parseFloat(cs.marginTop) || 0);
    out.set(el, box.top / scale - top);
    bottom = top + box.height / scale;
    margin = parseFloat(cs.marginBottom) || 0;
  }
  return out;
}

const layingOut = new WeakMap<EditorView, () => boolean>();
// True while a pass runs or is due next frame; one merely queued behind typing is not.
export function isLayingOut(view: EditorView): boolean {
  return layingOut.get(view)?.() ?? false;
}

export function getPageBreakDebug(view: EditorView): PageBreakDebugSnapshot | null {
  return debugAccessors.get(view)?.() ?? null;
}

// A4 page layout constants (px @96dpi). Page height (orientation-dependent) and
// margins (user-adjustable) are read per pass from live CSS vars; the values below
// are only portrait fallbacks.
const PAGE_HEIGHT = 1123;
export const PAGE_GAP = 20;
const DEFAULT_MARGIN_TOP = 96;
const DEFAULT_MARGIN_BOTTOM = 96;

// How far a section's header and footer reach into a page, as
// [topFirst, topRest, bottomFirst, bottomRest] px, the same four again for left pages
// where those show other zones: what its body text has to clear on
// its own first page and on every later one. Editor.svelte measures them per section.
export type Band = [number, number, number, number] | [number, number, number, number, number, number, number, number];
export const isBand = (g: number[]): g is Band => (g.length === 4 || g.length === 8) && g.every(Number.isFinite);
/** `band` for a section with no first page of its own: every page takes the later ones' reaches. */
export const laterBand = (band: Band): Band => band.map((_, i) => band[i | 1]) as Band;
/** What of `band` a section's first page or a later one takes, `left` where its number is even. */
export function bandReach(band: Band, first: boolean, left: boolean): [number, number] {
  const at = (first ? 0 : 1) + (left && band.length === 8 ? 4 : 0);
  return [band[at]!, band[at + 2]!];
}
const DEFAULT_BAND: Band = [DEFAULT_MARGIN_TOP, DEFAULT_MARGIN_TOP, DEFAULT_MARGIN_BOTTOM, DEFAULT_MARGIN_BOTTOM];
// Word/LibreOffice widow-orphan control: a page break never leaves fewer than this
// many lines of a paragraph behind, nor carries fewer than this many over. On by
// default in both (OOXML `w:widowControl`); a block turns it off (`data-widow-control`).
const MIN_KEPT_LINES = 2;
// How far a text line may reach past the page end and still fit: whole-px spacers land a
// page's first block up to half a px off its top, and line pitches snap to 1/64 px.
const LINE_FIT_SLACK_PX = 0.5;

export type VMargins = {
  top: number;
  bottom: number;
  contentHeight: number;
  pageHeight: number;
  cycle: number;
  // The page grid of the last pagination pass (Editor.svelte publishes its runs), so
  // every consumer resolves a page number against the same one.
  grid: PageGrid;
};

// Reads vertical page margins + page height (px) from the --user-* props the Layout
// panel writes (document-px, pairing directly with offsetTop below); side margins
// are ignored (they affect line wrapping, not pagination). Shared with columnsFlow.ts.
export function readVerticalMargins(dom: HTMLElement): VMargins {
  const cs = getComputedStyle(dom);
  // Header/footer-aware effective margins (Editor.svelte): equal the raw page margins
  // unless a header/footer grows past them, in which case the content area shrinks so
  // body text starts below the header / ends above the footer.
  const topEff = parseFloat(cs.getPropertyValue('--pb-content-top-rest'));
  const top = Number.isFinite(topEff) ? topEff : parseFloat(cs.getPropertyValue('--user-margin-top'));
  const bottomEff = parseFloat(cs.getPropertyValue('--pb-content-bottom-rest'));
  const bottom = Number.isFinite(bottomEff) ? bottomEff : parseFloat(cs.getPropertyValue('--user-margin-bottom'));
  const ph = parseFloat(cs.getPropertyValue('--user-page-height'));
  const mt = Number.isFinite(top) ? top : DEFAULT_MARGIN_TOP;
  const mb = Number.isFinite(bottom) ? bottom : DEFAULT_MARGIN_BOTTOM;
  const pageHeight = Number.isFinite(ph) ? ph : PAGE_HEIGHT;
  // Page 1's own zones may reach further than the others', and both pairs here are
  // section 1's — every later section carries its own in the grid's runs.
  const topFirst = parseFloat(cs.getPropertyValue('--pb-content-top-first'));
  const bottomFirst = parseFloat(cs.getPropertyValue('--pb-content-bottom-first'));
  const base: Band = [Number.isFinite(topFirst) ? topFirst : mt, mt,
    Number.isFinite(bottomFirst) ? bottomFirst : mb, mb];
  return {
    top: mt,
    bottom: mb,
    contentHeight: pageHeight - mt - mb,
    pageHeight,
    cycle: pageHeight + PAGE_GAP,
    grid: gridFromRuns(dom.ownerDocument.documentElement.dataset.pbPageRuns ?? '', pageHeight, base, cs.getPropertyValue('--pb-page-reach')),
  };
}

// The height of each section's paper and of its text area on its first page and those after it,
// off the lists Editor.svelte publishes; a section past a list takes its last.
export function sectionHeights(cs: CSSStyleDeclaration, vm: VMargins): { paper: (i: number) => number; text: (i: number, first?: boolean) => number } {
  const papers = cs.getPropertyValue('--pb-section-page').split(',').map(Number);
  const reach = cs.getPropertyValue('--pb-section-reach').split(',').map((g) => g.split('|').map(Number)).filter(isBand);
  const paper = (i: number) => {
    const h = papers[Math.min(i, papers.length - 1)];
    return Number.isFinite(h) && h > 0 ? h : vm.pageHeight;
  };
  // Of a right and a left page that differ, the one with less room.
  const taken = (i: number, first: boolean) => {
    const r = reach[Math.min(i, reach.length - 1)];
    return r ? Math.max(...[false, true].map((left) => bandReach(r, first, left).reduce((a, b) => a + b))) : vm.top + vm.bottom;
  };
  return { paper, text: (i, first = false) => paper(i) - taken(i, first) };
}

// Whether a top-level element opens a section, a table by the mark on it.
const opensSectionAt = (block: Element) => !!(sectionOpenerEl(block as HTMLElement) || block.querySelector(':scope > table[data-section-break="true"]'));

// The section a footnote's anchor stands in.
function sectionOfNote(dom: HTMLElement, id: string): number {
  const ref = dom.querySelector(`.note-ref[data-note-ref="${CSS.escape(id)}"]`);
  let section = 0;
  for (const block of ref ? dom.children : []) {
    if (opensSectionAt(block)) section++;
    if (block.contains(ref)) break;
  }
  return section;
}

// Cuts every frame taller than its section's text area off there, as both word processors do:
// no page holds more of it, and it would run through the gap onto the next one's text. A box
// over the text has the whole sheet.
export function cutTallFrames(view: EditorView, vm: VMargins, paged = true): void {
  const dom = view.dom as HTMLElement;
  let heights: ReturnType<typeof sectionHeights> | null = null;
  let block: Element | null = null, section = 0, opens = false;
  const px = (v: string) => parseFloat(v) || 0;
  for (const f of dom.querySelectorAll<HTMLElement>('.image-node, .textbox-node')) {
    const cut = f.dataset.frameCut !== undefined;
    // No section's page is shorter than this: most frames need no look at theirs.
    if (!cut && px(f.style.height) < MIN_CUT_PX) continue;
    if (f.parentElement!.closest('.image-node, .textbox-node')) continue;
    const box = f.classList.contains('textbox-node'), free = f.dataset.wrap === 'through';
    if (free && !box) continue;
    const cs = getComputedStyle(f), cell = f.closest('td, th');
    heights ??= sectionHeights(getComputedStyle(dom), vm);
    while (!block?.contains(f)) {
      block = block ? block.nextElementSibling : dom.firstElementChild;
      if (!block) return;
      // The block a section opens with stands on its first page, whose zones may leave more or less.
      opens = opensSectionAt(block);
      if (opens) section++;
      else opens = block === view.nodeDOM(0);
    }
    let cap = paged ? (free ? heights.paper(section) : heights.text(section, opens)) : Infinity;
    if (cell) { const c = getComputedStyle(cell); cap -= px(c.paddingTop) + px(c.paddingBottom) + px(c.borderTopWidth) + px(c.borderBottomWidth); }
    // Beside text on its line, what that hangs below the frame's foot; else its own distances.
    if (!f.dataset.wrap && !f.classList.contains('image-line')) cap -= 0.3 * px(cs.fontSize);
    else if (!free) cap -= Math.max(0, px(cs.marginTop)) + Math.max(0, px(cs.marginBottom));
    cap = Math.floor(cap);
    const rotor = f.querySelector<HTMLElement>(':scope > .textbox-rotor'), text = f.querySelector<HTMLElement>('.textbox-content');
    if (cut && paged) f.style.setProperty('--frame-cap', `${cap}px`);
    const tall = !paged ? false : box ? px(rotor!.style.minHeight || rotor!.style.height) > cap || (cut ? text!.scrollHeight > text!.clientHeight + 1 : px(f.style.height) > cap)
      : px(f.style.height) > cap;
    if (tall === cut) continue;
    if (tall) {
      f.dataset.frameCut = '';
      f.style.setProperty('--frame-cap', `${cap}px`);
      f.style.setProperty('--frame-mid', `${px(f.style.height) / 2}px`);
      if (box) f.style.height = `${cap}px`;
    } else {
      delete f.dataset.frameCut;
      f.style.removeProperty('--frame-cap');
      if (box) f.style.height = `${rotor!.offsetHeight}px`;
    }
  }
}

// The content band of the page a document-px y falls on: where its body text may begin,
// where it must end, and what is left between the two. Everything that places itself
// against a page reads it here, so no consumer assumes a uniform page.
export function bandAt(vm: VMargins, y: number): { start: number; end: number; height: number } {
  const page = vm.grid.pageAt(y);
  const start = vm.grid.contentTopOf(page);
  const end = vm.grid.contentBottomOf(page);
  return { start, end, height: end - start };
}

// Rows a cell spans move as one: that cell is a single box, so a break between them
// would stretch it across the gap instead of splitting it. Returns each row's group
// leader; a group too tall for a page cannot be kept whole and leads itself. The
// `headerRows` a table repeats go with the row after them, as LibreOffice never leaves
// them alone at a page foot — their copy would open the next page above the same row.
// `notes`: the room at the page foot that the footnotes anchored in rows i to j take.
export function rowSpanGroups(
  rows: { spans: number[]; top: number; height: number }[], contentHeight: number, headerRows = 0,
  notes: (i: number, j: number) => number = () => 0,
): number[] {
  const leader = rows.map((_, i) => i);
  for (let i = 0; i < rows.length; ) {
    let end = i === 0 ? Math.min(rows.length - 1, headerRows) : i;
    for (let j = i; j <= end; j++) {
      for (const span of rows[j].spans) {
        if (span > 1) end = Math.min(rows.length - 1, Math.max(end, j + span - 1));
      }
    }
    const height = rows[end].top + rows[end].height - rows[i].top;
    if (end > i && height <= contentHeight && height + notes(i, end) <= contentHeight) {
      for (let j = i; j <= end; j++) leader[j] = i;
    }
    i = end + 1;
  }
  return leader;
}

// The pages the rows a cell spans are cut on, each with where the cell's text ends there:
// above its padding at the foot of its last row on that page. A page a row breaks over has no
// cut, the cell running on beside it to the page's end. `end`: that foot below its last row.
function spanCuts(
  cell: HTMLElement, rows: HTMLElement[], rowsAt: Map<HTMLElement, { top: number; bottom: number }>, grid: { pageAt(y: number): number },
): { cuts: Map<number, number>; end: number } {
  const cuts = new Map<number, number>();
  const placed = rows.map((r) => rowsAt.get(r)).filter((r) => r !== undefined);
  if (!placed.length) return { cuts, end: Infinity };
  const lastPage = grid.pageAt(placed[placed.length - 1].top);
  const cs = getComputedStyle(cell);
  const foot = (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0) / (cs.borderCollapse === 'collapse' ? 2 : 1);
  const open = new Set<number>();
  for (const r of placed) {
    const from = grid.pageAt(r.top);
    for (let q = from; q < grid.pageAt(r.bottom - 0.5); q++) open.add(q);
    if (from < lastPage) cuts.set(from, Math.max(cuts.get(from) ?? -Infinity, r.bottom - foot));
  }
  for (const q of open) cuts.delete(q);
  return { cuts, end: placed[placed.length - 1].bottom - foot };
}

// The cells whose row span a spacer row before the row at each position falls inside, with
// how many fall there: the spacer is a row of the DOM table, so their rowspan has to count it.
export function spacersInSpans(doc: PMNode, rowPositions: Iterable<number>): Map<number, number> {
  const found = new Map<number, number>();
  for (const pos of rowPositions) {
    const $pos = doc.resolve(pos);
    if ($pos.parent.type.spec.tableRole !== 'table') continue;
    const at = $pos.index();
    let rowPos = $pos.start();
    $pos.parent.forEach((row, _, r) => {
      if (r < at) row.forEach((cell, off) => {
        if (r + (Number(cell.attrs.rowspan) || 1) > at) found.set(rowPos + 1 + off, (found.get(rowPos + 1 + off) ?? 0) + 1);
      });
      rowPos += row.nodeSize;
    });
  }
  return found;
}

// A decoration taken off a cell takes the attributes it set with it, the model's own `rowspan` too:
// each view's cells that a break lengthened, given theirs back once it is gone.
const cutSpans = new WeakMap<EditorView, Set<HTMLElement>>();
function restoreSpans(view: EditorView, cut: boolean) {
  if (view.composing) return; // The composition's end updates the view once more.
  const lost = [...cutSpans.get(view) ?? []].filter((cell) => cell.isConnected && !cell.dataset.rowspan);
  if (lost.length) {
    const { domObserver } = view as unknown as { domObserver: { stop(): void; start(): void } };
    domObserver.stop();
    for (const cell of lost) {
      const span = Number((cell as HTMLElement & { pmViewDesc?: { node?: PMNode } }).pmViewDesc?.node?.attrs.rowspan) || 1;
      if (span > 1) cell.setAttribute('rowspan', String(span));
    }
    domObserver.start();
  }
  if (cut) cutSpans.set(view, new Set(view.dom.querySelectorAll<HTMLElement>('[data-rowspan]')));
  else cutSpans.delete(view);
}

// "fromPage|height|left|topFirst|topRest|bottomFirst|bottomRest,…" — the runs the last
// pass reported (Editor.svelte publishes them). `left` is where the page sits in the
// sheet .paper reserves, which is the widest section's: a narrower page is centred in
// it, so anything placed from a page corner has to start there rather than at the sheet
// edge. The four reaches are the section's own; a run without them takes `base`.
export function gridFromRuns(raw: string, pageHeight: number, base: Band = DEFAULT_BAND, own = ''): PageGrid {
  const grid = new PageGrid(pageHeight, 0, base);
  for (const [page, reach] of pageReaches(own)) grid.setReach(page, reach);
  for (const part of raw.split(',')) {
    const [from, height, left, ...rest] = part.split('|').map(Number);
    const reach = rest.slice(0, rest.length > 4 ? 8 : 4), ahead = rest[8] ?? 0;
    if (Number.isFinite(from) && Number.isFinite(height) && from >= 1 && height > 0) {
      grid.setFrom(from, height, Number.isFinite(left) ? left : 0, isBand(reach) ? reach : base, ahead);
    }
  }
  return grid;
}

// "page|top|bottom,…": the pages whose own zones reach further or less far than their
// section's, since a page field's text makes a zone a line taller or shorter there.
function pageReaches(raw: string): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>();
  for (const part of raw.split(',')) {
    const [page, top, bottom] = part.split('|').map(Number);
    if (page >= 1 && Number.isFinite(top) && Number.isFinite(bottom)) out.set(page, [top, bottom]);
  }
  return out;
}

// The rendered page grid. A page's top is the sum of the pages above it, so a section
// on its own paper (a landscape page amid portrait ones) shifts every page below it —
// the uniform document is just the one-run case. Heights are stored as runs, "every
// page from here on is this tall", so both lookups cost one pass over the sections.
// Whether the table a leaf sits in draws any cell border — a borderless one has no
// edges for a page-break band to close and reopen.
function tableDrawsBorders(el: HTMLElement): boolean {
  const cell = el.closest('table')?.querySelector('td, th');
  if (!cell) return false;
  const cs = getComputedStyle(cell);
  return (['Top', 'Right', 'Bottom', 'Left'] as const).some((side) =>
    cs.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none' && parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0);
}

export class PageGrid {
  private runs: { from: number; height: number; left: number; band: Band; ahead: number }[];
  private own = new Map<number, [number, number]>();

  constructor(baseHeight: number, baseLeft = 0, baseBand: Band = DEFAULT_BAND, ahead = 0) {
    this.runs = [{ from: 1, height: baseHeight, left: baseLeft, band: baseBand, ahead }];
  }

  /** Every page from `page` on is `height` tall, until a later section says otherwise. `ahead`:
   *  how far its printed numbers run ahead of the page's place, which makes a page a left one. */
  setFrom(page: number, height: number, left = 0, band: Band = this.runs[0].band, ahead = 0): void {
    while (this.runs.length > 1 && this.runs[this.runs.length - 1].from >= page) this.runs.pop();
    const last = this.runs[this.runs.length - 1];
    if (last.from === page) Object.assign(last, { height, left, band, ahead });
    else if (last.height !== height || last.left !== left || last.ahead !== ahead || last.band.length !== band.length
      || band.some((v, i) => v !== last.band[i] || (i % 2 === 0 && v !== band[i + 1]))) {
      this.runs.push({ from: Math.max(1, page), height, left, band, ahead });
    }
  }

  /** `page`'s own top and bottom reach, where they differ from its section's. */
  setReach(page: number, reach: [number, number]): void {
    this.own.set(page, reach);
  }

  /** How far the zones reach into `page` from its top and its bottom edge. */
  reachOf(page: number): [number, number] {
    return this.own.get(page) ?? this.sectionReachOf(page);
  }

  /** The same as `page`'s section has it for a page of its side. */
  sectionReachOf(page: number): [number, number] {
    const run = this.runAt(page);
    return bandReach(run.band, page === run.from, isLeftPage(page + run.ahead));
  }

  /** The run governing `page` — its section's paper and reaches. */
  private runAt(page: number) {
    let run = this.runs[0];
    for (const r of this.runs) if (r.from <= page) run = r;
    return run;
  }

  heightOf(page: number): number {
    return this.runAt(page).height;
  }

  /** Where the page's own left edge sits in the sheet — 0 where it fills it. */
  leftOf(page: number): number {
    return this.runAt(page).left;
  }

  /** Where body text may start on `page`: a run's first page keeps its section's "first"
   *  reach, every later one the "rest" reach — so a taller header shortens its own pages. */
  contentTopOf(page: number): number {
    return this.topOf(page) + this.reachOf(page)[0];
  }

  /** Where it must end, above the footer's own reach. */
  contentBottomOf(page: number): number {
    return this.topOf(page) + this.heightOf(page) - this.reachOf(page)[1];
  }

  /** Top of `page` in document px — the pages above it plus a gap each. */
  topOf(page: number): number {
    let top = 0;
    for (let i = 0; i < this.runs.length; i++) {
      const from = this.runs[i].from;
      if (from >= page) break;
      const until = Math.min(this.runs[i + 1]?.from ?? page, page);
      top += (until - from) * (this.runs[i].height + PAGE_GAP);
    }
    return top;
  }

  bottomOf(page: number): number {
    return this.topOf(page) + this.heightOf(page);
  }

  /** The page a document-px y falls on (its gap counts to the page above it). */
  pageAt(y: number): number {
    let page = 1;
    let top = 0;
    for (let i = 0; i < this.runs.length; i++) {
      const step = this.runs[i].height + PAGE_GAP;
      const pages = this.runs[i + 1] ? this.runs[i + 1].from - this.runs[i].from : Infinity;
      const spanned = Math.floor((y - top) / step);
      if (spanned < pages) return Math.max(1, page + Math.max(0, spanned));
      page += pages;
      top += pages * step;
    }
    return page;
  }

  /** One box per page, for the layers that paint them. */
  boxes(count: number): { top: number; height: number }[] {
    const out: { top: number; height: number }[] = [];
    let top = 0;
    for (let p = 1; p <= count; p++) {
      const height = this.heightOf(p);
      out.push({ top, height });
      top += height + PAGE_GAP;
    }
    return out;
  }
}

/** The leading a spacing above single puts below a block's last line (px), which may hang past
 *  the page end: editor.css draws the block up by half of it (`top`). A padding or border at
 *  the bottom holds it inside the block. */
export function leadingBelow(el: HTMLElement, cs = getComputedStyle(el)): number {
  // A fixed height or a factor below single moves the glyphs in the line and has no leading.
  const lift = cs.position === 'relative' && cs.getPropertyValue('--line-shrink') !== '1' ? -parseFloat(cs.top) || 0 : 0;
  return lift > 0 && parseFloat(cs.paddingBottom) < 0.5 && parseFloat(cs.borderBottomWidth) < 0.5 ? 2 * lift : 0;
}

// Rendered page of an element: its offsetTop within the editor DOM (summed up the
// offsetParent chain, spacers included) resolved against the page grid. The TOC and
// every cross-reference resolve their page numbers with it.
export function pageOfElement(view: EditorView, el: HTMLElement, grid: PageGrid): number {
  return grid.pageAt(topInEditor(view, el));
}

// The page the block holding `pos` starts on, in a laid-out view.
export function pageOfPos(view: EditorView, pos: number): number {
  const at = view.state.doc.resolve(pos), el = at.depth ? view.nodeDOM(at.before()) : null;
  return el instanceof HTMLElement ? pageOfElement(view, el, readVerticalMargins(view.dom as HTMLElement).grid) : 1;
}

// The page the character or the inline object at `pos` stands on: a paragraph may go over several.
export function pageOfText(view: EditorView, pos: number, grid: PageGrid): number | null {
  const at = view.nodeDOM(pos), dom = view.dom as HTMLElement;
  const range = dom.ownerDocument.createRange();
  if (at?.nodeType === 3) { range.setStart(at, 0); range.setEnd(at, Math.min(1, (at as Text).length)); } else if (at) range.selectNode(at);
  const rect = Array.from(range.getClientRects()).find((r) => r.height > 0);
  if (!rect) return null;
  return grid.pageAt(((rect.top + rect.bottom) / 2 - dom.getBoundingClientRect().top) / drawnZoom(dom) - dom.clientTop);
}

// The page each top-level block starts on, or undefined without a page layout (web view,
// a view not yet painted): what a DOCX save anchors a page's frames by.
export function blockPages(view: EditorView): number[] | undefined {
  const { grid } = readVerticalMargins(view.dom as HTMLElement);
  if (!(grid.heightOf(1) > 0)) return undefined;
  const pages: number[] = [];
  view.state.doc.forEach((_, pos) => {
    const el = view.nodeDOM(pos);
    pages.push(el instanceof HTMLElement && el.offsetParent ? pageOfElement(view, el, grid) : pages[pages.length - 1] ?? 1);
  });
  return pages;
}

// An element's top in document px from the editor's own top — spacers included, since
// they sit in the flow above it.
export function topInEditor(view: EditorView, el: HTMLElement): number {
  return offsetIn(view.dom as HTMLElement, el, 'offsetTop');
}

// Its left, likewise — the same chain, so a frame reads both in one pass.
export function leftInEditor(view: EditorView, el: HTMLElement): number {
  return offsetIn(view.dom as HTMLElement, el, 'offsetLeft');
}

// offsetTop/offsetHeight round to whole px, which decides a line ending a hair above the
// page end; the rect keeps the fraction, unless a transform moved the box off its layout.
const subPixel = (whole: number, exact: number) => (Math.abs(exact - whole) < 2 ? exact : whole);

// A header/footer zone's editor is not positioned, so the chain passes it by: both
// chains then run to the root, and the editor's own offset comes off.
function offsetIn(tiptap: HTMLElement, el: HTMLElement, key: 'offsetTop' | 'offsetLeft'): number {
  let at = 0;
  let n: HTMLElement | null = el;
  for (; n && n !== tiptap; n = n.offsetParent as HTMLElement | null) at += n[key];
  if (n) return at;
  for (n = tiptap; n; n = n.offsetParent as HTMLElement | null) at -= n[key];
  return at;
}

// A run-through frame the file places against the page, not against its anchor (Word's
// positionH/V relativeFrom="page"): x counts from the text column, y from the top of the
// page the anchor lands on. Both are written as margins off the frame's static position,
// which is where the anchor character sits — so each is measured, not assumed.
// An absolute frame's static x is its anchor's in the anchor's writing direction: in a
// right-to-left paragraph its right edge sits there and margin-left moves nothing, so the
// shift goes into margin-right instead (negative to move right). Both measure the static
// left — where it shows less the margin that moves it — and write that margin.
const rtlAnchor = (el: HTMLElement) => getComputedStyle(el.parentElement ?? el).direction === 'rtl';
// With its fraction: a centred or right-aligned anchor stands between whole pixels, which
// offsetLeft rounds away, and the frame would move by up to a pixel with each alignment.
function exactLeft(view: EditorView, el: HTMLElement): number {
  const dom = view.dom as HTMLElement, box = dom.getBoundingClientRect();
  const scale = box.width / dom.offsetWidth || 1;
  return subPixel(leftInEditor(view, el), (el.getBoundingClientRect().left - box.left - dom.clientLeft) / scale);
}
// Whole layout units (1/64 px), so a pass measuring the same place writes the same value.
// A footnote anchored in a later cell of a row that breaks, and the page it landed on.
interface RowNote { id: string; rows: HTMLElement[]; cell: number; page: number; parts?: Map<number, number> }

// Where a leaf's text ends, spacers taken out.
const footOf = (leaf: Leaf): number => leaf.naturalTop + leaf.naturalHeight;
const layoutUnits = (px: number) => Math.round(px * 64) / 64;
function staticLeft(view: EditorView, el: HTMLElement): number {
  return exactLeft(view, el) - (rtlAnchor(el) ? -(parseFloat(el.style.marginRight) || 0) : parseFloat(el.style.marginLeft) || 0);
}
function shiftX(el: HTMLElement, px: number): void {
  if (rtlAnchor(el)) { el.style.marginRight = `${-px}px`; el.style.marginLeft = '0px'; } else el.style.marginLeft = `${px}px`;
}

// The group's box a frame is a member of, a mark's element (a link, a tracked insertion)
// between the two or not: it stands at its offsets from the group's corner (frameGroup.ts).
export function memberOf(el: Element): HTMLElement | null {
  const box = el.parentElement?.closest<HTMLElement>('.frame-members, .textbox-node');
  return box?.classList.contains('frame-members') ? box : null;
}

export function placeFromPage(view: EditorView, el: HTMLElement, grid?: PageGrid): void {
  pagePlace(view, el, unpushedTops([[view, el]]), grid)?.();
}

// Each frame's page offset as last placed, and how far below its line that put it.
const pagePlaced = new WeakMap<HTMLElement, { y: number; down: number }>();

// Measures first and returns the write. A run-through frame is out of the flow, so its
// static position is where it shows less its own margins, and no write moves another's.
function pagePlace(view: EditorView, el: HTMLElement, unpushed: Map<HTMLElement, Unpushed>, grid?: PageGrid): (() => void) | void {
  // A header/footer zone has no page grid of its own: its layer places the frame by CSS.
  if ((view.dom as HTMLElement).closest('.hf-zone')) return;
  if (memberOf(el)) return;
  const g = grid ?? readVerticalMargins(view.dom as HTMLElement).grid;
  const held = unpushed.get(el);
  const top = held?.top ?? topInEditor(view, el) - (parseFloat(el.style.marginTop) || 0);
  const left = held?.left ?? staticLeft(view, el);
  const column = columnLeft(view, el);
  // One set against the body text counts from where that page's body begins.
  const page = g.pageAt(top);
  const from = el.dataset.fromBody != null ? g.contentTopOf(page) : g.topOf(page);
  const y = (Number(el.dataset.pageY) || 0) + noteShift(el, bodyShift(el, g, page)), flat = isPageless(view);
  if (flat && !el.getClientRects().length) return;
  // Without pages a frame keeps the way from its line that the pages gave it. One they never
  // placed stands by the grid on the first page, though never above its line, further down at it.
  const last = flat ? pagePlaced.get(el) : null, counted = Math.round(from + y - top);
  const down = last ? last.down + Math.round(y - last.y) : !flat || (page === 1 && isDraft(view)) ? counted : page === 1 ? Math.max(0, counted) : 0;
  pagePlaced.set(el, { y, down });
  const shift = layoutUnits(column - mirrorShift(el) + (xFromColumn(el, Number(el.dataset.pageX) || 0, held?.column) ?? acrossColumn(view, el) ?? (Number(el.dataset.pageX) || 0)) - left);
  return () => moveFrame(view, el, shift, down, held);
}

// Any other run-through frame counts from its anchor paragraph wherever the anchor stands
// in the text, as both file formats do: y from the block's top, x from the column (a
// table cell's, a text box's), and without an x from the block's own text edge.
export function placeInColumn(view: EditorView, el: HTMLElement): void {
  if (together) together.push([view, el]);
  else columnPlace(view, el, unpushedTops([[view, el]]), () => readVerticalMargins(view.dom as HTMLElement).grid)?.();
}

// Inside `run` a frame placed in its column only queues, and all of them are placed as
// `run` ends — a resize observer refitting a page of boxes at once lays it out once.
let together: [EditorView, HTMLElement][] | null = null;
export function placeTogether(run: () => void): void {
  if (together) return run();
  together = [];
  try {
    run();
  } finally {
    const frames = together;
    together = null;
    placeFrames(frames);
  }
}

// Moves a run-through frame `down` and `shift` px from its static place. In columns down by a
// transform: a margin past the column's foot, or above its top, takes it to another column.
function moveFrame(view: EditorView, el: HTMLElement, shift: number, down: number, held?: Unpushed): void {
  const lift = !!held && transformsFlow();
  if (lift && leavesColumn(view, el, held.top + down) && liftOut(view, el, held.left + shift, held.top + down)) return;
  shiftX(el, shift);
  el.style.marginTop = held && !lift ? '0px' : `${down}px`;
  el.style.transform = held && !lift && down ? `translateY(${down}px)` : '';
}

// Whether a transform moves a box along the columns' flow, into the next one (WebKit, probed).
let flowMoves: boolean | undefined;
function transformsFlow(): boolean {
  if (flowMoves !== undefined) return flowMoves;
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;width:200px;height:40px;column-count:2;column-gap:0;column-fill:auto';
  box.innerHTML = '<p style="position:relative;margin:0;height:20px"><i style="position:absolute;width:10px;height:10px;transform:translateY(60px)"></i></p>';
  document.body.append(box);
  flowMoves = box.querySelector('i')!.getBoundingClientRect().left > box.getBoundingClientRect().left + 50;
  box.remove();
  return flowMoves;
}

function leavesColumn(view: EditorView, el: HTMLElement, y: number): boolean {
  const box = el.parentElement!.closest<HTMLElement>('[style*="column-count"]')!, top = topInEditor(view, box);
  return y < top || y + el.offsetHeight > top + box.offsetHeight;
}

// There the frame stands on the editor instead, its paragraph no longer its containing block
// (`data-off-column`, editor.css), at `x`/`y` px. False inside a box that holds it.
function liftOut(view: EditorView, el: HTMLElement, x: number, y: number): boolean {
  el.dataset.offColumn = '';
  if (el.offsetParent !== view.dom) { delete el.dataset.offColumn; return false; }
  Object.assign(el.style, { margin: '0px', transform: '', left: `${x}px`, top: `${y}px` });
  return true;
}
export function setDown(el: HTMLElement): void {
  if (el.dataset.offColumn == null) return;
  delete el.dataset.offColumn;
  el.style.left = el.style.top = '';
}

// Where the frames in columns stand without their margins. All at once: they are out of the
// flow, and a write between two reads lays the document out again.
const inColumns = (el: HTMLElement) => !!el.parentElement?.closest('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, .note')?.closest('[style*="column-count"]');
// `column` is the one it stands in, for a frame whose x its file counts from there.
type Unpushed = { top: number; left: number; column: DrawnColumn | null };
function unpushedTops(frames: [EditorView, HTMLElement][]): Map<HTMLElement, Unpushed> {
  const held = frames.filter(([, el]) => el.isConnected && (el.dataset.columnY != null || el.dataset.pageY != null) && inColumns(el));
  for (const [, el] of held) { setDown(el); el.style.marginTop = '0px'; }
  const tops = new Map(held.map(([view, el]) => [el, { top: topInEditor(view, el), left: staticLeft(view, el), column: el.dataset.xFrom === 'column' ? drawnColumn(view, el) : null }]));
  return tops;
}

// The column a frame's static place or a float's line stands in, as the browser draws it: px
// from the text area's left edge.
export type DrawnColumn = { left: number; width: number };
export function drawnColumn(view: EditorView, el: HTMLElement): DrawnColumn | null {
  const box = el.parentElement?.closest<HTMLElement>('td, th, .textbox-content') ? null : el.parentElement?.closest<HTMLElement>('[style*="column-count"]');
  if (!box) return null;
  const cs = getComputedStyle(box), n = parseInt(cs.columnCount, 10) || 1, gap = parseFloat(cs.columnGap) || 0;
  const zoom = drawnZoom(view.dom as HTMLElement), dom = (view.dom as HTMLElement).getBoundingClientRect();
  const inset = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), start = box.getBoundingClientRect().left / zoom + inset;
  const width = (box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - gap * (n - 1)) / n;
  const rtl = el.style.position === 'absolute' && rtlAnchor(el);
  const x = el.getBoundingClientRect().left / zoom + (rtl ? el.offsetWidth + (parseFloat(el.style.marginRight) || 0) : -(parseFloat(el.style.marginLeft) || 0) - (parseFloat(el.style.left) || 0));
  const i = Math.max(0, Math.min(n - 1, Math.floor((x - start + gap / 2) / (width + gap))));
  return { left: start + i * (width + gap) - dom.left / zoom - (view.dom as HTMLElement).clientLeft - columnLeft(view, el), width };
}

// The x (px, from the text area) of a run-through frame its file places in its column, noting
// how far it lies from the frame's own offset, which a move goes on from (freeDragX).
function xFromColumn(el: HTMLElement, own: number, column: DrawnColumn | null | undefined): number | null {
  const share = el.dataset.xShare;
  delete el.dataset.xShift;
  if (el.dataset.xFrom == null || !inColumns(el)) return null;
  const x = el.dataset.xFrom === 'column' ? (column?.left ?? 0) + (share != null && column ? (column.width - el.offsetWidth) * Number(share) : own)
    : share === '0' ? 0 : null;
  if (x != null) el.dataset.xShift = String(x - own);
  return x;
}

function columnPlace(view: EditorView, el: HTMLElement, unpushed: Map<HTMLElement, Unpushed>, gridOf: () => PageGrid): (() => void) | void {
  // A note is a textblock of its own, so a picture in one is anchored to it.
  const blockOf = (e: HTMLElement) => e.parentElement?.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, .note');
  const block = blockOf(el);
  if (!el.isConnected || !block || el.dataset.columnY == null || memberOf(el)) return;
  const side = el.dataset.columnSide, cs = getComputedStyle(block);
  const held = unpushed.get(el), left = held?.left ?? staticLeft(view, el);
  const flush = !inColumns(el) || el.dataset.xFrom === 'column' && el.dataset.xShare === '0' && el.dataset.columnX == null;
  const noted = flush ? null : xFromColumn(el, Number(el.dataset.columnX) || 0, held?.column);
  const x = noted ?? acrossColumn(view, el) ?? (Number(el.dataset.columnX) || 0);
  // A dissolved in-line group's member counts from the frame holding the group's box.
  const carrier = el.dataset.fromCarrier == null ? null : Array.from(block.querySelectorAll<HTMLElement>('.image-node, .textbox-node'))
    .find((c) => !c.dataset.wrap && blockOf(c) === block && (el.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING));
  const edge = carrier ? leftInEditor(view, carrier) : noted != null || side || el.dataset.columnX != null ? frameColumn(view, el) : leftInEditor(view, block) + (parseFloat(cs.paddingLeft) || 0);
  const shift = layoutUnits(edge - mirrorShift(el) + x - left);
  // A block over several columns spans them with its box, so there the frame keeps its anchor's y.
  if (held && block.getClientRects().length > 1) return () => moveFrame(view, el, shift, Number(el.dataset.columnY), held);
  const top = held ? held.top : topInEditor(view, el) - (parseFloat(el.style.marginTop) || 0);
  // The block's flow top, its space above included (bandRise; a line spacing's paint shift
  // comes off); on a later page of the block, the top of the part the anchor stands in.
  let from = topInEditor(view, block) - bandRise(block) - lineShift(block, cs);
  if (carrier) from = topInEditor(view, carrier);
  else for (const sp of Array.from(block.querySelectorAll<HTMLElement>('[data-page-break-spacer]'))) {
    if (sp.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) from = topInEditor(view, sp) + sp.offsetHeight;
  }
  // Past the last line of a column its place is already the next one's top.
  if (held && top < from - 1) return () => moveFrame(view, el, shift, Number(el.dataset.columnY), held);
  let y = from + Number(el.dataset.columnY);
  // A box of text that would run off its anchor's sheet moves up to end with it, as in both
  // word processors; a shape without text may bleed off by design.
  if (el.classList.contains('textbox-node') && el.textContent && !isPageless(view) && !(view.dom as HTMLElement).closest('.hf-zone')) {
    const grid = gridOf(), page = grid.pageAt(from);
    if (y < grid.bottomOf(page)) y = Math.max(Math.min(y, grid.topOf(page)), Math.min(y, grid.bottomOf(page) - el.offsetHeight));
  }
  return () => moveFrame(view, el, shift, Math.round(y - top), held);
}

// The x in cm a drag moves a run-through frame, or any of a header or footer, on from: its
// own, or for one placed in its column without an x, the place it shows, since any x the
// drag sets counts from the column and starting from 0 would make the frame jump.
export function freeDragX(view: EditorView, el: HTMLElement, x: unknown): number {
  if (typeof x === 'number' || el.dataset.xShift != null) {
    const own = typeof x === 'number' ? x : 0;
    const px = -(Number(el.dataset.xShift) || 0) + mirrorShift(el) + (el.dataset.sheetX != null ? parseFloat(getComputedStyle(el).getPropertyValue('--hf-mirror')) || 0 : 0);
    return px ? Math.round((own - (px * 2.54) / 96) * 1000) / 1000 : own;
  }
  const own = el.dataset.wrap === 'through' && el.dataset.pageX == null;
  if ((!own && !el.dataset.columnSide) || el.dataset.anchorPage != null) return 0;
  return Math.round(((leftInEditor(view, el) - frameColumn(view, el)) * 2.54 * 1000) / 96) / 1000;
}

// The x (px) of a frame against its column's far edge or in its middle; null at its own x.
function acrossColumn(view: EditorView, el: HTMLElement): number | null {
  const side = el.dataset.columnSide;
  return side ? (frameColumnWidth(view, el) - el.offsetWidth) * (side === 'center' ? 0.5 : 1) : null;
}

function frameColumn(view: EditorView, el: HTMLElement): number {
  const box = el.parentElement?.closest<HTMLElement>('td, th, .textbox-content');
  return box ? leftInEditor(view, box) + (parseFloat(getComputedStyle(box).paddingLeft) || 0) : columnLeft(view, el);
}

// The width of the column frameColumn starts.
function frameColumnWidth(view: EditorView, el: HTMLElement): number {
  const box = el.parentElement?.closest<HTMLElement>('td, th, .textbox-content');
  let block = el;
  while (block.parentElement && block.parentElement !== view.dom) block = block.parentElement;
  const of = box ?? (view.dom as HTMLElement), cs = getComputedStyle(of), sec = getComputedStyle(block);
  const inset = (side: string) => (box ? 0 : parseFloat(sec.getPropertyValue(`--sec-inset-${side}`)) || 0);
  return of.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - inset('left') - inset('right');
}

// The body column's left edge: the page margin, and in a section with margins of its own
// the inset its top-level block carries (descendants clear it, editor.css).
// How far right (px) a left page of mirrored margins has its text, which a frame counted from
// the sheet does not move along with; in a header or footer CSS takes it (HeaderFooterLayer).
function mirrorShift(el: HTMLElement): number {
  if (el.dataset.sheetX == null || el.parentElement?.closest('td, th, .textbox-content')) return 0;
  return parseFloat(getComputedStyle(el).getPropertyValue('--sec-mirror')) || 0;
}

function columnLeft(view: EditorView, el: HTMLElement): number {
  let block = el;
  while (block.parentElement && block.parentElement !== view.dom) block = block.parentElement;
  return (parseFloat(getComputedStyle(view.dom as HTMLElement).paddingLeft) || 0)
    + (parseFloat(getComputedStyle(block).getPropertyValue('--sec-inset-left')) || 0);
}

// How much of the margin that sets a float down the lines may use: all but its own distance above.
export const gapAbove = (el: HTMLElement, gap: number): number => Math.max(0, gap - (Number(el.dataset.gapTop) || 0));

// A side float sunk below its anchor (image.ts): text runs beside the offset down to
// the frame's own gap above it. It may reach over the next float on its side, which
// shiftToOffset then sets at its own x, as LibreOffice lets two frames overlap.
export function sinkSideFloat(el: HTMLElement): void {
  const gap = Number(el.dataset.sinkGap);
  if (!el.isConnected || !(gap > 0)) return;
  el.style.marginTop = `${gap}px`;
  el.style.shapeOutside = `inset(${gapAbove(el, gap)}px 0 0 0) margin-box`;
}

// What text or an earlier frame before a side float or band leaves of its offset
// (`data-rest-y`, px, from its block's top) as its top margin.
export function sinkRest(el: HTMLElement): number {
  const p = el.parentElement!, band = el.dataset.wrap === 'topBottom';
  const line = belowBlock(el, p) - (parseFloat(getComputedStyle(el).marginTop) || 0);
  // Only a band has to clear the line before it; any other frame may stand at its anchor's.
  // A rest near half a pixel would round to either side by turns, each pass asking for another.
  const want = Number(el.dataset.restY) - bandRise(p) - line;
  const rest = Math.max(band ? 6 : want < 0 && hangsFromBand(el) ? want : 0, want), was = parseFloat(el.style.marginTop);
  const gap = Math.abs(rest - was) < 0.75 ? was : Math.round(rest);
  if (!band) el.dataset.sinkGap = String(gap);
  el.style.marginTop = `${gap}px`;
  // Lines run in the room above a band where they fit, between two bands too (probed in
  // LibreOffice); the block after the anchor reaches it where it doesn't clear (editor.css).
  el.style.shapeOutside = gap > 0 ? `inset(${gapAbove(el, gap)}px 0 0 0) margin-box` : '';
  return gap;
}

// The lower edge (viewport) of the lowest earlier band a side frame from `top` to `foot` ends below.
// Hanging from there it hides any line above that band, so `clear` says none fits there.
function bandUnder(el: HTMLElement, top: number, foot: number, s: number): { end: number; clear: boolean } | null {
  const p = el.parentElement!, root = floatContext(el);
  let end = -Infinity, clear = true;
  for (const f of root?.querySelectorAll<HTMLElement>('[data-wrap="topBottom"][style*="clear: both"]') ?? []) {
    if (!(f.compareDocumentPosition(el) & globalThis.Node.DOCUMENT_POSITION_FOLLOWING) || f.contains(el) || floatContext(f) !== root) continue;
    const r = f.getBoundingClientRect(), low = r.bottom + (parseFloat(getComputedStyle(f).marginBottom) || 0) * s;
    if (foot <= r.top || low < end) continue;
    const head = r.top - (Number(f.dataset.gapTop) || 0) * s, cs = getComputedStyle(p);
    const line = (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2) * s;
    clear &&= top >= head - 1 || head - Math.max(end, p.getBoundingClientRect().top) < line;
    end = low;
  }
  return end > -Infinity && foot > end + 1 ? { end, clear } : null;
}

// Where in the viewport a frame's offset sets it, whatever pushes it from there.
const wantedTop = (el: HTMLElement, s: number): number => el.parentElement!.getBoundingClientRect().top
  + (Number(el.dataset.restY ?? 0) - bandRise(el.parentElement!) - lineShift(el.parentElement!)) * s;

// Whether a side frame stands right below such a band: a margin above it that is negative draws it
// at its offset, and the part of it below the band still holds the lines off.
function hangsFromBand(el: HTMLElement): boolean {
  const p = el.parentElement!;
  if (p.closest('.columns-node, [style*="column-count"]')) return false;
  const s = p.getBoundingClientRect().width / (p.offsetWidth || 1) || 1;
  const top = wantedTop(el, s), band = bandUnder(el, top, top + el.offsetHeight * s, s);
  const line = el.getBoundingClientRect().top - (parseFloat(getComputedStyle(el).marginTop) || 0) * s;
  return !!band?.clear && Math.abs(line - band.end) < 1.5;
}

// The same on every pass: the first layout has the blocks before, and their frames, elsewhere.
// Not where a page or column began between the block's top and the frame. True if one moved.
function sinkRests(view: EditorView): boolean {
  let moved = false;
  for (const el of Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>('[data-rest-y]'))) {
    const p = el.parentElement;
    if (!p || p.closest('.columns-node')) continue;
    const spacer = p.querySelector('[data-page-break-spacer]');
    if (spacer && spacer.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) continue;
    const was = el.style.marginTop;
    sinkRest(el);
    if (el.style.marginTop !== was) moved = true;
  }
  return moved;
}

// A side float or band the file places from the page or its body text (image.ts sets its offset
// as `data-page-float`, px): its gap reaches from its static top to that place, on its anchor's page.
// Text before the anchor cannot wrap round it, so it rises only over empty room. True if it moved.
const pageFloats = new WeakMap<HTMLElement, Set<HTMLElement>>();
export function sinkFromPage(view: EditorView, el: HTMLElement, grid?: PageGrid): boolean {
  const dom = view.dom as HTMLElement;
  if (!pageFloats.has(dom)) pageFloats.set(dom, new Set());
  pageFloats.get(dom)!.add(el);
  // Without pages it keeps the place it has, its anchor's line at first.
  if (!dom.contains(el) || isPageless(view)) return false;
  const was = parseFloat(el.style.marginTop) || 0;
  const top = topInEditor(view, el) - was;
  const g = grid ?? readVerticalMargins(dom).grid, page = g.pageAt(top);
  const at = pageFloatTop(el, g, page);
  noteShift(el, bodyShift(el, g, page));
  const beside = at < top && el.style.clear === 'both' ? besideBands(el, at - top) : null;
  const gap = beside ?? Math.round(Math.max(at, at < top ? roomAbove(view, el, top, g, page) : top) - top);
  el.style.marginTop = `${gap}px`;
  el.style.shapeOutside = gap > 0 ? `inset(${gapAbove(el, gap)}px 0 0 0) margin-box` : '';
  return Math.abs(gap - was) >= 1;
}

// The margin that stands a band level with earlier ones it was cleared below, wanted `by` px under
// its place there (negative); null where it would cover one of them or a side frame. The bands it
// passes keep the lines off from its own top on.
function besideBands(el: HTMLElement, by: number): number | null {
  const rotorOf = (f: HTMLElement) => (f.querySelector<HTMLElement>('.image-rotor, .textbox-rotor') ?? f).getBoundingClientRect();
  const root = floatContext(el), r = el.getBoundingClientRect(), s = r.width / (el.offsetWidth || 1) || 1, own = rotorOf(el);
  const top = r.top - (parseFloat(getComputedStyle(el).marginTop) || 0) * s;
  let want = top + by * s, highest = Infinity, covered = -Infinity;
  const passed: { f: HTMLElement; top: number; gap: number }[] = [];
  for (const f of root?.querySelectorAll<HTMLElement>('.image-node, .textbox-node') ?? []) {
    if (!f.style.float || !(f.compareDocumentPosition(el) & globalThis.Node.DOCUMENT_POSITION_FOLLOWING) || f.contains(el) || floatContext(f) !== root) continue;
    const b = f.getBoundingClientRect(), cs = getComputedStyle(f), gap = parseFloat(cs.marginTop) || 0;
    const end = b.bottom + (parseFloat(cs.marginBottom) || 0) * s;
    if (end <= want + 0.5) continue;
    const at = rotorOf(f);
    if (f.dataset.wrap !== 'topBottom' || (at.left < own.right - 0.5 && at.right > own.left + 0.5)) { covered = Math.max(covered, end); continue; }
    passed.push({ f, top: b.top, gap });
    highest = Math.min(highest, b.top - Math.max(0, gap) * s);
  }
  want = Math.max(want, highest);
  if (!passed.length || want > top - 1 || covered > want + 0.5) return null;
  for (const p of passed) {
    if (p.top > want) p.f.style.shapeOutside = `inset(${Math.min(gapAbove(p.f, p.gap), gapAbove(el, Math.round(p.gap - (p.top - want) / s)))}px 0 0 0) margin-box`;
    p.f.dataset.bandBeside = '';
  }
  el.dataset.bandBeside = '';
  return Math.round((want - top) / s);
}

// Where on `page` a frame counted from it belongs, on the sheet whole.
const pageFloatTop = (el: HTMLElement, g: PageGrid, page: number): number => Math.max(g.topOf(page), Math.min(
  pageFloatOrigin(el, g, page) + Number(el.dataset.pageFloat) + shareTop(el, g, page) + bodyShift(el, g, page), g.bottomOf(page) - el.offsetHeight));

// How far a frame aligned in the text area stands off its offset, where this page's header or footer
// leaves less than its margins do (`data-body-align`, frameAlign.ts); noted for a drag (`liftCm`).
function bodyShift(el: HTMLElement, g: PageGrid, page: number): number {
  const [share, px] = (el.dataset.bodyAlign ?? '').split('|').map(Number);
  const by = share ? share * (g.contentBottomOf(page) - g.contentTopOf(page)) + px! : 0;
  return Math.abs(by) < 1 ? 0 : by;
}
function noteShift(el: HTMLElement, by: number): number {
  if (by) el.dataset.bodyShift = String(Math.round((by * 2540) / 96) / 1000); else delete el.dataset.bodyShift;
  return by;
}
const pageFloatOrigin = (el: HTMLElement, g: PageGrid, page: number) => (el.dataset.fromBody != null ? g.contentTopOf(page) : g.topOf(page));

// How far down that a frame of no offset stands, centred or at the bottom (`data-page-share`).
const shareTop = (el: HTMLElement, g: PageGrid, page: number) => (Number(el.dataset.pageShare) || 0)
  * Math.max(0, (el.dataset.fromBody != null ? g.contentBottomOf(page) : g.bottomOf(page)) - pageFloatOrigin(el, g, page) - el.offsetHeight);

// How far down its page, or that page's body, a float shows (px).
export function shownFromPage(view: EditorView, el: HTMLElement, body: boolean): number {
  const { grid } = readVerticalMargins(view.dom as HTMLElement);
  const top = topInEditor(view, el), page = grid.pageAt(top - (parseFloat(el.style.marginTop) || 0));
  const sunk = Number(/translateY\(([-\d.]+)px/.exec(el.style.transform)?.[1]) || 0;
  return top + sunk - (body ? grid.contentTopOf(page) : grid.topOf(page));
}

// The top of the empty room over a float standing at `top`: the page's edge, or the end of the
// last block above that is not a blank paragraph; `top` itself in a later line of its block.
function roomAbove(view: EditorView, el: HTMLElement, top: number, g: PageGrid, page: number): number {
  let block: HTMLElement = el;
  while (block.parentElement && !/^(P|H\d+)$/.test(block.tagName)) block = block.parentElement;
  const flowTop = (b: HTMLElement) => topInEditor(view, b) - lineShift(b);
  if (top - flowTop(block) - (parseFloat(getComputedStyle(block).paddingTop) || 0) > 2) return top;
  if (block.closest('[style*="column-count"]')) return top;
  for (let n = block; n !== view.dom;) {
    const prev = n.previousElementSibling as HTMLElement | null;
    if (!prev) { n = n.parentElement!; continue; }
    const end = flowTop(prev) + prev.offsetHeight;
    if (prev.dataset.pageBreakSpacer || end <= g.topOf(page)) break;
    if (prev.tagName !== 'P' || prev.textContent || prev.querySelector(':not(br, img.ProseMirror-separator)')) return Math.min(top, end);
    n = prev;
  }
  return g.topOf(page);
}

// Every such float of the view, in document order: one above holds the next off its side.
function sinkPageFloats(view: EditorView, grid?: PageGrid): boolean {
  const all = pageFloats.get(view.dom as HTMLElement);
  if (!all?.size) return false;
  for (const el of all) if (!view.dom.contains(el) || el.dataset.pageFloat == null) all.delete(el);
  let moved = false;
  for (const el of [...all].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))) {
    if (sinkFromPage(view, el, grid)) moved = true;
  }
  return moved;
}

// How large a frame is drawn, its own scale on a phone with it, which its margins take too. Never
// read off its box: whole pixels skew the ratio, and lines break elsewhere beside the frame.
const frameScale = (el: HTMLElement, s: number): number => s * frameFit(el);

// CSS queues floats of one side behind each other, so a later frame would sit beside an
// earlier one, or drop below it, rather than at its own x (`data-float-x`, cm, from the
// column) — also one reaching down from an earlier block. Both word processors let the
// two overlap: its outer edge goes against the earlier one's, its box at its own x.
// Measured again on every pass, since pagination moves the blocks under them.
export function shiftToOffset(el: HTMLElement): void {
  const block = el.parentElement, side = el.style.float, offsetCm = Number(el.dataset.floatX);
  if (!block || !el.isConnected || (side !== 'left' && side !== 'right') || !Number.isFinite(offsetCm)) return;
  if (block.closest('[style*="column-count"]')) { floatInColumn(el, side, offsetCm); return; }
  const b = block.getBoundingClientRect();
  const s = b.width / (block.offsetWidth || 1);
  const cs = getComputedStyle(block);
  const left = b.left + (parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth)) * s;
  const right = b.right - (parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth)) * s;
  const col = floatColumn(el);
  if (col == null) return;
  const gap = Number(el.dataset.floatGap) || 0, w = el.offsetWidth, f = frameScale(el, s);
  const x0 = col + (offsetCm * PX_PER_CM - mirrorShift(el)) * f, x1 = x0 + w * f;   // the box, in the viewport
  // Where the frame's line puts it with nothing beside it: a box of no width always fits.
  // WebKit leaves the lines beside a float as they were when only its margins change, and text
  // under it: a change of its shape, taken back once they are set, lays them out anew.
  const keep = [el.style.marginLeft, el.style.marginRight], shape = el.style.shapeOutside;
  el.style.shapeOutside = 'inset(1px)';
  el.style.marginLeft = '0px';
  el.style.marginRight = `${-w}px`;
  const top = el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).marginTop) * f;
  [el.style.marginLeft, el.style.marginRight] = keep;
  // Over a band it has no width to hold lines off, so one ending below a band hangs from it (sinkRest).
  const want = Math.max(top, wantedTop(el, s)), foot = want + el.offsetHeight * s;
  const before = queuedBehind(el, side, Math.max(top, bandUnder(el, want, foot, s)?.end ?? top), s);
  // The outer edge it lines up against, and the near side's gap, cut at the block's edge, over
  // which one beside another may reach (half a pixel to spare, or WebKit drops it). One reaching no
  // further in keeps a pixel there: a float of no width excludes no text, which would run under it.
  const reach = (room: number, far: number, on: number) => Math.max(before ? (on >= s ? 1 : 0) - far - w : 0, Math.min(gap, room < 0 ? room - 0.5 : room));
  if (side === 'right') {
    const band = before != null && before.style.float !== side;
    const edge = before && !band ? before.getBoundingClientRect().left - parseFloat(getComputedStyle(before).marginLeft) * frameScale(before, s) : right;
    const far = (edge - x1) / f;
    setFloatMargins(el, band ? -far - w : reach((x0 - left) / f, far, edge - left), far);
  } else {
    const edge = before ? before.getBoundingClientRect().right + parseFloat(getComputedStyle(before).marginRight) * frameScale(before, s) : left;
    const far = (x0 - edge) / f;
    setFloatMargins(el, far, reach((right - x1) / f, far, right - edge));
  }
  el.style.shapeOutside = shape;
  // Set beside the earlier frame it no longer stands below it, so its offset counts from the
  // line it has now: still a lower one where a frame of the other side leaves it no room.
  if (el.dataset.restY != null) sinkRest(el);
}

// A wrapped frame of a columns section whose x counts from the text area: CSS keeps a float in
// the column of its line and wraps no text of another, so it stands at its place as far as that
// lies in its column, else at the column's nearer edge, over no text. The file keeps its x.
function floatInColumn(el: HTMLElement, side: string, offsetCm: number): void {
  const root = el.closest<HTMLElement>('.tiptap');
  const noted = el.dataset.xFrom === 'text';
  // One counting from its column reaches it by its margins on the left (frameMargins).
  if (!root || (!noted && side === 'left')) return;
  const view = { dom: root } as unknown as EditorView;
  const s = drawnZoom(root), w = el.offsetWidth, own = offsetCm * PX_PER_CM, to = own - mirrorShift(el);
  const keep = [el.style.marginLeft, el.style.marginRight], shape = el.style.shapeOutside;
  el.style.shapeOutside = 'inset(1px)';
  el.style.marginLeft = '0px';
  el.style.marginRight = `${-w}px`;
  const col = drawnColumn(view, el), x = col ? (noted ? Math.max(0, Math.min(to - col.left, col.width - w)) : own) : 0;
  // Where the file leaves the side open, the text takes the wider one of the column.
  if (col && noted && el.dataset.xSides != null) el.style.float = side = col.width - x - w >= x ? 'left' : 'right';
  const at = el.getBoundingClientRect().left / s;
  [el.style.marginLeft, el.style.marginRight] = keep;
  if (col) {
    const edge = at - root.getBoundingClientRect().left / s - root.clientLeft - columnLeft(view, el) - col.left;
    const gap = Number(el.dataset.floatGap) || 0;
    if (noted) el.dataset.xShift = String(x - own);
    if (side === 'right') setFloatMargins(el, Math.max(0, Math.min(gap, x)), edge - x - w);
    else setFloatMargins(el, x - edge, Math.max(0, Math.min(gap, col.width - x - w)));
  }
  el.style.shapeOutside = shape;
}

// The same for a band, which spans its column: the frame moves within it.
export function bandInColumn(el: HTMLElement): void {
  const root = el.closest<HTMLElement>('.tiptap');
  if (!root) return;
  const col = drawnColumn({ dom: root } as unknown as EditorView, el), rotor = el.querySelector<HTMLElement>('.image-rotor, .textbox-rotor');
  if (!col || !rotor) return;
  const own = Number(el.dataset.bandX), x = Math.max(0, Math.min(own - mirrorShift(el) - col.left, col.width - rotor.offsetWidth));
  el.dataset.xShift = String(x - own);
  el.style.position = 'relative';
  el.style.left = `${layoutUnits(x - own)}px`;
}

function setFloatMargins(el: HTMLElement, ml: number, mr: number): void {
  const em = getComputedStyle(el);
  // Text on both sides is set from the frame's place, where half a pixel moves a line's words:
  // it stands exactly, not near where an earlier pass left it.
  const near = el.hasAttribute('data-wrap-both') ? 0.05 : 0.5;
  if (Math.abs(ml - parseFloat(em.marginLeft)) < near && Math.abs(mr - parseFloat(em.marginRight)) < near) return;
  el.style.marginLeft = `${ml.toFixed(2)}px`;
  el.style.marginRight = `${mr.toFixed(2)}px`;
  el.dataset.unstack = `${el.style.float}${el.dataset.floatX}:${el.style.marginLeft}:${el.style.marginRight}`;
}

// The left edge, in the viewport, of the column a frame's x counts from: a cell's or a
// text box's content, else the body column (columnLeft) — not the anchor's indent.
function floatColumn(el: HTMLElement): number | null {
  const box = el.parentElement?.closest<HTMLElement>('td, th, .textbox-content');
  const root = el.closest<HTMLElement>('.tiptap');
  const at = box ?? root;
  if (!at) return null;
  const r = at.getBoundingClientRect(), s = r.width / (at.offsetWidth || 1), c = getComputedStyle(at);
  let inset = 0;
  if (!box && root) {
    let top: HTMLElement = el;
    while (top.parentElement && top.parentElement !== root) top = top.parentElement;
    inset = parseFloat(getComputedStyle(top).getPropertyValue('--sec-inset-left')) || 0;
  }
  return r.left + (parseFloat(c.borderLeftWidth) + parseFloat(c.paddingLeft) + inset) * s;
}

// The earlier float of that side in the same formatting context whose band the frame's
// top falls in, and of those the one reaching furthest in: the one CSS lines it up behind.
// A band floats left over the whole column: a right frame whose top falls in it lies over it.
function queuedBehind(el: HTMLElement, side: 'left' | 'right', top: number, s: number): HTMLElement | null {
  const root = floatContext(el);
  let best: HTMLElement | null = null, reach = 0;
  for (const f of root?.querySelectorAll<HTMLElement>(`[style*="float: ${side}"], [data-wrap="topBottom"][style*="clear: both"]`) ?? []) {
    if (f === el || !(f.compareDocumentPosition(el) & globalThis.Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (f.contains(el) || el.contains(f) || floatContext(f) !== root) continue;
    const p = f.getBoundingClientRect(), pm = getComputedStyle(f), fs = frameScale(f, s);
    if (top < p.top - parseFloat(pm.marginTop) * fs - 0.5 || top >= p.bottom + parseFloat(pm.marginBottom) * fs - 0.5) continue;
    const edge = side === 'left' || f.style.float !== side ? p.right + parseFloat(pm.marginRight) * fs : -(p.left - parseFloat(pm.marginLeft) * fs);
    if (!best || edge > reach) { best = f; reach = edge; }
  }
  return best;
}

// The block formatting context a float lives in: floats queue only within one.
function floatContext(el: HTMLElement): HTMLElement | null {
  for (let e = el.parentElement; e; e = e.parentElement) {
    if (e.classList.contains('tiptap')) return e;
    const c = getComputedStyle(e);
    if (c.float !== 'none' || (c.position !== 'static' && c.position !== 'relative') || c.overflow !== 'visible'
        || /^(flow-root|inline-block|table-cell|table-caption|flex|grid)$/.test(c.display)) return e;
  }
  return null;
}

// A spacer splitting a paragraph ends its line by force, so once the lines re-break (text
// typed before it, a font arriving) it can sit mid-line and hold words on a short line that
// every later pass measures as consistent. Every pass measures the natural lines instead.
export function hideLineSpacers(root: HTMLElement): () => void {
  const hidden: HTMLElement[] = [];
  for (const sp of Array.from(root.querySelectorAll<HTMLElement>('[data-page-break-spacer]'))) {
    const block = sp.parentElement?.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, .note');
    if (block && root.contains(block)) hidden.push(sp);
  }
  for (const sp of hidden) sp.style.display = 'none';
  const hyphens = Array.from(root.querySelectorAll('.pb-hyphen'));
  for (const h of hyphens) h.classList.add('pb-hyphen-soft');
  return () => {
    for (const sp of hidden) sp.style.display = '';
    for (const h of hyphens) h.classList.remove('pb-hyphen-soft');
  };
}

// A band's offset counts from its block's top, the space above included. As padding that
// is the block's box; a margin lies above it, less what collapses with the space below
// the block before, so it is measured. A block opening a column has none: engines drop it there.
export function bandRise(p: Element): number {
  const rise = spaceRise(p), section = rise && p instanceof HTMLElement ? p.closest('.columns-node') : null;
  if (!section) return rise;
  const zoom = drawnZoom(p), part = columnParts(p as HTMLElement, zoom)[0], cs = getComputedStyle(section);
  if (!part) return rise;
  const above = (part.top - section.getBoundingClientRect().top) / zoom - (parseFloat(cs.paddingTop) || 0) - (parseFloat(getComputedStyle(p).top) || 0);
  return above > rise - 1 ? rise : Math.max(0, Math.round(above));
}
// A band leading its block rises into that space: by the margin, or by the padding
// editor.css hands down (--frame-lift).
export function liftBand(el: HTMLElement): void {
  const p = el.parentElement;
  if (!p) return;
  const rise = bandRise(p), y = Number(el.dataset.bandY) || 0;
  el.dataset.bandLift = String(rise);
  let prev = el.previousElementSibling;
  while (prev?.classList.contains('ProseMirror-separator')) prev = prev.previousElementSibling;
  // A band after another stands below it: the rest of its offset is measured, every pass,
  // since the one before moves with its own offset and size. In columns either may be drawn in
  // another column than the block, so there it is reckoned.
  if (prev instanceof HTMLElement && prev.dataset.bandY != null) {
    el.style.marginTop = '0px';
    const free = p.closest('.columns-node') ? leadBandTops(p, rise).get(el)?.free : undefined;
    const by = Math.round(y - rise - (free ?? belowBlock(el, p)));
    const gap = (by < 0 && free == null && el.dataset.bandSet != null ? besideBands(el, by) : null) ?? Math.max(0, by);
    el.style.marginTop = `${gap}px`;
    el.style.shapeOutside = gap < 0 ? '' : `inset(${gapAbove(el, gap)}px 0 0 0) margin-box`;
    return;
  }
  const top = `calc(${y - rise}px - var(--frame-lift, 0px))`;
  el.style.marginTop = top;
  // The block's own lines run above the band where they fit, as LibreOffice sets them.
  el.style.shapeOutside = y > 0 ? `inset(max(0px, ${top} - ${Number(el.dataset.gapTop) || 0}px) 0 0 0) margin-box` : '';
  // A frame of an earlier block still beside this one pushes the whole column-wide float down:
  // its height is part of the offset, which counts from the block alone.
  if (y <= rise || p.closest('.columns-node')) return;
  const own = parseFloat(getComputedStyle(el).marginTop) || 0;
  const pushed = belowBlock(el, p) - (y - rise) - (parseFloat(getComputedStyle(p).borderTopWidth) || 0);
  if (own <= 0 || pushed < 1) return;
  const gap = Math.max(0, Math.round(own - pushed));
  el.style.marginTop = `${gap}px`;
  el.style.shapeOutside = `inset(${gapAbove(el, gap)}px 0 0 0) margin-box`;
}

// A wrapped frame may reach past its page's text by half its block's extra leading, which hangs
// there too; it is drawn that much higher, to end with the text (probed in LibreOffice). Paint
// only: a pass measures without it (unraised).
function raiseAtFoot(view: EditorView, grid: PageGrid, notes?: ReadonlyMap<number, number>): void {
  const raise: [HTMLElement, number][] = [], origin = view.dom.getBoundingClientRect().top, zoom = drawnZoom(view.dom);
  for (const el of (view.dom as HTMLElement).querySelectorAll<HTMLElement>('.image-node, .textbox-node')) {
    const p = el.parentElement;
    if (!p || !el.style.float || el.dataset.pageFloat != null || p.closest('.textbox-node, td, th, .columns-node')) continue;
    const lift = -lineShift(p);
    if (lift <= 0) continue;
    const box = el.getBoundingClientRect(), page = grid.pageAt((box.top - origin) / zoom);
    const over = (box.bottom - origin) / zoom - grid.contentBottomOf(page) + (notes?.get(page) ?? 0);
    if (over > 0 && over <= lift + LINE_FIT_SLACK_PX) raise.push([el, Math.max(0, lift - over)]);
  }
  for (const [el, top] of raise) {
    el.style.top = `${top}px`;
    el.dataset.footRaised = '';
  }
}
// Takes those rises off; the function returned puts them back, once.
function unraised(root: HTMLElement): () => void {
  const raised = Array.from(root.querySelectorAll<HTMLElement>('[data-foot-raised]'), (el) => [el, el.style.top] as const);
  for (const [el] of raised) {
    el.style.top = '';
    delete el.dataset.footRaised;
  }
  return () => {
    for (const [el, top] of raised.splice(0)) {
      el.style.top = top;
      el.dataset.footRaised = '';
    }
  };
}

// Pagination moves the page grid under those frames, so every pass re-places them.
// True where a float of the text moved, which wraps the text anew. `notes`: each page's height of them.
export function placePageFrames(view: EditorView, grid: PageGrid, notes?: ReadonlyMap<number, number>): boolean {
  unraised(view.dom as HTMLElement);
  for (const el of Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>('[data-sink-gap]'))) {
    sinkSideFloat(el);
  }
  for (const el of Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>('[data-band-beside]'))) delete el.dataset.bandBeside;
  // A band's rise follows its block's margin, which a page top or a spacer changes.
  for (const el of Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>('[data-band-lift]'))) liftBand(el);
  const rests = sinkRests(view), moved = sinkPageFloats(view, grid) || rests;
  for (const el of Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>('[data-float-x]'))) shiftToOffset(el);
  for (const el of Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>('[data-band-x]'))) bandInColumn(el);
  placeFrames(Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>(PLACED), (el) => [view, el]), grid);
  raiseAtFoot(view, grid, notes);
  return moved;
}

const PLACED = '[data-page-y], [data-column-y]';

// A run-through frame's margins count from its static place in the line, which an edit of
// its block moves (an alignment, text before it), so the top-level blocks an update changed
// have theirs placed again before the frame is painted, not at the next pass.
export function placeEditedFrames(view: EditorView, before: PMNode): void {
  const a = before, b = view.state.doc;
  if (a === b) return;
  sinkPageFloats(view);
  let start = 0, endA = a.childCount, endB = b.childCount;
  while (start < endA && start < endB && a.child(start) === b.child(start)) start++;
  while (endA > start && endB > start && a.child(endA - 1) === b.child(endB - 1)) { endA--; endB--; }
  if (start === endB) return;
  const frames: [EditorView, HTMLElement][] = [];
  let pos = 0;
  for (let i = 0; i < endB; i++) {
    if (i >= start) {
      const dom = view.nodeDOM(pos);
      if (dom instanceof HTMLElement) for (const el of Array.from(dom.querySelectorAll<HTMLElement>(PLACED))) frames.push([view, el]);
    }
    pos += b.child(i).nodeSize;
  }
  // Twice: a frame's static place moves by a fraction of a pixel with its own margin
  // (probed in all three engines), and the second round lands where the next pass would.
  if (frames.length) { placeFrames(frames); placeFrames(frames); }
}

// A zone has no pagination pass: its frames are placed again after an edit and after its
// tabs are laid out, both of which move the anchors they are measured from. `root` is the
// zone's editor element, a shown zone's being a copy no view owns.
export function placeZoneFrames(root: HTMLElement): void {
  const view = { dom: root } as unknown as EditorView;
  const frames = Array.from(root.querySelectorAll<HTMLElement>(PLACED), (el): [EditorView, HTMLElement] => [view, el]);
  // Twice, as placeEditedFrames does: nothing places them again after this.
  placeFrames(frames);
  placeFrames(frames);
}

// A pane lays out exactly as the view it mirrors, so its frames take that view's
// margins instead of each measuring them again; one whose frames differ is measured.
function copyPageFrames(from: EditorView, to: EditorView, grid: PageGrid, notes?: ReadonlyMap<number, number>): void {
  const sel = `[data-sink-gap], [data-page-float], [data-band-lift], [data-x-from], ${PLACED}`;
  const src = (from.dom as HTMLElement).querySelectorAll<HTMLElement>(sel);
  const dst = (to.dom as HTMLElement).querySelectorAll<HTMLElement>(sel);
  if (src.length !== dst.length) { placePageFrames(to, grid, notes); return; }
  src.forEach((el, i) => {
    const twin = dst[i].style;
    if (twin.marginTop !== el.style.marginTop) twin.marginTop = el.style.marginTop;
    if (twin.transform !== el.style.transform) twin.transform = el.style.transform;
    if (twin.marginLeft !== el.style.marginLeft) twin.marginLeft = el.style.marginLeft;
    if (el.dataset.xFrom != null) [twin.marginRight, twin.position, twin.left, dst[i].dataset.xShift] = [el.style.marginRight, el.style.position, el.style.left, el.dataset.xShift ?? '0'];
    if (el.dataset.offColumn != null) [dst[i].dataset.offColumn, twin.left, twin.top] = ['', el.style.left, el.style.top]; else setDown(dst[i]);
    if (twin.shapeOutside !== el.style.shapeOutside) twin.shapeOutside = el.style.shapeOutside;
  });
  unraised(to.dom as HTMLElement);
  raiseAtFoot(to, grid, notes);
}

// Every frame is read before any is written: a write between two reads lays the
// document out again, in every pane at once. One inside another frame moves with it,
// so it is read once the outer ones have landed.
function placeFrames(frames: [EditorView, HTMLElement][], grid?: PageGrid): void {
  const grids = new Map<EditorView, PageGrid>();
  const gridOf = (view: EditorView) =>
    grid ?? grids.get(view) ?? grids.set(view, readVerticalMargins(view.dom as HTMLElement).grid).get(view)!;
  const inner = ([, el]: [EditorView, HTMLElement]) => !!el.parentElement?.closest(PLACED);
  for (const group of [frames.filter((f) => !inner(f)), frames.filter(inner)]) {
    const unpushed = unpushedTops(group);
    const writes = group.map(([view, el]) => (!el.isConnected ? undefined
      : el.dataset.pageY != null ? pagePlace(view, el, unpushed, gridOf(view)) : columnPlace(view, el, unpushed, () => gridOf(view))));
    for (const write of writes) write?.();
  }
}

// A frame a node view just laid out, placed on the next frame together with every other
// one built meanwhile: a document's worth of them costs one layout, not one each.
const placeQueue = new Map<HTMLElement, EditorView>();
export function placeFrameSoon(view: EditorView, el: HTMLElement): void {
  if (!placeQueue.size) {
    requestAnimationFrame(() => {
      const frames = Array.from(placeQueue, ([el, view]): [EditorView, HTMLElement] => [view, el]);
      placeQueue.clear();
      placeFrames(frames);
    });
  }
  placeQueue.set(el, view);
}

function pageContentStart(page: number, marginTop: number, grid: PageGrid): number {
  return grid.topOf(page) + marginTop;
}

// `recalc` counts forced recomputes, `edit` the document edits. Layout-only writes
// (addToHistory:false) bump neither, so the convergence brake in `update` can tell an
// answer to the last pass from a fresh change.
// textBlock: the textblock a text-only transaction stayed inside (its position), else null.
// `remote` counts another client's edits in a shared session, which skip the history too.
// `shown` counts transactions that scroll the selection into view (revealCaretAfterLayout).
// draftBreaks: where Print Layout starts each page by the flow, which Draft view draws;
// draftStarts: every page start, a break the document asks for too (the status bar's page,
// Go to Page), and draftPages the page each opens, which a blank page left out of the count.
type PageBreakState = {
  recalc: number; answer: number; edit: number; remote: number; shown: number; textBlock: number | null; answered: number | null;
  draftBreaks: number[]; draftStarts: number[]; draftPages: number[];
};

// Ancestors a leaf may have without the pass seeing more than the leaf: the walk
// descends these (CONTAINER_TAGS), and their height is the sum of their blocks'.
const FLOW_CONTAINERS = new Set(['bulletList', 'orderedList', 'listItem', 'blockquote']);
// Ancestors of a caret block the pass places on the page grid: not a note, frame or section.
const CARET_FLOW = new Set([...FLOW_CONTAINERS, 'table', 'tableRow', 'tableCell', 'tableHeader']);

// The textblock a transaction only put text into or took text out of — the one block
// whose height an edit like that can change. Null for anything else: a node, a split, a
// join, an edit in a cell, a note or a frame, whose height reaches further than itself.
function textOnlyBlock(tr: Transaction): number | null {
  const steps = tr.getMeta(ySyncPluginKey)?.isChangeOrigin
    ? changedRanges(tr).map((r) => new ReplaceStep(r.fromA, r.toA, tr.doc.slice(r.fromB, r.toB)))
    : tr.steps;
  const docs = steps === tr.steps ? tr.docs : steps.map(() => tr.before);
  let block: number | null = null;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return null;
    let textOnly = true;
    step.slice.content.forEach((n) => { if (!n.isText) textOnly = false; });
    if (!textOnly) return null;
    const $from = docs[i].resolve(step.from);
    if (!$from.parent.isTextblock || step.to > $from.end()) return null;
    for (let d = 1; d < $from.depth; d++) {
      if (!FLOW_CONTAINERS.has($from.node(d).type.name)) return null;
    }
    const b = $from.before();
    if (block !== null && block !== b) return null;
    block = b;
  }
  return block;
}

// y-tiptap applies another client's update as one step replacing every top-level block
// from the first it touched to the last, a whole table for a letter in a cell. The
// changed ranges instead, each narrowed to where the two documents differ.
type SyncRange = { fromA: number; toA: number; fromB: number; toB: number };
const syncRanges = new WeakMap<Transaction, SyncRange[]>();
function changedRanges(tr: Transaction): SyncRange[] {
  let ranges = syncRanges.get(tr);
  if (ranges) return ranges;
  ranges = [];
  const a = tr.before, b = tr.doc;
  // Unchanged blocks are the same node objects on both sides.
  const index = new Map<PMNode, number>();
  b.forEach((n, _, i) => index.set(n, i));
  let i = 0, j = 0, pa = 0, pb = 0;
  while (i < a.childCount || j < b.childCount) {
    if (i < a.childCount && j < b.childCount && a.child(i) === b.child(j)) {
      pa += a.child(i).nodeSize; pb += b.child(j).nodeSize; i++; j++;
      continue;
    }
    const sa = pa, sb = pb;
    while (i < a.childCount && !((index.get(a.child(i)) ?? -1) >= j)) pa += a.child(i++).nodeSize;
    const stop = i < a.childCount ? index.get(a.child(i))! : b.childCount;
    while (j < stop) pb += b.child(j++).nodeSize;
    const x = a.content.cut(sa, pa), y = b.content.cut(sb, pb);
    const start = x.findDiffStart(y);
    if (start === null) continue;
    let { a: endA, b: endB } = x.findDiffEnd(y)!;
    const overlap = start - Math.min(endA, endB);
    if (overlap > 0) { endA += overlap; endB += overlap; }
    ranges.push({ fromA: sa + start, toA: sa + endA, fromB: sb + start, toB: sb + endB });
  }
  syncRanges.set(tr, ranges);
  return ranges;
}

// The mapping decorations follow: another client's edit through its changed ranges.
export function decoMapping(tr: Transaction): Mapping {
  if (!tr.docChanged || !tr.getMeta(ySyncPluginKey)?.isChangeOrigin) return tr.mapping;
  return new Mapping([new StepMap(changedRanges(tr).flatMap((r) => [r.fromA, r.toA - r.fromA, r.toB - r.fromB]))]);
}

// Exported for tabStops.ts: a placement change moves lines, so the tab advances
// measured before it are stale.
export const pageBreakKey = new PluginKey<PageBreakState>('pageBreaks');
// A draft pass's page starts (document positions), handed to the plugin state.
const DRAFT_BREAKS = 'pageBreaksDraft';

// Transaction meta flag: set it (e.g. when page margins change) to force a
// pagination recompute even though the document content is unchanged.
export const FORCE_PAGE_RECALC = 'forcePageBreakRecalc';
// Marks a recalc that answers a pass (a field round, the tab stops): it re-measures, but
// keeps the layouts the passes since the last outside change have seen (seenLayouts).
export const LAYOUT_ANSWER = 'pageLayoutAnswer';
// The one text block an answer changed, by position: while a pass waits for the typing in that
// block to rest, the answer waits with it.
export const ANSWERED_BLOCK = 'pageAnsweredBlock';
// Marks a write that lays the document out from the start (the columns joined whole): the
// layouts seen before it belong to other cuts, and one coming back after it closes no cycle.
export const LAYOUT_RESTART = 'pageLayoutRestart';

// A field that reads the settled layout — an index's page numbers, a cross-reference's.
// It measures, and what it returns writes: its own DOM, and its cached result on the
// round's transaction. A write may return one more phase, run after every other write.
export type FieldWrite = (tr: Transaction) => FieldWrite | void;
export type FieldRead = (vm: VMargins) => FieldWrite | void;

type FieldRound = { jobs: Map<object, FieldRead>; raf: number | null };
const fieldRounds = new WeakMap<EditorView, FieldRound>();

// Every field of one editor answers a pagination pass together: all measure before any
// writes, or each write lays the whole document out again for the next reader — and one
// transaction carries the results, a dispatch costing a view update over the document.
export function scheduleFieldRound(view: EditorView, owner: object, read: FieldRead): void {
  let round = fieldRounds.get(view);
  if (!round) fieldRounds.set(view, (round = { jobs: new Map(), raf: null }));
  round.jobs.set(owner, read);
  if (round.raf === null) round.raf = requestAnimationFrame(() => runFieldRound(view));
}

// True while a field round is due: what its fields show and hold is about to change.
export function fieldsDue(view: EditorView): boolean {
  const round = fieldRounds.get(view);
  return !!round && (round.raf !== null || (round.jobs.size > 0 && !isPageless(view)));
}

// Bubbles from an index to renew in a view without pages: the app lays them out for a moment.
export const PAGES_WANTED = 'pm-pages-wanted';

function runFieldRound(view: EditorView): void {
  const round = fieldRounds.get(view);
  if (!round) return;
  round.raf = null;
  // Without pages there is no page to read: the jobs wait for the pass that brings them back.
  if (isPageless(view)) return;
  // One reading of the page grid for the round: getComputedStyle is a style pass over
  // the whole document, and every field resolves its pages against the same grid.
  const vm = readVerticalMargins(view.dom as HTMLElement);
  let phase = Array.from(round.jobs.values(), (read) => read(vm));
  round.jobs.clear();
  const tr = view.state.tr.setMeta('addToHistory', false).setMeta(LAYOUT_ANSWER, true);
  // Bounded: measure, write, and the one read-back a write can ask for.
  for (let i = 0; i < 2 && phase.some(Boolean); i++) {
    phase = phase.map((write) => (write ? write(tr) : undefined));
  }
  // A field that only moved its own rows carries no document change, and still needs the
  // pass to measure the height it just changed.
  if (tr.docChanged || tr.getMeta(FORCE_PAGE_RECALC)) view.dispatch(tr);
}

// A split view's second pane (Editor.svelte marks its host). Both panes are the same
// width, so it renders the decorations the first pane's pass produced; a layout pass of
// its own would measure the same DOM twice and fight over the shared result.
export function isSplitPane(view: EditorView): boolean {
  return !!view.dom.closest('[data-split-pane]');
}

// A header or footer zone's source (HeaderFooterLayer.svelte marks its host), cloned per
// page: the clones lay themselves out. A body that takes no input is none.
export function isZoneSource(view: EditorView): boolean {
  return !!view.dom.closest('[data-zone-source]');
}

// A view mode without pages (web, draft; Editor.svelte marks the sheet): no pass places
// anything, so the text flows as one block, and no field reads a page meanwhile.
export function isPageless(view: EditorView): boolean {
  return !!view.dom.closest('[data-pageless]');
}

const unique = (ps: number[]) => [...new Set(ps)].sort((a, b) => a - b);

// Draft view's labelled line before each top-level block the document breaks before: a
// paragraph, heading, table or index, or a list or columns section whose first block breaks.
// Placed between top-level blocks, never inside a section's columns, which it would unbalance.
// A spacer to the pass, which takes its height out of the flow it measures.
const MARK_WRAPPERS = new Set(['columns', 'bulletList', 'orderedList', 'listItem']);
function draftMarks(doc: PMNode): { pos: number; kind: string }[] {
  const out: { pos: number; kind: string }[] = [];
  doc.forEach((top, pos) => {
    let node: PMNode | null = top;
    let inColumns = false;
    while (node && MARK_WRAPPERS.has(node.type.name)) {
      inColumns ||= node.type.name === 'columns';
      node = node.firstChild;
    }
    if (!node || !('breakBefore' in node.attrs)) return;
    // A column break opening a section's columns breaks nothing (pageBreak.ts).
    const brk = node.attrs.breakBefore === 'page' || (node.attrs.breakBefore === 'column' && !inColumns) ? node.attrs.breakBefore : null;
    const kind = node.attrs.sectionBreak ? (brk === 'page' ? 'section-page' : 'section') : brk;
    if (kind) out.push({ pos, kind });
  });
  return out;
}

// Draft view's columns fragments where Print Layout puts them (document px from the first
// page's top), by the last pass, as stale as print layout's spacers until the next: columnsFlow.ts cuts the sections
// into pages against these, as the draft text stands without the spacers that place them.
const draftFragmentTops = new WeakMap<EditorView, Map<HTMLElement, number>>();
export function draftFragmentTop(view: EditorView, el: HTMLElement): number | null {
  return draftFragmentTops.get(view)?.get(el) ?? null;
}

// Draft view: pageless, but the pass still runs and only reports where pages break
// (`draftBreaks` in the plugin state), placing nothing.
export function isDraft(view: EditorView): boolean {
  return !!view.dom.closest('[data-view="draft"]');
}

// The live split and grid panes. A frame placed by measurement sits on each view's own
// DOM, so the pass that moves the page grid re-places it in every pane of its document.
const panes = new Set<EditorView>();

// A table-row spacer: the colspans bridging the row, plus the lines that close the table
// at the break — LibreOffice draws the row separator the break falls on, or, where the
// rows carry none, the table's own box (its top border closes, its bottom border opens).
// `header` is set for a table that repeats its header rows (ODF table:table-header-rows,
// Word w:tblHeader): the spacer grows by that row's height and draws a copy of it at the
// foot of the gap, which is the top of the continuation.
// `reach` is set where cells from above span into the row: the spacer bridges the row's own
// columns, one cell for each run of them, and its lines reach that far (px) past the first.
// Half the widest line a cell draws, which a collapsed border puts outside the table's box.
const COVER_OUT_PX = 4;
type RowSpacer = {
  columns: number[]; close: string; open: string; header: { html: string; height: number } | null;
  reach?: { left: number; right: number };
};

// The runs of a row's own columns between the cells spanning into it from above, and how far the
// table reaches past the first run on either side; null where no cell spans into the row.
function spanReach(tr: HTMLElement, columns: number): { columns: number[]; left: number; right: number } | null {
  const own = Array.from(tr.children) as HTMLTableCellElement[];
  if (!own.length || own.reduce((n, c) => n + (c.colSpan || 1), 0) >= columns) return null;
  const table = tr.closest('table') as HTMLElement;
  const box = table.getBoundingClientRect();
  const z = box.width / (table.offsetWidth || 1) || 1;
  const runs: { columns: number; left: number; right: number }[] = [];
  for (const cell of own) {
    const { left, right } = cell.getBoundingClientRect(), run = runs[runs.length - 1], n = cell.colSpan || 1;
    // The next cell stands after the run, or before it in a right-to-left table.
    if (run && (Math.abs(left - run.right) < z || Math.abs(right - run.left) < z)) {
      run.columns += n;
      run.left = Math.min(run.left, left);
      run.right = Math.max(run.right, right);
    } else runs.push({ columns: n, left, right });
  }
  const px = (v: number) => Math.round(Math.max(0, v) / z * 100) / 100;
  return { columns: runs.map((r) => r.columns), left: px(runs[0].left - box.left), right: px(box.right - runs[0].right) };
}

/** The separator atop a further page of endnotes that run on below the text (editor.css): over
 *  the full width where a note goes on, two inches where one begins. */
export function noteRule(goesOn: boolean): HTMLElement {
  const el = document.createElement('div');
  el.className = 'note-rule';
  if (goesOn) el.dataset.goesOn = '';
  return el;
}

// What a spacer's DOM shows, as the widget key: without one a fresh toDOM is a fresh
// widget, and an edit near the top moves — and so rebuilds — every spacer below it.
// A repeated header drawn by a spacer inside a broken row's cell: at the foot of the
// spacer, moved out to the table's left edge and as wide as the table.
function headerCopy(h: { html: string; left: number; width: number }): HTMLElement {
  const el = document.createElement('div');
  el.dataset.headerCopy = 'true';
  // Opaque, so a selected cell's tint under it stays with that cell.
  el.style.cssText = `position:absolute;left:${h.left}px;width:${h.width}px;bottom:0;pointer-events:none;z-index:1;background:var(--color-page-bg)`;
  el.innerHTML = h.html;
  for (const c of Array.from(el.querySelectorAll('[contenteditable]'))) c.removeAttribute('contenteditable');
  return el;
}

// A header row as its copy shows it: what the editing state paints on the row (a cell
// selection's tint, a selected node, a resize handle) stays with the row itself.
function headerRowCopy(row: HTMLElement): string {
  const copy = row.cloneNode(true) as HTMLElement;
  for (const el of Array.from(copy.querySelectorAll('.column-resize-handle, [data-page-break-spacer]'))) el.remove();
  // A numbered heading counts once, in the row itself.
  for (const el of Array.from(copy.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, h7, h8, h9, h10'))) el.style.cssText += ';counter-increment:none;counter-set:none';
  for (const el of [copy, ...Array.from(copy.querySelectorAll<HTMLElement>('.selectedCell, .ProseMirror-selectednode'))]) {
    el.classList.remove('selectedCell', 'ProseMirror-selectednode');
    if (!el.classList.length) el.removeAttribute('class');
  }
  return copy.outerHTML;
}

// What a set of the pass's decorations draws, where: spacers by their widget key, blocks
// by their attributes, inline ranges by their own tag.
function decoSignature(decos: readonly Decoration[]): string {
  return decos.map((d) => `${d.from}:${d.to}:${d.spec.key ?? ''}:${d.spec.block ? JSON.stringify(d.spec.block) : ''}:${d.spec.inline ?? ''}`).sort().join('|');
}

// The endnotes' separator a spacer draws at its foot, placed against the spacer's left.
type SpacerRule = { goesOn: boolean; left: number; width: number };

// Everything a spacer's DOM is built from: the widget keeps its DOM while this stays the same.
function spacerKey(p:{ height: number; row?: RowSpacer | null; lead?: boolean; under?: boolean; rule?: SpacerRule }): string {
  if (!p.row) return `s${p.height}${p.lead ? 'l' : ''}${p.under ? 'u' : ''}${p.rule ? `n${p.rule.goesOn}:${p.rule.left}:${p.rule.width}` : ''}`;
  return `r${p.height}|${p.row.columns}|${p.row.close}|${p.row.open}|${p.row.reach?.left}:${p.row.reach?.right}|${p.row.header?.html ?? ''}`;
}

// A cell of turned text, and what of it a page has to hold for its row to begin there.
const TURNED_CELL = ':is(td, th)[data-text-flow]';
const MIN_TURNED_PX = 16;

type Leaf = {
  el: HTMLElement;
  kind: 'atomic' | 'splittable';
  naturalTop: number;
  naturalHeight: number;
  // Set when the leaf is a <tr> of a paginated table; each row is atomic so the
  // table breaks between rows across pages. `isFirstRow` pushes the whole table (block
  // spacer before the wrapper); later rows push via a spacer <tr> inside the table.
  // `inHead`: one of the rows the table repeats, never drawn below their own copy.
  tableRow?: { columns: number; wrapperEl: HTMLElement; isFirstRow: boolean; inHead?: boolean };
  // True for paragraph leaves from inside a too-tall cell whose content flows across
  // pages. Their breaks get a full-width close/open mask so the single continuous
  // table box looks closed at each page break (it can't break structurally).
  inTableCell?: boolean;
  // The block's space below (px). A word processor's paragraph frame includes it, so it
  // must fit on the page too — a block whose text fits but whose spacing doesn't moves.
  spaceAfter?: number;
  // The block's space above (px), always the declared one: the leaf is measured as if
  // the page-top drop below had not been applied, so a pass can't read its own answer.
  spaceAbove?: number;
  /** A leading band rose into the space above: the leaf is measured from the band's zero. */
  lifted?: boolean;
  // The extra leading a spacing above single puts below the block's last line (px): it
  // may hang past the text area's bottom, which LibreOffice lets it (probed at 300%).
  hang?: number;
  // Manual page break before this block (ODF fo:break-before; pageBreak.ts): force the
  // leaf to the next page's top even when it would otherwise fit on the current page.
  forceBreakBefore?: boolean;
  // Keep with next (DOCX w:keepNext, ODF fo:keep-with-next; pageBreak.ts): the leaf
  // moves to the next page when its successor's first line no longer fits below it.
  keepNext?: boolean;
  // An index breaks itself between its rows (tableOfContents.ts): what has to fit for
  // it to start on a page, its title and first row.
  indexHead?: number;
  // First block of a new section (pageBreak.ts `sectionBreak`): the page it lands on
  // is where that section's header/footer starts repeating.
  sectionStart?: boolean;
  // Flow brackets for a too-tall row's cells (each cell is an independent flow from
  // the row top, so placement resets cumulative shift per cell): cellStart = a cell's
  // first leaf, rowStart = the row's first cell, rowEnd = last leaf of the last cell.
  cellStart?: boolean;
  rowStart?: boolean;
  // On the first leaf of a row taller than a page: the break before the whole row.
  tallRow?: Leaf;
  rowEnd?: boolean;
  // With `rowEnd`, on a row whose set height is more than a page: its box without the page
  // gaps it crosses (`natural`), and the height set (`rowGaps`).
  rowBox?: { from: number; to: number; top: number; natural: number; min: number; table: HTMLElement };
  // A row that may break across pages: its cells' leaves, each cell flowing from the row
  // top. Read only when the whole row does not fit the rest of its page.
  cells?: () => Leaf[];
  // A cell leaf of a row's own flow: the row it belongs to.
  ofRow?: HTMLElement;
  // A cell spanning rows a page may cut between flows on its own after the last of them, its
  // text breaking where they do (`spanCut`): on its first leaf the cell and those rows.
  spanStart?: { cell: HTMLElement; rows: HTMLElement[] };
  spanEnd?: boolean;
  // On a cell's first leaf, a cell set to the middle or bottom: its content's height,
  // measured as if it sat at the top, where the placement draws it (`pb-cell-top`).
  cellAlign?: { cell: HTMLElement; bottom: boolean; height: number };
  // In a row of a table that repeats its header: the table's wrapper. A page break in the
  // cell grows by the header's height, and one spacer per break draws the copy.
  repeatWrapper?: HTMLElement;
  // On an endnote that runs on below the text: the separator's line, which each further page of
  // the list opens with. `first` holds its own; `goesOn`: a later paragraph of the note above.
  noteBand?: { px: number; first: boolean; goesOn: boolean };
  // A multi-column section fragment (columns.ts): pagination only pushes it when
  // the first block alone can't fit the remaining space (else columnsFlow.ts splits
  // the overflow at a block boundary).
  // `spaceAbovePx`: the first block's space above, which a page break it makes keeps
  // (as `kept` below) above the whole section, so both columns start below it.
  columnsFragment?: { firstBlockNeededPx: number; spaceAbovePx: number };
  // Footnote anchors inside this leaf (notes.ts), at their spacer-free offset from its
  // top: the note goes to the page its anchor lands on, and a leaf split across a
  // boundary carries the anchors below the split onto the next page with it.
  refs?: NoteAnchor[];
  // The block's text height without its breaks, and its anchors, as they are drawn now.
  remeasure?: () => { textHeight: number; refs: NoteAnchor[] };
  // Where a block a spacer moved below a float would stand without that spacer (`unspaced`).
  inPlace?: <T>(read: (top: number, height: number, up: number) => T) => T | null;
};

// `foot`: where its line ends, for a note that goes on over pages.
type NoteAnchor = { id: string; dy: number; foot?: number };

/** A leaf's part on one page, where it was placed: `docPos` null for the one it begins with,
 *  `space` what stands above its first line, `blocked` where no float can go before it. */
type HolePart = { leaf: Leaf; blocked: boolean; docPos: number | null; top: number; bottom: number; space: number; after: number };
/** Less room than this above a hole (px) takes no table rows. */
const MIN_ROWS_PX = 48;

/** A node decoration that survives its node being replaced (see repairDecos). */
export const blockDeco = (from: number, to: number, attrs: Record<string, string>): Decoration =>
  Decoration.node(from, to, attrs, { block: attrs });

export const isBlockDeco = (spec: { block?: Record<string, string> }): boolean => spec.block !== undefined;

/** The start of the line at height `y`, near `pos`: Chromium reports a line's first letter on
 *  the line above when an automatic hyphen ends that one, as its first box is the hyphen's.
 *  In columns the line above may stand lower: `y` is then whether a box is on the line. */
export function trueLineStart(view: EditorView, pos: number, y: number | ((box: DOMRect) => boolean)): number {
  const range = view.dom.ownerDocument.createRange();
  for (;;) {
    const { node, offset } = view.domAtPos(pos, -1);
    if (!(node instanceof Text) || offset === 0 || !/\p{L}/u.test(node.data[offset - 1])) return pos;
    range.setStart(node, offset - 1);
    range.setEnd(node, offset);
    const rects = range.getClientRects();
    const box = rects[rects.length - 1];
    if (!box || !(typeof y === 'number' ? box.bottom > y : y(box))) return pos;
    pos--;
  }
}

/** The top of the text at `pos`. Firefox draws a line break as high as its line, above the text:
 *  before one, the text it follows says. */
function topAtPos(view: EditorView, pos: number): number {
  const { nodeBefore, nodeAfter } = view.state.doc.resolve(pos);
  return coordsAt(view, pos, nodeAfter?.type.name === 'hardBreak' && nodeBefore?.isText ? -1 : 1).top;
}

/** Whether a line forced to end between two letters drops the hyphen its own break draws there:
 *  inside a word hyphenated automatically (`hyphens`), or at a soft hyphen. */
export const endsHyphenated = (last: string, next: string, hyphens: string): boolean =>
  (hyphens === 'auto' && /^\p{L}{2}$/u.test(last + next)) || (hyphens !== 'none' && last === '\u00AD');

/** A widget in front of a block that survives its neighbours being replaced. In text, its two sides
 *  are one position: `relaxedSide` leaves the caret on the one the browser put it, a line's end or start. */
export const spacerDeco = (pos: number, toDOM: () => HTMLElement, key: string): Decoration =>
  Decoration.widget(pos, toDOM, { side: -1, relaxedSide: true, key, spacer: toDOM });

/** A decoration repairDecos can restore when a mapping drops it. */
export const isRepairable = (spec: { block?: unknown; spacer?: unknown }): boolean =>
  spec.block !== undefined || spec.spacer !== undefined;

// The mapping drops a node decoration whose node a step replaced, and changing a block's
// type or attrs is exactly that step; a spacer between two blocks goes with either. Re-cut
// the node spans over the blocks the range now holds, and re-seat a spacer still before one.
// `fits`: the only blocks a span may stand on, where it draws one kind (a columns section's height).
export function repairDecos(
  before: DecorationSet, mapped: DecorationSet, tr: Transaction, mapping = decoMapping(tr), fits: (node: PMNode) => boolean = () => true,
): DecorationSet {
  const decos = mapped.find(undefined, undefined, (spec) => !isBlockDeco(spec));
  for (const d of before.find(undefined, undefined, isBlockDeco)) {
    // A bound inside a deleted range means the block was replaced (an open), not restyled:
    // re-cut, its height would land on whatever blocks now fill the range.
    // Neighbours restyled in the same transaction delete both sides of every bound, so a
    // block whose content survived at its mapped place was restyled all the same.
    const inside = (p: number) => mapping.mapResult(p, -1).deleted && mapping.mapResult(p, 1).deleted;
    const old = tr.before.nodeAt(d.from);
    const kept = !!old && !!tr.doc.nodeAt(mapping.map(d.from, -1))?.content.eq(old.content);
    if (!kept && (inside(d.from) || inside(d.to))) continue;
    const to = mapping.map(d.to, 1);
    for (let pos = mapping.map(d.from, -1); pos < to;) {
      const node = tr.doc.nodeAt(pos);
      if (!node?.isBlock) break;
      if (fits(node)) decos.push(blockDeco(pos, pos + node.nodeSize, d.spec.block));
      pos += node.nodeSize;
    }
  }
  for (const d of before.find(undefined, undefined, (spec) => spec.spacer !== undefined)) {
    if (!mapping.mapResult(d.from, -1).deleted) continue;
    const pos = mapping.map(d.from, 1);
    if (tr.doc.resolve(pos).nodeAfter?.isBlock) decos.push(spacerDeco(pos, d.spec.spacer, d.spec.key));
  }
  return DecorationSet.create(tr.doc, decos);
}

const ATOMIC_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'H10']);
const SPLITTABLE_TAGS = new Set(['P']);
const CONTAINER_TAGS = new Set(['UL', 'OL', 'LI', 'BLOCKQUOTE']);

export const PageBreaks = Extension.create({
  name: 'pageBreaks',

  addProseMirrorPlugins() {
    let decorations = DecorationSet.empty;
    let isUpdating = false;
    // The last pass's frame margins, which a grid cell that catches up later still takes
    // (Editor.svelte updates a cell off the caret's page only after a pause).
    let framesOf: { view: EditorView; doc: PMNode; grid: PageGrid; notes: ReadonlyMap<number, number> } | null = null;
    const framesCopied = new WeakMap<EditorView, object>();
    let rafId: number | null = null;
    // A long document paginates slower than keys come, so an edit's pass waits for this
    // much quiet: while the typing goes on, only the keystroke itself costs.
    const EDIT_IDLE_MS = 300;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    // Others' edits wait for the same quiet, but never longer than this since the first:
    // while others type on, a pass per arriving batch would take the whole main thread.
    const REMOTE_MAX_MS = 1000;
    let remoteSince: number | null = null;
    // An edit whose pass the pause skips (no block moved) still gets one this much later, off
    // the busy state: a pass holds the decorations against the layout found, so a stale one
    // a mistake left behind heals without another edit.
    const VERIFY_IDLE_MS = 1500;
    let verifyTimer: ReturnType<typeof setTimeout> | null = null;
    // Where the content ended after the last pass: the same bottom after edits confined to
    // one textblock means no block moved, and the pass has nothing to find.
    let lastBottom = -1;
    // The textblock every edit since the last pass stayed inside; false once one didn't.
    let editBlock: number | null | false = null;
    let lastPlacementsKey = '';
    // The page count the pass that found the current layout counted for it.
    let lastPages = 0;
    // Each layout placed since the last outside change, with its page count. Layouts can
    // imply each other in a cycle (a float's overhang, an index breaking itself across
    // pages), so a key seen again closes one; `cycleKept` is its preferred layout, standing.
    let seenLayouts = new Map<string, number>();
    let cycleKept: string | null = null;
    let lastAnnounced = '';
    let lastDraft = false;
    // Each pass measures against the spacers left by the previous pass, so a changed
    // result needs one more pass to re-measure and settle (see calculate). Bounded so
    // a layout cycle can't loop forever; reset per external change.
    let convergePasses = 0;
    const MAX_CONVERGE_PASSES = 4;
    // A frame placed on its page finds its gap only once the pages before it stand, so with
    // such frames each pass may settle just one page more: one that does costs no budget.
    let lastPlaced: string[] = [];
    let settledPlacements = 0;
    // The pass could not read how text wraps below a break it moves: the next one does.
    let wrapsUnread = false;
    // Hard bound on the passes since the reader last did something (a key, a click, a drop)
    // or the document was edited: no recalc can lift it, so a feedback loop no guard knows
    // stops, the layout it reached stands and the busy state clears.
    let passesSinceInput = 0;
    const MAX_PASSES_PER_INPUT = 64;
    // Whether the decorations standing lengthen a cell's row span by a break in it.
    let spansCut = false;
    // Whether a page may cut the rows of a spanning cell, whose last one then grows with its breaks.
    let breaksSpan = false;

    const plugin = new Plugin<PageBreakState>({
      key: pageBreakKey,
      // Counters `update` watches. The plugin's own decoration dispatches carry neither
      // FORCE_PAGE_RECALC nor a doc change, so this never self-triggers.
      state: {
        init: () => ({ recalc: 0, answer: 0, edit: 0, remote: 0, shown: 0, textBlock: null, answered: null, draftBreaks: [], draftStarts: [], draftPages: [] }),
        apply(tr, value) {
          // A page start keeps to the text before it, so a line typed there stays below it.
          const set: { breaks: number[]; starts: number[]; pages: number[] } | undefined = tr.getMeta(DRAFT_BREAKS);
          const map = (ps: number[]) => (tr.docChanged && ps.length ? ps.map((p) => tr.mapping.map(p, -1)) : ps);
          const draftBreaks = set?.breaks ?? map(value.draftBreaks);
          const draftStarts = set?.starts ?? map(value.draftStarts);
          const draftPages = set?.pages ?? value.draftPages;
          // The spacers follow the text until the next pass: left unmapped, an edit above
          // them puts every widget one position off and the view tears them all down.
          if (tr.docChanged) {
            let dropped = false;
            let lost = false;
            const mapping = decoMapping(tr);
            const mapped = decorations.map(mapping, tr.doc,
              { onRemove: (spec) => { if (isRepairable(spec)) dropped = true; else lost = true; } });
            // The layout key names the decorations' positions: one the mapping moved no longer
            // stands where its key says, so the next pass places anew (and measures on from it).
            const moved = decorations.find().some((d) => mapping.map(d.from, -1) !== d.from || mapping.map(d.from, 1) !== d.from);
            if (dropped) {
              const spacers = (set: DecorationSet) => set.find(undefined, undefined, (spec) => spec.spacer !== undefined).length;
              const repaired = repairDecos(decorations, mapped, tr, mapping);
              lost ||= spacers(repaired) < spacers(decorations);
              decorations = repaired;
            } else decorations = mapped;
            // A spacer the mapping took for good (the whole document replaced, the text
            // around a line break) leaves the decorations short of the layout last placed:
            // a pass finding that layout again must place it, not take it as standing.
            if (moved) lastPlacementsKey = '';
            if (lost) {
              lastPlacementsKey = '';
              seenLayouts = new Map();
              cycleKept = null;
            }
          }
          if (tr.getMeta(LAYOUT_RESTART)) {
            seenLayouts = new Map();
            cycleKept = null;
          }
          const force = !!tr.getMeta(FORCE_PAGE_RECALC);
          const answered = force && !!tr.getMeta(LAYOUT_ANSWER);
          const recalc = value.recalc + (force && !answered ? 1 : 0);
          const answer = value.answer + (answered ? 1 : 0);
          // A transaction appended to a layout-only write is layout too, as the history sees it.
          const root: Transaction = tr.getMeta('appendedTransaction') ?? tr;
          const recorded = tr.getMeta('addToHistory') !== false && root.getMeta('addToHistory') !== false;
          const edit = value.edit + (tr.docChanged && recorded ? 1 : 0);
          const remote = value.remote + (tr.docChanged && tr.getMeta(ySyncPluginKey)?.isChangeOrigin ? 1 : 0);
          const shown = value.shown + (tr.scrolledIntoView ? 1 : 0);
          if (recalc === value.recalc && answer === value.answer && edit === value.edit && remote === value.remote) {
            return draftBreaks === value.draftBreaks && draftStarts === value.draftStarts && shown === value.shown
              ? value : { ...value, shown, draftBreaks, draftStarts, draftPages };
          }
          const own = tr.docChanged ? textOnlyBlock(tr) : null;
          // An appended transaction rides its root's dispatch: both must name the block.
          const appended = tr.getMeta('appendedTransaction') !== undefined;
          return { recalc, answer, edit, remote, shown, textBlock: appended && value.textBlock !== own ? null : own, answered: tr.getMeta(ANSWERED_BLOCK) ?? null, draftBreaks, draftStarts, draftPages };
        },
      },
      props: {
        decorations() {
          return decorations;
        },
      },
      view(editorView) {
        if (isSplitPane(editorView)) {
          panes.add(editorView);
          return {
            update: (view, prev) => {
              restoreSpans(view, spansCut);
              // Its own edited blocks' frames, before paint: the pass copies the rest later.
              placeEditedFrames(view, prev.doc);
              const f = framesOf;
              if (!f || view.state.doc !== f.doc || framesCopied.get(view) === f) return;
              framesCopied.set(view, f);
              copyPageFrames(f.view, view, f.grid, f.notes);
            },
            destroy: () => panes.delete(editorView),
          };
        }
        let lastSnapshot: PageBreakDebugSnapshot | null = null;
        let lastSnapshotDoc: PMNode | null = null;

        paginating.set(editorView, () => isUpdating || rafId !== null || idleTimer !== null);
        layingOut.set(editorView, () => isUpdating || rafId !== null);
        debugAccessors.set(editorView, (): PageBreakDebugSnapshot | null => {
          const snap: PageBreakDebugSnapshot | null = lastSnapshot;
          if (snap === null) return null;
          const dom = editorView.dom;
          const tipRect = dom.getBoundingClientRect();
          const renderedSpacers = Array.from(
            dom.querySelectorAll<HTMLElement>('[data-page-break-spacer]'),
          ).map((sp) => {
            const r = sp.getBoundingClientRect();
            return {
              height: sp.offsetHeight,
              offsetTopInDoc: r.top - tipRect.top,
              viewportTop: r.top,
            };
          });
          const overlay = captureOverlay(tipRect);
          const drawn = captureDrawn(tipRect, overlay.scale);
          return { ...snap, renderedSpacers, overlay, drawn, problems: debugProblems(snap, drawn, overlay, tipRect) };
        });
        // The browser tests' way to the same snapshot and problems: the build exports no module to them.
        (editorView.dom as HTMLElement & { pageBreakDebug?: () => PageBreakDebugSnapshot | null }).pageBreakDebug = debugAccessors.get(editorView);

        pageGaps.set(editorView, (el, px) => {
          const table = el.closest('table'), pages = lastSnapshot?.pages;
          if (!pages?.length || isPageless(editorView) || table?.parentElement?.closest('td, th')) return 0;
          const top = topInEditor(editorView, el), end = top + px;
          const head = (table?.parentElement && repeatedHeader(table.parentElement)?.height) || 0;
          let gap = 0, i = Math.max(0, pages.findLastIndex((p) => p.top <= top + 0.5));
          // Past the last page further ones like it follow.
          for (let down = 0; ; ) {
            const page = pages[i], next = pages[i + 1], foot = page.contentBottom + down;
            if (end <= foot + 0.5) return gap;
            if (next) i++;
            else down += page.bottom - page.top + PAGE_GAP;
            gap += Math.min(end, (next ?? page).contentTop + down + head) - foot;
          }
        });

        // Every top-level block and every body row of a top-level table where it is painted
        // now, in document px. Left out: what a spacer splits (it crosses a page by design).
        function captureDrawn(tipRect: DOMRect, scale: number): PageBreakDebugSnapshot['drawn'] {
          const dom = editorView.dom;
          const out: PageBreakDebugSnapshot['drawn'] = [];
          const pageOf = (y: number) => lastSnapshot?.pages.find((p) => y < p.bottom + PAGE_GAP)?.page ?? 0;
          const add = (kind: 'block' | 'row', el: HTMLElement) => {
            if (el.matches('[data-page-break-spacer], .ProseMirror-widget') || el.querySelector('[data-page-break-spacer]')) return;
            const r = el.getBoundingClientRect();
            if (r.height < 0.5) return;
            const top = (r.top - tipRect.top) / scale;
            let pos: number | null = null;
            try { pos = editorView.posAtDOM(el, 0) - 1; } catch { /* not a document node */ }
            out.push({ kind, pos, tag: el.tagName, top, bottom: (r.bottom - tipRect.top) / scale, page: pageOf(top) });
          };
          for (const child of Array.from(dom.children) as HTMLElement[]) {
            const rows = child.querySelectorAll<HTMLElement>('tr');
            if (!rows.length) { add('block', child); continue; }
            for (const tr of Array.from(rows)) if (!tr.parentElement?.closest('td, th')) add('row', tr);
          }
          return out;
        }

        // What the drawn page disagrees with: content in a margin or a gap, spacers not where
        // the pass placed them, a table break band computed but not painted, a stale pass.
        function debugProblems(snap: PageBreakDebugSnapshot, drawn: PageBreakDebugSnapshot['drawn'], overlay: OverlayDebug, tipRect: DOMRect): string[] {
          const problems: string[] = [];
          const stale = lastSnapshotDoc !== editorView.state.doc;
          if (stale) problems.push('the document changed after the last pass: placements and leaves describe an older document');
          const f = (n: number) => n.toFixed(1);
          for (const d of drawn) {
            const p = snap.pages.find((q) => q.page === d.page);
            if (!p || d.bottom - d.top > p.contentBottom - p.contentTop) continue;
            const what = `${d.kind === 'row' ? 'table row' : `block <${d.tag.toLowerCase()}>`} at pos ${d.pos ?? '?'}`;
            if (d.top >= p.bottom - 0.5) problems.push(`${what} is drawn in the gap below page ${p.page} (top ${f(d.top)})`);
            else if (d.bottom > p.contentBottom + 1) problems.push(`${what} reaches ${f(d.bottom - p.contentBottom)}px into the bottom margin of page ${p.page}${d.bottom > p.bottom ? ' and past the sheet' : ''}`);
            else if (d.top < p.contentTop - 1) problems.push(`${what} starts ${f(p.contentTop - d.top)}px into the top margin of page ${p.page}`);
          }
          problems.push(...lineProblems(snap, tipRect, overlay.scale));
          // Spacers as decorated against the pass's placements: a mapped spacer the pass took
          // for its own leaves the rows between the two positions on the wrong page. A pass
          // that kept the layout of an edit (no block moved) left its placements' positions old.
          if (!stale) {
            const placed = snap.placements.filter((p) => p.docPos !== null && p.spacerKind !== 'none').map((p) => p.docPos!);
            const shown = decorations.find(undefined, undefined, (spec) => spec.spacer !== undefined).map((d) => d.from);
            const missing = placed.filter((p) => !shown.includes(p));
            const extra = shown.filter((p) => !placed.includes(p));
            if (missing.length || extra.length) problems.push(`spacers drawn at pos ${extra.join(', ') || '-'} but placed at pos ${missing.join(', ') || '-'}`);
          }
          for (const b of snap.tableBreakBands) {
            const painted = b.rowBreak
              ? overlay.stripes.some((s) => Math.abs(s.top - (b.closeY + b.marginBottom - 1)) < 2)
              : overlay.bands.some((x) => Math.abs(x.top - b.closeY) < 2);
            if (!painted) problems.push(`table break band at ${f(b.closeY)} computed but not drawn (${b.rowBreak ? 'gap stripe' : 'mask'} missing)`);
          }
          return problems;
        }

        // The same rule line by line, for what the block test leaves out: the lines of a block
        // or row a spacer splits. Left out: notes (their own area) and out-of-flow boxes. A
        // glyph box is not its line box (rounded ascent, half-leading), so it gets a px more.
        function lineProblems(snap: PageBreakDebugSnapshot, tipRect: DOMRect, scale: number): string[] {
          const out: string[] = [];
          const dom = editorView.dom;
          const pageOf = (y: number) => snap.pages.find((p) => y < p.bottom + PAGE_GAP);
          const exempt = new Map<Element, boolean>();
          const isExempt = (el: HTMLElement): boolean => {
            // Its unit: the body row of a top-level table it sits in, else the top-level block.
            let tr = el.closest('tr');
            while (tr?.parentElement?.closest('td, th')) tr = tr.parentElement.closest('td, th')!.closest('tr');
            let block: Element = tr ?? el;
            while (!tr && block.parentElement && block.parentElement !== dom) block = block.parentElement;
            let v = exempt.get(block);
            if (v === undefined) {
              v = block.matches('.note-section') || !block.querySelector('[data-page-break-spacer]');
              exempt.set(block, v);
            }
            return v || !!el.closest('.textbox-node, .frame-group, [data-textbox]') || getComputedStyle(el).position === 'absolute';
          };
          const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);
          const range = document.createRange();
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const el = n.parentElement;
            if (!el || !n.nodeValue?.trim() || isExempt(el)) continue;
            if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
            const lh = parseFloat(getComputedStyle(el).lineHeight);
            range.selectNodeContents(n);
            for (const r of Array.from(range.getClientRects())) {
              if (r.width < 0.5 || r.height < 0.5) continue;
              // A glyph box taller than its line (a spacing below single) reaches past the line by half the difference.
              const over = Number.isFinite(lh) ? Math.max(0, (r.height / scale - lh) / 2) : 0;
              const top = (r.top - tipRect.top) / scale + over;
              const bottom = (r.bottom - tipRect.top) / scale - over;
              const p = pageOf(top);
              if (!p) continue;
              const what = `line "${n.nodeValue.trim().slice(0, 20)}"`;
              if (top >= p.bottom - 0.5) out.push(`${what} is drawn in the gap below page ${p.page} (top ${top.toFixed(1)})`);
              else if (bottom > p.contentBottom + 2) out.push(`${what} reaches ${(bottom - p.contentBottom).toFixed(1)}px into the bottom margin of page ${p.page}`);
              else if (top < p.contentTop - 2) out.push(`${what} starts ${(p.contentTop - top).toFixed(1)}px into the top margin of page ${p.page}`);
            }
          }
          return out;
        }

        // Capture the rendered table-break overlay + table geometry from the live DOM.
        // .band-layer is a sibling inside .paper, reached by climbing to .paper. Viewport
        // rects are divided by the paper scale → unscaled doc px, same space as bands/leaves.
        function captureOverlay(tipRect: DOMRect): OverlayDebug {
          const dom = editorView.dom;
          const scale = drawnZoom(dom);
          const toDoc = (r: DOMRect) => ({
            top: (r.top - tipRect.top) / scale,
            bottom: (r.bottom - tipRect.top) / scale,
            left: (r.left - tipRect.left) / scale,
            right: (r.right - tipRect.left) / scale,
          });
          const paper = dom.closest('.paper') as HTMLElement | null;
          const bandLayer = paper?.querySelector('.band-layer') as HTMLElement | null;
          const bandEls = paper
            ? Array.from(paper.querySelectorAll<HTMLElement>('.table-break-band'))
            : [];
          const stripeEls = paper
            ? Array.from(paper.querySelectorAll<HTMLElement>('.page-gap-stripe'))
            : [];
          const cs = getComputedStyle(dom);
          return {
            scale,
            paperFound: !!paper,
            bandLayerFound: !!bandLayer,
            bandLayerOrigin: bandLayer
              ? (() => { const d = toDoc(bandLayer.getBoundingClientRect()); return { top: d.top, left: d.left }; })()
              : null,
            cssVars: {
              pageBg: cs.getPropertyValue('--color-page-bg').trim(),
              pageBorder: cs.getPropertyValue('--color-page-border').trim(),
              bg: cs.getPropertyValue('--color-bg').trim(),
            },
            bands: bandEls.map((e) => {
              const d = toDoc(e.getBoundingClientRect());
              const ecs = getComputedStyle(e);
              return {
                top: d.top, left: d.left, right: d.right, bottom: d.bottom,
                width: d.right - d.left, height: d.bottom - d.top,
                background: ecs.backgroundColor, zIndex: ecs.zIndex, position: ecs.position,
              };
            }),
            stripes: stripeEls.map((e) => {
              const d = toDoc(e.getBoundingClientRect());
              return { top: d.top, left: d.left, right: d.right, bottom: d.bottom, height: d.bottom - d.top };
            }),
            tables: Array.from(dom.querySelectorAll<HTMLElement>('table')).map((t) => {
              const d = toDoc(t.getBoundingClientRect());
              // x of each vertical cell border: use the first body row's cells' left edges
              // plus the row's right edge. These are the lines that bleed across gaps.
              const firstRow = t.querySelector('tbody > tr:not([data-page-break-spacer])') as HTMLElement | null;
              const cells = firstRow
                ? (Array.from(firstRow.children) as HTMLElement[]).filter(c => c.tagName === 'TD' || c.tagName === 'TH')
                : [];
              const verticalEdges: number[] = [];
              for (const c of cells) verticalEdges.push(toDoc(c.getBoundingClientRect()).left);
              if (cells.length) verticalEdges.push(toDoc(cells[cells.length - 1].getBoundingClientRect()).right);
              const firstCell = cells[0];
              return {
                top: d.top, left: d.left, right: d.right, bottom: d.bottom,
                borderColor: firstCell ? getComputedStyle(firstCell).borderTopColor : '',
                verticalEdges,
              };
            }),
          };
        }

        // Memoised per pass: a leaf is asked twice (its spacer, its page-top rule), and
        // each answer walks the parent's children linearly on both sides of posAtDOM.
        let posMemo = new Map<HTMLElement, number | null>();
        // The document's own children in one walk, each block one element and a widget at
        // the position of the block after it: asked one by one they cost a walk each. Null
        // where the elements do not pair off with the blocks; the last one is checked.
        let topMemo: Map<Element, number> | null | undefined;
        function topLevelPositions(): Map<Element, number> | null {
          const doc = editorView.state.doc;
          const map = new Map<Element, number>();
          let pos = 0, index = 0, last: HTMLElement | null = null;
          for (let el = editorView.dom.firstElementChild; el; el = el.nextElementSibling) {
            map.set(el, pos);
            if (/\bProseMirror-(widget|separator|trailingBreak)\b/.test(el.className)) continue;
            if (index >= doc.childCount) return null;
            pos += doc.child(index++).nodeSize;
            last = el as HTMLElement;
          }
          if (index !== doc.childCount || !last) return null;
          return docPosBeforeElement(last) === map.get(last) ? map : null;
        }
        function docPosBeforeElement(el: HTMLElement): number | null {
          const memo = posMemo.get(el);
          if (memo !== undefined) return memo;
          const parent = el.parentNode;
          if (!parent) return null;
          if (parent === editorView.dom && topMemo !== null) {
            if (topMemo === undefined) {
              topMemo = null; // the check below asks for the last block the slow way
              topMemo = topLevelPositions();
            }
            const at = topMemo?.get(el);
            if (at !== undefined) {
              posMemo.set(el, at);
              return at;
            }
          }
          let childIndex = 0;
          for (let n = parent.firstChild; n && n !== el; n = n.nextSibling) childIndex++;
          let pos: number | null;
          try {
            pos = editorView.posAtDOM(parent as Node, childIndex);
          } catch {
            pos = null;
          }
          posMemo.set(el, pos);
          return pos;
        }

        // The display scale (.paper has `transform: scale()`): .tiptap's painted height over
        // its laid-out one (drawnZoom). findLineSplit uses it to convert scaled glyph rects
        // back to document px.
        function getScaleFactor(): number {
          return drawnZoom(editorView.dom);
        }

        function previousNonSpacerSibling(el: HTMLElement): HTMLElement | null {
          let prev = el.previousElementSibling as HTMLElement | null;
          while (prev && (prev.dataset?.pageBreakSpacer || prev.dataset?.pageHole !== undefined)) {
            prev = prev.previousElementSibling as HTMLElement | null;
          }
          return prev;
        }

        // Render the spacer OUTSIDE any <li> wrapper so the bullet marker stays
        // aligned with its text. Walk up <li> ancestors, but stop once `target` has a
        // prior sibling, or we'd also push earlier paragraphs already placed in the LI.
        function preLeafDocPos(leafEl: HTMLElement): number | null {
          let target = leafEl;
          while (
            target.parentElement &&
            target.parentElement.tagName === 'LI' &&
            !previousNonSpacerSibling(target)
          ) {
            target = target.parentElement;
          }
          return docPosBeforeElement(target);
        }

        // What a cell edge draws, as a border shorthand ('' where it draws nothing).
        function edgeLine(cell: Element | null, side: 'Top' | 'Bottom'): string {
          if (!cell) return '';
          const cs = getComputedStyle(cell);
          const width = side === 'Top' ? cs.borderTopWidth : cs.borderBottomWidth;
          const style = side === 'Top' ? cs.borderTopStyle : cs.borderBottomStyle;
          const color = side === 'Top' ? cs.borderTopColor : cs.borderBottomColor;
          return parseFloat(width) > 0 && style !== 'none' ? `${width} ${style} ${color}` : '';
        }

        // The lines closing the table where a break falls before row `tr` (see RowSpacer).
        // The first cell speaks for the row: a spacer bridges every column with one <td>.
        function splitLines(tr: HTMLElement): { close: string; open: string } {
          const cell = (r: Element | null | undefined) => r?.firstElementChild ?? null;
          const sep = edgeLine(cell(tr), 'Top') || edgeLine(cell(previousNonSpacerSibling(tr)), 'Bottom');
          if (sep) return { close: sep, open: sep };
          const rows = Array.from(tr.parentElement?.children ?? [])
            .filter((r) => r.tagName === 'TR' && !(r as HTMLElement).dataset?.pageBreakSpacer);
          return {
            close: edgeLine(cell(rows[0]), 'Top'),
            open: edgeLine(cell(rows[rows.length - 1]), 'Bottom'),
          };
        }

        // A row opening a page sits below the reopening line at its declared width, as in
        // LibreOffice; the collapsed CSS line keeps only half its painted pixels in the row.
        function rowOpenLift(leaf: Leaf): number {
          if (!leaf.tableRow || leaf.tableRow.isFirstRow) return 0;
          let declared = 0, painted = 0;
          for (const [cell, side] of [[leaf.el.firstElementChild, 'Top'], [previousNonSpacerSibling(leaf.el)?.firstElementChild, 'Bottom']] as const) {
            if (!cell) continue;
            const b = parseBorderAttr(cell.getAttribute(`data-border-${side.toLowerCase()}`));
            declared = Math.max(declared, b === 'none' ? 0 : ((b?.widthPt ?? 0.5) * 96) / 72);
            painted = Math.max(painted, parseFloat(getComputedStyle(cell)[`border${side}Width`]) || 0);
          }
          return Math.max(0, declared - painted / 2);
        }

        // How many leading rows a table repeats, in a row running on alone the copies the columns gave it.
        function repeatedRows(tableEl: HTMLElement | null | undefined): number {
          const own = headerRowCount(tableEl?.dataset.repeatHeader);
          return own || !tableEl?.closest('[data-col-lone]') ? own : tableEl.querySelectorAll(':scope > tbody > tr[data-col-header]').length;
        }

        // The rows a table repeats, as markup plus their rendered height. The copy
        // carries the table's own <colgroup>, so the columns line up.
        function repeatedHeader(wrapperEl: HTMLElement): { html: string; height: number } | null {
          const tableEl = wrapperEl.querySelector('table') as HTMLElement | null;
          const count = repeatedRows(tableEl);
          if (!tableEl || !count) return null;
          const rows = (Array.from(tableEl.children).find((c) => c.tagName === 'TBODY')?.children ?? []) as HTMLCollectionOf<HTMLElement>;
          const head = Array.from(rows).filter((r) => r.tagName === 'TR' && !r.dataset?.pageBreakSpacer).slice(0, count);
          if (!head.length) return null;
          const colgroup = tableEl.querySelector('colgroup');
          const height = head.reduce((sum, r) => sum + r.offsetHeight, 0);
          const html = `<table${tableEl.dir ? ` dir="${tableEl.dir}"` : ''} style="width:100%;table-layout:fixed;border-collapse:collapse">`
            + (colgroup?.outerHTML ?? '')
            + `<tbody>${head.map(headerRowCopy).join('')}</tbody></table>`;
          // A cell spanning on into the body shows no more than the rows it repeats in hold.
          const reaches = head.some((r, i) => Array.from(r.children).some((c) => i + (Number((c as HTMLElement).dataset.rowspan) || (c as HTMLTableCellElement).rowSpan || 1) > head.length));
          return { html: reaches ? `<div style="height:${height}px;overflow:hidden">${html}</div>` : html, height };
        }

        // The element a leaf's spacer lands in (see leafSpacer): the leaf itself for a line
        // split, the table for a spacer row, else the parent of the block it goes before.
        function spacerHost(leaf: Leaf, split: boolean, row: boolean): HTMLElement {
          if (split) return leaf.el;
          if (row) return (leaf.el.closest('table') ?? leaf.el) as HTMLElement;
          let target = leaf.el;
          while (target.parentElement?.tagName === 'LI' && !previousNonSpacerSibling(target)) target = target.parentElement;
          return target.parentElement ?? target;
        }

        // Where to place a leaf's page-break spacer, and whether it must be a
        // table row (so the widget is valid markup inside a <tbody>).
        function leafSpacer(leaf: Leaf): { docPos: number | null; row: RowSpacer | null } {
          if (leaf.tableRow) {
            // First row crossing the boundary → push the whole table with a block
            // spacer before the wrapper (otherwise the table's top would be
            // orphaned above an in-table gap).
            if (leaf.tableRow.isFirstRow) {
              // A fragment that opens with the table goes along: the columns flow cuts it anew,
              // and a spacer inside it would end up in the fragment before.
              const { wrapperEl } = leaf.tableRow, lone = wrapperEl.closest<HTMLElement>('[data-col-lone]');
              return { docPos: preLeafDocPos(lone && !previousNonSpacerSibling(wrapperEl) ? lone : wrapperEl), row: null };
            }
            // Later rows → a spacer <tr> before the row pushes it (and the rows
            // after it) to the next page while the table stays one element.
            const { columns, ...reach } = spanReach(leaf.el, leaf.tableRow.columns) ?? { columns: [leaf.tableRow.columns] };
            return {
              docPos: docPosBeforeElement(leaf.el),
              row: {
                columns,
                ...splitLines(leaf.el),
                header: leaf.tableRow.inHead ? null : repeatedHeader(leaf.tableRow.wrapperEl),
                reach: 'left' in reach ? reach : undefined,
              },
            };
          }
          return { docPos: preLeafDocPos(leaf.el), row: null };
        }

        // One Range for every measurement: a live Range is a document listener, and a pass
        // that leaves hundreds behind slows every DOM removal until the next collection.
        const lineRange = document.createRange();

        // Walks text nodes and inline images inside `el`, skipping any that live inside
        // a spacer widget, and returns one rect per visual line (in viewport coords), with
        // `atom` when an in-line atom gives the line its top and its lowest atom's bottom.
        type LineRect = { top: number; bottom: number; left: number; right: number; atom: boolean; atomBottom?: number };
        // The lines read while the leaves are placed, when nothing moves: a block over many
        // pages asks for its own at every page end.
        let placedLines: Map<HTMLElement, LineRect[]> | null = null;
        let passFloats: HTMLElement[] | null = null;
        // The footnotes too long for a page, which go on at the foot of the next ones.
        let longNotes = new Map<string, NoteLines>();
        const linesOfNote = (boxes: FootnoteBox[], scale: number) => noteLines(boxes, (el) => readLineRects(el).map((l) => l.top), scale);
        // Runs `read` with the notes narrowed for a later page's paper (`--note-cut-*`) at their own
        // section's width, which alone tells where they go, so no pass reads its last answer.
        function atOwnWidth<T>(read: () => T): T {
          const dom = editorView.dom;
          if (!dom.querySelector('.note[style*="--note-cut-"]')) return read();
          dom.style.setProperty('--note-cut', '0');
          const out = read();
          dom.style.removeProperty('--note-cut');
          return out;
        }
        // How far below an anchor's top its line ends, the page breaks in its block left out.
        function lineFootBelow(ref: HTMLElement, scale: number): number {
          const block = ref.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10');
          if (!block) return ref.offsetHeight;
          const box = ref.getBoundingClientRect(), lines = readLineRects(block), mid = (box.top + box.bottom) / 2;
          const at = Math.max(0, lines.findLastIndex((l) => l.top <= mid));
          let end = lines[at + 1]?.top ?? Math.max(block.getBoundingClientRect().bottom, lines[at]?.bottom ?? box.bottom);
          for (const sp of block.querySelectorAll<HTMLElement>('[data-page-break-spacer]')) {
            const r = sp.getBoundingClientRect();
            if (r.top > mid && r.top < end) end -= r.height;
          }
          return (end - box.top) / scale;
        }
        function getLineRects(el: HTMLElement): LineRect[] {
          const lines = placedLines?.get(el) ?? readLineRects(el);
          placedLines?.set(el, lines);
          return lines;
        }

        function readLineRects(el: HTMLElement): LineRect[] {
          const allRects: DOMRect[] = [];
          // An as-character image is a line box of its own: without it a paragraph of
          // images has no lines at all and can only paginate whole.
          // So is an in-line text box or formula, whose own text lines are no lines of the
          // block: counted, they made phantom lines a split could pick but never land on. A frame
          // out of the line is on none: over the text it would swallow the lines it covers.
          const atomRects = new Set<DOMRect>();
          for (const img of Array.from(el.querySelectorAll<HTMLElement>('.image-node, .textbox-node, .formula'))) {
            if (img.style.float || img.style.position || img.dataset.wrap) continue;
            const rect = img.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              allRects.push(rect);
              atomRects.add(rect);
            }
          }
          // A line break with nothing on its line before it draws a line of its own, without text.
          let empty = true;
          const emptyLines: DOMRect[] = [];
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
            acceptNode(node) {
              if (node instanceof HTMLElement && node.tagName !== 'BR') {
                if (node.matches('.image-node, .textbox-node, .formula') && !node.style.float && !node.style.position) empty = false;
                return NodeFilter.FILTER_SKIP;
              }
              let parent = node.parentElement;
              while (parent && parent !== el) {
                if ((parent as HTMLElement).dataset?.pageBreakSpacer) {
                  return NodeFilter.FILTER_REJECT;
                }
                if (parent.classList.contains('textbox-node') || parent.classList.contains('formula')) {
                  return NodeFilter.FILTER_REJECT;
                }
                parent = parent.parentElement;
              }
              return NodeFilter.FILTER_ACCEPT;
            },
          });
          // Marks over a run start its line box above its glyphs (emphasisMarks.ts).
          const reach = new Map<DOMRect, number>();
          const runReach = new Map<Element, number>();
          const zoom = drawnZoom(el);
          let textNode: Node | null;
          while ((textNode = walker.nextNode())) {
            if (textNode instanceof HTMLElement) {
              if (empty) emptyLines.push(...Array.from(textNode.getClientRects()).filter((r) => r.height > 0));
              empty = true;
              continue;
            }
            if (!textNode.textContent || textNode.textContent.length === 0) continue;
            empty = false;
            lineRange.selectNodeContents(textNode);
            const up = emphasisReach(textNode, runReach) * zoom;
            for (const rect of Array.from(lineRange.getClientRects())) {
              if (rect.width > 0 && rect.height > 0) allRects.push(rect);
              if (up > 0) reach.set(rect, up);
            }
          }
          // The one line of an empty paragraph is its box, not text to break.
          if (allRects.length || emptyLines.length > 1) allRects.push(...emptyLines);
          allRects.sort((a, b) => a.top - b.top);
          // Estimate the line advance (top-to-top distance) from the gaps between
          // rects, ignoring near-zero gaps (multiple runs on one line).
          const gaps: number[] = [];
          for (let i = 1; i < allRects.length; i++) {
            const g = allRects[i].top - allRects[i - 1].top;
            if (g > 2) gaps.push(g);
          }
          gaps.sort((a, b) => a - b);
          // No line is lower than the block's own line height, in which a larger run may start higher up.
          const advance = gaps.length ? Math.max(gaps[gaps.length >> 1], (parseFloat(getComputedStyle(el).lineHeight) || 0) * zoom) : 0;
          // Group rects into lines by their middles, not overlap: a font taller than the advance would
          // chain paragraphs into one phantom line, and a larger run starts far above its line. Tolerance is
          // a fraction of the advance, and of the tallest text: a gap a float leaves is no line advance.
          const tallest = allRects.reduce((h, r) => (atomRects.has(r) ? h : Math.max(h, r.height)), 0) || Infinity;
          // Without a gap all of it is one line, a raised run's middle well above its neighbour's.
          const tol = advance > 0 || tallest < Infinity ? Math.min(advance || Infinity, tallest) * 0.6 : 3;
          const lines: LineRect[] = [];
          let lineMid = -Infinity;
          // How far down an image on the current line reaches: text beside it starts well below its top.
          let lineEnd = -Infinity;
          for (const r of allRects) {
            const isAtom = atomRects.has(r);
            const mid = (r.top + r.bottom) / 2;
            if (mid - lineMid > tol && r.top >= lineEnd) {
              lines.push({ top: r.top - (reach.get(r) ?? 0), bottom: r.bottom, left: r.left, right: r.right, atom: isAtom, atomBottom: isAtom ? r.bottom : undefined });
              lineMid = mid;
              lineEnd = isAtom ? r.bottom - 1 : -Infinity;
            } else {
              const last = lines[lines.length - 1];
              last.top = Math.min(last.top, r.top - (reach.get(r) ?? 0));
              last.bottom = Math.max(last.bottom, r.bottom);
              last.left = Math.min(last.left, r.left);
              last.right = Math.max(last.right, r.right);
              if (isAtom) {
                lineEnd = Math.max(lineEnd, r.bottom - 1);
                last.atomBottom = Math.max(last.atomBottom ?? -Infinity, r.bottom);
              }
            }
          }
          return lines;
        }

        // A block that draws its box below its space above (editor.css .pm-box-space) is
        // measured from the top of that space, as one whose space is padding; `lines` counts
        // it where the last pass took it off at a page top too.
        function boxSpace(el: HTMLElement, lines = false): number {
          if (!el.classList.contains('pm-box-space') || spaceAboveIsMargin()) return 0;
          const cs = getComputedStyle(el);
          return parseFloat(cs.marginTop) > 0.5 || (lines && !el.closest('td, th')) ? parseFloat(cs.getPropertyValue('--space-before')) || 0 : 0;
        }

        // How far down in its box a block's text begins that finds no room beside a float of a
        // block before it (px): the leaf starts there, where a break before the block stands too.
        // Below zero where the leaf starts higher up: at a band risen into its space above, or at
        // the padding the last pass took off at a page top.
        let leadBelow = new WeakMap<HTMLElement, number>();
        // The floats that count for it, measured once per collection: a document holds thousands
        // of blocks and hundreds of floats.
        let leadFloats: { el: HTMLElement; top: number; bottom: number }[] | null = null;
        function floatLead(el: HTMLElement, scale: number): number {
          leadFloats ??= readFloats()
            .filter((f) => f.dataset.pageFloat == null && !f.parentElement?.closest('.textbox-node, td, th, .columns-node'))
            .map((f) => { const r = f.getBoundingClientRect(); return { el: f, top: r.top, bottom: r.bottom }; });
          if (!leadFloats.length) return 0;
          const cs = getComputedStyle(el), box = el.getBoundingClientRect(), shift = lineShift(el, cs) * scale, start = box.top - shift;
          let bottom = start;
          for (const f of leadFloats) {
            if (f.top <= start + 1 && f.bottom > bottom && f.el.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) bottom = f.bottom;
          }
          if (bottom <= start + 1) return 0;
          const first = getLineRects(el)[0];
          if (first ? (first.top + first.bottom) / 2 <= bottom : box.bottom - shift <= bottom + 1) return 0;
          return Math.max(0, (bottom - start) / scale - (parseFloat(cs.paddingTop) || 0));
        }
        const readFloats = () => (passFloats ??= Array.from(editorView.dom.querySelectorAll<HTMLElement>('.image-node, .textbox-node')).filter((f) => f.style.float));

        // The floated frames of a block that go to a page with their anchor's line: one placed
        // on the page stays there, one taller than `room` fits no page and holds no line back.
        function movingFloats(el: HTMLElement, room: number): { el: HTMLElement; rect: DOMRect }[] {
          return Array.from(el.querySelectorAll<HTMLElement>('.image-node, .textbox-node'))
            .filter((f) => f.style.float && f.dataset.pageFloat == null && f.offsetHeight <= room && !insideBox(f, el))
            .map((f) => ({ el: f, rect: f.getBoundingClientRect() }));
        }
        // Whether a band placed on the page and leading its block sends it to the next one: at its place on
        // `page` it leaves the block, at `top`, too few lines above and below, or hangs over `end` from there.
        // Counted, not measured: drawn on the next page, the block would seem to fit on this one.
        function bandLeaves(leaf: Leaf, before: Leaf | undefined, top: number, page: number, end: number, scale: number, room: number, grid: PageGrid): boolean {
          if (leaf.inTableCell || !pageFloats.get(editorView.dom as HTMLElement)?.size) return false;
          let f = leaf.el.firstElementChild as HTMLElement | null;
          while (f && f.dataset.pageFloat == null && (f.style.float || f.classList.contains('ProseMirror-separator') || f.dataset.pageBreakSpacer)) f = f.nextElementSibling as HTMLElement | null;
          if (!f || f.dataset.pageFloat == null || f.dataset.wrap !== 'topBottom' || !f.offsetHeight || f.offsetHeight > room) return false;
          for (let n = f.previousSibling; n; n = n.previousSibling) if (n.nodeType === Node.TEXT_NODE && n.textContent) return false;
          const at = pageFloatTop(f, grid, page), cs = getComputedStyle(leaf.el), from = top + (parseFloat(cs.paddingTop) || 0);
          if (at >= end) return false;
          // Over blank paragraphs it rises to its place (roomAbove).
          if (at < from && before?.el.tagName === 'P' && !before.el.textContent) return false;
          const foot = Math.max(at, from) + f.offsetHeight;
          if (foot > end + LINE_FIT_SLACK_PX && at < from) return true;
          const lines = getLineRects(leaf.el);
          if (!lines.length) return false;
          const pitch = Math.max(parseFloat(cs.lineHeight) || 0, ...lines.map((l) => (l.bottom - l.top) / scale));
          const holds = (px: number) => Math.max(0, Math.floor((px + LINE_FIT_SLACK_PX) / pitch));
          const fit = holds(gapAbove(f, at - from)) + holds(end - foot - (parseFloat(f.style.marginBottom) || 0));
          const least = leaf.kind === 'atomic' ? lines.length : leaf.el.getAttribute('data-widow-control') === 'false' ? 1 : MIN_KEPT_LINES;
          return fit < lines.length && Math.min(fit, lines.length - least) < least;
        }

        // Whether a frame of the block's own stands whole above `line`, and below the line
        // `before` it: the line can open the next page, where the frame fills the one it ends. One
        // placed on the page counts where it stands below its anchor's line, else it goes along with it.
        const underFrame = (el: HTMLElement, line: LineRect, before?: LineRect) => readFloats().some((f) => {
          if (!el.contains(f) || insideBox(f, el) || (f.dataset.pageFloat != null && !(before && parseFloat(f.style.marginTop) > 0)) || !f.offsetHeight) return false;
          const r = f.getBoundingClientRect();
          return r.bottom <= (line.top + line.bottom) / 2 && (!before || r.top >= (before.top + before.bottom) / 2);
        });
        const insideBox = (f: HTMLElement, el: HTMLElement) => {
          const box = f.parentElement?.closest('.textbox-node');
          return !!box && el.contains(box);
        };
        const isFloatAt = (pos: number): boolean => {
          const node = editorView.state.doc.nodeAt(pos);
          if (!node || node.isText || !node.isInline) return false;
          const dom = editorView.nodeDOM(pos);
          return dom instanceof HTMLElement && !!dom.style.float;
        };
        // Whether a break at `pos`, before `line`, wraps the lines below anew: a float before it
        // reaches down beside the line, or one after it began above, on the line before.
        function rewraps(pos: number, line: LineRect): boolean {
          return readFloats().some((f) => {
            const r = f.getBoundingClientRect();
            if ((docPosBeforeElement(f) ?? Infinity) >= pos) return r.top < line.top - 1 && r.bottom > line.top;
            // The line's box begins above its glyphs.
            return r.top < line.top && r.bottom + (parseFloat(f.style.marginBottom) || parseFloat(getComputedStyle(f).marginBottom) || 0) * getScaleFactor()
              > 2 * line.top - line.bottom;
          });
        }

        // Whether an inline atom of several line boxes still runs on `line`. By their tops: a line
        // set tighter than its font has the glyphs of the one above reach into it.
        const runsInto = (rects: ArrayLike<DOMRect>, line: LineRect) => rects.length > 1 && rects[rects.length - 1].top > line.top - 2;

        // Offsets in a block, in unscaled px from its top without the page breaks in it: of a viewport
        // y, and of where a line's box begins. That lies half the leading above the glyphs, below their
        // top where the line is set tighter than its font; an atom topping its line begins it itself.
        function naturalLines(el: HTMLElement, scale: number) {
          const cs = getComputedStyle(el);
          const elRect = el.getBoundingClientRect();
          const above = boxSpace(el, true) - (leadBelow.get(el) ?? 0);
          // Spacer heights are unscaled, like the natural offsets.
          const spacers = Array.from(el.querySelectorAll<HTMLElement>('[data-page-break-spacer]'), (sp) => {
            const r = sp.getBoundingClientRect();
            return { top: r.top, height: subPixel(sp.offsetHeight, r.height / scale) };
          });
          const toNatural = (viewportY: number): number =>
            (viewportY - elRect.top) / scale - spacers.reduce((h, sp) => h + (sp.top < viewportY ? sp.height : 0), 0) + above;
          const height = subPixel(el.offsetHeight, elRect.height / scale) - spacers.reduce((h, sp) => h + sp.height, 0) + above;
          const px = (v: string) => parseFloat(v) || 0;
          const pitch = px(cs.lineHeight);
          const lift = cs.position === 'relative' ? Math.max(0, -px(cs.top)) : 0;
          // A spacing above single is drawn up by that half; the others shift the glyphs by a sum of their own.
          const own = cs.getPropertyValue('--line-shrink') === '1' || !!cs.getPropertyValue('--line-min');
          const lead = !own ? lift : pitch ? (pitch - (parseFloat(cs.getPropertyValue('--natural-line')) || 1.15) * px(cs.fontSize)) / 2 : 0;
          // Lines of a fixed height stand on a grid whatever the size of their runs, unless a picture
          // or a frame moves them: then the block is no whole number of lines high.
          const first = above + px(cs.borderTopWidth) + px(cs.paddingTop);
          const inner = height - first - px(cs.paddingBottom) - px(cs.borderBottomWidth);
          const count = cs.getPropertyValue('--line-fixed') && pitch ? Math.round(inner / pitch) : 0;
          const grid = count && Math.abs(inner / count - pitch) < 1 / 32 ? inner / count : 0;
          const boxTop = (l: LineRect): number => l.atom ? toNatural(l.top)
            : grid ? first + Math.max(0, Math.floor((toNatural((l.top + l.bottom) / 2) - first) / grid)) * grid
              : toNatural(l.top) - lead;
          return { cs, lift, toNatural, boxTop, height };
        }

        // What a keep-with-next block has to fit below itself, in unscaled doc px: as many
        // lines of the successor as widow-orphan control would keep together anyway, from
        // its first line; `box` when that is the whole block, from its box top (an empty one).
        function firstLinesHeight(el: HTMLElement, scale: number, want: number, whole: number, room: number): { h: number; box: boolean } {
          const lines = getLineRects(el);
          if (!lines.length) return { h: el.offsetHeight, box: true };
          // A block with fewer lines than orphan and widow control demand together has
          // no legal split point at all, so the pair needs room for the whole of it.
          let keep = lines.length < want * 2 ? lines.length : want;
          // Nor is there one inside an atom that wraps (a cross-reference's text, findLineSplit).
          const wrapped = lines[keep] ? Array.from(el.querySelectorAll('[contenteditable="false"]'), (a) => a.getClientRects()).filter((r) => r.length > 1) : [];
          while (lines[keep] && wrapped.some((r) => r[0].top < lines[keep].top - 0.5 && runsInto(r, lines[keep]))) keep++;
          const next = lines[keep];
          if (!next) return { h: whole, box: true };
          // To the next line's box top: the line box is what the split holds against the page
          // end, and it ends below its glyphs.
          const { toNatural, boxTop, lift, cs } = naturalLines(el, scale);
          let end = boxTop(next);
          // A float beside those lines has to fit with them (findLineSplit).
          for (const { rect } of movingFloats(el, room)) if (rect.top < next.top - 1) end = Math.max(end, toNatural(rect.bottom) + lineShift(el, cs) - lift);
          return { h: end - boxTop(lines[0]), box: false };
        }

        // `below`: the natural top of the split before, which this one has to lie under.
        // `opens`: the block opens a page, so its first line stays there, however tall.
        // `room`: a page's text height. A float over the page end takes its anchor's line along. 'fits'
        // where all of the block has room but its spacing. `minCarried`: the lines that go on at least.
        function findLineSplit(
          el: HTMLElement,
          overflowDistance: number,
          scale: number,
          minLines: number,
          room: number,
          tall = false,
          hang = 0,
          below = -Infinity,
          opens = false,
          minCarried = minLines,
        ): { naturalLineTop: number; docPos: number; hyphen: boolean; rewraps: boolean; under: boolean } | 'fits' | null {
          const lines = getLineRects(el);
          if (lines.length === 0) return null;
          // Glyph bottoms sit a hair above the layout line box and miss sub-pixel overflows: a line
          // ends where the next one's box begins, the last one with the block.
          // `lift`: how far above its flow place the block is drawn (editor.css), its atoms too.
          const { cs, lift, toNatural, boxTop, height: leafNaturalHeight } = naturalLines(el, scale);
          // A float's place: the block's shift leaves it where it is. At the page end it may hang as far
          // as that lift, as the leading does (raiseAtFoot).
          const shift = lineShift(el, cs), floatY = (viewportY: number) => toNatural(viewportY) + shift;
          const floatOver = (foot: number) => floatY(foot) - lift > overflowDistance + LINE_FIT_SLACK_PX;
          const lineTop = (l: LineRect) => l.atom ? toNatural(l.top) - lift : boxTop(l);

          // Where a frame across the column begins, its gap included but for the lines in it. The gap that
          // sinks one to its place on the page is the last layout's: all of it goes where no line is in it.
          const bandAt = (f: HTMLElement) => {
            const { top, bottom } = f.getBoundingClientRect(), gap = (parseFloat(f.style.marginTop) || 0) * scale;
            const held = (parseFloat(/inset\((-?[\d.]+)px/.exec(f.style.shapeOutside)?.[1] ?? '') || 0) * scale;
            const empty = f.dataset.pageFloat != null && !lines.some((l) => l.top > top - gap - 1 && l.bottom <= top + 1);
            return { top: top - Math.max(0, empty ? gap : gap - held), foot: bottom - (empty ? Math.max(0, gap) : 0) };
          };
          const bands = readFloats().filter((f) => f.dataset.wrap === 'topBottom' && el.contains(f) && !insideBox(f, el) && f.offsetHeight)
            .map((f) => ({ top: bandAt(f).top, foot: f.getBoundingClientRect().bottom, below: (parseFloat(f.style.marginBottom) || 0) * scale }))
            .sort((a, b) => a.top - b.top)
            // Two side by side (besideBands) take the room of one.
            .reduce<{ top: number; foot: number; below: number }[]>((all, b) => {
              const last = all[all.length - 1];
              if (!last || b.top >= last.foot - 1) all.push(b);
              else if (b.foot + b.below > last.foot + last.below) [last.foot, last.below] = [b.foot, b.below];
              return all;
            }, []);
          function lineBoxBottomNatural(i: number): number {
            const next = lines[i + 1], mid = (lines[i].top + lines[i].bottom) / 2;
            const end = next ? boxTop(next) : leafNaturalHeight;
            // One between the two is no part of the line, which ends where it begins. The last line
            // still counts to the block's end where one under it misses the page.
            const between = bands.filter((b) => b.top > mid && (!next || b.foot + b.below <= next.top + 1));
            if (next) return between.reduce((y, b) => y - (b.foot + b.below - b.top) / scale, end);
            if (between.some((b) => floatOver(b.foot))) return end;
            return Math.min(end, ...between.map((b) => floatY(b.top)));
          }

          let startPos: number;
          let endPos: number;
          let blockDepth: number;
          try {
            startPos = editorView.posAtDOM(el, 0);
            const $start = editorView.state.doc.resolve(startPos);
            endPos = startPos + $start.parent.content.size;
            blockDepth = $start.depth;
          } catch {
            return null;
          }

          // The viewport top of the line `pos` stands on. A float is on no line: the text after
          // it (before it at the block's end) says where its anchor is.
          const topOf = (pos: number): number => {
            let at = pos;
            while (at < endPos && isFloatAt(at)) at += editorView.state.doc.nodeAt(at)!.nodeSize;
            if (at < endPos || at === pos) return topAtPos(editorView, at);
            for (at = pos; at > startPos && isFloatAt(at - (editorView.state.doc.resolve(at).nodeBefore?.nodeSize ?? 0));) at -= editorView.state.doc.resolve(at).nodeBefore!.nodeSize;
            return coordsAt(editorView, at, -1).top;
          };

          // The last line no split may start on: the split before, or the end of a wrapped atom.
          const under = opens && below === -Infinity && underFrame(el, lines[0]);
          let floor = below === -Infinity ? (opens && !under ? 0 : -1) : lines.findLastIndex((l) => lineTop(l) <= below + 0.5);
          // A line's leading may hang past the page end (Leaf.hang), an in-line atom
          // may not: it is drawn `lift` above its flow place, as the whole block is.
          const misses = (i: number): boolean => {
            const atomBottom = lines[i].atomBottom;
            return Math.max(lineBoxBottomNatural(i) - hang, atomBottom === undefined ? -Infinity : toNatural(atomBottom) - lift) > overflowDistance + LINE_FIT_SLACK_PX;
          };
          let k = -1;
          for (let i = floor + 1; i < lines.length && k < 0; i++) if (misses(i)) k = i;
          for (const f of movingFloats(el, room)) {
            if (!floatOver(f.rect.bottom)) continue;
            const pos = docPosBeforeElement(f.el);
            if (pos === null) continue;
            const top = topOf(pos);
            const at = lines.findLastIndex((l) => l.top <= top + 1);
            if (at > floor && (k < 0 || at < k)) k = at;
          }
          // Below a band at the page's foot only the block's own spacing reaches past its end. One risen
          // into the space above has the block measured from higher up than its lines are here.
          if (k < 0 && bands.length && below === -Infinity && !misses(0) && bands.every((b) => toNatural(b.top) > -1)) return 'fits';
          if (k < 0 || (k === 0 && !under)) return null;
          // Widow: too few lines would carry over, so take one more down with them.
          if (lines.length - k < minCarried && lines.length - minCarried > floor) k = lines.length - minCarried;

          // The first position on line k. Binary search runs in viewport space
          // (coordsAtPos returns scaled viewport coords just like getClientRects).
          const firstPosOn = (targetViewportTop: number): number => {
            let lo = startPos;
            let hi = endPos;
            while (lo < hi) {
              const mid = (lo + hi) >> 1;
              // A position inside an in-line text box stands for the box: its content's own
              // lines are no lines of the block, and probing them skipped the line's start.
              const $mid = editorView.state.doc.resolve(mid);
              const probe = $mid.depth > blockDepth && $mid.node(blockDepth + 1).isInline ? $mid.before(blockDepth + 1) : mid;
              const box = probe !== mid && !isFloatAt(probe) ? editorView.nodeDOM(probe) : null;
              let midTop: number;
              try {
                midTop = box instanceof HTMLElement ? box.getBoundingClientRect().top : topOf(probe);
              } catch {
                lo = mid + 1;
                continue;
              }
              if (midTop >= targetViewportTop - 0.5) hi = Math.max(lo, probe);
              else lo = mid + 1;
            }
            // Inside an in-line text box the line starts before the box: a split in its
            // content would keep the box, as tall as the line, on this page.
            const $lo = editorView.state.doc.resolve(lo);
            return $lo.depth > blockDepth && $lo.node(blockDepth + 1).isInline ? $lo.before(blockDepth + 1) : lo;
          };
          // An inline atom wrapping across lines (a cross-reference's text) has no position
          // at the start of its later lines: a spacer after it would keep that line here and
          // break the next one apart, so the split moves up to the line the atom starts on.
          let lo = firstPosOn(lines[k].top);
          const [k0, lo0] = [k, lo];
          for (;;) {
            const before = lo > startPos ? editorView.state.doc.resolve(lo).nodeBefore : null;
            const dom = before && !before.isText && before.isInline ? editorView.nodeDOM(lo - before.nodeSize) : null;
            const rects = dom instanceof HTMLElement ? Array.from(dom.getClientRects()).filter((r) => r.height > 0) : [];
            if (!runsInto(rects, lines[k])) break;
            const from = rects[0].top + 0.5;
            const at = lines.findLastIndex((l) => l.top <= from);
            if (at < 0 || at >= k) break;
            if (at > floor) k = at;
            else {
              // Split there already: an atom longer than a page runs on, the next line after it splits.
              floor = lines.findLastIndex((l) => runsInto(rects, l));
              k = floor + 1;
              if (k >= lines.length) return null;
            }
            lo = firstPosOn(lines[k].top);
          }
          // A block taller than the page splits anyway, where the atom left no line start.
          if (k < minLines && tall && k0 >= minLines) [k, lo] = [k0, lo0];
          // Orphan: too few lines would stay behind — the caller pushes the whole
          // block to the next page instead, which is what Word/LibreOffice do.
          if (k < minLines && !(k === 0 && under)) return null;

          // The carried line's box top lands on the page start.
          let naturalLineTop = lineTop(lines[k]);
          lo = trueLineStart(editorView, lo, (lines[k].top + lines[k].bottom) / 2);
          // A float before the line's first letter that began higher up stays with the lines beside it.
          // A band with no room under them opens the page, above its line.
          let opensBand = false;
          while (isFloatAt(lo)) {
            const f = editorView.nodeDOM(lo) as HTMLElement;
            const r = f.getBoundingClientRect();
            const band = f.dataset.wrap === 'topBottom' ? bandAt(f) : null;
            if (band && floatOver(band.foot)) {
              naturalLineTop = Math.min(naturalLineTop, floatY(band.top));
              opensBand = true;
              break;
            }
            if (f.dataset.pageFloat == null && (r.top >= lines[k].top - 1 || floatOver(r.bottom))) break;
            lo += editorView.state.doc.nodeAt(lo)!.nodeSize;
          }
          // The spacer ends the line by force, so the hyphen the automatic break drew
          // has to be drawn again (`pb-hyphen`, editor.css).
          const hyphen = endsHyphenated(editorView.state.doc.textBetween(lo - 1, lo), editorView.state.doc.textBetween(lo, lo + 1), cs.hyphens);
          return { naturalLineTop, docPos: lo, hyphen, rewraps: rewraps(lo, lines[k]), under: k === 0 || (!opensBand && underFrame(el, lines[k], lines[k - 1])) };
        }

        // The larger-of spacing model draws the space above as a margin (editor.css): it lies
        // outside the box and collapses with the space below the block before it.
        const spaceAboveIsMargin = () =>
          editorView.dom.closest('.paper')?.getAttribute('data-spacing-model') === 'max';

        // The cells of turned text the last walk met: the rows each spans, its top as measured, the
        // page's room there and whether a repeated header stands above its later parts.
        let turnedCells: { cell: HTMLElement; rows: HTMLElement[]; wrapperEl: HTMLElement; top: number; room: number; repeats: boolean }[] = [];

        function collectLeaves(textHeight: (section: number) => number, scaleFactor: number, noteHeights: Map<string, number>, sepSpace: number): Leaf[] {
          let section = 0;
          let contentHeight = textHeight(0);
          turnedCells = [];
          const dom = editorView.dom;
          const marginModel = spaceAboveIsMargin();
          const leaves: Leaf[] = [];
          leadFloats = null;
          // cumulativeSpacerHeight accumulates spacer offsetHeights (unscaled
          // layout px), matching the offsetHeight-based naturalHeight.
          let cumulativeSpacerHeight = 0;
          // Space above that the page-top rule has already taken off the blocks walked
          // so far: added back, so what is measured is the document, not the last pass's
          // answer to it. Reading the answer back is what made the layout flip-flop.
          let cumulativeDropped = 0;
          // Only the first collected note opens a page; the rest follow it down. Endnotes that
          // run on below the text (editor.css --run-on) open none, footnotes after them do.
          let listOpen = false, runOn = false, noteAbove: string | undefined;
          let listed: Map<HTMLElement, number> | null = null;
          let domTop: number | undefined;
          const boxHeight = (el: HTMLElement) => subPixel(el.offsetHeight, el.getBoundingClientRect().height / scaleFactor);
          // What a review view takes off the page (editor.css) has no box: measured, it would
          // stand at the document's top and push the block after it further down every pass.
          const hides = !!dom.closest('.paper[data-hide-deletions], .paper[data-hide-insertions]');
          const undrawn = (el: HTMLElement) => hides && !el.getClientRects().length;

          // The leading below a lifted block's last line (2 × lift) may hang past the page
          // end, an in-line atom on that line may not: it is drawn `lift` above its flow place.
          function atomHang(el: HTMLElement, lift: number): number {
            if (!el.querySelector('.image-node, .textbox-node, .formula')) return 2 * lift;
            const atomBottom = getLineRects(el).at(-1)?.atomBottom;
            if (atomBottom === undefined) return 2 * lift;
            const below = (el.getBoundingClientRect().bottom - atomBottom) / scaleFactor;
            return Math.max(0, Math.min(2 * lift, below + lift));
          }

          // A leaf's border-box top within .tiptap, in document px. Summing offsetTop up
          // the offsetParent chain is unaffected by .paper's transform:scale, so it's the
          // same at every zoom; the chain ends at .tiptap so the origin is the page top.
          function topWithin(el: HTMLElement, elStyle?: CSSStyleDeclaration): number {
            let top = 0;
            let shifts = 0;
            let node: HTMLElement | null = el;
            while (node && node !== dom) {
              // A block spaced above single is drawn half a leading above its flow
              // position (editor.css), and offsetTop reports where it is drawn — so the
              // shift comes back off, or the flow inherits a paint correction.
              const cs = node === el && elStyle ? elStyle : getComputedStyle(node);
              const shift = cs.position === 'relative' ? parseFloat(cs.top) : 0;
              if (Number.isFinite(shift)) shifts += shift;
              top += node.offsetTop;
              node = node.offsetParent as HTMLElement | null;
            }
            domTop ??= dom.getBoundingClientRect().top;
            return subPixel(top, (el.getBoundingClientRect().top - domTop) / scaleFactor) - shifts;
          }

          // A leaf's top in the undecorated document: the rendered top with the spacers
          // above it taken out and the space they swallowed put back, so a pass never
          // measures its own previous answer. Every leaf must be born through this.
          function naturalTopOf(el: HTMLElement, elStyle?: CSSStyleDeclaration): number {
            return topWithin(el, elStyle) - cumulativeSpacerHeight + cumulativeDropped;
          }

          // Runs `read` with the spacer before a block taken away, where that spacer cleared a
          // float: `up` is what the clearing added, which no measured spacer height holds. The block
          // would stand beside the float instead, and only there shows whether it needs the break.
          function unspaced<T>(el: HTMLElement, read: (up: number) => T): T | null {
            const climb = (from: HTMLElement) => {
              let block = from;
              while (block.parentElement && block.parentElement !== dom && !block.previousElementSibling) block = block.parentElement;
              return block.previousElementSibling as HTMLElement | null;
            };
            const sp = climb(el);
            const before = sp?.dataset.pageBreakSpacer ? previousNonSpacerSibling(sp) ?? climb(sp) : null;
            if (!sp || !before) return null;
            const flowEnd = before.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(before).marginBottom) || 0) * scaleFactor;
            if (sp.getBoundingClientRect().top - flowEnd <= scaleFactor) return null;
            const top = el.getBoundingClientRect().top, height = boxHeight(sp) + (parseFloat(sp.style.marginTop) || 0);
            const { display } = sp.style, lines = placedLines;
            sp.style.display = 'none';
            placedLines = null;
            const up = (top - el.getBoundingClientRect().top) / scaleFactor - height;
            try { return up > 1 ? read(up) : null; } finally { sp.style.display = display; placedLines = lines; }
          }

          // The footnote anchors this leaf holds, offset from its own top with the
          // spacers above each of them taken back out — measured within the leaf, so
          // naturalTopOf already carries everything above it.
          function refsWithin(el: HTMLElement, skip?: Set<HTMLElement>): NoteAnchor[] {
            const refs = Array.from(el.querySelectorAll<HTMLElement>('.note-ref[data-note-kind="footnote"]'))
              .filter((ref) => !undrawn(ref) && (!skip?.size || ![...skip].some((cell) => cell.contains(ref))));
            if (!refs.length) return [];
            const spacers = Array.from(el.querySelectorAll<HTMLElement>('[data-page-break-spacer]'));
            const base = topWithin(el) - boxSpace(el, true) + (leadBelow.get(el) ?? 0);
            return refs.map((ref) => {
              let above = 0;
              for (const sp of spacers) {
                if (sp.compareDocumentPosition(ref) & Node.DOCUMENT_POSITION_FOLLOWING) above += boxHeight(sp);
              }
              // Turned text stands in its cell as a whole, so its notes count from the cell's top.
              const turned = ref.closest<HTMLElement>(TURNED_CELL);
              const id = ref.dataset.noteRef ?? '', dy = topWithin(turned && el.contains(turned) ? turned : ref) - base - above;
              return longNotes.has(id) ? { id, dy, foot: dy + lineFootBelow(ref, scaleFactor) } : { id, dy };
            });
          }

          // The room at a page's foot that the footnotes anchored in these elements take.
          function noteRoom(els: HTMLElement[]): number {
            if (!noteHeights.size) return 0;
            const sum = els.reduce((n, el) => Array.from(el.querySelectorAll<HTMLElement>('.note-ref[data-note-kind="footnote"]'))
              .reduce((m, ref) => m + (noteHeights.get(ref.dataset.noteRef ?? '') ?? 0), n), 0);
            return sum && sum + sepSpace;
          }

          // Emit one atomic leaf per table row so the table breaks between rows across
          // pages (a whole table is usually taller than a page). TipTap renders tables as
          // <div class="tableWrapper"><table><colgroup><tbody>…, so walk the tbody rows.
          // A table opens a section and forces the page in front of it like a paragraph
          // does (pageBreak.ts); both ride its first leaf, where the placement reads them.
          function walkTableRows(wrapperEl: HTMLElement, inTableCell = false) {
            const first = leaves.length;
            walkTableBody(wrapperEl, inTableCell);
            const t = wrapperEl.tagName === 'TABLE' ? wrapperEl : wrapperEl.querySelector('table');
            const leaf = leaves[first];
            if (!leaf || inTableCell || !(t instanceof HTMLElement)) return;
            if (t.dataset.pageBreakBefore) leaf.forceBreakBefore = true;
            if (t.dataset.sectionBreak === 'true') leaf.sectionStart = true;
          }

          function walkTableBody(wrapperEl: HTMLElement, inTableCell = false) {
            const tableEl = (wrapperEl.tagName === 'TABLE'
              ? wrapperEl
              : wrapperEl.querySelector('table')) as HTMLElement | null;
            const tbody = tableEl?.querySelector('tbody') as HTMLElement | null;
            const rowEls = tbody
              ? (Array.from(tbody.children) as HTMLElement[]).filter((r) => !undrawn(r))
              : [];
            const realRows = rowEls.filter(r => r.tagName === 'TR' && !r.dataset?.pageBreakSpacer);
            const spacerHeight = rowEls
              .filter(r => r.dataset?.pageBreakSpacer)
              .reduce((sum, r) => sum + boxHeight(r), 0);
            // No break may fall between the rows (ODF style:may-break-between-rows), so
            // the table moves whole — unless it is taller than a page, where the rule
            // cannot be met and LibreOffice breaks it anyway.
            // A table kept with the next block moves whole with it, as LibreOffice
            // moves one rather than split it (probed).
            const keepNext = tableEl?.dataset?.keepNext === 'true';
            const keepRows = (tableEl?.dataset?.keepRows === 'true' || keepNext)
              && wrapperEl.offsetHeight - spacerHeight + noteRoom([wrapperEl]) <= contentHeight;
            // The table's space above is its first leaf's, measured from the wrapper's top
            // with what a page top took off added back, as a paragraph's is.
            const wcs = inTableCell ? null : getComputedStyle(wrapperEl);
            const spaceAbove = wcs ? parseFloat(wcs.getPropertyValue('--space-before')) || 0 : 0;
            const dropped = wcs && spaceAbove > 0.5
              && parseFloat(wcs.paddingTop) < 0.5 && parseFloat(wcs.marginTop) < 0.5 ? spaceAbove : 0;
            const droppedAbove = marginModel && dropped
              ? Math.max(0, dropped - (leaves[leaves.length - 1]?.spaceAfter ?? 0)) : 0;
            const tableTop = naturalTopOf(wrapperEl) + droppedAbove;
            cumulativeDropped += marginModel ? droppedAbove : dropped;
            // Its first rows, down to `foot`, back beside a float: narrower there, they may stand taller.
            let foot = wrapperEl;
            const inPlace: Leaf['inPlace'] = inTableCell ? undefined : (read) => unspaced(wrapperEl, (up) => {
              const height = (foot.getBoundingClientRect().bottom - wrapperEl.getBoundingClientRect().top) / scaleFactor;
              return read(tableTop - up, height + (marginModel ? 0 : dropped), up);
            });
            // Fallback: no rows found — measure the whole wrapper as one atomic leaf.
            if (realRows.length === 0 || keepRows) {
              cumulativeSpacerHeight += spacerHeight;
              leaves.push({
                el: wrapperEl,
                kind: 'atomic',
                naturalTop: tableTop,
                naturalHeight: wrapperEl.offsetHeight - spacerHeight + (marginModel ? 0 : dropped),
                spaceAbove,
                keepNext: keepNext && !inTableCell && realRows.length > 0,
                refs: refsWithin(wrapperEl),
                inPlace,
              });
              return;
            }
            const wordRows = !inTableCell && !!dom.closest(WORD_LAYOUT);
            // The break before the table, or its section's start, is the whole row's, not its first cell's.
            const broken = !inTableCell && !!tableEl?.dataset.pageBreakBefore;
            const opens = broken || (!inTableCell && tableEl?.dataset.sectionBreak === 'true');
            const colgroup = tableEl?.querySelector('colgroup');
            const columns = colgroup?.children.length || realRows[0].children.length || 1;
            const leaderIdx = rowSpanGroups(realRows.map((r) => ({
              spans: (Array.from(r.children) as HTMLElement[])
                .map((c) => Number(c.dataset.rowspan) || (c as HTMLTableCellElement).rowSpan || 1),
              top: naturalTopOf(r),
              height: r.offsetHeight,
            })), contentHeight, repeatedRows(tableEl), (i, j) => noteRoom(realRows.slice(i, j + 1)));
            // A kept table taller than a page starts on a fresh one and then breaks between rows, in a
            // Word document only (LibreOffice's TableRowKeep; ODF splits it); so does, in Word, a
            // header too tall for a page, alone or with a next row that may not break.
            const heads = wordRows ? repeatedRows(tableEl) : 0, below = realRows[heads];
            const tallHead = heads > 0 && (realRows.slice(0, heads).some((r) => r.offsetHeight > contentHeight)
              || (below?.dataset.cantSplit === 'true' && leaderIdx[heads] !== 0));
            // A row that runs on alone though it may not break takes its header copies along to its page.
            const taken: boolean = !!wrapperEl.closest('[data-col-lone]') && repeatedRows(tableEl) > 0 && realRows[repeatedRows(tableEl)]?.dataset.cantSplit === 'true';
            const freshPage = taken || (wordRows && (keepNext || tallHead));
            const groupLeader = new Map<HTMLElement, HTMLElement>();
            leaderIdx.forEach((li, i) => {
              if (li === i) return;
              groupLeader.set(realRows[i], realRows[li]);
              groupLeader.set(realRows[li], realRows[li]);
            });
            // A cell spanning rows a page may cut between, keyed by the last of them.
            const spanEnds = new Map<HTMLElement, { cell: HTMLElement; rows: HTMLElement[] }[]>();
            const spanCells = new Set<HTMLElement>();
            if (!inTableCell) realRows.forEach((tr, i) => {
              for (const cell of Array.from(tr.children) as HTMLElement[]) {
                const span = Number(cell.dataset.rowspan) || (cell as HTMLTableCellElement).rowSpan || 1;
                const last = Math.min(realRows.length, i + span) - 1;
                // Turned text is no flow of lines down the page: it takes one part (turnedParts.ts).
                if (cell.matches(TURNED_CELL)) {
                  turnedCells.push({ cell, rows: realRows.slice(i, last + 1), wrapperEl, top: 0, room: contentHeight, repeats: i >= repeatedRows(tableEl) });
                  continue;
                }
                if (last <= i || leaderIdx[last] === leaderIdx[i]) continue;
                spanCells.add(cell);
                breaksSpan = true;
                spanEnds.set(realRows[last], [...spanEnds.get(realRows[last]) ?? [], { cell, rows: realRows.slice(i, last + 1) }]);
              }
            });
            // What was above each row: a spanning cell's text is measured from its row's top.
            const rowAbove = new Map<HTMLElement, [number, number]>();
            const ownCells = (tr: HTMLElement) => (Array.from(tr.children) as HTMLElement[]).filter((c) => !spanCells.has(c));
            let seenRealRow = false;
            // Real rows met so far: the repeated header rows are the first `headerRows`.
            let realRow = 0;
            const headerRows = inTableCell ? 0 : repeatedRows(tableEl);
            let openGroup: Leaf | null = null;
            for (const tr of rowEls) {
              if (tr.dataset?.pageBreakSpacer) {
                cumulativeSpacerHeight += boxHeight(tr);
                continue;
              }
              if (tr.tagName !== 'TR') continue;
              const rowHeight = tr.offsetHeight;
              const leader = groupLeader.get(tr);
              if (openGroup && leader && leader !== tr) {
                // A row its leader's cell spans into: it grows that leaf rather than
                // opening a break candidate of its own.
                openGroup.naturalHeight = naturalTopOf(tr) + rowHeight - openGroup.naturalTop;
                if (openGroup.tableRow?.isFirstRow) foot = tr;
                const dy = naturalTopOf(tr) - openGroup.naturalTop;
                openGroup.refs = [...openGroup.refs ?? [], ...refsWithin(tr).map((r) => ({ ...r, dy: r.dy + dy }))];
                seenRealRow = true;
                realRow++;
                continue;
              }
              openGroup = null;
              // A row may break across pages as its lines fall (LibreOffice and Word, unless
              // the row says no). One with a height of its own, in a span group, the repeated
              // header itself or in a cell's own table moves whole.
              const repeats = headerRows && realRow >= headerRows ? wrapperEl : undefined;
              const mayBreak = !inTableCell && !leader && tr.dataset.cantSplit !== 'true'
                && !heightSet(tr) && realRow >= headerRows;
              const rowTop = naturalTopOf(tr);
              rowAbove.set(tr, [cumulativeSpacerHeight, cumulativeDropped]);
              for (const t of turnedCells) if (t.rows[0] === tr) t.top = naturalTopOf(t.cell);
              // A row taller than a page breaks in its cells; so did one the last pass
              // broke, whose cells hold spacers only their own walk takes back out.
              const [start, above] = [leaves.length, cumulativeSpacerHeight];
              // One that may not break fits a page only with its notes, which stay on the row's page.
              const room = contentHeight - (tr.dataset.cantSplit === 'true' && !heightSet(tr) && !inTableCell && !leader ? noteRoom([tr]) : 0);
              // One grown by a cell spanning into it (tableRow.ts) ends beside that cell's text, which goes on over the page.
              const flows = !inTableCell && !leader && tr.dataset.grown !== undefined && tr.dataset.cantSplit !== 'true';
              if (rowHeight > room || flows || rowGap(tr) || ownCells(tr).some((c) => c.querySelector('[data-page-break-spacer]'))) flowCells(tr, repeats, spanCells);
              if (leaves.length > start && !inTableCell && !leader && tr.style.height && tr.dataset.grown === undefined) boxTall(tr, leaves.slice(start), above, contentHeight);
              const inCells = cumulativeSpacerHeight - above;
              if (rowHeight - inCells <= room && !(flows && leaves.length > start)) {
                // Row fits on a page → atomic leaf; the table breaks between rows.
                leaves.length = start;
                const rowLeaf: Leaf = {
                  el: tr,
                  kind: 'atomic',
                  naturalTop: seenRealRow ? rowTop : tableTop,
                  naturalHeight: (seenRealRow ? rowHeight : rowTop + rowHeight - tableTop) - inCells,
                  spaceAbove: seenRealRow ? 0 : spaceAbove,
                  tableRow: { columns, wrapperEl, isFirstRow: !seenRealRow, inHead: realRow < headerRows },
                  forceBreakBefore: freshPage && !seenRealRow,
                  refs: refsWithin(tr, spanCells),
                  inPlace: seenRealRow ? undefined : inPlace,
                };
                if (!seenRealRow) foot = tr;
                if (mayBreak && !rowLeaf.forceBreakBefore) {
                  const dropped = cumulativeDropped;
                  rowLeaf.cells = () => {
                    const [s, d, at] = [cumulativeSpacerHeight, cumulativeDropped, leaves.length];
                    [cumulativeSpacerHeight, cumulativeDropped] = [above, dropped];
                    flowCells(tr, repeats, spanCells);
                    [cumulativeSpacerHeight, cumulativeDropped] = [s, d];
                    return leaves.splice(at);
                  };
                }
                leaves.push(rowLeaf);
                if (leader === tr) openGroup = rowLeaf;
              } else if ((tr.dataset.cantSplit === 'true' && !taken) || ((freshPage || opens) && !seenRealRow)) {
                // A row that may not break starts on a fresh page before it breaks there
                // anyway (LibreOffice): a zero-height leaf forcing the row's own spacer.
                leaves.splice(start, 0, {
                  el: tr,
                  kind: 'atomic',
                  naturalTop: rowTop,
                  naturalHeight: 0,
                  tableRow: { columns, wrapperEl, isFirstRow: !seenRealRow, inHead: realRow < headerRows },
                  forceBreakBefore: tr.dataset.cantSplit === 'true' || freshPage || broken,
                });
              } else if (leaves[start]) {
                leaves[start].tallRow = { el: tr, kind: 'atomic', naturalTop: rowTop, naturalHeight: 0, tableRow: { columns, wrapperEl, isFirstRow: !seenRealRow, inHead: realRow < headerRows }, forceBreakBefore: true };
              }
              seenRealRow = true;
              realRow++;
              for (const { cell, rows } of spanEnds.get(tr) ?? []) {
                const saved = [cumulativeSpacerHeight, cumulativeDropped];
                [cumulativeSpacerHeight, cumulativeDropped] = rowAbove.get(rows[0])!;
                const at = leaves.length;
                const cellTop = naturalTopOf(cell);
                walk(cell, true);
                [cumulativeSpacerHeight, cumulativeDropped] = saved;
                if (leaves.length === at) continue;
                alignAtTop(cell, cellTop, at);
                for (let k = at; k < leaves.length; k++) if (repeats) leaves[k].repeatWrapper ??= repeats;
                leaves[at].spanStart = { cell, rows };
                leaves[leaves.length - 1].spanEnd = true;
              }
            }
          }

          // A row set higher than a page runs on past its cells' text: it is as long as set on paper,
          // so what it crosses between pages (`--row-gap`) comes on top, as the text's own spacers do.
          function boxTall(tr: HTMLElement, own: Leaf[], above: number, room: number) {
            const from = docPosBeforeElement(tr), end = own.find((l) => l.rowEnd);
            const node = from !== null ? editorView.state.doc.nodeAt(from) : null;
            if (from === null || !node || !end) return;
            const min = minRowPx(node, editorView.state.doc.resolve(from).parent, !tr.nextElementSibling);
            const drawn = boxHeight(tr), gap = rowGap(tr);
            const natural = drawn > min + gap + 2 ? Math.max(min, drawn - (cumulativeSpacerHeight - above)) : drawn - gap;
            cumulativeSpacerHeight = above;
            if (natural > room) end.rowBox = { from, to: from + node.nodeSize, top: naturalTopOf(tr), natural, min, table: tr.closest('table')! };
            cumulativeSpacerHeight = above + drawn - natural;
          }

          // A cell set to the middle or bottom, its leaves from `startIdx` on: measured at its
          // top, the same whether CSS centres it or `pb-cell-top` already draws it there, so the
          // lead a pass places (`cellAlign`) is the one the next pass measures.
          function alignAtTop(cell: HTMLElement, cellTop: number, startIdx: number) {
            const va = cell.style.verticalAlign;
            if (leaves.length <= startIdx || (va !== 'middle' && va !== 'bottom')) return;
            const first = leaves[startIdx];
            // A collapsed border lies half inside the cell.
            const cs = getComputedStyle(cell);
            const border = (parseFloat(cs.borderTopWidth) || 0) / (cs.borderCollapse === 'collapse' ? 2 : 1);
            const offset = first.naturalTop - cellTop - (parseFloat(cs.paddingTop) || 0) - border
              - (parseFloat(getComputedStyle(first.el).marginTop) || 0);
            for (let k = startIdx; k < leaves.length; k++) leaves[k].naturalTop -= offset;
            const last = leaves[leaves.length - 1];
            first.cellAlign = { cell, bottom: va === 'bottom', height: last.naturalTop + last.naturalHeight - first.naturalTop };
          }

          // A row's cells as independent flows from the row top, each breaking in its own
          // column. Walk every cell, resetting the spacer baseline per cell; the row
          // consumes the tallest cell's spacers.
          function flowCells(tr: HTMLElement, repeatWrapper?: HTMLElement, spanCells?: Set<HTMLElement>) {
            const cells = (Array.from(tr.children) as HTMLElement[])
              .filter(c => (c.tagName === 'TD' || c.tagName === 'TH') && !spanCells?.has(c) && !c.matches(TURNED_CELL));
            const baseline = cumulativeSpacerHeight;
            // The row grows by what its lowest cell does, not by the most any one was moved.
            let [foot, drawnFoot] = [-Infinity, -Infinity];
            let rowStartSet = false;
            let rowLastLeafIdx = -1;
            for (const cell of cells) {
              cumulativeSpacerHeight = baseline; // reset for this cell's flow
              const startIdx = leaves.length;
              const cellTop = naturalTopOf(cell);
              walk(cell, true);
              for (let k = startIdx; k < leaves.length; k++) {
                leaves[k].ofRow = tr;
                if (repeatWrapper) leaves[k].repeatWrapper ??= repeatWrapper;
              }
              alignAtTop(cell, cellTop, startIdx);
              if (leaves.length > startIdx) {
                leaves[startIdx].cellStart = true;
                if (!rowStartSet) {
                  leaves[startIdx].rowStart = true;
                  rowStartSet = true;
                }
                rowLastLeafIdx = leaves.length - 1;
              }
              // An alignment spacer keeps its cell inside the row's first part: no row growth.
              const leadEl = cell.querySelector<HTMLElement>(':scope > [data-cell-lead]');
              const lead = leadEl ? boxHeight(leadEl) : 0;
              if (leaves.length > startIdx) {
                const end = footOf(leaves[leaves.length - 1]);
                foot = Math.max(foot, end);
                drawnFoot = Math.max(drawnFoot, end + cumulativeSpacerHeight - baseline - lead);
              }
            }
            cumulativeSpacerHeight = baseline;
            // The turned cells' notes, and a row of nothing else, ride a leaf at the row's top.
            const turned = (Array.from(tr.children) as HTMLElement[]).filter((c) => c.matches(TURNED_CELL));
            const refs = turned.flatMap((c) => refsWithin(c));
            if (turned.length && (!rowStartSet || refs.length)) {
              leaves.push({
                el: turned[0], kind: 'atomic', naturalTop: naturalTopOf(turned[0]), naturalHeight: Math.min(MIN_TURNED_PX, turned[0].offsetHeight),
                inTableCell: true, ofRow: tr, cellStart: true, rowStart: !rowStartSet, repeatWrapper, refs,
              });
              if (!rowStartSet) foot = drawnFoot = footOf(leaves[leaves.length - 1]);
              rowStartSet = true;
              rowLastLeafIdx = leaves.length - 1;
            }
            // A grown row is as high as set (tableRow.ts): its cells' breaks add nothing to it.
            cumulativeSpacerHeight = baseline + (rowStartSet && tr.dataset.grown === undefined ? Math.max(0, drawnFoot - foot) : 0);
            if (rowLastLeafIdx >= 0) leaves[rowLastLeafIdx].rowEnd = true;
          }

          function walk(container: HTMLElement, inTableCell = false) {
            for (const child of Array.from(container.children) as HTMLElement[]) {
              if (child.dataset?.pageBreakSpacer) {
                // A lifting spacer carries its (negative) contribution as a margin, which
                // offsetHeight doesn't report — without it the next pass measures its own answer.
                cumulativeSpacerHeight += boxHeight(child) + (parseFloat(child.style.marginTop) || 0);
                continue;
              }
              // Skip the resize-handle widgets (tableColumnResize/tableRowResize), which
              // are position:absolute — not flow content, and measuring one yields garbage
              // geometry. Out of flow, so skip without touching cumulativeSpacerHeight.
              if (
                child.dataset?.pageHole !== undefined ||
                child.classList.contains('column-resize-handle') ||
                child.classList.contains('row-resize-handle')
              ) {
                continue;
              }
              const tag = child.tagName;
              if (container === dom && opensSectionAt(child)) {
                contentHeight = textHeight(++section);
              }
              if (undrawn(child)) continue;
              // TipTap renders tables inside a <div class="tableWrapper"> node
              // view (see extensions.ts Table config), so the top-level child is
              // the wrapper DIV, not the TABLE. Break the table into per-row leaves.
              if (tag === 'TABLE' || (tag === 'DIV' && child.classList.contains('tableWrapper'))) {
                walkTableRows(child, inTableCell);
                continue;
              }
              // The note section (notes.ts) is not body text. A note at the foot of its
              // page is out of the flow and placed below; a collected one flows here,
              // on a page of its own or, endnotes set so, below the text.
              if (child.classList.contains('note-section')) {
                listed = pushedByFootnotes(child, scaleFactor);
                walk(child, inTableCell);
                continue;
              }
              if (child.classList.contains('note')) {
                // The setting reaches this through editor.css, which takes a collected
                // footnote out of `position: absolute` — the note's own box is the truth.
                const cs = getComputedStyle(child);
                if (atPageFoot(cs)) continue;
                runOn ||= !!cs.getPropertyValue('--run-on');
                const opens = !listOpen && !(runOn && child.dataset.noteKind === 'endnote');
                listOpen ||= opens;
                const first = !!cs.getPropertyValue('--run-on'), goesOn = child.dataset.noteId === noteAbove;
                noteAbove = child.dataset.noteId;
                let spacers = 0;
                for (const sp of child.querySelectorAll<HTMLElement>('[data-page-break-spacer]')) spacers += boxHeight(sp);
                // One page for the collected notes, in anchor order. LibreOffice
                // groups the classes onto a page each, which needs a section order that
                // isn't the anchor order the exports read.
                leaves.push({
                  el: child,
                  kind: 'splittable',
                  naturalTop: naturalTopOf(child) - (listed?.get(child) ?? 0),
                  naturalHeight: boxHeight(child) - spacers,
                  forceBreakBefore: opens,
                  noteBand: runOn && !listOpen ? { px: parseFloat(cs.getPropertyValue('--endnote-band')) || 0, first, goesOn } : undefined,
                });
                cumulativeSpacerHeight += spacers;
                continue;
              }
              // The generated table of contents (tableOfContents.ts) is a block atom with
              // no inner doc positions, so it can't be line-split — measure it atomically
              // (pushed whole if it overflows; a TOC taller than a page can't be pushed).
              if (child.dataset?.toc) {
                const columns = inTableCell || !!child.querySelector('.toc-cols'), last = columns ? null : Array.from(child.querySelectorAll<HTMLElement>('.toc-entry')).at(-1);
                // Less the gap the index itself gave a first row that crossed a page.
                const row = child.querySelector<HTMLElement>('.toc-entry');
                const head = row
                  ? (row.getBoundingClientRect().bottom - child.getBoundingClientRect().top) / getScaleFactor() - (parseFloat(row.style.marginTop) || 0) - (parseFloat(getComputedStyle(row).top) || 0)
                  : undefined;
                leaves.push({
                  indexHead: head === undefined || columns ? head : head - leadingBelow(row!),
                  hang: last ? leadingBelow(last) : 0,
                  el: child,
                  kind: 'atomic',
                  naturalTop: naturalTopOf(child),
                  naturalHeight: boxHeight(child),
                  inTableCell,
                  // An index can open a section and break the page in front of it
                  // (pageBreak.ts), like a paragraph or a table.
                  forceBreakBefore: !inTableCell && !!child.dataset?.pageBreakBefore,
                  sectionStart: !inTableCell && child.dataset?.sectionBreak === 'true',
                });
                continue;
              }
              // A columns fragment of one row no page's columns hold runs on in one (columnsFlow.ts).
              if (child.dataset?.colLone !== undefined) {
                walk(child, inTableCell);
                continue;
              }
              // A multi-column section fragment: also atomic for spacer purposes (a
              // spacer inside a multicol container rebalances around it), but the
              // placement logic defers overflow to columnsFlow.ts via columnsFragment.
              if (child.classList.contains('columns-node')) {
                const count = Math.max(1, parseInt(child.dataset?.columns ?? '', 10) || 1);
                const first = child.firstElementChild as HTMLElement | null;
                const breaks = !inTableCell && opensPage(first);
                const firstPx = first ? headFitPx(first, count, scaleFactor) : 0;
                leaves.push({
                  el: child,
                  kind: 'atomic',
                  naturalTop: naturalTopOf(child),
                  // The flow may hold the box to the page's end already: a picture reaches past it.
                  naturalHeight: Math.max(boxHeight(child), first ? headFramePx(first) : 0),
                  inTableCell,
                  // A section's first block breaking the page breaks it before the section.
                  forceBreakBefore: breaks,
                  sectionStart: !inTableCell && sectionOpenerEl(child) !== null,
                  columnsFragment: {
                    firstBlockNeededPx: Math.max(firstPx, 16),
                    spaceAbovePx: breaks ? parseFloat(getComputedStyle(first!).getPropertyValue('--space-before')) || 0 : 0,
                  },
                  // The box stands on one page: Firefox and WebKit can place a mark in a later column below it.
                  refs: refsWithin(child).map((a) => ({ ...a, dy: Math.min(a.dy, Math.max(0, boxHeight(child) - 1)) })),
                });
                continue;
              }
              const floats = Array.from(child.querySelectorAll<HTMLElement>('.image-node, .textbox-node'))
                .filter((f) => !!f.style.float);
              // A heading, and a block that keeps its lines together (w:keepLines,
              // fo:keep-together), moves whole. One taller than a page still splits, as in Word.
              const isText = ATOMIC_TAGS.has(tag) || SPLITTABLE_TAGS.has(tag);
              const lead = isText && !inTableCell ? floatLead(child, scaleFactor) : 0;
              if (lead) leadBelow.set(child, lead);
              const whole = (ATOMIC_TAGS.has(tag) || child.dataset?.keepLines === 'true') && child.offsetHeight - lead <= contentHeight;
              const isAtomic = isText && whole;
              const isSplittable = isText && !whole;
              if (isAtomic || isSplittable) {
                let intraSpacerHeight = 0;
                for (const sp of Array.from(
                  child.querySelectorAll<HTMLElement>('[data-page-break-spacer]'),
                )) {
                  intraSpacerHeight += boxHeight(sp);
                }
                // A float hangs out of its paragraph's box, so offsetHeight stops above
                // it and the image would walk off the page bottom. Reach down to the
                // lowest float instead — that space belongs to this leaf.
                const floatFoot = () => {
                  let floatBottom = 0;
                  const top = floats.length ? child.getBoundingClientRect().top - lineShift(child) * scaleFactor : 0;
                  for (const img of floats) {
                    // One placed on the page stays there wherever its text goes.
                    if (img.dataset.pageFloat != null) continue;
                    const below = (img.getBoundingClientRect().bottom - top) / scaleFactor;
                    floatBottom = Math.max(floatBottom, below);
                  }
                  return floatBottom;
                };
                const floatBottom = floatFoot();
                const cs = getComputedStyle(child);
                // The block's own space above, and how much of it the last pass took off at
                // a page top. A cell's first block never carries any (LibreOffice adds none
                // there), so missing padding is the document, not a decoration to add back.
                // A leading band rises into that space, so a page top takes off only what
                // reaches past the band's bottom; its block is measured from the band's
                // zero, the margin it rose by (`rise`) included, as a padded one is.
                const band = inTableCell ? undefined : floats.find((f) => f.parentElement === child && f.dataset.bandLift != null);
                const rise = marginModel && band ? parseFloat(band.dataset.bandLift!) || 0 : 0;
                if (rise) leadBelow.set(child, lead - rise);
                const bandBelow = band ? (band.getBoundingClientRect().bottom - child.getBoundingClientRect().top) / scaleFactor + lineShift(child, cs)
                  + (parseFloat(band.style.marginBottom) || 0) + rise : 0;
                const ownSpace = parseFloat(cs.getPropertyValue('--space-before')) || 0;
                const padded = !marginModel || !!band;
                const spaceAbove = !band ? ownSpace
                  : Math.max(0, ownSpace - (marginModel ? leaves[leaves.length - 1]?.spaceAfter ?? 0 : 0) - bandBelow);
                const dropped = spaceAbove > 0.5 && !inTableCell
                  && (child.dataset.pageTop != null || (parseFloat(cs.paddingTop) < 0.5 && parseFloat(cs.marginTop) < 0.5))
                  ? spaceAbove : 0;
                // Its lines and notes lie that much lower in the block, whose height counts it.
                if (dropped && padded && !band) leadBelow.set(child, lead - dropped);
                // A dropped margin moved the box itself up, by what the space below the block
                // before did not already cover; a dropped padding only made the box shorter.
                const droppedAbove = !padded && dropped
                  ? Math.max(0, dropped - (leaves[leaves.length - 1]?.spaceAfter ?? 0)) : 0;
                // editor.css draws the block up by half its extra leading (`top`); a bottom
                // padding or border holds the last line's leading inside the block.
                const below = !isAtomic && !inTableCell && floatBottom <= child.offsetHeight ? leadingBelow(child, cs) : 0;
                // The empty line below a band standing alone in its block hangs past the page end whole (probed).
                const hang = floats.length && child.dataset.bandLineless != null ? parseFloat(cs.lineHeight) || 0
                  : below ? atomHang(child, below / 2) : 0;
                const boxAbove = boxSpace(child);
                const boxTop = naturalTopOf(child, cs) + droppedAbove - rise - boxAbove;
                const heightFrom = (from: number, foot: number) => Math.max(boxHeight(child), foot) - from - intraSpacerHeight + rise + boxAbove + (padded ? dropped : 0);
                leaves.push({
                  el: child,
                  kind: isAtomic ? 'atomic' : 'splittable',
                  naturalTop: boxTop + lead,
                  naturalHeight: heightFrom(lead, floatBottom),
                  inPlace: inTableCell ? undefined : (read) => unspaced(child, (up) => {
                    const beside = floatLead(child, scaleFactor);
                    return read(boxTop - up + beside, heightFrom(beside, floatFoot()), up);
                  }),
                  spaceAfter: inTableCell ? 0 : parseFloat(cs.marginBottom) || 0,
                  spaceAbove,
                  lifted: !!band,
                  hang,
                  inTableCell,
                  // A manual page break is honored for top-level blocks only (not in
                  // a table cell, where the table breaks atomically between rows). A
                  // column break outside a columns section opens a page as well.
                  forceBreakBefore: !inTableCell && !!child.dataset?.pageBreakBefore,
                  // A heading keeps with the next block in both Word and LibreOffice,
                  // unless the file's own heading style drops it (`false`).
                  keepNext: !inTableCell && (child.dataset?.keepNext === 'true'
                    || (/^H\d+$/.test(child.tagName) && child.dataset?.keepNext !== 'false')),
                  sectionStart: !inTableCell && child.dataset?.sectionBreak === 'true',
                  refs: refsWithin(child),
                  remeasure: () => {
                    const spacers = Array.from(child.querySelectorAll<HTMLElement>('[data-page-break-spacer]'));
                    return { textHeight: boxHeight(child) - lead + (padded ? dropped : 0) - spacers.reduce((sum, sp) => sum + boxHeight(sp), 0), refs: refsWithin(child) };
                  },
                });
                cumulativeSpacerHeight += intraSpacerHeight;
                cumulativeDropped += padded ? dropped : droppedAbove;
                continue;
              }
              if (CONTAINER_TAGS.has(tag)) {
                walk(child, inTableCell);
                continue;
              }
              // Unknown block. Out-of-flow elements (absolute/fixed) can't be paginated
              // and measure as garbage, so skip them. getComputedStyle is read only here,
              // off the common path, to avoid a per-child reflow cost.
              const position = getComputedStyle(child).position;
              if (position === 'absolute' || position === 'fixed') continue;
              // Otherwise measure as a splittable leaf with no intra-spacers.
              leaves.push({
                el: child,
                kind: 'splittable',
                naturalTop: naturalTopOf(child),
                naturalHeight: boxHeight(child),
                inTableCell,
                refs: refsWithin(child),
              });
            }
          }

          walk(dom);
          return leaves;
        }

        // A pass that throws must not leave the layout marked running: no later pass
        // would start, and the status would show the document loading for good.
        function calculate() {
          // Read with the rows as the breaks and the text of now grow them, not as of the last frame.
          if (breaksSpan && !isUpdating) growRows(editorView);
          const restore = hideLineSpacers(editorView.dom as HTMLElement), restoreGaps = hideGaps(editorView.dom), raise = unraised(editorView.dom as HTMLElement);
          // A page's vertical alignment is the pass's own answer: measured without it.
          const host = editorView.dom as HTMLElement;
          const aligned = !!host.querySelector(':scope > .pb-valign');
          if (aligned) host.dataset.pbMeasuring = '';
          const show = () => { restore(); restoreGaps(); raise(); if (aligned) delete host.dataset.pbMeasuring; };
          try { layoutPass(show); } catch (err) { isUpdating = false; throw err; } finally { show(); }
        }

        // Takes every spacer and page rule away and forgets the layout, so the pass that
        // brings the pages back measures from scratch and announces what it finds.
        function suspendLayout() {
          editorView.dom.style.minHeight = '';
          cutTallFrames(editorView, readVerticalMargins(editorView.dom), false);
          markHiddenText([...editorView.dom.querySelectorAll<HTMLElement>('.textbox-node')]);
          lastAnnounced = '';
          lastPlacementsKey = '';
          seenLayouts = new Map();
          cycleKept = null;
          if (decorations === DecorationSet.empty) return;
          decorations = DecorationSet.empty;
          editorView.dispatch(editorView.state.tr.setMeta('addToHistory', false).setMeta(pageBreakKey, true));
        }

        function layoutPass(show: () => void) {
          rafId = null;
          placedLines = null;
          passFloats = null;
          leadBelow = new WeakMap();
          breaksSpan = false;
          if (isUpdating || !editorView.dom.isConnected) return;
          const draft = isDraft(editorView);
          if (isPageless(editorView) && !draft) return suspendLayout();
          // Into or out of Draft view: the layout known is the other mode's, so this pass
          // places (or clears) everything as found.
          if (draft !== lastDraft) {
            lastDraft = draft;
            lastAnnounced = '';
            lastPlacementsKey = '';
            seenLayouts = new Map();
            cycleKept = null;
          }
          if (passesSinceInput >= MAX_PASSES_PER_INPUT) return;
          passesSinceInput++;
          wrapsUnread = false;
          isUpdating = true;
          editBlock = null;
          remoteSince = null;
          posMemo = new Map();
          topMemo = undefined;

          const dom = editorView.dom;
          void dom.offsetHeight; // force reflow

          const vm = readVerticalMargins(dom);
          cutTallFrames(editorView, vm, !draft);
          markHiddenText([...dom.querySelectorAll<HTMLElement>('.textbox-node')]);

          const csRoot = getComputedStyle(dom);
          // Page 1's own header/footer (different first page) may reach further than the
          // others, so its content starts lower / ends sooner; each falls back to the
          // shared effective margin.
          const ctFirst = parseFloat(csRoot.getPropertyValue('--pb-content-top-first'));
          const effTopFirst = Number.isFinite(ctFirst) ? ctFirst : vm.top;
          const cbFirst = parseFloat(csRoot.getPropertyValue('--pb-content-bottom-first'));
          const effBottomFirst = Number.isFinite(cbFirst) ? cbFirst : vm.bottom;
          // Each section's own reaches (Editor.svelte), so a later section's tall header
          // clears its own pages. Missing/short → the document-wide pair above.
          const reach = csRoot.getPropertyValue('--pb-section-reach').split(',')
            .map((g) => g.split('|').map(Number))
            .filter(isBand);
          const reachAt = (i: number): Band => reach[Math.min(i, reach.length - 1)]
            ?? [effTopFirst, vm.top, effBottomFirst, vm.bottom];
          // The pages whose own zones reach elsewhere (Editor.svelte), as the last pass's
          // numbering filled their fields.
          const ownReach = pageReaches(csRoot.getPropertyValue('--pb-page-reach'));
          // Its side margins, as a delta on the document's: .tiptap's padding draws only
          // one pair, so a section wanting others insets its own blocks by the difference.
          const inset = csRoot.getPropertyValue('--pb-section-inset').split(',')
            .map((g) => g.split('|').map(Number))
            .filter((g) => g.length === 4 && g.every(Number.isFinite));
          const insetAt = (i: number) => inset[Math.min(i, inset.length - 1)] ?? [0, 0, 0, 0];
          const { paper: paperAt, text: textHeight } = sectionHeights(csRoot, vm);
          // Mirrored margins: the padding draws the odd page's pair, so an even page's
          // blocks move right by the difference. Per section — a cover between mirrored
          // ones has margins of its own and mirrors nothing.
          // The document's "spacing at the start of a page" switch (spacingModel.ts).
          const atStart = csRoot.getPropertyValue('--pb-space-at-page-start').trim();
          const marginModel = spaceAboveIsMargin();
          // Where each section restarts numbering ('x' = it counts on), section 0 the
          // document's own start: the side a page is on follows its number, not its sheet.
          const numStarts = csRoot.getPropertyValue('--pb-section-numstart').split(',')
            .map((v) => (Number.isFinite(Number(v)) && v.trim() !== '' ? Number(v) : null));
          // The side a section must open on ('o'/'e'), after 'r' only where it begins a page, else 'x'.
          const sides = csRoot.getPropertyValue('--pb-section-startson').split(',').map((v) => v.trim());
          const sideAt = (i: number, breaks: boolean) => (sides[i]?.startsWith('r') && !breaks ? null
            : sides[i]?.endsWith('o') ? 'odd' : sides[i]?.endsWith('e') ? 'even' : null);
          // Where each section's text sits between its margins ('t'op, 'c'entre, 'b'ottom,
          // 'j'ustified); a section past the list takes the last, as the other lists do.
          const vAligns = csRoot.getPropertyValue('--pb-section-valign').split(',').map((v) => v.trim());
          const vAlignAt = (i: number) => vAligns[Math.min(i, vAligns.length - 1)] ?? 't';
          const vAligned = vAligns.some((v) => v === 'c' || v === 'b' || v === 'j');
          // The columns blocks of the sections running the other way than the document ('r'/'l').
          const ways = csRoot.getPropertyValue('--pb-section-rtl').split(',').map((v) => v.trim());
          const columnDirs: { from: number; to: number; dir: 'rtl' | 'ltr' }[] = [];
          if (ways.some((v) => v === 'r' || v === 'l')) {
            let section = 0;
            editorView.state.doc.forEach((node, from) => {
              if (opensSection(node)) section++;
              const way = ways[Math.min(section, ways.length - 1)];
              if (node.type.name === 'columns' && way !== 'x') columnDirs.push({ from, to: from + node.nodeSize, dir: way === 'r' ? 'rtl' : 'ltr' });
            });
          }
          const mirrors = csRoot.getPropertyValue('--pb-section-mirror').split(',')
            .map((g) => g.split('|').map(Number))
            .filter((g) => g.length === 2 && g.every(Number.isFinite));
          const mirrorAt = (i: number) => mirrors[Math.min(i, mirrors.length - 1)] ?? [0, 0];
          // Only then does any block need its position: docPosBeforeElement is a pass's dearest call.
          const sided = inset.some((g) => g.some(Boolean)) || mirrors.some((g) => g.some(Boolean));

          // The frames of the headers and footers the text keeps clear of; null for none.
          const zoneHoles = readZoneHoles(csRoot.getPropertyValue('--pb-zone-holes'));
          const holesOn = (pg: number, grid: PageGrid, starts: number[], shared: number[], reach = grid.reachOf(pg)): (ZoneHole & { inset: number })[] => {
            if (!zoneHoles) return [];
            const at = sectionAtTop(pg, starts.slice(1), shared);
            const even = isLeftPage(printedPageNumber(pg, at, numStarts, (i) => starts[i] ?? 1));
            const top = grid.topOf(pg), [from, to] = [top + reach[0], grid.bottomOf(pg) - reach[1]];
            const first = pg === starts[at], ins = insetAt(at), mir = even ? mirrorAt(at)[first ? 0 : 1] : 0;
            const left = (first ? ins[0] : ins[2]) + mir, right = (first ? ins[1] : ins[3]) - mir;
            return holesFor(zoneHoles[Math.min(at, zoneHoles.length - 1)], first && at < zoneHoles.length, even)
              .map((h) => ({ ...h, inset: h.side === 'left' ? right : left, at: h.at + left - (h.sheet ? mir : 0), top: Math.max(from, top + h.top), bottom: Math.min(to, top + h.bottom) }))
              .filter((h) => h.bottom - h.top > 1).sort((a, b) => a.top - b.top);
          };

          const scale = getScaleFactor();
          const contentEdges = (el: HTMLElement): [number, number] => {
            const r = el.getBoundingClientRect(), cs = getComputedStyle(el), px = (v: string) => parseFloat(v) || 0;
            return [r.left / scale + px(cs.paddingLeft) + px(cs.borderLeftWidth), r.right / scale - px(cs.paddingRight) - px(cs.borderRightWidth)];
          };
          // A note no page of its section has room for beside a line of text asks for its first lines alone.
          const { footnotes, heights: noteHeights, sepSpace } = atOwnWidth(() => {
            const read = measureFootnotes(dom);
            longNotes = new Map();
            if (!read.heights.size) return read;
            const beside = read.sepSpace + (parseFloat(getComputedStyle(dom).lineHeight) || 20);
            const sections = Math.max(1, reach.length, csRoot.getPropertyValue('--pb-section-page').split(',').length);
            const least = Math.min(...Array.from({ length: sections }, (_, i) => textHeight(i))) - beside;
            for (const [id, height] of read.heights) {
              if (height <= least || height <= textHeight(sectionOfNote(dom, id)) - beside) continue;
              const lines = linesOfNote(read.footnotes.filter((n) => n.id === id), scale);
              longNotes.set(id, lines);
              read.heights.set(id, leastStart(lines));
            }
            return read;
          });
          // The lines of those that go on on narrower paper, as wide as that.
          const cutLines = new Map<string, NoteLines>();
          // The most of a page its notes take where one goes on: LibreOffice's, in an ODT and a DOCX.
          const noteShare = dom.closest('.paper')?.getAttribute('data-spacing-model') === 'max' ? 0.95 : 0.8;
          const collected = collectLeaves(textHeight, scale, noteHeights, sepSpace);
          // A section on other paper than the one before begins a page, however it was
          // inserted: no page holds two sizes, and both word processors break there.
          const paperW = csRoot.getPropertyValue('--pb-section-page-w').split(',').map(Number);
          const paperKeyAt = (i: number) => `${paperAt(i)}x${paperW[Math.min(i, paperW.length - 1)] ?? ''}`;
          let opened = 0;
          for (const leaf of collected) {
            if (!leaf.sectionStart) continue;
            opened++;
            if (paperKeyAt(opened) !== paperKeyAt(opened - 1)) leaf.forceBreakBefore = true;
          }

          // One placement of every leaf against a given per-page note reservation. It
          // owns all its accumulators, so the note fixed-point below can simply run it
          // again on a reservation that changed.
          function placeLeaves(noteHeights: Map<string, number>, sepSpace: number, beside: RowNote[] = []) {
            // Its own copy: a broken row's cells take that row's place in it.
            const leaves = collected.slice();
            // Note heights each page's anchors have claimed so far, in flow order.
            const claimed = new Map<number, number>();
            // The pages of each note that goes on, and those a rest has claimed room on.
            const noteParts = new Map<string, { lines: NoteLines; parts: NotePart[]; landed: number }>();
            const carried = new Set<number>(), full = new Set<number>();
            const claimPart = (lines: NoteLines, part: NotePart, landed: number) => {
              claimed.set(part.page, (claimed.get(part.page) ?? 0) + partHeight(lines, part));
              if (part.page > landed) carried.add(part.page);
            };
            // A blank page before a section takes none of a rest.
            const restRoom = (pg: number) => (blankPages.includes(pg) ? -Infinity : noteShare * roomOf(pg) - (claimed.get(pg) ?? 0) - sepSpace);
            const unclaimed = (pg: number) => !claimed.get(pg) && !blankPages.includes(pg);
            // The lowest anchor's line that a long note began below on a page: one in the next cell may stand higher.
            const anchorFeet = new Map<number, number>();
            const partOut = (id: string, landed: number, lineFoot: number) => {
              const textFoot = Math.max(lineFoot, anchorFeet.get(landed) ?? -Infinity);
              anchorFeet.set(landed, textFoot);
              const lines = cutLines.get(id) ?? longNotes.get(id) ?? atOwnWidth(() => linesOfNote(footnotes.filter((n) => n.id === id), scale));
              const parts = partNote(lines, landed, (pg) => (pg === landed
                ? Math.min(restRoom(pg), grid.contentBottomOf(pg) - textFoot - (claimed.get(pg) ?? 0) - sepSpace) : restRoom(pg)), unclaimed);
              noteParts.set(id, { lines, parts, landed });
              for (const part of parts) claimPart(lines, part, landed);
              if (parts.at(-1)?.page !== landed) full.add(landed);
            };
            // A section's paper begins at `from`: the rests claimed ahead on the one before are parted anew there.
            const partAnew = (from: number) => {
              const moved = [...noteParts.values()].map((note) => {
                const at = note.parts.findIndex((p) => p.page >= from && p.page > note.landed);
                return { note, rest: at < 0 ? [] : note.parts.splice(at) };
              }).filter(({ rest }) => rest.length);
              for (const { note, rest } of moved) {
                for (const p of rest) claimed.set(p.page, (claimed.get(p.page) ?? 0) - partHeight(note.lines, p));
              }
              for (const { note, rest } of moved) {
                const parts = partNote(note.lines, note.landed, restRoom, (pg) => (claimed.get(pg) ?? 0) < 1 && !blankPages.includes(pg), rest[0].from, from);
                note.parts.push(...parts);
                for (const part of parts) claimPart(note.lines, part, note.landed);
              }
            };
            // The notes anchored past a broken row's first cell or in a cell spanning rows, and what
            // `beside` — those of the run before — take on a page from what is laid out ahead of theirs.
            const rowNotes: RowNote[] = [];
            let rowCell = 0;
            const besideOn = (row: HTMLElement | undefined, pg: number) => (row
              ? beside.reduce((sum, n) => sum + (n.rows.includes(row) && n.cell > rowCell ? n.parts?.get(pg) ?? (n.page === pg ? noteHeights.get(n.id) ?? 0 : 0) : 0), 0) : 0);
            let cumulativeShift = 0;
            // Per-cell flow bracketing for a too-tall row (see Leaf flow markers): each
            // cell restarts from the shift inherited at the row top; the row then
            // advances the main shift by the tallest cell's added shift.
            let rowBaseline = 0;
            let [rowFoot, rowDrawnFoot] = [-Infinity, -Infinity];
            const endCell = (last: Leaf) => {
              rowFoot = Math.max(rowFoot, footOf(last));
              rowDrawnFoot = Math.max(rowDrawnFoot, footOf(last) + cumulativeShift - alignLead - rowBaseline);
            };
            // A cell's alignment spacer (`cellAlign`) keeps it inside the row's first part,
            // so it never grows the row.
            let alignLead = 0;
            // Where each table row landed: the shift at its top and its drawn extent. A cell
            // spanning rows flows from its first row's shift and breaks where those rows do.
            const rowsAt = new Map<HTMLElement, { shift: number; top: number; bottom: number; whole?: boolean }>();
            // What each row set higher than a page grows by for the pages it ends on (`--row-gap`).
            const rowGaps: { from: number; to: number; px: number }[] = [];
            // The headers repeated above a part of such a row where no cell's text goes on, in one of its cells.
            const restHeads: { docPos: number; top: number; header: { html: string; left: number; width: number } }[] = [];
            let span: { rows: HTMLElement[]; resume: number; cuts: Map<number, number>; end: number } | null = null;
            // Page each footnote anchor lands on, which is the page its note goes to.
            const anchorPages = new Map<string, number>();
            // Lowest rendered content bottom across all leaves (incl. parallel cells),
            // used for the page count — a single last-leaf reading misses taller cells.
            let maxEffectiveBottom = 0;
            // Page each section after the first begins on, in body order — the layer picks
            // a page's header/footer set from it.
            const sectionStartPages: number[] = [];
            // The sections (1 = the first past the document's own) that open below another's text.
            const sharedStarts: number[] = [];
            let sectionIndex = 0;
            let sectionFirstPage = 1;
            // First page per section, which is what a numbering restart counts from.
            const sectionFirstPages: number[] = [1];
            // The blank pages a section's start side inserts: no header or footer there.
            const blankPages: number[] = [];
            // The grid this placement lays out against, grown as each section's first
            // page becomes known, with its reaches. Built here, not read back, so a pass
            // never measures its own last answer.
            const grid = new PageGrid(paperAt(0), 0, reachAt(0), (numStarts[0] ?? 1) - 1);
            // How far section `i`'s numbers run ahead of the pages, opening on `first`.
            const aheadOf = (i: number, first: number) => printedPageNumber(0, i, numStarts, (k) => (k === i ? first : sectionFirstPages[k] ?? 1));
            for (const [pg, own] of ownReach) grid.setReach(pg, own);
            // The text's parts per page, for the holes; and the pages' reach with them: a hole
            // across the whole text at a page's top or foot shortens the page, and table rows,
            // which no float moves aside, start below a hole and end above one.
            const holeParts: HolePart[] = [];
            const belowHoles: { docPos: number; height: number }[] = [];
            const plainReach = new Map<number, [number, number]>();
            const holesAt = (pg: number) => {
              const plain = plainReach.get(pg) ?? grid.reachOf(pg);
              return { plain, holes: holesOn(pg, grid, sectionFirstPages, sharedStarts, plain) };
            };
            // Where a leaf's table stands across its page's text area, from its left and its
            // right edge, and how far the table goes on below the leaf's top; null for no table.
            const tableEnds = new Map<HTMLElement, { ends: [number, number]; foot: number }>();
            const tableAt = (i: number): { ends: [number, number]; rest: number } | null => {
              const leaf = leaves[i];
              let wrapper = leaf.tableRow?.wrapperEl ?? (leaf.inTableCell ? leaf.el.closest<HTMLElement>('.tableWrapper') : null);
              for (let up = wrapper; up; up = up.parentElement?.closest<HTMLElement>('.tableWrapper') ?? null) wrapper = up;
              if (!wrapper) return null;
              let known = tableEnds.get(wrapper);
              if (!known) {
                const [left, right] = contentEdges(dom), at = (wrapper.querySelector('table') ?? wrapper).getBoundingClientRect(), cs = getComputedStyle(wrapper);
                const drawn = wrapper.closest<HTMLElement>('.pb-shift'), was = drawn ? parseFloat(getComputedStyle(drawn).left) || 0 : 0;
                const own = (side: string) => parseFloat(cs.getPropertyValue(`--sec-inset-${side}`)) || 0;
                let foot = footOf(leaf);
                for (let k = i + 1; leaves[k] && wrapper.contains(leaves[k].el); k++) foot = Math.max(foot, footOf(leaves[k]));
                tableEnds.set(wrapper, known = { ends: [at.left / scale - was - left - own('left'), right - own('right') - at.right / scale + was], foot });
              }
              return { ends: known.ends, rest: known.foot - leaf.naturalTop };
            };
            // A table narrow enough to stand beside a hole is not in its way, and one that leaves
            // rows no room on page `pg` cannot be cleared.
            const passes = (h: ZoneHole & { inset: number }, [left, right]: [number, number], pg: number): boolean => {
              const plain = plainReach.get(pg) ?? grid.reachOf(pg);
              if (Math.max(h.top - grid.topOf(pg) - plain[0], grid.bottomOf(pg) - plain[1] - h.bottom) < MIN_ROWS_PX) return true;
              if (h.side === 'none') return false;
              const [from, to] = contentEdges(dom);
              return h.side === 'right' ? left + h.inset >= h.at - 1 : to - from - right - h.inset <= h.at + 1;
            };
            const holeReach = (i: number, page: number, top: number) => {
              const table = tableAt(i);
              for (let pg = page; pg <= page + 2; pg++) {
                const { plain, holes } = holesAt(pg);
                if (!holes.length && !plainReach.has(pg)) continue;
                plainReach.set(pg, plain);
                const high = grid.bottomOf(pg);
                let [from, to] = [grid.topOf(pg) + plain[0], high - plain[1]];
                for (const h of holes) if (h.side === 'none' && h.top <= from + 1) from = Math.max(from, h.bottom);
                for (const h of [...holes].reverse()) if (h.side === 'none' && h.bottom >= to - 1) to = Math.min(to, h.top);
                if (table) {
                  for (const h of holes) {
                    if (passes(h, table.ends, pg) || h.bottom <= (pg === page ? top : from) + 1 || h.top >= to - 1) continue;
                    if (pg > page && h.top >= from + table.rest - 1) continue;
                    if (pg > page && to - h.bottom > h.top - from) from = h.bottom; else { to = h.top; break; }
                  }
                }
                // What stands on the page already keeps the start it was placed at.
                if (pg === page && top > grid.topOf(pg) + plain[0] + 1) from = grid.contentTopOf(pg);
                if (to - from > MIN_ROWS_PX || pg === page) grid.setReach(pg, [from - grid.topOf(pg), high - to]);
              }
            };
            // A table that begins beside a hole of its page, or would run into one, starts below it, whole.
            const belowHole = (i: number, top: number): number => {
              const page = grid.pageAt(top), { plain, holes } = holesAt(page), { ends, rest } = tableAt(i)!;
              const end = grid.bottomOf(page) - plain[1];
              return holes.reduce((y, h) => (h.bottom > y + 1 && h.top < y + rest - 1 && end - h.bottom >= leaves[i].naturalHeight && !passes(h, ends, page) ? h.bottom : y), top);
            };
            const placements: {
              docPos: number;
              height: number;
              row: RowSpacer | null;
              hyphen?: boolean;
              under?: boolean;
              lead?: boolean;
              header?: { html: string; left: number; width: number };
              rule?: SpacerRule;
            }[] = [];
            // Each repeating table's header, and the page boundaries a cell's spacer draws it at.
            const headers = new Map<HTMLElement, { html: string; height: number } | null>();
            const headerOf = (w: HTMLElement) => {
              if (!headers.has(w)) headers.set(w, repeatedHeader(w));
              return headers.get(w) ?? null;
            };
            const headersDrawn = new Map<HTMLElement, Set<number>>();
            const roomOf = (pg: number) => grid.contentBottomOf(pg) - pageContentStart(pg, grid.reachOf(pg)[0], grid);
            // Whether a table's header repeats on a page: not where it leaves no room for what
            // opens the page below it, `need` px high. One answer per page, for all its cells.
            const headerPages = new Map<HTMLElement, Map<number, boolean>>();
            const headerOn = (w: HTMLElement, pg: number, need: () => number): number => {
              const height = headerOf(w)?.height ?? 0;
              if (!height) return 0;
              const pages = headerPages.get(w) ?? new Map<number, boolean>();
              headerPages.set(w, pages);
              if (!pages.has(pg)) pages.set(pg, height + need() <= roomOf(pg) + LINE_FIT_SLACK_PX);
              return pages.get(pg) ? height : 0;
            };
            const notesOf = (leaf: Leaf, down = Infinity): number => {
              const sum = (leaf.refs ?? []).reduce((n, a) => n + (a.dy < down ? noteHeights.get(a.id) ?? 0 : 0), 0);
              return sum && sum + sepSpace;
            };
            // What a leaf needs at least: one line of a block that splits, else all of it.
            const leastOf = (c: Leaf) => (c.kind === 'atomic' ? c.naturalHeight
              : firstLinesHeight(c.el, scale, 1, c.naturalHeight, textHeight(sectionIndex)).h + (parseFloat(getComputedStyle(c.el).paddingTop) || 0));
            // The same of a row that may break, by its cells' blocks: a first line of every cell.
            const leastOfRow = (row: Leaf, flow: Leaf[]) => Math.max(0, ...flow.map((c) => (c.cellStart ? c.naturalTop - row.naturalTop + leastOf(c) : 0)));
            // It breaks in `room` only where a block is left to cross; space below a text is none.
            const crosses = (row: Leaf, flow: Leaf[], room: number) => flow.some((c) => c.naturalTop - row.naturalTop + c.naturalHeight - (c.hang ?? 0) > room);
            const leastNoted = (c: Leaf) => { const h = leastOf(c); return h + notesOf(c, h); };
            // The most any block of leaf `i`'s broken row (or spanning cell) needs below a header.
            const cellNeed = (i: number, header: number, room: number): number => {
              let [from, to] = [i, i];
              const row = leaves[i].ofRow ?? (leaves[i].tableRow && leaves[i].el);
              if (row) {
                while (leaves[from - 1]?.ofRow === row) from--;
                while (leaves[to + 1]?.ofRow === row) to++;
              } else {
                while (from > 0 && !leaves[from].spanStart) from--;
                while (to < leaves.length - 1 && !leaves[to].spanEnd) to++;
              }
              let need = 0;
              for (const c of leaves.slice(from, to + 1)) {
                const whole = c.naturalHeight + notesOf(c);
                if (whole > need) need = Math.max(need, header + whole <= room ? whole : leastNoted(c));
              }
              return need;
            };
            // Where the flow (not a break the document asks for) opens a page.
            const pageStarts: number[] = [];
            const allStarts: { pos: number; page: number }[] = [];
            // Where each columns fragment lands on its page (draftFragmentTop).
            const fragmentTops = new Map<HTMLElement, number>();
            const NEXT_PAGE = new Set(['leaf-jump-to-next-page', 'atomic-push-to-next-page', 'line-split', 'split-fallback-push-whole-leaf', 'keep-with-next']);
            // Node-decoration range collapsing the trailing empty paragraph after a
            // document-final columns chain when it sits past the page content area.
            let collapsedTrailing: { from: number; to: number } | null = null;
            // Node-decoration ranges dropping the space before a block a soft break put
            // at a page top (probed in LibreOffice); a hard break and the first block keep it.
            const pageTopBlocks: { from: number; to: number }[] = [];
            // Cells of a broken row drawn from their top (`cellAlign`).
            const topCells: { from: number; to: number }[] = [];
            // Top-level blocks a section's own side margins inset, keyed by doc position.
            const sectionInsets = new Map<number, { to: number; left: number; right: number; mirror: number }>();
            // Columns sections whose page break keeps their first block's space above.
            const sectionTops: { from: number; to: number; px: number }[] = [];
            // Parts of a block moved across to their own page's sides (placeSides).
            const sideShifts: { from: number; to: number; dx: number; inline: boolean; end?: boolean }[] = [];
            // Each top-level block's placed extent, for the pages a section aligns vertically.
            const vBlocks = new Map<HTMLElement, { top: number; bottom: number; section: number }>();
            // Close/open bands for in-cell + between-rows table breaks. Keyed by the
            // rounded openY (the grouping id) → the unrounded openY (so the band lands
            // exactly on the page cycle) plus whether it's a between-rows break.
            // `cut`/`end`: between the lines a spacer row draws at this boundary, which a mask
            // there for a cell's own break (a cell spanning the rows) leaves to the spacer.
            const tableBands = new Map<number, { openY: number; rowBreak: boolean; lines: boolean; left: number; right: number; covered?: HTMLElement }>();
            const leavesDebug: PageBreakDebugSnapshot['leaves'] = [];
            const placementsDebug: PageBreakDebugSnapshot['placements'] = [];

            // A page's side insets against .tiptap's padding: the section's own margins,
            // and on a left page of a mirrored section the difference between its two.
            const sideInset = (pg: number, section = sectionIndex): [left: number, right: number, mirror: number] => {
              const ins = insetAt(section);
              const first = pg === sectionFirstPages[section];
              const printed = printedPageNumber(pg, sectionAtTop(pg, sectionFirstPages.slice(1), sharedStarts), numStarts, (i) => sectionFirstPages[i] ?? 1);
              const mir = isLeftPage(printed) ? mirrorAt(section)[first ? 0 : 1] : 0;
              return [Math.round((first ? ins[0] : ins[2]) + mir), Math.round((first ? ins[1] : ins[3]) - mir), mir];
            };
            // A page's notes stand at the sides of the section in force at its top.
            const noteInset = (pg: number) => (sided ? sideInset(pg, sectionAtTop(pg, sectionFirstPages.slice(1), sharedStarts)) : [0, 0]);
            // The inset the top-level block takes is the page its first leaf starts on. A
            // later part on a page of the same text width but other sides is moved across
            // (`pb-shift`, out of the flow so nothing is re-measured), as both word processors
            // set each part at its own page's margins; a width change would re-break the lines.
            const blockSides = new Map<HTMLElement, { from: number; left: number; right: number }>();
            const placeSides = (leaf: Leaf, shiftAtTop: number, applied: { at: number; height: number; docPos: number; split: boolean }[]) => {
              let shift = shiftAtTop;
              for (const a of applied) if (!a.split) shift += a.height;
              const [left, right, mirror] = sideInset(grid.pageAt(leaf.naturalTop + shift));
              let block: HTMLElement = leaf.el;
              while (block.parentElement && block.parentElement !== dom) block = block.parentElement;
              let sides = blockSides.get(block);
              if (!sides) {
                const from = block.parentElement === dom ? docPosBeforeElement(block) : null;
                const node = from !== null ? editorView.state.doc.nodeAt(from) : null;
                if (from === null || !node) return;
                sides = { from, left, right };
                blockSides.set(block, sides);
                if (left || right) sectionInsets.set(from, { to: from + node.nodeSize, left, right, mirror });
              }
              if (leaf.inTableCell) return;
              const width = sides.left + sides.right;
              const leafFrom = leaf.el === block ? sides.from : docPosBeforeElement(leaf.el);
              const leafNode = leafFrom !== null ? editorView.state.doc.nodeAt(leafFrom) : null;
              if (leafFrom === null || !leafNode) return;
              let leafLeft = sides.left;
              if (leaf.el !== block && left !== sides.left && left + right === width) {
                sideShifts.push({ from: leafFrom, to: leafFrom + leafNode.nodeSize, dx: left - sides.left, inline: false });
                leafLeft = left;
              }
              const splits = applied.filter((a) => a.split);
              for (let k = 0; k < splits.length; k++) {
                shift += splits[k].height;
                const [l, r] = sideInset(grid.pageAt(leaf.naturalTop + splits[k].at + shift));
                if (l === leafLeft || l + r !== width) continue;
                const to = splits[k + 1]?.docPos ?? leafFrom + leafNode.nodeSize - 1;
                // The last part takes what is typed at the paragraph's end along until the next pass.
                sideShifts.push({ from: splits[k].docPos, to, dx: l - leafLeft, inline: true, end: !splits[k + 1] });
              }
            };

            // The foot of what of a spanning cell's text, from leaf `i` on, fits above `end`.
            const fitEnd = (i: number, end: number) => {
              let foot = leaves[i].naturalTop + cumulativeShift;
              for (let k = i; k < leaves.length; k++) {
                const c = leaves[k];
                const top = c.naturalTop + cumulativeShift;
                if (top + c.naturalHeight - (c.hang ?? 0) <= end) foot = top + c.naturalHeight;
                else {
                  const split = top < end && c.kind !== 'atomic' ? findLineSplit(c.el, end - top, scale, 1, textHeight(sectionIndex), c.naturalHeight > textHeight(sectionIndex), c.hang ?? 0) : null;
                  if (split) foot = split === 'fits' ? end : top + split.naturalLineTop;
                  break;
                }
                if (c.spanEnd) break;
              }
              return foot;
            };

            for (let i = 0; i < leaves.length; i++) {
              const leaf = leaves[i];
              // Enter a cell flow: capture the previous cell's added shift, then restart
              // this cell from the row baseline so its measured tops align.
              if (leaf.cellStart) {
                rowCell = leaf.rowStart ? 0 : rowCell + 1;
                if (leaf.rowStart) {
                  rowBaseline = cumulativeShift;
                  [rowFoot, rowDrawnFoot] = [-Infinity, -Infinity];
                } else endCell(leaves[i - 1]);
                cumulativeShift = rowBaseline;
                alignLead = 0;
              }
              if (leaf.spanStart) {
                span = { rows: leaf.spanStart.rows, resume: cumulativeShift, ...spanCuts(leaf.spanStart.cell, leaf.spanStart.rows, rowsAt, grid) };
                cumulativeShift = rowsAt.get(leaf.spanStart.rows[0])?.shift ?? cumulativeShift;
              }
              let effectiveTop = leaf.naturalTop + cumulativeShift;
              if (zoneHoles && leaf.tableRow?.isFirstRow && !leaf.inTableCell && !leaf.forceBreakBefore) {
                const height = belowHole(i, effectiveTop) - effectiveTop, { docPos } = leafSpacer(leaf);
                if (height > 0.5 && docPos !== null) {
                  placements.push({ docPos, height, row: null });
                  belowHoles.push({ docPos, height });
                  cumulativeShift += height;
                  effectiveTop += height;
                }
              }
              let effectiveBottom = effectiveTop + leaf.naturalHeight;
              const page = grid.pageAt(effectiveTop);
              if (zoneHoles) holeReach(i, page, effectiveTop);
              // The space a manual break keeps is a margin in the larger-of spacing model,
              // outside the box the leaf is measured by, less the space below the block
              // before it, which LibreOffice still collapses with it (probed: 24 − 6pt → 18).
              const blockEl = leaf.tableRow?.isFirstRow ? leaf.tableRow.wrapperEl : leaf.el;
              const keeps = !!leaf.forceBreakBefore && (atStart === 's' ? startsSection(blockEl) : atStart !== '0');
              const sectionTop = keeps ? Math.max(0, (leaf.columnsFragment?.spaceAbovePx ?? 0) - (marginModel ? leaves[i - 1]?.spaceAfter ?? 0 : 0)) : 0;
              if (sectionTop > 0.5) {
                const from = docPosBeforeElement(leaf.el);
                const node = from !== null ? editorView.state.doc.nodeAt(from) : null;
                if (from !== null && node) sectionTops.push({ from, to: from + node.nodeSize, px: Math.round(sectionTop) });
              }
              const kept = marginModel && keeps && !leaf.inTableCell && !leaf.lifted ? Math.max(0,
                (parseFloat(getComputedStyle(blockEl).marginTop) || 0) - (leaves[i - 1]?.spaceAfter ?? 0)) : 0;
              // A section's first page uses its "first" reaches, every other page its
              // "rest" ones — page 1 is section 1's first page.
              if (leaf.sectionStart) {
                // Where the section really begins: a forced break moves its first block to
                // the next page, and that page is the one its "first" zones belong to.
                const prevStart = grid.contentTopOf(page);
                const pushed = !!leaf.forceBreakBefore && i > 0 && effectiveTop - kept > prevStart + 0.5;
                sectionIndex++;
                sectionFirstPage = pushed ? page + 1 : page;
                sectionFirstPages[sectionIndex] = sectionFirstPage;
                // A section that must open on a right or left page takes the blank page
                // before it — never the document's first page. The sheet decides, not the
                // printed number: LibreOffice pads a restart at 1 onto an even sheet (probed).
                const side = i > 0 ? sideAt(sectionIndex, !!leaf.forceBreakBefore) : null;
                if (side) {
                  if ((sectionFirstPage % 2 === 0 ? 'even' : 'odd') !== side) {
                    blankPages.push(sectionFirstPage);
                    sectionFirstPage++;
                    sectionFirstPages[sectionIndex] = sectionFirstPage;
                  }
                }
                // Its paper governs from its first page on. Setting it here can only move
                // pages *below* that one, so the page just resolved stays valid. Below another's
                // text it governs from the next page, its first if the first line goes there too.
                if (i > 0 && grid.pageAt(maxEffectiveBottom - 1) >= sectionFirstPage) sharedStarts.push(sectionIndex);
                const governs = sectionFirstPage + (sharedStarts.includes(sectionIndex) ? 1 : 0);
                grid.setFrom(governs, paperAt(sectionIndex), 0, reachAt(sectionIndex), aheadOf(sectionIndex, governs));
                partAnew(blankPages.includes(sectionFirstPage - 1) ? sectionFirstPage - 1 : sectionFirstPage);
              }
              // Its first line kept on the shared page, the next one is no first page of its own.
              const keepShared = () => {
                if (!leaf.sectionStart || sharedStarts.at(-1) !== sectionIndex) return;
                grid.setFrom(sectionFirstPage + 1, paperAt(sectionIndex), 0, laterBand(reachAt(sectionIndex)), aheadOf(sectionIndex, sectionFirstPage));
                partAnew(sectionFirstPage + 1);
              };
              const onFirst = page === sectionFirstPage && !sharedStarts.includes(sectionIndex);
              const pageTop = grid.topOf(page);
              const topAt = (pg: number) => grid.reachOf(pg)[0];
              const contentStart = pageTop + topAt(page);
              // The page's notes end its body: those claimed by the leaves above, plus this
              // leaf's own while anchor and note both fit. The first anchor that does not
              // ends the page at its line, so anchor and note move on together. The leaf's
              // part on the page begins `from` below its top, moved down by `shift`.
              // A long note the text reached on a page: parted once the leaf goes on below its line.
              let reached: { id: string; dy: number; page: number; foot: number } | null = null, noteCut = false;
              const footIn = (anchor: NoteAnchor) => (leaf.kind === 'splittable' ? anchor.foot ?? anchor.dy : leaf.naturalHeight);
              const endOn = (pg: number, from: number, shift: number): number => {
                if (reached && reached.page < pg && reached.dy < from && !noteParts.has(reached.id)) partOut(reached.id, reached.page, reached.foot);
                noteCut = false;
                const start = pageContentStart(pg, topAt(pg), grid);
                let end = grid.contentBottomOf(pg);
                let taken = (claimed.get(pg) ?? 0) + besideOn(leaf.ofRow ?? (leaf.tableRow && leaf.el), pg);
                if (taken) end -= Math.min(taken + sepSpace, roomOf(pg) - 1);
                if (span?.cuts.has(pg)) end = Math.min(end, span.cuts.get(pg)!);
                for (const anchor of leaf.refs ?? []) {
                  const h = noteHeights.get(anchor.id);
                  if (h === undefined || anchor.dy < from) continue;
                  const cost = h + (taken ? 0 : sepSpace);
                  const anchorTop = effectiveTop + shift + anchor.dy;
                  if (anchorTop > end) break;
                  if (noteCut) {
                    if (anchorTop > (reached?.foot ?? end) - 1) return anchorTop;
                    continue;
                  }
                  // Where a rest leaves the page's first line no room for its note, that waits for the next.
                  if (carried.has(pg) && anchorTop <= start + 2 && effectiveTop + shift + (anchor.foot ?? anchor.dy) > end - cost) continue;
                  if (longNotes.has(anchor.id) && !noteParts.has(anchor.id)) {
                    const foot = effectiveTop + shift + footIn(anchor);
                    if (foot > end - cost + LINE_FIT_SLACK_PX) return Math.max(anchorTop, start + 1);
                    reached = { id: anchor.id, dy: anchor.dy, page: pg, foot };
                    end = Math.max(foot, grid.contentBottomOf(pg) - Math.max(noteShare * roomOf(pg), taken + cost));
                    noteCut = true;
                    continue;
                  }
                  if (anchorTop > end - cost) return Math.max(anchorTop, start + 1);
                  end = Math.max(end - cost, start + 1);
                  taken += h;
                }
                return end;
              };
              const contentEnd = endOn(page, -Infinity, 0);

              // A row that may break and does not fit: its cells take its place where a first line
              // of every cell fits the page and a block is left to cross it (as LibreOffice breaks).
              // A first row opening a section or forced onto a new page moves whole: both ride it.
              if (leaf.cells && !leaf.sectionStart && !leaf.forceBreakBefore && effectiveBottom > contentEnd) {
                const room = contentEnd - effectiveTop;
                const flow = leaf.cells();
                const within = (c: Leaf) => c.naturalTop - leaf.naturalTop;
                const least = leastOfRow(leaf, flow);
                if (least <= room && crosses(leaf, flow, room)) {
                  leaves.splice(i, 1, ...flow);
                  i--;
                  continue;
                }
                // Beside the rest of a long note the next page may hold a part of it only.
                const start = pageContentStart(page + 1, topAt(page + 1), grid);
                if (carried.has(page + 1) && effectiveTop > contentStart + 0.5) {
                  const free = endOn(page + 1, -Infinity, start - effectiveTop) - start - (leaf.tableRow ? headerOn(leaf.tableRow.wrapperEl, page + 1, () => least) : 0);
                  if (least <= free && leaf.naturalHeight > free) {
                    leaves.splice(i, 1, { el: leaf.el, kind: 'atomic', naturalTop: leaf.naturalTop, naturalHeight: 0, tableRow: leaf.tableRow, forceBreakBefore: true }, ...flow);
                    i--;
                    continue;
                  }
                }
                // It goes to the next page, and breaks there if the header leaves room for a part of it.
                const wrapper = leaf.tableRow?.wrapperEl;
                if (wrapper && !leaf.tableRow?.isFirstRow && headerOf(wrapper) && effectiveTop > contentStart + 0.5) {
                  const header = headerOn(wrapper, page + 1, () => Math.max(...flow.map((c) => (c.cellStart ? within(c) + leastNoted(c) : 0))));
                  if (header && header + leaf.naturalHeight + notesOf(leaf) > roomOf(page + 1) + LINE_FIT_SLACK_PX) {
                    leaves.splice(i, 1, { el: leaf.el, kind: 'atomic', naturalTop: leaf.naturalTop, naturalHeight: 0, tableRow: leaf.tableRow, forceBreakBefore: true }, ...flow);
                    i--;
                    continue;
                  }
                }
              }

              // A row taller than a page opens the next one where a cell's first line has no room here.
              if (leaf.tallRow && !leaf.sectionStart && !leaf.forceBreakBefore && effectiveTop > contentStart + 0.5) {
                const lead = leaf.tallRow, end = leaves.findIndex((l, k) => k >= i && l.rowEnd);
                const least = Math.max(...leaves.slice(i, end + 1).map((c) => (c.cellStart ? c.naturalTop - lead.naturalTop + leastOf(c) : 0)));
                leaf.tallRow = undefined;
                if (least > contentEnd - lead.naturalTop - cumulativeShift) {
                  leaves.splice(i, 0, lead);
                  i--;
                  continue;
                }
              }

              // A leaf may need several spacers: a splittable block taller than one
              // page crosses multiple boundaries, one break each.
              const breaks: {
                height: number;
                docPos: number | null;
                hyphen?: boolean;
                under?: boolean;
                row: RowSpacer | null;
                bandOpenY: number | null;
                reason: string;
                // Offset from the leaf's top this break applies from: 0 for a whole-leaf
                // push, the line's own top for a split — which is what tells an anchor
                // below the split apart from one above it.
                naturalY: number;
              }[] = [];
              // Set when a leaf overflows but no spacer can bridge it (block > one page).
              let noPushReason: string | null = null;
              // A break in a row under a repeated header starts the rest below the header's copy.
              const repeated = leaf.repeatWrapper ? headerOf(leaf.repeatWrapper) : null;
              // So does an endnote's below the separator there, but the first one moved on whole.
              const headerExtra = (pg: number, split = false) => (repeated && leaf.repeatWrapper
                ? headerOn(leaf.repeatWrapper, pg, () => cellNeed(i, repeated.height, roomOf(pg)))
                : leaf.noteBand && (split || !leaf.noteBand.first) ? leaf.noteBand.px : 0);
              // The next page with room for a leaf that does not part: the rest of a long note may leave one too little.
              const nextFor = (): number => {
                let to = page + 1;
                if (leaf.columnsFragment || leaf.kind !== 'atomic') return to;
                for (; carried.has(to); to++) {
                  const top = pageContentStart(to, topAt(to), grid) + headerExtra(to);
                  if (top + leaf.naturalHeight - (leaf.hang ?? 0) <= endOn(to, -Infinity, top - effectiveTop)) break;
                }
                return to;
              };
              // A section whose top page margin is smaller than the document's starts above
              // where .tiptap's own padding puts it. Only where nothing was pushed down onto
              // this page ahead of it — a spacer can add space, so only a lift is missing.
              if (
                leaf.sectionStart && onFirst
                && effectiveTop > contentStart + 0.5 && effectiveTop <= pageTop + vm.top + 0.5
              ) {
                const { docPos, row } = leafSpacer(leaf);
                breaks.push({ height: contentStart - effectiveTop, docPos, row, bandOpenY: null, reason: 'section-margin-lift', naturalY: 0 });
                effectiveBottom += contentStart - effectiveTop;
                effectiveTop = contentStart;
              }
              // A cell set to the middle or bottom of a row that breaks is drawn from its top and
              // aligned within the row's part on this page (LibreOffice): down to the last line
              // the other cells keep here, never into the gap.
              if (leaf.cellAlign) {
                const from = docPosBeforeElement(leaf.cellAlign.cell);
                const node = from !== null ? editorView.state.doc.nodeAt(from) : null;
                if (from !== null && node) topCells.push({ from, to: from + node.nodeSize });
                let a = i, partEnd = effectiveTop;
                while (a > 0 && !leaves[a].rowStart) a--;
                if (span) partEnd = Math.min(contentEnd, span.end);
                else for (let k = a; k < leaves.length && (k === a || !leaves[k - 1].rowEnd); k++) {
                  const c = leaves[k];
                  if (c.cellAlign) { while (k + 1 < leaves.length && !leaves[k + 1].cellStart && !leaves[k].rowEnd) k++; continue; }
                  const top = c.naturalTop + rowBaseline;
                  if (top + c.naturalHeight - (c.hang ?? 0) <= contentEnd) partEnd = Math.max(partEnd, top + c.naturalHeight);
                  else if (top < contentEnd && c.kind !== 'atomic') {
                    const split = findLineSplit(c.el, contentEnd - top, scale, 1, textHeight(sectionIndex), c.naturalHeight > textHeight(sectionIndex), c.hang ?? 0);
                    if (split) partEnd = Math.max(partEnd, split === 'fits' ? contentEnd : top + split.naturalLineTop);
                  }
                }
                // A spanning cell's text running on past its part is aligned by what fits there.
                const free = Math.min(partEnd, contentEnd) - (span ? fitEnd(i, partEnd) : effectiveTop + leaf.cellAlign.height);
                const lead = free > 0.5 ? (leaf.cellAlign.bottom ? free : free / 2) : 0;
                if (lead > 0.5) {
                  const { docPos, row } = leafSpacer(leaf);
                  breaks.push({ height: lead, docPos, row, bandOpenY: null, reason: 'cell-align', naturalY: 0 });
                  effectiveTop += lead;
                  effectiveBottom += lead;
                  alignLead = lead;
                }
              }
              // Space above this leaf loses for opening a page — taken off the flow below it.
              let droppedShift = 0;

              // A sequential-fill chain's fragment box may run to the page bottom, which
              // would shove this trailing empty paragraph onto a phantom extra page —
              // leave it in place and out of the page count; typed text re-enables it.
              if (
                i === leaves.length - 1 &&
                leaf.el.tagName === 'P' &&
                !(leaf.el.textContent ?? '').length &&
                leaves[i - 1]?.columnsFragment
              ) {
                // Past the content area its height (+ .tiptap bottom padding) grows the
                // element into the next page cycle, where the background gradient paints
                // a phantom page top — collapse it visually (height:0 node decoration).
                if (effectiveBottom > contentEnd) {
                  const from = docPosBeforeElement(leaf.el);
                  const node = from !== null ? editorView.state.doc.nodeAt(from) : null;
                  if (from !== null && node) collapsedTrailing = { from, to: from + node.nodeSize };
                }
                leavesDebug.push({
                  index: i,
                  tag: leaf.el.tagName,
                  kind: leaf.kind,
                  inTableCell: !!leaf.inTableCell,
                  tableRow: null,
                  naturalTop: leaf.naturalTop,
                  naturalHeight: leaf.naturalHeight,
                  textPreview: '',
                  intraSpacerHeights: [],
                  effectiveTop,
                  effectiveBottom,
                  pageOfTop: page,
                  pageOfBottom: grid.pageAt(effectiveBottom),
                  contentStart,
                  contentEnd,
                  overflowsPageEnd: effectiveBottom > contentEnd,
                });
                placementsDebug.push({
                  leafIndex: i,
                  docPos: null,
                  height: 0,
                  reason: collapsedTrailing
                    ? 'trailing-empty-after-columns-collapsed'
                    : 'trailing-empty-after-columns',
                  spacerKind: 'none',
                  columns: null,
                });
                continue;
              }

              // Breaks a splittable leaf at every page end it crosses, from page `pg` on, whose
              // text ends at `end`. `opens`: nothing stands above it there.
              const splitLines = (pg: number, end: number, opens: boolean) => {
                // Only a push onto a page: a lift or an alignment is in `effectiveTop` already.
                const pushed = breaks.find((b) => b.bandOpenY !== null);
                let shift = Math.round(pushed?.height ?? 0);
                // A row breaks at any line of a cell; one that may not, but is higher than a page, leaves
                // a first line alone at the end, never a last one at the top (probed in LibreOffice).
                const guarded = leaf.naturalHeight <= textHeight(sectionIndex)
                  && leaf.el.getAttribute('data-widow-control') !== 'false';
                // Taller than a page slot: the widow-orphan rule is unsatisfiable there,
                // and splitting beats overflowing.
                const kept = leaf.naturalHeight <= textHeight(sectionIndex) && leaf.el.matches('.note[data-keep-lines="true"]');
                const minLines = kept ? Infinity : guarded && !leaf.inTableCell ? MIN_KEPT_LINES : 1;
                const minCarried = guarded && leaf.inTableCell && leaf.el.closest('tr')?.dataset.cantSplit === 'true' ? MIN_KEPT_LINES : minLines;
                const tall = leaf.naturalHeight > textHeight(sectionIndex);
                const hang = leaf.hang ?? 0;
                // Every split lies below the one before, or a line taller than a page would be
                // moved on forever: it stays on the page it opens and runs over its end.
                let below = -Infinity;
                // Lines carried off from beside a float, or along with one, wrap anew: read with the last
                // pass's break back in place, and the difference taken off the flow below.
                let height = leaf.naturalHeight;
                const shown: HTMLElement[] = [];
                const reflow = (docPos: number) => {
                  const sp = Array.from(leaf.el.querySelectorAll<HTMLElement>('[data-page-break-spacer]'))
                    .find((s) => s.style.display === 'none' && !s.closest('.textbox-node') && docPosBeforeElement(s) === docPos);
                  if (!sp || !leaf.remeasure) { wrapsUnread = true; return; }
                  const was = leaf.remeasure().textHeight;
                  sp.style.display = '';
                  shown.push(sp);
                  placedLines?.delete(leaf.el);
                  const now = leaf.remeasure();
                  height += now.textHeight - was;
                  droppedShift += was - now.textHeight;
                  leaf.refs = now.refs;
                };
                const done = () => {
                  if (!shown.length) return;
                  for (const sp of shown) sp.style.display = 'none';
                  placedLines?.delete(leaf.el);
                };
                for (;;) {
                  // Boundaries are in the leaf's spacer-free natural coords, so successive
                  // splits stay correct.
                  const boundary = end - effectiveTop - shift;
                  if (boundary + hang + LINE_FIT_SLACK_PX >= height) break;
                  let split = findLineSplit(leaf.el, boundary, scale, minLines, textHeight(sectionIndex), tall, hang, below, opens, minCarried);
                  if (!split && (opens || noteCut) && minCarried > 1) split = findLineSplit(leaf.el, boundary, scale, 1, textHeight(sectionIndex), tall, hang, below, opens);
                  if (split === 'fits') break;
                  const next = pg + 1;
                  const target = pageContentStart(next, topAt(next), grid);
                  if (!split) {
                    if (opens || pushed || below !== -Infinity) break;
                    // Only a float no page can hold runs over: it moves nothing.
                    if (leaf.remeasure && leaf.remeasure().textHeight <= boundary + hang + LINE_FIT_SLACK_PX
                      && !movingFloats(leaf.el, textHeight(sectionIndex)).length) break;
                    // The first lines miss this page: the leaf moves on whole and splits from there.
                    const { docPos, row } = leafSpacer(leaf);
                    if (docPos === null) break;
                    const h = target + headerExtra(next) - effectiveTop;
                    breaks.push({ height: h, docPos, row, bandOpenY: target, reason: 'split-fallback-push-whole-leaf', naturalY: 0 });
                    break;
                  }
                  if (!breaks.length) keepShared();
                  const h = target + headerExtra(next, true) - (effectiveTop + shift + split.naturalLineTop);
                  pg = next;
                  // The line before ran over onto this page or past it: on to this page's end.
                  if (h > 0) {
                    breaks.push({
                      height: h,
                      docPos: split.docPos,
                      hyphen: split.hyphen,
                      under: split.under,
                      row: null,
                      bandOpenY: target,
                      reason: 'line-split',
                      naturalY: split.naturalLineTop,
                    });
                    // As drawn (whole px), or a long block drifts by the fractions page by page.
                    shift += Math.round(h);
                    // A page cut short by a spanning cell may pass the line on to the next one.
                    if (!span?.cuts.has(pg)) below = split.naturalLineTop;
                    if (split.rewraps) reflow(split.docPos);
                  }
                  end = endOn(pg, h > 0 ? split.naturalLineTop : below, shift);
                }
                done();
              };

              // A manual page break forces the block to the next page's top (never the first
              // leaf, so no leading blank page); once settled at a page top the guard stops.
              // A section held back for its own side skips the sheets between: its first
              // page is settled above, so the spacer reaches straight for that one.
              const skipTo = leaf.sectionStart && sectionFirstPage > page ? sectionFirstPage : 0;
              const forced = skipTo > 0 || (!!leaf.forceBreakBefore && i > 0 && effectiveTop - kept > contentStart + 0.5);

              if (forced) {
                // The target page's own content start: a section beginning there brings
                // its first-page header with it.
                const targetPage = skipTo || page + 1;
                const target = pageContentStart(targetPage, topAt(targetPage), grid);
                const { docPos, row } = leafSpacer(leaf);
                breaks.push({
                  height: target + kept - effectiveTop,
                  docPos,
                  row,
                  bandOpenY: target,
                  reason: 'forced-page-break',
                  naturalY: 0,
                });
              } else if (effectiveTop < contentStart && (i > 0 || effectiveTop < contentStart - 1)) {
                // i === 0 only reaches here when a tall header on page 1 pushes the very
                // first block down below its content start (a >1px gap); otherwise the
                // first block already sits at the content start.
                const { docPos, row } = leafSpacer(leaf);
                breaks.push({
                  height: contentStart + (leaf.noteBand ? headerExtra(page) : 0) - effectiveTop,
                  docPos,
                  row,
                  bandOpenY: contentStart,
                  reason: 'pre-leaf-push-to-content-start',
                  naturalY: 0,
                });
              } else if (effectiveTop >= contentEnd || (effectiveTop > contentStart + 0.5 && bandLeaves(leaf, leaves[i - 1], effectiveTop, page, contentEnd, scale, textHeight(sectionIndex), grid))) {
                const next = nextFor(), target = pageContentStart(next, topAt(next), grid);
                const { docPos, row } = leafSpacer(leaf);
                breaks.push({
                  height: target + headerExtra(next) + rowOpenLift(leaf) - effectiveTop,
                  docPos,
                  row,
                  bandOpenY: target,
                  reason: effectiveTop < contentEnd ? 'band-takes-block-along' : 'leaf-jump-to-next-page',
                  naturalY: 0,
                });
                // Space below is not part of what has to fit: a block whose last line ends
                // on the page keeps it and the gap is dropped at the page bottom, the way
                // space above is at a page top (probed: 2cm below a line 8mm short of it).
              } else if (effectiveBottom - (leaf.hang ?? 0) > contentEnd + (leaf.kind === 'splittable' ? LINE_FIT_SLACK_PX : 0)) {
                // Nothing above it on this page: moving it on would leave the page empty, so
                // it stays and overflows, as in LibreOffice — e.g. below a page-tall footer.
                // The space above that the box holds and a page top takes off.
                const topSpace = !leaf.inTableCell && !keeps && (!marginModel || leaf.lifted) ? leaf.spaceAbove ?? 0 : 0;
                const pageOpener = effectiveTop - (parseFloat(getComputedStyle(leaf.el).marginTop) || 0) <= contentStart + 0.5;
                if (leaf.kind === 'atomic') {
                  const cf = leaf.columnsFragment;
                  if (cf && cf.firstBlockNeededPx + COLUMNS_FIT_MARGIN_PX <= contentEnd - effectiveTop) {
                    // columnsFlow.ts will split the fragment, between blocks or inside the
                    // first, so a prefix fills this page; pushing it whole would fight that.
                    noPushReason = 'columns-await-flow';
                  } else if (cf && effectiveTop <= contentStart + 0.5) {
                    // Already at a page top and still too tall (a paragraph taller
                    // than the page slot): pushing just moves the problem one page
                    // down forever — the flow line-splits the paragraph instead.
                    noPushReason = 'columns-line-split-pending';
                  } else if (leaf.indexHead !== undefined && effectiveTop + leaf.indexHead <= contentEnd) {
                    // The index's rows are paragraphs in both word processors: it starts
                    // here and breaks between them, which its own view does.
                    noPushReason = 'index-breaks-rows';
                  } else if (pageOpener && !cf && !carried.has(page)) {
                    noPushReason = 'page-opener-no-push';
                  } else if (leaf.naturalHeight - (leaf.hang ?? 0) - topSpace <= textHeight(sectionIndex) + LINE_FIT_SLACK_PX || cf || leaf.indexHead !== undefined) {
                    // A columns fragment may be pushed even when taller than a page:
                    // the flow splits it again once it sits at the next page top.
                    const next = nextFor(), target = pageContentStart(next, topAt(next), grid);
                    const { docPos, row } = leafSpacer(leaf);
                    breaks.push({
                      height: target + headerExtra(next) + rowOpenLift(leaf) - effectiveTop,
                      docPos,
                      row,
                      bandOpenY: target,
                      reason: 'atomic-push-to-next-page',
                      naturalY: 0,
                    });
                  } else {
                    noPushReason = 'atomic-too-tall-no-push';
                  }
                } else {
                  splitLines(page, contentEnd, pageOpener);
                  if (breaks.length === 0) noPushReason = pageOpener ? 'page-opener-no-push' : 'splittable-too-tall-no-push';
                }
              }
              // A block moved on whole breaks on the page it opens, where that is too short for it.
              const moved = breaks.at(-1);
              if (leaf.kind === 'splittable' && moved && moved.bandOpenY !== null && moved.reason !== 'line-split' && moved.docPos !== null) {
                const pg = grid.pageAt(moved.bandOpenY);
                splitLines(pg, endOn(pg, -Infinity, moved.height), true);
              }

              // Keep with next: a heading that fits but whose successor's first line does
              // not is left stranded at the page foot, so it goes down with it. A run of
              // kept blocks goes down from its first one, whole, when it fits on a page.
              // `beside`: the block is measured back beside a float, where the next one may start below it.
              const strands = (top: number, bottom: number, end: number, beside = false): boolean => {
                // A block that opens a page of its own cannot stand below this one anywhere.
                if (!leaf.keepNext || i + 1 >= leaves.length || leaves[i + 1].forceBreakBefore) return false;
                // What the run needs below this block: its space below, the kept blocks with the margins
                // between, the last one's padding (an atomic leaf has it) and first lines. A box may begin
                // beside this block's float: only what lies below its bottom counts, no line beside it.
                const from = leaf.naturalTop + leaf.naturalHeight + (leaf.spaceAfter ?? 0);
                const run = (j: number) => leaves[j].naturalTop - from + (beside ? floatLead(leaves[j].el, scale) : 0);
                // The notes anchored in a block's first `down` px, or in all of it.
                const notesIn = (l: Leaf, down = Infinity) => (l.refs ?? []).reduce((n, a) => n + (a.dy < down ? noteHeights.get(a.id) ?? 0 : 0), 0);
                // The room block `j` needs, and that its notes take with it: a line stands on the page of its note.
                const needs = (j: number): [body: number, notes: number] => {
                  const next = leaves[j];
                  const wantLines = next.el.getAttribute('data-widow-control') === 'false' ? 1 : MIN_KEPT_LINES;
                  if (next.indexHead !== undefined) return [run(j) + next.indexHead, 0];
                  // A section in columns starts where its head fits, however tall the flow drew it for
                  // another page: held to that box, a heading left it and both stayed apart.
                  if (next.columnsFragment) {
                    const head = Math.min(next.naturalHeight, next.columnsFragment.firstBlockNeededPx + COLUMNS_FIT_MARGIN_PX);
                    const first = (next.refs ?? []).filter((a) => next.el.firstElementChild?.querySelector(`.note-ref[data-note-ref="${CSS.escape(a.id)}"]`));
                    return [run(j) + head, notesIn({ ...next, refs: first }, head)];
                  }
                  // A block that cannot split needs the box the fit test holds against the page
                  // end, not its glyphs' extent, or it is pushed from under a block kept with it.
                  if (next.kind === 'atomic') return [run(j) + Math.min(next.naturalHeight, textHeight(sectionIndex)), notesIn(next)];
                  const pad = parseFloat(getComputedStyle(next.el).paddingTop) || 0;
                  const first = firstLinesHeight(next.el, scale, wantLines, next.naturalHeight - (next.hang ?? 0) - pad, textHeight(sectionIndex));
                  // The last kept line's leading may hang past the page end, as in findLineSplit.
                  return [(first.box ? run(j) : Math.max(0, run(j)) - (next.hang ?? 0)) + first.h + pad, notesIn(next, first.box ? Infinity : first.h + pad - 1)];
                };
                const own = bottom - top + (leaf.spaceAfter ?? 0), ownNotes = notesIn(leaf);
                const fresh = roomOf(page + 1) + LINE_FIT_SLACK_PX;
                const fitsFresh = (body: number, notes: number) => own + body + (notes + ownNotes && notes + ownNotes + sepSpace) <= fresh;
                const noted = (notes: number) => notes && notes + (claimed.get(page) || ownNotes ? 0 : sepSpace);
                // Only lines may pass the page end by a hair, as in the fit test: a row that does moves on.
                const lacks = (body: number, notes: number, next: Leaf) => bottom + (leaf.spaceAfter ?? 0) + body + noted(notes)
                  > end + (next.kind === 'splittable' ? LINE_FIT_SLACK_PX : 0);
                let last = i + 1;
                if (!leaves[i - 1]?.keepNext) {
                  while (last + 1 < leaves.length && leaves[last].keepNext && !leaves[last + 1].forceBreakBefore) last++;
                }
                let [body, notes] = needs(last);
                let next = leaves[last];
                const between = leaves.slice(i + 1, last).reduce((n, l) => n + notesIn(l), 0);
                // A row that breaks here stands where the first lines of its cells do.
                if (next.cells && lacks(body, notes + between, next)) {
                  const flow = next.cells(), least = leastOfRow(next, flow), rowNotes = notesIn(next, least);
                  const room = end - bottom - (leaf.spaceAfter ?? 0) - run(last) - noted(rowNotes + between);
                  if (crosses(next, flow, room)) [body, notes] = [run(last) + least, rowNotes];
                }
                notes += between;
                if (last > i + 1 && !fitsFresh(body, notes)) {
                  next = leaves[i + 1];
                  [body, notes] = needs(i + 1);
                }
                // Notes that no page has room for beside this block hold nothing together.
                if (notes && !fitsFresh(body, notes)) notes = 0;
                return lacks(body, notes, next);
              };
              if (breaks.length === 0 && effectiveTop > contentStart + 0.5 && strands(effectiveTop, effectiveBottom, contentEnd)) {
                const target = pageContentStart(page + 1, topAt(page + 1), grid);
                const { docPos, row } = leafSpacer(leaf);
                breaks.push({
                  height: target + headerExtra(page + 1) - effectiveTop,
                  docPos,
                  row,
                  bandOpenY: target,
                  reason: 'keep-with-next',
                  naturalY: 0,
                });
              }

              // The spacer the last pass set clears the floats above it, so the block is measured
              // below a float it would stand beside: where it fits there, the break goes.
              if (breaks.length && breaks[0].bandOpenY !== null && !leaf.forceBreakBefore && !['line-split', 'pre-leaf-push-to-content-start', 'band-takes-block-along'].includes(breaks[0].reason)) {
                const up = leaf.inPlace?.((naturalTop, height, up) => {
                  const top = naturalTop + cumulativeShift, end = endOn(grid.pageAt(top), -Infinity, top - effectiveTop);
                  const room = textHeight(sectionIndex), hang = leaf.hang ?? 0;
                  if (top >= end) return 0;
                  if (top + height - hang > end + (leaf.kind === 'splittable' ? LINE_FIT_SLACK_PX : 0)) {
                    const minLines = height <= room && leaf.el.getAttribute('data-widow-control') !== 'false' ? MIN_KEPT_LINES : 1;
                    return leaf.kind === 'splittable' && findLineSplit(leaf.el, end - top, scale, minLines, room, height > room, hang) ? up : 0;
                  }
                  return strands(top, top + height, end, true) ? 0 : up;
                });
                if (up) {
                  breaks.length = 0;
                  droppedShift += up;
                }
              }

              // A page break the flow had to make — its own spacer, or one that left it at
              // the top — swallows the block's space above; a break the document asks for
              // keeps it (probed: a page top is 20.01mm, a manual break with 6/20mm above
              // puts the block at 26.00/40.01, an automatic one at 20.01 for either) —
              // unless the document turns spacing at a page start off altogether, where
              // even a manual break loses it. A line split doesn't: there the page starts
              // mid-block. `effectiveTop` still excludes this leaf's own push.
              if (
                i > 0 && !leaf.inTableCell && !keeps && (leaf.spaceAbove ?? 0) > 0.5
                && (breaks.some((b) => b.reason !== 'line-split')
                  || (breaks.length === 0 && Math.abs(effectiveTop - contentStart) < 0.5))
              ) {
                const from = docPosBeforeElement(blockEl);
                const node = from !== null ? editorView.state.doc.nodeAt(from) : null;
                if (from !== null && node) {
                  pageTopBlocks.push({ from, to: from + node.nodeSize });
                  // The block is that much shorter from here on; the leaves below it were
                  // measured with the space still in place.
                  if (!marginModel || leaf.lifted) droppedShift += leaf.spaceAbove ?? 0;
                  else {
                    // A margin is outside the box: dropping it lifts the box, so the push
                    // that brought the box top to the page start reaches that much further.
                    const rise = Math.max(0, (leaf.spaceAbove ?? 0) - (leaves[i - 1]?.spaceAfter ?? 0));
                    const push = breaks.find((b) => b.reason !== 'line-split');
                    if (push) push.height += rise;
                    else if (rise > 0.5) {
                      const { docPos, row } = leafSpacer(leaf);
                      breaks.push({ height: rise, docPos, row, bandOpenY: null, reason: 'page-top-margin', naturalY: 0 });
                    }
                    droppedShift += rise;
                  }
                }
              }

              leavesDebug.push({
                index: i,
                tag: leaf.el.tagName,
                kind: leaf.kind,
                inTableCell: !!leaf.inTableCell,
                tableRow: leaf.tableRow
                  ? { columns: leaf.tableRow.columns, isFirstRow: leaf.tableRow.isFirstRow }
                  : null,
                naturalTop: leaf.naturalTop,
                naturalHeight: leaf.naturalHeight,
                // Read when the snapshot is, not by every pass for every leaf.
                get textPreview() { return (leaf.el.textContent ?? '').slice(0, 120); },
                get intraSpacerHeights() {
                  return Array.from(leaf.el.querySelectorAll<HTMLElement>('[data-page-break-spacer]')).map((sp) => sp.offsetHeight);
                },
                effectiveTop,
                effectiveBottom,
                pageOfTop: page,
                pageOfBottom: grid.pageAt(effectiveBottom),
                contentStart,
                contentEnd,
                overflowsPageEnd: effectiveBottom > contentEnd,
              });

              // Round each spacer to integer px (the browser renders spacers at integer
              // height, so an unrounded model shakes 1px per keystroke at non-100% zoom).
              let placedAny = false;
              const shiftAtLeafTop = cumulativeShift;
              const applied: { at: number; height: number; docPos: number; split: boolean }[] = [];
              for (const br of breaks) {
                if (br.docPos === null) continue;
                if (br.row?.header && leaf.tableRow && br.bandOpenY !== null
                  && !headerOn(leaf.tableRow.wrapperEl, grid.pageAt(br.bandOpenY), () => (leaf.naturalHeight ? leaf.naturalHeight + notesOf(leaf) : cellNeed(i + 1, 0, 0)))) {
                  br.row.header = null;
                }
                if (NEXT_PAGE.has(br.reason)) pageStarts.push(br.docPos);
                if ((NEXT_PAGE.has(br.reason) || br.reason === 'forced-page-break') && br.bandOpenY !== null) {
                  allStarts.push({ pos: br.docPos, page: grid.pageAt(br.bandOpenY) });
                }
                // A repeated header row sits in the gap, so the rows below start that
                // much lower — the same number has to reach the shift below. A cell's alignment
                // lead keeps its fraction: it moves only its own cell, never the flow below.
                const h = br.reason === 'cell-align' ? br.height : Math.round(br.height) + (br.row?.header?.height ?? 0);
                if (h === 0) continue;
                // In-cell or between-rows breaks sit inside the continuous table box,
                // whose borders bleed through the gap, so they need a close/open band.
                const inBand = !!leaf.inTableCell || br.row !== null;
                if (inBand && br.bandOpenY !== null) {
                  const key = Math.round(br.bandOpenY);
                  const lines = tableDrawsBorders(leaf.el);
                  // The table's own box, not the document's text area: a section's
                  // margins, or a page centred beside a wider section, move it.
                  const table = (leaf.el.closest('table') ?? leaf.el) as HTMLElement;
                  const left = leftInEditor(editorView, table);
                  const right = left + table.offsetWidth;
                  const existing = tableBands.get(key);
                  // A row break inside a cell spanning rows leaves that cell's box across the gap;
                  // its spacer covers it there, for the breaks of the cell's own text as well.
                  const rowBreak = br.row !== null || existing?.covered === table;
                  if (existing) {
                    existing.left = Math.min(existing.left, left);
                    existing.right = Math.max(existing.right, right);
                  }
                  const band = existing ?? { openY: br.bandOpenY, rowBreak, lines, left, right };
                  if (br.row?.reach) band.covered = table;
                  if (!existing) tableBands.set(key, band);
                  else {
                    if (lines) existing.lines = true;
                    // An in-cell break sharing the boundary needs the full mask, so a
                    // band stays rowBreak only if every break at this key is one.
                    if (!rowBreak) existing.rowBreak = false;
                  }
                }
                // The first spacer at a page boundary draws the header copy across the table.
                let header: { html: string; left: number; width: number } | undefined;
                if (repeated && leaf.repeatWrapper && br.bandOpenY !== null && NEXT_PAGE.has(br.reason) && headerExtra(grid.pageAt(br.bandOpenY))) {
                  const drawn = headersDrawn.get(leaf.repeatWrapper) ?? new Set<number>();
                  headersDrawn.set(leaf.repeatWrapper, drawn);
                  const key = Math.round(br.bandOpenY);
                  if (!drawn.has(key)) {
                    drawn.add(key);
                    const table = leaf.repeatWrapper.querySelector('table') ?? leaf.repeatWrapper;
                    const host = spacerHost(leaf, br.reason === 'line-split', !!br.row);
                    const [t, hb] = [table.getBoundingClientRect(), host.getBoundingClientRect()];
                    const inset = host.clientLeft + (br.row ? 0 : parseFloat(getComputedStyle(host).paddingLeft) || 0);
                    header = { html: repeated.html, left: Math.round((t.left - hb.left) / scale - inset), width: Math.round(t.width / scale) };
                  }
                }
                let rule: SpacerRule | undefined;
                const split = br.reason === 'line-split';
                if (leaf.noteBand && br.bandOpenY !== null && (split || !leaf.noteBand.first)) {
                  // Across the text, past the note's own indents.
                  const area = leaf.el.parentElement!, host = spacerHost(leaf, split, false), cs = getComputedStyle(host);
                  const [a, b] = [area.getBoundingClientRect(), host.getBoundingClientRect()];
                  const drawn = host.matches('.pb-shift') ? parseFloat(cs.left) || 0 : 0;
                  rule = { goesOn: split || leaf.noteBand.goesOn, left: Math.round((a.left - b.left) / scale + drawn - host.clientLeft - (host === area ? 0 : parseFloat(cs.paddingLeft) || 0)), width: area.offsetWidth };
                }
                placements.push({ docPos: br.docPos, height: h, row: br.row, hyphen: br.hyphen, under: br.under, lead: br.reason === 'cell-align', header, rule });
                placementsDebug.push({
                  leafIndex: i,
                  docPos: br.docPos,
                  height: h,
                  reason: br.reason,
                  spacerKind: br.row ? 'table-row' : 'block',
                  columns: br.row ? br.row.columns.reduce((a, b) => a + b, 0) : null,
                });
                cumulativeShift += h;
                applied.push({ at: br.naturalY, height: h, docPos: br.docPos, split: br.reason === 'line-split' });
                placedAny = true;
              }
              // Where each anchor in this leaf ended up: the shift at the leaf's top plus
              // every break that falls above the anchor, so a leaf split across a page
              // boundary sends the notes below the split to the next page.
              for (const anchor of leaf.refs ?? []) {
                let shift = shiftAtLeafTop;
                // A raised number in the first line can reach above its block's top.
                const dy = Math.max(0, anchor.dy);
                for (const br of applied) if (br.at <= dy + 0.5) shift += br.height;
                const landed = grid.pageAt(leaf.naturalTop + dy + shift);
                anchorPages.set(anchor.id, landed);
                if (leaf.ofRow && rowCell) rowNotes.push({ id: anchor.id, rows: [leaf.ofRow], cell: rowCell, page: landed });
                else if (span) rowNotes.push({ id: anchor.id, rows: span.rows, cell: Infinity, page: landed });
                const h = noteHeights.get(anchor.id);
                if (h === undefined || noteParts.has(anchor.id)) continue;
                if (longNotes.has(anchor.id) || carried.has(landed) || full.has(landed)) {
                  const foot = leaf.naturalTop + shift + footIn(anchor), taken = claimed.get(landed) ?? 0;
                  if (longNotes.has(anchor.id) || foot + taken + sepSpace + h > grid.contentBottomOf(landed) + 2) {
                    partOut(anchor.id, landed, foot);
                    continue;
                  }
                }
                claimed.set(landed, (claimed.get(landed) ?? 0) + h);
              }
              if (!placedAny && noPushReason !== null) {
                placementsDebug.push({
                  leafIndex: i,
                  docPos: null,
                  height: 0,
                  reason: noPushReason,
                  spacerKind: 'none',
                  columns: null,
                });
              }

              // Read after this leaf's own spacer, so the page is the one it really lands on.
              const landedPage = grid.pageAt(leaf.naturalTop + cumulativeShift - applied.reduce((sum, a) => sum + (a.split ? a.height : 0), 0));
              const lone = leaf.columnsFragment ? null : leaf.el.closest<HTMLElement>('[data-col-lone]');
              if (leaf.columnsFragment) fragmentTops.set(leaf.el, leaf.naturalTop + cumulativeShift);
              else if (lone && !fragmentTops.has(lone)) fragmentTops.set(lone, leaf.naturalTop + cumulativeShift);
              if (leaf.sectionStart) {
                sectionStartPages.push(landedPage);
                if (landedPage > sectionFirstPage) {
                  sectionFirstPage = sectionFirstPages[sectionIndex] = landedPage;
                  if (sharedStarts.at(-1) === sectionIndex) sharedStarts.pop();
                } else keepShared();
              }
              if (sided) placeSides(leaf, shiftAtLeafTop, applied);
              if (zoneHoles) {
                const splits = applied.filter((a) => a.split);
                let shift = cumulativeShift - splits.reduce((sum, a) => sum + a.height, 0);
                const blocked = !!leaf.inTableCell || (!!leaf.tableRow && !leaf.tableRow.isFirstRow) || !!leaf.ofRow;
                const space = droppedShift > 0 || leaf.lifted ? 0 : leaf.spaceAbove ?? 0;
                [0, ...splits.map((a) => a.at)].forEach((from, k) => {
                  if (k) shift += splits[k - 1].height;
                  holeParts.push({
                    leaf, blocked, docPos: k ? splits[k - 1].docPos : null, top: leaf.naturalTop + from + shift, space: k ? 0 : space,
                    bottom: leaf.naturalTop + (splits[k]?.at ?? leaf.naturalHeight) + shift, after: splits[k] ? 0 : leaf.spaceAfter ?? 0,
                  });
                });
              }
              cumulativeShift -= droppedShift;
              const rowEl = leaf.tableRow ? leaf.el : leaf.ofRow;
              if (rowEl) {
                const shift = cumulativeShift - applied.reduce((sum, a) => sum + (a.split ? a.height : 0), 0);
                const was = rowsAt.get(rowEl);
                const [top, bottom] = [leaf.naturalTop + shift, leaf.naturalTop + cumulativeShift + leaf.naturalHeight];
                rowsAt.set(rowEl, was ? { shift: was.shift, top: Math.min(was.top, top), bottom: Math.max(was.bottom, bottom) } : { shift, top, bottom });
              }
              if (vAligned) {
                let block: HTMLElement = leaf.el;
                while (block.parentElement && block.parentElement !== dom) block = block.parentElement;
                let top = leaf.naturalTop + shiftAtLeafTop;
                for (const a of applied) if (!a.split) top += a.height;
                const bottom = leaf.naturalTop + cumulativeShift + leaf.naturalHeight;
                const seen = vBlocks.get(block);
                if (seen) seen.bottom = Math.max(seen.bottom, bottom);
                else vBlocks.set(block, { top, bottom, section: sectionIndex });
              }
              // Track the lowest rendered content bottom (cumulativeShift now includes
              // this leaf's own spacer, so a pushed/split leaf counts at its real spot).
              maxEffectiveBottom = Math.max(
                maxEffectiveBottom,
                leaf.naturalTop + cumulativeShift + leaf.naturalHeight,
              );
              // Leave a cell flow: the row's added shift is its tallest cell's; the main
              // flow continues below the row from there.
              if (leaf.rowEnd) {
                endCell(leaf);
                cumulativeShift = rowBaseline + (leaf.ofRow?.dataset.grown === undefined ? Math.max(0, rowDrawnFoot - rowFoot) : 0);
                if (leaf.rowBox) {
                  const { from, to, top, natural, min, table } = leaf.rowBox, start = top + rowBaseline;
                  let y = start, px = 0;
                  for (let left = min; ;) {
                    const pg = grid.pageAt(y), notes = claimed.get(pg) ?? 0;
                    const foot = Math.max(y, grid.contentBottomOf(pg) - (notes && notes + sepSpace));
                    if (left <= foot - y + 0.5) break;
                    left -= foot - y;
                    y = pageContentStart(pg + 1, topAt(pg + 1), grid);
                    px += y - foot;
                    const key = Math.round(y), edge = leftInEditor(editorView, table);
                    if (!tableBands.has(key)) tableBands.set(key, { openY: y, rowBreak: false, lines: tableDrawsBorders(table), left: edge, right: edge + table.offsetWidth });
                    const wrapper = leaf.repeatWrapper, head = wrapper && headerOn(wrapper, pg + 1, () => 0);
                    if (!wrapper || !head) continue;
                    y += head;
                    px += head;
                    const drawn = headersDrawn.get(wrapper) ?? new Set<number>(), cells = Array.from(leaf.ofRow?.children ?? []) as HTMLElement[];
                    headersDrawn.set(wrapper, drawn);
                    const cell = cells.find((c) => !c.matches(TURNED_CELL)) ?? cells[0], at = cell && docPosBeforeElement(cell);
                    if (drawn.has(key) || at == null) continue;
                    drawn.add(key);
                    const [t, c] = [table.getBoundingClientRect(), cell.getBoundingClientRect()];
                    const header = { html: headerOf(wrapper)!.html, left: Math.round((t.left - c.left) / scale - cell.clientLeft), width: Math.round(t.width / scale) };
                    restHeads.push({ docPos: at + editorView.state.doc.nodeAt(at)!.nodeSize - 1, top: Math.round(y - start - cell.clientTop), header });
                  }
                  px = Math.round(px);
                  if (px) rowGaps.push({ from, to, px });
                  cumulativeShift = Math.max(cumulativeShift, rowBaseline + min + px - natural);
                  const at = rowsAt.get(leaf.ofRow!);
                  if (at) Object.assign(at, { bottom: Math.max(at.bottom, start + min + px), whole: true });
                  maxEffectiveBottom = Math.max(maxEffectiveBottom, start + min + px);
                }
                alignLead = 0;
              }
              if (leaf.spanEnd && span) {
                cumulativeShift = span.resume;
                span = null;
                alignLead = 0;
              }
            }
            const turnedParts = turnedCells.flatMap(({ cell, rows, wrapperEl, top: naturalTop, room, repeats }) => {
              const from = docPosBeforeElement(cell), node = from !== null ? editorView.state.doc.nodeAt(from) : null;
              if (from === null || !node) return [];
              const chrome = cellChrome(cell);
              // An uncut row's text is never longer than a page, whatever its own row's height.
              let part: CellPart & { above?: number; rest?: number } = { lead: 0, height: room - chrome - 1 };
              const placed = rows.flatMap((r) => {
                const at = rowsAt.get(r);
                return at ? [{ ...at, bottom: heightSet(r) && !at.whole ? Math.max(at.bottom, at.top + r.offsetHeight) : at.bottom }] : [];
              });
              if (placed.length) {
                const top = naturalTop + placed[0].shift, bottom = Math.max(...placed.map((r) => r.bottom));
                const [first, last] = [grid.pageAt(top), grid.pageAt(bottom - 0.5)];
                const parts: Required<typeof part>[] = [];
                for (let q = first, sum = 0; q <= last && last > first; q++) {
                  const start = q === first ? top : grid.contentTopOf(q) + (repeats && headerOf(wrapperEl) ? headerOn(wrapperEl, q, () => 0) : 0);
                  const notes = claimed.get(q) ?? 0, foot = grid.contentBottomOf(q) - (notes && notes + sepSpace);
                  const end = Math.min(foot, Math.max(start, ...placed.filter((r) => r.top < foot).map((r) => r.bottom)));
                  parts.push({ lead: start - top, height: end - start - chrome, above: sum, rest: bottom - end });
                  sum += end - start;
                }
                if (parts.length) part = turnedPart(cell, parts, dom.parentElement!);
              }
              const round = (v: number) => Math.max(0, Math.floor(v * 10) / 10);
              return [{ from, to: from + node.nodeSize, height: round(part.height), lead: round(part.lead), above: part.above, rest: round(part.rest ?? 0) }];
            });
            // A separator stands at its own page's sides, what `pb-shift` moves its host by aside.
            for (const { rule, docPos } of placements) if (rule) {
              const at = editorView.state.doc.resolve(docPos).parent.type.name === 'note';
              for (const m of sideShifts) if (m.from <= docPos && docPos < m.to && (m.inline || !at)) rule.left += m.dx;
            }
            // A page of a section aligned other than at the top moves its blocks down into the
            // room left below them, out of the flow (`pb-valign`, a translate the pass's own
            // measurement switches off). Only a page whose blocks all start and end on it.
            const vShifts: { from: number; to: number; dy: number }[] = [];
            if (vAligned) {
              const byPage = new Map<number, { el: HTMLElement; top: number; bottom: number; section: number }[]>();
              const mixed = new Set<number>();
              for (const [el, b] of vBlocks) {
                const pg = grid.pageAt(b.top), last = grid.pageAt(b.bottom - 0.5);
                if (pg !== last) { for (let q = pg; q <= last; q++) mixed.add(q); continue; }
                const list = byPage.get(pg) ?? [];
                list.push({ el, ...b });
                byPage.set(pg, list);
              }
              for (const [pg, list] of byPage) {
                const mode = vAlignAt(list[0].section);
                if (mixed.has(pg) || mode === 't' || list.some((b) => vAlignAt(b.section) !== mode)) continue;
                const notes = claimed.get(pg) ? (claimed.get(pg) ?? 0) + sepSpace : 0;
                const room = grid.contentBottomOf(pg) - notes - Math.max(...list.map((b) => b.bottom));
                if (room < 0.5 || (mode === 'j' && list.length < 2)) continue;
                list.forEach((b, k) => {
                  const dy = Math.round((mode === 'c' ? room / 2 : mode === 'b' ? room : room * k / (list.length - 1)) * 100) / 100;
                  const from = dy ? docPosBeforeElement(b.el) : null;
                  const node = from !== null ? editorView.state.doc.nodeAt(from) : null;
                  if (from !== null && node) vShifts.push({ from, to: from + node.nodeSize, dy });
                });
              }
            }
            // The rest of a note below the text's end has pages of its own.
            for (const { parts } of noteParts.values()) {
              for (const { page } of parts) maxEffectiveBottom = Math.max(maxEffectiveBottom, grid.contentBottomOf(page) - 1);
            }
            for (const note of rowNotes) {
              const parted = noteParts.get(note.id);
              if (parted) note.parts = new Map(parted.parts.map((p) => [p.page, partHeight(parted.lines, p)]));
            }
            return {
              anchorPages, noteParts, maxEffectiveBottom, sectionStartPages, sharedStarts, blankPages, placements, collapsedTrailing, pageStarts, allStarts, fragmentTops,
              pageTopBlocks, topCells, turnedParts, rowGaps, restHeads, sectionInsets, sectionTops, sideShifts, vShifts, tableBands, leavesDebug, placementsDebug, grid, noteInset, rowNotes, holeParts, belowHoles, plainReach, sectionFirstPages,
            };
          }

          // The room each page's own notes take out of its content area.
          function reservationFor({ anchorPages, noteParts, grid }: ReturnType<typeof placeLeaves>): Map<number, number> {
            const placedRoom = (page: number) => grid.contentBottomOf(page) - grid.contentTopOf(page);
            const out = new Map<number, number>();
            for (const note of footnotes) {
              const parted = noteParts.get(note.id);
              for (const part of parted?.lines.boxes.get(note)?.first === 0 ? parted.parts : []) {
                out.set(part.page, (out.get(part.page) ?? 0) + partHeight(parted!.lines, part) - (out.has(part.page) || part.from ? 0 : note.lead - note.before));
              }
              const page = anchorPages.get(note.id);
              if (!page || parted) continue;
              out.set(page, (out.get(page) ?? 0) + note.height - (out.has(page) ? 0 : note.lead - note.before));
            }
            // Notes that each fit a page but together outgrow theirs keep a line of body
            // text there and overflow; one too long for any page goes on (noteParts.ts).
            for (const [page, sum] of out) out.set(page, Math.min(sum + sepSpace, placedRoom(page) - 1));
            return out;
          }

          placedLines = new Map();
          let placed = placeLeaves(noteHeights, sepSpace);
          // A note anchored in a row's later cell takes room from the cells before it as well: placed
          // again until the notes stay, each keeping the pages it was seen on from the third run.
          let beside: RowNote[] = [];
          const noteKey = (notes: RowNote[]) => notes.map((n) => `${n.id}@${n.page}${n.parts ? `:${[...n.parts]}` : ''}`).sort().join();
          for (let run = 1; run < 6 && noteKey(placed.rowNotes) !== noteKey(beside); run++) {
            const seen = run < 3 ? [] : beside.filter((b) => !placed.rowNotes.some((n) => n.id === b.id && n.page === b.page));
            if (run >= 3 && beside.length === seen.length + placed.rowNotes.length) break;
            beside = [...placed.rowNotes, ...seen];
            placed = placeLeaves(noteHeights, sepSpace, beside);
          }
          // Each long note's sides: its own section's all the way, or those of the narrowest page it goes on on.
          const noteSides = new Map<string, { own: number[]; cut: number[] }>();
          for (const [id, { parts }] of placed.noteParts) {
            const own = placed.noteInset(parts[0]?.page ?? 1);
            let cut = own;
            for (const { page } of parts) {
              const at = placed.noteInset(page);
              if (at[0] + at[1] > cut[0] + cut[1] + 1) cut = [Math.max(cut[0], at[0]), Math.max(cut[1], at[1])];
            }
            noteSides.set(id, { own, cut });
          }
          // Where they stand so narrowed already, their lines are read as they are and the pages laid out by them.
          const narrow = new Set([...noteSides].filter(([, { own, cut }]) => cut !== own).map(([id]) => id));
          const narrowed = narrow.size ? measureFootnotes(dom).footnotes.filter((n) => narrow.has(n.id)) : [];
          if (narrowed.length && narrowed.every(({ id, el }) => {
            const { own, cut } = noteSides.get(id)!;
            return cut.every((v, i) => (parseFloat(el.style.getPropertyValue(i ? '--note-cut-right' : '--note-cut-left')) || 0) === v - own[i]);
          })) {
            for (const n of footnotes) n.height = narrowed.find((m) => m.el === n.el)?.height ?? n.height;
            for (const id of narrow) cutLines.set(id, linesOfNote(footnotes.filter((n) => n.id === id), scale));
            placed = placeLeaves(noteHeights, sepSpace, beside);
          }
          placedLines = null;
          const reserved = reservationFor(placed);
          noteAnchorPages.set(editorView, placed.anchorPages);
          noteRests.set(editorView, {
            heights: noteHeights, long: new Set(longNotes.keys()), share: noteShare,
            parts: new Map([...placed.noteParts].map(([id, { lines, parts, landed }]) => [id, { landed, pages: new Map(parts.map((p) => [p.page, partHeight(lines, p)])) }])),
          });
          const {
            maxEffectiveBottom, sectionStartPages, sharedStarts, blankPages, placements, collapsedTrailing, pageStarts, allStarts, fragmentTops,
            pageTopBlocks, topCells, turnedParts, rowGaps, restHeads, sectionInsets, sectionTops, sideShifts, vShifts, tableBands, leavesDebug, placementsDebug,
          } = placed;

          // Stack each page's notes up from its content end, in anchor order. The top
          // of the block is where the separator is drawn (editor.css).
          const notePlacements: { from: number; to: number; top: number; left: number; right: number; opensPage: boolean; goesOn?: boolean; clip?: string; cut?: [number, number] }[] = [];
          const noteGaps: { docPos: number; height: number; sides: string }[] = [];
          // Where line `line` of a note's paragraph begins in the document.
          const linesIn = new Map<HTMLElement, LineRect[]>();
          const noteLinePos = (el: HTMLElement, from: number, size: number, line: number) => {
            if (!linesIn.has(el)) linesIn.set(el, readLineRects(el));
            const at = linesIn.get(el)![line], doc = editorView.state.doc;
            let lo = from + 1, hi = from + size - 1;
            while (at && lo < hi) {
              const mid = (lo + hi) >> 1;
              if (topAtPos(editorView, mid) >= at.top - 0.5) hi = mid; else lo = mid + 1;
            }
            return at ? trueLineStart(editorView, Math.min(lo, doc.content.size), (at.top + at.bottom) / 2) : lo;
          };
          const nextTop = new Map<number, number>();
          const notePages = new Set<number>();
          for (const note of footnotes) {
            const page = placed.anchorPages.get(note.id);
            if (!page) continue;
            const baseOf = (pg: number) => placed.grid.contentBottomOf(pg) - (reserved.get(pg) ?? 0) + sepSpace;
            const parted = placed.noteParts.get(note.id), own = parted?.lines.boxes.get(note);
            if (parted && own) {
              const from = docPosBeforeElement(note.el), node = from === null ? null : editorView.state.doc.nodeAt(from);
              if (from === null || !node) continue;
              const stretches: NoteStretch[] = [], count = own.starts.length;
              const startOf = (line: number) => own.starts[line] ?? note.height - note.lead;
              const cs = getComputedStyle(note.el), sides = `0 -${cs.paddingRight} 0 -${cs.paddingLeft}`;
              let first: { page: number; opens: boolean } | null = null;
              for (const part of parted.parts) {
                const a = Math.max(0, part.from - own.first), b = Math.min(count, part.to - own.first);
                if (a >= b) continue;
                const above = nextTop.get(part.page), opens = !notePages.has(part.page);
                const y = Math.round(a ? above ?? baseOf(part.page) : (above === undefined ? baseOf(part.page) + note.before : above + note.lead));
                const last = stretches.at(-1), stretch = { from: startOf(a), to: startOf(b), y };
                if (last) noteGaps.push({ docPos: noteLinePos(note.el, from, node.nodeSize, a), height: Math.round(y - last.y - (last.to - last.from)), sides });
                stretches.push(stretch);
                nextTop.set(part.page, y + stretch.to - stretch.from);
                notePages.add(part.page);
                first ??= { page: part.page, opens };
              }
              if (!first) continue;
              // The gaps move a stretch down its box.
              const drawn = stretches.map((s) => ({ ...s, from: s.y - stretches[0].y, to: s.y - stretches[0].y + s.to - s.from }));
              // Facing pages of one width keep each paragraph at its own page's sides.
              const { own: sidesOf, cut } = noteSides.get(note.id)!, at = placed.noteInset(first.page);
              const [left, right] = cut === sidesOf && at[0] + at[1] === sidesOf[0] + sidesOf[1] ? at : sidesOf;
              notePlacements.push({ from, to: from + node.nodeSize, top: stretches[0].y - note.before, left, right, opensPage: first.opens,
                goesOn: own.first > 0, clip: drawn.length > 1 ? clipOf(drawn, sepSpace) : undefined, cut: cut === sidesOf ? undefined : [cut[0] - left, cut[1] - right] });
              continue;
            }
            const base = baseOf(page);
            const above = nextTop.get(page);
            // `top` places the margin edge, so the space above counts from the note's own.
            const top = above === undefined ? base : above + note.lead - note.before;
            nextTop.set(page, top + note.height - note.lead + note.before);
            // Resolved here, not at the decoration below: the key must watch the position
            // too, or an edit above the section leaves the decorations on a stale one.
            const from = docPosBeforeElement(note.el);
            const node = from === null ? null : editorView.state.doc.nodeAt(from);
            if (from === null || !node) continue;
            const [left, right] = placed.noteInset(page);
            notePlacements.push({ from, to: from + node.nodeSize, top, left, right, opensPage: !notePages.has(page) });
            notePages.add(page);
          }

          // Each hole as floats at the text part it begins beside, cut where the page's text ends.
          const holeFloats: HoleFloat[] = [];
          const setHoles = () => {
            const pages = new Map<number, HolePart[]>(), { grid } = placed;
            for (const b of placed.belowHoles) holeFloats.push({ print: true, ...b, side: 'none', width: 0, gap: 0 });
            for (const p of placed.holeParts) {
              const pg = grid.pageAt(p.top + 0.5);
              const list = pages.get(pg);
              if (list) list.push(p); else pages.set(pg, [p]);
            }
            const lastPage = Math.max(...pages.keys());
            const origin = contentEdges(dom);
            for (const [pg, parts] of pages) {
              // What a page's first part begins below, by its reach.
              const plain = placed.plainReach.get(pg), lead = plain ? grid.contentTopOf(pg) - grid.topOf(pg) - plain[0] : 0;
              if (lead > 1 && !parts[0].blocked) {
                const docPos = parts[0].docPos ?? leafSpacer(parts[0].leaf).docPos;
                if (docPos !== null) holeFloats.push({ print: true, docPos, side: 'none', width: 0, gap: 0, height: lead });
              }
              const foot = pg < lastPage ? Math.max(...parts.map((p) => p.bottom + p.after)) : Infinity;
              for (const h of holesOn(pg, grid, placed.sectionFirstPages, placed.sharedStarts)) {
                let bottom = Math.min(h.bottom, foot);
                // A line's space above stands clear of the hole with it, as Word sets it.
                for (const q of parts) {
                  if (q.blocked || !q.space) continue;
                  const [from, text] = marginModel ? [q.top - q.space, q.top] : [q.top, q.top + q.space];
                  if (bottom > from + 0.5 && bottom <= text) bottom = text + 1;
                }
                for (let start = h.top, next = 0; ;) {
                  const at = parts.findIndex((p, i) => i >= next && !p.blocked && !p.leaf.tableRow && p.bottom > start + 0.5
                    && !(p.leaf.columnsFragment && p.top < start - 1));
                  const p = parts[at];
                  if (!p || p.top >= bottom - 0.5) break;
                  const top = Math.max(start, p.top);
                  if (bottom - top < 1) break;
                  const split = p.docPos !== null;
                  const docPos = p.docPos ?? leafSpacer(p.leaf).docPos;
                  if (docPos === null) break;
                  const host = split ? p.leaf.el : spacerHost(p.leaf, false, false);
                  const [left, right] = contentEdges(host);
                  // What `pb-shift` moves to its page's own margins is laid out before that.
                  const drawn = host.closest<HTMLElement>('.pb-shift'), was = drawn ? parseFloat(getComputedStyle(drawn).left) || 0 : 0;
                  const flow = h.side === 'none' ? 0 : h.side === 'right' ? h.at - (left - was - origin[0]) : right - was - origin[0] - h.at;
                  const dx = placed.sideShifts.reduce((sum, s) => (s.from <= docPos && docPos < s.to ? sum + s.dx : sum), 0);
                  // The hole ends within the last line of moved text and goes on beside the next, not moved with it.
                  const moved = dx && h.side !== 'none' && p.bottom < bottom - 1;
                  // A table has its place already, so a hole ends above it and goes on below it.
                  const table = moved ? -1 : parts.findIndex((q, i) => i > at && !!q.leaf.tableRow);
                  const end = moved ? p.bottom - 4 : table > 0 ? Math.min(bottom, parts[table - 1].bottom - 1) : bottom;
                  if (table > 0) next = table;
                  if (end - top < 1) continue;
                  const width = h.side === 'none' ? 0 : h.side === 'right' ? flow - dx : flow + dx;
                  if (h.side !== 'none' && width < 1) break;
                  const margin = marginModel && !split ? Math.max(0, p.space - (parts[at - 1]?.after ?? 0)) : 0;
                  // The page's margins move the block here, on the print page its text area.
                  let block: HTMLElement | null = host;
                  while (block && block !== dom && block.parentElement !== dom) block = block.parentElement;
                  const own = !block || block === dom ? 0 : parseFloat(getComputedStyle(block).getPropertyValue(`--sec-inset-${h.side === 'left' ? 'right' : 'left'}`)) || 0;
                  holeFloats.push({ docPos, side: h.side, width, printWidth: flow - h.inset + own, gap: top - p.top + margin, height: end - top });
                  if (end === bottom) break;
                  start = Math.max(start, p.bottom);
                }
              }
            }
          };
          if (zoneHoles && !draft) setHoles();

          // Skip the decoration rebuild + dispatch when placements are identical to the
          // previous pass. Most keystrokes don't change pagination, and re-dispatching
          // recreates the spacer DOM nodes (no `key` on the widgets) for no gain.
          const marks = draft ? draftMarks(editorView.state.doc) : [];
          if (draft) draftFragmentTops.set(editorView, fragmentTops);
          else draftFragmentTops.delete(editorView);
          const placementsKey = (draft ? `draft:${pageStarts.join()}:${allStarts.map((s) => `${s.pos}@${s.page}`).join()}:${[...fragmentTops.values()].map(Math.round).join()}|${marks.map((m) => `${m.pos}${m.kind}`).join()}|` : '') +
            // Everything a placement draws, a repeated header's markup too: a letter or a mark
            // changed in place in a header row moves no position and no height.
            placements.map((p) => `${p.docPos}:${spacerKey(p)}:${p.row ? `${p.row.header?.height ?? ''}` : p.hyphen ? 'h' : 'b'}${p.header ? `H${p.header.left}:${p.header.width}:${p.header.html}` : ''}`).join('|') +
            (collapsedTrailing ? `|c${collapsedTrailing.from}` : '') +
            pageTopBlocks.map((b) => `|t${b.from}`).join('') +
            topCells.map((c) => `|a${c.from}`).join('') +
            rowGaps.map((g) => `|g${g.from}:${g.px}`).join('') +
            restHeads.map((h) => `|h${h.docPos}:${h.top}:${h.header.left}:${h.header.width}:${h.header.html}`).join('') +
            turnedParts.map((t) => `|r${t.from}:${t.height}:${t.lead}:${t.above}:${t.rest}`).join('') +
            Array.from(sectionInsets, ([f, s]) => `|i${f}:${s.left}:${s.right}:${s.mirror}`).join('') +
            sectionTops.map((t) => `|o${t.from}:${t.px}`).join('') +
            columnDirs.map((c) => `|d${c.from}:${c.dir}`).join('') +
            sideShifts.map((s) => `|s${s.from}-${s.to}:${s.dx}`).join('') +
            vShifts.map((v) => `|v${v.from}:${v.dy}`).join('') +
            holeFloats.map((f) => `|f${f.docPos}:${holeKey(f)}`).join('') +
            // The notes ride the same guard: a frozen layout would leave every footnote
            // at the position, and on the page, it used to belong to.
            notePlacements.map((n) => `|n${n.from}:${Math.round(n.top)}:${n.left}:${n.right}${n.cut ?? ''}${n.clip ?? ''}`).join('') +
            noteGaps.map((g) => `|G${g.docPos}:${g.height}:${g.sides}`).join('');
          // Layouts that imply each other in a cycle are placed in turn until the one the
          // document prefers stands — the larger page count, then the larger key — so the
          // pages never depend on which of them came first (a reload, another client).
          const pagesFound = Math.max(1, placed.grid.pageAt(maxEffectiveBottom));
          const placementsChanged = placementsKey !== lastPlacementsKey;
          const cycle = placementsChanged && seenLayouts.has(placementsKey);
          let preferred = true;
          if (cycle) {
            // Once the cycle's preferred layout stands, measuring another member keeps it.
            if (cycleKept !== null) { isUpdating = false; return; }
            let inCycle = false;
            for (const [key, pages] of seenLayouts) {
              inCycle ||= key === placementsKey;
              if (inCycle && (pages > pagesFound || (pages === pagesFound && key > placementsKey))) preferred = false;
            }
            if (preferred) cycleKept = placementsKey;
          } else if (placementsChanged) {
            seenLayouts.set(placementsKey, pagesFound);
            cycleKept = null;
          }
          const draftDecos = (): Decoration[] => marks.map((m) => spacerDeco(m.pos, () => {
            const el = document.createElement('div');
            el.dataset.pageBreakSpacer = 'true';
            el.className = 'pb-draft-mark';
            el.dataset.kind = m.kind;
            el.setAttribute('contenteditable', 'false');
            return el;
          }, `draft-mark|${m.kind}`));
          // Every spacer is built per view: a split pane renders the same decorations,
          // and one DOM node cannot sit in two documents at once — each would keep
          // taking it back from the other.
          const pageDecos = (): Decoration[] => {
            const doc = editorView.state.doc;
            const decoArray: Decoration[] = placements.map((p) => {
              // The open line and the repeated header belong to the row below, on its page's sides.
              const dx = p.row ? sideShifts.find((s) => !s.inline && s.from === p.docPos)?.dx ?? 0 : 0;
              return spacerDeco(p.docPos, () => {
                if (p.row) {
                  // A table breaks between rows: the spacer must be a <tr> so it's
                  // valid inside <tbody> and creates a borderless gap that pushes
                  // the following rows to the next page.
                  const trEl = document.createElement('tr');
                  trEl.dataset.pageBreakSpacer = 'true';
                  trEl.setAttribute('contenteditable', 'false');
                  const cells = p.row.columns.map((n) => {
                    const td = document.createElement('td');
                    td.dataset.pageBreakSpacerCell = 'true';
                    td.setAttribute('colspan', String(n));
                    td.style.height = `${p.height}px`;
                    return td;
                  });
                  const tdEl = cells[0];
                  // Collapsed borders paint a shared edge once, so without these lines the
                  // gap keeps it and one of the two fragments ends unclosed. Out of flow:
                  // a collapsed border on the spacer itself moves every row below by half.
                  tdEl.style.position = 'relative';
                  const [left, right] = [p.row.reach?.left ?? 0, p.row.reach?.right ?? 0];
                  // A cell spanning the break is one box across the gap, covered between the two lines.
                  if (p.row.reach) {
                    const cover = document.createElement('div');
                    const foot = p.row.header?.height ?? 0;
                    cover.style.cssText = `position:absolute;left:${Math.min(0, dx) - left - COVER_OUT_PX}px;right:${Math.min(0, -dx) - right - COVER_OUT_PX}px;top:0;bottom:${foot}px;pointer-events:none;background:var(--color-page-bg)`;
                    tdEl.appendChild(cover);
                  }
                  for (const [border, side] of [[p.row.close, 'top'], [p.row.open, 'bottom']] as const) {
                    if (!border) continue;
                    const line = document.createElement('div');
                    const x = side === 'bottom' ? dx : 0;
                    line.style.cssText = `position:absolute;left:${x - left}px;right:${-x - right}px;${side}:0;border-${side}:${border}`;
                    tdEl.appendChild(line);
                  }
                  // The repeated header row, drawn at the foot of the gap — which is the
                  // top of the continuation. Out of flow, like the closing lines above.
                  if (p.row.header) {
                    const hdr = document.createElement('div');
                    hdr.style.cssText = `position:absolute;left:${dx - left}px;right:${-dx - right}px;bottom:0;pointer-events:none`;
                    hdr.innerHTML = p.row.header.html;
                    for (const el of Array.from(hdr.querySelectorAll('[contenteditable]'))) el.removeAttribute('contenteditable');
                    tdEl.appendChild(hdr);
                  }
                  if (p.header) tdEl.appendChild(headerCopy(p.header));
                  trEl.append(...cells);
                  return trEl;
                }
                const spacerEl = document.createElement('div');
                spacerEl.dataset.pageBreakSpacer = 'true';
                if (p.lead) spacerEl.dataset.cellLead = 'true';
                // Below the frame it follows, or the frame would hide it.
                if (p.under) spacerEl.style.clear = 'both';
                // A negative one pulls the block above the padding — the only way up, since
                // a box's height can't be.
                spacerEl.style.height = `${Math.max(0, p.height)}px`;
                if (p.height < 0) spacerEl.style.marginTop = `${p.height}px`;
                spacerEl.style.pointerEvents = 'none';
                spacerEl.style.userSelect = 'none';
                spacerEl.setAttribute('contenteditable', 'false');
                if (p.header) {
                  // The copy reaches out of the cell to the table's left edge.
                  spacerEl.style.position = 'relative';
                  spacerEl.style.overflow = 'visible';
                  spacerEl.appendChild(headerCopy(p.header));
                }
                if (p.rule) {
                  spacerEl.style.position = 'relative';
                  spacerEl.style.overflow = 'visible';
                  const el = spacerEl.appendChild(noteRule(p.rule.goesOn));
                  el.style.cssText = `position:absolute;bottom:0;left:${p.rule.left}px;width:${p.rule.width}px`;
                }
                return spacerEl;
              }, `${spacerKey(p)}|${dx}${p.header ? `|${p.header.left}:${p.header.width}:${p.header.html}` : ''}`);
            });
            for (const f of holeFloats) decoArray.push(Decoration.widget(f.docPos, () => holeElement(f), { side: -0.5, key: holeKey(f) }));
            if (collapsedTrailing) {
              decoArray.push(blockDeco(collapsedTrailing.from, collapsedTrailing.to, {
                style: 'height:0;min-height:0;margin:0;overflow:hidden',
              }));
            }
            for (const [from, s] of sectionInsets) {
              decoArray.push(blockDeco(from, s.to, {
                style: `--sec-inset-left:${s.left}px;--sec-inset-right:${s.right}px${s.mirror ? `;--sec-mirror:${s.mirror}px` : ''}`,
              }));
            }
            for (const c of columnDirs) decoArray.push(blockDeco(c.from, c.to, { 'data-col-dir': c.dir }));
            for (const t of sectionTops) decoArray.push(blockDeco(t.from, t.to, { style: `padding-top:${t.px}px` }));
            for (const p of placements) if (p.hyphen) decoArray.push(Decoration.widget(p.docPos, () => {
              const el = document.createElement('span');
              el.className = 'pb-hyphen';
              return el;
            }, { side: -2, key: 'pb-hyphen' }));
            for (const s of sideShifts) {
              const attrs = { class: 'pb-shift', style: `--pb-shift:${s.dx}px` };
              decoArray.push(s.inline ? Decoration.inline(s.from, s.to, attrs, { inclusiveEnd: !!s.end, inline: `${attrs.style}${s.end ? '|end' : ''}` }) : blockDeco(s.from, s.to, attrs));
            }
            for (const c of topCells) decoArray.push(blockDeco(c.from, c.to, { class: 'pb-cell-top' }));
            for (const h of restHeads) decoArray.push(spacerDeco(h.docPos, () => {
              const el = document.createElement('div');
              el.dataset.pageBreakSpacer = el.dataset.restHead = 'true';
              el.setAttribute('contenteditable', 'false');
              el.style.cssText = `position:absolute;left:0;top:${h.top}px !important;height:0;margin:0 !important;overflow:visible;writing-mode:horizontal-tb;pointer-events:none;user-select:none`;
              el.appendChild(headerCopy(h.header));
              return el;
            }, `rest-head|${h.top}|${h.header.left}:${h.header.width}:${h.header.html}`));
            for (const g of rowGaps) decoArray.push(blockDeco(g.from, g.to, { style: `--row-gap: ${g.px}px` }));
            for (const t of turnedParts) {
              decoArray.push(blockDeco(t.from, t.to, t.above === undefined
                ? { style: `--row-part:${t.height}px` }
                : { 'data-row-part': String(Math.round(t.above)), style: `--row-part:${t.height}px;--row-lead:${t.lead}px;--row-rest:${t.rest}px` }));
            }
            for (const v of vShifts) decoArray.push(blockDeco(v.from, v.to, { class: 'pb-valign', style: `--pb-valign:${v.dy}px` }));
            for (const b of pageTopBlocks) {
              decoArray.push(blockDeco(b.from, b.to, { 'data-page-top': '', style: 'padding-top:var(--pad-top,0px);margin-top:0;--frame-lift:0px' }));
            }
            // A span a break falls inside spans its spacer row too; `data-rowspan` keeps the model's.
            for (const [pos, n] of spacersInSpans(doc, placements.filter((p) => p.row && p.docPos !== null).map((p) => p.docPos!))) {
              const span = Number(doc.nodeAt(pos)!.attrs.rowspan) || 1;
              decoArray.push(blockDeco(pos, pos + doc.nodeAt(pos)!.nodeSize, { rowspan: String(span + n), 'data-rowspan': String(span) }));
            }
            // Each footnote to the foot of its anchor's page; the topmost of a page also
            // carries the separator (editor.css draws it above the box).
            for (const n of notePlacements) {
              decoArray.push(blockDeco(n.from, n.to, {
                style: `top:${Math.round(n.top)}px${n.left || n.right ? `;--note-inset-left:${n.left}px;--note-inset-right:${n.right}px` : ''}${n.cut ? `;--note-cut-left:${n.cut[0]}px;--note-cut-right:${n.cut[1]}px` : ''}${n.clip ? `;clip-path:${n.clip}` : ''}`,
                ...(n.opensPage ? { 'data-note-page-first': 'true' } : {}),
                ...(n.opensPage && n.goesOn ? { 'data-note-goes-on': '' } : {}),
              }));
            }
            for (const g of noteGaps) decoArray.push(spacerDeco(g.docPos, () => noteGap(g.height, g.sides), `note-gap|${g.height}|${g.sides}`));

            return decoArray;
          };
          // The decorations stand only where this pass would place them: an edit maps them along
          // with the text, and rows of one height added above a break give the same placements
          // while the mapped spacer stands a row lower; a document set anew drops them all.
          const fresh = draft ? draftDecos() : pageDecos();
          const drifted = decoSignature(fresh) !== decoSignature(decorations.find());
          const rewrote = placementsChanged || drifted;
          // Set apart from any measuring, as lost ones are: the layouts seen were measured against
          // other spacers, and one coming back while the new ones settle is no cycle.
          if (drifted && !placementsChanged) {
            seenLayouts = new Map([[placementsKey, pagesFound]]);
            cycleKept = null;
          }
          // Measured: whoever reads the pages from here on (the chapters' pages, the frames placed
          // below) finds the breaks inside paragraphs in place.
          show();
          if (rewrote) {
            lastPlacementsKey = placementsKey;
            lastPages = pagesFound;
            const decoArray = fresh;
            spansCut = decoArray.some((d) => d.spec.block?.rowspan !== undefined);
            decorations = decoArray.length > 0 ? DecorationSet.create(editorView.state.doc, decoArray) : DecorationSet.empty;
            const tr = editorView.state.tr.setMeta('addToHistory', false).setMeta(pageBreakKey, true);
            if (draft) {
              // Draft view places nothing: the text stays one flow and the page starts go to
              // the plugin state, where DraftBreakLayer draws them.
              const starts = [...new Map(allStarts.map((s) => [s.pos, s.page])).entries()].sort((a, b) => a[0] - b[0]);
              tr.setMeta(DRAFT_BREAKS, { breaks: unique(pageStarts), starts: starts.map((s) => s[0]), pages: starts.map((s) => s[1]) });
            }
            editorView.dispatch(tr);
            if (breaksSpan) growRows(editorView);
          }

          // maxEffectiveBottom is the lowest rendered content across all leaves,
          // including parallel cells of a too-tall row (a single last-leaf reading
          // would miss a taller sibling column).
          const numPages = pagesFound;
          const targetHeight = placed.grid.bottomOf(numPages);
          dom.style.minHeight = draft ? '' : `${targetHeight}px`;

          // In-cell table breaks (all values in unscaled document px relative to
          // .tiptap's top). Editor.svelte renders the mask + gap overlay from these.
          // The closing page's own content end and sheet bottom, which a footer taller
          // than the bottom margin lifts above the document's margins, and its footnotes
          // above that: the table closes over them, as LibreOffice sets the notes below.
          const tableBreakBands = Array.from(tableBands, ([key, info]) => {
            const closing = Math.max(1, placed.grid.pageAt(info.openY) - 1);
            const closeY = Math.min(info.openY, placed.grid.contentBottomOf(closing) - (reserved.get(closing) ?? 0));
            return {
              key,
              closeY,
              height: info.openY - closeY,
              rowBreak: info.rowBreak,
              lines: info.lines,
              left: info.left,
              width: info.right - info.left,
              marginBottom: placed.grid.bottomOf(closing) - closeY,
              gap: PAGE_GAP,
            };
          });

          // docHeight (document px) lets Editor.svelte size the scaled scroll footprint.
          // Announced only where the layout differs from the last one: every reader
          // re-reads the whole document from it and writes back what it found, so a pass
          // that lands what the last one did would set the round going again.
          const announced = `${numPages}:${targetHeight}:${sectionStartPages.join()}:${sharedStarts.join()}:${blankPages.join()}:${placementsKey}:`
            + tableBreakBands.map((b) => `${b.key}@${Math.round(b.closeY)}|${Math.round(b.left)}|${Math.round(b.width)}`).join();
          const round = fieldRounds.get(editorView);
          if (round?.jobs.size && round.raf === null) round.raf = requestAnimationFrame(() => runFieldRound(editorView));
          // Decorations that stood elsewhere are announced even with the last layout: the readers
          // measured the pages between the edit and this pass, with the spacers as mapped.
          if (announced !== lastAnnounced || drifted) {
            lastAnnounced = announced;
            dom.dispatchEvent(new CustomEvent('pm-pagecount', {
              bubbles: true,
              detail: { numPages, docHeight: targetHeight, tableBreakBands, sectionStartPages, sharedStarts, blankPages },
            }));
          }

          lastSnapshot = {
            timestamp: new Date().toISOString(),
            layout: {
              PAGE_HEIGHT: vm.pageHeight,
              PAGE_GAP,
              PAGE_MARGIN_TOP: vm.top,
              PAGE_MARGIN_BOTTOM: vm.bottom,
              CONTENT_HEIGHT: vm.contentHeight,
              CYCLE: vm.cycle,
            },
            numPages,
            pages: Array.from({ length: numPages }, (_, i) => ({
              page: i + 1,
              top: placed.grid.topOf(i + 1),
              contentTop: placed.grid.contentTopOf(i + 1),
              contentBottom: placed.grid.contentBottomOf(i + 1) - (reserved.get(i + 1) ?? 0),
              bottom: placed.grid.bottomOf(i + 1),
            })),
            leaves: leavesDebug,
            placements: placementsDebug,
            renderedSpacers: [],
            tableBreakBands,
            overlay: null, // filled in live by the debug accessor (captureOverlay)
            drawn: [],
            problems: [],
          };
          lastSnapshotDoc = editorView.state.doc;

          isUpdating = false;
          lastBottom = contentBottom();

          // The spacers this pass placed moved every page-placed frame's anchor; the
          // frames sit out of the flow, so re-placing them changes no measurement.
          // Draft view has no page to place a frame on: it keeps its last place.
          let floatsMoved = false;
          if (!draft) {
            floatsMoved = placePageFrames(editorView, vm.grid, reserved);
            framesOf = { view: editorView, doc: editorView.state.doc, grid: vm.grid, notes: reserved };
            for (const pane of panes) {
              if (pane.state.doc !== editorView.state.doc) continue;
              framesCopied.set(pane, framesOf);
              copyPageFrames(editorView, pane, vm.grid, reserved);
            }
          }

          // A per-page restart counts within the page each anchor landed on, which only
          // this pass knows (notes.ts). Renumbering can rewrap, so it takes a pass of its
          // own — on the same budget, since a label that moves its anchor never settles.
          const notePagesMoved = setNoteAnchorPages(placed.anchorPages);
          if (notePagesMoved && convergePasses < MAX_CONVERGE_PASSES) {
            editorView.dispatch(editorView.state.tr.setMeta(RESYNC_NOTES, true).setMeta('addToHistory', false));
          }

          const placedNow = [...placements, ...holeFloats].sort((a, b) => a.docPos - b.docPos)
            .map((p) => ('gap' in p ? `${p.docPos}:${holeKey(p)}` : `${p.docPos}:${p.height}`));
          const differs = placedNow.findIndex((p, i) => p !== lastPlaced[i]);
          const settled = differs < 0 ? placedNow.length : differs;
          const headway = !draft && settled > settledPlacements && (wrapsUnread || holeFloats.length > 0 || !!pageFloats.get(dom)?.size);
          // Each page narrowed beside a hole settles the next one: the pass bound counts from there.
          if (headway && holeFloats.length) passesSinceInput--;
          settledPlacements = Math.max(settledPlacements, settled);
          lastPlaced = placedNow;

          // A changed result needs another pass to re-measure and settle (an orientation
          // switch), on a budget. A cycle's other layout, just placed, measures on towards
          // the preferred one, past the budget; nothing measures on from that one.
          if (cycle && !preferred && convergePasses < MAX_CONVERGE_PASSES + 2) {
            convergePasses++;
            schedule();
          } else if (!cycle && (rewrote || notePagesMoved || floatsMoved) && (headway || convergePasses < MAX_CONVERGE_PASSES)) {
            if (!headway) convergePasses++;
            schedule();
          }
        }

        // A pending frame stays, as in columnsFlow.ts: re-requesting it on every update can
        // push it a frame on for as long as transactions keep coming.
        function schedule() {
          if (idleTimer !== null) { clearTimeout(idleTimer); idleTimer = null; }
          if (verifyTimer !== null) { clearTimeout(verifyTimer); verifyTimer = null; }
          if (rafId === null) rafId = requestAnimationFrame(calculate);
        }
        // The bottom of the last block, not .tiptap's height: its min-height would hide
        // a block growing on a short document's only page.
        function contentBottom(): number {
          const last = editorView.dom.lastElementChild as HTMLElement | null;
          return last ? last.offsetTop + last.offsetHeight : 0;
        }
        // The caret's block reaching past its page's text area: an edit's pause would keep the
        // caret off the page for as long as the keys come (a held Enter), so it paginates now.
        function caretOverflows(): boolean {
          // Draft view has no page for the caret to leave: its markers wait for the pause.
          if (isPageless(editorView)) return false;
          const $head = editorView.state.selection.$head;
          if (!$head.parent.isTextblock || $head.depth === 0) return false;
          for (let d = 1; d < $head.depth; d++) {
            if (!CARET_FLOW.has($head.node(d).type.name)) return false;
          }
          const el = editorView.nodeDOM($head.before());
          if (!(el instanceof HTMLElement)) return false;
          const bottom = topInEditor(editorView, el) + el.offsetHeight;
          const grid = readVerticalMargins(editorView.dom as HTMLElement).grid;
          const page = grid.pageAt(bottom);
          return bottom > grid.contentBottomOf(page) + 1 || bottom < grid.contentTopOf(page);
        }
        // Runs the pass the edits since the last one call for: none if they only put text
        // into one block that is as tall as before and holds no break.
        function settleEdit() {
          const b = editBlock;
          editBlock = null;
          if (b === null) return; // a pass has run since the edit and measured it
          if (b !== false && contentBottom() === lastBottom) {
            const node = editorView.state.doc.nodeAt(b);
            // Widgets only: a node decoration on the block is the page-top rule, not a break.
            const inside = (spec: { key?: string }) => spec.key !== undefined;
            if (node && !decorations.find(b + 1, b + node.nodeSize - 1, inside).length) {
              remoteSince = null;
              verifyTimer = setTimeout(() => { verifyTimer = null; schedule(); }, VERIFY_IDLE_MS - EDIT_IDLE_MS);
              return;
            }
          }
          schedule();
        }
        function scheduleEdit() {
          if (idleTimer !== null) clearTimeout(idleTimer);
          if (verifyTimer !== null) { clearTimeout(verifyTimer); verifyTimer = null; }
          idleTimer = setTimeout(() => { idleTimer = null; settleEdit(); }, EDIT_IDLE_MS);
        }

        // A reader's action renews the pass bound, as an edit does; no recalc ever does.
        const renew = () => { passesSinceInput = 0; };
        const win = editorView.dom.ownerDocument.defaultView;
        const INPUTS = ['keydown', 'pointerdown', 'drop', 'paste'] as const;
        for (const type of INPUTS) win?.addEventListener(type, renew, true);

        // Initial calculation
        schedule();

        return {
          update(_view, prevState) {
            restoreSpans(editorView, spansCut);
            const before = pageBreakKey.getState(prevState);
            const after = pageBreakKey.getState(editorView.state);
            const forced = before?.recalc !== after?.recalc;
            const isEditTr = before?.edit !== after?.edit;
            const isRemote = before?.remote !== after?.remote;
            const answered = before?.answer !== after?.answer;
            // The scroll ran before the pass this sets going moves the caret (a note, a break).
            if (before?.shown !== after?.shown) revealCaretAfterLayout(editorView, () => isPaginating(editorView));
            if (isEditTr || isRemote) passesSinceInput = 0;
            placeEditedFrames(editorView, prevState.doc);
            if (!isUpdating && (prevState.doc !== editorView.state.doc || forced || answered)) {
              convergePasses = 0; // fresh convergence budget per external change
              settledPlacements = 0;
              // Layout-only writes and answers (the TOC's page numbers, its breaks) answer the last
              // pass and keep the layouts seen; another client's edit is new content, like one's own, and
              // may well bring back the layout of two passes ago.
              if (forced || isEditTr || isRemote) {
                seenLayouts = new Map([[lastPlacementsKey, lastPages]]);
                cycleKept = null;
              }
              if ((isEditTr || isRemote) && !forced) {
                const b = after?.textBlock ?? null;
                editBlock = b === null || (editBlock !== null && editBlock !== b) ? false : b;
                if (isEditTr) {
                  if (caretOverflows()) schedule();
                  else scheduleEdit();
                // Another client's edit that moved what follows is placed before the frame shows
                // it: its reader is not typing, and would see every page below jump and return.
                } else if (contentBottom() !== lastBottom) schedule();
                else if (performance.now() - (remoteSince ??= performance.now()) > REMOTE_MAX_MS) {
                  if (idleTimer !== null) clearTimeout(idleTimer);
                  idleTimer = null;
                  settleEdit();
                } else scheduleEdit();
              } else {
                // The edited block set anew by what answers its edit: the pass waiting for a pause
                // sees that too, unless the caret left the page with it.
                const at = after?.answered ?? null;
                const waits = !forced && at !== null && idleTimer !== null && (editBlock === false || editBlock === at);
                if (!waits || caretOverflows()) schedule();
              }
            }
          },
          // The plugin's state outlives this view: a frame left marked pending would keep
          // a view built later (plugin re-registered) from ever scheduling a pass.
          destroy() {
            for (const type of INPUTS) win?.removeEventListener(type, renew, true);
            if (idleTimer !== null) clearTimeout(idleTimer);
            if (verifyTimer !== null) clearTimeout(verifyTimer);
            if (rafId !== null) cancelAnimationFrame(rafId);
            idleTimer = null;
            verifyTimer = null;
            rafId = null;
            debugAccessors.delete(editorView);
            pageGaps.delete(editorView);
            paginating.delete(editorView);
            layingOut.delete(editorView);
          },
        };
      },
    });

    return [plugin];
  },
});
