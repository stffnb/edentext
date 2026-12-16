// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// The settings.xml options of a DOCX the editor does not model, carried through to the next
// DOCX save so the document lays out in Word as it did; ODT has no place for them. An entry
// is a w:compat switch that is on ('spaceForUL'), a w:compatSetting ('compatSetting:name=val',
// compatibilityMode among them: Word keeps a file's mode on saving) or one of
// DOCX_CARRIED_SETTINGS ('hyphenationZone=425'; one of several attributes holds them in
// DOCX_CARRIED_ATTRS' order, joined by '|': 'themeFontLang=de-DE|zh-CN|').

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
 *  the compatSetting entries and the other settings as read. */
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
  return [...DOCX_COMPAT_ORDER.filter((n) => want.has(n)), ...named];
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
