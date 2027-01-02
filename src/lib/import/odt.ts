// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { strFromU8 } from 'fflate';
import { MAX_COLUMN_COUNT } from '../editor/extensions/columns';
import { firstGapCm } from '../utils/columnWidths';
import { alignOf, dropHeight, keepAlign, keepColumnX, keepPageX, leadOrder, odfWord, xInColumn } from '../utils/frameAlign';
import { headerRowAttr } from '../utils/headerRows';
import { linkOfOdfHref, withLink } from '../utils/linkedSections';
import { FLOW_SECTION_NAME, firstBlockJson } from '../utils/sectionOpener';
import { markerFormatFromText, pruneImportedMarkers, type MarkerFormat } from '../editor/extensions/listMarker';
import { ownControlAttrs } from '../editor/extensions/contentControl';
import en from '../i18n/locales/en';
import { bidiControlsToAttrs } from '../utils/bidiEmbed';
import { symbolFontsToMarks } from '../utils/symbolFonts';
import { emptyMarkRun, marksBeyond, markSizeOf, ownMarkRun } from '../utils/markRun';
import { eastAsianFromOdf, type EastAsianProps } from '../utils/eastAsianLayout';
import { StyleResolver, zoneTail, type OdfColumns, NS, WATERMARK_NAME, lengthToPt, lengthToCm, fontSizeToPt, layerTextProps, collectProps, langTagsOfProps, type PropMap } from './styleResolver';
import { cjkDocFont, odfFromTag } from '../storage/documentLanguage';
import { ASIAN_SCRIPT_RE, COMPLEX_SCRIPT_RE, dominantScript } from '../utils/script';
import { GENERATOR, ODF_LOOK_ATTRS, normalizeColor, countSubListsOn, labelledItems } from '../export/odt';
import { AUTO_COLOR } from '../utils/color';
import { warpFromOdf, type TextWarp } from '../utils/textWarp';
import { CHAPTER_DISPLAYS, type ChapterDisplay } from '../utils/chapterField';
import { inHeadingFamily, isProductStyle } from '../styles/productStyles';
import { HEADING_STYLE_OVERRIDES, MAX_HEADING_LEVEL } from '../styles/headings';
import { isAllowedUri } from '@tiptap/extension-link';
import { linkedPictureOfOdf } from '../utils/linkedPicture';
import { builtinStyleSheet, DEFAULT_STYLE, HEADING_PARENT, lineMarkAttrs, lineValue, resolveStyle, screenFontName, styleLine, type ParaProps, type Style, type StyleLine, type StyleSheet, type TextProps } from '../styles/styleSheet';
import { chainLook, bulletLabel, DEFAULT_OUTLINE_LEVEL, joinOutline, MAX_FURTHER_LISTS, MAX_OUTLINE_LEVELS, numLevelFor, showsLabel, type OutlineLevel, type OutlineNumbering } from '../styles/outlineNumbering';
import { FILE_SPACING, settleListSpacing, type FileSpacing } from '../editor/listSpacing';
import { clampListLevels, LIST_LEVEL_STEP_CM, MAX_LIST_LEVELS, type ListLevelStyle, type ListStyle } from '../styles/listStyles';
import { HEADER_SHADE } from '../editor/extensions/tableHeaderRow';
import { asLevel, asPictureBorder, asPictureOpacity } from '../utils/pictureLook';
import { colorModeOf, cropOf, fitInlineImage, framePx, stackRank, wrapGap, wrapGapAttr, type Crop, type WrapGap } from '../editor/extensions/image';
import { odfChartData, odfChartDataUrl } from './chart';
import { cropKey, readOdtObject, type EmbeddedObject } from '../utils/embeddedObject';
import { formatTabStops, normalizeLeader } from '../editor/extensions/tabStops';
import { normalizeDropCap } from '../editor/extensions/dropCap';
import { isEmphasis, normalizeTextScale, type CapsMode, type Emphasis, type LineStyle, type Relief } from '../editor/extensions/textEffects';
import {
  TABLE_REGIONS, builtinTableStyles, parseTableLook, resolveTableCell, tableLookAttr,
  type TableLook, type TableRegion,
} from '../styles/tableStyles';
import { chainFormatFrom, chainLevels, chainOf, chainOfFormat, chainTopAttrs, ownChain, knownNumFormat, listStart, EMPTY_LABEL, NO_NUMBER, numberingLook, numAffixAttrs, odfFixedLabel, odfNumFormatOf, orderedTypeFromFormat, orderedTypeAttrAt, childCycle, ROOT_ORDERED_CYCLE, type OrderedCycle, type OrderedListType } from '../utils/orderedListTypes';
import { bulletCharAttr, bulletCharFromOdf } from '../utils/bulletListTypes';
import { pictureBulletAttr, type PictureBullet } from '../utils/pictureBullet';
import { docxPicture, matchFormat, toDateValue, type Token } from '../utils/dateTime';
import { holdsNoText,
  shapeFromOdfType, drawnAsKind, dashFromName, foldAngle, type FillGradient, type ShapeShadow, type StrokeDash, lineKindFor, pathHeadsFor, parseSvgPath, parseOdfPoints, fitPath, isOpenOutline, type ShapeKind,
} from '../utils/shapes';
import { resolveGeometry, type ResolvedGeometry } from '../utils/enhancedGeometry';
import { isPresetName, presetAdjust } from '../utils/shapePresets';
import type { DrawingMlPreset } from '../utils/shapes';
import { imageDataUrl, imageSizeCm, keptPictureOf, placeholderImage, SPACER_IMAGE, unzipArchive, type ConvertedImages } from './imageFormats';
import { dissolveGroup, groupJson, memberJson, turnedBox, unionOf } from '../utils/frameGroups';
import { boundedInt, cellSpan, IMPORT_LIMITS, parseImportXml } from './importLimits';
import { astToLatex } from '../math/latex';
import { parseMathml } from '../math/mathml';
import { formulaTextMode, readFormulaFonts } from '../math/formulaFonts';
import { PX_PER_CM, cmToPx, type PageMargins } from '../storage/pageMargins';
import type { Orientation } from '../storage/pageOrientation';
import type { RecordLock } from '../storage/trackChanges.svelte';
import type { EditRestriction, RestrictionMode } from '../storage/editRestriction.svelte';
import type { SpacingAtPageStart, SpacingModel } from '../storage/spacingModel';
import { pageDimsCm, type PageFormat } from '../storage/pageFormat';
import { addLinkDetails } from '../utils/linkDetails';
import { withLevelCentred, withLevelTab } from '../utils/docxLevel';
import { isWordAttrs } from '../storage/docxProtection';
import { codeForTag, LANG_ATTRS, NO_LANGUAGE, type DocumentLanguage } from '../storage/documentLanguage';
import { hfIsEmpty, wrapBlankZones, type HfDistances, type HfDoc, type HfFrame, type HfFrames, type HfSet, type HfZoneKey } from '../storage/headerFooter';
import { NOTE_FONT_SIZE_PT, NOTE_INDENT_CM, type NoteKind, type NoteNumFormat, type NoteSettings } from '../storage/noteSettings';
import { acrossPage, labelled, noteParagraphs, type NotePara } from './noteLists';
import { noteIndentPair, noteParaAttrs } from '../utils/noteParagraph';
import { docInfoOfOdf } from '../editor/extensions/docInfoField';
import { conditionOfOdf, joinConditionalTexts } from '../editor/extensions/userFields';
import { textOfOdf } from '../utils/fieldCondition';
import { EMPTY_DOC_PROPERTIES, customPropFromOdf, withCustom, withVariables, type DocProperties } from '../storage/docProperties';
import { mergeFieldOfOdf } from '../editor/extensions/mergeField';
import { clampPageStart, type PageNumbering, type PageNumFormat } from '../storage/pageNumbering';
import { asPageFieldFormat } from '../utils/pageFieldFormat';
import { newCommentId } from '../editor/extensions/comment';
import { seqCategoryFromName, seqOwnName } from '../editor/extensions/caption';
import { isCrossRefFormat } from '../editor/extensions/crossReference';
import { levelLooks, ownLevelTabs, rowFormatOf, rowsDir, rowTabs, type IndexKind, type RowLook, type TocEntry } from '../editor/extensions/tableOfContents';
import { tocMarkCode, tocMarkOf } from '../editor/extensions/tocEntryField';
import { carriedSwitches, keptSwitches } from './docxTocField';
import { cleanIndexEntry, EDENTEXT_NS, pagePrint, parseIndexPages } from '../editor/extensions/indexEntry';
import { readFormerCell, UNFORMATTED_MARKS, type BlockFormat, type FormerCell, type RevFormat, type RevMark } from '../editor/extensions/trackChanges';
import { isBibType } from '../editor/extensions/bibliographyEntry';
import { citationStyleFromTemplate } from '../utils/citationStyle';
import { pictureMarkScale, readMark, type MarkSet, type PageDecor, type PageMark } from '../storage/pageDecor';
import { readMarks, withDocumentMarks } from '../storage/pageMarks';
import { FOLD_MARK_NAME } from '../storage/foldMarks';
import { DEFAULT_LINE_NUMBERING, normalizeLineNumbering, type LineNumbering } from '../storage/lineNumbering';
import { ownLook, type Look } from '../storage/sectionLook';
import type { LineGrid } from '../storage/lineGrid';
import type { EmbeddedFont } from '../fonts/embeddedFonts';
import { cellPaddingAttr, DEFAULT_CELL_PADDING, parseCellPadding, type CellPadding } from '../editor/extensions/tableCellPadding';
import { DEFAULT_BORDER_WIDTH_PT, borderLineOf, borderValue, packPads, parseBorderAttr, RULE_SIDES, type RuleSide } from '../editor/extensions/tableCellBorders';
import { drawingOfContour, drawingOfEffects, drawingOfPicture, keyDrawings, mergeDrawings, withGrowingBody, type DocxDrawing } from '../utils/docxDrawing';
import { fromWriterFormula, writerSigns } from '../utils/tableFormula';
import { cellFormatFromSpec, type CellFormat, type FormatKind } from '../utils/cellFormat';
import { TEXTBOX_PADDING_CM, bandStrokeCm, boxTextWidthCm, insideStroke } from '../editor/extensions/textBox';
import { atLeastValue } from '../utils/lineSpacing';

// Warnings are the English catalog text; localizeImportMessage maps them at display time.
const WARN = en.importWarn;

// .odt → TipTap JSON, inverting export/odt.ts. Editor-expressible content becomes its
// native node/mark/attr; values matching the editor's defaults are suppressed so round
// trips don't accrete explicit attrs. Unsupported content degrades gracefully (reported).

type Mark = { type: string; attrs?: Record<string, unknown> };
type Node = {
  /** The blocks a paragraph became at its struck paragraph marks (`blocksOf`). */
  parts?: Node[];
  /** The list levels such a block stood below the outermost before it, with those lists, or above the first. */
  shift?: number;
  /** Such a block goes on in the item of the one before. */
  further?: boolean;
  /** The first item of the list it goes back into is the rest of its own. */
  rest?: boolean;
  /** No block: where the list before ends and another starts. */
  listEnd?: boolean;
  lists?: Node[];
  type: string;
  attrs?: Record<string, unknown>;
  content?: Node[];
  marks?: Mark[];
  text?: string;
};

export interface OdtImportResult {
  content: Node; // { type: 'doc', … }
  margins: PageMargins | null;
  orientation: Orientation | null;
  format: PageFormat | null;
  // A right-to-left page (ODF style:writing-mode="rl-tb", Word w:bidi): the columns
  // fill from the right and the body's base direction is RTL.
  rtl: boolean;
  // Page background, page border and watermark (storage/pageDecor.ts).
  decor: PageDecor;
  lineNumbering: LineNumbering;
  lineGrid: LineGrid;
  // Every space at half the font size (settings.xml BalanceSpacesAndIdeographicSpaces).
  balanceSpaces: boolean;
  // Justified lines may shrink their spaces (settings.xml JustifyLinesWithShrinking;
  // a DOCX in compatibilityMode 15).
  justifyShrink: boolean;
  // A justified line ending in a manual break is justified too (settings.xml
  // DoNotJustifyLinesWithManualBreak, Word's w:doNotExpandShiftReturn, read the other way).
  justifyBeforeBreak: boolean;
  // Side rules stand outside the text's indent (DOCX, RTF; storage/rulesOutside.ts).
  rulesOutside?: boolean;
  // A zone's text runs through the frames in it (settings.xml UseFormerTextWrapping off).
  zoneTextThrough?: boolean;
  // A section counting anew opens on any sheet (DOCX, RTF; storage/restartsAnySide.ts).
  restartsAnySide?: boolean;
  // A DOCX's w:compat switches the editor does not model, for the next DOCX save.
  docxCompat?: string[];
  // A DOCX's w:documentProtection the editor does not enforce, its attributes, for the next DOCX save.
  docxProtection?: string | null;
  // Fold + punch marks in the left margin (the export's named header lines).
  foldMarks: boolean;
  // Automatic hyphenation (ODF fo:hyphenate on the base style, Word w:autoHyphenation).
  hyphenate: boolean;
  // Whether the document records revisions (ODF text:track-changes, Word w:trackRevisions).
  recordChanges: boolean;
  // What guards that against being turned off (settings.xml RedlineProtectionKey, Word w:documentProtection).
  recordLock: RecordLock | null;
  // What the document lets a reader change (Restrict Editing; ODF settings.xml, DOCX w:documentProtection).
  editRestriction?: EditRestriction | null;
  // How the page-number field counts (ODF style:num-format + style:page-number, Word w:pgNumType).
  pageNumbering: PageNumbering;
  // The grid every tab past the last custom stop falls on; the format's own fallback
  // when the file declares none.
  tabIntervalCm: number;
  // How the space between two blocks is measured; 'max' only where the file says so
  // (settings.xml AddParaTableSpacing=false, what LibreOffice writes for a Word import).
  spacingModel: SpacingModel;
  spacingAtPageStart: SpacingAtPageStart;
  // Zone docs in the zoneExtensions schema; null = no zone.
  header: HfDoc;
  footer: HfDoc;
  // First-page variants (Word "Different First Page" / ODF header-first). null when
  // the file has no first-page override; only used when differentFirstPage is set.
  headerFirst: HfDoc;
  footerFirst: HfDoc;
  differentFirstPage: boolean;
  // Even-page variants (Word "Different Odd & Even Pages" / ODF header-left). null when
  // the file has no even-page override; only used when differentOddEven is set.
  headerEven: HfDoc;
  footerEven: HfDoc;
  differentOddEven: boolean;
  // One set per section, in body order — [0] repeats the fields above (the app's own
  // editable zones); the rest belong to blocks after a `sectionBreak`.
  hfSections: HfSet[];
  // Edge→zone distance (cm): header from top, footer from bottom. null = no zone.
  headerDistanceCm: number | null;
  footerDistanceCm: number | null;
  // Document spell-check language; NO_LANGUAGE when the file's language has no
  // bundled dictionary; null when the file declares none.
  language: DocumentLanguage | null;
  // The tag of the default language in the other slot (western or asian), null where none.
  languageOther?: string | null;
  // The main one's tag as the file names it (exportLanguageOf).
  languageTag?: string | null;
  // Fonts embedded in the package, to register via FontFace so they render.
  fonts: EmbeddedFont[];
  // The document's named paragraph styles: the file's own (only those it uses, plus
  // their parent chains) merged over the editor's built-ins.
  styles: StyleSheet;
  // How its footnotes and endnotes are numbered and separated.
  notes: NoteSettings;
  // Title/subject/author/keywords (ODF meta.xml, DOCX docProps/core.xml).
  props: DocProperties;
  warnings: string[];
}

// Where a block sits: only 'body' takes page breaks/columns/TOCs, and a 'list'
// paragraph's indent lives in the list style rather than its own margin.
type BlockKind = 'body' | 'list' | 'cell' | 'zone';

// `files` is the full unzipped archive so image converters can read Pictures/ binaries;
// imageCache dedupes repeated hrefs into one data-URI.
type Ctx = {
  resolver: StyleResolver;
  // The chapter numbering, for the headings that stand outside it.
  outline?: OutlineNumbering | null;
  // The level each style's headings count on in a list of their own.
  numberedStyles: Map<string, number>;
  // The last list of each look in the cells of the table being read (cellListsBefore).
  cellLists?: Map<string, Node>;
  // The list level a paragraph of it is read in: its style and where its text stands.
  listText?: { style: string | null; cm: number | null };
  // A line holding only the paragraph mark takes its marker style (odfMarkerStyles).
  markerStyles?: boolean;
  // A cell in the header-row shade, which renders its text bold though the file's runs
  // are not: a run that is not bold itself says so (fontWeight normal).
  shadeBold?: boolean;
  // ODF style name → display name, and the names blocks actually reference: the
  // document's style registry is built from these (only used styles are kept).
  styleNames: Map<string, string>;
  usedStyles: Set<string>;
  // A heading was measured against the editor's own level style, not one of the file.
  plainHeading?: boolean;
  charStyleNames: Map<string, string>;
  usedCharStyles: Set<string>;
  // Named list styles (Listenformatvorlagen) lists reference, by ODF name.
  usedListStyles: Set<string>;
  // Last number of each top-level ordered list, keyed `style:<name>` and `id:<xml:id>`, so
  // text:continue-numbering / text:continue-list carry the count into a later list.
  listEnds: Map<string, number>;
  /** The first level's start of each named list style met, by its name in the editor. */
  styleStarts: Map<string, number>;
  warnings: Set<string>;
  // text:ref-name of every sequence a text:sequence-ref in this file points at. The
  // editor addresses a caption through a bookmark, so those numbers get one.
  seqRefNames: Set<string>;
  // The variable declarations of content.xml by `kind:name` (fieldDecls), which a field
  // kept as a foreignField carries along.
  fieldDecls: Map<string, string>;
  // The user fields of content.xml (text:user-field-decl), name → value.
  userVars: Map<string, string>;
  /** The "database.table" names of the file's merge fields. */
  mergeTables: Set<string>;
  files: Record<string, Uint8Array>;
  imageCache: Map<string, string>;
  convertedImages: ConvertedImages;
  // Text width (cm) of the section being walked; a table's margins are relative to it.
  // `docContentWidthCm` is the first section's, where the export keeps an index's stop.
  contentWidthCm: number;
  docContentWidthCm: number;
  // Text width (cm) of the cell being converted: what a table nested in it measures against.
  cellWidthCm?: number;
  // The direction of the table being converted, which one nested in it runs in too.
  tableRtl?: boolean;
  // The columns of the section being walked: a table there fills one column.
  sectionCols?: OdfColumns | null;
  // The section's left page margin: a frame placed against the page is kept against the
  // text column, as the DOCX importer keeps it.
  leftMarginCm: number;
  mirrored?: boolean; // the section's margins mirror on even pages
  // Page and body-text height (cm): what a frame centred on either sits in.
  pageHeightCm: number;
  textHeightCm: number;
  // Where a right-to-left paragraph's frame counts a page-relative x from.
  rightMarginCm: number;
  // The document's direction, its first section's: a block running the same way is not
  // formatted, so only one that differs carries a `dir` attr, whatever its section's.
  pageRtl: boolean;
  // settings.xml MinRowHeightInclBorder: a row height leaves the margins and a minimum
  // row's top border out, the editor's model; without it the height includes them.
  rowHeightInclBorder: boolean;
  // settings.xml SurroundTextWrapSmall: optimal wrap needs only 300 twips beside a frame.
  wrapSmall: boolean;
  // Master pages the body switches to, in order — one section each past the first.
  masterPages: string[];
  leadingMaster: string; // the master the document opens on: naming it first switches nothing
  // The page number each of those sections restarts at, in the same order (null = it
  // counts on). ODF writes it on the paragraph that switches master page.
  masterPageStarts: (number | null)[];
  // The block each of them opens with.
  sectionOpeners: Element[];
  // The <text:section> margins each of them lies in, and whether it goes on on the page
  // before it; then the ones around the block being read, and those its section has.
  sectionFlows: { flow: Flow; continuous: boolean }[];
  flow: Flow;
  openFlow: Flow;
  // Body blocks walked so far: only the document's first has nothing above it to break
  // from when a style names a master page.
  bodyBlocks: number;
  // Bookmark ranges open at this point of the walk, outermost first; a range may end in
  // a later paragraph than it started in, so the set outlives one convertInline call.
  /** Bookmarks whose range is open, by name; `true` once a run has carried it. */
  openBookmarks: Map<string, boolean>;
  /** Bookmarks with no range of their own, waiting for the next run to carry them. */
  pointBookmarks: Set<string>;
  // Ranged comments currently open, by their office:name — same shape as openBookmarks.
  openComments: Map<string, Record<string, unknown>>;
  // The answers in each comment's thread, by the office:name they point at. Collected
  // up front: LibreOffice writes an answer before the comment it belongs to.
  commentReplies: Map<string, { author: string; date: string; text: string }[]>;
  // Recorded revisions: the <text:tracked-changes> registry by change id, and the
  // insertions whose <text:change-start> has been seen but not their end.
  revisions: Map<string, OdfRevision>;
  openInsertions: Map<string, Record<string, unknown>>;
  // Likewise the format changes, whose regions state no old values.
  openFormats: Map<string, Record<string, unknown>>;
  // Of a block with a former format: the run's properties over the former style, and what that gives.
  former?: { props: PropMap; defaults: BlockDefaults } | null;
  // Footnotes/endnotes in anchor order: the file stores each note's text at its anchor,
  // the editor keeps them in one section at the document end (notes.ts).
  // One entry per note; each paragraph of it becomes a `note` block of that id.
  notes: { id: string; kind: NoteKind; label: string | null; text: string; paragraphs: { content: Node[]; styleName: string | null; attrs?: Record<string, unknown> }[] }[];
  // Set when a header carries the export's named fold-mark lines (storage/foldMarks.ts).
  foldMarks: boolean;
  // Converting a header/footer zone: page fields, no notes or comments.
  zone?: boolean;
};

// Read a Pictures/ entry into a base64 data-URI; null when it's missing or in a format
// the browser can't display (the caller distinguishes the two for its warning).
// Word's picture watermark as LibreOffice keeps it: a picture frame named
// WordPictureWatermark in a master page's header (the DOCX export's form, and LibreOffice's
// conversion of Word's). The `watermark` colour mode is a washout.
const PICTURE_MARK_NAME = 'WordPictureWatermark';
function pictureMarkFrame(e: Element): boolean {
  return e.localName === 'frame' && !!e.getAttributeNS(NS.draw, 'name')?.startsWith(PICTURE_MARK_NAME);
}
// A master page's watermarks, each in the header (or footer) zone of its kind of page.
function masterMarks(name: string | null, resolver: StyleResolver, ctx: Ctx): MarkSet {
  const hf = resolver.masterPageHF(name);
  const at = (...zones: (Element | null)[]) => zones.reduce<PageMark | null>((m, z) => m ?? (z && (pictureMark(z, resolver, ctx) ?? readMark({ watermark: resolver.watermark(z) }))), null);
  return readMarks({
    default: at(hf.header, hf.footer),
    ...(hf.headerFirst || hf.footerFirst || hf.firstPageOnly ? { first: at(hf.headerFirst, hf.footerFirst) } : {}),
    // An absent left variant repeats the running zone.
    ...(hf.headerLeft || hf.footerLeft ? { even: at(hf.headerLeft ?? hf.header, hf.footerLeft ?? hf.footer) } : {}),
  });
}
function pictureMark(zone: Element, resolver: StyleResolver, ctx: Ctx): PageMark | null {
  for (const frame of Array.from(zone.getElementsByTagNameNS(NS.draw, 'frame')).filter(pictureMarkFrame)) {
    const href = frame.getElementsByTagNameNS(NS.draw, 'image')[0]?.getAttributeNS(NS.xlink, 'href')?.replace(/^\.\//, '');
    const widthPt = lengthToPt(frame?.getAttributeNS(NS.svg, 'width')) ?? 0, heightPt = lengthToPt(frame?.getAttributeNS(NS.svg, 'height')) ?? 0;
    // A metafile shows decoded, or as a placeholder, and keeps its own bytes for the save.
    const drawn = href ? loadImageDataUrl(href, ctx) : null;
    const original = href ? keptPictureOf(ctx.files[href], href, !!drawn) : null;
    const src = drawn || (original && placeholderImage('Image', widthPt / 0.75, heightPt / 0.75));
    if (!src) continue;
    const mode = resolver.graphicProps(frame.getAttributeNS(NS.draw, 'style-name'))['draw:color-mode'];
    const cm = href && ctx.files[href] ? imageSizeCm(ctx.files[href]) : null;
    const size = pictureMarkScale({ w: widthPt, h: heightPt }, cm && { w: (cm.w * 72) / 2.54, h: (cm.h * 72) / 2.54 }, resolver.textAreasPt());
    return readMark({ picture: { src, original, washout: mode === 'watermark', ...size } });
  }
  return null;
}

function loadImageDataUrl(href: string, ctx: Ctx): string | null {
  const cached = ctx.imageCache.get(href);
  if (cached) return cached;
  // A format the browser can't render may have been pre-decoded to PNG by the async pass.
  const converted = ctx.convertedImages.get(href);
  if (converted) { ctx.imageCache.set(href, converted); return converted; }
  const bytes = ctx.files[href];
  if (!bytes) return null;
  const url = imageDataUrl(bytes, href);
  if (!url) return null;
  ctx.imageCache.set(href, url);
  return url;
}

// ODF style:wrap names the side TEXT flows on (inverse of the image side); pick a
// side from horizontal-pos when the value doesn't name one (parallel/dynamic/…).
function wrapModeFromOdf(wrapVal: string | undefined, hpos: string | undefined): 'left' | 'right' | 'topBottom' | 'through' {
  // run-through is the text running over or under the frame (style:run-through picks
  // which), so it reserves nothing — ODF's `none` is the one that means above-and-below.
  if (wrapVal === 'run-through') return 'through';
  if (wrapVal === 'none') return 'topBottom';
  if (wrapVal === 'left') return 'right'; // text on left ⇒ image on the right
  if (wrapVal === 'right') return 'left'; // text on right ⇒ image on the left
  return hpos && /right/.test(hpos) ? 'right' : 'left';
}

// Whether the paragraph a frame is anchored in runs right to left.
function anchorRtl(el: Element, resolver: StyleResolver | undefined): boolean {
  let p = el.parentElement;
  while (p && !(p.namespaceURI === NS.text && (p.localName === 'p' || p.localName === 'h'))) p = p.parentElement;
  return !!p && !!resolver && resolver.paraRtl(resolver.blockParaProps(p.getAttributeNS(NS.text, 'style-name')));
}

// draw:transform rotate() is CCW radians; the editor stores CW degrees.
function frameRotationDeg(el: Element): number {
  const transform = el.getAttributeNS(NS.draw, 'transform');
  const rot = transform && /rotate\s*\(\s*(-?[\d.eE+]+)\s*\)/.exec(transform);
  if (!rot) return 0;
  return ((Math.round((-parseFloat(rot[1]) * 180) / Math.PI) % 360) + 360) % 360;
}

// Where an as-char frame sits against the line: `baseline`/`char` measure from the text
// baseline, `text`/`line` from the character area, and `from-top` puts the frame's top
// svg:y below the baseline whatever the relation says (all probed against LibreOffice).
function applyInlineVAlign(el: Element, attrs: Record<string, unknown>, gp: PropMap): void {
  const pos = gp['style:vertical-pos'];
  const rel = gp['style:vertical-rel'];
  const area = rel === 'text' || rel === 'line';
  if (pos === 'from-top') {
    const y = lengthToCm(el.getAttributeNS(NS.svg, 'y'));
    if (y == null) return;
    // `from-top` with no relation and y 0 is how LibreOffice re-spells a frame that
    // declared no vertical alignment at all — the default, not an offset (probed).
    if (rel === undefined && y === 0) return;
    attrs.vAlign = 'offset';
    attrs.wrapOffsetY = Math.round(y * 1000) / 1000;
  } else if (pos === 'middle') attrs.vAlign = area ? 'text-middle' : 'middle';
  else if (pos === 'bottom') attrs.vAlign = area ? 'text-bottom' : 'below';
  else if (pos === 'top' && area) attrs.vAlign = 'text-top';
}

// The words the file aligns the frame by, for a save that leaves it there (frameAlign.ts).
function keepWords(gp: PropMap, attrs: Record<string, unknown>, ctx: Ctx): void {
  if (!attrs.wrap || attrs.wrap === 'inline' || attrs.anchorPage || attrs.wrapFromCarrier || ctx.cellWidthCm != null) return;
  keepAlign(attrs, { h: odfWord('h', gp['style:horizontal-pos'], gp['style:horizontal-rel']), v: odfWord('v', gp['style:vertical-pos'], gp['style:vertical-rel']) }, 'left', severalColumns(ctx) && xInColumn(attrs) ? 'column' : 'margin');
}
// Outside of columns, in a zone and in a cell a frame's column is the text area.
const columnCm = (textCm: number, cols: OdfColumns): number => (textCm - cols.gapCm * (cols.count - 1)) / cols.count;
const severalColumns = (ctx: { sectionCols?: { count: number } | null; zone?: boolean; cellWidthCm?: number }): boolean =>
  (ctx.sectionCols?.count ?? 1) > 1 && !ctx.zone && ctx.cellWidthCm == null;

// A <draw:frame> whose text box is one table: the editor's floating table.
function holdsOnlyTable(frame: Element): boolean {
  const box = Array.from(frame.children).find((c) => c.localName === 'text-box');
  return box?.children.length === 1 && box.children[0].namespaceURI === NS.table;
}

// The height a frame's place is counted with; a growing one may give its text box's least only.
const frameHeightCm = (frame: Element): number | null => lengthToCm(frame.getAttributeNS(NS.svg, 'height'))
  ?? lengthToCm(Array.from(frame.children).find((c) => c.localName === 'text-box')?.getAttributeNS(NS.fo, 'min-height') ?? null);

// A box is a block of its own, so a figure frame's centring — which its as-char anchor
// would otherwise give it — rides the box. Never at a side float (horizontal-pos is the
// float's side there); the image band-pairing left/right mapping is not a box's either.
function boxWrapAlign(gp: PropMap, attrs: Record<string, unknown>, ctx: Ctx): void {
  delete attrs.wrapAlign;
  const hpos = gp['style:horizontal-pos'];
  if ((hpos === 'center' || hpos === 'right') && attrs.wrapOffset == null
      && attrs.wrap !== 'left' && attrs.wrap !== 'right') attrs.wrapAlign = hpos;
  keepWords(gp, attrs, ctx);
}

// Vertical text in any box shape: the style's writing mode, ODF's top-to-bottom modes
// and LibreOffice's own tb-rl90 (down) and bt-lr (up). A text frame carries it in the
// graphic properties, a drawing shape in its style's paragraph properties.
function boxTextFlow(el: Element, ctx: Ctx, attrs: Record<string, unknown>): void {
  const name = el.getAttributeNS(NS.draw, 'style-name');
  const gp = ctx.resolver.graphicProps(name);
  const pp = ctx.resolver.graphicParaProps(name);
  const mode = gp['loext:writing-mode'] ?? gp['style:writing-mode'] ?? pp['loext:writing-mode'] ?? pp['style:writing-mode'];
  if (mode === 'tb-rl' || mode === 'tb-lr' || mode === 'tb' || mode === 'tb-rl90') attrs.textVertical = true;
  else if (mode === 'bt-lr') attrs.textVertical = 'up';
  // Where the text sits in a box taller than it is; 'justify' spreads it, top-anchored.
  const anchor = gp['draw:textarea-vertical-align'];
  if (anchor === 'middle' || anchor === 'bottom') attrs.textVAlign = anchor;
}

// Nothing floats a run-through picture to a side, so its alignment in the column
// becomes the x that alignment gives, as the DOCX leg does for wrapNone.
function pictureAlignX(frame: Element, attrs: Record<string, unknown>, gp: PropMap, ctx: Ctx): void {
  const several = severalColumns(ctx), column = several && !gp['style:horizontal-rel']?.startsWith('page');
  throughAlignX(frame, attrs, gp, column ? columnCm(ctx.contentWidthCm, ctx.sectionCols!) : ctx.contentWidthCm);
  if (several && gp['style:horizontal-rel'] !== 'char') keepColumnX(attrs, column);
  keepWords(gp, attrs, ctx);
}
function throughAlignX(frame: Element, attrs: Record<string, unknown>, gp: PropMap, contentCm: number): void {
  const hpos = gp['style:horizontal-pos'], rel = gp['style:horizontal-rel'];
  const w = lengthToCm(frame.getAttributeNS(NS.svg, 'width'));
  if (attrs.wrap !== 'through' || attrs.wrapOffset != null || w == null || !contentCm) return;
  if (rel && rel !== 'paragraph' && rel !== 'paragraph-content' && rel !== 'page-content') return;
  const x = hpos === 'right' ? contentCm - w : hpos === 'center' ? (contentCm - w) / 2 : null;
  if (x != null) attrs.wrapOffset = Math.round(x * 100) / 100;
}

// LibreOffice's optimal wrap (`dynamic`) gives the text the roomier side, and none where
// that side, less the frame's margins, is under 2cm (probed: 1.95cm stands alone, 2.05cm
// wraps) — 300 twips in a document that sets SurroundTextWrapSmall (probed at 1.86cm).
const DYNAMIC_WRAP_MIN_CM = 2;
const DYNAMIC_WRAP_SMALL_CM = 300 * 2.54 / 1440;
function dynamicWrapRoom(el: Element, gp: PropMap, contentCm: number, small = false): boolean {
  const w = lengthToCm(el.getAttributeNS(NS.svg, 'width'));
  const hpos = gp['style:horizontal-pos'], rel = gp['style:horizontal-rel'];
  if (w == null || !contentCm || (rel && rel !== 'paragraph' && rel !== 'paragraph-content' && rel !== 'page-content')) return true;
  const margin = (side: string) => lengthToCm(gp[`fo:margin-${side}`] ?? gp['fo:margin']) ?? 0;
  // An aligned frame stands off the edge by its margin there.
  const x = hpos === 'center' ? (contentCm - w) / 2 : hpos === 'right' ? contentCm - w - margin('right')
    : hpos === 'from-left' ? lengthToCm(el.getAttributeNS(NS.svg, 'x')) ?? 0 : !hpos || hpos === 'left' ? margin('left') : null;
  if (x == null) return true;
  return Math.max(x - margin('left'), contentCm - x - w - margin('right')) >= (small ? DYNAMIC_WRAP_SMALL_CM : DYNAMIC_WRAP_MIN_CM);
}

// In the line every frame's margins widen and heighten its place there, its bottom margin
// edge on the baseline: picture, formula, box and shape alike (probed).
function asCharGap(gp: PropMap): WrapGap | null {
  const at = (side: string) => lengthToCm(gp[`fo:margin-${side}`] ?? gp['fo:margin']) ?? 0;
  return wrapGapAttr(wrapGap({ top: at('top'), right: at('right'), bottom: at('bottom'), left: at('left') }));
}

function applyFrameRotationAndWrap(el: Element, attrs: Record<string, unknown>, gp: PropMap, contentCm = 0, leftMarginCm = 0, heights?: { pageHeightCm: number; textHeightCm: number; cellWidthCm?: number; zone?: boolean; mirrored?: boolean; wrapSmall?: boolean; rightMarginCm?: number; resolver?: StyleResolver; sectionCols?: OdfColumns | null }): void {
  const deg = frameRotationDeg(el);
  if (deg) attrs.rotation = deg;
  const anchor = el.getAttributeNS(NS.text, 'anchor-type');
  if (anchor === 'as-char') {
    applyInlineVAlign(el, attrs, gp);
    const gap = asCharGap(gp);
    if (gap) attrs.wrapDist = gap;
    return;
  }
  const wrapVal = gp['style:wrap'];
  if (anchor || wrapVal) {
    attrs.wrap = wrapModeFromOdf(wrapVal, gp['style:horizontal-pos']);
    if (wrapVal === 'dynamic' && !dynamicWrapRoom(el, gp, contentCm, heights?.wrapSmall)) attrs.wrap = 'topBottom';
    // Room only that setting grants: the side by name, as a saved file has no such setting.
    const sides = wrapVal === 'parallel' ? 'both' : wrapVal === 'biggest' ? 'largest' : wrapVal === 'dynamic' && dynamicWrapRoom(el, gp, contentCm) ? 'dynamic' : null;
    if (sides && attrs.wrap !== 'topBottom') attrs.wrapSide = sides;
  }
  if (gp['style:wrap-contour'] === 'true' && (attrs.wrap === 'left' || attrs.wrap === 'right')) {
    attrs.docxDrawing = drawingOfContour(el, gp['style:wrap-contour-mode'] === 'full', attrs.wrap, attrs.wrapSide);
  }
  // "background" sits behind the text, "foreground" in front (frameGraphicProps).
  if (attrs.wrap === 'through' && gp['style:run-through'] === 'foreground') attrs.inFront = true;
  const rank = stackRank(el, NS.draw, 'z-index');
  if (rank) attrs.zIndex = rank;
  // Beside a side float only the text's side of the gap is drawn — the other one is the
  // frame's own offset; above and below count for every mode that wraps.
  if (attrs.wrap === 'left' || attrs.wrap === 'right' || attrs.wrap === 'topBottom') {
    const at = (side: string) => lengthToCm(gp[`fo:margin-${side}`] ?? gp['fo:margin']) ?? 0;
    const text = attrs.wrap === 'right' ? 'left' : attrs.wrap === 'left' ? 'right' : null;
    const gap = wrapGapAttr(wrapGap({ top: at('top'), bottom: at('bottom'), left: text === 'left' ? at('left') : 0, right: text === 'right' ? at('right') : 0 }));
    // Only a side gap stays the plain number it always was.
    if (gap) attrs.wrapDist = gap.top || gap.bottom ? gap : gap.left || gap.right;
  }
  // A frame placed by coordinate (style:horizontal-pos="from-left") keeps its x in the
  // column; the wrap mode alone would snap it to a side. An x the file measures from the
  // page edge (or the start margin, which begins there) counts from the column here too.
  const hpos = gp['style:horizontal-pos'];
  const hrel = gp['style:horizontal-rel'];
  const pageX = hrel === 'page' || hrel === 'page-start-margin' ? leftMarginCm : 0;
  // Set against the page's left edge is x 0 there: a cover picture filling the sheet.
  const rawX = hpos === 'from-left' ? placedAt(el, 'x')
    : hpos === 'left' && pageX ? 0 : null;
  let x = rawX == null ? null : rawX - pageX;
  // In a section of several columns the paragraph's area is one column.
  const inColumn = !!heights && severalColumns(heights) && (!hrel || /^(paragraph|frame)/.test(hrel));
  const areaCm = inColumn ? columnCm(contentCm, heights!.sectionCols!) : contentCm;
  // In a right-to-left paragraph LibreOffice counts that x from the right edge (probed);
  // the editor keeps it from the left, as DOCX does.
  if (x != null && hpos === 'from-left' && hrel !== 'char' && hrel !== 'page-start-margin' && anchorRtl(el, heights?.resolver)) {
    const w = lengthToCm(el.getAttributeNS(NS.svg, 'width')) ?? 0;
    x = areaCm - (hrel === 'page' ? rawX! - (heights?.rightMarginCm ?? 0) : rawX!) - w;
  }
  // Aligned to the page or a margin strip it stands at the x that gives in any mode; a float
  // has no middle either, so one centred keeps its x.
  const width = lengthToCm(el.getAttributeNS(NS.svg, 'width'));
  const share = ({ left: 0, center: 0.5, right: 1 } as Record<string, number>)[hpos ?? ''];
  const inCell = heights?.cellWidthCm != null, end = contentCm + (heights?.rightMarginCm ?? 0);
  const band = inCell ? undefined : ({ page: [-leftMarginCm, end], 'page-start-margin': [-leftMarginCm, 0], 'page-end-margin': [contentCm, end] } as Record<string, number[]>)[hrel ?? ''];
  const floats = attrs.wrap === 'left' || attrs.wrap === 'right';
  if (x == null && share != null && width != null && contentCm > 0 && (band || (floats && share === 0.5))) {
    const [from, to] = band ?? [0, areaCm];
    x = from + (to - from - width) * share;
  }
  if (x != null && attrs.wrap) attrs.wrapOffset = Math.round(x * 100) / 100;
  // Counted from the sheet, it stays so where the text edge differs between its pages.
  if (hpos === 'from-left' && hrel === 'page' && x === rawX! - pageX && attrs.wrap && !inCell && (heights?.zone || heights?.mirrored)) keepPageX(attrs, 'page', rawX!);
  if (heights && severalColumns(heights) && hrel !== 'char' && anchor !== 'page') keepColumnX(attrs, inColumn);
  // Where the file names no side (parallel/dynamic), the text takes whichever side of
  // the frame has room: a frame set past the middle of the column is a float on the
  // right, not one on the left pushed there — which the browser drops below instead.
  if (x != null && contentCm > 0 && (attrs.wrap === 'left' || attrs.wrap === 'right')
      && wrapVal !== 'left' && wrapVal !== 'right') {
    const w = lengthToCm(el.getAttributeNS(NS.svg, 'width')) ?? 0;
    attrs.wrap = x > contentCm - (x + w) ? 'right' : 'left';
  }
  // Set against one end of its band rather than filling it (Word's positionH align).
  if (attrs.wrap === 'topBottom' && !band && (hpos === 'left' || hpos === 'right')) attrs.wrapAlign = hpos;
  // Likewise down the page — against the anchor paragraph, or against the top of the
  // page it lands on (`page`, which is how LibreOffice writes a Word cover block; the
  // node view resolves the page, so the frame stays in the flow it is anchored in).
  // `page-content` counts from where the page's body text begins, below its header.
  const rel = gp['style:vertical-rel'];
  const fromPage = rel === 'page';
  const fromBody = rel === 'page-content';
  const vpos = gp['style:vertical-pos'];
  // Centred or set to the bottom of the page or its body: the top that puts it there.
  const room = heights && (fromPage ? heights.pageHeightCm : heights.textHeightCm)
    - (frameHeightCm(el) ?? 0);
  // A floating table's height is its text's: it keeps the word, and the editor its place by it.
  const word = (fromPage || fromBody) && !inCell && !heights?.zone && /^(left|right|topBottom)$/.test(String(attrs.wrap)) && holdsOnlyTable(el)
    ? odfWord('v', vpos === 'top' ? undefined : vpos, rel) : null;
  if (word) attrs[fromPage ? 'wrapFromPage' : 'wrapFromBody'] = true;
  // A side or band frame set to the top of its paragraph stands its own top margin below it (probed).
  const gapTop = vpos === 'top' && /^(left|right|topBottom)$/.test(String(attrs.wrap)) && (!rel || rel.startsWith('paragraph'))
    ? lengthToCm(gp['fo:margin-top'] ?? gp['fo:margin']) ?? null : null;
  if (rel === 'paragraph-content') fromContentTop.add(attrs);
  if (rel === 'line' || rel === 'char') fromLine.add(attrs);
  const y = word ? null : vpos === 'from-top' && (!rel || rel.startsWith('paragraph') || rel === 'line' || fromPage || fromBody)
    ? placedAt(el, 'y') : vpos === 'top' && (fromPage || fromBody) ? 0 : gapTop
      ?? (room != null && (fromPage || fromBody) && (vpos === 'middle' || vpos === 'bottom') ? (vpos === 'middle' ? room / 2 : room) : null);
  // Run-through from the anchor character and its line: it counts from the in-line frame
  // after it, LibreOffice's line y upwards (probed), as the export writes an in-line group's member.
  const carried = attrs.wrap === 'through' && hrel === 'char' && rel === 'line' && x != null && y != null;
  if (carried) attrs.wrapFromCarrier = true;
  if (y != null && attrs.wrap && (fromPage || fromBody || carried || y !== 0)) {
    attrs.wrapOffsetY = Math.round((carried ? 0 - y : y) * 100) / 100 + 0;
    if (fromPage) attrs.wrapFromPage = true;
    if (fromBody) attrs.wrapFromBody = true;
  }
  // A page-anchored frame is out of the text flow, placed from its page's corner: the
  // cover graphic or watermark of a title page. Its offsets are that corner's, not the
  // column's, so they replace whatever the wrap rules above read.
  if (anchor === 'page') {
    const page = Number(el.getAttributeNS(NS.text, 'anchor-page-number'));
    attrs.anchorPage = Number.isInteger(page) && page > 0 ? page : 1;
    attrs.wrapOffset = Math.max(0, placedAt(el, 'x') ?? 0);
    attrs.wrapOffsetY = Math.max(0, placedAt(el, 'y') ?? 0);
    // "background" (LibreOffice's default for a new one) sits behind text; a cover
    // page's own graphic instead declares "foreground" to sit in front of everything.
    if (gp['style:run-through'] === 'foreground') attrs.inFront = true;
  }
}

// A paragraph mark that declares nothing keeps the style's font, but the runs may all
// agree on another one — then that is the paragraph's font, strut included. Without it
// the taller style strut governs every line and the block renders too high. A field
// outside the runs keeps the style's font (`natural`) as a mark of its own, which
// raises only its line, as in both word processors.
export const FONTLESS_INLINE = new Set(['hardBreak', 'image', 'textBox', 'formula', 'indexEntry']);
type InlineJson = { type: string; marks?: { type: string; attrs?: Record<string, unknown> }[] };

// The font keys a run's character style states (keyed by its charStyle mark): such a run
// shows the style's, so no block default is written onto it.
type FontKey = 'fontSize' | 'fontFamily' | 'fontFamilyAsian';
export const charStyleFonts = new WeakMap<object, Partial<Record<FontKey, boolean>>>();
export const styleSets = (n: InlineJson, key: FontKey): boolean => !!n.marks?.some((m) => charStyleFonts.get(m)?.[key]);

// Whether a run has a say in its block's strut: text, and a field as it draws text. A note's
// anchor wears its note class's look (`strutOf`, blockFontSize.ts, counts the same).
export const setsStrut = (n: { type: string }): boolean => !FONTLESS_INLINE.has(n.type) && n.type !== 'noteRef' && n.type !== 'hiddenParagraph';

export function applyUniformRunFont(attrs: Record<string, unknown>, content: InlineJson[], natural: { fontSize?: string | null; fontFamily?: string | null } = {}): void {
  let family: string | null | undefined;
  let size: string | null | undefined;
  let runs = 0;
  const fields: InlineJson[] = [];
  for (const n of content) {
    if (FONTLESS_INLINE.has(n.type)) continue;
    if (n.type !== 'text') { fields.push(n); continue; }
    const ts = (n.marks ?? []).find((m) => m.type === 'textStyle')?.attrs ?? {};
    const f = (ts.fontFamily as string) ?? null;
    const s = (ts.fontSize as string) ?? null;
    if (runs && f !== family) family = undefined;
    if (runs && s !== size) size = undefined;
    if (!runs) { family = f; size = s; }
    runs++;
  }
  if (!runs) return;
  // A field of another size has its say in the strut, which a hoist would overrule.
  if (fields.some((f) => setsStrut(f) && ((f.marks?.find((m) => m.type === 'textStyle')?.attrs?.fontSize as string) ?? natural.fontSize ?? null) !== size)) size = undefined;
  const hoist: Record<string, string> = {};
  if (attrs.fontFamily == null && family) hoist.fontFamily = family;
  if (attrs.fontSize == null && size) hoist.fontSize = size;
  for (const [k, v] of Object.entries(hoist)) {
    const keep = natural[k as keyof typeof natural];
    // A field that cannot keep the style's font would change its look: no hoist then.
    if (fields.length && !keep) continue;
    attrs[k] = v;
    for (const f of fields) {
      const ts = (f.marks ??= []).find((m) => m.type === 'textStyle');
      if (ts?.attrs?.[k] != null || styleSets(f, k as FontKey)) continue;
      if (ts) ts.attrs = { ...ts.attrs, [k]: keep };
      else f.marks.push({ type: 'textStyle', attrs: { [k]: keep } });
    }
  }
}

// Text runs and fields in several sizes: both word processors set a line by its own runs, so the
// block's strut is the smallest (`natural` for a run without one). Every run and field then
// states its size, unless block and run sit at `base` (the style's): one form however read.
export function smallestRunStrut(content: InlineJson[], natural: string, base = natural): string | undefined {
  const same = (a: string, b: string) => Math.abs(parseFloat(a) - parseFloat(b)) <= 0.05;
  const sizeOf = (n: InlineJson) => (n.marks ?? []).find((m) => m.type === 'textStyle')?.attrs?.fontSize as string | undefined;
  const sizes = content.some((n) => n.type === 'text') ? content.filter(setsStrut).map((n) => sizeOf(n) ?? natural) : [];
  if (sizes.every((s) => same(s, sizes[0]))) return undefined;
  const least = sizes.reduce((a, b) => (parseFloat(b) < parseFloat(a) ? b : a));
  for (const n of content) {
    if (FONTLESS_INLINE.has(n.type) || styleSets(n, 'fontSize')) continue;
    const size = sizeOf(n) ?? natural;
    const ts = n.marks?.find((m) => m.type === 'textStyle');
    if (!same(least, base) || !same(size, base)) {
      if (ts) ts.attrs = { ...ts.attrs, fontSize: size };
      else (n.marks ??= []).push({ type: 'textStyle', attrs: { fontSize: size } });
    } else if (ts?.attrs?.fontSize != null) {
      const { fontSize: _, ...rest } = ts.attrs;
      if (Object.keys(rest).length) ts.attrs = rest;
      else if (!(n.marks = n.marks!.filter((m) => m !== ts)).length) delete n.marks;
    }
  }
  return least;
}

// Frames whose file counts their vertical offset from the anchor's text, not its top.
const fromContentTop = new WeakSet<object>();
// Frames placed from their anchor's line: where the anchor stands in the text matters.
export const fromLine = new WeakSet<object>();
// A box read from an ODF text frame, whose border lies inside it: its band is not moved.
const textFrame = new WeakSet<object>();

// A side or band frame counts from its paragraph's top wherever its anchor stands, the editor
// sets a float no higher than its anchor's line or an earlier float: they lead in an order that
// keeps each at its offset (leadOrder), as after an edit (leadBandsPlugin). `spaceCm`: the space above the text.
export function sinkOffsetFrames(content: { type: string; text?: string; attrs?: Record<string, unknown> }[], spaceCm = 0): void {
  const band = (n: { type: string; attrs?: Record<string, unknown> }) =>
    (n.type === 'image' || n.type === 'textBox') && n.attrs?.wrap === 'topBottom';
  if (spaceCm > 0) for (const n of content) {
    const side = (n.type === 'image' || n.type === 'textBox') && /^(left|right)$/.test(String(n.attrs?.wrap)) && typeof n.attrs!.wrapOffsetY === 'number';
    if ((band(n) || side) && fromContentTop.has(n.attrs!)) n.attrs!.wrapOffsetY = Math.round(((n.attrs!.wrapOffsetY as number ?? 0) + spaceCm) * 100) / 100;
  }
  // A stroked band stands its stroke's outer half below where the file sets it (bandStrokeCm);
  // an import leaves the schema's black stroke out.
  for (const n of content) if (n.type === 'textBox' && typeof n.attrs?.wrapOffsetY === 'number' && !textFrame.has(n.attrs)) {
    const half = bandStrokeCm({ strokeColor: '#000000', ...n.attrs });
    if (half) n.attrs.wrapOffsetY = Math.round((n.attrs.wrapOffsetY - half) * 100) / 100 + 0;
  }
  const placed = (n: { type: string; attrs?: Record<string, unknown> }) => (n.type === 'image' || n.type === 'textBox')
    && !n.attrs!.wrapFromPage && !n.attrs!.wrapFromBody && typeof n.attrs!.anchorPage !== 'number' && (band(n) || !fromLine.has(n.attrs!));
  const kind = (n: { type: string; attrs?: Record<string, unknown> }) => (!placed(n) ? 2 : n.attrs!.wrap === 'left' || n.attrs!.wrap === 'right' ? 0 : band(n) ? 1 : 2);
  // One above the paragraph's top is drawn at that top (sinkFrame), so those keep the file's order.
  const lead = leadOrder(content.filter((n) => kind(n) < 2));
  if (lead.length) content.splice(0, content.length, ...lead, ...content.filter((n) => kind(n) > 1));
  // Each states its place, its paragraph's top too, unless the file's words do: one without an
  // offset is the editor's own, which a save sets where it is drawn (withFloatOffsets, image.ts).
  content.forEach((n, i) => {
    if (kind(n) > 1 || (alignOf('v', n.attrs) && (i || !spaceCm || band(n)))) return;
    n.attrs!.wrapOffsetY ??= fromContentTop.has(n.attrs!) ? Math.round(spaceCm * 100) / 100 : 0;
  });
}

// Two top-and-bottom pictures set against opposite ends of nearby paragraphs share one
// band and sit side by side, as they do in LibreOffice and Word. Only such a pair keeps
// its wrapAlign: a lone picture reserves the whole band, which is what the wrap means.
// Text boxes are left out — a box's place across its band is one the editor offers.
export function pairAlignedFrames(blocks: { content?: { type: string; attrs?: Record<string, unknown> }[] }[], columnPx: number): void {
  const found: { attrs: Record<string, unknown>; at: number }[] = [];
  blocks.forEach((b, i) => {
    for (const node of b.content ?? [])
      if (node.type === 'image' && node.attrs?.wrap === 'topBottom' && node.attrs.wrapAlign) found.push({ attrs: node.attrs, at: i });
  });
  const paired = new Set<Record<string, unknown>>();
  for (let i = 0; i + 1 < found.length; i++) {
    const [a, b] = [found[i], found[i + 1]];
    if (paired.has(a.attrs) || b.at - a.at > 3 || a.attrs.wrapAlign === b.attrs.wrapAlign) continue;
    const total = ((a.attrs.width as number) ?? 0) + ((b.attrs.width as number) ?? 0);
    if (!total || total > columnPx * 1.15) continue;
    // Word lets the two overlap in the middle; two floats cannot, so a pair a little
    // wider than the column is scaled down to it instead of breaking apart.
    if (total > columnPx) for (const f of [a, b]) scaleFrame(f.attrs, columnPx / total);
    paired.add(a.attrs).add(b.attrs);
  }
  // A lone one keeps the end it is set against as its x: unplaced, a band's picture is centred.
  for (const f of found) {
    if (paired.has(f.attrs)) continue;
    if (f.attrs.wrapOffset == null && (f.attrs.wrapAlign === 'left' || f.attrs.wrapAlign === 'right')) {
      const room = f.attrs.wrapAlign === 'left' ? 0 : Math.max(0, columnPx - ((f.attrs.width as number) ?? 0));
      f.attrs.wrapOffset = Math.round((room * 2.54 / 96) * 1000) / 1000;
    }
    f.attrs.wrapAlign = null;
  }
}

function scaleFrame(attrs: Record<string, unknown>, factor: number): void {
  for (const k of ['width', 'height'])
    if (typeof attrs[k] === 'number') attrs[k] = Math.max(1, Math.round(attrs[k] * factor));
}

// A <draw:frame><draw:image> → an image node. Size comes from the frame's svg
// geometry (cm → px). as-char frames stay inline; paragraph/page-anchored frames
// with a wrap become floating (wrap mode + svg:x/svg:y position).
function convertFrame(frame: Element, ctx: Ctx): Node | null {
  // A frame may list several <draw:image> alternatives (e.g. a metafile + a bitmap
  // fallback) — prefer the first the browser can display.
  const hrefs = Array.from(frame.getElementsByTagNameNS(NS.draw, 'image'))
    .map(im => (im.getAttributeNS(NS.xlink, 'href') ?? '').replace(/^\.\//, ''))
    .filter(Boolean);
  // An embedded object comes in as its replacement picture, or a placeholder without one;
  // the object itself is not kept, which the import reports.
  const objEl = frameObject(frame);
  const object = !!objEl;
  if (!hrefs.length && !object) return null;
  // A chart the editor cannot draw, a spreadsheet or another document keeps its parts for an
  // ODT save, under its replacement.
  const kept = chartObject(objEl, ctx) ?? odfObject(objEl, ctx);
  if (object && !kept) ctx.warnings.add(WARN.objectsAsPictures);
  const href = hrefs.find(h => loadImageDataUrl(h, ctx)) ?? hrefs[0];
  const linked = hrefs.filter((h) => !ctx.files[h]).map(linkedPictureOfOdf).find(Boolean);
  let src = href ? loadImageDataUrl(href, ctx) : null;
  const wCm = lengthToCm(frame.getAttributeNS(NS.svg, 'width'));
  const hCm = lengthToCm(frame.getAttributeNS(NS.svg, 'height'));
  if (!src) {
    // The frame still occupies its box, so an undrawable picture comes in as a
    // placeholder of that size rather than collapsing the layout around it.
    // One without a size (relative to the text, say) takes the picture's own, or an inch.
    const own = href && ctx.files[href] ? imageSizeCm(ctx.files[href]) ?? { w: 2.54, h: 2.54 } : linked ? { w: 2.54, h: 2.54 } : null;
    const w = wCm ?? own?.w, h = hCm ?? own?.h;
    if (w == null || h == null) {
      ctx.warnings.add(href ? WARN.imagesSkipped : WARN.drawingsRemoved);
      return null;
    }
    if (href) ctx.warnings.add(WARN.imagesPlaceholder);
    src = placeholderImage(href ? 'Image' : 'Object', cmToPx(w), cmToPx(h));
  }
  const attrs: Record<string, unknown> = { src };
  if (kept) attrs.object = kept;
  // One shown converted, as a placeholder or by its fallback is kept, the frame's first choice.
  const original = hrefs.slice(0, hrefs.indexOf(href) + 1).map((h) => keptPictureOf(ctx.files[h], h, !!loadImageDataUrl(h, ctx))).find(Boolean);
  if (original) attrs.original = original;
  if (linked) attrs.linked = linked;
  if (wCm != null) attrs.width = framePx(cmToPx(wCm));
  if (hCm != null) attrs.height = framePx(cmToPx(hCm));
  frameAlt(frame, attrs);
  const gp = ctx.resolver.frameGraphicProps(frame.getAttributeNS(NS.draw, 'style-name'));
  // The clip is measured against the frame's own picture, which a fallback only replaces.
  const crop = clipCrop(gp['fo:clip'], { w: wCm, h: hCm }, ctx.files[hrefs[0]], ctx.files[href]);
  if (crop) attrs.crop = crop;
  if (kept?.ole) kept.ole.crop = cropKey(crop);
  const mode = colorModeOf(gp['draw:color-mode']);
  if (mode) attrs.colorMode = mode;
  pictureLook(gp, attrs);
  // "horizontal" mirrors left to right, "vertical" top to bottom (probed); the kinds that
  // mirror on odd or even pages only are not read.
  const mirror = String(gp['style:mirror'] ?? '').split(/\s+/);
  if (mirror.includes('horizontal')) attrs.flipH = true;
  if (mirror.includes('vertical')) attrs.flipV = true;
  applyFrameRotationAndWrap(frame, attrs, gp, ctx.contentWidthCm, ctx.leftMarginCm, ctx);
  pictureAlignX(frame, attrs, gp, ctx);
  if (!attrs.wrap || attrs.wrap === 'inline') fitInlineImage(attrs, Math.floor(cmToPx(ctx.contentWidthCm)));
  return { type: 'image', attrs };
}

// A picture's fo:border, its frame's style:shadow, draw:image-opacity and the levels
// draw:luminance/draw:contrast (percent).
function pictureLook(gp: PropMap, attrs: Record<string, unknown>): void {
  const line = shapeStroke(gp, false);
  const border = line.color ? asPictureBorder({ widthPt: line.widthPt ?? 0.05, color: line.color, dash: line.dash ?? null }) : null;
  if (border) attrs.border = border;
  const shadow = shapeShadow(gp, false);
  if (shadow) attrs.shadow = shadow;
  const opacity = gp['draw:image-opacity'] != null ? asPictureOpacity(percentShare(gp['draw:image-opacity'])) : null;
  if (opacity != null) attrs.opacity = opacity;
  for (const [k, prop] of [['brightness', 'draw:luminance'], ['contrast', 'draw:contrast']] as const) {
    const v = asLevel(parseFloat(gp[prop] ?? ''));
    if (v) attrs[k] = v;
  }
}

// fo:clip="rect(top, right, bottom, left)" cuts lengths off the picture at its own size. One
// of unknown size counts as unscaled: what its frame shows and what is cut off (`foClip`).
function clipCrop(clip: unknown, frame: { w: number | null; h: number | null }, ...pictures: (Uint8Array | undefined)[]): Crop | null {
  const m = typeof clip === 'string' ? /rect\(([^)]*)\)/.exec(clip) : null;
  if (!m) return null;
  const [t, r, b, l] = m[1].split(/[\s,]+/).filter(Boolean).map((v) => Math.max(0, lengthToCm(v) ?? 0));
  const size = pictures.reduce<ReturnType<typeof imageSizeCm>>((got, b) => got ?? (b ? imageSizeCm(b) : null), null)
    ?? (frame.w && frame.h ? { w: frame.w + l + r, h: frame.h + t + b } : null);
  if (!size) return null;
  // shares to a millionth: lengths over a size leave float noise in the last digits
  const share = (v: number, of: number) => Math.round((v / of) * 1e6) / 1e6;
  return cropOf({ l: share(l, size.w), t: share(t, size.h), r: share(r, size.w), b: share(b, size.h) });
}

// A shape's fill color; fo:background-color (LibreOffice's per-shape fill) beats draw:fill.
// A drawn shape's fill defaults to solid when the keyword is absent — LibreOffice only
// writes "none" to turn it off. defaultSolid is false for plain text frames (fill none).
function shapeFill(gp: PropMap, defaultSolid: boolean): string | null {
  const bg = gp['fo:background-color'];
  if (bg !== undefined) return bg === 'transparent' || bg === 'none' ? null : normalizeColor(bg) ?? null;
  const fill = gp['draw:fill'];
  const solid = fill === 'solid' || (fill === undefined && defaultSolid);
  return solid ? normalizeColor(gp['draw:fill-color'] ?? '') ?? null : null;
}

// An ODF percentage as a share of 1, 100% when absent or unreadable; 0% is a value of its own.
function percentShare(v: string | null | undefined): number {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : 1;
}

// A <draw:gradient> as a linear or axial fill (an axial one starts in the middle, probed);
// a radial kind keeps its start colour. The angle runs counter-clockwise from top-to-bottom,
// a unitless one in tenths of a degree as LibreOffice reads it; the border stays solid.
function odfGradient(el: Element): { first: string; gradient: FillGradient | null } | null {
  const color = (end: string) => {
    const hex = normalizeColor(el.getAttributeNS(NS.draw, `${end}-color`) ?? '') ?? (end === 'start' ? '#000000' : '#FFFFFF');
    const k = percentShare(el.getAttributeNS(NS.draw, `${end}-intensity`));
    return k === 1 ? hex : `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  };
  const [start, end] = [color('start'), color('end')];
  const style = el.getAttributeNS(NS.draw, 'style') ?? 'linear';
  const a = /^\s*(-?[\d.]+)\s*(deg|rad|grad)?\s*$/.exec(el.getAttributeNS(NS.draw, 'angle') ?? '0');
  const deg = !a ? 0 : a[2] === 'rad' ? (parseFloat(a[1]) * 180) / Math.PI : a[2] === 'grad' ? parseFloat(a[1]) * 0.9 : a[2] ? parseFloat(a[1]) : parseFloat(a[1]) / 10;
  const b = Math.min(1, Math.max(0, (parseFloat(el.getAttributeNS(NS.draw, 'border') ?? '') || 0) / 100));
  const stops = style === 'linear' ? [{ pos: b, color: start }, { pos: 1, color: end }]
    : style === 'axial' ? [{ pos: b / 2, color: end }, { pos: 0.5, color: start }, { pos: 1 - b / 2, color: end }] : null;
  return { first: stops?.[0].color ?? start, gradient: stops ? { angle: foldAngle(180 - deg), stops } : null };
}

// A shape's draw:shadow (offset, colour, opacity, LibreOffice's blur; its defaults are the
// format's), or a text frame's style:shadow ("<colour> <x> <y>"), which has neither of the last two.
function shapeShadow(gp: PropMap, shape: boolean): ShapeShadow | null {
  const px = (v: string | undefined, fallback: number) => { const cm = lengthToCm(v); return Math.round(cmToPx(cm ?? fallback) * 100) / 100; };
  if (gp['draw:shadow'] === 'visible') {
    return {
      x: px(gp['draw:shadow-offset-x'], 0.3), y: px(gp['draw:shadow-offset-y'], 0.3), blur: px(gp['loext:shadow-blur'], 0),
      color: normalizeColor(gp['draw:shadow-color'] ?? '') ?? '#808080',
      opacity: percentShare(gp['draw:shadow-opacity']),
    };
  }
  const m = shape ? null : /^\s*(\S+)\s+(\S+)\s+(\S+)/.exec(gp['style:shadow'] ?? '');
  const color = m ? normalizeColor(m[1]) : null;
  return m && color ? { x: px(m[2], 0), y: px(m[3], 0), blur: 0, color, opacity: 1 } : null;
}

// The dashed line styles of a frame border; the hyphenated ones are LibreOffice's own (probed).
const FRAME_BORDER_DASH = /^(dotted|dashed|fine-dashed|dash-dot|dash-dot-dot|dot-dash)$/;

// A shape's stroke as { color, widthPt }. fo:border ("<w> <style> <color>", LibreOffice's
// per-shape border) wins over draw:stroke. Like the fill, a drawn shape's stroke defaults
// to solid when draw:stroke is absent (color from svg:stroke-color); "none" turns it off.
function shapeStroke(gp: PropMap, defaultSolid: boolean): { color: string | null; widthPt: number | null; dash?: StrokeDash | null } {
  // A drawn shape's outline is draw:stroke alone: its style chain ends in LibreOffice's
  // Frame style, whose hairline fo:border belongs to text frames.
  // Sides of their own beat the shorthand; a frame has one line for all, the first drawn.
  const sides = ['top', 'bottom', 'left', 'right'].map((s) => gp[`fo:border-${s}`]).filter((b) => b !== undefined);
  const border = defaultSolid ? undefined : sides.find((b) => !/^\s*(none|hidden)\b/.test(b)) ?? sides[0] ?? gp['fo:border'];
  if (border !== undefined) {
    let widthPt: number | null = null, color: string | null = null, styleTok: string | null = null;
    for (const part of border.trim().split(/\s+/)) {
      if (/^-?[\d.]+\s*(pt|cm|mm|in|px|pc)?$/.test(part)) widthPt = lengthToPt(part);
      else if (part.startsWith('#')) color = normalizeColor(part) ?? null;
      else styleTok = part;
    }
    if (styleTok === 'none' || styleTok === 'hidden' || (widthPt != null && widthPt <= 0)) {
      return { color: null, widthPt: null };
    }
    return { color: color ?? '#000000', widthPt, dash: dashFromName(styleTok && FRAME_BORDER_DASH.test(styleTok) ? styleTok : null) };
  }
  const stroke = gp['draw:stroke'];
  const present = stroke === undefined ? defaultSolid && gp['svg:stroke-color'] !== undefined : stroke !== 'none';
  const color = present ? normalizeColor(gp['svg:stroke-color'] ?? '#000000') ?? '#000000' : null;
  return { color, widthPt: color ? lengthToPt(gp['svg:stroke-width']) : null, dash: color && stroke === 'dash' ? dashFromName(gp['draw:stroke-dash'] ?? 'dash') : null };
}

// A shape's picture fill, over the whole of it or tiled at the size the style gives.
function shapePicture(gp: PropMap, ctx: Ctx): DocxDrawing | null {
  const def = gp['draw:fill'] === 'bitmap' ? ctx.resolver.fillImage(gp['draw:fill-image-name'] ?? '') : null;
  const href = def?.getAttributeNS(NS.xlink, 'href')?.replace(/^\.\//, ''), url = href ? loadImageDataUrl(href, ctx) : null;
  if (!href || !url) return null;
  const own = imageSizeCm(ctx.files[href]), size = (k: 'width' | 'height') => lengthToCm(gp[`draw:fill-image-${k}`]) || own?.[k === 'width' ? 'w' : 'h'];
  const w = size('width'), h = size('height');
  const tiled = (gp['style:repeat'] ?? 'repeat') === 'repeat' && own && w && h;
  return drawingOfPicture(url, tiled ? { px: [cmToPx(w), cmToPx(h)], scale: [w / own.w, h / own.h] } : null);
}

// Fill/stroke attrs from a shape's graphic style, suppressing the editor defaults (white
// fill, 1pt black stroke). Absent/none → explicit null, since omitting the attr would
// re-apply the default. defaultSolid marks drawn shapes, whose fill/stroke default solid.
function shapeStyleAttrs(gp: PropMap, attrs: Record<string, unknown>, defaultSolid: boolean, ctx: Ctx): void {
  const named = gp['draw:fill'] === 'gradient' ? ctx.resolver.gradient(gp['draw:fill-gradient-name'] ?? '') : null;
  const grad = named ? odfGradient(named) : null;
  if (grad?.gradient) attrs.fillGradient = grad.gradient;
  const fillColor = grad?.first ?? shapeFill(gp, defaultSolid);
  if (fillColor !== '#FFFFFF') attrs.fillColor = fillColor;
  const picture = shapePicture(gp, ctx);
  if (picture) attrs.docxDrawing = mergeDrawings(attrs.docxDrawing, picture);
  const { color: strokeColor, widthPt, dash } = shapeStroke(gp, defaultSolid);
  if (strokeColor !== '#000000') attrs.strokeColor = strokeColor;
  if (dash) attrs.strokeDash = dash;
  const opacity = parseFloat(gp['draw:opacity'] ?? '') / 100;
  if (fillColor && opacity >= 0 && opacity < 1) attrs.fillOpacity = opacity;
  const shadow = shapeShadow(gp, defaultSolid);
  if (shadow) attrs.shadow = shadow;
  if (defaultSolid) {
    const px = (v: string | undefined) => Math.round(cmToPx(lengthToCm(v) ?? 0) * 100) / 100;
    const r = px(gp['loext:glow-radius']), clear = parseFloat(gp['loext:glow-transparency'] ?? '') || 0;
    const effects = drawingOfEffects(r ? { r, color: normalizeColor(gp['loext:glow-color'] ?? '') ?? '#000000', opacity: 1 - clear / 100 } : null, px(gp['loext:softedge-radius']), shadow);
    if (effects) attrs.docxDrawing = mergeDrawings(attrs.docxDrawing, effects);
  }
  if (strokeColor && widthPt != null && Math.abs(widthPt - 1) > 0.1) {
    attrs.strokeWidthPt = Math.round(widthPt * 100) / 100;
  }
}

// A frame anchored to the box itself (text:anchor-type="frame") lies beside the box's
// paragraphs, not in one: it joins the paragraph after it, as one anchored there would,
// or the one before it, or gets one of its own, so a figure frame keeps its picture.
function anchorBoxFrames(children: Element[]): Element[] {
  const isPara = (c: Element | undefined) => !!c && c.namespaceURI === NS.text && (c.localName === 'p' || c.localName === 'h');
  const out: Element[] = [];
  let waiting: Element[] = [];
  for (const c of children) {
    if (c.namespaceURI === NS.draw) { waiting.push(c); continue; }
    if (isPara(c) && waiting.length) { c.prepend(...waiting); waiting = []; }
    out.push(c);
  }
  if (!waiting.length) return out;
  let host = out[out.length - 1];
  if (!isPara(host)) { host = waiting[0].ownerDocument.createElementNS(NS.text, 'text:p'); out.push(host); }
  host.append(...waiting);
  return out;
}

// The block content of a text box / shape: one table where the frame holds nothing
// else, otherwise its text:* children and tables via the cell path, at least one paragraph.
function textBoxContent(children: Element[], ctx: Ctx, widthCm: number | null, attrs: Record<string, unknown>): Node[] {
  const textChildren = children.filter(c => c.namespaceURI === NS.text);
  // A frame holding nothing but a table is a floating table — how LibreOffice keeps
  // Word's own (w:tblpPr) and the one table the box's schema takes. Its margins are
  // measured against the frame it fills, not the page's text.
  const blocks = children.map(c => c.namespaceURI === (NS.loext as string) && c.localName === 'table' ? asOdfTable(c) : c)
    .filter(c => c.namespaceURI === NS.text || (c.namespaceURI === NS.table && c.localName === 'table'));
  const tables = blocks.filter(c => c.namespaceURI === NS.table);
  if (tables.length === 1 && textChildren.every(c => c.localName !== 'list' && !c.textContent?.trim())) {
    const outerCm = ctx.contentWidthCm;
    if (widthCm) ctx.contentWidthCm = widthCm;
    let table: Node | null;
    try { table = convertTable(tables[0], ctx); } finally { ctx.contentWidthCm = outerCm; }
    if (table) return [table];
  }
  // No cell around the box's blocks any more, whatever the box sits in: a table beside
  // the text is measured against the box's text width, as one in a cell is.
  const outerCell = ctx.cellWidthCm;
  ctx.cellWidthCm = boxTextWidthCm(attrs);
  let out: Node[];
  try { out = unnestBoxes(convertBlocks(blocks, ctx, 'cell'), ctx); } finally { ctx.cellWidthCm = outerCell; }
  return out.length ? out : [{ type: 'paragraph' }];
}

// LibreOffice writes a table in a drawing shape's text as loext:table, its columns, rows
// and cells loext: too (attributes table:); read as the table:table it stands for.
function asOdfTable(el: Element): Element {
  const out = el.ownerDocument.createElementNS(NS.table, `table:${el.localName}`);
  for (const a of Array.from(el.attributes)) out.setAttributeNS(a.namespaceURI, a.name, a.value);
  for (const c of Array.from(el.childNodes)) {
    out.appendChild(c instanceof Element && c.namespaceURI === (NS.loext as string) ? asOdfTable(c) : c.cloneNode(true));
  }
  return out;
}

// A box inside a box has nowhere to go — both word processors refuse one and the editor
// bars it — so its blocks take its place in the outer box. Bottom-up, so one pass does.
// One without text has no blocks: it leaves the place it took in the text, if any.
export function unnestBoxes(blocks: Node[], ctx: { warnings: Set<string> }): Node[] {
  const out: Node[] = [];
  for (let block of blocks) {
    // A group holding a box opens as its members here.
    if (block.content?.some(n => n.type === 'frameGroup' && n.content?.some(m => m.type === 'textBox'))) {
      block = { ...block, content: block.content.flatMap(n => (n.type === 'frameGroup' ? dissolveGroup(n) as Node[] : [n])) };
    }
    if (!block.content?.some(n => n.type === 'textBox')) { out.push(block); continue; }
    ctx.warnings.add(WARN.textBoxFlattened);
    const kept: Node[] = [];
    const spilled: Node[] = [];
    for (const n of block.content) {
      if (n.type !== 'textBox') kept.push(n);
      else if (n.content?.some(b => b.type !== 'paragraph' || b.content?.length)) spilled.push(...n.content);
      else kept.push(...boxPlace(n));
    }
    if (kept.length) block.content = kept; else delete block.content;
    if (kept.length || !spilled.length) out.push(block);
    out.push(...spilled);
  }
  return out;
}

const PLACEMENT_ATTRS = ['wrap', 'wrapOffset', 'wrapOffsetY', 'wrapFromPage', 'wrapFromBody', 'wrapFromCarrier', 'wrapAlign',
  'wrapSide', 'wrapDist', 'inFront', 'anchorPage', 'vAlign', 'zIndex'];

// The room a box takes from the text, as a see-through picture placed like it: its box
// in the line, or what the text wraps around. One the text runs through takes none.
function boxPlace(box: Node): Node[] {
  const a = box.attrs ?? {};
  if (a.wrap === 'through' || a.anchorPage || typeof a.width !== 'number' || typeof a.height !== 'number') return [];
  const attrs: Record<string, unknown> = { src: SPACER_IMAGE, width: a.width, height: a.height };
  for (const k of a.wrap ? [...PLACEMENT_ATTRS, 'rotation'] : ['vAlign', 'wrapOffsetY', 'rotation']) if (a[k] != null) attrs[k] = a[k];
  return [{ type: 'image', attrs }];
}

// A <draw:frame><draw:text-box> → a textBox node. The height is the text-box's
// fo:min-height when present (height = minimum, content grows the box), else the
// frame's svg:height, which LibreOffice keeps fixed and clips at.
function convertTextBoxFrame(frame: Element, textBoxEl: Element, ctx: Ctx): Node {
  const attrs: Record<string, unknown> = {};
  textFrame.add(attrs);
  // A floating frame that grows with its text (fo:min-width, no width) spans what its
  // anchor leaves it: LibreOffice lays it out at the column's width (probed).
  const minCm = lengthToCm(textBoxEl.getAttributeNS(NS.fo, 'min-width'));
  const xCm = lengthToCm(frame.getAttributeNS(NS.svg, 'x')) ?? 0;
  const spans = minCm != null && frame.getAttributeNS(NS.text, 'anchor-type') !== 'as-char';
  const wCm = lengthToCm(frame.getAttributeNS(NS.svg, 'width'))
    ?? (spans ? Math.max(minCm, Math.round((ctx.contentWidthCm - xCm) * 1000) / 1000) : minCm);
  if (wCm != null) attrs.width = framePx(cmToPx(wCm));
  const minHCm = lengthToCm(textBoxEl.getAttributeNS(NS.fo, 'min-height'));
  const hCm = minHCm ?? lengthToCm(frame.getAttributeNS(NS.svg, 'height'));
  // LibreOffice's least minimum (0.041cm) states none: the box is as tall as its content.
  if (hCm != null && (minHCm == null || minHCm > 0.05)) attrs.height = framePx(cmToPx(hCm));
  if (minHCm == null && hCm != null) attrs.fixedHeight = true;
  const style = frame.getAttributeNS(NS.draw, 'style-name') || 'Frame';
  const gp = ctx.resolver.frameGraphicProps(style);
  applyFrameRotationAndWrap(frame, attrs, gp, ctx.contentWidthCm, ctx.leftMarginCm, ctx);
  boxWrapAlign(gp, attrs, ctx);
  if (attrs.height == null) dropHeight(attrs, framePx(cmToPx(frameHeightCm(frame) ?? 0)));
  boxPadding(gp, attrs);
  shapeStyleAttrs(gp, attrs, false, ctx);
  // A text frame without a fill under a common style still covers what lies behind it —
  // LibreOffice paints its surroundings' background there — unless draw:opacity lets it show.
  if (attrs.fillColor === null && !(parseFloat(gp['draw:opacity'] ?? '100') < 100)
    && ctx.resolver.hasCommonGraphicStyle(style)) delete attrs.fillColor;
  boxTextFlow(frame, ctx, attrs);
  frameAlt(frame, attrs);
  return { type: 'textBox', attrs, content: textBoxContent(anchorBoxFrames(Array.from(textBoxEl.children)), ctx, wCm, attrs) };
}

// A <draw:frame> holding a formula object → a formula node. The MathML lives either
// in the referenced sub-document (LibreOffice, and our own export) or inline in the
// <draw:object>; parseMathml prefers our LaTeX annotation when the file carries one.
function frameObject(frame: Element): Element | undefined {
  return Array.from(frame.children).find(
    c => c.namespaceURI === NS.draw && (c.localName === 'object' || c.localName === 'object-ole'),
  );
}

function convertFormulaFrame(frame: Element, ctx: Ctx): Node | null {
  const obj = frameObject(frame);
  if (!obj) return null;
  const inline = obj.getElementsByTagNameNS(NS.math, 'math')[0];
  const mathEl = inline ?? loadFormulaObject(obj.getAttributeNS(NS.xlink, 'href'), ctx);
  if (!mathEl) return null;
  const settings = inline ? null : loadObjectDoc(objectFile(obj.getAttributeNS(NS.xlink, 'href'), 'settings.xml'), ctx);
  const fonts = readFormulaFonts(settings);
  const got = parseMathml(mathEl, fonts?.size, fonts?.greek);
  const latex = got.latex ?? astToLatex(got.ast);
  if (!latex.trim()) return null;
  const gp = ctx.resolver.frameGraphicProps(frame.getAttributeNS(NS.draw, 'style-name'));
  const gap = (frame.getAttributeNS(NS.text, 'anchor-type') ?? gp['text:anchor-type']) === 'as-char' ? asCharGap(gp) : null;
  // LibreOffice draws every formula object at full size, its tables' cells too; only a
  // stated displaystyle (our own files) says otherwise.
  // In its text mode LibreOffice draws limits beside the sign and fractions small: not display style.
  const display = aloneInParagraph(frame), style = got.displayStyle ?? (formulaTextMode(settings) ? false : null);
  const own = style == null ? true : style === display ? null : style;
  // Spaced as LibreOffice draws it where LibreOffice wrote it (no LaTeX of ours) or we said so.
  const spacing = got.latex == null || got.spacing === 'lo' ? 'lo' : null;
  return { type: 'formula', attrs: { latex, display, ...(spacing ? { spacing } : {}), ...(fonts ? { fonts } : {}), ...(own != null ? { displayStyle: own } : {}), ...formulaFrameBox(frame, ctx), ...(gap ? { wrapDist: gap } : {}) } };
}

// The frame's stored box is what LibreOffice lays the line out with: it never re-typesets
// a formula on load. `drop` is how far the box's bottom hangs below the text baseline;
// none centres it on the character area (vertical-pos `middle` against the text).
function formulaFrameBox(frame: Element, ctx: Ctx): Record<string, number> {
  const width = lengthToCm(frame.getAttributeNS(NS.svg, 'width'));
  const height = lengthToCm(frame.getAttributeNS(NS.svg, 'height'));
  const gp = ctx.resolver.frameGraphicProps(frame.getAttributeNS(NS.draw, 'style-name'));
  const anchor = frame.getAttributeNS(NS.text, 'anchor-type') ?? gp['text:anchor-type'];
  if (anchor !== 'as-char' || !width || !height || width <= 0 || height <= 0) return {};
  const pos = gp['style:vertical-pos'];
  const area = gp['style:vertical-rel'] === 'text' || gp['style:vertical-rel'] === 'line';
  const y = lengthToCm(frame.getAttributeNS(NS.svg, 'y'));
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const box = { width: r(width), height: r(height) };
  // The line places the margin box (probed: from-top's y is its top).
  const gap = wrapGap(asCharGap(gp));
  const outer = height + gap.top + gap.bottom;
  if (pos === 'from-top') return y == null ? {} : { ...box, drop: r(y + outer) };
  if (pos === 'middle') return area ? box : { ...box, drop: r(outer / 2) };
  if (pos === 'bottom' && !area) return { ...box, drop: r(outer) };
  if (pos === 'top' && !area) return { ...box, drop: 0 };
  return {};
}

// The directory of any other object with a content of its own (a spreadsheet, a formula).
function odfObject(obj: Element | undefined, ctx: Ctx): EmbeddedObject | null {
  if (obj?.localName !== 'object') return null;
  const dir = (obj.getAttributeNS(NS.xlink, 'href') ?? '').replace(/^\.\//, '').replace(/\/$/, '');
  return dir ? readOdtObject(ctx.files, dir, 'ole') : null;
}

// The directory of a chart object, kept whole so an ODT save writes the chart back; null
// for any other object (a spreadsheet, a formula) or one whose parts are missing.
function chartObject(obj: Element | undefined, ctx: Ctx): EmbeddedObject | null {
  if (obj?.localName !== 'object') return null;
  const dir = (obj.getAttributeNS(NS.xlink, 'href') ?? '').replace(/^\.\//, '').replace(/\/$/, '');
  const content = dir ? ctx.files[`${dir}/content.xml`] : undefined;
  return content && strFromU8(content).includes('<office:chart') ? readOdtObject(ctx.files, dir) : null;
}

// A <draw:frame> holding a chart object → an image node drawing it, at the frame's own
// size. Its parts ride the node for an ODT save; its table, where the chart dialog can
// show it, makes it editable and gives DOCX a chart of its own (utils/chartData.ts).
function convertChartFrame(frame: Element, ctx: Ctx): Node | null {
  const obj = frameObject(frame);
  const wCm = lengthToCm(frame.getAttributeNS(NS.svg, 'width'));
  const hCm = lengthToCm(frame.getAttributeNS(NS.svg, 'height'));
  if (!obj || wCm == null || hCm == null) return null;
  const doc = loadObjectDoc(obj.getAttributeNS(NS.xlink, 'href'), ctx);
  const src = doc && odfChartDataUrl(doc, cmToPx(wCm), cmToPx(hCm));
  if (!src) return null;
  const object = chartObject(obj, ctx);
  if (!object) ctx.warnings.add(WARN.chartsAsPictures);
  const chart = odfChartData(doc);
  const attrs: Record<string, unknown> = { src, width: framePx(cmToPx(wCm)), height: framePx(cmToPx(hCm)), alt: 'Chart', ...(object ? { object } : {}), ...(chart ? { chart } : {}) };
  frameAlt(frame, attrs);
  const gp = ctx.resolver.frameGraphicProps(frame.getAttributeNS(NS.draw, 'style-name'));
  applyFrameRotationAndWrap(frame, attrs, gp, ctx.contentWidthCm, ctx.leftMarginCm, ctx);
  pictureAlignX(frame, attrs, gp, ctx);
  if (!attrs.wrap || attrs.wrap === 'inline') fitInlineImage(attrs, Math.floor(cmToPx(ctx.contentWidthCm)));
  return { type: 'image', attrs };
}

// A display formula is one that owns its line — ODF has no flag for it (LibreOffice
// writes display="block" on every formula object it re-saves), so it is read off the
// paragraph: nothing but this frame in it.
function aloneInParagraph(frame: Element): boolean {
  const p = frame.parentElement;
  if (!p || p.namespaceURI !== NS.text || (p.localName !== 'p' && p.localName !== 'h')) return false;
  if ((p.textContent ?? '').trim()) return false;
  // A deletion's point marker counts: rejecting it restores text beside the formula.
  if (p.getElementsByTagNameNS(NS.text, 'change')[0]) return false;
  return Array.from(p.children).filter(c => c.namespaceURI === NS.draw).length === 1;
}

// The embedded object's content.xml — an ODF formula document's root is the MathML
// itself. A non-formula object (chart, spreadsheet) has no math root and falls through.
function loadFormulaObject(href: string | null, ctx: Ctx): Element | null {
  const doc = loadObjectDoc(href, ctx);
  const root = doc?.documentElement;
  if (!root) return null;
  return root.namespaceURI === NS.math && root.localName === 'math'
    ? root
    : doc!.getElementsByTagNameNS(NS.math, 'math')[0] ?? null;
}

// A file of the sub-document a draw:object points at, or null.
const objectFile = (href: string | null, file: string): string | null => {
  const dir = (href ?? '').replace(/^\.\//, '').replace(/\/$/, '');
  return dir ? `${dir}/${file}` : null;
};

// The sub-document a draw:object points at ("./Object 1" → "Object 1/content.xml").
function loadObjectDoc(href: string | null, ctx: Ctx): Document | null {
  const dir = (href ?? '').replace(/^\.\//, '').replace(/\/$/, '');
  if (!dir) return null;
  const bytes = ctx.files[`${dir}/content.xml`] ?? ctx.files[dir];
  if (!bytes) return null;
  // An object this cannot read costs its own frame, never the whole document.
  let doc: Document;
  try { doc = parseImportXml(strFromU8(bytes), 'odt'); } catch { return null; }
  return doc.documentElement && !doc.getElementsByTagName('parsererror').length ? doc : null;
}

// A frame or shape whose styles name no padding has none (probed: its text starts at its
// edge); a side's own padding beats a shorthand inherited from a common style like "Frame".
// A shape's counts from its edge, over its stroke (edgeInsets), which is set before.
function boxPadding(gp: PropMap, attrs: Record<string, unknown>, shape = false): void {
  const inside = (cm: number) => (shape ? insideStroke(attrs, cm) : cm);
  const padCm = inside(lengthToCm(gp['fo:padding-left'] ?? gp['fo:padding']) ?? 0);
  if (Math.abs(padCm - TEXTBOX_PADDING_CM) > 0.01) attrs.paddingCm = Math.round(padCm * 1000) / 1000;
  for (const [prop, key] of [['fo:padding-top', 'paddingTopCm'], ['fo:padding-bottom', 'paddingBottomCm']]) {
    const own = lengthToCm(gp[prop]), cm = own == null ? null : inside(own);
    if (cm != null && Math.abs(cm - padCm) > 0.01) attrs[key] = Math.round(cm * 1000) / 1000;
  }
}

// The outline of an ellipse's draw:kind `arc`, `section` (a pie) or `cut` (a chord), from the
// start angle counter-clockwise to the end angle; '' for a whole one.
function ellipsePart(el: Element): string {
  const kind = el.getAttributeNS(NS.draw, 'kind');
  if (!kind || kind === 'full') return '';
  const angle = (name: string) => parseFloat(el.getAttributeNS(NS.draw, name) ?? '') || 0;
  const from = angle('start-angle');
  const sweep = ((((angle('end-angle') - from) % 360) + 360) % 360) || 360;
  const steps = Math.ceil(sweep / 45);
  const at = (deg: number, r = 50) => `${pct(50 + r * Math.cos((deg * Math.PI) / 180))} ${pct(50 - r * Math.sin((deg * Math.PI) / 180))}`;
  const half = sweep / steps / 2;
  // Each piece is a quadratic curve about its middle, within 0.05% of the arc.
  const pieces = Array.from({ length: steps }, (_, i) =>
    `Q ${at(from + (2 * i + 1) * half, 50 / Math.cos((half * Math.PI) / 180))} ${at(from + (2 * i + 2) * half)}`);
  const cmds = parseSvgPath(`M ${at(from)} ${pieces.join(' ')}${kind === 'section' ? ' L 50 50 Z' : kind === 'cut' ? ' Z' : ''}`);
  return fitPath(cmds, 100, 100, 0, 0);
}
const pct = (v: number) => Math.round(v * 1000) / 1000;

// draw:rect / draw:ellipse / draw:custom-shape (any preset `utils/shapes.ts` knows) → a
// textBox with the matching shapeKind; the shape's text is its content. A preset we
// can't draw (a connector, a freeform) is dropped with a warning.
function convertShape(el: Element, ctx: Ctx): Node | null {
  let kind: ShapeKind | null = null;
  let path = '';
  let resolved: ResolvedGeometry | null = null;
  let preset: DrawingMlPreset | null = null;
  let fontwork = false;
  let warp: TextWarp | null = null;
  if (el.localName === 'rect' || el.localName === 'caption') kind = 'textbox';
  else if (el.localName === 'ellipse' || el.localName === 'circle') {
    path = ellipsePart(el);
    kind = path ? 'textbox' : 'ellipse';
  } else {
    const geo = el.getElementsByTagNameNS(NS.draw, 'enhanced-geometry')[0];
    const type = geo?.getAttributeNS(NS.draw, 'type') ?? '';
    // Fontwork: the outline is the curve the text runs along, never drawn; a type with
    // no DrawingML warp opens as its plain text.
    fontwork = geo?.getAttributeNS(NS.draw, 'text-path') === 'true';
    if (fontwork) warp = warpFromOdf(type);
    kind = fontwork ? 'textbox' : shapeFromOdfType(type);
    // A DrawingML preset stays one of the editor's kinds only where its adjust values
    // draw that outline (see `drawnAsKind`); otherwise it is read from its formulas.
    if (kind && type.startsWith('ooxml-') && isPresetName(type.slice(6)) && geo.hasAttributeNS(NS.draw, 'modifiers')
      && !drawnAsKind(kind, presetAdjust(type.slice(6), (geo.getAttributeNS(NS.draw, 'modifiers') ?? '').trim().split(/\s+/).filter(Boolean).map(Number)),
        lengthToCm(el.getAttributeNS(NS.svg, 'width')) ?? 0, lengthToCm(el.getAttributeNS(NS.svg, 'height')) ?? 0)) kind = null;
    // A shape no preset covers still draws from the outline it carries: LibreOffice
    // writes a freeform as `non-primitive` plus the path, any other shape with formulas.
    // A DrawingML preset (`ooxml-name`) stays one, so it keeps resizing as a preset.
    if (!kind && geo && !fontwork) {
      resolved = enhancedPathOutline(geo, el);
      path = resolved.path;
      const name = type.startsWith('ooxml-') ? type.slice(6) : '';
      if (path && isPresetName(name)) {
        const flag = (a: string) => geo.getAttributeNS(NS.draw, a) === 'true';
        preset = { name, adj: presetAdjust(name, (geo.getAttributeNS(NS.draw, 'modifiers') ?? '').trim().split(/\s+/).filter(Boolean).map(Number)),
          ...(flag('mirror-horizontal') ? { flipH: true } : {}), ...(flag('mirror-vertical') ? { flipV: true } : {}) };
      }
      if (path) kind = 'textbox';
    }
  }
  if (!kind) {
    ctx.warnings.add(WARN.shapesRemoved);
    return null;
  }
  const attrs: Record<string, unknown> = {};
  if (kind !== 'textbox') attrs.shapeKind = kind;
  if (path) attrs.shapePath = path;
  if (resolved?.textArea) attrs.shapeTextArea = resolved.textArea;
  if (preset) attrs.shapePreset = preset;
  const wCm = lengthToCm(el.getAttributeNS(NS.svg, 'width'));
  const hCm = lengthToCm(el.getAttributeNS(NS.svg, 'height'));
  if (wCm != null) attrs.width = framePx(cmToPx(wCm));
  if (hCm != null) attrs.height = framePx(cmToPx(hCm));
  const gp = ctx.resolver.graphicProps(el.getAttributeNS(NS.draw, 'style-name'));
  // A rectangle keeps its height unless it grows with its text: a rule drawn as a
  // 0.5mm bar holds an empty paragraph it must not grow to.
  // So does a plain rectangle shape that names no minimum height, as a fixed rotated box is written.
  const minHCm = el.localName === 'custom-shape' && kind === 'textbox' && !path ? lengthToCm(gp['fo:min-height']) ?? 0 : null;
  const fixedShape = minHCm === 0;
  if ((el.localName === 'rect' || fixedShape) && hCm != null && gp['draw:auto-grow-height'] !== 'true') attrs.fixedHeight = true;
  // A growing one is written as tall as it was shown; its own height is its minimum, the
  // text area's (fo:min-height) with the padding around it.
  const pad = (side: string) => lengthToCm(gp[`fo:padding-${side}`] ?? gp['fo:padding']) ?? 0;
  if (minHCm && hCm != null) attrs.height = framePx(cmToPx(Math.min(hCm, minHCm + pad('top') + pad('bottom'))));
  applyFrameRotationAndWrap(el, attrs, gp, ctx.contentWidthCm, ctx.leftMarginCm, ctx);
  boxWrapAlign(gp, attrs, ctx);
  if (!fontwork) shapeStyleAttrs(gp, attrs, true, ctx);
  boxPadding(gp, attrs, !fontwork);
  if (path) outlineHeads(gp, attrs);
  boxTextFlow(el, ctx, attrs);
  frameAlt(el, attrs);
  const content = textBoxContent(Array.from(el.children), ctx, wCm, attrs);
  if (fontwork) {
    if (warp) attrs.textWarp = warp;
    if (hCm != null) attrs.fixedHeight = true;
    fontworkRuns(content, gp);
  }
  if (gp['draw:auto-grow-height'] === 'true' && !attrs.fixedHeight && !holdsNoText(content)) {
    attrs.docxDrawing = withGrowingBody(attrs.docxDrawing);
  }
  return { type: 'textBox', attrs, content };
}

// Fontwork fills and outlines its letters with the shape's own fill and line: a run
// stating neither takes them, as WordArt keeps both on its runs.
function fontworkRuns(content: Node[], gp: PropMap): void {
  const fill = gp['draw:fill'] !== 'none' ? normalizeColor(gp['draw:fill-color']) : null;
  const widthCm = lengthToCm(gp['svg:stroke-width']);
  const line = gp['draw:stroke'] && gp['draw:stroke'] !== 'none' ? normalizeColor(gp['svg:stroke-color']) : null;
  const outline = line ? { color: line, widthPt: Math.max(0.1, Math.round(((widthCm || 0.026) * 7200) / 2.54) / 100) } : null;
  if (!fill && !outline) return;
  const walk = (n: Node) => {
    if (n.type === 'text') {
      const marks = n.marks ?? [];
      const style = marks.find((m) => m.type === 'textStyle');
      const a = { ...(style?.attrs ?? {}) };
      if (fill && !a.color) a.color = fill;
      if (outline && !a.textOutline) a.textOutline = outline;
      n.marks = [...marks.filter((m) => m !== style), { type: 'textStyle', attrs: a }];
    }
    n.content?.forEach(walk);
  };
  content.forEach(walk);
}

// The alt text is the description (svg:desc, what LibreOffice's DOCX writes as Word's descr),
// else the title; a frame's own children only, not a nested object's.
function frameAlt(el: Element, attrs: Record<string, unknown>): void {
  const own = (name: string) => Array.from(el.children).find((c) => c.namespaceURI === NS.svg && c.localName === name)?.textContent?.trim();
  const alt = own('desc') || own('title');
  if (alt) attrs.alt = alt;
}

// A `<draw:enhanced-geometry>` no preset matches, read as its own outline: its
// equations and modifiers resolved for the shape's size, arcs as curves. LibreOffice
// keeps the arcs only in its own `drawooo:enhanced-path`, so that one wins.
function enhancedPathOutline(geo: Element, el: Element): ResolvedGeometry {
  const path = geo.getAttributeNS(NS.drawooo, 'enhanced-path') || geo.getAttributeNS(NS.draw, 'enhanced-path');
  if (!path) return { path: '', textArea: null };
  const nums = (v: string | null) => (v ?? '').trim().split(/\s+/).filter(Boolean).map(Number);
  const equations: Record<string, string> = {};
  for (const eq of Array.from(geo.getElementsByTagNameNS(NS.draw, 'equation'))) {
    equations[eq.getAttributeNS(NS.draw, 'name') ?? ''] = eq.getAttributeNS(NS.draw, 'formula') ?? '';
  }
  const hundredthMm = (name: string) => (lengthToCm(el.getAttributeNS(NS.svg, name)) ?? 0) * 1000;
  return resolveGeometry({
    path, equations,
    modifiers: nums(geo.getAttributeNS(NS.draw, 'modifiers')),
    viewBox: nums(geo.getAttributeNS(NS.svg, 'viewBox')),
    logW: hundredthMm('width'), logH: hundredthMm('height'),
    mirrorH: geo.getAttributeNS(NS.draw, 'mirror-horizontal') === 'true',
    mirrorV: geo.getAttributeNS(NS.draw, 'mirror-vertical') === 'true',
    subViews: nums(geo.getAttributeNS(NS.drawooo, 'sub-view-size')),
    textAreas: geo.getAttributeNS(NS.draw, 'text-areas') ?? undefined,
  });
}

// draw:polygon / draw:polyline / draw:path / draw:connector → a box drawing the file's
// own outline. The frame is the shape's box, or — a connector declaring none — the one
// its two endpoints span.
function convertFreeform(el: Element, ctx: Ctx): Node | null {
  const num = (ns: string, name: string) => lengthToCm(el.getAttributeNS(ns, name));
  const vb = (el.getAttributeNS(NS.svg, 'viewBox') ?? '').split(/\s+/).map(Number);
  const points = el.getAttributeNS(NS.draw, 'points');
  const d = el.getAttributeNS(NS.svg, 'd');
  const cmds = d ? parseSvgPath(d)
    : points ? parseOdfPoints(points, el.localName === 'polygon')
    : [];
  let wCm = num(NS.svg, 'width');
  let hCm = num(NS.svg, 'height');
  if (wCm == null || hCm == null) {
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => num(NS.svg, a) ?? 0);
    wCm = Math.abs(x2 - x1);
    hCm = Math.abs(y2 - y1);
  }
  const path = cmds.length && vb.length === 4 && vb[2] > 0 && vb[3] > 0
    ? fitPath(cmds, vb[2], vb[3], vb[0], vb[1]) : '';
  if (!path || !wCm || !hCm) {
    ctx.warnings.add(WARN.shapesRemoved);
    return null;
  }
  const attrs: Record<string, unknown> = {
    shapePath: path, width: framePx(cmToPx(wCm)), height: framePx(cmToPx(hCm)),
  };
  const gp = ctx.resolver.graphicProps(el.getAttributeNS(NS.draw, 'style-name'));
  applyFrameRotationAndWrap(el, attrs, gp, ctx.contentWidthCm, ctx.leftMarginCm, ctx);
  boxWrapAlign(gp, attrs, ctx);
  shapeStyleAttrs(gp, attrs, true, ctx);
  outlineHeads(gp, attrs);
  frameAlt(el, attrs);
  // Where the box stands in for a drawing alone, its text settings say nothing.
  const boxed = { ...attrs };
  boxPadding(gp, boxed);
  boxTextFlow(el, ctx, boxed);
  const content = textBoxContent(Array.from(el.children), ctx, wCm, boxed);
  return holdsNoText(content) ? { type: 'textBox', attrs, content: [{ type: 'paragraph' }] } : { type: 'textBox', attrs: boxed, content };
}

// The arrow heads an open outline's style declares. A closed one has no ends to carry them.
function outlineHeads(gp: PropMap, attrs: Record<string, unknown>): void {
  const heads = pathHeadsFor(!!gp['draw:marker-start'], !!gp['draw:marker-end']);
  if (heads && isOpenOutline(String(attrs.shapePath))) attrs.arrowHeads = heads;
}

// draw:line → a textBox of the matching line kind: the two endpoints become the frame
// they span, and which diagonal they run along. Which heads the graphic style declares
// is what decides plain line / arrow / double arrow.
function convertLine(el: Element, ctx: Ctx): Node | null {
  const at = (name: string) => lengthToCm(el.getAttributeNS(NS.svg, name)) ?? 0;
  const [x1, y1, x2, y2] = [at('x1'), at('y1'), at('x2'), at('y2')];
  const gp = ctx.resolver.graphicProps(el.getAttributeNS(NS.draw, 'style-name'));
  const [start, end] = [!!gp['draw:marker-start'], !!gp['draw:marker-end']];
  const kind = lineKindFor(start, end);
  const attrs: Record<string, unknown> = {
    shapeKind: kind,
    width: framePx(cmToPx(Math.abs(x2 - x1))),
    height: framePx(cmToPx(Math.abs(y2 - y1))),
  };
  // The editor draws a line across its frame from the corner its flips name; its one
  // head is the end's, so a line with the start's alone runs back.
  const back = start && !end;
  if ((y2 < y1) !== back) attrs.flipV = true;
  if ((x2 < x1) !== back) attrs.flipH = true;
  applyFrameRotationAndWrap(el, attrs, gp, ctx.contentWidthCm, ctx.leftMarginCm, ctx);
  boxWrapAlign(gp, attrs, ctx);
  shapeStyleAttrs(gp, attrs, true, ctx);
  frameAlt(el, attrs);
  return { type: 'textBox', attrs, content: [{ type: 'paragraph' }] };
}

// Where a drawing in a group sits, in cm of its anchor's space: its own x/y, a line's
// endpoints, or a rotated shape's box worked back from the rotate()/translate() pair.
function drawBox(el: Element): { x: number; y: number; w: number; h: number } {
  const at = (name: string) => lengthToCm(el.getAttributeNS(NS.svg, name));
  const w = at('width'), h = at('height');
  if (w == null || h == null) {
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => at(a) ?? 0);
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
  }
  const transform = el.getAttributeNS(NS.draw, 'transform') ?? '';
  const t = /translate\s*\(\s*(\S+?)\s*[ ,]\s*(\S+?)\s*\)/.exec(transform);
  if (!t) return { x: at('x') ?? 0, y: at('y') ?? 0, w, h };
  // The box turns counter-clockwise about its corner, which then moves to the translate.
  const a = parseFloat(/rotate\s*\(\s*(-?[\d.eE+]+)/.exec(transform)?.[1] ?? '0') || 0;
  const cx = (lengthToCm(t[1]) ?? 0) + (w / 2) * Math.cos(a) + (h / 2) * Math.sin(a);
  const cy = (lengthToCm(t[2]) ?? 0) - (w / 2) * Math.sin(a) + (h / 2) * Math.cos(a);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

// A frame's unrotated corner: svg:x/y, for a rotated one its translate(), for a line the
// corner its endpoints span. Files that carry svg:x/y as well (earlier exports of this
// editor) keep those; their translate is off and their endpoints count from that corner.
function placedAt(el: Element, axis: 'x' | 'y'): number | null {
  const v = lengthToCm(el.getAttributeNS(NS.svg, axis));
  if (v != null || !(el.localName === 'line' || /translate/.test(el.getAttributeNS(NS.draw, 'transform') ?? ''))) return v;
  return drawBox(el)[axis];
}

// A draw:g is a group (utils/frameGroups.ts): its members sit in the anchor's space and the
// group's style places their bounding box; nested groups flatten into it.
function convertDrawGroup(g: Element, ctx: Ctx): Node[] {
  const leaves: Element[] = [];
  const collect = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (c.namespaceURI !== NS.draw) continue;
      if (c.localName === 'g' || c.localName === 'a') collect(c);
      else leaves.push(roomyLine(c));
    }
  };
  collect(g);
  const members: { node: Node; box: ReturnType<typeof drawBox> }[] = [];
  // A group holds pictures and boxes; anything else (a formula) follows it on its own.
  const others: Node[] = [];
  for (const leaf of leaves) {
    const conv = convertDrawElement(leaf, ctx);
    const node = conv?.inline ?? conv?.block;
    if (node?.type === 'image' || node?.type === 'textBox') members.push({ node, box: drawBox(leaf) });
    else if (node) others.push(node);
  }
  if (!members.length) { if (!others.length) ctx.warnings.add(WARN.drawingsRemoved); return others; }

  const { x: minX, y: minY, w: wCm, h: hCm } = unionOf(members.map(({ node, box }) => turnedBox(box, Number(node.attrs?.rotation) || 0)));
  const bounds = g.cloneNode(false) as Element;
  bounds.setAttributeNS(NS.svg, 'svg:x', `${minX}cm`);
  bounds.setAttributeNS(NS.svg, 'svg:y', `${minY}cm`);
  bounds.setAttributeNS(NS.svg, 'svg:width', `${wCm}cm`);
  bounds.setAttributeNS(NS.svg, 'svg:height', `${hCm}cm`);
  const gp = ctx.resolver.graphicProps(g.getAttributeNS(NS.draw, 'style-name'));
  const place: Record<string, unknown> = {};
  applyFrameRotationAndWrap(bounds, place, gp, ctx.contentWidthCm, ctx.leftMarginCm, ctx);
  delete place.rotation;

  const inLine = !place.wrap && !place.anchorPage;
  // In the line the group's box is the frame there, which a margin would move.
  if (inLine) delete place.wrapDist;
  const inFront = gp['style:run-through'] !== 'background';
  const box = { ...place, width: framePx(cmToPx(wCm)), height: framePx(cmToPx(hCm)) };
  return [groupJson(box, members.map(({ node, box: b }) => memberJson(node, b.x - minX, b.y - minY, inFront))) as Node, ...others];
}

const ownText = (el: Element): Element[] => Array.from(el.children).filter((c) => c.textContent?.trim()
  && ((c.namespaceURI === NS.text && /^(p|h|list)$/.test(c.localName)) || (c.localName === 'table' && [NS.table, NS.loext].some((ns) => ns === c.namespaceURI))));

const LINE_ROOM_CM = 0.6; // about one line of text

// A line's or a dimension line's text needs a box to stand in, so one holding text reads as
// a connector with that room about it; a level or upright connector without any is a line.
function roomyLine(el: Element): Element {
  const box = /^(line|measure|connector)$/.test(el.localName) ? drawBox(el) : null;
  if (!box || (el.localName === 'connector' && box.w && box.h)) return el;
  const text = ownText(el).length > 0;
  if (!text && el.localName !== 'connector') return el;
  const out = el.ownerDocument.createElementNS(NS.draw, text ? 'draw:connector' : 'draw:line');
  for (const a of Array.from(el.attributes)) out.setAttributeNS(a.namespaceURI, a.name, a.value);
  out.append(...Array.from(el.childNodes, (c) => c.cloneNode(true)));
  if (!text) return out;
  const at = (name: string) => lengthToCm(el.getAttributeNS(NS.svg, name)) ?? 0;
  const w = Math.max(box.w, LINE_ROOM_CM), h = Math.max(box.h, LINE_ROOM_CM);
  const mid = (size: number, own: number, back: boolean) => (own ? [back ? size : 0, back ? 0 : size] : [size / 2, size / 2]);
  const [x1, x2] = mid(w, box.w, at('x2') < at('x1')), [y1, y2] = mid(h, box.h, at('y2') < at('y1'));
  const set = (name: string, v: string) => out.setAttributeNS(NS.svg, `svg:${name}`, v);
  set('viewBox', `0 0 ${w} ${h}`);
  set('d', `M${x1} ${y1}L${x2} ${y2}`);
  set('x', `${(placedAt(el, 'x') ?? box.x) - (w - box.w) / 2}cm`);
  set('y', `${(placedAt(el, 'y') ?? box.y) - (h - box.h) / 2}cm`);
  set('width', `${w}cm`);
  set('height', `${h}cm`);
  return out;
}

// The text of a drawing the editor has no model for, in a text box in its place.
function boxOfText(el: Element, blocks: Element[], ctx: Ctx): Node | null {
  if (!blocks.length) return null;
  const doc = el.ownerDocument, box = drawBox(el);
  const frame = doc.createElementNS(NS.draw, 'draw:frame'), textBox = doc.createElementNS(NS.draw, 'draw:text-box');
  for (const a of Array.from(el.attributes)) frame.setAttributeNS(a.namespaceURI, a.name, a.value);
  if (box.w) frame.setAttributeNS(NS.svg, 'svg:width', `${box.w}cm`);
  if (box.h) textBox.setAttributeNS(NS.fo, 'fo:min-height', `${box.h}cm`);
  textBox.append(...blocks.map((b) => b.cloneNode(true)));
  frame.append(textBox);
  return convertTextBoxFrame(frame, textBox, ctx);
}

const DR3D = 'urn:oasis:names:tc:opendocument:xmlns:dr3d:1.0';
const FORM = 'urn:oasis:names:tc:opendocument:xmlns:form:1.0';

// What a form control shows (its label, state and value; never a password), as paragraphs.
function controlText(el: Element): Element[] {
  const doc = el.ownerDocument, id = el.getAttributeNS(NS.draw, 'control');
  const control = id && Array.from(doc.getElementsByTagNameNS(FORM, '*')).find((c) => c.getAttributeNS(FORM, 'id') === id || c.getAttribute('xml:id') === id);
  if (!control || control.localName === 'password') return [];
  const own = ownText(control);
  if (own.length) return own;
  const a = (name: string) => control.getAttributeNS(FORM, `current-${name}`) ?? control.getAttributeNS(FORM, name) ?? '';
  const label = control.getAttributeNS(FORM, 'label') ?? '';
  let shown = label || a('value');
  if (control.localName === 'checkbox') shown = `${a('state') === 'checked' ? '☒' : '☐'} ${label}`;
  if (control.localName === 'radio') shown = `${a('selected') === 'true' ? '◉' : '○'} ${label}`;
  if (control.localName === 'listbox') {
    shown = Array.from(control.getElementsByTagNameNS(FORM, 'option'))
      .filter((o) => (o.getAttributeNS(FORM, 'current-selected') ?? o.getAttributeNS(FORM, 'selected')) === 'true')
      .map((o) => o.getAttributeNS(FORM, 'label') ?? o.getAttributeNS(FORM, 'value') ?? '').join(', ');
  }
  const style = el.getAttributeNS(NS.draw, 'text-style-name');
  return shown.trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const p = doc.createElementNS(NS.text, 'text:p');
    if (style) p.setAttributeNS(NS.text, 'text:style-name', style);
    p.textContent = line;
    return p;
  });
}

// Dispatch any draw:* element: an image stays inline; a text box / shape is a block
// node; a group is its members; of everything else only the text stays, with a warning.
type DrawResult = { inline?: Node; block?: Node; group?: Node[] } | null;
function convertDrawElement(drawn: Element, ctx: Ctx): DrawResult {
  // A region around a frame or shape records it whole, not the paragraphs in it.
  const open = ctx.openInsertions;
  ctx.openInsertions = new Map();
  try { return drawnNode(drawn, ctx); } finally { ctx.openInsertions = open; }
}

function drawnNode(drawn: Element, ctx: Ctx): DrawResult {
  const e = roomyLine(drawn);
  // The watermark is not a drawing: it rides the page decoration instead
  // (storage/pageDecor.ts), so it must not also arrive as a shape in the header.
  if (e.getAttributeNS(NS.draw, 'name')?.startsWith(WATERMARK_NAME) || pictureMarkFrame(e)) return null;
  // Fold marks ride the flag (storage/foldMarks.ts), not the document, same rule.
  if (e.getAttributeNS(NS.draw, 'name')?.startsWith(FOLD_MARK_NAME)) {
    ctx.foldMarks = true;
    return null;
  }
  if (e.localName === 'frame') {
    const textBoxEl = Array.from(e.children).find(
      c => c.namespaceURI === NS.draw && c.localName === 'text-box',
    );
    if (textBoxEl) return { block: convertTextBoxFrame(e, textBoxEl, ctx) };
    const formula = convertFormulaFrame(e, ctx);
    if (formula) return { inline: formula };
    const chart = convertChartFrame(e, ctx);
    if (chart) return { inline: chart };
    const img = convertFrame(e, ctx);
    if (img) return { inline: img };
    // A frame with nothing the editor reads (an applet, a plugin) — report the drop;
    // an unreadable image or object already warned inside convertFrame.
    if (!e.getElementsByTagNameNS(NS.draw, 'image')[0] && !frameObject(e)) ctx.warnings.add(WARN.drawingsRemoved);
    return null;
  }
  if (e.localName === 'line') {
    const line = convertLine(e, ctx);
    return line ? { block: line } : null;
  }
  // A legacy callout (draw:caption) is its text's box; its pointer is not drawn.
  if (['rect', 'ellipse', 'circle', 'caption', 'custom-shape'].includes(e.localName)) {
    const shape = convertShape(e, ctx) ?? boxOfText(e, ownText(e), ctx);
    return shape ? { block: shape } : null;
  }
  if (e.localName === 'polygon' || e.localName === 'polyline' || e.localName === 'path'
    || e.localName === 'connector') {
    const shape = convertFreeform(e, ctx) ?? boxOfText(e, ownText(e), ctx);
    return shape ? { block: shape } : null;
  }
  if (e.localName === 'g') {
    const group = convertDrawGroup(e, ctx);
    return group.length ? { group } : null;
  }
  if (e.localName === 'a') {
    // draw:a wraps a drawing in a hyperlink: a picture or a box takes it as a link mark.
    const href = e.getAttributeNS(NS.xlink, 'href');
    for (const child of Array.from(e.children)) {
      if (child.namespaceURI !== NS.draw) continue;
      const conv = convertDrawElement(child, ctx);
      const node = conv?.inline ?? conv?.block;
      if (href && isAllowedUri(href) && node && (node.type === 'image' || node.type === 'textBox')) {
        node.marks = [...(node.marks ?? []).filter((m) => m.type !== 'link'), { type: 'link', attrs: { href } }];
      }
      if (conv) return conv;
    }
    return null;
  }
  ctx.warnings.add(WARN.drawingsRemoved);
  const text = boxOfText(e, e.localName === 'control' ? controlText(e) : ownText(e), ctx);
  return text && { block: text };
}

// ---- editor defaults to suppress on import -----------------------------------

const BODY_FONT_SIZE_PT = 12;
// Match LO/Word producer rounding noise (cm: ≤0.014pt, twips: ≤0.025pt), not
// genuine user values.
const EPS_PT = 0.15;

const HEADING_DEFAULTS = HEADING_STYLE_OVERRIDES.map(h => ({
  fontSizePt: lengthToPt(h.fontSize)!,
  marginTopPt: lengthToPt(h.marginTop)!,
  marginBottomPt: lengthToPt(h.marginBottom)!,
  italic: h.italic === true,
}));

// The editor's on-screen default (Liberation Serif) and what the export declares
// in its place (Times New Roman) — both mean "default font", so no mark. Headings
// render sans (HEADING_FONT), so their default pair is the metric-identical one.
const DEFAULT_FONTS = new Set(['times new roman', 'liberation serif']);
const DEFAULT_HEADING_FONTS = new Set(['arial', 'liberation sans']);

// odf-kit emits each list level at margin-left = level × 1.27cm (label-alignment).
// A top-level list's margin beyond this level-1 base is its whole-list indent.
const LIST_BASE_MARGIN_CM = 1.27;
const LIST_HANGING_CM = 0.635; // the hang every list export writes (export/docx.ts)

// ---- entry --------------------------------------------------------------------

// LibreOffice writes AddParaTableSpacing=false for a document it imported from Word,
// and then takes the larger of two adjoining spacings instead of adding them.
function odfSpacingModel(files: Record<string, Uint8Array>): SpacingModel {
  const xml = files['settings.xml'] ? strFromU8(files['settings.xml']) : '';
  return /AddParaTableSpacing"[^>]*>false</.test(xml) ? 'max' : 'add';
}

// Where the endnotes stand: below the text, or without the flag on a page of their own (probed).
function odfNotes(resolver: StyleResolver, files: Record<string, Uint8Array>): NoteSettings {
  const notes = resolver.noteSettings(), xml = files['settings.xml'] ? strFromU8(files['settings.xml']) : '';
  return /ContinuousEndnotes"[^>]*>\s*true\s*</.test(xml) ? { ...notes, endnote: { ...notes.endnote, runOn: true } } : notes;
}

// The same settings file says whether the block that opens a page keeps its space above
// (AddParaTableSpacingAtStart). Absent = on, which is what LibreOffice writes by default.
function odfSpacingAtPageStart(files: Record<string, Uint8Array>): boolean {
  const xml = files['settings.xml'] ? strFromU8(files['settings.xml']) : '';
  return !/AddParaTableSpacingAtStart"[^>]*>false</.test(xml);
}

// The settings LibreOffice stores a Word 2013 document's layout in: the space above a
// paragraph's own page break goes with TabOverSpacing unless TabOverMargin is on (probed).
function odfBreakDropsSpace(files: Record<string, Uint8Array>): boolean {
  const xml = files['settings.xml'] ? strFromU8(files['settings.xml']) : '';
  return /TabOverSpacing"[^>]*>true</.test(xml) && !/TabOverMargin"[^>]*>true</.test(xml);
}

// Whether LibreOffice sets a line holding only the paragraph mark in its marker style; it
// uses the paragraph's own text properties there otherwise (probed).
function odfMarkerStyles(files: Record<string, Uint8Array>): boolean {
  const xml = files['settings.xml'] ? strFromU8(files['settings.xml']) : '';
  return /ApplyParagraphMarkFormatToEmptyLineAtEndOfParagraph"[^>]*>true</.test(xml);
}

// A paragraph naming no style is in `Standard`, a header's or footer's in that zone's own, as
// LibreOffice reads it (probed). A frame's or drawing's takes the family default, a note's its class's.
function nameBareParagraphs(doc: Document | null, resolver: StyleResolver): void {
  const named = (name: string) => resolver.namedAncestor(name, 'paragraph') === name;
  if (!doc || !named(DEFAULT_STYLE)) return;
  for (const tag of ['p', 'h']) for (const p of Array.from(doc.getElementsByTagNameNS(NS.text, tag))) {
    if (p.hasAttributeNS(NS.text, 'style-name')) continue;
    let up = p.parentElement;
    while (up && up.namespaceURI !== NS.draw && !['note-body', 'annotation', 'text', 'header', 'footer', 'header-left', 'footer-left', 'header-first', 'footer-first'].includes(up.localName)) up = up.parentElement;
    if (!up || up.namespaceURI === NS.draw || up.localName === 'note-body' || up.localName === 'annotation') continue;
    const zone = up.localName.startsWith('header') ? 'Header' : up.localName.startsWith('footer') ? 'Footer' : DEFAULT_STYLE;
    p.setAttributeNS(NS.text, 'text:style-name', named(zone) ? zone : DEFAULT_STYLE);
  }
}

export function importOdt(bytes: Uint8Array, convertedImages: ConvertedImages = new Map()): OdtImportResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipArchive(bytes);
  } catch {
    throw new Error(en.importError.odtArchive);
  }
  const contentBytes = files['content.xml'];
  if (!contentBytes) throw new Error(en.importError.odtContentMissing);

  const contentDoc = parseXml(strFromU8(contentBytes));
  const stylesDoc = files['styles.xml'] ? parseXml(strFromU8(files['styles.xml'])) : null;
  for (const d of [contentDoc, stylesDoc]) {
    emptyLabels(d);
    listNumberedParagraphs(d);
  }
  const resolver = new StyleResolver(contentDoc, stylesDoc);
  nameBareParagraphs(contentDoc, resolver);
  nameBareParagraphs(stylesDoc, resolver);
  resolver.gutterAtTop = /GutterAtTop"[^>]*>true</.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : '');
  resolver.tabsFromIndent = odfTabsFromIndent(files);
  const warnings = new Set<string>();
  // A 3D scene has no place among the drawings and holds no text.
  if ([contentDoc, stylesDoc].some((d) => d?.getElementsByTagNameNS(DR3D, 'scene').length)) warnings.add(WARN.drawingsRemoved);

  const body = contentDoc.getElementsByTagNameNS(NS.office, 'text')[0];
  if (!body) throw new Error(en.importError.odtNoBody);
  resolver.chapterLevels = readChapterLevels(resolver, body);
  addFurtherLists(resolver, body);

  const styleNames = new Map<string, string>();
  for (const [name, def] of resolver.namedParagraphStyles()) styleNames.set(name, displayStyleName(name, def.display));
  const charStyleNames = new Map<string, string>();
  for (const [name, def] of resolver.namedTextStyles()) charStyleNames.set(name, displayStyleName(name, def.display));
  // The document's page setup is the first section's: the master its leading block
  // uses, Standard where it names none. Blocks measure against their own section's text
  // width (a table's margins, an inline image's fit, the tab-stop suppression).
  const masters = masterPagesOf(Array.from(body.children), resolver);
  resolver.setDefaultMaster(masters.dominant);
  const first = resolver.hasMasterPage(masters.leading) ? masters.leading : null;
  // Where that master hands over, its layout governs page one and the successor's the rest,
  // as in a later section (hfSetOfMasterPage).
  const hf = resolver.masterPageHF(first);
  const body1 = hf.restPage && !hf.mirrorPair ? hf.restPage : first;
  const geo = resolver.pageGeometry(body1) ?? resolver.pageGeometry();
  const geoFirst = body1 === first ? geo : resolver.pageGeometry(first);
  resolver.pageRtl = geo?.rtl ?? false;
  resolver.physicalEdges = odfPhysicalEdges(files);
  const contentWidthCm = contentWidthOf(geo);
  const descriptions = new Map(Array.from(body.getElementsByTagNameNS(NS.text, 'user-field-decl'), (d) => [d.getAttributeNS(NS.text, 'name'), d.getAttributeNS(EDENTEXT_NS, 'description') ?? undefined]));
  const ctx: Ctx = { resolver, numberedStyles: new Map(), styleNames, usedStyles: new Set(), charStyleNames, usedCharStyles: new Set(), usedListStyles: new Set(), listEnds: new Map(), styleStarts: new Map(), warnings, seqRefNames: sequenceRefNames(body), fieldDecls: fieldDecls(body), userVars: userFieldValues(body), mergeTables: mergeTables(body), files, imageCache: new Map(), convertedImages, contentWidthCm, docContentWidthCm: contentWidthCm, leftMarginCm: geo?.margins.left ?? 0, mirrored: geo?.margins.mirrored, ...heightsOf(geo), pageRtl: geo?.rtl ?? false, rowHeightInclBorder: /MinRowHeightInclBorder"[^>]*>true</.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : ''), wrapSmall: /SurroundTextWrapSmall"[^>]*>true</.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : ''), markerStyles: odfMarkerStyles(files), masterPages: [], leadingMaster: masters.leading ?? 'Standard', masterPageStarts: [], sectionOpeners: [], sectionFlows: [], flow: NO_FLOW, openFlow: NO_FLOW, bodyBlocks: 0, openBookmarks: new Map(), pointBookmarks: new Set(), openComments: new Map(), commentReplies: odfCommentReplies(body), revisions: odfRevisions(body), openInsertions: new Map(), openFormats: new Map(), notes: [], foldMarks: false };
  ctx.outline = outlineFromOdf(resolver.chapterLevels, ctx);
  // Whole-document columns declared on the page layout instead of a
  // text:section: the body's wrappable runs are wrapped the way a section's would be.
  const pageCols = resolver.pageColumns();
  ctx.sectionCols = pageCols;
  let blocks = convertBlocks(Array.from(body.children), ctx, 'body');
  blocks.forEach(countSubListsOn);
  resolver.sectionRtl = null;
  ctx.sectionCols = null;
  if (blocks.length === 0) blocks.push({ type: 'paragraph' });
  pairAlignedFrames(blocks, Math.floor(cmToPx(contentWidthCm)));

  if (pageCols) {
    const wrapped: Node[] = [];
    pushColumnRuns(blocks, pageCols, wrapped, ctx);
    blocks = wrapped;
  }

  // The notes the walk collected, in anchor order, as the section the editor keeps at
  // the document end. Empty when the file has none, so nothing is added.
  if (ctx.notes.length) {
    blocks.push({ type: 'noteSection', content: ctx.notes.flatMap((n) => n.paragraphs.map((p, i) => ({
      type: 'note',
      attrs: { id: n.id, kind: n.kind, label: i ? null : n.label, text: i ? '' : n.text, styleName: p.styleName, ...p.attrs },
      ...(p.content.length ? { content: p.content } : {}),
    }))) });
  }

  // The zones are the first section's too; a later section carries its own setup where
  // it differs (hfSetOfMasterPage), so a chapter master's is not lost either.
  const geometry = geo;
  const edge = resolver.edgeDistancesCm(body1);
  const edgeFirst = body1 === first ? edge : resolver.edgeDistancesCm(first);

  const fonts: EmbeddedFont[] = [];
  for (const s of resolver.embeddedFontSources()) {
    const data = files[s.href];
    if (data) fonts.push({ family: s.family, weight: s.weight, style: s.style, data });
  }

  const docLangs = resolver.documentLanguage();
  const odfLang = docLangs.main ? odfFromTag(docLangs.main) : null;
  let language: DocumentLanguage | null = null;
  if (odfLang) {
    const code = codeForTag(docLangs.main!);
    if (code) {
      language = code;
    } else {
      language = NO_LANGUAGE;
      warnings.add(WARN.noDictionary(docLangs.main!));
    }
  }

  const docNumFormat = resolver.pageNumberFormat(body1);
  const zoneOf = (el: Element | null, footer = false, first = false) =>
    (el ? convertHfZone(el, ctx, first ? geoFirst : geo, bandOf(hf, footer, first), footer) : null);
  const headerFirst = zoneOf(hf.headerFirst, false, true);
  const footerFirst = zoneOf(hf.footerFirst, true, true);
  // The presence of a first-page element is the flag, even when it's empty (an empty
  // first-page zone deliberately blanks page 1 while the default fills later pages).
  const differentFirstPage = !!(hf.headerFirst || hf.footerFirst || hf.firstPageOnly);
  const differentOddEven = !!(hf.headerLeft || hf.footerLeft);
  const header = zoneOf(hf.header);
  const footer = zoneOf(hf.footer, true);
  // Odd/even is per zone in ODF: a master that gives only the footer a left variant
  // repeats its header on left pages. An element that is *there* but empty blanks it.
  const headerEven = hf.headerLeft ? zoneOf(hf.headerLeft) : differentOddEven ? header : null;
  const footerEven = hf.footerLeft ? zoneOf(hf.footerLeft, true) : differentOddEven ? footer : null;
  const lines = sectionLineNumbering(body, ctx);
  const docMarks = masterMarks(first, resolver, ctx);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const zones = { header, footer, headerFirst, footerFirst, differentFirstPage, headerEven, footerEven, differentOddEven };
  const decor: PageDecor = { ...withDocumentMarks(resolver.pageDecor(first), docMarks), border: wrapBlankZones(resolver.pageBorder(first, 'first'), zones, zonesOf(hf)) };
  const docLook: Look = { border: decor.border, marks: docMarks, lineNumbering: lines[0], rtl: geometry?.rtl ?? false };
  const sections = ctx.masterPages.map((name, i) => {
    // The look of the pages after the first, where the master hands over to one.
    const set = withFlow(hfSetOfMasterPage(name, ctx, geometry, docNumFormat, edge), ctx.sectionFlows[i], geometry?.margins ?? null, edge);
    const border = wrapBlankZones(resolver.pageBorder(name, 'rest'), set, zonesOf(resolver.masterPageHF(name)));
    const look: Look = { border, marks: masterMarks(name, resolver, ctx), lineNumbering: lines[i + 1], rtl: sectionRtlOf(name, resolver) };
    return { ...set, pageNumberStart: ctx.masterPageStarts[i] ?? null, ...ownLook(look, docLook) };
  });
  // A first-page/even zone reserves the band even if its default counterpart is empty. A
  // later section's zone counts too: it inherits the distances where it matches them.
  const hasHeader = hf.header || headerFirst || headerEven || decor.border?.blankHeader
    || sections.some((s) => s.header || s.headerFirst || s.headerEven || (s.border && s.border.blankHeader));
  const hasFooter = hf.footer || footerFirst || footerEven || decor.border?.blankFooter
    || sections.some((s) => s.footer || s.footerFirst || s.footerEven || (s.border && s.border.blankFooter));

  const result: OdtImportResult = {
    // Deeper than ODF's ten levels, LibreOffice shows a list on the tenth.
    content: clampListLevels({ type: 'doc', content: blocks }, MAX_LIST_LEVELS),
    margins: geometry?.margins ?? null,
    orientation: geometry?.orientation ?? null,
    format: geometry?.format ?? null,
    rtl: geometry?.rtl ?? false,
    decor,
    lineNumbering: lines[0],
    lineGrid: resolver.lineGrid(),
    foldMarks: ctx.foldMarks,
    hyphenate: resolver.documentHyphenation(),
    recordChanges: odfRecordChanges(body),
    recordLock: odfRecordLock(files),
    editRestriction: odfEditRestriction(files),
    pageNumbering: { format: docNumFormat, start: odfPageNumberStart(resolver, body) },
    tabIntervalCm: resolver.defaultTabInterval(),
    spacingModel: odfSpacingModel(files),
    spacingAtPageStart: odfSpacingAtPageStart(files) && (odfBreakDropsSpace(files) ? 'sections' : true),
    balanceSpaces: /BalanceSpacesAndIdeographicSpaces"[^>]*>true</.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : ''),
    justifyShrink: /JustifyLinesWithShrinking"[^>]*>true</.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : ''),
    zoneTextThrough: /^(?!.*EdentextZoneTextWraps"[^>]*>true<).*UseFormerTextWrapping"[^>]*>false</s.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : ''),
    rulesOutside: /InvertBorderSpacing"[^>]*>true</.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : ''),
    restartsAnySide: /EdentextRestartsAnySide"[^>]*>true</.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : ''),
    justifyBeforeBreak: !/DoNotJustifyLinesWithManualBreak"[^>]*>true</.test(files['settings.xml'] ? strFromU8(files['settings.xml']) : ''),
    header,
    footer,
    headerFirst,
    footerFirst,
    differentFirstPage,
    headerEven,
    footerEven,
    differentOddEven,
    hfSections: linkedSections([
      {
        ...zones, ...hfFramesOf(resolver, first, hf.restPage),
        marginsFirst: geoFirst && !same(geoFirst.margins, geo?.margins) ? geoFirst.margins : null,
        distancesFirst: edgeFirst && !same(edgeFirst, edge) ? { header: edgeFirst.top, footer: edgeFirst.bottom } : null,
      },
      ...sections,
    ]),
    headerDistanceCm: hasHeader ? edge?.top ?? null : null,
    footerDistanceCm: hasFooter ? edge?.bottom ?? null : null,
    language,
    languageOther: docLangs.other,
    languageTag: docLangs.main,
    fonts,
    styles: collectStyleSheet(resolver, ctx),
    notes: odfNotes(resolver, files),
    props: { ...odfDocProperties(files), ...withVariables(Array.from(ctx.userVars, ([name, value]) => ({ name, value, description: descriptions.get(name) }))) },
    warnings: [...warnings],
  };
  pruneImportedMarkers(result as unknown as Parameters<typeof pruneImportedMarkers>[0]);
  // A run between direction controls is a run with that embedding (utils/bidiEmbed.ts).
  const texts = [result.content, result.header, result.footer, result.headerFirst, result.footerFirst, result.headerEven, result.footerEven, result.hfSections];
  bidiControlsToAttrs(texts);
  symbolFontsToMarks(texts);
  keyDrawings([...texts, result.notes]);
  return result;
}

// ODF has no "Link to previous": every master page holds its zones. A section whose
// headers (footers) are all the previous section's, and not all empty, reads as linked,
// which is how its own export wrote it and how the next edit should treat it.
function linkedSections(sets: HfSet[]): HfSet[] {
  const same = (a: HfSet, b: HfSet, keys: readonly HfZoneKey[]) =>
    keys.some((k) => !hfIsEmpty(a[k])) && keys.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));
  return sets.map((s, i) => {
    if (!i) return s;
    const header = same(s, sets[i - 1], ['header', 'headerFirst', 'headerEven']);
    const footer = same(s, sets[i - 1], ['footer', 'footerFirst', 'footerEven']);
    return header || footer ? { ...s, ...(header ? { headerLinked: true } : {}), ...(footer ? { footerLinked: true } : {}) } : s;
  });
}

// The line numbers of each section, the first one's leading. ODF sets them for the whole
// document: a section whose paragraphs all leave them out has none, and one naming a
// number on its first paragraph begins there (applySectionText in export/odt.ts).
function sectionLineNumbering(body: Element, ctx: Ctx): LineNumbering[] {
  const all = ctx.resolver.lineNumbering();
  const found = [body, ...ctx.sectionOpeners].map(() => ({ text: [] as PropMap[], tables: [] as PropMap[] }));
  if (!all.on) return found.map(() => all);
  const openers = new Map(ctx.sectionOpeners.map((el, i) => [el, i + 1]));
  let section = 0;
  const walk = (parent: Element, table: boolean): void => {
    for (const el of Array.from(parent.children)) {
      section = openers.get(el) ?? section;
      if (el.namespaceURI === NS.text && (el.localName === 'p' || el.localName === 'h')) {
        found[section][table ? 'tables' : 'text'].push(ctx.resolver.paraProps(el.getAttributeNS(NS.text, 'style-name')));
      } else if (el.localName !== 'tracked-changes') walk(el, table || (el.namespaceURI === NS.table && el.localName === 'table'));
    }
  };
  walk(body, false);
  // Table lines are not numbered, so they only tell where a section has no other text.
  const paras = found.map(({ text, tables }) => (text.length ? text : tables));
  const numbered = paras.map((p) => !p.length || p.some((x) => x['text:number-lines'] !== 'false'));
  const begins = paras.map((p) => Number(p.find((x) => x['text:number-lines'] !== 'false')?.['text:line-number']) || 0);
  const restarts = begins.slice(1).some((n) => n > 0);
  const first = !begins[0] || (all.restart === 'page' && begins[0] > 1) ? all.restart
    : (begins[0] === 1 ? begins.length > 1 : restarts) ? 'section' : 'continuous';
  const doc = normalizeLineNumbering({ ...all, restart: first, start: begins[0] });
  return begins.map((start, i) => {
    if (!numbered[i]) return DEFAULT_LINE_NUMBERING;
    if (!i) return doc;
    // One that counts on does so whatever number the document begins at.
    if (!start && all.restart !== 'page') return numbered[0] && doc.restart === 'continuous' ? doc : all;
    return normalizeLineNumbering({ ...all, start, restart: !start || (all.restart === 'page' && start > 1) ? 'page' : 'section' });
  });
}

// The zones of a named master page — what a section past the first switches to.
function hfSetOfMasterPage(
  name: string, ctx: Ctx,
  doc: { orientation: Orientation; format: PageFormat } | null,
  docNumFormat: PageNumFormat,
  docEdge: { top: number; bottom: number } | null,
): HfSet {
  const hf = ctx.resolver.masterPageHF(name);
  // Its zones measure against the section's own page layout (`geo`, below).
  const zone = (el: Element | null, footer = false, first = false) =>
    (el ? convertHfZone(el, ctx, geo, bandOf(hf, footer, first), footer) : null);
  // Odd/even is per zone: an absent left variant repeats the default one on left pages.
  const oddEven = !!(hf.headerLeft || hf.footerLeft);
  // Its page layout is the section's own geometry; where the master hands over, that
  // layout governs the first page only and the successor's the rest.
  const geo = ctx.resolver.pageGeometry(name);
  const own = geo?.margins ?? null;
  const restGeo = hf.restPage ? ctx.resolver.pageGeometry(hf.restPage) : null;
  const rest = restGeo?.margins ?? own;
  // The paper of the layout governing the section's body. Only a section disagreeing
  // with the document carries it — matching is inheritance, as it is for the margins.
  const paper = restGeo ?? geo;
  // The page-number format rides the layout governing the body, like the margins: a
  // roman front matter is one master before the decimal body's, not a document setting.
  const numFormat = ctx.resolver.pageNumberFormat(hf.restPage ?? name);
  // The layout's own margin is the edge→zone distance, and a section's zones sit on it:
  // an index whose header starts 4cm down is not the body's 1.5cm. Matching the
  // document's is inheritance, as it is for the margins.
  const distOf = (page: string | null): HfDistances | null => {
    const e = ctx.resolver.edgeDistancesCm(page);
    return e ? { header: e.top, footer: e.bottom } : null;
  };
  const sameDist = (a: HfDistances | null, b: HfDistances | null) =>
    !!a && !!b && Math.abs(a.header - b.header) < 0.01 && Math.abs(a.footer - b.footer) < 0.01;
  const docDist = docEdge ? { header: docEdge.top, footer: docEdge.bottom } : null;
  const restDist = distOf(hf.restPage ?? name);
  const firstDist = hf.restPage ? distOf(name) : null;
  return {
    ...hfFramesOf(ctx.resolver, name, hf.restPage),
    distances: sameDist(restDist, docDist) ? null : restDist,
    distancesFirst: firstDist && !sameDist(firstDist, restDist) ? firstDist : null,
    margins: rest,
    marginsFirst: hf.restPage && !hf.mirrorPair && JSON.stringify(own) !== JSON.stringify(rest) ? own : null,
    // The section's own layout is what says which side it opens on, even where a
    // successor governs the pages after it.
    startsOn: ctx.resolver.pageStartSide(name),
    pageNumberFormat: numFormat !== docNumFormat ? numFormat : null,
    format: paper && doc && paper.format !== doc.format ? paper.format : null,
    orientation: paper && doc && paper.orientation !== doc.orientation ? paper.orientation : null,
    header: zone(hf.header),
    footer: zone(hf.footer, true),
    headerFirst: zone(hf.headerFirst, false, true),
    footerFirst: zone(hf.footerFirst, true, true),
    differentFirstPage: !!(hf.headerFirst || hf.footerFirst || hf.firstPageOnly),
    headerEven: hf.headerLeft ? zone(hf.headerLeft) : oddEven ? zone(hf.header) : null,
    footerEven: hf.footerLeft ? zone(hf.footerLeft, true) : oddEven ? zone(hf.footer, true) : null,
    differentOddEven: oddEven,
  };
}

// Which zones a master page has, blank or not.
const zonesOf = (hf: ReturnType<StyleResolver['masterPageHF']>) => ({
  header: !!(hf.header || hf.headerFirst || hf.headerLeft), footer: !!(hf.footer || hf.footerFirst || hf.footerLeft),
});

// The space (cm) a zone's area adds to its content, toward the body and below a footer's
// text: its first page's layout's where that page has zones of its own.
function bandOf(hf: ReturnType<StyleResolver['masterPageHF']>, footer: boolean, first: boolean): { gap: number; below: number } {
  if (!footer) return { gap: first ? hf.headerFirstBandCm : hf.headerBandCm, below: 0 };
  return first ? { gap: hf.footerFirstBandCm, below: hf.footerFirstPadCm } : { gap: hf.footerBandCm, below: hf.footerPadCm };
}

// A master page's framed header/footer areas (HfFrame), from the layout of the pages after
// its first where it hands over, and the first page's own where those differ.
function hfFramesOf(resolver: StyleResolver, name: string | null, restPage: string | null): Pick<HfSet, 'frames' | 'framesFirst'> {
  const of = (page: string | null): HfFrames | null => {
    const props = resolver.hfFrameProps(page);
    const frame = (el: Element | null, gapSide: 'bottom' | 'top'): HfFrame | null => {
      if (!el) return null;
      const attr = (n: string) => el.getAttributeNS(NS.fo, n);
      const side = (s: string) => {
        const b = borderAttrFromOdf(attr(`border-${s}`) ?? attr('border'), false);
        return b === 'none' ? null : b;
      };
      const cm = (v: number | null) => Math.round((v ?? 0) * 1000) / 1000;
      const pad = (s: string) => cm(lengthToCm(attr(`padding-${s}`)) ?? lengthToCm(attr('padding')));
      return {
        border: { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') },
        padding: { top: pad('top'), right: pad('right'), bottom: pad('bottom'), left: pad('left') },
        gap: cm(lengthToCm(attr(`margin-${gapSide}`))),
        ...(el.getAttributeNS(NS.style, 'dynamic-spacing') === 'true' ? { dynamic: true } : {}),
        ...(/^#[0-9a-f]{6}$/i.test(attr('background-color') ?? '') ? { background: attr('background-color')!.toUpperCase() } : {}),
      };
    };
    const header = frame(props.header, 'bottom');
    const footer = frame(props.footer, 'top');
    return header || footer ? { header, footer } : null;
  };
  const frames = of(restPage ?? name);
  const first = restPage ? of(name) : frames;
  // An unframed first page is `{}`: null would inherit the frames of the pages after it.
  return { frames, framesFirst: JSON.stringify(first) !== JSON.stringify(frames) ? first ?? {} : null };
}

// A header/footer zone → a zone doc, through the body's block converter at the section's
// text width. `band` is the zone's own gap to the body, which rides the spacing of the block
// facing the body, and a footer's padding below its text, that of its last one. The **last**
// paragraph's own margin-bottom is not part of the band — probed: a header of one 10pt
// line with a 12mm bottom margin puts the body at min-height, and a footer's is dropped
// the same way, while every margin *between* two of its paragraphs counts in full.
function convertHfZone(zoneEl: Element, ctx: Ctx, geo: ReturnType<StyleResolver['pageGeometry']>, band = { gap: 0, below: 0 }, footer = false): HfDoc {
  const zoneCtx: Ctx = {
    ...ctx, zone: true, contentWidthCm: contentWidthOf(geo), leftMarginCm: geo?.margins.left ?? ctx.leftMarginCm, ...heightsOf(geo), foldMarks: false,
    openBookmarks: new Map(), pointBookmarks: new Set(), openComments: new Map(), openInsertions: new Map(), openFormats: new Map(), revisions: odfRevisions(zoneEl),
  };
  ctx.resolver.sectionRtl = geo?.rtl ?? null;
  const blocks = convertBlocks(Array.from(zoneEl.children), zoneCtx, 'zone');
  ctx.resolver.sectionRtl = null;
  if (zoneCtx.foldMarks) ctx.foldMarks = true;
  const zone: HfDoc = { type: 'doc', content: blocks };
  if (hfIsEmpty(zone)) return null;
  const paras = Array.from(zoneEl.children).filter((c) => c.namespaceURI === NS.text && (c.localName === 'p' || c.localName === 'h'));
  const margin = (p: Element | undefined, side: string) =>
    snapPt(lengthToPt(ctx.resolver.paraProps(p?.getAttributeNS(NS.text, 'style-name') ?? null)[`fo:margin-${side}`]) ?? 0);
  const [bandPt, belowPt] = [band.gap, band.below].map((cm) => snapPt((cm / 2.54) * 72));
  const first = blocks[0];
  let last = blocks[blocks.length - 1];
  while (/^(bulletList|orderedList|listItem)$/.test(last?.type ?? '') && last.content?.length) last = last.content[last.content.length - 1];
  const isText = (b: Node | undefined) => b?.type === 'paragraph' || b?.type === 'heading';
  if (footer && isText(first) && bandPt) {
    first.attrs = { ...first.attrs, spaceBefore: snapPt(margin(paras[0], 'top') + bandPt) };
  }
  if (isText(last)) {
    const after = footer ? belowPt : bandPt;
    if (after || margin(zoneTail(zoneEl) ?? undefined, 'bottom')) last.attrs = { ...last.attrs, spaceAfter: after };
  }
  return zone;
}

// The text width of a page setup; the ODF default page where the file declares none.
// The side margins of the <text:section>s around a block (cm) and the page values our own
// export adds; `name` is that export's, one section even where its margins are the page's.
type Flow = { left: number; right: number; name: string; own?: ReturnType<StyleResolver['sectionPageValues']> };
const NO_FLOW: Flow = { left: 0, right: 0, name: '' };
const sameFlow = (a: Flow, b: Flow) => a.name === b.name && Math.abs(a.left - b.left) < 0.005 && Math.abs(a.right - b.right) < 0.005;
const FLOW_NAME = new RegExp(`^${FLOW_SECTION_NAME}\\d+`);

function flowOf(el: Element, ctx: Ctx): Flow {
  const own = ctx.resolver.sectionPageValues(el.getAttributeNS(NS.text, 'style-name'));
  const name = FLOW_NAME.exec(el.getAttributeNS(NS.text, 'name') ?? '')?.[0];
  if (!name && !own.left && !own.right) return ctx.flow;
  return { left: ctx.flow.left + own.left, right: ctx.flow.right + own.right, name: name ?? ctx.flow.name, own: name ? own : ctx.flow.own };
}

// Whether nothing stands before `el` in the body: a section there is the document's first,
// whose margins are the page's, so its own are not read.
function leadsBody(el: Element): boolean {
  for (let n: Element | null = el; n && n.localName !== 'text'; n = n.parentElement) {
    for (let p = n.previousElementSibling; p; p = p.previousElementSibling) {
      if (/^(p|h|list|table|section|table-of-content|.*-index|bibliography)$/.test(p.localName)) return false;
    }
  }
  return true;
}

/** Opens a section at `el` on the pages of `master`, and measures from there against it. */
function openSection(el: Element, master: string, start: number | null, ctx: Ctx, continuous = false): void {
  ctx.masterPages.push(master);
  ctx.sectionOpeners.push(el);
  ctx.masterPageStarts.push(start);
  ctx.sectionFlows.push({ flow: ctx.flow, continuous });
  ctx.openFlow = ctx.flow;
  const geo = ctx.resolver.pageGeometry(master);
  ctx.resolver.sectionRtl = sectionRtlOf(master, ctx.resolver);
  if (!geo) return;
  const { left, right } = ctx.flow;
  ctx.contentWidthCm = contentWidthOf(geo) - left - right;
  ctx.leftMarginCm = geo.margins.left + left;
  ctx.mirrored = geo.margins.mirrored;
  Object.assign(ctx, heightsOf(geo));
  ctx.rightMarginCm += right;
}

// The set of a section inside <text:section> margins: its pages' with those added. One that
// goes on on its page has no first page of its own.
function withFlow(set: HfSet, { flow, continuous }: { flow: Flow; continuous: boolean }, page: PageMargins | null, edge: { top: number; bottom: number } | null): HfSet {
  const own = flow.own;
  const wide = (m: PageMargins | null | undefined) => (m ? {
    ...m, left: roundCm(m.left + flow.left), right: roundCm(m.right + flow.right),
    top: roundCm(own?.['margin-top'] ?? m.top), bottom: roundCm(own?.['margin-bottom'] ?? m.bottom),
  } : m);
  const plain = !flow.left && !flow.right && !own;
  const out = plain ? set : { ...set, margins: wide(set.margins ?? page), marginsFirst: wide(set.marginsFirst) };
  if (!continuous) return out;
  const header = own?.['header-distance'], footer = own?.['footer-distance'];
  return {
    ...out, ...(header != null || footer != null ? { distances: { header: roundCm(header ?? edge?.top ?? 0), footer: roundCm(footer ?? edge?.bottom ?? 0) } } : {}),
    marginsFirst: null, distancesFirst: null, framesFirst: null, startsOn: null, headerFirst: null, footerFirst: null, differentFirstPage: false,
  };
}
const roundCm = (v: number) => Math.round(v * 1000) / 1000;

function heightsOf(geo: { margins: PageMargins; orientation: Orientation; format: PageFormat } | null): { pageHeightCm: number; textHeightCm: number; rightMarginCm: number } {
  const h = pageDimsCm(geo?.format ?? 'A4', geo?.orientation ?? 'portrait').h;
  return { pageHeightCm: h, textHeightCm: h - (geo ? geo.margins.top + geo.margins.bottom : 2 * 2), rightMarginCm: geo?.margins.right ?? 2.12 };
}

function contentWidthOf(geo: { margins: PageMargins; orientation: Orientation; format: PageFormat } | null): number {
  return geo
    ? pageDimsCm(geo.format, geo.orientation).w - geo.margins.left - geo.margins.right
    : pageDimsCm('A4', 'portrait').w - 2 * 2.12;
}

// The document's first page number: ODF has no document-level start, so LibreOffice puts
// `style:page-number` on the first paragraph's own style.
// One that switches master page behind a block that is no paragraph (an index, a table)
// opens the next section, whose restart it is.
function odfPageNumberStart(resolver: StyleResolver, body: Element): number {
  const first = firstParagraph(body);
  const style = first?.getAttributeNS(NS.text, 'style-name');
  const n = style ? Number(resolver.paraProps(style)['style:page-number']) : NaN;
  if (!Number.isFinite(n) || (resolver.masterPageOf(style!) && contentBefore(first!, body))) return 1;
  return clampPageStart(n);
}

// Whether a block of the body precedes `el` (the declarations ahead of the text do not).
function contentBefore(el: Element, body: Element): boolean {
  for (let node: Element | null = el; node && node !== body; node = node.parentElement) {
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (!isPrelude(sib)) return true;
    }
  }
  return false;
}

// What office:text may hold ahead of its first block without being one: declarations, the
// tracked-changes registry, shapes anchored to a page (and a section, its link).
function isPrelude(el: Element): boolean {
  if (el.namespaceURI === NS.office) return el.localName === 'forms';
  if (el.namespaceURI === NS.draw) return el.getAttributeNS(NS.text, 'anchor-type') === 'page';
  return el.namespaceURI === NS.text && /-decls$|^tracked-changes$|-mark-file$|-source$/.test(el.localName);
}

// The first paragraph in document order, wherever the body keeps it (a section, a list,
// a table) — past the tracked-changes registry, whose paragraphs are deleted text.
function firstParagraph(el: Element): Element | null {
  for (const child of Array.from(el.children)) {
    if (child.namespaceURI === NS.text && child.localName === 'tracked-changes') continue;
    if (child.namespaceURI === NS.text && (child.localName === 'p' || child.localName === 'h')) return child;
    const inner = firstParagraph(child);
    if (inner) return inner;
  }
  return null;
}

// meta.xml → the document's descriptive properties (LibreOffice's File ▸ Properties).
function odfDocProperties(files: Record<string, Uint8Array>): DocProperties {
  const bytes = files['meta.xml'];
  if (!bytes) return { ...EMPTY_DOC_PROPERTIES };
  let doc: Document;
  try { doc = parseXml(strFromU8(bytes)); } catch { return { ...EMPTY_DOC_PROPERTIES }; }
  const text = (ns: string, name: string) =>
    doc.getElementsByTagNameNS(ns, name)[0]?.textContent?.trim() ?? '';
  return {
    title: text(NS.dc, 'title'),
    subject: text(NS.dc, 'subject'),
    // dc:creator is who saved it last, meta:initial-creator who started it.
    author: text(NS.dc, 'creator') || text(NS.meta, 'initial-creator'),
    keywords: Array.from(doc.getElementsByTagNameNS(NS.meta, 'keyword'))
      .map(k => k.textContent?.trim() ?? '').filter(Boolean).join(', '),
    description: text(NS.dc, 'description'),
    ...withCustom(Array.from(doc.getElementsByTagNameNS(NS.meta, 'user-defined')).map((e) =>
      customPropFromOdf(e.getAttributeNS(NS.meta, 'name') ?? '', e.getAttributeNS(NS.meta, 'value-type'), e.textContent ?? ''))),
  };
}

function odfGenerator(files: Record<string, Uint8Array>): string {
  if (!files['meta.xml']) return '';
  try { return parseXml(strFromU8(files['meta.xml'])).getElementsByTagNameNS(NS.meta, 'generator')[0]?.textContent?.trim() ?? ''; } catch { return ''; }
}

// Whether tab stops count from the paragraph's indent: LibreOffice's default, also where the
// setting is absent. This editor counts from the text margin and left the setting out of
// files whose generator is its own.
function odfTabsFromIndent(files: Record<string, Uint8Array>): boolean {
  const set = /TabsRelativeToIndent"[^>]*>\s*(true|false)\s*</.exec(files['settings.xml'] ? strFromU8(files['settings.xml']) : '');
  return set ? set[1] === 'true' : ![GENERATOR, 'odf-kit'].includes(odfGenerator(files));
}

// LibreOffice before 26.2 and OpenOffice have no logical alignment and write the physical
// left and right as start and end; so did this editor, which now writes neither.
function odfPhysicalEdges(files: Record<string, Uint8Array>): boolean {
  const gen = odfGenerator(files);
  if (gen === GENERATOR || /^OpenOffice/.test(gen)) return true;
  const lo = /^LibreOffice(?:Dev)?\/(\d+)\.(\d+)/.exec(gen);
  return !!lo && (Number(lo[1]) < 26 || (Number(lo[1]) === 26 && Number(lo[2]) < 2));
}

// The space of no width an empty label is written with (levelLabelAttrs) is no part of it.
function emptyLabels(doc: Document | null): void {
  for (const def of doc?.getElementsByTagNameNS(NS.text, 'list-level-style-number') ?? []) {
    for (const a of [...def.attributes]) if (a.value === EMPTY_LABEL) a.value = '';
  }
}

// ODF's other way to write a list, one <text:numbered-paragraph> per item with its level:
// rewritten as the nested <text:list> it stands for. Neighbours of one list share it.
function listNumberedParagraphs(doc: Document | null): void {
  for (const first of Array.from(doc?.getElementsByTagNameNS(NS.text, 'numbered-paragraph') ?? [])) {
    if (!first.parentNode) continue;
    const make = (name: string) => doc!.createElementNS(NS.text, `text:${name}`);
    const own = (el: Element, name: string) => el.getAttributeNS(NS.text, name) ?? '';
    const root = make('list');
    if (own(first, 'style-name')) root.setAttributeNS(NS.text, 'text:style-name', own(first, 'style-name'));
    if (own(first, 'continue-numbering')) root.setAttributeNS(NS.text, 'text:continue-numbering', own(first, 'continue-numbering'));
    first.before(root);
    for (let el: Element | null = first; el?.localName === 'numbered-paragraph'; el = root.nextElementSibling) {
      if (el !== first && ['list-id', 'style-name'].some((a) => own(el!, a) !== own(first, a))) break;
      let list = root;
      for (let level = Math.min(10, parseInt(own(el, 'level'), 10) || 1); level > 1; level--) {
        const item = list.lastElementChild ?? list.appendChild(make('list-item'));
        const inner = item.lastElementChild;
        list = inner?.localName === 'list' ? inner : item.appendChild(make('list'));
      }
      const item = list.appendChild(make('list-item'));
      if (own(el, 'start-value')) item.setAttributeNS(NS.text, 'text:start-value', own(el, 'start-value'));
      item.append(...Array.from(el.childNodes));
      el.remove();
    }
  }
}

function parseXml(xml: string): Document {
  return parseImportXml(xml, 'odt');
}

// ---- block conversion -----------------------------------------------------------

// Block types a columns section (columns.ts) can contain.
const COLUMNS_ALLOWED = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'table']);

// Wrap a multi-column region's converted blocks into columns nodes: maximal runs of
// allowed types become one node each; anything else is emitted between the runs at
// top level — with a warning, except columns nodes (they keep their own layout).
function pushColumnRuns(inner: Node[], cols: OdfColumns, out: Node[], ctx: Ctx): void {
  let count = cols.count;
  if (count > MAX_COLUMN_COUNT) {
    ctx.warnings.add(WARN.columnsReduced);
    count = MAX_COLUMN_COUNT;
  }
  const widths = count === cols.count ? cols.widthsIn(ctx.contentWidthCm) : null;
  const gapCm = firstGapCm(widths) ?? cols.gapCm;
  let run: Node[] = [];
  const flush = () => {
    if (run.length) out.push({ type: 'columns', attrs: { count, gapCm, ...(cols.separator ? { separator: true } : {}), ...(widths ? { widths } : {}) }, content: run });
    run = [];
  };
  for (const block of inner) {
    if (COLUMNS_ALLOWED.has(block.type)) {
      run.push(block);
    } else if (block.type === 'tableOfContents') {
      // An index flows through the section's columns on its own.
      flush();
      const a = block.attrs ?? {};
      block.attrs = { ...a, columns: a.columns ?? count, columnGapCm: a.columnGapCm ?? gapCm, ...(widths ? { columnWidths: widths } : {}) };
      out.push(block);
    } else {
      if (block.type !== 'columns') {
        ctx.warnings.add(WARN.movedOutOfColumns);
      }
      flush();
      out.push(block);
    }
  }
  flush();
}

// A style that hides an empty paragraph hides its line: the paragraph keeps it as a
// hidden mark. One with text keeps it on the text (hiddenText.ts). A hidden *heading*
// stays shown: the running head's chapter field reads the outline.
function hiddenParagraph(el: Element, ctx: Ctx): boolean {
  if (el.localName !== 'p' || el.textContent || el.firstElementChild) return false;
  return ctx.resolver.paraTextProps(el.getAttributeNS(NS.text, 'style-name'))['text:display'] === 'none';
}

const blocksOf = ({ parts, ...node }: Node): Node[] => parts ?? [node];

const isListNode = (n: Node | undefined): n is Node => n?.type === 'bulletList' || n?.type === 'orderedList';

// A block that stood in a list below the blocks before it goes back there: into the list
// that follows, whose first item without a line of its own is the rest of its item.
function sinkParts(blocks: Node[]): Node[] {
  const into = (list: Node, block: Node[], lists: Node[], rest = false) => {
    const first = list.content![0], opens = isListNode(first?.content?.[0]);
    if (lists.length > 1) {
      if (!opens) list.content!.unshift({ type: 'listItem', content: [{ ...lists[1], content: [] }] });
      into(list.content![0].content![0], block, lists.slice(1), rest);
    } else if (opens || (rest && first)) first.content!.unshift(...block);
    else list.content!.unshift({ type: 'listItem', content: block });
  };
  for (let i = blocks.length - 1; i >= 0; i--) {
    const { shift, lists, rest, ...block } = blocks[i], item: Node[] = [block];
    if (!shift || shift < 0 || !lists) continue;
    while (blocks[i + 1]?.further) item.push(...blocks.splice(i + 1, 1));
    if (blocks[i + 1]?.type !== lists[0].type) blocks.splice(i + 1, 0, { ...lists[0], content: [] });
    into(blocks[i + 1], item, lists, rest);
    blocks.splice(i, 1);
  }
  return blocks;
}

// The first item of a list whose block stood in a list above it parts the list: what
// follows is the rest of that block's item.
function risingPart(list: Node): { before: Node; block: Node; rest: Node[] } | null {
  const at = isListNode(list) ? list.content!.findIndex((item) => (item.content?.[0]?.shift ?? 0) < 0) : -1;
  if (at < 0) return null;
  const [block, ...rest] = list.content![at].content!, after = list.content!.slice(at + 1);
  const { start: _start, continueNumbering: _on, ...attrs } = list.attrs ?? {};
  const { shift, ...bare } = block;
  return {
    before: { ...list, content: list.content!.slice(0, at) },
    block: shift === -1 ? bare : { ...bare, shift: shift! + 1 },
    rest: [...rest, ...(after.length ? [{ ...list, ...(list.attrs ? { attrs } : {}), content: after }] : [])],
  };
}

// The same at the outermost level, where the block leaves the list for the text.
function raiseParts(lists: Node[]): Node[] {
  return lists.flatMap((list) => {
    const cut = risingPart(list);
    if (!cut) return [list];
    const { shift: _left, listEnd, ...block } = cut.block;
    return [...(cut.before.content!.length ? [cut.before] : []), ...(listEnd ? [] : [block]), ...raiseParts(cut.rest)];
  });
}

// Marks the block that opens the section pushed at `index`, or takes that section back where
// the element left no block that can, or opened one on a master page of its own.
function keepFlowSection(block: Node | undefined, index: number, before: Flow, ctx: Ctx): void {
  const own = ctx.masterPages.length === index + 1;
  if (own && block && /^(paragraph|heading|table|tableOfContents)$/.test(block.type)) {
    block.attrs = { ...block.attrs, sectionBreak: true };
    return;
  }
  for (const list of [ctx.masterPages, ctx.sectionOpeners, ctx.masterPageStarts, ctx.sectionFlows]) list.splice(index, 1);
  if (own) ctx.openFlow = before;
}

function convertBlocks(elements: Element[], ctx: Ctx, kind: BlockKind, boldByDefault = false): Node[] {
  const out: Node[] = [];

  // A page-anchored frame is out of the text flow: it rides a paragraph of its own,
  // which collapses to nothing (editor.css). In a cell there is no page corner to place
  // it from, so it stays the ordinary floating frame the wrap rules made of it.
  const hoistPageFrames = (block: Node | null): Node | null => {
    const frames = (block?.content ?? []).filter(n => n.type === 'image' && n.attrs?.anchorPage);
    if (!block || !frames.length) return block;
    if (kind !== 'body') {
      for (const f of frames) delete f.attrs!.anchorPage;
      return block;
    }
    // A paragraph holding nothing else already is that paragraph, as the export writes it.
    if (frames.length === 1 && block.type === 'paragraph' && block.content!.length === 1) return block;
    block.content = block.content!.filter(n => !frames.includes(n));
    for (const f of frames) out.push({ type: 'paragraph', content: [f] });
    return block;
  };

  for (const el of elements) {
    // Entering or leaving a <text:section> with margins of its own opens a section that goes
    // on on the page, unless the block names a master page (then that is the one it opens).
    const at = out.length, sections = ctx.masterPages.length;
    const flows = kind === 'body' && el.localName !== 'section' && !sameFlow(ctx.flow, ctx.openFlow);
    const before = ctx.openFlow;
    if (flows) openSection(el, ctx.masterPages[sections - 1] ?? ctx.leadingMaster, null, ctx, true);
    if (el.namespaceURI === NS.text) {
      if (el.localName === 'p' || el.localName === 'h') {
        const hiddenMark = hiddenParagraph(el, ctx);
        for (const part of blocksOf(convertParaLike(el, ctx, kind, boldByDefault))) {
          if (hiddenMark && part.type === 'paragraph') part.attrs = { ...part.attrs, hiddenMark: true };
          const block = hoistPageFrames(part);
          if (block) out.push(block);
        }
      } else if (el.localName === 'list') {
        // Chapter numbering wrapping only headings is no real list — unwrap it to plain
        // headings instead of empty nested list levels.
        const headingEls = outlineHeadingEls(el, ctx.resolver);
        if (headingEls) {
          for (const h of headingEls) out.push(...blocksOf(convertParaLike(h, ctx, kind, boldByDefault)));
        } else {
          for (const list of raiseParts(convertList(el, ctx, null, 1, false, ROOT_ORDERED_CYCLE, !isChapterList(el, ctx.resolver)))) {
            for (const part of liftListTables(list, true, ctx.styleStarts)) out.push(isListNode(part) ? keepContinuation(out, part, ctx, el) : part);
          }
        }
      } else if (el.localName === 'section') {
        const cols = ctx.resolver.sectionColumns(el.getAttributeNS(NS.text, 'style-name'));
        const outerCols = ctx.sectionCols, outerFlow = ctx.flow;
        if (kind === 'body' && cols) ctx.sectionCols = cols;
        if (kind === 'body' && !leadsBody(el)) ctx.flow = flowOf(el, ctx);
        let inner: Node[];
        try { inner = convertBlocks(Array.from(el.children), ctx, kind, boldByDefault); } finally { ctx.sectionCols = outerCols; ctx.flow = outerFlow; }
        // A linked section (a master document's subdocument) keeps its source on its blocks.
        const source = kind === 'body' && !cols ? sectionSource(el) : null;
        if (kind === 'body' && cols) pushColumnRuns(inner, cols, out, ctx);
        else out.push(...(source ? withLink(inner, source) : inner));
      } else if (ODF_INDEX_KIND[el.localName] && kind === 'body') {
        // A generated contents / list of figures / list of tables → a tableOfContents
        // node of that family (regenerated live).
        out.push(convertToc(el, ctx, ODF_INDEX_KIND[el.localName]!));
      } else if (/-index$|^table-of-content$|^bibliography$/.test(el.localName)) {
        // Other generated indexes (bibliography, …) or a TOC nested in a cell: keep the
        // rendered text from index-body.
        const indexBody = el.getElementsByTagNameNS(NS.text, 'index-body')[0];
        if (indexBody) out.push(...convertBlocks(Array.from(indexBody.children), ctx, kind, boldByDefault));
      }
      // tracked-changes registry, decls, soft-page-break, … → no visual content
    } else if (el.namespaceURI === NS.table && el.localName === 'table') {
      if (kind === 'cell' && ctx.cellWidthCm != null) {
        const outerCm = ctx.contentWidthCm;
        ctx.contentWidthCm = ctx.cellWidthCm;
        try {
          const table = convertTable(el, ctx);
          if (table) out.push(table);
        } finally { ctx.contentWidthCm = outerCm; }
      } else if (kind === 'body' || kind === 'zone') {
        // Before the conversion: a section the table opens may have a text width of its
        // own, which is what its columns are measured against.
        const flow = tableSectionFlow(el, ctx);
        // A table in a columns section fills its column, so it is measured against one.
        const cols = kind === 'body' ? ctx.sectionCols : null;
        const outerCm = ctx.contentWidthCm;
        if (cols) ctx.contentWidthCm = (outerCm - cols.gapCm * (cols.count - 1)) / cols.count;
        let table: Node | null;
        try { table = convertTable(el, ctx); } finally { ctx.contentWidthCm = outerCm; }
        if (table) {
          if (flow) table.attrs = { ...(table.attrs ?? {}), ...flow };
          out.push(table);
        }
      }
    } else if (el.namespaceURI === NS.draw) {
      const conv = convertDrawElement(el, ctx);
      // A frame at block level (rare — ODF allows one straight under office:text)
      // → wrapped in a paragraph, which is where an inline node has to live.
      const frames = conv?.group ?? [conv?.inline ?? conv?.block].filter((n): n is Node => !!n);
      if (frames.length) out.push({ type: 'paragraph', content: frames });
    }
    if (flows) keepFlowSection(firstBlockJson(out[at]), sections, before, ctx);
  }
  // A block's own "break after" becomes the next block's break before — the same page
  // break, and the only one the editor stores. A trailing one has nothing left to break,
  // and only a paragraph, heading or table carries the attr (pageBreak.ts).
  for (let i = 0; i < out.length; i++) {
    const after = out[i].attrs?.breakAfter;
    if (after !== 'page' && after !== 'column') continue;
    delete out[i].attrs!.breakAfter;
    const next = out[i + 1];
    if (next && (next.type === 'paragraph' || next.type === 'heading' || (next.type === 'table' && after === 'page'))) {
      next.attrs = { ...next.attrs, breakBefore: after };
    }
  }
  return settleListSpacing(sinkParts(out));
}

// A <text:table-of-content> → a tableOfContents node. Its entries (text + level + page)
// are the cached index-body, shown as saved until the index is updated.
const ODF_INDEX_KIND: Record<string, IndexKind | undefined> = {
  'table-of-content': 'toc', 'illustration-index': 'figures', 'table-index': 'tables',
  'alphabetical-index': 'alphabetical', 'bibliography': 'bibliography',
};

// A <text:bibliography-mark> → a citation. Its non-empty text: attributes other than the
// identifier and the type are the source's fields, whatever the file happens to name.
// LibreOffice's DOCX reader leaves a Word CITATION field's code as the identifier and its
// result as the title: the tag is the source's name, and the result no field of it.
function bibEntryFromMark(el: Element): Node | null {
  const raw = (el.getAttributeNS(NS.text, 'identifier') ?? '').trim();
  const code = /^CITATION\s+("[^"]+"|\S+)/i.exec(raw);
  const identifier = code ? code[1].replace(/^"|"$/g, '').trim() : raw;
  if (!identifier) return null;
  const fields: Record<string, string> = {};
  for (const a of Array.from(el.attributes)) {
    if (a.namespaceURI !== NS.text || a.localName === 'identifier' || a.localName === 'bibliography-type') continue;
    if (code && a.value.trim() === (el.textContent ?? '').trim()) continue;
    if (a.value.trim()) fields[a.localName] = a.value;
  }
  const type = el.getAttributeNS(NS.text, 'bibliography-type') ?? '';
  return {
    type: 'bibliographyEntry',
    attrs: { identifier, type: isBibType(type) ? type : 'misc', fields, text: el.textContent ?? '' },
  };
}

function convertToc(el: Element, ctx: Ctx, indexKind: IndexKind): Node {
  // Before the rest: a section the index opens may have a text width of its own, which
  // is what the entries' tab stop is measured against.
  const flow = indexSectionFlow(el, ctx);
  // The file's own heading ("Inhalt", "Sommaire", …), so a reopened index keeps its name.
  // No <text:index-title> means the index really has none — its heading is an ordinary
  // paragraph above it, and adding ours would double it.
  const titleEl = el.getElementsByTagNameNS(NS.text, 'index-title')[0];
  const title = titleEl ? tocEntryTextAndPage(titleEl, false).text : '';
  // Its named style, unless that is only the default one (this export's own title look).
  const titlePara = titleEl?.getElementsByTagNameNS(NS.text, 'p')[0];
  const titleNamed = title ? ctx.resolver.namedAncestor(titlePara?.getAttributeNS(NS.text, 'style-name') ?? null) : null;
  const titleStyle = titleNamed && (ctx.styleNames.get(titleNamed) ?? titleNamed);
  const family = el.localName;
  const source = el.getElementsByTagNameNS(NS.text, `${family}-source`)[0];
  const depth = Number(source?.getAttributeNS(NS.text, 'outline-level'));
  let maxLevel = depth >= 1 ? Math.min(MAX_HEADING_LEVEL, depth) : MAX_HEADING_LEVEL;
  // The fill between an entry and its page number. A template that declares the stop but
  // no leader-char means the gap really is empty (Word's TOC \p " " does the same); only
  // an index with no template at all falls back to dots.
  const stop = source ? pageStop(source) : undefined;
  const leader = source ? normalizeLeader(stop?.getAttributeNS(NS.style, 'leader-char')) : '.';
  // Where the page number ends: the entry template's own stop, else the right stop of
  // the paragraph style its entries use. Word and LibreOffice both put it short of the
  // text width in some templates, and the number then hangs 45mm out of place.
  const templates = Array.from(source?.getElementsByTagNameNS(NS.text, `${family}-entry-template`) ?? []);
  // LibreOffice opens an alphabetical index with its separator template (the letter
  // rows), which names no page number; the first entry level says whether the rows do.
  const template = templates.find((t) => t.getAttributeNS(NS.text, 'outline-level') !== 'separator') ?? templates[0];
  const stopOf = (tpl: Element | undefined, own = tpl && pageStop(tpl)) => lengthToCm(own?.getAttributeNS(NS.style, 'position'))
    ?? [...ctx.resolver.tabStops(tpl?.getAttributeNS(NS.text, 'style-name') ?? null)].reverse().find((t) => t.align === 'right')?.pos ?? null;
  // A stop at the column's end is the attr's own default (null = the text width).
  // The entry styles are one set per document, so an index in a section of other
  // margins carries the document's stop; per-index entry styles would name its own.
  const atEnd = (pos: number) => [ctx.contentWidthCm, ctx.docContentWidthCm].some((w) => Math.abs(pos - w) < 0.05);
  const first = stopOf(template, stop);
  const tabPosCm = first == null || atEnd(first) ? null : first;
  // A contents' additional styles, each group at its level, and whether entries link.
  const tocOwn: Record<string, unknown> = {};
  let listed: { style: string; level: number }[] = [];
  if (indexKind === 'toc' && source) {
    if (source.getAttributeNS(NS.text, 'use-index-source-styles') === 'true') {
      const styles: { style: string; level: number }[] = [];
      for (const g of Array.from(source.getElementsByTagNameNS(NS.text, 'index-source-styles'))) {
        const level = Number(g.getAttributeNS(NS.text, 'outline-level')) || 1;
        for (const st of Array.from(g.getElementsByTagNameNS(NS.text, 'index-source-style'))) {
          const raw = st.getAttributeNS(NS.text, 'style-name');
          if (!raw) continue;
          const named = ctx.resolver.namedAncestor(raw) ?? raw;
          ctx.usedStyles.add(named);
          styles.push({ style: ctx.styleNames.get(named) ?? named, level });
        }
      }
      listed = styles;
    }
    // Without the outline, the heading styles named at their own level are its range.
    if (source.getAttributeNS(NS.text, 'use-outline-level') === 'false') {
      const own = listed.filter((s) => s.style === `Heading ${s.level}`).map((s) => s.level).sort((x, y) => x - y);
      maxLevel = own.length && own.every((l, i) => l === own[0] + i) ? own[own.length - 1] : 0;
      if (maxLevel) listed = listed.filter((s) => s.style !== `Heading ${s.level}`);
      if (own[0] > 1 && maxLevel) tocOwn.minLevel = own[0];
      tocOwn.outline = false;
    }
    if (listed.length) tocOwn.sourceStyles = listed;
    if (template && !template.getElementsByTagNameNS(NS.text, 'index-entry-link-start')[0]) tocOwn.links = false;
  }
  const deepest = Math.max(maxLevel, ...listed.map((s) => s.level)) || MAX_HEADING_LEVEL;
  // Each level's own paragraph style: the entry rows carry its name, so the document
  // stylesheet gives them the file's indent, spacing and font instead of our defaults.
  const levelStyles: (string | null)[] = [];
  for (const tpl of templates) {
    // A caption index has one level and declares no text:outline-level.
    const level = Number(tpl.getAttributeNS(NS.text, 'outline-level')) || 1;
    const named = ctx.resolver.namedAncestor(tpl.getAttributeNS(NS.text, 'style-name'));
    if (!(level >= 1) || level > deepest || !named) continue;
    const display = ctx.styleNames.get(named) ?? named;
    // An entry template resolving to the default style names no style of its own.
    if (display === DEFAULT_STYLE) continue;
    ctx.usedStyles.add(named);
    levelStyles[level - 1] = display;
  }
  // The attr defaults stay implicit, as everywhere else: '.' is the leader a fresh index
  // has, and a null stop is the end of the column. `leader: null` is not the default — it
  // is an index whose rows deliberately have no fill.
  // A caption index lists the counter it names; only another than its family's is kept.
  const seqName = source?.getAttributeNS(NS.text, 'caption-sequence-name');
  const seqCat = seqName ? seqCategoryFromName(seqName) : null;
  const seqOwn = seqCat && seqCat !== (indexKind === 'tables' ? 'table' : 'figure') && indexKind !== 'toc' ? { seqCategory: seqCat } : {};
  const bareOwn = seqName && source?.getAttributeNS(NS.text, 'caption-sequence-format') === 'caption' ? { fieldSwitches: '\\a' } : {};
  // The switches this program sent along; elsewhere, whether marked entries are listed.
  const marks = indexKind === 'toc' && source?.getAttributeNS(NS.text, 'use-index-marks') !== 'false'
    && ['toc-mark', 'toc-mark-start'].some((n) => el.ownerDocument.getElementsByTagNameNS(NS.text, n).length);
  const switches = [bareOwn.fieldSwitches, (indexKind === 'alphabetical' ? keptSwitches : carriedSwitches)(source?.getAttributeNS(EDENTEXT_NS, 'switches') ?? '', 'cn') || (marks && '\\f')].filter(Boolean).join(' ');
  const attrs: Record<string, unknown> = { entries: null, title, maxLevel, index: indexKind, ...flow, ...seqOwn, ...(switches ? { fieldSwitches: switches } : {}), ...tocOwn,
    ...(leader === '.' ? {} : { leader }), ...(tabPosCm != null ? { tabPosCm } : {}) };
  // A template that names no page number is an index of text alone (Word's TOC \n). A
  // bibliography row never has one, so its own template says nothing about this.
  if (indexKind !== 'bibliography' && template
    && !template.getElementsByTagNameNS(NS.text, 'index-entry-page-number')[0]) {
    attrs.pageNumbers = false;
  }
  // A contents whose levels differ: the ones without a page number, if others have one.
  if (indexKind === 'toc') {
    const levelOf = (t: Element) => Number(t.getAttributeNS(NS.text, 'outline-level'));
    const listed = templates.filter((t) => levelOf(t) >= 1 && levelOf(t) <= deepest);
    const without = listed.filter((t) => !t.getElementsByTagNameNS(NS.text, 'index-entry-page-number')[0]).map(levelOf);
    if (without.length && without.length < listed.length) {
      delete attrs.pageNumbers;
      attrs.pagelessLevels = without.sort((a, b) => a - b);
    }
    // A level's own leader, where its stop's differs from the first one's.
    const own: (string | null)[] = [];
    for (const t of listed) {
      const st = pageStop(t);
      const mine = st ? normalizeLeader(st.getAttributeNS(NS.style, 'leader-char')) : leader;
      if (mine !== leader) own[levelOf(t) - 1] = mine ?? '';
    }
    if (own.length) attrs.levelLeaders = Array.from(own, (l) => l ?? null);
    // A level's own stop likewise: its template's, else its style's. One without either
    // ends at the edge, which only counts beside a template that names a place.
    const stops: (number | null)[] = [];
    for (const t of listed) {
      const pos = stopOf(t);
      if (pos != null || stop?.hasAttributeNS(NS.style, 'position')) stops[levelOf(t) - 1] = pos == null || atEnd(pos) ? null : pos;
    }
    const tabs = ownLevelTabs(stops, tabPosCm);
    if (tabs) attrs.levelTabs = tabs;
    // The chapter number: where some levels name it, the others leave it out.
    const numbered = listed.filter((t) => t.getElementsByTagNameNS(NS.text, 'index-entry-chapter')[0]);
    if (numbered.length && numbered.length < listed.length) {
      attrs.numberlessLevels = listed.filter((t) => !numbered.includes(t)).map(levelOf).sort((a, b) => a - b);
    }
  }
  if (titleNamed && titleStyle !== DEFAULT_STYLE) {
    ctx.usedStyles.add(titleNamed);
    attrs.titleStyle = titleStyle;
  }
  if (levelStyles.some(Boolean)) attrs.levelStyles = Array.from(levelStyles, (s) => s ?? null);
  // The index's own section style may lay its rows out in columns.
  const cols = ctx.resolver.sectionColumns(el.getAttributeNS(NS.text, 'style-name'));
  if (cols) {
    const widths = cols.widthsIn(ctx.contentWidthCm);
    Object.assign(attrs, { columns: Math.min(3, cols.count), columnGapCm: firstGapCm(widths) ?? cols.gapCm, ...(widths ? { columnWidths: widths } : {}) });
  }
  // A bibliography's citation style is its entry template: the fields it names, in order.
  // A numbered index says so on the source instead, whatever its template reads.
  if (indexKind === 'bibliography') {
    // One template per source type, and LibreOffice fills the types the document does
    // not cite with its own default — which is the "key" shape. So the document's style
    // is the first template that reads as anything else.
    const styles = templates.map((tpl) => citationStyleFromTemplate(
      Array.from(tpl.getElementsByTagNameNS(NS.text, 'index-entry-bibliography'))
        .map((f) => f.getAttributeNS(NS.text, 'bibliography-data-field') ?? '')));
    // Every citation showing a bare [n] is a numbered style a Word file cached, which
    // LibreOffice's DOCX reader passes on as text alone.
    const marks = Array.from(el.ownerDocument.getElementsByTagNameNS(NS.text, 'bibliography-mark'));
    const cachedNumbers = marks.length > 0 && marks.every((m) => /^\s*\[\d+\]\s*$/.test(m.textContent ?? ''));
    attrs.citationStyle = ctx.resolver.bibliographyNumbered() || source?.getAttributeNS(NS.text, 'numbered-entries') === 'true'
      ? 'numbered'
      : styles.find((st) => st && st !== 'key') ?? (cachedNumbers ? 'numbered' : 'key');
    const brackets = ctx.resolver.bibliographyBrackets();
    if (brackets && (brackets.prefix !== '[' || brackets.suffix !== ']')) attrs.citeBrackets = brackets;
  }
  const pages = attrs.pageNumbers !== false && indexKind !== 'bibliography';
  const entries: TocEntry[] = [];
  // A row in its template's own style adds nothing to it.
  const plain = new Set(templates.map((t) => t.getAttributeNS(NS.text, 'style-name')));
  const looks: { level: number; look: RowLook }[] = [], dirs: unknown[] = [];
  const indexBody = el.getElementsByTagNameNS(NS.text, 'index-body')[0];
  // Rows whose styles name no level (a converted file's own) take it from how far in they
  // sit, as they are drawn: the least indented is level 1.
  const indentOf = (style: string) => lengthToCm(ctx.resolver.paraProps(style)['fo:margin-left']) ?? 0;
  const indentRanks = new Map([...new Set(Array.from(indexBody?.children ?? [])
    .filter((p) => p.localName === 'p').map((p) => indentOf(p.getAttributeNS(NS.text, 'style-name') ?? '')))]
    .sort((a, b) => a - b).map((cm, i) => [cm, Math.min(MAX_HEADING_LEVEL, i + 1)]));
  for (const p of Array.from(indexBody?.children ?? [])) {
    // A bibliography converted from a Word table holds one source per row.
    if (p.namespaceURI === NS.table && p.localName === 'table') {
      for (const tr of Array.from(p.getElementsByTagNameNS(NS.table, 'table-row'))) {
        const text = Array.from(tr.getElementsByTagNameNS(NS.text, 'p'))
          .map((q) => tocEntryTextAndPage(q, false).text).filter(Boolean).join(' ');
        if (text) entries.push({ text, level: 1, page: 1 });
      }
      continue;
    }
    if (p.namespaceURI !== NS.text || p.localName !== 'p') continue; // skip index-title
    // The rows name automatic styles derived from the level's own (Contents 2, …).
    const style = p.getAttributeNS(NS.text, 'style-name') ?? '';
    const levelOf = (name: string | null) => /(?:_20_| )(\d+)$/.exec(name ?? '');
    const m = levelOf(style) ?? levelOf(ctx.resolver.namedAncestor(style));
    const level = m ? Math.min(MAX_HEADING_LEVEL, Math.max(1, parseInt(m[1], 10)))
      : indentRanks.get(indentOf(style)) ?? 1;
    const { text, page } = tocEntryTextAndPage(p, pages);
    // An alphabetical row may print a cross-reference after its pages.
    const { nums, see } = indexKind === 'alphabetical' ? parseIndexPages(page)
      : { nums: page ? [pagePrint(page)] : [], see: '' };
    if (!text) continue;
    dirs.push(directionOf(ctx.resolver.paraProps(style), ctx));
    if (!plain.has(style) && (indexKind !== 'alphabetical' || m)) looks.push({ level, look: rowLook(p, ctx, text.includes('\t')) });
    // A letter row (its own separator style) is no entry; a term heading its subentries
    // has a level style and lists no page.
    if (indexKind === 'alphabetical' && pages && !nums.length) {
      if (m || see) entries.push({ text, level, page: 1, pages: [], ...(see ? { see } : {}) });
      continue;
    }
    // LibreOffice also names a heading by its own words ("#1.Scope|outline"), which is no bookmark.
    const href = indexKind === 'alphabetical' || indexKind === 'bibliography' ? null : p.getElementsByTagNameNS(NS.text, 'a')[0]?.getAttributeNS(NS.xlink, 'href');
    const anchor = href?.startsWith('#') && !href.includes('|') ? href.slice(1) : '';
    entries.push({ text, level, page: nums[0] ?? 1, ...(nums.length > 1 ? { pages: nums } : {}), ...(see ? { see } : {}), ...(anchor ? { anchor } : {}) });
  }
  // A body with nothing in it was never generated, and LibreOffice fills it on load
  // (probed); one holding an empty paragraph stays empty there.
  attrs.entries = indexBody && !indexBody.children.length ? null : entries;
  Object.assign(attrs, levelLooks(looks, attrs.levelStyles), rowsDir(dirs));
  return { type: 'tableOfContents', attrs };
}

// style:writing-mode — a block's own base direction. "page" inherits its section's, and
// the mode the document already has is no formatting, so only a block that differs carries it.
function directionOf(paraProps: Record<string, string>, ctx: Ctx): 'rtl' | 'ltr' | undefined {
  const wm = paraProps['style:writing-mode'];
  return wm === 'rl-tb' && !ctx.pageRtl ? 'rtl' : wm === 'lr-tb' && ctx.pageRtl ? 'ltr' : undefined;
}

// A row's named style and direct formatting, read by the paragraph reader off a copy that
// holds its first words alone, in the spans they stand in.
function rowLook(p: Element, ctx: Ctx, tabbed: boolean): RowLook {
  const walker = p.ownerDocument.createTreeWalker(p, 4 /* text */);
  let words = walker.nextNode();
  while (words && !words.nodeValue?.trim()) words = walker.nextNode();
  let bare: globalThis.Node | null = words?.cloneNode() ?? null;
  for (let el = words?.parentElement; el && el !== p; el = el.parentElement) {
    if (el.localName !== 'span') continue;
    const span = el.cloneNode(false);
    span.appendChild(bare!);
    bare = span;
  }
  const row = p.cloneNode(false) as Element;
  if (bare) row.appendChild(bare);
  const para = convertParaLike(row, ctx, 'body');
  const named = ctx.resolver.namedAncestor(p.getAttributeNS(NS.text, 'style-name'));
  const display = named && (ctx.styleNames.get(named) ?? named);
  if (named && display !== DEFAULT_STYLE) ctx.usedStyles.add(named);
  return {
    style: display === DEFAULT_STYLE ? null : display, format: rowFormatOf(para, para.content?.find((n) => n.type === 'text')?.marks),
    ...(tabbed ? { tabs: rowTabs(para.attrs?.tabStops, formatTabStops(ctx.resolver.tabStops(named))) } : {}),
  };
}

// The stop an entry template's page number runs to; a left one sets its text off the number.
function pageStop(el: Element): Element | undefined {
  return [NS.style, NS.text].flatMap((ns) => Array.from(el.getElementsByTagNameNS(ns, 'index-entry-tab-stop')))
    .find((s) => s.getAttributeNS(NS.style, 'type') !== 'left');
}

// Stands for a <text:s> space until those of the markup have folded.
const SPACE = '\u0000';
const spaced = (text: string) => text.replace(/[^\S\t]+/g, ' ').replaceAll(SPACE, ' ');

// A cached row: its text up to the last tab (earlier tabs read as spaces), the page
// number after it — or, for an index without page numbers, the whole row as text.
function tocEntryTextAndPage(p: Element, pages: boolean): { text: string; page: string } {
  const tabs = p.getElementsByTagNameNS(NS.text, 'tab');
  const lastTab = pages && tabs.length ? tabs[tabs.length - 1] : null;
  let before = '';
  let after = '';
  let past = false;
  const walk = (el: Element) => {
    for (const c of Array.from(el.childNodes)) {
      if (c === lastTab) { past = true; continue; }
      const e = c.nodeType === 1 ? (c as Element) : null;
      if (e && !(e.namespaceURI === NS.text && (e.localName === 'tab' || e.localName === 's'))) { walk(e); continue; }
      const txt = e ? (e.localName === 'tab' ? '\t' : SPACE.repeat(Math.min(1000, parseInt(e.getAttributeNS(NS.text, 'c') ?? '1', 10) || 1))) : c.nodeValue ?? '';
      if (past) after += txt; else before += txt;
    }
  };
  walk(p);
  // A tab inside the text stays one: it sets the title at the level's hanging indent.
  // Spaces an element counts stay apart from those of the markup, which fold.
  const text = spaced(before).replace(/ *\t[\t ]*/g, '\t').trim();
  return { text, page: spaced(after).trim() };
}

// What a block's named style already gives it — the yardstick for "is this direct
// formatting?". Without a style in the file, the editor's own defaults stand in.
type BlockDefaults = {
  fontSizePt: number;
  marginTopPt: number;
  marginBottomPt: number;
  indentPt: number;
  indentRightCm: number;
  indentFirstCm: number;
  // The named style's line spacing as an ODF factor; a block declaring the same one adds
  // nothing, but a block that declares 100% under a 115% style is direct formatting.
  lineHeight: string;
  // The style's own alignment (Title centres); null too where it names the edge its
  // direction starts at, which a block follows.
  textAlign: string | null;
  boldByDefault: boolean;
  // A heading under a style the editor cannot name there: its runs state weight and slant.
  statesLook?: boolean;
  shadeBold?: boolean;
  fonts: Set<string>;
  // The asian fonts the block already renders its CJK text in.
  asianFonts: Set<string>;
  color: string;
  // Marks the style already provides. A run opts out of bold and italic through
  // fontWeight/fontStyle 'normal', out of a style's line through noUnderline/noStrike.
  italic: boolean;
  // The line the style draws (lineSig), null where it draws none.
  underline: string | null;
  strike: string | null;
  caps: CapsMode | null;
  letterSpacingPt: number; // fo:letter-spacing the style gives its runs
  kerning: boolean | null; // style:letter-kerning the style gives its runs, null unstated
  features: string | null; // the OpenType features in the style's font name
  // The effects the style draws (textEffects.ts).
  outline: boolean;
  shadow: boolean;
  relief: Relief | null;
  hidden: boolean; // text:display="none"
  eastAsian: EastAsianProps; // two lines in one, rotation and animation the style gives its runs
  runBox: RunBox; // the width, raise, superscript, box and highlight its styles give the runs
  emphasis: Emphasis | null; // its emphasis marks
  // The languages in force for the block's runs — its own, else the document's.
  lang: string | null;
  langAsian: string | null;
  langComplex: string | null;
  // The style's own paragraph background and rule lines (paraBoxAttrs).
  box: Record<string, string | number | boolean>;
};


// What a zone's paragraph does not take from the default style: its paragraph half and lines.
const NO_PARA_DEFAULTS = {
  marginTopPt: 0, marginBottomPt: 0, indentPt: 0, indentRightCm: 0, indentFirstCm: 0,
  lineHeight: '1', textAlign: null, underline: null, strike: null, box: {},
};

// Metric twins: the on-screen font and the name we declare in files mean the same thing.
const FONT_TWINS: Record<string, string[]> = {
  'times new roman': ['liberation serif'],
  'liberation serif': ['times new roman'],
  arial: ['liberation sans'],
  'liberation sans': ['arial'],
};

// The family a style sets replaces the one the block rendered before (a run naming that
// one again leaves the style's), with its metric twin.
function ownFont(set: Set<string>, family: string | null | undefined): Set<string> {
  return family ? withFont(new Set(), family) : set;
}

// The set plus the family and its metric twin, lower-cased as the sets compare.
function withFont(set: Set<string>, family: string | null | undefined): Set<string> {
  const out = new Set(set);
  const f = family?.toLowerCase();
  if (f) {
    out.add(f);
    for (const twin of FONT_TWINS[f] ?? []) out.add(twin);
  }
  return out;
}

// fo:line-height as the model spells it: a factor ('1.5') for a percentage, a fixed
// height ('28pt') for a length; null for `normal` or anything unreadable.
// The paragraph properties' line spacing: fo:line-height, else a least height.
function lineSpacingOf(props: PropMap): string | null {
  const least = props['style:line-height-at-least'];
  if (least && !props['fo:line-height']) {
    const pt = lengthToPt(least);
    return pt != null && pt > 0 ? atLeastValue(snapPt(pt)) : pt === 0 ? '1' : null;
  }
  return lineSpacing(props['fo:line-height']);
}

function lineSpacing(lh: string | undefined): string | null {
  if (!lh || lh === 'normal') return null;
  if (lh.endsWith('%')) {
    const p = parseFloat(lh);
    return p >= 0 ? String(Math.round(p) / 100) : null;
  }
  const pt = lengthToPt(lh);
  return pt != null && pt > 0 ? `${snapPt(pt)}pt` : null;
}

function blockDefaults(resolver: StyleResolver, named: string | null, headingLevel: number | null, boldByDefault: boolean): BlockDefaults {
  const hdef = headingLevel != null ? HEADING_DEFAULTS[headingLevel - 1] : null;
  const doc = resolver.documentLanguage();
  const docLang = doc.main;
  const fallback: BlockDefaults = {
    fontSizePt: hdef ? hdef.fontSizePt : BODY_FONT_SIZE_PT,
    marginTopPt: hdef ? hdef.marginTopPt : 0,
    marginBottomPt: hdef ? hdef.marginBottomPt : 0,
    indentPt: 0,
    indentRightCm: 0,
    indentFirstCm: 0,
    lineHeight: '1',
    textAlign: null,
    // A heading is bold by default only where the registry keeps the bold built-in; the
    // file's own heading style is bold where it says so.
    boldByDefault: (headingLevel != null && !named) || boldByDefault,
    fonts: new Set(headingLevel != null ? DEFAULT_HEADING_FONTS : DEFAULT_FONTS),
    // The file's default asian font, and an East Asian document's Han default besides.
    asianFonts: withFont(withFont(DEFAULT_FONTS, resolver.asianFontOf(resolver.paraTextProps(null))), docLang && cjkDocFont(docLang)),
    color: AUTO_COLOR,
    italic: hdef ? hdef.italic : false,
    underline: null,
    strike: null,
    caps: null,
    letterSpacingPt: 0,
    // An unstyled block renders with Standard's kerning.
    kerning: kerningOf(resolver.paraTextProps('Standard')),
    features: resolver.fontFeaturesOf(resolver.paraTextProps('Standard')).features,
    outline: false,
    shadow: false,
    relief: null,
    hidden: false,
    eastAsian: {},
    runBox: runBoxOf({}),
    emphasis: null,
    lang: doc.west,
    langAsian: doc.asian,
    langComplex: doc.complex,
    box: {},
  };
  if (!named) return fallback;
  const para = resolver.paraProps(named);
  const text = resolver.paraTextProps(named);
  const fonts = ownFont(fallback.fonts, resolver.fontFamilyOf(text));
  const asianFonts = withFont(fallback.asianFonts, resolver.asianFontOf(text));
  const weight = text['fo:font-weight'];
  const fontStyle = text['fo:font-style'];
  const langs = langTagsOfProps(text);
  return {
    fontSizePt: fontSizeToPt(text['fo:font-size']) ?? fallback.fontSizePt,
    marginTopPt: lengthToPt(para['fo:margin-top']) ?? 0,
    marginBottomPt: lengthToPt(para['fo:margin-bottom']) ?? 0,
    indentPt: lengthToPt(para['fo:margin-left']) ?? 0,
    indentRightCm: lengthToCm(para['fo:margin-right']) ?? 0,
    indentFirstCm: lengthToCm(para['fo:text-indent']) ?? 0,
    lineHeight: lineSpacingOf(para) ?? '1',
    textAlign: resolver.textAlign(para) === startEdge(resolver, para) ? null : resolver.textAlign(para),
    boldByDefault: weight ? weight === 'bold' || parseInt(weight, 10) >= 600 : fallback.boldByDefault,
    fonts,
    asianFonts,
    color: (text['fo:color'] && normalizeColor(text['fo:color'])) || fallback.color,
    italic: fontStyle === 'italic' || fontStyle === 'oblique',
    underline: lineSig(text, 'underline'),
    strike: lineSig(text, 'line-through'),
    caps: capsFromOdf(text) || null,
    letterSpacingPt: letterSpacingOf(text) ?? 0,
    kerning: kerningOf(text),
    features: resolver.fontFeaturesOf(text).features,
    ...effectDefaults(text, fallback),
    eastAsian: eastAsianFromOdf(text),
    runBox: runBoxOf(text),
    emphasis: emphasisOf(text) || null,
    lang: langs.west ?? doc.west,
    langAsian: langs.asian ?? doc.asian,
    langComplex: langs.complex ?? doc.complex,
    box: paraBoxAttrs(para),
  };
}

// A style:display-name (when present) is authoritative; else the name's _hex_ escapes
// (LibreOffice's encoding of what an NCName cannot hold, "_20_" for a space) decode.
function displayStyleName(odfName: string, display?: string): string {
  return display || decodeStyleName(odfName);
}

export function decodeStyleName(odfName: string): string {
  return odfName.replace(/_([0-9a-fA-F]{2,6})_/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
}

// The edge a paragraph of these props starts at, which is its alignment when it has none.
function startEdge(resolver: StyleResolver, para: PropMap): 'left' | 'right' {
  return resolver.paraRtl(para) ? 'right' : 'left';
}

// ownProps, "transparent" and a rule's 'none' kept only over what the parent draws.
function ownPara(resolved: ParaProps, parent: ParaProps): ParaProps {
  const out = ownProps(resolved, parent);
  if (out.backgroundColor === 'transparent' && !parent.backgroundColor) delete out.backgroundColor;
  for (const side of RULE_SIDES) if (out[side] === 'none' && !parent[side]) delete out[side];
  if (parent.borderJoin === false && resolved.borderJoin == null && RULE_SIDES.some((s) => (resolved[s] ?? 'none') !== 'none')) out.borderJoin = true;
  return out;
}

function paraPropsFromOdf(props: PropMap, resolver: StyleResolver): ParaProps {
  const out: ParaProps = {};
  const ta = resolver.textAlign(props);
  if (ta) out.textAlign = ta as ParaProps['textAlign'];
  const mt = lengthToPt(props['fo:margin-top']);
  const mb = lengthToPt(props['fo:margin-bottom']);
  const ml = lengthToCm(props['fo:margin-left']);
  if (mt != null) out.spaceBefore = snapPt(mt);
  if (mb != null) out.spaceAfter = snapPt(mb);
  if (ml != null) out.indent = Math.round(ml * 100) / 100;
  const ti = lengthToCm(props['fo:text-indent']);
  if (ti != null) out.indentFirst = Math.round(ti * 100) / 100;
  // The ODF percentage itself, or a fixed height, as everywhere else in the model
  // (blockAttrs, both DOCX paths, and the export, which writes either straight back).
  const lh = lineSpacingOf(props);
  if (lh) out.lineHeight = lh;
  const bg = props['fo:background-color'];
  if (bg) out.backgroundColor = normalizeColor(bg) ?? undefined;
  const pads: Partial<Record<RuleSide, number>> = {};
  for (const [key, side] of [['borderTop', 'top'], ['borderRight', 'right'], ['borderBottom', 'bottom'], ['borderLeft', 'left']] as const) {
    const v = props[`fo:border-${side}`] ?? props['fo:border'];
    if (!v) continue;
    if (v === 'none') { out[key] = 'none'; continue; }
    out[key] = borderAttrFromOdf(v) ?? undefined;
    pads[key] = snapPt(lengthToPt(props[`fo:padding-${side}`] ?? props['fo:padding']) ?? 0);
  }
  const pad = packPads(pads);
  if (pad) out.borderPadding = pad;
  if (props['style:join-border'] === 'false' && Object.keys(pads).length) out.borderJoin = false;
  const ctxSp = props['style:contextual-spacing'];
  if (ctxSp === 'true' || ctxSp === 'false') out.contextualSpacing = ctxSp === 'true';
  const mr = lengthToCm(props['fo:margin-right']);
  if (mr != null) out.indentRight = Math.round(mr * 100) / 100;
  // Text flow, resolved: ownProps keeps what differs from the parent (FLOW_ROOT at a root).
  out.keepNext = props['fo:keep-with-next'] === 'always';
  out.keepLines = props['fo:keep-together'] === 'always';
  out.widowControl = Number(props['fo:widows'] ?? 0) > 0 && Number(props['fo:orphans'] ?? 0) > 0;
  out.pageBreakBefore = props['fo:break-before'] === 'page';
  return out;
}

// What a style without a parent compares its flow with: the editor's defaults.
const FLOW_ROOT: ParaProps = { keepNext: false, keepLines: false, widowControl: true, pageBreakBefore: false };

function textPropsFromOdf(props: PropMap, resolver: StyleResolver): TextProps {
  const out: TextProps = {};
  const family = resolver.fontFamilyOf(props);
  // Our own export declares the metric twin; keep the registry on the on-screen name
  // so an export→import loop doesn't drift.
  if (family) out.fontFamily = screenFontName(family);
  const asian = resolver.asianFontOf(props);
  if (asian) out.fontFamilyAsian = screenFontName(asian);
  const size = fontSizeToPt(props['fo:font-size']);
  if (size != null) out.fontSizePt = Math.round(size * 10) / 10;
  // 0 (`normal`) is kept: it switches off the spacing of the style above.
  const spacing = letterSpacingOf(props);
  if (spacing != null) out.letterSpacingPt = spacing;
  // Kerning is on unless the file says otherwise (probed), which is the browser default
  // too — but a style under one that turns it off has to say so to get it back.
  const kerning = props['style:letter-kerning'];
  const named = resolver.fontFeaturesOf(props);
  if (kerning) out.kerning = kerning !== 'false';
  else if (named.kerning != null) out.kerning = named.kerning;
  if (named.features) out.fontFeatures = named.features;
  const weight = props['fo:font-weight'];
  if (weight) out.bold = weight === 'bold' || parseInt(weight, 10) >= 600;
  const style = props['fo:font-style'];
  if (style) out.italic = style === 'italic' || style === 'oblique';
  const ul = props['style:text-underline-style'];
  if (ul) out.underline = ul !== 'none' && lineValue(odfLine(props, 'underline'));
  const lt = props['style:text-line-through-style'];
  if (lt) out.strike = lt !== 'none' && lineValue(styleLine({ style: odfLine(props, 'line-through').style })!);
  const color = props['fo:color'] ? normalizeColor(props['fo:color']) : undefined;
  if (color) out.color = color;
  else if (autoColor(props)) out.color = AUTO_COLOR;
  const caps = capsFromOdf(props);
  if (caps != null) out.caps = caps;
  const fx = effectsFromOdf(props);
  if (fx.outline != null) out.outline = fx.outline;
  if (fx.shadow != null) out.shadow = fx.shadow;
  if (fx.relief != null) out.relief = fx.relief;
  if (fx.hidden != null) out.hidden = fx.hidden;
  Object.assign(out, eastAsianFromOdf(props));
  const em = emphasisOf(props);
  if (em != null) out.emphasis = em;
  return out;
}

// A style's text properties, its width, raise, box and highlight included.
function charTextProps(props: PropMap, resolver: StyleResolver): TextProps {
  const t = textPropsFromOdf(props, resolver);
  return Object.assign(t, boxTextProps(props, t.fontSizePt ?? 12));
}

// A run's width, raise (percent of the font size) or superscript, box and highlight, styles'
// keys (TextProps, drawn by runBox.ts), at their defaults where unstated; `base` fills
// what `props` leaves open. ODF's raise and superscript are one property.
type RunBox = { posPct: number; va: string; scalePct: number; border: string | null; padding: number; highlight: string | null };
function runBoxOf(props: PropMap, base?: RunBox): RunBox {
  const b = base ?? { posPct: 0, va: 'baseline', scalePct: 100, border: null, padding: 0, highlight: null };
  const pos = props['style:text-position'];
  const va = !pos ? b.va : pos.startsWith('super') ? 'superscript' : pos.startsWith('sub') ? 'subscript' : 'baseline';
  const boxRaw = props['loext:border'] ?? props['fo:border'];
  const box = boxRaw != null ? borderAttrFromOdf(boxRaw, false) : undefined;
  const border = box === undefined ? b.border : box && box !== 'none' ? box : null;
  const bg = props['fo:background-color'];
  return {
    posPct: !pos ? b.posPct : va === 'baseline' ? parseFloat(pos) || 0 : 0, va,
    scalePct: props['style:text-scale'] != null ? normalizeTextScale(props['style:text-scale']) ?? 100 : b.scalePct,
    border, padding: box === undefined ? b.padding : border ? Math.max(0, snapPt(lengthToPt(props['loext:padding'] ?? props['fo:padding']) ?? 0)) : 0,
    highlight: bg == null ? b.highlight : (bg !== 'transparent' && normalizeColor(bg)) || null,
  };
}
// What a style states of them, its offs (100%, 0%, baseline, none) included.
function boxTextProps(props: PropMap, sizePt: number): TextProps {
  const out: TextProps = {}, b = runBoxOf(props);
  if (props['style:text-position'] != null) {
    if (b.va !== 'baseline') out.vertAlign = b.va as 'superscript' | 'subscript';
    else Object.assign(out, { vertAlign: 'baseline', textPosition: Math.round((b.posPct / 100) * sizePt * 10) / 10 });
  }
  if (props['style:text-scale'] != null) out.textScale = b.scalePct;
  if ((props['loext:border'] ?? props['fo:border']) != null) {
    out.textBorder = b.border ?? 'none';
    if (b.border && b.padding) out.textBorderPadding = b.padding;
  }
  if (props['fo:background-color'] != null) out.highlight = b.highlight ?? 'transparent';
  return out;
}

// style:text-emphasize, false for none, null where the props leave it open.
function emphasisOf(props: PropMap): Emphasis | false | null {
  const em = props['style:text-emphasize'];
  return isEmphasis(em) ? em : em === 'none' ? false : null;
}

// ODF's automatic font colour; a style that names a colour as well keeps it.
const autoColor = (props: PropMap): boolean => props['style:use-window-font-color'] === 'true' && !props['fo:color'];

// What a style declares itself: its resolved props minus the parent's.
function ownProps<T extends object>(resolved: T, parent: T): T {
  const out = {} as T;
  for (const key of Object.keys(resolved) as (keyof T)[]) {
    if (resolved[key] !== undefined && resolved[key] !== parent[key]) out[key] = resolved[key];
  }
  return out;
}

// The default style's asian font is a default where it is the western one (a file that
// names a single font) or an East Asian document's Han default — both what an export
// writes back unasked.
export function dropDefaultAsianFont(text: TextProps, docTag: string | null | undefined): void {
  const cjk = docTag ? cjkDocFont(docTag) : null;
  if (text.fontFamilyAsian && (text.fontFamilyAsian === (text.fontFamily ?? 'Liberation Serif') || text.fontFamilyAsian === cjk)) {
    delete text.fontFamilyAsian;
  }
}

// The document's style registry: the editor's built-ins, with the file's own definitions
// merged over them — only the styles blocks actually reference, plus their parent chains.
function collectStyleSheet(resolver: StyleResolver, ctx: Ctx): StyleSheet {
  const defs = resolver.namedParagraphStyles();
  const sheet = builtinStyleSheet();
  const keep = new Set<string>();
  // Styles nothing uses stay by the rule of the DOCX import (collectStyleSheet there).
  const roots = new Set(ctx.usedStyles);
  for (const [odfName, def] of defs) {
    const name = displayStyleName(odfName, def.display);
    if (sheet.paragraph[name] ? !(ctx.plainHeading && inHeadingFamily(name)) : !isProductStyle('paragraph', name)) roots.add(odfName);
  }
  for (const name of roots) {
    let cur: string | null = name;
    const seen = new Set<string>();
    while (cur && defs.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      keep.add(cur);
      cur = defs.get(cur)!.parent;
    }
  }
  // A right-to-left page's default is the right edge (LibreOffice writes it into Standard,
  // this editor into the default-style), so a style without a parent does not own it.
  const rootBase: PropMap = resolver.pageRtl ? { 'fo:text-align': 'right' } : {};
  // A block outside the body (a list item, a cell) names no style and was measured against
  // the file's default one, so the sheet carries that: the file's own, or where it defines
  // none the default-style alone, which is all such a style would resolve to.
  if (defs.has(DEFAULT_STYLE)) keep.add(DEFAULT_STYLE);
  else {
    const text = textPropsFromOdf(resolver.paraTextProps(null), resolver);
    dropDefaultAsianFont(text, resolver.documentLanguage().main);
    sheet.paragraph[DEFAULT_STYLE] = { ...sheet.paragraph[DEFAULT_STYLE], text,
      para: ownPara(paraPropsFromOdf(resolver.paraProps(null), resolver), { ...paraPropsFromOdf(rootBase, resolver), ...FLOW_ROOT }) };
  }
  for (const odfName of keep) {
    const def = defs.get(odfName)!;
    const name = displayStyleName(odfName, def.display);
    const parent = def.parent ? displayStyleName(def.parent, defs.get(def.parent)?.display) : null;
    const builtin = sheet.paragraph[name];
    // Own props = resolved minus the parent's resolved values. Going through the
    // resolver keeps relative sizes ("130%") and values a file repeats from its parent
    // from landing here raw.
    const style: Style = {
      name,
      parent: parent && parent !== name ? parent : builtin?.parent ?? null,
      next: def.next ? displayStyleName(def.next, defs.get(def.next)?.display) : builtin?.next ?? null,
      builtin: builtin?.builtin,
      ...(resolver.isHiddenStyle(odfName) && !builtin && !ctx.usedStyles.has(odfName) ? { hidden: true } : {}),
      para: ownPara(paraPropsFromOdf(resolver.paraProps(odfName), resolver), def.parent ? paraPropsFromOdf(resolver.paraProps(def.parent), resolver) : { ...paraPropsFromOdf(rootBase, resolver), ...FLOW_ROOT }),
      text: ownProps(charTextProps(resolver.paraTextProps(odfName), resolver), charTextProps(def.parent ? resolver.paraTextProps(def.parent) : {}, resolver)),
    };
    // The style's languages where they differ from its parent's, at the root from the
    // document's; a block states only a language other than its style's.
    const langs = langTagsOfProps(resolver.paraTextProps(odfName));
    const above = def.parent ? langTagsOfProps(resolver.paraTextProps(def.parent)) : resolver.documentLanguage();
    if (langs.west && langs.west !== above.west) style.text.lang = langs.west;
    if (langs.asian && langs.asian !== above.asian) style.text.langAsian = langs.asian;
    // Tab stops sit in a child element, so they come from the resolver's walk; 'none' is a
    // style clearing its parent's.
    const tabs = formatTabStops(resolver.tabStops(odfName)) ?? 'none';
    if (tabs !== (def.parent ? formatTabStops(resolver.tabStops(def.parent)) ?? 'none' : 'none')) style.para.tabStops = tabs;
    const level = /^Heading (\d+)$/.exec(name);
    if (level) style.outlineLevel = Number(level[1]);
    // The heading class's keep-with-next is the editor's heading default, which Title and
    // Subtitle do not take (blockAttrs).
    if (name === 'Heading') delete style.para.keepNext;
    // A heading style without the keep says so: a heading keeps by default.
    if (level && style.para.keepNext === undefined && resolver.paraProps(odfName)['fo:keep-with-next'] !== 'always') style.para.keepNext = false;
    // One without a parent in the file has neither the bold nor the spacing of the editor's Heading above it.
    if (!def.parent && style.parent === HEADING_PARENT) {
      style.text.bold ??= false;
      style.para.spaceBefore ??= 0;
      style.para.spaceAfter ??= 0;
    }
    if (name === DEFAULT_STYLE) {
      dropDefaultAsianFont(style.text, resolver.documentLanguage().main);
    }
    sheet.paragraph[name] = style;
  }
  // Automatic is the colour of a style that names none, unless one above it has its own.
  for (const style of Object.values(sheet.paragraph)) {
    const above = style.parent ? resolveStyle(sheet, style.parent).text.color : undefined;
    if (style.text.color === AUTO_COLOR && (!above || above === AUTO_COLOR)) delete style.text.color;
  }
  // A chapter number's character style is named by the outline definition, not by any
  // run, so the walk never sees it — and the export would reference a style it dropped.
  const outlineLevels = resolver.chapterLevels;
  for (const level of outlineLevels) {
    if (!level) continue;
    const named = level.getAttributeNS(NS.text, 'style-name');
    const known = named && knownLabelStyle(named, ctx);
    if (known) ctx.usedCharStyles.add(known);
  }
  // A character style keeps its named parents short of a property-less root ("Default
  // Paragraph Font"): each holds what differs from the one above.
  const charStyleProps = (n: string): TextProps => {
    const props = resolver.spanTextProps(n), { west, asian } = langTagsOfProps(props);
    return { ...charTextProps(props, resolver), ...(west ? { lang: west } : {}), ...(asian ? { langAsian: asian } : {}) };
  };
  const isCharParent = (n: string) => Object.keys(charStyleProps(n)).length > 0;
  const charKeep = new Set<string>();
  const charRoots = new Set(ctx.usedCharStyles);
  for (const [odfName, name] of ctx.charStyleNames) if (!LABEL_STYLE.test(name) && (sheet.character[name] || !isProductStyle('character', name))) charRoots.add(odfName);
  for (let cur of charRoots) {
    for (const seen = new Set<string>(); cur && ctx.charStyleNames.has(cur) && !seen.has(cur) && (!seen.size || isCharParent(cur)); cur = resolver.styleParent(cur, 'text') ?? '') {
      seen.add(cur);
      charKeep.add(cur);
    }
  }
  for (const odfName of charKeep) {
    const name = ctx.charStyleNames.get(odfName) ?? odfName;
    const builtin = sheet.character[name];
    const parentOdf = resolver.styleParent(odfName, 'text');
    const parent = parentOdf && charKeep.has(parentOdf) ? ctx.charStyleNames.get(parentOdf) ?? parentOdf : null;
    const own = charStyleProps(odfName);
    sheet.character[name] = {
      name, parent: parent !== name ? parent : null, next: null, builtin: builtin?.builtin,
      ...(resolver.isHiddenStyle(odfName, 'text') && !builtin && !ctx.usedCharStyles.has(odfName) ? { hidden: true } : {}),
      para: {}, text: parent ? ownProps(own, charStyleProps(parentOdf!)) : own,
    };
  }
  // What only headings count in is the numbering's (outlineFromOdf).
  const headingLists = new Set<Element | null | undefined>(outlineLevels.slice(MAX_OUTLINE_LEVELS).map((l) => l?.parentElement));
  const loose = [...resolver.namedListStyles()].filter((n) => {
    if (headingLists.has(resolver.listStyle(n) ?? undefined)) return false;
    const name = displayStyleName(n, resolver.listStyleDisplayName(n));
    return sheet.list[name] || !isProductStyle('list', name);
  });
  for (const odfName of new Set([...ctx.usedListStyles, ...loose])) {
    const el = resolver.listStyle(odfName);
    if (!el) continue;
    const name = displayStyleName(odfName, resolver.listStyleDisplayName(odfName));
    sheet.list[name] = listStyleFromOdf(name, el, sheet.list[name]?.builtin, resolver);
  }
  sheet.outline = outlineFromOdf(outlineLevels, ctx);
  for (const [name, level] of ctx.numberedStyles) if (sheet.paragraph[name] && !sheet.paragraph[name].outlineLevel) sheet.paragraph[name].numLevel = level;
  if (Object.keys(resolver.fontClasses).length) sheet.fontClasses = resolver.fontClasses;
  return sheet;
}

const labelledLevel = (def: Element | null | undefined): boolean => !!def && !!(knownNumFormat(odfNumFormatOf(def)) || odfFixedLabel(def));

const isBulletLevel = (def: Element | null | undefined): boolean => def?.localName === 'list-level-style-bullet' && def.getAttributeNS(NS.text, 'bullet-char') !== '';

// The outermost list a heading is an item of, its depth there and the nearest list style named.
function listPlaceOf(h: Element): { depth: number; name: string | null; top: Element | null } {
  let depth = 0, name: string | null = null, top: Element | null = null;
  for (let item = h.parentElement; item?.namespaceURI === NS.text && item.localName === 'list-item'; item = top.parentElement) {
    top = item.parentElement!;
    depth++;
    name ||= top.getAttributeNS(NS.text, 'style-name');
  }
  return { depth, name, top };
}

// The chapter level a heading of outline level `level` counts on, 0 for one without a number:
// a list header, one whose style names no list, or one outside the list that counts the chapters.
function headingCountsOn(h: Element, level: number, resolver: StyleResolver): number {
  if (h.getAttributeNS(NS.text, 'is-list-header') === 'true' || h.parentElement?.localName === 'list-header') return 0;
  const def = resolver.chapterLevels[level - 1], style = h.getAttributeNS(NS.text, 'style-name');
  const { depth, name, top } = listPlaceOf(h), own = name && listLevelDef(resolver.listStyle(name), depth);
  const at = own ? resolver.chapterLevels.indexOf(own) + 1 : 0;
  if (at > MAX_OUTLINE_LEVELS) return at;
  // Outside a list, a style naming another than the outline's gives no number (LibreOffice).
  const list = resolver.nearestList(style);
  if (!def || def.localName === 'outline-level-style') return list === '' || (!top && !!resolver.listStyle(list)) ? 0 : level;
  return own === def ? level : at;
}

// The same for a heading the list around it labels, were it taken out.
const countsInItem = (h: Element, level: number, resolver: StyleResolver): number =>
  (resolver.nearestList(h.getAttributeNS(NS.text, 'style-name')) === '' ? 0 : level);

// The lists apart from the chapters' whose style headings bring along, behind the chapter levels.
function addFurtherLists(resolver: StyleResolver, body: Element): void {
  const levels = resolver.chapterLevels;
  for (const h of Array.from(body.getElementsByTagNameNS(NS.text, 'h'))) {
    const { name, top } = listPlaceOf(h), style = name && resolver.listStyle(name);
    if (!top || !style || levels.length > MAX_FURTHER_LISTS * MAX_OUTLINE_LEVELS || levels.some((l) => l?.parentElement === style)) continue;
    if (resolver.paraListStyle(h.getAttributeNS(NS.text, 'style-name')) !== name || !headingLeaves(top)) continue;
    // The list the built-in heading styles name is the chapters', also where this level shows no number.
    if (resolver.paraListStyle(`Heading_20_${h.getAttributeNS(NS.text, 'outline-level') ?? 1}`) === name) continue;
    const own = Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => listLevelDef(style, i + 1));
    if (own.some((d) => labelledLevel(d))) levels.push(...own);
  }
}

// The definition numbering the headings of each level, level 1 first: the outline style's,
// or where that shows no label, the level of the list style most of these headings stand
// in — LibreOffice writes a DOCX numbering its heading styles or headings name so.
function readChapterLevels(resolver: StyleResolver, body: Element): (Element | null)[] {
  const outline = Array.from(resolver.outlineStyle()?.children ?? []).filter((c) => c.localName === 'outline-level-style');
  const out = Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i): Element | null =>
    outline.find((c) => c.getAttributeNS(NS.text, 'level') === String(i + 1)) ?? null);
  if (out.some(labelledLevel)) return out;
  const tally: { all: number; numbered: number; def: Element | null }[] = out.map(() => ({ all: 0, numbered: 0, def: null }));
  const chains = new Map<string, boolean>();
  for (const h of Array.from(body.getElementsByTagNameNS(NS.text, 'h'))) {
    const level = Math.max(1, parseInt(h.getAttributeNS(NS.text, 'outline-level') ?? '1', 10) || 1);
    const at = tally[level - 1];
    if (!at) continue;
    at.all++;
    const { depth, name, top } = listPlaceOf(h);
    if (!top || !name || !/^(text|section|index-body)$/.test(top.parentElement?.localName ?? '') || !headingLeaves(top)) continue;
    const own = !isChapterList(top, resolver);
    if (own) {
      if (!chains.has(name)) chains.set(name, isHeadingChain(name, body, resolver));
      if (!chains.get(name) || depth !== level) continue;
    }
    const def = listLevelDef(resolver.listStyle(name), depth);
    // A bullet counts only from the heading style's list: one of the heading's own is a list.
    if (!def || !(def.localName === 'list-level-style-number' ? labelledLevel(def) : !own && isBulletLevel(def))) continue;
    at.numbered++;
    at.def ??= def;
  }
  return out.map((def, i) => (tally[i].numbered * 2 > tally[i].all ? tally[i].def : def));
}

// Whether a list style the headings name themselves counts the chapters: a chain
// ("1.1") on headings alone, counting on through the document.
function isHeadingChain(name: string, body: Element, resolver: StyleResolver): boolean {
  if (!Array.from(resolver.listStyle(name)?.children ?? []).some((l) => Number(l.getAttributeNS(NS.text, 'display-levels')) > 1)) return false;
  return Array.from(body.getElementsByTagNameNS(NS.text, 'list')).filter((l) => l.getAttributeNS(NS.text, 'style-name') === name).every((l, i) =>
    !!headingLeaves(l) && (!i || l.getAttributeNS(NS.text, 'continue-numbering') === 'true' || !!l.getAttributeNS(NS.text, 'continue-list'))
    && !Array.from(l.getElementsByTagNameNS(NS.text, 'list-item')).some((item) => item.hasAttributeNS(NS.text, 'start-value')));
}

// The levels a numbered level shows: LibreOffice's list format names them, the standard
// counts the last ones (text:display-levels).
function shownChain(def: Element, level: number): string {
  const count = Math.max(1, parseInt(def.getAttributeNS(NS.text, 'display-levels') ?? '1', 10) || 1);
  return ownChain(chainOfFormat(def.getAttributeNS(NS.loext, 'num-list-format')), level) ?? chainOf(Math.max(1, level - count + 1), level);
}

// What the labels of a list style show of a level where not digits (chainFormatFrom).
const levelChainFormat = (listStyle: Element | null, level: number) => chainFormatFrom((l) => {
  const def = listLevelDef(listStyle, l);
  if (def?.localName !== 'list-level-style-number') return null;
  return { format: odfNumFormatOf(def), shown: noNumberLabel(def) == null ? shownChain(def, l) : null, legal: def.getAttributeNS(NS.loext, 'is-legal') === 'true' };
}, level);

// The export writes a label's own look as a text style of its own, over the one the user knows.
const LABEL_STYLE = /^LMK_.+_\d+$/;
const knownLabelStyle = (style: string, { charStyleNames, resolver }: Ctx) =>
  LABEL_STYLE.test(charStyleNames.get(style) ?? style) ? resolver.styleParent(style, 'text') : style;

// The levels' definitions → the chapter-numbering definition, level 1 first. A level the
// file leaves out is unnumbered, which is how both products switch one off.
function outlineFromOdf(levels: (Element | null)[], ctx: Ctx): OutlineNumbering | null {
  const lists = [chapterLevelsFromOdf(levels, ctx)];
  for (let at = MAX_OUTLINE_LEVELS; at < levels.length; at += MAX_OUTLINE_LEVELS) {
    const list = chapterLevelsFromOdf(levels.slice(at, at + MAX_OUTLINE_LEVELS), ctx), style = levels.slice(at).find((l) => l)?.parentElement;
    const listName = style?.getAttributeNS(NS.style, 'name');
    lists.push(list && listName ? [{ ...list[0], listName }, ...list.slice(1)] : list);
  }
  return lists.length > 1 ? joinOutline(lists) : lists[0];
}
function chapterLevelsFromOdf(levels: (Element | null)[], ctx: Ctx): OutlineNumbering | null {
  const out: OutlineNumbering = [];
  let numbered = false;
  for (let level = 1; level <= MAX_OUTLINE_LEVELS; level++) {
    const def = levels[level - 1];
    const format = def ? knownNumFormat(odfNumFormatOf(def)) : null;
    const sign = def && isBulletLevel(def) ? bulletCharFromOdf(def.getAttributeNS(NS.text, 'bullet-char'), listLevelFontName(def, ctx.resolver)) ?? '•' : null;
    const fixed = sign ?? (def ? odfFixedLabel(def) : null);
    const geometry = def ? outlineLevelGeometry(def) : null;
    // A level without a label still sets where its heading stands.
    if (!def || !geometry || (!format && !fixed && (fixed == null || !Object.keys(geometry.pos).length))) {
      out.push({ ...DEFAULT_OUTLINE_LEVEL });
      continue;
    }
    if (format || fixed) numbered = true;
    const charStyle = def.getAttributeNS(NS.text, 'style-name');
    const known = charStyle && knownLabelStyle(charStyle, ctx);
    const name = known ? ctx.charStyleNames.get(known) ?? decodeStyleName(known) : null;
    const labelText = charStyle ? textPropsFromOdf(ctx.resolver.spanTextProps(charStyle), ctx.resolver) : null;
    out.push({
      format: format ?? 'none',
      prefix: fixed?.trimEnd() ?? def.getAttributeNS(NS.style, 'num-prefix') ?? '',
      suffix: (fixed?.slice(fixed.trimEnd().length) ?? def.getAttributeNS(NS.style, 'num-suffix') ?? '') + geometry.pad,
      ...(fixed != null ? { displayLevels: 0 } : chainLook(shownChain(def, level), level, out)),
      start: Math.max(0, listStart(parseInt(def.getAttributeNS(NS.text, 'start-value') ?? '1', 10))),
      ...(def.getAttributeNS(NS.loext, 'is-legal') === 'true' ? { legal: true } : {}),
      ...(name ? { charStyle: name } : {}),
      ...(sign ? bulletLabel(sign, labelText) : labelText && Object.keys(labelText).length ? { labelText } : {}),
      ...geometry.pos,
    });
  }
  // Trailing unnumbered levels carry nothing — a definition ends at its last number.
  while (out.length && !showsLabel(out[out.length - 1])) out.pop();
  return numbered ? out : null;
}

// Where a level puts its label: the newer label-alignment mode, else the positional one
// (text:space-before + text:min-label-width). A label followed by a space carries it in
// its suffix, since only a tab has a stop to run to.
function outlineLevelGeometry(def: Element): { pos: Partial<OutlineLevel>; pad: string } {
  const props = def.getElementsByTagNameNS(NS.style, 'list-level-properties')[0] ?? null;
  const align = props?.getElementsByTagNameNS(NS.style, 'list-level-label-alignment')[0] ?? null;
  const pos: Partial<OutlineLevel> = listLevelRightAligned(def) ? { labelAlign: 'right' } : listLevelAlign(def) === 'center' ? { docx: withLevelCentred() } : {};
  let pad = '';
  const cm = (v: number | null) => (v == null ? null : Math.round(v * 1000) / 1000);
  if (align) {
    const indent = cm(lengthToCm(align.getAttributeNS(NS.fo, 'margin-left'))) ?? 0;
    const first = cm(lengthToCm(align.getAttributeNS(NS.fo, 'text-indent'))) ?? 0;
    const followedBy = align.getAttributeNS(NS.text, 'label-followed-by') ?? 'listtab';
    if (indent) pos.indentCm = indent;
    if (first) pos.firstIndentCm = first;
    if (followedBy === 'listtab') {
      pos.tabCm = cm(lengthToCm(align.getAttributeNS(NS.text, 'list-tab-stop-position'))) ?? indent;
    } else if (followedBy === 'space') pad = ' ';
  } else if (props) {
    const before = cm(lengthToCm(props.getAttributeNS(NS.text, 'space-before'))) ?? 0;
    const width = cm(lengthToCm(props.getAttributeNS(NS.text, 'min-label-width'))) ?? 0;
    if (before || width) {
      pos.indentCm = Math.round((before + width) * 1000) / 1000;
      pos.firstIndentCm = -width;
      pos.tabCm = pos.indentCm;
    }
  }
  return { pos, pad };
}

// A named <text:list-style> element → the registry's shape. Each level's indentCm is
// its margin step past the level above minus the 1.27cm base (the export's inverse).
function listStyleFromOdf(name: string, el: Element, builtin?: boolean, resolver?: StyleResolver): ListStyle {
  const levels: ListLevelStyle[] = [];
  let multilevel = false;
  let prevMargin = 0;
  const affixes = (def: Element, key: string) => numAffixAttrs(key, def.getAttributeNS(NS.style, 'num-prefix'), def.getAttributeNS(NS.style, 'num-suffix') ?? '');
  for (let d = 1; d <= MAX_LIST_LEVELS; d++) {
    const def = listLevelDef(el, d);
    if (!def) break;
    const ordered = def.localName === 'list-level-style-number';
    const fixed = noNumberLabel(def);
    const level: ListLevelStyle = { kind: ordered || fixed != null ? 'number' : 'bullet' };
    const margin = listLevelMarginLeftCm(def) ?? prevMargin + LIST_LEVEL_STEP_CM;
    const extra = Math.round((margin - prevMargin - LIST_LEVEL_STEP_CM) * 100) / 100;
    if (extra) level.indentCm = extra;
    prevMargin = margin;
    if (listLevelRightAligned(def)) level.markerAlign = 'right';
    const { carried, ...label } = listLevelLabel(def, d);
    Object.assign(level, label, carried ? { docx: carried } : {});
    const marker = resolver && listLevelMarker(def, resolver).markerFormat;
    if (marker) level.marker = marker;
    if (fixed != null) {
      level.numType = NO_NUMBER;
      if (fixed) level.numPrefix = fixed;
    } else if (ordered) {
      if (chainLevels(shownChain(def, d)).length > 1) multilevel = true;
      const key = orderedTypeFromFormat(odfNumFormatOf(def), def.getAttributeNS(NS.style, 'num-suffix'));
      level.numType = key === 'multilevel' ? 'decimal' : key;
      if (key !== 'multilevel') Object.assign(level, affixes(def, key));
    } else {
      const ch = bulletCharFromOdf(def.getAttributeNS(NS.text, 'bullet-char'), listLevelFontName(def, resolver));
      if (ch) level.bulletChar = ch;
    }
    const sv = level.kind === 'number' ? parseInt(def.getAttributeNS(NS.text, 'start-value') ?? '', 10) : NaN;
    if (Number.isFinite(sv) && sv >= 0 && sv !== 1) level.startAt = sv;
    const chainFormat = level.kind === 'number' ? levelChainFormat(el, d) : null;
    if (chainFormat) level.chainFormat = chainFormat;
    levels.push(level);
  }
  // A chain's label text is held against a digit level's, its top's against its own.
  if (multilevel) levels.forEach((level, i) => {
    if (level.kind !== 'number' || level.numType === NO_NUMBER) return;
    const def = listLevelDef(el, i + 1)!, shown = shownChain(def, i + 1);
    if (shown !== chainOf(1, i + 1)) level.numChain = shown;
    if (i && chainLevels(shown).length < 2) return;
    const top = i || chainLevels(shown).length > 1 || knownNumFormat(odfNumFormatOf(def)) === '1' ? undefined : level.numType;
    if (top) level.chainTop = top;
    delete level.numSuffix;
    Object.assign(level, affixes(def, top ?? 'decimal'));
  });
  const style: ListStyle = { name, levels };
  if (builtin) style.builtin = true;
  if (multilevel) style.multilevel = true;
  return style;
}

// The block's yardstick plus what the run's character style provides.
function charDefaults(ctx: Ctx, base: BlockDefaults, odfName: string): BlockDefaults {
  const props = ctx.resolver.spanTextProps(odfName);
  const fonts = ownFont(base.fonts, ctx.resolver.fontFamilyOf(props));
  const asianFonts = withFont(base.asianFonts, ctx.resolver.asianFontOf(props));
  const weight = props['fo:font-weight'];
  const fontStyle = props['fo:font-style'];
  const langs = langTagsOfProps(props);
  return {
    ...base,
    lang: langs.west ?? base.lang,
    langAsian: langs.asian ?? base.langAsian,
    fontSizePt: fontSizeToPt(props['fo:font-size']) ?? base.fontSizePt,
    boldByDefault: weight ? weight === 'bold' || parseInt(weight, 10) >= 600 : base.boldByDefault,
    fonts,
    asianFonts,
    color: (props['fo:color'] && normalizeColor(props['fo:color'])) || (autoColor(props) ? AUTO_COLOR : base.color),
    italic: fontStyle ? fontStyle === 'italic' || fontStyle === 'oblique' : base.italic,
    underline: props['style:text-underline-style'] ? lineSig(props, 'underline') : base.underline,
    strike: props['style:text-line-through-style'] ? lineSig(props, 'line-through') : base.strike,
    caps: (capsFromOdf(props) ?? base.caps) || null,
    letterSpacingPt: letterSpacingOf(props) ?? base.letterSpacingPt,
    kerning: kerningOf(props) ?? base.kerning,
    features: ctx.resolver.fontFeaturesOf(props).features ?? base.features,
    ...effectDefaults(props, base),
    eastAsian: { ...base.eastAsian, ...eastAsianFromOdf(props) },
    emphasis: emphasisOf(props) === false ? null : emphasisOf(props) || base.emphasis,
    runBox: runBoxOf(props, base.runBox),
  };
}

// The file's own style of a heading level, null where it defines none.
const levelStyleOf = (ctx: Ctx, level: number): string | null =>
  [...ctx.styleNames].find(([, shown]) => shown === `Heading ${level}`)?.[0] ?? null;

// What text that names none of them is: said outright by a heading under another style than
// its level's, whose look would show otherwise.
const TEXT_OFFS: PropMap = {
  'style:use-window-font-color': 'true', 'style:text-underline-style': 'none', 'style:text-line-through-style': 'none',
  'fo:text-transform': 'none', 'fo:font-variant': 'normal', 'style:text-outline': 'false', 'fo:text-shadow': 'none',
  'style:font-relief': 'none', 'text:display': 'true', 'style:text-emphasize': 'none', 'style:text-combine': 'none',
  'style:text-rotation-angle': '0', 'style:text-blinking': 'false',
};

function convertParaLike(el: Element, ctx: Ctx, kind: BlockKind, boldByDefault = false, listHeading = false): Node {
  const { resolver } = ctx;
  const styleName = el.getAttributeNS(NS.text, 'style-name');
  let paraProps = resolver.paraProps(styleName);
  let baseTextProps = resolver.paraTextProps(styleName);

  // A <text:h> that *is* an item of chapter numbering — the numbered heading both word
  // processors write — stays a paragraph here; the editor numbers a chapter from its
  // outline. `listHeading`: a heading after the item's paragraph, or in a real list.
  const isHeading = el.localName === 'h' && (kind !== 'list' || listHeading);
  let level = 1, counts = 1;
  if (isHeading) {
    const raw = parseInt(el.getAttributeNS(NS.text, 'outline-level') ?? '1', 10);
    level = Math.min(MAX_HEADING_LEVEL, Math.max(1, Number.isFinite(raw) ? raw : 1));
    counts = kind === 'list' ? countsInItem(el, level, resolver) : headingCountsOn(el, level, resolver);
    level = Math.min(MAX_HEADING_LEVEL, parseInt(el.getAttributeNS(EDENTEXT_NS, 'heading-level') ?? '', 10) || level);
  }

  // The file's own named style for this block (an automatic style is direct formatting
  // layered on top of it); everything it already provides is not direct formatting.
  const named = resolver.namedAncestor(styleName);
  // Only a body block carries its style's name (below); anywhere else — a cell, a text
  // box — the formatting has to become direct, so it is measured against the default
  // style instead: the one `p:not([data-style])` re-applies (styleSheet.ts). A heading
  // keeps its level's yardstick, which is what `hN:not([data-style])` re-applies: the
  // file's style of that level, which under any other one it states its look against.
  // A header/footer zone renders its paragraphs in the default style's text half alone
  // (styleSheet.ts), so that is what its formatting is measured against.
  const levelStyled = isHeading && !!named && (ctx.styleNames.get(named) ?? named) === `Heading ${level}`;
  const otherStyled = isHeading && !!named && kind !== 'body' && !levelStyled;
  const yardstick = kind === 'body' || levelStyled ? named : otherStyled ? levelStyleOf(ctx, level) : isHeading ? null : DEFAULT_STYLE;
  const defaults = blockDefaults(resolver, yardstick, isHeading ? level : null, boldByDefault);
  if (kind === 'zone' && !isHeading) Object.assign(defaults, NO_PARA_DEFAULTS);
  defaults.shadeBold = ctx.shadeBold;
  if (otherStyled) {
    if (fontSizeToPt(baseTextProps['fo:font-size']) != null) defaults.fontSizePt = 0;
    defaults.fonts = new Set();
    defaults.statesLook = true;
    baseTextProps = { ...TEXT_OFFS, ...baseTextProps };
  }
  // A cell paragraph's spacing is the exception: editor.css zeroes it whatever the default
  // style declares (only that rule outranks the style's — not the `li p` one, and not for a
  // heading), so the file's own margins there are direct formatting.
  if (kind === 'cell' && !isHeading) { defaults.marginTopPt = 0; defaults.marginBottomPt = 0; }

  // A style:master-page-name switches the page master, which is how ODF gives a section
  // its own header/footer; the block that does it opens that section, and from it on
  // the blocks measure against that master's text width.
  const master = kind === 'body' || (kind === 'list' && leadsBodyList(el)) ? resolver.masterPageOf(styleName) : null;
  const opensSection = !!master && opensMaster(master, ctx);
  if (opensSection) {
    // The same paragraph carries the number the section restarts at, if it does.
    const restart = Number(paraProps['style:page-number']);
    openSection(el, master!, Number.isFinite(restart) ? clampPageStart(restart) : null, ctx);
  }
  paraProps = resolver.blockParaProps(styleName);
  const styledLine = lineSpacingOf(resolver.paraProps(resolver.namedAncestor(styleName)));
  const attrs = blockAttrs(paraProps, baseTextProps, defaults, kind, resolver, styledLine);
  // A body block keeps the flag where it differs from its style's, drawn by paragraphStyle.ts
  // between body siblings; beside a list item, and anywhere else, where the block carries no
  // style name, the rule resolves into its spacing.
  const ctxOwn = paraProps['style:contextual-spacing'] === 'true';
  if (kind === 'list') {
    const base = resolver.paraProps(yardstick)['style:contextual-spacing'] === 'true';
    if (ctxOwn !== base) attrs.contextualSpacing = ctxOwn;
    (attrs as { [FILE_SPACING]?: FileSpacing })[FILE_SPACING] = { base, stated: { spaceBefore: attrs.spaceBefore, spaceAfter: attrs.spaceAfter },
      usual: { spaceBefore: defaults.marginTopPt, spaceAfter: defaults.marginBottomPt } };
  }
  if (kind === 'body') {
    if (ctxOwn !== (named ? resolver.paraProps(named)['style:contextual-spacing'] === 'true' : false)) attrs.contextualSpacing = ctxOwn;
    if (ctxOwn) applyContextualSpacing(el, styleName, attrs, resolver, true);
  } else if (ctxOwn) applyContextualSpacing(el, styleName, attrs, resolver);
  if (master) {
    // Naming a master *is* a page break, even where the page already uses that one
    // (probed) — which is how a book starts every chapter on a fresh page. Only the
    // document's first block has nothing above it to break from.
    if (ctx.bodyBlocks) attrs.breakBefore = 'page';
    if (opensSection) attrs.sectionBreak = true;
  } else if (kind === 'body' && named && resolver.paraProps(named)['fo:break-before'] === 'page') {
    // The named style's page break before is the registry's (paragraphStyle.ts lends it);
    // a block whose own style says auto keeps that as 'none'.
    if (attrs.breakBefore === 'page') delete attrs.breakBefore;
    else if (attrs.breakBefore == null) attrs.breakBefore = 'none';
  }
  if (kind === 'body') ctx.bodyBlocks++;
  // Tab stops live in a child element of the paragraph properties, so they come from
  // the resolver's own walk rather than the flattened paraProps. A body block's named
  // style lends its own (paragraphStyle.ts): the block carries a set only where it differs.
  const stops = formatTabStops(resolver.tabStops(styleName, kind === 'list' && ctx.listText
    ? lengthToCm(resolver.itemIndents(styleName, ctx.listText.style).left) ?? ctx.listText.cm : null));
  const namedStops = kind === 'body' && named ? formatTabStops(resolver.tabStops(named)) : null;
  if (stops && stops !== namedStops) attrs.tabStops = stops;
  else if (!stops && namedStops) attrs.tabStops = 'none';
  // So is the drop cap; its character style is a style the document uses.
  const cap = resolver.dropCap(styleName);
  if (cap) {
    if (cap.style) ctx.usedCharStyles.add(cap.style);
    attrs.dropCap = normalizeDropCap({ ...cap, style: cap.style ? ctx.charStyleNames.get(cap.style) ?? decodeStyleName(cap.style) : null });
  }
  // A run inherits the block's own size (attrs.fontSize below), not the default style's,
  // so that is what it is measured against — else a list item whose style sets 11pt drops
  // every 12pt run as "the style supplies it" and renders them at 11.
  const markSizePt = fontSizeToPt(baseTextProps['fo:font-size']);
  // The block's own language, which its runs are measured against; the document's is
  // the default and no formatting.
  const ownLangs = langTagsOfProps(baseTextProps);
  const blockLang = ownLangs.west ?? defaults.lang;
  const blockLangAsian = ownLangs.asian ?? defaults.langAsian;
  // A block in a complex-script language says so in that slot alone, or beside a western
  // default every block repeats; its runs are measured against the block's.
  const blockLangComplex = ownLangs.complex ?? defaults.langComplex;
  // In a block with a font of its own (attrs.fontFamily below) every run states its font,
  // one in the default style's too.
  const markFont = resolver.fontFamilyOf(baseTextProps);
  const ownFamily = !!markFont && !defaults.fonts.has(markFont.toLowerCase());
  const runDefaults = {
    ...(markSizePt != null && Math.abs(markSizePt - defaults.fontSizePt) > 0.05
      ? { ...defaults, fontSizePt: markSizePt }
      : defaults),
    ...(ownFamily ? { fonts: new Set<string>() } : {}),
    lang: blockLang,
    langAsian: blockLangAsian,
    langComplex: blockLangComplex,
  };
  const former = ownFormat(el.getAttributeNS(EDENTEXT_NS, 'format-change')), around = ctx.former;
  ctx.former = former?.old ? formerBase(former.old, ctx) : null;
  const content = convertInline(el, ctx, baseTextProps, runDefaults);
  ctx.former = around;

  // The block's size is the line-height floor of every line: the paragraph's own (as the
  // docx paragraph mark), but runs of several sizes give it their smallest, or a line of
  // only smaller text keeps a taller strut than LibreOffice sets.
  const markSize = fontSizeToPt(baseTextProps['fo:font-size']);
  if (markSize != null && Math.abs(markSize - defaults.fontSizePt) > 0.05) attrs.fontSize = formatPt(markSize);
  const strut = smallestRunStrut(content, `${markSizePt ?? defaults.fontSizePt}pt`, `${defaults.fontSizePt}pt`);
  if (strut && Math.abs(parseFloat(strut) - defaults.fontSizePt) > 0.05) attrs.fontSize = strut;
  else if (strut) delete attrs.fontSize;
  // The mark beside content (`markRun`): the paragraph's own text properties, under LibreOffice's
  // marker style; beside a lone field or picture it is what a new line there takes. A line holding only the mark (after a closing break) is set by it (probed).
  const hasText = content.some((n) => n.type === 'text');
  const markerStyle = content.length && ctx.markerStyles ? el.getAttributeNS(NS.loext, 'marker-style-name') : null;
  const markMarks = hasText || markerStyle ? marksFor(markerStyle ? layerTextProps(baseTextProps, resolver.spanTextProps(markerStyle)) : baseTextProps, resolver, runDefaults) : [];
  const markPt = parseFloat(markSizeOf(markMarks) ?? `${runDefaults.fontSizePt}`);
  const blockPt = parseFloat(String(attrs.fontSize ?? defaults.fontSizePt));
  const lowered = hasText && content[content.length - 1]?.type === 'hardBreak' && markPt < blockPt - 0.05;
  if (lowered) {
    for (const n of content) {
      if (FONTLESS_INLINE.has(n.type) || styleSets(n, 'fontSize')) continue;
      const ts = (n.marks ??= []).find((m) => m.type === 'textStyle');
      if (!ts) n.marks.push({ type: 'textStyle', attrs: { fontSize: formatPt(blockPt) } });
      else if (ts.attrs?.fontSize == null) ts.attrs = { ...ts.attrs, fontSize: formatPt(blockPt) };
    }
    if (Math.abs(markPt - defaults.fontSizePt) > 0.05) attrs.fontSize = formatPt(markPt);
    else delete attrs.fontSize;
  }
  // Keep with next: a heading does that anyway (pageBreaks.ts). Not the heading class's own
  // (Title, Subtitle): that is the built-in, which the export writes.
  let headingClass: string | null = named;
  while (headingClass && headingClass !== 'Heading') headingClass = resolver.styleParent(headingClass);
  const keepOf = (k: string) => paraProps[k] === 'always' && (!headingClass || resolver.paraProps(headingClass)[k] !== 'always');
  // A body block's named style lends its keeps (paragraphStyle.ts): the block states only a difference.
  const namedProps = kind === 'body' && named ? resolver.paraProps(named) : null;
  const namedKeeps = (k: string) => !!namedProps && namedProps[k] === 'always' && (!headingClass || resolver.paraProps(headingClass)[k] !== 'always');
  if (!isHeading && keepOf('fo:keep-with-next') && !namedKeeps('fo:keep-with-next')) attrs.keepNext = true;
  if (!isHeading && !keepOf('fo:keep-with-next') && namedKeeps('fo:keep-with-next')) attrs.keepNext = false;
  // Unless a heading style the file defines drops it; an undefined one is the built-in.
  if (isHeading && paraProps['fo:keep-with-next'] !== 'always' && resolver.namedAncestor(styleName)) attrs.keepNext = false;
  const lent = yardstick && (kind === 'body' || isHeading) ? resolver.paraProps(yardstick) : null;
  if (paraProps['fo:keep-together'] === 'always' && lent?.['fo:keep-together'] !== 'always') attrs.keepLines = true;
  if (paraProps['fo:keep-together'] !== 'always' && lent?.['fo:keep-together'] === 'always') attrs.keepLines = false;
  const lines = (v: string | undefined) => Number(v ?? 0) > 0;
  // Widow control is lent outside the body as well, there by the default style (see yardstick).
  const lentLines = yardstick && kind !== 'zone' ? resolver.paraProps(yardstick) : null;
  if (lentLines && !(lines(lentLines['fo:widows']) && lines(lentLines['fo:orphans']))) {
    if (attrs.widowControl === false) delete attrs.widowControl;
    else attrs.widowControl = true;
  }
  // "Don't hyphenate this paragraph" — only meaningful where the document hyphenates at
  // all; below that switch it is the default and no formatting.
  if (baseTextProps['fo:hyphenate'] === 'false' && resolver.documentHyphenation()) attrs.noHyphenation = true;
  const dir = directionOf(paraProps, ctx);
  if (dir) attrs.dir = dir;
  if (blockLang && blockLang !== defaults.lang) attrs.lang = blockLang;
  if (blockLangAsian && blockLangAsian !== defaults.langAsian) attrs.langAsian = blockLangAsian;
  // Text of a complex script reads its language from that slot, as the export writes it.
  if (blockLangComplex && blockLangComplex !== defaults.langComplex && dominantScript(el.textContent ?? '') === 'complex') attrs.lang = blockLangComplex;
  if (ownFamily) attrs.fontFamily = markFont;
  const markAsian = resolver.asianFontOf(baseTextProps);
  if (markAsian && !defaults.asianFonts.has(markAsian.toLowerCase())) attrs.fontFamilyAsian = markAsian;
  // Outside the body the named style's font is baked in rather than declared, so runs
  // that all agree on another one still make it the block's, as they do in the body.
  const styleText = kind !== 'body' && named ? resolver.paraTextProps(named) : null;
  const baked = {
    fontSize: styleText && styleText['fo:font-size'] === baseTextProps['fo:font-size'] ? attrs.fontSize : undefined,
    fontFamily: styleText && resolver.fontFamilyOf(styleText) === markFont ? attrs.fontFamily : undefined,
  };
  for (const [k, v] of Object.entries(baked)) if (v != null) delete attrs[k];
  applyUniformRunFont(attrs, content, { fontSize: `${markSizePt ?? defaults.fontSizePt}pt`, fontFamily: markFont ?? null });
  for (const [k, v] of Object.entries(baked)) if (v != null && attrs[k] == null) attrs[k] = v;
  // The runs' shared size is theirs here, not the strut the mark set.
  if (lowered) { if (Math.abs(markPt - defaults.fontSizePt) > 0.05) attrs.fontSize = formatPt(markPt); else delete attrs.fontSize; }
  // Without a marker style the mark is the paragraph's own text properties, kept apart only
  // where a closing break shows it: else every resized paragraph gains a marker style.
  const ownMark = !!markerStyle || (hasText && content[content.length - 1]?.type === 'hardBreak');
  const markRun = ownMark ? ownMarkRun(markMarks, `${markPt}pt`, attrs, defaults.fontSizePt, [...content].reverse().find((n) => n.type === 'text')?.marks ?? []) : null;
  if (markRun) attrs.markRun = markRun;
  // A paragraph without text keeps its automatic style's text properties beyond its named
  // style's as its mark, the font above as its attrs (LibreOffice's empty paragraph format).
  if (!content.length && styleName && named !== styleName) {
    const own = emptyMarkRun(marksBeyond(marksFor(baseTextProps, resolver, runDefaults), marksFor(resolver.paraTextProps(named), resolver, runDefaults)));
    if (own) attrs.markRun = own;
  }
  sinkOffsetFrames(content, lengthToCm(paraProps['fo:margin-top']) ?? 0);

  const node: Node = { type: isHeading ? 'heading' : 'paragraph' };
  if (isHeading) {
    attrs.level = level;
    const numLevel = numLevelFor(ctx.outline, level, counts);
    if (numLevel != null) attrs.numLevel = numLevel;
  }
  if (former) attrs.revFormat = former;
  // Only top-level blocks carry a style: list items and cells reference the producer's
  // own plumbing styles (List_20_Bullet, Table_20_Contents), which are not user styles.
  if (named && kind === 'body') {
    const display = ctx.styleNames.get(named) ?? named;
    ctx.usedStyles.add(named);
    if (display !== (isHeading ? `Heading ${level}` : DEFAULT_STYLE)) attrs.styleName = display;
    if (counts > MAX_OUTLINE_LEVELS && !ctx.numberedStyles.has(display)) ctx.numberedStyles.set(display, counts);
  } else if (isHeading && yardstick) {
    // The level's style renders it, so the sheet needs the file's definition of it.
    ctx.usedStyles.add(yardstick);
  } else if (isHeading) ctx.plainHeading = true;
  if (Object.keys(attrs).length) node.attrs = attrs;
  if (content.length) node.content = content;
  return withParagraphMarks(node, ctx, kind);
}

// EdenText's own record of a former format, JSON in an attribute. Its values end up in
// styles, so anything that could be more than one goes, as does a shape no block has.
function ownJson(json: string | null): unknown {
  const plain = (v: unknown): boolean => (typeof v === 'string' ? !/[\\;{}<]|\b(?!rgba?\(|hsla?\()[\w-]+\(/.test(v)
    : v && typeof v === 'object' ? Object.values(v).every(plain) : true);
  try { const v = JSON.parse(json || 'null'); return plain(v) ? v : null; } catch { return null; }
}
const typed = (v: unknown, types?: string[]): v is { type: string } => {
  const type = (v as { type?: unknown } | null)?.type;
  return typeof type === 'string' && (!types || types.includes(type));
};
function ownFormat(json: string | null, types = ['paragraph', 'heading']): Partial<RevFormat> | null {
  const v = ownRecord(json), old = v?.old;
  if (!v || !typed(old, types) || (old.list && !(Array.isArray(old.list) && old.list.every((l) => typed(l, ['bulletList', 'orderedList']))))) return null;
  const { span, ...rest } = old, spans = Array.isArray(span) && span.length === 2 && span.every((n) => Number.isInteger(n) && n > 0);
  return { ...v, old: spans ? { ...rest, span } : rest };
}
// Who changed what and when is text, which may hold what a value may not.
function ownRecord(json: string | null): RevFormat | null {
  let v: Record<string, unknown> | null = null;
  try { v = JSON.parse(json || 'null'); } catch { return null; }
  if (!v || typeof v !== 'object') return null;
  const { id, author, date, comment } = v;
  return { id: String(id ?? ''), author: String(author ?? ''), date: String(date ?? ''), ...(typeof comment === 'string' && comment ? { comment } : {}), old: ownJson(JSON.stringify(v.old ?? null)) as BlockFormat | null };
}
// The change of a cell in a recorded column that runs through a merged cell; its text's record
// where that is the same change, as the file numbers and dates it (and names a nameless author).
function ownLine(json: string, inText: RevMark | undefined): RevMark | undefined {
  let v: Record<string, unknown> | null = null;
  try { v = JSON.parse(json || 'null'); } catch { return undefined; }
  const out: RevMark = {};
  for (const kind of ['insertion', 'deletion'] as const) {
    const rev = v?.[kind] ? ownRecord(JSON.stringify(v[kind])) : null;
    if (!rev) continue;
    const { old: _none, ...attrs } = rev, text = inText?.[kind], second = (d: string) => d.slice(0, 19);
    out[kind] = text && (!attrs.author || text.author === attrs.author) && second(text.date) === second(attrs.date) ? text : attrs;
  }
  return Object.keys(out).length ? out : undefined;
}
// The style a block had, as its runs are measured against it.
function formerBase(old: { type: string; attrs?: Record<string, unknown> }, ctx: Ctx): NonNullable<Ctx['former']> {
  const level = old.type === 'heading' ? Math.min(MAX_HEADING_LEVEL, Math.max(1, Number(old.attrs?.level) || 1)) : null;
  const display = typeof old.attrs?.styleName === 'string' ? old.attrs.styleName : level ? `Heading ${level}` : DEFAULT_STYLE;
  const named = [...ctx.styleNames].find(([, shown]) => shown === display)?.[0] ?? display.replace(/ /g, '_20_');
  return { props: ctx.resolver.paraTextProps(named), defaults: blockDefaults(ctx.resolver, named, level, false) };
}
const ownMarks = (json: string | null): Record<string, unknown>[] | null => {
  const v = ownJson(json);
  // A link is no format: one here would pass by the check of its address.
  return Array.isArray(v) && v.every((m) => typed(m) && !UNFORMATTED_MARKS.has(m.type)) ? v : null;
};

// The format change of a struck run, on a span around it.
function ownRunFormat(json: string | null): Record<string, unknown> | null {
  const v = ownRecord(json);
  return v && { ...v, old: ownMarks(JSON.stringify(v.old)) };
}

// A paragraph mark struck through: the registry holds a block per side, the body one
// paragraph with REV_BREAK where the mark was. It parts again, each side in its own
// registry block's format, the only place that keeps the second side's (review.md).
const REV_BREAK = '__revBreak';

// The change of a recorded row or cell, which ODF keeps on the first change in its text;
// the U+200D that opens such a line (or stands in for an empty one) goes.
function lineChange(nodes: Node[]): RevMark | undefined {
  for (const node of nodes) {
    const content = node.content ?? [];
    const at = content.findIndex((n) => n.marks?.some((m) => m.type === 'insertion' || m.type === 'deletion'));
    if (at >= 0) {
      const text = content[at], rev = Object.fromEntries(text.marks!.filter((m) => m.type === 'insertion' || m.type === 'deletion').map((m) => [m.type, m.attrs]));
      if (text.text?.startsWith('\u200D')) {
        if (text.text.length > 1) text.text = text.text.slice(1);
        else content.splice(at, 1);
      }
      return rev;
    }
    const nested = lineChange(content);
    if (nested) return nested;
  }
  return undefined;
}

// The lists a registry block stands in, outermost first.
function listsAround(el: Element): Element[] {
  const out: Element[] = [];
  for (let up = el.parentElement; up && up.localName !== 'deletion'; up = up.parentElement) if (up.localName === 'list') out.unshift(up);
  return out;
}

// Such a list without its items, read by its style and first number; it counts for no list after it.
function listShell(list: Element, ctx: Ctx, depth: number): Node {
  const el = list.cloneNode(false) as Element, ends = new Map(ctx.listEnds);
  const style = listsAround(list)[0]?.getAttributeNS(NS.text, 'style-name') ?? null;
  const item = list.ownerDocument.createElementNS(NS.text, 'text:list-item'), start = list.firstElementChild?.getAttributeNS(NS.text, 'start-value');
  if (start) item.setAttributeNS(NS.text, 'text:start-value', start);
  el.append(item);
  const [{ type, attrs }] = convertList(el, ctx, style, depth);
  ctx.listEnds = ends;
  return { type, ...(attrs ? { attrs } : {}) };
}

function withParagraphMarks(node: Node, ctx: Ctx, kind: BlockKind): Node {
  const open = [...ctx.openInsertions.values()].pop();
  const shape = (el: unknown) => {
    const block = el as Element;
    if (!block.getAttributeNS(NS.text, 'style-name')) return node;
    return convertParaLike(block.cloneNode(false) as Element, ctx, kind === 'body' && listsAround(block).length ? 'list' : kind, false, block.localName === 'h');
  };
  const parts: Node[] = [];
  type Break = { rev: unknown; after: unknown; before: unknown };
  let run: Node[] = [], last = null as Break | null, depth = 0, top = 0;
  const depthOf = (el: unknown) => listsAround(el as Element).length;
  // Our own word on which lists and items the block shares with the one before (export/odt.ts).
  const placed = ({ before, after }: Break) => {
    const said = (after as Element).getAttributeNS(EDENTEXT_NS, 'within'), within = said ? Number(said) : NaN;
    const above = depthOf(before), below = depthOf(after), base = above - depth;
    depth += below - above;
    further = below > 0 && below <= above && within === 2 * below;
    const kept = within / 2;
    if (!Number.isInteger(kept) || kept >= Math.min(above, below) || kept >= base || kept < 0) return;
    parts.push({ type: 'paragraph', listEnd: true, shift: kept - base });
    top = Math.min(top, kept - base);
  };
  let further = false;
  const close = (el: unknown, rev?: unknown) => {
    const { type, attrs } = el ? shape(el) : node;
    // Below the outermost block so far it goes back into that one's sub-lists.
    const shift = depth > top ? depth - top : depth;
    top = Math.min(top, depth);
    const lists = shift > 0 ? listsAround(el as Element).slice(-shift).map((list, i, all) => listShell(list, ctx, depthOf(el) - all.length + i + 1)) : null;
    const rest = !!lists && (el as Element).getAttributeNS(EDENTEXT_NS, 'rest') === 'true';
    parts.push({ type, ...(shift ? { shift } : {}), ...(rest ? { rest } : {}), ...(further ? { further } : {}), ...(lists ? { lists } : {}), ...(attrs || rev ? { attrs: { ...attrs, ...(rev ? { revMark: rev } : {}) } } : {}), ...(run.length ? { content: run } : {}) });
    run = [];
  };
  for (const n of node.content ?? []) {
    if (n.type !== REV_BREAK) { run.push(n); continue; }
    last = n.attrs as Break;
    close(last.before, last.rev);
    placed(last);
  }
  if (!last) {
    if (open) node.attrs = { ...node.attrs, revMark: { insertion: open } };
    return node;
  }
  close(last.after, open ? { insertion: open } : undefined);
  // What opened the section or the page stays on the block that comes first, unless the
  // registry has the break on a later one.
  const { breakBefore, sectionBreak } = node.attrs ?? {};
  const later = parts.slice(1).some((p) => p.attrs?.breakBefore);
  if (breakBefore || sectionBreak) parts[0].attrs = { ...parts[0].attrs, ...(breakBefore && !later ? { breakBefore } : {}), ...(sectionBreak ? { sectionBreak } : {}) };
  return { ...parts[0], parts };
}

// textAlign / lineHeight / spaceBefore / spaceAfter from resolved paragraph
// props, suppressing values that match the editor's defaults for this context.
function blockAttrs(paraProps: PropMap, textProps: PropMap, defaults: BlockDefaults, kind: BlockKind, resolver: StyleResolver, styledLine: string | null): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};

  // Measured against the named style's own alignment: what the style supplies is not
  // direct formatting, and a block overriding it back needs the attr to win. Where the
  // style has none, the edge the block's direction starts at is no formatting either.
  const ta = resolver.textAlign(paraProps);
  const base = defaults.textAlign ?? startEdge(resolver, paraProps);
  if (ta !== null && ta !== base) attrs.textAlign = ta;

  // The proportional spacing a header/footer takes from its style is left out: LibreOffice lays the
  // band out at single height (measured: 10pt in a 115% style reserves one plain line).
  const lh = lineSpacingOf(paraProps);
  const widened = kind === 'zone' && lh != null && lh === styledLine && !lh.endsWith('pt') && Number(lh) > 1;
  if (lh != null && lh !== defaults.lineHeight && !widened) attrs.lineHeight = lh;
  if (paraProps['style:snap-to-layout-grid'] === 'false') attrs.snapToGrid = false;

  const defTop = defaults.marginTopPt;
  const defBottom = defaults.marginBottomPt;
  // An unspecified fo:margin is ODF's default of 0, which is also the editor's
  // paragraph default — so it is suppressed, and a file that does declare spacing
  // (e.g. LO's 0.212cm Text Body) keeps it as an explicit value.
  const mt = lengthToPt(paraProps['fo:margin-top']) ?? 0;
  const mb = lengthToPt(paraProps['fo:margin-bottom']) ?? 0;
  if (Math.abs(mt - defTop) > EPS_PT) attrs.spaceBefore = snapPt(mt);
  if (Math.abs(mb - defBottom) > EPS_PT) attrs.spaceAfter = snapPt(mb);

  // Left indent → fo:margin-left (cm). Skip lists: their indent lives in the
  // list-style level properties, not paraProps. What the style already indents is not
  // direct formatting.
  // LibreOffice's font-relative loext: twins (in `ic`, characters) win over the fo: ones.
  const ic = (v: string | undefined) => { const m = /^(-?[\d.]+)ic$/.exec(v ?? ''); return m ? parseFloat(m[1]) : 0; };
  if (kind !== 'list') {
    const ml = lengthToPt(paraProps['fo:margin-left']) ?? 0;
    const leftChars = ic(paraProps['loext:margin-left']);
    if (leftChars > 0) attrs.indentChars = leftChars;
    else if (Math.abs(ml - defaults.indentPt) > EPS_PT) attrs.indent = Math.round((ml / 72) * 2.54 * 100) / 100;
    // fo:text-indent is the first line only; negative is a hanging indent.
    const chars = ic(paraProps['loext:text-indent']);
    const ti = lengthToCm(paraProps['fo:text-indent']);
    if (chars) attrs.indentFirstChars = chars;
    else if (ti != null && Math.abs(ti - defaults.indentFirstCm) > 0.02) attrs.indentFirst = Math.round(ti * 100) / 100;
  }
  const mr = lengthToCm(paraProps['fo:margin-right']);
  const rightChars = ic(paraProps['loext:margin-right']);
  if (rightChars > 0) attrs.indentRightChars = rightChars;
  else if (mr != null && Math.abs(mr - defaults.indentRightCm) > 0.02) attrs.indentRight = Math.round(mr * 100) / 100;

  // Manual page or column break (fo:break-before). A cell block can't carry one —
  // LibreOffice ignores it inside a table.
  if (kind !== 'cell' && paraProps['fo:break-before'] === 'page') attrs.breakBefore = 'page';
  if ((kind === 'body' || kind === 'list') && paraProps['fo:break-before'] === 'column') attrs.breakBefore = 'column';
  // fo:break-after is the same break seen from the block above; convertBlocks moves it
  // onto the next block, which is what the editor can express.
  if (kind === 'body' && (paraProps['fo:break-after'] === 'page' || paraProps['fo:break-after'] === 'column')) attrs.breakAfter = paraProps['fo:break-after'];

  // Widow-orphan control: LibreOffice writes 0 for "off", and a file declaring neither
  // anywhere in the chain has none either (probed: a lone last line goes over).
  const lines = (v: string | undefined) => Number(v ?? 0) > 0;
  if (!lines(paraProps['fo:widows']) || !lines(paraProps['fo:orphans'])) attrs.widowControl = false;

  // Paragraph background ("colored field") + per-side borders ("rule line"), less
  // what the named style supplies.
  const box = paraBoxAttrs(paraProps);
  for (const [k, v] of Object.entries(box)) if (defaults.box[k] !== v) attrs[k] = v;
  if (defaults.box.backgroundColor && !box.backgroundColor) attrs.backgroundColor = 'transparent';
  for (const side of RULE_SIDES) if (defaults.box[side] && !box[side]) attrs[side] = 'none';
  if (defaults.box.borderJoin === false && box.borderJoin == null && RULE_SIDES.some((s) => box[s])) attrs.borderJoin = true;

  return attrs;
}

// style:contextual-spacing drops a paragraph's own spacing towards a neighbour of the
// same style — LibreOffice's List styles carry it. The suppressed side becomes an explicit 0,
// which settleListSpacing turns into the live setting in a list, as on the docx path.
function applyContextualSpacing(el: Element, styleName: string | null, attrs: Record<string, unknown>, resolver: StyleResolver, listedOnly = false): void {
  // Same style is the same named style: automatic styles differ by their direct formatting.
  const own = resolver.namedAncestor(styleName);
  const listed = (sib: Element) => sib.parentElement?.namespaceURI === NS.text
    && ['list-item', 'list-header'].includes(sib.parentElement.localName);
  const same = (sib: Element | null) => !!sib && (!listedOnly || listed(sib))
    && resolver.namedAncestor(sib.getAttributeNS(NS.text, 'style-name')) === own;
  if (same(flowSibling(el, 'previous'))) attrs.spaceBefore = 0;
  if (same(flowSibling(el, 'next'))) attrs.spaceAfter = 0;
}

// The paragraph before or after this one in the flow: its own sibling, or — in a list,
// where each item wraps its paragraphs and a deeper list wraps them again — the
// neighbouring item's nearest one, climbing out of the item a nested list opens with.
function flowSibling(el: Element, dir: 'previous' | 'next'): Element | null {
  const isPara = (e: Element) => e.namespaceURI === NS.text && (e.localName === 'p' || e.localName === 'h');
  const step = (e: Element) => (dir === 'previous' ? e.previousElementSibling : e.nextElementSibling);
  // The nearest paragraph inside a list or item, from whichever end the walk arrives at.
  const inside = (e: Element): Element | null => {
    if (isPara(e)) return e;
    const kids = Array.from(e.children);
    for (const k of dir === 'previous' ? kids.reverse() : kids) {
      const found = inside(k);
      if (found) return found;
    }
    return null;
  };
  for (let node: Element | null = el; node; node = node.parentElement) {
    for (let s = step(node); s; s = step(s)) {
      const found = inside(s);
      if (found) return found;
    }
    const parent = node.parentElement;
    const wrapper = parent && parent.namespaceURI === NS.text
      && (parent.localName === 'list-item' || parent.localName === 'list'
        || parent.localName === 'list-header');
    if (!wrapper) return null;
  }
  return null;
}

// Paragraph background + per-side border attrs (paragraphBox.ts) from resolved paraProps.
// Each key is omitted when absent so a paragraph with no box props stays clean. Borders:
// a per-side fo:border-* overrides the all-sides fo:border; 'none' ⇒ no border (undefined).
export function paraBoxAttrs(paraProps: PropMap): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  const bg = paraProps['fo:background-color'];
  if (bg && bg !== 'transparent') {
    const c = normalizeColor(bg);
    if (c) out.backgroundColor = c;
  }
  const all = paraProps['fo:border'];
  const sides: [RuleSide, string][] = [
    ['borderTop', 'fo:border-top'],
    ['borderRight', 'fo:border-right'],
    ['borderBottom', 'fo:border-bottom'],
    ['borderLeft', 'fo:border-left'],
  ];
  const pads: Partial<Record<RuleSide, number>> = {};
  for (const [attr, key] of sides) {
    const raw = paraProps[key] ?? all;
    if (raw == null) continue;
    const v = borderAttrFromOdf(raw, false);
    if (v && v !== 'none') {
      out[attr] = v;
      pads[attr] = snapPt(lengthToPt(paraProps[key.replace('border', 'padding')] ?? paraProps['fo:padding']) ?? 0);
    }
  }
  const pad = packPads(pads);
  if (pad) out.borderPadding = pad;
  // Only a ruled block has rules to merge.
  if (sides.some(([attr]) => out[attr]) && paraProps['style:join-border'] === 'false') out.borderJoin = false;
  return out;
}

// Round to 2 decimals; snap to the integer when within producer rounding noise
// (6pt → LO's 0.212cm → 6.0094pt → 6).
function snapPt(v: number): number {
  const r = Math.round(v * 100) / 100;
  const i = Math.round(r);
  return Math.abs(r - i) <= 0.03 ? i : r;
}

// ---- date/time fields ---------------------------------------------------------

// Parse a <number:date-style>/<number:time-style> body into our token model so it can
// be matched to a catalog format. number:style="long" = padded/4-digit, and hours
// become 12-hour when an am-pm token is present.
function parseNumberStyleTokens(styleEl: Element): Token[] {
  const toks: Token[] = [];
  for (const c of Array.from(styleEl.children)) {
    if (c.namespaceURI !== NS.number) continue;
    const long = c.getAttributeNS(NS.number, 'style') === 'long';
    switch (c.localName) {
      case 'text': toks.push({ t: 'lit', s: c.textContent ?? '' }); break;
      case 'year': toks.push({ t: 'year', long }); break;
      case 'month': {
        const textual = c.getAttributeNS(NS.number, 'textual') === 'true';
        toks.push({ t: 'month', style: textual ? (long ? 'longText' : 'shortText') : (long ? 'num2' : 'num') });
        break;
      }
      case 'day': toks.push({ t: 'day', pad: long }); break;
      case 'day-of-week': toks.push({ t: 'weekday', long }); break;
      case 'hours': toks.push({ t: 'hour24', pad: long }); break;
      case 'minutes': toks.push({ t: 'minute' }); break;
      case 'seconds': toks.push({ t: 'second' }); break;
      case 'am-pm': toks.push({ t: 'ampm' }); break;
    }
  }
  if (toks.some(t => t.t === 'ampm')) {
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].t === 'hour24') toks[i] = { t: 'hour12', pad: (toks[i] as { pad: boolean }).pad };
    }
  }
  return toks;
}

// ISO local datetime for the node's `value`: a date-value or dateTime time-value is
// kept; a legacy PThHmMsS time-value is placed on today's date (only its time renders).
function fieldValue(kind: 'date' | 'time', raw: string | null): string {
  const m = kind === 'time' && raw ? /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(raw) : null;
  if (m) {
    const now = new Date();
    now.setHours(Number(m[1] ?? 0), Number(m[2] ?? 0), Number(m[3] ?? 0), 0);
    return toDateValue(now);
  }
  // A day alone is that day everywhere, not midnight UTC.
  if (raw && /^\d{4}-\d\d-\d\d$/.test(raw)) raw += 'T00:00:00';
  const d = raw ? new Date(raw) : null;
  return d && !isNaN(d.getTime()) ? raw! : '';
}

// A <text:date>/<text:time> whose data style matches a known format → a live field
// node; returns null (keep the shown text) for an unrecognised format.
function convertDateTimeField(e: Element, ctx: Ctx): Node | null {
  const styleEl = ctx.resolver.numberStyle(e.getAttributeNS(NS.style, 'data-style-name'));
  if (!styleEl) return null;
  const tokens = parseNumberStyleTokens(styleEl);
  // Kind follows the number style's actual tokens, not the element name: OpenOffice
  // can wrap a date field in <text:time> yet reference a date-style, and vice versa.
  const kind = numberStyleKind(tokens) ?? (e.localName === 'time' ? 'time' : 'date');
  // A style the catalog does not list rides its own DOCX picture as the key, which
  // renders and re-exports the same (dateTime.ts findFormat).
  const format = matchFormat(tokens, kind) ?? (tokens.length ? docxPicture({ key: '', kind, tokens }) : null);
  if (!format) return null;
  const fixed = e.getAttributeNS(NS.text, 'fixed') === 'true';
  const raw = e.getAttributeNS(NS.text, 'date-value') ?? e.getAttributeNS(NS.text, 'time-value');
  return { type: 'dateTimeField', attrs: { kind, format, fixed, value: fieldValue(kind, raw) } };
}

// A key too short for a hash is what LibreOffice stands in for a DOCX protection without one.
// Our own item keeps a DOCX file's hash (w:documentProtection), which LibreOffice ignores.
function odfRecordLock(files: Record<string, Uint8Array>): RecordLock | null {
  const xml = files['settings.xml'] ? strFromU8(files['settings.xml']) : '';
  const key = /RedlineProtectionKey"[^>]*>([^<]+)</.exec(xml)?.[1];
  const word = /EdentextRecordLockWord"[^>]*>([^<]+)</.exec(xml)?.[1]?.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  const own = word && isWordAttrs(word) ? { word } : {};
  if (!key) return word ? own : null;
  // A key that is no base64 (a damaged or crafted file) is none: the document still opens.
  let bytes = 0;
  try { bytes = atob(key).length; } catch { /* not base64 */ }
  return bytes >= 20 ? { key, ...own } : own;
}

// Our own items name the mode and its password; else LibreOffice's form protection and
// "open read-only" are the nearest (probed: its reading of a DOCX's forms and read only).
function odfEditRestriction(files: Record<string, Uint8Array>): EditRestriction | null {
  const xml = files['settings.xml'] ? strFromU8(files['settings.xml']) : '';
  const item = (name: string) => new RegExp(`config:name="${name}"[^>]*>([^<]*)<`).exec(xml)?.[1];
  const own = item('EdentextEditRestriction');
  const mode = (own && ['readOnly', 'comments', 'forms'].includes(own) ? own
    : item('ProtectForm') === 'true' ? 'forms' : item('LoadReadonly') === 'true' ? 'readOnly' : null) as RestrictionMode | null;
  if (!mode) return null;
  const key = item('EdentextEditRestrictionKey')?.match(/^[A-Za-z0-9+/]+=*$/)?.[0];
  const word = item('EdentextEditRestrictionWord')?.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  return { mode, ...(key ? { key } : {}), ...(word && isWordAttrs(word) ? { word } : {}) };
}

// Whether the document records revisions: the registry's own flag, which ODF defaults
// to true where the element is there without it. No registry at all records nothing.
function odfRecordChanges(body: Element): boolean {
  const registry = body.getElementsByTagNameNS(NS.text, 'tracked-changes')[0];
  return !!registry && registry.getAttributeNS(NS.text, 'track-changes') !== 'false';
}

type OdfRevision = { kind: 'insertion' | 'deletion' | 'formatChange'; author: string; date: string; moveId?: string; comment?: string; cell?: FormerCell | null; text: string; paras: Element[]; old?: Record<string, unknown>[] | null; under?: { author: string; date: string; comment?: string } };

// The attrs of a change's mark; what its paragraphs share goes on the paragraph marks too.
const revisionAttrs = (id: string, { author, date, moveId, comment }: OdfRevision) =>
  ({ id, author, date, ...(moveId ? { moveId } : {}), ...(comment ? { comment } : {}) });

// A box recorded whole carries its change on the text in it too, as the editor records it.
function markRecorded(node: Node, marks: Mark[]): void {
  node.marks = [...(node.marks ?? []), ...marks];
  if (node.type !== 'textBox') return;
  const into = (n: Node): void => n.content?.forEach((child) => {
    if (n.type !== 'paragraph' && n.type !== 'heading') into(child);
    else if (!child.marks?.some((m) => marks.some((o) => o.type === m.type))) markRecorded(child, marks);
  });
  into(node);
}

// The U+200B on either side of a recorded frame free of the line (markRecordedFrames in the
// export, and LibreOffice reading a DOCX) is no text: one goes on each side, within the change.
const unmarkedFrames = new WeakSet<Element>();
function dropFrameMarks(root: Element, registry: Element): void {
  const isText = (el: Element | null, name: string) => el?.namespaceURI === NS.text && el.localName === name;
  const insertions = new Set(Array.from(registry.children).filter((r) => isText(r.firstElementChild, 'insertion'))
    .map((r) => r.getAttributeNS(NS.text, 'id') ?? r.getAttribute('xml:id')));
  // The text next to a frame, past the ends of spans alone.
  const beside = (from: Element, to: 'previousSibling' | 'nextSibling'): Text | null => {
    let at: Element | null = from;
    while (at && !at[to]) at = isText(at.parentElement, 'span') ? at.parentElement : null;
    let n = at?.[to] ?? null;
    while (n?.nodeType === 1 && isText(n as Element, 'span')) n = to === 'nextSibling' ? n.firstChild : n.lastChild;
    return n?.nodeType === 3 ? n as Text : null;
  };
  const walk = (el: Element, open: Set<string>, deleted: boolean) => {
    for (const child of Array.from(el.children)) {
      const id = child.getAttributeNS(NS.text, 'change-id');
      if (id && isText(child, 'change-start') && insertions.has(id)) open.add(id);
      else if (id && isText(child, 'change-end')) open.delete(id);
      const frame = child.namespaceURI === NS.draw && child.localName === 'a' ? child.firstElementChild : child;
      if ((deleted || open.size) && frame?.getAttributeNS(NS.text, 'anchor-type') === 'char' && !unmarkedFrames.has(frame)) {
        unmarkedFrames.add(frame);
        const before = beside(child, 'previousSibling'), after = beside(child, 'nextSibling');
        if (before?.data.endsWith('\u200b') && after?.data.startsWith('\u200b')) {
          before.data = before.data.slice(0, -1);
          after.data = after.data.slice(1);
        }
      }
      // A frame's text is outside the change around the frame.
      const drawn = child.namespaceURI === NS.draw;
      walk(child, drawn ? new Set() : open, !drawn && (deleted || isText(child, 'deletion')));
    }
  };
  walk(root, new Set(), false);
}

// The <text:tracked-changes> registry: one entry per change id. A deletion carries the
// text it removed (the body has only a point marker), an insertion only who and when.
function odfRevisions(body: Element): Map<string, OdfRevision> {
  const out = new Map<string, OdfRevision>();
  const registry = body.getElementsByTagNameNS(NS.text, 'tracked-changes')[0];
  if (registry && body.textContent?.includes('\u200b')) dropFrameMarks(body, registry);
  for (const region of Array.from(registry?.children ?? [])) {
    const id = region.getAttributeNS(NS.text, 'id') ?? region.getAttribute('xml:id');
    const kindEl = Array.from(region.children).find((c) => c.localName === 'insertion' || c.localName === 'deletion' || c.localName === 'format-change');
    if (!id || !kindEl) continue;
    const who = (el: Element) => {
      const info = el.getElementsByTagNameNS(NS.office, 'change-info')[0];
      // LibreOffice ends each paragraph with a newline it reads, and writes that as an empty last one.
      const comment = Array.from(info?.children ?? []).filter((c) => c.namespaceURI === NS.text && c.localName === 'p').map((p) => p.textContent).join('\n').trimEnd();
      return {
        author: info?.getElementsByTagNameNS(NS.dc, 'creator')[0]?.textContent?.trim() ?? '',
        date: info?.getElementsByTagNameNS(NS.dc, 'date')[0]?.textContent?.trim() ?? '',
        ...(comment ? { comment } : {}),
      };
    };
    // LibreOffice keeps a heading's deleted text a text:h, and a list item's inside its list.
    const blocks = (el: Element): Element[] => Array.from(el.children).flatMap((c) => c.namespaceURI !== NS.text ? []
      : c.localName === 'p' || c.localName === 'h' ? [c] : /^list(-item|-header)?$/.test(c.localName) ? blocks(c) : []);
    const paras = blocks(kindEl);
    const move = kindEl.getElementsByTagNameNS(NS.loext as string, 'move-id')[0]?.textContent?.trim();
    // A deletion of another's insertion carries that insertion after it, in the same region.
    const under = kindEl.localName === 'deletion'
      ? Array.from(region.children).find((c) => c.localName === 'insertion') : undefined;
    out.set(id, {
      kind: kindEl.localName === 'deletion' ? 'deletion' : kindEl.localName === 'format-change' ? 'formatChange' : 'insertion',
      ...who(kindEl),
      ...(move ? { moveId: move } : {}),
      text: paras.map((n) => n.textContent ?? '').join('\n'),
      paras,
      ...(kindEl.localName === 'deletion' ? { cell: readFormerCell(kindEl.getAttributeNS(EDENTEXT_NS, 'cell')) } : {}),
      ...(kindEl.localName === 'format-change' ? { old: ownMarks(kindEl.getAttributeNS(EDENTEXT_NS, 'old')) } : {}),
      ...(under ? { under: who(under) } : {}),
    });
  }
  return out;
}

// Every sequence a cross-reference in this file names. Only those numbers get a
// bookmark on import — the target the editor's own reference and Word both address.
// ODF's fields (text:title, text:user-field-get, …) other than the ones the editor models;
// a sender-* field is matched by its prefix.
const ODF_FIELDS = new Set([
  'author-name', 'author-initials', 'chapter', 'file-name', 'template-name', 'sheet-name',
  'page-number', 'page-continuation', 'page-count', 'paragraph-count', 'word-count', 'character-count',
  'table-count', 'image-count', 'object-count', 'page-variable-get', 'page-variable-set',
  'title', 'subject', 'keywords', 'description', 'initial-creator', 'creator', 'creation-date',
  'creation-time', 'modification-date', 'modification-time', 'print-date', 'print-time', 'printed-by',
  'editing-cycles', 'editing-duration', 'user-defined', 'variable-get', 'variable-set', 'variable-input',
  'user-field-get', 'user-field-input', 'sequence', 'expression', 'text-input', 'database-display',
  'database-next', 'database-row-select', 'database-row-number', 'database-name', 'conditional-text',
  'execute-macro', 'dde-connection', 'measure', 'table-formula', 'date', 'time',
  'bookmark-ref', 'reference-ref', 'sequence-ref', 'note-ref', 'hidden-text', 'hidden-paragraph',
]);

// The declaration each kind of variable field reads, by the element's local name.
const FIELD_DECL_KIND: Record<string, string> = {
  'variable-get': 'variable', 'variable-set': 'variable', 'variable-input': 'variable',
  'user-field-get': 'user-field', 'user-field-input': 'user-field', sequence: 'sequence',
  'dde-connection': 'dde-connection',
};

// Every variable declaration of the body (text:variable-decl, text:user-field-decl,
// text:sequence-decl, text:dde-connection-decl), serialized, by `kind:name`.
function fieldDecls(body: Element): Map<string, string> {
  const out = new Map<string, string>();
  for (const kind of new Set(Object.values(FIELD_DECL_KIND))) {
    for (const d of Array.from(body.getElementsByTagNameNS(NS.text, `${kind}-decl`))) {
      const name = d.getAttributeNS(NS.text, 'name') ?? d.getAttributeNS(NS.office, 'name');
      if (name && !out.has(`${kind}:${name}`)) out.set(`${kind}:${name}`, odfElementXml(d));
    }
  }
  return out;
}

// The user fields LibreOffice declares in the body, with their values as text: a number as
// its office:value, a string as its office:string-value, a date or time as theirs.
function userFieldValues(body: Element): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of Array.from(body.getElementsByTagNameNS(NS.text, 'user-field-decl'))) {
    const name = d.getAttributeNS(NS.text, 'name');
    if (!name || out.has(name)) continue;
    const type = d.getAttributeNS(NS.office, 'value-type') ?? 'string';
    const attr = type === 'string' ? 'string-value' : type === 'date' ? 'date-value' : type === 'time' ? 'time-value' : type === 'boolean' ? 'boolean-value' : 'value';
    out.set(name, d.getAttributeNS(NS.office, attr) ?? d.getAttributeNS(NS.office, 'string-value') ?? '');
  }
  return out;
}

function mergeTables(body: Element): Set<string> {
  return new Set(Array.from(body.getElementsByTagNameNS(NS.text, 'database-display')).flatMap((e) => {
    const { database, table } = mergeFieldOfOdf((a) => e.getAttributeNS(NS.text, a)) ?? {};
    return database && table ? [`${database}.${table}`] : [];
  }));
}

// The prefixes an exported content.xml declares on its root.
const ROOT_PREFIXES: Record<string, string> = { text: NS.text, office: NS.office, style: NS.style, fo: NS.fo, xlink: NS.xlink, table: NS.table };

// An element as standalone XML, in its file's own prefixes. Any other than the root's is
// declared on it, as is one an attribute value names (a formula's `ooow:`).
function odfElementXml(e: Element): string {
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const decls = new Map<string, string>();
  const need = (prefix: string | null | undefined, uri: string | null) => {
    if (prefix && uri && ROOT_PREFIXES[prefix] !== uri && !decls.has(prefix)) decls.set(prefix, uri);
  };
  const walk = (el: Element): string => {
    need(el.prefix, el.namespaceURI);
    let attrs = '';
    for (const a of Array.from(el.attributes)) {
      if (a.name === 'xmlns' || a.prefix === 'xmlns') continue;
      need(a.prefix, a.namespaceURI);
      const valuePrefix = /^([A-Za-z][\w.-]*):/.exec(a.value)?.[1];
      if (valuePrefix && !/^(https?|mailto|file|urn)$/i.test(valuePrefix)) need(valuePrefix, el.lookupNamespaceURI(valuePrefix));
      attrs += ` ${a.name}="${esc(a.value)}"`;
    }
    const inner = Array.from(el.childNodes, (c) => (c.nodeType === 3 ? esc(c.nodeValue ?? '') : c.nodeType === 1 ? walk(c as Element) : '')).join('');
    return inner ? `<${el.tagName}${attrs}>${inner}</${el.tagName}>` : `<${el.tagName}${attrs}/>`;
  };
  const xml = walk(e);
  const ns = Array.from(decls, ([p, u]) => ` xmlns:${p}="${esc(u)}"`).join('');
  return ns ? xml.replace(/^(<[^\s/>]+)/, `$1${ns}`) : xml;
}

// The words an index mark files: its own, or for a pair of marks those between the two.
function markedText(mark: Element): string {
  const own = mark.getAttributeNS(NS.text, 'string-value');
  if (own || !mark.localName.endsWith('-start')) return own ?? '';
  const id = mark.getAttributeNS(NS.text, 'id'), end = mark.localName.replace(/start$/, 'end');
  let block: Element | null = mark;
  while (block && !['p', 'h'].includes(block.localName)) block = block.parentElement;
  let text = '', open = false, closed = false;
  const walk = (n: globalThis.Node): void => {
    if (closed) return;
    if (n === mark) { open = true; return; }
    if (n.nodeType === 3) { if (open) text += n.nodeValue ?? ''; return; }
    const e = n as Element;
    if (e.localName === end && e.getAttributeNS(NS.text, 'id') === id) { closed = true; return; }
    if (['note', 'annotation', 'deletion'].includes(e.localName)) return;
    if (open && ['s', 'tab', 'line-break'].includes(e.localName)) text += ' ';
    e.childNodes.forEach(walk);
  };
  if (block) walk(block);
  return closed ? text.replace(/\s+/g, ' ') : '';
}

// An ODF field the editor has no model for → a foreignField keeping the element as it
// came, its text the value the file cached. One holding markup other than spaces and tabs
// is no plain field, and keeps showing its text instead; a `hidden` one shows nothing.
function foreignFieldOf(e: Element, ctx: Ctx, hidden = false): Node | null {
  if (e.namespaceURI !== NS.text || !(ODF_FIELDS.has(e.localName) || e.localName.startsWith('sender-'))) return null;
  // Conditional hidden text shows its string unless its condition held when last evaluated.
  if (e.localName === 'hidden-text' && e.getAttributeNS(NS.text, 'is-hidden') === 'true') hidden = true;
  // A merge field is its column, whatever result the file cached (a form:connection-resource is not kept).
  const merge = !hidden && e.localName === 'database-display' ? mergeFieldOfOdf((a) => e.getAttributeNS(NS.text, a)) : null;
  if (merge) return { type: 'mergeField', attrs: merge };
  const plain = Array.from(e.children).every((c) => c.namespaceURI === NS.text && (c.localName === 's' || c.localName === 'tab'));
  if (!plain && !hidden) return null;
  let text = '';
  for (const c of hidden ? [] : Array.from(e.childNodes)) {
    if (c.nodeType === 3) text += c.nodeValue ?? '';
    else if ((c as Element).localName === 'tab') text += '\t';
    else text += ' '.repeat(boundedInt((c as Element).getAttributeNS(NS.text, 'c') ?? '1', 1, IMPORT_LIMITS.textRunChars) ?? 1);
  }
  const info = hidden ? null : docInfoOfOdf(e.localName, e.getAttributeNS(NS.text, 'display'));
  if (info) {
    const locked = e.getAttributeNS(NS.text, 'fixed') === 'true';
    return { type: 'docInfoField', attrs: { kind: info.kind, text, ...(info.display ? { display: info.display } : {}), ...(locked ? { locked } : {}) } };
  }
  const user = hidden ? null : userFieldOf(e, text, ctx);
  if (user) return user;
  const kind = FIELD_DECL_KIND[e.localName];
  const name = e.getAttributeNS(NS.text, 'name') ?? e.getAttributeNS(NS.office, 'name');
  const decl = kind && name ? ctx.fieldDecls.get(`${kind}:${name}`) : undefined;
  return { type: 'foreignField', attrs: { format: 'odf', code: odfElementXml(e), text, ...(decl ? { decl } : {}) } };
}

// A user field's value, or conditional text over user fields and database columns → the editor's own field;
// a condition reading anything else (a variable, a page count) stays a foreign field.
function userFieldOf(e: Element, text: string, ctx: Ctx): Node | null {
  if (e.localName === 'user-field-get') {
    const name = e.getAttributeNS(NS.text, 'name');
    return name && ctx.userVars.has(name) ? { type: 'variableField', attrs: { name, text } } : null;
  }
  if (e.localName !== 'conditional-text' && e.localName !== 'hidden-paragraph') return null;
  const read = conditionOfOdf(e.getAttributeNS(NS.text, 'condition') ?? '', new Set(ctx.userVars.keys()));
  if (!read) return null;
  if (e.localName === 'hidden-paragraph') return { type: 'hiddenParagraph', attrs: read };
  const tables = read.source ? [read.source] : ctx.mergeTables;
  const [then, other] = ['string-value-if-true', 'string-value-if-false'].map((a) => textOfOdf(e.getAttributeNS(NS.text, a) ?? '', tables));
  const columns = [then, other].flatMap((t) => t.column ?? []), source = then.source ?? other.source;
  return {
    type: 'conditionalText',
    attrs: { ...(source ? { source } : {}), ...read, then: then.text, else: other.text, ...(columns.length ? { columns } : {}), text },
  };
}

function sequenceRefNames(body: Element): Set<string> {
  const out = new Set<string>();
  for (const e of Array.from(body.getElementsByTagNameNS(NS.text, 'sequence-ref'))) {
    const name = e.getAttributeNS(NS.text, 'ref-name');
    if (name) out.add(name);
  }
  return out;
}

// The paragraph's text before an element, trimmed: a caption's label. A counter named as
// its label needs no name of its own, the export derives it (stampSeqNames).
function labelBefore(e: Element): string {
  let text = '';
  for (let n: globalThis.Node | null = e; n && !(n.nodeType === 1 && ['p', 'h'].includes((n as Element).localName)); n = n.parentNode) {
    for (let p = n.previousSibling; p; p = p.previousSibling) text = (p.textContent ?? '') + text;
  }
  return text.trim();
}

// <text:sequence> → a caption's running number. The counter's name is the category
// (LibreOffice's "Illustration"/"Table"); the element text is the file's cached value,
// which the editor's own numbering overwrites on the first edit.
// A counter the editor does not count as a caption (one set to a value, counting by
// another step) stays the field's text. The chapter level and separator are the
// declaration's, which every field of the counter shares.
function convertSequenceField(e: Element): Node | null {
  const name = e.getAttributeNS(NS.text, 'name') ?? '';
  const category = seqCategoryFromName(name);
  if (!category) return null;
  const formula = e.getAttributeNS(NS.text, 'formula');
  if (formula && formula.replace(/^ooow:/, '').replace(/\s/g, '') !== `${name.replace(/\s/g, '')}+1`) return null;
  const decl = Array.from(e.ownerDocument.getElementsByTagNameNS(NS.text, 'sequence-decl'))
    .find((d) => d.getAttributeNS(NS.text, 'name') === name);
  const chapterLevel = Math.min(10, Number(e.getAttributeNS(NS.text, 'display-outline-level')
    ?? decl?.getAttributeNS(NS.text, 'display-outline-level')) || 0);
  const chapterSep = decl?.getAttributeNS(NS.text, 'separation-character') ?? decl?.getAttributeNS(NS.text, 'separator') ?? '.';
  const format = e.getAttributeNS(NS.style, 'num-format');
  // With a chapter number the cached text is "3.2": the rank is its last part.
  const shown = (e.textContent ?? '').trim();
  const tail = chapterLevel && chapterSep && shown.includes(chapterSep) ? shown.slice(shown.lastIndexOf(chapterSep) + chapterSep.length) : shown;
  const number = parseInt(tail.replace(/\D/g, ''), 10);
  return {
    type: 'sequenceField',
    attrs: {
      category,
      ...(seqOwnName(name, 'odf') && !labelBefore(e).endsWith(name.trim()) ? { name: seqOwnName(name, 'odf') } : {}),
      format: format && '1aAiI'.includes(format) ? format : '1',
      number: Number.isFinite(number) && number > 0 ? number : 1,
      ...(chapterLevel ? { chapterLevel, chapterSep, chapter: shown.slice(0, shown.length - tail.length - chapterSep.length) } : {}),
    },
  };
}

// A note style that only re-states the stock look (10pt, the hanging indent, nothing
// else changed against the default style) equals a styleName-less note; suppress it,
// as every other default-equal value is on import.
function isStockNoteStyle(resolver: StyleResolver, name: string): boolean {
  // Measured against Standard (the stock styles' parent), so inherited values match.
  const text = resolver.paraTextProps(name), baseT = resolver.paraTextProps('Standard');
  const para = resolver.paraProps(name), baseP = resolver.paraProps('Standard');
  const cm = (v?: string) => lengthToCm(v ?? null) ?? 0;
  if (Math.abs((fontSizeToPt(text['fo:font-size']) ?? 0) - NOTE_FONT_SIZE_PT) > 0.3) return false;
  if (Math.abs(cm(para['fo:margin-left']) - NOTE_INDENT_CM) > 0.03) return false;
  if (Math.abs(cm(para['fo:text-indent']) + NOTE_INDENT_CM) > 0.03) return false;
  const sameT = (k: string) => (text[k] ?? '') === (baseT[k] ?? '');
  const sameP = (k: string) => (para[k] ?? '') === (baseP[k] ?? '');
  const sameCm = (k: string) => Math.abs(cm(para[k]) - cm(baseP[k])) < 0.03;
  return ['fo:font-family', 'style:font-name', 'fo:font-style', 'fo:font-weight', 'fo:color', 'fo:background-color', 'style:text-underline-style', 'style:text-line-through-style',
    'fo:language', 'fo:country', 'style:language-asian', 'fo:letter-spacing', 'fo:font-variant', 'fo:text-transform', 'style:text-scale', 'style:font-name-asian'].every(sameT)
    && ['fo:text-align', 'fo:line-height', 'fo:widows', 'fo:orphans', 'fo:keep-together'].every(sameP)
    && ['fo:margin-top', 'fo:margin-bottom', 'fo:margin-right'].every(sameCm);
}

// A note paragraph's style: the one its own <text:p> names, else the class's
// configured default. Registered as used, or collectStyleSheet drops it.
function noteBodyStyle(own: Element | undefined, ctx: Ctx, kind: NoteKind): string | null {
  const raw = own?.getAttributeNS(NS.text, 'style-name')
    ?? ctx.resolver.noteSettings()[kind].bodyStyle.replace(/ /g, '_20_');
  const named = ctx.resolver.namedAncestor(raw, 'paragraph');
  if (!named || isStockNoteStyle(ctx.resolver, named)) return null;
  ctx.usedStyles.add(named);
  return ctx.styleNames.get(named) ?? decodeStyleName(named);
}

// The style a note paragraph is written in, automatic or named.
const noteStyleOf = (para: Element, ctx: Ctx, kind: NoteKind) =>
  para.getAttributeNS(NS.text, 'style-name') ?? ctx.resolver.noteSettings()[kind].bodyStyle.replace(/ /g, '_20_');

// A note paragraph's runs are measured against its own style, never the anchor's paragraph:
// that one's spacing or slant would otherwise come back as direct formatting on the note.
function noteDefaults(para: Element, ctx: Ctx, kind: NoteKind, anchor: BlockDefaults): BlockDefaults {
  const out = blockDefaults(ctx.resolver, ctx.resolver.namedAncestor(noteStyleOf(para, ctx, kind), 'paragraph'), null, false);
  out.shadeBold = anchor.shadeBold;
  return out;
}

// A context for reading a bare copy of a note's paragraph, which must leave no trace.
const quietCtx = (ctx: Ctx): Ctx => ({ ...ctx, usedStyles: new Set(), usedCharStyles: new Set(), masterPages: [], masterPageStarts: [], sectionOpeners: [], sectionFlows: [], flow: NO_FLOW, openFlow: NO_FLOW, openInsertions: new Map() });

// A note paragraph's own properties, beyond its named style's: those of its automatic style.
function noteParagraphAttrs(para: Element, ctx: Ctx): Record<string, unknown> {
  const raw = para.getAttributeNS(NS.text, 'style-name');
  const named = ctx.resolver.namedAncestor(raw, 'paragraph');
  const pair = (style: string | null) => {
    const props = ctx.resolver.paraProps(style);
    return { left: lengthToCm(props['fo:margin-left'] ?? null) ?? 0, first: lengthToCm(props['fo:text-indent'] ?? null) ?? 0 };
  };
  if (!raw || raw === named) return raw ? noteIndentPair(pair(raw), pair(raw)) : {};
  const bare = para.ownerDocument.createElementNS(NS.text, 'text:p');
  bare.setAttributeNS(NS.text, 'text:style-name', raw);
  const read = convertParaLike(bare, quietCtx(ctx), 'body').attrs;
  const { indent: _left, indentFirst: _first, ...attrs } = noteParaAttrs(read);
  return { ...attrs, ...noteIndentPair(pair(raw), pair(named)) };
}

// What the lists in a note's body give its paragraphs, by their place in `flat`: read off a
// copy whose paragraphs hold that place, since each text is converted once, for the note.
function noteLists(body: Element, flat: (el: Element) => Element[], ctx: Ctx): Map<number, NotePara<Node>> | null {
  if (!body.getElementsByTagNameNS(NS.text, 'list').length) return null;
  const copy = body.cloneNode(true) as Element;
  flat(copy).forEach((para, i) => { para.textContent = String(i); });
  const own: Ctx = { ...quietCtx(ctx), usedListStyles: new Set(), listEnds: new Map(ctx.listEnds) };
  const tops = Array.from(copy.getElementsByTagNameNS(NS.text, 'list')).filter((l) => listsAround(l).length === 0);
  const blocks = tops.flatMap((l) => convertList(l, own, null, 1));
  // A list in a later note may name this one to count on from.
  for (const [k, end] of own.listEnds) if (k.startsWith('id:')) ctx.listEnds.set(k, end);
  const list = Object.fromEntries([...own.usedListStyles].map((n) => {
    const name = displayStyleName(n, ctx.resolver.listStyleDisplayName(n));
    return [name, listStyleFromOdf(name, ctx.resolver.listStyle(n)!, false, ctx.resolver)];
  }));
  return new Map(noteParagraphs(blocks, { list }).filter((p) => p.indent).map((p) => [Number(p.node.content?.[0]?.text), p]));
}

// <text:note> → the anchor node, with the note's own text collected into ctx for the
// section the document end gets, paragraph by paragraph.
function convertNote(e: Element, ctx: Ctx, defaults: BlockDefaults): Node | null {
  return acrossPage(ctx, () => readNote(e, ctx, defaults));
}
function readNote(e: Element, ctx: Ctx, defaults: BlockDefaults): Node | null {
  const kind: NoteKind = e.getAttributeNS(NS.text, 'note-class') === 'endnote' ? 'endnote' : 'footnote';
  const citation = e.getElementsByTagNameNS(NS.text, 'note-citation')[0] ?? null;
  const label = citation?.getAttributeNS(NS.text, 'label') || null;
  const shown = label ?? (citation?.textContent ?? '').trim();
  const body = e.getElementsByTagNameNS(NS.text, 'note-body')[0] ?? null;

  // A note is paragraphs only: those of a list, table or section in it stand on their own.
  const flat = (el: Element): Element[] => Array.from(el.children).flatMap((c) =>
    (c.localName === 'p' || c.localName === 'h' ? [c] : c.namespaceURI === NS.text || c.namespaceURI === NS.table ? flat(c) : []));
  const paras = body ? flat(body) : [];
  if (paras.some((para) => para.parentElement !== body)) ctx.warnings.add(WARN.structureRepaired);
  const lists = body ? noteLists(body, flat, ctx) : null;
  const paragraphs = paras
    .map((para) => ({
      content: convertInline(para, ctx, ctx.resolver.paraTextProps(noteStyleOf(para, ctx, kind)), noteDefaults(para, ctx, kind, defaults)).filter((n) => n.type !== REV_BREAK),
      styleName: noteBodyStyle(para, ctx, kind),
      attrs: noteParagraphAttrs(para, ctx),
    }));
  if (!paragraphs.length) paragraphs.push({ content: [], styleName: noteBodyStyle(undefined, ctx, kind), attrs: {} });
  lists?.forEach(({ label, indent }, i) => {
    // LibreOffice shows the note's number in place of the label of an item that opens the note.
    if (i) paragraphs[i].content = labelled(label, paragraphs[i].content)!;
    Object.assign(paragraphs[i].attrs, indent);
  });
  // The file's own id is unique within it, so it is the anchor's id too. The note takes
  // the paragraph style its notes-configuration names, so it renders at the file's own
  // size and indent rather than at LibreOffice's.
  const id = e.getAttributeNS(NS.text, 'id') || `${kind}${ctx.notes.length + 1}`;
  ctx.notes.push({ id, kind, label, text: shown, paragraphs });
  return { type: 'noteRef', attrs: { id, kind, text: shown } };
}

// A number style with any calendar token is a date style; hours/minutes → time; else null.
function numberStyleKind(tokens: Token[]): 'date' | 'time' | null {
  if (tokens.some(t => t.t === 'year' || t.t === 'month' || t.t === 'day' || t.t === 'weekday')) return 'date';
  if (tokens.some(t => t.t === 'hour24' || t.t === 'hour12' || t.t === 'minute' || t.t === 'second' || t.t === 'ampm')) return 'time';
  return null;
}

// ---- inline conversion --------------------------------------------------------

function convertInline(root: Element, ctx: Ctx, baseProps: PropMap, defaults: BlockDefaults): Node[] {
  const out: Node[] = [];
  // A paragraph its text:hidden-paragraph field hides: its runs become hidden text, the
  // field (with its condition) a foreignField, so it collapses and goes back as it came.
  const hides = Array.from(root.children).find((c) => c.namespaceURI === NS.text && c.localName === 'hidden-paragraph');
  // One whose condition reads only user fields and columns is the editor's own, which hides it live.
  const live = !!hides && !!conditionOfOdf(hides.getAttributeNS(NS.text, 'condition') ?? '', new Set(ctx.userVars.keys()));
  if (!live && hides?.getAttributeNS(NS.text, 'is-hidden') === 'true') baseProps = { ...baseProps, 'text:display': 'none' };
  // Point comments, with the run index they were seen at — resolved after the walk.
  const points: { at: number; attrs: Record<string, unknown> }[] = [];

  // The named character style of the enclosing span, if any: its formatting belongs to
  // the style, so the run only keeps what goes beyond it.
  let charStyle: string | null = null;

  const charStyleMark = (style: string): Mark => {
    ctx.usedCharStyles.add(style);
    const mark = { type: 'charStyle', attrs: { name: ctx.charStyleNames.get(style) ?? style } };
    const own = ctx.resolver.spanTextProps(style);
    charStyleFonts.set(mark, { fontSize: !!own['fo:font-size'], fontFamily: !!ctx.resolver.fontFamilyOf(own), fontFamilyAsian: !!ctx.resolver.asianFontOf(own) });
    return mark;
  };

  // The marks of the run an atom (a field, a break, a control) stands in.
  const atomMarks = (props: PropMap): Mark[] => [
    ...marksFor(props, ctx.resolver, charStyle ? charDefaults(ctx, defaults, charStyle) : defaults),
    ...(charStyle ? [charStyleMark(charStyle)] : []),
  ];

  const pushText = (text: string, props: PropMap, linkHref?: string, extra?: Mark) => {
    // Strip our export sentinels (SEG/LBR) defensively — never legitimate text.
    let clean = text.replace(/[-]/g, '');
    if (clean.includes('\n')) {
      // Newlines in ODF text content are formatting whitespace (real breaks
      // are text:line-break): drop whitespace-only nodes, collapse the rest.
      if (!clean.trim()) return;
      clean = clean.replace(/[ \t]*\n[ \t]*/g, ' ');
    }
    if (!clean) return;
    const marks = marksFor(scriptProps(clean, props), ctx.resolver,
      scriptDefaults(clean, charStyle ? charDefaults(ctx, defaults, charStyle) : defaults));
    // What only the block's former style leaves to say, as bold in text now a heading.
    if (ctx.former) for (const m of marksFor(scriptProps(clean, ctx.former.props), ctx.resolver,
      scriptDefaults(clean, charStyle ? charDefaults(ctx, ctx.former.defaults, charStyle) : ctx.former.defaults))) {
      const own = marks.find((x) => x.type === m.type);
      if (!own) marks.push(m);
      else if (m.type === 'textStyle') own.attrs = { ...m.attrs, ...own.attrs };
    }
    if (charStyle) marks.push(charStyleMark(charStyle));
    if (linkHref) marks.push({ type: 'link', attrs: { href: linkHref } });
    // Ranges overlap, so the run carries every bookmark it is in — plus any point
    // bookmark waiting for it.
    for (const name of ctx.openBookmarks.keys()) ctx.openBookmarks.set(name, true);
    for (const name of new Set([...ctx.openBookmarks.keys(), ...ctx.pointBookmarks])) {
      marks.push({ type: 'bookmark', attrs: { name } });
    }
    ctx.pointBookmarks.clear();
    for (const attrs of ctx.openComments.values()) marks.push({ type: 'comment', attrs });
    const insertion = ctx.openInsertions.values().next().value;
    if (insertion) marks.push({ type: 'insertion', attrs: insertion });
    const format = ctx.openFormats.values().next().value;
    if (format) marks.push({ type: 'formatChange', attrs: format });
    if (extra) marks.push(extra);
    const node: Node = { type: 'text', text: clean };
    if (marks.length) node.marks = marks;
    out.push(node);
  };

  // A field or ruby in the look of the run around it.
  const pushStyled = (node: Node, props: PropMap, linkHref?: string) => {
    const marks = atomMarks(props);
    if (linkHref) marks.push({ type: 'link', attrs: { href: linkHref } });
    if (marks.length) node.marks = marks;
    out.push(node);
  };

  // A field the editor has no model for, kept whole (foreignFieldOf).
  const pushForeign = (e: Element, props: PropMap, linkHref?: string, hidden = false): boolean => {
    const field = foreignFieldOf(e, ctx, hidden);
    if (!field) return false;
    pushStyled(field, props, linkHref);
    return true;
  };

  // An atom takes the recorded change, comment and bookmark around it as text does (pushText),
  // from the innermost walk that pushed it. A note anchor takes none of them, a picture no
  // format change, and a text box only the insertion and the comment.
  const settled = new WeakSet<Node>();
  // A legacy text form field open in this paragraph: its result runs from `start` in `out`.
  let formText: { attrs: Record<string, unknown>; start: number; props: PropMap } | null = null;
  const walk = (el: Element, props: PropMap, linkHref?: string) => {
    let from = out.length, insertion = ctx.openInsertions.values().next().value, format = ctx.openFormats.values().next().value;
    let commented = [...ctx.openComments.values()], marked = [...ctx.openBookmarks.keys()];
    const settle = () => {
      for (const n of out.slice(from)) {
        if (settled.has(n)) continue;
        settled.add(n);
        if (insertion && !n.marks?.some((m) => m.type === 'insertion')) {
          markRecorded(n, [{ type: 'insertion', attrs: insertion }]);
        }
        if (n.type === 'text' || n.type === 'noteRef' || (n.content && n.type !== 'textBox')) continue;
        if (commented.length) n.marks = [...(n.marks ?? []), ...commented.map((attrs) => ({ type: 'comment', attrs }))];
        if (n.content) continue;
        if (format && n.type !== 'image' && !n.marks?.some((m) => m.type === 'formatChange')) n.marks = [...(n.marks ?? []), { type: 'formatChange', attrs: format }];
        for (const name of marked) {
          if (n.marks?.some((m) => m.type === 'bookmark' && m.attrs?.name === name)) continue;
          n.marks = [...(n.marks ?? []), { type: 'bookmark', attrs: { name } }];
          if (ctx.openBookmarks.has(name)) ctx.openBookmarks.set(name, true);
          else ctx.pointBookmarks.delete(name);
        }
      }
      from = out.length;
      insertion = ctx.openInsertions.values().next().value;
      format = ctx.openFormats.values().next().value;
      commented = [...ctx.openComments.values()];
      marked = [...ctx.openBookmarks.keys()];
    };
    for (const child of Array.from(el.childNodes)) {
      settle();
      if (child.nodeType === 3 /* text */) {
        pushText(child.nodeValue ?? '', props, linkHref);
        continue;
      }
      if (child.nodeType !== 1) continue;
      const e = child as Element;

      if (e.namespaceURI === NS.text) {
        // A field set to show nothing shows nothing: its stored value is not text, but the
        // field stays (a variable-set defines what later fields read), empty on the page.
        if (e.getAttributeNS(NS.text, 'display') === 'none') { pushForeign(e, props, linkHref, true); continue; }
        switch (e.localName) {
          case 'span': {
            const spanStyle = e.getAttributeNS(NS.text, 'style-name');
            const outer = charStyle, formats = ctx.openFormats, struck = ownRunFormat(e.getAttributeNS(EDENTEXT_NS, 'format-change'));
            charStyle = ctx.resolver.namedAncestor(spanStyle, 'text') ?? outer;
            if (struck) ctx.openFormats = new Map([['', struck]]);
            const former = ctx.former;
            if (former) ctx.former = { ...former, props: layerTextProps(former.props, ctx.resolver.spanTextProps(spanStyle)) };
            walk(e, layerTextProps(props, ctx.resolver.spanTextProps(spanStyle)), linkHref);
            ctx.openFormats = formats;
            ctx.former = former;
            charStyle = outer;
            continue;
          }
          case 's': {
            const c = boundedInt(e.getAttributeNS(NS.text, 'c') ?? '1', 1, IMPORT_LIMITS.textRunChars) ?? 1;
            pushText(' '.repeat(c), props, linkHref);
            continue;
          }
          case 'tab':
            pushText('\t', props, linkHref);
            continue;
          case 'line-break': {
            // Carry the run's marks so an empty line between two breaks keeps its font size.
            const marks = atomMarks(props);
            const insertion = ctx.openInsertions.values().next().value;
            if (insertion) marks.push({ type: 'insertion', attrs: insertion });
            const br: Node = { type: 'hardBreak' };
            if (marks.length) br.marks = marks;
            out.push(br);
            continue;
          }
          case 'a': {
            // ODF hyperlink → link mark on the contained text; an internal #bookmark
            // href is kept as-is and resolved against the document's bookmarks. A scheme
            // the editor would never open (javascript:) stops here, not at render time.
            const href = e.getAttributeNS(NS.xlink, 'href') ?? '';
            const from = out.length;
            walk(e, props, isAllowedUri(href) ? href || linkHref : linkHref);
            addLinkDetails(out.slice(from), { title: e.getAttributeNS(NS.office, 'title'), frame: e.getAttributeNS(NS.office, 'target-frame-name'),
              plain: e.getAttributeNS(NS.edentext, 'plain') === 'true' });
            continue;
          }
          case 'ruby': {
            // Both halves are elements of their own; the editor keeps them as one atom.
            const baseEl = e.getElementsByTagNameNS(NS.text, 'ruby-base')[0];
            const base = baseEl?.textContent ?? '';
            const reading = e.getElementsByTagNameNS(NS.text, 'ruby-text')[0]?.textContent ?? '';
            if (base.trim()) pushStyled({ type: 'ruby', attrs: { base: base.trim(), text: reading.trim() } }, childSpanProps(baseEl, props, ctx), linkHref);
            continue;
          }
          case 'note': {
            // The zone schema has no notes.
            if (ctx.zone) continue;
            const note = convertNote(e, ctx, defaults);
            if (note) out.push(note);
            continue;
          }
          // A named range → a bookmark mark on the text it covers. A reference mark is
          // the same target under another name (LibreOffice's own cross-references use
          // it), and travels as a bookmark.
          case 'bookmark-start':
          case 'bookmark-end':
          case 'reference-mark-start':
          case 'reference-mark-end': {
            const name = e.getAttributeNS(NS.text, 'name');
            if (!name) continue;
            if (e.localName.endsWith('-start')) ctx.openBookmarks.set(name, false);
            else {
              // A range holding no text of its own still marks a place: the next run
              // carries it, as a point bookmark does.
              if (ctx.openBookmarks.get(name) === false) ctx.pointBookmarks.add(name);
              ctx.openBookmarks.delete(name);
            }
            continue;
          }
          case 'bookmark-ref':
          case 'reference-ref':
          case 'sequence-ref':
          case 'note-ref': {
            const name = e.getAttributeNS(NS.text, 'ref-name');
            const fmt = e.getAttributeNS(NS.text, 'reference-format');
            // A format the editor cannot recompute (chapter, a user variable) keeps the
            // value the file cached.
            const kind = e.localName === 'sequence-ref' ? 'sequence' : e.localName === 'note-ref' ? 'note' : 'bookmark';
            if (name && isCrossRefFormat(fmt)) {
              const field: Node = {
                type: 'crossRef',
                attrs: { name, format: fmt, text: e.textContent ?? '', ...(kind === 'bookmark' ? {} : { kind }),
                  ...(e.getAttributeNS(EDENTEXT_NS, 'locked') === 'true' ? { locked: true } : {}) },
              };
              const marks = atomMarks(props);
              if (linkHref) marks.push({ type: 'link', attrs: { href: linkHref } });
              if (marks.length) field.marks = marks;
              out.push(field);
              continue;
            }
            if (pushForeign(e, props, linkHref)) continue;
            if (e.textContent) pushText(e.textContent, props, linkHref);
            continue;
          }
          // A point bookmark or reference mark has no range of its own, so the next run
          // carries it — a reference to it still lands where the file put it.
          case 'bookmark':
          case 'reference-mark': {
            const name = e.getAttributeNS(NS.text, 'name');
            if (name) ctx.pointBookmarks.add(name);
            continue;
          }
          // The producer's own pagination, which the editor recomputes.
          case 'soft-page-break':
            continue;
          // A heading's or list item's label as the producer last drew it (ODF's cached
          // `text:number`): the numbering draws its own, so the text must not repeat it.
          case 'number':
            continue;
          case 'change-start':
          case 'change-end': {
            // A recorded insertion brackets its runs; the registry holds who and when.
            const id = e.getAttributeNS(NS.text, 'change-id');
            const rev = id ? ctx.revisions.get(id) : undefined;
            if (id && rev?.kind === 'insertion') {
              if (e.localName === 'change-start') ctx.openInsertions.set(id, revisionAttrs(id, rev));
              else ctx.openInsertions.delete(id);
            }
            if (id && rev?.kind === 'formatChange') {
              if (e.localName === 'change-start') ctx.openFormats.set(id, { ...revisionAttrs(id, rev), old: rev.old ?? null });
              else ctx.openFormats.delete(id);
            }
            continue;
          }
          case 'change': {
            // A deletion is a point marker: its text lives only in the registry, and the
            // editor keeps it in the document marked as removed. The registry paragraphs
            // are real styled runs, so they convert like any inline content.
            const id = e.getAttributeNS(NS.text, 'change-id');
            const rev = id ? ctx.revisions.get(id) : undefined;
            if (id && rev?.kind === 'deletion' && (rev.paras.length || rev.text)) {
              const del = [{ type: 'deletion', attrs: { ...revisionAttrs(id, rev), ...(rev.cell ? { cell: rev.cell } : {}) } },
                ...(rev.under ? [{ type: 'insertion', attrs: { id: `${id}-ins`, ...rev.under } }] : [])];
              if (!rev.paras.length) {
                out.push({ type: 'text', text: rev.text, marks: [...atomMarks(props), ...del] });
                continue;
              }
              rev.paras.forEach((p, i) => {
                if (i) out.push({ type: REV_BREAK, attrs: { rev: { deletion: del[0].attrs, ...(rev.under ? { insertion: del[1].attrs } : {}) }, before: rev.paras[i - 1], after: p } });
                for (const n of convertInline(p, ctx, props, defaults)) {
                  markRecorded(n, del);
                  out.push(n);
                }
              });
            }
            continue;
          }
          default:
            // Page fields stay live fields (pageField.ts), in a zone and in the body alike;
            // a neighbouring page's number in the body (text:select-page) keeps its shown text. The atom
            // carries the run's marks so its digits render in the run's font/size.
            if (e.localName === 'page-count'
              || (e.localName === 'page-number' && (ctx.zone || (e.getAttributeNS(NS.text, 'select-page') ?? 'current') === 'current'))) {
              const format = asPageFieldFormat(odfNumFormatOf(e));
              const field: Node = { type: e.localName === 'page-count' ? 'pageCount' : 'pageNumber', ...(format ? { attrs: { format } } : {}) };
              const marks = atomMarks(props);
              if (marks.length) field.marks = marks;
              out.push(field);
              continue;
            }
            // The running head's chapter: its name, its number or both (text:display).
            const shows = e.getAttributeNS(NS.text, 'display') as ChapterDisplay | null;
            if (ctx.zone && e.localName === 'chapter' && shows && CHAPTER_DISPLAYS.includes(shows)) {
              const level = Number(e.getAttributeNS(NS.text, 'outline-level')) || 1;
              const field: Node = { type: 'chapterField', attrs: { level, text: e.textContent ?? '', ...(shows === 'name' ? {} : { display: shows }) } };
              const marks = atomMarks(props);
              if (marks.length) field.marks = marks;
              out.push(field);
              continue;
            }
            // Date/time fields become live dateTimeField nodes (a known format; falls
            // through to the shown text otherwise) — in a zone too, where a dated
            // running head is what they are usually for.
            if (e.localName === 'date' || e.localName === 'time') {
              const field = convertDateTimeField(e, ctx);
              if (field) {
                // The field is an atom without inline children, so it can't inherit
                // the surrounding run's font from a sibling span — carry the run's
                // marks on the node so it renders in the same font/size/etc.
                const marks = atomMarks(props);
                if (linkHref) marks.push({ type: 'link', attrs: { href: linkHref } });
                if (marks.length) field.marks = marks;
                out.push(field);
                continue;
              }
            }
            // A placeholder field (Insert ▸ Field ▸ Placeholder): the label is the
            // shown text without the <>/‹› brackets either producer draws around it.
            if (e.localName === 'placeholder') {
              const label = (e.textContent ?? '').trim().replace(/^[<‹]/, '').replace(/[>›]$/, '');
              const field: Node = { type: 'placeholderField', attrs: { text: label } };
              const marks = atomMarks(props);
              if (linkHref) marks.push({ type: 'link', attrs: { href: linkHref } });
              if (marks.length) field.marks = marks;
              out.push(field);
              continue;
            }
            // A caption's running number (caption.ts). Only the two categories the
            // editor counts survive as a live field; any other sequence (a user
            // variable, a chapter counter) keeps its evaluated text.
            if (e.localName === 'sequence') {
              const field = convertSequenceField(e);
              const refName = e.getAttributeNS(NS.text, 'ref-name');
              const anchor: Mark | undefined = refName && ctx.seqRefNames.has(refName)
                ? { type: 'bookmark', attrs: { name: refName } } : undefined;
              if (field) {
                const marks = atomMarks(props);
                if (linkHref) marks.push({ type: 'link', attrs: { href: linkHref } });
                if (anchor) marks.push(anchor);
                if (marks.length) field.marks = marks;
                out.push(field);
                continue;
              }
              // A counter the editor does not keep (an equation number, a user counter)
              // leaves its evaluated text — carrying the anchor, or every reference to it
              // would name a bookmark the document no longer has.
              if (anchor && e.textContent) {
                pushText(e.textContent, props, linkHref, anchor);
                continue;
              }
            }
            // A place marked for the alphabetical index. LibreOffice writes a point
            // mark; a range one (-mark-start/-end) is kept at its start, the editor's
            // entry being a place too.
            if (e.localName === 'alphabetical-index-mark' || e.localName === 'alphabetical-index-mark-start') {
              const term = markedText(e);
              if (term.trim()) {
                out.push({ type: 'indexEntry', attrs: cleanIndexEntry({
                  term,
                  key1: e.getAttributeNS(NS.text, 'key1') ?? '',
                  key2: e.getAttributeNS(NS.text, 'key2') ?? '',
                  seeAlso: e.getAttributeNS(EDENTEXT_NS, 'see-also') ?? '',
                  switches: keptSwitches(e.getAttributeNS(EDENTEXT_NS, 'switches') ?? '', 't'),
                }) });
              }
              continue;
            }
            if (e.localName === 'alphabetical-index-mark-end') continue;
            if (e.localName === 'toc-mark' || e.localName === 'toc-mark-start') {
              const text = markedText(e).trim(), own = tocMarkOf({ type: 'foreignField', attrs: { format: 'docx', code: e.getAttributeNS(EDENTEXT_NS, 'field') } });
              const level = Math.min(MAX_HEADING_LEVEL, Number(e.getAttributeNS(NS.text, 'outline-level')) || 1);
              const code = own?.text === text && own.level === level ? e.getAttributeNS(EDENTEXT_NS, 'field') : tocMarkCode(text, level);
              if (text) out.push({ type: 'foreignField', attrs: { format: 'docx', code, text: '' } });
              continue;
            }
            if (e.localName === 'toc-mark-end') continue;
            // A citation. Every field is an attribute of the mark, so the source record
            // travels with it; the element's text is what the citation showed.
            if (e.localName === 'bibliography-mark') {
              const entry = bibEntryFromMark(e);
              // Space the producer kept inside the mark is the text's: the label the
              // editor draws has none, so it would close up on the word before.
              const lead = /^\s+/.exec(e.textContent ?? '')?.[0];
              if (entry && lead) {
                pushText(lead.replace(/\s+/g, ' '), props, linkHref);
                entry.attrs!.text = String(entry.attrs!.text).slice(lead.length);
              }
              if (entry) { pushStyled(entry, props, linkHref); continue; }
            }
            // Other text fields (title, …) store their evaluated value as element text:
            // a field kept whole shows it, anything else keeps what the document showed.
            if (pushForeign(e, props, linkHref)) continue;
            if (e.textContent) pushText(e.textContent, props, linkHref);
            continue;
        }
      }
      // LibreOffice's content control (loext): ours is a placeholder field, a checkbox,
      // list, date or plain text one a form control; any other is read through.
      if (e.localName === 'content-control' && e.namespaceURI === (NS.loext as string)) {
        // The placeholder's tag decides first: a DOCX reader marks it plain text as well.
        const control = e.getAttributeNS(NS.loext, 'tag') === 'edentext-placeholder' ? null : odfControl(e);
        if (control) {
          const node: Node = { type: 'contentControl', attrs: { kind: control.kind, ...ownControlAttrs(control) } };
          const marks = atomMarks(childSpanProps(e, props, ctx));
          if (marks.length) node.marks = marks;
          out.push(node);
        } else if (e.getAttributeNS(NS.loext, 'tag') === 'edentext-placeholder') {
          const field: Node = { type: 'placeholderField', attrs: { text: (e.textContent ?? '').trim() } };
          const marks = atomMarks(props);
          if (marks.length) field.marks = marks;
          out.push(field);
        } else {
          for (const n of convertInline(e, ctx, props, defaults)) out.push(n);
        }
        continue;
      }
      // A legacy form field (LibreOffice's fieldmark): a box or a list is a point, a text
      // field a range whose result becomes the control's text.
      if (e.namespaceURI === NS.field) {
        const attrs = e.localName === 'fieldmark' || e.localName === 'fieldmark-start' ? fieldmarkControl(e) : null;
        // In ODF the field is the bookmark of its name, which every other reader sees.
        const named = (n: Node, name: string | null) => {
          if (name && !n.marks?.some((m) => m.type === 'bookmark' && m.attrs?.name === name)) n.marks = [...(n.marks ?? []), { type: 'bookmark', attrs: { name } }];
          return n;
        };
        if (attrs && e.localName === 'fieldmark') {
          const node: Node = { type: 'contentControl', attrs: { kind: attrs.kind, ...ownControlAttrs(attrs) } };
          const marks = atomMarks(props);
          if (marks.length) node.marks = marks;
          out.push(named(node, e.getAttributeNS(NS.text, 'name')));
        } else if (attrs?.kind === 'text') {
          formText = { attrs: { ...attrs, name: e.getAttributeNS(NS.text, 'name') }, start: out.length, props };
        } else if (e.localName === 'fieldmark-separator' && formText) {
          formText.start = out.length;
        } else if (e.localName === 'fieldmark-end' && formText) {
          const { attrs: a, start, props: at } = formText;
          formText = null;
          const runs = out.slice(start);
          if (runs.every((n) => n.type === 'text')) {
            const shown = runs.map((n) => n.text).join('');
            const node: Node = { type: 'contentControl', attrs: { kind: 'text', ...ownControlAttrs({ ...a, text: /^[\s\u2002]*$/.test(shown) ? '' : shown }) } };
            const marks = runs[0]?.marks ?? atomMarks(at);
            if (marks.length) node.marks = marks;
            out.splice(start, runs.length, named(node, a.name as string | null));
          }
        }
        continue;
      }
      if (e.namespaceURI === NS.draw) {
        const conv = convertDrawElement(e, ctx);
        // A box is inline like a picture, so it stays exactly where the frame sits.
        if (conv?.inline) out.push(conv.inline);
        else if (conv?.block) out.push(conv.block);
        else if (conv?.group) out.push(...conv.group);
        continue;
      }
      if (e.namespaceURI === NS.office && (e.localName === 'annotation' || e.localName === 'annotation-end')) {
        // A ranged comment brackets its text with a named annotation/annotation-end pair;
        // a point one (LibreOffice's comment with nothing selected) carries no name and
        // sits after the text it was made on. The zone schema has no comment mark.
        if (ctx.zone) continue;
        if (e.localName === 'annotation-end') {
          const name = e.getAttributeNS(NS.office, 'name');
          if (name) ctx.openComments.delete(name);
          continue;
        }
        // An answer is an annotation of its own pointing at its comment; it is folded
        // into that comment's thread, not shown as a comment beside it.
        if (e.getAttributeNS(NS.loext, 'parent-name')) continue;
        const name = e.getAttributeNS(NS.office, 'name');
        const replies = (name && ctx.commentReplies.get(name)) || [];
        // Only where the file has one: an empty thread is the mark's default, and an
        // attr written out anyway would differ from what the editor itself holds.
        const attrs = { ...odfCommentAttrs(e), ...(replies.length ? { replies } : {}) };
        if (name) ctx.openComments.set(name, attrs);
        else points.push({ at: out.length, attrs });
        continue;
      }
    }
    settle();
  };

  walk(root, baseProps);
  // A point comment attaches to the run before it, else to the one after — it is anchored
  // at a caret, and the editor's comment is a mark that needs a range.
  for (const p of points) {
    const target = (out[p.at - 1]?.type === 'text' ? out[p.at - 1] : out[p.at]) as Node | undefined;
    if (target?.type !== 'text') continue;
    target.marks = [...(target.marks ?? []), { type: 'comment', attrs: p.attrs }];
  }
  return mergeAdjacentText(joinConditionalTexts(out));
}

// Every answer in the file by the comment it answers (loext:parent-name), in document
// order — the annotations themselves may come in any order.
function odfCommentReplies(body: Element): Map<string, { author: string; date: string; text: string }[]> {
  const out = new Map<string, { author: string; date: string; text: string }[]>();
  for (const el of Array.from(body.getElementsByTagNameNS(NS.office, 'annotation'))) {
    const parent = el.getAttributeNS(NS.loext, 'parent-name');
    if (!parent) continue;
    const a = odfCommentAttrs(el);
    const list = out.get(parent) ?? [];
    list.push({ author: String(a.author ?? ''), date: String(a.date ?? ''), text: String(a.text ?? '') });
    out.set(parent, list);
  }
  return out;
}

// <office:annotation> → the comment mark's attrs. `office:name` is the id where the file
// has one (a ranged comment); a point one gets a minted id.
function odfCommentAttrs(el: Element): Record<string, unknown> {
  const child = (ns: string, name: string) =>
    Array.from(el.children).find(c => c.namespaceURI === ns && c.localName === name);
  // A comment is plain text: the paragraphs of a list in it are lines like the rest.
  const plain = (n: ChildNode): string => {
    if (n.nodeType === 3) return (n.nodeValue ?? '').replace(/[\t\r\n ]+/g, ' ');
    const e = n as Element;
    if (e.localName === 's') return ' '.repeat(Math.min(1000, parseInt(e.getAttributeNS?.(NS.text, 'c') ?? '1', 10) || 1));
    if (e.localName === 'tab' || e.localName === 'line-break') return e.localName === 'tab' ? '\t' : '\n';
    return Array.from(e.childNodes).map(plain).join('');
  };
  const body = ['p', 'h'].flatMap((name) => Array.from(el.getElementsByTagNameNS(NS.text, name)))
    .sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)).map(plain).join('\n');
  return {
    id: el.getAttributeNS(NS.office, 'name') || newCommentId(),
    author: child(NS.dc, 'creator')?.textContent?.trim() ?? '',
    date: child(NS.dc, 'date')?.textContent?.trim() ?? '',
    text: body.trim(),
    resolved: el.getAttributeNS(NS.loext, 'resolved') === 'true',
  };
}

// text + text:s + text would otherwise emit three identically-marked nodes.
function mergeAdjacentText(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (
      prev && n.type === 'text' && prev.type === 'text' &&
      JSON.stringify(prev.marks ?? []) === JSON.stringify(n.marks ?? [])
    ) {
      prev.text! += n.text!;
    } else {
      out.push(n);
    }
  }
  return out;
}

// ODF names the line's shape and how many lines it draws; CSS has one property for
// both, and a double line wins over the shape (it is what the reader sees).
const LINE_SHAPE: Record<string, LineStyle> = {
  dotted: 'dotted', 'dot-dash': 'dotted', 'dot-dot-dash': 'dotted',
  dash: 'dashed', 'long-dash': 'dashed',
  wave: 'wavy',
};

function lineAttrs(style: string, type: string | undefined, color: string | undefined): Record<string, unknown> | undefined {
  const attrs: Record<string, unknown> = {};
  const shape = type === 'double' ? 'double' : LINE_SHAPE[style];
  if (shape) attrs.lineStyle = shape;
  const c = color && color !== 'font-color' ? normalizeColor(color) : undefined;
  if (c) attrs.lineColor = c;
  return Object.keys(attrs).length ? attrs : undefined;
}

// The line a style draws, in the shape marksFor gives a run: a run drawing exactly that
// adds nothing, a different shape or colour is direct formatting the style can't carry.
// A line as a style keeps it: the run mark's shape and colour, a bold width as thick, and
// skipping white space as words only.
function odfLine(props: PropMap, kind: 'underline' | 'line-through'): StyleLine {
  const a = lineAttrs(props[`style:text-${kind}-style`] ?? '', props[`style:text-${kind}-type`],
    kind === 'underline' ? props['style:text-underline-color'] : undefined);
  const width = props[`style:text-${kind}-width`] ?? '';
  return styleLine({ style: a?.lineStyle, color: a?.lineColor, bold: width === 'bold' || width === 'thick',
    words: props[`style:text-${kind}-mode`] === 'skip-white-space' })!;
}

function lineSig(props: PropMap, kind: 'underline' | 'line-through'): string | null {
  const style = props[`style:text-${kind}-style`];
  if (!style || style === 'none') return null;
  const line = odfLine(props, kind);
  return JSON.stringify(kind === 'underline' ? line : { style: line.style });
}

function capsFromOdf(props: PropMap): CapsMode | false | null {
  if (props['fo:font-variant'] === 'small-caps') return 'smallCaps';
  const t = props['fo:text-transform'];
  if (t === 'none') return props['fo:font-variant'] === 'small-caps' ? 'smallCaps' : false;
  return t === 'uppercase' || t === 'lowercase' || t === 'capitalize' ? t : null;
}

// Outline, shadow and relief where the props name them, null where they leave them open.
// Any text shadow but none is LibreOffice's on/off shadow.
// Hidden text too: text:display "none" hides, "true" shows; "condition" is not modelled.
function effectsFromOdf(props: PropMap): { outline: boolean | null; shadow: boolean | null; relief: Relief | 'none' | null; hidden: boolean | null } {
  const o = props['style:text-outline'], sh = props['fo:text-shadow'], r = props['style:font-relief'], d = props['text:display'];
  return {
    outline: o === 'true' ? true : o === 'false' ? false : null,
    shadow: sh ? sh !== 'none' : null,
    relief: r === 'embossed' || r === 'engraved' || r === 'none' ? r : null,
    hidden: d === 'none' ? true : d === 'true' ? false : null,
  };
}

// fo:letter-spacing in pt (`normal` is 0); null where the props name none.
function kerningOf(props: PropMap): boolean | null {
  const v = props['style:letter-kerning'];
  return v ? v !== 'false' : null;
}

function letterSpacingOf(props: PropMap): number | null {
  const v = props['fo:letter-spacing'];
  if (!v) return null;
  if (v === 'normal') return 0;
  const pt = lengthToPt(v);
  return pt == null ? null : Math.round(pt * 100) / 100;
}

type Effects = 'outline' | 'shadow' | 'relief' | 'hidden';
function effectDefaults(props: PropMap, base: Pick<BlockDefaults, Effects>): Pick<BlockDefaults, Effects> {
  const fx = effectsFromOdf(props);
  return {
    hidden: fx.hidden ?? base.hidden,
    outline: fx.outline ?? base.outline,
    shadow: fx.shadow ?? base.shadow,
    relief: fx.relief == null ? base.relief : fx.relief === 'none' ? null : fx.relief,
  };
}

// Hebrew, Arabic, Indic, Thai and CJK: a style carries western, asian and complex-script
// fonts side by side, and text is set from the set its own script belongs to. A file that
// leaves them at the defaults sets Hebrew at 12pt Times, not the 16pt the style declares.


// The three property sets differ only by suffix; the western one has none.
const SCRIPT_ALIASES = [
  ['fo:font-size', 'style:font-size'],
  ['fo:font-weight', 'style:font-weight'],
  ['fo:font-style', 'style:font-style'],
  ['fo:font-family', 'style:font-family'],
  ['style:font-name', 'style:font-name'],
] as const;

// Fold the set belonging to the text's script onto the western keys marksFor reads. The
// choice is per text node; both formats write a span boundary where the script changes.
// The asian font is not folded: a run keeps the pair, and the editor sets each character
// from the font of its script.
function scriptProps(text: string, props: PropMap): PropMap {
  const suffix = COMPLEX_SCRIPT_RE.test(text) ? '-complex'
    : ASIAN_SCRIPT_RE.test(text) ? '-asian' : '';
  if (!suffix) return props;
  const out = { ...props };
  const folded = suffix === '-asian' ? SCRIPT_ALIASES.slice(0, 3) : SCRIPT_ALIASES;
  // The two font forms shadow each other, as everywhere else (layerTextProps).
  if (suffix === '-complex' && (props['style:font-family-complex'] || props['style:font-name-complex'])) {
    delete out['fo:font-family'];
    delete out['style:font-name'];
  }
  for (const [western, stem] of folded) {
    const value = props[`${stem}${suffix}`];
    if (value) out[western] = value;
  }
  // Complex-script text is in the complex language, never in the western one beside it.
  if (suffix === '-complex') {
    LANG_ATTRS.west.forEach((name, i) => {
      const value = props[LANG_ATTRS.complex[i]];
      if (value) out[name] = value;
      else delete out[name];
    });
  }
  return out;
}

// What a text node's language is measured against: the default of its own script's slot.
function scriptDefaults(text: string, defaults: BlockDefaults): BlockDefaults {
  return COMPLEX_SCRIPT_RE.test(text) ? { ...defaults, lang: defaults.langComplex } : defaults;
}

function marksFor(props: PropMap, resolver: StyleResolver, defaults: BlockDefaults): Mark[] {
  const marks: Mark[] = [];
  const textStyle: Record<string, unknown> = {};

  const weight = props['fo:font-weight'];
  const bold = weight ? weight === 'bold' || parseInt(weight, 10) >= 600 : null;
  // Headings and header-row cells render bold by default (CSS): only a *non*-bold run
  // needs a mark (fontWeight:normal), and a bold run needs none.
  if (defaults.statesLook) {
    if (bold) marks.push({ type: 'bold' });
    else textStyle.fontWeight = 'normal';
  } else if (defaults.boldByDefault) {
    if (bold === false) textStyle.fontWeight = 'normal';
  } else if (bold === true) {
    if (!defaults.shadeBold) marks.push({ type: 'bold' });
  } else if (defaults.shadeBold) {
    textStyle.fontWeight = 'normal';
  }

  // Marks the block's named style already renders need no mark of their own.
  const fs = props['fo:font-style'];
  const slanted = fs === 'italic' || fs === 'oblique';
  if (slanted && (!defaults.italic || defaults.statesLook)) marks.push({ type: 'italic' });
  else if (defaults.statesLook ? !slanted : fs === 'normal' && defaults.italic) textStyle.fontStyle = 'normal';
  const ul = props['style:text-underline-style'];
  if (ul && ul !== 'none' && lineSig(props, 'underline') !== defaults.underline) {
    const line = lineMarkAttrs(odfLine(props, 'underline'), 'underline');
    marks.push(line ? { type: 'underline', attrs: line } : { type: 'underline' });
  }
  const lt = props['style:text-line-through-style'];
  if (lt && lt !== 'none' && lineSig(props, 'line-through') !== defaults.strike) {
    const line = lineAttrs(lt, props['style:text-line-through-type'], undefined);
    marks.push(line ? { type: 'strike', attrs: line } : { type: 'strike' });
  }
  // A run taking off the line its style draws says so; runBox.ts draws the styles' lines.
  if (ul === 'none' && defaults.underline != null) textStyle.noUnderline = true;
  if (lt === 'none' && defaults.strike != null) textStyle.noStrike = true;

  // Width, raise or superscript, box and highlight where they are not the styles' (runBoxOf);
  // a run on the line in a raised style states its raise, 0 included.
  const rbox = runBoxOf(props), dbox = defaults.runBox;
  if (rbox.va !== dbox.va && rbox.va !== 'baseline') marks.push({ type: rbox.va as 'superscript' | 'subscript' });
  if (rbox.va === 'baseline' && (rbox.posPct !== dbox.posPct || dbox.va !== 'baseline')) {
    const size = fontSizeToPt(props['fo:font-size']) ?? defaults.fontSizePt;
    textStyle.textPosition = Math.round((rbox.posPct / 100) * size * 10) / 10;
  }

  const caps = capsFromOdf(props);
  if (caps && caps !== defaults.caps) textStyle.caps = caps;
  else if (caps === false && defaults.caps) textStyle.caps = false;
  const spacing = letterSpacingOf(props) ?? 0;
  if (spacing !== defaults.letterSpacingPt) textStyle.letterSpacing = spacing;
  if (rbox.scalePct !== dbox.scalePct) textStyle.textScale = rbox.scalePct;
  // Unstated, the editor kerns as LibreOffice's default style does.
  const named = resolver.fontFeaturesOf(props);
  const kerning = kerningOf(props) ?? named.kerning;
  if (kerning != null && kerning !== (defaults.kerning ?? true)) textStyle.kerning = kerning;
  if (named.features && named.features !== defaults.features) textStyle.fontFeatures = named.features;
  // LibreOffice writes a run's box as loext:, and reads fo: as well (probed).
  if (rbox.border !== dbox.border || rbox.padding !== dbox.padding) {
    textStyle.textBorder = rbox.border ?? 'none';
    if (rbox.padding && rbox.border) textStyle.textBorderPadding = rbox.padding;
  }
  const em = emphasisOf(props);
  if (em != null && (em || null) !== defaults.emphasis) textStyle.emphasis = em;
  // Each where it is not what the style gives, an off one only against a style's on.
  const ea = eastAsianFromOdf(props), dea = defaults.eastAsian;
  if (ea.textCombine != null && (ea.textCombine || null) !== (dea.textCombine || null)) textStyle.textCombine = ea.textCombine;
  if (ea.textCombineId != null) textStyle.textCombineId = ea.textCombineId;
  const rotKey = (e: EastAsianProps) => (e.textRotation ? `${e.textRotation}${e.textRotationFit}` : null);
  if (ea.textRotation != null && rotKey(ea) !== rotKey(dea)) {
    textStyle.textRotation = ea.textRotation;
    if (ea.textRotation) textStyle.textRotationFit = ea.textRotationFit;
  }
  const anim = (e: EastAsianProps) => (e.textAnimation && e.textAnimation !== 'none' ? e.textAnimation : null);
  if (ea.textAnimation != null && anim(ea) !== anim(dea)) textStyle.textAnimation = ea.textAnimation;
  // A fitted width has no ODF property: this editor's own attribute carries it.
  const fit = lengthToPt(props['edentext:fit-text-width']);
  if (fit && fit > 0) {
    textStyle.fitTextWidth = Math.round(fit * 100) / 100;
    const id = parseInt(props['edentext:fit-text-id'] ?? '', 10);
    if (Number.isFinite(id)) textStyle.fitTextId = id;
  }
  const fx = effectsFromOdf(props);
  if (fx.outline != null && fx.outline !== defaults.outline) textStyle.outline = fx.outline;
  if (fx.shadow != null && fx.shadow !== defaults.shadow) textStyle.shadow = fx.shadow;
  if (fx.relief != null && (fx.relief === 'none' ? null : fx.relief) !== defaults.relief) textStyle.relief = fx.relief;
  if (fx.hidden != null && fx.hidden !== defaults.hidden) textStyle.hidden = fx.hidden;

  const langs = langTagsOfProps(props);
  if (langs.west && langs.west !== defaults.lang) textStyle.lang = langs.west;
  if (langs.asian && langs.asian !== defaults.langAsian) textStyle.langAsian = langs.asian;

  if (rbox.highlight !== dbox.highlight) marks.push({ type: 'highlight', attrs: { color: rbox.highlight ?? 'transparent' } });

  const color = props['fo:color'] ? normalizeColor(props['fo:color']) : undefined;
  // Against the style's own, automatic by default: an explicit black stays black on a dark fill.
  if (color && color !== defaults.color) textStyle.color = color;
  else if (!color && autoColor(props) && defaults.color !== AUTO_COLOR) textStyle.color = AUTO_COLOR;

  const sizePt = fontSizeToPt(props['fo:font-size']);
  if (sizePt != null && Math.abs(sizePt - defaults.fontSizePt) > 0.05) textStyle.fontSize = formatPt(sizePt);

  const family = resolver.fontFamilyOf(props);
  if (family && !defaults.fonts.has(family.toLowerCase())) textStyle.fontFamily = family;
  const asian = resolver.asianFontOf(props);
  if (asian && !defaults.asianFonts.has(asian.toLowerCase())) textStyle.fontFamilyAsian = asian;

  if (Object.keys(textStyle).length) marks.push({ type: 'textStyle', attrs: textStyle });
  return marks;
}

function formatPt(v: number): string {
  const r = Math.round(v * 10) / 10;
  return `${Number.isInteger(r) ? r : r}pt`;
}

// ---- lists -----------------------------------------------------------------------

const INDEX_EL = /-index$|^table-of-content$|^bibliography$/;

// The master governing the most body blocks, and the one the first block starts on.
// Mirrors convertBlocks' body-level dispatch: only a paragraph or heading can name one,
// and '' is the file's own default.
function masterPagesOf(elements: Element[], resolver: StyleResolver): { dominant: string | null; leading: string | null } {
  const counts = new Map<string, number>();
  let current = '';
  const walk = (els: Element[]): void => {
    for (const el of els) {
      if (el.namespaceURI === NS.text && (el.localName === 'p' || el.localName === 'h')) {
        const own = resolver.masterPageOf(el.getAttributeNS(NS.text, 'style-name'));
        current = own ?? current;
        counts.set(current, (counts.get(current) ?? 0) + 1);
      } else if (el.namespaceURI === NS.text && el.localName === 'list') {
        const headings = outlineHeadingEls(el, resolver);
        if (headings) walk(headings);
      } else if (el.namespaceURI === NS.text && el.localName === 'section') {
        walk(Array.from(el.children));
      } else if (el.namespaceURI === NS.text && INDEX_EL.test(el.localName)) {
        const indexBody = el.getElementsByTagNameNS(NS.text, 'index-body')[0];
        if (indexBody) walk(Array.from(indexBody.children));
      }
    }
  };
  walk(elements);
  let dominant = '';
  let governed = 0;
  for (const [name, count] of counts) {
    if (count > governed) { dominant = name; governed = count; }
  }
  return { dominant: dominant || null, leading: elements.length ? firstBlockMaster(elements, resolver) ?? 'Standard' : null };
}

// The master the first block names, read where that kind of block names one.
function firstBlockMaster(elements: Element[], resolver: StyleResolver): string | null {
  const el = elements.find((e) => !isPrelude(e));
  if (!el) return null;
  if (el.namespaceURI === NS.table) return resolver.masterPageOf(el.getAttributeNS(NS.table, 'style-name'), 'table');
  if (el.namespaceURI !== NS.text) return null;
  if (el.localName === 'p' || el.localName === 'h') return resolver.masterPageOf(el.getAttributeNS(NS.text, 'style-name'));
  if (INDEX_EL.test(el.localName)) return resolver.masterPageOf(indexStyleName(el));
  return /^(section|list|list-item|list-header)$/.test(el.localName) ? firstBlockMaster(Array.from(el.children), resolver) : null;
}

// The source a <text:section> is linked to (`text:section-source`), as the editor names it.
function sectionSource(el: Element): string | null {
  for (const c of Array.from(el.children)) {
    if (c.namespaceURI === NS.text && c.localName === 'section-source') {
      const href = c.getAttributeNS(NS.xlink, 'href');
      return href ? linkOfOdfHref(href) : null;
    }
  }
  return null;
}

// Whether a <text:list> around headings is chapter numbering rather than a list: it is
// the outline style, the list a heading style carries, or no style at all. A list
// on the heading alone is a real one — LibreOffice's bullet on a heading (probed) — but
// for the chain readChapterLevels takes over.
function isChapterList(listEl: Element, resolver: StyleResolver): boolean {
  const name = listEl.getAttributeNS(NS.text, 'style-name');
  if (!name || name === resolver.outlineStyle()?.getAttributeNS(NS.style, 'name')) return true;
  const style = resolver.listStyle(name);
  if (style && resolver.chapterLevels?.some((l, i) => i >= MAX_OUTLINE_LEVELS && l?.parentElement === style)) return true;
  for (const h of Array.from(listEl.getElementsByTagNameNS(NS.text, 'h'))) {
    if (resolver.paraListStyle(h.getAttributeNS(NS.text, 'style-name')) === name) return true;
  }
  return false;
}

// The heading elements of a chapter-numbering <text:list> whose leaves are all headings
// (each list-item holds only a text:h and/or nested such lists), so they import as plain
// headings. null when it's a genuine list.
function outlineHeadingEls(listEl: Element, resolver: StyleResolver): Element[] | null {
  const headings = headingLeaves(listEl);
  if (!headings || isChapterList(listEl, resolver)) return headings;
  // A chain on the headings themselves: the outline numbers them, where it took it over.
  const style = resolver.listStyle(listEl.getAttributeNS(NS.text, 'style-name'));
  const levels = resolver.chapterLevels;
  return style && headings.every((h) => levels[(parseInt(h.getAttributeNS(NS.text, 'outline-level') ?? '1', 10) || 1) - 1]?.parentElement === style) ? headings : null;
}

function headingLeaves(listEl: Element): Element[] | null {
  const out: Element[] = [];
  for (const item of Array.from(listEl.children)) {
    if (item.namespaceURI !== NS.text || (item.localName !== 'list-item' && item.localName !== 'list-header')) continue;
    for (const child of Array.from(item.children)) {
      if (child.namespaceURI !== NS.text) return null;
      if (child.localName === 'h') {
        out.push(child);
      } else if (child.localName === 'list') {
        const nested = headingLeaves(child);
        if (!nested) return null;
        out.push(...nested);
      } else {
        return null; // a paragraph or other content ⇒ a genuine list
      }
    }
  }
  return out.length ? out : null;
}

// The label of a list level that shows no number, a bullet without a character among them;
// null for a level that shows a number or a bullet.
function noNumberLabel(def: Element | null): string | null {
  if (def?.localName === 'list-level-style-number') return odfFixedLabel(def);
  return def?.localName === 'list-level-style-bullet' && def.getAttributeNS(NS.text, 'bullet-char') === '' ? '' : null;
}

// Whether the levels below the first show their chain, past those that show no number.
function chainBelowTop(listStyle: Element | null): boolean {
  for (let d = 2; d <= MAX_LIST_LEVELS; d++) {
    const def = listLevelDef(listStyle, d);
    if (noNumberLabel(def) == null) return parseInt(def?.getAttributeNS(NS.text, 'display-levels') ?? '1', 10) > 1;
  }
  return false;
}

// Where an item's text and label stand by its own paragraph's indents, null where the list
// level says it; null altogether for an item without a paragraph of its own.
type ItemPlace = { left: number | null; hang: number | null };
function itemPlace(item: Element, levelDef: Element | null, list: string | null, ctx: Ctx): ItemPlace | null {
  const para = Array.from(item.children).find((c) => c.namespaceURI === NS.text && ['p', 'h', 'list'].includes(c.localName));
  if (!para || para.localName === 'list') return null;
  const own = ctx.resolver.itemIndents(para.getAttributeNS(NS.text, 'style-name'), list);
  const level = levelDef?.getElementsByTagNameNS(NS.style, 'list-level-label-alignment')[0];
  const over = (v: string | null, attr: string) => {
    const cm = lengthToCm(v), at = lengthToCm(level?.getAttributeNS(NS.fo, attr) ?? null);
    return cm == null || (at != null && Math.abs(cm - at) < 0.02) ? null : cm;
  };
  const first = over(own.first, 'text-indent');
  return { left: over(own.left, 'margin-left'), hang: first == null ? null : 0 - first };
}

// `inheritedStyleName`: a nested text:list usually carries no style-name of its own — the
// outermost list's style governs, one level def per depth. `govMultilevel`: inside a
// display-levels chain, so an explicit numbering here is never suppressed (null = rejoin).
// `keepHeadings`: the list is no chapter numbering, so a heading opening an item stays one.
// `aboveCm`: where the text of the item it hangs in stands, if not at that level's margin.
function convertList(el: Element, ctx: Ctx, inheritedStyleName: string | null, depth: number, govMultilevel = false, baseCycle: OrderedCycle = ROOT_ORDERED_CYCLE, keepHeadings = false, aboveCm: number | null = null): Node[] {
  const styleName = ctx.resolver.listStyleCopied(el.getAttributeNS(NS.text, 'style-name') ?? inheritedStyleName);
  // A named list style travels as `listStyleName` on the outermost list; everything the
  // style's levels say stays in the registry, so no per-level attrs are derived.
  const named = ctx.resolver.isNamedListStyle(styleName);
  if (named && depth === 1) ctx.usedListStyles.add(styleName!);
  const levelDef = listLevelDef(ctx.resolver.listStyle(styleName), depth);
  const fixed = noNumberLabel(levelDef);
  const ordered = levelDef?.localName === 'list-level-style-number' || fixed != null;
  const shown = ordered && fixed == null ? shownChain(levelDef!, depth) : null;
  const displayLevels = shown ? chainLevels(shown).length : 1;
  // A multilevel top shows plain numbers itself — detect it from its level-2 def.
  const isMultilevelTop = ordered && depth === 1 && chainBelowTop(ctx.resolver.listStyle(styleName));
  // A level without a number leaves the levels below it in the chain.
  const inChain = ordered && (isMultilevelTop || (govMultilevel && (displayLevels > 1 || fixed != null)));
  // This list's rendered numbering re-anchors its children's default cycle (slot + suffix).
  const renderedKey: OrderedListType | null = fixed != null ? NO_NUMBER : ordered && !isMultilevelTop && displayLevels < 2
    ? orderedTypeFromFormat(odfNumFormatOf(levelDef!), levelDef!.getAttributeNS(NS.style, 'num-suffix'))
    : null;
  const childBaseCycle = childCycle(baseCycle, inChain || displayLevels > 1 ? 'multilevel' : renderedKey, ordered);

  const items: Node[] = [];
  let start: number | null = null;
  // A later item's own start value restarts the count there: the list splits before it.
  const restartAt: { at: number; start: number }[] = [];
  // The editor keeps one geometry per list: an item indented on its own splits it too.
  const places: ItemPlace[] = [];
  for (const item of Array.from(el.children)) {
    if (item.namespaceURI !== NS.text || (item.localName !== 'list-item' && item.localName !== 'list-header')) continue;

    // An item's own start value restarts the count, even one a continue-list names.
    const sv = ordered ? parseInt(item.getAttributeNS(NS.text, 'start-value') ?? '', 10) : NaN;
    const at = items.length;
    if (!at && Number.isFinite(sv) && sv >= 0) start = sv;

    const blocks: Node[] = [];
    const place = itemPlace(item, levelDef, styleName, ctx) ?? places[places.length - 1] ?? { left: null, hang: null };
    for (const child of Array.from(item.children)) {
      if (child.namespaceURI === NS.text && (child.localName === 'p' || child.localName === 'h')) {
        ctx.listText = { style: styleName, cm: listLevelMarginLeftCm(levelDef) };
        const parts = blocksOf(convertParaLike(child, ctx, 'list', false, keepHeadings || blocks.length > 0));
        const sunk = blocks.some((b) => b.shift! > 0);
        for (const [i, part] of parts.entries()) {
          // LibreOffice wraps a mark between list items in text:list, each in its item.
          if (i && !(part.further && !part.shift) && !(part.shift! > 0)) { items.push({ type: 'listItem', content: blocks.splice(0) }); places.push(place); }
          // What an item holds behind a block going back into a list went on in that one's item.
          blocks.push(sunk && !part.shift ? { ...part, further: true } : part);
        }
      } else if (child.namespaceURI === NS.text && child.localName === 'list') {
        const lists = convertList(child, ctx, styleName, depth + 1, inChain, childBaseCycle, keepHeadings, place.left);
        for (let list = lists.shift(); list; list = lists.shift()) {
          const cut = risingPart(list);
          if (!cut || cut.before.content!.length) blocks.push(cut ? cut.before : list);
          if (!cut) continue;
          const { further, ...block } = cut.block;
          if (!further && !block.listEnd) {
            items.push({ type: 'listItem', content: blocks.splice(0) });
            places.push(place);
          }
          if (!block.listEnd) blocks.push(block);
          else if (block.shift) blocks.splice(0, blocks.length, block, ...blocks);
          lists.unshift(...cut.rest);
        }
      } else if (child.namespaceURI === NS.table && child.localName === 'table') {
        // Kept in place for now; liftListTables cuts the list around it.
        const table = convertTable(child, ctx);
        if (table) blocks.push(table);
      }
    }
    // An item opening with a sub-list draws no line of its own and counts nothing, so its
    // sub-list counts its level on. One restarting it is a further sub-list of the item
    // before (our own export's form, splitNestedLists), and goes back on that item.
    const prev = items[items.length - 1];
    const opener = Array.from(item.children).find((c) => c.namespaceURI === NS.text && ['p', 'h', 'list'].includes(c.localName));
    const restarts = opener?.localName === 'list'
      && !!Array.from(opener.children).find((c) => c.localName === 'list-item')?.hasAttributeNS(NS.text, 'start-value');
    if (blocks.length && blocks[0].type !== 'paragraph' && blocks[0].type !== 'heading' && prev && restarts) {
      prev.content!.push(...blocks);
      continue;
    }
    if (!blocks.length) blocks.push({ type: 'paragraph' });
    if (at && Number.isFinite(sv) && sv >= 0) restartAt.push({ at, start: sv });
    items.push({ type: 'listItem', content: blocks });
    places.push(place);
  }
  if (items.length === 0) return [];
  for (const { content } of items) if (!(content![0].shift! < 0)) sinkParts(content!);
  let continued = false;
  const levelStartRaw = ordered ? parseInt(levelDef!.getAttributeNS(NS.text, 'start-value') ?? '', 10) : NaN;
  const levelStart = Number.isFinite(levelStartRaw) && levelStartRaw >= 0 ? levelStartRaw : 1;
  if (ordered && depth === 1 && styleName) {
    // LibreOffice continues the latest list of the same style, or the one continue-list names.
    const ref = el.getAttributeNS(NS.text, 'continue-list');
    const prev = ref ? ctx.listEnds.get(`id:${ref}`)
      : el.getAttributeNS(NS.text, 'continue-numbering') === 'true' ? ctx.listEnds.get(`style:${styleName}`) : undefined;
    if (start == null && prev != null) { start = prev + 1; continued = true; }
    const last = restartAt[restartAt.length - 1];
    const end = last ? last.start + labelledItems({ type: 'orderedList', attrs: { continueNumbering: true }, content: items.slice(last.at) }) - 1
      : (start ?? levelStart) + labelledItems({ type: 'orderedList', attrs: { continueNumbering: continued }, content: items }) - 1;
    ctx.listEnds.set(`style:${styleName}`, end);
    const id = el.getAttribute('xml:id');
    if (id) ctx.listEnds.set(`id:${id}`, end);
  }

  // A level's margin-left is absolute, the editor nests one LIST_BASE_MARGIN_CM per
  // level — so the attr is this level's step past the one above, which DOM nesting adds
  // to. Signed, floored there: a level may sit left of the one above, never of the column.
  const marginCm = (d: number) =>
    listLevelMarginLeftCm(listLevelDef(ctx.resolver.listStyle(styleName), d)) ?? d * LIST_BASE_MARGIN_CM;
  const above = depth > 1 ? aboveCm ?? marginCm(depth - 1) : 0;
  const stepTo = (left: number) => Math.round(Math.max(-LIST_BASE_MARGIN_CM - above, left - above - LIST_BASE_MARGIN_CM) * 100) / 100;
  const indent = (listLevelMarginLeftCm(levelDef) != null || aboveCm != null) && stepTo(marginCm(depth)) || null;
  // What an item's own indents say over the level's attrs; a named style holds the rest.
  const placed = (attrs: Record<string, unknown>, { left, hang }: ItemPlace): Record<string, unknown> => {
    const out = { ...attrs };
    if (left != null || (named && aboveCm != null)) {
      const step = stepTo(left ?? marginCm(depth));
      if (step || named) out.indent = step; else delete out.indent;
    }
    if (hang != null) { if (Math.abs(hang - LIST_HANGING_CM) < 0.01 && !named) delete out.hanging; else out.hanging = Math.round(hang * 100) / 100; }
    return out;
  };
  const apart = (a: number | null, b: number | null) => (a == null || b == null ? a !== b : Math.abs(a - b) >= 0.02);
  const cuts = items.flatMap((_, i) => !i || restartAt.some((r) => r.at === i)
    || apart(places[i].left, places[i - 1].left) || apart(places[i].hang, places[i - 1].hang) ? [i] : []);

  if (!ordered) {
    const attrs: Record<string, unknown> = {};
    if (named) {
      if (depth === 1) attrs.listStyleName = displayStyleName(styleName!, ctx.resolver.listStyleDisplayName(styleName!));
    } else {
      const raw = levelDef?.getAttributeNS(NS.text, 'bullet-char') ?? null;
      const bulletChar = bulletCharAttr(bulletCharFromOdf(raw, listLevelFontName(levelDef, ctx.resolver)), depth - 1);
      if (bulletChar) attrs.bulletChar = bulletChar;
      const pic = levelDef?.localName === 'list-level-style-image' ? odfPictureBullet(levelDef, ctx) : null;
      if (pic) attrs.bulletImage = pic;
      if (indent != null) attrs.indent = indent;
      if (listLevelRightAligned(levelDef)) attrs.markerAlign = 'right';
      Object.assign(attrs, listLevelAttrs(levelDef, depth), listLevelMarker(levelDef, ctx.resolver));
    }
    return cuts.map((at, i) => {
      const own = placed(attrs, places[at]);
      return { type: 'bulletList', content: items.slice(at, cuts[i + 1]), ...(Object.keys(own).length ? { attrs: own } : {}) };
    });
  }

  let listStyleType: string | null;
  let chain: Record<string, string> = {};
  if (isMultilevelTop) {
    listStyleType = 'multilevel';
    const suffix = levelDef!.getAttributeNS(NS.style, 'num-suffix') ?? '';
    if (!named && fixed != null) {
      chain = { chainTop: NO_NUMBER };
    } else if (!named) {
      chain = chainTopAttrs(orderedTypeFromFormat(odfNumFormatOf(levelDef!), suffix), levelDef!.getAttributeNS(NS.style, 'num-prefix') ?? '', suffix);
    }
  } else if (displayLevels > 1) {
    listStyleType = null; // chain member — the multilevel top carries the attr
    if (!named) chain = numAffixAttrs('decimal', levelDef!.getAttributeNS(NS.style, 'num-prefix'), levelDef!.getAttributeNS(NS.style, 'num-suffix') ?? '');
    if (!named && !(govMultilevel && shown === chainOf(1, depth))) chain.numChain = shown!;
  } else {
    const key = renderedKey!;
    // Explicit styles inside a chain stay explicit; elsewhere the cycle default
    // (re-anchored per ancestor) imports as null so round trips don't accrete attrs.
    listStyleType = govMultilevel ? key : orderedTypeAttrAt(key, baseCycle);
  }
  // An automatic level's own start value is the list's; a named style's registry holds it.
  const ownStart = named ? levelStart : 1;
  if (start == null && !named && levelStart !== 1) start = levelStart;
  const attrs: Record<string, unknown> = {};
  if (start != null && (start !== ownStart || continued)) attrs.start = start;
  if (continued) attrs.continueNumbering = true;
  if (named) {
    if (depth === 1) {
      attrs.listStyleName = displayStyleName(styleName!, ctx.resolver.listStyleDisplayName(styleName!));
      ctx.styleStarts.set(attrs.listStyleName as string, levelStart);
    }
  } else {
    if (listStyleType) attrs.listStyleType = listStyleType;
    const chainFormat = levelChainFormat(ctx.resolver.listStyle(styleName), depth);
    Object.assign(attrs, chain, chainFormat ? { chainFormat } : {});
    if (indent != null) attrs.indent = indent;
    if (listLevelRightAligned(levelDef)) attrs.markerAlign = 'right';
    Object.assign(attrs, listLevelAttrs(levelDef, depth), listLevelMarker(levelDef, ctx.resolver));
    if (fixed) attrs.numPrefix = fixed;
    else if (fixed == null && renderedKey) Object.assign(attrs, numAffixAttrs(renderedKey, levelDef!.getAttributeNS(NS.style, 'num-prefix'), levelDef!.getAttributeNS(NS.style, 'num-suffix') ?? ''));
  }
  // Each restart or indented item opens a list of its own, which else counts on.
  const { start: _s, continueNumbering: _c, ...rest } = attrs;
  let next = 0;
  return cuts.map((at, i) => {
    const node: Node = { type: 'orderedList', content: items.slice(at, cuts[i + 1]) };
    const restart = restartAt.find((r) => r.at === at);
    const from = restart?.start ?? (i ? next : start ?? levelStart);
    const own = placed(!i ? attrs : restart ? { ...rest, ...(from !== ownStart ? { start: from } : {}) }
      : { ...rest, start: from, continueNumbering: true }, places[at]);
    next = from + labelledItems({ ...node, attrs: { continueNumbering: true } });
    if (Object.keys(own).length) node.attrs = own;
    return node;
  });
}

// The text style a level formats its label with, its own text properties over it (the
// bullet's font: LibreOffice sets the label in it, probed), as the list's marker format.
function listLevelMarker(levelDef: Element | null, resolver: StyleResolver): { markerFormat?: Partial<MarkerFormat> } {
  const name = levelDef?.getAttributeNS(NS.text, 'style-name') ?? null;
  const own: PropMap = {};
  if (levelDef) collectProps(levelDef, 'text-properties', own);
  if (!name && !Object.keys(own).length) return {};
  const props = layerTextProps(resolver.spanTextProps(name), own);
  // The family as a run reads it, which is what the first portion it is held against has.
  const family = resolver.fontFamilyOf(props);
  const format = markerFormatFromText({ ...textPropsFromOdf(props, resolver), ...(family ? { fontFamily: family } : {}) });
  return format ? { markerFormat: format } : {};
}

// fo:text-align="end" on the level properties: the label is set against the far end of
// its hanging indent (Word's w:lvlJc="right"), so a wide number grows into the margin.
function listLevelRightAligned(levelDef: Element | null): boolean {
  return /^(end|right)$/.test(listLevelAlign(levelDef) ?? '');
}

function listLevelAlign(levelDef: Element | null): string | null {
  for (const props of Array.from(levelDef?.children ?? [])) {
    if (props.namespaceURI !== NS.style || props.localName !== 'list-level-properties') continue;
    return props.getAttributeNS(NS.fo, 'text-align');
  }
  return null;
}

// A list style most of whose levels hang by depth × 0.635cm at twice that margin: files
// saved here up to 0.19 hold the default look so, beside levels with a hang of their own.
function hangsByDepth(levelDef: Element): boolean {
  const levels = Array.from(levelDef.parentElement?.children ?? []);
  const apart = levels.filter((def, i) => {
    const la = def.getElementsByTagNameNS(NS.style, 'list-level-label-alignment')[0];
    const cm = (name: string) => lengthToCm(la?.getAttributeNS(NS.fo, name) ?? null) ?? 0;
    return Math.abs(cm('text-indent') + (i + 1) * LIST_HANGING_CM) >= 0.001 || Math.abs(cm('margin-left') - 2 * (i + 1) * LIST_HANGING_CM) >= 0.001;
  });
  return levels.length > 2 && apart.length < levels.length / 2;
}

// The label's hang (the negated fo:text-indent) and what follows it, where they differ
// from the flat 0.635cm and tab the editor draws.
function listLevelLabel(levelDef: Element | null, depth: number): { hanging?: number; markerSuffix?: 'space' | 'nothing'; carried?: string } {
  const la = levelDef?.getElementsByTagNameNS(NS.style, 'list-level-label-alignment')[0];
  if (!la) return {};
  const out: ReturnType<typeof listLevelLabel> = {};
  const ti = lengthToCm(la.getAttributeNS(NS.fo, 'text-indent'));
  // Exact: a hang a quarter millimetre off the default is the file's own, and LibreOffice draws it.
  const hang = ti == null ? null : -ti;
  if (hang != null && Math.abs(hang - LIST_HANGING_CM) >= 0.001 && !(Math.abs(hang - depth * LIST_HANGING_CM) < 0.001 && hangsByDepth(levelDef!))) out.hanging = Math.round(hang * 100) / 100;
  const follow = la.getAttributeNS(NS.text, 'label-followed-by');
  if (follow === 'space' || follow === 'nothing') out.markerSuffix = follow;
  else {
    // The label's stop where it is not the indent, held the way a DOCX level's is.
    const tab = lengthToCm(la.getAttributeNS(NS.text, 'list-tab-stop-position'));
    const margin = lengthToCm(la.getAttributeNS(NS.fo, 'margin-left')) ?? 0;
    if (tab != null && Math.abs(tab - margin) > 0.01) out.carried = withLevelTab(null, tab);
  }
  if (listLevelAlign(levelDef) === 'center') out.carried = withLevelCentred(out.carried);
  return out;
}

function listLevelAttrs(levelDef: Element | null, depth: number): Record<string, unknown> {
  const { carried, ...label } = listLevelLabel(levelDef, depth);
  return carried ? { ...label, docxLevel: carried } : label;
}

// Level's fo:margin-left (cm) from its <style:list-level-label-alignment> (the
// label-alignment mode odf-kit/LibreOffice use). null when absent.
function listLevelMarginLeftCm(levelDef: Element | null): number | null {
  if (!levelDef) return null;
  for (const props of Array.from(levelDef.children)) {
    if (props.namespaceURI !== NS.style || props.localName !== 'list-level-properties') continue;
    for (const la of Array.from(props.children)) {
      if (la.namespaceURI === NS.style && la.localName === 'list-level-label-alignment') {
        return lengthToCm(la.getAttributeNS(NS.fo, 'margin-left'));
      }
    }
  }
  return null;
}

// The level def's declared font (Word-written .odt puts Wingdings/Symbol here for
// its private-use bullet chars; LibreOffice writes real Unicode chars instead).
// The label's font: the level's own text properties, else the text style it names.
function listLevelFontName(levelDef: Element | null, resolver?: StyleResolver): string | null {
  if (!levelDef) return null;
  for (const props of Array.from(levelDef.children)) {
    if (props.namespaceURI !== NS.style || props.localName !== 'text-properties') continue;
    const own = props.getAttributeNS(NS.style, 'font-name') ?? props.getAttributeNS(NS.fo, 'font-family');
    if (own) return own;
  }
  const label = levelDef.getAttributeNS(NS.text, 'style-name');
  return (label && resolver?.fontFamilyOf(resolver.spanTextProps(label))) || null;
}

// A text:list-level-style-image's picture and its size (fo:width/fo:height in the level's
// properties), or null when the picture is missing or unreadable.
function odfPictureBullet(def: Element, ctx: Ctx): PictureBullet | null {
  const href = def.getAttributeNS(NS.xlink, 'href')?.replace(/^\.\//, '');
  // A metafile keeps its own bytes; one that cannot be drawn shows as a placeholder.
  const drawn = href ? loadImageDataUrl(href, ctx) : null;
  const original = href ? keptPictureOf(ctx.files[href], href, !!drawn) : null;
  const src = drawn || (original && placeholderImage('', 16, 16));
  const props = Array.from(def.children).find((c) => c.localName === 'list-level-properties');
  return src ? pictureBulletAttr({
    src, original, width: lengthToPt(props?.getAttributeNS(NS.fo, 'width')), height: lengthToPt(props?.getAttributeNS(NS.fo, 'height')),
  }) : null;
}

function listLevelDef(listStyle: Element | null, depth: number): Element | null {
  if (!listStyle) return null;
  for (const child of Array.from(listStyle.children)) {
    if (child.namespaceURI !== NS.text) continue;
    if (!child.localName.startsWith('list-level-style-')) continue;
    if (child.getAttributeNS(NS.text, 'level') === String(depth)) return child;
  }
  return null;
}

// ---- tables ------------------------------------------------------------------------

// ODF border ("0.5pt solid #000000" / "none" / absent) → the canonical '<W>pt <line>
// #RRGGBB', 'none', or null; dash variants read as dashed, other styles as solid.
// treatDefaultAsNull folds the 0.5pt-black solid default to null (cells inherit the table's).
export function borderAttrFromOdf(raw: string | null | undefined, treatDefaultAsNull = true): string | null {
  if (!raw || raw === 'none' || raw === 'hidden') return 'none';
  let widthPt: number | null = null;
  let color: string | null = null;
  let styleTok: string | null = null;
  for (const part of raw.trim().split(/\s+/)) {
    if (/^-?[\d.]+\s*(pt|cm|mm|in|px|pc)?$/.test(part)) widthPt = lengthToPt(part);
    else if (part.startsWith('#')) color = normalizeColor(part) ?? null;
    else styleTok = part;
  }
  if (styleTok === 'none' || styleTok === 'hidden') return 'none';
  if (widthPt != null && widthPt <= 0) return 'none';
  const w = Math.round((widthPt ?? 0.5) * 100) / 100;
  const c = (color ?? '#000000').toUpperCase();
  const line = borderLineOf(styleTok);
  if (treatDefaultAsNull && Math.abs(w - 0.5) < 0.11 && c === '#000000' && line === 'solid') return null;
  return borderValue(w, c, line);
}

// A cell's number format: its style points at a data style, whose shape is
// all we keep — its family, the decimals and the grouping. A foreign document's own
// currency symbol and date order give way to the ones the document's language spells.
function cellNumberFormat(cellEl: Element, ctx: Ctx): CellFormat | null {
  const dataName = ctx.resolver.cellDataStyle(cellEl.getAttributeNS(NS.table, 'style-name'));
  const styleEl = ctx.resolver.numberStyle(dataName);
  const kind = FORMAT_KINDS[styleEl?.localName ?? ''];
  if (!styleEl || !kind) return null;
  const num = styleEl.getElementsByTagNameNS(NS.number, 'number')[0];
  // LibreOffice's General is a number style naming no decimals.
  if (kind === 'number' && !num?.hasAttributeNS(NS.number, 'decimal-places')) return null;
  return cellFormatFromSpec({
    decimals: parseInt(num?.getAttributeNS(NS.number, 'decimal-places') ?? '0', 10) || 0,
    grouping: num?.getAttributeNS(NS.number, 'grouping') === 'true',
    kind,
  });
}

const FORMAT_KINDS: Record<string, FormatKind | undefined> = {
  'number-style': 'number', 'percentage-style': 'percent',
  'currency-style': 'currency', 'date-style': 'date',
};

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

// Naming another master opens a section; naming the current one again does only where
// that restarts something — its first page hands over, or it demands a side (probed:
// every chapter reopening LibreOffice's Chapter Intro opens headless on a right page).
// Whether a list paragraph is the first block of a list standing in the body: there it
// can open a section with its list (utils/sectionOpener.ts), anywhere else it cannot.
function leadsBodyList(el: Element): boolean {
  let n: Element = el;
  for (let up = n.parentElement; up; n = up, up = n.parentElement) {
    if (up.localName === 'text' || up.localName === 'section') return n.localName === 'list';
    if ((up.localName !== 'list' && up.localName !== 'list-item') || up.firstElementChild !== n) return false;
  }
  return false;
}

// The direction of a section on this master page: of the pages after its first, where the
// master hands over to one for them.
function sectionRtlOf(master: string, resolver: StyleResolver): boolean {
  return resolver.pageGeometry(resolver.masterPageHF(master).restPage ?? master)?.rtl ?? false;
}

function opensMaster(master: string, ctx: Ctx): boolean {
  const current = ctx.masterPages[ctx.masterPages.length - 1] ?? ctx.leadingMaster;
  if (master !== current) return true;
  return ctx.bodyBlocks > 0 && (!!ctx.resolver.masterPageHF(master).restPage || !!ctx.resolver.pageStartSide(master));
}

// A block whose style names a master page opens a section, exactly as a paragraph style
// does (convertParaLike): ODF's only per-section header/footer, and naming one is a page
// break. Mutates ctx, so it runs before the block is converted against the new width.
function sectionFlowAttrs(el: Element, master: string | null, breakBefore: boolean, ctx: Ctx): Record<string, unknown> | null {
  const attrs: Record<string, unknown> = {};
  if (breakBefore && ctx.bodyBlocks) attrs.breakBefore = 'page';
  if (master && opensMaster(master, ctx)) {
    openSection(el, master, null, ctx);
    attrs.sectionBreak = true;
  }
  if (master && ctx.bodyBlocks) attrs.breakBefore = 'page';
  ctx.bodyBlocks++;
  return Object.keys(attrs).length ? attrs : null;
}

// A table carries both on its own style, which is where LibreOffice writes them.
function tableSectionFlow(el: Element, ctx: Ctx): Record<string, unknown> | null {
  const styleName = el.getAttributeNS(NS.table, 'style-name');
  return sectionFlowAttrs(el, ctx.resolver.masterPageOf(styleName, 'table'),
    ctx.resolver.tableProps(styleName)['fo:break-before'] === 'page', ctx);
}

function indexStyleName(el: Element): string | null {
  const body = el.getElementsByTagNameNS(NS.text, 'index-body')[0];
  return body?.getElementsByTagNameNS(NS.text, 'p')[0]?.getAttributeNS(NS.text, 'style-name') ?? null;
}

// An index carries both on its first body paragraph — its title where it has one.
function indexSectionFlow(el: Element, ctx: Ctx): Record<string, unknown> | null {
  const styleName = indexStyleName(el);
  return sectionFlowAttrs(el, ctx.resolver.masterPageOf(styleName),
    ctx.resolver.paraProps(styleName)['fo:break-before'] === 'page', ctx);
}

function convertTable(el: Element, ctx: Ctx): Node | null {
  const outer = ctx.cellLists;
  ctx.cellLists = new Map();
  try { return buildTable(el, ctx); } finally { ctx.cellLists = outer; }
}

function buildTable(el: Element, ctx: Ctx): Node | null {
  const weights = columnWeights(el, ctx.resolver);

  // The named table style behind the automatic one, hoisted: a registry style's regions
  // are re-derived per cell from name + look + grid position, as the editor paints them.
  const named = ctx.resolver.namedAncestor(el.getAttributeNS(NS.table, 'style-name'), 'table');
  const styleName = named ? displayStyleName(named) : null;
  const look = odfTableLook(el);
  const regStyle = styleName ? builtinTableStyles()[styleName] : undefined;
  const regLook = parseTableLook(look);

  // Header rows are plain rows here; their repeat is the table's `repeatHeader`.
  const rowEls: Element[] = [];
  const collect = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (child.namespaceURI !== NS.table) continue;
      if (child.localName === 'table-row') rowEls.push(child);
      else if (['table-header-rows', 'table-rows', 'table-row-group'].includes(child.localName)) collect(child);
    }
  };
  collect(el);
  // Grid extent up front — resolveTableCell needs the totals (lastRow, banding).
  const gridRows = rowEls.length;
  let gridCols = weights?.length ?? 0;
  if (!gridCols && rowEls[0]) {
    for (const c of Array.from(rowEls[0].children)) {
      if (c.namespaceURI !== NS.table) continue;
      const rep = Math.min(256, parseInt(c.getAttributeNS(NS.table, 'number-columns-repeated') ?? '1', 10) || 1);
      if (c.localName === 'covered-table-cell') gridCols += rep;
      else if (c.localName === 'table-cell') {
        gridCols += rep * cellSpan(c.getAttributeNS(NS.table, 'number-columns-spanned'));
      }
    }
  }

  // The table's own mode, else that of the table or page around it. ODF's sides are the
  // drawn ones; a cell's left faces the column before it, so a right-to-left table swaps.
  const mode = ctx.resolver.tableProps(el.getAttributeNS(NS.table, 'style-name'))['style:writing-mode'];
  const rtl = mode === 'rl-tb' ? true : mode === 'lr-tb' ? false : ctx.tableRtl ?? ctx.resolver.sectionRtl ?? ctx.pageRtl;
  const margins = tableMargins(el, ctx);
  const tableCm = ctx.contentWidthCm - (margins?.marginLeft ?? 0) - (margins?.marginRight ?? 0);
  const rows: Node[] = [];
  // Source-row bookkeeping: a row of only covered cells is dropped (the editor cannot
  // hold a cell-less row), so every span reaching over it must shrink by one.
  const placed: { attrs: Record<string, unknown>; row: number; span: number }[] = [];
  const dropped: number[] = [];
  let srcRow = 0;
  let cellPad: CellPadding | null | undefined;
  const tableBg = ctx.resolver.cellBackgroundColor(el.getAttributeNS(NS.table, 'style-name'), 'table');
  const addRow = (rowEl: Element) => {
    const rowIdx = srcRow++;
    const rowBg = ctx.resolver.cellBackgroundColor(rowEl.getAttributeNS(NS.table, 'style-name'), 'table-row');
    const cells: Node[] = [];
    let colIndex = 0;
    for (const cellEl of Array.from(rowEl.children)) {
      if (cellEl.namespaceURI !== NS.table) continue;
      const repeated = Math.min(256, parseInt(cellEl.getAttributeNS(NS.table, 'number-columns-repeated') ?? '1', 10) || 1);
      if (cellEl.localName === 'covered-table-cell') {
        colIndex += repeated; // grid slots owned by a span elsewhere
        continue;
      }
      if (cellEl.localName !== 'table-cell') continue;

      const colspan = cellSpan(cellEl.getAttributeNS(NS.table, 'number-columns-spanned'));
      const rowspan = cellSpan(cellEl.getAttributeNS(NS.table, 'number-rows-spanned'));
      const cellStyleName = cellEl.getAttributeNS(NS.table, 'style-name');
      // ODF has no table-level cell margin: it sits on each cell's style, and fo:padding
      // defaults to 0, so a side nobody declares really is zero — left open, the cell
      // would take Word's implicit 0.19cm instead (probed).
      const drawnPad = ctx.resolver.cellPadding(cellStyleName).map((v) => v ?? 0);
      const padSides = rtl ? [drawnPad[0], drawnPad[3], drawnPad[2], drawnPad[1]] : drawnPad;
      if (cellPad === undefined) cellPad = cellPaddingAttr(padSides);
      const ownPad = cellPaddingAttr(padSides, cellPad ?? DEFAULT_CELL_PADDING);
      const verticalAlign = ctx.resolver.cellVerticalAlign(cellStyleName);
      // A transparent cell shows its row's background, a transparent row the table's (probed).
      const rawBg = ctx.resolver.cellBackgroundColor(cellStyleName) ?? rowBg ?? tableBg;
      const backgroundColor = normalizeColor(rawBg) ?? null;
      // Per-side borders; an undeclared side means no border in ODF → 'none'.
      // Only null (= the editor's 0.5pt-black default) is left off the attrs.
      const rawBorders = ctx.resolver.cellBorders(cellStyleName);
      const borders: Record<string, string> = {};
      for (const [attr, side] of [
        ['borderTop', 'top'], ['borderRight', 'right'], ['borderBottom', 'bottom'], ['borderLeft', 'left'],
      ] as const) {
        const v = borderAttrFromOdf(rawBorders[rtl && side === 'left' ? 'right' : rtl && side === 'right' ? 'left' : side]);
        if (v !== null) borders[attr] = v;
      }
      // Diagonal lines: absent or none is no line, as the attrs' default is.
      const diagonals = ctx.resolver.cellDiagonals(cellStyleName);
      for (const [attr, raw] of [['diagonalDown', diagonals.tlbr], ['diagonalUp', diagonals.bltr]] as const) {
        const v = borderAttrFromOdf(raw, false);
        if (v && v !== 'none') borders[attr] = v;
      }
      // Header-shaded cells and a bold region render bold by default (CSS); convert their
      // runs like headings, so a baked-bold run needs no mark and only a normal run gets one.
      const paint = regStyle ? resolveTableCell(regStyle, {
        row: rowIdx, col: colIndex, rowSpan: rowspan, colSpan: colspan,
        rows: gridRows, cols: gridCols,
      }, regLook) : null;
      const share = weights ? weights.slice(colIndex, colIndex + colspan).reduce((a, b) => a + b, 0)
        / weights.reduce((a, b) => a + b, 0) : colspan / Math.max(1, gridCols);
      const outerCellCm = ctx.cellWidthCm;
      const outerRtl = ctx.tableRtl;
      const outerShade = ctx.shadeBold;
      ctx.cellWidthCm = tableCm * share - padSides[1] - padSides[3];
      ctx.tableRtl = rtl;
      ctx.shadeBold = backgroundColor === HEADER_SHADE && paint?.text.bold !== true;
      let blocks: Node[];
      try {
        blocks = convertBlocks(Array.from(cellEl.children), ctx, 'cell', paint?.text.bold === true);
      } finally { ctx.cellWidthCm = outerCellCm; ctx.tableRtl = outerRtl; ctx.shadeBold = outerShade; }
      if (paint?.text.color) unbakeRegionColor(blocks, paint.text.color);
      // LibreOffice writes the formula in its own language behind an `ooow:` prefix;
      // the cached result is the cell's text and needs nothing here. Its range for ABOVE
      // stands beside the word itself.
      const rawFormula = cellEl.getAttributeNS(NS.table, 'formula');
      const formula = rawFormula ? cellEl.getAttributeNS(EDENTEXT_NS, 'formula') || fromWriterFormula(rawFormula, writerSigns(ctx.resolver.documentLanguage().main ?? 'en')) : '';
      // The number format is on the cell's style, as a reference to a data style; a plain
      // cell has one where it holds a value or, waiting for one, nothing
      // (a recorded row's empty cell holds a joiner).
      const valueType = cellEl.getAttributeNS(NS.office, 'value-type');
      const cellFormat = formula || (valueType ? valueType !== 'string' : /^[\s\u200d]*$/.test(cellEl.textContent ?? '')) ? cellNumberFormat(cellEl, ctx) : null;
      for (let r = 0; r < repeated; r++) {
        const attrs: Record<string, unknown> = { colspan, rowspan, ...borders };
        if (paint?.regions.length) attrs.region = paint.regions.join(' ');
        if (rowspan > 1) placed.push({ attrs, row: rowIdx, span: rowspan });
        if (formula) attrs.formula = formula;
        if (cellFormat) attrs.cellFormat = cellFormat;
        if (ownPad) attrs.cellPadding = ownPad;
        if (backgroundColor) attrs.backgroundColor = backgroundColor;
        if (verticalAlign) attrs.verticalAlign = verticalAlign;
        const textFlow = ctx.resolver.cellTextFlow(cellStyleName);
        if (textFlow) attrs.textFlow = textFlow;
        Object.assign(attrs, ctx.resolver.cellOptions(cellStyleName));
        if (weights) attrs.colwidth = weights.slice(colIndex, colIndex + colspan);
        const content = blocks.length ? structuredClone(blocks) : [{ type: 'paragraph' }];
        const own = cellEl.getAttributeNS(EDENTEXT_NS, 'line-change');
        const inText = own || ctx.resolver.recordedLine('table-cell', cellStyleName) ? lineChange(content) : undefined;
        const revMark = own ? ownLine(own, inText) : inText;
        if (revMark) attrs.revMark = revMark;
        const revFormat = ownFormat(cellEl.getAttributeNS(EDENTEXT_NS, 'format-change'), ['tableCell', 'tableHeader']);
        if (revFormat) attrs.revFormat = revFormat;
        cells.push({ type: 'tableCell', attrs, content });
        colIndex += colspan;
      }
    }
    if (cells.length === 0) { dropped.push(rowIdx); return; }

    const row: Node = { type: 'tableRow', content: cells };
    const height = ctx.resolver.rowHeightCm(rowEl.getAttributeNS(NS.table, 'style-name'));
    if (height && height.cm > 0) {
      // A native row's height holds what the editor draws around it (tableRow.ts): an exact
      // row its bottom margin, a minimum row both margins and its top border (probed).
      let cm = height.cm;
      if (!ctx.rowHeightInclBorder) {
        const pads = cells.map((c) => parseCellPadding(c.attrs?.cellPadding) ?? cellPad ?? DEFAULT_CELL_PADDING);
        const bottom = Math.max(...pads.map((p) => p[2]));
        const top = Math.max(...pads.map((p) => p[0]));
        const border = Math.max(...cells.map((c) => {
          const b = parseBorderAttr(c.attrs?.borderTop as string | null);
          return b === 'none' ? 0 : b ? b.widthPt : DEFAULT_BORDER_WIDTH_PT;
        })) * 2.54 / 72;
        cm = Math.max(0.01, cm - bottom - (height.exact ? 0 : top + border));
      }
      row.attrs = { rowHeight: Math.round(cm * PX_PER_CM * 100) / 100, ...(height.exact ? { fixedHeight: true } : {}) };
    }
    if (ctx.resolver.rowKeepTogether(rowEl.getAttributeNS(NS.table, 'style-name'))) row.attrs = { ...row.attrs, cantSplit: true };
    const revMark = ctx.resolver.recordedLine('table-row', rowEl.getAttributeNS(NS.table, 'style-name')) ? lineChange(cells) : undefined;
    if (revMark) row.attrs = { ...row.attrs, revMark };
    const revFormat = ownFormat(rowEl.getAttributeNS(EDENTEXT_NS, 'format-change'), ['tableRow']);
    if (revFormat) row.attrs = { ...row.attrs, revFormat };
    rows.push(row);
  };

  for (const rowEl of rowEls) addRow(rowEl);

  if (rows.length === 0) return null;
  if (dropped.length) for (const p of placed) {
    const cut = dropped.filter((d) => d > p.row && d < p.row + p.span).length;
    if (cut) p.attrs.rowspan = p.span - cut;
  }
  const attrs: Record<string, unknown> = { ...(margins ?? {}), ...tableSpacing(el, ctx) };
  const revFormat = ownFormat(el.getAttributeNS(EDENTEXT_NS, 'format-change'), ['table']);
  if (revFormat) attrs.revFormat = revFormat;
  if (cellPad) attrs.cellPadding = cellPad;
  if (rtl !== ctx.pageRtl) attrs.dir = rtl ? 'rtl' : 'ltr';
  // The default is to allow a break, so only the explicit "no" is worth an attr.
  const tableProps = ctx.resolver.tableProps(el.getAttributeNS(NS.table, 'style-name'));
  if (tableProps['style:may-break-between-rows'] === 'false') attrs.keepRows = true;
  if (tableProps['fo:keep-with-next'] === 'always') attrs.keepNext = true;
  for (const [name, attr] of [['title', 'altTitle'], ['desc', 'altText']]) {
    const v = Array.from(el.children).find((c) => c.namespaceURI === NS.table && c.localName === name)?.textContent;
    if (v) attrs[attr] = v;
  }
  const autofit = el.getAttributeNS(EDENTEXT_NS, 'autofit');
  if (autofit === 'content' || autofit === 'window') attrs.autofit = autofit;
  // <table:table-header-rows> is what makes both word processors repeat its rows on every
  // page the table continues on.
  const headerRows = Array.from(el.children).find(c => c.namespaceURI === NS.table && c.localName === 'table-header-rows');
  if (headerRows) {
    attrs.repeatHeader = headerRowAttr(Array.from(headerRows.children).filter(r => r.namespaceURI === NS.table && r.localName === 'table-row').length) ?? true;
  }
  if (styleName) {
    attrs.tableStyle = styleName;
    // Which conditional areas the table opts into (ODF's table template attributes).
    // Absent ⇒ leave the attr null, so parseTableLook falls back to the default.
    // '' is a declared all-off look — dropping it would revert to the default look.
    if (look != null) attrs.tableLook = look;
  }
  return Object.keys(attrs).length ? { type: 'table', attrs, content: rows } : { type: 'table', content: rows };
}

// The six table:use-*-styles attributes → the editor's space-separated tableLook attr.
// null when the file declares none (a foreign producer), so the default look applies.
function odfTableLook(el: Element): string | null {
  const on: TableRegion[] = [];
  let declared = false;
  for (const [region, attr] of Object.entries(ODF_LOOK_ATTRS) as [TableRegion, string][]) {
    // ODF_LOOK_ATTRS holds the qualified names the exporter writes; getAttributeNS
    // wants the local one.
    const v = el.getAttributeNS(NS.table, attr.replace('table:', ''));
    if (v == null) continue;
    declared = true;
    if (v === 'true') on.push(region);
  }
  return declared ? tableLookAttr(Object.fromEntries(
    TABLE_REGIONS.map(r => [r, on.includes(r)]),
  ) as TableLook) : null;
}

// A table narrower than the text width → the editor's marginLeft/marginRight attrs.
// LibreOffice states the width plus one margin (per table:align), the other follows.
function tableMargins(el: Element, ctx: Ctx): { marginLeft?: number; marginRight?: number; align?: string } | null {
  const props = ctx.resolver.tableProps(el.getAttributeNS(NS.table, 'style-name'));
  const content = ctx.contentWidthCm;
  const rel = parseFloat(props['style:rel-width'] ?? '');
  const width = lengthToCm(props['style:width'])
    ?? (Number.isFinite(rel) && rel > 0 ? (Math.min(rel, 100) / 100) * content : null);

  let left = lengthToCm(props['fo:margin-left']);
  let right = lengthToCm(props['fo:margin-right']);
  const align = props['table:align'];
  // "margins" is ODF for a table filling the space between its own: the side it does
  // not declare is 0, and style:width is the width the producer's page had, not one to
  // measure a margin against.
  if (align === 'margins') { left ??= 0; right ??= 0; }
  if (left == null && width != null) {
    left = align === 'center' ? (content - width) / 2 : align === 'right' ? content - width : 0;
  }
  left = left ?? 0; // negative is real: a table may hang into the page margin
  if (right == null) right = width != null ? content - left - width : 0;

  // Rounding noise from the producer, or a table that would be left with no room.
  if (Math.abs(left) < 0.05 && Math.abs(right) < 0.05) return null;
  if (left + right > content - 1) return null;
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const l = round2(left), r = round2(right);
  // A zero side is the attr's default (null); rounding may also leave a -0 behind.
  return { ...(Math.abs(l) >= 0.005 ? { marginLeft: l } : {}), ...(Math.abs(r) >= 0.005 ? { marginRight: r } : {}),
    ...(align === 'center' || align === 'right' ? { align } : {}) };
}

// The space a table's own style puts above and below it (fo:margin-top/-bottom on
// the table, which LibreOffice honours like a paragraph's).
function tableSpacing(el: Element, ctx: Ctx): { marginTop?: number; marginBottom?: number } {
  const props = ctx.resolver.tableProps(el.getAttributeNS(NS.table, 'style-name'));
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const out: { marginTop?: number; marginBottom?: number } = {};
  const top = lengthToCm(props['fo:margin-top']);
  const bottom = lengthToCm(props['fo:margin-bottom']);
  if (top && top > 0) out.marginTop = round3(top);
  if (bottom && bottom > 0) out.marginBottom = round3(bottom);
  return out;
}

// Per-column proportional weights for the colwidth cell attr (tableView.ts uses
// ratios only). Prefers LibreOffice's relative widths (rel-column-width) and
// falls back to absolute cm. null when the document declares no usable widths.
function columnWeights(tableEl: Element, resolver: StyleResolver): number[] | null {
  const rel: (number | null)[] = [];
  const cm: (number | null)[] = [];
  const scan = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (child.namespaceURI !== NS.table) continue;
      if (child.localName === 'table-column') {
        const repeated = Math.min(256, parseInt(child.getAttributeNS(NS.table, 'number-columns-repeated') ?? '1', 10) || 1);
        const styleName = child.getAttributeNS(NS.table, 'style-name');
        for (let i = 0; i < repeated; i++) {
          rel.push(resolver.columnRelWidth(styleName));
          cm.push(resolver.columnWidthCm(styleName));
        }
      } else if (['table-columns', 'table-header-columns', 'table-column-group'].includes(child.localName)) {
        scan(child);
      }
    }
  };
  scan(tableEl);

  // cm values get ×100 so both forms land in comparable integer territory.
  const widths = rel.some(w => w != null) ? rel : cm.map(w => (w != null ? w * 100 : null));
  if (widths.length === 0 || widths.every(w => w == null)) return null;
  const present = widths.filter((w): w is number => w != null);
  const avg = present.reduce((a, b) => a + b, 0) / present.length;
  return widths.map(w => Math.max(1, Math.round(w ?? avg)));
}

// The number a list's first item shows: its own start, else its named style's.
const shownStart = (list: Node, starts: Map<string, number>) =>
  listStart(list.attrs?.start, starts.get(list.attrs?.listStyleName as string) ?? 1);

// ODF keeps no table in a list item, yet some files carry one: the list is cut around it
// as the editor's own insert cuts it (splitListAt). What follows counts on — the outer
// list by its attr, a deeper level through the item without a label it opens with.
function liftListTables(list: Node, outer: boolean, starts: Map<string, number>): Node[] {
  const isList = (n: Node) => n.type === 'bulletList' || n.type === 'orderedList';
  if (!JSON.stringify(list).includes('"type":"table"')) return [list];
  const out: Node[] = [];
  let part: Node = { ...list, content: [] };
  let end = shownStart(list, starts) - 1;
  const cut = (table: Node, it: Node, item: Node[]) => {
    if (item.length) part.content!.push({ ...it, content: item.splice(0) });
    if (part.content!.length) {
      out.push(part);
      end = shownStart(part, starts) + labelledItems(part) - 1;
    }
    out.push(table);
    const { start: _s, ...attrs } = list.attrs ?? {};
    part = { ...list, attrs: list.type === 'orderedList' && outer ? { ...attrs, start: end + 1, continueNumbering: true } : attrs, content: [] };
  };
  for (const it of list.content ?? []) {
    const item: Node[] = [];
    for (const b of it.content ?? []) {
      if (b.type === 'table') cut(b, it, item);
      else if (isList(b)) for (const p of liftListTables(b, false, starts)) { if (p.type === 'table') cut(p, it, item); else item.push(p); }
      else item.push(b);
    }
    if (item.length) part.content!.push({ ...it, content: item });
  }
  if (part.content!.length) out.push(part);
  return out;
}

// The editor continues the ordered list before it in the same parent; the file may name
// another, so the flag stays only where counting on from that one gives the same start.
// The first list of a cell continues one of its look in a cell before (cellListsBefore);
// the numbering they make is told apart from others of that look by its file's name for it.
function keepContinuation(out: Node[], list: Node, ctx: Ctx, el: Element): Node {
  const starts = ctx.styleStarts;
  if (list.type !== 'orderedList') return list;
  const named = el.getAttributeNS(NS.text, 'continue-list'), id = el.getAttribute('xml:id'), styleName = el.getAttributeNS(NS.text, 'style-name') ?? '';
  const look = numberingLook(list.attrs), before = ctx.cellLists?.get(look + (named ? `#${named}` : styleName));
  // A cell is copied as it is done, so a list knows from the start what may count on from it.
  const own = (numbering: unknown) => { if (ctx.cellLists) list.attrs = { ...list.attrs, numberingId: numbering }; };
  own(id ?? styleName);
  ctx.cellLists?.set(look + styleName, list);
  if (id) ctx.cellLists?.set(`${look}#${id}`, list);
  if (!list.attrs?.continueNumbering) return list;
  const prev = out.findLast((n) => n.type === 'orderedList') ?? before;
  const end = prev ? shownStart(prev, starts) + labelledItems(prev) - 1 : 0;
  if (end + 1 !== list.attrs.start) delete list.attrs.continueNumbering;
  else own(prev?.attrs?.numberingId);
  return list;
}

// A form control's attrs from <loext:content-control>, null for a kind the editor has
// no control for (rich text, picture), which is read through as text.
function odfControl(e: Element): Record<string, unknown> | null {
  const a = (name: string) => e.getAttributeNS(NS.loext, name) ?? '';
  const on = (name: string) => a(name) === 'true';
  const kind = on('checkbox') ? 'checkbox' : on('combobox') ? 'combobox' : on('dropdown') ? 'dropdown'
    : on('date') ? 'date' : on('plain-text') ? 'text' : null;
  if (!kind || Array.from(e.getElementsByTagName('*')).some((c) => c.namespaceURI === NS.draw || c.localName === 'note')) return null;
  const items: { display: string; value: string }[] = [];
  let shown = '';
  for (const c of Array.from(e.childNodes)) {
    if (c.nodeType === 1 && (c as Element).localName === 'list-item') {
      const li = c as Element;
      const display = li.getAttributeNS(NS.loext, 'display-text') ?? '';
      const value = li.getAttributeNS(NS.loext, 'value') ?? '';
      items.push({ display: display || value, value: value || display });
    } else if (c.nodeType === 1 && (c as Element).localName === 's') {
      shown += ' '.repeat(boundedInt((c as Element).getAttributeNS(NS.text, 'c'), 1, IMPORT_LIMITS.textRunChars) ?? 1);
    } else {
      shown += c.textContent ?? '';
    }
  }
  const attrs: Record<string, unknown> = { kind, alias: a('alias'), tag: a('tag') };
  if (kind === 'checkbox') {
    attrs.checked = on('checked');
    attrs.checkedChar = a('checked-state') || '☒';
    attrs.uncheckedChar = a('unchecked-state') || '☐';
    return attrs;
  }
  Object.assign(attrs, on('showing-place-holder') ? { placeholder: shown } : { text: shown, placeholder: e.getAttributeNS(NS.edentext, 'placeholder') ?? '' });
  if (items.length) attrs.items = items;
  if (kind === 'date') {
    attrs.date = /^\d{4}-\d{2}-\d{2}/.exec(a('current-date'))?.[0] ?? '';
    attrs.dateFormat = a('date-format');
    attrs.dateLang = a('date-rfc-language-tag');
  }
  return attrs;
}

// A legacy form field's attrs from LibreOffice's fieldmark (FORMCHECKBOX, FORMDROPDOWN,
// FORMTEXT) and its params; null for any other fieldmark, whose text is read through.
function fieldmarkControl(e: Element): Record<string, unknown> | null {
  const type = /\.FORM(CHECKBOX|DROPDOWN|TEXT)$/.exec(e.getAttributeNS(NS.field, 'type') ?? '')?.[1];
  if (!type) return null;
  const params = Array.from(e.children).filter((c) => c.localName === 'param')
    .map((c) => [c.getAttributeNS(NS.field, 'name') ?? '', c.getAttributeNS(NS.field, 'value') ?? ''] as const);
  const param = (name: string) => params.find(([n]) => n === name)?.[1] ?? '';
  const attrs: Record<string, unknown> = { legacy: true, tag: e.getAttributeNS(NS.text, 'name') ?? '', alias: param('Hint') };
  if (param('Help')) attrs.legacyProps = { help: param('Help') };
  if (type === 'CHECKBOX') return { ...attrs, kind: 'checkbox', checked: param('Checkbox_Checked') === 'true' };
  if (type === 'DROPDOWN') {
    const entries = params.filter(([n]) => n === 'Dropdown_ListEntry').map(([, v]) => v);
    const at = Number(param('Dropdown_Selected')) || 0;
    return { ...attrs, kind: 'dropdown', items: entries.map((v) => ({ display: v, value: v })), text: entries[at] ?? entries[0] ?? '' };
  }
  return { ...attrs, kind: 'text', placeholder: param('Content') };
}

// The run props of a control or a ruby base: LibreOffice puts the span inside it, so its
// first span's style layers over the props around it.
function childSpanProps(e: Element, props: PropMap, ctx: Ctx): PropMap {
  const span = Array.from(e.children).find((c) => c.namespaceURI === NS.text && c.localName === 'span');
  const style = span?.getAttributeNS(NS.text, 'style-name');
  return style ? layerTextProps(props, ctx.resolver.spanTextProps(style)) : props;
}
