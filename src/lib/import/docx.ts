// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docxTime, utcMoment } from '../utils/changeTime';
import { levelTabsCm, readFormat, restartLevel, unwrapNumFmt, withLevelTab } from '../utils/docxLevel';
import { UNFORMATTED_MARKS, blockFormat, tableDifference, type ListLevel, type RevFormat, type RevMark } from '../editor/extensions/trackChanges';
import { strFromU8 } from 'fflate';
import { headerRowAttr } from '../utils/headerRows';
import { includeTextSource, withLink } from '../utils/linkedSections';
import en from '../i18n/locales/en';
import { readDocxSect, withSectType } from '../storage/docxSection';
import { DOCX_CARRIED_ATTRS, DOCX_CARRIED_SETTINGS, DOCX_COMPAT_MODELLED, WORD_COMPAT_URI, carriedFontsXml, carriedSettingsXml, compatModeEntry, orderedCompat } from '../storage/docxCompat';
import { carriedSwitches, deepestLevel, headingRange, indexSeparator, indexSwitches, keptSwitches, listedStyles, olderOwnContents } from './docxTocField';
import { dropMadeUpTocStyles } from './docxTocStyles';
import { DocxStyles, fixedLabel, parseRunProps, mergeRunProps, runFill, readNumPr, readSpacing, readTabStops, applyTabs, toggle as onOff, wordFmtChar, wVal, W, R, WP, A, B, WPS, WPG, WPC, MC, VML, O, W10, PKG_REL, IMPORT_NS, type RunProps, type ParaSpacing } from './docxStyles';
import { cellBorderSide, cellMarginsCm, cellOwnMargins, marginAreas, styleRowFlag, cellVAlign, condAreasFor, condFill, docxBorderAttr, docxBorderLine, docxLookFlags, footAreas, hexColor, shadingFill, vMergeRows, type CellSide, type CondArea, type GridBox } from './docxTableAreas';
import { ASIAN_SCRIPT_RE, COMPLEX_SCRIPT_RE, dominantScript } from '../utils/script';
import { AUTO_COLOR } from '../utils/color';
import { W14 } from '../utils/w14Effects';
import { runRawBeyond, withThemeFonts } from '../utils/docxRunRaw';
import { asStated, carriedTheme, linksColor, mergeThemeNotes, noteThemeLinks, pageThemeEntry, pickThemeNote, THEME_NOTE, themeLinkOf, themeNoteOf, themeWithSettings, modifiedColor, type DocxTheme } from '../utils/docxTheme';
import { carriedTableStyles } from '../utils/docxTableStyles';
import { lengthToPt, WATERMARK_NAME } from './styleResolver';
import { normalizeColor, countSubListsOn, labelledItems } from '../export/odt';
import { HEADING_STYLE_OVERRIDES, MAX_HEADING_LEVEL } from '../styles/headings';
import { PLACEHOLDER_SDT_TAG, collapsesInCell } from '../export/docx';
import { carriedXml } from '../utils/docxCarry';
import { alignmentTabs } from '../utils/docxPtab';
import { BREAK_CLEAR } from '../editor/extensions/hardBreak';
import { addLinkDetails } from '../utils/linkDetails';
import { docsWithin, formatSdt, formValue, plainForm, readSdtPr, sdtSigns, signOf } from '../utils/docxSdt';
import { boundDataShower, controlPartEntries, hintLine, placeholderTexts } from '../utils/docxControlParts';
import { FILE_SPACING, settleListSpacing, type FileSpacing } from '../editor/listSpacing';
import { ownControlAttrs } from '../editor/extensions/contentControl';
import { isAllowedUri } from '@tiptap/extension-link';
import { linkedPicture } from '../utils/linkedPicture';
import { FOLD_MARK_NAME } from '../storage/foldMarks';
import { builtinStyleSheet, DEFAULT_STYLE, HEADING_PARENT, lineMarkAttrs, lineValue, nameFontClass, screenFontName, styleLine, type FontClass, type ParaProps, type Style, type StyleLine, type StyleSheet, type TextProps } from '../styles/styleSheet';
import { chainLook, bulletLabel, DEFAULT_OUTLINE_LEVEL, joinOutline, MAX_FURTHER_LISTS, MAX_OUTLINE_LEVELS, numLevelFor, numLevelsFor, showsLabel, type OutlineNumbering } from '../styles/outlineNumbering';
import { markerFormatFromText, pruneImportedMarkers } from '../editor/extensions/listMarker';
import { MAX_LIST_LEVELS, type ListLevelStyle, type ListStyle } from '../styles/listStyles';
import { HEADER_SHADE } from '../editor/extensions/tableHeaderRow';
import { cropOf, fitInlineImage, framePx, stackRank, wrapGap, wrapGapAttr, type ColorMode, type Crop, type WrapGap } from '../editor/extensions/image';
import { TEXTBOX_PADDING_CM, boxTextWidthCm, innerStrokeCm, insideStroke, WORD_STROKE_SHARE } from '../editor/extensions/textBox';
import { letters, normalizeDropCap, type DropCap } from '../editor/extensions/dropCap';
import { FRAME_PR_KEYS, normalizeFramePr } from '../editor/extensions/paragraphFrame';
import { hiddenRule, mergeParaRaw, paraRawBeyond, paraRawPayload, readParaRaw, withoutParaRaw, withoutUsualParaRaw } from '../editor/extensions/docxParaRaw';
import { formatTabStops } from '../editor/extensions/tabStops';
import { firstLineCm, leftCm, rightCm } from '../editor/extensions/indent';
import { acrossPage, labelled, noteParagraphs, type NotePara } from './noteLists';
import { noteIndentPair, noteMarkHangs, noteParaAttrs, ownNoteIndent } from '../utils/noteParagraph';
import { normalizeTextScale, type CapsMode, type Emphasis, type LineStyle, type Relief } from '../editor/extensions/textEffects';
import type { TextAnimation, TextCombine } from '../utils/eastAsianLayout';
import { inHeadingFamily, isOwnDocxStyle } from '../styles/productStyles';
import { builtinTableStyles, parseTableLook, resolveTableCell, tableLookAttr } from '../styles/tableStyles';
import { chainFormatFrom, chainOf, chainOfFormat, chainTopAttrs, ownChain, formatOrdinal, listStart, NO_NUMBER, numberingLook, numAffixAttrs, knownNumFormat, orderedTypeFromFormat, orderedTypeAttrAt, childCycle, ROOT_ORDERED_CYCLE, type OrderedCycle } from '../utils/orderedListTypes';
import { bulletCharAttr, bulletCharFromDocx } from '../utils/bulletListTypes';
import { pictureBulletAttr, type PictureBullet } from '../utils/pictureBullet';
import { DATE_FORMATS, TIME_FORMATS, docxPicture, findFormat, toDateValue } from '../utils/dateTime';
import { asLevel, asPictureBorder, asPictureOpacity } from '../utils/pictureLook';
import { holdsNoText, shapeFromPrst, drawnAsKind, dashFromName, foldAngle, type FillGradient, type ShapeShadow, isLineKind, lineKindFor, parseSvgPath, parseVmlPath, fitPath, pathHeadsFor, isOpenOutline, joinOutlineParts, shadeFromDrawingMl, asTextArea, type OutlinePart, type PathCmd, type DrawingMlPreset } from '../utils/shapes';
import { drawingMlArc, drawingMlGuides, drawingMlValue, type ResolvedGeometry } from '../utils/enhancedGeometry';
import { isPresetName, presetGeometry } from '../utils/shapePresets';
import { bytesToBase64, imageDataUrl, imageSizeCm, keptPictureOf, placeholderImage, SPACER_IMAGE, unzipArchive, type ConvertedImages } from './imageFormats';
import { groupJson, memberJson } from '../utils/frameGroups';
import { boundedLength, cellSpan, IMPORT_LIMITS, parseImportXml } from './importLimits';
import { PX_PER_CM, cmToPx, fitMargins, type PageMargins } from '../storage/pageMargins';
import type { Orientation } from '../storage/pageOrientation';
import type { RecordLock } from '../storage/trackChanges.svelte';
import type { EditRestriction, RestrictionMode } from '../storage/editRestriction.svelte';
import { pageFormatOf, type PageFormat } from '../storage/pageFormat';
import { clampTabInterval, DOCX_IMPLIED_TAB_CM } from '../storage/tabInterval';
import { codeForTag, langSlot, mainOfSlots, NO_LANGUAGE, type DocumentLanguage } from '../storage/documentLanguage';
import { EMPTY_HF_SET, HF_DISTANCE_CM, HF_ZONE_KEYS, hfIsEmpty, wrapBlankZones, type HfDistances, type HfDoc, type HfSet } from '../storage/headerFooter';
import { DEFAULT_NOTE_SETTINGS, type NoteFormat, type NoteKind, type NoteNumFormat, type NoteSettings } from '../storage/noteSettings';
import { docInfoOfDocx } from '../editor/extensions/docInfoField';
import { conditionFromWordIf, docVariableOf, formatCondition } from '../utils/fieldCondition';
import type { UserVariable } from '../editor/extensions/userFields';
import { EMPTY_DOC_PROPERTIES, VARIABLE_NOTES_NS, customPropFromDocx, withCustom, withVariables, type CustomProperty, type DocProperties } from '../storage/docProperties';
import { mergeFieldOfDocx } from '../editor/extensions/mergeField';
import { clampPageStart, DEFAULT_PAGE_NUMBERING, type PageNumbering, type PageNumFormat } from '../storage/pageNumbering';
import { pageFieldFormatOf } from '../utils/pageFieldFormat';
import { citationStyleFromDocx, type CitationStyle } from '../utils/citationStyle';
import { applyUniformRunFont, setsStrut, charStyleFonts, styleSets, FONTLESS_INLINE, dropDefaultAsianFont, smallestRunStrut, fromLine, pairAlignedFrames, sinkOffsetFrames, unnestBoxes, type OdtImportResult } from './odt';
import { shownSymbol, symbolFieldText, symbolFontsToMarks, type SymbolRef } from '../utils/symbolFonts';
import { emptyMarkRun, marksBeyond, markSizeOf, ownMarkRun } from '../utils/markRun';
import { chartDataUrl, docxChartData } from './chart';
import type { ChartData } from '../utils/chartData';
import { contentTypeOf, cropKey, asEmbeddedObject, readDocxObject, readOlePart, readDocxDiagram, resolvePart, smartArtSig, DOCX_CHART_URI, DOCX_DIAGRAM_URI, type EmbeddedObject } from '../utils/embeddedObject';
import { asTextWarp } from '../utils/textWarp';
import { deobfuscateOdttf, type EmbeddedFont } from '../fonts/embeddedFonts';
import { cellPaddingAttr, DEFAULT_CELL_PADDING, type CellPadding } from '../editor/extensions/tableCellPadding';
import { fromWordFormula, wordSigns, type FormulaSigns } from '../utils/tableFormula';
import { dropHeight, keepAlign, keepColumnX, keepPageX, xInColumn, type AlignWord } from '../utils/frameAlign';
import { ANCHOR_FLAGS, DrawingCollector, keyDrawings, withGrowingBody, type DrawingPart } from '../utils/docxDrawing';
import { BY_STYLE, cellRawKeys, keyTableRaw, movedFrameRaw, readTableRaw, rowRawKeys, tableRawKeys, type TableRawEl } from '../utils/docxTableRaw';
import { cellFormatFromCode, type CellFormat } from '../utils/cellFormat';
import { foldSeqChapters, seqCategoryFromName, seqOwnName } from '../editor/extensions/caption';
import { foldChapterNames, styleRefDisplay } from '../utils/chapterField';
import type { CrossRefFormat } from '../editor/extensions/crossReference';
import { levelLooks, ownLevelTabs, rowFormatOf, rowsDir, rowTabs, type IndexKind, type RowLook, type TocEntry } from '../editor/extensions/tableOfContents';
import { cleanIndexEntry, EDENTEXT_NS, pagePrint, parseIndexPages } from '../editor/extensions/indexEntry';
import { bibTypeFromDocx, DOCX_BIB_FIELD, type BibSource } from '../editor/extensions/bibliographyEntry';
import { normalizePageDecor, ownWatermarkSize, pictureMarkScale, readBorder, readMark, type BorderPaddings, type BorderSides, type MarkSet, type PageBorder, type PageDecor, type PageMark } from '../storage/pageDecor';
import { readMarks, withDocumentMarks } from '../storage/pageMarks';
import { ownLook, type Look, type OwnLook } from '../storage/sectionLook';
import { DEFAULT_LINE_NUMBERING, normalizeLineNumbering, type LineNumbering } from '../storage/lineNumbering';
import { DEFAULT_LINE_GRID, normalizeLineGrid, type LineGrid } from '../storage/lineGrid';
import { clampColumnGap, MAX_COLUMN_COUNT } from '../editor/extensions/columns';
import { cmToTwips, firstGapCm, storeColumnWidths } from '../utils/columnWidths';
import { astToLatex } from '../math/latex';
import { parseOmml, OMML_NS, type LimDefaults } from '../math/omml';
import { borderPads, borderValue, packPads, parseBorderAttr, RULE_SIDES, type BorderLine, type RuleSide } from '../editor/extensions/tableCellBorders';
import { atLeastValue } from '../utils/lineSpacing';
import { firstBlockJson } from '../utils/sectionOpener';

// Warnings are the English catalog text; localizeImportMessage maps them at display time.
const WARN = en.importWarn;

// .docx → TipTap JSON, inverting export/docx.ts. Editor-expressible OOXML becomes its
// native node/mark/attr; values matching the editor's defaults are suppressed so round
// trips don't accrete attrs. Real Word/LibreOffice files degrade gracefully (reported).

type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[]; marks?: Mark[]; text?: string };
type BlockKind = 'body' | 'list' | 'cell' | 'zone';

type RelInfo = { target: string; external: boolean };
type Ctx = {
  styles: DocxStyles;
  // The last list of each look in the cells of the table being read (cellListsBefore).
  cellLists?: Map<string, { list: Node; numId: number }>;
  // A cell in the header-row shade, which renders its text bold though the file's runs
  // are not: a run that is not bold itself says so (fontWeight normal).
  shadeBold?: boolean;
  // A page break ending a body run of blocks with nothing after it to move (convertBlocks).
  breakCarry?: boolean;
  // The document's main language tag (mainOfSlots).
  mainLang: string | null;
  // The signs its table formulas are spelled with.
  formulaSigns: FormulaSigns;
  // Word styleId → registry name, and the ids blocks actually reference.
  styleNames: Map<string, string>;
  usedStyles: Set<string>;
  // A heading was measured against the editor's own level style, not one of the file.
  plainHeading?: boolean;
  charStyleNames: Map<string, string>;
  usedCharStyles: Set<string>;
  warnings: Set<string>;
  files: Record<string, Uint8Array>;
  rels: Map<string, RelInfo>;
  imageCache: Map<string, string>;
  convertedImages: ConvertedImages;
  listCounted: Map<string, number>; // counter → how many items it has numbered
  listCounters: Map<string, Map<number, number>>; // counter (abstract) → ilvl → last number used
  listKept: Map<number, { key: string; at: number }>; // ilvl → the last list there counting on over the level above, and `listCounted` then
  // The lists' counts in the footnotes and in the endnotes, each a text of its own.
  noteCounts: Partial<Record<NoteKind, Pick<Ctx, 'listCounters' | 'listCounted' | 'listKept' | 'listOverridden'>>>;
  listOverridden: Set<string>; // `numId:ilvl` whose w:startOverride has been applied
  // Heading level → the first w:numPr a heading of it states on itself, for chapter
  // numbering where the heading style carries none.
  headingNumPr: Map<number, { numId: number; ilvl: number }>;
  // The chapter numbering, and the numbering level each of its levels is.
  outline: OutlineNumbering | null;
  outlineNums: ({ numId: number; ilvl: number } | null)[];
  // The headings of the body whose numbering is another than their level's (`numLevel`).
  numLevels: Map<Element, number>;
  // `numId:ilvl` levels that also number a body paragraph: on a heading, a list's level.
  bodyNumLevels: Set<string>;
  usedListStyles: Map<number, string>; // numId → the named numbering style it links to
  // Text width (cm) of the file's page setup; a table's margins are relative to it.
  contentWidthCm: number;
  framedTable?: Element; // the floating table last put in a frame of its own width
  // Text width (cm) of the cell being converted: what a table nested in it measures against.
  cellWidthCm?: number;
  // Left page margin (cm), the origin a page-relative frame offset is measured against.
  leftMarginCm: number;
  rightMarginCm: number;
  mirrored?: boolean; // the document's margins mirror on even pages
  // Page and text-area height (cm): what a frame centred or set to the bottom of either sits in.
  pageHeightCm: number;
  textHeightCm: number;
  bottomMarginCm: number;
  // The section's own direction: a block declaring the same one is inheriting, not
  // formatted, so only a block that differs carries a `dir` attr.
  // The document's direction, its first section's: every block's `dir` is against it, a
  // block in a section of the other direction included.
  pageRtl: boolean;
  // Whether a paragraph declaring no direction takes the document's; see sectionDirOnly.
  sectionDir: boolean;
  // Whether the producer marks an item's further paragraph with numId 0; see continuedLevel.
  furtherMarked: boolean;
  // Word's document-wide automatic hyphenation: a paragraph can only turn it off.
  hyphenate: boolean;
  // settings.xml m:defJc: where a math paragraph without its own m:jc stands.
  mathJc?: string | null;
  // settings.xml m:intLim/m:naryLim: where an operator without its own m:limLoc puts its limits.
  mathLims?: LimDefaults;
  // The citation style the sources part names (b:Sources StyleName).
  citationStyle: CitationStyle;
  // The enclosing table style's w:pPr/w:spacing, applied to its cells' paragraphs.
  tableStyleYields: boolean; // the default style's 12pt and left give way to a table style's
  // Whether w:tblInd is measured to the cell's text rather than the table's edge.
  compatMode: number; // w:compatibilityMode, 0 for an old file that states none
  // theme1.xml's accent1..6, the colours a chart series names instead of an sRGB.
  accents: string[];
  // The whole colour scheme by slot name (accent1, tx2, …), which a shape's fill names.
  themeColors: Map<string, string>;
  // The theme's line widths in pt, which a shape's wps:style lnRef picks by index.
  themeLineWidths: number[];
  // Bookmarks open at this point of the walk (w:id → name). A range may start beside a
  // paragraph and end inside a later one, so the state outlives both walks.
  /** Bookmarks whose range is open, by w:id; `used` once a run has carried the name. */
  openBookmarks: Map<string, { name: string; used: boolean }>;
  /** Names of empty bookmarks (start and end with no run between), for the next run. */
  pointBookmarks: Set<string>;
  // Comment ranges currently open, by Word's numeric id → the mark's attrs.
  openComments: Map<string, Record<string, unknown>>;
  // word/comments.xml, by id.
  commentDefs: Map<string, Record<string, unknown>>;
  /** Each w:moveFrom and w:moveTo of the part, by the move it belongs to. */
  moveNames: Map<Element, string>;
  // The bibliography sources of the custom-XML part, by tag; a CITATION names one.
  bibSources: Map<string, BibSource>;
  // word/footnotes.xml and endnotes.xml by w:id, and the notes the body referenced, in
  // anchor order — the editor keeps them in one section at the document end (notes.ts).
  noteParts: Record<NoteKind, Map<string, Element>>;
  // Bookmark name → note id, for the NOTEREF/PAGEREF fields Word points at a mark
  // inside a note rather than at the anchor in the text.
  noteBookmarks: Map<string, string>;
  // One entry per note; each paragraph of it becomes a `note` block of that id.
  notes: { id: string; kind: NoteKind; label: string | null; text: string; paragraphs: { content: Node[]; styleName: string | null; attrs?: Record<string, unknown> }[] }[];
  // Converting a header/footer part: page fields, no notes, comments or revisions.
  zone?: boolean;
  // The part is a footer, whose top is where the strip below the body starts.
  footer?: boolean;
  // A footer's frames placed below that strip's top, which convertHfPart anchors at the footer's top.
  footerTop?: Set<Record<string, unknown>>;
  // The body's open index field. Word may open one in the paragraph that ends a section
  // and fill it in the next, so it outlives the per-section walk.
  bodyField?: BodyField;
  // The columns of the section being walked, which an index laid out in them takes.
  sectionCols?: { count: number; gapCm: number; separator?: boolean; widths?: string | null } | null;
};

// The bookmark around a note's own reference mark, mapped to the note — the target a
// NOTEREF field names, and the one the export plants there. Only that one addresses the
// note: an ordinary bookmark elsewhere in the note's text marks that text, and reading
// every name in the note as the note made a reference to a caption inside it point at
// the note's number instead. The id matches the one noteRefNode mints for the anchor.
function noteBookmarkNames(parts: Record<NoteKind, Map<string, Element>>): Map<string, string> {
  const out = new Map<string, string>();
  for (const kind of ['footnote', 'endnote'] as NoteKind[]) {
    const marker = `${kind}Ref`;
    for (const [wid, el] of parts[kind]) {
      const open = new Map<string, string>();
      for (const node of Array.from(el.getElementsByTagNameNS(W, '*'))) {
        const id = node.getAttributeNS(W, 'id');
        if (node.localName === 'bookmarkStart') {
          const name = node.getAttributeNS(W, 'name');
          if (name && id) open.set(id, name);
        } else if (node.localName === 'bookmarkEnd') {
          if (id) open.delete(id);
        } else if (node.localName === marker) {
          for (const name of open.values()) if (!out.has(name)) out.set(name, `${kind}${wid}`);
        }
      }
    }
  }
  return out;
}

// The real notes of a part, by w:id: Word's own separator entries carry a w:type and
// are referenced by nothing.
function noteParts(files: Record<string, Uint8Array>, part: string, tag: string): Map<string, Element> {
  const out = new Map<string, Element>();
  const bytes = files[`word/${part}.xml`];
  if (!bytes) return out;
  const root = parseXml(strFromU8(bytes)).documentElement;
  for (const el of Array.from(root.getElementsByTagNameNS(W, tag))) {
    if (el.getAttributeNS(W, 'type')) continue;
    const id = el.getAttributeNS(W, 'id');
    if (id != null) out.set(id, el);
  }
  return out;
}

// ---- units & editor defaults to suppress -----------------------------------
const boundTwips = (tw: number) => boundedLength(tw, 1440 / 2.54);
const twipToCm = (tw: number) => (boundTwips(tw) / 1440) * 2.54;
const twipToPt = (tw: number) => boundTwips(tw) / 20;
const twipToPx = (tw: number) => (boundTwips(tw) / 1440) * 96;
const emuToPx = (emu: number) => boundedLength(emu, 360000) / 9525;
const emuToCm = (emu: number) => boundedLength(emu, 360000) / 360000;
const cmToEmu = (cm: number) => cm * 360000;
const round2 = (v: number) => Math.round(v * 100) / 100;
// A twip length in cm, to the hundredth where that still names the same twip (a length
// typed in cm comes back as typed), else to the thousandth — so it saves back unchanged.
const twipCm = (tw: number) => {
  const cm = round2(twipToCm(tw));
  return Math.round((cm / 2.54) * 1440) === tw ? cm : Math.round(twipToCm(tw) * 1000) / 1000;
};

// A run-level <w:br w:type="page"/> becomes this sentinel inline node in convertInline;
// splitParaAtPageBreaks consumes it (body only) into breakBefore, and it never survives.
const PB_MARKER = '__docxPageBreak__';

// The block types that can open a section: they carry `sectionBreak`/`breakBefore`
// (pageBreak.ts) and both exports write the pair from them.
const SECTION_CARRIERS = new Set(['paragraph', 'heading', 'table', 'tableOfContents']);

const BODY_FONT_SIZE_PT = 12;
// Rounded to half points: that is all Word can store, so it is what our own export
// writes and what an imported heading must be compared against.
const HEADING_SIZES = HEADING_STYLE_OVERRIDES.map((h) => Math.round(lengthToPt(h.fontSize)! * 2) / 2);
// The vertical margins a heading renders with when the block carries none of its own.
const HEADING_MARGINS = HEADING_STYLE_OVERRIDES.map((h) => ({
  topPt: lengthToPt(h.marginTop)!, bottomPt: lengthToPt(h.marginBottom)!,
}));
const HEADING_ITALIC = HEADING_STYLE_OVERRIDES.map((h) => h.italic === true);
const DEFAULT_FONTS = new Set(['times new roman', 'liberation serif']);
// Headings render sans (HEADING_FONT); Word writes Arial, LibreOffice Liberation Sans.
const DEFAULT_HEADING_FONTS = new Set(['arial', 'liberation sans']);
const LIST_LEFT_STEP_CM = 1.27; // matches export/docx.ts
// The 0.635cm hang export/docx.ts writes; any other is the file's own, compared exactly.
const LIST_HANGING_TWIP = 360;
const LIST_INDENT_EPS_CM = 0.05;
const LINK_BLUE = '#0563C1'; // the visual the exporter paints on hyperlink runs

// ---- small DOM helpers ------------------------------------------------------
// Child walks go by sibling and whole-part queries through `list`: jsdom (the tests) answers
// every `length` read of a live collection with a scan of it, so iterating one is quadratic.
const list = <T extends Element>(c: HTMLCollectionOf<T>): T[] => Array.prototype.slice.call(c);
function fc(el: Element | null, localName: string): Element | null {
  for (let c = el?.firstElementChild ?? null; c; c = c.nextElementSibling) if (c.namespaceURI === W && c.localName === localName) return c;
  return null;
}
function fcAll(el: Element, localName: string, ns: string = W): Element[] {
  const out: Element[] = [];
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (c.namespaceURI === ns && c.localName === localName) out.push(c);
  return out;
}
function intAttr(el: Element | null, ns: string, name: string): number | null {
  if (!el) return null;
  const v = ns ? el.getAttributeNS(ns, name) : el.getAttribute(name);
  if (v == null) return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}
function markBidiRuns(wrapper: Element): void {
  const dir = wrapper.getAttributeNS(W, 'val') === 'rtl' ? 'rtl' : 'ltr';
  const val = wrapper.localName === 'bdo' ? `${dir}-override` : dir;
  for (const r of list(wrapper.getElementsByTagNameNS(W, 'r'))) {
    // A box's own paragraphs are not the embedding's text.
    let up = r.parentElement, inBox = false;
    for (; up && up !== wrapper; up = up.parentElement) if (up.localName === 'txbxContent') { inBox = true; break; }
    if (inBox) continue;
    let rPr = fc(r, 'rPr');
    if (!rPr) rPr = r.insertBefore(r.ownerDocument.createElementNS(W, 'w:rPr'), r.firstChild);
    for (const old of Array.from(rPr.children).filter((c) => c.namespaceURI === IMPORT_NS)) rPr.removeChild(old);
    const mark = r.ownerDocument.createElementNS(IMPORT_NS, 'bidi');
    mark.setAttribute('val', val);
    rPr.appendChild(mark);
  }
}
// The w:sdtPr of the opened file's content controls; an element one held names it by its
// place here ('#2', a nested one's after the outer's), until carryControls settles them.
let docSdts: (Element | null)[] = [];
// Those of form controls, which stand alone: their key need not tell equal ones apart.
let docForms = new Set<number>();
let showBoundData: ReturnType<typeof boundDataShower> = () => {};
// The glossary's text for a control's placeholder, which a filled-in one shows once emptied.
let hintNamed: (name: string) => string = () => '';
const sdtRef = (el: Element): string => el.getAttributeNS(IMPORT_NS, 'sdt') ?? '';

// A content control is unwrapped where it stands, in reading order, and named on what it
// held. A form control in a line and a table of contents stay: they are nodes of their own.
function unwrapControls(doc: Document): void {
  for (const sdt of list(doc.getElementsByTagNameNS(W, 'sdt'))) {
    const parent = sdt.parentNode as Element | null;
    const content = fc(sdt, 'sdtContent');
    if (!parent) continue;
    showBoundData(sdt);
    const inline = parent.localName === 'p' || !!content && Array.from(content.children).some((c) => ['r', 'hyperlink', 'ins', 'del', 'fldSimple', 'smartTag'].includes(c.localName));
    if (inline && (sdtIsPlaceholder(sdt) || sdtControl(sdt))) continue;
    const ref = `${sdtRef(sdt)} #${docSdts.push(fc(sdt, 'sdtPr')) - 1}`.trim();
    if (!inline && !zoneOrCell(sdt) && sdtIsToc(sdt)) { sdt.setAttributeNS(IMPORT_NS, 'sdt', ref); continue; }
    if (inline && content) holdEmptyControl(content);
    const kids = Array.from(content?.children ?? []);
    const runs = inline ? kids.flatMap((k) => list(k.getElementsByTagNameNS(W, 'r'))).filter((run) => !boxWithin(run, content!)) : [];
    for (const el of [...kids, ...runs]) el.setAttributeNS(IMPORT_NS, 'sdt', ref);
    for (const k of kids) parent.insertBefore(k, sdt);
    parent.removeChild(sdt);
  }
}
// A control in a line with nothing to show gets a run saying so, which becomes an empty field:
// a node of no width that the control can stand on.
function holdEmptyControl(content: Element): void {
  const all = list(content.getElementsByTagName('*'));
  if (content.textContent || all.some((e) => !['r', 't', 'rPr'].includes(e.localName) && e.closest('rPr') === null)) return;
  const run = all.find((e) => e.localName === 'r') ?? content.appendChild(content.ownerDocument.createElementNS(W, 'w:r'));
  run.appendChild(content.ownerDocument.createElementNS(W, 'w:emptyControl'));
}
// Where no index can stand: its rows are paragraphs there.
function zoneOrCell(el: Element): boolean {
  for (let up = el.parentElement; up; up = up.parentElement) if (up.localName === 'body') return false; else if (!['sdt', 'sdtContent', 'customXml'].includes(up.localName)) return true;
  return true;
}
function boxWithin(el: Element, top: Element): boolean {
  for (let up = el.parentElement; up && up !== top; up = up.parentElement) if (up.localName === 'txbxContent') return true;
  return false;
}

// Settles what the nodes name their controls by (docxSdt.ts), and collects the data parts and
// placeholder texts those controls refer to (docxControlParts.ts), as entries to carry.
function carryControls(roots: unknown, files: Record<string, Uint8Array>, ctx: Ctx): string[] {
  if (!docSdts.length) return [];
  const prs = docSdts.map((el) => readSdtPr(el).map((c) => c.name !== 'rPr' ? c
    : { ...c, kids: c.kids.map((k) => (k.name === 'rStyle' ? { ...k, attrs: { val: ctx.charStyleNames.get(k.attrs.val) ?? k.attrs.val } } : k)) }));
  const entries = prs.map((pr, i) => { const xml = carriedXml(pr); return { k: docForms.has(i) ? signOf(xml) : `${i}-${signOf(xml)}`, pr: xml, was: '' }; });
  const used = new Set<number>();
  const read = (v: unknown) => (String(v).match(/\d+/g) ?? []).map((n) => { used.add(Number(n)); return entries[Number(n)]; });
  const done = new Set<object>();
  for (const doc of docsWithin(roots)) {
    const signs = sdtSigns(doc as Parameters<typeof sdtSigns>[0], read);
    const settle = (at: Record<string, unknown> | undefined, own?: string) => {
      if (at?.docxSdt && !done.has(at)) { done.add(at); at.docxSdt = formatSdt(read(at.docxSdt).map((e) => ({ ...e, was: own ?? signs.get(e.k) ?? '' }))); }
    };
    const walk = (n: Node) => {
      const form = n.type === 'contentControl' ? n.attrs : undefined;
      const at = /^#(\d+)$/.exec(String(form?.docxSdt ?? ''));
      if (form && at && plainForm(prs[Number(at[1])])) delete form.docxSdt;
      settle(form ?? n.attrs, form && signOf(formValue(form)));
      for (const m of n.marks ?? []) if (m.type === 'docxSdt') settle(m.attrs);
      n.content?.forEach(walk);
    };
    walk(doc as Node);
  }
  return controlPartEntries([...used].map((i) => prs[i]), files);
}

// The opened file's theme, for the parts read after it.
let docTheme: DocxTheme | null = null;
let themeTravels = false;

function parseXml(xml: string): Document {
  const doc = parseImportXml(xml, 'docx');
  if (docTheme && /[Tt]heme\w*="/.test(xml)) noteThemeLinks(doc, docTheme, shiftColor, themeTravels);
  // A symbol (w:sym) reads as the text it shows wherever a run's text does (a field's result,
  // a comment, a note's mark); its font and code stay on the element for the run's mark.
  for (const sym of list(doc.getElementsByTagNameNS(W, 'sym'))) {
    const ref: SymbolRef = { font: sym.getAttributeNS(W, 'font') ?? '', char: (sym.getAttributeNS(W, 'char') ?? '').toUpperCase() };
    const t = doc.createElementNS(W, 'w:t');
    t.textContent = shownSymbol(ref);
    t.setAttributeNS(IMPORT_NS, 'font', ref.font);
    t.setAttributeNS(IMPORT_NS, 'char', ref.char);
    sym.replaceWith(t);
  }
  // Custom XML markup and a bidirectional embedding (w:dir, w:bdo) only wrap what they hold,
  // at any level: unwrapped here, or every walk would pass over their content. An embedding
  // leaves its direction on each run it held (outer first, so the innermost wins).
  for (const name of ['customXml', 'dir', 'bdo']) {
    for (const el of list(doc.getElementsByTagNameNS(W, name))) {
      if (name !== 'customXml') markBidiRuns(el);
      const parent = el.parentNode;
      if (!parent) continue;
      for (const c of Array.from(el.childNodes)) {
        if ((c as Element).localName !== 'customXmlPr') parent.insertBefore(c, el);
      }
      parent.removeChild(el);
    }
  }
  unwrapControls(doc);
  // A range marker beside a table's rows or cells moves into the cell paragraph next to it,
  // where the paragraph walk reads it: the walk over rows and cells passes it by.
  const moved = new Set<Element>();
  for (const m of [...RANGE_MARKERS].flatMap((n) => list(doc.getElementsByTagNameNS(W, n)))) {
    const parent = m.parentNode as Element | null;
    if (parent?.namespaceURI !== W || (parent.localName !== 'tbl' && parent.localName !== 'tr')) continue;
    let next = m.nextElementSibling;
    while (next && next.localName !== 'tr' && next.localName !== 'tc') next = next.nextElementSibling;
    let prev = m.previousElementSibling;
    while (prev && prev.localName !== 'tr' && prev.localName !== 'tc') prev = prev.previousElementSibling;
    const nextP = next?.getElementsByTagNameNS(W, 'p')[0];
    const prevPs = prev?.getElementsByTagNameNS(W, 'p');
    if (nextP) {
      let at = nextP.firstElementChild;
      while (at && (at.localName === 'pPr' || moved.has(at))) at = at.nextElementSibling;
      nextP.insertBefore(m, at);
    } else if (prevPs?.length) prevPs[prevPs.length - 1].appendChild(m);
    moved.add(m);
  }
  return doc;
}
const RANGE_MARKERS = new Set(['bookmarkStart', 'bookmarkEnd', 'commentRangeStart', 'commentRangeEnd']);

// ---- entry ------------------------------------------------------------------
export function importDocx(bytes: Uint8Array, convertedImages: ConvertedImages = new Map()): OdtImportResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipArchive(bytes);
  } catch {
    throw new Error(en.importError.docxArchive);
  }
  const docBytes = files['word/document.xml'];
  if (!docBytes) throw new Error(en.importError.docxMissing);

  docTheme = null;
  docSdts = [];
  docForms = new Set();
  showBoundData = boundDataShower(files);
  let hints: ReturnType<typeof placeholderTexts> | null = null;
  hintNamed = (name) => hintLine((hints ??= placeholderTexts(files)).get(name)?.text ?? '');
  const themeDoc = files['word/theme/theme1.xml'] ? parseXml(strFromU8(files['word/theme/theme1.xml'])) : null;
  const ownTheme = carriedTheme(themeDoc);
  // Read whole, also where it is too large or incomplete to travel with the document.
  themeTravels = !!ownTheme;
  docTheme = themeWithSettings(themeDoc, docCompatSwitches(files, 15));
  const docDoc = parseXml(strFromU8(docBytes));
  const pageTheme = ownTheme && pageThemeEntry(docDoc);
  // Word's w:gutterAtTop binds at the top edge; mirror margins keep the gutter inside.
  gutterTop = docSetting(files, 'gutterAtTop') && !docHasMirrorMargins(files);
  const stylesDoc = files['word/styles.xml'] ? parseXml(strFromU8(files['word/styles.xml'])) : null;
  if (stylesDoc) dropMadeUpTocStyles(stylesDoc, docDoc);
  const ownUpdate = ownFile(files) && asksForOwnIndex(docDoc);
  const numberingDoc = files['word/numbering.xml'] ? parseXml(strFromU8(files['word/numbering.xml'])) : null;
  const theme = themeColors(themeDoc);
  const styles = new DocxStyles(stylesDoc, numberingDoc, themeDoc, (holder) => drawingColor(holder, { themeColors: theme }, W14), docSetting(files, 'doNotUseHTMLParagraphAutoSpacing'));
  styles.ownFile = ownFile(files);
  const warnings = new Set<string>();

  const styleNames = new Map<string, string>();
  const defaultStyleId = styles.defaultParagraphStyle();
  const paragraphStyles = [...styles.namedParagraphStyles()];
  const twoQuotes = paragraphStyles.some(([id]) => /^Quotations?$/i.test(id));
  for (const [id, def] of paragraphStyles) styleNames.set(id, twoQuotes && /^Quote$/i.test(id) ? def.name || id : registryName(id, def.name, id === defaultStyleId, styles.headingStyleLevel(id)));
  const charStyleNames = styles.namedCharacterStyles();
  const body = docDoc.getElementsByTagNameNS(W, 'body')[0];
  if (!body) throw new Error(en.importError.docxNoBody);

  const docLangs = documentLanguage(styles.paragraphRun(null), body, warnings);
  // An HTML, RTF or DOCX part standing in for its own content (w:altChunk) is not read.
  if (docDoc.getElementsByTagNameNS(W, 'altChunk').length || Object.keys(files).some((f) => (
    /^word\/[^/]+\.xml$/.test(f) && f !== 'word/document.xml' && /<(\w+:)?altChunk[\s/>]/.test(strFromU8(files[f]))))) {
    warnings.add(WARN.embeddedPartsRemoved);
  }

  // Mid-body sectPr paragraphs delimit sections; a section whose w:cols declares
  // more than one column becomes a columns node (the trailing group is described
  // by the body-final sectPr, covering whole-document multi-column files).
  const groups = splitBodySections(list(body.children));
  const sectPr = fc(body, 'sectPr');
  const contentWidthCm = sectionContentWidthCm(sectPr);
  const leftMarginCm = twipToCm(sideMarginsTw(sectPr).left);
  const rightMarginCm = twipToCm(sideMarginsTw(sectPr).right);
  const ctx: Ctx = { styles, styleNames, usedStyles: new Set(), noteCounts: {}, charStyleNames, usedCharStyles: new Set(), warnings, files, rels: parseRels(files['word/_rels/document.xml.rels']), imageCache: new Map(), convertedImages, listCounters: new Map(), listCounted: new Map(), listKept: new Map(), listOverridden: new Set(), headingNumPr: new Map(), outline: null, outlineNums: [], numLevels: new Map(), bodyNumLevels: new Set(), usedListStyles: new Map(), contentWidthCm, leftMarginCm, rightMarginCm, mirrored: docHasMirrorMargins(files), ...sectionHeightsCm(sectPr), pageRtl: sectPrRtl(groups[0].sectPr ?? sectPr), sectionDir: sectionDirOnly(files, styles), furtherMarked: furtherMarked(files), mainLang: docLangs.main, formulaSigns: wordSigns(docLangs.main ?? 'en', docCompatSwitches(files, 15)), hyphenate: docSetting(files, 'autoHyphenation'), mathJc: docMathJc(files), mathLims: docMathLims(files), tableStyleYields: !(compatSetting(files, 'overrideTableStyleFontSizeAndJustification') ?? wordCompatMode(files) >= 15), compatMode: wordCompatMode(files), accents: themeAccents(themeDoc), themeColors: theme, themeLineWidths: Array.from(themeDoc?.getElementsByTagNameNS(A, 'lnStyleLst')[0]?.children ?? [], (ln) => (Number(ln.getAttribute('w')) || 12700) / 12700), openBookmarks: new Map(), pointBookmarks: new Set(), openComments: new Map(), commentDefs: docxComments(files), moveNames: moveNames(body), bibSources: docxSources(files), citationStyle: docxCitationStyle(files), notes: [], noteParts: {
    footnote: noteParts(files, 'footnotes', 'footnote'),
    endnote: noteParts(files, 'endnotes', 'endnote'),
  }, noteBookmarks: new Map() };
  ctx.noteBookmarks = noteBookmarkNames(ctx.noteParts);
  const headings: Element[] = [];
  for (const p of list(body.getElementsByTagNameNS(W, 'p'))) {
    const heading = headingLevelOf(fc(p, 'pPr'), ctx) != null, np = heading ? null : paragraphNum(p, ctx);
    if (heading) headings.push(p);
    if (np) ctx.bodyNumLevels.add(`${np.numId}:${np.ilvl}`);
  }
  // Which numbering counts the chapters shows once the headings' own ones are read.
  // Another list's item is no chapter: it takes its number from the list around it.
  const chapters = headings.filter((p) => !paragraphNum(p, ctx));
  ctx.outline = outlineFromDocx(ctx, chapters.flatMap((p) => headingNum(fc(p, 'pPr'), ctx) ?? []));
  ctx.outline = withFurtherLists(ctx, chapters);
  const numLevels = numLevelsFor(ctx.outline, chapters.map((p) => ({ level: headingLevelOf(fc(p, 'pPr'), ctx)!, counts: headingCountsOn(fc(p, 'pPr'), headingLevelOf(fc(p, 'pPr'), ctx)!, ctx) })));
  chapters.forEach((p, i) => { if (numLevels[i] != null) ctx.numLevels.set(p, numLevels[i]!); });

  ctx.bodyField = newBodyField();
  const finalSectPr = fc(body, 'sectPr');
  const blocks: Node[] = [];
  const groupCols = groups.map((g) => sectPrColumns(g.sectPr ?? finalSectPr, ctx));
  // A continuous break where the column setup changes only encodes a columns region
  // (the export splits there without opening a section): no section break, and the
  // group shares the previous one's header/footer set. One naming zones of its own opens one.
  const ownZones = (sect: Element | null | undefined) => !!sect
    && (fcAll(sect, 'headerReference').length > 0 || fcAll(sect, 'footerReference').length > 0);
  // So does one with a border, line numbers, a direction or a setup the section it stands in has not.
  const notes = docNoteSettings(files, ctx);
  const setups = groups.map((g) => sectionSetup(g.sectPr ?? finalSectPr, notes));
  const looks = groups.map((g) => sectionLook(g.sectPr ?? finalSectPr, files));
  let lead = 0;
  const colsOnly = groups.map((g, gi) => {
    const only = gi > 0
      && !sectionStartsNewPage(g.sectPr ?? finalSectPr) && !ownZones(g.sectPr ?? finalSectPr)
      && JSON.stringify(groupCols[gi]) !== JSON.stringify(groupCols[gi - 1]) && goesOnLooking(looks[gi], looks[lead])
      && goesOnSetUp(setups[gi], setups[lead]);
    if (!only) lead = gi;
    return only;
  });
  // Whether each group could be marked. The marker is ordinal — the editor counts the
  // blocks carrying it to index the header/footer sets — so a group that carries none
  // must drop its set too, or every later section would render the one before it.
  const marked = groups.map(() => true);
  groups.forEach((g, gi) => {
    // Blocks measure against their own section's text width.
    const sect = g.sectPr ?? finalSectPr;
    ctx.contentWidthCm = sectionContentWidthCm(sect);
    ctx.leftMarginCm = twipToCm(sideMarginsTw(sect).left);
    ctx.rightMarginCm = twipToCm(sideMarginsTw(sect).right);
    Object.assign(ctx, sectionHeightsCm(sect));
    ctx.sectionCols = groupCols[gi];
    // A page break ending the last section moves this one's first block, which keeps its
    // space above there (measured in LibreOffice), unlike one moved within a section.
    const carried = gi > 0 && ctx.breakCarry;
    const inner = convertLinkedBlocks(g.els, ctx);
    if (carried && inner[0] && SECTION_CARRIERS.has(inner[0].type)) inner[0].attrs = { ...(inner[0].attrs ?? {}), breakBefore: 'page' };
    // A section's own w:type says how it begins: a page-starting break (nextPage/odd/even,
    // or the default) puts its first block on a new page; continuous/nextColumn flow on.
    if (gi > 0 && !colsOnly[gi]) {
      // Only these three carry the marker and the page break in front of it (pageBreak.ts),
      // so a section opening with anything else is not modelled as one and keeps the
      // previous section's page setup. Marking a later block instead would break the page
      // inside the section and leave two sections on one page, which the grid cannot draw.
      const first = firstBlockJson(inner[0]);
      if (first && SECTION_CARRIERS.has(first.type)) {
        first.attrs = { ...(first.attrs ?? {}), sectionBreak: true };
        if (sectionStartsNewPage(sect)) first.attrs.breakBefore = 'page';
      } else marked[gi] = false;
    }
    const cols = groupCols[gi];
    if (cols) pushColumnRuns(inner, cols, blocks, ctx);
    else blocks.push(...inner);
  });
  blocks.forEach(countSubListsOn);
  if (blocks.length === 0) blocks.push({ type: 'paragraph' });
  pairAlignedFrames(blocks, Math.floor(cmToPx(ctx.contentWidthCm)));

  // The notes the walk collected, in anchor order, as the one section the editor keeps
  // at the document end.
  if (ctx.notes.length) {
    blocks.push({ type: 'noteSection', content: ctx.notes.flatMap((n) => n.paragraphs.map((p, i) => ({
      type: 'note',
      attrs: { id: n.id, kind: n.kind, label: i ? null : n.label, text: i ? '' : n.text, styleName: p.styleName, ...p.attrs },
      ...(p.content.length ? { content: p.content } : {}),
    }))) });
  }

  // Odd/even pages: a document-level setting (settings.xml), not a section property.
  const oddEven = docHasEvenOddHeaders(files);
  const mirrored = docHasMirrorMargins(files);
  // The document's own page setup is the body-final sectPr's; the margins are the first
  // section's, since that is the pair .tiptap's padding draws and every later section is
  // measured against (Editor.svelte's --pb-section-inset).
  const sect = parseSectPr(finalSectPr, ctx, oddEven);
  // The edge→zone distances are the first section's too, as its zones are.
  const firstSect = parseSectPr(groups[0]?.sectPr ?? finalSectPr, ctx, oddEven);
  // The paper is the *first* section's, as the margins are: a document whose last
  // section is one landscape page is not a landscape document.
  const docPaper = sectPaper(groups[0]?.sectPr ?? finalSectPr);
  // The *first* section's, as the paper and the margins are: a document whose front
  // matter is roman is not a roman document, and vice versa.
  const docNumbering = docxPageNumbering(groups[0]?.sectPr ?? finalSectPr);
  const ownLooks = looks.filter((_, gi) => !colsOnly[gi] && marked[gi]);
  const sectPrs = groups.filter((_, gi) => !colsOnly[gi] && marked[gi]).map((g) => g.sectPr ?? finalSectPr);
  sectionMarks(sectPrs, ctx, files, oddEven, convertedImages).forEach((marks, i) => { ownLooks[i].marks = marks; });
  const hfSections = sectionHfSets(
    sectPrs, ctx, oddEven,
    { ...docPaper, numFormat: docNumbering.format, mirrored, notes })
    .map((s, i, all) => {
      // A part of any kind counts, named here or by the section it links to.
      const has = (kind: 'header' | 'footer') => sectPrs.slice(0, i + 1).some((p) => !!p && fcAll(p, `${kind}Reference`).length > 0);
      ownLooks[i].border = wrapBlankZones(ownLooks[i].border, all[i], { header: has('header'), footer: has('footer') });
      return s;
    })
    .map((s, i) => (i ? { ...s, ...laterLook(ownLooks[i], looks[0]) } : s));
  const first = hfSections[0];
  // A first-page/even zone reserves the header/footer band even when its default is empty;
  // the distance is document-wide, so any section having one is enough.
  const hasHeader = hfSections.some((s) => s.header || (s.differentFirstPage && s.headerFirst) || (s.differentOddEven && s.headerEven)) || ownLooks.some((l) => l.border?.blankHeader);
  const hasFooter = hfSections.some((s) => s.footer || (s.differentFirstPage && s.footerFirst) || (s.differentOddEven && s.footerEven)) || ownLooks.some((l) => l.border?.blankFooter);
  const protection = docProtection(files);
  const decor = docxPageDecor(docDoc, looks[0].border, looks[0].marks);

  const result: OdtImportResult = {
    content: citeBracketsOf(foldSeqChapters({ type: 'doc', content: blocks })),
    styles: collectStyleSheet(ctx),
    notes,
    margins: withMirror(first.margins ?? sect.margins, mirrored),
    rtl: looks[0].rtl,
    decor,
    lineNumbering: looks[0].lineNumbering,
    // The first section's, as the margins and the paper are.
    lineGrid: docxLineGrid(groups[0]?.sectPr ?? finalSectPr),
    foldMarks: docxFoldMarks(files),
    // Word's Layout ▸ Hyphenation.
    hyphenate: docSetting(files, 'autoHyphenation'),
    recordChanges: docRecordsChanges(files),
    recordLock: docRecordLock(files),
    editRestriction: docEditRestriction(files),
    pageNumbering: docNumbering,
    orientation: docPaper.orientation,
    format: docPaper.format,
    tabIntervalCm: docTabInterval(files),
    // Word takes the larger of the two spacings, unless the file turns its HTML spacing
    // off; LibreOffice does the same (probed in 26.8).
    spacingModel: styles.fixedAuto ? 'add' as const : 'max' as const,
    // Word 2013's layout keeps the space above a block the document breaks to a page only at
    // a section start, an older one everywhere (probed in LibreOffice), its own flag nowhere.
    spacingAtPageStart: docSetting(files, 'suppressSpBfAfterPgBrk') ? false : ctx.compatMode >= 15 ? 'sections' : true,
    // Word's switch leaves a space its font's own width, so it is only carried (docxCompat).
    balanceSpaces: false,
    justifyShrink: ctx.compatMode >= 15,
    justifyBeforeBreak: !docSetting(files, 'doNotExpandShiftReturn'),
    rulesOutside: true,
    restartsAnySide: true,
    // A page border holds its own w:bordersDoNotSurround*; without one they are only carried.
    docxCompat: [...docCompatSwitches(files, ctx.compatMode).filter((e) => !(ownUpdate && e.startsWith('<w:updateFields'))).filter((e) => !(ownLooks.some((l) => l.border) && e.startsWith('bordersDoNotSurround'))), ...docFontEntries(files), ...(ownTheme ? [ownTheme] : []), ...(pageTheme ? [pageTheme] : []),
      ...asStated(stylesDoc, () => carriedTableStyles(stylesDoc?.documentElement, (name) => !!builtinTableStyles()[name]))],
    docxProtection: protection,
    header: first.header,
    footer: first.footer,
    headerFirst: first.headerFirst,
    footerFirst: first.footerFirst,
    differentFirstPage: first.differentFirstPage,
    headerEven: first.differentOddEven ? first.headerEven : null,
    footerEven: first.differentOddEven ? first.footerEven : null,
    differentOddEven: first.differentOddEven,
    hfSections,
    headerDistanceCm: hasHeader ? firstSect.headerDistCm : null,
    footerDistanceCm: hasFooter ? firstSect.footerDistCm : null,
    language: docLangs.language,
    languageOther: docLangs.other,
    languageTag: docLangs.main,
    props: { ...docxDocProperties(files), ...withVariables(docxVariables(files)) },
    fonts: extractDocxFonts(files),
    warnings: [...warnings],
  };
  rankRowLevels(result.content as Node);
  throughAtIndent(result.content as Node);
  const parts = carryControls([result.content, result.hfSections, ...HF_ZONE_KEYS.map((k) => result[k])], files, ctx);
  if (parts.length) result.docxCompat = [...result.docxCompat ?? [], ...parts];
  symbolFontsToMarks([result.content, result.hfSections, ...HF_ZONE_KEYS.map((k) => result[k])]);
  keyDrawings([result.content, result.notes, result.hfSections, ...HF_ZONE_KEYS.map((k) => result[k])]);
  pruneImportedMarkers(result as unknown as Parameters<typeof pruneImportedMarkers>[0]);
  return result;
}

// Fonts embedded via word/fontTable.xml: each <w:font> may reference regular/bold/italic/
// bold-italic .odttf binaries (obfuscated). Resolve r:id → package path, read + de-obfuscate.
function extractDocxFonts(files: Record<string, Uint8Array>): EmbeddedFont[] {
  const ftBytes = files['word/fontTable.xml'];
  if (!ftBytes) return [];
  let doc: Document;
  try { doc = parseXml(strFromU8(ftBytes)); } catch { return []; }
  const rels = parseRels(files['word/_rels/fontTable.xml.rels']);
  const embeds: [string, 'normal' | 'bold', 'normal' | 'italic'][] = [
    ['embedRegular', 'normal', 'normal'], ['embedBold', 'bold', 'normal'],
    ['embedItalic', 'normal', 'italic'], ['embedBoldItalic', 'bold', 'italic'],
  ];
  const out: EmbeddedFont[] = [];
  for (const font of Array.from(doc.getElementsByTagNameNS(W, 'font'))) {
    const family = font.getAttributeNS(W, 'name');
    if (!family) continue;
    for (const [tag, weight, style] of embeds) {
      const el = fc(font, tag);
      const rel = el ? rels.get(el.getAttributeNS(R, 'id') ?? '') : undefined;
      if (!el || !rel || rel.external) continue;
      const data = files['word/' + rel.target.replace(/^\/+/, '')];
      if (!data) continue;
      const key = el.getAttributeNS(W, 'fontKey');
      out.push({ family, weight, style, data: key ? deobfuscateOdttf(data, key) : data });
    }
  }
  return out;
}

// LibreOffice (probed, Linux) substitutes a missing family the font table declares swiss
// by a sans face, and any other by a serif one: neither modern nor a fixed pitch is mono.
function docxFontClasses(files: Record<string, Uint8Array>): Record<string, FontClass> | undefined {
  const ftBytes = files['word/fontTable.xml'];
  if (!ftBytes) return undefined;
  let doc: Document;
  try { doc = parseXml(strFromU8(ftBytes)); } catch { return undefined; }
  const out: Record<string, FontClass> = {};
  for (const font of Array.from(doc.getElementsByTagNameNS(W, 'font'))) {
    const family = font.getAttributeNS(W, 'name');
    if (family && fc(font, 'family')?.getAttributeNS(W, 'val') === 'swiss' && !nameFontClass(family)) out[family] = 'sans';
  }
  return Object.keys(out).length ? out : undefined;
}

// What the font table says of each font, carried to the next DOCX save.
function docFontEntries(files: Record<string, Uint8Array>): string[] {
  const bytes = files['word/fontTable.xml'];
  if (!bytes) return [];
  try { return orderedCompat(carriedFontsXml(parseXml(strFromU8(bytes)).documentElement)); } catch { return []; }
}

function parseRels(bytes: Uint8Array | undefined): Map<string, RelInfo> {
  const map = new Map<string, RelInfo>();
  if (!bytes) return map;
  let doc: Document;
  try { doc = parseXml(strFromU8(bytes)); } catch { return map; }
  for (const rel of Array.from(doc.getElementsByTagNameNS(PKG_REL, 'Relationship'))) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    if (id && target) map.set(id, { target, external: rel.getAttribute('TargetMode') === 'External' });
  }
  return map;
}

// The default style's three languages (docDefaults included), and which is the main one.
function documentLanguage(run: RunProps, body: Element, warnings: Set<string>): { language: DocumentLanguage | null; main: string | null; other: string | null } {
  const text = body.textContent ?? '';
  const { main, other } = mainOfSlots({ west: run.lang ?? null, asian: run.langEastAsia ?? null, complex: run.langBidi ?? null },
    dominantScript(text), COMPLEX_SCRIPT_RE.test(text) && !ASIAN_SCRIPT_RE.test(text));
  if (!main) return { language: null, main, other };
  const code = codeForTag(main);
  if (!code) warnings.add(WARN.noDictionary(main));
  return { language: code ?? NO_LANGUAGE, main, other };
}

// ---- block conversion (paragraphs, lists, tables) --------------------------
// An index row runs its page number out to a right tab stop, and the dots in between are
// that stop's leader. The field opens on its own first row, so the look sits on the very
// paragraph the node is built from.
function rowStop(el: Element, ctx: Ctx) {
  const tabs = fc(fc(el, 'pPr'), 'tabs');
  return (tabs ? readTabStops(tabs).find((t) => t.align === 'right') : undefined)
    ?? ctx.styles.paragraphTabs(styleIdOf(fc(el, 'pPr'), ctx)).find((t) => t.align === 'right');
}

function tocRowTab(el: Element, ctx: Ctx): { leader?: string | null; tabPosCm?: number } {
  const stop = rowStop(el, ctx);
  if (!stop) return {};
  const pos = stopPos(stop, ctx);
  // A stop without one is an index whose rows have no fill; dots are the attr's default.
  return { ...(stop.leader === '.' ? {} : { leader: stop.leader ?? null }), ...(pos != null ? { tabPosCm: pos } : {}) };
}

// A stop at the text width (or the column's, in columns) is where a row's number lands
// anyway, so it names no position of its own — the ODF side suppresses it the same way.
function stopPos(stop: { pos: number }, ctx: Ctx): number | null {
  const own = [ctx.contentWidthCm, columnWidthCm(ctx)].every((edge) => Math.abs(stop.pos - edge) > 0.05);
  return stop.pos > 0 && own ? stop.pos : null;
}

// A contents row's own leader, which rankRowLevels turns into its level's.
const rowStops = new WeakMap<TocEntry, { leader: string | null; pos: number | null }>();

// The width of one column of the section being read: the text width outside columns.
function columnWidthCm(ctx: Ctx): number {
  const cols = ctx.sectionCols;
  return cols ? (ctx.contentWidthCm - cols.gapCm * (cols.count - 1)) / cols.count : ctx.contentWidthCm;
}

// A TOC is a `TOC` field spanning several paragraphs, each entry a nested PAGEREF field,
// so field depth is tracked (across one convertBlocks call) to match the TOC's own end.
type TocFieldState = { fieldDepth: number; tocDepth: number; instr: string[] };
type BodyField = { state: TocFieldState; into: { entries: TocEntry[]; kind: IndexKind; pages: boolean; separator: string; node: Node } | null };
const newBodyField = (): BodyField => ({ state: { fieldDepth: 0, tocDepth: -1, instr: [] }, into: null });

// INDEX's \c is its column count (a TOC's names a caption label instead).
function indexColumns(instr: string): { columns?: number } {
  const n = Number(/\\c\s+"?\s*(\d+)/.exec(instr)?.[1]);
  return n > 1 ? { columns: Math.min(n, 3) } : {};
}

// `\n` drops the page numbers: of every level, or of a contents' levels in its range
// (`\n 1-1`), which the editor keeps as `pagelessLevels`. Only the off state is carried,
// as on the ODF side, where it is the entry template's missing page number.
const tocPageNumbers = (instr: string): { pageNumbers?: false; pagelessLevels?: number[] } => {
  if (!/\\n\b/.test(instr)) return {};
  // A range short of the contents' levels leaves the others their numbers.
  const m = /\\n\s+"?\s*(\d+)\s*-\s*(\d+)/.exec(instr);
  const [from, to] = m ? [Number(m[1]), Number(m[2])] : [1, MAX_HEADING_LEVEL];
  if (!/^\s*TOC\b/i.test(instr) || /\\c\b/.test(instr) || (from <= 1 && to >= Math.min(9, deepestLevel(instr)))) return { pageNumbers: false };
  const levels = Array.from({ length: Math.max(0, (to >= 9 ? MAX_HEADING_LEVEL : to) - from + 1) }, (_, i) => from + i);
  return levels.length ? { pagelessLevels: levels } : {};
};

// The TOC field's \c switch names a caption label, which makes it a list of figures or
// tables rather than a contents. Word's own labels and LibreOffice's travel alike.
function tocIndexKind(instr: string): IndexKind {
  // INDEX is Word's alphabetical index, BIBLIOGRAPHY its source list; the rest are TOC
  // fields differing by \\c.
  if (/\bBIBLIOGRAPHY\b/.test(instr)) return 'bibliography';
  if (/\bINDEX\b/.test(instr)) return 'alphabetical';
  const cat = tocCaptionLabel(instr);
  return cat === 'table' ? 'tables' : cat ? 'figures' : 'toc';
}

const tocCaptionLabel = (instr: string): string | null => {
  const m = /\\c\s+"?([^"\\]+)/.exec(instr) ?? /\\a\s+"?([^"\\]+)/.exec(instr);
  return m ? seqCategoryFromName(m[1]) : null;
};

// The index attrs the TOC field's switches carry beyond its family: the caption counter
// of a list of anything but figures or tables, and a contents' additional styles (`\t`)
// and whether its entries link (`\h`).
function tocSwitchAttrs(instr: string, ctx: Ctx): Record<string, unknown> {
  if (/\bBIBLIOGRAPHY\b/.test(instr)) return {};
  if (/\bINDEX\b/.test(instr)) {
    const kept = indexSwitches(instr);
    return kept ? { fieldSwitches: kept } : {};
  }
  const cat = tocCaptionLabel(instr), carried = carriedSwitches(instr);
  const own = carried ? { fieldSwitches: carried } : {};
  if (cat) return { ...own, ...(cat !== 'table' && cat !== 'figure' ? { seqCategory: cat } : {}) };
  const out: Record<string, unknown> = own;
  if (!/\\h\b/.test(instr)) out.links = false;
  const { from, to, outline } = headingRange(instr);
  out.maxLevel = to;
  if (from > 1) out.minLevel = from;
  if (!outline && !(ctx.styles.ownFile && olderOwnContents(instr))) out.outline = false;
  const styles = listedStyles(instr).map(({ name, level }) => {
    const style = listedStyleName(name, ctx);
    return { style, level, ...(style.toLowerCase() !== name.toLowerCase() ? { name } : {}) };
  });
  if (styles.length) out.sourceStyles = styles;
  return out;
}

// The registry's name for a style a field names. A localized program writes its own name
// ("Überschrift 1"), which the file has at most in the style's id, cut to ASCII letters.
function listedStyleName(name: string, ctx: Ctx): string {
  const ascii = name.replace(/[^a-z0-9]/gi, '');
  const id = ctx.styles.namedStyleId(name) ?? (ascii ? ctx.styles.namedStyleId(ascii) : null);
  if (id) ctx.usedStyles.add(id);
  const heading = id ? null : LOCAL_HEADING.exec(name);
  return (id && ctx.styleNames.get(id)) ?? (heading ? `Heading ${heading[1]}` : LOCAL_STYLES.find(([, own]) => own.test(name))?.[0] ?? name);
}
// For a file saved here, whose style ids are the registry's again.
const LOCAL_STYLES: [string, RegExp][] = [
  ['Title', /^(?:titel|titre|título|titolo)$/i], ['Subtitle', /^(?:untertitel|sous-titre|subtítulo|sottotitolo)$/i], ['Body Text', /^(?:textkörper|corps de texte)$/i],
];
const LOCAL_HEADING = /^(?:heading|überschrift|titre|título|titolo|kop|rubrik|overskrift|otsikko|nagłówek|nadpis|címsor|başlık|заголовок|見出し|标题|標題|제목)\s*([1-9])$/i;

// Whether the request to update the fields on opening is this program's: its older files
// asked for every index, finished or not, marking the field by w:dirty as well.
const asksForOwnIndex = (doc: Document): boolean => Array.from(doc.getElementsByTagNameNS(W, 'fldChar')).some((c) =>
  /^(1|true|on)$/.test(c.getAttributeNS(W, 'dirty') ?? '')
  && /^ (TOC|INDEX|BIBLIOGRAPHY)\b/.test(c.parentElement?.nextElementSibling?.textContent ?? ''));

// A recorded deletion keeps a field's instruction in w:delInstrText, read the same.
const instrTextOf = (el: Element, pick: (instr: Element) => boolean = () => true): string =>
  Array.from(el.getElementsByTagNameNS(W, '*')).filter(i => (i.localName === 'instrText' || i.localName === 'delInstrText') && pick(i))
    .map(i => i.textContent ?? '').join('');

// A cell's own formula field: `=SUM(ABOVE)`, written either way a field can be. Its
// picture switch is the number format (`\@` for a date), not part of the formula.
function cellFormulaOf(tc: Element, signs: FormulaSigns, pick?: (instr: Element) => boolean): { formula: string; format: CellFormat | null } {
  const instrs = [
    instrTextOf(tc, pick),
    ...Array.from(tc.getElementsByTagNameNS(W, 'fldSimple')).map(f => f.getAttributeNS(W, 'instr') ?? ''),
  ];
  const found = instrs.find(i => /^\s*=\s*\S/.test(i));
  if (!found) return { formula: '', format: null };
  const picture = /\\[#@]\s*"([^"]*)"/.exec(found);
  return {
    formula: fromWordFormula(found.replace(/\\[#@]\s*"[^"]*"/, ''), signs),
    format: picture ? cellFormatFromCode(picture[1]) : null,
  };
}

// The recorded deletion around an element of a cell.
function deletionAround(el: Element): Element | null {
  for (let e = el.parentElement; e && e.localName !== 'tc'; e = e.parentElement) if (e.namespaceURI === W && (e.localName === 'del' || e.localName === 'moveFrom')) return e;
  return null;
}

// A formula deleted while recording is what the cell counted by: its struck result says so.
function markFormerFormula(tc: Element, blocks: Node[], signs: FormulaSigns): void {
  const { formula, format } = cellFormulaOf(tc, signs, (i) => !!deletionAround(i));
  const del = formula && Array.from(tc.getElementsByTagNameNS(W, 'delInstrText')).map(deletionAround).find(Boolean);
  if (!del) return;
  const id = del.getAttributeNS(W, 'id') ?? '', author = del.getAttributeNS(W, 'author') ?? '', date = docxTime(del);
  const walk = (node: Node): void => {
    for (const mark of node.type === 'text' ? node.marks ?? [] : []) {
      const a = mark.attrs ?? {};
      if (mark.type === 'deletion' && (a.id === id || (a.author === author && a.date === date))) mark.attrs = { ...a, cell: { formula, cellFormat: format } };
    }
    node.content?.forEach(walk);
  };
  blocks.forEach(walk);
}

// `closedAt` is the index of the run whose end closes the TOC field: the runs after it
// are the paragraph's own text again.
function scanTocField(p: Element, st: TocFieldState): { emit: boolean; closedAt: number } {
  let emit = false;
  let closedAt = -1;
  for (const [ri, r] of Array.from(p.getElementsByTagNameNS(W, 'r')).entries()) {
    for (const c of Array.from(r.children)) {
      if (c.namespaceURI !== W) continue;
      if (c.localName === 'fldChar') {
        const t = c.getAttributeNS(W, 'fldCharType');
        if (t === 'begin') { st.fieldDepth++; st.instr[st.fieldDepth] = ''; }
        else if (t === 'end') {
          if (st.tocDepth === st.fieldDepth) { st.tocDepth = -1; closedAt = ri; }
          st.instr[st.fieldDepth] = '';
          st.fieldDepth = Math.max(0, st.fieldDepth - 1);
        }
      } else if (c.localName === 'instrText' && st.fieldDepth > 0) {
        st.instr[st.fieldDepth] += c.textContent ?? '';
        if (st.tocDepth < 0 && /\b(TOC|INDEX|BIBLIOGRAPHY)\b/.test(st.instr[st.fieldDepth])) {
          st.tocDepth = st.fieldDepth;
          emit = true;
        }
      }
    }
  }
  return { emit, closedAt };
}

// The paragraph's runs up to and including run `at` (`head`) or only those after it.
function splitRunsAt(p: Element, at: number, head: boolean): Element {
  const copy = p.cloneNode(true) as Element;
  Array.from(copy.getElementsByTagNameNS(W, 'r')).forEach((r, i) => {
    if (head ? i > at : i <= at) r.parentNode?.removeChild(r);
  });
  return copy;
}

// docx-lib (and Word) wrap a TOC in a content control; detect it by its gallery type or
// a TOC field instruction inside its content.
function sdtIsToc(sdt: Element): boolean {
  const gallery = fc(sdt, 'sdtPr')?.getElementsByTagNameNS(W, 'docPartGallery')[0];
  const named = !!gallery && /table of contents/i.test(gallery.getAttributeNS(W, 'val') ?? '');
  const content = fc(sdt, 'sdtContent');
  if (!content || !Array.from(content.getElementsByTagNameNS(W, 'instrText')).some(i => /\bTOC\b/.test(i.textContent ?? ''))) return named;
  // A control with more in it than the field and its heading is no table of contents.
  let depth = 0, begun = false, beside = 0;
  for (const p of Array.from(content.children)) {
    if (p.localName !== 'p') return false;
    const inside = depth > 0;
    for (const c of Array.from(p.getElementsByTagNameNS(W, 'fldChar'))) {
      const type = c.getAttributeNS(W, 'fldCharType');
      depth += type === 'begin' ? 1 : type === 'end' ? -1 : 0;
      begun ||= type === 'begin';
    }
    if (!inside && !depth && (p.textContent ?? '').trim() && !p.getElementsByTagNameNS(W, 'fldChar').length && (begun || ++beside > 1)) return false;
  }
  return true;
}

// The heading Word caches above a TOC's entries ("Inhalt", "Sommaire", …): the control's
// first paragraph, when it is plain text rather than part of the field itself.
function tocHeading(content: Element | null): Element | null {
  const first = content ? fcAll(content, 'p')[0] : null;
  if (!first || first.getElementsByTagNameNS(W, 'fldChar').length || first.getElementsByTagNameNS(W, 'instrText').length) return null;
  const text = (first.textContent ?? '').trim();
  return text && text.length <= 60 ? first : null;
}

// One cached row of an index field: its text up to the last tab, the page number after
// it, the level from its entry style. The index shows these as saved until updated.
function cachedIndexEntry(p: Element, ctx: Ctx, kind: IndexKind, pages: boolean, separator = ', '): TocEntry | null {
  let text = '';
  for (const r of Array.from(p.getElementsByTagNameNS(W, 'r'))) {
    for (const c of Array.from(r.children)) {
      if (c.namespaceURI === W && c.localName === 't') text += c.textContent ?? '';
      else if (c.namespaceURI === W && c.localName === 'tab') text += '\t';
    }
  }
  // An INDEX field without \e puts ", " before the numbers instead of a tab, or what \e says.
  const between = separator.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') || '\\s';
  const comma = pages && kind === 'alphabetical' && !text.includes('\t') ? new RegExp(`\\s*${between}\\s*(?=(?:\\d+|- \\d+ -|[ivxlcdm]+)(?:\\s*[,;–-]\\s*(?:\\d+|- \\d+ -|[ivxlcdm]+))*\\s*$)`).exec(text) : null;
  const cut = comma ? comma.index : pages ? text.lastIndexOf('\t') : -1;
  // A tab inside the text stays one: it sets the title at the level's hanging indent.
  const body = (cut < 0 ? text : text.slice(0, cut)).replace(/\t+/g, '\t').trim();
  const tail = cut < 0 ? '' : text.slice(cut + (comma ? comma[0].length : 1));
  // An alphabetical row may print a cross-reference after its pages.
  const { nums, see } = kind === 'alphabetical' ? parseIndexPages(tail)
    : { nums: tail.trim() ? [pagePrint(tail)] : [], see: '' };
  if (!body) return null;
  // A style the file names but does not define still says its level in its id (TOC2).
  const named = fc(fc(p, 'pPr'), 'pStyle'), id = (named && wVal(named)) ?? styleIdOf(null, ctx) ?? '';
  const name = ctx.styleNames.get(id);
  const levelMatch = name ? INDEX_LEVEL_STYLES[kind]?.exec(name) : /(\d+)$/.exec(id);
  const level = Number(levelMatch?.[1]) || 1;
  const indent = levelMatch ? null : intAttr(fc(fc(p, 'pPr'), 'ind'), W, 'left') ?? intAttr(fc(fc(p, 'pPr'), 'ind'), W, 'start') ?? ctx.styles.styleIndentTwip(id) ?? 0;
  // An alphabetical row with no number is a letter row, which is no entry, or — in a
  // level's own style — a term heading its subentries, which lists no page (`pages: []`).
  if (kind === 'alphabetical' && pages && !nums.length) {
    if (!levelMatch && !see) return null;
    const head: TocEntry = { text: body, level: Math.min(MAX_HEADING_LEVEL, level), page: 1, pages: [], ...(see ? { see } : {}) };
    rowLooks.set(head, rowLook(p, ctx, body.includes('\t')));
    return head;
  }
  const entry: TocEntry = { text: body, level: Math.min(MAX_HEADING_LEVEL, level), page: nums[0] ?? 1, ...(nums.length > 1 ? { pages: nums } : {}), ...(see ? { see } : {}) };
  const anchor = kind === 'alphabetical' || kind === 'bibliography' ? null : p.getElementsByTagNameNS(W, 'hyperlink')[0]?.getAttributeNS(W, 'anchor');
  if (anchor) entry.anchor = anchor;
  if (indent != null) rowIndents.set(entry, indent);
  rowLooks.set(entry, rowLook(p, ctx, body.includes('\t')));
  return entry;
}

// A row's style and direct formatting, read by the paragraph reader off its w:pPr and its
// first words' w:rPr. Word draws a row without the Hyperlink character style it writes there.
const rowLooks = new WeakMap<TocEntry, RowLook>();
function rowLook(p: Element, ctx: Ctx, tabbed: boolean): RowLook {
  const bare = p.cloneNode(false) as Element;
  const ppr = fc(p, 'pPr');
  if (ppr) bare.append(ppr.cloneNode(true));
  const words = Array.from(p.getElementsByTagNameNS(W, 't')).find((t) => (t.textContent ?? '').trim());
  if (words) {
    const run = words.parentElement!.cloneNode(false) as Element, rpr = fc(words.parentElement, 'rPr')?.cloneNode(true) as Element | undefined;
    fc(rpr ?? null, 'rStyle')?.remove();
    run.append(...(rpr ? [rpr] : []), words.cloneNode(true));
    bare.append(run);
  }
  const para = convertParagraph(bare, ctx, 'body', false);
  const id = styleIdOf(ppr, ctx);
  const name = id === ctx.styles.defaultParagraphStyle() ? null : ctx.styleNames.get(id ?? '') ?? null;
  if (name && id) ctx.usedStyles.add(id);
  return {
    style: name === DEFAULT_STYLE ? null : name, format: rowFormatOf(para, para.content?.find((n) => n.type === 'text')?.marks),
    dir: para.attrs?.dir,
    ...(tabbed ? { tabs: rowTabs(para.attrs?.tabStops, formatTabStops(ctx.styles.paragraphTabs(id))) } : {}),
  };
}

// Rows whose style names no level (a web export's own) take it from how far in they sit,
// as they are drawn: the least indented is level 1. Run once an index has all its rows.
const rowIndents = new WeakMap<TocEntry, number>();
function rankRowLevels(node: Node): void {
  if (node.type === 'tableOfContents' && Array.isArray(node.attrs?.entries)) {
    const entries = node.attrs.entries as TocEntry[];
    const indents = [...new Set(entries.map((e) => rowIndents.get(e)).filter((v): v is number => v != null))].sort((a, b) => a - b);
    if (indents.length > 1) for (const e of entries) {
      const at = rowIndents.get(e);
      if (at != null) e.level = Math.min(MAX_HEADING_LEVEL, indents.indexOf(at) + 1);
    }
    // A level whose rows lead otherwise than the index: the first such row's leader.
    const base = 'leader' in node.attrs ? node.attrs.leader : '.';
    const own: (string | null)[] = [];
    for (const e of entries) {
      const mine = rowStops.get(e)?.leader;
      if (mine === undefined || mine === base || own[e.level - 1] != null) continue;
      own[e.level - 1] = mine ?? '';
    }
    if (own.length) node.attrs.levelLeaders = Array.from(own, (l) => l ?? null);
    const stops: (number | null)[] = [];
    for (const e of entries) {
      const stop = rowStops.get(e);
      if (stop && stops[e.level - 1] === undefined) stops[e.level - 1] = stop.pos;
    }
    const tabs = ownLevelTabs(stops, (node.attrs.tabPosCm as number | undefined) ?? null);
    if (tabs) node.attrs.levelTabs = tabs;
    const rows = entries.flatMap((e) => { const look = rowLooks.get(e); return look ? [{ level: e.level, look }] : []; });
    Object.assign(node.attrs, levelLooks(rows, node.attrs.levelStyles), rowsDir(rows.map((r) => r.look.dir)));
  }
  for (const c of node.content ?? []) rankRowLevels(c);
}

// A run-through frame whose x is its paragraph's left indent stands at the text edge,
// where the editor draws one with no x of its own: that is how the export writes it.
function throughAtIndent(node: Node): void {
  if (node.type === 'listItem' || node.type === 'taskItem') return;
  const indent = (node.type === 'paragraph' || node.type === 'heading') && typeof node.attrs?.indent === 'number' ? node.attrs.indent : 0;
  for (const c of node.content ?? []) {
    const a = c.attrs;
    if (indent > 0 && a?.wrap === 'through' && !a.wrapFromPage && !a.wrapFromBody
      && typeof a.wrapOffset === 'number' && Math.abs(a.wrapOffset - indent) < 0.01) delete a.wrapOffset;
    else throughAtIndent(c);
  }
}

// Word's own cursor bookkeeping, never a reference target.
const BOOKMARK_SKIP = new Set(['_GoBack']);

// w:bookmarkStart/w:bookmarkEnd sit beside runs, beside paragraphs, or split across
// both, so both walks feed the same open-range map. Returns true when the element was
// one of them.
function trackBookmark(el: Element, ctx: Ctx): boolean {
  if (el.localName === 'bookmarkStart') {
    const id = el.getAttributeNS(W, 'id');
    const name = el.getAttributeNS(W, 'name');
    if (id && name && !BOOKMARK_SKIP.has(name)) ctx.openBookmarks.set(id, { name, used: false });
    return true;
  }
  if (el.localName === 'bookmarkEnd') {
    const id = el.getAttributeNS(W, 'id');
    const open = id ? ctx.openBookmarks.get(id) : undefined;
    // A bookmark Word set on a point rather than a range — what it writes for a
    // "current position" target — has no text to mark, so the next run carries it.
    if (open && !open.used) ctx.pointBookmarks.add(open.name);
    if (id) ctx.openBookmarks.delete(id);
    return true;
  }
  return false;
}

// w:commentRangeStart/-End bracket the annotated runs; w:commentReference marks the
// anchor and needs no handling. Returns true when the element was one of the three.
function trackComment(el: Element, ctx: Ctx): boolean {
  if (el.localName === 'commentRangeStart') {
    const id = el.getAttributeNS(W, 'id');
    const def = id ? ctx.commentDefs.get(id) : undefined;
    if (id && def) ctx.openComments.set(id, def);
    return true;
  }
  if (el.localName === 'commentRangeEnd') {
    const id = el.getAttributeNS(W, 'id');
    if (id) ctx.openComments.delete(id);
    return true;
  }
  return el.localName === 'commentReference';
}

// The range markers inside content the import collapses or skips: its text is gone, the
// ranges it opens or closes are not, or a missed end would run to the document end.
function trackRanges(el: Element, ctx: Ctx): void {
  for (const m of Array.from(el.getElementsByTagNameNS(W, '*'))) if (!trackBookmark(m, ctx)) trackComment(m, ctx);
}

// Every comment the run sits in: ranges overlap, and each is a mark of its own.
function openCommentMarks(ctx: Ctx): Mark[] {
  return Array.from(ctx.openComments.values(), (attrs) => ({ type: 'comment', attrs }));
}

// Every bookmark the run sits in, plus the point bookmarks waiting for a run to land on.
function openBookmarkMarks(ctx: Ctx): Mark[] {
  const names = new Set<string>();
  for (const open of ctx.openBookmarks.values()) { open.used = true; names.add(open.name); }
  for (const name of ctx.pointBookmarks) names.add(name);
  ctx.pointBookmarks.clear();
  return [...names].map((name) => ({ type: 'bookmark', attrs: { name } }));
}

// Word's drop cap is a framed paragraph of its own holding the letters (w:framePr
// w:dropCap); its runs move into the paragraph after it, which carries the cap. Their
// size and lowering only fitted the frame, so they go.
const DROP_CAPS = new WeakMap<Element, DropCap>();
const DROP_CAP_CHANGES = new WeakMap<Element, Element>();
function mergeDropCaps(children: Element[]): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < children.length; i++) {
    const el = children[i];
    const next = children[i + 1];
    const ppr = el.namespaceURI === W && el.localName === 'p' ? fc(el, 'pPr') : null;
    const frame = ppr ? fc(ppr, 'framePr') : null;
    const kind = frame?.getAttributeNS(W, 'dropCap');
    if (!frame || (kind !== 'drop' && kind !== 'margin') || next?.namespaceURI !== W || next.localName !== 'p') { out.push(el); continue; }
    // Struck letters are the cap too: a recorded deletion does not undo the frame.
    const shown = (p: Element) => Array.from(p.getElementsByTagNameNS(W, '*'), (t) => (t.localName === 't' || t.localName === 'delText' ? t.textContent ?? '' : '')).join('');
    const text = shown(el);
    if (!text) { out.push(el); continue; }
    // A character style on every letter is the cap's own, unless the text it was cut from
    // goes on in it: then it is that run's style, which the letters keep.
    const rStyleOf = (r: Element | undefined) => (r ? fc(fc(r, 'rPr'), 'rStyle')?.getAttributeNS(W, 'val') ?? '' : '');
    const styles = new Set(Array.from(el.getElementsByTagNameNS(W, 'r'), rStyleOf));
    const runOn = rStyleOf(next.getElementsByTagNameNS(W, 'r')[0]);
    const style = styles.size === 1 && [...styles][0] !== runOn ? [...styles][0] : '';
    let nextPpr = fc(next, 'pPr');
    const anchor = nextPpr ? nextPpr.nextSibling : next.firstChild;
    // The run the letters were cut from goes on in the next paragraph: its own size and
    // raise are theirs.
    const runOnPr = fc(next.getElementsByTagNameNS(W, 'r')[0] ?? null, 'rPr');
    for (const child of Array.from(el.childNodes)) {
      if (child === ppr) continue;
      if (child.nodeType === 1) {
        for (const rPr of Array.from((child as Element).getElementsByTagNameNS(W, 'rPr')))
          for (const drop of ['sz', 'szCs', 'position', ...(style ? ['rStyle'] : [])]) {
            const own = fc(rPr, drop);
            if (!own) continue;
            const kept = drop === 'rStyle' ? null : fc(runOnPr, drop);
            if (kept) own.replaceWith(kept.cloneNode(true)); else own.remove();
          }
      }
      next.insertBefore(child, anchor);
    }
    const brk = fc(ppr!, 'pageBreakBefore');
    if (brk) {
      if (!nextPpr) { nextPpr = next.ownerDocument.createElementNS(W, 'w:pPr'); next.insertBefore(nextPpr, next.firstChild); }
      if (!fc(nextPpr, 'pageBreakBefore')) nextPpr.appendChild(brk);
    }
    // Letters up to a space are the whole word, which a cap of letters cannot say otherwise.
    const after = shown(next).slice(text.length);
    const chars = letters(text).length;
    const space = Number(frame.getAttributeNS(W, 'hSpace'));
    const cap = normalizeDropCap({ lines: Number(frame.getAttributeNS(W, 'lines') ?? 3), length: chars > 1 && /^\s/.test(after) ? 0 : chars,
      distance: space > 0 ? twipCm(space) : 0, style: style || null });
    if (cap) DROP_CAPS.set(next, cap);
    const change = fc(ppr!, 'pPrChange');
    if (cap && change) DROP_CAP_CHANGES.set(next, change);
  }
  return out;
}

// The INCLUDETEXT source each body element lies in (an outermost field from its begin to
// its end, across paragraphs), else null: Word's form of a linked section.
function includeTextSpans(els: Element[]): (string | null)[] {
  const stack: { instr: string; source: string | null }[] = [];
  let active: string | null = null;
  return els.map((el) => {
    let seen = active;
    const walk = (n: Element) => {
      for (const c of Array.from(n.children)) {
        if (c.namespaceURI === W && c.localName === 'fldChar') {
          const t = c.getAttributeNS(W, 'fldCharType');
          if (t === 'begin') stack.push({ instr: '', source: null });
          else if (t === 'separate' && stack.length) {
            const top = stack[stack.length - 1];
            top.source = stack.length === 1 ? includeTextSource(top.instr) : null;
            if (top.source) seen = active = top.source;
          } else if (t === 'end' && stack.pop()?.source) active = null;
        } else if (c.namespaceURI === W && c.localName === 'instrText' && stack.length) stack[stack.length - 1].instr += c.textContent ?? '';
        else walk(c);
      }
    };
    walk(el);
    return seen;
  });
}

// The body's blocks, each run inside one INCLUDETEXT field carrying that field's source.
function convertLinkedBlocks(els: Element[], ctx: Ctx): Node[] {
  const spans = includeTextSpans(els);
  if (spans.every((s) => !s)) return convertBlocks(els, ctx, 'body');
  const out: Node[] = [];
  for (let i = 0; i < els.length;) {
    let j = i + 1;
    while (j < els.length && spans[j] === spans[i]) j++;
    const blocks = convertBlocks(els.slice(i, j), ctx, 'body');
    out.push(...(spans[i] ? withLink(blocks, spans[i]) : blocks));
    i = j;
  }
  return out;
}

function convertBlocks(children: Element[], ctx: Ctx, kind: BlockKind, boldByDefault = false): Node[] {
  children = mergeDropCaps(children);
  const out: Node[] = [];
  // `textTwip`: where the level's item text starts, which a further paragraph of an item lines up with.
  const stack: { ilvl: number; numId: number; list: Node; textTwip: number | null; hang: number | null; at: number; from: number }[] = [];
  // A page break ending one paragraph moves the next block to a new page (breakBefore).
  // Only SECTION_CARRIERS hold it; any other block kind clears it (break dropped).
  let breakPending = false;
  // A column break ending a paragraph moves the next one; any other block drops it.
  let columnPending = false;
  const applyBreakBefore = (node: Node | undefined) => {
    if (node && SECTION_CARRIERS.has(node.type)) {
      node.attrs = { ...(node.attrs ?? {}), breakBefore: 'page', ...breakCharSpace(node) };
    }
  };
  // Table-of-contents field tracking (see scanTocField). A TOC node is emitted for the
  // body only; its cached paragraphs (a bibliography's table rows) become its entries.
  const field = kind === 'body' && ctx.bodyField ? ctx.bodyField : newBodyField();
  const tocState = field.state;
  // Floating tables, each with the place in `out` its anchor follows (floatingTableBox).
  const floatBoxes: { box: Node; at: number }[] = [];

  // The last ordered list `out` took, which a later one of the same numId continues.
  // `at` is how many items its counter had numbered by then, those of cells included.
  // `from`: that count where it, or the list it counts on from, opened.
  type Ordered = { list: Node; numId: number; at: number; from: number };
  let lastOrdered = null as Ordered | null;
  const closeTop = () => {
    const top = stack.pop()!;
    if (stack.length) {
      const parent = stack[stack.length - 1].list;
      let item = parent.content![parent.content!.length - 1];
      // A level opened with no item above it is an item without a label of its own.
      if (!item) { item = { type: 'listItem', content: [] }; parent.content!.push(item); }
      item.content!.push(top.list);
    } else {
      out.push(top.list);
      if (top.list.type === 'orderedList') {
        lastOrdered = { list: top.list, numId: top.numId, at: top.at, from: top.from };
        ctx.cellLists?.set(cellListKey(top.list, top.numId, ctx), lastOrdered);
      }
    }
  };
  // Whether the open lists count on from the list before by themselves (listStarts).
  const countsOn = () => !!stack[0]?.list.attrs?.continueNumbering && !stack[0].list.content!.length;
  const flush = () => { while (stack.length) closeTop(); };

  for (const el of children) {
    if (el.namespaceURI !== W) continue;
    if (trackBookmark(el, ctx) || trackComment(el, ctx)) continue;
    if (el.localName === 'p') {
      // A paragraph owned by a TOC field is skipped; the field emits one node.
      const startedInToc = tocState.tocDepth >= 0;
      // A simple INDEX field is a whole index in one element — the form our own export
      // writes, since the package has no INDEX class to spread over runs.
      const simple = Array.from(el.getElementsByTagNameNS(W, 'fldSimple'))
        .map((f) => f.getAttributeNS(W, 'instr') ?? '').join(' ');
      if ((/\bINDEX\b/.test(simple) || /\bBIBLIOGRAPHY\b/.test(simple)) && kind === 'body') {
        flush();
        const index = /\bBIBLIOGRAPHY\b/.test(simple) ? 'bibliography' : 'alphabetical';
        out.push({ type: 'tableOfContents', attrs: { entries: null, title: '', index, ...tocSwitchAttrs(simple, ctx),
          ...(index === 'bibliography' ? { citationStyle: ctx.citationStyle } : {}) } });
        trackRanges(el, ctx);
        continue;
      }
      const { emit, closedAt } = kind === 'body' ? scanTocField(el, tocState) : { emit: false, closedAt: -1 };
      // The paragraph the field ends in goes on as body text after the end.
      const tail = closedAt >= 0 ? splitRunsAt(el, closedAt, false) : null;
      let tailKept = !!tail && ['t', 'drawing', 'pict', 'object'].some((n) =>
        Array.from(tail.getElementsByTagNameNS(W, n)).some((e) => n !== 't' || e.textContent));
      if (emit && kind === 'body') {
        flush();
        // The field carries no heading of its own — Word's sits in a separate paragraph.
        const instr = instrTextOf(el);
        const index = tocIndexKind(instr);
        // A bibliography has no levels; every other index does, the alphabetical one's
        // being its own three, as the ODF side reads them off its entry templates.
        const levels = index === 'bibliography' ? null : deepestLevel(instr);
        const levelStyles = levels == null ? null : tocLevelStyles(ctx, levels, index);
        const pageNumbers = tocPageNumbers(instr);
        const node: Node = { type: 'tableOfContents', attrs: { entries: [], title: '', index, ...pageNumbers,
          ...(levels == null ? {} : { maxLevel: levels }), ...tocSwitchAttrs(instr, ctx),
          ...tocRowTab(el, ctx),
          ...(index === 'alphabetical' ? indexColumns(instr) : {}),
          ...(levelStyles ? { levelStyles } : {}),
          ...(index === 'bibliography' ? { citationStyle: ctx.citationStyle } : {}),
          ...(sdtRef(el) ? { docxSdt: sdtRef(el) } : {}) } };
        field.into = { entries: node.attrs!.entries as TocEntry[], kind: index, pages: pageNumbers.pageNumbers !== false && index !== 'bibliography', separator: indexSeparator(instr), node };
        out.push(node);
      }
      if (startedInToc || emit) {
        const into = kind === 'body' ? field.into : null;
        const row = closedAt >= 0 ? splitRunsAt(el, closedAt, true) : el;
        trackRanges(row, ctx);
        const entry = into ? cachedIndexEntry(row, ctx, into.kind, into.pages, into.separator) : null;
        if (entry) {
          into!.entries.push(entry);
          const stop = into!.kind === 'toc' ? rowStop(row, ctx) : undefined;
          if (stop) rowStops.set(entry, { leader: stop.leader ?? null, pos: stopPos(stop, ctx) });
          // The gap is the one of the section the rows land in, which Word wraps them in.
          const a = into!.node.attrs!;
          if (a.columns && a.columnGapCm == null && ctx.sectionCols?.count === a.columns) {
            a.columnGapCm = ctx.sectionCols.gapCm;
            if (ctx.sectionCols.widths) a.columnWidths = ctx.sectionCols.widths;
          }
        }
        // A paragraph holding the field's end alone is an empty line below the index.
        const blank = closedAt >= 0 && !emit && !!tail && !(row.textContent ?? '').trim();
        if (!tailKept && !blank) continue;
        if (blank) tailKept = true;
      }
      const src = tailKept ? tail! : el;
      const num = paragraphNum(src, ctx);
      // A chapter with a number of its own is no further paragraph, however it is indented.
      const continued = num || headingNum(fc(src, 'pPr'), ctx) ? -1 : continuedLevel(src, stack, ctx.furtherMarked);
      if (num) {
        breakPending = false; // a break before a list item can't be modeled; drop it
        const para = splitParaAtPageBreaks(convertParagraph(src, ctx, 'list', boldByDefault, kind), 'list').blocks[0];
        while (stack.length && stack[stack.length - 1].ilvl > num.ilvl) closeTop();
        let top = stack[stack.length - 1];
        if (top && top.ilvl === num.ilvl && top.numId !== num.numId) { closeTop(); top = stack[stack.length - 1]; }
        // The editor keeps one geometry per list: an item indented otherwise opens a list of
        // its own, which counts on.
        const own = listItemIndent(src, ctx), level = ctx.styles.level(num.numId, num.ilvl);
        const textTwip = own.left ?? level.leftTwip ?? null, hang = own.hang ?? level.hangingTwip ?? null;
        const apart = (a: number | null, b: number | null) => a != null && b != null && Math.abs(a - b) > 11;
        if (top && top.ilvl === num.ilvl && !ctx.styles.numberingStyleOf(num.numId) && (apart(top.textTwip, textTwip) || apart(top.hang, hang))) closeTop();
        const key = ctx.styles.counterKey(num.numId), stood = ctx.listCounters.get(key)?.get(num.ilvl);
        const number = nextListNumber(ctx, num.numId, num.ilvl), at = ctx.listCounted.get(key)!;
        // Only the item's own level takes its w:ind; the levels opened above it to reach
        // it have no item of their own to speak for them.
        while (stack.length === 0 || stack[stack.length - 1].ilvl < num.ilvl) {
          const ilvl = stack.length ? stack[stack.length - 1].ilvl + 1 : 0;
          const list = makeListNode(ctx, num.numId, ilvl, ilvl === num.ilvl ? own : EMPTY_ITEM_INDENT, stack[stack.length - 1]?.textTwip);
          // Opened by a deeper paragraph, the first level has no item of its own yet; it
          // continues the list before it where that one ends on the numId's count.
          const count = ctx.listCounters.get(key)?.get(ilvl);
          const prev = lastOrdered as Ordered | null;
          if (ilvl === 0 && num.ilvl > 0 && list.type === 'orderedList' && count != null && prev && prev.at === at - 1 && ctx.styles.sameList(prev.numId, num.numId)
            && listStart(prev.list.attrs?.start, ctx.styles.level(prev.numId, 0).start ?? 1) + labelledItems(prev.list) - 1 === count) {
            list.attrs = { ...(list.attrs ?? {}), start: count + 1, continueNumbering: true };
          } else if (ilvl < num.ilvl && list.type === 'orderedList' && count != null && count !== (ctx.styles.level(num.numId, ilvl).start ?? 1) && !countsOn()) {
            // Counted in another cell or box: it shows the number that level stands at.
            list.attrs = { ...(list.attrs ?? {}), start: count };
          }
          const def = ctx.styles.level(num.numId, ilvl);
          stack.push({ ilvl, numId: num.numId, list, at, from: list.attrs?.continueNumbering ? prev!.from : at, ...(ilvl === num.ilvl ? { textTwip, hang } : { textTwip: def.leftTwip ?? null, hang: def.hangingTwip ?? null }) });
          if (ilvl === num.ilvl) break;
        }
        const targetList = stack[stack.length - 1].list;
        stack[0].at = at;
        // A non-list paragraph splits one Word list into separate nodes here; carry the
        // running count onto a fresh ordered node so numbering continues, not restarts at 1.
        // A level opened under an item without a label counts on by itself (listStarts).
        const underLabelless = stack.length > 1 && stack[stack.length - 2].list.content!.length === 0 && countsOn();
        const levelStart = ctx.styles.level(num.numId, num.ilvl).start ?? 1;
        // A level counting on over the one above does so by itself in one list (listStarts).
        const keeps = targetList.content!.length === 0 && num.ilvl > 0 && restartLevel(level.carried, num.ilvl + 1) < num.ilvl;
        const known = keeps ? ctx.listKept.get(num.ilvl) : null;
        const byItself = !!known && known.key === key && known.at >= stack[0].from && number === (stood ?? NaN) + 1;
        if (keeps || known) ctx.listKept.set(num.ilvl, { key, at });
        if (byItself) delete targetList.attrs?.start;
        if (targetList.type === 'orderedList' && targetList.content!.length === 0 && (number !== levelStart || (keeps && stood != null)) && !underLabelless && !byItself) {
          targetList.attrs = { ...(targetList.attrs ?? {}), start: number };
          // Word counts the numId on wherever it resumes: the editor's continuation does
          // the same while the list before it shares that count and ends right before.
          const prev = (lastOrdered ?? ctx.cellLists?.get(cellListKey(targetList, num.numId, ctx))) as Ordered | null | undefined;
          if (stack.length === 1 && prev && ctx.styles.sameList(prev.numId, num.numId)
            && listStart(prev.list.attrs?.start, ctx.styles.level(prev.numId, 0).start ?? 1) + labelledItems(prev.list) === number) {
            targetList.attrs.continueNumbering = true;
            if (!lastOrdered) (prev.list.attrs ??= {}).numberingId = `w${key}`;
            if (prev.list.attrs?.numberingId) targetList.attrs.numberingId = prev.list.attrs.numberingId;
            stack[0].from = prev.from;
          }
        }
        targetList.content!.push({ type: 'listItem', content: [para] });
      } else if (continued >= 0) {
        // An item's further paragraph: unnumbered, indented to an open level's text.
        while (stack.length > continued + 1) closeTop();
        const items = stack[stack.length - 1].list.content!;
        items[items.length - 1].content!.push(...splitParaAtPageBreaks(convertParagraph(src, ctx, 'list', boldByDefault, kind), 'list').blocks);
      } else {
        flush();
        const { blocks, trailingBreak, trailingColumn } = splitParaAtPageBreaks(convertParagraph(src, ctx, kind, boldByDefault), kind);
        if (breakPending) { applyBreakBefore(blocks[0]); breakPending = false; }
        else if (columnPending && blocks[0] && !blocks[0].attrs?.breakBefore) blocks[0].attrs = { ...(blocks[0].attrs ?? {}), breakBefore: 'column' };
        columnPending = !!trailingColumn;
        out.push(...blocks);
        breakPending = trailingBreak;
      }
    } else if (tocState.tocDepth >= 0) {
      // Still inside an open TOC/INDEX/BIBLIOGRAPHY field: a bibliography's table holds
      // one source per row.
      if (el.localName === 'tbl' && field.into) {
        for (const tr of fcAll(el, 'tr')) {
          const text = fcAll(tr, 'tc').map((tc) => (tc.textContent ?? '').trim()).filter(Boolean).join(' ');
          if (text) field.into.entries.push({ text, level: 1, page: 1 });
        }
      }
      trackRanges(el, ctx);
      continue;
    } else if (el.localName === 'tbl') {
      // A page break ending the paragraph above, or Word's own spelling of one: the first
      // cell's paragraph asking for it. A floating table has no place in the flow to move.
      const pageBreak = breakPending || tableAsksForPage(el);
      breakPending = false;
      flush();
      if (kind === 'body' || kind === 'zone') {
        const floated = kind === 'body' && fillsLine(el, ctx) ? null : floatingTableBox(el, ctx);
        if (floated) { floatBoxes.push({ box: floated, at: out.length }); continue; }
        // A table in a columns section fills its column, so it is measured against one.
        const outerCm = ctx.contentWidthCm;
        if (kind === 'body') ctx.contentWidthCm = columnWidthCm(ctx);
        let t: Node | null;
        try { t = convertTable(el, ctx); } finally { ctx.contentWidthCm = outerCm; }
        // The break is the table's, not also of the list item that asked for it.
        for (let b: Node | undefined = tableAsksForPage(el) ? t?.content?.[0] : undefined; b; b = b.content?.[0]) if (b.attrs?.breakBefore === 'page') delete b.attrs.breakBefore;
        if (t && pageBreak) applyBreakBefore(t);
        if (t) out.push(t);
      } else if (ctx.cellWidthCm != null) {
        // A nested table: in its cell's flow, never floated, measured against the cell.
        const outerCm = ctx.contentWidthCm;
        ctx.contentWidthCm = ctx.cellWidthCm;
        try {
          const t = convertTable(el, ctx);
          if (t) out.push(t);
        } finally { ctx.contentWidthCm = outerCm; }
      }
    } else if (el.localName === 'sdt') {
      // A page break ending the paragraph before moves what the control holds.
      const pageBreak = breakPending;
      breakPending = false;
      flush();
      const at = out.length;
      if (sdtIsToc(el)) {
        // A content-control-wrapped TOC → one node (regenerated live); skip its content.
        if (kind === 'body') {
          const content = fc(el, 'sdtContent');
          const instr = content ? instrTextOf(content) : '';
          const maxLevel = deepestLevel(instr);
          const sdtKind = tocIndexKind(instr);
          const levelStyles = tocLevelStyles(ctx, maxLevel, sdtKind);
          const heading = tocHeading(content);
          const pages = tocPageNumbers(instr).pageNumbers !== false;
          const rows = content ? fcAll(content, 'p').slice(heading ? 1 : 0) : [];
          if (heading) {
            heading.setAttributeNS(IMPORT_NS, 'sdt', sdtRef(el));
            out.push(...convertBlocks([heading], ctx, kind, boldByDefault));
            heading.remove(); // its bookmarks and comments are read
          }
          const index = out.length;
          const cached = rows.flatMap((p) => { const entry = cachedIndexEntry(p, ctx, sdtKind, pages && sdtKind !== 'bibliography', indexSeparator(instr)); return entry ? [{ p, entry }] : []; });
          if (sdtKind === 'toc') for (const { p, entry } of cached) {
            const stop = rowStop(p, ctx);
            if (stop) rowStops.set(entry, { leader: stop.leader ?? null, pos: stopPos(stop, ctx) });
          }
          out.push({ type: 'tableOfContents', attrs: {
            entries: cached.map((c) => c.entry),
            ...(cached.length ? tocRowTab(cached[0].p, ctx) : {}),
            title: '',
            maxLevel,
            index: sdtKind,
            ...tocPageNumbers(instr),
            ...tocSwitchAttrs(instr, ctx),
            ...(levelStyles ? { levelStyles } : {}),
            ...(sdtRef(el) ? { docxSdt: sdtRef(el) } : {}),
          } });
          // The lines below the entries stay, the field's end mostly standing in one alone.
          let end = rows.length;
          while (end > 1 && !(rows[end - 1].textContent ?? '').trim() && !rows[end - 1].getElementsByTagNameNS(W, 'instrText').length) end--;
          for (const p of rows.slice(end)) {
            for (const c of Array.from(p.getElementsByTagNameNS(W, 'fldChar'))) c.remove();
            p.setAttributeNS(IMPORT_NS, 'sdt', sdtRef(el));
          }
          out.push(...convertBlocks(rows.slice(end), ctx, kind, boldByDefault));
          const own = fc(fc(rows[0] ?? null, 'pPr'), 'pageBreakBefore');
          if (own && !['0', 'false', 'off'].includes(wVal(own) ?? '')) applyBreakBefore(out[index]);
        }
        trackRanges(el, ctx);
      } else {
        const content = fc(el, 'sdtContent');
        if (content) out.push(...convertBlocks(Array.from(content.children), ctx, kind, boldByDefault));
      }
      if (pageBreak && kind === 'body') applyBreakBefore(out[at]);
    }
  }
  flush();
  if (kind === 'body') ctx.breakCarry = breakPending;
  // A floating table's frame rides the block that follows it, the paragraph LibreOffice
  // anchors its own frame to; where no block does, it takes a paragraph of its own.
  for (let i = floatBoxes.length - 1; i >= 0; i--) {
    const { box, at } = floatBoxes[i];
    const host = out[at];
    if (host && (host.type === 'paragraph' || host.type === 'heading')) {
      host.content = [kind === 'body' ? besideIndent(box, host, ctx) : box, ...(host.content ?? [])];
    }
    else out.splice(at, 0, { type: 'paragraph', content: [box] });
  }
  return settleListSpacing(out);
}

// This item's number. A level counts on document-wide, across paragraphs that split its list
// into separate nodes here, until a level that restarts it advances; a numId's w:startOverride
// restarts the shared count where that numId first numbers the level.
function nextListNumber(ctx: Ctx, numId: number, ilvl: number): number {
  const key = ctx.styles.counterKey(numId);
  ctx.listCounted.set(key, (ctx.listCounted.get(key) ?? 0) + 1);
  let per = ctx.listCounters.get(key);
  if (!per) { per = new Map(); ctx.listCounters.set(key, per); }
  const count = (l: number, step: number) => {
    const cur = per.get(l), restart = ctx.styles.startOverride(numId, l);
    const first = !ctx.listOverridden.has(`${numId}:${l}`);
    ctx.listOverridden.add(`${numId}:${l}`);
    per.set(l, restart != null && first ? restart : cur == null ? (ctx.styles.level(numId, l).start ?? 1) : cur + step);
  };
  // A level above that no item has yet stands at its start, and the next item there counts on.
  for (let l = 0; l < ilvl; l++) count(l, 0);
  count(ilvl, 1);
  const n = per.get(ilvl)!;
  for (const l of Array.from(per.keys())) if (l > ilvl && ilvl < restartLevel(ctx.styles.level(numId, l).carried, l + 1)) per.delete(l);
  return n;
}

// The open list level whose item text a paragraph's own left indent lines up with, as
// LibreOffice and this editor write an item's further paragraphs; -1 = none. Both also
// give it level 0 of numId 0, so from them a plain paragraph indented alike stays out
// (`marked`), as does one that only turns its style's number off, without a level.
function continuedLevel(el: Element, stack: { textTwip: number | null }[], marked: boolean): number {
  const numPr = fc(fc(el, 'pPr'), 'numPr'), numId = fc(numPr, 'numId');
  if (marked && !(numId && wVal(numId) === '0' && fc(numPr, 'ilvl'))) return -1;
  const ind = fc(fc(el, 'pPr'), 'ind');
  const left = ind ? intAttr(ind, W, 'left') ?? intAttr(ind, W, 'start') : null;
  if (left == null || (intAttr(ind!, W, 'hanging') ?? 0) !== 0 || (intAttr(ind!, W, 'firstLine') ?? 0) !== 0) return -1;
  for (let i = stack.length - 1; i >= 0; i--) {
    const t = stack[i].textTwip;
    if (t != null && Math.abs(t - left) <= 10) return i;
  }
  return -1;
}

function paragraphNum(el: Element, ctx: Ctx): { numId: number; ilvl: number } | null {
  const ppr = fc(el, 'pPr');
  const numPr = fc(ppr, 'numPr');
  let np = numPr ? readNumPr(numPr) : null;
  const ps = fc(ppr, 'pStyle');
  const styleNp = ctx.styles.styleNumPr(ps ? wVal(ps) : null);
  // A numbered heading is chapter numbering — whether the numbering rides its style, the
  // paragraph (WPS repeats it there) or both — unless the paragraph names another list
  // than its style, or, where the style has none, a bullet, a list level body text shares
  // or a plain (hybrid/single-level) list.
  const level = headingLevelOf(ppr, ctx);
  if (level != null) {
    if (!np || np.numId === 0) return null;
    const { numFmt, pStyle } = ctx.styles.level(np.numId, np.ilvl), bullet = numFmt === 'bullet';
    // Another list than the style's that heading styles count in is no list of its own either.
    if (styleNp?.numId && pStyle && (ctx.styles.headingStyleLevel(pStyle) || isHeadingStyle(pStyle, ctx)) && ctx.styles.counterKey(np.numId) !== ctx.styles.counterKey(styleNp.numId)) return null;
    if (styleNp && styleNp.numId !== 0 ? styleNp.numId !== np.numId : bullet || ctx.bodyNumLevels.has(`${np.numId}:${np.ilvl}`)
      || ctx.styles.isPlainList(np.numId, np.ilvl)) return np;
    if (!ctx.headingNumPr.has(level)) ctx.headingNumPr.set(level, np);
    return null;
  }
  // A heading style's paragraph taken out of the outline (direct w:outlineLvl 9) is not
  // its chapter numbering's item; only a list the paragraph names itself counts.
  const sid = ps ? wVal(ps) : null;
  const styleOl = sid ? ctx.styles.styleOutlineLvl(sid) : null;
  if (!(sid && (ctx.styles.headingStyleLevel(sid) || (styleOl != null && styleOl >= 0 && styleOl <= 8)))) np ??= styleNp;
  return np && np.numId !== 0 ? np : null; // numId 0 = "no list"
}

// Cycle position of level `ilvl` — walks the shallower levels of the same numbering,
// advancing one slot each and re-anchoring slot + suffix at explicit ordered formats
// (like the ODT importer), so an attr-less nested default advances past its parent.
function listBaseCycle(ctx: Ctx, numId: number, ilvl: number): OrderedCycle {
  let cycle = ROOT_ORDERED_CYCLE;
  for (let l = 0; l < ilvl; l++) {
    const d = ctx.styles.level(numId, l);
    const bullet = !d.numFmt || d.numFmt === 'bullet' || d.numFmt === 'none' || fixedLabel(d) != null;
    const key = bullet ? null : orderedTypeFromFormat(wordFmtChar(d.numFmt), lvlSuffix(d.lvlText));
    cycle = childCycle(cycle, key, !bullet);
  }
  return cycle;
}

// A list item's own left indent and hang (twips), which override the level's — Word
// resolves direct paragraph properties over the numbering's. The editor keeps one
// geometry per list, so an item standing elsewhere opens one of its own. A character count
// wins over the twips and counts in the paragraph style's size, as blockAttrs reads it.
type ItemIndent = { left: number | null; hang: number | null };
const EMPTY_ITEM_INDENT: ItemIndent = { left: null, hang: null };
function listItemIndent(el: Element, ctx: Ctx): ItemIndent {
  const ppr = fc(el, 'pPr');
  const ind = fc(ppr, 'ind');
  // Numbering the paragraph style brings is outranked by that style's own indent, which
  // a direct w:numPr ranks below the level's again (probed in LibreOffice).
  const styleId = styleIdOf(ppr, ctx);
  const own = !fc(ppr, 'numPr') ? ctx.styles.numberedStyleIndent(styleId) : { left: null, first: null };
  const styled: ItemIndent = { left: own.left, hang: own.first != null ? -own.first : null };
  if (!ind) return styled;
  const charTwip = blockDefaults(ctx.styles.paragraphRun(styleId), null, false).fontSizePt * 20 / 100;
  const pick = (chars: string, twips: string) => {
    const c = intAttr(ind, W, chars);
    return c ? Math.round(c * charTwip) : intAttr(ind, W, twips);
  };
  const hanging = pick('hangingChars', 'hanging');
  const first = pick('firstLineChars', 'firstLine');
  return {
    left: pick('leftChars', 'left') ?? intAttr(ind, W, 'start') ?? styled.left,
    hang: hanging ?? (first != null ? -first : null) ?? styled.hang,
  };
}

// numbering.xml's w:numPicBullet pictures by id: a VML shape's v:imagedata (size in its
// style) or a DrawingML blip (size in wp:extent), through numbering.xml's relationships.
const picBulletCache = new WeakMap<Ctx['files'], Map<string, PictureBullet>>();
function docxPictureBullets(ctx: Ctx): Map<string, PictureBullet> {
  let out = picBulletCache.get(ctx.files);
  if (out) return out;
  out = new Map();
  picBulletCache.set(ctx.files, out);
  const xml = ctx.files['word/numbering.xml'];
  if (!xml) return out;
  const rels = parseRels(ctx.files['word/_rels/numbering.xml.rels']);
  for (const pb of Array.from(parseXml(strFromU8(xml)).getElementsByTagNameNS(W, 'numPicBullet'))) {
    const id = pb.getAttributeNS(W, 'numPicBulletId');
    const all = Array.from(pb.getElementsByTagName('*'));
    const data = all.find((e) => e.localName === 'imagedata' || e.localName === 'blip');
    const rid = data && (data.getAttributeNS(R, 'id') || data.getAttributeNS(R, 'embed'));
    const rel = rid ? rels.get(rid) : undefined;
    const path = rel && !rel.external ? resolvePart('word/', rel.target) : null;
    // A metafile keeps its own bytes; one that cannot be drawn shows as a placeholder.
    const drawn = path ? loadImageDataUrl(path, ctx) : null;
    const original = path ? keptPictureOf(ctx.files[path], path, !!drawn) : null;
    const src = drawn || (original && placeholderImage('', 16, 16));
    if (id == null || !src) continue;
    const style = all.find((e) => e.localName === 'shape')?.getAttribute('style') ?? '';
    const vml = (k: string) => lengthToPt(vmlProp(style, k));
    const extent = all.find((e) => e.localName === 'extent');
    const emu = (k: string) => (extent ? Number(extent.getAttribute(k)) / 12700 || null : null);
    const pic = pictureBulletAttr({ src, original, width: vml('width') ?? emu('cx'), height: vml('height') ?? emu('cy') });
    if (pic) out.set(id, pic);
  }
  return out;
}

// What follows a level's label but a tab. An empty label keeps its tab in Word, a bullet's too,
// where LibreOffice drops it.
const levelSuffix = (def: { suffix?: string }): 'space' | 'nothing' | null =>
  def.suffix === 'space' || def.suffix === 'nothing' ? def.suffix : null;

// A table's numberings by look and by the count they share (its w:num's).
const cellListKey = (list: Node, numId: number, ctx: Ctx) => `${ctx.styles.counterKey(numId)} ${numberingLook(list.attrs)}`;

// `aboveTwip`: where the text of the list it opens in stands.
function makeListNode(ctx: Ctx, numId: number, ilvl: number, own: ItemIndent = EMPTY_ITEM_INDENT, aboveTwip: number | null = null): Node {
  const def = ctx.styles.level(numId, ilvl);
  const fixed = fixedLabel(def);
  const bullet = fixed == null && (!def.numFmt || def.numFmt === 'bullet' || def.numFmt === 'none');
  // A linked numbering style travels as `listStyleName` on the outermost list; its
  // levels stay in the registry, so no per-level attrs are derived.
  const styleName = ctx.styles.numberingStyleOf(numId);
  if (styleName) {
    ctx.usedListStyles.set(numId, styleName);
    const node: Node = { type: bullet ? 'bulletList' : 'orderedList', content: [] };
    if (ilvl === 0) node.attrs = { listStyleName: styleName };
    return node;
  }
  const attrs: Record<string, unknown> = {};
  if (bullet) {
    // A picture bullet's w:lvlText is only the fallback for a reader without pictures,
    // which ODF does not keep: the picture is the whole marker.
    const pic = def.picBulletId != null ? docxPictureBullets(ctx).get(def.picBulletId) : undefined;
    const ch = pic ? null : bulletCharAttr(bulletCharFromDocx(def.lvlText, def.bulletFont), ilvl);
    if (ch) attrs.bulletChar = ch;
    if (pic) attrs.bulletImage = pic;
  } else {
    const placeholders = placesOf(def);
    const inChain = ilvl > 0 && chainReaches(ctx, numId, ilvl);
    // Multilevel chains ("%1.%2." lvlText below level 0): the attr sits on the top
    // list only; chain members stay attr-less.
    let next = 1;
    while (fixedLabel(ctx.styles.level(numId, next)) != null) next++;
    const chainBelow = placesOf(ctx.styles.level(numId, next)) > 1;
    if (fixed != null) {
      if (ilvl === 0 && chainBelow) Object.assign(attrs, { listStyleType: 'multilevel', chainTop: NO_NUMBER });
      else attrs.listStyleType = NO_NUMBER;
      if (fixed) attrs.numPrefix = fixed;
    } else if (ilvl === 0 && chainBelow) {
      attrs.listStyleType = 'multilevel';
      const key = orderedTypeFromFormat(wordFmtChar(def.legal ? 'decimal' : def.numFmt), lvlSuffix(def.lvlText));
      const holder = /%\d/.exec(def.lvlText ?? '');
      if (holder && placeholders === 1) {
        Object.assign(attrs, chainTopAttrs(key, def.lvlText!.slice(0, holder.index), def.lvlText!.slice(holder.index + 2)));
      }
    } else if (placeholders <= 1) {
      const key = orderedTypeFromFormat(wordFmtChar(def.legal ? 'decimal' : def.numFmt), lvlSuffix(def.lvlText));
      const attr = inChain ? key : orderedTypeAttrAt(key, listBaseCycle(ctx, numId, ilvl));
      if (attr) attrs.listStyleType = attr;
      // The label's own text around the number: "(%1)", "§ %1".
      const holder = /%\d/.exec(def.lvlText ?? '');
      if (holder) Object.assign(attrs, numAffixAttrs(key, def.lvlText!.slice(0, holder.index), def.lvlText!.slice(holder.index + 2)));
    } else {
      // A chain's level: the text around all its numbers, "1.1" as against the plain "1.1.".
      const [, before, after] = /^(.*?)%\d.*%\d(.*)$/s.exec(def.lvlText!)!;
      Object.assign(attrs, numAffixAttrs('decimal', before, after));
      const shown = lvlChain(def, ilvl);
      if (shown && !(inChain && shown === chainOf(1, ilvl + 1))) attrs.numChain = shown;
    }
    const chainFormat = lvlChainFormat(ctx, numId, ilvl);
    if (chainFormat) attrs.chainFormat = chainFormat;
    if (def.start != null && def.start !== 1 && (fixed == null || chainBelow)) attrs.start = def.start;
  }
  const ownLeft = own.left ?? def.leftTwip;
  if (ownLeft != null) {
    // A level's w:ind w:left is absolute, the editor nests one LIST_LEFT_STEP_CM per
    // level — so the attr is this level's step past the one above. Signed (w:left="360"
    // is a common one) and floored there, so the list stays in the text column; a level
    // may sit left of the one above.
    const leftCm = (l: number) => {
      const t = l === ilvl ? ownLeft : aboveTwip ?? ctx.styles.level(numId, l).leftTwip;
      return t != null ? twipToCm(t) : (l + 1) * LIST_LEFT_STEP_CM;
    };
    const above = ilvl === 0 ? 0 : round2(leftCm(ilvl - 1));
    // Each indent is rounded whole, so the steps' roundings do not add up over the levels.
    const extra = round2(Math.max(-LIST_LEFT_STEP_CM - above, round2(leftCm(ilvl)) - above - LIST_LEFT_STEP_CM));
    if (extra !== 0) attrs.indent = extra;
  }
  if (def.rightAligned) attrs.markerAlign = 'right';
  // The family as a run reads it, which is what the first portion it is held against has.
  const marker = def.run ? markerFormatFromText({ ...runTextProps(def.run), ...(def.run.font ? { fontFamily: def.run.font } : {}) }) : null;
  if (marker) attrs.markerFormat = marker;
  const hang = own.hang ?? def.hangingTwip;
  if (hang != null && hang !== LIST_HANGING_TWIP) attrs.hanging = round2(twipToCm(hang));
  const follow = levelSuffix(def);
  if (follow) attrs.markerSuffix = follow;
  if (def.carried) attrs.docxLevel = def.carried;
  const node: Node = { type: bullet ? 'bulletList' : 'orderedList', content: [] };
  if (Object.keys(attrs).length) node.attrs = attrs;
  return node;
}

// The lists a paragraph numbered `num` lies in, outermost first.
function listLevels(el: Element, num: { numId: number; ilvl: number }, ctx: Ctx): ListLevel[] {
  return Array.from({ length: num.ilvl + 1 }, (_, l) => {
    const { type, attrs = {} } = makeListNode(ctx, num.numId, l, l === num.ilvl ? listItemIndent(el, ctx) : EMPTY_ITEM_INDENT);
    return { type, attrs };
  });
}

// The levels a level's label shows, as `numChain` has them; null for one without a number.
const lvlChain = (def: { lvlText?: string }, ilvl: number): string | null => ownChain(chainOfFormat(def.lvlText, true), ilvl + 1);
// What the labels of the numbering show of a level where not digits (chainFormatFrom).
const lvlChainFormat = (ctx: Ctx, numId: number, ilvl: number) => ctx.styles.level(numId, ilvl).legal ? null : chainFormatFrom((l) => {
  const def = ctx.styles.level(numId, l - 1);
  return { format: def.numFmt && !/^(bullet|none)$/.test(def.numFmt) ? wordFmtChar(def.numFmt) : null, shown: lvlChain(def, l - 1), legal: !!def.legal };
}, ilvl + 1);
const placesOf = (def: { lvlText?: string }): number => (def.lvlText?.match(/%\d/g) ?? []).length;

// Whether a chain opened by the list on top reaches the level: each one between shows its
// chain too, or no number.
function chainReaches(ctx: Ctx, numId: number, ilvl: number): boolean {
  let shows = false;
  for (let l = 1; l < 9 && (l < ilvl || !shows); l++) {
    const def = ctx.styles.level(numId, l);
    if (fixedLabel(def) != null) continue;
    if (placesOf(def) < 2) return false;
    shows = true;
  }
  return shows;
}

function lvlSuffix(lvlText: string | undefined): string {
  if (!lvlText) return '.';
  const trail = lvlText.replace(/^.*%\d+/, '');
  return trail.charAt(0) === ')' ? ')' : '.';
}

// Whether a paragraph mark is formatted itself: a tracked or hidden one says nothing of its look.
const markHasLook = (ppr: Element | null): boolean =>
  Array.from(fc(ppr, 'rPr')?.children ?? []).some((c) => !(c.namespaceURI === W && /^(?:ins|del|moveFrom|moveTo|vanish|specVanish)$/.test(c.localName)));

function tableAsksForPage(tbl: Element): boolean {
  const first = Array.from(fc(fc(tbl, 'tr'), 'tc')?.children ?? []).find((e) => e.namespaceURI === W && (e.localName === 'p' || e.localName === 'tbl'));
  if (first?.localName === 'tbl') return tableAsksForPage(first);
  const pb = fc(fc(first ?? null, 'pPr'), 'pageBreakBefore');
  return !!pb && onOff(pb);
}

// A block a page break character moves to a new page starts it without its space above,
// unlike one whose own pageBreakBefore does (probed in LibreOffice): that is an explicit 0.
function breakCharSpace(node: Node): Record<string, number> {
  return node.type === 'paragraph' || node.type === 'heading' ? { spaceBefore: 0 } : {};
}

// Leads a paragraph's frames within each part a break makes of it (splitParaAtPageBreaks):
// one anchored behind a column or page break stays behind it. A page break drops the space above.
function sinkFrames(content: Node[], spaceCm: number): void {
  let space = spaceCm;
  for (let from = 0; from <= content.length; ) {
    let to = from;
    while (to < content.length && content[to].type !== PB_MARKER) to++;
    const part = content.slice(from, to);
    sinkOffsetFrames(part, space);
    content.splice(from, part.length, ...part);
    if (content[to]?.attrs?.column !== true) space = 0;
    from = to + 1;
  }
}

// Split a converted body paragraph at run-level page breaks (PB_MARKER): each break
// starts a new block via breakBefore: 'page'. A break at the paragraph's end reports
// trailingBreak so the caller moves the NEXT block. Cells and lists strip the markers.
function splitParaAtPageBreaks(para: Node, kind: BlockKind): { blocks: Node[]; trailingBreak: boolean; trailingColumn?: boolean } {
  const content = para.content ?? [];
  if (!content.some((n) => n.type === PB_MARKER)) return { blocks: [para], trailingBreak: false };
  if (kind !== 'body') {
    // A list item's break at its start is the item's own, as the export writes it.
    const lead = content[0];
    if (kind === 'list' && lead.type === PB_MARKER && !para.attrs?.breakBefore) para.attrs = { ...(para.attrs ?? {}), breakBefore: lead.attrs?.column ? 'column' : 'page' };
    const kept = content.filter((n) => n.type !== PB_MARKER);
    if (kept.length) para.content = kept; else delete para.content;
    return { blocks: [para], trailingBreak: false };
  }
  // A column break (w:br w:type="column") splits the same way; `kinds` tells them apart.
  const segs: Node[][] = [[]];
  const kinds: ('page' | 'column')[] = ['page'];
  for (const n of content) {
    if (n.type === PB_MARKER) { segs.push([]); kinds.push(n.attrs?.column ? 'column' : 'page'); }
    else segs[segs.length - 1].push(n);
  }
  // A column break opening the paragraph marks the paragraph itself, as the export writes it.
  let leadingColumn = false;
  if (segs.length > 1 && segs[0].length === 0 && kinds[1] === 'column') { segs.shift(); kinds.shift(); leadingColumn = true; }
  let trailingBreak = false;
  let trailingColumn = false;
  if (segs.length > 1 && segs[segs.length - 1].length === 0) {
    segs.pop();
    if (kinds.pop() === 'column') trailingColumn = true; else trailingBreak = true;
  }
  const blocks = segs.map((seg, i) => {
    const node: Node = { type: para.type };
    const attrs = { ...(para.attrs ?? {}) };
    if ((i > 0 || leadingColumn) && kinds[i] === 'column') attrs.breakBefore = 'column';
    else if (i > 0) Object.assign(attrs, { breakBefore: 'page' }, breakCharSpace(node));
    if (Object.keys(attrs).length) node.attrs = attrs;
    if (seg.length) node.content = seg;
    return node;
  });
  return { blocks, trailingBreak, trailingColumn };
}

// What a block's named style already provides — the yardstick for "is this direct
// formatting?" (mirrors import/odt.ts blockDefaults).
type BlockDefaults = {
  fontSizePt: number;
  boldByDefault: boolean;
  // A heading under a style the editor cannot name there: its runs state weight and slant.
  statesLook?: boolean;
  // What the runs were measured against before a recorded change of the block's format.
  former?: RunBase;
  shadeBold?: boolean;
  box: RunBox; // the width, raise, superscript, box and highlight its styles give the runs
  fonts: Set<string>;
  // The asian fonts the block already sets its CJK text in (w:eastAsia).
  asianFonts: Set<string>;
  color: string;
  italic: boolean;
  // The line the style draws (lineSig), null where it draws none.
  underline: string | null;
  strike: string | null;
  caps: CapsMode | null;
  letterSpacingPt: number; // w:spacing the style gives its runs
  kerning: boolean;
  wordRaw: RunProps['wordRaw']; // what nobody draws of the style's run properties (docxRunRaw.ts)
  kernHalfPt: number; // the size the style starts kerning at (w:kern), 0 for none
  eastAsian: EastAsianState; // the w:eastAsianLayout the style gives its runs
  emphasis: Emphasis | null; // its w:em
  animation: TextAnimation | null; // its w:effect
  // The effects the style draws (textEffects.ts).
  outline: boolean;
  shadow: boolean;
  relief: Relief | null;
  hidden: boolean; // w:vanish
  w14: Pick<RunProps, W14Key>;
  // The languages the style chain (docDefaults included) already gives the runs.
  lang: string | null;
  langAsian: string | null;
  langComplex: string | null;
  base: RunProps; // what all of this was read from
};

type RunBase = { baseRun: RunProps; defaults: BlockDefaults };
const RUN_BASES = new WeakMap<Element, RunBase>();

const FONT_TWINS: Record<string, string[]> = {
  'times new roman': ['liberation serif'],
  'liberation serif': ['times new roman'],
  arial: ['liberation sans'],
  'liberation sans': ['arial'],
};

// baseRun = docDefaults ← the paragraph style's basedOn chain, i.e. exactly what the
// style gives its runs. `headingBold` is false where the registry renders the heading
// with the file's own style, which is bold only where it says so.
function blockDefaults(baseRun: RunProps, headingLevel: number | null, boldByDefault: boolean, headingBold = true): BlockDefaults {
  const withFont = (set: Set<string>, font: string | undefined) => {
    const f = font?.toLowerCase();
    return f ? new Set([...set, f, ...(FONT_TWINS[f] ?? [])]) : set;
  };
  // The style's family replaces the default: a run naming the default again leaves it.
  const fonts = withFont(baseRun.font ? new Set() : new Set(headingLevel != null ? DEFAULT_HEADING_FONTS : DEFAULT_FONTS), baseRun.font);
  const asianFonts = withFont(DEFAULT_FONTS, baseRun.fontEastAsia);
  return {
    fontSizePt: baseRun.sizeHalfPt != null ? baseRun.sizeHalfPt / 2
      : headingLevel != null ? HEADING_SIZES[headingLevel - 1] : BODY_FONT_SIZE_PT,
    boldByDefault: baseRun.bold ?? ((headingLevel != null && headingBold) || boldByDefault),
    fonts,
    asianFonts,
    color: hexColor(baseRun.color) ?? AUTO_COLOR,
    italic: baseRun.italic ?? (headingLevel != null && HEADING_ITALIC[headingLevel - 1]),
    underline: lineSig(baseRun).underline,
    strike: lineSig(baseRun).strike,
    caps: baseRun.caps || null,
    letterSpacingPt: (baseRun.spacingTwip ?? 0) / 20,
    kerning: kernsAt(baseRun),
    kernHalfPt: baseRun.kernHalfPt ?? 0,
    wordRaw: baseRun.wordRaw,
    eastAsian: eastAsianState(baseRun),
    box: runBoxOf(baseRun),
    emphasis: baseRun.emphasis || null,
    animation: animationOf(baseRun),
    outline: !!baseRun.outline,
    shadow: !!baseRun.shadow,
    relief: baseRun.relief && baseRun.relief !== 'none' ? baseRun.relief : null,
    hidden: !!baseRun.hidden,
    w14: Object.fromEntries(W14_KEYS.filter((k) => baseRun[k]).map((k) => [k, baseRun[k]])),
    lang: baseRun.lang ?? null,
    langAsian: baseRun.langEastAsia ?? null,
    langComplex: baseRun.langBidi ?? null,
    base: baseRun,
  };
}

// A run's width, raise, superscript, box and highlight, styles' keys (TextProps, drawn by
// runBox.ts), resolved to their defaults where unstated; `base` fills what `run` leaves open.
type RunBox = { positionPt: number; scalePct: number; va: string; border: string | null; padding: number; highlight: string | null };
function runBoxOf(run: RunProps, base?: RunBox): RunBox {
  const b = base ?? { positionPt: 0, scalePct: 100, va: 'baseline', border: null, padding: 0, highlight: null };
  return { positionPt: run.positionPt ?? b.positionPt, scalePct: run.scalePct != null ? normalizeTextScale(run.scalePct) ?? 100 : b.scalePct,
    va: run.vertAlign ?? b.va,
    border: run.bdr ? paraBorderAttr(run.bdr) : b.border, padding: run.bdr ? Math.max(0, (paraBorderAttr(run.bdr) && intAttr(run.bdr, W, 'space')) || 0) : b.padding,
    highlight: runFill(run) != null ? hexColor(runFill(run)) ?? null : b.highlight };
}
// What a style's chain states of them, its offs (100%, 0pt, baseline, none) included.
function boxTextProps(run: RunProps): TextProps {
  const out: TextProps = {};
  if (run.positionPt != null) out.textPosition = run.positionPt;
  if (run.scalePct != null) out.textScale = normalizeTextScale(run.scalePct) ?? 100;
  if (run.vertAlign) out.vertAlign = run.vertAlign;
  if (run.bdr) {
    out.textBorder = paraBorderAttr(run.bdr) ?? 'none';
    const pad = intAttr(run.bdr, W, 'space');
    if (pad && pad > 0 && out.textBorder !== 'none') out.textBorderPadding = pad;
  }
  if (runFill(run) != null) out.highlight = hexColor(runFill(run)) ?? 'transparent';
  return out;
}

// w:eastAsianLayout is one property: a run stating it states combine and rotation alike.
type EastAsianState = { combine: TextCombine | null; vert: boolean; compress: boolean };
function eastAsianState(run: RunProps): EastAsianState {
  return { combine: run.combine || null, vert: !!run.vert, compress: !!(run.vert && run.vertCompress) };
}
// The halves the model resolves for a character style over its paragraph's: it keeps only
// what the style's element switches on (runTextProps), both offs for one switching nothing on.
function layerEastAsian(base: EastAsianState, style: RunProps): EastAsianState {
  if (style.combine || style.vert) {
    const own = eastAsianState(style);
    return { combine: own.combine ?? base.combine, ...(style.vert ? { vert: true, compress: own.compress } : { vert: base.vert, compress: base.compress }) };
  }
  return style.combine === false && style.vert === false ? { combine: null, vert: false, compress: false } : base;
}
const animationOf = (run: RunProps): TextAnimation | null => (run.animation && run.animation !== 'none' ? run.animation : null);

// The style a paragraph names, null without one. A w:pStyle no style answers to is ignored
// (ECMA-376 17.3.1.27); a heading's id still says its level.
function namedStyleOf(ppr: Element | null, ctx: Ctx): string | null {
  const ps = fc(ppr, 'pStyle'), id = ps && wVal(ps);
  return id && (ctx.styles.definesParagraphStyle(id) || ctx.styles.headingStyleLevel(id)) ? id : null;
}
const styleIdOf = (ppr: Element | null, ctx: Ctx): string | null => namedStyleOf(ppr, ctx) ?? ctx.styles.defaultParagraphStyle();

// Word's own names for the standard styles map onto the editor's registry names.
// `isDefault` marks the document's default paragraph style (Word calls it Normal,
// LibreOffice writes styleId "Standard" with the name "Normal").
function registryName(id: string, wordName: string, isDefault: boolean, heading: number | null): string {
  if (isDefault || id === 'Normal' || /^normal$/i.test(wordName)) return DEFAULT_STYLE;
  if (heading) return `Heading ${heading}`;
  if (/^Title$/i.test(id)) return 'Title';
  if (/^Subtitle$/i.test(id)) return 'Subtitle';
  if (/^Quote$/i.test(id) || /^Quotations?$/i.test(id)) return 'Quotations';
  // The index entry styles: LibreOffice calls them Contents 1…10 and Index 1…9, and naming them that
  // keeps one document's ODF and DOCX legs pointing at the same registry entry.
  const toc = /^toc\s?(10|[1-9])$/i.exec(wordName);
  if (toc) return `Contents ${toc[1]}`;
  const index = /^index\s?([1-9])$/i.exec(wordName);
  if (index) return `Index ${index[1]}`;
  return wordName || id;
}

// The paragraph styles a TOC field regenerates its rows from, by level. Naming them
// gives the index the file's own indent and spacing instead of the editor's fallback.
// Each kind of index has its own family of level styles, LibreOffice's names throughout
// (registryName maps Word's localized `toc n` onto them). Word regenerates its rows from
// the styles, so the family the index belongs to is what says which ones are its own.
const INDEX_LEVEL_STYLES: Record<IndexKind, RegExp | null> = {
  toc: /^Contents (10|[1-9])$/,
  figures: /^Illustration Index (10|[1-9])$/,
  tables: /^Table index (10|[1-9])$/i,
  alphabetical: /^Index (10|[1-9])$/,
  bibliography: null,
};

function tocLevelStyles(ctx: Ctx, maxLevel: number, kind: IndexKind = 'toc'): (string | null)[] | null {
  const pattern = INDEX_LEVEL_STYLES[kind];
  if (!pattern) return null;
  const out: (string | null)[] = [];
  for (const id of ctx.styles.namedParagraphStyles().keys()) {
    const name = ctx.styleNames.get(id) ?? '';
    const level = Number(pattern.exec(name)?.[1]);
    if (!level || level > maxLevel) continue;
    ctx.usedStyles.add(id);
    out[level - 1] = name;
  }
  return out.some(Boolean) ? Array.from(out, (s) => s ?? null) : null;
}

// w:spacing's line as the model spells it: a factor of the single line (240) under
// "auto", a fixed height in pt under "exact", a least one under "atLeast".
function lineSpacing(line: number | null, rule: string | null): string | null {
  if (line == null) return null;
  if (!rule || rule === 'auto') return line < 0 ? null : String(round2(line / 240));
  if (rule === 'atLeast') return line > 0 ? atLeastValue(snapPt(twipToPt(line))) : '1';
  return rule === 'exact' && line > 0 ? `${snapPt(twipToPt(line))}pt` : null;
}

// What a style declares itself: its resolved props minus the parent's.
function ownProps<T extends object>(resolved: T, parent: T): T {
  const out = {} as T;
  for (const key of Object.keys(resolved) as (keyof T)[]) {
    if (resolved[key] !== undefined && resolved[key] !== parent[key]) out[key] = resolved[key];
  }
  return out;
}

// A ruled style that joins its paragraphs' boxes over a parent that does not says so.
function ownPara(resolved: ParaProps, parent: ParaProps): ParaProps {
  const out = ownProps(resolved, parent);
  if (parent.borderJoin === false && resolved.borderJoin == null && PARA_BORDER_SIDES.some(([, attr]) => (resolved[attr] ?? 'none') !== 'none')) out.borderJoin = true;
  return out;
}

function stylePara(ctx: Ctx, id: string | null): ParaProps {
  if (!id) return {};
  const out: ParaProps = {};
  const sp = ctx.styles.paragraphSpacing(id);
  if (sp.before != null) out.spaceBefore = snapPt(twipToPt(sp.before));
  if (sp.after != null) out.spaceAfter = snapPt(twipToPt(sp.after));
  // Not suppressed against single spacing — the document default may be something else
  // (Word writes 1.08), and a style declaring 1 would then inherit that instead. What
  // the parent style already supplies is dropped by the caller's ownProps.
  const spacing = lineSpacing(sp.line ?? null, sp.lineRule ?? null);
  if (spacing) out.lineHeight = spacing;
  const jc = ctx.styles.paragraphAlign(id);
  if (jc === 'center') out.textAlign = 'center';
  else if (jc === 'both' || jc === 'distribute') out.textAlign = 'justify';
  else {
    const edge = DocxStyles.physicalJc(jc, ctx.styles.paragraphBidi(id) === true);
    if (edge === 'right' || edge === 'left') out.textAlign = edge;
  }
  const ind = ctx.styles.styleIndentTwip(id);
  if (ind != null) out.indent = round2(twipToCm(ind));
  const first = ctx.styles.styleFirstLineTwip(id);
  if (first != null) out.indentFirst = round2(twipToCm(first));
  const right = ctx.styles.styleRightTwip(id);
  if (right != null) out.indentRight = round2(twipToCm(right));
  // Text flow, resolved; the caller keeps what differs from the parent (or, at the root,
  // from the editor's default).
  out.keepNext = ctx.styles.paragraphKeepNext(id);
  out.keepLines = ctx.styles.paragraphKeepLines(id);
  out.widowControl = ctx.styles.paragraphWidowControl(id);
  out.pageBreakBefore = ctx.styles.paragraphPageBreakBefore(id);
  // 'none': a style that clears every stop it inherits.
  out.tabStops = formatTabStops(ctx.styles.paragraphTabs(id)) ?? 'none';
  // The style's own rule lines and colored field — a Title's rule lives here, not on the
  // block, so every paragraph the style governs draws it (styleCss).
  // 'transparent' where one along the chain takes the shading away again.
  const shd = ctx.styles.paragraphShading(id);
  if (shd) out.backgroundColor = shadingFill(shd) ?? 'transparent';
  const pads: Partial<Record<RuleSide, number>> = {};
  for (const [wSide, attr] of PARA_BORDER_SIDES) {
    // The nearest level that declares the side decides it: 'none' where that takes one away.
    const levels = ctx.styles.paragraphBorders(id).map((pBdr) => fc(pBdr, wSide)).filter((el) => !!el);
    for (const side of levels.slice(0, 1)) {
      const v = paraBorderAttr(side);
      if (v) {
        out[attr] = v;
        pads[attr] = intAttr(side, W, 'space') ?? 0;
      } else if (levels.some(paraBorderAttr)) out[attr] = 'none';
    }
  }
  const pad = packPads(pads);
  if (pad) out.borderPadding = pad;
  // A style's w:between keeps each of its paragraphs a box of its own, as LibreOffice
  // draws it and writes it to ODF (join-border="false", probed); nil lets them merge.
  const between = ctx.styles.paragraphBorders(id).map((pBdr) => fc(pBdr, 'between')).find(Boolean);
  if (Object.keys(pads).length && between && paraBorderAttr(between)) out.borderJoin = false;
  return out;
}

// A style chain with its theme font by name, as the registry's style draws it and a run's is measured.
function themed(run: RunProps, ctx: Ctx): RunProps {
  const font = run.font ?? ctx.styles.themeFont(run.fontTheme ?? 'minor');
  return font ? { ...run, font } : run;
}

// `own` reads the style's own chain without docDefaults — a character style adds to the
// paragraph's formatting, so the document defaults are not its properties.
function styleText(ctx: Ctx, id: string | null, own = false): TextProps {
  if (!id) return {};
  // A character style adds to the run it decorates, so its own chain saying nothing
  // about kerning means "unchanged", not Word's off.
  if (own) {
    const run = ctx.styles.styleOwn(id), t = runTextProps(run.fontTheme ? themed(run, ctx) : run);
    if (run.kernHalfPt == null) delete t.kerning;
    if (run.color === AUTO_COLOR) t.color = AUTO_COLOR;
    if (run.lang) t.lang = run.lang;
    if (run.langEastAsia) t.langAsian = run.langEastAsia;
    return Object.assign(t, boxTextProps(run));
  }
  // A paragraph style naming no font uses the document's theme (minorHAnsi for body,
  // majorHAnsi for headings) — the family single line spacing is measured against.
  const run = ctx.styles.paragraphRun(id);
  const out = Object.assign(runTextProps(themed(run, ctx)), boxTextProps(run));
  // Its languages where they are not the document's (the default style's), which the
  // caller's ownProps narrows to those differing from the parent's.
  if (run.color === AUTO_COLOR) out.color = AUTO_COLOR;
  const doc = ctx.styles.paragraphRun(null);
  if (run.lang && run.lang !== doc.lang) out.lang = run.lang;
  if (run.langEastAsia && run.langEastAsia !== doc.langEastAsia) out.langAsian = run.langEastAsia;
  return out;
}

// Word kerns nothing unless w:kern names the size to start at, and a document that
// says so for headings only leaves body text unkerned (probed against LibreOffice).
function kernsAt(run: RunProps): boolean {
  const kern = run.kernHalfPt ?? 0;
  return kern > 0 && (run.sizeHalfPt == null || run.sizeHalfPt >= kern);
}

function runTextProps(run: RunProps): TextProps {
  const out: TextProps = {};
  // Our own export declares the metric twin; keep the registry on the on-screen name.
  if (run.font) out.fontFamily = screenFontName(run.font);
  if (run.fontEastAsia) out.fontFamilyAsian = screenFontName(run.fontEastAsia);
  if (run.sizeHalfPt != null) out.fontSizePt = Math.round((run.sizeHalfPt / 2) * 10) / 10;
  if (run.spacingTwip != null) out.letterSpacingPt = Math.round((run.spacingTwip / 20) * 100) / 100;
  out.kerning = kernsAt(run);
  if (run.kernHalfPt) out.kernFromPt = run.kernHalfPt / 2;
  if (run.bold != null) out.bold = run.bold;
  if (run.italic != null) out.italic = run.italic;
  if (run.underline != null) out.underline = run.underline && lineValue(docxLine(run));
  if (run.strike != null) out.strike = run.strike && (run.doubleStrike ? { style: 'double' } : true);
  const color = hexColor(run.color);
  if (color) out.color = color;
  if (run.caps != null) out.caps = run.caps;
  if (run.outline != null) out.outline = run.outline;
  if (run.shadow != null) out.shadow = run.shadow;
  if (run.relief) out.relief = run.relief;
  if (run.hidden != null) out.hidden = run.hidden;
  // One element states both halves: the model keeps what it switches on, and both offs
  // only for an element switching nothing on (styleSheetFromDocx restores a parent's off).
  if (run.combine) out.textCombine = run.combine;
  if (run.vert) Object.assign(out, { textRotation: 90, textRotationFit: !!run.vertCompress });
  if (run.combine === false && run.vert === false) Object.assign(out, { textCombine: false, textRotation: 0 });
  if (run.animation) out.textAnimation = run.animation;
  if (run.emphasis != null) out.emphasis = run.emphasis;
  if (run.wordRaw) out.docxRunRaw = run.wordRaw;
  for (const k of W14_KEYS) if (run[k]) (out as Record<string, unknown>)[k] = run[k];
  for (const k of W14_OFFS) if (run[k] === false) out[k] = false;
  return out;
}

// The w14 effects (utils/w14Effects.ts); the drawn three have an off.
type W14Key = 'textOutline' | 'textShadow' | 'textGlow' | 'textFxRaw' | 'fontFeatures';
const W14_KEYS: W14Key[] = ['textOutline', 'textShadow', 'textGlow', 'textFxRaw', 'fontFeatures'];
const W14_OFFS = ['textOutline', 'textShadow', 'textGlow'] as const;

// The document's style registry: the built-ins with the file's own definitions merged
// over them — only the styles blocks reference, plus their parent chains.
// Word keeps chapter numbering as one multilevel numbering the heading styles point at
// (w:numPr on the style, w:pStyle in the level). Level N is whatever "Heading N" uses.
function outlineFromDocx(ctx: Ctx, used: { numId: number; ilvl: number }[]): OutlineNumbering | null {
  const styleOf = new Map([...ctx.styles.namedParagraphStyles().keys()].map((id) => [ctx.styles.headingStyleLevel(id), id]));
  const styled = Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => ctx.styles.styleNumPr(styleOf.get(i + 1) ?? `Heading${i + 1}`));
  for (let level = 1; level <= MAX_OUTLINE_LEVELS; level++) {
    const styleNp = styled[level - 1];
    // A heading set to another depth of the list the styles count in says nothing about its level.
    const direct = ctx.headingNumPr.get(level), stray = direct && direct.ilvl !== level - 1
      && styled.some((s, i) => s?.numId && s.ilvl === i && sameNum({ ...s, ilvl: 0 }, { ...direct, ilvl: 0 }, ctx));
    let np = (styleNp?.numId ? styleNp : stray ? null : direct) ?? null;
    // A level no heading counts on gives way to one of the chapters' list that some do.
    if (!np || !used.some((u) => sameNum(u, np, ctx))) np = used.find((u) => u.ilvl === level - 1 && ctx.outlineNums.some((o) => sameNum(o, { ...u, ilvl: o?.ilvl ?? 0 }, ctx))) ?? np;
    ctx.outlineNums[level - 1] = np;
  }
  // A level no heading counts on still stands in the labels of the deeper ones that name it.
  const own = [...ctx.outlineNums], out: OutlineNumbering = [];
  let numbered = false;
  for (let level = 1; level <= MAX_OUTLINE_LEVELS; level++) {
    const np = own[level - 1], named = (o: typeof np, i: number) => !!o && o.ilvl === i && i >= level
      && used.some((u) => sameNum(u, o, ctx)) && !!ctx.styles.level(o.numId, i).lvlText?.includes(`%${level}`);
    const over = np ? null : own.find(named), at = over ? { numId: over.numId, ilvl: level - 1 } : np;
    let def = at ? outlineLevelFromDocx(at, level, out, ctx) : null;
    if (over && def?.format === 'none') def = null;
    if (over && def) ctx.outlineNums[level - 1] = at;
    if (def) numbered = true;
    out.push(def ?? { ...DEFAULT_OUTLINE_LEVEL });
  }
  // Trailing unnumbered levels carry nothing — a definition ends at its last number.
  while (out.length && !showsLabel(out[out.length - 1])) out.pop();
  return numbered ? out : null;
}

// The lists apart from the chapters' that headings count in by their style, behind those levels.
// A list is known by its levels in `outlineNums`; one of the chapters' own never joins twice.
function withFurtherLists(ctx: Ctx, chapters: Element[]): OutlineNumbering | null {
  const lists = [ctx.outline], key = (np: { numId: number } | null | undefined) => np && ctx.styles.counterKey(np.numId);
  const styled = [...ctx.styles.namedParagraphStyles().keys()].filter((id) => !ctx.styles.headingStyleLevel(id) && isHeadingStyle(id, ctx)).map((id) => ctx.styles.styleNumPr(id));
  for (const np of [...chapters.map((p) => headingNum(fc(p, 'pPr'), ctx)), ...styled]) {
    if (!np?.numId || lists.length > MAX_FURTHER_LISTS || ctx.outlineNums.some((o) => key(o) === key(np))) continue;
    const levels: OutlineNumbering = [];
    for (let l = 1; l <= 9; l++) levels.push(outlineLevelFromDocx({ numId: np.numId, ilvl: l - 1 }, l, levels, ctx) ?? { ...DEFAULT_OUTLINE_LEVEL });
    if (!levels.some(showsLabel)) continue;
    levels.forEach((_, i) => { ctx.outlineNums[lists.length * MAX_OUTLINE_LEVELS + i] = { numId: np.numId, ilvl: i }; });
    lists.push(levels);
  }
  return lists.length > 1 ? joinOutline(lists) : ctx.outline;
}
const isHeadingStyle = (id: string, ctx: Ctx): boolean => { const l = ctx.styles.styleOutlineLvl(id); return l != null && l >= 0 && l <= 8; };

// One level of a numbering as a heading's; null where it sets no label. `above`: the levels before it.
function outlineLevelFromDocx(np: { numId: number; ilvl: number }, level: number, above: OutlineNumbering, ctx: Ctx): OutlineNumbering[number] | null {
  const def = ctx.styles.level(np.numId, np.ilvl);
  // A format the editor lacks counts 1, 2, 3, as in a list; a bullet is a label without a number.
  const fixed = def ? fixedLabel(def) : null;
  const sign = def && fixed == null && /^(bullet|none)$/.test(def.numFmt ?? '') ? bulletCharFromDocx(def.lvlText, def.bulletFont) ?? '•' : null;
  const format = sign ? 'none' : def?.numFmt && !/^(bullet|none)$/.test(def.numFmt) ? knownNumFormat(wordFmtChar(def.numFmt))
    // An empty label still sets the heading's indent.
    : fixed || (fixed === '' && (def?.leftTwip || def?.hangingTwip)) ? 'none' : null;
  if (!format) return null;
  const text = def.lvlText ?? '';
  const holders = [...text.matchAll(/%\d/g)];
  const last = holders[holders.length - 1];
  // The label's own run, and where Word hangs it: the level's indent is the stop its
  // tab runs to, the first line the place the label itself starts.
  const labelText = def.run ? runTextProps(def.run) : null;
  const carried = def.carried && withLevelTab(def.carried, null); // the stop is tabCm
  const indentCm = def.leftTwip != null ? round2(twipToCm(def.leftTwip)) : 0;
  const firstCm = def.hangingTwip != null ? round2(-twipToCm(def.hangingTwip)) : 0;
  return {
    format,
    prefix: fixed ?? (holders.length ? text.slice(0, holders[0].index) : ''),
    suffix: (last ? text.slice((last.index ?? 0) + 2) : '') + (def.suffix === 'space' ? ' ' : ''),
    ...(fixed != null ? { displayLevels: 0 } : chainLook(chainOfFormat(text, true), level, above)),
    start: ctx.styles.startOverride(np.numId, np.ilvl) ?? def.start ?? 1,
    ...(def.legal ? { legal: true } : {}),
    ...(carried ? { docx: carried } : {}),
    ...(def.rightAligned ? { labelAlign: 'right' as const } : {}),
    ...(sign ? bulletLabel(sign, labelText) : labelText && Object.keys(labelText).length ? { labelText } : {}),
    ...(indentCm ? { indentCm } : {}),
    ...(firstCm ? { firstIndentCm: firstCm } : {}),
    ...(def.suffix === 'space' || def.suffix === 'nothing' ? {} : { tabCm: levelTabsCm(def.carried)[0] ?? indentCm }),
  };
}

// A heading's numbering: the paragraph's own w:numId and w:ilvl, each over its style's; null = none.
function headingNum(ppr: Element | null, ctx: Ctx): { numId: number; ilvl: number } | null {
  const numPr = fc(ppr, 'numPr'), ps = fc(ppr, 'pStyle'), styleNp = ctx.styles.styleNumPr(ps ? wVal(ps) : null);
  const own = (name: string) => { const el = fc(numPr, name), n = el ? parseInt(wVal(el) ?? '', 10) : NaN; return Number.isFinite(n) ? n : null; };
  const numId = own('numId') ?? styleNp?.numId ?? 0;
  return numId ? { numId, ilvl: Math.min(8, Math.max(0, own('ilvl') ?? styleNp?.ilvl ?? 0)) } : null;
}
const sameNum = (a: { numId: number; ilvl: number } | null, b: { numId: number; ilvl: number } | null, ctx: Ctx): boolean =>
  !!a && !!b && a.ilvl === b.ilvl && ctx.styles.counterKey(a.numId) === ctx.styles.counterKey(b.numId);

// The chapter level a heading counts on, 0 where it has no numbering or another list's.
function headingCountsOn(ppr: Element | null, level: number, ctx: Ctx): number {
  const np = headingNum(ppr, ctx);
  return sameNum(ctx.outlineNums[level - 1] ?? null, np, ctx) ? level : ctx.outlineNums.findIndex((o) => sameNum(o, np, ctx)) + 1;
}

function setRunRaw(text: TextProps, raw: TextProps['docxRunRaw']): void {
  if (raw) text.docxRunRaw = raw; else delete text.docxRunRaw;
}

function collectStyleSheet(ctx: Ctx): StyleSheet {
  const defs = ctx.styles.namedParagraphStyles();
  const sheet = builtinStyleSheet();
  const keep = new Set<string>();
  // Body paragraphs carry no w:pStyle, so the default style never reaches usedStyles —
  // yet run suppression resolves against it, so Standard has to carry it or the file's
  // body font is dropped without any run mark taking its place.
  const roots = new Set(ctx.usedStyles);
  // Somebody's own styles stay whether or not a paragraph uses one, and the file's look of
  // the registry's built-ins; one of the heading family only where no heading was measured
  // against the editor's instead. The word processors' others are defined in every file.
  for (const [id, def] of defs) {
    const builtin = sheet.paragraph[ctx.styleNames.get(id) ?? def.name];
    if (builtin ? !(ctx.plainHeading && inHeadingFamily(builtin.name)) : isOwnDocxStyle('paragraph', def.name, ctx.styles.isCustom(id))) roots.add(id);
  }
  const defaultId = ctx.styles.defaultParagraphStyle();
  if (defaultId) roots.add(defaultId);
  for (const id of roots) {
    let cur: string | null = id;
    const seen = new Set<string>();
    while (cur && defs.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      keep.add(cur);
      cur = defs.get(cur)!.basedOn;
    }
  }
  // The default style's complex-script language is the document's (documentLanguage).
  const docBidi = ctx.styles.paragraphRun(null).langBidi;
  for (const id of keep) {
    const def = defs.get(id)!;
    const name = ctx.styleNames.get(id) ?? def.name;
    const parentId = def.basedOn;
    const parent = parentId ? ctx.styleNames.get(parentId) ?? parentId : null;
    const builtin = sheet.paragraph[name];
    const style: Style = {
      name,
      parent: parent && parent !== name ? parent : builtin?.parent ?? null,
      next: def.next ? ctx.styleNames.get(def.next) ?? def.next : builtin?.next ?? null,
      builtin: builtin?.builtin,
      ...(ctx.styles.isHidden(id) && !builtin && !ctx.usedStyles.has(id) ? { hidden: true } : {}),
      para: ownPara(stylePara(ctx, id), stylePara(ctx, parentId)),
      text: ownProps(styleText(ctx, id), styleText(ctx, parentId)),
    };
    // A w:eastAsianLayout switching one half on switches the parent's other half off.
    const own = styleText(ctx, id), above = styleText(ctx, parentId);
    if (above.textCombine && !own.textCombine) style.text.textCombine = false;
    if (above.textRotation && !own.textRotation) style.text.textRotation = 0;
    setRunRaw(style.text, runRawBeyond(own.docxRunRaw, above.docxRunRaw, !parentId && ctx.styles.paragraphRun(id).langBidi === docBidi ? ['lang'] : []));
    // A root style states only flow that differs from the editor's default; a heading
    // style states its keep, as the editor's heading default is to keep.
    const flowDefault = { keepNext: /^Heading \d+$/.test(name), keepLines: false, widowControl: true, pageBreakBefore: false };
    for (const [k, v] of Object.entries(flowDefault) as [keyof typeof flowDefault, boolean][]) {
      const resolved = stylePara(ctx, id)[k];
      if (!parentId && style.para[k] === v) delete style.para[k];
      if (k === 'keepNext' && v && resolved === false) style.para.keepNext = false;
    }
    if (style.text.color === AUTO_COLOR && !above.color) delete style.text.color;
    if (!parentId && style.para.tabStops === 'none') delete style.para.tabStops;
    if (style.para.backgroundColor === 'transparent' && !shadingFill(ctx.styles.paragraphShading(parentId))) delete style.para.backgroundColor;
    // One without a parent in the file has neither the bold nor the spacing of the editor's Heading above it.
    if (!parentId && style.parent === HEADING_PARENT) {
      style.text.bold ??= false;
      style.para.spaceBefore ??= 0;
      style.para.spaceAfter ??= 0;
    }
    // A paragraph frame (w:framePr) is the style's own, as the file states it; its children
    // inherit it through the parent chain.
    const frame = ctx.styles.paragraphOwnFramePr(id);
    if (frame) style.para.framePr = frame;
    // Properties nobody draws go along (docxParaRaw.ts); a between line the export derives from
    // the style's own top or bottom one does not.
    const line = [style.para.borderTop, style.para.borderBottom].find((b) => b && b !== 'none');
    const derived = style.para.borderJoin === false && !!line && paraBorderAttr(ctx.styles.paragraphBorders(id).map((b) => fc(b, 'between')).find(Boolean) ?? null) === line;
    const raw = withoutParaRaw(ctx.styles.paragraphOwnRaw(id), derived ? ['pBdr/between'] : []);
    if (raw) style.para.docxParaRaw = raw;
    const contextual = ctx.styles.paragraphContextualSpacing(id);
    if (contextual !== ctx.styles.paragraphContextualSpacing(parentId)) style.para.contextualSpacing = contextual;
    const level = /^Heading (\d+)$/.exec(name);
    if (level) style.outlineLevel = Number(level[1]);
    else if (isHeadingStyle(id, ctx)) {
      const np = ctx.styles.styleNumPr(id), at = ctx.outlineNums.findIndex((o) => sameNum(o, np, ctx)) + 1;
      if (at > MAX_OUTLINE_LEVELS) style.numLevel = at;
    }
    const flags = ctx.styles.flags(id, (other) => ctx.charStyleNames.get(other));
    if (flags) style.docx = flags;
    sheet.paragraph[name] = style;
  }
  // w:docDefaults alone can carry the body font (a file need not declare a default
  // style), and it is what run suppression compares against — so Standard tracks it.
  const standard = sheet.paragraph[DEFAULT_STYLE];
  if (standard) {
    standard.text = { ...standard.text, ...runTextProps(themed(ctx.styles.paragraphRun(null), ctx)) };
    setRunRaw(standard.text, runRawBeyond(ctx.styles.paragraphRun(null).wordRaw, undefined, ['lang']));
    dropDefaultAsianFont(standard.text, ctx.mainLang ?? null);
  }
  // A character style keeps its parents (w:basedOn) but a property-less root such as the
  // default paragraph font: each holds what differs from the one above.
  const isCharParent = (id: string | null) => !!id && ctx.charStyleNames.has(id) && Object.keys(ctx.styles.styleOwn(id)).length > 0;
  const charKeep = new Set<string>();
  const charRoots = new Set(ctx.usedCharStyles);
  for (const [id, name] of ctx.charStyleNames) if (sheet.character[name] || (isOwnDocxStyle('character', name, ctx.styles.isCustom(id)) && !ctx.styles.isLinked(id))) charRoots.add(id);
  for (const used of charRoots) {
    for (let cur: string | null = used, seen = new Set<string>(); cur && !seen.has(cur); cur = ctx.styles.styleBasedOn(cur)) {
      seen.add(cur);
      charKeep.add(cur);
      if (!isCharParent(ctx.styles.styleBasedOn(cur))) break;
    }
  }
  for (const id of charKeep) {
    const name = ctx.charStyleNames.get(id) ?? id;
    const builtin = sheet.character[name];
    const parentId = ctx.styles.styleBasedOn(id);
    const parent = parentId && charKeep.has(parentId) ? ctx.charStyleNames.get(parentId) ?? parentId : null;
    const own = styleText(ctx, id, true), above = parent ? styleText(ctx, parentId, true) : {};
    const text = parent ? ownProps(own, above) : own;
    if (above.textCombine && !own.textCombine) text.textCombine = false;
    if (above.textRotation && !own.textRotation) text.textRotation = 0;
    setRunRaw(text, runRawBeyond(own.docxRunRaw, above.docxRunRaw));
    const flags = ctx.styles.flags(id, (other) => ctx.styleNames.get(other));
    sheet.character[name] = { name, ...(flags ? { docx: flags } : {}), parent: parent !== name ? parent : null, next: null, builtin: builtin?.builtin, ...(ctx.styles.isHidden(id) && !builtin && !ctx.usedCharStyles.has(id) ? { hidden: true } : {}), para: {}, text };
  }
  const usedLists = new Set(ctx.usedListStyles.values());
  const loose = ctx.styles.namedNumberingStyles().filter(({ id, name }) => !usedLists.has(name) && (sheet.list[name] || isOwnDocxStyle('list', name, ctx.styles.isCustom(id))));
  for (const [numId, name] of [...ctx.usedListStyles, ...loose.map(({ numId, name }): [number, string] => [numId, name])]) {
    sheet.list[name] = listStyleFromDocx(name, ctx, numId, sheet.list[name]?.builtin);
  }
  sheet.outline = ctx.outline;
  const fontClasses = docxFontClasses(ctx.files);
  if (fontClasses) sheet.fontClasses = fontClasses;
  return sheet;
}

// A linked numbering's levels → the registry's shape, mirroring makeListNode's math
// (Word writes 9 levels; each indentCm is the margin step past the 1.27cm base).
function listStyleFromDocx(name: string, ctx: Ctx, numId: number, builtin?: boolean): ListStyle {
  const levels: ListLevelStyle[] = [];
  let multilevel = false;
  let prevLeftCm = 0;
  for (let l = 0; l < MAX_LIST_LEVELS; l++) {
    const def = ctx.styles.level(numId, l);
    if (!Object.keys(def).length) break;
    const fixed = fixedLabel(def);
    const bullet = fixed == null && (!def.numFmt || def.numFmt === 'bullet' || def.numFmt === 'none');
    const level: ListLevelStyle = { kind: bullet ? 'bullet' : 'number' };
    const leftCm = round2(def.leftTwip != null ? twipToCm(def.leftTwip) : prevLeftCm + LIST_LEFT_STEP_CM);
    const extra = round2(leftCm - prevLeftCm - LIST_LEFT_STEP_CM);
    if (extra) level.indentCm = extra;
    prevLeftCm = leftCm;
    if (def.rightAligned) level.markerAlign = 'right';
    if (def.hangingTwip != null && def.hangingTwip !== LIST_HANGING_TWIP) level.hanging = round2(twipToCm(def.hangingTwip));
    const follow = levelSuffix(def);
    if (follow) level.markerSuffix = follow;
    if (def.carried) level.docx = def.carried;
    if (bullet) {
      const ch = bulletCharFromDocx(def.lvlText, def.bulletFont);
      if (ch) level.bulletChar = ch;
    } else if (fixed != null) {
      level.numType = NO_NUMBER;
      if (fixed) level.numPrefix = fixed;
    } else {
      if (((def.lvlText ?? '').match(/%\d/g) ?? []).length > 1) multilevel = true;
      const key = orderedTypeFromFormat(wordFmtChar(def.numFmt), lvlSuffix(def.lvlText));
      level.numType = key === 'multilevel' ? 'decimal' : key;
      // The text around a level's number, or around a chain's numbers ("%1.%2").
      const [, before, after] = /^(.*?)%\d(?:.*%\d)?(.*)$/s.exec(def.lvlText ?? '') ?? [];
      const shown = l ? lvlChain(def, l) : null;
      if (shown && shown !== chainOf(1, l + 1)) level.numChain = shown;
      if (after != null) Object.assign(level, numAffixAttrs(placesOf(def) > 1 || (multilevel && !shown) ? 'decimal' : key, before, after));
      if (!l && placesOf(def) < 2 && !def.legal && wordFmtChar(def.numFmt) !== '1' && key !== 'multilevel') level.chainTop = key;
      if (def.start != null && def.start !== 1) level.startAt = def.start;
    }
    const chainFormat = level.kind === 'number' ? lvlChainFormat(ctx, numId, l) : null;
    if (chainFormat) level.chainFormat = chainFormat;
    levels.push(level);
  }
  const style: ListStyle = { name, levels };
  if (builtin) style.builtin = true;
  if (multilevel) style.multilevel = true;
  else for (const level of levels) { delete level.numChain; delete level.chainTop; }
  return style;
}

// `around`: what a list item's list stands in.
function convertParagraph(el: Element, ctx: Ctx, kind: BlockKind, boldByDefault: boolean, around: BlockKind = kind): Node {
  const ppr = fc(el, 'pPr');
  const level = headingLevelOf(ppr, ctx);
  // Alignment: direct w:pPr/w:jc wins, else resolve it from the style chain (the default
  // paragraph style commonly carries justify), so style-level alignment isn't lost.
  const directJc = fc(ppr, 'jc');
  const styleJc = ctx.styles.paragraphAlign(namedStyleOf(ppr, ctx));
  const mathJc = mathParaAlign(el, ctx);
  const jcVal = mathJc ?? (directJc ? wVal(directJc) : styleJc);
  const styleId = styleIdOf(ppr, ctx);
  // w:bidi — the block's own base direction; resolved first, alignment suppression
  // depends on it (the base direction decides which edge is the unset default).
  const directBidi = fc(ppr, 'bidi');
  const bidi = directBidi ? onOff(directBidi) : ctx.styles.paragraphBidi(styleId);
  // Only DIRECT w:pPr counts as formatting on the block; the style's own lives in the
  // registry — except in a cell, which carries no style name, so its chain is baked in
  // over the table style's w:pPr (probed: that ranks *below* the paragraph style). A
  // header/footer paragraph carries none either, and bakes its Header/Footer style in.
  const baked = kind === 'cell' || kind === 'zone';
  // w:jc is an edge by the paragraph's own w:bidi (a formula's m:jc is not); one the style
  // supplies lands at the other edge in a paragraph of the other direction, so it counts.
  const physJc = mathJc ?? DocxStyles.physicalJc(jcVal, bidi === true);
  // Word takes a paragraph's direction from w:bidi alone, never from the section.
  const rtl = bidi ?? (ctx.sectionDir && ctx.pageRtl);
  const physStyleJc = DocxStyles.physicalJc(styleJc, ctx.styles.paragraphBidi(styleId) === true);
  const jcBeyondStyle = (jc: string | null) => (directJc || baked || kind === 'list' || jc !== physStyleJc ? jc : null);
  const attrs = blockAttrs(ppr, kind, level, mathJc ?? jcBeyondStyle(physJc),
    baked || kind === 'list' ? ctx.styles.paragraphSpacing(styleId) : {},
    rtl, kind === 'zone' ? null : physStyleJc);
  // Paragraph background ("colored field", w:shd) + per-side borders ("rule line", w:pBdr).
  Object.assign(attrs, readParaBox(ppr, ctx));
  const stated = { spaceBefore: attrs.spaceBefore, spaceAfter: attrs.spaceAfter };
  const dropsSpace = applyContextualSpacing(el, ppr, ctx, styleId, attrs, kind);
  const auto = applyAutoSpacing(el, ppr, ctx, styleId, attrs);
  // A list item carries no style name either and renders the default style's spacing (a
  // heading item its heading style's), so its own style's spacing rides where they differ.
  if (kind === 'list') {
    const base = unnamedStyleOf(ctx, styleId, level);
    const def = blockAttrs(null, kind, level, null, ctx.styles.base.paragraphSpacing(base));
    for (const key of ['spaceBefore', 'spaceAfter', 'lineHeight']) if (attrs[key] === (def[key] ?? (level || key === 'lineHeight' ? undefined : 0))) delete attrs[key];
    for (const key of ['spaceBefore', 'spaceAfter'] as const) if (stated[key] === (def[key] ?? (level ? undefined : 0))) delete stated[key];
    const own = ctx.styles.paragraphContextualSpacing(base);
    if ((dropsSpace || auto) !== own) attrs.contextualSpacing = !own;
    (attrs as { [FILE_SPACING]?: FileSpacing })[FILE_SPACING] = { stated, base: own, usual: { spaceBefore: Number(def.spaceBefore ?? 0), spaceAfter: Number(def.spaceAfter ?? 0) } };
  }
  const hiddenMark = paragraphMarkHidden(ppr, ctx);
  if (hiddenMark != null) attrs.hiddenMark = hiddenMark;
  const revMark = paragraphMarkRevisions(ppr, ctx);
  if (revMark) attrs.revMark = revMark;
  const change = fc(ppr, 'pPrChange');
  let former: RunBase | undefined;
  if (change) {
    const before = el.ownerDocument.createElementNS(W, 'p'), old = fc(change, 'pPr');
    if (old) before.appendChild(old.cloneNode(true));
    const now = kind === 'list' ? paragraphNum(el, ctx) : null, num = paragraphNum(before, ctx);
    // An item's further paragraph has only its indent to say that it was one before.
    const left = (pPr: Element | null) => { const ind = fc(pPr, 'ind'); return ind && (intAttr(ind, W, 'left') ?? intAttr(ind, W, 'start')); };
    const further = kind === 'list' && !now && !num && left(old) === left(ppr);
    const sameList = further || (now?.numId === num?.numId && now?.ilvl === num?.ilvl && !(kind === 'list' && !now));
    const was = convertParagraph(before, ctx, num || further ? 'list' : around, boldByDefault);
    former = RUN_BASES.get(before);
    // What the paragraph mark's run and the flag runs state is not in the old w:pPr.
    const unsaid = Object.fromEntries(['fontSize', 'fontFamily', 'fontFamilyAsian', 'lang', 'langAsian', 'noHyphenation', 'snapToGrid', 'hiddenMark'].map((k) => [k, attrs[k]]));
    attrs.revFormat = { id: change.getAttributeNS(W, 'id') ?? '', author: change.getAttributeNS(W, 'author') ?? '', date: docxTime(change),
      old: { ...blockFormat(was.type, { ...was.attrs, ...unsaid }), ...(sameList ? {} : { list: num ? listLevels(before, num, ctx) : [] }) } };
  }
  // A direct left indent of 0 still overrides the style's own one.
  const ind = kind !== 'list' && !baked ? fc(ppr, 'ind') : null;
  const directLeft = ind && !intAttr(ind, W, 'leftChars') ? intAttr(ind, W, 'left') ?? intAttr(ind, W, 'start') : null;
  if (directLeft != null && attrs.indent == null && (ctx.styles.styleIndentTwip(styleId) ?? 0) > 0) {
    attrs.indent = round2(twipToCm(directLeft));
  }
  // So does a first line at the margin, whichever of its two attributes says it.
  if (ind && attrs.indentFirst == null && attrs.indentFirstChars == null && ctx.styles.styleFirstLineTwip(styleId)
    && (intAttr(ind, W, 'hanging') ?? intAttr(ind, W, 'firstLine')) != null) attrs.indentFirst = 0;
  // A side switched off takes away the rule of the style the block renders by.
  const ownRules = fc(ppr, 'pBdr');
  if (ownRules && (betweenGroup(ownRules, ctx)?.lines ?? true)) {
    const under = baked || kind === 'list' ? stylePara({ ...ctx, styles: ctx.styles.base }, unnamedStyleOf(ctx, styleId, level)) : stylePara(ctx, styleId);
    for (const [wSide, attr] of PARA_BORDER_SIDES) {
      const side = fc(ownRules, wSide);
      if (side && !paraBorderAttr(side) && (under[attr] ?? 'none') !== 'none') attrs[attr] = 'none';
    }
  }
  // The editor has no rule node, so Word's horizontal line becomes its paragraph's own
  // bottom rule — a real w:pBdr keeps precedence, only one line can be drawn.
  const hr = hrBorderAttr(el);
  if (hr && (attrs.borderBottom ?? 'none') === 'none') attrs.borderBottom = hr;
  // The baked-in chain must not accrete no-op direct formatting: in a cell, unset
  // spacing renders 0/0 (no word processor passes the default style's spacing into a
  // cell), and single line height is only kept over a non-single default.
  if (baked) {
    // A heading is the other way round: no style name reaches a cell, so the editor
    // draws its level's own 12pt/6pt margins (styles/headings.ts) there — the chain's
    // silence is a real 0 and has to be written, or that pair lands in every heading a
    // cell holds. Word's own spacing at this point is the chain's, baked in above.
    if (level) {
      const hm = HEADING_MARGINS[level - 1];
      if (hm?.topPt) attrs.spaceBefore ??= 0;
      if (hm?.bottomPt) attrs.spaceAfter ??= 0;
    }
    const def = ctx.styles.base.paragraphSpacing(null);
    // The page gives such a paragraph the default style's space above (editor.css).
    if (attrs.spaceBefore === 0 && !level && !def.before) delete attrs.spaceBefore;
    if (attrs.spaceAfter === 0 && !level) delete attrs.spaceAfter;
    const defSingle = (def.line ?? 240) === 240 && (!def.lineRule || def.lineRule === 'auto');
    if (attrs.lineHeight === '1' && defSingle) delete attrs.lineHeight;
  }
  // A body block's style supplies its flow (paragraphStyle.ts lends it); one that carries
  // no style name (cell, list item, zone) carries the resolved value itself.
  const styled = kind === 'body' && !!styleId && ctx.styleNames.has(styleId);
  // The style's right indent likewise; a direct 0 beats a style's.
  const styleRight = ctx.styles.styleRightTwip(styleId);
  if (styleRight && attrs.indentRight == null && attrs.indentRightChars == null) {
    const ind = fc(ppr, 'ind');
    const direct = ind ? intAttr(ind, W, 'right') ?? intAttr(ind, W, 'end') : null;
    if (direct != null ? styled : !styled) attrs.indentRight = round2(twipToCm(direct ?? styleRight));
  }
  if (baked) Object.assign(attrs, unnamedStyleAttrs(ppr, ctx, styleId, level, attrs));
  else if (kind === 'list') {
    // The item's indents are its list's (listItemIndent).
    const { indent: _, indentFirst: __, ...box } = unnamedStyleAttrs(ppr, ctx, styleId, level, attrs);
    Object.assign(attrs, box);
  }
  // Shading the block takes away from the style it renders by: its own named one, else the default.
  if (attrs.backgroundColor == null && styleId && (fc(ppr, 'shd') || (!styled && !shadingFill(ctx.styles.paragraphShading(styleId))))) {
    const under = styled ? ctx.styles.paragraphShading(styleId) : ctx.styles.base.paragraphShading(unnamedStyleOf(ctx, styleId, level));
    if (shadingFill(under)) attrs.backgroundColor = 'transparent';
  }
  const directWc = fc(ppr, 'widowControl');
  const styleWc = ctx.styles.paragraphWidowControl(styleId);
  const wc = directWc ? onOff(directWc) : styleWc;
  if (!wc && (!styled || styleWc)) attrs.widowControl = false;
  if (wc && !(styled ? styleWc : ctx.styles.base.paragraphWidowControl(unnamedStyleOf(ctx, styleId, level)))) attrs.widowControl = true;
  const directKn = fc(ppr, 'keepNext');
  const styleKn = ctx.styles.paragraphKeepNext(styleId);
  const kn = directKn ? onOff(directKn) : styleKn;
  if (!level && kn && (!styled || !styleKn)) attrs.keepNext = true;
  if (!level && !kn && styled && styleKn) attrs.keepNext = false;
  // A heading style the file defines without it (or a plain style given an outline level)
  // lets the heading end a page; one the file only names is Word's built-in, which keeps.
  if (level && !kn && (directKn || !styleId || ctx.styles.definesParagraphStyle(styleId))) attrs.keepNext = false;
  const directKl = fc(ppr, 'keepLines');
  const styleKl = ctx.styles.paragraphKeepLines(styleId);
  if (directKl ? onOff(directKl) && !(styled && styleKl) : styleKl && !styled && !level) attrs.keepLines = true;
  if (directKl && !onOff(directKl) && styled && styleKl) attrs.keepLines = false;
  // A direct w:pageBreakBefore is read in blockAttrs. A body block's style lends its own
  // (paragraphStyle.ts), so the block says only a difference: 'none' for a direct off.
  // A list item carries no style name, so the style's rides it.
  const directPb = fc(ppr, 'pageBreakBefore');
  const stylePb = (kind === 'body' || kind === 'list') && ctx.styles.paragraphPageBreakBefore(styleId);
  if (stylePb && styled) {
    if (directPb && onOff(directPb)) { if (attrs.breakBefore === 'page') delete attrs.breakBefore; }
    else if (directPb && attrs.breakBefore == null) attrs.breakBefore = 'none';
  } else if (stylePb && !directPb) attrs.breakBefore = 'page';
  // "Don't hyphenate this paragraph" — only formatting where the document hyphenates
  // at all; below that switch it says what is already true.
  const directSah = fc(ppr, 'suppressAutoHyphens');
  if (ctx.hyphenate && directSah && onOff(directSah)) attrs.noHyphenation = true;
  // The page's direction is inheritance, not formatting, so only a block that differs
  // from it carries the attr.
  if (rtl !== ctx.pageRtl) attrs.dir = rtl ? 'rtl' : 'ltr';
  // Tab stops: a direct w:tabs adds to and clears from the style's. A body block's style
  // lends its own (paragraphStyle.ts), so the block carries the set only where it differs.
  const directTabs = fc(ppr, 'tabs');
  const styleTabs = formatTabStops(ctx.styles.paragraphTabs(styleId));
  const stops = directTabs ? formatTabStops(applyTabs(ctx.styles.paragraphTabs(styleId), directTabs)) : styleTabs;
  if (stops && !(styled && stops === styleTabs)) attrs.tabStops = stops;
  else if (!stops && styled && styleTabs) attrs.tabStops = 'none';
  // A paragraph frame: a body block's style keeps its own (the style sheet writes it back);
  // a block without a style name carries the chain's, unless it states one itself.
  if (!styled && attrs.framePr == null) {
    const frame = ctx.styles.paragraphFramePr(styleId);
    if (frame) attrs.framePr = frame;
  }
  const raw = mergeParaRaw(paragraphRawOf(ppr, ctx, kind, styled ? styleId : null, styleId, attrs), kind === 'cell' ? hideSideRules(el, ppr, ctx, styleId, rtl, attrs) : null);
  if (raw) attrs.docxParaRaw = raw;
  if (sdtRef(el)) attrs.docxSdt = sdtRef(el);
  let baseRun = ctx.styles.paragraphRun(styleId);
  const name = styleId && kind === 'body' ? ctx.styleNames.get(styleId) : undefined;
  // A block that cannot carry its style's name — one in a cell or a text box — has to
  // carry the formatting instead, so it is measured against the default style: the only
  // thing re-applied on import. A caption's italic and colour live nowhere else.
  // A heading keeps its level in a cell, a box or a zone, where the editor re-applies the
  // level's own style (`hN:not([data-style])`) — so it is measured against that one, the
  // file's where it has one.
  const levelStyle = name ? null : levelStyleOf(ctx, styleId, level);
  const levelStyled = !!levelStyle && levelStyle === styleId;
  const defaults = blockDefaults(themed(ctx.styles.base.paragraphRun(name ? styleId : levelStyle), ctx), level, boldByDefault, !name && !levelStyle);
  defaults.shadeBold = ctx.shadeBold;
  // Under any other style the block and its runs state their font, size, weight and slant,
  // and what else the level's style draws and theirs does not.
  if (!name && !levelStyled && level != null) {
    defaults.fontSizePt = 0;
    defaults.fonts = new Set();
    defaults.statesLook = !styleId || ctx.styles.definesParagraphStyle(styleId);
    baseRun = mergeRunProps(TEXT_OFFS, baseRun);
  }
  // A run inherits the block's own size, not the default style's, so that is what it is
  // measured against — else a size the block overrides is suppressed and lost (odt.ts).
  const ownSizePt = blockDefaults(baseRun, level, boldByDefault).fontSizePt;
  // The block's own language, which its runs are measured against; the document's is
  // the default and no formatting.
  const markLangs = paragraphMarkLanguage(ppr, ctx, baseRun);
  const blockLang = markLangs.lang ?? defaults.lang;
  const blockLangAsian = markLangs.langEastAsia ?? defaults.langAsian;
  // Likewise its style's fonts where the default style has others.
  const styleFont = baseRun.font ?? ctx.styles.themeFont(baseRun.fontTheme ?? 'minor'), styleAsian = baseRun.fontEastAsia;
  const ownFont = !!styleFont && !defaults.statesLook && !defaults.fonts.has(styleFont.toLowerCase());
  const ownAsian = !!styleAsian && !defaults.statesLook && !defaults.asianFonts.has(styleAsian.toLowerCase());
  const runDefaults = {
    ...(Math.abs(ownSizePt - defaults.fontSizePt) > 0.05 ? { ...defaults, fontSizePt: ownSizePt } : defaults),
    ...(ownFont ? { fonts: new Set([styleFont!.toLowerCase()]) } : {}),
    ...(ownAsian ? { asianFonts: new Set([styleAsian!.toLowerCase()]) } : {}),
    lang: blockLang,
    langAsian: blockLangAsian,
  };
  RUN_BASES.set(el, { baseRun, defaults: runDefaults });
  const content = convertInline(el, ctx, baseRun, former ? { ...runDefaults, former } : runDefaults);
  const aligned = el.getElementsByTagNameNS(W, 'ptab').length ? alignmentTabsOf(el, ppr, ctx, styleId, attrs, content) : null;
  if (aligned) Object.assign(attrs, aligned.tabStops && { tabStops: aligned.tabStops }, { docxParaRaw: mergeParaRaw(attrs.docxParaRaw as string | null, aligned.raw) });

  if (name) {
    ctx.usedStyles.add(styleId!);
    if (name !== (level ? `Heading ${level}` : DEFAULT_STYLE)) attrs.styleName = name;
  } else if (levelStyle) {
    // The level's style renders it, so the sheet needs the file's definition of it.
    ctx.usedStyles.add(levelStyle);
  } else if (level) ctx.plainHeading = true;

  // The block's size is the strut of every line. LibreOffice sets a line with text by its
  // runs alone (probed: a 28pt and a 10pt mark over 12pt text, 4.9mm pitch both), so runs
  // agreeing on a size set it, runs of several sizes their smallest, the mark a block without text.
  // A line of in-line objects takes its style's (probed), but in this editor's own file the
  // size their runs and the mark agree on: the block's, which the export puts on both.
  const runSize = uniformRunSize(content);
  const ownSize = Math.abs(ownSizePt - defaults.fontSizePt) > 0.05 ? `${Math.round(ownSizePt * 10) / 10}pt` : null;
  const objectsOnly = !content.some((n) => n.type === 'text') && content.some((n) => (n.type === 'image' || n.type === 'textBox') && !n.attrs?.wrap);
  const strut = runSize === undefined ? smallestRunStrut(content, `${runDefaults.fontSizePt}pt`) : undefined;
  let fs = runSize !== undefined ? runSize ?? ownSize
    : strut !== undefined ? (Math.abs(parseFloat(strut) - runDefaults.fontSizePt) > 0.05 ? strut : ownSize)
    : objectsOnly && !(ctx.styles.base.ownFile && objectsAgree(el, ppr, ctx, baseRun)) ? ownSize : paragraphMarkFontSize(ppr, ctx, baseRun, defaults.fontSizePt);
  // Text with a mark of its own (`markRun`): a line holding only the mark (after a closing
  // break) is set by the mark in both word processors, so a smaller mark is the strut.
  const hasText = content.some((n) => n.type === 'text');
  const markMarks = content.length ? paragraphMarkRun(ppr, ctx, baseRun, runDefaults) : [];
  const markPt = parseFloat(markSizeOf(markMarks) ?? `${runDefaults.fontSizePt}`);
  const lowered = hasText && content[content.length - 1]?.type === 'hardBreak' && markPt < parseFloat(fs ?? `${defaults.fontSizePt}`) - 0.05;
  if (lowered) {
    fs = Math.abs(markPt - defaults.fontSizePt) > 0.05 ? `${Math.round(markPt * 10) / 10}pt` : null;
  }
  if (fs) attrs.fontSize = fs;
  // A run without w:sz keeps its style's size, not the mark's the block now carries.
  if (fs && Math.abs(parseFloat(fs) - runDefaults.fontSizePt) > 0.05) keepRunDefault(content, 'fontSize', `${runDefaults.fontSizePt}pt`);
  const ff = paragraphMarkFont(ppr, ctx, baseRun, defaults);
  if (ff.west) attrs.fontFamily = ff.west;
  if ((ff.west || ownFont) && styleFont) keepRunDefault(content, 'fontFamily', styleFont, baseRun.wordRaw);
  if (ff.asian) attrs.fontFamilyAsian = ff.asian;
  if ((ff.asian || ownAsian) && styleAsian) keepRunDefault(content, 'fontFamilyAsian', styleAsian);
  if (blockLang && blockLang !== defaults.lang) attrs.lang = blockLang;
  if (blockLangAsian && blockLangAsian !== defaults.langAsian) attrs.langAsian = blockLangAsian;
  applyUniformRunFont(attrs, content);
  // The runs' shared size is theirs here, not the strut the mark set.
  if (lowered) { if (fs) attrs.fontSize = fs; else delete attrs.fontSize; }
  // A mark the file leaves to its style is the block's: only one formatted itself, or one
  // closing a break and so seen, is kept apart, or every resized paragraph gained one.
  // Beside a lone field or object too: it is what a new line there takes.
  if ((hasText && content[content.length - 1]?.type === 'hardBreak') || (content.length && markHasLook(ppr))) {
    const markRun = ownMarkRun(markMarks, `${markPt}pt`, attrs, defaults.fontSizePt, [...content].reverse().find((n) => n.type === 'text')?.marks ?? []);
    if (markRun) attrs.markRun = markRun;
  } else if (!content.length && (fc(ppr, 'rPr') || ctx.styles !== ctx.styles.base)) {
    // A block without text: its font is in the attrs above, the rest of its mark in markRun,
    // where it adds to what an unformatted run there shows. A table style's text shows only there.
    const plain = runMarksOf(el.ownerDocument.createElementNS(W, 'w:r'), ctx, baseRun, runDefaults);
    const own = fc(ppr, 'rPr') ? paragraphMarkRun(ppr, ctx, baseRun, runDefaults) : plain;
    const markRun = emptyMarkRun(ctx.styles === ctx.styles.base ? marksBeyond(own, plain) : own);
    if (markRun) attrs.markRun = markRun;
  }
  sinkFrames(content, twipToCm(attrs.spaceBefore != null ? Number(attrs.spaceBefore) * 20 : ctx.styles.paragraphSpacing(styleId).before ?? 0));
  // Over text that all hides, a hidden mark says nothing more: the export writes one there.
  if (attrs.hiddenMark === true && content.length && content.every((c) => c.marks?.some((m) => m.type === 'textStyle' && m.attrs?.hidden === true))) delete attrs.hiddenMark;

  const node: Node = { type: level ? 'heading' : 'paragraph' };
  if (level) {
    attrs.level = level;
    // In a list item w:numPr is the item's, numId 0 that of a further paragraph (export: listedNumLevel).
    const own = kind === 'list' ? fcAll(ppr!, 'numLevel', EDENTEXT_NS)[0] : null;
    const counts = kind === 'list' ? own && numLevelFor(ctx.outline, level, Math.min(MAX_OUTLINE_LEVELS, intAttr(own, W, 'val') ?? level)) : ctx.numLevels.get(el);
    if (counts != null) attrs.numLevel = counts;
  }
  const dropCap = DROP_CAPS.get(el);
  if (dropCap?.style) ctx.usedCharStyles.add(dropCap.style);
  const capChange = DROP_CAP_CHANGES.get(el);
  // A recorded change keeps the cap as it was: the cap paragraph's own w:pPrChange says how,
  // else it is the cap of now.
  if (capChange && !attrs.revFormat) attrs.revFormat = { id: capChange.getAttributeNS(W, 'id') ?? '', author: capChange.getAttributeNS(W, 'author') ?? '',
    date: docxTime(capChange), old: blockFormat(node.type, attrs) };
  if (dropCap) attrs.dropCap = { ...dropCap, style: dropCap.style ? ctx.charStyleNames.get(dropCap.style) ?? dropCap.style : null };
  const oldFrame = capChange ? fc(fc(capChange, 'pPr'), 'framePr') : null;
  const was = !capChange ? attrs.dropCap : oldFrame && /^(?:drop|margin)$/.test(oldFrame.getAttributeNS(W, 'dropCap') ?? '')
    ? normalizeDropCap({ ...attrs.dropCap as DropCap, lines: Number(oldFrame.getAttributeNS(W, 'lines') || 3), distance: Number(oldFrame.getAttributeNS(W, 'hSpace')) > 0 ? twipCm(Number(oldFrame.getAttributeNS(W, 'hSpace'))) : 0 }) : null;
  const old = (attrs.revFormat as { old?: { attrs: Record<string, unknown> } } | undefined)?.old;
  if (dropCap && old) { if (was) old.attrs.dropCap = was; else delete old.attrs.dropCap; }
  // The w:jc a formula's own overrides here is the text's: a paragraph opened after it has it.
  if (mathJc && content.length === 1 && content[0].type === 'formula') {
    const own = textAlignOf(jcBeyondStyle(DocxStyles.physicalJc(directJc ? wVal(directJc) : styleJc, bidi === true)), rtl, kind === 'zone' ? null : physStyleJc);
    if (own !== (attrs.textAlign ?? null)) content[0].attrs!.textAlign = own ?? '';
  }
  if (Object.keys(attrs).length) node.attrs = attrs;
  if (content.length) node.content = content;
  return node;
}

// The alignment tabs of a paragraph, unless some of its tabs have not become text.
function alignmentTabsOf(el: Element, ppr: Element | null, ctx: Ctx, styleId: string | null, attrs: Record<string, unknown>, content: Node[]) {
  const items: Element[] = [], begins: boolean[] = [];
  let begun = false;
  for (const t of el.getElementsByTagNameNS(W, '*')) {
    if (t.parentElement?.localName !== 'r' || t.closest('p') !== el) continue;
    const brk = t.localName === 'cr' || (t.localName === 'br' && /^(?:textWrapping)?$/.test(t.getAttributeNS(W, 'type') ?? ''));
    if (brk || /^p?tab$/.test(t.localName)) { items.push(t); begins.push(!begun); }
    if (brk) begun = false;
    else if (t.localName === 't' ? t.textContent : !/^(?:rPr|lastRenderedPageBreak)$/.test(t.localName) && !(t.localName === 'ptab' && t.getAttributeNS(W, 'alignment') === 'left')) begun = true;
  }
  const isBreak = (t: Element) => t.localName === 'br' || t.localName === 'cr';
  if (items.filter((t) => !isBreak(t)).length !== content.reduce((n, c) => n + (c.text?.split('\t').length ?? 1) - 1, 0)) return null;
  const ind = fc(ppr, 'ind');
  const side = (a: string, b: string, style: number | null | undefined) => twipToCm((ind ? intAttr(ind, W, a) ?? intAttr(ind, W, b) : null) ?? style ?? 0);
  const left = side('left', 'start', ctx.styles.styleIndentTwip(styleId));
  const hanging = ind ? intAttr(ind, W, 'hanging') : null;
  const first = hanging != null ? twipToCm(-hanging) : side('firstLine', 'firstLine', ctx.styles.styleFirstLineTwip(styleId));
  const read = alignmentTabs(items, begins, attrs.tabStops, ctx.cellWidthCm ?? (ctx.zone ? ctx.contentWidthCm : columnWidthCm(ctx)),
    left, side('right', 'end', ctx.styles.styleRightTwip(styleId)), left + first);
  if (!read?.breaks.includes(true)) return read;
  // The tabs that break the line become line breaks; the raw list turns them back.
  const breaks = read.breaks.filter((_, i) => !isBreak(items[i]));
  let i = 0;
  content.splice(0, content.length, ...content.flatMap((c) => (!c.text?.includes('\t') ? [c] : c.text.split(/(\t)/).filter(Boolean)
    .map((text) => (text === '\t' && breaks[i++] ? hardBreakNode(c.marks ?? []) : { ...c, text })))));
  return read;
}

// Word draws a paragraph's side rule in a table cell only where the indent is wider than the
// rule's gap. Takes such rules off the block and returns them to keep; in a file of this
// editor only those it kept hidden, since one the user set there is drawn.
function hideSideRules(p: Element, ppr: Element | null, ctx: Ctx, styleId: string | null, rtl: boolean, attrs: Record<string, unknown>): string | null {
  let host = p.parentElement;
  while (host && !['tc', 'txbxContent', 'body'].includes(host.localName)) host = host.parentElement;
  if (host?.localName !== 'tc') return null;
  const ind = fc(ppr, 'ind'), pads = borderPads(attrs.borderPadding);
  const start = twipToPt((ind ? intAttr(ind, W, 'left') ?? intAttr(ind, W, 'start') : null) ?? ctx.styles.styleIndentTwip(styleId) ?? 0);
  const end = twipToPt((ind ? intAttr(ind, W, 'right') ?? intAttr(ind, W, 'end') : null) ?? ctx.styles.styleRightTwip(styleId) ?? 0);
  let kept: string | null = null;
  for (const [side, attr, inset] of [['left', 'borderLeft', rtl ? end : start], ['right', 'borderRight', rtl ? start : end]] as const) {
    const gap = pads[RULE_SIDES.indexOf(attr)];
    if (!parseBorderAttr(attrs[attr] as string) || attrs[attr] === 'none' || attrs[side === 'left' !== rtl ? 'indentChars' : 'indentRightChars'] != null || inset > gap) continue;
    const el = [fc(ppr, 'pBdr'), ...ctx.styles.paragraphBorders(styleId)].map((b) => fc(b, side)).find(Boolean), rule = el && hiddenRule(el);
    if (!rule || (ctx.styles.ownFile && el.getAttributeNS(W, 'frame') !== '0')) continue;
    kept = mergeParaRaw(kept, rule);
    delete attrs[attr];
  }
  if (kept) {
    const left = packPads(Object.fromEntries(RULE_SIDES.filter((s) => attrs[s] && attrs[s] !== 'none').map((s) => [s, pads[RULE_SIDES.indexOf(s)]])));
    if (left) attrs.borderPadding = left; else delete attrs.borderPadding;
  }
  return kept;
}

// The properties nobody draws (docxParaRaw.ts) a block carries: its own, over its style's where
// it has no style name, less what the default style it is written in gives. The character
// indents, the grid and the hyphenation of its own are attributes; a style's stay in the style.
function paragraphRawOf(ppr: Element | null, ctx: Ctx, kind: BlockKind, named: string | null, styleId: string | null, attrs: Record<string, unknown>): string | null {
  const pBdr = fc(ppr, 'pBdr'), group = pBdr && betweenGroup(pBdr, ctx);
  const direct = withoutParaRaw(readParaRaw(ppr), ['ind', 'suppressAutoHyphens', ...(attrs.snapToGrid === false ? ['snapToGrid'] : []),
    ...(group?.first && !group.lines && !paraBorderAttr(fc(pBdr, 'top')) ? [] : ['pBdr/between'])]);
  const above = ctx.styles.paragraphRaw(named ?? styleId);
  if (named) return withoutUsualParaRaw(direct, above);
  const base = ctx.styles.base.paragraphRaw(ctx.styles.base.defaultParagraphStyle());
  const styles = paraRawBeyond(withoutParaRaw(above, ['ind', ...(attrs.snapToGrid === false ? ['snapToGrid'] : [])]), base);
  // A pattern counts with the field it lies on, which a list item leaves in its style.
  return withoutUsualParaRaw(paraRawPayload(mergeParaRaw(styles, direct), attrs), base);
}

// The file's own style of a heading level (the block's where it is one), null where it has none.
function levelStyleOf(ctx: Ctx, styleId: string | null, level: number | null): string | null {
  const name = `Heading ${level}`;
  if (level == null || (styleId && ctx.styleNames.get(styleId) === name)) return level == null ? null : styleId;
  return [...ctx.styleNames].find(([id, shown]) => shown === name && ctx.styles.definesParagraphStyle(id))?.[0] ?? null;
}

// The style a block without its style's name renders by: its heading level's, else the default.
const unnamedStyleOf = (ctx: Ctx, styleId: string | null, level: number | null): string | null =>
  levelStyleOf(ctx, styleId, level) ?? ctx.styles.base.defaultParagraphStyle();

// What a run that names none of them is: said outright by a heading under another style than
// its level's, whose look would show otherwise.
const TEXT_OFFS: RunProps = { color: AUTO_COLOR, underline: false, strike: false, caps: false, textOutline: false, textShadow: false, textGlow: false };

// The indents, colored field and rule lines a block without its style's name (a cell's, a
// zone's, a box's) takes from its style or the table's: what the default style (or its
// heading level's), which it renders by, does not give it and its own w:pPr does not state.
function unnamedStyleAttrs(ppr: Element | null, ctx: Ctx, styleId: string | null, level: number | null, own: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!styleId) return out;
  const base = ctx.styles.base;
  const defId = unnamedStyleOf(ctx, styleId, level);
  const style: Record<string, unknown> = stylePara(ctx, styleId);
  const def: Record<string, unknown> = stylePara({ ...ctx, styles: base }, defId);
  const ind = fc(ppr, 'ind'), pBdr = fc(ppr, 'pBdr');
  const says = (...names: string[]) => !!ind && names.some((n) => ind.hasAttributeNS(W, n));
  const take = (key: string, stated: boolean) => {
    const none = key.startsWith('indent') ? 0 : key.startsWith('border') ? 'none' : null;
    const value = style[key] ?? (def[key] != null ? none : null);
    if (!stated && value != null && value !== (def[key] ?? (none === 0 ? 0 : null))) out[key] = value;
  };
  take('indent', says('left', 'start', 'leftChars', 'startChars', 'hangingChars'));
  take('indentFirst', says('hanging', 'firstLine', 'hangingChars', 'firstLineChars'));
  take('backgroundColor', !!fc(ppr, 'shd') || style.backgroundColor === 'transparent');
  for (const [side, attr] of PARA_BORDER_SIDES) take(attr, !!fc(pBdr, side) || (style[attr] === 'none' && (def[attr] ?? 'none') === 'none'));
  if (PARA_BORDER_SIDES.some(([, attr]) => out[attr] && out[attr] !== 'none')) for (const key of ['borderPadding', 'borderJoin']) take(key, own[key] != null);
  return out;
}

function tableKeepsNext(rows: Node[]): boolean {
  const flat = (b: Node): Node[] => (b.type === 'paragraph' || b.type === 'heading' ? [b]
    : b.type === 'table' ? [] : (b.content ?? []).flatMap(flat));
  const blocks = rows.flatMap((r) => r.content ?? []).flatMap((c) => c.content ?? []).flatMap(flat);
  return blocks.length > 0 && blocks.every((b) => b.attrs?.keepNext === true || (b.type === 'heading' && b.attrs?.keepNext !== false));
}

// w:contextualSpacing drops a paragraph's own spacing towards a neighbour of the same
// style — Word's List Paragraph carries it, which is why list points sit line-tight. The
// suppressed side becomes an explicit 0, which settleListSpacing turns into the live setting
// in a list. True where the rule is on.
function applyContextualSpacing(el: Element, ppr: Element | null, ctx: Ctx, styleId: string | null, attrs: Record<string, unknown>, kind: BlockKind): boolean {
  const direct = fc(ppr, 'contextualSpacing');
  const styled = ctx.styles.paragraphContextualSpacing(styleId);
  const on = direct ? onOff(direct) : styled;
  const sameStyle = (sib: Element | null) =>
    !!sib && sib.namespaceURI === W && sib.localName === 'p' && styleIdOf(fc(sib, 'pPr'), ctx) === styleId;
  // A body block keeps the flag where it differs from its style's, drawn by paragraphStyle.ts
  // between body siblings; beside a list item (no style name there) the side resolves to 0.
  if (kind === 'body') {
    if (direct && onOff(direct) !== styled) attrs.contextualSpacing = onOff(direct);
    const listed = (sib: Element | null) => sameStyle(sib) && !!paragraphNum(sib!, ctx);
    if (on && listed(el.previousElementSibling)) attrs.spaceBefore = 0;
    if (on && listed(el.nextElementSibling)) attrs.spaceAfter = 0;
    return on;
  }
  if (!on) return false;
  // A cell's paragraph states it itself where no neighbour is a list item or of another
  // style: the names are gone there, and the editor would take the two for one style.
  const plain = (sib: Element | null) => sib?.localName !== 'p' || (sameStyle(sib) && !paragraphNum(sib, ctx));
  if (kind === 'cell' && direct && plain(el.previousElementSibling) && plain(el.nextElementSibling)) { attrs.contextualSpacing = true; return true; }
  if (sameStyle(el.previousElementSibling)) attrs.spaceBefore = 0;
  if (sameStyle(el.nextElementSibling)) attrs.spaceAfter = 0;
  return true;
}

// Automatic spacing is left out above the document's first paragraph and between two
// numbered ones (LibreOffice, probed: list items sit line-tight, 14pt above the first). True
// for a numbered one, which so follows the same rule. The fixed spacing stands everywhere.
function applyAutoSpacing(el: Element, ppr: Element | null, ctx: Ctx, styleId: string | null, attrs: Record<string, unknown>): boolean {
  if (ctx.styles.fixedAuto) return false;
  const sp = fc(ppr, 'spacing'), own: ParaSpacing = sp ? readSpacing(sp) : {}, style = ctx.styles.paragraphSpacing(styleId);
  const before = own.beforeAuto ?? style.beforeAuto, after = own.afterAuto ?? style.afterAuto;
  if (!before && !after) return false;
  if (before && el.parentElement?.localName === 'body' && !el.previousElementSibling) attrs.spaceBefore = 0;
  const numbered = (p: Element | null) => !!p && p.namespaceURI === W && p.localName === 'p' && (paragraphNum(p, ctx)?.numId ?? 0) !== 0;
  if (!numbered(el)) return false;
  if (before && numbered(el.previousElementSibling)) attrs.spaceBefore = 0;
  if (after && numbered(el.nextElementSibling)) attrs.spaceAfter = 0;
  return true;
}

// Runs and fields without their own `key` render the block's; give them the style's `value`,
// a font with its links to the theme out of `raw`.
function keepRunDefault(content: Node[], key: 'fontSize' | 'fontFamily' | 'fontFamilyAsian', value: string, raw?: RunProps['wordRaw']): void {
  for (const n of content) {
    if (key === 'fontFamilyAsian' && !ASIAN_SCRIPT_RE.test(n.text ?? '')) continue; // western text shows none of it
    if (FONTLESS_INLINE.has(n.type) || styleSets(n, key)) continue;
    const ts = (n.marks ??= []).find((m) => m.type === 'textStyle');
    if (ts?.attrs?.[key] != null) continue;
    const linked = raw && withThemeFonts(ts?.attrs?.docxRunRaw as RunProps['wordRaw'], raw);
    const attrs = { ...ts?.attrs, [key]: value, ...(linked ? { docxRunRaw: linked } : {}) };
    if (ts) ts.attrs = attrs;
    else n.marks.push({ type: 'textStyle', attrs });
  }
}

// The paragraph mark's own hidden flag (w:pPr/w:rPr/w:vanish, incl. its rStyle); a
// w:specVanish hides it too. The paragraph style's is the style's (hiddenText.ts).
function paragraphMarkHidden(ppr: Element | null, ctx: Ctx): boolean | undefined {
  const rPr = fc(ppr, 'rPr');
  if (!rPr) return undefined;
  if (fc(rPr, 'specVanish')) return true;
  const rStyle = fc(rPr, 'rStyle');
  return mergeRunProps(ctx.styles.styleOwn(rStyle ? wVal(rStyle) : null), parseRunProps(rPr, ctx.styles.colorOf)).hidden;
}

// A recorded paragraph mark (w:pPr/w:rPr/w:ins|del, a move's two ends w:moveFrom|moveTo).
function paragraphMarkRevisions(ppr: Element | null, ctx: Ctx) {
  return revMarkIn(fc(ppr, 'rPr'), [['ins', 'insertion'], ['moveTo', 'insertion'], ['del', 'deletion'], ['moveFrom', 'deletion']], ctx.moveNames);
}

// A move's name sits on the range around its w:moveFrom or w:moveTo, which is what pairs the
// two. A paragraph's own mark stands before the range the paragraph opens; ours, and a
// moved table's rows, are a w:ins or w:del under the id of the move's text.
function moveNames(root: Element): Map<Element, string> {
  const out = new Map<Element, string>(), open = new Map<string, string>(), byId = new Map<string, string>();
  let waiting: Element[] = [];
  if (!root.getElementsByTagNameNS(W, 'moveFromRangeStart').length) return out;
  for (const el of Array.from(root.getElementsByTagNameNS(W, '*'))) {
    const id = el.getAttributeNS(W, 'id') ?? '';
    if (el.localName === 'moveFromRangeStart' || el.localName === 'moveToRangeStart') {
      const name = el.getAttributeNS(W, 'name') ?? '';
      open.set(id, name);
      for (const mark of waiting) if (el.parentElement?.contains(mark)) out.set(mark, name);
      waiting = [];
    } else if (el.localName === 'moveFromRangeEnd' || el.localName === 'moveToRangeEnd') open.delete(id);
    else if (el.localName === 'moveFrom' || el.localName === 'moveTo') {
      if (open.size) {
        out.set(el, [...open.values()].pop()!);
        byId.set(id, out.get(el)!);
      } else waiting.push(el);
    }
  }
  for (const name of ['ins', 'del']) {
    for (const el of Array.from(root.getElementsByTagNameNS(W, name))) {
      const move = byId.get(el.getAttributeNS(W, 'id') ?? '');
      if (move && (el.parentElement?.localName === 'rPr' || el.parentElement?.localName === 'trPr')) out.set(el, move);
    }
  }
  return out;
}

// The revisions a property element holds, as `revMark`: a paragraph mark's, a row's, a cell's.
function revMarkIn(pr: Element | null, names: string[][], moves?: Map<Element, string>, ns = W): RevMark | undefined {
  const out: RevMark = {};
  for (const [name, kind] of names) {
    const el = pr && fcAll(pr, name, ns)[0], moveId = el && moves?.get(el);
    if (el) out[kind as keyof RevMark] = { id: el.getAttributeNS(W, 'id') ?? '', author: el.getAttributeNS(W, 'author') ?? '', date: docxTime(el), ...(moveId ? { moveId } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

// The paragraph mark's resolved font size (w:pPr/w:rPr, incl. its rStyle), as a CSS
// pt string, or null when it matches what the block renders at anyway (suppressed
// like run sizes, against the same yardstick).
// The size every text run and field of a block shares: null where each keeps the one it was
// measured against (`runDefaults`), undefined where there is no text or they differ.
function uniformRunSize(content: Node[]): string | null | undefined {
  const sizes = new Set(content.filter((n) => setsStrut(n) && content.some((t) => t.type === 'text'))
    .map((n) => (n.marks?.find((m) => m.type === 'textStyle')?.attrs?.fontSize as string | undefined) ?? null));
  return sizes.size === 1 ? [...sizes][0] : undefined;
}

const halfPointsOf = (rPr: Element | null, ctx: Ctx, baseRun: RunProps): number | undefined => {
  const rStyle = fc(rPr, 'rStyle');
  return mergeRunProps(mergeRunProps(baseRun, ctx.styles.styleOwn(rStyle ? wVal(rStyle) : null)), parseRunProps(rPr, ctx.styles.colorOf)).sizeHalfPt;
};

// Whether the runs of a block's in-line drawings all have its mark's size.
const objectsAgree = (el: Element, ppr: Element | null, ctx: Ctx, baseRun: RunProps): boolean => {
  const mark = halfPointsOf(fc(ppr, 'rPr'), ctx, baseRun);
  const runs = Array.from(el.getElementsByTagNameNS(W, 'r')).filter((r) => r.closest('p') === el && r.querySelector('drawing, pict, object') && !r.querySelector('anchor'));
  return runs.length > 0 && runs.every((r) => halfPointsOf(fc(r, 'rPr'), ctx, baseRun) === mark);
};

function paragraphMarkFontSize(ppr: Element | null, ctx: Ctx, baseRun: RunProps, defaultPt: number): string | null {
  const halfPt = halfPointsOf(fc(ppr, 'rPr'), ctx, baseRun);
  if (halfPt == null) return null;
  const sizePt = halfPt / 2;
  return Math.abs(sizePt - defaultPt) > 0.05 ? `${Math.round(sizePt * 10) / 10}pt` : null;
}

// The paragraph mark's own run formatting (w:pPr/w:rPr) as a run would carry it, a recorded
// format change (w:rPrChange) too; its insertion, deletion and hidden flag are the block's.
function paragraphMarkRun(ppr: Element | null, ctx: Ctx, baseRun: RunProps, defaults: BlockDefaults): Mark[] {
  const rPr = fc(ppr, 'rPr');
  if (!rPr) return [];
  const own = rPr.cloneNode(true) as Element;
  for (const c of Array.from(own.children)) {
    if (c.namespaceURI === W && /^(?:ins|del|moveFrom|moveTo|vanish|specVanish)$/.test(c.localName)) c.remove();
  }
  const r = rPr.ownerDocument.createElementNS(W, 'w:r');
  r.appendChild(own);
  return runMarksOf(r, ctx, baseRun, defaults);
}

// The paragraph mark's resolved languages (w:pPr/w:rPr/w:lang, incl. its rStyle). Word
// writes the paragraph's language there as well as onto every run.
function paragraphMarkLanguage(ppr: Element | null, ctx: Ctx, baseRun: RunProps): { lang?: string; langEastAsia?: string } {
  const rPr = fc(ppr, 'rPr');
  const rStyle = fc(rPr, 'rStyle');
  const props = mergeRunProps(mergeRunProps(baseRun, ctx.styles.styleOwn(rStyle ? wVal(rStyle) : null)), parseRunProps(rPr, ctx.styles.colorOf));
  return { lang: props.lang, langEastAsia: props.langEastAsia };
}

// The paragraph mark's resolved font pair (w:pPr/w:rPr/w:rFonts, incl. its rStyle), each
// null when it is what the block renders at anyway.
function paragraphMarkFont(ppr: Element | null, ctx: Ctx, baseRun: RunProps, defaults: BlockDefaults): { west: string | null; asian: string | null } {
  const rPr = fc(ppr, 'rPr');
  const rStyle = fc(rPr, 'rStyle');
  const props = mergeRunProps(mergeRunProps(baseRun, ctx.styles.styleOwn(rStyle ? wVal(rStyle) : null)), parseRunProps(rPr, ctx.styles.colorOf));
  const font = props.font ?? ctx.styles.themeFont(props.fontTheme ?? 'minor');
  const asian = props.fontEastAsia;
  return {
    west: !font || defaults.fonts.has(font.toLowerCase()) ? null : font,
    asian: !asian || defaults.asianFonts.has(asian.toLowerCase()) ? null : asian,
  };
}

// Heading + clamped level. Detect via a direct paragraph outline level, then the
// paragraph style id (fast path for our own files / English Word), then the style's
// resolved outline level (locale-independent, catches LibreOffice/localized heading styles).
function headingLevelOf(ppr: Element | null, ctx: Ctx): number | null {
  const clamp = (n: number) => Math.min(MAX_HEADING_LEVEL, Math.max(1, n));
  if (!ppr) return null;
  // A direct level beats the style's: 9 is body text, a heading style's paragraph taken
  // out of the outline (LibreOffice writes it for a `text:p` in a heading style).
  const olEl = fc(ppr, 'outlineLvl');
  const n = olEl ? parseInt(wVal(olEl) ?? '', 10) : NaN;
  if (Number.isFinite(n) && n >= 0 && n <= 8) return clamp(n + 1);
  const ps = fc(ppr, 'pStyle');
  // Earlier exports wrote level 10's heading with a 9 beside its Heading10 style.
  if (n === 9 && ctx.styles.headingStyleLevel(ps && wVal(ps)) !== 10) return null;
  const id = ps ? wVal(ps) : null;
  if (id) {
    const own = ctx.styles.headingStyleLevel(id);
    if (own) return own;
    const ol = ctx.styles.styleOutlineLvl(id);
    if (ol != null && ol >= 0 && ol <= 8) return clamp(ol + 1);
  }
  return null;
}

// The caller resolved the edge. The direction's own edge stays unset unless it overrides a
// style that aligns otherwise.
function textAlignOf(jcVal: string | null, rtl: boolean, styleJc: string | null): string | null {
  if (jcVal === 'center') return 'center';
  if (jcVal === 'both' || jcVal === 'distribute') return 'justify';
  const align = jcVal === 'right' || jcVal === 'left' ? jcVal : null;
  return align && (align !== (rtl ? 'right' : 'left') || (styleJc != null && styleJc !== align)) ? align : null;
}

// Spacing = the style chain's w:spacing (styleSpacing, resolved by the caller) overridden
// per-attribute by DIRECT w:pPr; indent comes from direct w:pPr only. jcVal is resolved
// through the chain by the caller.
function blockAttrs(ppr: Element | null, kind: BlockKind, headingLevel: number | null, jcVal: string | null, styleSpacing: ParaSpacing, rtl = false, styleJc: string | null = null): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};

  const align = textAlignOf(jcVal, rtl, styleJc);
  if (align) attrs.textAlign = align;

  const sp = ppr ? fc(ppr, 'spacing') : null;
  const own: ParaSpacing = sp ? readSpacing(sp) : {};
  const before = own.before ?? styleSpacing.before ?? null;
  const after = own.after ?? styleSpacing.after ?? null;
  const line = (sp ? intAttr(sp, W, 'line') : null) ?? styleSpacing.line ?? null;
  const rule = (sp && sp.getAttributeNS(W, 'lineRule')) || styleSpacing.lineRule || null;
  // An attribute no layer sets is Word's implied 0, which is also the editor's paragraph
  // default (editor.css) — so it stays unset rather than accreting an explicit 0.
  if (before != null) attrs.spaceBefore = snapPt(twipToPt(before));
  if (after != null) attrs.spaceAfter = snapPt(twipToPt(after));
  // Single spacing is written out too: the block's own style may set another one, and
  // then an unset attr is not the same thing.
  const spacing = lineSpacing(line, rule);
  if (spacing) attrs.lineHeight = spacing;

  if (!ppr) return attrs;

  const snap = fc(ppr, 'snapToGrid');
  if (snap && !onOff(snap)) attrs.snapToGrid = false;

  // A paragraph frame (w:framePr) is kept as its attributes; the export writes it back.
  const frame = fc(ppr, 'framePr');
  const framePr = frame && normalizeFramePr(Object.fromEntries(FRAME_PR_KEYS.map((k) => [k, frame.getAttributeNS(W, k)])));
  if (framePr) attrs.framePr = framePr;

  const ind = fc(ppr, 'ind');
  const right = ind ? intAttr(ind, W, 'right') ?? intAttr(ind, W, 'end') : null;
  const rightChars = ind ? intAttr(ind, W, 'rightChars') ?? intAttr(ind, W, 'endChars') : null;
  if (rightChars) attrs.indentRightChars = rightChars / 100;
  else if (right != null) { const cm = round2(twipToCm(right)); if (cm > LIST_INDENT_EPS_CM || cm < -LIST_INDENT_EPS_CM) attrs.indentRight = cm; }
  if (kind !== 'list') {
    // The *Chars attributes (hundredths of a character) win over the twips when nonzero.
    // A hanging count adds to the left one, where LibreOffice puts the text (probed).
    const hangingChars = ind ? intAttr(ind, W, 'hangingChars') : null;
    const leftChars = ind ? intAttr(ind, W, 'leftChars') ?? intAttr(ind, W, 'startChars') : null;
    const left = ind ? intAttr(ind, W, 'left') ?? intAttr(ind, W, 'start') : null;
    // Out into the margin, as a page-wide picture's paragraph is set, or past a cell's
    // edge, where LibreOffice widens the line by it too (probed).
    if (leftChars || hangingChars) attrs.indentChars = ((leftChars ?? 0) + (hangingChars ?? 0)) / 100;
    else if (left != null) { const cm = round2(twipToCm(left)); if (cm > LIST_INDENT_EPS_CM || cm < -LIST_INDENT_EPS_CM) attrs.indent = cm; }
    // w:hanging outdents the first line, w:firstLine indents it; they are exclusive.
    const hanging = ind ? intAttr(ind, W, 'hanging') : null;
    const firstLine = ind ? intAttr(ind, W, 'firstLine') : null;
    const first = hanging != null ? -twipToCm(hanging) : firstLine != null ? twipToCm(firstLine) : null;
    const firstChars = hangingChars ? -hangingChars : ind ? intAttr(ind, W, 'firstLineChars') : null;
    if (firstChars) attrs.indentFirstChars = firstChars / 100;
    else if (first != null && Math.abs(first) > LIST_INDENT_EPS_CM) attrs.indentFirst = round2(first);
  }

  if (kind !== 'cell') {
    const pb = fc(ppr, 'pageBreakBefore');
    if (pb && onOff(pb)) attrs.breakBefore = 'page';
  }

  return attrs;
}

// A w:shd's fill colour; none for "auto", which also takes an inherited fill away.

// Paragraph background + per-side border attrs (paragraphBox.ts) from direct w:pPr.
// Shading: w:shd/@w:fill; borders: w:pBdr/w:{top,right,bottom,left} (w:sz in eighths of a
// point). Sides with w:val none/nil are skipped. Matches the ODF paraBoxAttrs shape.
function readParaBox(ppr: Element | null, ctx: Ctx): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!ppr) return out;
  const fill = shadingFill(fc(ppr, 'shd'));
  if (fill) out.backgroundColor = fill;

  const pBdr = fc(ppr, 'pBdr');
  if (pBdr) {
    const pads: Partial<Record<RuleSide, number>> = {};
    const group = betweenGroup(pBdr, ctx);
    for (const [wSide, attr] of PARA_BORDER_SIDES) {
      const side = group && !group.lines && wSide === 'top' && !group.first ? fc(pBdr, 'between')
        : group && !group.lines && wSide === 'bottom' && !group.last ? null : fc(pBdr, wSide);
      const v = paraBorderAttr(side);
      if (v) {
        out[attr] = v;
        pads[attr] = intAttr(side!, W, 'space') ?? 0;
      }
    }
    const pad = packPads(pads);
    if (pad) out.borderPadding = pad;
    if (group) out.borderJoin = false;
    // No between line where the style draws one: the like neighbours are one box again.
    else if (fc(pBdr, 'between')) {
      const levels = ctx.styles.paragraphBorders(fc(ppr, 'pStyle')?.getAttributeNS(W, 'val') ?? ctx.styles.defaultParagraphStyle());
      const near = (side: string) => paraBorderAttr([pBdr, ...levels].map((b) => fc(b, side)).find(Boolean) ?? null);
      if (paraBorderAttr(levels.map((b) => fc(b, 'between')).find(Boolean) ?? null) && PARA_BORDER_SIDES.some(([side]) => near(side))) out.borderJoin = true;
    }
  }
  return out;
}

// Paragraphs in a row whose w:pBdr is the same and draws w:between are one bordered group:
// LibreOffice gives every paragraph after the first the between line as its top, only the
// last the bottom line, and merges none of them (probed); the import does the same.
// `lines`: no top rule and a between line like the bottom one, a line under every paragraph.
function betweenGroup(pBdr: Element, ctx: Ctx): { first: boolean; last: boolean; lines: boolean } | null {
  const between = paraBorderAttr(fc(pBdr, 'between'));
  if (!between) return null;
  const styleId = fc(pBdr.parentElement, 'pStyle')?.getAttributeNS(W, 'val') ?? ctx.styles.defaultParagraphStyle();
  const top = fc(pBdr, 'top') ?? ctx.styles.paragraphBorders(styleId).map((b) => fc(b, 'top')).find(Boolean) ?? null;
  const flat = (el: Element) => el.outerHTML.replace(/\s+/g, '');
  const like = (p: Element | null) => {
    const other = p?.localName === 'p' ? fc(fc(p, 'pPr'), 'pBdr') : null;
    return !!other && flat(other) === flat(pBdr);
  };
  // Range marks between two paragraphs do not part them.
  const step = (el: Element | null, dir: 'previousElementSibling' | 'nextElementSibling') => {
    let n = el?.[dir] ?? null;
    while (n && /^(bookmark|commentRange|perm|move(From|To)Range)(Start|End)$|^proofErr$/.test(n.localName)) n = n[dir];
    return n;
  };
  const p = pBdr.parentElement?.parentElement ?? null;
  return { first: !like(step(p, 'previousElementSibling')), last: !like(step(p, 'nextElementSibling')),
    lines: !paraBorderAttr(top) && between === paraBorderAttr(fc(pBdr, 'bottom')) };
}

const PARA_BORDER_SIDES = [
  ['top', 'borderTop'], ['right', 'borderRight'], ['bottom', 'borderBottom'], ['left', 'borderLeft'],
] as const;

// One w:pBdr side → the canonical '<W>pt <line> #RRGGBB'. null when it draws nothing:
// unlike a table cell, a paragraph has no 0.5pt-black default to collapse against.
function paraBorderAttr(b: Element | null): string | null {
  if (!b) return null;
  const val = b.getAttributeNS(W, 'val');
  if (!val || val === 'none' || val === 'nil') return null;
  const { line, widthPt } = docxBorderLine(b);
  return borderValue(widthPt, hexColor(b.getAttributeNS(W, 'color')) ?? '#000000', line);
}

// Word's horizontal line (Insert ▸ Horizontal Line, or the `---` autoformat) is a VML
// rect flagged o:hr, alone in its paragraph — height and fill are the line it draws.
// Its own width and alignment are dropped: a paragraph rule spans the text width.
function hrBorderAttr(p: Element): string | null {
  const rect = Array.from(p.getElementsByTagNameNS(VML, 'rect')).find(isHrRect);
  if (!rect) return null;
  const h = /height:\s*([\d.]+\s*[a-z]*)/.exec(rect.getAttribute('style') ?? '')?.[1];
  const pt = lengthToPt(h?.replace(/\s+/g, '')) ?? 1.5;
  // Word's own default for a line with no fill colour.
  const color = vmlColor(rect.getAttribute('fillcolor')) ?? '#A0A0A0';
  return `${Math.round(pt * 100) / 100}pt solid ${color}`;
}

const isHrRect = (el: Element): boolean => (el.getAttributeNS(O, 'hr') ?? 'f') !== 'f';

function snapPt(v: number): number {
  const r = Math.round(v * 100) / 100;
  const i = Math.round(r);
  return Math.abs(r - i) <= 0.03 ? i : r;
}

// ---- inline conversion (runs, marks, fields, images) -----------------------

// Word wraps a citation or any content control in a w:sdt holding ordinary inline
// content — walk through the wrapper, or those runs never reach the paragraph. Our
// own placeholder control is the exception: it survives whole and becomes a field.
function inlineChildren(el: Element): Element[] {
  return Array.from(el.children).flatMap((c) => {
    if (c.namespaceURI !== W || c.localName !== 'sdt') return [c];
    if (sdtIsPlaceholder(c) || sdtControl(c)) return [c];
    const content = fc(c, 'sdtContent');
    return content ? inlineChildren(content) : [];
  });
}

// A form control's attrs from its w:sdt: a checkbox, drop-down, combo box, date or plain
// text control whose content is plain runs. Any other kind (rich text, picture, a
// repeating section, a gallery) is null and read through as ordinary content.
const SDT_NOT_PLAIN = new Set(['drawing', 'pict', 'object', 'fldChar', 'fldSimple', 'footnoteReference', 'endnoteReference', 'p']);
// Characters a control's one text cannot hold; a box shows its own in place of them.
const SDT_NOT_LINE = new Set(['br', 'cr', 'tab', 'sym', 'noBreakHyphen', 'softHyphen']);
function sdtControl(sdt: Element): Record<string, unknown> | null {
  const pr = fc(sdt, 'sdtPr');
  if (!pr || sdtIsPlaceholder(sdt)) return null;
  const box = fcAll(pr, 'checkbox', W14)[0];
  const list = fc(pr, 'dropDownList') ?? fc(pr, 'comboBox');
  const date = fc(pr, 'date');
  const kind = box ? 'checkbox' : list ? (list.localName === 'comboBox' ? 'combobox' : 'dropdown')
    : date ? 'date' : fc(pr, 'text') ? 'text' : null;
  if (!kind) return null;
  const content = fc(sdt, 'sdtContent');
  if (content && Array.from(content.getElementsByTagName('*')).some((e) => SDT_NOT_PLAIN.has(e.localName) || (kind !== 'checkbox' && SDT_NOT_LINE.has(e.localName)))) return null;
  // A control recorded as deleted holds its text as w:delText.
  const shown = content ? Array.from(content.getElementsByTagNameNS(W, '*')).filter((t) => t.localName === 't' || t.localName === 'delText')
    .map((t) => t.textContent ?? '').join('') : '';
  const wv = (el: Element | null | undefined, name = 'val') => el?.getAttributeNS(W, name) ?? '';
  const placeholder = !!fc(pr, 'showingPlcHdr');
  const attrs: Record<string, unknown> = { kind, alias: wv(fc(pr, 'alias')), tag: wv(fc(pr, 'tag')) };
  if (kind === 'checkbox') {
    const w14 = (name: string) => fcAll(box!, name, W14)[0]?.getAttributeNS(W14, 'val') ?? '';
    // Only what XML can hold: a control character or half a pair would spoil the saved file.
    const sym = (hex: string) => {
      const code = /^[0-9a-f]{1,6}$/i.test(hex) ? parseInt(hex, 16) : 0;
      return code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) && code !== 0xfffe && code !== 0xffff ? String.fromCodePoint(code) : '';
    };
    attrs.checked = ['1', 'true', 'on'].includes(w14('checked'));
    attrs.checkedChar = sym(w14('checkedState')) || '☒';
    attrs.uncheckedChar = sym(w14('uncheckedState')) || '☐';
    return attrs;
  }
  const hint = wv(fc(fc(pr, 'placeholder'), 'docPart'));
  Object.assign(attrs, placeholder ? { placeholder: shown } : { text: shown, placeholder: hint ? hintNamed(hint) : '' });
  if (list) {
    attrs.items = fcAll(list, 'listItem').map((i) => ({ display: wv(i, 'displayText') || wv(i, 'value'), value: wv(i, 'value') || wv(i, 'displayText') }));
  }
  if (date) {
    attrs.date = /^\d{4}-\d{2}-\d{2}/.exec(wv(date, 'fullDate'))?.[0] ?? '';
    attrs.dateFormat = wv(fc(date, 'dateFormat'));
    attrs.dateLang = wv(fc(date, 'lid'));
  }
  return attrs;
}

// A legacy form field (FORMCHECKBOX, FORMDROPDOWN, FORMTEXT with its w:ffData) as a form
// control's attrs: its name is the tag, its status-bar text the title; `shown` is the
// cached result, a text field's default its placeholder.
function legacyControl(instr: string, ff: Element | null, shown: string): Record<string, unknown> | null {
  const kind = /^\s*FORM(CHECKBOX|DROPDOWN|TEXT)\b/i.exec(instr)?.[1].toUpperCase();
  if (!kind || !ff) return null;
  const wv = (el: Element | null | undefined, name = 'val') => el?.getAttributeNS(W, name) ?? '';
  const on = (el: Element | null | undefined) => !!el && !['0', 'false', 'off'].includes(wv(el));
  const props: Record<string, string> = {};
  const keep = (key: string, v: string) => { if (v) props[key] = v; };
  keep('help', wv(fc(ff, 'helpText')));
  const attrs: Record<string, unknown> = { legacy: true, tag: wv(fc(ff, 'name')), alias: wv(fc(ff, 'statusText')) };
  if (kind === 'CHECKBOX') {
    const box = fc(ff, 'checkBox');
    const def = on(fc(box, 'default'));
    const checked = fc(box, 'checked');
    Object.assign(attrs, { kind: 'checkbox', checked: checked ? on(checked) : def });
    if (def) props.default = '1';
    keep('size', wv(fc(box, 'size')));
  } else if (kind === 'DROPDOWN') {
    const list = fc(ff, 'ddList');
    const entries = (list ? fcAll(list, 'listEntry') : []).map((e) => wv(e));
    const at = Number(wv(fc(list, 'result')) || wv(fc(list, 'default')) || 0);
    Object.assign(attrs, { kind: 'dropdown', items: entries.map((e) => ({ display: e, value: e })), text: entries[at] ?? entries[0] ?? '' });
    keep('default', wv(fc(list, 'default')));
  } else {
    const input = fc(ff, 'textInput');
    Object.assign(attrs, { kind: 'text', placeholder: wv(fc(input, 'default')), text: /^[\s\u2002]*$/.test(shown) ? '' : shown });
    keep('type', wv(fc(input, 'type')));
    keep('maxLength', wv(fc(input, 'maxLength')));
    keep('format', wv(fc(input, 'format')));
  }
  if (Object.keys(props).length) attrs.legacyProps = props;
  return attrs;
}

function legacyControlNode(instr: string, ff: Element | null, shown: string, marks: Mark[]): Node | null {
  const attrs = legacyControl(instr, ff, shown);
  if (!attrs) return null;
  const node: Node = { type: 'contentControl', attrs: { kind: attrs.kind, ...ownControlAttrs(attrs) } };
  if (marks.length) node.marks = marks;
  return node;
}

function sdtIsPlaceholder(sdt: Element): boolean {
  const pr = fc(sdt, 'sdtPr');
  return !!pr && fc(pr, 'tag')?.getAttributeNS(W, 'val') === PLACEHOLDER_SDT_TAG;
}

// The export paints the control's run gray; that gray is presentation, not the
// author's formatting, so it must not come back as a color mark.
function stripPlaceholderGray(marks: Mark[]): Mark[] {
  return marks.flatMap((m) => {
    if (m.type !== 'textStyle' || String(m.attrs?.color ?? '').toLowerCase() !== '#808080') return [m];
    const { color: _color, ...rest } = m.attrs ?? {};
    return Object.keys(rest).length ? [{ type: m.type, attrs: rest }] : [];
  });
}

// A w:footnoteReference → the anchor node, with the note's own paragraphs collected
// into ctx for the section the document end gets. Word's numbering is implicit, so the
// citation is counted here.
function noteRefNode(...args: Parameters<typeof readNoteRef>): Node | null {
  return acrossPage(args[2], () => readNoteRef(...args));
}
function readNoteRef(wid: string | null, kind: NoteKind, ctx: Ctx, label: string | null = null): Node | null {
  const note = wid == null ? null : ctx.noteParts[kind].get(wid);
  if (!note) return null;
  // A picture or a link in a note is related from the note's own part, not the document's.
  const noteRels = ctx.files[`word/_rels/${kind}s.xml.rels`];
  const noteCtx: Ctx = noteRels ? { ...ctx, rels: parseRels(noteRels) } : ctx;
  // The note renders at the file's own size and indent: each paragraph names its style
  // (Word's FootnoteText), and collectStyleSheet only keeps a style in use. A style that
  // only re-states the stock look equals a styleName-less note and is suppressed like
  // any default-equal value.
  const styleOf = (para: Element): string | null => {
    // A note paragraph naming no style is in the default one, as anywhere else (probed).
    const styleId = styleIdOf(fc(para, 'pPr'), ctx);
    const styleName = styleId && !isStockNoteStyle(ctx, styleId) ? ctx.styleNames.get(styleId) ?? null : null;
    if (styleId && styleName) ctx.usedStyles.add(styleId);
    return styleName;
  };
  // Its runs are measured against its own style, not the paragraph the anchor stands in.
  const ownRun = (para: Element): [RunProps, BlockDefaults] => {
    const run = ctx.styles.paragraphRun(styleIdOf(fc(para, 'pPr'), ctx));
    return [run, blockDefaults(themed(run, ctx), null, false)];
  };
  // A note is paragraphs only: a table's in it stand one after another.
  const flat = (el: Element): Element[] => Array.from(el.children).flatMap((c) =>
    (c.namespaceURI !== W ? [] : c.localName === 'p' ? [c] : ['tbl', 'tr', 'tc'].includes(c.localName) ? flat(c) : []));
  const paras = flat(note);
  if (paras.some((para) => para.parentElement !== note)) ctx.warnings.add(WARN.structureRepaired);
  const paragraphs = paras
    .map((para) => ({ content: convertInline(para, noteCtx, ...ownRun(para)), styleName: styleOf(para), attrs: { ...noteParagraphAttrs(para, noteCtx), ...(sdtRef(para) ? { docxSdt: sdtRef(para) } : {}) } as Record<string, unknown> }));
  if (!paragraphs.length) paragraphs.push({ content: [], styleName: null, attrs: {} });
  const content = paragraphs[0].content;
  const lists = paras.some((para) => paragraphNum(para, noteCtx)) ? noteLists(note, flat, noteCtx, kind) : null;
  if (lists) ctx.warnings.add(WARN.structureRepaired);
  lists?.forEach(({ indent }, i) => Object.assign(paragraphs[i].attrs, indent));
  // Word opens the note with its own marker run and a tab; the editor draws both from
  // the note's own indent, so the leading tab would be a second one. Exactly one — both
  // products write one, and a second is the note's own text.
  // A mark that does not hang leaves the tab to the text, where it jumps as anywhere else.
  const { attrs } = paragraphs[0];
  const hangs = noteMarkHangs(attrs);
  let tabbed = false;
  const stripMarkerTab = () => {
    if (!hangs) return;
    const first = content[0];
    if (first?.type === 'text' && typeof first.text === 'string' && first.text.startsWith('\t')) {
      tabbed = true;
      first.text = first.text.slice(1);
      if (!first.text) content.shift();
    }
  };
  stripMarkerTab();
  const seen = ctx.notes.filter((n) => n.kind === kind).length;
  const text = label ?? formatOrdinal(seen + 1, kind === 'endnote' ? 'i' : '1');
  // A custom-marked note repeats the literal character where <w:footnoteRef/> would
  // sit; the editor draws the mark itself, so strip it off the body — and the tab
  // again, which may ride a run of its own behind the mark.
  const bodyFirst = content[0];
  if (label && bodyFirst?.type === 'text' && typeof bodyFirst.text === 'string' && bodyFirst.text.startsWith(label)) {
    bodyFirst.text = bodyFirst.text.slice(label.length);
    if (!bodyFirst.text) content.shift();
    stripMarkerTab();
  }
  // Without a style or an indent of its own the note takes the stock hang, which needs the tab.
  if (hangs && !tabbed && (paragraphs[0].styleName || ownNoteIndent(attrs))) attrs.markerTab = false;
  lists?.forEach(({ label }, i) => { paragraphs[i].content = labelled(label, paragraphs[i].content)!; });
  const id = `${kind}${wid}`;
  ctx.notes.push({ id, kind, label, text, paragraphs });
  return { type: 'noteRef', attrs: { id, kind, text } };
}

// What the lists in a note give its paragraphs, by their place in `flat`: read off a copy
// whose paragraphs hold that place. The notes of a kind are one text its lists count through.
function noteLists(note: Element, flat: (el: Element) => Element[], ctx: Ctx, kind: NoteKind): Map<number, NotePara<Node>> {
  const copy = note.cloneNode(true) as Element;
  flat(copy).forEach((para, i) => {
    Array.from(para.children).forEach((c) => { if (c.localName !== 'pPr') c.remove(); });
    const run = para.ownerDocument.createElementNS(W, 'w:r'), text = para.ownerDocument.createElementNS(W, 'w:t');
    text.textContent = String(i);
    run.append(text);
    para.append(run);
  });
  const counts = ctx.noteCounts[kind] ??= { listCounters: new Map(), listCounted: new Map(), listKept: new Map(), listOverridden: new Set() };
  const own: Ctx = { ...ctx, ...counts, usedStyles: new Set(), usedCharStyles: new Set(), usedListStyles: new Map() };
  const blocks = convertBlocks(Array.from(copy.children), own, 'zone');
  const list = Object.fromEntries([...own.usedListStyles].map(([numId, name]) => [name, listStyleFromDocx(name, ctx, numId)]));
  return new Map(noteParagraphs(blocks, { list }).filter((p) => p.indent).map((p) => [Number(p.node.content?.[0]?.text), p]));
}

// A note paragraph's own properties, beyond its style's: a body paragraph's, read off its w:pPr.
// Its text stays out (it is converted once, for the note), its neighbours count for a border group.
function noteParagraphAttrs(para: Element, ctx: Ctx): Record<string, unknown> {
  const ppr = fc(para, 'pPr');
  const styleId = styleIdOf(ppr, ctx);
  const style = { left: twipToCm(ctx.styles.styleIndentTwip(styleId) ?? 0), first: twipToCm(ctx.styles.styleFirstLineTwip(styleId) ?? 0) };
  if (!ppr) return noteIndentPair(style, style);
  const strip = (p: Element) => {
    const own = fc(p, 'pPr');
    const out = p.cloneNode(false) as Element;
    if (own) out.appendChild(own.cloneNode(true));
    return out;
  };
  const bare = strip(para);
  const around = para.ownerDocument.createElementNS(W, 'w:footnote');
  if (para.previousElementSibling) around.appendChild(strip(para.previousElementSibling));
  around.appendChild(bare);
  if (para.nextElementSibling) around.appendChild(strip(para.nextElementSibling));
  const read = convertParagraph(bare, { ...ctx, usedStyles: new Set(), usedCharStyles: new Set() }, 'body', false).attrs ?? {};
  const { indent, indentFirst, ...attrs } = noteParaAttrs(read);
  // A note holds no hyphenation or grid switch of its own.
  const flags = [read.noHyphenation === true && 'suppressAutoHyphens:val=1', read.snapToGrid === false && 'snapToGrid:val=0'].filter(Boolean).join(';');
  if (flags) attrs.docxParaRaw = mergeParaRaw(read.docxParaRaw as string | null, flags);
  const ind = fc(ppr, 'ind');
  if (!ind) return { ...attrs, ...noteIndentPair(style, style) };
  const pt = (ctx.styles.paragraphRun(styleId).sizeHalfPt ?? 20) / 2;
  const chars = (k: string) => intAttr(ind, W, k), said = (...names: string[]) => names.some((n) => chars(n) != null);
  const own = {
    left: said('left', 'start', 'leftChars', 'startChars', 'hangingChars') ? leftCm({ ...read, indent }, pt) : style.left,
    first: said('hanging', 'firstLine', 'hangingChars', 'firstLineChars') ? firstLineCm({ ...read, indentFirst }, pt) : style.first,
  };
  if (read.indentRightChars != null) attrs.indentRight = Math.round(rightCm(read, pt) * 100) / 100;
  return { ...attrs, ...noteIndentPair(own, style) };
}

// A note style is "stock" when it resolves to 10pt over the default style with nothing
// else of its own — the look a styleName-less note already renders.
function isStockNoteStyle(ctx: Ctx, styleId: string): boolean {
  const run = ctx.styles.paragraphRun(styleId), base = ctx.styles.paragraphRun(null);
  if (run.sizeHalfPt !== 20) return false;
  const keys = ['bold', 'italic', 'underline', 'strike', 'color', 'font', 'fontTheme', 'shdFill', 'hlFill', 'caps', 'outline', 'shadow', 'relief', 'hidden', 'textOutline', 'textShadow', 'textGlow',
    'lang', 'langEastAsia', 'spacingTwip', 'scalePct', 'fontEastAsia'] as const;
  if (!keys.every((k) => (run[k] ?? null) === (base[k] ?? null))) return false;
  if (ctx.styles.paragraphAlign(styleId) !== ctx.styles.paragraphAlign(null)) return false;
  if (ctx.styles.paragraphWidowControl(styleId) !== ctx.styles.paragraphWidowControl(null) || ctx.styles.paragraphKeepLines(styleId)) return false;
  const sp = ctx.styles.paragraphSpacing(styleId);
  if (sp.before || sp.after || (sp.line ?? 240) !== 240 || (sp.lineRule ?? 'auto') !== 'auto') return false;
  // LibreOffice's stock hanging pair (0.6cm both ways, the marker tab's jump) nets to
  // zero: the editor draws that indent itself. A style without one keeps its name, so saves without.
  const ind = ctx.styles.styleIndentTwip(styleId) ?? 0;
  return ind !== 0 && ind === (ctx.styles.styleHangingTwip(styleId) ?? 0);
}

// A note is no part of the table its anchor stands in: the table style leaves its text alone.
const noteScope = (ctx: Ctx): Ctx => (ctx.styles === ctx.styles.base ? ctx : { ...ctx, styles: ctx.styles.base });

// Resolved marks for a run element (font/size/color/etc.), including a link mark.
function runMarksOf(r: Element, ctx: Ctx, baseRun: RunProps, defaults: BlockDefaults, linkHref?: string): Mark[] {
  const rPr = fc(r, 'rPr');
  const rStyle = fc(rPr, 'rStyle');
  const charId = rStyle ? wVal(rStyle) : null;
  const charName = charId ? ctx.charStyleNames.get(charId) : undefined;
  // A named character style: its formatting belongs to the style, so it joins the
  // yardstick and the run only keeps what goes beyond it. It lies over what the block is
  // measured against (`base`): a list item or a cell states its own style on its runs.
  const styleRun = ctx.styles.styleOwn(charId);
  const own = parseRunProps(rPr, ctx.styles.colorOf);
  // The block's language survives the character style's yardstick — only a style that
  // names one of its own replaces it.
  const runDefaults = charName
    ? { ...blockDefaults(themed(mergeRunProps(defaults.base, styleRun), ctx), null, defaults.boldByDefault), former: defaults.former, ...(styleRun.sizeHalfPt == null ? { fontSizePt: defaults.fontSizePt } : {}), shadeBold: defaults.shadeBold, statesLook: defaults.statesLook, ...(defaults.statesLook && !styleRun.font && !styleRun.fontTheme ? { fonts: defaults.fonts } : {}), lang: styleRun.lang ?? defaults.lang, langAsian: styleRun.langEastAsia ?? defaults.langAsian, langComplex: styleRun.langBidi ?? defaults.langComplex, eastAsian: layerEastAsian(defaults.eastAsian, styleRun), box: runBoxOf(styleRun, defaults.box) }
    : defaults;
  const props = mergeRunProps(mergeRunProps(baseRun, styleRun), own);
  // A run names its language or has its style's; the paragraph mark's, which the block
  // carries (runDefaults), says nothing about it.
  props.lang ??= runDefaults.lang ?? undefined;
  props.langEastAsia ??= runDefaults.langAsian ?? undefined;
  // No font resolved anywhere: fall back to the document's own theme (not the editor
  // default) — Word's implicit default is the minor font for body text, the major one
  // for headings.
  if (!props.font) {
    props.font = ctx.styles.themeFont(props.fontTheme ?? (runDefaults.boldByDefault ? 'major' : 'minor'));
  }
  // Only our exporter's blue is an editor link, drawn underlined by CSS; any other link
  // is plain and keeps its own underline and colour as marks.
  const ours = !!linkHref && hexColor(props.color)?.toUpperCase() === LINK_BLUE;
  // Complex-script text is set from Word's complex set (w:bCs, w:iCs, w:szCs, the cs
  // font, the bidi language), a slot left out being Word's default and not the western one.
  const ownScript = COMPLEX_SCRIPT_RE.test(r.textContent ?? '');
  const complex = props.complex || ownScript;
  // Spaces and punctuation flagged right-to-left between western words keep the
  // language the run names itself, so a paragraph's language stays one mark.
  const langBidi = own.langBidi ?? (ownScript ? undefined : own.lang) ?? styleRun.langBidi ?? runDefaults.langComplex ?? undefined;
  const marks = complex
    ? marksFor({ ...props, bold: props.boldCs ?? false, italic: props.italicCs ?? false, sizeHalfPt: props.sizeCsHalfPt ?? 20, font: props.fontCs ?? props.font, lang: langBidi, wordRaw: runRawBeyond(props.wordRaw, undefined, langBidi && langSlot(langBidi) === 'complex' ? ['lang'] : []) },
      { ...runDefaults, lang: runDefaults.langComplex }, ours)
    : marksFor(props, runDefaults, ours);
  if (charName) {
    ctx.usedCharStyles.add(charId!);
    const mark = { type: 'charStyle', attrs: { name: charName } };
    charStyleFonts.set(mark, { fontSize: styleRun.sizeHalfPt != null, fontFamily: !!(styleRun.font || styleRun.fontTheme), fontFamilyAsian: !!styleRun.fontEastAsia });
    marks.push(mark);
  }
  if (linkHref) {
    // Word never paints a hyperlink for being one: the blue is its Hyperlink character
    // style, which arrives as an ordinary run mark, so the editor must add nothing of
    // its own. Only our exporter's blue is an editor link — it is stripped above.
    marks.push({ type: 'link', attrs: { href: linkHref, ...(ours ? {} : { plain: true }) } });
  }
  const change = fc(rPr, 'rPrChange');
  if (change) {
    const before = r.ownerDocument.createElementNS(W, 'r'), old = fc(change, 'rPr');
    if (old) before.appendChild(old.cloneNode(true));
    marks.push({ type: 'formatChange', attrs: {
      id: change.getAttributeNS(W, 'id') ?? '',
      author: change.getAttributeNS(W, 'author') ?? '',
      date: docxTime(change),
      old: runMarksOf(before, ctx, baseRun, defaults).filter((m) => !UNFORMATTED_MARKS.has(m.type)),
    } });
  }
  // What only the block's former style leaves to say, as bold in text now a heading.
  if (defaults.former) for (const m of runMarksOf(r, ctx, defaults.former.baseRun, defaults.former.defaults, linkHref)) {
    const own = marks.find((x) => x.type === m.type);
    if (!own) marks.push(m);
    else if (m.type === 'textStyle') own.attrs = { ...m.attrs, ...own.attrs };
  }
  return marks;
}

function convertInline(p: Element, ctx: Ctx, baseRun: RunProps, defaults: BlockDefaults): Node[] {
  const out: Node[] = [];
  // The complex fields open in this paragraph, innermost last: a field nests in another's
  // instruction (whose text its result joins) or in its result.
  type FieldFrame = {
    instr: string;
    // The instruction with each nested field's own instruction in braces, as Word shows it.
    code: string;
    mode: 'instr' | 'result';
    // A live node taking the cached result's place (a date/time, a reference, a citation,
    // a caption's number, a zone's page field): the result runs are collected, not pushed.
    live: Node | null;
    kind: 'date' | 'seq' | 'shown' | 'zone' | 'form' | null;
    resultText: string;
    // The bookmarks around its collapsed result: they mark the node that takes its place.
    bookmarks?: Set<string>;
    // A legacy form field's w:ffData, and the marks of the result's first run: a field is
    // drawn as its result is, whatever its marker runs say.
    ff: Element | null;
    resultMarks?: Mark[];
    // A GOTOBUTTON's or HYPERLINK's jump, put on the result as a link.
    href?: string;
    button: boolean;
    nested: boolean;
    // A field the editor has no model for: its result runs become one foreignField at
    // its end, from `start` in `out`, if they stayed plain text inside one wrapper.
    foreign: boolean;
    start: number;
    wrapper: Element | null;
    // w:fldLock: the field keeps its result whatever an update finds.
    locked: boolean;
  };
  const fields: FieldFrame[] = [];
  // The wrappers (revision, link, smart tag) being walked, innermost last.
  const wrappers: Element[] = [];
  // Where a field's result content goes instead of the paragraph: the innermost field still
  // in its instruction, or one whose result a live node replaces.
  const sink = (): FieldFrame | null => {
    for (let k = fields.length - 1; k >= 0; k--) if (fields[k].mode === 'instr' || fields[k].kind) return fields[k];
    return null;
  };
  const sinkText = (f: FieldFrame, text: string) => {
    if (f.mode === 'instr') { f.instr += text; return; }
    f.resultText += text;
    for (const o of ctx.openBookmarks.values()) { o.used = true; (f.bookmarks ??= new Set()).add(o.name); }
  };

  const pushText = (text: string, marks: Mark[]) => {
    if (!text) return;
    const bookmarks = openBookmarkMarks(ctx);
    const all = [...marks, ...bookmarks, ...openCommentMarks(ctx)];
    const node: Node = { type: 'text', text };
    if (all.length) node.marks = all;
    out.push(node);
  };

  // A run may hold a whole field (begin/instrText/separate/end) or just part of one,
  // so walk its children in order and keep the field state across runs.
  const runMarks = (r: Element, linkHref?: string): Mark[] => runMarksOf(r, ctx, baseRun, defaults, linkHref);

  // A wrapper (revision, smart tag, link, simple field) holds a paragraph's own content,
  // range markers included: a missed end would leave its range open to the document end.
  const handleRuns = (el: Element, linkHref?: string) => {
    wrappers.push(el);
    for (const c of inlineChildren(el)) handleInline(c, linkHref);
    wrappers.pop();
  };

  // A recorded revision (w:ins/w:del, a move's two ends w:moveFrom/w:moveTo). Its runs and
  // atoms keep their formatting and take the mark; deleted text sits in w:delText, read as
  // ordinary text.
  const handleRevision = (el: Element, linkHref?: string) => {
    const kind = el.localName === 'del' || el.localName === 'moveFrom' ? 'deletion' : 'insertion';
    const attrs = {
      id: el.getAttributeNS(W, 'id') ?? '',
      author: el.getAttributeNS(W, 'author') ?? '',
      date: docxTime(el),
      ...(ctx.moveNames.has(el) ? { moveId: ctx.moveNames.get(el) } : {}),
    };
    const before = out.length;
    handleRuns(el, linkHref);
    for (let i = before; i < out.length; i++) {
      out[i].marks = [...(out[i].marks ?? []), { type: kind, attrs }];
    }
  };

  // The link of the innermost field with an address whose result is being read.
  const openLink = () => fields.findLast((f) => f.mode === 'result' && f.href)?.href;

  const handleRun = (r: Element, linkHref?: string) => {
    let marks = runMarks(r, linkHref ?? openLink());
    // Hide what belongs to a field's instruction or to a result a live node replaces.
    const skipResult = () => !!sink();
    // Route a drawing/pict result: both a picture and a text box are inline and stay
    // where the drawing sits.
    const drawn = (src: Element, convert: (el: Element, ctx: Ctx) => Node | Node[] | null) => {
      const n = convert(src, ctx);
      out.push(...(Array.isArray(n) ? n : n ? [n] : []));
    };

    // Set when this run's w:footnoteReference declares a custom mark: the run's own
    // w:t is the mark, consumed by the anchor rather than pushed as text.
    let customMark: string | null = null;
    for (const child of Array.from(r.children)) {
      // Word wraps every shape in mc:AlternateContent; use only the mc:Choice branch
      // (the mc:Fallback VML duplicates it and would double-import).
      if (child.namespaceURI === MC && child.localName === 'AlternateContent') {
        const choice = Array.from(child.children).find((c) => c.namespaceURI === MC && c.localName === 'Choice');
        const fallback = Array.from(child.children).find((c) => c.namespaceURI === MC && c.localName === 'Fallback');
        // An embedded object may stand in either branch; one in the fallback behind a drawn
        // choice is still an object the drawing only pictures.
        const object = (b?: Element) => b?.getElementsByTagNameNS(W, 'object')[0];
        const drawing = choice?.getElementsByTagNameNS(W, 'drawing')[0];
        const pict = fallback?.getElementsByTagNameNS(W, 'pict')[0];
        if (object(choice)) drawn(object(choice)!, convertObject);
        else if (drawing && !readsDrawing(drawing) && fallback?.getElementsByTagNameNS(W, 'drawing')[0]) {
          ctx.warnings.add(WARN.objectsAsPictures);
          drawn(fallback.getElementsByTagNameNS(W, 'drawing')[0], convertDrawing);
        } else if (drawing) {
          if (object(fallback)) ctx.warnings.add(WARN.objectsAsPictures);
          drawn(drawing, convertDrawing);
        } else if (object(fallback)) drawn(object(fallback)!, convertObject);
        else if (pict) drawn(pict, convertPict);
        else ctx.warnings.add(WARN.drawingsRemoved);
        continue;
      }
      if (child.namespaceURI !== W) continue;
      switch (child.localName) {
        case 'fldChar': {
          const t = child.getAttributeNS(W, 'fldCharType');
          if (t === 'begin') {
            const outer = fields[fields.length - 1];
            if (outer?.mode === 'instr') outer.nested = true;
            fields.push({ instr: '', code: '', mode: 'instr', live: null, kind: null, resultText: '', ff: fc(child, 'ffData'), button: false, nested: false, foreign: false, start: 0, wrapper: null, locked: fieldLocked(child) });
          } else if (t === 'separate') {
            const f = fields[fields.length - 1];
            if (!f || f.mode !== 'instr') break;
            f.mode = 'result';
            const instr = f.instr;
            if (liveField(instr, ctx)) f.kind = 'zone';
            else if (legacyControl(instr, f.ff, '')) f.kind = 'form';
            else {
              const date = dateTimeFieldFromInstr(instr);
              const seq = date ? null : seqFieldFromInstr(instr);
              const shown = date || seq ? null : (userFieldFromCode(f.code) ?? crossRefFromInstr(instr, ctx) ?? citationFromInstr(instr, ctx));
              f.live = date ?? seq ?? shown;
              f.kind = date ? 'date' : seq ? 'seq' : shown ? 'shown' : null;
              // Carry the field run's marks so the atom renders in the run's font.
              if (f.live && marks.length) f.live.marks = marks;
              const button = buttonFieldFromInstr(instr);
              f.button = !!button;
              f.href = button?.href ?? hyperlinkFromInstr(instr);
              f.foreign = !f.kind && !f.button && f.href === undefined && !f.nested && !sink() && isForeignInstr(instr);
              f.start = out.length;
              f.wrapper = wrappers[wrappers.length - 1] ?? null;
            }
          } else if (t === 'end') {
            const f = fields.pop();
            if (!f) break;
            const instr = f.instr;
            const looks = f.resultMarks ?? f.live?.marks ?? marks;
            if (f.live) f.live.marks = looks.length ? looks : undefined;
            let node: Node | null = null;
            if (f.mode === 'instr' && legacyControl(instr, f.ff, '')) node = legacyControlNode(instr, f.ff, '', marks);
            else if (f.mode === 'instr') {
              const button = buttonFieldFromInstr(instr);
              if (button) {
                const into = sink();
                if (into) sinkText(into, button.text);
                else pushText(button.text, linkHref || !button.href ? marks : runMarks(r, button.href));
              }
              // A reference Word never resolved has no w:separate and so no cached result
              // (it shows nothing until the field is updated); the node view fills it in
              // when the bookmark is still there.
              node = userFieldFromCode(f.code) ?? crossRefFromInstr(instr, ctx) ?? citationFromInstr(instr, ctx);
              if (node && marks.length) node.marks = marks;
              node ??= liveField(instr, ctx, marks) ?? (ctx.zone ? null : indexEntryFromInstr(instr));
              // A field with no result (TC, one never updated) stays, showing nothing.
              if (!node && !button && !f.nested && keepsEmpty(instr) && hyperlinkFromInstr(instr) === undefined) node = foreignFieldNode(instr, symbolFieldText(instr), marks);
            } else if (f.kind === 'zone') node = zoneField(instr, looks, f.resultText, ctx);
            else if (f.kind === 'form') node = legacyControlNode(instr, f.ff, f.resultText, looks);
            else if (f.kind === 'date') node = f.live;
            else if (f.kind === 'seq') node = { ...f.live!, attrs: { ...f.live!.attrs, number: seqNumberOf(f.resultText) } };
            else if (f.kind === 'shown') node = { ...f.live!, attrs: { ...f.live!.attrs, text: f.resultText } };
            else if (f.foreign) foreignFieldAt(f, marks);
            else if (!ctx.zone) node = indexEntryFromInstr(instr);
            if (node && f.locked) node = lockedField(node, f.resultText);
            for (const name of node ? f.bookmarks ?? [] : []) {
              if (!node!.marks?.some((m) => m.type === 'bookmark' && m.attrs?.name === name)) node!.marks = [...(node!.marks ?? []), { type: 'bookmark', attrs: { name } }];
            }
            const into = sink();
            const outer = fields[fields.length - 1];
            if (outer?.mode === 'instr') outer.code += `{ ${f.code.trim()} }`;
            // A field inside another's instruction or live result counts as its text there.
            if (into) { if (f.kind && f.resultText) { if (into.kind) into.resultMarks ??= looks; sinkText(into, f.resultText); } }
            else if (node) out.push(...citeLead(node));
          }
          if (!linkHref) marks = runMarks(r, openLink());
          break;
        }
        case 'instrText':
        case 'delInstrText': {
          const f = fields[fields.length - 1];
          if (f?.mode === 'instr') { f.instr += child.textContent ?? ''; f.code += child.textContent ?? ''; }
          break;
        }
        // w:delText is a deleted run's text — the same content, kept because the
        // revision is only recorded, not applied.
        case 'delText':
        case 't': {
          if (customMark !== null && (child.textContent ?? '') === customMark) { customMark = null; break; }
          const into = sink();
          if (into?.kind) into.resultMarks ??= marks;
          if (into) sinkText(into, child.textContent ?? '');
          else {
            const char = child.getAttributeNS(IMPORT_NS, 'char');
            pushText(child.textContent ?? '', char ? [...marks, { type: 'symbol', attrs: { font: child.getAttributeNS(IMPORT_NS, 'font') ?? '', char } }] : marks);
          }
          break;
        }
        case 'ruby': {
          // Word nests both halves in runs of their own; the editor keeps them as one atom:
          // their text, and the base's formatting as its marks.
          const base = fcAll(child, 'rubyBase')[0]?.textContent ?? '';
          const reading = fcAll(child, 'rt')[0]?.textContent ?? '';
          const run = fcAll(child, 'rubyBase')[0]?.getElementsByTagNameNS(W, 'r')[0];
          const own = run ? runMarks(run, linkHref ?? openLink()) : marks;
          if (base.trim() && !skipResult()) out.push({ type: 'ruby', attrs: { base: base.trim(), text: reading.trim() }, ...(own.length ? { marks: own } : {}) });
          break;
        }
        // A tab to an alignment of the margin or indent (w:ptab): the paragraph gets its stop (alignmentTabsOf).
        case 'ptab':
        case 'tab': if (!skipResult()) pushText('\t', marks); break;
        // Word stores these two as elements, not characters: a non-breaking hyphen and
        // a soft one. Dropping them loses a character the line is measured with.
        case 'noBreakHyphen': if (!skipResult()) pushText('\u2011', marks); break;
        case 'softHyphen': if (!skipResult()) pushText('\u00ad', marks); break;
        case 'br': {
          const type = child.getAttributeNS(W, 'type');
          out.push(type === 'page' ? { type: PB_MARKER } : type === 'column' ? { type: PB_MARKER, attrs: { column: true } } : hardBreakNode(marks, child.getAttributeNS(W, 'clear')));
          break;
        }
        case 'cr': out.push(hardBreakNode(marks)); break;
        case 'emptyControl': if (!skipResult()) out.push({ ...foreignFieldNode('', '', marks), ...(marks.length ? { marks } : {}) }); break; // holdEmptyControl
        case 'drawing': drawn(child, convertDrawing); break;
        case 'pict': drawn(child, convertPict); break;
        case 'object': drawn(child, convertObject); break;
        case 'footnoteReference':
        case 'endnoteReference': {
          // Word's own separator notes are referenced by nothing — only a real anchor
          // reaches here. A zone has no notes.
          const kind: NoteKind = child.localName === 'endnoteReference' ? 'endnote' : 'footnote';
          // w:customMarkFollows: the literal mark is the rest of this run's text, part
          // of the anchor rather than body text.
          let label: string | null = null;
          if (child.getAttributeNS(W, 'customMarkFollows') === '1' || child.getAttributeNS(W, 'customMarkFollows') === 'true') {
            label = (child.parentElement?.getElementsByTagNameNS(W, 't')[0]?.textContent ?? '') || null;
            if (label) customMark = label;
          }
          const ref = ctx.zone ? null : noteRefNode(child.getAttributeNS(W, 'id'), kind, noteScope(ctx), label);
          if (ref) out.push(ref);
          break;
        }
      }
    }
  };

  // A field the editor has no model for becomes one atom over its result, kept with its
  // instruction — where that result is plain text with the same changes, comments and
  // bookmarks throughout; anything else in it stays as it is, shown as the file cached it.
  const foreignFieldAt = (f: { instr: string; start: number; wrapper: Element | null; locked: boolean }, marks: Mark[]) => {
    const runs = out.slice(f.start);
    if (!runs.length) { if (keepsEmpty(f.instr)) out.push(foreignFieldNode(f.instr, symbolFieldText(f.instr), marks)); return; }
    if (f.wrapper !== (wrappers[wrappers.length - 1] ?? null)) return;
    const frame = (n: Node) => JSON.stringify((n.marks ?? []).filter((m) => FIELD_FRAME_MARKS.has(m.type)));
    if (!runs.every((n) => n.type === 'text' && frame(n) === frame(runs[0]))) return;
    const text = runs.map((n) => n.text).join('');
    const node = foreignFieldNode(f.instr, text, runs[0].marks ?? []);
    out.splice(f.start, runs.length, f.locked ? lockedField(node, text) : node);
  };

  // A simple field the editor models as one node, else null: its shown value is body text.
  const fieldNode = (el: Element, linkHref?: string): Node | null => {
    const instr = el.getAttributeNS(W, 'instr') ?? '';
    const first = fcAll(el, 'r')[0];
    const zf = liveField(instr, ctx, first ? runMarks(first, linkHref) : [], el.textContent ?? '');
    if (zf) return zf;
    const user = userFieldFromCode(instr);
    if (user) {
      const m = first ? runMarks(first, linkHref) : [];
      return { ...user, attrs: { ...user.attrs, text: el.textContent ?? '' }, ...(m.length ? { marks: m } : {}) };
    }
    const xref = crossRefFromInstr(instr, ctx);
    if (xref) {
      const first = fcAll(el, 'r')[0];
      const m = first ? runMarks(first, linkHref) : [];
      if (m.length) xref.marks = m;
      return { ...xref, attrs: { ...xref.attrs, text: el.textContent ?? '' } };
    }
    const mark = indexEntryFromInstr(instr);
    if (mark) return mark;
    const cite = citationFromInstr(instr, ctx);
    if (cite) {
      const m = first ? runMarks(first, linkHref) : [];
      return { ...cite, attrs: { ...cite.attrs, text: el.textContent ?? '' }, ...(m.length ? { marks: m } : {}) };
    }
    const seq = seqFieldFromInstr(instr);
    if (seq) {
      const first = fcAll(el, 'r')[0];
      const m = first ? runMarks(first, linkHref) : [];
      if (m.length) seq.marks = m;
      return { ...seq, attrs: { ...seq.attrs, number: seqNumberOf(el.textContent ?? '') } };
    }
    const field = dateTimeFieldFromInstr(instr);
    if (field) {
      const first = fcAll(el, 'r')[0];
      const m = first ? runMarks(first, linkHref) : [];
      if (m.length) field.marks = m;
      return field;
    }
    return null;
  };

  // A leaf atom (picture, formula, field) inside a link or a comment's or a bookmark's range takes
  // that mark as a run of text does (pushText); the innermost call that pushed it decides.
  // A text box takes the comment only.
  const commented = new WeakSet<Node>();
  const handleInline = (el: Element, linkHref?: string) => {
    const from = out.length;
    const open = openCommentMarks(ctx), ranges = [...ctx.openBookmarks.values()];
    // A run reads the field it stands in as it goes: it may end one (handleRun).
    const href = linkHref ?? (el.localName === 'r' ? undefined : openLink());
    handleInlineIn(el, href);
    const control = sdtRef(el);
    if (control) for (const n of out.slice(from)) {
      if (!n.marks?.some((m) => m.type === 'docxSdt')) n.marks = [...(n.marks ?? []), { type: 'docxSdt', attrs: { docxSdt: control } }];
    }
    for (const n of out.slice(from)) {
      if (commented.has(n)) continue;
      commented.add(n);
      if (n.type === 'text' || n.type === 'noteRef' || (n.content && n.type !== 'textBox')) continue;
      if (open.length) n.marks = [...(n.marks ?? []), ...open];
      if (n.content) continue;
      // One without a run of its own to say so is in the link of the text beside it.
      if (href && n.type !== PB_MARKER && !n.marks?.some((m) => m.type === 'link')) {
        const beside = out[out.indexOf(n) - 1]?.marks?.find((m) => m.type === 'link' && m.attrs?.href === href);
        n.marks = [...(n.marks ?? []), beside ?? { type: 'link', attrs: { href, ...(ctx.styles.base.ownFile ? {} : { plain: true }) } }];
      }
      for (const range of ranges) {
        if (n.marks?.some((m) => m.type === 'bookmark' && m.attrs?.name === range.name)) continue;
        if (!range.used) ctx.pointBookmarks.delete(range.name);
        range.used = true;
        n.marks = [...(n.marks ?? []), { type: 'bookmark', attrs: { name: range.name } }];
      }
    }
  };
  const handleInlineIn = (el: Element, linkHref?: string) => {
    // Math is its own namespace and sits beside the w:r runs, so it has to be picked
    // up before the w:-only guard below drops it.
    if (el.namespaceURI === OMML_NS && (el.localName === 'oMath' || el.localName === 'oMathPara')) {
      const formula = formulaNode(el, ctx);
      if (formula) out.push(formula);
      trackRanges(el, ctx);
      return;
    }
    if (el.namespaceURI !== W) return;
    if (trackBookmark(el, ctx) || trackComment(el, ctx)) return;
    switch (el.localName) {
      case 'r': handleRun(el, linkHref); break;
      case 'sdt': {
        // Only a placeholder or a form control gets here (inlineChildren unwraps the rest).
        const content = fc(el, 'sdtContent');
        const control = sdtControl(el);
        if (control) {
          const at = docSdts.push(fc(el, 'sdtPr')) - 1;
          docForms.add(at);
          const node: Node = { type: 'contentControl', attrs: { kind: control.kind, ...ownControlAttrs(control), docxSdt: `#${at}` } };
          const first = content ? Array.from(content.getElementsByTagNameNS(W, 'r'))[0] : undefined;
          const m = first ? runMarks(first, linkHref) : [];
          if (m.length) node.marks = m;
          out.push(node);
          if (content) trackRanges(content, ctx);
          break;
        }
        const pr = fc(el, 'sdtPr');
        const alias = pr ? fc(pr, 'alias')?.getAttributeNS(W, 'val') : null;
        const shown = (content?.textContent ?? '').trim().replace(/^[<‹]/, '').replace(/[>›]$/, '');
        const field: Node = { type: 'placeholderField', attrs: { text: (alias || shown).trim() } };
        const first = content ? fcAll(content, 'r')[0] : undefined;
        const m = first ? stripPlaceholderGray(runMarks(first, linkHref)) : [];
        if (m.length) field.marks = m;
        out.push(field);
        if (content) trackRanges(content, ctx);
        break;
      }
      case 'hyperlink': {
        const rid = el.getAttributeNS(R, 'id');
        // No relationship id: an internal link to a bookmark in this document.
        const anchor = el.getAttributeNS(W, 'anchor');
        let href = rid ? ctx.rels.get(rid)?.target : anchor ? `#${anchor}` : undefined;
        // A scheme the editor would never open (javascript:) stops here, not at render time.
        if (!isAllowedUri(href)) href = undefined;
        const target = rid && href && anchor && !href.includes('#') ? `${href}#${anchor}` : href;
        const from = out.length;
        handleRuns(el, target);
        addLinkDetails(out.slice(from), { title: el.getAttributeNS(W, 'tooltip'), frame: el.getAttributeNS(W, 'tgtFrame'), location: el.getAttributeNS(W, 'docLocation') });
        break;
      }
      case 'fldSimple': {
        // A field collapsed to one node drops its runs, never the ranges opened or closed in them.
        const locked = fieldLocked(el);
        const plain = fieldNode(el, linkHref);
        const node = plain && locked ? lockedField(plain, el.textContent ?? '') : plain;
        const instr = el.getAttributeNS(W, 'instr') ?? '';
        const button = node ? null : buttonFieldFromInstr(instr);
        if (node) { out.push(...citeLead(node)); trackRanges(el, ctx); }
        else if (button && !fcAll(el, 'r').length) {
          pushText(button.text, button.href && !linkHref ? runMarks(el, button.href) : runMarks(el, linkHref));
          trackRanges(el, ctx);
        } else {
          const href = button?.href ?? hyperlinkFromInstr(instr);
          const foreign = !button && href === undefined && !sink() && isForeignInstr(instr);
          const start = out.length, wrapper = wrappers[wrappers.length - 1] ?? null;
          handleRuns(el, linkHref ?? href);
          if (foreign) foreignFieldAt({ instr, start, wrapper, locked }, runMarks(el, linkHref));
        }
        break;
      }
      case 'ins':
      case 'del':
      case 'moveFrom':
      case 'moveTo':
        handleRevision(el, linkHref);
        break;
      case 'smartTag':
        handleRuns(el, linkHref);
        break;
    }
  };
  for (const el of inlineChildren(p)) handleInline(el);
  // A field running on into the next paragraph keeps what its result showed here as text.
  for (const f of fields) {
    if (f.kind && f.resultText && !fields.some((o) => o !== f && o.mode === 'instr')) pushText(f.resultText, f.resultMarks ?? f.live?.marks ?? []);
  }
  return mergeAdjacentText(out);
}

// A math paragraph stands at its m:jc, else the document's m:defJc, else centered — over
// the paragraph's own w:jc. The editor draws a display formula at its paragraph's alignment.
function mathParaAlign(p: Element, ctx: Ctx): string | null {
  const para = Array.from(p.children).find(c => c.namespaceURI === OMML_NS && c.localName === 'oMathPara');
  if (!para) return null;
  const jc = fcAll(para, 'oMathParaPr', OMML_NS)[0]?.getElementsByTagNameNS(OMML_NS, 'jc')[0]?.getAttributeNS(OMML_NS, 'val');
  const v = jc || ctx.mathJc || 'center';
  return v === 'centerGroup' ? 'center' : v;
}

// <m:oMath> / <m:oMathPara> → a formula node. Word stores no size for a formula, so
// the node view measures it once on screen and writes the ODF frame geometry back.
function formulaNode(el: Element, ctx: Ctx): Node | null {
  const { ast, display } = parseOmml(el, ctx.mathLims);
  // Stored verbatim, not trimmed: a macro's own trailing space is what makes the
  // source re-serialize to itself, so trimming it would rewrite the formula on edit.
  const latex = astToLatex(ast);
  if (!latex.trim()) { ctx.warnings.add(WARN.formulasSkipped); return null; }
  return { type: 'formula', attrs: { latex, display } };
}

// A field kept live: in a zone every page field, in the body the page number and count
// (a running head means nothing outside a header or footer).
function liveField(instr: string, ctx: Ctx, marks: Mark[] = [], cached = ''): Node | null {
  const field = zoneField(instr, marks, cached, ctx);
  return field && (ctx.zone || field.type !== 'chapterField') ? field : null;
}

// A header/footer's page field: the page number, the page count or Word's running head
// (STYLEREF on a heading style: its level number, the outline level of the style it names,
// else the digit in a — possibly localized — heading name).
// The atom carries the field run's marks so its digits render in the run's font/size.
function zoneField(instr: string, marks: Mark[] = [], cached = '', ctx?: Ctx): Node | null {
  const withMarks = (n: Node): Node => (marks.length ? { ...n, marks } : n);
  const page = /\b(NUM)?PAGES?\b/.exec(instr);
  if (page && (page[0] === 'PAGE' || page[1])) {
    const format = pageFieldFormatOf(instr);
    return withMarks({ type: page[1] ? 'pageCount' : 'pageNumber', ...(format ? { attrs: { format } } : {}) });
  }
  const ref = /\bSTYLEREF\s+(?:"([^"]*)"|([^\\"]+?)(?=\s*(?:\\|$)))/i.exec(instr);
  const name = ref ? ref[1] ?? ref[2] : '';
  const level = /^\d$/.test(name) ? Number(name) : (ctx && name ? styleRefLevel(name, ctx) : undefined)
    ?? Number(/^[^\d]*(\d)\s*$/.exec(name)?.[1] ?? 0);
  // The cached result is the chapter name a reader shows before it repaginates; the
  // editor's own layer overwrites it on the first pass.
  if (!level) return null;
  const display = styleRefDisplay(instr);
  return withMarks({ type: 'chapterField', attrs: { level, text: cached, ...(display ? { display } : {}) } });
}

// The outline level of the style a STYLEREF names: the style's own, else the one its
// paragraphs in the body state directly (a heading in a style of its own).
// Every such paragraph must state that level: a style body text wears too ("Normal") finds
// no chapter. Undefined for a name the file does not define (a localized heading name).
function styleRefLevel(name: string, ctx: Ctx): number | null | undefined {
  const id = ctx.styles.namedStyleId(name);
  if (!id) return undefined;
  const own = ctx.styles.styleOutlineLvl(id);
  if (own != null) return own >= 0 && own <= 8 ? own + 1 : null;
  const body = ctx.files['word/document.xml'];
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const levels = new Set<string | undefined>();
  for (const m of body ? strFromU8(body).matchAll(new RegExp(`<w:pStyle w:val="${esc}"/>((?:(?!</w:pPr>).)*)`, 'gs')) : []) {
    levels.add(/<w:outlineLvl w:val="([0-8])"\/>/.exec(m[1])?.[1]);
  }
  const [level] = levels;
  if (levels.size === 1 && level !== undefined) return Number(level) + 1;
  // A heading style without an outline level of its own still means its level.
  return ctx.styles.headingStyleLevel(id);
}

// A numbered or short-name citation's brackets are its style's in Word, so they come back
// from the results it cached: the bibliography index takes them where all agree.
function citeBracketsOf(doc: Node): Node {
  const indexes: Node[] = [], cites: Node[] = [];
  const walk = (n: Node) => {
    if (n.type === 'tableOfContents' && n.attrs?.index === 'bibliography') indexes.push(n);
    else if (n.type === 'bibliographyEntry' && n.attrs?.text) cites.push(n);
    n.content?.forEach(walk);
  };
  walk(doc);
  const style = indexes[0]?.attrs?.citationStyle;
  if (!cites.length || (style !== 'numbered' && style !== 'key')) return doc;
  const found = new Set(cites.map((c) => {
    const text = String(c.attrs!.text), id = String(c.attrs!.identifier ?? '');
    const m = style === 'numbered' ? /^(\D{0,3}?)\d+(\D{0,3})$/.exec(text) : null;
    const at = style === 'key' && id ? text.indexOf(id) : -1;
    if (m) return JSON.stringify([m[1], m[2]]);
    const around = [text.slice(0, at), text.slice(at + id.length)];
    return at >= 0 && around.every((t) => t.length <= 3) ? JSON.stringify(around) : '';
  }));
  if (found.size !== 1 || found.has('')) return doc;
  const [prefix, suffix] = JSON.parse([...found][0]) as [string, string];
  if (prefix !== '[' || suffix !== ']') for (const n of indexes) n.attrs = { ...n.attrs, citeBrackets: { prefix, suffix } };
  return doc;
}

// The citation style the sources part names, where it names one we know.
function docxCitationStyle(files: Record<string, Uint8Array>): CitationStyle {
  for (const path of Object.keys(files)) {
    if (!/^customXml\/item\d+\.xml$/.test(path)) continue;
    let root: Element;
    try { root = parseXml(strFromU8(files[path])).documentElement; } catch { continue; }
    if (root.localName !== 'Sources') continue;
    return citationStyleFromDocx(root.getAttribute('StyleName') ?? '') ?? 'key';
  }
  return 'key';
}

// Every source Word keeps, by its tag. They live in a custom-XML part of their own —
// which part is not fixed, so each is probed for the bibliography root.
function docxSources(files: Record<string, Uint8Array>): Map<string, BibSource> {
  const out = new Map<string, BibSource>();
  for (const path of Object.keys(files)) {
    if (!/^customXml\/item\d+\.xml$/.test(path)) continue;
    let root: Element;
    try { root = parseXml(strFromU8(files[path])).documentElement; } catch { continue; }
    if (root.localName !== 'Sources') continue;
    for (const src of Array.from(root.getElementsByTagNameNS(B, 'Source'))) {
      const identifier = fcAll(src, 'Tag', B)[0]?.textContent?.trim() ?? '';
      if (!identifier || out.has(identifier)) continue;
      const fields: Record<string, string> = {};
      for (const [odf, word] of Object.entries(DOCX_BIB_FIELD)) {
        const v = fcAll(src, word, B)[0]?.textContent?.trim();
        if (v) fields[odf] = v;
      }
      const author = bibAuthorFrom(src);
      if (author) fields.author = author;
      const type = fcAll(src, 'SourceType', B)[0]?.textContent?.trim() ?? '';
      out.set(identifier, { identifier, type: bibTypeFromDocx(type), fields });
    }
  }
  return out;
}

// Word's author list back to one string: persons as "Last, First", several separated by
// a semicolon, a corporate name verbatim.
function bibAuthorFrom(src: Element): string {
  const holder = fcAll(src, 'Author', B)[0];
  const inner = holder ? fcAll(holder, 'Author', B)[0] : null;
  if (!inner) return '';
  const corporate = fcAll(inner, 'Corporate', B)[0]?.textContent?.trim();
  if (corporate) return corporate;
  return Array.from(inner.getElementsByTagNameNS(B, 'Person'))
    .map((p) => [fcAll(p, 'Last', B)[0]?.textContent?.trim(), fcAll(p, 'First', B)[0]?.textContent?.trim()]
      .filter(Boolean).join(', '))
    .filter(Boolean)
    .join('; ');
}

// Space a citation's result opens with is the text's: the label the editor draws has
// none, so it would close up on the word before (the ODT import does the same). The node
// itself, then, shows its result without it.
function citeLead(node: Node): Node[] {
  const lead = node.type === 'bibliographyEntry' ? /^\s+/.exec(String(node.attrs?.text ?? ''))?.[0] : undefined;
  if (!lead) return [node];
  const space: Node = { type: 'text', text: lead.replace(/\s+/g, ' '), ...(node.marks?.length ? { marks: node.marks } : {}) };
  return [space, { ...node, attrs: { ...node.attrs, text: String(node.attrs!.text).slice(lead.length) } }];
}

// A CITATION field instruction → a citation, its record taken from the sources part. A
// tag no source declares still cites: the field's cached text is what the reader saw.
function citationFromInstr(instr: string, ctx: Ctx): Node | null {
  const m = /^\s*CITATION\s+("[^"]+"|\S+)/i.exec(instr);
  if (!m) return null;
  const identifier = m[1].replace(/^"|"$/g, '').trim();
  if (!identifier) return null;
  const source = ctx.bibSources.get(identifier);
  return {
    type: 'bibliographyEntry',
    attrs: { identifier, type: source?.type ?? 'misc', fields: source?.fields ?? {}, text: '' },
  };
}

// A field whose shown text is in its instruction, not a result: GOTOBUTTON's jump becomes
// an internal link, MACROBUTTON's text stays plain since no macro runs here.
function buttonFieldFromInstr(instr: string): { href?: string; text: string } | null {
  const m = /^\s*(GOTOBUTTON|MACROBUTTON)\s+(\S+)\s*(.*)$/is.exec(instr);
  if (!m) return null;
  const text = m[3].replace(/\s\\\*.*$/s, '').trim().replace(/^"(.*)"$/s, '$1');
  const href = m[1].toUpperCase() === 'GOTOBUTTON' && isAllowedUri(`#${m[2]}`) ? `#${m[2]}` : undefined;
  return { text, ...(href ? { href } : {}) };
}

// The marks a foreign field's runs must share to be one atom: what the document records
// about the text rather than how it looks.
const FIELD_FRAME_MARKS = new Set(['insertion', 'deletion', 'formatChange', 'comment', 'bookmark', 'link']);

// w:fldLock on a w:fldSimple or a field's begin w:fldChar.
function fieldLocked(el: Element): boolean {
  const v = el.getAttributeNS(W, 'fldLock');
  return v === 'true' || v === '1' || v === 'on';
}

// A locked field keeps the result it shows: a reference or document field its cached
// text; a date its result as text, since the moment cannot be read back from every picture.
function lockedField(node: Node, cached: string): Node {
  if (node.type === 'crossRef' || node.type === 'docInfoField') return { ...node, attrs: { ...node.attrs, locked: true } };
  if (node.type !== 'dateTimeField' || !cached) return node;
  return { type: 'text', text: cached, ...(node.marks?.length ? { marks: node.marks } : {}) };
}

// DOCVARIABLE → a variable field; an IF over variables, merge fields and literals → conditional text
// (the code holds nested fields in braces). Its text is the result, filled in later.
function userFieldFromCode(code: string): Node | null {
  const name = docVariableOf(code);
  if (name !== null) return { type: 'variableField', attrs: { name, text: '' } };
  const cond = conditionFromWordIf(code);
  return cond ? { type: 'conditionalText', attrs: { condition: formatCondition(cond.condition), then: cond.then, else: cond.otherwise, ...(cond.columns && { columns: cond.columns }), text: '' } } : null;
}

function foreignFieldNode(instr: string, text: string, marks: Mark[]): Node {
  const info = docInfoOfDocx(instr);
  const merge = info ? null : mergeFieldOfDocx(instr);
  const node: Node = info ? { type: 'docInfoField', attrs: { kind: info, text } }
    : merge ? { type: 'mergeField', attrs: merge }
    : { type: 'foreignField', attrs: { format: 'docx', code: instr.trim(), text } };
  if (marks.length) node.marks = marks;
  return node;
}

// A field whose result the editor keeps as a foreignField. Not the ones read elsewhere (a
// cell formula, the indexes and their entries) nor those whose result is no text of the
// instruction's making (a form field's control, an embedded object, an equation).
// INCLUDETEXT is a linked section (convertLinkedBlocks): its result is the section's text, runs kept.
function isForeignInstr(instr: string): boolean {
  return !!instr.trim() && !/^\s*(=|(TOC|INDEX|BIBLIOGRAPHY|XE|RD|EMBED|SHAPE|EQ|FORM[A-Z]*|LINK|INCLUDEPICTURE|INCLUDETEXT)\b)/i.test(instr);
}

// A foreign field without a result is kept too, empty; a PRIVATE one is a converter's
// note to itself and goes.
const keepsEmpty = (instr: string): boolean => isForeignInstr(instr) && !/^\s*PRIVATE\b/i.test(instr);

// A HYPERLINK field's target: its address, a bookmark (\l) within it or in this
// document. A scheme the editor would never open leaves the field as it is.
function hyperlinkFromInstr(instr: string): string | undefined {
  const m = /^\s*HYPERLINK\b(.*)$/is.exec(instr);
  if (!m) return undefined;
  const sw = m[1];
  const url = /^\s*(?:"([^"]*)"|([^\s\\]+))/.exec(sw);
  const anchor = /\\l\s+(?:"([^"]*)"|(\S+))/.exec(sw);
  const base = url ? (url[1] ?? url[2] ?? '') : '';
  const bookmark = anchor ? (anchor[1] ?? anchor[2] ?? '') : '';
  const href = bookmark ? `${base}#${bookmark}` : base;
  return href && isAllowedUri(href) ? href : undefined;
}

// An XE field instruction → an index entry. Word files the term under a key with
// "key:term", exactly as LibreOffice's text:key1 does.
function indexEntryFromInstr(instr: string): Node | null {
  const m = /^\s*XE\s+"((?:[^"\\]|\\.)*)"/i.exec(instr);
  if (!m) return null;
  // "key1:key2:term", a literal colon escaped; a level deeper than the editor's three
  // stays in the term.
  const parts = m[1].split(/(?<!\\):/).map((p) => p.replace(/\\(.)/g, '$1'));
  const [key1, key2, term] = parts.length === 1 ? ['', '', parts[0]] : parts.length === 2 ? [parts[0], '', parts[1]] : [parts[0], parts[1], parts.slice(2).join(':')];
  // `\t "text"` prints the text in place of the page number: a cross-reference.
  const see = /\\t\s+"((?:[^"\\]|\\.)*)"/i.exec(instr.slice(m[0].length));
  const attrs = cleanIndexEntry({ term, key1, key2, seeAlso: see ? see[1].replace(/\\(.)/g, '$1') : '', switches: keptSwitches(instr.slice(m[0].length), 't') });
  return attrs.term ? { type: 'indexEntry', attrs } : null;
}

// A REF/PAGEREF/NOTEREF field instruction → a cross-reference node; its cached result
// text is filled in by the caller when the field closes. Every other field (SEQ,
// CITATION, …) returns null and keeps showing the text the producer cached.
//
// Word carries the reference format in the field's switches where ODF has an attribute:
// \n no context, \r as configured, \w full context, \p above/below, \d its separator,
// \h the hyperlink. A NOTEREF names a bookmark inside the note, which the editor
// addresses by the note itself.
function crossRefFromInstr(instr: string, ctx: Ctx): Node | null {
  const m = /^\s*(PAGEREF|NOTEREF|REF)\s+("[^"]*"|\S+)/i.exec(instr);
  if (!m) return null;
  const verb = m[1].toUpperCase();
  const raw = m[2].replace(/"/g, '');
  const sw = instr.slice(m[0].length);
  const has = (c: string) => new RegExp(`\\\\${c}(?![A-Za-z])`).test(sw);
  const noteId = ctx.noteBookmarks.get(raw);
  if (verb === 'NOTEREF' && !noteId) return null;
  const format: CrossRefFormat = verb === 'PAGEREF' ? 'page'
    : has('p') ? 'direction'
    : has('w') ? 'number-all-superior'
    : has('n') ? 'number-no-superior'
    : has('r') ? 'number'
    : 'text';
  const sep = /\\d\s*"?([^"\s\\]+)"?/.exec(sw)?.[1] ?? null;
  return {
    type: 'crossRef',
    attrs: {
      name: noteId ?? raw,
      format,
      text: '',
      ...(noteId ? { kind: 'note' } : {}),
      ...(sep && format === 'number-all-superior' ? { sep } : {}),
      ...(has('h') ? {} : { link: false }),
    },
  };
}

// Word's numeric-picture switch → the ODF num-format the editor stores. Anything else
// counts in arabic, which is what Word itself falls back to.
const DOCX_SEQ_FORMAT: Record<string, NoteNumFormat> = {
  alphabetic: 'a', ALPHABETIC: 'A', roman: 'i', ROMAN: 'I',
};

// `SEQ Figure \* ARABIC` → a caption's running number; `\s 1` restarts it at each
// level-1 heading, the chapter number before it being a STYLEREF (`foldSeqChapters`).
// A counter that resets, repeats or hides (`\r`, `\c`, `\h`) is no caption: its text.
function seqFieldFromInstr(instr: string): Node | null {
  const m = /^\s*SEQ\s+("[^"]*"|\S+)/i.exec(instr);
  if (!m) return null;
  const category = seqCategoryFromName(m[1].replace(/"/g, ''));
  if (!category || /\\[rch]\b/.test(instr)) return null;
  const name = seqOwnName(m[1].replace(/"/g, ''), 'docx');
  const sw = /\\\*\s*(\w+)/.exec(instr)?.[1] ?? '';
  const level = Number(/\\s\s+(\d)/.exec(instr)?.[1]) || 0;
  return { type: 'sequenceField', attrs: { category, ...(name ? { name } : {}), format: DOCX_SEQ_FORMAT[sw] ?? '1', number: 1, ...(level ? { chapterLevel: level } : {}) } };
}

// The rank a field cached, from its result text. Only an arabic one reads back; the
// editor's own numbering pass fixes the rest on load.
function seqNumberOf(text: string): number {
  const n = parseInt(text.replace(/\D/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

// A DATE/TIME field instruction with a picture switch we recognize → a live
// dateTimeField node (always auto: Word writes a fixed date as plain text). Returns
// null for an unknown picture so the caller keeps the field's shown text.
function dateTimeFieldFromInstr(instr: string): Node | null {
  if (!/\b(DATE|TIME)\b/i.test(instr)) return null;
  const m = /\\@\s*"([^"]*)"/.exec(instr);
  if (!m) return null;
  // The catalog's key where one renders this picture, else the picture itself:
  // `findFormat` reads it back, so a format only this file names stays live.
  const fmt = [...DATE_FORMATS, ...TIME_FORMATS].find((f) => docxPicture(f) === m[1]) ?? findFormat(m[1]);
  if (!fmt) return null;
  return { type: 'dateTimeField', attrs: { kind: fmt.kind, format: fmt.key, fixed: false, value: toDateValue(new Date()) } };
}

function mergeAdjacentText(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (prev && n.type === 'text' && prev.type === 'text' && JSON.stringify(prev.marks ?? []) === JSON.stringify(n.marks ?? [])) {
      prev.text! += n.text!;
    } else {
      out.push(n);
    }
  }
  return out;
}

// A hardBreak carries its run's marks so an empty line between two breaks keeps the run's
// font size (Word/LibreOffice render such a line at that size, not the paragraph default).
function hardBreakNode(marks: Mark[], clear?: string | null): Node {
  const n: Node = { type: 'hardBreak', ...(clear && BREAK_CLEAR.test(clear) ? { attrs: { clear } } : {}) };
  if (marks.length) n.marks = marks;
  return n;
}

function marksFor(props: RunProps, defaults: BlockDefaults, inLink: boolean): Mark[] {
  const marks: Mark[] = [];
  const textStyle: Record<string, unknown> = {};

  // Headings and header-row cells render bold via CSS: only a non-bold run needs a mark.
  if (defaults.statesLook) {
    if (props.bold) marks.push({ type: 'bold' });
    else textStyle.fontWeight = 'normal';
  } else if (defaults.boldByDefault) {
    if (props.bold === false) textStyle.fontWeight = 'normal';
  } else if (props.bold === true) {
    if (!defaults.shadeBold) marks.push({ type: 'bold' });
  } else if (defaults.shadeBold) {
    textStyle.fontWeight = 'normal';
  }

  // Marks the block's named style already renders need no mark of their own.
  if (props.italic && (!defaults.italic || defaults.statesLook)) marks.push({ type: 'italic' });
  else if (defaults.statesLook ? !props.italic : props.italic === false && defaults.italic) textStyle.fontStyle = 'normal';
  const line = lineSig(props);
  if (props.underline && !inLink && line.underline !== defaults.underline) { // link underline is the CSS default
    const attrs = lineMarkAttrs(docxLine(props), 'underline');
    marks.push(attrs ? { type: 'underline', attrs } : { type: 'underline' });
  }
  if (props.strike && line.strike !== defaults.strike) {
    marks.push({ type: 'strike', ...(props.doubleStrike ? { attrs: { lineStyle: 'double' } } : {}) });
  }
  // A run taking off the line its style draws (w:u none, w:strike 0) says so; runBox.ts draws it.
  if (props.underline === false && defaults.underline != null) textStyle.noUnderline = true;
  if (props.strike === false && defaults.strike != null) textStyle.noStrike = true;
  // Width, raise, superscript, box and highlight where they are not the styles' (runBoxOf);
  // a run on the line in a raised style states its raise, 0 included.
  const box = runBoxOf(props), dbox = defaults.box;
  if (box.va !== dbox.va && box.va !== 'baseline') marks.push({ type: box.va as 'superscript' | 'subscript' });
  if (box.highlight !== dbox.highlight) marks.push({ type: 'highlight', attrs: { color: box.highlight ?? 'transparent' } });

  let color = hexColor(props.color);
  if (inLink && color === LINK_BLUE) color = undefined; // strip the exporter's link visual
  if (color && color !== defaults.color) textStyle.color = color;
  // Automatic outranks a coloured style: LibreOffice draws it black.
  else if (props.color === AUTO_COLOR && defaults.color !== AUTO_COLOR) textStyle.color = AUTO_COLOR;

  const sizePt = props.sizeHalfPt != null ? props.sizeHalfPt / 2 : null;
  if (sizePt != null && Math.abs(sizePt - defaults.fontSizePt) > 0.05) textStyle.fontSize = `${Math.round(sizePt * 10) / 10}pt`;

  if (props.font && !defaults.fonts.has(props.font.toLowerCase())) textStyle.fontFamily = props.font;
  // w:eastAsia is the asian half of the pair; the format has no asian size or weight.
  if (props.fontEastAsia && !defaults.asianFonts.has(props.fontEastAsia.toLowerCase())) textStyle.fontFamilyAsian = props.fontEastAsia;

  if (props.caps && props.caps !== defaults.caps) textStyle.caps = props.caps;
  else if (props.caps === false && defaults.caps) textStyle.caps = false;
  if (box.positionPt !== dbox.positionPt || (box.va === 'baseline' && dbox.va !== 'baseline')) textStyle.textPosition = box.positionPt;
  if (box.scalePct !== dbox.scalePct) textStyle.textScale = box.scalePct;
  const spacing = (props.spacingTwip ?? 0) / 20;
  if (box.border !== dbox.border || box.padding !== dbox.padding) {
    textStyle.textBorder = box.border ?? 'none';
    if (box.padding && box.border) textStyle.textBorderPadding = box.padding;
  }
  if (spacing !== defaults.letterSpacingPt) textStyle.letterSpacing = Math.round(spacing * 100) / 100;
  // A run naming its own starting size keeps it, so it goes back as the file had it.
  const kernFrom = props.kernHalfPt ?? 0;
  if (kernsAt(props) !== defaults.kerning || kernFrom !== defaults.kernHalfPt) {
    textStyle.kerning = kernsAt(props);
    if (kernFrom) textStyle.kernFromPt = kernFrom / 2;
  }
  if ((props.emphasis || null) !== defaults.emphasis) textStyle.emphasis = props.emphasis || false;
  if (props.bidiEmbed) textStyle.bidiEmbed = props.bidiEmbed;
  // Where the run's East Asian layout is not its style's, it keeps both halves, an off one
  // only against a style's on; DOCX names one direction, which LibreOffice reads as 90° (probed).
  const ea = eastAsianState(props), dea = defaults.eastAsian;
  if (JSON.stringify(ea) !== JSON.stringify(dea)) {
    if (ea.combine || dea.combine) textStyle.textCombine = ea.combine ?? false;
    if (ea.vert || dea.vert) {
      textStyle.textRotation = ea.vert ? 90 : 0;
      if (ea.vert) textStyle.textRotationFit = ea.compress;
    }
  }
  if (ea.combine && props.combineId != null) textStyle.textCombineId = props.combineId;
  const animation = animationOf(props);
  if (animation !== defaults.animation) textStyle.textAnimation = animation ?? 'none';
  const rawBeyond = runRawBeyond(props.wordRaw, defaults.wordRaw);
  const raw = textStyle.fontFamily ? withThemeFonts(rawBeyond, props.wordRaw) : rawBeyond;
  if (raw) textStyle.docxRunRaw = raw;
  if (props.fitTwip) {
    textStyle.fitTextWidth = Math.round((props.fitTwip / 20) * 100) / 100;
    if (props.fitId != null) textStyle.fitTextId = props.fitId;
  }
  // Off is kept only where the style draws the effect; a run without one inherits it.
  if (!!props.outline !== defaults.outline) textStyle.outline = !!props.outline;
  if (!!props.shadow !== defaults.shadow) textStyle.shadow = !!props.shadow;
  const relief = props.relief && props.relief !== 'none' ? props.relief : null;
  if (relief !== defaults.relief) textStyle.relief = relief ?? 'none';
  if (!!props.hidden !== defaults.hidden) textStyle.hidden = !!props.hidden;
  for (const k of W14_KEYS) if (props[k] && JSON.stringify(props[k]) !== JSON.stringify(defaults.w14[k])) textStyle[k] = props[k];
  // An effect's off (utils/w14Effects.ts) only where the style draws it.
  for (const k of W14_OFFS) if (props[k] === false && defaults.w14[k]) textStyle[k] = false;
  if (props.lang && props.lang !== defaults.lang) textStyle.lang = props.lang;
  if (props.langEastAsia && props.langEastAsia !== defaults.langAsian) textStyle.langAsian = props.langEastAsia;

  if (Object.keys(textStyle).length) marks.push({ type: 'textStyle', attrs: textStyle });
  return marks;
}

// Word names a dozen underline styles; CSS draws four shapes, so each name maps to the
// one it looks like. 'single' is the default and needs no attr.
const UNDERLINE_STYLE: Record<string, LineStyle> = {
  double: 'double', wavyDouble: 'double',
  dotted: 'dotted', dottedHeavy: 'dotted', dotDash: 'dotted', dotDotDash: 'dotted',
  dash: 'dashed', dashedHeavy: 'dashed', dashLong: 'dashed', dashLongHeavy: 'dashed',
  dashDotHeavy: 'dashed', dashDotDotHeavy: 'dashed',
  wave: 'wavy', wavyHeavy: 'wavy',
};

// A w:u as the line it draws: its shape and colour, a heavy line as thick, words only.
function docxLine(props: RunProps): StyleLine {
  const v = props.underlineVal ?? '';
  return styleLine({ style: UNDERLINE_STYLE[v], color: hexColor(props.underlineColor),
    bold: v === 'thick' || v.endsWith('Heavy'), words: v === 'words' })!;
}

// The lines a style draws: a run drawing exactly that adds nothing, a different shape,
// colour or weight is the run's own.
function lineSig(props: RunProps): { underline: string | null; strike: string | null } {
  return {
    underline: props.underline ? JSON.stringify(docxLine(props)) : null,
    strike: props.strike ? (props.doubleStrike ? 'double' : '') : null,
  };
}

// ---- images -----------------------------------------------------------------
function loadImageDataUrl(path: string, ctx: Ctx): string | null {
  const cached = ctx.imageCache.get(path);
  if (cached) return cached;
  // A format the browser can't render may have been pre-decoded to PNG by the async pass.
  const converted = ctx.convertedImages.get(path);
  if (converted) { ctx.imageCache.set(path, converted); return converted; }
  const bytes = ctx.files[path];
  if (!bytes) return null;
  const url = imageDataUrl(bytes, path);
  if (!url) return null;
  ctx.imageCache.set(path, url);
  return url;
}

// The picture behind an a:blip, as a data URL. Candidate media: the primary blip plus
// any SVG alternative (Word 2016+ stores an svgBlip beside a raster fallback) — prefer
// whichever the browser can display.
function blipPaths(blip: Element, ctx: Ctx): string[] {
  const candidates: string[] = [];
  const pushEmbed = (id: string | null) => {
    const rel = id ? ctx.rels.get(id) : undefined;
    if (rel && !rel.external) candidates.push(resolvePart('word/', rel.target));
  };
  pushEmbed(blip.getAttributeNS(R, 'embed'));
  for (const sb of Array.from(blip.getElementsByTagName('*')))
    if (sb.localName === 'svgBlip') pushEmbed(sb.getAttributeNS(R, 'embed'));
  return candidates;
}

function blipSrc(blip: Element, ctx: Ctx): string | null {
  const candidates = blipPaths(blip, ctx);
  if (!candidates.length) return null;
  return loadImageDataUrl(candidates.find((p) => loadImageDataUrl(p, ctx)) ?? candidates[0], ctx);
}

// The primary picture's own bytes where it is shown converted or as a placeholder
// (`keptPictureOf`), so a save writes the file's picture back.
function keptPicture(attrs: Record<string, unknown>, path: string | undefined, ctx: Ctx): void {
  const original = path ? keptPictureOf(ctx.files[path], path, !!loadImageDataUrl(path, ctx)) : null;
  if (original) attrs.original = original;
}

// The address of a picture outside the file, by the first of its relationships that is external.
function keepLinked(attrs: Record<string, unknown>, ctx: Ctx, ...ids: (string | null | undefined)[]): void {
  const rel = ids.map((id) => (id ? ctx.rels.get(id) : undefined)).find((r) => r?.external);
  const linked = linkedPicture(rel?.target);
  if (linked) attrs.linked = linked;
}
const blipIds = (blip: Element) => [blip.getAttributeNS(R, 'link'), blip.getAttributeNS(R, 'embed')];

// A VML shape's link, where the editor would open it.
const shapeHref = (shape: Element | null | undefined): string | null => {
  const href = shape?.getAttribute('href');
  return href && isAllowedUri(href) ? href : null;
};

// Whether a drawing is of a kind the editor reads. Ink, a 3D model and the charts of
// Office 2016 (cx:chart) are not; Word saves a picture of each in the mc:Fallback.
function readsDrawing(drawing: Element): boolean {
  const data = Array.from(drawing.getElementsByTagNameNS(A, 'graphicData'))[0];
  return !data || data.getAttribute('uri') === DOCX_DIAGRAM_URI || Array.from(data.children).some((c) =>
    [DOCX_CHART_URI, PIC_NS, WPS, WPG, WPC].includes(c.namespaceURI ?? ''));
}

// A frame's link, DrawingML's a:hlinkClick on its docPr, rides the node as a link mark.
function convertDrawing(drawing: Element, ctx: Ctx): Node | Node[] | null {
  const node = drawingNode(drawing, ctx);
  const root = Array.from(drawing.children).find((c) => c.namespaceURI === WP);
  const click = root && nsChild(nsChild(root, WP, 'docPr'), A, 'hlinkClick');
  const rel = click ? ctx.rels.get(click.getAttributeNS(R, 'id') ?? '') : undefined;
  if (rel?.target && isAllowedUri(rel.target) && node && !Array.isArray(node) && (node.type === 'image' || node.type === 'textBox')) {
    node.marks = [...(node.marks ?? []).filter((m) => m.type !== 'link'), { type: 'link', attrs: { href: rel.target } }];
  }
  return node;
}

function drawingNode(drawing: Element, ctx: Ctx): Node | Node[] | null {
  // The drawing's own root, as a direct child: a text box holding a picture nests a
  // second drawing, and a subtree search finds *its* wp:inline first — the box, and
  // the caption in it, are then read as the bare picture.
  const root = Array.from(drawing.children).find(
    (c) => c.namespaceURI === WP && (c.localName === 'inline' || c.localName === 'anchor'),
  );
  if (!root) return null;
  const anchor = root.localName === 'anchor' ? root : undefined;
  // SmartArt shows as the drawing its file saved beside it, a group of shapes.
  // Its own content only: a text box may hold a diagram or a group in its text.
  const data = nsChild(nsChild(root, A, 'graphic'), A, 'graphicData');
  if (data?.getAttribute('uri') === DOCX_DIAGRAM_URI) return convertSmartArt(data, root, anchor, ctx);
  // A group or a drawing canvas holds shapes and pictures of its own, so it is read before either.
  const wgp = nsChild(data, WPG, 'wgp') ?? nsChild(data, WPC, 'wpc');
  if (wgp) return convertGroup(wgp, root, anchor, ctx);
  // A wordprocessingShape (text box / preset shape) has no blip — convert it first.
  const wsp = root.getElementsByTagNameNS(WPS, 'wsp')[0];
  if (wsp) return convertWpsShape(wsp, root, !!anchor, ctx);
  const extentEl = root.getElementsByTagNameNS(WP, 'extent')[0];
  const boxPx = {
    w: framePx(emuToPx(intAttr(extentEl, '', 'cx') ?? 0)),
    h: framePx(emuToPx(intAttr(extentEl, '', 'cy') ?? 0)),
  };
  const blip = drawing.getElementsByTagNameNS(A, 'blip')[0];
  if (!blip) {
    if (boxPx.w > 0 && boxPx.h > 0) {
      // A chart is drawn from its own part as a picture; anything else the editor
      // cannot draw still occupies its box, as a placeholder of that size.
      // The chart's parts ride the node, so a DOCX save writes the chart back.
      const part = chartPart(drawing, ctx);
      const object = part ? readDocxObject(ctx.files, part) : null;
      const xml = part && ctx.files[part] ? strFromU8(ctx.files[part]) : null;
      const drawn = xml ? chartDataUrl(xml, boxPx.w, boxPx.h, ctx.accents, (el) => drawingColor(el, ctx)) : null;
      const docPr = root.getElementsByTagNameNS(WP, 'docPr')[0];
      const alt = docPr?.getAttribute('descr') || docPr?.getAttribute('title') || 'Chart';
      if (drawn) {
        if (!object) ctx.warnings.add(WARN.chartsAsPictures);
        return frameNode(drawn, boxPx, alt, anchor, ctx, object, docxChartData(xml!, ctx.accents, (el) => drawingColor(el, ctx)));
      }
      ctx.warnings.add(WARN.chartsReplaced);
      return frameNode(placeholderImage('Chart', boxPx.w, boxPx.h), boxPx, 'Chart', anchor, ctx, object);
    }
    ctx.warnings.add(WARN.drawingsRemoved);
    return null;
  }
  let src = blipSrc(blip, ctx);
  if (!src) {
    const held = boxPx.w > 0 && boxPx.h > 0;
    ctx.warnings.add(held ? WARN.imagesPlaceholder : WARN.imagesSkipped);
    if (!held) return null;
    // Everything else the file says of the picture stays with the placeholder.
    src = placeholderImage('Image', boxPx.w, boxPx.h);
  }

  const attrs: Record<string, unknown> = { src };
  keptPicture(attrs, blipPaths(blip, ctx)[0], ctx);
  keepLinked(attrs, ctx, ...blipIds(blip));
  const extent = root.getElementsByTagNameNS(WP, 'extent')[0];
  const cx = intAttr(extent, '', 'cx');
  const cy = intAttr(extent, '', 'cy');
  if (cx) attrs.width = framePx(emuToPx(cx));
  if (cy) attrs.height = framePx(emuToPx(cy));
  const docPr = root.getElementsByTagNameNS(WP, 'docPr')[0];
  // Word's alt text field is descr; its title is only a short name beside it.
  const alt = docPr?.getAttribute('descr') || docPr?.getAttribute('title');
  if (alt) attrs.alt = alt;
  const xfrm = drawing.getElementsByTagNameNS(A, 'xfrm')[0];
  const rot = xfrm ? parseInt(xfrm.getAttribute('rot') ?? '', 10) : NaN;
  if (Number.isFinite(rot) && rot) attrs.rotation = ((Math.round(rot / 60000) % 360) + 360) % 360;
  if (xfrm?.getAttribute('flipH') === '1' || xfrm?.getAttribute('flipH') === 'true') attrs.flipH = true;
  if (xfrm?.getAttribute('flipV') === '1' || xfrm?.getAttribute('flipV') === 'true') attrs.flipV = true;
  const crop = srcRectCrop(drawing);
  if (crop) attrs.crop = crop;
  const mode = blipColorMode(blip);
  if (mode) attrs.colorMode = mode;
  const picSpPr = drawing.getElementsByTagNameNS(PIC_NS, 'spPr')[0] ?? null;
  pictureLookAttrs(attrs, blip, picSpPr, mode, ctx);
  keepDrawing(attrs, root, docPr ?? null, { blipFill: blip.parentElement, spPr: picSpPr }, ctx);

  if (anchor) {
    setAnchorAttrs(attrs, anchor, ctx);
  } else {
    fitInlineImage(attrs, Math.floor(cmToPx(ctx.contentWidthCm)));
  }
  return { type: 'image', attrs };
}

// a:srcRect in thousandths of a percent; a negative side pads instead, which is not kept.
function srcRectCrop(pic: Element): Crop | null {
  const rect = pic.getElementsByTagNameNS(A, 'srcRect')[0];
  const side = (k: string) => Math.max(0, intAttr(rect ?? null, '', k) ?? 0) / 100000;
  return rect ? cropOf({ l: side('l'), t: side('t'), r: side('r'), b: side('b') }) : null;
}

// A floating picture's wrap and place, from its wp:anchor.
function setAnchorAttrs(attrs: Record<string, unknown>, anchor: Element, ctx: Ctx): void {
  const { wrap, offsetCm, offsetYCm, fromPage, fromBody, alignH, distCm, alignXCm } = anchorWrap(anchor, ctx, attrs);
  attrs.wrap = wrap;
  if ((offsetCm ?? alignXCm) != null) attrs.wrapOffset = offsetCm ?? alignXCm;
  if (offsetYCm != null) attrs.wrapOffsetY = offsetYCm;
  if (fromPage) attrs.wrapFromPage = true;
  if (fromBody) attrs.wrapFromBody = true;
  if (distCm != null) attrs.wrapDist = distCm;
  if (alignH && wrap === 'topBottom') attrs.wrapAlign = alignH;
  keepAlign(attrs, alignWords(anchor), wrap === 'topBottom' ? 'center' : 'left', textWidthOf(attrs, ctx));
  keepSheetX(attrs, anchor, ctx);
  if (wrap === 'through') attrs.inFront = anchor.getAttribute('behindDoc') !== '1';
  const rank = stackRank(anchor, null, 'relativeHeight');
  if (rank) attrs.zIndex = rank;
  markFooterTop(attrs, anchor, ctx);
}

// A footer frame offset below the bottom margin's top, whichever paragraph anchors it.
function markFooterTop(attrs: Record<string, unknown>, anchor: Element, ctx: Ctx): void {
  const posV = anchor.getElementsByTagNameNS(WP, 'positionV')[0];
  if (ctx.footerTop && posV?.getAttribute('relativeFrom') === 'bottomMargin'
    && !posV.getElementsByTagNameNS(WP, 'align')[0]) ctx.footerTop.add(attrs);
}

// The frames `markFooterTop` found lead the footer's first paragraph, the footer's top
// (probed: LibreOffice counts their offset from there, not from their own paragraph).
function atFooterTop(blocks: Node[], frames: Set<Record<string, unknown>>): void {
  const first = blocks[0];
  if (!first || (first.type !== 'paragraph' && first.type !== 'heading')) return;
  const moved: Node[] = [];
  for (const block of blocks.slice(1)) {
    if ((block.type !== 'paragraph' && block.type !== 'heading') || !block.content) continue;
    block.content = block.content.filter((n) => !(n.attrs && frames.has(n.attrs) && moved.push(n)));
  }
  if (moved.length) first.content = [...moved, ...(first.content ?? [])];
}

// The blip's colour effect as a colour mode: Word's grayscale and black-and-white, and
// its washout, which both word processors write as this a:lum pair (probed).
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';

// The media part a relationship names, whole, for a kept slot (utils/docxDrawing.ts).
function drawingPath(id: string, ctx: Ctx): string {
  const rel = ctx.rels.get(id);
  return rel && !rel.external ? resolvePart('word/', rel.target) : '';
}
function drawingPart(id: string, ctx: Ctx): DrawingPart | null {
  const path = drawingPath(id, ctx);
  const bytes = ctx.files[path];
  if (!bytes) return null;
  const types = ctx.files['[Content_Types].xml'] ? strFromU8(ctx.files['[Content_Types].xml']) : '';
  const hd = /\.wdp$/i.test(path);
  return { path, type: contentTypeOf(types, path) || (hd ? 'image/vnd.ms-photo' : 'image/png'), data: bytesToBase64(bytes),
    rel: hd ? 'http://schemas.microsoft.com/office/2007/relationships/hdphoto' : `${R}/image` };
}

// What of a drawing's properties the attributes do not say (utils/docxDrawing.ts): `frame`
// its wp:inline or wp:anchor, null in a group, whose member `names` holds the name instead.
function keepDrawing(attrs: Record<string, unknown>, frame: Element | null, names: Element | null, own: { blipFill?: Element | null; spPr: Element | null; bodyPr?: Element | null; style?: Element | null }, ctx: Ctx): void {
  const keep = new DrawingCollector({ scheme: (n) => ctx.themeColors.get(n), part: (id) => drawingPart(id, ctx) });
  const { blipFill, spPr, bodyPr, style } = own;
  const name = names?.getAttribute('name') ?? '';
  // Not the names this export gives, nor one that only repeats the alt text.
  if (name && name !== attrs.alt && !/^(?:(?:TextBox|Group)\d+|(?:Picture|Chart|Shape) \d+)$/.test(name)) keep.name = name;
  const picture = blipFill !== undefined;
  if (frame) {
    if (/^(1|true)$/.test(names?.getAttribute('hidden') ?? '')) keep.keepAttrs('hidden', 'wp:docPr', { hidden: '1' });
    const title = names?.getAttribute('title');
    if (title && title !== attrs.alt) keep.keepAttrs('title', 'wp:docPr', { title });
    keep.keep('docExt', [nsChild(names, A, 'extLst')]);
    if (frame.localName === 'anchor') {
      for (const [k, news] of Object.entries(ANCHOR_FLAGS)) {
        const v = frame.getAttribute(k) ?? '';
        // A band is written without overlap as it is.
        if (news.test(v) && (k !== 'allowOverlap' || !nsChild(frame, WP, 'wrapTopAndBottom'))) keep.keepAttrs(k, 'wp:anchor', { [k]: v });
      }
      keep.keep('wrap', [nsChild(frame, WP, 'wrapTight') ?? nsChild(frame, WP, 'wrapThrough')]);
      for (const [slot, el] of [['relW', 'sizeRelH'], ['relH', 'sizeRelV']]) {
        const size = Array.from(frame.children).find((c) => c.localName === el);
        if (size && Number(size.textContent?.trim()) > 0) keep.keep(slot, [size]);
      }
    }
  }
  const attrsOf = (el: Element | null, ...ks: string[]) => ks.some((k) => el?.hasAttribute(k));
  if (blipFill) {
    const locks = blipFill.parentElement?.getElementsByTagNameNS(A, 'picLocks')[0];
    // The two every picture is written with are no news.
    if (Array.from(locks?.attributes ?? []).some((a) => !/^noChange(Aspect|Arrowheads)$/.test(a.name) && /^(1|true)$/.test(a.value))) keep.keep('locks', [locks]);
    const blip = nsChild(blipFill, A, 'blip');
    const effects = Array.from(blip?.children ?? []);
    // An SVG or an artistic effect is an extension; three plain effects have attributes.
    if (effects.some((e) => !['grayscl', 'lum', 'alphaModFix', 'biLevel'].includes(e.localName) || (e.localName === 'biLevel' && e.getAttribute('thresh') !== '50000'))) {
      const plain = effects.filter((e) => e.localName !== 'extLst');
      if (!keep.keep('blip', effects) && plain.some((e) => !['grayscl', 'lum', 'alphaModFix'].includes(e.localName))) keep.keep('blip', plain);
    }
    const duotone = Array.from(nsChild(blip, A, 'duotone')?.children ?? []).map((c) => elementColor(c, ctx));
    if (duotone.length === 2 && duotone.every(Boolean)) keep.look.duotone = duotone as [string, string];
    const src = nsChild(blipFill, A, 'srcRect'), stretch = nsChild(blipFill, A, 'stretch'), tile = nsChild(blipFill, A, 'tile');
    const negative = Array.from(src?.attributes ?? []).some((a) => Number(a.value) < 0);
    if (tile || negative || nsChild(stretch, A, 'fillRect')?.attributes.length) keep.keep('place', [src, stretch ?? tile]);
  }
  const prst = nsChild(spPr, A, 'prstGeom'), geom = prst ?? nsChild(spPr, A, 'custGeom');
  if (picture && geom && prst?.getAttribute('prst') !== 'rect' && keep.keep('geom', [geom])) {
    const ext = nsChild(nsChild(spPr, A, 'xfrm'), A, 'ext');
    const [w, h] = [intAttr(ext, '', 'cx') || 1, intAttr(ext, '', 'cy') || 1];
    const preset = prst ? presetOf(prst, prst.getAttribute('prst') ?? '', null) : null;
    const path = preset ? presetGeometry(preset, w, h).path : custGeomOutline(spPr, w, h).path;
    if (path) Object.assign(keep.look, { path, ...(preset ? { preset } : {}) });
  }
  const fill = Array.from(spPr?.children ?? []).find((c) => c.namespaceURI === A && FILLS.includes(c.localName));
  const alphas = new Set(Array.from(fill?.getElementsByTagNameNS(A, 'gs') ?? [], (g) => colorAlpha(g) ?? 1));
  if (fill && (['pattFill', 'blipFill'].includes(fill.localName) || (picture && ['solidFill', 'gradFill'].includes(fill.localName))
    || (fill.localName === 'gradFill' && (!!nsChild(fill, A, 'path') || alphas.size > 1))) && keep.keep('fill', [fill])) {
    // One tile of a texture: the picture's own size at the scale the fill sets.
    const tile = nsChild(fill, A, 'tile'), path = tile && drawingPath(nsChild(fill, A, 'blip')?.getAttributeNS(R, 'embed') ?? '', ctx);
    const cm = path && ctx.files[path] ? imageSizeCm(ctx.files[path]) : null;
    if (cm) keep.look = { ...keep.look, tile: [cm.w * (intAttr(tile ?? null, '', 'sx') ?? 100000), cm.h * (intAttr(tile ?? null, '', 'sy') ?? 100000)].map((v) => Math.round((v * 96) / 2540) / 100) as [number, number] };
  }
  const ln = nsChild(spPr, A, 'ln');
  const plainHead = (n: string) => { const h = nsChild(ln, A, n), t = h?.getAttribute('type') ?? 'none'; return t === 'none' || (t === 'triangle' && !attrsOf(h, 'w', 'len')); };
  const dash = nsChild(ln, A, 'prstDash')?.getAttribute('val');
  if (ln && !nsChild(ln, A, 'noFill') && (/^(rnd|sq)$/.test(ln.getAttribute('cap') ?? '') || /^(?!sng$)./.test(ln.getAttribute('cmpd') ?? '') || ln.getAttribute('algn') === 'in'
    || Array.from(ln.children).some((c) => ['gradFill', 'pattFill', 'custDash', 'round', 'bevel'].includes(c.localName))
    || (!!dash && !['solid', 'sysDot', 'dash', 'dashDot'].includes(dash)) || !plainHead('headEnd') || !plainHead('tailEnd'))) keep.keep('ln', [ln]);
  const effects = nsChild(spPr, A, 'effectLst') ?? nsChild(spPr, A, 'effectDag');
  const cast = nsChild(effects, A, 'outerShdw');
  const child = (n: string) => nsChild(effects, A, n);
  if (effects && (effects.localName === 'effectDag' || Array.from(effects.children).some((c) => c !== cast)
    || (cast && (attrsOf(cast, 'sx', 'sy', 'kx', 'ky') || !/^(tl)?$/.test(cast.getAttribute('algn') ?? '') || !/^(0|false)$/.test(cast.getAttribute('rotWithShape') ?? '0'))))
    && keep.keep('effect', [effects])) {
    const soft = emuToPx(intAttr(child('softEdge'), '', 'rad') ?? 0), r = emuToPx(intAttr(child('glow'), '', 'rad') ?? 0);
    const color = r ? drawingColor(child('glow'), ctx) : undefined;
    if (soft) keep.look = { ...keep.look, soft };
    if (color) keep.look = { ...keep.look, glow: { r, color, opacity: colorAlpha(child('glow')) ?? 1 } };
    const room = frame && nsChild(frame, WP, 'effectExtent');
    if (room && Array.from(room.attributes).some((a) => Number(a.value) > 0)) keep.keep('effectExtent', [room]);
  }
  keep.keep('three', [nsChild(spPr, A, 'scene3d'), nsChild(spPr, A, 'sp3d')]);
  if (bodyPr) {
    // Values the export writes on its own are no news.
    const usual: Record<string, RegExp> = { rot: /^0$/, wrap: /^square$/, vert: /^(horz|vert|vert270)$/, anchor: /^(t|ctr|b)$/, numCol: /^1$/, spcCol: /^0$/, vertOverflow: /^overflow$/, horzOverflow: /^overflow$/ };
    for (const k of ['numCol', 'spcCol', 'rtlCol', 'upright', 'anchorCtr', 'forceAA', 'spcFirstLastPara', 'vertOverflow', 'horzOverflow', 'rot', 'wrap', 'vert', 'anchor']) {
      const v = bodyPr.getAttribute(k);
      if (v && !(usual[k] ?? /^(0|false)$/).test(v)) keep.keepAttrs(`body@${k}`, 'a:bodyPr', { [k]: v });
    }
    const covered = innerStrokeCm(attrs) * WORD_STROKE_SHARE;
    const [l, r] = ['lIns', 'rIns'].map((k) => intAttr(bodyPr, '', k) ?? 91440);
    if (l !== r || r / 360000 < covered) keep.keepAttrs('body@rIns', 'a:bodyPr', { rIns: String(r) });
    // An inset the stroke covers is a ring of none, which cannot say how far it reached.
    for (const [k, dflt] of [['lIns', 91440], ['tIns', 45720], ['bIns', 45720]] as const) {
      const v = intAttr(bodyPr, '', k) ?? dflt;
      if (v / 360000 < covered) keep.keepAttrs(`body@${k}`, 'a:bodyPr', { [k]: String(v) });
    }
    const warp = nsChild(bodyPr, A, 'prstTxWarp');
    if (nsChild(warp, A, 'avLst')?.children.length) keep.keep('bodyWarp', [warp]);
    // A box that grows but keeps its extent as its least height (dropFittedHeight) says so again.
    const least = !attrs.fixedHeight && (!frame || attrs.shapeKind || attrs.shapePath || attrs.rotation || attrs.textVertical || attrs.textWarp);
    keep.keep('bodyFit', [nsChild(bodyPr, A, 'normAutofit') ?? (least ? nsChild(bodyPr, A, 'spAutoFit') : null)]);
    keep.keep('bodyKids', [nsChild(bodyPr, A, 'scene3d'), nsChild(bodyPr, A, 'sp3d') ?? nsChild(bodyPr, A, 'flatTx')]);
  }
  const refOf = (n: string) => { const el = nsChild(style ?? null, A, n); return Number(el?.getAttribute('idx')) > 0 ? el : null; };
  const links = (slot: string, ...holders: (Element | null | undefined)[]) => keep.keepLinks(slot, holders, (h) => drawingColor(h, ctx));
  if (!picture) links('fillClr', ...(fill ? [nsChild(fill.parentElement, A, 'solidFill'), ...Array.from(nsChild(nsChild(fill.parentElement, A, 'gradFill'), A, 'gsLst')?.children ?? [])] : [refOf('fillRef')]));
  links('lineClr', nsChild(ln, A, 'solidFill') ?? refOf('lnRef'));
  links('castClr', cast);
  const refs = ['lnRef', 'fillRef', 'effectRef', 'fontRef'].map((n) => nsChild(style ?? null, A, n));
  if (refs.every(Boolean) && keep.keep('refs', refs) && !fill && refOf('fillRef')) keep.keep('refFill', [refOf('fillRef')]);
  const raw = keep.value();
  if (raw) attrs.docxDrawing = raw;
}

// A picture's outline (pic:spPr's a:ln, 0.75pt where it names no width), cast shadow,
// see-through share (a:alphaModFix) and levels (a:lum, else Word 2010's brightnessContrast).
function pictureLookAttrs(attrs: Record<string, unknown>, blip: Element | null, spPr: Element | null, mode: ColorMode | null, ctx: Ctx): void {
  const ln = nsChild(spPr, A, 'ln');
  const color = ln && !nsChild(ln, A, 'noFill') ? drawingColor(nsChild(ln, A, 'solidFill'), ctx) : undefined;
  const border = color ? asPictureBorder({ widthPt: (intAttr(ln, '', 'w') ?? 9525) / 12700, color, dash: dashFromName(nsChild(ln, A, 'prstDash')?.getAttribute('val')) }) : null;
  if (border) attrs.border = border;
  const shadow = drawingShadow(nsChild(nsChild(spPr, A, 'effectLst'), A, 'outerShdw'), ctx);
  if (shadow) attrs.shadow = shadow;
  if (!blip) return;
  const amt = intAttr(nsChild(blip, A, 'alphaModFix'), '', 'amt');
  const opacity = amt == null ? null : asPictureOpacity(amt / 100000);
  if (opacity != null) attrs.opacity = opacity;
  const lum = mode === 'watermark' ? null : nsChild(blip, A, 'lum')
    ?? Array.from(blip.getElementsByTagName('*')).find((el) => el.localName === 'brightnessContrast') ?? null;
  const level = (k: string) => asLevel((intAttr(lum, '', k) ?? 0) / 1000);
  if (level('bright')) attrs.brightness = level('bright');
  if (level('contrast')) attrs.contrast = level('contrast');
}

function blipColorMode(blip: Element): ColorMode | null {
  if (nsChild(blip, A, 'grayscl')) return 'greyscale';
  if (nsChild(blip, A, 'biLevel')) return 'mono';
  const lum = nsChild(blip, A, 'lum');
  return lum && lum.getAttribute('bright') === '70000' && lum.getAttribute('contrast') === '-70000' ? 'watermark' : null;
}

// The same three on a VML v:imagedata. A washout is gain 0.3 over black level 0.35 —
// fractions written as 65536ths with an `f` suffix.
function vmlColorMode(data: Element): ColorMode | null {
  const on = (name: string) => /^(t|true)$/.test(data.getAttribute(name) ?? '');
  if (on('grayscale')) return 'greyscale';
  if (on('bilevel')) return 'mono';
  const frac = (name: string) => {
    const v = data.getAttribute(name) ?? '';
    return v.endsWith('f') ? parseFloat(v) / 65536 : parseFloat(v);
  };
  return Math.abs(frac('gain') - 0.3) < 0.01 && Math.abs(frac('blacklevel') - 0.35) < 0.01 ? 'watermark' : null;
}

type GroupLeaf = { el: Element; x: number; y: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean; fill: Element | null };
const FILLS = ['solidFill', 'noFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'];

// A group's (wpg:wgp, wpg:grpSp) shapes and pictures in the space its own a:xfrm sits in, in
// EMU: out of its child space (chOff/chExt), then mirrored and turned about its centre, as
// DrawingML transforms a group; a nested group's come out through both. `fill` is what a:grpFill takes.
function groupLeaves(group: Element, outerFill: Element | null): GroupLeaf[] {
  const spPr = nsChild(group, WPG, 'grpSpPr');
  const xfrm = nsChild(spPr, A, 'xfrm');
  const n = (name: string, axis: string) => intAttr(nsChild(xfrm, A, name), '', axis);
  const [ox, oy] = [n('off', 'x') ?? 0, n('off', 'y') ?? 0];
  const [ex, ey] = [n('ext', 'cx') ?? 0, n('ext', 'cy') ?? 0];
  const scale = (child: number | null, ext: number) => (child ?? 0) > 0 ? (ext || child!) / child! : 1;
  const [sx, sy] = [scale(n('chExt', 'cx'), ex), scale(n('chExt', 'cy'), ey)];
  const [flipH, flipV] = [xfrm?.getAttribute('flipH') === '1', xfrm?.getAttribute('flipV') === '1'];
  const turn = ((intAttr(xfrm, '', 'rot') ?? 0) / 60000) * (Math.PI / 180);
  const own = Array.from(spPr?.children ?? []).find((c) => c.namespaceURI === A && FILLS.includes(c.localName));
  const fill = own && own.localName !== 'grpFill' ? own : outerFill;
  const out: GroupLeaf[] = [];
  for (const child of Array.from(group.children)) {
    // Ink in a group or canvas comes beside a picture of it.
    const fallback = child.namespaceURI === MC ? Array.from(child.children).find((c) => c.localName === 'Fallback') : null;
    const kid = fallback?.children[0] ?? child;
    let leaves: GroupLeaf[];
    if (kid.namespaceURI === WPG && (kid.localName === 'grpSp' || kid.localName === 'wgp')) leaves = groupLeaves(kid, fill);
    else if (kid.localName === 'pic' || (kid.namespaceURI === WPS && kid.localName === 'wsp') || kid.localName === 'graphicFrame') {
      // A graphic frame (a chart) places itself by its own wpg:xfrm.
      const x = (kid.localName === 'graphicFrame' ? nsChild(kid, WPG, 'xfrm') : kid.getElementsByTagNameNS(A, 'xfrm')[0]) ?? null;
      const at = (name: string, axis: string) => intAttr(nsChild(x, A, name), '', axis) ?? 0;
      leaves = [{ el: kid, x: at('off', 'x'), y: at('off', 'y'), w: at('ext', 'cx'), h: at('ext', 'cy'),
        rot: (intAttr(x, '', 'rot') ?? 0) / 60000, flipH: x?.getAttribute('flipH') === '1', flipV: x?.getAttribute('flipV') === '1', fill }];
    } else continue;
    for (const l of leaves) {
      const [w, h] = [l.w * sx, l.h * sy];
      let cx = ox + (l.x - (n('chOff', 'x') ?? 0)) * sx + w / 2 - (ox + ex / 2);
      let cy = oy + (l.y - (n('chOff', 'y') ?? 0)) * sy + h / 2 - (oy + ey / 2);
      if (flipH) cx = -cx;
      if (flipV) cy = -cy;
      [cx, cy] = [cx * Math.cos(turn) - cy * Math.sin(turn), cx * Math.sin(turn) + cy * Math.cos(turn)];
      // A mirror turns the member's own rotation the other way.
      const rot = (flipH !== flipV ? -l.rot : l.rot) + (turn * 180) / Math.PI;
      out.push({ ...l, x: ox + ex / 2 + cx - w / 2, y: oy + ey / 2 + cy - h / 2, w, h, rot,
        flipH: l.flipH !== flipH, flipV: l.flipV !== flipV });
    }
  }
  return out;
}

// A copy of a group member whose own xfrm and a:grpFill state what the group made of them,
// so the shape reader takes rotation, mirroring and fill as for a shape of its own.
function placedMember(l: GroupLeaf): Element {
  const el = l.el.cloneNode(true) as Element;
  const xfrm = el.getElementsByTagNameNS(A, 'xfrm')[0];
  const rot = Math.round((((l.rot % 360) + 360) % 360) * 60000);
  const set = (k: string, v: string | null) => v ? xfrm?.setAttribute(k, v) : xfrm?.removeAttribute(k);
  set('rot', rot ? String(rot) : null);
  set('flipH', l.flipH ? '1' : null);
  set('flipV', l.flipV ? '1' : null);
  const grpFill = Array.from(el.getElementsByTagNameNS(A, 'grpFill'))[0];
  grpFill?.parentNode?.replaceChild(l.fill?.cloneNode(true) ?? el.ownerDocument.createElementNS(A, 'a:noFill'), grpFill);
  return el;
}

// A drawing group (wpg:wgp) or canvas (wpc:wpc, as large as its frame): each member at the
// place groupLeaves gives it, in one group node.
function convertGroup(wgp: Element, root: Element, anchor: Element | undefined, ctx: Ctx): Node[] {
  const xfrm = nsChild(nsChild(wgp, WPG, 'grpSpPr'), A, 'xfrm');
  const origin = (axis: string) => intAttr(nsChild(xfrm, A, 'off'), '', axis) ?? 0;
  const size = (axis: 'cx' | 'cy') => framePx(emuToPx(intAttr(wgp.localName === 'wpc' ? nsChild(root, WP, 'extent') : nsChild(xfrm, A, 'ext'), '', axis) ?? 0));
  const members: GroupMember[] = [];
  for (const leaf of groupLeaves(wgp, null)) {
    const kid = placedMember(leaf);
    const box = { x: emuToPx(leaf.x - origin('x')), y: emuToPx(leaf.y - origin('y')), w: framePx(emuToPx(leaf.w)), h: framePx(emuToPx(leaf.h)) };
    let node: Node | null;
    if (kid.localName === 'graphicFrame') {
      // A chart in the group, read as one on its own (convertDrawing).
      const part = chartPart(kid, ctx);
      const object = part ? readDocxObject(ctx.files, part) : null;
      const xml = part && ctx.files[part] ? strFromU8(ctx.files[part]) : null;
      const drawn = xml && box.w && box.h ? chartDataUrl(xml, box.w, box.h, ctx.accents, (el) => drawingColor(el, ctx)) : null;
      if (!drawn) ctx.warnings.add(WARN.chartsReplaced);
      const alt = nsChild(kid, WPG, 'cNvPr')?.getAttribute('descr') || 'Chart';
      node = drawn ? frameNode(drawn, box, alt, anchor, ctx, object, docxChartData(xml!, ctx.accents, (el) => drawingColor(el, ctx)))
        : box.w && box.h ? frameNode(placeholderImage('Chart', box.w, box.h), box, alt, anchor, ctx, object) : null;
    } else if (kid.localName === 'pic') {
      const blip = kid.getElementsByTagNameNS(A, 'blip')[0];
      const src = blip ? blipSrc(blip, ctx) : null;
      // One that cannot be drawn is a placeholder of its size, as a picture on its own is.
      if (!src) ctx.warnings.add(box.w && box.h ? WARN.imagesPlaceholder : WARN.imagesSkipped);
      node = src || (box.w && box.h) ? frameNode(src ?? placeholderImage('Image', box.w, box.h), box, kid.getElementsByTagNameNS(PIC_NS, 'cNvPr')[0]?.getAttribute('descr') ?? '', anchor, ctx) : null;
      if (node && blip) {
        keptPicture(node.attrs!, blipPaths(blip, ctx)[0], ctx);
        keepLinked(node.attrs!, ctx, ...blipIds(blip));
      }
      const crop = srcRectCrop(kid);
      if (node) node.attrs = { ...node.attrs, ...(crop ? { crop } : {}), ...(leaf.flipH ? { flipH: true } : {}), ...(leaf.flipV ? { flipV: true } : {}) };
      const mode = blip && blipColorMode(blip);
      if (node && mode) node.attrs = { ...node.attrs, colorMode: mode };
      if (node) {
        const look: Record<string, unknown> = {};
        pictureLookAttrs(look, blip ?? null, kid.getElementsByTagNameNS(PIC_NS, 'spPr')[0] ?? null, mode ?? null, ctx);
        node.attrs = { ...node.attrs, ...look };
        if (blip) keepDrawing(node.attrs, null, kid.getElementsByTagNameNS(PIC_NS, 'cNvPr')[0] ?? null, { blipFill: blip.parentElement, spPr: kid.getElementsByTagNameNS(PIC_NS, 'spPr')[0] ?? null }, ctx);
      }
      const rot = Math.round(((leaf.rot % 360) + 360) % 360);
      if (node && rot) node.attrs = { ...node.attrs, rotation: rot };
    } else {
      node = convertWpsShape(kid, root, !!anchor, ctx, box);
    }
    if (node) members.push({ node, box });
  }
  return stackGroup(members, { w: size('cx'), h: size('cy') }, anchor, ctx);
}

type GroupMember = { node: Node; box: { x: number; y: number; w: number; h: number } };

// A SmartArt diagram: the shapes of its drawing part (`dsp:drawing`, placed in the
// diagram's frame) as a group, which keeps the diagram's own parts for a DOCX save.
// Without that drawing it is a placeholder of its size.
const DSP = 'http://schemas.microsoft.com/office/drawing/2008/diagram';
function convertSmartArt(data: Element, root: Element, anchor: Element | undefined, ctx: Ctx): Node | Node[] | null {
  const extent = root.getElementsByTagNameNS(WP, 'extent')[0];
  const size = { w: framePx(emuToPx(intAttr(extent, '', 'cx') ?? 0)), h: framePx(emuToPx(intAttr(extent, '', 'cy') ?? 0)) };
  const ids = data.getElementsByTagNameNS(DOCX_DIAGRAM_URI, 'relIds')[0];
  const partOf = (id: string | null | undefined) => {
    const rel = id ? ctx.rels.get(id) : undefined;
    return rel && !rel.external ? resolvePart('word/', rel.target) : null;
  };
  const roots = ['dm', 'lo', 'qs', 'cs'].map((k) => partOf(ids?.getAttributeNS(R, k)));
  const dataXml = roots[0] && ctx.files[roots[0]] ? strFromU8(ctx.files[roots[0]]) : '';
  const drawing = partOf(/<(?:\w+:)?dataModelExt\b[^>]*\brelId="([^"]+)"/.exec(dataXml)?.[1]);
  let tree: Element | null = null;
  try { tree = drawing && ctx.files[drawing] ? parseXml(strFromU8(ctx.files[drawing])).getElementsByTagNameNS(DSP, 'spTree')[0] ?? null : null; } catch { tree = null; }
  const members: GroupMember[] = [];
  for (const sp of tree ? Array.from(tree.getElementsByTagNameNS(DSP, 'sp')) : []) {
    const xfrm = nsChild(nsChild(sp, DSP, 'spPr'), A, 'xfrm');
    const off = nsChild(xfrm, A, 'off'), ext = nsChild(xfrm, A, 'ext');
    const box = { x: emuToPx(intAttr(off, '', 'x') ?? 0), y: emuToPx(intAttr(off, '', 'y') ?? 0),
      w: framePx(emuToPx(intAttr(ext, '', 'cx') ?? 0)), h: framePx(emuToPx(intAttr(ext, '', 'cy') ?? 0)) };
    const node = box.w || box.h ? convertWpsShape(wspFromDsp(sp, ctx), root, !!anchor, ctx, box) : null;
    if (node) members.push({ node, box });
  }
  if (!members.length || !size.w || !size.h) {
    ctx.warnings.add(WARN.smartArtReplaced);
    return size.w && size.h ? frameNode(placeholderImage('SmartArt', size.w, size.h), size, 'SmartArt', anchor, ctx) : null;
  }
  const out = stackGroup(members, size, anchor, ctx);
  const group = out[0];
  if (group?.type === 'frameGroup' && roots.every(Boolean)) {
    const object = readDocxDiagram(ctx.files, [...(roots as string[]), ...(drawing ? [drawing] : [])], smartArtSig(group as never));
    if (object) group.attrs = { ...group.attrs, object };
  }
  return out;
}

// A drawing part's shape as the wps:wsp its properties make, its DrawingML text turned
// into WordprocessingML paragraphs: alignment, size, weight, slant, colour and font.
function wspFromDsp(sp: Element, ctx: Ctx): Element {
  const ser = new XMLSerializer();
  const inner = (el: Element | null) => (el ? Array.from(el.childNodes, (n) => ser.serializeToString(n)).join('') : '');
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const spPr = nsChild(sp, DSP, 'spPr'), style = nsChild(sp, DSP, 'style'), tx = nsChild(sp, DSP, 'txBody');
  const bodyPr = nsChild(tx, A, 'bodyPr');
  const fontColor = drawingColor(nsChild(style, A, 'fontRef'), ctx);
  const JC: Record<string, string> = { ctr: 'center', r: 'right', just: 'both', dist: 'distribute' };
  const paras = Array.from(tx?.children ?? []).filter((c) => c.namespaceURI === A && c.localName === 'p').map((p) => {
    const algn = nsChild(p, A, 'pPr')?.getAttribute('algn') ?? '';
    const runs = Array.from(p.children).map((r) => {
      if (r.namespaceURI !== A) return '';
      if (r.localName === 'br') return '<w:r><w:br/></w:r>';
      if (r.localName !== 'r' && r.localName !== 'fld') return '';
      const rPr = nsChild(r, A, 'rPr');
      const sz = intAttr(rPr, '', 'sz');
      const color = drawingColor(nsChild(rPr, A, 'solidFill'), ctx) ?? fontColor;
      const face = nsChild(rPr, A, 'latin')?.getAttribute('typeface');
      const props = (face && !face.startsWith('+') ? `<w:rFonts w:ascii="${esc(face)}" w:hAnsi="${esc(face)}"/>` : '')
        + (rPr?.getAttribute('b') === '1' ? '<w:b/>' : '') + (rPr?.getAttribute('i') === '1' ? '<w:i/>' : '')
        + (color ? `<w:color w:val="${color.replace('#', '')}"/>` : '') + (sz ? `<w:sz w:val="${Math.round(sz / 50)}"/>` : '');
      return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(nsChild(r, A, 't')?.textContent ?? '')}</w:t></w:r>`;
    }).join('');
    return `<w:p>${JC[algn] ? `<w:pPr><w:jc w:val="${JC[algn]}"/></w:pPr>` : ''}${runs}</w:p>`;
  }).join('');
  const attrs = Array.from(bodyPr?.attributes ?? [], (a) => ` ${a.name}="${esc(a.value)}"`).join('');
  return parseXml(`<wps:wsp xmlns:wps="${WPS}" xmlns:a="${A}" xmlns:w="${W}"><wps:spPr>${inner(spPr)}</wps:spPr>`
    + (style ? `<wps:style>${inner(style)}</wps:style>` : '')
    + (paras ? `<wps:txbx><w:txbxContent>${paras}</w:txbxContent></wps:txbx>` : '')
    + `<wps:bodyPr${attrs}>${inner(bodyPr)}</wps:bodyPr></wps:wsp>`).documentElement;
}

// A group's members (px, from the group's corner) as one group node (utils/frameGroups.ts):
// an anchored group's anchor places its box, an in-line one sits in the line.
function stackGroup(members: GroupMember[], size: { w: number; h: number }, anchor: Element | undefined, ctx: Ctx): Node[] {
  // A group holds pictures and boxes; anything else follows it on its own.
  const kept = members.filter(({ node }) => node.type === 'image' || node.type === 'textBox');
  const others = members.filter((m) => !kept.includes(m)).map((m) => m.node);
  if (!kept.length) {
    if (!others.length) ctx.warnings.add(WARN.drawingsRemoved);
    return others;
  }
  const whole = { x: 0, y: 0, ...size };
  const place: Record<string, unknown> = anchor ? { ...frameNode(SPACER_IMAGE, whole, '', anchor, ctx).attrs } : { width: size.w, height: size.h };
  const inFront = anchor?.getAttribute('behindDoc') !== '1';
  const group = groupJson(place, kept.map(({ node, box }) =>
    memberJson({ ...node, attrs: { ...node.attrs, width: box.w, height: box.h } }, box.x / PX_PER_CM, box.y / PX_PER_CM, inFront)));
  return [group as Node, ...others];
}


// theme1.xml's colour scheme by slot name, plus the text/background aliases Word's
// default mapping gives them (a shape names `tx2`, the scheme declares `dk2`). A slot
// defined as a system colour keeps the value the producer last resolved it to.
function themeColors(theme: Document | null): Map<string, string> {
  const scheme = theme?.getElementsByTagNameNS(A, 'clrScheme')[0];
  const out = new Map<string, string>();
  for (const el of Array.from(scheme?.children ?? [])) {
    const val = el.getElementsByTagNameNS(A, 'srgbClr')[0]?.getAttribute('val')
      ?? el.getElementsByTagNameNS(A, 'sysClr')[0]?.getAttribute('lastClr');
    const hex = hexColor(val);
    if (hex) out.set(el.localName, hex);
  }
  for (const [alias, slot] of [['tx1', 'dk1'], ['bg1', 'lt1'], ['tx2', 'dk2'], ['bg2', 'lt2'],
    ['text1', 'dk1'], ['background1', 'lt1'], ['text2', 'dk2'], ['background2', 'lt2']] as const) {
    const v = hexColor(docTheme?.slot(alias)) ?? out.get(slot);
    if (v) out.set(alias, v);
  }
  return out;
}

// A DrawingML colour holder (<a:solidFill>, <a:ln>'s fill): its sRGB value, or the theme
// slot it names, shifted by the modifiers Word writes for "accent1, lighter 40%".
// The same in w14's namespace, whose attributes are qualified (w14:val).
function drawingColor(holder: Element | null, ctx: Pick<Ctx, 'themeColors'>, ns = A): string | undefined {
  const el = colorOf(holder, ns);
  return el && elementColor(el, ctx, ns);
}
function elementColor(el: Element, ctx: Pick<Ctx, 'themeColors'>, ns = A): string | undefined {
  const val = nsVal(el, ns) ?? '';
  const base = el.localName === 'srgbClr' ? hexColor(val) : el.localName === 'schemeClr' ? ctx.themeColors.get(val)
    : el.localName === 'sysClr' ? hexColor(el.getAttribute('lastClr') ?? el.getAttributeNS(ns, 'lastClr') ?? (/Text$/.test(val) ? '000000' : 'FFFFFF'))
    : hexColor(normalizeColor(val.replace(/^dk/, 'dark').replace(/^lt/, 'light').replace(/^med(?=[A-Z])/, 'medium').toLowerCase()));
  return base ? shiftColor(base, el, ns) : undefined;
}
const COLOR_ELS = ['srgbClr', 'schemeClr', 'sysClr', 'prstClr'];
const colorOf = (holder: Element | null, ns = A) => Array.from(holder?.children ?? []).find((c) => c.namespaceURI === ns && COLOR_ELS.includes(c.localName));
// The w:themeColor names of a:schemeClr's.
const SCHEME_WORD: Record<string, string> = { tx1: 'text1', bg1: 'background1', tx2: 'text2', bg2: 'background2', dk1: 'dark1', lt1: 'light1', dk2: 'dark2', lt2: 'light2', hlink: 'hyperlink', folHlink: 'followedHyperlink' };
const nsVal = (el: Element, ns: string) => el.getAttribute('val') ?? el.getAttributeNS(ns, 'val');

// A colour under its modifier children (<a:lumMod>, <a:tint> …), in their order.
function shiftColor(hex: string, el: Element, ns = A): string {
  const mods = Array.from(el.children).filter((c) => c.namespaceURI === ns)
    .map((c): [string, number] => [c.localName, Number(nsVal(c, ns) ?? NaN) / 100000]).filter(([, f]) => Number.isFinite(f));
  return mods.length ? `#${modifiedColor(hex.slice(1), mods)}` : hex;
}

// theme1.xml's accent1..6 as #RRGGBB, in order — a chart series names them by role.
function themeAccents(theme: Document | null): string[] {
  const scheme = theme?.getElementsByTagNameNS(A, 'clrScheme')[0];
  return [1, 2, 3, 4, 5, 6].map((n) => {
    const el = scheme ? Array.from(scheme.children).find((c) => c.localName === `accent${n}`) : null;
    const srgb = el ? el.getElementsByTagNameNS(A, 'srgbClr')[0]?.getAttribute('val') : null;
    return srgb ? `#${srgb}` : '';
  }).filter(Boolean);
}

// <c:chart r:id> → the path of the chart part it names.
function chartPart(drawing: Element, ctx: Ctx): string | null {
  const ref = Array.from(drawing.getElementsByTagNameNS(DOCX_CHART_URI, 'chart')).find((e) => e.getAttributeNS(R, 'id'));
  const rel = ref ? ctx.rels.get(ref.getAttributeNS(R, 'id')!) : undefined;
  return rel && !rel.external ? resolvePart('word/', rel.target) : null;
}

// A frame the editor draws itself (a chart) or cannot draw at all, as an image node of
// the same size, wrapped like the real one.
function frameNode(src: string, box: { w: number; h: number }, label: string, anchor: Element | undefined, ctx: Ctx, object?: EmbeddedObject | null, chart?: ChartData | null): Node {
  const attrs: Record<string, unknown> = { src, width: box.w, height: box.h, alt: label, ...(object ? { object } : {}), ...(chart ? { chart } : {}) };
  if (anchor) {
    setAnchorAttrs(attrs, anchor, ctx);
  } else {
    fitInlineImage(attrs, Math.floor(cmToPx(ctx.contentWidthCm)));
  }
  return { type: 'image', attrs };
}

const inCell = (anchor: Element, ctx: Ctx): boolean => ctx.cellWidthCm != null && /^(1|true|on)$/.test(anchor.getAttribute('layoutInCell') ?? '');

// How far below its anchor paragraph the frame sits, or below the top of its page (the
// top margin's strip starts there too) or of the page's body text (`margin`). The strip
// below the body starts at the bottom margin, a place on the page. In a footer that is the
// footer's own top, so the offset counts from its first paragraph (probed; `atFooterTop`).
// Laid out in a table cell (`layoutInCell`) the page and its text area are the cell.
function anchorOffsetY(anchor: Element, ctx: Ctx): { cm: number | null; fromPage: boolean; fromBody: boolean } {
  const posV = anchor.getElementsByTagNameNS(WP, 'positionV')[0];
  const rel = posV?.getAttribute('relativeFrom');
  const from = (rel === 'bottomMargin' && ctx.footer) || (inCell(anchor, ctx) && /^(page|margin|topMargin)$/.test(rel ?? '')) ? 'paragraph' : rel;
  const fromBody = from === 'margin';
  // A page-relative offset counts from the top of the page the anchor lands on, which
  // is where a cover page's own blocks are placed; the node view resolves the page.
  const strip = from === 'bottomMargin' ? ctx.pageHeightCm - ctx.bottomMarginCm : 0;
  const fromPage = from === 'page' || from === 'topMargin' || from === 'bottomMargin';
  const none = { cm: null, fromPage: false, fromBody: false };
  if (!fromPage && !fromBody && from !== 'paragraph' && from !== 'line') return none;
  // Aligned to the page or its text area: the top that puts it there.
  const align = posV?.getElementsByTagNameNS(WP, 'align')[0]?.textContent?.trim();
  if (align && (fromPage || fromBody)) {
    const band = from === 'page' ? ctx.pageHeightCm : fromBody ? ctx.textHeightCm : from === 'bottomMargin' ? ctx.bottomMarginCm
      : ctx.pageHeightCm - ctx.textHeightCm - ctx.bottomMarginCm;
    const room = band - (intAttr(anchor.getElementsByTagNameNS(WP, 'extent')[0], '', 'cy') ?? 0) / 360000;
    const cm = strip + (align === 'center' ? room / 2 : align === 'bottom' || align === 'outside' ? room : 0);
    return { cm: round2(cm), fromPage, fromBody };
  }
  const off = parseInt(posV?.getElementsByTagNameNS(WP, 'posOffset')[0]?.textContent ?? '', 10);
  if (!Number.isFinite(off)) return none;
  // The exporter floors this offset at one twip (LO derails on 0); sub-visible
  // remainders round back to none, not to a 0 that would accrete as an attribute.
  // Every one keeps its sign: a wrapped frame above its paragraph is drawn at its top (sinkFrame).
  const cm = round2(strip + emuToCm(off));
  return { cm: fromPage || fromBody || cm !== 0 ? cm : null, fromPage, fromBody };
}

// The frame's own x in the text column, cm from its left edge. null where the file
// names an alignment instead of a coordinate. A page-relative offset counts from the
// sheet edge — shift it to the column so one number serves both.
function anchorOffsetX(anchor: Element, ctx: Ctx): number | null {
  const posH = anchor.getElementsByTagNameNS(WP, 'positionH')[0];
  if (posH?.getElementsByTagNameNS(WP, 'align')[0]) return null;
  const off = parseInt(posH?.getElementsByTagNameNS(WP, 'posOffset')[0]?.textContent ?? '', 10);
  if (!Number.isFinite(off)) return null;
  const from = posH?.getAttribute('relativeFrom');
  // At its anchor character is where a frame without an x of its own sits.
  if (from === 'character' && off === 0) return null;
  const base = inCell(anchor, ctx) ? 0 : from === 'page' || from === 'leftMargin' ? -cmToEmu(ctx.leftMarginCm)
    : from === 'rightMargin' ? cmToEmu(ctx.contentWidthCm) : 0;
  return round2(emuToCm(off + base));
}

// The column x of a frame aligned in its positionH band, or null for one the editor has no
// width for (a character). Inside and outside are read as on an odd page; in a table cell
// the page is the cell.
function alignOffsetCm(anchor: Element, cx: number, align: string, ctx: Ctx): number | null {
  const from = anchor.getElementsByTagNameNS(WP, 'positionH')[0]?.getAttribute('relativeFrom') ?? '';
  const text: [number, number] = [0, ctx.contentWidthCm];
  const left: [number, number] = [-ctx.leftMarginCm, 0], right: [number, number] = [ctx.contentWidthCm, ctx.contentWidthCm + ctx.rightMarginCm];
  const band = ({ margin: text, column: [0, ctx.cellWidthCm ?? columnWidthCm(ctx)], page: [left[0], right[1]], leftMargin: left, insideMargin: left, rightMargin: right, outsideMargin: right } as Record<string, [number, number]>)[from];
  if (!band) return null;
  const [start, end] = ctx.cellWidthCm != null ? text : band;
  const share = align === 'center' ? 0.5 : align === 'right' || align === 'outside' ? 1 : 0;
  return round2(start + (end - start - cx / 360000) * share);
}

// The words a file aligns the frame by, for a save that leaves it there (frameAlign.ts).
function alignWords(anchor: Element): { h: AlignWord | null; v: AlignWord | null } {
  const word = (tag: string): AlignWord | null => {
    const pos = anchor.getElementsByTagNameNS(WP, tag)[0];
    const align = pos?.getElementsByTagNameNS(WP, 'align')[0]?.textContent?.trim();
    return align ? [pos!.getAttribute('relativeFrom') ?? '', align] : null;
  };
  return { h: word('positionH'), v: word('positionV') };
}

// An x counted from the sheet stays one where the text edge is not the same on every page
// it stands on: mirrored margins, a zone sections of several margins share. In a section of
// columns any x keeps whether it counts from the frame's column (keepColumnX).
function keepSheetX(attrs: Record<string, unknown>, anchor: Element, ctx: Ctx): void {
  const pos = anchor.getElementsByTagNameNS(WP, 'positionH')[0];
  const emu = parseInt(pos?.getElementsByTagNameNS(WP, 'posOffset')[0]?.textContent ?? '', 10);
  const from = pos?.getAttribute('relativeFrom') ?? '', several = severalColumns(ctx);
  if (Number.isFinite(emu) && (ctx.zone || ctx.mirrored || (several && attrs.wrap !== 'through')) && ctx.cellWidthCm == null) keepPageX(attrs, from, emu / 360000);
  if (several && from !== 'character') keepColumnX(attrs, !from || from === 'column');
}
// Outside of columns, in a zone and in a cell a frame's column is the text area.
const severalColumns = (ctx: Ctx): boolean => (ctx.sectionCols?.count ?? 1) > 1 && !ctx.zone && ctx.cellWidthCm == null;
// What a save counts a frame without words of its own from.
const textWidthOf = (attrs: Record<string, unknown>, ctx: Ctx): string =>
  ((ctx.sectionCols?.count ?? 1) > 1 && !ctx.zone && xInColumn(attrs) ? 'column' : 'margin');

// Wrap mode and place are independent: the mode is what the file's wrap element says,
// the place its position offsets. Only where neither names a side does the frame's own
// x decide which half of the column it fills (text flows on one side of a CSS float).
// A frame's gap as the attr stores it: the plain number it always was where only the
// sides have one, all four where the file keeps one above or below.
function gapOf(top: number, bottom: number, left: number, right: number): number | WrapGap | null {
  const g = wrapGapAttr(wrapGap({ top, bottom, left, right }));
  return !g ? null : g.top || g.bottom ? g : g.left || g.right;
}

function anchorWrap(anchor: Element, ctx: Ctx, attrs: Record<string, unknown>): { wrap: 'left' | 'right' | 'topBottom' | 'through'; offsetCm: number | null; offsetYCm: number | null; fromPage: boolean; fromBody: boolean; alignH: 'left' | 'right' | null; distCm: number | WrapGap | null; alignXCm: number | null } {
  const { cm: offsetYCm, fromPage, fromBody } = anchorOffsetY(anchor, ctx);
  if (anchor.getElementsByTagNameNS(WP, 'positionV')[0]?.getAttribute('relativeFrom') === 'line') fromLine.add(attrs);
  const offsetCm = anchorOffsetX(anchor, ctx);
  const align = anchor.getElementsByTagNameNS(WP, 'positionH')[0]
    ?.getElementsByTagNameNS(WP, 'align')[0]?.textContent?.trim();
  // A band frame with no side of its own is written flush left with overlap forbidden;
  // that pair is "no side", not a left-aligned frame (which shares its band).
  const bandLeft = (align === 'left' || align === 'inside') && anchor.getAttribute('allowOverlap') === '0';
  const alignH: 'left' | 'right' | null = align === 'right' || align === 'outside' ? 'right'
    : (align === 'left' || align === 'inside') && !bandLeft ? 'left' : null;
  // Beside a side float only the text's side: the gap on the other one is the frame's
  // offset. Above and below count for every mode that wraps.
  const distOf = (wrap: string) => {
    if (wrap === 'through') return null;
    const cm = (name: string) => { const emu = parseInt(anchor.getAttribute(name) ?? '', 10); return Number.isFinite(emu) && emu > 0 ? round2(emu / 360000) : 0; };
    return gapOf(cm('distT'), cm('distB'), wrap === 'right' ? cm('distL') : 0, wrap === 'left' ? cm('distR') : 0);
  };
  const at = (wrap: 'left' | 'right' | 'topBottom' | 'through') => ({ wrap, offsetCm, alignXCm: null as number | null, offsetYCm, fromPage, fromBody, alignH, distCm: distOf(wrap) });
  const cx = intAttr(anchor.getElementsByTagNameNS(WP, 'extent')[0], '', 'cx') ?? 0;
  // wrapNone is Word's in-front-of / behind-text: the text runs through the frame, so it
  // reserves neither width nor height. behindDoc picks the side of the text it lands on.
  // Nothing floats a picture to a side, so its alignment in the column becomes that x
  // (alignXCm); a text box keeps the alignment itself (wrapAlign). Flush left of the text
  // is no x of its own, which the editor draws at its paragraph's text edge.
  if (anchor.getElementsByTagNameNS(WP, 'wrapNone')[0]) {
    const from = anchor.getElementsByTagNameNS(WP, 'positionH')[0]?.getAttribute('relativeFrom');
    // From the anchor character and its line: it counts from the in-line frame after it,
    // as the export writes an in-line group's member (LibreOffice sets it there, probed).
    const emu = (tag: string) => parseInt(anchor.getElementsByTagNameNS(WP, tag)[0]?.getElementsByTagNameNS(WP, 'posOffset')[0]?.textContent ?? '', 10);
    if (from === 'character' && anchor.getElementsByTagNameNS(WP, 'positionV')[0]?.getAttribute('relativeFrom') === 'line'
        && Number.isFinite(emu('positionH')) && Number.isFinite(emu('positionV'))) {
      attrs.wrapFromCarrier = true;
      return { ...at('through'), offsetCm: round2(emuToCm(emu('positionH'))), offsetYCm: round2(emuToCm(emu('positionV'))) };
    }
    const inText = from === 'margin' || from === 'column';
    const x = align && !(inText && /^(left|inside)$/.test(align)) ? alignOffsetCm(anchor, cx, align, ctx) : null;
    return { ...at('through'), ...(inText ? { alignXCm: x } : { offsetCm: offsetCm ?? x }) };
  }
  // Aligned beyond the text (the page, a margin strip) it stands at that x in any mode; a
  // float has no middle either, so one centred keeps its x.
  const beyond = align && !/^(margin|column)$/.test(anchor.getElementsByTagNameNS(WP, 'positionH')[0]?.getAttribute('relativeFrom') ?? '')
    && ctx.cellWidthCm == null ? alignOffsetCm(anchor, cx, align, ctx) : null;
  const placed = beyond ?? (align === 'center' ? alignOffsetCm(anchor, cx, align, ctx) : null);
  if (anchor.getElementsByTagNameNS(WP, 'wrapTopAndBottom')[0]) return beyond == null ? at('topBottom') : { ...at('topBottom'), alignH: null, offsetCm: beyond };
  // Tight and through wrap keep their side; their contour has no counterpart here.
  const wt = ['wrapSquare', 'wrapTight', 'wrapThrough'].map((n) => anchor.getElementsByTagNameNS(WP, n)[0]).find(Boolean)?.getAttribute('wrapText');
  if (wt === 'right') return { ...at('left'), offsetCm: offsetCm ?? placed }; // text on right ⇒ image on left
  if (wt === 'left') return { ...at('right'), offsetCm: offsetCm ?? placed };
  if (wt) attrs.wrapSide = wt === 'largest' ? 'largest' : 'both';
  if (placed != null) return { ...at(placed + cx / 720000 > ctx.contentWidthCm / 2 ? 'right' : 'left'), offsetCm: placed };
  if (align === 'right' || align === 'outside') return at('right');
  if (align) return at('left');
  if (offsetCm == null) return at('left');
  return at(cmToEmu(offsetCm) + cx / 2 > cmToEmu(ctx.contentWidthCm) / 2 ? 'right' : 'left');
}

// ---- text boxes / shapes ------------------------------------------------------

// A floating text box's wrap and place, from its wp:anchor.
function setBoxAnchorAttrs(attrs: Record<string, unknown>, root: Element, ctx: Ctx): void {
  const { wrap, offsetCm: ownCm, offsetYCm, fromPage, fromBody, distCm, alignXCm } = anchorWrap(root, ctx, attrs);
  // A column of a section with several is narrower than what the box's own alignment spans.
  const offsetCm = ownCm ?? (ctx.sectionCols ? alignXCm : null);
  attrs.wrap = wrap;
  if (offsetCm != null) attrs.wrapOffset = offsetCm;
  if (offsetYCm != null) attrs.wrapOffsetY = offsetYCm;
  if (fromPage) attrs.wrapFromPage = true;
  if (fromBody) attrs.wrapFromBody = true;
  if (distCm != null) attrs.wrapDist = distCm;
  // Where the box sits across its band. A box is a block, so it takes the middle and
  // the far end that an image reads as one half of a side-by-side pair.
  const align = root.getElementsByTagNameNS(WP, 'positionH')[0]
    ?.getElementsByTagNameNS(WP, 'align')[0]?.textContent?.trim();
  if ((wrap === 'topBottom' || wrap === 'through') && offsetCm == null
    && (align === 'center' || align === 'right' || align === 'outside')) attrs.wrapAlign = align === 'center' ? align : 'right';
  keepAlign(attrs, alignWords(root), 'left', textWidthOf(attrs, ctx));
  keepSheetX(attrs, root, ctx);
  if (wrap === 'through') attrs.inFront = root.getAttribute('behindDoc') !== '1';
  const rank = stackRank(root, null, 'relativeHeight');
  if (rank) attrs.zIndex = rank;
  markFooterTop(attrs, root, ctx);
}

// A VML shape placed out of the line (`position:absolute`) as the wp:anchor DrawingML
// writes for the same placement, so both read through one anchorWrap. null = in line.
const VML_FROM_H: Record<string, string> = { margin: 'margin', page: 'page', text: 'column', char: 'character', 'left-margin-area': 'leftMargin', 'right-margin-area': 'rightMargin' };
const VML_FROM_V: Record<string, string> = { margin: 'margin', page: 'page', text: 'paragraph', line: 'line', 'top-margin-area': 'topMargin', 'bottom-margin-area': 'bottomMargin' };
// A VML colour as hex: `#rgb`, `#rrggbb`, one of the sixteen HTML names VML takes or the
// window pair Word writes, any trailing palette index (`#4f81bd [3204]`) dropped.
const VML_NAMED: Record<string, string> = { black: '000000', silver: 'C0C0C0', gray: '808080', white: 'FFFFFF', maroon: '800000', red: 'FF0000', purple: '800080', fuchsia: 'FF00FF',
  green: '008000', lime: '00FF00', olive: '808000', yellow: 'FFFF00', navy: '000080', blue: '0000FF', teal: '008080', aqua: '00FFFF', window: 'FFFFFF', windowtext: '000000' };
function vmlColor(v: string | null | undefined): string | null {
  const s = (v ?? '').replace(/\s*\[\d+\]\s*$/, '').trim();
  const named = VML_NAMED[s.toLowerCase()];
  return normalizeColor(named ? `#${named}` : s) ?? null;
}
const vmlProp = (style: string, key: string) => new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*([^;]+)`).exec(style)?.[1].trim() ?? null;
// A VML `rotation` in clockwise degrees, given plain or in 65536ths (`…fd`/`…f`).
const vmlRotation = (style: string) => {
  const v = vmlProp(style, 'rotation') ?? '';
  return /fd?$/.test(v) ? parseFloat(v) / 65536 || 0 : parseFloat(v) || 0;
};
// A VML length in pt (pt by default, also a group member's coordinate units); 0 if absent.
// A box's insets as the attrs hold them: only a side ring the editor's own does not already
// draw, and a top or bottom one only where it differs from the sides. Its stroke is set before.
function setInsetAttrs(attrs: Record<string, unknown>, ...edge: [side: number, top: number, bottom: number]): void {
  const [sideCm, topCm, bottomCm] = edge.map((cm) => insideStroke(attrs, cm, WORD_STROKE_SHARE));
  const r = (cm: number) => Math.round(cm * 1000) / 1000;
  if (Math.abs(sideCm - TEXTBOX_PADDING_CM) > 0.01) attrs.paddingCm = r(sideCm);
  const side = (attrs.paddingCm as number | undefined) ?? TEXTBOX_PADDING_CM;
  if (Math.abs(topCm - side) > 0.01) attrs.paddingTopCm = r(topCm);
  if (Math.abs(bottomCm - side) > 0.01) attrs.paddingBottomCm = r(bottomCm);
}

// v:textbox's inset, "left,top,right,bottom", each with its unit; one left out is VML's
// default, 0.1in on the sides and 0.05in above and below.
function vmlInsetCm(inset: string | null): [number, number, number] {
  const dflt = [0.254, 0.127, 0.254, 0.127];
  const cm = (inset ?? '').split(',').map((v, i) => {
    const t = v.trim();
    if (!t) return dflt[i];
    const pt = /^0+(\.0*)?$/.test(t) ? 0 : /[a-z]$/.test(t) ? lengthToPt(t) : null;
    return pt != null && pt >= 0 ? (pt / 72) * 2.54 : dflt[i];
  });
  while (cm.length < 4) cm.push(dflt[cm.length]);
  return [cm[0], cm[1], cm[3]];
}

function vmlPt(style: string, key: string): number {
  const m = /^(-?[\d.]+)(pt|in|cm|mm|px)?$/.exec(vmlProp(style, key) ?? '');
  if (!m) return 0;
  const v = parseFloat(m[1]);
  return { pt: v, in: v * 72, cm: (v * 72) / 2.54, mm: (v * 7.2) / 2.54, px: v * 0.75 }[m[2] ?? 'pt']!;
}
function vmlAnchor(shape: Element, style: string): Element | null {
  const prop = (key: string) => vmlProp(style, key);
  if (prop('position') !== 'absolute') return null;
  const emu = (key: string) => Math.round(vmlPt(style, key) * 12700);
  const doc = shape.ownerDocument;
  const el = (name: string, attrs: Record<string, string> = {}, text?: string) => {
    const e = doc.createElementNS(WP, `wp:${name}`);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  };
  const anchor = el('anchor', { behindDoc: Number(prop('z-index') ?? 0) < 0 ? '1' : '0' });
  const axis = (name: string, from: string, align: string | null, offKey: string) => {
    const pos = el(name, { relativeFrom: from });
    pos.appendChild(align && align !== 'absolute' ? el('align', {}, align) : el('posOffset', {}, String(emu(offKey))));
    anchor.appendChild(pos);
  };
  axis('positionH', VML_FROM_H[prop('mso-position-horizontal-relative') ?? ''] ?? 'column', prop('mso-position-horizontal'), 'margin-left');
  axis('positionV', VML_FROM_V[prop('mso-position-vertical-relative') ?? ''] ?? 'paragraph', prop('mso-position-vertical'), 'margin-top');
  anchor.appendChild(el('extent', { cx: String(emu('width')), cy: String(emu('height')) }));
  for (const [side, key] of [['T', 'top'], ['B', 'bottom'], ['L', 'left'], ['R', 'right']]) {
    const d = emu(`mso-wrap-distance-${key}`);
    if (d) anchor.setAttribute(`dist${side}`, String(d));
  }
  // w10:wrap names the wrap; without one the shape runs through the text.
  const wrap = Array.from(shape.children).find((c) => c.localName === 'wrap' && c.namespaceURI === W10);
  const type = wrap?.getAttribute('type');
  const side = wrap?.getAttribute('side');
  anchor.appendChild(type === 'topAndBottom' ? el('wrapTopAndBottom')
    : type === 'square' || type === 'tight' || type === 'through'
      ? el('wrapSquare', { wrapText: side === 'left' || side === 'right' ? side : side === 'largest' ? 'largest' : 'bothSides' })
      : el('wrapNone'));
  return anchor;
}
function nsChild(el: Element | null, ns: string, localName: string): Element | null {
  if (!el) return null;
  for (const c of Array.from(el.children)) if (c.namespaceURI === ns && c.localName === localName) return c;
  return null;
}

// An <a:gradFill>: its first stop's colour, and the gradient where it is linear — a path
// (radial) one is left at that colour. DrawingML's angle runs clockwise from left-to-right.
function drawingGradient(el: Element | null, ctx: Pick<Ctx, 'themeColors'>): { first: string; gradient: FillGradient | null } | null {
  const stops = Array.from(nsChild(el, A, 'gsLst')?.children ?? [])
    .map((gs) => ({ pos: (intAttr(gs, '', 'pos') ?? 0) / 100000, color: drawingColor(gs, ctx) }))
    .filter((s): s is { pos: number; color: string } => !!s.color)
    .sort((a, b) => a.pos - b.pos);
  if (!stops.length) return null;
  const lin = nsChild(el, A, 'lin');
  const linear = stops.length > 1 && !nsChild(el, A, 'path');
  return { first: stops[0].color, gradient: linear ? { angle: foldAngle((intAttr(lin, '', 'ang') ?? 0) / 60000 + 90), stops } : null };
}

// A pattern fill as the one colour it looks like from afar: its ink's share over its ground.
function patternColor(el: Element | null, ctx: Pick<Ctx, 'themeColors'>): string | undefined {
  const [fg, bg] = ['fgClr', 'bgClr'].map((n) => drawingColor(nsChild(el, A, n), ctx));
  if (!el || !(fg ?? bg)) return undefined;
  const prst = el.getAttribute('prst') ?? '';
  const ink = /^pct(\d+)$/.test(prst) ? Number(prst.slice(3)) / 100 : /^dk|^wd|Check$/.test(prst) ? 0.5 : 0.25;
  const [f, b] = [fg ?? '#000000', bg ?? '#FFFFFF'].map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  return `#${f.map((v, i) => Math.round(v * ink + b[i] * (1 - ink)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

// An <a:outerShdw>: its distance and direction (clockwise from the x axis) as an offset,
// its blur, and its colour's alpha as the opacity.
function drawingShadow(el: Element | null, ctx: Pick<Ctx, 'themeColors'>): ShapeShadow | null {
  const color = el ? drawingColor(el, ctx) : undefined;
  if (!el || !color) return null;
  const dist = emuToPx(intAttr(el, '', 'dist') ?? 0);
  const dir = ((intAttr(el, '', 'dir') ?? 0) / 60000) * (Math.PI / 180);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { x: r2(dist * Math.cos(dir)), y: r2(dist * Math.sin(dir)), blur: r2(emuToPx(intAttr(el, '', 'blurRad') ?? 0)), color, opacity: colorAlpha(el) ?? 1 };
}

// The <a:alpha> of a colour holder's colour (0…1), or null where it has none.
function colorAlpha(holder: Element | null): number | null {
  const v = intAttr(nsChild(colorOf(holder) ?? null, A, 'alpha'), '', 'val');
  return v == null ? null : Math.min(1, Math.max(0, v / 100000));
}

// Fill/stroke attrs from a shape's spPr (or VML equivalents), suppressing the editor
// defaults (white fill, 1pt black stroke); none → explicit null, since omitting the
// attr would re-apply the default.
function setShapeStyleAttrs(attrs: Record<string, unknown>, fill: string | null, stroke: string | null, strokeWidthPt: number | null): void {
  if (fill !== '#FFFFFF') attrs.fillColor = fill;
  if (stroke !== '#000000') attrs.strokeColor = stroke;
  if (stroke && strokeWidthPt != null && Math.abs(strokeWidthPt - 1) > 0.1) {
    attrs.strokeWidthPt = Math.round(strokeWidthPt * 100) / 100;
  }
}

// <a:custGeom> read as the shape's own outline and text area: its guides resolved for
// the shape's `w`×`h` size, each path a part in the space it declares (else that size),
// arcs as curves. A segment or guide that won't resolve leaves the shape unsupported.
function custGeomOutline(spPr: Element | null, w: number, h: number, flipH = false, flipV = false): ResolvedGeometry {
  const none: ResolvedGeometry = { path: '', textArea: null };
  const geom = nsChild(spPr, A, 'custGeom');
  const pathLst = nsChild(geom, A, 'pathLst');
  if (!pathLst) return none;
  const guides = (list: string) => Array.from(nsChild(geom, A, list)?.children ?? [])
    .map((gd): [string, string] => [gd.getAttribute('name') ?? '', gd.getAttribute('fmla') ?? '']);
  try {
    const vals = drawingMlGuides([...guides('avLst'), ...guides('gdLst')], w, h);
    const v = (el: Element, name: string) => drawingMlValue(el.getAttribute(name) ?? '0', vals);
    const parts: OutlinePart[] = [];
    for (const path of Array.from(pathLst.children).filter((c) => c.localName === 'path')) {
      const pw = intAttr(path, '', 'w') || w;
      const ph = intAttr(path, '', 'h') || h;
      const cmds: PathCmd[] = [];
      let [x, y, sx, sy] = [0, 0, 0, 0];
      for (const seg of Array.from(path.children)) {
        const p = Array.from(seg.getElementsByTagNameNS(A, 'pt')).flatMap((pt) => [v(pt, 'x'), v(pt, 'y')]);
        const name = seg.localName;
        if (name === 'close') { cmds.push({ c: 'Z' }); [x, y] = [sx, sy]; continue; }
        if (name === 'arcTo') cmds.push(...drawingMlArc(x, y, v(seg, 'wR'), v(seg, 'hR'), v(seg, 'stAng'), v(seg, 'swAng')));
        else if (name === 'moveTo' || name === 'lnTo') cmds.push({ c: name === 'moveTo' ? 'M' : 'L', p: p.slice(0, 2) });
        else if (name === 'cubicBezTo') cmds.push({ c: 'C', p: p.slice(0, 6) });
        else if (name === 'quadBezTo') {
          cmds.push({ c: 'C', p: [x + (2 / 3) * (p[0] - x), y + (2 / 3) * (p[1] - y),
            p[2] + (2 / 3) * (p[0] - p[2]), p[3] + (2 / 3) * (p[1] - p[3]), p[2], p[3]] });
        } else return none;
        const last = cmds[cmds.length - 1];
        if (last.c !== 'Z') [x, y] = last.p.slice(-2);
        if (name === 'moveTo') [sx, sy] = [x, y];
      }
      // A flip mirrors the outline in the shape's own box, before any rotation.
      if (flipH || flipV) for (const cmd of cmds) if (cmd.c !== 'Z') cmd.p = cmd.p.map((n, i) => (i % 2 ? (flipV ? ph - n : n) : (flipH ? pw - n : n)));
      const d = fitPath(cmds, pw, ph);
      if (!d) return none;
      const shade = shadeFromDrawingMl(path.getAttribute('fill'));
      parts.push({ d, fill: path.getAttribute('fill') !== 'none', stroke: !['0', 'false'].includes(path.getAttribute('stroke') ?? ''),
        ...(shade ? { shade } : {}) });
    }
    if (!parts.length) return none;
    const rect = nsChild(geom, A, 'rect');
    let area = rect && w && h ? [v(rect, 'l') / w, v(rect, 't') / h, v(rect, 'r') / w, v(rect, 'b') / h] : null;
    if (area && flipH) area = [1 - area[2], area[1], 1 - area[0], area[3]];
    if (area && flipV) area = [area[0], 1 - area[3], area[2], 1 - area[1]];
    area = area?.map((n) => Math.round(n * 100000) / 1000) ?? null;
    return { path: joinOutlineParts(parts), textArea: asTextArea(area) };
  } catch {
    return none;
  }
}

// A DrawingML preset (`prst`) the editor has no kind for, as the node keeps it: the
// file writes only the name, its adjust values and the flips.
function presetOf(prstGeom: Element, prst: string, xfrm: Element | null): DrawingMlPreset {
  const adj: Record<string, number> = {};
  for (const gd of Array.from(nsChild(prstGeom, A, 'avLst')?.children ?? [])) {
    const v = Number(/^val\s+(-?\d+)$/.exec(gd.getAttribute('fmla') ?? '')?.[1]);
    if (Number.isFinite(v)) adj[gd.getAttribute('name') ?? ''] = v;
  }
  return { name: prst, adj, ...(xfrm?.getAttribute('flipH') === '1' ? { flipH: true } : {}),
    ...(xfrm?.getAttribute('flipV') === '1' ? { flipV: true } : {}) };
}

// A box fitted to its text (a:spAutoFit) is as tall as that text, its extent only what it
// last measured: Word and LibreOffice grow and shrink it on opening. A turned or vertical
// one and any other outline keep the extent as their least height.
function dropFittedHeight(attrs: Record<string, unknown>, blocks: Node[]): void {
  if (attrs.fixedHeight || attrs.shapeKind || attrs.shapePath || attrs.rotation || attrs.textVertical || attrs.textWarp || holdsNoText(blocks)) return;
  dropHeight(attrs);
}

// A DrawingML <wps:wsp> (text box, preset shape or freeform) → a textBox node. A preset
// neither `utils/shapes.ts` nor the preset table draws is dropped with a warning. All property lookups are scoped to spPr so a nested image's fill/xfrm can't leak in.
// `box` overrides the drawing's own extent for a shape inside a group, whose size is
// its place in the group rather than the whole group's.
function convertWpsShape(wsp: Element, root: Element, isAnchor: boolean, ctx: Ctx, box?: { w: number; h: number }): Node | null {
  const spPr = nsChild(wsp, WPS, 'spPr');
  const prstGeom = nsChild(spPr, A, 'prstGeom');
  const prst = prstGeom?.getAttribute('prst') ?? 'rect';
  const xfrm = nsChild(spPr, A, 'xfrm');
  const extent = root.getElementsByTagNameNS(WP, 'extent')[0];
  const cx = intAttr(extent, '', 'cx');
  const cy = intAttr(extent, '', 'cy');
  // The shape's own size in its own space: a group member's lives on its xfrm.
  const ext = nsChild(xfrm, A, 'ext');
  const [ew, eh] = [intAttr(ext, '', 'cx') || cx || 0, intAttr(ext, '', 'cy') || cy || 0];
  // One of the editor's kinds only where the file's adjust values draw that outline:
  // an arrow's head or a corner set otherwise stays the preset, drawn from its formulas.
  const named = shapeFromPrst(prst);
  const known = named && prstGeom && isPresetName(prst) && !drawnAsKind(named, presetOf(prstGeom, prst, xfrm).adj, ew, eh) ? null : named;
  const own = custGeomOutline(spPr, ew, eh, xfrm?.getAttribute('flipH') === '1', xfrm?.getAttribute('flipV') === '1');
  const preset = !own.path && prstGeom && !known ? presetOf(prstGeom, prst, xfrm) : null;
  const geo = preset ? presetGeometry(preset, ew, eh) : own;
  const outline = geo.path;
  const kind = outline ? 'textbox' : known;
  if (!kind) { ctx.warnings.add(WARN.shapesRemoved); return null; }

  const attrs: Record<string, unknown> = {};
  if (kind !== 'textbox') attrs.shapeKind = kind;
  if (outline) attrs.shapePath = outline;
  if (geo.textArea) attrs.shapeTextArea = geo.textArea;
  if (preset && outline) attrs.shapePreset = preset;
  if (box) { attrs.width = box.w; attrs.height = box.h; }
  else {
    // An upright line states its width of none; the default would lean it.
    if (cx || (cx === 0 && isLineKind(kind))) attrs.width = framePx(emuToPx(cx));
    if (cy) attrs.height = framePx(emuToPx(cy));
  }
  const rot = intAttr(xfrm, '', 'rot');
  if (rot) attrs.rotation = ((Math.round(rot / 60000) % 360) + 360) % 360;
  if (isAnchor) setBoxAnchorAttrs(attrs, root, ctx);

  // What spPr leaves unsaid comes from the shape style's theme references (wps:style),
  // index 0 meaning none — so a preset shape drawn with the theme keeps its fill and line.
  const style = nsChild(wsp, WPS, 'style');
  const ref = (name: string) => {
    const el = nsChild(style, A, name);
    return el && Number(el.getAttribute('idx')) > 0 ? el : null;
  };
  const ownFill = Array.from(spPr?.children ?? []).some((c) => c.namespaceURI === A && FILLS.includes(c.localName));
  const grad = drawingGradient(nsChild(spPr, A, 'gradFill'), ctx);
  const fill = drawingColor(nsChild(spPr, A, 'solidFill'), ctx) ?? grad?.first ?? patternColor(nsChild(spPr, A, 'pattFill'), ctx) ?? (ownFill ? null : drawingColor(ref('fillRef'), ctx) ?? null);
  if (grad?.gradient) attrs.fillGradient = grad.gradient;
  // The editor's one fill opacity; a gradient's is its first stop's.
  const alpha = fill ? colorAlpha(nsChild(spPr, A, 'solidFill') ?? nsChild(nsChild(nsChild(spPr, A, 'gradFill'), A, 'gsLst'), A, 'gs')) : null;
  if (alpha != null && alpha < 1) attrs.fillOpacity = alpha;
  const ln = nsChild(spPr, A, 'ln');
  const lnRef = ref('lnRef');
  const stroke = (ln || lnRef) && !nsChild(ln, A, 'noFill')
    ? drawingColor(nsChild(ln, A, 'solidFill'), ctx) ?? drawingColor(lnRef, ctx) ?? '#000000' : null;
  const lnW = intAttr(ln, '', 'w');
  const refW = lnRef ? ctx.themeLineWidths[Number(lnRef.getAttribute('idx')) - 1] ?? null : null;
  setShapeStyleAttrs(attrs, fill, stroke, lnW != null ? lnW / 12700 : refW);
  const dash = stroke ? dashFromName(nsChild(ln, A, 'prstDash')?.getAttribute('val')) : null;
  if (dash) attrs.strokeDash = dash;
  const shadow = drawingShadow(nsChild(nsChild(spPr, A, 'effectLst'), A, 'outerShdw'), ctx);
  if (shadow) attrs.shadow = shadow;
  // A line's heads live on its <a:ln>, and they are what tells the three kinds apart;
  // Word reaches the frame's other diagonal by flipping it. An open outline keeps its own.
  const head = (name: string) => (nsChild(ln, A, name)?.getAttribute('type') ?? 'none') !== 'none';
  const heads = pathHeadsFor(head('headEnd'), head('tailEnd'));
  if (outline && heads && isOpenOutline(outline)) attrs.arrowHeads = heads;
  if (isLineKind(kind)) {
    const [start, end] = [head('headEnd'), head('tailEnd')];
    attrs.shapeKind = lineKindFor(start, end);
    // The editor's one head is the end's: a line with the start's alone runs back.
    const back = start && !end;
    if ((xfrm?.getAttribute('flipV') === '1') !== back) attrs.flipV = true;
    if ((xfrm?.getAttribute('flipH') === '1') !== back) attrs.flipH = true;
  }

  // Vertical text: every one of Word's top-to-bottom flows, and `vert270` bottom-to-top.
  const bodyPr = nsChild(wsp, WPS, 'bodyPr');
  const vert = bodyPr?.getAttribute('vert') ?? 'horz';
  if (['vert', 'eaVert', 'mongolianVert', 'wordArtVert'].includes(vert)) attrs.textVertical = true;
  else if (vert === 'vert270') attrs.textVertical = 'up';
  // WordArt's warp; textNoShape, the plain box every text box names, is none.
  const warp = asTextWarp(nsChild(bodyPr, A, 'prstTxWarp')?.getAttribute('prst'));
  if (warp) attrs.textWarp = warp;
  // Where the text sits in a box taller than it is: bodyPr/@anchor, top by default.
  const vAnchor = bodyPr?.getAttribute('anchor');
  if (vAnchor === 'ctr') attrs.textVAlign = 'middle';
  else if (vAnchor === 'b' || vAnchor === 'just' || vAnchor === 'dist') attrs.textVAlign = 'bottom';
  // The ring inside the box (bodyPr's insets, EMU). One the file leaves out is DrawingML's
  // default, 0.254cm on the sides and 0.127cm above and below, as Word draws it.
  const ins = (name: string, dflt: number) => {
    const cm = Number(bodyPr?.getAttribute(name) ?? dflt) / 360000;
    return Number.isFinite(cm) && cm >= 0 ? cm : dflt / 360000;
  };
  setInsetAttrs(attrs, ins('lIns', 91440), ins('tIns', 45720), ins('bIns', 45720));

  const txbxContent = nsChild(nsChild(wsp, WPS, 'txbx'), W, 'txbxContent');
  // Only a:spAutoFit grows the shape with its text; without it, or without text, the box
  // keeps its extent and clips what overflows, in Word as in LibreOffice (probed).
  if (attrs.height && !(txbxContent && nsChild(bodyPr, A, 'spAutoFit'))) attrs.fixedHeight = true;
  // A group member names its own in its cNvPr; the group's docPr is the whole group's.
  const altEl = box ? nsChild(wsp, WPS, 'cNvPr') : root.getElementsByTagNameNS(WP, 'docPr')[0];
  const alt = altEl?.getAttribute('descr') || altEl?.getAttribute('title');
  if (alt) attrs.alt = alt;
  keepDrawing(attrs, box ? null : root, altEl ?? null, { spPr, bodyPr, style }, ctx);
  const blocks = txbxContent ? boxBlocks(txbxContent, ctx, attrs, nsChild(style, A, 'fontRef')) : [];
  if (!box) dropFittedHeight(attrs, blocks);
  return { type: 'textBox', attrs, content: blocks.length ? blocks : [{ type: 'paragraph' }] };
}


// A VML group's members in pt from its corner: each member's left/top/width/height are in the
// space coordorigin/coordsize spans over the group's box, a nested group's through both, then
// turned about the box's centre by the group's rotation (flip is not applied, as in LibreOffice).
// A line, curve or polyline member also carries its points, in pt from its own corner.
type VmlLeaf = { el: Element; x: number; y: number; w: number; h: number; rot: number; pts?: [number, number][] };
function vmlGroupLeaves(group: Element, box: { x: number; y: number; w: number; h: number }): VmlLeaf[] {
  const pair = (name: string, d: number) => {
    const [a, b] = (group.getAttribute(name) ?? '').split(',').map((v) => parseFloat(v));
    return [Number.isFinite(a) ? a : d, Number.isFinite(b) ? b : d];
  };
  const [ox, oy] = pair('coordorigin', 0);
  const [cw, ch] = pair('coordsize', 1000);
  const out: VmlLeaf[] = [];
  for (const kid of Array.from(group.children)) {
    if (kid.namespaceURI !== VML) continue;
    const st = kid.getAttribute('style') ?? '';
    const at = (key: string) => vmlPt(st, key) || vmlPt(st, `margin-${key}`);
    const b = { x: box.x + ((at('left') - ox) * box.w) / (cw || 1), y: box.y + ((at('top') - oy) * box.h) / (ch || 1),
      w: (vmlPt(st, 'width') * box.w) / (cw || 1), h: (vmlPt(st, 'height') * box.h) / (ch || 1) };
    if (kid.localName === 'group') out.push(...vmlGroupLeaves(kid, b));
    else if (['shape', 'rect', 'oval', 'roundrect'].includes(kid.localName)) out.push({ el: kid, ...b, rot: vmlRotation(st) });
    else if (['line', 'polyline', 'curve'].includes(kid.localName)) {
      const abs = vmlSpanPoints(kid).map(([x, y]): [number, number] =>
        [box.x + ((x + at('left') - ox) * box.w) / (cw || 1), box.y + ((y + at('top') - oy) * box.h) / (ch || 1)]);
      if (!abs.length) continue;
      const [x0, y0] = [Math.min(...abs.map((p) => p[0])), Math.min(...abs.map((p) => p[1]))];
      out.push({ el: kid, x: x0, y: y0, w: Math.max(...abs.map((p) => p[0])) - x0, h: Math.max(...abs.map((p) => p[1])) - y0,
        rot: vmlRotation(st), pts: abs.map(([x, y]): [number, number] => [x - x0, y - y0]) });
    }
  }
  const turn = (vmlRotation(group.getAttribute('style') ?? '') * Math.PI) / 180;
  if (!turn) return out;
  const [mx, my] = [box.x + box.w / 2, box.y + box.h / 2];
  return out.map((l) => {
    const [dx, dy] = [l.x + l.w / 2 - mx, l.y + l.h / 2 - my];
    const [cx, cy] = [mx + dx * Math.cos(turn) - dy * Math.sin(turn), my + dx * Math.sin(turn) + dy * Math.cos(turn)];
    return { ...l, x: cx - l.w / 2, y: cy - l.h / 2, rot: l.rot + (turn * 180) / Math.PI };
  });
}

// A VML group (v:group) dissolves as a DrawingML one does: each member is read as a shape of
// its own size with the group's placement and wrap, then stacked over the group's box.
function convertVmlGroup(group: Element, ctx: Ctx): Node[] {
  const style = group.getAttribute('style') ?? '';
  const anchor = vmlAnchor(group, style) ?? undefined;
  const place = anchor ? style.split(';').filter((p) => !/^\s*(width|height|left|top|rotation|flip)\s*:/.test(p)) : [];
  const wrap = Array.from(group.children).find((c) => c.localName === 'wrap' && c.namespaceURI === W10);
  const px = (pt: number) => (pt * 96) / 72;
  const members: GroupMember[] = [];
  for (const leaf of vmlGroupLeaves(group, { x: 0, y: 0, w: vmlPt(style, 'width'), h: vmlPt(style, 'height') })) {
    const el = leaf.el.cloneNode(true) as Element;
    const flip = leaf.pts ? null : vmlProp(leaf.el.getAttribute('style') ?? '', 'flip');
    el.setAttribute('style', [...place, `width:${leaf.w}pt`, `height:${leaf.h}pt`, `rotation:${leaf.rot}`, ...(flip ? [`flip:${flip}`] : [])].join(';'));
    if (leaf.pts) setVmlSpanPoints(el, leaf.pts);
    for (const own of Array.from(el.children)) if (own.localName === 'wrap' && own.namespaceURI === W10) el.removeChild(own);
    if (wrap) el.appendChild(wrap.cloneNode(true));
    const pict = group.ownerDocument.createElementNS(W, 'w:pict');
    pict.appendChild(el);
    const node = convertPict(pict, ctx);
    // A group draws its members at their size in it.
    if (node && !Array.isArray(node) && node.type === 'textBox' && !node.attrs?.height && leaf.h) node.attrs = { ...node.attrs, height: framePx(px(leaf.h)) };
    if (node && !Array.isArray(node)) members.push({ node, box: { x: px(leaf.x), y: px(leaf.y), w: framePx(px(leaf.w)), h: framePx(px(leaf.h)) } });
  }
  return stackGroup(members, { w: framePx(px(vmlPt(style, 'width'))), h: framePx(px(vmlPt(style, 'height'))) }, anchor, ctx);
}

// The points a line, a curve or a polyline is drawn through, and how to write them back.
const VML_SPAN_KEYS: Record<string, string[]> = { line: ['from', 'to'], curve: ['from', 'control1', 'control2', 'to'] };
function vmlSpanPoints(el: Element): [number, number][] {
  const keys = VML_SPAN_KEYS[el.localName];
  if (!keys) return vmlPoints(el.getAttribute('points'));
  return keys.map((k) => vmlPoints(el.getAttribute(k))[0] ?? (k === 'to' && el.localName === 'line' ? [10, 10] : [0, 0]));
}
function setVmlSpanPoints(el: Element, pts: [number, number][]): void {
  const keys = VML_SPAN_KEYS[el.localName];
  if (!keys) el.setAttribute('points', pts.map(([x, y]) => `${x}pt,${y}pt`).join(','));
  else keys.forEach((k, i) => el.setAttribute(k, `${pts[i][0]}pt,${pts[i][1]}pt`));
}

// A VML point list (`from="0,0"`, `points="0,0,72pt,36pt"`) as [x, y] pairs in pt.
function vmlPoints(v: string | null): [number, number][] {
  const n = (v ?? '').split(/[\s,]+/).filter(Boolean).map((s) => vmlPt(`x:${s}`, 'x'));
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]);
  return out;
}

// The endpoints' frame of a line, a polyline or a curve, as the style a sized shape has:
// its corner moved by the points' least x and y, so the anchor reads it as any shape's.
function vmlSpanStyle(style: string, pts: [number, number][]): string {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const keep = style.split(';').filter((p) => p.trim() && !/^\s*(width|height|left|top|margin-left|margin-top)\s*:/.test(p));
  return [...keep, `margin-left:${vmlPt(style, 'margin-left') + vmlPt(style, 'left') + Math.min(...xs)}pt`,
    `margin-top:${vmlPt(style, 'margin-top') + vmlPt(style, 'top') + Math.min(...ys)}pt`,
    `width:${Math.max(...xs) - Math.min(...xs)}pt`, `height:${Math.max(...ys) - Math.min(...ys)}pt`].join(';');
}

// v:line → the line kind DrawingML's line and ODF's draw:line come in as: the frame its
// endpoints span, the diagonal they run along, the heads its v:stroke names.
function convertVmlLine(line: Element, ctx: Ctx): Node {
  const [[x1, y1], [x2, y2]] = vmlSpanPoints(line);
  const style = vmlSpanStyle(line.getAttribute('style') ?? '', [[x1, y1], [x2, y2]]);
  const stroke = nsChild(line, VML, 'stroke');
  const head = (end: string) => !!stroke && (stroke.getAttribute(end) ?? 'none') !== 'none';
  const [start, end] = [head('startarrow'), head('endarrow')];
  const attrs: Record<string, unknown> = { shapeKind: lineKindFor(start, end) };
  const [w, h] = [vmlStylePx(style, 'width'), vmlStylePx(style, 'height')];
  if (w != null) attrs.width = w;
  if (h) attrs.height = h;
  // The editor's one head is the end's: a line with the start's alone runs back.
  const back = start && !end;
  if ((y2 < y1) !== back) attrs.flipV = true;
  if ((x2 < x1) !== back) attrs.flipH = true;
  const rot = Math.round(((vmlRotation(style) % 360) + 360) % 360);
  if (rot) attrs.rotation = rot;
  const anchor = vmlAnchor(line, style);
  if (anchor) setBoxAnchorAttrs(attrs, anchor, ctx);
  const stroked = line.getAttribute('stroked');
  const color = stroked === 'f' || stroked === 'false' ? null : vmlColor(line.getAttribute('strokecolor')) ?? '#000000';
  const swm = /^([\d.]+)\s*(pt)?$/.exec(line.getAttribute('strokeweight') ?? '');
  setShapeStyleAttrs(attrs, null, color, swm ? parseFloat(swm[1]) : null);
  const dash = color ? dashFromName(stroke?.getAttribute('dashstyle')) : null;
  if (dash) attrs.strokeDash = dash;
  return { type: 'textBox', attrs, content: [{ type: 'paragraph' }] };
}

// v:polyline and v:curve are freeforms: rewritten as the v:shape with a path over the
// frame its points span, they read as one, fill, stroke, heads and placement alike.
function vmlFreeformShape(el: Element): Element | null {
  const pts = vmlSpanPoints(el);
  if (pts.length < 2) return null;
  const [x0, y0] = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))];
  const at = pts.map(([x, y]) => `${Math.round((x - x0) * 100)},${Math.round((y - y0) * 100)}`);
  const style = vmlSpanStyle(el.getAttribute('style') ?? '', pts);
  const shape = el.ownerDocument.createElementNS(VML, 'v:shape');
  for (const a of Array.from(el.attributes)) if (!['points', 'from', 'control1', 'control2', 'to'].includes(a.localName)) shape.setAttributeNode(a.cloneNode() as Attr);
  shape.setAttribute('style', style);
  shape.setAttribute('coordsize', `${Math.max(1, Math.round(vmlPt(style, 'width') * 100))},${Math.max(1, Math.round(vmlPt(style, 'height') * 100))}`);
  shape.setAttribute('path', el.localName === 'polyline' ? `m${at[0]}l${at.slice(1).join(',')}e` : `m${at[0]}c${at.slice(1).join(',')}e`);
  for (const c of Array.from(el.children)) shape.appendChild(c.cloneNode(true));
  return shape;
}

// A length in a VML style attribute (`width:144pt`), in px; unitless is points.
function vmlStylePx(style: string, key: string): number | null {
  const m = new RegExp(`(?:^|;)\\s*${key}:\\s*([\\d.]+)(pt|in|cm|mm|px)?`).exec(style);
  if (!m) return null;
  const v = parseFloat(m[1]);
  const u = m[2] ?? 'pt';
  const pt = u === 'pt' ? v : u === 'in' ? v * 72 : u === 'cm' ? (v * 72) / 2.54 : u === 'mm' ? (v * 7.2) / 2.54 : v * 0.75;
  return Math.round((pt * 96) / 72);
}

// An embedded OLE object (w:object: a spreadsheet, a drawing, an old equation) comes in as
// its preview picture — a drawing or a VML shape beside the o:OLEObject — or, without one,
// as a placeholder of its size. The object rides its picture for the next DOCX save; the
// import reports one it cannot keep.
function convertObject(obj: Element, ctx: Ctx): Node | Node[] | null {
  const node = objectPicture(obj, ctx);
  if (!keepOle(obj, node, ctx)) ctx.warnings.add(WARN.objectsAsPictures);
  return node;
}

function keepOle(obj: Element, node: Node | Node[] | null, ctx: Ctx): boolean {
  const ole = nsChild(obj, O, 'OLEObject');
  if (!ole || !node || Array.isArray(node) || node.type !== 'image') return false;
  const rel = ctx.rels.get(ole.getAttributeNS(R, 'id') ?? '');
  const linked = ole.getAttribute('Type') === 'Link';
  if (!rel || rel.external !== linked) return false;
  const part = linked ? null : readOlePart(ctx.files, resolvePart('word/', rel.target));
  if (!linked && !part) return false;
  const [w, h] = [intAttr(obj, W, 'dxaOrig'), intAttr(obj, W, 'dyaOrig')];
  const progId = ole.getAttribute('ProgID');
  const object = asEmbeddedObject({ format: 'docx', kind: 'ole', type: part?.type ?? '', parts: part ? [part] : [], ole: {
    crop: cropKey(node.attrs?.crop),
    ...(progId ? { progId } : {}),
    ...(ole.getAttribute('DrawAspect') === 'Icon' ? { icon: true } : {}),
    ...(w && h && w > 0 && h > 0 ? { orig: [w, h] } : {}),
    ...(linked ? { link: { target: rel.target, always: ole.getAttribute('UpdateMode') === 'Always', codes: nsChild(ole, O, 'FieldCodes')?.textContent ?? '' } } : {}),
  } });
  if (!object) return false;
  const shape = Array.from(obj.children).find((c) => c.namespaceURI === VML && c.localName !== 'shapetype');
  const [alt, href] = [shape?.getAttribute('alt'), shapeHref(shape)];
  node.attrs = { ...node.attrs, ...(alt ? { alt } : {}), object };
  if (href && !node.marks?.some((m) => m.type === 'link')) node.marks = [...(node.marks ?? []), { type: 'link', attrs: { href } }];
  return true;
}

function objectPicture(obj: Element, ctx: Ctx): Node | Node[] | null {
  const drawing = nsChild(obj, W, 'drawing');
  const drawn = drawing ? convertDrawing(drawing, ctx) : null;
  if (drawn) return drawn;
  const shape = Array.from(obj.children).find((c) => c.namespaceURI === VML && c.localName !== 'shapetype');
  if (nsChild(shape ?? null, VML, 'imagedata')) {
    const pict = convertPict(obj, ctx);
    if (pict) return pict;
  }
  const style = shape?.getAttribute('style') ?? '';
  const twips = (k: string) => { const v = intAttr(obj, W, k); return v ? Math.round(twipToPx(v)) : null; };
  const w = vmlStylePx(style, 'width') ?? twips('dxaOrig');
  const h = vmlStylePx(style, 'height') ?? twips('dyaOrig');
  if (!w || !h) { ctx.warnings.add(WARN.drawingsRemoved); return null; }
  const attrs: Record<string, unknown> = { src: placeholderImage('Object', w, h), width: w, height: h };
  const anchor = shape ? vmlAnchor(shape, style) : null;
  if (anchor) setAnchorAttrs(attrs, anchor, ctx);
  return { type: 'image', attrs };
}

// The v:shapetype a v:shape's `type="#id"` names, declared once in the part and reused.
function vmlShapeType(shape: Element): Element | null {
  const id = (shape.getAttribute('type') ?? '').replace(/^#/, '');
  if (!id) return null;
  return Array.from(shape.ownerDocument.getElementsByTagNameNS(VML, 'shapetype')).find((t) => t.getAttribute('id') === id) ?? null;
}
// The presets (o:spt) whose shape is one of VML's own elements: rectangle (also the text
// box preset), rounded one, ellipse.
const VML_SPT_ELEMENT: Record<string, string> = { 1: 'rect', 202: 'rect', 2: 'roundrect', 3: 'oval' };

// A line-preset v:shape as the v:line it draws: corner to corner of its frame, the
// diagonal `flip` picks; stroke, heads and placement carried over.
function vmlLineOfShape(shape: Element, style: string): Element {
  const line = shape.ownerDocument.createElementNS(VML, 'v:line');
  for (const a of Array.from(shape.attributes)) if (!['type', 'path', 'coordsize', 'coordorigin'].includes(a.localName)) line.setAttributeNode(a.cloneNode() as Attr);
  for (const c of Array.from(shape.children)) line.appendChild(c.cloneNode(true));
  const [w, h] = [vmlPt(style, 'width'), vmlPt(style, 'height')];
  const flip = vmlProp(style, 'flip') ?? '';
  const [fx, fy] = [/\bx\b/.test(flip), /\by\b/.test(flip)];
  line.setAttribute('from', `${fx ? w : 0}pt,${fy ? h : 0}pt`);
  line.setAttribute('to', `${fx ? 0 : w}pt,${fy ? 0 : h}pt`);
  line.setAttribute('style', style.split(';').filter((p) => !/^\s*flip\s*:/.test(p)).join(';'));
  return line;
}

// Legacy VML (w:pict): v:rect/v:oval/v:roundrect/v:shape (text box, picture, path or
// preset), v:line/v:polyline/v:curve and v:group, placed by the CSS-ish style string.
// Anything else (v:arc, v:image, a formula-driven preset) is dropped with a warning.
function convertPict(pict: Element, ctx: Ctx): Node | Node[] | null {
  // Older files picture an embedded object in a w:pict of its own.
  if (pict.localName === 'pict' && nsChild(pict, O, 'OLEObject')) {
    const bare = pict.cloneNode(true) as Element;
    nsChild(bare, O, 'OLEObject')!.remove();
    const node = convertPict(bare, ctx);
    if (!keepOle(pict, node, ctx)) ctx.warnings.add(WARN.objectsAsPictures);
    return node;
  }
  // Several drawings in one w:pict are each read as if alone.
  const parts = Array.from(pict.children).filter((c) => c.namespaceURI === VML && c.localName !== 'shapetype');
  if (parts.length > 1) return parts.flatMap((part) => {
    const one = pict.cloneNode(false) as Element;
    one.appendChild(part.cloneNode(true));
    const n = convertPict(one, ctx);
    return Array.isArray(n) ? n : n ? [n] : [];
  });
  const shape = Array.from(pict.children).find(
    (c) => c.namespaceURI === VML && ['shape', 'rect', 'oval', 'roundrect'].includes(c.localName),
  );
  const group = Array.from(pict.children).find((c) => c.namespaceURI === VML && c.localName === 'group');
  if (!shape && group) return convertVmlGroup(group, ctx);
  // Fold-mark lines ride the flag (storage/foldMarks.ts), never the zone's content.
  const vmlLine = Array.from(pict.children).find((c) => c.namespaceURI === VML && c.localName === 'line');
  if (vmlLine?.getAttribute('id')?.startsWith(FOLD_MARK_NAME)) return null;
  if (!shape && vmlLine) return convertVmlLine(vmlLine, ctx);
  const free = shape ? null : Array.from(pict.children).find((c) => c.namespaceURI === VML && (c.localName === 'polyline' || c.localName === 'curve'));
  const freeShape = free ? vmlFreeformShape(free) : null;
  if (freeShape) {
    const wrapped = pict.ownerDocument.createElementNS(W, 'w:pict');
    wrapped.appendChild(freeShape);
    return convertPict(wrapped, ctx);
  }
  if (!shape) { ctx.warnings.add(WARN.drawingsRemoved); return null; }
  // The watermark rides the page decoration (storage/pageDecor.ts), not the header's
  // content, so it must not also arrive here as a shape.
  if (shape.getAttribute('id') === WATERMARK_NAME || shape.getAttribute('id')?.startsWith(PICTURE_MARK_NAME)) return null;
  // A horizontal line rides its paragraph as a bottom rule (convertParagraph), not a shape.
  if (isHrRect(shape)) return null;

  const style = shape.getAttribute('style') ?? '';
  const w = vmlStylePx(style, 'width');
  const h = vmlStylePx(style, 'height');
  const anchor = vmlAnchor(shape, style);
  const rot = Math.round(((vmlRotation(style) % 360) + 360) % 360);
  const flip = vmlProp(style, 'flip') ?? '';

  // A v:imagedata of the shape's own is a legacy picture → an image node; one further down
  // belongs to content of a text box the shape holds.
  const imagedata = nsChild(shape, VML, 'imagedata');
  // The part is r:id, or o:relid where older VML names it so.
  const imgRel = imagedata ? ctx.rels.get(imagedata.getAttributeNS(R, 'id') || (imagedata.getAttributeNS(O, 'relid') ?? '')) : undefined;
  if (imagedata && (imgRel || !nsChild(shape, VML, 'textbox'))) {
    const path = imgRel && !imgRel.external ? resolvePart('word/', imgRel.target) : null;
    let src = path ? loadImageDataUrl(path, ctx) : null;
    // An undrawable or linked picture still holds its box, as a placeholder of that size.
    if (!src && w && h) {
      ctx.warnings.add(WARN.imagesPlaceholder);
      src = placeholderImage('Image', w, h);
    }
    if (!src) {
      ctx.warnings.add(path && ctx.files[path]
        ? WARN.imagesRemoved
        : WARN.imagesSkipped);
      return null;
    }
    const imgAttrs: Record<string, unknown> = { src };
    keptPicture(imgAttrs, path ?? undefined, ctx);
    keepLinked(imgAttrs, ctx, imagedata.getAttributeNS(R, 'href'), imagedata.getAttributeNS(R, 'id'));
    if (w) imgAttrs.width = w;
    if (h) imgAttrs.height = h;
    const alt = shape.getAttribute('alt'), href = shapeHref(shape);
    if (alt) imgAttrs.alt = alt;
    const mode = vmlColorMode(imagedata);
    if (mode) imgAttrs.colorMode = mode;
    // croptop/…: a fraction of the picture, in 65536ths where it ends in `f`; a negative one pads.
    const cut = (k: string) => {
      const v = imagedata.getAttribute(`crop${k}`)?.trim() ?? '';
      const n = parseFloat(v);
      return Number.isFinite(n) ? Math.max(0, v.endsWith('f') ? n / 65536 : n) : 0;
    };
    const crop = cropOf({ l: cut('left'), t: cut('top'), r: cut('right'), b: cut('bottom') });
    if (crop) imgAttrs.crop = crop;
    if (rot) imgAttrs.rotation = rot;
    // VML's `flip: x y` mirrors the picture, as a:xfrm's flipH/flipV.
    if (/\bx\b/.test(flip)) imgAttrs.flipH = true;
    if (/\by\b/.test(flip)) imgAttrs.flipV = true;
    if (anchor) setAnchorAttrs(imgAttrs, anchor, ctx);
    return { type: 'image', attrs: imgAttrs, ...(href ? { marks: [{ type: 'link', attrs: { href } }] } : {}) };
  }

  const textbox = nsChild(shape, VML, 'textbox');
  const txbxContent = nsChild(textbox, W, 'txbxContent');
  // A v:shape takes what it leaves out from the v:shapetype its `type` names: the
  // preset (o:spt) and the path over its coordinate space.
  const type = shape.localName === 'shape' ? vmlShapeType(shape) : null;
  const from = (name: string) => shape.getAttribute(name) || type?.getAttribute(name) || '';
  const spt = shape.getAttributeNS(O, 'spt') || type?.getAttributeNS(O, 'spt') || '';
  // A straight connector or line preset is a line from corner to corner, `flip` choosing which.
  if ((spt === '20' || spt === '32') && !txbxContent) return convertVmlLine(vmlLineOfShape(shape, style), ctx);
  const local = shape.localName === 'shape' ? VML_SPT_ELEMENT[spt] ?? 'shape' : shape.localName;
  // A freeform is a v:shape drawn by its own path over a declared coordinate space,
  // and it holds no text box — LibreOffice's .docx filter writes one that way. A path
  // that reads the shape's formulas (`@n`) cannot be drawn without them (parseVmlPath).
  const coord = from('coordsize').split(',').map(Number);
  const origin = from('coordorigin').split(',').map((v) => parseFloat(v) || 0);
  const path = local === 'shape' ? from('path') : '';
  const cmds = path && coord.length === 2 && coord[0] > 0 && coord[1] > 0 ? parseVmlPath(path) : [];
  const [ox, oy] = [origin[0] ?? 0, origin[1] ?? 0];
  // `flip` mirrors the path inside its frame, as a:xfrm's flipH/flipV mirror a custGeom.
  for (const cmd of cmds) if (cmd.c !== 'Z') cmd.p = cmd.p.map((n, i) => (i % 2
    ? (/\by\b/.test(flip) ? 2 * oy + coord[1] - n : n) : (/\bx\b/.test(flip) ? 2 * ox + coord[0] - n : n)));
  const outline = cmds.length ? fitPath(cmds, coord[0], coord[1], ox, oy) : '';
  // A rect, oval or roundrect without a text box is drawn at its size, as LibreOffice does.
  const plain = local !== 'shape' && !!w && !!h;
  if (!txbxContent && !outline && !plain) { ctx.warnings.add(WARN.drawingsRemoved); return null; }

  const attrs: Record<string, unknown> = {};
  if (outline) attrs.shapePath = outline;
  // VML names an arrow head on the stroke, per end of the path.
  const vmlStroke = nsChild(shape, VML, 'stroke');
  const vmlHead = (end: string) => !!vmlStroke && (vmlStroke.getAttribute(end) ?? 'none') !== 'none';
  const vmlHeads = pathHeadsFor(vmlHead('startarrow'), vmlHead('endarrow'));
  if (outline && vmlHeads && isOpenOutline(outline)) attrs.arrowHeads = vmlHeads;
  // VML says vertical text in the box's own style, as `layout-flow:vertical`.
  const flow = textbox?.getAttribute('style') ?? '';
  if (/layout-flow\s*:\s*vertical/.test(flow)) {
    attrs.textVertical = /mso-layout-flow-alt\s*:\s*bottom-to-top/.test(flow) ? 'up' : true;
  }
  const kind = local === 'oval' ? 'ellipse' : local === 'roundrect' ? 'roundRect' : 'textbox';
  if (kind !== 'textbox') attrs.shapeKind = kind;
  if (w) attrs.width = w;
  if (h) attrs.height = h;
  if (rot) attrs.rotation = rot;
  if (anchor) setBoxAnchorAttrs(attrs, anchor, ctx);
  // VML's counterpart of a:spAutoFit rides the text box's own style.
  if (h && !(txbxContent && /mso-fit-shape-to-text\s*:\s*t/.test(textbox?.getAttribute('style') ?? ''))) attrs.fixedHeight = true;

  // VML fills white unless `filled` or a v:fill turns it off, the shapetype's as default.
  const off = (v: string | null | undefined) => v === 'f' || v === 'false';
  const fill = off(from('filled')) || off(nsChild(shape, VML, 'fill')?.getAttribute('on')) ? null : vmlColor(from('fillcolor')) ?? '#FFFFFF';
  const stroked = from('stroked');
  const stroke = stroked === 'f' || stroked === 'false' ? null : vmlColor(from('strokecolor')) ?? '#000000';
  const swm = /^([\d.]+)\s*(pt)?$/.exec(from('strokeweight'));
  setShapeStyleAttrs(attrs, fill, stroke, swm ? parseFloat(swm[1]) : null);
  const vmlDash = stroke ? dashFromName(vmlStroke?.getAttribute('dashstyle')) : null;
  if (vmlDash) attrs.strokeDash = vmlDash;
  if (textbox) setInsetAttrs(attrs, ...vmlInsetCm(textbox.getAttribute('inset')));

  const blocks = txbxContent ? boxBlocks(txbxContent, ctx, attrs) : [];
  dropFittedHeight(attrs, blocks);
  if (h && attrs.height && !attrs.fixedHeight && !holdsNoText(blocks)) attrs.docxDrawing = withGrowingBody(attrs.docxDrawing);
  return { type: 'textBox', attrs, content: blocks.length ? blocks : [{ type: 'paragraph' }] };
}

// ---- tables -----------------------------------------------------------------

// The export bakes a region's color onto every run (it is CSS in the editor); a run
// matching the region's own color carries the style, not direct formatting. Bold rides
// the boldByDefault channel instead, so an explicitly normal run keeps its override.
function unbakeRegionColor(nodes: Node[], color: string): void {
  for (const n of nodes) {
    if (n.content) unbakeRegionColor(n.content, color);
    const ts = (n.marks ?? []).find((m) => m.type === 'textStyle');
    if (ts?.attrs?.color !== color) continue;
    delete ts.attrs.color;
    if (Object.keys(ts.attrs).length === 0) {
      n.marks = n.marks!.filter((m) => m !== ts);
      if (n.marks.length === 0) delete n.marks;
    }
  }
}

// A floating table (w:tblpPr) is out of Word's flow: what follows it starts where the
// table does. It becomes the frame holding a table both formats keep it in — the shape
// LibreOffice reads it as and writes it back from — so the blocks after it stay put.
function floatingTableBox(tbl: Element, ctx: Ctx): Node | null {
  const pos = fc(fc(tbl, 'tblPr'), 'tblpPr');
  if (!pos) return null;
  // In a columns section it stands in, and measures against, a column.
  const textCm = ctx.zone ? ctx.contentWidthCm : columnWidthCm(ctx);
  const widthCm = floatTableWidthCm(tbl, textCm);
  if (!widthCm) return null;
  const outerCm = ctx.contentWidthCm;
  // The table fills its frame, so what margins it declares are measured against that.
  ctx.contentWidthCm = widthCm;
  let table: Node | null;
  ctx.framedTable = tbl;
  try { table = convertTable(tbl, ctx); } finally { ctx.contentWidthCm = outerCm; }
  if (!table) return null;
  const { side: wrap, xCm } = floatTableX(pos, widthCm, textCm, ctx);
  const attrs: Record<string, unknown> = {
    width: framePx(cmToPx(widthCm)),
    // The wrap names the side the frame sits on; text runs on both of a floating table's.
    wrap,
    wrapSide: 'both',
    // No ring of its own: the cells' own margins are the whole inset a table has. Nor
    // an outline or a fill — only the table's own borders and shading are drawn.
    paddingCm: 0,
    strokeColor: null,
    fillColor: null,
  };
  if (xCm != null && Math.abs(xCm) > 0.01) attrs.wrapOffset = round2(xCm);
  const yCm = twipToCm(intAttr(pos, W, 'tblpY') ?? 0);
  // w:vertAnchor names what the offset counts from: the page, the text it rides, or the page's
  // text area, which is also what a file naming none means (probed). A place named there
  // instead of an offset (centre, bottom) is kept as its word: the text decides the height.
  const anchor = pos.getAttributeNS(W, 'vertAnchor') ?? (ctx.zone ? 'text' : 'margin');
  const spec = pos.getAttributeNS(W, 'tblpYSpec') ?? '';
  const named = !ctx.zone && /^(center|bottom|outside)$/.test(spec);
  if (anchor !== 'text') {
    attrs[anchor === 'page' ? 'wrapFromPage' : 'wrapFromBody'] = true;
    if (named) keepAlign(attrs, { v: [anchor, spec] });
    else attrs.wrapOffsetY = round2(yCm);
  } else if (Math.abs(yCm) > 0.01) attrs.wrapOffsetY = round2(yCm);
  const from = (name: string) => round2(twipToCm(intAttr(pos, W, name) ?? 0));
  const side = from('leftFromText') || from('rightFromText');
  const dist = gapOf(from('topFromText'), from('bottomFromText'), side, side);
  if (dist != null) attrs.wrapDist = dist;
  const raw = table.attrs?.docxRaw as TableRawEl[] | undefined;
  if (raw) table.attrs!.docxRaw = keyTableRaw(raw, tableRawKeys(table, attrs));
  return { type: 'textBox', attrs, content: [table] };
}

// Whether a floating table starts at its paragraph (Word writes no offset as 1) and leaves no
// text the inch Word wants beside it: it lies as one in the flow, which goes on over the pages,
// as Word's floating one.
function fillsLine(tbl: Element, ctx: Ctx): boolean {
  const pos = fc(fc(tbl, 'tblPr'), 'tblpPr');
  if (!pos || pos.getAttributeNS(W, 'vertAnchor') !== 'text' || pos.getAttributeNS(W, 'tblpYSpec')) return false;
  const y = intAttr(pos, W, 'tblpY') ?? 0, textCm = columnWidthCm(ctx), widthCm = floatTableWidthCm(tbl, textCm);
  if (y < 0 || y > 1 || !widthCm) return false;
  const { side, xCm } = floatTableX(pos, widthCm, textCm, ctx);
  const left = side === 'left' ? xCm ?? 0 : textCm - widthCm - (xCm ?? 0);
  return Math.max(left, textCm - left - widthCm) < 2.54;
}

// Where a floating table stands across the page: its left edge from the text column's, null
// flush with `side`. A w:tblpXSpec wins over w:tblpX; inside and outside are read as on an
// odd page, and a file naming no w:horzAnchor means the column.
function floatTableX(pos: Element, widthCm: number, textCm: number, ctx: Ctx): { side: 'left' | 'right'; xCm: number | null } {
  const at = (name: string) => pos.getAttributeNS(W, name) ?? '';
  const share = ({ left: 0, inside: 0, center: 0.5, right: 1, outside: 1 } as Record<string, number>)[at('tblpXSpec')];
  const page = at('horzAnchor') === 'page';
  // The margins of a columns section hold all its columns, a wide table's whole room.
  const inColumn = widthCm <= textCm + 0.005 && textCm < ctx.contentWidthCm;
  const area = page ? ctx.leftMarginCm + ctx.contentWidthCm + ctx.rightMarginCm : at('horzAnchor') === 'margin' && !inColumn ? ctx.contentWidthCm : textCm;
  let xCm = (share != null ? (area - widthCm) * share : twipToCm(intAttr(pos, W, 'tblpX') ?? 0)) - (page ? ctx.leftMarginCm : 0);
  // A header's frame placed on the page has no side to stand flush with.
  if (share === 1 && area === textCm && !(ctx.zone && at('vertAnchor') === 'page')) return { side: 'right', xCm: null };
  // Which column holds the anchor is not known here: one that fits stays inside its own.
  if (inColumn && page) xCm = Math.min(xCm, textCm - widthCm);
  return { side: textCm < ctx.contentWidthCm || xCm + widthCm / 2 <= textCm / 2 + 0.005 ? 'left' : 'right', xCm };
}

// A frame with no x of its own stands at its paragraph's text edge, a floating table at the
// column's: beside an indent it takes an x, and one at the indent (as the export writes it) none.
function besideIndent(box: Node, host: Node, ctx: Ctx): Node {
  const a = box.attrs!, right = a.wrap === 'right', indent = host.attrs?.[right ? 'indentRight' : 'indent'];
  const room = ctx.contentWidthCm - Number(a.width) * 2.54 / 96, edge = right ? room - Number(indent) : Number(indent);
  if (typeof indent !== 'number' || !indent || (right && ctx.sectionCols)) return box;
  if (typeof a.wrapOffset !== 'number') return movedFrameRaw(box, { ...a, wrapOffset: right ? round2(room) : 0 });
  return Math.abs(a.wrapOffset - edge) < 0.015 ? movedFrameRaw(box, { ...a, wrapOffset: null }) : box;
}

// w:tblW w:type="pct" is a share of the text width — fiftieths of a percent, or a
// literal "50%" — and the grid is then only the columns' weights, not a width. Returns
// the share as a fraction; null where the element declares no percentage.
function tblWidthFraction(tblW: Element | null): number | null {
  if (!tblW || (tblW.getAttributeNS(W, 'type') ?? 'dxa') !== 'pct') return null;
  const m = /^(\d+(?:\.\d+)?)(%?)$/.exec((tblW.getAttributeNS(W, 'w') ?? '').trim());
  if (!m) return null;
  const v = m[2] ? Number(m[1]) : Number(m[1]) / 50;
  return Number.isFinite(v) && v > 0 ? Math.min(1, v / 100) : null;
}

// A floating table's own width: what w:tblW declares, else the sum of its grid.
function floatTableWidthCm(tbl: Element, contentCm: number): number | null {
  const tblW = fc(fc(tbl, 'tblPr'), 'tblW');
  const pct = tblWidthFraction(tblW);
  if (pct != null) return contentCm * pct;
  const declared = tblW && (tblW.getAttributeNS(W, 'type') ?? 'dxa') === 'dxa' ? intAttr(tblW, W, 'w') : null;
  const grid = fc(tbl, 'tblGrid');
  const gridTwip = grid ? fcAll(grid, 'gridCol').reduce((a, g) => a + (intAttr(g, W, 'w') ?? 0), 0) : 0;
  const twip = declared && declared > 0 ? declared : gridTwip;
  return twip > 0 ? twipToCm(twip) : null;
}

const gridSpan = (tcPr: Element | null): number => cellSpan(fc(tcPr, 'gridSpan')?.getAttributeNS(W, 'val'));
// w:gridBefore/w:gridAfter: grid columns a row leaves without a cell.
const gridSkip = (tr: Element, side: 'gridBefore' | 'gridAfter'): number =>
  Math.max(0, Math.min(IMPORT_LIMITS.tableSpan, intAttr(fc(fc(tr, 'trPr'), side), W, 'val') ?? 0));

// The grid's column widths in twips, null without a grid. A column it gives none (w:w is 0
// then, ECMA-376 17.4.16) takes the widest w:tcW in it, as a fixed layout does
// (17.18.87); what no cell states either shares the rest of the table.
function gridWeights(tbl: Element, contentCm: number): number[] | null {
  const cols = fcAll(fc(tbl, 'tblGrid') ?? tbl, 'gridCol').map((g) => Math.max(0, intAttr(g, W, 'w') ?? 0));
  if (cols.length && cols.every(Boolean)) return cols;
  const tblW = fc(fc(tbl, 'tblPr'), 'tblW'), content = cmToTwips(contentCm), pct = tblWidthFraction(tblW);
  const declared = tblW && (tblW.getAttributeNS(W, 'type') ?? 'dxa') === 'dxa' ? intAttr(tblW, W, 'w') ?? 0 : 0;
  const total = pct != null ? content * pct : declared > 0 ? declared : content;
  const stated: { col: number; span: number; w: number }[] = [];
  let count = cols.length;
  for (const tr of fcAll(tbl, 'tr')) {
    let col = gridSkip(tr, 'gridBefore');
    for (const tc of fcAll(tr, 'tc')) {
      const tcPr = fc(tc, 'tcPr'), tcW = fc(tcPr, 'tcW'), span = gridSpan(tcPr);
      const share = tblWidthFraction(tcW);
      const w = share != null ? share * total : tcW && (tcW.getAttributeNS(W, 'type') ?? 'dxa') === 'dxa' ? intAttr(tcW, W, 'w') ?? 0 : 0;
      if (w > 0) stated.push({ col, span, w });
      col += span;
    }
    if (!cols.length) count = Math.max(count, col + gridSkip(tr, 'gridAfter'));
  }
  if (!stated.length) return cols.length ? cols.map((w) => w || 1) : null;
  const out = Array.from({ length: count }, (_, i) => cols[i] ?? 0);
  const open = new Set(out.flatMap((w, i) => (w ? [] : [i])));
  for (const { col, span, w } of stated) if (span === 1 && open.has(col)) out[col] = Math.max(out[col], w);
  const fill = (at: number[], w: number) => {
    const free = at.filter((i) => out[i] === 0), rest = w - at.reduce((a, i) => a + (out[i] ?? 0), 0);
    if (rest > 0) for (const i of free) out[i] = rest / free.length;
  };
  for (const { col, span, w } of stated) if (span > 1) fill(Array.from({ length: span }, (_, i) => col + i), w);
  fill(out.map((_, i) => i), total);
  return out.map((w) => Math.round(w || total / count));
}

function convertTable(tbl: Element, ctx: Ctx): Node | null {
  // A nested table is no part of the outer one's style.
  const outer = ctx.cellLists;
  ctx.cellLists = new Map();
  let table: Node | null;
  try { table = inTableStyle(ctx, ctx.styles.base, () => { const now = buildTable(tbl, ctx); return now && withFormerFormats(now, tbl, ctx); }); } finally { ctx.cellLists = outer; }
  if (table && sdtRef(tbl)) table.attrs = { ...table.attrs, docxSdt: sdtRef(tbl) };
  return table;
}

// What w:tblPrChange, w:trPrChange and w:tcPrChange say a table was, read by the table's own
// reader from the former properties over the cells it has now.
function withFormerFormats(now: Node, tbl: Element, ctx: Ctx): Node {
  const lines = fcAll(tbl, 'tr'), changeOf = (el: Element, name: string) => fc(fc(el, name), `${name}Change`);
  const rowChange = (tr: Element) => changeOf(tr, 'trPr') ?? fcAll(tr, 'tc').map((tc) => changeOf(tc, 'tcPr')).find(Boolean);
  const any = changeOf(tbl, 'tblPr') ?? lines.map(rowChange).find(Boolean);
  if (!any) return now;
  // The grid is the present one: no record of a change says which cells it split or merged.
  const GRID = ['gridBefore', 'gridAfter', 'gridSpan', 'vMerge'];
  const copy = (el: Element, name: string, parts: (Element | null)[]): Element => {
    const out = el.cloneNode(false) as Element, pr = fc(el, name), change = changeOf(el, name);
    const old = (change ? fc(change, name) : pr)?.cloneNode(true) as Element | undefined ?? (pr && pr.cloneNode(false) as Element);
    if (old && change) for (const n of GRID) { fc(old, n)?.remove(); const kept = fc(pr, n); if (kept) old.appendChild(kept.cloneNode(true)); }
    for (const part of [old, ...parts]) if (part) out.appendChild(part);
    return out;
  };
  const was = copy(tbl, 'tblPr', [fc(tbl, 'tblGrid')?.cloneNode(true) as Element, ...lines.map((tr) => copy(tr, 'trPr', [fc(tr, 'tblPrEx')?.cloneNode(true) as Element,
    ...fcAll(tr, 'tc').map((tc) => copy(tc, 'tcPr', [tbl.ownerDocument.createElementNS(W, 'p')]))]))]);
  const framed = ctx.framedTable;
  if (framed === tbl) ctx.framedTable = was;
  // Beside the table for as long as it is read, whose place says what widths go by.
  tbl.after(was);
  let before: Node | null;
  try { before = buildTable(was, { ...ctx, cellLists: new Map() }); } finally { was.remove(); ctx.framedTable = framed; }
  const record = (node: Node, old: Node | undefined, change: Element) => {
    // Kept with the next block is read from the text, which the copy has none of.
    const format = old && tableDifference({ ...old, attrs: { ...old.attrs, keepNext: node.attrs?.keepNext } }, node);
    if (format) node.attrs = { ...node.attrs, revFormat: { id: change.getAttributeNS(W, 'id') ?? '', author: change.getAttributeNS(W, 'author') ?? '', date: docxTime(change), old: { ...(node.attrs?.revFormat as RevFormat | undefined)?.old, ...format } } };
  };
  record(now, before ?? undefined, any);
  // Rows and cells without a change of their own follow the table's.
  const drawn = lines.filter((tr) => fc(tr, 'tc'));
  now.content?.forEach((row, r) => {
    const old = before?.content?.[r], tr = now.content!.length === drawn.length ? drawn[r] : undefined;
    record(row, old, (tr && rowChange(tr)) ?? any);
    // A cell merged into the one above is none of ours; one standing for a grid gap has no w:tc.
    const own = tr ? fcAll(tr, 'tc').filter((tc) => { const v = fc(fc(tc, 'tcPr'), 'vMerge'); return !v || wVal(v) === 'restart'; }) : [];
    const lead = (row.content?.[0].attrs?.docxRaw as TableRawEl[] | undefined)?.[0]?.n === 'gridGap' ? 1 : 0;
    row.content?.forEach((cell, c) => { const tc = own[c - lead]; record(cell, old?.content?.[c], (tc && changeOf(tc, 'tcPr')) ?? (tr && rowChange(tr)) ?? any); });
  });
  return now;
}

// Reads with a table's view of the styles, its style under every paragraph style's chain.
function inTableStyle<T>(ctx: Ctx, styles: DocxStyles, read: () => T): T {
  const outer = ctx.styles;
  ctx.styles = styles;
  try { return read(); } finally { ctx.styles = outer; }
}

// The table's own cell margins: direct before the table style's.
function docxCellPadding(tbl: Element, styleId: string | null, ctx: Ctx): CellPadding | null {
  return cellPaddingAttr(cellMarginsCm([fc(fc(tbl, 'tblPr'), 'tblCellMar'), ctx.styles.tableCellMar(styleId)]));
}

function buildTable(tbl: Element, ctx: Ctx): Node | null {
  const useWeights = gridWeights(tbl, ctx.cellWidthCm ?? columnWidthCm(ctx));

  const styleEl = fc(fc(tbl, 'tblPr'), 'tblStyle');
  const styleId = styleEl ? wVal(styleEl) : null;
  const pad = docxCellPadding(tbl, styleId, ctx);
  const padBase = pad ?? DEFAULT_CELL_PADDING;

  // The table's own w:tblBorders, then its style's; a side nobody declares is not drawn
  // (Word's Normal Table has no border — its on-screen gridlines are not printed).
  const tblBorders = fc(fc(tbl, 'tblPr'), 'tblBorders');
  const tblBorderEls = [tblBorders, ...ctx.styles.tableBorders(styleId)];

  const rows: Node[] = [];
  const pending: (Node | null)[] = []; // origin cell per grid column, for vMerge spans
  const trs = fcAll(tbl, 'tr');

  // The table style's conditional areas paint what only the style declares, so they are
  // baked into the cells: a foreign style is not in the editor's registry, which is where
  // an assigned table style's regions otherwise come from (refreshTableStyles).
  const conds = ctx.styles.tableConditional(styleId);
  // Under every area lies the style's whole-table shading (probed: it fills the body
  // rows a band leaves alone); the table's own w:tblPr/w:shd LibreOffice does not draw.
  const styleShd = ctx.styles.tableCellProp(styleId, 'shd');
  const styleFill = shadingFill(styleShd);
  const styleTcMar = ctx.styles.tableCellProp(styleId, 'tcMar');
  const styleVAlign = ctx.styles.tableCellProp(styleId, 'vAlign');
  const flags = docxLookFlags(fc(tbl, 'tblPr'));
  // The text formatting of the style and its areas, per set of areas a cell lies in.
  const views = new Map<string, DocxStyles>();
  const cellStyles = (areas: CondArea[]) => {
    const key = areas.map((a) => a.el.getAttributeNS(W, 'type')).join();
    if (!views.has(key)) views.set(key, ctx.styles.base.inTableStyle(styleId, areas.map((a) => a.el), ctx.tableStyleYields));
    return views.get(key)!;
  };
  const band = ctx.styles.tableBandSize(styleId);
  // A registry style instead is name-only (our own export): its regions are re-derived
  // per cell from name + look + grid position. A file carrying w:tblStylePr wins above.
  const named = ctx.styles.tableStyleName(styleId);
  const look = docxTableLook(fc(tbl, 'tblPr'));
  const regStyle = !conds.size && named ? builtinTableStyles()[named] : undefined;
  const regLook = parseTableLook(look);
  const gridCols = useWeights?.length
    ?? Math.max(1, ...trs.map((tr) => fcAll(tr, 'tc').reduce((n, tc) => n + gridSpan(fc(tc, 'tcPr')),
      gridSkip(tr, 'gridBefore') + gridSkip(tr, 'gridAfter'))));
  // Where a row has no cell nothing is drawn: an empty cell without borders stands in, so
  // the grid stays rectangular without a normalizer adding a bordered one.
  const gap = (col: number, span: number): Node => {
    const attrs: Record<string, unknown> = { colspan: span, rowspan: 1,
      borderTop: 'none', borderBottom: 'none', borderLeft: 'none', borderRight: 'none', docxRaw: [{ n: 'gridGap' }] };
    if (useWeights) attrs.colwidth = useWeights.slice(col, col + span);
    return { type: 'tableCell', attrs, content: [{ type: 'paragraph' }] };
  };
  // A row's w:cantSplit or w:tblHeader: its own, else its table style's.
  const rowFlag = (tr: Element, row: number, name: string): boolean => {
    const own = fc(fc(tr, 'trPr'), name);
    return own ? onOff(own) : styleRowFlag(name, conds.size ? condAreasFor(conds, flags, band, { row, rowEnd: row + 1, col: 0, colEnd: gridCols }, trs.length, gridCols) : [],
      ctx.styles.tableRowProp(styleId, name));
  };
  const tableShaded = !!fc(fc(tbl, 'tblPr'), 'shd') || trs.some((tr) => fc(fc(tr, 'tblPrEx'), 'shd'));
  for (let ri = 0; ri < trs.length; ri++) {
    const tr = trs[ri];
    // w:tblHeader is a row property only (the table's `repeatHeader`): its cells stay plain.
    const cells: Node[] = [];
    const reaching: Node[] = []; // merged cells from above, one entry per cell of this row they cover
    const lead = Math.min(gridSkip(tr, 'gridBefore'), gridCols - 1);
    // A row's first and last cell take the table's left and right border, where
    // w:gridBefore/w:gridAfter leave grid columns empty too (probed in LibreOffice).
    const rowCols = fcAll(tr, 'tc').reduce((n, tc) => n + gridSpan(fc(tc, 'tcPr')), lead);
    let col = lead;
    for (const tc of fcAll(tr, 'tc')) {
      const tcPr = fc(tc, 'tcPr');
      const colspan = gridSpan(tcPr);
      const vMergeEl = fc(tcPr, 'vMerge');
      const vMerge = vMergeEl ? wVal(vMergeEl) ?? 'continue' : null;
      if (vMerge && vMerge !== 'restart') {
        const origin = pending[col];
        if (origin) { origin.attrs!.rowspan = ((origin.attrs!.rowspan as number) || 1) + 1; reaching.push(origin); }
        trackRanges(tc, ctx);
        col += colspan;
        continue; // covered cell — dropped, span folded into its origin
      }
      const rowEnd = ri + (vMerge === 'restart' ? vMergeRows(trs, ri, col) : 1);
      const box: GridBox = { row: ri, col, rowEnd, colEnd: col + colspan };
      const areasAt = (at: GridBox) => (conds.size ? condAreasFor(conds, flags, band, at, trs.length, gridCols) : []);
      const areas = areasAt(box), foot = footAreas(areas, box, areasAt);
      const styled = regStyle ? resolveTableCell(regStyle, {
        row: ri, col, rowSpan: rowEnd - ri, colSpan: colspan, rows: trs.length, cols: gridCols,
      }, regLook) : null;
      const ownShd = fc(tcPr, 'shd');
      const bg = ownShd ? shadingFill(ownShd) : condFill(areas, styleFill);
      // A bold region renders bold by default (CSS): only an explicitly normal run gets
      // fontWeight:normal. The header shade does too, but there every run not bold does.
      const ownSides = cellOwnMargins(fc(tcPr, 'tcMar'), marginAreas(areas, box, areasAt), styleTcMar);
      const spanTwip = useWeights?.slice(col, col + colspan).reduce((a, b) => a + b, 0);
      const outerCellCm = ctx.cellWidthCm;
      const outerShade = ctx.shadeBold;
      ctx.cellWidthCm = (spanTwip ? twipToCm(spanTwip) : ctx.contentWidthCm * colspan / gridCols)
        - (ownSides[1] ?? padBase[1]) - (ownSides[3] ?? padBase[3]);
      ctx.shadeBold = bg === HEADER_SHADE && styled?.text.bold !== true;
      let blocks: Node[];
      try {
        blocks = inTableStyle(ctx, cellStyles(areas), () => convertBlocks(Array.from(tc.children), ctx, 'cell', styled?.text.bold === true));
      } finally { ctx.cellWidthCm = outerCellCm; ctx.shadeBold = outerShade; }
      if (styled?.text.color) unbakeRegionColor(blocks, styled.text.color);
      const attrs: Record<string, unknown> = { colspan, rowspan: 1 };
      if (styled?.regions.length) attrs.region = styled.regions.join(' ');
      if (bg) attrs.backgroundColor = bg;
      const vAlign = cellVAlign(fc(tcPr, 'vAlign'), areas, styleVAlign);
      if (vAlign) attrs.verticalAlign = vAlign;
      for (const [name, attr] of [['noWrap', 'noWrap'], ['tcFitText', 'fitText']]) {
        const el = fc(tcPr, name);
        if (el && onOff(el)) attrs[attr] = true;
      }
      // w:textDirection — text turned a quarter; the East Asian forms read as their turn.
      const flowEl = fc(tcPr, 'textDirection');
      const flow = flowEl ? wVal(flowEl) : null;
      if (flow === 'btLr' || flow === 'tbRl' || flow === 'tbRlV') attrs.textFlow = flow === 'btLr' ? 'btLr' : 'tbRl';
      // The cell's margins (w:tcMar, the style's too), kept only where they differ from the table's.
      const ownPad = cellPaddingAttr(ownSides, padBase);
      if (ownPad) attrs.cellPadding = ownPad;
      // Per side: the table's borders, then each conditional area over them, then the
      // cell's own w:tcBorders. An edge of the box a layer covers takes that layer's
      // outer side, anything inside it the layer's insideH/insideV.
      const tcBorders = fc(tcPr, 'tcBorders');
      const table: GridBox = { row: 0, col: lead, rowEnd: trs.length, colEnd: rowCols };
      const resolve = (side: CellSide) => {
        const { value, from } = cellBorderSide(tblBorderEls, table, side === 'bottom' ? foot : areas, tcBorders, box, side);
        links = mergeThemeNotes(links, themeLinkOf(from, 'color', `tcBorders.${side}.color`));
        return value === undefined ? 'none' : value;
      };
      let links = themeNoteOf(tcPr);
      const sides: [string, string | null][] = [
        ['borderTop', resolve('top')], ['borderBottom', resolve('bottom')],
        ['borderLeft', resolve('left')], ['borderRight', resolve('right')],
      ];
      // undefined (nothing declared) and null (= editor default) both leave the attr off.
      for (const [attr, v] of sides) if (typeof v === 'string') attrs[attr] = v;
      // The cell's diagonal lines; a style's are not read.
      for (const [attr, name] of [['diagonalDown', 'tl2br'], ['diagonalUp', 'tr2bl']] as const) {
        const el = fc(tcBorders, name);
        const v = docxBorderAttr(el);
        if (v === null) attrs[attr] = borderValue(0.5, '#000000');
        else if (v && v !== 'none') attrs[attr] = v;
      }
      if (useWeights) attrs.colwidth = useWeights.slice(col, col + colspan);
      // A `= …` field in the cell is Word's table formula; its cached result is already
      // the cell's text, so only the formula itself moves onto the cell.
      // In a struck row the formula goes with that, and stays the cell's own until then.
      const rowGone = !!fc(fc(tr, 'trPr'), 'del');
      const { formula, format } = cellFormulaOf(tc, ctx.formulaSigns, rowGone ? undefined : (i) => !deletionAround(i));
      if (!rowGone) markFormerFormula(tc, blocks, ctx.formulaSigns);
      const raw = readTableRaw('cell', tcPr).filter((e) => e.n !== 'shd' || drawsShading(e) || (tableShaded && !bg)).filter((e) => e.n !== THEME_NOTE);
      // What a table style or the table itself gives the cell keeps its link to the theme too.
      const fillLink = bg && !ownShd ? [...areas.map((a) => fc(fc(a.el, 'tcPr'), 'shd')).reverse(), styleShd]
        .map((el) => themeLinkOf(el, 'fill', 'shd.fill')).find((l) => linksColor(l, bg)) : undefined;
      links = mergeThemeNotes(links, fillLink);
      if (links) raw.unshift({ n: THEME_NOTE, a: { val: links } });
      if (raw.length) attrs.docxRaw = keyTableRaw(raw, cellRawKeys(attrs));
      if (sdtRef(tc)) attrs.docxSdt = sdtRef(tc);
      if (formula) attrs.formula = formula;
      if (formula && format) attrs.cellFormat = format;
      const lineNames = [['cellIns', 'insertion'], ['cellDel', 'deletion']];
      const revMark = revMarkIn(tcPr, lineNames) ?? revMarkIn(tcPr, lineNames, undefined, EDENTEXT_NS);
      if (revMark) attrs.revMark = revMark;
      const former = tcPr && fcAll(tcPr, 'formerSpan', EDENTEXT_NS)[0], span = former && ['cols', 'rows'].map((n) => intAttr(former, W, n) ?? 0);
      if (former && span!.every((n) => n > 0)) attrs.revFormat = { ...revMarkIn(tcPr, [['formerSpan', 'insertion']], undefined, EDENTEXT_NS)!.insertion, old: { type: 'tableCell', attrs: {}, span } };
      // An empty last paragraph after a table renders at zero height in this format; the
      // export's 1pt one after a drawn empty paragraph (`cellBlocksToDocx`) goes too.
      const tail = blocks[blocks.length - 1];
      if (collapsesInCell(blocks) || (tail?.type === 'paragraph' && !tail.content?.length
        && tail.attrs?.lineHeight === '1pt' && collapsesInCell(blocks.slice(0, -1)))) blocks.pop();
      const cell: Node = { type: 'tableCell', attrs, content: blocks.length ? blocks : [{ type: 'paragraph' }] };
      cells.push(cell);
      for (let c = col; c < col + colspan; c++) pending[c] = vMerge === 'restart' ? cell : null;
      col += colspan;
    }
    if (cells.length && lead) cells.unshift(gap(0, lead));
    if (cells.length && col < gridCols) cells.push(gap(col, gridCols - col));
    // A row merged cells fill whole goes, and they are that row shorter.
    if (cells.length === 0) {
      for (const origin of reaching) origin.attrs!.rowspan = (origin.attrs!.rowspan as number) - 1;
      continue;
    }
    const row: Node = { type: 'tableRow', content: cells };
    const trHeight = fc(fc(tr, 'trPr'), 'trHeight');
    const h = intAttr(trHeight, W, 'val');
    if (h && h > 0) row.attrs = { rowHeight: Math.round(twipToPx(h) * 100) / 100 };
    if (h && h > 0 && trHeight?.getAttributeNS(W, 'hRule') === 'exact') row.attrs = { ...row.attrs, fixedHeight: true };
    const whole = rowFlag(tr, ri, 'cantSplit'), inherits = ['cantSplit', 'tblHeader'].filter((n) => !fc(fc(tr, 'trPr'), n) && (n === 'cantSplit' ? whole : rowFlag(tr, ri, n)));
    if (whole) row.attrs = { ...row.attrs, cantSplit: true };
    // Our export marks a struck row holding text that stays in its first cell.
    const revMark = { ...revMarkIn(fc(tr, 'trPr'), [['ins', 'insertion'], ['del', 'deletion']], ctx.moveNames), ...revMarkIn(fc(fcAll(tr, 'tc')[0], 'tcPr'), [['rowDel', 'deletion']], undefined, EDENTEXT_NS) };
    if (revMark.insertion || revMark.deletion) row.attrs = { ...row.attrs, revMark };
    const raw = [...readTableRaw('row', tr), ...readTableRaw('row', fc(tr, 'trPr'))];
    if (inherits.length) raw.unshift({ n: BY_STYLE, a: { val: inherits.join(' ') } });
    if (raw.length) row.attrs = { ...row.attrs, docxRaw: raw };
    if (sdtRef(tr)) row.attrs = { ...row.attrs, docxSdt: sdtRef(tr) };
    rows.push(row);
  }
  if (rows.length === 0) return null;
  // Word mirrors a table by its own w:bidiVisual alone, and w:left then names the
  // leading side, which is what a cell's left is here. This editor's earlier files
  // carried the direction on the section only and wrote the sides as drawn.
  const bidiVisual = fc(fc(tbl, 'tblPr'), 'bidiVisual') ?? ctx.styles.tableBidiVisual(styleId);
  const drawnSides = !bidiVisual && ctx.sectionDir && ctx.pageRtl;
  const rtl = bidiVisual ? onOff(bidiVisual) : drawnSides;
  if (drawnSides) for (const row of rows) for (const cell of row.content ?? []) swapCellSides(cell.attrs!);
  const attrs: Record<string, unknown> = { ...(tableMargins(tbl, useWeights, ctx, padBase[3], rtl && !drawnSides, rtl ? null : flowFloatPos(tbl, ctx)) ?? {}) };
  if (pad) attrs.cellPadding = pad;
  if (drawnSides) swapCellSides(attrs);
  // Cell margins are drawn sides even in a mirrored table, unlike its borders.
  else if (rtl) for (const a of [attrs, ...rows.flatMap((row) => (row.content ?? []).map((cell) => cell.attrs!))]) swapCellPadding(a);
  if (rtl !== ctx.pageRtl) attrs.dir = rtl ? 'rtl' : 'ltr';
  // w:tblHeader: Word repeats the leading run of rows carrying it at the top of every page
  // the table continues on; a flag on a later row does nothing.
  let headerRows = 0;
  while (headerRows < trs.length && rowFlag(trs[headerRows], headerRows, 'tblHeader')) headerRows++;
  if (headerRows) attrs.repeatHeader = headerRowAttr(headerRows);
  // Every paragraph kept with the next keeps the table with the block after it, as
  // LibreOffice reads it (probed: such a table moves whole with its caption).
  if (tableKeepsNext(rows)) attrs.keepNext = true;
  for (const [name, attr] of [['tblCaption', 'altTitle'], ['tblDescription', 'altText']]) {
    const el = fc(fc(tbl, 'tblPr'), name), v = el && wVal(el);
    if (v) attrs[attr] = v;
  }
  // Only a declared w:tblLayout="autofit" is kept as a lasting autofit (tableAutofit.ts):
  // Word's implicit one, on nearly every table, would re-lay a file's columns on any edit.
  const layout = fc(fc(tbl, 'tblPr'), 'tblLayout');
  if (layout && layout.getAttributeNS(W, 'type') === 'autofit') {
    attrs.autofit = (tblWidthFraction(fc(fc(tbl, 'tblPr'), 'tblW')) ?? 0) >= 0.995 ? 'window' : 'content';
  }
  if (named) {
    attrs.tableStyle = named;
    // '' is a declared all-off look — dropping it would revert to the default look.
    if (look != null) attrs.tableLook = look;
  }
  for (const row of rows) if (row.attrs?.docxRaw) row.attrs.docxRaw = keyTableRaw(row.attrs.docxRaw as TableRawEl[], rowRawKeys(row, attrs));
  const placed = !rtl && !!flowFloatPos(tbl, ctx);
  const raw = readTableRaw('table', fc(tbl, 'tblPr')).filter((e) => (e.n === 'tblW' ? attrs.autofit !== 'window'
    : e.n === 'tblInd' || (e.n === 'jc' && placed) ? placed
    : e.n === 'jc' ? /^(left|start)$/.test(e.a!.val) && !!ctx.styles.tableJc(styleId)
    : (e.n === 'tblpPr' && ctx.framedTable !== tbl) || keptOfTable(e)));
  if (attrs.align && !placed && !fc(fc(tbl, 'tblPr'), 'jc')) raw.unshift({ n: BY_STYLE, a: { val: 'jc' } });
  if (raw.length) attrs.docxRaw = keyTableRaw(raw, tableRawKeys({ type: 'table', attrs, content: rows }));
  return Object.keys(attrs).length ? { type: 'table', attrs, content: rows } : { type: 'table', content: rows };
}

// Whether a w:shd says more than the plain fill the editor keeps: a pattern or its colour.
const drawsShading = (e: TableRawEl) => !/^(clear|nil)$/.test(e.a!.val) || /^(?!auto)/.test(e.a!.color ?? 'auto');

// Whether a table property says something the export would not write by itself.
function keptOfTable({ n, a = {} }: TableRawEl): boolean {
  if (n === 'tblCellSpacing') return parseFloat(a.w) !== 0 && /^(dxa|pct)$/.test(a.type ?? 'dxa');
  if (n === 'shd') return !/^(clear|nil)$/.test(a.val) || /^(?!auto)/.test(a.fill ?? 'auto');
  // The export writes a place in whole hundredths of a centimetre, with one gap on both sides.
  const exact = ['tblpX', 'tblpY', 'topFromText', 'bottomFromText', 'leftFromText'].every((k) => a[k] === String(Math.round(cmToTwips(round2(twipToCm(Number(a[k])))))));
  return n !== 'tblpPr' || a.horzAnchor !== 'margin' || !/^(text|page)$/.test(a.vertAnchor ?? '') || !!a.tblpXSpec || !!a.tblpYSpec
    || !exact || a.leftFromText !== a.rightFromText;
}

// A cell's (or table's) left and right borders and margins change places.
function swapCellSides(attrs: Record<string, unknown>): void {
  const { borderLeft, borderRight } = attrs;
  const turned = (path: string) => path.replace(/\.(left|right)\./, (_, side: string) => (side === 'left' ? '.right.' : '.left.'));
  if (Array.isArray(attrs.docxRaw)) attrs.docxRaw = (attrs.docxRaw as TableRawEl[]).map((e) => (e.n === THEME_NOTE ? { ...e, a: { val: pickThemeNote(e.a!.val, turned)! } } : e));
  delete attrs.borderLeft;
  delete attrs.borderRight;
  if (borderRight != null) attrs.borderLeft = borderRight;
  if (borderLeft != null) attrs.borderRight = borderLeft;
  swapCellPadding(attrs);
}

function swapCellPadding(attrs: Record<string, unknown>): void {
  const p = attrs.cellPadding;
  if (Array.isArray(p)) attrs.cellPadding = [p[0], p[3], p[2], p[1]];
}

// Word's w:tblLook → the editor's tableLook attr (its band flags are inverted).
// null when the file declares none, so the default look applies.
function docxTableLook(tblPr: Element | null): string | null {
  if (!fc(tblPr, 'tblLook')) return null;
  const f = docxLookFlags(tblPr);
  return tableLookAttr({
    headerRow: f.firstRow, lastRow: f.lastRow, firstColumn: f.firstCol,
    lastColumn: f.lastCol, bandedRow: f.hBand, bandedColumn: f.vBand,
  });
}

// The place of a floating table that stays in the flow, as every one in a cell does.
const flowFloatPos = (tbl: Element, ctx: Ctx) => (ctx.framedTable === tbl ? null : fc(fc(tbl, 'tblPr'), 'tblpPr'));

// A table narrower than the text: w:tblInd indents its leading edge (the right one when
// `mirrored`) unless w:jc centres it or sets it at the trailing edge; the width is the grid
// or w:tblW. Below compatMode 15 a declared indent is to the cell's text (tblIndIsToText).
function tableMargins(tbl: Element, weights: number[] | null, ctx: Ctx, leftPadCm: number, mirrored = false, float: Element | null = null): { marginLeft?: number; marginRight?: number; align?: string } | null {
  const tblPr = fc(tbl, 'tblPr');
  const content = ctx.contentWidthCm;
  const dxa = (el: Element | null) => (el?.getAttributeNS(W, 'type') ?? 'dxa') === 'dxa' ? intAttr(el, W, 'w') : null;
  // Only a declared w:tblInd (direct or the named table style's) is to the text (probed).
  const tblInd = fc(tblPr, 'tblInd') ?? ctx.styles.tableInd(fc(tblPr, 'tblStyle') && wVal(fc(tblPr, 'tblStyle')!));
  const spec = float?.getAttributeNS(W, 'tblpXSpec');
  // Word ignores the offset of a table standing in a text box (measured).
  let holder = float ? tbl.parentElement : null;
  while (holder && /^sdt(?:Content)?$/.test(holder.localName)) holder = holder.parentElement;
  const at = spec || holder?.localName === 'txbxContent' || float?.getAttributeNS(W, 'horzAnchor') === 'page' ? 0 : intAttr(float, W, 'tblpX');
  // One floating in the body starts where one in the flow does (measured), a place on the page aside.
  const toText = ctx.compatMode < 15 && !!tblInd && (!float || (ctx.cellWidthCm == null && float.getAttributeNS(W, 'horzAnchor') !== 'page'));
  const indent = twipToCm((float ? at : dxa(tblInd)) ?? 0) - (toText ? leftPadCm : 0);
  const jcEl = fc(tblPr, 'jc') ?? ctx.styles.tableJc(fc(tblPr, 'tblStyle') && wVal(fc(tblPr, 'tblStyle')!));
  const jc = float ? (spec === 'outside' ? 'right' : spec || null) : jcEl ? wVal(jcEl) : null;
  const declared = dxa(fc(tblPr, 'tblW'));
  const pct = tblWidthFraction(fc(tblPr, 'tblW'));
  // A floating table's frame has taken the share already.
  const width = pct != null
    ? content * (ctx.framedTable === tbl ? 1 : pct)
    : declared && declared > 0
      ? twipToCm(declared)
      : weights ? twipToCm(weights.reduce((a, b) => a + b, 0)) : null;
  const left = width == null ? indent
    : jc === 'center' ? (content - width) / 2
    : jc === 'right' || jc === 'end' ? content - width : indent;
  const right = width != null ? content - left - width : 0;

  if (Math.abs(left) < 0.05 && Math.abs(right) < 0.05) return null;
  if (left + right > content - 1) return null;
  // The width is a sum of whole-twip columns, each rounded on export: within that much of
  // a hundredth the right margin is the hundredth it was written from.
  const slack = ((weights?.length ?? 1) + 1) * 2.54 / 1440;
  const snap = (cm: number) => (Math.abs(cm - round2(cm)) <= slack ? round2(cm) : cm);
  const l = twipCm(Math.round((left / 2.54) * 1440)), r = snap(twipCm(Math.round((right / 2.54) * 1440)));
  // A zero side is the attr's default (null); rounding may also leave a -0 behind.
  const [ml, mr] = mirrored ? [r, l] : [l, r];
  return { ...(Math.abs(ml) >= 0.005 ? { marginLeft: ml } : {}), ...(Math.abs(mr) >= 0.005 ? { marginRight: mr } : {}),
    ...(width != null && jc === 'center' ? { align: 'center' } : width != null && (jc === 'right' || jc === 'end') ? { align: 'right' } : {}) };
}

// A text box's blocks: no cell around them any more, whatever the box sits in. A table
// in the box is measured against the box's text width, as one in a cell is.
// `fontRef`: the shape style's text colour, which every style's own overrules.
function boxBlocks(content: Element, ctx: Ctx, attrs: Record<string, unknown>, fontRef: Element | null = null): Node[] {
  const color = drawingColor(fontRef, ctx), scheme = nsChild(fontRef, A, 'schemeClr');
  const slot = scheme && !scheme.children.length ? SCHEME_WORD[scheme.getAttribute('val') ?? ''] ?? scheme.getAttribute('val') : null;
  const styles = color && color !== '#000000' ? ctx.styles.inShapeStyle(parseXml(`<w:style xmlns:w="${W}"><w:rPr><w:color w:val="${color.slice(1)}"`
    + `${slot ? ` w:themeColor="${slot}"` : ''}/></w:rPr></w:style>`).documentElement) : ctx.styles.base;
  const outerCell = ctx.cellWidthCm;
  ctx.cellWidthCm = boxTextWidthCm(attrs);
  // A box may not end in a table: the bare paragraph the export adds after one goes again.
  const kids = Array.from(content.children);
  const tail = kids.length > 1 && kids[kids.length - 1].localName === 'p' && !kids[kids.length - 1].children.length
    && kids[kids.length - 2].localName === 'tbl';
  try { return inTableStyle(ctx, styles, () => unnestBoxes(convertBlocks(tail ? kids.slice(0, -1) : kids, ctx, 'cell'), ctx)); } finally { ctx.cellWidthCm = outerCell; }
}

// ---- section: page geometry + headers/footers ------------------------------
// Without a w:pgSz Word sets a section on Letter, whatever the locale, and without a w:pgMar
// an inch from every edge (read from its PDFs).
// A side under 0.1", the least Word takes, states none.
const paperTw = (sect: Element | null, side: 'w' | 'h'): number => {
  const tw = intAttr(fc(sect, 'pgSz'), W, side) ?? 0;
  return tw >= 144 ? tw : side === 'w' ? 12240 : 15840;
};

// Text width of a section.
function sectionContentWidthCm(sect: Element | null): number {
  const w = paperTw(sect, 'w');
  const { left, right } = sideMarginsTw(sect);
  return Math.max(1, twipToCm(w - left - right));
}

// Whether the document being read binds at the top (w:gutterAtTop, set per import).
let gutterTop = false;

// A section's left and right margin in twips, its gutter on the side it binds.
function sideMarginsTw(sect: Element | null): { left: number; right: number } {
  const pgMar = fc(sect, 'pgMar');
  const gutter = gutterTop ? 0 : Math.max(0, intAttr(pgMar, W, 'gutter') ?? 0);
  const rtl = sect ? fc(sect, 'rtlGutter') : null;
  const onRight = !!rtl && onOff(rtl);
  return {
    left: (intAttr(pgMar, W, 'left') ?? 1440) + (onRight ? 0 : gutter),
    right: (intAttr(pgMar, W, 'right') ?? 1440) + (onRight ? gutter : 0),
  };
}

function sectionHeightsCm(sect: Element | null): { pageHeightCm: number; textHeightCm: number; bottomMarginCm: number } {
  const h = paperTw(sect, 'h');
  const pgMar = fc(sect, 'pgMar');
  const top = Math.abs(intAttr(pgMar, W, 'top') ?? 1440) + (gutterTop ? Math.max(0, intAttr(pgMar, W, 'gutter') ?? 0) : 0);
  const bottom = Math.abs(intAttr(pgMar, W, 'bottom') ?? 1440);
  return { pageHeightCm: twipToCm(h), textHeightCm: Math.max(1, twipToCm(h - top - bottom)), bottomMarginCm: twipToCm(bottom) };
}

// Split body children into sections: a <w:p> whose pPr carries a sectPr ends the
// group before it (dropped unless it holds a run, also one inside a revision or field).
// The trailing group has sectPr null — the caller pairs it with the body-final <w:sectPr>.
function splitBodySections(children: Element[]): { els: Element[]; sectPr: Element | null }[] {
  const groups: { els: Element[]; sectPr: Element | null }[] = [];
  let els: Element[] = [];
  for (const el of children) {
    if (el.namespaceURI === W && el.localName === 'sectPr') continue; // body-final
    const sectPr = closingSectPr(el);
    if (sectPr) {
      if (el.localName !== 'p' || el.getElementsByTagNameNS(W, 'r').length) els.push(el);
      groups.push({ els, sectPr });
      els = [];
      continue;
    }
    els.push(el);
  }
  groups.push({ els, sectPr: null });
  return groups;
}

// The sectPr that ends a body child. A block-level w:sdt can hold the end of a section
// — Word wraps a contents block in one and puts the sectPr on its last paragraph, where
// a scan of the body's own children never sees it.
function closingSectPr(el: Element): Element | null {
  if (el.namespaceURI !== W) return null;
  if (el.localName === 'p') return fc(fc(el, 'pPr'), 'sectPr');
  if (el.localName !== 'sdt') return null;
  const ps = fcAll(fc(el, 'sdtContent') ?? el, 'p');
  return fc(fc(ps[ps.length - 1] ?? null, 'pPr'), 'sectPr');
}

// The page's own decoration: Word keeps the background on w:document, the border in the
// section, and the watermark as a VML fontwork shape in a header part — the same three
// places LibreOffice writes them (probed).
function docxPageDecor(docDoc: Document, border: PageBorder | null, marks: MarkSet): PageDecor {
  const bg = fc(docDoc.documentElement, 'background')?.getAttributeNS(W, 'color');
  return withDocumentMarks(normalizePageDecor({ background: bg && bg !== 'auto' ? `#${bg}` : null, border }), marks);
}

function docxPageBorder(sectPr: Element | null, files: Record<string, Uint8Array>): PageBorder | null {
  const borders = fc(sectPr, 'pgBorders');
  const els = ['top', 'right', 'bottom', 'left'].map((side) => fc(borders, side));
  const display = borders?.getAttributeNS(W, 'display');
  // w:sz is eighths of a point, w:space whole points from the text or the page's edge.
  const sides = els.map((el) => {
    if (!el || !intAttr(el, W, 'sz') || ['none', 'nil'].includes(wVal(el) ?? '')) return null;
    const color = el.getAttributeNS(W, 'color');
    return { ...docxBorderLine(el), color: color && color !== 'auto' ? `#${color}` : '#000000' };
  });
  return sides.some(Boolean)
    ? readBorder({ sides: sides as BorderSides,
        paddings: els.map((el) => Math.round(((intAttr(el, W, 'space') ?? 0) / 72) * 2.54 * 100) / 100) as BorderPaddings,
        skipHeader: docSetting(files, 'bordersDoNotSurroundHeader'), skipFooter: docSetting(files, 'bordersDoNotSurroundFooter'),
        from: borders?.getAttributeNS(W, 'offsetFrom') === 'page' ? 'page' : undefined,
        pages: display === 'firstPage' ? 'first' : display === 'notFirstPage' ? 'rest' : undefined })
    : null;
}

// What storage/sectionLook.ts keeps per section, the first one's being the document's.
const sectionLook = (sectPr: Element | null, files: Record<string, Uint8Array>): Look => ({
  border: docxPageBorder(sectPr, files), marks: { default: null }, lineNumbering: docxLineNumbering(sectPr), rtl: sectPrRtl(sectPr),
});

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isCountedOn = (n: LineNumbering) => n.on && n.restart === 'continuous';

// Whether a columns region looks as the section it stands in: its lines count on there,
// so one that restarts them is a section of its own.
function goesOnLooking(look: Look, section: Look): boolean {
  const { restart: _r, start: _s, ...lines } = look.lineNumbering;
  const { restart, start: _t, ...sectionLines } = section.lineNumbering;
  return sameJson(look.border, section.border) && look.rtl === section.rtl && sameJson(lines, sectionLines)
    && (!lines.on || (restart === 'page' ? sameJson(look.lineNumbering, section.lineNumbering) : isCountedOn(look.lineNumbering)));
}

// The rest a section keeps of its own (sectionHfSets). A restart of the page numbers is not
// asked for: on a section going on down the page both word processors pass it over.
type SectSetup = { margins: number[]; numFormat: string; vAlign: string | null; titlePage: boolean; carried: string | null };
function sectionSetup(sect: Element | null, notes: NoteSettings): SectSetup {
  const pgMar = fc(sect, 'pgMar'), titlePg = fc(sect, 'titlePg');
  return {
    margins: Object.entries({ left: 1440, right: 1440, top: 1440, bottom: 1440, header: 720, footer: 720, gutter: 0 }).map(([k, none]) => intAttr(pgMar, W, k) ?? none),
    numFormat: docxPageNumbering(sect).format, vAlign: sectionVAlign(sect), titlePage: !!titlePg && onOff(titlePg),
    carried: withSectType(readDocxSect(sect, false, notes)),
  };
}

// Whether a columns region is set up as the section it stands in. Only that one shows a first
// page, so a region naming none goes on; one that alone asks for it is a section.
function goesOnSetUp(own: SectSetup, section: SectSetup): boolean {
  return own.margins.every((v, i) => Math.abs(v - section.margins[i]) <= SAME_MARGIN_TWIPS) && own.numFormat === section.numFormat
    && own.vAlign === section.vAlign && own.carried === section.carried && (!own.titlePage || section.titlePage);
}

// A later section's own look. Counting on needs no first number, so one naming none is as
// the document whatever that begins at, and one naming it keeps it.
function laterLook(look: Look, doc: Look): OwnLook {
  const lines = look.lineNumbering;
  if (!isCountedOn(lines)) return ownLook(look, doc);
  if (lines.start) return { ...ownLook(look, doc), lineNumbering: lines };
  const { start: _s, ...docLines } = doc.lineNumbering;
  return ownLook(look, { ...doc, lineNumbering: docLines });
}

// Word's picture watermark: the VML picture it names WordPictureWatermark<n> in a header
// part, drawn at the size of the shape's style.
const PICTURE_MARK_NAME = 'WordPictureWatermark';
const VML_UNIT_PT: Record<string, number> = { pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, px: 0.75 };
function vmlStylePt(style: string, key: string): number {
  const m = new RegExp(`(?:^|;)\\s*${key}:\\s*([\\d.]+)(pt|in|cm|mm|px)?`).exec(style);
  return m ? parseFloat(m[1]) * (VML_UNIT_PT[m[2] ?? 'pt'] ?? 1) : 0;
}
function docxPictureMark(files: Record<string, Uint8Array>, path: string, converted: ConvertedImages, textAreas: { w: number; h: number }[]): unknown {
  const xml = strFromU8(files[path]);
  const i = xml.indexOf(`id="${PICTURE_MARK_NAME}`);
  if (i < 0) return null;
  const shape = xml.slice(i, xml.indexOf('</v:shape>', i));
  const rid = /<v:imagedata\b[^>]*\br:id="([^"]+)"/.exec(shape)?.[1];
  const rels = files[path.replace(/^word\/(.*)$/, 'word/_rels/$1.rels')];
  const rel = rid && rels ? Array.from(strFromU8(rels).matchAll(/<Relationship\b[^>]*>/g)).find((r) => r[0].includes(`Id="${rid}"`))?.[0] : null;
  const target = rel ? /\bTarget="([^"]+)"/.exec(rel)?.[1] : null;
  const media = target ? resolvePart('word/', target) : null;
  const style = /\bstyle="([^"]*)"/.exec(shape)?.[1] ?? '';
  const pt = (key: string) => vmlStylePt(style, key);
  // A metafile shows decoded, or as a placeholder, and keeps its own bytes for the save.
  const original = media ? keptPictureOf(files[media], media, converted.has(media)) : null;
  const src = (media && (converted.get(media) ?? (files[media] && imageDataUrl(files[media], media))))
    || (original && placeholderImage('Image', pt('width') / 0.75, pt('height') / 0.75));
  if (!src) return null;
  const cm = media && files[media] ? imageSizeCm(files[media]) : null;
  const size = pictureMarkScale({ w: pt('width'), h: pt('height') }, cm && { w: (cm.w * 72) / 2.54, h: (cm.h * 72) / 2.54 }, textAreas);
  return { src, original, ...size, washout: /\bgain="/.test(shape) && /\bblacklevel="/.test(shape) };
}

// The export's named fold-mark lines, in whichever header part carries them.
function docxFoldMarks(files: Record<string, Uint8Array>): boolean {
  return Object.keys(files).some((path) =>
    /^word\/header\d*\.xml$/.test(path) && strFromU8(files[path]).includes(FOLD_MARK_NAME));
}

// Each section's watermarks, by the header part a kind of page shows: a kind a section names
// no part for is the previous section's, the first one only under w:titlePg, the even one
// only with odd/even on. Both word processors draw nothing from the rest.
function sectionMarks(sectPrs: (Element | null)[], ctx: Ctx, files: Record<string, Uint8Array>, oddEven: boolean, converted: ConvertedImages): MarkSet[] {
  const parts: Record<string, string> = {}, read = new Map<string, PageMark | null>();
  const markAt = (kind: string): PageMark | null => {
    const path = parts[kind];
    if (!path || !files[path]) return null;
    if (!read.has(path)) read.set(path, readMark({ watermark: docxWatermark(files, path, widths), picture: docxPictureMark(files, path, converted, widths.map((w, i) => ({ w, h: heights[i] }))) }));
    return read.get(path)!;
  };
  const widths = sectPrs.map((sect) => (sectionContentWidthCm(sect) * 72) / 2.54);
  const heights = sectPrs.map((sect) => (sectionHeightsCm(sect).textHeightCm * 72) / 2.54);
  return sectPrs.map((sect) => {
    for (const ref of sect ? fcAll(sect, 'headerReference') : []) {
      const target = ctx.rels.get(ref.getAttributeNS(R, 'id') ?? '')?.target;
      if (target) parts[ref.getAttributeNS(W, 'type') || 'default'] = resolvePart('word/', target);
    }
    const titlePg = fc(sect, 'titlePg');
    return readMarks({ default: markAt('default'), ...(titlePg && onOff(titlePg) ? { first: markAt('first') } : {}), ...(oddEven ? { even: markAt('even') } : {}) });
  });
}

// The VML shape Word and LibreOffice both name PowerPlusWaterMarkObject, in a
// header part. Its text rides v:textpath, its angle the style's rotation.
function docxWatermark(files: Record<string, Uint8Array>, path: string, textWidthsPt: number[]): unknown {
  const xml = strFromU8(files[path]);
  const i = xml.indexOf(WATERMARK_NAME);
  if (i < 0) return null;
  const shape = xml.slice(i, xml.indexOf('</v:shape>', i));
  const text = /\bstring="([^"]*)"/.exec(shape)?.[1];
  if (!text) return null;
  const style = /<v:textpath[^>]*\bstyle="([^"]*)"/.exec(shape)?.[1] ?? '';
  const own = /^[^>]*?\bstyle="([^"]*)"/.exec(shape)?.[1] ?? '';
  const rotation = Number(/rotation:\s*(-?[\d.]+)/.exec(shape)?.[1] ?? '0');
  const opacity = Number(/<v:fill[^>]*\bopacity="([\d.]+)"/.exec(shape)?.[1] ?? '1');
  return {
    text: decodeXml(text),
    font: decodeXml(/font-family:\s*&quot;?([^;&"]+)/.exec(style)?.[1] ?? '').trim() || undefined,
    color: vmlColor(/\bfillcolor="([^"]*)"/.exec(shape)?.[1]) ?? undefined,
    // VML counts clockwise, the editor (and ODF) counter-clockwise.
    angle: -(((rotation % 360) + 360) % 360) + (rotation > 180 ? 360 : 0),
    transparency: Math.round((1 - opacity) * 100),
    ...ownWatermarkSize(vmlStylePt(own, 'width'), vmlStylePt(own, 'height'), textWidthsPt),
    trim: /<v:textpath[^>]*\btrim="(?:t|true)"/.test(shape),
  };
}

const decodeXml = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// <w:docGrid> in the section: every type but "default" lays lines on the grid, at
// w:linePitch twips. The character half of linesAndChars is not modelled.
function docxLineGrid(sectPr: Element | null): LineGrid {
  const grid = fc(sectPr, 'docGrid');
  const type = grid?.getAttributeNS(W, 'type');
  const pitch = grid ? intAttr(grid, W, 'linePitch') : null;
  if (!type || type === 'default' || !pitch) return DEFAULT_LINE_GRID;
  return normalizeLineGrid({ on: true, pitchPt: twipToPt(pitch) });
}

// <w:lnNumType> in the section: Word's line numbers. Absent = not numbered, which is
// also ODF's meaning for a missing configuration element.
const LINE_RESTART: Record<string, LineNumbering['restart']> = { newPage: 'page', newSection: 'section', continuous: 'continuous' };
function docxLineNumbering(sectPr: Element | null): LineNumbering {
  const ln = fc(sectPr, 'lnNumType');
  // No w:countBy counts by none: no number is drawn.
  const interval = intAttr(ln, W, 'countBy');
  if (!ln || !interval) return DEFAULT_LINE_NUMBERING;
  const distance = intAttr(ln, W, 'distance');
  return normalizeLineNumbering({
    on: true,
    interval,
    distanceCm: distance == null ? null : twipToCm(distance),
    // Unnamed it is each page; w:start is the number before the first one.
    restart: LINE_RESTART[ln.getAttributeNS(W, 'restart') || 'newPage'] ?? 'page',
    start: (intAttr(ln, W, 'start') ?? 0) + 1,
    // Word has no "count empty lines" switch; it always does, as ODF defaults to.
    countEmpty: true,
  });
}

// A right-to-left section (w:bidi): the columns fill from the right. It is the page's
// direction; a paragraph's own comes from w:bidi on it, its style or the defaults.
function sectPrRtl(sectPr: Element | null): boolean {
  const b = fc(sectPr, 'bidi');
  return !!b && onOff(b);
}

// LibreOffice and this editor (whose docProps/app.xml names no application, see below)
// write an item's further paragraph with numId 0; other producers indent it alone.
function furtherMarked(files: Record<string, Uint8Array>): boolean {
  const app = files['docProps/app.xml'];
  if (!app) return false;
  const name = /<(?:\w+:)?Application\b[^>]*>([^<]*)/.exec(strFromU8(app));
  return !name || /^LibreOffice/.test(name[1]);
}

// A file of this editor whose document defaults name no direction carries the page's on
// the section alone, for every paragraph. Told apart by a docProps/app.xml that names no
// application, as the docx package writes it; Word, LibreOffice and others name theirs.
// Only where the first section runs right to left: a later one's own direction is never its text's.
function sectionDirOnly(files: Record<string, Uint8Array>, styles: DocxStyles): boolean {
  return ownFile(files) && styles.paragraphBidi(null) == null;
}

function ownFile(files: Record<string, Uint8Array>): boolean {
  const app = files['docProps/app.xml'];
  return !!app && !/<(?:\w+:)?Application\b/.test(strFromU8(app));
}

// A section break's w:type: 'continuous'/'nextColumn' flow within the page; anything
// else (nextPage/oddPage/evenPage, or absent = the default nextPage) begins a new page.
function sectionStartsNewPage(sectPr: Element | null): boolean {
  const t = fc(sectPr, 'type');
  const val = t ? wVal(t) : null;
  return val !== 'continuous' && val !== 'nextColumn';
}

// w:type oddPage/evenPage: the section opens on that side, taking a blank page where
// the flow would open it on the other one.
function sectionStartSide(sectPr: Element | null): 'odd' | 'even' | null {
  const t = fc(sectPr, 'type');
  const val = t ? wVal(t) : null;
  return val === 'oddPage' ? 'odd' : val === 'evenPage' ? 'even' : null;
}

// Word's vertical page alignment (w:vAlign in the sectPr); top is the default, so null.
function sectionVAlign(sectPr: Element | null): 'center' | 'bottom' | 'both' | null {
  const el = fc(sectPr, 'vAlign');
  const val = el ? wVal(el) : null;
  return val === 'center' || val === 'bottom' || val === 'both' ? val : null;
}

// A sectPr's w:cols → columns attrs when it declares more than one column.
function sectPrColumns(sectPr: Element | null, ctx: Ctx): { count: number; gapCm: number; separator?: boolean; widths?: string | null } | null {
  const cols = fc(sectPr, 'cols');
  if (!cols) return null;
  const colEls = fcAll(cols, 'col');
  const num = intAttr(cols, W, 'num') ?? (colEls.length > 1 ? colEls.length : null);
  if (!num || num <= 1) return null;
  let count = num;
  if (count > MAX_COLUMN_COUNT) {
    ctx.warnings.add(WARN.columnsReduced);
    count = MAX_COLUMN_COUNT;
  }
  const widths = count === num ? unequalWidths(cols, colEls, count, sectionContentWidthCm(sectPr)) : null;
  const space = intAttr(cols, W, 'space') ?? (colEls[0] ? intAttr(colEls[0], W, 'space') : null) ?? 283;
  // A gap the section's text has no room for is a producer's unit slip — EMU written into
  // a twips attribute — and lays out as no gap at all, not as columns too narrow to hold a
  // word. Below that LibreOffice honours the declared value literally (probed).
  const gapCm = round2(twipToCm(space));
  const fits = gapCm > 0 && (count - 1) * gapCm < sectionContentWidthCm(sectPr);
  const sep = cols.getAttributeNS(W, 'sep');
  const separator = sep != null && !/^(0|false|off)$/.test(sep);
  return { count, gapCm: widths ? firstGapCm(widths)! : fits ? clampColumnGap(gapCm) : 0, ...(separator ? { separator } : {}), ...(widths ? { widths } : {}) };
}

// The w:col children count only where w:equalWidth is switched off; one per column, or
// the section has equal columns.
function unequalWidths(cols: Element, colEls: Element[], count: number, textCm: number): string | null {
  const equal = cols.getAttributeNS(W, 'equalWidth');
  if (equal == null || !/^(0|false|off)$/.test(equal) || colEls.length < count) return null;
  const own = colEls.slice(0, count);
  return storeColumnWidths(textCm, own.map((c) => intAttr(c, W, 'w') ?? 0), own.slice(0, -1).map((c) => Math.max(0, intAttr(c, W, 'space') ?? 0)));
}

// Block types a columns node can contain (mirrors import/odt.ts).
const COLUMNS_ALLOWED = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'table']);

// Wrap a multi-column section's converted blocks into columns nodes: maximal runs of
// allowed types become one node each; anything else is emitted between them.
function pushColumnRuns(inner: Node[], cols: { count: number; gapCm: number; separator?: boolean; widths?: string | null }, out: Node[], ctx: Ctx): void {
  let run: Node[] = [];
  const flush = () => {
    if (run.length) out.push({ type: 'columns', attrs: { count: cols.count, gapCm: cols.gapCm, ...(cols.separator ? { separator: true } : {}), ...(cols.widths ? { widths: cols.widths } : {}) }, content: run });
    run = [];
  };
  for (const block of inner) {
    if (COLUMNS_ALLOWED.has(block.type)) {
      run.push(block);
    } else if (block.type === 'tableOfContents') {
      // An index flows through the section's columns on its own.
      flush();
      const a = block.attrs ?? {};
      block.attrs = { ...a, columns: a.columns ?? cols.count, columnGapCm: a.columnGapCm ?? cols.gapCm, ...(cols.widths ? { columnWidths: cols.widths } : {}) };
      out.push(block);
    } else {
      ctx.warnings.add(WARN.movedOutOfColumns);
      flush();
      out.push(block);
    }
  }
  flush();
}

// Word's mirror margins are a document setting too: w:pgMar's left/right then read as
// the inner/outer pair and an even page swaps them.
// Word 2013 (compatibilityMode 15) made w:tblInd the table's own edge; before that it was
// measured to the cell's text, so the table hangs its left cell margin into the page
// margin. Probed against `soffice`, which follows the setting: the same table sits at the
// margin under 15 and 2.1mm left of it under 14. No setting at all is an old file (0).
function wordCompatMode(files: Record<string, Uint8Array>): number {
  const bytes = files['word/settings.xml'];
  if (!bytes) return 0;
  try {
    for (const el of Array.from(parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'compatSetting'))) {
      if (el.getAttributeNS(W, 'name') !== 'compatibilityMode') continue;
      const n = parseInt(el.getAttributeNS(W, 'val') ?? '', 10);
      return Number.isFinite(n) ? n : 0;
    }
  } catch { /* an unreadable settings.xml is no setting */ }
  return 0;
}

// Whether the document records revisions — settings.xml, like the two below (probed:
// LibreOffice writes and reads exactly this element for its own Record Changes).
function docRecordsChanges(files: Record<string, Uint8Array>): boolean {
  const bytes = files['word/settings.xml'];
  if (!bytes) return false;
  try {
    const el = parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'trackRevisions')[0];
    return !!el && onOff(el);
  } catch {
    return false;
  }
}

// Only the protection that keeps recording on is ours; its attributes go back out as read.
function docRecordLock(files: Record<string, Uint8Array>): RecordLock | null {
  const bytes = files['word/settings.xml'];
  if (!bytes) return null;
  try {
    const el = parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'documentProtection')[0];
    if (el?.getAttributeNS(W, 'edit') !== 'trackedChanges' || !/^(1|true|on)$/.test(el.getAttributeNS(W, 'enforcement') ?? '')) return null;
    const hashed = el.hasAttributeNS(W, 'hash') || el.hasAttributeNS(W, 'hashValue');
    return hashed ? { word: Array.from(el.attributes, (a) => ` w:${a.localName}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`).join('') } : {};
  } catch {
    return null;
  }
}

const protectionAttrs = (el: Element, skip: RegExp = /^$/) => Array.from(el.attributes).filter((a) => !skip.test(a.localName))
  .map((a) => ` w:${a.localName}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`).join('');

function protectionOf(files: Record<string, Uint8Array>): Element | null {
  const bytes = files['word/settings.xml'];
  if (!bytes) return null;
  try {
    return parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'documentProtection')[0] ?? null;
  } catch {
    return null;
  }
}

// Read only, comments or forms, enforced: the editor enforces it too, its hash kept for the
// password (docs/architecture/protection.md).
function docEditRestriction(files: Record<string, Uint8Array>): EditRestriction | null {
  const el = protectionOf(files);
  const mode = el?.getAttributeNS(W, 'edit') as RestrictionMode | null;
  if (!el || !mode || !['readOnly', 'comments', 'forms'].includes(mode) || !/^(1|true|on)$/.test(el.getAttributeNS(W, 'enforcement') ?? '')) return null;
  const word = protectionAttrs(el, /^(edit|enforcement|formatting)$/);
  return /\bw:(hash|hashValue)=/.test(word) ? { mode, word } : { mode };
}

// A protection not enforced goes back out as read on a DOCX save (storage/docxProtection.ts).
function docProtection(files: Record<string, Uint8Array>): string | null {
  const el = protectionOf(files);
  if (!el || docRecordLock(files) || docEditRestriction(files)) return null;
  return protectionAttrs(el) || null;
}

function docHasMirrorMargins(files: Record<string, Uint8Array>): boolean {
  const bytes = files['word/settings.xml'];
  if (!bytes) return false;
  try {
    const el = parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'mirrorMargins')[0];
    return !!el && onOff(el);
  } catch {
    return false;
  }
}

// Word's "Different Odd & Even Pages" toggle lives in settings.xml, not the sectPr.
// Word's num-format ids, reversed onto the five ODF ones.
const NUM_FMT_FROM_DOCX: Record<string, NoteFormat> = {
  decimal: '1', lowerLetter: 'aa', upperLetter: 'AA', lowerRoman: 'i', upperRoman: 'I', chicago: '*', decimalZero: '01, 02, 03, ...',
};

// The side Word draws the separator at: its paragraph's, by that one's own alignment and direction.
function separatorSide(files: Record<string, Uint8Array>, kind: NoteKind, ctx: Ctx): NoteSettings['separator']['align'] | null {
  const bytes = files[`word/${kind}s.xml`];
  if (!bytes) return null;
  try {
    const rule = parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'separator')[0], p = rule?.closest('p');
    if (!p) return null;
    const ppr = fc(p, 'pPr'), jc = fc(ppr, 'jc'), direct = fc(ppr, 'bidi');
    const bidi = (direct ? onOff(direct) : ctx.styles.paragraphBidi(styleIdOf(ppr, ctx))) ?? (ctx.sectionDir && ctx.pageRtl);
    const side = DocxStyles.physicalJc(jc ? wVal(jc) : ctx.styles.paragraphAlign(namedStyleOf(ppr, ctx)), bidi);
    return side === 'center' || side === 'left' || side === 'right' ? side : bidi ? 'right' : 'left';
  } catch {
    return null;
  }
}

// Whether a part's separator entry of a type draws nothing: Word's own rule taken out of it.
function bareSeparator(files: Record<string, Uint8Array>, kind: NoteKind, type: string): boolean {
  const bytes = files[`word/${kind}s.xml`];
  if (!bytes) return false;
  try {
    const el = Array.from(parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, kind)).find((e) => e.getAttributeNS(W, 'type') === type);
    return !!el && !['separator', 'continuationSeparator', 't', 'sym', 'drawing', 'pict', 'object', 'pBdr'].some((t) => el.getElementsByTagNameNS(W, t).length);
  } catch {
    return false;
  }
}

// The document-wide <w:footnotePr>/<w:endnotePr> in settings.xml. Of the separator's look
// Word says only whether it is there (`bareSeparator`) and its side; the rest is the editor's. Word
// knows no page of their own for the endnotes: they run on below the text.
function docNoteSettings(files: Record<string, Uint8Array>, ctx: Ctx): NoteSettings {
  const bytes = files['word/settings.xml'];
  const out: NoteSettings = {
    footnote: { ...DEFAULT_NOTE_SETTINGS.footnote },
    endnote: { ...DEFAULT_NOTE_SETTINGS.endnote, runOn: true },
    separator: { ...DEFAULT_NOTE_SETTINGS.separator },
  };
  out.separator.align = separatorSide(files, 'footnote', ctx) ?? separatorSide(files, 'endnote', ctx) ?? out.separator.align;
  if (bareSeparator(files, 'footnote', 'separator')) out.separator.relWidthPercent = 0;
  if (bareSeparator(files, 'endnote', 'separator')) out.endnote.bareSeparator = true;
  for (const kind of ['footnote', 'endnote'] as NoteKind[]) if (bareSeparator(files, kind, 'continuationSeparator')) out[kind].bareContinuation = true;
  if (!bytes) return out;
  try {
    const root = parseXml(strFromU8(bytes)).documentElement;
    unwrapNumFmt(root);
    for (const kind of ['footnote', 'endnote'] as NoteKind[]) {
      const el = root.getElementsByTagNameNS(W, `${kind}Pr`)[0];
      if (!el) continue;
      const cls = out[kind];
      const val = (name: string) => { const c = fc(el, name); return c ? wVal(c) : null; };
      const fmt = NUM_FMT_FROM_DOCX[val('numFmt') ?? ''];
      if (fmt) cls.numFormat = fmt;
      else if (readFormat(el)) Object.assign(cls, { numFormat: '1', docxFormat: readFormat(el) });
      const start = Number(val('numStart'));
      if (Number.isFinite(start) && start > 0) cls.startAt = start;
      const restart = val('numRestart');
      if (restart === 'eachPage') cls.restart = 'page';
      else if (restart === 'eachSect') cls.restart = 'section';
      else if (restart === 'continuous') cls.restart = 'document';
      const pos = val('pos');
      if (kind === 'footnote' && pos === 'docEnd') cls.position = 'document';
      if (pos === 'sectEnd' || (kind === 'footnote' && pos === 'beneathText')) cls.docxPos = pos;
    }
  } catch { /* a malformed settings part just keeps the defaults */ }
  return out;
}

function docHasEvenOddHeaders(files: Record<string, Uint8Array>): boolean {
  const bytes = files['word/settings.xml'];
  if (!bytes) return false;
  try {
    const el = parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'evenAndOddHeaders')[0];
    return !!el && onOff(el);
  } catch {
    return false;
  }
}

function docMathLims(files: Record<string, Uint8Array>): LimDefaults {
  const bytes = files['word/settings.xml'];
  if (!bytes) return {};
  try {
    const doc = parseXml(strFromU8(bytes));
    const val = (name: string) => doc.getElementsByTagNameNS(OMML_NS, name)[0]?.getAttributeNS(OMML_NS, 'val') || null;
    return { intLim: val('intLim'), naryLim: val('naryLim') };
  } catch {
    return {};
  }
}

function docMathJc(files: Record<string, Uint8Array>): string | null {
  const bytes = files['word/settings.xml'];
  if (!bytes) return null;
  try {
    return parseXml(strFromU8(bytes)).getElementsByTagNameNS(OMML_NS, 'defJc')[0]?.getAttributeNS(OMML_NS, 'val') || null;
  } catch {
    return null;
  }
}

// The grid every tab past the last custom stop falls on, also from settings.xml. A file
// that declares none gets Word's own fallback of 720 twips.
function docTabInterval(files: Record<string, Uint8Array>): number {
  const bytes = files['word/settings.xml'];
  if (!bytes) return DOCX_IMPLIED_TAB_CM;
  try {
    const el = parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'defaultTabStop')[0];
    const tw = el && intAttr(el, W, 'val');
    return tw ? clampTabInterval(round2(twipToCm(tw))) : DOCX_IMPLIED_TAB_CM;
  } catch {
    return DOCX_IMPLIED_TAB_CM;
  }
}

// w:pgNumType on the first section: how the page-number field counts.
const DOCX_PAGE_NUM_FORMAT: Record<string, PageNumFormat> = {
  decimalZero: '01, 02, 03, ...', numberInDash: '-1-',
  decimal: '1', lowerRoman: 'i', upperRoman: 'I', lowerLetter: 'aa', upperLetter: 'AA',
};

function docxPageNumbering(sectPr: Element | null): PageNumbering {
  const el = fc(sectPr, 'pgNumType');
  if (!el) return { ...DEFAULT_PAGE_NUMBERING };
  const start = intAttr(el, W, 'start');
  return {
    format: DOCX_PAGE_NUM_FORMAT[el.getAttributeNS(W, 'fmt') ?? ''] ?? '1',
    start: start != null ? clampPageStart(start) : 1,
  };
}

// An on/off switch in settings.xml (absent = off, as in Word), wherever it nests — the
// document-wide flags, and the compatibility options under w:compat.
function docSetting(files: Record<string, Uint8Array>, name: string): boolean {
  const bytes = files['word/settings.xml'];
  if (!bytes) return false;
  try {
    const el = parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, name)[0];
    return !!el && onOff(el);
  } catch {
    return false;
  }
}

function compatSetting(files: Record<string, Uint8Array>, name: string): boolean | undefined {
  const entry = docCompatSwitches(files, 15).find((e) => e.startsWith(`compatSetting:${name}=`));
  return entry === undefined ? undefined : !/=(0|false|off)$/.test(entry);
}

// The settings.xml options the editor does not model (storage/docxCompat.ts): the w:compat
// switches that are on, the w:compatSetting entries, the carried w:val settings and a
// compatibilityMode other than the export's own 15 (0: the file states none).
function docCompatSwitches(files: Record<string, Uint8Array>, compatMode: number): string[] {
  const mode = compatMode === 15 ? [] : [compatModeEntry(compatMode)];
  const bytes = files['word/settings.xml'];
  if (!bytes) return mode;
  try {
    const root = parseXml(strFromU8(bytes)).documentElement;
    const compat = Array.from(root.children).find((c) => c.namespaceURI === W && c.localName === 'compat');
    const kids = Array.from(compat?.children ?? []).filter((c) => c.namespaceURI === W);
    const on = kids.filter((c) => !DOCX_COMPAT_MODELLED.has(c.localName) && c.localName !== 'compatSetting' && onOff(c));
    const settings = kids.filter((c) => c.localName === 'compatSetting' && c.getAttributeNS(W, 'uri') === WORD_COMPAT_URI
      && c.getAttributeNS(W, 'name') !== 'compatibilityMode')
      .map((c) => `compatSetting:${c.getAttributeNS(W, 'name')}=${c.getAttributeNS(W, 'val') ?? ''}`);
    const carried = Array.from(root.children).filter((c) => c.namespaceURI === W && DOCX_CARRIED_SETTINGS.includes(c.localName))
      .map((c) => `${c.localName}=${(DOCX_CARRIED_ATTRS[c.localName] ?? ['val']).map((a) => c.getAttributeNS(W, a) ?? '').join('|')}`);
    return orderedCompat([...on.map((c) => c.localName), ...mode, ...settings, ...carried, ...carriedSettingsXml(root)]);
  } catch {
    return mode;
  }
}

const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml';

// word/commentsExtended.xml → per w14:paraId whether the comment is handled (w15:done)
// and which comment it answers (w15:paraIdParent), the two things w:comment cannot say.
function docxCommentsEx(files: Record<string, Uint8Array>): Map<string, { done: boolean; parent: string | null }> {
  const out = new Map<string, { done: boolean; parent: string | null }>();
  const bytes = files['word/commentsExtended.xml'];
  if (!bytes) return out;
  let doc: Document;
  try { doc = parseXml(strFromU8(bytes)); } catch { return out; }
  for (const ex of Array.from(doc.getElementsByTagNameNS(W15, 'commentEx'))) {
    const pid = ex.getAttributeNS(W15, 'paraId');
    if (!pid) continue;
    const done = ex.getAttributeNS(W15, 'done');
    out.set(pid, { done: done === '1' || done === 'true', parent: ex.getAttributeNS(W15, 'paraIdParent') || null });
  }
  return out;
}

const W16CID = 'http://schemas.microsoft.com/office/word/2016/wordml/cid';
const W16CEX = 'http://schemas.microsoft.com/office/word/2018/wordml/cex';

// The moment of each comment, by the w14:paraId of its last paragraph: commentsExtensible.xml
// states it under a durable id that commentsIds.xml ties to the paragraph.
function docxCommentMoments(files: Record<string, Uint8Array>): Map<string, string> {
  const rows = (part: string, ns: string, tag: string, key: string, value: string) => {
    try {
      const doc = files[part] && parseXml(strFromU8(files[part]));
      return doc ? Array.from(doc.getElementsByTagNameNS(ns, tag), (e): [string, string] => [e.getAttributeNS(ns, key) ?? '', e.getAttributeNS(ns, value) ?? '']) : [];
    } catch { return []; }
  };
  const byDurable = new Map(rows('word/commentsExtensible.xml', W16CEX, 'commentExtensible', 'durableId', 'dateUtc'));
  return new Map(rows('word/commentsIds.xml', W16CID, 'commentId', 'paraId', 'durableId').map(([para, id]) => [para, utcMoment(byDurable.get(id))]));
}

// A comment is plain text: a break and a tab are characters of it, a field its result only.
const commentLine = (p: Element): string => list(p.getElementsByTagNameNS(W, '*'))
  .filter((e) => e.parentElement?.localName === 'r')
  .map((e) => ({ t: e.textContent ?? '', tab: '\t', br: '\n', cr: '\n', noBreakHyphen: '\u2011' })[e.localName] ?? '').join('');

// word/comments.xml → the comment mark's attrs, by Word's numeric id. Whether it is
// resolved lives in commentsExtended.xml, keyed by the last body paragraph's w14:paraId.
function docxComments(files: Record<string, Uint8Array>): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  const bytes = files['word/comments.xml'];
  if (!bytes) return out;
  let doc: Document;
  try { doc = parseXml(strFromU8(bytes)); } catch { return out; }
  const ex = docxCommentsEx(files), moments = docxCommentMoments(files);
  // paraId → the comment it belongs to, so an answer finds the one it hangs under.
  const byParaId = new Map<string, Record<string, unknown>>();
  const replies: { parent: string; attrs: Record<string, unknown> }[] = [];
  for (const c of Array.from(doc.getElementsByTagNameNS(W, 'comment'))) {
    const id = c.getAttributeNS(W, 'id');
    if (!id) continue;
    const paras = fcAll(c, 'p');
    const lastPid = paras.length ? paras[paras.length - 1].getAttributeNS(W14, 'paraId') : null;
    const meta = lastPid ? ex.get(lastPid) : undefined;
    const attrs: Record<string, unknown> = {
      id: `w${id}`,
      author: c.getAttributeNS(W, 'author') ?? '',
      date: moments.get(lastPid ?? '') || docxTime(c),
      text: list(c.getElementsByTagNameNS(W, 'p')).map(commentLine).join('\n').trim(),
      resolved: meta?.done === true,
    };
    if (lastPid) byParaId.set(lastPid, attrs);
    // An answer is a comment of its own in the part; the thread is what the editor
    // shows, so it is folded into its parent and gets no mark of its own.
    if (meta?.parent) replies.push({ parent: meta.parent, attrs });
    else out.set(id, attrs);
  }
  // The attr is written only where the file has a thread: an empty one is the mark's
  // default, and an editor document carries none.
  for (const r of replies) {
    const parent = byParaId.get(r.parent);
    if (!parent) continue;
    const list = (parent.replies as { author: string; date: string; text: string }[]) ?? [];
    list.push({ author: String(r.attrs.author), date: String(r.attrs.date), text: String(r.attrs.text) });
    parent.replies = list;
  }
  return out;
}

function variableNotes(files: Record<string, Uint8Array>): Map<string, string> | null {
  for (const path of Object.keys(files)) {
    if (!/^customXml\/item\d+\.xml$/.test(path) || !strFromU8(files[path]).includes(VARIABLE_NOTES_NS)) continue;
    let root: Element;
    try { root = parseXml(strFromU8(files[path])).documentElement; } catch { continue; }
    if (root.localName !== 'variables' || root.namespaceURI !== VARIABLE_NOTES_NS) continue;
    return new Map(Array.from(root.getElementsByTagNameNS(VARIABLE_NOTES_NS, 'variable'), (v) => [v.getAttribute('name') ?? '', v.textContent ?? '']));
  }
  return null;
}

// settings.xml's w:docVars → the user variables DOCVARIABLE fields read.
// Their descriptions stand in a custom XML part of the editor's own (variableNotesDocx).
function docxVariables(files: Record<string, Uint8Array>): UserVariable[] {
  const bytes = files['word/settings.xml'];
  if (!bytes) return [];
  try {
    const vars = Array.from(parseXml(strFromU8(bytes)).getElementsByTagNameNS(W, 'docVar'), (v): UserVariable => ({ name: v.getAttributeNS(W, 'name') ?? '', value: v.getAttributeNS(W, 'val') ?? '' }));
    const notes = vars.length ? variableNotes(files) : null;
    return notes ? vars.map((v) => ({ ...v, description: notes.get(v.name) })) : vars;
  } catch { return []; }
}

// docProps/core.xml → the document's descriptive properties (Word's File ▸ Info).
const DC_NS = 'http://purl.org/dc/elements/1.1/';
const CP_NS = 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties';

function docxDocProperties(files: Record<string, Uint8Array>): DocProperties {
  const bytes = files['docProps/core.xml'];
  if (!bytes) return { ...EMPTY_DOC_PROPERTIES, ...withCustom(docxCustomProperties(files['docProps/custom.xml'])) };
  let doc: Document;
  try { doc = parseXml(strFromU8(bytes)); } catch { return { ...EMPTY_DOC_PROPERTIES }; }
  const text = (ns: string, name: string) =>
    doc.getElementsByTagNameNS(ns, name)[0]?.textContent?.trim() ?? '';
  return {
    title: text(DC_NS, 'title'),
    subject: text(DC_NS, 'subject'),
    author: text(DC_NS, 'creator'),
    keywords: text(CP_NS, 'keywords'),
    description: text(DC_NS, 'description'),
    ...withCustom(docxCustomProperties(files['docProps/custom.xml'])),
  };
}

// docProps/custom.xml → Word's custom properties, each value by its vt: element.
function docxCustomProperties(bytes: Uint8Array | undefined): CustomProperty[] {
  if (!bytes) return [];
  let doc: Document;
  try { doc = parseXml(strFromU8(bytes)); } catch { return []; }
  return Array.from(doc.getElementsByTagName('*')).filter((e) => e.localName === 'property').flatMap((e) => {
    const value = Array.from(e.children)[0];
    return value ? [customPropFromDocx(e.getAttribute('name') ?? '', value.localName, value.textContent ?? '')] : [];
  });
}

// A section's paper (w:pgSz). A box wider than it is tall is landscape even where the
// producer left the attribute off, which is how LibreOffice's own DOCX reads.
function sectPaper(sect: Element | null): { orientation: Orientation; format: PageFormat | null } {
  const pgSz = sect ? fc(sect, 'pgSz') : null;
  const w = paperTw(sect, 'w'), h = paperTw(sect, 'h');
  return {
    orientation: pgSz?.getAttributeNS(W, 'orient') === 'landscape' || (w && h && w > h) ? 'landscape' : 'portrait',
    format: w && h ? pageFormatOf(twipToCm(w), twipToCm(h)) : null,
  };
}

function parseSectPr(sect: Element | null, ctx: Ctx, oddEven = false): {
  margins: PageMargins | null; orientation: Orientation | null; format: PageFormat | null;
  header: HfDoc; footer: HfDoc; headerFirst: HfDoc; footerFirst: HfDoc; differentFirstPage: boolean;
  headerEven: HfDoc; footerEven: HfDoc; differentOddEven: boolean;
  headerDistCm: number | null; footerDistCm: number | null;
} {
  const empty = { margins: null, orientation: null, format: null, header: null, footer: null, headerFirst: null, footerFirst: null, differentFirstPage: false, headerEven: null, footerEven: null, differentOddEven: false, headerDistCm: null, footerDistCm: null };
  if (!sect) return { ...empty, ...sectPaper(null), margins: sectMargins(null) };

  const { orientation, format } = sectPaper(sect);

  const pgMar = fc(sect, 'pgMar');
  const pageHighCm = paperTw(sect, 'h') / 1440 * 2.54 - 1;
  const clampCm = (tw: number | null) => (tw == null ? null : Math.min(pageHighCm, Math.max(0, round2(twipToCm(tw)))));
  const margins = sectMargins(sect);

  // Different first page: w:titlePg turns on the "first"-type refs for page 1.
  const titlePgEl = fc(sect, 'titlePg');
  const titlePg = !!titlePgEl && onOff(titlePgEl);
  const refId = (type: string, variant: 'default' | 'first' | 'even' = 'default') => {
    const ref = fcAll(sect, `${type}Reference`).find((r) => (r.getAttributeNS(W, 'type') ?? 'default') === variant);
    return ref?.getAttributeNS(R, 'id') ?? null;
  };

  const header = convertHfPart(refId('header'), ctx, sect);
  const footer = convertHfPart(refId('footer'), ctx, sect);
  const headerFirst = titlePg ? convertHfPart(refId('header', 'first'), ctx, sect) : null;
  const footerFirst = titlePg ? convertHfPart(refId('footer', 'first'), ctx, sect) : null;
  // Odd/even pages: settings.xml w:evenAndOddHeaders turns on the "even"-type refs.
  const headerEven = oddEven ? convertHfPart(refId('header', 'even'), ctx, sect) : null;
  const footerEven = oddEven ? convertHfPart(refId('footer', 'even'), ctx, sect) : null;
  return {
    margins, orientation, format, header, footer,
    headerFirst, footerFirst, differentFirstPage: titlePg,
    headerEven, footerEven, differentOddEven: oddEven,
    headerDistCm: clampCm(intAttr(pgMar, W, 'header')),
    footerDistCm: clampCm(intAttr(pgMar, W, 'footer')),
  };
}

// Margins closer than this (0.02 cm) are one section's, rounded.
const SAME_MARGIN_TWIPS = 11;

// The section's own page margins (w:pgMar). Word has no first-page variant of them.
const withMirror = (m: PageMargins | null, mirrored: boolean): PageMargins | null =>
  m && mirrored ? { ...m, mirrored: true } : m;

function sectMargins(sect: Element | null): PageMargins {
  const pgMar = sect ? fc(sect, 'pgMar') : null;
  const cm = (a: string, fallback: number) => {
    const tw = intAttr(pgMar, W, a);
    return tw == null ? fallback : Math.max(0, twipCm(tw));
  };
  // The gutter widens the left (inner) margin, or the top one under w:gutterAtTop;
  // w:rtlGutter puts it on the right, which the model has no field for, so there it only
  // widens that margin.
  const gutter = cm('gutter', 0);
  const rtlGutterEl = sect ? fc(sect, 'rtlGutter') : null;
  const onRight = !gutterTop && !!rtlGutterEl && onOff(rtlGutterEl);
  const onLeft = !gutterTop && !onRight;
  const fitted = fitMargins(
    { top: cm('top', 2.54) + (gutterTop ? gutter : 0), bottom: cm('bottom', 2.54), left: cm('left', 2.54) + (onLeft ? gutter : 0), right: cm('right', 2.54) + (onRight ? gutter : 0) },
    twipToCm(paperTw(sect, 'w')), twipToCm(paperTw(sect, 'h')));
  if (!(gutter > 0) || onRight) return fitted;
  return gutterTop ? { ...fitted, gutter: Math.min(gutter, fitted.top), gutterTop: true } : { ...fitted, gutter: Math.min(gutter, fitted.left) };
}

// One HfSet per section, in body order, resolving Word's "Link to Previous": a section
// that declares no reference of a type keeps the previous section's. w:titlePg is per
// section, odd/even is document-wide (settings.xml); the first-page zone passes through a
// section that shows none.
function sectionHfSets(
  sectPrs: (Element | null)[], ctx: Ctx, oddEven: boolean,
  doc: { format: PageFormat | null; orientation: Orientation | null; numFormat: PageNumFormat; mirrored: boolean; notes: NoteSettings },
): HfSet[] {
  const out: HfSet[] = [];
  // Word's edge→zone distances are per section too; the first section's are the
  // document's, so only a section that disagrees carries its own.
  const distOf = (sect: Element | null): HfDistances | null => {
    const pgMar = sect ? fc(sect, 'pgMar') : null;
    if (!pgMar) return null;
    const cm = (a: string, fallback: number) => {
      const tw = intAttr(pgMar, W, a);
      return tw == null ? fallback : Math.max(0, round2(twipToCm(tw)));
    };
    return { header: cm('header', HF_DISTANCE_CM), footer: cm('footer', HF_DISTANCE_CM) };
  };
  const docDist = distOf(sectPrs[0] ?? null);
  const sameDist = (a: HfDistances | null, b: HfDistances | null) =>
    !!a && !!b && Math.abs(a.header - b.header) < 0.01 && Math.abs(a.footer - b.footer) < 0.01;
  // Per kind, the first-page zone in force: which section names it, read when one shows it.
  const firstOf: Partial<Record<'header' | 'footer', { from: number; doc: () => HfDoc }>> = {};
  for (const sect of sectPrs) {
    const prev = out[out.length - 1] ?? EMPTY_HF_SET;
    const dist = distOf(sect);
    const titlePgEl = sect ? fc(sect, 'titlePg') : null;
    const titlePg = !!titlePgEl && onOff(titlePgEl);
    const zone = (type: 'header' | 'footer', variant: string, inherited: HfDoc): HfDoc => {
      const ref = sect
        ? fcAll(sect, `${type}Reference`).find((r) => (r.getAttributeNS(W, 'type') ?? 'default') === variant)
        : null;
      return ref ? convertHfPart(ref.getAttributeNS(R, 'id'), ctx, sect) : inherited;
    };
    const firstZone = (type: 'header' | 'footer'): HfDoc => {
      if (sect && fcAll(sect, `${type}Reference`).some((r) => r.getAttributeNS(W, 'type') === 'first')) {
        let read: HfDoc | undefined;
        firstOf[type] = { from: out.length, doc: () => (read === undefined ? (read = zone(type, 'first', null)) : read) };
      }
      const source = firstOf[type];
      if (!titlePg || !source) return null;
      const doc = source.doc();
      // The sections it passed through hold it, or a linked one would take their blank.
      for (const s of out.slice(source.from)) if (!s.differentFirstPage) s[`${type}First`] = doc;
      return doc;
    };
    // Only a section disagreeing with the document carries its own paper: matching it is
    // inheritance, not formatting, exactly as for the margins.
    const paper = sectPaper(sect);
    // w:pgNumType w:start restarts the numbering at this section; without it it counts
    // on. The first section's is the document's own start (read separately).
    const pgStart = sect ? intAttr(fc(sect, 'pgNumType'), W, 'start') : null;
    // w:fmt is per section too — a roman front matter before a decimal body.
    const pgFmt = DOCX_PAGE_NUM_FORMAT[fc(sect, 'pgNumType')?.getAttributeNS(W, 'fmt') ?? ''] ?? '1';
    out.push({
      startsOn: sectionStartSide(sect),
      vAlign: sectionVAlign(sect),
      docxSect: readDocxSect(sect, !out.length, doc.notes),
      // w:mirrorMargins is document-wide, so every section's pair is inner/outer.
      margins: withMirror(sectMargins(sect), doc.mirrored),
      distances: sameDist(dist, docDist) ? null : dist,
      pageNumberStart: out.length && pgStart != null ? clampPageStart(pgStart) : null,
      pageNumberFormat: out.length && pgFmt !== doc.numFormat ? pgFmt : null,
      format: paper.format && paper.format !== doc.format ? paper.format : null,
      orientation: paper.orientation && paper.orientation !== doc.orientation ? paper.orientation : null,
      header: zone('header', 'default', prev.header),
      footer: zone('footer', 'default', prev.footer),
      headerFirst: firstZone('header'),
      footerFirst: firstZone('footer'),
      differentFirstPage: titlePg,
      headerEven: oddEven ? zone('header', 'even', prev.headerEven) : null,
      footerEven: oddEven ? zone('footer', 'even', prev.footerEven) : null,
      differentOddEven: oddEven,
      // Naming no part of a kind at all is "Link to Previous" for all of them.
      ...(out.length && !(sect && fcAll(sect, 'headerReference').length) ? { headerLinked: true } : {}),
      ...(out.length && !(sect && fcAll(sect, 'footerReference').length) ? { footerLinked: true } : {}),
    });
  }
  return out.length ? out : [{ ...EMPTY_HF_SET }];
}

// A header/footer part → a zone doc, through the body's block converter with the part's
// own relationships and the section's text width. null = no part, or nothing in it.
function convertHfPart(relId: string | null, ctx: Ctx, sect: Element | null): HfDoc {
  if (!relId) return null;
  const target = ctx.rels.get(relId)?.target;
  if (!target) return null;
  const path = resolvePart('word/', target);
  const bytes = ctx.files[path];
  if (!bytes) return null;
  let doc: Document;
  try { doc = parseXml(strFromU8(bytes)); } catch { return null; }
  const root = doc.getElementsByTagNameNS(W, 'hdr')[0] ?? doc.getElementsByTagNameNS(W, 'ftr')[0];
  if (!root) return null;
  const zoneCtx: Ctx = {
    ...ctx, zone: true, footer: root.localName === 'ftr', footerTop: root.localName === 'ftr' ? new Set() : undefined, rels: parseRels(ctx.files[path.replace(/^word\/(.*)$/, 'word/_rels/$1.rels')]),
    openBookmarks: new Map(), pointBookmarks: new Set(), openComments: new Map(), commentDefs: new Map(), moveNames: moveNames(root),
    listCounters: new Map(), listCounted: new Map(), listKept: new Map(), listOverridden: new Set(),
    contentWidthCm: sectionContentWidthCm(sect), leftMarginCm: twipToCm(sideMarginsTw(sect).left), rightMarginCm: twipToCm(sideMarginsTw(sect).right),
    ...sectionHeightsCm(sect),
  };
  const zone: HfDoc = { type: 'doc', content: convertBlocks(Array.from(root.children), zoneCtx, 'zone') };
  if (hfIsEmpty(zone)) return null;
  foldChapterNames(zone as Node);
  if (zoneCtx.footerTop?.size) atFooterTop(zone.content as Node[], zoneCtx.footerTop);
  zone.content?.forEach((block) => scopeRevisions(block as Node, target));
  return zone;
}

// Revision ids need only be unique within a part, and the pane lists every part's changes.
function scopeRevisions(node: Node, part: string): void {
  const scoped = (a: Record<string, unknown>) => { a.id = `${part}:${a.id}`; };
  for (const m of node.marks ?? []) if (m.type === 'insertion' || m.type === 'deletion' || m.type === 'formatChange') scoped(m.attrs as Record<string, unknown>);
  const { revMark, revFormat } = (node.attrs ?? {}) as { revMark?: RevMark; revFormat?: Record<string, unknown> };
  for (const attrs of [revMark?.insertion, revMark?.deletion, revFormat]) if (attrs) scoped(attrs);
  node.content?.forEach((child) => scopeRevisions(child, part));
}
