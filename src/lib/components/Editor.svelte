<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { backCloses } from '../utils/backButton.svelte';
  import ReadGate from './ReadGate.svelte';
  import { DOCUMENT_OPENED, caretBeside, coordsAt, posAtPoint, scrollMarginBelowBar, stickyCover, focusInPlace } from '../editor/extensions/overlay';
  import { holdScrollAnchor, readerPlace, toReaderPlace } from '../editor/extensions/scrollAnchor';
  import { onMount, onDestroy, untrack, flushSync } from 'svelte';
  import { touchDrag } from '../editor/touchDrag';
  import { watchKeyboard } from '../utils/visibleHeight';
  import { caretShows, revealCaretAfterLayout, revealLineEnd, showCaret } from '../editor/revealCaret';
  import { MediaQuery } from 'svelte/reactivity';
  import { Editor, getSchema } from '@tiptap/core';
  import type { Step } from '@tiptap/pm/transform';
  import { SectionMerge, type SectionPart } from '../editor/extensions/sectionMerge';
  import { extensions } from '../editor/extensions';
  import { buildContextMenu, type MenuEntry, type SpellSection, type GrammarSection } from '../editor/contextMenuItems';
  import { nextSpellError, spellErrorAt, spellLangAt } from '../editor/extensions/spellCheck';
  import { grammarErrorAt, grammarFix } from '../editor/extensions/grammarCheck';
  import { HeldText, holdMenu, holdSection, holdSelection, type MenuHold, type SectionHold } from '../editor/held';
  import { ignoreGrammar, type GrammarFix } from '../spell/grammar.svelte';
  import { spellController, personalDictionary } from '../spell/controller';
  import { setSpellingOn } from '../spell/spelling.svelte';
  import { cellsView, isInTable, selectedRect } from '../editor/extensions/tableSelection';
  import { wholeState } from '../editor/extensions/tableParts';
  import { currentCellFormat, currentCellFormula, currentCellName, guessFormat, guessFormula, typedFormula } from '../editor/extensions/tableFormula';
  import type { CellFormat } from '../utils/cellFormat';
  import type { ChapterStart } from '../utils/chapterField';
  import { ReachHold, type Reach } from './reachHold';
  import TableToolbar from './TableToolbar.svelte';
  import BarTab from './BarTab.svelte';
  import { besideObject, type Span, type Spot } from './toolbar/island';
  import { fingerGrips, phoneBar, phoneTab, shownPane, TAB_TOUCH, type Area } from './toolbar/phoneBar';
  import { isPhone } from '../utils/phone';
  import { zoomOf } from '../storage/uiScale.svelte';
  import { domCellAround } from '../editor/extensions/tableColumnResize';
  import TableSplitDialog from './TableSplitDialog.svelte';
  import TableSortDialog from './TableSortDialog.svelte';
  import TableFormulaDialog from './TableFormulaDialog.svelte';
  import ImageToolbar from './ImageToolbar.svelte';
  import { openFrameProperties } from './frameCommands';
  import { pictureEvents } from './pictureFile';
  import { fitPicture } from './pictureFit';
  import { inkClass } from '../utils/color';
  import TextBoxToolbar from './TextBoxToolbar.svelte';
  import { floatingToolbars } from '../storage/floatingToolbars.svelte';
  import type { WrapMode } from '../editor/extensions/image';
  import { boxClipboardSerializer, findTextBox, type ShapeKind, type TextVAlign } from '../editor/extensions/textBox';
  import { plainText, selfContainedSerializer } from '../export/textExport';
  import type { DOMSerializer, ResolvedPos } from '@tiptap/pm/model';
  import { blockText, headingNumbers } from '../editor/extensions/outline';
  import { catchUpIndexes } from '../editor/extensions/tableOfContents';
  import { copiedWithoutSquares, dropOrphanPictures, fillPastedPictures, fitPastedSlice, localPastedHtml } from '../editor/paste';
  import { readClickCaret } from '../editor/clickCaret';
  import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
  import { FrameSelection } from '../editor/frameSelection';
  import { EditorView } from '@tiptap/pm/view';
  import ContextMenu from './ContextMenu.svelte';
  import HeaderFooterLayer from './HeaderFooterLayer.svelte';
import PageDecorLayer from './PageDecorLayer.svelte';
import PageSheetLayer from './PageSheetLayer.svelte';
  import PageShadowLayer from './PageShadowLayer.svelte';
import LineNumberLayer from './LineNumberLayer.svelte';
import FoldMarkLayer from './FoldMarkLayer.svelte';
import ChangeBarLayer from './ChangeBarLayer.svelte';
import DraftBreakLayer from './DraftBreakLayer.svelte';
  import ReviewMarginLayer, { REVIEW_MARGIN_CM } from './ReviewMarginLayer.svelte';
  import PageLabelLayer from './PageLabelLayer.svelte';
  import { visibleComments, visibleRevisions } from './reviewItems';
  import { commentDraft, commentIdAt } from '../editor/extensions/comment';
  import { changesInMargin, commentsInMargin, markupFilterKey, markupMode, markupView, revisionShown, showChanges } from '../storage/markup.svelte';
  import { formatMoment } from '../storage/dateFormat.svelte';
import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../storage/lineNumbering';
import { DEFAULT_LINE_GRID, type LineGrid } from '../storage/lineGrid';
import { borderOn, EMPTY_PAGE_DECOR, type PageDecor } from '../storage/pageDecor';
  import { lookOf } from '../storage/sectionLook';
  import { documentMarks, markOf } from '../storage/pageMarks';
import type { PageVAlign } from '../storage/pageVAlign';
  import Ruler from './Ruler.svelte';
  import VerticalRuler from './VerticalRuler.svelte';
  import { sectionAt, sectionCount, withSectionProps } from './sectionSetup';
  import { ySyncPluginKey } from '@tiptap/y-tiptap';
  import { isUndoRedo } from '../editor/undo';
  import { idleKeys } from '../editor/yjsGone';
  import { pageSetup } from './pageSetupScope.svelte';
  import { closeMenu, openMenu } from './ribbon/menu.svelte';
  import { tellGone } from '../collab/gone.svelte';
  import { editsHeld } from '../collab/reading.svelte';
  import { readableDocument } from '../import/newerContent';
  import { saveDocument, loadDocument, markDocumentLoaded, docWithoutDefaults } from '../storage/autosave';
  import { dismissSplash } from '../utils/splash';
  import { embedded } from '../embed/mode';
  import { IDB_SRC } from '../storage/imageStore';
  import { applyMarginVars, cmToPx, PX_PER_CM, DEFAULT_MARGINS, type PageMargins } from '../storage/pageMargins';
  import { DEFAULT_TAB_INTERVAL_CM } from '../storage/tabInterval';
  import { type Orientation } from '../storage/pageOrientation';
  import { type SpacingAtPageStart, type SpacingModel } from '../storage/spacingModel';
  import { NO_LANGUAGE, cjkDocFont, tagForLanguage } from '../storage/documentLanguage';
  import { DEFAULT_PAGE_NUMBERING, isLeftPage, printedPageNumber, sectionAtTop, type PageNumbering } from '../storage/pageNumbering';
  import { applyNoteVars } from '../storage/noteSettings';
  import { noteSettings } from '../storage/notes.svelte';
  import { RESYNC_NOTES } from '../editor/extensions/notes';
  import { applyPageSizeVars, pageDimsCm, type PageFormat } from '../storage/pageFormat';
  import { MAX_PAGE_COLUMNS, type ViewMode } from '../storage/theme';
  import { PHONE_VIEW } from '../utils/phone';
  import { focusDimKey } from '../editor/extensions/focusDim';
  import { outlineViewKey, setOutlineView } from '../editor/extensions/outlineView';
  import { DEFAULT_HF_DISTANCES, HF_ZONE_KEYS, NO_HF_FRAMES, hfIsEmpty, hfUsesChapterField, zoneEdges, setPerSection, EMPTY_HF_SET, type HfSetFrames, type HfDoc, type HfZone, type HfDistances, type HfSet, type HfZoneKey, type PageZones } from '../storage/headerFooter';
  import { pageStartBlock, type PageBox } from '../utils/pageStrip';
  import { sectionAtPos } from '../utils/sectionOpener';
  import { FORCE_PAGE_RECALC, LAYOUT_ANSWER, PAGE_GAP, bandReach, laterBand, memberOf, pageBreakKey, pageOfElement, readVerticalMargins, topInEditor, type Band, type TableBreakBand, isPaginating } from '../editor/extensions/pageBreaks';
  import { SHEET_CHANGED } from '../editor/extensions/listMarker';
  import { HIDDEN_SHOWN } from '../editor/extensions/hiddenText';
  import { goToTarget } from '../editor/extensions/bookmark';
  import { recordTransaction, resetHistoryLog } from '../utils/historyLog.svelte';
  import { clientBox } from './clientBox';
  import { clampZoom, fitPagesZoom, wheelZoomFactor, type ZoomFit } from '../utils/zoom';
  import { styleCss, naturalLinePt, fauxBold } from '../styles/styleSheet';
  import { styleSheet } from '../styles/sheet.svelte';
  import { t, uiRtl } from '../i18n/i18n.svelte';
  import { withShortcut } from '../i18n/shortcut';
  import { sortSetup } from '../editor/extensions/tableSort';
  import '../../styles/editor.css';

  let {
    editor = $bindable(), tick = $bindable(0), currentPage = $bindable(1), numPages = $bindable(1),
    zoom = 100, onZoom, zoomFit = 'none', onFitZoom, onDocumentLost, onSectionsOpened, onSectionsRemoved, onSectionsMoved, showFormattingMarks = false, showFieldShading = true, showPageLabels = true, showRuler = true, splitView = false, pageColumns = 1, viewMode = 'print', focusDim = false, pageMargins = DEFAULT_MARGINS, orientation = 'portrait',
    pageFormat = 'A4', tabIntervalCm = DEFAULT_TAB_INTERVAL_CM, spacingModel = 'add', spacingAtPageStart = true, documentEpoch = 0, pageRtl = false, hyphenate = false, documentLanguage = 'en', pageNumbering = DEFAULT_PAGE_NUMBERING, pageDecor = EMPTY_PAGE_DECOR, pageVAlign = 'top', lineNumbering = DEFAULT_LINE_NUMBERING, lineGrid = DEFAULT_LINE_GRID, balanceSpaces = false, justifyShrink = false, justifyBeforeBreak = true, rulesOutside = false, zoneTextThrough = false, restartsAnySide = false, foldMarks = false, commentAuthor = '',
    headerDoc = $bindable(null), footerDoc = $bindable(null), hfDistances = DEFAULT_HF_DISTANCES, hfFrames = NO_HF_FRAMES,
    headerFirstDoc = $bindable(null), footerFirstDoc = $bindable(null), differentFirstPage = false,
    headerEvenDoc = $bindable(null), footerEvenDoc = $bindable(null), differentOddEven = false,
    hfEditor = $bindable(null), hfActive = $bindable(null), hfTick = $bindable(0),
    extraHfSections = $bindable([]), pages = $bindable([]),
  }: {
    editor: Editor | null; tick: number; currentPage: number; numPages: number; zoom: number;
    /** The sheet of every page in document px, for the navigator's thumbnails. */
    pages?: PageBox[];
    onZoom?: (zoom: number) => void;
    /** Page width or whole page: the zoom follows the window while set (`onFitZoom`). */
    zoomFit?: ZoomFit;
    onFitZoom?: (zoom: number) => void;
    /** The stored document was given up at startup; the editor starts empty. */
    onDocumentLost?: () => void;
    onSectionsOpened?: (sections: HfSet[]) => Step[];
    onSectionsRemoved?: (sections: number[]) => Step[];
    onSectionsMoved?: (parts: SectionPart[], count: number, join: boolean) => { steps: Step[]; joined: number[] };
    showFormattingMarks?: boolean; showFieldShading?: boolean; showPageLabels?: boolean; showRuler?: boolean; pageMargins?: PageMargins; orientation?: Orientation; pageFormat?: PageFormat; tabIntervalCm?: number; spacingModel?: SpacingModel; spacingAtPageStart?: SpacingAtPageStart;
    /** Two panes onto this document, scrolled on their own (Word's View ▸ Split). */
    splitView?: boolean;
    /** How many pages sit side by side (LibreOffice's View layout ▸ Columns); 1 = off. */
    pageColumns?: number;
    /** Pages, or one flow without them (docs/architecture/views.md). */
    viewMode?: ViewMode;
    /** Focus mode's dimming of every paragraph but the caret's. */
    focusDim?: boolean;
    /** Bumped by App for each document it opens; re-arms the settle gate. */
    documentEpoch?: number;
    /** A right-to-left page: the body's base direction, so its columns fill from the right. */
    pageRtl?: boolean;
    /** Comments and changes as balloons beside the page, and the author a new one takes. */
    commentAuthor?: string;
    /** Automatic hyphenation; the browser needs the document language to pick its patterns. */
    hyphenate?: boolean; documentLanguage?: string;
    /** How the page-number field counts (format + start value). */
    pageNumbering?: PageNumbering;
    /** Page background, page border and watermark. */
    pageDecor?: PageDecor;
    pageVAlign?: PageVAlign;
    /** Numbers in the left margin, one per rendered line. */
    lineNumbering?: LineNumbering;
    /** Lines rounded up to whole grid lines (editor.css, --grid-pitch). */
    lineGrid?: LineGrid;
    /** Every space at half the font size (storage/balanceSpaces.ts). */
    balanceSpaces?: boolean;
    /** Justified lines may shrink their spaces (extensions/justifyShrink.ts). */
    justifyShrink?: boolean;
    /** A justified line ending in a manual break is justified too (storage/justifyBeforeBreak.ts). */
    justifyBeforeBreak?: boolean;
    /** Side rules stand outside the text's indent (storage/rulesOutside.ts). */
    rulesOutside?: boolean;
    /** A zone's text runs through the frames in it (storage/zoneTextThrough.ts). */
    zoneTextThrough?: boolean;
    /** A section counting anew opens on any sheet (storage/restartsAnySide.ts). */
    restartsAnySide?: boolean;
    /** Fold + punch marks in the left margin (DIN 5008 letter sheets). */
    foldMarks?: boolean;
    headerDoc?: HfDoc; footerDoc?: HfDoc; hfDistances?: HfDistances; hfFrames?: HfSetFrames;
    headerFirstDoc?: HfDoc; footerFirstDoc?: HfDoc; differentFirstPage?: boolean;
    headerEvenDoc?: HfDoc; footerEvenDoc?: HfDoc; differentOddEven?: boolean;
    hfEditor?: Editor | null; hfActive?: HfZone | null; hfTick?: number;
    extraHfSections?: HfSet[];
  } = $props();

  // Page each section after the first starts on (pageBreaks reports it); the layer
  // turns it into a per-page set.
  let sectionStartPages = $state<number[]>([]);
  // Those of them (1 = the first past the document's own) that open below another's text.
  let sharedStarts = $state<number[]>([]);
  // The blank pages a section's start side inserts (pageBreaks.ts).
  let blankPages = $state<number[]>([]);
  // Where each heading starts, for the running head's chapter field. Only collected
  // when a zone actually shows one — it costs a layout read per heading.
  let chapterStarts = $state<ChapterStart[]>([]);
  let wantsChapters = $derived(hfUsesChapterField([
    { header: headerDoc, footer: footerDoc, headerFirst: headerFirstDoc, footerFirst: footerFirstDoc,
      differentFirstPage, headerEven: headerEvenDoc, footerEven: footerEvenDoc, differentOddEven },
    ...extraHfSections,
  ]));

  // The heading that opens a page, for a page held for it (`reachHold`).
  let openingHeadings = new Map<number, HTMLElement>();
  function collectChapterStarts(): ChapterStart[] {
    openingHeadings = new Map();
    if (!editor || editor.isDestroyed) return [];
    const vm = readVerticalMargins(editor.view.dom as HTMLElement);
    const out: ChapterStart[] = [];
    const numbers = headingNumbers(editor.state.doc, styleSheet().outline);
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'heading') return;
      const text = blockText(node);
      const el = editor!.view.nodeDOM(pos) as HTMLElement | null;
      if (!text || !el || el.nodeType !== 1) return;
      const top = topInEditor(editor!.view, el);
      const page = vm.grid.pageAt(top);
      // Nothing above the heading on its page (within half a line): the page's running
      // head counts it, a heading below other content only counts from the next page.
      const atTop = top - vm.grid.contentTopOf(page) < 10;
      if (atTop && !openingHeadings.has(page)) openingHeadings.set(page, el);
      const number = numbers.get(pos);
      out.push({ page, level: (node.attrs.level as number) ?? 1, text, atTop,
        ...(number?.label ? { number: number.label.trim(), plain: number.parts.join('.') } : {}) });
    });
    return out;
  }

  // Kept by value: a fresh array per pass would re-lay every zone's fields and tabs.
  let chapterKey = '';
  function refreshChapterStarts(): void {
    const next = wantsChapters ? collectChapterStarts() : [];
    const key = JSON.stringify(next);
    if (key === chapterKey) return;
    chapterKey = key;
    chapterStarts = next;
  }

  // Pagination refreshes the starts; inserting a chapter field into a zone isn't a
  // pagination event, so collect them as soon as a zone asks for them.
  $effect(() => {
    refreshChapterStarts();
  });

  // Apply the page margins + orientation to the :root CSS vars (visual padding,
  // page dimensions, and pagination all read these). DOM-only, safe in effects.
  $effect(() => {
    applyMarginVars(pageMargins);
  });
  $effect(() => {
    applyPageSizeVars(pageFormat, orientation);
  });

  // A header/footer that reaches past the body's margin (its distance from the edge plus
  // its line count) pushes the body's content area in so text doesn't overlap it: the
  // margin grows to fit the zone. ~18.4px = one 12pt line.
  const HF_LINE_PX = 16 * 1.15;
  // Rendered zone heights from HeaderFooterLayer, in HF_ZONE_KEYS order per section.
  let hfZoneHeights = $state<number[][]>([]);
  const zoneHeightPx = (section: number, key: HfZoneKey): number =>
    hfZoneHeights[section]?.[HF_ZONE_KEYS.indexOf(key)] ?? 0;
  // How far a header's frames set against the body push its text down, and how far a
  // footer's frames reach above its text (HeaderFooterLayer).
  let hfZoneIntrusions = $state<number[][]>([]);
  // Where the text keeps clear of the zones' frames (extensions/zoneHoles.ts).
  let hfZoneHoles = $state('');
  // The pages whose zones are another height than their set's once their fields are filled.
  let hfPageZones = $state<PageZones[]>([]);
  // A reach in hundredths of a px: rounded to whole ones, a zone reserved up to half a
  // pixel more on every page than LibreOffice does.
  const reachPx = (n: number): number => Math.round(n * 100) / 100;
  const pushed = (top: number, section: number, key: HfZoneKey): number =>
    top + (hfZoneIntrusions[section]?.[HF_ZONE_KEYS.indexOf(key)] ?? 0);
  function hfReachPx(doc: HfDoc, distPx: number, footer = false, measuredPx = 0): number {
    if (!doc || hfIsEmpty(doc)) return 0;
    // The measured band wins where there is one: the estimate below cannot see a line
    // that wraps, and it only ever grows a line past the 12pt default. It carries the
    // paragraph's space above already (HeaderFooterLayer measures with it).
    if (measuredPx > 0) return distPx + measuredPx;
    type Run = { type?: string; attrs?: { height?: number; wrap?: string }; marks?: { type?: string; attrs?: { fontSize?: string; fontFamily?: string } }[] };
    type Block = { type?: string; content?: Run[]; attrs?: { spaceBefore?: number; fontSize?: string; fontFamily?: string } };
    // A line is its font's own natural height: the zone's biggest run sizes its lines and
    // LibreOffice grows the band to hold them where fo:min-height is smaller (probed).
    // The body default only stands in for a run that declares no size of its own.
    const line = (size?: string, family?: string) =>
      size ? (naturalLinePt(family, parseFloat(size)) * 96) / 72 : HF_LINE_PX;
    const blockPx = (para: Block): number => {
      // Anything but a text block (a table, a list) is estimated as one line.
      if (para.type !== 'paragraph' && para.type !== 'heading') return HF_LINE_PX;
      const inline = para.content ?? [];
      // The paragraph mark is the strut every run that declares no size of its own takes.
      const base = line(para.attrs?.fontSize, para.attrs?.fontFamily);
      let linePx = base;
      for (const n of inline) {
        if (n.type === 'image') continue;
        const ts = n.marks?.find((m) => m.type === 'textStyle')?.attrs;
        linePx = Math.max(linePx, ts?.fontSize ? line(ts.fontSize, ts.fontFamily) : base);
      }
      // Per line, since an as-character image (a letterhead logo) makes its own line
      // as tall as it is; the others are one text line each. A positioned frame is out
      // of flow — a page-sized background would otherwise reserve the whole page.
      let total = 0;
      let image = 0;
      for (const n of inline) {
        if (n.type === 'hardBreak') { total += Math.max(linePx, image); image = 0; }
        else if (n.type === 'image' && typeof n.attrs?.height === 'number' && (n.attrs.wrap ?? 'inline') === 'inline') image = Math.max(image, n.attrs.height);
      }
      return total + Math.max(linePx, image);
    };
    const blocks = (doc.content ?? []) as Block[];
    // A footer is laid out from the page edge up, so its space above rides the band too;
    // a header's space below is part of the band the body starts under.
    const spacing = footer ? ((blocks[0]?.attrs?.spaceBefore ?? 0) * 96) / 72 : 0;
    return distPx + spacing + blocks.reduce((sum, b) => sum + blockPx(b), 0);
  }

  // The Han font of an East Asian document, where text naming no asian font falls back to.
  let asianDefaultFont = $derived.by(() => {
    const font = cjkDocFont(tagForLanguage(documentLanguage) ?? '');
    return font ? `"${font}"` : null;
  });
  let asianFauxBold = $derived(fauxBold(cjkDocFont(tagForLanguage(documentLanguage) ?? '') ?? ''));
  // The ink reading on the document's own page colour (editor.css).
  let pageInk = $derived(inkClass(pageDecor.background));
  let firstMargins = $derived(hfFrames.marginsFirst ?? pageMargins);
  // What each section's zones leave of its pages, [topFirst, topRest, bottomFirst, bottomRest] in px:
  // the page margin, or the zone where that reaches further. The same four follow for left pages where
  // those show zones of their own. A section with page margins of its own measures against those.
  // What section 1 holds of its own beside the document's values: its first page's.
  let firstOwn = $derived<Partial<HfSet>>(hfFrames);
  let docSections = $derived.by(() => (tick >= 0 && editor ? sectionCount(editor.state.doc) : extraHfSections.length + 1));
  // One set more where the document has sections past the sets, on which every clamp to the last lands.
  const withContinued = (sets: HfSet[]) => setPerSection(sets, Math.min(docSections, sets.length + 1), pageDecor.border);
  // The sets past the first. Section 1's zones stay out: a key typed into one must not redo what reads these.
  let sectionSets = $derived(withContinued([{ ...EMPTY_HF_SET, ...firstOwn, differentOddEven }, ...extraHfSections]).slice(1));
  const setOf = (i: number): Partial<HfSet> | undefined => (i > 0 ? sectionSets[Math.min(i, sectionSets.length) - 1] : firstOwn);
  // The set whose zones, as measured, a section shows.
  const zoneSet = (i: number) => Math.min(i, extraHfSections.length);
  let sectionReaches = $derived(withContinued([
    { ...EMPTY_HF_SET, ...hfFrames, margins: pageMargins, distances: hfDistances ?? DEFAULT_HF_DISTANCES, differentFirstPage, differentOddEven,
      header: headerDoc, headerFirst: headerFirstDoc, headerEven: headerEvenDoc, footer: footerDoc, footerFirst: footerFirstDoc, footerEven: footerEvenDoc },
    ...extraHfSections,
  ]).map((s, set): Band => {
    const i = zoneSet(set);
    const at = (opens: boolean, left: boolean): [number, number] => {
      const m = (opens ? s.marginsFirst : null) ?? s.margins ?? pageMargins;
      const d = (opens ? s.distancesFirst : null) ?? s.distances ?? hfDistances ?? DEFAULT_HF_DISTANCES;
      const variant = opens && s.differentFirstPage ? 'First' : left ? 'Even' : '';
      const [header, footer]: HfZoneKey[] = [`header${variant}`, `footer${variant}`];
      const top = Math.max(cmToPx(m.top), hfReachPx(s[header] ?? null, cmToPx(d.header), false, zoneHeightPx(i, header)));
      const foot = hfReachPx(s[footer] ?? null, cmToPx(d.footer), true, zoneHeightPx(i, footer));
      return [reachPx(pushed(top, i, header)), reachPx(Math.max(cmToPx(m.bottom), foot && pushed(foot, i, footer)))];
    };
    const four = (left: boolean) => { const [a, b] = [at(true, left), at(false, left)]; return [a[0], b[0], a[1], b[1]]; };
    const right = four(false), left = s.differentOddEven ? four(true) : right;
    return (String(left) === String(right) ? right : [...right, ...left]) as Band;
  }));
  // Section 1's, what a pass without the lists takes: [topFirst, topRest, bottomFirst, bottomRest].
  let mainReach = $derived([0, 1, 2, 3].map((k) => Math.max(sectionReaches[0][k]!, sectionReaches[0][k + 4] ?? 0)));
  let sectionReach = $derived(sectionReaches.map((g) => g.join('|')).join(','));

  // Each section's own paper (px). A section that names neither format nor orientation
  // is on the document's, so its entry is the document's box. Unrounded: this is the
  // grid pageBreaks places against, and half a pixel per page accumulates down the document.
  let sectionPaper = $derived([
    pageDimsCm(pageFormat, orientation),
    ...extraHfSections.map((s) => pageDimsCm(s.format ?? pageFormat, s.orientation ?? orientation)),
  ].map((d) => ({ w: d.w * PX_PER_CM, h: d.h * PX_PER_CM })));
  // The sheet .paper reserves is the widest of them: a landscape section is wider than
  // the portrait ones around it and would otherwise be cut at the page edge. Only the
  // sections the document has: a removed break's setup stays (undo brings it back) but
  // must not widen the sheet and inset every page left.
  let paperWidth = $derived(Math.max(...sectionPaper.slice(0, Math.max(1, docSections)).map((p) => p.w)));

  // Which section each page belongs to, the one in force at its top (sectionStartPages holds the
  // first page of every section past the first), and from it the box every per-page layer paints.
  let pageBoxes = $derived.by(() => {
    const out: PageBox[] = [];
    let top = 0;
    for (let p = 1; p <= Math.max(1, numPages); p++) {
      const section = sectionAtTop(p, sectionStartPages, sharedStarts);
      const paper = sectionPaper[Math.min(section, sectionPaper.length - 1)];
      // A page narrower than the reserved sheet is centred in it, as both word
      // processors centre each page of a document whose sections differ.
      out.push({ top, left: Math.round((paperWidth - paper.w) / 2), height: paper.h, width: paper.w, section });
      top += paper.h + PAGE_GAP;
    }
    return out;
  });

  $effect(() => { pages = pageBoxes; });

  // What one grid cell is worth in document px, across and down. Sections of differing
  // paper make the later pages differ; the grid is laid out on the first page's, and
  // each cell then places its own page box inside its box.
  let firstCycle = $derived((pageBoxes[0]?.height ?? 1123) + PAGE_GAP);
  let pageStride = $derived(paperWidth + PAGE_GAP);

  // The same per section for the side margins, as a delta against the document's own:
  // .tiptap's padding draws those for every page, so a section that wants others has
  // its blocks inset by the difference ("leftFirst|rightFirst|leftRest|rightRest").
  // A section narrower than the sheet (.paper reserves the widest paper) splits the
  // difference between its sides, so its text sits on the centred page it belongs to.
  // The left share is rounded as the page box is, and the right one takes the rest, so the
  // text keeps its page's exact width (a rounded pair widened it 0.8px and moved breaks).
  let sectionInset = $derived.by(() => {
    const spare = (i: number) => paperWidth - (sectionPaper[i]?.w ?? paperWidth);
    const half = (i: number) => Math.round(spare(i) / 2);
    const exact = (n: number) => Math.round(n * 1000) / 1000;
    return [
      ...[{ margins: null, marginsFirst: hfFrames.marginsFirst }, ...sectionSets].map((s, set) => {
        const i = zoneSet(set);
        const rest = s.margins ?? null;
        const first = s.marginsFirst ?? rest;
        const d = (m: PageMargins | null, side: 'left' | 'right') =>
          m ? cmToPx(m[side]) - cmToPx(pageMargins[side]) : 0;
        const left = half(i), right = spare(i) - left;
        return [d(first, 'left') + left, d(first, 'right') + right, d(rest, 'left') + left, d(rest, 'right') + right].map(exact);
      }),
    ].map((g) => g.join('|')).join(',');
  });

  // How far an even page's blocks move right, per section and per first/rest page: the
  // pair a mirrored section swaps. A section whose own margins mirror nothing — a cover
  // between mirrored pages — contributes 0, as does its first page where that differs.
  let sectionMirror = $derived([
    [firstMargins, pageMargins],
    ...sectionSets.map((s) => [s.marginsFirst ?? s.margins ?? pageMargins, s.margins ?? pageMargins]),
  ].map((g) => g.map((m) => (m.mirrored ? Math.round(cmToPx(m.right) - cmToPx(m.left)) : 0)).join('|')).join(','));

  // Where numbering restarts, per section — section 0 is the document's own start.
  // A section that counts on carries `x`; the break plugin needs it to tell which
  // side a page is, and that follows the number, not the sheet.
  let sectionNumStarts = $derived([pageNumbering.start,
    ...extraHfSections.map((s) => s.pageNumberStart ?? 'x')].join(','));

  // The side each section must open on ('x' = wherever it falls): a blank page goes
  // before one whose flow would open it on the other. A restart without a side opens on
  // the sheet whose side its number has, page 1 setting the parity (LibreOffice, probed),
  // where it begins a page at all ('r' before the side). A DOCX's takes the next sheet; with
  // even pages of their own that is not measured in Word, so they keep the side.
  let restartsPlain = $derived(restartsAnySide && !differentOddEven && !extraHfSections.some((s) => s.differentOddEven));
  let sectionStartsOn = $derived(['x',
    ...extraHfSections.map((s) => (s.startsOn === 'odd' ? 'o' : s.startsOn === 'even' ? 'e'
      : s.pageNumberStart == null || restartsPlain ? 'x' : (s.pageNumberStart - pageNumbering.start) % 2 === 0 ? 'ro' : 're'))].join(','));

  // Where each section's text sits between its margins (t/c/b/j), pageBreaks.ts's `--pb-section-valign`.
  let sectionVAligns = $derived([pageVAlign, ...extraHfSections.map((s) => s.vAlign ?? 'top')]
    .map((v) => (v === 'both' ? 'j' : v[0])).join(','));

  // The number a page shows, and from it its side: a left page is an even-numbered one.
  let printedNumberAt = $derived.by(() => {
    const starts = [pageNumbering.start, ...extraHfSections.map((s) => s.pageNumberStart ?? null)];
    const firstPage = (i: number) => (i === 0 ? 1 : sectionStartPages[i - 1] ?? 1);
    return (page: number) => printedPageNumber(page, pageBoxes[page - 1]?.section ?? 0, starts, firstPage);
  });
  let leftPageAt = $derived((page: number) => isLeftPage(printedNumberAt(page)));

  // The margins a page's own section sets, its first page's where that differs — what
  // every layer drawing against the text area (border, change bars, line numbers) uses.
  let marginsAt = $derived((page: number, i = pageBoxes[page - 1]?.section ?? 0): PageMargins => {
    const s = setOf(i);
    const first = i === 0 ? 1 : sectionStartPages[i - 1] ?? 1;
    return (page === first ? s?.marginsFirst ?? s?.margins : s?.margins) ?? pageMargins;
  });

  // The border, line numbers and direction per section, where a later one has its own
  // (sectionLook.ts); null leaves every layer to the document's.
  let looks = $derived.by(() => {
    const own = sectionSets.slice(0, Math.max(0, docSections - 1));
    if (!own.some((s) => s.border != null || s.marks != null || s.lineNumbering != null || s.rtl != null)) return null;
    const doc = { border: pageDecor.border, marks: documentMarks(pageDecor), lineNumbering, rtl: pageRtl };
    return [doc, ...own.map((s) => lookOf(s, doc))];
  });
  let lookAt = $derived((section: number) => looks?.[Math.min(section, looks.length - 1)]);
  // Where a page's header and footer band begin, null without one. The border wraps the band
  // on every page of a section that has one, at the section's own distances (`zoneEdges`).
  let zoneEdgesAt = $derived((page: number) => {
    const i = pageBoxes[page - 1]?.section ?? 0, at = zoneSet(i);
    const s = setOf(i);
    const first = page === (i === 0 ? 1 : sectionStartPages[i - 1] ?? 1);
    const d = (first ? s?.distancesFirst ?? s?.distances : s?.distances) ?? hfDistances ?? DEFAULT_HF_DISTANCES;
    const z = at > 0 ? extraHfSections[at - 1] : { header: headerDoc, headerFirst: headerFirstDoc, headerEven: headerEvenDoc,
      footer: footerDoc, footerFirst: footerFirstDoc, footerEven: footerEvenDoc, differentFirstPage, differentOddEven };
    return zoneEdges(z, d, looks ? lookAt(i)!.border : pageDecor.border);
  });
  let borderAt = $derived((page: number) => {
    const i = pageBoxes[page - 1]?.section ?? 0;
    // A section opening further down a page has no first page of its own.
    const border = looks ? lookAt(i)!.border : pageDecor.border;
    const first = page === (i === 0 ? 1 : sectionStartPages[i - 1]);
    return { border: borderOn(border, first) ? border : null, margins: marginsAt(page), zones: zoneEdgesAt(page) };
  });
  let markAt = $derived((page: number) => {
    const i = pageBoxes[page - 1]?.section ?? 0;
    const set = (i > 0 && setOf(i)) || { differentFirstPage, differentOddEven };
    const first = set.differentFirstPage && page === (i === 0 ? 1 : sectionStartPages[i - 1]);
    return markOf(lookAt(i)?.marks ?? documentMarks(pageDecor), first ? 'first' : leftPageAt(page) ? 'even' : 'default', set);
  });
  // The direction of each section's columns where it is not the document's (pageBreaks.ts).
  let sectionRtl = $derived(looks?.some((l) => l.rtl !== pageRtl) ? looks.map((l) => (l.rtl === pageRtl ? 'x' : l.rtl ? 'r' : 'l')).join(',') : '');
  let sectionNumbering = $derived(looks?.some((l) => l.lineNumbering !== lineNumbering) ? looks.map((l) => l.lineNumbering) : null);

  // Everything the sections tell the page pass, as one value: the array they stand in is a new
  // one at every key typed into a header or footer, which alone must not lay the document out.
  let sectionLayout = $derived([sectionReach, sectionInset, sectionMirror, sectionNumStarts, sectionStartsOn, sectionVAligns, sectionRtl,
    sectionPaper.map((p) => `${p.w}|${p.h}`).join(',')].join(';'));

  // What a page's section reserves: its margin, or its own zone where that reaches further.
  const reachBand = (page: number): Reach => {
    const i = pageBoxes[page - 1]?.section ?? 0;
    const first = page === (i === 0 ? 1 : sectionStartPages[i - 1] ?? 1);
    const band = sectionReaches[Math.min(i, sectionReaches.length - 1)];
    return bandReach(band, first, leftPageAt(page));
  };
  // What the body text of the pages in `hfPageZones` has to clear instead.
  let ownReach = $derived(new Map(hfPageZones.map((z): [number, Reach] => {
    const i = pageBoxes[z.page - 1]?.section ?? 0, at = zoneSet(i);
    const s = setOf(i);
    const first = z.page === (i === 0 ? 1 : sectionStartPages[i - 1] ?? 1);
    const m = marginsAt(z.page);
    const d = (first ? s?.distancesFirst ?? s?.distances : s?.distances) ?? hfDistances ?? DEFAULT_HF_DISTANCES;
    const top = pushed(Math.max(cmToPx(m.top), z.headerPx ? cmToPx(d.header) + z.headerPx : 0), at, z.header);
    const bottom = Math.max(cmToPx(m.bottom), z.footerPx ? pushed(cmToPx(d.footer) + z.footerPx, at, z.footer) : 0);
    return [z.page, [reachPx(top), reachPx(bottom)]];
  })));
  // The same for every page, where the layout changes what a page's zones show and so their height.
  let everyReach = $derived(wantsChapters || ownReach.size
    ? pageBoxes.map((_, i) => ownReach.get(i + 1) ?? reachBand(i + 1)) : []);
  // Pages that keep the room a chapter's name took while its heading stood at their foot.
  const reachHold = new ReachHold();
  let heldReach = $state.raw<ReadonlyMap<number, Reach>>(new Map());
  // "page|top|bottom" where that is not the section's.
  let pageReach = $derived([...new Set([...ownReach.keys(), ...heldReach.keys()])].map((page) => {
    const band = reachBand(page), own = ownReach.get(page) ?? band, held = heldReach.get(page) ?? own;
    const reach = [Math.max(own[0], held[0]), Math.max(own[1], held[1])];
    return page > pageBoxes.length || (reach[0] === band[0] && reach[1] === band[1]) ? '' : [page, ...reach].join('|');
  }).filter(Boolean).join(','));

  // The page the rulers measure: the edited zone's, else the caret's, wherever the view
  // has scrolled to, so they change only when the caret moves to another page.
  let hfEditingPage = $state(1);
  let caretPage = $state(1);
  // The section the page setup controls speak of: the edited zone's page's, else the caret's.
  $effect(() => {
    if (tick < 0 || !editor) return;
    pageSetup.count = sectionCount(editor.state.doc);
    pageSetup.section = setupHold?.now() ?? shownSection();
  });
  const shownSection = () => (hfActive ? pageBoxes[hfEditingPage - 1]?.section ?? 0 : editor ? sectionAt(editor.state) : 0);
  const sectionUid = (i: number) => extraHfSections[i - 1]?.uid;
  // An open menu or a field in use keeps to the section it began on.
  let inField = $state(false), setupHold = $state.raw<SectionHold | null>(null);
  let caretHold: (() => boolean) | null = null;
  const setupField = (el: EventTarget | null) => el instanceof Element && el.matches('input, select') && !el.closest('dialog, .editor');
  const setupOpen = $derived(inField || openMenu() !== null);
  $effect(() => {
    if (!setupOpen || !editor) return;
    const hold = setupHold = untrack(() => holdSection(editor!, shownSection(), sectionUid));
    caretHold = untrack(() => holdSelection(editor!));
    return () => { hold.release(); setupHold = caretHold = null; };
  });
  pageSetup.there = (caret) => {
    if (caret) return caretHold?.() ?? true;
    if (!setupHold || setupHold.now() !== null) return true;
    tellGone();
    return false;
  };

  // Leaving a zone (Escape, its close button, the ribbon) hands the keys back to the body:
  // the caret where it was if that is on the zone's page, else at that page's start.
  // Where another person's change closed it, nobody has them until an arrow or a click.
  let hfWasOpen = false, zoneTaken = false;
  $effect(() => {
    if (hfActive) { hfWasOpen = true; return; }
    if (!hfWasOpen) return;
    hfWasOpen = false;
    if (zoneTaken) {
      zoneTaken = false;
      const body = untrack(() => editor);
      if (body) queueMicrotask(() => { const keys = idleKeys(body); if (keys.idle()) keys.begin(); });
      return;
    }
    const page = untrack(() => hfEditingPage);
    queueMicrotask(() => {
      const view = editor?.view;
      const active = document.activeElement as HTMLElement | null;
      if (!view || view.hasFocus() || hfActive) return;
      // A field or a dialog that took the focus keeps it.
      if (active?.closest('dialog[open], input, textarea, select, [contenteditable="true"]')) return;
      if (untrack(() => caretPage) !== page) {
        const box = pageBoxes[page - 1], paper = papers[0];
        const block = box && paper ? pageStartBlock(paper, box.top, box.top + box.height) : null;
        if (block) view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(view.posAtDOM(block, 0)))).setMeta('addToHistory', false));
      }
      focusInPlace(view);
      // The zone may have been opened a screen away from the caret.
      revealCaretAfterLayout(view, () => isPaginating(view));
    });
  });
  let rulerPage = $derived(hfActive ? hfEditingPage : Math.max(1, Math.min(numPages, caretPage)));
  // That page's own paper and margins, an even page of a mirrored setup swapping its sides.
  let rulerGeometry = $derived.by(() => {
    const box = pageBoxes[rulerPage - 1];
    // The text of a section opening further down keeps its own sides.
    const page = marginsAt(rulerPage), text = marginsAt(rulerPage, pageSetup.section);
    const m = { ...page, left: text.left, right: text.right };
    const even = !!m.mirrored && leftPageAt(rulerPage);
    const margins = even ? { ...m, left: m.right, right: m.left } : m;
    const inner: 'left' | 'right' | null = m.mirrored ? (even ? 'right' : 'left') : null;
    return { left: box?.left ?? 0, width: box?.width ?? paperWidth, margins, inner };
  });
  // The same page for the vertical ruler: its box, and its zones as the zone layer lays them.
  let hfLayers = $state<(HeaderFooterLayer | undefined)[]>([]);
  let verticalRulerGeometry = $derived.by(() => {
    const box = pageBoxes[rulerPage - 1] ?? { top: 0, left: 0, width: paperWidth, height: firstCycle - PAGE_GAP };
    const bands = hfLayers[0]?.rulerBands(rulerPage) ?? { header: null, footer: null };
    return { top: box.top, left: box.left, width: box.width, height: box.height, margins: rulerGeometry.margins, ...bands, editing: hfActive };
  });
  // A margin dragged on either ruler changes the cursor's section (or the selection's)
  // whatever the page setup fields' scope; a section's own first-page margins take it
  // alone on that page. A mirrored even page shows its sides swapped, so its left edge is the right.
  // From press to release the drag keeps to what it began on; without a value it only ends.
  type MarginEdge = keyof Omit<PageMargins, 'mirrored'>;
  function grabMargin(): (shown?: MarginEdge, cm?: number) => void {
    const m = marginsAt(rulerPage);
    const swapped = m.mirrored && leftPageAt(rulerPage);
    const i = pageBoxes[rulerPage - 1]?.section ?? 0;
    const own = (at: number) => (at > 0 ? extraHfSections[at - 1] : firstOwn)?.marginsFirst;
    const first = rulerPage === (i === 0 ? 1 : sectionStartPages[i - 1] ?? 1) && !!own(i);
    // The cursor's section, or the sections the selection spans; never the whole document.
    const body = editor, sel = body?.state.selection;
    const span = first || hfActive || !sel ? [i] : [sectionAtPos(sel.$from.doc, sel.from), sectionAtPos(sel.$from.doc, sel.to)];
    const held = body ? span.map((at) => holdSection(body, at, sectionUid)) : [];
    return (shown, cm) => {
      const now = held.map((h) => h.now());
      held.forEach((h) => h.release());
      if (!shown || cm === undefined || !body || body.isDestroyed) return;
      const [from, to = from] = now;
      if (from === null || to === null) { tellGone(); return; }
      const edge = swapped && (shown === 'left' || shown === 'right') ? (shown === 'left' ? 'right' : 'left') : shown;
      const marginsFirst = first && own(from);
      if (!marginsFirst) pageSetup.apply({ margins: { [edge]: cm } }, [from, to]);
      else if (!from) pageSetup.firstMargins({ ...marginsFirst, [edge]: cm });
      else extraHfSections = withSectionProps(extraHfSections, from, { marginsFirst: { ...marginsFirst, [edge]: cm } }, sectionCount(body.state.doc));
    };
  }

  // The names the formatting marks give a break (editor.css), in the UI language.
  $effect(() => {
    const s = document.documentElement.style;
    const r = t().ribbon;
    s.setProperty('--break-mark-page', JSON.stringify(r.pageBreak));
    s.setProperty('--break-mark-column', JSON.stringify(r.columnBreak));
    s.setProperty('--break-mark-section', JSON.stringify(r.breakMarkSection));
    s.setProperty('--break-mark-section-page', JSON.stringify(r.breakMarkSectionPage));
  });

  $effect(() => {
    const s = document.documentElement.style;
    s.setProperty('--pb-section-numstart', sectionNumStarts);
    s.setProperty('--pb-section-startson', sectionStartsOn);
    s.setProperty('--pb-section-valign', sectionVAligns);
    s.setProperty('--pb-section-rtl', sectionRtl || 'x');
    s.setProperty('--pb-section-inset', sectionInset);
    s.setProperty('--pb-space-at-page-start', spacingAtPageStart === 'sections' ? 's' : spacingAtPageStart ? '1' : '0');
    s.setProperty('--pb-section-mirror', sectionMirror);
    s.setProperty('--pb-section-page', sectionPaper.map((p) => p.h).join(','));
    s.setProperty('--pb-section-page-w', sectionPaper.map((p) => p.w).join(','));
    s.setProperty('--pb-paper-width', `${paperWidth}px`);
    // The grid the last pass laid out, one run per section, so every consumer resolves a
    // page against the same one pageBreaks placed against: its page corner, which for a
    // page narrower than the sheet is not the sheet's edge, and its own content band.
    const clamp = (i: number, len: number) => Math.min(i, len - 1);
    // An attribute, not a property: a pass changes it, and a property on the root is inherited
    // by every element, so each is styled anew.
    document.documentElement.dataset.pbPageRuns = [
      { page: 1, section: 0 },
      // One opening mid-page governs from the next page on, without a first page of its own.
      ...sectionStartPages.map((page, i) => (sharedStarts.includes(i + 1)
        ? { page: page + 1, section: i + 1, shared: true } : { page, section: i + 1 })),
    ].map(({ page, section, shared }: { page: number; section: number; shared?: boolean }) => {
      const paper = sectionPaper[clamp(section, sectionPaper.length)];
      const own = sectionReaches[clamp(section, sectionReaches.length)];
      const reach = shared ? laterBand(own) : own;
      return [page, paper.h, Math.round((paperWidth - paper.w) / 2), ...reach, ...(own.length > 4 ? [printedNumberAt(page) - page] : [])].join('|');
    }).join(',');
    s.setProperty('--pb-content-top-rest', `${mainReach[1]}px`);
    s.setProperty('--pb-content-top-first', `${mainReach[0]}px`);
    if (firstMargins.top < pageMargins.top) s.setProperty('--user-margin-top-first', `${cmToPx(firstMargins.top)}px`);
    else s.removeProperty('--user-margin-top-first');
    s.setProperty('--pb-content-bottom-rest', `${mainReach[3]}px`);
    s.setProperty('--pb-content-bottom-first', `${mainReach[2]}px`);
    s.setProperty('--pb-section-reach', sectionReach);
    s.setProperty('--pb-zone-holes', hfZoneHoles);
    s.setProperty('--pb-page-reach', pageReach);
  });
  // A pass names the pages sections open on before the grid above has them: read against the old
  // one, a heading opening such a page counted as standing below other content. In a frame, as
  // measuring right after the write restyles a long document once more.
  let chapterRaf = 0;
  $effect(() => {
    void [sectionStartPages, sharedStarts, sectionReaches];
    cancelAnimationFrame(chapterRaf);
    if (wantsChapters) chapterRaf = requestAnimationFrame(refreshChapterStarts);
  });

  // Nudge the pageBreaks plugin to recompute with the new content area. The dispatch
  // bumps the tick/numPages bindings, so requestAnimationFrame defers it past the
  // Svelte effect flush (re-entering it would trip effect_update_depth_exceeded).
  let marginRecalcRaf = 0;
  $effect(() => {
    // track each margin + orientation + format so the effect re-runs on any change
    void (pageMargins.top + pageMargins.bottom + pageMargins.left + pageMargins.right);
    void orientation;
    void pageFormat;
    // …the tab grid, which changes where a tab lands and so where a line breaks…
    void tabIntervalCm;
    // …the page's direction, which is the edge every tab stop is measured from…
    void pageRtl;
    // …and how the space between two blocks is measured.
    void spacingModel;
    void rulesOutside;
    // …and the line grid, which sets every line's height.
    void (lineGrid.on && lineGrid.pitchPt);
    // …and automatic hyphenation, whose patterns follow the document language…
    void hyphenate;
    void documentLanguage;
    // …and the width of a space.
    void balanceSpaces;
    void justifyShrink;
    void justifyBeforeBreak;
    void rulesOutside;
    // …and the header/footer-driven effective margins, so growing a zone re-paginates.
    void sectionLayout;
    void hfZoneHoles;
    const ed = editor;
    if (!ed) return;
    cancelAnimationFrame(marginRecalcRaf);
    marginRecalcRaf = requestAnimationFrame(() => {
      ed.view.dispatch(
        ed.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true),
      );
    });
  });

  // A page's own zone height (its chapter's name wraps) follows the layout, so the pass it calls
  // for answers the last one: forced, two layouts implying each other would never be told a cycle.
  let reachRecalcRaf = 0;
  let reachZones: unknown[] = [];
  let heldAnew = false;
  $effect(() => {
    void pageReach;
    const ed = editor;
    if (!ed) return;
    const zones = untrack(() => [headerDoc, headerFirstDoc, headerEvenDoc, footerDoc, footerFirstDoc, footerEvenDoc, extraHfSections,
      pageMargins, hfDistances, pageFormat, orientation, differentFirstPage, differentOddEven, styleSheet()]);
    if (!zones.every((z, i) => z === reachZones[i])) {
      if (reachHold.clear()) heldReach = reachHold.pages;
      reachZones = zones;
      heldAnew = true;
    }
    cancelAnimationFrame(reachRecalcRaf);
    reachRecalcRaf = requestAnimationFrame(() => {
      if (ed.isDestroyed) return;
      // The pass may have come to rest on a layout asking for another reach.
      meetReaches();
      const answer = !heldAnew;
      heldAnew = false;
      const tr = ed.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true);
      ed.view.dispatch(answer ? tr.setMeta(LAYOUT_ANSWER, true) : tr);
    });
  });

  // The edits so far, one's own and other clients'; and the reader's inputs, as a setting
  // changed there and back is no circle.
  let inputs = 0;
  const editCount = (): string => {
    const at = editor && pageBreakKey.getState(editor.state);
    return `${at?.edit} ${at?.remote}`;
  };
  function meetReaches(): void {
    if (!reachHold.meet(everyReach, `${editCount()} ${inputs}`)) return;
    heldReach = reachHold.pages;
    heldAnew = true;
  }
  // The heading opening the page after `page` that would stand on `page` with this reach.
  function waitingHeading(page: number, [top, bottom]: Reach): string | null {
    const el = openingHeadings.get(page + 1), spacer = el?.previousElementSibling as HTMLElement | null | undefined;
    if (!el || spacer?.dataset.pageBreakSpacer === undefined) return null;
    const next = everyReach[page] ?? reachBand(page + 1);
    const room = spacer.offsetHeight - PAGE_GAP - next[0] - bottom + (heldReach.get(page)?.[0] ?? top) - top;
    return el.offsetHeight <= room + 1 ? el.textContent : null;
  }

  // Leaving the pages or coming back: the pass drops or places every spacer, and a zone
  // being edited closes, as there is no page to show it on.
  // Draft view keeps a pass of its own (page starts only), so every change of view recalcs.
  // The line read stays at the top, a caret in sight in sight; back without a scroll or an edit
  // it is the line left from, which a page's end or its many lines may have moved.
  type ViewPlace = { line: ReturnType<typeof readerPlace>; caret: boolean };
  type ViewLeft = { view: ViewMode; place: ViewPlace; top: number; doc: unknown };
  let viewPlace: ViewPlace | null = null;
  let leftView: ViewMode | null = null, left: ViewLeft | null = null;
  $effect.pre(() => {
    const view = viewMode;
    untrack(() => {
      const was = leftView;
      leftView = view;
      if (was === null || was === view) return;
      const v = editor?.view, sc = scrollers[0];
      if (!v || !sc || multiPage || hfActive) return;
      const same = left && left.view === view && left.doc === v.state.doc && Math.abs(left.top - sc.scrollTop) < 2;
      const now = { line: readerPlace(v), caret: caretShows(v) };
      viewPlace = same ? left!.place : now;
      left = { view: was, place: now, top: -1, doc: v.state.doc };
    });
  });
  function showViewPlace(selection: unknown): void {
    const place = viewPlace, v = editor?.view, sc = scrollers[0];
    viewPlace = null;
    if (!place || !v || v.isDestroyed || !sc || multiPage || hfActive || v.state.selection !== selection) return;
    if (place.line) toReaderPlace(v, place.line); else sc.scrollTop = 0;
    if (place.caret) showCaret(v);
    if (left) left.top = sc.scrollTop;
  }
  let viewRecalcRaf = 0;
  let lastView: ViewMode | null = null;
  $effect(() => {
    const view = viewMode;
    const flat = pageless;
    const ed = editor;
    if (!ed || view === lastView) return;
    const first = lastView === null;
    lastView = view;
    if (flat) untrack(() => { if (hfActive) hfActive = null; });
    if (first && !flat) return;
    cancelAnimationFrame(viewRecalcRaf);
    viewRecalcRaf = requestAnimationFrame(() => {
      ed.view.dispatch(ed.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true));
      // The view's own zoom takes this frame (appliedZoom).
      const at = ed.state.selection;
      viewRecalcRaf = requestAnimationFrame(() => showViewPlace(at));
    });
  });
  // Focus mode's dimming follows the caret through the plugin's decoration.
  $effect(() => {
    const on = focusDim;
    const ed = editor;
    if (!ed || focusDimKey.getState(ed.state) === on) return;
    ed.view.dispatch(ed.state.tr.setMeta(focusDimKey, on).setMeta('addToHistory', false));
  });
  // Outline view: the headings alone, through the plugin's decorations.
  $effect(() => {
    const on = viewMode === 'outline';
    const ed = editor;
    if (!ed || (outlineViewKey.getState(ed.state)?.on ?? false) === on) return;
    ed.view.dispatch(setOutlineView(ed.state.tr, on));
  });
  // Without pages the sheet is as tall as its text, and in web view as wide as the window.
  $effect(() => {
    const paper = papers[0];
    if (!pageless || !paper) return;
    const ro = new ResizeObserver(() => recomputeScaledSize());
    ro.observe(paper);
    return () => { ro.disconnect(); recomputeScaledSize(); };
  });

  // Toggling formatting marks flips the .paper class but doesn't touch the doc, so the
  // pageBreaks plugin wouldn't re-run. The span around every space they need can move a
  // hyphenated line's break (Chromium, WebKit), so the toggle re-paginates.
  let marksRecalcRaf = 0;
  $effect(() => {
    void showFormattingMarks;
    const ed = editor;
    if (!ed) return;
    cancelAnimationFrame(marksRecalcRaf);
    marksRecalcRaf = requestAnimationFrame(() => {
      ed.view.dispatch(
        ed.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true).setMeta(HIDDEN_SHOWN, true),
      );
    });
  });

  // The document stylesheet: the named paragraph styles rendered as CSS rules in one
  // element that is rewritten whenever a style changes. Appended at runtime, so it also
  // wins over editor.css on equal specificity.
  let styleEl: HTMLStyleElement | null = null;
  let styleRecalcRaf = 0;
  $effect(() => {
    const css = styleCss(styleSheet());
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'document-styles';
      document.head.appendChild(styleEl);
    }
    // An unchanged sheet is not rewritten: any write restyles the whole document.
    if (styleEl.textContent !== css) styleEl.textContent = css;
    const ed = editor;
    if (!ed) return;
    // Type sizes/margins changed under the layout, so page positions must be re-measured.
    cancelAnimationFrame(styleRecalcRaf);
    styleRecalcRaf = requestAnimationFrame(() => {
      // A table style's fill/borders live in cell attrs, so an edited registry has to be
      // painted into the document — this effect is the choke point every change passes.
      // The paint follows the sheet, so it is no step: undoing the sheet repaints.
      ed.chain().setMeta('addToHistory', false).refreshTableStyles().run();
      ed.view.dispatch(ed.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true).setMeta(SHEET_CHANGED, true));
    });
  });

  // The separator's own band is part of the space pagination reserves for a page's
  // notes, so a change to it has to re-measure — and the line is drawn from the same
  // custom properties.
  $effect(() => {
    applyNoteVars(noteSettings());
    const ed = editor;
    if (!ed) return;
    requestAnimationFrame(() => {
      if (ed.view.dom.isConnected) {
        // The numbering follows the settings too, and nothing about them is a
        // document change the sync pass would otherwise see.
        ed.view.dispatch(ed.state.tr
          .setMeta('addToHistory', false)
          .setMeta(RESYNC_NOTES, true)
          .setMeta(FORCE_PAGE_RECALC, true));
      }
    });
  });

  // The display mode takes text off the page (a deletion, or an insertion in the
  // original view), so the page positions under it are stale.
  let markup = $derived(markupView());
  $effect(() => {
    markup;
    markupFilterKey();
    const ed = editor;
    if (!ed) return;
    requestAnimationFrame(() => {
      if (ed.view.dom.isConnected) {
        ed.view.dispatch(ed.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true));
      }
    });
  });

  // Bundled fonts (Liberation Serif, Carlito, …) load with font-display:swap, so text
  // can reflow after pagination first runs (e.g. imported content in a not-yet-loaded
  // font). Re-paginate when fonts finish so page positions and the HF band settle.
  function repaginateOnFontLoad() {
    if (!editor || !editor.view.dom.isConnected) return;
    editor.view.dispatch(
      editor.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true),
    );
  }

  // One entry per pane: [0] is the editor's own view, the rest are extra views of the
  // same state. Every coordinate below is read against the pane the user is working in.
  let hosts = $state<HTMLDivElement[]>([]);
  let scrollers = $state<HTMLDivElement[]>([]);
  let papers = $state<HTMLDivElement[]>([]);
  let activePane = $state(0);
  let paneViews = $state<(EditorView | null)[]>([]);
  // The split stacks two panes with their own scroll; the page grid lays a pane per
  // grid cell in one scroller. Only one of the two layouts is on.
  // Web and draft view lay the text out as one flow: no pass places it on pages.
  let pageless = $derived(viewMode !== 'print');
  let gridCols = $derived(splitView || pageless ? 1 : Math.min(MAX_PAGE_COLUMNS, Math.max(1, pageColumns)));
  let multiPage = $derived(gridCols > 1);
  // As many rows of cells as the viewport can show at once (one more than fit whole: a
  // scroll shows the foot of one row above the next), recycled as they pass.
  let gridViewHeight = $state(0);
  let gridSlots = $derived.by(() => Math.max(2, Math.ceil(gridViewHeight / (firstCycle * appliedZoom / 100)) + 1));
  let paneCount = $derived(multiPage ? gridCols * gridSlots : splitView ? 2 : 1);
  let extraPanes = $derived(Array.from({ length: paneCount - 1 }, (_, k) => k + 1));
  // One scroller for the whole grid, so every floating layer keeps measuring against
  // the one scroll space it is positioned in.
  const paneScroller = () => scrollers[multiPage ? 0 : activePane] ?? scrollers[0];
  const viewOf = (pane: number): EditorView | null =>
    (pane === 0 ? editor?.view : paneViews[pane]) ?? null;
  const paneView = (): EditorView | null => viewOf(activePane) ?? editor?.view ?? null;

  // In a page grid only the measuring view and the caret's or focused cell follow each
  // transaction: every view updated lays out and paints all eight. The others catch up
  // after a pause (capped: passes keep transacting), or before input, focus or a scroll.
  const PANE_CATCH_UP_MS = 300;
  const PANE_CATCH_UP_MAX_MS = 1500;
  const stalePanes = new Set<number>();
  let staleTimer: ReturnType<typeof setTimeout> | undefined;
  let staleSince: number | undefined;
  function flushPane(i: number) {
    const view = paneViews[i];
    if (!stalePanes.delete(i) || !view || !editor) return;
    view.updateState(editor.state);
    catchUpIndexes(view);
  }
  function flushPanes() {
    clearTimeout(staleTimer);
    staleSince = undefined;
    for (const i of [...stalePanes]) flushPane(i);
  }

  // Zoom is a CSS `transform: scale()` on .paper (so layout and pagination stay at
  // 100%). A transform reserves no layout space, so .paper-scaler reserves the scaled
  // footprint to drive the scrollbars and horizontal centering.
  let docHeightDoc = $state(0); // document height, from pm-pagecount
  let scaledWidth = $state(0);
  let scaledHeight = $state(0);

  // The balloon strip is only reserved where there is something to put in it, so a
  // document without review markup keeps the page centred exactly as before.
  let hasReviewMarkup = $derived.by(() => {
    if (tick < 0 || !editor) return false;
    const doc = editor.state.doc;
    return (changesInMargin() && visibleRevisions(doc).length > 0)
      || (commentsInMargin() && (commentDraft(editor.state) !== null || visibleComments(doc, commentIdAt(editor.state)).length > 0));
  });
  let reviewArea = $derived(hasReviewMarkup ? cmToPx(REVIEW_MARGIN_CM) : 0);

  function recomputeScaledSize() {
    const paper = papers[0];
    if (!paper) return;
    const z = appliedZoom / 100;
    const w = paper.offsetWidth;                  // unscaled page width (= --user-page-width)
    const h = (!pageless && docHeightDoc) || paper.offsetHeight; // unscaled document height
    scaledWidth = Math.round(w * z);
    scaledHeight = Math.round(h * z);
  }

  // The page a document y falls on (px from the first page's top); a gap counts to the
  // page above it. Pages differ in height where a section has its own paper.
  function pageAtY(y: number): number {
    let p = 1;
    while (p < pageBoxes.length && pageBoxes[p].top <= y) p++;
    return Math.max(1, Math.min(numPages, p));
  }

  // A dragged table, picture or text box would drop onto its own toolbar above it, so the
  // toolbars step aside until the drop; a press ends it too, as a node re-rendered mid-drag
  // sends no dragend.
  let dragging = $state(false);

  // --- Right-click context menu (text menu, spelling suggestions merged in) ---
  let ctxMenu = $state<{ top: number; left: number; items: MenuEntry[] } | null>(null);
  // The misspelled range the open menu's suggestions belong to.
  let spellTarget: { held: HeldText; word: string } | null = null;
  // The grammar finding the open menu's fixes belong to.
  let grammarTarget: { held: HeldText; message: string; text: string; fixes: GrammarFix[] } | null = null;

  let menuHold: MenuHold | null = null;

  // The atoms the context menu has entries for (contextMenuItems.ts).
  const MENU_OBJECTS = new Set(['tableOfContents', 'formula', 'dateTimeField', 'noteRef', 'crossRef', 'bibliographyEntry', 'docInfoField', 'variableField', 'conditionalText', 'indexEntry']);
  // A node view's document position, from its outer element.
  function nodePosOf(view: EditorView, el: HTMLElement): number | null {
    const at = view.posAtDOM(el, 0);
    for (const pos of [at, at - 1]) if (pos >= 0 && view.nodeDOM(pos) === el) return pos;
    return null;
  }

  // A long press on plain text is how a finger selects: taking the event would keep the word
  // unselected and its handles away. Pressed again on the selection, or on a word with
  // corrections to offer, it opens the menu.
  function leavesPressToSystem(view: EditorView, event: MouseEvent, target: HTMLElement, at: { pos: number; inside: number } | null): boolean {
    if ((event as PointerEvent).pointerType !== 'touch' || !at) return false;
    const { state } = view, sel = state.selection;
    if (!sel.empty && at.pos >= sel.from && at.pos <= sel.to) return false;
    if (target.closest('.image-node') || (target.closest('.textbox-node') && !target.closest('.textbox-content'))) return false;
    if (at.inside >= 0 && MENU_OBJECTS.has(state.doc.nodeAt(at.inside)?.type.name ?? '')) return false;
    return !(spellController.isEnabled() && spellErrorAt(state, at.pos)) && !grammarErrorAt(state, at.pos);
  }

  function openContextMenu(event: MouseEvent, pane: number) {
    const ed = uiEditor;
    activePane = pane;
    const container = paneScroller();
    // Shift+right-click yields to the browser menu, whose Paste needs no clipboard
    // permission (Firefox does this for page handlers by itself).
    if (!ed || event.shiftKey || !container) return;
    const view = uiView();
    const target = event.target as HTMLElement | null;
    if (!view || !target || !view.dom.contains(target)) return;

    const coords = posAtPoint(view, event.clientX, event.clientY);
    const sel = view.state.selection;
    if (leavesPressToSystem(view, event, target, coords)) return;
    event.preventDefault();
    // A picture or a box itself (not the text in a box), an index, a formula or a date
    // field is selected whole and gets its own entries; elsewhere a selection the click
    // lands inside is kept, otherwise the caret moves.
    let frame = target.closest('.textbox-content') ? null : target.closest<HTMLElement>('.image-node, .textbox-node');
    // A group's member is reached only inside a selected group, as a click does (deferToGroup).
    const group = (frame && memberOf(frame)?.closest<HTMLElement>('.frame-group')) ?? null;
    const groupPos = group ? nodePosOf(view, group) : null;
    if (group && groupPos != null && !(sel.from > groupPos && sel.to < groupPos + view.state.doc.nodeAt(groupPos)!.nodeSize)) frame = group;
    const objectPos = frame ? nodePosOf(view, frame) : coords && coords.inside >= 0 && MENU_OBJECTS.has(view.state.doc.nodeAt(coords.inside)?.type.name ?? '') ? coords.inside : null;
    if (objectPos != null) {
      // One of several frames picked together keeps them all, for the menu's Align.
      const kept = (sel instanceof NodeSelection && sel.from === objectPos) || (sel instanceof FrameSelection && sel.positions.includes(objectPos));
      if (!kept) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, objectPos)));
    } else if (coords && (sel.empty || coords.pos < sel.from || coords.pos > sel.to)) {
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(coords.pos))));
    }

    dropTargets();
    spellWalk = false;
    menuZone = hfActive && hfEditor ? hfEditor : null;
    let spell: SpellSection | undefined;
    const range = coords && objectPos == null && spellController.isEnabled() ? spellErrorAt(view.state, coords.pos) : null;
    if (range) {
      const word = view.state.doc.textBetween(range.from, range.to);
      spellTarget = { held: new HeldText(ed, range.from, range.to), word };
      spell = {
        suggestions: spellController.suggest(word, spellLangAt(view.state, range.from)).slice(0, 6),
        onReplace: replaceSpellWord,
        onAdd: personalDictionary ? addSpellWord : undefined,
        onIgnore: ignoreSpellWord,
        onOff: turnSpellingOff,
      };
    }

    // Spelling wins where both cover the click — the narrower correction, as in both
    // word processors.
    let grammar: GrammarSection | undefined;
    const found = !range && coords && objectPos == null ? grammarErrorAt(view.state, coords.pos) : null;
    if (found) {
      grammarTarget = { ...found, held: new HeldText(ed, found.from, found.to) };
      grammar = {
        message: found.message,
        suggestions: found.fixes.map((f) => (f.kind === 'remove' ? t().grammar.removeFix : f.text)),
        onApply: applyGrammarFix,
        onIgnore: ignoreGrammarFinding,
      };
    }

    const cRect = container.getBoundingClientRect();
    ctxMenu = {
      top: event.clientY - cRect.top + container.scrollTop,
      left: event.clientX - cRect.left - container.clientLeft + container.scrollLeft,
      items: buildContextMenu(ed, { spell, grammar, hold: menuHold = holdMenu(ed) }),
    };
  }

  // F7: the next misspelt word after the selection (from the top past the end), selected,
  // with the context menu's suggestions under it; replacing, ignoring or adding walks on.
  let spellWalk = false;
  export function nextSpellingError(): boolean {
    const view = editor?.view;
    const container = paneScroller();
    if (!view || !container || !spellController.isEnabled()) return false;
    const range = nextSpellError(view.state, view.state.selection.to);
    ctxMenu = null;
    spellWalk = false;
    if (!range) {
      alert(t().keys.noSpellingErrors);
      focusInPlace(view);
      return false;
    }
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, range.from, range.to)).scrollIntoView());
    const word = view.state.doc.textBetween(range.from, range.to);
    dropTargets();
    spellTarget = { held: new HeldText(editor!, range.from, range.to), word };
    spellWalk = true;
    requestAnimationFrame(() => {
      if (view.isDestroyed) return;
      const at = coordsAt(view, range.from);
      const cRect = container.getBoundingClientRect();
      ctxMenu = {
        top: at.bottom - cRect.top + container.scrollTop + 2,
        left: at.left - cRect.left - container.clientLeft + container.scrollLeft,
        items: buildContextMenu(editor!, { hold: menuHold = holdMenu(editor!), spell: {
          suggestions: spellController.suggest(word, spellLangAt(view.state, range.from)).slice(0, 6),
          onReplace: (w) => { replaceSpellWord(w); walkOn(); },
          onAdd: personalDictionary ? () => { addSpellWord(); walkOn(); } : undefined,
          onIgnore: () => { ignoreSpellWord(); walkOn(); },
          onNext: () => { nextSpellingError(); },
          onOff: turnSpellingOff,
        } }),
      };
    });
    return true;
  }
  function dropTargets() {
    spellTarget?.held.release();
    grammarTarget?.held.release();
    menuHold?.release();
    spellTarget = grammarTarget = menuHold = null;
  }

  // The word just handled is behind the selection, so the next search starts past it.
  const walkOn = () => { if (spellWalk) queueMicrotask(() => nextSpellingError()); };

  // The editor the context menu was opened in: an open header or footer checks its own text.
  let menuZone: Editor | null = null;
  const spellEditor = () => (spellWalk ? editor : menuZone ?? editor);

  function focusSpelled() {
    const ed = spellEditor();
    if (ed) focusInPlace(ed.view);
  }

  function turnSpellingOff() {
    setSpellingOn(false);
    focusSpelled();
  }

  function applyGrammarFix(index: number) {
    const fix = grammarTarget?.fixes[index], at = grammarTarget?.held.range();
    if (!grammarTarget || !fix || !at) return;
    const ed = grammarTarget.held.editor;
    ed.view.dispatch(grammarFix(ed.view.state, at, fix));
    ed.view.focus();
  }

  function ignoreGrammarFinding() {
    if (grammarTarget) ignoreGrammar(grammarTarget.message, grammarTarget.text);
    focusSpelled();
  }

  // Replace the misspelled range, preserving the word's marks (font/bold/etc.).
  function replaceSpellWord(replacement: string) {
    const at = spellTarget?.held.range();
    if (!spellTarget || !at) return;
    const { from, to } = at, ed = spellTarget.held.editor;
    const { state } = ed.view;
    const marks = state.doc.resolve(from).marksAcross(state.doc.resolve(to)) ?? state.doc.resolve(from).marks();
    ed.view.dispatch(state.tr.replaceWith(from, to, state.schema.text(replacement, marks)).scrollIntoView());
    ed.view.focus();
  }

  function addSpellWord() {
    if (spellTarget) spellController.addWord(spellTarget.word);
    focusSpelled();
  }

  function ignoreSpellWord() {
    if (spellTarget) spellController.ignoreWord(spellTarget.word);
    focusSpelled();
  }

  // --- Link hover hint (Word/LibreOffice style) ---
  // Hovering a link shows its URL + a modifier-click hint; the link only follows on
  // Ctrl/Cmd+click (handleClick in editorProps), so a plain click can edit the text. A
  // cross-reference jumps on the same click and gets the hint alone, having no URL.
  const HINTED = 'a[href], .cross-ref';
  let linkTip = $state<{ top: number; left: number; href: string; pane: number; rev?: { who: string; what: string; note: string } } | null>(null);
  // A recorded change names its author, date and kind on hover, as both word processors
  // do: the only place it shows under simple markup or with the cards out of sight.
  const REV_HINTED = '.pm-insertion, .pm-deletion, .pm-formatChange';

  function showRevTip(el: HTMLElement, container: HTMLElement, pane: number, e: MouseEvent) {
    const rects = [...el.getClientRects()];
    const rect = rects.find((r) => r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right) ?? rects[0];
    if (!rect) return;
    const cRect = container.getBoundingClientRect();
    const tr = t().revisions;
    const what = el.matches('.pm-formatChange') ? tr.formatted
      : el.hasAttribute('data-rev-move') ? tr.moved
      : el.matches('.pm-insertion') ? tr.inserted : tr.deleted;
    const date = el.getAttribute('data-rev-date') ?? '';
    linkTip = {
      top: rect.top - cRect.top + container.scrollTop,
      left: rect.left - cRect.left - container.clientLeft + container.scrollLeft,
      href: '',
      pane,
      rev: { who: [el.getAttribute('data-rev-author') || tr.unknownAuthor, date ? formatMoment(date) : ''].filter(Boolean).join(', '), what, note: el.getAttribute('data-rev-comment') ?? '' },
    };
  }

  function showLinkTip(el: HTMLElement, container: HTMLElement, pane: number) {
    const rect = el.getBoundingClientRect();
    const cRect = container.getBoundingClientRect();
    linkTip = {
      top: rect.top - cRect.top + container.scrollTop,
      left: rect.left - cRect.left - container.clientLeft + container.scrollLeft,
      href: el.getAttribute('href') ?? '',
      pane,
    };
  }

  function onEditorPointerOver(e: MouseEvent, pane: number) {
    const container = scrollers[pane];
    const el = (e.target as HTMLElement | null)?.closest?.(HINTED) as HTMLElement | null;
    if (el && container?.contains(el)) { showLinkTip(el, container, pane); return; }
    // The innermost change the view filter shows: one it leaves out reads as accepted.
    let rev = (e.target as HTMLElement | null)?.closest?.(REV_HINTED) as HTMLElement | null;
    while (rev && !revisionShown({ author: rev.getAttribute('data-rev-author') ?? '', kind: rev.matches('.pm-formatChange') ? 'formatChange' : 'insertion' })) {
      rev = rev.parentElement?.closest(REV_HINTED) as HTMLElement | null;
    }
    const mode = markupMode();
    if (rev && container?.contains(rev) && showChanges() && (mode === 'all' || mode === 'simple')) showRevTip(rev, container, pane, e);
  }

  function onEditorPointerOut(e: MouseEvent) {
    const el = (e.target as HTMLElement | null)?.closest?.(`${HINTED}, ${REV_HINTED}`) as HTMLElement | null;
    if (!el) return;
    const to = e.relatedTarget as Node | null;
    if (to && el.contains(to)) return; // moving within the same link
    linkTip = null;
  }

  // The floating chrome and the context menu describe the editor being worked in: an
  // open header/footer zone's, else the body's.
  let uiEditor = $derived(hfActive && hfEditor ? hfEditor : editor);
  let uiTick = $derived(tick + hfTick);
  const uiView = (): EditorView | null => (hfActive && hfEditor ? hfEditor.view : paneView());
  $effect(() => {
    void hfTick;
    scheduleTableUi();
  });

  // --- Floating table-editing toolbar ---
  // Shown when the selection is inside a table; positioned just above that table.
  let tableUi = $state<{ visible: boolean; top: number; left: number; bottom: number; below?: boolean; covers?: boolean; tab?: Spot; clear?: Span[] }>({ visible: false, top: 0, left: 0, bottom: 0 });
  let tableUiRaf = 0;
  // The popover the table toolbar has open, in its place. One at a time.
  let tableDialog = $state<'split' | 'sort' | 'formula' | null>(null);
  // What the formula popover opens on: that of the cursor's cell.
  const NO_TABLE = { cell: null as string | null, formula: '=SUM(ABOVE)', format: null as CellFormat | null };
  let tableGrid = $derived.by(() => {
    const state = uiEditor?.state;
    if (uiTick < 0 || !state || !isInTable(state)) return NO_TABLE;
    return {
      cell: currentCellName(state),
      formula: currentCellFormula(state) || guessFormula(state),
      // A formula already there keeps its format, the general one included.
      format: currentCellFormat(state) ?? (currentCellFormula(state) ? 'general' : null),
    };
  });
  // Drop the dialog if the selection leaves the table (toolbar hidden).
  $effect(() => {
    if (!tableUi.visible && tableDialog) tableDialog = null;
  });
  const cancelTableDialog = () => { tableDialog = null; uiEditor?.commands.focus(); };
  backCloses(() => tableUi.visible && !!tableDialog, cancelTableDialog);
  // A dialog hangs above the table like the toolbar, so a table near the top of the
  // scroller puts it outside the scroll area, where the overflow clips it. The
  // container's padding is what the toolbar island overlays, so clear that too.
  let tableDialogH = $state(0);
  let tableDialogTop = $derived.by(() => {
    const c = scrollers[activePane];
    if (!c || !tableDialogH) return tableUi.top;
    // Under the table, as the bar is: the +dialogH cancels the hang-above transform.
    if (tableUi.below) return tableUi.top + tableDialogH + 6;
    const pad = parseFloat(getComputedStyle(c).paddingTop) || 0;
    const clamped = c.scrollTop + pad + tableDialogH + 6;
    if (clamped <= tableUi.top) return tableUi.top;
    // No room above: flip below the table when that stays in view (the +dialogH+12
    // cancels the hang-above transform); else the clamp, covering the table.
    if (tableUi.bottom + 6 + tableDialogH <= c.scrollTop + c.clientHeight)
      return tableUi.bottom + tableDialogH + 12;
    return clamped;
  });

  // The DOM element of the table containing the current selection, or null.
  // nodeDOM(before(table)) returns the wrapper div the table node view renders.
  function activeTableDOM(ed: Editor, view: EditorView): HTMLElement | null {
    const resolved = cellsView(ed.state).selection.$from;
    for (let d = resolved.depth; d > 0; d--) {
      if (resolved.node(d).type.name === 'table') {
        try {
          const dom = view.nodeDOM(resolved.before(d));
          return dom instanceof HTMLElement ? dom : null;
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  /**
   * Whether a line with content lies between the table edge at `edge` and `limit` (client y)
   * on side `dir`. Empty paragraphs are blank lines and let the band through; any other
   * block, an adjacent table too, counts by its box.
   */
  function contentInBand(view: EditorView, edge: ResolvedPos, dir: -1 | 1, limit: number): boolean {
    let at = edge;
    for (let i = 0; i < 50; i++) {
      const node = dir < 0 ? at.nodeBefore : at.nodeAfter;
      // First or last in a cell or another container: its neighbour is the container's border.
      if (!node) return at.depth > 0;
      const pos = dir < 0 ? at.pos - node.nodeSize : at.pos;
      if (node.isTextblock && node.content.size) {
        const c = coordsAt(view, dir < 0 ? pos + node.nodeSize - 1 : pos + 1);
        if (!c.top && !c.bottom) return true;
        return dir < 0 ? c.bottom > limit + 1 : c.top < limit - 1;
      }
      const el = view.nodeDOM(pos);
      if (!(el instanceof HTMLElement)) return !node.isTextblock;
      const r = el.getBoundingClientRect();
      if (!node.isTextblock) return dir < 0 ? r.bottom > limit + 1 : r.top < limit - 1;
      if (dir < 0 ? r.top <= limit : r.bottom >= limit) return false;
      at = at.doc.resolve(dir < 0 ? pos : pos + node.nodeSize);
    }
    return true;
  }

  // The caret's cell (its row's height, a merged cell's whole) and line, in the pane's
  // content: what a toolbar moved into view must not cover.
  function caretSpans(view: EditorView, container: HTMLElement): Span[] {
    const origin = container.getBoundingClientRect().top - container.scrollTop;
    const span = (r: { top: number; bottom: number }) => ({ top: Math.round(r.top - origin), bottom: Math.round(r.bottom - origin) });
    const out: Span[] = [];
    try {
      const at = view.state.selection.head;
      const cell = domCellAround(view.domAtPos(at).node as HTMLElement);
      if (cell && view.dom.contains(cell)) out.push(span(cell.getBoundingClientRect()));
      out.push(span(coordsAt(view, at)));
    } catch { /* no layout yet: nothing to keep free */ }
    return out;
  }

  // Until something is done in it, a document opens with its caret at the start: in a table
  // there the bar would lie over the letterhead without anyone having gone to the table.
  let untouched = true;
  function touched() {
    if (!untouched) return;
    untouched = false;
    scheduleTableUi();
  }

  // Where the bar of the caret's table or text box can only lie over lines of text (`covers`) an
  // arrow beside that object stands for it and leaves them free: the bar is there while the pointer
  // is on the arrow or the bar, until a key is typed. Selected cells and a selected frame keep it.
  type BarKind = 'table' | 'image' | 'box';
  let barOpen = $state<BarKind | null>(null);
  let aimedAt: Element | null = null;
  let aimTimer: ReturnType<typeof setTimeout> | undefined;
  // Closed by a press: it stays so until the pointer has left the arrow.
  let barShut: BarKind | null = null;
  let aimedOpen = 0;
  let pressedBar: BarKind | null = null;
  let openObject: HTMLElement | undefined;
  let barObjects: Partial<Record<BarKind, HTMLElement>> = {};
  let barUp = $state<Partial<Record<BarKind, boolean>>>({});
  // On a phone no bar opens by itself: each object has its arrow, and a tap on it opens the bar.
  let phoneBars = $state<Partial<Record<BarKind, { tab: Spot; bar: Spot }>> | null>(null);
  const BARS: Record<BarKind, string> = { table: '.table-toolbar', image: '.image-toolbar', box: '.tb-toolbar' };
  const KINDS = ['image', 'table', 'box'] as const;
  const barSize: Record<BarKind, { w: number; h: number }> = { table: { w: 368, h: 64 }, image: { w: 368, h: 64 }, box: { w: 368, h: 64 } };
  let tableBarH = 40;
  let boxBarH = 40;
  const covering = (kind: BarKind) => (kind === 'table' ? tableUi.visible && !!tableUi.covers : kind === 'box' && textBoxUi.visible && !!textBoxUi.covers);
  const barOf = (el: Element | null): BarKind | null =>
    (el?.closest<HTMLElement>('.bar-tab')?.dataset.bar as BarKind | undefined) ?? KINDS.find((kind) => el?.closest(BARS[kind])) ?? null;
  function aimedBar(): BarKind | null {
    const at = barOf(aimedAt);
    if (at || !barOpen) return at;
    // An open menu or a field in use of the bar may reach past it.
    return document.querySelector(BARS[barOpen])?.querySelector('[aria-expanded="true"], [popover], :is(input, select, textarea):focus') ? barOpen : null;
  }
  function aimBar(): void {
    if (phoneBars) return;
    const at = aimedBar();
    if (at) {
      clearTimeout(aimTimer);
      aimTimer = undefined;
      if (at === barOpen || at === barShut || !covering(at)) return;
      setBar(at);
      aimedOpen = performance.now();
    } else if (barOpen) aimTimer ??= setTimeout(() => { aimTimer = undefined; if (!aimedBar()) setBar(null); }, 300);
  }
  function setBar(kind: BarKind | null): void {
    barOpen = kind;
    openObject = kind ? barObjects[kind] : undefined;
    aimedOpen = 0;
    scheduleTableUi();
  }
  function pointerAt(e: PointerEvent): void {
    const at = e.target instanceof Element ? e.target : null;
    if (e.type === 'pointerdown') pressedBar = barOf(at);
    if (barShut) {
      const r = document.querySelector(`.bar-tab[data-bar="${barShut}"]`)?.getBoundingClientRect(), near = 16;
      if (!r || e.clientX < r.left - near || e.clientX > r.right + near || e.clientY < r.top - near || e.clientY > r.bottom + near) barShut = null;
    }
    // A finger does not rest on the arrow: its click says what it wants.
    if (e.pointerType === 'touch' && at?.closest('.bar-tab')) return;
    aimedAt = at;
    if (KINDS.some(covering)) aimBar();
  }
  // A mouse that comes for a press has opened the bar on its way: that press keeps it open.
  function toggleBar(kind: BarKind, e: MouseEvent): void {
    clearTimeout(aimTimer);
    aimTimer = undefined;
    const close = barOpen === kind && performance.now() - aimedOpen > 500;
    barShut = close ? kind : null;
    aimedAt = e.currentTarget as Element;
    setBar(close ? null : kind);
  }
  const barShown = (kind: BarKind, covers = false) => (phoneBars ? barOpen === kind && !!phoneBars[kind] : !covers || barOpen === kind);
  // The tab's place in the pane's content. A finger's row grips stand at the object's start.
  function tabSpot(object: HTMLElement, container: HTMLElement): Spot {
    const c = container.getBoundingClientRect();
    const at = besideObject(object.getBoundingClientRect(), coarse.current && getComputedStyle(object).direction !== 'rtl', coarse.current);
    return { left: at.left - c.left - container.clientLeft + container.scrollLeft, top: at.top - c.top + container.scrollTop };
  }
  // A phone's keyboard may name no key: there the text it puts in counts.
  function typedAt(e: Event): void {
    if (e instanceof KeyboardEvent && ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || !(e.target instanceof Element && e.target.closest('.tiptap'))) return;
    aimedAt = null;
    // Its menu goes along, or it would stand open when the bar comes back.
    if (barOpen) { closeMenu(); setBar(null); }
  }

  // After the objects are measured: closes the bar of an object left for another, turns the
  // arrows to where the bars stand, and on a phone finds both their places.
  function placeBars(): void {
    const container = paneScroller();
    if (barOpen && barObjects[barOpen] !== openObject) {
      // A command of the bar may have drawn its object anew.
      if (barObjects[barOpen] && pressedBar === barOpen) openObject = barObjects[barOpen];
      else { barOpen = null; barShut = null; }
    }
    if (!container || !KINDS.some((kind) => barObjects[kind])) { phoneBars = isPhone() ? {} : null; return; }
    const c = container.getBoundingClientRect(), pane = shownPane(container), up: typeof barUp = {};
    for (const kind of KINDS) {
      const r = document.querySelector(BARS[kind])?.getBoundingClientRect();
      if (r?.height) barSize[kind] = { w: r.width, h: r.height };
    }
    if (!isPhone()) {
      phoneBars = null;
      // A table at the top of a text box: both arrows would stand at one place.
      const [a, b] = [tableUi.tab, textBoxUi.tab], apart = (coarse.current ? TAB_TOUCH : 20) + 4;
      if (a && b && Math.abs(a.left - b.left) < apart && Math.abs(a.top - b.top) < apart) a.top = b.top + apart;
      for (const kind of ['table', 'box'] as const) {
        const object = barObjects[kind]?.getBoundingClientRect(), bar = document.querySelector(BARS[kind])?.getBoundingClientRect();
        if (object) up[kind] = bar ? (bar.top + bar.bottom) / 2 < object.top + 12 : !(kind === 'table' && tableUi.below) && (kind === 'box' ? textBoxUi.top + c.top - container.scrollTop : object.top) - barSize[kind].h - 6 >= pane.top;
      }
      barUp = up;
      return;
    }
    const spot = (a: { left: number; top: number }): Spot => ({ left: a.left - c.left - container.clientLeft + container.scrollLeft, top: a.top - c.top + container.scrollTop });
    const view = uiView(), grips = fingerGrips(container), tabs: Partial<Record<BarKind, Area>> = {};
    let caret: { left: number; top: number; bottom: number } | null = null;
    try { if (view && !(view.state.selection instanceof NodeSelection)) caret = coordsAt(view, view.state.selection.head); } catch { /* no layout yet */ }
    const keep = caret ? [{ left: caret.left - 12, right: caret.left + 12, top: caret.top, bottom: caret.bottom }] : [];
    const size = TAB_TOUCH * zoomOf(document.querySelector('.ui-zoom'));
    for (const kind of KINDS) {
      const object = barObjects[kind];
      const at = object && phoneTab(object.getBoundingClientRect(), getComputedStyle(object).direction === 'rtl', size, pane, [...grips, ...keep, ...Object.values(tabs)]);
      if (at) tabs[kind] = at;
    }
    const next: NonNullable<typeof phoneBars> = {};
    for (const kind of KINDS) {
      const tab = tabs[kind];
      if (!tab) continue;
      const object = barObjects[kind]!.getBoundingClientRect(), { w, h } = barSize[kind];
      const bar = phoneBar(w, h, object, pane, grips, Object.values(tabs), caret && { left: object.left, right: object.right, top: caret.top, bottom: caret.bottom });
      up[kind] = bar.top + bar.bottom < tab.top + tab.bottom;
      next[kind] = { tab: spot(tab), bar: spot(bar) };
    }
    phoneBars = next;
    barUp = up;
  }

  function recomputeTableUi() {
    const ed = uiEditor;
    const container = paneScroller();
    const view = uiView();
    if (!ed || !container || !view || (untouched && ed === editor)) {
      if (tableUi.visible) tableUi = { ...tableUi, visible: false };
      return;
    }
    const dom = activeTableDOM(ed, view);
    if (!dom) {
      if (tableUi.visible) tableUi = { ...tableUi, visible: false };
      return;
    }
    // Position in the editor container's content space: viewport delta + scroll.
    // getBoundingClientRect and scrollTop share the same zoom scale, so this stays
    // aligned across zoom; the toolbar sits outside the page zoom and divides by its own.
    const tRect = dom.getBoundingClientRect();
    const cRect = container.getBoundingClientRect();
    const left = tRect.left - cRect.left - container.clientLeft + container.scrollLeft;
    // Above the table unless a line with content sits where the bar would, and none sits in
    // its place under the table, which is in view; covering either way, it stays above if it can.
    // The grips a finger takes stand outside the table's corners and must stay free.
    const grips = coarse.current ? 26 : 0;
    let top = tRect.top - cRect.top + container.scrollTop - grips;
    let below = false;
    let covers = false;
    const st = cellsView(ed.state);
    try {
      tableBarH = document.querySelector('.table-toolbar')?.getBoundingClientRect().height || tableBarH;
      const barH = tableBarH + 6 + grips;
      const fromSel = st.selection.$from;
      let d = fromSel.depth;
      while (d > 0 && fromSel.node(d).type.name !== 'table') d--;
      // Pushed down for want of room it would lie on the table and what a finger takes there.
      const pushed = coarse.current && tRect.top - barH < cRect.top;
      covers = d > 0 && contentInBand(view, st.doc.resolve(fromSel.before(d)), -1, tRect.top - barH);
      const under = d > 0 && (pushed || covers) && contentInBand(view, st.doc.resolve(fromSel.after(d)), 1, tRect.bottom + barH);
      if (d > 0 && (pushed || (covers && !under)) && tRect.bottom + barH <= cRect.bottom) {
        below = true;
        covers = under;
        top = tRect.bottom - cRect.top + container.scrollTop + 6 + grips;
      }
    } catch { /* keep the anchor above */ }

    // When a table spans page breaks, keep the toolbar on the cursor's page rather
    // than the table's first page. If the cursor's page differs from the table's start
    // page, re-anchor to that page's content-top so the toolbar floats in its margin.
    // Web and draft view have no pages to anchor to.
    const tiptap = view.dom as HTMLElement;
    if (tiptap && !pageless) {
      try {
        const z = appliedZoom / 100;
        const tiptapRect = tiptap.getBoundingClientRect();
        const tableTopDoc = (tRect.top - tiptapRect.top) / z;
        const coords = coordsAt(view, ed.state.selection.head);
        const cursorDoc = ((coords.top + coords.bottom) / 2 - tiptapRect.top) / z;
        const tableStartPage = pageAtY(tableTopDoc);
        const cursorPage = pageAtY(cursorDoc);
        if (cursorPage > tableStartPage) {
          const pageContentTopDoc = (pageBoxes[cursorPage - 1]?.top ?? 0) + cmToPx(marginsAt(cursorPage).top);
          const tiptapTopInContainer = tiptapRect.top - cRect.top + container.scrollTop;
          top = tiptapTopInContainer + pageContentTopDoc * z;
          below = covers = false;
        }
      } catch { /* fall back to the table-top anchor */ }
    }

    covers &&= st.selection instanceof TextSelection;
    tableUi = { visible: true, top, left, bottom: tRect.bottom - cRect.top + container.scrollTop, below, covers, tab: covers ? tabSpot(dom, container) : undefined, clear: caretSpans(view, container) };
    barObjects.table = dom;
    if (tableUi.covers) aimBar();
  }

  // A frame's height range with its rotate grip, which its toolbar stays off, in the scrolled
  // pane. A grip that no scrolling brings out from under the ruler stands below the frame.
  function frameSpan(dom: HTMLElement, container: HTMLElement): Span {
    const grip = dom.querySelector<HTMLElement>(':scope > * > .image-rotate-handle');
    const origin = container.getBoundingClientRect().top - container.scrollTop;
    dom.classList.remove('grip-below');
    let g = grip?.getBoundingClientRect();
    const ruler = container.querySelector<HTMLElement>('.ruler')?.offsetHeight ?? 0;
    if (g?.height && g.top - origin < ruler) {
      dom.classList.add('grip-below');
      g = grip!.getBoundingClientRect();
    }
    const r = dom.getBoundingClientRect();
    return { top: (g?.height ? Math.min(r.top, g.top) : r.top) - origin, bottom: (g?.height ? Math.max(r.bottom, g.bottom) : r.bottom) - origin };
  }

  // --- Floating image wrap toolbar ---
  // Shown when a single image node is selected; positioned just above it.
  let imageUi = $state<{ visible: boolean; frame?: Span; top: number; left: number; wrap: WrapMode; inFront: boolean; wrapDist: unknown; alt: string }>({ visible: false, top: 0, left: 0, wrap: 'inline', inFront: false, wrapDist: null, alt: '' });

  function recomputeImageUi() {
    const ed = uiEditor;
    const container = paneScroller();
    const view = uiView();
    if (!ed || !container || !view) {
      if (imageUi.visible) imageUi = { ...imageUi, visible: false };
      return;
    }
    const sel = ed.state.selection;
    const dom = sel instanceof NodeSelection && sel.node.type.name === 'image' ? view.nodeDOM(sel.from) : null;
    if (!(dom instanceof HTMLElement)) {
      if (imageUi.visible) imageUi = { ...imageUi, visible: false };
      return;
    }
    barObjects.image = dom;
    const frame = frameSpan(dom, container);
    const r = dom.getBoundingClientRect();
    const cRect = container.getBoundingClientRect();
    imageUi = {
      visible: true,
      top: frame.top,
      frame,
      left: r.left - cRect.left - container.clientLeft + container.scrollLeft,
      wrap: ((sel as NodeSelection).node.attrs.wrap as WrapMode) || 'inline',
      inFront: (sel as NodeSelection).node.attrs.inFront === true,
      wrapDist: (sel as NodeSelection).node.attrs.wrapDist ?? null,
      alt: ((sel as NodeSelection).node.attrs.alt as string) ?? '',
    };
  }

  // --- Floating text-box toolbar ---
  // Shown when a text box is node-selected or the cursor is inside one; positioned
  // just above it. Hidden while the image toolbar shows (an image inside a box).
  let textBoxUi = $state<{
    visible: boolean; top: number; left: number; covers?: boolean; tab?: Spot; clear?: Span[]; frame?: Span;
    wrap: WrapMode; inFront: boolean; wrapAlign: string | null; shapeKind: ShapeKind; fillColor: string | null;
    strokeColor: string | null; strokeWidthPt: number; textVertical: boolean | 'up'; textVAlign: TextVAlign; wrapDist: unknown;
  }>({ visible: false, top: 0, left: 0, wrap: 'inline', inFront: false, wrapAlign: null, shapeKind: 'textbox', fillColor: '#FFFFFF', strokeColor: '#000000', strokeWidthPt: 1, textVertical: false, textVAlign: 'top', wrapDist: null });

  function recomputeTextBoxUi() {
    const ed = uiEditor;
    const container = paneScroller();
    const view = uiView();
    const found = ed && container && view && !imageUi.visible ? findTextBox(ed.state) : null;
    const dom = found ? view!.nodeDOM(found.pos) : null;
    if (!found || !(dom instanceof HTMLElement)) {
      if (textBoxUi.visible) textBoxUi = { ...textBoxUi, visible: false };
      return;
    }
    const frame = frameSpan(dom, container!);
    const r = dom.getBoundingClientRect();
    const cRect = container!.getBoundingClientRect();
    const a = found.node.attrs;
    let covers = false;
    if (!(ed!.state.selection instanceof NodeSelection)) try {
      boxBarH = document.querySelector('.tb-toolbar')?.getBoundingClientRect().height || boxBarH;
      const top = frame.top + cRect.top - container!.scrollTop, anchor = ed!.state.doc.resolve(found.pos);
      // Lines of its own paragraph above it, or the block before.
      covers = (anchor.parentOffset > 0 && coordsAt(view!, anchor.start()).top < top - 1)
        || contentInBand(view!, ed!.state.doc.resolve(anchor.before()), -1, top - boxBarH - 6);
    } catch { /* no layout yet */ }
    textBoxUi = {
      visible: true,
      covers,
      tab: covers ? tabSpot(dom, container!) : undefined,
      top: frame.top,
      frame,
      left: r.left - cRect.left - container!.clientLeft + container!.scrollLeft,
      clear: ed!.state.selection instanceof NodeSelection ? undefined : caretSpans(view!, container!).slice(-1),
      wrap: (a.wrap as WrapMode) || 'inline',
      inFront: a.inFront === true,
      wrapAlign: (a.wrapAlign as string | null) ?? null,
      shapeKind: (a.shapeKind as ShapeKind) || 'textbox',
      fillColor: (a.fillColor as string | null) ?? null,
      strokeColor: (a.strokeColor as string | null) ?? null,
      strokeWidthPt: (a.strokeWidthPt as number) ?? 1,
      textVertical: a.textVertical === 'up' ? 'up' : a.textVertical === true,
      textVAlign: (a.textVAlign as TextVAlign) || 'top',
      wrapDist: a.wrapDist ?? null,
    };
    barObjects.box = dom;
    if (covers) aimBar();
  }

  // Table page-break overlay: pageBreaks.ts reports (via pm-pagecount) where a continuous
  // table box crosses a page boundary, each as a band in doc px. Rendered in .band-layer
  // inside the scaled .paper — a mask hides borders in the margins, a stripe is the gap.
  type BandStyle = { top: number; left: number; width: number; height: number; lines: boolean };
  type GapStripeStyle = { top: number; left: number; width: number; height: number; background: string; sheets: string };
  let tableBandsDoc = $state<TableBreakBand[]>([]);
  let bandStyles = $state<BandStyle[]>([]);
  let gapStripeStyles = $state<GapStripeStyle[]>([]);

  function recomputeBands() {
    // The bands and the page boxes are both document px, so one pass serves both panes.
    const tiptap = (editor?.view.dom ?? null) as HTMLElement | null;
    if (!tiptap || tableBandsDoc.length === 0) {
      if (bandStyles.length) bandStyles = [];
      if (gapStripeStyles.length) gapStripeStyles = [];
      return;
    }
    // Everything below is in document px (relative to .tiptap's top). The .band-layer
    // lives inside the scaled .paper, so the transform applies the scaling — no `* z`.
    const border = 1; // 1px page-edge line, like the sheet's own border
    // Only in-cell breaks get the white mask + close/open lines; between-rows breaks
    // are capped by the rows' own cell borders, so a band there would double them.
    bandStyles = tableBandsDoc.filter((b) => !b.rowBreak).map((b) => {
      // The band spans the inter-page region (closeY through margin/gap/margin to the
      // next content-top), where pagination guarantees no content, so the mask can't eat
      // content. Matched to the table's content box (b.left/b.width) so the lines align.
      return { top: b.closeY, left: b.left, width: b.width, height: b.height, lines: b.lines };
    });
    // The dark page gap + its two edge lines at the surface bottom (closeY + marginBottom),
    // one element so there is no seam; painted after the bands so it overrides their fill.
    // Each edge line spans its own page: beside a landscape section the sheet is wider.
    gapStripeStyles = tableBandsDoc.map((b) => {
      const gapStart = b.closeY + b.marginBottom;
      const below = pageBoxes.findIndex((p) => p.top >= gapStart);
      const above = pageBoxes[below - 1] ?? pageBoxes[pageBoxes.length - 1];
      const next = pageBoxes[below] ?? above;
      const left = Math.min(above.left, next.left);
      const width = Math.max(above.left + above.width, next.left + next.width) - left;
      const line = (p: typeof above, y: string) =>
        `linear-gradient(var(--color-page-border), var(--color-page-border)) ${p.left - left}px ${y} / ${p.width}px ${border}px no-repeat`;
      return {
        top: gapStart - border,
        left,
        width,
        height: b.gap + 2 * border,
        background: `${line(above, '0')}, ${line(next, '100%')}, var(--color-bg)`,
        // Where each sheet's shadow falls in it, as it does in the bare gap (PageShadowLayer).
        sheets: `--above: ${above.left - left}px; --above-w: ${above.width}px; --below: ${next.left - left}px; --below-w: ${next.width}px`,
      };
    });
  }

  // Defer to the next frame so the DOM reflects the latest transaction /
  // pagination spacers before we measure (mirrors the page-break code).
  function scheduleTableUi() {
    cancelAnimationFrame(tableUiRaf);
    tableUiRaf = requestAnimationFrame(() => {
      barObjects = {};
      recomputeTableUi();
      recomputeImageUi();
      recomputeTextBoxUi();
      placeBars();
      recomputeBands();
    });
  }

  // Throttle the value actually written to the DOM to one update per animation frame,
  // so rapid slider events don't trigger 50+ layout/paint cycles per second.
  let appliedZoom = $state(untrack(() => zoom));

  // The scroller's footprint holds page + strip; .paper-scaler's `margin: 0 auto` then
  // centres the pair, so the page sits left of centre as it does in LibreOffice.
  let scaledCanvasWidth = $derived(scaledWidth + Math.round(reviewArea * appliedZoom / 100));
  // Both rulers, once the canvas is measured; a page grid draws neither.
  let vRuler = $derived(showRuler && !!scaledWidth && !pageless);
  // Draft view keeps the page's text width, and with it the horizontal ruler.
  let hRuler = $derived(showRuler && !!scaledWidth && viewMode !== 'web');
  // The horizontal ruler sits in the scroller's flow: the text below it keeps its place on screen.
  $effect(() => {
    void hRuler;
    untrack(() => { for (const view of [editor?.view, ...paneViews]) holdScrollAnchor(view); });
  });
  // Each pane scroller's client size.
  let paneWidths = $state<number[]>([]);
  let paneHeights = $state<number[]>([]);
  // Without pages each pane's sheet reaches at least the scroller's bottom padding, so a
  // short text sits on a full white sheet (document px, under the zoom).
  let pagelessFill = $state<number[]>([]);
  $effect(() => {
    const heights = [...paneHeights];
    const z = appliedZoom / 100;
    void hRuler;
    void viewMode;
    if (!pageless) return;
    untrack(() => {
      pagelessFill = heights.map((h, i) => {
        const scroller = scrollers[i];
        const scaler = papers[i]?.parentElement;
        if (!scroller || !scaler || !h) return 0;
        const pad = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
        return Math.max(0, Math.floor((h - scaler.offsetTop - pad) / z));
      });
    });
  });
  // Web view's sheet: the scroller's width less its padding and the balloons, at 100%.
  // On a phone it reaches both edges and gets narrow enough for any zoom.
  let phoneFlow = $derived(PHONE_VIEW && viewMode === 'web');
  let webWidth = $derived(Math.max(phoneFlow ? 160 : 320, Math.floor(((paneWidths[0] ?? 0) - (phoneFlow ? 0 : 32)) * 100 / appliedZoom - reviewArea)));
  // A new web width re-breaks the lines, so the tab stops measure again (tabStops.ts runs
  // on a forced recalc; the page pass itself has nothing to do).
  let webRecalcRaf = 0;
  $effect(() => {
    if (viewMode !== 'web') return;
    void webWidth;
    const ed = untrack(() => editor);
    if (!ed) return;
    cancelAnimationFrame(webRecalcRaf);
    webRecalcRaf = requestAnimationFrame(() => {
      ed.view.dispatch(ed.state.tr.setMeta('addToHistory', false).setMeta(FORCE_PAGE_RECALC, true));
    });
  });
  // Without pages the balloons stand beside one sheet as tall as the text.
  let flatBox = $derived({ top: 0, left: 0, width: viewMode === 'web' ? webWidth : paperWidth, height: Math.round(scaledHeight * 100 / appliedZoom) });

  let zoomRaf: number | null = null;

  $effect(() => {
    zoom; // track
    if (zoomRaf !== null) return;
    zoomRaf = requestAnimationFrame(() => {
      zoomRaf = null;
      appliedZoom = zoom; // pick up the latest value, not a captured snapshot
    });
  });

  // Ctrl+wheel — a touchpad two-finger zoom fires exactly this — zooms the document
  // instead of the browser. `wheel` on a plain element is non-passive, so the
  // preventDefault sticks. The pointer is the zoom anchor.
  function onWheel(e: WheelEvent, pane: number) {
    if (!e.ctrlKey || !onZoom) return;
    e.preventDefault();
    pendingAnchor = { x: e.clientX, y: e.clientY, pane };
    onZoom(zoom * wheelZoomFactor(e.deltaY, e.deltaMode));
  }

  // A two-finger pinch over the document zooms the document, not the whole app:
  // `touch-action` on `.editor` keeps the browser's own pinch-zoom off this area.
  // Scaled from the gesture's start, so rounding in clampZoom never accumulates.
  let pinchStart: { dist: number; zoom: number } | null = null;
  function onPinch(e: TouchEvent, pane: number) {
    if (e.touches.length !== 2 || !onZoom) {
      pinchStart = null;
      return;
    }
    const [a, b] = [e.touches[0], e.touches[1]];
    const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (!pinchStart || e.type === 'touchstart') {
      pinchStart = { dist, zoom };
      return;
    }
    pendingAnchor = { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, pane };
    onZoom(pinchStart.zoom * dist / pinchStart.dist);
  }

  // The point held fixed across a zoom change: the pointer for a wheel zoom, else
  // (slider, buttons, keyboard) the top of the viewport. One per pane — a split view
  // zooms both, and the pane the pointer is not in keeps its own top in place.
  let prevZoom = -1;
  let pendingAnchor: { x: number; y: number; pane: number } | null = null;
  type Anchor = { x: number; y: number; screenX: number; screenY: number };
  let pendingAnchorDoc: (Anchor | null)[] = [];

  $effect.pre(() => {
    const z = appliedZoom;
    // The scaled footprint drives the horizontal centering, so it has to reach the DOM
    // in the same flush as the transform — the post-effect measures against it.
    // Untracked so only a zoom change runs the anchor logic (onPageCount recomputes too).
    untrack(recomputeScaledSize);
    const wheel = pendingAnchor;
    pendingAnchor = null;
    if (prevZoom < 0 || z === prevZoom) {
      prevZoom = z;
      return;
    }
    const s = prevZoom / 100;
    prevZoom = z;
    // The grid scrolls as one canvas, so the anchor lives in canvas space: the
    // pointer for a wheel zoom, else the top of the viewport, like a single pane.
    if (multiPage) {
      const container = scrollers[0];
      if (!container || !canvasEl) { pendingAnchorDoc = []; return; }
      const editorRect = container.getBoundingClientRect();
      const canvasRect = canvasEl.getBoundingClientRect();
      const screenX = wheel ? wheel.x : canvasRect.left;
      const screenY = wheel ? wheel.y : editorRect.top;
      pendingAnchorDoc = [{
        x: (screenX - canvasRect.left) / s,
        y: (screenY - canvasRect.top) / s,
        screenX, screenY,
      }];
      return;
    }
    pendingAnchorDoc = Array.from({ length: paneCount }, (_, i) => i).map((i) => {
      const container = scrollers[i];
      const paper = papers[i];
      if (!container || !paper) return null;
      const editorRect = container.getBoundingClientRect();
      const paperRect = paper.getBoundingClientRect();
      const screenX = wheel && wheel.pane === i ? wheel.x : paperRect.left;
      const screenY = wheel && wheel.pane === i ? wheel.y : editorRect.top;
      return {
        x: (screenX - paperRect.left) / s,
        y: (screenY - paperRect.top) / s,
        screenX, screenY,
      };
    });
  });

  $effect(() => {
    appliedZoom; // track to fire after the pre-effect / DOM update
    // Zoom changes the table's rendered position — re-place the floating toolbar.
    scheduleTableUi();
    // Untracked: the scroll this writes comes back as a firstRow change, and an
    // effect that reads what its own scroll writes never stops.
    if (multiPage) {
      const anchor = pendingAnchorDoc[0];
      pendingAnchorDoc = [];
      const container = scrollers[0];
      if (anchor && container && canvasEl) {
        const z = appliedZoom / 100;
        const rect = canvasEl.getBoundingClientRect();
        container.scrollLeft += rect.left + anchor.x * z - anchor.screenX;
        container.scrollTop += rect.top + anchor.y * z - anchor.screenY;
        untrack(readFirstRow);
      }
      return;
    }
    const anchors = pendingAnchorDoc;
    pendingAnchorDoc = [];
    const s = appliedZoom / 100;
    for (const [i, anchor] of anchors.entries()) {
      const container = scrollers[i];
      const paper = papers[i];
      if (!anchor || !container || !paper) continue;
      const paperRect = paper.getBoundingClientRect();
      // Without horizontal overflow .paper-scaler stays centred and the scrollLeft write
      // is a no-op — the whole page is visible, so there is nothing to keep in view.
      container.scrollLeft += paperRect.left + anchor.x * s - anchor.screenX;
      container.scrollTop += paperRect.top + anchor.y * s - anchor.screenY;
    }
  });

  function updateCurrentPage() {
    // In the grid a view's own scroll position says nothing — the row at the top of
    // the canvas is the page being read. A caret move reports its own page instead.
    if (multiPage) {
      currentPage = Math.max(1, Math.min(numPages, firstRow * gridCols + 1));
      return;
    }
    const view = paneView();
    const container = paneScroller();
    const tiptap = (view?.dom ?? null) as HTMLElement | null;
    if (!tiptap || !container) return;

    const editorRect = container.getBoundingClientRect();
    const tiptapRect = tiptap.getBoundingClientRect();
    // getBoundingClientRect and coordsAtPos return zoomed viewport pixels;
    // divide by zoom factor to convert to document coordinates before comparing with the cycle.
    const zoomFactor = appliedZoom / 100;
    if (editor && view) {
      try {
        const coords = coordsAt(view, editor.state.selection.head);
        const cursorMidY = (coords.top + coords.bottom) / 2;
        caretPage = draftPageAt(view, editor.state.selection.head) ?? pageAtY((cursorMidY - tiptapRect.top) / zoomFactor);
        if (cursorMidY >= editorRect.top && cursorMidY <= editorRect.bottom) {
          currentPage = caretPage;
          return;
        }
      } catch {
        // coordsAtPos can fail during editor teardown — fall through
      }
    }

    const visibleTopInDoc = (editorRect.top - tiptapRect.top) / zoomFactor;
    const atTop = viewMode === 'draft' ? view?.posAtCoords({ left: tiptapRect.left + tiptapRect.width / 2, top: Math.max(editorRect.top, tiptapRect.top) + 1 }) : null;
    currentPage = (view && atTop ? draftPageAt(view, atTop.pos) : null) ?? pageAtY(visibleTopInDoc);
  }
  // Draft view has no page boxes: a position is on the page the last start before it opens.
  function draftPageAt(view: EditorView, pos: number): number | null {
    if (viewMode !== 'draft') return null;
    const st = pageBreakKey.getState(view.state);
    let page = 1;
    st?.draftStarts.forEach((s, i) => { if (s <= pos) page = st.draftPages[i] ?? page + 1; });
    return Math.min(page, Math.max(1, numPages));
  }

  function onPageCount(e: Event) {
    // Still the reaches this layout was measured with: its own answer follows below.
    meetReaches();
    const detail = (e as CustomEvent<{ numPages: number; docHeight?: number; tableBreakBands?: TableBreakBand[]; sectionStartPages?: number[]; sharedStarts?: number[]; blankPages?: number[] }>).detail;
    numPages = detail.numPages;
    if (typeof detail.docHeight === 'number') docHeightDoc = detail.docHeight;
    tableBandsDoc = detail.tableBreakBands ?? [];
    sectionStartPages = detail.sectionStartPages ?? [];
    const shared = detail.sharedStarts ?? [];
    if (shared.join() !== sharedStarts.join()) sharedStarts = shared;
    const blank = detail.blankPages ?? [];
    if (blank.join() !== blankPages.join()) blankPages = blank;
    refreshChapterStarts();
    if (heldReach.size && reachHold.check(editCount(), everyReach, waitingHeading)) heldReach = reachHold.pages;
    // The document height changed → resize the scaled scroll footprint.
    recomputeScaledSize();
    updateCurrentPage();
    // A new layout can move the caret onto another page with no selection change; the grid
    // follows only if the reader has not scrolled since it last did, or a late pass undid it.
    if (multiPage && gridFocused()) scheduleCaretPage(false);
    // Pagination spacers can shift a table's position — re-place the toolbar/bands.
    scheduleTableUi();
  }

  // The size a picture goes in at, at the caret; null where the browser cannot decode it.
  async function fittedSize(src: string): Promise<{ width: number; height: number } | null> {
    const own = await pictureSize(src);
    return own && editor ? fitPicture(editor, own.width, own.height) : own;
  }

  function pictureSize(src: string): Promise<{ width: number; height: number } | null> {
    return new Promise((resolve) => {
      const probe = document.createElement('img');
      probe.onload = () => resolve({ width: probe.naturalWidth || 1, height: probe.naturalHeight || 1 });
      probe.onerror = () => resolve(null);
      probe.src = src;
    });
  }

  // A pagination pass measures the DOM the previous one changed, so a freshly opened
  // document re-flows a few times before it holds still (a columns chain the longest).
  // The reader gets the page it settles on, not the search for it.
  const SETTLE_CAP_MS = 1500;
  let settling = $state(true);
  let settleRaf = 0;

  // The document height pagination derives, plus a bounded sample of block placements
  // — reading all of them each frame starves the very layout this waits for on a long
  // document, and a reflow that moves nothing in SETTLE_SAMPLES places moves nothing.
  const SETTLE_SAMPLES = 48;

  function layoutSignature(): string {
    // The pane that paginates; a split pane only renders what this one settles on.
    const tip = (editor?.view.dom ?? null) as HTMLElement | null;
    if (!tip) return '';
    const kids = tip.children;
    let sig = `${tip.style.minHeight}|${kids.length}`;
    const stride = Math.max(1, Math.ceil(kids.length / SETTLE_SAMPLES));
    for (let i = 0; i < kids.length; i += stride) {
      const child = kids[i] as HTMLElement;
      sig += `|${child.offsetTop}:${child.offsetHeight}`;
    }
    return sig;
  }

  function waitForSettled(): void {
    cancelAnimationFrame(settleRaf);
    settling = true;
    const deadline = performance.now() + SETTLE_CAP_MS;
    let last = '';
    let stable = 0;
    const tick = () => {
      const sig = layoutSignature();
      stable = sig && sig === last ? stable + 1 : 0;
      last = sig;
      // Two repeats, so a pass that only re-dispatches decorations doesn't count.
      if (stable >= 2 || performance.now() > deadline) {
        settling = false;
        return;
      }
      settleRaf = requestAnimationFrame(tick);
    };
    settleRaf = requestAnimationFrame(tick);
  }

  // Re-arms on every document the app loads (mount included), never on an edit.
  $effect(() => {
    documentEpoch;
    waitForSettled();
  });

  // The placeholder is a decoration, redrawn only by a view update; the UI language
  // switching is not one, so give it a push.
  $effect(() => {
    t();
    editor?.view.updateState(editor.view.state);
  });

  onMount(async () => {
    // Start with empty history lists — loaded content is not an undoable edit.
    resetHistoryLog();
    // Awaited: the document's pictures live in IndexedDB, and the editor is built
    // from the whole document or the first pagination pass measures the wrong one.
    let saved = await loadDocument(onDocumentLost);
    if (saved) {
      const read = await readableDocument(saved, getSchema(extensions));
      // Nothing of it is readable: the flag still stands, so the next start asks again.
      if (!read) { location.reload(); return; }
      saved = read;
    }
    // Built on first copy: the serializer needs the schema the editor is about to make.
    let clipboardSerializer: DOMSerializer | null = null;
    const clipboardHtml = { serializeFragment: (...args: Parameters<DOMSerializer['serializeFragment']>) =>
      (clipboardSerializer ??= selfContainedSerializer(boxClipboardSerializer(editor!.schema), () => editor?.view.dom ?? null)).serializeFragment(...args),
    } as DOMSerializer;

    editor = new Editor({
      element: hosts[0],
      extensions: [...extensions, SectionMerge.configure({
        onOpened: (sections) => onSectionsOpened?.(sections) ?? [],
        onRemoved: (gone) => onSectionsRemoved?.(gone) ?? [],
        onMoved: (parts, count, join) => onSectionsMoved?.(parts, count, join) ?? { steps: [], joined: [] },
      })],
      content: saved || undefined,
      // Nothing listens for TipTap's delete events, and computing them is quadratic in a
      // transaction's steps: seconds after a format change across a long document.
      enableCoreExtensions: { delete: false },
      editorProps: {
        // Our SpellCheck extension draws squiggles; turn off the browser's so
        // they don't double up.
        attributes: { spellcheck: 'false' },
        handleScrollToSelection: (view) => multiPage || (paneCount > 1 && activePane !== 0) || revealLineEnd(view),
        // The sticky ruler covers the scroller's top: a caret brought back stays below it.
        scrollMargin: scrollMarginBelowBar(() => scrollers[activePane]),
        // A caret under the bar is out of sight too.
        scrollThreshold: { get top() { return stickyCover(scrollers[activePane]); }, right: 0, bottom: 0, left: 0 },
        // Copied onto every pane's view with the rest of these props.
        handleKeyDown: (view, event) => multiPage && !hfActive && (event.key === 'PageDown' || event.key === 'PageUp')
          && !event.altKey && !event.ctrlKey && !event.metaKey && gridPageStep(view, event.key === 'PageDown' ? 1 : -1, event.shiftKey),
        // Ctrl/Cmd+click opens a hyperlink (a plain click just places the cursor).
        handleClick: (view, _pos, event) => {
          if (!(event.metaKey || event.ctrlKey)) return false;
          const a = (event.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
          const href = a?.getAttribute('href');
          if (!href) return false;
          // An internal href targets a bookmark in this document, not a URL.
          if (href.startsWith('#')) {
            goToTarget(view, href);
            return true;
          }
          window.open(href, '_blank', 'noopener,noreferrer');
          return true;
        },
        handleDOMEvents: {
          mousedown: readClickCaret,
          ...pictureEvents(() => editor),
        },
        // The direct prop wins over every plugin's, so the fitting fixes run here.
        transformPastedHTML: (html) => localPastedHtml(html, { view: () => editor?.view ?? null, fit: (src) => fittedSize(src), room: () => (editor ? fitPicture(editor, 1e5, 1).width : 0) }),
        transformPasted: (raw, view) => fitPastedSlice(raw, view.state),
        transformCopied: (slice) => copiedWithoutSquares(slice),
        // Other applications get real lists and tables with resolved fonts and colours, and
        // plain text with list markers and tab-separated cells (`export/textExport.ts`).
        clipboardSerializer: clipboardHtml,
        clipboardTextSerializer: (slice) => plainText(slice.content),
      },
      onTransaction: ({ editor: e, transaction }) => {
        // Deferred: a blur tr arrives synchronously when a pane-layout switch tears
        // down the focused DOM — inside Svelte's flush, where a $state write throws.
        queueMicrotask(() => tick++);
        // The other pane shows the same state, decorations included.
        paneViews.forEach((view, i) => {
          if (!view) return;
          if (multiPage && i !== activePane && !view.hasFocus()) stalePanes.add(i);
          else view.updateState(e.state);
        });
        if (stalePanes.size) {
          staleSince ??= performance.now();
          clearTimeout(staleTimer);
          const left = staleSince + PANE_CATCH_UP_MAX_MS - performance.now();
          staleTimer = setTimeout(flushPanes, Math.max(0, Math.min(PANE_CATCH_UP_MS, left)));
        }
        // Mirror this transaction into the labelled undo/redo log for the toolbar's
        // history dropdowns. e.state is the POST-transaction state, so the history
        // depths recordTransaction reads already reflect this transaction.
        recordTransaction(e.state, transaction);
        if (transaction.getMeta(DOCUMENT_OPENED)) untouched = true;
        else if (transaction.selectionSet) untouched = false;
        // Covers both doc and selection changes (entering/leaving a table,
        // adding/removing rows or columns).
        scheduleTableUi();
      },
      onSelectionUpdate: () => {
        // TipTap auto-scrolls the cursor into view before firing this, so the page it
        // lands on needs no visibility check of its own.
        scheduleCaretPage();
      },
      onUpdate: ({ editor: e, transaction }) => {
        // A fetched picture whose place an undo took away lands once a redo brings it back.
        fillPastedPictures(e.view);
        saveDocument(() => docWithoutDefaults(e.state.doc));
        const ui = transaction.getMeta('uiEvent');
      },
      onFocus: () => {
        // Clicking back into the body ends header/footer editing.
        hfActive = null;
      },
    });

    // A restored document's grey squares lost the fetch they waited for with the last page.
    dropOrphanPictures(editor.view);
    // On the view's own DOM, not hosts[0]: switching the pane layout replaces the
    // host element, and a listener there would go down with it.
    editor.view.dom.addEventListener('pm-pagecount', onPageCount);
    for (const type of ['pointerdown', 'keydown', 'beforeinput']) editor.view.dom.addEventListener(type, touched);
    // Development switch for the undo a shared session uses (src/lib/editor/undoYjs.ts);
    // `yjs-join` only loads it, for tests/collab/undo.mjs to join another client's doc.
    const undoMode = import.meta.env.DEV ? new URLSearchParams(location.search).get('undo') : null;
    if (undoMode === 'yjs' || undoMode === 'yjs-join') {
      const ed = editor;
      import('../editor/undoYjs').then((m) => {
        const w = window as unknown as { __undoYjs: typeof m; __yjsUndo?: unknown };
        w.__undoYjs = m;
        if (undoMode === 'yjs') w.__yjsUndo = m.attachYjsUndo(ed);
      });
    }
    document.fonts?.addEventListener('loadingdone', repaginateOnFontLoad);
    document.fonts?.ready.then(repaginateOnFontLoad);
    // Seed the scaled footprint before the first paint (so the page is centered, not
    // briefly left-aligned), then refine it once layout settles. The pageBreaks plugin
    // also fires pm-pagecount shortly after with the precise document height.
    recomputeScaledSize();
    requestAnimationFrame(recomputeScaledSize);
    // Two frames in: the first pagination pass has run and painted. A document that
    // hangs or throws on the way here leaves the boot flag set and is skipped next load.
    requestAnimationFrame(() => requestAnimationFrame(markDocumentLoaded));
    // Put away before that it draws no frame, but one that still answers does not hang.
    if (document.hidden) setTimeout(markDocumentLoaded);
    else document.addEventListener('visibilitychange', markDocumentLoaded, { once: true });
    // The start screen (utils/splash.ts) gives way at the same moment, or unseen without frames.
    dismissSplash();
    // The empty page asks to start typing, so it has the keys at once; a touch screen would
    // open its keyboard, and an embedding page keeps its own focus.
    // The paper turns visible, and so focusable, only once `editor` has reached the page.
    flushSync();
    if (editor.isEmpty && !embedded && !coarse.current && document.activeElement === document.body) focusInPlace(editor.view);
  });

  function onEditorScroll(pane: number) {
    if (multiPage) readFirstRow();
    // The grid's one scroller carries every cell, whichever of them is being worked in.
    if (multiPage || pane === activePane) updateCurrentPage();
    scheduleTableUi();
    if (linkTip) linkTip = null;
  }

  // --- The page grid ---
  // Rows of `gridCols` pages, filled left to right, scrolling as one canvas. A cell
  // is a window of exactly one page: pane index = slot * gridCols + column, and the
  // slots take turns being the upper row, so a scroll only re-aims the views.
  let gridRows = $derived(Math.ceil(Math.max(1, numPages) / gridCols));
  let firstRow = $state(0);
  let canvasEl = $state<HTMLDivElement | null>(null);
  const rowOfSlot = (slot: number) => firstRow + (((slot - firstRow) % gridSlots) + gridSlots) % gridSlots;
  const pageOfPane = (pane: number) => rowOfSlot(Math.floor(pane / gridCols)) * gridCols + (pane % gridCols) + 1;
  let cells = $derived(
    !multiPage ? [] : Array.from({ length: paneCount }, (_, pane) => {
      const z = appliedZoom / 100;
      const page = pageOfPane(pane);
      const box = pageBoxes[page - 1];
      // Whole pixels: a cell clipped at a fractional edge leaves its old edge painted
      // beside the canvas when a zoom step moves it (Chromium).
      return {
        pane, page, live: page <= numPages,
        left: Math.round((pane % gridCols) * pageStride * z),
        // A slot past the last row is empty and stays on it: below the canvas it would
        // lengthen the scroll by a row with no page in it.
        top: Math.round(Math.min(rowOfSlot(Math.floor(pane / gridCols)), gridRows - 1) * firstCycle * z),
        width: Math.round((box?.width ?? paperWidth) * z),
        height: Math.round((box?.height ?? firstCycle - PAGE_GAP) * z),
        // Where the document sits inside the cell: its own page box, at the top left.
        paperTop: -(box?.top ?? 0) * z,
        paperLeft: -(box?.left ?? 0) * z,
      };
    }),
  );

  // Scroll position of the canvas top, with the floating toolbar's overlay left free:
  // a row scrolled to the scroller's own top would sit behind the island.
  function gridOrigin(el: HTMLElement): number {
    return (canvasEl?.offsetTop ?? 0) - toolbarOverlay(el);
  }

  // Inherited from the app shell, which is where the floating chrome measures itself.
  const toolbarOverlay = (el: HTMLElement) =>
    parseFloat(getComputedStyle(el).getPropertyValue('--toolbar-overlay-h')) || 0;

  function readFirstRow() {
    const el = scrollers[0];
    if (!el || !canvasEl) return;
    // A scroll written for a row lands a fraction of a pixel short of it, so a whole
    // page of slack decides nothing here but the row a boundary belongs to.
    const top = (el.scrollTop - gridOrigin(el)) / (appliedZoom / 100) + 1;
    firstRow = Math.max(0, Math.min(gridRows - 1, Math.floor(top / firstCycle)));
  }

  // Scrolls the grid so `page`'s row is the top one — what a caret leaving the screen
  // and a jump from elsewhere in the app both need.
  function scrollGridToPage(page: number) {
    const el = scrollers[0];
    if (!el || !canvasEl) return;
    const row = Math.max(0, Math.min(gridRows - 1, Math.floor((Math.max(1, page) - 1) / gridCols)));
    // Read back rather than awaited from the scroll event: the caller looks the cells up
    // in the same tick, and a write the scroller clamps to where it was fires no event.
    flushSync();
    el.scrollTop = gridOrigin(el) + row * firstCycle * (appliedZoom / 100);
    readFirstRow();
  }

  // The navigator's page thumbnails: the caret to the page's first block and that page's
  // top to the top of the scroller, as a click on a page in either word processor does.
  export function showPage(page: number) {
    if (viewMode === 'draft') return showDraftPage(page);
    const view = editor?.view;
    const box = pageBoxes[page - 1];
    const el = scrollers[0];
    const paper = papers[0];
    if (!view || !box || !el || !paper) return;
    if (multiPage) scrollGridToPage(page);
    const block = pageStartBlock(paper, box.top, box.top + box.height);
    if (block) {
      const pos = view.posAtDOM(block, 0);
      view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(pos))));
    }
    view.focus();
    if (multiPage) return;
    const z = appliedZoom / 100;
    el.scrollTop += paper.getBoundingClientRect().top + box.top * z - el.getBoundingClientRect().top - toolbarOverlay(el);
  }

  // Draft view: the caret to the page's start (a blank page's, the next start), its dotted
  // or labelled line at the window's top.
  function showDraftPage(page: number) {
    const view = editor?.view;
    const el = scrollers[0];
    if (!view || !el) return;
    const st = pageBreakKey.getState(view.state);
    const i = st?.draftPages.findIndex((p) => p >= page) ?? -1;
    const at = page > 1 && st && i >= 0 ? st.draftStarts[i] : null;
    const startAt = view.state.doc.resolve(Math.min(at ?? 0, view.state.doc.content.size));
    const sel = at === null ? Selection.atStart(view.state.doc) : startAt.parent.inlineContent ? TextSelection.create(view.state.doc, startAt.pos) : Selection.near(startAt);
    view.dispatch(view.state.tr.setSelection(sel));
    view.focus();
    if (at === null) { el.scrollTop = 0; return; }
    let top = coordsAt(view, sel.head, 1).top;
    // A break the document asks for: its labelled line stands before the block.
    const mark = startAt.parent.inlineContent ? null : view.nodeDOM(startAt.pos)?.previousSibling;
    if (mark instanceof HTMLElement && mark.classList.contains('pb-draft-mark')) top = mark.getBoundingClientRect().top;
    el.scrollTop += top - el.getBoundingClientRect().top - toolbarOverlay(el) - 8;
  }

  // Where the caret is drawn: a position at a wrap is also the next line's start, a page
  // away where that line was pushed on. Measured in the text, since a range between
  // elements measures the page-break spacer beside it; an empty note, as its element.
  function caretCoords(view: EditorView): { top: number; bottom: number; left: number } {
    const sel = view.dom.ownerDocument.getSelection();
    let node = sel?.focusNode ?? null;
    let offset = sel?.focusOffset ?? 0;
    if (!node || !view.hasFocus() || !view.dom.contains(node)) return coordsAt(view, view.state.selection.head);
    const widget = (n: Node | undefined) => n instanceof HTMLElement && n.contentEditable === 'false';
    while (node.nodeType === Node.ELEMENT_NODE && node.childNodes.length) {
      const kids: NodeListOf<ChildNode> = node.childNodes;
      const after = offset < kids.length && !(offset > 0 && widget(kids[offset]) && !widget(kids[offset - 1]));
      node = after ? kids[offset] : kids[Math.min(offset, kids.length) - 1];
      offset = after ? 0 : node.nodeType === Node.TEXT_NODE ? (node as Text).length : node.childNodes.length;
    }
    const range = view.dom.ownerDocument.createRange();
    range.setStart(node, offset);
    const rect = range.getClientRects()[0];
    if (rect && (rect.top || rect.bottom)) return rect;
    // WebKit has no rect at the end of right-to-left text: the character beside it has.
    const beside = node instanceof Text ? caretBeside(node, offset, true) ?? caretBeside(node, offset, false) : null;
    if (beside) return beside;
    const el = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
    return el?.getBoundingClientRect() ?? coordsAt(view, view.state.selection.head);
  }

  // The page the caret sits on, read one task later: called straight from the selection
  // it would lay the whole document out before anything is painted — half a second on a
  // 460-page file, thrown away by the writes of the load that follow it.
  let caretPageTask: ReturnType<typeof setTimeout> | null = null;
  let caretPageScrolls = false;
  // Where the last follow left the scroller; NaN until one has.
  let followedAt = { top: NaN, left: NaN };
  function scheduleCaretPage(scroll = true): void {
    caretPageScrolls ||= scroll;
    if (caretPageTask !== null) return;
    caretPageTask = setTimeout(() => {
      caretPageTask = null;
      const el = scrollers[0];
      const scrolls = caretPageScrolls || (!!el && Math.abs(el.scrollTop - followedAt.top) < 1 && Math.abs(el.scrollLeft - followedAt.left) < 1);
      caretPageScrolls = false;
      if (!editor || editor.isDestroyed) return;
      const view = paneView() ?? editor.view;
      const tiptap = view.dom as HTMLElement | null;
      if (!tiptap) return;
      try {
        // Arrow keys move the DOM caret before the state reads it in; read it in now, or
        // the pane switch below puts the caret back where the state still has it.
        (view as unknown as { domObserver: { flush(): void } }).domObserver.flush();
        const coords = caretCoords(view);
        const cursorInDoc = ((coords.top + coords.bottom) / 2 - tiptap.getBoundingClientRect().top) / (appliedZoom / 100);
        currentPage = caretPage = draftPageAt(view, view.state.selection.head) ?? pageAtY(cursorInDoc);
        followCaret(currentPage, onPaper(coords), scrolls);
        if (scrolls && el) followedAt = { top: el.scrollTop, left: el.scrollLeft };
      } catch { /* ignore */ }
    }, 0);
  }

  // The caret is drawn by whichever view holds the focus, so it has to be the one
  // whose cell shows the caret's page — otherwise it blinks on a clipped page.
  function followCaret(page: number, caret: { top: number; bottom: number; left: number }, scroll = true) {
    if (!multiPage || hfActive) return;
    if (scroll) showRowOf(page);
    const focused = gridFocused();
    if (focused && scroll) revealInGrid(page, caret);
    const pane = cells.find((c) => c.page === page)?.pane;
    if (!focused || pane === undefined || pane === activePane) return;
    activePane = pane;
    flushPane(pane);
    viewOf(pane)?.focus();
  }

  // Viewport coordinates as document px on the active pane's paper.
  function onPaper(r: { top: number; bottom: number; left: number }) {
    const origin = (papers[activePane] ?? paneView()?.dom)?.getBoundingClientRect();
    const z = appliedZoom / 100;
    return { top: (r.top - (origin?.top ?? 0)) / z, bottom: (r.bottom - (origin?.top ?? 0)) / z, left: (r.left - (origin?.left ?? 0)) / z };
  }

  // Scrolls to `page`'s row unless it is one of those on screen — the slots rotate,
  // so pane 0 is not reliably the first of them.
  function showRowOf(page: number) {
    const top = firstRow * gridCols + 1;
    if (page < top || page >= top + gridSlots * gridCols) scrollGridToPage(page);
  }

  const gridFocused = () => paneViews.some((v) => v?.hasFocus()) || !!editor?.view.hasFocus();

  // Neither ProseMirror nor the browser can scroll the caret into view here: the view
  // drawing it may be one whose cell clips that page away. So the grid scrolls to the
  // caret's place in its own page's cell (`caret` in document px of that page's paper).
  function revealInGrid(page: number, caret: { top: number; bottom: number; left: number }) {
    const el = scrollers[0];
    const box = pageBoxes[page - 1];
    if (!el || !canvasEl || !box) return;
    const z = appliedZoom / 100;
    const pad = 20;
    const row = Math.floor((page - 1) / gridCols);
    const y = (d: number) => canvasEl!.offsetTop + (row * firstCycle + d - box.top) * z;
    const x = canvasEl.offsetLeft + (((page - 1) % gridCols) * pageStride + caret.left - box.left) * z;
    const overlay = toolbarOverlay(el);
    if (y(caret.top) < el.scrollTop + overlay) el.scrollTop = y(caret.top) - overlay - pad;
    else if (y(caret.bottom) > el.scrollTop + el.clientHeight) el.scrollTop = y(caret.bottom) - el.clientHeight + pad;
    if (x < el.scrollLeft) el.scrollLeft = x - pad;
    else if (x > el.scrollLeft + el.clientWidth) el.scrollLeft = x - el.clientWidth + pad;
    // The cells re-aim on the scroll event; the caller picks a cell by page right now.
    readFirstRow();
    flushSync();
  }

  // The browser pages a caret through the focused view, which clips every page but its
  // cell's own, so the grid pages itself: the caret keeps its place on the page before
  // or after, found in the cell that shows that page.
  function gridPageStep(view: EditorView, dir: 1 | -1, extend: boolean): boolean {
    const z = appliedZoom / 100;
    const caret = onPaper(caretCoords(view));
    const from = pageBoxes.findIndex((b) => caret.top < b.top + b.height + PAGE_GAP) + 1 || numPages;
    const to = from + dir;
    const { doc } = view.state;
    let head: number | null;
    if (to < 1 || to > numPages) {
      head = (dir > 0 ? Selection.atEnd(doc) : Selection.atStart(doc)).head;
    } else {
      const a = pageBoxes[from - 1], b = pageBoxes[to - 1];
      const shifted = { top: caret.top - a.top + b.top, bottom: caret.bottom - a.top + b.top, left: caret.left - a.left + b.left };
      showRowOf(to);
      revealInGrid(to, shifted);
      const cell = cells.find((c) => c.page === to);
      const target = cell && viewOf(cell.pane);
      const box = cell && papers[cell.pane]?.getBoundingClientRect();
      head = target && box
        ? target.posAtCoords({ left: box.left + shifted.left * z, top: box.top + (shifted.top + shifted.bottom) / 2 * z })?.pos ?? null
        : null;
    }
    if (head === null) return true;
    const at = doc.resolve(head);
    view.dispatch(view.state.tr.setSelection(extend
      ? TextSelection.between(doc.resolve(view.state.selection.anchor), at)
      : Selection.near(at)));
    return true;
  }

  // The page states its direction either way: the interface's (<html dir>) is not its own.
  // In markup Svelte would rewrite `dir` with the element's other attributes, and Chrome
  // rebuilds the whole view's layout tree for that; set on change only.
  function pageDir(node: HTMLElement, rtl: boolean) {
    const set = (on: boolean) => node.setAttribute('dir', on ? 'rtl' : 'ltr');
    set(rtl);
    return { update: set };
  }

  // A pane's own listeners. `scroll` does not bubble and `mouseover` needs no a11y
  // handler pair on a scroll container, so both are attached here rather than in markup.
  function paneEvents(node: HTMLElement, pane: number) {
    const scroll = () => onEditorScroll(pane);
    const over = (e: MouseEvent) => onEditorPointerOver(e, pane);
    const pinch = (e: TouchEvent) => onPinch(e, pane);
    node.addEventListener('scroll', scroll);
    node.addEventListener('mouseover', over);
    node.addEventListener('mouseout', onEditorPointerOut);
    node.addEventListener('touchstart', pinch, { passive: true });
    node.addEventListener('touchmove', pinch, { passive: true });
    return {
      destroy() {
        node.removeEventListener('scroll', scroll);
        node.removeEventListener('mouseover', over);
        node.removeEventListener('mouseout', onEditorPointerOut);
        node.removeEventListener('touchstart', pinch);
        node.removeEventListener('touchmove', pinch);
      },
    };
  }

  // The editor is built into pane 0's host once, and switching the pane layout replaces
  // that element — so its view moves to the new host rather than being rebuilt.
  $effect(() => {
    const host = hosts[0];
    const view = editor?.view;
    if (host && view && view.dom.parentElement !== host) host.appendChild(view.dom);
  });

  // --- Extra panes: more live views of the same state (Word's View ▸ Split, and
  // the page columns). Every pane is the same width, so the pagination the first one
  // measures is the layout of all; only its decorations reach here (isSplitPane).
  $effect(() => {
    const ed = editor;
    const mounted = extraPanes.filter((i) => hosts[i]);
    if (!ed || !mounted.length) return;
    // Untracked: a plugin view may dispatch while it is built, and the editor's
    // onTransaction reads paneViews, which this effect writes.
    const made = untrack(() => mounted.map((i) => {
      const view = new EditorView(hosts[i], {
        ...ed.view.props,
        state: ed.state,
        // A pane shows the document, it does not measure one: a plugin deriving state
        // from its own viewport (the placeholder's does) would otherwise fight every
        // other pane over that state, one transaction each, forever.
        dispatchTransaction: (tr) => {
          // One from a state the pane has not caught up to maps old positions onto the doc.
          if (tr.before !== ed.state.doc) return;
          if (tr.docChanged || tr.selectionSet || tr.storedMarksSet) ed.view.dispatch(tr);
        },
        // Each pane keeps the place it was scrolled to: a caret move belongs to the pane
        // being worked in, and without this every keystroke drags the others along.
        handleScrollToSelection: (view) => multiPage || activePane !== i || revealLineEnd(view),
      });
      // What TipTap puts on its own view: the class every editor style is written against,
      // and the back-reference its node views look the editor up through.
      view.dom.classList.add('tiptap');
      (view.dom as HTMLElement & { editor?: Editor }).editor = ed;
      paneViews[i] = view;
      return view;
    }));
    return () => {
      clearTimeout(staleTimer);
      staleSince = undefined;
      stalePanes.clear();
      for (const i of mounted) paneViews[i] = null;
      for (const view of made) view.destroy();
    };
  });

  // The page slots are a min-height the pagination pass writes on its own view's DOM.
  $effect(() => {
    if (!docHeightDoc) return;
    for (const view of paneViews) if (view) view.dom.style.minHeight = `${docHeightDoc}px`;
  });

  // A ribbon command focuses the editor's own view, which is pane 0 — but the caret
  // belongs to the pane being worked in, so hand the focus back. A click on a pane sets
  // activePane first (pointerdown precedes focus), so it is never bounced away.
  function onPaneFocus(pane: number) {
    if (pane === activePane || hfActive) return;
    viewOf(activePane)?.focus();
  }

  $effect(() => {
    if (activePane >= paneCount) activePane = 0;
  });

  // A grid is only a grid at a zoom where a whole row of pages fits it, so switching
  // the count fits it, as both word processors re-zoom for this view. A later
  // resize does not: from then on the reader's own zoom stands.
  let fittedColumns = 0;
  $effect(() => {
    const n = multiPage ? gridCols : 0;
    if (n === fittedColumns) return;
    if (!n) {
      fittedColumns = 0;
      return;
    }
    const box = panesEl, pane = scrollers[0];
    if (!box || !pane || !onZoom) return;
    const pad = (side: string) => parseFloat(getComputedStyle(pane).getPropertyValue(`padding-${side}`)) || 0;
    fittedColumns = n;
    onZoom(fitPagesZoom(
      { width: pane.clientWidth - pad('left') - pad('right'), height: box.clientHeight - pad('top') },
      { width: pageStride, cycle: firstCycle },
      n,
    ));
  });

  // Page width and whole page re-fit on every resize of the page area while they are on.
  let fitArea = $state(0);
  $effect(() => {
    const box = panesEl;
    if (!box) return;
    const ro = new ResizeObserver(() => (fitArea = box.clientWidth * 10000 + box.clientHeight));
    ro.observe(box);
    return () => ro.disconnect();
  });
  // A phone's keyboard or turning it leaves the floating bars another pane to stand in.
  $effect(() => {
    if (fitArea) scheduleTableUi();
  });
  $effect(() => {
    const pane = scrollers[0];
    if (zoomFit === 'none' || multiPage || !pane || !onFitZoom || !fitArea) return;
    const pad = (side: string) => parseFloat(getComputedStyle(pane).getPropertyValue(`padding-${side}`)) || 0;
    // The vertical ruler's room is in the padding (`.with-vruler`).
    const width = (pane.clientWidth - pad('left') - pad('right')) / paperWidth;
    // offsetHeight: a sideways scrollbar of the zoom before goes with the fit.
    const height = (pane.offsetHeight - pad('top') - pad('bottom') / 2) / (firstCycle - PAGE_GAP);
    untrack(() => onFitZoom(clampZoom(Math.floor((zoomFit === 'pageWidth' ? width : Math.min(width, height)) * 100))));
  });

  // Where the divider sits, in percent of the pane area (both word processors drag one).
  let splitRatio = $state(50);
  let panesEl: HTMLDivElement;

  // A pane about to go gives up the focus first: removed with it, its blur would dispatch
  // while Svelte draws, where no state may be set.
  let shownPanes = { grid: false, count: 1 };
  $effect.pre(() => {
    const was = shownPanes;
    shownPanes = { grid: multiPage, count: paneCount };
    untrack(() => {
      const focused = document.activeElement;
      if ((was.grid !== multiPage || (paneCount < was.count && activePane >= paneCount))
        && focused instanceof HTMLElement && panesEl?.contains(focused)) focused.blur();
    });
  });

  function onSplitDrag(e: PointerEvent) {
    const handle = e.currentTarget as HTMLElement;
    const rect = panesEl.getBoundingClientRect();
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      splitRatio = Math.min(85, Math.max(15, ((ev.clientY - rect.top) / rect.height) * 100));
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  }

  const coarse = new MediaQuery('(pointer: coarse)');

  // The keyboard of a phone opens after the tap that placed the caret, and takes its line away;
  // so it does with the field of a dialog, a menu or a side pane, which gets shorter by it.
  onMount(() => watchKeyboard(() => {
    const view = uiView();
    if (view?.hasFocus()) requestAnimationFrame(() => showCaret(view));
    else requestAnimationFrame(() => {
      const field = document.activeElement;
      if (field?.matches('input, textarea, [contenteditable]')) field.scrollIntoView({ block: 'nearest' });
    });
  }));

  onDestroy(() => {
    cancelAnimationFrame(settleRaf);
    if (zoomRaf !== null) cancelAnimationFrame(zoomRaf);
    cancelAnimationFrame(marginRecalcRaf);
    cancelAnimationFrame(marksRecalcRaf);
    cancelAnimationFrame(tableUiRaf);
    clearTimeout(aimTimer);
    editor?.view.dom.removeEventListener('pm-pagecount', onPageCount);
    editor?.destroy();
    resetHistoryLog();
    document.fonts?.removeEventListener('loadingdone', repaginateOnFontLoad);
  });

  // A closing dialog gives the text its focus back with the browser's old selection; one that
  // moved beneath the dialog (another person's edit) is drawn again before the next key.
  function redrawSelection(e: Event) {
    const el = document.activeElement;
    if (e.target instanceof HTMLDialogElement && el instanceof HTMLElement && el.matches('.tiptap')) (el as HTMLElement & { editor?: Editor }).editor?.view.focus();
  }
</script>

<svelte:window onfocusin={(e) => (inField = setupField(e.target))} onfocusout={() => (inField = false)} onclosecapture={redrawSelection} ondragstart={() => (dragging = true)} ondragend={() => (dragging = false)} ondropcapture={() => (dragging = false)} onpointerdown={() => (dragging = false)}
  onkeydowncapture={(e) => { inputs++; typedAt(e); }} onbeforeinputcapture={typedAt} onpointerdowncapture={(e) => { inputs++; pointerAt(e); }} onpointermove={pointerAt} />

<div class="editor-panes" class:grid={multiPage} bind:this={panesEl}>
  {#if multiPage}
    <!-- One scroller for the whole grid; the cells are its canvas, each a window of
         one page onto its own view of the document. -->
    <div
      class="editor"
      bind:this={scrollers[0]}
      use:clientBox={(_, h) => (gridViewHeight = h)}
      use:paneEvents={0}
      use:touchDrag
      onwheel={(e) => onWheel(e, 0)}
      onscroll={() => stalePanes.size && flushPanes()}
      role="none"
    >
      <div
        class="paper-scaler grid-canvas"
        bind:this={canvasEl}
        style="width: {Math.round(gridCols * pageStride * appliedZoom / 100 - PAGE_GAP * appliedZoom / 100)}px; height: {Math.round(gridRows * firstCycle * appliedZoom / 100)}px;"
      >
        {#each cells as cell (cell.pane)}
          <div
            class="page-cell"
            class:empty={!cell.live}
            style="transform: translate({cell.left}px, {cell.top}px); width: {cell.width}px; height: {cell.height}px;"
            oncontextmenu={(e) => openContextMenu(e, cell.pane)}
            onpointerdown={() => (activePane = cell.pane)}
            onpointerdowncapture={() => flushPane(cell.pane)}
            onmousedowncapture={() => flushPane(cell.pane)}
            onfocuscapture={() => flushPane(cell.pane)}
            onkeydowncapture={() => flushPane(cell.pane)}
            ondragstartcapture={() => flushPane(cell.pane)}
            ondropcapture={() => flushPane(cell.pane)}
            onfocusin={() => onPaneFocus(cell.pane)}
            role="none"
          >
            {@render paper(cell.pane, cell.paperTop, cell.paperLeft)}
          </div>
        {/each}
      </div>
      {@render chrome(activePane)}
    </div>
  {:else}
    {@render pane(0)}
    {#if splitView}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="split-handle"
        role="separator"
        aria-orientation="horizontal"
        aria-label={t().view.split}
        onpointerdown={onSplitDrag}
      ></div>
      {@render pane(1)}
    {/if}
  {/if}
</div>

{#snippet pane(i: number)}
<div
  class="editor"
  class:pane-below={splitView && i > 0}
  class:web-view={viewMode === 'web'}
  class:phone-flow={phoneFlow}
  class:with-vruler={vRuler}
  style:flex={splitView && i === 0 ? `0 0 ${splitRatio}%` : '1'}
  bind:this={scrollers[i]}
  use:clientBox={(w, h) => { paneWidths[i] = w; paneHeights[i] = h; }}
  use:paneEvents={i}
  use:touchDrag
  onwheel={(e) => onWheel(e, i)}
  oncontextmenu={(e) => openContextMenu(e, i)}
  ondblclick={(e) => openFrameProperties(uiEditor, e.target)}
  onpointerdown={() => (activePane = i)}
  onfocusin={() => onPaneFocus(i)}
  role="none"
>
  <!-- Follows the edited header/footer zone: its stops are what a left/centre/right
       running head rides on, and the zone spans the same text column as the body. -->
  {#if hRuler}
    <Ruler editor={hfActive ? hfEditor : editor} tick={hfActive ? hfTick : tick} zoom={appliedZoom} width={scaledWidth} page={rulerGeometry} gutter={scaledCanvasWidth - scaledWidth} {pageRtl} editable={!editsHeld() && tick >= 0 && !!editor?.isEditable} onMargin={grabMargin} />
  {/if}
  {#if showPageLabels && scaledWidth && !pageless}
    <PageLabelLayer {pageBoxes} zoom={appliedZoom} width={scaledCanvasWidth} height={scaledHeight} />
  {/if}
  <!-- Reserves the scaled scroll footprint; the transform on .paper reserves none.
       Before the first measure (size 0) it's left unsized so .paper isn't clipped. -->
  <div class="paper-scaler" style={scaledWidth ? `width: ${scaledCanvasWidth}px; height: ${scaledHeight}px;` : ''}>
    {#if vRuler}
      <VerticalRuler zoom={appliedZoom} page={verticalRulerGeometry} end={uiRtl()} editable={!editsHeld() && tick >= 0 && !!editor?.isEditable} onMargin={grabMargin} />
    {/if}
    {#if scaledWidth && !pageless && !settling}
      <PageShadowLayer {pageBoxes} zoom={appliedZoom} />
    {/if}
    {@render paper(i, 0, 0)}
    {#if hasReviewMarkup}
      <ReviewMarginLayer {editor} {tick} pageBoxes={pageless ? [flatBox] : pageBoxes} paperWidth={pageless ? flatBox.width : paperWidth} zoom={appliedZoom} author={commentAuthor} activePane={i === activePane} />
    {/if}
  </div>
  {@render chrome(i)}
</div>
{/snippet}

{#snippet paper(i: number, offsetTop: number, offsetLeft: number)}
    <!-- Unpainted until it holds the editor: Chromium pays for a paper it first painted empty
         with a slower frame on every key of a long document. -->
    <div bind:this={papers[i]} class="paper" style:visibility={editor ? null : 'hidden'} data-hide-deletions={markup.hideDeletions ? '' : null} data-hide-insertions={markup.hideInsertions ? '' : null} data-plain-markup={markup.plainRevisions ? '' : null} data-hide-comments={markup.comments ? null : ''} style:position={offsetTop || offsetLeft ? 'absolute' : null} data-spacing-model={spacingModel} data-line-grid={lineGrid.on ? '' : null} data-balance-spaces={balanceSpaces ? '' : null} data-justify-shrink={justifyShrink ? '' : null} data-justify-breaks={justifyBeforeBreak ? '' : null} data-flat-start={spacingAtPageStart === false ? '' : null} data-rules-outside={rulesOutside ? '' : null} data-zone-text-through={zoneTextThrough ? '' : null} data-endnotes-run-on={noteSettings().endnote.runOn ? '' : null} style:--grid-pitch={lineGrid.on ? `${lineGrid.pitchPt}pt` : null} class:show-formatting-marks={showFormattingMarks} class:field-shading={showFieldShading} class:ink-dark={pageInk === 'ink-dark'} class:ink-light={pageInk === 'ink-light'} class:hf-editing={hfActive} class:settling data-pageless={pageless ? '' : null} data-view={pageless ? viewMode : null} data-focus-dim={focusDim ? '' : null} style:--web-width={viewMode === 'web' ? `${webWidth}px` : null} style:--web-text={phoneFlow ? webWidth - 32 : null} data-phone-flow={phoneFlow ? '' : null} style:--pageless-min-height={pageless && pagelessFill[i] ? `${pagelessFill[i]}px` : null} style:--font-asian={asianDefaultFont} style:--bold-weight={asianFauxBold ? 400 : null} style:--bold-stroke={asianFauxBold ? '0.025em' : null} style="transform: {offsetTop || offsetLeft ? `translate(${offsetLeft}px, ${offsetTop}px) ` : ''}scale({appliedZoom / 100});{coarse.current ? ` --per-px: ${100 / appliedZoom};` : ''}{pageDecor.background ? ` --color-page-bg: ${pageDecor.background};` : ''}">
      <!-- Dedicated mount point that TipTap fully owns — keeping it free of Svelte
           content avoids Svelte and ProseMirror fighting over the same parent's DOM. -->
      <div bind:this={hosts[i]} class="tiptap-host" data-split-pane={i > 0 ? '' : null} use:pageDir={pageRtl} lang={documentLanguage === NO_LANGUAGE ? null : documentLanguage} style:hyphens={hyphenate ? 'auto' : null}></div>
      {#if gapStripeStyles.length && !pageless}
        <div class="band-layer">
          {#each bandStyles as b}
            <div
              class="table-break-band"
              class:lines={b.lines}
              style="top: {b.top}px; left: {b.left}px; width: {b.width}px; height: {b.height}px;"
            ></div>
          {/each}
          {#each gapStripeStyles as s}
            <div
              class="page-gap-stripe"
              style="top: {s.top}px; left: {s.left}px; width: {s.width}px; height: {s.height}px; background: {s.background}; {s.sheets};"
            ></div>
          {/each}
        </div>
      {/if}
      {#if !pageless}
        <PageSheetLayer {pageBoxes} {blankPages} />
        <PageDecorLayer {borderAt} {markAt} {pageBoxes} {marginsAt} isLeft={leftPageAt} {blankPages} />
        {#if foldMarks}
          <FoldMarkLayer {pageBoxes} />
        {/if}
        {#if lineNumbering.on || sectionNumbering?.some((l) => l.on)}
          <LineNumberLayer {editor} {tick} {lineNumbering} {sectionNumbering} {pageBoxes} {marginsAt} isLeft={leftPageAt} />
        {/if}
      {/if}
      <ChangeBarLayer {editor} {tick} {pageBoxes} {marginsAt} isLeft={leftPageAt} flat={pageless} />
      {#if viewMode === 'draft'}
        <DraftBreakLayer {editor} {tick} />
      {/if}
      <HeaderFooterLayer
        bind:headerDoc
        bind:footerDoc
        bind:headerFirstDoc
        bind:footerFirstDoc
        {differentFirstPage}
        bind:headerEvenDoc
        bind:footerEvenDoc
        {differentOddEven}
        bind:hfEditor
        bind:hfActive
        onZoneTaken={() => { zoneTaken = true; }}
        bind:activePage={hfEditingPage}
        bind:hfTick
        bodyEditor={editor}
        {numPages}
        {pageBoxes}
        {currentPage}
        {pageMargins}
        {orientation}
        {pageFormat}
        {hfDistances}
        {hfFrames}
        bind:extraHfSections
        {sectionStartPages}
        {sharedStarts}
        {blankPages}
        {pageRtl}
        {chapterStarts}
        {pageNumbering}
        bind:this={hfLayers[i]}
        bind:zoneHeights={hfZoneHeights}
        bind:zoneIntrusions={hfZoneIntrusions}
        bind:zoneHoles={hfZoneHoles}
        bind:pageZones={hfPageZones}
        interactive={i === 0}
        onlyPage={multiPage ? pageOfPane(i) : 0}
      />
    </div>
{/snippet}

<!-- The floating chrome renders in the pane being worked in: it is positioned in that
     scroller's own space, and the selection it describes is drawn there. Settings ▸ View
     can drop the three object toolbars (`floatingToolbars`); the ribbon's tabs stay. -->
{#snippet arrow(kind: BarKind, beside: Spot | undefined, label: string)}
  {@const at = phoneBars ? phoneBars[kind]?.tab : beside}
  {#if at}<BarTab {...at} {kind} {label} up={!!barUp[kind]} placed={!!phoneBars} open={barOpen === kind} onToggle={(e) => toggleBar(kind, e)} />{/if}
{/snippet}
{#snippet chrome(i: number)}
  {#if i === activePane}
  <ReadGate>
  {#if !dragging && floatingToolbars()}
    {#if tableUi.visible && !tableDialog}{@render arrow('table', tableUi.tab, t().table.editing)}{/if}
    {#if imageUi.visible}{@render arrow('image', undefined, t().image.wrapToolbar)}{/if}
    {#if textBoxUi.visible}{@render arrow('box', textBoxUi.tab, t().textBox.toolbar)}{/if}
  {/if}
  {#if tableUi.visible && barShown('table', tableUi.covers) && !tableDialog && !dragging && floatingToolbars()}
    <TableToolbar
      editor={uiEditor}
      tick={uiTick}
      top={phoneBars?.table?.bar.top ?? tableUi.top}
      left={phoneBars?.table?.bar.left ?? tableUi.left}
      placed={!!phoneBars}
      below={tableUi.below}
      clear={tableUi.clear}
      onDialog={(which) => (tableDialog = which)}
    />
  {/if}
  {#if tableUi.visible && tableDialog}
    <div class="table-dialog" bind:clientHeight={tableDialogH} style="top: {tableDialogTop}px; left: {tableUi.left}px;">
      {#if tableDialog === 'split'}
        <TableSplitDialog editor={uiEditor}
          onApply={(cols, rows) => {
            uiEditor?.chain().focus().splitCellInto(cols, rows).run();
            tableDialog = null;
          }}
          onClose={cancelTableDialog}
        />
      {:else if tableDialog === 'sort'}
        <TableSortDialog editor={uiEditor}
          {...sortSetup(uiEditor!.state)}
          onApply={(options) => {
            uiEditor?.chain().focus().sortTable(options).run();
            tableDialog = null;
          }}
          onClose={cancelTableDialog}
        />
      {:else}
        <TableFormulaDialog editor={uiEditor}
          cell={tableGrid.cell}
          initial={tableGrid.formula}
          initialFormat={tableGrid.format}
          guessFormat={(formula) => (uiEditor ? guessFormat(uiEditor.state, formula) : null)}
          onApply={(formula, format) => {
            uiEditor?.chain().focus().setCellFormula(typedFormula(formula), format).run();
            tableDialog = null;
          }}
          onClose={cancelTableDialog}
        />
      {/if}
    </div>
  {/if}
  {#if imageUi.visible && barShown('image') && !dragging && floatingToolbars()}
    <ImageToolbar editor={uiEditor} tick={uiTick} top={phoneBars?.image?.bar.top ?? imageUi.top} frame={imageUi.frame} left={phoneBars?.image?.bar.left ?? imageUi.left} placed={!!phoneBars} wrap={imageUi.wrap} inFront={imageUi.inFront} wrapDist={imageUi.wrapDist} alt={imageUi.alt} />
  {/if}
  {#if textBoxUi.visible && barShown('box', textBoxUi.covers) && !dragging && floatingToolbars()}
    <TextBoxToolbar
      editor={uiEditor}
      top={phoneBars?.box?.bar.top ?? textBoxUi.top}
      left={phoneBars?.box?.bar.left ?? textBoxUi.left}
      placed={!!phoneBars}
      clear={textBoxUi.clear}
      frame={textBoxUi.frame}
      wrap={textBoxUi.wrap}
      inFront={textBoxUi.inFront}
      wrapAlign={textBoxUi.wrapAlign}
      shapeKind={textBoxUi.shapeKind}
      fillColor={textBoxUi.fillColor}
      strokeColor={textBoxUi.strokeColor}
      strokeWidthPt={textBoxUi.strokeWidthPt}
      textVertical={textBoxUi.textVertical}
      textVAlign={textBoxUi.textVAlign}
      wrapDist={textBoxUi.wrapDist}
      tick={uiTick}
    />
  {/if}
  </ReadGate>
  {#if ctxMenu}
    <ContextMenu
      top={ctxMenu.top}
      left={ctxMenu.left}
      items={ctxMenu.items}
      onClose={() => (ctxMenu = null)}
    />
  {/if}
  {/if}
  <!-- The grid has one scroller, so its hint is placed there whichever cell it is over. -->
  {#if linkTip && (multiPage || linkTip.pane === i)}
    <div class="link-tooltip ui-zoom" style="top: calc({linkTip.top}px / var(--zoomed, 1)); left: calc({linkTip.left}px / var(--zoomed, 1));">
      {#if linkTip.rev}
        <span class="link-tooltip-url"><bdi>{linkTip.rev.who}</bdi></span>
        <span>{linkTip.rev.what}</span>
        {#if linkTip.rev.note}<span class="link-tooltip-hint" dir="auto">{linkTip.rev.note}</span>{/if}
      {:else}
        {#if linkTip.href}<span class="link-tooltip-url" dir="ltr">{linkTip.href}</span>{/if}
        <span class="link-tooltip-hint">
          {linkTip.href ? t().link.openHint(withShortcut('Ctrl')) : t().bookmark.openHint(withShortcut('Ctrl'))}
        </span>
      {/if}
    </div>
  {/if}
{/snippet}

<style>
  /* The pane column. Unsplit it holds the one scroller and changes nothing. */
  /* `min-width: 0` lets it be narrower than its canvas — see the same line on
     `.editor` in editor.css. */
  .editor-panes {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }

  /* Room for the vertical ruler beside the canvas, so the page and the horizontal ruler
     stay centred together in what is left. */
  .with-vruler {
    padding-inline-start: calc(1rem + 28px);
  }

  /* The lower pane sits below the toolbar island, so it needs none of its clearance. */
  .editor-panes :global(.editor.pane-below) {
    padding-top: 1.25rem;
    border-top: 1px solid var(--color-border);
  }

  /* A cell is a window of exactly one page onto its own view of the document. */
  .grid-canvas {
    position: relative;
  }

  /* Clip, not hidden: a hidden box still scrolls, and a caret moving to another page
     scrolled the cell it left to show it there. */
  /* Moved by transform, not left/top: an offset change repaints the whole document in
     every cell, which made each zoom step and row re-aim cost a frame or more. */
  .page-cell {
    position: absolute;
    left: 0;
    top: 0;
    overflow: clip;
    box-shadow: var(--page-shadow);
  }

  /* Past the last page the row is short; its cell stays as the grid's empty slot. Faded,
     not hidden: rows re-aim under a focused view, and a hidden one loses the focus. */
  .page-cell.empty {
    opacity: 0;
    pointer-events: none;
  }

  /* Web view has no sheet on a desk: the window is the page. */
  .editor-panes :global(.editor.web-view) {
    background: var(--color-page-bg);
  }
  .editor-panes :global(.editor.phone-flow) { padding-inline: 0; }

  .split-handle {
    flex: 0 0 6px;
    background: var(--color-toolbar-bg);
    border-block: 1px solid var(--color-border);
    cursor: row-resize;
    touch-action: none;
  }

  .split-handle:hover {
    background: var(--color-primary);
  }

  /* While editing a header/footer, dim the body so focus is on the margin zone. */
  .paper.hf-editing :global(.tiptap-host .tiptap) {
    opacity: 0.5;
    transition: opacity 0.15s;
  }

  /* The table popovers sit above the table's top-left corner like the toolbar. The
     wrapper is what places them, so one measurement keeps a tall one in view. */
  .table-dialog {
    position: absolute;
    transform: translateY(calc(-100% - 6px));
    z-index: 300;
  }

  /* Hover hint for links: URL + modifier-click tip just above the link, dark with white text
     in every theme. A child of .editor so it scrolls with content but isn't scaled by the zoom;
     pointer-events:none keeps the link clickable. */
  .link-tooltip {
    position: absolute;
    z-index: 160;
    transform: translateY(calc(-100% - 6px));
    display: flex;
    flex-direction: column;
    gap: 1px;
    max-width: 28rem;
    padding: 0.3rem 0.55rem;
    background: #2b2f36;
    color: #fff;
    border-radius: var(--radius);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
    pointer-events: none;
    font-family: var(--font-sans);
    font-size: 0.72rem;
    line-height: 1.35;
  }

  .link-tooltip-url {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .link-tooltip-hint { opacity: 0.75; }

  /* Overlay for the table page-break bands, inside .paper (inset:0) so it scales with
     the page background. pointer-events:none keeps the editor clickable. z-index clears
     the resize handles (20) so the band also masks a too-tall cell's handle in the gap. */
  .band-layer {
    position: absolute;
    inset: 0;
    z-index: 21;
    pointer-events: none;
  }

  /* Table page-break mask: a solid page-coloured fill over the margin band hiding the
     table's vertical borders, plus the black close (top) + open (bottom) lines. The
     dark gap itself is drawn by .page-gap-stripe on top. */
  .table-break-band {
    position: absolute;
    pointer-events: none;
    background: var(--color-page-bg);
  }
  .table-break-band.lines {
    border-top: 1px solid var(--color-auto-line, #000);
    border-bottom: 1px solid var(--color-auto-line, #000);
    /* Fill matches the table's content box so the close/open lines align with its
       start/end borders. The outer L/R borders sit 0.5px into the margins, so two
       horizontal box-shadows paint 1px beyond each side to swallow those slivers. */
    box-shadow:
      1px 0 0 0 var(--color-page-bg),
      -1px 0 0 0 var(--color-page-bg);
  }

  /* The page gap at a table break, drawn as ONE element across both pages on top of the
     masks so the dark gap is a single rasterised rectangle — no left/right edge to
     disagree (sub-pixel, at fractional zoom) with the sheets' own gap. */
  .page-gap-stripe {
    position: absolute;
    overflow: clip;
    pointer-events: none;
  }
  .page-gap-stripe::before, .page-gap-stripe::after {
    content: '';
    position: absolute;
    height: 40px;
    box-shadow: var(--page-shadow);
  }
  .page-gap-stripe::before { bottom: calc(100% - 1px); left: var(--above); width: var(--above-w); }
  .page-gap-stripe::after { top: calc(100% - 1px); left: var(--below); width: var(--below-w); }
</style>
