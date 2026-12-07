import { docKey, docStore } from './docScope';

// The compatibility options under a DOCX's w:compat the editor does not model, carried
// through to the next DOCX save so the document lays out in Word as it did. Only switches
// that are on, by name; ODT has no place for them.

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

const KNOWN = new Set<string>(DOCX_COMPAT_ORDER);

/** Known switches only, once each, in the schema's order. */
export function orderedCompat(names: Iterable<string>): string[] {
  const want = new Set(Array.from(names).filter((n) => KNOWN.has(n)));
  return DOCX_COMPAT_ORDER.filter((n) => want.has(n));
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
