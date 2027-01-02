// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docxTimes, isMoment, momentOf, W16DU_NS } from '../utils/changeTime';
import {
  Document, Packer, Paragraph, TextRun, ColumnBreak, ImageRun, RunProperties, ExternalHyperlink, InternalHyperlink, BookmarkStart, BookmarkEnd, PositionalTab, Tab,
  FootnoteReference, EndnoteIdReference,
  TableOfContents,
  Table, TableRow, TableCell, Header, Footer, PageNumber, SimpleField, ImportedXmlComponent, XmlComponent, XmlAttributeComponent,
  CommentRangeStart, CommentRangeEnd, CommentReference, InsertedTextRun, DeletedTextRun,
  AlignmentType, LevelFormat, LevelSuffix, UnderlineType, BorderStyle, ShadingType,
  WidthType, HeightRule, PageOrientation, LineRuleType, LineNumberRestartFormat, DocumentGridType, TableLayoutType, SectionType, NumberFormat,
  HorizontalPositionAlign, VerticalPositionRelativeFrom, HorizontalPositionRelativeFrom,
  TableAnchorType, RelativeHorizontalPosition, RelativeVerticalPosition,
  TextWrappingType, TextWrappingSide, TabStopType, LeaderType, Column,
} from 'docx';
import { clampColumnCount, sameColumns } from '../editor/extensions/columns';
import { columnWidthsAttr, columnWidthsFor } from '../utils/columnWidths';
import type { IParagraphPropertiesOptions, IRunOptions } from 'docx';
import { blockFormat, columnThroughMerged, sameBlockFormat, sameLevel, type FormerCell, type ListLevel, type RevFormat } from '../editor/extensions/trackChanges';
import { headerRowCount } from '../utils/headerRows';
import { linkedRuns, includeTextInstr } from '../utils/linkedSections';
import type { TiptapNode } from 'odf-kit';
import type {
  IRunStylePropertiesOptions, IFontAttributesProperties, ISpacingProperties, IIndentAttributesProperties,
  ILevelsOptions, IFloating, IBorderOptions, IParagraphStyleOptions, ICharacterStyleOptions,
  ITableFloatOptions,
} from 'docx';
import { strFromU8, strToU8 } from 'fflate';
import { unzipSync, passOn as zipSync, zip, breathe } from './zipParts';
import { tocStylesMark, type TocLevelStyle } from '../import/docxTocStyles';
import { isPlaceholderImage, isSvgDataUrl, keptPictureFor, pictureTypeOf, svgToPngDataUrl, SPACER_IMAGE } from '../import/imageFormats';
import { linkedPicture } from '../utils/linkedPicture';
import { bandStrokeCm, boxTextWidthCm, edgeInsets, WORD_STROKE_SHARE, type TextVAlign } from '../editor/extensions/textBox';
import { pictureLookOf, asLevel, asPictureBorder, asPictureOpacity } from '../utils/pictureLook';
import { DrawingWriter, relateDrawingParts, type DrawingPart } from '../utils/docxDrawing';
import { asWrapSide, sideGap, type WrapSide, colorModeOf, cropOf, wrapGap, wrapGapAttr, type ColorMode, type Crop, type WrapGap } from '../editor/extensions/image';
import { SHAPES, boxColor, shapeWidthPx, shapeAdjust, asStrokeDash, PRST_DASH, asFillGradient, asOpacity, foldAngle, type FillGradient, asShapeShadow, type ShapeShadow, type StrokeDash, boxHeads, isShapeKind, isLineKind, holdsNoText, drawingMlPath, asShapePreset, asTextArea, type PathHeads, type ShapeKind, type DrawingMlPreset, type TextArea } from '../utils/shapes';
import { cellFormatCode, isCellFormat } from '../utils/cellFormat';
import { toWordFormula, wordSigns, type FormulaSigns } from '../utils/tableFormula';
import { rtlRunFlags } from '../utils/bidi';
import { alignOf as alignWordOf, pageXOf, xInColumn, shareAbove, type AlignWord } from '../utils/frameAlign';
import { BY_STYLE, cellRawKeys, currentTableRaw, movedFrameRaw, normalizeTableRaw, rowRawKeys, tableRawKeys, tableRawXml, type TableRawEl } from '../utils/docxTableRaw';
import { isSymbolFont, markedPieces, symbolOf, type SymbolRef } from '../utils/symbolFonts';
import { cjkDocFont, langSlot, tagOfOdf, type ExportLanguage } from '../storage/documentLanguage';
import { DEFAULT_MARGINS, gutterEdge, gutterOf, type PageMargins } from '../storage/pageMargins';
import type { Orientation } from '../storage/pageOrientation';
import type { RecordLock } from '../storage/trackChanges.svelte';
import type { EditRestriction } from '../storage/editRestriction.svelte';
import { pageDimsCm, formatDimsCm, type PageFormat } from '../storage/pageFormat';
import { DEFAULT_TAB_INTERVAL_CM } from '../storage/tabInterval';
import { tableSpaceToParagraphs } from './tableSpace';
import { wordLayout, type SpacingAtPageStart, type SpacingModel } from '../storage/spacingModel';
import { HF_DISTANCE_CM, HF_ZONE_KEYS, continuedSet, hfIsEmpty, leftMargins, sameDoc, zoneEdges, type HfDoc, type HfSet } from '../storage/headerFooter';
import { DEFAULT_NOTE_SETTINGS, type NoteKind, type NoteNumFormat, type NoteSettings } from '../storage/noteSettings';
import { drawnNoteHang, noteMarkHangs, noteParaAttrs, ownNoteIndent } from '../utils/noteParagraph';
import { docxSeqName, indexSeqCategory, seqCategoryOf, stampSeqNames } from '../editor/extensions/caption';
import { controlText, showsPlaceholder, isLegacyField, EMPTY_FORM_TEXT, type ContentControlAttrs } from '../editor/extensions/contentControl';
import { sanitizeBookmarkName, stampBookmarkEdges, bookmarkEdgesOf } from '../editor/extensions/bookmark';
import { isCrossRefFormat, isCrossRefKind, type CrossRefFormat, type CrossRefKind } from '../editor/extensions/crossReference';
import { cleanIndexEntry, EDENTEXT_NS, indexPageText, pagePrint } from '../editor/extensions/indexEntry';
import { linkIndexRows } from './indexLinks';
import { indexKindOf, indexStyleDirs, INDEX_TITLES, INDEX_COLUMN_GAP_CM, type IndexKind, leaderOfLevel, levelFormats, levelIndentCm, levelLeaders, levelTextStops, listsBareCaptions, pagelessLevels, tabOfLevel, tocRange, tocSourceStyles } from '../editor/extensions/tableOfContents';
import { bibSources, citationText, DOCX_BIB_FIELD, DOCX_SOURCE_TYPE, type BibSource } from '../editor/extensions/bibliographyEntry';
import { docxBibStyle, isCitationStyle, type CitationStyle, type CiteBrackets } from '../utils/citationStyle';
import { HEADER_SHADE } from '../editor/extensions/tableHeaderRow';
import { padOn, parseBorderAttr, RULE_SIDES, type BorderLine, type BorderSide } from '../editor/extensions/tableCellBorders';
import { parseCellPadding, DEFAULT_CELL_PADDING } from '../editor/extensions/tableCellPadding';
import { cellTextFlow } from '../editor/extensions/tableCellAlign';
import { formatTabStops, parseTabStops, type TabAlign } from '../editor/extensions/tabStops';
import { dropCapChars, dropCapSize, normalizeDropCap, type DropCap } from '../editor/extensions/dropCap';
import { FRAME_PR_KEYS, normalizeFramePr } from '../editor/extensions/paragraphFrame';
import { moveRuledIndents } from '../styles/ruledIndents';
import { placeStyleFlags, withLinkedHalves } from '../styles/docxStyleFlags';
import { liveRunRaw } from '../utils/docxRunRaw';
import { withTheme } from '../utils/docxTheme';
import { boxesAfterTables } from './docxBoxFallback';
import { controlPartEntry } from '../utils/docxControlParts';
import { addCustomXml, applyControlsDocx, beginControls, controlMark, formMarker, fromMarker, heldMarker, hintPr } from './docxControls';
import { carriedStyleIds, linkTableStyles, TABLE_STYLE_LINK } from './docxTableStyles';
import { BREAK_CLEAR } from '../editor/extensions/hardBreak';
import { docxLinkAttrs } from '../utils/linkDetails';
import { hasTabs, heldAlignmentTabs, tabPieces } from '../utils/docxPtab';
import { paraRawHas, paraRawIndents, paraRawPayload, paraRawTabs, placeParaRaw, withoutParaRaw } from '../editor/extensions/docxParaRaw';
import { emphasisToWord, isEmphasis, normalizeTextScale, runKerns, type TextEffectAttrs, type W14El } from '../editor/extensions/textEffects';
import { isBidiEmbed } from '../utils/bidiEmbed';
import { eastAsianForDocx, eastAsianToDocx, textCombineIdOf, textCombineOf, type EastAsianProps } from '../utils/eastAsianLayout';
import { w14EffectsXml } from '../utils/w14Effects';
import { parseFeatures } from '../utils/fontFeatures';
import { firstLineCm, leftCm, rightCm } from '../editor/extensions/indent';
import { charStyleProps, listMarkerFormat, styleLevelMarker, type MarkerFormat } from '../editor/extensions/listMarker';
import { cellListsBefore, chainLevels, chainNumFormat, chainOf, ownChain, effectiveOrderedDefAt, NO_NUMBER, numAffixes, formatOrdinal, childCycle, orderedTypeDef, ROOT_ORDERED_CYCLE, type OrderedCycle, type OrderedListType } from '../utils/orderedListTypes';
import { fileListSpacing, jsonStyleName } from '../editor/listSpacing';
import { clampListLevels, DOCX_LIST_LEVELS, effectiveListLevel, levelInChain, listStyleMarginCm, listStyleOverridden, type ListStyle as ListStyleDef } from '../styles/listStyles';
import { isBulletLabel, listBase, MAX_OUTLINE_LEVELS, numberingLevel, outlineIsEmpty, outlineLists, showsLabel, type OutlineNumbering } from '../styles/outlineNumbering';
import { defaultBulletChar, symbolFontChar } from '../utils/bulletListTypes';
import { pictureBulletAttr, pictureBulletBytes, pictureBulletCharOf, pictureBulletFile, pictureBulletOf, pictureBulletSize } from '../utils/pictureBullet';
import { bakeCase, bakeZonesCase } from './bakeCase';
import { mergeDocxSect } from '../storage/docxSection';
import { DOCX_COMPAT_MODELLED, WORD_COMPAT_URI, carriedAttrs, carriedFont, carriedFontXml, carriedSetting, carriedSettingXml, docxCompatMode, orderedCompat } from '../storage/docxCompat';
import { carriedFormat, restartLevel, withCarriedLevel, withLevelTab, writeCustomNumFmts } from '../utils/docxLevel';
import { atLeastPt, exactPt } from '../utils/lineSpacing';
import { normalizeColor, GENERATOR, joinCutSections, mergeJoinedParagraphsJson, twinFontName, frameRank, labelledItems, statesStart, zoneParagraph, type HfExport } from './odt';
import { MAX_HEADING_LEVEL } from '../styles/headings';
import { isWordStyle } from '../styles/productStyles';
import { docInfoAsForeign } from '../editor/extensions/docInfoField';
import { NEST_CLOSE, NEST_OPEN, NEST_SEP, isUserField, undeclaredConditionVars, userFieldAsForeign, variableMap } from '../editor/extensions/userFields';
import { mergeFieldAsForeign } from '../editor/extensions/mergeField';
import { EMPTY_DOC_PROPERTIES, customPropsDocx, type DocProperties, VARIABLE_NOTES_ID, VARIABLE_NOTES_NS, variableNotesDocx } from '../storage/docProperties';
import { DEFAULT_PAGE_NUMBERING, type PageNumbering } from '../storage/pageNumbering';
import { borderPaddings, borderSides, EMPTY_PAGE_DECOR, isEmptyPageDecor, pictureMarkSize, watermarkSize, type MarkSet, type PageBorder, type PageDecor, type PageMark, type PictureMark, type Watermark } from '../storage/pageDecor';
import { documentMarks, hasMark, markOf, withDocumentMarks, type MarkKind } from '../storage/pageMarks';
import { asPageFieldFormat, pageFieldInstr, pageFieldNumber } from '../utils/pageFieldFormat';
import { FOLD_MARK_MM, PUNCH_MARK_MM, MARK_START_MM, FOLD_MARK_LEN_MM, PUNCH_MARK_LEN_MM, FOLD_MARK_NAME } from '../storage/foldMarks';
import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../storage/lineNumbering';
import { lookOf, type Look } from '../storage/sectionLook';
import { DEFAULT_LINE_GRID, type LineGrid } from '../storage/lineGrid';

// A numChain as w:lvlText has it: "%1.%3".
const docxChain = (chain: string): string => chain.replace(/%(\d+)%/g, '%$1');

// A number level's w:lvlText: the list's own text around the number ("(%1)", "§ %1"), or
// around a chain's numbers ("%1.%2"). A "%" beside it stays single: the format knows no escape.
const lvlTextOf = (attrs: { numPrefix?: unknown; numSuffix?: unknown; numChain?: unknown } | null | undefined, def: Parameters<typeof numAffixes>[1], depth: number, chained = false): string => {
  const { prefix, suffix } = numAffixes(attrs, def);
  if (!def.numFormat) return prefix + suffix;
  return prefix + docxChain(ownChain(attrs?.numChain, depth + 1) ?? chainOf(chained ? 1 : depth + 1, depth + 1)) + suffix;
};

// The page-number formats → Word's own names.
const DOCX_PAGE_NUM_FORMAT = {
  '1': NumberFormat.DECIMAL, i: NumberFormat.LOWER_ROMAN, I: NumberFormat.UPPER_ROMAN,
  a: NumberFormat.LOWER_LETTER, A: NumberFormat.UPPER_LETTER, aa: NumberFormat.LOWER_LETTER, AA: NumberFormat.UPPER_LETTER,
  '01, 02, 03, ...': NumberFormat.DECIMAL_ZERO, '-1-': NumberFormat.NUMBER_IN_DASH,
} as const;
import { builtinStyleSheet, DEFAULT_STYLE, fontClass, headingOf, markLine, resolveStyle, styleLine, type ParaProps, type Style, type StyleLine, type StyleSheet, type TextProps } from '../styles/styleSheet';
import { parseTableLook, regionText, type TableStyle } from '../styles/tableStyles';
import { findFormat, renderFormat, docxPicture, localeTag, DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT } from '../utils/dateTime';
import { parseLatex } from '../math/latex';
import { firstBlockJson, opensSectionJson, setsInUse } from '../utils/sectionOpener';
import { ommlDocument, OMML_NS } from '../math/omml';
import { deobfuscateOdttf, type EmbeddedFont } from '../fonts/embeddedFonts';
import { applyOleObjects } from './docxOle';
import { chartObjectFor } from '../utils/chartData';
import { asTextWarp, type TextWarp } from '../utils/textWarp';
import { asEmbeddedObject, keptSmartArt, oleObjectFor, writeDocxDiagram, writeDocxObject, DOCX_CHART_REL, DOCX_CHART_URI, DOCX_DIAGRAM_URI, type EmbeddedObject, type SmartArtObject } from '../utils/embeddedObject';
import { emptyMarkRun, type MarkJson } from '../utils/markRun';

// BCP-47 tag for rendering a fixed field's cached text; set at buildDocx start from
// the document language (Word recomputes an auto field on open using its own locale).
let docLangTag = 'en-US';
// The sheet of the export in flight, so the table/cell emitters can resolve a named
// table style without threading it through every helper (mirrors odt.ts).
let exportSheet: StyleSheet = builtinStyleSheet();
let exportWordLayout = false;
// Whether the page leaves out the space above a cell's first block (`data-flat-start`).
let exportFlatStart = false;
// The chapter numbering of the export in flight and the further lists headings count in.
let exportOutline: (OutlineNumbering | null)[] | null = null;
// Each one's w:numId, for the text boxes, which are written into the finished package.
const outlineNumIds = new Map<string, string>();
const outlineReference = (list: number) => (list ? `num-outline-${list + 1}` : 'num-outline');
// The paragraph style a level's headings wear where it is not that level's Heading style.
let exportChapterStyles = new Map<number, string>();
// The page's direction, which the document defaults carry as w:bidi: a block is
// right-to-left by its own `dir`, else by the page.
let exportPageRtl = false;
// Whether w:tblInd is to the cell's text: the compatibilityMode written is below 15.
let exportTblIndToText = false;
// The ids of the opened file's table styles, by name (docxTableStyles.ts).
let exportCarriedStyles = new Map<string, string>();
const isRtl = (attrs: TiptapNode['attrs']): boolean => attrs?.dir === 'rtl' || (attrs?.dir !== 'ltr' && exportPageRtl);
// Whether the table whose cells are being written runs right to left.
let aroundTableRtl = false;
// Whether the section being written runs right to left; a paragraph's w:bidi never asks.
let exportSectionRtl = false;
// Inside a section in columns, where a frame is placed from its column: `margin` is the page's.
let exportInColumns = false;
// What the contents without level styles say of each level, for the toc styles made up for them.
let exportTocLevels = new Map<number, TocLevelStyle>();
let exportIndexDirs = new Map<string, 'ltr' | 'rtl'>();
// What separates the items of a field's list: the file's w:listSeparator, else a comma; with
// a table formula in the document, the signs the formulas are written with.
let exportListSeparator = ',';
let exportFormulaSigns: FormulaSigns = wordSigns('en');
let exportFormulaTag = 'en';
// An index goes out without finished rows, so the program opening the file is to fill it.
let exportIndexUnfinished = false;
function inTable<T>(rtl: boolean, write: () => T): T {
  const outer = aroundTableRtl;
  aroundTableRtl = rtl;
  try { return write(); } finally { aroundTableRtl = outer; }
}

// DOCX export. Mirrors export/odt.ts feature-for-feature, but builds OOXML via the
// `docx` library instead of odf-kit. Lazy-loaded from App.svelte so neither this
// module nor `docx` enters the initial bundle. Import is a later, separate step.

type Writable<T> = { -readonly [P in keyof T]: T[P] };

// Font shown on screen (bundled, metric-identical to Times New Roman) vs. the font
// declared in the file — same trade-off as odt.ts.
const SCREEN_FONT = 'Liberation Serif';
const DOC_FONT = 'Times New Roman';


// A font pair as w:rFonts: the western font in the slots Word sets Latin and complex text
// from, the asian one in w:eastAsia. A slot left out inherits, as the pair does on screen.
function fontPair(west: unknown, asian: unknown, map: (f: string) => string): IFontAttributesProperties | undefined {
  const w = typeof west === 'string' && west ? map(west) : undefined;
  const a = typeof asian === 'string' && asian ? map(asian) : undefined;
  return w || a ? { ascii: w, hAnsi: w, cs: w, eastAsia: a } : undefined;
}
const screenToDoc = (f: string) => (f === SCREEN_FONT ? DOC_FONT : f);

// Word keeps three languages per run and reads text from the one of its script alone:
// Chinese, Japanese and Korean from w:eastAsia, Arabic and Hebrew from w:bidi, the rest
// from w:val. Each tag goes to its slot; a later tag wins it: the run's over the block's.
type LangProp = { value?: string; eastAsia?: string; bidirectional?: string };
const LANG_SLOT_KEY = { west: 'value', asian: 'eastAsia', complex: 'bidirectional' } as const;
function langProp(...tags: unknown[]): LangProp | undefined {
  const out: LangProp = {};
  for (const tag of tags) if (typeof tag === 'string' && tag) out[LANG_SLOT_KEY[langSlot(tag)]] = tag;
  return Object.keys(out).length ? out : undefined;
}
function langXml(...tags: unknown[]): string {
  const p = langProp(...tags);
  if (!p) return '';
  const attr = (name: string, v?: string) => (v ? ` w:${name}="${escapeXml(v)}"` : '');
  return `<w:lang${attr('val', p.value)}${attr('eastAsia', p.eastAsia)}${attr('bidi', p.bidirectional)}/>`;
}

// Effective bullet glyph of a list node: its bulletChar attr, else its named list
// style's level, else the default cycle.
function bulletCharOf(node: TiptapNode, depth0: number, style: ListStyleDef | null = null): string {
  const pic = node.type === 'bulletList' ? pictureBulletCharOf(node.attrs) : null;
  const ch = pic ?? effectiveListLevel(node.attrs ?? {}, node.type === 'orderedList', style, depth0 + 1).bulletChar;
  return ch ?? defaultBulletChar(depth0);
}

// The named list style governing a top-level list (null = none, or an unknown name).
function listStyleOf(node: TiptapNode): ListStyleDef | null {
  const name = node.attrs?.listStyleName;
  return typeof name === 'string' && name ? exportSheet.list?.[name] ?? null : null;
}

// The list's numbering key after its style (node attr ?? style level ?? null).
function effOrderedKey(node: TiptapNode, style: ListStyleDef | null, depth0: number): string | null {
  return effectiveListLevel(node.attrs ?? {}, node.type === 'orderedList', style, depth0 + 1).listStyleType;
}

// List geometry: 0.5in left step per level, 0.25in hanging for the marker (Word defaults).
const LIST_LEFT_STEP_CM = 1.27;
const LIST_HANGING_CM = 0.635;
// A list's hang as Word splits it by sign: a negative one is a first-line indent.
function listHangIndent(hangingCm: number | null): { hanging?: number; firstLine?: number } {
  const cm = hangingCm ?? LIST_HANGING_CM;
  return cm < 0 ? { firstLine: cmToTwip(-cm) } : { hanging: cmToTwip(cm) };
}

// ODF num-format char → Word numbering format.
const ORDERED_FORMAT: Record<string, (typeof LevelFormat)[keyof typeof LevelFormat]> = {
  '': LevelFormat.NONE,
  '1': LevelFormat.DECIMAL,
  a: LevelFormat.LOWER_LETTER,
  A: LevelFormat.UPPER_LETTER,
  i: LevelFormat.LOWER_ROMAN,
  I: LevelFormat.UPPER_ROMAN,
  '01, 02, 03, ...': LevelFormat.DECIMAL_ZERO,
  // By their sample, until `writeCustomNumFmts` writes the level.
  ...Object.fromEntries(['001, 002, 003, ...', '0001, 0002, 0003, ...', '00001, 00002, 00003, ...'].map((f) => [f, f as typeof LevelFormat.DECIMAL])),
  // Word has one letter format per alphabet and repeats the letter past the last one;
  // LibreOffice writes both of its counting modes to it.
  aa: LevelFormat.LOWER_LETTER,
  AA: LevelFormat.UPPER_LETTER,
  // Stands in for Arabic-Indic digits until `arabicIndicLevels` writes the level.
  '١, ٢, ٣, ...': LevelFormat.HINDI_NUMBERS,
  'أ, ب, ت, ...': LevelFormat.ARABIC_ALPHA,
  'ا, ب, ج, ...': LevelFormat.ARABIC_ABJAD,
  'а, б, .., аа, аб, ... (ru)': LevelFormat.RUSSIAN_LOWER,
  'а, б, .., аа, бб, ... (ru)': LevelFormat.RUSSIAN_LOWER,
  'А, Б, .., Аа, Аб, ... (ru)': LevelFormat.RUSSIAN_UPPER,
  'А, Б, .., Аа, Бб, ... (ru)': LevelFormat.RUSSIAN_UPPER,
  // Probed: LibreOffice writes chineseCountingThousand for 一、二、三 and reads
  // chineseCounting as the same thing.
  '一, 二, 三, ...': LevelFormat.CHINESE_COUNTING_THOUSAND,
  '壹, 贰, 叁, ...': LevelFormat.CHINESE_LEGAL_SIMPLIFIED,
  '甲, 乙, 丙, ...': LevelFormat.IDEOGRAPH_TRADITIONAL,
  '①, ②, ③, ...': LevelFormat.DECIMAL_ENCLOSED_CIRCLE,
  'ア, イ, ウ, ...': LevelFormat.AIUEO_FULL_WIDTH,
  'イ, ロ, ハ, ...': LevelFormat.IROHA_FULL_WIDTH,
  '가, 나, 다, ...': LevelFormat.GANADA,
  'ㄱ, ㄴ, ㄷ, ...': LevelFormat.CHOSUNG,
  '일, 이, 삼, ...': LevelFormat.KOREAN_COUNTING,
  '하나, 둘, 셋, ...': LevelFormat.KOREAN_LEGAL,
};

// ---- unit conversions ------------------------------------------------------
const TWIPS_PER_CM = 1440 / 2.54; // 566.929
const cmToTwip = (cm: number) => Math.round(cm * TWIPS_PER_CM);
const ptToTwip = (pt: number) => Math.round(pt * 20);
const pxToTwip = (px: number) => Math.round((px * 1440) / 96); // px @96dpi → twips

const DOCX_TAB_TYPE: Record<TabAlign, (typeof TabStopType)[keyof typeof TabStopType]> = {
  left: TabStopType.LEFT, center: TabStopType.CENTER,
  right: TabStopType.RIGHT, decimal: TabStopType.DECIMAL,
};

// w:tabs for a stop set that replaces the inherited one (the editor's and ODF's rule):
// Word adds a paragraph's or style's stops to those it inherits, so each inherited stop
// the set lacks is cleared. 'none' is no stops; null or undefined inherits.
function docxTabStops(own: unknown, inherited: unknown) {
  if (typeof own !== 'string' || !own) return undefined;
  const stops = parseTabStops(own);
  const clears = parseTabStops(inherited).filter((i) => !stops.some((s) => s.pos === i.pos));
  const out = [
    ...clears.map((c) => ({ type: TabStopType.CLEAR, position: cmToTwip(c.pos) })),
    ...stops.map((s) => ({ type: DOCX_TAB_TYPE[s.align], position: cmToTwip(s.pos), leader: DOCX_LEADER[s.leader ?? ''] })),
  ];
  return out.length ? out : undefined;
}
// The fill character a stop repeats across its gap; anything else means none.
const DOCX_LEADER: Record<string, (typeof LeaderType)[keyof typeof LeaderType] | undefined> = {
  '.': LeaderType.DOT, '-': LeaderType.HYPHEN, '_': LeaderType.UNDERSCORE, '·': LeaderType.MIDDLE_DOT,
};
const EMU_PER_PX = 9525;
const EMU_PER_PT = 12700;
const EMU_PER_CM = 360000;

// Sentinel wrapping a formula's index inside its own run; the library has no OMML, so
// applyFormulasDocx swaps that run for <m:oMath> in the same post-pack pass. U+E012,
// matching export/odt.ts's MTH.
const MTH = '';

// Sentinel wrapping a ruby annotation's index inside its own run; the library has no
// w:ruby, so applyRubyDocx swaps that run for one. U+E021, matching export/odt.ts.
const RBY = '\uE021';

// A placeholder field becomes a tagged <w:sdt> content control the package can't emit;
// applyPlaceholdersDocx swaps the sentinel run for one. U+E022, matching export/odt.ts.
const PLH = '\uE022';
export const PLACEHOLDER_SDT_TAG = 'edentext-placeholder';

// A form control's sentinel run; applyContentControlsDocx swaps it for its <w:sdt>. U+E03A.
const CCT = '\uE03A';

// Formulas collected while serializing, in document order (module-level like
// docLangTag: inlineToRuns is reached from every block path without a collector).
type FormulaDocx = { latex: string; display: boolean; align?: unknown; size?: number };
let docFormulas: FormulaDocx[] = [];

// The ruby annotations, in the same document order their sentinels are met in.
type RubyDocx = { base: string; text: string };
let docRubies: RubyDocx[] = [];
let docPlaceholders: string[] = [];
let docControls: ContentControlAttrs[] = [];
// Every list instance a header or footer uses (zoneLists) or a recorded format change names:
// the package writes numbering.xml before those are seen, so they are registered ahead.
let docZoneLists: { reference: string; instance: number }[] | null = null;

// The sources cited, one per tag in document order — Word keeps them in a custom-XML
// part and the CITATION fields only name the tag. Module-level like docFormulas.
let docSources: BibSource[] = [];
// A source cited more than once keeps the fullest record its citations carry.
const addDocSource = (source: BibSource): void => {
  const i = docSources.findIndex((s) => s.identifier === source.identifier);
  if (i < 0) docSources.push(source);
  else docSources[i] = bibSources([docSources[i], source])[0];
};

// The document's citation style: its bibliography index carries it, as in both formats.
function docCitationStyle(node: TiptapNode): CitationStyle {
  if (node.type === 'tableOfContents' && node.attrs?.index === 'bibliography'
    && isCitationStyle(node.attrs?.citationStyle)) return node.attrs.citationStyle;
  for (const child of node.content ?? []) {
    const found = docCitationStyle(child);
    if (found !== 'key') return found;
  }
  return 'key';
}

// The brackets the bibliography index puts round a number or short name, if its own.
function docCiteBrackets(node: TiptapNode): CiteBrackets | null {
  if (node.type === 'tableOfContents' && node.attrs?.index === 'bibliography') {
    const b = node.attrs.citeBrackets as CiteBrackets | null | undefined;
    if (b && typeof b === 'object') return b;
  }
  for (const child of node.content ?? []) {
    const found = docCiteBrackets(child);
    if (found) return found;
  }
  return null;
}

// Word numbers footnotes and endnotes in separate files, so each class counts from 1.
// Filled from the note section before the body is walked, then read by the anchor —
// module-level for the same reason as docFormulas.
// Every section's left margin: which x counted from the sheet still holds (frameAlign.ts).
let docLefts: number[] = [];
let docNoteIds = new Map<string, { id: number; kind: NoteKind; label: string | null }>();
// The boxes inlineToRuns met, in document order; applyTextBoxesDocx writes them. A
// module-level collector like docNoteIds: a box sits in a run, and the run builder is
// reached from every paragraph path there is.
let docTextBoxes: TextBoxDocx[] = [];
// A box's tables: tableToDocx needs the package's numbering and styles, so each is
// staged at the body's end and applyTextBoxesDocx moves its XML into the box.
let docBoxTables: { node: TiptapNode; widthCm: number }[] = [];

// Comments, numbered in document order before the runs are built — Word's ids are
// integers and word/comments.xml has to exist before the Document is constructed.
type CommentDocx = { id: number; author: string; date: string; text: string; resolved: boolean; parent?: number };
let docComments: CommentDocx[] = [];
let docCommentIds = new Map<string, number>();
// The answers in each comment's thread, by the comment's Word id: each is a comment of
// its own, referenced at the same anchor and tied to its parent in commentsExtended.xml.
let docCommentReplies = new Map<number, number[]>();

function collectComments(node: TiptapNode): void {
  for (const child of node.content ?? []) {
    // A picture, a formula or a field carries its comment as a run of text does.
    const marks = (child.marks ?? []).filter(m => m.type === 'comment' && m.attrs?.id);
    for (const mark of marks) {
      const id = String(mark.attrs?.id);
      if (docCommentIds.has(id)) continue;
      const parsed = (raw: string) => (Number.isNaN(momentOf(raw).getTime()) ? new Date().toISOString() : raw);
      const parent = docComments.length;
      docCommentIds.set(id, parent);
      docComments.push({
        id: parent,
        author: String(mark.attrs?.author ?? ''),
        date: parsed(String(mark.attrs?.date ?? '')),
        text: String(mark.attrs?.text ?? ''),
        resolved: mark.attrs?.resolved === true,
      });
      const replies = Array.isArray(mark.attrs?.replies) ? mark.attrs.replies : [];
      if (replies.length) {
        docCommentReplies.set(parent, replies.map((r: { author?: string; date?: string; text?: string }) => {
          const id = docComments.length;
          docComments.push({
            id, parent,
            author: String(r?.author ?? ''),
            date: parsed(String(r?.date ?? '')),
            text: String(r?.text ?? ''),
            resolved: false,
          });
          return id;
        }));
      }
    }
    collectComments(child);
  }
}

// Sentinel wrapping a text box's index in a marker paragraph (same trick as
// export/odt.ts): the docx library can't emit DrawingML shapes, so buildDocx swaps
// the marker for a hand-built <w:drawing><wps:wsp> in a zip post-processing pass.
const TBX = '';
// Brackets a box's staged table (S/E), whose place in the box is a `boxTable` block.
const TBT = '';
// Wraps the index of a numbering definition minted for a box's list; the ids only
// become known once the packed numbering.xml is in hand.
const TXBX_NUM = '';
// Marks a paragraph whose w:pPr must gain <w:suppressAutoHyphens/> — the docx package
// has no option for it, so a post-pack pass writes it and drops this run.
const NOHYP = '';
// Marks a paragraph off the page's line grid: <w:snapToGrid w:val="0"/>, the same way.
const NOSNAP = '\uE023';
// Wraps the w:ind character attributes the docx package lacks (leftChars, rightChars, …),
// which the same pass adds to the paragraph's w:ind.
const INDC = '\uE025';
// Wraps a drop cap paragraph's w:framePr attributes, written by the same pass.
const DCAP = '\uE040';
// Wraps the paragraph properties nobody draws (docxParaRaw.ts), written by the same pass.
const PRAW = '\uE043';
// The number of a link's details in `docLinkDetails`, in a run ahead of the link's own.
const LNKD = '\uE046';
let docLinkDetails: string[] = [];
// Marks a paragraph that turns its style's page break before off: <w:pageBreakBefore w:val="0"/>.
const NOPGB = '\uE041';
// Marks a list item's further paragraph: numId 0, as LibreOffice writes one (import: continuedLevel).
const FURTHER = '\uE042';

// Wraps a picture's crop in its name (docPr); the docx package writes an empty
// <a:srcRect/>, which a post-pack pass fills from it. Its colour mode rides the same way.
const CROP = '\uE030';
const COLOR = '\uE031';

// Brackets the runs of a recorded atom (picture, formula, field): the package's revision
// runs hold only text, so applyAtomRevisionsDocx swaps each pair for its w:ins or w:del.
const ARV = '\uE032';
type AtomRevisionDocx = { el: 'w:ins' | 'w:del'; id: number; author: string; date: string };
let docAtomRevisions: AtomRevisionDocx[] = [];

// The two bracket texts for an atom carrying a recorded change, else null.
function atomRevisionMarks(node: TiptapNode): [string, string] | null {
  if (node.type === 'text' || node.type === 'hardBreak') return null;
  const rev = revisionOf(node), under = stackedOf(node);
  if (!rev) return null;
  docAtomRevisions.push({ el: rev.kind === 'insertion' ? 'w:ins' : 'w:del',
    id: under ? stackedDelId(rev, under) : docRevisionId(rev.attrs.id), author: rev.attrs.author, date: rev.attrs.date });
  const i = docAtomRevisions.length - 1;
  return [`${ARV}o${i}${ARV}`, `${ARV}c${i}${ARV}`];
}
// A picture's outline, shadow, see-through share and levels (utils/pictureLook.ts) ride
// its name as base64 JSON, for the same pass to write into its blip and pic:spPr.
const LOOK = '\uE034';
// Wraps a picture's link target in its name, which the same pass turns into a:hlinkClick.
const HREF = '\uE035';
// Wraps the index of a chart kept from a DOCX file (utils/embeddedObject.ts) in its
// picture's name; applyChartsDocx writes the chart's parts and points the frame at them.
const CHART = '\uE036';
let docCharts: EmbeddedObject[] = [];
// Wraps the index of a picture's kept file (`keptPictureFor`) and address (`linkedPicture`) in
// its name, which applyKeptPicturesDocx turns into a media part and a relationship of its blip.
const KEPT = '\uE037';
// Wraps the index of a kept embedded object in its picture's name, which applyObjectsDocx
// (export/docxOle.ts) turns into a w:object of the object and that picture.
const OLE = '\uE046';
let docOle: EmbeddedObject[] = [];
type OwnPicture = { bytes: Uint8Array; mime: string; ext: string };
let docKept: { pic: OwnPicture | null; link: string | null; alone: boolean }[] = [];
// Wraps the index of a picture's attributes in its name where it keeps DrawingML of its own
// (utils/docxDrawing.ts), which the picture pass writes in; the media that names waits here.
const RAW = '\uE039';
let docRaw: Record<string, unknown>[] = [];
let docRawParts = new Map<string, DrawingPart>();
// The look's a:blip children (a watermark's a:lum is its colour mode's) and pic:spPr tail.
function pictureLookXml(look: Record<string, unknown> | null, mode: ColorMode | null): { blip: string; sp: string } {
  if (!look) return { blip: '', sp: '' };
  const o = asPictureOpacity(look.opacity), br = asLevel(look.brightness), ct = asLevel(look.contrast), b = asPictureBorder(look.border);
  const blip = (o != null ? `<a:alphaModFix amt="${Math.round(o * 100000)}"/>` : '')
    + ((br || ct) && mode !== 'watermark' ? `<a:lum${br ? ` bright="${br * 1000}"` : ''}${ct ? ` contrast="${ct * 1000}"` : ''}/>` : '');
  const ln = b ? `<a:ln w="${Math.round(b.widthPt * EMU_PER_PT)}"><a:solidFill><a:srgbClr val="${hexColor(b.color) ?? '000000'}"/></a:solidFill>${b.dash ? `<a:prstDash val="${PRST_DASH[b.dash]}"/>` : ''}</a:ln>` : '';
  return { blip, sp: ln + effectsXml(asShapeShadow(look.shadow)) };
}
// A cast shadow as DrawingML's: its offset as a distance and a direction, clockwise from the x axis.
function effectsXml(sh: ShapeShadow | null): string {
  return sh
    ? `<a:effectLst><a:outerShdw blurRad="${Math.round(sh.blur * EMU_PER_PX)}" dist="${Math.round(Math.hypot(sh.x, sh.y) * EMU_PER_PX)}"`
      + ` dir="${Math.round(foldAngle((Math.atan2(sh.y, sh.x) * 180) / Math.PI) * 60000) % 21600000}" algn="tl" rotWithShape="0">`
      + `<a:srgbClr val="${hexColor(sh.color) ?? '000000'}">${sh.opacity < 1 ? `<a:alpha val="${Math.round(sh.opacity * 100000)}"/>` : ''}</a:srgbClr></a:outerShdw></a:effectLst>`
    : '';
}
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
let docPictureMarks = false;
const srcRectXml = (c: Crop | null) => c
  ? `<a:srcRect l="${Math.round(c.l * 100000)}" t="${Math.round(c.t * 100000)}" r="${Math.round(c.r * 100000)}" b="${Math.round(c.b * 100000)}"/>`
  : '<a:srcRect/>';
// The blip effect for a colour mode: the washout pair is what both word processors write.
const BLIP_EFFECT: Record<ColorMode, string> = {
  greyscale: '<a:grayscl/>',
  mono: '<a:biLevel thresh="50000"/>',
  watermark: '<a:lum bright="70000" contrast="-70000"/>',
};

const WP_NS = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// CSS font-size string ("12pt", "16px", "1.2em") → Word half-points. em is relative
// to the 12pt body. Returns undefined when unparseable.
function fontSizeToHalfPoints(css: string): number | undefined {
  const m = /^([\d.]+)\s*(pt|px|em|rem)?$/.exec(css.trim());
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return undefined;
  const unit = m[2] || 'pt';
  const pt = unit === 'px' ? n * 0.75 : unit === 'em' || unit === 'rem' ? n * 12 : n;
  return Math.max(1, Math.round(pt * 2));
}

// normalizeColor → Word's #-less uppercase hex; named colors pass through (rarely used).
function hexColor(input: string): string | undefined {
  const n = normalizeColor(input);
  if (!n) return undefined;
  return n.startsWith('#') ? n.slice(1) : n;
}

// The level's number/bullet formatting (w:lvl/w:rPr) — Word carries it per level, so
// only a list whose items agree has one (listMarkerFormat).
function markerRunProps(node: TiptapNode, style: ListStyleDef | null = null, depth = 0): Writable<IRunStylePropertiesOptions> | undefined {
  return formatRunProps(listMarkerFormat(node, charStyleProps(exportSheet), styleLevelMarker(node, style, depth + 1)));
}

function formatRunProps(format: Partial<MarkerFormat> | null | undefined): Writable<IRunStylePropertiesOptions> | undefined {
  if (!format) return undefined;
  const props: Writable<IRunStylePropertiesOptions> = {};
  if (format.fontFamily) props.font = format.fontFamily === SCREEN_FONT ? DOC_FONT : format.fontFamily;
  if (format.fontWeight) props.bold = !/^(normal|400)$/.test(format.fontWeight);
  if (format.fontStyle === 'italic') props.italics = true;
  if (format.fontSize) props.size = fontSizeToHalfPoints(format.fontSize);
  if (format.color) props.color = hexColor(format.color);
  return props;
}

// A symbol font addresses its glyphs by private-use code: a label in one either writes
// its char that way or, with no glyph mapped to it, leaves the font to the text's.
function symbolBullet(char: string, run: Writable<IRunStylePropertiesOptions> | undefined) {
  const font = typeof run?.font === 'string' ? run.font : undefined;
  const code = isSymbolFont(font) ? symbolFontChar(char, font) : null;
  return { text: code ?? char, run: code ? run : textMarkerRun(run) };
}

function textMarkerRun(run: Writable<IRunStylePropertiesOptions> | undefined) {
  if (!run || typeof run.font !== 'string' || !isSymbolFont(run.font)) return run;
  const { font: _font, ...rest } = run;
  return Object.keys(rest).length ? rest : undefined;
}

// A level's place: which end of the hanging indent its label is set against (w:lvlJc),
// its indent and what follows the label.
function levelGeometry(eff: ReturnType<typeof effectiveListLevel>, depth: number, extraIndentCm: number) {
  const indent: IIndentAttributesProperties = {
    left: cmToTwip((depth + 1) * LIST_LEFT_STEP_CM + extraIndentCm), ...listHangIndent(eff.hanging),
  };
  return {
    alignment: eff.markerAlign === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT, indent,
    suffix: eff.markerSuffix === 'space' ? LevelSuffix.SPACE : eff.markerSuffix === 'nothing' ? LevelSuffix.NOTHING : undefined,
  };
}

// ---- numbering registry ----------------------------------------------------
// docx needs every numbering definition up front, so the body is built first: one
// reference per top-level list, each nesting level's format filled in when first met.
type ListTarget = { reference: string; instance: number };
type KeyedList = ListTarget & { key: string };
class Numbering {
  readonly config: { reference: string; levels: ILevelsOptions[] }[] = [];
  private map = new Map<string, ILevelsOptions[]>();
  private mlRefs = new Set<string>();
  // The levels of a reference counting in no digits that a chain's labels show in digits.
  private digitLevels = new Map<string, number[]>();
  private counter = 0;
  // What the levels of a reference carry from a DOCX (utils/docxLevel.ts), by level.
  readonly carried = new Map<string, Record<number, unknown>>();
  private styleRefs = new Map<string, { reference: string; configIndex: number; instances: number; lastEnd: number }>();
  // The last ordered list written, which a continued one (orderedList.ts) shares its
  // numbering with, as Word counts one numId on across whatever stands between.
  lastOrdered: { reference: string; instance: number; end: number; counts: number[] } | null = null;
  /** For a table's lists: the list in a cell before that each counts on from, and where each ended. */
  readonly cellBefore = new Map<TiptapNode, TiptapNode>();
  readonly cellEnds = new Map<TiptapNode, NonNullable<Numbering['lastOrdered']>>();

  private carry(reference: string, level: number, docx: unknown): void {
    if (!docx) return;
    const levels = this.carried.get(reference) ?? {};
    this.carried.set(reference, { ...levels, [level]: levels[level] ?? docx });
  }

  newReference(): string {
    const reference = `num-${this.counter++}`;
    const levels: ILevelsOptions[] = [];
    this.map.set(reference, levels);
    this.config.push({ reference, levels });
    return reference;
  }

  // One shared reference per named list style, all 9 levels pre-filled from its
  // definition; each list gets its own instance, so every one restarts at the style's
  // start (the library writes one w:num with a startOverride per instance). A list whose
  // `start` is one past the previous list's last number shares that instance, so the
  // count runs on; any other `start` gets a w:num of its own over the style's abstract.
  refForStyle(style: ListStyleDef, start: number | null, items: number): { reference: string; instance: number } {
    let entry = this.styleRefs.get(style.name);
    if (!entry) {
      const reference = `num-style-${this.styleRefs.size}`;
      const levels: ILevelsOptions[] = [];
      for (let l = 0; l < 9; l++) {
        const def = style.levels[l];
        const indent: IIndentAttributesProperties = {
          left: cmToTwip(listStyleMarginCm(style, l + 1)), ...listHangIndent(def?.hanging ?? null),
        };
        const suffix = def?.markerSuffix === 'space' ? LevelSuffix.SPACE : def?.markerSuffix === 'nothing' ? LevelSuffix.NOTHING : undefined;
        const alignment = def?.markerAlign === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT;
        const run = formatRunProps(def?.marker);
        this.carry(reference, l, def?.docx);
        if (def?.kind === 'bullet') {
          const label = symbolBullet(def.bulletChar ?? defaultBulletChar(l), run);
          levels.push({
            level: l, format: LevelFormat.BULLET, text: label.text,
            alignment, style: { paragraph: { indent }, ...(label.run ? { run: label.run } : {}) }, ...(suffix ? { suffix } : {}),
          });
        } else {
          const fixed = def?.numType === NO_NUMBER;
          const inChain = levelInChain(style, l + 1);
          const top = inChain && l === 0 ? def?.chainTop : undefined;
          const t = orderedTypeDef(top ?? (inChain ? 'decimal' : def?.numType ?? 'decimal'));
          const below = chainNumFormat(def?.chainFormat);
          const format = (inChain && !top) || (fixed && style.multilevel) ? below : t.numFormat;
          if (!fixed && format && format !== '1' && below === '1') this.digitLevels.set(reference, [...this.digitLevels.get(reference) ?? [], l + 1]);
          levels.push({
            level: l,
            ...(style.multilevel ? this.legalOf(reference, def?.numChain, l, inChain) : {}),
            format: ORDERED_FORMAT[format] ?? LevelFormat.DECIMAL,
            text: lvlTextOf(style.multilevel ? def : { ...def, numChain: null }, t, l, inChain),
            alignment, start: def?.startAt ?? 1,
            style: { paragraph: { indent }, ...(textMarkerRun(run) ? { run: textMarkerRun(run) } : {}) }, ...(suffix ? { suffix } : {}),
          });
        }
      }
      this.map.set(reference, levels);
      if (style.multilevel) this.mlRefs.add(reference);
      entry = { reference, configIndex: this.config.length, instances: 0, lastEnd: 0 };
      this.config.push({ reference, levels });
      this.styleRefs.set(style.name, entry);
      this.inStyle.set(reference, style.name);
    }
    // A start of its own other than the style's counts on from the list before, else
    // restarts the style's numbering there (Restart at 1 on a style starting at 3).
    const continues = start != null && start !== (style.levels[0]?.startAt ?? 1);
    if (continues && (entry.instances === 0 || start !== entry.lastEnd + 1)) return { reference: this.restartOf(entry.reference, start), instance: 0 };
    entry.lastEnd = (continues ? start : style.levels[0]?.startAt ?? 1) + items - 1;
    return { reference: entry.reference, instance: continues ? entry.instances - 1 : entry.instances++ };
  }

  // The references numbering in a named style's shared abstract, and those among them that
  // stand for a w:num starting levels of it elsewhere (w:startOverride).
  private inStyle = new Map<string, string>();
  readonly styleStarts = new Map<string, { style: string; starts: [level: number, start: number][] }>();

  // A numbering in `style` some levels of which start elsewhere.
  styleStartRef(style: ListStyleDef, starts: [level: number, start: number][]): string {
    const from = this.styleRefs.get(style.name)?.reference ?? this.refForStyle(style, null, 0).reference;
    const reference = this.newReference();
    this.map.get(reference)!.push(...this.map.get(from)!.map((l) => ({ ...l, start: starts.find(([at]) => at === l.level)?.[1] ?? l.start })));
    if (this.mlRefs.has(from)) this.mlRefs.add(reference);
    this.inStyle.set(reference, style.name);
    this.styleStarts.set(reference, { style: style.name, starts });
    return reference;
  }

  // References standing for a w:num with a start of its own over another one's abstract.
  readonly restarts = new Map<string, string>();

  private restartOf(from: string, start: number): string {
    const reference = this.newReference();
    this.map.get(reference)!.push(...this.map.get(from)!.map((l) => (l.level === 0 ? { ...l, start } : l)));
    if (this.mlRefs.has(from)) this.mlRefs.add(reference);
    this.digitLevels.set(reference, this.digitLevels.get(from) ?? []);
    for (const [l, docx] of Object.entries(this.carried.get(from) ?? {})) this.carry(reference, Number(l), docx);
    this.restarts.set(reference, from);
    this.inStyle.set(reference, this.inStyle.get(from)!);
    return reference;
  }

  // Chapter numbering: one multilevel abstract the heading styles are bound to
  // post-pack (Word's own shape — w:pStyle per level, w:numPr on the style).
  outlineRef(outline: OutlineNumbering, reference: string): number {
    const levels: ILevelsOptions[] = [];
    for (let l = 0; l < 9; l++) {
      const def = outline[l];
      if (!def || !showsLabel(def)) {
        levels.push({ level: l, format: LevelFormat.NONE, text: '', start: 1 });
        continue;
      }
      this.carry(reference, l, def.tabCm != null && def.tabCm !== (def.indentCm ?? 0) ? withLevelTab(def.docx, def.tabCm) : def.docx);
      const from = Math.max(1, l + 1 - Math.max(1, def.displayLevels) + 1);
      const own = def.displayLevels ? ownChain(def.numChain, l + 1) : null;
      const chain = [];
      if (def.displayLevels) for (let k = from; k <= l + 1; k++) if (outline[k - 1]?.format !== 'none') chain.push(`%${k}`);
      // The label's own run and the indent it hangs out of; a level with no stop to
      // run to is followed by the space its text ends in, or by nothing.
      const run = def.labelText ? runPropsOf(def.labelText) : {};
      const indent: Writable<IIndentAttributesProperties> = {};
      if (def.indentCm) indent.left = cmToTwip(def.indentCm);
      if (def.firstIndentCm) {
        if (def.firstIndentCm < 0) indent.hanging = cmToTwip(-def.firstIndentCm);
        else indent.firstLine = cmToTwip(def.firstIndentCm);
      }
      const style: { run?: IRunStylePropertiesOptions; paragraph?: { indent: IIndentAttributesProperties } } = {};
      if (Object.keys(run).length) style.run = run;
      if (Object.keys(indent).length) style.paragraph = { indent };
      // The space before the title is what follows the label (w:suff), not the label's own:
      // a reference to the heading's number would end in it.
      const label = `${def.prefix}${own ? docxChain(own) : chain.join('.')}`;
      const spaced = def.tabCm == null && def.suffix.endsWith(' ') && (label + def.suffix).trim() !== '';
      levels.push({
        level: l,
        format: isBulletLabel(def) ? LevelFormat.BULLET : def.format === 'none' ? LevelFormat.NONE : ORDERED_FORMAT[def.format] ?? LevelFormat.DECIMAL,
        text: label + (spaced ? def.suffix.slice(0, -1) : def.suffix),
        start: def.start ?? 1,
        ...(def.legal ? { isLegalNumberingStyle: true } : {}),
        alignment: def.labelAlign === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT,
        suffix: spaced ? LevelSuffix.SPACE : def.tabCm == null ? LevelSuffix.NOTHING : LevelSuffix.TAB,
        ...(Object.keys(style).length ? { style } : {}),
      });
    }
    this.map.set(reference, levels);
    const index = this.config.length;
    this.config.push({ reference, levels });
    return index;
  }

  // A level's w:numFmt: one showing no number counts on where a chain below shows its number.
  private formatOf(def: ReturnType<typeof orderedTypeDef>, reference: string, below: OrderedListType | null): (typeof LevelFormat)[keyof typeof LevelFormat] {
    return ORDERED_FORMAT[!def.numFormat && this.mlRefs.has(reference) ? chainNumFormat(below) : def.numFormat] ?? LevelFormat.DECIMAL;
  }

  // Whether a level's label (w:isLgl) shows a level in digits that counts in something else.
  private legalOf(reference: string, numChain: unknown, depth: number, chained: boolean): { isLegalNumberingStyle?: true } {
    const shown = depth ? chainLevels(ownChain(numChain, depth + 1) ?? (chained ? chainOf(1, depth + 1) : '')) : [];
    return shown.length > 1 && this.digitLevels.get(reference)?.some((l) => shown.includes(l)) ? { isLegalNumberingStyle: true } : {};
  }

  addStyle(style: ListStyleDef): void {
    if (!this.styleRefs.has(style.name)) this.refForStyle(style, null, 0);
  }

  // The document's own list styles no list uses, which a template keeps.
  addUnusedStyles(styles: Iterable<ListStyleDef>): void {
    for (const style of styles) if (!style.builtin && !this.styleRefs.has(style.name)) this.refForStyle(style, null, 0);
  }

  // The styles whose shared abstract the post-pack pass links (w:styleLink); the
  // config index locates it in numbering.xml behind the library's default abstract.
  styleLinks(): { name: string; configIndex: number }[] {
    return [...this.styleRefs.entries()].map(([name, e]) => ({ name, configIndex: e.configIndex }));
  }

  // A level keeps the first format it saw, so a sibling nested list of another kind, indent,
  // number format, bullet char or label formatting forks its own reference (the ODT side mints its own
  // list style). The fork copies the shallower levels so the importer's cycle walk
  // (listBaseCycle) still sees the ancestry.
  // `restarts`: an item's later sub-list, which counts afresh here but on in Word.
  // `countsOn`: it opens an item without a label, so its levels go on with the counts there.
  forkFor(reference: string, depth: number, node: TiptapNode, cycle: OrderedCycle, style: ListStyleDef | null = null, restarts = false, aboveCm = 0, countsOn = false): string {
    const levels = this.map.get(reference)!;
    const l = levels.find((lv) => lv.level === depth);
    if (!l) return reference;
    // The style level's kind decides what the depth renders, whatever the node species.
    const eff = effectiveListLevel(node.attrs ?? {}, node.type === 'orderedList', style, depth + 1);
    // Word restarts a sub-list at its level's start: one starting elsewhere needs its own.
    // One counting on over the level above states a start only where it is told to begin anew.
    const keeps = restartLevel(eff.docx, depth + 1) < depth, own = typeof node.attrs?.start === 'number' ? node.attrs.start : null;
    const start = own ?? (keeps ? l.start : null) ?? eff.startAt ?? 1;
    if (keeps && own != null) restarts = true;
    restarts ||= eff.kind === 'number' && start !== (l.start ?? 1);
    if (style && this.inStyle.get(reference) === style.name) return restarts && eff.kind === 'number' ? this.styleStartRef(style, [[depth, start]]) : reference;
    let format: string, text: string;
    if (eff.kind === 'number') {
      const attr = eff.listStyleType;
      const def = effectiveOrderedDefAt(eff.chainTop ?? (attr === 'multilevel' ? 'decimal' : attr), cycle);
      format = this.formatOf(def, reference, eff.chainFormat);
      text = lvlTextOf(eff, def, depth);
      if (this.mlRefs.has(reference) && (!node.attrs?.listStyleType || (depth && attr === 'multilevel'))) return this.chainMember(reference, depth, l, node, cycle, style, aboveCm + eff.indent);
    } else {
      format = LevelFormat.BULLET;
      text = bulletCharOf(node, depth, style);
    }
    const { alignment, indent, suffix } = levelGeometry(eff, depth, aboveCm + eff.indent);
    if (!restarts && l.format === format && l.text === text && l.alignment === alignment && l.suffix === suffix
      && JSON.stringify(l.style?.paragraph?.indent) === JSON.stringify(indent)
      && JSON.stringify(l.style?.run ?? null) === JSON.stringify(markerRunProps(node, style, depth) ?? null)) return reference;
    if (countsOn && !restarts) return this.chainMember(reference, depth, l, node, cycle, style, aboveCm + eff.indent);
    const fork = this.newReference();
    this.map.get(fork)!.push(...levels.filter((lv) => lv.level < depth));
    this.digitLevels.set(fork, (this.digitLevels.get(reference) ?? []).filter((l) => l <= depth));
    for (const [l, docx] of Object.entries(this.carried.get(reference) ?? {})) if (Number(l) < depth) this.carry(fork, Number(l), docx);
    return fork;
  }

  // The list just written, and the one the blocks before this one were in before a recorded
  // change: an old numbering is that one's, so rejecting in a word processor counts right.
  private live: KeyedList | null = null;
  private former: KeyedList | null = null;
  leaveLists(): void { this.live = this.former = null; }
  private static keyOf = ({ type, attrs }: { type: string; attrs?: Record<string, unknown> }) => {
    const { continueNumbering, numberingId: _id, start, ...rest } = attrs ?? {};
    return JSON.stringify([type, Object.entries({ ...rest, start: continueNumbering ? null : start }).filter(([, v]) => v != null && v !== false).sort()]);
  };
  enterList(list: TiptapNode, target: ListTarget): void { this.live = { key: Numbering.keyOf(list), ...target }; this.former = null; }
  formerOf(list: TiptapNode): ListTarget | null { return this.former?.key === Numbering.keyOf(list) ? this.former : null; }

  /** The numbering of a block that was in `was`, now in `lists`; `apart` in a list of its own beside. */
  oldItem(was: ListLevel[], lists: OpenLevel[], apart: boolean): Pick<ParaOpts, 'numbering' | 'itemIndent'> {
    const style = listStyleOf(was[0]), key = Numbering.keyOf(was[0]), top = this.live?.key === key && !apart ? this.live : this.formerOf(was[0]);
    let { reference, instance } = top ?? (style && !listStyleOverridden(was[0]) ? this.refForStyle(style, null, 0) : { reference: this.newReference(), instance: 0 });
    if (!top) this.former = { key, reference, instance };
    let cycle = ROOT_ORDERED_CYCLE, indentCm = 0, open = true, itemIndent: ParaOpts['itemIndent'];
    was.slice(0, 9).forEach((level, d) => {
      open &&= !apart && !!lists[d] && sameLevel(level, lists[d]);
      const next = open ? lists[d].reference : d ? this.forkFor(reference, d, level, cycle, style, false, indentCm) : reference;
      if (next !== reference) instance = 0;
      reference = next;
      const eff = effectiveListLevel(level.attrs, level.type === 'orderedList', style, d + 1);
      indentCm += eff.indent;
      this.ensureLevel(reference, d, level, indentCm, cycle, style);
      itemIndent = this.itemIndent(reference, d, level, indentCm, style);
      cycle = childCycle(cycle, eff.listStyleType, eff.kind === 'number');
    });
    docZoneLists?.push({ reference, instance });
    return { numbering: { reference, level: Math.min(was.length, 9) - 1, instance }, itemIndent };
  }

  // References standing for a w:num over another one's abstract, whose count it goes on
  // with, some levels replaced (w:lvlOverride).
  readonly overrides = new Map<string, string>();

  // A chain's sub-list inherits its level, or replaces it where its label looks different.
  private chainMember(reference: string, depth: number, level: ILevelsOptions, node: TiptapNode, cycle: OrderedCycle, style: ListStyleDef | null, indentCm: number): string {
    // A start of its own counts too; a list counting on states where it stands, no start.
    const starts = typeof node.attrs?.start === 'number' && !node.attrs.continueNumbering;
    const look = (l: ILevelsOptions | undefined) => JSON.stringify([l?.format, l?.text, l?.alignment, l?.suffix, l?.style?.run, starts && l?.start]);
    const own = this.levelOf(reference, depth, node, indentCm, cycle, style);
    if (look(own) === look(level)) return reference;
    const from = this.overrides.get(reference) ?? reference;
    const same = [...this.overrides].find(([ref, of]) => {
      const levels = this.map.get(ref)!;
      return of === from && look(levels.find((l) => l.level === depth)) === look(own)
        && levels.every((l) => l.level >= depth || this.map.get(reference)!.includes(l));
    });
    if (same) return same[0];
    const fork = this.newReference();
    this.map.get(fork)!.push(...this.map.get(reference)!.filter((l) => l.level < depth));
    if (this.mlRefs.has(reference)) this.mlRefs.add(fork);
    this.digitLevels.set(fork, this.digitLevels.get(reference) ?? []);
    for (const [l, docx] of Object.entries(this.carried.get(reference) ?? {})) if (Number(l) < depth) this.carry(fork, Number(l), docx);
    this.overrides.set(fork, from);
    return fork;
  }

  // Whether a list counting on in `reference` opens a sub-list of its chain that starts
  // elsewhere than the level there, which the one w:start of a level cannot say.
  startsElsewhere(reference: string, node: TiptapNode, style: ListStyleDef | null, depth = 1): boolean {
    if (!this.mlRefs.has(reference)) return false;
    const level = this.map.get(reference)!.find((l) => l.level === depth);
    return (node.content ?? []).some((item) => (item.content ?? []).some((child) => {
      if (child.type !== 'orderedList' && child.type !== 'bulletList') return false;
      const type = child.attrs?.listStyleType, eff = effectiveListLevel(child.attrs ?? {}, child.type === 'orderedList', style, depth + 1);
      const start = typeof child.attrs?.start === 'number' ? child.attrs.start : eff.startAt ?? 1;
      return (level && statesStart(node, item, child) && eff.kind === 'number' && (!type || type === 'multilevel') && start !== (level.start ?? 1))
        || this.startsElsewhere(reference, child, style, depth + 1);
    }));
  }

  // Where a chain's later sub-list or a list counting on stands other than its level says:
  // its items state the place, since a level of its own would leave the count.
  itemIndent(reference: string, depth: number, node: TiptapNode, extraIndentCm: number, style: ListStyleDef | null = null): IIndentAttributesProperties | undefined {
    const level = this.map.get(reference)!.find((l) => l.level === depth)?.style?.paragraph?.indent;
    if (!level) return undefined;
    const { indent } = levelGeometry(effectiveListLevel(node.attrs ?? {}, node.type === 'orderedList', style, depth + 1), depth, extraIndentCm);
    const hang = (i: IIndentAttributesProperties) => Number(i.hanging ?? 0) - Number(i.firstLine ?? 0);
    return Math.abs(Number(level.left) - Number(indent.left)) > 1 || Math.abs(hang(level) - hang(indent)) > 1 ? indent : undefined;
  }

  ensureLevel(reference: string, depth: number, node: TiptapNode, extraIndentCm: number, cycle: OrderedCycle, style: ListStyleDef | null = null): void {
    // A multilevel top list turns the whole reference into a "%1.%2." chain; its
    // attr-less nested lists inherit it (the top registers first — pre-order walk).
    if (depth === 0 && effOrderedKey(node, style, 0) === 'multilevel') this.mlRefs.add(reference);
    const levels = this.map.get(reference)!;
    this.carry(reference, depth, node.attrs?.docxLevel ?? style?.levels[depth]?.docx);
    if (levels.some((l) => l.level === depth)) return;
    // LibreOffice takes a replaced level only over one the shared abstract has.
    const from = this.overrides.get(reference);
    if (from) this.ensureLevel(from, depth, node, extraIndentCm, cycle, style);
    levels.push(this.levelOf(reference, depth, node, extraIndentCm, cycle, style));
  }

  private levelOf(reference: string, depth: number, node: TiptapNode, extraIndentCm: number, cycle: OrderedCycle, style: ListStyleDef | null): ILevelsOptions {
    const eff = effectiveListLevel(node.attrs ?? {}, node.type === 'orderedList', style, depth + 1);
    const { alignment, indent, suffix } = levelGeometry(eff, depth, extraIndentCm);
    if (eff.kind === 'number') {
      const attr = eff.listStyleType;
      const chained = this.mlRefs.has(reference) && (depth === 0 || !attr || attr === 'multilevel');
      const top = eff.chainTop;
      const def = effectiveOrderedDefAt(top ?? (attr === 'multilevel' ? 'decimal' : attr), cycle);
      const format = (chained && !top) || (attr === 'multilevel' && !top) ? chainNumFormat(eff.chainFormat) : def.numFormat;
      if (format && format !== '1' && !eff.chainFormat) this.digitLevels.set(reference, [...this.digitLevels.get(reference) ?? [], depth + 1]);
      return {
        level: depth,
        ...this.legalOf(reference, eff.numChain, depth, chained),
        format: format ? ORDERED_FORMAT[format] ?? LevelFormat.DECIMAL : this.formatOf(def, reference, eff.chainFormat),
        text: chained && !top ? lvlTextOf(eff, orderedTypeDef('decimal'), depth, true) : lvlTextOf(eff, def, depth),
        alignment,
        start: typeof node.attrs?.start === 'number' ? node.attrs.start : eff.startAt ?? 1,
        style: { paragraph: { indent }, run: textMarkerRun(markerRunProps(node, style, depth)) },
        ...(suffix ? { suffix } : {}),
      };
    }
    // The Unicode char goes into w:lvlText literally, or as its private-use code
    // under a symbol font the label is set in.
    const { text, run } = symbolBullet(bulletCharOf(node, depth, style), markerRunProps(node, style, depth));
    return {
      level: depth,
      format: LevelFormat.BULLET,
      text,
      alignment,
      style: { paragraph: { indent }, run },
      ...(suffix ? { suffix } : {}),
    };
  }
}

// ---- inline runs -----------------------------------------------------------
function markPresent(marks: TiptapNode['marks'], type: string): boolean {
  return !!marks?.some((m) => m.type === type);
}

// A line (a style's or a run mark's) as w:u: the shape's name, a thick shape as its heavy
// name, words only as 'words' (which has no shape), and its colour.
type WordUnderline = (typeof UnderlineType)[keyof typeof UnderlineType];
const BY_SHAPE: Record<string, WordUnderline> = {
  '': UnderlineType.SINGLE, double: UnderlineType.DOUBLE, dotted: UnderlineType.DOTTED, dashed: UnderlineType.DASH, wavy: UnderlineType.WAVE,
};
const HEAVY: Record<string, WordUnderline> = {
  '': UnderlineType.THICK, dotted: UnderlineType.DOTTEDHEAVY, dashed: UnderlineType.DASHEDHEAVY, wavy: UnderlineType.WAVYHEAVY,
};
function wordUnderline(l: StyleLine): { type: WordUnderline; color?: string } {
  const type = l.words ? UnderlineType.WORDS : (l.bold && HEAVY[l.style ?? '']) || BY_SHAPE[l.style ?? ''];
  // No colour is the text's (an unstated w:color is auto); LibreOffice reads a stated auto as white.
  const color = l.color ? hexColor(l.color) : undefined;
  return color ? { type, color } : { type };
}

// A style's lines (TextProps) as Word writes them; a double strike as w:dstrike.
function styleLinesToRun(run: Writable<IRunStylePropertiesOptions>, t: TextProps): void {
  const u = styleLine(t.underline);
  if (u) run.underline = wordUnderline(u);
  const st = styleLine(t.strike);
  if (st?.style === 'double') run.doubleStrike = true;
  else if (st) run.strike = true;
}

// What a run's character style states, over the formatting its block or cell bakes onto it.
const charStyleText = (marks: TiptapNode['marks']): TextProps =>
  resolveStyle(exportSheet, marks?.find((m) => m.type === 'charStyle')?.attrs?.name as string | undefined, 'character').text;

// TipTap marks + textStyle attrs → Word run properties. `force` bakes a cell's
// presentational formatting (header row, table-style region) onto every run,
// respecting an explicit fontWeight:normal un-bold.
function runPropsFromMarks(marks: TiptapNode['marks'] = [], baked: TextProps = {}): Writable<IRunStylePropertiesOptions> {
  const stated = charStyleText(marks);
  const force = Object.fromEntries(Object.entries(baked).filter(([k]) => stated[k as keyof TextProps] == null)) as TextProps;
  const ts = marks.find((m) => m.type === 'textStyle');
  const props: Writable<IRunStylePropertiesOptions> & { style?: string } = {};

  // A named character style (w:rStyle); the run's own marks below still win.
  const charStyle = marks.find((m) => m.type === 'charStyle')?.attrs?.name;
  if (typeof charStyle === 'string' && charStyle) props.style = docxCharStyleId(charStyle);

  let bold: boolean | undefined = markPresent(marks, 'bold') || undefined;
  const fw = ts?.attrs?.fontWeight;
  if (fw != null) {
    const s = String(fw);
    if (s === 'normal' || s === '400') bold = false;
    else if (s === 'bold' || /^[5-9]\d\d$/.test(s)) bold = true;
  }
  if (force.bold && bold !== false) bold = true;
  if (bold !== undefined) props.bold = bold;

  // An italic mark set over the un-italic channel wins, as it does on screen.
  if (markPresent(marks, 'italic')) props.italics = true;
  else if (ts?.attrs?.fontStyle === 'normal') props.italics = false;
  else if (force.italic) props.italics = true;
  const u = marks.find((m) => m.type === 'underline');
  if (u) props.underline = wordUnderline(markLine(u.attrs, 'underline'));
  const st = marks.find((m) => m.type === 'strike');
  if (st) { if (st.attrs?.lineStyle === 'double') props.doubleStrike = true; else props.strike = true; }
  if (markPresent(marks, 'superscript')) props.superScript = true;
  else if (markPresent(marks, 'subscript')) props.subScript = true;

  // Word reads a run's language from its own w:rPr only, so the paragraph's rides in
  // via `force` — ODF needs none of this, LibreOffice passes the block's on to the runs.
  const language = langProp(force.lang, force.langAsian, ts?.attrs?.lang, ts?.attrs?.langAsian);
  if (language) props.language = language;

  // A font's own small capitals (smcp) have no DOCX element: Word draws its small caps.
  const caps = ts?.attrs?.caps ?? (parseFeatures(ts?.attrs?.fontFeatures).get('smcp') ? 'smallCaps' : null);
  if (caps === 'smallCaps') props.smallCaps = true;
  else if (caps === 'uppercase') props.allCaps = true;
  const pos = ts?.attrs?.textPosition;
  // Half-points, as Word writes them: LibreOffice takes the number and ignores a unit
  // behind it. The library's type wants the unit, the file does not.
  if (typeof pos === 'number' && Number.isFinite(pos)) props.position = String(Math.round(pos * 2)) as `${number}pt`;
  const spacing = ts?.attrs?.letterSpacing;
  if (typeof spacing === 'number') props.characterSpacing = docxSpacing(spacing);
  // Off goes as '0pt' and `patchPackedXml` makes it the plain 0 ST_HpsMeasure wants, the
  // package skipping a numeric 0.
  const kern = runKernHalfPts(ts?.attrs);
  if (kern != null) props.kern = kern || '0pt';
  const scale = normalizeTextScale(ts?.attrs?.textScale);
  if (scale) props.scale = scale;
  const box = runBorderOf(ts?.attrs);
  if (box) props.border = box;
  const em = wordEmphasis(ts?.attrs?.emphasis);
  if (em) props.emphasisMark = { type: em as 'dot' };
  Object.assign(props, libEffects(ts?.attrs ?? {}));
  const extra = runFxExtras(ts?.attrs, typeof charStyle === 'string' ? charStyle : null, marks, force.lang, force.fontFamilyAsian);
  if (extra) props.effect = `${FX_MARK}${extra}${String(props.effect ?? FX_MARK).slice(FX_MARK.length)}` as IRunStylePropertiesOptions['effect'];

  const font = fontPair(ts?.attrs?.fontFamily ?? force.fontFamily, ts?.attrs?.fontFamilyAsian ?? force.fontFamilyAsian, screenToDoc);
  if (font) props.font = font;
  const fs = ts?.attrs?.fontSize ?? (force.fontSizePt != null ? `${force.fontSizePt}pt` : null);
  if (fs) {
    const hp = fontSizeToHalfPoints(String(fs));
    if (hp) props.size = hp;
  }
  const col = ts?.attrs?.color ?? force.color;
  if (col) {
    const h = hexColor(String(col));
    if (h) props.color = h;
  }
  const hl = marks.find((m) => m.type === 'highlight');
  if (hl?.attrs?.color) {
    const h = hexColor(String(hl.attrs.color));
    if (h && h !== 'transparent') props.shading = { type: ShadingType.CLEAR, fill: h };
  }
  // Visible hyperlink styling (the ExternalHyperlink wrapper carries the target), unless
  // the link came in without one — Word draws those like the text around them. The blue
  // outranks a baked region color, as the editor's a-rule beats the region CSS.
  if (marks?.some((m) => m.type === 'link' && !m.attrs?.plain)) {
    if (!ts?.attrs?.color) props.color = '0563C1';
    if (!props.underline) props.underline = { type: UnderlineType.SINGLE };
  }
  return props;
}

const halfPoints = (marks: TiptapNode['marks'], force: TextProps): number | undefined => {
  const { size } = runPropsFromMarks(marks, force);
  return typeof size === 'number' ? size : undefined;
};

// A text node → one run; tab chars become <w:tab/> via mixed children (a literal \t
// would otherwise be dropped). Returned as an array so a link wrapper can adopt it.
function textNodeToRuns(node: TiptapNode, force: TextProps, cuts?: DirectionCut[]): Inline[] {
  const props = runPropsFromMarks(node.marks, force);
  return (cuts ?? [{ text: node.text ?? '', rtl: false }]).map(({ text, rtl }) => {
    const own = rtl ? { ...props, rightToLeft: true } : props;
    const symbol = symbolOf(node.marks);
    const opts = hasTabs(text) || symbol
      ? { children: markedPieces(text, symbol).flatMap((p) => (p.symbol ? [new SymbolChar(p.symbol)] : tabbedChildren(p.text))), ...own }
      : { text, ...own };
    return revisedRun(node, opts, force);
  });
}

// Word orders a paragraph by its runs' w:rtl and resolves only inside a run by the
// characters, so a text node is cut where the direction the editor shows turns
// (`rtlRunFlags`). A paragraph without right-to-left text or direction has no cuts.
type DirectionCut = { text: string; rtl: boolean };
const SENTINEL_SPAN = /([\uE000-\uF8FF])[^\uE000-\uF8FF]*\1/g;
function directionCuts(content: TiptapNode[] = [], rtl: boolean): Map<TiptapNode, DirectionCut[]> {
  const cuts = new Map<TiptapNode, DirectionCut[]>();
  const flat = content.map((n) => (n.type === 'text' ? n.text ?? '' : n.type === 'hardBreak' ? '\n' : '\uFFFC')).join('');
  const flags = rtlRunFlags(flat, rtl);
  if (!flags) return cuts;
  let at = 0;
  for (const n of content) {
    const text = n.type === 'text' ? n.text ?? '' : '';
    // A post-pass sentinel (a private-use mark, its tag, the mark again) stays one run.
    for (const m of text.matchAll(SENTINEL_SPAN)) flags.fill(flags[at + m.index], at + m.index, at + m.index + m[0].length);
    const parts: DirectionCut[] = [];
    for (let i = 0; i < text.length; i++) {
      const last = parts[parts.length - 1];
      if (last && last.rtl === flags[at + i]) last.text += text[i];
      else parts.push({ text: text[i], rtl: flags[at + i] });
    }
    if (parts.some((c) => c.rtl)) cuts.set(n, parts);
    at += n.type === 'text' ? text.length : 1;
  }
  return cuts;
}

// A format change is the run's w:rPrChange, the earlier properties from the same builder.
function formatRevision(node: TiptapNode, force: TextProps): Pick<IRunOptions, 'revision'> {
  const m = node.marks?.find((x) => x.type === 'formatChange');
  if (!m) return {};
  const a = m.attrs as { id: string; author: string; date: string; old: TiptapNode['marks'] | null };
  return { revision: { ...runPropsFromMarks(a.old ?? [], force), id: docRevisionId(a.id), author: a.author, date: a.date } };
}

// What the run of a field or another atom says of its look, a recorded change of it included.
const atomRunProps = (marks: TiptapNode['marks'], force: TextProps) => ({ ...runPropsFromMarks(marks, force), ...formatRevision({ type: 'text', marks }, force) });

// A recorded revision wraps the run: w:ins keeps its text, w:del turns it into
// w:delText — the package's own two run kinds. A line break takes its mark the same way.
function revisedRun(node: TiptapNode, plain: IRunOptions, force: TextProps = {}): TextRun | InsertedTextRun | DeletedTextRun {
  const rev = revisionOf(node), under = stackedOf(node), opts = { ...plain, ...formatRevision(node, force) };
  if (!rev) return new TextRun(opts);
  const attrs = { id: under ? stackedDelId(rev, under) : docRevisionId(rev.attrs.id), author: rev.attrs.author, date: rev.attrs.date };
  return rev.kind === 'insertion'
    ? new InsertedTextRun({ ...opts, ...attrs })
    : new DeletedTextRun({ ...opts, ...attrs });
}

// A break that goes on below what stands beside the line.
const clearOf = (node: TiptapNode): string | null => (BREAK_CLEAR.test(String(node.attrs?.clear ?? '')) ? String(node.attrs!.clear) : null);
class ClearBreak extends XmlComponent {
  constructor(clear: string) {
    super('w:br');
    this.root.push(new ClearAttributes({ type: 'textWrapping', clear }));
  }
}
class ClearAttributes extends XmlAttributeComponent<{ type: string; clear: string }> {
  protected readonly xmlKeys = { type: 'w:type', clear: 'w:clear' };
}

// `<w:sym>`: a character by its font and code, the same element in a deleted run.
class SymbolChar extends XmlComponent {
  constructor({ font, char }: SymbolRef) {
    super('w:sym');
    this.root.push(new SymbolAttributes({ font, char }));
  }
}
class SymbolAttributes extends XmlAttributeComponent<SymbolRef> {
  protected readonly xmlKeys = { font: 'w:font', char: 'w:char' };
}

const tabbedChildren = (text: string): (string | Tab | PositionalTab)[] =>
  tabPieces(text).map((p) => (p === '\t' ? new Tab() : typeof p === 'string' ? p : new PositionalTab(p as ConstructorParameters<typeof PositionalTab>[0])));

// The insertion/deletion mark on a run, if any (trackChanges.ts); the deletion where one
// author struck what another inserted, the insertion then lying under it (`stackedOf`).
function revisionOf(node: TiptapNode): { kind: 'insertion' | 'deletion'; attrs: { id: string; author: string; date: string } } | null {
  const m = node.marks?.find((x) => x.type === 'deletion') ?? node.marks?.find((x) => x.type === 'insertion');
  if (!m) return null;
  return revisionAttrsOf(m);
}

function stackedOf(node: TiptapNode): ReturnType<typeof revisionOf> {
  const m = node.marks?.some((x) => x.type === 'deletion') ? node.marks.find((x) => x.type === 'insertion') : undefined;
  return m ? revisionAttrsOf(m) : null;
}

function revisionAttrsOf(m: NonNullable<TiptapNode['marks']>[number]): NonNullable<ReturnType<typeof revisionOf>> {
  const a = m.attrs ?? {};
  return {
    kind: m.type as 'insertion' | 'deletion',
    attrs: {
      id: String(a.id ?? ''),
      author: String(a.author ?? '') || GENERATOR,
      // Word wants a UTC stamp; a file's own is kept when it parses.
      date: typeof a.date === 'string' && a.date ? a.date : new Date().toISOString(),
    },
  };
}

// Word numbers its revisions; the editor's ids are strings, so they are handed out in
// first-seen order and every run of one change keeps the same number.
let docRevisionIds = new Map<string, number>();
// Word nests the deletion of another's insertion in that w:ins; the package cannot, so each
// such w:del gets an id of its own and `applyStackedRevisionsDocx` wraps it.
let docStacked = new Map<number, { id: number; author: string; date: string }>();

function stackedDelId(rev: NonNullable<ReturnType<typeof revisionOf>>, under: NonNullable<ReturnType<typeof revisionOf>>): number {
  const id = docRevisionId(`${rev.attrs.id} ${under.attrs.id}`);
  docStacked.set(id, { id: docRevisionId(under.attrs.id), author: under.attrs.author, date: under.attrs.date });
  return id;
}

// A run as raw XML in its w:ins or w:del — the w:del inside the w:ins it struck through.
function wrapRevisionXml(run: string, rev: NonNullable<ReturnType<typeof revisionOf>>, under: ReturnType<typeof revisionOf>): string {
  const el = rev.kind === 'insertion' ? 'w:ins' : 'w:del';
  const open = (tag: string, r: NonNullable<ReturnType<typeof revisionOf>>, id: number) =>
    `<${tag} w:id="${id}" w:author="${escapeXml(r.attrs.author)}" w:date="${escapeXml(r.attrs.date)}">`;
  const wrapped = `${open(el, rev, docRevisionId(rev.attrs.id))}${run}</${el}>`;
  return under ? `${open('w:ins', under, docRevisionId(under.attrs.id))}${wrapped}</w:ins>` : wrapped;
}

// A recorded paragraph mark: <w:ins> and <w:del> in the mark's own run properties.
function revMarkRevisions(revMark: unknown) {
  const out: { insertion?: { id: number; author: string; date: string }; deletion?: { id: number; author: string; date: string } } = {};
  for (const kind of ['insertion', 'deletion'] as const) {
    const attrs = (revMark as Record<string, Record<string, unknown>> | null | undefined)?.[kind];
    if (attrs) out[kind] = { ...revisionAttrsOf({ type: kind, attrs }).attrs, id: docRevisionId(String(attrs.id ?? '')) };
  }
  return out;
}

function docRevisionId(id: string): number {
  const seen = docRevisionIds.get(id);
  if (seen != null) return seen;
  const next = docRevisionIds.size;
  docRevisionIds.set(id, next);
  return next;
}

type Inline = TextRun | ImageRun | ExternalHyperlink | InternalHyperlink | SimpleField
  | CommentRangeStart | CommentRangeEnd | InsertedTextRun | DeletedTextRun;
// docx types a paragraph's children without the split bookmark ends its own examples put there.
const bookmarkEdge = (edge: BookmarkStart | BookmarkEnd) => edge as unknown as Inline;

// A date/time field. A fixed field is plain text (Word has no fixed-date field); an
// auto field is a DATE/TIME field with the picture switch and a cached value.
function dateTimeFieldParts(node: TiptapNode): { fixed: boolean; instr: string; text: string } {
  const a = node.attrs ?? {};
  const kind = a.kind === 'time' ? 'time' : 'date';
  const fmt = findFormat(String(a.format ?? ''))
    ?? findFormat(kind === 'time' ? DEFAULT_TIME_FORMAT : DEFAULT_DATE_FORMAT)!;
  const parsed = a.fixed && typeof a.value === 'string' && a.value ? new Date(a.value) : new Date();
  const when = isNaN(parsed.getTime()) ? new Date() : parsed;
  return {
    fixed: a.fixed === true,
    instr: `${kind === 'time' ? 'TIME' : 'DATE'} \\@ "${docxPicture(fmt)}"`,
    text: renderFormat(fmt, when, docLangTag),
  };
}

// A field with formatting is a complex one with it on every run: LibreOffice reads
// no formatting inside w:fldSimple (probed). An instruction with nested fields stays
// w:fldSimple for applyNestedFieldsDocx.
const fieldChar = (type: string) => (ImportedXmlComponent.fromXmlString(`<w:fldChar w:fldCharType="${type}"/>`) as any).root[0];
function styledField(instruction: string, cachedValue: string, marks: TiptapNode['marks'], force: TextProps): Inline[] {
  const props = atomRunProps(marks, force);
  if ((!marks?.length && !Object.keys(props).length) || instruction.includes(NEST_OPEN)) {
    const field = new SimpleField(instruction);
    (field as any).addChildElement(new TextRun({ text: cachedValue, ...props }));
    return [field];
  }
  return complexField(instruction, cachedValue, props);
}

function complexField(instruction: string, cachedValue: string, props: IRunOptions, marker = false): TextRun[] {
  const instr = (ImportedXmlComponent.fromXmlString(`<w:instrText xml:space="preserve"> ${escapeXml(instruction)} </w:instrText>`) as any).root[0];
  return [
    new TextRun({ ...props, children: [fieldChar('begin')] }),
    new TextRun({ ...props, children: [instr] }),
    ...(marker ? [] : [new TextRun({ ...props, children: [fieldChar('separate')] })]),
    ...(cachedValue ? [new TextRun({ text: cachedValue, ...props })] : []),
    new TextRun({ ...props, children: [fieldChar('end')] }),
  ];
}

// The same field as XML, for a text box's runs; `rPr` the marks' run properties.
function styledFieldXml(instr: string, text: string, rPr: string): string {
  const t = `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
  if (!rPr || instr.includes(NEST_OPEN)) return `<w:fldSimple w:instr="${escapeXml(instr)}">${t}</w:fldSimple>`;
  const fld = (type: string) => `<w:r>${rPr}<w:fldChar w:fldCharType="${type}"/></w:r>`;
  return fld('begin') + `<w:r>${rPr}<w:instrText xml:space="preserve"> ${escapeXml(instr)} </w:instrText></w:r>`
    + fld('separate') + (text ? t : '') + fld('end');
}

// A running head's fields: STYLEREF's `\n` is the heading's number as it shows, `\t`
// strips its text around the digits. Number and name together are two fields, which
// the import folds back into one.
function chapterFieldParts(node: TiptapNode): { instr: string; text: string }[] {
  const level = Number(node.attrs?.level) || 1, text = String(node.attrs?.text ?? '');
  const ref = styleRefTarget(level);
  const name = { instr: `STYLEREF ${ref} \\* MERGEFORMAT`, text };
  const display = node.attrs?.display;
  if (display === 'number') return [{ instr: `STYLEREF ${ref} \\n`, text }];
  if (display === 'plain-number') return [{ instr: `STYLEREF ${ref} \\n \\t`, text }];
  if (display === 'number-and-name') return [{ instr: `STYLEREF ${ref} \\n`, text: '' }, { instr: ' ', text: ' ' }, name];
  return [name];
}

// STYLEREF finds a style, not an outline level: the level's number means its Heading style,
// so headings in a style of their own are named by it (else "Reference source not found").
function styleRefTarget(level: number): string {
  const own = exportChapterStyles.get(level);
  return own ? `"${own}"` : String(level);
}

// Per heading level, the style most of its headings wear, where that is a style of the
// file's own rather than the level's Heading style, and one no other paragraph wears:
// STYLEREF "Normal" shows the nearest body paragraph, so the level's number stays.
function chapterStyles(doc: TiptapNode): Map<number, string> {
  const counts = new Map<number, Map<string, number>>();
  // Per style, the levels of the paragraphs wearing it (0 for a body paragraph).
  const wornAt = new Map<string, Set<number>>();
  const walk = (n: TiptapNode) => {
    if (n.type === 'heading' || n.type === 'paragraph') {
      const level = n.type === 'heading' ? Number(n.attrs?.level) || 1 : 0, style = styleOf(n);
      wornAt.set(style, (wornAt.get(style) ?? new Set<number>()).add(level));
      if (level) {
        const byStyle = counts.get(level) ?? new Map<string, number>();
        counts.set(level, byStyle.set(style, (byStyle.get(style) ?? 0) + 1));
      }
    }
    n.content?.forEach(walk);
  };
  walk(doc);
  const out = new Map<number, string>();
  for (const [level, byStyle] of counts) {
    const [style] = [...byStyle].sort((a, b) => b[1] - a[1])[0];
    const own = style !== `Heading ${level}` && style !== DEFAULT_STYLE && wornAt.get(style)!.size === 1;
    if (own && exportSheet.paragraph[style] && !style.includes('"')) out.set(level, style);
  }
  return out;
}

function dateTimeRun(node: TiptapNode, force: TextProps): Inline[] {
  const { fixed, instr, text } = dateTimeFieldParts(node);
  // A fixed field is a locked one: Word keeps its result through every update.
  return styledField(lockInstr(instr, fixed), text, node.marks, force);
}

// The XE field instruction; a literal quote is backslash-escaped, as Word writes it,
// and indexEntryFromInstr (import) unescapes the same way.
function xeInstr(attrs: Record<string, unknown> | undefined): string | null {
  const a = cleanIndexEntry(attrs ?? {});
  if (!a.term) return null;
  const esc = (v: string) => v.replace(/([\\"])/g, '\\$1');
  // Word nests by colons ("key1:key2:term"), a literal one escaped, and prints `\t`'s
  // text in place of the page number.
  const path = [a.key1, a.key2, a.term].filter(Boolean).map((v) => esc(v).replace(/:/g, '\\:')).join(':');
  return `XE "${path}"${a.seeAlso ? ` \\t "${esc(a.seeAlso)}"` : ''}${a.switches ? ` ${a.switches}` : ''}`;
}

// A marker field must be a complex field, as Word writes it: updating an INDEX over
// a result-less fldSimple XE makes Word splice the document apart at the field.
function markerFieldXml(instr: string, rPr = ''): string {
  return `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r>`
    + `<w:r>${rPr}<w:instrText xml:space="preserve"> ${escapeXml(instr)} </w:instrText></w:r>`
    + `<w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`;
}

function runsFromXml(xml: string): Inline[] {
  // `root` is typed protected; the run components sit under the parsed wrapper element.
  return (ImportedXmlComponent.fromXmlString(`<w:root>${xml}</w:root>`) as any).root[0].root as Inline[];
}

const markerFieldRuns = (instr: string): Inline[] => runsFromXml(markerFieldXml(instr));

// Word's numeric-picture switch per ODF num-format — the SEQ field's own formatting.
const DOCX_SEQ_SWITCH: Record<NoteNumFormat, string> = {
  '1': 'ARABIC', a: 'alphabetic', A: 'ALPHABETIC', i: 'roman', I: 'ROMAN',
};

// A caption's running number: a SEQ field whose cached result is the rank the editor
// resolved, so Word and LibreOffice show it before anyone updates fields.
// With a chapter number Word's own caption is `STYLEREF 1 \s`, the separator as text and
// the SEQ restarting at that heading level (`\s 1`): `chapter` holds those two parts.
function sequenceFieldParts(node: TiptapNode): { instr: string; text: string; chapter: { instr: string; text: string; sep: string } | null } {
  const a = node.attrs ?? {};
  const format = (typeof a.format === 'string' && a.format ? a.format : '1') as NoteNumFormat;
  const number = typeof a.number === 'number' && a.number > 0 ? a.number : 1;
  const name = docxSeqName(seqCategoryOf(a.category as string), a.seqName);
  const level = Number(a.chapterLevel) > 0 ? Math.min(9, Math.round(Number(a.chapterLevel))) : 0;
  return {
    instr: `SEQ ${name} \\* ${DOCX_SEQ_SWITCH[format] ?? 'ARABIC'}${level ? ` \\s ${level}` : ''}`,
    text: formatOrdinal(number, format),
    chapter: level ? { instr: `STYLEREF ${styleRefTarget(level)} \\s`, text: String(a.chapter ?? ''), sep: typeof a.chapterSep === 'string' ? a.chapterSep : '.' } : null,
  };
}

function sequenceField(node: TiptapNode, force: TextProps): Inline[] {
  const { instr, text, chapter } = sequenceFieldParts(node);
  if (!chapter) return styledField(instr, text, node.marks, force);
  const out: Inline[] = styledField(chapter.instr, chapter.text, node.marks, force);
  if (chapter.sep) out.push(new TextRun({ text: chapter.sep, ...atomRunProps(node.marks, force) }));
  out.push(...styledField(instr, text, node.marks, force));
  return out;
}

// A cross-reference: a REF/PAGEREF/NOTEREF field with the resolved text as its cached
// result, so Word and LibreOffice show it before anyone updates fields. Word carries the
// format in the field's switches where ODF has an attribute for it.
const REF_SWITCH: Partial<Record<CrossRefFormat, string>> = {
  number: '\\r',
  'number-no-superior': '\\n',
  'number-all-superior': '\\w',
  direction: '\\p',
};

// A note reference names a bookmark Word expects *inside* the note; the editor addresses
// the note itself, so the name is derived here and planted by applyNoteBookmarksDocx.
let docNoteBookmarks = new Map<string, string>();
const noteRefBookmark = (noteId: string) => docxBookmarkName(`_Ref${noteId}`);

function crossRefInstr(attrs: Record<string, unknown> | undefined): string {
  const a = attrs ?? {};
  const format: CrossRefFormat = isCrossRefFormat(a.format) ? a.format : 'text';
  const kind: CrossRefKind = isCrossRefKind(a.kind) ? a.kind : 'bookmark';
  const raw = String(a.name ?? '');
  const name = kind === 'note' ? noteRefBookmark(raw) : docxBookmarkName(raw);
  if (kind === 'note') docNoteBookmarks.set(raw, name);
  const verb = format === 'page' ? 'PAGEREF' : kind === 'note' ? 'NOTEREF' : 'REF';
  const parts = [verb, name];
  if (kind === 'note' && verb === 'NOTEREF') parts.push('\\f');
  const sw = REF_SWITCH[format];
  if (sw) parts.push(sw);
  const sep = typeof a.sep === 'string' ? a.sep.replace(/["\\]/g, '') : '';
  if (sep && format === 'number-all-superior') parts.push(`\\d "${sep}"`);
  if (a.link !== false) parts.push('\\h');
  return parts.join(' ');
}

function crossRefField(node: TiptapNode, force: TextProps): Inline[] {
  return styledField(lockInstr(crossRefInstr(node.attrs), node.attrs?.locked), String(node.attrs?.text ?? ''), node.marks, force);
}

// The Word ids of every comment on a run: ranges overlap, as bookmarks' do.
const commentIdsOf = (node: TiptapNode): number[] =>
  (node.marks ?? []).filter((m) => m.type === 'comment')
    .map((m) => docCommentIds.get(String(m.attrs?.id ?? ''))).filter((n) => n !== undefined);

// w:bookmarkStart ids for the body; the box path mints its own, clear of these.
let nextBookmarkId = 0;
// The id each range opened with, by `stampBookmarkEdges`'s span, for the paragraph that ends it.
let docBookmarkIds = new Map<number, number>();

// A name an ODF reference mark brought ("Moving toolbars") is none Word accepts, so it is
// mapped once per export — target and reference have to come out with the same one.
let docxBookmarkNames = new Map<string, string>();
function docxBookmarkName(raw: string): string {
  const seen = docxBookmarkNames.get(raw);
  if (seen) return seen;
  const taken = new Set(docxBookmarkNames.values());
  const base = sanitizeBookmarkName(raw) || 'Bookmark';
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base.slice(0, 36)}_${i}`;
  docxBookmarkNames.set(raw, name);
  return name;
}

// The link a node of a paragraph lies in, '' for none. A picture or a box names its own
// (a:hlinkClick), and a note's anchor takes none.
function linkOf(node: TiptapNode): string {
  const href = /^(image|textBox|nestedBox|frameGroup|noteRef)$/.test(node.type) ? null : node.marks?.find((m) => m.type === 'link')?.attrs?.href;
  return href ? String(href) : '';
}
// What neighbours share to go out as one link; a content control around runs holds whole links.
const linkKeyOf = (node: TiptapNode): string =>
  (linkOf(node) ? JSON.stringify([linkOf(node), docxLinkAttrs(node.marks), controlMark(node)]) : '');

function inlineToRuns(content: TiptapNode[] = [], force: TextProps = {}, rtl = exportPageRtl): Inline[] {
  const out: Inline[] = [];
  const cuts = directionCuts(content, rtl);
  // A bookmark brackets its runs as two points, not as a wrapper: ranges overlap — a
  // heading's own name inside the contents' one — and no nesting holds them all. Its
  // edges come from `stampBookmarkEdges`, so a range across paragraphs is written once.
  const ends: number[] = [];
  const edgesAt = (node: TiptapNode) => {
    flush();
    for (const e of bookmarkEdgesOf(node)) {
      if (e.first) {
        const id = ++nextBookmarkId;
        docBookmarkIds.set(e.span, id);
        out.push(bookmarkEdge(new BookmarkStart(docxBookmarkName(e.name), id)));
      }
      const id = docBookmarkIds.get(e.span);
      if (e.last && id != null) ends.push(id);
    }
  };
  function flush() { for (const id of ends.splice(0)) out.push(bookmarkEdge(new BookmarkEnd(id))); }

  // A comment's range brackets its runs; the reference run at the end is what Word
  // draws the bubble from.
  const openComments = new Set<number>();
  const commentsAt = (ids: number[]) => {
    for (const id of openComments) {
      if (ids.includes(id)) continue;
      out.push(new CommentRangeEnd(id), new TextRun({ children: [new CommentReference(id)] }));
      // An answer needs no range of its own: its reference at the same anchor is what
      // carries it, and commentsExtended.xml names the comment it belongs to.
      for (const r of docCommentReplies.get(id) ?? []) out.push(new TextRun({ children: [new CommentReference(r)] }));
      openComments.delete(id);
    }
    for (const id of ids) {
      if (openComments.has(id)) continue;
      out.push(new CommentRangeStart(id));
      openComments.add(id);
    }
  };

  // Neighbours in one link, line breaks and fields among them, are one w:hyperlink.
  let linked: { key: string; link: string; from: number } | null = null;
  const closeLink = () => {
    const { link, from } = linked ?? { link: '', from: 0 };
    linked = null;
    if (!link || from === out.length) return;
    const children = out.splice(from) as TextRun[];
    // An internal href targets a bookmark in this document, not a URL.
    out.push(link.startsWith('#') ? new InternalHyperlink({ anchor: docxBookmarkName(link.slice(1)), children }) : new ExternalHyperlink({ link, children }));
  };

  let closeAtom: string | null = null, control = '';
  for (const raw of content) {
    const node = raw.type === 'docInfoField' ? docInfoAsForeign(raw, 'docx') as typeof raw
      : raw.type === 'mergeField' ? mergeFieldAsForeign(raw, 'docx') as typeof raw
      : isUserField(raw.type) ? userFieldAsForeign(raw, 'docx', exportVariables) as typeof raw | null : raw;
    if (!node) continue;
    if (closeAtom) out.push(new TextRun({ text: closeAtom }));
    const link = linkOf(node), key = linkKeyOf(node);
    if (linked && linked.key !== key) closeLink();
    commentsAt(commentIdsOf(node));
    edgesAt(node);
    if (controlMark(node) !== control) out.push(...runsFromXml(fromMarker(control = controlMark(node))));
    if (link && !linked) {
      linked = { key, link, from: out.length };
      const details = docxLinkAttrs(node.marks);
      if (details) { docLinkDetails.push(details); out.push(new TextRun(`${LNKD}${docLinkDetails.length - 1}${LNKD}`)); }
    }
    const atom = atomRevisionMarks(node);
    if (atom) out.push(new TextRun({ text: atom[0] }));
    closeAtom = atom?.[1] ?? null;
    if (node.type === 'text' && node.text) {
      out.push(...textNodeToRuns(node, force, cuts.get(node)));
      continue;
    }
    if (node.type === 'crossRef') { out.push(...crossRefField(node, force)); continue; }
    if (node.type === 'noteRef') {
      const note = docNoteIds.get(String(node.attrs?.id ?? ''));
      if (note) {
        // The anchor takes no marks of its own (notes.ts): the block's font over its style's.
        const end = note.kind === 'endnote';
        out.push(new TextRun({ ...runPropsFromMarks([], force), style: end ? 'EndnoteReference' : 'FootnoteReference',
          children: [end ? new EndnoteIdReference(note.id) : new FootnoteReference(note.id)] }));
      }
      continue;
    }
    if (node.type === 'hardBreak') {
      // Carry the run's props so an empty line between two breaks keeps its font size;
      // beside text the line is the text's, and the break states only its own.
      const before = content[content.indexOf(raw) - 1];
      const lone = !before || before.type === 'hardBreak' ? force : {};
      out.push(revisedRun(node, { ...(clearOf(node) ? { children: [new ClearBreak(clearOf(node)!)] } : { break: 1 }), ...runPropsFromMarks(node.marks, lone) }, lone));
    } else if (node.type === 'image') {
      const img = imageRun(node, lineSize(node, force));
      if (img) out.push(img);
    } else if (node.type === 'textBox') {
      // A marker run; applyTextBoxesDocx swaps it for the DrawingML shape, which the
      // `docx` package has no API for.
      docTextBoxes.push(textBoxDocxDescriptor(node));
      out.push(new TextRun({ size: lineSize(node, force), text: `${TBX}${docTextBoxes.length - 1}${TBX}` }));
    } else if (node.type === 'frameGroup') {
      // A group goes out as a box marker too, placed as one, its members in a wpg:wgp.
      docTextBoxes.push(groupDocxDescriptor(node));
      out.push(new TextRun({ size: lineSize(node, force), text: `${TBX}${docTextBoxes.length - 1}${TBX}` }));
    } else if ((node.type === 'pageNumber' || node.type === 'pageCount') && asPageFieldFormat(node.attrs?.format)) {
      out.push(...styledField(pageFieldInstr(node.type, node.attrs!.format), pageFieldNumber(1, String(node.attrs!.format)), node.marks, force));
    } else if (node.type === 'pageNumber') {
      out.push(new TextRun({ children: [PageNumber.CURRENT], ...atomRunProps(node.marks, force) }));
    } else if (node.type === 'pageCount') {
      out.push(new TextRun({ children: [PageNumber.TOTAL_PAGES], ...atomRunProps(node.marks, force) }));
    } else if (node.type === 'chapterField') {
      // Word's running head: STYLEREF picks the heading of that level in force on the
      // page. The numeric form names the level's Heading style in any UI language, where
      // a quoted "Heading 1" is looked up localized; a style of the file's own is named.
      for (const f of chapterFieldParts(node)) {
        out.push(...(f.instr === ' ' ? [new TextRun({ text: ' ', ...atomRunProps(node.marks, force) })] : styledField(f.instr, f.text, node.marks, force)));
      }
    } else if (node.type === 'dateTimeField') {
      out.push(...dateTimeRun(node, force));
    } else if (node.type === 'sequenceField') {
      out.push(...sequenceField(node, force));
    } else if (node.type === 'foreignField') {
      // A field this format brought goes back with its own instruction and cached result;
      // an ODF one is its result's text. One without a result is a marker, as it came.
      const text = String(node.attrs?.text ?? '');
      const code = node.attrs?.format === 'docx' ? String(node.attrs?.code ?? '') : '';
      if (code && !text && !code.includes(NEST_OPEN)) out.push(...complexField(code, '', atomRunProps(node.marks, force), true));
      else if (code) out.push(...styledField(lockInstr(code, node.attrs?.locked), text, node.marks, force));
      else if (text || controlMark(node)) out.push(new TextRun({ text, ...atomRunProps(node.marks, force) }));
    } else if (node.type === 'ruby') {
      // The reading over its base text; applyRubyDocx swaps this run for <w:ruby>.
      docRubies.push({ base: String(node.attrs?.base ?? ''), text: String(node.attrs?.text ?? '') });
      out.push(new TextRun({ text: `${RBY}${docRubies.length - 1}${RBY}`, ...atomRunProps(node.marks, force) }));
    } else if (node.type === 'placeholderField') {
      // applyPlaceholdersDocx swaps this run for a tagged <w:sdt> content control.
      docPlaceholders.push(String(node.attrs?.text ?? ''));
      out.push(new TextRun({ text: `${PLH}${docPlaceholders.length - 1}${PLH}`, ...atomRunProps(node.marks, force) }));
    } else if (node.type === 'contentControl') {
      docControls.push(node.attrs as unknown as ContentControlAttrs);
      out.push(new TextRun({ text: `${CCT}${docControls.length - 1}${CCT}`, ...atomRunProps(node.marks, force) }));
    } else if (node.type === 'indexEntry') {
      // Word's index entry: a hidden XE field, its term in the instruction. A key files
      // the term under it, "key:term", exactly as LibreOffice's text:key1 does.
      const instr = xeInstr(node.attrs);
      if (instr) out.push(...markerFieldRuns(instr));
    } else if (node.type === 'bibliographyEntry') {
      // Word's citation: a CITATION field naming the source's tag, its cached result the
      // text the reader sees. applyBibliographyDocx writes the source itself.
      const identifier = String(node.attrs?.identifier ?? '').trim();
      if (identifier) {
        addDocSource({ identifier, type: String(node.attrs?.type ?? 'misc'), fields: (node.attrs?.fields ?? {}) as Record<string, string> });
        const shown = String(node.attrs?.text || citationText(identifier));
        out.push(...styledField(`CITATION "${docxTag(identifier)}"`, shown, node.marks, force));
      }
    } else if (node.type === FORMULA_CELL) {
      // Word keeps a table formula in a field inside the cell, where ODF puts it on
      // the cell; `formulaCellContent` mints this node for a cell that carries one.
      // Word's number format is the field's own `\#` switch, its picture the same one
      // its dialog shows.
      const format = isCellFormat(node.attrs?.format) ? node.attrs.format : null;
      const picture = format ? cellFormatCode(format, exportFormulaTag, exportFormulaSigns) : '';
      // A date is the field's date-time picture; Word's own formula dialog offers none,
      // so that switch is ours to write and read back.
      const switches = picture ? ` \\${format === 'date' ? '@' : '#'} "${picture}"` : '';
      out.push(...styledField(`=${toWordFormula(String(node.attrs?.formula ?? ''), exportFormulaSigns)}${switches}`, String(node.attrs?.text ?? ''), node.marks, force));
    } else if (node.type === 'formula') {
      const latex = typeof node.attrs?.latex === 'string' ? node.attrs.latex : '';
      if (latex) {
        docFormulas.push({ latex, display: node.attrs?.display === true, align: node.attrs?.align, size: halfPoints(node.marks, force) });
        out.push(new TextRun({ text: `${MTH}${docFormulas.length - 1}${MTH}` }));
      }
    }
  }
  if (closeAtom) out.push(new TextRun({ text: closeAtom }));
  closeLink();
  commentsAt([]);
  flush(); // the ends owed after the paragraph's last run
  return out;
}

// ---- images ----------------------------------------------------------------
const DOCX_IMG_TYPE: Record<string, 'png' | 'jpg' | 'gif' | 'bmp'> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp',
};

function decodeDataUri(src: string): { bytes: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'bmp' } | null {
  const m = /^data:([^;,]+)(;[^,]*)?,([\s\S]*)$/.exec(src);
  if (!m) return null;
  const type = DOCX_IMG_TYPE[m[1] || 'image/png'];
  if (!type) return null; // svg / unsupported → skip (Word needs a raster fallback)
  const isB64 = (m[2] ?? '').includes('base64');
  try {
    if (isB64) {
      const bin = atob(m[3]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes.length ? { bytes, type } : null;
    }
    const bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
    return bytes.length ? { bytes, type } : null;
  } catch {
    return null;
  }
}

// A picture that goes out as a part of its own: its kept one, else a shown one of a type the
// packing library has not, which no canvas could draw to PNG (`rasterizeSvgImages`).
function ownPicture(attrs: Record<string, unknown> | undefined): OwnPicture | null {
  const kept = keptPictureFor(attrs, 'docx');
  return kept ?? (needsPng(attrs?.src) && !isPlaceholderImage(attrs.src) ? pictureBulletBytes(attrs.src) : null);
}
const needsPng = (src: unknown): src is string =>
  typeof src === 'string' && !DOCX_IMG_TYPE[/^data:(image\/[^;,]+)/.exec(src)?.[1] ?? 'image/png'];

// The address a picture links to. `alone`: nothing but the placeholder stands for it here, so
// the blip names the address and no embedded picture.
function linkedBlip(attrs: Record<string, unknown> | undefined): { link: string; alone: boolean } | null {
  const link = linkedPicture(attrs?.linked);
  return link ? { link, alone: isPlaceholderImage(attrs!.src) && !keptPictureFor(attrs, 'docx') } : null;
}

// A picture's bytes as a box or group writes them: its own part's, else what it shows.
function docxPictureBytes(attrs: Record<string, unknown> | undefined, src: string): { bytes: Uint8Array; type: string } | null {
  const kept = ownPicture(attrs);
  return kept ? { bytes: kept.bytes, type: kept.ext } : decodeDataUri(src);
}

// A package's content type for a picture extension it does not list yet.
function ensureImageType(files: Record<string, Uint8Array>, ext: string, mime: string): void {
  const types = files['[Content_Types].xml'] ? strFromU8(files['[Content_Types].xml']) : '';
  if (!types || new RegExp(`Extension="${ext}"`, 'i').test(types)) return;
  files['[Content_Types].xml'] = strToU8(types.replace(/(<Types\b[^>]*>)/, `$1<Default Extension="${ext}" ContentType="${mime}"/>`));
}

// A frame sitting exactly on its paragraph's top edge derails LibreOffice's wrap
// layout around a neighbouring inline box (text paints outside the box, probed);
// LO itself never writes a paragraph offset below one twip.
function paraOffsetEmu(cm: number): number {
  const emu = Math.round(cm * 360000);
  return emu >= 0 && emu < 635 ? 635 : emu;
}

// offsetCm places the frame in the text column (Word's posOffset); without one it is
// flush to its side. offsetYCm is how far below the anchor paragraph it sits.
// relativeHeight counts up from where Word numbers a new drawing, by rank and then in
// document order: readers break a tie differently, so every frame gets its own height.
const RELATIVE_HEIGHT_BASE = 251658240;
let frameSeq = 0;
const relativeHeight = (rank: number) => RELATIVE_HEIGHT_BASE + rank * 65536 + frameSeq++;

const emuOf = (cm: number) => Math.round(cm * 360000);

// A run-through frame with no x or alignment stands at its paragraph's text edge, which
// DOCX can only name as an x from the column: the paragraph's own left indent (cm).
// Direct cm indent only; list levels and style indents stay at the column edge.
const isThroughDefault = (n: TiptapNode) => (n.type === 'image' || n.type === 'textBox') && n.attrs?.wrap === 'through'
  && typeof n.attrs.wrapOffset !== 'number' && !n.attrs.wrapAlign && !n.attrs.wrapFromPage && !n.attrs.wrapFromBody && typeof n.attrs.anchorPage !== 'number';
function throughAtIndent(node: TiptapNode): TiptapNode {
  if (!node.content || node.type === 'listItem' || node.type === 'taskItem') return node;
  const indent = (node.type === 'paragraph' || node.type === 'heading') && typeof node.attrs?.indent === 'number' ? node.attrs.indent : 0;
  return { ...node, content: node.content.map((c) => indent > 0 && isThroughDefault(c)
    ? { ...c, attrs: { ...c.attrs, wrapOffset: indent } } : throughAtIndent(c)) };
}

// A paragraph holding only page-anchored frames (import's hoistPageFrames) is nothing in
// the editor but a line in Word, which anchors such a frame in a paragraph of the text:
// its frames go to the start of the first paragraph on their page (`blockPages`, the page
// each block starts on in the editor), else after it; without a layout, to the next
// paragraph, one placed on the last page, and any with none after it, to the last one.
const isPageFrame = (n: TiptapNode) => (n.type === 'image' || n.type === 'textBox') && typeof n.attrs?.anchorPage === 'number';
const TEXT_BLOCKS = new Set(['paragraph', 'heading']);
function pageFramesIntoText(doc: TiptapNode, pageCount = 0, blockPages?: number[]): TiptapNode {
  const blocks = doc.content ?? [];
  const lone = (b: TiptapNode) => b.type === 'paragraph' && !!b.content?.length && b.content.every(isPageFrame)
    && !b.attrs?.breakBefore && !b.attrs?.sectionBreak;
  if (!blocks.some(lone)) return doc;
  if (blockPages?.length === blocks.length) {
    const host = blocks.map((b, i) => (TEXT_BLOCKS.has(b.type) && !lone(b) ? i : -1)).filter((i) => i >= 0);
    if (!host.length) return doc;
    const into = new Map<number, TiptapNode[]>();
    for (const b of blocks.filter(lone)) {
      for (const f of b.content!) {
        const at = host.find((i) => blockPages[i] >= Number(f.attrs!.anchorPage)) ?? host[host.length - 1];
        into.set(at, [...(into.get(at) ?? []), f]);
      }
    }
    return { ...doc, content: blocks.flatMap((b, i) => lone(b) ? []
      : into.has(i) ? [{ ...b, content: [...into.get(i)!, ...(b.content ?? [])] }] : [b]) };
  }
  const out: TiptapNode[] = [];
  let pending: TiptapNode[] = [];
  const atEnd: TiptapNode[] = [];
  for (const b of blocks) {
    if (lone(b)) {
      for (const f of b.content!) (pageCount > 1 && Number(f.attrs?.anchorPage) >= pageCount ? atEnd : pending).push(f);
      continue;
    }
    if (pending.length && TEXT_BLOCKS.has(b.type)) {
      out.push({ ...b, content: [...pending, ...(b.content ?? [])] });
      pending = [];
      continue;
    }
    out.push(b);
  }
  pending.push(...atEnd);
  if (pending.length) {
    const last = out.findLastIndex((b) => TEXT_BLOCKS.has(b.type));
    if (last >= 0) out[last] = { ...out[last], content: [...(out[last].content ?? []), ...pending] };
    else out.push({ type: 'paragraph', content: pending });
  }
  return { ...doc, content: out };
}

// A reference to a caption (ODF's sequence-ref) names its number; a Word REF shows what its
// bookmark covers, so each format gets a range of the caption paragraph of its own: the
// label and number, the text after the number, or all of it (LibreOffice writes the same).
const SEQ_REF_RANGE: Partial<Record<CrossRefFormat, 'cv' | 'cap' | 'txt'>> = { 'category-and-value': 'cv', caption: 'cap', text: 'txt' };
function seqRefBookmarks(doc: TiptapNode): TiptapNode {
  const wanted = new Map<string, Set<'cv' | 'cap' | 'txt'>>();
  const scan = (n: TiptapNode) => {
    const range = n.type === 'crossRef' && n.attrs?.kind === 'sequence' && isCrossRefFormat(n.attrs.format) ? SEQ_REF_RANGE[n.attrs.format] : undefined;
    if (range) wanted.set(String(n.attrs!.name), (wanted.get(String(n.attrs!.name)) ?? new Set()).add(range));
    n.content?.forEach(scan);
  };
  scan(doc);
  if (!wanted.size) return doc;
  const found = new Set<string>();
  const marked = (n: TiptapNode, name: string): TiptapNode => ({ ...n, marks: [...(n.marks ?? []), { type: 'bookmark', attrs: { name } }] });
  const walk = (n: TiptapNode): TiptapNode => {
    if (!n.content) return n;
    let content = n.content.map(walk);
    content.forEach((c, i) => {
      if (c.type !== 'sequenceField') return;
      for (const m of c.marks ?? []) {
        const name = m.type === 'bookmark' ? String(m.attrs?.name ?? '') : '';
        for (const range of wanted.get(name) ?? []) {
          found.add(`${name}_${range}`);
          // The label is the text just before the number, after any picture in the line.
          let label = i;
          while (label > 0 && content[label - 1].type === 'text') label--;
          const [from, to] = range === 'cv' ? [label, i + 1] : range === 'cap' ? [i + 1, content.length] : [0, content.length];
          content = content.map((x, j) => (j >= from && j < to ? marked(x, `${name}_${range}`) : x));
        }
      }
    });
    return { ...n, content };
  };
  const out = walk(doc);
  const renamed = (n: TiptapNode): TiptapNode => {
    const range = n.type === 'crossRef' && n.attrs?.kind === 'sequence' && isCrossRefFormat(n.attrs.format) ? SEQ_REF_RANGE[n.attrs.format] : undefined;
    const name = range && `${String(n.attrs!.name)}_${range}`;
    const self = name && found.has(name) ? { ...n, attrs: { ...n.attrs, name } } : n;
    return n.content ? { ...self, content: n.content.map(renamed) } : self;
  };
  return renamed(out);
}

// The file's own alignment words in place of the offsets they came to (frameAlign.ts).
function alignedAs(floating: IFloating | undefined, a: TiptapNode['attrs']): void {
  const f = floating as Writable<IFloating> | undefined;
  const h = alignWordOf('h', a), v = alignWordOf('v', a), x = pageXOf(a, docLefts);
  if (f && exportInColumns && !a?.wrapFromCarrier) f.horizontalPosition = { ...f.horizontalPosition, relative: xInColumn(a) ? HorizontalPositionRelativeFrom.COLUMN : HorizontalPositionRelativeFrom.MARGIN } as IFloating['horizontalPosition'];
  if (f && x) f.horizontalPosition = { relative: x.from, offset: emuOf(x.cm) } as IFloating['horizontalPosition'];
  if (f && h) f.horizontalPosition = { relative: h[0], align: h[1] } as IFloating['horizontalPosition'];
  if (f && v) f.verticalPosition = { relative: v[0], align: v[1] } as IFloating['verticalPosition'];
}

const textFrom = () => (exportInColumns ? HorizontalPositionRelativeFrom.COLUMN : HorizontalPositionRelativeFrom.MARGIN);
function floatingFor(wrap: string, offsetCm: number | null, offsetYCm: number | null, alignH?: string | null, dist?: unknown, inFront?: boolean, fromPage?: boolean, fromBody?: boolean, fromCarrier?: boolean, textSide: WrapSide | null = null): IFloating | undefined {
  if (wrap === 'inline') return undefined;
  // The gap on every side the frame keeps one (a plain number is both sides).
  const g = sideGap(wrapGapAttr(wrapGap(dist)), wrap === 'left' || wrap === 'right' ? textSide : null);
  const margins = g ? { top: emuOf(g.top), bottom: emuOf(g.bottom), left: emuOf(g.left), right: emuOf(g.right) } : undefined;
  // A page-relative offset counts from the top of the page the anchor lands on and may
  // start above it, so it is written as it stands rather than floored at one twip.
  // Against the body text, Word's margin is the same edge.
  // A member of an in-line group counts from its carrier: the character after its anchor
  // and the line holding it (LibreOffice sets the line's top at the carrier's, probed).
  const verticalPosition = fromCarrier ? { relative: VerticalPositionRelativeFrom.LINE, offset: Math.round((offsetYCm ?? 0) * 360000) }
    : fromPage || fromBody
    ? { relative: fromPage ? VerticalPositionRelativeFrom.PAGE : VerticalPositionRelativeFrom.MARGIN, offset: Math.round((offsetYCm ?? 0) * 360000) }
    : { relative: VerticalPositionRelativeFrom.PARAGRAPH, offset: paraOffsetEmu(offsetYCm ?? 0) };
  if (wrap === 'through') {
    // Word's in-front-of / behind-text: no wrap at all, and behindDoc names which side
    // of the text the frame lands on. It overlaps by definition, so allowOverlap holds.
    // Where it sits across the text column is its own, as it is for a wrapped frame:
    // a full-width figure behind the text is centred, not flush left. One with neither
    // stands flush left wherever its anchor is, as the editor draws it.
    const through = alignH === 'right' ? HorizontalPositionAlign.RIGHT
      : alignH === 'center' ? HorizontalPositionAlign.CENTER : HorizontalPositionAlign.LEFT;
    return {
      horizontalPosition: offsetCm != null
        ? { relative: fromCarrier ? HorizontalPositionRelativeFrom.CHARACTER : textFrom(), offset: Math.round(offsetCm * 360000) }
        : { relative: textFrom(), align: through },
      verticalPosition,
      wrap: { type: TextWrappingType.NONE },
      behindDocument: !inFront,
      allowOverlap: true,
    };
  }
  if (wrap === 'topBottom') {
    // A frame sharing its band with another is set against one end of it, and the two
    // may overlap vertically — that is what puts them side by side.
    const end = alignH === 'right' ? HorizontalPositionAlign.RIGHT
      : alignH === 'left' ? HorizontalPositionAlign.LEFT : null;
    // Centred is a place in the band, not an end of it: it shares with nobody, so it
    // keeps the overlap off that a side-by-side pair needs.
    const mid = alignH === 'center' ? HorizontalPositionAlign.CENTER : null;
    return {
      horizontalPosition: end || mid
        ? { relative: textFrom(), align: (end ?? mid)! }
        : offsetCm != null
          ? { relative: textFrom(), offset: Math.round(offsetCm * 360000) }
          // Unplaced, the editor and the ODT export centre a band's picture.
          : { relative: textFrom(), align: HorizontalPositionAlign.CENTER },
      verticalPosition,
      wrap: { type: TextWrappingType.TOP_AND_BOTTOM },
      allowOverlap: !!end,
      margins,
    };
  }
  // left: image at left, text on the right; right: mirror.
  const align = wrap === 'right' ? HorizontalPositionAlign.RIGHT : HorizontalPositionAlign.LEFT;
  const side = textSide ? (textSide === 'largest' ? TextWrappingSide.LARGEST : TextWrappingSide.BOTH_SIDES)
    : wrap === 'right' ? TextWrappingSide.LEFT : TextWrappingSide.RIGHT;
  const horizontalPosition = offsetCm != null
    ? { relative: textFrom(), offset: Math.round(offsetCm * 360000) }
    : { relative: textFrom(), align };
  return {
    horizontalPosition,
    verticalPosition,
    wrap: { type: TextWrappingType.SQUARE, side },
    // Frames forbidden to overlap are pushed apart sideways by Word, out of the text area.
    allowOverlap: true,
    margins,
  };
}

// An SVG picture — which is also what the importer makes of an EMF — has no place in a
// .docx, and a WebP or AVIF only in some versions, so it is drawn to PNG first (a large
// photo to JPEG). One that cannot be drawn (damaged, or no canvas) goes out as it is (`ownPicture`).
async function rasterizeSvgImages(node: TiptapNode): Promise<TiptapNode> {
  if (node.type === 'image' && needsPng(node.attrs?.src) && !keptPictureFor(node.attrs, 'docx') && !linkedBlip(node.attrs)?.alone) {
    const w = typeof node.attrs?.width === 'number' && node.attrs.width > 0 ? node.attrs.width : 200;
    const h = typeof node.attrs?.height === 'number' && node.attrs.height > 0 ? node.attrs.height : 150;
    const png = await svgToPngDataUrl(node.attrs!.src as string, w, h, !isSvgDataUrl(node.attrs!.src));
    return png ? { ...node, attrs: { ...node.attrs, src: png } } : node;
  }
  // A picture bullet likewise, at the size it is written at.
  const pic = node.type === 'bulletList' ? pictureBulletAttr(node.attrs?.bulletImage) : null;
  if (pic && isSvgDataUrl(pic.src) && !keptPictureFor(pic, 'docx')) {
    const { w, h } = pictureBulletSize(pic);
    const png = await svgToPngDataUrl(pic.src, w / 0.75, h / 0.75);
    if (png) node = { ...node, attrs: { ...node.attrs, bulletImage: { ...pic, src: png } } };
  }
  if (!node.content?.length) return node;
  return { ...node, content: await Promise.all(node.content.map(rasterizeSvgImages)) };
}

// A picture watermark shown as an SVG goes out as PNG too, unless it keeps its metafile.
async function rasterizePictureMark(mark: PageMark | null): Promise<PageMark | null> {
  const pic = mark?.picture;
  if (!pic || !needsPng(pic.src) || keptPictureFor(pic, 'docx')) return mark;
  const png = await svgToPngDataUrl(pic.src, pic.widthPt / 0.75, pic.heightPt / 0.75, !isSvgDataUrl(pic.src));
  return png ? { picture: { ...pic, src: png } } : mark;
}
async function rasterizeMarks(marks: MarkSet): Promise<MarkSet> {
  const out = { ...marks };
  for (const k of ['default', 'first', 'even'] as const) if (out[k]) out[k] = await rasterizePictureMark(out[k]!);
  return out;
}

// The same for every header and footer, of every section: a letterhead logo is often a
// WMF, and an SVG left in a zone would be skipped by the emitters — the logo lost.
async function rasterizeZoneImages<T extends object>(hf: T): Promise<T> {
  const one = async (v: unknown): Promise<unknown> =>
    Array.isArray(v) ? Promise.all(v.map(one))
      : v && typeof v === 'object' && (v as TiptapNode).type === 'doc' ? rasterizeSvgImages(v as TiptapNode)
        : v && Object.getPrototypeOf(v) === Object.prototype && !(v as TiptapNode).type
          ? Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await one(x)])))
          : v;
  return (await one(hf)) as T;
}

// An in-line object sets its line with its run's font too, so the block's size goes there.
const lineSize = (node: TiptapNode, force: TextProps): number | undefined =>
  force.fontSizePt != null && (node.attrs?.wrap ?? 'inline') === 'inline' ? Math.round(force.fontSizePt * 2) : undefined;
class SizedImageRun extends ImageRun {
  constructor(options: ConstructorParameters<typeof ImageRun>[0], size?: number) {
    super(options);
    if (size) this.root.unshift(new RunProperties({ size }));
  }
}

function imageRun(node: TiptapNode, size?: number): ImageRun | null {
  const chart = chartObjectFor(node.attrs, 'docx', asEmbeddedObject(node.attrs?.object));
  const ole = oleObjectFor(node.attrs, 'docx');
  const kept = chart ? null : ole ? keptPictureFor(node.attrs, 'docx') : ownPicture(node.attrs);
  // A kept chart goes out even where its picture cannot (an SVG no canvas drew): the
  // picture is only the frame the chart replaces; a kept metafile likewise.
  const linked = chart || ole ? null : linkedBlip(node.attrs);
  const src = kept || linked?.alone ? SPACER_IMAGE
    : typeof node.attrs?.src === 'string' && (!(chart || ole) || decodeDataUri(node.attrs.src)) ? node.attrs.src : chart || ole ? SPACER_IMAGE : null;
  if (typeof src !== 'string' || !src.startsWith('data:')) return null;
  const decoded = decodeDataUri(src);
  if (!decoded) return null;
  const width = typeof node.attrs?.width === 'number' && node.attrs.width > 0 ? node.attrs.width : 200;
  const height = typeof node.attrs?.height === 'number' && node.attrs.height > 0 ? node.attrs.height : 150;
  const rotation = typeof node.attrs?.rotation === 'number' ? node.attrs.rotation : 0;
  const wrap = String(node.attrs?.wrap ?? 'inline');
  const offsetCm = typeof node.attrs?.wrapOffset === 'number' ? node.attrs.wrapOffset : null;
  const offsetYCm = typeof node.attrs?.wrapOffsetY === 'number' ? node.attrs.wrapOffsetY : null;
  const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
  const crop = cropOf(node.attrs?.crop);
  const mode = colorModeOf(node.attrs?.colorMode);
  const look = pictureLookOf(node.attrs);
  const href = frameLink(node);
  const raw = !chart && DrawingWriter.of('image', node.attrs, docRawParts) ? node.attrs! : null;
  docPictureMarks ||= !!raw || !!crop || !!mode || !!look || !!href || (!!rotation && wrap === 'inline');
  const mark = (crop ? `${CROP}${[crop.l, crop.t, crop.r, crop.b].join(',')}${CROP}` : '')
    + (mode ? `${COLOR}${mode}${COLOR}` : '') + (look ? `${LOOK}${b64(JSON.stringify(look))}${LOOK}` : '')
    + (href ? `${HREF}${b64(href)}${HREF}` : '')
    + (chart ? `${CHART}${docCharts.push(chart) - 1}${CHART}` : '')
    + (ole ? `${OLE}${docOle.push(ole) - 1}${OLE}` : '')
    + (kept || linked ? `${KEPT}${docKept.push({ pic: kept, link: linked?.link ?? null, alone: !!linked?.alone }) - 1}${KEPT}` : '')
    + (raw ? `${RAW}${docRaw.push(raw) - 1}${RAW}` : '');
  // Word has no page anchor: a frame on a page of its own is placed from that page's
  // corner, out of the text, in the paragraph that holds it.
  const onPage = typeof node.attrs?.anchorPage === 'number' && node.attrs.anchorPage > 0;
  const placed = onPage
    ? floatingFor('through', null, offsetYCm, null, node.attrs?.wrapDist, node.attrs?.inFront === true, true)
    : floatingFor(wrap, offsetCm, offsetYCm, node.attrs?.wrapAlign as string | null, node.attrs?.wrapDist, node.attrs?.inFront === true, node.attrs?.wrapFromPage === true, node.attrs?.wrapFromBody === true, wrap === 'through' && node.attrs?.wrapFromCarrier === true, asWrapSide(node.attrs?.wrapSide));
  if (!onPage) alignedAs(placed, node.attrs);
  const floating = onPage && placed ? { ...placed, horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: Math.round((offsetCm ?? 0) * 360000) } } : placed;
  return new SizedImageRun({
    type: decoded.type,
    data: decoded.bytes,
    altText: alt ? { name: alt + mark, title: alt, description: alt } : mark ? { name: mark } : undefined,
    transformation: { width, height, rotation: rotation || undefined,
      flip: node.attrs?.flipH || node.attrs?.flipV ? { horizontal: !!node.attrs.flipH, vertical: !!node.attrs.flipV } : undefined },
    floating: floating && { ...floating, zIndex: relativeHeight(frameRank(node.attrs?.zIndex)) },
  }, size);
}

// ---- text boxes / shapes ---------------------------------------------------
// A textBox node collected by blocksToDocx; applyTextBoxesDocx rewrites its marker
// paragraph into DrawingML (wp:inline/wp:anchor > wps:wsp > wps:txbx) after packing.
type TextBoxDocx = {
  // The DrawingML the box keeps from the file it came in.
  kept: DrawingWriter | null;
  widthPx: number;
  heightPx: number;
  // As tall as its text (a:spAutoFit), which Word and LibreOffice also shrink a box to.
  grows: boolean;
  rotationDeg: number;
  wrap: 'inline' | 'left' | 'right' | 'topBottom' | 'through';
  offsetCm: number | null;
  offsetYCm: number | null;
  dist: WrapGap | null;
  textSide: WrapSide | null;
  alignH: string | null;
  words: { h: AlignWord | null; v: AlignWord | null; x: ReturnType<typeof pageXOf> };
  fromPage: boolean;
  fromBody: boolean;
  fromCarrier: boolean;
  fromColumn: boolean;
  inFront: boolean;
  zIndex: number;
  shapeKind: ShapeKind;
  shapePath: string | null;
  shapeTextArea: TextArea | null;
  shapePreset: DrawingMlPreset | null;
  arrowHeads: PathHeads | null;
  flipV: boolean;
  flipH: boolean;
  textVertical: boolean | 'up';
  textVAlign: TextVAlign;
  textWarp: TextWarp | null;
  alt: string;
  href: string | null;
  fill: string | null;
  stroke: string | null;
  strokeWidthPt: number;
  strokeDash: StrokeDash | null;
  gradient: FillGradient | null;
  shadow: ShapeShadow | null;
  fillOpacity: number | null;
  inset: ReturnType<typeof edgeInsets>;
  content: TiptapNode[];
  // A group's members (frameGroup.ts), at EMU offsets from its corner: a box or a picture.
  group?: { x: number; y: number; box?: TextBoxDocx; pic?: TiptapNode }[];
  // A SmartArt diagram the group still shows as it was read: written back in its place.
  smartArt?: SmartArtObject | null;
};

// A group: its placement as a box's, its members each a shape or a picture.
function groupDocxDescriptor(node: TiptapNode): TextBoxDocx {
  const emu = (cm: unknown) => Math.round((typeof cm === 'number' ? cm : 0) * EMU_PER_CM);
  const desc = textBoxDocxDescriptor({ type: 'textBox', attrs: { ...node.attrs, shapeKind: 'textbox' }, marks: node.marks, content: [] });
  // Of upright or level lines alone, a group is as flat as they are.
  if (node.attrs?.width === 0) desc.widthPx = 0;
  if (node.attrs?.height === 0) desc.heightPx = 0;
  // A wpg:wgp stacks its members in the order they stand, the last on top.
  desc.group = (node.content ?? []).filter((m) => m.type === 'textBox' || m.type === 'image')
    .sort((m, n) => frameRank(m.attrs?.zIndex) - frameRank(n.attrs?.zIndex)).map((m) => ({
    x: emu(m.attrs?.wrapOffset), y: emu(m.attrs?.wrapOffsetY),
    ...(m.type === 'textBox' ? { box: textBoxDocxDescriptor(m) } : { pic: m }),
  }));
  desc.smartArt = keptSmartArt(node);
  return desc;
}

// About how tall a growing box's content stands: for one in a header or footer, whose
// rendered height the export never sees (the body's `shownHeight`: withRenderedBoxHeights). Half an em
// a character, so it rather runs over than cuts text off.
function contentHeightPx(blocks: TiptapNode[] | undefined, widthPx: number): number {
  let height = 0;
  for (const b of blocks ?? []) {
    if (b.type === 'table') {
      for (const row of b.content ?? []) height += Math.max(0, ...(row.content ?? []).map((c) => contentHeightPx(c.content, widthPx / (row.content?.length || 1))));
    } else if (b.type !== 'paragraph' && b.type !== 'heading') {
      height += contentHeightPx(b.content, widthPx - (b.type === 'listItem' ? cmToTwip(LIST_LEFT_STEP_CM) / 15 : 0));
    } else {
      const named = resolveStyle(exportSheet, (b.attrs?.styleName as string | null) ?? (b.type === 'heading' ? `Heading ${b.attrs?.level ?? 1}` : DEFAULT_STYLE));
      const ptOf = (size: unknown): number => (typeof size === 'string' ? (fontSizeToHalfPoints(size) ?? 0) / 2 : 0);
      const base = ptOf(b.attrs?.fontSize) || named.text.fontSizePt || 12;
      let size = 0, chars = 0, breaks = 0, picture = 0;
      for (const c of b.content ?? []) {
        if (c.type === 'hardBreak') breaks++;
        else if (c.type === 'image') picture = Math.max(picture, Number(c.attrs?.height) || 0);
        else {
          chars += c.text?.length ?? 4;
          size = Math.max(size, ...(c.marks ?? []).map((m) => ptOf(m.attrs?.fontSize)), 0);
        }
      }
      const px = ((size || base) * 4) / 3;
      const lines = breaks + Math.max(1, Math.ceil((chars * px * 0.5) / Math.max(px, widthPx)));
      const lead = String(b.attrs?.lineHeight ?? named.para.lineHeight ?? '');
      const line = /pt$/.test(lead) ? (parseFloat(lead) * 4) / 3 : px * 1.2 * Math.max(1, parseFloat(lead) || 1);
      const gap = (k: 'spaceBefore' | 'spaceAfter') => Number(b.attrs?.[k] ?? named.para[k] ?? 0);
      height += Math.max(lines * line, picture) + ((gap('spaceBefore') + gap('spaceAfter')) * 4) / 3;
    }
  }
  return height;
}

function growingBoxHeightPx(node: TiptapNode, widthPx: number): number {
  const a = node.attrs ?? {};
  const px = (cm: number) => (cm * 96) / 2.54;
  const inset = edgeInsets(node.attrs);
  return Math.ceil(contentHeightPx(node.content, widthPx - 2 * px(inset.side)) + px(inset.top) + px(inset.bottom));
}

function textBoxDocxDescriptor(node: TiptapNode): TextBoxDocx {
  const a = node.attrs ?? {};
  const wrapAttr = a.wrap;
  // A line has no box (see odt.ts): standing in the default height for a divider of
  // none draws it across the frame's diagonal.
  const line = isShapeKind(a.shapeKind) && isLineKind(a.shapeKind);
  // Fractional, as the attrs are: a 0.08mm rule is 0.3px, which rounded is no shape at all.
  const widthPx = shapeWidthPx(a);
  const own = typeof a.height === 'number' && a.height > 0 ? a.height : null;
  const plain = (a.shapeKind ?? 'textbox') === 'textbox';
  // A vertical box would grow in width, WordArt fits its shape. A turned or shaped box grows
  // from the height it is shown at only; the estimate is a plain one's.
  const grows = !line && a.fixedHeight !== true && !a.textVertical && !a.textWarp && !holdsNoText(node.content);
  const shown = typeof a.shownHeight === 'number' ? a.shownHeight : grows && plain && !a.shapePath && !a.rotation ? growingBoxHeightPx(node, widthPx) : 0;
  return {
    widthPx,
    heightPx: shown > (own ?? 0) ? shown : own ?? (line ? 0 : plain && node.content?.length ? growingBoxHeightPx(node, widthPx) : 96),
    // A minimum the text does not fill has no counterpart: that box keeps its height.
    grows: grows && shown > (own ?? 0),
    kept: DrawingWriter.of('textBox', a, docRawParts),
    rotationDeg: typeof a.rotation === 'number' ? a.rotation : 0,
    wrap: wrapAttr === 'left' || wrapAttr === 'right' || wrapAttr === 'topBottom' || wrapAttr === 'through' ? wrapAttr : 'inline',
    offsetCm: typeof a.wrapOffset === 'number' ? a.wrapOffset : null,
    offsetYCm: bandStrokeCm(a) ? (typeof a.wrapOffsetY === 'number' ? a.wrapOffsetY : 0) + bandStrokeCm(a)
      : typeof a.wrapOffsetY === 'number' ? a.wrapOffsetY : null,
    dist: sideGap(wrapGapAttr(wrapGap(a.wrapDist)), a.wrap === 'left' || a.wrap === 'right' ? asWrapSide(a.wrapSide) : null),
    textSide: asWrapSide(a.wrapSide),
    alignH: a.wrapAlign === 'center' || a.wrapAlign === 'right' || a.wrapAlign === 'left' ? a.wrapAlign : null,
    words: { h: alignWordOf('h', a), v: alignWordOf('v', a), x: pageXOf(a, docLefts) },
    fromPage: a.wrapFromPage === true,
    fromBody: a.wrapFromBody === true,
    fromCarrier: a.wrapFromCarrier === true && a.wrap === 'through',
    fromColumn: exportInColumns && xInColumn(a),
    inFront: a.inFront === true,
    zIndex: relativeHeight(frameRank(a.zIndex)),
    shapeKind: isShapeKind(a.shapeKind) ? a.shapeKind : 'textbox',
    shapePath: typeof a.shapePath === 'string' && a.shapePath ? a.shapePath : null,
    shapeTextArea: asTextArea(a.shapeTextArea),
    shapePreset: typeof a.shapePath === 'string' && a.shapePath ? asShapePreset(a.shapePreset) : null,
    arrowHeads: a.arrowHeads === 'start' || a.arrowHeads === 'end' || a.arrowHeads === 'both' ? a.arrowHeads : null,
    flipV: a.flipV === true,
    flipH: a.flipH === true,
    textVertical: a.textVertical === 'up' ? 'up' : a.textVertical === true,
    textVAlign: a.textVAlign === 'middle' || a.textVAlign === 'bottom' ? a.textVAlign : 'top',
    textWarp: asTextWarp(a.textWarp),
    alt: typeof a.alt === 'string' ? a.alt : '',
    href: frameLink(node),
    fill: boxColor(a.fillColor, '#FFFFFF'),
    stroke: boxColor(a.strokeColor, '#000000'),
    strokeWidthPt: typeof a.strokeWidthPt === 'number' ? Math.max(0, a.strokeWidthPt) : 1,
    strokeDash: asStrokeDash(a.strokeDash),
    gradient: asFillGradient(a.fillGradient),
    shadow: asShapeShadow(a.shadow),
    fillOpacity: asOpacity(a.fillOpacity),
    inset: edgeInsets(a, WORD_STROKE_SHARE),
    content: (node.content ?? []).map((c) => c.type !== 'table' ? nestedBoxes(c)
      : { type: 'boxTable', attrs: { index: docBoxTables.push({ node: c, widthCm: boxTextWidthCm(a) }) - 1 } }),
  };
}

// A box inside a box's own text takes its descriptor now, while its tables can still be staged.
// A group stands in the line there, as a picture does.
function nestedBoxes(node: TiptapNode): TiptapNode {
  if (node.type === 'frameGroup') return { type: 'nestedBox', attrs: { box: groupDocxDescriptor({ ...node, attrs: { ...node.attrs, wrap: 'inline' } }) } };
  if (node.type === 'textBox') return { type: 'nestedBox', attrs: { box: textBoxDocxDescriptor(node) } };
  return node.content?.length && node.type !== 'table' ? { ...node, content: node.content.map(nestedBoxes) } : node;
}

// A tab or line break goes as a reference: written as itself in an attribute it reads as a space.
function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/[\t\n\r]/g, (c) => `&#${c.charCodeAt(0)};`);
}

// Run properties for the hand-serialized txbxContent, in CT_RPr schema order
// (rFonts, b, i, strike, color, sz, u, shd, vertAlign). Mirrors runPropsFromMarks.
function txbxRevAttrs(a: Record<string, unknown>): string {
  return `w:id="${docRevisionId(String(a.id ?? ''))}" w:author="${escapeXml(String(a.author ?? ''))}" w:date="${escapeXml(String(a.date ?? ''))}"`;
}

function rFontsXml(font: NonNullable<ReturnType<typeof fontPair>>): string {
  const slots = (['ascii', 'eastAsia', 'hAnsi', 'cs'] as const).filter((k) => font[k]);
  return `<w:rFonts${slots.map((k) => ` w:${k}="${escapeXml(font[k]!)}"`).join('')}/>`;
}

function szXml(size: unknown): string {
  const hp = size ? fontSizeToHalfPoints(String(size)) : undefined;
  return hp ? `<w:sz w:val="${hp}"/><w:szCs w:val="${hp}"/>` : '';
}

function txbxRunPropsXml(marks: TiptapNode['marks'] = [], blockLangs: unknown[] = [], block: TiptapNode['attrs'] = {}, rtl = false): string {
  const ts = marks.find((m) => m.type === 'textStyle');
  const stated = charStyleText(marks);
  const parts: string[] = [];
  // w:rStyle leads w:rPr; the run's own properties below still win, as in the body.
  const cs = marks.find((m) => m.type === 'charStyle')?.attrs?.name;
  if (typeof cs === 'string' && cs) parts.push(`<w:rStyle w:val="${escapeXml(docxCharStyleId(cs))}"/>`);
  const font = fontPair(ts?.attrs?.fontFamily ?? (stated.fontFamily ? null : block?.fontFamily), ts?.attrs?.fontFamilyAsian ?? (stated.fontFamilyAsian ? null : block?.fontFamilyAsian), screenToDoc);
  if (font) parts.push(rFontsXml(font));
  let bold = markPresent(marks, 'bold');
  const fw = ts?.attrs?.fontWeight;
  if (fw != null) {
    const s = String(fw);
    if (s === 'normal' || s === '400') bold = false;
    else if (s === 'bold' || /^[5-9]\d\d$/.test(s)) bold = true;
  }
  if (bold) parts.push('<w:b/><w:bCs/>');
  else if (fw != null) parts.push('<w:b w:val="0"/><w:bCs w:val="0"/>');
  if (markPresent(marks, 'italic')) parts.push('<w:i/><w:iCs/>');
  else if (ts?.attrs?.fontStyle === 'normal') parts.push('<w:i w:val="0"/><w:iCs w:val="0"/>');
  const st = marks.find((m) => m.type === 'strike');
  if (st) parts.push(st.attrs?.lineStyle === 'double' ? '<w:dstrike/>' : '<w:strike/>');
  const caps = ts?.attrs?.caps ?? (parseFeatures(ts?.attrs?.fontFeatures).get('smcp') ? 'smallCaps' : null);
  if (caps === 'smallCaps') parts.push('<w:smallCaps/>');
  else if (caps === 'uppercase') parts.push('<w:caps/>');
  const pos = ts?.attrs?.textPosition;
  const spacing = ts?.attrs?.letterSpacing;
  if (typeof spacing === 'number') parts.push(`<w:spacing w:val="${Math.round(spacing * 20)}"/>`);
  const scale = normalizeTextScale(ts?.attrs?.textScale);
  if (scale) parts.push(`<w:w w:val="${scale}"/>`);
  const kern = runKernHalfPts(ts?.attrs);
  if (kern != null) parts.push(`<w:kern w:val="${kern}"/>`);
  const box = runBorderOf(ts?.attrs);
  if (box) parts.push(`<w:bdr w:val="${box.style}" w:sz="${box.size}" w:space="${box.space}" w:color="${box.color}"/>`);
  if (typeof pos === 'number' && Number.isFinite(pos)) parts.push(`<w:position w:val="${Math.round(pos * 2)}"/>`);
  const em = wordEmphasis(ts?.attrs?.emphasis);
  if (em) parts.push(`<w:em w:val="${em}"/>`);
  for (const [el, on] of Object.entries(wordEffectToggles(ts?.attrs ?? {}))) parts.push(on ? `<w:${el}/>` : `<w:${el} w:val="0"/>`);
  const w14 = w14EffectsXml(ts?.attrs ?? {});
  const col = ts?.attrs?.color;
  if (col) {
    const h = hexColor(String(col));
    if (h) parts.push(`<w:color w:val="${h}"/>`);
  }
  const sz = szXml(ts?.attrs?.fontSize ?? (stated.fontSizePt ? null : block?.fontSize));
  if (sz) parts.push(sz);
  const u = marks.find((m) => m.type === 'underline');
  if (u) {
    const line = wordUnderline(markLine(u.attrs, 'underline'));
    parts.push(`<w:u w:val="${line.type}"${line.color ? ` w:color="${line.color}"` : ''}/>`);
  }
  // Visible hyperlink styling, as runPropsFromMarks paints it for the body.
  if (marks.some((m) => m.type === 'link' && !m.attrs?.plain)) {
    if (!col) parts.push('<w:color w:val="0563C1"/>');
    if (!u) parts.push('<w:u w:val="single"/>');
  }
  const extra = runFxExtras(ts?.attrs, marks.find((m) => m.type === 'charStyle')?.attrs?.name as string | null, marks, blockLangs[0], stated.fontFamilyAsian ? null : block?.fontFamilyAsian);
  if (extra) parts.push(`<w:effect w:val="${FX_MARK}${extra}"/>`);
  const hl = marks.find((m) => m.type === 'highlight');
  if (hl?.attrs?.color) {
    const h = hexColor(String(hl.attrs.color));
    if (h && h !== 'transparent') parts.push(`<w:shd w:val="clear" w:fill="${h}"/>`);
  }
  if (markPresent(marks, 'superscript')) parts.push('<w:vertAlign w:val="superscript"/>');
  else if (markPresent(marks, 'subscript')) parts.push('<w:vertAlign w:val="subscript"/>');
  if (rtl) parts.push('<w:rtl/>');
  // Last in CT_RPr's order, and the only place Word reads a run's language from.
  const lang = langXml(stated.lang ? null : blockLangs[0], stated.langAsian ? null : blockLangs[1], ts?.attrs?.lang, ts?.attrs?.langAsian);
  if (lang) parts.push(lang);
  if (w14) parts.push(w14);
  const change = marks.find((m) => m.type === 'formatChange')?.attrs;
  if (change) parts.push(`<w:rPrChange ${txbxRevAttrs(change)}>${txbxRunPropsXml((change.old ?? []) as TiptapNode['marks'], blockLangs, block) || '<w:rPr/>'}</w:rPrChange>`);
  return parts.length ? `<w:rPr>${parts.join('')}</w:rPr>` : '';
}

// The package parts a box's content needs beyond word/document.xml: a picture is a
// media entry plus a relationship, a list a numbering definition. applyTextBoxesDocx
// runs after packing, so it holds the whole zip and can mint all three.
type TxbxParts = {
  media: { path: string; bytes: Uint8Array; rid: string; type: string }[];
  num: Numbering;
  // External hyperlink targets of box runs, each a relationship to mint.
  links: { rid: string; href: string; picture?: true }[];
  // Numbers the pictures of the whole package; a linked one adds no media.
  nextPicture: () => number;
  nextRid: () => string;
  // w:bookmarkStart ids minted for box content — offset clear of the package's own.
  nextBookmarkId: () => number;
  // The staged tables' XML, by docBoxTables index.
  tables: Map<number, string>;
  // Writes a kept SmartArt's parts and relationships; its dgm:relIds.
  diagram: (obj: SmartArtObject) => string;
};

// The relationships a picture's blip names in a box or group: its file's and its address's.
function blipAttrs(attrs: Record<string, unknown> | undefined, parts: TxbxParts): string {
  // An object's preview is written by its own pass, which reads the embedded picture.
  const linked = oleObjectFor(attrs, 'docx') ? null : linkedBlip(attrs);
  const file = !linked?.alone && typeof attrs?.src === 'string' ? docxPictureBytes(attrs, attrs.src) : null;
  let out = '';
  if (file) {
    const ext = file.type === 'jpg' ? 'jpeg' : file.type, rid = parts.nextRid();
    parts.media.push({ path: `word/media/tbx${parts.media.length + 1}.${ext}`, bytes: file.bytes, rid, type: ext });
    out += ` r:embed="${rid}"`;
  }
  if (linked) {
    const rid = parts.nextRid();
    parts.links.push({ rid, href: linked.link, picture: true });
    out += ` r:link="${rid}"`;
  }
  return out;
}

// A chart's graphic data, its reference resolved by applyChartsDocx.
const chartGraphicXml = (chart: EmbeddedObject) =>
  `<a:graphicData uri="${DOCX_CHART_URI}"><c:chart xmlns:c="${DOCX_CHART_URI}" xmlns:r="${R_NS}" r:id="${CHART}${docCharts.push(chart) - 1}${CHART}"/></a:graphicData>`;

// One picture or chart inside a box, as an as-char <wp:inline> drawing.
function txbxImageXml(node: TiptapNode, parts: TxbxParts): string {
  const src = node.attrs?.src;
  const chart = chartObjectFor(node.attrs, 'docx', asEmbeddedObject(node.attrs?.object));
  if (typeof src !== 'string' && !chart) return '';
  const n = parts.nextPicture();
  const blip = chart ? '' : blipAttrs(node.attrs, parts);
  if (!blip && !chart) return '';
  const cx = Math.round((typeof node.attrs?.width === 'number' && node.attrs.width > 0 ? node.attrs.width : 200) * EMU_PER_PX);
  const cy = Math.round((typeof node.attrs?.height === 'number' && node.attrs.height > 0 ? node.attrs.height : 150) * EMU_PER_PX);
  const alt = escapeXml(typeof node.attrs?.alt === 'string' ? node.attrs.alt : '');
  const href = frameLink(node), link = href ? parts.nextRid() : '';
  if (href) parts.links.push({ rid: link, href });
  const look = pictureLookXml(pictureLookOf(node.attrs), colorModeOf(node.attrs?.colorMode));
  const kept = DrawingWriter.of('image', node.attrs, docRawParts);
  const ole = oleObjectFor(node.attrs, 'docx');
  const open =
    `<w:drawing><wp:inline ${WP_NS} distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${9000 + n}" name="${chart ? 'Chart' : 'Picture'} ${n}${ole ? `${OLE}${docOle.push(ole) - 1}${OLE}` : ''}" descr="${alt}"` +
    (href ? `><a:hlinkClick xmlns:a="${A_NS}" xmlns:r="${R_NS}" r:id="${link}"/></wp:docPr>` : '/>');
  if (chart) return `${open}<a:graphic xmlns:a="${A_NS}">${chartGraphicXml(chart)}</a:graphic></wp:inline></w:drawing>`;
  const xml = open +
    `<a:graphic xmlns:a="${A_NS}"><a:graphicData uri="${PIC_NS}">` +
    `<pic:pic xmlns:pic="${PIC_NS}"><pic:nvPicPr><pic:cNvPr id="${9000 + n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip${blip} xmlns:r="${R_NS}">${BLIP_EFFECT[colorModeOf(node.attrs?.colorMode)!] ?? ''}${look.blip}</a:blip>${srcRectXml(cropOf(node.attrs?.crop))}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm${typeof node.attrs?.rotation === 'number' && node.attrs.rotation ? ` rot="${Math.round(node.attrs.rotation * 60000)}"` : ''}${node.attrs?.flipH ? ' flipH="1"' : ''}${node.attrs?.flipV ? ' flipV="1"' : ''}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${look.sp}</pic:spPr></pic:pic>` +
    `</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  return kept ? kept.frame(kept.picture(xml)) : xml;
}

// The box paragraph's own formatting, hand-serialized in CT_PPr child order
// (pBdr, shd, bidi, spacing, ind, jc) — mirrors what paragraphToDocx hands the package.
function txbxPPrXml(attrs: TiptapNode['attrs'], indentTwip: number, pt: number, styleName = DEFAULT_STYLE, outlineLevel?: number): string {
  const out: string[] = [];
  const styled = resolveStyle(exportSheet, styleName).para;
  const borders = paraBordersOf(attrs, styled);
  if (borders) {
    const side = (name: string, b?: IBorderOptions) =>
      b ? `<w:${name} w:val="${b.style}" w:sz="${b.size}" w:space="${b.space ?? 0}" w:color="${b.color}"/>` : '';
    out.push(`<w:pBdr>${side('top', borders.top)}${side('left', borders.left)}${side('bottom', borders.bottom)}${side('right', borders.right)}${side('between', borders.between)}</w:pBdr>`);
  }
  const shd = paraShadingOf(attrs);
  if (shd) out.push(`<w:shd w:val="clear" w:fill="${shd.fill}"/>`);
  const stops = docxTabStops(attrs?.tabStops, styled.tabStops);
  if (stops) {
    out.push(`<w:tabs>${stops.map((t) =>
      `<w:tab w:val="${t.type}"${'leader' in t && t.leader ? ` w:leader="${t.leader}"` : ''} w:pos="${t.position}"/>`).join('')}</w:tabs>`);
  }
  if (attrs?.noHyphenation === true) out.push('<w:suppressAutoHyphens/>');
  if (attrs?.dir === 'rtl' || attrs?.dir === 'ltr') out.push(attrs.dir === 'rtl' ? '<w:bidi/>' : '<w:bidi w:val="0"/>');
  if (attrs?.snapToGrid === false) out.push('<w:snapToGrid w:val="0"/>');
  const s = spacingOf(attrs);
  if (s) {
    out.push(`<w:spacing${s.before != null ? ` w:before="${s.before}"` : ''}`
      + `${s.after != null ? ` w:after="${s.after}"` : ''}`
      + `${s.line != null ? ` w:line="${s.line}" w:lineRule="${s.lineRule ?? 'auto'}"` : ''}/>`);
  }
  const ind: string[] = [];
  const left = leftCm(attrs, pt);
  if (left > 0 || attrs?.indent === 0) ind.push(` w:left="${cmToTwip(left)}"`);
  else if (indentTwip) ind.push(` w:left="${indentTwip}"`);
  const right = rightCm(attrs, pt);
  if (right > 0 || attrs?.indentRight === 0) ind.push(` w:right="${cmToTwip(right)}"`);
  const first = firstLineCm(attrs, pt);
  if (first || attrs?.indentFirst === 0) ind.push(first < 0 ? ` w:hanging="${cmToTwip(-first)}"` : ` w:firstLine="${cmToTwip(first)}"`);
  const chars = indentCharsPayload(attrs);
  if (chars) ind.push(...chars.split(' ').map((kv) => ` w:${kv.replace('=', '="')}"`));
  if (ind.length) out.push(`<w:ind${ind.join('')}/>`);
  if (typeof attrs?.contextualSpacing === 'boolean') out.push(attrs.contextualSpacing ? '<w:contextualSpacing/>' : '<w:contextualSpacing w:val="0"/>');
  // In a w:bidi paragraph w:jc left and right are the leading and trailing edge.
  const ta = attrs?.textAlign;
  const bidi = isRtl(attrs);
  const jc = ta === 'center' ? 'center' : ta === 'justify' ? 'both'
    : ta === 'right' || ta === 'left' ? ((ta === 'right') !== bidi ? 'right' : 'left') : '';
  if (jc) out.push(`<w:jc w:val="${jc}"/>`);
  if (outlineLevel != null) out.push(`<w:outlineLvl w:val="${outlineLevel}"/>`);
  // w:rPr closes CT_PPr; it formats the paragraph mark and names the block's language.
  const font = fontPair(attrs?.fontFamily, attrs?.fontFamilyAsian, screenToDoc);
  const revMark = attrs?.revMark as Record<string, Record<string, unknown>> | null | undefined;
  const revs = (['insertion', 'deletion'] as const).map((k) => (revMark?.[k] ? `<w:${k === 'insertion' ? 'ins' : 'del'} ${txbxRevAttrs(revMark[k])}/>` : ''));
  const vanish = typeof attrs?.hiddenMark === 'boolean' ? (attrs.hiddenMark ? '<w:vanish/>' : '<w:vanish w:val="0"/>') : '';
  const own = markRunOf(attrs);
  let ownXml = own ? txbxRunPropsXml(own as TiptapNode['marks'], [attrs?.lang, attrs?.langAsian], attrs).replace(/^<w:rPr>|<\/w:rPr>$/g, '') : '';
  if (ownXml && vanish) {
    const at = ownXml.search(/<w:(?:webHidden|color|spacing|w|kern|position|sz|szCs|highlight|u|effect|bdr|shd|vertAlign|rtl|em|lang)\b/);
    ownXml = at < 0 ? ownXml + vanish : ownXml.slice(0, at) + vanish + ownXml.slice(at);
  }
  const mark = own ? [...revs, ownXml].join('')
    : [...revs, font ? rFontsXml(font) : '', vanish, szXml(attrs?.fontSize), langXml(attrs?.lang, attrs?.langAsian)].join('');
  if (mark) out.push(`<w:rPr>${mark}</w:rPr>`);
  return out.join('');
}

// The paragraph mark's own run formatting (`markRun`), over the block's font attrs. A block
// without text takes its font from those attrs, as the editor draws it, the rest from markRun.
function markRunOf(attrs: TiptapNode['attrs'], node?: TiptapNode): TiptapNode['marks'] | null {
  const run = node && !node.content?.length ? emptyMarkRun(attrs?.markRun as MarkJson[] | null) : attrs?.markRun;
  return Array.isArray(run) && run.length ? run as TiptapNode['marks'] : null;
}

// The paragraph mark's own hidden flag, else hidden where all the text is, or Word would
// keep an empty line.
function hiddenMarkOf(node: TiptapNode): boolean | undefined {
  const attrs = node.attrs ?? {};
  if (typeof attrs.hiddenMark === 'boolean') return attrs.hiddenMark;
  return !!node.content?.length
    && node.content.every((c) => c.marks?.some((m) => m.type === 'textStyle' && m.attrs?.hidden === true)) ? true : undefined;
}

// A box block's w:pPr content, in CT_PPr order.
function txbxBlockPPr(node: TiptapNode, indentTwip: number, numPr: string): string {
  const attrs = node.attrs ?? {};
  const pPr: string[] = [];
  const style = styleOf(node);
  if (style !== DEFAULT_STYLE) pPr.push(`<w:pStyle w:val="${escapeXml(docxStyleId(style))}"/>`);
  // CT_PPr puts both right after the style; an explicit off overrides a heading's keep.
  if (typeof attrs.keepNext === 'boolean') pPr.push(attrs.keepNext ? '<w:keepNext/>' : '<w:keepNext w:val="0"/>');
  if (typeof attrs.keepLines === 'boolean') pPr.push(attrs.keepLines ? '<w:keepLines/>' : '<w:keepLines w:val="0"/>');
  const frame = framePrPayload(attrs.framePr);
  if (frame) pPr.push(framePrXml(frame));
  if (typeof attrs.widowControl === 'boolean') pPr.push(attrs.widowControl ? '<w:widowControl/>' : '<w:widowControl w:val="0"/>');
  pPr.push(numPr, txbxPPrXml({ ...attrs, hiddenMark: hiddenMarkOf(node) ?? null, markRun: markRunOf(attrs, node) }, indentTwip, blockPt(node), style, outlineLevelOf(node)));
  return placeParaRaw(pPr.join(''), blockRawPayload(attrs));
}

// One paragraph/heading of a text box. `numPr` makes it a list item of one of the
// numbering definitions minted for the box.
// A box's line of pictures only, some of them standing free of the line, as one in-line
// group of them all where the editor draws them: a box holds pictures only in its lines,
// and one by one the free ones would take room in the line and push the rest onto more.
function boxPictureRow(content: TiptapNode[]): TiptapNode[] {
  const free = (c: TiptapNode) => c.attrs?.wrap !== 'inline' && c.attrs?.wrap !== 'topBottom';
  // A group holds no embedded object: keeping it comes before the places (formatLosses.ts boxWrap).
  if (content.some((c) => oleObjectFor(c.attrs, 'docx'))) return content;
  if (content.length < 2 || !content.every((c) => c.type === 'image') || !content.some(free)) return content;
  const size = (c: TiptapNode, k: 'width' | 'height', d: number) => (typeof c.attrs?.[k] === 'number' && (c.attrs[k] as number) > 0 ? c.attrs[k] as number : d);
  const lineH = Math.max(0, ...content.filter((c) => !free(c)).map((c) => size(c, 'height', 150)));
  let x = 0;
  const placed = content.map((c) => {
    const w = size(c, 'width', 200), h = size(c, 'height', 150);
    if (!free(c)) { x += w; return { c, x: x - w, y: lineH - h, w, h }; }
    const cm = (v: unknown) => (typeof v === 'number' ? (v * EMU_PER_CM) / EMU_PER_PX : 0);
    return { c, x: cm(c.attrs?.wrapOffset), y: cm(c.attrs?.wrapOffsetY), w, h };
  });
  const x0 = Math.min(...placed.map((m) => m.x)), y0 = Math.min(...placed.map((m) => m.y));
  const width = Math.max(...placed.map((m) => m.x + m.w)) - x0, height = Math.max(...placed.map((m) => m.y + m.h)) - y0;
  const box = textBoxDocxDescriptor({ type: 'textBox', attrs: { width, height, wrap: 'inline' }, content: [] });
  box.group = placed.map((m) => ({ x: Math.round((m.x - x0) * EMU_PER_PX), y: Math.round((m.y - y0) * EMU_PER_PX), pic: m.c }));
  return [{ type: 'nestedBox', attrs: { box } }];
}

const txbxNumPr = (num: Numbering, reference: string, level: number) =>
  `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${TXBX_NUM}${num.config.findIndex((c) => c.reference === reference)}${TXBX_NUM}"/></w:numPr>`;
// A box's block that carries no number, or another level's, as `outlineItemOf` in the body.
function txbxHeadingNum(node: TiptapNode): string {
  const item = outlineItemOf(node, {});
  return item ? `<w:numPr><w:ilvl w:val="${item.level}"/><w:numId w:val="${outlineNumIds.get(item.reference) ?? 0}"/></w:numPr>` : item === false ? NO_NUMPR : '';
}
function txbxParagraphXml(node: TiptapNode, parts: TxbxParts, indentTwip = 0, numPr = '', lists: OpenLevel[] = []): string {
  node = heldAlignmentTabs(node, paraRawTabs(node.attrs?.docxParaRaw));
  const attrs = node.attrs ?? {};
  const format = attrs.revFormat as RevFormat | null | undefined, { was, sameList, unwritten } = formerLists(node, lists);
  if (!was?.length && !numPr && !lists.length) parts.num.leaveLists();
  const pPr = [txbxBlockPPr(node, indentTwip, numPr || txbxHeadingNum(node)) + (numPr && listedNumLevel(node))];
  if (format && !unwritten) {
    const item = !sameList && was!.length ? parts.num.oldItem(was!, lists, format.old!.edge === 'joined').numbering! : null;
    const oldNum = item ? txbxNumPr(parts.num, item.reference, item.level) : '';
    // CT_PPrBase: the earlier properties have no paragraph mark of their own.
    const before = { ...node, ...format.old } as TiptapNode;
    const old = txbxBlockPPr(before, sameList ? indentTwip : 0, (sameList ? numPr : oldNum) || txbxHeadingNum(before)).replace(/<w:rPr>.*<\/w:rPr>$/, '');
    pPr.push(`<w:pPrChange ${txbxRevAttrs(format)}><w:pPr>${old}</w:pPr></w:pPrChange>`);
  }
  const runProps = (marks: TiptapNode['marks'], rtl = false) => txbxRunPropsXml(marks, [attrs.lang, attrs.langAsian], attrs, rtl);
  // An in-line object's run carries the block's size, as in the body (`lineSize`).
  const lineRPr = szXml(attrs.fontSize) && `<w:rPr>${szXml(attrs.fontSize)}</w:rPr>`;
  const cuts = directionCuts(node.content, isRtl(attrs));
  let runs = '';
  // Comment ranges and bookmarks bracket consecutive runs sharing the mark, as
  // inlineToRuns does for the body; the reference run is what Word draws the bubble from.
  const openComments = new Set<number>();
  const commentsAt = (ids: number[]) => {
    for (const id of openComments) {
      if (ids.includes(id)) continue;
      runs += `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`;
      for (const r of docCommentReplies.get(id) ?? []) runs += `<w:r><w:commentReference w:id="${r}"/></w:r>`;
      openComments.delete(id);
    }
    for (const id of ids) {
      if (openComments.has(id)) continue;
      runs += `<w:commentRangeStart w:id="${id}"/>`;
      openComments.add(id);
    }
  };
  const ends: number[] = [];
  const closeBookmark = () => { for (const id of ends.splice(0)) runs += `<w:bookmarkEnd w:id="${id}"/>`; };
  const edgesAt = (child: TiptapNode) => {
    closeBookmark();
    for (const e of bookmarkEdgesOf(child)) {
      if (e.first) {
        const id = parts.nextBookmarkId();
        docBookmarkIds.set(e.span, id);
        runs += `<w:bookmarkStart w:id="${id}" w:name="${escapeXml(docxBookmarkName(e.name))}"/>`;
      }
      const id = docBookmarkIds.get(e.span);
      if (e.last && id != null) ends.push(id);
    }
  };
  // One w:hyperlink over neighbours in one link, as inlineToRuns writes it.
  let linked: { key: string; open: string; from: number } | null = null;
  const closeLink = () => {
    if (linked && linked.from < runs.length) runs = `${runs.slice(0, linked.from)}${linked.open}${runs.slice(linked.from)}</w:hyperlink>`;
    linked = null;
  };
  const content = boxPictureRow(node.content ?? []);
  let control = '';
  for (const [i, raw] of content.entries()) {
    const child = raw.type === 'docInfoField' ? docInfoAsForeign(raw, 'docx') as typeof raw
      : raw.type === 'mergeField' ? mergeFieldAsForeign(raw, 'docx') as typeof raw
      : isUserField(raw.type) ? userFieldAsForeign(raw, 'docx', exportVariables) as typeof raw | null : raw;
    if (!child) continue;
    const link = linkOf(child), key = linkKeyOf(child);
    if (linked && linked.key !== key) closeLink();
    commentsAt(commentIdsOf(child));
    edgesAt(child);
    if (controlMark(child) !== control) runs += fromMarker(control = controlMark(child));
    if (link && !linked) {
      const rid = link.startsWith('#') ? '' : parts.nextRid();
      if (rid) parts.links.push({ rid, href: link });
      linked = { key, from: runs.length, open: `<w:hyperlink ${rid ? `r:id="${rid}"` : `w:anchor="${escapeXml(docxBookmarkName(link.slice(1)))}"`}${docxLinkAttrs(child.marks)}>` };
    }
    const atom = atomRevisionMarks(child);
    if (atom) runs += `<w:r><w:t>${atom[0]}</w:t></w:r>`;
    if (child.type === 'image') {
      // A box holds pictures only in its lines, so a band's picture takes a line of its own.
      const band = child.attrs?.wrap === 'topBottom';
      const drawing = txbxImageXml(child, parts);
      if (drawing) runs += `${band && i > 0 ? '<w:r><w:br/></w:r>' : ''}<w:r>${lineRPr}${drawing}</w:r>${band && i < content.length - 1 ? '<w:r><w:br/></w:r>' : ''}`;
    } else if (child.type === 'nestedBox') {
      // A box in a box nests its drawing in the outer one's text, as LibreOffice writes it.
      const box = child.attrs!.box as TextBoxDocx;
      runs += `<w:r>${box.wrap === 'inline' ? lineRPr : ''}${textBoxDrawingXml(box, docTextBoxes.push(box) - 1, parts)}</w:r>`;
    } else if (child.type === 'sequenceField') {
      // A caption inside a frame keeps its running number as a field, like any other.
      const { instr, text, chapter } = sequenceFieldParts(child);
      if (chapter) {
        runs += styledFieldXml(chapter.instr, chapter.text, runProps(child.marks));
        if (chapter.sep) runs += `<w:r>${runProps(child.marks)}<w:t xml:space="preserve">${escapeXml(chapter.sep)}</w:t></w:r>`;
      }
      runs += styledFieldXml(instr, text, runProps(child.marks));
    } else if (child.type === 'foreignField') {
      const text = String(child.attrs?.text ?? '');
      const code = child.attrs?.format === 'docx' ? String(child.attrs?.code ?? '') : '';
      const run = `<w:r>${runProps(child.marks)}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
      runs += code && !text && !code.includes(NEST_OPEN) ? markerFieldXml(code, runProps(child.marks)) : code ? styledFieldXml(lockInstr(code, child.attrs?.locked), text, runProps(child.marks)) : run;
    } else if (child.type === 'crossRef') {
      runs += styledFieldXml(lockInstr(crossRefInstr(child.attrs), child.attrs?.locked), String(child.attrs?.text ?? ''), runProps(child.marks));
    } else if (child.type === 'indexEntry') {
      const instr = xeInstr(child.attrs);
      if (instr) runs += markerFieldXml(instr);
    } else if (child.type === 'bibliographyEntry') {
      // Same CITATION field as the body; the source record joins docSources, which
      // applyBibliographyDocx (running after the boxes are packed) writes out.
      const identifier = String(child.attrs?.identifier ?? '').trim();
      if (identifier) {
        addDocSource({ identifier, type: String(child.attrs?.type ?? 'misc'), fields: (child.attrs?.fields ?? {}) as Record<string, string> });
        const shown = String(child.attrs?.text || citationText(identifier));
        runs += styledFieldXml(`CITATION "${docxTag(identifier)}"`, shown, runProps(child.marks));
      }
    } else if (child.type === 'dateTimeField') {
      const { fixed, instr, text } = dateTimeFieldParts(child);
      runs += styledFieldXml(lockInstr(instr, fixed), text, runProps(child.marks));
    } else if (child.type === 'pageNumber' || child.type === 'pageCount' || child.type === 'chapterField') {
      // A header's page fields, the same fields the zone's own runs carry.
      const parts = child.type === 'chapterField' ? chapterFieldParts(child)
        : [{ instr: pageFieldInstr(child.type, child.attrs?.format), text: pageFieldNumber(1, asPageFieldFormat(child.attrs?.format) ?? '1') }];
      for (const { instr, text } of parts) {
        runs += instr === ' ' ? `<w:r>${runProps(child.marks)}<w:t xml:space="preserve"> </w:t></w:r>` : styledFieldXml(instr, text, runProps(child.marks));
      }
    } else if (child.type === 'formula') {
      // A sentinel run, resolved by applyFormulasDocx — it runs after the boxes are packed.
      const latex = typeof child.attrs?.latex === 'string' ? child.attrs.latex : '';
      if (latex) {
        docFormulas.push({ latex, display: child.attrs?.display === true, align: child.attrs?.align,
          size: halfPoints(child.marks, typeof attrs.fontSize === 'string' ? { fontSizePt: parseFloat(attrs.fontSize) } : {}) });
        runs += `<w:r><w:t xml:space="preserve">${MTH}${docFormulas.length - 1}${MTH}</w:t></w:r>`;
      }
    } else if (child.type === 'ruby') {
      docRubies.push({ base: String(child.attrs?.base ?? ''), text: String(child.attrs?.text ?? '') });
      runs += `<w:r>${runProps(child.marks)}<w:t xml:space="preserve">${RBY}${docRubies.length - 1}${RBY}</w:t></w:r>`;
    } else if (child.type === 'placeholderField') {
      docPlaceholders.push(String(child.attrs?.text ?? ''));
      runs += `<w:r>${runProps(child.marks)}<w:t xml:space="preserve">${PLH}${docPlaceholders.length - 1}${PLH}</w:t></w:r>`;
    } else if (child.type === 'contentControl') {
      docControls.push(child.attrs as unknown as ContentControlAttrs);
      runs += `<w:r>${runProps(child.marks)}<w:t xml:space="preserve">${CCT}${docControls.length - 1}${CCT}</w:t></w:r>`;
    } else if (child.type === 'text' && child.text) {
      // A recorded revision wraps the run; a deletion's text sits in w:delText.
      const rev = revisionOf(child);
      const tag = rev?.kind === 'deletion' ? 'w:delText' : 'w:t';
      let run = '';
      for (const cut of cuts.get(child) ?? [{ text: child.text, rtl: false }]) {
        let inner = '';
        for (const piece of markedPieces(cut.text, symbolOf(child.marks))) {
          if (piece.symbol) { inner += `<w:sym w:font="${escapeXml(piece.symbol.font)}" w:char="${escapeXml(piece.symbol.char)}"/>`; continue; }
          for (const p of tabPieces(piece.text)) {
            inner += p === '\t' ? '<w:tab/>' : typeof p === 'string' ? `<${tag} xml:space="preserve">${escapeXml(p)}</${tag}>`
              : `<w:ptab w:relativeTo="${p.relativeTo}" w:alignment="${p.alignment}" w:leader="${p.leader}"/>`;
          }
        }
        const one = `<w:r>${runProps(child.marks, cut.rtl)}${inner}</w:r>`;
        run += rev ? wrapRevisionXml(one, rev, stackedOf(child)) : one;
      }
      runs += run;
    } else if (child.type === 'hardBreak') {
      const rev = revisionOf(child);
      const run = `<w:r>${runProps(child.marks)}<w:br${clearOf(child) ? ` w:type="textWrapping" w:clear="${clearOf(child)}"` : ''}/></w:r>`;
      runs += rev ? wrapRevisionXml(run, rev, stackedOf(child)) : run;
    }
    if (atom) runs += `<w:r><w:t>${atom[1]}</w:t></w:r>`;
  }
  closeLink();
  closeBookmark();
  commentsAt([]);
  return `<w:p>${pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''}${runs}${heldMarker(attrs.docxSdt)}</w:p>`;
}

// One <w:lvl> of a box's numbering definition, as the package writes the body's.
function txbxLevelXml(level: ILevelsOptions, docx: unknown): string {
  const run = (level.style?.run ?? {}) as Writable<IRunStylePropertiesOptions>;
  const font = typeof run.font === 'string' ? run.font : null;
  const { left, hanging, firstLine } = level.style?.paragraph?.indent ?? {};
  const rPr = (font ? rFontsXml({ ascii: font, eastAsia: font, hAnsi: font, cs: font }) : '')
    + (run.bold != null ? `<w:b${run.bold ? '' : ' w:val="0"'}/>` : '') + (run.italics ? '<w:i/>' : '')
    + (run.color ? `<w:color w:val="${run.color}"/>` : '') + (run.size ? `<w:sz w:val="${run.size}"/>` : '');
  return withCarriedLevel(
    `<w:lvl w:ilvl="${level.level}"><w:start w:val="${level.start ?? 1}"/><w:numFmt w:val="${level.format}"/>` +
    `${level.isLegalNumberingStyle ? '<w:isLgl/>' : ''}${level.suffix ? `<w:suff w:val="${level.suffix}"/>` : ''}` +
    `<w:lvlText w:val="${escapeXml(level.text ?? '')}"/><w:lvlJc w:val="${level.alignment}"/>` +
    `<w:pPr><w:ind w:left="${left}"${firstLine != null ? ` w:firstLine="${firstLine}"` : ` w:hanging="${hanging}"`}/></w:pPr>` +
    `${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}</w:lvl>`,
    docx, level.level);
}

// A list inside a box, as a real Word list: the boxes' own registry holds its levels, as
// the body's does (listToParagraphs), only written straight to XML.
function txbxListXml(
  node: TiptapNode, depth: number, parts: TxbxParts, reference: string, aboveCm = 0,
  cycle: OrderedCycle = ROOT_ORDERED_CYCLE, style: ListStyleDef | null = null, above: OpenLevel[] = [],
): string {
  const eff = effectiveListLevel(node.attrs ?? {}, node.type === 'orderedList', style, depth + 1);
  const indentCm = aboveCm + eff.indent;
  parts.num.ensureLevel(reference, depth, node, indentCm, cycle, style);
  const cChild = childCycle(cycle, eff.listStyleType, eff.kind === 'number');
  const open = [...above, { type: node.type, attrs: node.attrs ?? {}, reference }], numPr = txbxNumPr(parts.num, reference, depth);
  const own = parts.num.itemIndent(reference, depth, node, indentCm, style)
    && { indent: (depth + 1) * LIST_LEFT_STEP_CM + indentCm, indentFirst: -(eff.hanging ?? LIST_HANGING_CM) };
  let out = '';
  for (const item of node.content ?? []) {
    if (item.type !== 'listItem') continue;
    let numbered = false, lists = 0;
    for (const child of item.content ?? []) {
      if (child.type === 'bulletList' || child.type === 'orderedList') {
        const sub = child.attrs?.start != null && !statesStart(node, item, child) ? { ...child, attrs: { ...child.attrs, start: null } } : child;
        const ref = parts.num.forkFor(reference, depth + 1, sub, cChild, style, lists++ > 0 && child.type === 'orderedList', indentCm);
        out += txbxListXml(sub, depth + 1, parts, ref, indentCm, cChild, style, open);
      } else if (child.type === 'paragraph' || child.type === 'heading') {
        // A further paragraph stands at the item's text, unnumbered, as in the body.
        out += numbered ? txbxParagraphXml(child, parts, cmToTwip((depth + 1) * LIST_LEFT_STEP_CM + indentCm), TXBX_FURTHER, open)
          : txbxParagraphXml(own ? { ...child, attrs: { ...child.attrs, ...own } } : child, parts, 0, numPr, open);
        numbered = true;
      }
    }
  }
  return out;
}

function txbxContentXml(blocks: TiptapNode[], parts: TxbxParts): string {
  let out = '';
  for (const b of blocks) {
    if (b.type === 'paragraph' || b.type === 'heading') out += txbxParagraphXml(b, parts);
    else if (b.type === 'bulletList' || b.type === 'orderedList') for (const part of splitOpening(b)) {
      const style = listStyleOf(b);
      const former = typeof part.attrs?.start === 'number' ? null : parts.num.formerOf(part);
      const reference = former?.reference ?? (style && !listStyleOverridden(b) ? parts.num.styleStartRef(style, openStarts(part, style)) : parts.num.newReference());
      parts.num.enterList(part, { reference, instance: 0 });
      out += txbxListXml(part, 0, parts, reference, 0, ROOT_ORDERED_CYCLE, style);
    }
    else if (b.type === 'boxTable') out += parts.tables.get(Number(b.attrs?.index)) ?? '';
  }
  // A table may not end the box, as it may not end a cell.
  return !out || blocks[blocks.length - 1]?.type === 'boxTable' ? `${out}<w:p/>` : out;
}

// The full <w:drawing> for one text box. Namespaces are declared inline on the
// wp/a/wps elements so the output never depends on what the library declares on
// the document root.
function textBoxDrawingXml(box: TextBoxDocx, index: number, parts: TxbxParts): string {
  const cx = Math.round(box.widthPx * EMU_PER_PX);
  const cy = Math.round(box.heightPx * EMU_PER_PX);
  const graphic =
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` + (box.smartArt
      ? `<a:graphicData uri="${DOCX_DIAGRAM_URI}">${parts.diagram(box.smartArt)}</a:graphicData></a:graphic>`
      : box.group
      ? `<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup">${groupXml(box, index, parts)}</a:graphicData></a:graphic>`
      : `<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wspXml(box, parts)}</a:graphicData></a:graphic>`);
  const xml = anchoredDrawingXml(box, index, parts, cx, cy, graphic);
  return box.kept?.frame(xml) ?? xml;
}

// A group's wpg:wgp: its child space is its own extent, so each member's a:off is its EMU
// offset from the group's corner; a shape is a wps:wsp, a picture a pic:pic.
function groupXml(box: TextBoxDocx, index: number, parts: TxbxParts): string {
  const cx = Math.round(box.widthPx * EMU_PER_PX);
  const cy = Math.round(box.heightPx * EMU_PER_PX);
  const members = (box.group ?? []).map((m, i) => {
    const id = (index + 1) * 100 + i + 1;
    if (m.box) {
      const xml = wspXml(m.box, parts, m.x, m.y).replace('<wps:cNvSpPr', `<wps:cNvPr id="${id}" name="Shape ${id}"/><wps:cNvSpPr`);
      return m.box.kept?.named(xml) ?? xml;
    }
    return groupPicXml(m.pic!, parts, id, m.x, m.y);
  }).join('');
  return `<wpg:wgp xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:cNvGrpSpPr/><wpg:grpSpPr>`
    + `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/><a:chOff x="0" y="0"/><a:chExt cx="${cx}" cy="${cy}"/></a:xfrm>`
    + `</wpg:grpSpPr>${members}</wpg:wgp>`;
}

// A picture in a group, its part's own media relationship minted as a box's picture's is.
function groupPicXml(node: TiptapNode, parts: TxbxParts, id: number, x: number, y: number): string {
  // A chart is a graphic frame of its own.
  const chart = chartObjectFor(node.attrs, 'docx', asEmbeddedObject(node.attrs?.object));
  if (chart) {
    const a = node.attrs ?? {};
    const ext = (v: unknown, d: number) => Math.round((typeof v === 'number' && v > 0 ? v : d) * EMU_PER_PX);
    return `<wpg:graphicFrame><wpg:cNvPr id="${id}" name="Chart ${id}" descr="${escapeXml(typeof a.alt === 'string' ? a.alt : '')}"/><wpg:cNvFrPr/><wpg:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${ext(a.width, 200)}" cy="${ext(a.height, 150)}"/></wpg:xfrm>`
      + `<a:graphic>${chartGraphicXml(chart)}</a:graphic></wpg:graphicFrame>`;
  }
  const blip = blipAttrs(node.attrs, parts);
  if (!blip) return '';
  const a = node.attrs ?? {};
  const cx = Math.round((typeof a.width === 'number' && a.width > 0 ? a.width : 200) * EMU_PER_PX);
  const cy = Math.round((typeof a.height === 'number' && a.height > 0 ? a.height : 150) * EMU_PER_PX);
  const mode = colorModeOf(a.colorMode);
  const look = pictureLookXml(pictureLookOf(a), mode);
  const alt = escapeXml(typeof a.alt === 'string' ? a.alt : '');
  const xml = `<pic:pic xmlns:pic="${PIC_NS}"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}" descr="${alt}"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip${blip} xmlns:r="${R_NS}">${BLIP_EFFECT[mode!] ?? ''}${look.blip}</a:blip>${srcRectXml(cropOf(a.crop))}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm${typeof a.rotation === 'number' && a.rotation ? ` rot="${Math.round(a.rotation * 60000)}"` : ''}${a.flipH ? ' flipH="1"' : ''}${a.flipV ? ' flipV="1"' : ''}>`
    + `<a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${look.sp}</pic:spPr></pic:pic>`;
  return DrawingWriter.of('image', a, docRawParts)?.picture(xml) ?? xml;
}

// One shape's wps:wsp, at `x`/`y` EMU in a group's child space (0 on its own).
function wspXml(box: TextBoxDocx, parts: TxbxParts, x = 0, y = 0): string {
  const cx = Math.round(box.widthPx * EMU_PER_PX);
  const cy = Math.round(box.heightPx * EMU_PER_PX);
  const rot = box.rotationDeg ? ` rot="${Math.round(box.rotationDeg * 60000)}"` : '';
  // DrawingML's gradient angle runs clockwise from left-to-right.
  const alpha = box.fillOpacity != null ? `<a:alpha val="${Math.round(box.fillOpacity * 100000)}"/>` : '';
  const fill = box.fill && box.gradient
    ? `<a:gradFill rotWithShape="1"><a:gsLst>${box.gradient.stops.map((st) => `<a:gs pos="${Math.round(st.pos * 100000)}"><a:srgbClr val="${hexColor(st.color) ?? 'FFFFFF'}">${alpha}</a:srgbClr></a:gs>`).join('')}</a:gsLst>`
      + `<a:lin ang="${Math.round(foldAngle(box.gradient.angle - 90) * 60000)}" scaled="0"/></a:gradFill>`
    : box.fill
    ? `<a:solidFill><a:srgbClr val="${hexColor(box.fill) ?? 'FFFFFF'}">${alpha}</a:srgbClr></a:solidFill>`
    : '<a:noFill/>';
  // A line is only its stroke, and its heads ride the same <a:ln> (an outline's too).
  const line = SHAPES[box.shapeKind].line;
  const heads = boxHeads(box.shapeKind, box.arrowHeads, box.shapePath);
  const ends = (heads.start ? '<a:headEnd type="triangle"/>' : '') + (heads.end ? '<a:tailEnd type="triangle"/>' : '');
  const ln = box.stroke
    ? `<a:ln w="${Math.round(box.strokeWidthPt * EMU_PER_PT)}"><a:solidFill><a:srgbClr val="${hexColor(box.stroke) ?? '000000'}"/></a:solidFill>${box.strokeDash ? `<a:prstDash val="${PRST_DASH[box.strokeDash]}"/>` : ''}${ends}</a:ln>`
    : '<a:ln><a:noFill/></a:ln>';
  // The shadow's offset as a distance and a direction, clockwise from the x axis.
  const { kept } = box;
  const effects = kept?.effects(effectsXml(box.shadow)) ?? effectsXml(box.shadow);
  const inset = Math.round(box.inset.side * EMU_PER_CM);
  const insetT = Math.round(box.inset.top * EMU_PER_CM);
  const insetB = Math.round(box.inset.bottom * EMU_PER_CM);
  // A freeform is its own outline: custGeom over the same 0…100 box, in the shape's
  // own EMU extent so the path needs no second scale. A preset is only its name.
  const preset = box.shapePreset;
  const area = box.shapeTextArea;
  const rect = area ? `<a:rect l="${Math.round((area[0] * cx) / 100)}" t="${Math.round((area[1] * cy) / 100)}"`
    + ` r="${Math.round((area[2] * cx) / 100)}" b="${Math.round((area[3] * cy) / 100)}"/>` : '';
  // The adjust values under which the preset is the outline the editor draws at this size.
  const adjust = Object.entries(shapeAdjust(box.shapeKind, cx, cy)).map(([n, v]) => `<a:gd name="${n}" fmla="val ${v}"/>`).join('');
  const geom = preset
    ? `<a:prstGeom prst="${preset.name}"><a:avLst>${Object.entries(preset.adj)
      .map(([n, v]) => `<a:gd name="${escapeXml(n)}" fmla="val ${Math.round(v)}"/>`).join('')}</a:avLst></a:prstGeom>`
    : box.shapePath
    ? `<a:custGeom><a:avLst/>${rect}<a:pathLst>${drawingMlPath(box.shapePath, cx, cy)}</a:pathLst></a:custGeom>`
    : `<a:prstGeom prst="${SHAPES[box.shapeKind].prst}">${adjust ? `<a:avLst>${adjust}</a:avLst>` : '<a:avLst/>'}</a:prstGeom>`;
  // Word draws the `line` preset down the frame's diagonal and flips it to reach the
  // other one; a line carries no fill and no text body.
  const flip = ((line && box.flipH) || preset?.flipH ? ' flipH="1"' : '') + ((line && box.flipV) || preset?.flipV ? ' flipV="1"' : '');
  // A shape without text (holdsNoText) has no text body. Only a plain box with text is a
  // text box (txBox); a shape with text keeps it in its own body.
  const text = !line && !holdsNoText(box.content);
  const body = text ? `<wps:txbx><w:txbxContent>${txbxContentXml(box.content, parts)}</w:txbxContent></wps:txbx>` : '';
  const plainBox = box.shapeKind === 'textbox' && !box.shapePath && !preset;
  const wsp =
    `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:cNvSpPr${text && plainBox ? ' txBox="1"' : ''}/>` +
    `<wps:spPr><a:xfrm${rot}${flip}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `${geom}${line ? '<a:noFill/>' : kept?.fill(fill) ?? fill}${kept?.line(ln) ?? ln}${effects}</wps:spPr>` +
    (kept?.style(body) ?? '') + body;
  const bodyPr =
    `<wps:bodyPr rot="0" vert="${box.textVertical === 'up' ? 'vert270' : box.textVertical ? 'vert' : 'horz'}" wrap="square"` +
    ` lIns="${inset}" tIns="${insetT}" rIns="${inset}" bIns="${insetB}" anchor="${box.textVAlign === 'middle' ? 'ctr' : box.textVAlign === 'bottom' ? 'b' : 't'}"${box.textWarp ? ' fromWordArt="1"' : ''}>` +
    `${box.textWarp ? `<a:prstTxWarp prst="${box.textWarp}"><a:avLst/></a:prstTxWarp>` : ''}${box.grows ? '<a:spAutoFit/>' : '<a:noAutofit/>'}</wps:bodyPr>`;
  return `${wsp}${kept?.body(bodyPr) ?? bodyPr}</wps:wsp>`;
}

// A turned frame in the line takes its turned bounding box, as in the editor: Word (and
// LibreOffice's import) reserve the extent plus effectExtent, measured from the extent
// turned a quarter where the angle lies nearer 90° or 270° (both write it so, probed).
function rotatedEffectExtent(cx: number, cy: number, deg: number): string {
  if (!deg) return '';
  const rad = (deg * Math.PI) / 180;
  const bw = Math.abs(cx * Math.cos(rad)) + Math.abs(cy * Math.sin(rad));
  const bh = Math.abs(cx * Math.sin(rad)) + Math.abs(cy * Math.cos(rad));
  const quarter = (((deg % 180) + 180) % 180) >= 45 && (((deg % 180) + 180) % 180) < 135;
  const [w, h] = quarter ? [cy, cx] : [cx, cy];
  const ex = Math.max(0, Math.round((bw - w) / 2));
  const ey = Math.max(0, Math.round((bh - h) / 2));
  return ex || ey ? `<wp:effectExtent l="${ex}" t="${ey}" r="${ex}" b="${ey}"/>` : '';
}

// The drawing placing `graphic` as `box` says: in the line, or anchored with its wrap.
function anchoredDrawingXml(box: TextBoxDocx, index: number, parts: TxbxParts, cx: number, cy: number, graphic: string): string {
  let link = '';
  if (box.href) {
    const rid = parts.nextRid();
    parts.links.push({ rid, href: box.href });
    link = hlinkClick(rid);
  }
  const docPr = `<wp:docPr id="${9001 + index}" name="${box.group ? 'Group' : 'TextBox'}${index + 1}"${box.alt ? ` descr="${escapeXml(box.alt)}"` : ''}${link ? `>${link}</wp:docPr>` : '/>'}`;
  const extent = `<wp:extent cx="${cx}" cy="${cy}"/>`;
  if (box.wrap === 'inline') {
    const effect = rotatedEffectExtent(cx, cy, box.rotationDeg);
    return `<w:drawing><wp:inline ${WP_NS} distT="0" distB="0" distL="0" distR="0">${extent}${effect}${docPr}${graphic}</wp:inline></w:drawing>`;
  }
  // wrapText names the side TEXT flows on (inverse of the box side), like ODT.
  const wrapEl = box.wrap === 'through' ? '<wp:wrapNone/>'
    : box.wrap === 'topBottom' ? '<wp:wrapTopAndBottom/>'
    : `<wp:wrapSquare wrapText="${box.textSide ? (box.textSide === 'largest' ? 'largest' : 'bothSides') : box.wrap === 'right' ? 'left' : 'right'}"/>`;
  // A side wrap names the side itself; a box spanning the column — banded or behind the
  // text — has a place across it to choose, and a figure usually sits in the middle.
  const align = box.wrap === 'right' ? 'right'
    : box.wrap === 'topBottom' || box.wrap === 'through' ? box.alignH ?? 'left' : 'left';
  const emu = (cm: number) => Math.round(cm * 360000);
  const { words } = box;
  // The x rides topBottom too: it moves the frame within its full-width band.
  const posH = box.offsetCm != null
    ? `<wp:posOffset>${emu(box.offsetCm)}</wp:posOffset>`
    : `<wp:align>${align}</wp:align>`;
  return (
    `<w:drawing><wp:anchor ${WP_NS} distT="${emu(box.dist?.top ?? 0)}" distB="${emu(box.dist?.bottom ?? 0)}" distL="${emu(box.dist?.left ?? 0)}" distR="${emu(box.dist?.right ?? 0)}"` +
    ` simplePos="0" relativeHeight="${box.zIndex}" behindDoc="${box.wrap === 'through' && !box.inFront ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="${box.wrap === 'topBottom' ? 0 : 1}">` +
    `<wp:simplePos x="0" y="0"/>` +
    (words.h ? `<wp:positionH relativeFrom="${words.h[0]}"><wp:align>${words.h[1]}</wp:align></wp:positionH>`
      : words.x ? `<wp:positionH relativeFrom="${words.x.from}"><wp:posOffset>${emu(words.x.cm)}</wp:posOffset></wp:positionH>`
      : `<wp:positionH relativeFrom="${box.fromCarrier ? 'character' : box.fromColumn ? 'column' : 'margin'}">${posH}</wp:positionH>`) +
    (words.v ? `<wp:positionV relativeFrom="${words.v[0]}"><wp:align>${words.v[1]}</wp:align></wp:positionV>`
      : box.fromCarrier ? `<wp:positionV relativeFrom="line"><wp:posOffset>${emu(box.offsetYCm ?? 0)}</wp:posOffset></wp:positionV>`
      : box.fromPage || box.fromBody
      ? `<wp:positionV relativeFrom="${box.fromPage ? 'page' : 'margin'}"><wp:posOffset>${Math.round((box.offsetYCm ?? 0) * 360000)}</wp:posOffset></wp:positionV>`
      : `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${paraOffsetEmu(box.offsetYCm ?? 0)}</wp:posOffset></wp:positionV>`) +
    `${extent}${wrapEl}${docPr}${graphic}</wp:anchor></w:drawing>`
  );
}

// The highest number already used by `attr` in `xml`, so a part we add gets a free one.
function maxIdIn(xml: string, attr: RegExp): number {
  let max = 0;
  for (const m of xml.matchAll(attr)) max = Math.max(max, parseInt(m[1], 10) || 0);
  return max;
}

// The parts a run can land in: a note's text and a header or footer are parts of their
// own, so a sentinel pass that only rewrote document.xml would leave it standing there.
const textParts = (files: Record<string, Uint8Array>): string[] =>
  Object.keys(files).filter((p) => /^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(p));
const relsOf = (part: string) => part.replace(/^word\/(.*)$/, 'word/_rels/$1.rels');
const EMPTY_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
// A part's relationships, opened for appending: the package writes an empty list self-closed,
// where a `</Relationships>` replace finds nothing and the new relationship is lost.
const openRels = (rels: string | null | undefined) => (rels ? rels.replace(/<Relationships\b([^>]*?)\s*\/>/, '<Relationships$1></Relationships>') : EMPTY_RELS);

// A frame's link (a picture's or a box's link mark), as a frame carries one: DrawingML's
// a:hlinkClick names an external target only, so a link to a bookmark stays out.
function frameLink(node: TiptapNode): string | null {
  const href = node.marks?.find((m) => m.type === 'link')?.attrs?.href;
  return typeof href === 'string' && href && !href.startsWith('#') ? href : null;
}
const hlinkClick = (rid: string) => `<a:hlinkClick xmlns:a="${A_NS}" r:id="${rid}"/>`;

// A drawing holding no other: a picture in a table of a text box is its own, not the box's.
const DRAWING = /<w:drawing>(?:(?!<w:drawing>)[\s\S])*?<\/w:drawing>/g;

// Post-pack pass: a picture whose name carries a crop gets it as its a:srcRect, a colour
// mode as its blip's effect, a link as its docPr's a:hlinkClick, and the name loses the marks.
// A turned picture in the line gets the effectExtent of its turned bounding box.
function applyPictureMarksDocx(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  let hit = false;
  const cropMark = new RegExp(`${CROP}([\\d.,e-]+)${CROP}`);
  const colorMark = new RegExp(`${COLOR}([a-z]+)${COLOR}`);
  const lookMark = new RegExp(`${LOOK}([A-Za-z0-9+/=]+)${LOOK}`);
  const hrefMark = new RegExp(`${HREF}([A-Za-z0-9+/=]+)${HREF}`);
  for (const part of textParts(files)) {
    const xml = strFromU8(files[part]);
    if (!xml.includes(CROP) && !xml.includes(COLOR) && !xml.includes(LOOK) && !xml.includes(HREF) && !xml.includes(RAW) && !xml.includes('<a:xfrm rot=')) continue;
    hit = true;
    const relsPath = relsOf(part);
    const rels = openRels(files[relsPath] && strFromU8(files[relsPath]));
    let nextRid = maxIdIn(rels, /Id="rId(\d+)"/g);
    const links: string[] = [];
    files[part] = strToU8(xml.replace(DRAWING, (d) => {
      const rot = /^<w:drawing>\s*<wp:inline\b[\s\S]*?<wp:extent cx="(\d+)" cy="(\d+)"\/>[\s\S]*?<pic:spPr\b[^>]*><a:xfrm rot="(-?\d+)"/.exec(d);
      const turned = rot && rotatedEffectExtent(Number(rot[1]), Number(rot[2]), Number(rot[3]) / 60000);
      if (turned) d = d.replace(/<wp:effectExtent\b[^>]*\/>/, turned);
      const h = hrefMark.exec(d);
      if (h) {
        const rid = `rId${++nextRid}`;
        links.push(`<Relationship Id="${rid}" Type="${R_NS}/hyperlink" Target="${escapeXml(unb64(h[1]))}" TargetMode="External"/>`);
        d = d.replace(/<wp:docPr\b([^>]*?)\/>/, `<wp:docPr$1>${hlinkClick(rid)}</wp:docPr>`)
          .replace(/<wp:docPr\b([^>]*?[^/])>(?!<a:hlinkClick)/, `<wp:docPr$1>${hlinkClick(rid)}`);
      }
      const c = cropMark.exec(d);
      const mode = colorModeOf(colorMark.exec(d)?.[1]);
      if (c) {
        const [l, t, r, b] = c[1].split(',').map(Number);
        d = d.replace('<a:srcRect/>', srcRectXml(cropOf({ l, t, r, b })));
      }
      if (mode) d = d.replace(/<a:blip\b([^>]*?)\/>/, `<a:blip$1>${BLIP_EFFECT[mode]}</a:blip>`);
      const l = lookMark.exec(d);
      let look: Record<string, unknown> | null = null;
      try { look = l ? JSON.parse(unb64(l[1])) : null; } catch { /* a name typed to look like one */ }
      const x = pictureLookXml(look, mode);
      if (x.blip) d = d.replace(/<a:blip\b([^>]*?)\/>/, '<a:blip$1></a:blip>').replace('</a:blip>', `${x.blip}</a:blip>`);
      if (x.sp) d = d.replace('</pic:spPr>', `${x.sp}</pic:spPr>`);
      const own = new RegExp(`${RAW}(\\d+)${RAW}`).exec(d);
      if (own) {
        d = d.replace(new RegExp(`${RAW}\\d+${RAW}`, 'g'), '');
        const kept = DrawingWriter.of('image', docRaw[Number(own[1])], docRawParts);
        if (kept) d = kept.frame(kept.picture(d));
      }
      return d.replace(new RegExp(`${CROP}[\\d.,e-]+${CROP}|${COLOR}[a-z]+${COLOR}|${LOOK}[A-Za-z0-9+/=]*${LOOK}|${HREF}[A-Za-z0-9+/=]*${HREF}`, 'g'), '');
    }));
    if (links.length) files[relsPath] = strToU8(rels.replace('</Relationships>', () => `${links.join('')}</Relationships>`));
  }
  if (!hit) return bytes;
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: a picture naming a kept chart becomes that chart, its parts written
// afresh and related from the part holding it; the picture stays in the package unused.
function applyChartsDocx(bytes: Uint8Array, charts: EmbeddedObject[]): Uint8Array {
  if (!charts.length) return bytes;
  const files = unzipSync(bytes);
  const mark = new RegExp(`${CHART}(\\d+)${CHART}`, 'g');
  for (const part of textParts(files)) {
    const xml = strFromU8(files[part]);
    if (!xml.includes(CHART)) continue;
    const relsPath = relsOf(part);
    const rels = openRels(files[relsPath] && strFromU8(files[relsPath]));
    let nextRid = maxIdIn(rels, /Id="rId(\d+)"/g);
    const added: string[] = [];
    const relate = (chart: EmbeddedObject) => {
      const rid = `rId${++nextRid}`;
      added.push(`<Relationship Id="${rid}" Type="${DOCX_CHART_REL}" Target="${escapeXml(writeDocxObject(files, chart).replace(/^word\//, ''))}"/>`);
      return rid;
    };
    // A chart in a group or a text box already is its graphic frame: only its reference is open.
    const grouped = xml.replace(new RegExp(`r:id="${CHART}(\\d+)${CHART}"`, 'g'), (_, i) => `r:id="${relate(charts[Number(i)])}"`);
    files[part] = strToU8(grouped.replace(DRAWING, (d) => {
      const i = new RegExp(`${CHART}(\\d+)${CHART}`).exec(d)?.[1];
      const chart = i != null ? charts[Number(i)] : undefined;
      d = d.replace(mark, '');
      if (!chart) return d;
      const rid = relate(chart);
      return d.replace(/<a:graphicData\b[^>]*>[\s\S]*<\/a:graphicData>/,
        `<a:graphicData uri="${DOCX_CHART_URI}"><c:chart xmlns:c="${DOCX_CHART_URI}" xmlns:r="${R_NS}" r:id="${rid}"/></a:graphicData>`)
        .replace(/<a:graphicFrameLocks\b[^>]*\/>/, '');
    }));
    if (added.length) files[relsPath] = strToU8(rels.replace('</Relationships>', `${added.join('')}</Relationships>`));
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: a picture naming a kept embedded object becomes a w:object holding both.
function applyObjectsDocx(bytes: Uint8Array): Uint8Array {
  if (!docOle.length) return bytes;
  const files = unzipSync(bytes);
  for (const part of textParts(files)) {
    const xml = strFromU8(files[part]);
    if (!xml.includes(OLE)) continue;
    const relsPath = relsOf(part);
    const out = applyOleObjects(files, xml, openRels(files[relsPath] && strFromU8(files[relsPath])), docOle, OLE);
    files[part] = strToU8(out.xml);
    files[relsPath] = strToU8(out.rels);
  }
  const zipped: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) zipped[path] = [data, { level: 6 }];
  return zipSync(zipped);
}

// Post-pack pass: a picture naming a kept file gets it as a media part of its own, one naming
// an address an external relationship, from the part holding it; the stand-in picture goes
// where nothing names it.
function applyKeptPicturesDocx(bytes: Uint8Array, kept: typeof docKept): Uint8Array {
  if (!kept.length) return bytes;
  const files = unzipSync(bytes);
  const mark = new RegExp(`${KEPT}(\\d+)${KEPT}`);
  const standIns = new Set<string>();
  for (const part of textParts(files)) {
    const xml = strFromU8(files[part]);
    if (!xml.includes(KEPT)) continue;
    const relsPath = relsOf(part);
    const rels = openRels(files[relsPath] && strFromU8(files[relsPath]));
    let nextRid = maxIdIn(rels, /Id="rId(\d+)"/g);
    const added: string[] = [];
    const replaced = new Set<string>();
    const out = xml.replace(DRAWING, (d) => {
      const i = mark.exec(d)?.[1];
      const own = i != null ? kept[Number(i)] : undefined;
      d = d.replace(new RegExp(`${KEPT}\\d+${KEPT}`, 'g'), '');
      if (!own) return d;
      const { pic, link, alone } = own;
      const names: string[] = [];
      if (pic) {
        const target = `media/kept${Number(i) + 1}.${pic.ext}`;
        files[`word/${target}`] = pic.bytes;
        added.push(`<Relationship Id="rId${++nextRid}" Type="${R_NS}/image" Target="${target}"/>`);
        names.push(`r:embed="rId${nextRid}"`);
      }
      if (link) {
        added.push(`<Relationship Id="rId${++nextRid}" Type="${R_NS}/image" Target="${escapeXml(link)}" TargetMode="External"/>`);
        names.push(`r:link="rId${nextRid}"`);
      }
      return d.replace(/(<a:blip\b[^>]*?)\br:embed="([^"]*)"/, (m, open: string, old: string) => {
        if (!pic && !alone) return `${m} ${names[0]}`;
        replaced.add(old);
        return open + names.join(' ');
      });
    });
    files[part] = strToU8(out);
    // The stand-in's relationship goes where nothing in the part names it any more.
    const pruned = rels.replace(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\/>/g, (r, id: string) => {
      if (!replaced.has(id) || out.includes(`"${id}"`)) return r;
      const t = /\bTarget="([^"]+)"/.exec(r)?.[1];
      if (t) standIns.add(`word/${t.replace(/^\/+/, '')}`);
      return '';
    });
    files[relsPath] = strToU8(pruned.replace('</Relationships>', () => `${added.join('')}</Relationships>`));
  }
  const named = Object.keys(files).filter((p) => p.endsWith('.rels')).map((p) => strFromU8(files[p])).join('');
  for (const p of standIns) if (!named.includes(`"media/${p.split('/').pop()}"`)) delete files[p];
  for (const { pic } of kept) if (pic) ensureImageType(files, pic.ext, pic.mime);
  const zipped: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) zipped[path] = [data, { level: 6 }];
  return zipSync(zipped);
}

// Post-pack pass: the media kept DrawingML names (utils/docxDrawing.ts), written once and
// related from each part naming it.
function applyRawPartsDocx(bytes: Uint8Array, pending: typeof docRawParts): Uint8Array {
  if (!pending.size) return bytes;
  const files = unzipSync(bytes);
  const paths = new Map<string, string>();
  for (const part of textParts(files)) {
    const relsPath = relsOf(part);
    const rels = openRels(files[relsPath] && strFromU8(files[relsPath]));
    let nextRid = maxIdIn(rels, /Id="rId(\d+)"/g);
    const added: string[] = [];
    const xml = strFromU8(files[part]);
    const out = relateDrawingParts(xml, pending, (p, key) => {
      let target = paths.get(key);
      if (!target) {
        const ext = /\.(\w{1,8})$/.exec(p.path)?.[1].toLowerCase() ?? 'bin';
        let n = paths.size + 1;
        while (files[`word/media/image${n}.${ext}`]) n++;
        paths.set(key, target = `media/image${n}.${ext}`);
        files[`word/${target}`] = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
        ensureImageType(files, ext, p.type);
      }
      added.push(`<Relationship Id="rId${++nextRid}" Type="${p.rel}" Target="${target}"/>`);
      return `rId${nextRid}`;
    });
    if (!added.length) continue;
    files[part] = strToU8(out);
    files[relsPath] = strToU8(rels.replace('</Relationships>', `${added.join('')}</Relationships>`));
  }
  const zipped: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) zipped[path] = [data, { level: 6 }];
  return zipSync(zipped);
}

// The body's staged box tables as another part holds them: every relationship id they
// name gets a copy of the body's relationship under an id of that part's own.
function rehomed(tables: Map<number, string>, bodyRels: string, nextRid: () => string, rels: string[]): Map<number, string> {
  const ids = new Map<string, string>();
  const swap = (xml: string) => xml.replace(/\b(r:(?:embed|id|link|pict))="([^"]+)"/g, (m, attr: string, id: string) => {
    if (!ids.has(id)) {
      const rel = new RegExp(`<Relationship\\b[^>]*\\bId="${id}"[^>]*/>`).exec(bodyRels)?.[0];
      if (!rel) return m;
      const fresh = nextRid();
      ids.set(id, fresh);
      rels.push(rel.replace(`Id="${id}"`, `Id="${fresh}"`));
    }
    return `${attr}="${ids.get(id)}"`;
  });
  return new Map([...tables].map(([i, xml]) => [i, swap(xml)]));
}

// Post-pack pass: swap each marker paragraph in a text part for its drawing.
// The tempered pattern keeps the match inside one paragraph. A box's pictures and
// lists need parts of their own — the pass holds the whole zip, so it appends the
// media entries, their relationships and the numbering definitions here.
function applyTextBoxesDocx(bytes: Uint8Array, boxes: TextBoxDocx[]): Uint8Array {
  if (!boxes.length) return bytes;
  const files = unzipSync(bytes);
  let nextBm = 8000;
  // Media and numbering are named package-wide; relationships are each part's own.
  const media: TxbxParts['media'] = [];
  const num = new Numbering();
  // The staged box tables leave the body. A box in a header or footer takes them too, each
  // relationship a picture or link in one names copied into that part's own (`rehomed`).
  const tables = new Map<number, string>();
  const bodyPath = 'word/document.xml';
  const bodyRels = files[relsOf(bodyPath)] ? strFromU8(files[relsOf(bodyPath)]) : '';
  if (files[bodyPath] && strFromU8(files[bodyPath]).includes(TBT)) {
    // An empty <w:p/> before the marker (a cell ending in a table) is a paragraph of its own.
    const para = (mark: string) => `<w:p\\b(?![^>]*/>)(?:(?!</w:p>)[\\s\\S])*?${TBT}${mark}${TBT}(?:(?!</w:p>)[\\s\\S])*?</w:p>`;
    files[bodyPath] = strToU8(strFromU8(files[bodyPath]).replace(new RegExp(`${para('S(\\d+)')}([\\s\\S]*?)${para('E\\1')}`, 'g'),
      (_m, i: string, inner: string) => { tables.set(Number(i), inner); return ''; }));
  }

  let drawn = 0;
  for (const part of textParts(files)) {
    let xml = strFromU8(files[part]);
    if (!xml.includes(TBX)) continue;
    const relsPath = relsOf(part);
    const rels = openRels(files[relsPath] && strFromU8(files[relsPath]));
    let nextRid = maxIdIn(rels, /Id="rId(\d+)"/g);
    const from = media.length;
    const diagramRels: string[] = [];
    const parts: TxbxParts = {
      media, num, links: [], nextPicture: () => ++drawn, nextRid: () => `rId${++nextRid}`, nextBookmarkId: () => ++nextBm,
      tables: part === bodyPath ? tables : rehomed(tables, bodyRels, () => `rId${++nextRid}`, diagramRels),
      diagram: (obj) => {
        const out = writeDocxDiagram(files, obj, part.slice(0, part.lastIndexOf('/') + 1), parts.nextRid);
        diagramRels.push(...out.rels);
        return out.relIds;
      },
    };

    // Only the marker run is rebuilt — the paragraph around it keeps its own properties
    // and whatever text stands beside the box. Tempered so a match can't span two runs, nor
    // start at the run of a box drawn in an earlier round.
    // A box in a table of a box comes in with that table, so the markers resolve in rounds.
    for (let prev = ''; prev !== xml;) {
      prev = xml;
      xml = xml.replace(
        new RegExp(`<w:r\\b[^>]*?>(?:(?!</?w:r[ >])[\\s\\S])*?${TBX}(\\d+)${TBX}(?:(?!</w:r>)[\\s\\S])*?</w:r>`, 'g'),
        (m, idx: string) => {
          const box = boxes[Number(idx)];
          return box ? `<w:r>${runPropsXmlOf(m)}${textBoxDrawingXml(box, Number(idx), parts)}</w:r>` : '';
        },
      );
    }
    files[part] = strToU8(xml);

    const added = media.slice(from);
    if (added.length || parts.links.length || diagramRels.length) {
      files[relsPath] = strToU8(rels.replace('</Relationships>', () => diagramRels.join('') + added.map((m) =>
        `<Relationship Id="${m.rid}" Type="${R_NS}/image" Target="media/${m.path.split('/').pop()}"/>`).join('') +
        parts.links.map((l) =>
          `<Relationship Id="${l.rid}" Type="${R_NS}/${l.picture ? 'image' : 'hyperlink'}" Target="${escapeXml(l.href)}" TargetMode="External"/>`).join('') +
        '</Relationships>'));
    }
  }
  for (const m of media) files[m.path] = m.bytes as Uint8Array<ArrayBuffer>;
  for (const m of media) ensureImageType(files, m.type, pictureTypeOf(m.type));

  const numPath = 'word/numbering.xml';
  const numXml = files[numPath] ? strFromU8(files[numPath]) : '';
  if (num.config.length && numXml) {
    // Both id spaces are the package's, so one free number above its highest serves
    // as the abstract id and the concrete one alike.
    const base = Math.max(maxIdIn(numXml, /w:abstractNumId="(\d+)"/g), maxIdIn(numXml, /w:numId="(\d+)"/g)) + 1;
    const own = num.config.map(({ reference, levels }, i) =>
      `<w:abstractNum w:abstractNumId="${base + i}"><w:multiLevelType w:val="hybridMultilevel"/>` +
      `${levels.map((l) => txbxLevelXml(l, num.carried.get(reference)?.[l.level])).join('')}</w:abstractNum>`);
    // A named style's abstract stands in the package already (`addStyle`).
    const named = num.config.map(({ reference }) => { const at = num.styleStarts.get(reference); return at && styleAbstractId(numXml, at.style); });
    const inBody = (reference: string) => reference.startsWith('num-style-');
    const abstracts = own.filter((_a, i) => named[i] == null && !inBody(num.config[i].reference) && !num.overrides.has(num.config[i].reference)).join('');
    const concretes = num.config.map(({ reference }, i) => {
      if (inBody(reference)) return '';
      const from = num.config.findIndex((c) => c.reference === num.overrides.get(reference));
      if (named[i] != null) return `<w:num w:numId="${base + i}">${styleStartXml(named[i]!, num.styleStarts.get(reference)!, own[i])}</w:num>`;
      return `<w:num w:numId="${base + i}"><w:abstractNumId w:val="${base + (from < 0 ? i : from)}"/>${from < 0 ? '' : levelOverrides(own[i], own[from])}</w:num>`;
    }).join('');
    // w:abstractNum must precede every w:num, so both go where the first w:num is.
    const at = numXml.indexOf('<w:num ');
    files[numPath] = strToU8(at < 0
      ? numXml.replace('</w:numbering>', `${abstracts}${concretes}</w:numbering>`)
      : numXml.slice(0, at) + abstracts + concretes + numXml.slice(at));
    for (const part of textParts(files)) {
      files[part] = strToU8(strFromU8(files[part]).replace(new RegExp(`${TXBX_NUM}(\\d+)${TXBX_NUM}`, 'g'), (_m, i: string) => String(base + Number(i))));
    }
  }

  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Link each named list style to its shared abstract numbering: the library cannot
// express w:styleLink, so the pass injects it and points the numbering style's
// placeholder w:numId at the first concrete num over that abstract.
function applyListStylesDocx(bytes: Uint8Array, links: { name: string; configIndex: number }[]): Uint8Array {
  if (!links.length) return bytes;
  const files = unzipSync(bytes);
  const numberingBytes = files['word/numbering.xml'];
  const stylesBytes = files['word/styles.xml'];
  if (!numberingBytes || !stylesBytes) return bytes;

  let numbering = strFromU8(numberingBytes);
  let stylesXml = strFromU8(stylesBytes);
  // Abstract definitions in document order: the library's own default bullet abstract
  // first, then one per config entry — configIndex + 1 is the style's.
  const abstracts = numbering.match(/<w:abstractNum [\s\S]*?<\/w:abstractNum>/g) ?? [];
  for (const { name, configIndex } of links) {
    const abstract = abstracts[configIndex + 1];
    const absId = abstract && /w:abstractNumId="(\d+)"/.exec(abstract)?.[1];
    if (absId == null) continue;
    const styleId = docxListStyleId(name);
    numbering = numbering.replace(abstract!,
      abstract!.replace(/(<w:multiLevelType[^>]*\/>)/, `$1<w:styleLink w:val="${styleId}"/>`));
    let numId = new RegExp(`<w:num w:numId="(\\d+)"[^>]*>\\s*<w:abstractNumId w:val="${absId}"/>`).exec(numbering)?.[1];
    if (!numId) {
      // A style no list uses has no w:num of its own yet.
      numId = String(Math.max(0, ...[...numbering.matchAll(/<w:num w:numId="(\d+)"/g)].map((m) => Number(m[1]))) + 1);
      numbering = numbering.replace(/(<w:numIdMacAtCleanup\b[^>]*\/>)?<\/w:numbering>$/, (end) => `<w:num w:numId="${numId}"><w:abstractNumId w:val="${absId}"/></w:num>${end}`);
    }
    stylesXml = stylesXml.replace(
      new RegExp(`(<w:style w:type="numbering" w:styleId="${styleId}"[^>]*>[\\s\\S]*?<w:numId w:val=")0("/>)`),
      `$1${numId}$2`);
  }

  files['word/numbering.xml'] = strToU8(numbering);
  files['word/styles.xml'] = strToU8(stylesXml);
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Bind the outline abstract to the heading styles: each level names the style it
// numbers (w:pStyle) and each style points back at the numbering (w:numPr) — which is
// how Word writes chapter numbering, and what makes a new heading count on its own.
function applyOutlineNumberingDocx(bytes: Uint8Array, { reference, configIndex, styles }: { reference: string; configIndex: number; styles: string[][] }): Uint8Array {
  const files = unzipSync(bytes);
  const numberingBytes = files['word/numbering.xml'];
  const stylesBytes = files['word/styles.xml'];
  if (!numberingBytes || !stylesBytes) return bytes;
  let numbering = strFromU8(numberingBytes);
  let stylesXml = strFromU8(stylesBytes);
  const abstract = (numbering.match(/<w:abstractNum [\s\S]*?<\/w:abstractNum>/g) ?? [])[configIndex + 1];
  const absId = abstract && /w:abstractNumId="(\d+)"/.exec(abstract)?.[1];
  if (absId == null) return bytes;
  let level = -1;
  const bound = abstract!
    .replace(/(<w:multiLevelType[^>]*\/>)/, '<w:multiLevelType w:val="multilevel"/>')
    // w:pStyle sits between w:lvlRestart and w:suff in the element's fixed order.
    .replace(/<w:lvl\b[\s\S]*?<\/w:lvl>/g, (lvl) => {
      level += 1;
      return styles[level]?.[0] ? lvl.replace(/(<w:numFmt[^>]*\/>)/, `$1<w:pStyle w:val="${styles[level][0]}"/>`) : lvl;
    });
  numbering = numbering.replace(abstract!, bound);
  // No paragraph references the abstract — the styles do — so the library writes no
  // w:num for it and one has to be minted past the ids it did write.
  let numId = new RegExp(`<w:num w:numId="(\\d+)"[^>]*>\\s*<w:abstractNumId w:val="${absId}"/>`).exec(numbering)?.[1];
  if (!numId) {
    const ids = [...numbering.matchAll(/<w:num w:numId="(\d+)"/g)].map((m) => Number(m[1]));
    numId = String(Math.max(0, ...ids) + 1);
    numbering = numbering.replace('</w:numbering>', `<w:num w:numId="${numId}"><w:abstractNumId w:val="${absId}"/></w:num></w:numbering>`);
  }
  // w:numPr has its place in w:pPr's fixed order: after the keep/break flags, before
  // the borders, shading and tabs.
  for (const [l, id] of styles.flatMap((ids, l) => ids.map((id) => [l, id] as const))) {
    const numPr = `<w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${numId}"/></w:numPr>`;
    stylesXml = stylesXml.replace(
      new RegExp(`(<w:style w:type="paragraph"[^>]*w:styleId="${id}"[\\s\\S]*?<w:pPr>(?:<w:(?:pStyle|keepNext|keepLines|pageBreakBefore|framePr|widowControl)\\b[^>]*/>)*)`),
      `$1${numPr}`);
  }
  outlineNumIds.set(reference, numId);
  files['word/numbering.xml'] = strToU8(numbering);
  files['word/styles.xml'] = strToU8(stylesXml);
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

const B_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography';
const DS_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/customXml';
// The part's identity inside the package, not the document's — one fixed value serves.
const BIB_ITEM_GUID = '{6A3C1F0E-7B12-4B4D-9E42-1B7C0D4A6F31}';

// A source's author list. Word's model is a list of persons, so "Last, First" splits and
// several are separated by a semicolon; anything else travels whole as a corporate name.
function bibAuthorXml(value: string): string {
  const names = value.split(';').map(s => s.trim()).filter(Boolean);
  const people = names.map((name) => {
    const at = name.indexOf(',');
    return at > 0
      ? `<b:Person><b:Last>${escapeXml(name.slice(0, at).trim())}</b:Last>`
        + `<b:First>${escapeXml(name.slice(at + 1).trim())}</b:First></b:Person>`
      : '';
  });
  const inner = people.every(Boolean) && people.length
    ? `<b:NameList>${people.join('')}</b:NameList>`
    : `<b:Corporate>${escapeXml(value)}</b:Corporate>`;
  return `<b:Author><b:Author>${inner}</b:Author></b:Author>`;
}

// The tag as the CITATION instruction and the source agree on it: the instruction is a
// quoted field argument, so a quote in the short name has nowhere to go.
const docxTag = (identifier: string): string => identifier.replace(/"/g, '');

function bibSourceXml(s: BibSource): string {
  const fields = Object.entries(s.fields)
    .filter(([k, v]) => k !== 'author' && DOCX_BIB_FIELD[k] && String(v ?? '').trim())
    .map(([k, v]) => `<b:${DOCX_BIB_FIELD[k]}>${escapeXml(String(v))}</b:${DOCX_BIB_FIELD[k]}>`)
    .join('');
  const author = String(s.fields.author ?? '').trim();
  return `<b:Source><b:Tag>${escapeXml(docxTag(s.identifier))}</b:Tag>`
    + `<b:SourceType>${DOCX_SOURCE_TYPE[s.type] ?? 'Misc'}</b:SourceType>`
    + (author ? bibAuthorXml(author) : '') + fields + '</b:Source>';
}

// Post-pack pass: the sources the CITATION fields name. Word keeps them in a custom-XML
// part of their own, which needs its properties part, two relationships and a content
// type — none of which the package knows about, so all four are minted here.
function applyBibliographyDocx(bytes: Uint8Array, sources: BibSource[], cite: CitationStyle, brackets: CiteBrackets | null): Uint8Array {
  // The part is also the citation style's only carrier (its StyleName attribute), so a
  // non-default style still writes it with no sources in it.
  if (!sources.length && cite === 'key') return bytes;
  // Word draws the brackets its style has, so the style is picked by them too.
  const style = docxBibStyle(cite, brackets);
  const files = unzipSync(bytes);
  const relsPath = 'word/_rels/document.xml.rels';
  const rels = files[relsPath] ? strFromU8(files[relsPath]) : '';
  const types = files['[Content_Types].xml'] ? strFromU8(files['[Content_Types].xml']) : '';
  if (!rels || !types) return bytes;

  files['customXml/item1.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<b:Sources xmlns:b="${B_NS}" SelectedStyle="\\${style.file}" StyleName="${escapeXml(style.name)}"${style.version ? ` Version="${style.version}"` : ''}>`
    + sources.map(bibSourceXml).join('') + '</b:Sources>');
  files['customXml/itemProps1.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<ds:datastoreItem xmlns:ds="${DS_NS}" ds:itemID="${BIB_ITEM_GUID}">`
    + `<ds:schemaRefs><ds:schemaRef ds:uri="${B_NS}"/></ds:schemaRefs></ds:datastoreItem>`);
  files['customXml/_rels/item1.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + `<Relationship Id="rId1" Type="${R_NS}/customXmlProps" Target="itemProps1.xml"/></Relationships>`);

  files[relsPath] = strToU8(rels.replace('</Relationships>',
    `<Relationship Id="rId${maxIdIn(rels, /Id="rId(\d+)"/g) + 1}" Type="${R_NS}/customXml" Target="../customXml/item1.xml"/></Relationships>`));
  files['[Content_Types].xml'] = strToU8(types.replace('</Types>',
    '<Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/></Types>'));

  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}


// A formula at the size of the text it stands in: every run and every sign Word draws
// itself (m:ctrlPr) states it, or it takes the paragraph style's.
function sizedOmml(xml: string, size: number | undefined): string {
  if (!size) return xml;
  const font = '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>', sz = `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`;
  return xml
    .replace(/<m:ctrlPr\/>/g, `<m:ctrlPr><w:rPr>${font}${sz}</w:rPr></m:ctrlPr>`)
    .replace(/<m:r>(<m:rPr>(?:(?!<\/m:rPr>).)*<\/m:rPr>)?(?:<w:rPr>((?:(?!<\/w:rPr>).)*)<\/w:rPr>)?/g,
      (_m, own = '', w = '') => `<m:r>${own}<w:rPr>${font}${w}${sz}</w:rPr>`);
}

// Post-pack pass: swap each sentinel run for its <m:oMath>. A display formula
// additionally wraps its paragraph's content in <m:oMathPara>, which is how Word
// centers a formula on its own line.
function applyFormulasDocx(bytes: Uint8Array, formulas: FormulaDocx[]): Uint8Array {
  if (!formulas.length) return bytes;
  const files = unzipSync(bytes);
  // Tempered pattern: the match stays inside the one run that holds the sentinel — it
  // may cross neither </w:r> nor a nested <w:r> (a box's drawing run wraps whole
  // paragraphs, so matching from it would swallow the box preamble).
  const pattern = new RegExp(`<w:r\\b[^>]*?>(?:(?!</?w:r[\\s>])[\\s\\S])*?${MTH}(\\d+)${MTH}(?:(?!</?w:r[\\s>])[\\s\\S])*?</w:r>`, 'g');
  for (const part of textParts(files)) {
    const partBytes = files[part];
    if (!partBytes) continue;
    files[part] = strToU8(strFromU8(partBytes).replace(pattern, (_m, idx: string) => {
      const f = formulas[Number(idx)];
      if (!f) return '';
      const omath = sizedOmml(ommlDocument(parseLatex(f.latex)), f.size);
      // Centered is the math paragraph's default, so only another edge is written.
      const jc = f.align === 'left' || f.align === 'right' ? `<m:oMathParaPr><m:jc m:val="${f.align}"/></m:oMathParaPr>` : '';
      return f.display ? `<m:oMathPara xmlns:m="${OMML_NS}">${jc}${omath}</m:oMathPara>` : omath;
    }));
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// A single run's w:rPr as it stands, the former one of a recorded change inside it.
const runPropsXmlOf = (run: string): string => /<w:rPr>[\s\S]*<\/w:rPr>/.exec(run)?.[0] ?? '';

// Post-pack pass: swap each sentinel run for a <w:ruby>. The sizes are half-points of
// the base text (12pt where nothing sizes it): Word wants the base size and the reading's,
// and recomputes neither — LibreOffice's own export writes the same four properties.
function applyRubyDocx(bytes: Uint8Array, rubies: RubyDocx[]): Uint8Array {
  if (!rubies.length) return bytes;
  const files = unzipSync(bytes);
  // Tempered like the formula pass: crossing a nested <w:r> would let a match starting
  // at a box's drawing run swallow the box preamble.
  const pattern = new RegExp(`<w:r\\b[^>]*?>(?:(?!</?w:r[\\s>])[\\s\\S])*?${RBY}(\\d+)${RBY}(?:(?!</?w:r[\\s>])[\\s\\S])*?</w:r>`, 'g');
  const rewrite = (xml: string) => xml.replace(pattern,
    (m, idx: string) => {
      const r = rubies[Number(idx)];
      if (!r) return '';
      // Its run's own formatting goes on both halves, the reading at half the size.
      const all = runPropsXmlOf(m).slice('<w:rPr>'.length, -'</w:rPr>'.length), rpr = all.split('<w:rPrChange')[0];
      const size = Number(/<w:sz w:val="(\d+)"/.exec(rpr)?.[1] ?? 24), half = Math.round(size / 2);
      const sz = `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`;
      const bare = rpr.replace(/<w:szC?s? [^>]*\/>/g, '');
      const at = bare.search(/<w:(?:highlight|u|effect|bdr|shd|fitText|vertAlign|rtl|cs|em|lang|eastAsianLayout|specVanish|oMath)\b/);
      const small = at < 0 ? bare + sz : bare.slice(0, at) + sz + bare.slice(at);
      const run = (text: string, props: string) =>
        `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
      return `<w:r><w:ruby><w:rubyPr><w:rubyAlign w:val="center"/><w:hps w:val="${half}"/>`
        + `<w:hpsRaise w:val="${size}"/><w:hpsBaseText w:val="${size}"/><w:lid w:val="${docLangTag.split('-u-')[0]}"/></w:rubyPr>`
        + `<w:rt>${run(r.text, small)}</w:rt><w:rubyBase>${run(r.base, all)}</w:rubyBase></w:ruby></w:r>`;
    },
  );
  for (const part of textParts(files)) {
    files[part] = strToU8(rewrite(strFromU8(files[part])));
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: swap each PLH sentinel run for a tagged inline <w:sdt> content
// control. w:temporary makes Word drop the control once the user types over it; the
// run keeps its own <w:rPr> and gains placeholder gray unless it has a color already.
function applyPlaceholdersDocx(bytes: Uint8Array, placeholders: string[]): Uint8Array {
  if (!placeholders.length) return bytes;
  const files = unzipSync(bytes);
  for (const part of textParts(files)) files[part] = strToU8(strFromU8(files[part]).replace(
    new RegExp(`<w:r\\b[^>]*?>(?:(?!</?w:r[\\s>])[\\s\\S])*?${PLH}(\\d+)${PLH}(?:(?!</?w:r[\\s>])[\\s\\S])*?</w:r>`, 'g'),
    (m, idx: string) => {
      const label = placeholders[Number(idx)];
      if (label === undefined) return '';
      let rpr = runPropsXmlOf(m) || '<w:rPr></w:rPr>';
      if (!rpr.split('<w:rPrChange')[0].includes('<w:color')) rpr = rpr.replace('<w:rPr>', '<w:rPr><w:color w:val="808080"/>');
      return `<w:sdt><w:sdtPr><w:alias w:val="${escapeXml(label)}"/><w:tag w:val="${PLACEHOLDER_SDT_TAG}"/>`
        + '<w:temporary/><w:text/></w:sdtPr><w:sdtContent>'
        + `<w:r>${rpr}<w:t xml:space="preserve">${escapeXml(label)}</w:t></w:r></w:sdtContent></w:sdt>`;
    },
  ));
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: each form control's sentinel run becomes an inline <w:sdt> of its
// kind, the run (and its <w:rPr>) kept as the control's content. A checkbox is
// w14:checkbox, which declareW14 makes ignorable for a reader without it.
function applyContentControlsDocx(bytes: Uint8Array, controls: ContentControlAttrs[]): Uint8Array {
  if (!controls.length) return bytes;
  const files = unzipSync(bytes);
  for (const part of textParts(files)) files[part] = strToU8(strFromU8(files[part]).replace(
    new RegExp(`<w:r\\b[^>]*?>(?:(?!</?w:r[\\s>])[\\s\\S])*?${CCT}(\\d+)${CCT}(?:(?!</?w:r[\\s>])[\\s\\S])*?</w:r>`, 'g'),
    (m, idx: string) => {
      const a = controls[Number(idx)];
      if (!a) return '';
      const rpr = runPropsXmlOf(m);
      if (isLegacyField(a)) return legacyFieldDocx(a, rpr);
      return `<w:sdt><w:sdtPr>${formMarker(a) || contentControlPr(a)}</w:sdtPr><w:sdtContent>`
        + `<w:r>${rpr}<w:t xml:space="preserve">${escapeXml(controlText(a))}</w:t></w:r></w:sdtContent></w:sdt>`;
    },
  ));
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// A legacy form field: the complex field with its w:ffData, as the word processor's
// protected forms fill it in. A text field nobody filled shows five en spaces.
function legacyFieldDocx(a: ContentControlAttrs, rpr: string): string {
  const val = (v: string) => escapeXml(v);
  const p = a.legacyProps ?? {};
  const opt = (name: string, v: string | undefined) => v ? `<w:${name} w:val="${val(v)}"/>` : '';
  let data: string;
  let instr: string;
  let result = '';
  if (a.kind === 'checkbox') {
    instr = 'FORMCHECKBOX';
    data = `<w:checkBox>${p.size ? opt('size', p.size) : '<w:sizeAuto/>'}<w:default w:val="${p.default === '1' ? 1 : 0}"/>`
      + `<w:checked w:val="${a.checked ? 1 : 0}"/></w:checkBox>`;
  } else if (a.kind === 'dropdown') {
    instr = 'FORMDROPDOWN';
    const at = Math.max(0, (a.items ?? []).findIndex((i) => i.display === a.text));
    data = `<w:ddList><w:result w:val="${at}"/>${opt('default', p.default)}`
      + (a.items ?? []).map((i) => `<w:listEntry w:val="${val(i.display)}"/>`).join('') + '</w:ddList>';
  } else {
    instr = 'FORMTEXT';
    data = `<w:textInput>${opt('type', p.type)}${opt('default', a.placeholder)}${opt('maxLength', p.maxLength)}${opt('format', p.format)}</w:textInput>`;
    result = a.text || EMPTY_FORM_TEXT;
  }
  const ff = `<w:ffData>${opt('name', a.tag)}<w:enabled/><w:calcOnExit w:val="0"/>`
    + (p.help ? `<w:helpText w:type="text" w:val="${val(p.help)}"/>` : '')
    + (a.alias ? `<w:statusText w:type="text" w:val="${val(a.alias)}"/>` : '') + `${data}</w:ffData>`;
  const run = (body: string) => `<w:r>${rpr}${body}</w:r>`;
  return run(`<w:fldChar w:fldCharType="begin">${ff}</w:fldChar>`)
    + run(`<w:instrText xml:space="preserve"> ${instr} </w:instrText>`)
    + run('<w:fldChar w:fldCharType="separate"/>')
    + (result ? run(`<w:t xml:space="preserve">${val(result)}</w:t>`) : '')
    + run('<w:fldChar w:fldCharType="end"/>');
}

// The w:sdtPr body of a form control, in the schema's order: alias, tag, the placeholder
// and whether it shows, then the element naming its kind.
function contentControlPr(a: ContentControlAttrs): string {
  const val = (v: string) => escapeXml(v);
  const hex = (c: string) => (c.codePointAt(0) ?? 0x2610).toString(16).toUpperCase();
  const items = (a.items ?? []).map((i) => `<w:listItem w:displayText="${val(i.display)}" w:value="${val(i.value)}"/>`).join('');
  const kind = a.kind === 'checkbox'
    ? `<w14:checkbox><w14:checked w14:val="${a.checked ? 1 : 0}"/><w14:checkedState w14:val="${hex(a.checkedChar || '☒')}"/>`
      + `<w14:uncheckedState w14:val="${hex(a.uncheckedChar || '☐')}"/></w14:checkbox>`
    : a.kind === 'dropdown' ? `<w:dropDownList>${items}</w:dropDownList>`
    : a.kind === 'combobox' ? `<w:comboBox>${items}</w:comboBox>`
    : a.kind === 'date'
      ? `<w:date${/^\d{4}-\d{2}-\d{2}$/.test(a.date) ? ` w:fullDate="${a.date}T00:00:00Z"` : ''}>`
        + `<w:dateFormat w:val="${val(a.dateFormat || 'yyyy-MM-dd')}"/>${a.dateLang ? `<w:lid w:val="${val(a.dateLang)}"/>` : ''}`
        + '<w:storeMappedDataAs w:val="dateTime"/><w:calendar w:val="gregorian"/></w:date>'
    : '<w:text/>';
  return (a.alias ? `<w:alias w:val="${val(a.alias)}"/>` : '')
    + (a.tag ? `<w:tag w:val="${val(a.tag)}"/>` : '')
    + (a.kind !== 'checkbox' && a.placeholder ? hintPr(a.placeholder) : '')
    + (showsPlaceholder(a) ? '<w:showingPlcHdr/>' : '')
    + kind;
}

const W14_NS = 'http://schemas.microsoft.com/office/word/2010/wordml';
const W15_NS = 'http://schemas.microsoft.com/office/word/2012/wordml';
const W16CID_NS = 'http://schemas.microsoft.com/office/word/2016/wordml/cid';
const W16CEX_NS = 'http://schemas.microsoft.com/office/word/2018/wordml/cex';

// Post-pack pass: word/commentsExtended.xml, which carries what w:comment cannot — a
// comment is handled (w15:done) and an answer names its comment (w15:paraIdParent).
// Both are keyed by the w14:paraId of a comment body's last paragraph, and the package
// writes neither part.
// A locked field (a fixed date, a locked reference or document field) leads its instruction
// with FLD_LOCK; this turns it into w:fldLock on the w:fldSimple or the begin w:fldChar.
const FLD_LOCK = '';
const lockInstr = (instr: string, locked: unknown) => (locked ? FLD_LOCK + instr : instr);
function applyFieldLocksDocx(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  let changed = false;
  for (const part of textParts(files)) {
    const xml = strFromU8(files[part]);
    if (!xml.includes(FLD_LOCK)) continue;
    changed = true;
    files[part] = strToU8(xml
      .replace(new RegExp(`<w:fldSimple w:instr="${FLD_LOCK}`, 'g'), '<w:fldSimple w:fldLock="true" w:instr="')
      .replace(new RegExp(`<w:fldChar w:fldCharType="begin"/>(</w:r><w:r(?:\\s[^>]*)?>(?:<w:rPr>(?:(?!</w:r>|<w:(?:del)?instrText)[\\s\\S])*</w:rPr>)?<w:(?:del)?instrText[^>]*>\\s*)${FLD_LOCK}`, 'g'),
        '<w:fldChar w:fldCharType="begin" w:fldLock="true"/>$1')
      .replaceAll(FLD_LOCK, ''));
  }
  if (!changed) return bytes;
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// A linked section (utils/linkedSections.ts) is Word's INCLUDETEXT field: it opens before
// the first paragraph's text and closes after the last one's, its result the blocks
// between. The sentinel runs LNK o{i} LNK / LNK c{i} LNK mark both ends. U+E05A.
const LNK = '\uE05A';
let docLinks: string[] = [];
const LINK_TEXT = new Set(['paragraph', 'heading']);
// A run in its first (or last) paragraph: a list's is its first (last) item's; a table can
// hold neither end, as a field cannot open in a cell and close outside it.
function withEdgeRun(block: TiptapNode, run: TiptapNode, atEnd: boolean): TiptapNode | null {
  if (LINK_TEXT.has(block.type ?? '')) {
    return { ...block, content: atEnd ? [...(block.content ?? []), run] : [run, ...(block.content ?? [])] };
  }
  if (block.type !== 'bulletList' && block.type !== 'orderedList' && block.type !== 'listItem') return null;
  const kids = block.content ?? [];
  for (let n = 0; n < kids.length; n++) {
    const k = atEnd ? kids.length - 1 - n : n;
    const next = withEdgeRun(kids[k], run, atEnd);
    if (next) return { ...block, content: kids.map((c, j) => (j === k ? next : c)) };
  }
  return null;
}
function markLinkedSections(doc: TiptapNode): TiptapNode {
  const blocks = doc.content ?? [];
  const runs = linkedRuns(blocks);
  if (!runs.length) return doc;
  const content = [...blocks];
  for (const run of runs) {
    const open = (k: number, text: string) => withEdgeRun(content[k], { type: 'text', text }, false);
    const close = (k: number, text: string) => withEdgeRun(content[k], { type: 'text', text }, true);
    let first = run.start, last = run.end - 1;
    while (first <= last && !open(first, '')) first++;
    while (last >= first && !close(last, '')) last--;
    if (first > last) continue;
    const i = docLinks.push(run.href) - 1;
    content[first] = open(first, `${LNK}o${i}${LNK}`)!;
    content[last] = close(last, `${LNK}c${i}${LNK}`)!;
  }
  return { ...doc, content };
}

function applyLinkedSectionsDocx(bytes: Uint8Array): Uint8Array {
  if (!docLinks.length) return bytes;
  const files = unzipSync(bytes);
  const run = `<w:r\\b[^>]*?>(?:(?!</?w:r[\\s>])[\\s\\S])*?${LNK}([oc])(\\d+)${LNK}(?:(?!</?w:r[\\s>])[\\s\\S])*?</w:r>`;
  const xml = strFromU8(files['word/document.xml']).replace(new RegExp(run, 'g'), (_m, end: string, idx: string) =>
    end === 'c' ? '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
      : '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
        + `<w:r><w:instrText xml:space="preserve"> ${escapeXml(includeTextInstr(docLinks[Number(idx)] ?? ''))} </w:instrText></w:r>`
        + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>');
  files['word/document.xml'] = strToU8(xml);
  return zipSync(files);
}

// Post-pack pass: each bracketed atom goes into its w:ins or w:del, after the passes that
// swap a formula, ruby or placeholder in. A field there is a complex one, as w:fldSimple
// may not sit in a revision; deleted, its text and instruction are w:delText/w:delInstrText.
function applyAtomRevisionsDocx(bytes: Uint8Array): Uint8Array {
  if (!docAtomRevisions.length) return bytes;
  const files = unzipSync(bytes);
  const run = (tag: string) => `<w:r\\b[^>]*?>(?:(?!</?w:r[\\s>])[\\s\\S])*?${ARV}${tag}${ARV}(?:(?!</?w:r[\\s>])[\\s\\S])*?</w:r>`;
  const pattern = new RegExp(`${run('o(\\d+)')}([\\s\\S]*?)${run('c\\1')}`, 'g');
  for (const part of textParts(files)) files[part] = strToU8(strFromU8(files[part]).replace(pattern, (_m, idx: string, inner: string) => {
    const r = docAtomRevisions[Number(idx)];
    if (!r) return inner;
    let xml = inner.replace(/<w:fldSimple w:instr="([^"]*)"[^>]*>([\s\S]*?)<\/w:fldSimple>/g, (_f, instr: string, result: string) =>
      `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${instr}</w:instrText></w:r>`
      + `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`);
    if (r.el === 'w:del') xml = xml.replace(/<(\/?)w:t\b/g, '<$1w:delText').replace(/<(\/?)w:instrText\b/g, '<$1w:delInstrText');
    return `<${r.el} w:id="${r.id}" w:author="${escapeXml(r.author)}" w:date="${escapeXml(r.date)}">${xml}</${r.el}>`;
  }));
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: each w:del struck through another's insertion goes into that w:ins.
function applyStackedRevisionsDocx(bytes: Uint8Array): Uint8Array {
  if (!docStacked.size) return bytes;
  const files = unzipSync(bytes);
  for (const path of textParts(files)) {
    files[path] = strToU8(strFromU8(files[path]).replace(/<w:del w:id="(\d+)"[^>]*>[\s\S]*?<\/w:del>/g, (m, id: string) => {
      const ins = docStacked.get(Number(id));
      return ins ? `<w:ins w:id="${ins.id}" w:author="${escapeXml(ins.author)}" w:date="${escapeXml(ins.date)}">${m}</w:ins>` : m;
    }));
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// The changes each move is made of, by revision id: the deletion's and the insertion's.
function collectMoves(node: TiptapNode, out: Map<string, { del: Set<string>; ins: Set<string> }>): void {
  const note = (kind: string, a: Record<string, unknown> | undefined) => {
    if (!a?.moveId) return;
    const move = out.get(String(a.moveId)) ?? { del: new Set<string>(), ins: new Set<string>() };
    (kind === 'deletion' ? move.del : move.ins).add(String(a.id));
    out.set(String(a.moveId), move);
  };
  for (const m of node.marks ?? []) if (m.type === 'insertion' || m.type === 'deletion') note(m.type, m.attrs);
  const rev = node.attrs?.revMark as Record<string, Record<string, unknown>> | null | undefined;
  note('insertion', rev?.insertion);
  note('deletion', rev?.deletion);
  node.content?.forEach((child) => collectMoves(child, out));
}

// Post-pack pass: a move's w:del and w:ins runs become w:moveFrom and w:moveTo, each side inside
// one named range, and a moved text's deleted form is plain text again. Paragraph marks stay
// w:del and w:ins under the same id: LibreOffice ignores the move forms there (probed).
function applyMovesDocx(bytes: Uint8Array, doc: TiptapNode): Uint8Array {
  const moves = new Map<string, { del: Set<string>; ins: Set<string> }>();
  collectMoves(doc, moves);
  const pairs = [...moves.values()].filter((m) => m.del.size && m.ins.size);
  if (!pairs.length) return bytes;
  const files = unzipSync(bytes);
  for (const path of textParts(files)) {
    let xml = strFromU8(files[path]);
    pairs.forEach((move, n) => {
      for (const [ids, el, side] of [[move.del, 'w:del', 'From'], [move.ins, 'w:ins', 'To']] as const) {
        const nums = new Set([...ids].map((id) => String(docRevisionIds.get(id)))), tag = `w:move${side}`;
        // A moved text box holds its text's own runs inside its run, so the tags are paired.
        const open: boolean[] = [];
        let out = '', at = 0, start = -1, end = 0, attrs = '';
        for (const m of xml.matchAll(new RegExp(`<(/?)(${el}|w:delText|w:delInstrText)((?:\\s+[\\w:]+="[^"]*")*)(\\s*/)?>`, 'g'))) {
          const [all, close, name, a, empty] = m;
          let as: string = all;
          out += xml.slice(at, m.index);
          at = m.index + all.length;
          if (name !== el) { if (side === 'From' && open.at(-1)) as = all.replace(name, name === 'w:delText' ? 'w:t' : 'w:instrText'); }
          else if (close) { if (open.pop()) { as = `</${tag}>`; if (!open.includes(true)) end = out.length + as.length; } }
          else if (!empty) {
            open.push(nums.has(/ w:id="(\d+)"/.exec(a)?.[1] ?? ''));
            if (open.at(-1)) { as = `<${tag}${a}>`; if (start < 0) { start = out.length; attrs = a.replace(/ w:id="\d+"/, ''); } }
          }
          out += as;
        }
        if (start < 0) continue;
        out += xml.slice(at);
        const range = docRevisionId(`move range ${n} ${side} ${path}`);
        xml = `${out.slice(0, start)}<w:move${side}RangeStart w:id="${range}"${attrs} w:name="move${n + 1}"/>${out.slice(start, end)}<w:move${side}RangeEnd w:id="${range}"/>${out.slice(end)}`;
      }
    });
    files[path] = strToU8(xml);
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

function applyCommentsExtendedDocx(bytes: Uint8Array): Uint8Array {
  if (!docComments.length) return bytes;
  const threaded = docComments.filter((c) => c.resolved || c.parent !== undefined);
  const files = unzipSync(bytes);
  const relsPath = 'word/_rels/document.xml.rels';
  const comments = files['word/comments.xml'] ? strFromU8(files['word/comments.xml']) : '';
  const rels = files[relsPath] ? strFromU8(files[relsPath]) : '';
  const types = files['[Content_Types].xml'] ? strFromU8(files['[Content_Types].xml']) : '';
  if (!comments || !rels || !types) return bytes;

  const paraId = (id: number) => (0x10000000 + id).toString(16).toUpperCase().padStart(8, '0');
  let xml = comments.replace(/<w:comments\b(?![^>]*xmlns:w14=)/, `<w:comments xmlns:w14="${W14_NS}"`);
  // w14:paraId needs w14 declared mc:Ignorable, or a strict reader rejects the part.
  xml = xml.replace(/<w:comments\b(?![^>]*xmlns:mc=)/,
    '<w:comments xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"');
  xml = /<w:comments\b[^>]*\bmc:Ignorable="/.test(xml)
    ? xml.replace(/(<w:comments\b[^>]*\bmc:Ignorable=")((?:(?!w14\b)[^"])*")/, '$1w14 $2')
    : xml.replace(/<w:comments\b/, '<w:comments mc:Ignorable="w14"');
  // Every comment in a thread needs its own paraId, not only the ones being marked, and one
  // whose moment is known, which the parts below state by it.
  const timed = docComments.filter((c) => isMoment(c.date)), parents = new Set(threaded.map((t) => t.parent));
  const stamped = docComments.filter((c) => isMoment(c.date) || threaded.includes(c) || parents.has(c.id));
  const byId = new Map(docComments.map((c) => [c.id, c])), stamps = new Set(stamped);
  xml = xml.replace(/<w:comment w:id="(\d+)"[\s\S]*?<\/w:comment>/g, (comment, id: string) => {
    const c = byId.get(Number(id));
    if (!c) return comment;
    // The package writes a Date as UTC; the comment's time goes on as held (`docxTimes`).
    const own = comment.replace(/^([^>]*? w:date=")[^"]*/, (_m, head: string) => head + escapeXml(c.date));
    // Word keys the whole comment off its last body paragraph.
    const last = own.lastIndexOf('<w:p>');
    return stamps.has(c) && last >= 0 ? `${own.slice(0, last)}<w:p w14:paraId="${paraId(c.id)}">${own.slice(last + 5)}` : own;
  });
  files['word/comments.xml'] = strToU8(xml);
  const parts: [name: string, rel: string, body: string][] = [];
  if (stamped.length) parts.push(['commentsExtended', '2011/relationships', `<w15:commentsEx xmlns:w15="${W15_NS}">`
    + stamped.map((c) => `<w15:commentEx w15:paraId="${paraId(c.id)}"`
      + (c.parent === undefined ? '' : ` w15:paraIdParent="${paraId(c.parent)}"`)
      + ` w15:done="${c.resolved ? 1 : 0}"/>`).join('')
    + '</w15:commentsEx>']);
  // The moment of a comment stands beside it, under an id of its own (MS-DOCX CT_CommentExtensible).
  if (timed.length) parts.push(
    ['commentsIds', '2016/09/relationships', `<w16cid:commentsIds xmlns:w16cid="${W16CID_NS}">`
      + timed.map((c) => `<w16cid:commentId w16cid:paraId="${paraId(c.id)}" w16cid:durableId="${paraId(c.id)}"/>`).join('') + '</w16cid:commentsIds>'],
    ['commentsExtensible', '2018/08/relationships', `<w16cex:commentsExtensible xmlns:w16cex="${W16CEX_NS}">`
      + timed.map((c) => `<w16cex:commentExtensible w16cex:durableId="${paraId(c.id)}" w16cex:dateUtc="${momentOf(c.date).toISOString().slice(0, 19)}Z"/>`).join('') + '</w16cex:commentsExtensible>']);
  const firstRel = maxIdIn(rels, /Id="rId(\d+)"/g) + 1;
  for (const [name, , body] of parts) files[`word/${name}.xml`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${body}`);
  files[relsPath] = strToU8(rels.replace('</Relationships>', parts.map(([name, rel], i) =>
    `<Relationship Id="rId${firstRel + i}" Type="http://schemas.microsoft.com/office/${rel}/${name}" Target="${name}.xml"/>`).join('') + '</Relationships>'));
  files['[Content_Types].xml'] = strToU8(types.replace('</Types>', parts.map(([name]) =>
    `<Override PartName="/word/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${name}+xml"/>`).join('') + '</Types>'));

  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// CT_Settings fixes its children's sequence (extracted from wml.xsd); several passes
// prepend into word/settings.xml, so the final pass re-sorts the part into this order.
const SETTINGS_ORDER = ['writeProtection', 'view', 'zoom', 'removePersonalInformation',
  'removeDateAndTime', 'doNotDisplayPageBoundaries', 'displayBackgroundShape',
  'printPostScriptOverText', 'printFractionalCharacterWidth', 'printFormsData',
  'embedTrueTypeFonts', 'embedSystemFonts', 'saveSubsetFonts', 'saveFormsData',
  'mirrorMargins', 'alignBordersAndEdges', 'bordersDoNotSurroundHeader',
  'bordersDoNotSurroundFooter', 'gutterAtTop', 'hideSpellingErrors',
  'hideGrammaticalErrors', 'activeWritingStyle', 'proofState', 'formsDesign',
  'attachedTemplate', 'linkStyles', 'stylePaneFormatFilter', 'stylePaneSortMethod',
  'documentType', 'mailMerge', 'revisionView', 'trackRevisions', 'doNotTrackMoves',
  'doNotTrackFormatting', 'documentProtection', 'autoFormatOverride', 'styleLockTheme',
  'styleLockQFSet', 'defaultTabStop', 'autoHyphenation', 'consecutiveHyphenLimit',
  'hyphenationZone', 'doNotHyphenateCaps', 'showEnvelope', 'summaryLength',
  'clickAndTypeStyle', 'defaultTableStyle', 'evenAndOddHeaders', 'bookFoldRevPrinting',
  'bookFoldPrinting', 'bookFoldPrintingSheets', 'drawingGridHorizontalSpacing',
  'drawingGridVerticalSpacing', 'displayHorizontalDrawingGridEvery',
  'displayVerticalDrawingGridEvery', 'doNotUseMarginsForDrawingGridOrigin',
  'drawingGridHorizontalOrigin', 'drawingGridVerticalOrigin', 'doNotShadeFormData',
  'noPunctuationKerning', 'characterSpacingControl', 'printTwoOnOne',
  'strictFirstAndLastChars', 'noLineBreaksAfter', 'noLineBreaksBefore',
  'savePreviewPicture', 'doNotValidateAgainstSchema', 'saveInvalidXml',
  'ignoreMixedContent', 'alwaysShowPlaceholderText', 'doNotDemarcateInvalidXml',
  'saveXmlDataOnly', 'useXSLTWhenSaving', 'saveThroughXslt', 'showXMLTags',
  'alwaysMergeEmptyNamespace', 'updateFields', 'hdrShapeDefaults', 'footnotePr',
  'endnotePr', 'compat', 'docVars', 'rsids', 'mathPr', 'attachedSchema',
  'themeFontLang', 'clrSchemeMapping', 'doNotIncludeSubdocsInStats',
  'doNotAutoCompressPictures', 'forceUpgrade', 'captions', 'readModeInkLockDown',
  'smartTagType', 'shapeDefaults', 'doNotEmbedSmartTags', 'decimalSymbol',
  'listSeparator'];

// LibreOffice's form has no hash; a file of another program keeps its own. The file holds
// one protection: a restriction outranks a record lock, which outranks one carried from the file read.
function applyRecordLockDocx(bytes: Uint8Array, lock: RecordLock | null, carried: string | null = null, restriction: EditRestriction | null = null): Uint8Array {
  if (!lock && !carried && !restriction) return bytes;
  const files = unzipSync(bytes);
  const attrs = restriction ? ` w:edit="${restriction.mode}" w:enforcement="1"${restriction.word ?? ''}`
    : lock ? lock.word ?? ' w:edit="trackedChanges" w:enforcement="1"' : carried;
  files['word/settings.xml'] = strToU8(strFromU8(files['word/settings.xml']).replace('</w:settings>', `<w:documentProtection${attrs}/></w:settings>`));
  return zipSync(files);
}

// Post-pack pass (runs last): sort w:settings children into the schema sequence.
function orderDocxSettings(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  const setBytes = files['word/settings.xml'];
  if (!setBytes) return bytes;
  const xml = strFromU8(setBytes);
  const m = /(<w:settings\b[^>]*>)([\s\S]*)(<\/w:settings>)/.exec(xml);
  if (!m) return bytes;
  const children = m[2].match(/<((?:w|m):\w+)\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1>)/g) ?? [];
  // Only reorder what the tokenizer accounted for completely.
  if (children.join('') !== m[2]) return bytes;
  const rank = (c: string) => {
    const i = SETTINGS_ORDER.indexOf(/^<[wm]+:(\w+)/.exec(c)?.[1] ?? '');
    return i < 0 ? SETTINGS_ORDER.length : i;
  };
  const sorted = [...children].sort((a, b) => rank(a) - rank(b));
  if (sorted.join('') === m[2]) return bytes;
  files['word/settings.xml'] = strToU8(xml.replace(m[0], m[1] + sorted.join('') + m[3]));
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Outline, shadow and relief as Word's four toggles, then hidden text (w:vanish), in
// CT_RPr order; false switches a style's off (w:val="0"). Only 'none' writes a relief
// toggle off: LibreOffice reads any off one as no relief, the other one's on beside it included.
function wordEffectToggles(a: TextEffectAttrs): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (a.outline != null) out.outline = !!a.outline;
  if (a.shadow != null) out.shadow = !!a.shadow;
  if (a.relief === 'embossed') out.emboss = true;
  else if (a.relief === 'engraved') out.imprint = true;
  else if (a.relief === 'none') out.emboss = out.imprint = false;
  if (a.hidden != null) out.vanish = !!a.hidden;
  return out;
}

// The docx package has no outline, shadow or w14 option, so they ride a marked w:effect
// (the toggles as letters, the w14 markup URI-encoded after a colon) that patchPackedXml
// swaps for the elements in their schema place.
const FX_MARK = 'edentextFx-';
function libEffects(a: TextEffectAttrs): Writable<IRunStylePropertiesOptions> {
  const t = wordEffectToggles(a);
  const out: Writable<IRunStylePropertiesOptions> = {};
  if (t.emboss != null) out.emboss = t.emboss;
  if (t.imprint != null) out.imprint = t.imprint;
  if (t.vanish != null) out.vanish = t.vanish;
  const w14 = w14EffectsXml(a);
  const code = (t.outline == null ? '' : t.outline ? 'O' : 'o') + (t.shadow == null ? '' : t.shadow ? 'S' : 's')
    + (w14 ? `:${encodeURIComponent(w14)}` : '');
  if (code) out.effect = `${FX_MARK}${code}` as IRunStylePropertiesOptions['effect'];
  return out;
}

// What the package cannot write about a run beyond the effects rides the marked w:effect
// too, as ~code~ before the toggles: the embedding round the run (D, w:dir/w:bdo) and its
// fitted width (F, w:fitText in twips, then its w:id).
function runFxExtras(a: TiptapNode['attrs'] | undefined, charStyle: string | null, marks: NonNullable<TiptapNode['marks']>, blockLang: unknown, blockAsian: unknown): string {
  let out = '';
  const fit = typeof a?.fitTextWidth === 'number' && a.fitTextWidth > 0 ? Math.round(a.fitTextWidth * 20) : 0;
  if (fit) out += `~F${fit}_${Number.isInteger(a?.fitTextId) ? a!.fitTextId : ''}~`;
  const char = charStyle && exportSheet.character[charStyle] ? resolveStyle(exportSheet, charStyle, 'character').text : {};
  const kept = liveRunRaw(a?.docxRunRaw, marks.find((m) => m.type === 'highlight')?.attrs?.color ?? char.highlight ?? runBlockText.highlight, a?.lang ?? blockLang,
    a?.fontFamilyAsian ?? blockAsian ?? char.fontFamilyAsian ?? runBlockText.fontFamilyAsian);
  const raw = [...eastAsianEls(a, charStyle), ...runOffEls(a, charStyle, marks), ...kept];
  if (raw.length) out += `~R${encodeURIComponent(raw.map(rawRunXml).join('')).replace(/~/g, '%7E')}~`;
  if (isBidiEmbed(a?.bidiEmbed)) out += `~D${a.bidiEmbed.slice(0, 1)}${a.bidiEmbed.endsWith('override') ? 'o' : 'e'}~`;
  return out;
}

// A run taking its styles' box, highlight, superscript, lines or letter case off (runBox.ts):
// the package spells none of these offs.
function runOffEls(a: TiptapNode['attrs'] | undefined, charStyle: string | null, marks: TiptapNode['marks'] = []): W14El[] {
  const out: W14El[] = [];
  if (a?.caps === false) out.push({ n: 'caps', a: { val: '0' } }, { n: 'smallCaps', a: { val: '0' } });
  // Small caps over a style's all caps: Word would draw the capitals.
  else if (a?.caps === 'smallCaps') out.push({ n: 'caps', a: { val: '0' } });
  if (a?.noStrike === true && !markPresent(marks, 'strike')) out.push({ n: 'strike', a: { val: '0' } }, { n: 'dstrike', a: { val: '0' } });
  if (a?.noUnderline === true && !markPresent(marks, 'underline')) out.push({ n: 'u', a: { val: 'none' } });
  if (a?.textBorder === 'none') out.push({ n: 'bdr', a: { val: 'nil' } });
  if (marks.some((m) => m.type === 'highlight' && m.attrs?.color === 'transparent')) out.push({ n: 'shd', a: { val: 'clear', color: 'auto', fill: 'auto' } });
  // A run stating its raise in a raised style is on the line (runBox.ts).
  if (a?.textPosition != null && !marks.some((m) => m.type === 'superscript' || m.type === 'subscript')) {
    const chr = charStyle && exportSheet.character[charStyle] ? resolveStyle(exportSheet, charStyle, 'character').text : {};
    const va = chr.vertAlign ?? runBlockText.vertAlign;
    if (va && va !== 'baseline') out.push({ n: 'vertAlign', a: { val: 'baseline' } });
  }
  return out;
}

// Two lines in one, rotated text and animation (utils/eastAsianLayout.ts) as CT_RPr elements,
// w:eastAsianLayout resolved against the run's character and paragraph style (eastAsianForDocx).
function eastAsianEls(a: TiptapNode['attrs'] | undefined, charStyle: string | null): W14El[] {
  const below = [charStyle && exportSheet.character[charStyle] ? resolveStyle(exportSheet, charStyle, 'character').text : {}, runBlockText];
  return eastAsianToDocx(eastAsianForDocx((a ?? {}) as EastAsianProps, below));
}

// The resolved text properties of the paragraph style whose runs are being written.
let runBlockText: TextProps = {};

// Adjacent runs combined alike without a group id are one group, as the editor draws them;
// each such group gets an id of its own past the file's, so DOCX keeps it one.
function stampCombineIds(doc: TiptapNode): TiptapNode {
  let next = 0;
  const scan = (n: TiptapNode) => {
    const id = textCombineIdOf(n.marks?.find((m) => m.type === 'textStyle')?.attrs?.textCombineId);
    if (id != null && id >= next) next = id + 1;
    n.content?.forEach(scan);
  };
  scan(doc);
  const walk = (n: TiptapNode): TiptapNode => {
    if (!n.content) return n;
    let open: { combine: string; id: number } | null = null;
    const content = n.content.map((c) => {
      const ts = c.marks?.find((m) => m.type === 'textStyle');
      const combine = c.type === 'text' ? textCombineOf(ts?.attrs?.textCombine) : null;
      if (!combine || textCombineIdOf(ts?.attrs?.textCombineId) != null) { open = null; return walk(c); }
      if (open?.combine !== combine) open = { combine, id: next++ };
      const id = open.id;
      return { ...c, marks: c.marks!.map((m) => (m === ts ? { ...m, attrs: { ...m.attrs, textCombineId: id } } : m)) };
    });
    return { ...n, content };
  };
  return walk(doc);
}

// w:em's value: none switches a style's marks off.
const wordEmphasis = (e: unknown): string | null => (isEmphasis(e) ? emphasisToWord(e) : e === false ? 'none' : null);

// A style's own, with its marked w:effect carrying what the package cannot write, as a run's does.
function withStyleExtras(run: Writable<IRunStylePropertiesOptions>, t: TextProps, offs: W14El[]): Writable<IRunStylePropertiesOptions> {
  const em = wordEmphasis(t.emphasis);
  if (em) run.emphasisMark = { type: em as 'dot' };
  const raw = [...eastAsianToDocx(t), ...offs];
  if (!raw.length) return run;
  const extra = `~R${encodeURIComponent(raw.map(rawRunXml).join('')).replace(/~/g, '%7E')}~`;
  run.effect = `${FX_MARK}${extra}${String(run.effect ?? FX_MARK).slice(FX_MARK.length)}` as IRunStylePropertiesOptions['effect'];
  return run;
}

function rawRunXml(e: W14El): string {
  const attrs = Object.entries(e.a ?? {}).map(([k, v]) => ` w:${k}="${escapeXml(v)}"`).join('');
  return `<w:${e.n}${attrs}/>`;
}

// CT_RPr's sequence, where a carried element goes among those the package wrote.
const RPR_ORDER = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint',
  'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd',
  'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'];
function placeInRpr(inner: string, els: string): string {
  let out = inner;
  for (const el of els.match(/<w:\w+\b[^>]*\/>/g) ?? []) {
    const rank = RPR_ORDER.indexOf(/^<w:(\w+)/.exec(el)![1]);
    const there = new RegExp(`<w:${RPR_ORDER[rank]}\\b[^>]*?/>`).exec(out)?.[0];
    // The kept pattern holds the shading's fill; a font hint and a language join the run's own.
    if (there) {
      if (el.startsWith('<w:shd ')) out = out.replace(there, () => el);
      const more = /^<w:(?:rFonts|lang)( w:(?:hint|bidi)=)"[^"]*"/.exec(el);
      if (more && !there.includes(more[1])) out = out.replace(there, () => there.replace('/>', el.slice(el.indexOf(' '))));
      continue;
    }
    // The w14 effects close the run properties (their marker moves there later).
    const next = [...out.matchAll(/<(?:(w:)(\w+)\b|w14:)/g)].find((m) => !m[1] || RPR_ORDER.indexOf(m[2]) > rank);
    const at = next?.index ?? out.length;
    out = `${out.slice(0, at)}${el}${out.slice(at)}`;
  }
  return out;
}

// A run carrying an embedding goes into its own w:dir or w:bdo: two embeddings of one
// direction side by side order their text as one would.
function wrapBidiRuns(xml: string): string {
  if (!xml.includes(FX_MARK)) return xml;
  const run = new RegExp(`<w:r(?:\\s[^>]*)?>(?:(?!</?w:r[\\s>])[\\s\\S])*?${FX_MARK}[^"]*?~D([rl])([eo])~(?:(?!</?w:r[\\s>])[\\s\\S])*?</w:r>`, 'g');
  return xml.replace(run, (m, d: string, kind: string) => {
    // A recorded format change's former embedding is no wrapper of the run.
    const change = m.indexOf('<w:rPrChange');
    if (change >= 0 && change < m.indexOf('~D')) return m;
    const el = kind === 'o' ? 'bdo' : 'dir';
    return `<w:${el} w:val="${d === 'r' ? 'rtl' : 'ltr'}">${m.replace(new RegExp(`(${FX_MARK}[^"]*?)~D[rl][eo]~`), '$1')}</w:${el}>`;
  }).replace(new RegExp(`(w:val="${FX_MARK}[^"]*?)~D[rl][eo]~`, 'g'), '$1');
}

// The CT_RPr elements after w:shadow that the package may already have written before
// the marked w:effect; the two toggles go in front of the first.
const AFTER_SHADOW = /<w:(?:emboss|imprint|noProof|snapToGrid|vanish|webHidden|color|spacing|w|kern|position|sz|szCs|highlight|u)\b/;
const W14_AT = '<!--edentextW14:';
const FIT_AT = '<!--edentextFit:';
const RAW_AT = '<!--edentextRaw:';
function placeEffectToggles(xml: string): string {
  if (!xml.includes(FX_MARK)) return xml;
  const placed = xml.replace(new RegExp(`<w:rPr>((?:(?!<w:rPr>)[\\s\\S])*?)<w:effect w:val="${FX_MARK}(?:~F(\\d+)_(\\d*)~)?(?:~R([^~"]*)~)?([oOsS]*)(?::([^"]*))?"/>`, 'g'), (_m, inner: string, fit: string | undefined, fitId: string, raw: string | undefined, code: string, w14?: string) => {
    const toggles = [...code].map((c) => `<w:${c.toLowerCase() === 'o' ? 'outline' : 'shadow'}${c === c.toUpperCase() ? '' : ' w:val="0"'}/>`).join('');
    const at = AFTER_SHADOW.exec(inner)?.index ?? inner.length;
    return `<w:rPr>${raw ? `${RAW_AT}${raw}-->` : ''}${inner.slice(0, at)}${toggles}${inner.slice(at)}${fit ? `${FIT_AT}${fit}_${fitId}-->` : ''}${w14 ? `${W14_AT}${w14}-->` : ''}`;
  }).replace(/<!--edentextFit:(\d+)_(\d*)-->((?:<w:(?:bdr|shd)\b[^>]*\/>)*)/g, (_m, fit: string, id: string, before: string) =>
    `${before}<w:fitText w:val="${fit}"${id ? ` w:id="${id}"` : ''}/>`)
    .replace(/<!--edentextRaw:([^>]*)-->((?:(?!<\/w:rPr>|<w:rPrChange\b)[\s\S])*?)(?=<\/w:rPr>|<w:rPrChange\b)/g,
      (_m, raw: string, rest: string) => placeInRpr(rest, decodeURIComponent(raw)));
  // The w14 elements close the run properties, ahead of a recorded format change.
  return placed.replace(/<!--edentextW14:([^>]*)-->((?:(?!<\/w:rPr>|<w:rPrChange\b)[\s\S])*?)(<\/w:rPr>|<w:rPrChange\b)/g,
    (_m, w14: string, rest: string, end: string) => `${rest}${decodeURIComponent(w14)}${end}`);
}

// A part holding w14 markup or ours declares the namespace ignorable, or a reader without it
// rejects the part.
const W14_ROOT = /<w:(?:document|styles|hdr|ftr|footnotes|endnotes|comments|numbering)\b[^>]*>/;
const declareIgnorable = (xml: string) => declareNs(declareNs(declareNs(xml, 'w14', W14_NS), 'edentext', EDENTEXT_NS), 'w16du', W16DU_NS);
function declareNs(xml: string, prefix: string, uri: string): string {
  if (!xml.includes(`<${prefix}:`) && !xml.includes(` ${prefix}:`)) return xml;
  return xml.replace(W14_ROOT, (tag) => {
    let t = tag;
    if (!t.includes(` xmlns:${prefix}=`)) t = t.replace(/^(<w:\w+)/, `$1 xmlns:${prefix}="${uri}"`);
    if (!/\sxmlns:mc=/.test(t)) t = t.replace(/^(<w:\w+)/, '$1 xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"');
    if (!/\smc:Ignorable="/.test(t)) return t.replace(/^(<w:\w+)/, `$1 mc:Ignorable="${prefix}"`);
    return t.replace(/(\smc:Ignorable=")([^"]*)"/, (m, pre: string, list: string) => list.split(/\s+/).includes(prefix) ? m : `${pre}${prefix} ${list}"`.replace(' "', '"'));
  });
}

// Word has no numbering format for Arabic-Indic digits (its hindiNumbers are Devanagari)
// and shapes a decimal label by its run: such a level goes out decimal and right-to-left.
function arabicIndicLevels(xml: string): string {
  const HINDI = '<w:numFmt w:val="hindiNumbers"/>';
  if (!xml.includes(HINDI)) return xml;
  return xml.replace(/<w:lvl\b[^>]*>[\s\S]*?<\/w:lvl>/g, (lvl) => {
    if (!lvl.includes(HINDI)) return lvl;
    const dec = lvl.replace(HINDI, '<w:numFmt w:val="decimal"/>').replace('<w:rPr/>', '');
    const at = dec.indexOf('<w:rPr>');
    if (at < 0) return dec.replace('</w:lvl>', '<w:rPr><w:rtl/></w:rPr></w:lvl>');
    const tail = dec.slice(at).search(/<w:(?:cs|em|lang|eastAsianLayout|specVanish|oMath)\b|<\/w:rPr>/);
    return `${dec.slice(0, at + tail)}<w:rtl/>${dec.slice(at + tail)}`;
  });
}

// Post-pack pass (runs last) over what the library writes: the effect toggles above,
// a paragraph's w:pBdr sides in the schema's sequence (top, left, bottom, right, between,
// bar), and a page field with no cached result (a reader shows what it finds there).
const PBDR_ORDER = ['w:top', 'w:left', 'w:bottom', 'w:right', 'w:between', 'w:bar'];
// The document's own theme, its table styles and the links to them are settled here too
// (docxTheme.ts, docxTableStyles.ts).
function patchPackedXml(bytes: Uint8Array, carried: readonly string[] = []): Uint8Array {
  const files = unzipSync(bytes);
  let changed = false;
  for (const path of Object.keys(files).filter((p) => /^word\/[^/]*\.xml$/.test(p))) {
    // A line break in an attribute (a description of several lines) is a space to a reader unless named.
    const xml = strFromU8(files[path]), out = boxesAfterTables(xml).replace(/="[^"<>]*[\t\n\r][^"<>]*"/g, (v) => v.replace(/[\t\n\r]/g, (c) => `&#${c.charCodeAt(0)};`));
    if (out !== xml) { files[path] = strToU8(out); changed = true; }
  }
  if (uniqueDocPrIds(files)) changed = true;
  for (const [path, data] of Object.entries(files)) {
    if (!/^word\/.*\.xml$/.test(path)) continue;
    const xml = strFromU8(data);
    // A format change from no formatting of its own still holds the w:rPr the schema requires.
    const sorted = declareIgnorable(docxTimes(placeEffectToggles(wrapBidiRuns(writeCustomNumFmts(arabicIndicLevels(xml)))))).replace(/(<w:r(?:\s[^>]*)?>)<w:rPr><\/w:rPr>/g, '$1').replace(/<w:rPrChange\b([^>]*?)\/>/g, '<w:rPrChange$1><w:rPr/></w:rPrChange>').replaceAll('<w:kern w:val="0pt"/>', '<w:kern w:val="0"/>').replaceAll('<w:spacing w:val="0pt"/>', '<w:spacing w:val="0"/>').replace(/<w:pBdr>([\s\S]*?)<\/w:pBdr>/g, (_m, inner: string) => {
      const sides = inner.match(/<w:(?:top|left|bottom|right|between|bar)\b[^>]*\/>/g) ?? [];
      if (sides.join('') !== inner) return _m;
      const rank = (s: string) => PBDR_ORDER.indexOf(/^<(w:\w+)/.exec(s)![1]);
      return `<w:pBdr>${[...sides].sort((a, b) => rank(a) - rank(b)).join('')}</w:pBdr>`;
    }).replace(/(<w:instrText[^>]*>\s*(?:PAGE|NUMPAGES)\s*<\/w:instrText><w:fldChar w:fldCharType="separate"\/>)(<w:fldChar w:fldCharType="end"\/>)/g, '$1<w:t>1</w:t>$2');
    if (sorted === xml) continue;
    files[path] = strToU8(sorted);
    changed = true;
  }
  if (withTheme(files, carried, strFromU8, strToU8)) changed = true;
  if (linkTableStyles(files, carried, strFromU8, strToU8)) changed = true;
  if (!changed) return bytes;
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// A drawing's wp:docPr id is unique across the document's parts (Word reports the file
// damaged otherwise); the passes number boxes, their pictures and the package's own apart,
// so where two meet every drawing is numbered anew, in part order.
function uniqueDocPrIds(files: Record<string, Uint8Array>): boolean {
  const docPr = /(<wp:docPr\b[^>]*?\sid=")(\d+)(")/g;
  const parts = Object.keys(files).filter((p) => /^word\/[^/]*\.xml$/.test(p)).sort();
  const texts = new Map(parts.map((p) => [p, strFromU8(files[p])]));
  const ids = [...texts.values()].flatMap((xml) => [...xml.matchAll(docPr)].map((m) => m[2]));
  if (new Set(ids).size === ids.length) return false;
  let next = 1;
  for (const [path, xml] of texts) {
    if (!xml.includes('<wp:docPr')) continue;
    files[path] = strToU8(xml.replace(docPr, (_m, a: string, _id: string, b: string) => `${a}${next++}${b}`));
  }
  return true;
}

// Post-pack pass: compatibility options and carried settings (storage/docxCompat.ts), which
// the docx lib cannot write — switches in CT_Compat's order, ahead of the w:compatSetting entries.
function applyCompatDocx(bytes: Uint8Array, flags: string[]): Uint8Array {
  if (!flags.length) return bytes;
  const files = unzipSync(bytes);
  const setBytes = files['word/settings.xml'];
  if (!setBytes) return bytes;
  // The library's own compatibilityMode (15) becomes the opened file's, or goes where it had none.
  const mode = docxCompatMode(flags);
  let xml = strFromU8(setBytes).replace(/<w:compatSetting\b[^>]*\bw:name="compatibilityMode"[^>]*\/>/, () =>
    mode ? `<w:compatSetting w:name="compatibilityMode" w:uri="${WORD_COMPAT_URI}" w:val="${mode}"/>` : '');
  const named = flags.map(carriedSetting).filter((x) => x !== null).filter((x) => x.name !== 'compatibilityMode');
  // A setting the file already holds stays as written; the final pass sorts the new ones in.
  const tops = named.filter((x) => !x.compat && !new RegExp(`<w:${x.name}\\b`).test(xml))
    .map((x) => `<w:${x.name}${carriedAttrs(x).map(([a, v]) => ` w:${a}="${escapeXml(v)}"`).join('')}/>`).join('');
  const elements = orderedCompat(flags.filter((f) => f.startsWith('<'))).map(carriedSettingXml).filter((x) => x !== null)
    .filter((x) => !new RegExp(`<${x.name.includes(':') ? '' : 'w:'}${x.name}\\b`).test(xml)).map((x) => x.xml).join('');
  xml = xml.replace('</w:settings>', () => `${tops}${elements}</w:settings>`);
  // Merged with the switches already there into one run in CT_Compat's order, ahead of the
  // w:compatSetting entries, the carried ones after the file's own.
  const m = /<w:compat\b[^>]*\/>|<w:compat\b[^>]*>([\s\S]*?)<\/w:compat>/.exec(xml);
  const inner = m?.[1] ?? '';
  const there = Array.from(inner.matchAll(/<w:(\w+)\s*\/>/g), (x) => x[1]);
  const rest = inner.replace(/<w:\w+\s*\/>/g, '');
  const own = new Set(Array.from(rest.matchAll(/<w:compatSetting\b[^>]*\bw:name="(\w+)"/g), (x) => x[1]));
  const settings = named.filter((x) => x.compat && !own.has(x.name))
    .map((x) => `<w:compatSetting w:name="${x.name}" w:uri="${WORD_COMPAT_URI}" w:val="${escapeXml(x.val)}"/>`).join('');
  const compat = `<w:compat>${orderedCompat([...there, ...flags]).filter((f) => !carriedSetting(f) && !f.startsWith('<')).map((f) => `<w:${f}/>`).join('')}${rest}${settings}</w:compat>`;
  files['word/settings.xml'] = strToU8(m
    ? xml.slice(0, m.index) + compat + xml.slice(m.index + m[0].length)
    : xml.replace(/(<w:settings\b[^>]*>)/, `$1${compat}`));
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: each w:sectPr with what its section carries (storage/docxSection.ts), once
// the passes before it have written the editor's own children. One entry per group.
function applySectCarriedDocx(bytes: Uint8Array, groups: { carried: string | null | undefined; first: boolean; lead: boolean }[], notes: NoteSettings): Uint8Array {
  if (!groups.some((g) => g.carried)) return bytes;
  const files = unzipSync(bytes);
  if (!files['word/document.xml']) return bytes;
  let i = 0;
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g, (sect) => {
    const g = groups[i++];
    return g?.carried ? mergeDocxSect(sect, g.carried, { ...g, notes }) : sect;
  }));
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: page settings Word keeps document-wide in word/settings.xml, which the
// docx lib does not write: w:mirrorMargins (w:pgMar's left and right are already the
// inner/outer pair), w:gutterAtTop and whether the page border surrounds the zones.
function applySettingFlagsDocx(bytes: Uint8Array, names: string[]): Uint8Array {
  if (!names.length) return bytes;
  const files = unzipSync(bytes);
  const setBytes = files['word/settings.xml'];
  if (!setBytes) return bytes;
  const xml = strFromU8(setBytes);
  const add = names.filter((n) => !new RegExp(`<w:${n}\\b`).test(xml));
  if (!add.length) return bytes;
  // The final pass sorts them into CT_Settings' order.
  files['word/settings.xml'] = strToU8(
    xml.replace(/<w:settings\b[^>]*>/, (open) => open + add.map((n) => `<w:${n}/>`).join('')),
  );
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: the package registers a footnote's pictures in
// word/_rels/footnotes.xml.rels and leaves the endnotes' `rId{file}` placeholders
// unresolved — a drawing no reader can follow. Mint the relationship and fill them in.
function applyEndnoteImagesDocx(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  const xmlBytes = files['word/endnotes.xml'];
  const xml = xmlBytes ? strFromU8(xmlBytes) : '';
  if (!xml.includes('rId{')) return bytes;
  const relsPath = 'word/_rels/endnotes.xml.rels';
  const rels = (files[relsPath] ? strFromU8(files[relsPath]) : `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`)
    .replace(/<Relationships([^>]*)\/>/, '<Relationships$1></Relationships>');
  let next = maxIdIn(rels, /Id="rId(\d+)"/g) + 1;
  const ids = new Map<string, string>();
  const added: string[] = [];
  files['word/endnotes.xml'] = strToU8(xml.replace(/rId\{([^}]+)\}/g, (_m, name: string) => {
    let id = ids.get(name);
    if (!id) {
      id = `rId${next++}`;
      ids.set(name, id);
      added.push(`<Relationship Id="${id}" Type="${R_NS}/image" Target="media/${name}"/>`);
    }
    return id;
  }));
  files[relsPath] = strToU8(rels.replace('</Relationships>', added.join('') + '</Relationships>'));
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: docProps/custom.xml with each custom property's own value type, where
// the library writes every one as a string.
// The user variables of the document being exported (set by buildDocx).
let exportVariables: ReadonlyMap<string, string> = new Map();

// Post-pack pass: the user variables as settings.xml's w:docVars, which DOCVARIABLE reads.
// A variable conditional text reads but the document does not declare goes in empty, as
// the editor reads it: LibreOffice keeps such an IF field the editor's only so.
function applyDocVarsDocx(bytes: Uint8Array, props: DocProperties, doc: TiptapNode): Uint8Array {
  const conds: string[] = [];
  const walk = (n: TiptapNode) => {
    if (n.type === 'conditionalText') conds.push(String(n.attrs?.condition ?? ''));
    n.content?.forEach(walk);
  };
  walk(doc);
  const declared = props.variables ?? [];
  const all = [...declared, ...undeclaredConditionVars(conds, new Set(declared.map((v) => v.name))).map((name) => ({ name, value: '' }))];
  if (!all.length) return bytes;
  const files = unzipSync(bytes);
  const settings = files['word/settings.xml'];
  if (!settings) return bytes;
  const vars = all.map((v) => `<w:docVar w:name="${escapeXml(v.name)}" w:val="${escapeXml(v.value)}"/>`).join('');
  files['word/settings.xml'] = strToU8(strFromU8(settings).replace('</w:settings>', () => `<w:docVars>${vars}</w:docVars></w:settings>`));
  const notes = variableNotesDocx(declared);
  if (notes) addCustomXml(files, VARIABLE_NOTES_ID, VARIABLE_NOTES_NS, notes);
  return zipSync(files);
}

// Post-pack pass: a field whose instruction holds nested fields (NEST_OPEN instr NEST_SEP
// result NEST_CLOSE, conditional text's IF) becomes a complex field with the nested ones
// as complex fields inside its instruction, as Word writes them.
function applyNestedFieldsDocx(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  let changed = false;
  const fld = (type: string, rPr = '') => `<w:r>${rPr}<w:fldChar w:fldCharType="${type}"/></w:r>`;
  const instrRuns = (instr: string): string => {
    let out = '', i = 0, plain = '';
    const flush = () => { if (plain) out += `<w:r><w:instrText xml:space="preserve">${plain}</w:instrText></w:r>`; plain = ''; };
    while (i < instr.length) {
      if (instr[i] !== NEST_OPEN) { plain += instr[i++]; continue; }
      let depth = 0, sep = -1, j = i;
      for (; j < instr.length; j++) {
        if (instr[j] === NEST_OPEN) depth++;
        else if (instr[j] === NEST_SEP && depth === 1 && sep < 0) sep = j;
        else if (instr[j] === NEST_CLOSE && --depth === 0) break;
      }
      flush();
      const inner = instr.slice(i + 1, sep < 0 ? j : sep);
      const result = sep < 0 ? '' : instr.slice(sep + 1, j);
      out += fld('begin') + instrRuns(` ${inner} `) + fld('separate') + (result ? `<w:r><w:t xml:space="preserve">${result}</w:t></w:r>` : '') + fld('end');
      i = j + 1;
    }
    flush();
    return out;
  };
  for (const part of textParts(files)) {
    const xml = strFromU8(files[part]);
    if (!xml.includes(NEST_OPEN)) continue;
    changed = true;
    files[part] = strToU8(xml.replace(/<w:fldSimple w:instr="([^"]*)"[^>]*>([\s\S]*?)<\/w:fldSimple>/g, (m, instr: string, result: string) =>
{
      if (!instr.includes(NEST_OPEN)) return m;
      // The result's look on the field's own runs too: an empty result has none to say it.
      const rPr = /^<w:r(?: [^>]*)?>(<w:rPr>(?:(?!<\/w:r>)[\s\S])*<\/w:rPr>)/.exec(result)?.[1] ?? '';
      return fld('begin', rPr) + instrRuns(` ${instr} `) + fld('separate', rPr) + result + fld('end', rPr);
    }));
  }
  return changed ? zipSync(files) : bytes;
}

function applyCustomPropsDocx(bytes: Uint8Array, props: DocProperties): Uint8Array {
  if (!props.custom?.length) return bytes;
  const files = unzipSync(bytes);
  if (!files['docProps/custom.xml']) return bytes;
  files['docProps/custom.xml'] = strToU8(customPropsDocx(props.custom));
  return zipSync(files);
}

// Post-pack pass: a sans or mono class the document declares for a family goes into the
// font table, which LibreOffice substitutes a missing family by; serif is its default. What
// the opened file's table said of a font the document still names (`carried`) joins it.
function applyFontTableDocx(bytes: Uint8Array, sheet: StyleSheet, carried: readonly string[]): Uint8Array {
  const entries = orderedCompat(carried).map(carriedFont).filter((f) => f !== null);
  if (!sheet.fontClasses && !entries.length) return bytes;
  const files = unzipSync(bytes);
  const tableBytes = files['word/fontTable.xml'];
  if (!tableBytes) return bytes;
  const parts = Object.keys(files).filter((k) => /^word\/(?!fontTable)[^/]+\.xml$/.test(k)).map((k) => strFromU8(files[k])).join('');
  const named = (re: RegExp) => new Set([...parts.matchAll(re)].map((m) => m[1]));
  const used = named(/w:(?:ascii|hAnsi|eastAsia|cs|font)="([^"]*)"/g);
  const latin = named(/w:(?:ascii|hAnsi)="([^"]*)"/g);
  const table = new Map(entries.map((f) => [f.name, f.props]));
  for (const [name, cls] of Object.entries(sheet.fontClasses ?? {})) {
    if (!latin.has(escapeXml(name)) || fontClass(name, sheet.fontClasses) === 'serif') continue;
    const val = (prop: string, v: string) => ({ name: prop, attrs: { val: v }, kids: [] });
    const own = [val('family', cls === 'mono' ? 'modern' : 'swiss'), val('pitch', cls === 'mono' ? 'fixed' : 'variable')];
    const had = table.get(name);
    // The class is the family's, and a mono one the pitch's too; the rest stays as carried.
    const props = [...own.filter((p) => cls === 'mono' || p.name === 'family' || !had?.some((h) => h.name === 'pitch')), ...had ?? []];
    table.set(name, props.filter((p, i) => props.findIndex((x) => x.name === p.name) === i));
  }
  const fonts = [...table].filter(([name]) => used.has(escapeXml(name))).map(([name, props]) => carriedFontXml({ name, props }));
  if (!fonts.length) return bytes;
  files['word/fontTable.xml'] = strToU8(strFromU8(tableBytes).replace(/<w:fonts([^>]*)\/>/, '<w:fonts$1></w:fonts>').replace('</w:fonts>', fonts.join('') + '</w:fonts>'));
  return zipSync(files);
}

// Post-pack pass: the fonts the opened file carried, embedded again. A Word font part is
// obfuscated with a key of its own — the same XOR the importer undoes — so each cut gets a
// fresh GUID, a relationship, and its <w:embed…> inside the family's <w:font>.
function applyEmbeddedFontsDocx(bytes: Uint8Array, fonts: EmbeddedFont[]): Uint8Array {
  if (!fonts.length) return bytes;
  const files = unzipSync(bytes);
  const relsPath = 'word/_rels/fontTable.xml.rels';
  const tableBytes = files['word/fontTable.xml'];
  if (!tableBytes || !files[relsPath]) return bytes;
  const rels = strFromU8(files[relsPath]).replace(/<Relationships([^>]*)\/>/, '<Relationships$1></Relationships>');
  let next = maxIdIn(rels, /Id="rId(\d+)"/g) + 1;
  const added: string[] = [];
  // CT_Font is a sequence, so a family's cuts are written in this order.
  const CUTS = ['embedRegular', 'embedBold', 'embedItalic', 'embedBoldItalic'];
  const byFamily = new Map<string, [number, string][]>();
  fonts.forEach((font, i) => {
    const name = `font${i + 1}.odttf`;
    // getRandomValues, unlike randomUUID, exists outside a secure context too.
    const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const key = `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}}`;
    files[`word/fonts/${name}`] = deobfuscateOdttf(font.data.slice(), key) as Uint8Array<ArrayBuffer>;
    added.push(`<Relationship Id="rId${next}" Type="${R_NS}/font" Target="fonts/${name}"/>`);
    const rank = font.weight === 'bold' ? (font.style === 'italic' ? 3 : 1) : (font.style === 'italic' ? 2 : 0);
    const list = byFamily.get(font.family) ?? [];
    list.push([rank, `<w:${CUTS[rank]} r:id="rId${next++}" w:fontKey="${key}"/>`]);
    byFamily.set(font.family, list);
  });

  let table = strFromU8(tableBytes).replace(/<w:fonts([^>]*)\/>/, '<w:fonts$1></w:fonts>');
  for (const [family, cuts] of byFamily) {
    const name = escapeXml(family);
    const xml = cuts.sort((a, b) => a[0] - b[0]).map(([, x]) => x).join('');
    const quoted = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const empty = new RegExp(`<w:font w:name="${quoted}"([^>]*)/>`);
    const open = new RegExp(`(<w:font w:name="${quoted}"[^>]*>[\\s\\S]*?)</w:font>`);
    if (empty.test(table)) table = table.replace(empty, (_m, attrs: string) => `<w:font w:name="${name}"${attrs}>${xml}</w:font>`);
    else if (open.test(table)) table = table.replace(open, (_m, head: string) => `${head}${xml}</w:font>`);
    else table = table.replace('</w:fonts>', () => `<w:font w:name="${name}">${xml}</w:font></w:fonts>`);
  }
  files['word/fontTable.xml'] = strToU8(table);
  files[relsPath] = strToU8(rels.replace('</Relationships>', added.join('') + '</Relationships>'));

  const ct = files['[Content_Types].xml'] && strFromU8(files['[Content_Types].xml']);
  if (ct && !ct.includes('Extension="odttf"')) {
    files['[Content_Types].xml'] = strToU8(ct.replace(/(<Types\b[^>]*>)/,
      '$1<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>'));
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: the page's own decoration. Word keeps the background on w:document
// (switched on in settings.xml), the border in every w:sectPr, and the watermark as a
// VML fontwork shape in each header part — the shapes LibreOffice writes, probed.
// `marks`: the watermark each w:sectPr's pages show, by kind.
function applyPageDecorDocx(bytes: Uint8Array, decor: PageDecor, borders: (PageBorder | null)[], marks: ((kind: MarkKind) => PageMark | null)[], widthPt: number, heightPt: number): Uint8Array {
  const files = unzipSync(bytes);
  const docBytes = files['word/document.xml'];
  if (!docBytes) return bytes;
  let doc = strFromU8(docBytes);

  if (decor.background) {
    const color = decor.background.replace('#', '').toUpperCase();
    doc = doc.replace(/(<w:document\b[^>]*>)/, `$1<w:background w:color="${color}"/>`);
    const setBytes = files['word/settings.xml'];
    // Without this Word stores the colour but paints nothing. The docx package already
    // writes one; a duplicate breaks the CT_Settings sequence and Word repairs the file.
    if (setBytes) {
      const settings = strFromU8(setBytes);
      if (!settings.includes('<w:displayBackgroundShape')) {
        files['word/settings.xml'] = strToU8(
          settings.replace(/(<w:settings\b[^>]*>)/, '$1<w:displayBackgroundShape/>'),
        );
      }
    }
  }

  const bordersXml = (border: PageBorder): string => {
    // w:sz is eighths of a point, w:space whole points from the text or the page's edge.
    const spaces = borderPaddings(border).map((cm) => Math.min(31, Math.round((cm / 2.54) * 72)));
    const [top, right, bottom, left] = borderSides(border).map((s, i) => {
      if (!s) return '';
      const { style, size } = docxLine({ widthPt: s.widthPt, line: s.line ?? 'solid' });
      return `<w:${['top', 'right', 'bottom', 'left'][i]} w:val="${style}" w:sz="${size}" w:space="${spaces[i]}" w:color="${s.color.replace('#', '').toUpperCase()}"/>`;
    });
    const display = border.pages === 'first' ? 'firstPage' : border.pages === 'rest' ? 'notFirstPage' : 'allPages';
    return `<w:pgBorders w:display="${display}" w:offsetFrom="${border.from ?? 'text'}">`
      + `${top}${left}${bottom}${right}</w:pgBorders>`;
  };
  if (borders.some(Boolean)) {
    // One w:sectPr per group. Its children have a fixed order: put ahead of the header
    // references, LibreOffice's reader drops those instead (probed).
    let i = 0;
    doc = doc.replace(/<w:pgMar\b[^>]*\/>(?:<w:paperSrc\b[^>]*\/>)?/g, (m) => {
      const border = borders[i++];
      return border ? `${m}${bordersXml(border)}` : m;
    });
  }

  files['word/document.xml'] = strToU8(doc);

  // Each header part belongs to one w:sectPr and one kind of page.
  const rels = strFromU8(files['word/_rels/document.xml.rels'] ?? new Uint8Array());
  const partMarks = new Map<string, PageMark>();
  Array.from(doc.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)).forEach(([sect], i) => {
    for (const [ref] of sect.matchAll(/<w:headerReference\b[^>]*>/g)) {
      const mark = marks[i]?.((/w:type="(first|even)"/.exec(ref)?.[1] as MarkKind) ?? 'default');
      const rid = /r:id="([^"]+)"/.exec(ref)?.[1];
      const target = Array.from(rels.matchAll(/<Relationship\b[^>]*>/g)).find((r) => r[0].includes(`Id="${rid}"`))?.[0];
      const path = target && /\bTarget="([^"]+)"/.exec(target)?.[1];
      if (mark && path) partMarks.set(`word/${path}`, mark);
    }
  });
  for (const [path, { watermark: wm }] of partMarks) {
    if (wm?.text) {
      const shape = watermarkVml(wm, widthPt, heightPt);
      const xml = strFromU8(files[path]);
      if (xml.includes(WATERMARK_NAME)) continue;
      // The shape has to sit inside a paragraph — as a child of w:hdr it is dropped
      // without a word. An empty zone serializes as a self-closed <w:p/>.
      files[path] = strToU8(xml.replace(/<w:p\b[^>]*\/>|(<w:p\b[^>]*>(?:<w:pPr>.*?<\/w:pPr>)?)/,
        (m, opening: string | undefined) =>
          opening ? `${opening}<w:r>${shape}</w:r>` : `<w:p><w:r>${shape}</w:r></w:p>`));
    }
  }

  const pictures = new Map<string, [PictureMark, string[]]>();
  for (const [path, { picture }] of partMarks) if (picture) {
    const key = JSON.stringify(picture);
    pictures.set(key, [picture, [...(pictures.get(key)?.[1] ?? []), path]]);
  }
  let nth = 0;
  for (const [pic, paths] of pictures.values()) addPictureMarkDocx(files, pic, paths, nth++ ? String(nth) : '', widthPt, heightPt);

  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// A picture bullet's level went through the numbering as a bullet with a stand-in char
// (utils/pictureBullet.ts); here it becomes a w:numPicBullet, a VML picture of the level's
// size through numbering.xml's relationships, and the level's w:lvlPicBulletId.
const PICTURE_BULLET_TEXT = /<w:lvlText w:val="([\u{F0000}-\u{FFFFD}])"\s*\/>/gu;
function applyPictureBulletsDocx(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  const numbering = files['word/numbering.xml'] && strFromU8(files['word/numbering.xml']);
  if (!numbering || !/w:val="[\u{F0000}-\u{FFFFD}]"/u.test(numbering)) return bytes;
  const ids = new Map<string, number>();
  const bullets: string[] = [];
  const relsPath = 'word/_rels/numbering.xml.rels';
  let rels = openRels(files[relsPath] && strFromU8(files[relsPath]));
  let types = files['[Content_Types].xml'] ? strFromU8(files['[Content_Types].xml']) : '';
  const round = (v: number) => Math.round(v * 10) / 10;
  let xml = numbering.replace(PICTURE_BULLET_TEXT, (whole, ch: string) => {
    const pic = pictureBulletOf(ch);
    const data = pic && pictureBulletFile(pic, 'docx');
    if (!pic || !data) return '<w:lvlText w:val="•"/>';
    let id = ids.get(ch);
    if (id == null) {
      id = ids.size;
      ids.set(ch, id);
      const media = `media/edenBullet${id + 1}.${data.ext}`;
      files[`word/${media}`] = data.bytes as Uint8Array<ArrayBuffer>;
      const rid = `rIdEdenBullet${id + 1}`;
      rels = rels.replace('</Relationships>',
        `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${media}"/></Relationships>`);
      if (types && !new RegExp(`Extension="${data.ext}"`, 'i').test(types)) {
        types = types.replace(/(<Types\b[^>]*>)/, `$1<Default Extension="${data.ext}" ContentType="${data.mime}"/>`);
      }
      const { w, h } = pictureBulletSize(pic);
      bullets.push(`<w:numPicBullet w:numPicBulletId="${id}"><w:pict>`
        + (id === 0 ? '<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f"><v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>' : '')
        + `<v:shape id="_x0000_i${1025 + id}" type="#_x0000_t75" style="width:${round(w)}pt;height:${round(h)}pt" o:bullet="t">`
        + `<v:imagedata r:id="${rid}" o:title=""/></v:shape></w:pict></w:numPicBullet>`);
    }
    return `${whole}<w:lvlPicBulletId w:val="${id}"/>`.replace(/w:val="[\u{F0000}-\u{FFFFD}]"/u, 'w:val="•"');
  });
  if (!bullets.length) {
    files['word/numbering.xml'] = strToU8(xml);
  } else {
    xml = xml.replace(/<w:numbering\b[^>]*>/, (open) => {
      let tag = open;
      for (const [prefix, uri] of [['v', 'urn:schemas-microsoft-com:vml'], ['o', 'urn:schemas-microsoft-com:office:office'],
        ['r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships']]) {
        if (!tag.includes(`xmlns:${prefix}=`)) tag = tag.replace(/>$/, ` xmlns:${prefix}="${uri}">`);
      }
      return tag + bullets.join('');
    });
    files['word/numbering.xml'] = strToU8(xml);
    files[relsPath] = strToU8(rels);
    if (types) files['[Content_Types].xml'] = strToU8(types);
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Word's picture watermark: a VML picture named WordPictureWatermark in a header part,
// centred on the margins behind the text; a washout is gain 0.3 over black level 0.35.
const PICTURE_MARK_NAME = 'WordPictureWatermark';
function addPictureMarkDocx(files: Record<string, Uint8Array>, pic: PictureMark, paths: string[], nth: string, widthPt: number, heightPt: number): void {
  // The file's own metafile where it kept one, else the picture shown.
  const kept = keptPictureFor(pic, 'docx');
  const m = kept ? null : /^data:image\/([a-z+]+);base64,(.*)$/i.exec(pic.src);
  if (!kept && !m) return;
  const ext = kept?.ext ?? (m![1].toLowerCase() === 'jpeg' ? 'jpg' : m![1].toLowerCase().replace('+xml', ''));
  const media = `media/edenPictureMark${nth}.${ext}`;
  files[`word/${media}`] = kept?.bytes ?? Uint8Array.from(atob(m![2]), (c) => c.charCodeAt(0));
  ensureImageType(files, ext, kept?.mime ?? `image/${m![1].toLowerCase()}`);
  const size = pictureMarkSize(pic, widthPt, heightPt);
  const round = (v: number) => Math.round(v * 10) / 10;
  const shape = (rid: string, n: number) => '<w:pict>'
    + '<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" filled="f" stroked="f"><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>'
    + `<v:shape id="${PICTURE_MARK_NAME}${n}" o:spid="_x0000_s${3000 + n}" type="#_x0000_t75" style="position:absolute;margin-left:0;margin-top:0;`
    + `width:${round(size.w)}pt;height:${round(size.h)}pt;z-index:-251657216;mso-position-horizontal:center;mso-position-horizontal-relative:margin;`
    + 'mso-position-vertical:center;mso-position-vertical-relative:margin" o:allowincell="f">'
    + `<v:imagedata r:id="${rid}" o:title=""${pic.washout ? ' gain="19661f" blacklevel="22938f"' : ''}/></v:shape></w:pict>`;
  let n = 0;
  for (const path of paths) {
    const part = /^word\/(header\d*\.xml)$/.exec(path);
    if (!part) continue;
    const xml = strFromU8(files[path]);
    if (xml.includes(PICTURE_MARK_NAME)) continue;
    const relsPath = `word/_rels/${part[1]}.rels`;
    const rels = openRels(files[relsPath] && strFromU8(files[relsPath]));
    const rid = 'rIdEdenMark';
    files[relsPath] = strToU8(rels.replace('</Relationships>',
      `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${media}"/></Relationships>`));
    const run = `<w:r>${shape(rid, ++n)}</w:r>`;
    // Inside a paragraph, as the text watermark: a pict hung off w:hdr is dropped.
    files[path] = strToU8(xml.replace(/<w:p\b[^>]*\/>|(<w:p\b[^>]*>(?:<w:pPr>.*?<\/w:pPr>)?)/,
      (_whole, opening: string | undefined) => (opening ? `${opening}${run}` : `<w:p>${run}</w:p>`)));
  }
}

// Post-pack pass: fold + punch marks as named VML lines in every header part — the one
// place that repeats on every page — positioned from the page corner like the watermark.
function applyFoldMarksDocx(bytes: Uint8Array, on: boolean, pageWidthMm: number): Uint8Array {
  if (!on) return bytes;
  const files = unzipSync(bytes);
  const pt = (mm: number) => Math.round((mm / 25.4) * 72 * 100) / 100;
  const line = (id: string, xMm: number, mm: number, lenMm: number) =>
    `<v:line id="${id}" o:allowincell="f"` +
    ` style="position:absolute;mso-position-horizontal-relative:page;mso-position-vertical-relative:page;mso-wrap-style:none"` +
    ` from="${pt(xMm)}pt,${pt(mm)}pt" to="${pt(xMm + lenMm)}pt,${pt(mm)}pt"` +
    ` strokecolor="black" strokeweight=".72pt"><w10:wrap type="none"/></v:line>`;
  // Fold marks on both edges; the punch mark only left, where the pages are filed.
  const rightX = pageWidthMm - MARK_START_MM - FOLD_MARK_LEN_MM;
  const shapes = '<w:pict>'
    + FOLD_MARK_MM.map((mm, i) =>
      line(`${FOLD_MARK_NAME}${i + 1}`, MARK_START_MM, mm, FOLD_MARK_LEN_MM)
      + line(`${FOLD_MARK_NAME}${i + 1}R`, rightX, mm, FOLD_MARK_LEN_MM)).join('')
    + line(`${FOLD_MARK_NAME}Punch`, MARK_START_MM, PUNCH_MARK_MM, PUNCH_MARK_LEN_MM) + '</w:pict>';
  let changed = false;
  for (const path of Object.keys(files)) {
    if (!/^word\/header\d*\.xml$/.test(path)) continue;
    const xml = strFromU8(files[path]);
    if (xml.includes(FOLD_MARK_NAME)) continue;
    // Inside a paragraph, like the watermark: as a child of w:hdr the pict is dropped.
    files[path] = strToU8(xml.replace(/<w:p\b[^>]*\/>|(<w:p\b[^>]*>(?:<w:pPr>.*?<\/w:pPr>)?)/,
      (m, opening: string | undefined) =>
        opening ? `${opening}<w:r>${shapes}</w:r>` : `<w:p><w:r>${shapes}</w:r></w:p>`));
    changed = true;
  }
  if (!changed) return bytes;
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

const WATERMARK_NAME = 'PowerPlusWaterMarkObject';

// Word has the `_x0000_t136` WordArt preset built in; LibreOffice resolves the shape's
// type only when the definition travels with it (probed: without this the watermark is
// silently dropped), so it is written out the way LibreOffice writes it itself.
const WATERMARK_SHAPETYPE =
  '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800"' +
  ' path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas>' +
  '<v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/>' +
  '<v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/>' +
  '<v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/>' +
  '<v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/>' +
  '<v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas>' +
  '<v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800"' +
  ' o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/>' +
  '<v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles>' +
  '<o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>';

// Word's WordArt shape for a watermark: the `_x0000_t136` preset, positioned relative to
// the margins and centred, which is what makes it sit behind the whole page.
function watermarkVml(wm: Watermark, widthPt: number, heightPt: number): string {
  const size = watermarkSize(wm, widthPt), w = Math.round(size.w * 10) / 10, h = Math.round(size.h * 10) / 10;
  // VML counts rotation clockwise, the dialog counter-clockwise.
  const rotation = ((-wm.angle % 360) + 360) % 360;
  const opacity = Math.round((1 - wm.transparency / 100) * 100) / 100;
  const style = `position:absolute;margin-left:0pt;margin-top:${Math.round((heightPt - h) / 2 * 10) / 10}pt;`
    + `width:${w}pt;height:${h}pt;${wm.trim ? 'mso-wrap-style:none;v-text-anchor:middle;' : ''}rotation:${rotation};`
    + 'mso-position-horizontal:center;mso-position-horizontal-relative:margin;'
    + 'mso-position-vertical:center;mso-position-vertical-relative:margin';
  return '<w:pict>' + WATERMARK_SHAPETYPE
    + `<v:shape id="${WATERMARK_NAME}" o:spid="_x0000_s2049" type="#_x0000_t136" adj="10800"`
    + ` fillcolor="${wm.color}" stroked="f" o:allowincell="f" style="${style}">`
    + '<v:path textpathok="t"/>'
    + `<v:textpath on="t" fitshape="t" string="${escapeXml(wm.text)}"`
    + ` style="font-family:&quot;${escapeXml(wm.font)}&quot;;font-size:1pt"${wm.trim ? ' trim="t"' : ''}/>`
    + `<v:fill type="solid" opacity="${opacity}"/><w10:wrap type="none"/></v:shape></w:pict>`;
}

// Word's num-format ids for the five ODF ones.
const DOCX_NUM_FMT: Record<string, string> = {
  '1': 'decimal', a: 'lowerLetter', A: 'upperLetter', aa: 'lowerLetter', AA: 'upperLetter', i: 'lowerRoman', I: 'upperRoman', '*': 'chicago',
  '01, 02, 03, ...': 'decimalZero',
};

// Post-pack pass: <w:footnotePr>/<w:endnotePr>, which the docx package does not expose.
// Word keeps the document's in settings.xml, LibreOffice reads a section's alone, so
// every w:sectPr repeats them (ahead of w:type, in the element's fixed order).
function applyNotePrDocx(bytes: Uint8Array, notes: NoteSettings): Uint8Array {
  const files = unzipSync(bytes);
  const setBytes = files['word/settings.xml'];
  if (!setBytes) return bytes;
  const block = (kind: NoteKind) => {
    const s = notes[kind];
    const tag = kind === 'footnote' ? 'footnotePr' : 'endnotePr';
    // Word's restart values; it has no per-chapter one, so 'chapter' takes 'eachSect' as
    // LibreOffice's export does.
    const restart = s.restart === 'page' ? 'eachPage' : s.restart === 'chapter' || s.restart === 'section' ? 'eachSect' : 'continuous';
    const pos = kind === 'footnote'
      ? `<w:pos w:val="${s.position === 'document' ? 'docEnd' : s.docxPos ?? 'pageBottom'}"/>`
      : `<w:pos w:val="${s.docxPos === 'sectEnd' ? 'sectEnd' : 'docEnd'}"/>`;
    const own = s.numFormat === '1' ? carriedFormat(s.docxFormat) : '';
    return `<w:${tag}>${pos}${own || `<w:numFmt w:val="${DOCX_NUM_FMT[s.numFormat] ?? 'decimal'}"/>`}`
      + `<w:numStart w:val="${Math.max(1, s.startAt)}"/><w:numRestart w:val="${restart}"/></w:${tag}>`;
  };
  files['word/settings.xml'] = strToU8(
    strFromU8(setBytes).replace(/(<w:settings\b[^>]*>)/, `$1${block('footnote')}${block('endnote')}`),
  );
  const docBytes = files['word/document.xml'];
  if (docBytes) {
    files['word/document.xml'] = strToU8(strFromU8(docBytes).replace(
      /<w:sectPr\b[^>]*>(?:<w:(?:header|footer)Reference\b[^>]*\/>)*/g, (m) => `${m}${block('footnote')}${block('endnote')}`));
  }
  // Word sets a separator as its paragraph stands, in the default style: another side is stated.
  const styles = strFromU8(files['word/styles.xml'] ?? new Uint8Array());
  const base = [/<w:style [^>]*w:styleId="Normal"[^>]*>[\s\S]*?<\/w:style>/, /<w:pPrDefault>[\s\S]*?<\/w:pPrDefault>/]
    .map((re) => re.exec(styles)?.[0] ?? '');
  const tag = (name: string) => base.map((x) => new RegExp(`<w:${name}(?: w:val="(\\w+)")?/>`).exec(x)).find(Boolean);
  const bidi = tag('bidi'), rtl = !!bidi && !/^(?:0|false|off)$/.test(bidi[1] ?? ''), edge = tag('jc')?.[1] ?? '';
  const side = edge === 'center' ? 'center' : /^(?:right|end)$/.test(edge) !== rtl ? 'right' : 'left';
  if (side !== notes.separator.align) for (const kind of ['footnote', 'endnote'] as const) {
    const part = files[`word/${kind}s.xml`];
    if (part) files[`word/${kind}s.xml`] = strToU8(strFromU8(part).replace(
      /(<w:(?:foot|end)note w:type="(?:continuationS|s)eparator"[^>]*><w:p><w:pPr>)(<w:spacing\b[^>]*\/>)/g,
      (_m, open: string, spacing: string) => `${open}<w:bidi w:val="0"/>${spacing}<w:jc w:val="${notes.separator.align}"/>`));
  }
  // A separator without its rule is an empty paragraph.
  for (const [kind, mark, bare] of [
    ['footnote', 'separator', !notes.separator.relWidthPercent], ['footnote', 'continuationSeparator', notes.footnote.bareContinuation],
    ['endnote', 'separator', notes.endnote.bareSeparator], ['endnote', 'continuationSeparator', notes.endnote.bareContinuation],
  ] as const) {
    const part = files[`word/${kind}s.xml`];
    if (bare && part) files[`word/${kind}s.xml`] = strToU8(strFromU8(part).replace(new RegExp(`<w:${mark}\\s*(?:/>|></w:${mark}>)`, 'g'), ''));
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: the bookmark a NOTEREF field points at. Word marks the note's own
// reference mark inside footnotes.xml, not the anchor in the text, so the range is
// planted around the run holding <w:footnoteRef/> — the docx package has no hook there.
function applyNoteBookmarksDocx(bytes: Uint8Array): Uint8Array {
  if (!docNoteBookmarks.size) return bytes;
  const files = unzipSync(bytes);
  let id = 900000;
  for (const [noteId, name] of docNoteBookmarks) {
    const note = docNoteIds.get(noteId);
    const path = note ? `word/${note.kind}s.xml` : '';
    if (!note || !files[path]) continue;
    const bm = id++;
    const run = `<w:r>(?:(?!</w:r>)[\\s\\S])*?<w:${note.kind}Ref/>(?:(?!</w:r>)[\\s\\S])*?</w:r>`;
    files[path] = strToU8(strFromU8(files[path]).replace(
      new RegExp(`(<w:${note.kind} w:id="${note.id}"[^>]*>[\\s\\S]*?)(${run})`),
      (_m, before: string, ref: string) => `${before}<w:bookmarkStart w:id="${bm}" w:name="${escapeXml(name)}"/>${ref}<w:bookmarkEnd w:id="${bm}"/>`));
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: a custom note mark (w:customMarkFollows), which the docx package
// cannot express. The anchor's reference gains the flag plus the literal character,
// and the note text shows the same character where <w:footnoteRef/> always sits.
function applyNoteMarksDocx(bytes: Uint8Array): Uint8Array {
  const marked = [...docNoteIds.values()].filter((n) => n.label);
  if (!marked.length) return bytes;
  const files = unzipSync(bytes);
  const patch = (path: string, from: RegExp, to: string) => {
    if (files[path]) files[path] = strToU8(strFromU8(files[path]).replace(from, to));
  };
  for (const n of marked) {
    const mark = `<w:t>${escapeXml(n.label!)}</w:t>`;
    patch('word/document.xml',
      new RegExp(`<w:${n.kind}Reference w:id="${n.id}"/>`),
      `<w:${n.kind}Reference w:customMarkFollows="1" w:id="${n.id}"/>${mark}`);
    patch(`word/${n.kind}s.xml`,
      new RegExp(`(<w:${n.kind} w:id="${n.id}">(?:(?!</w:${n.kind}>)[\\s\\S])*?)<w:${n.kind}Ref/>`),
      `$1${mark}`);
  }
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: a right-to-left section is <w:bidi/> in its w:sectPr, which the docx
// package does not expose (it has the paragraph-level flag only). One entry per group.
function applyBidiDocx(bytes: Uint8Array, rtl: boolean[]): Uint8Array {
  if (!rtl.some(Boolean)) return bytes;
  const files = unzipSync(bytes);
  const docBytes = files['word/document.xml'];
  if (!docBytes) return bytes;
  let i = 0;
  files['word/document.xml'] = strToU8(
    // The schema places w:bidi after w:textDirection and before these trailing children.
    strFromU8(docBytes).replace(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g, (sect) => {
      if (!rtl[i++]) return sect;
      const at = sect.search(/<w:(?:rtlGutter|docGrid|printerSettings|sectPrChange)\b|<\/w:sectPr>$/);
      return `${sect.slice(0, at)}<w:bidi/>${sect.slice(at)}`;
    }),
  );
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// A paragraph frame as the marker payload ('w=2835 hRule=exact'), in CT_FramePr's order, and
// that payload as the element.
function framePrPayload(v: unknown): string {
  const frame = normalizeFramePr(v);
  return frame ? FRAME_PR_KEYS.filter((k) => frame[k] != null).map((k) => `${k}=${frame[k]}`).join(' ') : '';
}
function framePrXml(payload: string): string {
  return `<w:framePr ${payload.split(' ').map((kv) => `w:${kv.replace('=', '="')}"`).join(' ')}/>`;
}

// A block's carried properties, and for a style with character indents the zeros that let the
// block's own indents count, as a count wins over a length.
function blockRawPayload(attrs: TiptapNode['attrs']): string {
  // A top rule set on the block is its between line as well.
  const topped = (attrs?.borderTop ?? 'none') !== 'none';
  return paraRawPayload(topped ? withoutParaRaw(attrs?.docxParaRaw as string | null, ['pBdr/between']) : attrs?.docxParaRaw, attrs ?? {});
}
// The earlier w:pPr has no marker of its own for the block's grid and hyphenation switches.
function oldRawPayload(attrs: TiptapNode['attrs']): string {
  return [blockRawPayload(attrs), attrs?.snapToGrid === false ? 'snapToGrid:val=0' : '', attrs?.noHyphenation === true ? 'suppressAutoHyphens:val=1' : ''].filter(Boolean).join(';');
}
function indentCharsOff(node: TiptapNode): string {
  const attrs = node.attrs ?? {};
  const style = paraRawIndents(resolveStyle(exportSheet, styleOf(node)).para.docxParaRaw);
  const own = { left: attrs.indent, right: attrs.indentRight, first: attrs.indentFirst, hanging: attrs.indentFirst };
  return style.filter((k) => own[/^[a-z]+/.exec(k)![0] as keyof typeof own] != null).map((k) => `${k}=0`).join(' ');
}

const FURTHER_NUMPR = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>';
// The same in a text box, whose paragraphs are in the package before applyParagraphFlagsDocx.
const TXBX_FURTHER = `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${FURTHER}"/></w:numPr>`;
// A block that turns its style's number off names no level, which tells it from an item's
// further paragraph where it stands at the item's text (import: continuedLevel).
const NO_NUMPR = '<w:numPr><w:numId w:val="0"/></w:numPr>';

// Paragraph flags the docx package does not expose, each with the w:pPr children that
// follow it in CT_PPrBase — Word's schema is a sequence, so it goes in before the first.
const PPR_TAIL = 'spacing|ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr';
const PPR_FLAGS = [
  { mark: NOHYP, xml: '<w:suppressAutoHyphens/>',
    before: new RegExp(`<w:(kinsoku|wordWrap|overflowPunct|topLinePunct|autoSpace|bidi|adjustRightInd|snapToGrid|${PPR_TAIL})\\b`) },
  { mark: NOSNAP, xml: '<w:snapToGrid w:val="0"/>', before: new RegExp(`<w:(${PPR_TAIL})\\b`) },
  { mark: FURTHER, xml: FURTHER_NUMPR,
    before: new RegExp(`<w:(suppressLineNumbers|pBdr|shd|tabs|suppressAutoHyphens|kinsoku|wordWrap|overflowPunct|topLinePunct|autoSpace|bidi|adjustRightInd|snapToGrid|${PPR_TAIL})\\b`) },
  { mark: NOPGB, xml: '<w:pageBreakBefore w:val="0"/>',
    before: new RegExp(`<w:(framePr|widowControl|numPr|suppressLineNumbers|pBdr|shd|tabs|suppressAutoHyphens|kinsoku|wordWrap|overflowPunct|topLinePunct|autoSpace|bidi|adjustRightInd|snapToGrid|${PPR_TAIL})\\b`) },
];

// Post-pack pass: a link's tooltip, target frame and place go onto its w:hyperlink.
function applyLinkDetailsDocx(bytes: Uint8Array, details: string[]): Uint8Array {
  if (!details.length) return bytes;
  const files = unzipSync(bytes);
  const marked = new RegExp(`(<w:hyperlink\\b[^>]*)><w:r>(?:(?!</w:r>)[\\s\\S])*${LNKD}(\\d+)${LNKD}(?:(?!</w:r>)[\\s\\S])*</w:r>`, 'g');
  for (const part of textParts(files)) {
    const xml = strFromU8(files[part]);
    if (xml.includes(LNKD)) files[part] = strToU8(xml.replace(marked, (_, open: string, i: string) => `${open}${details[Number(i)]}>`));
  }
  return zipSync(files);
}

// Post-pack pass: the paragraph carries a marker run per flag instead; this drops the
// run and writes the flag into w:pPr.
function applyParagraphFlagsDocx(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  let changed = false;
  for (const part of textParts(files)) {
    const written = strFromU8(files[part]);
    let xml = written.replaceAll(FURTHER_NUMPR, NO_NUMPR).replaceAll(TXBX_FURTHER, FURTHER_NUMPR);
    const flags = PPR_FLAGS.filter((f) => xml.includes(f.mark));
    if (xml === written && !flags.length && !xml.includes(INDC) && !xml.includes(DCAP) && !xml.includes(PRAW)) continue;
    changed = true;
    xml = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (para) => {
      let p = para;
      const indc = new RegExp(`<w:r>(?:(?!</w:r>)[\\s\\S])*${INDC}([^${INDC}]*)${INDC}(?:(?!</w:r>)[\\s\\S])*</w:r>`).exec(p);
      // The payload is 'name=value' pairs; the run text would escape an XML quote.
      const indAttrs = indc?.[1].split(' ').map((kv) => ` w:${kv.replace('=', '="')}"`).join('');
      if (indc) p = p.replace(indc[0], '').replace(/<w:ind\b/, `$&${indAttrs}`);
      const dcap = new RegExp(`<w:r>(?:(?!</w:r>)[\\s\\S])*${DCAP}([^${DCAP}]*)${DCAP}(?:(?!</w:r>)[\\s\\S])*</w:r>`).exec(p);
      if (dcap) {
        const [live, old] = dcap[1].split('|');
        p = p.replace(dcap[0], '');
        // The old w:pPr of a recorded change first: the live one's pattern would reach into it.
        const was = old && /<w:pPrChange\b[^>]*><w:pPr>[\s\S]*?(?=<w:(?:widowControl|numPr|suppressLineNumbers|pBdr|shd|tabs|suppressAutoHyphens|kinsoku|wordWrap|overflowPunct|topLinePunct|autoSpaceDE|autoSpaceDN|bidi|adjustRightInd|snapToGrid|spacing|ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle)\b|<\/w:pPr>)/.exec(p);
        if (was) p = p.replace(was[0], `${was[0]}${framePrXml(old)}`);
        const pPr = /<w:pPr>[\s\S]*?(?=<w:(?:widowControl|numPr|suppressLineNumbers|pBdr|shd|tabs|suppressAutoHyphens|kinsoku|wordWrap|overflowPunct|topLinePunct|autoSpaceDE|autoSpaceDN|bidi|adjustRightInd|snapToGrid|spacing|ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)\b|<\/w:pPr>)/.exec(p);
        if (live) p = pPr ? p.replace(pPr[0], `${pPr[0]}${framePrXml(live)}`) : p.replace(/^(<w:p\b[^>]*>)/, `$1<w:pPr>${framePrXml(live)}</w:pPr>`);
      }
      for (const f of flags) {
        if (!p.includes(f.mark)) continue;
        p = p.replace(new RegExp(`<w:r>(?:(?!</w:r>)[\\s\\S])*${f.mark}(?:(?!</w:r>)[\\s\\S])*</w:r>`, 'g'), '');
        // The block's own part: a w:pPrChange closes it and holds a w:pPr of its own.
        const pPr = /<w:pPr>(?:(?!<w:pPrChange\b)[\s\S])*?(?=<w:pPrChange\b|<\/w:pPr>)/.exec(p);
        if (!pPr) { p = p.replace(/^(<w:p\b[^>]*>)/, `$1<w:pPr>${f.xml}</w:pPr>`); continue; }
        const patched = f.before.test(pPr[0]) ? pPr[0].replace(f.before, `${f.xml}$&`) : `${pPr[0]}${f.xml}`;
        p = p.replace(pPr[0], patched);
      }
      const praw = new RegExp(`<w:r>(?:(?!</w:r>)[\\s\\S])*${PRAW}([^${PRAW}]*)${PRAW}(?:(?!</w:r>)[\\s\\S])*</w:r>`).exec(p);
      if (praw) {
        const [now, old] = praw[1].split('|');
        p = p.replace(praw[0], '').replace(/^(<w:p\b[^>]*>)(?:<w:pPr\/>|(?!<w:pPr>))/, '$1<w:pPr></w:pPr>')
          .replace(/(<w:pPrChange\b[^>]*>)<w:pPr(?:\/>|>([\s\S]*?)<\/w:pPr>)(?=<\/w:pPrChange>)/, (_, open: string, inner = '') => `${open}<w:pPr>${placeParaRaw(inner, old ?? '')}</w:pPr>`)
          .replace(/^(<w:p\b[^>]*><w:pPr>)([\s\S]*?)(?=<\/w:pPr>)/, (_, open: string, inner: string) => open + placeParaRaw(inner, now));
      }
      return p;
    });
    files[part] = strToU8(xml);
  }
  if (!changed) return bytes;
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Post-pack pass: a section's mark rides the paragraph ending it, where Word writes it. The
// docx package puts it there or in an empty paragraph of its own; every mark first goes into
// one of its own, then onto the paragraph before unless that one is empty (LibreOffice and
// the importers drop an empty marked paragraph) or ends in a line break (dropped too).
function applySectionMarksDocx(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  const doc = files['word/document.xml'];
  if (!doc) return bytes;
  const xml = ownSectionMarks(strFromU8(doc));
  const marker = /<w:p><w:pPr>(<w:sectPr\b[\s\S]*?<\/w:sectPr>)<\/w:pPr><\/w:p>/g;
  let out = '', last = 0;
  for (let m = marker.exec(xml); m; m = marker.exec(xml)) {
    const before = xml.slice(last, m.index);
    const start = before.endsWith('</w:p>') ? paragraphStart(before) : -1;
    const prev = start < 0 ? '' : before.slice(start);
    // One ending in a line break keeps it too: LibreOffice drops a break ending a section.
    if (!/<w:(r|hyperlink)\b/.test(prev) || /<w:br\b[^>]*\/><\/w:r>(?:<w:bookmarkEnd\b[^>]*\/>|<\/w:hyperlink>)*<\/w:p>$/.test(prev)) {
      out += before + m[0]; last = m.index + m[0].length; continue;
    }
    const own = /^(<w:p\b[^>]*>)(<w:pPr>[\s\S]*?<\/w:pPr>)?/.exec(prev)!;
    const pPr = own[2]
      ? own[2].includes('<w:pPrChange') ? own[2].replace('<w:pPrChange', `${m[1]}<w:pPrChange`) : own[2].replace(/<\/w:pPr>$/, `${m[1]}</w:pPr>`)
      : `<w:pPr>${m[1]}</w:pPr>`;
    out += before.slice(0, start) + own[1] + pPr + prev.slice(own[0].length);
    last = m.index + m[0].length;
  }
  if (!last) return bytes;
  files['word/document.xml'] = strToU8(out + xml.slice(last));
  const zipped: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) zipped[path] = [data, { level: 6 }];
  return zipSync(zipped);
}

// Every mid-body w:sectPr moved out of the paragraph holding it into an empty one after it.
function ownSectionMarks(xml: string): string {
  const mark = /<w:sectPr\b[\s\S]*?<\/w:sectPr>/g;
  let out = '', last = 0;
  for (let m = mark.exec(xml); m; m = mark.exec(xml)) {
    const start = openParagraphStart(xml.slice(0, m.index));
    if (start < 0 || xml.startsWith(`<w:p><w:pPr>${m[0]}</w:pPr></w:p>`, start)) continue;
    const end = paragraphEnd(xml, m.index + m[0].length);
    if (end < 0) continue;
    const para = (xml.slice(start, m.index) + xml.slice(m.index + m[0].length, end)).replace(/^(<w:p\b[^>]*>)<w:pPr><\/w:pPr>/, '$1');
    out += xml.slice(last, start) + para + `<w:p><w:pPr>${m[0]}</w:pPr></w:p>`;
    last = end;
    mark.lastIndex = end;
  }
  return last ? out + xml.slice(last) : xml;
}

// Where the paragraph still open at the end of `xml` starts, -1 for none.
function openParagraphStart(xml: string): number {
  const tags = [...xml.matchAll(/<w:p(?=[\s>/])[^>]*?(\/?)>|<\/w:p>/g)];
  let depth = 0;
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = tags[i];
    if (t[0] === '</w:p>') depth++;
    else if (!t[1] && depth-- === 0) return t.index!;
  }
  return -1;
}

// Where the paragraph open at `from` ends, past its closing tag; -1 for none.
function paragraphEnd(xml: string, from: number): number {
  const tag = /<w:p(?=[\s>/])[^>]*?(\/?)>|<\/w:p>/g;
  tag.lastIndex = from;
  let depth = 0;
  for (let t = tag.exec(xml); t; t = tag.exec(xml)) {
    if (t[0] === '</w:p>') { if (depth-- === 0) return t.index + t[0].length; }
    else if (!t[1]) depth++;
  }
  return -1;
}

// Where the top-level paragraph `xml` ends with opens: its own w:p, past any nested in a
// drawing's text.
function paragraphStart(xml: string): number {
  const tags = [...xml.matchAll(/<w:p(?=[\s>/])[^>]*?(\/?)>|<\/w:p>/g)];
  let depth = 0;
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = tags[i];
    if (t[0] === '</w:p>') depth++;
    else if (!t[1] && --depth === 0) return t.index!;
  }
  return -1;
}

// ---- paragraphs ------------------------------------------------------------
// The physical edge. In a w:bidi paragraph Word reads w:jc left as the leading edge, the
// right one; docx mirrors left and right on a `bidirectional` paragraph to match, and
// `mirror` does it for one that is w:bidi by the document defaults or its style alone.
function alignOf(attrs: TiptapNode['attrs'], mirror = false): (typeof AlignmentType)[keyof typeof AlignmentType] | undefined {
  switch (attrs?.textAlign) {
    case 'center': return AlignmentType.CENTER;
    case 'right': return mirror ? AlignmentType.LEFT : AlignmentType.RIGHT;
    case 'justify': return AlignmentType.BOTH;
    case 'left': return mirror ? AlignmentType.RIGHT : AlignmentType.LEFT;
    default: return undefined;
  }
}

// A block's alignment: its own, else the edge its style names where the block runs against
// the page, since Word reads a style's w:jc by the direction of the paragraph using it.
function bidiAlignOf(node: TiptapNode): string | undefined {
  const own = node.attrs?.textAlign as string | undefined;
  if (own || isRtl(node.attrs) === exportPageRtl) return own;
  const ta = resolveStyle(exportSheet, styleOf(node)).para.textAlign;
  return ta === 'left' || ta === 'right' ? ta : undefined;
}

// Word's table styles carry w:spacing after=0 and LibreOffice's Table Contents zeroes both,
// which is what editor.css renders — written onto the paragraph itself, where a file without
// a table style needs it anyway.
function cellSpacingOf(attrs: TiptapNode['attrs'], node: TiptapNode): ISpacingProperties | undefined {
  const s = spacingOf(attrs);
  if (attrs?.styleName || node.type !== 'paragraph') return s;
  const def = resolveStyle(exportSheet, DEFAULT_STYLE).para;
  if (!def.spaceBefore && !def.spaceAfter) return s;
  return { ...(exportWordLayout ? { after: 0 } : { before: 0, after: 0 }), ...s };
}

function spacingOf(attrs: TiptapNode['attrs']): ISpacingProperties | undefined {
  const s: Writable<ISpacingProperties> = {};
  if (typeof attrs?.spaceBefore === 'number') s.before = ptToTwip(attrs.spaceBefore);
  if (typeof attrs?.spaceAfter === 'number') s.after = ptToTwip(attrs.spaceAfter);
  const lh = attrs?.lineHeight;
  const least = atLeastPt(lh);
  if (least != null) {
    s.line = ptToTwip(least);
    s.lineRule = LineRuleType.AT_LEAST;
  } else if (lh != null) {
    const n = parseFloat(String(lh));
    if (Number.isFinite(n) && !/pt|px/.test(String(lh))) {
      s.line = Math.round(n * 240);
      s.lineRule = LineRuleType.AUTO;
    } else if (Number.isFinite(n)) {
      s.line = ptToTwip(/px/.test(String(lh)) ? n * 0.75 : n);
      s.lineRule = LineRuleType.EXACT;
    }
  }
  return Object.keys(s).length ? s : undefined;
}


type ParaOpts = { numbering?: { reference: string; level: number; instance?: number } | false; indentLeftTwip?: number; itemIndent?: IIndentAttributesProperties; force?: TextProps; inCell?: boolean; further?: boolean;
  // For a recorded format change: the numberings, and the lists the block stands in.
  num?: Numbering; lists?: OpenLevel[] };
type OpenLevel = ListLevel & { reference: string };

// Paragraph background ("colored field") → w:shd; per-side borders ("rule line") → w:pBdr.
function paraShadingOf(attrs: TiptapNode['attrs']) {
  const c = typeof attrs?.backgroundColor === 'string' ? hexColor(attrs.backgroundColor) : undefined;
  return c ? { type: ShadingType.CLEAR, fill: c === 'transparent' ? 'auto' : c, color: 'auto' } : undefined;
}

// A drawn side's w:val and w:sz: a double line's w:sz is one of its three equal parts,
// as LibreOffice writes it.
const DOCX_LINE: Record<BorderLine, (typeof BorderStyle)[keyof typeof BorderStyle]> = {
  solid: BorderStyle.SINGLE, double: BorderStyle.DOUBLE, dotted: BorderStyle.DOTTED, dashed: BorderStyle.DASHED,
};
function docxLine(b: { widthPt: number; line: BorderLine }): { style: (typeof BorderStyle)[keyof typeof BorderStyle]; size: number } {
  const stroke = b.line === 'double' ? b.widthPt / 3 : b.widthPt;
  return { style: DOCX_LINE[b.line], size: Math.max(2, Math.round(stroke * 8)) };
}

// A run's box → w:bdr, its gap in whole points as w:space.
function runBorderOf(attrs: TiptapNode['attrs']): (IBorderOptions & { space: number; color: string }) | undefined {
  const b = parseBorderAttr(attrs?.textBorder as string | null);
  if (!b || b === 'none') return undefined;
  return { ...docxLine(b), color: hexColor(b.color) ?? '000000', space: Math.round(Number(attrs?.textBorderPadding) || 0) };
}

// Turns with every box that stays whole (paraBordersOf).
let boxTurn = 0;

// `above`: what the block's or style's own style gives it.
function paraBordersOf(attrs: TiptapNode['attrs'], above?: ParaProps) {
  const out: { top?: IBorderOptions; left?: IBorderOptions; bottom?: IBorderOptions; right?: IBorderOptions; between?: IBorderOptions } = {};
  // A block set apart from its neighbours against its style's word states the style's rules
  // too: readers compare the borders a paragraph names itself.
  if (attrs?.borderJoin === false && above && above.borderJoin !== false) {
    const own = attrs, lent = [...RULE_SIDES, 'borderPadding' as const].filter((k) => own[k] == null && above[k] != null && above[k] !== 'none');
    attrs = { ...own, ...Object.fromEntries(lent.map((k) => [k, above[k]])) };
  }
  for (const [attr, side] of [['borderTop', 'top'], ['borderLeft', 'left'], ['borderBottom', 'bottom'], ['borderRight', 'right']] as const) {
    const b = parseBorderAttr(attrs?.[attr] as string | null);
    // w:space is the gap to the rule in points; the editor draws none unless one is set.
    if (b === 'none') out[side] = { style: BorderStyle.NONE, size: 0, color: 'auto', space: 0 };
    else if (b) out[side] = { ...docxLine(b), color: hexColor(b.color) ?? '000000', space: Math.min(31, Math.round(padOn(attrs?.borderPadding, attr))) };
  }
  // An unmerged block's top rule, else its bottom one, is its w:between too: like neighbours
  // then draw it between them instead of merging into one box.
  const drawn = (attr: 'borderTop' | 'borderBottom', p = attrs) => p?.[attr] != null && p[attr] !== 'none';
  const none = { style: BorderStyle.NONE, size: 0, color: 'auto', space: 0 };
  // A between line of the style's own file, or one like the style's top rule, stands as it is.
  const styled = attrs?.borderJoin == null && above?.borderJoin === false;
  const kept = styled && (paraRawHas(above.docxParaRaw, 'pBdr/between') || (attrs?.borderTop == null && drawn('borderTop', above)));
  if (attrs?.borderJoin === true && above?.borderJoin === false) out.between = none;
  else if ((attrs?.borderJoin === false || styled) && !kept && (drawn('borderTop') || drawn('borderBottom'))) {
    out.between = drawn('borderTop') ? out.top : out.bottom;
    // With both its lines each box stays whole beside a like one: the between line's w:space, which
    // readers ignore, takes turns, as only blocks alike in every value share one line (17.3.1.5).
    if (attrs?.borderJoin === false && drawn('borderTop') && drawn('borderBottom')) out.between = { ...out.between!, space: boxTurn ^= 1 };
  } else if ((out.top || out.bottom) && above?.borderJoin === false && !paraRawHas(above.docxParaRaw, 'pBdr/between')
    // The style's rules switched off take the between line it is written with along.
    && (['borderTop', 'borderBottom'] as const).every((a) => !drawn(a) && (attrs?.[a] === 'none' || !drawn(a, above)))) out.between = none;
  return Object.keys(out).length ? out : undefined;
}

// A heading in a style outside the chapter numbering (an outline level set on body text)
// is still numbered with the chapters, as the editor and LibreOffice number it; the
// numbering's style binding cannot reach it, so it names the list itself.
function outlineItemOf(node: TiptapNode, opts: ParaOpts): ParaOpts['numbering'] {
  return opts.further ? undefined : node.type === 'heading' ? headingItemOf(node) : numberedByStyle(node) ? false : undefined;
}
// Whether a paragraph's style, or one it is based on, would number it with the chapters:
// body text in such a style shows no number here.
function numberedByStyle(node: TiptapNode): boolean {
  if (!exportOutline || node.type !== 'paragraph') return false;
  const seen = new Set<string>();
  for (let name: string | null | undefined = styleOf(node); name && !seen.has(name); name = exportSheet.paragraph[name]?.parent) {
    seen.add(name);
    const style = exportSheet.paragraph[name];
    if (style?.numLevel || style?.outlineLevel) return true;
  }
  return false;
}
// Undefined where the heading's style says it already.
function headingItemOf(node: TiptapNode): { reference: string; level: number } | false | undefined {
  if (!exportOutline) return undefined;
  const style = exportSheet.paragraph[String(node.attrs?.styleName ?? '')], own = node.attrs?.numLevel, counts = numberingLevel(node.attrs);
  if (!counts) return false;
  if (typeof own === 'number' ? own === style?.numLevel : !node.attrs?.styleName || style?.outlineLevel) return undefined;
  const base = listBase(counts);
  if (!exportOutline[base / MAX_OUTLINE_LEVELS]) return style?.numLevel ? false : undefined;
  return { reference: outlineReference(base / MAX_OUTLINE_LEVELS), level: Math.min(9, counts - base) - 1 };
}

// What a heading in a list item says about the chapters, for when it leaves the list: its one
// w:numPr is the item's, so it stands beside that in our ignorable namespace.
function listedNumLevel(node: TiptapNode): string {
  const own = node.type === 'heading' && exportOutline ? node.attrs?.numLevel : null;
  return typeof own === 'number' && own <= MAX_OUTLINE_LEVELS ? `<edentext:numLevel w:val="${own}"/>` : '';
}

// w:outlineLvl — the locale- and name-independent heading signal. A heading wearing
// a style of its own ("Appendix 1") has nothing else that says what level it is.
function outlineLevelOf(node: TiptapNode): number | undefined {
  const level = (node.attrs?.level as number) ?? 1;
  // Level 10 has none (9 is body text): its Heading10 style names it.
  if (node.type === 'heading') return level <= 9 ? level - 1 : undefined;
  // A heading style's paragraph that is body text says so (9), or Word takes the style's level.
  return node.type === 'paragraph' && exportSheet.paragraph[styleOf(node)]?.outlineLevel ? 9 : undefined;
}

// A block's w:pPr; a recorded format change writes the earlier one with the same builder.
function paragraphProps(node: TiptapNode, opts: ParaOpts): IParagraphPropertiesOptions {
  const attrs = node.attrs ?? {};
  const indent: Writable<IIndentAttributesProperties> = {};
  const pt = blockPt(node);
  const right = rightCm(attrs, pt);
  // An explicit 0 is kept: it overrides the named style's indent.
  if (right !== 0 || attrs.indentRight === 0) indent.right = cmToTwip(right);
  if (!opts.numbering) {
    const left = leftCm(attrs, pt);
    if (left !== 0 || attrs.indent === 0) indent.left = cmToTwip(left);
    else if (opts.indentLeftTwip) indent.left = opts.indentLeftTwip;
    // Word splits the first-line indent into two exclusive attributes by sign.
    const first = firstLineCm(attrs, pt);
    if (first < 0) indent.hanging = cmToTwip(-first);
    else if (first > 0 || attrs.indentFirst === 0) indent.firstLine = cmToTwip(first);
  } else Object.assign(indent, opts.itemIndent);
  // The block's named style (a heading style id is what HeadingLevel references anyway).
  const style = docxStyleId(styleOf(node));
  // w:tabs (docxTabStops). Word measures w:pos from the left text margin, the same origin
  // the attr uses, so the position goes out unshifted by the paragraph's own indent.
  return {
    style,
    alignment: alignOf({ textAlign: bidiAlignOf(node) }, attrs.dir !== 'rtl' && isRtl(attrs)),
    spacing: opts.inCell ? cellSpacingOf(attrs, node) : spacingOf(attrs),
    indent: Object.keys(indent).length ? indent : undefined,
    pageBreakBefore: attrs.breakBefore === 'page' || undefined,
    outlineLevel: outlineLevelOf(node),
    widowControl: typeof attrs.widowControl === 'boolean' ? attrs.widowControl : undefined,
    keepNext: typeof attrs.keepNext === 'boolean' ? attrs.keepNext : undefined,
    keepLines: typeof attrs.keepLines === 'boolean' ? attrs.keepLines : undefined,
    contextualSpacing: typeof attrs.contextualSpacing === 'boolean' ? attrs.contextualSpacing : undefined,
    // w:bidi — the block's own base direction (textDirection.ts).
    bidirectional: attrs.dir === 'rtl' ? true : attrs.dir === 'ltr' ? false : undefined,
    tabStops: docxTabStops(attrs.tabStops, resolveStyle(exportSheet, styleOf(node)).para.tabStops),
    numbering: opts.numbering ?? outlineItemOf(node, opts),
    shading: paraShadingOf(attrs),
    border: paraBordersOf(attrs, resolveStyle(exportSheet, styleOf(node)).para),
  };
}

const BELOW_BREAK = '__belowBreak';
// Marks the blocks right below a recorded new one that opens a page or column.
function markBelowBreaks(node: TiptapNode): TiptapNode {
  if (!node.content?.some((c) => c.content)) return node;
  return { ...node, content: node.content.map((child, i) => {
    const above = node.content![i - 1]?.attrs;
    return above?.breakBefore && (above.revMark as { insertion?: unknown } | null)?.insertion && child.attrs?.revFormat
      ? { ...child, attrs: { ...child.attrs, [BELOW_BREAK]: true } } : markBelowBreaks(child);
  }) };
}

// The lists a recorded format change takes the block out of (`lists`: those it is in), which
// go out as its old numbering, and whether the change says nothing to write.
function formerLists(node: TiptapNode, lists: OpenLevel[]): { was?: ListLevel[]; sameList: boolean; unwritten: boolean } {
  const old = (node.attrs?.revFormat as RevFormat | null | undefined)?.old, was = old?.list;
  const sameList = !was || (old!.edge !== 'joined' && was.length === lists.length && was.every((l, d) => sameLevel(l, lists[d])));
  // A block left empty by rejecting says that it keeps its format under new ones above it,
  // as does one below a new page break, which a reader would take for its own.
  const guard = old?.edge === 'below' && (node.attrs![BELOW_BREAK] === true || !node.content?.some((c) => !c.marks?.some((m) => m.type === 'insertion')));
  return { was, sameList, unwritten: !!was && !guard && sameList && sameBlockFormat(blockFormat(node.type, node.attrs ?? {}), old!) };
}

function paragraphToDocx(node: TiptapNode, opts: ParaOpts = {}): Paragraph {
  node = heldAlignmentTabs(node, paraRawTabs(node.attrs?.docxParaRaw));
  const attrs = node.attrs ?? {};
  const indChars = [indentCharsPayload(opts.numbering ? { indentRightChars: attrs.indentRightChars } : attrs), indentCharsOff(node)].filter(Boolean).join(' ');
  const format = attrs.revFormat as RevFormat | null | undefined, { was, sameList, unwritten: noForm } = formerLists(node, opts.lists ?? []);
  const oldOpts = sameList ? opts : { ...opts, numbering: undefined, itemIndent: undefined, indentLeftTwip: undefined, ...(was!.length && opts.num ? opts.num.oldItem(was!, opts.lists ?? [], format!.old!.edge === 'joined') : {}) };
  if (!was?.length && !opts.numbering && !opts.further) opts.num?.leaveLists();
  // Paragraph-mark run props carry the block's own font (see import/docx.ts).
  const markSize = typeof attrs.fontSize === 'string' ? fontSizeToHalfPoints(attrs.fontSize) : undefined;
  const markFont = fontPair(attrs.fontFamily, attrs.fontFamilyAsian, (f) => f);
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const blockLang = langProp(attrs.lang, attrs.langAsian);
  const hiddenMark = hiddenMarkOf(node);
  // A paragraph frame read from a file goes back as it came, on the drop cap's path; a
  // recorded format change's old frame rides after a '|', for the w:pPrChange's w:pPr.
  const oldFrame = format && !noForm ? framePrPayload(format.old?.attrs?.framePr) : '';
  const framePr = [framePrPayload(attrs.framePr), ...(oldFrame ? [oldFrame] : [])].join('|');
  const raw = [blockRawPayload(attrs), ...(format && !noForm ? [oldRawPayload(format.old?.attrs)] : [])].join('|');
  // Unmarked text renders at the block's size and font; a run without its own takes the
  // style's in Word, so the block's goes onto the runs as well as the paragraph mark.
  const runForce: TextProps = { ...opts.force };
  if (markSize) runForce.fontSizePt = markSize / 2;
  if (str(attrs.fontFamily)) runForce.fontFamily = attrs.fontFamily as string;
  if (str(attrs.fontFamilyAsian)) runForce.fontFamilyAsian = attrs.fontFamilyAsian as string;
  if (blockLang) Object.assign(runForce, { lang: str(attrs.lang) ?? opts.force?.lang, langAsian: str(attrs.langAsian) ?? opts.force?.langAsian });
  const outerText = runBlockText;
  runBlockText = resolveStyle(exportSheet, styleOf(node)).text;
  const runs = inlineToRuns(node.content, runForce, isRtl(attrs));
  runBlockText = outerText;
  const para = new Paragraph({
    ...paragraphProps(node, opts),
    ...(format && !noForm ? { revision: { ...paragraphProps({ ...node, ...format.old }, oldOpts), id: docRevisionId(format.id), author: format.author, date: format.date } } : {}),
    // The paragraph mark's own run properties; the language there formats the mark alone.
    // A mark of its own (`markRun`) is formatted as a run, falling back to the block's font.
    run: markRunOf(attrs, node)
      ? { ...runPropsFromMarks(markRunOf(attrs, node)!, runForce), ...formatRevision({ type: 'text', marks: markRunOf(attrs, node)! }, runForce), ...(hiddenMark != null ? { vanish: hiddenMark } : {}), ...revMarkRevisions(attrs.revMark) }
      : markSize || markFont || blockLang || attrs.revMark || hiddenMark != null
        ? { size: markSize, font: markFont, language: blockLang, ...(hiddenMark != null ? { vanish: hiddenMark } : {}), ...revMarkRevisions(attrs.revMark) } : undefined,
    children: [
      ...(attrs.noHyphenation === true ? [new TextRun(NOHYP)] : []),
      ...(attrs.snapToGrid === false ? [new TextRun(NOSNAP)] : []),
      ...(attrs.breakBefore === 'none' ? [new TextRun(NOPGB)] : []),
      ...(opts.further ? [new TextRun(FURTHER)] : []),
      ...(indChars ? [new TextRun(`${INDC}${indChars}${INDC}`)] : []),
      ...(typeof attrs.dropCapFrame === 'string' ? [new TextRun(`${DCAP}${[attrs.dropCapFrame, ...(oldFrame ? [oldFrame] : [])].join('|')}${DCAP}`)] : framePr ? [new TextRun(`${DCAP}${framePr}${DCAP}`)] : []),
      ...(raw && raw !== '|' ? [new TextRun(`${PRAW}${raw}${PRAW}`)] : []),
      ...(attrs.breakBefore === 'column' ? [new ColumnBreak()] : []),
      ...runs,
      ...(attrs.docxSdt ? runsFromXml(heldMarker(attrs.docxSdt)) : []),
    ],
  });
  const counts = opts.numbering || opts.further ? listedNumLevel(node) : '';
  if (counts) addProperty(para, counts, ['w:numPr', 'w:ind']);
  return para;
}

// A drop cap goes out as Word writes one: its letters in a paragraph of their own, framed
// (w:framePr w:dropCap), sized and lowered to span the lines; the block follows without them.
function paragraphsToDocx(node: TiptapNode, opts: ParaOpts = {}): Paragraph[] {
  const cap = normalizeDropCap(node.attrs?.dropCap);
  const content = node.content ?? [];
  let lead = '';
  for (const c of content) { if (c.type !== 'text') break; lead += c.text ?? ''; }
  const n = cap ? dropCapChars(lead, cap) : 0;
  // A recorded change of the drop cap alone goes on the cap's own paragraph (its frame), not
  // the block's; a removed one has no paragraph left to carry it.
  const format = node.attrs?.revFormat as RevFormat | null | undefined;
  const { dropCap: _was, ...oldRest } = format?.old?.attrs ?? {};
  const { dropCap: _is, ...liveRest } = node.attrs ?? {};
  if (format?.old && !format.old.list && sameBlockFormat(blockFormat(node.type, liveRest), { ...format.old, attrs: oldRest })) node = { ...node, attrs: { ...node.attrs, revFormat: null } };
  if (!cap || !n) return [paragraphToDocx(node, opts)];
  const head: TiptapNode[] = [];
  const tail: TiptapNode[] = [];
  let left = n;
  for (const c of content) {
    if (left <= 0 || c.type !== 'text') { tail.push(c); continue; }
    const text = c.text ?? '';
    if (text.length <= left) { head.push(c); left -= text.length; continue; }
    head.push({ ...c, text: text.slice(0, left) });
    tail.push({ ...c, text: text.slice(left) });
    left = 0;
  }
  const pt = blockPt(node);
  const { capPt, position, line } = dropCapSize(cap, pt, node.attrs?.lineHeight);
  const sizing = { fontSize: `${capPt}pt`, textPosition: position };
  const sized = head.map((c) => {
    const marks = (c.marks ?? []).map((m) => (m.type === 'textStyle' ? { ...m, attrs: { ...m.attrs, ...sizing } } : m));
    if (!marks.some((m) => m.type === 'textStyle')) marks.push({ type: 'textStyle', attrs: sizing });
    if (cap.style && !marks.some((m) => m.type === 'charStyle')) marks.push({ type: 'charStyle', attrs: { name: cap.style } });
    return { ...c, marks };
  });
  const a = node.attrs ?? {};
  const capAttrs = (c: DropCap) => ({
    level: a.level, styleName: a.styleName, fontFamily: a.fontFamily, fontFamilyAsian: a.fontFamilyAsian, lang: a.lang, langAsian: a.langAsian,
    dir: a.dir, breakBefore: a.breakBefore, spaceBefore: 0, spaceAfter: 0, lineHeight: `${Math.round(c.lines * line * 10) / 10}pt`,
    dropCapFrame: `dropCap=drop lines=${c.lines} wrap=around vAnchor=text hAnchor=text${c.distance ? ` hSpace=${cmToTwip(c.distance)}` : ''}`,
  });
  const was = format?.old ? normalizeDropCap(format.old.attrs?.dropCap) : cap;
  const capRev = format?.old && JSON.stringify(was) !== JSON.stringify(cap) ? (({ dropCapFrame, ...o }) => ({ ...format, id: `${format.id} cap`,
    old: { type: node.type, attrs: { ...o, ...(dropCapFrame && was ? { framePr: Object.fromEntries(dropCapFrame.split(' ').map((kv) => kv.split('='))) } : {}) } } }))(capAttrs(was ?? cap)) : null;
  const capNode: TiptapNode = { type: node.type, attrs: { ...capAttrs(cap), revFormat: capRev }, content: sized };
  const { dropCap: _drop, breakBefore: _break, ...rest } = a;
  return [paragraphToDocx(capNode, { ...opts, numbering: undefined }), paragraphToDocx({ ...node, attrs: rest, content: tail }, opts)];
}

// Post-pack pass: what the levels carry from the opened DOCX. The abstracts stand in the
// registry's order, behind the library's default one.
function applyCarriedLevelsDocx(bytes: Uint8Array, num: Numbering): Uint8Array {
  if (!num.carried.size) return bytes;
  const files = unzipSync(bytes);
  const numbering = files['word/numbering.xml'];
  if (!numbering) return bytes;
  let index = -2;
  files['word/numbering.xml'] = strToU8(strFromU8(numbering).replace(/<w:abstractNum [\s\S]*?<\/w:abstractNum>/g, (abstract) => {
    index += 1;
    const levels = num.carried.get(num.config[index]?.reference);
    return levels ? abstract.replace(/<w:lvl w:ilvl="(\d)"[\s\S]*?<\/w:lvl>/g, (lvl, l: string) => withCarriedLevel(lvl, levels[Number(l)], Number(l))) : abstract;
  }));
  return zipSync(files);
}

// Post-pack pass: a list restarting its named style's numbering keeps the w:startOverride
// the library writes, over the style's abstract in place of the copy it was packed with.
function applyListRestartsDocx(bytes: Uint8Array, num: Numbering): Uint8Array {
  if (!num.restarts.size && !num.overrides.size && !num.styleStarts.size) return bytes;
  const files = unzipSync(bytes);
  if (!files['word/numbering.xml']) return bytes;
  let xml = strFromU8(files['word/numbering.xml']);
  const abstracts = xml.match(/<w:abstractNum [\s\S]*?<\/w:abstractNum>/g) ?? [];
  const at = (reference: string) => abstracts[num.config.findIndex((c) => c.reference === reference) + 1];
  const idOf = (abstract: string) => /w:abstractNumId="(\d+)"/.exec(abstract)![1];
  for (const [reference, from] of num.restarts) {
    const copy = at(reference), own = at(from);
    if (!copy || !own) continue;
    xml = xml.replace(copy, '').replaceAll(`<w:abstractNumId w:val="${idOf(copy)}"/>`, `<w:abstractNumId w:val="${idOf(own)}"/>`);
  }
  for (const [reference, at0] of num.styleStarts) {
    const copy = at(reference), own = styleAbstractId(xml, at0.style);
    if (!copy || own == null) continue;
    xml = xml.replace(copy, '').replace(new RegExp(`(<w:num [^>]*>)\\s*<w:abstractNumId w:val="${idOf(copy)}"/>[\\s\\S]*?</w:num>`),
      (_m, open: string) => `${open}${styleStartXml(own, at0, copy)}</w:num>`);
  }
  for (const [reference, from] of num.overrides) {
    const copy = at(reference), own = at(from);
    if (!copy || !own) continue;
    xml = xml.replace(copy, '').replace(new RegExp(`(<w:num [^>]*>)\\s*<w:abstractNumId w:val="${idOf(copy)}"/>[\\s\\S]*?</w:num>`),
      (_m, open: string) => `${open}<w:abstractNumId w:val="${idOf(own)}"/>${levelOverrides(copy, own)}</w:num>`);
  }
  files['word/numbering.xml'] = strToU8(xml);
  return zipSync(files);
}

// The abstract a named list style owns in the packed numbering.
const styleAbstractId = (xml: string, style: string): string | undefined => (xml.match(/<w:abstractNum [\s\S]*?<\/w:abstractNum>/g) ?? [])
  .find((a) => a.includes(`<w:styleLink w:val="${docxListStyleId(style)}"/>`))?.match(/w:abstractNumId="(\d+)"/)?.[1];
// A level opening without a label is replaced whole: LibreOffice reads no start of it else.
const styleStartXml = (abstract: string, { starts }: { starts: [level: number, start: number][] }, copy: string): string =>
  `<w:abstractNumId w:val="${abstract}"/>${starts.map(([level, start], i) => `<w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${start}"/>`
    + `${i < starts.length - 1 ? new RegExp(`<w:lvl w:ilvl="${level}"[\\s\\S]*?</w:lvl>`).exec(copy)?.[0] ?? '' : ''}</w:lvlOverride>`).join('')}`;
// Where the levels a list opens with start, down through its first items without a label.
const openStarts = (list: TiptapNode, style: ListStyleDef, depth = 0): [level: number, start: number][] => {
  const inner = list.content?.[0]?.content?.[0], start = list.attrs?.start;
  return [[depth, typeof start === 'number' ? start : style.levels[depth]?.startAt ?? 1], ...(inner && isLabelless(list.content![0]) ? openStarts(inner, style, depth + 1) : [])];
};

// The levels of an abstract that differ from the shared one's, as a w:num replaces them; one
// starting elsewhere says so beside, as Word reads no start off the level itself.
function levelOverrides(copy: string, own: string): string {
  const levels = (xml: string) => xml.match(/<w:lvl w:ilvl="\d"[\s\S]*?<\/w:lvl>/g) ?? [];
  const at = (lvl: string) => /\d/.exec(lvl)![0], startOf = (lvl?: string) => /<w:start w:val="(\d+)"/.exec(lvl ?? '')?.[1];
  return levels(copy).filter((lvl) => !own.includes(lvl)).map((lvl) => {
    const start = startOf(lvl), other = start !== startOf(levels(own).find((l) => at(l) === at(lvl)));
    return `<w:lvlOverride w:ilvl="${at(lvl)}">${other && start ? `<w:startOverride w:val="${start}"/>` : ''}${lvl}</w:lvlOverride>`;
  }).join('');
}

// ---- lists -----------------------------------------------------------------
function listToParagraphs(
  node: TiptapNode, depth: number, reference: string, extraIndentCm: number,
  num: Numbering, out: (Paragraph | Table | TableOfContents)[], cycle: OrderedCycle = ROOT_ORDERED_CYCLE,
  style: ListStyleDef | null = null, instance = 0, above: OpenLevel[] = [],
): void {
  const open = [...above, { type: node.type, attrs: node.attrs ?? {}, reference }];
  const eff = effectiveListLevel(node.attrs ?? {}, node.type === 'orderedList', style, depth + 1);
  const indentCm = extraIndentCm + eff.indent;
  num.ensureLevel(reference, depth, node, indentCm, cycle, style);
  const levelLeftTwip = cmToTwip((depth + 1) * LIST_LEFT_STEP_CM + indentCm);
  const itemIndent = num.itemIndent(reference, depth, node, indentCm, style);
  const cChild = childCycle(cycle, eff.listStyleType, eff.kind === 'number');
  for (const item of node.content ?? []) {
    if (item.type !== 'listItem') continue;
    let numberedFirst = false, lists = 0;
    for (const child of item.content ?? []) {
      if (child.type === 'bulletList' || child.type === 'orderedList') {
        // An item's opening sub-list mostly counts its level on (listStarts), whatever its start says.
        const counts = !statesStart(node, item, child);
        const sub = child.attrs?.start != null && counts ? { ...child, attrs: { ...child.attrs, start: null } } : child;
        const ref = num.forkFor(reference, depth + 1, sub, cChild, style, lists++ > 0 && child.type === 'orderedList', indentCm, counts);
        listToParagraphs(sub, depth + 1, ref, indentCm, num, out, cChild, style, ref === reference ? instance : 0, open);
      } else if (child.type === 'paragraph' || child.type === 'heading') {
        if (!numberedFirst) {
          docZoneLists?.push({ reference, instance });
          out.push(...paragraphsToDocx(child, { numbering: { reference, level: depth, instance }, itemIndent, num, lists: open }));
          numberedFirst = true;
        } else {
          out.push(...paragraphsToDocx(child, { indentLeftTwip: levelLeftTwip, further: true, num, lists: open }));
        }
      }
    }
  }
}

// A list opening with a level that starts apart ("1.2" in a cell, "1.1" in the text before):
// a w:lvl has one start, so what follows that sub-list takes a numbering of its own.
function splitOpening(list: TiptapNode): TiptapNode[] {
  const [open, ...rest] = list.content ?? [], inner = open?.content?.[0];
  if (inner?.type !== 'orderedList' && inner?.type !== 'bulletList') return [list];
  if (list.attrs?.continueNumbering === true || !openingStart(inner)) return [list];
  const parts = splitOpening(inner), more = open.content!.slice(1), withInner = !isLabelless({ type: 'listItem', content: more });
  const lists = parts.map((p, i) => ({ ...list, content: [{ ...open, content: withInner && i === parts.length - 1 ? [p, ...more] : [p] }] }));
  if (!withInner) lists.push(...splitOpening({ ...list, content: [{ ...open, content: more }] }) as typeof lists);
  const start = (list.attrs?.start as number | null) ?? listStyleOf(list)?.levels[0]?.startAt ?? 1;
  return rest.length ? [...lists, { ...list, attrs: { ...list.attrs, start: start + 1 }, content: rest }] : lists;
}
const openingStart = (list: TiptapNode | undefined): boolean => !!list && (typeof list.attrs?.start === 'number'
  || (/^(ordered|bullet)List$/.test(list.content?.[0]?.content?.[0]?.type ?? '') && openingStart(list.content![0].content![0])));

const isLabelless = (item: TiptapNode | undefined): boolean => /^(ordered|bullet)List$/.test(item?.content?.[0]?.type ?? '');
// The number each level stands at after `list`; `before` is where a list that counts on begins.
function listCounts(list: TiptapNode, style: ListStyleDef | null, before: number[], depth = 0): number[] {
  const start = typeof list.attrs?.start === 'number' ? list.attrs.start : style?.levels[depth]?.startAt ?? 1;
  let count = before[0] ?? (isLabelless(list.content?.[0]) ? start : start - 1), below = before.slice(1);
  for (const item of list.content ?? []) {
    if (!isLabelless(item)) { count++; below = []; }
    for (const child of item.content ?? []) {
      if (child.type === 'orderedList' || child.type === 'bulletList') below = listCounts(child, style, statesStart(list, item, child) ? [] : below, depth + 1);
    }
  }
  return [count, ...below];
}
// A list that counts on from `counts`, stating its numbers itself.
function withStarts(list: TiptapNode, counts: number[]): TiptapNode {
  const [open, ...rest] = list.content ?? [], opens = isLabelless(open), start = (counts[0] ?? 0) + (opens ? 0 : 1);
  return { ...list, attrs: { ...list.attrs, start, continueNumbering: null },
    content: opens ? [{ ...open, content: [withStarts(open.content![0], counts.slice(1)), ...open.content!.slice(1)] }, ...rest] : list.content };
}

// A list carrying an unoverridden named list style shares the style's numbering
// definition (its own instance); anything else keeps a private, fully resolved one.
function listEntryToDocx(node: TiptapNode, num: Numbering, out: (Paragraph | Table | TableOfContents)[]): void {
  const style = listStyleOf(node);
  const start = typeof node.attrs?.start === 'number' ? node.attrs.start : null;
  const items = labelledItems(node);
  const before = num.cellBefore.get(node);
  const last = (before && num.cellEnds.get(before)) ?? num.lastOrdered;
  if (last && node.attrs?.continueNumbering === true && start === last.end + 1 && num.startsElsewhere(last.reference, node, style)) {
    for (const part of splitOpening(withStarts(node, last.counts))) listEntryToDocx(part, num, out);
    return;
  }
  const continued = node.type === 'orderedList' && node.attrs?.continueNumbering === true
    && last && start === last.end + 1 ? last : null;
  const shared = continued ? null : style && !listStyleOverridden(node)
    ? isLabelless(node.content?.[0]) ? { reference: num.styleStartRef(style, openStarts(node, style)), instance: 0 }
      : num.refForStyle(style, start, items) : null;
  const former = continued || typeof start === 'number' ? null : num.formerOf(node);
  const target = continued ?? former ?? shared ?? { reference: num.newReference(), instance: 0 };
  num.enterList(node, target);
  listToParagraphs(node, 0, target.reference, 0, num, out, ROOT_ORDERED_CYCLE, style, target.instance);
  if (node.type === 'orderedList') {
    num.lastOrdered = { reference: target.reference, instance: target.instance, end: (start ?? style?.levels[0]?.startAt ?? 1) + items - 1,
      counts: listCounts(node, style, continued ? continued.counts : []) };
    num.cellEnds.set(node, num.lastOrdered);
  }
}

// ---- tables ----------------------------------------------------------------
// Per-column widths (cm) from the first row's proportional colwidth weights, scaled
// to fill the text column exactly. Mirrors odt.ts tableColumnWidthsCm.
function columnWidthsCm(node: TiptapNode, contentWidthCm: number): number[] | undefined {
  const firstRow = (node.content ?? []).find((r) => r.type === 'tableRow');
  if (!firstRow) return undefined;
  const weights: (number | null)[] = [];
  for (const cell of firstRow.content ?? []) {
    if (cell.type !== 'tableCell' && cell.type !== 'tableHeader') continue;
    const colspan = (cell.attrs?.colspan as number) ?? 1;
    const cw = cell.attrs?.colwidth as number[] | null | undefined;
    for (let k = 0; k < colspan; k++) weights.push(cw && cw[k] ? cw[k] : null);
  }
  if (weights.length === 0) return undefined;
  const present = weights.filter((w): w is number => w != null);
  const avg = present.length ? present.reduce((a, b) => a + b, 0) / present.length : 1;
  const filled = weights.map((w) => (w != null ? w : avg));
  const total = filled.reduce((a, b) => a + b, 0) || 1;
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const cm = filled.map((w) => round3((w / total) * contentWidthCm));
  const sum = cm.reduce((a, b) => a + b, 0);
  cm[cm.length - 1] = round3(cm[cm.length - 1] + (contentWidthCm - sum));
  return cm;
}

const cellBorder: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: '000000' }; // 0.5pt

// A cell's per-side border attr → w:tcBorders options (size in eighth-points).
// Header cells and a table style's regions render bold/font via CSS in the editor, so
// bake that onto the cell's runs for Word.
function cellForce(style: TableStyle | undefined, cell: TiptapNode, bg: unknown): TextProps {
  const force = regionText(style, cell.attrs?.region);
  if (bg === HEADER_SHADE) force.bold = true;
  return force;
}

// "nil" is the explicit absence that wins every border-conflict rule in Word — a cell's
// "none" can still lose against table-level borders there; LibreOffice reads both alike.
const noneBorder: IBorderOptions = { style: BorderStyle.NIL, size: 0, color: 'auto' };

function docxCellBorder(attrs: Record<string, unknown> | undefined, side: BorderSide, fallback: IBorderOptions = cellBorder): IBorderOptions {
  const b = parseBorderAttr(attrs?.[side] as string | null);
  if (b === 'none') return noneBorder;
  if (b) return { ...docxLine(b), color: hexColor(b.color) ?? '000000' };
  return fallback;
}

function docxCellDiagonals(attrs: Record<string, unknown> | undefined): { diagonalDown?: IBorderOptions; diagonalUp?: IBorderOptions } {
  const out: { diagonalDown?: IBorderOptions; diagonalUp?: IBorderOptions } = {};
  for (const d of ['diagonalDown', 'diagonalUp'] as const) {
    const b = parseBorderAttr(attrs?.[d] as string | null);
    if (b && b !== 'none') out[d] = { ...docxLine(b), color: hexColor(b.color) ?? '000000' };
  }
  return out;
}

// A synthetic inline node standing for the whole content of a formula cell; the
// inline walker turns it into the field Word reads.
const FORMULA_CELL = '__formula_cell__';

const hasFormulaCell = (value: unknown): boolean => !!value && typeof value === 'object' && (Array.isArray(value) ? value
  : Object.entries(value).filter(([key]) => key !== 'attrs').map(([, v]) => v)).some(hasFormulaCell)
  || !!((value as TiptapNode | null)?.attrs?.formula || formerCell(value as TiptapNode)?.formula);

const FORMULA_CELL_MARKS = new Set(['charStyle', 'textStyle', 'bold', 'italic', 'underline', 'strike', 'subscript', 'superscript', 'highlight']);
// The cell's blocks with its first paragraph replaced by that field, or null when the
// cell carries no formula. Everything the paragraph itself sets is kept. The struck result of
// a formula replaced since is a deleted field, ahead of what took its place.
function formulaCellContent(cell: TiptapNode): TiptapNode[] | null {
  const formula = typeof cell.attrs?.formula === 'string' ? cell.attrs.formula : '';
  const blocks = cell.content ?? [], isText = (b?: TiptapNode) => b?.type === 'paragraph' || b?.type === 'heading';
  const field = (runs: TiptapNode[], formula: string, format: unknown, kept: (type: string) => boolean): TiptapNode => {
    const text = runs.map(function textOf(n: TiptapNode): string {
      return n.type === 'text' ? n.text ?? '' : (n.content ?? []).map(textOf).join('');
    }).join('');
    const marks = runs.find((n) => n.type === 'text')?.marks?.filter((m) => kept(m.type));
    return { type: FORMULA_CELL, attrs: { formula, text, format: isCellFormat(format) ? format : null }, ...(marks?.length ? { marks } : {}) };
  };
  const looks = (type: string) => FORMULA_CELL_MARKS.has(type);
  let live = !!formula, found = false;
  const out = blocks.map((block, i) => {
    if (!isText(block)) return block;
    const runs = [...(block.content ?? [])], content: TiptapNode[] = [];
    while (runs.length && formerCell(runs[0])) {
      const cell = formerCell(runs[0]), same = [runs.shift()!];
      while (cell!.formula && runs.length && JSON.stringify(formerCell(runs[0])) === JSON.stringify(cell)) same.push(runs.shift()!);
      content.push(...(cell!.formula ? [field(same, cell!.formula, cell!.cellFormat, (type) => looks(type) || type === 'deletion' || type === 'insertion')] : same));
    }
    const last = !blocks.slice(i + 1).some((b) => isText(b) && b.content?.length);
    if (live && (runs.length || !content.length || last)) { content.push(field(runs, formula, cell.attrs?.cellFormat, looks)); live = false; } else content.push(...runs);
    found ||= content.some((n) => n.type === FORMULA_CELL);
    return { ...block, content };
  });
  return found ? out : null;
}
const formerCell = (run?: TiptapNode | null) => run?.marks?.find?.((m) => m.type === 'deletion')?.attrs?.cell as FormerCell | null | undefined;

// A table kept with the next block is Word's every paragraph in it kept with the next,
// list items included; a nested table keeps its own.
function keptBlock(block: TiptapNode): TiptapNode {
  if (block.type === 'paragraph' || block.type === 'heading') return { ...block, attrs: { ...block.attrs, keepNext: true } };
  if (block.type === 'table' || !block.content) return block;
  return { ...block, content: block.content.map(keptBlock) };
}

// A cell's last paragraph DOCX renders at zero height (LibreOffice's CollapseEmptyCellPara,
// set for every Word file): empty, and right after a table.
export function collapsesInCell(content: { type: string; content?: unknown[] }[]): boolean {
  const last = content[content.length - 1];
  return content.length > 1 && content[content.length - 2].type === 'table'
    && (last.type === 'paragraph' || last.type === 'heading') && !last.content?.length;
}

// Word always puts the space above a cell's first block inside the cell: a document laid out
// without it there says so, or its rows grow in the saved file.
function cellOpener(block: TiptapNode): TiptapNode {
  if (!exportFlatStart || (block.type !== 'paragraph' && block.type !== 'heading')) return block;
  if (!(block.attrs?.spaceBefore ?? resolveStyle(exportSheet, styleOf(block)).para.spaceBefore)) return block;
  return { ...block, attrs: { ...block.attrs, spaceBefore: 0 } };
}

function cellBlocksToDocx(content: TiptapNode[] = [], force: TextProps, num: Numbering, contentWidthCm: number, keepNext = false): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const [i, block] of content.entries()) {
    const kept = keepNext ? keptBlock(block) : block, child = i ? kept : cellOpener(kept);
    if (child.type === 'bulletList' || child.type === 'orderedList') {
      for (const part of splitOpening(child)) listEntryToDocx(part, num, out);
    } else if (child.type === 'table') {
      out.push(tableToDocx(child, contentWidthCm, num, undefined, true));
    } else if (child.type === 'paragraph' || child.type === 'heading') {
      out.push(...paragraphsToDocx(emitFloatingTables(child, contentWidthCm, num, out), { force, inCell: true, num }));
    }
  }
  // A cell ends with a paragraph, or Word reports the file damaged. Word and LibreOffice
  // collapse an empty last one after a table, so one the editor draws gets a 1pt one after it.
  if (!(out[out.length - 1] instanceof Paragraph)) out.push(new Paragraph({}));
  else if (collapsesInCell(content)) out.push(new Paragraph({ spacing: { line: 20, lineRule: LineRuleType.EXACT }, run: { size: 2 } }));
  return out;
}

// Accepting w:trPr's w:del takes the row with all in it, so one holding text that stays (a merged
// cell reaching below it, text typed into it since) says it is struck in markup of ours.
const holdsUnstruck = (node: TiptapNode, merged = Number(node.attrs?.rowspan) > 1): boolean => {
  const has = (type: string) => !!node.marks?.some((m) => m.type === type);
  return !has('deletion') && (((node.type === 'text' || node.type === 'image') && (merged || has('insertion'))) || !!node.content?.some((n) => holdsUnstruck(n, merged)));
};

function tableToDocx(node: TiptapNode, contentWidthCm: number, num: Numbering, frame?: { box: TiptapNode; outerCm: number }, nested = false, former = false): Table {
  const float = frame && tableFloatOptions(frame.box);
  const rtl = isRtl(node.attrs);
  cellListsBefore(node, num.cellBefore);
  const rows = (node.content ?? []).filter((r) => r.type === 'tableRow');
  const mergedColumn = columnThroughMerged(rows);
  // The named table style, if the registry still knows it: Word gets the reference
  // (w:tblStyle) plus the baked cell formatting, since w:tblStylePr isn't emitted.
  const styleName = typeof node.attrs?.tableStyle === 'string' ? node.attrs.tableStyle : null;
  const tableStyle = styleName ? exportSheet.table?.[styleName] : undefined;
  const look = parseTableLook(node.attrs?.tableLook);
  const autofit = node.attrs?.autofit === 'content' || node.attrs?.autofit === 'window' ? node.attrs.autofit : null;
  // A dragged table edge (tableColumnResize.ts) → w:tblInd + the narrower grid.
  let ml = Number(node.attrs?.marginLeft) || 0;
  let mr = Number(node.attrs?.marginRight) || 0;
  if (ml + mr > contentWidthCm - 1) { ml = 0; mr = 0; }
  // Word mirrors the borders of a w:bidiVisual table but reads its cell margins as drawn.
  const drawn = (p: readonly number[]) => (rtl ? [p[0], p[3], p[2], p[1]] : p);
  const pad = drawn(parseCellPadding(node.attrs?.cellPadding) ?? DEFAULT_CELL_PADDING);
  const colsCm = columnWidthsCm(node, contentWidthCm - ml - mr);
  const colsTwip = colsCm?.map(cmToTwip);
  const totalTwip = colsTwip ? colsTwip.reduce((a, b) => a + b, 0) : cmToTwip(contentWidthCm - ml - mr);

  // w:tblHeader on the leading rows is what makes Word repeat them on every page.
  const headerRows = headerRowCount(node.attrs?.repeatHeader, (node.content ?? []).length);
  // Every cell writes all four sides itself, so the table level adds nothing — and on a
  // styled table its black default shows in Word, whose table borders beat a cell's
  // "none" (only "nil" loses). The editor's base grid still arrives via the cell fallback.
  const tableBorder = tableStyle ? noneBorder : cellBorder;
  const gridCols = Math.max(1, (rows[0]?.content ?? []).reduce((n, c) => n + ((c.attrs?.colspan as number) || 1), 0));
  const tableRows = rows.map((row, rowIndex) => {
    const rh = row.attrs?.rowHeight;
    let col = 0;
    const cells: TableCell[] = [];
    for (const cell of row.content ?? []) {
      if (cell.type !== 'tableCell' && cell.type !== 'tableHeader') continue;
      const colspan = (cell.attrs?.colspan as number) ?? 1;
      const rowspan = (cell.attrs?.rowspan as number) ?? 1;
      const bg = cell.attrs?.backgroundColor;
      const fill = typeof bg === 'string' ? hexColor(bg) : undefined;
      const widthTwip = colsTwip ? colsTwip.slice(col, col + colspan).reduce((a, b) => a + b, 0) : undefined;
      col += colspan;
      // The cell's own margins (w:tcMar); absent, Word falls back to the table's.
      const own = parseCellPadding(cell.attrs?.cellPadding), ownPad = own && drawn(own);
      const content = formulaCellContent(cell) ?? cell.content;
      const out = new TableCell({
        ...(mergedColumn ? {} : revMarkRevisions(cell.attrs?.revMark)),
        columnSpan: colspan > 1 ? colspan : undefined,
        rowSpan: rowspan > 1 ? rowspan : undefined,
        margins: ownPad
          ? { marginUnitType: WidthType.DXA, top: cmToTwip(ownPad[0]), right: cmToTwip(ownPad[1]), bottom: cmToTwip(ownPad[2]), left: cmToTwip(ownPad[3]) }
          : undefined,
        shading: fill ? { type: ShadingType.CLEAR, fill } : undefined,
        // Content set against the middle/bottom of the box → w:vAlign.
        verticalAlign: cell.attrs?.verticalAlign === 'middle' ? 'center'
          : cell.attrs?.verticalAlign === 'bottom' ? 'bottom' : undefined,
        textDirection: cellTextFlow(cell.attrs?.textFlow) ?? undefined,
        width: widthTwip ? { size: widthTwip, type: WidthType.DXA } : undefined,
        borders: {
          top: docxCellBorder(cell.attrs, 'borderTop'),
          bottom: docxCellBorder(cell.attrs, 'borderBottom'),
          left: docxCellBorder(cell.attrs, 'borderLeft'),
          right: docxCellBorder(cell.attrs, 'borderRight'),
          // The diagonals (w:tl2br, w:tr2bl); none is no element, as Word writes it.
          ...docxCellDiagonals(cell.attrs),
        },
        // A nested table measures against the cell's text width, as on import; at least
        // 0.5cm, as the ODT's, since tables nested deep leave a cell narrower than its padding.
        children: inTable(rtl, () => cellBlocksToDocx(content, cellForce(tableStyle, cell, bg), num, Math.max(0.5,
          (widthTwip ? widthTwip * 2.54 / 1440 : (contentWidthCm - ml - mr) * colspan / gridCols)
            - (ownPad ?? pad)[1] - (ownPad ?? pad)[3]), node.attrs?.keepNext === true)),
      });
      const rev = cell.attrs?.revFormat as RevFormat | null | undefined;
      if (rev) cellRecords.set(out, rev);
      if (cell.attrs?.noWrap === true) addProperty(out, '<w:noWrap/>', ['w:tcMar', 'w:textDirection', ...AFTER_FIT]);
      if (cell.attrs?.fitText === true) addProperty(out, '<w:tcFitText/>', AFTER_FIT);
      // What w:cellIns and w:tcPrChange cannot say without harm in LibreOffice (review.md).
      for (const [kind, attrs] of Object.entries((mergedColumn && cell.attrs?.revMark) || {})) addProperty(out, `<edentext:${kind === 'insertion' ? 'cellIns' : 'cellDel'} ${txbxRevAttrs(attrs as Record<string, unknown>)}/>`);
      if (rev?.old?.span) addProperty(out, `<edentext:formerSpan ${txbxRevAttrs(rev)} w:cols="${rev.old.span[0]}" w:rows="${rev.old.span[1]}"/>`);
      for (const e of currentTableRaw('cell', cell.attrs?.docxRaw, cellRawKeys(cell.attrs))) {
        if (e.n !== 'gridGap') placeProperty(rootOf(rootOf(out)[0]), e.n === 'shd' && fill ? { ...e, a: { ...e.a, fill } } : e, TCPR_ORDER);
      }
      if (cell.attrs?.docxSdt) addProperty(out, heldMarker(cell.attrs.docxSdt));
      cells.push(out);
    }
    const { deletion, ...marks } = revMarkRevisions(row.attrs?.revMark), kept = !!deletion && (row.content ?? []).some((cell) => holdsUnstruck(cell));
    if (kept) addProperty(cells[0], `<edentext:rowDel ${txbxRevAttrs((row.attrs!.revMark as Record<string, Record<string, unknown>>).deletion)}/>`);
    return new TableRow({
      ...marks,
      ...(kept ? {} : { deletion }),
      height: typeof rh === 'number' && rh > 0 ? { value: pxToTwip(rh), rule: row.attrs?.fixedHeight === true ? HeightRule.EXACT : HeightRule.ATLEAST } : undefined,
      ...(row.attrs?.cantSplit === true ? { cantSplit: true } : {}),
      ...(rowIndex < headerRows ? { tableHeader: true } : {}),
      children: cells,
    });
  });

  // In a cell, a box or over the whole line a floating table has no frame here: it keeps the place it was read with,
  // beside which the file's own w:tblInd and w:jc stand, not what the editor shows for the place.
  const tableRaw = currentTableRaw('table', node.attrs?.docxRaw, tableRawKeys(node, frame?.box.attrs))
    .filter((e) => (e.n !== 'tblpPr' || float || nested || e.a?.vertAnchor === 'text') && (e.n !== BY_STYLE || exportCarriedStyles.has(String(styleName))));
  const placed = !float && !rtl && tableRaw.some((e) => e.n === 'tblpPr');

  // Word mirrors a table by w:bidiVisual alone, LibreOffice also by the section and the
  // table around it, so a table running against either says so too. Cell sides need no
  // swap: w:left is the leading side there, as a cell's left faces the column before it.
  const table = new Table({
    ...(rtl || exportPageRtl || exportSectionRtl || aroundTableRtl ? { visuallyRightToLeft: rtl } : {}),
    ...(float ? { float } : {}),
    ...(tableStyle ? {
      style: docxTableStyleId(tableStyle.name),
      // Word's Table Style Options are w:tblLook (its band flags are inverted).
      tableLook: {
        firstRow: look.headerRow, lastRow: look.lastRow,
        firstColumn: look.firstColumn, lastColumn: look.lastColumn,
        noHBand: !look.bandedRow, noVBand: !look.bandedColumn,
      },
    } : {}),
    rows: tableRows,
    columnWidths: colsTwip,
    // An autofit table (tableAutofit.ts) is Word's AutoFit: to its contents with no width of
    // its own, to the window at 100%; the grid stays the widths it was laid out at.
    width: autofit === 'content' ? { size: 0, type: WidthType.AUTO }
      : autofit === 'window' ? { size: 100, type: WidthType.PERCENTAGE } : { size: totalTwip, type: WidthType.DXA },
    // The table's own leading edge (the right one of a right-to-left table), negative
    // where it hangs into the page margin; below compatibilityMode 15 w:tblInd is to the
    // cell's text, so the left cell margin goes on top, as the import takes it off.
    indent: !placed && (rtl ? mr : ml) ? { size: cmToTwip((rtl ? mr : ml) + (exportTblIndToText ? pad[3] : 0)), type: WidthType.DXA } : undefined,
    ...(placed ? {} : node.attrs?.align === 'center' ? { alignment: AlignmentType.CENTER }
      : node.attrs?.align === 'right' ? { alignment: AlignmentType.RIGHT } : {}),
    layout: autofit ? TableLayoutType.AUTOFIT : TableLayoutType.FIXED,
    margins: { marginUnitType: WidthType.DXA, top: cmToTwip(pad[0]), right: cmToTwip(pad[1]), bottom: cmToTwip(pad[2]), left: cmToTwip(pad[3]) },
    borders: {
      top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder,
      insideHorizontal: tableBorder, insideVertical: tableBorder,
    },
  });
  // Now that the library has set the merged cells into the rows by their columns.
  rows.forEach((row, i) => writeRowRaw(tableRows[i], row, node.attrs));
  for (const e of tableRaw) {
    // A share of the text width, for as long as it is the width the table has (a frame's is in pixels).
    const share = e.n === 'tblW' ? shareOf(e.a!.w) * cmToTwip(frame?.outerCm ?? contentWidthCm) : totalTwip;
    if (Math.abs(share - totalTwip) > 2 * gridCols + (frame ? 10 : 2)) continue;
    if (!placed && (e.n === 'tblInd' || (e.n === 'jc' && !/^(left|start)$/.test(e.a!.val)))) continue;
    placeProperty(rootOf(rootOf(table)[0]), e.n === 'tblpPr' && float ? { ...e, a: { ...e.a, ...changedGaps(e.a ?? {}, float) } } : e, TBLPR_ORDER);
  }
  // A style of the opened file: the last step settles what the cells still say themselves.
  const carriedId = styleName && exportCarriedStyles.get(styleName);
  if (carriedId) {
    const props = rootOf(rootOf(table)[0]);
    // One narrower than the text stands where it does here; the last step drops what the style gives.
    if (!placed && !float && (ml || mr) && !(props as any[]).some((p) => p?.rootKey === 'w:jc')) placeProperty(props, { n: 'jc', a: { val: 'left' } }, TBLPR_ORDER);
    placeProperty(props, { n: 'tblStyle', a: { val: escapeXml((former ? '' : TABLE_STYLE_LINK) + carriedId) } }, TBLPR_ORDER);
    if (typeof node.attrs?.tableLook === 'string') placeProperty(props, { n: 'tblLook', a: lookAttrs(look) }, TBLPR_ORDER);
  }
  for (const [name, attr] of [['tblCaption', 'altTitle'], ['tblDescription', 'altText']]) {
    const v = node.attrs?.[attr];
    if (typeof v === 'string' && v) addProperty(table, `<w:${name} w:val="${escapeXml(v)}"/>`);
  }
  if (!former) writeTableChanges(table, node, () => tableToDocx(formerTable(node), contentWidthCm, num, frame, nested, true));
  if (node.attrs?.docxSdt) addProperty(table, heldMarker(node.attrs.docxSdt));
  return table;
}

// The table with the attrs its records say it had, over the cells it has now and without their text.
function formerTable(node: TiptapNode): TiptapNode {
  const was = (n: TiptapNode): TiptapNode => {
    const old = (n.attrs?.revFormat as RevFormat | null)?.old;
    return { type: old?.type ?? n.type, attrs: { ...n.attrs, ...old?.attrs, revFormat: null, revMark: null, docxSdt: null } };
  };
  return { ...was(node), content: node.content?.map((row) => ({ ...was(row), content: row.content?.map((cell) => {
    const before: TiptapNode = { ...was(cell), content: [{ type: 'paragraph' }] };
    // A grid column left out stays so, or the cells of the two would not pair.
    return isGridGap(cell) === isGridGap({ ...before, content: cell.content }) ? before : { ...cell, content: before.content };
  }) })) };
}

const cellRecords = new WeakMap<TableCell, RevFormat>();
// w:tblPrChange, w:trPrChange and w:tcPrChange where the former table writes other properties,
// which holds what a change of the table alone gives its rows and cells. Word takes a table back
// as one set of table, row and cell properties: where only some rows have a record, their columns
// come back narrow, so one record puts one on every row and cell, those that say the same too.
function writeTableChanges(table: Table, node: TiptapNode, former: () => Table): void {
  const rows = (node.content ?? []).filter((r) => r.type === 'tableRow'), of = (n?: TiptapNode) => n?.attrs?.revFormat as RevFormat | null | undefined;
  const inRow = rows.map((row) => of(row) ?? row.content?.map(of).find(Boolean));
  const any = of(node) ?? inRow.find(Boolean);
  if (!any) return;
  const before = former();
  const props = (el: unknown, name: string) => rootOf(el).find((p) => p?.rootKey === `w:${name}`);
  const said = (list: any[]) => JSON.stringify(list).replaceAll(TABLE_STYLE_LINK, '');
  const known = (el: any, order: string[]) => (el ? rootOf(el) : []).filter((p) => order.includes(String(p?.rootKey).slice(2)) && !/^w:(?:ins|del|cellIns|cellDel)$/.test(p.rootKey));
  type Pair = [now: any, old: any[], name: string, rev: RevFormat];
  const pair = (now: unknown, was: unknown, name: string, order: string[], rev: RevFormat): Pair => [props(now, name), known(props(was, name), order), name, rev];
  const differs = ([own, old, name]: Pair) => !!own && said(old) !== said(known(own, { tblPr: TBLPR_ORDER, trPr: TRPR_ORDER, tcPr: TCPR_ORDER }[name]!));
  const record = ([own, old, name, rev]: Pair) => {
    if (!own) return;
    const change = (ImportedXmlComponent.fromXmlString(`<w:${name}Change ${txbxRevAttrs(rev)}><w:${name}/></w:${name}Change>`) as any).root[0];
    rootOf(change).find((c) => c?.rootKey === `w:${name}`).root.push(...old);
    rootOf(own).push(change);
  };
  const lines = (t: Table) => rootOf(t).filter((r) => r instanceof TableRow), cells = (r: TableRow) => rootOf(r).filter((c) => c instanceof TableCell);
  const was = lines(before), pairs = [pair(table, before, 'tblPr', TBLPR_ORDER, any)];
  lines(table).forEach((row, r) => {
    const old = cells(was[r]);
    pairs.push(pair(row, was[r], 'trPr', TRPR_ORDER, inRow[r] ?? any), ...cells(row).map((cell, c) => pair(cell, old[c], 'tcPr', TCPR_ORDER, cellRecords.get(cell) ?? inRow[r] ?? any)));
  });
  if (pairs.some(differs)) pairs.forEach(record);
}

// Word's Table Style Options as w:tblLook, its bit mask beside the flags older readers lack.
function lookAttrs(look: ReturnType<typeof parseTableLook>): Record<string, string> {
  const on = { firstRow: look.headerRow, lastRow: look.lastRow, firstColumn: look.firstColumn, lastColumn: look.lastColumn, noHBand: !look.bandedRow, noVBand: !look.bandedColumn };
  const bits = Object.values(on).reduce((sum, v, i) => sum + (v ? 0x20 << i : 0), 0);
  return { val: bits.toString(16).toUpperCase().padStart(4, '0'), ...Object.fromEntries(Object.entries(on).map(([k, v]) => [k, v ? '1' : '0'])) };
}

// What follows w:tcFitText in a cell's properties.
const AFTER_FIT = ['w:vAlign', 'w:hideMark', 'w:cellIns', 'w:cellDel', 'w:cellMerge', 'w:tcPrChange'];
// A property the library has no option for, put before those the schema wants after it.
function addProperty(owner: Table | TableCell | Paragraph, xml: string, followers: string[] = []): void {
  const props = (owner as any).root[0].root as any[];
  const at = props.findIndex((p) => followers.includes(p?.rootKey));
  props.splice(at < 0 ? props.length : at, 0, (ImportedXmlComponent.fromXmlString(xml) as any).root[0]);
}

// A w:w in fiftieths of a percent, or a literal "50%", as a fraction; the page holds no more than 1.
const shareOf = (w: string) => Math.min(1, parseFloat(w) / (w.endsWith('%') ? 100 : 5000));
const textGaps = (float: ITableFloatOptions) => Object.fromEntries((['leftFromText', 'rightFromText', 'topFromText', 'bottomFromText'] as const)
  .map((side) => [side, String(float[side] ?? 0)]));
// The gaps, where the frame's are no longer the ones the import reads from the element.
const changedGaps = (a: Record<string, string>, float: ITableFloatOptions) => {
  const cm = (name: string) => Math.round((Number(a[name]) || 0) * 254 / 1440) / 100;
  const side = cm('leftFromText') || cm('rightFromText');
  const read = { leftFromText: side, rightFromText: side, topFromText: cm('topFromText'), bottomFromText: cm('bottomFromText') };
  const gaps = textGaps(float);
  return Object.entries(read).every(([k, v]) => String(cmToTwip(v)) === gaps[k]) ? {} : gaps;
};
const TBLPR_ORDER = ['tblStyle', 'tblpPr', 'tblOverlap', 'bidiVisual', 'tblStyleRowBandSize', 'tblStyleColBandSize', 'tblW', 'jc', 'tblCellSpacing', 'tblInd',
  'tblBorders', 'shd', 'tblLayout', 'tblCellMar', 'tblLook', 'tblCaption', 'tblDescription', 'tblPrChange'];
const TCPR_ORDER = ['cnfStyle', 'tcW', 'gridSpan', 'hMerge', 'vMerge', 'tcBorders', 'shd', 'noWrap', 'tcMar', 'textDirection', 'tcFitText', 'vAlign', 'hideMark',
  'cellIns', 'cellDel', 'cellMerge', 'tcPrChange'];
const TRPR_ORDER = ['gridBefore', 'gridAfter', 'wBefore', 'wAfter', 'cantSplit', 'trHeight', 'tblHeader', 'tblCellSpacing', 'jc', 'hidden', 'ins', 'del', 'trPrChange'];
const TCBORDERS_ORDER = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV', 'tl2br', 'tr2bl'];
const rootOf = (el: unknown) => (el as { root: any[] }).root;
const rawElement = (e: TableRawEl) => (ImportedXmlComponent.fromXmlString(tableRawXml(e)) as any).root[0];
// A carried property (docxTableRaw.ts) at its place in the schema's order, over the one
// written; the borders inside a cell join its own.
function placeProperty(props: any[], e: TableRawEl, order: string[]): void {
  const at = props.findIndex((p) => p?.rootKey === `w:${e.n}`);
  if (at >= 0 && e.n === 'tcBorders') { for (const c of e.c ?? []) placeProperty(rootOf(props[at]), c, TCBORDERS_ORDER); return; }
  if (at >= 0) { props[at] = rawElement(e); return; }
  const next = props.findIndex((p) => order.indexOf(String(p?.rootKey).slice(2)) > order.indexOf(e.n));
  props.splice(next < 0 ? props.length : next, 0, rawElement(e));
}

// A cell standing for grid columns the row left out, as long as nothing was put in it.
const isGridGap = (cell: TiptapNode) => normalizeTableRaw('cell', cell.attrs?.docxRaw)?.some((e) => e.n === 'gridGap')
  && (['borderTop', 'borderBottom', 'borderLeft', 'borderRight'] as const).every((s) => parseBorderAttr(cell.attrs?.[s] as string | null) === 'none')
  && !cell.attrs?.backgroundColor && !cell.attrs?.revMark && ((cell.attrs?.rowspan as number) ?? 1) === 1
  && cell.content?.length === 1 && cell.content[0].type === 'paragraph' && !cell.content[0].content?.length;

// The row's carried properties, and w:gridBefore/w:gridAfter for its gaps at either end.
function writeRowRaw(out: TableRow, row: TiptapNode, table: TiptapNode['attrs']): void {
  const props = rootOf(rootOf(out)[0]);
  const cells = row.content ?? [];
  if (cells.some((c) => !isGridGap(c))) {
    for (const [side, list] of [['Before', cells], ['After', [...cells].reverse()]] as const) {
      const n = list.findIndex((c) => !isGridGap(c));
      const gone = (side === 'Before' ? out.cells.slice(0, n) : out.cells.slice(-n)) as TableCell[];
      // A cell a row above reaches down with may lie at the edge instead.
      if (!n || gone.some((c) => c.options.verticalMerge)) continue;
      const span = list.slice(0, n).reduce((sum, c) => sum + ((c.attrs?.colspan as number) || 1), 0);
      const width = gone.reduce((sum, c) => sum + (Number(c.options.width?.size) || 0), 0);
      placeProperty(props, { n: `grid${side}`, a: { val: String(span) } }, TRPR_ORDER);
      if (width) placeProperty(props, { n: `w${side}`, a: { w: String(width), type: 'dxa' } }, TRPR_ORDER);
      for (const c of gone) rootOf(out).splice(rootOf(out).indexOf(c), 1);
    }
  }
  for (const e of currentTableRaw('row', row.attrs?.docxRaw, rowRawKeys(row, table))) {
    if (e.n === BY_STYLE && !exportCarriedStyles.has(String(table?.tableStyle))) continue;
    if (e.n === 'tblPrEx') rootOf(out).unshift(rawElement(e));
    else placeProperty(props, e, TRPR_ORDER);
  }
  if (row.attrs?.docxSdt) props.push(...runsFromXml(heldMarker(row.attrs.docxSdt)));
}

// Word's fields know the levels 1 to 9: with any other in it, an update replaces the whole
// contents by an error message.
const WORD_TOC_LEVELS = 9;
const tocLevelRange = (from: number, to: number): string => `${from}-${Math.min(WORD_TOC_LEVELS, to)}`;

// `\t "Style,1,Other,2"`: the additional styles, by the name the file's styles carry, in the
// list separator of the file.
function tocStyleSwitch(value: unknown): string {
  const styles = tocSourceStyles(value), sep = exportListSeparator;
  return styles.length ? ` \\t "${styles.flatMap((s) => [(s.name ?? wordStyleName(s.style)).replaceAll('"', '').replaceAll(sep, ''), Math.min(WORD_TOC_LEVELS, s.level)]).join(sep)}"` : '';
}

// The TOC field of a contents. Without `\u` the headings go by their style alone: then the
// range stands first and, without `\h`, after a second space. This program's older files
// left `\u` out with neither, meaning every heading (`olderOwnContents`).
function contentsField(a: Record<string, any>, noPages: boolean, pagelessRange: string): string {
  const { from, to, depth } = tocRange(a);
  const range = to ? `\\o "${tocLevelRange(Math.min(from, WORD_TOC_LEVELS), to)}"` : '', links = a.links === false ? '' : '\\h';
  const outline = a.outline !== false && to > 0;
  return [outline || links || !range ? 'TOC' : 'TOC ', ...(outline ? [links, range] : [range, links])].filter(Boolean).join(' ') + tocStyleSwitch(a.sourceStyles)
    + (noPages ? ` \\n ${tocLevelRange(1, depth)}` : pagelessRange) + (outline ? ' \\u' : '');
}

// An index paragraph's direct formatting, through the block's own writer.
function lookOfRow({ para, styleName }: { para: Record<string, unknown>; styleName?: unknown }): IParagraphPropertiesOptions {
  const attrs = { ...(styleName ? { styleName } : {}), ...para };
  const { alignment, spacing, indent, contextualSpacing, shading, border, bidirectional } = paragraphProps({ type: 'paragraph', attrs }, {});
  return { spacing, indent, contextualSpacing, shading, border, bidirectional, ...(para.textAlign ? { alignment } : {}) };
}

function runOfLook(text?: TextProps): Writable<IRunStylePropertiesOptions> {
  if (!text || !Object.keys(text).length) return {};
  const run = runPropsFromMarks([], text);
  if (text.bold != null) run.bold = text.bold;
  if (text.italic != null) run.italics = text.italic;
  styleLinesToRun(run, text);
  if (text.underline === false) run.underline = { type: UnderlineType.NONE };
  if (text.strike === false) run.strike = false;
  return run;
}

// An index (TOC/INDEX/BIBLIOGRAPHY) as a complex field whose result is the editor's
// cached rows: Word shows them as saved, and a field update regenerates them. Asking for one
// on opening is left to an index without rows: Word puts that question to the reader.
function indexFieldParagraphs(node: TiptapNode, kind: IndexKind, contentWidthCm: number, breakBefore = false): Paragraph[] {
  const a = node.attrs ?? {};
  const noPages = a.pageNumbers === false;
  // Word's `\n` takes one range of levels: the page-less ones from first to last.
  const pageless = kind === 'toc' && !noPages ? pagelessLevels(a.pagelessLevels) : null;
  const pagelessRange = pageless && pageless[0] <= WORD_TOC_LEVELS ? ` \\n ${tocLevelRange(pageless[0], pageless[pageless.length - 1])}` : '';
  const carried = typeof a.fieldSwitches === 'string' ? a.fieldSwitches : '';
  const bare = listsBareCaptions(a), kept = carried.replace(/\\a(?: |$)/, '').trim();
  // What stands between a term and its pages: the file's own, else a tab.
  const separator = (kind === 'alphabetical' && /\\e "([^"]*)"/.exec(carried)?.[1]) || '\t';
  const instr =
    // `\n` is a TOC switch that INDEX has no counterpart for; Word ignores the unknown
    // one and regenerates its rows, and this side reads it back.
    kind === 'alphabetical' ? `INDEX \\c "${indexColumns(node)?.count ?? 1}"${separator === '\t' ? ' \\e "\t"' : ''}${noPages ? ' \\n' : ''}${carried ? ` ${carried}` : ''}`
    : kind === 'bibliography' ? 'BIBLIOGRAPHY'
    // `\n` over the whole range: Word's switch takes levels, the editor's index is
    // all-or-nothing.
    : (kind === 'toc' ? contentsField(a, noPages, pagelessRange)
    // `\c` as a word processor's own Insert Table of Figures, unless the file had `\a`,
    // whose rows leave the label and number out.
    : `TOC \\h \\${bare ? 'a' : 'c'} "${docxSeqName(indexSeqCategory(kind, a.seqCategory), a.seqName)}"${noPages ? ' \\n' : ''}`) + (kept ? ` ${kept}` : '');
  const raw = Array.isArray(a.entries) ? (a.entries as { text?: unknown; level?: unknown; page?: unknown; pages?: unknown; see?: unknown; anchor?: unknown }[]) : [];
  const entries = raw.map((e) => ({
    text: typeof e.text === 'string' ? e.text : '',
    level: typeof e.level === 'number' && e.level >= 1 ? Math.round(e.level) : 1,
    // '' is a term heading its subentries, which lists no page.
    pages: indexPageText({
      page: pagePrint(e.page),
      ...(Array.isArray(e.pages) ? { pages: e.pages.map(pagePrint) } : {}),
      ...(typeof e.see === 'string' && e.see ? { see: e.see } : {}),
    }),
    anchor: typeof e.anchor === 'string' ? docxBookmarkName(e.anchor) : '',
  }));
  const noPage = kind === 'bibliography' || noPages;
  // Each row's stop carries its level's leader, which is how a Word file keeps one per level.
  const ownLeaders = kind === 'toc' ? levelLeaders(a.levelLeaders) : null;
  // A node without the attr has its default; null is an index without fill.
  const base = 'leader' in a ? (typeof a.leader === 'string' ? a.leader : null) : '.';
  const leaderOf = (level: number) => DOCX_LEADER[String(leaderOfLevel(base, ownLeaders, level) ?? '')];
  // In columns the rows end at their column's edge.
  const cols = indexColumns(node);
  const rowWidthCm = cols ? (contentWidthCm - cols.gapCm * (cols.count - 1)) / cols.count : contentWidthCm;
  noteTocLevels(node, rowWidthCm);
  const unfinished = !raw.length || (!noPage && raw.some((e) => e.page == null && !Array.isArray(e.pages) && !e.see));
  exportIndexUnfinished ||= unfinished;
  const open = runsFromXml(
    `<w:r><w:fldChar w:fldCharType="begin"${unfinished ? ' w:dirty="true"' : ''}/></w:r>`
    + `<w:r><w:instrText xml:space="preserve"> ${escapeXml(instr)} </w:instrText></w:r>`
    + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>');
  const close = runsFromXml('<w:r><w:fldChar w:fldCharType="end"/></w:r>');
  const brk = breakBefore ? { pageBreakBefore: true } : {};
  if (!entries.length) return [new Paragraph({ children: [...open, ...close], ...brk })];
  const levelStyles = Array.isArray(a.levelStyles) ? (a.levelStyles as unknown[]) : [];
  // A level's own style where the file named one, else one level = 0.5cm — the indent the
  // editor draws (LibreOffice's own Contents 1…5).
  // An alphabetical row names Word's own index level style (`indexLevelStylesXml`): that
  // is how a term heading its subentries is told from a letter row on the way back. So does
  // a contents made here, whose rows an update in Word then leaves as they are.
  const own = (level: number): string | null => {
    const name = levelStyles[level - 1];
    return typeof name === 'string' && name ? docxStyleId(name) : kind === 'alphabetical' ? `Index${Math.min(9, level)}`
      : mintsLevelStyles(node) && exportTocLevels.has(level) ? `TOC${level}` : null;
  };
  const formats = levelFormats(a.levelFormats);
  // The level's direct formatting goes on each row.
  const propsOf = (level: number) => {
    const para = formats?.[level - 1]?.para ?? {}, style = own(level);
    const indent = !style && para.indent === undefined && level > 1 ? { indent: levelIndentCm(level) } : {};
    return { style: style ?? undefined, ...lookOfRow({ para: { ...indent, ...para, dir: a.dir }, styleName: style ? levelStyles[level - 1] : null }) };
  };
  const runOf = (level: number) => runOfLook(formats?.[level - 1]?.text);
  // The stops a tab in the text goes to, where the level's style does not say them.
  const textTabs = (e: { text: string; level: number }) => {
    if (!e.text.includes('\t')) return [];
    const { stops, own: direct, style, fallback } = levelTextStops(a, e.level, entries, exportSheet);
    return docxTabStops(fallback ? formatTabStops(stops) : direct, style) ?? [];
  };
  // A linked row's page is Word's own PAGEREF, which its update of the numbers alone renews.
  const rowRuns = (e: (typeof entries)[number]): Inline[] => {
    const look = runOf(e.level);
    const paged = !noPage && e.pages && !(pageless && e.level >= pageless[0] && e.level <= pageless[pageless.length - 1]);
    return [
      ...e.text.split('\n').flatMap((line, li) => line.split('\t').flatMap((part, ti) => [
        ...(ti ? [new TextRun({ ...look, children: [new Tab()] })] : []),
        new TextRun({ ...look, text: part, ...(li && !ti ? { break: 1 } : {}) }),
      ])),
      ...(paged ? [new TextRun({ ...look, ...(separator === '\t' ? { children: [new Tab()] } : { text: separator }) }), ...(e.anchor ? complexField(`PAGEREF ${e.anchor} \\h`, e.pages, look) : [new TextRun({ ...look, text: e.pages })])] : []),
    ];
  };
  return entries.map((e, i) => new Paragraph({
    ...(i === 0 ? brk : {}),
    ...propsOf(e.level),
    // Written even with no page number running to it: it is where the row's leader is
    // kept, and a stop no tab reaches changes nothing on the page.
    tabStops: [...textTabs(e), { type: TabStopType.RIGHT, position: cmToTwip(tabOfLevel(a, e.level) ?? rowWidthCm), ...(leaderOf(e.level) ? { leader: leaderOf(e.level) } : {}) }],
    children: [
      ...(i === 0 ? open : []),
      ...(e.anchor ? [new InternalHyperlink({ anchor: e.anchor, children: rowRuns(e) as TextRun[] })] : rowRuns(e)),
      ...(i === entries.length - 1 ? close : []),
    ],
  }));
}

// Whether a contents is one the editor made: rows from a file have a style or formatting.
const mintsLevelStyles = (node: TiptapNode): boolean => indexKindOf(node.attrs?.index) === 'toc'
  && !(Array.isArray(node.attrs?.levelStyles) && node.attrs!.levelStyles.some(Boolean)) && !levelFormats(node.attrs?.levelFormats);

// Collects what a contents made here says of its levels: the indent the editor draws, and the
// index's stop with its level's leader, which an update takes from the style. A stop two of
// them disagree on stays with the rows, a style's being added to a row's own.
function noteTocLevels(node: TiptapNode, contentWidthCm: number): void {
  if (!mintsLevelStyles(node)) return;
  const a = node.attrs ?? {}, depth = Math.min(WORD_TOC_LEVELS, tocRange(a).depth);
  const base = 'leader' in a ? (typeof a.leader === 'string' ? a.leader : null) : '.';
  for (let level = 1; level <= depth; level++) {
    if (exportSheet.paragraph[`Contents ${level}`]) continue;
    const paged = a.pageNumbers !== false && !pagelessLevels(a.pagelessLevels)?.includes(level);
    const said: TocLevelStyle = {
      level,
      pos: paged ? String(cmToTwip(tabOfLevel(a, level) ?? contentWidthCm)) : '',
      leader: paged ? DOCX_LEADER[String(leaderOfLevel(base, levelLeaders(a.levelLeaders), level) ?? '')] ?? '' : '',
      left: level > 1 ? String(cmToTwip(levelIndentCm(level))) : '',
    };
    const other = exportTocLevels.get(level);
    exportTocLevels.set(level, other && (other.pos !== said.pos || other.leader !== said.leader) ? { ...said, pos: '', leader: '' } : said);
  }
}

// Word's "toc 1"… for the collected levels.
function tocLevelStylesXml(): string[] {
  const made = [...exportTocLevels.values()].sort((a, b) => a.level - b.level);
  const others = Array.from({ length: 9 }, (_, i) => i + 1).filter((l) => exportSheet.paragraph[`Contents ${l}`]);
  const mark = tocStylesMark(made, others);
  return made.map(({ level, pos, leader, left }) => {
    const stop = pos && `<w:tabs><w:tab w:val="right"${leader ? ` w:leader="${leader}"` : ''} w:pos="${pos}"/></w:tabs>`;
    const ind = left && `<w:ind w:left="${left}"/>`;
    return `<w:style w:type="paragraph" w:styleId="TOC${level}"><w:name w:val="toc ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>`
      + `<w:uiPriority w:val="39"/><w:unhideWhenUsed/><w:rsid w:val="${mark}"/>${stop || ind ? `<w:pPr>${stop}${ind}</w:pPr>` : ''}</w:style>`;
  });
}

// Word's built-in index level styles ("index 1"…), for the levels an alphabetical index
// uses and the document does not define itself.
function indexLevelStylesXml(doc: TiptapNode, own: Set<string>): string[] {
  let deepest = 0;
  for (const n of doc.content ?? []) {
    if (n.type !== 'tableOfContents' || indexKindOf(n.attrs?.index) !== 'alphabetical') continue;
    const styles = Array.isArray(n.attrs?.levelStyles) ? n.attrs!.levelStyles as unknown[] : [];
    for (const e of Array.isArray(n.attrs?.entries) ? n.attrs!.entries as { level?: number }[] : []) {
      const level = Math.min(9, Math.max(1, Math.round(Number(e.level) || 1)));
      if (!styles[level - 1]) deepest = Math.max(deepest, level);
    }
  }
  return [...tocLevelStylesXml(), ...Array.from({ length: deepest }, (_, i) => i + 1).filter((l) => !own.has(`Index${l}`)).map((l) =>
    `<w:style w:type="paragraph" w:styleId="Index${l}"><w:name w:val="index ${l}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>`
    + `<w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:pPr><w:ind w:left="${240 * l}" w:hanging="240"/></w:pPr></w:style>`)];
}

// A floating text box whose whole content is one table — the editor's floating table. w:tblpPr
// has no place for the frame's own outline or fill; the table's borders carry over. An
// in-line box keeps its line, so it stays a box.
function floatingTableOf(node: TiptapNode): TiptapNode | null {
  if (node.type !== 'textBox' || node.content?.length !== 1 || (node.attrs?.wrap ?? 'inline') === 'inline') return null;
  return node.content[0].type === 'table' ? node.content[0] : null;
}

function frameWidthCm(box: TiptapNode, fallbackCm: number): number {
  const w = box.attrs?.width;
  return typeof w === 'number' && w > 0 ? (w * 2.54) / 96 : fallbackCm;
}

// A side frame with no x of its own stands at its paragraph's text edge, which beside an
// indent only an x can name (as throughAtIndent).
function atTextEdge(box: TiptapNode, para: TiptapNode, contentWidthCm: number): TiptapNode {
  const a = box.attrs ?? {}, right = a.wrap === 'right', indent = para.attrs?.[right ? 'indentRight' : 'indent'];
  if ((a.wrap !== 'left' && !right) || typeof indent !== 'number' || !indent || typeof a.wrapOffset === 'number') return box;
  return movedFrameRaw(box, { ...a, wrapOffset: right ? contentWidthCm - indent - frameWidthCm(box, contentWidthCm) : indent });
}

// Each of a paragraph's floating-table frames becomes a table of its own ahead of it,
// and the paragraph comes back without them.
function emitFloatingTables(
  node: TiptapNode, contentWidthCm: number, num: Numbering, out: (Paragraph | Table | TableOfContents)[], inZone = false,
): TiptapNode {
  const floats = (node.content ?? []).filter(c => floatingTableOf(c));
  if (!floats.length) return node;
  for (const float of floats) {
    const box = inZone ? float : atTextEdge(float, node, contentWidthCm);
    out.push(tableToDocx(floatingTableOf(box)!, frameWidthCm(box, contentWidthCm), num, { box, outerCm: contentWidthCm }));
  }
  return { ...node, content: (node.content ?? []).filter(c => !floats.includes(c)) };
}

// The frame's place as w:tblpPr: the x either an offset or the side it takes, the y
// counted from the page, its body or the text it rides, and the wrap gap on both sides.
function tableFloatOptions(box: TiptapNode): ITableFloatOptions {
  const a = box.attrs ?? {};
  const g = wrapGap(a.wrapDist);
  const x = typeof a.wrapOffset === 'number' ? a.wrapOffset : null;
  const share = shareAbove(a);
  return {
    horizontalAnchor: TableAnchorType.MARGIN,
    ...(x != null
      ? { absoluteHorizontalPosition: cmToTwip(x) }
      : { relativeHorizontalPosition: a.wrap === 'right' ? RelativeHorizontalPosition.RIGHT : RelativeHorizontalPosition.LEFT }),
    verticalAnchor: a.wrapFromPage === true ? TableAnchorType.PAGE : a.wrapFromBody === true ? TableAnchorType.MARGIN : TableAnchorType.TEXT,
    ...(share != null
      ? { relativeVerticalPosition: share === 1 ? RelativeVerticalPosition.BOTTOM : RelativeVerticalPosition.CENTER }
      : { absoluteVerticalPosition: cmToTwip(typeof a.wrapOffsetY === 'number' ? a.wrapOffsetY : 0) }),
    leftFromText: cmToTwip(g.left),
    rightFromText: cmToTwip(g.right),
    topFromText: cmToTwip(g.top),
    bottomFromText: cmToTwip(g.bottom),
  };
}

// Word has no page break on a table: its first cell's paragraph asks for the page, and
// both word processors move the whole table there.
function breakInFirstCell(table: TiptapNode): TiptapNode {
  const [row, ...rows] = table.content ?? [];
  const [cell, ...cells] = row?.content ?? [];
  const [para, ...rest] = cell?.content ?? [];
  if (table.attrs?.breakBefore !== 'page' || !para) return table;
  const broken = (b: TiptapNode): TiptapNode => {
    const at = { ...b, attrs: { ...b.attrs, breakBefore: 'page' } };
    const [item, ...items] = b.content ?? [], [lead, ...more] = item?.content ?? [];
    return b.type === 'table' ? breakInFirstCell(at)
      : (b.type === 'bulletList' || b.type === 'orderedList') && lead ? { ...b, content: [{ ...item, content: [broken(lead), ...more] }, ...items] } : at;
  };
  const first = broken(para);
  return { ...table, content: [{ ...row, content: [{ ...cell, content: [first, ...rest] }, ...cells] }, ...rows] };
}

// ---- top-level walk --------------------------------------------------------
function blocksToDocx(content: TiptapNode[], num: Numbering, contentWidthCm: number, inZone = false): (Paragraph | Table | TableOfContents)[] {
  const out: (Paragraph | Table | TableOfContents)[] = [];
  for (const node of content) {
    if (node.type === 'paragraph' || node.type === 'heading') {
      // A frame holding nothing but a table is Word's floating table: a table of its own
      // ahead of the paragraph anchoring it, placed by w:tblpPr, not a shape in its run.
      out.push(...paragraphsToDocx(emitFloatingTables(node, contentWidthCm, num, out, inZone), { num }));
    } else if (node.type === 'bulletList' || node.type === 'orderedList') {
      for (const part of splitOpening(node)) listEntryToDocx(part, num, out);
    } else if (node.type === 'table') {
      out.push(tableToDocx(breakInFirstCell(node), contentWidthCm, num));
    } else if (node.type === 'image') {
      out.push(new Paragraph({ children: inlineToRuns([node]) }));
    } else if (node.type === 'tableOfContents') {
      // A real field (TOC/INDEX/BIBLIOGRAPHY) whose result is the editor's cached rows.
      // A list of figures/tables is the same field over a caption label (\c) instead of
      // the heading levels. The title is a plain bold paragraph so it isn't itself
      // listed, and is omitted where the index has none.
      const kind = indexKindOf(node.attrs?.index);
      const before = out.length;
      const tocTitle = indexTitleOf(node);
      // The break rides whichever paragraph the index opens with — its title, else the
      // field's own first row, which is where Word keeps it.
      const brk = node.attrs?.breakBefore === 'page';
      const titleStyle = typeof node.attrs?.titleStyle === 'string' && node.attrs.titleStyle;
      if (tocTitle && titleStyle) out.push(new Paragraph({ ...lookOfRow({ para: { dir: node.attrs?.dir }, styleName: titleStyle }), style: docxStyleId(titleStyle), children: [new TextRun(tocTitle)], ...(brk ? { pageBreakBefore: true } : {}) }));
      else if (tocTitle) {
        // The look of a chapter heading as direct formatting, as the page draws it: in the
        // heading's own style the index would list itself.
        const { para, text } = resolveStyle(exportSheet, 'Heading 1');
        out.push(new Paragraph({ ...lookOfRow({ para: { ...para, dir: node.attrs?.dir } }), children: [new TextRun({ ...runOfLook(text), text: tocTitle })], ...(brk ? { pageBreakBefore: true } : {}) }));
      }
      out.push(...indexFieldParagraphs(node, kind, contentWidthCm, brk && !tocTitle));
      if (node.attrs?.docxSdt) for (const p of out.slice(before)) rootOf(p).push(...runsFromXml(heldMarker(node.attrs.docxSdt)));
    }
  }
  return out;
}

const indexTitleOf = (node: TiptapNode): string => {
  const raw = node.attrs?.title;
  return typeof raw === 'string' ? raw : INDEX_TITLES[indexKindOf(node.attrs?.index)];
};

// The columns an index lays its rows out in, null for one.
function indexColumns(node: TiptapNode): { count: number; gapCm: number; widths: string | null } | null {
  const n = Number(node.attrs?.columns);
  if (node.type !== 'tableOfContents' || !(n > 1)) return null;
  return { count: Math.min(3, Math.round(n)), gapCm: Number(node.attrs?.columnGapCm) || INDEX_COLUMN_GAP_CM, widths: columnWidthsAttr(node.attrs?.columnWidths) };
}

// One body section: a run of ordinary blocks (columns: null) or one columns node's
// content. DOCX has no block-level column container — a mid-document multi-column
// region is its own section, delimited by continuous section breaks.
type BodyGroup = {
  // Which header/footer set the group belongs to (index into HfExport.sections).
  section: number;
  columns: { count: number; gapCm: number; separator?: boolean; widths: string | null } | null;
  children: (Paragraph | Table | TableOfContents)[];
};

// Equal columns, or a w:col per column with its own width and gap.
function columnChildren(cols: NonNullable<BodyGroup['columns']>, textCm: number): { equalWidth: boolean; children?: Column[] } {
  const own = columnWidthsFor(cols.widths, cols.count, cols.gapCm, textCm);
  return own ? { equalWidth: false, children: own.widths.map((width, i) => new Column({ width, space: own.gaps[i] ?? 0 })) } : { equalWidth: true };
}

const startsSection = (node: TiptapNode): boolean => opensSectionJson(node);

// `widthCm(section)`: the text width the section's blocks are sized against, `rtlAt` its direction.
function bodyGroups(content: TiptapNode[], num: Numbering, widthCm: (section: number) => number, rtlAt: (section: number) => boolean): BodyGroup[] {
  const groups: BodyGroup[] = [];
  let section = 0;
  exportSectionRtl = rtlAt(0);
  let plain: TiptapNode[] = [];
  // Adjacent equal-attr fragments (a columnsFlow page-split chain) = one section;
  // their blocks are collected raw so page-split paragraphs merge before serializing.
  let cols: { count: number; gapCm: number; separator: boolean; widths: string | null; blocks: TiptapNode[] } | null = null;
  const flushPlain = () => {
    if (!plain.length) return;
    groups.push({ section, columns: null, children: blocksToDocx(plain, num, widthCm(section)) });
    plain = [];
  };
  const flushCols = () => {
    if (!cols) return;
    exportInColumns = cols.count > 1;
    groups.push({
      section,
      columns: { count: cols.count, gapCm: cols.gapCm, separator: cols.separator, widths: cols.widths },
      // A table in the section fills one column.
      children: blocksToDocx(mergeJoinedParagraphsJson(cols.blocks), num,
        (widthCm(section) - cols.gapCm * (cols.count - 1)) / cols.count),
    });
    exportInColumns = false;
    cols = null;
  };
  for (const node of content) {
    if (startsSection(node)) {
      flushCols();
      flushPlain();
      exportSectionRtl = rtlAt(++section);
    }
    if (node.type === 'columns') {
      const a = node.attrs ?? {};
      const count = typeof a.count === 'number' ? clampColumnCount(a.count) : 2;
      const gapCm = typeof a.gapCm === 'number' && Number.isFinite(a.gapCm) ? Math.min(5, Math.max(0, a.gapCm)) : 0.5;
      const separator = a.separator === true;
      const widths = columnWidthsAttr(a.widths);
      if (cols && sameColumns(cols, { count, gapCm, separator, widths })) {
        cols.blocks.push(...(node.content ?? []));
      } else {
        flushCols();
        flushPlain();
        cols = { count, gapCm, separator, widths, blocks: [...(node.content ?? [])] };
      }
    } else if (indexColumns(node)) {
      // An index in columns is a columns section of its own, its title above it.
      flushCols();
      flushPlain();
      const children = blocksToDocx([node], num, widthCm(section));
      if (indexTitleOf(node)) groups.push({ section, columns: null, children: children.splice(0, 1) });
      groups.push({ section, columns: indexColumns(node), children });
    } else {
      flushCols();
      plain.push(node);
    }
  }
  flushCols();
  flushPlain();
  if (!groups.length) groups.push({ section: 0, columns: null, children: [] });
  exportSectionRtl = false;
  return groups;
}

// The style name a block carries: its own, else the node type's default.
// The w:ind character attributes of a block, as 'name=value' pairs (hundredths of a
// character). A hanging count adds to the left one on import, so it is taken off here.
function indentCharsPayload(attrs: TiptapNode['attrs']): string {
  const n = (v: unknown) => (typeof v === 'number' ? Math.round(v * 100) : 0);
  const first = n(attrs?.indentFirstChars);
  const left = n(attrs?.indentChars);
  const right = n(attrs?.indentRightChars);
  // A hanging count alone would read back as a left indent too, so it needs a left count.
  const hanging = first < 0 && left ? -first : 0;
  return [left ? `leftChars=${Math.max(0, left - hanging)}` : '', first > 0 ? `firstLineChars=${first}` : '',
    hanging ? `hangingChars=${hanging}` : '', right ? `rightChars=${right}` : ''].filter(Boolean).join(' ');
}

// The size a block's unmarked text is set in, in points; a character indent counts in it.
function blockPt(node: TiptapNode): number {
  const own = node.attrs?.fontSize;
  if (typeof own === 'string' && own) return parseFloat(own);
  return resolveStyle(exportSheet, styleOf(node)).text.fontSizePt ?? 12;
}

// Stamps each display formula with its paragraph's alignment, the attr over the named
// style's, for its m:jc: Word places a math paragraph by that alone, not by w:jc.
// An unaligned paragraph sits at the edge its direction starts at.
function alignDisplayFormulas(node: TiptapNode): TiptapNode {
  if (!node.content?.length) return node;
  const ta = node.attrs?.textAlign;
  const align = node.type === 'paragraph' || node.type === 'heading'
    ? (ta === 'left' || ta === 'center' || ta === 'right' || ta === 'justify' ? ta
      : resolveStyle(exportSheet, styleOf(node)).para.textAlign ?? (isRtl(node.attrs) ? 'right' : 'left'))
    : null;
  // The text's own alignment goes to the w:jc, for what follows the formula in Word.
  const only = align && node.content.length === 1 ? node.content[0] : null;
  const own = only?.type === 'formula' && only.attrs?.display === true ? only.attrs.textAlign : null;
  const attrs = typeof own === 'string' ? { ...node.attrs, textAlign: own || null } : node.attrs;
  return { ...node, attrs, content: node.content.map((c) => c.type === 'formula' && c.attrs?.display === true && align
    ? { ...c, attrs: { ...c.attrs, align: align === 'justify' ? 'left' : align } }
    : alignDisplayFormulas(c)) };
}

function styleOf(node: TiptapNode): string {
  const own = node.attrs?.styleName;
  if (typeof own === 'string' && own) return own;
  return node.type === 'heading' ? `Heading ${(node.attrs?.level as number) ?? 1}` : DEFAULT_STYLE;
}

// The paragraph style a note names, if it is not the stock note look.
function noteStyleName(node: TiptapNode): string | null {
  const own = node.attrs?.styleName;
  return typeof own === 'string' && own ? own : null;
}

// The indent a note writes beside its named style: none at the margin where the style
// stands there too, and the hang the editor draws for a note whose style names no indent.
function noteIndentOut(note: TiptapNode, own: Record<string, unknown>): Record<string, unknown> {
  const name = noteStyleName(note), para = name ? resolveStyle(exportSheet, name).para : null;
  if (!para || para.indent || para.indentFirst) return {};
  if (!ownNoteIndent(own)) return drawnNoteHang(own, para);
  return own.indent === 0 && own.indentFirst === 0 ? { indent: null, indentFirst: null } : {};
}

// ---- document styles -------------------------------------------------------
// Word style ids are XML names; "Heading 1" → "Heading1" (which is also what
// HeadingLevel.HEADING_1 references), "Standard" → Word's own default style "Normal".
export function docxStyleId(name: string, sheet: StyleSheet = exportSheet): string {
  if (name === DEFAULT_STYLE) return 'Normal';
  return idsOf(sheet, 'paragraph').get(name) ?? baseStyleId(name, 'paragraph');
}

// The ids of Word's own note styles: a note and its anchor name them, whoever defines them.
const NOTE_STYLE_IDS: Partial<Record<IdFamily, Record<string, string>>> = {
  paragraph: { 'footnote text': 'FootnoteText', 'endnote text': 'EndnoteText' },
  character: { 'footnote reference': 'FootnoteReference', 'endnote reference': 'EndnoteReference' },
};
const noteStyleId = (name: string, family: IdFamily): string | undefined => NOTE_STYLE_IDS[family]?.[name.toLowerCase()];

// Word's id for the styles of its indexes: a style's update goes by it as by the name.
const baseStyleId = (name: string, family: IdFamily): string => {
  const note = noteStyleId(name, family);
  if (note) return note;
  const toc = family === 'paragraph' ? /^toc ([1-9])$/.exec(wordIndexName(name)) : null;
  return toc ? `TOC${toc[1]}` : family === 'paragraph' && name === 'table of figures' ? 'TableofFigures' : plainStyleId(name);
};

// A name with no ASCII letter or digit still needs an id of its own.
const plainStyleId = (name: string): string =>
  name.replace(/[^A-Za-z0-9]/g, '') || `S${[...name].map((c) => c.codePointAt(0)!.toString(16)).join('')}`;

// Two names that strip to one id ("_Code", "Code") get ids of their own: a shared id makes
// one style vanish and can chain the other to itself, which crashes LibreOffice (probed).
// A name that is its own id keeps it; the others take a number after it.
// Table and list styles share the id space with every style before them (one w:styleId
// names one style of any type), so theirs come after the paragraph and character ids.
type IdFamily = 'paragraph' | 'character' | 'table' | 'list';
const styleIds = new WeakMap<StyleSheet, Partial<Record<IdFamily, Map<string, string>>>>();
function idsOf(sheet: StyleSheet, family: IdFamily): Map<string, string> {
  const cache = styleIds.get(sheet) ?? {};
  styleIds.set(sheet, cache);
  let ids = cache[family];
  if (ids) return ids;
  ids = new Map();
  // The note styles' ids are theirs alone, held by the document or not.
  const taken = new Set(['Normal', 'TableNormal', ...Object.values(NOTE_STYLE_IDS).flatMap((of) => Object.values(of))]);
  const notes = new Set<string>();
  if (family === 'table' || family === 'list') {
    for (const id of idsOf(sheet, 'paragraph').values()) taken.add(id);
    for (const name of Object.keys(sheet.character ?? {})) taken.add(docxCharStyleId(name, sheet));
    if (family === 'list') for (const id of idsOf(sheet, 'table').values()) taken.add(id);
  }
  const names = Object.keys(sheet[family] ?? {}).filter((n) => n !== DEFAULT_STYLE);
  const own = (n: string) => plainStyleId(n) === n;
  for (const name of [...names.filter(own), ...names.filter((n) => !own(n))]) {
    const base = baseStyleId(name, family);
    let id = base;
    if (noteStyleId(name, family) === base && !notes.has(base)) notes.add(base);
    else for (let i = 1; taken.has(id); i++) id = `${base}${i}`;
    taken.add(id);
    ids.set(name, id);
  }
  return (cache[family] = ids);
}

export const docxTableStyleId = (name: string, sheet: StyleSheet = exportSheet): string =>
  idsOf(sheet, 'table').get(name) ?? plainStyleId(name);
export const docxListStyleId = (name: string, sheet: StyleSheet = exportSheet): string =>
  idsOf(sheet, 'list').get(name) ?? plainStyleId(name);

// One w:styleId names one style of any type: a character style whose id a paragraph style
// has takes "Char" after it (the import maps ids back by w:name).
const paragraphIdSets = new WeakMap<StyleSheet, Set<string>>();
export function docxCharStyleId(name: string, sheet: StyleSheet = exportSheet): string {
  let taken = paragraphIdSets.get(sheet);
  if (!taken) paragraphIdSets.set(sheet, taken = new Set(['Normal', ...idsOf(sheet, 'paragraph').values()]));
  const id = idsOf(sheet, 'character').get(name) ?? plainStyleId(name);
  return taken.has(id) ? `${id}Char` : id;
}

// w:spacing in twips. A 0 resets the spacing above it, but the package skips a numeric 0,
// so it goes as '0pt' and `patchPackedXml` makes it a plain 0.
function docxSpacing(pt: number): number {
  return (pt ? Math.round(pt * 20) : '0pt') as number;
}

// One registry style → a Word paragraph style with its parent chain.
// A style's kerning as the editor draws it — its own statement, else its parent's, else on —
// with the size it starts at and the style's font size, where the chain names them.
type StyleKern = { on: boolean; fromPt: number | null; sizePt: number | null };
function styleKern(sheet: StyleSheet, name: string | null | undefined, seen = new Set<string>()): StyleKern {
  const st = name ? sheet.paragraph[name] : undefined;
  if (!st || seen.has(st.name)) return { on: true, fromPt: null, sizePt: null };
  seen.add(st.name);
  const up = styleKern(sheet, st.parent, seen);
  return { on: st.text.kerning ?? up.on, fromPt: st.text.kernFromPt ?? up.fromPt, sizePt: st.text.fontSizePt ?? up.sizePt };
}

// Word's w:kern for that: the file's own starting size where it gives the same answer at the
// style's size, else every run (half a point) or none.
function kernHalfPts(k: StyleKern): number {
  const from = k.fromPt != null ? Math.round(k.fromPt * 2) : null;
  const size = (k.sizePt ?? 12) * 2; // the 12pt docDefaults buildStyles writes
  if (from && (from <= size) === k.on) return from;
  return k.on ? 1 : 0;
}

// A run's w:kern: its own starting size where that gives the state drawn at the run's size
// (unknown: the paragraph's, at which the import decided it), else Word's own 1pt or off.
function runKernHalfPts(a: TiptapNode['attrs'] | undefined): number | null {
  const on = runKerns(a);
  if (on == null) return null;
  const from = typeof a?.kernFromPt === 'number' ? Math.round(a.kernFromPt * 2) : 0;
  const size = a?.fontSize ? fontSizeToHalfPoints(String(a.fontSize)) : undefined;
  if (from > 0 && (size == null || (size >= from) === on)) return from;
  return on ? 2 : 0;
}

function paragraphStyleOf(style: Style, sheet: StyleSheet): IParagraphStyleOptions {
  const p = style.para;
  const t = style.text;
  const run: Writable<IRunStylePropertiesOptions> = {};
  // The registry holds the on-screen family; the file declares its metric twin.
  const font = fontPair(t.fontFamily, t.fontFamilyAsian, twinFontName);
  if (font) run.font = font;
  if (t.fontSizePt != null) run.size = Math.round(t.fontSizePt * 2);
  if (t.letterSpacingPt != null) run.characterSpacing = docxSpacing(t.letterSpacingPt);
  if (t.lang || t.langAsian) run.language = { ...(t.lang ? { value: t.lang } : {}), ...(t.langAsian ? { eastAsia: t.langAsian } : {}) };
  // Word kerns nothing unless a size to start at is named; written only where it differs from
  // what Word inherits through basedOn (no parent: the docDefaults, which kern nothing). Off
  // goes out as '0pt', the package skipping a numeric 0, and `patchPackedXml` makes it 0.
  const kern = kernHalfPts(styleKern(sheet, style.name));
  const inherited = style.parent && sheet.paragraph[style.parent] ? kernHalfPts(styleKern(sheet, style.parent)) : 0;
  if (kern !== inherited) run.kern = kern || '0pt';
  if (t.bold != null) run.bold = t.bold;
  if (t.italic != null) run.italics = t.italic;
  styleLinesToRun(run, t);
  if (t.color) run.color = t.color.replace('#', '');
  if (t.caps === 'smallCaps') run.smallCaps = true;
  else if (t.caps === 'uppercase') run.allCaps = true;
  const parentText = style.parent && sheet.paragraph[style.parent] ? resolveStyle(sheet, style.parent).text : {};
  withStyleExtras(Object.assign(run, libEffects(t)), eastAsianForDocx(t, [parentText]), withBoxRunProps(run, t, resolveStyle(sheet, style.name).text));
  const spacing: Record<string, number> = {};
  if (p.spaceBefore != null) spacing.before = ptToTwip(p.spaceBefore);
  if (p.spaceAfter != null) spacing.after = ptToTwip(p.spaceAfter);
  // A proportional spacing is a factor of the single line (240 twips), a fixed one pt.
  const factor = Number(p.lineHeight);
  const fixedPt = exactPt(p.lineHeight) ?? NaN;
  const leastPt = atLeastPt(p.lineHeight) ?? NaN;
  const single = !style.parent || (resolveStyle(sheet, style.parent).para.lineHeight ?? '1') === '1';
  if (Number.isFinite(factor) && factor > 0 && !(factor === 1 && single)) spacing.line = Math.round(factor * 240);
  else if (fixedPt > 0) spacing.line = ptToTwip(fixedPt);
  else if (leastPt > 0) spacing.line = ptToTwip(leastPt);
  const paragraph: Record<string, unknown> = {};
  const lineRule = fixedPt > 0 ? LineRuleType.EXACT : leastPt > 0 ? LineRuleType.AT_LEAST : LineRuleType.AUTO;
  if (Object.keys(spacing).length) paragraph.spacing = { ...spacing, ...(spacing.line ? { lineRule } : {}) };
  const dir = exportIndexDirs.get(style.name);
  if (dir) paragraph.bidirectional = dir === 'rtl';
  if (p.textAlign) paragraph.alignment = alignOf({ textAlign: p.textAlign }, exportPageRtl && !dir);
  const first = typeof p.indentFirst === 'number' ? p.indentFirst : null;
  if (p.indent != null || first != null || p.indentRight != null) {
    paragraph.indent = {
      ...(p.indent != null ? { left: cmToTwip(p.indent) } : {}),
      ...(p.indentRight != null ? { right: cmToTwip(p.indentRight) } : {}),
      ...(first != null ? (first < 0 ? { hanging: cmToTwip(-first) } : { firstLine: cmToTwip(first) }) : {}),
    };
  }
  // A heading keeps with the next block unless its style says otherwise (pageBreaks.ts).
  // A false flag and widow control go in post-pack (styleFlowXml).
  if (style.outlineLevel ? resolveStyle(sheet, style.name).para.keepNext !== false : p.keepNext) paragraph.keepNext = true;
  // A style based on a heading without being one says so, as TOC Heading does.
  if (style.numLevel) paragraph.outlineLevel = Math.min(9, headingOf(sheet, style.name)!.level) - 1;
  else if (!style.outlineLevel && underHeading(style, sheet)) paragraph.outlineLevel = 9;
  if (p.keepLines) paragraph.keepLines = true;
  if (p.pageBreakBefore) paragraph.pageBreakBefore = true;
  const tabs = docxTabStops(p.tabStops, style.parent ? resolveStyle(sheet, style.parent).para.tabStops : undefined);
  if (tabs) paragraph.tabStops = tabs;
  if (typeof p.contextualSpacing === 'boolean') paragraph.contextualSpacing = p.contextualSpacing;
  // The style's own colored field and rule lines.
  const shading = paraShadingOf(p);
  if (shading) paragraph.shading = shading;
  const border = paraBordersOf(p, style.parent ? resolveStyle(sheet, style.parent).para : undefined);
  if (border) paragraph.border = border;
  return {
    id: docxStyleId(style.name),
    name: wordIndexName(wordStyleName(style.name)),
    basedOn: style.parent ? docxStyleId(style.parent) : undefined,
    next: style.next ? docxStyleId(style.next) : undefined,
    ...(style.hidden ? { semiHidden: true } : { quickFormat: true }),
    run: Object.keys(run).length ? run : undefined,
    paragraph: Object.keys(paragraph).length ? paragraph : undefined,
  };
}

// A run of text the model describes → Word's run properties.
function runPropsOf(t: TextProps, shown = t): Writable<IRunStylePropertiesOptions> {
  const run: Writable<IRunStylePropertiesOptions> = {};
  const font = fontPair(t.fontFamily, t.fontFamilyAsian, screenToDoc);
  if (font) run.font = font;
  const language = langProp(t.lang, t.langAsian);
  if (language) run.language = language;
  if (t.fontSizePt != null) run.size = Math.round(t.fontSizePt * 2);
  if (t.letterSpacingPt != null) run.characterSpacing = docxSpacing(t.letterSpacingPt);
  // Only a state the style states: unset, its runs keep the paragraph's kerning.
  if (t.kerning != null) run.kern = t.kerning ? Math.max(1, Math.round((t.kernFromPt ?? 0.5) * 2)) : '0pt';
  if (t.bold != null) run.bold = t.bold;
  if (t.italic != null) run.italics = t.italic;
  styleLinesToRun(run, t);
  if (t.color) run.color = t.color.replace('#', '');
  if (t.caps === 'smallCaps') run.smallCaps = true;
  else if (t.caps === 'uppercase') run.allCaps = true;
  return withStyleExtras(Object.assign(run, libEffects(t)), t, withBoxRunProps(run, t, shown));
}

// A style's width, raise, superscript, box and highlight (TextProps), as a run writes them;
// returns what the package cannot spell: the offs (baseline, no box, no fill, no line, no
// caps) and the kept elements, a pattern only over the highlight `shown`.
function withBoxRunProps(run: Writable<IRunStylePropertiesOptions>, t: TextProps, shown: TextProps): W14El[] {
  const scale = normalizeTextScale(t.textScale);
  if (scale) run.scale = scale;
  if (typeof t.textPosition === 'number' && Number.isFinite(t.textPosition)) run.position = String(Math.round(t.textPosition * 2)) as `${number}pt`;
  if (t.vertAlign === 'superscript') run.superScript = true;
  else if (t.vertAlign === 'subscript') run.subScript = true;
  const box = runBorderOf(t);
  if (box) run.border = box;
  const hl = t.highlight && t.highlight !== 'transparent' ? hexColor(t.highlight) : null;
  if (hl) run.shading = { type: ShadingType.CLEAR, fill: hl };
  const offs: W14El[] = [];
  if (t.caps === false) offs.push({ n: 'caps', a: { val: '0' } }, { n: 'smallCaps', a: { val: '0' } });
  else if (t.caps === 'smallCaps') offs.push({ n: 'caps', a: { val: '0' } });
  if (t.strike === false) offs.push({ n: 'strike', a: { val: '0' } }, { n: 'dstrike', a: { val: '0' } });
  if (t.underline === false) offs.push({ n: 'u', a: { val: 'none' } });
  if (t.vertAlign === 'baseline') offs.push({ n: 'vertAlign', a: { val: 'baseline' } });
  if (t.textBorder === 'none') offs.push({ n: 'bdr', a: { val: 'nil' } });
  if (t.highlight && !hl) offs.push({ n: 'shd', a: { val: 'clear', color: 'auto', fill: 'auto' } });
  return [...offs, ...liveRunRaw(t.docxRunRaw, shown.highlight, t.lang, shown.fontFamilyAsian)];
}

// One registry character style → a Word character style (w:type="character").
function characterStyleOf(style: Style, sheet: StyleSheet): ICharacterStyleOptions {
  const basedOn = style.parent && style.parent !== style.name && sheet.character?.[style.parent] ? docxCharStyleId(style.parent, sheet) : undefined;
  return { id: docxCharStyleId(style.name, sheet), name: wordStyleName(style.name), ...(style.hidden ? { semiHidden: true } : { quickFormat: true }), basedOn, run: runPropsOf(style.text, resolveStyle(sheet, style.name, 'character').text) };
}

// w:customStyle: a style of the document's own, which Word tells from the ones it ships.
const isCustomStyle = (family: 'paragraph' | 'character' | 'list', name: string): boolean =>
  !isWordStyle(family, family === 'paragraph' ? wordIndexName(name) : name) && !exportSheet[family]?.[name]?.builtin;

// The styles an update in Word writes an index's rows in, which this side names as ODF does.
const wordIndexName = (name: string): string => name.replace(/^Contents (?=[1-9]$)/, 'toc ').replace(/^Index (?=[1-9]$)/, 'index ');

// LibreOffice maps a DOCX style by its name: "Normal" is its Standard, "toc 1" its Contents 1.
// Word's names beyond the indexes' buy nothing: "Strong" comes back as a paragraph style,
// "Quote" as a new one (probed).
// A style an ODF file calls "Normal" beside its Standard takes a number, or the two are one there.
const wordStyleName = (name: string): string => {
  if (name === DEFAULT_STYLE) return 'Normal';
  if (!/^normal$/i.test(name)) return name;
  let i = 1;
  while (exportSheet.paragraph[`${name} ${i}`] || exportSheet.character?.[`${name} ${i}`]) i++;
  return `${name} ${i}`;
};

// Word needs a referenced table style to exist. ODF/our model hold the banding, and the
// look is baked into the cells, so a name-only definition is enough (no w:tblStylePr).
function tableStyleXml(name: string): string {
  return `<w:style w:type="table" w:styleId="${docxTableStyleId(name)}">`
    + `<w:name w:val="${escapeXml(name)}"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="59"/>`
    + '</w:style>';
}

// The table styles the document actually references, and the registry still defines.
function usedTableStyles(doc: TiptapNode, sheet: StyleSheet): string[] {
  const names = new Set<string>();
  const walk = (node: TiptapNode) => {
    const name = node.type === 'table' ? node.attrs?.tableStyle : null;
    if (typeof name === 'string' && sheet.table?.[name]) names.add(name);
    node.content?.forEach(walk);
  };
  walk(doc);
  return [...names];
}

// Word needs a referenced numbering style to exist; its w:numId placeholder (0) is
// rewritten by applyListStylesDocx once the packed numbering ids are known.
function numberingStyleXml(name: string): string {
  return `<w:style w:type="numbering" w:styleId="${docxListStyleId(name)}"${isCustomStyle('list', name) ? ' w:customStyle="1"' : ''}>`
    + `<w:name w:val="${escapeXml(name)}"/><w:uiPriority w:val="99"/>`
    + '<w:pPr><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr>'
    + '</w:style>';
}

// Styles the library writes for its own TOC, citations, captions and line numbers. Unused,
// they would restyle LibreOffice's Contents and Caption styles and read back as TOC levels.
const FACTORY_EXTRAS = /<w:style w:type="(?:paragraph|character)" w:styleId="(TOC[1-9]|Bibliography|Caption|LineNumber)">.*?<\/w:style>/g;

function underHeading(style: Style, sheet: StyleSheet): boolean {
  const seen = new Set<string>();
  for (let up = style.parent; up && !seen.has(up); up = sheet.paragraph[up]?.parent) {
    seen.add(up);
    if (sheet.paragraph[up]?.outlineLevel) return true;
  }
  return false;
}

// The text-flow flags of a paragraph style the package cannot write (an off keep, widow
// control) and its paragraph frame, in CT_PPrBase's order; the keeps already there go first.
function styleFlowXml(style: Style, sheet: StyleSheet): string {
  const p = style.para;
  const heading = !!style.outlineLevel;
  const out: string[] = [];
  const keepNext = heading ? resolveStyle(sheet, style.name).para.keepNext !== false : p.keepNext;
  if (keepNext) out.push('<w:keepNext/>');
  else if (p.keepNext === false || heading) out.push('<w:keepNext w:val="0"/>');
  if (p.keepLines != null) out.push(p.keepLines ? '<w:keepLines/>' : '<w:keepLines w:val="0"/>');
  if (p.pageBreakBefore != null) out.push(p.pageBreakBefore ? '<w:pageBreakBefore/>' : '<w:pageBreakBefore w:val="0"/>');
  const frame = framePrPayload(p.framePr);
  if (frame) out.push(framePrXml(frame));
  if (p.widowControl != null) out.push(p.widowControl ? '<w:widowControl/>' : '<w:widowControl w:val="0"/>');
  return out.join('');
}

function withStyleFlow(stylesXml: string, id: string, flags: string): string {
  const style = new RegExp(`<w:style w:type="paragraph"[^>]*w:styleId="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>[\\s\\S]*?</w:style>`).exec(stylesXml)?.[0];
  if (!style) return stylesXml;
  let next: string;
  if (style.includes('<w:pPr>')) {
    next = style.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, (pPr) => `<w:pPr>${flags}${pPr.slice(7).replace(/<w:(keepNext|keepLines|pageBreakBefore|framePr|widowControl)\b[^>]*\/>/g, '')}`);
  } else {
    const at = style.includes('<w:rPr>') ? '<w:rPr>' : '</w:style>';
    next = style.replace(at, `<w:pPr>${flags}</w:pPr>${at}`);
  }
  return stylesXml.replace(style, next);
}

// A paragraph style's carried properties, among what the package wrote of it.
function withStyleRaw(stylesXml: string, id: string, raw: string): string {
  const at = stylesXml.search(new RegExp(`<w:style w:type="paragraph"[^>]*w:styleId="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  if (at < 0) return stylesXml;
  const end = stylesXml.indexOf('</w:style>', at), style = stylesXml.slice(at, end);
  const next = style.includes('<w:pPr>') ? style.replace(/<w:pPr>([\s\S]*?)<\/w:pPr>/, (_, inner: string) => `<w:pPr>${placeParaRaw(inner, raw)}</w:pPr>`)
    : style.replace(/<w:rPr>|$/, (rest) => `<w:pPr>${placeParaRaw('', raw)}</w:pPr>${rest}`);
  return stylesXml.slice(0, at) + next + stylesXml.slice(end);
}

// The library defines these whether or not the document does: the document's own definition
// stands alone, by id and by name, as a reader takes either of two styles of one name.
// `own` holds the document's ids; the library's styles come first.
function dropDoubledStyles(stylesXml: string, own: Set<string>): string {
  const all = stylesXml.match(/<w:style [\s\S]*?<\/w:style>/g) ?? [];
  const idOf = (style: string) => /w:styleId="([^"]*)"/.exec(style)?.[1] ?? '';
  const nameOf = (style: string) => (/<w:name w:val="([^"]*)"/.exec(style)?.[1] ?? '').toLowerCase();
  const last = new Map(all.map((style, i) => [idOf(style), i]));
  const names = new Set(all.filter((style) => own.has(idOf(style))).map(nameOf));
  const doubled = all.filter((style, i) => {
    const id = idOf(style);
    if (own.has(id)) return last.get(id) !== i;
    // A note text's character half goes with the style it is linked to.
    return !FACTORY_SLOTS[id] && (names.has(nameOf(style)) || (/^(Foot|End)noteTextChar$/.test(id) && own.has(id.slice(0, -4))));
  });
  for (const style of doubled) stylesXml = stylesXml.replace(style, '');
  return stylesXml;
}

// Table and numbering styles are spliced post-pack: handing them to the library as
// importedStyles makes its Styles merge drop the factory set — w:docDefaults included.
function applyRawStylesDocx(bytes: Uint8Array, snippets: string[], own: Set<string>, flow: Map<string, string> = new Map()): Uint8Array {
  const files = unzipSync(bytes);
  let stylesXml = dropDoubledStyles(strFromU8(files['word/styles.xml']), own);
  for (const [id, flags] of flow) stylesXml = withStyleFlow(stylesXml, id, flags);
  for (const st of Object.values(exportSheet.paragraph)) {
    const shown = resolveStyle(exportSheet, st.name).para;
    // A between line does not outlast the rules it came with.
    const bare = shown.borderJoin === false && [shown.borderTop, shown.borderBottom, shown.borderLeft, shown.borderRight].every((b) => (b ?? 'none') === 'none');
    const raw = paraRawPayload(bare ? withoutParaRaw(st.para.docxParaRaw ?? null, ['pBdr/between']) : st.para.docxParaRaw, st.para, shown);
    if (raw) stylesXml = withStyleRaw(stylesXml, docxStyleId(st.name), raw);
  }
  const refs = Object.entries(files).filter(([path]) => /^word\/[^/]+\.xml$/.test(path))
    .map(([, data]) => strFromU8(data)).join('');
  const custom = new Set([
    ...Object.keys(exportSheet.paragraph).filter((n) => isCustomStyle('paragraph', n)).map((n) => docxStyleId(n)),
    ...Object.keys(exportSheet.character ?? {}).filter((n) => isCustomStyle('character', n)).map((n) => docxCharStyleId(n)),
  ]);
  // The default style says so (w:default): a reader falls back to its docDefaults
  // otherwise, and the style's own size and kerning never apply.
  stylesXml = stylesXml
    .replace(FACTORY_EXTRAS, (style, id: string) =>
      !snippets.some((x) => x.includes(`w:styleId="${id}"`)) && (own.has(id) || new RegExp(`w:val="${id}"`).test(refs)) ? style : '')
    .replace(/<w:style w:type="(?:paragraph|character)"(?= w:styleId="([^"]*)")/g, (tag, id: string) => (custom.has(id) ? `${tag} w:customStyle="1"` : tag))
    .replace('<w:style w:type="paragraph" w:styleId="Normal">', '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">')
    .replace('</w:styles>', snippets.join('') + '</w:styles>');
  const para = (name: string) => docxStyleId(name), char = (name: string) => docxCharStyleId(name);
  for (const st of Object.values(exportSheet.paragraph)) stylesXml = placeStyleFlags(stylesXml, 'paragraph', para(st.name), st.docx, char);
  for (const st of Object.values(exportSheet.character ?? {})) stylesXml = placeStyleFlags(stylesXml, 'character', char(st.name), st.docx, para);
  files['word/styles.xml'] = strToU8(stylesXml);
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// Styles the library always writes itself; ours must ride its override slots — a second
// definition under the same styleId makes Word and LibreOffice drop the basedOn chain.
const FACTORY_SLOTS: Record<string, string> = {
  Title: 'title', Heading1: 'heading1', Heading2: 'heading2', Heading3: 'heading3',
  Heading4: 'heading4', Heading5: 'heading5', Heading6: 'heading6',
};

function buildStyles(sheet: StyleSheet, language?: ExportLanguage | null) {
  const run: Writable<IRunStylePropertiesOptions> = { font: DOC_FONT, size: 24 };
  if (language) {
    const tag = tagOfOdf(language);
    run.language = langProp(language.other, tag);
    // A plain font name reaches all four w:rFonts slots, east-asian included, which would
    // make Times New Roman the default for every Han run that names no asian font.
    const cjk = cjkDocFont(tag);
    if (cjk) run.font = { ascii: DOC_FONT, hAnsi: DOC_FONT, cs: DOC_FONT, eastAsia: cjk };
  }
  const slotted: Record<string, Omit<IParagraphStyleOptions, 'id' | 'name'>> = {};
  // Every style of the sheet, used or not: a template's own are there to be picked.
  const paragraphStyles = Object.values(sheet.paragraph)
    .map((st) => paragraphStyleOf(st, sheet))
    .filter((st) => {
      const slot = FACTORY_SLOTS[st.id];
      if (!slot) return true;
      const { id: _id, name: _name, ...rest } = st;
      slotted[slot] = rest;
      return false;
    });
  // LibreOffice's note-text look (probed off its own DOCX export): 10pt plus the 0.6cm
  // hanging pair the marker's tab jumps into. The slot merge is shallow, so the factory's
  // spacing must ride along inside the replaced paragraph block.
  const noteText = {
    paragraph: { spacing: { after: 0, line: 240, lineRule: LineRuleType.AUTO }, indent: { start: 340, hanging: 340 } },
    run: { size: 20 },
  };
  return {
    default: {
      document: { run, paragraph: { ...(exportPageRtl ? { bidirectional: true } : {}), spacing: { after: 0, line: 240, lineRule: LineRuleType.AUTO } } },
      footnoteText: noteText, endnoteText: noteText,
      ...slotted,
    },
    // The document's named styles, chain intact — Word shows them in its style list.
    paragraphStyles,
    characterStyles: Object.values(sheet.character ?? {}).map((st) => characterStyleOf(st, sheet)),
  };
}

const LINE_RESTART = {
  page: LineNumberRestartFormat.NEW_PAGE, section: LineNumberRestartFormat.NEW_SECTION, continuous: LineNumberRestartFormat.CONTINUOUS,
} as const;

// ---- entry point -----------------------------------------------------------
/** The document as .docx bytes. One file at a time: the writer keeps its state in this module
 *  across awaits, and a backup may start while the user saves. */
export function buildDocx(...args: Parameters<typeof writeDocx>): Promise<Uint8Array> {
  const file = lastFile.then(() => writeDocx(...args));
  lastFile = file.catch(() => {});
  return file;
}
let lastFile: Promise<unknown> = Promise.resolve();

async function writeDocx(
  docJson: TiptapNode,
  margins: PageMargins = DEFAULT_MARGINS,
  orientation: Orientation = 'portrait',
  hf?: HfExport,
  language?: ExportLanguage | null,
  pageFormat: PageFormat = 'A4',
  styles: StyleSheet = builtinStyleSheet(),
  tabIntervalCm: number = DEFAULT_TAB_INTERVAL_CM,
  spacingModel: SpacingModel = 'add',
  rtl = false,
  notesSettings: NoteSettings = DEFAULT_NOTE_SETTINGS,
  props: DocProperties = EMPTY_DOC_PROPERTIES,
  hyphenate = false,
  pageNumbering: PageNumbering = DEFAULT_PAGE_NUMBERING,
  decor: PageDecor = EMPTY_PAGE_DECOR,
  lineNumbering: LineNumbering = DEFAULT_LINE_NUMBERING,
  recordChanges = false,
  foldMarks = false,
  spacingAtPageStart: SpacingAtPageStart = true,
  fonts: EmbeddedFont[] = [],
  lineGrid: LineGrid = DEFAULT_LINE_GRID,
  balanceSpaces = false,
  recordLock: RecordLock | null = null,
  // Implied by the compatibilityMode the file is written in (docxCompat's, else 15).
  _justifyShrink = false,
  justifyBeforeBreak = true,
  docxCompat: readonly string[] = [],
  docxProtection: string | null = null,
  restriction: EditRestriction | null = null,
  // false: the document keeps its side rules inside the indent, as ODF does.
  rulesOutside = true,
  // ODT's alone: Word always wraps, and opens a section counting anew on any sheet.
  _zoneTextThrough = false,
  _restartsAnySide = false,
): Promise<Uint8Array> {
  docJson = markBelowBreaks(joinCutSections(docJson));
  hf = setsInUse(hf, docJson);
  if (!rulesOutside) [[docJson, hf], styles] = moveRuledIndents([docJson, hf], styles, rtl);
  docLangTag = localeTag(language ? language.language : 'en');
  // Before the walk: every picture the file can hold has to be a raster by then, and
  // rasterizing is async where the emitters that place them are not.
  docJson = await rasterizeSvgImages(docJson);
  decor = withDocumentMarks(decor, await rasterizeMarks(documentMarks(decor)));
  if (hf?.sections?.some((s) => s.marks)) hf = { ...hf, sections: await Promise.all(hf.sections.map(async (s) => (s.marks ? { ...s, marks: await rasterizeMarks(s.marks) } : s))) };
  if (hf) hf = await rasterizeZoneImages(hf);
  exportSheet = styles = withLinkedHalves(styles);
  boxTurn = 0;
  exportTocLevels = new Map();
  exportIndexDirs = indexStyleDirs([docJson]);
  exportIndexUnfinished = false;
  exportFormulaTag = language ? tagOfOdf(language) : 'en';
  exportFormulaSigns = wordSigns(exportFormulaTag, docxCompat);
  const cellFormulas = hasFormulaCell([docJson, hf]);
  exportListSeparator = cellFormulas ? exportFormulaSigns.list : docxCompat.includes('listSeparator=;') ? ';' : ',';
  exportPageRtl = rtl;
  exportTblIndToText = docxCompatMode(docxCompat) < 15;
  exportCarriedStyles = carriedStyleIds(docxCompat, styles.table);
  docJson = stampCombineIds(bakeCase(throughAtIndent(stampBookmarkEdges(seqRefBookmarks(stampSeqNames(pageFramesIntoText(alignDisplayFormulas(fileListSpacing(clampListLevels(linkIndexRows(docJson, styles), DOCX_LIST_LEVELS), styles, jsonStyleName)), hf?.pageCount, hf?.blockPages)))))));
  if (hf) hf = bakeZonesCase(hf);
  exportChapterStyles = chapterStyles(docJson);
  exportWordLayout = wordLayout(spacingModel, rulesOutside);
  exportFlatStart = !exportWordLayout && spacingAtPageStart === false;
  [docJson, hf] = tableSpaceToParagraphs([docJson, hf] as [TiptapNode, typeof hf], styles, spacingModel, exportWordLayout);
  docFormulas = [];
  // DOCX has no margins for a first page alone, so they are the section's where it is the only page.
  if (hf?.pageCount === 1 && hf.sections?.length === 1) margins = hf.sections[0].marginsFirst ?? margins;
  docLefts = leftMargins(margins, hf?.sections);
  nextBookmarkId = 0;
  docBookmarkIds = new Map();
  docxBookmarkNames = new Map();
  docRubies = [];
  docAtomRevisions = [];
  docLinks = [];
  docJson = markLinkedSections(docJson);
  exportVariables = variableMap(props.variables);
  docPictureMarks = false;
  frameSeq = 0;
  docPlaceholders = [];
  docControls = [];
  docSources = [];
  const num = new Numbering();
  // Registered before the body walk, so its abstract keeps a stable place in the config.
  exportOutline = outlineIsEmpty(styles.outline) ? null : outlineLists(styles.outline);
  const outlineBinds = (exportOutline ?? []).flatMap((levels, k) => (levels ? [{ reference: outlineReference(k), configIndex: num.outlineRef(levels, outlineReference(k)),
    // The style of each level, whose own the heading styles are.
    styles: Array.from({ length: 9 }, (_, l) => (k ? Object.values(styles.paragraph).filter((s) => s.numLevel === k * MAX_OUTLINE_LEVELS + l + 1).map((s) => docxStyleId(s.name, styles)) : [`Heading${l + 1}`])) }] : []));
  const { w: pageWidthCm, h: pageHeightCm } = pageDimsCm(pageFormat, orientation);
  const contentWidthCm = pageWidthCm - margins.left - margins.right;

  // The note section holds the notes in anchor order (notes.ts), which is the order
  // Word numbers them in; each class counts from 1 because each has its own part.
  // Numbered before the body is walked, so an anchor already knows its id.
  const noteBlocks = (docJson.content ?? []).filter((n) => n.type === 'noteSection')
    .flatMap((n) => n.content ?? []);
  docNoteIds = new Map();
  docNoteBookmarks = new Map();
  docTextBoxes = [];
  docCharts = [];
  docLinkDetails = [];
  docOle = [];
  docKept = [];
  docRaw = [];
  docRawParts = new Map();
  docBoxTables = [];
  docComments = [];
  docCommentIds = new Map();
  docCommentReplies = new Map();
  beginControls(docJson, hf);
  docRevisionIds = new Map();
  docStacked = new Map();
  collectComments(docJson);
  const notesByClass: Record<NoteKind, Record<string, { children: Paragraph[] }>> = { footnote: {}, endnote: {} };
  for (const note of noteBlocks) {
    const kind: NoteKind = note.attrs?.kind === 'endnote' ? 'endnote' : 'footnote';
    const noteId = String(note.attrs?.id ?? '');
    // A later paragraph of a note already begun: the same id again.
    const begun = docNoteIds.get(noteId);
    const id = begun?.id ?? Object.keys(notesByClass[kind]).length + 1;
    const label = typeof note.attrs?.label === 'string' && note.attrs.label ? note.attrs.label : null;
    if (!begun) docNoteIds.set(noteId, { id, kind, label });
    const own = noteParaAttrs(note.attrs);
    const paragraph = new Paragraph({
      ...paragraphProps({ type: 'paragraph', attrs: { ...own, ...noteIndentOut(note, own), styleName: noteStyleName(note) } }, {}),
      // The note keeps the paragraph style it names; without one it falls to the
      // stock note style, which is the 10pt look a styleName-less note renders.
      style: noteStyleName(note) ? docxStyleId(noteStyleName(note)!) : kind === 'endnote' ? 'EndnoteText' : 'FootnoteText',
      // The tab after the marker jumps to the note style's hanging indent (the gap the
      // editor draws itself); the importer strips it back off. A mark that does not hang has
      // its tab, if any, in the text.
      children: [...(note.attrs?.docxSdt ? runsFromXml(heldMarker(note.attrs.docxSdt)) : []), ...(blockRawPayload(own) ? [new TextRun(`${PRAW}${blockRawPayload(own)}${PRAW}`)] : []), ...(begun || note.attrs?.markerTab === false || !noteMarkHangs(own) ? [] : [new TextRun({ children: [new Tab()] })]), ...inlineToRuns(note.content ?? [], {}, isRtl(own))],
    });
    if (begun) notesByClass[begun.kind][String(id)].children.push(paragraph);
    else notesByClass[kind][String(id)] = { children: [paragraph] };
  }
  const body = (docJson.content ?? []).filter((n) => n.type !== 'noteSection');
  // A section with a paper or margins of its own sizes its tables and indexes to them.
  const sectionWidthCm = (i: number): number => {
    const sets = hf?.sections ?? [];
    const s: Partial<HfSet> = sets[Math.min(i, sets.length - 1)] ?? {};
    const m = s.margins ?? margins;
    return pageDimsCm(s.format ?? pageFormat, s.orientation ?? orientation).w - m.left - m.right;
  };
  const sectionRtl = (i: number): boolean => {
    const sets = hf?.sections ?? [];
    return (i > 0 ? sets[Math.min(i, sets.length - 1)]?.rtl : null) ?? rtl;
  };
  await breathe();
  const groups = bodyGroups(body, num, sectionWidthCm, sectionRtl);
  await breathe();
  // Whether each section's first block breaks the page: the section then begins one.
  const opensPage: boolean[] = [false];
  for (const node of body) {
    if (!startsSection(node)) continue;
    opensPage.push(firstBlockJson(node)?.attrs?.breakBefore === 'page');
  }

  // One set per section; a document with no section breaks has exactly one. The flat
  // fields describe section 1, so they are the fallback when `sections` is absent.
  const hfSets: HfSet[] = hf?.sections?.length ? hf.sections : [{
    header: hf?.header ?? null, footer: hf?.footer ?? null,
    headerFirst: hf?.headerFirst ?? null, footerFirst: hf?.footerFirst ?? null,
    differentFirstPage: !!hf?.differentFirstPage,
    headerEven: hf?.headerEven ?? null, footerEven: hf?.footerEven ?? null,
    differentOddEven: !!hf?.differentOddEven,
  }];
  // A section past the sets goes on as the last one, without its first page.
  const running = continuedSet(hfSets[hfSets.length - 1], decor.border);
  const setAt = (i: number) => hfSets[i] ?? running;
  // Each group's border and line numbers, its section's own or the document's.
  const docLook: Look = { border: decor.border, marks: documentMarks(decor), lineNumbering, rtl };
  const looks = groups.map((g, i): Look & { counting: LineNumbering } => {
    const own = g.section > 0 ? setAt(g.section) : null;
    const look = lookOf(own, docLook), lines = look.lineNumbering;
    // Only the group that begins the section restarts its lines; a page restarts them in each.
    const lead = groups.findIndex((x) => x.section === g.section) === i;
    const restarts = lines.restart === 'page' || (lead && (i === 0 || lines.restart === 'section' || !!own?.lineNumbering));
    return { ...look, counting: restarts ? lines : { ...lines, restart: 'continuous', start: undefined } };
  });
  const zone = (d: HfDoc) => (hfIsEmpty(d) ? null : (d!.content as TiptapNode[]));
  // Whether a section before section i shows anything in its headers (footers): only
  // then does a blank one past it need parts of its own to stop the inheritance.
  const shownBefore = (i: number, kind: 'header' | 'footer') => Array.from({ length: i }, (_, j) => setAt(j))
    .some((s) => !hfIsEmpty(s[kind]) || !hfIsEmpty(s[`${kind}First`]) || !hfIsEmpty(s[`${kind}Even`]));
  // A blank zone the page border wraps: without its part the border would shrink to the text.
  const blankAt = (i: number, kind: 'header' | 'footer') =>
    !!lookOf(i > 0 ? setAt(i) : null, docLook).border?.[kind === 'header' ? 'blankHeader' : 'blankFooter'];
  // Different odd & even pages is a document setting (w:evenAndOddHeaders), not a
  // section one, so any section asking for it turns it on.
  const differentOddEven = hfSets.some((s) => s.differentOddEven);
  const docDistances = { header: hf?.headerDistanceCm ?? HF_DISTANCE_CM, footer: hf?.footerDistanceCm ?? HF_DISTANCE_CM };

  // Page geometry rides every sectPr (Word requires it per section): size and margins
  // alike are the section's own where it has them. Fresh Header/Footer instances per
  // section, or a later one inherits ("Link to Previous").
  const pagePropsFor = (i: number) => {
    const s = setAt(i);
    const m = s.margins ?? margins;
    const sectionLandscape = (s.orientation ?? orientation) === 'landscape';
    // The package swaps the pair itself for a landscape section, so it wants the
    // **portrait** box — handed the swapped one it writes a portrait page merely
    // labelled landscape, which is what LibreOffice then renders.
    const dims = formatDimsCm(s.format ?? pageFormat);
    // The section's edge→zone distances, past its margins too: the body then starts behind the
    // zone. A blank zone's stays within them, or Word moves the body for a part it writes empty.
    const dist = s.distances ?? docDistances;
    const edges = zoneEdges(s, dist, lookOf(i > 0 ? s : null, docLook).border);
    const hDist = edges.headerCm ?? Math.min(dist.header, m.top);
    const fDist = edges.footerCm ?? Math.min(dist.footer, m.bottom);
    return {
      size: { width: cmToTwip(dims.w), height: cmToTwip(dims.h), orientation: sectionLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
      margin: {
        // w:left (w:top under w:gutterAtTop) is the margin without the gutter, which Word
        // adds on the inner side (at the top).
        top: cmToTwip(m.top - (gutterEdge(m) === 'top' ? gutterOf(m) : 0)), bottom: cmToTwip(m.bottom),
        left: cmToTwip(m.left - (gutterEdge(m) === 'left' ? gutterOf(m) : 0)), right: cmToTwip(m.right),
        header: cmToTwip(hDist), footer: cmToTwip(fDist),
        ...(gutterOf(m) > 0 ? { gutter: cmToTwip(gutterOf(m)) } : {}),
      },
      // w:pgNumType. Word restarts numbering at every section carrying a start, so a
      // later section gets one only where it really restarts. w:fmt has no document
      // default behind it, so every section names the document's unless it has its own.
      ...(i === 0
        ? (pageNumbering.format !== '1' || pageNumbering.start !== 1
          ? { pageNumbers: { formatType: DOCX_PAGE_NUM_FORMAT[pageNumbering.format], ...(pageNumbering.start !== 1 ? { start: pageNumbering.start } : {}) } }
          : {})
        : (s.pageNumberStart != null || (s.pageNumberFormat ?? pageNumbering.format) !== '1'
          ? { pageNumbers: {
              formatType: DOCX_PAGE_NUM_FORMAT[s.pageNumberFormat ?? pageNumbering.format],
              ...(s.pageNumberStart != null ? { start: s.pageNumberStart } : {}),
            } }
          : {})),
    };
  };
  // A zone's blocks at its section's text width; a header has no index to hold.
  const blocks = (content: TiptapNode[], i: number) => {
    exportSectionRtl = sectionRtl(i);
    const out = blocksToDocx(fileListSpacing({ type: 'doc', content }, exportSheet, jsonStyleName).content.map((b) => zoneParagraph(b, exportSheet)), num, sectionWidthCm(i), true) as (Paragraph | Table)[];
    exportSectionRtl = false;
    return out;
  };
  docZoneLists = [];
  // Fresh instances per section (Word's per-sectPr references, i.e. no "Link to
  // Previous"). A first-page variant rides `first:` and is activated by titlePage below.
  // A watermark (and the fold marks) lives in a header part, so every page variant
  // needs one — empty where the zone has no text — for the post-passes to inject
  // into; a variant without its own part would blank the decor on those pages.
  const decorated = foldMarks || looks.some((l) => hasMark(l.marks));
  const mkHeaders = (i: number) => {
    const s = setAt(i);
    // Odd/even is the document's setting: a section not asking for it repeats its
    // running zone on even pages, so that is what its even part holds.
    const d = zone(s.header), f = s.differentFirstPage ? zone(s.headerFirst) : null,
      e = s.differentOddEven ? zone(s.headerEven) : differentOddEven ? d : null;
    // A section after one showing a header says what it has, blank included: a zone naming
    // no part of its own is Word's "Link to Previous" and repeats the section above it.
    const spellOut = decorated || shownBefore(i, 'header') || blankAt(i, 'header');
    const h: { default?: Header; first?: Header; even?: Header } = {};
    if (d) h.default = new Header({ children: blocks(d, i) });
    else if (spellOut) h.default = new Header({ children: [new Paragraph({})] });
    if (f) h.first = new Header({ children: blocks(f, i) });
    else if (s.differentFirstPage && spellOut) h.first = new Header({ children: [new Paragraph({})] });
    if (e) h.even = new Header({ children: blocks(e, i) });
    else if (differentOddEven && spellOut) h.even = new Header({ children: [new Paragraph({})] });
    return Object.keys(h).length ? h : undefined;
  };
  const mkFooters = (i: number) => {
    const s = setAt(i);
    const d = zone(s.footer), f = s.differentFirstPage ? zone(s.footerFirst) : null,
      e = s.differentOddEven ? zone(s.footerEven) : differentOddEven ? d : null;
    const spellOut = shownBefore(i, 'footer') || blankAt(i, 'footer');
    if (!d && !f && !e && !spellOut) return undefined;
    const fo: { default?: Footer; first?: Footer; even?: Footer } = {};
    // Spelled out past a section showing one, for the reason the headers are.
    if (d) fo.default = new Footer({ children: blocks(d, i) });
    else if (spellOut) fo.default = new Footer({ children: [new Paragraph({})] });
    if (f) fo.first = new Footer({ children: blocks(f, i) });
    else if (s.differentFirstPage && spellOut) fo.first = new Footer({ children: [new Paragraph({})] });
    if (e) fo.even = new Footer({ children: blocks(e, i) });
    else if (differentOddEven && spellOut) fo.even = new Footer({ children: [new Paragraph({})] });
    return fo;
  };

  // The zones are walked before the document is built: their lists register numbering
  // the document reads when it is constructed. Only the group that begins a section's
  // set carries them; a later columns group links to them ("Link to Previous"): a
  // reference of its own makes LibreOffice switch page styles there, which breaks the
  // page as a continuous break never may.
  // A section linked to the one before names no part of that kind either, which is how
  // Word stores "Link to Previous" — where the parts it inherits are the zones it shows.
  const marksAt = (i: number) => (i > 0 ? setAt(i).marks : null) ?? docLook.marks;
  const mayInherit = (i: number, zone: 'header' | 'footer') => {
    const s = setAt(i);
    // Its watermarks ride the header too, so those that differ need parts of its own.
    return i > 0 && (zone === 'footer' || JSON.stringify(marksAt(i)) === JSON.stringify(marksAt(i - 1))) && i < hfSets.length && !!s[`${zone}Linked`]
      && (!blankAt(i, zone) || blankAt(i - 1, zone));
  };
  // Of each kind the last part named counts, also past sections not showing that kind: a
  // section whose first or even page shows something else than that names its own.
  const inheriting = { header: new Set<number>(), footer: new Set<number>() };
  for (const zone of ['header', 'footer'] as const) {
    // undefined: no part yet, which leaves the marks no page of that kind to ride on.
    let first: HfDoc | undefined, even: HfDoc | undefined;
    const differs = (a: HfDoc, b: HfDoc | undefined) => (b === undefined && zone === 'header' && decorated)
      || (!(hfIsEmpty(a) && hfIsEmpty(b ?? null)) && !sameDoc(a, b ?? null));
    hfSets.forEach((s, i) => {
      const ownEven = s.differentOddEven ? s[`${zone}Even`] : s[zone];
      if (mayInherit(i, zone) && !(s.differentFirstPage && differs(s[`${zone}First`], first)) && !(differentOddEven && differs(ownEven, even))) {
        inheriting[zone].add(i);
        return;
      }
      if (s.differentFirstPage) first = s[`${zone}First`];
      even = ownEven;
    });
  }
  const paperKey = (i: number) => {
    const s = setAt(i);
    return `${s.format ?? pageFormat}:${s.orientation ?? orientation}`;
  };
  const groupZones = groups.map((g, i) => (groups.findIndex((x) => x.section === g.section) === i
    ? { headers: inheriting.header.has(g.section) ? undefined : mkHeaders(g.section), footers: inheriting.footer.has(g.section) ? undefined : mkFooters(g.section) }
    : { headers: undefined, footers: undefined }));
  // Styles the zones name count as used, as the body's do.
  // A box's tables go after the body's last block, for applyTextBoxesDocx to move.
  const marker = (text: string) => new Paragraph({ children: [new TextRun({ text })] });
  docBoxTables.forEach(({ node, widthCm }, i) => groups[groups.length - 1]?.children.push(
    marker(`${TBT}S${i}${TBT}`), tableToDocx(node, widthCm, num, undefined, true), marker(`${TBT}E${i}${TBT}`)));
  const withZones: TiptapNode = { ...docJson, content: [...(docJson.content ?? []),
    ...hfSets.flatMap((set) => HF_ZONE_KEYS.flatMap((k) => (set[k]?.content ?? []) as TiptapNode[]))] };
  // The styles the lists of a box use, whose text is written after the package.
  const boxStyles = (n: unknown): void => {
    if (!n || typeof n !== 'object') return;
    const list = n as TiptapNode, style = /List$/.test(String(list.type)) && !listStyleOverridden(list) ? listStyleOf(list) : null;
    if (style) num.addStyle(style);
    Object.values(n).forEach(boxStyles);
  };
  docTextBoxes.forEach((box) => boxStyles(box));
  num.addUnusedStyles(Object.values(styles.list ?? {}));
  const docStyles = buildStyles(styles, language);
  const doc = new Document({
    // Word's File ▸ Info; an empty field is left out so it does not overwrite Word's own.
    // Creator and last modifier are what the library fills in ("Un-named") otherwise,
    // and LibreOffice shows the modifier as the author.
    creator: props.author.trim(),
    lastModifiedBy: props.author.trim(),
    ...(props.title.trim() ? { title: props.title.trim() } : {}),
    ...(props.subject.trim() ? { subject: props.subject.trim() } : {}),
    ...(props.keywords.trim() ? { keywords: props.keywords.trim() } : {}),
    ...(props.description.trim() ? { description: props.description.trim() } : {}),
    // Only to register the part; applyCustomPropsDocx writes it with each value's type.
    ...(props.custom?.length ? { customProperties: props.custom.map((p) => ({ name: p.name, value: p.value })) } : {}),
    defaultTabStop: cmToTwip(tabIntervalCm),
    // Word's Layout > Hyphenation (w:autoHyphenation in settings.xml).
    ...(hyphenate ? { hyphenation: { autoHyphenation: true } } : {}),
    ...(differentOddEven ? { evenAndOddHeaderAndFooters: true } : {}),
    // w:updateFields and w:trackRevisions are both settings.xml flags the package
    // takes under one key, so a document wanting both must ask for them together.
    ...(exportIndexUnfinished || recordChanges
      ? { features: { ...(exportIndexUnfinished ? { updateFields: true } : {}), ...(recordChanges ? { trackRevisions: true } : {}) } }
      : {}),
    styles: docStyles,
    numbering: { config: num.config },
    ...(Object.keys(notesByClass.footnote).length ? { footnotes: notesByClass.footnote } : {}),
    ...(Object.keys(notesByClass.endnote).length ? { endnotes: notesByClass.endnote } : {}),
    // word/comments.xml; the range and reference components in the runs point at these ids.
    ...(docComments.length
      ? { comments: { children: docComments.map((c) => ({
          id: c.id, author: c.author, date: momentOf(c.date),
          initials: c.author.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 3),
          children: c.text.split('\n').map((line) => new Paragraph({ children: [new TextRun(line)] })),
        })) } }
      : {}),
    // A columns group is its own section; w:type=continuous describes the break
    // BEFORE a section, so it goes on every section but the first — except one that
    // restarts the page numbering, which both word processors only honour on a section
    // that begins a page (probed: LibreOffice drops w:start off a continuous one).
    sections: groups.map((g, i) => ({
      properties: {
        page: pagePropsFor(g.section),
        // Word's Document Grid, lines only; ODF keeps it on the page layout.
        ...(lineGrid.on ? { grid: { type: DocumentGridType.LINES, linePitch: Math.round(lineGrid.pitchPt * 20) } } : {}),
        // Word's Layout ▸ Line Numbers; w:start is the number before the first one.
        ...(looks[i].counting.on
          ? { lineNumbers: {
              countBy: looks[i].counting.interval,
              ...((looks[i].counting.start ?? 1) > 1 ? { start: looks[i].counting.start! - 1 } : {}),
              restart: LINE_RESTART[looks[i].counting.restart],
              ...(looks[i].counting.distanceCm != null ? { distance: cmToTwip(looks[i].counting.distanceCm!) } : {}),
            } }
          : {}),
        // Word blanks a titlePg section's first page when no w:type="first" header is
        // referenced, and every section restarts that logic — even a continuous one
        // that a page break pushes onto a fresh page. So only the group that begins
        // its header set carries titlePg; later groups of the set must not repeat it.
        ...(setAt(g.section).differentFirstPage
          && groups.findIndex((x) => x.section === g.section) === i ? { titlePage: true } : {}),
        // How a section begins, as the editor lays it out: on a right or left page, on a
        // new page where its first block breaks one, its paper differs or it restarts the
        // numbering (see above), else on the same page — like a columns group does.
        ...(i > 0 && groups.findIndex((x) => x.section === g.section) === i
          ? (setAt(g.section).startsOn
            ? { type: setAt(g.section).startsOn === 'odd' ? SectionType.ODD_PAGE : SectionType.EVEN_PAGE }
            : opensPage[g.section] || setAt(g.section).pageNumberStart != null || paperKey(g.section) !== paperKey(g.section - 1)
              ? {} : { type: SectionType.CONTINUOUS })
          : i > 0 ? { type: SectionType.CONTINUOUS } : {}),
        // Word's Page Setup ▸ Layout ▸ Vertical alignment, on every w:sectPr of the section.
        ...(setAt(g.section)?.vAlign ? { verticalAlign: setAt(g.section).vAlign! } : {}),
        ...(g.columns
          ? { column: { count: g.columns.count, space: cmToTwip(g.columns.gapCm), ...columnChildren(g.columns, sectionWidthCm(g.section)), ...(g.columns.separator ? { separate: true } : {}) } }
          : {}),
      },
      ...groupZones[i],
      children: g.children.length ? g.children : [new Paragraph({})],
    })),
  });

  for (const { reference, instance } of docZoneLists) doc.Numbering.createConcreteNumberingInstance(reference, instance);
  docZoneLists = null;
  const written = await packageOf(doc);
  await breathe();
  const ownStyles = new Set([...docStyles.paragraphStyles, ...docStyles.characterStyles].map((s) => s.id));
  const styled = applyRawStylesDocx(written, [
    ...usedTableStyles(withZones, styles).map(tableStyleXml),
    ...num.styleLinks().map((l) => numberingStyleXml(l.name)),
    ...indexLevelStylesXml(withZones, ownStyles),
  ], ownStyles, new Map(
    Object.values(styles.paragraph)
      .filter((st) => st.para.keepNext === false || st.para.keepLines === false || st.para.widowControl != null || st.para.pageBreakBefore === false || !!framePrPayload(st.para.framePr))
      .map((st) => [docxStyleId(st.name), styleFlowXml(st, styles)])));
  const linked = applyListRestartsDocx(applyCarriedLevelsDocx(outlineBinds.reduce((file, bind) => applyOutlineNumberingDocx(file, bind), applyListStylesDocx(styled, num.styleLinks())), num), num);
  const formulas = applyPictureBulletsDocx(applyFormulasDocx(applyTextBoxesDocx(applyLinkDetailsDocx(linked, docLinkDetails), docTextBoxes), docFormulas));
  const packed = applyObjectsDocx(applyRawPartsDocx(applyKeptPicturesDocx(applyChartsDocx(docPictureMarks ? applyPictureMarksDocx(formulas) : formulas, docCharts), docKept), docRawParts));
  const cited = applyBibliographyDocx(applyContentControlsDocx(applyPlaceholdersDocx(applyRubyDocx(packed, docRubies), docPlaceholders), docControls), docSources, docCitationStyle(docJson), docCiteBrackets(docJson));
  // The note configuration goes out whether or not a note exists yet, as Word keeps its
  // own in settings.xml — a document numbering its first footnote from 3 must still say so.
  const withNotePr = applyNotePrDocx(applyDocVarsDocx(applyCustomPropsDocx(cited, props), props, docJson), notesSettings);
  const withNotes = docNoteIds.size ? applyEndnoteImagesDocx(applyNoteMarksDocx(applyNoteBookmarksDocx(withNotePr))) : withNotePr;
  const threaded = applyFieldLocksDocx(applyMovesDocx(applyStackedRevisionsDocx(applyAtomRevisionsDocx(applyNestedFieldsDocx(applyLinkedSectionsDocx(applyCommentsExtendedDocx(withNotes))))), withZones));
  // Word mirrors the whole document or nothing: any mirrored section mirrors it.
  const mirrorAny = margins.mirrored || !!hf?.sections?.some((s) => s.margins?.mirrored);
  const borders = looks.map((l) => l.border);
  const mirrored = applySettingFlagsDocx(threaded, [
    ...(mirrorAny ? ['mirrorMargins'] : []),
    ...(margins.gutterTop && !mirrorAny ? ['gutterAtTop'] : []),
    ...(borders.some((b) => b?.skipHeader) ? ['bordersDoNotSurroundHeader'] : []),
    ...(borders.some((b) => b?.skipFooter) ? ['bordersDoNotSurroundFooter'] : []),
  ]);
  const bidi = applyParagraphFlagsDocx(applyBidiDocx(mirrored, looks.map((l) => l.rtl)));
  const dims = pageDimsCm(pageFormat, orientation);
  const foldMarked = applyFoldMarksDocx(bidi, foldMarks, dims.w * 10);
  // No space above the block opening a page is Word's w:suppressSpBfAfterPgBrk.
  const spaced = applyCompatDocx(foldMarked, [
    ...docxCompat.filter((f) => !DOCX_COMPAT_MODELLED.has(f) && !controlPartEntry(f)),
    ...(cellFormulas ? [['decimalSymbol', exportFormulaSigns.decimal], ['listSeparator', exportFormulaSigns.list]]
      .filter(([name]) => !docxCompat.some((f) => f.startsWith(`${name}=`))).map((e) => e.join('=')) : []),
    ...(balanceSpaces && !docxCompat.includes('balanceSingleByteDoubleByteWidth') ? ['balanceSingleByteDoubleByteWidth'] : []),
    ...(justifyBeforeBreak ? [] : ['doNotExpandShiftReturn']),
    ...(spacingAtPageStart ? [] : ['suppressSpBfAfterPgBrk']),
    // Word takes the larger of two spacings unless told to add them.
    ...(spacingModel === 'add' ? ['doNotUseHTMLParagraphAutoSpacing'] : []),
  ]);
  const sectioned = applySectCarriedDocx(spaced, groups.map((g, i) => ({
    carried: setAt(g.section).docxSect,
    first: i === 0, lead: groups.findIndex((x) => x.section === g.section) === i,
  })), notesSettings);
  const marked = applyControlsDocx(applyRecordLockDocx(applySectionMarksDocx(applyEmbeddedFontsDocx(applyFontTableDocx(sectioned, styles, docxCompat), fonts)), recordLock, docxProtection, restriction), docxCompat, textParts, (name) => docxCharStyleId(name, styles));
  const marks = looks.map((l, i) => (kind: MarkKind) => markOf(l.marks, kind, setAt(groups[i].section)));
  if (isEmptyPageDecor(decor) && !borders.some(Boolean) && !looks.some((l) => hasMark(l.marks))) return zip(unzipSync(patchPackedXml(orderDocxSettings(marked), docxCompat)));
  const pt = (cm: number) => (cm / 2.54) * 72;
  return zip(unzipSync(patchPackedXml(orderDocxSettings(applyPageDecorDocx(marked, decor, borders, marks,
    pt(dims.w - margins.left - margins.right), pt(dims.h - margins.top - margins.bottom))), docxCompat)));
}

// The package's parts as the library writes them. Its packer would deflate them all for the
// passes to inflate again; the compiler before it is private, so it stays the fallback.
async function packageOf(doc: Document): Promise<Uint8Array> {
  const { compiler } = Packer as unknown as { compiler?: { compile?(file: Document): Map<string, string | Uint8Array> } };
  const parts = compiler?.compile?.(doc);
  if (parts instanceof Map && [...parts.values()].every((v) => typeof v === 'string' || v instanceof Uint8Array)) {
    return zipSync(Object.fromEntries([...parts].map(([path, v]) => [path, typeof v === 'string' ? strToU8(v) : v])));
  }
  return new Uint8Array(await (await Packer.toBlob(doc)).arrayBuffer());
}
