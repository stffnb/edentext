// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Named styles with inheritance, modelled on LibreOffice: a name, a parent, a follow-on
// style and two property groups. Resolution walks the parent chain (nearer wins); direct
// formatting on the block or run still overrides the result.

import type { DocxStyleFlags } from './docxStyleFlags';
import { builtinTableStyles, tableStyleCss, type TableStyle } from './tableStyles';
import { joinOutline, keptNumLevel, listBase, MAX_FURTHER_LISTS, MAX_OUTLINE_LEVELS, outlineCss, outlineLists, type OutlineNumbering } from './outlineNumbering';
import { builtinListStyles, type ListStyle } from './listStyles';
import { effectCss, emphasisCss, EMPHASIS_OFF_CSS, isEmphasis, type CapsMode, type Emphasis, type LineStyle, type Relief, type TextGlow, type TextOutline, type TextShadow, type W14El } from '../editor/extensions/textEffects';
import { AUTO_COLOR, cssColor, inkClass, normalizeColor } from '../utils/color';
import { featuresCss, normalizeFeatures } from '../utils/fontFeatures';
import type { TextAnimation, TextCombine } from '../utils/eastAsianLayout';
import { borderPads, cssBorder, paintedRulePx, parseBorderAttr, rulePad } from '../editor/extensions/tableCellBorders';
import type { FramePr } from '../editor/extensions/paragraphFrame';

const MAX_STYLE_NAME_LENGTH = 256;

// A style's values reach a <style> in the page, so each passes a shape check first:
// a stored or imported sheet must not end a rule or load a URL.
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const LINE_SPACING = /^(min:)?\d+(\.\d+)?(pt)?$/;
const ALIGNS = new Set(['left', 'center', 'right', 'justify']);
const CAPS = new Set(['uppercase', 'lowercase', 'capitalize', 'smallCaps']);

export function cssString(value: string): string {
  return Array.from(String(value).slice(0, MAX_STYLE_NAME_LENGTH), char => {
    const code = char.codePointAt(0)!;
    return code < 0x20 || code > 0x7e || char === '"' || char === '\\'
      ? `\\${code.toString(16)} `
      : char;
  }).join('');
}

export type ParaProps = {
  textAlign?: 'left' | 'center' | 'right' | 'justify';
  lineHeight?: string;
  spaceBefore?: number; // pt
  spaceAfter?: number;  // pt
  indent?: number;      // cm
  indentFirst?: number; // cm the first line starts right of the others; negative hangs
  backgroundColor?: string;
  borderTop?: string;
  borderRight?: string;
  borderBottom?: string;
  borderLeft?: string;
  // pt between the text and its own rule lines (Word's w:pBdr w:space, ODF fo:padding).
  // Only the sides that draw a border take it.
  // One figure, or 'top right bottom left' where they differ (borderPads).
  borderPadding?: number | string;
  // false: like neighbours of the style keep a box each (ODF join-border, DOCX w:between);
  // true only where the parent says false.
  borderJoin?: boolean;
  // No space above or below where the neighbour has the same style (both formats' flag).
  contextualSpacing?: boolean;
  indentRight?: number; // cm
  // Text flow (ODF fo:keep-with-next/keep-together/widows+orphans, DOCX
  // w:keepNext/keepLines/widowControl). false overrules a parent's;
  // paragraphStyle.ts lends them to blocks without their own as the data attrs pagination reads.
  keepNext?: boolean;
  keepLines?: boolean;
  widowControl?: boolean;
  // Page break before (ODF fo:break-before="page", DOCX w:pageBreakBefore); false overrules
  // a parent's, and a block says 'none' to overrule its style's (pageBreak.ts).
  pageBreakBefore?: boolean;
  // Tab stops in the block attr's form ('6c;12r.'); a block's own set replaces them
  // (as in ODF; the DOCX export clears the style's it lacks). Lent to blocks without own.
  tabStops?: string;
  // A DOCX paragraph frame (w:framePr) the style states, kept verbatim and written back
  // to DOCX only; children inherit it. Not drawn (paragraphFrame.ts).
  framePr?: FramePr;
  // The style's own DOCX properties nobody draws (docxParaRaw.ts), written back to DOCX only.
  docxParaRaw?: string;
};

export type TextProps = {
  fontFamily?: string;
  // The font for Chinese, Japanese and Korean text (ODF font-name-asian, Word w:eastAsia).
  fontFamilyAsian?: string;
  fontSizePt?: number;
  letterSpacingPt?: number; // character spacing (Word's w:spacing, ODF fo:letter-spacing)
  // Pair kerning. Both states are stored: a style inherits its parent's, so a heading
  // whose file kerns needs an explicit `true` to overrule a document that does not.
  kerning?: boolean;
  // The size kerning starts at, where a Word file names one (w:kern, in half-points there):
  // carried back to DOCX only, the editor kerns by `kerning`, decided at the style's size.
  kernFromPt?: number;
  bold?: boolean;
  italic?: boolean;
  // true a single line, else its shape (StyleLine); false switches a parent's off. A child
  // stating one replaces the parent's whole line. Drawn on the text by runBox.ts.
  underline?: boolean | StyleLine;
  strike?: boolean | StyleLine;
  color?: string;
  caps?: CapsMode | false; // false: explicitly off over a parent's; all caps / small caps (Word w:caps + w:smallCaps, ODF fo:text-transform)
  // Outline, shadow, relief (textEffects.ts); false/'none' switches a parent style's off.
  outline?: boolean;
  shadow?: boolean;
  relief?: Relief | 'none';
  // Coloured outline, shadow and glow (DOCX w14; false switches a parent's off), and the
  // w14 elements kept undrawn.
  textOutline?: TextOutline | false;
  textShadow?: TextShadow | false;
  textGlow?: TextGlow | false;
  textFxRaw?: W14El[];
  // OpenType features in LibreOffice's spelling (utils/fontFeatures.ts).
  fontFeatures?: string;
  // Two lines in one, rotated and animated text (utils/eastAsianLayout.ts); false, 0 and
  // 'none' switch a parent's off. eastAsianLayout.ts draws them for the style's runs.
  textCombine?: TextCombine | false;
  textRotation?: 0 | 90 | 270;
  textRotationFit?: boolean;
  textAnimation?: TextAnimation;
  // Emphasis marks (textEffects.ts), false switching a parent's off; the DOCX run
  // properties drawn by nobody (w:noProof, …), carried back to DOCX only.
  emphasis?: Emphasis | false;
  docxRunRaw?: W14El[];
  // Hidden text (hiddenText.ts); false shows what a parent style hides.
  hidden?: boolean;
  // Glyph width in percent, raised text in pt, superscript or subscript, box round the
  // text (border value or 'none', padding pt) and highlight colour ('transparent' for none),
  // drawn on the style's text by runBox.ts; 100, 0, 'baseline' switch a parent's off.
  textScale?: number;
  textPosition?: number;
  vertAlign?: 'superscript' | 'subscript' | 'baseline';
  textBorder?: string;
  textBorderPadding?: number;
  highlight?: string;
  // Language tags ('en-US'), western and asian: a paragraph style's is lent to its blocks
  // without their own (paragraphStyle.ts), for spell check and hyphenation.
  lang?: string;
  langAsian?: string;
};

/** A thick underline's width: Word's 1.4pt under 11pt text, which Firefox cuts to whole pixels. */
export const THICK_LINE = '0.14em';
// A style's underline or strikethrough beyond a single line in the text's colour: its shape,
// colour, a thick line and words only (the last three for underline; strike keeps its shape).
export type StyleLine = { style?: Exclude<LineStyle, 'solid'>; color?: string; bold?: boolean; words?: boolean };
const LINE_SHAPES = new Set(['double', 'dotted', 'dashed', 'wavy']);

// A line's description, checked: null where the value draws no line, {} for a single one.
export function styleLine(v: unknown): StyleLine | null {
  if (v === true) return {};
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>, out: StyleLine = {};
  if (typeof o.style === 'string' && LINE_SHAPES.has(o.style)) out.style = o.style as StyleLine['style'];
  const color = normalizeColor(typeof o.color === 'string' ? o.color : null);
  if (color) out.color = color;
  if (o.bold === true) out.bold = true;
  if (o.words === true) out.words = true;
  return out;
}
// The value a style stores for a drawn line: true for a plain single one.
export const lineValue = (l: StyleLine): true | StyleLine => (Object.keys(l).length ? l : true);
// A run's underline or strike mark as the same line, and back: the mark keeps all four kinds.
export function markLine(a: Record<string, unknown> | null | undefined, kind: 'underline' | 'strike'): StyleLine {
  return styleLine(kind === 'strike' ? { style: a?.lineStyle }
    : { style: a?.lineStyle, color: a?.lineColor, bold: a?.lineBold, words: a?.lineWords })!;
}
export function lineMarkAttrs(l: StyleLine, kind: 'underline' | 'strike'): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  if (l.style) out.lineStyle = l.style;
  if (kind === 'underline') {
    if (l.color) out.lineColor = l.color;
    if (l.bold) out.lineBold = true;
    if (l.words) out.lineWords = true;
  }
  return Object.keys(out).length ? out : undefined;
}

export type Style = {
  name: string;
  parent: string | null;
  // Style applied to the paragraph created by Enter at its end (ODF next-style-name,
  // DOCX w:next); null is the style itself. Applied by applyNextStyle (paragraphStyle.ts).
  next: string | null;
  // 1–5 makes it a heading style: assigning it switches the node type (ODF outline level).
  outlineLevel?: number;
  // A heading style counting in a list of its own (`OutlineNumbering` past the chapters' levels);
  // it has no `outlineLevel` then, its heading level is its parents' (`headingOf`).
  numLevel?: number;
  builtin?: boolean;
  // Nothing uses it and its author keeps it out of the style list (DOCX w:semiHidden, ODF
  // style:hidden); "show all styles" lists it.
  hidden?: boolean;
  // Aliases, link, autoRedefine and locked of a DOCX style, written back to DOCX only.
  docx?: DocxStyleFlags;
  para: ParaProps;
  text: TextProps;
};

/** The heading a style makes of its block: the level, and where it counts if not with the chapters. */
export function headingOf(sheet: StyleSheet, name: string): { level: number; numLevel: number | null } | null {
  const style = sheet.paragraph[name], numLevel = style?.numLevel ?? null;
  if (!style?.outlineLevel && numLevel == null) return null;
  const seen = new Set<string>();
  for (let s: Style | undefined = style; s && !seen.has(s.name); s = sheet.paragraph[s.parent ?? '']) {
    if (s.outlineLevel) return { level: s.outlineLevel, numLevel };
    seen.add(s.name);
  }
  return { level: numLevel! - listBase(numLevel!), numLevel };
}

/** What a heading moved `by` levels takes: the level's heading style, or in a list of its own
 *  that list's next level and the style counting there. */
export function movedHeading(sheet: StyleSheet, attrs: Record<string, unknown>, by: number): { level: number; numLevel: number | null; styleName: string } {
  const level = (Number(attrs.level) || 1) + by, numLevel = keptNumLevel(attrs, by, sheet.outline);
  const own = numLevel && Object.values(sheet.paragraph).find((s) => s.numLevel === numLevel)?.name;
  return { level, numLevel, styleName: own || headingStyleName(level) };
}

// Four families, as in LibreOffice/Word: paragraph styles govern whole blocks, character
// styles a run of text inside one (same Style shape; a character style only uses `text`),
// table and list styles their own whole node (own shapes, no inheritance).
export type StyleFamily = 'paragraph' | 'character' | 'table' | 'list';
export type StyleSheet = {
  paragraph: Record<string, Style>;
  character: Record<string, Style>;
  table: Record<string, TableStyle>;
  list: Record<string, ListStyle>;
  // Chapter numbering, one entry per heading level. null = the headings are unnumbered,
  // which is what a document that declares none has.
  outline?: OutlineNumbering | null;
  // The class a file declares for a family the editor knows nothing of by name (sans or
  // mono; serif is the default), which picks the bundled face a missing one falls back to.
  fontClasses?: Record<string, FontClass>;
};

export const DEFAULT_STYLE = 'Standard';
export const HEADING_PARENT = 'Heading';

// LibreOffice's defaults. Heading sizes/margins mirror HEADING_STYLE_OVERRIDES in
// export/odt.ts, which still drives the ODF/DOCX side (tests/unit/style-resolve.test.ts
// asserts the two agree).
const BUILTINS: Style[] = [
  { name: DEFAULT_STYLE, parent: null, next: null, builtin: true,
    para: { spaceBefore: 0, spaceAfter: 0 }, text: { fontFamily: 'Liberation Serif', fontSizePt: 12 } },
  { name: HEADING_PARENT, parent: DEFAULT_STYLE, next: DEFAULT_STYLE, builtin: true,
    para: { spaceBefore: 12, spaceAfter: 6 }, text: { fontFamily: 'Liberation Sans', bold: true } },
  // Sizes and the italic on 4 and 6 are LibreOffice's; the margins come from the Heading
  // parent. 7–10 continue level 6 (HEADING_STYLE_OVERRIDES says why).
  ...([[18], [16], [14], [13, true], [12], [12, true], [12], [12, true], [12], [12, true]] as [number, boolean?][]).map(([size, italic], i) => ({
    name: `Heading ${i + 1}`, parent: HEADING_PARENT, next: DEFAULT_STYLE,
    outlineLevel: i + 1, builtin: true,
    para: {}, text: italic ? { fontSizePt: size, italic: true } : { fontSizePt: size },
  })),
  { name: 'Title', parent: HEADING_PARENT, next: DEFAULT_STYLE, builtin: true,
    para: { textAlign: 'center' }, text: { fontSizePt: 28 } },
  { name: 'Subtitle', parent: HEADING_PARENT, next: DEFAULT_STYLE, builtin: true,
    para: { textAlign: 'center' }, text: { fontSizePt: 18 } },
  { name: 'Quotations', parent: DEFAULT_STYLE, next: DEFAULT_STYLE, builtin: true,
    para: { indent: 1, spaceAfter: 14 }, text: {} },
  // LibreOffice's caption style (probed): 10pt italic, 0.212cm above and below. There it
  // follows itself inside the picture's frame; a caption in the text goes on as body text (Word).
  { name: 'Caption', parent: DEFAULT_STYLE, next: DEFAULT_STYLE, builtin: true,
    para: { spaceBefore: 6, spaceAfter: 6 }, text: { fontSizePt: 10, italic: true } },
];

// LibreOffice's character styles (its "Emphasis"/"Strong Emphasis"/"Source Text").
const CHAR_BUILTINS: Style[] = [
  { name: 'Emphasis', parent: null, next: null, builtin: true, para: {}, text: { italic: true } },
  { name: 'Strong Emphasis', parent: null, next: null, builtin: true, para: {}, text: { bold: true } },
  { name: 'Source Text', parent: null, next: null, builtin: true, para: {}, text: { fontFamily: 'Courier New' } },
];

// Bumped whenever the built-in definitions change: a stored sheet from an older version
// keeps its user styles but takes the new factory built-ins (see mergeStoredSheet).
export const STYLE_SHEET_VERSION = 12;

// A persisted sheet merged onto the current built-ins. Same version: stored entries win
// (a document's own styles, and edits to built-ins). Older: only user styles survive.
export function mergeStoredSheet(stored: unknown): StyleSheet {
  const sheet = builtinStyleSheet();
  const data = stored as
    | { v?: number; paragraph?: Record<string, Style>; character?: Record<string, Style>;
        table?: Record<string, TableStyle>; list?: Record<string, ListStyle>;
        outline?: OutlineNumbering | null; fontClasses?: Record<string, FontClass> }
    | null;
  if (!data?.paragraph || typeof data.paragraph !== 'object') return sheet;
  const current = data.v === STYLE_SHEET_VERSION;
  for (const family of ['paragraph', 'character'] as const) {
    for (const [name, style] of Object.entries(data[family] ?? {})) {
      if (!style || typeof style !== 'object') continue;
      if (!current && style.builtin) continue;
      sheet[family][name] = style;
    }
  }
  // Table and list styles have their own shapes, so they merge separately.
  for (const family of ['table', 'list'] as const) {
    for (const [name, style] of Object.entries(data[family] ?? {})) {
      if (!style || typeof style !== 'object') continue;
      if (!current && style.builtin) continue;
      (sheet[family] as Record<string, TableStyle | ListStyle>)[name] = style;
    }
  }
  if (Array.isArray(data.outline)) sheet.outline = data.outline;
  if (data.fontClasses && typeof data.fontClasses === 'object') sheet.fontClasses = data.fontClasses;
  return sheet;
}

const sorted = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
// What a style comes to among the built-ins: a file may state what another only inherits,
// and a heading's keep with next, which is the editor's default.
function look(base: StyleSheet, style: Style, family: 'paragraph' | 'character'): string {
  const { para, text } = resolveStyle({ ...base, [family]: { ...base[family], [style.name]: style } }, style.name, family);
  return sorted({ para: style.outlineLevel ? { keepNext: true, ...para } : para, text, parent: style.parent, next: style.next });
}

// Another document's styles over this one's (LibreOffice's Load Styles with Overwrite, Word's
// Organizer): each style the file has replaces the one of its name, or joins. A built-in
// the file left at its default is not the file's, so this document keeps its own version.
// The chapter numbering stays this document's.
export function mergeLoadedStyles(into: StyleSheet, from: StyleSheet): { sheet: StyleSheet; count: number } {
  const base = builtinStyleSheet();
  const sheet: StyleSheet = { ...into, paragraph: { ...into.paragraph }, character: { ...into.character }, table: { ...into.table }, list: { ...into.list } };
  let count = 0;
  // The further lists of headings the styles taken over count in, behind this document's.
  const lists = outlineLists(into.outline), theirs = outlineLists(from.outline);
  const takenLevel = (level: number): number | undefined => {
    const list = theirs[listBase(level) / MAX_OUTLINE_LEVELS];
    if (!list) return undefined;
    let at = lists.findIndex((l, i) => i > 0 && sorted(l) === sorted(list));
    if (at < 0) at = lists.push(list) - 1;
    return at <= MAX_FURTHER_LISTS ? at * MAX_OUTLINE_LEVELS + level - listBase(level) : undefined;
  };
  for (const family of ['paragraph', 'character', 'table', 'list'] as const) {
    const own = sheet[family] as Record<string, unknown>;
    const builtin = base[family] as Record<string, unknown>;
    for (const [name, style] of Object.entries(from[family] as Record<string, unknown>)) {
      if (builtin[name] && (sorted(builtin[name]) === sorted(style)
        || ((family === 'paragraph' || family === 'character') && look(base, builtin[name] as Style, family) === look(base, style as Style, family)))) continue;
      own[name] = structuredClone(style);
      const taken = own[name] as Style;
      if (family === 'paragraph' && taken.numLevel) taken.numLevel = takenLevel(taken.numLevel);
      count++;
    }
  }
  if (lists.length > 1) sheet.outline = joinOutline(lists.slice(0, MAX_FURTHER_LISTS + 1));
  if (from.fontClasses) sheet.fontClasses = { ...into.fontClasses, ...from.fontClasses };
  return { sheet, count };
}

export function builtinStyleSheet(): StyleSheet {
  const paragraph: Record<string, Style> = {};
  for (const s of BUILTINS) paragraph[s.name] = structuredClone(s);
  const character: Record<string, Style> = {};
  for (const s of CHAR_BUILTINS) character[s.name] = structuredClone(s);
  return { paragraph, character, table: builtinTableStyles(), list: builtinListStyles(), outline: null };
}

// Inheritance order: every style directly followed by its own children, so the manager's
// indent matches the tree. Siblings sort built-ins first (as listed above), then by name.
// `Heading` is abstract (never assignable), so only withAbstract callers see it.
export function styleOrder(sheet: StyleSheet, withAbstract = false, family: StyleFamily = 'paragraph'): Style[] {
  if (family === 'table' || family === 'list') return []; // no inheritance — listed flat
  const styles = family === 'character' ? sheet.character : sheet.paragraph;
  const rank = new Map((family === 'character' ? CHAR_BUILTINS : BUILTINS).map((b, i) => [b.name, i]));
  const order = (a: string, b: string) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9) || a.localeCompare(b, undefined, { numeric: true });
  // A style whose parent is missing from the sheet hangs at the root.
  const parentOf = (n: string) => (styles[n].parent && styles[styles[n].parent!] ? styles[n].parent : null);
  const out: Style[] = [];
  const seen = new Set<string>();
  const emit = (parent: string | null) => {
    for (const name of Object.keys(styles).filter(n => parentOf(n) === parent).sort(order)) {
      if (seen.has(name)) continue;
      seen.add(name);
      if (withAbstract || name !== HEADING_PARENT) out.push(styles[name]);
      emit(name);
    }
  };
  emit(null);
  // A parent cycle reaches no root; list its members anyway.
  for (const name of Object.keys(styles).sort(order)) {
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(styles[name]);
    emit(name);
  }
  return out;
}

// Both reference products define ten heading levels but list only the first five in
// their gallery; the rest wait behind "show all styles" (the manager always has them).
export const GALLERY_HEADING_LEVELS = 5;

// The gallery's slice of styleOrder. A deeper heading the document already uses stays
// listed, or the block under the caret would show no active style.
export function visibleStyles(sheet: StyleSheet, showAll = false, current?: string | null, family: StyleFamily = 'paragraph'): Style[] {
  return styleOrder(sheet, false, family).filter(
    (s) => showAll || s.name === current || (!s.hidden && (!s.outlineLevel || s.outlineLevel <= GALLERY_HEADING_LEVELS)),
  );
}

// Styles that exist only to be inherited from.
export function isAbstractStyle(name: string): boolean {
  return name === HEADING_PARENT;
}

export function headingStyleName(level: number): string {
  return `Heading ${level}`;
}

export type ResolvedStyle = { para: ParaProps; text: TextProps };

// Flattened props of a style: the parent chain applied root-first, so the nearest
// definition wins. Cycles and missing parents end the walk.
export function resolveStyle(sheet: StyleSheet, name: string | null | undefined, family: StyleFamily = 'paragraph'): ResolvedStyle {
  const styles = family === 'character' ? sheet.character : sheet.paragraph;
  const chain: Style[] = [];
  const seen = new Set<string>();
  // A character style with no definition contributes nothing; a paragraph always has Standard.
  let cur = name && styles[name] ? name : family === 'character' ? '' : DEFAULT_STYLE;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const style = styles[cur];
    if (!style) break;
    chain.push(style);
    cur = style.parent ?? '';
  }
  const out: ResolvedStyle = { para: {}, text: {} };
  // Only defined values layer: a key present as undefined means "not set here", so it
  // must not wipe what the parent provides.
  const layer = <T extends object>(target: T, source: T) => {
    for (const key of Object.keys(source) as (keyof T)[]) {
      if (source[key] !== undefined) target[key] = source[key];
    }
  };
  for (const style of chain.reverse()) {
    layer(out.para, style.para);
    layer(out.text, style.text);
  }
  return out;
}

// The inverse of export/odt.ts twinFontName: a declared metric twin reads as the bundled
// family the editor renders.
export function screenFontName(family: string): string {
  if (family === 'Times New Roman') return 'Liberation Serif';
  if (family === 'Arial') return 'Liberation Sans';
  return family;
}

/** A stored font name, or null for anything that is no name. */
export const fontNameOf = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

// The bundled fonts are exposed as CSS variables; anything else renders by name.
export function cssFontFamily(name: string): string {
  if (name === 'Liberation Serif') return 'var(--font-serif)';
  if (name === 'Liberation Sans' || name === 'Arial') return 'var(--font-heading)';
  return `"${cssString(name)}", ${genericTail(name)}`;
}

// A fixed-pitch family falls back to a fixed-pitch face, as LibreOffice substitutes one.
function genericTail(name: string): string {
  const c = fontClass(name);
  return `var(${c === 'mono' ? '--font-mono' : c === 'sans' ? '--font-heading' : '--font-serif'})`;
}

// The open document's declared classes (`StyleSheet.fontClasses`), set with the sheet and
// before its content renders. A class LibreOffice reads off the name beats the declared one.
export type FontClass = 'serif' | 'sans' | 'mono';
let declaredClasses: Record<string, FontClass> = {};
export function setFontClasses(classes: Record<string, FontClass> | undefined): void {
  declaredClasses = classes ?? {};
}
export function nameFontClass(name: string): FontClass | undefined {
  const p = fontProfile(name);
  return p.mono ? 'mono' : p.sans ? 'sans' : p.stack ? 'serif' : undefined;
}
export function fontClass(name: string, classes = declaredClasses): FontClass {
  return nameFontClass(name) ?? (Object.hasOwn(classes, name) ? classes[name] : undefined) ?? (FONT_PROFILES[name]?.drawnSans ? 'sans' : 'serif');
}

// What a family's substitute does differently, one row per family. `stack`: the names it
// renders under; `sans`: Arial's generic tail; `singleLine`: its natural line height (1.15
// is Liberation Serif's, editor.css), measured against LibreOffice at 12pt.
// `noBold`: Word has no bold face and strokes the regular outline 0.025em (read from its PDF),
// heavier than a substitute's own bold. `wideQuotes`: full-width quotation marks, as the
// Chinese face sets them, from `EdenText Quotes` where the face is missing.
interface FontProfile {
  stack?: string;
  sans?: boolean;
  mono?: boolean;
  singleLine?: number;
  /** LibreOffice's stand-in's metrics: units per em, win ascent, win descent, hhea leading past them. */
  lo?: readonly [number, number, number, number];
  noBold?: boolean;
  wideQuotes?: boolean;
  /** An East Asian face, which has a line height here but no `noBold` or `wideQuotes`. */
  asian?: boolean;
  /** A sans serif face, where the file does not say so itself. */
  drawnSans?: boolean;
}
const SANS = { stack: "'Arial', 'Liberation Sans'", sans: true, lo: [2048, 1854, 434, 67] as const };
const CARLITO = { singleLine: 1.2208, lo: [2048, 1950, 550, 0] as const };
// Measured in Word: 22pt SimSun at 1.15 sets 32.9pt lines. It sets FangSong_GB2312 in
// SimSun where the font is missing, and LibreOffice's fallback measures 1.34.
const SONG = { singleLine: 1.3, noBold: true, wideQuotes: true };
const CJK_NO_BOLD = { noBold: true, wideQuotes: true };
const line = (singleLine: number) => ({ singleLine });
const sansLine = (singleLine: number) => ({ singleLine, drawnSans: true });
const SEGOE = sansLine(1.33);
const FONT_PROFILES: Record<string, FontProfile> = {
  'Liberation Serif': { stack: "'Liberation Serif', 'Times New Roman'", lo: [2048, 1825, 443, 87] },
  'Liberation Sans': SANS,
  Arial: SANS,
  Calibri: CARLITO,
  'Calibri Light': CARLITO,
  Carlito: CARLITO,
  // Word sets Segoe UI's win metrics, (2210 + 514) / 2048; Selawik, its open stand-in, shares them.
  'Segoe UI': SEGOE, 'Segoe UI Semibold': SEGOE, 'Segoe UI Semilight': SEGOE, 'Segoe UI Light': SEGOE,
  'Segoe UI Black': SEGOE, Selawik: SEGOE,
  // Office faces often missing where the file is opened, as Word sets them: win ascent +
  // descent + the hhea gap they leave out, read from the fonts Word ships; the typographic
  // metrics where the font asks for them (USE_TYPO_METRICS, Aptos).
  Cambria: line(1.1724), Caladea: line(1.1724), Consolas: { singleLine: 1.1709, mono: true },
  Aptos: sansLine(1.2207), 'Aptos Display': sansLine(1.2207), 'Aptos Narrow': sansLine(1.2207), 'Aptos Light': sansLine(1.2207),
  'Aptos SemiBold': sansLine(1.2207), 'Aptos ExtraBold': sansLine(1.2207), 'Aptos Black': sansLine(1.2207),
  Candara: sansLine(1.2207), Constantia: line(1.2207), Corbel: sansLine(1.2207), Tahoma: sansLine(1.207),
  Verdana: sansLine(1.2153), Georgia: line(1.1362), 'Trebuchet MS': sansLine(1.1611),
  // Book Antiqua's regular face alone names a taller win ascent; Word's PDF has the hhea line.
  'Century Gothic': sansLine(1.2261), Garamond: line(1.125), 'Book Antiqua': line(1.2056),
  'Palatino Linotype': line(1.3491), 'Lucida Sans Unicode': sansLine(1.5366), 'Lucida Sans': sansLine(1.1777),
  'Gill Sans MT': sansLine(1.1597), Century: line(1.2021), 'Century Schoolbook': line(1.2021),
  'Bookman Old Style': line(1.1738), Rockwell: line(1.1743), 'News Gothic MT': sansLine(1.209),
  'Franklin Gothic Book': sansLine(1.1338), 'Franklin Gothic Medium': sansLine(1.1338), 'Franklin Gothic Demi': sansLine(1.1338),
  'Goudy Old Style': line(1.2002), 'Tw Cen MT': sansLine(1.0889), 'Arial Black': sansLine(1.4102),
  'Microsoft YaHei': { singleLine: 1.3198, asian: true }, 'Malgun Gothic': { singleLine: 1.3301, asian: true },
  'Courier New': { singleLine: 1.1333, mono: true },
  'Liberation Mono': { stack: "'Liberation Mono', 'Courier New'", singleLine: 1.1333, mono: true },
  SimSun: SONG, 宋体: SONG, NSimSun: SONG, 新宋体: SONG, FangSong: SONG, 仿宋: SONG, 仿宋_GB2312: SONG,
  FangSong_GB2312: CJK_NO_BOLD, SimHei: CJK_NO_BOLD, 黑体: CJK_NO_BOLD, KaiTi: CJK_NO_BOLD,
  KaiTi_GB2312: CJK_NO_BOLD, 楷体: CJK_NO_BOLD, 楷体_GB2312: CJK_NO_BOLD, MingLiU: CJK_NO_BOLD,
  PMingLiU: CJK_NO_BOLD, 細明體: CJK_NO_BOLD, 新細明體: CJK_NO_BOLD, 'MS Mincho': CJK_NO_BOLD,
  'MS PMincho': CJK_NO_BOLD, 'MS Gothic': CJK_NO_BOLD, 'MS PGothic': CJK_NO_BOLD,
};

// A face name with a weight, width, slant or vendor suffix (`Arial Bold`, `Arial-BoldMT`)
// that is not installed falls back, as in LibreOffice, to its base family's substitute;
// probed: the suffix's weight is not applied, and only the substitute's class is kept.
const FACE_SUFFIX = /(?:[\s_-]*(?:MT|PS|MS)|(?:[\s_-]+|(?<=\p{Ll}))(?:(?:Extra|Ultra|Semi|Demi)?(?:Bold|Light|Condensed|Expanded)|Thin|Book|Regular|Normal|Medium|Black|Heavy|Narrow|Italic|Oblique))$/u;
const PROFILE_KEYS = new Map(Object.keys(FONT_PROFILES).map((k) => [k.replace(/\s/g, '').toLowerCase(), k]));
function baseProfile(name: string): FontProfile {
  let base = name;
  for (let next = base.replace(FACE_SUFFIX, ''); next && next !== base; next = base.replace(FACE_SUFFIX, '')) {
    base = next;
    const own = FONT_PROFILES[base] ?? FONT_PROFILES[PROFILE_KEYS.get(base.replace(/[\s_-]/g, '').toLowerCase()) ?? ''];
    if (own) return { stack: own.stack, sans: own.sans, mono: own.mono };
  }
  return MONO_NAME.test(name) ? { mono: true } : {};
}
// The names LibreOffice substitutes a missing family by a fixed-pitch face for (probed;
// not for Inconsolata or Source Code Pro). Other names take the file's class (`fontClass`).
const MONO_NAME = /\bMono\b|Courier|Consolas|Console|Cousine|Typewriter/i;

// A family named in Han is a Chinese face all the same.
function fontProfile(name: string): FontProfile {
  if (typeof name !== 'string') return {};
  const own = FONT_PROFILES[name] ?? (/\p{sc=Han}/u.test(name) ? { wideQuotes: true } : undefined);
  if (own) return own;
  const base = baseProfile(name);
  return base.stack ? { ...base, stack: `"${cssString(name)}", ${base.stack}` } : base;
}

export function fauxBold(asian: string): boolean {
  return !!fontProfile(asian).noBold;
}

// Word's files name Times New Roman or the like as the asian font where nobody chose one: it
// has no Han glyphs, and ahead of the tail it would take the text of a missing western face.
function westernFace(name: string): boolean {
  const p = FONT_PROFILES[name];
  return !!p && !(p.asian || p.noBold || p.wideQuotes);
}

// Families global.css has a face for, so never missing.
const BUNDLED = new Set(['Calibri', 'Calibri Light', 'Cambria', 'Courier New', 'Georgia', 'Times New Roman']);

// The letters of the face a missing western font falls back to (global.css). An asian face
// as the western font keeps its own way: its text is as wide as the asian font's.
function latinStandIn(name: string, p: FontProfile): string {
  if (p.stack || BUNDLED.has(name) || p.asian || p.noBold || p.wideQuotes) return '';
  const c = fontClass(name);
  return `, 'EdenText Latin ${c === 'mono' ? 'Mono' : c === 'sans' ? 'Sans' : 'Serif'}'`;
}

function westNames(name: string): string {
  const p = fontProfile(name);
  return (p.stack ?? `"${cssString(name)}"`) + (p.wideQuotes ? ", 'EdenText Quotes'" : '') + latinStandIn(name, p);
}

// Text takes the western font (or the letters of its stand-in), then the asian one, then the western family's generic tail
// (last, so `serif` cannot catch Han text first), each a variable inheriting on its own, and
// a balanced document's --font-space before all three. Named halves are spelled out too.
export function fontPairDeclarations(west?: string | null, asian?: string | null): string[] {
  [west, asian] = [fontNameOf(west), fontNameOf(asian)];
  if (!west && !asian) return [];
  const out: string[] = [];
  const tail = west ? genericTail(west) : 'var(--font-serif)', western = !!asian && westernFace(asian);
  if (west) out.push(`--font-west: ${westNames(west)}`, `--font-tail: ${tail}`);
  if (asian) {
    out.push(...(western ? ['--font-asian: initial', `--asian-name: "${cssString(asian)}"`] : [`--font-asian: "${cssString(asian)}"`]));
    out.push(...(fauxBold(asian) ? ['--bold-weight: 400', '--bold-stroke: 0.025em'] : ['--bold-weight: 700', '--bold-stroke: 0']));
  }
  out.push(`font-family: var(--font-space,) ${[
    west ? westNames(west) : 'var(--font-west)',
    asian ? !western && `"${cssString(asian)}"` : 'var(--font-asian, var(--font-tail))',
    west ? tail : 'var(--font-tail)',
  ].filter(Boolean).join(', ')}`);
  return out;
}

// A proportional line spacing multiplies the font's natural line height, while CSS
// multiplies the font size — so the stored factor is scaled by the family's own.
export function singleLineHeight(fontFamily?: string): number {
  return (fontFamily && (FONT_PROFILES[fontFamily]?.singleLine ?? measuredLine(fontFamily))) || 1.15;
}

// LibreOffice's single line: ascent and descent rounded to 1/6 twip, their sum to twips, plus
// the leading rounded the same way (probed 7–30.5pt). Other faces: the total in twips.
export function naturalLinePt(family: string | undefined, sizePt: number): number {
  const lo = family ? fontProfile(family).lo : FONT_PROFILES['Liberation Serif'].lo;
  if (!lo) return Math.round(sizePt * singleLineHeight(family) * 20) / 20;
  const [upm, asc, desc, lead] = lo;
  const sixth = (v: number) => Math.round((v / upm) * sizePt * 120);
  return (Math.round((sixth(asc) + sixth(desc)) / 6) + Math.round(sixth(lead) / 6)) / 20;
}

// The same rounding as editor.css's `--natural-lh` length, per family; [] where the inherited one holds.
export function naturalLineDeclarations(family: string, always = false): string[] {
  const lh = singleLineHeight(family);
  const lo = fontProfile(family).lo;
  if (!lo && lh === 1.15 && !always) return [];
  if (!lo) return [`--natural-line: ${lh}`, `--natural-lh: round(${lh}em, 0.05pt)`, '--font-asc: initial'];
  const [upm, asc, desc, lead] = lo;
  const sixth = (v: number) => `round(${v / upm}em, calc(1pt / 120))`;
  // A sum of sixths often ends on half a twip, which rounds up: the 0.002pt keeps float error from it.
  return [`--natural-line: ${lh}`, `--natural-lh: calc(round(${sixth(asc)} + ${sixth(desc)} + 0.002pt, 0.05pt) + round(${sixth(lead)} + 0.002pt, 0.05pt))`, `--font-asc: ${asc / upm}em`];
}

// Any other installed family: Chromium's `line-height: normal` (hhea), Word's win line where
// they agree; a missing family measures as its fallback and keeps the default.
// Cached once, so a face registered later (embedded, on reload) keeps the fallback's.
const measured = new Map<string, number>();
function measuredLine(name: string): number {
  if (typeof document === 'undefined' || !document.body) return 0;
  let v = measured.get(name);
  if (v == null) {
    const probe = (family: string) => {
      const el = document.createElement('div');
      el.style.cssText = `position:absolute;visibility:hidden;font:1000px ${family};line-height:normal`;
      el.textContent = 'x';
      document.body.append(el);
      const h = el.getBoundingClientRect().height;
      el.remove();
      return h;
    };
    const own = probe(`"${cssString(name)}", serif`);
    v = own > 0 && own !== probe('serif') && Math.abs(own - 1150) > 1 ? Math.round(own * 10) / 10000 : 0;
    measured.set(name, v);
  }
  return v;
}

// A line spacing as editor.css reads it: a factor of the font's natural line, a fixed
// height in pt (Word's "exactly", ODF's fo:line-height length) or a least one (`min:`,
// utils/lineSpacing.ts). Each clears the others, so a paragraph's own spacing beats its
// style's of any kind. `--run-fixed` keeps runs out of a fixed line's height, `--line-shrink`
// sets the baseline of a fixed or shrunk line at 80% of it (editor.css).
export function lineSpacingDeclarations(value: string): string[] {
  if (value.startsWith('min:')) return [`--line-min: ${value.slice(4)}`, '--line-factor: 1', '--line-fixed: initial', '--marker-line: initial', '--run-fixed: initial', '--line-shrink: 0'];
  return /pt$/.test(value)
    ? [`--line-fixed: ${value}`, '--line-factor: 1', '--line-min: initial', '--marker-line: 0', '--run-fixed: 0', '--line-shrink: 1']
    : [`--line-factor: ${value}`, '--line-fixed: initial', '--line-min: initial', '--marker-line: initial', '--run-fixed: initial', `--line-shrink: ${parseFloat(value) < 1 ? 1 : 0}`];
}

// The text half of a rule, shared with the table-style family (tableStyles.ts). A block
// takes the family's natural line height as the variable editor.css multiplies by the
// paragraph's spacing factor; a run box sets its line height outright. Paragraph and
// character styles leave their lines to runBox.ts (`lines` false), so a run can drop them.
export function textDeclarations(t: TextProps, asBlock = false, lines = true): string[] {
  const out: string[] = [];
  out.push(...fontPairDeclarations(t.fontFamily, t.fontFamilyAsian));
  if (t.fontFamily) {
    const lh = singleLineHeight(t.fontFamily);
    if (asBlock) out.push(...naturalLineDeclarations(t.fontFamily));
    else if (lh !== 1.15) out.push(`line-height: ${lh}`);
  }
  if (finite(t.fontSizePt)) out.push(`font-size: ${t.fontSizePt}pt`);
  if (finite(t.letterSpacingPt)) out.push(`letter-spacing: ${t.letterSpacingPt}pt`);
  if (t.kerning != null) out.push(`font-kerning: ${t.kerning ? 'normal' : 'none'}`);
  const features = featuresCss(t.fontFeatures);
  if (features) out.push(features);
  if (t.bold != null) {
    out.push(`font-weight: ${t.bold ? 'var(--bold-weight, 700)' : 400}`, `-webkit-text-stroke-width: ${t.bold ? 'var(--bold-stroke, 0)' : 0}`);
  }
  if (t.italic != null) out.push(`font-style: ${t.italic ? 'italic' : 'normal'}`);
  if (lines && (t.underline || t.strike)) {
    out.push(`text-decoration: ${[t.underline && 'underline', t.strike && 'line-through'].filter(Boolean).join(' ')}`);
    const l = styleLine(t.underline) ?? styleLine(t.strike);
    if (l?.style) out.push(`text-decoration-style: ${l.style}`);
    if (l?.color) out.push(`text-decoration-color: ${l.color}`);
    if (l?.bold) out.push(`text-decoration-thickness: ${THICK_LINE}`);
  }
  const color = cssColor(t.color);
  // --font-color names it for what currentcolor cannot reach (a plain outline's ring).
  if (color) out.push(`color: ${color}`, `--font-color: ${normalizeColor(t.color) === AUTO_COLOR ? 'initial' : color}`);
  if (t.caps && CAPS.has(t.caps)) out.push(t.caps === 'smallCaps' ? 'font-variant-caps: small-caps' : `text-transform: ${t.caps}`);
  else if (t.caps === false) out.push('text-transform: none', 'font-variant-caps: normal');
  const fx = effectCss(t);
  if (fx) out.push(...fx.split('; '));
  if (isEmphasis(t.emphasis)) out.push(...emphasisCss(t.emphasis).split('; '));
  else if (t.emphasis === false) out.push(...EMPHASIS_OFF_CSS.split('; '));
  return out;
}

function declarations(r: ResolvedStyle): string[] {
  const { para: p } = r;
  const out = textDeclarations(r.text, true, false);
  if (p.textAlign && ALIGNS.has(p.textAlign)) out.push(`text-align: ${p.textAlign}`);
  if (typeof p.lineHeight === 'string' && LINE_SPACING.test(p.lineHeight)) out.push(...lineSpacingDeclarations(p.lineHeight));
  // Padding or margin per the document's spacing model — editor.css resolves it.
  if (finite(p.spaceBefore)) out.push(`--space-before: ${p.spaceBefore}pt`);
  // The property beside it is what the multi-column rule turns the space below into.
  if (finite(p.spaceAfter)) out.push(`margin-bottom: ${p.spaceAfter}pt`, `--space-after: ${p.spaceAfter}pt`);
  if (finite(p.indent)) out.push(`--ind: ${p.indent}cm`);
  if (finite(p.indentRight)) out.push(`--ind-r: ${p.indentRight}cm`);
  if (finite(p.indentFirst)) out.push(`text-indent: ${p.indentFirst}cm`, `--indent-first: ${p.indentFirst}cm`);
  const background = normalizeColor(p.backgroundColor);
  if (background) out.push(`background-color: ${background}`);
  const drawn: Record<string, boolean> = {};
  for (const [key, side] of [['borderTop', 'top'], ['borderRight', 'right'], ['borderBottom', 'bottom'], ['borderLeft', 'left']] as const) {
    const b = parseBorderAttr(p[key]);
    drawn[side] = !!b && b !== 'none';
    // Whole pixels, as a block's own rule paints (cssBorder).
    if (b && b !== 'none') out.push(`border-${side}: ${cssBorder(p[key]!)}`);
    if (b && (side === 'left' || side === 'right')) out.push(`--rule-${side}: ${paintedRulePx(p[key])}px`);
  }
  const boxed = !!background || Object.values(drawn).some(Boolean);
  // The rule and shading start where a hanging first line does (editor.css --box-hang).
  if (boxed) out.push('--box-hang: calc(min(0px, var(--indent-first, 0px), var(--item-hang, 0px)) - var(--box-out, 0px))', '--line-sink: 0');
  // Plus the section inset, which .tiptap's own padding can't draw (editor.css).
  if (p.indent != null || boxed) out.push('margin-inline-start: calc(var(--sec-inset-start, 0px) + var(--ind, 0px) + var(--box-hang, 0px))');
  if (p.indentRight != null || boxed) out.push('margin-inline-end: calc(var(--sec-inset-end, 0px) + var(--ind-r, 0px) + var(--box-end, 0px))');
  // The gap the file puts between the text and its rule, on the ruled sides only —
  // a bottom rule must not indent the paragraph or push its first line down.
  // The side the text starts at takes the hang back (editor.css --pad-start).
  const inline = 'padding-inline: calc(var(--pad-start, 0px) - var(--box-hang, 0px) - var(--box-out, 0px)) var(--pad-end, 0px)';
  if (p.borderPadding != null) {
    const pads = borderPads(p.borderPadding);
    const pad = (side: 'left' | 'right') => (drawn[side] ? `${pads[side === 'left' ? 3 : 1]}pt` : '0px');
    out.push(`--pad-left: ${pad('left')}`, `--pad-right: ${pad('right')}`, inline);
    if (drawn.top) {
      // The variable for a document whose space above is a margin (editor.css).
      const top = rulePad(pads[0], p.borderTop);
      out.push(`padding-top: ${top}`, `--pad-top: ${top}`);
    }
    if (drawn.bottom) out.push(`padding-bottom: ${rulePad(pads[2], p.borderBottom)}`);
  } else if (boxed) out.push(inline);
  return out;
}

/** A named style's look as the declarations `styleCss` gives its blocks or runs, and whether
 *  it hides them: for a copy of the document outside the editor (the HTML export). */
export function styleDeclarations(sheet: StyleSheet, name: string, family: StyleFamily = 'paragraph'): { css: string[]; hidden: boolean } {
  const resolved = resolveStyle(sheet, name, family);
  return { css: declarations(resolved), hidden: !!resolved.text.hidden };
}

// Hidden text leaves the page and the printout, unless the formatting marks show it
// (dotted, as a word processor marks it); a hidden paragraph keeps no line, no space.
// editor.css holds the same rules for a run's own `data-hidden` and `.pm-hidden-block`.
// An element holding a run that shows itself (`hidden: false`) stays: hiddenText.ts
// hides the rest of it run by run.
const HIDE_BLOCK = 'height: 0 !important; min-height: 0 !important; margin-block: 0 !important; padding-block: 0 !important; border-block-width: 0 !important; overflow: hidden';
function hiddenRules(selector: string, block: boolean): string[] {
  const hide = block ? HIDE_BLOCK : 'display: none';
  const all = `${selector}:not(:has([data-hidden='false']))`;
  return [
    `.paper:not(.show-formatting-marks) .tiptap ${all} {\n  ${hide};\n}`,
    `@media print {\n  .paper .tiptap ${all} {\n    ${hide};\n  }\n}`,
    `.paper.show-formatting-marks .tiptap ${selector} {\n  text-decoration-line: underline;\n  text-decoration-style: dotted;\n}`,
  ];
}

// The document stylesheet: one rule per style, keyed by the block's data-style attr,
// plus per-level fallbacks for headings that carry no style name (imported documents).
// Specificity beats editor.css's `.paper .tiptap hN`; inline attrs/marks still win.
// The allBlack sheet on the screen: its copies for the PDF and the print preview are light.
const DARK_PAPER = '[data-theme="allBlack"] .paper:not(:is([data-pdf-export], [data-print-sheet]) *)';
// What .ink-dark and .ink-light set (editor.css), for a style's own shading on the blocks
// that state no fill of their own.
function inkRules(r: ResolvedStyle, selectors: string[]): string[] {
  const ink = inkClass(r.para.backgroundColor), color = normalizeColor(r.text.color);
  if (!ink) return [];
  const own = selectors.map((s) => `${s}:not(.ink-dark, .ink-light, .ink-none)`);
  const text = [`--color-page-text: var(--${ink})`, ...(!color || color === AUTO_COLOR ? ['color: var(--color-page-text)'] : []),
    ...(ink === 'ink-light' ? ['print-color-adjust: exact'] : [])];
  const dark = ['--color-auto-line: var(--color-page-text)', `--forced-ink: ${ink === 'ink-dark' ? 'initial' : 'var(--ink-light)'}`];
  return [`${own.join(',\n')} {\n  ${text.join(';\n  ')};\n}`,
    `${own.map((s) => s.replace('.paper', DARK_PAPER)).join(',\n')} {\n  ${dark.join(';\n  ')};\n}`];
}

// A style's lines in plain black are automatic ones: the allBlack theme draws them in the
// text's colour (editor.css --color-auto-line), as it does a block's own.
function autoLineDeclarations(r: ResolvedStyle): string[] {
  const out: string[] = [];
  for (const [key, side] of [['borderTop', 'top'], ['borderRight', 'right'], ['borderBottom', 'bottom'], ['borderLeft', 'left']] as const) {
    const b = parseBorderAttr(r.para[key]);
    if (b && b !== 'none' && b.color === '#000000') out.push(`border-${side}-color: var(--color-auto-line)`);
  }
  const l = (r.text.underline || r.text.strike) ? styleLine(r.text.underline) ?? styleLine(r.text.strike) : null;
  if (l?.color && normalizeColor(l.color) === '#000000') out.push('text-decoration-color: var(--color-auto-line)');
  return out;
}

export function styleCss(sheet: StyleSheet): string {
  const rules: string[] = [];
  for (const style of Object.values(sheet.character ?? {})) {
    const resolved = resolveStyle(sheet, style.name, 'character');
    const decls = declarations(resolved);
    const attr = `[data-char-style="${cssString(style.name)}"]`;
    if (resolved.text.hidden) rules.push(...hiddenRules(attr, false));
    if (!decls.length) continue;
    rules.push(`.paper .tiptap ${attr} {\n  ${decls.join(';\n  ')};\n}`);
    const auto = autoLineDeclarations(resolved);
    if (auto.length) rules.push(`${DARK_PAPER} .tiptap ${attr} {\n  ${auto.join(';\n  ')};\n}`);
  }
  for (const style of Object.values(sheet.paragraph)) {
    const resolved = resolveStyle(sheet, style.name);
    const decls = declarations(resolved);
    // A character indent counts in the style's size, whatever the block's own mark or
    // runs say (probed in LibreOffice); indent.ts reads it.
    if (finite(resolved.text.fontSizePt)) decls.push(`--char-unit: ${resolved.text.fontSizePt}pt`);
    // A list label follows its text to the centre or the far side (editor.css --label-in-line).
    const align = resolved.para.textAlign;
    if (align === 'center' || align === 'right') decls.push('--label-ltr: ');
    if (align === 'center' || align === 'left') decls.push('--label-rtl: ');
    const attr = `[data-style="${cssString(style.name)}"]`;
    if (resolved.text.hidden) rules.push(...hiddenRules(attr, true));
    // An index row's lines, which a paragraph's runs draw themselves (runBox.ts).
    const { underline, strike } = resolved.text;
    if (underline || strike) rules.push(`.paper .tiptap .toc-entry${attr} {\n  ${textDeclarations({ underline, strike }).join(';\n  ')};\n}`);
    if (!decls.length) continue;
    const selectors = [`.paper .tiptap ${attr}`];
    if (finite(style.outlineLevel) && style.outlineLevel) selectors.push(`.paper .tiptap h${style.outlineLevel}:not([data-style])`);
    if (style.outlineLevel === 1) selectors.push('.paper .tiptap .toc-title:where(:not([data-style]))'); // the index heads its list like any chapter
    // The generated index carries no style name, and a word processor bases its own
    // index styles on the default one — so it follows the document's body text. A
    // header/footer zone takes the style's text half alone (below), as its importers bake
    // the rest in; :where keeps the selector's weight what it was.
    // The line the endnotes' separator stands in (editor.css, data-endnotes-run-on).
    const { fontFamily, fontSizePt } = resolved.text;
    if (style.name === DEFAULT_STYLE && fontFamily && fontSizePt) {
      rules.push(`.paper .tiptap :is(.note[data-note-kind='endnote'], .note-section) {\n  --endnote-band: ${Math.round(singleLineHeight(fontFamily) * fontSizePt * 20) / 20}pt;\n}`);
    }
    if (style.name === DEFAULT_STYLE) selectors.push('.paper .tiptap p:not([data-style]):where(:not(.hf-zone *))', '.paper .tiptap .toc');
    rules.push(`${selectors.join(',\n')} {\n  ${decls.join(';\n  ')};\n}`);
    // A note stands at its style's indent in place of the editor's own hang (editor.css .note).
    if (resolved.para.indent || resolved.para.indentFirst) {
      rules.push(`.paper .tiptap .note${attr} {\n  --note-hang: max(0px, -1 * var(--indent-first, 0px));\n  text-indent: var(--indent-first, 0px);\n  margin-inline-start: calc(var(--ind, 0px) + var(--box-hang, 0px));\n  padding-inline-start: calc(var(--pad-start) - var(--box-hang) - var(--box-out, 0px));\n}`);
    }
    rules.push(...inkRules(resolved, selectors));
    const auto = autoLineDeclarations(resolved);
    if (auto.length) rules.push(`${selectors.map((s) => s.replace('.paper', DARK_PAPER)).join(',\n')} {\n  ${auto.join(';\n  ')};\n}`);
    // Blocks of one ruled style in a row are one box (editor.css data-pjoin-*): the rule
    // and its gap are drawn above the first and below the last only.
    const p = resolved.para;
    if ([p.borderLeft, p.borderRight].some((b) => b && b !== 'none')) {
      rules.push(`.paper[data-rules-outside] .tiptap .tableWrapper:has(:is(td, th) ${attr}) {\n  overflow: visible;\n}`);
    }
    if (p.borderJoin !== false && [p.borderTop, p.borderRight, p.borderBottom, p.borderLeft].some((b) => b && b !== 'none')) {
      // A block with rules of its own is joined by paragraphBox.ts, or stands alone, as one that says so does.
      const like = `${attr}:not([data-pborder-top], [data-pborder-right], [data-pborder-bottom], [data-pborder-left], [data-border-join="false"])`;
      rules.push(`.paper .tiptap ${like}:has(+ ${like}) {\n  border-bottom-style: none;\n  padding-bottom: 0;\n}`,
        `.paper .tiptap ${like} + ${like} {\n  border-top-style: none;\n  padding-top: 0;\n}`,
        // The space between stays inside the box where it is padding (editor.css data-pjoin-prev).
        `.paper:not([data-spacing-model='max']) .tiptap ${like} + ${like}:not(.columns-node *) {\n  padding-top: var(--space-before);\n}`,
        `.paper:not([data-spacing-model='max']) .tiptap ${like}:has(+ ${like}):not(.columns-node *) {\n  margin-bottom: 0 !important;\n  padding-bottom: var(--space-after, 0px);\n}`);
    }

    // An index's rows are no blocks of their own, so what paragraphStyle.ts decorates is a rule here.
    if (p.contextualSpacing) {
      const row = `.paper .tiptap .toc-entry${attr}`;
      rules.push(`${row}:has(+ ${row.slice('.paper .tiptap '.length)}) {\n  margin-bottom: 0;\n}`, `${row} + .toc-entry${attr} {\n  --space-before: 0pt;\n}`);
    }

    // A list marker inherits the item's own font, never its paragraph's, so the item
    // carries the style's text half too — else the number renders in the editor
    // default while the text it labels follows the style.
    const text = textDeclarations(resolveStyle(sheet, style.name).text, false, false);
    if (!text.length) continue;
    const items = [`.paper .tiptap li:has(> ${attr})`];
    if (style.name === DEFAULT_STYLE) {
      items.push('.paper .tiptap li:has(> p:not([data-style]))');
      // A header/footer zone is a paragraph of the file too, and both formats base its
      // style on the default one — without this it renders in the editor's own font.
      // The off-screen editor the band is measured from gets it too.
      // On the zone's editor itself, over the font `.paper .tiptap` sets there.
      items.push('.paper .hf-zone .tiptap.ProseMirror');
    }
    rules.push(`${items.join(',\n')} {\n  ${text.join(';\n  ')};\n}`);
    // Its paragraphs take their line from the font's variables, as the body's do.
    const zoneFont = style.name === DEFAULT_STYLE && resolveStyle(sheet, style.name).text.fontFamily;
    const zoneLine = zoneFont ? naturalLineDeclarations(zoneFont) : [];
    if (zoneLine.length) rules.push(`.paper .hf-zone .tiptap.ProseMirror {\n  ${zoneLine.join(';\n  ')};\n}`);
  }
  // Table styles last: their cell selectors must outrank the paragraph rules above.
  const table = tableStyleCss(sheet.table ?? {});
  if (table) rules.push(table);
  const outline = outlineCss(sheet.outline, (t) => textDeclarations(t));
  if (outline) rules.push(outline);
  return rules.join('\n\n');
}

// ---- block ⇄ style ------------------------------------------------------------------

type BlockNode = { type?: { name: string }; attrs?: Record<string, unknown> };
type BlockMark = { type: { name: string } | string; attrs?: Record<string, unknown> };

// The formatting a block currently shows, read off its attrs and the marks of its text —
// the raw material for "new style from selection".
export function propsFromBlock(node: BlockNode, marks: BlockMark[] = []): ResolvedStyle {
  const a = node.attrs ?? {};
  const para: ParaProps = {};
  // Every block carries textAlign:'left' (the TextAlign extension's default), so only a
  // real choice counts as the block's own alignment.
  const ta = a.textAlign;
  if (ta === 'center' || ta === 'right' || ta === 'justify') para.textAlign = ta;
  if (typeof a.lineHeight === 'string' && a.lineHeight) para.lineHeight = a.lineHeight;
  if (typeof a.spaceBefore === 'number') para.spaceBefore = a.spaceBefore;
  if (typeof a.spaceAfter === 'number') para.spaceAfter = a.spaceAfter;
  if (typeof a.indent === 'number' && a.indent > 0) para.indent = a.indent;
  if (typeof a.indentFirst === 'number' && a.indentFirst !== 0) para.indentFirst = a.indentFirst;
  if (typeof a.backgroundColor === 'string' && a.backgroundColor) para.backgroundColor = a.backgroundColor;
  for (const side of ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'] as const) {
    const v = a[side];
    if (typeof v === 'string' && v) para[side] = v;
  }
  if (typeof a.borderPadding === 'number' || typeof a.borderPadding === 'string') para.borderPadding = a.borderPadding;
  if (typeof a.borderJoin === 'boolean') para.borderJoin = a.borderJoin;

  const text: TextProps = {};
  // The paragraph-mark size sizes the block itself; a run's own size wins below.
  if (typeof a.fontSize === 'string' && a.fontSize) text.fontSizePt = parseFloat(a.fontSize);
  const nameOf = (m: BlockMark) => (typeof m.type === 'string' ? m.type : m.type.name);
  for (const mark of marks) {
    const name = nameOf(mark);
    if (name === 'bold') text.bold = true;
    else if (name === 'italic') text.italic = true;
    else if (name === 'underline' || name === 'strike') {
      text[name] = lineValue(markLine(mark.attrs, name));
    }
    else if (name === 'textStyle') {
      const attrs = mark.attrs ?? {};
      if (typeof attrs.fontFamily === 'string' && attrs.fontFamily) text.fontFamily = attrs.fontFamily;
      if (typeof attrs.fontFamilyAsian === 'string' && attrs.fontFamilyAsian) text.fontFamilyAsian = attrs.fontFamilyAsian;
      if (typeof attrs.fontSize === 'string' && attrs.fontSize) text.fontSizePt = parseFloat(attrs.fontSize);
      if (typeof attrs.color === 'string' && attrs.color) text.color = attrs.color;
      const features = normalizeFeatures(attrs.fontFeatures);
      if (features) text.fontFeatures = features;
      if (attrs.fontWeight === 'normal') text.bold = false;
      if (attrs.fontStyle === 'normal') text.italic = false;
      if (attrs.noUnderline === true) text.underline = false;
      if (attrs.noStrike === true) text.strike = false;
    }
  }
  return { para, text };
}

/** Direct formatting as the CSS a drawn row takes over its style's rule (tableOfContents.ts). */
export const formatDeclarations = (r: ResolvedStyle): string[] => {
  const { underline, strike } = r.text;
  const off = underline === false || strike === false ? ['text-decoration: none'] : [];
  return [...declarations(r), ...(underline || strike ? textDeclarations({ underline, strike }) : off)];
};

// What `shown` declares beyond `base` — a style's own properties (LibreOffice's
// "new style from selection" stores exactly this against the parent).
export function styleDelta(shown: ResolvedStyle, base: ResolvedStyle): ResolvedStyle {
  const pick = <T extends object>(a: T, b: T): T => {
    const out = {} as T;
    for (const key of Object.keys(a) as (keyof T)[]) {
      // By value: a line or an effect is an object.
      if (a[key] !== undefined && JSON.stringify(a[key]) !== JSON.stringify(b[key])) out[key] = a[key];
    }
    return out;
  };
  return { para: pick(shown.para, base.para), text: pick(shown.text, base.text) };
}

// A name that isn't taken yet ("Style", "Style 2", …).
export function uniqueStyleName(sheet: StyleSheet, base: string, family: StyleFamily = 'paragraph'): string {
  const styles: Record<string, unknown> = sheet[family] ?? sheet.paragraph;
  if (!styles[base]) return base;
  for (let i = 2; ; i++) if (!styles[`${base} ${i}`]) return `${base} ${i}`;
}
