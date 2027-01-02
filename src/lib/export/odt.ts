// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { tiptapToOdt, type TiptapNode, type TiptapMark, type TextFormatting, type OdtDocument, type ParagraphBuilder, type TableBuilder, type RowBuilder, type CellBuilder, type CellOptions, type HeaderFooterBuilder } from 'odf-kit';
import { clockTime } from '../utils/changeTime';
import { clampColumnCount, COLUMN_RULE_PT, sameColumns } from '../editor/extensions/columns';
import { cmToTwips, columnWidthsAttr, columnWidthsFor, TEXT_TOLERANCE_TWIPS, twipsToCm, type ColumnWidths } from '../utils/columnWidths';
import { odfAlign, pageXOf, xInColumn } from '../utils/frameAlign';
import { strFromU8, strToU8 } from 'fflate';
import { headerRowCount } from '../utils/headerRows';
import { linkedRuns, odfLinkHref } from '../utils/linkedSections';
import { flowSections, type FlowSection } from './flowSections';
import { clearsZoneFrames } from './zoneWrap';
import { FLOW_SECTION_NAME } from '../utils/sectionOpener';
import { unzipSync, passOn, zip, breathe } from './zipParts';
import { DEFAULT_MARGINS, gutterOf, type PageMargins } from '../storage/pageMargins';
import type { Orientation } from '../storage/pageOrientation';
import type { RecordLock } from '../storage/trackChanges.svelte';
import type { EditRestriction } from '../storage/editRestriction.svelte';
import { wordLayout, type SpacingAtPageStart, type SpacingModel } from '../storage/spacingModel';
import { pageDimsCm, type PageFormat } from '../storage/pageFormat';
import { DEFAULT_TAB_INTERVAL_CM } from '../storage/tabInterval';
import { HF_DISTANCE_CM, HF_ZONE_KEYS, continuedSet, hfIsEmpty, leftMargins, zonesInPlay, type HfDoc, type HfFrame, type HfFrames, type HfSet, type HfZoneKey } from '../storage/headerFooter';
import { DEFAULT_NOTE_SETTINGS, ODF_CHICAGO, NOTE_FONT_SIZE_PT, NOTE_INDENT_CM, type NoteKind, type NoteNumFormat, type NoteSettings } from '../storage/noteSettings';
import { drawnNoteHang, noteParaAttrs } from '../utils/noteParagraph';
import { listStarts } from '../editor/extensions/listStyle';
import { docInfoAsForeign } from '../editor/extensions/docInfoField';
import { isUserField, undeclaredConditionVars, userFieldAsForeign, userFieldDecl, variableMap } from '../editor/extensions/userFields';
import { mergeFieldAsForeign } from '../editor/extensions/mergeField';
import { EMPTY_DOC_PROPERTIES, customPropsOdf, keywordList, type DocProperties } from '../storage/docProperties';
import { DEFAULT_PAGE_NUMBERING, odfPageNumAttrs, type PageNumbering } from '../storage/pageNumbering';
import { borderOn, borderPaddings, borderSides, EMPTY_PAGE_DECOR, pictureMarkSize, watermarkSize, type BorderSide, type PageBorder, type PageDecor, type PageMark, type PictureMark, type Watermark } from '../storage/pageDecor';
import { documentMarks, markOf, type MarkKind } from '../storage/pageMarks';
import { asPageFieldFormat, pageFieldNumber } from '../utils/pageFieldFormat';
import { FOLD_MARK_MM, PUNCH_MARK_MM, MARK_START_MM, FOLD_MARK_LEN_MM, PUNCH_MARK_LEN_MM, FOLD_MARK_NAME } from '../storage/foldMarks';
import { autoDistanceCm, DEFAULT_LINE_NUMBERING, type LineNumbering } from '../storage/lineNumbering';
import { lookOf, type Look } from '../storage/sectionLook';
import { DEFAULT_LINE_GRID, type LineGrid } from '../storage/lineGrid';
import { asianLang, cjkDocFont, LANG_ATTRS, langSlot, odfFromTag, tagOfOdf, westLang, type ExportLanguage, type OdfLanguage } from '../storage/documentLanguage';
import { builtinStyleSheet, DEFAULT_STYLE, fontClass, lineMarkAttrs, markLine, resolveStyle, styleLine, type StyleSheet, type TextProps, type ParaProps } from '../styles/styleSheet';
import type { EmbeddedFont } from '../fonts/embeddedFonts';
import { HEADING_STYLE_OVERRIDES, HEADING_FONT, HEADING_LEVELS, MAX_HEADING_LEVEL } from '../styles/headings';
import { isProductStyle } from '../styles/productStyles';
import {
  TABLE_REGIONS, parseTableLook, regionText, type TableLook, type TableRegion,
} from '../styles/tableStyles';
import { fileListSpacing, jsonStyleName, type ListJson } from '../editor/listSpacing';
import { clampListLevels, effectiveListLevel, levelInChain, listStyleMarginCm, listStyleOverridden, MAX_LIST_LEVELS, type ListStyle } from '../styles/listStyles';
import { labelAlignOf, listBase, MAX_OUTLINE_LEVELS, numberingLevel, outlineIsEmpty, outlineLists, showsLabel, type OutlineLevel, type OutlineNumbering } from '../styles/outlineNumbering';

// A table's named style plus the conditional areas it opts into (Word's Table Style
// Options), collected by exportTable in document order.
type TableStyleRef = { name: string; look: TableLook };
import { HEADER_SHADE } from '../editor/extensions/tableHeaderRow';
import { withBidiControls } from '../utils/bidiEmbed';
import { isSymbolFont, symbolMarksToFonts } from '../utils/symbolFonts';
import { eastAsianToOdf, type EastAsianProps } from '../utils/eastAsianLayout';
import { effectsToOdf, isEmphasis, normalizeTextScale, normalizeTextOutline, runKerns } from '../editor/extensions/textEffects';
import { BORDER_SIDES, borderPads, padOn, parseBorderAttr, RULE_SIDES, type RuleSide } from '../editor/extensions/tableCellBorders';
import { columnThroughMerged, type RevFormat } from '../editor/extensions/trackChanges';
import { parseCellPadding, DEFAULT_CELL_PADDING, type CellPadding } from '../editor/extensions/tableCellPadding';
import { cellTextFlow } from '../editor/extensions/tableCellAlign';
import { bandStrokeCm, boxTextWidthCm, edgeInsets, type TextVAlign } from '../editor/extensions/textBox';
import { asLevel, asPictureBorder, asPictureOpacity } from '../utils/pictureLook';
import { contourOf, drawnLook, type DrawnLook, type PictureFill } from '../utils/docxDrawing';
import { asWrapSide, sideGap, type WrapSide, colorModeOf, cropOf, wrapGap, wrapGapAttr, type ColorMode, type Crop, type WrapGap } from '../editor/extensions/image';
import { contourSize, imageSizeCm, isPlaceholderImage, keptPictureFor } from '../import/imageFormats';
import { linkedPicture, odfPictureHref } from '../utils/linkedPicture';
import { withTabSigns } from './odtTabSigns';
import { signOfLanguage } from '../utils/decimalSign';
import { namesDirection, numberLocale, toWriterFormula, writerSigns, type CellRef, type NumberLocale } from '../utils/tableFormula';
import { presetOdfGeometry } from '../utils/shapePresets';
import { CHAPTER_DISPLAYS, type ChapterDisplay } from '../utils/chapterField';
import { SHAPES, boxColor, shapeWidthPx, asStrokeDash, dashBorder, ODF_DASH, asFillGradient, asOpacity, foldAngle, type FillGradient, asShapeShadow, type ShapeShadow, type StrokeDash, arrowHeadCm, boxHeads, isShapeKind, isLineKind, holdsNoText, odfEnhancedGeometry, odfEnhancedPath, asShapePreset, asTextArea, type PathHeads, type ShapeKind, type DrawingMlPreset, type TextArea } from '../utils/shapes';
import { levelCentred, levelTabsCm } from '../utils/docxLevel';
import { normalizeLeader, parseTabStops, type TabStop } from '../editor/extensions/tabStops';
import { normalizeDropCap } from '../editor/extensions/dropCap';
import { charStyleProps, listMarkerFormat, opensWithAtom, styleLevelMarker, type MarkerFormat } from '../editor/extensions/listMarker';
import { cellListsBefore, chainLevels, chainNumFormat, chainOf, defaultOrderedTypeAt, EMPTY_LABEL, NO_NUMBER, ownChain, orderedTypeDef, effectiveOrderedDef, odfNumFormatAttrs, effectiveOrderedDefAt, childCycle, formatOrdinal, ROOT_ORDERED_CYCLE, type OrderedCycle } from '../utils/orderedListTypes';
import { indexSeqCategory, odfSeqName, seqCategoryOf, sequenceFieldText, stampSeqNames, type SeqCategory } from '../editor/extensions/caption';
import { controlText, showsPlaceholder, isLegacyField, EMPTY_FORM_TEXT, type ContentControlAttrs } from '../editor/extensions/contentControl';
import { isCrossRefFormat, isCrossRefKind, type CrossRefFormat, type CrossRefKind } from '../editor/extensions/crossReference';
import { stampBookmarkEdges, bookmarkEdgesOf } from '../editor/extensions/bookmark';
import { tocMarkOf } from '../editor/extensions/tocEntryField';
import { cleanIndexEntry, EDENTEXT_NS, indexPageText, pagePrint, type IndexEntryAttrs, type PagePrint } from '../editor/extensions/indexEntry';
import { linkIndexRows } from './indexLinks';
import { indexKindOf, indexStyleDirs, INDEX_TITLES, INDEX_COLUMN_GAP_CM, type IndexKind, leaderOfLevel, levelFormats, levelIndentCm, levelLeaders, levelTextStops, listsBareCaptions, tocMarkFilter, outlineOnly, pagelessLevels, tabOfLevel, tocRange, tocSourceStyles } from '../editor/extensions/tableOfContents';
import { citationText, isBibType } from '../editor/extensions/bibliographyEntry';
import { isCitationStyle, rowTemplate, SQUARE_BRACKETS, type CitationStyle, type CiteBrackets } from '../utils/citationStyle';
import { defaultBulletChar, symbolFontChar } from '../utils/bulletListTypes';
import { pictureBulletCharOf, pictureBulletFile, pictureBulletOf, pictureBulletSize } from '../utils/pictureBullet';
import { CELL_FORMAT_SPECS, cellValue, currencyParts, datePattern, isCellFormat, type CellFormat } from '../utils/cellFormat';
import { findFormat, renderFormat, odfNumberStyle, toDateValue, localeTag, DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT, type DtFormat } from '../utils/dateTime';
import { parseLatex } from '../math/latex';
import { mathmlDocument } from '../math/mathml';
import { formulaFonts, formulaSettingsXml, type FormulaFonts } from '../math/formulaFonts';
import { astToStarMath } from '../math/starmath';
import { firstBlockJson, mapFirstBlockJson, opensSectionJson, setsInUse } from '../utils/sectionOpener';
export { normalizeColor } from '../utils/color';
import { AUTO_COLOR, normalizeColor } from '../utils/color';
import { joinFontName, normalizeFeatures, splitFontName } from '../utils/fontFeatures';
import { chartObjectFor } from '../utils/chartData';
import { asTextWarp, fontworkScale, FONTWORK_MODIFIERS, FONTWORK_PATHS, TEXT_WARPS, type TextWarp } from '../utils/textWarp';
import { asEmbeddedObject, oleObjectFor, writeOdtObject, type EmbeddedObject } from '../utils/embeddedObject';
import { CLEAR_PICTURE, FRAME_PLACEMENT } from '../utils/frameGroups';
import { emptyMarkRun, type MarkJson } from '../utils/markRun';
import { markOdfLinks, placeOdfLinkDetails } from '../utils/linkDetails';

type AlignValue = 'left' | 'center' | 'right' | 'justify';

// tiptapToOdt ignores paragraph/heading node attrs (including lineHeight and
// textAlign). We rename nodes that carry either attr to custom types and
// handle them via unknownNodeHandler, which has access to the full OdtDocument API.

const CUST_P = '__cust_p__';
const CUST_H = '__cust_h__';
// Tables are renamed to this so odf-kit routes them to unknownNodeHandler. Its
// native path emits cells with no border (invisible in LibreOffice/Word), so we
// build the table ourselves with an explicit border.
const CUST_TABLE = '__cust_table__';
// Synthetic first node: routes header/footer emission through unknownNodeHandler,
// which is the only hook with access to the OdtDocument (setHeader/setFooter). The
// zone written there is an HFZ sentinel paragraph, replaced by applyHfPostProcess.
const CUST_HF = '__cust_hf__';

// Table export styling. Values mirror the editor's table CSS (src/styles/editor.css)
// so the .odt matches the on-screen preview.
const TABLE_BORDER = '0.5pt solid #000000';

// odf-kit emits this as the document's default font (Standard style). The editor
// renders the bundled, metric-identical Liberation Serif on screen.
const ODFKIT_DEFAULT_FONT = 'Liberation Serif';
// …but we declare Times New Roman in the .odt: it is metric-identical to
// Liberation Serif, so LibreOffice (substitutes TNR→Liberation Serif) and Word
// (has the real TNR) both render with the same metrics as the editor.
const EXPORT_FONT = 'Times New Roman';

// The body size a run without one of its own renders at (LibreOffice's default).
const DEFAULT_FONT_SIZE_PT = 12;

// Sentinel between a cell's blocks (and list items) so the single <text:p> odf-kit
// emits per cell can be split back into real blocks in applyCellBlocks. A private-use
// char: never in user text, and passes odf-kit's XML escaper (only & < >) untouched.
const SEG = '';

// Sentinel for hardBreak nodes: replaceHardBreaks turns them into text so every
// odf-kit path (plain paragraphs, list items, cells) carries them; applyInlineSentinels
// swaps the char for <text:line-break/> in content.xml. U+E001 (SEG is U+E000).
const LBR = '';

// Sentinel wrapping page-count digits (PGC<format>:<n>PGC), from replacePageFields;
// applyInlineSentinels rewrites it to <text:page-count>. U+E002 (SEG/LBR are E000/E001).
const PGC = '';

// Sentinel for a space ODF would collapse — one opening a paragraph or following another
// (LibreOffice reads "a  b" as "a b"); replaceTabs → applyInlineSentinels → <text:s/>. U+E024.
const SPC = '\uE024';

// Sentinel for tab chars: \t collapses to a space in ODF, so replaceTabs swaps
// each tab for this before odf-kit serializes; applyInlineSentinels → <text:tab/>. U+E003.
const TAB = '';

// Sentinel wrapping an image's index (IMG{i}IMG) emitted as plain run text by
// replaceImages, so it rides every odf-kit path (body paragraphs and table cells);
// applyImages rewrites it to a <draw:frame> in content.xml. U+E004.
const IMG = '';

// Sentinel prepended to a top-level paragraph/heading carrying a manual page break
// (breakBefore: 'page'); applyPageBreaks finds the marked block in content.xml, mints a
// fo:break-before="page" paragraph style for it, and strips the sentinel. U+E005.
const PGB = '';

// Sentinel that is the whole first paragraph of a list item splitNestedLists makes for
// each further sub-list of an item (odf-kit writes one per item); applyNestedListItems
// drops that paragraph, which leaves the ODF form of a sub-list continuing its item. U+E028.
const NLI = '\uE028';

// Sentinel wrapping an empty line's font size (FSZ<size>FSZ), the sole text of a
// top-level empty CUST_P/CUST_H; applyEmptyLineFontSizes turns it into a paragraph
// style fo:font-size (odf-kit has no paragraph font-size option). U+E007.
const FSZ = '\uE007';

// Sentinel pair of a paragraph mark's own run (stampMarkRuns). U+E05B.
const MKR = '\uE05B';

// Sentinel closing a heading with the level it counts on (HNM<level>HNM, 0 = no number);
// applyHeadingNumbers writes it. U+E05D.
const HNM = '\uE05D';

// Sentinel wrapping a top-level paragraph's box spec (PBX<bg|bt|br|bb|bl>PBX), emitted
// as the paragraph's first run; applyParagraphBoxes mints a paragraph style with
// fo:background-color/fo:border-* (odf-kit has no such options). U+E00C.
const PBX = '\uE00C';

// Sentinel wrapping a table-of-contents index (TOC{i}TOC), emitted as a marker
// paragraph's run text by replaceTableOfContents so it rides odf-kit's paragraph path;
// applyToc rewrites the whole marker <text:p> to a <text:table-of-content>. U+E006.
const TOC_SENT = '';

// The marks a frame's sentinel run keeps: they wrap the frame rather than format it.
const FRAME_MARKS = new Set(['insertion', 'deletion', 'comment', 'bookmark']);

// Sentinel bracketing a hoisted text box's blocks (marker paragraphs TBX S{i} TBX …
// TBX E{i} TBX): hoisted to top level, they ride every existing pass; applyTextBoxes
// wraps the region back into a <draw:frame>/<draw:text-box> or custom shape. U+E008.
const TBX = '';

// Sentinel bracketing a hoisted multi-column section's blocks, same mechanism as
// TBX above; applyColumns wraps the region into a <text:section> with a minted
// section style carrying <style:columns>. U+E009.
const COL = '';

// Sentinel bracketing a linked section's blocks (LNK S{i} LNK … LNK E{i} LNK), the
// mechanism of COL above; applyLinkedSections wraps the region into a <text:section>
// with its <text:section-source>. U+E05A.
const LNK = '\uE05A';

// The same around the blocks of a section flowing on on its page (FLW S{i} FLW), which
// applyFlowSections wraps into a <text:section> with its side margins. U+E05C.
const FLW = '\uE05C';

// Sentinel wrapping a date/time field's index (DTF{i}DTF), emitted as plain run text
// by replaceDateTimeFields so it rides every odf-kit path; applyDateTimeFields
// rewrites it to <text:date>/<text:time> + a minted number style. U+E00A.
const DTF = '';

// Sentinel wrapping the named paragraph style of a block whose style isn't the ODF
// default for its node type (STY<name>STY), emitted as plain run text so it rides the
// odf-kit path; applyParagraphStyles points the block at that style. U+E00D.
const STY = '';

// Sentinel prefixed to a run that carries a named character style (CST<name>CST);
// applyCharacterStyles points the run's span at that style. U+E00E.
const CST = '\uE00E';

// Sentinel prefixed to a run carrying character effects odf-kit's run formatting has no
// field for (TEF<odf attrs>TEF); applyTextEffects folds them into the run's own
// automatic text style. U+E00F.
const TEF = '\uE00F';

// Sentinel wrapping the index of the section a block opens (SEC{i}SEC), emitted as the
// block's first run; applySectionMasterPages points it at that section's master page,
// which is what carries the section's own header/footer. U+E010.
const SEC = '\uE010';

// Separates a tab stop's alignment from its leader character inside style:type,
// which odf-kit writes verbatim. U+E011.
const LEAD = '\uE011';

// Sentinel wrapping a formula's index (MTH{i}MTH), emitted as plain run text by
// replaceFormulas so it rides every odf-kit path; applyFormulas rewrites it to a
// <draw:frame>/<draw:object> and writes the embedded formula object. U+E012.
const MTH = '\uE012';

// Sentinels bracketing a bookmark's text (BMS<name>BMS \u2026 BME<name>BME), spliced into
// the run text by replaceBookmarks so they ride every odf-kit path; applyBookmarks
// rewrites them to <text:bookmark-start/>/<text:bookmark-end/>. U+E013/U+E014.
const BMS = '\uE013';
const BME = '\uE014';

// Sentinel wrapping a cross-reference's index and its display text
// (XRF{i}XRF<text>XRF); applyBookmarks rewrites it to <text:bookmark-ref>. U+E015.
const XRF = '\uE015';

// Sentinel wrapping a chapter field (CHP<level>[:<display>]CHP<name>CHP), from replacePageFields;
// applyInlineSentinels rewrites it to <text:chapter>. U+E016.
const CHP = '\uE016';

// Sentinel for a page-number field (PGN<format>PGN), from replacePageFields; applyInlineSentinels
// rewrites it to <text:page-number>. U+E027.
const PGN = '\uE027';

// Sentinel bracketing a header/footer zone's blocks (marker paragraphs HFZ S{i} HFZ …
// HFZ E{i} HFZ): appended behind the body, they ride every content.xml pass; cutZones
// moves each region into styles.xml, where a master page keeps its zones. HFZ H/F HFZ
// is the paragraph odf-kit writes for the running header/footer, which that XML
// replaces. U+E026.
const HFZ = '\uE026';

// Sentinels bracketing a comment's text (CMS{i}CMS \u2026 CME{i}CME), spliced into the run
// text like the bookmark pair; applyComments rewrites them to <office:annotation> and
// <office:annotation-end/>. U+E018/U+E019.
const CMS = '\uE018';
const CME = '\uE019';

// Sentinels for footnotes/endnotes (notes.ts): FNT A{i} FNT marks the anchor in the
// running text, FNT B{i} FNT opens the note's own hoisted paragraph. applyNotes cuts
// the body out and splices it into a <text:note> at the anchor. U+E017.
const FNT = '\uE017';

// Sentinel wrapping a caption's sequence-field index (SEQ{i}SEQ); applySequenceFields
// rewrites it to <text:sequence>. U+E01A.
const SEQ = '\uE01A';
// Sentinel wrapping an index entry's index (IXE{i}IXE); applyIndexEntries resolves it.
const IXE = '\uE01E';
// Sentinel wrapping a citation's index (BIB{i}BIB); applyBibEntries resolves it.
const BIB = '\uE01F';
// Sentinel wrapping a ruby annotation's index (RBY{i}RBY); applyRuby rewrites it to
// <text:ruby>. U+E021.
const RBY = '\uE021';

// Sentinel wrapping a placeholder field's index (PLH{i}PLH); applyPlaceholderFields
// rewrites it to <text:placeholder>. U+E022.
const PLH = '\uE022';

// Sentinel wrapping a foreign field's index (FRF{i}FRF); applyForeignFields writes the
// ODF element it came as. U+E033.
const FRF = '\uE033';
// Sentinel wrapping a form control's index (CCT{i}CCT); applyContentControls rewrites it
// to <loext:content-control>. U+E03A.
const CCT = '\uE03A';

// Sentinel for a table nested in a cell: NTB P{i} NTB is the marker paragraph where it
// sits, its table is hoisted to top level between NTB S{i}/E{i} marker paragraphs, rides
// every table pass there, and applyNestedTables moves it back into the cell. U+E029.
const NTB = '\uE029';

// Sentinels for recorded revisions (trackChanges.ts): TCI{i}TCI brackets an insertion's
// runs, TCD{i}TCD stands where a deletion's text was cut out. applyRevisions rewrites
// both and builds the <text:tracked-changes> registry. U+E01B/U+E01C.
const TCI = '\uE01B';
const TCD = '\uE01C';
// Where a struck paragraph mark joined two blocks; replaceRevisions takes it out.
const REV_BREAK = '__revBreak';

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/apng': 'apng',
  'image/x-icon': 'ico',
};

// Automatic list styles minted for in-cell lists (see applyCellBlocks). odf-kit's
// CellBuilder is run-based, so a list inside a cell can't reference a list style it
// generates for top-level lists — we inject our own, mirroring its buildListStyle.
const CELL_LIST_BULLET_STYLE = 'TblListBullet';
const CELL_LIST_NUMBER_STYLE = 'TblListNumber';

// What both formats name as the producing application (ODF meta:generator).
export const GENERATOR = 'EdenText';

// The bundled screen font → the metric-identical name declared in files, so
// LibreOffice and Word render with the editor's metrics.
export function twinFontName(family: string): string {
  if (family === ODFKIT_DEFAULT_FONT) return EXPORT_FONT;
  if (family === 'Liberation Sans') return HEADING_FONT;
  return family;
}

// Direct formatting names the family as chosen, only the default as its twin: it has to
// read back as what a named style's own mapping would turn into something else.
const directFontName = (family: string) => (family === ODFKIT_DEFAULT_FONT ? EXPORT_FONT : family);

// LibreOffice's style-name encoding: a style:name is an NCName, so every other character
// travels as its hex code ("Heading 1" → "Heading_20_1", "&" → "_26_").
export function odfStyleName(name: string): string {
  return name.replace(/[^\p{L}\p{N}.-]/gu, (c) => `_${c.codePointAt(0)!.toString(16)}_`);
}

// The style name a block carries: its own, else the node type's default. Mirrors
// blockStyleName in editor/extensions/paragraphStyle.ts (kept local: this module is
// framework-free).
function styleOf(node: TiptapNode): string {
  const own = node.attrs?.styleName;
  if (typeof own === 'string' && own) return own;
  return isHeadingNode(node) ? `Heading ${(node.attrs?.level as number) ?? 1}` : DEFAULT_STYLE;
}

// Headings reach the handler renamed to CUST_H (injectCustomTypes).
function isHeadingNode(node: TiptapNode): boolean {
  return node.type === 'heading' || node.type === CUST_H;
}

// What odf-kit itself puts on the block, so only a differing style needs a sentinel.
function odfDefaultStyleOf(node: TiptapNode): string {
  return isHeadingNode(node) ? `Heading ${(node.attrs?.level as number) ?? 1}` : DEFAULT_STYLE;
}

function hasCustomAttrs(attrs: TiptapNode['attrs']): boolean {
  if (!attrs) return false;
  // A named style is emitted via the STY sentinel, which needs the applyRuns path.
  if (typeof attrs.styleName === 'string' && attrs.styleName) return true;
  if (attrs.lineHeight) return true;
  if (attrs.spaceBefore != null) return true;
  if (attrs.spaceAfter != null) return true;
  if (typeof attrs.fontSize === 'string' && attrs.fontSize) return true;
  if (typeof attrs.fontFamily === 'string' && attrs.fontFamily) return true;
  if (typeof attrs.fontFamilyAsian === 'string' && attrs.fontFamilyAsian) return true;
  if (typeof attrs.hiddenMark === 'boolean') return true; // FSZ, as the mark's font
  if (typeof attrs.indent === 'number') return true;
  if (typeof attrs.indentFirst === 'number') return true;
  if (typeof attrs.indentFirstChars === 'number' && attrs.indentFirstChars !== 0) return true;
  if (typeof attrs.indentChars === 'number' && attrs.indentChars !== 0) return true;
  if (typeof attrs.indentRightChars === 'number' && attrs.indentRightChars !== 0) return true;
  if (typeof attrs.indentRight === 'number') return true;
  if (typeof attrs.tabStops === 'string' && attrs.tabStops) return true;
  if (typeof attrs.backgroundColor === 'string' && attrs.backgroundColor) return true;
  if (typeof attrs.widowControl === 'boolean') return true;
  if (typeof attrs.keepNext === 'boolean') return true;
  if (typeof attrs.keepLines === 'boolean') return true;
  if (typeof attrs.contextualSpacing === 'boolean') return true;
  if (attrs.dropCap) return true;
  if (attrs.noHyphenation === true) return true;
  if (attrs.snapToGrid === false) return true;
  if (attrs.dir === 'rtl' || attrs.dir === 'ltr') return true;
  if (typeof attrs.lang === 'string' && attrs.lang) return true;
  if (typeof attrs.langAsian === 'string' && attrs.langAsian) return true;
  for (const s of ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'])
    if (typeof attrs[s] === 'string' && attrs[s]) return true;
  const ta = attrs.textAlign;
  return ta === 'left' || ta === 'center' || ta === 'right' || ta === 'justify';
}

// odf-kit's native run handling ignores the fontWeight textStyle attr (used to
// un-bold heading text), so such blocks must go through applyRuns via CUST_P/_H.
function hasFontWeightRun(content: TiptapNode['content']): boolean {
  return !!content?.some(c =>
    c.type === 'text' && c.marks?.some(m => m.type === 'textStyle' && m.attrs?.fontWeight),
  );
}

// Same for a named character style: only applyRuns emits its CST sentinel.
function hasCharStyleRun(content: TiptapNode['content']): boolean {
  return !!content?.some(c => c.type === 'text' && !!charStyleOf(c.marks));
}

function injectCustomTypes(node: TiptapNode, inContainer = false): TiptapNode {
  // Rename tables so odf-kit routes them to our unknownNodeHandler (see
  // CUST_TABLE). Recurse with inContainer=true so the cell paragraphs are NOT
  // renamed — our table handler walks them by type === "paragraph".
  if (node.type === 'table') {
    return {
      ...node,
      type: CUST_TABLE,
      content: node.content?.map(c => injectCustomTypes(c, true)),
    };
  }
  // Don't rename paragraphs inside list items or table cells — tiptapToOdt's list
  // builder (and our table handler) walk them by type === "paragraph"; renaming
  // breaks that.
  if (!inContainer && (hasCustomAttrs(node.attrs) || hasFontWeightRun(node.content) || hasCharStyleRun(node.content))) {
    if (node.type === 'paragraph') return { ...node, type: CUST_P };
    if (node.type === 'heading')   return { ...node, type: CUST_H };
  }
  if (node.content?.length) {
    const childInContainer = inContainer
      || node.type === 'bulletList'
      || node.type === 'orderedList'
      || node.type === 'listItem';
    return { ...node, content: node.content.map(c => injectCustomTypes(c, childInContainer)) };
  }
  return node;
}

// Turn hardBreak nodes into LBR-sentinel text nodes so they ride through every
// odf-kit serialization path as plain run text; applyInlineSentinels rewrites the char
// to <text:line-break/> in content.xml afterwards.
function replaceHardBreaks(node: TiptapNode): TiptapNode {
  if (!node.content?.length) return node;
  return {
    ...node,
    content: node.content.map(c =>
      c.type === 'hardBreak'
        ? { type: 'text', text: LBR, ...(c.marks ? { marks: c.marks } : {}) }
        : replaceHardBreaks(c),
    ),
  };
}

// Swap each tab character in run text for the TAB sentinel so it survives odf-kit
// serialization (a literal \t would collapse to a space); applyInlineSentinels
// rewrites it to <text:tab/> in content.xml afterwards.
// The spaces ODF collapses become SPC in the same walk: a textblock's runs are read as one
// string, so a space after a space in the previous run counts too.
function replaceTabs(node: TiptapNode): TiptapNode {
  if (!node.content?.length) return node;
  if (!node.content.some((c) => c.type === 'text')) return { ...node, content: node.content.map(replaceTabs) };
  let afterSpace = true;
  return { ...node, content: node.content.map((c) => {
    if (c.type !== 'text' || !c.text) { afterSpace = false; return replaceTabs(c); }
    let text = '';
    for (const ch of c.text) {
      text += ch === ' ' && afterSpace ? SPC : ch === '\t' ? TAB : ch;
      afterSpace = ch === ' ';
    }
    return { ...c, text };
  }) };
}

// Prepend a PGB sentinel run to each top-level paragraph/heading with breakBefore so it
// rides every odf-kit path; applyPageBreaks resolves it. Top-level only: a sentinel in a
// cell/list paragraph would corrupt the SEG-based cell/list rebuild (applyCellBlocks).
function replacePageBreaks(doc: TiptapNode): TiptapNode {
  if (!doc.content?.length) return doc;
  return {
    ...doc,
    content: doc.content.map(child => {
      return withBreakSentinel(child);
    }),
  };
}

// A column break (fo:break-before="column") rides the sentinel doubled.
function withBreakSentinel(block: TiptapNode): TiptapNode {
  const kind = block.attrs?.breakBefore;
  if ((block.type !== 'paragraph' && block.type !== 'heading') || (kind !== 'page' && kind !== 'column' && kind !== 'none')) return block;
  // 'none' (no break over its style's, fo:break-before="auto") rides it tripled.
  return { ...block, content: [{ type: 'text', text: kind === 'column' ? PGB + PGB : kind === 'none' ? PGB + PGB + PGB : PGB }, ...(block.content ?? [])] };
}

// An item's sub-lists after its first each open an item of their own, from the blocks
// before the next one on, behind an NLI paragraph (applyNestedListItems drops it). A
// sub-list's own start rides an NLI#n paragraph, as only top-level lists carry an L# style.
function splitNestedLists(node: TiptapNode): TiptapNode {
  if (!node.content?.length) return node;
  const isList = (b: TiptapNode) => b.type === 'bulletList' || b.type === 'orderedList';
  if (node.type !== 'bulletList' && node.type !== 'orderedList') return { ...node, content: node.content.map(splitNestedLists) };
  const items: TiptapNode[] = [];
  for (const item of node.content) {
    // An item of sub-lists only is that ODF form itself, counting its level on (NLI NLI).
    let cur: TiptapNode[] = isList(item.content?.[0] ?? { type: '' }) ? [{ type: 'paragraph', content: [{ type: 'text', text: NLI + NLI }] }] : [];
    let lists = 0;
    for (const b of item.content ?? []) {
      if (isList(b) && lists++ > 0) {
        items.push({ ...item, content: cur });
        cur = [{ type: 'paragraph', content: [{ type: 'text', text: NLI }] }];
      }
      // A sub-list counting on in its item states its start too, which the editor keeps in step.
      const start = b.type === 'orderedList' && statesStart(node, item, b) && typeof b.attrs?.start === 'number' ? b.attrs.start : null;
      if (start != null) cur.push({ type: 'paragraph', content: [{ type: 'text', text: `${NLI}#${start}` }] });
      // A text box in the item's paragraph holds lists too.
      cur.push(splitNestedLists(b));
    }
    items.push({ ...item, content: cur });
  }
  return { ...node, content: items };
}

function applyNestedListItems(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const content = strFromU8(files['content.xml']);
  if (!content.includes(NLI)) return odtBytes;
  // The sub-list starts its own count, as in the editor: LibreOffice would carry the
  // level's count on from the item's first sub-list — which an item without a label does.
  // A cell's list has written its start already.
  files['content.xml'] = strToU8(content.replace(new RegExp(`<text:p\\b[^>]*>\\s*${NLI}#(\\d+)\\s*</text:p>(\\s*<text:list\\b[^>]*>\\s*<text:list-item)( text:start-value="\\d+")?`, 'g'), '$2 text:start-value="$1"')
    .replace(new RegExp(`<text:p\\b[^>]*>\\s*${NLI}${NLI}\\s*</text:p>`, 'g'), '').replace(new RegExp(`<text:p\\b[^>]*>\\s*${NLI}\\s*</text:p>(\\s*<text:list\\b[^>]*>\\s*<text:list-item)(?![^>]*start-value)`, 'g'),
    '$1 text:start-value="1"').replace(new RegExp(`<text:p\\b[^>]*>\\s*${NLI}\\s*</text:p>`, 'g'), ''));
  return rezipOdt(files);
}

// LibreOffice counts a level no item has yet from its style's start, not the item's
// start-value: a list opening so gets a copy of its style starting there. A later sub-list
// at that level then says 1 itself. A named style's copy says whose it is (`display-name`).
function applyOpeningStarts(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const content = strFromU8(files['content.xml']);
  if (!/<text:list-item text:start-value="\d+">\s*<text:list[\s>]/.test(content)) return odtBytes;
  type Open = { at: number; tag: string; style: string | null; items: number; item: { at: number; tag: string; start: number | null } | null; opens: boolean; first: boolean };
  const edits: { at: number; was: string; now: string }[] = [];
  const minted = new Map<string, string>();
  const defs: string[] = [];
  const copy = (name: string, starts: Map<number, number>): string | null => {
    const named = Object.values(exportSheet.list ?? {}).find((l) => escapeXml(odfStyleName(l.name)) === name);
    const xml = named ? buildNamedListStyleXml(named) : content;
    const at = xml.indexOf(`<text:list-style style:name="${name}"`), end = '</text:list-style>';
    if (at < 0) return null;
    const def = xml.slice(at, xml.indexOf(end, at) + end.length);
    let out = def;
    for (const [level, start] of starts) out = out.replace(new RegExp(`(<text:list-level-style-number\\b[^>]*?text:level="${level}")([^>]*)`),
      (_m, head: string, rest: string) => `${head}${rest.replace(/ text:start-value="\d+"/, '')} text:start-value="${start}"`);
    if (out === def) return name;
    let as = minted.get(out);
    if (!as) {
      as = `ListOpen${minted.size + 1}`;
      minted.set(out, as);
      defs.push(out.replace(`style:name="${name}"`, `style:name="${as}"`));
    }
    return as;
  };
  let stack: Open[] = [], tree: { list: Open; depth: number }[] = [], starts = new Map<number, number>();
  const outer: [Open[], typeof tree, typeof starts][] = [];
  const finish = () => {
    if (!starts.size) return;
    for (const { list, depth } of tree) {
      const as = list.style && copy(list.style, starts);
      if (list.style && !as) continue;
      if (as && as !== list.style) edits.push({ at: list.at, was: list.tag, now: list.tag.replace(`text:style-name="${list.style}"`, `text:style-name="${as}"`) });
      const first = list.item;
      if (starts.has(depth) && first && first.start == null && !list.opens && !list.tag.includes('text:continue-list=')) {
        edits.push({ at: first.at, was: first.tag, now: first.tag.replace('<text:list-item', '<text:list-item text:start-value="1"') });
      }
    }
  };
  let last: Open | null = null;
  for (const m of content.matchAll(/<(\/?)(text:list|text:list-item|draw:text-box|table:table|text:p|text:h)(?=[\s\/>])[^>]*>/g)) {
    const [tag, close, name] = m;
    if (name === 'draw:text-box' || name === 'table:table') {
      if (tag.endsWith('/>')) continue;
      if (!close) { outer.push([stack, tree, starts]); stack = []; tree = []; starts = new Map(); }
      else [stack, tree, starts] = outer.pop() ?? [[], [], new Map()];
      last = null;
    } else if (name === 'text:list') {
      if (close) { stack.pop(); if (!stack.length) { finish(); tree = []; starts = new Map(); } last = null; continue; }
      // `last`: the list an item of which opens right here, without a label; `first`: all
      // above it are first items, so nothing has numbered their levels.
      const parent = stack.at(-1), first = !parent || (!!last && parent.first && parent.items === 1);
      if (parent && first && parent.item?.start != null) starts.set(stack.length, parent.item.start);
      const list: Open = { at: m.index, tag, style: /text:style-name="([^"]*)"/.exec(tag)?.[1] ?? null, items: 0, item: null, opens: !!last, first };
      stack.push(list);
      tree.push({ list, depth: stack.length });
      last = null;
    } else if (name === 'text:list-item') {
      const list = stack.at(-1);
      last = close || !list ? null : list;
      if (!last || last.items++) continue;
      const start = /text:start-value="(\d+)"/.exec(tag)?.[1];
      last.item = { at: m.index, tag, start: start == null ? null : Number(start) };
    } else last = null;
  }
  if (!edits.length) return odtBytes;
  let out = '', from = 0;
  for (const e of edits.sort((a, b) => a.at - b.at)) { out += content.slice(from, e.at) + e.now; from = e.at + e.was.length; }
  files['content.xml'] = strToU8(injectAutomaticStyles(out + content.slice(from), defs.join('')));
  return rezipOdt(files);
}

// odf-kit writes a list item's first paragraph only, so its further blocks ride it SEG-separated
// (an opening heading as that paragraph) and applyListItemBlocks re-emits them. Not in a cell:
// buildCellContent rebuilds its lists from SEG-separated paragraphs already.
function mergeListItemBlocks(node: TiptapNode): TiptapNode {
  if (!node.content?.length || node.type === 'tableCell' || node.type === 'tableHeader') return node;
  const kids = node.content;
  if (node.type === 'listItem' && (kids[0]?.type === 'paragraph' || kids[0]?.type === 'heading')) {
    const extras = kids.slice(1).filter(b => b.type === 'paragraph' || b.type === 'heading');
    if (extras.length || kids[0].type === 'heading') {
      const first = { ...kids[0], type: 'paragraph', content: [...(kids[0].content ?? []),
        ...extras.flatMap(e => [{ type: 'text', text: SEG }, ...(e.content ?? [])])] };
      const rest = kids.slice(1).filter(b => b.type !== 'paragraph' && b.type !== 'heading');
      return { ...node, content: [first, ...rest.map(mergeListItemBlocks)] };
    }
  }
  return { ...node, content: kids.map(mergeListItemBlocks) };
}

// Mark the first block of each section after the first, so applySectionMasterPages can
// point it at that section's master page. Runs after the column hoist, so a section
// starting inside one is top-level by now; the PGB marker keeps its place at the front.
function replaceSectionBreaks(doc: TiptapNode): TiptapNode {
  if (!doc.content?.length) return doc;
  let index = 0;
  return {
    ...doc,
    content: doc.content.map(top => !opensSectionJson(top) ? top : mapFirstBlockJson(top, (child) => {
      // A table holds no sentinel run, so it takes the resolved index as an attr and
      // applySectionMasterPages puts the master page on its own style instead.
      if (child.type === 'table') return { ...child, attrs: { ...child.attrs, sectionIndex: ++index } };
      if (child.type !== 'paragraph' && child.type !== 'heading') return child;
      const inner = child.content ?? [];
      const at = inner[0]?.type === 'text' && inner[0].text === PGB ? 1 : 0;
      const mark: TiptapNode = { type: 'text', text: `${SEC}${++index}${SEC}` };
      return { ...child, content: [...inner.slice(0, at), mark, ...inner.slice(at)] };
    })),
  };
}

// One embedded picture, collected by replaceImages and emitted by applyImages.
// bytes is ArrayBuffer-backed to match fflate's zip entry map. rotationDeg is CW;
// wrap floats the frame at its anchor paragraph (left/right/top-bottom/run-through).
type WrapMode = 'inline' | 'left' | 'right' | 'topBottom' | 'through';
// A side or band frame "at the top" of its paragraph stands its upper gap below it (probed),
// so one with a gap and no offset names its place.
const heldAtTop = (a?: Record<string, unknown> | null): number | null =>
  (/^(left|right|topBottom)$/.test(String(a?.wrap)) && wrapGap(a?.wrapDist).top ? 0 : null);

type ImageExport = { linked: string | null; inCell?: boolean; contour: ReturnType<typeof contourOf>; words: OdfWords; path: string; bytes: Uint8Array<ArrayBuffer>; mimeType: string; widthCm: number; heightCm: number; alt: string; href: string | null; rotationDeg: number; wrap: WrapMode; wrapOffsetCm: number | null; wrapOffsetYCm: number | null; wrapDist: WrapGap | null; wrapSide: WrapSide | null; wrapAlign: string | null; anchorPage: number | null; vAlign: string | null; inFront: boolean; zIndex: number; wrapFromPage: boolean; wrapFromBody: boolean; wrapFromCarrier: boolean; clip: string | null; colorMode: ColorMode | null; mirror: string | null; look: string; object: EmbeddedObject | null; objectDir?: string };

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Decode an `image` node's data-URI src into bytes + geometry. width/height are
// px @96dpi → cm via round3 (sub-pixel, matches table column widths), so an
// integer-px image round-trips exactly. Returns null for a non-data/empty src.
// A frame's place in the stack, written as it stands: its rank reads back as itself.
export const frameRank = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);

function imageDescriptor(node: TiptapNode, index: number, namePrefix = 'image'): ImageExport | null {
  const src = node.attrs?.src;
  if (typeof src !== 'string' || !src.startsWith('data:')) return null;
  const m = /^data:([^;,]+)(;[^,]*)?,([\s\S]*)$/.exec(src);
  if (!m) return null;
  let mimeType = m[1] || 'image/png';
  const isB64 = (m[2] ?? '').includes('base64');
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = isB64 ? base64ToBytes(m[3]) : new Uint8Array(new TextEncoder().encode(decodeURIComponent(m[3])));
  } catch {
    return null;
  }
  if (!bytes.length) return null;
  // A metafile the editor only shows converted goes out as the file had it.
  const kept = keptPictureFor(node.attrs, 'odt');
  const shown = bytes;
  // Only the placeholder of a linked picture gives way to its address: a frame holds one picture.
  const linked = !kept && isPlaceholderImage(src) ? linkedPicture(node.attrs?.linked) : null;
  if (kept) { bytes = kept.bytes as Uint8Array<ArrayBuffer>; mimeType = kept.mime; }
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const pxToCm = (px: number) => round3((px * 2.54) / 96);
  const w = typeof node.attrs?.width === 'number' ? node.attrs.width : 0;
  const h = typeof node.attrs?.height === 'number' ? node.attrs.height : 0;
  const object = chartObjectFor(node.attrs, 'odt', asEmbeddedObject(node.attrs?.object)) ?? oleObjectFor(node.attrs, 'odt');
  const wrapAttr = node.attrs?.wrap;
  const wrap: WrapMode = wrapAttr === 'left' || wrapAttr === 'right' || wrapAttr === 'topBottom' || wrapAttr === 'through' ? wrapAttr : 'inline';
  return {
    linked: object ? null : linked,
    path: `Pictures/${namePrefix}${index + 1}.${kept?.ext ?? EXT_BY_MIME[mimeType] ?? 'png'}`,
    bytes,
    mimeType,
    widthCm: w > 0 ? pxToCm(w) : 0,
    heightCm: h > 0 ? pxToCm(h) : 0,
    href: frameHref(node),
    alt: typeof node.attrs?.alt === 'string' ? node.attrs.alt : '',
    rotationDeg: typeof node.attrs?.rotation === 'number' ? node.attrs.rotation : 0,
    wrap,
    wrapOffsetCm: typeof node.attrs?.wrapOffset === 'number' ? round3(node.attrs.wrapOffset) : null,
    wrapOffsetYCm: typeof node.attrs?.wrapOffsetY === 'number' ? round3(node.attrs.wrapOffsetY) : heldAtTop(node.attrs),
    wrapDist: wrapGapAttr(wrapGap(node.attrs?.wrapDist)),
    wrapSide: asWrapSide(node.attrs?.wrapSide),
    contour: contourOf('image', node.attrs),
    words: odfWords(node.attrs, !node.attrs?.rotation),
    wrapAlign: node.attrs?.wrapAlign === 'left' || node.attrs?.wrapAlign === 'right' ? node.attrs.wrapAlign : null,
    anchorPage: typeof node.attrs?.anchorPage === 'number' && node.attrs.anchorPage > 0 ? node.attrs.anchorPage : null,
    wrapFromPage: node.attrs?.wrapFromPage === true,
    wrapFromBody: node.attrs?.wrapFromBody === true,
    wrapFromCarrier: node.attrs?.wrapFromCarrier === true && node.attrs?.wrap === 'through',
    vAlign: typeof node.attrs?.vAlign === 'string' ? node.attrs.vAlign : null,
    inFront: node.attrs?.inFront === true,
    zIndex: frameRank(node.attrs?.zIndex),
    clip: foClip(cropOf(node.attrs?.crop), (linked ? null : imageSizeCm(bytes)) ?? (isPlaceholderImage(src) && (kept || linked) ? null : imageSizeCm(shown)), { w: pxToCm(w), h: pxToCm(h) }),
    colorMode: colorModeOf(node.attrs?.colorMode),
    mirror: [node.attrs?.flipH ? 'horizontal' : '', node.attrs?.flipV ? 'vertical' : ''].filter(Boolean).join(' ') || null,
    look: pictureLookOdf(node.attrs ?? {}),
    object,
  };
}

// A picture's outline, frame shadow (offset and colour only), see-through share and levels
// as graphic properties.
function pictureLookOdf(a: Record<string, unknown>): string {
  const b = asPictureBorder(a.border), sh = asShapeShadow(a.shadow), o = asPictureOpacity(a.opacity);
  const br = asLevel(a.brightness), ct = asLevel(a.contrast);
  const cm = (px: number) => `${Math.round(((px * 2.54) / 96) * 1000) / 1000}cm`;
  return (b ? ` fo:border="${b.widthPt}pt ${b.dash === 'dashDot' ? 'dash-dot' : dashBorder(b.dash)} ${normalizeColor(b.color) ?? '#000000'}"` : '')
    + (sh ? ` style:shadow="${normalizeColor(sh.color)} ${cm(sh.x)} ${cm(sh.y)}"` : '')
    + (o != null ? ` draw:image-opacity="${Math.round(o * 1000) / 10}%"` : '')
    + (br ? ` draw:luminance="${br}%"` : '') + (ct ? ` draw:contrast="${ct}%"` : '');
}

// fo:clip="rect(top, right, bottom, left)": the crop as lengths of the picture's own size, one
// of unknown size counting as unscaled in its frame.
function foClip(c: Crop | null, own: { w: number; h: number } | null, frame: { w: number; h: number }): string | null {
  const size = c && (own ?? { w: frame.w / (1 - c.l - c.r), h: frame.h / (1 - c.t - c.b) });
  if (!c || !size?.w || !size.h) return null;
  const cm = (v: number) => `${Math.round(v * 1000) / 1000}cm`;
  return `rect(${cm(c.t * size.h)}, ${cm(c.r * size.w)}, ${cm(c.b * size.h)}, ${cm(c.l * size.w)})`;
}

// Replace every inline `image` node with an IMG-sentinel text node (carrying a recorded
// change or a comment on it) and collect its bytes/geometry. Runs before odf-kit serialization so the
// sentinel rides every path; applyImages resolves it later.
function replaceImages(node: TiptapNode, images: ImageExport[], within = false): TiptapNode {
  if (!node.content?.length) return node;
  const inCell = framesInCell(node, within);
  const content: TiptapNode[] = [];
  for (const child of node.content) {
    if (child.type === 'image') {
      const desc = imageDescriptor(child, images.length);
      if (desc) {
        images.push({ ...desc, inCell });
        // A recorded change, a comment and a bookmark wrap the frame; formatting marks have nothing to say to it.
        const kept = child.marks?.filter((m) => FRAME_MARKS.has(m.type));
        content.push({ type: 'text', text: `${IMG}${images.length - 1}${IMG}`, ...(kept?.length ? { marks: kept } : {}) });
      }
      continue; // invalid image → dropped
    }
    content.push(replaceImages(child, images, inCell));
  }
  return { ...node, content };
}

// One formula, collected by replaceFormulas and emitted by applyFormulas as an
// embedded ODF formula object (Formula{n}/content.xml) plus the frame referencing it.
type FormulaExport = { fonts: FormulaFonts | null; latex: string; display: boolean; displayStyle: boolean; spacing: 'lo' | null; width: number | null; height: number | null; drop: number | null; margins: string };

// Replace every inline `formula` node with an MTH-sentinel text run (carrying the
// node's marks) and collect its source; mirrors replaceImages so the sentinel rides
// every odf-kit path. applyFormulas resolves it after serialization.
function replaceFormulas(node: TiptapNode, formulas: FormulaExport[]): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  for (const child of node.content) {
    if (child.type === 'formula') {
      const a = child.attrs ?? {};
      const latex = typeof a.latex === 'string' ? a.latex : '';
      if (!latex) continue;
      const cm = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
      const sized = cm(a.width) != null && cm(a.height) != null;
      // `drop` counts to the margin box's bottom, from-top's y to its top (probed).
      const g = wrapGap(a.wrapDist);
      const drop = sized ? cm(a.drop) : null;
      formulas.push({ fonts: formulaFonts(a.fonts), latex, display: a.display === true, displayStyle: typeof a.displayStyle === 'boolean' ? a.displayStyle : a.display === true, spacing: a.spacing === 'lo' ? 'lo' : null, width: sized ? cm(a.width) : null, height: sized ? cm(a.height) : null, drop: drop == null ? null : drop - g.top - g.bottom, margins: inlineMarginProps(a.wrapDist) });
      content.push({ type: 'text', text: `${MTH}${formulas.length - 1}${MTH}`, marks: child.marks });
      continue;
    }
    content.push(replaceFormulas(child, formulas));
  }
  return { ...node, content };
}

// One inserted date/time field, collected by replaceDateTimeFields and emitted by
// applyDateTimeFields. `value` is the field's stored moment (ISO local datetime).
type DateTimeFieldExport = { kind: 'date' | 'time'; format: string; fixed: boolean; value: string };

// Replace every inline `dateTimeField` node with a DTF-sentinel text run (carrying
// the node's marks) and collect its attrs; mirrors replaceImages so the sentinel
// rides every odf-kit path. applyDateTimeFields resolves it after serialization.
function replaceDateTimeFields(node: TiptapNode, fields: DateTimeFieldExport[]): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  for (const child of node.content) {
    if (child.type === 'dateTimeField') {
      const a = child.attrs ?? {};
      fields.push({
        kind: a.kind === 'time' ? 'time' : 'date',
        format: typeof a.format === 'string' ? a.format : '',
        fixed: a.fixed === true,
        value: typeof a.value === 'string' ? a.value : '',
      });
      content.push({ type: 'text', text: `${DTF}${fields.length - 1}${DTF}`, marks: child.marks });
      continue;
    }
    content.push(replaceDateTimeFields(child, fields));
  }
  return { ...node, content };
}

// Replace every inline `contentControl` node with a CCT-sentinel text run carrying its
// marks, and collect its attrs.
function replaceContentControls(node: TiptapNode, controls: ContentControlAttrs[]): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  for (const child of node.content) {
    if (child.type === 'contentControl') {
      const a = child.attrs as unknown as ContentControlAttrs;
      controls.push(a);
      // A legacy field is a bookmark of its name in ODF itself: one beside it would clash.
      const marks = isLegacyField(a) && a.tag
        ? child.marks?.filter((m) => !(m.type === 'bookmark' && m.attrs?.name === a.tag)) : child.marks;
      content.push({ type: 'text', text: `${CCT}${controls.length - 1}${CCT}`, marks });
      continue;
    }
    content.push(replaceContentControls(child, controls));
  }
  return { ...node, content };
}

// Replace every inline `placeholderField` node with a PLH-sentinel text run and
// collect its label, mirroring replaceDateTimeFields. A foreign field an ODF file brought
// becomes an FRF sentinel the same way; a DOCX one is its cached result's text.
function replacePlaceholderFields(node: TiptapNode, labels: string[], foreign: ForeignFieldExport[]): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  for (const raw of node.content) {
    const child = raw.type === 'docInfoField' ? docInfoAsForeign(raw, 'odf') as TiptapNode
      : raw.type === 'mergeField' ? mergeFieldAsForeign(raw, 'odf') as TiptapNode
      : isUserField(raw.type) ? userFieldAsForeign(raw, 'odf', exportVariables, exportMergeSource) as TiptapNode | null : raw;
    // A condition over a variable the document does not declare: declared empty, which is
    // what the editor reads it as, so it comes back as the editor's own field.
    if (raw.type === 'conditionalText' || raw.type === 'hiddenParagraph') {
      for (const name of undeclaredConditionVars([String(raw.attrs?.condition ?? '')], new Set(exportVariables.keys()))) {
        foreign.push({ code: '', decl: userFieldDecl({ name, value: '' }) });
      }
    }
    if (!child) continue;
    if (child.type === 'placeholderField') {
      labels.push(typeof child.attrs?.text === 'string' ? child.attrs.text : '');
      content.push({ type: 'text', text: `${PLH}${labels.length - 1}${PLH}`, marks: child.marks });
      continue;
    }
    if (child.type === 'foreignField') {
      const text = String(child.attrs?.text ?? '');
      const code = child.attrs?.format === 'odf' ? String(child.attrs?.code ?? '') : tocMarkOdf(child);
      if (code) {
        foreign.push({ code, decl: typeof child.attrs?.decl === 'string' ? child.attrs.decl : null });
        content.push({ type: 'text', text: `${FRF}${foreign.length - 1}${FRF}`, marks: child.marks });
      } else if (text) content.push({ type: 'text', text, marks: child.marks });
      continue;
    }
    content.push(replacePlaceholderFields(child, labels, foreign));
  }
  return { ...node, content };
}

// A contents entry marked in place. What ODF has no attribute for (an identifier, no page
// number) stays in the field code, which other programs skip.
function tocMarkOdf(node: TiptapNode): string {
  const mark = tocMarkOf(node);
  if (!mark) return '';
  const own = mark.pageless || mark.type !== 'C' ? ` edentext:field="${escapeXml(String(node.attrs?.code ?? ''))}"` : '';
  return `<text:toc-mark text:string-value="${escapeXml(mark.text)}" text:outline-level="${mark.level}"${own}/>`;
}

// The user variables of the document being exported, which its variable fields and
// conditional text read (set by buildOdt).
let exportVariables: ReadonlyMap<string, string> = new Map();
// The "database.table" of the document's first merge field that names one, for a condition's.
let exportMergeSource: string | null = null;
function mergeSourceOf(node: TiptapNode): string | null {
  const a = node.type === 'mergeField' ? node.attrs : null;
  if (a?.database && a.table) return `${a.database}.${a.table}`;
  for (const c of node.content ?? []) { const s = mergeSourceOf(c); if (s) return s; }
  return null;
}

// A field an ODF file brought: its element, and the variable declaration it reads.
type ForeignFieldExport = { code: string; decl: string | null };

// The declarations' containers in the order office:text holds them (ODF's text-decls).
const DECL_ORDER = ['variable', 'sequence', 'user-field', 'dde-connection'];

// Write each FRF sentinel back as the field element it came as, and the declarations those
// fields read into office:text, where one of that name is not declared yet.
function applyForeignFields(odtBytes: Uint8Array, fields: ForeignFieldExport[]): Uint8Array {
  if (!fields.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  let content = strFromU8(contentBytes).replace(new RegExp(`${FRF}(\\d+)${FRF}`, 'g'), (_m, idx: string) => fields[Number(idx)]?.code ?? '');
  const decls = new Map<string, string>();
  for (const f of fields) {
    const m = f.decl ? /^<text:([\w-]+)-decl\b[^>]*\btext:name="([^"]*)"/.exec(f.decl) : null;
    if (!m || !DECL_ORDER.includes(m[1]) || decls.has(`${m[1]}:${m[2]}`)) continue;
    if (new RegExp(`<text:${m[1]}-decl\\b[^>]*\\btext:name="${m[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(content)) continue;
    decls.set(`${m[1]}:${m[2]}`, f.decl!);
  }
  DECL_ORDER.forEach((kind, i) => {
    const own = [...decls].filter(([k]) => k.startsWith(`${kind}:`)).map(([, d]) => d).join('');
    if (!own) return;
    if (content.includes(`<text:${kind}-decls>`)) { content = content.replace(`<text:${kind}-decls>`, (tag) => `${tag}${own}`); return; }
    // After the containers ODF orders before this one, else at the start of office:text.
    const before = DECL_ORDER.slice(0, i).reverse().map((k) => `</text:${k}-decls>`).find((tag) => content.includes(tag));
    const at = before ?? '<office:text>';
    content = content.replace(at, () => `${at}<text:${kind}-decls>${own}</text:${kind}-decls>`);
  });
  if (content.includes(' edentext:description=') && !content.includes('xmlns:edentext=')) {
    content = content.replace('<office:document-content ', `<office:document-content xmlns:edentext="${EDENTEXT_NS}" `);
  }
  files['content.xml'] = strToU8(keepSpacesAcross(content, 'text:toc-mark'));
  return rezipOdt(files);
}

// One recorded revision. Runs of the same change share an id, so the registry holds one
// entry per id and a deletion's text is the concatenation of its runs.
type RevisionExport = { kind: 'insertion' | 'deletion' | 'formatChange' | 'blockFormat' | 'struckFormat'; id: string; author: string; date: string; text: string; nodes: TiptapNode[];
  /** Shared by a move's two halves. */
  moveId?: string;
  comment?: string;
  /** What the cell of struck content counted by, as JSON: an attribute of ours on the deletion. */
  cell?: string;
  /** The insertion a deletion struck through, which LibreOffice stacks in the same region. */
  under?: { author: string; date: string; comment?: string };
  /** The outline level of the heading a deletion was cut from. */
  level?: number;
  /** The two blocks a struck paragraph mark joined, which the region spans. */
  shapes?: RevisionShape[];
  /** The former format, which ODF has no place for: EdenText's own attribute. */
  own?: string;
  /** The element a former format goes on, where it is no paragraph's. */
  tag?: string;
  /** Its attribute there, where it is no former format. */
  attr?: string;
};
/** A block without its content, and the lists it stood in, outermost first. */
type RevisionShape = Pick<TiptapNode, 'type' | 'attrs'> & { lists: Pick<TiptapNode, 'type' | 'attrs'>[];
  /** How many lists and items around it hold the block before the mark too, where a reader would guess wrong. */
  within?: number;
  /** What else its item held opens the list that follows, as an item of its own. */
  rest?: boolean };

// Bracket every insertion run with TCI sentinels and cut every deletion run out, leaving
// a TCD sentinel where it was — ODF keeps a deletion's text in the registry, not inline.
// The deleted runs are hoisted into a marker paragraph at document end so they ride every
// serialization pass (styles, tabs, effects); applyRevisions splices them into the
// registry, which is how the deleted text keeps its formatting (LibreOffice does the same).
// A region is one stretch of one paragraph — LibreOffice reads one stretch per id, and a
// deletion's text all comes back at its marker — so each run of a change that other text or
// a block boundary separates goes out as a region of its own.
function replaceRevisions(root: TiptapNode, out: Map<string, RevisionExport>, part = new Map<string, string>()): TiptapNode {
  if (!root.content?.length) return root.attrs?.revFormat ? { ...root, content: formerFormat(root, out) } : root;
  const node = root.type === 'doc' ? carryParagraphMarks(root, out) : root.type === 'table' ? statedMargins(root) : root;
  const content: TiptapNode[] = [];
  let prev: string | null = null;
  for (const child of node.content!) {
    if (child.type === REV_BREAK) {
      // The mark ends the deletion before it, if one touches it, and what follows starts a
      // region of its own: LibreOffice's form, [tail, empty] and [head] (review.md).
      const a = child.attrs as { rev: Record<string, string>; under?: Record<string, string>; shapes: RevisionShape[] };
      const before = prev ? out.get(prev) : undefined;
      prev = null;
      const entry = before?.kind === 'deletion' ? before : { ...revisionEntry('deletion', `${a.rev.id}¶${out.size}`, a.rev, node), ...(a.under ? { under: revisionOwner(a.under) } : {}) };
      if (entry !== before) { out.set(entry.id, entry); content.push({ type: 'text', text: `${TCD}${entry.id}${TCD}` }); }
      entry.text += '\n';
      entry.shapes = a.shapes;
      continue;
    }
    const mark = child.type === 'text'
      ? child.marks?.find((m) => m.type === 'deletion') ?? child.marks?.find((m) => m.type === 'insertion')
      : undefined;
    const under = mark?.type === 'deletion' ? child.marks?.find((m) => m.type === 'insertion') : undefined;
    const run = prev;
    prev = null;
    if (!mark) { content.push(...formatRegion(replaceRevisions(child, out, part), out)); continue; }
    const a = mark.attrs ?? {};
    const kind = mark.type as 'insertion' | 'deletion';
    let id = String(a.id ?? '');
    const key = `${kind} ${id} ${under?.attrs?.id ?? ''}`, own = part.get(key);
    const goesOn = !!own && run === own;
    if (!goesOn) part.set(key, out.has(id) ? `${id}-${out.size}` : id);
    id = prev = part.get(key)!;
    const known = out.has(id);
    const entry = out.get(id) ?? { ...revisionEntry(kind, id, a, node), ...(under ? { under: revisionOwner(under.attrs ?? {}) } : {}) };
    entry.text += child.text ?? '';
    out.set(id, entry);
    // The marks stay off the sentinel runs: a change is not formatting, and odf-kit
    // would otherwise split the paragraph's runs around it.
    const rest = child.marks?.filter((m) => m.type !== 'insertion' && m.type !== 'deletion');
    if (kind === 'deletion') {
      const format = rest?.find((m) => m.type === 'formatChange'), run = { ...child, marks: rest?.some((m) => m !== format) ? rest.filter((m) => m !== format) : undefined };
      if (format) {
        const fid = `±${out.size}`, edge = { type: 'text', text: `${TCI}${fid}${TCI}` };
        out.set(fid, { kind: 'struckFormat', id: fid, author: '', date: '', text: '', nodes: [], own: JSON.stringify(format.attrs ?? {}) });
        entry.nodes.push(edge, run, edge);
      } else entry.nodes.push(run);
      // One point marker per region: its registry entry holds the region's runs.
      if (!known) content.push({ type: 'text', text: `${TCD}${id}${TCD}` });
      continue;
    }
    // A run going on with the region moves its closing marker past itself.
    if (goesOn) content.pop();
    else content.push({ type: 'text', text: `${TCI}${id}${TCI}` });
    content.push(...formatRegion({ ...child, ...(rest?.length ? { marks: rest } : { marks: undefined }) }, out));
    content.push({ type: 'text', text: `${TCI}${id}${TCI}` });
  }
  if (TABLE_TAGS[node.type]) formerFormat(node, out, TABLE_TAGS[node.type]).forEach((mark) => anchorIn({ ...node, content })?.push(mark));
  else content.push(...formerFormat(node, out));
  if (node.type === 'table' && columnThroughMerged(content)) for (const cell of content.flatMap((row) => row.content ?? [])) {
    if (!cell.attrs?.revMark) continue;
    const id = `¶${out.size}`;
    out.set(id, { kind: 'blockFormat', id, author: '', date: '', text: '', nodes: [], own: ownRecordJson(cell.attrs.revMark), tag: 'table:table-cell', attr: 'line-change' });
    anchorIn(cell)?.push({ type: 'text', text: `${TCI}${id}${TCI}` });
  }
  if (node.type === 'doc') {
    for (const entry of [...out.values()]) {
      if (entry.kind !== 'deletion') continue;
      // A block per side of a struck paragraph mark, each in that side's own format; the
      // pass below keeps its opening tag.
      for (const [i, { lists, within: _within, rest: _rest, ...shape }] of (entry.shapes ?? []).entries()) {
        const block = { ...shape, content: [{ type: 'text', text: `${TCD}#${entry.id}#${i}${TCD}` }, ...(i ? [] : entry.nodes), ...formerFormat(shape, out)] };
        const side = lists.length ? block : withBreakSentinel(block);
        content.push(lists.reduceRight<TiptapNode>((inner, list) => ({ ...list,
          content: [{ type: 'listItem', content: inner === side ? [side] : [listMarker(NLI + NLI), inner] }] }), side));
      }
      if (entry.nodes.length && !entry.shapes) content.push({ type: 'paragraph',
        content: [{ type: 'text', text: `${TCD}#${entry.id}${TCD}` }, ...entry.nodes] });
    }
  }
  return { ...node, content };
}

// A paragraph's recorded format change: a sentinel at its end, which applyRevisions turns
// into an attribute of ours on its tag.
function formerFormat(node: Pick<TiptapNode, 'attrs'>, out: Map<string, RevisionExport>, tag?: string): TiptapNode[] {
  if (!node.attrs?.revFormat) return [];
  const id = `¶${out.size}`;
  out.set(id, { kind: 'blockFormat', id, author: '', date: '', text: '', nodes: [], own: ownRecordJson(node.attrs.revFormat), tag });
  return [{ type: 'text', text: `${TCI}${id}${TCI}` }];
}

// Cell margins are read back as the table's where the cells agree, so a former cell states its own.
function statedMargins(table: TiptapNode): TiptapNode {
  const own = parseCellPadding(table.attrs?.cellPadding) ?? DEFAULT_CELL_PADDING;
  return { ...table, content: table.content?.map((row) => ({ ...row, content: row.content?.map((cell) => {
    const rev = cell.attrs?.revFormat as RevFormat | null | undefined;
    if (!rev?.old || rev.old.attrs.cellPadding !== null) return cell;
    return { ...cell, attrs: { ...cell.attrs, revFormat: { ...rev, old: { ...rev.old, attrs: { ...rev.old.attrs, cellPadding: [...own] } } } } };
  }) })) };
}

// A table's, row's or cell's goes on its own tag, from a paragraph in it no other table holds.
const TABLE_TAGS: Record<string, string> = { table: 'table:table', tableRow: 'table:table-row', tableCell: 'table:table-cell', tableHeader: 'table:table-cell' };
function anchorIn(node: TiptapNode): TiptapNode[] | null {
  for (const child of node.content ?? []) {
    if (child.type === 'paragraph' || child.type === 'heading') return (child.content ??= []);
    const at = /^(?:tableRow|tableCell|tableHeader|bulletList|orderedList|listItem)$/.test(child.type) ? anchorIn(child) : null;
    if (at) return at;
  }
  return null;
}

// A format change is a region of its own around each run, inside an insertion. The old
// values are an attribute of ours, as ODF holds none; a deleted run's change is one on a
// span around it in the registry (`struckFormat`).
function formatRegion(run: TiptapNode, out: Map<string, RevisionExport>): TiptapNode[] {
  const change = run.type === 'text' ? run.marks?.find((m) => m.type === 'formatChange') : undefined;
  if (!change) return [run];
  const id = `${change.attrs?.id}~${out.size}`, marks = run.marks!.filter((m) => m !== change);
  out.set(id, { ...revisionEntry('formatChange', id, change.attrs ?? {}, run), ...(change.attrs?.old ? { own: JSON.stringify(change.attrs.old) } : {}) });
  const edge = { type: 'text', text: `${TCI}${id}${TCI}` };
  return [edge, { ...run, marks: marks.length ? marks : undefined }, edge];
}

// A record in an attribute of ours, its times as the file's other changes state them.
const ownRecordJson = (record: unknown): string =>
  JSON.stringify(record, (key, v) => (key === 'date' && typeof v === 'string' ? clockTime(v) : v));

function revisionOwner(a: Record<string, unknown>): { author: string; date: string; comment?: string } {
  return { author: String(a.author ?? '') || GENERATOR, date: typeof a.date === 'string' && a.date ? a.date : new Date().toISOString(), ...(a.comment ? { comment: String(a.comment) } : {}) };
}

function revisionEntry(kind: RevisionExport['kind'], id: string, a: Record<string, unknown>, block: TiptapNode): RevisionExport {
  return { kind, id, ...revisionOwner(a), text: '', nodes: [], ...(a.moveId ? { moveId: String(a.moveId) } : {}), ...(a.cell ? { cell: JSON.stringify(a.cell) } : {}), ...(block.type === 'heading' ? { level: Number(block.attrs?.level ?? 1) } : {}) };
}

const REV_LIST_NODES = new Set(['listItem', 'bulletList', 'orderedList']);
const isParagraphNode = (n: TiptapNode) => n.type === 'paragraph' || n.type === 'heading';
// The paragraphs splitNestedLists put before an item's sub-lists, no blocks of the document.
const listMarker = (text: string): TiptapNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const isListMarker = (n: TiptapNode) => !!n.content?.[0]?.text?.startsWith(NLI);

// Recorded paragraph marks into the sentinels' terms, the blocks copied. An insertion is a
// region from this block's end to the next one's start. A deletion joins the two blocks, as
// the body shows a struck mark: under the first one's format, or the next one's when
// nothing of the first stays (probed); REV_BREAK stands where the mark was.
// LibreOffice reads a row's or column's change from the recorded text in it, so a line without
// any gets a tracked U+200D, as it writes itself (probed).
function plantLineChanges(node: TiptapNode): void {
  const hasText = (n: TiptapNode): boolean => (n.type === 'text' && !!n.marks?.some((m) => m.type === 'insertion' || m.type === 'deletion')) || !!n.content?.some(hasText);
  for (const child of node.content ?? []) {
    const rev = child.attrs?.revMark as Record<string, Record<string, string>> | null | undefined;
    if (rev && !hasText(child) && (child.type === 'tableRow' || child.type === 'tableCell' || child.type === 'tableHeader')) {
      // Not in a recorded column's cell, which reads the text there as its own.
      let block = child.content?.find((c) => child.type === 'tableRow' && !c.attrs?.revMark) ?? child;
      while (block.type !== 'paragraph' && block.type !== 'heading' && block.content?.length) block = block.content[0];
      const marks = (['insertion', 'deletion'] as const).filter((k) => rev[k]).map((type) => ({ type, attrs: rev[type] }));
      if (block !== child) block.content = [{ type: 'text', text: REV_LINE, marks }, ...(block.content ?? [])];
    }
    plantLineChanges(child);
  }
}

function carryParagraphMarks(doc: TiptapNode, out: Map<string, RevisionExport>): TiptapNode {
  const copy = (n: TiptapNode): TiptapNode => (n.content ? { ...n, content: n.content.map(copy) } : { ...n });
  const root = copy(doc);
  plantLineChanges(root);
  type Place = { parent: TiptapNode; index: number };
  // The block a mark runs into, down through the list nodes around it.
  const next = (chain: Place[]): Place[] | null => {
    for (let d = chain.length - 1; d >= 0; d--) {
      const { parent } = chain[d];
      const block = (n: TiptapNode, from: number) => n.content!.findIndex((c, i) => i >= from && !isListMarker(c));
      const index = block(parent, chain[d].index + 1);
      if (index >= 0) {
        const path = [...chain.slice(0, d), { parent, index }];
        let node = parent.content![index];
        while (!isParagraphNode(node)) {
          const first = REV_LIST_NODES.has(node.type) && node.content?.length ? block(node, 0) : -1;
          if (first < 0) return null;
          path.push({ parent: node, index: first });
          node = node.content![first];
        }
        return path;
      }
      if (!REV_LIST_NODES.has(parent.type)) return null;
    }
    return null;
  };
  const blockAt = (path: Place[]) => { const { parent, index } = path[path.length - 1]; return parent.content![index]; };
  const remove = (path: Place[]) => {
    for (let d = path.length - 1; d >= 0; d--) {
      const { parent } = path[d];
      let { index } = path[d];
      parent.content!.splice(index, 1);
      // A sub-list that went takes the marker of its start along.
      while (index && isListMarker(parent.content![index - 1]) && !/List$/.test(parent.content![index]?.type ?? '')) parent.content!.splice(--index, 1);
      if (parent.content!.length) return;
    }
  };
  const listsOf = (path: Place[]) => path.filter(({ parent }) => /List$/.test(parent.type));
  const shapeOf = ({ type, attrs }: TiptapNode, path: Place[]): RevisionShape => {
    const { revMark: _gone, ...rest } = attrs ?? {};
    return { type, attrs: rest, lists: listsOf(path).map(({ parent, index }) => {
      const { start, continueNumbering: _on, ...list } = parent.attrs ?? {};
      return { type: parent.type, attrs: index || start == null ? list : { ...list, start } };
    }) };
  };
  // The lists and items both blocks stand in; an item whose rest went on in another counts as that one.
  const goesOnIn = new Map<TiptapNode, TiptapNode>();
  const same = (n: TiptapNode): TiptapNode => (goesOnIn.has(n) ? same(goesOnIn.get(n)!) : n);
  const sharedBy = (a: Place[], b: Place[]) => {
    let n = 1;
    while (a[n] && b[n] && same(a[n].parent) === same(b[n].parent)) n++;
    return n - 1;
  };
  // What else the item of a block joined to the one before it holds: its sub-lists stay, in
  // an item without a line of its own, and paragraphs go on in the item before at that level.
  const leaveRest = (after: Place[], here: Place[], shape: RevisionShape) => {
    const { parent: owner, index } = after[after.length - 1], depth = listsOf(after).length;
    const behind = listsOf(here).length >= depth ? here[here.indexOf(listsOf(here)[depth - 1]) + 1].parent : null;
    const rest = owner.content!.slice(index + 1), at = rest.findIndex((n) => /List$/.test(n.type) || isListMarker(n));
    if (behind) {
      behind.content!.push(...rest.splice(0, at < 0 ? rest.length : at));
      for (const [i, { parent }] of after.entries()) if (here[i] && same(here[i].parent) !== same(parent)) goesOnIn.set(same(parent), here[i].parent);
    }
    if (!rest.length) return remove([...after.slice(0, -1)]);
    if (!behind && at !== 0) shape.rest = true;
    owner.content = [...(at < 0 || (at > 0 && !behind) ? [] : [listMarker(behind ? NLI : NLI + NLI)]), ...rest];
  };
  const stays = (n: TiptapNode) => n.type !== REV_BREAK && !n.marks?.some((m) => m.type === 'deletion');
  const walk = (node: TiptapNode, chain: Place[]) => {
    for (let index = 0; index < (node.content?.length ?? 0); index++) {
      const child = node.content![index], here = [...chain, { parent: node, index }];
      if (!isParagraphNode(child)) { if (child.content) walk(child, here); continue; }
      let side = child, sidePath = here;
      for (;;) {
        const rev = child.attrs?.revMark as { insertion?: Record<string, string>; deletion?: Record<string, string> } | null | undefined;
        const after = rev && next(here);
        if (!rev || !after) break;
        const following = blockAt(after);
        // The body's or a zone's last block: the zones ride behind it between their markers.
        if (following.content?.[0]?.text?.startsWith(HFZ)) break;
        if (!rev.deletion) {
          const id = `${rev.insertion!.id}¶${out.size}`, sentinel = { type: 'text', text: `${TCI}${id}${TCI}` };
          out.set(id, revisionEntry('insertion', id, rev.insertion!, { type: 'paragraph' }));
          (child.content ??= []).push(sentinel);
          (following.content ??= []).unshift(sentinel);
          break;
        }
        const owner = after[after.length - 1].parent;
        // Each mark parts the blocks on its two sides, whatever the merged block looks like.
        const shapes = [shapeOf(side, sidePath), shapeOf(following, after)], [above, below] = shapes.map((s) => s.lists.length);
        const within = sharedBy(sidePath, after), usual = below > above ? 2 * above : Math.max(0, 2 * below - 1);
        if (within !== usual) shapes[1].within = within;
        side = following;
        sidePath = after;
        const merged = [...(child.content ?? []), { type: REV_BREAK, attrs: { rev: rev.deletion, ...(rev.insertion ? { under: rev.insertion } : {}), shapes } }, ...(following.content ?? [])];
        const look = child.content?.some(stays) ? child : following;
        if (owner.type === 'listItem' && owner.content!.length > 1) leaveRest(after, here, shapes[1]);
        else remove(after);
        child.type = look.type;
        child.attrs = { ...look.attrs, revMark: following.attrs?.revMark ?? null };
        child.content = merged;
      }
    }
  };
  walk(root, []);
  return root;
}

// A registry paragraph's runs were serialized behind its marker, so a space opening them
// went out bare; ODF drops a paragraph's leading space and folds runs of them (<text:s/>).
function registrySpaces(xml: string): string {
  let after = true; // a space here would follow the paragraph start or another space
  return xml.replace(/<[^>]*>|[^<]+/g, (part) => {
    if (part.startsWith('<')) { if (/^<text:(s|tab|line-break)\b/.test(part)) after = false; return part; }
    let out = '';
    for (const ch of part) { out += ch === ' ' && after ? '<text:s/>' : ch; after = ch === ' '; }
    return out;
  });
}

// A sentinel was text when odf-kit wrote the spaces around it: as an empty `element` it joins
// them, and a space after it that follows a space or opens the paragraph is folded away on
// reading (probed), so that one is written as <text:s/>.
function keepSpacesAcross(content: string, element: string): string {
  const span = '<\\/?text:span\\b[^>]*>';
  return content.replace(new RegExp(`(?<= |<text:[ph]\\b[^>]*>)((?:${span})*(?:<${element} [^>]*\\/>(?:${span})*)+) `, 'g'), '$1<text:s/>');
}

// A frame free of the line is no character to LibreOffice: it drops an insertion holding only
// one, and the frame of a deletion. It reads both with a U+200B on either side, which it sets
// itself reading a DOCX (probed); the import takes them out (dropFrameMarks).
function markRecordedFrames(odtBytes: Uint8Array, recorded: boolean): Uint8Array {
  if (!recorded) return odtBytes;
  const files = unzipSync(odtBytes), content = files['content.xml'] ? strFromU8(files['content.xml']) : '';
  const insertions = new Set(Array.from(content.matchAll(/<text:changed-region xml:id="([^"]*)"[^>]*><text:insertion>/g), (m) => m[1]));
  // What a frame holds is outside the change around it, so each starts anew.
  type Level = { open: Set<string>; deleted: boolean; marked: boolean };
  const level = (marked = false): Level => ({ open: new Set(), deleted: false, marked });
  const levels = [level()];
  const free = /<draw:[\w-]+[^>]* text:anchor-type="char"/y;
  const out = content.replace(/<(\/?)((?:draw|text):[\w-]+)([^>]*?)(\/?)>/g, (tag, close: string, name: string, attrs: string, self: string, at: number) => {
    const here = levels[levels.length - 1];
    if (name === 'text:deletion') here.deleted = !close;
    else if (name === 'text:change-start' || name === 'text:change-end') {
      const id = / text:change-id="([^"]*)"/.exec(attrs)?.[1] ?? '';
      if (name === 'text:change-end') here.open.delete(id);
      else if (insertions.has(id)) here.open.add(id);
    }
    if (!name.startsWith('draw:')) return tag;
    if (close) return levels.pop()!.marked ? `${tag}\u200b` : tag;
    // A linked frame's marks go around its draw:a, which the frame follows at once.
    const link = name === 'draw:a';
    free.lastIndex = link ? at + tag.length : at;
    const marked = (here.deleted || here.open.size > 0) && free.test(content);
    if (!self) levels.push(level(marked));
    return marked ? `\u200b${tag}${self ? '\u200b' : ''}` : tag;
  });
  if (out === content) return odtBytes;
  files['content.xml'] = strToU8(out);
  return rezipOdt(files);
}

// Resolve the revision sentinels and prepend the registry the body points into. The
// registry also carries whether the document goes on recording — LibreOffice writes it
// with no changes in it for exactly that (probed).
function applyRevisions(odtBytes: Uint8Array, list: Map<string, RevisionExport>, recording: boolean): Uint8Array {
  if (!list.size && !recording) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  // ODF ids are per document; the editor's are opaque strings.
  const changes = [...list.values()].filter((r) => r.kind !== 'blockFormat' && r.kind !== 'struckFormat'), former = [...list.values()].filter((r) => r.kind === 'blockFormat');
  const odfId = new Map(changes.map((r, i) => [r.id, `ct${i + 1}`]));
  // Cut the hoisted deletion paragraphs (before the point-marker pass, whose regex would
  // eat their markers) and keep their serialized runs for the registry. A block's own
  // sentinels (an empty line's font size, its named style, its box) come before the marker;
  // they go along at the front, where their later passes look for them.
  // Its lists go with it, for the level: LibreOffice reads that from the registry (probed).
  const hoisted = new Map<string, string>(), opening = new Map<string, [string, string]>(), around = new Map<string, string[]>();
  const own = [FSZ, STY, PBX].map((c) => `${c}[^${c}]*${c}`).join('|') + `|${PGB}`;
  content = content.replace(
    new RegExp(`((?:<text:list(?:-item)?\\b[^>]*>\\s*)*)<text:([ph])\\b([^>]*)>\\s*((?:${own})*)${TCD}#([^${TCD}]*)${TCD}([\\s\\S]*?)</text:\\2>((?:\\s*</text:list(?:-item)?>)*)`, 'g'),
    (_m, lists: string, tag: string, attrs: string, lead: string, id: string, inner: string, close: string) => {
      hoisted.set(id, lead + struckFormats(inner, list));
      around.set(id, [lists.replace(/ (?!text:st(?:yle-name|art-value)=)[\w:-]+="[^"]*"/g, ''), close]);
      opening.set(id, [tag, attrs]);
      return '';
    },
  );
  let open = new Map<string, boolean>();
  content = content
    .replace(new RegExp(`${TCI}([^${TCI}]*)${TCI}`, 'g'), (m, id: string) => {
      const ct = odfId.get(id);
      if (!ct) return list.has(id) ? m : '';
      const isEnd = open.get(id) === true;
      open.set(id, !isEnd);
      return isEnd
        ? `<text:change-end text:change-id="${ct}"/>`
        : `<text:change-start text:change-id="${ct}"/>`;
    })
    .replace(new RegExp(`${TCD}([^${TCD}]*)${TCD}`, 'g'), (_m, id: string) => {
      const ct = odfId.get(id);
      return ct ? `<text:change text:change-id="${ct}"/>` : '';
    });
  content = keepSpacesAcross(content, 'text:change(?:-start|-end)?');

  // A move's two halves name one number, from 2 on: LibreOffice keeps 1 for a half without a pair (probed).
  const moves = new Map([...new Set(changes.flatMap((r) => r.moveId ?? []))].map((id, i) => [id, i + 2]));
  const regions = changes.map((r) => {
    const ct = odfId.get(r.id)!;
    const info = (c: { author: string; date: string; moveId?: string; comment?: string }) => `<office:change-info><dc:creator>${escapeXml(c.author)}</dc:creator>`
      + (c.moveId ? `<loext:move-id>${moves.get(c.moveId)}</loext:move-id>` : '') + `<dc:date>${escapeXml(clockTime(c.date))}</dc:date>`
      + (c.comment?.split('\n').map((line) => `<text:p>${escapeXml(line)}</text:p>`).join('') ?? '') + '</office:change-info>';
    const runs = registrySpaces(hoisted.get(r.id) ?? escapeXml(r.text));
    // The deleted text goes back as the block it was cut from, as LibreOffice writes it (probed).
    const side = (i: number) => {
      const [tag, attrs] = opening.get(`${r.id}#${i}`) ?? ['p', ''], block = `<text:${tag}${attrs}${r.shapes![i].within != null ? ` edentext:within="${r.shapes![i].within}"` : ''}${r.shapes![i].rest ? ' edentext:rest="true"' : ''}>${registrySpaces(hoisted.get(`${r.id}#${i}`) ?? '')}</text:${tag}>`;
      const [lists, close] = around.get(`${r.id}#${i}`) ?? ['', ''];
      return lists + block + close;
    };
    const sides = r.shapes ? side(0) + side(1) : '';
    const block = r.shapes
      ? sides
      : r.level
        ? `<text:h text:style-name="Heading_20_${r.level}" text:outline-level="${r.level}">${runs}</text:h>`
        : `<text:p text:style-name="Standard">${runs}</text:p>`;
    const body = r.kind === 'deletion'
      ? `<text:deletion${r.cell ? ` edentext:cell="${escapeXml(r.cell)}"` : ''}>${info(r)}${block}</text:deletion>`
        + (r.under ? `<text:insertion>${info(r.under)}</text:insertion>` : '')
      : r.kind === 'formatChange' ? `<text:format-change${r.own ? ` edentext:old="${escapeXml(r.own)}"` : ''}>${info(r)}</text:format-change>`
      : `<text:insertion>${info(r)}</text:insertion>`;
    return `<text:changed-region xml:id="${ct}" text:id="${ct}">${body}</text:changed-region>`;
  }).join('');
  // A function, so a `$` in the deleted text or an author's name is no replacement pattern.
  content = content.replace(/<office:text\b[^>]*>/,
    (tag) => `${tag}<text:tracked-changes text:track-changes="${recording}">${regions}</text:tracked-changes>`);
  if (former.length) content = ownAttributes(content, list);
  content = ensureDcNamespace(content);

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// A struck run between the sentinels of its format change goes into a span of ours.
function struckFormats(xml: string, list: Map<string, RevisionExport>): string {
  const open = new Set<string>();
  return xml.replace(new RegExp(`${TCI}([^${TCI}]*)${TCI}`, 'g'), (m, id: string) => {
    const r = list.get(id);
    if (r?.kind !== 'struckFormat') return m;
    if (open.has(id)) return '</text:span>';
    open.add(id);
    return `<text:span edentext:format-change="${escapeXml(r.own!)}">`;
  });
}

// The sentinels of formerFormat become an attribute of the paragraph around them (one in a
// text box stands inside another), or of the table, row or cell.
function ownAttributes(content: string, list: Map<string, RevisionExport>): string {
  const open: { at: number; tag: string }[] = [], out: string[] = [];
  let from = 0;
  for (const m of content.matchAll(new RegExp(`</?(text:[ph]|table:table(?:-row|-cell)?)(?=[\\s/>])[^>]*>|${TCI}([^${TCI}]*)${TCI}`, 'g'))) {
    out.push(content.slice(from, m.index));
    from = m.index + m[0].length;
    if (m[1]) {
      if (m[0][1] === '/') open.pop();
      else if (!m[0].endsWith('/>')) open.push({ at: out.length, tag: m[1] });
      out.push(m[0]);
      continue;
    }
    const entry = list.get(m[2]), holder = open.findLast(({ tag }) => (entry?.tag ? tag === entry.tag : tag.startsWith('text:')));
    if (holder) out[holder.at] = out[holder.at].replace(/>$/, () => ` edentext:${entry?.attr ?? 'format-change'}="${escapeXml(entry?.own ?? '')}">`);
  }
  return out.join('') + content.slice(from);
}

// The change registry names its author with dc:creator; odf-kit declares no dc: prefix
// in content.xml, and an undeclared one loses the whole element.
function ensureDcNamespace(content: string): string {
  if (content.includes('xmlns:dc=')) return content;
  return content.replace(/<office:document-content\b/, '<office:document-content xmlns:dc="http://purl.org/dc/elements/1.1/"');
}

// One caption sequence field, collected by replaceSequenceFields and emitted by
// applySequenceFields. `number` is the rank the editor resolved; both formats cache it.
type SequenceExport = { category: SeqCategory; name: string; format: string; number: number; chapterLevel: number; chapterSep: string; shown: string };

// Replace every inline `sequenceField` node with a SEQ-sentinel text run, as
// replaceDateTimeFields does, so it rides every odf-kit path.
function replaceSequenceFields(node: TiptapNode, fields: SequenceExport[], anchors: Map<string, number>): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  // A cross-reference to a caption names a bookmark over part of that caption's
  // paragraph; LibreOffice's own field names the number instead, so the two are tied
  // together here — every bookmark in a block that holds a number points at it.
  const names = new Set<string>();
  let here = -1;
  for (const child of node.content) {
    for (const m of child.marks ?? []) if (m.type === 'bookmark' && m.attrs?.name) names.add(String(m.attrs.name));
    if (child.type === 'sequenceField') {
      const a = child.attrs ?? {};
      if (here < 0) here = fields.length;
      fields.push({
        category: seqCategoryOf(a.category as string),
        name: odfSeqName(seqCategoryOf(a.category as string), a.seqName),
        format: typeof a.format === 'string' && a.format ? a.format : '1',
        number: typeof a.number === 'number' && a.number > 0 ? a.number : 1,
        chapterLevel: Number(a.chapterLevel) > 0 ? Math.min(10, Math.round(Number(a.chapterLevel))) : 0,
        chapterSep: typeof a.chapterSep === 'string' ? a.chapterSep : '.',
        shown: sequenceFieldText(child),
      });
      content.push({ type: 'text', text: `${SEQ}${fields.length - 1}${SEQ}`, marks: child.marks });
      continue;
    }
    content.push(replaceSequenceFields(child, fields, anchors));
  }
  if (here >= 0) for (const name of names) if (!anchors.has(name)) anchors.set(name, here);
  return { ...node, content };
}

// Resolve SEQ sentinels into <text:sequence>. The formula is LibreOffice's own
// "ooow:<name>+1", which is what makes its reader recount the captions on load; the
// element text is the cached number, and text:ref-name is the anchor an index links to.
function applySequenceFields(odtBytes: Uint8Array, fields: SequenceExport[]): Uint8Array {
  if (!fields.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  content = content.replace(new RegExp(`${SEQ}(\\d+)${SEQ}`, 'g'), (_m, idx: string) => {
    const f = fields[Number(idx)];
    if (!f) return '';
    const name = escapeXml(f.name);
    const display = escapeXml(f.shown);
    // The chapter level is the declaration's alone (one per counter): ODF has no slot
    // for it on the field.
    return `<text:sequence text:ref-name="ref${name}${idx}" text:name="${name}"`
      + ` text:formula="ooow:${name}+1" style:num-format="${f.format}">${display}</text:sequence>`;
  });

  // Every sequence needs its variable declared, as LibreOffice writes them; the first
  // field of a counter decides its chapter level and separator.
  const used = new Map<string, SequenceExport>();
  for (const f of fields) if (!used.has(f.name)) used.set(f.name, f);
  const decls = [...used].map(([n, f]) => `<text:sequence-decl text:display-outline-level="${f.chapterLevel}" text:name="${escapeXml(n)}"`
    + `${f.chapterLevel ? ` text:separation-character="${escapeXml(f.chapterSep)}"` : ''}/>`).join('');
  content = /<text:sequence-decls>/.test(content)
    ? content.replace('<text:sequence-decls>', (tag) => `${tag}${decls}`)
    : content.replace('<office:text>', (tag) => `${tag}<text:sequence-decls>${decls}</text:sequence-decls>`);

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// One alphabetical-index entry, collected by replaceIndexEntries.
type IndexEntryExport = IndexEntryAttrs;

function replaceIndexEntries(node: TiptapNode, marks: IndexEntryExport[]): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  for (const child of node.content) {
    if (child.type === 'indexEntry') {
      const a = child.attrs ?? {};
      marks.push(cleanIndexEntry(a));
      content.push({ type: 'text', text: `${IXE}${marks.length - 1}${IXE}`, marks: child.marks });
      continue;
    }
    content.push(replaceIndexEntries(child, marks));
  }
  return { ...node, content };
}

// Resolve IXE sentinels into the point mark LibreOffice writes for an index entry.
function applyIndexEntries(odtBytes: Uint8Array, marks: IndexEntryExport[]): Uint8Array {
  if (!marks.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  let content = strFromU8(contentBytes);
  content = content.replace(new RegExp(`${IXE}(\\d+)${IXE}`, 'g'), (_m, idx: string) => {
    const m = marks[Number(idx)];
    if (!m) return '';
    // ODF has no cross-reference on a mark: it rides an attribute of the editor's own
    // namespace, which LibreOffice ignores and our import reads back.
    return `<text:alphabetical-index-mark text:string-value="${escapeXml(m.term)}"`
      + (m.key1 ? ` text:key1="${escapeXml(m.key1)}"` : '') + (m.key2 ? ` text:key2="${escapeXml(m.key2)}"` : '')
      + (m.switches ? ` edentext:switches="${escapeXml(m.switches)}"` : '') + (m.seeAlso ? ` edentext:see-also="${escapeXml(m.seeAlso)}"` : '') + '/>';
  });
  if (marks.some((m) => m.seeAlso || m.switches) && !content.includes(`xmlns:edentext=`)) {
    content = content.replace('<office:document-content ', `<office:document-content xmlns:edentext="${EDENTEXT_NS}" `);
  }
  files['content.xml'] = strToU8(keepSpacesAcross(content, 'text:alphabetical-index-mark'));
  return rezipOdt(files);
}

// One citation, collected by replaceBibEntries. ODF keeps the whole source record on
// the mark, so nothing else has to travel with the document.
type BibExport = { identifier: string; type: string; fields: Record<string, string>; text: string };

function replaceBibEntries(node: TiptapNode, marks: BibExport[]): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  for (const child of node.content) {
    if (child.type === 'bibliographyEntry') {
      const a = child.attrs ?? {};
      const identifier = String(a.identifier ?? '');
      marks.push({
        identifier,
        type: isBibType(a.type) ? String(a.type) : 'misc',
        fields: (a.fields ?? {}) as Record<string, string>,
        text: String(a.text || citationText(identifier)),
      });
      content.push({ type: 'text', text: `${BIB}${marks.length - 1}${BIB}`, marks: child.marks });
      continue;
    }
    content.push(replaceBibEntries(child, marks));
  }
  return { ...node, content };
}

// BIB sentinels → <text:bibliography-mark>, which unlike an index mark wraps the text
// the citation shows. Every field is an attribute of its own, LibreOffice's own form.
function applyBibEntries(odtBytes: Uint8Array, marks: BibExport[]): Uint8Array {
  if (!marks.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  let content = strFromU8(contentBytes);
  content = content.replace(new RegExp(`${BIB}(\\d+)${BIB}`, 'g'), (_m, idx: string) => {
    const m = marks[Number(idx)];
    if (!m) return '';
    const fields = Object.entries(m.fields)
      .filter(([, v]) => String(v ?? '').trim())
      .map(([k, v]) => ` text:${k}="${escapeXml(String(v))}"`)
      .join('');
    return `<text:bibliography-mark text:identifier="${escapeXml(m.identifier)}"`
      + ` text:bibliography-type="${m.type}"${fields}>${escapeXml(m.text)}</text:bibliography-mark>`;
  });
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// One ruby annotation, collected by replaceRuby: the base text and the reading over it.
type RubyExport = { base: string; text: string };

function replaceRuby(node: TiptapNode, rubies: RubyExport[]): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  for (const child of node.content) {
    if (child.type === 'ruby') {
      const a = child.attrs ?? {};
      rubies.push({ base: String(a.base ?? ''), text: String(a.text ?? '') });
      content.push({ type: 'text', text: `${RBY}${rubies.length - 1}${RBY}`, marks: child.marks });
      continue;
    }
    content.push(replaceRuby(child, rubies));
  }
  return { ...node, content };
}

// RBY sentinels → <text:ruby>. The alignment and the position ride a ruby-family
// automatic style, which is where LibreOffice keeps them (probed: it writes the style
// out again unchanged, adding only its own loext: mirror of the position).
function applyRuby(odtBytes: Uint8Array, rubies: RubyExport[]): Uint8Array {
  if (!rubies.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  let content = strFromU8(contentBytes);
  content = content.replace(new RegExp(`${RBY}(\\d+)${RBY}`, 'g'), (_m, idx: string) => {
    const r = rubies[Number(idx)];
    if (!r) return '';
    return `<text:ruby text:style-name="${RUBY_STYLE}"><text:ruby-base>${escapeXml(r.base)}</text:ruby-base>`
      + `<text:ruby-text>${escapeXml(r.text)}</text:ruby-text></text:ruby>`;
  });
  content = injectAutomaticStyles(
    content,
    `<style:style style:name="${RUBY_STYLE}" style:family="ruby">`
      + '<style:ruby-properties style:ruby-align="center" style:ruby-position="above"/></style:style>',
  );
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

const RUBY_STYLE = 'Ru1';

// One cross-reference, collected by replaceBookmarks and emitted by applyBookmarks.
// `kind` decides the element: a caption and a note have their own in ODF, and a file
// that arrived with one keeps it.
// `locked` has no ODF attribute on a reference field: it rides as edentext:locked.
type CrossRefExport = { name: string; format: CrossRefFormat; kind: CrossRefKind; locked: boolean };

// One comment, collected by replaceComments and emitted by applyComments.
type CommentExport = {
  name: string; author: string; date: string; text: string; resolved: boolean;
  /** The thread under it: LibreOffice writes each answer as its own annotation. */
  replies: { author: string; date: string; text: string }[];
};

// Bracket each comment's text with the CMS/CME sentinels, the same shape as the bookmark
// pair — spliced into the run text, so a comment inside a cell or a list rides along too.
function replaceComments(node: TiptapNode, out: CommentExport[]): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  // Ranges overlap, so each comment is bracketed on its own, as replaceBookmarks does.
  const open = new Map<string, { index: number; last: number }>();
  const starts: { at: number; index: number }[] = [];
  const ends: { at: number; index: number }[] = [];
  const keepOnly = (ids: string[]) => {
    for (const [id, range] of open) {
      if (ids.includes(id)) continue;
      ends.push({ at: range.last, index: range.index });
      open.delete(id);
    }
  };
  for (const child of node.content) {
    const marks = child.type === 'text' ? (child.marks ?? []).filter(m => m.type === 'comment' && m.attrs?.id) : [];
    keepOnly(marks.map(m => String(m.attrs?.id)));
    const at = content.length;
    content.push(marks.length ? child : replaceComments(child, out));
    for (const mark of marks) {
      const id = String(mark.attrs?.id);
      const range = open.get(id);
      if (range) { range.last = at; continue; }
      open.set(id, { index: out.length, last: at });
      starts.push({ at, index: out.length });
      out.push({
        name: id,
        author: String(mark.attrs?.author ?? ''),
        date: String(mark.attrs?.date ?? ''),
        text: String(mark.attrs?.text ?? ''),
        resolved: mark.attrs?.resolved === true,
        replies: Array.isArray(mark.attrs?.replies) ? mark.attrs.replies : [],
      });
    }
  }
  keepOnly([]);
  // Each start goes before the ones already there: last first keeps the comments' own order.
  for (const s of starts.reverse()) content[s.at] = { ...content[s.at], text: `${CMS}${s.index}${CMS}${content[s.at].text ?? ''}` };
  for (const e of ends) content[e.at] = { ...content[e.at], text: `${content[e.at].text ?? ''}${CME}${e.index}${CME}` };
  return { ...node, content };
}

// Bracket each bookmark's text with the BMS/BME sentinels and every `crossRef` node with
// an XRF-sentinel run; applyBookmarks resolves them after serialization. Spliced into the
// run text, not a run emitter, so both ride every odf-kit path (cells included). The edges are
// stamped before any atom becomes a sentinel run, so an atom inside a range keeps it whole.
function replaceBookmarks(node: TiptapNode, refs: CrossRefExport[]): TiptapNode {
  return bracketBookmarks(node, refs);
}

// ODF's start and end are points, so each range is bracketed on its own: before the run
// that opens it and after the last run it covers, which may lie paragraphs further on.
function bracketBookmarks(node: TiptapNode, refs: CrossRefExport[]): TiptapNode {
  if (!node.content?.length) return node;
  const content = node.content.flatMap((child): TiptapNode | TiptapNode[] => {
    const edges = child.type === 'text' || !child.content ? bookmarkEdgesOf(child) : [];
    const starts = edges.filter((e) => e.first).map((e) => `${BMS}${e.name}${BMS}`).join('');
    const ends = edges.filter((e) => e.last).map((e) => `${BME}${e.name}${BME}`).join('');
    if (child.type === 'crossRef') {
      const a = child.attrs ?? {};
      refs.push({
        name: String(a.name ?? ''),
        format: isCrossRefFormat(a.format) ? a.format : 'text',
        kind: isCrossRefKind(a.kind) ? a.kind : 'bookmark',
        locked: a.locked === true,
      });
      return { type: 'text', text: `${starts}${XRF}${refs.length - 1}${XRF}${String(a.text ?? '')}${XRF}${ends}`, marks: child.marks };
    }
    if (!edges.length) return child.type === 'text' ? child : bracketBookmarks(child, refs);
    if (child.type === 'text') return { ...child, text: `${starts}${child.text ?? ''}${ends}` };
    // A field still an atom here takes its edges as runs of their own beside it.
    const run = (text: string): TiptapNode[] => (text ? [{ type: 'text', text }] : []);
    return [...run(starts), child, ...run(ends)];
  });
  return { ...node, content };
}

// One text box / shape, collected by replaceTextBoxes and emitted by applyTextBoxes.
type TextBoxExport = {
  widthCm: number;
  heightCm: number;
  // A box without a height of its own is as tall as its content (a floating table).
  autoHeight: boolean;
  // The height a growing box renders at, where it is taller (withRenderedBoxHeights).
  shownHeightCm: number | null;
  fixedHeight: boolean;
  rotationDeg: number;
  // A text frame (LibreOffice's, under the Frame style) rather than a drawing shape.
  isFrame: boolean;
  wrap: WrapMode;
  wrapOffsetCm: number | null;
  wrapOffsetYCm: number | null;
  wrapDist: WrapGap | null;
  wrapSide: WrapSide | null;
  contour: ReturnType<typeof contourOf>;
  wrapAlign: string | null;
  wrapFromPage: boolean;
  wrapFromBody: boolean;
  wrapFromCarrier: boolean;
  inCell?: boolean;
  words: OdfWords;
  inFront: boolean;
  zIndex: number;
  inset: ReturnType<typeof edgeInsets>;
  shapeKind: ShapeKind;
  shapePath: string | null;
  shapeTextArea: TextArea | null;
  shapePreset: DrawingMlPreset | null;
  arrowHeads: PathHeads | null;
  flipV: boolean;
  flipH: boolean;
  textVertical: boolean | 'up';
  textVAlign: TextVAlign;
  alt: string;
  href: string | null;
  fill: string | null;
  stroke: string | null;
  strokeWidthPt: number;
  strokeDash: StrokeDash | null;
  gradient: FillGradient | null;
  shadow: ShapeShadow | null;
  /** A picture for a fill, instead of the colour. */
  picture: PictureFill | null;
  glow: DrawnLook['glow'];
  soft: DrawnLook['soft'];
  fillOpacity: number | null;
  // WordArt: the warp, and the first run's colour and outline, which fontwork draws
  // as the shape's own fill and line.
  textWarp: TextWarp | null;
  warpLook: { color: string; outline: { color: string; widthPt: number } | null } | null;
};

// Whether a box holds only what a drawing shape's text can: paragraphs of text. A list,
// a table or a picture needs the text frame.
function holdsPlainText(node: TiptapNode): boolean {
  return (node.content ?? []).every((b) => b.type === 'paragraph'
    && (b.content ?? []).every((c) => c.type === 'text' || c.type === 'hardBreak'));
}

function textBoxDescriptor(node: TiptapNode): TextBoxExport {
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const pxToCm = (px: number) => round3((px * 2.54) / 96);
  const a = node.attrs ?? {};
  const rotated = typeof a.rotation === 'number' && a.rotation % 360 !== 0;
  const wrapAttr = a.wrap;
  // A line has no box: a frame of no height is the horizontal divider both word
  // processors write, and standing in the default for it draws a diagonal instead.
  const line = isShapeKind(a.shapeKind) && isLineKind(a.shapeKind);
  // LibreOffice turns no text frame, so a rotated box goes out as a rectangle shape
  // where its text allows (probed: the frame's draw:transform is ignored).
  const textWarp = asTextWarp(a.textWarp), look = drawnLook('textBox', a);
  // Nor is a box of fixed height without text one: LibreOffice sets a text frame no lower
  // than 0.4mm and adds its padding, so a 0.08mm rule would be a bar (probed); a rectangle
  // shape keeps the height it is given.
  const isFrame = (!isShapeKind(a.shapeKind) || a.shapeKind === 'textbox') && !(typeof a.shapePath === 'string' && a.shapePath)
    && !(rotated && holdsPlainText(node)) && !textWarp && !(a.fixedHeight === true && holdsNoText(node.content));
  // A text frame's border lies inside its box, so only a shape's band moves (bandStrokeCm).
  const strokeCm = isFrame ? 0 : bandStrokeCm(a);
  return {
    widthCm: pxToCm(shapeWidthPx(a)),
    heightCm: pxToCm(typeof a.height === 'number' && a.height > 0 ? a.height : line ? 0 : 96),
    autoHeight: isFrame && !(typeof a.height === 'number' && a.height > 0) && a.fixedHeight !== true,
    shownHeightCm: typeof a.shownHeight === 'number' ? pxToCm(a.shownHeight) : null,
    fixedHeight: a.fixedHeight === true,
    rotationDeg: typeof a.rotation === 'number' ? a.rotation : 0,
    isFrame,
    wrap: wrapAttr === 'left' || wrapAttr === 'right' || wrapAttr === 'topBottom' || wrapAttr === 'through' ? wrapAttr : 'inline',
    wrapOffsetCm: typeof a.wrapOffset === 'number' ? round3(a.wrapOffset) : null,
    wrapOffsetYCm: strokeCm ? round3((typeof a.wrapOffsetY === 'number' ? a.wrapOffsetY : 0) + strokeCm)
      : typeof a.wrapOffsetY === 'number' ? round3(a.wrapOffsetY) : heldAtTop(a),
    wrapDist: wrapGapAttr(wrapGap(a.wrapDist)),
    wrapSide: asWrapSide(a.wrapSide),
    contour: contourOf('textBox', a),
    words: odfWords(a, !line && !rotated && !strokeCm),
    // A box moved by its x counts from there.
    wrapAlign: typeof a.wrapOffset !== 'number' && (a.wrapAlign === 'center' || a.wrapAlign === 'right') ? a.wrapAlign : null,
    wrapFromPage: a.wrapFromPage === true,
    wrapFromBody: a.wrapFromBody === true,
    wrapFromCarrier: a.wrapFromCarrier === true && a.wrap === 'through',
    inFront: a.inFront === true,
    zIndex: frameRank(a.zIndex),
    // A frame's border lies inside its box, before the padding; a shape's padding counts from its edge.
    inset: edgeInsets(isFrame ? { ...a, strokeColor: null } : a),
    shapeKind: isShapeKind(a.shapeKind) ? a.shapeKind : 'textbox',
    shapePath: typeof a.shapePath === 'string' && a.shapePath ? a.shapePath : null,
    shapeTextArea: asTextArea(a.shapeTextArea),
    shapePreset: typeof a.shapePath === 'string' && a.shapePath ? asShapePreset(a.shapePreset) : null,
    arrowHeads: a.arrowHeads === 'start' || a.arrowHeads === 'end' || a.arrowHeads === 'both' ? a.arrowHeads : null,
    flipV: a.flipV === true,
    flipH: a.flipH === true,
    textVertical: a.textVertical === 'up' ? 'up' : a.textVertical === true,
    textVAlign: a.textVAlign === 'middle' || a.textVAlign === 'bottom' ? a.textVAlign : 'top',
    alt: typeof a.alt === 'string' ? a.alt : '',
    href: frameHref(node),
    fill: boxColor(a.fillColor, '#FFFFFF'),
    stroke: boxColor(a.strokeColor, '#000000'),
    strokeWidthPt: typeof a.strokeWidthPt === 'number' ? Math.max(0, a.strokeWidthPt) : 1,
    strokeDash: asStrokeDash(a.strokeDash),
    gradient: asFillGradient(a.fillGradient),
    shadow: asShapeShadow(a.shadow),
    picture: look.fill && odfFillImage(look.fill) ? look.fill : null,
    glow: look.glow,
    soft: look.soft,
    fillOpacity: asOpacity(a.fillOpacity),
    textWarp,
    warpLook: textWarp ? warpLook(node) : null,
  };
}

// The look of a WordArt box's first run, which LibreOffice's fontwork takes from the shape.
function warpLook(node: TiptapNode): NonNullable<TextBoxExport['warpLook']> {
  let attrs: Record<string, unknown> | null = null;
  const walk = (n: TiptapNode) => {
    if (attrs) return;
    if (n.type === 'text' && n.text?.trim()) attrs = n.marks?.find((m) => m.type === 'textStyle')?.attrs ?? {};
    n.content?.forEach(walk);
  };
  walk(node);
  const a: Record<string, unknown> = attrs ?? {};
  const o = normalizeTextOutline(a.textOutline);
  return { color: normalizeColor(a.color) ?? '#000000', outline: o };
}

// A text box becomes two things: a P{i} sentinel where it sits in its paragraph's run —
// which rides every odf-kit path, cells included, as the image sentinel does — and a
// staging region at top level, its own blocks bracketed by S{i}…E{i} marker paragraphs so
// they ride every existing export pass unchanged (custom attrs, list styles, inline
// sentinels, images). applyTextBoxes lifts the serialized region back out and sets the
// frame at the sentinel. The staging is only a place to serialize in: where a box really
// sits and where its content is written out are no longer the same spot.

// A shape's text inherits no language: LibreOffice reads none from the Standard style a
// frame's text takes it from and spell-checks the text in its own locale (probed). Written
// on the block it reaches it, and the importer drops it again as the document's own.
function stampLang(node: TiptapNode): TiptapNode {
  if (!exportDocLangs.lang && !exportDocLangs.langAsian) return node;
  if (node.type === 'paragraph' || node.type === 'heading') {
    return { ...node, attrs: { ...node.attrs, lang: node.attrs?.lang ?? exportDocLangs.lang, langAsian: node.attrs?.langAsian ?? exportDocLangs.langAsian } };
  }
  return node.content?.length ? { ...node, content: node.content.map(stampLang) } : node;
}

// A right-to-left paragraph's frame x counts from the column's right edge in ODF, where
// LibreOffice reads it (probed); the editor keeps it from the left, as DOCX does.
// Between columns the frame also says which area its x counts from (`xRel`).
function startRelativeFrames(node: TiptapNode, textCm: number, cols: ColumnsExport | null = null): TiptapNode {
  if (!node.content?.length) return node;
  const block = node.type === 'paragraph' || node.type === 'heading';
  const rtl = block && (node.attrs?.dir === 'rtl' || (node.attrs?.dir !== 'ltr' && exportPageRtl));
  const within = node.type === 'columns' && Number(node.attrs?.count) > 1 ? columnsDescriptor(node)
    : /^(tableCell|tableHeader|textBox)$/.test(node.type ?? '') ? null : cols;
  const content = node.content.map((child) => {
    const several = !!within && (child.type === 'image' || child.type === 'textBox') && !!child.attrs?.wrap && child.attrs.wrap !== 'inline' && !child.attrs.anchorPage && child.attrs.wrapFromCarrier !== true;
    const inColumn = several && xInColumn(child.attrs), c = several ? { ...child, attrs: { ...child.attrs, xRel: inColumn ? 'paragraph' : 'page-content' } } : child;
    const columnCm = inColumn ? (textCm - within!.gapCm * (within!.count - 1)) / within!.count : textCm;
    const a = c.attrs;
    if (!rtl || (c.type !== 'image' && c.type !== 'textBox') || typeof a?.wrapOffset !== 'number' || !a.wrap || a.wrap === 'inline'
      || a.wrapFromCarrier === true || a.anchorPage) return startRelativeFrames(c, textCm, within);
    const w = c.type === 'textBox' ? shapeWidthPx(a) : typeof a.width === 'number' ? a.width : 0;
    return startRelativeFrames({ ...c, attrs: { ...a, wrapOffset: columnCm - a.wrapOffset - (w * 2.54) / 96 } }, textCm, within);
  });
  return { ...node, content };
}

// A box recorded whole is one change, so its text does not name it again: LibreOffice loses the
// text of a struck box whose text is struck in it too (probed). Another change in it stays.
function recordedWhole(node: TiptapNode, whole: string[] = []): TiptapNode {
  const key = (m: { type: string; attrs?: Record<string, unknown> }) => `${m.type} ${m.attrs?.id}`;
  const isRevision = (m: { type: string }) => m.type === 'insertion' || m.type === 'deletion';
  const marks = whole.length ? node.marks?.filter((m) => !isRevision(m) || !whole.includes(key(m))) : node.marks;
  const inside = node.type === 'textBox' ? [...whole, ...(marks ?? []).filter(isRevision).map(key)] : whole;
  if (!node.content && marks === node.marks) return node;
  return { ...node, marks: marks?.length ? marks : undefined, content: node.content?.map((n) => recordedWhole(n, inside)) };
}

// A group (frameGroup.ts) goes out as its members, each placed in the group's space, between
// GRP marks and before a clear picture placed as the group: applyGroups makes that picture's
// frame the draw:g round them, as ODF has no group transform and LibreOffice reads each
// member's own svg:x/y. U+E045.
const GRP = '\uE045';
function replaceGroups(node: TiptapNode, count = { n: 0 }): TiptapNode {
  if (!node.content?.length) return node;
  const content: TiptapNode[] = [];
  for (const child of node.content) {
    if (child.type !== 'frameGroup') { content.push(replaceGroups(child, count)); continue; }
    const a = child.attrs ?? {};
    const out = !!a.wrap && a.wrap !== 'inline' || typeof a.anchorPage === 'number';
    const at = (k: string) => (out && !a.wrapAlign && typeof a[k] === 'number' ? a[k] as number : 0);
    const i = count.n++;
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    // A recorded group is one change: its members and marks stand in the region of the group.
    const recorded = (child.marks ?? []).filter((m) => m.type === 'insertion' || m.type === 'deletion');
    const inRegion = (n: TiptapNode): TiptapNode => {
      const own = (n.marks ?? []).filter((m) => m.type !== 'insertion' && m.type !== 'deletion');
      return { ...n, marks: own.length || recorded.length ? [...own, ...recorded] : undefined };
    };
    const members = (child.content ?? []).map((m) => {
      const ma = { ...m.attrs };
      for (const k of FRAME_PLACEMENT) delete ma[k];
      return replaceGroups({ ...inRegion(m), attrs: { ...ma, wrap: 'through',
        wrapOffset: r3(at('wrapOffset') + (typeof m.attrs?.wrapOffset === 'number' ? m.attrs.wrapOffset : 0)),
        wrapOffsetY: r3(at('wrapOffsetY') + (typeof m.attrs?.wrapOffsetY === 'number' ? m.attrs.wrapOffsetY : 0)),
        wrapFromPage: a.wrapFromPage === true, wrapFromBody: a.wrapFromBody === true,
        ...(m.type === 'image' && typeof a.anchorPage === 'number' ? { anchorPage: a.anchorPage } : {}) } }, count);
    });
    const edge = (at: 'S' | 'E') => inRegion({ type: 'text', text: `${GRP}${at}${i}${GRP}` });
    content.push(edge('S'), ...members, edge('E'),
      { type: 'image', attrs: { ...a, src: CLEAR_PICTURE }, ...(child.marks?.length ? { marks: child.marks } : {}) });
  }
  return { ...node, content };
}

// A group's members take its anchor, so their own outermost elements name none, and lose
// the span a run's formatting put round them; a frame anchored inside a member's text keeps its own.
function unanchored(xml: string): string {
  const open: boolean[] = [];
  const depth = () => open.filter(Boolean).length;
  return xml.replace(/<(\/?)([\w:-]+)([^>]*?)(\/?)>/g, (tag, close: string, name: string, _attrs: string, self: string) => {
    if (close) return open.pop() === false ? '' : tag;
    const top = depth() === 0;
    if (top && name === 'text:span' && !self) { open.push(false); return ''; }
    const out = top ? tag.replace(/ text:anchor-type="[^"]*"/, '') : tag;
    if (!self) open.push(true);
    return out;
  });
}

// The draw:style-name of each outermost element of a group's members.
function topLevelStyleNames(xml: string): string[] {
  const names: string[] = [];
  let depth = 0;
  for (const m of xml.matchAll(/<(\/?)([\w:-]+)([^>]*?)(\/?)>/g)) {
    if (m[1]) { depth--; continue; }
    const name = depth === 0 ? / draw:style-name="([^"]*)"/.exec(m[3])?.[1] : undefined;
    if (name) names.push(name);
    if (!m[4]) depth++;
  }
  return names;
}

// Each group's members between their marks, wrapped in a draw:g that takes the anchor, style
// and stacking of the clear picture after them, which goes with its file.
function applyGroups(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  let content = strFromU8(contentBytes);
  if (!content.includes(GRP)) return odtBytes;
  // A cell run's forced size wraps each mark in a span: the draw:g would open inside one.
  content = content.replace(new RegExp(`<text:span\\b[^>]*>(${GRP}[SE]\\d+${GRP})</text:span>`, 'g'), '$1');
  const gone: string[] = [];
  const inLine: string[] = [];
  const re = new RegExp(`${GRP}S(\\d+)${GRP}([\\s\\S]*?)${GRP}E\\1${GRP}((?:<[^>]*>)*?)(<draw:frame\\b[^>]*>)([\\s\\S]*?)</draw:frame>`, 'g');
  content = content.replace(re, (_m, i: string, members: string, between: string, frame: string, inner: string) => {
    const keep = (name: string) => { const m = new RegExp(` ${name}="[^"]*"`).exec(frame); return m ? m[0] : ''; };
    const pic = /xlink:href="([^"]*)"/.exec(inner)?.[1];
    if (pic) gone.push(pic);
    // In the line the group is one character: a member placed against the paragraph
    // pulls it below the baseline (probed), so its members' styles name no vertical place.
    if (keep('text:anchor-type').includes('"as-char"')) inLine.push(...topLevelStyleNames(members));
    return `${between}<draw:g draw:name="Group${Number(i) + 1}"${keep('draw:style-name')}${keep('text:anchor-type')}${keep('text:anchor-page-number')}${keep('draw:z-index')}>${unanchored(members)}</draw:g>`;
  });
  for (const name of inLine) {
    content = content.replace(new RegExp(`<style:style style:name="${name}"[^>]*>[\\s\\S]*?</style:style>`),
      (st) => st.replace(/ style:vertical-(?:pos|rel)="[^"]*"/g, ''));
  }
  files['content.xml'] = strToU8(content);
  for (const path of gone) delete files[path];
  const manifest = files['META-INF/manifest.xml'];
  if (manifest && gone.length) {
    files['META-INF/manifest.xml'] = strToU8(strFromU8(manifest).replace(/<manifest:file-entry\b[^>]*manifest:full-path="([^"]*)"[^>]*\/>/g, (m, path: string) => (gone.includes(path) ? '' : m)));
  }
  return rezipOdt(files);
}

// Gives each frame out of the line a stacking number of its own, by rank and then in document
// order: the import reads a paragraph's wrapped frames first, so equal numbers would swap them.
// What a group, a text box or a shape holds keeps its own, which count within it.
function applyFrameOrder(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const content = files['content.xml'] && strFromU8(files['content.xml']);
  if (!content) return odtBytes;
  const parts = content.split(/(<\/?draw:[\w-]+\b[^>]*>)/);
  const frames: { i: number; rank: number }[] = [];
  let depth = 0;
  parts.forEach((tag, i) => {
    if (i % 2 === 0) return;
    if (/^<\/draw:(g|text-box|custom-shape)>/.test(tag)) depth--;
    const z = / draw:z-index="(\d+)"/.exec(tag);
    if (z && !depth && !tag.includes(' text:anchor-type="as-char"')) frames.push({ i, rank: Number(z[1]) });
    if (/^<draw:(g|text-box|custom-shape)[\s>]/.test(tag) && !tag.endsWith('/>')) depth++;
  });
  if (frames.length < 2) return odtBytes;
  frames.sort((a, b) => a.rank - b.rank || a.i - b.i).forEach((f, n) => {
    parts[f.i] = parts[f.i].replace(/ draw:z-index="\d+"/, ` draw:z-index="${n}"`);
  });
  files['content.xml'] = strToU8(parts.join(''));
  return rezipOdt(files);
}

function replaceTextBoxes(doc: TiptapNode, boxes: TextBoxExport[]): TiptapNode {
  const staged: TiptapNode[] = [];
  const walk = (node: TiptapNode, within = false): TiptapNode => {
    if (!node.content?.length) return node;
    const inCell = framesInCell(node, within);
    const content: TiptapNode[] = [];
    for (const child of node.content) {
      if (child.type === 'textBox') {
        const i = boxes.length;
        const desc = { ...textBoxDescriptor(child), inCell };
        boxes.push(desc);
        const shape = !desc.isFrame;
        // A recorded change, a comment and a bookmark wrap the frame, as they do a picture.
        const kept = child.marks?.filter((m) => FRAME_MARKS.has(m.type));
        content.push({ type: 'text', text: `${TBX}P${i}${TBX}`, ...(kept?.length ? { marks: kept } : {}) });
        // A box inside this one (in a table it holds) stages its region first, so no two nest.
        const inner = (child.content ?? []).map(b => shape ? stampLang(walk(b)) : walk(b));
        staged.push({ type: 'paragraph', content: [{ type: 'text', text: `${TBX}S${i}${TBX}` }] });
        staged.push(...inner);
        staged.push({ type: 'paragraph', content: [{ type: 'text', text: `${TBX}E${i}${TBX}` }] });
        continue;
      }
      content.push(walk(child, inCell));
    }
    return { ...node, content };
  };
  const out = walk(doc);
  if (!staged.length) return out;
  // Ahead of the note section, which is the document's last block or nowhere.
  const body = out.content ?? [];
  const cut = body.length && body[body.length - 1].type === 'noteSection' ? body.length - 1 : body.length;
  return { ...out, content: [...body.slice(0, cut), ...staged, ...body.slice(cut)] };
}

// odf-kit's cell builder holds no table, so a nested one is staged at top level like a
// text box. It keeps the width of the cell it sits in (odtWidthCm), which its column
// widths and margins are measured against.
function replaceNestedTables(doc: TiptapNode, contentWidthCm: number): TiptapNode {
  const staged: TiptapNode[] = [];
  let count = 0;
  const marker = (text: string): TiptapNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const table = (node: TiptapNode, widthCm: number): TiptapNode => {
    const props = tablePropsOf(node, widthCm);
    const inner = widthCm - (props ? props.ml + props.mr : 0);
    const firstRow = (node.content ?? []).find(r => r.type === 'tableRow');
    const spans = (firstRow?.content ?? []).map(c => (c.attrs?.colspan as number) || 1);
    const gridCols = Math.max(1, spans.reduce((a, b) => a + b, 0));
    const colsCm = tableColumnWidthsCm(node, inner)?.map(parseFloat);
    const tablePad = parseCellPadding(node.attrs?.cellPadding) ?? DEFAULT_CELL_PADDING;
    const rows = (node.content ?? []).map(row => ({ ...row, content: (row.content ?? []).map(cell => {
      // A cell's colwidth weights its own columns; their share of the first row's is its width.
      const colspan = (cell.attrs?.colspan as number) || 1;
      const cw = cell.attrs?.colwidth as (number | null)[] | null | undefined;
      const firstCw = (firstRow?.content ?? []).flatMap(c => (c.attrs?.colwidth as (number | null)[] | null) ?? []);
      const share = colsCm && cw?.length === colspan && cw.every(w => w) && firstCw.length === gridCols && firstCw.every(w => w)
        ? cw.reduce<number>((a, b) => a + (b ?? 0), 0) / firstCw.reduce<number>((a, b) => a + (b ?? 0), 0)
        : colspan / gridCols;
      const pad = parseCellPadding(cell.attrs?.cellPadding) ?? tablePad;
      const cellCm = Math.max(0.5, inner * share - pad[1] - pad[3]);
      return { ...cell, content: (cell.content ?? []).map(child => {
        if (child.type !== 'table') return walk(child, cellCm);
        const i = count++;
        const nested = table(child, cellCm);
        const { breakBefore: _b, sectionIndex: _s, ...attrs } = nested.attrs ?? {};
        staged.push(marker(`${NTB}S${i}${NTB}`), { ...nested, attrs: { ...attrs, odtWidthCm: cellCm } }, marker(`${NTB}E${i}${NTB}`));
        return marker(`${NTB}P${i}${NTB}`);
      }) };
    }) }));
    return { ...node, content: rows };
  };
  // A table beside text in a box measures against the box's text width; a box of one
  // table alone is a floating frame the table fills.
  const inBox = (node: TiptapNode): TiptapNode => {
    const widthCm = boxTextWidthCm(node.attrs);
    return { ...node, content: (node.content ?? []).map(c => {
      if (c.type !== 'table') return walk(c, widthCm);
      const t = table(c, widthCm);
      return { ...t, attrs: { ...t.attrs, odtWidthCm: widthCm } };
    }) };
  };
  // A table in a columns section fills one column.
  const inColumns = (node: TiptapNode, pageCm: number): TiptapNode => {
    const { count, gapCm } = columnsDescriptor(node);
    const widthCm = (pageCm - gapCm * (count - 1)) / count;
    return { ...node, content: (node.content ?? []).map(c => {
      if (c.type !== 'table') return walk(c, widthCm);
      const t = table(c, widthCm);
      return { ...t, attrs: { ...t.attrs, odtWidthCm: widthCm } };
    }) };
  };
  const walk = (node: TiptapNode, widthCm: number): TiptapNode =>
    node.type === 'table' ? table(node, widthCm)
      : node.type === 'textBox' && (node.content ?? []).some(c => c.type !== 'table') ? inBox(node)
        : node.type === 'columns' ? inColumns(node, widthCm)
          : node.content?.length ? { ...node, content: node.content.map(c => walk(c, widthCm)) } : node;
  const out = walk(doc, contentWidthCm);
  if (!staged.length) return out;
  const body = out.content ?? [];
  const cut = body.length && body[body.length - 1].type === 'noteSection' ? body.length - 1 : body.length;
  return { ...out, content: [...body.slice(0, cut), ...staged, ...body.slice(cut)] };
}

// Cut each staged nested table out and set it where its marker paragraph stands; a
// table nested deeper sits inside another staged one, so the markers resolve in rounds.
function applyNestedTables(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  let content = strFromU8(contentBytes);
  if (!content.includes(NTB)) return odtBytes;
  const inners = new Map<string, string>();
  content = content.replace(
    new RegExp(`<text:p\\b[^>]*>${NTB}S(\\d+)${NTB}</text:p>([\\s\\S]*?)<text:p\\b[^>]*>${NTB}E\\1${NTB}</text:p>`, 'g'),
    (_m, i: string, inner: string) => { inners.set(i, inner); return ''; },
  );
  const marker = new RegExp(`<text:p\\b[^>]*>\\s*(?:<text:span\\b[^>]*>)?${NTB}P(\\d+)${NTB}(?:</text:span>)?\\s*</text:p>`, 'g');
  for (let round = 0; round <= inners.size && content.includes(NTB); round++) {
    content = content.replace(marker, (_m, i: string) => inners.get(i) ?? '');
  }
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// One footnote/endnote, collected by replaceNotes and emitted by applyNotes.
// `styleNames` and `own` (its own paragraph properties) hold one entry per paragraph of the note.
type NoteExport = { id: string; kind: 'footnote' | 'endnote'; citation: string; label: string | null; styleNames: (string | null)[]; own: Record<string, unknown>[] };

const noteStyleOf = (note: NoteExport, p: number): string => note.styleNames[p] ?? (note.kind === 'endnote' ? 'Endnote' : 'Footnote');

// Anchors become an FNT A{i} sentinel run in the running text; the note section is
// dissolved and each note paragraph re-emitted as its own top-level paragraph opening
// with an FNT B{i} sentinel (FNT C{i} for a note's later paragraphs). Hoisted like a text
// box, so the note text rides every existing pass — marks, character styles, links,
// bookmarks, fields and formulas all included.
function replaceNotes(doc: TiptapNode, notes: NoteExport[]): TiptapNode {
  const bodies = new Map<string, { paragraphs: TiptapNode[][]; label: string | null; styleNames: (string | null)[]; own: Record<string, unknown>[] }>();
  const body: TiptapNode[] = [];
  for (const child of doc.content ?? []) {
    if (child.type !== 'noteSection') { body.push(child); continue; }
    for (const note of child.content ?? []) {
      const a = note.attrs ?? {};
      const id = String(a.id ?? '');
      const styleName = typeof a.styleName === 'string' && a.styleName ? a.styleName : null;
      const para = styleName ? resolveStyle(exportSheet, styleName).para : null;
      const own = { ...noteParaAttrs(a), ...drawnNoteHang(a, para) };
      const known = bodies.get(id);
      if (known) {
        known.paragraphs.push(note.content ?? []);
        known.styleNames.push(styleName);
        known.own.push(own);
      } else {
        bodies.set(id, {
          paragraphs: [note.content ?? []],
          label: typeof a.label === 'string' && a.label ? a.label : null,
          styleNames: [styleName],
          own: [own],
        });
      }
    }
  }

  // Anchor order is the numbering order, so it is also the index order.
  const order: string[] = [];
  const swapRefs = (node: TiptapNode): TiptapNode => {
    if (!node.content?.length) return node;
    return {
      ...node,
      content: node.content.map((child) => {
        if (child.type !== 'noteRef') return swapRefs(child);
        const a = child.attrs ?? {};
        const id = String(a.id ?? '');
        const i = notes.length;
        order.push(id);
        notes.push({
          id,
          kind: a.kind === 'endnote' ? 'endnote' : 'footnote',
          citation: String(a.text ?? ''),
          label: bodies.get(id)?.label ?? null,
          styleNames: bodies.get(id)?.styleNames ?? [null],
          own: bodies.get(id)?.own ?? [{}],
        });
        return { type: 'text', text: `${FNT}A${i}${FNT}`, ...(child.marks?.length ? { marks: child.marks } : {}) };
      }),
    };
  };

  const hoisted = body.map(swapRefs);
  order.forEach((id, i) => {
    (bodies.get(id)?.paragraphs ?? [[]]).forEach((content, p) => hoisted.push({
      type: 'paragraph',
      // Its own properties make an automatic style over the note's, which applyNotes keeps.
      // `noteStyle` alone tells the passes which style's size and font the text stands on.
      attrs: { noteStyle: noteStyleOf(notes[i], p), ...(Object.keys(notes[i].own[p] ?? {}).length ? { ...notes[i].own[p], styleName: noteStyleOf(notes[i], p) } : {}) },
      content: [{ type: 'text', text: `${FNT}${p ? 'C' : 'B'}${i}${FNT}` }, ...content],
    }));
  });
  return { ...doc, content: hoisted };
}

// A multi-column section's geometry, collected by replaceColumns.
type ColumnsExport = { count: number; gapCm: number; separator: boolean; widths: string | null; own?: OwnColumns | null };
/** Unequal columns in twips, `rest` being what they leave of the text width. */
type OwnColumns = ColumnWidths & { rest: number };

function withOwnWidths(cols: ColumnsExport, textCm: number): ColumnsExport {
  const own = columnWidthsFor(cols.widths, cols.count, cols.gapCm, textCm);
  const used = own ? [...own.widths, ...own.gaps].reduce((a, b) => a + b, 0) : 0;
  const rest = Math.round(cmToTwips(textCm)) - used;
  // What a rounded page size leaves over is no rest of the file's.
  return { ...cols, own: own && { ...own, rest: rest > TEXT_TOLERANCE_TWIPS ? rest : 0 } };
}

function columnsDescriptor(node: TiptapNode): ColumnsExport {
  const a = node.attrs ?? {};
  const count = typeof a.count === 'number' ? clampColumnCount(a.count) : 2;
  const gapRaw = typeof a.gapCm === 'number' && Number.isFinite(a.gapCm) ? a.gapCm : 0.5;
  const clamped = Math.min(5, Math.max(0, gapRaw));
  return { count, gapCm: Math.round(clamped * 1000) / 1000, separator: a.separator === true, widths: columnWidthsAttr(a.widths) };
}

// Re-merge the blocks columnsFlow split at a page boundary (the second part carries the
// layout-internal joinPrev attr, a list's at each level cut) — the file must hold ONE of each.
// Also used by the DOCX exporter.
export function mergeJoinedParagraphsJson(blocks: TiptapNode[]): TiptapNode[] {
  const out: TiptapNode[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (b.attrs?.joinPrev && prev?.type === b.type) {
      const [kids, rest] = [prev.content ?? [], b.content ?? []];
      const seam = rest[0]?.attrs?.joinPrev ? mergeJoinedParagraphsJson([...kids.slice(-1), rest[0]]) : null;
      out[out.length - 1] = { ...prev, content: seam ? [...kids.slice(0, -1), ...seam, ...rest.slice(1)] : [...kids, ...rest] };
    } else {
      out.push(b);
    }
  }
  return out;
}

// The document with each section cut through a block at a page end whole again, before any
// step reads its lists and numbers. Also used by the DOCX exporter.
export function joinCutSections(doc: TiptapNode): TiptapNode {
  const out: TiptapNode[] = [];
  for (const b of doc.content ?? []) {
    const prev = out[out.length - 1], next = b.content?.[0];
    if (b.type === 'columns' && prev?.type === 'columns' && next?.attrs?.joinPrev && prev.content?.at(-1)?.type === next.type
      && sameColumns(columnsDescriptor(prev), columnsDescriptor(b))) {
      out[out.length - 1] = { ...prev, content: mergeJoinedParagraphsJson([...prev.content!, ...b.content!]) };
    } else out.push(b);
  }
  return out.length === (doc.content?.length ?? 0) ? doc : { ...doc, content: out };
}

// Swap each top-level columns section for marker paragraphs (same mechanism as
// replaceTextBoxes). Adjacent equal-attr fragments are a columnsFlow.ts page-split
// chain — one section, so they coalesce here.
function replaceColumns(doc: TiptapNode, cols: ColumnsExport[], textCm: (section: number) => number): TiptapNode {
  if (!doc.content?.length) return doc;
  const content: TiptapNode[] = [];
  const children = doc.content;
  let section = 0;
  for (let c = 0; c < children.length; c++) {
    const child = children[c];
    if (opensSectionJson(child)) section++;
    if (child.type === 'columns') {
      const i = cols.length;
      const desc = withOwnWidths(columnsDescriptor(child), textCm(section));
      cols.push(desc);
      const inner: TiptapNode[] = [...(child.content ?? [])];
      while (c + 1 < children.length && children[c + 1].type === 'columns') {
        const next = columnsDescriptor(children[c + 1]);
        if (!sameColumns(next, desc) || opensSectionJson(children[c + 1])) break;
        inner.push(...(children[c + 1].content ?? []));
        c++;
      }
      content.push({ type: 'paragraph', content: [{ type: 'text', text: `${COL}S${i}${COL}` }] });
      content.push(...mergeJoinedParagraphsJson(inner).map(withBreakSentinel));
      content.push({ type: 'paragraph', content: [{ type: 'text', text: `${COL}E${i}${COL}` }] });
      continue;
    }
    content.push(child);
  }
  return { ...doc, content };
}

// Bracket each run of top-level blocks linked to one source (utils/linkedSections.ts).
function replaceLinkedSections(doc: TiptapNode, hrefs: string[]): TiptapNode {
  const blocks = doc.content ?? [];
  const runs = linkedRuns(blocks);
  if (!runs.length) return doc;
  const content: TiptapNode[] = [];
  let at = 0;
  for (const run of runs) {
    const i = hrefs.push(run.href) - 1;
    content.push(...blocks.slice(at, run.start), { type: 'paragraph', content: [{ type: 'text', text: `${LNK}S${i}${LNK}` }] },
      ...blocks.slice(run.start, run.end), { type: 'paragraph', content: [{ type: 'text', text: `${LNK}E${i}${LNK}` }] });
    at = run.end;
  }
  return { ...doc, content: [...content, ...blocks.slice(at)] };
}

// The marker pairs become <text:section>s whose source LibreOffice reloads on request;
// the text inside is the cached copy every reader shows.
function applyLinkedSections(odtBytes: Uint8Array, hrefs: string[]): Uint8Array {
  if (!hrefs.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const content = strFromU8(files['content.xml']).replace(
    new RegExp(`<text:p\\b[^>]*>${LNK}S(\\d+)${LNK}</text:p>([\\s\\S]*?)<text:p\\b[^>]*>${LNK}E\\1${LNK}</text:p>`, 'g'),
    (_m, idx: string, inner: string) => `<text:section text:name="Link${Number(idx) + 1}"><text:section-source xlink:type="simple" xlink:href="${escapeXml(odfLinkHref(hrefs[Number(idx)] ?? ''))}"/>${inner}</text:section>`,
  );
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Bracket the blocks of every section that flows on (flowSections.ts), in parts that
// no linked section's edge falls inside, so the two always nest.
function replaceFlowSections(doc: TiptapNode, flows: (FlowSection | null)[]): TiptapNode {
  if (!flows.some(Boolean)) return doc;
  const content: TiptapNode[] = [];
  const mark = (kind: string, i: number): TiptapNode => ({ type: 'paragraph', content: [{ type: 'text', text: `${FLW}${kind}${i}${FLW}` }] });
  let section = 0, open = -1;
  const close = () => { if (open >= 0) content.push(mark('E', open)); open = -1; };
  for (const node of doc.content ?? []) {
    const opens = opensSectionJson(node);
    const outside = node.type === 'noteSection' || node.content?.[0]?.text?.startsWith(LNK);
    if (opens) section++;
    if (opens || outside) close();
    if (open < 0 && !outside && flows[section]) content.push(mark('S', open = section));
    content.push(node);
  }
  close();
  return { ...doc, content };
}

// The marker pairs become <text:section>s: a master page would begin a page there. The side
// margins are the difference to the page's (negative = wider, which LibreOffice draws and
// keeps); what a section cannot hold rides as edentext: values. The import knows the name.
function applyFlowSections(odtBytes: Uint8Array, flows: (FlowSection | null)[]): Uint8Array {
  if (!flows.some(Boolean)) return odtBytes;
  const files = unzipSync(odtBytes);
  const parts = new Map<string, number>();
  let content = strFromU8(files['content.xml']).replace(
    new RegExp(`<text:p\\b[^>]*>${FLW}S(\\d+)${FLW}</text:p>([\\s\\S]*?)<text:p\\b[^>]*>${FLW}E\\1${FLW}</text:p>`, 'g'),
    (_m, idx: string, inner: string) => {
      const part = (parts.get(idx) ?? 0) + 1, n = Number(idx) + 1;
      parts.set(idx, part);
      return `<text:section text:style-name="FlowSec${n}" text:name="${FLOW_SECTION_NAME}${n}${part > 1 ? `-${part}` : ''}">${inner}</text:section>`;
    },
  );
  content = injectAutomaticStyles(content, flows.map((f, i) => {
    if (!f) return '';
    const own = { 'margin-top': f.top, 'margin-bottom': f.bottom, 'header-distance': f.distances?.header, 'footer-distance': f.distances?.footer };
    const extra = Object.entries(own).map(([k, v]) => (v == null ? '' : ` edentext:${k}="${v}cm"`)).join('');
    return `<style:style style:name="FlowSec${i + 1}" style:family="section"><style:section-properties fo:margin-left="${f.left}cm" fo:margin-right="${f.right}cm"${extra} style:editable="false"/></style:style>`;
  }).join(''));
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// One generated table of contents, collected by replaceTableOfContents and emitted by
// applyToc. Entries are the cached heading→page rows (the node view keeps them current).
type TocEntry = { text: string; level: number; page: PagePrint; pages?: PagePrint[]; see?: string; anchor?: string };
type TocExport = { kind: IndexKind; dir?: 'ltr' | 'rtl'; entries: TocEntry[]; title: string | null; titleStyle: string | null; maxLevel: number; depth: number; outline: boolean; bare: boolean; marks: boolean; switches: string; leader: string | null; tabAt: (level: number) => number | null; pageNumbers: boolean; pageless: number[]; levelLeaders: (string | null)[] | null; numberless: number[]; levelStyles: (string | null)[] | null; levelFormats: ReturnType<typeof levelFormats>; citationStyle: CitationStyle; citeBrackets: CiteBrackets | null; columns: ColumnsExport | null; seqCategory: string | null; seqName: string | null; sourceStyles: { style: string; level: number }[]; links: boolean };

const hasOutlineOnly = (node: TiptapNode): boolean =>
  (node.type === 'heading' && outlineOnly(node.attrs)) || !!node.content?.some(hasOutlineOnly);

// Swap each top-level tableOfContents node for a marker paragraph carrying the TOC
// sentinel and collect its cached entries. Top-level only (like replacePageBreaks): a
// sentinel in a cell/list paragraph would corrupt the SEG-based cell rebuild.
function replaceTableOfContents(doc: TiptapNode, tocs: TocExport[], textCm: (section: number) => number): TiptapNode {
  if (!doc.content?.length) return doc;
  const content: TiptapNode[] = [];
  let section = 0;
  for (const child of doc.content) {
    if (opensSectionJson(child)) section++;
    if (child.type === 'tableOfContents') {
      const raw = Array.isArray(child.attrs?.entries) ? (child.attrs!.entries as TocEntry[]) : [];
      const entries = raw
        .filter(e => e && typeof e.text === 'string')
        .map(e => ({
          text: String(e.text),
          level: Math.min(MAX_HEADING_LEVEL, Math.max(1, Number(e.level) || 1)),
          page: pagePrint(e.page),
          // An alphabetical row lists every page its term appears on.
          // An empty list is a term heading its subentries, with no page of its own.
          ...(Array.isArray(e.pages) ? { pages: e.pages.map(pagePrint) } : {}),
          ...(typeof e.see === 'string' && e.see ? { see: e.see } : {}),
          ...(e.anchor ? { anchor: e.anchor } : {}),
        }));
      const rawTitle = child.attrs?.title;
      const range = tocRange(child.attrs);
      const styles = tocSourceStyles(child.attrs?.sourceStyles);
      // Headings by their style alone, or not from the first level on: the styles say so, the
      // outline level of an index taking every heading down to it.
      const byStyle = range.to > 0 && (range.from > 1 || (child.attrs?.outline === false && hasOutlineOnly(doc)));
      const headingStyles = byStyle ? HEADING_LEVELS.filter((l) => l >= range.from && l <= range.to)
        .map((level) => ({ style: `Heading ${level}`, level })).filter((h) => !styles.some((s) => s.style === h.style)) : [];
      tocs.push({
        kind: indexKindOf(child.attrs?.index),
        dir: child.attrs?.dir as TocExport['dir'],
        entries,
        title: typeof rawTitle === 'string' ? rawTitle : null,
        maxLevel: range.to || range.depth,
        depth: range.depth,
        outline: range.to > 0 && !byStyle,
        bare: listsBareCaptions(child.attrs),
        marks: !!tocMarkFilter(child.attrs),
        switches: String(child.attrs?.fieldSwitches ?? '').replace(/\\a(?: |$)/, '').trim(),
        // A node carrying no leader has the attr's own default; `null` is an index that
        // deliberately has none (tableOfContents.ts).
        leader: normalizeLeader('leader' in (child.attrs ?? {}) ? child.attrs!.leader : '.'),
        tabAt: (level) => tabOfLevel(child.attrs ?? {}, level),
        pageNumbers: child.attrs?.pageNumbers !== false,
        pageless: indexKindOf(child.attrs?.index) === 'toc' ? pagelessLevels(child.attrs?.pagelessLevels) ?? [] : [],
        levelLeaders: indexKindOf(child.attrs?.index) === 'toc' ? levelLeaders(child.attrs?.levelLeaders) : null,
        numberless: indexKindOf(child.attrs?.index) === 'toc' ? pagelessLevels(child.attrs?.numberlessLevels) ?? [] : [],
        titleStyle: typeof child.attrs?.titleStyle === 'string' && child.attrs.titleStyle ? child.attrs.titleStyle : null,
        levelStyles: Array.isArray(child.attrs?.levelStyles) ? (child.attrs!.levelStyles as (string | null)[]) : null,
        levelFormats: levelFormats(child.attrs?.levelFormats),
        citationStyle: isCitationStyle(child.attrs?.citationStyle) ? child.attrs!.citationStyle : 'key',
        citeBrackets: child.attrs?.citeBrackets && typeof child.attrs.citeBrackets === 'object' ? child.attrs.citeBrackets as CiteBrackets : null,
        seqCategory: typeof child.attrs?.seqCategory === 'string' && child.attrs.seqCategory ? child.attrs.seqCategory : null,
        seqName: typeof child.attrs?.seqName === 'string' ? child.attrs.seqName : null,
        sourceStyles: [...headingStyles, ...styles],
        links: child.attrs?.links !== false,
        columns: Number(child.attrs?.columns) > 1
          ? withOwnWidths({ count: Math.min(3, Number(child.attrs!.columns)), gapCm: Number(child.attrs?.columnGapCm) || INDEX_COLUMN_GAP_CM, separator: false, widths: columnWidthsAttr(child.attrs?.columnWidths) }, textCm(section))
          : null,
      });
      // The flow attrs ride the marker paragraph so replacePageBreaks and
      // replaceSectionBreaks reach them; applyToc moves what they wrote into the index.
      const flow = child.attrs?.breakBefore === 'page' || child.attrs?.sectionBreak === true
        ? { attrs: { breakBefore: child.attrs?.breakBefore, sectionBreak: child.attrs?.sectionBreak } }
        : {};
      content.push({ type: 'paragraph', ...flow, content: [{ type: 'text', text: `${TOC_SENT}${tocs.length - 1}${TOC_SENT}` }] });
      continue;
    }
    content.push(child);
  }
  return { ...doc, content };
}

function unescapeXml(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|apos);/g, (_m, e: string) =>
    ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]!);
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Mirror odf-kit's normalizeLineHeight (content.js): a number is a multiplier
// (1.5 → "150%"); a string with a unit passes through ("18pt" → "18pt").
// A proportional spacing is a bare factor, as a number or as the string a style holds.
function normalizeLineHeight(lh: number | string): string {
  const n = typeof lh === 'number' ? lh : Number(lh);
  return Number.isFinite(n) ? `${Math.round(n * 100)}%` : String(lh);
}

// Paragraph property overrides for the exported .odt, for both list-item and
// table-cell paragraphs (odf-kit's List/TableBuilder support no per-paragraph
// alignment/spacing/line-height), injected as automatic styles in post-processing.
type ParaStyle = {
  // The named style a list item's or a cell's block has, under what it adds to it.
  named?: string;
  align: AlignValue | null;
  spaceBefore: number | null;
  spaceAfter: number | null;
  lineHeight: number | string | null;
  // Paragraph background ("colored field") + per-side border ("rule line"). The border
  // attr value ('<W>pt <line> #RRGGBB') is already a valid ODF fo:border value.
  background: string | null;
  borderTop: string | null;
  borderRight: string | null;
  borderBottom: string | null;
  borderLeft: string | null;
  // pt between the text and its rules, on the ruled sides (fo:padding-*).
  borderPadding: number | string | null;
  borderJoin: boolean | null; // style:join-border="false" (paragraphBox.ts)
  // The block's own base direction (textDirection.ts); null inherits the page's.
  dir: 'ltr' | 'rtl' | null;
  // Left/first-line/right indents in cm — cell blocks only: a list item's indent
  // lives in its list style, and the importer skips paraProps indents there.
  indent: number | null;
  indentFirst: number | null;
  // Left, right and first-line indents in characters (loext:margin-* / loext:text-indent in
  // `ic`); each excludes its cm twin.
  indentChars: number | null;
  indentRightChars: number | null;
  indentFirstChars: number | null;
  indentRight: number | null;
  // A page break before the item — list paragraphs only; LibreOffice ignores one in a cell.
  breakBefore: boolean | 'column';
  // Keep with next, where the block says so itself.
  keepNext: boolean | null;
  // The paragraph mark's font, in the FSZ payload's form.
  font: string | null;
  // The block's language tags; ODF keeps them in the text properties, not the paragraph ones.
  lang: string | null;
  langAsian: string | null;
  // Off the page's line grid (style:snap-to-layout-grid="false").
  noSnap: boolean;
  // No space between paragraphs of its style; a cell's own paragraph states none.
  contextual: boolean | null;
  noHyphen: boolean;
  widow: boolean | null;
  keepLines: boolean | null;
  // The block's tab stops, in the attr's form; they are a child of the paragraph properties.
  tabStops: string | null;
  // Its drop cap in the box spec's form (dropCapSpec), another child element.
  dropCap: string | null;
};

// A list item's blocks, its first included: each one's own style, its heading level, and
// whether a nested list comes before it.
type ListItemExtra = { style: ParaStyle; level: number | null; afterList?: boolean };

function paraStyleIsEmpty(s: ParaStyle): boolean {
  return !s.named && noParaProps(s);
}

const parentStyleOf = (s: ParaStyle, parent: string) => (s.named ? odfStyleName(s.named) : parent);

function noParaProps(s: ParaStyle): boolean {
  return s.align === null && s.spaceBefore === null && s.spaceAfter === null && s.lineHeight === null
    && s.background === null && s.borderTop === null && s.borderRight === null
    && s.borderBottom === null && s.borderLeft === null && s.dir === null
    && s.indent === null && s.indentFirst === null && s.indentFirstChars === null && s.indentChars === null && s.indentRightChars === null && s.indentRight === null && !s.breakBefore && s.keepNext === null && s.font === null
    && s.lang === null && s.langAsian === null && !s.noSnap && !s.noHyphen && s.contextual === null && s.widow === null && s.keepLines === null && s.tabStops === null && s.dropCap === null;
}

// What a minted style is deduped on — every emitted property, the language included.
function paraStyleKey(style: ParaStyle): string {
  return `${paraStyleProps(style).join('|')}|${style.lang ?? ''}|${style.langAsian ?? ''}|${style.tabStops ?? ''}|${style.font ?? ''}|${style.dropCap ?? ''}|${style.noHyphen}`;
}

// A minted paragraph override as one style element.
function tabStopXml(s: TabStop): string {
  const leader = normalizeLeader(s.leader);
  return `<style:tab-stop style:position="${s.pos}cm" style:type="${s.align === 'decimal' ? `char" style:char="${escapeXml(s.sign ?? exportTabSign)}` : s.align}"`
    + `${leader ? ` style:leader-style="${ODF_LEADER_STYLE[leader]}" style:leader-text="${leader}"` : ''}/>`;
}
// A tab stop set as <style:tab-stops>; 'none' is an empty one, which clears a parent's.
function tabStopsXml(value: string | null | undefined): string {
  if (value === 'none') return '<style:tab-stops/>';
  const stops = parseTabStops(value ?? undefined).map(tabStopXml).join('');
  return stops ? `<style:tab-stops>${stops}</style:tab-stops>` : '';
}

// A named style's tab stops are the registry's: a producer's go, its own go in first.
function withStyleTabStops(block: string, value: string | undefined): string {
  const out = block.replace(/<style:tab-stops\b[^>]*\/>|<style:tab-stops\b[\s\S]*?<\/style:tab-stops>/g, '');
  const xml = tabStopsXml(value);
  if (!xml) return out;
  if (/<style:paragraph-properties\b[^>]*\/>/.test(out)) return out.replace(/<style:paragraph-properties\b([^>]*?)\s*\/>/, `<style:paragraph-properties$1>${xml}</style:paragraph-properties>`);
  if (/<style:paragraph-properties\b/.test(out)) return out.replace(/<style:paragraph-properties\b[^>]*>/, `$&${xml}`);
  return out.replace(/^<style:style\b[^>]*>/, `$&<style:paragraph-properties>${xml}</style:paragraph-properties>`);
}

function paraStyleDef(name: string, parent: string, style: ParaStyle): string {
  const para = paraStyleProps(style).join(' ');
  const langs = Object.entries(langPairAttrs(style)).map(([k, v]) => `${k}="${v}"`).join(' ');
  const font = style.font ? fontSizeProps(escapeXml(style.font)) : '';
  // LibreOffice reads fo:hyphenate among the text properties alone.
  const own = [langs, font, style.noHyphen ? 'fo:hyphenate="false"' : ''].filter(Boolean).join(' ');
  const text = own ? `<style:text-properties ${own}/>` : '';
  const stops = tabStopsXml(style.tabStops);
  const props = stops ? `<style:paragraph-properties ${para}>${stops}</style:paragraph-properties>`
    : para ? `<style:paragraph-properties ${para}/>` : '';
  const def = `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parent}">`
    + props + text + '</style:style>';
  return style.dropCap ? withDropCap(def, style.dropCap) : def;
}

// ODF writes a direction as a writing mode; the vertical ones are not ours to emit.
export function writingModeOf(dir: 'ltr' | 'rtl' | null | undefined): string | null {
  return dir === 'rtl' ? 'rl-tb' : dir === 'ltr' ? 'lr-tb' : null;
}

// The rules as written: LibreOffice drops every rule of the style above where one side is
// stated (probed), so its others go along with it.
function rulesOver(own: Record<string, unknown>, above: ParaProps): Pick<ParaProps, RuleSide | 'borderPadding'> {
  const given = (from: Record<string, unknown>) => Object.fromEntries([...RULE_SIDES, 'borderPadding'].filter((k) => from[k] != null && from[k] !== '').map((k) => [k, from[k]]));
  return RULE_SIDES.some((s) => own[s]) ? { ...given(above), ...given(own) } : given(own);
}

// Extract the overridable paragraph properties from a node's attrs. A left alignment the
// block carries is written too: its style may justify (importers set it only then).
function paraStyleFromAttrs(attrs: TiptapNode['attrs'], withIndents = true): ParaStyle {
  const ta = attrs?.textAlign as AlignValue | undefined;
  // An explicit 0 in cm is kept: it overrides the named style's indent.
  const cm = (v: unknown) => (typeof v === 'number' ? v : null);
  const chars = (v: unknown) => cm(v) || null;
  const sb = attrs?.spaceBefore;
  const sa = attrs?.spaceAfter;
  const lh = attrs?.lineHeight;
  let lineHeight: number | string | null = null;
  if (lh != null) {
    const lhNum = Number(lh);
    lineHeight = isNaN(lhNum) ? String(lh) : lhNum;
  }
  // A block of its own direction whose styles leave it unaligned names its edge: nothing
  // in LibreOffice follows the direction, and it reads start/end by the file's producer.
  const named = typeof attrs?.styleName === 'string' && attrs.styleName ? attrs.styleName
    : typeof attrs?.level === 'number' ? `Heading ${attrs.level}` : DEFAULT_STYLE;
  const ownEdge = attrs?.dir === 'rtl' ? 'right' : attrs?.dir === 'ltr' && exportPageRtl ? 'left' : null;
  const rules = rulesOver(attrs ?? {}, resolveStyle(exportSheet, named, 'paragraph').para);
  const dirEdge = ownEdge && !resolveStyle(exportSheet, named, 'paragraph').para.textAlign ? ownEdge : null;
  return {
    align: ta === 'left' || ta === 'center' || ta === 'right' || ta === 'justify' ? ta : dirEdge,
    spaceBefore: typeof sb === 'number' ? sb : null,
    spaceAfter: typeof sa === 'number' ? sa : null,
    lineHeight,
    background: typeof attrs?.backgroundColor === 'string' && attrs.backgroundColor ? attrs.backgroundColor : null,
    borderTop: rules.borderTop ?? null,
    borderRight: rules.borderRight ?? null,
    borderBottom: rules.borderBottom ?? null,
    borderLeft: rules.borderLeft ?? null,
    borderPadding: borderPads(rules.borderPadding).some(Boolean) ? rules.borderPadding! : null,
    borderJoin: typeof attrs?.borderJoin === 'boolean' ? attrs.borderJoin : null,
    dir: attrs?.dir === 'rtl' || attrs?.dir === 'ltr' ? attrs.dir : null,
    indent: withIndents ? cm(attrs?.indent) : null,
    indentFirst: withIndents ? cm(attrs?.indentFirst) : null,
    indentFirstChars: withIndents ? chars(attrs?.indentFirstChars) : null,
    indentChars: withIndents ? chars(attrs?.indentChars) : null,
    // A list's numbering holds the left side only; the right one stays the block's.
    indentRightChars: chars(attrs?.indentRightChars),
    indentRight: cm(attrs?.indentRight),
    breakBefore: false,
    keepNext: typeof attrs?.keepNext === 'boolean' ? attrs.keepNext : null,
    font: markFontPayload(attrs) || null,
    lang: typeof attrs?.lang === 'string' && attrs.lang ? attrs.lang : null,
    langAsian: typeof attrs?.langAsian === 'string' && attrs.langAsian ? attrs.langAsian : null,
    noSnap: attrs?.snapToGrid === false,
    contextual: typeof attrs?.contextualSpacing === 'boolean' ? attrs.contextualSpacing : null,
    noHyphen: attrs?.noHyphenation === true,
    widow: typeof attrs?.widowControl === 'boolean' ? attrs.widowControl : null,
    keepLines: typeof attrs?.keepLines === 'boolean' ? attrs.keepLines : null,
    tabStops: typeof attrs?.tabStops === 'string' && attrs.tabStops ? attrs.tabStops : null,
    dropCap: dropCapSpec(attrs?.dropCap) || null,
  };
}

// LibreOffice keeps the two vertical margins in one item: a style declaring only one
// resets the other to the *default* style's, not its parent's (probed), so the named
// style's partner rides along whenever one of the two is direct formatting.
function pairMargins(style: ParaStyle, styleName: string): ParaStyle {
  if ((style.spaceBefore == null) === (style.spaceAfter == null)) return style;
  const own = resolveStyle(exportSheet, styleName, 'paragraph').para;
  return { ...style,
    spaceBefore: style.spaceBefore ?? (own.spaceBefore || null),
    spaceAfter: style.spaceAfter ?? (own.spaceAfter || null) };
}

// fo:* paragraph-properties attribute strings for a ParaStyle override.
function paraStyleProps(style: ParaStyle): string[] {
  const props: string[] = [];
  if (style.align) props.push(`fo:text-align="${style.align}"`);
  if (style.spaceBefore != null) props.push(`fo:margin-top="${style.spaceBefore}pt"`);
  if (style.spaceAfter != null) props.push(`fo:margin-bottom="${style.spaceAfter}pt"`);
  if (style.lineHeight != null) props.push(`fo:line-height="${normalizeLineHeight(style.lineHeight)}"`);
  if (style.indent != null) props.push(`fo:margin-left="${style.indent}cm"`);
  if (style.indentFirst != null) props.push(`fo:text-indent="${style.indentFirst}cm"`);
  if (style.indentFirstChars != null) props.push(`loext:text-indent="${style.indentFirstChars}ic"`);
  if (style.indentChars != null) props.push(`loext:margin-left="${style.indentChars}ic"`);
  if (style.indentRightChars != null) props.push(`loext:margin-right="${style.indentRightChars}ic"`);
  if (style.indentRight != null) props.push(`fo:margin-right="${style.indentRight}cm"`);
  if (style.breakBefore) props.push(`fo:break-before="${style.breakBefore === 'column' ? 'column' : 'page'}"`);
  if (style.keepNext != null) props.push(`fo:keep-with-next="${style.keepNext ? 'always' : 'auto'}"`);
  if (style.background) props.push(`fo:background-color="${style.background}"`);
  // The canonical border attr ('<W>pt <line> #RRGGBB') is itself a valid fo:border value.
  for (const [attr, side] of [
    ['borderTop', 'top'], ['borderRight', 'right'], ['borderBottom', 'bottom'], ['borderLeft', 'left'],
  ] as const) {
    const v = style[attr];
    if (v) props.push(`fo:border-${side}="${v}"`);
    if (v && v !== 'none' && style.borderPadding != null) props.push(`fo:padding-${side}="${padOn(style.borderPadding, attr)}pt"`);
  }
  if (style.borderJoin != null) props.push(`style:join-border="${style.borderJoin}"`);
  const wm = writingModeOf(style.dir);
  if (wm) props.push(`style:writing-mode="${wm}"`);
  if (style.contextual !== null) props.push(`style:contextual-spacing="${style.contextual}"`);
  if (style.noSnap) props.push('style:snap-to-layout-grid="false"');
  if (style.widow !== null) props.push(...(style.widow ? ['fo:orphans="2"', 'fo:widows="2"'] : ['fo:orphans="0"', 'fo:widows="0"']));
  if (style.keepLines !== null) props.push(`fo:keep-together="${style.keepLines ? 'always' : 'auto'}"`);
  return props;
}

// Per-cell block descriptors, built in exportTable and consumed in document order by
// applyCellBlocks to rebuild real <text:h>/<text:p>/<text:list> from the SEG-segmented
// <text:p> odf-kit emits. Each paragraph/heading/list item is one segment, in DFS order.
// An item's paragraphs and sub-lists in order; one opening with a sub-list has no label.
type CellListItem = { parts: ({ kind: 'paragraph'; style: ParaStyle; level: number | null } | CellListBlock)[]; labelless?: boolean };
// listStyleType is the list's own or its named style's (null = depth default / inherited
// multilevel chain); bulletChar likewise (null = default cycle). `named`: the list style
// that says all of it, which the list then points at.
type CellListBlock = { kind: 'list'; node: TiptapNode; ordered: boolean; start: number | null; continues: boolean; listStyleType: string | null; affixes?: Pick<OrderedFmt, 'numPrefix'> & { numSuffix?: string }; chain?: OrderedFmt[]; stated?: OrderedFmt; bulletChar: string | null; look: ListLook; named?: string; items: CellListItem[] };
type CellBlock =
  | { kind: 'paragraph'; style: ParaStyle }
  | { kind: 'heading'; level: number; style: ParaStyle }
  | CellListBlock;
// A table's own margins in cm (0/0 tables are recorded as null).
type TableProps = { ml: number; mr: number; mt: number; mb: number; keepRows: boolean; keepNext: boolean; repeatHeader: number;
  // A table can open a section and break the page in front of it like a paragraph:
  // fo:break-before on its own style, style:master-page-name for the section it opens.
  breakBefore: boolean; sectionIndex: number | null; widthCm: number;
  // style:writing-mode of a table running against what it stands in (physicalTables).
  mode: string | null;
  // Its alternative text, as table:title and table:desc.
  alt: string;
  // table:align where the table states one (`align` attr), in place of odf-kit's "margins".
  align: 'center' | 'right' | null;
  // A lasting autofit (tableAutofit.ts): ODF has none, so it rides our own namespace.
  autofit?: 'content' | 'window' | null };

// Collect the alignment + paragraph spacing of each listItem's first paragraph, and in
// `extras` the same for its further blocks, in DFS order — matching the order odf-kit
// emits <text:list-item> in. Items without overrides yield an all-null descriptor.
const namedStyle = (b: TiptapNode) => (typeof b.attrs?.styleName === 'string' && b.attrs.styleName ? { named: b.attrs.styleName } : {});

function collectListItemStyles(node: TiptapNode, result: ParaStyle[], extras: ListItemExtra[][] = []): void {
  if (node.type === 'listItem') {
    const blocks = (node.content ?? []).filter(c => c.type === 'paragraph' || c.type === 'heading');
    // A lone vertical margin takes its partner from the block's style, as a body
    // paragraph's does (pairMargins), not 0.
    const paired = (b: TiptapNode | undefined) => pairMargins(paraStyleFromAttrs(b?.attrs, false), b ? styleOf(b) : DEFAULT_STYLE);
    const firstList = (node.content ?? []).findIndex(c => c.type === 'bulletList' || c.type === 'orderedList');
    // A list item's blocks break and keep like body ones (pageBreaks.ts walks into lists).
    const flow = (b: TiptapNode) => ({ ...paired(b), ...namedStyle(b), breakBefore: b.attrs?.breakBefore === 'column' ? 'column' as const : b.attrs?.breakBefore === 'page' });
    extras.push(blocks.map(b => ({ style: flow(b),
      level: b.type === 'heading' ? (b.attrs?.level as number) ?? 1 : null,
      afterList: firstList >= 0 && node.content!.indexOf(b) > firstList })));
    // An opening heading is styled by applyListItemBlocks, which takes it out of the
    // List_20_* paragraphs this list is matched against.
    if (blocks[0]?.type === 'heading') {
      for (const child of node.content ?? []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') collectListItemStyles(child, result, extras);
      }
      return;
    }
    const firstPara = node.content?.find(c => c.type === 'paragraph');
    // replacePageBreaks skips list paragraphs (its sentinel would corrupt the SEG
    // rebuild), so the item's own break rides its style instead — as LibreOffice
    // writes it (probed: it keeps fo:break-before on a list item's paragraph).
    result.push(firstPara ? flow(firstPara) : paired(firstPara));
    // Recurse into nested lists only (their listItems extend the DFS sequence).
    for (const child of node.content ?? []) {
      if (child.type === 'bulletList' || child.type === 'orderedList') {
        collectListItemStyles(child, result, extras);
      }
    }
    return;
  }
  // Not into a table: a cell's list is still SEG-segmented text when the two passes
  // below run (applyCellBlocks rebuilds it after them), so counting its items here
  // would shift every body item's style by that many.
  if (node.type === 'table' || node.type === CUST_TABLE) return;
  for (const child of node.content ?? []) {
    collectListItemStyles(child, result, extras);
  }
}

// Collect each table row's own properties — its explicit height (px → cm) and whether it
// may break across pages — as table-row-properties attributes, in DFS order matching
// odf-kit's <table:table-row> emission. rowHeight is unscaled px @96dpi (tableRow.ts).
// Rows with neither yield null.
function collectTableRowHeights(node: TiptapNode, result: (string | null)[]): void {
  if (node.type === 'table') {
    for (const row of node.content ?? []) {
      if (row.type !== 'tableRow') continue;
      const h = row.attrs?.rowHeight;
      const props = [
        typeof h === 'number' && h > 0
          ? `style:${row.attrs?.fixedHeight === true ? 'row-height' : 'min-row-height'}="${Math.round(((h * 2.54) / 96) * 10000) / 10000}cm" style:use-optimal-row-height="false"` : '',
        row.attrs?.cantSplit === true ? 'fo:keep-together="always"' : '',
        row.attrs?.revMark ? 'loext:text-changes-only="false"' : '',
      ].filter(Boolean).join(' ');
      result.push(props || null);
    }
    return;
  }
  for (const child of node.content ?? []) {
    collectTableRowHeights(child, result);
  }
}

// odf-kit's TableBuilder has no row options, so post-process content.xml: each
// <table:table-row> with properties of its own gets an automatic style carrying them
// (collectTableRowHeights). One heights[] entry per row, in order.
function applyTableRowHeights(odtBytes: Uint8Array, heights: (string | null)[]): Uint8Array {
  if (heights.every(h => h === null)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  const styleDefs: { name: string; height: string }[] = [];
  const nameByHeight = new Map<string, string>();
  let counter = 0;
  let idx = 0;

  content = content.replace(/<table:table-row\b([^>]*)>/g, (match, attrs: string) => {
    const height = heights[idx++];
    if (!height) return match;
    if (/\btable:style-name=/.test(attrs)) return match;
    let name = nameByHeight.get(height);
    if (!name) {
      counter++;
      name = `TRH${counter}`;
      nameByHeight.set(height, name);
      styleDefs.push({ name, height });
    }
    return `<table:table-row table:style-name="${name}"${attrs}>`;
  });

  if (styleDefs.length === 0) return odtBytes;

  const newStyles = styleDefs.map(({ name, height }) =>
    `<style:style style:name="${name}" style:family="table-row"><style:table-row-properties ${height}/></style:style>`,
  ).join('\n');

  content = injectAutomaticStyles(content, `${newStyles}\n`);

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// odf-kit only writes the fo:padding shorthand, which ODF defines as one length —
// LibreOffice drops a multi-value form. The cells carry their table's margins as a
// CSS-style TRBL shorthand, which this expands per side (scoped to cell properties).
// Rides on the padding value, which every cell has a style for: a cell of a recorded column.
const REV_CELL = 'rev';
// And its options "Wrap text" off and "Fit text".
const NO_WRAP = 'nowrap', FIT_TEXT = 'fit';
const REV_LINE = '\u200D';

// A cell's diagonal lines ride the padding value too, as `diag:<attr>:<w>pt,<line>,<color>`.
const DIAGONAL_FLAG = 'diag:';
function diagonalFlags(attrs: Record<string, unknown> | undefined): string {
  return DIAGONALS.map(([key, attr]) => {
    const b = parseBorderAttr(attrs?.[key] as string | null);
    return b && b !== 'none' ? ` ${DIAGONAL_FLAG}${attr}${DIAGONAL_FLAG}${b.widthPt}pt,${b.line},${normalizeColor(b.color) ?? b.color}` : '';
  }).join('');
}
const DIAGONALS = [['diagonalDown', 'diagonal-tl-br'], ['diagonalUp', 'diagonal-bl-tr']] as const;

function expandCellPadding(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  const content = strFromU8(contentBytes).replace(
    /(<style:table-cell-properties\b[^>]*?)fo:padding="([^"]*)"/g,
    (_m, head: string, value: string) => {
      const [top, right, bottom, left, ...flags] = value.trim().split(/\s+/);
      if (!left) return head + `fo:padding="${value}"`;
      return head + `fo:padding-top="${top}" fo:padding-right="${right}"`
        + ` fo:padding-bottom="${bottom}" fo:padding-left="${left}"`
        + (flags.includes(REV_CELL) ? ' loext:text-changes-only="false"' : '')
        // Bottom to top is LibreOffice's own value, outside ODF 1.3's list (probed).
        + (flags.includes('btLr') ? ' loext:writing-mode="bt-lr"' : flags.includes('tbRl') ? ' style:writing-mode="tb-rl"' : '')
        + (flags.includes(NO_WRAP) ? ' fo:wrap-option="no-wrap"' : '') + (flags.includes(FIT_TEXT) ? ' style:shrink-to-fit="true"' : '')
        + flags.filter((f) => f.startsWith(DIAGONAL_FLAG)).map((f) => {
          const [, attr, value] = f.split(DIAGONAL_FLAG);
          return ` style:${attr}="${value.replaceAll(',', ' ')}"`;
        }).join('');
    },
  );

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// A dragged table edge → the style's fo:margin-left/-right + style:width (with odf-kit's
// table:align="margins" the table fills what's left); keep-rows → may-break-between-rows.
// odf-kit names table styles Table1, Table2, … in document order, as the descriptors are.
function applyTableProps(odtBytes: Uint8Array, margins: (TableProps | null)[]): Uint8Array {
  if (margins.every(m => m === null)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  margins.forEach((m, i) => {
    if (!m) return;
    const width = Math.round((m.widthCm - m.ml - m.mr) * 1000) / 1000;
    const horiz = m.ml || m.mr
      ? ` style:width="${width}cm" fo:margin-left="${m.ml}cm" fo:margin-right="${m.mr}cm"` : '';
    const vert = `${m.mt ? ` fo:margin-top="${m.mt}cm"` : ''}${m.mb ? ` fo:margin-bottom="${m.mb}cm"` : ''}`;
    const keep = (m.keepRows ? ' style:may-break-between-rows="false"' : '') + (m.keepNext ? ' fo:keep-with-next="always"' : '');
    const brk = (m.breakBefore ? ' fo:break-before="page"' : '') + (m.mode ? ` style:writing-mode="${m.mode}"` : '');
    content = content.replace(
      new RegExp(`(<style:style[^>]*style:name="Table${i + 1}"[^>]*>\\s*<style:table-properties)([^>]*)`),
      (_m, head: string, rest: string) => head + horiz + vert + keep + brk
        + (m.align ? rest.replace(/table:align="[^"]*"/, `table:align="${m.align}"`) : rest),
    );
  });
  // Lookahead, not \b, as in applyTableStyleNames: <table:table-row> is no table.
  if (margins.some(m => m?.alt)) {
    let nth = 0;
    content = content.replace(/<table:table(?=[\s>])[^>]*>/g, (tag) => tag + (margins[nth++]?.alt ?? ''));
  }
  if (margins.some(m => m?.autofit)) {
    let nth = 0;
    content = content.replace(/<table:table(?=[\s>])/g, (tag) => {
      const m = margins[nth++];
      return m?.autofit ? `${tag} edentext:autofit="${m.autofit}"` : tag;
    });
    if (!content.includes('xmlns:edentext=')) {
      content = content.replace('<office:document-content ', `<office:document-content xmlns:edentext="${EDENTEXT_NS}" `);
    }
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// <table:table-header-rows> around a table's leading rows, which is what makes both word
// processors repeat them at the top of every page the table continues on. The tables come
// out in document order, the same order applyTableProps walks.
function applyTableHeaderRows(odtBytes: Uint8Array, tables: (TableProps | null)[]): Uint8Array {
  if (!tables.some(t => t?.repeatHeader)) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  let index = -1;
  content = content.replace(/<table:table\b[\s\S]*?<\/table:table>/g, (table) => {
    index++;
    if (!tables[index]?.repeatHeader) return table;
    const open = table.indexOf('<table:table-row');
    if (open < 0) return table;
    // The end of the table's n-th row, rows of a table nested in a cell counted apart.
    const tags = /<table:table-row\b[^>]*?(\/?)>|<\/table:table-row>/g;
    tags.lastIndex = open;
    let depth = 0, rows = 0, end = -1;
    for (let m; (m = tags.exec(table)) && end < 0;) {
      if (m[0].startsWith('</')) { if (--depth === 0 && ++rows === tables[index]!.repeatHeader) end = tags.lastIndex; }
      else if (!m[1]) depth++;
    }
    if (end < 0) return table;
    return table.slice(0, open)
      + `<table:table-header-rows>${table.slice(open, end)}</table:table-header-rows>`
      + table.slice(end);
  });

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// A table's named style: odf-kit's automatic Table{n} style gets it as its parent, and
// applyNamedStyles defines it in styles.xml. ODF has no banding, so only the name
// travels — the look rides on the cell attrs the style painted.
function applyTableStyleNames(odtBytes: Uint8Array, tables: (TableStyleRef | null)[]): Uint8Array {
  if (tables.every(t => t === null)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  let nth = 0;
  tables.forEach((ref, i) => {
    if (!ref) return;
    content = content.replace(
      new RegExp(`(<style:style[^>]*style:name="Table${i + 1}")`),
      `$1 style:parent-style-name="${odfStyleName(ref.name)}"`,
    );
  });
  // Which conditional areas the table opts into (ODF's own table:use-*-styles), so the
  // toggles survive a round trip. Lookahead, not \b: a hyphen is a word boundary, so \b
  // would also match <table:table-cell/-row/-column and consume the counter.
  content = content.replace(/<table:table(?=[\s>])[^>]*/g, (tag) => {
    const ref = tables[nth++];
    return ref ? `${tag} ${odfLookAttrs(ref.look)}` : tag;
  });

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// ODF names these per conditional area on <table:table> (§ table template attributes).
export const ODF_LOOK_ATTRS: Record<TableRegion, string> = {
  headerRow: 'table:use-first-row-styles',
  lastRow: 'table:use-last-row-styles',
  firstColumn: 'table:use-first-column-styles',
  lastColumn: 'table:use-last-column-styles',
  bandedRow: 'table:use-banding-rows-styles',
  bandedColumn: 'table:use-banding-columns-styles',
};

function odfLookAttrs(look: TableLook): string {
  return TABLE_REGIONS.map(r => `${ODF_LOOK_ATTRS[r]}="${look[r]}"`).join(' ');
}

// odf-kit's ListBuilder has no per-item paragraph options, so list-item paragraphs all
// emit as List_20_Bullet/Number. Rewrite content.xml to point those at automatic styles
// that inherit the list style and add fo:text-align / fo:margin-top / fo:margin-bottom.
// Split a list item's paragraph back into the blocks mergeListItemBlocks merged into it,
// each with its own paragraph style, in place: ahead of a nested list or at the item's end.
// The walk still enters the nested items, in the order their extras were collected.
function applyListItemBlocks(odtBytes: Uint8Array, extras: ListItemExtra[][] = []): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  const content = strFromU8(contentBytes);
  let i = 0;
  let item = 0;
  // Replaced ranges [from, to) of content.xml, applied in order at the end.
  const edits: { from: number; to: number; text: string }[] = [];
  // An extra block keeps its own alignment/spacing/line-height/box: a minted style
  // under the item's own, which is where the item's list formatting stays.
  const minted: string[] = [];
  const nameByKey = new Map<string, string>();
  const styleFor = (style: ParaStyle, base: string): string => {
    const parent = parentStyleOf(style, base);
    if (noParaProps(style)) return parent;
    const key = `${parent}|${paraStyleKey(style)}`;
    let name = nameByKey.get(key);
    if (!name) {
      name = `LX${nameByKey.size + 1}`;
      nameByKey.set(key, name);
      minted.push(paraStyleDef(name, parent, style));
    }
    return name;
  };
  for (;;) {
    const at = content.indexOf('<text:list-item', i);
    if (at < 0) break;
    const own = extras[item++] ?? [];
    const pStart = content.indexOf('<text:p', at);
    const gt = pStart < 0 ? -1 : content.indexOf('>', pStart);
    // An empty item's paragraph may close itself.
    const empty = gt > 0 && content[gt - 1] === '/';
    const pEnd = gt < 0 ? -1 : empty ? gt + 1 : content.indexOf('</text:p>', gt);
    if (pEnd < 0) break;
    const inner = empty ? '' : content.slice(gt + 1, pEnd);
    i = empty ? pEnd : pEnd + 9;
    if (!inner.includes(SEG) && !own[0]?.level) continue;
    const [first, ...rest] = inner.split(SEG);
    const attrs = content.slice(pStart + 7, empty ? gt - 1 : gt);
    const itemStyle = /text:style-name="([^"]*)"/.exec(attrs)?.[1] ?? 'Standard';
    // A heading stays one: ODF holds <text:h> in a list item, and it is where a numbered
    // heading lives. Its own style is the level's, not the item's list paragraph style.
    const blockFor = (e: string, n: number) => {
      const { style, level } = own[n] ?? { style: null, level: null };
      const parent = level ? `Heading_20_${level}` : itemStyle;
      const tag = level ? 'text:h' : 'text:p';
      const named = style && !paraStyleIsEmpty(style) ? ` text:style-name="${styleFor(style, parent)}"`
        : level ? ` text:style-name="${parent}"` : attrs;
      return `<${tag}${named}${level ? ` text:outline-level="${level}"` : ''}>${e}</${tag}>`;
    };
    const placed = rest.map((e, n) => ({ html: blockFor(e, n + 1), after: !!own[n + 1]?.afterList }));
    edits.push({ from: pStart, to: i,
      text: (own[0]?.level ? blockFor(first, 0) : `${content.slice(pStart, gt + 1)}${first}</text:p>`)
        + placed.filter(b => !b.after).map(b => b.html).join('') });
    const after = placed.filter(b => b.after).map(b => b.html).join('');
    if (after) {
      // The item's own end, past every nested item.
      let depth = 1;
      let scan = i;
      while (depth > 0) {
        const open = content.indexOf('<text:list-item', scan + 1);
        const close = content.indexOf('</text:list-item>', scan + 1);
        if (close < 0) break;
        if (open >= 0 && open < close) { depth++; scan = open; } else { depth--; scan = close; }
      }
      edits.push({ from: scan, to: scan, text: after });
    }
  }
  if (!edits.length) return odtBytes;
  edits.sort((a, b) => a.from - b.from);
  let out = '';
  let from = 0;
  for (const e of edits) { out += content.slice(from, e.from) + e.text; from = e.to; }
  out += content.slice(from);
  files['content.xml'] = strToU8(minted.length ? injectAutomaticStyles(out, minted.join('')) : out);
  return rezipOdt(files);
}

function applyListItemStyles(odtBytes: Uint8Array, styles: ParaStyle[]): Uint8Array {
  if (styles.every(paraStyleIsEmpty)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  const styleDefs: { name: string; parent: string; style: ParaStyle }[] = [];
  const nameByKey = new Map<string, string>();
  let counter = 0;
  let idx = 0;

  // Each text:list-item directly contains the item's paragraph as its first child;
  // the item tag may carry attributes (applyListStartValues adds text:start-value).
  content = content.replace(
    /(<text:list-item[^>]*>\s*<text:p text:style-name=")(List_20_Bullet|List_20_Number)(")/g,
    (_match, pre, listStyle, post) => {
      const style = styles[idx++];
      if (!style || paraStyleIsEmpty(style)) return `${pre}${listStyle}${post}`;
      const parentStyle = parentStyleOf(style, listStyle);
      if (noParaProps(style)) return `${pre}${parentStyle}${post}`;
      // Key on the emitted properties, so the key can never lag behind ParaStyle's fields.
      const key = `${parentStyle}|${paraStyleKey(style)}`;
      let name = nameByKey.get(key);
      if (!name) {
        counter++;
        name = `LP${counter}`;
        nameByKey.set(key, name);
        styleDefs.push({ name, parent: parentStyle, style });
      }
      return `${pre}${name}${post}`;
    },
  );

  if (styleDefs.length) content = injectAutomaticStyles(content, `${styleDefs.map(({ name, parent, style }) => paraStyleDef(name, parent, style)).join('\n')}\n`);

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// The whole <style:style …>…</style:style> (or self-closing) for an automatic style by
// name from content.xml. null when the name is a common/named style (defined in
// styles.xml), so applyPageBreaks mints a child of it instead of cloning.
function findAutoStyle(content: string, name: string): string | null {
  const open = content.indexOf(`<style:style style:name="${name}"`);
  if (open < 0) return null;
  const gt = content.indexOf('>', open);
  if (gt < 0) return null;
  if (content[gt - 1] === '/') return content.slice(open, gt + 1);
  const closeTag = '</style:style>';
  const close = content.indexOf(closeTag, gt);
  if (close < 0) return null;
  return content.slice(open, close + closeTag.length);
}

// Clone a <style:style> definition under newName, ensuring its paragraph-properties
// carry fo:break-before="page" (paragraph-properties precedes text-properties in ODF, so
// a freshly inserted one stays first child).
function cloneStyleWithBreak(def: string, newName: string, kind = 'page'): string {
  const s = def.replace(/style:name="[^"]*"/, `style:name="${newName}"`);
  if (/fo:break-before=/.test(s)) return s.replace(/fo:break-before="[^"]*"/, `fo:break-before="${kind}"`);
  const pp = `<style:paragraph-properties fo:break-before="${kind}"/>`;
  if (/^<style:style\b[^>]*\/>\s*$/.test(s)) {
    return s.replace(/\/>\s*$/, `>${pp}</style:style>`);
  }
  if (/<style:paragraph-properties\b[^>]*\/>/.test(s)) {
    return s.replace(/<style:paragraph-properties\b([^>]*?)\s*\/>/, `<style:paragraph-properties$1 fo:break-before="${kind}"/>`);
  }
  if (/<style:paragraph-properties\b/.test(s)) {
    return s.replace(/<style:paragraph-properties\b([^>]*)>/, `<style:paragraph-properties$1 fo:break-before="${kind}">`);
  }
  return s.replace(/(<style:style\b[^>]*[^/]>)/, `$1${pp}`);
}

// Resolve PGB sentinels: per source style, mint a fo:break-before="page" paragraph style
// (cloning its props so blocks sharing the style aren't affected, reused across blocks),
// reassign each marked block's style-name, and strip the sentinel.
function applyPageBreaks(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(PGB)) return odtBytes;

  const minted: string[] = [];
  const nameBySource = new Map<string, string>();
  let counter = 0;

  const breakStyleFor = (source: string, kind: string): string => {
    const key = `${kind}|${source}`;
    const existing = nameBySource.get(key);
    if (existing) return existing;
    // PBK, not PB: applyParagraphBoxes mints PB names, and a duplicate style:name
    // makes the importer resolve both paragraphs to whichever definition it finds.
    const name = `PBK${++counter}`;
    nameBySource.set(key, name);
    const def = source ? findAutoStyle(content, source) : null;
    minted.push(def
      ? cloneStyleWithBreak(def, name, kind)
      : `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${source || 'Standard'}"><style:paragraph-properties fo:break-before="${kind}"/></style:style>`,
    );
    return name;
  };

  // The sentinel sits anywhere in the block: a custom paragraph's serialized text
  // starts with the FSZ/STY/PBX payloads (their passes run later), then the PGB.
  content = content.replace(
    new RegExp(`<text:(p|h)\\b((?:[^>]*[^/>])?)>([\\s\\S]*?)</text:\\1>`, 'g'),
    (m, tag: string, attrs: string, inner: string) => {
      if (!inner.includes(PGB)) return m;
      const sm = /text:style-name="([^"]*)"/.exec(attrs);
      const name = breakStyleFor(sm ? sm[1] : '', inner.includes(PGB + PGB + PGB) ? 'auto' : inner.includes(PGB + PGB) ? 'column' : 'page');
      const newAttrs = sm
        ? attrs.replace(/text:style-name="[^"]*"/, `text:style-name="${name}"`)
        : ` text:style-name="${name}"${attrs}`;
      return `<text:${tag}${newAttrs}>${inner.split(PGB).join('')}</text:${tag}>`;
    },
  );
  // Drop any sentinels not consumed above (defensive — never legitimate text).
  content = content.split(PGB).join('');

  if (minted.length) {
    content = injectAutomaticStyles(content, minted.join(''));
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// The paragraph mark's font as an FSZ payload ("<size>|<family>|<asian family>|<display>",
// any part empty). An empty paragraph's hidden mark is its text:display, which elsewhere
// would hide the paragraph's text as well.
function markFontPayload(attrs: TiptapNode['attrs'], empty = false): string {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const hidden = empty && typeof attrs?.hiddenMark === 'boolean' ? (attrs.hiddenMark ? 'none' : 'true') : '';
  const parts = [str(attrs?.fontSize), str(attrs?.fontFamily), str(attrs?.fontFamilyAsian), hidden];
  return parts.some(Boolean) ? parts.join('|') : '';
}

// The paragraph style's own text properties for that payload (+ asian/complex aliases).
function fontSizeProps(payload: string): string {
  const [size, family, asian, display] = payload.split('|');
  // odf-kit escaped the payload as text, which leaves only the quote for an attribute.
  const attr = (name: string) => directFontName(name).replace(/"/g, '&quot;');
  return [
    size ? `fo:font-size="${size}" style:font-size-asian="${size}" style:font-size-complex="${size}"` : '',
    family ? `style:font-name="${attr(family)}" style:font-name-complex="${attr(family)}"` : '',
    asian ? `style:font-name-asian="${attr(asian)}"` : '',
    display ? `text:display="${display}"` : '',
  ].filter(Boolean).join(' ');
}

// Clone a <style:style> def under newName, adding fo:font-size to its text-properties.
function cloneStyleWithFontSize(def: string, newName: string, size: string): string {
  const s = def.replace(/style:name="[^"]*"/, `style:name="${newName}"`);
  const props = fontSizeProps(size);
  if (/<style:text-properties\b[^>]*\/>/.test(s)) {
    return s.replace(/<style:text-properties\b([^>]*?)\s*\/>/, `<style:text-properties$1 ${props}/>`);
  }
  if (/<style:text-properties\b/.test(s)) {
    return s.replace(/<style:text-properties\b([^>]*)>/, `<style:text-properties$1 ${props}>`);
  }
  if (/^<style:style\b[^>]*\/>\s*$/.test(s)) {
    return s.replace(/\s*\/>\s*$/, `><style:text-properties ${props}/></style:style>`);
  }
  return s.replace('</style:style>', `<style:text-properties ${props}/></style:style>`);
}

// A paragraph mark formatted beyond its block (`markRun`) closes its paragraph as a run of
// MKR MKR in the mark's marks; applyMarkerStyles makes that run's span style the paragraph's
// loext:marker-style-name, as LibreOffice writes a mark (probed), and drops the run. ODF has
// no recorded format change of a mark, so a DOCX one stays out. A paragraph without text
// takes the run's text properties as its own, where LibreOffice keeps an empty one's format.
function stampMarkRuns(node: TiptapNode): TiptapNode {
  const content = node.content?.map(stampMarkRuns);
  const run = !node.content?.length ? emptyMarkRun(node.attrs?.markRun as MarkJson[] | null)
    : Array.isArray(node.attrs?.markRun) ? (node.attrs.markRun as NonNullable<TiptapNode['marks']>).filter((m) => m.type !== 'formatChange') : null;
  // A chapter in a style counting in a list of its own says so as well.
  const own = node.type !== 'heading' ? null : node.attrs?.numLevel ?? (exportListedStyles.has(odfStyleName(String(node.attrs?.styleName))) ? node.attrs?.level ?? 1 : null);
  const counts = typeof own === 'number' ? [{ type: 'text', text: `${HNM}${own}${HNM}` }] : [];
  if ((node.type === 'paragraph' || node.type === 'heading') && run?.length) {
    return { ...node, content: [...(content ?? []), { type: 'text', text: `${MKR}${MKR}`, marks: run as TiptapNode['marks'] }, ...counts] };
  }
  if (counts.length) return { ...node, content: [...(content ?? []), ...counts] };
  return content ? { ...node, content } : node;
}

// Marks the lists whose items open with a field, a note or a formula, before those become
// stand-in text the label would take its format from.
function stampAtomLeads(node: TiptapNode): TiptapNode {
  if (!node.content) return node;
  const list = (node.type === 'bulletList' || node.type === 'orderedList') && opensWithAtom(node);
  return { ...node, ...(list ? { attrs: { ...node.attrs, atomLead: true } } : {}), content: node.content.map(stampAtomLeads) };
}

// A style definition with `props` (attributes) layered over its text properties.
function withTextProps(def: string, props: string): string {
  const names = [...props.matchAll(/([\w-]+:[\w-]+)="/g)].map((m) => m[1]);
  const tp = /<style:text-properties\b([^>]*?)\s*(\/?)>/.exec(def);
  if (!tp) return /\/>\s*$/.test(def) ? def.replace(/\s*\/>\s*$/, `><style:text-properties${props}/></style:style>`) : def.replace('</style:style>', `<style:text-properties${props}/></style:style>`);
  const kept = names.reduce((a, n) => a.replace(new RegExp(`\\s${n}="[^"]*"`), ''), tp[1]);
  return def.slice(0, tp.index) + `<style:text-properties${kept}${props}${tp[2] ? '/' : ''}>` + def.slice(tp.index + tp[0].length);
}

// Resolves HNM: a heading without a number gets a style naming no list, one counting on
// another level that outline level, its own kept beside it, one of a further list that list.
function applyHeadingNumbers(odtBytes: Uint8Array, sheet: StyleSheet): Uint8Array {
  const files = unzipSync(odtBytes);
  let content = files['content.xml'] ? strFromU8(files['content.xml']) : '';
  if (!content.includes(HNM)) return odtBytes;
  const open: { at: number; tag: string; item: boolean }[] = [], edits: { at: number; to: number; text: string }[] = [];
  const minted = new Map<string, string>();
  // The heading's style, naming that list ('' = none).
  const listed = (style: string, list: string): string => {
    const key = `${list}\0${style}`, name = minted.has(key) ? null : `HN${minted.size + 1}`, source = name ? findAutoStyle(content, style) : null;
    if (name) {
      minted.set(key, source ? source.replace(/^<style:style\b[^>]*?(\/?)>/, (tag) => setTagAttrs(tag, { 'style:name': name, 'style:list-style-name': list }))
        : `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${style}" style:list-style-name="${list}"/>`);
    }
    return `HN${[...minted.keys()].indexOf(key) + 1}`;
  };
  let items = 0;
  const begun = new Set<string>();
  for (const m of content.matchAll(new RegExp(`<text:(p|h|list-item)\\b[^>]*?(/?)>|</text:(p|h|list-item)>|${HNM}(\\d+)${HNM}`, 'g'))) {
    if (m[1] === 'list-item' || m[3] === 'list-item') items += m[1] ? (m[2] ? 0 : 1) : -1;
    else if (m[1]) { if (!m[2]) open.push({ at: m.index, tag: m[0], item: items > 0 }); }
    else if (m[3]) open.pop();
    else {
      edits.push({ at: m.index, to: m.index + m[0].length, text: '' });
      const h = open[open.length - 1];
      if (!h?.tag.startsWith('<text:h')) continue;
      const level = /text:outline-level="(\d+)"/.exec(h.tag)?.[1] ?? '1';
      const worn = /text:style-name="([^"]*)"/.exec(h.tag)?.[1] ?? `Heading_20_${level}`;
      // The further list the style itself counts in.
      const named = furtherListName(sheet, exportListedStyles.get(/style:parent-style-name="([^"]*)"/.exec(findAutoStyle(content, worn) ?? '')?.[1] ?? worn) ?? 1);
      // A chapter in such a style has to stand in the outline's list.
      const counts = Number(m[4]), further = furtherListName(sheet, counts), list = further ?? (counts && named ? 'Outline' : null), depth = counts - listBase(counts);
      // An item's list labels it; its style and levels say what it counts on outside (import: countsInItem).
      if (h.item && (list || m[4] === level)) continue;
      if (list) {
        // Each heading in a list of its own that goes on counting, as LibreOffice writes it.
        const id = !further ? ' text:continue-numbering="true"' : ` ${begun.has(list) ? 'text:continue-list' : 'xml:id'}="hl${listBase(counts) / MAX_OUTLINE_LEVELS}"`, end = content.indexOf('</text:h>', m.index) + '</text:h>'.length;
        begun.add(list);
        const tag = named === list ? h.tag : setTagAttrs(h.tag, { 'text:style-name': listed(worn, escapeXml(list)),
          ...(further || m[4] === level ? {} : { 'text:outline-level': m[4], 'edentext:heading-level': level }) });
        edits.push({ at: h.at, to: h.at + h.tag.length, text: `<text:list text:style-name="${escapeXml(list)}"${id}><text:list-item>${'<text:list><text:list-item>'.repeat(depth - 1)}${tag}` });
        edits.push({ at: end, to: end, text: '</text:list-item></text:list>'.repeat(depth) });
        continue;
      }
      edits.push({ at: h.at, to: h.at + h.tag.length, text: setTagAttrs(h.tag, m[4] === '0'
        ? { 'text:style-name': listed(worn, '') }
        : { 'text:outline-level': m[4], 'edentext:heading-level': level }) });
    }
  }
  for (const e of edits.sort((a, b) => b.at - a.at)) content = content.slice(0, e.at) + e.text + content.slice(e.to);
  content = injectAutomaticStyles(content, [...minted.values()].join(''));
  if (content.includes('edentext:heading-level') && !content.includes('xmlns:edentext=')) {
    content = content.replace('<office:document-content ', `<office:document-content xmlns:edentext="${EDENTEXT_NS}" `);
  }
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

function applyMarkerStyles(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const bytes = files['content.xml'];
  if (!bytes) return odtBytes;
  let content = strFromU8(bytes);
  if (!content.includes(MKR)) return odtBytes;
  const token = new RegExp(`<text:(p|h|span)\\b[^>]*?(/?)>|</text:(p|h|span)>|${MKR}${MKR}`, 'g');
  type Open = { kind: string; at: number; end: number; style: string | null };
  const stack: Open[] = [];
  const edits: { at: number; to: number; text: string }[] = [];
  const minted: string[] = [];
  // A paragraph without text gets a style of its own holding the run's text properties
  // over its own; false where the run's style is no plain automatic one.
  const ownParagraphProps = (p: Open, spanStyle: string): boolean => {
    const def = findAutoStyle(content, spanStyle);
    const props = def && !/style:parent-style-name=/.test(def) ? /<style:text-properties\b([^>]*?)\s*\/?>/.exec(def)?.[1] : null;
    if (!props?.trim()) return false;
    const name = `MK${minted.length + 1}`;
    const source = p.style ? findAutoStyle(content, p.style) : null;
    minted.push(source
      ? withTextProps(source.replace(/style:name="[^"]*"/, `style:name="${name}"`), props)
      : `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${p.style ?? 'Standard'}"><style:text-properties${props}/></style:style>`);
    const tag = content.slice(p.at, p.end);
    edits.push({ at: p.at, to: p.end, text: /text:style-name="/.test(tag) ? tag.replace(/text:style-name="[^"]*"/, `text:style-name="${name}"`) : tag.replace(/^<text:(p|h)\b/, `$& text:style-name="${name}"`) });
    return true;
  };
  for (const m of content.matchAll(token)) {
    if (m[1]) {
      if (!m[2]) stack.push({ kind: m[1] === 'span' ? 'span' : 'p', at: m.index, end: m.index + m[0].length, style: /text:style-name="([^"]*)"/.exec(m[0])?.[1] ?? null });
    } else if (m[3]) {
      const kind = m[3] === 'span' ? 'span' : 'p';
      while (stack.length && stack.pop()!.kind !== kind);
    } else {
      const span = stack[stack.length - 1]?.kind === 'span' ? stack[stack.length - 1] : null;
      const p = [...stack].reverse().find((o) => o.kind === 'p');
      const close = '</text:span>';
      const alone = !!span && span.end === m.index && content.startsWith(close, m.index + m[0].length);
      const after = m.index + m[0].length + close.length;
      const textless = alone && !!p && p.end === span!.at && /^<\/text:(p|h)>/.test(content.slice(after, after + 9));
      // A paragraph without text takes the run's properties as its own; a character style's
      // run it drops, as a marker style would set its line apart from what it shows.
      if (textless) {
        if (span!.style) ownParagraphProps(p!, span!.style);
        edits.push({ at: span!.at, to: after, text: '' });
        continue;
      }
      edits.push(alone ? { at: span!.at, to: m.index + m[0].length + close.length, text: '' } : { at: m.index, to: m.index + m[0].length, text: '' });
      const tag = p ? content.slice(p.at, p.end) : '';
      if (p && span?.style && !tag.includes('loext:marker-style-name=')) {
        const at = p.end - (tag.endsWith('/>') ? 2 : 1);
        edits.push({ at, to: at, text: ` loext:marker-style-name="${span.style}"` });
      }
    }
  }
  for (const e of edits.sort((a, b) => b.at - a.at)) content = content.slice(0, e.at) + e.text + content.slice(e.to);
  content = injectAutomaticStyles(content, minted.join(''));
  content = content.split(MKR).join('');
  if (!content.includes('xmlns:loext=')) {
    content = content.replace('<office:document-content ',
      '<office:document-content xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0" ');
  }
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Resolve FSZ sentinels (empty-line font size): per (source style, size) mint a style
// cloning the source's props plus that fo:font-size, reassign the block's style-name,
// and strip the sentinel. Mirrors applyPageBreaks.
function applyEmptyLineFontSizes(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(FSZ)) return odtBytes;

  const minted: string[] = [];
  const nameByKey = new Map<string, string>();
  let counter = 0;

  const sizeStyleFor = (source: string, size: string): string => {
    const key = `${source}|${size}`;
    const existing = nameByKey.get(key);
    if (existing) return existing;
    const name = `EF${++counter}`;
    nameByKey.set(key, name);
    const def = source ? findAutoStyle(content, source) : null;
    minted.push(def
      ? cloneStyleWithFontSize(def, name, size)
      : `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${source || 'Standard'}"><style:text-properties ${fontSizeProps(size)}/></style:style>`,
    );
    return name;
  };

  content = content.replace(
    new RegExp(`<text:(p|h)\\b([^>]*)>${FSZ}([^${FSZ}]*)${FSZ}`, 'g'),
    (_m, tag: string, attrs: string, size: string) => {
      const sm = /text:style-name="([^"]*)"/.exec(attrs);
      const name = sizeStyleFor(sm ? sm[1] : '', size);
      const newAttrs = sm
        ? attrs.replace(/text:style-name="[^"]*"/, `text:style-name="${name}"`)
        : ` text:style-name="${name}"${attrs}`;
      return `<text:${tag}${newAttrs}>`;
    },
  );
  // Drop any sentinels not consumed above (defensive — never legitimate text).
  content = content.replace(new RegExp(`${FSZ}[^${FSZ}]*${FSZ}`, 'g'), '');

  if (minted.length) {
    content = injectAutomaticStyles(content, minted.join(''));
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// A top-level paragraph's box spec for the PBX sentinel: bg|borderTop|Right|Bottom|Left,
// each the raw value (canonical border '<W>pt <line> #RRGGBB' is a valid fo:border) or '',
// then a widow flag, the right indent, a keep-with-next flag, the writing mode, a
// no-hyphenation flag, the paragraph's two language tags, an off-the-grid flag and the
// first-line and left indents in characters, then the gap to the rules, the join flag
// and the contextual spacing flag.
// '' when it needs none.
function paraBoxSpec(attrs: TiptapNode['attrs']): string {
  const s = paraStyleFromAttrs(attrs);
  const widow = s.widow === null ? '' : s.widow ? 'w1' : 'w0';
  const keepNext = typeof attrs?.keepNext === 'boolean';
  const keepLines = s.keepLines === null ? '' : s.keepLines ? 'g1' : 'g0';
  const noHyphen = attrs?.noHyphenation === true;
  const noSnap = attrs?.snapToGrid === false;
  const chars = s.indentFirstChars ?? '';
  const leftChars = s.indentChars ?? '';
  // odf-kit has a paragraph option for the left indent but none for the right one.
  // A count of characters goes in the same slot, in `ic`.
  const right = s.indentRightChars ? `${s.indentRightChars}ic`
    : s.indentRight != null ? `${s.indentRight}cm` : '';
  const wm = writingModeOf(s.dir);
  const lang = s.lang ?? '';
  const langAsian = s.langAsian ?? '';
  const contextual = typeof attrs?.contextualSpacing === 'boolean' ? (attrs.contextualSpacing ? 'c1' : 'c0') : '';
  const dropCap = dropCapSpec(attrs?.dropCap);
  if (!s.background && !s.borderTop && !s.borderRight && !s.borderBottom && !s.borderLeft && s.borderJoin == null && !widow && !right && !keepNext && !keepLines && !wm && !noHyphen && !lang && !langAsian && !noSnap && !chars && !leftChars && !contextual && !dropCap) return '';
  return [s.background, s.borderTop, s.borderRight, s.borderBottom, s.borderLeft]
    .map((v) => v ?? '')
    .concat(widow, right, keepNext ? (attrs?.keepNext ? 'k1' : 'k0') : '', keepLines, wm ?? '', noHyphen ? 'h0' : '', lang, langAsian, noSnap ? 's0' : '', chars ? `${chars}ic` : '', leftChars ? `${leftChars}ic` : '', s.borderPadding != null ? `${s.borderPadding}pt` : '', s.borderJoin == null ? '' : s.borderJoin ? 'j1' : 'j0', contextual, dropCap).join('|');
}

// A drop cap's slot of the box spec: lines, length (0 the first word), distance in cm and
// the URI-encoded character style, comma-separated.
function dropCapSpec(v: unknown): string {
  const cap = normalizeDropCap(v);
  return cap ? `${cap.lines},${cap.length},${cap.distance},${encodeURIComponent(cap.style ?? '')}` : '';
}

// <style:drop-cap>, which ODF puts after the tab stops inside the paragraph properties.
function withDropCap(style: string, spec: string): string {
  const [lines, length, distance, enc] = spec.split(',');
  const charStyle = decodeURIComponent(enc ?? '');
  const el = `<style:drop-cap style:lines="${lines}" style:length="${length === '0' ? 'word' : length}"`
    + `${Number(distance) ? ` style:distance="${distance}cm"` : ''}${charStyle ? ` style:style-name="${escapeXml(odfStyleName(charStyle))}"` : ''}/>`;
  const props = `<style:paragraph-properties>${el}</style:paragraph-properties>`;
  if (!/<style:paragraph-properties\b/.test(style)) {
    if (/^<style:style\b[^>]*\/>$/.test(style.trim())) return style.trim().replace(/\/>$/, `>${props}</style:style>`);
    return style.includes('<style:text-properties') ? style.replace('<style:text-properties', `${props}<style:text-properties`) : style.replace('</style:style>', `${props}</style:style>`);
  }
  if (/<style:paragraph-properties\b[^>]*\/>/.test(style)) return style.replace(/(<style:paragraph-properties\b[^>]*?)\s*\/>/, `$1>${el}</style:paragraph-properties>`);
  if (style.includes('</style:tab-stops>')) return style.replace('</style:tab-stops>', `</style:tab-stops>${el}`);
  return style.replace(/(<style:paragraph-properties\b[^>]*>)/, `$1${el}`);
}

function boxSpecToProps(spec: string): string {
  const [bg, bt, br, bb, bl, widow, marginRight, keepNext, keepLines, writingMode, , , , snap, firstChars, leftChars, pad, join, contextual] = spec.split('|');
  const props: string[] = [];
  if (bg) props.push(`fo:background-color="${bg}"`);
  for (const [v, side] of [[bt, 'top'], [br, 'right'], [bb, 'bottom'], [bl, 'left']] as const) {
    if (v) props.push(`fo:border-${side}="${v}"`);
    if (v && v !== 'none' && pad) props.push(`fo:padding-${side}="${padOn(pad.slice(0, -2), `border${side[0].toUpperCase()}${side.slice(1)}` as RuleSide)}pt"`);
  }
  if (join) props.push(`style:join-border="${join === 'j1'}"`);
  // LibreOffice writes 0/0 for "off"; the default style carries the 2 of "on".
  if (widow === 'w0') props.push('fo:orphans="0"', 'fo:widows="0"');
  if (widow === 'w1') props.push('fo:orphans="2"', 'fo:widows="2"');
  if (marginRight) props.push(`${marginRight.endsWith('ic') ? 'loext' : 'fo'}:margin-right="${marginRight}"`);
  if (keepNext === 'k1') props.push('fo:keep-with-next="always"');
  if (keepNext === 'k0') props.push('fo:keep-with-next="auto"');
  if (keepLines) props.push(`fo:keep-together="${keepLines === 'g1' ? 'always' : 'auto'}"`);
  if (writingMode) props.push(`style:writing-mode="${writingMode}"`);
  if (snap === 's0') props.push('style:snap-to-layout-grid="false"');
  if (firstChars) props.push(`loext:text-indent="${firstChars}"`);
  if (leftChars) props.push(`loext:margin-left="${leftChars}"`);
  if (contextual) props.push(`style:contextual-spacing="${contextual === 'c1'}"`);
  return props.join(' ');
}

// Add fo:* into a cloned style's <style:paragraph-properties> (which precedes text-props
// in ODF). Mirrors cloneStyleWithFontSize but for paragraph-properties.
function cloneStyleWithParaProps(def: string, newName: string, props: string): string {
  const s = def.replace(/style:name="[^"]*"/, `style:name="${newName}"`);
  if (!props) return s;
  if (/<style:paragraph-properties\b[^>]*\/>/.test(s))
    return s.replace(/<style:paragraph-properties\b([^>]*?)\s*\/>/, `<style:paragraph-properties$1 ${props}/>`);
  if (/<style:paragraph-properties\b/.test(s))
    return s.replace(/<style:paragraph-properties\b([^>]*)>/, `<style:paragraph-properties$1 ${props}>`);
  if (/^<style:style\b[^>]*\/>\s*$/.test(s))
    return s.replace(/\s*\/>\s*$/, `><style:paragraph-properties ${props}/></style:style>`);
  if (/<style:text-properties\b/.test(s))
    return s.replace(/<style:text-properties\b/, `<style:paragraph-properties ${props}/><style:text-properties`);
  return s.replace('</style:style>', `<style:paragraph-properties ${props}/></style:style>`);
}

// ---- named paragraph styles (styles/styleSheet.ts) --------------------------------

// Set or replace attributes on an element's opening tag.
function setTagAttrs(tag: string, attrs: Record<string, string>): string {
  let out = tag;
  for (const [name, value] of Object.entries(attrs)) {
    const re = new RegExp(`\\s${name}="[^"]*"`);
    out = re.test(out)
      ? out.replace(re, () => ` ${name}="${value}"`)
      : out.replace(/(\/?>)$/, (end) => ` ${name}="${value}"${end}`);
  }
  return out;
}

// Merge attributes into a style's <style:paragraph-properties>/<style:text-properties>,
// keeping whatever the producer already put there (language, keep-with-next, …).
function upsertProps(block: string, kind: 'paragraph' | 'text', attrs: Record<string, string>): string {
  if (!Object.keys(attrs).length) return block;
  const el = `style:${kind}-properties`;
  const open = new RegExp(`<${el}\\b[^>]*>`);
  const m = open.exec(block);
  if (m) return block.replace(open, setTagAttrs(m[0], attrs));
  const props = setTagAttrs(`<${el}/>`, attrs);
  // paragraph-properties precedes text-properties in ODF.
  if (kind === 'paragraph' && block.includes('<style:text-properties'))
    return block.replace('<style:text-properties', `${props}<style:text-properties`);
  if (/^<style:style\b[^>]*\/>$/.test(block.trim()))
    return block.trim().replace(/\/>$/, `>${props}</style:style>`);
  return block.replace('</style:style>', `${props}</style:style>`);
}

// A style's OWN properties as ODF attributes — the chain stays a chain in the file,
// so only what the style itself declares is written.
function ownStyleAttrs(style: { para: Record<string, unknown>; text: Record<string, unknown> }, inherited: ParaProps = {}, family?: string, sizePt?: number) {
  const p = style.para as Record<string, string | number | undefined>;
  const t = style.text as Record<string, string | number | boolean | undefined>;
  const para: Record<string, string> = {};
  if (p.textAlign) para['fo:text-align'] = String(p.textAlign);
  if (p.lineHeight != null) para['fo:line-height'] = normalizeLineHeight(p.lineHeight as string | number);
  // LibreOffice keeps the two vertical margins in one item: a style declaring only one
  // takes the default style's other, not its parent's, so the inherited one is spelled out.
  const before = p.spaceBefore ?? (p.spaceAfter != null ? inherited.spaceBefore ?? 0 : undefined);
  const after = p.spaceAfter ?? (p.spaceBefore != null ? inherited.spaceAfter ?? 0 : undefined);
  if (before != null) para['fo:margin-top'] = `${before}pt`;
  if (after != null) para['fo:margin-bottom'] = `${after}pt`;
  if (p.indent != null) para['fo:margin-left'] = `${p.indent}cm`;
  if (p.indentFirst != null) para['fo:text-indent'] = `${p.indentFirst}cm`;
  if (p.backgroundColor) para['fo:background-color'] = String(p.backgroundColor);
  const rules = rulesOver(p, inherited);
  for (const [key, side] of [['borderTop', 'top'], ['borderRight', 'right'], ['borderBottom', 'bottom'], ['borderLeft', 'left']] as const) {
    const v = rules[key];
    if (!v) continue;
    para[`fo:border-${side}`] = String(v);
    if (v === 'none') continue;
    // The gap to the rule, on the ruled sides only — fo:padding would ring the block.
    if (rules.borderPadding != null) para[`fo:padding-${side}`] = `${padOn(rules.borderPadding, key)}pt`;
  }
  if (style.para.borderJoin != null) para['style:join-border'] = String(style.para.borderJoin);
  const contextual = (style.para as ParaProps).contextualSpacing;
  if (typeof contextual === 'boolean') para['style:contextual-spacing'] = String(contextual);
  const own = style.para as ParaProps;
  if (own.indentRight != null) para['fo:margin-right'] = `${own.indentRight}cm`;
  if (typeof own.keepNext === 'boolean') para['fo:keep-with-next'] = own.keepNext ? 'always' : 'auto';
  if (typeof own.keepLines === 'boolean') para['fo:keep-together'] = own.keepLines ? 'always' : 'auto';
  if (typeof own.widowControl === 'boolean') para['fo:widows'] = para['fo:orphans'] = own.widowControl ? '2' : '0';
  if (typeof own.pageBreakBefore === 'boolean') para['fo:break-before'] = own.pageBreakBefore ? 'page' : 'auto';
  const text: Record<string, string> = {};
  // A style's own languages (both slots); a block in another states its own.
  if (t.lang || t.langAsian) Object.assign(text, langPairAttrs({ lang: t.lang, langAsian: t.langAsian }));
  if (t.fontFamily) {
    // The registry holds the on-screen family; the file declares its metric twin.
    const font = escapeXml(twinFontName(String(t.fontFamily)));
    text['style:font-name'] = font;
    text['style:font-name-complex'] = font;
  }
  // Features ride the font name (utils/fontFeatures.ts), so the style names its family.
  if (normalizeFeatures(t.fontFeatures)) {
    const font = escapeXml(joinFontName(twinFontName(String(t.fontFamily ?? family ?? ODFKIT_DEFAULT_FONT)), t.fontFeatures));
    text['style:font-name'] = font;
    text['style:font-name-complex'] = font;
  }
  // The asian slot only where the style names one; otherwise it inherits it.
  if (t.fontFamilyAsian) text['style:font-name-asian'] = escapeXml(twinFontName(String(t.fontFamilyAsian)));
  if (t.fontSizePt != null) {
    const size = `${t.fontSizePt}pt`;
    text['fo:font-size'] = size;
    text['style:font-size-asian'] = size;
    text['style:font-size-complex'] = size;
  }
  if (t.letterSpacingPt != null) text['fo:letter-spacing'] = t.letterSpacingPt ? `${t.letterSpacingPt}pt` : 'normal';
  if (t.kerning != null) text['style:letter-kerning'] = String(t.kerning);
  if (t.bold != null) text['fo:font-weight'] = t.bold ? 'bold' : 'normal';
  if (t.italic != null) text['fo:font-style'] = t.italic ? 'italic' : 'normal';
  if (t.underline != null) Object.assign(text, odfStyleLine(style.text.underline, 'underline'));
  if (t.strike != null) Object.assign(text, odfStyleLine(style.text.strike, 'line-through'));
  if (t.color === AUTO_COLOR) text['style:use-window-font-color'] = 'true';
  else if (t.color) text['fo:color'] = String(t.color);
  if (t.caps === 'smallCaps') text['fo:font-variant'] = 'small-caps';
  else if (t.caps) text['fo:text-transform'] = String(t.caps);
  else if (t.caps === false) Object.assign(text, { 'fo:text-transform': 'none', 'fo:font-variant': 'normal' });
  Object.assign(text, effectsToOdf(t));
  for (const [k, v] of Object.entries(eastAsianToOdf(t as EastAsianProps))) text[k] = escapeXml(v);
  if (isEmphasis(t.emphasis)) text['style:text-emphasize'] = t.emphasis;
  else if (t.emphasis === false) text['style:text-emphasize'] = 'none';
  Object.assign(text, charBoxToOdf(style.text as TextProps, sizePt));
  return { para, text };
}

// A style's width, raise (ODF's percent of its size) or superscript, box and highlight,
// with their offs (100%, 0%, none, transparent).
function charBoxToOdf(t: TextProps, sizePt = t.fontSizePt ?? DEFAULT_FONT_SIZE_PT): Record<string, string> {
  const out: Record<string, string> = {};
  const scale = normalizeTextScale(t.textScale);
  if (scale) out['style:text-scale'] = `${scale}%`;
  if (t.vertAlign === 'superscript' || t.vertAlign === 'subscript') out['style:text-position'] = `${t.vertAlign === 'superscript' ? 'super' : 'sub'} 58%`;
  else if (typeof t.textPosition === 'number' && Number.isFinite(t.textPosition)) out['style:text-position'] = `${Math.round((t.textPosition / sizePt) * 10000) / 100}% 100%`;
  else if (t.vertAlign === 'baseline') out['style:text-position'] = '0% 100%';
  const box = parseBorderAttr(t.textBorder ?? null);
  if (box === 'none') out['loext:border'] = 'none';
  else if (box) {
    out['loext:border'] = `${box.widthPt}pt ${box.line} ${box.color}`;
    if (typeof t.textBorderPadding === 'number') out['loext:padding'] = `${t.textBorderPadding}pt`;
  }
  const hl = normalizeColor(t.highlight);
  if (hl) out['fo:background-color'] = hl;
  return out;
}

// Attributes the style model owns: dropped from a producer's block before the style's
// own values go in, so anything the style leaves open really comes from its parent.
const MANAGED_STYLE_ATTRS = [
  'fo:margin-top', 'fo:margin-bottom', 'fo:margin-left', 'fo:margin-right', 'fo:text-align', 'fo:line-height', 'fo:break-before',
  'fo:background-color', 'fo:border-top', 'fo:border-right', 'fo:border-bottom', 'fo:border-left',
  'fo:font-size', 'style:font-size-asian', 'style:font-size-complex',
  'fo:font-weight', 'style:font-weight-asian', 'style:font-weight-complex',
  'fo:font-style', 'style:font-style-asian', 'style:font-style-complex',
  'style:text-underline-style', 'style:text-line-through-style', 'style:text-underline-type', 'style:text-underline-width',
  'style:text-underline-mode', 'style:text-underline-color', 'style:text-line-through-type', 'style:text-line-through-width',
  'style:text-line-through-mode', 'style:text-line-through-color', 'fo:color', 'style:use-window-font-color',
  'style:font-name', 'style:font-name-asian', 'style:font-name-complex',
];

// A line (a style's TextProps value or a run's mark) in ODF's attributes, all of them
// stated, as a child style's or a run's line replaces the whole inherited one: shape, double
// as the type, thick as a bold width, words only as skipping white space, the colour.
function odfStyleLine(v: unknown, kind: 'underline' | 'line-through'): Record<string, string> {
  const l = styleLine(v);
  if (!l) return { [`style:text-${kind}-style`]: 'none' };
  const u = kind === 'underline';
  return {
    [`style:text-${kind}-style`]: (l.style && ODF_LINE_STYLE[l.style]) || 'solid',
    [`style:text-${kind}-type`]: l.style === 'double' ? 'double' : 'single',
    [`style:text-${kind}-width`]: u && l.bold ? 'bold' : 'auto',
    [`style:text-${kind}-mode`]: u && l.words ? 'skip-white-space' : 'continuous',
    [`style:text-${kind}-color`]: (u && l.color) || 'font-color',
  };
}

function stripManagedProps(block: string): string {
  let out = block;
  for (const attr of MANAGED_STYLE_ATTRS) out = out.replace(new RegExp(`\\s${attr}="[^"]*"`, 'g'), '');
  return out;
}

// Write the document's named paragraph styles into styles.xml: merge into the blocks
// odf-kit already emits (Standard, Heading, Heading_20_N), append the rest. The parent
// chain is preserved, so LibreOffice/Word show them as real, inheriting styles.
function applyNamedStyles(styles: string, sheet: StyleSheet, usedTables: Set<string> = new Set(), usedLists: Set<string> = new Set(), content = ''): string {
  const added: string[] = [];
  // Table styles: ODF's table family carries no banding, so the name is all that travels
  // (the look is baked into the cells). An empty style block is enough to make it real.
  for (const name of usedTables) {
    const odfName = odfStyleName(name);
    if (findAutoStyle(styles, odfName)) continue;
    added.push(setTagAttrs('<style:style/>', {
      'style:name': odfName, 'style:family': 'table', 'style:display-name': escapeXml(name),
    }));
  }
  // List styles are their own element, not a style:style family; the referenced ones
  // get their full 10-level definition (there is no parent chain to lean on).
  // One nothing uses stays, as a template's own paragraph style does.
  for (const name of new Set([...usedLists, ...Object.values(sheet.list ?? {}).filter((l) => !l.builtin).map((l) => l.name)])) {
    const style = sheet.list?.[name];
    if (!style || styles.includes(`<text:list-style style:name="${escapeXml(odfStyleName(name))}"`)) continue;
    added.push(buildNamedListStyleXml(style));
  }
  // Character styles are the same shape, family "text" and text props only.
  for (const style of Object.values(sheet.character ?? {})) {
    const odfName = odfStyleName(style.name);
    const { text } = ownStyleAttrs(style, {}, resolveStyle(sheet, style.name, 'character').text.fontFamily, resolveStyle(sheet, style.name, 'character').text.fontSizePt);
    if (!Object.keys(text).length && isProductStyle('character', style.name) && !Object.values(sheet.character).some((c) => c.parent === style.name)
      && !content.includes(`style-name="${odfName}"`)) continue;
    if (findAutoStyle(styles, odfName)) continue;
    const attrs: Record<string, string> = {
      'style:name': odfName, 'style:family': 'text', 'style:display-name': escapeXml(style.name),
      ...(style.hidden ? { 'loext:hidden': 'true' } : {}),
      ...(style.parent && style.parent !== style.name && sheet.character[style.parent] ? { 'style:parent-style-name': odfStyleName(style.parent) } : {}),
    };
    added.push(upsertProps(`${setTagAttrs('<style:style/>', attrs).replace('/>', '>')}</style:style>`, 'text', text));
  }
  for (const style of Object.values(sheet.paragraph)) {
    const odfName = odfStyleName(style.name);
    const { para, text } = ownStyleAttrs(style, style.parent ? resolveStyle(sheet, style.parent, 'paragraph').para : {}, resolveStyle(sheet, style.name, 'paragraph').text.fontFamily, resolveStyle(sheet, style.name, 'paragraph').text.fontSizePt);
    Object.assign(para, directionProps(exportIndexDirs.get(style.name), !!resolveStyle(sheet, style.name).para.textAlign));
    // A heading keeps with the next block in the editor unless it says otherwise itself
    // (pageBreaks.ts), whatever style a file gave it — LibreOffice has to be told.
    if (style.outlineLevel && style.outlineLevel <= 5 && resolveStyle(sheet, style.name).para.keepNext !== false) para['fo:keep-with-next'] = 'always';
    const existing = findAutoStyle(styles, odfName);
    if (existing) {
      let block = stripManagedProps(existing);
      if (style.parent) block = block.replace(/^<style:style\b[^>]*?(\/?)>/, (tag) =>
        setTagAttrs(tag, { 'style:parent-style-name': odfStyleName(style.parent!) }));
      // The next style may have been changed since import; none means the style itself.
      block = block.replace(/^<style:style\b[^>]*?(\/?)>/, (tag) => style.next
        ? setTagAttrs(tag, { 'style:next-style-name': odfStyleName(style.next) })
        : tag.replace(/\sstyle:next-style-name="[^"]*"/, ''));
      block = withStyleTabStops(upsertProps(upsertProps(block, 'paragraph', para), 'text', text), style.para.tabStops);
      styles = styles.replace(existing, block);
      continue;
    }
    const attrs: Record<string, string> = {
      'style:name': odfName, 'style:family': 'paragraph', 'style:display-name': escapeXml(style.name),
      ...(style.hidden ? { 'loext:hidden': 'true' } : {}),
    };
    if (style.parent) attrs['style:parent-style-name'] = odfStyleName(style.parent);
    if (style.next) attrs['style:next-style-name'] = odfStyleName(style.next);
    if (exportChapterStyles.has(style.name)) attrs['style:list-style-name'] = 'Outline';
    if (style.numLevel && furtherListName(sheet, style.numLevel)) {
      const level = style.numLevel - listBase(style.numLevel);
      attrs['style:list-style-name'] = escapeXml(furtherListName(sheet, style.numLevel)!);
      if (level > 1) attrs['style:list-level'] = String(level);
    }
    let block = `${setTagAttrs('<style:style/>', attrs).replace('/>', '>')}</style:style>`;
    block = withStyleTabStops(upsertProps(upsertProps(block, 'paragraph', para), 'text', text), style.para.tabStops);
    added.push(block);
  }
  outlineLists(sheet.outline).forEach((levels, list) => { if (levels) added.push(outlineStyleXml(sheet, levels, list)); });
  return added.length ? styles.replace('</office:styles>', `${added.join('')}</office:styles>`) : styles;
}

// The document's chapter numbering. LibreOffice keeps it in one <text:outline-style>
// beside the named styles, and numbers a text:h from it with no markup on the heading.
// A further list (`list` > 0) is a list style the headings' own styles name.
function outlineStyleXml(sheet: StyleSheet, outline: OutlineNumbering, list: number): string {
  const el = list ? 'text:list-level-style-number' : 'text:outline-level-style';
  const levels: string[] = [];
  let labels = '';
  outline.forEach((level, i) => {
    if (!showsLabel(level)) return;
    const attrs: Record<string, string> = {
      'text:level': String(i + 1),
      'style:num-format': level.format === 'none' ? '' : level.format,
      'style:num-suffix': escapeXml(level.suffix),
    };
    if (level.format === 'aa' || level.format === 'AA') {
      attrs['style:num-format'] = level.format[0];
      attrs['style:num-letter-sync'] = 'true';
    }
    if (level.prefix) attrs['style:num-prefix'] = escapeXml(level.prefix);
    if (level.displayLevels > 1) attrs['text:display-levels'] = String(level.displayLevels);
    const own = level.displayLevels && level.format !== 'none' ? ownChain(level.numChain, i + 1) : null;
    if (own) attrs['loext:num-list-format'] = escapeXml(level.prefix + own + level.suffix);
    if (level.displayLevels === 0 && level.format !== 'none') attrs['loext:num-list-format'] = escapeXml(level.prefix + level.suffix);
    if (level.legal) attrs['loext:is-legal'] = 'true';
    if (level.start !== 1) attrs['text:start-value'] = String(level.start);
    if (level.charStyle) attrs['text:style-name'] = escapeXml(odfStyleName(level.charStyle));
    // A look the character style does not give itself takes a named style over it.
    const look = labelTextAttrs(level.labelText ?? {});
    const named = level.charStyle ? labelTextAttrs(resolveStyle(sheet, level.charStyle, 'character').text) : {};
    if (Object.entries(look).some(([key, value]) => named[key] !== value)) {
      attrs['text:style-name'] = `LMK_Outline_${list * MAX_OUTLINE_LEVELS + i + 1}`;
      labels += upsertProps(`${setTagAttrs('<style:style/>', {
        'style:name': attrs['text:style-name'], 'style:family': 'text',
        ...(level.charStyle ? { 'style:parent-style-name': escapeXml(odfStyleName(level.charStyle)) } : {}),
      }).replace('/>', '>')}</style:style>`, 'text', look);
    }
    const tag = setTagAttrs(`<${el}/>`, attrs);
    const pos = outlineLevelPositionXml(level);
    levels.push(pos ? `${tag.replace('/>', '>')}${pos}</${el}>` : tag);
  });
  return list ? `${labels}<text:list-style style:name="${escapeXml(furtherListName(sheet, list * MAX_OUTLINE_LEVELS + 1)!)}">${levels.join('')}</text:list-style>`
    : `${labels}<text:outline-style style:name="Outline">${levels.join('')}</text:outline-style>`;
}

// The list style of the further list a level belongs to: the file's name for it, unless a
// list style of the document has that one. Null for a level nothing defines.
function furtherListName(sheet: StyleSheet, level: number): string | null {
  const base = listBase(level), first = sheet.outline?.[base];
  if (!base || !first) return null;
  const taken = (n: string) => n === 'Outline' || Object.keys(sheet.list).some((l) => odfStyleName(l) === n);
  return first.listName && !taken(first.listName) ? first.listName : `HeadingList${base / MAX_OUTLINE_LEVELS}`;
}

const labelTextAttrs = (text: TextProps): Record<string, string> =>
  ownStyleAttrs({ para: {}, text }, {}, text.fontFamily, text.fontSizePt).text;

// Where the level puts its label — the label-alignment mode both products write today.
// A level the file gave no position keeps none, so nothing is invented for it.
function outlineLevelPositionXml(level: OutlineLevel): string {
  const indent = level.indentCm ?? 0;
  const first = level.firstIndentCm ?? 0;
  const tab = level.tabCm ?? null;
  const align = labelAlignOf(level);
  if (!indent && !first && tab == null && !align) return '';
  const attrs: Record<string, string> = {
    'text:label-followed-by': tab == null ? 'nothing' : 'listtab',
    'fo:text-indent': `${first}cm`,
    'fo:margin-left': `${indent}cm`,
  };
  if (tab != null) attrs['text:list-tab-stop-position'] = `${tab}cm`;
  return `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"${align ? ` fo:text-align="${align === 'right' ? 'end' : align}"` : ''}>`
    + `${setTagAttrs('<style:list-level-label-alignment/>', attrs)}</style:list-level-properties>`;
}

// Resolve STY sentinels: point each marked block at its named style — directly when it
// carries no direct formatting, else via a clone of its automatic style whose parent
// becomes the named one (so hard formatting keeps overriding the style, as in LO).
function applyParagraphStyles(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(STY)) return odtBytes;

  const minted: string[] = [];
  const nameByKey = new Map<string, string>();
  let counter = 0;

  const styleFor = (source: string, styleName: string): string => {
    // The sentinel carries the name as serialized text, so its XML escapes come off first.
    const odfName = odfStyleName(unescapeXml(styleName));
    const auto = source ? findAutoStyle(content, source) : null;
    if (!auto) return odfName; // no direct formatting: reference the style itself
    const key = `${source}|${odfName}`;
    const existing = nameByKey.get(key);
    if (existing) return existing;
    const name = `PS${++counter}`;
    nameByKey.set(key, name);
    minted.push(
      auto
        .replace(/style:name="[^"]*"/, `style:name="${name}"`)
        .replace(/^<style:style\b[^>]*?(\/?)>/, (tag) =>
          setTagAttrs(tag, { 'style:parent-style-name': odfName })),
    );
    return name;
  };

  // Anchored right after the opening tag (where the sentinel is emitted): a scan to the
  // closing tag would start at a text box's anchor paragraph and steal the first box
  // child's sentinel — nested <text:p> (box children, note bodies) make spans unsafe.
  content = content.replace(
    new RegExp(`<text:(p|h)\\b((?:[^>]*[^/>])?)>${STY}([^${STY}]*)${STY}`, 'g'),
    (_m, tag: string, attrs: string, styleName: string) => {
      const srcM = /text:style-name="([^"]*)"/.exec(attrs);
      const name = styleFor(srcM ? srcM[1] : '', styleName);
      const newAttrs = srcM
        ? attrs.replace(/text:style-name="[^"]*"/, `text:style-name="${name}"`)
        : ` text:style-name="${name}"${attrs}`;
      return `<text:${tag}${newAttrs}>`;
    },
  );
  content = content.replace(new RegExp(`${STY}[^${STY}]*${STY}`, 'g'), '');

  if (minted.length) {
    content = injectAutomaticStyles(content, minted.join(''));
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Resolve PBX sentinels: per (source style, box spec) mint a paragraph style cloning the
// source plus fo:background-color/fo:border-*, reassign the block, and strip the sentinel.
// Mirrors applyEmptyLineFontSizes; runs after it so an empty line's FSZ is already resolved.
function applyParagraphBoxes(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(PBX)) return odtBytes;

  const minted: string[] = [];
  const nameByKey = new Map<string, string>();
  let counter = 0;

  const boxStyleFor = (source: string, spec: string): string => {
    const key = `${source}|${spec}`;
    const existing = nameByKey.get(key);
    if (existing) return existing;
    const name = `PB${++counter}`;
    nameByKey.set(key, name);
    const props = boxSpecToProps(spec);
    const def = source ? findAutoStyle(content, source) : null;
    let style = def
      ? cloneStyleWithParaProps(def, name, props)
      : `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${source || 'Standard'}">${props ? `<style:paragraph-properties ${props}/>` : ''}</style:style>`;
    // ODF counts fo:hyphenate as a *text* property — in paragraph-properties LibreOffice
    // ignores it and drops it on the next save.
    if (spec.split('|')[10] === 'h0') style = upsertProps(style, 'text', { 'fo:hyphenate': 'false' });
    const cap = spec.split('|')[19];
    if (cap) style = withDropCap(style, cap);
    // The language is a text property too; LibreOffice passes it on to the runs.
    const langs = langPairAttrs({ lang: spec.split('|')[11], langAsian: spec.split('|')[12] });
    if (Object.keys(langs).length) style = upsertProps(style, 'text', langs);
    minted.push(style);
    return name;
  };

  // Anchored right after the opening tag, over an optional STY run (its pass runs later;
  // emission order is FSZ STY PBX). A scan to the closing tag would start at a text box's
  // anchor paragraph and steal the first box child's sentinel.
  content = content.replace(
    new RegExp(`<text:(p|h)\\b((?:[^>]*[^/>])?)>((?:${STY}[^${STY}]*${STY})?)${PBX}([^${PBX}]*)${PBX}`, 'g'),
    (_m, tag: string, attrs: string, sty: string, spec: string) => {
      const srcM = /text:style-name="([^"]*)"/.exec(attrs);
      const name = boxStyleFor(srcM ? srcM[1] : '', spec);
      const newAttrs = srcM
        ? attrs.replace(/text:style-name="[^"]*"/, `text:style-name="${name}"`)
        : ` text:style-name="${name}"${attrs}`;
      return `<text:${tag}${newAttrs}>${sty}`;
    },
  );
  // Drop any sentinels not consumed above (defensive — never legitimate text).
  content = content.replace(new RegExp(`${PBX}[^${PBX}]*${PBX}`, 'g'), '');

  if (minted.length) {
    content = injectAutomaticStyles(content, minted.join(''));
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// odf-kit always emits ordered lists as "1." at every level. This rewrites the
// matching L# list style per level: the depth-default cycle (1. → a. → i.), explicit
// listStyleType attrs, or the multilevel chain (decimal + text:display-levels).
// `chain`: the levels the label shows (`numChain`) where its place does not say it.
// `digits`: a chain's labels show the number in digits all the same; `counts`: what a level
// showing none counts in there.
type OrderedFmt = { numFormat: string; numSuffix: string; numPrefix?: string; chain?: string; digits?: boolean; counts?: string };
// A bullet is one code point in ODF, so the selector of a coloured emoji stays out.
const odfBullet = (char: string): string => escapeXml(char.replace(/\ufe0f/g, ''));
// A level's number and the label text around it: style:num-prefix only where there is one.
// A level of a chain that shows no number still counts for the levels below, which
// LibreOffice reads from a list format without a number.
const levelLabelAttrs = (f: OrderedFmt, chained: boolean): string => {
  const counts = !f.numFormat && chained;
  if (!f.numFormat && !f.numPrefix && !f.numSuffix) f = { ...f, numSuffix: EMPTY_LABEL };
  return `${odfNumFormatAttrs(counts ? f.counts ?? '1' : f.numFormat)}${f.numPrefix ? ` style:num-prefix="${escapeXml(f.numPrefix)}"` : ''} style:num-suffix="${escapeXml(f.numSuffix)}"`
    + (counts ? ` loext:num-list-format="${escapeXml((f.numPrefix ?? '') + f.numSuffix)}"` : '');
};
const sameFmt = (a: OrderedFmt, b: OrderedFmt): boolean =>
  a.numFormat === b.numFormat && a.numSuffix === b.numSuffix && (a.numPrefix ?? '') === (b.numPrefix ?? '') && a.chain === b.chain && !a.digits === !b.digits && a.counts === b.counts;
type OlStyleFix = { fmts: OrderedFmt[]; multilevel: boolean };

const DEFAULT_ORDERED_FMTS: OrderedFmt[] = Array.from({ length: MAX_LIST_LEVELS }, (_, i) => {
  const d = effectiveOrderedDef(null, i);
  return { numFormat: d.numFormat, numSuffix: d.numSuffix };
});
const MULTILEVEL_FMTS: OrderedFmt[] = Array.from({ length: MAX_LIST_LEVELS }, () => ({ numFormat: '1', numSuffix: '.' }));
// The levels of a multilevel list: its own look on top ("Article I."), below it each level's
// text around the chain ("1.1" as against "1.1."), the first list met at a depth deciding.
// A list naming the levels it shows is counted by its outermost list's style, so there that
// one holds every level, a plain sub-list's included.
function chainFmts(list: TiptapNode, style: ListStyle | null, startDepth = 1, base = MULTILEVEL_FMTS): OrderedFmt[] {
  const fmts = [...base];
  const all = hasNumChain(list);
  const seen = new Set<number>();
  const walk = (node: TiptapNode, depth: number) => {
    if (depth > fmts.length) return;
    if (!seen.has(depth)) {
      seen.add(depth);
      fmts[depth - 1] = depth === startDepth ? effOrderedFmt(node, ROOT_ORDERED_CYCLE, style, depth) : chainFmt(node, style, depth);
    }
    for (const item of node.content ?? []) {
      for (const child of item.content ?? []) {
        const key = child.attrs?.listStyleType;
        if (child.type === 'orderedList' && (all || !key || key === 'multilevel' || key === NO_NUMBER)) walk(child, depth + 1);
      }
    }
  };
  walk(list, startDepth);
  return fmts;
}
// A list's own level inside a chain: digits, or the fixed text it shows instead.
function chainFmt(list: TiptapNode, style: ListStyle | null, depth: number): OrderedFmt {
  const eff = effectiveListLevel(list.attrs ?? {}, true, style, depth);
  const fixed = eff.listStyleType === NO_NUMBER;
  if (eff.listStyleType && eff.listStyleType !== 'multilevel' && !fixed) return { ...effOrderedFmt(list, ROOT_ORDERED_CYCLE, style, depth), chain: `%${depth}%` };
  const format = chainNumFormat(eff.chainFormat);
  return { numFormat: fixed ? '' : format, ...(fixed && format !== '1' ? { counts: format } : {}), numSuffix: eff.numSuffix ?? (fixed ? '' : '.'), ...(eff.numPrefix ? { numPrefix: eff.numPrefix } : {}), ...(eff.numChain ? { chain: eff.numChain } : {}) };
}
const isListJson = (n: TiptapNode) => n.type === 'orderedList' || n.type === 'bulletList';
const hasNumChain = (list: TiptapNode): boolean => !!list.attrs?.numChain
  || !!list.content?.some((item) => item.content?.some((c) => isListJson(c) && hasNumChain(c)));

// The document with every level of a list that names the levels it shows (`numChain`)
// saying what it counts in, instead of taking it from the lists around it.
function statedChains(node: TiptapNode, within?: TiptapNode): TiptapNode {
  if (!node.content?.length) return node;
  const inner = { ...node, content: node.content.map((c) => statedChains(c, node)) };
  if (!isListJson(node) || within?.type === 'listItem' || node.attrs?.listStyleName || !hasNumChain(node)) return inner;
  const state = (list: TiptapNode, depth: number, cycle: OrderedCycle, chained: boolean): TiptapNode => {
    const ordered = list.type === 'orderedList';
    const { listStyleType: type, numChain } = effectiveListLevel(list.attrs ?? {}, ordered, null, depth);
    const joins = ordered && !numChain && (type === 'multilevel' || (!type && chained));
    const attrs = joins && depth > 1 ? { listStyleType: null, numChain: chainOf(1, depth) } : ordered && !type && !joins ? { listStyleType: defaultOrderedTypeAt(cycle) } : null;
    const below = ordered && (joins || (chained && (!!numChain || type === NO_NUMBER)));
    const next = childCycle(cycle, joins ? 'multilevel' : type, ordered);
    return { ...list, ...(attrs ? { attrs: { ...list.attrs, ...attrs } } : {}), content: list.content?.map((item) =>
      ({ ...item, content: item.content?.map((c) => (isListJson(c) ? state(c, depth + 1, next, below) : c)) })) };
  };
  return state(inner, 1, ROOT_ORDERED_CYCLE, false);
}
// LibreOffice's name for a level showing its whole chain in digits, or for the levels it
// names, which only its own list format says where they are not the last ones.
const chainAttrs = (level: number, fmts: OrderedFmt[], chained: boolean): string => {
  const shown = shownLevelsAttrs(level, fmts[level - 1], chained);
  const levels = shown ? chainLevels(ownChain(fmts[level - 1].chain, level) ?? chainOf(1, level)) : [];
  return levels.some((l) => fmts[l - 1]?.digits) ? `${shown} loext:is-legal="true"` : shown;
};
function shownLevelsAttrs(level: number, f: OrderedFmt | undefined, chained: boolean): string {
  if (level < 2 || !f?.numFormat) return '';
  const own = ownChain(f.chain, level);
  if (!own) return chained ? ` text:display-levels="${level}"` : '';
  const count = chainLevels(own).length;
  return count < 2 ? '' : ` text:display-levels="${count}" loext:num-list-format="${escapeXml(`${f.numPrefix ?? ''}${own}${f.numSuffix}`)}"`;
}
// The default bullet of each of ODF's ten levels: the depth cycle, repeated.
const LEVEL_BULLETS = Array.from({ length: MAX_LIST_LEVELS }, (_, i) => defaultBulletChar(i));

// Effective numbering of an ordered list at a cycle position: its attr, else the
// cycle default (re-anchoring slot + suffix at explicit styles; 'multilevel' handled
// by the callers).
// The named list style governing a top-level list (null = none, or an unknown name).
function listStyleOf(list: TiptapNode): ListStyle | null {
  const name = list.attrs?.listStyleName;
  return typeof name === 'string' && name ? exportSheet.list?.[name] ?? null : null;
}

// Every list style a list still refers to by name, wherever it stands: a cell's, a box's,
// a header's or a note's list needs its definition in the file as a body list does.
function namedListsIn(part: unknown, out = new Set<string>()): Set<string> {
  if (!part || typeof part !== 'object') return out;
  const node = part as TiptapNode;
  if (node.attrs?.listStyleName) {
    const style = listStyleOf(node);
    if (style && !listStyleOverridden(node)) out.add(style.name);
  }
  for (const child of Object.values(part)) namedListsIn(child, out);
  return out;
}

// The list's numbering key after its style: node attr ?? style level ?? null.
function effOrderedKey(list: TiptapNode, style: ListStyle | null, depth: number): string | null {
  return effectiveListLevel(list.attrs ?? {}, list.type === 'orderedList', style, depth).listStyleType;
}

function effOrderedFmt(list: TiptapNode, cycle: OrderedCycle, style: ListStyle | null = null, depth = 0): OrderedFmt {
  const eff = effectiveListLevel(list.attrs ?? {}, list.type === 'orderedList', style, depth);
  const key = eff.listStyleType;
  const def = effectiveOrderedDefAt(eff.chainTop ?? (key === 'multilevel' ? 'decimal' : key), cycle);
  const below = chainNumFormat(eff.chainFormat);
  const numFormat = key === 'multilevel' && !eff.chainTop ? below : def.numFormat;
  return {
    numFormat,
    ...(numFormat && numFormat !== '1' && below === '1' ? { digits: true } : {}),
    ...(!numFormat && below !== '1' ? { counts: below } : {}),
    numSuffix: eff.numSuffix ?? def.numSuffix,
    ...(eff.numPrefix ? { numPrefix: eff.numPrefix } : {}),
    ...(eff.numChain ? { chain: eff.numChain } : {}),
  };
}

// Whether a list opens a chain: its own type, or its style's, whose top may show no number,
// or a list inside that names the levels it shows.
const startsChain = (list: TiptapNode, style: ListStyle | null, depth: number): boolean => {
  const { listStyleType: key, numChain } = effectiveListLevel(list.attrs ?? {}, list.type === 'orderedList', style, depth);
  return (key === 'multilevel' && !numChain) || (depth === 1 && hasNumChain(list)) || (key === NO_NUMBER && !!style?.multilevel && !list.attrs?.listStyleType);
};

// What a list node at a depth renders under its style — the style's level decides the
// kind (a number level numbers a <ul>); only past the levels the species does.
type LevelKind = 'bullet' | 'number';
function effListKind(list: TiptapNode, style: ListStyle | null, depth: number): LevelKind {
  return effectiveListLevel(list.attrs ?? {}, list.type === 'orderedList', style, depth).kind;
}

// Per-level numbering for a list subtree — same DFS-first model as bulletCharVector,
// threading each list's cycle position down so nested defaults advance past their parent.
function orderedFmtVector(list: TiptapNode, startDepth: number, base: OrderedFmt[], startCycle: OrderedCycle, style: ListStyle | null = null): OrderedFmt[] {
  const vec = [...base];
  const seen = new Set<number>();
  const walk = (node: TiptapNode, depth: number, cycle: OrderedCycle) => {
    if (depth > vec.length) return;
    if (effListKind(node, style, depth) === 'number' && !seen.has(depth)) {
      seen.add(depth);
      vec[depth - 1] = effOrderedFmt(node, cycle, style, depth);
    }
    const cChild = childCycle(cycle, effOrderedKey(node, style, depth), effListKind(node, style, depth) === 'number');
    for (const item of node.content ?? []) {
      if (item.type !== 'listItem') continue;
      for (const child of item.content ?? []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') walk(child, depth + 1, cChild);
      }
    }
  };
  walk(list, startDepth, startCycle);
  return vec;
}

// A named style's level of the other kind than the L# clone's element (a <ul> whose
// depth the style numbers, or the reverse): that level element must switch species,
// with the effective format/char baked in — the passes below only patch matching kinds.
type LevelKindFix = { kind: LevelKind; fmt: OrderedFmt; char: string; displayLevels: number; chained: boolean; fmts: OrderedFmt[] };

// What a named style's level shows, a chain's levels being digits.
function styleLevelFmt(style: ListStyle, level: number): OrderedFmt {
  const def = style.levels[level - 1];
  const chained = levelInChain(style, level);
  const chain = style.multilevel ? ownChain(def?.numChain, level) : null;
  const top = chained && level === 1 ? def?.chainTop : undefined;
  const type = orderedTypeDef(top ?? (chained ? 'decimal' : def?.numType ?? 'decimal'));
  const below = chainNumFormat(def?.chainFormat);
  const numFormat = chained && !top ? below : type.numFormat;
  return { numFormat, ...(numFormat && numFormat !== '1' && below === '1' ? { digits: true } : {}), ...(!numFormat && below !== '1' ? { counts: below } : {}), numSuffix: def?.numSuffix ?? type.numSuffix, ...(def?.numPrefix ? { numPrefix: def.numPrefix } : {}), ...(chain ? { chain } : {}) };
}

function collectListLevelKinds(doc: TiptapNode, result: (LevelKindFix | null)[][]): void {
  for (const child of doc.content ?? []) {
    if (child.type !== 'bulletList' && child.type !== 'orderedList') continue;
    const style = listStyleOf(child);
    const fixes: (LevelKindFix | null)[] = [];
    if (style) {
      const topOrdered = child.type === 'orderedList';
      const fixAt = (kind: LevelKind, fmt: OrderedFmt, char: string, displayLevels: number): LevelKindFix | null =>
        (kind === 'number') === topOrdered ? null : { kind, fmt, char, displayLevels, chained: !!style.multilevel, fmts: style.levels.map((_, i) => styleLevelFmt(style, i + 1)) };
      const walk = (list: TiptapNode, depth: number, cycle: OrderedCycle) => {
        if (depth > MAX_LIST_LEVELS) return;
        if (fixes[depth - 1] === undefined) {
          const eff = effectiveListLevel(list.attrs ?? {}, list.type === 'orderedList', style, depth);
          fixes[depth - 1] = fixAt(eff.kind, effOrderedFmt(list, cycle, style, depth), effBulletChar(list, depth, style),
            eff.listStyleType === 'multilevel' && depth > 1 ? depth : 1);
        }
        const cChild = childCycle(cycle, effOrderedKey(list, style, depth), effListKind(list, style, depth) === 'number');
        for (const item of list.content ?? []) {
          if (item.type !== 'listItem') continue;
          for (const inner of item.content ?? []) {
            if (inner.type === 'bulletList' || inner.type === 'orderedList') walk(inner, depth + 1, cChild);
          }
        }
      };
      walk(child, 1, ROOT_ORDERED_CYCLE);
      // Depths the document never reaches still follow the style, so the clone stays
      // the full definition.
      for (let d = 1; d <= MAX_LIST_LEVELS; d++) {
        if (fixes[d - 1] !== undefined) continue;
        const lv = style.levels[d - 1];
        if (!lv) { fixes[d - 1] = null; continue; }
        const fmt = styleLevelFmt(style, d);
        fixes[d - 1] = fixAt(lv.kind, fmt, lv.bulletChar ?? '•',
          style.multilevel && lv.kind === 'number' && fmt.numFormat && d > 1 ? d : 1);
      }
    }
    result.push(fixes);
  }
}

const LIST_HANGING_CM = 0.635;

// odf-kit writes six levels of each L# list style and ODF has ten: the rest follow in its
// own pattern, before the passes below rewrite them level by level. It hangs a label by its
// depth; every level takes the flat hang the editor and a DOCX have.
function extendKitListLevels(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const content = strFromU8(files['content.xml']);
  const extended = content.replace(/(<text:list-style style:name="L\d+">)([\s\S]*?)(<\/text:list-style>)/g, (_m, open: string, kit: string, close: string) => {
    const body = kit.replace(/fo:text-indent="[^"]*"/g, `fo:text-indent="-${LIST_HANGING_CM}cm"`);
    const last = /<text:list-level-style-(bullet|number) text:level="6"[\s\S]*?<\/text:list-level-style-\1>/.exec(body)?.[0];
    if (!last || body.includes('text:level="7"')) return open + body + close;
    let more = '';
    for (let level = 7; level <= MAX_LIST_LEVELS; level++) {
      const indent = level * 0.635;
      more += last.replace('text:level="6"', `text:level="${level}"`)
        .replace(/(text:list-tab-stop-position|fo:margin-left)="[^"]*"/g, `$1="${(indent * 2).toFixed(3)}cm"`)
        .replace(/text:bullet-char="[^"]*"/, `text:bullet-char="${escapeXml(defaultBulletChar(level - 1))}"`);
    }
    return open + body + more + close;
  });
  if (extended === content) return odtBytes;
  files['content.xml'] = strToU8(extended);
  return rezipOdt(files);
}

function applyListLevelKinds(odtBytes: Uint8Array, kinds: (LevelKindFix | null)[][]): Uint8Array {
  if (kinds.every(fs => fs.every(f => f == null))) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  kinds.forEach((fixes, i) => {
    if (!fixes.some(Boolean)) return;
    const re = new RegExp(`(<text:list-style style:name="L${i + 1}">)([\\s\\S]*?)(</text:list-style>)`);
    content = content.replace(re, (_m, open: string, body: string, close: string) =>
      open +
      body.replace(
        /<text:list-level-style-(bullet|number)( text:level="(\d+)")[^>]*>([\s\S]*?)<\/text:list-level-style-\1>/g,
        (m, _kind: string, lvlAttr: string, lvl: string, inner: string) => {
          const fix = fixes[+lvl - 1];
          if (!fix) return m;
          if (fix.kind === 'number') {
            const disp = chainAttrs(+lvl, fix.fmts, fix.displayLevels > 1);
            return `<text:list-level-style-number${lvlAttr} ${levelLabelAttrs(fix.fmt, fix.chained)}${disp}>${inner}</text:list-level-style-number>`;
          }
          return `<text:list-level-style-bullet${lvlAttr} text:bullet-char="${odfBullet(fix.char)}">${inner}</text:list-level-style-bullet>`;
        },
      ) +
      close,
    );
  });

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

function collectOrderedListFormats(node: TiptapNode, result: (OlStyleFix | null)[]): void {
  for (const child of node.content ?? []) {
    if (child.type === 'bulletList') {
      result.push(null);
    } else if (child.type === 'orderedList') {
      const style = listStyleOf(child);
      if (startsChain(child, style, 1)) {
        result.push({ fmts: chainFmts(child, style), multilevel: true });
      } else {
        const vec = orderedFmtVector(child, 1, DEFAULT_ORDERED_FMTS, ROOT_ORDERED_CYCLE, style);
        // odf-kit's own output is all-decimal; only an all-"1." vector needs no rewrite.
        result.push(vec.every(f => f.numFormat === '1' && f.numSuffix === '.' && !f.numPrefix && !f.chain) ? null : { fmts: vec, multilevel: false });
      }
    }
  }
}

function applyOrderedListFormats(odtBytes: Uint8Array, formats: (OlStyleFix | null)[]): Uint8Array {
  if (formats.every(f => f === null)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  formats.forEach((fix, i) => {
    if (!fix) return;
    // Rewrite only inside this list's own <text:list-style> block, level by level.
    const re = new RegExp(`(<text:list-style style:name="L${i + 1}">)([\\s\\S]*?)(</text:list-style>)`);
    content = content.replace(re, (_m, open: string, body: string, close: string) =>
      open +
      body.replace(
        /(<text:list-level-style-number text:level=")(\d+)(" style:num-format=")[^"]*(" style:num-suffix=")[^"]*(")/g,
        (_mm, a: string, lvl: string) => {
          const f = fix.fmts[+lvl - 1] ?? DEFAULT_ORDERED_FMTS[+lvl - 1];
          const disp = chainAttrs(+lvl, fix.fmts, fix.multilevel);
          return `${a}${lvl}" ${levelLabelAttrs(f, fix.multilevel)}${disp}`;
        },
      ) +
      close,
    );
  });

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// One slot per top-level list (matching odf-kit's L# order): an ordered list's start
// value when >1, or the slot of the list it continues — the ordered list before it, which
// it counts on from (orderedList.ts).
type ListStart = { start: number | null; continues: number | null };
// The numbers a list uses: an item of sub-lists only has no label (listStyle.ts) and takes
// one only where it opens a list that counts on from nothing (`listStarts`); nor has a label
// what splitNestedLists opens with its marker paragraph (it goes out as such an item).
const opensLabelless = (item: TiptapNode): boolean => {
  const first = item.content?.[0];
  return first?.type === 'bulletList' || first?.type === 'orderedList' || (first?.type === 'paragraph' && first.content?.[0]?.text === NLI + NLI);
};
/** Whether the sub-list `child` states its own start: not where it opens an item without a
 *  label, which counts its level on, unless that item opens a list with nothing before it. */
export const statesStart = (list: TiptapNode, item: TiptapNode, child: TiptapNode): boolean =>
  child !== item.content?.[item.content[0]?.content?.[0]?.text === NLI + NLI ? 1 : 0] || (item === list.content?.[0] && list.attrs?.continueNumbering !== true);
export function labelledItems(list: TiptapNode): number {
  const fresh = list.attrs?.continueNumbering !== true;
  return (list.content ?? []).filter((i, at) => {
    if (fresh && !at && opensLabelless(i)) return true;
    const first = i.content?.[0];
    if (first?.type === 'paragraph' && first.content?.[0]?.text?.startsWith(NLI)) return false;
    return first?.type !== 'bulletList' && first?.type !== 'orderedList';
  }).length;
}
// A sub-list counting on over the level above it (a DOCX w:lvlRestart, which ODF lacks)
// states the number it goes on from.
function withKeptStarts(doc: TiptapNode, styles: StyleSheet | undefined): TiptapNode {
  if (!JSON.stringify([doc, styles?.list]).includes('w:lvlRestart')) return doc;
  // The walk's view of a JSON node, each two places wide.
  type Shape = { type: { name: string }; attrs: Record<string, unknown>; nodeSize: number; isBlock: boolean; isTextblock: boolean; childCount: number; firstChild: Shape | null; forEach: (f: (child: Shape, offset: number, index: number) => void) => void };
  const shape = (n: TiptapNode): Shape => {
    const kids = (n.content ?? []).map(shape), name = n.type ?? '';
    return { type: { name }, attrs: n.attrs ?? {}, nodeSize: kids.reduce((sum, k) => sum + k.nodeSize, 2), isBlock: name !== 'text', isTextblock: name === 'paragraph' || name === 'heading',
      childCount: kids.length, firstChild: kids[0] ?? null, forEach: (f) => { let at = 0; kids.forEach((k, i) => { f(k, at, i); at += k.nodeSize; }); } };
  };
  const { kept } = listStarts(shape(doc) as unknown as Parameters<typeof listStarts>[0], styles ?? { paragraph: {}, character: {}, table: {}, list: {} });
  let pos = 0;
  const walk = (n: TiptapNode, top = false): TiptapNode => {
    const start = top ? undefined : kept.get(pos);
    if (!top) pos++;
    const content = n.content?.map((c) => walk(c));
    if (!top) pos++;
    return { ...n, ...(content ? { content } : {}), ...(start != null ? { attrs: { ...n.attrs, start } } : {}) };
  };
  return kept.size ? walk(doc, true) : doc;
}
// A sub-list starting right after the one before it in its item counts on from it: the file
// states the number, the editor keeps it in step (listStarts).
export function countSubListsOn(node: TiptapNode): void {
  let end: number | null = null;
  for (const child of node.content ?? []) {
    countSubListsOn(child);
    if (node.type !== 'listItem' || child.type !== 'orderedList') continue;
    const start: unknown = child.attrs?.start;
    if (end != null && start === end + 1) child.attrs = { ...child.attrs, continueNumbering: true };
    end = (typeof start === 'number' ? start : 1) + labelledItems(child) - 1;
  }
}
function collectListStartValues(node: TiptapNode, result: ListStart[]): void {
  let prev: { slot: number; end: number } | null = null;
  for (const child of node.content ?? []) {
    if (child.type === 'bulletList') {
      result.push({ start: null, continues: null });
    } else if (child.type === 'orderedList') {
      // Its own start, else its style level's, which the list's L# style carries.
      const inherited = effectiveListLevel(child.attrs ?? {}, true, listStyleOf(child), 1).startAt ?? 1;
      const own = typeof child.attrs?.start === 'number' ? child.attrs.start : null;
      const s = own ?? inherited;
      const continues = child.attrs?.continueNumbering === true && prev && prev.end + 1 === s ? prev.slot : null;
      result.push({ start: own != null && own !== inherited && continues == null ? own : null, continues });
      prev = { slot: result.length - 1, end: s + labelledItems(child) - 1 };
    }
  }
}

// odf-kit drops the ordered-list `start` attr: a list with a start of its own gets
// text:start-value on its first item, a continued one text:continue-list naming the
// list it continues — no start value, so LibreOffice counts on as the list before grows.
function applyListStartValues(odtBytes: Uint8Array, starts: ListStart[]): Uint8Array {
  if (starts.every(s => s.start == null && s.continues == null)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  const continued = new Set(starts.map(s => s.continues).filter((c): c is number => c != null));
  starts.forEach(({ start, continues }, i) => {
    const attrs = `${continued.has(i) ? ` xml:id="list-L${i + 1}"` : ''}${continues != null ? ` text:continue-list="list-L${continues + 1}"` : ''}`;
    if (attrs) content = content.replace(`<text:list text:style-name="L${i + 1}"`, `<text:list${attrs} text:style-name="L${i + 1}"`);
    if (start == null) return;
    const re = new RegExp(`(<text:list\\b[^>]*text:style-name="L${i + 1}"[^>]*>\\s*<text:list-item)>`);
    content = content.replace(re, `$1 text:start-value="${start}">`);
  });

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Effective marker char of a list at a 1-based depth: its bulletChar attr, else its
// style level's char, else the default cycle.
function effBulletChar(list: TiptapNode, depth: number, style: ListStyle | null = null): string {
  const pic = list.type === 'bulletList' ? pictureBulletCharOf(list.attrs) : null;
  const ch = pic ?? effectiveListLevel(list.attrs ?? {}, list.type === 'orderedList', style, depth).bulletChar;
  return ch ?? defaultBulletChar(depth - 1);
}

// Per-level marker chars for a list subtree: slot d-1 = the DFS-first bullet list
// at depth d (one list style governs the whole tree, so the first list met at a depth
// defines that level; differing siblings get NL mints; unvisited depths keep `base`).
function bulletCharVector(list: TiptapNode, startDepth: number, base: string[], style: ListStyle | null = null): string[] {
  const vec = [...base];
  const seen = new Set<number>();
  const walk = (node: TiptapNode, depth: number) => {
    if (depth > vec.length) return;
    if (effListKind(node, style, depth) === 'bullet' && !seen.has(depth)) {
      seen.add(depth);
      vec[depth - 1] = effBulletChar(node, depth, style);
    }
    for (const item of node.content ?? []) {
      if (item.type !== 'listItem') continue;
      for (const child of item.content ?? []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') walk(child, depth + 1);
      }
    }
  };
  walk(list, startDepth);
  return vec;
}

// odf-kit emits every bullet level with the default cycle char. This rewrites the
// matching L# list style to the per-level chars of the user's bulletChar attrs;
// chars[] has one entry per top-level list (null = ordered or all-default).
function collectBulletListChars(node: TiptapNode, result: (string[] | null)[]): void {
  for (const child of node.content ?? []) {
    if (child.type === 'orderedList') {
      result.push(null);
    } else if (child.type === 'bulletList') {
      const vec = bulletCharVector(child, 1, LEVEL_BULLETS, listStyleOf(child));
      result.push(vec.every((c, i) => c === LEVEL_BULLETS[i]) ? null : vec);
    }
  }
}

function applyBulletListChars(odtBytes: Uint8Array, chars: (string[] | null)[]): Uint8Array {
  if (chars.every(c => c === null)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  chars.forEach((vec, i) => {
    if (!vec) return;
    // Rewrite only inside this list's own <text:list-style> block, every level.
    const re = new RegExp(`(<text:list-style style:name="L${i + 1}">)([\\s\\S]*?)(</text:list-style>)`);
    content = content.replace(re, (_m, open: string, body: string, close: string) =>
      open +
      body.replace(
        /(<text:list-level-style-bullet text:level=")(\d+)(" text:bullet-char=")[^"]*(")/g,
        (_mm, a: string, lvl: string, b: string, c: string) => a + lvl + b + odfBullet(vec[+lvl - 1] ?? defaultBulletChar(+lvl - 1)) + c,
      ) +
      close,
    );
  });

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Per-level indent (cm) and label alignment of each top-level list, from the first list
// at that level. odf-kit uses label-alignment mode (which ignores the paragraph margin),
// so both go onto the L# list-style's own level definitions.
type ListLevelProps = { indent: number; align: 'end' | 'center' | null; hanging: number | null; suffix: 'space' | 'nothing' | null; tab?: number };

function levelPropsOf(list: TiptapNode, style: ListStyle | null, depth: number): ListLevelProps {
  const eff = effectiveListLevel(list.attrs ?? {}, list.type === 'orderedList', style, depth);
  return { indent: eff.indent, align: eff.markerAlign === 'right' ? 'end' : levelCentred(eff.docx) ? 'center' : null, hanging: eff.hanging, suffix: eff.markerSuffix, tab: eff.markerSuffix ? undefined : levelTabsCm(eff.docx)[0] };
}

const plainLevel = (l?: ListLevelProps): boolean => !l?.indent && !l?.align && l?.hanging == null && !l?.suffix && l?.tab == null;
const levelKey = (l?: ListLevelProps): string => (plainLevel(l) ? '' : `${l!.indent || 0},${l!.align},${l!.hanging},${l!.suffix},${l!.tab ?? ''}`);

// Calls `visit` for a list and every one nested in it, depth-first.
function eachNestedList(list: TiptapNode, depth: number, visit: (list: TiptapNode, depth: number) => void): void {
  visit(list, depth);
  for (const item of list.content ?? []) {
    for (const block of item.content ?? []) {
      if (block.type === 'bulletList' || block.type === 'orderedList') eachNestedList(block, depth + 1, visit);
    }
  }
}

function levelPropsVector(list: TiptapNode, startDepth: number, above: ListLevelProps[], style: ListStyle | null): ListLevelProps[] {
  const levels = above.slice(0, startDepth - 1);
  eachNestedList(list, startDepth, (l, depth) => { levels[depth - 1] ??= levelPropsOf(l, style, depth); });
  return levels;
}

function collectListLevelProps(node: TiptapNode, result: ListLevelProps[][]): void {
  for (const child of node.content ?? []) {
    if (child.type !== 'bulletList' && child.type !== 'orderedList') continue;
    result.push(levelPropsVector(child, 1, [], listStyleOf(child)));
  }
}

// The levels of a list style's body moved and aligned as `levels` say.
function rewriteListLevels(body: string, levels: ListLevelProps[]): string {
  const bump = (cm: number) => (_m: string, attr: string, v: string) =>
    `${attr}="${(parseFloat(v) + cm).toFixed(3)}cm"`;
  // The editor nests the levels, so a level's margin grows by every indent above it too.
  return body.replace(/<text:list-level-style-[a-z]+[\s\S]*?(?=<text:list-level-style-|$)/g, (lvl) => {
    const n = parseInt(/text:level="(\d+)"/.exec(lvl)?.[1] ?? '', 10);
    if (!Number.isFinite(n)) return lvl;
    const cm = levels.slice(0, n).reduce((a, b) => a + (b?.indent || 0), 0);
    const shifted = cm
      ? lvl.replace(/(fo:margin-left)="([\d.]+)cm"/g, bump(cm))
           .replace(/(text:list-tab-stop-position)="([\d.]+)cm"/g, bump(cm))
      : lvl;
    const own = levels[n - 1];
    let out = own?.align
      ? shifted.replace('<style:list-level-properties ', `<style:list-level-properties fo:text-align="${own.align}" `)
      : shifted;
    if (own?.hanging != null) out = out.replace(/fo:text-indent="[^"]*"/, `fo:text-indent="${-own.hanging}cm"`);
    if (own?.suffix) out = out.replace(/text:label-followed-by="[^"]*"/, `text:label-followed-by="${own.suffix}"`);
    if (own?.tab != null) out = out.replace(/text:list-tab-stop-position="[^"]*"/, `text:list-tab-stop-position="${own.tab}cm"`);
    return out;
  });
}

function applyListLevelProps(odtBytes: Uint8Array, props: ListLevelProps[][]): Uint8Array {
  if (props.every(levels => levels.every(plainLevel))) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  props.forEach((levels, i) => {
    if (levels.every(plainLevel)) return;
    const re = new RegExp(`(<text:list-style style:name="L${i + 1}">)([\\s\\S]*?)(</text:list-style>)`);
    content = content.replace(re, (_m, open: string, body: string, close: string) =>
      open + rewriteListLevels(body, levels) + close);
  });

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Marker formatting per nesting level of each top-level list, where every list at that
// level agrees (null unless its items agree too — see listMarkerFormat): a level carries
// one, and LibreOffice falls back to each item's first portion without it.
function markerVector(list: TiptapNode, startDepth: number, formatOf: (list: TiptapNode, depth: number) => MarkerFormat | null): (MarkerFormat | null)[] {
  const levels: (MarkerFormat | null)[] = [];
  eachNestedList(list, startDepth, (l, depth) => {
    const own = formatOf(l, depth);
    if (levels[depth - 1] === undefined) levels[depth - 1] = own;
    else if (JSON.stringify(levels[depth - 1]) !== JSON.stringify(own)) levels[depth - 1] = null;
  });
  return levels;
}

function collectListMarkerFormats(doc: TiptapNode, result: (MarkerFormat | null)[][]): void {
  const charProps = charStyleProps(exportSheet);
  for (const child of doc.content ?? []) {
    if (child.type !== 'bulletList' && child.type !== 'orderedList') continue;
    // A named style whose level states all of a label's format carries it itself; overridden,
    // the list takes a copy of the style and needs those formats too.
    const style = listStyleOf(child), copied = listStyleOverridden(child);
    result.push(markerVector(child, 1, (l, depth) => {
      const level = styleLevelMarker(l, style, depth);
      const format = listMarkerFormat(l, charProps, level);
      return !copied && format && Object.entries(format).every(([k, v]) => !v || level?.[k as keyof MarkerFormat] === v) ? null : format;
    }));
  }
}

// The label format a list states itself or takes from its named style; null where the
// label follows the text, which needs nothing in the file.
function statedMarker(list: TiptapNode, style: ListStyle | null, depth: number): MarkerFormat | null {
  const level = styleLevelMarker(list, style, depth);
  return list.attrs?.markerFormat || level ? listMarkerFormat(list, charStyleProps(exportSheet), level) : null;
}

// Geometry and label formats of the levels of a list style minted for one list.
type ListLook = { levels: ListLevelProps[]; markers: (MarkerFormat | null)[] };
const lookKey = ({ levels, markers }: ListLook): string =>
  levels.every(plainLevel) && !markers.some(Boolean) ? ''
    : `${Array.from(levels, levelKey).join(';')}|${Array.from(markers, (m) => (m ? markerTextProps(m) : '')).join(';')}`.replace(/;+(?=\||$)/g, '');

// text:style-name on the level definition points at a style:family="text" style — how
// ODF formats a number/bullet. It has to be a **named** style in styles.xml:
// LibreOffice ignores the reference when it resolves to an automatic one (probed).
type LabelStyles = { nameFor: (format: MarkerFormat) => string; save: () => void };

// Mints into styles.xml, going on from the label styles an earlier pass wrote there.
function labelStyles(files: Record<string, Uint8Array>): LabelStyles {
  const styles = files['styles.xml'] ? strFromU8(files['styles.xml']) : '';
  const nameByProps = new Map<string, string>();
  for (const m of styles.matchAll(/<style:style style:name="(MK\d+)" style:family="text"><style:text-properties([^>]*)\/>/g)) nameByProps.set(m[2], m[1]);
  const minted: string[] = [];
  return {
    nameFor: (format) => {
      const props = markerTextProps(format);
      let name = nameByProps.get(props);
      if (!name) {
        name = `MK${nameByProps.size + 1}`;
        nameByProps.set(props, name);
        minted.push(`<style:style style:name="${name}" style:family="text"><style:text-properties${props}/></style:style>`);
      }
      return name;
    },
    save: () => {
      if (minted.length) files['styles.xml'] = strToU8(styles.replace('</office:styles>', `${minted.join('\n')}\n</office:styles>`));
    },
  };
}

function rewriteLevelMarkers(body: string, levels: (MarkerFormat | null)[], labels: LabelStyles): string {
  return body.replace(/<text:list-level-style-(number|bullet) text:level="(\d+)"([^>]*)/g, (match, kind: string, level: string, rest: string) => {
    const format = levels[Number(level) - 1];
    if (!format) return match;
    const char = /text:bullet-char="([^"]*)"/.exec(rest)?.[1];
    const label = symbolLabel(format, kind === 'bullet' && char ? unescapeXml(char) : null);
    if (!label) return match;
    if (label.char) rest = rest.replace(/text:bullet-char="[^"]*"/, `text:bullet-char="${label.char}"`);
    return `<text:list-level-style-${kind} text:level="${level}" text:style-name="${labels.nameFor(label.format)}"${rest}`;
  });
}

function applyListMarkerFormats(odtBytes: Uint8Array, formats: (MarkerFormat | null)[][]): Uint8Array {
  if (!formats.some((levels) => levels.some(Boolean))) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes || !files['styles.xml']) return odtBytes;

  let content = strFromU8(contentBytes);
  const labels = labelStyles(files);

  formats.forEach((levels, i) => {
    if (!levels.some(Boolean)) return;
    const re = new RegExp(`(<text:list-style style:name="L${i + 1}">)([\\s\\S]*?)(</text:list-style>)`);
    content = content.replace(re, (_m, open: string, body: string, close: string) =>
      open + rewriteLevelMarkers(body, levels, labels) + close);
  });

  labels.save();
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// odf-kit emits nested lists as bare <text:list> sharing the top-level L# style, so a
// nested list of a different kind/format/marker loses its look. Mint it its own
// ten-level list style (same pattern applyCellBlocks uses for cell lists).
type ListDef = { kinds: LevelKind[]; multilevel: boolean; fmts: OrderedFmt[]; bulletChars: string[]; look: ListLook };

// Per-level kind for a list subtree, same DFS-first model as the char/format vectors.
function kindVector(list: TiptapNode, startDepth: number, base: LevelKind[], style: ListStyle | null): LevelKind[] {
  const vec = [...base];
  const seen = new Set<number>();
  const walk = (node: TiptapNode, depth: number) => {
    if (depth > vec.length) return;
    if (!seen.has(depth)) {
      seen.add(depth);
      vec[depth - 1] = effListKind(node, style, depth);
    }
    for (const item of node.content ?? []) {
      if (item.type !== 'listItem') continue;
      for (const child of item.content ?? []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') walk(child, depth + 1);
      }
    }
  };
  walk(list, startDepth);
  return vec;
}

function listDefOf(node: TiptapNode, depth: number, cycle: OrderedCycle, baseChars: string[], baseFmts: OrderedFmt[], style: ListStyle | null = null, governing?: ListDef): ListDef {
  const baseKinds = governing?.kinds;
  const key = effOrderedKey(node, style, depth);
  // Inside a chain a level without a number leaves the levels below in it.
  const multilevel = startsChain(node, style, depth) || (!!governing?.multilevel && (!key || key === 'multilevel' || key === NO_NUMBER));
  const species: LevelKind = node.type === 'orderedList' ? 'number' : 'bullet';
  // The top def mirrors its L# levels: homogeneous by species, unless a style made
  // applyListLevelKinds convert them (then: visited eff kind, unvisited style kind).
  const kinds = !baseKinds && !style
    ? Array.from({ length: MAX_LIST_LEVELS }, () => species)
    : kindVector(node, depth, baseKinds ?? Array.from({ length: MAX_LIST_LEVELS }, (_, i): LevelKind => style?.levels[i]?.kind ?? species), style);
  return {
    kinds,
    multilevel,
    fmts: multilevel ? chainFmts(node, style, depth, governing?.multilevel ? governing.fmts : MULTILEVEL_FMTS) : orderedFmtVector(node, depth, baseFmts, cycle, style),
    bulletChars: bulletCharVector(node, depth, baseChars, style),
    look: {
      levels: levelPropsVector(node, depth, governing?.look.levels ?? [], style),
      markers: markerVector(node, depth, (l, d) => statedMarker(l, style, d)),
    },
  };
}

// One entry per nested <text:list> in DFS order (null = inherits its governing
// style correctly). Only walks top-level lists — cell lists never emit bare tags.
// `repoints` marks lists later pointed at their named list style: their nested tags
// must stay bare, so the whole 10-level named definition governs every depth.
function collectNestedListFixes(doc: TiptapNode, result: (ListDef | null)[], repoints: (string | null)[] = []): void {
  const walkList = (list: TiptapNode, governing: ListDef, isTop: boolean, depth: number, cycle: OrderedCycle, style: ListStyle | null) => {
    let gov = governing;
    if (!isTop) {
      const kind = effListKind(list, style, depth);
      let differs: boolean;
      if (kind !== governing.kinds[(depth - 1) % governing.kinds.length]) {
        differs = true;
      } else if (kind === 'bullet') {
        differs = effBulletChar(list, depth, style) !== governing.bulletChars[(depth - 1) % governing.bulletChars.length];
      } else if (governing.multilevel) {
        // Attr-less lists and those without a number stay in the chain, the first at a
        // depth having set its level; only another numbering breaks out.
        differs = !sameFmt(chainFmt(list, style, depth), governing.fmts[(depth - 1) % governing.fmts.length]);
      } else {
        const f = effOrderedFmt(list, cycle, style, depth);
        differs = !sameFmt(f, governing.fmts[(depth - 1) % governing.fmts.length]);
      }
      // A level holds one geometry and one label format: another list at it needs its own.
      const marker = statedMarker(list, style, depth);
      const levelMarker = governing.look.markers[depth - 1];
      differs ||= levelKey(levelPropsOf(list, style, depth)) !== levelKey(governing.look.levels[depth - 1])
        || (!!marker && (!levelMarker || markerTextProps(marker) !== markerTextProps(levelMarker)));
      const def = differs ? listDefOf(list, depth, cycle, governing.bulletChars, governing.fmts, style, governing) : null;
      result.push(def);
      if (def) gov = def; // restyled list governs its own descendants
    }
    const cChild = childCycle(cycle, effOrderedKey(list, style, depth), effListKind(list, style, depth) === 'number');
    for (const item of list.content ?? []) {
      if (item.type !== 'listItem') continue;
      for (const child of item.content ?? []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') walkList(child, gov, false, depth + 1, cChild, style);
      }
    }
  };
  const skipNested = (list: TiptapNode) => {
    for (const item of list.content ?? []) {
      for (const child of item.content ?? []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') { result.push(null); skipNested(child); }
      }
    }
  };
  let listIdx = 0;
  for (const child of doc.content ?? []) {
    if (child.type === 'bulletList' || child.type === 'orderedList') {
      if (repoints[listIdx++]) { skipNested(child); continue; }
      const style = listStyleOf(child);
      walkList(child, listDefOf(child, 1, ROOT_ORDERED_CYCLE, LEVEL_BULLETS, DEFAULT_ORDERED_FMTS, style), true, 1, ROOT_ORDERED_CYCLE, style);
    }
  }
}

function applyNestedListTypes(odtBytes: Uint8Array, fixes: (ListDef | null)[]): Uint8Array {
  if (fixes.every(f => f === null)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  const minted: string[] = [];
  const labels = labelStyles(files);
  const nameByKey = new Map<string, string>();
  const styleFor = (fix: ListDef): string => {
    const key = `${fix.kinds.map(k => k[0]).join('')}|${fix.multilevel ? 'M' : ''}|${fix.fmts.map(f => `${f.numPrefix ?? ''}\u0001${f.numFormat}\u0001${f.numSuffix}${f.chain ? `\u0001${f.chain}` : ''}`).join('\u0002')}|${fix.bulletChars.join('')}|${lookKey(fix.look)}`;
    let name = nameByKey.get(key);
    if (!name) {
      name = `NL${nameByKey.size + 1}`;
      nameByKey.set(key, name);
      minted.push(buildCellListStyle(name, fix.kinds[0] === 'number', { fmts: fix.fmts, multilevel: fix.multilevel, bulletChars: fix.bulletChars, kinds: fix.kinds, look: fix.look }, labels));
    }
    return name;
  };

  // Bare <text:list> tags are exactly odf-kit's nested lists, in DFS order.
  let idx = 0;
  content = content.replace(/<text:list>/g, (match) => {
    const fix = fixes[idx++];
    return fix ? `<text:list text:style-name="${styleFor(fix)}">` : match;
  });

  if (minted.length) {
    content = injectAutomaticStyles(content, `${minted.join('\n')}\n`);
  }
  labels.save();
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// One candidate per top-level list: its named list style when nothing in the subtree
// overrides it — ODF list styles have no parent chain, so an overridden list keeps
// its fully resolved automatic clone (which the passes above produce) and no name.
function collectListStyleCandidates(doc: TiptapNode, result: (string | null)[]): void {
  for (const child of doc.content ?? []) {
    if (child.type !== 'bulletList' && child.type !== 'orderedList') continue;
    const style = listStyleOf(child);
    result.push(style && !listStyleOverridden(child) ? style.name : null);
  }
}

// Point each candidate's <text:list> at the named style applyNamedStyles writes into
// styles.xml. Runs after every pass keyed on the L# block names.
function applyListStyleNames(odtBytes: Uint8Array, names: (string | null)[]): Uint8Array {
  if (names.every(n => n === null)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  names.forEach((name, i) => {
    if (!name) return;
    // The tag may carry a continued list's link ahead of its style name.
    content = content.replace(new RegExp(`(<text:list\\b[^>]*? )text:style-name="L${i + 1}"`), (_m, head: string) => `${head}text:style-name="${escapeXml(odfStyleName(name))}"`);
  });

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// A label format as ODF text properties.
function markerTextProps(format: Partial<MarkerFormat>): string {
  const color = format.color ? normalizeColor(format.color) : undefined;
  return (format.fontFamily ? ` fo:font-family="${escapeXml(directFontName(format.fontFamily))}"` : '')
    + (format.fontWeight ? ` fo:font-weight="${format.fontWeight}"` : '')
    + (format.fontStyle ? ` fo:font-style="${format.fontStyle}"` : '')
    + (format.fontSize ? ` fo:font-size="${format.fontSize}"` : '')
    + (color ? ` fo:color="${color}"` : '');
}

// A symbol font addresses a bullet by its private-use code (`char`, escaped); a label it
// has no glyph for is left in the text's font. null: nothing left to format.
function symbolLabel<F extends Partial<MarkerFormat>>(format: F, bullet: string | null): { format: F; char: string | null } | null {
  if (!isSymbolFont(format.fontFamily)) return { format, char: null };
  const code = bullet ? symbolFontChar(bullet, format.fontFamily) : null;
  const out = code ? format : { ...format, fontFamily: null };
  return Object.values(out).some(Boolean) ? { format: out, char: code } : null;
}

// The full 10-level definition of a named list style for styles.xml. Undefined levels
// fall back to decimal, as LibreOffice fills them in (probed); a level without its own
// hang takes the flat 0.635cm every list export uses. A level's label format goes into a
// named text style beside it: LibreOffice ignores one that resolves to an automatic style.
function buildNamedListStyleXml(style: ListStyle): string {
  let levels = '';
  let labels = '';
  const labelStyle = (level: number, bullet: string | null): { attr: string; char: string | null } => {
    const marker = style.levels[level - 1]?.marker;
    const label = marker ? symbolLabel(marker, bullet) : null;
    if (!label) return { attr: '', char: null };
    const name = `LMK_${odfStyleName(style.name)}_${level}`;
    labels += `<style:style style:name="${escapeXml(name)}" style:family="text"><style:text-properties${markerTextProps(label.format)}/></style:style>`;
    return { attr: ` text:style-name="${escapeXml(name)}"`, char: label.char };
  };
  for (let level = 1; level <= MAX_LIST_LEVELS; level++) {
    const def = style.levels[level - 1];
    const margin = `${listStyleMarginCm(style, level).toFixed(3)}cm`;
    const right = def?.markerAlign === 'right' ? ' fo:text-align="end"' : levelCentred(def?.docx) ? ' fo:text-align="center"' : '';
    const follow = def?.markerSuffix ?? 'listtab';
    const tab = follow === 'listtab' ? ` text:list-tab-stop-position="${levelTabsCm(def?.docx)[0]?.toFixed(3).concat('cm') ?? margin}"` : '';
    const indent = `${(-(def?.hanging ?? LIST_HANGING_CM)).toFixed(3)}cm`;
    const labelAlign = `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"${right}><style:list-level-label-alignment text:label-followed-by="${follow}"${tab} fo:text-indent="${indent}" fo:margin-left="${margin}"/></style:list-level-properties>`;
    if (def?.kind === 'bullet') {
      const char = def.bulletChar ?? defaultBulletChar(level - 1);
      const label = labelStyle(level, char);
      levels += `<text:list-level-style-bullet text:level="${level}"${label.attr} text:bullet-char="${odfBullet(label.char ?? char)}">${labelAlign}</text:list-level-style-bullet>`;
    } else {
      const fmt = styleLevelFmt(style, level);
      const disp = chainAttrs(level, style.levels.map((_, i) => styleLevelFmt(style, i + 1)), !!style.multilevel);
      const start = def?.startAt != null && def.startAt !== 1 ? ` text:start-value="${def.startAt}"` : '';
      levels += `<text:list-level-style-number text:level="${level}"${labelStyle(level, null).attr} ${levelLabelAttrs(fmt, !!style.multilevel)}${disp}${start}>${labelAlign}</text:list-level-style-number>`;
    }
  }
  return `${labels}<text:list-style style:name="${escapeXml(odfStyleName(style.name))}" style:display-name="${escapeXml(style.name)}">${levels}</text:list-style>`;
}

// Mirror odf-kit's buildListStyle (content.js) for the automatic list style our
// in-cell lists reference. Ten nesting levels with the given bullet chars /
// indents / numbering, so cell lists match the editor's top-level lists.
function buildCellListStyle(
  styleName: string,
  ordered: boolean,
  opts: { fmts?: OrderedFmt[]; multilevel?: boolean; bulletChars?: string[]; kinds?: LevelKind[]; look?: ListLook } = {},
  labels?: LabelStyles,
): string {
  const fmts = opts.fmts ?? MULTILEVEL_FMTS;
  const bulletChars = opts.bulletChars ?? LEVEL_BULLETS;
  let levels = '';
  for (let level = 1; level <= MAX_LIST_LEVELS; level++) {
    const marginLeft = `${(level * 1.27).toFixed(3)}cm`;
    const textIndent = `-${LIST_HANGING_CM}cm`;
    const labelAlign = `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${marginLeft}" fo:text-indent="${textIndent}" fo:margin-left="${marginLeft}"/></style:list-level-properties>`;
    if (opts.kinds ? opts.kinds[(level - 1) % opts.kinds.length] === 'number' : ordered) {
      const f = fmts[(level - 1) % fmts.length];
      const disp = chainAttrs(level, fmts, !!opts.multilevel);
      levels += `<text:list-level-style-number text:level="${level}" ${levelLabelAttrs(f, !!opts.multilevel)}${disp}>${labelAlign}</text:list-level-style-number>`;
    } else {
      const ch = odfBullet(bulletChars[(level - 1) % bulletChars.length]);
      levels += `<text:list-level-style-bullet text:level="${level}" text:bullet-char="${ch}">${labelAlign}</text:list-level-style-bullet>`;
    }
  }
  if (opts.look && !opts.look.levels.every(plainLevel)) levels = rewriteListLevels(levels, opts.look.levels);
  if (opts.look && labels) levels = rewriteLevelMarkers(levels, opts.look.markers, labels);
  return `<text:list-style style:name="${styleName}">${levels}</text:list-style>`;
}

// odf-kit serializes every cell to a single <text:p> of runs (no API for headings,
// lists, or multiple paragraphs). exportTable emits a cell's content into that paragraph
// SEG-separated; this pass splits on SEG and rebuilds real <text:h>/<text:p>/<text:list>.

// Ordering: after applyListItemStyles (so it sees only top-level list items, not cell
// lists) and before collapseRunWhitespace (so new in-cell paragraphs get newlines stripped).
function applyCellBlocks(odtBytes: Uint8Array, cellBlocks: CellBlock[][]): Uint8Array {
  const needsWork = (blocks: CellBlock[]): boolean => {
    if (blocks.length !== 1) return true;
    const b = blocks[0];
    return b.kind !== 'paragraph' || !paraStyleIsEmpty(b.style);
  };
  if (!cellBlocks.some(needsWork)) return odtBytes;

  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);

  // Minted paragraph automatic styles (parent = Standard / Heading_20_N /
  // List_20_*), deduped by parent + properties. An empty ParaStyle reuses the
  // parent directly (no minted style).
  const styleDefs: { name: string; parent: string; style: ParaStyle }[] = [];
  const nameByKey = new Map<string, string>();
  let styleCounter = 0;
  const styleNameFor = (base: string, style: ParaStyle): string => {
    const parent = parentStyleOf(style, base);
    if (noParaProps(style)) return parent;
    // Key on the emitted properties, so the key can never lag behind ParaStyle's fields.
    const key = `${parent}|${paraStyleKey(style)}`;
    let name = nameByKey.get(key);
    if (!name) {
      styleCounter++;
      name = `CB${styleCounter}`;
      nameByKey.set(key, name);
      styleDefs.push({ name, parent, style });
    }
    return name;
  };

  let usedBulletList = false;
  // Bullet cell lists with a custom marker char get their own style carrying that
  // char at the list's own nesting depth (each <text:list> references its style
  // directly, so only the level it sits at matters).
  const bulletStyles: { name: string; chars: string[]; look: ListLook }[] = [];
  const bulletStyleByKey = new Map<string, string>();
  const bulletStyleFor = (bulletChar: string | null, depth: number, look: ListLook): string => {
    const ch = bulletChar ?? defaultBulletChar(depth - 1);
    if (ch === defaultBulletChar(depth - 1) && !lookKey(look)) {
      usedBulletList = true;
      return CELL_LIST_BULLET_STYLE;
    }
    const key = `${ch}|${depth}|${lookKey(look)}`;
    let name = bulletStyleByKey.get(key);
    if (!name) {
      name = `${CELL_LIST_BULLET_STYLE}${bulletStyleByKey.size + 1}`;
      bulletStyleByKey.set(key, name);
      const chars = [...LEVEL_BULLETS];
      chars[(depth - 1) % chars.length] = ch;
      bulletStyles.push({ name, chars, look });
    }
    return name;
  };
  // One minted style per distinct numbering format (first = CELL_LIST_NUMBER_STYLE,
  // further ones counter-suffixed). The multilevel chain shares one style: nested lists
  // reference the same name, and their nesting depth selects the display-levels def.
  const numberStyles: { name: string; fmts: OrderedFmt[]; multilevel: boolean; look: ListLook }[] = [];
  const numberStyleByKey = new Map<string, string>();
  const numberStyleFor = (fmts: OrderedFmt[], multilevel: boolean, look: ListLook): string => {
    const key = `${multilevel ? 'ML' : ''}${JSON.stringify(fmts)}${lookKey(look)}`;
    let name = numberStyleByKey.get(key);
    if (!name) {
      name = numberStyleByKey.size === 0 ? CELL_LIST_NUMBER_STYLE : `${CELL_LIST_NUMBER_STYLE}${numberStyleByKey.size}`;
      numberStyleByKey.set(key, name);
      numberStyles.push({ name, fmts, multilevel, look });
    }
    return name;
  };

  // Each <text:list> (root or nested) carries its own type-based style-name, so mixed
  // bullet/number nesting renders correctly; indent comes from nesting depth. One
  // segment consumed per list item, DFS order (matching buildCellContent).
  const buildList = (list: CellListBlock, segments: string[], cur: { i: number }, depth = 1, mlGov: OrderedFmt[] | null = null, cycle: OrderedCycle = ROOT_ORDERED_CYCLE, link = '', named = list.named): string => {
    const isBullet = !list.ordered;
    const fixed = list.listStyleType === NO_NUMBER;
    let ml = isBullet ? null : list.listStyleType === 'multilevel' ? list.chain ?? MULTILEVEL_FMTS : list.listStyleType && !fixed && !list.stated ? null : mlGov;
    // Another list at this depth may have set the chain's level to a different label.
    if (ml && ml === mlGov) {
      const own: OrderedFmt = list.stated ?? { numFormat: fixed ? '' : '1', numSuffix: fixed ? '' : '.', ...list.affixes };
      if (!sameFmt(own, ml[depth - 1] ?? own)) ml = ml.map((f, i) => (i === depth - 1 ? own : f));
    }
    let listStyle: string;
    if (named) {
      listStyle = escapeXml(named);
    } else if (isBullet) {
      listStyle = bulletStyleFor(list.bulletChar, depth, list.look);
    } else if (ml) {
      listStyle = numberStyleFor(ml, true, list.look);
    } else {
      const def = effectiveOrderedDefAt(list.listStyleType, cycle);
      listStyle = numberStyleFor(Array.from({ length: MAX_LIST_LEVELS }, () => ({ numFormat: def.numFormat, numSuffix: def.numSuffix, ...list.affixes })), false, list.look);
    }
    const cChild = childCycle(cycle, list.listStyleType, list.ordered);
    const paraParent = isBullet ? 'List_20_Bullet' : 'List_20_Number';
    let out = `<text:list${link} text:style-name="${listStyle}">`;
    const continued = link.includes('text:continue-list');
    list.items.forEach((item, idx) => {
      const startAttr = !isBullet && idx === 0 && list.start != null && !continued ? ` text:start-value="${list.start}"` : '';
      out += `<text:list-item${startAttr}>`;
      for (const part of item.parts) {
        if (part.kind === 'list') out += buildList(part, segments, cur, depth + 1, ml, cChild, '', named);
        else if (part.level != null) out += `<text:h text:style-name="${styleNameFor(`Heading_20_${part.level}`, part.style)}" text:outline-level="${part.level}">${segments[cur.i++] ?? ''}</text:h>`;
        else out += `<text:p text:style-name="${styleNameFor(paraParent, part.style)}">${segments[cur.i++] ?? ''}</text:p>`;
      }
      out += '</text:list-item>';
    });
    return out + '</text:list>';
  };

  // A continued ordered list names the one before it in the cell, as a body list does
  // (applyListStartValues) — where counting on from that one gives its start.
  let listIds = 0;
  const ends = new Map<TiptapNode, number>(), ids = new Map<TiptapNode, string>(), after = new Map<TiptapNode, string>();
  for (const b of cellBlocks.flat()) {
    if (b.kind !== 'list' || !b.ordered) continue;
    ends.set(b.node, (b.start ?? 1) + b.items.filter((it, at) => !it.labelless || (!at && !b.continues)).length - 1);
    const before = b.continues ? cellListLinks.get(b.node) : null;
    if (!before || ends.get(before)! + 1 !== (b.start ?? 1)) continue;
    if (!ids.has(before)) ids.set(before, `list-C${++listIds}`);
    after.set(b.node, ids.get(before)!);
  }
  const listLinks = (blocks: CellBlock[]): string[] => {
    const links = blocks.map(() => '');
    let prev: { at: number; end: number } | null = null;
    blocks.forEach((b, i) => {
      if (b.kind !== 'list' || !b.ordered) return;
      const start = b.start ?? 1;
      if (ids.has(b.node)) links[i] = ` xml:id="${ids.get(b.node)}"`;
      if (after.has(b.node)) links[i] += ` text:continue-list="${after.get(b.node)}"`;
      else if (b.continues && prev && prev.end + 1 === start) {
        const known = ids.get((blocks[prev.at] as CellListBlock).node), id = known ?? `list-C${++listIds}`;
        if (!known) links[prev.at] = ` xml:id="${id}"${links[prev.at]}`;
        links[i] += ` text:continue-list="${id}"`;
      }
      prev = { at: i, end: start + b.items.filter((it, at) => !it.labelless || (!at && !b.continues)).length - 1 };
    });
    return links;
  };

  const buildBlocks = (blocks: CellBlock[], inner: string): string => {
    const segments = inner.split(SEG);
    const cur = { i: 0 };
    const links = listLinks(blocks);
    let out = '';
    for (const [i, block] of blocks.entries()) {
      if (block.kind === 'list') {
        out += buildList(block, segments, cur, 1, null, ROOT_ORDERED_CYCLE, links[i]);
      } else if (block.kind === 'heading') {
        const seg = segments[cur.i++] ?? '';
        const name = styleNameFor(`Heading_20_${block.level}`, block.style);
        out += `<text:h text:style-name="${name}" text:outline-level="${block.level}">${seg}</text:h>`;
      } else {
        const seg = segments[cur.i++] ?? '';
        out += `<text:p text:style-name="${styleNameFor('Standard', block.style)}">${seg}</text:p>`;
      }
    }
    return out;
  };

  // Match each real cell's single paragraph (filled or empty) in document order.
  // Covered cells use <table:covered-table-cell> and never match; a cell holds exactly
  // one <text:p> with no nesting here, so the non-greedy inner capture is safe.
  let idx = 0;
  content = content.replace(
    /(<table:table-cell\b[^>]*>\s*)<text:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/text:p>)/g,
    (match, pre: string, innerRaw: string | undefined) => {
      const blocks = cellBlocks[idx++];
      if (!blocks || !needsWork(blocks)) return match;
      const inner = innerRaw ?? '';
      // Trivial single paragraph that only needs a style override: keep one
      // <text:p>, just point it at the minted style.
      if (blocks.length === 1 && blocks[0].kind === 'paragraph') {
        const name = styleNameFor('Standard', blocks[0].style);
        return innerRaw === undefined
          ? `${pre}<text:p text:style-name="${name}"/>`
          : `${pre}<text:p text:style-name="${name}">${inner}</text:p>`;
      }
      return `${pre}${buildBlocks(blocks, inner)}`;
    },
  );

  const additions: string[] = styleDefs.map(({ name, parent, style }) => paraStyleDef(name, parent, style));
  if (usedBulletList) additions.push(buildCellListStyle(CELL_LIST_BULLET_STYLE, false));
  const labels = labelStyles(files);
  for (const { name, chars, look } of bulletStyles) {
    additions.push(buildCellListStyle(name, false, { bulletChars: chars, look }, labels));
  }
  for (const { name, fmts, multilevel, look } of numberStyles) {
    additions.push(buildCellListStyle(name, true, { fmts, multilevel, look }, labels));
  }
  labels.save();

  if (additions.length) {
    content = injectAutomaticStyles(content, `${additions.join('\n')}\n`);
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// A picture bullet's level went through the pipeline as a bullet with a stand-in char
// (utils/pictureBullet.ts); here it becomes text:list-level-style-image, its picture a
// Pictures/ part, its size fo:width/fo:height, centred on the line as LibreOffice writes it.
const PICTURE_BULLET_LEVEL = /<text:list-level-style-bullet\b([^>]*?)\stext:bullet-char="([\u{F0000}-\u{FFFFD}])"[^>]*?(?:\/>|>([\s\S]*?)<\/text:list-level-style-bullet>)/gu;
function applyPictureBulletsOdf(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const parts = new Map<string, { path: string; mime: string }>();
  let changed = false;
  for (const name of ['content.xml', 'styles.xml']) {
    const xml = files[name] && strFromU8(files[name]);
    if (!xml || !/text:bullet-char="[\u{F0000}-\u{FFFFD}]"/u.test(xml)) continue;
    files[name] = strToU8(xml.replace(PICTURE_BULLET_LEVEL, (whole, attrs: string, ch: string, inner = '') => {
      const pic = pictureBulletOf(ch);
      const data = pic && pictureBulletFile(pic, 'odt');
      if (!pic || !data) return whole.replace(/text:bullet-char="[^"]*"/, 'text:bullet-char="•"');
      const key = `${pic.src}|${pic.original ?? ''}`;
      let path = parts.get(key)?.path;
      if (!path) {
        path = `Pictures/edenBullet${parts.size + 1}.${data.ext}`;
        parts.set(key, { path, mime: data.mime });
        files[path] = data.bytes as Uint8Array<ArrayBuffer>;
      }
      const level = /text:level="\d+"/.exec(attrs)?.[0] ?? 'text:level="1"';
      const { w, h } = pictureBulletSize(pic);
      const cm = (pt: number) => `${Math.round((pt / 72) * 2.54 * 1000) / 1000}cm`;
      const size = ` fo:width="${cm(w)}" fo:height="${cm(h)}" style:vertical-pos="middle" style:vertical-rel="line"`;
      const body = inner.replace(/<style:text-properties\b[^>]*?(?:\/>|>[\s\S]*?<\/style:text-properties>)/g, '');
      const props = /<style:list-level-properties\b/.test(body)
        ? body.replace(/<style:list-level-properties\b/, `$&${size}`)
        : `<style:list-level-properties${size}/>${body}`;
      changed = true;
      return `<text:list-level-style-image ${level} xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad" xlink:href="${path}">${props}</text:list-level-style-image>`;
    }));
    // A header's or footer's list stands in styles.xml, which may lack the picture's namespace.
    if (name === 'styles.xml') files[name] = strToU8(ensureDrawNamespaces(strFromU8(files[name])));
  }
  if (!changed) return odtBytes;
  const manifest = files['META-INF/manifest.xml'];
  if (manifest) {
    const entries = [...parts.values()].map(({ path, mime }) => `<manifest:file-entry manifest:full-path="${path}" manifest:media-type="${mime}"/>`).join('');
    files['META-INF/manifest.xml'] = strToU8(strFromU8(manifest).replace('</manifest:manifest>', `${entries}</manifest:manifest>`));
  }
  return rezipOdt(files);
}

// The archive between two passes; zipFinal packs it.
const rezipOdt = (files: Record<string, Uint8Array>): Uint8Array => passOn(files);

// A character property has a western, an asian and a complex-script slot, and text is set
// from the slot of its own script. The editor keeps one value, so every text-properties
// block says it in all three; a block naming its own asian or complex value keeps that.
const SCRIPT_SLOTS: [western: string, stem: string, asian: boolean][] = [
  ['fo:font-size', 'style:font-size', true],
  ['fo:font-weight', 'style:font-weight', true],
  ['fo:font-style', 'style:font-style', true],
  ['fo:font-family', 'style:font-family', false],
  ['style:font-name', 'style:font-name', false],
];
function fillScriptSlots(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  for (const name of ['content.xml', 'styles.xml']) {
    const xml = files[name] && strFromU8(files[name]);
    if (!xml) continue;
    const filled = xml.replace(/<style:text-properties\b[^>]*?(?=\/?>)/g, (tag) => {
      let out = tag;
      const complexFont = /\sstyle:font-(?:name|family)-complex=/.test(tag);
      for (const [western, stem, asian] of SCRIPT_SLOTS) {
        const value = new RegExp(`\\s${western}="([^"]*)"`).exec(tag)?.[1];
        if (value == null) continue;
        const font = !asian;
        if (asian && !tag.includes(` ${stem}-asian=`)) out += ` ${stem}-asian="${value}"`;
        if (font ? !complexFont : !tag.includes(` ${stem}-complex=`)) out += ` ${stem}-complex="${value}"`;
      }
      return out;
    });
    if (filled !== xml) files[name] = strToU8(filled);
  }
  return rezipOdt(files);
}

// Facing cell borders are one line, as the editor draws them: LibreOffice gives a table
// that does not say so a line per cell, each row taller by one border width (probed).
function collapseTableBorders(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  for (const name of ['content.xml', 'styles.xml']) {
    const xml = files[name] && strFromU8(files[name]);
    if (!xml?.includes('<style:table-properties')) continue;
    files[name] = strToU8(xml.replace(/<style:table-properties(?![^>]*table:border-model)/g, '$& table:border-model="collapsing"'));
  }
  return rezipOdt(files);
}

// A least line height ('min:12pt', utils/lineSpacing.ts) rides every path as an
// fo:line-height value and is ODF's own attribute only here, in every part at once.
function applyLineAtLeast(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  let changed = false;
  for (const name of ['content.xml', 'styles.xml']) {
    const xml = files[name] && strFromU8(files[name]);
    if (!xml?.includes('fo:line-height="min:')) continue;
    files[name] = strToU8(xml.replace(/fo:line-height="min:([^"]+)"/g, 'style:line-height-at-least="$1"'));
    changed = true;
  }
  return changed ? rezipOdt(files) : odtBytes;
}

// The returned .odt: mimetype first and stored (ODF requirement), already-compressed
// picture formats stored (svg/bmp still deflate well), everything else deflated once.
function zipFinal(odtBytes: Uint8Array): Promise<Uint8Array> {
  const files = unzipSync(odtBytes);
  const out: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  const mimetype = files['mimetype'];
  if (mimetype) out['mimetype'] = [mimetype, { level: 0 }];
  for (const [path, data] of Object.entries(files)) {
    if (path === 'mimetype') continue;
    const stored = /^Pictures\/.*\.(png|jpg|gif|webp)$/.test(path);
    out[path] = [data, { level: stored ? 0 : 6 }];
  }
  return zip(out);
}

// Rewrite styles.xml to match the editor's preview: default font Liberation Serif →
// Times New Roman (metric-identical; see EXPORT_FONT), and Heading_20_1/2/3 sizes &
// margins → the editor's values (odf-kit's defaults are larger; HEADING_STYLE_OVERRIDES).
// LibreOffice's watermark is a fontwork shape in the master page's header, and the
// enhanced geometry below is the "fontwork-plain-text" preset it writes verbatim.
const WATERMARK_GEOMETRY =
  '<draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:text-areas="0 0 21600 21600"' +
  ' draw:text-path="true" draw:type="fontwork-plain-text" draw:modifiers="10800"' +
  ' draw:enhanced-path="M ?f3 0 L ?f5 0 N M ?f6 21600 L ?f7 21600 N">' +
  '<draw:equation draw:name="f0" draw:formula="$0 -10800"/>' +
  '<draw:equation draw:name="f1" draw:formula="?f0 *2"/>' +
  '<draw:equation draw:name="f2" draw:formula="abs(?f1 )"/>' +
  '<draw:equation draw:name="f3" draw:formula="if(?f1 ,0,?f2 )"/>' +
  '<draw:equation draw:name="f4" draw:formula="21600-?f2 "/>' +
  '<draw:equation draw:name="f5" draw:formula="if(?f1 ,?f4 ,21600)"/>' +
  '<draw:equation draw:name="f6" draw:formula="if(?f1 ,?f2 ,0)"/>' +
  '<draw:equation draw:name="f7" draw:formula="if(?f1 ,21600,?f4 )"/>' +
  '</draw:enhanced-geometry>';

// LibreOffice's own shape name; Word looks for exactly this one, so a round trip
// through either keeps recognising the shape as a watermark rather than a drawing.
const WATERMARK_NAME = 'PowerPlusWaterMarkObject';

// The watermark shape plus its two automatic styles, spliced into the master page's
// header — where both word processors keep it. A document without a header gets an
// explicit zero-height header band, so the body's geometry is unchanged.
function applyWatermarkOdf(odtBytes: Uint8Array, wm: Watermark | null | undefined, nth: number, on: ZoneShows): Uint8Array {
  if (!wm?.text) return odtBytes;
  const files = unzipSync(odtBytes);
  const stylesBytes = files['styles.xml'];
  if (!stylesBytes) return odtBytes;
  const styles = strFromU8(stylesBytes);
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const size = watermarkSize(wm, (Math.max(1, lengthOfPageLayout(styles)) * 72) / 2.54);
  const widthCm = (size.w * 2.54) / 72, heightCm = round3((size.h * 2.54) / 72);
  const opacity = `${round3(100 - wm.transparency)}%`;
  const minted =
    `<style:style style:name="Wmk${nth}" style:family="graphic"><style:graphic-properties` +
    ` draw:stroke="none" draw:fill="solid" draw:fill-color="${wm.color}" draw:opacity="${opacity}"` +
    ` draw:auto-grow-height="false" draw:auto-grow-width="false"` +
    ` fo:min-height="${heightCm}cm" fo:min-width="${round3(widthCm)}cm"` +
    ` style:run-through="background" style:wrap="run-through" style:number-wrapped-paragraphs="no-limit"` +
    ` style:vertical-pos="middle" style:vertical-rel="page-content"` +
    ` style:horizontal-pos="center" style:horizontal-rel="page-content" style:flow-with-text="false"/></style:style>` +
    `<style:style style:name="WmkP${nth}" style:family="paragraph"><style:text-properties` +
    ` fo:font-family="${escapeXml(`'${wm.font}'`)}" fo:font-size="1pt"/></style:style>`;
  const shape =
    `<draw:custom-shape text:anchor-type="char" draw:z-index="0" draw:name="${WATERMARK_NAME}"` +
    ` draw:style-name="Wmk${nth}" draw:text-style-name="WmkP${nth}"` +
    ` svg:width="${round3(widthCm)}cm" svg:height="${heightCm}cm"` +
    ` draw:transform="rotate (${(wm.angle * Math.PI) / 180})">` +
    `<text:p>${escapeXml(wm.text)}</text:p>${WATERMARK_GEOMETRY}</draw:custom-shape>`;

  // odf-kit declares no draw: prefix in styles.xml, and an undeclared one makes
  // LibreOffice drop the whole shape without a word.
  let out = styles.includes('xmlns:draw=')
    ? styles
    : styles.replace(/<office:document-styles\b/, '<office:document-styles xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"');
  out = injectAutomaticStyles(out, minted);
  files['styles.xml'] = strToU8(injectIntoHeaderZones(out, shape, on));
  return rezipOdt(files);
}

// Word's picture watermark as LibreOffice converts it (probed): a picture frame named
// WordPictureWatermark in the master page's header, centred on the text area behind the
// text, a washout as the `watermark` colour mode.
const PICTURE_MARK_NAME = 'WordPictureWatermark';

// Whether a master page's header zone ('' the running one, '-first', '-left') shows a shape.
type ZoneShows = (master: string) => (suffix: string) => boolean;

// Every watermark into the header zones of the sections and kinds of page it belongs to.
function applyMarksOdf(odtBytes: Uint8Array, looks: Look[], sets: HfSet[]): Uint8Array {
  const zoneMark = (master: string) => {
    const name = /style:name="([^"]*)"/.exec(master)?.[1] ?? '', next = /style:next-style-name="([^"]*)"/.exec(master)?.[1];
    const index = Number(/^Section(\d+)c?$/.exec(name)?.[1] ?? 1) - 1, set = sets[index];
    const marks = (index > 0 && set?.marks) || looks[0].marks;
    // A master handing over governs the one page that opens its section.
    const only: MarkKind = !next || next === name ? 'default' : set?.differentFirstPage ? 'first' : set?.startsOn === 'even' ? 'even' : 'default';
    return (suffix: string) => markOf(marks, suffix === '-first' ? 'first' : suffix === '-left' ? 'even' : only, set);
  };
  const all = new Map<string, PageMark>();
  for (const set of [looks[0].marks, ...sets.slice(1).flatMap((s) => s.marks ?? [])]) {
    for (const mark of [set.default, set.first, set.even]) if (mark) all.set(JSON.stringify(mark), mark);
  }
  let out = odtBytes, nth = 0;
  for (const [key, mark] of all) {
    const on: ZoneShows = (master) => { const at = zoneMark(master); return (suffix) => JSON.stringify(at(suffix)) === key; };
    nth++;
    out = applyPictureMarkOdf(applyWatermarkOdf(out, mark.watermark, nth, on), mark.picture, nth, on);
  }
  return out;
}
function applyPictureMarkOdf(odtBytes: Uint8Array, pic: PictureMark | null | undefined, nth: number, on: ZoneShows): Uint8Array {
  // The file's own metafile where it kept one, else the picture shown.
  const kept = pic ? keptPictureFor(pic, 'odt') : null;
  const m = pic && (kept ? [pic.src, kept.mime] : /^data:(image\/[a-z+]+);base64,(.*)$/i.exec(pic.src));
  if (!pic || !m) return odtBytes;
  const files = unzipSync(odtBytes);
  const stylesBytes = files['styles.xml'];
  if (!stylesBytes) return odtBytes;
  const styles = strFromU8(stylesBytes);
  const num = pageLayoutCm(styles);
  const areaH = (num('fo:page-height') || 29.7) - num('fo:margin-top') - num('fo:margin-bottom');
  const pt = (cm: number) => (cm / 2.54) * 72, cm = (v: number) => `${Math.round((v / 72) * 2.54 * 1000) / 1000}cm`;
  const size = pictureMarkSize(pic, pt(Math.max(1, lengthOfPageLayout(styles))), pt(Math.max(1, areaH)));
  const ext = kept?.ext ?? (m[1].toLowerCase() === 'image/jpeg' ? 'jpg' : m[1].toLowerCase().slice(6).replace('+xml', ''));
  const path = `Pictures/edenPictureMark${nth > 1 ? nth : ''}.${ext}`;
  files[path] = kept?.bytes ?? Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  const manifest = files['META-INF/manifest.xml'];
  if (manifest) {
    files['META-INF/manifest.xml'] = strToU8(strFromU8(manifest).replace('</manifest:manifest>',
      `<manifest:file-entry manifest:full-path="${path}" manifest:media-type="${m[1].toLowerCase()}"/></manifest:manifest>`));
  }
  const minted = `<style:style style:name="WmkPic${nth}" style:family="graphic"><style:graphic-properties`
    + ` draw:stroke="none" draw:fill="none" draw:color-mode="${pic.washout ? 'watermark' : 'standard'}"`
    + ' style:run-through="background" style:wrap="run-through" style:number-wrapped-paragraphs="no-limit"'
    + ' style:vertical-pos="middle" style:vertical-rel="page-content"'
    + ' style:horizontal-pos="center" style:horizontal-rel="page-content" style:flow-with-text="false"/></style:style>';
  const frame = `<draw:frame text:anchor-type="char" draw:z-index="0" draw:name="${PICTURE_MARK_NAME}${nth}" draw:style-name="WmkPic${nth}"`
    + ` svg:width="${cm(size.w)}" svg:height="${cm(size.h)}"><draw:image xlink:href="${path}" xlink:type="simple"`
    + ` xlink:show="embed" xlink:actuate="onLoad" draw:mime-type="${m[1].toLowerCase()}"/></draw:frame>`;
  files['styles.xml'] = strToU8(injectIntoHeaderZones(injectAutomaticStyles(ensureDrawNamespaces(styles), minted), frame, on));
  return rezipOdt(files);
}

// Splice out-of-flow decor shapes into EVERY header zone of the master page — the
// first-page and even-page variants show them too, so a zone left out would blank the
// decor on those pages. A zone with no paragraph gets one that reserves no band: a
// Header paragraph would be a line's height LibreOffice pushes the body down by.
// `on` names the zones of a master page that show them, where not all do.
function injectIntoHeaderZones(styles: string, shapes: string, on?: ZoneShows): string {
  const shapePara = `<text:p text:style-name="EdenDecorBand">${shapes}</text:p>`;
  // In the schema's order; a variant needs an element of its own where it differs.
  const blankFor = (master: string) => {
    const shows = on?.(master);
    return (['', '-left', '-first'] as const).filter((s) => !s || (shows && shows(s) !== shows('')))
      .map((s) => `<style:header${s}>${!shows || shows(s) ? shapePara : '<text:p text:style-name="EdenDecorBand"/>'}</style:header${s}>`).join('');
  };
  const band = '<style:header-style><style:header-footer-properties fo:min-height="0cm" fo:margin-bottom="0cm"/></style:header-style>';
  const out = styles.replace(/<style:header-style\s*\/>/g, band)
    .replace(/(<style:page-layout\b[^>]*>)((?:(?!<\/style:page-layout>)[\s\S])*?)(<style:footer-style|<\/style:page-layout>)/g,
      (m, open, body, end) => (body.includes('<style:header-style') ? m : `${open}${body}${band}${end}`));
  // Every master page, the section masters included: the decor shows on their pages too.
  // Self-closing first, or a greedy attribute run eats the `/` and the open form swallows
  // an empty master page together with the next one's closing tag.
  const masters = out.replace(/<style:master-page\b[^>]*\/>|<style:master-page\b[^>]*>[\s\S]*?<\/style:master-page>/g, (master) => {
    const shows = on?.(master);
    if (shows && !['', '-left', '-first'].some((s) => shows(s))) return master;
    if (!/<style:header[\s/>]/.test(master)) {
      return master.endsWith('/>')
        ? master.replace(/\/>$/, () => `>${blankFor(master)}</style:master-page>`)
        : master.replace(/(<style:master-page\b[^>]*>)/, (m) => `${m}${blankFor(master)}`);
    }
    return master.replace(/<style:header(-first|-left)?\s*\/>|<style:header(-first|-left)?>([\s\S]*?)<\/style:header(?:-first|-left)?>/g,
      (whole, selfSuffix: string | undefined, suffix: string | undefined, inner: string | undefined) => {
        if (shows && !shows(selfSuffix ?? suffix ?? '')) return whole;
        const tag = `style:header${selfSuffix ?? suffix ?? ''}`;
        const para = inner == null ? null : /<text:p\b[^>]*?(\/?)>/.exec(inner);
        if (inner == null || !para) return `<${tag}>${shapePara}${inner ?? ''}</${tag}>`;
        // Into the zone's first paragraph, wherever it sits: one of its own would add a line.
        const opened = para[1] ? `${para[0].slice(0, -2)}>${shapes}</text:p>` : `${para[0]}${shapes}`;
        return `<${tag}>${inner.slice(0, para.index)}${opened}${inner.slice(para.index + para[0].length)}</${tag}>`;
      });
  });
  return !masters.includes('"EdenDecorBand"') || masters.includes('style:name="EdenDecorBand"') ? masters
    : injectAutomaticStyles(masters, '<style:style style:name="EdenDecorBand" style:family="paragraph"><style:paragraph-properties fo:line-height="0.01cm" fo:margin-top="0cm" fo:margin-bottom="0cm"/><style:text-properties fo:font-size="1pt"/></style:style>');
}

// Fold + punch marks as named <draw:line>s in the master page's header — the one place
// that repeats on every page, where LibreOffice's own DIN letter templates keep them.
// Page-relative position (from-top/from-left against "page"), out of flow like the
// watermark; the importers read the EdenFoldMark names back into the flag.
// The paragraph of its own a page-anchored picture rides (import's hoistPageFrames) is
// nothing in the editor, but a line in LibreOffice and a page break where a master page
// follows it: such frames go out in the body itself, as LibreOffice writes them.
const PAGE_FRAME_PARA = /<text:p text:style-name="Standard">((?:<draw:frame\b[^>]*text:anchor-type="page"[^>]*>(?:(?!<text:p\b|<\/text:p>|<\/draw:frame>)[\s\S])*<\/draw:frame>)+)<\/text:p>/g;
function hoistPageFramesOdf(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const xml = files['content.xml'] && strFromU8(files['content.xml']);
  if (!xml || !xml.includes('text:anchor-type="page"')) return odtBytes;
  const out = xml.replace(PAGE_FRAME_PARA, (m, frames: string, at: number) => (bodyLevel(xml, at) ? frames : m));
  if (out === xml) return odtBytes;
  files['content.xml'] = strToU8(out);
  return rezipOdt(files);
}
// Whether the element at `at` is a child of office:text itself, not of a cell, a list,
// a section or a frame.
function bodyLevel(xml: string, at: number): boolean {
  const start = xml.lastIndexOf('<office:text', at);
  if (start < 0) return false;
  let depth = 0;
  for (const m of xml.slice(start, at).matchAll(/<(\/?)([\w:-]+)[^>]*?(\/?)>/g)) {
    if (m[3]) continue;
    depth += m[1] ? -1 : 1;
  }
  return depth === 1;
}

function applyFoldMarksOdf(odtBytes: Uint8Array, on: boolean): Uint8Array {
  if (!on) return odtBytes;
  const files = unzipSync(odtBytes);
  const stylesBytes = files['styles.xml'];
  if (!stylesBytes) return odtBytes;
  const styles = strFromU8(stylesBytes);
  const minted =
    `<style:style style:name="FoldMark" style:family="graphic"><style:graphic-properties` +
    ` draw:stroke="solid" svg:stroke-color="#000000" svg:stroke-width="0.026cm" draw:fill="none"` +
    ` style:run-through="background" style:wrap="run-through" style:number-wrapped-paragraphs="no-limit"` +
    ` style:vertical-pos="from-top" style:vertical-rel="page"` +
    ` style:horizontal-pos="from-left" style:horizontal-rel="page" style:flow-with-text="false"/></style:style>`;
  const cm = (mm: number) => Math.round(mm * 10) / 100;
  const line = (name: string, x1Cm: number, mm: number, lenMm: number) =>
    `<draw:line text:anchor-type="paragraph" draw:z-index="1" draw:name="${name}" draw:style-name="FoldMark"` +
    ` svg:x1="${x1Cm}cm" svg:y1="${cm(mm)}cm" svg:x2="${Math.round((x1Cm + cm(lenMm)) * 1000) / 1000}cm" svg:y2="${cm(mm)}cm"/>`;
  // Fold marks on both edges; the punch mark only left, where the pages are filed.
  const pageWidthCm = parseFloat(/fo:page-width="([\d.]+)cm"/.exec(styles)?.[1] ?? '21');
  const rightX = Math.round((pageWidthCm - cm(MARK_START_MM + FOLD_MARK_LEN_MM)) * 1000) / 1000;
  const shapes = FOLD_MARK_MM.map((mm, i) =>
    line(`${FOLD_MARK_NAME}${i + 1}`, cm(MARK_START_MM), mm, FOLD_MARK_LEN_MM)
    + line(`${FOLD_MARK_NAME}${i + 1}R`, rightX, mm, FOLD_MARK_LEN_MM)).join('')
    + line(`${FOLD_MARK_NAME}Punch`, cm(MARK_START_MM), PUNCH_MARK_MM, PUNCH_MARK_LEN_MM);

  // Same splice as the watermark: declare draw:, mint the style, ride every header zone —
  // or give the master page a zero-height one.
  let out = styles.includes('xmlns:draw=')
    ? styles
    : styles.replace(/<office:document-styles\b/, '<office:document-styles xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"');
  out = injectAutomaticStyles(out, minted);
  files['styles.xml'] = strToU8(injectIntoHeaderZones(out, shapes));
  return rezipOdt(files);
}

// A length of the first page layout, in cm; styles before it carry margins of their own.
function pageLayoutCm(styles: string): (attr: string) => number {
  const props = /<style:page-layout-properties\b[^>]*>/.exec(styles)?.[0] ?? '';
  return (attr) => parseFloat(new RegExp(`${attr}="([\\d.]+)cm"`).exec(props)?.[1] ?? '0');
}

// The text width the page layout declares, in cm — the watermark spans it, as
// LibreOffice's does.
function lengthOfPageLayout(styles: string): number {
  const num = pageLayoutCm(styles);
  const width = num('fo:page-width');
  return width ? width - num('fo:margin-left') - num('fo:margin-right') : 17;
}

// LibreOffice's two flags for a numbered bibliography — [1] before each row, rows in
// citation order — live on the one text:bibliography-configuration in office:styles,
// with the brackets: a configuration without them shows a bare number (probed).
function applyBibliographyConfig(odtBytes: Uint8Array, bib: TocExport | undefined): Uint8Array {
  const numbered = bib?.citationStyle === 'numbered';
  if (!bib || (!numbered && !bib.citeBrackets)) return odtBytes;
  const { prefix, suffix } = bib.citeBrackets ?? SQUARE_BRACKETS;
  const files = unzipSync(odtBytes);
  const stylesBytes = files['styles.xml'];
  if (!stylesBytes) return odtBytes;
  const styles = strFromU8(stylesBytes);
  if (styles.includes('<text:bibliography-configuration')) return odtBytes;
  files['styles.xml'] = strToU8(styles.replace('</office:styles>',
    `<text:bibliography-configuration text:prefix="${escapeXml(prefix)}" text:suffix="${escapeXml(suffix)}"`
    + `${numbered ? ' text:numbered-entries="true"' : ''} text:sort-by-position="true"/></office:styles>`));
  return rezipOdt(files);
}

function rewriteStylesXml(odtBytes: Uint8Array, lang: ExportLanguage | null, pageFormat: PageFormat, orientation: Orientation, sheet: StyleSheet, usedTables: Set<string> = new Set(), usedLists: Set<string> = new Set(), tabIntervalCm: number = DEFAULT_TAB_INTERVAL_CM, mirrored = false, rtl = false, notes: NoteSettings = DEFAULT_NOTE_SETTINGS, hyphenate = false, pageNumbering: PageNumbering = DEFAULT_PAGE_NUMBERING, decor: PageDecor = EMPTY_PAGE_DECOR, lineNumbering: LineNumbering = DEFAULT_LINE_NUMBERING, lineGrid: LineGrid = DEFAULT_LINE_GRID, gutterCm = 0): Uint8Array {
  const files = unzipSync(odtBytes);
  const stylesBytes = files['styles.xml'];
  if (!stylesBytes) return odtBytes;

  let styles = strFromU8(stylesBytes);

  // Exact page box for the chosen format; odf-kit only emits its 5 presets, so
  // override the single fo:page-width/height in the page layout (round to 3 dp).
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const dims = pageDimsCm(pageFormat, orientation);
  styles = styles
    .replace(/fo:page-width="[^"]*"/, `fo:page-width="${round3(dims.w)}cm"`)
    .replace(/fo:page-height="[^"]*"/, `fo:page-height="${round3(dims.h)}cm"`);

  // Mirrored margins: fo:margin-left/right are the inner/outer pair, which is what
  // the editor already holds, so only the flag has to be written back.
  if (mirrored) {
    styles = styles.replace(/<style:page-layout /, '<style:page-layout style:page-usage="mirrored" ');
  }

  // The gutter is already inside fo:margin-left; LibreOffice's attribute says how much.
  if (gutterCm > 0) {
    styles = styles.replace(/<style:page-layout-properties /, `<style:page-layout-properties loext:margin-gutter="${round3(gutterCm)}cm" `);
  }

  // A right-to-left page: its columns fill from the right, as the editor draws them.
  if (rtl) {
    styles = styles.replace(/<style:page-layout-properties /, '<style:page-layout-properties style:writing-mode="rl-tb" ');
  }

  // ODF lays border and padding out *inside* the page margin, shrinking the text area;
  // the editor and Word (w:pgBorders offsetFrom="text") keep the text at the margins and
  // push the border out. Shrink the margins by border + padding so the text stays put.
  // One on the first page or the rest alone waits for the pair of masters (applyPagesBorder).
  const border = decor.border?.pages ? null : decor.border;
  let borderProps = '';
  if (border) styles = styles.replace(/<style:page-layout-properties [^>]*/, (m) => {
    const placed = placePageBorder(m, border, mirrored);
    borderProps = placed.border;
    return placed.props;
  });

  // Page background and page border ride the page layout, exactly where LibreOffice
  // keeps them (probed). The border is offset from the text area by fo:padding.
  const decorProps = [
    borderProps,
    decor.background ? `fo:background-color="${decor.background}"` : '',
  ].filter(Boolean).join(' ');
  if (decorProps) {
    styles = styles.replace(/<style:page-layout-properties /, `<style:page-layout-properties ${decorProps} `);
  }

  // The base style a plain text box chains to (textBoxGraphicStyle). Only the built-in
  // defaults that would leak are pinned: LibreOffice's own Frame carries 2mm outer
  // margins and a hairline border, which the editor's boxes don't have.
  const frameStyle = '<style:style style:name="Frame" style:family="graphic">'
    + '<style:graphic-properties fo:margin-left="0cm" fo:margin-right="0cm" fo:margin-top="0cm" fo:margin-bottom="0cm"'
    + ' fo:padding="0cm" fo:border="none"/></style:style>';
  styles = styles.includes('</office:styles>')
    ? styles.replace('</office:styles>', `${frameStyle}</office:styles>`)
    : styles.replace(/<office:automatic-styles\b/, `<office:styles>${frameStyle}</office:styles><office:automatic-styles`);

  // Line numbering is one document-wide element in office:styles (probed). LibreOffice
  // writes only what differs from the ODF defaults, so an unnumbered document has none.
  if (lineNumbering.on) {
    const cfg = `<text:linenumbering-configuration text:number-lines="true"`
      // ODF has no automatic distance: the one it has here, and a mark that it is.
      + ` text:offset="${round3(lineNumbering.distanceCm ?? autoDistanceCm(false))}cm"${lineNumbering.distanceCm == null ? ' edentext:offset="auto"' : ''} style:num-format="1"`
      + ` text:number-position="left" text:increment="${lineNumbering.interval}"`
      + ` text:count-empty-lines="${lineNumbering.countEmpty}"`
      + ` text:restart-on-page="${lineNumbering.restart === 'page'}"/>`;
    styles = styles.includes('</office:styles>')
      ? styles.replace('</office:styles>', `${cfg}</office:styles>`)
      : styles.replace(/<office:automatic-styles\b/, `<office:styles>${cfg}</office:styles><office:automatic-styles`);
  }

  // The line grid rides the page layout, lines only, as LibreOffice writes Word's
  // docGrid (probed); its line count is what fits the text area. Standard mode is the
  // one that lays lines out as Word does, and it lives on the default page layout.
  if (lineGrid.on) {
    const pitchCm = lineGrid.pitchPt / 72 * 2.54;
    styles = styles.replace(/<style:page-layout-properties [^>]*?(?=\/?>)/, (m) => {
      const cm = (a: string) => Number(new RegExp(`fo:${a}="([\\d.]+)cm"`).exec(m)?.[1] ?? 0);
      const lines = Math.max(1, Math.floor((cm('page-height') - cm('margin-top') - cm('margin-bottom') - cm('padding-top') - cm('padding-bottom')) / pitchCm));
      return `${m} style:layout-grid-mode="line" style:layout-grid-base-height="${round3(pitchCm)}cm"`
        + ` style:layout-grid-ruby-height="0cm" style:layout-grid-lines="${lines}"`
        + ' style:layout-grid-ruby-below="false" style:layout-grid-print="false" style:layout-grid-display="false"';
    });
    const standard = '<style:default-page-layout><style:page-layout-properties style:layout-grid-standard-mode="true"/></style:default-page-layout>';
    styles = styles.replace(/<style:default-page-layout\b[^>]*?(?:\/>|>[\s\S]*?<\/style:default-page-layout>)/, '');
    styles = styles.includes('</office:styles>')
      ? styles.replace('</office:styles>', `${standard}</office:styles>`)
      : styles.replace(/<office:automatic-styles\b/, `<office:styles>${standard}</office:styles><office:automatic-styles`);
  }

  // How the page-number field counts. ODF keeps the format on the page layout; the start
  // value is a property of the document's first paragraph (applyPageNumberStart).
  if (pageNumbering.format !== '1') {
    styles = styles.replace(
      /<style:page-layout-properties /,
      `<style:page-layout-properties ${odfPageNumAttrs(pageNumbering.format)} `,
    );
  }

  // Document spell-check language: set it on the base Standard paragraph style, which
  // every paragraph inherits from. LibreOffice and Word read this as the document
  // default language — an East Asian one from the asian slot (langAttrs) — beside the
  // other slot's.
  // The default-style says it too: text under no style (a grouped shape's, which
  // LibreOffice writes unstyled) otherwise takes the language of LibreOffice's own locale.
  // Its automatic font colour besides: LibreOffice takes a file stating none for black
  // chosen by hand, which stays dark on a dark fill (probed).
  let defaultText = 'style:use-window-font-color="true"';
  if (lang) {
    const main = tagOfOdf(lang);
    const attrs = Object.entries(langPairAttrs({ lang: lang.other, langAsian: main }))
      .map(([k, v]) => `${k}="${v}"`).join(' ');
    defaultText += ` ${attrs}`;
    styles = styles.replace(
      /(<style:style style:name="Standard"[\s\S]*?<style:text-properties\b[^>]*?)\/>/,
      `$1 ${attrs}/>`,
    );
  }

  // Automatic hyphenation. ODF counts fo:hyphenate as a *text* property, so it sits
  // beside the language on the style every paragraph inherits from — probed: in
  // paragraph-properties LibreOffice ignores it and drops it on the next save. Its two
  // limits ride along at LibreOffice's own defaults.
  if (hyphenate) {
    styles = styles.replace(
      /(<style:style style:name="Standard"[\s\S]*?<style:text-properties\b[^>]*?)\/>/,
      '$1 fo:hyphenate="true" fo:hyphenation-remain-char-count="2" fo:hyphenation-push-char-count="2"/>',
    );
  }

  // The only occurrences of "Liberation Serif" in styles.xml are the default
  // font-face declaration and the Standard style's font-name attributes.
  styles = styles.split(ODFKIT_DEFAULT_FONT).join(EXPORT_FONT);

  styles = styles.replace(
    '<style:master-page style:name="Default"',
    '<style:master-page style:name="Standard"',
  );

  // A right-to-left page's paragraphs take its direction and the edge it starts at from
  // the default-style: LibreOffice's own default is the physical left in either direction.
  const pageDir = rtl ? ' fo:text-align="right" style:writing-mode="rl-tb"' : '';

  // The document's tab interval, on the paragraph default-style. Always written: a file
  // that declares none falls back to ODF's own 2cm, which is not what the editor shows
  // (measured — LibreOffice puts a bare A⇥X at 2cm, not at its UI default of 1.25).
  // Widow-orphan control too, which a file declaring none does not have (probed).
  styles = styles.replace('<office:styles>', '<office:styles>'
    + `<style:default-style style:family="paragraph"><style:paragraph-properties fo:orphans="2" fo:widows="2"${pageDir} style:tab-stop-distance="${round3(tabIntervalCm)}cm"/><style:text-properties ${defaultText}/></style:default-style>`
    + notesStyles() + notesConfiguration(notes));

  // The separator belongs to the page layout, beside the margins it is measured against.
  styles = styles.replace(
    /<style:page-layout-properties\b[^>]*\/>/,
    (props) => `${props.slice(0, -2)}>${footnoteSepXml(notes.separator)}</style:page-layout-properties>`,
  );

  // odf-kit's Standard style carries fo:margin-bottom="0.212cm", but the editor (like
  // LibreOffice and Word) has no paragraph spacing by default — every paragraph and list
  // item inherits this, so zero it or the export gains ~6pt per block vs. the preview.
  styles = styles.replace(
    /(<style:style style:name="Standard"[\s\S]*?<style:paragraph-properties[^>]*?)fo:margin-bottom="[^"]*"/,
    `$1fo:margin-bottom="0cm"`,
  );


  // ODF requires a font-face declaration for every referenced font name.
  styles = styles.replace(
    '</office:font-face-decls>',
    `<style:font-face style:name="${HEADING_FONT}" svg:font-family="${HEADING_FONT}" style:font-family-generic="swiss" style:font-pitch="variable"/></office:font-face-decls>`,
  );

  // The document's named paragraph styles (Standard, Heading, Heading_20_N, Title, …)
  // with their parent chain: merged into odf-kit's own blocks, appended when new.
  styles = applyNamedStyles(styles, sheet, usedTables, usedLists, strFromU8(files['content.xml'] ?? new Uint8Array()));

  // The document's asian default where its Standard style names none: an East Asian
  // document's Han font, any other the western default.
  const cjk = lang ? cjkDocFont(tagOfOdf(lang)) : null;
  styles = styles.replace(
    /(<style:style style:name="Standard"[^>]*>(?:(?!<\/style:style>)[\s\S])*?<style:text-properties\b)([^>]*?)(\/?>)/,
    (m, head: string, attrs: string, end: string) =>
      /style:font-name-asian=/.test(attrs) ? m : `${head}${attrs} style:font-name-asian="${cjk ?? EXPORT_FONT}"${end}`,
  );

  files['styles.xml'] = strToU8(styles);
  return rezipOdt(files);
}


// Translate a TipTap mark set into odf-kit TextFormatting (bold/italic/underline,
// font family/size, colour, highlight). Shared by body runs and header/footer runs.
function formattingFromMarks(marks: TiptapNode['marks'] = []): TextFormatting {
  const tsm = marks.find(m => m.type === 'textStyle');
  const fmt: TextFormatting = {};
  if (marks.some(m => m.type === 'bold'))      fmt.bold = true;
  // Explicit weight (e.g. un-bolding heading text) overrides the bold shortcut.
  if (tsm?.attrs?.fontWeight) {
    const fw = String(tsm.attrs.fontWeight);
    fmt.fontWeight = (/^\d+$/.test(fw) ? Number(fw) : fw) as TextFormatting['fontWeight'];
  }
  if (marks.some(m => m.type === 'italic'))     fmt.italic = true;
  if (marks.some(m => m.type === 'underline'))  fmt.underline = true;
  if (marks.some(m => m.type === 'strike'))     fmt.strikethrough = true;
  if (marks.some(m => m.type === 'superscript')) fmt.superscript = true;
  else if (marks.some(m => m.type === 'subscript')) fmt.subscript = true;
  if (tsm?.attrs?.fontFamily && typeof tsm.attrs.fontFamily === 'string') {
    const ff = String(tsm.attrs.fontFamily);
    // Explicitly choosing the editor default should match the untagged
    // default, which resolves to EXPORT_FONT via the Standard style.
    fmt.fontFamily = directFontName(ff);
  }
  if (typeof tsm?.attrs?.fontSize === 'string' && tsm.attrs.fontSize) fmt.fontSize   = String(tsm.attrs.fontSize);
  if (tsm?.attrs?.color) {
    const c = normalizeColor(String(tsm.attrs.color));
    if (c && c !== AUTO_COLOR) fmt.color = c;
  }
  // Text highlight (background). odf-kit maps highlightColor → fo:background-color
  // natively for normal paragraphs; this covers the custom-attr-paragraph path
  // (CUST_P/CUST_H), which bypasses odf-kit's own mark handling.
  const hl = marks.find(m => m.type === 'highlight');
  if (hl?.attrs?.color) {
    const c = normalizeColor(String(hl.attrs.color));
    if (c) fmt.highlightColor = c;
  }
  return fmt;
}

// Hyperlink target of a run, if any. odf-kit's native run path handles the link mark
// itself; this covers the custom emitters (CUST_P/_H, cells) that bypass it.
function linkHrefOf(marks: TiptapNode['marks'] = []): string | undefined {
  const href = marks.find(m => m.type === 'link')?.attrs?.href;
  return href ? String(href) : undefined;
}

// The sheet of the export in flight, so the run emitters can resolve character styles
// without threading it through every cell/list helper (mirrors docLangTag in docx.ts).
let exportSheet: StyleSheet = builtinStyleSheet();
// Set with it: the list in a cell before that a cell's list counts on from.
let cellListLinks = new Map<TiptapNode, TiptapNode>();
let exportWordLayout = false;
// Whether the file says its tab stops count from the text margin, as the editor's do.
let exportTabsFromMargin = false;
// What a decimal stop names that no paragraph's amounts speak for, a style's or an index's.
let exportTabSign = '.';
// The page's direction, which the paragraph default-style carries with its edge.
let exportPageRtl = false;
let exportIndexDirs = new Map<string, 'ltr' | 'rtl'>();
let exportChapterStyles = new Set<string>();
let exportListedStyles = new Map<string, number>(); // those counting in a further list, and where
// The styles of one's own under a heading's that only numbered chapters wear. LibreOffice
// numbers those only where the style names the outline's list (probed).
function chapterStylesOf(doc: TiptapNode, sheet: StyleSheet): Set<string> {
  const chapters = new Set<string>(), others = new Set<string>();
  const walk = (n: TiptapNode) => {
    const name = n.attrs?.styleName;
    if (typeof name === 'string' && (n.type !== 'heading' || numberingLevel(n.attrs))) (n.type === 'heading' && !sheet.paragraph[name]?.numLevel ? chapters : others).add(name);
    n.content?.forEach(walk);
  };
  if (!outlineIsEmpty(sheet.outline)) walk(doc);
  const underHeading = (name: string): boolean => {
    const seen = new Set<string>();
    for (let s = sheet.paragraph[name]; s && !seen.has(s.name); s = sheet.paragraph[s.parent ?? '']) { if (s.outlineLevel) return true; seen.add(s.name); }
    return false;
  };
  return new Set([...chapters].filter((n) => !others.has(n) && !sheet.paragraph[n]?.outlineLevel && underHeading(n)));
}
// The document language as a tag, for the shape text that inherits none (replaceTextBoxes).
let exportDocLangs: { lang: string | null; langAsian: string | null } = { lang: null, langAsian: null };

// Emit each text node as an odf-kit run; link-marked runs become <text:a> via addLink.
// `force` bakes formatting onto every run regardless of marks — for header/region cells,
// whose formatting is presentational (CSS) in the editor and so isn't stored as marks.
function applyRuns(p: ParagraphBuilder | CellBuilder, content: TiptapNode[] = [], force: TextProps = {}) {
  const forced = Object.keys(force).length ? textFormatting(force) : null;
  for (const node of content) {
    if (node.type !== 'text' || !node.text) continue;
    const fmt = formattingFromMarks(node.marks);
    // A named character style: bake its resolved formatting under the run's own marks (so
    // odf-kit always mints a span) and mark the run for applyCharacterStyles to re-point.
    const charStyle = charStyleOf(node.marks);
    const prefix = charStyle ? `${CST}${charStyle}${CST}` : '';
    if (charStyle) {
      const own = { ...fmt };
      Object.assign(fmt, charFormatting(exportSheet, charStyle), own);
    }
    // A cell's header/region formatting is presentational (CSS) in the editor, so bake it
    // under the run's own marks; an explicit un-bold (fontWeight:normal) still wins.
    if (forced) {
      const direct = { ...fmt };
      Object.assign(fmt, forced, direct);
      if (!direct.bold && fmt.fontWeight === 'normal') delete fmt.bold;
      // A link keeps its own paint: LibreOffice's Internet Link style and the editor's
      // a-rule both outrank the region color, so the bake must not override it.
      if (!direct.color && node.marks?.some((m) => m.type === 'link' && !m.attrs?.plain)) {
        delete fmt.color;
      }
    }
    const f = Object.keys(fmt).length ? fmt : undefined;
    const href = linkHrefOf(node.marks);
    if (href) p.addLink(prefix + node.text, href, f);
    else p.addText(prefix + node.text, f);
  }
}

// ODF splits a language tag over attributes, one per part it has, and adds the whole tag
// where they cannot say it (a variant).
// An East Asian or a complex-script language belongs in its own slot: that is the only one
// LibreOffice and Word read such text from — fo:language would say it unread.
function langAttrs(odf: OdfLanguage): Record<string, string> {
  const values = [odf.language, odf.script, odf.country, odf.variant && tagOfOdf(odf)];
  return Object.fromEntries(LANG_ATTRS[langSlot(odf.language)].map((name, i) => [name, values[i]]).filter(([, v]) => v));
}

// A block's or a run's languages, each in the slot of its script; the later tag wins
// its slot, so `langAsian` outranks an older document's asian `lang`.
function langPairAttrs(attrs: { lang?: unknown; langAsian?: unknown } | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tag of [attrs?.lang, attrs?.langAsian]) {
    const odf = typeof tag === 'string' ? odfFromTag(tag) : null;
    if (odf) Object.assign(out, langAttrs(odf));
  }
  return out;
}

// CSS line styles → ODF's own names for the same shapes.
const ODF_LINE_STYLE: Record<string, string> = { dotted: 'dotted', dashed: 'dash', wavy: 'wave' };

// The effects ODF carries but odf-kit's run formatting has no field for. Returned as
// the <style:text-properties> attributes applyTextEffects folds into the run's style.
export function odfExtraTextProps(marks: TiptapNode['marks'] = [], baseSizePt = DEFAULT_FONT_SIZE_PT): string {
  const a: string[] = [];
  a.push(...Object.entries(langPairAttrs(marks.find(m => m.type === 'textStyle')?.attrs)).map(([k, v]) => `${k}="${v}"`));
  const asian = marks.find(m => m.type === 'textStyle')?.attrs?.fontFamilyAsian;
  // Rides a sentinel odf-kit escapes as text, so only the quote is left to keep out.
  if (asian) a.push(`style:font-name-asian="${directFontName(String(asian)).replace(/"/g, "'")}"`);
  const caps = marks.find(m => m.type === 'textStyle')?.attrs?.caps;
  if (caps === 'smallCaps') a.push('fo:font-variant="small-caps"');
  else if (caps === 'uppercase' || caps === 'lowercase' || caps === 'capitalize') a.push(`fo:text-transform="${caps}"`);
  else if (caps === false) a.push('fo:text-transform="none"', 'fo:font-variant="normal"');
  // A run taking its style's line off (runBox.ts draws the styles' lines).
  const ownTs = marks.find(m => m.type === 'textStyle')?.attrs;
  if (ownTs?.noUnderline === true && !marks.some(m => m.type === 'underline')) a.push('style:text-underline-style="none"');
  if (ownTs?.noStrike === true && !marks.some(m => m.type === 'strike')) a.push('style:text-line-through-style="none"');
  // A run's own line states every attribute, so nothing of a style's line reaches it.
  for (const [type, kind] of [['underline', 'underline'], ['strike', 'line-through']] as const) {
    const m = marks.find(mk => mk.type === type);
    if (m) a.push(...Object.entries(odfStyleLine(markLine(m.attrs, type), kind)).map(([k, v]) => `${k}="${v}"`));
  }
  const em = marks.find(m => m.type === 'textStyle')?.attrs?.emphasis;
  if (isEmphasis(em)) a.push(`style:text-emphasize="${em}"`);
  else if (em === false) a.push('style:text-emphasize="none"');
  if (marks.find(m => m.type === 'textStyle')?.attrs?.color === AUTO_COLOR) a.push('style:use-window-font-color="true"');
  if (marks.find(m => m.type === 'textStyle')?.attrs?.fontStyle === 'normal' && !marks.some(m => m.type === 'italic')) a.push('fo:font-style="normal"');
  a.push(...Object.entries(effectsToOdf(marks.find(m => m.type === 'textStyle')?.attrs ?? {})).map(([k, v]) => `${k}="${v}"`));
  const ts = marks.find(m => m.type === 'textStyle')?.attrs;
  const box = parseBorderAttr(ts?.textBorder as string | null);
  if (box === 'none') a.push('loext:border="none"');
  else if (box) {
    a.push(`loext:border="${box.widthPt}pt ${box.line} ${box.color}"`);
    if (typeof ts?.textBorderPadding === 'number') a.push(`loext:padding="${ts.textBorderPadding}pt"`);
  }
  const spacing = ts?.letterSpacing;
  if (typeof spacing === 'number') a.push(`fo:letter-spacing="${spacing ? `${spacing}pt` : 'normal'}"`);
  // ODF kerns on or off; a DOCX run's starting size goes as the state drawn at the run's size.
  const kerns = runKerns(ts);
  if (kerns != null) a.push(`style:letter-kerning="${kerns}"`);
  const scale = normalizeTextScale(ts?.textScale);
  if (scale) a.push(`style:text-scale="${scale}%"`);
  // A fitted width (DOCX w:fitText) has no ODF property and LibreOffice drops it (probed):
  // it rides this editor's own attributes, which LibreOffice leaves alone.
  if (typeof ts?.fitTextWidth === 'number' && ts.fitTextWidth > 0) {
    a.push(`edentext:fit-text-width="${ts.fitTextWidth}pt"`);
    if (Number.isInteger(ts.fitTextId)) a.push(`edentext:fit-text-id="${ts.fitTextId}"`);
  }
  // Two lines in one, rotated and animated text (utils/eastAsianLayout.ts), as LibreOffice
  // maps DOCX's; ODF's blinking is yes or no, so the DOCX kind rides this editor's own attribute.
  a.push(...Object.entries(eastAsianToOdf(ts ?? {})).map(([k, v]) => `${k}="${escapeXml(v)}"`));
  // ODF places a raised run in percent of its font size, Word and the editor in pt.
  const pos = marks.find(m => m.type === 'textStyle')?.attrs?.textPosition;
  if (typeof pos === 'number' && Number.isFinite(pos)) {
    a.push(`style:text-position="${Math.round((pos / runSizePt(marks, baseSizePt)) * 10000) / 100}% 100%"`);
  }
  return a.join(' ');
}

// The run's own size where it declares one, else the block's (a heading run resolves to
// the level's size) — the reference for the percentage above; import mirrors this.
function runSizePt(marks: TiptapNode['marks'], baseSizePt: number): number {
  const size = marks?.find(m => m.type === 'textStyle')?.attrs?.fontSize;
  const pt = size ? parseFloat(String(size)) : NaN;
  return Number.isFinite(pt) && pt > 0 ? pt : baseSizePt;
}

function charStyleOf(marks: TiptapNode['marks']): string | null {
  const name = marks?.find(m => m.type === 'charStyle')?.attrs?.name;
  return typeof name === 'string' && name ? name : null;
}

// A character style's resolved props as odf-kit run formatting (baked so the file still
// looks right for readers that ignore the style reference).
function charFormatting(sheet: StyleSheet, name: string): Record<string, unknown> {
  return textFormatting(resolveStyle(sheet, name, 'character').text);
}

// Prefix the sentinel on every run carrying such an effect, wherever it sits — odf-kit
// reads marks itself on its native paths, so the pre-pass is what reaches all of them.
function markTextEffects(node: TiptapNode, baseSizePt = DEFAULT_FONT_SIZE_PT, sheet?: StyleSheet, baseFont = ODFKIT_DEFAULT_FONT, inList = false): TiptapNode {
  if (node.type === 'text') {
    const cs = sheet && charStyleOf(node.marks);
    const csSize = cs ? resolveStyle(sheet, cs, 'character').text.fontSizePt : null;
    let extra = odfExtraTextProps(node.marks, csSize ?? baseSizePt);
    // odf-kit writes a list paragraph's runs itself and has no weight but bold.
    const weight = inList && node.marks?.find((m) => m.type === 'textStyle')?.attrs?.fontWeight;
    if (weight && !node.marks?.some((m) => m.type === 'bold')) extra = `${extra} fo:font-weight="${escapeXml(String(weight))}"`.trim();
    // LibreOffice keeps OpenType features in the font name, so the run names its family.
    const feats = node.marks?.find((m) => m.type === 'textStyle')?.attrs?.fontFeatures;
    if (normalizeFeatures(feats)) {
      const own = node.marks?.find((m) => m.type === 'textStyle')?.attrs?.fontFamily;
      const family = own ? directFontName(String(own))
        : twinFontName(String((cs && resolveStyle(sheet!, cs, 'character').text.fontFamily) || baseFont));
      const name = joinFontName(family, feats).replace(/"/g, "'");
      extra = `${extra} style:font-name="${name}" fo:font-family="'${name}'"`.trim();
    }
    // A character style's automatic colour mints no span of its own: the extra props do.
    if (cs && resolveStyle(sheet, cs, 'character').text.color === AUTO_COLOR && !/use-window-font-color/.test(extra)
      && !node.marks?.some((m) => m.type === 'textStyle' && m.attrs?.color)) {
      extra = `${extra} style:use-window-font-color="true"`.trim();
    }
    // Nor do the style's languages, effects, hidden text and East Asian layout, which odf-kit's run
    // formatting cannot bake: they go into the run's own style, the named one its parent.
    if (cs) {
      const own = node.marks?.find((m) => m.type === 'textStyle')?.attrs ?? {};
      const st = resolveStyle(sheet, cs, 'character').text;
      const em = isEmphasis(st.emphasis) ? { 'style:text-emphasize': st.emphasis } : {};
      // What the run states itself (its highlight, superscript) odf-kit writes apart.
      const apart = [node.marks?.some((m) => m.type === 'highlight') && 'fo:background-color',
        node.marks?.some((m) => m.type === 'superscript' || m.type === 'subscript') && 'style:text-position'];
      // The style's line in its shape, as the baked formatting can only draw a plain one.
      const has = (t: string) => node.marks?.some((m) => m.type === t);
      const lines = { ...(st.underline && !has('underline') && !own.noUnderline ? odfStyleLine(st.underline, 'underline') : {}),
        ...(st.strike && !has('strike') && !own.noStrike ? odfStyleLine(st.strike, 'line-through') : {}) };
      const langs = langPairAttrs({ lang: own.lang ? null : st.lang, langAsian: own.langAsian ? null : st.langAsian });
      const fx = Object.entries({ ...langs, ...effectsToOdf(st), ...eastAsianToOdf(st), ...em, ...charBoxToOdf(st), ...lines })
        .filter(([k]) => !extra.includes(`${k}=`) && !Object.keys(effectsToOdf(own)).includes(k) && !apart.includes(k));
      if (fx.length) extra = `${extra} ${fx.map(([k, v]) => `${k}="${escapeXml(v)}"`).join(' ')}`.trim();
    }
    // odf-kit reads the marks itself and has no automatic colour: the extra props carry it.
    const marks = node.marks?.map((m) => m.type === 'textStyle' && m.attrs?.color === AUTO_COLOR ? { ...m, attrs: { ...m.attrs, color: null } } : m);
    // The empty trailing pair marks where the run ends: a bare run following would
    // otherwise be indistinguishable from the run's own text and get wrapped with it.
    // ODF has no embedding element: the controls round the text say it (utils/bidiEmbed.ts).
    const text = withBidiControls(node.text ?? '', node.marks?.find((m) => m.type === 'textStyle')?.attrs?.bidiEmbed);
    if (extra) return { ...node, marks, text: `${TEF}${extra}${TEF}${text}${TEF}${TEF}` };
    // The same for a named style, whose run gets no span where nothing is formatted.
    if (cs && sheet.character[cs]) return { ...node, text: `${text}${CST}${CST}` };
    return text === node.text ? node : { ...node, text };
  }
  if (!node.content?.length) return node;
  // A named style's size is the reference for a raised run's percentage (a Title's
  // -2pt is a smaller share of its 28pt); import resolves against the same chain.
  const ownStyle = node.attrs?.styleName ?? node.attrs?.noteStyle;
  const named = sheet && typeof ownStyle === 'string'
    ? (node.attrs?.noteStyle && !sheet.paragraph[ownStyle] ? NOTE_FONT_SIZE_PT : resolveStyle(sheet, ownStyle, 'paragraph').text.fontSizePt) : null;
  const heading = node.type === 'heading' || node.type === CUST_H;
  // A heading in a style of its own (an outline level on body text) is that style's size.
  const base = named ?? (heading
    ? parseFloat(HEADING_STYLE_OVERRIDES[Math.min(Math.max(Number(node.attrs?.level) || 1, 1), HEADING_STYLE_OVERRIDES.length) - 1].fontSize)
    : baseSizePt);
  const styleName = typeof ownStyle === 'string' ? ownStyle : heading ? `Heading ${Number(node.attrs?.level) || 1}` : null;
  const font = (typeof node.attrs?.fontFamily === 'string' && node.attrs.fontFamily)
    || (sheet && styleName && sheet.paragraph[styleName] ? resolveStyle(sheet, styleName, 'paragraph').text.fontFamily : null)
    || (heading ? 'Liberation Sans' : baseFont);
  return { ...node, content: node.content.map((c) => markTextEffects(c, base, sheet, font, inList || node.type === 'listItem')) };
}

// odf-kit's list builder reads a run's marks itself and knows nothing about charStyle,
// and applyRuns never sees a list paragraph — so do its two jobs here: bake the style
// into direct marks (the run then gets a span) and prefix the CST sentinel for it.
function bakeListCharStyles(node: TiptapNode, sheet: StyleSheet, inList = false): TiptapNode {
  if (node.type === 'text') {
    const name = inList ? charStyleOf(node.marks) : null;
    if (!name) return node;
    return {
      ...node,
      text: `${CST}${name}${CST}${node.text ?? ''}`,
      marks: bakeMarks(node.marks ?? [], resolveStyle(sheet, name, 'character').text),
    };
  }
  if (!node.content?.length) return node;
  const nested = inList || node.type === 'bulletList' || node.type === 'orderedList';
  return { ...node, content: node.content.map(c => bakeListCharStyles(c, sheet, nested)) };
}

// The style's props as direct marks, with the run's own marks on top (as in applyRuns).
function bakeMarks(marks: TiptapMark[], t: TextProps): TiptapMark[] {
  const out = marks.filter(m => m.type !== 'textStyle');
  const own = marks.find(m => m.type === 'textStyle')?.attrs ?? {};
  const attrs: Record<string, unknown> = {};
  if (t.fontFamily) attrs.fontFamily = t.fontFamily;
  if (t.fontFamilyAsian) attrs.fontFamilyAsian = t.fontFamilyAsian;
  if (t.fontSizePt != null) attrs.fontSize = `${t.fontSizePt}pt`;
  if (t.color) attrs.color = t.color;
  for (const key of ['outline', 'shadow', 'relief', 'textOutline', 'textShadow', 'textGlow', 'textFxRaw', 'hidden', 'textCombine', 'textRotation', 'textRotationFit', 'textAnimation', 'emphasis', 'textScale', 'textPosition', 'textBorder', 'textBorderPadding'] as const) if (t[key] != null) attrs[key] = t[key];
  if (t.highlight && !marks.some(m => m.type === 'highlight')) out.push({ type: 'highlight', attrs: { color: t.highlight } });
  const raised = marks.some(m => m.type === 'superscript' || m.type === 'subscript') || own.textPosition != null;
  if ((t.vertAlign === 'superscript' || t.vertAlign === 'subscript') && !raised) out.push({ type: t.vertAlign });
  for (const [key, value] of Object.entries(own)) if (value != null) attrs[key] = value;
  // An explicit weight is the un-bold channel and outranks the style's bold.
  const flags = [[t.bold && own.fontWeight == null, 'bold'], [t.italic && own.fontStyle == null, 'italic'],
    [t.underline && !own.noUnderline, 'underline'], [t.strike && !own.noStrike, 'strike']] as const;
  for (const [on, type] of flags) {
    if (!on || marks.some(m => m.type === type)) continue;
    const l = type === 'underline' || type === 'strike' ? styleLine(t[type]) : null;
    const attrs = l && lineMarkAttrs(l, type as 'underline' | 'strike');
    out.push(attrs ? { type, attrs } : { type });
  }
  if (Object.keys(attrs).length) out.push({ type: 'textStyle', attrs });
  return out;
}

// TextProps as odf-kit run formatting.
function textFormatting(t: TextProps): Record<string, unknown> {
  const fmt: Record<string, unknown> = {};
  if (t.bold != null) fmt.bold = t.bold;
  if (t.italic != null) fmt.italic = t.italic;
  if (t.underline) fmt.underline = true;
  if (t.strike) fmt.strikethrough = true;
  if (t.fontFamily) fmt.fontFamily = directFontName(t.fontFamily);
  if (t.fontSizePt != null) fmt.fontSize = `${t.fontSizePt}pt`;
  if (t.color && t.color !== AUTO_COLOR) fmt.color = t.color;
  return fmt;
}

// The tooltip and target frame of a link go from the end of its address to its text:a, and
// neighbouring runs of one link into one.
function applyLinkDetails(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const xml = strFromU8(files['content.xml']), placed = joinLinks(placeOdfLinkDetails(xml));
  if (placed === xml) return odtBytes;
  files['content.xml'] = strToU8(placed);
  return rezipOdt(files);
}

function joinLinks(xml: string): string {
  let open = '';
  return xml.replace(/(<\/text:a>)?(<text:a\b[^>]*>)/g, (m, closed: string | undefined, tag: string) => {
    const same = !!closed && tag === open;
    open = tag;
    return same ? '' : m;
  });
}

// Whether a piece of XML closes every element it opens and no other.
function isWholeXml(xml: string): boolean {
  let depth = 0;
  for (const [tag] of xml.matchAll(/<[^>]*>/g)) {
    if (tag.startsWith('</')) depth--;
    else if (!tag.endsWith('/>')) depth++;
    if (depth < 0) return false;
  }
  return !depth;
}

// Resolve CST sentinels: point each marked run's span at its named character style
// (a clone of the automatic style whose parent becomes the named one), then strip it.
function applyCharacterStyles(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(CST)) return odtBytes;

  const minted: string[] = [];
  const nameByKey = new Map<string, string>();
  let counter = 0;

  const styleFor = (source: string, styleName: string): string => {
    const odfName = odfStyleName(unescapeXml(styleName));
    const auto = source ? findAutoStyle(content, source) : null;
    if (!auto) return odfName;
    const key = `${source}|${odfName}`;
    const existing = nameByKey.get(key);
    if (existing) return existing;
    const name = `TS${++counter}`;
    nameByKey.set(key, name);
    minted.push(
      auto
        .replace(/style:name="[^"]*"/, `style:name="${name}"`)
        .replace(/^<style:style\b[^>]*?(\/?)>/, (tag) => setTagAttrs(tag, { 'style:parent-style-name': odfName })),
    );
    return name;
  };

  // A name holds no tag and is never empty, unlike the pair that ends a run.
  const named = `${CST}([^${CST}<]+)${CST}`;
  // A run whose span only its text effects minted has the sentinel just in front of it.
  content = content.replace(new RegExp(`(${named})(<text:span\\b[^>]*>)`, 'g'), '$3$1');
  // The sentinel is its own span's: a note's anchor in a span holds the note's spans too.
  content = content.replace(
    new RegExp(`<text:span\\b((?:[^>]*[^/>])?)>((?:(?!</?text:(?:span|note|p)\\b)[^${CST}])*)${named}`, 'g'),
    (_m, attrs: string, before: string, run: string) => {
      const srcM = /text:style-name="([^"]*)"/.exec(attrs);
      const name = styleFor(srcM ? srcM[1] : '', run);
      const newAttrs = srcM
        ? attrs.replace(/text:style-name="[^"]*"/, `text:style-name="${name}"`)
        : ` text:style-name="${name}"${attrs}`;
      return `<text:span${newAttrs}>${before}`;
    },
  );
  // A run without a span gets one, a note's runs before the anchor holding them.
  const bareRe = new RegExp(`${CST}([^${CST}<]+)${CST}([^${CST}]+)${CST}${CST}`, 'g');
  for (let before = ''; before !== content;) {
    before = content;
    content = content.replace(bareRe, (_m, name: string, run: string) => (isWholeXml(run) ? `<text:span text:style-name="${odfStyleName(unescapeXml(name))}">${run}</text:span>` : run));
  }
  content = content.replace(new RegExp(`${CST}[^${CST}]*${CST}`, 'g'), '');

  if (minted.length) {
    content = injectAutomaticStyles(content, minted.join(''));
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Merge each TEF sentinel's effects into that run's own automatic text style (cloned,
// since the style is shared) and wrap a run that got no span in one. Shared by
// content.xml (body) and styles.xml (header/footer), which mint their styles separately.
function resolveTextEffects(xml: string, mint: (styleXml: string) => void, prefix: string): string {
  if (!xml.includes(TEF)) return xml;
  const nameByKey = new Map<string, string>();
  const styleFor = (source: string, extra: string): string => {
    const key = `${source}|${extra}`;
    const existing = nameByKey.get(key);
    if (existing) return existing;
    const name = `${prefix}${nameByKey.size + 1}`;
    nameByKey.set(key, name);
    const auto = source ? findAutoStyle(xml, source) : null;
    const names = [...extra.matchAll(/([\w:.-]+)=/g)].map(m => m[1]);
    // A colour stated beside the automatic one would win.
    if (names.includes('style:use-window-font-color')) names.push('fo:color');
    mint(auto
      ? auto.replace(/style:name="[^"]*"/, `style:name="${name}"`)
          .replace(/<style:text-properties\b([^>]*?)(\/?)>/, (_m, attrs: string, slash: string) => {
            const kept = names.reduce((acc, n) => acc.replace(new RegExp(`\\s${n}="[^"]*"`, 'g'), ''), attrs);
            return `<style:text-properties${kept} ${extra}${slash}>`;
          })
      : `<style:style style:name="${name}" style:family="text"><style:text-properties ${extra}/></style:style>`);
    return name;
  };

  const tefRe = new RegExp(`${TEF}([^${TEF}]*)${TEF}`);
  // As in applyCharacterStyles, the sentinel is its own span's, not that of a note's anchor around it.
  let out = xml.replace(
    new RegExp(`<text:span\\b((?:[^>]*[^/>])?)>((?:(?!</?text:(?:span|note|p)\\b)[^${TEF}])*)${tefRe.source}((?:(?!</?text:(?:span|note)\\b)[\\s\\S])*)`, 'g'),
    (_m, attrs: string, before: string, extra: string, rest: string) => {
      const srcM = /text:style-name="([^"]*)"/.exec(attrs);
      const name = styleFor(srcM ? srcM[1] : '', extra);
      const newAttrs = srcM
        ? attrs.replace(/text:style-name="[^"]*"/, `text:style-name="${name}"`)
        : ` text:style-name="${name}"${attrs}`;
      return `<text:span${newAttrs}>${before}${rest.replace(new RegExp(tefRe.source, 'g'), '')}`;
    },
  );
  // A run whose only formatting is such an effect never got a span: give it one, up to
  // the next real element — a tab/line-break/space, a bookmark marker, a field or
  // a comment's annotation inside the run rides along, or the text behind it would fall out of the
  // span and lose the effect.
  // The annotation block is tempered to its first close tag, and (?=[\s>]) keeps it off
  // <office:annotation-end (\b sits before the hyphen) — either slip would stretch one
  // annotation across the next one's body and misplace the minted span's close.
  const inline = `<text:(?:tab|line-break|s|bookmark-start|bookmark-end)\\b[^>]*/>`
    + `|<office:annotation(?=[\\s>])(?:(?!</office:annotation>)[\\s\\S])*</office:annotation>`
    + `|<office:annotation-end\\b[^>]*/>`
    // A field element (reference, caption number, date…) holding only its text; spans and links nest their own.
    + `|<text:(?<fld>(?!span\\b|a\\b)[a-z-]+)\\b[^>]*>[^<]*</text:\\k<fld>>`
    // Ruby, a content control and a legacy form field (a range for a text one) hold elements of their own.
    + `|<field:fieldmark-(?:separator|end)\\b[^>]*/>`
    + `|<(?<ctl>text:ruby|loext:content-control|field:fieldmark(?:-start)?)(?=[\\s>])(?:(?!</\\k<ctl>>)[^${TEF}])*</\\k<ctl>>`;
  // The props never hold a tag, so a stray sentinel cannot pair across elements.
  out = out.replace(
    new RegExp(`${TEF}([^${TEF}<]+)${TEF}((?:[^<${TEF}]|${inline})*)(?:${TEF}${TEF})?`, 'g'),
    (_m, extra: string, text: string) => `<text:span text:style-name="${styleFor('', extra)}">${text}</text:span>`,
  );
  // Drop any sentinels not consumed above (defensive — never legitimate text).
  return out.split(TEF).join('');
}

function applyTextEffects(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  const before = strFromU8(contentBytes);
  const minted: string[] = [];
  const content = resolveTextEffects(before, (s) => minted.push(s), 'TE');
  if (content === before) return odtBytes;

  files['content.xml'] = strToU8(injectAutomaticStyles(content, minted.join('')));
  return rezipOdt(files);
}

// CHP<level>[:<display>]CHP<cached name>CHP — the cached name is what a reader shows before it
// resolves the field itself, so it rides along like LibreOffice writes it.
function chapterSentinel(node: TiptapNode): string {
  const level = Number(node.attrs?.level) || 1;
  const display = CHAPTER_DISPLAYS.indexOf(node.attrs?.display as ChapterDisplay);
  return `${CHP}${level}${display > 0 ? `:${display}` : ''}${CHP}${String(node.attrs?.text ?? '')}${CHP}`;
}

// A header's page fields → sentinel runs carrying the atom's marks, so they ride every
// odf-kit path — cells and text boxes included; applyInlineSentinels resolves them.
// ODF has no dashed page number: its dashes go out as text.
function replacePageFields(node: TiptapNode, pageCount: number): TiptapNode {
  if (!node.content?.length) return node;
  return {
    ...node,
    content: node.content.map((child) => {
      const format = asPageFieldFormat(child.attrs?.format) ?? '', dash = format === '-1-';
      const num = dash ? '1' : format, field = (s: string) => (dash ? `- ${s} -` : s);
      const text = child.type === 'pageNumber' ? field(`${PGN}${num}${PGN}`)
        : child.type === 'pageCount' ? field(`${PGC}${num}:${pageFieldNumber(pageCount, num || '1')}${PGC}`)
        : child.type === 'chapterField' ? chapterSentinel(child) : null;
      return text == null ? replacePageFields(child, pageCount) : { type: 'text', text, ...(child.marks ? { marks: child.marks } : {}) };
    }),
  };
}

// Emit a cell's inline content into odf-kit's run-based CellBuilder and, in lockstep,
// return a CellBlock[] descriptor. odf-kit serializes the runs into one <text:p>;
// applyCellBlocks splits on SEG and rebuilds real <text:h>/<text:p>/<text:list>.

// A segment is one paragraph, heading, or list item's paragraph; exactly one SEG
// between consecutive segments, so splitting yields one piece per segment in DFS order.
// Neither word processor passes the default style's spacing into a cell (LibreOffice's Table
// Contents zeroes both, Word's table styles the space below), and editor.css renders it that
// way — so the file says so too. A paragraph's own spacing still wins.
// A zone's paragraph without a style takes only the default style's text half (editor.css,
// both importers bake the rest in), so its spacing and line height go out explicitly over
// the default style it names as parent (both formats).
export function zoneParagraph(node: TiptapNode, sheet: StyleSheet): TiptapNode {
  if (node.type !== 'paragraph' || node.attrs?.styleName) return node;
  const def = resolveStyle(sheet, DEFAULT_STYLE).para;
  const a = node.attrs ?? {};
  const fill: Record<string, unknown> = {};
  if (def.spaceBefore && a.spaceBefore == null) fill.spaceBefore = 0;
  if (def.spaceAfter && a.spaceAfter == null) fill.spaceAfter = 0;
  if (def.lineHeight && def.lineHeight !== '1' && a.lineHeight == null) fill.lineHeight = '1';
  return Object.keys(fill).length ? { ...node, attrs: { ...a, ...fill } } : node;
}

// The named style a paragraph gets in the file: an item's is its list's, bulleted or numbered.
const odfStyleOf = (node: ListJson, list: string | null) =>
  list && jsonStyleName(node) === DEFAULT_STYLE ? list : jsonStyleName(node);

function cellParaStyle(attrs: TiptapNode['attrs']): ParaStyle {
  const style = paraStyleFromAttrs(attrs);
  if (attrs?.styleName) return { ...style, named: String(attrs.styleName) };
  const def = resolveStyle(exportSheet, DEFAULT_STYLE).para;
  if (!def.spaceBefore && !def.spaceAfter) return style;
  const spaceBefore = exportWordLayout ? style.spaceBefore : style.spaceBefore ?? 0;
  return { ...style, spaceBefore, spaceAfter: style.spaceAfter ?? 0 };
}

function buildCellContent(cell: TiptapNode, c: CellBuilder, force: TextProps = {}): CellBlock[] {
  const blocks: CellBlock[] = [];
  const state = { emitted: false }; // whether any segment has been emitted yet

  // A cell block carries no FSZ style of its own, so its font goes onto the runs, as the
  // editor renders its unmarked text.
  const emitSegment = (content: TiptapNode[] | undefined, attrs?: TiptapNode['attrs']) => {
    if (state.emitted) c.addText(SEG);
    state.emitted = true;
    const own: TextProps = { ...force };
    if (typeof attrs?.fontSize === 'string' && /pt$/.test(attrs.fontSize)) own.fontSizePt = parseFloat(attrs.fontSize);
    if (typeof attrs?.fontFamily === 'string' && attrs.fontFamily) own.fontFamily = attrs.fontFamily;
    if (typeof attrs?.fontFamilyAsian === 'string' && attrs.fontFamilyAsian) own.fontFamilyAsian = attrs.fontFamilyAsian;
    applyRuns(c, content ?? [], own);
  };

  const walkList = (listNode: TiptapNode, style: ListStyle | null, depth = 1, above: ListLevelProps[] = [], stated = hasNumChain(listNode)): CellListBlock => {
    const levels = [...above, levelPropsOf(listNode, style, depth)];
    const eff = effectiveListLevel(listNode.attrs ?? {}, listNode.type === 'orderedList', style, depth);
    const ordered = eff.kind === 'number';
    const start = ordered ? (listNode.attrs?.start as number) ?? eff.startAt : null;
    const items: CellListItem[] = [];
    for (const item of listNode.content ?? []) {
      if (item.type !== 'listItem') continue;
      const parts: CellListItem['parts'] = [];
      for (const child of item.content ?? []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') {
          const sub = walkList(child, style, depth + 1, levels, stated);
          parts.push(statesStart(listNode, item, child) ? sub : { ...sub, start: null });
        }
        else if (child.type === 'paragraph' || child.type === 'heading') {
          emitSegment(child.content, child.attrs); // one segment per paragraph, in DFS order
          parts.push({ kind: 'paragraph', style: { ...paraStyleFromAttrs(child.attrs, false), ...namedStyle(child) },
            level: child.type === 'heading' ? (child.attrs?.level as number) ?? 1 : null });
        }
      }
      items.push({ parts, labelless: parts[0]?.kind === 'list' });
    }
    // Raw attrs; applyCellBlocks resolves the depth defaults when it knows the depth.
    const chained = startsChain(listNode, style, depth) && (depth === 1 || !!listNode.attrs?.listStyleType);
    const listStyleType = chained ? 'multilevel' : eff.listStyleType === 'multilevel' ? null : eff.listStyleType;
    const bulletChar = ordered ? null : pictureBulletCharOf(listNode.attrs) ?? eff.bulletChar;
    return { kind: 'list', node: listNode, ordered, start, continues: ordered && listNode.attrs?.continueNumbering === true, listStyleType, bulletChar, items,
      look: { levels, markers: [...above.map(() => null), statedMarker(listNode, style, depth)] },
      ...(chained ? { chain: chainFmts(listNode, style, depth) } : {}), ...((stated || (eff.chainFormat && (!eff.listStyleType || eff.listStyleType === 'multilevel' || eff.listStyleType === NO_NUMBER))) && ordered && depth > 1 ? { stated: chainFmt(listNode, style, depth) } : {}),
      ...(style && depth === 1 && !listStyleOverridden(listNode) ? { named: odfStyleName(style.name), start: ordered ? (listNode.attrs?.start as number) ?? null : null } : {}),
      affixes: { ...(eff.numPrefix != null ? { numPrefix: eff.numPrefix } : {}), ...(eff.numSuffix != null ? { numSuffix: eff.numSuffix } : {}) } };
  };

  for (const block of cell.content ?? []) {
    if (block.type === 'paragraph') {
      emitSegment(block.content, block.attrs);
      blocks.push({ kind: 'paragraph', style: cellParaStyle(block.attrs) });
    } else if (block.type === 'heading') {
      emitSegment(block.content, block.attrs);
      const level = (block.attrs?.level as number) ?? 1;
      blocks.push({ kind: 'heading', level, style: { ...pairMargins(paraStyleFromAttrs(block.attrs), styleOf(block)), ...namedStyle(block) } });
    } else if (block.type === 'bulletList' || block.type === 'orderedList') {
      blocks.push(walkList(block, listStyleOf(block)));
    }
  }

  // Empty cell: odf-kit emits an empty <text:p/>; record one empty paragraph so
  // applyCellBlocks stays aligned and leaves it untouched.
  if (blocks.length === 0) {
    blocks.push({ kind: 'paragraph', style: cellParaStyle(undefined) });
  }
  return blocks;
}

// Per-column widths (cm) from the table's first row: the editor's proportional
// `colwidth` weights (tableView.ts) turned into absolute cm summing to the text width.
// With table:align="margins" this matches the preview. undefined → odf-kit even split.
function tableColumnWidthsCm(node: TiptapNode, contentWidthCm: number): string[] | undefined {
  const firstRow = (node.content ?? []).find(r => r.type === 'tableRow');
  if (!firstRow) return undefined;

  const weights: (number | null)[] = [];
  for (const cell of firstRow.content ?? []) {
    if (cell.type !== 'tableCell' && cell.type !== 'tableHeader') continue;
    const colspan = (cell.attrs?.colspan as number) ?? 1;
    const cw = cell.attrs?.colwidth as number[] | null | undefined;
    for (let k = 0; k < colspan; k++) weights.push(cw && cw[k] ? cw[k] : null);
  }
  if (weights.length === 0 || weights.every(w => w == null)) return undefined;

  const present = weights.filter((w): w is number => w != null);
  const avg = present.reduce((a, b) => a + b, 0) / present.length;
  const filled = weights.map(w => (w != null ? w : avg));
  const total = filled.reduce((a, b) => a + b, 0);

  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const cm = filled.map(w => round3((w / total) * contentWidthCm));
  // Absorb the rounding remainder into the last column so the widths sum exactly
  // to the text width (table:align="margins" scales otherwise).
  const sum = cm.reduce((a, b) => a + b, 0);
  cm[cm.length - 1] = round3(cm[cm.length - 1] + (contentWidthCm - sum));
  return cm.map(v => `${v}cm`);
}

// What rides on a table's own automatic style: its left/right margins (cm, from the
// outer-edge drag; negative ones reach into the page margin) and whether a page break
// may fall between its rows. null = a full-width table that may break, the common case.
function tablePropsOf(node: TiptapNode, contentWidthCm: number): TableProps | null {
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  let ml = Number(node.attrs?.marginLeft) || 0;
  let mr = Number(node.attrs?.marginRight) || 0;
  const mt = Math.max(0, Number(node.attrs?.marginTop) || 0);
  const mb = Math.max(0, Number(node.attrs?.marginBottom) || 0);
  const keepRows = node.attrs?.keepRows === true;
  const keepNext = node.attrs?.keepNext === true;
  const rowCount = (node.content ?? []).filter(r => r.type === 'tableRow').length;
  const repeatHeader = headerRowCount(node.attrs?.repeatHeader, rowCount);
  const breakBefore = node.attrs?.breakBefore === 'page';
  const si = Number(node.attrs?.sectionIndex);
  const sectionIndex = Number.isInteger(si) && si > 0 ? si : null;
  if (ml + mr > contentWidthCm - 1) ml = mr = 0;
  const mode = typeof node.attrs?.odtWritingMode === 'string' ? node.attrs.odtWritingMode : null;
  const align = node.attrs?.align === 'center' || node.attrs?.align === 'right' ? node.attrs.align : null;
  const autofit = node.attrs?.autofit === 'content' || node.attrs?.autofit === 'window' ? node.attrs.autofit : null;
  const alt = ([['title', 'altTitle'], ['desc', 'altText']] as const)
    .map(([tag, attr]) => (typeof node.attrs?.[attr] === 'string' && node.attrs[attr] ? `<table:${tag}>${escapeXml(node.attrs[attr] as string)}</table:${tag}>` : '')).join('');
  if (!ml && !mr && !mt && !mb && !keepRows && !keepNext && !repeatHeader && !breakBefore && sectionIndex == null && !mode && !align && !autofit && !alt) return null;
  return { ml: round3(ml), mr: round3(mr), mt: round3(mt), mb: round3(mb), keepRows, keepNext, repeatHeader, breakBefore, sectionIndex, widthCm: contentWidthCm, mode, align, autofit, alt };
}

// ODF's sides are the drawn ones, where a cell's left faces the column before it: a
// right-to-left table swaps them. A table running against its section names its mode, and a
// nested one always: LibreOffice does not reliably hand it its parent's (probed).
function physicalTables(node: TiptapNode, around = exportPageRtl, nested = false): TiptapNode {
  if (!node.content) return node;
  if (node.type !== 'table') return { ...node, content: node.content.map((c) => physicalTables(c, around, nested)) };
  const rtl = node.attrs?.dir === 'rtl' || (node.attrs?.dir !== 'ltr' && exportPageRtl);
  const swapped = (attrs: TiptapNode['attrs']): TiptapNode['attrs'] => {
    if (!rtl || !attrs) return attrs;
    const p = parseCellPadding(attrs.cellPadding);
    return { ...attrs, borderLeft: attrs.borderRight, borderRight: attrs.borderLeft, ...(p ? { cellPadding: [p[0], p[3], p[2], p[1]] } : {}) };
  };
  return {
    ...node,
    attrs: { ...swapped(node.attrs), ...(rtl !== around || nested ? { odtWritingMode: rtl ? 'rl-tb' : 'lr-tb' } : {}) },
    content: node.content.map((row) => ({ ...row, content: (row.content ?? []).map((cell) => ({
      ...cell, attrs: swapped(cell.attrs), content: (cell.content ?? []).map((c) => physicalTables(c, rtl, true)),
    })) })),
  };
}

// The body's blocks with their tables' drawn sides, each measured against its section. In
// one running against the document every table names its mode: LibreOffice does not hand
// it the section's either (probed).
function bodyTables(content: TiptapNode[], looks: Look[]): TiptapNode[] {
  let i = 0;
  return content.map((node) => {
    if (opensSectionJson(node)) i++;
    const { rtl } = looks[Math.min(i, looks.length - 1)];
    return physicalTables(node, rtl, rtl !== exportPageRtl);
  });
}

// A block and those in it with their direction spelled out, the document's where they have none.
function withOwnDir(node: TiptapNode): TiptapNode {
  const own = (node.type === 'paragraph' || node.type === 'heading') && node.attrs?.dir == null
    ? { attrs: { ...node.attrs, dir: exportPageRtl ? 'rtl' : 'ltr' } } : {};
  return { ...node, ...own, ...(node.content ? { content: node.content.map(withOwnDir) } : {}) };
}

// A formula cell as ODF writes it: LibreOffice's own formula language behind its
// `ooow:` prefix, plus the cached result as the cell's value. `own` is the stored formula
// where that language says less: a row added under the last one still counts in ABOVE.
type CellFormulaExport = { formula: string; own?: string; value: number | null; format: CellFormat | null };

function ensureOoowNamespace(content: string): string {
  if (content.includes('xmlns:ooow=')) return content;
  return content.replace(/<office:document-content\b/, '<office:document-content xmlns:ooow="http://openoffice.org/2004/writer"');
}

// One entry per real cell in document order (covered cells carry no formula and never
// match the regex), the same walk applyCellBlocks makes.
function applyCellFormulas(odtBytes: Uint8Array, cells: (CellFormulaExport | null)[], lang: string): Uint8Array {
  if (!cells.some(Boolean)) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let idx = 0;
  // A number format lives on the cell *style*, and odf-kit shares one style across
  // every cell — so a formatted cell gets a copy of it carrying the data style.
  const minted: string[] = [];
  const derived = new Map<string, string>();
  let source = strFromU8(contentBytes);
  const styleFor = (base: string, format: CellFormat): string => {
    const key = `${base}|${format}`;
    const existing = derived.get(key);
    if (existing) return existing;
    const name = `Cf${derived.size + 1}`;
    const dataName = `Ncell${derived.size + 1}`;
    derived.set(key, name);
    minted.push(odfCellNumberStyle(format, dataName, lang));
    const props = new RegExp(`<style:style style:name="${base}" style:family="table-cell"[^>]*>([\\s\\S]*?)</style:style>`)
      .exec(source)?.[1] ?? '';
    minted.push(
      `<style:style style:name="${name}" style:family="table-cell" style:data-style-name="${dataName}">`
      + `${props}</style:style>`,
    );
    return name;
  };

  let content = source.replace(
    /<table:table-cell\b([^>]*?)(\/?)>/g,
    (match, attrs: string, selfClose: string) => {
      const cell = cells[idx++];
      if (!cell) return match;
      const value = cell.value == null ? '' : ` office:value-type="float" office:value="${cell.value}"`;
      const base = /table:style-name="([^"]+)"/.exec(attrs)?.[1];
      const styled = cell.format && base
        ? attrs.replace(`table:style-name="${base}"`, `table:style-name="${styleFor(base, cell.format)}"`)
        : attrs;
      const formula = cell.formula ? ` table:formula="ooow:${escapeXml(cell.formula)}"` : '';
      const own = cell.own ? ` edentext:formula="${escapeXml(cell.own)}"` : '';
      return `<table:table-cell${styled}${formula}${own}${value}${selfClose}>`;
    },
  );
  if (cells.some((c) => c?.own) && !content.includes('xmlns:edentext=')) {
    content = content.replace('<office:document-content ', `<office:document-content xmlns:edentext="${EDENTEXT_NS}" `);
  }
  if (minted.length) content = ensureNumberNamespace(injectAutomaticStyles(content, minted.join('')));
  // `ooow:` in the value is a namespace prefix, so the reader resolves it against the
  // declarations: undeclared, LibreOffice reads the prefix as part of the formula and
  // prints "Expression is faulty" (probed).
  files['content.xml'] = strToU8(ensureOoowNamespace(content));
  return rezipOdt(files);
}

// The data style a formatted cell points at: how many decimals, whether the thousands
// are grouped, and the style family — percentage, currency and date each have their own.
function odfCellNumberStyle(format: CellFormat, name: string, lang: string): string {
  const spec = CELL_FORMAT_SPECS[format];
  const [code, country] = lang.split('-');
  // The style names the document's language: without it LibreOffice prints the
  // separators and the symbol of its own locale, not the ones the editor shows (probed).
  const at = `style:name="${name}" number:language="${code}"${country ? ` number:country="${country}"` : ''}`;
  if (spec.kind === 'date') return odfDateStyle(at, lang);
  const number = `<number:number number:decimal-places="${spec.decimals}"`
    + ` number:min-decimal-places="${spec.decimals}" number:min-integer-digits="1"`
    + `${spec.grouping ? ' number:grouping="true"' : ''}/>`;
  if (spec.kind === 'percent') {
    return `<number:percentage-style ${at}>${number}`
      + `<number:text>%</number:text></number:percentage-style>`;
  }
  if (spec.kind === 'currency') {
    const { symbol, before, space } = currencyParts(lang);
    const sym = `<number:currency-symbol number:language="${code}"`
      + `${country ? ` number:country="${country}"` : ''}>${escapeXml(symbol)}</number:currency-symbol>`;
    const gap = space ? `<number:text>${escapeXml(space)}</number:text>` : '';
    return `<number:currency-style ${at}>`
      + (before ? `${sym}${gap}${number}` : `${number}${gap}${sym}`)
      + `</number:currency-style>`;
  }
  return `<number:number-style ${at}>${number}</number:number-style>`;
}

// The locale's short date as ODF spells it: a `long` field is the zero-padded one, a
// long year the four-digit one.
function odfDateStyle(at: string, lang: string): string {
  const body = datePattern(lang).map((f) => {
    if (f.kind === 'literal') return `<number:text>${escapeXml(f.text)}</number:text>`;
    const long = f.kind === 'year' ? f.digits >= 4 : f.digits >= 2;
    return `<number:${f.kind}${long ? ' number:style="long"' : ''}/>`;
  }).join('');
  return `<number:date-style ${at}>${body}</number:date-style>`;
}

// A table's grid: where every real cell sits and what each slot reads, merged cells
// filling the box they span — so a formula's A1 is the cell the editor calls A1.
type CellGridJson = {
  at: Map<TiptapNode, CellRef>;
  rows: number;
  cols: number;
  calculates: boolean;
  text: (ref: CellRef) => string;
  format: (ref: CellRef) => unknown;
  cellAt: (ref: CellRef) => { formula: boolean } | undefined;
};

function cellText(node: TiptapNode): string {
  if (node.marks?.some((m) => m.type === 'deletion')) return '';
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(cellText).join('');
}

function tableGridJson(rows: TiptapNode[]): CellGridJson {
  const slots: ({ text: string; format: unknown; formula: boolean } | undefined)[][] = [];
  const at = new Map<TiptapNode, CellRef>();
  rows.forEach((row, r) => {
    slots[r] ??= [];
    let c = 0;
    for (const cell of row.content ?? []) {
      if (cell.type !== 'tableCell' && cell.type !== 'tableHeader') continue;
      while (slots[r][c] !== undefined) c++;
      at.set(cell, { row: r, col: c });
      const slot = { text: cellText(cell), format: cell.attrs?.cellFormat, formula: !!cell.attrs?.formula };
      const colspan = (cell.attrs?.colspan as number) ?? 1;
      const rowspan = (cell.attrs?.rowspan as number) ?? 1;
      for (let dr = 0; dr < rowspan; dr++) {
        slots[r + dr] ??= [];
        for (let dc = 0; dc < colspan; dc++) slots[r + dr][c + dc] = slot;
      }
      c += colspan;
    }
  });
  return {
    at,
    rows: rows.length,
    cols: Math.max(0, ...slots.map((s) => s.length)),
    calculates: slots.some((row) => row.some((s) => s?.formula)),
    text: (ref) => slots[ref.row]?.[ref.col]?.text ?? '',
    format: (ref) => slots[ref.row]?.[ref.col]?.format,
    cellAt: (ref) => slots[ref.row]?.[ref.col],
  };
}

// The cell's formula in LibreOffice's own language, plus the result it caches; a plain cell
// with a number format, or beside a formula, carries its value: LibreOffice reads a bare
// number in the program's language, not the document's.
function cellFormulaOf(cell: TiptapNode, grid: CellGridJson, loc: NumberLocale, lang: string): CellFormulaExport | null {
  const formula = typeof cell.attrs?.formula === 'string' ? cell.attrs.formula : '';
  const format = isCellFormat(cell.attrs?.cellFormat) ? cell.attrs.cellFormat : null;
  const self = grid.at.get(cell);
  if ((!formula && !format && !grid.calculates) || !self) return null;
  // A formula in error does not end the range of a direction: the total reading it is one too.
  const valueAt = (ref: CellRef) => cellValue(grid.text(ref), grid.format(ref), loc, lang) ?? (grid.cellAt(ref)?.formula ? 0 : null);
  const emptyAt = (ref: CellRef) => !grid.text(ref).trim() && !grid.cellAt(ref)?.formula;
  const ctx = { rows: grid.rows, cols: grid.cols, self, valueAt, emptyAt, cellAt: grid.cellAt };
  // A formatted text (a currency, a date) reads back as its value.
  const value = cellValue(grid.text(self), format, loc, lang);
  if (!formula && !format && value == null) return null;
  return { formula: formula ? toWriterFormula(formula, ctx, writerSigns(lang)) : '', ...(namesDirection(formula) ? { own: formula } : {}), value, format };
}

// Build an ODF table from a CUST_TABLE node, bypassing odf-kit's native walkTable to
// pass an explicit cell border (the native path emits none → invisible). Column widths
// come from tableColumnWidthsCm; when absent odf-kit distributes columns evenly.
function exportTable(node: TiptapNode, doc: OdtDocument, contentWidthCm: number, cellBlocks: CellBlock[][], tableMargins: (TableProps | null)[], tableStyleNames: (TableStyleRef | null)[], cellFormulas: (CellFormulaExport | null)[], numberLoc: NumberLocale, numberLang: string): void {
  const rows = (node.content ?? []).filter(r => r.type === 'tableRow');
  if (rows.length === 0) return;
  cellListsBefore(node, cellListLinks);
  const grid = tableGridJson(rows);
  // A nested table measures against its cell (replaceNestedTables), not the page.
  if (typeof node.attrs?.odtWidthCm === 'number') contentWidthCm = node.attrs.odtWidthCm;
  const margins = tablePropsOf(node, contentWidthCm);
  tableMargins.push(margins);
  // The named table style, if the registry still knows it: its name goes on the table's
  // automatic style (applyTableStyleNames), its text formatting is baked per cell.
  const styleName = typeof node.attrs?.tableStyle === 'string' ? node.attrs.tableStyle : null;
  const tableStyle = styleName ? exportSheet.table?.[styleName] : undefined;
  const look = parseTableLook(node.attrs?.tableLook);
  tableStyleNames.push(tableStyle && styleName ? { name: styleName, look } : null);
  const columnWidths = tableColumnWidthsCm(node, contentWidthCm - (margins ? margins.ml + margins.mr : 0));
  // Cell margins ride on every cell as a TRBL shorthand (ODF has no table-level one);
  // expandCellPadding splits it, since odf-kit only writes fo:padding and ODF only
  // allows one length there. A cell's own attr overrides the table's.
  const tablePad = parseCellPadding(node.attrs?.cellPadding) ?? DEFAULT_CELL_PADDING;
  const padValue = (p: CellPadding) => p.map(n => `${n}cm`).join(' ');
  const mergedColumn = columnThroughMerged(rows);
  doc.addTable((t: TableBuilder) => {
    for (const row of rows) {
      t.addRow((r: RowBuilder) => {
        for (const cell of row.content ?? []) {
          if (cell.type !== 'tableCell' && cell.type !== 'tableHeader') continue;
          // Emit the cell's runs (SEG-separated) and record its descriptor; addCell is
          // synchronous, so the push stays in document order, matching applyCellBlocks'
          // walk. Spans make odf-kit emit covered cells, which its cell regex never matches.
          const flow = cellTextFlow(cell.attrs?.textFlow);
          const opts: CellOptions = { padding: padValue(parseCellPadding(cell.attrs?.cellPadding) ?? tablePad)
            + (cell.attrs?.revMark && !mergedColumn ? ` ${REV_CELL}` : '') + (flow ? ` ${flow}` : '')
            + (cell.attrs?.noWrap === true ? ` ${NO_WRAP}` : '') + (cell.attrs?.fitText === true ? ` ${FIT_TEXT}` : '') + diagonalFlags(cell.attrs) };
          const colspan = (cell.attrs?.colspan as number) ?? 1;
          const rowspan = (cell.attrs?.rowspan as number) ?? 1;
          if (colspan > 1) opts.colSpan = colspan;
          if (rowspan > 1) opts.rowSpan = rowspan;
          // Cell shading → fo:background-color (odf-kit mints the cell style).
          const bg = cell.attrs?.backgroundColor;
          if (typeof bg === 'string') {
            const c = normalizeColor(bg);
            if (c) opts.backgroundColor = c;
          }
          // Content set against the middle/bottom of the box → style:vertical-align.
          const va = cell.attrs?.verticalAlign;
          if (va === 'middle' || va === 'bottom') opts.verticalAlign = va;
          // Per-side borders → fo:border-* (null = the table default border below).
          for (const side of BORDER_SIDES) {
            const b = parseBorderAttr(cell.attrs?.[side] as string | null);
            if (b === 'none') opts[side] = 'none';
            else if (b) opts[side] = `${b.widthPt}pt ${b.line} ${normalizeColor(b.color) ?? b.color}`;
          }
          // Header cells and a table style's regions render bold/font via CSS
          // (presentational), so bake that onto the runs for Word/LibreOffice.
          const force = regionText(tableStyle, cell.attrs?.region);
          if (bg === HEADER_SHADE) force.bold = true;
          cellFormulas.push(cellFormulaOf(cell, grid, numberLoc, numberLang));
          r.addCell((c: CellBuilder) => {
            cellBlocks.push(buildCellContent(cell, c, force));
          }, opts);
        }
      });
    }
  }, columnWidths ? { border: TABLE_BORDER, columnWidths } : { border: TABLE_BORDER });
}

// odf-kit joins a multi-child element's children with "\n"; inside a <text:p>/<text:h>
// that newline is significant and collapses to a space, adding a spurious space at any
// mid-word run boundary. Strip the bare "\n" separators (real spaces sit adjacent, kept).
function collapseRunWhitespace(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  content = content.replace(
    /<text:(p|h)\b(?:[^>]*[^/>])?>[\s\S]*?<\/text:\1>/g,
    (block) => block.replace(/\n/g, ''),
  );

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Rewrite the inline sentinels planted before serialization into real ODF elements:
// LBR → <text:line-break/>, TAB → <text:tab/> (both valid as bare paragraph text and
// inside <text:span>), and complete the decimal stop odf-kit only half-writes.
const CHAR_TAB_STOP = 'style:type="char=';

// The ODF line kind that goes with a fill character.
const ODF_LEADER_STYLE: Record<string, string> = { '.': 'dotted', '·': 'dotted', '-': 'dash', '_': 'solid' };

// odf-kit has no leader option and mints one automatic style per distinct option set,
// so the leader rides style:type — where a bare map would give two stops that agree on
// position and alignment the same style, and with it the same leader.
function applyTabLeaders(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  let content = strFromU8(contentBytes);
  if (!content.includes(LEAD)) return odtBytes;
  content = content.replace(new RegExp(`<style:tab-stops>\\s*<style:tab-stop style:position="0cm" style:type="${LEAD}"/>\\s*</style:tab-stops>`, 'g'), '<style:tab-stops/>');
  content = content.replace(new RegExp(`style:type="([a-z]+(?:=[0-9a-f]+)?)${LEAD}(.)"`, 'g'), (_m, type, ch) =>
    `style:type="${type}" style:leader-style="${ODF_LEADER_STYLE[ch]}" style:leader-text="${ch}"`);
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

function applyInlineSentinels(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (![LBR, TAB, CHAR_TAB_STOP, SPC, PGN, PGC, CHP].some((c) => content.includes(c))) return odtBytes;

  content = content.split(LBR).join('<text:line-break/>').split(TAB).join('<text:tab/>')
    .replace(new RegExp(`${SPC}+`, 'g'), (m) => (m.length > 1 ? `<text:s text:c="${m.length}"/>` : '<text:s/>'))
    .replace(new RegExp(`${PGN}(\\w*)${PGN}`, 'g'), (_m, f: string) =>
      `<text:page-number text:select-page="current"${f && ` ${odfNumFormatAttrs(f)}`}>${pageFieldNumber(1, f || '1')}</text:page-number>`)
    .replace(new RegExp(`${PGC}(\\w*):(\\w*)${PGC}`, 'g'), (_m, f: string, n: string) => `<text:page-count${f && ` ${odfNumFormatAttrs(f)}`}>${n}</text:page-count>`)
    .replace(new RegExp(`${CHP}(\\d)(?::(\\d))?${CHP}([\\s\\S]*?)${CHP}`, 'g'),
      (_m, level: string, display: string | undefined, name: string) =>
        `<text:chapter text:display="${CHAPTER_DISPLAYS[Number(display ?? 0)]}" text:outline-level="${level}">${name}</text:chapter>`);
  content = content.replace(new RegExp(`${CHAR_TAB_STOP}([0-9a-f]+)"`, 'g'), (_m, hex: string) => `style:type="char" style:char="${escapeXml(String.fromCodePoint(parseInt(hex, 16)))}"`);
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// ODF draw:transform for a rotated frame/shape: rotate() turns the box CCW radians (ours
// is CW degrees) about its corner, and translate() puts that corner where the unrotated
// box at (x, y) keeps its centre. It replaces svg:x/y, which LibreOffice misreads beside it.
function frameTransform(rotationDeg: number, widthCm: number, heightCm: number, xCm = 0, yCm = 0): string {
  if (!rotationDeg || !widthCm || !heightCm) return '';
  const a = (-rotationDeg * Math.PI) / 180;
  const cw = widthCm / 2;
  const ch = heightCm / 2;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const tx = r3(xCm + cw - cos * cw - sin * ch);
  const ty = r3(yCm + ch + sin * cw - cos * ch);
  return ` draw:transform="rotate (${a.toFixed(6)}) translate (${tx}cm ${ty}cm)"`;
}

// ODF style:wrap is the side TEXT flows on (inverse of the image side); horizontal-pos
// places the frame on that side. topBottom ⇒ no wrap, placed at noneAlign — centred
// for an image, but a box with no align of its own sits at the left, as the editor
// draws it. An offset frame is placed by coordinate instead (svg:x on the frame).
const ODF_WRAP_SIDE: Record<WrapSide, string> = { both: 'parallel', largest: 'biggest', dynamic: 'dynamic' };
type Contoured = { wrap: WrapMode; contour: ReturnType<typeof contourOf> };
// Text following the frame's outline instead of its box; only text beside it can.
const contourProps = ({ wrap, contour }: Contoured): string => (contour && (wrap === 'left' || wrap === 'right')
  ? ` style:wrap-contour="true" style:wrap-contour-mode="${contour.full ? 'full' : 'outside'}"` : '');
function imageWrapProps(wrap: WrapMode, offset: number | null, align?: string | null, dist?: WrapGap | null, noneAlign = 'center', textSide: WrapSide | null = null): string {
  const pos = offset != null ? 'from-left' : null;
  // Beside a side float only the text side is written; the frame's own offset covers
  // the other one. Above and below go with every mode that wraps.
  const beside = wrap === 'left' || wrap === 'right' ? textSide : null;
  const g = wrapGap(sideGap(dist ?? null, beside));
  const side = wrap === 'right' ? 'left' : wrap === 'left' ? 'right' : null;
  const gap = ([['top', g.top], ['bottom', g.bottom], ...(beside ? [['left', g.left], ['right', g.right]] : side ? [[side, g[side]]] : [])] as [string, number][])
    .filter(([, v]) => v > 0).map(([k, v]) => ` fo:margin-${k}="${v}cm"`).join('');
  // run-through reserves nothing; without style:run-through it sits behind the text,
  // which is LibreOffice's own default for a frame whose style has no parent.
  if (wrap === 'through') return `style:wrap="run-through" style:horizontal-pos="${pos ?? align ?? 'left'}"`;
  // LibreOffice paints a wrapped frame that leaves this out under every one in front of the text (probed).
  const over = 'style:run-through="foreground"';
  if (beside) return `${over} style:wrap="${ODF_WRAP_SIDE[beside]}" style:horizontal-pos="${pos ?? wrap}"${gap}`;
  if (wrap === 'left') return `${over} style:wrap="right" style:horizontal-pos="${pos ?? 'left'}"${gap}`;
  if (wrap === 'right') return `${over} style:wrap="left" style:horizontal-pos="${pos ?? 'right'}"${gap}`;
  return `${wrap === 'topBottom' ? `${over} ` : ''}style:wrap="none" style:horizontal-pos="${align ?? pos ?? noneAlign}"${wrap === 'topBottom' ? gap : ''}`;
}

// An as-char frame's margins, all four sides: the line makes room for each (probed).
const inlineMarginProps = (dist: unknown) => Object.entries(wrapGap(dist))
  .filter(([, v]) => v > 0).map(([k, v]) => ` fo:margin-${k}="${v}cm"`).join('');

// The inverse of the importer's as-char alignment map (import/odt.ts): a frame with no
// entry stands on the baseline, which is what a style-less as-char frame does anyway.
const INLINE_VALIGN_ODF: Record<string, string> = {
  middle: 'style:vertical-pos="middle" style:vertical-rel="baseline"',
  below: 'style:vertical-pos="bottom" style:vertical-rel="baseline"',
  'text-top': 'style:vertical-pos="top" style:vertical-rel="text"',
  'text-middle': 'style:vertical-pos="middle" style:vertical-rel="text"',
  'text-bottom': 'style:vertical-pos="bottom" style:vertical-rel="text"',
  offset: 'style:vertical-pos="from-top" style:vertical-rel="text"',
};

// What a floating frame's y counts from: its anchor paragraph, its page, the top of that
// page's body text, or the line holding its carrier (an in-line group's member).
// In a table cell the page is the cell, which LibreOffice reads off flow-with-text (probed).
// A wrapped frame makes its row as tall only with it (probed); one set out of the cell would be pulled in.
const growsRow = (f: { wrap: WrapMode; wrapOffsetCm: number | null; wrapOffsetYCm: number | null }) =>
  f.wrap !== 'inline' && f.wrap !== 'through' && (f.wrapOffsetCm ?? 0) >= 0 && (f.wrapOffsetYCm ?? 0) >= 0;
const verticalRel = (f: { wrap: WrapMode; wrapOffsetCm: number | null; wrapOffsetYCm: number | null; wrapFromPage: boolean; wrapFromBody: boolean; wrapFromCarrier?: boolean; inCell?: boolean }) =>
  ` style:vertical-rel="${f.wrapFromCarrier ? 'line' : f.wrapFromPage ? 'page' : f.wrapFromBody ? 'page-content' : 'paragraph'}"`
  + (f.inCell && !f.wrapFromCarrier && (f.wrapFromPage || f.wrapFromBody || growsRow(f)) ? ' style:flow-with-text="true"' : '');
// A frame still where its file aligned it keeps those words, not the offsets they came to
// (frameAlign.ts); in a cell the page is the cell, so there it keeps the offsets.
type OdfWords = { h?: string | null; v?: string | null; x?: number; rel?: string | null };
let exportLefts: number[] = [];
// So does an x counted from the sheet, also of a frame whose words do not hold (turned, a line).
const odfWords = (a: TiptapNode['attrs'], aligned = true): OdfWords => {
  if (!a?.wrap || a.wrap === 'inline' || typeof a.anchorPage === 'number') return {};
  const x = pageXOf(a, exportLefts);
  if (x) return { h: ' style:horizontal-pos="from-left" style:horizontal-rel="page"', v: aligned ? odfAlign('v', a) : null, x: Math.round(x.cm * 1000) / 1000 };
  const rel = typeof a.xRel === 'string' ? a.xRel : null;
  return aligned ? { h: odfAlign('h', a), v: odfAlign('v', a), rel } : { rel };
};
const wordedX = (f: { inCell?: boolean; words: OdfWords; wrapOffsetCm: number | null }) => (worded('h', f) ? f.words.x ?? null : f.wrapOffsetCm);
const worded = (axis: 'h' | 'v', f: { inCell?: boolean; words: OdfWords }) => (f.inCell ? null : f.words[axis]);
// The area an x counts from between columns; one set flush at its text keeps the paragraph's.
const areaRel = (style: string, rel: string): string => (rel === 'paragraph' && !/horizontal-pos="from-left"/.test(style) ? style
  : style.replace(/style:horizontal-rel="[^"]*"/, `style:horizontal-rel="${rel}"`));
const asWorded = (style: string, f: { inCell?: boolean; words: OdfWords }): string =>
  ([['h', 'horizontal'], ['v', 'vertical']] as const).reduce((s, [axis, name]) => {
    if (axis === 'h' && f.words.rel && !worded(axis, f)) return areaRel(s, f.words.rel);
    const word = worded(axis, f);
    return word ? s.replace(new RegExp(` ?style:${name}-(pos|rel)="[^"]*"`, 'g'), '').replace('<style:graphic-properties', `$&${word}`) : s;
  }, style);
const framesInCell = (node: TiptapNode, within: boolean) =>
  node.type === 'tableCell' || node.type === 'tableHeader' || (within && node.type !== 'textBox');
// LibreOffice counts a line-relative y upwards (probed; its own DOCX conversion negates it).
const carrierY = (f: { wrapFromCarrier?: boolean }, y: number | null) => (f.wrapFromCarrier && y != null ? 0 - y : y);

// Graphic style for a floating frame (wrap + side, anchored to the paragraph top).
// Inline images need none. Injected into content.xml automatic-styles by applyImages.
function imageGraphicStyle(img: ImageExport, index: number): string {
  const style = asWorded(frameGraphicStyle(img, index), img);
  const own = (img.clip ? ` fo:clip="${img.clip}"` : '') + (img.colorMode ? ` draw:color-mode="${img.colorMode}"` : '')
    + (img.mirror ? ` style:mirror="${img.mirror}"` : '') + img.look;
  if (!own) return style;
  const out = style
    ? style.replace('<style:graphic-properties', `<style:graphic-properties${own}`)
    : `<style:style style:name="ImgFr${index + 1}" style:family="graphic"><style:graphic-properties${own}/></style:style>`;
  // LibreOffice drops a picture's border and shadow from a style with no parent, and reads
  // a mirrored one as a drawing shape, which loses a vertical mirror (probed, 26.8); it
  // writes its own pictures' styles under "Graphics".
  return (/fo:border=|style:shadow=/.test(img.look) || img.mirror) && !out.includes('style:parent-style-name') ? out.replace('style:family="graphic"', 'style:family="graphic" style:parent-style-name="Graphics"') : out;
}

function frameGraphicStyle(img: ImageExport, index: number): string {
  if (img.anchorPage) {
    return (
      `<style:style style:name="ImgFr${index + 1}" style:family="graphic">` +
      `<style:graphic-properties style:wrap="run-through" style:run-through="${img.inFront ? 'foreground' : 'background'}"` +
      ` style:horizontal-rel="page" style:horizontal-pos="from-left"` +
      ` style:vertical-rel="page" style:vertical-pos="from-top"/></style:style>`
    );
  }
  if (img.wrap === 'through') {
    return (
      `<style:style style:name="ImgFr${index + 1}" style:family="graphic">` +
      `<style:graphic-properties style:wrap="run-through" style:run-through="${img.inFront ? 'foreground' : 'background'}"` +
      // An x counts from the column ("paragraph" in LibreOffice, probed); none keeps the
      // frame at the anchor paragraph's text edge.
      (img.wrapOffsetCm != null ? ` style:horizontal-rel="${img.wrapFromCarrier ? 'char' : 'paragraph'}" style:horizontal-pos="from-left"`
        : ` style:horizontal-rel="paragraph-content" style:horizontal-pos="left"`) +
      // Against the page the anchor lands on, which is what the file the frame came from
      // said and what places a cover block; the anchor itself stays in the flow.
      `${verticalRel(img)} style:vertical-pos="${img.wrapOffsetYCm != null ? 'from-top' : 'top'}"/></style:style>`
    );
  }
  if (img.wrap === 'inline') {
    const v = INLINE_VALIGN_ODF[img.vAlign ?? ''];
    const m = inlineMarginProps(img.wrapDist);
    // A style-less frame is a Writer picture, which LibreOffice turns inside its unturned
    // box, clipped; with a style of its own it is a drawing shape the line fits (probed).
    return v || m || img.rotationDeg
      ? `<style:style style:name="ImgFr${index + 1}" style:family="graphic">` +
        `<style:graphic-properties style:wrap="none"${v ? ` ${v}` : ''}${m}/></style:style>`
      : '';
  }
  return (
    // LibreOffice follows a picture's contour only under its own "Graphics" style (probed).
    `<style:style style:name="ImgFr${index + 1}" style:family="graphic"${contourProps(img) ? ' style:parent-style-name="Graphics"' : ''}>` +
    `<style:graphic-properties ${imageWrapProps(img.wrap, img.wrapOffsetCm, img.wrapAlign, img.wrapDist, undefined, img.wrapSide)}` +
    ` style:number-wrapped-paragraphs="no-limit"${contourProps(img)}` +
    ` style:horizontal-rel="paragraph-content"` +
    ` style:vertical-pos="${img.wrapOffsetYCm != null ? 'from-top' : 'top'}"${verticalRel(img)}/>` +
    `</style:style>`
  );
}

// One <draw:frame>. Inline = as-character (text-flow anchor). Floating = character
// anchor + a graphic style (wrap + side): a paragraph-anchored frame carries no place
// in the text, and Writer writes it back as the paragraph's first child. Size is the
// exact svg geometry and rotation the draw:transform, so all of it round-trips.
function imageFrameXml(img: ImageExport, index: number): string {
  const dims =
    (img.widthCm ? ` svg:width="${img.widthCm}cm"` : '') +
    (img.heightCm ? ` svg:height="${img.heightCm}cm"` : '');
  // A kept chart goes first, the picture after it as its replacement.
  const object = img.objectDir ? `<draw:object xlink:href="./${img.objectDir}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>` : '';
  const outline = img.contour ? contourSize(img.bytes) : null;
  const inner = `${object}<draw:image xlink:href="${img.linked ? escapeXml(odfPictureHref(img.linked)) : img.path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${altXml(img.alt)}`
    + (outline && img.contour?.points && contourProps(img) ? `<draw:contour-polygon svg:width="${outline.w}" svg:height="${outline.h}" svg:viewBox="0 0 21600 21600" draw:points="${img.contour.points}" draw:recreate-on-edit="false"/>` : '');
  const floats = img.anchorPage != null || img.wrap !== 'inline';
  const anchor = img.anchorPage != null
    ? ` text:anchor-type="page" text:anchor-page-number="${img.anchorPage}"`
    : ` text:anchor-type="${floats ? 'char' : 'as-char'}"`;
  const named = floats || !!img.rotationDeg || !!img.clip || !!img.colorMode || !!img.mirror || !!img.look || (img.vAlign != null && img.vAlign in INLINE_VALIGN_ODF) || !!inlineMarginProps(img.wrapDist);
  const styleName = named ? ` draw:style-name="ImgFr${index + 1}"` : '';
  const xCm = floats && !img.wrapAlign ? wordedX(img) : null;
  // An as-char frame carries svg:y only for the offset alignment, which is what it means.
  const yCm = img.wrapOffsetYCm != null && !worded('v', img) && (floats || img.vAlign === 'offset') ? carrierY(img, img.wrapOffsetYCm) : null;
  const transform = frameTransform(img.rotationDeg, img.widthCm, img.heightCm, xCm ?? 0, yCm ?? 0);
  const at = transform ? transform
    : (xCm != null ? ` svg:x="${xCm}cm"` : '') + (yCm != null ? ` svg:y="${yCm}cm"` : '');
  return (
    `<draw:frame draw:name="Image${index + 1}"${styleName}${anchor} draw:z-index="${img.zIndex}"${dims}${at}>` +
    `${inner}</draw:frame>`
  );
}

// Inject automatic styles into content.xml or styles.xml, tolerating an empty/self-closed
// or absent section — a document odf-kit gave none writes `<office:automatic-styles/>`, and
// a plain string replace on the closing tag would drop the styles there.
function injectAutomaticStyles(content: string, styles: string): string {
  if (!styles) return content;
  if (content.includes('</office:automatic-styles>')) {
    return content.replace('</office:automatic-styles>', `${styles}</office:automatic-styles>`);
  }
  const section = `<office:automatic-styles>${styles}</office:automatic-styles>`;
  if (content.includes('<office:automatic-styles/>')) {
    return content.replace('<office:automatic-styles/>', section);
  }
  return content.replace(/<office:(body|master-styles)\b/, (m) => `${section}${m}`);
}

// Resolve image sentinels: swap each IMG{i}IMG for its <draw:frame>, add the binary
// picture files, and register each in META-INF/manifest.xml. content.xml already
// declares the draw/svg/xlink namespaces and rezipOdt handles binary entries.
function applyImages(odtBytes: Uint8Array, images: ImageExport[]): Uint8Array {
  if (!images.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  // Each kept chart gets an "Object N" directory of its own, manifest entries included.
  for (const img of images) if (img.object) img.objectDir = writeOdtObject(files, img.object);
  let content = strFromU8(contentBytes);
  content = content.replace(new RegExp(`${IMG}(\\d+)${IMG}`, 'g'), (_m, idx: string) => {
    const i = Number(idx);
    const img = images[i];
    return img ? frameLinked(img.href, imageFrameXml(img, i)) : '';
  });
  // Graphic styles for the floating frames.
  content = injectAutomaticStyles(content, images.map((img, i) => imageGraphicStyle(img, i)).join(''));
  files['content.xml'] = strToU8(content);

  const embedded = images.filter((img) => !img.linked);
  for (const img of embedded) files[img.path] = img.bytes;

  const manifestBytes = files['META-INF/manifest.xml'];
  if (manifestBytes) {
    const entries = embedded
      .map(img => `<manifest:file-entry manifest:full-path="${img.path}" manifest:media-type="${img.mimeType}"/>`)
      .join('');
    const manifest = strFromU8(manifestBytes).replace('</manifest:manifest>', `${entries}</manifest:manifest>`);
    files['META-INF/manifest.xml'] = strToU8(manifest);
  }

  return rezipOdt(files);
}

// odf-kit writes a run's one font into the asian slot as well. The editor's run carries
// the western font there, so the copy goes and the slot inherits; a run's own asian font
// is added back by odfExtraTextProps.
function dropKitAsianFonts(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  for (const part of ['content.xml', 'styles.xml'] as const) {
    const bytes = files[part];
    if (!bytes) continue;
    files[part] = strToU8(strFromU8(bytes).replace(/<office:automatic-styles>[\s\S]*?<\/office:automatic-styles>/, (auto) =>
      auto.replace(/<style:text-properties\b[^>]*>/g, (tag) => {
        const west = /\sstyle:font-name="([^"]*)"/.exec(tag)?.[1];
        return west ? tag.replace(` style:font-name-asian="${west}"`, '') : tag;
      })));
  }
  return rezipOdt(files);
}

// ODF requires a <style:font-face> for every font name a part references. odf-kit
// declares the western names it wrote; an asian name set on its own is declared here.
// Each states the class the editor falls back by, which LibreOffice substitutes by.
const FACE_CLASS = { serif: ['roman', 'variable'], sans: ['swiss', 'variable'], mono: ['modern', 'fixed'] };
function declareReferencedFonts(odtBytes: Uint8Array, sheet: StyleSheet): Uint8Array {
  const files = unzipSync(odtBytes);
  for (const part of ['content.xml', 'styles.xml'] as const) {
    const bytes = files[part];
    if (!bytes) continue;
    let xml = strFromU8(bytes);
    const declared = new Set([...xml.matchAll(/<style:font-face style:name="([^"]*)"/g)].map((m) => m[1]));
    const missing = [...new Set([...xml.matchAll(/style:font-name(?:-asian|-complex)?="([^"]*)"/g)].map((m) => m[1]))]
      .filter((name) => name && !declared.has(name));
    if (missing.length) {
      const decls = missing.map((name) => `<style:font-face style:name="${name}" svg:font-family="${/\s/.test(name) ? `&apos;${name}&apos;` : name}"/>`).join('');
      xml = xml.includes('</office:font-face-decls>')
        ? xml.replace('</office:font-face-decls>', `${decls}</office:font-face-decls>`)
        : xml.replace(/<office:automatic-styles\b/, `<office:font-face-decls>${decls}</office:font-face-decls>$&`);
    }
    xml = xml.replace(/<style:font-face style:name="([^"]*)"([^>]*?)(\/?>)/g, (_, name: string, attrs: string, end: string) => {
      const [generic, pitch] = FACE_CLASS[fontClass(splitFontName(unescapeXml(name)).family, sheet.fontClasses)];
      const rest = attrs.replace(/ style:font-(?:family-generic|pitch)="[^"]*"/g, '');
      return `<style:font-face style:name="${name}"${rest} style:font-family-generic="${generic}" style:font-pitch="${pitch}"${end}`;
    });
    files[part] = strToU8(xml);
  }
  return rezipOdt(files);
}

// The fonts the opened file carried, written back: the binaries under Fonts/, a manifest
// entry each, and per family one <style:font-face> whose source names every cut. Both
// content.xml and styles.xml declare them, the way LibreOffice writes an embedded font.
function applyEmbeddedFontsOdf(odtBytes: Uint8Array, fonts: EmbeddedFont[]): Uint8Array {
  if (!fonts.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const srcByFamily = new Map<string, string>();
  fonts.forEach((font, i) => {
    const path = `Fonts/font${i + 1}.ttf`;
    files[path] = font.data as Uint8Array<ArrayBuffer>;
    srcByFamily.set(font.family, (srcByFamily.get(font.family) ?? '')
      + `<svg:font-face-uri xlink:href="${path}" xlink:type="simple"`
      + ` loext:font-style="${font.style}" loext:font-weight="${font.weight}">`
      + '<svg:font-face-format svg:string="truetype"/></svg:font-face-uri>');
  });

  const manifestBytes = files['META-INF/manifest.xml'];
  if (manifestBytes) {
    const entries = fonts
      .map((_f, i) => `<manifest:file-entry manifest:full-path="Fonts/font${i + 1}.ttf" manifest:media-type="application/x-font-ttf"/>`)
      .join('');
    files['META-INF/manifest.xml'] = strToU8(strFromU8(manifestBytes).replace('</manifest:manifest>', `${entries}</manifest:manifest>`));
  }
  for (const part of ['content.xml', 'styles.xml'] as const) {
    const bytes = files[part];
    if (!bytes) continue;
    const xml = part === 'styles.xml' ? ensureDrawNamespaces(strFromU8(bytes)) : strFromU8(bytes);
    files[part] = strToU8(declareEmbeddedFonts(xml, srcByFamily));
  }
  return rezipOdt(files);
}

// Each source goes into the family's own declaration — odf-kit writes an empty one for
// every referenced name, and a second with the same style:name would be invalid.
function declareEmbeddedFonts(xml: string, srcByFamily: Map<string, string>): string {
  if (!xml.includes('</office:font-face-decls>')) return xml;
  let out = xml.includes('xmlns:loext=')
    ? xml
    : xml.replace(/<office:document-(?:content|styles)\b/,
      '$& xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"');
  for (const [family, uris] of srcByFamily) {
    const name = escapeXml(family);
    const src = `<svg:font-face-src>${uris}</svg:font-face-src>`;
    const decl = new RegExp(`<style:font-face style:name="${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"([^>]*)/>`);
    out = decl.test(out)
      ? out.replace(decl, `<style:font-face style:name="${name}"$1>${src}</style:font-face>`)
      : out.replace('</office:font-face-decls>',
        `<style:font-face style:name="${name}" svg:font-family="${name}">${src}</style:font-face></office:font-face-decls>`);
  }
  return out;
}

// The formula sub-document: an ODF formula document's content.xml is the MathML root
// itself. The LaTeX rides in an annotation so our own files re-import exactly, the StarMath
// in another for LibreOffice; other readers typeset the presentation markup.
function formulaObjectXml(f: FormulaExport): string {
  const ast = parseLatex(f.latex);
  // The style is always written: a formula object that states none is read at full size.
  return `<?xml version="1.0" encoding="UTF-8"?>${mathmlDocument(ast, f.display, f.latex, astToStarMath(ast, f.fonts?.size, f.fonts?.scaleAll), f.displayStyle, f.spacing, { base: f.fonts?.size })}`;
}

// Resolve formula sentinels: swap each MTH{i}MTH for a <draw:frame> pointing at an
// embedded formula object, write that object's content.xml, and register both it and
// its directory in META-INF/manifest.xml — the same shape as applyImages.
function applyFormulas(odtBytes: Uint8Array, formulas: FormulaExport[]): Uint8Array {
  if (!formulas.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  content = content.replace(new RegExp(`${MTH}(\\d+)${MTH}`, 'g'), (_m, idx: string) => {
    const i = Number(idx);
    const f = formulas[i];
    if (!f) return '';
    // A size only where the file read brought one: the consumer scales the object to fit
    // it (LibreOffice magnifies a too-wide frame), and without one typesets the formula
    // at its natural size. `drop` is the box's bottom below the baseline, as `from-top`.
    const box = f.width == null || f.height == null ? '' : ` svg:width="${f.width}cm" svg:height="${f.height}cm"`
      + (f.drop == null ? '' : ` svg:y="${Math.round((f.drop - f.height) * 1000) / 1000}cm"`);
    const style = f.margins ? `MthG${i + 1}` : box && f.drop != null ? 'MthFrY' : 'MthFr';
    return (
      `<draw:frame draw:name="Formula${i + 1}" draw:style-name="${style}" text:anchor-type="as-char"${box} draw:z-index="${i}">` +
      `<draw:object xlink:href="./Formula${i + 1}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`
    );
  });
  // One shared graphic style: an as-char formula sits on the text baseline, which is
  // what LibreOffice writes for its own formula frames. One with margins gets its own.
  const mid = 'style:vertical-pos="middle" style:vertical-rel="text"';
  const top = 'style:vertical-pos="from-top"';
  content = injectAutomaticStyles(content,
    `<style:style style:name="MthFr" style:family="graphic"><style:graphic-properties ${mid} fo:padding="0cm" fo:border="none"/></style:style>`
    + (formulas.some((f) => f.width != null && f.drop != null)
      ? `<style:style style:name="MthFrY" style:family="graphic"><style:graphic-properties ${top} fo:padding="0cm" fo:border="none"/></style:style>` : '')
    + formulas.map((f, i) => !f.margins ? '' : `<style:style style:name="MthG${i + 1}" style:family="graphic"><style:graphic-properties`
      + ` ${f.width != null && f.height != null && f.drop != null ? top : mid} fo:padding="0cm" fo:border="none"${f.margins}/></style:style>`).join(''));
  files['content.xml'] = strToU8(content);

  for (const [i, f] of formulas.entries()) {
    files[`Formula${i + 1}/content.xml`] = strToU8(formulaObjectXml(f));
    // Always: without its GreekCharStyle LibreOffice sets small Greek upright, ours italic.
    // A formula spaced as LibreOffice and set inline (not display style) is its text mode.
    files[`Formula${i + 1}/settings.xml`] = strToU8(formulaSettingsXml(f.fonts ?? {}, f.spacing === 'lo' && !f.displayStyle));
  }

  const manifestBytes = files['META-INF/manifest.xml'];
  if (manifestBytes) {
    const entries = formulas
      .map((f, i) =>
        `<manifest:file-entry manifest:full-path="Formula${i + 1}/" manifest:media-type="application/vnd.oasis.opendocument.formula"/>` +
        `<manifest:file-entry manifest:full-path="Formula${i + 1}/content.xml" manifest:media-type="text/xml"/>` +
        `<manifest:file-entry manifest:full-path="Formula${i + 1}/settings.xml" manifest:media-type="text/xml"/>`)
      .join('');
    files['META-INF/manifest.xml'] = strToU8(
      strFromU8(manifestBytes).replace('</manifest:manifest>', `${entries}</manifest:manifest>`));
  }

  return rezipOdt(files);
}

// Ensure the part declares the number namespace (odf-kit may omit it); the minted
// <number:date-style>/<number:time-style> and their references need the prefix.
// Both roots: a zone's date field lands in styles.xml, the body's in content.xml.
function ensureNumberNamespace(content: string): string {
  if (content.includes('xmlns:number=')) return content;
  return content.replace(
    /<office:document-(content|styles)\b/,
    (m) => `${m} xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0"`,
  );
}

// One resolved date/time field: the ODF element for it, with the display text the
// moment renders to. `styleFor` mints (or reuses) the data style for the format.
function odfDateTimeXml(field: DateTimeFieldExport, styleFor: (fmt: DtFormat) => string, tag: string): string {
  const fmt = findFormat(field.format)
    ?? findFormat(field.kind === 'time' ? DEFAULT_TIME_FORMAT : DEFAULT_DATE_FORMAT)!;
  const parsed = field.fixed && field.value ? new Date(field.value) : new Date();
  const when = isNaN(parsed.getTime()) ? new Date() : parsed;
  const display = escapeXml(renderFormat(fmt, when, tag));
  const fixedAttr = ` text:fixed="${field.fixed ? 'true' : 'false'}"`;
  const styleName = styleFor(fmt);
  // text:time-value is xsd:time/dateTime — LibreOffice writes the full dateTime;
  // a PT…S duration here is a schema violation.
  if (fmt.kind === 'time') {
    return `<text:time text:time-value="${toDateValue(when)}"${fixedAttr} style:data-style-name="${styleName}">${display}</text:time>`;
  }
  return `<text:date text:date-value="${toDateValue(when)}"${fixedAttr} style:data-style-name="${styleName}">${display}</text:date>`;
}

// Resolve date/time field sentinels: swap each DTF{i}DTF for a <text:date>/<text:time>
// carrying the displayed value, the ISO date/time-value, text:fixed, and a minted
// data style. Auto fields render (and store) the current moment; fixed ones use `value`.
function applyDateTimeFields(odtBytes: Uint8Array, fields: DateTimeFieldExport[], lang: { language: string; country: string } | null): Uint8Array {
  if (!fields.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  const tag = localeTag(lang ? `${lang.language}` : 'en');
  // One data style per distinct format actually used; reference it by minted name.
  const styleNames = new Map<string, string>();
  const mintedStyles: string[] = [];
  const styleFor = (fmt: DtFormat): string => {
    const existing = styleNames.get(fmt.key);
    if (existing) return existing;
    const name = `Ndt${styleNames.size + 1}`;
    styleNames.set(fmt.key, name);
    mintedStyles.push(odfNumberStyle(fmt, name, lang));
    return name;
  };

  let content = strFromU8(contentBytes);
  content = content.replace(new RegExp(`${DTF}(\\d+)${DTF}`, 'g'), (_m, idx: string) => {
    const field = fields[Number(idx)];
    return field ? odfDateTimeXml(field, styleFor, tag) : '';
  });

  content = ensureNumberNamespace(content);
  content = injectAutomaticStyles(content, mintedStyles.join(''));
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Rewrite each PLH sentinel to <text:placeholder>. The display text carries ASCII
// angle brackets, which is what LibreOffice writes for its own placeholder fields.
function applyPlaceholderFields(odtBytes: Uint8Array, labels: string[]): Uint8Array {
  if (!labels.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  let content = strFromU8(contentBytes);
  content = content.replace(new RegExp(`${PLH}(\\d+)${PLH}`, 'g'), (_m, idx: string) => {
    const label = labels[Number(idx)];
    if (label === undefined) return '';
    return `<text:placeholder text:placeholder-type="text">${escapeXml(`<${label}>`)}</text:placeholder>`;
  });
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Rewrite each CCT sentinel to LibreOffice's <loext:content-control> (probed: the
// attributes and list items it writes for a converted DOCX control).
function applyContentControls(odtBytes: Uint8Array, controls: ContentControlAttrs[]): Uint8Array {
  if (!controls.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  // A space after an empty fieldmark folds into one before it (LibreOffice, probed): <text:s/>.
  let content = strFromU8(contentBytes).replace(new RegExp(`${CCT}(\\d+)${CCT}( ?)`, 'g'), (_m, idx: string, space: string) => {
    const a = controls[Number(idx)];
    if (!a) return space;
    return contentControlXml(a) + (space && isLegacyField(a) && a.kind !== 'text' ? '<text:s/>' : space);
  });
  if (content.includes(' edentext:placeholder=') && !content.includes('xmlns:edentext=')) {
    content = content.replace('<office:document-content ', `<office:document-content xmlns:edentext="${EDENTEXT_NS}" `);
  }
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// A legacy form field as LibreOffice writes one (probed): a point field:fieldmark for a
// box or a list, a fieldmark range around a text field's result; settings are params.
function legacyFieldXml(a: ContentControlAttrs): string {
  const param = (name: string, v: string) => `<field:param field:name="${name}" field:value="${escapeXml(v)}"/>`;
  const p = a.legacyProps ?? {};
  const type = a.kind === 'checkbox' ? 'FORMCHECKBOX' : a.kind === 'dropdown' ? 'FORMDROPDOWN' : 'FORMTEXT';
  let params = a.kind === 'checkbox' ? param('Checkbox_Checked', String(!!a.checked))
    : a.kind === 'dropdown' ? (a.items ?? []).map((i) => param('Dropdown_ListEntry', i.display)).join('')
      + param('Dropdown_Selected', String(Math.max(0, (a.items ?? []).findIndex((i) => i.display === a.text))))
    : a.placeholder ? param('Content', a.placeholder) : '';
  if (p.help) params += param('Help', p.help);
  if (a.alias) params += param('Hint', a.alias);
  const head = `${a.tag ? ` text:name="${escapeXml(a.tag)}"` : ''} field:type="vnd.oasis.opendocument.field.${type}"`;
  if (a.kind !== 'text') return `<field:fieldmark${head}>${params}</field:fieldmark>`;
  return `<field:fieldmark-start${head}>${params}</field:fieldmark-start><field:fieldmark-separator/>`
    + `${escapeXml(a.text || EMPTY_FORM_TEXT)}<field:fieldmark-end/>`;
}

function contentControlXml(a: ContentControlAttrs): string {
  if (isLegacyField(a)) return legacyFieldXml(a);
  const at = (name: string, v: string) => ` loext:${name}="${escapeXml(v)}"`;
  let attrs = '';
  let items = '';
  if (a.kind === 'checkbox') {
    attrs = at('checkbox', 'true') + at('checked', String(!!a.checked))
      + at('checked-state', a.checkedChar || '☒') + at('unchecked-state', a.uncheckedChar || '☐');
  } else if (a.kind === 'dropdown' || a.kind === 'combobox') {
    attrs = (a.kind === 'combobox' ? at('combobox', 'true') : '') + at('dropdown', 'true');
    items = (a.items ?? []).map((i) => `<loext:list-item${at('display-text', i.display)}${at('value', i.value)}/>`).join('');
  } else if (a.kind === 'date') {
    attrs = at('date', 'true') + at('date-format', a.dateFormat || 'yyyy-MM-dd')
      + (a.dateLang ? at('date-rfc-language-tag', a.dateLang) : '')
      + (/^\d{4}-\d{2}-\d{2}$/.test(a.date) ? at('current-date', `${a.date}T00:00:00Z`) : '');
  } else {
    attrs = at('plain-text', 'true');
  }
  if (showsPlaceholder(a)) attrs = at('showing-place-holder', 'true') + attrs;
  // ODF has no place for the placeholder of a control that is filled in.
  else if (a.kind !== 'checkbox' && a.placeholder) attrs += ` edentext:placeholder="${escapeXml(a.placeholder)}"`;
  if (a.alias) attrs += at('alias', a.alias);
  if (a.tag) attrs += at('tag', a.tag);
  return `<loext:content-control${attrs}>${items}${escapeXml(controlText(a))}</loext:content-control>`;
}

// Graphic style for a text box / shape: fill, stroke, text padding, auto-grow, and —
// for floating boxes — the same wrap/position props as floating images.
// A plain text box must chain to the Frame style: that parent is what makes it a
// text *frame* (lists, nested images, borders); without it it is a drawing object
// whose text loses both (probed on a re-save). Frames take fo:background-color and
// fo:border — draw:stroke is ignored there — so those carry the look.
const textBoxGraphicStyle = (box: TextBoxExport, index: number): string => asWorded(boxGraphicStyle(box, index), box);
function boxGraphicStyle(box: TextBoxExport, index: number): string {
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const isFrame = box.isFrame;
  const gradient = box.fill && box.gradient ? odfGradientDef(box.gradient) : null;
  const warp = box.warpLook;
  const fill = (warp
    ? `draw:fill="solid" draw:fill-color="${warp.color}"`
    : box.picture
    ? `draw:fill="bitmap" draw:fill-image-name="${odfFillImage(box.picture)!.name}" ${box.picture.tile
      ? `style:repeat="repeat" draw:fill-image-width="${r3((box.picture.tile[0] * 2.54) / 96)}cm" draw:fill-image-height="${r3((box.picture.tile[1] * 2.54) / 96)}cm"` : 'style:repeat="stretch"'}`
    : gradient
    ? `draw:fill="gradient" draw:fill-gradient-name="${gradient.name}"`
    : box.fill
    ? `draw:fill="solid" draw:fill-color="${normalizeColor(box.fill) ?? '#FFFFFF'}"`
    : 'draw:fill="none"')
    + (isFrame && !gradient && !box.picture ? ` fo:background-color="${box.fill ? normalizeColor(box.fill) ?? '#FFFFFF' : 'transparent'}"` : '')
    // Without it LibreOffice paints the frame's surroundings into a frame without a fill.
    + (isFrame && !box.fill && !box.picture ? ' draw:opacity="0%"' : box.fill && box.fillOpacity != null ? ` draw:opacity="${Math.round(box.fillOpacity * 100)}%"` : '');
  const stroke = warp
    ? (warp.outline ? `draw:stroke="solid" svg:stroke-color="${warp.outline.color}" svg:stroke-width="${r3(warp.outline.widthPt)}pt"` : 'draw:stroke="none"')
    : isFrame
    ? (box.stroke
      ? `fo:border="${r3(box.strokeWidthPt || 0.05)}pt ${box.strokeDash === 'dashDot' ? 'dash-dot' : dashBorder(box.strokeDash)} ${normalizeColor(box.stroke) ?? '#000000'}"`
      : 'fo:border="none"')
    : (box.stroke
      ? `draw:stroke="${box.strokeDash ? `dash" draw:stroke-dash="${ODF_DASH[box.strokeDash].name}` : 'solid'}" svg:stroke-color="${normalizeColor(box.stroke) ?? '#000000'}" svg:stroke-width="${r3(box.strokeWidthPt)}pt"`
      : 'draw:stroke="none"');
  // A text frame casts LibreOffice's border shadow (colour and offset only), a shape the
  // drawing one, whose blur is LibreOffice's own attribute.
  const sh = box.shadow;
  const cm = (px: number) => `${r3((px * 2.54) / 96)}cm`;
  const shadow = !sh ? '' : isFrame ? ` style:shadow="${normalizeColor(sh.color)} ${cm(sh.x)} ${cm(sh.y)}"`
    : ` draw:shadow="visible" draw:shadow-offset-x="${cm(sh.x)}" draw:shadow-offset-y="${cm(sh.y)}" draw:shadow-color="${normalizeColor(sh.color)}"`
      + ` draw:shadow-opacity="${Math.round(sh.opacity * 100)}%"${sh.blur ? ` loext:shadow-blur="${cm(sh.blur)}"` : ''}`;
  // Glow and soft edge are LibreOffice's own attributes, of a drawn shape only.
  const glow = isFrame ? '' : (box.glow ? ` loext:glow-radius="${cm(box.glow.r)}" loext:glow-color="${box.glow.color}" loext:glow-transparency="${Math.round((1 - box.glow.opacity) * 100)}%"` : '')
    + (box.soft ? ` loext:softedge-radius="${cm(box.soft)}"` : '');
  // An as-char frame has no horizontal position of its own: the paragraph it sits in
  // places it, which is where its alignment lives too. It does need the baseline pair
  // spelled out — the `Frame` parent hangs a frame that names none below the line,
  // where a style-less as-char frame (an image) stands on it (probed).
  const wrap = box.wrap === 'inline'
    ? ' style:vertical-pos="top" style:vertical-rel="baseline"' + inlineMarginProps(box.wrapDist)
    : ` ${imageWrapProps(box.wrap, box.wrapOffsetCm, box.wrapAlign, box.wrapDist, 'left', box.wrapSide)} style:number-wrapped-paragraphs="no-limit"${contourProps(box)}`
      // Spelled out either way: under the `Frame` parent an absent one reads as foreground.
      + (box.wrap === 'through' ? ` style:run-through="${box.inFront ? 'foreground' : 'background'}"` : '') +
      // A run-through x counts from the column, as on an image.
      ` style:horizontal-rel="${box.wrap === 'through' && box.wrapOffsetCm != null ? box.wrapFromCarrier ? 'char' : 'paragraph' : 'paragraph-content'}"` +
      ` style:vertical-pos="${box.wrapOffsetYCm != null ? 'from-top' : 'top'}"` +
      verticalRel(box);
  // auto-grow only for plain text boxes: on a custom-shape LibreOffice's autofit shrinks it
  // to its text, and without wrap the text runs out on one line. A growing box written as
  // a rectangle names its minimum height instead, which tells it from a fixed one.
  const grow = isFrame
    ? ' draw:auto-grow-height="true"'
    : ' draw:auto-grow-height="false" draw:auto-grow-width="false" fo:wrap-option="wrap"'
      + (growingRect(box) ? ` fo:min-height="${shapeMinHeightCm(box)}cm"` : '');
  // An arrow head is a named marker in ODF, defined once in styles.xml.
  const heads = boxHeads(box.shapeKind, box.arrowHeads, box.shapePath);
  const marker = (side: 'start' | 'end') =>
    ` draw:marker-${side}="${ODF_ARROW}" draw:marker-${side}-width="${arrowHeadCm(box.strokeWidthPt)}cm"`;
  const arrows = (heads.end ? marker('end') : '') + (heads.start ? marker('start') : '');
  // Vertical text: a frame takes style:writing-mode in its graphic properties (where
  // LibreOffice writes it); a drawing shape drops it there and needs the *paragraph*
  // properties of its style instead (both probed).
  // Upward text is LibreOffice's own bt-lr, which a shape needs in both places (probed).
  const up = box.textVertical === 'up';
  const mode = up ? 'loext:writing-mode="bt-lr"' : 'style:writing-mode="tb-rl"';
  const vertMode = box.textVertical && (isFrame || up) ? ` ${mode}` : '';
  const vertical = box.textVertical && !isFrame ? `<style:paragraph-properties ${mode}/>` : '';
  const parent = isFrame ? ' style:parent-style-name="Frame"' : '';
  // Each side on its own: LibreOffice ignores a box's fo:padding shorthand here (probed).
  return (
    `<style:style style:name="TbxFr${index + 1}" style:family="graphic"${parent}>` +
    `<style:graphic-properties ${fill} ${stroke}${shadow}${glow}${arrows}` +
    ` fo:padding-top="${box.inset.top}cm" fo:padding-bottom="${box.inset.bottom}cm"` +
    ` fo:padding-left="${box.inset.side}cm" fo:padding-right="${box.inset.side}cm"` +
    `${grow} draw:textarea-vertical-align="${box.textVAlign}"${vertMode}${wrap}/>${vertical}` +
    `</style:style>`
  );
}

const growingRect = (box: TextBoxExport) => box.shapeKind === 'textbox' && !box.shapePath && !box.fixedHeight;
// A shape's fo:min-height is its text area's, inside the top and bottom padding, as
// LibreOffice writes it (probed); kept above 0, which reads as a fixed height.
const shapeMinHeightCm = (box: TextBoxExport) =>
  Math.max(1, Math.round((box.heightCm - box.inset.top - box.inset.bottom) * 1000)) / 1000;

// WordArt as LibreOffice's fontwork: the type and its modifiers, from which it draws the
// warp itself, plus the path where it needs one (FONTWORK_PATHS).
function fontworkGeometry(warp: TextWarp): string {
  const own = FONTWORK_PATHS[warp];
  return '<draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:text-path="true"'
    + ` draw:text-path-mode="path" draw:text-path-scale="${fontworkScale(warp)}" draw:type="${TEXT_WARPS[warp]}" draw:modifiers="${FONTWORK_MODIFIERS[warp]}"`
    + (own ? ` draw:enhanced-path="${own.path}">${own.eqs.map((f, i) => `<draw:equation draw:name="f${i}" draw:formula="${f}"/>`).join('')}</draw:enhanced-geometry>` : '/>');
}

// A plain box written as a shape (a rotated one), in LibreOffice's own rectangle geometry.
const RECTANGLE_GEOMETRY = '<draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="rectangle"'
  + ' draw:enhanced-path="M 0 0 L 21600 0 21600 21600 0 21600 0 0 Z N"/>';

// The drawing element wrapping a box's serialized blocks: a <draw:frame>/<draw:text-box>
// for plain text boxes (height = fo:min-height, so it grows with content like the
// editor), or a <draw:custom-shape> with the preset geometry of `utils/shapes.ts`.
// A frame's link mark is ODF's draw:a around the frame, which LibreOffice reads as the frame's link.
const frameHref = (node: TiptapNode): string | null => {
  const href = node.marks?.find((m) => m.type === 'link')?.attrs?.href;
  return typeof href === 'string' && href ? href : null;
};
const frameLinked = (href: string | null, xml: string) =>
  (href && xml ? `<draw:a xlink:type="simple" xlink:href="${escapeXml(href)}">${xml}</draw:a>` : xml);

// The alt text is the description (svg:desc), which LibreOffice's DOCX writes as Word's descr.
const altXml = (alt: string | undefined) => (alt ? `<svg:desc>${escapeXml(alt)}</svg:desc>` : '');

function textBoxXml(box: TextBoxExport, inner: string, index: number): string {
  const n = index + 1;
  const anchor = box.wrap === 'inline' ? 'as-char' : 'char';
  const placed = box.wrap !== 'inline';
  const xCm = placed ? wordedX(box) : null;
  const yCm = placed && !worded('v', box) ? carrierY(box, box.wrapOffsetYCm) : null;
  // A growing rectangle shape is as tall as it renders, its minimum in its style (read back as
  // growing): LibreOffice grows no shape (draw:auto-grow-height shrinks it to its text, probed).
  const heightCm = !box.isFrame && growingRect(box) ? Math.max(box.heightCm, box.shownHeightCm ?? 0) : box.heightCm;
  const transform = isLineKind(box.shapeKind) ? ''
    : frameTransform(box.rotationDeg, box.widthCm, heightCm, xCm ?? 0, yCm ?? 0);
  const at = transform ? ''
    : (xCm != null ? ` svg:x="${xCm}cm"` : '') + (yCm != null ? ` svg:y="${yCm}cm"` : '');
  const common =
    ` draw:style-name="TbxFr${n}" text:anchor-type="${anchor}" draw:z-index="${box.zIndex}"` +
    ` svg:width="${box.widthCm}cm"${at}`;
  // A line is its two endpoints, so ODF gives it its own element rather than a frame
  // with a width and a height. The blocks the schema keeps on the node are dropped:
  // <draw:line> holds no text, and the editor draws none.
  // Its place is the endpoints' own: <draw:line> has no svg:x/y, and LibreOffice reads none.
  if (isLineKind(box.shapeKind)) {
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const [y1, y2] = (box.flipV ? [box.heightCm, 0] : [0, box.heightCm]).map((v) => r3(v + (yCm ?? 0)));
    const [x1, x2] = (box.flipH ? [box.widthCm, 0] : [0, box.widthCm]).map((v) => r3(v + (xCm ?? 0)));
    return (
      `<draw:line draw:name="Line${n}"${common.replace(/ svg:(width|x|y)="[^"]*"/g, '')}` +
      ` svg:x1="${x1}cm" svg:y1="${y1}cm" svg:x2="${x2}cm" svg:y2="${y2}cm"${box.alt ? `>${altXml(box.alt)}</draw:line>` : '/>'}`
    );
  }
  if (box.isFrame) {
    // svg:height for consumers without auto-grow; fo:min-height is the real semantic
    // (height = minimum, content grows the box) and wins on our own re-import. A fixed
    // box has the frame's height alone, as LibreOffice writes one that clips.
    const grow = box.fixedHeight ? '' : ` fo:min-height="${box.autoHeight ? 0 : box.heightCm}cm"`;
    const height = box.autoHeight ? box.shownHeightCm : box.heightCm;
    return (
      `<draw:frame draw:name="TextBox${n}"${common}${height ? ` svg:height="${height}cm"` : ''}${transform}>` +
      `<draw:text-box${grow}>${inner}</draw:text-box>${altXml(box.alt)}</draw:frame>`
    );
  }
  // A freeform is its own outline rather than a preset's: `non-primitive` plus the
  // path, which is what LibreOffice writes back out unchanged (probed). Shading is its
  // own `drawooo:` path. A DrawingML preset goes out with its formulas, as LibreOffice's.
  const path = box.shapePath;
  const area = box.shapeTextArea;
  const geometry = (box.textWarp && fontworkGeometry(box.textWarp)) || (box.shapePreset && presetOdfGeometry(box.shapePreset)) || (path
    ? `<draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="non-primitive"`
      + (area ? ` draw:text-areas="${area.map((v) => Math.round((v * 21600) / 100)).join(' ')}"` : '')
      + ` draw:enhanced-path="${odfEnhancedPath(path, true)}"`
      + (/[HIJK]/.test(path) ? ` drawooo:enhanced-path="${odfEnhancedPath(path)}"` : '') + '/>'
    : odfEnhancedGeometry(box.shapeKind) ?? RECTANGLE_GEOMETRY);
  return (
    `<draw:custom-shape draw:name="Shape${n}"${common} svg:height="${heightCm}cm"${transform}>` +
    `${altXml(box.alt)}${shapeLinks(inner)}${geometry}</draw:custom-shape>`
  );
}

// LibreOffice reads a shape's text as drawing text, where a link is a field that holds
// plain text: a span inside <text:a> comes back empty (probed). The span goes outside.
const shapeLinks = (xml: string) =>
  xml.replace(/(<text:a\b[^>]*>)<text:span\b([^>]*)>((?:[^<]|<(?!\/?text:(?:span|a)\b))*)<\/text:span><\/text:a>/g, '<text:span$2>$1$3</text:a></text:span>');

// LibreOffice's own standard arrow head, name and path alike, so a file we write and
// one it writes carry the same marker rather than two that look the same.
const ODF_ARROW = 'Arrow';
const ODF_ARROW_MARKER = `<draw:marker draw:name="${ODF_ARROW}" svg:viewBox="0 0 20 30" svg:d="m10 0-10 30h20z"/>`;

// Resolve the text boxes in two steps: cut each S{i}…E{i} staging region out and keep the
// serialized blocks it holds, then write the drawing element over the P{i} sentinel — in
// whatever <text:p> the box really sits in, the way applyImages places a picture.
function applyTextBoxes(odtBytes: Uint8Array, boxes: TextBoxExport[]): Uint8Array {
  if (!boxes.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  const inners = new Map<number, string>();
  content = content.replace(
    new RegExp(`<text:p\\b[^>]*>${TBX}S(\\d+)${TBX}</text:p>([\\s\\S]*?)<text:p\\b[^>]*>${TBX}E\\1${TBX}</text:p>`, 'g'),
    (_m, idx: string, inner: string) => {
      inners.set(Number(idx), inner);
      return '';
    },
  );
  // A box's own blocks may hold the anchor of a box inside it.
  const place = (xml: string): string => xml.replace(new RegExp(`${TBX}P(\\d+)${TBX}`, 'g'), (_m, idx: string) => {
    const i = Number(idx);
    const box = boxes[i];
    return box ? frameLinked(box.href, textBoxXml(box, place(inners.get(i) ?? ''), i)) : '';
  });
  content = place(content);
  content = injectAutomaticStyles(content, boxes.map((b, i) => textBoxGraphicStyle(b, i)).join(''));
  files['content.xml'] = strToU8(content);
  // An arrow head is referenced by name, so its one definition goes where LibreOffice
  // keeps its own — office:styles in styles.xml — and only when a box asks for it.
  // A shape's dash is named too, each one a shape uses defined beside the marker.
  const defs = [
    ...(boxes.some((b) => { const h = boxHeads(b.shapeKind, b.arrowHeads, b.shapePath); return h.start || h.end; }) ? [[ODF_ARROW, ODF_ARROW_MARKER]] : []),
    ...[...new Set(boxes.filter((b) => !b.isFrame && b.stroke && b.strokeDash).map((b) => b.strokeDash!))]
      .map((d) => [ODF_DASH[d].name, `<draw:stroke-dash draw:name="${ODF_DASH[d].name}" draw:style="rect" ${ODF_DASH[d].def}/>`]),
    ...boxes.filter((b) => b.fill && b.gradient).map((b) => { const g = odfGradientDef(b.gradient!); return [g.name, g.def]; }),
    ...boxes.filter((b) => b.picture).map((b) => { const f = odfFillImage(b.picture!)!; return [f.name, f.def]; }),
  ];
  const pictures = new Map(boxes.filter((b) => b.picture).map((b) => { const f = odfFillImage(b.picture!)!; return [f.path, f]; }));
  for (const f of pictures.values()) files[f.path] = f.bytes;
  if (pictures.size) {
    files['META-INF/manifest.xml'] = strToU8(strFromU8(files['META-INF/manifest.xml']).replace('</manifest:manifest>',
      `${[...pictures.values()].map((f) => `<manifest:file-entry manifest:full-path="${f.path}" manifest:media-type="${f.type}"/>`).join('')}</manifest:manifest>`));
  }
  const stylesBytes = files['styles.xml'];
  if (stylesBytes && defs.length) {
    let styles = ensureDrawNamespaces(strFromU8(stylesBytes));
    for (const [name, def] of defs) {
      if (!styles.includes(`draw:name="${name}"`)) styles = styles.replace(/<office:styles(\s[^>]*)?>/, (m) => `${m}${def}`);
    }
    files['styles.xml'] = strToU8(styles);
  }
  return rezipOdt(files);
}

// The line between columns as LibreOffice writes it, at the width the editor draws.
const COLUMN_SEP = `<style:column-sep style:width="${(COLUMN_RULE_PT * 2.54 / 72).toFixed(3)}cm" style:color="#000000" style:height="100%"/>`;

// Section style for a multi-column region: balanced columns with a uniform gap.
// text:dont-balance-text-columns sits on <style:section-properties> — the only place
// the schema admits it, and where LibreOffice reads and re-writes it (probed).
// Unequal columns are style:column shares of the text width, half a gap inside each side.
function columnsSectionStyle(cols: ColumnsExport, name: string): string {
  const { own } = cols;
  const cm = (twips: number) => `${Math.round(twipsToCm(twips) * 1000) / 1000}cm`;
  const each = own?.widths.map((width, i) => {
    const start = (own.gaps[i - 1] ?? 0) / 2;
    const end = i < own.gaps.length ? own.gaps[i] / 2 : own.rest;
    return `<style:column style:rel-width="${Math.round(start + width + end)}*" fo:start-indent="${cm(start)}" fo:end-indent="${cm(end)}"/>`;
  }).join('') ?? '';
  const inner = `${cols.separator ? COLUMN_SEP : ''}${each}`;
  return (
    `<style:style style:name="${name}" style:family="section">` +
    `<style:section-properties style:editable="false" text:dont-balance-text-columns="false">` +
    `<style:columns fo:column-count="${cols.count}"${own ? '' : ` fo:column-gap="${cols.gapCm}cm"`}${inner ? `>${inner}</style:columns>` : '/>'}` +
    `</style:section-properties></style:style>`
  );
}

// Resolve the columns marker paragraphs: wrap each S{i}…E{i} region (the section's
// hoisted, fully serialized blocks) into a <text:section> — a block-level element,
// so no anchor paragraph — and inject the minted section styles.
function applyColumns(odtBytes: Uint8Array, cols: ColumnsExport[]): Uint8Array {
  if (!cols.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  content = content.replace(
    new RegExp(`<text:p\\b[^>]*>${COL}S(\\d+)${COL}</text:p>([\\s\\S]*?)<text:p\\b[^>]*>${COL}E\\1${COL}</text:p>`, 'g'),
    (_m, idx: string, inner: string) => {
      const i = Number(idx);
      if (!cols[i]) return '';
      return `<text:section text:style-name="ColSec${i + 1}" text:name="ColumnsSection${i + 1}">${inner}</text:section>`;
    },
  );
  content = injectAutomaticStyles(content, cols.map((c, i) => columnsSectionStyle(c, `ColSec${i + 1}`)).join(''));
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Minted automatic paragraph style for a TOC entry level: per-level left indent and a
// right tab stop at the text width with a dotted leader (so the page number right-aligns
// with dots, matching the on-screen TOC and Word/LibreOffice).
// The note styles LibreOffice ships, written verbatim so a re-save changes nothing:
// Footnote/Endnote at 10pt with a 0.6cm hanging indent, and the two character styles
// its notes-configuration points at (the anchor raised, the symbol plain).
function notesStyles(): string {
  const para = (name: string) =>
    `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="Standard" style:class="extra">`
    + `<style:paragraph-properties fo:margin-left="${NOTE_INDENT_CM}cm" fo:text-indent="-${NOTE_INDENT_CM}cm" style:auto-text-indent="false"/>`
    + `<style:text-properties fo:font-size="${NOTE_FONT_SIZE_PT}pt" style:font-size-asian="${NOTE_FONT_SIZE_PT}pt" style:font-size-complex="${NOTE_FONT_SIZE_PT}pt"/>`
    + '</style:style>';
  const anchor = (name: string, display: string) =>
    `<style:style style:name="${name}" style:display-name="${display}" style:family="text">`
    + '<style:text-properties style:text-position="super 58%"/></style:style>';
  return para('Footnote') + para('Endnote')
    + `<style:style style:name="Footnote_20_Symbol" style:display-name="Footnote Symbol" style:family="text"/>`
    + `<style:style style:name="Endnote_20_Symbol" style:display-name="Endnote Symbol" style:family="text"/>`
    + anchor('Footnote_20_anchor', 'Footnote anchor')
    + anchor('Endnote_20_anchor', 'Endnote anchor');
}

// <text:notes-configuration> per class. ODF counts start-value from 0, so the first
// note of a class carries startAt - 1.
function notesConfiguration(settings: NoteSettings): string {
  const one = (kind: NoteKind) => {
    const s = settings[kind];
    const foot = kind === 'footnote';
    const prefix = s.prefix ? ` style:num-prefix="${escapeXml(s.prefix)}"` : '';
    const suffix = s.suffix ? ` style:num-suffix="${escapeXml(s.suffix)}"` : '';
    return `<text:notes-configuration text:note-class="${kind}"`
      + ` text:citation-style-name="${odfStyleName(s.citationStyle)}"`
      + ` text:citation-body-style-name="${foot ? 'Footnote_20_anchor' : 'Endnote_20_anchor'}"`
      + ` text:default-style-name="${odfStyleName(s.bodyStyle)}"`
      + ` ${odfNumFormatAttrs(s.numFormat === '*' ? escapeXml(ODF_CHICAGO) : s.numFormat)}${prefix}${suffix}`
      + ` text:start-value="${Math.max(0, s.startAt - 1)}"`
      + (foot ? ` text:footnotes-position="${s.position}" text:start-numbering-at="${s.restart === 'section' ? 'chapter' : s.restart}"` : '')
      + '/>';
  };
  return one('footnote') + one('endnote');
}

// <style:footnote-sep> lives inside the page layout's own properties, not the styles.
function footnoteSepXml(sep: NoteSettings['separator']): string {
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  return `<style:footnote-sep style:width="${round3((sep.weightPt / 72) * 2.54)}cm"`
    + ` style:distance-before-sep="${round3(sep.spaceAboveCm)}cm"`
    + ` style:distance-after-sep="${round3(sep.spaceBelowCm)}cm"`
    + ` style:line-style="solid" style:adjustment="${sep.align}"`
    + ` style:rel-width="${round3(sep.relWidthPercent)}%" style:color="${sep.color}"/>`;
}

function contentsEntryStyle(name: string, level: number, tabPosCm: number): string {
  const indentCm = levelIndentCm(level);
  const margin = indentCm > 0 ? ` fo:margin-left="${indentCm}cm"` : '';
  return (
    `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="Standard">` +
    `<style:paragraph-properties${margin}>` +
    `<style:tab-stops><style:tab-stop style:position="${tabPosCm}cm" style:type="right" style:leader-style="dotted" style:leader-text="."/></style:tab-stops>` +
    `</style:paragraph-properties></style:style>`
  );
}

// The index title's style: the look of a chapter heading, as the page draws it, but not its
// child, whose outline level would list the index in itself.
function contentsHeadingStyle(name: string, sheet: StyleSheet): string {
  const look = resolveStyle(sheet, 'Heading 1');
  const { para, text } = ownStyleAttrs(look, {}, look.text.fontFamily, look.text.fontSizePt);
  const attrs = (a: Record<string, string>) => Object.entries(a).map(([k, v]) => ` ${k}="${v}"`).join('');
  return `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="Standard">`
    + `<style:paragraph-properties${attrs(para)}/><style:text-properties${attrs(text)}/></style:style>`;
}

// A level's entry style: the file's own named one where the index came with it, else the
// automatic Contents_20_N this export mints.
// A row in the file's own level style takes the page number's tab from the index's
// template only once LibreOffice updates the index: until then the row's own style
// carries it (`indexTabStyles`), as LibreOffice writes its rows.
const indexTitleStyleName = (index: number) => `IdxHead${index + 1}`;
const indexTabStyleName = (index: number, level: number) => `IdxTab${index + 1}_20_${level}`;
function indexTabStyles(tocs: TocExport[], tabPosCm: number, sheet: StyleSheet): string {
  const props = (a: Record<string, string>) => `<style:paragraph-properties${Object.entries(a).map(([k, v]) => ` ${k}="${v}"`).join('')}/>`;
  const titles = tocs.map((toc, i) => (toc.dir ? `<style:style style:name="${indexTitleStyleName(i)}" style:family="paragraph" style:parent-style-name="${tocTitleStyle(toc)}">`
    + `${props(directionProps(toc.dir, !!resolveStyle(sheet, toc.titleStyle ?? 'Heading 1').para.textAlign))}</style:style>` : ''));
  return titles.join('') + tocs.flatMap((toc, i) => HEADING_LEVELS.map((level) => {
    const own = toc.levelStyles?.[level - 1], format = toc.levelFormats?.[level - 1], l = level - 1;
    const leader = leaderOfLevel(toc.leader, toc.levelLeaders, level);
    const tabbed = toc.entries.some((e) => e.level === level && e.text.includes('\t'));
    if (!own && !format && !tabbed && !toc.dir) return '';
    // A level's direct formatting stands on its rows, over the level's style or the default one.
    const base = resolveStyle(sheet, own ?? DEFAULT_STYLE);
    const para = { ...(own ? {} : { indent: levelIndentCm(level) }), ...format?.para };
    const direct = format ? ownStyleAttrs({ para, text: format.text }, base.para, format.text.fontFamily ?? base.text.fontFamily, format.text.fontSizePt ?? base.text.fontSizePt) : { para: {}, text: {} };
    Object.assign(direct.para, directionProps(toc.dir, !!(para.textAlign ?? base.para.textAlign)));
    const attrs = (a: Record<string, string>) => Object.entries(a).map(([k, v]) => ` ${k}="${v}"`).join('');
    const indent = exportTabsFromMargin ? 0 : para.indent ?? base.para.indent ?? 0;
    const at = (cm: number) => Math.round((cm - indent) * 1000) / 1000;
    const pos = Math.max(0.5, at(toc.tabAt(level) ?? tabPosCm));
    // The row's own stops replace its style's, so those of the text stand here as well.
    const text = tabbed ? levelTextStops(toc, level, toc.entries, sheet).stops.map((s) => ({ ...s, pos: at(s.pos) })).filter((s) => s.pos > 0) : [];
    return `<style:style style:name="${indexTabStyleName(i, l + 1)}" style:family="paragraph" style:parent-style-name="${odfStyleName(own ?? DEFAULT_STYLE)}">`
      + `<style:paragraph-properties${attrs(direct.para)}><style:tab-stops>${text.map(tabStopXml).join('')}<style:tab-stop style:position="${pos}cm" style:type="right"`
      + `${leader && ODF_LEADER_STYLE[leader] ? ` style:leader-style="${ODF_LEADER_STYLE[leader]}" style:leader-text="${escapeXml(leader)}"` : ''}/>`
      + `</style:tab-stops></style:paragraph-properties>${Object.keys(direct.text).length ? `<style:text-properties${attrs(direct.text)}/>` : ''}</style:style>`;
  })).join('');
}

// An own direction names its edge too where nothing else aligns the row, as a block's does.
const directionProps = (dir: 'ltr' | 'rtl' | undefined, aligned: boolean): Record<string, string> =>
  (dir ? { 'style:writing-mode': writingModeOf(dir)!, ...(aligned ? {} : { 'fo:text-align': dir === 'rtl' ? 'right' : 'left' }) } : {});

// LibreOffice's character style for an index's links, without a look of its own.
const INDEX_LINK = 'Index_20_Link';

const tocTitleStyle = (toc: TocExport): string => (toc.titleStyle ? odfStyleName(toc.titleStyle) : ODF_INDEX[toc.kind].heading);

function tocLevelStyle(toc: TocExport, level: number): string {
  const own = toc.levelStyles?.[level - 1];
  return own ? odfStyleName(own) : `${ODF_INDEX[toc.kind].entryStyle}${level}`;
}

// ODF has one element family per index. A caption index is single-level and finds its
// entries by the counter's name, so its template carries no text:outline-level.
const ODF_INDEX: Record<IndexKind, { el: string; heading: string; entryStyle: string; docName: string; seq?: string }> = {
  toc: { el: 'table-of-content', heading: 'Contents_20_Heading', entryStyle: 'Contents_20_', docName: 'Table of Contents' },
  figures: { el: 'illustration-index', heading: 'Illustration_20_Index_20_Heading', entryStyle: 'Illustration_20_Index_20_', docName: 'Illustration Index', seq: 'Illustration' },
  tables: { el: 'table-index', heading: 'Table_20_Index_20_Heading', entryStyle: 'Table_20_Index_20_', docName: 'Table Index', seq: 'Table' },
  alphabetical: { el: 'alphabetical-index', heading: 'Index_20_Heading', entryStyle: 'Index_20_', docName: 'Alphabetical Index' },
  bibliography: { el: 'bibliography', heading: 'Bibliography_20_Heading', entryStyle: 'Bibliography_20_', docName: 'Bibliography' },
};

// A bibliography's entry template is per source type, and LibreOffice regenerates the
// rows from it — so it spells out the citation style's own row, token for token (which
// is what an ODF template is). Only the types actually cited get one; the rest
// LibreOffice fills in itself.
function bibEntryTemplates(style: string, types: string[], cite: CitationStyle): string {
  const body = rowTemplate(cite).map(t => ('field' in t
    ? `<text:index-entry-bibliography text:bibliography-data-field="${t.field}"/>`
    : `<text:index-entry-span>${escapeXml(t.text)}</text:index-entry-span>`)).join('');
  return (types.length ? types : ['book'])
    .map(t => `<text:bibliography-entry-template text:bibliography-type="${t}" text:style-name="${style}">${body}</text:bibliography-entry-template>`)
    .join('');
}

// The additional styles feeding a table of contents, grouped per level as ODF wants them.
function indexSourceStylesXml(styles: { style: string; level: number }[]): string {
  const levels = [...new Set(styles.map((s) => s.level))].sort((a, b) => a - b);
  return levels.map((l) => `<text:index-source-styles text:outline-level="${l}">`
    + styles.filter((s) => s.level === l).map((s) => `<text:index-source-style text:style-name="${odfStyleName(s.style)}"/>`).join('')
    + '</text:index-source-styles>').join('');
}

function tocXml(toc: TocExport, index: number, bibTypes: string[], sheet: StyleSheet): string {
  const spec = ODF_INDEX[toc.kind];
  const title = toc.title ?? INDEX_TITLES[toc.kind];
  const name = `${spec.docName}${index + 1}`;
  const stop = (level: number) => {
    const leader = leaderOfLevel(toc.leader, toc.levelLeaders, level);
    return `<text:index-entry-tab-stop style:type="right"` +
      `${toc.tabAt(level) ? ` style:position="${toc.tabAt(level)}cm"` : ''}` +
      `${leader ? ` style:leader-char="${escapeXml(leader)}"` : ''}/>`;
  };
  // An index with no page numbers has nothing to lead to either, so the stop goes with
  // them — that pair is what LibreOffice's own dialog switches off together. A page-less
  // level's template names neither, as LibreOffice's per-level dialog writes it.
  const pageOf = (level: number) => (toc.pageNumbers && !toc.pageless.includes(level) ? `${stop(level)}<text:index-entry-page-number/>` : '');
  // Where some levels leave their chapter number out, the others name it, as
  // LibreOffice's default template does; otherwise the template stays as it was.
  const chapterOf = (level: number) => (toc.numberless.length && !toc.numberless.includes(level) ? '<text:index-entry-chapter text:display="number"/>' : '');
  const tabbed = (level: number) => toc.entries.some((e) => e.level === level && e.text.includes('\t'));
  // Rows with a number, a tab and the title: an update writes them so again. The stop counts
  // from the level's indent.
  const numbered = toc.kind === 'toc' && toc.entries.some((e) => /^\S+\t/.test(e.text));
  const numberOf = (level: number) => {
    if (!numbered || toc.numberless.includes(level)) return chapterOf(level);
    const { stops, hang, indent } = levelTextStops(toc, level, toc.entries, sheet);
    const pos = stops[0]?.pos ?? hang ?? 0;
    return `<text:index-entry-chapter text:display="number"/><text:index-entry-tab-stop style:type="left" style:position="${Math.max(0, Math.round((pos - indent) * 1000) / 1000)}cm"/>`;
  };
  // index-entry-link-start/-end are admitted in table-of-content templates only —
  // in the figure/table/alphabetical templates they are a schema violation.
  const links = toc.kind === 'toc' && toc.links;
  const entry = (levelAttr: string, style: string, level = 1) =>
    `<text:${spec.el}-entry-template${levelAttr} text:style-name="${style}">` +
    `${links ? '<text:index-entry-link-start/>' : ''}${numberOf(level)}<text:index-entry-text/>${pageOf(level)}` +
    `${links ? '<text:index-entry-link-end/>' : ''}` +
    `</text:${spec.el}-entry-template>`;
  // An alphabetical index is fed by its marks, nests by their keys, and merges the pages of
  // a term the reader marked more than once — LibreOffice's text:combine-entries.
  // A numbered bibliography's two flags ride text:bibliography-configuration in
  // office:styles (applyBibliographyConfig), the source element takes none.
  const sourceAttrs = toc.kind === 'bibliography'
    ? ''
    : toc.kind === 'alphabetical'
    ? ' text:combine-entries="true" text:ignore-case="true"'
    : spec.seq
      ? ` text:use-caption="true" text:caption-sequence-name="${escapeXml(odfSeqName(indexSeqCategory(toc.kind, toc.seqCategory), toc.seqName))}" text:caption-sequence-format="${toc.bare ? 'caption' : 'text'}"`
      : ` text:outline-level="${toc.maxLevel}"${toc.outline ? '' : ' text:use-outline-level="false"'} text:use-index-marks="${toc.marks}" text:use-index-source-styles="${toc.sourceStyles.length ? 'true' : 'false'}"`;
  const templates = toc.kind === 'bibliography'
    ? bibEntryTemplates(tocLevelStyle(toc, 1), bibTypes, toc.citationStyle)
    : spec.seq
    ? entry('', tocLevelStyle(toc, 1))
    : toc.kind === 'alphabetical'
      // A term, its 2nd key and its 1st key: the three levels a mark can file under.
      ? [1, 2, 3].map(l => entry(` text:outline-level="${l}"`, tocLevelStyle(toc, l))).join('')
      : HEADING_LEVELS.filter(l => l <= toc.depth)
          .map(l => entry(` text:outline-level="${l}"`, tocLevelStyle(toc, l), l))
          .join('');
  const source =
    // What ODF cannot say (one bookmark's part, an identifier) rides along for this program.
    `<text:${spec.el}-source${sourceAttrs}${toc.switches ? ` edentext:switches="${escapeXml(toc.switches)}"` : ''}>` +
    (title ? `<text:index-title-template text:style-name="${tocTitleStyle(toc)}">${escapeXml(title)}</text:index-title-template>` : '') +
    templates +
    (toc.kind === 'toc' ? indexSourceStylesXml(toc.sourceStyles) : '') +
    `</text:${spec.el}-source>`;
  const body =
    `<text:index-body>` +
    (title
      ? `<text:index-title text:name="${escapeXml(name)}_Head">` +
        `<text:p text:style-name="${toc.dir ? indexTitleStyleName(index) : tocTitleStyle(toc)}">${registrySpaces(escapeXml(title))}</text:p>` +
        `</text:index-title>`
      : '') +
    toc.entries
      .map(e => {
        // A bibliography row is the source, nothing else: no tab, no page number. An
        // index switched to text alone says the same about its rows.
        const page = toc.kind === 'bibliography' || !toc.pageNumbers || (e.pages?.length === 0 && !e.see) || toc.pageless.includes(e.level) ? '' : `<text:tab/>${escapeXml(indexPageText(e))}`;
        const rowStyle = toc.dir || toc.levelFormats?.[e.level - 1] || (page && toc.levelStyles?.[e.level - 1]) || tabbed(e.level) ? indexTabStyleName(index, e.level) : tocLevelStyle(toc, e.level);
        const row = registrySpaces(`${escapeXml(e.text).replace(/\n/g, '<text:line-break/>').replace(/\t/g, '<text:tab/>')}${page}`);
        return `<text:p text:style-name="${rowStyle}">${e.anchor ? `<text:a xlink:type="simple" xlink:href="#${escapeXml(e.anchor)}" text:style-name="${INDEX_LINK}" text:visited-style-name="${INDEX_LINK}">${row}</text:a>` : row}</text:p>`;
      })
      .join('') +
    `</text:index-body>`;
  // Columns are the index section's own style, as LibreOffice writes them.
  const style = toc.columns ? ` text:style-name="IdxSec${index + 1}"` : '';
  return `<text:${spec.el}${style} text:name="${escapeXml(name)}" text:protected="true">${source}${body}</text:${spec.el}>`;
}

// BMS/BME/XRF sentinels → <text:bookmark-start/>, <text:bookmark-end/> and
// <text:bookmark-ref>. All three are legal anywhere in paragraph content, so a plain
// replace works wherever odf-kit put the run — inside a <text:span> included.
function applyBookmarks(
  odtBytes: Uint8Array, refs: CrossRefExport[],
  seqAnchors: Map<string, number> = new Map(), seqFields: SequenceExport[] = [], notes: NoteExport[] = [],
): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(BMS) && !content.includes(XRF)) return odtBytes;

  // The sentinel rode the run's text, so its name is escaped for text content already —
  // a name from a file may still hold the one character that ends an attribute.
  const attr = (name: string) => name.replace(/"/g, '&quot;');
  content = content
    .replace(new RegExp(`${BMS}([^${BMS}]*)${BMS}`, 'g'), (_m, name: string) => `<text:bookmark-start text:name="${attr(name)}"/>`)
    .replace(new RegExp(`${BME}([^${BME}]*)${BME}`, 'g'), (_m, name: string) => `<text:bookmark-end text:name="${attr(name)}"/>`)
    .replace(new RegExp(`${XRF}(\\d+)${XRF}([^${XRF}]*)${XRF}`, 'g'), (_m, idx: string, shown: string) => {
      const ref = refs[Number(idx)];
      if (!ref) return shown;
      const field = referenceField(ref, shown, seqAnchors, seqFields, notes);
      return ref.locked ? field.replace(/^<text:[a-z-]+/, '$& edentext:locked="true"') : field;
    });
  if (refs.some((r) => r.locked) && !content.includes('xmlns:edentext=')) {
    content = content.replace('<office:document-content ', `<office:document-content xmlns:edentext="${EDENTEXT_NS}" `);
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}


// The element one cross-reference becomes. A caption and a note have a field of their
// own in ODF, addressing the number or the note rather than a bookmark; a reference the
// editor made carries a bookmark for Word as well, and falls back to it where the file
// has no such target.
function referenceField(
  ref: CrossRefExport, shown: string,
  seqAnchors: Map<string, number>, seqFields: SequenceExport[], notes: NoteExport[],
): string {
  const fmt = (allowed: readonly CrossRefFormat[]) => (allowed.includes(ref.format) ? ref.format : 'text');
  if (ref.kind === 'sequence') {
    const idx = seqAnchors.get(ref.name);
    const field = idx == null ? null : seqFields[idx];
    if (field) {
      const name = `ref${escapeXml(field.name)}${idx}`;
      return `<text:sequence-ref text:reference-format="${fmt(SEQUENCE_FORMATS)}" text:ref-name="${name}">${shown}</text:sequence-ref>`;
    }
  }
  if (ref.kind === 'note') {
    const i = notes.findIndex((n) => n.id === ref.name);
    if (i >= 0) {
      const id = `${notes[i].kind === 'endnote' ? 'edn' : 'ftn'}${i + 1}`;
      return `<text:note-ref text:note-class="${notes[i].kind}" text:reference-format="${fmt(NOTE_FORMATS)}"`
        + ` text:ref-name="${id}">${shown}</text:note-ref>`;
    }
  }
  return `<text:bookmark-ref text:reference-format="${fmt(BOOKMARK_FORMATS)}" text:ref-name="${escapeXml(ref.name)}">${shown}</text:bookmark-ref>`;
}

// What each element accepts (ODF 1.3 §7.7); anything else degrades to the shown text.
const BOOKMARK_FORMATS: readonly CrossRefFormat[] =
  ['page', 'direction', 'text', 'number', 'number-all-superior', 'number-no-superior'];
const SEQUENCE_FORMATS: readonly CrossRefFormat[] =
  ['page', 'direction', 'text', 'category-and-value', 'caption', 'value'];
const NOTE_FORMATS: readonly CrossRefFormat[] = ['page', 'direction', 'text'];

/** The name an answer's own annotation carries, derived from the comment's. */
const replyName = (name: string, i: number) => `${name}_r${i + 1}`;

// CMS/CME sentinels → <office:annotation> (author, date and body) and
// <office:annotation-end/>. content.xml declares neither dc: nor loext:, so the two
// namespaces are added on the root when a document actually has comments.
function applyComments(odtBytes: Uint8Array, list: CommentExport[]): Uint8Array {
  if (!list.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(CMS)) return odtBytes;

  // A comment over several paragraphs (or a frame and its text) is one range per stretch,
  // all of one name; its answers span from the first start to the last end, once.
  const answered = new Set<string>(), endsLeft = new Map<string, number>();
  for (const m of content.matchAll(new RegExp(`${CME}(\\d+)${CME}`, 'g'))) {
    const name = list[Number(m[1])]?.name;
    if (name !== undefined) endsLeft.set(name, (endsLeft.get(name) ?? 0) + 1);
  }
  content = content
    .replace(new RegExp(`${CMS}(\\d+)${CMS}`, 'g'), (_m, idx: string) => {
      const c = list[Number(idx)];
      if (!c) return '';
      const replies = answered.has(c.name) ? [] : c.replies;
      answered.add(c.name);
      // LibreOffice reads its own resolved flag off loext: and writes it either way;
      // its comment bodies carry the pool's Comment paragraph style.
      // An answer is an annotation of its own over the same range, pointing at the
      // comment it belongs to — LibreOffice's loext:parent-name (probed).
      const annotation = (name: string, a: { author: string; date: string; text: string }, parent: string) => {
        const body = a.text.split('\n').map(line => `<text:p text:style-name="Comment">${escapeXml(line)}</text:p>`).join('');
        return `<office:annotation office:name="${escapeXml(name)}"`
          + (parent ? ` loext:parent-name="${escapeXml(parent)}"` : '')
          + ` loext:resolved="${c.resolved}">`
          + (a.author ? `<dc:creator>${escapeXml(a.author)}</dc:creator>` : '')
          + (a.date ? `<dc:date>${escapeXml(clockTime(a.date))}</dc:date>` : '')
          + (body || '<text:p text:style-name="Comment"/>')
          + '</office:annotation>';
      };
      return annotation(c.name, c, '')
        + replies.map((r, i) => annotation(replyName(c.name, i), r, c.name)).join('');
    })
    .replace(new RegExp(`${CME}(\\d+)${CME}`, 'g'), (_m, idx: string) => {
      const c = list[Number(idx)];
      if (!c) return '';
      const left = (endsLeft.get(c.name) ?? 1) - 1;
      endsLeft.set(c.name, left);
      const replies = left > 0 ? [] : c.replies;
      return `<office:annotation-end office:name="${escapeXml(c.name)}"/>`
        + replies.map((_r, i) => `<office:annotation-end office:name="${escapeXml(replyName(c.name, i))}"/>`).join('');
    });

  // applyRevisions may already have declared dc:; declaring either twice is invalid XML.
  content = ensureDcNamespace(content);
  if (!content.includes('xmlns:loext=')) {
    content = content.replace('<office:document-content ',
      '<office:document-content xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0" ');
  }

  // The referenced pool style, spelled the way LibreOffice re-writes it (probed) —
  // so the package resolves on consumers without LibreOffice's pool too.
  const stylesXml = files['styles.xml'] && strFromU8(files['styles.xml']);
  if (stylesXml && !/<style:style style:name="Comment"/.test(stylesXml)) {
    files['styles.xml'] = strToU8(stylesXml.replace('</office:styles>',
      '<style:style style:name="Comment" style:family="paragraph"'
      + ' style:parent-style-name="Standard" style:class="extra"/></office:styles>'));
  }

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// Where the paragraph open at `from` closes: a comment's body or a text box inside it
// holds paragraphs of its own, so the first </text:p> may well be theirs.
function closingParagraph(xml: string, from: number): number {
  const tag = /<text:p(?=[\s>/])[^>]*?(\/?)>|<\/text:p>/g;
  tag.lastIndex = from;
  let depth = 0;
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    if (m[0] === '</text:p>') {
      if (depth === 0) return m.index;
      depth--;
    } else if (!m[1]) depth++;
  }
  return -1;
}

// Cut each hoisted note paragraph out of content.xml and splice its runs into a
// <text:note> at the anchor sentinel. Runs last of the content.xml passes, so the note
// text carries everything the earlier ones resolved inside it.
function applyNotes(odtBytes: Uint8Array, notes: NoteExport[]): Uint8Array {
  if (!notes.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(FNT)) return odtBytes;

  // The note's runs, taken out of the paragraph the hoist gave it. A wrapper span may
  // hold the sentinel, so it is cut by string and the empty remains are swept after.
  const cut = (open: string): { runs: string; style: string | null } | null => {
    const at = content.indexOf(open);
    if (at < 0) return null;
    const start = content.lastIndexOf('<text:p', at);
    const end = closingParagraph(content, at);
    if (start < 0 || end < 0) return null;
    const block = content.slice(start, end + '</text:p>'.length);
    content = content.slice(0, start) + content.slice(end + '</text:p>'.length);
    const runs = block
      .replace(/^<text:p\b[^>]*>/, '')
      .replace(/<\/text:p>$/, '')
      .replace(open, '')
      .replace(/<text:span\b[^>]*\/>|<text:span\b[^>]*><\/text:span>/g, '');
    return { runs, style: /^<text:p\b[^>]*?text:style-name="([^"]*)"/.exec(block)?.[1] ?? null };
  };
  // Per note, its paragraphs in order: the opening one, then each later one of its index.
  const bodies = notes.map((note, i) => {
    const paragraphs = [cut(`${FNT}B${i}${FNT}`) ?? { runs: '', style: null }];
    for (let p = 1; p < note.styleNames.length; p++) {
      const more = cut(`${FNT}C${i}${FNT}`);
      if (more === null) break;
      paragraphs.push(more);
    }
    return paragraphs;
  });

  content = content.replace(new RegExp(`${FNT}A(\\d+)${FNT}`, 'g'), (_m, idx: string) => {
    const i = Number(idx);
    const note = notes[i];
    if (!note) return '';
    const endnote = note.kind === 'endnote';
    const label = note.label ? ` text:label="${escapeXml(note.label)}"` : '';
    return `<text:note text:id="${endnote ? 'edn' : 'ftn'}${i + 1}" text:note-class="${note.kind}">`
      + `<text:note-citation${label}>${escapeXml(note.citation)}</text:note-citation>`
      + `<text:note-body>${bodies[i].map(({ runs, style }, p) => `<text:p text:style-name="${(Object.keys(note.own[p] ?? {}).length ? style : null) ?? odfStyleName(noteStyleOf(note, p))}">${runs}</text:p>`).join('')}</text:note-body>`
      + '</text:note>';
  });
  // Defensive: strip any sentinel the passes above left behind.
  content = content.split(FNT).join('');

  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// The PGB/SEC sentinels the marker paragraph carried move into the index's **first body
// paragraph**: that is where LibreOffice keeps the page break and the master page of a
// section an index opens (probed on its own conversion of such a document).
function withIndexLead(xml: string, lead: string): string {
  if (!lead) return xml;
  const open = '<text:index-body>';
  const at = xml.indexOf(open);
  if (at < 0) return xml;
  const head = at + open.length;
  // The title paragraph, where the index has one, is that first paragraph — it sits
  // inside <text:index-title> and still opens the page.
  const first = /<text:p\b[^>]*>/.exec(xml.slice(head));
  if (!first) return `${xml.slice(0, head)}<text:p>${lead}</text:p>${xml.slice(head)}`;
  const cut = head + first.index + first[0].length;
  return xml.slice(0, cut) + lead + xml.slice(cut);
}

function applyToc(odtBytes: Uint8Array, tocs: TocExport[], contentWidthCm: number, bibTypes: string[], sheet: StyleSheet): Uint8Array {
  if (!tocs.length) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;

  let content = strFromU8(contentBytes);
  if (!content.includes(TOC_SENT)) return odtBytes;

  content = content.replace(
    new RegExp(`<text:p\\b[^>]*>([^<]*)${TOC_SENT}(\\d+)${TOC_SENT}</text:p>`, 'g'),
    (_m, lead: string, idx: string) => {
      const toc = tocs[Number(idx)];
      if (!toc) return '';
      return withIndexLead(tocXml(toc, Number(idx), bibTypes, sheet), lead);
    },
  );
  // Defensive: strip any sentinels not consumed above.
  content = content.split(TOC_SENT).join('');

  const tabPosCm = Math.max(1, Math.round(contentWidthCm * 1000) / 1000);
  // One set of entry styles per index family actually present; a caption index has the
  // single level its ODF template declares, an alphabetical index three.
  // A level style the document itself defines under a minted name stays the document's.
  const named = new Set(tocs.flatMap(t => [t.titleStyle, ...t.levelStyles ?? []]).filter((n): n is string => !!n && !!sheet.paragraph[n]).map(odfStyleName));
  const styles = [...new Set(tocs.map(t => t.kind))]
    .map((kind) => {
      const spec = ODF_INDEX[kind];
      const levels = kind === 'toc' ? HEADING_LEVELS : kind === 'alphabetical' ? [1, 2, 3] : [1];
      return (named.has(spec.heading) ? '' : contentsHeadingStyle(spec.heading, sheet))
        + levels.filter(l => !named.has(`${spec.entryStyle}${l}`)).map(l => contentsEntryStyle(`${spec.entryStyle}${l}`, l, tabPosCm)).join('');
    })
    .join('')
    + tocs.map((t, i) => (t.columns ? columnsSectionStyle(t.columns, `IdxSec${i + 1}`) : '')).join('')
    + indexTabStyles(tocs, tabPosCm, sheet);
  content = injectAutomaticStyles(content, styles);

  files['content.xml'] = strToU8(content);
  if (content.includes(INDEX_LINK) && files['styles.xml'] && !sheet.character?.['Index Link']) {
    files['styles.xml'] = strToU8(strFromU8(files['styles.xml'])
      .replace('</office:styles>', `<style:style style:name="${INDEX_LINK}" style:display-name="Index Link" style:family="text"/></office:styles>`));
  }
  return rezipOdt(files);
}

// Header/footer input for the export: one single-paragraph doc per zone (or null),
// the page count snapshot for the stored <text:page-count> value, and the page-edge
// distances (cm; default HF_DISTANCE_CM) for header (from top) / footer (from bottom).
export type HfExport = {
  header: HfDoc;
  footer: HfDoc;
  // First-page overrides (Word titlePg / ODF header-first); only used when
  // differentFirstPage is set. null = the first page's zone is blank.
  headerFirst?: HfDoc;
  footerFirst?: HfDoc;
  differentFirstPage?: boolean;
  // Even-page overrides (Word evenAndOddHeaders / ODF header-left); only used when
  // differentOddEven is set. null = the even pages' zone is blank.
  headerEven?: HfDoc;
  footerEven?: HfDoc;
  differentOddEven?: boolean;
  // One set per section, in body order; [0] repeats the fields above. Absent = the
  // document has a single section.
  sections?: HfSet[];
  pageCount: number;
  // The page each top-level block starts on in the editor, where it has a layout.
  blockPages?: number[];
  headerDistanceCm?: number;
  footerDistanceCm?: number;
};

// odf-kit throws on a font, size or link target that is no text: in a stored document it is none.
function textLooks(node: TiptapNode): TiptapNode {
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  const marks = node.marks?.filter((m) => m.type !== 'link' || text(m.attrs?.href)).map((m) => (m.type !== 'textStyle' ? m
    : { ...m, attrs: { ...m.attrs, fontFamily: text(m.attrs?.fontFamily), fontSize: text(m.attrs?.fontSize) } }));
  return { ...node, ...(marks ? { marks } : {}), ...(node.content ? { content: node.content.map(textLooks) } : {}) };
}

/** The document as .odt bytes, DOM-free; one file at a time, as `buildDocx`. */
export function buildOdt(...args: Parameters<typeof writeOdt>): Promise<Uint8Array> {
  const file = lastFile.then(() => writeOdt(...args));
  lastFile = file.catch(() => {});
  return file;
}
let lastFile: Promise<unknown> = Promise.resolve();

async function writeOdt(docJson: TiptapNode, margins: PageMargins = DEFAULT_MARGINS, orientation: Orientation = 'portrait', hf?: HfExport, language?: ExportLanguage | null, pageFormat: PageFormat = 'A4', styles: StyleSheet = builtinStyleSheet(), tabIntervalCm: number = DEFAULT_TAB_INTERVAL_CM, spacingModel: SpacingModel = 'add', rtl = false, notesSettings: NoteSettings = DEFAULT_NOTE_SETTINGS, props: DocProperties = EMPTY_DOC_PROPERTIES, hyphenate = false, pageNumbering: PageNumbering = DEFAULT_PAGE_NUMBERING, decor: PageDecor = EMPTY_PAGE_DECOR, lineNumbering: LineNumbering = DEFAULT_LINE_NUMBERING, recordChanges = false, foldMarks = false, spacingAtPageStart: SpacingAtPageStart = true, fonts: EmbeddedFont[] = [], lineGrid: LineGrid = DEFAULT_LINE_GRID, balanceSpaces = false, recordLock: RecordLock | null = null, justifyShrink = false, justifyBeforeBreak = true, _docxCompat: readonly string[] = [], _docxProtection: string | null = null, restriction: EditRestriction | null = null, rulesOutside = false, zoneTextThrough = false, restartsAnySide = false): Promise<Uint8Array> {
  // Images become IMG sentinels before serialization; applyImages resolves them and writes
  // the Pictures/ + manifest entries. Text boxes and columns hoist after replacePageBreaks
  // (so PGB misses their blocks) and before the inline passes (which then cover them).
  docJson = joinCutSections(docJson);
  hf = setsInUse(hf, docJson);
  exportSheet = styles;
  cellListLinks = new Map();
  exportPageRtl = rtl;
  exportIndexDirs = indexStyleDirs([docJson]);
  exportChapterStyles = chapterStylesOf(docJson, styles);
  exportListedStyles = new Map(Object.values(styles.paragraph).flatMap((s) => (s.numLevel ? [[odfStyleName(s.name), s.numLevel] as const] : [])));
  exportLefts = leftMargins(margins, hf?.sections);
  exportWordLayout = wordLayout(spacingModel, rulesOutside);
  exportTabsFromMargin = exportWordLayout || stopsInIndent([docJson, hf], styles);
  const usedLists = namedListsIn([docJson, hf]);
  const docLook: Look = { border: decor.border, marks: documentMarks(decor), lineNumbering, rtl };
  const looks = [docLook];
  for (const node of docJson.content ?? []) {
    if (opensSectionJson(node)) looks.push(lookOf(hf?.sections?.[Math.min(looks.length, hf.sections.length - 1)], docLook));
  }
  // The document-wide setting ODF has is the first numbered section's.
  const shownLines = looks.find((l) => l.lineNumbering.on)?.lineNumbering ?? lineNumbering;
  const mainLang = language ? tagOfOdf(language) : null;
  exportTabSign = signOfLanguage(mainLang, '.');
  docJson = withTabSigns(withKeptStarts(symbolMarksToFonts(docJson), styles), styles, exportTabSign);
  exportDocLangs = { lang: westLang(mainLang) ?? westLang(language?.other), langAsian: asianLang(mainLang) ?? asianLang(language?.other) };
  const images: ImageExport[] = [];
  const tocs: TocExport[] = [];
  const textBoxes: TextBoxExport[] = [];
  const columns: ColumnsExport[] = [];
  const linkHrefs: string[] = [];
  const dateFields: DateTimeFieldExport[] = [];
  const placeholderLabels: string[] = [];
  // Every user variable is declared, read by a field or not; a field's own declaration
  // of the same name then adds nothing.
  exportVariables = variableMap(props.variables);
  exportMergeSource = mergeSourceOf(docJson);
  const foreignFields: ForeignFieldExport[] = (props.variables ?? []).map((v) => ({ code: '', decl: userFieldDecl(v) }));
  const controls: ContentControlAttrs[] = [];
  const formulas: FormulaExport[] = [];
  const crossRefs: CrossRefExport[] = [];
  const notes: NoteExport[] = [];
  const commentList: CommentExport[] = [];
  const seqFields: SequenceExport[] = [];
  const seqAnchors = new Map<string, number>();
  const revisionList = new Map<string, RevisionExport>();
  const indexMarks: IndexEntryExport[] = [];
  const bibMarks: BibExport[] = [];
  const rubies: RubyExport[] = [];
  // Header/footer zones ride the body: each goes out behind it between HFZ marker
  // paragraphs, through every pass below, and cutZones moves it into its master page.
  const zoneIds = new Map<object, number>();
  const zoneBlocks: TiptapNode[] = [];
  // Zones can be shared between sections of either direction, so there each block names its own.
  const mixed = looks.some((l) => l.rtl !== rtl);
  const zoneBlock = (b: TiptapNode) => (mixed ? physicalTables(withOwnDir(b), rtl, true) : physicalTables(b));
  const marker = (text: string): TiptapNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  for (const set of [hf ?? {}, ...(hf?.sections ?? [])] as Partial<HfSet>[]) {
    for (const key of HF_ZONE_KEYS) {
      const doc = set[key];
      if (!doc || hfIsEmpty(doc) || zoneIds.has(doc)) continue;
      const id = zoneIds.size;
      zoneIds.set(doc, id);
      zoneBlocks.push(marker(`${HFZ}S${id}${HFZ}`), ...symbolMarksToFonts((doc.content ?? []) as TiptapNode[]).map((b) => zoneBlock(zoneParagraph(withTabSigns(b, styles, exportTabSign), styles))), marker(`${HFZ}E${id}${HFZ}`));
    }
  }
  // Text width = the format's page width (orientation-swapped) minus the L/R
  // margins. Table column widths are scaled to fill exactly this width.
  const pageWidthCm = pageDimsCm(pageFormat, orientation).w;
  const contentWidthCm = pageWidthCm - margins.left - margins.right;
  const sectionTextCm = (i: number): number => {
    const sets = hf?.sections ?? [];
    const s: Partial<HfSet> = sets[Math.min(i, sets.length - 1)] ?? {};
    const m = s.margins ?? margins;
    return pageDimsCm(s.format ?? pageFormat, s.orientation ?? orientation).w - m.left - m.right;
  };

  const flows = flowSections(docJson.content ?? [], hf?.sections ?? [], looks, {
    margins, format: pageFormat, orientation,
    distances: { header: hf?.headerDistanceCm ?? HF_DISTANCE_CM, footer: hf?.footerDistanceCm ?? HF_DISTANCE_CM },
  });
  const linkedJson = replaceLinkedSections(linkIndexRows(docJson, styles), linkHrefs);
  const flowedJson = replaceFlowSections(linkedJson, flows);
  const withZones: TiptapNode = stampAtomLeads(stampMarkRuns(splitNestedLists(statedChains(fileListSpacing(clampListLevels({ ...flowedJson, content: [...bodyTables(flowedJson.content ?? [], looks), ...zoneBlocks] }, MAX_LIST_LEVELS), styles, odfStyleOf)))));
  // Comments and recorded changes go last: they bracket runs, and by then every atom is one.
  const sentinels = replaceRevisions(replaceComments(replaceRuby(replaceBibEntries(replaceIndexEntries(replaceSequenceFields(replaceBookmarks(replaceFormulas(replaceContentControls(replacePlaceholderFields(replaceDateTimeFields(replaceImages(replaceTabs(replaceHardBreaks(replaceSectionBreaks(replaceNotes(replaceColumns(replaceTextBoxes(replaceNestedTables(replacePageBreaks(replaceTableOfContents(replacePageFields(startRelativeFrames(replaceGroups(recordedWhole(stampBookmarkEdges(stampSeqNames(withZones)))), contentWidthCm), hf?.pageCount ?? 1), tocs, sectionTextCm)), contentWidthCm), textBoxes), columns, sectionTextCm), notes)))), images), dateFields), placeholderLabels, foreignFields), controls), formulas), crossRefs), seqFields, seqAnchors), indexMarks), bibMarks), rubies), commentList), revisionList);
  const unmerged = markTextEffects(bakeListCharStyles(sentinels, styles), DEFAULT_FONT_SIZE_PT, styles);
  const raw = markOdfLinks(mergeListItemBlocks(unmerged));
  // Section 1's zones, as the Standard master page carries them. With a variant on, page 1
  // (or an even page) is independent: whenever a side has a zone on either, both go out —
  // an empty one blanks its side, as the editor shows it.
  const differentFirstPage = !!hf?.differentFirstPage;
  const differentOddEven = !!hf?.differentOddEven;
  const shown = (doc: HfDoc | undefined, on = true) => on && !hfIsEmpty(doc ?? null);
  const docZones: Record<HfZoneKey, boolean> = {
    header: shown(hf?.header) || !!decor.border?.blankHeader, footer: shown(hf?.footer) || !!decor.border?.blankFooter,
    headerFirst: shown(hf?.headerFirst, differentFirstPage), footerFirst: shown(hf?.footerFirst, differentFirstPage),
    headerEven: shown(hf?.headerEven, differentOddEven), footerEven: shown(hf?.footerEven, differentOddEven),
  };
  for (const [on, variant] of [[differentFirstPage, 'First'], [differentOddEven, 'Even']] as const) {
    if (!on) continue;
    for (const kind of ['header', 'footer'] as const) {
      const key = `${kind}${variant}` as HfZoneKey;
      if (docZones[kind] || docZones[key]) docZones[kind] = docZones[key] = true;
    }
  }
  // A zone's XML once cutZones has run; an empty one is a blank paragraph.
  let zoneXml: string[] = [];
  const zoneXmlOf = (doc: HfDoc | undefined, kind: 'header' | 'footer'): string => {
    const id = doc ? zoneIds.get(doc) : undefined;
    return id == null ? `<text:p text:style-name="${kind === 'header' ? 'Header' : 'Footer'}"/>` : zoneXml[id] ?? '';
  };
  // Distance from the page edge to the header (top) / footer (bottom). Becomes the
  // ODF page margin; past the body margin, the body starts behind the band.
  const headerDist = hf?.headerDistanceCm ?? HF_DISTANCE_CM;
  const footerDist = hf?.footerDistanceCm ?? HF_DISTANCE_CM;
  let json = injectCustomTypes(raw);
  if (docZones.header || docZones.footer) {
    json = { ...json, content: [{ type: CUST_HF }, ...(json.content ?? [])] };
  }

  // Filled by exportTable, in document order, one CellBlock[] per table cell.
  // applyCellBlocks consumes it to rebuild real <text:h>/<text:p>/<text:list>.
  const cellBlocks: CellBlock[][] = [];
  // One entry per table, same order — consumed by applyTableProps.
  const tableMargins: (TableProps | null)[] = [];
  // The named table style + its options per table, same order — applyTableStyleNames.
  const tableStyleNames: (TableStyleRef | null)[] = [];
  // One entry per cell, same order as cellBlocks — applyCellFormulas. A cell's number
  // is read in the document's language, as LibreOffice reads it.
  const cellFormulas: (CellFormulaExport | null)[] = [];
  const langTag = language ? tagOfOdf(language) : 'en';
  const numberLoc = numberLocale(langTag);

  const odt = await tiptapToOdt(textLooks(json), {
    // Orientation sets style:print-orientation; rewriteStylesXml overrides the exact
    // fo:page-width/height for the chosen format (odf-kit only knows 5 presets).
    orientation,
    // Margins (cm) from the Layout panel, matching the editor's padding so line
    // wrapping / page flow is identical. With a header/footer the vertical margin is
    // the edge→zone distance; applyHfPostProcess keeps the body starting at the margin.
    marginTop: `${docZones.header ? headerDist : margins.top}cm`,
    marginBottom: `${docZones.footer ? footerDist : margins.bottom}cm`,
    marginLeft: `${margins.left}cm`,
    marginRight: `${margins.right}cm`,
    unknownNodeHandler(node: TiptapNode, doc: OdtDocument) {
      if (node.type === CUST_HF) {
        if (docZones.header) doc.setHeader((b: HeaderFooterBuilder) => b.addText(`${HFZ}H${HFZ}`));
        if (docZones.footer) doc.setFooter((b: HeaderFooterBuilder) => b.addText(`${HFZ}F${HFZ}`));
        return;
      }
      if (node.type === CUST_TABLE) {
        exportTable(node, doc, contentWidthCm, cellBlocks, tableMargins, tableStyleNames, cellFormulas, numberLoc, langTag);
        return;
      }
      const opts: {
        lineHeight?: number | string;
        lineHeightAtLeast?: string;
        align?: AlignValue;
        spaceBefore?: string;
        spaceAfter?: string;
        indentLeft?: string;
        indentFirst?: string;
        tabStops?: { position: string; type: 'left' | 'center' | 'right' }[];
      } = {};
      // A block with no line height of its own inherits its style's, so none is written.
      if (node.attrs?.lineHeight != null) {
        const lhRaw = String(node.attrs.lineHeight);
        const lhNum = Number(lhRaw);
        // odf-kit refuses anything but a length or percent in lineHeight.
        if (lhRaw.startsWith('min:')) opts.lineHeightAtLeast = lhRaw.slice(4);
        else opts.lineHeight = isNaN(lhNum) ? lhRaw : lhNum;
      }
      const spacing = pairMargins(paraStyleFromAttrs(node.attrs), styleOf(node));
      if (spacing.align) opts.align = spacing.align;
      if (spacing.spaceBefore != null) opts.spaceBefore = `${spacing.spaceBefore}pt`;
      if (spacing.spaceAfter != null) opts.spaceAfter = `${spacing.spaceAfter}pt`;
      // Left indent → fo:margin-left (odf-kit emits it natively from indentLeft).
      // An explicit 0 is kept: it overrides the named style's indent.
      if (typeof node.attrs?.indent === 'number') {
        opts.indentLeft = `${node.attrs.indent}cm`;
      }
      // First-line indent → fo:text-indent; negative is a hanging indent.
      if (typeof node.attrs?.indentFirst === 'number') {
        opts.indentFirst = `${node.attrs.indentFirst}cm`;
      }
      // Tab stops → <style:tab-stops>. odf-kit's type has no decimal stop, so it goes
      // out as 'char=<hex>' and applyInlineSentinels writes the style:char ODF requires.
      const stops = parseTabStops(node.attrs?.tabStops);
      // 'none' (no stops over its style's) goes out as one stop of type LEAD alone, which
      // applyTabLeaders empties.
      if (node.attrs?.tabStops === 'none') opts.tabStops = [{ position: '0cm', type: LEAD as 'left' }];
      else if (stops.length) {
        opts.tabStops = stops.map((s) => ({
          position: `${s.pos}cm`,
          // odf-kit writes style:type verbatim but types it without ODF's 'char'; a
          // LEAD suffix rides along so the leader reaches applyTabLeaders.
          type: ((s.align === 'decimal' ? `char=${(s.sign ?? exportTabSign).codePointAt(0)!.toString(16)}` : s.align)
            + (normalizeLeader(s.leader) ? `${LEAD}${s.leader}` : '')) as 'left' | 'center' | 'right',
        }));
      }
      const content = node.content ?? [];
      // The paragraph-mark font size rides as an FSZ sentinel that
      // applyEmptyLineFontSizes turns into a paragraph-style fo:font-size — it is the
      // block's line-height floor, so it matters on a filled block as much as an empty one.
      const fszPayload = markFontPayload(node.attrs, content.every((n) => n.text === `${MKR}${MKR}` || n.text?.startsWith(HNM)));
      const fsz = fszPayload ? `${FSZ}${fszPayload}${FSZ}` : '';
      // Paragraph background/borders ride as a leading PBX sentinel (odf-kit has no such
      // options); applyParagraphBoxes mints the style. FSZ stays first so its own pass,
      // which runs earlier, still matches it right after the opening tag.
      const spec = paraBoxSpec(node.attrs);
      const pbx = spec ? `${PBX}${spec}${PBX}` : '';
      // Named style, unless it is the one odf-kit puts on this node type anyway.
      const styleName = styleOf(node);
      const sty = styleName !== odfDefaultStyleOf(node) ? `${STY}${styleName}${STY}` : '';
      const marks = fsz + sty + pbx;
      const withPbx = (p: ParagraphBuilder) => { if (marks) p.addText(marks); applyRuns(p, content); };

      if (node.type === CUST_P) {
        if (content.length === 0) doc.addParagraph(marks, opts);
        else doc.addParagraph(withPbx, opts);
      } else if (node.type === CUST_H) {
        const level = (node.attrs?.level as number) ?? 1;
        if (content.length === 0) doc.addHeading(marks, level, opts);
        else doc.addHeading(withPbx, level, opts);
      }
    },
  });

  await breathe();
  // Where a named style's level is of the other species than its L# clone's element
  // (a <ul> the style numbers), switch those level elements first, so the format/char
  // passes below patch elements of the right kind.
  const levelKinds: (LevelKindFix | null)[][] = [];
  collectListLevelKinds(raw, levelKinds);
  let numberedOdt = applyListLevelKinds(extendKitListLevels(dropKitAsianFonts(odt as Uint8Array)), levelKinds);

  // Rewrite odf-kit's default numbering (1.) into per-level formats (depth cycle,
  // explicit types, multilevel chains). Runs before applyListItemStyles, which only
  // touches <text:p> styles, not the <text:list-style> definitions.
  const olFormats: (OlStyleFix | null)[] = [];
  collectOrderedListFormats(raw, olFormats);
  numberedOdt = applyOrderedListFormats(numberedOdt, olFormats);

  // A Word list continued across an intervening paragraph splits into separate nodes with
  // a `start` attr; odf-kit drops it, so emit text:start-value on each such list's first item.
  const listStarts: ListStart[] = [];
  collectListStartValues(raw, listStarts);
  numberedOdt = applyListStartValues(numberedOdt, listStarts);

  // Rewrite odf-kit's default bullet chars into the per-level bulletChar attrs.
  const blChars: (string[] | null)[] = [];
  collectBulletListChars(raw, blChars);
  numberedOdt = applyBulletListChars(numberedOdt, blChars);

  // Which lists point at their named list style: unoverridden, and without a marker
  // format (that rides the L# levels, so such a list keeps the automatic clone).
  const markerFormats: (MarkerFormat | null)[][] = [];
  collectListMarkerFormats(raw, markerFormats);
  const styleCandidates: (string | null)[] = [];
  collectListStyleCandidates(raw, styleCandidates);
  const listStyleRepoints = styleCandidates.map((n, i) => (n && !markerFormats[i]?.some(Boolean) ? n : null));

  const nestedFixes: (ListDef | null)[] = [];
  collectNestedListFixes(raw, nestedFixes, listStyleRepoints);
  numberedOdt = applyNestedListTypes(numberedOdt, nestedFixes);

  // Read before the merge, which folds the extras in and turns an opening heading into
  // the item's paragraph.
  const listStyles: ParaStyle[] = [];
  const listExtraStyles: ListItemExtra[][] = [];
  collectListItemStyles(unmerged, listStyles, listExtraStyles);
  // Blocks first: the extras' own styles then parent to the item's list style, not to
  // the LP# the pass below mints for the item's first paragraph.
  const styledLists = applyListItemStyles(applyListItemBlocks(numberedOdt, listExtraStyles), listStyles);

  // Whole-list indent → added to each L# list-style's level margins.
  const listLevels: ListLevelProps[][] = [];
  collectListLevelProps(raw, listLevels);
  let indentedLists = applyListLevelProps(styledLists, listLevels);

  // Marker formatting → a minted character style on each L# level definition.
  indentedLists = applyListMarkerFormats(indentedLists, markerFormats);

  // Point the unoverridden styled lists at the named list styles rewriteStylesXml
  // writes; runs after every pass keyed on the L# names.
  indentedLists = applyListStyleNames(indentedLists, listStyleRepoints);

  // Rebuild real headings/lists/paragraphs inside table cells. Must run after
  // applyListItemStyles (cell lists don't exist yet) and before collapseRunWhitespace.
  const styledCells = applyCellFormulas(applyCellBlocks(indentedLists, cellBlocks), cellFormulas, langTag);

  const rowHeights: (string | null)[] = [];
  collectTableRowHeights(raw, rowHeights);
  const styledRows = applyTableRowHeights(expandCellPadding(styledCells), rowHeights);
  const withTableMargins = applyTableStyleNames(
    applyTableHeaderRows(applyTableProps(styledRows, tableMargins), tableMargins), tableStyleNames);

  const cleaned = collapseRunWhitespace(applyNestedListItems(applyNestedTables(withTableMargins)));
  // Before applyInlineSentinels: it matches the bare style:type="char" a leader would hide.
  const withBreaks = applyInlineSentinels(applyTabLeaders(cleaned));
  const withImages = applyImages(withBreaks, images);
  const withDateFields = applyDateTimeFields(withImages, dateFields, language ?? null);
  const withPlaceholders = applyContentControls(applyPlaceholderFields(withDateFields, placeholderLabels), controls);
  const withSequences = applyRuby(applyBibEntries(applyIndexEntries(applyRevisions(applyForeignFields(applySequenceFields(withPlaceholders, seqFields), foreignFields), revisionList, recordChanges), indexMarks), bibMarks), rubies);
  const withFormulas = applyFormulas(withSequences, formulas);
  const withTextBoxes = applyOpeningStarts(applyTextBoxes(withFormulas, textBoxes));
  const withColumns = applyLinkedSections(applyFlowSections(applyColumns(applyFrameOrder(markRecordedFrames(applyGroups(applyLinkDetails(withTextBoxes)), revisionList.size > 0)), columns), flows), linkHrefs);
  const withBookmarks = applyComments(applyBookmarks(withColumns, crossRefs, seqAnchors, seqFields, notes), commentList);
  // After every other content.xml pass: the note's own runs are hoisted into the body,
  // so they must be fully resolved before they are cut out and moved into <text:note>.
  await breathe();
  const withNotes = applyNotes(withBookmarks, notes);
  const withToc = applyToc(withNotes, tocs, contentWidthCm, [...new Set(bibMarks.map(m => m.type))], styles);
  const withPageBreaks = applyPageBreaks(withToc);
  const withEmptyFontSizes = applyEmptyLineFontSizes(withPageBreaks);
  const withParaBoxes = applyParagraphBoxes(withEmptyFontSizes);
  // Effects first: applyCharacterStyles then clones the style that already carries them.
  const withNamedStyles = applyMarkerStyles(applyCharacterStyles(applyTextEffects(applyHeadingNumbers(applyParagraphStyles(withParaBoxes), styles))));
  const usedTables = new Set(tableStyleNames.filter((t): t is TableStyleRef => !!t).map(t => t.name));
  const withStyles = rewriteStylesXml(withNamedStyles, language ?? null, pageFormat, orientation, styles, usedTables, usedLists, tabIntervalCm, margins.mirrored === true, rtl, notesSettings, hyphenate, pageNumbering, decor, shownLines, lineGrid, gutterOf(margins));
  const withBib = applyBibliographyConfig(withStyles, tocs.find((t) => t.kind === 'bibliography'));
  const cut = cutZones(withBib, zoneIds.size);
  zoneXml = cut.xml;
  const docZoneXml = Object.fromEntries(HF_ZONE_KEYS.map((key) =>
    [key, docZones[key] ? zoneXmlOf(hf?.[key], key.startsWith('header') ? 'header' : 'footer') : null])) as Record<HfZoneKey, string | null>;
  const withHf = applyHfPostProcess(cut.bytes, margins, docZoneXml, headerDist, footerDist, hf?.sections?.[0], zoneSpaceCm(hf), firstSpaceDiffers(hf) ? zoneSpaceCm(hf, true) : null);
  // Sections past the first get their own master page, which is where ODF keeps a
  // section's header/footer; the SEC-marked block points at it. The page decor goes
  // into every master's header after that, so the section pages show it too.
  // A section on a new page without a set of its own takes the last one's: LibreOffice keeps
  // the space above a page's first paragraph at a master page alone (probed). Its first page is
  // one like the rest: what only the set's own first page shows is not repeated.
  const ownSets: (HfSet | null)[] = [...(hf?.sections ?? [])], lastSet = ownSets.at(-1);
  if (lastSet && spacingAtPageStart === 'sections') {
    const next = continuedSet(lastSet, decor.border);
    (docJson.content ?? []).filter(opensSectionJson).slice(ownSets.length - 1)
      .forEach((b) => ownSets.push(firstBlockJson(b)?.attrs?.breakBefore === 'page' ? next : null));
  }
  const withSections = applySectionMasterPages(applySectionText(withHf, looks, shownLines, tableMargins), ownSets.map((s, i) => (!s || (i < (hf?.sections?.length ?? 0) && flows[i]) ? null : withBlankZones(zonesInPlay(s), docLook))), zoneXmlOf, margins, pageFormat, orientation,
    { header: docZones.header, footer: docZones.footer }, { header: headerDist, footer: footerDist }, docLook, tableMargins);
  const withPages = applyPagesBorder(withSections, decor.border, margins.mirrored === true);
  const withWatermark = applyFoldMarksOdf(applyMarksOdf(hoistPageFramesOdf(withPages), looks, hf?.sections?.length ? hf.sections : [(hf ?? {}) as HfSet]), foldMarks);
  const offZones = !zoneTextThrough && clearsZoneFrames(docJson, hf?.sections?.length ? hf.sections : [hf as Partial<HfSet> | undefined],
    { margins, format: pageFormat, orientation, rtl, header: headerDist, footer: footerDist }, styles);
  const withFonts = applyPictureBulletsOdf(applyEmbeddedFontsOdf(declareReferencedFonts(withWatermark, styles), fonts));
  return zipFinal(applyLineAtLeast(collapseTableBorders(fillScriptSlots(declareLoext(applyOdfVersion(applyDocProperties(applyPageNumberStart(applySpacingModel(withFonts, spacingModel, spacingAtPageStart, balanceSpaces, recordLock, rowHeights.some((r) => r?.includes('row-height=')), justifyShrink, justifyBeforeBreak, restriction, !!margins.gutterTop && !margins.mirrored, !outlineIsEmpty(styles?.outline), rulesOutside, notesSettings.endnote.runOn === true, zoneTextThrough, restartsAnySide, offZones), pageNumbering.start), props)))))));
}

// A pass that writes a loext: attribute (a character indent) or a drawooo: one (a shape's
// arcs and shading) leaves its declaration here. ooow: leads a value (a condition, a
// sequence's formula): undeclared, LibreOffice drops conditional text and hidden
// paragraphs on load (probed).
const EXTENSION_NS: Record<string, string> = {
  loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
  drawooo: 'http://openoffice.org/2010/draw',
  field: 'urn:openoffice:names:experimental:ooo-ms-interop:xmlns:field:1.0',
  ooow: 'http://openoffice.org/2004/writer',
  edentext: EDENTEXT_NS,
};
function declareLoext(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  for (const name of ['content.xml', 'styles.xml']) {
    let xml = files[name] && strFromU8(files[name]);
    if (!xml) continue;
    const before = xml;
    // A paragraph without the fill of its style: LibreOffice reads that off draw:fill alone.
    xml = xml.replace(/(<style:style\b[^>]*[^/]>)(<style:paragraph-properties\b[^>]*fo:background-color="transparent")/g, '$1<loext:graphic-properties draw:fill="none"/>$2');
    for (const [prefix, uri] of Object.entries(EXTENSION_NS)) {
      if (!new RegExp(`[\\s<"]${prefix}:`).test(xml) || xml.includes(`xmlns:${prefix}=`)) continue;
      xml = xml.replace(/<office:document-(?:content|styles)\b/, `$& xmlns:${prefix}="${uri}"`);
    }
    if (xml !== before) files[name] = strToU8(xml);
  }
  return rezipOdt(files);
}

// The package declares ODF 1.3 in every part — the version LibreOffice writes, and
// the first with style:header-first/-footer-first. odf-kit stamps a version of its own.
function applyOdfVersion(odtBytes: Uint8Array): Uint8Array {
  const files = unzipSync(odtBytes);
  for (const name of ['content.xml', 'styles.xml', 'meta.xml', 'settings.xml', 'META-INF/manifest.xml']) {
    const bytes = files[name];
    if (!bytes) continue;
    files[name] = strToU8(strFromU8(bytes).replace(/((?:office|manifest):version=")1\.\d(")/, '$11.3$2'));
  }
  return rezipOdt(files);
}

// The document's first page number. ODF has no document-level start: LibreOffice puts
// `style:page-number` on the first paragraph's own style (probed), beside the master page
// it names.
function applyPageNumberStart(odtBytes: Uint8Array, start: number): Uint8Array {
  if (start <= 1) return odtBytes;
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  if (!contentBytes) return odtBytes;
  const content = strFromU8(contentBytes);
  const body = /<office:text\b[^>]*>/.exec(content);
  if (!body) return odtBytes;
  // Past the tracked-changes registry, whose paragraphs are deleted text.
  const registryEnd = content.indexOf('</text:tracked-changes>', body.index);
  const from = registryEnd >= 0 ? registryEnd + '</text:tracked-changes>'.length : body.index + body[0].length;
  const first = /<text:(p|h)\b([^>]*)>/.exec(content.slice(from));
  if (!first) return odtBytes;
  const at = from + first.index;
  const srcM = /text:style-name="([^"]*)"/.exec(first[2]);
  const source = srcM ? srcM[1] : 'Standard';
  const name = 'PgNumStart';
  const def = findAutoStyle(content, source);
  const minted = def
    ? cloneStyleWithParaProps(def, name, `style:page-number="${start}"`)
    : `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${source}"><style:paragraph-properties style:page-number="${start}"/></style:style>`;
  const tag = srcM
    ? first[0].replace(/text:style-name="[^"]*"/, `text:style-name="${name}"`)
    : `<text:${first[1]} text:style-name="${name}"${first[2]}>`;
  files['content.xml'] = strToU8(
    injectAutomaticStyles(content.slice(0, at) + tag + content.slice(at + first[0].length), minted),
  );
  return rezipOdt(files);
}

// The descriptive metadata → meta.xml, which odf-kit already writes (generator +
// creation date). LibreOffice's File ▸ Properties and Word's File ▸ Info read it.
function applyDocProperties(odtBytes: Uint8Array, props: DocProperties): Uint8Array {
  const files = unzipSync(odtBytes);
  const metaBytes = files['meta.xml'];
  if (!metaBytes) return odtBytes;
  const el = (tag: string, value: string) => (value.trim() ? `<${tag}>${escapeXml(value.trim())}</${tag}>` : '');
  const author = props.author.trim();
  const fields = el('dc:title', props.title) + el('dc:subject', props.subject)
    + el('dc:description', props.description)
    + keywordList(props.keywords).map(k => `<meta:keyword>${escapeXml(k)}</meta:keyword>`).join('')
    + (author ? el('meta:initial-creator', author) + el('dc:creator', author) : '')
    + `<dc:date>${clockTime(new Date().toISOString())}</dc:date>` + customPropsOdf(props.custom);
  files['meta.xml'] = strToU8(strFromU8(metaBytes)
    .replace('<meta:generator>odf-kit</meta:generator>', `<meta:generator>${GENERATOR}</meta:generator>`)
    // LibreOffice reads and writes these times as the local clock.
    .replace(/(<meta:creation-date>)([^<]*)/, (_m, tag: string, time: string) => tag + clockTime(time))
    .replace('</office:meta>', `${fields}</office:meta>`));
  return rezipOdt(files);
}

// A document that takes the larger of two adjoining spacings needs LibreOffice's
// AddParaTableSpacing=false — its own default adds them, so without this the space
// between every pair of blocks would grow when the file is reopened. The same file
// carries whether a block opening a page keeps its space above, and whether every space is
// set at half the font size, and that a row height leaves out the cells' margins
// (tableRow.ts; LibreOffice's MinRowHeightInclBorder, whose ODF default counts them in).
// ContinuousEndnotes says where the endnotes stand (noteSettings.ts `runOn`): true below the
// text as in Word, false on a page of their own as in a new LibreOffice document.
// ApplyParagraphMarkFormatToEmptyLineAtEndOfParagraph sets a line holding only the paragraph
// mark (after a closing break) in the mark's marker style, as the editor draws it (probed).
// AddExternalLeading sets lines at the font's full line gap, as the editor and DOCX do:
// absent, LibreOffice falls back to its legacy default and sets each line 0.5pt (12pt) tighter.
// AddParaSpacingToTableCells and its line twin: absent, LibreOffice drops the space below a cell's
// last paragraph and what its line spacing adds to the last line, which the page keeps.
// PropLineSpacingShrinksFirstLine: absent, a spacing under 100% leaves each paragraph's first line full.
// UseFormerLineSpacing=false, LibreOffice's own for a new document: absent, its legacy
// proportional spacing puts a 150% line's extra above the text, where it merges with the
// space above instead of adding below, as the editor and DOCX do.
// Restrict Editing: LibreOffice's form protection and "open read-only" where it has one (it
// ignores items it does not know), and our own items for the mode and its password.
function restrictionItems(r: EditRestriction | null): string {
  if (!r) return '';
  const item = (name: string, type: string, value: string) => `<config:config-item config:name="${name}" config:type="${type}">${value}</config:config-item>`;
  return (r.mode === 'forms' ? item('ProtectForm', 'boolean', 'true') : '')
    + (r.mode === 'readOnly' ? item('LoadReadonly', 'boolean', 'true') : '')
    + item('EdentextEditRestriction', 'string', r.mode)
    + (r.key ? item('EdentextEditRestrictionKey', 'base64Binary', r.key) : '')
    + (r.word ? item('EdentextEditRestrictionWord', 'string', escapeXml(r.word)) : '');
}

// Whether an indented paragraph or a list item, wherever it stands, has tab stops. Without
// one the setting only moves the default grid, which the page counts from the indent too,
// so the file does not state it; a Word document's grid counts from the margin.
function stopsInIndent(value: unknown, sheet: StyleSheet, inList = false): boolean {
  if (Array.isArray(value)) return value.some((v) => stopsInIndent(v, sheet, inList));
  if (!value || typeof value !== 'object') return false;
  const node = value as TiptapNode;
  if (node.type === 'paragraph' || node.type === 'heading') {
    const attrs = node.attrs ?? {};
    const style = resolveStyle(sheet, String(attrs.styleName ?? (node.type === 'heading' ? `Heading ${attrs.level ?? 1}` : DEFAULT_STYLE))).para;
    if (parseTabStops(attrs.tabStops || style.tabStops).length
      && (inList || Number(attrs.indent ?? style.indent) || Number(attrs.indentChars))) return true;
  }
  return Object.values(value).some((v) => typeof v === 'object' && stopsInIndent(v, sheet, inList || node.type === 'listItem'));
}

function applySpacingModel(odtBytes: Uint8Array, model: SpacingModel, atPageStart: SpacingAtPageStart = true, balanceSpaces = false, lock: RecordLock | null = null, rowHeights = false, justifyShrink = false, justifyBeforeBreak = true, restriction: EditRestriction | null = null, gutterAtTop = false, chapters = false, rulesOutside = false, endnotesRunOn = false, zoneTextThrough = false, restartsAnySide = false, offZones = false): Uint8Array {
  const files = unzipSync(odtBytes);
  // LibreOffice's own form of it, which also reaches tabs: only where a page break asks for it.
  const sectionsOnly = atPageStart === 'sections' && ['content.xml', 'styles.xml'].some((f) => files[f] && strFromU8(files[f]).includes('fo:break-before="page"'));
  const item =
    '<config:config-item-set config:name="ooo:configuration-settings">' +
    '<config:config-item config:name="AddExternalLeading" config:type="boolean">true</config:config-item>' +
    (model === 'max' ? '<config:config-item config:name="AddParaTableSpacing" config:type="boolean">false</config:config-item>' : '') +
    (exportWordLayout ? '<config:config-item config:name="TabAtLeftIndentForParagraphsInList" config:type="boolean">true</config:config-item>' : '') +
    (exportTabsFromMargin ? '<config:config-item config:name="TabsRelativeToIndent" config:type="boolean">false</config:config-item>' : '') +
    (sectionsOnly ? '<config:config-item config:name="TabOverSpacing" config:type="boolean">true</config:config-item>' : '') +
    (atPageStart ? '' : '<config:config-item config:name="AddParaTableSpacingAtStart" config:type="boolean">false</config:config-item>') +
    `<config:config-item config:name="ContinuousEndnotes" config:type="boolean">${endnotesRunOn}</config:config-item>` +
    '<config:config-item config:name="ApplyParagraphMarkFormatToEmptyLineAtEndOfParagraph" config:type="boolean">true</config:config-item>' +
    '<config:config-item config:name="UseFormerLineSpacing" config:type="boolean">false</config:config-item>' +
    '<config:config-item config:name="AddParaSpacingToTableCells" config:type="boolean">true</config:config-item>' +
    '<config:config-item config:name="PropLineSpacingShrinksFirstLine" config:type="boolean">true</config:config-item>' +
    '<config:config-item config:name="AddParaLineSpacingToTableCells" config:type="boolean">true</config:config-item>' +
    (balanceSpaces ? '<config:config-item config:name="BalanceSpacesAndIdeographicSpaces" config:type="boolean">true</config:config-item>' : '') +
    (justifyBeforeBreak ? '' : '<config:config-item config:name="DoNotJustifyLinesWithManualBreak" config:type="boolean">true</config:config-item>') +
    (justifyShrink ? '<config:config-item config:name="JustifyLinesWithShrinking" config:type="boolean">true</config:config-item>' : '') +
    // A paragraph's side rules outside its indents, as LibreOffice reads a DOCX.
    (rulesOutside ? '<config:config-item config:name="InvertBorderSpacing" config:type="boolean">true</config:config-item>' : '') +
    // Off for the body's sake (zoneWrap.ts): our own item says the zones' text wraps all the same.
    (zoneTextThrough || offZones ? '<config:config-item config:name="UseFormerTextWrapping" config:type="boolean">false</config:config-item>' : '') +
    (offZones ? '<config:config-item config:name="EdentextZoneTextWraps" config:type="boolean">true</config:config-item>' : '') +
    (restartsAnySide ? '<config:config-item config:name="EdentextRestartsAnySide" config:type="boolean">true</config:config-item>' : '') +
    (rowHeights ? '<config:config-item config:name="MinRowHeightInclBorder" config:type="boolean">true</config:config-item>' : '') +
    // Absent, a chapter level no heading had yet shows 0 (5.0.1) instead of its start (probed).
    (chapters ? '<config:config-item config:name="UseOldNumbering" config:type="boolean">false</config:config-item>' : '') +
    // The gutter is then inside fo:margin-top, as the model keeps it (probed).
    (gutterAtTop ? '<config:config-item config:name="GutterAtTop" config:type="boolean">true</config:config-item>' : '') +
    (lock?.key ? `<config:config-item config:name="RedlineProtectionKey" config:type="base64Binary">${lock.key}</config:config-item>` : '') +
    (lock?.word ? `<config:config-item config:name="EdentextRecordLockWord" config:type="string">${escapeXml(lock.word)}</config:config-item>` : '') +
    restrictionItems(restriction) +
    '</config:config-item-set>';
  const existing = files['settings.xml'];
  if (existing) {
    files['settings.xml'] = strToU8(strFromU8(existing).replace('</office:settings>', `${item}</office:settings>`));
    return rezipOdt(files);
  }
  files['settings.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<office:document-settings xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"' +
    ' xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0" xmlns:ooo="http://openoffice.org/2004/office" office:version="1.3">' +
    `<office:settings>${item}</office:settings></office:document-settings>`,
  );
  const manifestBytes = files['META-INF/manifest.xml'];
  if (manifestBytes) {
    const entry = '<manifest:file-entry manifest:full-path="settings.xml" manifest:media-type="text/xml"/>';
    const manifest = strFromU8(manifestBytes);
    if (!manifest.includes('"settings.xml"')) {
      files['META-INF/manifest.xml'] = strToU8(manifest.replace('</manifest:manifest>', `${entry}</manifest:manifest>`));
    }
  }
  return rezipOdt(files);
}

// A zone's band of `minH` up to the body. LibreOffice lays a zone out from the band's
// body-facing edge, which keeps a header at its distance; a footer stands on its distance,
// as the editor draws it, only as a dynamic gap the size of the band (probed).
// A framed area (HfFrame) keeps its gap as the spacing LibreOffice puts outside it.
// `space`: the zone's space below its last paragraph (zoneSpaceCm), under a header the area's
// gap to the text, else a padding.
function hfBandProps(kind: 'header' | 'footer', minH: number, frame: HfFrame | null = null, space = 0): string {
  if (frame) {
    const b = frame.border;
    const p = frame.padding;
    const border = (side: keyof HfFrame['border']) => ` fo:border-${side}="${b[side] ?? 'none'}"`;
    const pad = (side: keyof HfFrame['padding']) => ` fo:padding-${side}="${Math.round((p[side] + (side === 'bottom' ? space : 0)) * 1000) / 1000}cm"`;
    return `<style:header-footer-properties fo:min-height="${minH}cm" fo:margin-${kind === 'header' ? 'bottom' : 'top'}="${Math.round(frame.gap * 1000) / 1000}cm"` +
      border('top') + border('right') + border('bottom') + border('left') +
      pad('top') + pad('right') + pad('bottom') + pad('left') + ` style:dynamic-spacing="${!!frame.dynamic}"` +
      (frame.background ? ` fo:background-color="${frame.background}"/>` : '/>');
  }
  return kind === 'header'
    ? `<style:header-footer-properties fo:min-height="${minH}cm" fo:margin-bottom="${space}cm" style:dynamic-spacing="false"/>`
    : `<style:header-footer-properties fo:min-height="${minH}cm" fo:margin-top="${minH}cm"${space ? ` fo:padding-bottom="${space}cm"` : ''} style:dynamic-spacing="true"/>`;
}

// The space (cm) below a zone's last paragraph, a list's last one too, which LibreOffice
// ignores there, so the zone's area holds it (hfBandProps).
function tailSpaceCm(doc: HfDoc): number {
  let last = doc?.content?.at(-1) as TiptapNode | undefined;
  while (last && REV_LIST_NODES.has(last.type)) last = last.content?.at(-1);
  if (last?.type !== 'paragraph' && last?.type !== 'heading') return 0;
  const style = last.attrs?.styleName ?? (last.type === 'heading' ? `Heading ${last.attrs?.level ?? 1}` : null);
  const pt = Number(last.attrs?.spaceAfter ?? (style ? resolveStyle(exportSheet, String(style)).para.spaceAfter : 0) ?? 0);
  return Math.round(Math.max(0, (pt * 2.54) / 72) * 1000) / 1000;
}

type ZoneSpace = Record<'header' | 'footer', number>;
const NO_ZONE_SPACE: ZoneSpace = { header: 0, footer: 0 };

// That space of a set's zones, or of its first page's own (`first`). One layout serves the
// running and the even zone, so the larger counts, as the body clears the larger zone; page
// one's where only that page has one.
function zoneSpaceCm(set: Partial<HfSet> | null | undefined, first = false): ZoneSpace {
  const of = (kind: 'header' | 'footer'): number => {
    const filled = (key: HfZoneKey) => (set?.[key] && !hfIsEmpty(set[key]) ? [tailSpaceCm(set[key])] : []);
    const own = set?.differentFirstPage ? filled(`${kind}First`) : [];
    const rest = [...filled(kind), ...(set?.differentOddEven ? filled(`${kind}Even`) : [])];
    return Math.max(0, ...(first && set?.differentFirstPage ? own : rest.length ? rest : own));
  };
  return { header: of('header'), footer: of('footer') };
}

// Whether a set's first page needs a layout of its own for the space below its zones.
function firstSpaceDiffers(set: Partial<HfSet> | null | undefined): boolean {
  if (!set?.differentFirstPage) return false;
  const [own, rest] = [zoneSpaceCm(set, true), zoneSpaceCm(set)];
  return (['header', 'footer'] as const).some((kind) => !hfIsEmpty(set[`${kind}First`] ?? null) && own[kind] !== rest[kind]);
}

// Whether a set's first page goes without a zone of a kind at all: it shows none, and its
// margin has no room for the 0.2cm a blank one's band takes at least.
function bareFirst(set: Partial<HfSet>, kind: 'header' | 'footer', margins: PageMargins, dist: number): boolean {
  if (!set.differentFirstPage || !hfIsEmpty(set[`${kind}First`] ?? null)) return false;
  const body = (set.marginsFirst ?? set.margins ?? margins)[kind === 'header' ? 'top' : 'bottom'];
  return body - ((set.distancesFirst ?? set.distances)?.[kind] ?? dist) < 0.2;
}

// Header/footer post-processing on styles.xml: section 1's zones replace the sentinel
// paragraphs odf-kit wrote (variants go in beside them), and the geometry is rewritten
// to ODF's own mapping (page margin = HF distance, min-height fills up to the body margin).
function applyHfPostProcess(odtBytes: Uint8Array, margins: PageMargins, zones: Record<HfZoneKey, string | null>, headerDist: number, footerDist: number, own: HfSet | undefined, space: ZoneSpace, spaceFirst: ZoneSpace | null): Uint8Array {
  const { frames = null, framesFirst = null, marginsFirst = null, distancesFirst = null } = own ?? {};
  if (!marginsFirst && !Object.values(zones).some((z) => z != null)) return odtBytes;
  const files = unzipSync(odtBytes);
  const stylesBytes = files['styles.xml'];
  if (!stylesBytes) return odtBytes;
  let styles = strFromU8(stylesBytes);

  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const band = (kind: 'header' | 'footer', bodyMarginCm: number, distCm: number) => {
    // min-height fills the gap between the edge→zone distance and the body margin,
    // so the body still starts at bodyMarginCm unless the zone reaches further.
    const minH = round3(Math.max(0.2, bodyMarginCm - distCm));
    styles = styles.replace(
      new RegExp(`<style:${kind}-style>[\\s\\S]*?</style:${kind}-style>`),
      `<style:${kind}-style>${hfBandProps(kind, minH, frames?.[kind] ?? null, space[kind])}</style:${kind}-style>`,
    );
  };
  if (zones.header != null) band('header', margins.top, headerDist);
  if (zones.footer != null) band('footer', margins.bottom, footerDist);
  for (const [kind, tag] of [['header', 'H'], ['footer', 'F']] as const) {
    const xml = zones[kind];
    if (xml != null) styles = styles.replace(new RegExp(`<text:p\\b[^>]*>(?:(?!</?text:p\\b)[\\s\\S])*?${HFZ}${tag}${HFZ}[\\s\\S]*?</text:p>`), () => xml);
  }
  // Different first page / odd-even: <style:{header,footer}-{first,left}> in the master
  // page (ODF 1.3; LibreOffice reads them), after the running zone of their kind.
  const injectVariant = (kind: 'header' | 'footer', suffix: 'first' | 'left', xml: string | null) => {
    if (xml == null) return;
    const zone = `<style:${kind}-${suffix}>${xml}</style:${kind}-${suffix}>`;
    const closeTag = `</style:${kind}>`;
    if (styles.includes(closeTag)) styles = styles.replace(closeTag, () => `${closeTag}${zone}`);
    else if (kind === 'header') styles = styles.replace(/(<style:master-page\b[^>]*>)/, (m) => `${m}${zone}`);
    else styles = styles.replace('</style:master-page>', () => `${zone}</style:master-page>`);
  };
  injectVariant('header', 'first', zones.headerFirst);
  injectVariant('header', 'left', zones.headerEven);
  injectVariant('footer', 'first', zones.footerFirst);
  injectVariant('footer', 'left', zones.footerEven);
  if (own && (framesFirst || spaceFirst || marginsFirst || distancesFirst)) {
    const setup = (kind: 'header' | 'footer') => {
      const edge = kind === 'header' ? 'top' : 'bottom', dist = kind === 'header' ? headerDist : footerDist;
      const body = (marginsFirst ?? margins)[edge], at = distancesFirst?.[kind] ?? dist, has = zones[kind] != null;
      const bare = !has || bareFirst(own, kind, margins, dist);
      return { by: (bare ? body : at) - (has ? dist : margins[edge]), minH: bare ? null : round3(Math.max(0.2, body - at)) };
    };
    const { left, right } = marginsFirst ?? margins;
    styles = splitFirstPageMaster(styles, {
      frames: framesFirst ?? frames, space: spaceFirst ?? (framesFirst ? zoneSpaceCm(own, true) : space),
      header: setup('header'), footer: setup('footer'), left: left - margins.left, right: right - margins.right,
    });
  }

  files['styles.xml'] = strToU8(styles);
  return rezipOdt(files);
}

// Page one framed or spaced otherwise than the rest, or alone with or without the border: the Standard master governs it alone, on a layout
// of its own, and hands over to a copy for the rest (LibreOffice's title-page idiom). Page
// one is a right page, so it shows its first-page zones, else the running ones.
// `by`, `left`, `right`: what its page margins have more (cm); `minH` null: it has no such zone.
type FirstPageLook = { frames: HfFrames | null; space: ZoneSpace; left: number; right: number } & Record<'header' | 'footer', { by: number; minH: number | null }>;
function splitFirstPageMaster(styles: string, look: FirstPageLook | null): string {
  const master = /<style:master-page style:name="Standard"[^>]*?(?:\/>|>[\s\S]*?<\/style:master-page>)/.exec(styles)?.[0];
  const layout = master && /style:page-layout-name="([^"]*)"/.exec(master)?.[1];
  const layoutXml = layout && new RegExp(`<style:page-layout\\b[^>]*style:name="${layout}"[\\s\\S]*?</style:page-layout>`).exec(styles)?.[0];
  if (!master || !layoutXml) return styles;
  const variant = (xml: string, kind: string, suffix: string) =>
    new RegExp(`<style:${kind}-${suffix}>[\\s\\S]*?</style:${kind}-${suffix}>`).exec(xml)?.[0] ?? null;
  const drop = (xml: string, suffix: string) => xml.replace(new RegExp(`<style:(header|footer)-${suffix}>[\\s\\S]*?</style:\\1-${suffix}>`, 'g'), '');
  const rest = drop(master, 'first').replace('style:name="Standard"', 'style:name="Standard_20_Rest" style:display-name="Standard Rest"');
  const own = { header: variant(master, 'header', 'first'), footer: variant(master, 'footer', 'first') };
  // A first page that shows the running zones shows the left ones where its number is even.
  let first = own.header || own.footer ? drop(master, 'left') : master;
  first = drop(first, 'first');
  for (const kind of ['header', 'footer'] as const) {
    const zone = own[kind];
    if (zone || look?.[kind].minH === null) first = first.replace(new RegExp(`<style:${kind}>[\\s\\S]*?</style:${kind}>`), () => (look?.[kind].minH === null ? '' : zone!.replace(/-first>/g, '>')));
  }
  first = first.replace(`style:page-layout-name="${layout}"`, `style:page-layout-name="${layout}First" style:next-style-name="Standard_20_Rest"`);
  const copy = layoutXml.replace(`style:name="${layout}"`, `style:name="${layout}First"`);
  const firstLayout = !look ? copy : copy.replace(
    /<style:(header|footer)-style>\s*<style:header-footer-properties\b([^>]*?)\/>\s*<\/style:\1-style>/g,
    (_m, kind: 'header' | 'footer') => {
      const { minH } = look[kind];
      return minH === null ? `<style:${kind}-style/>` : `<style:${kind}-style>${hfBandProps(kind, minH, look.frames?.[kind] ?? null, look.space[kind])}</style:${kind}-style>`;
    })
    .replace(/<style:page-layout-properties\b[^>]*/, (props) => props.replace(/fo:margin-(top|bottom|left|right)="([\d.]+)cm"/g, (_m, side: 'top' | 'bottom' | 'left' | 'right', v: string) => {
      const by = side === 'top' ? look.header.by : side === 'bottom' ? look.footer.by : look[side];
      return `fo:margin-${side}="${Math.max(0, Math.round((Number(v) + by) * 1000) / 1000)}cm"`;
    }));
  return styles.replace(layoutXml, () => layoutXml + firstLayout).replace(master, () => first + rest);
}

// A picture fill as ODF's named <draw:fill-image>, its file named by its content.
function odfFillImage(f: PictureFill): { name: string; path: string; type: string; bytes: Uint8Array; def: string } | null {
  const m = /^data:(image\/([a-z]+)(?:\+xml)?)(;base64)?,(.*)$/s.exec(f.url);
  if (!m) return null;
  const bytes = m[3] ? base64ToBytes(m[4]) : strToU8(decodeURIComponent(m[4]));
  let h = 5381;
  for (const b of bytes) h = ((h * 33) ^ b) >>> 0;
  const name = `Bitmap_${h.toString(36)}`, path = `Pictures/${name}.${m[2]}`;
  return { name, path, type: m[1], bytes, def: `<draw:fill-image draw:name="${name}" xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>` };
}

// A linear fill as ODF's two-colour <draw:gradient>, named by its content: first and last
// stops, the first one's offset the border, three mirrored stops an axial one (which starts
// in the middle); the angle runs counter-clockwise from top-to-bottom.
function odfGradientDef(g: FillGradient): { name: string; def: string } {
  const [s0, s1, sn] = [g.stops[0], g.stops[1], g.stops[g.stops.length - 1]];
  const axial = g.stops.length === 3 && s0.color.toUpperCase() === sn.color.toUpperCase() && Math.abs(s1.pos - 0.5) < 0.01 && Math.abs(s0.pos + sn.pos - 1) < 0.01;
  const [from, to] = axial ? [s1, s0] : [s0, sn];
  const attrs = `draw:style="${axial ? 'axial' : 'linear'}" draw:start-color="${normalizeColor(from.color)}" draw:end-color="${normalizeColor(to.color)}"`
    + ` draw:start-intensity="100%" draw:end-intensity="100%" draw:angle="${Math.round(foldAngle(180 - g.angle))}deg" draw:border="${Math.round(s0.pos * (axial ? 200 : 100))}%"`;
  let h = 5381;
  for (const c of attrs) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  const name = `Gradient_${h.toString(36)}`;
  return { name, def: `<draw:gradient draw:name="${name}" ${attrs}/>` };
}

// styles.xml needs draw/svg/xlink namespaces for an image frame; odf-kit may not declare
// all three (svg is used by page geometry, but draw/xlink can be absent).
function ensureDrawNamespaces(styles: string): string {
  const ns: [string, string][] = [
    ['draw', 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0'],
    ['svg', 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0'],
    ['xlink', 'http://www.w3.org/1999/xlink'],
  ];
  const missing = ns.filter(([p]) => !styles.includes(`xmlns:${p}=`)).map(([p, uri]) => `xmlns:${p}="${uri}"`);
  return missing.length ? styles.replace(/<office:document-styles\b/, `<office:document-styles ${missing.join(' ')}`) : styles;
}

// Cut each zone's blocks out of content.xml, between its HFZ marker paragraphs, and bring
// the automatic styles they use (renamed Hz*, clear of styles.xml's own names) and the
// namespaces they need over to styles.xml, where a master page keeps its zones. A zone
// may go into several master pages, so its xml:ids (and what continues them) are dropped.
function cutZones(odtBytes: Uint8Array, count: number): { bytes: Uint8Array; xml: string[] } {
  if (!count) return { bytes: odtBytes, xml: [] };
  const files = unzipSync(odtBytes);
  if (!files['content.xml'] || !files['styles.xml']) return { bytes: odtBytes, xml: [] };
  let content = strFromU8(files['content.xml']);
  let styles = strFromU8(files['styles.xml']);
  const markerAt = (tag: string) => {
    const at = content.indexOf(`${HFZ}${tag}${HFZ}`);
    if (at < 0) return null;
    return { start: content.lastIndexOf('<text:p', at), end: content.indexOf('</text:p>', at) + '</text:p>'.length };
  };
  const xml: string[] = [];
  for (let i = 0; i < count; i++) {
    const open = markerAt(`S${i}`);
    const close = markerAt(`E${i}`);
    if (!open || !close) { xml.push(''); continue; }
    const blocks = content.slice(open.end, close.start);
    content = content.slice(0, open.start) + content.slice(close.end);
    // A zone's changes are registered in the zone, as first child of its header or footer.
    // A struck box holds the changes in it, so a region may name further ones.
    const named = (x: string) => [...new Set([...x.matchAll(/<text:change(?:-start)? text:change-id="([^"]*)"/g)].map((m) => m[1]))];
    const take = (id: string): string[] => {
      const region = new RegExp(`<text:changed-region\\b[^>]*\\btext:id="${id}"[\\s\\S]*?</text:changed-region>`).exec(content)?.[0];
      if (region) content = content.replace(region, () => '');
      return region ? [region, ...named(region).flatMap(take)] : [];
    };
    const regions = named(blocks).flatMap(take).join('');
    xml.push((regions ? `<text:tracked-changes>${regions}</text:tracked-changes>` : '') + blocks.replace(/\s(?:xml:id|text:continue-list)="[^"]*"/g, ''));
  }
  content = content.split(HFZ).join('');

  // The automatic styles of content.xml by name, and those the zones reach, transitively.
  const autos = /<office:automatic-styles>([\s\S]*?)<\/office:automatic-styles>/.exec(content)?.[1] ?? '';
  const defs = new Map<string, string>();
  for (const m of autos.matchAll(/<([\w-]+:[\w-]+)\b[^>]*?\bstyle:name="([^"]*)"[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g)) defs.set(m[2], m[0]);
  const ref = /(\b[\w-]+:[\w-]*style-name)="([^"]*)"/g;
  const need = new Set<string>();
  const reach = (x: string): void => {
    for (const m of x.matchAll(ref)) {
      if (!defs.has(m[2]) || need.has(m[2])) continue;
      need.add(m[2]);
      reach(defs.get(m[2])!);
    }
  };
  xml.forEach(reach);
  const renamed = (x: string) => x.replace(ref, (m, attr: string, name: string) => (need.has(name) ? `${attr}="Hz${name}"` : m));
  const copied = [...need].map((name) => renamed(defs.get(name)!).replace(/\bstyle:name="[^"]*"/, `style:name="Hz${name}"`)).join('');
  const out = xml.map(renamed);

  // The namespaces the moved XML uses, declared as content.xml declares them.
  const contentRoot = /<office:document-content\b[^>]*>/.exec(content)?.[0] ?? '';
  const stylesRoot = /<office:document-styles\b[^>]*>/.exec(styles)?.[0] ?? '';
  const used = new Set([...(out.join('') + copied).matchAll(/<\/?([\w-]+):|\s([\w-]+):[\w-]+=/g)].map((m) => m[1] ?? m[2]));
  const decls = [...used]
    .filter((pfx) => pfx !== 'xml' && pfx !== 'xmlns' && !stylesRoot.includes(`xmlns:${pfx}=`))
    .map((pfx) => new RegExp(`\\sxmlns:${pfx}="[^"]*"`).exec(contentRoot)?.[0] ?? '')
    .join('');
  if (decls) styles = styles.replace(stylesRoot, stylesRoot.replace(/<office:document-styles\b/, (m) => `${m}${decls}`));
  styles = injectAutomaticStyles(styles, copied);

  files['content.xml'] = strToU8(content);
  files['styles.xml'] = strToU8(styles);
  return { bytes: rezipOdt(files), xml: out };
}

// A section's own master page: the Standard one cloned under its own name, carrying that
// section's zones. ODF has no per-section header/footer other than this.
// `part`: the whole section, the one right/left page it opens on, its first page of either
// side (a first-page layout of its own), or the pages after it.
function masterPageXml(name: string, layoutName: string, set: HfSet, zoneXmlOf: (doc: HfDoc, kind: 'header' | 'footer') => string, part: 'all' | 'right' | 'left' | 'first' | 'rest' = 'all', next?: string, bare: (kind: 'header' | 'footer') => boolean = () => false): string {
  // A variant and its running zone travel as a pair: ODF allows a first/left zone only
  // under a running one, and an absent left zone repeats the running one. Where either
  // is set both are written, the blank one as an empty paragraph, which blanks its side.
  const zone = (kind: 'header' | 'footer', suffix: 'first' | 'left' | null, doc: HfDoc, force = false): string => {
    if (!force && hfIsEmpty(doc)) return '';
    const tag = suffix ? `${kind}-${suffix}` : kind;
    return `<style:${tag}>${zoneXmlOf(doc, kind)}</style:${tag}>`;
  };
  const on = (flag: boolean, running: HfDoc, variant: HfDoc) => flag && (!hfIsEmpty(running) || !hfIsEmpty(variant));
  // The layout takes the band off the page margin for a section that has a zone of this
  // kind at all (layoutFor), so every master of it writes the running zone — blank where
  // its own page has none — or the body of that page sits in the reserved band.
  const has = {
    header: !!(set.header || set.headerFirst || set.headerEven),
    footer: !!(set.footer || set.footerFirst || set.footerEven),
  };
  let body: string;
  if (part === 'right' || part === 'left' || (part === 'first' && set.differentFirstPage)) {
    // The one page this master governs shows the first-page variant, else the running
    // zone — the left one on a left page.
    const one = (running: HfDoc, first: HfDoc, left: HfDoc): HfDoc =>
      set.differentFirstPage ? first : part === 'left' && set.differentOddEven ? left : running;
    body = zone('header', null, one(set.header, set.headerFirst, set.headerEven), has.header && !bare('header'))
      + zone('footer', null, one(set.footer, set.footerFirst, set.footerEven), has.footer && !bare('footer'));
  } else {
    const hFirst = part === 'all' && on(set.differentFirstPage, set.header, set.headerFirst);
    // Beside any running zone, blank or not: only a left zone says the switch is on.
    const hEven = set.differentOddEven && has.header;
    const fFirst = part === 'all' && on(set.differentFirstPage, set.footer, set.footerFirst);
    const fEven = set.differentOddEven && has.footer;
    // In the schema's order: the running zone, its left variant, then its first-page one.
    body = zone('header', null, set.header, has.header)
      + (hEven ? zone('header', 'left', set.headerEven, true) : '')
      + (hFirst ? zone('header', 'first', set.headerFirst, true) : '')
      + zone('footer', null, set.footer, has.footer)
      + (fEven ? zone('footer', 'left', set.footerEven, true) : '')
      + (fFirst ? zone('footer', 'first', set.footerFirst, true) : '');
  }
  return `<style:master-page style:name="${name}" style:page-layout-name="${layoutName}"${next ? ` style:next-style-name="${next}"` : ''}>${body}</style:master-page>`;
}

// A page border on a page layout's properties: the margins there give way to it and its
// padding, which ODF lays inside them, so the text stays put. `border` is what to add.
// One measured from the page's edge has that distance as margin and the rest as padding; a
// margin or zone nearer the edge than the border pushes it out, the text keeping its place.
function placePageBorder(props: string, border: PageBorder, mirrored: boolean): { props: string; border: string } {
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const byEdge = border.from === 'page', own = borderPaddings(border), lines = borderSides(border);
  const NAMES = ['top', 'right', 'bottom', 'left'];
  const width = (side: string) => ((lines[NAMES.indexOf(side)]?.widthPt ?? 0) * 2.54) / 72;
  const margin = (side: string) => Number(new RegExp(`fo:margin-${side}="([\\d.]+)cm"`).exec(props)?.[1] ?? 0);
  // LibreOffice swaps mirrored margins on left pages but not the paddings (probed), so
  // there both sides share the padding of the narrower one, and the smaller of two paddings.
  // A side without a line has none, unless mirrored: then it takes as much room as the other.
  const near = (side: string) => (mirrored && (side === 'left' || side === 'right') ? Math.min(margin('left'), margin('right')) : margin(side));
  const across = [1, 3].filter((i) => lines[i]);
  const padding = (side: string) => {
    const i = NAMES.indexOf(side), pair = mirrored && i % 2 === 1 && across.length > 0;
    if (!lines[i] && !pair) return 0;
    const gap = pair ? Math[byEdge ? 'max' : 'min'](...across.map((k) => own[k])) : own[i];
    if (byEdge) return Math.max(0, round3(near(side) - width(side) - gap));
    return gap + (pair ? Math.max(width('left'), width('right')) - width(side) : 0);
  };
  const lineOf = (s: BorderSide | null) => (s ? `${round3(s.widthPt)}pt ${s.line ?? 'solid'} ${s.color}` : 'none');
  const line = border.sides ? NAMES.map((side, i) => `fo:border-${side}="${lineOf(lines[i])}"`).join(' ') : `fo:border="${lineOf(border)}"`;
  return {
    props: props.replace(/fo:margin-(top|bottom|left|right)="([\d.]+)cm"/g, (_m, side: string, v: string) =>
      `fo:margin-${side}="${Math.max(0, round3(Number(v) - (padding(side) + width(side))))}cm"`),
    border: byEdge || border.paddings || border.sides
      ? `${line}${['top', 'bottom', 'left', 'right'].map((side) => ` fo:padding-${side}="${round3(padding(side))}cm"`).join('')}`
        + ` edentext:border-distance="${byEdge ? '' : 'text '}${(border.paddings || (border.sides && !byEdge) ? own : [own[0]]).map((v) => `${round3(v)}cm`).join(' ')}"`
      : `${line} fo:padding="${round3(own[0])}cm"`,
  };
}

// The first section's border on its first page alone, or on every page but that: the title
// page pair of masters, the border on the layout of one (a later section's: layoutFor).
function applyPagesBorder(odtBytes: Uint8Array, border: PageBorder | null, mirrored: boolean): Uint8Array {
  if (!border?.pages) return odtBytes;
  const files = unzipSync(odtBytes);
  if (!files['styles.xml']) return odtBytes;
  let styles = strFromU8(files['styles.xml']);
  const layoutOf = (master: string) => new RegExp(`<style:master-page style:name="${master}"[^>]*style:page-layout-name="([^"]*)"`).exec(styles)?.[1];
  if (!layoutOf('Standard_20_Rest')) styles = splitFirstPageMaster(styles, null);
  const layout = layoutOf(border.pages === 'first' ? 'Standard' : 'Standard_20_Rest');
  styles = styles.replace(new RegExp(`(<style:page-layout\\b[^>]*style:name="${layout}"[^>]*>\\s*)(<style:page-layout-properties [^>]*)`), (_m, open: string, props: string) => {
    const placed = placePageBorder(props, border, mirrored);
    return open + placed.props.replace('<style:page-layout-properties ', `$& ${placed.border} `.replace('  ', ' '));
  });
  files['styles.xml'] = strToU8(styles);
  return rezipOdt(files);
}

// The number a section's lines begin at, null where they count on. Every section opens a
// page here, so one numbered by page begins anew even where the document's setting counts on.
function lineStart(look: Look, index: number, sections: number, byPage: boolean): number | null {
  const { on, restart, start } = look.lineNumbering;
  if (!on) return null;
  if (index === 0) return start ?? (restart === 'section' && sections > 1 ? 1 : null);
  if (restart === 'continuous') return null;
  return start ?? (restart === 'section' || !byPage ? 1 : null);
}

// Line numbers in ODF are the document's, so a section without them switches them off on
// its paragraphs, and one that restarts names the number on its first paragraph.
// A block's direction is against the document's, so in a section running the other way one
// with none of its own names it.
// `looks`: one per section of the body; `shown`: the document-wide setting written.
function applySectionText(odtBytes: Uint8Array, looks: Look[], shown: LineNumbering, tables: (TableProps | null)[]): Uint8Array {
  const sections = looks.map((look, i) => ({
    all: (shown.on && !look.lineNumbering.on ? { 'text:number-lines': 'false' } : {}) as Record<string, string>,
    mode: look.rtl !== looks[0].rtl ? writingModeOf(looks[0].rtl ? 'rtl' : 'ltr') : null,
    start: lineStart(look, i, looks.length, shown.restart === 'page'),
  }));
  if (!sections.some((s) => s.start != null || s.mode || Object.keys(s.all).length)) return odtBytes;
  const files = unzipSync(odtBytes);
  let content = strFromU8(files['content.xml']);
  const at = content.indexOf('<office:body');
  if (at < 0) return odtBytes;
  const opens = new Map<string, number>(tables.flatMap((t, i) => (t?.sectionIndex != null ? [[`Table${i + 1}`, t.sectionIndex] as const] : [])));
  const minted = new Map<string, { name: string; xml: string }>();
  const styled = (source: string, props: Record<string, string>): string => {
    const key = `${source}|${JSON.stringify(props)}`;
    let hit = minted.get(key);
    if (!hit) {
      const name = `SP${minted.size + 1}`;
      const def = (source && findAutoStyle(content, source)?.replace(/style:name="[^"]*"/, `style:name="${name}"`))
        || `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${source || 'Standard'}"/>`;
      const { 'style:writing-mode': mode, ...rest } = props;
      const own = /style:writing-mode="(?:lr|rl)-tb"/.test(def);
      hit = { name, xml: upsertProps(def, 'paragraph', mode && !own ? props : rest) };
      minted.set(key, hit);
    }
    return hit.name;
  };
  let index = 0;
  let start = sections[0].start;
  // Lines in a table, a box or a note are not numbered: the section's first number goes past them.
  let inside = 0;
  const enter = (i: number) => { index = Math.min(i, sections.length - 1); start = sections[index].start; };
  const body = content.slice(at).replace(
    new RegExp(`<(/?)(?:table:table|draw:frame|draw:custom-shape|text:note|office:annotation|text:tracked-changes)(?=[\\s/>])[^>]*>|<text:(p|h)\\b([^>]*)>(?=${SEC}(\\d+)${SEC}|)`, 'g'),
    (m, close: string | undefined, tag: string | undefined, attrs = '', opened?: string) => {
      if (!tag) {
        const i = opens.get(/table:style-name="([^"]*)"/.exec(m)?.[1] ?? '');
        if (!close && i != null) enter(i);
        if (close) inside--;
        else if (!m.endsWith('/>')) inside++;
        return m;
      }
      if (opened) enter(Number(opened));
      const { all, mode } = sections[index];
      const props = { ...all, ...(mode ? { 'style:writing-mode': mode } : {}) };
      if (start != null && !inside) {
        Object.assign(props, { 'text:number-lines': 'true', 'text:line-number': String(start) });
        start = null;
      }
      if (!Object.keys(props).length) return m;
      const name = styled(/text:style-name="([^"]*)"/.exec(attrs)?.[1] ?? '', props);
      return `<text:${tag}${` text:style-name="${name}"`}${attrs.replace(/\s*text:style-name="[^"]*"/, '')}>`;
    },
  );
  content = injectAutomaticStyles(content.slice(0, at) + body, [...minted.values()].map((s) => s.xml).join(''));
  files['content.xml'] = strToU8(content);
  return rezipOdt(files);
}

// A section's set with the blank zones its page border wraps, which need a band of their own.
function withBlankZones(set: HfSet, docLook: Look): HfSet {
  const { border } = lookOf(set, docLook), blank: HfDoc = { type: 'doc', content: [{ type: 'paragraph' }] };
  return { ...set, ...(border?.blankHeader ? { header: set.header ?? blank } : {}), ...(border?.blankFooter ? { footer: set.footer ?? blank } : {}) };
}

// Point each SEC-marked block at its section's master page (ODF's only per-section
// header/footer), minting the master pages beside the Standard one odf-kit wrote.
// `docZones`/`dists` are the document's own running zones and edge→zone distances.
function applySectionMasterPages(odtBytes: Uint8Array, sets: (HfSet | null)[], zoneXmlOf: (doc: HfDoc, kind: 'header' | 'footer') => string, margins: PageMargins, format: PageFormat, orientation: Orientation, docZones: { header: boolean; footer: boolean }, dists: { header: number; footer: number }, docLook: Look, tables: (TableProps | null)[]): Uint8Array {
  const files = unzipSync(odtBytes);
  const contentBytes = files['content.xml'];
  const stylesBytes = files['styles.xml'];
  if (!contentBytes || !stylesBytes) return odtBytes;
  let content = strFromU8(contentBytes);
  if (!content.includes(SEC) && !tables.some(t => t?.sectionIndex != null)) return odtBytes;
  let styles = strFromU8(stylesBytes);

  const minted: string[] = [];
  const used = new Set<number>();
  let counter = 0;
  content = content.replace(
    new RegExp(`<text:(p|h)\\b([^>]*)>${SEC}(\\d+)${SEC}`, 'g'),
    (_m, tag: string, attrs: string, idx: string) => {
      const index = Number(idx);
      // A break with no page setup of its own encodes nothing: a master-page reference
      // would force a page break the editor does not make (ODF cannot switch masters
      // mid-page), and a dangling name is dropped by LibreOffice (probed).
      if (!sets[index]) return `<text:${tag}${attrs}>`;
      used.add(index);
      const sm = /text:style-name="([^"]*)"/.exec(attrs);
      const source = sm?.[1] ?? '';
      const def = source ? findAutoStyle(content, source) : null;
      const name = `MP${++counter}`;
      const master = ` style:master-page-name="Section${index + 1}"`;
      let style = def
        ? def.replace(/style:name="[^"]*"/, `style:name="${name}"`).replace(/(<style:style\b[^>]*?)(\/?>)/, `$1${master}$2`)
        : `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${source || 'Standard'}"${master}/>`;
      // A section restarting the numbering says so on this same paragraph — ODF has no
      // other place for it (applyPageNumberStart writes the document's own that way).
      const restart = sets[index]?.pageNumberStart;
      if (restart != null) style = upsertProps(style, 'paragraph', { 'style:page-number': String(restart) });
      minted.push(style);
      const rest = attrs.replace(/\s*text:style-name="[^"]*"/, '');
      return `<text:${tag}${rest} text:style-name="${name}">`;
    },
  );
  if (minted.length) {
    content = injectAutomaticStyles(content, minted.join(''));
  }
  // A section opening with a table: ODF's one place for the master page is the table's
  // own style, which tablePropsOf stamped with the section index (odf-kit names them
  // Table1, Table2, … in document order, the order the descriptors are in).
  tables.forEach((t, i) => {
    const index = t?.sectionIndex;
    if (index == null || !sets[index]) return;
    used.add(index);
    content = content.replace(
      new RegExp(`(<style:style\\b[^>]*style:name="Table${i + 1}")`),
      `$1 style:master-page-name="Section${index + 1}"`,
    );
  });

  // The page layout odf-kit gave the Standard master, shared by a section whose page setup
  // and zones are the document's; any other gets a clone built as applyHfPostProcess builds
  // it: a side with a zone has the distance as page margin and a band up to the body margin.
  // Where the first page has a setup of its own, the document's is on the master after it.
  const layout = (/<style:master-page style:name="Standard_20_Rest"[^>]*style:page-layout-name="([^"]*)"/.exec(styles)
    ?? /<style:master-page\b[^>]*style:page-layout-name="([^"]*)"/.exec(styles))?.[1] ?? 'pm1';
  const layoutXml = new RegExp(`<style:page-layout\\b[^>]*style:name="${layout}"[\\s\\S]*?</style:page-layout>`).exec(styles)?.[0] ?? null;
  const layouts: string[] = [];
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  // `first`: the layout of the section's first page, where that page has a setup of its own.
  const layoutFor = (index: number, set: HfSet, side: 'right' | 'left' | null, first = false): string => {
    const m = first ? set.marginsFirst ?? set.margins : set.margins;
    const distances = first ? set.distancesFirst ?? set.distances : set.distances;
    const frames = first ? set.framesFirst ?? set.frames : set.frames;
    const space = zoneSpaceCm(set, first);
    const paper = set.format || set.orientation ? pageDimsCm(set.format ?? format, set.orientation ?? orientation) : null;
    const numFormat = set.pageNumberFormat ?? null;
    const has = {
      header: !!(set.header || set.headerFirst || set.headerEven) && !(first && bareFirst(set, 'header', margins, dists.header)),
      footer: !!(set.footer || set.footerFirst || set.footerEven) && !(first && bareFirst(set, 'footer', margins, dists.footer)),
    };
    const { border: shown, rtl } = lookOf(index > 0 ? set : null, docLook);
    const border = borderOn(shown, !!side || first) ? shown : null;
    const own = index > 0 && (set.border != null || rtl !== docLook.rtl || !!shown?.pages);
    const sameZones = has.header === docZones.header && has.footer === docZones.footer && !distances && JSON.stringify(space) === JSON.stringify(zoneSpaceCm(sets[0]))
      && JSON.stringify(frames ?? null) === JSON.stringify(sets[0]?.frames ?? null);
    if ((!m && !paper && !numFormat && sameZones && !own && !side && !first) || !layoutXml) return layout;
    const body = m ?? margins;
    const band = (kind: 'header' | 'footer', edge: 'top' | 'bottom'): { margin: number; minH: number | null } => {
      if (!has[kind]) return { margin: body[edge], minH: null };
      // A section's own distance is written as it is: past the body margin, the body
      // starts below the band there, as the editor lays it out.
      const dist = distances?.[kind] ?? dists[kind];
      return { margin: dist, minH: Math.max(0.2, body[edge] - dist) };
    };
    const top = band('header', 'top');
    const bottom = band('footer', 'bottom');
    const bandXml = (kind: 'header' | 'footer', minH: number | null) => (minH == null
      ? `<style:${kind}-style/>`
      : `<style:${kind}-style>${hfBandProps(kind, round3(minH), frames?.[kind] ?? null, space[kind])}</style:${kind}-style>`);
    const name = `${layout}Sec${index + 1}${side ? side[0] : ''}${first ? 'f' : ''}`;
    // The usage is the section's own: mirrored or not, whatever the document's layout says.
    const usage = side ?? (body.mirrored ? 'mirrored' : null);
    let xml = layoutXml.replace(/\s*style:page-usage="[^"]*"/, '')
      .replace(`style:name="${layout}"`, `style:name="${name}"${usage ? ` style:page-usage="${usage}"` : ''}`)
      .replace(/<style:page-layout-properties\b[^>]*>/, (props) => {
        const cm = (v: number) => `${border ? Math.max(0, v) : Math.max(0, round3(v))}cm`;
        let p = props
          .replace(/fo:margin-top="[^"]*"/, `fo:margin-top="${cm(top.margin)}"`)
          .replace(/fo:margin-bottom="[^"]*"/, `fo:margin-bottom="${cm(bottom.margin)}"`)
          .replace(/fo:margin-left="[^"]*"/, `fo:margin-left="${cm(body.left)}"`)
          .replace(/fo:margin-right="[^"]*"/, `fo:margin-right="${cm(body.right)}"`)
          .replace(/\s*loext:margin-gutter="[^"]*"/, '');
        if (gutterOf(body) > 0) p = p.replace('<style:page-layout-properties ', `<style:page-layout-properties loext:margin-gutter="${round3(gutterOf(body))}cm" `);
        if (paper) {
          p = p
            .replace(/fo:page-width="[^"]*"/, `fo:page-width="${round3(paper.w)}cm"`)
            .replace(/fo:page-height="[^"]*"/, `fo:page-height="${round3(paper.h)}cm"`)
            .replace(/style:print-orientation="[^"]*"/, `style:print-orientation="${paper.w > paper.h ? 'landscape' : 'portrait'}"`);
        }
        const placed = border && placePageBorder(p, border, body.mirrored === true);
        if (placed) p = placed.props;
        if (own || border?.from || border?.sides) {
          const props = [placed?.border, rtl || docLook.rtl ? `style:writing-mode="${rtl ? 'rl-tb' : 'lr-tb'}"` : ''].filter(Boolean).join(' ');
          p = p.replace(/\s*(?:fo:(?:border|padding)(?:-\w+)?|edentext:border-distance|style:writing-mode)="[^"]*"/g, '');
          if (props) p = p.replace('<style:page-layout-properties ', `<style:page-layout-properties ${props} `);
        }
        // The page-number format rides the layout, which is where LibreOffice keeps it.
        if (numFormat) {
          p = p.replace(/ style:num-(?:format|letter-sync|prefix|suffix)="[^"]*"/g, '')
            .replace('<style:page-layout-properties', `$& ${odfPageNumAttrs(numFormat)}`);
        }
        return p;
      })
      .replace(/<style:header-style\b[^>]*?(?:\/>|>[\s\S]*?<\/style:header-style>)/, '')
      .replace(/<style:footer-style\b[^>]*?(?:\/>|>[\s\S]*?<\/style:footer-style>)/, '');
    xml = xml.replace('</style:page-layout>', `${bandXml('header', top.minH)}${bandXml('footer', bottom.minH)}</style:page-layout>`);
    layouts.push(xml);
    return name;
  };
  const pages: string[] = [];
  for (const index of [...used].sort((a, b) => a - b)) {
    const set = sets[index];
    if (!set) continue;
    const name = `Section${index + 1}`;
    // The side a section opens on (page one is a right page whatever it says): a master
    // for that page alone, handing over to one for the rest — every page of a right-only
    // master is a right page in LibreOffice, with a blank one between any two.
    const side = index > 0 && set.startsOn ? (set.startsOn === 'odd' ? 'right' : 'left') : null;
    // A first page with a setup of its own is a master of its own too (LibreOffice's title page).
    // So is one that alone shows the border, or alone does not.
    const first = !!(set.marginsFirst || set.distancesFirst || set.framesFirst || firstSpaceDiffers(set) || lookOf(set, docLook).border?.pages);
    if (side || first) {
      pages.push(masterPageXml(name, layoutFor(index, set, side, first), set, zoneXmlOf, side ?? 'first', `${name}c`,
        (kind) => first && bareFirst(set, kind, margins, dists[kind])));
      pages.push(masterPageXml(`${name}c`, layoutFor(index, set, null), set, zoneXmlOf, 'rest'));
    } else {
      pages.push(masterPageXml(name, layoutFor(index, set, null), set, zoneXmlOf));
    }
  }
  if (layouts.length) styles = styles.replace('</office:automatic-styles>', `${layouts.join('')}</office:automatic-styles>`);
  if (pages.length) styles = styles.replace('</office:master-styles>', () => `${pages.join('')}</office:master-styles>`);

  files['content.xml'] = strToU8(content);
  files['styles.xml'] = strToU8(styles);
  return rezipOdt(files);
}

