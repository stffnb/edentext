// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { controlPartEntry } from '../utils/docxControlParts';
import { docKey, docStore } from './docScope';
import { carriedPageEntry, carriedThemeEntry, isThemeEntry } from '../utils/docxTheme';
import { carriedTableBase, carriedTableStyle } from '../utils/docxTableStyles';
import { carriedXml, NUMBER_FORMATS, parseCarried, readCarried, type Carried, type CarryRule, type CarryRules } from '../utils/docxCarry';

// The settings.xml options of a DOCX the editor does not model, carried through to the next
// DOCX save so the document lays out in Word as it did; ODT has no place for them. An entry
// is a w:compat switch that is on ('spaceForUL'), a w:compatSetting ('compatSetting:name=val',
// compatibilityMode among them: Word keeps a file's mode on saving) or one of
// DOCX_CARRIED_SETTINGS ('hyphenationZone=425'; one of several attributes holds them in
// DOCX_CARRIED_ATTRS' order, joined by '|': 'themeFontLang=de-DE|zh-CN|'), or an element of
// DOCX_CARRIED_XML as XML ('<w:documentType w:val="letter"/>'), or a font table entry
// (DOCX_CARRIED_FONT, '<w:font w:name="Arial"><w:pitch w:val="variable"/></w:font>'), or the document's theme
// part ('<a:theme …>') and what of the page is linked to it (utils/docxTheme.ts, '<w:themeLink …/>'),
// or one of its table styles (utils/docxTableStyles.ts).

/** CT_Compat's on/off children in the schema's order, which a writer must keep. */
export const DOCX_COMPAT_ORDER = [
  'useSingleBorderforContiguousCells', 'wpJustification', 'noTabHangInd', 'noLeading', 'spaceForUL',
  'noColumnBalance', 'balanceSingleByteDoubleByteWidth', 'noExtraLineSpacing', 'doNotLeaveBackslashAlone',
  'ulTrailSpace', 'doNotExpandShiftReturn', 'spacingInWholePoints', 'lineWrapLikeWord6',
  'printBodyTextBeforeHeader', 'printColBlack', 'wpSpaceWidth', 'showBreaksInFrames', 'subFontBySize',
  'suppressBottomSpacing', 'suppressTopSpacing', 'suppressSpacingAtTopOfPage', 'suppressTopSpacingWP',
  'suppressSpBfAfterPgBrk', 'swapBordersFacingPages', 'convMailMergeEsc', 'truncateFontHeightsLikeWP6',
  'mwSmallCaps', 'usePrinterMetrics', 'doNotSuppressParagraphBorders', 'wrapTrailSpaces',
  'footnoteLayoutLikeWW8', 'shapeLayoutLikeWW8', 'alignTablesRowByRow', 'forgetLastTabAlignment',
  'adjustLineHeightInTable', 'autoSpaceLikeWord95', 'noSpaceRaiseLower', 'doNotUseHTMLParagraphAutoSpacing',
  'layoutRawTableWidth', 'layoutTableRowsApart', 'useWord97LineBreakRules', 'doNotBreakWrappedTables',
  'doNotSnapToGridInCell', 'selectFldWithFirstOrLastChar', 'applyBreakingRules', 'doNotWrapTextWithPunct',
  'doNotUseEastAsianBreakRules', 'useWord2002TableStyleRules', 'growAutofit', 'useFELayout',
  'useNormalStyleForList', 'doNotUseIndentAsNumberingTabStop', 'useAltKinsokuLineBreakRules',
  'allowSpaceOfSameStyleInTable', 'doNotSuppressIndentation', 'doNotAutofitConstrainedTables',
  'autofitToFirstFixedWidthCell', 'underlineTabInNumList', 'displayHangulFixedWidth', 'splitPgBreakAndParaMark',
  'doNotVertAlignCellWithSp', 'doNotBreakConstrainedForcedTable', 'doNotVertAlignInTxbx', 'useAnsiKerningPairs',
  'cachedColBalance',
] as const;

/** The editor's own: read into layout fields and written from them, never carried. */
export const DOCX_COMPAT_MODELLED = new Set(['balanceSingleByteDoubleByteWidth', 'doNotExpandShiftReturn', 'suppressSpBfAfterPgBrk']);

/** w:settings children with a single w:val that only steer the other program: the editor
 *  neither reads nor writes them (hyphenation itself is its own setting, the zone is not).
 *  The border's w:bordersDoNotSurround* are carried only where the page has no border. */
export const DOCX_CARRIED_SETTINGS = ['consecutiveHyphenLimit', 'hyphenationZone', 'doNotHyphenateCaps',
  'characterSpacingControl', 'noPunctuationKerning', 'printTwoOnOne', 'bookFoldPrinting', 'bookFoldRevPrinting',
  'bookFoldPrintingSheets', 'decimalSymbol', 'listSeparator', 'bordersDoNotSurroundHeader', 'bordersDoNotSurroundFooter',
  'defaultTableStyle', 'themeFontLang'];

const ON: CarryRule = { toggle: 'on' };
const NUM: CarryRule = { attrs: 'val*:uint' };
const LENGTH: CarryRule = { attrs: 'val*:twips' };
const KINSOKU: CarryRule = { attrs: 'lang*:lang val*:text' };
const THEME_COLOR = 'dark1|light1|dark2|light2|accent1|accent2|accent3|accent4|accent5|accent6|hyperlink|followedHyperlink';
const THEME_MAP = {
  bg1: 'light1', t1: 'dark1', bg2: 'light2', t2: 'dark2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4',
  accent5: 'accent5', accent6: 'accent6', hyperlink: 'hyperlink', followedHyperlink: 'followedHyperlink',
};
const M_TWIPS = (dflt?: string): CarryRule => ({ attrs: 'val*:twips', ...(dflt ? { same: { val: dflt } } : {}) });

/** Further w:settings children nobody here draws, in CT_Settings' order. Left out for good:
 *  what names a file or an address (templates, mail merge, schemas, XSLT), linkStyles, which
 *  would restyle the file from a template, and the view's own state. */
export const DOCX_CARRIED_XML: CarryRules = {
  writeProtection: { attrs: 'recommended:bool algorithmName:text hashValue:base64 saltValue:base64 spinCount:uint cryptProviderType:rsaAES|rsaFull|custom '
    + 'cryptAlgorithmClass:hash|custom cryptAlgorithmType:typeAny|custom cryptAlgorithmSid:uint cryptSpinCount:uint cryptProvider:text algIdExt:hex8 '
    + 'cryptProviderTypeExt:hex8 hash:base64 salt:base64' },
  removePersonalInformation: ON, removeDateAndTime: ON, doNotDisplayPageBoundaries: ON, printPostScriptOverText: ON,
  printFractionalCharacterWidth: ON, printFormsData: ON, embedTrueTypeFonts: ON, embedSystemFonts: ON, saveSubsetFonts: ON, saveFormsData: ON,
  alignBordersAndEdges: { toggle: 'both' }, hideSpellingErrors: ON, hideGrammaticalErrors: ON, formsDesign: ON,
  documentType: { attrs: 'val*:notSpecified|letter|eMail' },
  revisionView: { attrs: 'markup:bool comments:bool insDel:bool formatting:bool inkAnnotations:bool' },
  doNotTrackMoves: ON, doNotTrackFormatting: ON, autoFormatOverride: ON, styleLockTheme: ON, styleLockQFSet: ON,
  showEnvelope: ON, summaryLength: { attrs: 'val*:share' }, clickAndTypeStyle: { attrs: 'val*:text' },
  drawingGridHorizontalSpacing: LENGTH, drawingGridVerticalSpacing: LENGTH, displayHorizontalDrawingGridEvery: NUM, displayVerticalDrawingGridEvery: NUM,
  doNotUseMarginsForDrawingGridOrigin: ON, drawingGridHorizontalOrigin: LENGTH, drawingGridVerticalOrigin: LENGTH, doNotShadeFormData: ON,
  strictFirstAndLastChars: ON, noLineBreaksAfter: KINSOKU, noLineBreaksBefore: KINSOKU, doNotValidateAgainstSchema: ON, ignoreMixedContent: ON,
  alwaysShowPlaceholderText: ON, showXMLTags: ON, alwaysMergeEmptyNamespace: ON, updateFields: ON,
  // Not m:defJc: a formula the user centers says nothing of its own, so it would follow it.
  'm:mathPr': { kids: {
    'm:mathFont': { attrs: 'val*:text', same: { val: 'Cambria Math' } },
    'm:brkBin': { attrs: 'val*:before|after|repeat', same: { val: 'before' } },
    'm:brkBinSub': { attrs: 'val*:--|-+|+-', same: { val: '--' } },
    'm:smallFrac': ON, 'm:dispDef': { toggle: 'both' }, 'm:lMargin': M_TWIPS('0'), 'm:rMargin': M_TWIPS('0'),
    'm:preSp': M_TWIPS(), 'm:postSp': M_TWIPS(), 'm:interSp': M_TWIPS(), 'm:intraSp': M_TWIPS(), 'm:wrapIndent': M_TWIPS('1440'), 'm:wrapRight': ON,
    'm:intLim': { attrs: 'val*:undOvr|subSup', same: { val: 'subSup' } }, 'm:naryLim': { attrs: 'val*:undOvr|subSup', same: { val: 'undOvr' } },
  } },
  clrSchemeMapping: { attrs: Object.keys(THEME_MAP).map((a) => `${a}:${THEME_COLOR}`).join(' '), same: THEME_MAP },
  doNotIncludeSubdocsInStats: ON, doNotAutoCompressPictures: ON, forceUpgrade: {},
  captions: { needs: 'caption', kids: {
    caption: { many: true, attrs: `name*:text pos:above|below|left|right chapNum:bool heading:uint noLabel:bool numFmt:${NUMBER_FORMATS} sep:hyphen|period|colon|emDash|enDash` },
    autoCaptions: { needs: 'autoCaption', kids: { autoCaption: { many: true, attrs: 'name*:text caption*:text' } } },
  } },
  readModeInkLockDown: { attrs: 'actualPg*:bool w*:uint h*:uint fontSz*:share' },
  doNotEmbedSmartTags: ON,
};

/** The DOCX_CARRIED_XML elements of a w:settings, an entry each. */
export const carriedSettingsXml = (settings: Element): string[] =>
  readCarried(settings, DOCX_CARRIED_XML).map((c) => carriedXml([c]));

/** An entry as its element's name and XML, both as DOCX_CARRIED_XML has them, else null. */
export function carriedSettingXml(entry: string): { name: string; xml: string } | null {
  const list = parseCarried(entry, DOCX_CARRIED_XML);
  return list.length === 1 ? { name: list[0].name, xml: carriedXml(list) } : null;
}

/** What word/fontTable.xml says of a font, in CT_Font's order, for a reader without it.
 *  The embedded files are the document's fonts, not carried here. */
export const DOCX_CARRIED_FONT: CarryRules = {
  font: { many: true, attrs: 'name*:text', kids: {
    altName: { attrs: 'val*:text' }, panose1: { attrs: 'val*:panose' },
    charset: { attrs: 'val:hex2 characterSet:text', same: { val: '00', characterSet: 'ISO-8859-1' } },
    family: { attrs: 'val*:decorative|modern|roman|script|swiss|auto', same: { val: 'auto' } }, notTrueType: ON,
    pitch: { attrs: 'val*:fixed|variable|default', same: { val: 'default' } },
    sig: { attrs: 'usb0*:hex8 usb1*:hex8 usb2*:hex8 usb3*:hex8 csb0*:hex8 csb1*:hex8' },
  } },
};

type CarriedFont = { name: string; props: Carried[] };
const FONT_ORDER = Object.keys(DOCX_CARRIED_FONT.font.kids!);
export const carriedFontXml = ({ name, props }: CarriedFont): string =>
  carriedXml([{ name: 'font', attrs: { name }, kids: [...props].sort((a, b) => FONT_ORDER.indexOf(a.name) - FONT_ORDER.indexOf(b.name)) }]);

/** The fonts of a w:fonts that say something, an entry each. */
export const carriedFontsXml = (fonts: Element): string[] =>
  readCarried(fonts, DOCX_CARRIED_FONT).filter((f) => f.kids.length).map((f) => carriedXml([f]));

/** A font table entry as the font's name and its properties, else null. */
export function carriedFont(entry: string): CarriedFont | null {
  const list = entry.startsWith('<w:font ') ? parseCarried(entry, DOCX_CARRIED_FONT) : [];
  return list.length === 1 && list[0].kids.length ? { name: list[0].attrs.name, props: list[0].kids } : null;
}

/** The carried settings of several attributes, each attribute's local name in order. */
export const DOCX_CARRIED_ATTRS: Record<string, readonly string[]> = { themeFontLang: ['val', 'eastAsia', 'bidi'] };

/** A carried setting's attributes as written: name and value, the empty ones left out. */
export function carriedAttrs(s: CarriedSetting): [string, string][] {
  const names = DOCX_CARRIED_ATTRS[s.name] ?? ['val'];
  const vals = names.length > 1 ? s.val.split('|') : [s.val];
  return names.map((n, i): [string, string] => [n, vals[i] ?? '']).filter(([, v]) => v);
}

/** The file's w:compatibilityMode as an entry: the Word version whose layout it asks for,
 *  0 for a file stating none (Word lays that out as an older one). */
export const compatModeEntry = (mode: number): string => `compatSetting:compatibilityMode=${mode}`;

/** The mode a DOCX export writes: the opened file's, else 15, the editor's own; 0 is none. */
export function docxCompatMode(entries: readonly string[]): number {
  const s = entries.map(carriedSetting).find((x) => x?.compat && x.name === 'compatibilityMode');
  return s && /^\d{1,2}$/.test(s.val) ? Number(s.val) : 15;
}

/** The namespace of every w:compatSetting carried; one of another program's is dropped. */
export const WORD_COMPAT_URI = 'http://schemas.microsoft.com/office/word';

const KNOWN = new Set<string>(DOCX_COMPAT_ORDER);
const CARRIED = new Set(DOCX_CARRIED_SETTINGS);
const NAMED = /^(compatSetting:)?(\w+)=([^\u0000-\u001f]{0,64})$/;

export type CarriedSetting = { compat: boolean; name: string; val: string };

/** A 'name=val' entry as the setting it names, or null for a switch or a foreign entry. */
export function carriedSetting(entry: string): CarriedSetting | null {
  const m = NAMED.exec(entry);
  if (!m) return null;
  const compat = !!m[1];
  if (!compat && !CARRIED.has(m[2])) return null;
  return { compat, name: m[2], val: m[3] };
}

/** Known entries only, each name once (the first wins): switches in the schema's order, then
 *  the compatSetting entries and the other settings as read, then the elements. */
export function orderedCompat(names: Iterable<string>): string[] {
  const all = Array.from(names);
  const want = new Set(all.filter((n) => KNOWN.has(n)));
  const seen = new Set<string>();
  const named = all.filter((n) => {
    const s = carriedSetting(n);
    const key = s && `${s.compat}:${s.name}`;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const elements = new Map<string, string>();
  for (const n of all) {
    if (isThemeEntry(n)) {
      const xml = elements.has('theme') ? null : carriedThemeEntry(n);
      if (xml) elements.set('theme', xml);
      continue;
    }
    const part = controlPartEntry(n);
    if (part) {
      if (!elements.has(part.name)) elements.set(part.name, n);
      continue;
    }
    if (carriedPageEntry(n)) {
      elements.set('themeLink', elements.get('themeLink') ?? n);
      continue;
    }
    const style = carriedTableStyle(n), base = carriedTableBase(n);
    if (style || base) {
      const key = style ? `style ${style.id}` : 'tableBase';
      elements.set(key, elements.get(key) ?? style?.xml ?? n);
      continue;
    }
    const font = carriedFont(n);
    const el = font ? { name: `font ${font.name}`, xml: carriedFontXml(font) } : n.startsWith('<') ? carriedSettingXml(n) : null;
    if (el && !elements.has(el.name)) elements.set(el.name, el.xml);
  }
  return [...DOCX_COMPAT_ORDER.filter((n) => want.has(n)), ...named, ...elements.values()];
}

const KEY = docKey('edentext-docx-compat');

export function loadDocxCompat(): string[] {
  try {
    const v = JSON.parse(docStore.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? orderedCompat(v.filter((x): x is string => typeof x === 'string')) : [];
  } catch {
    return [];
  }
}

export function saveDocxCompat(names: string[]): void {
  if (names.length) docStore.setItem(KEY, JSON.stringify(names));
  else docStore.removeItem(KEY);
}
