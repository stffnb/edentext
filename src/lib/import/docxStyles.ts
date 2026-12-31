// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { carriedLevel, customNumFmt, unwrapNumFmt } from '../utils/docxLevel';
import { knownNumFormat } from '../utils/orderedListTypes';
import { labelTextFromDocx } from '../utils/bulletListTypes';
import type { TabAlign, TabStop } from '../editor/extensions/tabStops';
import { FRAME_PR_KEYS, normalizeFramePr, type FramePr } from '../editor/extensions/paragraphFrame';
import { isBidiEmbed, type BidiEmbed } from '../utils/bidiEmbed';
import { isTextAnimation, isTextCombine, type TextAnimation, type TextCombine } from '../utils/eastAsianLayout';
import { mergeParaRaw, readParaRaw, withoutUsualParaRaw } from '../editor/extensions/docxParaRaw';
import { emphasisFromWord, RAW_OF, type CapsMode, type Emphasis, type Relief, type TextGlow, type TextOutline, type TextShadow, type W14El } from '../editor/extensions/textEffects';
import { readW14Effects, W14 } from '../utils/w14Effects';
import { readStyleFlags, type DocxStyleFlags } from '../styles/docxStyleFlags';
import { mergeRunRaw, readRunRaw } from '../utils/docxRunRaw';
import { mergeFeatures } from '../utils/fontFeatures';
import { asianLang } from '../storage/documentLanguage';
import { lengthToPt } from './styleResolver';
import { boundedInt } from './importLimits';

// Resolves OOXML style indirection for the DOCX importer: Word/LibreOffice spread run
// formatting across w:docDefaults and named styles linked by w:basedOn, and store list
// numbering in numbering.xml. This flattens both so import/docx.ts reads effective values.

export const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
export const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
// Text boxes / shapes: DrawingML shape container, markup-compatibility wrapper
// (Word wraps every shape in mc:AlternateContent), and legacy VML.
export const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape';
export const WPG = 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup';
export const WPC = 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas';
export const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
export const VML = 'urn:schemas-microsoft-com:vml';
// VML's Office extensions (o:hr, o:hralign, …).
export const O = 'urn:schemas-microsoft-com:office:office';
// VML's Word extensions (w10:wrap, the wrap of a shape placed out of the line).
export const W10 = 'urn:schemas-microsoft-com:office:word';
// The bibliography sources Word keeps in a custom-XML part.
export const B = 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography';

// A run's resolved character properties; only set keys are present so layers merge cleanly.
export type RunProps = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  vertAlign?: 'superscript' | 'subscript' | 'baseline';
  color?: string; // raw w:val hex (no #) or 'auto'
  sizeHalfPt?: number; // w:sz (half-points)
  spacingTwip?: number; // w:spacing (character spacing, twentieths of a point)
  scalePct?: number; // w:w, glyph width in percent
  bdr?: Element; // w:bdr, the box round the run
  kernHalfPt?: number; // w:kern: the smallest size pair kerning applies to (0/absent = never)
  font?: string; // explicit w:rFonts w:ascii/hAnsi
  fontEastAsia?: string; // explicit w:rFonts w:eastAsia, the font CJK text is set in
  fontTheme?: 'minor' | 'major'; // w:rFonts w:asciiTheme/hAnsiTheme → theme1.xml font
  // Text highlight: w:shd w:fill and w:highlight's palette colour, 'auto' for none.
  shdFill?: string;
  hlFill?: string;
  caps?: CapsMode | false; // w:caps / w:smallCaps; false = a run switching the style's off
  underlineVal?: string;   // w:u w:val, the line's style ('single' | 'double' | 'wave' | …)
  underlineColor?: string; // w:u w:color (raw hex)
  doubleStrike?: boolean;  // w:dstrike
  positionPt?: number;     // w:position: pt above the baseline (negative = below)
  emphasis?: Emphasis | false; // w:em; false = a run switching the style's off
  outline?: boolean;       // w:outline
  hidden?: boolean;        // w:vanish
  shadow?: boolean;        // w:shadow
  relief?: Relief | 'none'; // w:emboss / w:imprint; 'none' = a run switching the style's off
  textOutline?: TextOutline | false; // w14:textOutline; false = a noFill one, an off
  textShadow?: TextShadow | false;   // w14:shadow; false = Word's zero-size one
  textGlow?: TextGlow | false;       // w14:glow; false = radius 0
  textFxRaw?: W14El[];       // the w14 elements the editor does not draw, one per name
  fontFeatures?: string;     // w14:ligatures, numForm, numSpacing, stylisticSets, cntxtAlts
  lang?: string;           // w:lang w:val, the run's western language tag
  langEastAsia?: string;   // w:lang w:eastAsia, its asian one
  // The complex-script set, which Hebrew, Arabic, Indic and Thai text is set from.
  boldCs?: boolean;        // w:bCs
  italicCs?: boolean;      // w:iCs
  sizeCsHalfPt?: number;   // w:szCs
  fontCs?: string;         // w:rFonts w:cs
  langBidi?: string;       // w:lang w:bidi
  complex?: boolean;       // w:rtl / w:cs: the run is complex script whatever its characters
  fitTwip?: number;        // w:fitText: the width the run's text is fitted to
  fitId?: number;          // its w:id, shared by the runs fitted together
  wordRaw?: W14El[];       // what nobody draws, carried back to DOCX (docxRunRaw.ts)
  combine?: TextCombine | false; // w:eastAsianLayout w:combine, its w:combineBrackets; false: off
  vert?: boolean;          // w:eastAsianLayout w:vert, the run rotated; false: off
  combineId?: number;      // w:eastAsianLayout w:id, the combined group the run belongs to
  vertCompress?: boolean;  // its w:vertCompress: rotated text compressed to the line
  animation?: TextAnimation; // w:effect, 'none' switching a style's off
  bidiEmbed?: BidiEmbed;   // the w:dir / w:bdo round the run (IMPORT_NS marker, docx.ts parseXml)
};

const onOffAttr = (el: Element, name: string): boolean => {
  const v = el.getAttributeNS(W, name);
  return v === '1' || v === 'true' || v === 'on';
};

// Markers the importer adds to a run's w:rPr for what wraps the run in the file.
export const IMPORT_NS = 'urn:edenoffice:names:edentext:import';

// A numbering level definition (numbering.xml w:lvl). bulletFont is the level's
// w:rPr/w:rFonts (Wingdings/Symbol give the bullet glyph its meaning).
export type LevelDef = {
  numFmt?: string; lvlText?: string; leftTwip?: number; hangingTwip?: number; start?: number;
  bulletFont?: string; rightAligned?: boolean; suffix?: string; run?: RunProps;
  pStyle?: string; // the paragraph style the level belongs to (w:lvl/w:pStyle)
  legal?: boolean; // w:isLgl: every number of the label in digits
  picBulletId?: string; // w:lvlPicBulletId: the w:numPicBullet drawing the bullet
  carried?: string; // what no list here shows, as XML (utils/docxLevel.ts)
};

/** The text a level shows in place of a number or bullet, '' for no label at all; null where
 *  it numbers or shows a one-character bullet. A `none` level's own number is empty. */
export function fixedLabel(def: LevelDef): string | null {
  if (!def.numFmt || (def.picBulletId != null && def.numFmt === 'bullet')) return null;
  const text = def.lvlText ?? '';
  const numbered = /%[1-9]/.test(text);
  if (def.numFmt === 'bullet' && numbered) return null;
  if (def.numFmt === 'none') return !numbered && isSign(text) ? null : labelTextFromDocx(text.replace(/%[1-9]/g, ''), def.bulletFont);
  if (def.numFmt === 'bullet' && isSign(text)) return null;
  return numbered ? null : labelTextFromDocx(text, def.bulletFont);
}
const isSign = (text: string) => [...text.replace(/\ufe0f/g, '').trim()].length === 1;

// A w:numFmt as the editor's own; the ones it lacks count 1, 2, 3.
export function wordFmtChar(fmt: string | undefined): string {
  switch (fmt) {
    case 'decimalZero': return '01, 02, 03, ...';
    // Past z they repeat the letter: aa, bb.
    case 'lowerLetter': return 'aa';
    case 'upperLetter': return 'AA';
    case 'lowerRoman': return 'i';
    case 'upperRoman': return 'I';
    // LibreOffice reads these as the "аа, аб" kind; the letter-repeating kind writes them too.
    case 'hindiNumbers': return '١, ٢, ٣, ...';
    case 'arabicAlpha': return 'أ, ب, ت, ...';
    case 'arabicAbjad': return 'ا, ب, ج, ...';
    case 'russianLower': return 'а, б, .., аа, аб, ... (ru)';
    case 'russianUpper': return 'А, Б, .., Аа, Аб, ... (ru)';
    // Several Word formats render as 一、二、三; LibreOffice folds them together too.
    case 'chineseCounting': case 'chineseCountingThousand':
    case 'ideographDigital': case 'japaneseCounting': case 'taiwaneseCounting':
      return '一, 二, 三, ...';
    case 'chineseLegalSimplified': return '壹, 贰, 叁, ...';
    case 'ideographTraditional': return '甲, 乙, 丙, ...';
    case 'decimalEnclosedCircle': return '①, ②, ③, ...';
    // The half-width variants count the same way; the editor keeps the full-width one.
    case 'aiueo': case 'aiueoFullWidth': return 'ア, イ, ウ, ...';
    case 'iroha': case 'irohaFullWidth': return 'イ, ロ, ハ, ...';
    case 'ganada': return '가, 나, 다, ...';
    case 'chosung': return 'ㄱ, ㄴ, ㄷ, ...';
    case 'koreanCounting': return '일, 이, 삼, ...';
    case 'koreanLegal': return '하나, 둘, 셋, ...';
    default: return knownNumFormat(fmt ?? null) ?? '1'; // a custom one, by its sample (customNumFmt)
  }
}

// Paragraph spacing from a w:pPr/w:spacing (only the attributes actually present, so
// omitted ones inherit up the style chain). before/after in twips, line per w:line.
export type ParaSpacing = { before?: number; after?: number; line?: number; lineRule?: string; beforeAuto?: boolean; afterAuto?: boolean };
// Automatic spacing: HTML's, or Word's fixed one under w:doNotUseHTMLParagraphAutoSpacing
// (ECMA-376 17.15.3.21). Set by the DocxStyles of the file being read.
const HTML_AUTO = { before: 280, after: 280 }, FIXED_AUTO = { before: 100, after: 200 };
let autoSpacing = HTML_AUTO;

export function wVal(el: Element): string | null {
  return el.getAttributeNS(W, 'val');
}

// <w:tabs> → stops in cm from the left text margin, w:pos's origin (which the editor's
// attr shares). 'clear' removes an inherited stop and 'bar' is a rule, not a stop.
// w:leader → the fill character; "heavy" is a bold underscore we can only draw plain.
const DOCX_LEADER: Record<string, string> = {
  dot: '.', hyphen: '-', underscore: '_', heavy: '_', middleDot: '·',
};

export function readTabStops(tabs: Element): TabStop[] {
  const out: TabStop[] = [];
  for (const tab of Array.from(tabs.getElementsByTagNameNS(W, 'tab'))) {
    const val = wVal(tab);
    if (val === 'clear' || val === 'bar') continue;
    const pos = parseInt(tab.getAttributeNS(W, 'pos') ?? '', 10);
    if (!Number.isFinite(pos)) continue;
    const align: TabAlign = val === 'center' ? 'center'
      : val === 'right' || val === 'end' ? 'right'
      : val === 'decimal' ? 'decimal' : 'left';
    out.push({ pos: Math.round((pos / 1440) * 2.54 * 100) / 100, align, leader: DOCX_LEADER[tab.getAttributeNS(W, 'leader') ?? ''] ?? null });
  }
  return out;
}

// A w:tabs over the stops it inherits: each entry adds a stop or, w:val="clear", removes
// the inherited one at its position (stops add up along the style chain and the paragraph).
export function applyTabs(base: TabStop[], tabs: Element): TabStop[] {
  const cm = (tab: Element) => Math.round((parseInt(tab.getAttributeNS(W, 'pos') ?? '', 10) / 1440) * 2.54 * 100) / 100;
  const cleared = new Set(Array.from(tabs.getElementsByTagNameNS(W, 'tab')).filter((t) => wVal(t) === 'clear').map(cm));
  const added = readTabStops(tabs);
  const out = base.filter((s) => !cleared.has(s.pos) && !added.some((a) => a.pos === s.pos)).concat(added);
  return out.sort((a, b) => a.pos - b.pos);
}

const ALIAS: Record<string, string> = { start: 'left', end: 'right' };
// A table style's area over its base's: lists merge by entry, what inherits by attribute by
// attribute, anything else the derived one replaces.
function mergeArea(base: Element, over: Element): Element {
  const key = (el: Element) => (el.localName === 'tab' ? `tab ${el.getAttributeNS(W, 'pos')}` : ALIAS[el.localName] ?? el.localName);
  const out = base.cloneNode(true) as Element;
  for (const el of Array.from(over.children)) {
    const was = Array.from(out.children).find((c) => c.namespaceURI === el.namespaceURI && key(c) === key(el));
    if (!was) { out.appendChild(el.cloneNode(true)); continue; }
    if (/^(?:[a-z]+Pr|tcBorders|tcMar|pBdr|tabs)$/.test(el.localName)) { was.replaceWith(mergeArea(was, el)); continue; }
    const next = el.cloneNode(true) as Element;
    if (/^(?:spacing|ind|rFonts)$/.test(el.localName) && !next.hasAttributeNS(W, 'val')) {
      // left and start, ascii and asciiTheme, hanging and firstLine say the same thing.
      const same = (n: string) => (ALIAS[n] ?? n).replace(/Theme$|theme$/, '').replace('hanging', 'firstLine');
      const own = new Set(Array.from(next.attributes).map((a) => same(a.localName)));
      for (const a of Array.from(was.attributes)) if (!own.has(same(a.localName))) next.setAttributeNS(a.namespaceURI, a.name, a.value);
    }
    was.replaceWith(next);
  }
  return out;
}

// A toggle property (w:b, w:i, …): present with no/true val = on; val false/0/off = off.
export function toggle(el: Element): boolean {
  const v = wVal(el);
  return v == null || !(v === 'false' || v === '0' || v === 'off');
}

// A universal measure ("14pt", "3.5mm", "1pi"): OOXML's pica is "pi", ours "pc".
const measurePt = (v: string): number | null => lengthToPt(v.replace(/pi$/, 'pc'));

// ST_SignedHpsMeasure: a bare number counts half-points, anything else carries its unit.
function signedHalfPointsPt(v: string | null): number | null {
  if (!v) return null;
  if (/^-?[\d.]+$/.test(v)) { const n = parseFloat(v); return Number.isFinite(n) ? n / 2 : null; }
  return measurePt(v);
}

// The same for whole half-points (ST_HpsMeasure: w:sz, w:szCs, w:kern) and twips
// (ST_SignedTwipsMeasure: w:spacing): "14pt" is 28 half-points, not 14.
function halfPoints(v: string | null): number | null {
  const pt = signedHalfPointsPt(v);
  return pt == null || pt < 0 ? null : Math.round(pt * 2);
}
function twips(v: string | null): number | null {
  if (!v) return null;
  if (/^-?\d+$/.test(v)) return parseInt(v, 10);
  const pt = measurePt(v);
  return pt == null ? null : Math.round(pt * 20);
}

// Word writes the two case toggles separately; small caps wins where both are on.
function readCaps(p: RunProps, child: Element): void {
  const on = toggle(child);
  if (child.localName === 'smallCaps') p.caps = on ? 'smallCaps' : false;
  else if (on) { if (p.caps !== 'smallCaps') p.caps = 'uppercase'; }
  // An explicit off switches an inherited all-caps off too, not only this layer's.
  else if (p.caps !== 'smallCaps') p.caps = false;
}

// The highlighter pen's fixed palette (w:highlight names a colour where w:shd gives a
// hex). 'none' maps to the same sentinel as an empty w:shd, so it cancels an inherited pen.
const HIGHLIGHT_HEX: Record<string, string> = {
  black: '000000', blue: '0000FF', cyan: '00FFFF', darkBlue: '000080', darkCyan: '008080',
  darkGray: '808080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000',
  darkYellow: '808000', green: '00FF00', lightGray: 'C0C0C0', magenta: 'FF00FF',
  red: 'FF0000', white: 'FFFFFF', yellow: 'FFFF00', none: 'auto',
};

// w:rPr element → RunProps (later layers override earlier; absent keys inherit). `colorOf`
// resolves a w14 effect's colour; without it only effects in plain sRGB are drawn.
export function parseRunProps(rPr: Element | null | undefined, colorOf?: (holder: Element) => string | undefined): RunProps {
  const p: RunProps = {};
  if (!rPr) return p;
  Object.assign(p, readW14Effects(rPr, colorOf ?? srgbOnly));
  const raw = readRunRaw(rPr);
  if (raw) p.wordRaw = raw;
  for (const child of Array.from(rPr.children)) {
    if (child.namespaceURI === IMPORT_NS && child.localName === 'bidi') {
      const v = child.getAttribute('val');
      if (isBidiEmbed(v)) p.bidiEmbed = v;
    }
    if (child.namespaceURI !== W) continue;
    switch (child.localName) {
      case 'b': p.bold = toggle(child); break;
      case 'i': p.italic = toggle(child); break;
      case 'bCs': p.boldCs = toggle(child); break;
      case 'iCs': p.italicCs = toggle(child); break;
      case 'szCs': { const n = halfPoints(wVal(child)); if (n != null) p.sizeCsHalfPt = n; break; }
      case 'rtl': case 'cs': p.complex = toggle(child) || !!p.complex; break;
      case 'strike': p.strike = toggle(child); break;
      case 'u': {
        const v = wVal(child);
        p.underline = v !== 'none';
        if (v) p.underlineVal = v;
        const c = child.getAttributeNS(W, 'color');
        if (c && c !== 'auto') p.underlineColor = c;
        break;
      }
      case 'dstrike': { const on = toggle(child); p.doubleStrike = on; if (on) p.strike = true; break; }
      case 'caps': case 'smallCaps': readCaps(p, child); break;
      case 'outline': p.outline = toggle(child); break;
      case 'vanish': p.hidden = toggle(child); break;
      case 'shadow': p.shadow = toggle(child); break;
      // Both on is engraved, as LibreOffice reads it; an off toggle switches a style's off.
      case 'emboss': if (p.relief !== 'engraved') p.relief = toggle(child) ? 'embossed' : 'none'; break;
      case 'imprint': if (toggle(child)) p.relief = 'engraved'; else if (p.relief !== 'embossed') p.relief = 'none'; break;
      case 'em': p.emphasis = emphasisFromWord(wVal(child)) ?? false; break;
      case 'effect': { const v = wVal(child); if (isTextAnimation(v)) p.animation = v; break; }
      case 'eastAsianLayout': {
        // One element: what it does not switch on, it switches off.
        const b = child.getAttributeNS(W, 'combineBrackets');
        p.combine = onOffAttr(child, 'combine') ? (isTextCombine(b) ? b : 'none') : false;
        p.vert = onOffAttr(child, 'vert');
        p.vertCompress = (p.vert && onOffAttr(child, 'vertCompress')) || undefined;
        const id = parseInt(child.getAttributeNS(W, 'id') ?? '', 10);
        p.combineId = p.combine && Number.isFinite(id) ? id : undefined;
        break;
      }
      case 'position': { const pt = signedHalfPointsPt(wVal(child)); if (pt != null) p.positionPt = pt; break; }
      case 'vertAlign': {
        const v = wVal(child);
        if (v === 'superscript' || v === 'subscript' || v === 'baseline') p.vertAlign = v;
        break;
      }
      case 'color': { const v = wVal(child); if (v) p.color = v; break; }
      // Each slot on its own, so a nearer level naming one inherits the other.
      case 'lang': {
        const v = wVal(child);
        const ea = child.getAttributeNS(W, 'eastAsia');
        const bidi = child.getAttributeNS(W, 'bidi');
        if (v) p.lang = v.replaceAll('_', '-');
        // Files name western languages here too, which says nothing about Han text.
        if (asianLang(ea)) p.langEastAsia = ea!;
        if (bidi) p.langBidi = bidi;
        break;
      }
      case 'sz': { const n = halfPoints(wVal(child)); if (n != null) p.sizeHalfPt = n; break; }
      case 'spacing': { const n = twips(wVal(child)); if (n != null) p.spacingTwip = n; break; }
      case 'w': { const n = parseInt(wVal(child) ?? '', 10); if (Number.isFinite(n)) p.scalePct = n; break; }
      case 'bdr': p.bdr = child; break;
      case 'fitText': {
        const n = twips(wVal(child)), id = parseInt(child.getAttributeNS(W, 'id') ?? '', 10);
        if (n != null && n > 0) { p.fitTwip = n; if (Number.isFinite(id)) p.fitId = id; else delete p.fitId; }
        break;
      }
      case 'kern': { const n = halfPoints(wVal(child)); if (n != null) p.kernHalfPt = n; break; }
      case 'rFonts': {
        const ea = child.getAttributeNS(W, 'eastAsia');
        if (ea) p.fontEastAsia = ea;
        const cs = child.getAttributeNS(W, 'cs');
        if (cs) p.fontCs = cs;
        const f = child.getAttributeNS(W, 'ascii') ?? child.getAttributeNS(W, 'hAnsi');
        if (f) { p.font = f; break; }
        // Word's default fonts are theme references (minorHAnsi = body, majorHAnsi = headings).
        const theme = child.getAttributeNS(W, 'asciiTheme') ?? child.getAttributeNS(W, 'hAnsiTheme');
        if (theme) p.fontTheme = theme.startsWith('major') ? 'major' : 'minor';
        break;
      }
      // Two properties, the highlight drawn over the shading; 'auto' is a stated none.
      case 'shd': { const f = child.getAttributeNS(W, 'fill'); if (f) p.shdFill = f; break; }
      case 'highlight': { const v = wVal(child) ?? ''; if (HIGHLIGHT_HEX[v] || v === 'none') p.hlFill = HIGHLIGHT_HEX[v] ?? 'auto'; break; }
    }
  }
  return p;
}

// The colour behind a run's text: its highlight, else its shading.
export function runFill(run: RunProps): string | undefined {
  return run.hlFill && run.hlFill !== 'auto' ? run.hlFill : run.shdFill;
}

export function mergeRunProps(base: RunProps, over: RunProps): RunProps {
  const out = { ...base, ...over };
  // A run's font is one logical choice (explicit name or theme ref): the nearer
  // level's choice shadows both inherited forms.
  if ('font' in over || 'fontTheme' in over) {
    if (!('font' in over)) delete out.font;
    if (!('fontTheme' in over)) delete out.fontTheme;
  }
  // A w:u replaces the whole line: its colour (auto where unstated) goes with its kind.
  if (over.underline != null) out.underlineColor = over.underlineColor;
  // w:dstrike off over a double-struck level takes its line off too.
  if (over.doubleStrike === false && over.strike == null && base.doubleStrike) out.strike = false;
  // w:strike on over a double-struck level is a single line, as LibreOffice reads it.
  if (over.strike === true && over.doubleStrike == null && base.doubleStrike) out.doubleStrike = false;
  if (base.fontFeatures && over.fontFeatures) out.fontFeatures = mergeFeatures(base.fontFeatures, over.fontFeatures) ?? undefined;
  if (base.wordRaw && over.wordRaw) out.wordRaw = mergeRunRaw(base.wordRaw, over.wordRaw);
  // w14 elements override one by one; a drawn effect replaces the kept tree of its kind.
  const drawn = (['textOutline', 'textShadow', 'textGlow'] as const).filter((k) => over[k] != null);
  if (base.textFxRaw && (over.textFxRaw || drawn.length)) {
    const replaced = new Set([...(over.textFxRaw ?? []).map((e) => e.n), ...drawn.map((k) => RAW_OF[k])]);
    const raw = [...base.textFxRaw.filter((e) => !replaced.has(e.n)), ...(over.textFxRaw ?? [])];
    if (raw.length) out.textFxRaw = raw; else delete out.textFxRaw;
  }
  return out;
}

// A w14 colour without the theme: only a plain sRGB value.
function srgbOnly(holder: Element): string | undefined {
  const c = Array.from(holder.children).find((k) => k.namespaceURI === W14 && k.localName === 'srgbClr');
  const v = c?.getAttributeNS(W14, 'val');
  return v && /^[0-9a-f]{6}$/i.test(v) ? `#${v.toUpperCase()}` : undefined;
}

// A map read through to another one, whose entries it covers without changing them.
class OverlayMap<V> extends Map<string, V> {
  private under: ReadonlyMap<string, V>;
  private gone = new Set<string>();
  constructor(under: ReadonlyMap<string, V>) { super(); this.under = under; }
  get(key: string): V | undefined { return super.has(key) ? super.get(key) : this.gone.has(key) ? undefined : this.under.get(key); }
  has(key: string): boolean { return super.has(key) || (!this.gone.has(key) && this.under.has(key)); }
  delete(key: string): boolean { this.gone.add(key); return super.delete(key); }
}

// The properties that toggle: each style level whose value differs from docDefaults flips it.
const TOGGLES = ['bold', 'boldCs', 'italic', 'italicCs', 'strike', 'outline', 'shadow', 'hidden'] as const;

// What Word sets a file by whose styles leave out w:rPrDefault or w:pPrDefault (measured in its
// PDFs): 12pt Aptos, 8pt after a paragraph, lines at 278/240.
const WORD_RUN: RunProps = { font: 'Aptos', sizeHalfPt: 24 };
const WORD_SPACING: ParaSpacing = { after: 160, line: 278, lineRule: 'auto' };

export class DocxStyles {
  base: DocxStyles = this; // the file's styles as they stand, where this is a table's view of them
  ownFile = false; // written by this editor: a replaced level's own start counts, a picture run's size too
  private tableRun: RunProps | null = null; // that table style's run properties
  private defaultsRun: RunProps = { sizeHalfPt: 20 }; // Word's size where no w:sz is set: 10pt
  private ownRun = new Map<string, RunProps>(); // styleId → own w:rPr
  private basedOn = new Map<string, string | null>();
  private next = new Map<string, string | null>(); // w:next
  private memoOwn = new Map<string, RunProps>();
  private styleNum = new Map<string, { numId: number; ilvl: number }>();
  private ownNumId = new Map<string, number>(); // style's own w:numPr/w:numId
  private startOverrides = new Map<string, number>(); // `numId:ilvl` → w:startOverride
  private ownIlvl = new Map<string, number>(); // style's own w:numPr/w:ilvl
  private ownOutline = new Map<string, number>(); // style's own w:outlineLvl (heading marker)
  private ownAlign = new Map<string, string>(); // style's own w:pPr/w:jc
  private ownSpacing = new Map<string, ParaSpacing>(); // style's own w:pPr/w:spacing
  private ownIndentTwip = new Map<string, number>(); // style's own w:pPr/w:ind left
  private ownRightTwip = new Map<string, number>(); // style's own w:pPr/w:ind right
  private ownFirstTwip = new Map<string, number>(); // w:ind firstLine, or minus w:hanging
  private ownHangingTwip = new Map<string, number>(); // style's own w:pPr/w:ind hanging
  private paraStyleNames = new Map<string, string>(); // paragraph styleId → w:name
  private charStyleNames = new Map<string, string>(); // character styleId → w:name
  private tableStyleNames = new Map<string, string>(); // table styleId → w:name
  private defaultParaStyle: string | null = null; // the w:default="1" paragraph style
  private defaultsAlign: string | null = null; // docDefaults w:pPrDefault/w:jc
  private defaultsSpacing: ParaSpacing = {}; // docDefaults w:pPrDefault/w:spacing
  private ownWidow = new Map<string, boolean>(); // style's own w:pPr/w:widowControl
  private ownContextual = new Map<string, boolean>(); // style's own w:pPr/w:contextualSpacing
  private ownKeepNext = new Map<string, boolean>(); // style's own w:pPr/w:keepNext
  private ownKeepLines = new Map<string, boolean>(); // style's own w:pPr/w:keepLines
  private hidden = new Set<string>(); // styles kept out of the style list (w:semiHidden, w:hidden)
  private custom = new Set<string>(); // styles marked w:customStyle
  private styleEls = new Map<string, Element>();
  private linked = new Set<string>(); // styles that are one half of a w:link pair
  private ownBreakBefore = new Map<string, boolean>(); // style's own w:pPr/w:pageBreakBefore
  private ownBidi = new Map<string, boolean>(); // style's own w:pPr/w:bidi
  private defaultsBidi: boolean | null = null; // docDefaults w:pPrDefault/w:bidi
  private ownTabs = new Map<string, Element>(); // style's own w:pPr/w:tabs
  private ownParaRaw = new Map<string, string>(); // style's own properties nobody draws (docxParaRaw.ts)
  private defaultsParaRaw: string | null = null; // docDefaults' ones
  private ownFrame = new Map<string, FramePr>(); // style's own w:pPr/w:framePr, its attributes
  private ownCellMar = new Map<string, Element>(); // table style's own w:tblPr/w:tblCellMar
  private ownBidiVisual = new Map<string, Element>(); // table style's own w:tblPr/w:bidiVisual
  private ownTblInd = new Map<string, Element>(); // table style's own w:tblPr/w:tblInd
  private ownTblJc = new Map<string, Element>(); // table style's own w:tblPr/w:jc
  private ownTblBorders = new Map<string, Element>(); // table style's own w:tblPr/w:tblBorders
  private ownPBdr = new Map<string, Element>(); // style's own w:pPr/w:pBdr (rule lines)
  private ownParaShd = new Map<string, Element>(); // style's own w:pPr/w:shd (colored field)
  private ownCond = new Map<string, Map<string, Element>>(); // table styleId → w:type → w:tblStylePr
  private ownTcPr = new Map<string, Element>(); // table style's own w:tcPr (whole table)
  private ownTrPr = new Map<string, Element>(); // … and w:trPr
  private ownBandSize = new Map<string, { row: number; col: number }>(); // w:tblStyle*BandSize
  private defaultsWidow: boolean | null = null; // docDefaults w:pPrDefault/w:widowControl
  private numToAbstract = new Map<string, string>();
  private abstractLevels = new Map<string, Map<number, LevelDef>>();
  private numLevels = new Map<string, Map<number, LevelDef>>(); // numId → the levels it replaces (w:lvlOverride/w:lvl)
  private numStyleNames = new Map<string, string>(); // numbering styleId → display name
  private abstractStyleLink = new Map<string, string>();    // abstract → its own numbering style (w:styleLink)
  private abstractNumStyleLink = new Map<string, string>(); // abstract → the style it defers to (w:numStyleLink)
  private plainListAbstracts = new Set<string>(); // abstracts typed hybridMultilevel/singleLevel
  private minorFont?: string; // theme1.xml body font (e.g. Calibri)
  private majorFont?: string; // theme1.xml heading font (e.g. Calibri Light)

  // Resolves a w14 effect's colour against the theme (parseRunProps).
  readonly colorOf?: (holder: Element) => string | undefined;

  constructor(stylesDoc: Document | null, numberingDoc: Document | null, themeDoc: Document | null = null, colorOf?: (holder: Element) => string | undefined, readonly fixedAuto = false) {
    this.colorOf = colorOf;
    autoSpacing = fixedAuto ? FIXED_AUTO : HTML_AUTO;
    this.parseStyles(stylesDoc ?? new DOMParser().parseFromString(`<w:styles xmlns:w="${W}"/>`, 'application/xml'));
    if (themeDoc) this.parseTheme(themeDoc);
    if (this.minorFont && this.defaultsRun.font === WORD_RUN.font) delete this.defaultsRun.font;
    if (numberingDoc) this.parseNumbering(numberingDoc);
  }

  private parseTheme(doc: Document): void {
    const latin = (scheme: string) => {
      const font = doc.getElementsByTagNameNS(A, scheme)[0];
      const typeface = font?.getElementsByTagNameNS(A, 'latin')[0]?.getAttribute('typeface');
      return typeface || undefined;
    };
    this.minorFont = latin('minorFont');
    this.majorFont = latin('majorFont');
  }

  themeFont(kind: 'minor' | 'major'): string | undefined {
    return kind === 'major' ? this.majorFont : this.minorFont;
  }

  private parseStyles(doc: Document): void {
    const defs = doc.getElementsByTagNameNS(W, 'docDefaults')[0];
    const own = (name: string) => defs?.getElementsByTagNameNS(W, name)[0];
    const rDef = own('rPrDefault'), pDef = own('pPrDefault');
    // Where a file leaves one out Word lays it out with its own; one present but empty is the format's.
    this.defaultsRun = rDef ? { sizeHalfPt: 20, ...parseRunProps(rDef.getElementsByTagNameNS(W, 'rPr')[0], this.colorOf) } : { ...WORD_RUN };
    const pPr = pDef ? pDef.getElementsByTagNameNS(W, 'pPr')[0] : null;
    if (!pDef) this.defaultsSpacing = { ...WORD_SPACING };
    else if (pPr) {
      const ddJc = firstChild(pPr, 'jc');
      if (ddJc) this.defaultsAlign = wVal(ddJc);
      const ddBidi = pPr.getElementsByTagNameNS(W, 'bidi')[0];
      if (ddBidi) this.defaultsBidi = toggle(ddBidi);
      const ddSp = firstChild(pPr, 'spacing');
      if (ddSp) this.defaultsSpacing = readSpacing(ddSp);
      const ddWc = firstChild(pPr, 'widowControl');
      if (ddWc) this.defaultsWidow = toggle(ddWc);
      this.defaultsParaRaw = readParaRaw(pPr);
    }
    this.readStyles(Array.from(doc.getElementsByTagNameNS(W, 'style')));
    // A file flagging no default style means the one Word names "Normal".
    if (!this.defaultParaStyle && this.ownRun.has('Normal')) this.defaultParaStyle = 'Normal';
    // docDefaults hold for a paragraph of no style too: an empty default style carries them.
    if (!this.defaultParaStyle) {
      const normal = doc.createElementNS(W, 'w:style'), name = doc.createElementNS(W, 'w:name');
      for (const [k, v] of [['type', 'paragraph'], ['default', '1'], ['styleId', 'Normal']]) normal.setAttributeNS(W, `w:${k}`, v);
      name.setAttributeNS(W, 'w:val', 'Normal');
      normal.append(name);
      this.readStyles([normal]);
    }
  }

  // The w:style elements, or a table style's w:tblStylePr as a style of its own named `areaId`.
  private readStyles(styles: Element[], areaId?: string): void {
    for (const style of styles) {
      const id = areaId ?? style.getAttributeNS(W, 'styleId');
      if (!id) continue;
      this.basedOn.set(id, firstChild(style, 'basedOn') ? wVal(firstChild(style, 'basedOn')!) : null);
      if (['semiHidden', 'hidden'].some((n) => { const el = firstChild(style, n); return el && toggle(el); })) this.hidden.add(id);
      if (/^(1|true|on)$/.test(style.getAttributeNS(W, 'customStyle') ?? '')) this.custom.add(id);
      if (firstChild(style, 'link')) this.linked.add(id);
      if (!areaId) this.styleEls.set(id, style);
      this.next.set(id, firstChild(style, 'next') ? wVal(firstChild(style, 'next')!) : null);
      this.ownRun.set(id, parseRunProps(firstChild(style, 'rPr'), this.colorOf));
      if (style.getAttributeNS(W, 'type') === 'paragraph' && (style.getAttributeNS(W, 'default') === '1' || style.getAttributeNS(W, 'default') === 'true')) {
        this.defaultParaStyle = id;
      }
      const ppr = firstChild(style, 'pPr');
      const numPr = ppr && firstChild(ppr, 'numPr');
      if (numPr) {
        const np = readNumPr(numPr);
        if (np) this.styleNum.set(id, np);
        const n = firstChild(numPr, 'numId'), l = firstChild(numPr, 'ilvl');
        const numId = n ? parseInt(wVal(n) ?? '', 10) : NaN, ilvl = l ? parseInt(wVal(l) ?? '', 10) : NaN;
        if (Number.isFinite(numId)) this.ownNumId.set(id, numId);
        if (Number.isFinite(ilvl)) this.ownIlvl.set(id, ilvl);
      }
      const ol = ppr && firstChild(ppr, 'outlineLvl');
      if (ol) { const n = parseInt(wVal(ol) ?? '', 10); if (Number.isFinite(n)) this.ownOutline.set(id, n); }
      const jc = ppr && firstChild(ppr, 'jc');
      if (jc) { const v = wVal(jc); if (v) this.ownAlign.set(id, v); }
      const sp = ppr && firstChild(ppr, 'spacing');
      if (sp) this.ownSpacing.set(id, readSpacing(sp));
      const wc = ppr && firstChild(ppr, 'widowControl');
      if (wc) this.ownWidow.set(id, toggle(wc));
      const cs = ppr && firstChild(ppr, 'contextualSpacing');
      if (cs) this.ownContextual.set(id, toggle(cs));
      const kn = ppr && firstChild(ppr, 'keepNext');
      if (kn) this.ownKeepNext.set(id, toggle(kn));
      const kl = ppr && firstChild(ppr, 'keepLines');
      if (kl) this.ownKeepLines.set(id, toggle(kl));
      const pb = ppr && firstChild(ppr, 'pageBreakBefore');
      if (pb) this.ownBreakBefore.set(id, toggle(pb));
      const bd = ppr && firstChild(ppr, 'bidi');
      if (bd) this.ownBidi.set(id, toggle(bd));
      const tabs = ppr && firstChild(ppr, 'tabs');
      if (tabs) this.ownTabs.set(id, tabs);
      const frame = ppr && firstChild(ppr, 'framePr');
      const framePr = frame && normalizeFramePr(Object.fromEntries(FRAME_PR_KEYS.map((k) => [k, frame.getAttributeNS(W, k)])));
      if (framePr) this.ownFrame.set(id, framePr);
      const raw = readParaRaw(ppr);
      if (raw) this.ownParaRaw.set(id, raw);
      const ind = ppr && firstChild(ppr, 'ind');
      if (ind) {
        const left = parseInt(ind.getAttributeNS(W, 'left') ?? ind.getAttributeNS(W, 'start') ?? '', 10);
        if (Number.isFinite(left)) this.ownIndentTwip.set(id, left);
        const right = parseInt(ind.getAttributeNS(W, 'right') ?? ind.getAttributeNS(W, 'end') ?? '', 10);
        if (Number.isFinite(right)) this.ownRightTwip.set(id, right);
        const hanging = parseInt(ind.getAttributeNS(W, 'hanging') ?? '', 10);
        if (Number.isFinite(hanging)) this.ownHangingTwip.set(id, hanging);
        const firstLine = parseInt(ind.getAttributeNS(W, 'firstLine') ?? '', 10);
        if (Number.isFinite(hanging)) this.ownFirstTwip.set(id, -hanging);
        else if (Number.isFinite(firstLine)) this.ownFirstTwip.set(id, firstLine);
      }
      const pBdr = ppr && firstChild(ppr, 'pBdr');
      if (pBdr) this.ownPBdr.set(id, pBdr);
      const paraShd = ppr && firstChild(ppr, 'shd');
      if (paraShd) this.ownParaShd.set(id, paraShd);
      const tblPr = firstChild(style, 'tblPr');
      const cellMar = tblPr && firstChild(tblPr, 'tblCellMar');
      if (cellMar) this.ownCellMar.set(id, cellMar);
      const bidiVisual = tblPr && firstChild(tblPr, 'bidiVisual');
      if (bidiVisual) this.ownBidiVisual.set(id, bidiVisual);
      const tblInd = tblPr && firstChild(tblPr, 'tblInd');
      if (tblInd) this.ownTblInd.set(id, tblInd);
      const tblJc = tblPr && firstChild(tblPr, 'jc');
      if (tblJc) this.ownTblJc.set(id, tblJc);
      const tblBorders = tblPr && firstChild(tblPr, 'tblBorders');
      if (tblBorders) this.ownTblBorders.set(id, tblBorders);
      const tcPr = firstChild(style, 'tcPr');
      if (tcPr) this.ownTcPr.set(id, tcPr);
      const trPr = firstChild(style, 'trPr');
      if (trPr) this.ownTrPr.set(id, trPr);
      const conds = Array.from(style.children).filter((c) => c.namespaceURI === W && c.localName === 'tblStylePr');
      if (conds.length) {
        const m = new Map<string, Element>();
        for (const c of conds) { const t = c.getAttributeNS(W, 'type'); if (t) m.set(t, c); }
        this.ownCond.set(id, m);
      }
      const bandSize = (name: string) => {
        const el = tblPr && firstChild(tblPr, name);
        const n = parseInt((el && wVal(el)) ?? '', 10);
        return Number.isFinite(n) && n > 0 ? n : 0;
      };
      const rowBand = bandSize('tblStyleRowBandSize'), colBand = bandSize('tblStyleColBandSize');
      if (rowBand || colBand) this.ownBandSize.set(id, { row: rowBand, col: colBand });
      const kind = style.getAttributeNS(W, 'type');
      if (kind === 'paragraph' || kind === 'character' || kind === 'table' || kind === 'numbering') {
        const nameEl = firstChild(style, 'name');
        const name = (nameEl && wVal(nameEl)) || id;
        if (kind === 'paragraph') this.paraStyleNames.set(id, name);
        else if (kind === 'table') this.tableStyleNames.set(id, name);
        else if (kind === 'numbering') this.numStyleNames.set(id, name);
        else this.charStyleNames.set(id, name);
      }
    }
  }

  // The styles as a cell's paragraphs see them: every paragraph style's chain runs on into
  // the table style (its areas over it), which ranks under all of them and over docDefaults.
  inTableStyle(styleId: string | null | undefined, areas: Element[], sizeAndAlignYield: boolean): DocxStyles {
    return styleId && this.tableStyleNames.has(styleId) ? this.over(styleId, areas, sizeAndAlignYield) : this.base;
  }
  /** The styles as a shape's text sees them: the w:rPr in `area` ranks as a table style's does. */
  inShapeStyle(area: Element): DocxStyles { return this.base.over(null, [area], false); }

  private over(styleId: string | null, areas: Element[], sizeAndAlignYield: boolean): DocxStyles {
    const view: DocxStyles = Object.assign(Object.create(DocxStyles.prototype), this.base, { base: this.base, memoOwn: new Map() });
    for (const [key, value] of Object.entries(view)) {
      if (value instanceof Map && (/^own[A-Z]/.test(key) || key === 'basedOn' || key === 'next' || key === 'styleNum')) Object.assign(view, { [key]: new OverlayMap(value) });
    }
    let layer = styleId as string;
    areas.forEach((area, i) => {
      const id = `\0area${i}`;
      view.readStyles([area], id);
      view.basedOn.set(id, layer);
      layer = id;
    });
    // A table style does not number its cells here.
    for (let s: string | null = layer; s && view.ownNumId.get(s) !== 0; s = view.basedOn.get(s) ?? null) view.ownNumId.set(s, 0);
    view.tableRun = view.styleOwn(layer);
    // What the default style repeats of docDefaults is not its own. With
    // overrideTableStyleFontSizeAndJustification off its 12pt and left give way too; Word
    // keeps its 11pt, unlike [MS-DOCX] says.
    const def = this.base.defaultParaStyle;
    if (def) {
      const own = Object.fromEntries(Object.entries(view.ownRun.get(def) ?? {}).filter(([k, v]) => v !== this.defaultsRun[k as keyof RunProps])) as RunProps;
      if (sizeAndAlignYield) {
        for (const k of ['sizeHalfPt', 'sizeCsHalfPt'] as const) if (view.tableRun[k] != null && own[k] === 24) delete own[k];
        if (/^(left|start)$/.test(view.ownAlign.get(def) ?? '') && view.styleAlign(layer) != null) view.ownAlign.delete(def);
      }
      view.ownRun.set(def, own);
    }
    for (const id of this.base.paraStyleNames.keys()) if (!this.base.paraStyleNames.has(this.base.basedOn.get(id) ?? '')) view.basedOn.set(id, layer);
    view.memoOwn.clear();
    view.defaultParaStyle ??= layer;
    return view;
  }

  // Paragraph styles defined in the file: display name and parent, for the style registry.
  namedParagraphStyles(): Map<string, { name: string; basedOn: string | null; next: string | null }> {
    const out = new Map<string, { name: string; basedOn: string | null; next: string | null }>();
    for (const [id, name] of this.paraStyleNames) out.set(id, { name, basedOn: this.basedOn.get(id) ?? null, next: this.next.get(id) ?? null });
    return out;
  }

  // The style's own w:basedOn, i.e. the parent the registry gives it in place of the
  // built-in's (collectStyleSheet). Null where the file declares neither.
  styleBasedOn(styleId: string | null): string | null {
    return (styleId && this.base.basedOn.get(styleId)) ?? null;
  }

  // Character styles defined in the file (w:type="character"), for the style registry.
  // Word's "Strong" is the registry's Strong Emphasis (the export writes it so too).
  namedCharacterStyles(): Map<string, string> {
    return new Map([...this.charStyleNames].map(([id, name]) => [id, name === 'Strong' ? 'Strong Emphasis' : name]));
  }

  // A w:tblStyle id → the style's display name (the id itself when it declares none).
  tableStyleName(id: string | null | undefined): string | null {
    if (!id) return null;
    return this.tableStyleNames.get(id) ?? id;
  }

  // The style's effective left indent (twips) along the basedOn chain.
  styleIndentTwip(styleId: string | null | undefined, seen = new Set<string>()): number | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const own = this.ownIndentTwip.get(styleId);
    if (own != null) return own;
    return this.styleIndentTwip(this.basedOn.get(styleId) ?? null, seen);
  }

  // The style's effective right indent (twips) along the basedOn chain.
  styleRightTwip(styleId: string | null | undefined, seen = new Set<string>()): number | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const own = this.ownRightTwip.get(styleId);
    if (own != null) return own;
    return this.styleRightTwip(this.basedOn.get(styleId) ?? null, seen);
  }

  // The style's first-line offset (twips, negative = hanging) along the basedOn chain.
  styleFirstLineTwip(styleId: string | null | undefined, seen = new Set<string>()): number | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const own = this.ownFirstTwip.get(styleId);
    if (own != null) return own;
    return this.styleFirstLineTwip(this.basedOn.get(styleId) ?? null, seen);
  }

  // The indent the style chain gives a paragraph it numbers: only the styles from this
  // one down to the one that brings the numbering outrank the level (probed in LibreOffice).
  numberedStyleIndent(styleId: string | null | undefined): { left: number | null; first: number | null } {
    let left: number | undefined, first: number | undefined;
    const seen = new Set<string>();
    for (let s = styleId ?? null; s && !seen.has(s); s = this.basedOn.get(s) ?? null) {
      seen.add(s);
      left ??= this.ownIndentTwip.get(s);
      first ??= this.ownFirstTwip.get(s);
      if (this.ownNumId.has(s)) break;
    }
    return { left: left ?? null, first: first ?? null };
  }

  styleHangingTwip(styleId: string | null | undefined, seen = new Set<string>()): number | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const own = this.ownHangingTwip.get(styleId);
    if (own != null) return own;
    return this.styleHangingTwip(this.basedOn.get(styleId) ?? null, seen);
  }

  // The style Word applies when a paragraph names none.
  get defaultSizeHalfPt(): number { return this.defaultsRun.sizeHalfPt!; } // docDefaults' size
  defaultParagraphStyle(): string | null {
    return this.defaultParaStyle;
  }

  private parseNumbering(doc: Document): void {
    unwrapNumFmt(doc.documentElement);
    for (const abs of Array.from(doc.getElementsByTagNameNS(W, 'abstractNum'))) {
      const id = abs.getAttributeNS(W, 'abstractNumId');
      if (!id) continue;
      this.abstractLevels.set(id, readLevels(Array.from(abs.getElementsByTagNameNS(W, 'lvl')), (kind) => this.themeFont(kind)));
      const sl = firstChild(abs, 'styleLink');
      if (sl) { const v = wVal(sl); if (v) this.abstractStyleLink.set(id, v); }
      const nsl = firstChild(abs, 'numStyleLink');
      if (nsl) { const v = wVal(nsl); if (v) this.abstractNumStyleLink.set(id, v); }
      const mlt = firstChild(abs, 'multiLevelType');
      if (mlt && /^(hybridMultilevel|singleLevel)$/.test(wVal(mlt) ?? '')) this.plainListAbstracts.add(id);
    }
    for (const num of Array.from(doc.getElementsByTagNameNS(W, 'num'))) {
      const numId = num.getAttributeNS(W, 'numId');
      const absId = firstChild(num, 'abstractNumId');
      if (numId && absId) this.numToAbstract.set(numId, wVal(absId) ?? '');
      const overrides = Array.from(num.children).filter((c) => c.localName === 'lvlOverride');
      const own = readLevels(overrides.flatMap((o) => firstChild(o, 'lvl') ?? []), (kind) => this.themeFont(kind));
      if (numId && own.size) this.numLevels.set(numId, own);
      for (const o of overrides) {
        const so = firstChild(o, 'startOverride');
        const v = so ? parseInt(wVal(so) ?? '', 10) : NaN;
        if (numId && Number.isFinite(v)) this.startOverrides.set(`${numId}:${o.getAttributeNS(W, 'ilvl') || 0}`, v);
      }
    }
  }

  // Chain-resolved own run props (basedOn root → leaf), without the docDefaults baseline.
  styleOwn(styleId: string | null | undefined): RunProps {
    if (!styleId) return {};
    const memo = this.memoOwn.get(styleId);
    if (memo) return memo;
    this.memoOwn.set(styleId, {}); // break basedOn cycles
    const parent = this.basedOn.get(styleId) ?? null;
    const base = parent ? this.styleOwn(parent) : {};
    const merged = mergeRunProps(base, this.ownRun.get(styleId) ?? {});
    this.memoOwn.set(styleId, merged);
    return merged;
  }

  // A paragraph's run baseline: docDefaults ← its paragraph style's basedOn chain. With no
  // w:pStyle the w:default="1" paragraph style (Word's "Normal") applies — it usually
  // carries the document's real body font, which docDefaults alone gets wrong.
  paragraphRun(pStyleId: string | null | undefined): RunProps {
    const run = mergeRunProps(this.defaultsRun, this.styleOwn(pStyleId ?? this.defaultParaStyle));
    if (this.tableRun) {
      const table = this.tableRun, para = this.base.styleOwn(pStyleId ?? this.base.defaultParaStyle);
      for (const k of TOGGLES) {
        if (table[k] == null || para[k] == null || (k === 'strike' && (table.doubleStrike || para.doubleStrike))) continue;
        run[k] = (table[k] !== para[k]) !== !!this.defaultsRun[k];
      }
      // All caps and small caps are a toggle each, the small ones showing where both are on.
      if (table.caps && para.caps != null) run.caps = table.caps === para.caps ? false : para.caps ? 'smallCaps' : table.caps;
    }
    return run;
  }

  // w:numId and w:ilvl each inherit along the w:basedOn chain on their own; a level the
  // chain leaves open is the one whose w:pStyle names the style, else level 0. Word
  // numbers nothing from a style whose level is linked to another one outside the chain.
  styleNumPr(styleId: string | null | undefined): { numId: number; ilvl: number } | null {
    let numId: number | undefined, ilvl: number | undefined;
    const seen = new Set<string>();
    for (let s = styleId ?? null; s && !seen.has(s); s = this.basedOn.get(s) ?? null) {
      seen.add(s);
      numId ??= this.ownNumId.get(s);
      ilvl ??= this.ownIlvl.get(s);
    }
    if (numId == null) return null;
    if (ilvl == null) {
      for (let l = 0; l < 9 && styleId; l++) if (this.level(numId, l).pStyle === styleId) ilvl = l;
    }
    const linked = this.level(numId, ilvl ?? 0).pStyle;
    if (linked && !seen.has(linked) && this.base.paraStyleNames.has(linked)) return null;
    return { numId, ilvl: ilvl ?? 0 };
  }

  // The style's effective outline level (w:outlineLvl) along the w:basedOn chain. 0–8
  // marks a heading (Heading1 = 0); the standard, locale-independent heading signal.
  styleOutlineLvl(styleId: string | null | undefined, seen = new Set<string>()): number | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const own = this.ownOutline.get(styleId);
    if (own != null) return own;
    return this.styleOutlineLvl(this.basedOn.get(styleId) ?? null, seen);
  }

  // The level of a built-in heading style. Its w:name says which, the id is a mere handle: beside
  // somebody's own "Heading1" Word gives "heading 1" the id Heading10. The id counts, or a name
  // without the space, only where no style has the level's name.
  headingStyleLevel(styleId: string | null | undefined): number | null {
    if (!styleId) return null;
    const names = this.base.paraStyleNames, name = names.get(styleId) ?? '';
    const own = /^heading (10|[1-9])$/i.exec(name);
    if (own) return Number(own[1]);
    const loose = /^Heading\s?(10|[1-9])$/i.exec(styleId) ?? /^heading(10|[1-9])$/i.exec(name);
    if (!loose) return null;
    this.base.headingNames ??= new Set([...names.values()].map((n) => n.toLowerCase()));
    return this.base.headingNames.has(`heading ${loose[1]}`) ? null : Number(loose[1]);
  }
  private headingNames: Set<string> | null = null;

  // The id of the paragraph style a field names by w:name or id, else null.
  namedStyleId(name: string): string | null {
    const want = name.trim().toLowerCase();
    const all = [...this.paraStyleNames];
    const found = all.find(([, n]) => n.toLowerCase() === want) ?? all.find(([id]) => id.toLowerCase() === want);
    if (found) return found[0];
    return null;
  }

  // The style's own w:jc, nearest along the w:basedOn chain (null if none in the chain).
  private styleAlign(styleId: string | null | undefined, seen = new Set<string>()): string | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const own = this.ownAlign.get(styleId);
    if (own != null) return own;
    return this.styleAlign(this.basedOn.get(styleId) ?? null, seen);
  }

  // w:widowControl along the w:basedOn chain, then the default style, then docDefaults.
  // Absent everywhere is OOXML's implied "on".
  paragraphWidowControl(pStyleId: string | null | undefined): boolean {
    const own = this.styleWidow(pStyleId);
    if (own != null) return own;
    if (this.defaultParaStyle && this.defaultParaStyle !== pStyleId) {
      const def = this.styleWidow(this.defaultParaStyle);
      if (def != null) return def;
    }
    return this.defaultsWidow ?? true;
  }

  // w:tabs along the w:basedOn chain (direct w:pPr/w:tabs is read and wins in the
  // caller). The nearest declaration is taken whole — Word merges a style's stops with
  // the paragraph's, which no document here has needed.
  paragraphTabs(styleId: string | null | undefined, seen = new Set<string>()): TabStop[] {
    if (!styleId || seen.has(styleId)) return [];
    seen.add(styleId);
    const base = this.paragraphTabs(this.basedOn.get(styleId) ?? null, seen);
    const own = this.ownTabs.get(styleId);
    return own ? applyTabs(base, own) : base;
  }

  // The carried properties of the style's chain and docDefaults (docxParaRaw.ts); `own` those
  // the style states beyond its parents, docDefaults' going with the default style.
  paragraphRaw(styleId: string | null | undefined, seen = new Set<string>()): string | null {
    if (!styleId || seen.has(styleId)) return this.defaultsParaRaw;
    seen.add(styleId);
    return mergeParaRaw(this.paragraphRaw(this.basedOn.get(styleId) ?? null, seen), this.ownParaRaw.get(styleId) ?? null);
  }
  paragraphOwnRaw(styleId: string): string | null {
    const above = this.paragraphRaw(this.basedOn.get(styleId) ?? null, new Set([styleId]));
    const own = withoutUsualParaRaw(this.ownParaRaw.get(styleId) ?? null, above);
    return styleId === this.defaultParaStyle ? mergeParaRaw(this.defaultsParaRaw, own) : own;
  }

  // The style's own paragraph frame (w:framePr), as the file states it.
  paragraphOwnFramePr(styleId: string | null | undefined): FramePr | null {
    return (styleId && this.ownFrame.get(styleId)) || null;
  }

  // w:framePr along the w:basedOn chain, the nearest declaration whole.
  paragraphFramePr(styleId: string | null | undefined, seen = new Set<string>()): FramePr | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    return this.ownFrame.get(styleId) ?? this.paragraphFramePr(this.basedOn.get(styleId) ?? null, seen);
  }

  // w:contextualSpacing along the w:basedOn chain: the style drops its own spacing
  // between neighbouring paragraphs that share it (Word's List Paragraph does).
  paragraphContextualSpacing(styleId: string | null | undefined, seen = new Set<string>()): boolean {
    if (!styleId || seen.has(styleId)) return false;
    seen.add(styleId);
    const own = this.ownContextual.get(styleId);
    if (own != null) return own;
    return this.paragraphContextualSpacing(this.basedOn.get(styleId) ?? null, seen);
  }

  definesParagraphStyle(styleId: string): boolean {
    return this.paraStyleNames.has(styleId);
  }

  // w:keepNext along the w:basedOn chain — Word's heading styles all carry it.
  paragraphKeepNext(styleId: string | null | undefined, seen = new Set<string>()): boolean {
    if (!styleId || seen.has(styleId)) return false;
    seen.add(styleId);
    const own = this.ownKeepNext.get(styleId);
    if (own != null) return own;
    return this.paragraphKeepNext(this.basedOn.get(styleId) ?? null, seen);
  }

  // w:pageBreakBefore along the w:basedOn chain: a chapter style often inherits it.
  paragraphPageBreakBefore(styleId: string | null | undefined, seen = new Set<string>()): boolean {
    if (!styleId || seen.has(styleId)) return false;
    seen.add(styleId);
    const own = this.ownBreakBefore.get(styleId);
    if (own != null) return own;
    return this.paragraphPageBreakBefore(this.basedOn.get(styleId) ?? null, seen);
  }

  // w:keepLines along the same chain (Word's heading styles carry this one too).
  paragraphKeepLines(styleId: string | null | undefined, seen = new Set<string>()): boolean {
    if (!styleId || seen.has(styleId)) return false;
    seen.add(styleId);
    const own = this.ownKeepLines.get(styleId);
    if (own != null) return own;
    return this.paragraphKeepLines(this.basedOn.get(styleId) ?? null, seen);
  }

  // w:bidi — the style's base direction, the document defaults' where its chain has none.
  // null = nothing declares one, so the section's holds.
  paragraphBidi(styleId: string | null | undefined, seen = new Set<string>()): boolean | null {
    if (!styleId || seen.has(styleId)) return this.defaultsBidi;
    seen.add(styleId);
    const own = this.ownBidi.get(styleId);
    if (own != null) return own;
    return this.paragraphBidi(this.basedOn.get(styleId) ?? null, seen);
  }

  // w:jc as the physical edge the editor stores. In a w:bidi paragraph Word reads left
  // and start as the leading edge, the right one, and right and end as the left one.
  static physicalJc(jc: string | null, bidi: boolean): string | null {
    const edge = jc === 'right' || jc === 'end' ? 'right' : jc === 'left' || jc === 'start' ? 'left' : jc;
    if (!bidi || (edge !== 'left' && edge !== 'right')) return edge;
    return edge === 'left' ? 'right' : 'left';
  }

  private styleWidow(styleId: string | null | undefined, seen = new Set<string>()): boolean | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const own = this.ownWidow.get(styleId);
    if (own != null) return own;
    return this.styleWidow(this.basedOn.get(styleId) ?? null, seen);
  }

  // Effective paragraph alignment from styles only (direct w:pPr/w:jc is read and wins in
  // the caller): the pStyle's basedOn chain, else the default paragraph style, else
  // docDefaults. Lets a paragraph inheriting justify from its style keep it. null = unset.
  paragraphAlign(pStyleId: string | null | undefined): string | null {
    const own = this.styleAlign(pStyleId);
    if (own != null) return own;
    if (this.defaultParaStyle && this.defaultParaStyle !== pStyleId) {
      const def = this.styleAlign(this.defaultParaStyle);
      if (def != null) return def;
    }
    return this.defaultsAlign;
  }

  // The style's effective spacing along the w:basedOn chain (root → leaf, leaf wins per
  // attribute).
  private styleSpacing(styleId: string | null | undefined, seen = new Set<string>()): ParaSpacing {
    if (!styleId || seen.has(styleId)) return {};
    seen.add(styleId);
    const base = this.styleSpacing(this.basedOn.get(styleId) ?? null, seen);
    return { ...base, ...(this.ownSpacing.get(styleId) ?? {}) };
  }

  // Effective paragraph spacing from styles only (direct w:pPr/w:spacing wins in the caller):
  // docDefaults ← the pStyle's basedOn chain, or the default paragraph style when
  // there is no w:pStyle. An attribute no layer sets is Word's implied 0 (blockAttrs).
  paragraphSpacing(pStyleId: string | null | undefined): ParaSpacing {
    return { ...this.defaultsSpacing, ...this.styleSpacing(pStyleId ?? this.defaultParaStyle) };
  }

  // The table style's own w:tblCellMar along the w:basedOn chain (leaf wins). The
  // element itself, so the caller reads whichever sides it declares.
  tableCellMar(styleId: string | null | undefined, seen = new Set<string>()): Element | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    return this.ownCellMar.get(styleId) ?? this.tableCellMar(this.basedOn.get(styleId) ?? null, seen);
  }

  // The nearest w:tblInd of a table style's w:tblPr along the chain.
  tableInd(styleId: string | null | undefined, seen = new Set<string>()): Element | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    return this.ownTblInd.get(styleId) ?? this.tableInd(this.basedOn.get(styleId) ?? null, seen);
  }

  // The nearest w:jc of a table style's w:tblPr along the chain.
  tableJc(styleId: string | null | undefined, seen = new Set<string>()): Element | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    return this.ownTblJc.get(styleId) ?? this.tableJc(this.basedOn.get(styleId) ?? null, seen);
  }

  // The nearest w:bidiVisual of a table style's w:tblPr along the chain: a table without
  // its own takes its direction from there.
  tableBidiVisual(styleId: string | null | undefined, seen = new Set<string>()): Element | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    return this.ownBidiVisual.get(styleId) ?? this.tableBidiVisual(this.basedOn.get(styleId) ?? null, seen);
  }

  // Every w:tblBorders along the w:basedOn chain, leaf first. The sides merge one by one,
  // so the caller takes each from the nearest style that declares it.
  tableBorders(styleId: string | null | undefined, seen = new Set<string>()): Element[] {
    if (!styleId || seen.has(styleId)) return [];
    seen.add(styleId);
    const own = this.ownTblBorders.get(styleId);
    const rest = this.tableBorders(this.basedOn.get(styleId) ?? null, seen);
    return own ? [own, ...rest] : rest;
  }

  // Every w:pPr/w:pBdr along the w:basedOn chain, leaf first — a paragraph style's rule
  // lines, which the registry renders like any other style property.
  paragraphBorders(styleId: string | null | undefined, seen = new Set<string>()): Element[] {
    if (!styleId || seen.has(styleId)) return [];
    seen.add(styleId);
    const own = this.ownPBdr.get(styleId);
    const rest = this.paragraphBorders(this.basedOn.get(styleId) ?? null, seen);
    return own ? [own, ...rest] : rest;
  }

  // The nearest w:pPr/w:shd along the chain (the paragraph's own background).
  paragraphShading(styleId: string | null | undefined, seen = new Set<string>()): Element | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    return this.ownParaShd.get(styleId) ?? this.paragraphShading(this.basedOn.get(styleId) ?? null, seen);
  }

  // The nearest property of a table style's own w:tcPr along the chain (whole table, under every area).
  tableCellProp(styleId: string | null | undefined, name: string, seen = new Set<string>()): Element | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const tcPr = this.ownTcPr.get(styleId);
    return (tcPr ? firstChild(tcPr, name) : null) ?? this.tableCellProp(this.basedOn.get(styleId) ?? null, name, seen);
  }

  // The nearest property of a table style's own w:trPr along the chain.
  tableRowProp(styleId: string | null | undefined, name: string, seen = new Set<string>()): Element | null {
    if (!styleId || seen.has(styleId)) return null;
    seen.add(styleId);
    const trPr = this.ownTrPr.get(styleId);
    return (trPr ? firstChild(trPr, name) : null) ?? this.tableRowProp(this.basedOn.get(styleId) ?? null, name, seen);
  }

  // The table style's conditional areas (w:tblStylePr) along the w:basedOn chain: Word's
  // "first row", "banded row 1", … each carrying the w:tcPr and w:rPr it paints. A derived
  // style's area lies over its base's, property by property.
  tableConditional(styleId: string | null | undefined, seen = new Set<string>()): Map<string, Element> {
    if (!styleId || seen.has(styleId)) return new Map();
    seen.add(styleId);
    const base = this.tableConditional(this.basedOn.get(styleId) ?? null, seen);
    for (const [type, el] of this.ownCond.get(styleId) ?? []) base.set(type, base.has(type) ? mergeArea(base.get(type)!, el) : el);
    return base;
  }

  // How many rows/columns one band spans (w:tblStyleRowBandSize), 1 where none is declared.
  tableBandSize(styleId: string | null | undefined, seen = new Set<string>()): { row: number; col: number } {
    if (!styleId || seen.has(styleId)) return { row: 1, col: 1 };
    seen.add(styleId);
    const base = this.tableBandSize(this.basedOn.get(styleId) ?? null, seen);
    const own = this.ownBandSize.get(styleId);
    return { row: own?.row || base.row, col: own?.col || base.col };
  }

  // The abstract a numId's levels really live in: a w:numStyleLink abstract carries no
  // levels itself — it defers to the linked numbering style's own numbering. `via` are the
  // numIds on the way there, whose own levels win in that order.
  private resolveNum(numId: number): { abs: string | null; via: number[] } {
    const via: number[] = [];
    const seen = new Set<string>();
    let abs: string | null = null;
    for (let id: number | undefined = numId; id != null;) {
      via.push(id);
      const next: string | undefined = this.numToAbstract.get(String(id));
      if (!next || seen.has(next)) break;
      seen.add(abs = next);
      const linked = this.abstractNumStyleLink.get(next);
      id = linked ? this.styleNum.get(linked)?.numId : undefined;
    }
    return { abs, via };
  }

  // Numbers count per abstract: numIds sharing one count on from each other (probed).
  counterKey(numId: number): string {
    return this.resolveNum(numId).abs ?? `num:${numId}`;
  }

  startOverride(numId: number, ilvl: number): number | null {
    return this.startOverrides.get(`${numId}:${ilvl}`) ?? null;
  }

  // Whether a level a w:num replaces only starts elsewhere than its abstract's.
  private sameButStart(own: LevelDef, abs: string, ilvl: number): boolean {
    const look = (def?: LevelDef) => JSON.stringify({ ...def, start: null });
    return look(own) === look(this.abstractLevels.get(abs)?.get(ilvl));
  }

  level(numId: number, ilvl: number): LevelDef {
    const { abs, via } = this.resolveNum(numId);
    if (!abs) return {};
    for (const id of via) {
      const own = this.numLevels.get(String(id))?.get(ilvl);
      // Word reads no start off a replaced level: only a w:startOverride moves the shared one.
      // EdenText up to 0.18 states a start the user set on the replaced level alone.
      if (own && this.startOverride(id, ilvl) == null) return this.ownFile ? own : { ...own, start: this.abstractLevels.get(abs)?.get(ilvl)?.start ?? own.start };
      if (own && !this.sameButStart(own, abs, ilvl)) return own;
    }
    return this.abstractLevels.get(abs)?.get(ilvl) ?? {};
  }

  // Whether two numIds are one top list: the same count and the same look of its level. The
  // levels below are lists of their own in the editor, each with its look.
  sameList(a: number, b: number): boolean {
    if (a === b) return true;
    return this.counterKey(a) === this.counterKey(b) && JSON.stringify(this.level(a, 0)) === JSON.stringify(this.level(b, 0));
  }

  // A list made with the list tools (hybrid or single level, the level naming no
  // paragraph style): never a heading outline's chapter numbering.
  isPlainList(numId: number, ilvl: number): boolean {
    const { abs } = this.resolveNum(numId);
    return !!abs && this.plainListAbstracts.has(abs) && !this.level(numId, ilvl).pStyle;
  }

  // Numbering styles defined in the file, each with the numbering it names.
  namedNumberingStyles(): { id: string; name: string; numId: number }[] {
    return [...this.numStyleNames].flatMap(([id, name]) => {
      const numId = this.ownNumId.get(id);
      return numId ? [{ id, name, numId }] : [];
    });
  }

  // Marked as its author's own (w:customStyle).
  isCustom(styleId: string): boolean {
    return this.custom.has(styleId);
  }

  isHidden(styleId: string): boolean {
    return this.hidden.has(styleId);
  }

  // What it says of itself that the editor does not use (docxStyleFlags.ts).
  flags(styleId: string, linked: (id: string) => string | undefined): DocxStyleFlags | null {
    const el = this.styleEls.get(styleId);
    return el ? readStyleFlags(el, linked) : null;
  }

  // A character style that is only a paragraph style's other half ("Heading 1 Char").
  isLinked(styleId: string): boolean {
    return this.linked.has(styleId);
  }

  // The named numbering style a numId's abstract belongs to (its own w:styleLink, or
  // the one it defers to via w:numStyleLink); null for a private numbering, as one with
  // levels of its own, other than by their start, is unless the style itself names it.
  numberingStyleOf(numId: number): string | null {
    const abs = this.numToAbstract.get(String(numId));
    if (!abs) return null;
    const styleId = this.abstractNumStyleLink.get(abs) ?? this.abstractStyleLink.get(abs);
    const apart = [...this.numLevels.get(String(numId)) ?? []].some(([l, def]) => !this.sameButStart(def, this.resolveNum(numId).abs ?? '', l));
    if (styleId && apart && this.styleNum.get(styleId)?.numId !== numId) return null;
    return styleId ? this.numStyleNames.get(styleId) ?? styleId : null;
  }
}

// The levels an abstract list states, or a w:num in place of some of its.
function readLevels(els: Element[], themeFont: (kind: 'minor' | 'major') => string | undefined): Map<number, LevelDef> {
  const levels = new Map<number, LevelDef>();
  for (const lvl of els) {
    const ilvl = boundedInt(lvl.getAttributeNS(W, 'ilvl'), 0, 8);
    if (ilvl == null) continue;
    const def: LevelDef = {};
    const fmt = firstChild(lvl, 'numFmt'); def.numFmt = (fmt && (customNumFmt(fmt) ?? wVal(fmt))) ?? 'decimal'; // the default of a level stating none
    // Arabic-Indic digits have no format in Word: a decimal label set right-to-left.
    const lvlRPr = firstChild(lvl, 'rPr'), lvlRtl = lvlRPr && firstChild(lvlRPr, 'rtl');
    if (def.numFmt === 'decimal' && lvlRtl && !/^(0|false|off)$/.test(wVal(lvlRtl) ?? '')) def.numFmt = 'hindiNumbers';
    const txt = firstChild(lvl, 'lvlText'); if (txt) def.lvlText = wVal(txt) ?? undefined;
    const lgl = firstChild(lvl, 'isLgl');
    if (lgl && !/^(0|false|off)$/.test(wVal(lgl) ?? '')) def.legal = true;
    // An absent w:start is 0: LibreOffice numbers such a level from 0 (probed).
    const start = firstChild(lvl, 'start'); const n = start ? parseInt(wVal(start) ?? '', 10) : 0; if (Number.isFinite(n)) def.start = n;
    const ind = firstChild(lvl, 'pPr') && firstChild(firstChild(lvl, 'pPr')!, 'ind');
    if (ind) {
      const l = parseInt(ind.getAttributeNS(W, 'left') ?? ind.getAttributeNS(W, 'start') ?? '', 10);
      if (Number.isFinite(l)) def.leftTwip = l;
      // A first line past the indent is a negative hang, which is how Word writes a
      // label sitting right of the text it labels.
      const h = parseInt(ind.getAttributeNS(W, 'hanging') ?? '', 10);
      const f = parseInt(ind.getAttributeNS(W, 'firstLine') ?? '', 10);
      if (Number.isFinite(h)) def.hangingTwip = h;
      else if (Number.isFinite(f)) def.hangingTwip = -f;
    }
    const suff = firstChild(lvl, 'suff'); if (suff) def.suffix = wVal(suff) ?? undefined;
    const ps = firstChild(lvl, 'pStyle'); if (ps) def.pStyle = wVal(ps) ?? undefined;
    const pb = firstChild(lvl, 'lvlPicBulletId'); if (pb) def.picBulletId = wVal(pb) ?? undefined;
    const rPr = firstChild(lvl, 'rPr'); if (rPr) def.run = parseRunProps(rPr);
    if (def.run?.fontTheme) def.run.font ??= themeFont(def.run.fontTheme);
    const jc = firstChild(lvl, 'lvlJc');
    if (jc && (wVal(jc) === 'right' || wVal(jc) === 'end')) def.rightAligned = true;
    const rf = firstChild(lvl, 'rPr') && firstChild(firstChild(lvl, 'rPr')!, 'rFonts');
    if (rf) { const f = rf.getAttributeNS(W, 'ascii') ?? rf.getAttributeNS(W, 'hAnsi'); if (f) def.bulletFont = f; }
    const carried = carriedLevel(lvl, ilvl, !def.legal && !/^(bullet|none)$/.test(def.numFmt ?? 'none') && wordFmtChar(def.numFmt) === '1');
    if (carried) def.carried = carried;
    levels.set(ilvl, def);
  }
  return levels;
}

function firstChild(el: Element, localName: string): Element | null {
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (c.namespaceURI === W && c.localName === localName) return c;
  return null;
}

// A w:spacing element's present attributes only (omitted ones inherit up the chain).
export function readSpacing(sp: Element): ParaSpacing {
  const num = (name: string) => {
    const v = sp.getAttributeNS(W, name);
    if (v == null) return undefined;
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : undefined;
  };
  // A nonzero *Lines count (hundredths of a line) wins over the twips, as in Word; a line
  // is 12pt, as LibreOffice converts it.
  const lines = (name: string) => { const n = num(name + 'Lines'); return n ? n * 240 / 100 : num(name); };
  const out: ParaSpacing = {};
  const before = lines('before'); if (before != null) out.before = before;
  const after = lines('after'); if (after != null) out.after = after;
  // Automatic spacing replaces the twips.
  for (const side of ['before', 'after'] as const) {
    const auto = sp.getAttributeNS(W, side + 'Autospacing');
    if (auto == null) continue;
    out[`${side}Auto`] = !/^(0|false|off)$/.test(auto);
    if (out[`${side}Auto`]) out[side] = autoSpacing[side];
  }
  const line = num('line'); if (line != null) out.line = line;
  const rule = sp.getAttributeNS(W, 'lineRule'); if (rule) out.lineRule = rule;
  return out;
}

export function readNumPr(numPr: Element): { numId: number; ilvl: number } | null {
  const idEl = firstChild(numPr, 'numId');
  if (!idEl) return null;
  const numId = parseInt(wVal(idEl) ?? '', 10);
  if (!Number.isFinite(numId)) return null;
  const ilvlEl = firstChild(numPr, 'ilvl');
  // w:ilvl ends at 8; a file's deeper one is numbered there.
  const ilvl = ilvlEl ? parseInt(wVal(ilvlEl) ?? '0', 10) : 0;
  return { numId, ilvl: Number.isFinite(ilvl) ? Math.min(8, Math.max(0, ilvl)) : 0 };
}
