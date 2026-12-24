// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The table styles of an opened DOCX, carried with its settings (storage/docxCompat.ts) to
// its next DOCX save: an entry each ('<w:style w:type="table" …>'), and one naming what the
// file's default paragraph style states itself ('<w:tableBase w:val="sz spacing.after"/>').

import { carriedXml, parseCarried, readCarried, type CarryRule, type CarryRules } from './docxCarry';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const THEME_COLOR = 'dark1|light1|dark2|light2|accent1|accent2|accent3|accent4|accent5|accent6|hyperlink|followedHyperlink|none|background1|text1|background2|text2';
const THEME_FONT = ['major', 'minor'].flatMap((k) => ['EastAsia', 'Bidi', 'Ascii', 'HAnsi'].map((s) => k + s)).join('|');
const COLOR_THEME = `themeColor:${THEME_COLOR} themeTint:hex2 themeShade:hex2`;
const FILL_THEME = `themeFill:${THEME_COLOR} themeFillTint:hex2 themeFillShade:hex2`;
const LINE = 'nil|none|single|thick|double|dotted|dashed|dotDash|dotDotDash|triple|'
  + ['thinThick', 'thickThin', 'thinThickThin'].flatMap((n) => ['Small', 'Medium', 'Large'].map((s) => `${n}${s}Gap`)).join('|')
  + '|wave|doubleWave|dashSmallGap|dashDotStroked|threeDEmboss|threeDEngrave|outset|inset';
const PATTERN = 'nil|clear|solid|horzStripe|vertStripe|reverseDiagStripe|diagStripe|horzCross|diagCross|thinHorzStripe|thinVertStripe|thinReverseDiagStripe|thinDiagStripe|thinHorzCross|thinDiagCross|'
  + [5, 10, 12, 15, 20, 25, 30, 35, 37, 40, 45, 50, 55, 60, 62, 65, 70, 75, 80, 85, 87, 90, 95].map((n) => `pct${n}`).join('|');
const FLOW = 'tb|rl|lr|tbV|rlV|lrV|btLr|lrTb|lrTbV|tbLrV|tbRl|tbRlV';

const FLAG: CarryRule = { toggle: 'both' };
const ON: CarryRule = { toggle: 'on' };
const of = (kind: string): CarryRule => ({ attrs: `val*:${kind}` });
const BORDER: CarryRule = { attrs: `val*:${LINE} sz:uint space:uint color:color ${COLOR_THEME} shadow:bool frame:bool` };
const SHADING: CarryRule = { attrs: `val*:${PATTERN} color:color fill:color ${COLOR_THEME} ${FILL_THEME}` };
const WIDTH: CarryRule = { attrs: 'w*:share type:dxa|pct|nil|auto' };
const group = (names: string, rule: CarryRule): CarryRule => ({ kids: Object.fromEntries(names.split(' ').map((n) => [n, rule])) });
const each = (names: string, rule: CarryRule): CarryRules => Object.fromEntries(names.split(' ').map((n) => [n, rule]));

// Every list in the schema's order. A list the style numbers by has no numbering here.
const PPR: CarryRule = { kids: {
  ...each('keepNext keepLines pageBreakBefore widowControl suppressLineNumbers', FLAG),
  pBdr: group('top left bottom right between bar', BORDER), shd: SHADING,
  tabs: { needs: 'tab', kids: { tab: { many: true, attrs: 'val*:clear|start|center|end|decimal|bar|num|left|right leader:none|dot|hyphen|underscore|heavy|middleDot pos*:int' } } },
  ...each('suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid', FLAG),
  spacing: { attrs: 'before:share beforeLines:int beforeAutospacing:bool after:share afterLines:int afterAutospacing:bool line:share lineRule:auto|exact|atLeast' },
  ind: { attrs: 'start:share startChars:int end:share endChars:int left:share leftChars:int right:share rightChars:int hanging:share hangingChars:int firstLine:share firstLineChars:int' },
  ...each('contextualSpacing mirrorIndents suppressOverlap', FLAG),
  jc: of('start|center|end|both|mediumKashida|distribute|numTab|highKashida|lowKashida|thaiDistribute|left|right'),
  textDirection: of(FLOW),
  textAlignment: of('top|center|baseline|bottom|auto'),
} };
const RPR: CarryRule = { kids: {
  rFonts: { attrs: `hint:default|eastAsia|cs ascii:text hAnsi:text eastAsia:text cs:text asciiTheme:${THEME_FONT} hAnsiTheme:${THEME_FONT} eastAsiaTheme:${THEME_FONT} cstheme:${THEME_FONT}` },
  ...each('b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden', FLAG),
  color: { attrs: `val*:color ${COLOR_THEME}` },
  spacing: of('share'), w: of('share'), kern: of('uint'), position: of('int'), sz: of('uint'), szCs: of('uint'),
  highlight: of('black|blue|cyan|green|magenta|red|yellow|white|darkBlue|darkCyan|darkGreen|darkMagenta|darkRed|darkYellow|darkGray|lightGray|none'),
  u: { attrs: `val*:single|words|double|thick|dotted|dottedHeavy|dash|dashedHeavy|dashLong|dashLongHeavy|dotDash|dashDotHeavy|dotDotDash|dashDotDotHeavy|wave|wavyHeavy|wavyDouble|none color:color ${COLOR_THEME}` },
  effect: of('blinkBackground|lights|antsBlack|antsRed|shimmer|sparkle|none'),
  bdr: BORDER, shd: SHADING, vertAlign: of('baseline|superscript|subscript'),
  em: of('none|dot|comma|circle|underDot'), lang: { attrs: 'val:lang eastAsia:lang bidi:lang' },
} };
const MARGINS = group('top start left bottom end right', WIDTH);
const TBLPR: CarryRule = { kids: {
  tblStyleRowBandSize: of('uint'), tblStyleColBandSize: of('uint'), tblW: WIDTH, jc: of('center|end|left|right|start'), tblCellSpacing: WIDTH, tblInd: WIDTH,
  tblBorders: group('top start left bottom end right insideH insideV', BORDER), shd: SHADING, tblLayout: { attrs: 'type*:fixed|autofit' }, tblCellMar: MARGINS,
} };
const TRPR: CarryRule = { kids: { cantSplit: FLAG, tblHeader: FLAG, tblCellSpacing: WIDTH, jc: of('center|end|left|right|start'), hidden: FLAG } };
const TCPR: CarryRule = { kids: {
  tcBorders: group('top start left bottom end right insideH insideV tl2br tr2bl', BORDER), shd: SHADING, noWrap: FLAG, tcMar: MARGINS,
  textDirection: of(FLOW), tcFitText: FLAG, vAlign: of('top|center|both|bottom'), hideMark: ON,
} };
const PROPS = { pPr: PPR, rPr: RPR, tblPr: TBLPR, trPr: TRPR, tcPr: TCPR };
const RULES: CarryRules = {
  style: { many: true, attrs: 'type*:table default:bool styleId*:text customStyle:bool', kids: {
    name: of('text'), aliases: of('text'), basedOn: of('text'), hidden: ON, uiPriority: of('int'),
    ...each('semiHidden unhideWhenUsed qFormat locked', ON), ...PROPS,
    tblStylePr: { many: true, attrs: 'type*:wholeTable|firstRow|lastRow|firstCol|lastCol|band1Vert|band2Vert|band1Horz|band2Horz|neCell|nwCell|seCell|swCell', kids: PROPS },
  } },
};

const MAX_STYLE = 32768;
const MAX_STYLES = 200;

export type CarriedTableStyle = { id: string; name: string; xml: string };
const known = new Map<string, CarriedTableStyle | null>();

const isStyleEntry = (entry: string) => entry.startsWith('<w:style w:type="table" ');

/** A carried entry as the style it defines, read by the same rules; null for any other. */
export function carriedTableStyle(entry: string): CarriedTableStyle | null {
  if (!isStyleEntry(entry)) return null;
  let out = known.get(entry);
  if (out === undefined) {
    const list = parseCarried(entry, RULES, MAX_STYLE);
    const id = list[0]?.attrs.styleId;
    if (known.size > 2 * MAX_STYLES) known.clear();
    known.set(entry, out = list.length === 1 ? { id, name: list[0].kids.find((k) => k.name === 'name')?.attrs.val ?? id, xml: carriedXml(list) } : null);
  }
  return out;
}

/** The entry naming what the default paragraph style states, null for any other. */
export const carriedTableBase = (entry: string): string[] | null => {
  const m = /^<w:tableBase w:val="([\w. ]{0,400})"\/>$/.exec(entry);
  return m && m[1].split(' ').filter(Boolean);
};

/** What a properties element states: child names, `child.attribute` of the ones whose attributes inherit alone. */
export function statedProps(props: (Element | null | undefined)[]): string[] {
  return props.flatMap((p) => Array.from(p?.children ?? []).filter((c) => c.namespaceURI === W).flatMap((c) => (/^(spacing|ind)$/.test(c.localName) && p!.localName === 'pPr'
    ? Array.from(c.attributes).filter((a) => a.namespaceURI === W).map((a) => `${c.localName}.${a.localName}`) : [c.localName])));
}

/** The table styles of a w:styles but those `known` to this editor by name alone, as entries. */
export function carriedTableStyles(styles: Element | null | undefined, ownName: (name: string) => boolean): string[] {
  if (!styles) return [];
  const all = Array.from(styles.children).filter((c) => c.namespaceURI === W && c.localName === 'style');
  const tables = all.filter((s) => s.getAttributeNS(W, 'type') === 'table').slice(0, MAX_STYLES);
  const out = readCarried({ children: tables } as unknown as Element, RULES)
    .filter((s) => s.kids.some((k) => k.name === 'tblStylePr') || !ownName(s.kids.find((k) => k.name === 'name')?.attrs.val ?? ''))
    .map((s) => carriedXml([s])).filter((xml) => xml.length <= MAX_STYLE);
  // The factory table style alone says nothing.
  if (!out.some((xml) => !/ w:default="(?:1|true|on)"/.test(xml))) return [];
  const flag = (el: Element) => /^(1|true|on)$/.test(el.getAttributeNS(W, 'default') ?? '');
  const base = all.find((s) => s.getAttributeNS(W, 'type') === 'paragraph' && flag(s));
  const part = (name: string) => Array.from(base?.children ?? []).find((c) => c.namespaceURI === W && c.localName === name);
  return [...out, `<w:tableBase w:val="${statedProps([part('pPr'), part('rPr')]).join(' ')}"/>`];
}
