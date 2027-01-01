// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The document as Rich Text Format: paragraphs and headings with their styles, character
// formatting, fonts and colours, lists, tables, PNG/JPEG pictures, notes and the page.
// DOM-free, so it runs in a unit test as in the app (docs/architecture/text-formats.md).

import { momentOf } from '../utils/changeTime';
import { inkClass } from '../utils/color';
import { SHAPE_TYPES, WARP_TYPES } from '../utils/rtfShapes';
import { columnWidthsFor, twipsToCm } from '../utils/columnWidths';
import { Fragment, type Mark, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import type { HfExport } from './odt';
import { setPerSection, type HfDoc, type HfSet } from '../storage/headerFooter';
import type { PageNumbering } from '../storage/pageNumbering';
import { borderPaddings, borderSides, EMPTY_PAGE_DECOR, pictureMarkSize, watermarkSize, type PageBorder, type PageDecor, type PageMark } from '../storage/pageDecor';
import { documentMarks } from '../storage/pageMarks';
import { DEFAULT_LINE_NUMBERING } from '../storage/lineNumbering';
import type { PageMargins } from '../storage/pageMargins';
import { lookOf, type Look } from '../storage/sectionLook';
import { asPageFieldFormat, pageFieldInstr, pageFieldNumber } from '../utils/pageFieldFormat';
import { pageDimsCm } from '../storage/pageFormat';
import { getSchema } from '@tiptap/core';
import { zoneExtensions } from '../editor/extensions';
import { HEADING_FONT, HEADING_STYLE_OVERRIDES } from '../styles/headings';
import { headerRowCount } from '../utils/headerRows';
import { keptPictureFor, svgToPngDataUrl } from '../import/imageFormats';
import { DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT, docxPicture, findFormat } from '../utils/dateTime';
import { headingNumbers } from '../editor/extensions/outline';
import { DEFAULT_OUTLINE_LEVEL, isBulletLabel, labelAlignOf, listBase, MAX_OUTLINE_LEVELS, numberingLevel, outlineIsEmpty, outlineLists, type OutlineLevel } from '../styles/outlineNumbering';
import { chainOf, chainParts, ownChain } from '../utils/orderedListTypes';
import { besideBox, countedLists, itemPlaces, joinedColumns, leafShown, innerListPlace, listLabel, listLevelLook, topListPlace, type ListLevelLook, type ListPlace } from './textExport';
import { styleLevelMarker, withOwnMarker, type MarkerFormat } from '../editor/extensions/listMarker';
import { asLevel, asPictureBorder } from '../utils/pictureLook';
import { padOn, parseBorderAttr } from '../editor/extensions/tableCellBorders';
import { DEFAULT_CELL_PADDING, parseCellPadding } from '../editor/extensions/tableCellPadding';
import { moveRuledIndents } from '../styles/ruledIndents';
import { withDroppedSpace } from '../editor/extensions/paragraphStyle';
import { drawnNoteHang, NOTE_HANG_CM, noteMarkHangs, noteParaAttrs } from '../utils/noteParagraph';
import { effectiveListLevel } from '../styles/listStyles';
import { DEFAULT_STYLE, headingOf, isAbstractStyle, lineMarkAttrs, resolveStyle, styleLine, type ParaProps, type ResolvedStyle, type StyleSheet, type TextProps } from '../styles/styleSheet';
import { parseLatex } from '../math/latex';
import { asFillGradient, asShapeShadow, asTextArea, boxHeads, foldAngle, SHAPES, holdsNoText, isLineKind, isShapeKind, shapeWidthPx, parseSvgPath, type PathHeads, type ShapeKind } from '../utils/shapes';
import { asTextWarp, FONTWORK_MODIFIERS, type TextWarp } from '../utils/textWarp';
import { indexPageText } from '../editor/extensions/indexEntry';
import { linkIndexRows } from './indexLinks';
import { leaderOfLevel, levelFormats, levelIndentCm, levelLeaders, levelTextStops, pagelessLevels, tabOfLevel, tocTitle, type TocEntry } from '../editor/extensions/tableOfContents';
import { edgeInsets } from '../editor/extensions/textBox';
import { colorModeOf, cropOf, wrapGap } from '../editor/extensions/image';
import { shareAbove } from '../utils/frameAlign';
import { opensSection, sectionOpenerIn, setsInUse } from '../utils/sectionOpener';
import { rtfMath } from '../math/rtfMath';
import { formulaFonts, type FormulaFonts } from '../math/formulaFonts';
import { dropCapChars, dropCapSize, normalizeDropCap } from '../editor/extensions/dropCap';
import { normalizeFramePr, type FramePr } from '../editor/extensions/paragraphFrame';
import { emphasisToWord, isEmphasis } from '../editor/extensions/textEffects';
import { tableSpaceToParagraphs } from './tableSpace';
import { isTextAnimation, TEXT_ANIMATIONS, textCombineOf, textRotationOf, type TextCombine } from '../utils/eastAsianLayout';
import { lcidOf } from '../utils/lcid';
import type { LineNumbering } from '../storage/lineNumbering';
import { DEFAULT_NOTE_SETTINGS, type NoteFormat, type NoteRestart, type NoteSettings } from '../storage/noteSettings';
import { wordLayout, type SpacingAtPageStart } from '../storage/spacingModel';

// The underline mark's control word: words only, a thick shape, else the shape.
const RTF_SHAPE: Record<string, string> = { '': '\\ul', double: '\\uldb', dotted: '\\uld', dashed: '\\uldash', wavy: '\\ulwave' };
const RTF_THICK: Record<string, string> = { '': '\\ulth', dotted: '\\ulthd', dashed: '\\ulthdash', wavy: '\\ulhwave' };
function rtfUnderline(a: Record<string, unknown>): string {
  const shape = typeof a.lineStyle === 'string' ? a.lineStyle : '';
  if (a.lineWords) return '\\ulw';
  return (a.lineBold === true ? RTF_THICK[shape] : undefined) || RTF_SHAPE[shape] || '\\ul';
}

// Emphasis marks as the format names them, and two lines in one by its brackets.
const RTF_EMPHASIS: Record<string, string> = { dot: '\\accdot', comma: '\\acccomma', circle: '\\acccircle', underDot: '\\accunderdot' };
const TWO_IN_ONE: TextCombine[] = ['none', 'round', 'square', 'angle', 'curly'];

/** A run's or a style's words both state alike: `kerning`, marks, East Asian layout, animation, languages. */
function sharedRunProps(t: Record<string, unknown>): string {
  let out = '';
  // The size kerning starts at, in half-points; the smallest where a file names none.
  if (typeof t.kerning === 'boolean') out += `\\kerning${t.kerning ? Math.max(1, round((Number(t.kernFromPt) || 0) * 2)) : 0}`;
  if (isEmphasis(t.emphasis)) out += RTF_EMPHASIS[emphasisToWord(t.emphasis)] ?? '\\accdot';
  else if (t.emphasis === false) out += '\\accnone';
  const combine = textCombineOf(t.textCombine);
  if (combine) out += `\\twoinone${TWO_IN_ONE.indexOf(combine)}`;
  if (textRotationOf(t.textRotation)) out += `\\horzvert${t.textRotationFit ? 1 : 0}`;
  if (isTextAnimation(t.textAnimation)) out += `\\animtext${(TEXT_ANIMATIONS.indexOf(t.textAnimation) + 1) % TEXT_ANIMATIONS.length}`;
  return out + languages(t);
}

/** The western and the East Asian language; one without a number in RTF is left out. */
function languages(t: Record<string, unknown>): string {
  const west = lcidOf(t.lang), asian = lcidOf(t.langAsian);
  return (west ? `\\lang${west}` : '') + (asian ? `\\langfe${asian}` : '');
}

/** A paragraph frame's place and size (`\\pvpg`, `\\posx`, `\\absw`…); its text flows round it. */
function frameWords(f: FramePr): string {
  const n = (v: string | undefined) => (v != null && Number.isFinite(Number(v)) ? round(Number(v)) : null);
  const at = (axis: 'x' | 'y', v: number | null) => (v == null ? '' : v < 0 ? `\\posneg${axis}${v}` : `\\pos${axis}${v}`);
  const side = (axis: 'x' | 'y', v: string | undefined) => ({ left: 'l', center: 'c', right: 'r', top: 't', bottom: 'b', inside: axis === 'x' ? 'i' : 'in', outside: axis === 'x' ? 'o' : 'out' } as Record<string, string>)[v ?? ''];
  const h = n(f.h), w = n(f.w), hGap = n(f.hSpace), vGap = n(f.vSpace);
  const x = side('x', f.xAlign), y = side('y', f.yAlign);
  return (({ page: '\\pvpg', margin: '\\pvmrg' } as Record<string, string>)[f.vAnchor ?? ''] ?? '\\pvpara')
    + (({ page: '\\phpg', margin: '\\phmrg' } as Record<string, string>)[f.hAnchor ?? ''] ?? '\\phcol')
    + (x ? `\\posx${x}` : at('x', n(f.x))) + (y ? `\\posy${y}` : at('y', n(f.y)))
    + (w ? `\\absw${w}` : '') + (h ? `\\absh${f.hRule === 'exact' ? -h : h}` : '')
    + (hGap ? `\\dfrmtxtx${hGap}` : '') + (vGap ? `\\dfrmtxty${vGap}` : '')
    + (({ around: '\\wraparound', tight: '\\wraptight', through: '\\wrapthrough', none: '\\overlay', notBeside: '\\nowrap' } as Record<string, string>)[f.wrap ?? ''] ?? '')
    + (f.dropCap === 'drop' || f.dropCap === 'margin' ? `\\dropcapli${n(f.lines) ?? 1}\\dropcapt${f.dropCap === 'margin' ? 2 : 1}` : '');
}

export interface RtfPage {
  /** The document's language and its East Asian one, as tags. */
  lang?: string | null;
  langAsian?: string | null;
  lineNumbering?: LineNumbering;
  hyphenate?: boolean;
  tabIntervalCm?: number;
  /** Paper in cm, as laid out (landscape already swapped). */
  widthCm: number;
  heightCm: number;
  margins: PageMargins;
  /** The zones and every section's own page setup (`hfOpts`); none, no header or footer. */
  hf?: HfExport;
  pageNumbering?: PageNumbering;
  /** Page colour, border and watermark. */
  decor?: PageDecor;
  rtl?: boolean;
  /** 'max': a paragraph's space above and the one below it overlap (`storage/spacingModel.ts`). */
  spacingModel?: 'add' | 'max';
  /** Side rules stand outside the text's indent already (`storage/rulesOutside.ts`). */
  rulesOutside?: boolean;
  /** 'sections': a page break drops its paragraph's space above, which RTF states as none. */
  spacingAtPageStart?: SpacingAtPageStart;
  /** How footnotes and endnotes count and where footnotes sit. */
  notes?: NoteSettings;
  /** Each formula's picture for a reader without RTF math (`mathPictures`, `formulaKey`). */
  mathPictures?: Map<string, MathPicture>;
}

/** A formula drawn as a PNG, its size in CSS px. */
export interface MathPicture { png: Uint8Array; width: number; height: number }

/** What a formula's picture depends on: its source, kind, size in pt, style, spacing and object fonts. */
export const formulaKey = (latex: string, display: boolean, sizePt: number, style: boolean | null = null, spacing: 'lo' | null = null, fonts: FormulaFonts | null = null) => `${display ? 1 : 0}${style == null ? '' : +style}${spacing ?? ''}${fonts ? JSON.stringify(fonts) : ''}|${sizePt}|${latex}`;
const fontsOf = (n: { attrs?: Record<string, unknown> }): FormulaFonts | null => formulaFonts(n.attrs?.fonts);
const styleOf = (n: { attrs?: Record<string, unknown> }): boolean | null => (typeof n.attrs?.displayStyle === 'boolean' ? n.attrs.displayStyle : null);
const spacingOf = (n: { attrs?: Record<string, unknown> }): 'lo' | null => (n.attrs?.spacing === 'lo' ? 'lo' : null);
// A node's or its JSON's marks: the mark type a name in JSON, a type in a node.
type MarkLike = { type: { name: string } | string; attrs?: Record<string, unknown> | null };
const formulaSizePt = (n: unknown) => points(((n as { marks?: readonly MarkLike[] }).marks ?? [])
  .find((m) => (typeof m.type === 'string' ? m.type : m.type.name) === 'textStyle')?.attrs?.fontSize) ?? 12;

// A note format as the document's footnote (`\\ftnn…`) or endnote (`\\aftnn…`) numbering word.
export const RTF_NOTE_FORMAT: Record<NoteFormat, string> = { '1': 'ar', a: 'alc', A: 'auc', aa: 'alc', AA: 'auc', i: 'rlc', I: 'ruc', '01, 02, 03, ...': 'ar', '*': 'chi' };

/** The document's note words: each kind's format, start and restart, where footnotes sit. */
function noteWords(n: NoteSettings): string {
  const f = n.footnote, e = n.endnote;
  const restart = (r: NoteRestart, pre: string) => r === 'page' && !pre ? '\\ftnrstpg' : r === 'document' ? `\\${pre}ftnrstcont` : `\\${pre}ftnrestart`;
  return `\\fet2${f.position === 'document' ? '\\enddoc' : '\\ftnbj'}\\aenddoc\\ftnn${RTF_NOTE_FORMAT[f.numFormat]}\\ftnstart${f.startAt}${restart(f.restart, '')}`
    + `\\aftnn${RTF_NOTE_FORMAT[e.numFormat]}\\aftnstart${e.startAt}${restart(e.restart, 'a')}`;
}

// A page-number format as a section's \pgn word.
const PGN: Record<string, string> = { '1': '\\pgndec', i: '\\pgnlcrm', I: '\\pgnucrm', a: '\\pgnlcltr', A: '\\pgnucltr', aa: '\\pgnlcltr', AA: '\\pgnucltr', '-1-': '\\pgnid' };
// A part that is a section break (its `\sect` ends the paragraph before it), and a table's end.
const SECT = '\u0001';
const ROW_END = '\u0000';
let zoneSchema: Schema | undefined;

/** An ISO time as an annotation's `\atndate`, the packed DTTM RTF counts in; '' for none. */
function atnDate(iso: string): string {
  const d = momentOf(iso);
  if (!iso || isNaN(d.getTime())) return '';
  const v = d.getMinutes() + (d.getHours() << 6) + (d.getDate() << 11) + ((d.getMonth() + 1) << 16) + ((d.getFullYear() - 1900) << 20) + d.getDay() * 2 ** 29;
  // A signed 32-bit number: the weekday's bits make the later days of a week negative.
  return `{\\*\\atndate ${v | 0}}`;
}

/** Parts as one body: a paragraph closed by `\par`, a table by its `\row`, a section by `\sect`. */
function joinParts(parts: string[]): string {
  let body = '';
  parts.forEach((p, i) => {
    const next = parts[i + 1];
    if (p.startsWith(SECT)) body += `${p.slice(1)}\n`;
    else if (p.endsWith(ROW_END)) body += `${p.slice(0, -1)}\n${next?.startsWith(SECT) ? '\\pard\\plain\\s0 ' : ''}`;
    else body += `${p}${next && !next.startsWith(SECT) ? '\\par' : ''}\n`;
  });
  const last = parts[parts.length - 1];
  if (!last || last.endsWith(ROW_END) || last.startsWith(SECT)) body += '\\pard\\plain\\s0 \n';
  return body;
}

const BODY_FONT = 'Liberation Serif';
const TWIPS_PER_CM = 1440 / 2.54;
// RTF numbers are 32-bit integers.
const round = (n: number) => Math.min(0x7fffffff, Math.max(-0x7fffffff, Math.round(n)));
const twips = (cm: number) => round(cm * TWIPS_PER_CM);
// A size in points, for the text of every script: right-to-left text reads `\afs`.
const fs = (pt: number) => `\\rtlch\\afs${round(pt * 2)}\\ltrch\\fs${round(pt * 2)}`;
const sp = (name: string, v: string | number) => `{\\sp{\\sn ${name}}{\\sv ${v}}}`;

const bgr = (hex: string) => { const c = hexColor(hex) ?? '000000'; return parseInt(c.slice(4, 6) + c.slice(2, 4) + c.slice(0, 2), 16); };
const DASHES: Record<string, number> = { dot: 2, dash: 1, dashDot: 3 };
const dashProp = (dash: unknown) => (DASHES[String(dash)] ? sp('lineDashing', DASHES[String(dash)]) : '');

/** A picture's turn, flips, outline and alternative text, as a drawing's properties. */
function turnProps(a: Record<string, unknown>): string {
  const line = asPictureBorder(a.border);
  const turn = Number(a.rotation) || 0;
  return (a.flipH === true ? sp('fFlipH', 1) : '') + (a.flipV === true ? sp('fFlipV', 1) : '')
    + (turn ? sp('rotation', round(turn * 65536)) : '') + (typeof a.alt === 'string' && a.alt ? sp('wzDescription', rtfText(a.alt)) : '')
    + (line ? sp('fLine', 1) + sp('lineColor', bgr(line.color)) + sp('lineWidth', round(line.widthPt * 12700)) + dashProp(line.dash) : '');
}

function shadowProps(a: Record<string, unknown>): string {
  const shadow = asShapeShadow(a.shadow), emu = (px: number) => round((px * 914400) / 96);
  return shadow ? sp('fShadow', 1) + sp('shadowColor', bgr(shadow.color)) + sp('shadowOffsetX', emu(shadow.x)) + sp('shadowOffsetY', emu(shadow.y))
    + sp('shadowOpacity', round(shadow.opacity * 65536)) + (shadow.blur ? sp('shadowSoftness', emu(shadow.blur)) : '') : '';
}

// A picture's shadow, levels and colours. The contrast is a slope, the brightness half the range.
function lookProps(a: Record<string, unknown>): string {
  const mode = colorModeOf(a.colorMode), washed = mode === 'watermark';
  const contrast = washed ? -70 : asLevel(a.contrast) ?? 0, bright = washed ? 70 : asLevel(a.brightness) ?? 0;
  return shadowProps(a) + (contrast ? sp('pictureContrast', Math.min(0x7fffffff, round(contrast > 0 ? 6553600 / (100 - contrast || 0.01) : 65536 + contrast * 655.36))) : '')
    + (bright ? sp('pictureBrightness', round(bright * 327.68)) : '') + (mode === 'greyscale' ? sp('pictureGray', 1) : mode === 'mono' ? sp('pictureBiLevel', 1) : '');
}

/** A `\\pict`'s size, `w`×`h` twips as shown: its goal is the whole picture's, `\\piccrop…` cut off it. */
function pictLook(a: Record<string, unknown>, w: number, h: number): string {
  const c = cropOf(a.crop) ?? { l: 0, t: 0, r: 0, b: 0 };
  const fullW = w / (1 - c.l - c.r), fullH = h / (1 - c.t - c.b);
  const cut = (side: string, v: number) => (round(v) ? `\\piccrop${side}${round(v)}` : '');
  return `\\picwgoal${round(fullW)}\\pichgoal${round(fullH)}${cut('l', c.l * fullW)}${cut('t', c.t * fullH)}${cut('r', c.r * fullW)}${cut('b', c.b * fullH)}`;
}
// The binary drawing format's shape types (`shapeType`) of each kind, and of WordArt's warps
// from 136 on, in this order.
const isList = (n: PMNode) => n.type.name === 'bulletList' || n.type.name === 'orderedList';

/** Text with RTF's three specials escaped and everything past ASCII as `\uN?`. */
export function rtfText(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const c = s.charCodeAt(i);
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (ch === '\t') out += '\\tab ';
    else if (ch === '\n') out += '\\line ';
    else if (c < 0x20) continue;
    else if (c < 0x80) out += ch;
    // UTF-16 units, signed, a surrogate pair as two: what RTF readers expect. Half a pair
    // is no character: U+FFFD, as UTF-8 would write it.
    else if (c >= 0xd800 && c <= 0xdfff && !(c < 0xdc00 ? /[\udc00-\udfff]/.test(s[i + 1] ?? '') : /[\ud800-\udbff]/.test(s[i - 1] ?? ''))) out += '\\u-3?';
    else out += `\\u${c > 32767 ? c - 65536 : c}?`;
  }
  return out;
}

/** A size such as `14pt`, `16px` or a number of points, in points. */
function points(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return null;
  return v.endsWith('px') ? n * 0.75 : v.endsWith('cm') ? (n / 2.54) * 72 : n;
}

function hexColor(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(s);
  if (m) return m[1];
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m) return m[1] + m[1] + m[2] + m[2] + m[3] + m[3];
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(s);
  if (rgb) return rgb.slice(1, 4).map((x) => Math.min(255, +x).toString(16).padStart(2, '0')).join('');
  return null;
}

const TAB_LEADERS: Record<string, string> = { '.': '\\tldot', '-': '\\tlhyph', _: '\\tlul', '·': '\\tlmdot' };

const firstFamily = (v: string) => v.split(',')[0].trim().replace(/^["']|["']$/g, '');

function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
function hexLines(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 64) {
    let line = '';
    for (let k = i; k < Math.min(bytes.length, i + 64); k++) line += HEX[bytes[k]];
    lines.push(line);
  }
  return lines.join('\n');
}

/** A PNG's or JPEG's size in pixels from its header, or null. */
export function pictureSize(bytes: Uint8Array, kind: 'png' | 'jpeg'): { w: number; h: number } | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === 'png') return bytes.length > 24 ? { w: v.getUint32(16), h: v.getUint32(20) } : null;
  for (let i = 2; i + 9 < bytes.length;) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    const len = v.getUint16(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: v.getUint16(i + 5), w: v.getUint16(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

// The numbering formats RTF names (\levelnfc); any other script counts in digits.
const NFC: Record<string, number> = { '1': 0, I: 1, i: 2, A: 3, a: 4, AA: 3, aa: 4, '01, 02, 03, ...': 22, '001, 002, 003, ...': 62, '0001, 0002, 0003, ...': 63, '00001, 00002, 00003, ...': 64 };

// With what stands round the label: at the hang's end, before a space or nothing, in a format of its own.
type ListLevel = ListLevelLook & { right?: boolean; follow?: 0 | 1 | 2; marker?: Partial<MarkerFormat> | null };

function levelLook(list: PMNode, at: ListPlace): ListLevel {
  const eff = effectiveListLevel(list.attrs, list.type.name === 'orderedList', at.style, at.depth + 1);
  const marker = withOwnMarker(list.attrs.markerFormat, styleLevelMarker(list, at.style, at.depth + 1) as MarkerFormat | null);
  return { ...listLevelLook(list, at), right: eff.markerAlign === 'right', follow: eff.markerSuffix === 'space' ? 1 : eff.markerSuffix === 'nothing' ? 2 : 0, marker };
}
interface ListDef {
  /** `\\ls`, and the `\\listid` it stands over: its own, else the list's it overrides. */
  id: number; base: number;
  levels: ListLevel[];
  /** The levels its lists use. */
  reached: boolean[];
}

const sameLevel = (a: ListLevel, b: ListLevel) => {
  const look = ({ marginCm: _m, hangCm: _h, outer: _o, parents, ...l }: ListLevel) => JSON.stringify({ ...l, parents: parents.length });
  return look(a) === look(b);
};

type ChapterLevel = OutlineLevel & { id: number; look: ListLevel; props: string };
class RtfWriter {
  private fonts = new Map<string, number>([[BODY_FONT, 0], [HEADING_FONT, 1]]);
  private colors = new Map<string, number>();
  readonly lists: ListDef[] = [];
  // The ordered list before in the same parent.
  private prevList: ListDef | null = null;
  private chapters: { levels: ChapterLevel[]; labels: Map<PMNode, string> } | null = null;
  mathPictures?: Map<string, MathPicture>;
  private notes = new Map<string, PMNode[]>();
  // The document's named styles past the headings' \s1–\s9, numbered as the body meets them.
  private styles = new Map<string, number>();
  private charStyles = new Map<string, number>();

  constructor(doc: PMNode, private sheet?: StyleSheet) {
    doc.descendants((n) => {
      if (n.type.name !== 'note') return true;
      const id = String(n.attrs.id ?? '');
      this.notes.set(id, [...(this.notes.get(id) ?? []), n]);
      return false;
    });
    // A range stands in one text: in the body if any of it does, else in the box it opens in.
    const homes = new Map<string, PMNode | null>();
    const comments = (n: PMNode) => n.marks.filter((m) => m.type.name === 'comment' && m.attrs.id).map((m) => String(m.attrs.id));
    const walk = (parent: PMNode, box: PMNode | null, visit: (n: PMNode, box: PMNode | null, ids: string[]) => void) => parent.forEach((n) => {
      visit(n, box, comments(n));
      walk(n, box ?? (n.type.name === 'textBox' ? n : null), visit);
    });
    walk(doc, null, (_n, box, ids) => { for (const id of ids) if (!homes.has(id) || !box) homes.set(id, box); });
    walk(doc, null, (n, box, ids) => { for (const id of ids) if (homes.get(id) === box) { this.commentEnds.set(id, n); this.commentParts.add(n); } });
  }

  // Each comment's last node, where its range closes and its annotation follows; its number.
  private commentEnds = new Map<string, PMNode>();
  private commentNo = new Map<string, number>();
  // The nodes a comment's range counts; those of it in a box beside the text do not.
  private commentParts = new Set<PMNode>();
  // The note anchors and comments of the shape being written, which go beside it (`shape`).
  private beside = new Map<string, string>();

  /** A comment's annotation (`\atnid`…`\annotation`), its replies as annotations after it. */
  private annotation(no: number, a: Record<string, unknown>): string {
    const one = (author: string, date: string, text: string, ref: string) => {
      const initials = author.split(/\s+/).filter(Boolean).map((w) => w[0]).join('');
      const paras = text.split('\n').map((l) => `\\pard\\plain\\s0 ${rtfText(l)}`).join('\\par ');
      return `{\\*\\atnid ${rtfText(initials)}}{\\*\\atnauthor ${rtfText(author)}}\\chatn{\\*\\annotation${ref}${atnDate(date)}${paras}}`;
    };
    let out = one(String(a.author ?? ''), String(a.date ?? ''), String(a.text ?? ''), `{\\*\\atnref ${no}}`);
    for (const r of Array.isArray(a.replies) ? a.replies as { author?: string; date?: string; text?: string }[] : []) {
      out += one(String(r.author ?? ''), String(r.date ?? ''), String(r.text ?? ''), '');
    }
    return out;
  }

  font(name: string): number {
    const family = firstFamily(name);
    if (!this.fonts.has(family)) this.fonts.set(family, this.fonts.size);
    return this.fonts.get(family)!;
  }

  color(hex: string): number {
    if (!this.colors.has(hex)) this.colors.set(hex, this.colors.size + 1);
    return this.colors.get(hex)!;
  }

  fontTable(): string {
    const entries = [...this.fonts].map(([name, i]) => {
      const family = i === 0 ? '\\froman' : /sans|arial|helvetica|calibri|verdana/i.test(name) ? '\\fswiss' : /mono|courier/i.test(name) ? '\\fmodern' : '\\fnil';
      return `{\\f${i}${family}\\fcharset0 ${rtfText(name)};}`;
    });
    return `{\\fonttbl${entries.join('')}}`;
  }

  colorTable(): string {
    const rgb = [...this.colors.keys()].map((h) => `\\red${parseInt(h.slice(0, 2), 16)}\\green${parseInt(h.slice(2, 4), 16)}\\blue${parseInt(h.slice(4, 6), 16)};`);
    return `{\\colortbl;${rgb.join('')}}`;
  }

  // ---- characters ----------------------------------------------------------

  /** A style's text half as character formatting; `false` switches a property off. */
  textProps(t: TextProps): string {
    let out = '';
    if (t.fontFamily) out += `\\f${this.font(t.fontFamily)}`;
    out += this.asianFont(t.fontFamilyAsian) + sharedRunProps(t as Record<string, unknown>) + this.runBorder(t.textBorder, t.textBorderPadding);
    if (t.fontSizePt) out += `${fs(t.fontSizePt)}`;
    if (t.bold != null) out += t.bold ? '\\rtlch\\ab\\ltrch\\b' : '\\rtlch\\ab0\\ltrch\\b0';
    if (t.italic != null) out += t.italic ? '\\rtlch\\ai\\ltrch\\i' : '\\rtlch\\ai0\\ltrch\\i0';
    if (t.underline != null) out += t.underline ? rtfUnderline(lineMarkAttrs(styleLine(t.underline) ?? {}, 'underline') ?? {}) : '\\ulnone';
    if (t.strike != null) out += t.strike ? '\\strike' : '\\strike0';
    if (hexColor(t.color)) out += `\\cf${this.color(hexColor(t.color)!)}`;
    if (t.caps === 'uppercase') out += '\\caps';
    else if (t.caps === 'smallCaps') out += '\\scaps';
    if (t.hidden != null) out += t.hidden ? '\\v' : '\\v0';
    if (t.highlight) out += `\\chcbpat${hexColor(t.highlight) ? this.color(hexColor(t.highlight)!) : 0}`;
    if (t.vertAlign === 'superscript') out += '\\super';
    else if (t.vertAlign === 'subscript') out += '\\sub';
    if (t.textPosition) out += t.textPosition > 0 ? `\\up${round(t.textPosition * 2)}` : `\\dn${round(-t.textPosition * 2)}`;
    if (t.letterSpacingPt) out += `\\expndtw${round(t.letterSpacingPt * 20)}`;
    if (t.textScale) out += `\\charscalex${round(t.textScale)}`;
    if (t.outline) out += '\\outl';
    if (t.shadow) out += '\\shad';
    if (t.relief === 'embossed') out += '\\embo';
    else if (t.relief === 'engraved') out += '\\impr';
    return out;
  }

  /** The font of Chinese, Japanese and Korean text (`\\dbch`), back to the others' run after it. */
  private asianFont(v: unknown): string {
    return typeof v === 'string' && v ? `\\dbch\\af${this.font(v)}\\loch` : '';
  }

  private runBorder(v: unknown, padding: unknown): string {
    if (v === 'none') return '\\chbrdr\\brdrnone';
    const line = this.border(v), pad = round((Number(padding) || 0) * 20);
    return line ? `\\chbrdr${line}${pad ? `\\brsp${pad}` : ''}` : '';
  }

  runProps(marks: readonly Mark[]): string {
    let out = '';
    for (const m of marks) {
      const a = m.attrs;
      switch (m.type.name) {
        case 'charStyle': if (this.sheet && a.name) out += this.charStyleNo(String(a.name)) + this.textProps(resolveStyle(this.sheet, String(a.name), 'character').text); break;
        case 'bold': out += '\\rtlch\\ab\\ltrch\\b'; break;
        case 'italic': out += '\\rtlch\\ai\\ltrch\\i'; break;
        case 'underline':
          out += rtfUnderline(a);
          if (hexColor(a.lineColor)) out += `\\ulc${this.color(hexColor(a.lineColor)!)}`;
          break;
        case 'strike': out += a.lineStyle === 'double' ? '\\striked1' : '\\strike'; break;
        case 'subscript': out += '\\sub'; break;
        case 'superscript': out += '\\super'; break;
        case 'highlight': {
          out += `${this.onDark && a.color !== 'transparent' ? '\\cf0' : ''}\\chcbpat${a.color === 'transparent' ? 0 : this.color(hexColor(a.color) ?? 'ffff00')}`;
          break;
        }
        case 'textStyle': {
          if (typeof a.fontFamily === 'string' && a.fontFamily) out += `\\f${this.font(a.fontFamily)}`;
          out += this.asianFont(a.fontFamilyAsian) + sharedRunProps(a) + this.runBorder(a.textBorder, a.textBorderPadding);
          if (Number(a.fitTextWidth) > 0) out += `\\fittext${round(Number(a.fitTextWidth) * 20)}`;
          const size = points(a.fontSize);
          if (size) out += `${fs(size)}`;
          if (a.fontWeight === 'bold' || Number(a.fontWeight) >= 600) out += '\\rtlch\\ab\\ltrch\\b';
          else if (a.fontWeight) out += '\\rtlch\\ab0\\ltrch\\b0';
          if (a.fontStyle === 'italic' || a.fontStyle === 'oblique') out += '\\rtlch\\ai\\ltrch\\i';
          else if (a.fontStyle) out += '\\rtlch\\ai0\\ltrch\\i0';
          if (a.noUnderline) out += '\\ulnone';
          if (a.noStrike) out += '\\strike0';
          if (Number(a.textScale) > 0) out += `\\charscalex${round(Number(a.textScale))}`;
          if (hexColor(a.color)) out += `\\cf${this.color(hexColor(a.color)!)}`;
          if (a.caps === 'uppercase') out += '\\caps';
          else if (a.caps === 'smallCaps') out += '\\scaps';
          const spacing = points(a.letterSpacing);
          if (spacing) out += `\\expndtw${round(spacing * 20)}`;
          if (a.hidden) out += '\\v';
          if (a.outline) out += '\\outl';
          if (a.shadow) out += '\\shad';
          if (a.relief === 'embossed') out += '\\embo';
          else if (a.relief === 'engraved') out += '\\impr';
          const up = points(a.textPosition);
          if (up) out += up > 0 ? `\\up${round(up * 2)}` : `\\dn${round(-up * 2)}`;
          break;
        }
      }
    }
    return out;
  }

  picture(node: PMNode): string {
    const src = String(node.attrs.src ?? '');
    // A metafile the picture was read from goes back as itself (a WMF without its placeable header).
    const kept = keptPictureFor(node.attrs, 'docx');
    if (kept && (kept.ext === 'emf' || kept.ext === 'wmf') && typeof node.attrs.width === 'number' && typeof node.attrs.height === 'number') {
      const placeable = kept.ext === 'wmf' && kept.bytes[0] === 0xd7 && kept.bytes[1] === 0xcd;
      const bytes = placeable ? kept.bytes.subarray(22) : kept.bytes;
      const [w, h] = [node.attrs.width, node.attrs.height];
      const pict = `{\\pict\\${kept.ext === 'emf' ? 'emfblip' : 'wmetafile8'}\\picw${round(w * 2540 / 96)}\\pich${round(h * 2540 / 96)}${pictLook(node.attrs, w * 15, h * 15)}\n${hexLines(bytes)}\n}`;
      return this.floating(node.attrs, round(w * 15), round(h * 15), pict);
    }
    const m = /^data:image\/(png|jpe?g);base64,(.*)$/s.exec(src);
    if (!m) return node.attrs.alt ? rtfText(String(node.attrs.alt)) : '';
    const kind = m[1] === 'png' ? 'png' : 'jpeg';
    const bytes = base64Bytes(m[2].replace(/\s+/g, ''));
    const size = pictureSize(bytes, kind) ?? { w: 100, h: 100 };
    // The node's size is in CSS px at 96 dpi; a twip is 1/1440 inch, so 15 per px.
    const w = typeof node.attrs.width === 'number' ? node.attrs.width : size.w;
    const h = typeof node.attrs.height === 'number' ? node.attrs.height : (w * size.h) / (size.w || 1);
    const pict = `{\\pict\\${kind}blip\\picw${size.w}\\pich${size.h}${pictLook(node.attrs, w * 15, h * 15)}\n${hexLines(bytes)}\n}`;
    return this.floating(node.attrs, round(w * 15), round(h * 15), pict);
  }

  // A wrapped picture as a shape anchored to its paragraph (`\\shp`, its picture the `pib`
  // property), placed in the column at its offset, else at its wrap's side; a page-anchored one
  // stays in its line. `\\shpwrk` names the side the text runs on.
  floating(a: Record<string, unknown>, w: number, h: number, pict: string): string {
    const wrap = a.wrap as string;
    if (this.inShape || (!['left', 'right', 'topBottom', 'through'].includes(wrap) && typeof a.anchorPage !== 'number')) {
      // In a shape's `pib` these would draw it twice in LibreOffice (probed): the shape has them.
      const props = turnProps(a) + lookProps(a);
      return props ? pict.replace('\n', () => `{\\*\\picprop${props}}\n`) : pict;
    }
    return `{\\shp{\\*\\shpinst${this.anchor(a, w, h)}${sp('shapeType', 75)}${turnProps(a)}${lookProps(a)}{\\sp{\\sn pib}{\\sv ${pict}}}}{\\shprslt ${pict}}}`;
  }

  /**
   * A frame's rectangle, wrap and anchoring as `\\shpinst` words, `w`×`h` twips: across the
   * column at its offset or its side, down from its paragraph, the margin or the page (a
   * page-anchored picture from the page's corner, over or under the text, as DOCX has it).
   */
  anchor(a: Record<string, unknown>, w: number, h: number): string {
    const page = typeof a.anchorPage === 'number';
    const wrap = page ? 'through' : ['left', 'right', 'topBottom', 'through'].includes(a.wrap as string) ? a.wrap as string : 'topBottom';
    // The rectangle is the unturned shape's at any turn, as LibreOffice writes and reads it
    // (probed); the binary drawing format swaps it between 45° and 135°.
    const [x, ry] = this.origin(a, w).map(round);
    const [rw, rh] = [w, h];
    const posh = typeof a.wrapOffset === 'number' ? 0 : wrap === 'right' || a.wrapAlign === 'right' ? 3 : a.wrapAlign === 'center' ? 2 : 1;
    const share = shareAbove(a), posv = share == null ? 0 : share === 1 ? 3 : 2;
    const how = ({ left: '\\shpwr2\\shpwrk2', right: '\\shpwr2\\shpwrk1', topBottom: '\\shpwr1', through: '\\shpwr3' } as Record<string, string>)[wrap];
    const behind = wrap === 'through' && !a.inFront ? 1 : 0;
    const fromPage = page || a.wrapFromPage === true, fromBody = !fromPage && a.wrapFromBody === true;
    const bx = page ? '\\shpbxpage' : '\\shpbxcolumn', by = fromPage ? '\\shpbypage' : fromBody ? '\\shpbymargin' : '\\shpbypara';
    const gap = wrapGap(a.wrapDist), emu = (cm: number) => round(cm * 360000);
    // Written when none too: a reader's own default gap (an eighth of an inch beside) is not ours.
    const dist = sp('dxWrapDistLeft', emu(gap.left)) + sp('dxWrapDistRight', emu(gap.right)) + sp('dyWrapDistTop', emu(gap.top)) + sp('dyWrapDistBottom', emu(gap.bottom));
    return `\\shpleft${x}\\shptop${ry}\\shpright${x + rw}\\shpbottom${ry + rh}\\shpfhdr0`
      + `${bx}\\shpbxignore${by}\\shpbyignore${how}\\shpfblwtxt${behind}\\shpz${this.shapes++}`
      + (posh ? sp('posh', posh) : '') + sp('posrelh', page ? 1 : 2) + sp('posv', posv) + sp('posrelv', fromPage ? 1 : fromBody ? 0 : 2)
      + sp('fBehindDocument', behind) + dist;
  }

  /** A frame's top left corner in twips: at its offset, else at its side of the column. */
  origin(a: Record<string, unknown>, w: number): [number, number] {
    const y = typeof a.wrapOffsetY === 'number' ? twips(a.wrapOffsetY) : 0;
    if (typeof a.wrapOffset === 'number') return [twips(a.wrapOffset), y];
    // LibreOffice places a frame by its rectangle alone (probed: `posh` ignored).
    const side = a.wrap === 'right' || a.wrapAlign === 'right' ? 1 : a.wrapAlign === 'center' ? 0.5 : 0;
    return [Math.max(0, (this.textWidth - w) * side), y];
  }

  private shapes = 0;
  // Where the next in-line shape of the paragraph being written goes (`shape`), in twips.
  private flow = { x: 0, y: 0, h: 0 };
  // The height of the last paragraph's band of in-line shapes.
  private band = 0;
  // Inside a shape's text, where a further shape goes as its text (`\\shptxt` holds none).
  private inShape = false;
  // On a dark drawn shape: its text's own box has no fill, on which automatic text is black.
  // The white goes before `\\s`, where the import takes it for the automatic colour again.
  private onDark = false;
  private asResult = false;
  // What sets the next box's words off from the text before and after them.
  private gap: [string, string] = ['', ''];

  /**
   * A text box, shape or WordArt as a drawing shape (`\\shp`): its kind, outline, fill, line,
   * turn, place and text (`\\shptxt`, WordArt's `gtext`), and its words as the result for a
   * reader without drawings.
   */
  shape(n: PMNode): string {
    if (this.inShape) return this.shapeParts(n);
    this.beside = new Map();
    const out = this.shapeParts(n);
    return out + [...this.beside.values()].join('');
  }

  private shapeParts(n: PMNode): string {
    let a = n.attrs;
    // Read before the text's own paragraphs set theirs.
    const [lead, trail] = this.inShape ? ['', ''] : this.gap;
    const fallback = () => {
      const was = this.inShape, result = this.asResult;
      // In a shape's own text a box is its words, comments and all; else they stand as the result.
      this.asResult = result || !was;
      this.inShape = true;
      const lines: string[] = [];
      n.descendants((b) => { if (b.isTextblock) { lines.push(this.inline(b)); return false; } return true; });
      this.inShape = was;
      this.asResult = result;
      return lead + lines.join('\\line ') + trail;
    };
    if (this.inShape) return fallback();
    // A shape in line with the text has no such place in RTF: it stands in a band above its
    // paragraph's text (the space before, which `paragraph` grows), beside the ones before
    // it, as many to a row as the column holds.
    if (!['left', 'right', 'topBottom', 'through'].includes(a.wrap) && typeof a.anchorPage !== 'number') {
      const pw = twips((shapeWidthPx(a) * 2.54) / 96);
      const ph = twips(((typeof a.height === 'number' && a.height > 0 ? a.height : 0) * 2.54) / 96);
      if (this.flow.x && this.flow.x + pw > this.textWidth) this.flow = { x: 0, y: this.flow.y + this.flow.h, h: 0 };
      a = { ...a, wrap: 'through', inFront: true, wrapAlign: null, wrapOffset: this.flow.x / TWIPS_PER_CM, wrapOffsetY: this.flow.y / TWIPS_PER_CM };
      this.flow = { ...this.flow, x: this.flow.x + pw, h: Math.max(this.flow.h, ph) };
    }
    const kind: ShapeKind = isShapeKind(a.shapeKind) ? a.shapeKind : 'textbox';
    const line = isLineKind(kind);
    const w = twips((shapeWidthPx(a) * 2.54) / 96);
    const h = twips(((typeof a.height === 'number' && a.height > 0 ? a.height : line ? 0 : 96) * 2.54) / 96);
    const rotation = typeof a.rotation === 'number' ? a.rotation : 0;
    const warp = asTextWarp(a.textWarp);
    const path = typeof a.shapePath === 'string' && a.shapePath ? a.shapePath : null;
    let props = '';
    if (warp) {
      // WordArt: the text is the shape, filled in its first run's colour.
      let first: PMNode | null = null;
      n.descendants((t) => { if (!first && t.isText) first = t; return !first; });
      const style = (first as PMNode | null)?.marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
      const bold = (first as PMNode | null)?.marks.some((m) => m.type.name === 'bold');
      const italic = (first as PMNode | null)?.marks.some((m) => m.type.name === 'italic');
      const lines: string[] = [];
      n.descendants((b) => { if (b.isTextblock) { lines.push(b.textContent); return false; } return true; });
      const text = lines.join('\n');
      props += sp('shapeType', WARP_TYPES.indexOf(warp) + 136) + sp('gtextUNICODE', rtfText(text).replace(/\n/g, '\\par '))
        + sp('gtextFont', rtfText(firstFamily(String(style.fontFamily || BODY_FONT)))) + sp('gtextSize', round((points(style.fontSize) ?? 36) * 65536))
        + (bold ? sp('gtextFBold', 1) : '') + (italic ? sp('gtextFItalic', 1) : '') + sp('fGtext', 1)
        + sp('fillColor', bgr(String(style.color || '#000000'))) + sp('fFilled', 1);
      const outline = style.textOutline as { color?: string; widthPt?: number } | null;
      props += outline?.color ? sp('lineColor', bgr(outline.color)) + sp('lineWidth', round((outline.widthPt ?? 0.75) * 12700)) : sp('fLine', 0);
      // An arch's or a circle's adjust is its angle, in 16.16 degrees.
      if (/^text(Arch|Circle|Button)/.test(warp)) props += sp('adjustValue', round(Number(FONTWORK_MODIFIERS[warp]) * 65536));
    } else {
      props += sp('shapeType', path ? 0 : SHAPE_TYPES[kind]);
      if (path) {
        // A freeform (a preset's snapshot too): its outline in the 21600 square.
        const pts: string[] = [], segs: number[] = [];
        for (const c of parseSvgPath(path)) {
          if (c.c === 'Z') { segs.push(0x6001); continue; }
          for (let i = 0; i + 1 < c.p.length; i += 2) pts.push(`(${round(c.p[i] * 216)},${round(c.p[i + 1] * 216)})`);
          const last = segs[segs.length - 1];
          const code = c.c === 'M' ? 0x4000 : c.c === 'L' ? 0x0001 : 0x2001;
          // Lines or curves in a row are one segment counting them.
          if (c.c !== 'M' && last != null && (last & 0xe000) === (code & 0xe000) && last !== 0x6001 && last !== 0x4000) segs[segs.length - 1]++;
          else segs.push(code);
        }
        segs.push(0x8000);
        props += sp('geoLeft', 0) + sp('geoTop', 0) + sp('geoRight', 21600) + sp('geoBottom', 21600)
          + sp('pVerticies', `8;${pts.length};${pts.join(';')}`) + sp('pSegmentInfo', `2;${segs.length};${segs.join(';')}`);
      }
      const gradient = asFillGradient(a.fillGradient);
      if (line) props += sp('fFilled', 0);
      else if (gradient) {
        // A linear fill from its first stop to its last, along its angle.
        const [s0, s1] = [gradient.stops[0], gradient.stops[gradient.stops.length - 1]];
        props += sp('fillType', 7) + sp('fillColor', bgr(s0.color)) + sp('fillBackColor', bgr(s1.color)) + sp('fillAngle', round(foldAngle(180 - gradient.angle) * 65536)) + sp('fillFocus', 100);
      } else if (typeof a.fillColor === 'string' && a.fillColor) props += sp('fillColor', bgr(a.fillColor));
      else props += sp('fFilled', 0);
      if (typeof a.fillOpacity === 'number' && a.fillOpacity < 1) props += sp('fillOpacity', round(Math.max(0, a.fillOpacity) * 65536));
      if (typeof a.strokeColor === 'string' && a.strokeColor) {
        props += sp('lineColor', bgr(a.strokeColor)) + sp('lineWidth', round((typeof a.strokeWidthPt === 'number' ? a.strokeWidthPt : 1) * 12700));
        props += dashProp(a.strokeDash);
        const heads = boxHeads(kind, a.arrowHeads as PathHeads | null, path);
        if (heads.start) props += sp('lineStartArrowhead', 1);
        if (heads.end) props += sp('lineEndArrowhead', 1);
      } else props += sp('fLine', 0);
      props += shadowProps(a);
      if (a.flipH === true) props += sp('fFlipH', 1);
      if (a.flipV === true) props += sp('fFlipV', 1);
      const inset = edgeInsets(a), emus = (cm: number) => round(cm * 360000);
      props += sp('dxTextLeft', emus(inset.side)) + sp('dxTextRight', emus(inset.side)) + sp('dyTextTop', emus(inset.top)) + sp('dyTextBottom', emus(inset.bottom));
      props += sp('anchorText', a.textVAlign === 'middle' ? 1 : a.textVAlign === 'bottom' ? 2 : 0);
      if (a.textVertical) props += sp('txflTextFlow', a.textVertical === 'up' ? 2 : 1);
    }
    if (rotation) props += sp('rotation', round(rotation * 65536));
    if (typeof a.alt === 'string' && a.alt) props += sp('wzDescription', rtfText(a.alt));
    // The shape's own text, paragraph by paragraph; a table in it as its cells' paragraphs.
    let text = '';
    const own = kind !== 'textbox' || !!path;
    if (!warp && !line && !holdsNoText(n.toJSON().content)) {
      this.inShape = true;
      const stops = asFillGradient(a.fillGradient)?.stops.map((s) => s.color) ?? a.fillColor;
      this.onDark = own && /ink-light$/.test(inkClass(stops, typeof a.fillOpacity === 'number' ? a.fillOpacity : 1));
      const flat = (c: PMNode['content']): PMNode[] => {
        const out: PMNode[] = [];
        c.forEach((b) => { if (b.type.name === 'table') b.descendants((d) => { if (d.isTextblock) { out.push(d); return false; } return true; }); else out.push(b); });
        return out;
      };
      text = `{\\shptxt ${this.blocks(Fragment.from(flat(n.content))).map((p) => `${p}\\par\n`).join('')}}`;
      this.inShape = this.onDark = false;
    }
    const outline = `{\\shp{\\*\\shpinst${this.anchor(a, w, h)}${props}`;
    if (!text || !own) return `${outline}${text}}{\\shprslt ${fallback()}}}`;
    // LibreOffice sizes a drawn shape holding text to that text (probed): the text goes in a
    // text box of its own over the shape's text area, in front of it and wrapping nothing.
    const area = asTextArea(a.shapeTextArea) ?? SHAPES[kind].textArea ?? (kind === 'ellipse' ? [14.6, 14.6, 85.4, 85.4] : [0, 0, 100, 100]);
    const [x, y] = this.origin(a, w);
    const cm = (tw: number) => tw / TWIPS_PER_CM;
    const [tw, th] = [(w * (area[2] - area[0])) / 100, (h * (area[3] - area[1])) / 100];
    // The area's middle turns with the shape round the shape's middle; the text stays upright.
    const r = (rotation * Math.PI) / 180;
    const [dx, dy] = [(w * (area[0] + area[2])) / 200 - w / 2, (h * (area[1] + area[3])) / 200 - h / 2];
    const [mx, my] = [x + w / 2 + dx * Math.cos(r) - dy * Math.sin(r), y + h / 2 + dx * Math.sin(r) + dy * Math.cos(r)];
    const at = { ...a, wrap: 'through', inFront: true, wrapAlign: null, wrapDist: null, wrapOffset: cm(mx - tw / 2), wrapOffsetY: cm(my - th / 2) };
    const box = `{\\shp{\\*\\shpinst${this.anchor(at, round(tw), round(th))}`
      + `${sp('shapeType', 202)}${sp('fFilled', 0)}${sp('fLine', 0)}${props.match(/\{\\sp\{\\sn (dxText|dyText|anchorText|txflTextFlow)[^}]*\}\{\\sv [^}]*\}\}/g)?.join('') ?? ''}${text}}{\\shprslt }}`;
    return `${outline}}{\\shprslt ${fallback()}}}${box}`;
  }

  note(ref: PMNode): string {
    if (this.inShape) {
      // LibreOffice drops the document from a note in a shape on (probed), and Word allows none:
      // the shape shows the number, the note's anchor stands beside it.
      const was = this.inShape, id = `note ${ref.attrs.id}`;
      this.inShape = false;
      if (!this.beside.has(id)) this.beside.set(id, this.note(ref));
      this.inShape = was;
      return `{\\super ${rtfText(leafShown(ref) || String(ref.attrs.text ?? ''))}}`;
    }
    const endnote = ref.attrs.kind === 'endnote';
    const blocks = this.notes.get(String(ref.attrs.id ?? '')) ?? [];
    const label = String(blocks[0]?.attrs.label ?? '');
    const mark = label ? rtfText(label) : '\\chftn';
    const kind = endnote ? '\\ftnalt' : '';
    if (label) {
      // A mark of its own goes as LibreOffice writes it (probed): the mark, then in the same
      // group the note opening with it; a mark ahead of the group reads as text and a number.
      const paras = blocks.map((b, i) => this.notePara(b, i ? null : ''));
      return `{\\super ${mark}{\\footnote${kind} ${mark}${paras.join('\\par\n')}}}`;
    }
    // The number in the note's own text takes the settings' text before and after it.
    const own = this.noteSettings[endnote ? 'endnote' : 'footnote'];
    const lead = `{\\super ${rtfText(own.prefix)}${mark}${rtfText(own.suffix)}}`;
    const paras = blocks.map((b, i) => this.notePara(b, i ? null : lead));
    return `{\\super ${mark}}{\\footnote${kind} ${(paras.length ? paras : [`\\pard\\plain\\rtlch\\afs20\\ltrch\\fs20 ${lead}`]).join('\\par\n')}}`;
  }

  // One paragraph of a note in its style and its own settings; `mark`: the first one's number,
  // with the tab to its hang. No `\\par` ends the last: LibreOffice would add an empty one (probed).
  private notePara(b: PMNode, mark: string | null): string {
    const a = b.attrs, named = typeof a.styleName === 'string' && this.sheet?.paragraph[a.styleName] ? a.styleName : null;
    const above = named ? resolveStyle(this.sheet!, named).para : {};
    // The switches a note keeps from its file only (`noteAttrs`, import/rtf.ts).
    const kept = String(a.docxParaRaw ?? '').split(';');
    const own = { ...noteParaAttrs(a), ...drawnNoteHang(a, above), ...(kept.includes('suppressAutoHyphens:val=1') ? { noHyphenation: true } : {}), ...(kept.includes('snapToGrid:val=0') ? { snapToGrid: false } : {}) };
    const look = named ? `${this.styleNo(named)}${this.styleProps(named)}` : `${this.stockNote(a.kind === 'endnote' ? 'endnote' : 'footnote')}\\rtlch\\afs20\\ltrch\\fs20`;
    const tab = mark != null && a.markerTab !== false && noteMarkHangs(a) ? '\\tab ' : '';
    return `\\pard\\plain${look}${this.blockProps(own, above)}${this.direction(b, named)} ${mark ?? ''}${tab}${this.inline(b)}`;
  }

  // A note naming no style is in the word processors' own, which holds the hang: LibreOffice
  // drops the settings of a note's last paragraph and keeps its style (probed).
  private stockNotes = new Map<string, number>();
  private stockNote(kind: 'footnote' | 'endnote'): string {
    const name = `${kind} text`, no = kind === 'endnote' ? 1001 : 1000;
    if (Object.keys(this.sheet?.paragraph ?? {}).some((k) => k.toLowerCase() === name)) return '';
    this.stockNotes.set(name, no);
    return `\\s${no}`;
  }

  // A character style's words follow its number: readers go by those. The numbers are apart from
  // the paragraph styles', of which a document has far fewer.
  private charStyleNo(name: string): string {
    if (!this.sheet?.character[name]) return '';
    if (!this.charStyles.has(name)) this.charStyles.set(name, 2000 + this.charStyles.size);
    return `\\cs${this.charStyles.get(name)}`;
  }

  private styleNo(name: string): string {
    if (name === DEFAULT_STYLE) return '\\s0';
    if (!this.styles.has(name)) this.styles.set(name, 10 + this.styles.size);
    return `\\s${this.styles.get(name)}`;
  }

  inlineLeaf(n: PMNode): string {
    switch (n.type.name) {
      case 'hardBreak': return '\\line ';
      case 'image': return this.picture(n);
      case 'noteRef': return this.note(n);
      case 'pageNumber': case 'pageCount':
        return `{\\field{\\*\\fldinst ${pageFieldInstr(n.type.name, n.attrs.format).replace('\\', '\\\\')}}{\\fldrslt ${pageFieldNumber(1, asPageFieldFormat(n.attrs.format) ?? '1')}}}`;
      case 'chapterField': {
        // A running head's chapter: STYLEREF of its heading level, `\n` its number.
        const level = Math.min(9, Math.max(1, round(Number(n.attrs.level) || 1))), shown = rtfText(leafShown(n)) || ' ';
        const field = (sw: string, text: string) => `{\\field{\\*\\fldinst STYLEREF ${level}${sw}}{\\fldrslt ${text}}}`;
        const display = n.attrs.display;
        if (display === 'number') return field(' \\\\n', shown);
        if (display === 'plain-number') return field(' \\\\n \\\\t', shown);
        if (display === 'number-and-name') return `${field(' \\\\n', ' ')} ${field('', shown)}`;
        return field('', shown);
      }
      case 'dateTimeField': {
        if (n.attrs.fixed) break;
        const time = n.attrs.kind === 'time';
        const fmt = findFormat(String(n.attrs.format ?? '')) ?? findFormat(time ? DEFAULT_TIME_FORMAT : DEFAULT_DATE_FORMAT)!;
        return `{\\field{\\*\\fldinst ${time ? 'TIME' : 'DATE'} \\\\@ "${rtfText(docxPicture(fmt))}"}{\\fldrslt ${rtfText(leafShown(n))}}}`;
      }
      case 'formula': {
        const latex = String(n.attrs.latex ?? '');
        if (!latex.trim()) return '';
        // A reader without RTF math shows the picture; one with it skips `\mmathPict`.
        const pic = this.mathPictures?.get(formulaKey(latex, n.attrs.display === true, formulaSizePt(n), styleOf(n), spacingOf(n), fontsOf(n)));
        const size = pic && pictureSize(pic.png, 'png');
        const pict = pic && size ? `{\\mmathPict{\\pict\\pngblip\\picw${size.w}\\pich${size.h}\\picwgoal${round(pic.width * 15)}\\pichgoal${round(pic.height * 15)}\n${hexLines(pic.png)}\n}}` : '';
        return rtfMath(parseLatex(latex), n.attrs.display === true, rtfText, pict, (hex) => this.color(hex));
      }
      case 'frameGroup': {
        let out = '';
        const [lead, trail] = this.gap;
        n.forEach((m, _at, i) => {
          this.gap = [i ? '' : lead, i === n.childCount - 1 ? trail : ' '];
          out += this.inlineLeaf(m);
        });
        return out;
      }
      case 'textBox': return this.shape(n);
      case 'ruby': {
        // Text with its reading over it is the EQ field word processors write. Its result stays
        // empty, as theirs: LibreOffice shows a result beside the ruby (probed).
        const base = rtfText(String(n.attrs.base ?? '')), over = rtfText(String(n.attrs.text ?? ''));
        const size = round((points(n.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize) ?? 12));
        return `{\\field{\\*\\fldinst{ EQ \\\\* jc2 \\\\* hps${size} \\\\o\\\\ad(\\\\s\\\\up ${Math.max(1, size - 1)}(${over}),${base})}}{\\fldrslt }}`;
      }
    }
    return rtfText(n.isLeaf ? leafShown(n) : n.textContent);
  }

  inline(block: PMNode): string {
    const flow = this.flow;
    this.flow = { x: 0, y: 0, h: 0 };
    let out = '';
    let link: string | null = null;
    let linkWords = { tip: '', look: '' };
    let linked = '';
    const flush = () => {
      if (link == null) return;
      // A link within the document is to a bookmark: the switch \l, its backslash escaped.
      const target = link.startsWith('#') ? `\\\\l "${rtfText(link.slice(1))}"` : `"${rtfText(link.replace(/"/g, '%22'))}"`;
      out += `{\\field{\\*\\fldinst{HYPERLINK ${target}${linkWords.tip}}}{\\fldrslt{${linkWords.look}${linked}}}}`;
      link = null;
      linked = '';
    };
    let open: string[] = [];
    const bookmarks = (names: string[]) => {
      let tags = open.filter((b) => !names.includes(b)).map((b) => `{\\*\\bkmkend ${rtfText(b)}}`).join('');
      tags += names.filter((b) => !open.includes(b)).map((b) => `{\\*\\bkmkstart ${rtfText(b)}}`).join('');
      open = names;
      return tags;
    };
    let afterBox = false;
    let before = '';
    block.forEach((n, _at, i) => {
      if (n.marks.some((m) => m.type.name === 'deletion')) return;
      const anchor = n.marks.find((m) => m.type.name === 'link'), target: unknown = anchor?.attrs.href, href = typeof target === 'string' ? target : undefined;
      // Its tooltip is a switch; one drawn like the text round it (`plain`) states no look.
      const words = { tip: href != null && anchor!.attrs.title ? ` \\\\o "${rtfText(String(anchor!.attrs.title).replace(/"/g, '”'))}"` : '',
        look: href == null || anchor!.attrs.plain ? '' : `\\ul\\cf${this.color('0563c1')} ` };
      if ((href ?? null) !== link || words.tip !== linkWords.tip || words.look !== linkWords.look) flush();
      const box = n.type.name === 'textBox' || n.type.name === 'frameGroup';
      const text = n.isText ? n.text! : n.isLeaf ? leafShown(n) : n.textContent;
      // The space that sets a box's words off stands in its result, where alone they are read.
      const drawn = !this.inShape;
      const after = drawn && box ? block.maybeChild(i + 1) : null;
      this.gap = [drawn && box ? besideBox(before, text, true, afterBox) : '', after?.isText ? besideBox(text, after.text!, false, true) : ''];
      const body = (drawn && (box || afterBox) ? '' : besideBox(before, text, box, afterBox)) + (n.isText ? rtfText(n.text!) : this.inlineLeaf(n));
      if (text) before = text;
      afterBox = box;
      const props = this.runProps(n.marks);
      let run = bookmarks(n.marks.filter((m) => m.type.name === 'bookmark').map((m) => String(m.attrs.name ?? '')).filter(Boolean))
        + (props ? `{${props} ${body}}` : body);
      // A comment's range opens at its first node and closes, with the annotation, after its last.
      for (const c of this.commentParts.has(n) ? n.marks.filter((m) => m.type.name === 'comment' && this.commentEnds.has(String(m.attrs.id))) : []) {
        const id = String(c.attrs.id);
        // A shape's words as its result repeat its text: a comment it has not shown goes beside it.
        if (this.asResult) {
          if (this.commentEnds.get(id) === n && !this.commentNo.has(id)) {
            this.commentNo.set(id, this.commentNo.size);
            this.beside.set(`comment ${id}`, this.annotation(this.commentNo.get(id)!, c.attrs));
          }
          continue;
        }
        if (!this.commentNo.has(id)) {
          this.commentNo.set(id, this.commentNo.size);
          run = `{\\*\\atrfstart ${this.commentNo.get(id)}}${run}`;
        }
        if (this.commentEnds.get(id) === n) run += `{\\*\\atrfend ${this.commentNo.get(id)}}${this.annotation(this.commentNo.get(id)!, c.attrs)}`;
      }
      if (href != null) { link = href; linkWords = words; linked += run; } else out += run;
    });
    flush();
    this.band = this.flow.y + this.flow.h;
    this.flow = flow;
    return out + bookmarks([]);
  }

  // ---- paragraphs ----------------------------------------------------------

  paraProps(n: PMNode): string {
    const frame = this.inShape ? null : normalizeFramePr(n.attrs.framePr);
    const above = this.sheet ? resolveStyle(this.sheet, n.attrs.styleName ?? (n.type.name === 'heading' ? this.headingStyle(n.attrs.level) : null)).para : {};
    // The style's word on its between line holds for a rule of the block's own as well.
    const ruled = n.attrs.borderTop || n.attrs.borderBottom;
    return this.blockProps({ ...n.attrs, borderJoin: n.attrs.borderJoin ?? (ruled ? above.borderJoin : null) }, above) + (frame ? frameWords(frame) : '');
  }

  blockProps(a: Record<string, unknown>, above: ParaProps = {}): string {
    let out = '';
    const align = ({ left: '\\ql', start: '\\ql', center: '\\qc', right: '\\qr', end: '\\qr', justify: '\\qj' } as Record<string, string>)[a.textAlign as string];
    if (align) out += align;
    if (typeof a.indent === 'number' && (a.indent || above.indent)) out += `\\li${twips(a.indent)}`;
    if (typeof a.indentRight === 'number' && (a.indentRight || above.indentRight)) out += `\\ri${twips(a.indentRight)}`;
    if (typeof a.indentFirst === 'number' && (a.indentFirst || above.indentFirst)) out += `\\fi${twips(a.indentFirst)}`;
    const before = this.breakDropsSpace && a.breakBefore === 'page' && !a.sectionBreak ? 0 : points(a.spaceBefore), after = points(a.spaceAfter);
    if (before != null) out += `\\sb${round(before * 20)}`;
    if (after != null) out += `\\sa${round(after * 20)}`;
    if (typeof a.lineHeight === 'string' && a.lineHeight) {
      const lh = a.lineHeight;
      if (lh.startsWith('min:')) out += `\\sl${round((points(lh.slice(4)) ?? 12) * 20)}\\slmult0`;
      else if (/pt$/.test(lh)) out += `\\sl-${round((points(lh) ?? 12) * 20)}\\slmult0`;
      else if (parseFloat(lh) > 0) out += `\\sl${round(parseFloat(lh) * 240)}\\slmult1`;
    }
    // Tab stops ('6c;12r.', `tabStops.ts`): from the text margin in both, as RTF counts them.
    for (const part of typeof a.tabStops === 'string' ? a.tabStops.split(';') : []) {
      const m = /^(-?\d*\.?\d+)([lcrd])([^\s=])?(?:=\w+)?$/.exec(part.trim());
      if (!m || parseFloat(m[1]) < 0) continue;
      out += (({ c: '\\tqc', r: '\\tqr', d: '\\tqdec' } as Record<string, string>)[m[2]] ?? '')
        + (TAB_LEADERS[m[3]] ?? '') + `\\tx${twips(parseFloat(m[1]))}`;
    }
    if (a.breakBefore === 'page') out += '\\pagebb';
    if (a.keepNext) out += '\\keepn';
    if (a.keepLines) out += '\\keep';
    if (typeof a.widowControl === 'boolean') out += a.widowControl ? '\\widctlpar' : '\\nowidctlpar';
    if (typeof a.noHyphenation === 'boolean') out += a.noHyphenation ? '\\hyphpar0' : '\\hyphpar';
    if (a.contextualSpacing === true) out += '\\contextualspace';
    if (a.snapToGrid === false) out += '\\nosnaplinegrid';
    if (a.dir === 'rtl') out += '\\rtlpar';
    if (hexColor(a.backgroundColor)) out += `\\cbpat${this.color(hexColor(a.backgroundColor)!)}`;
    else if (a.backgroundColor === 'transparent') out += '\\cbpat0';
    for (const [side, word] of [['borderTop', 't'], ['borderLeft', 'l'], ['borderBottom', 'b'], ['borderRight', 'r']] as const) {
      const line = this.border(a[side]);
      const pad = round(padOn(a.borderPadding, side) * 20);
      if (line) out += `\\brdr${word}${line}${pad ? `\\brsp${pad}` : ''}`;
    }
    // Unmerged like neighbours draw their top rule, else the bottom one, between them, as in DOCX.
    const [over, under] = [this.border(a.borderTop ?? above.borderTop), this.border(a.borderBottom ?? above.borderBottom)];
    const between = a.borderJoin === false && (over || under);
    // Whole boxes stay apart by the line's unused gap taking turns, as in DOCX (paraBordersOf).
    if (between) out += `\\brdrbtw${between}${over && under && (this.boxTurn ^= 1) ? '\\brsp20' : ''}`;
    // Joined against its style's word: LibreOffice keeps the stylesheet's line unless told.
    else if (a.borderJoin === true) out += '\\brdrbtw\\brdrnone';
    // The block's own font and size render its unmarked text: they open its runs.
    if (typeof a.fontFamily === 'string' && a.fontFamily) out += `\\f${this.font(a.fontFamily)}`;
    out += this.asianFont(a.fontFamilyAsian) + languages(a);
    const size = points(a.fontSize);
    if (size) out += `${fs(size)}`;
    return out;
  }

  /** A side's line (`'0.5pt solid #000000'`) after `\\brdrt` and its kin; '' for none. */
  private boxTurn = 0;

  border(v: unknown): string {
    const b = parseBorderAttr(typeof v === 'string' ? v : null);
    if (!b || b === 'none' || !(b.widthPt > 0)) return '';
    const kind = ({ double: '\\brdrdb', dotted: '\\brdrdot', dashed: '\\brdrdash' } as Record<string, string>)[b.line] ?? '\\brdrs';
    // A double line's width is each of its lines' (a third of the whole), as RTF counts it.
    const w = b.line === 'double' ? b.widthPt / 3 : b.widthPt;
    return `${kind}\\brdrw${Math.min(75, Math.max(1, round(w * 20)))}\\brdrcf${this.color(b.color.slice(1))}`;
  }

  // The style a heading of this level falls back to: the sheet's style of that outline level.
  private headingStyle(level: number): string | null {
    return Object.values(this.sheet?.paragraph ?? {}).find((s) => s.outlineLevel === level)?.name ?? null;
  }

  /** A paragraph style's formatting, which RTF repeats on every paragraph naming it. */
  styleProps(name: string): string {
    const { para, text } = resolveStyle(this.sheet!, name);
    return this.blockProps({ ...para, breakBefore: para.pageBreakBefore ? 'page' : null, fontFamily: null, fontSize: null }) + this.textProps(text);
  }

  // A heading's style: the sheet's, else the editor's own heading look.
  private headingProps(level: number, name: string | null): string {
    if (name && this.sheet?.paragraph[name]) return this.styleProps(name);
    const h = HEADING_STYLE_OVERRIDES[level - 1];
    return `\\keepn\\sb240\\sa120\\f1${fs(parseFloat(h.fontSize))}\\rtlch\\ab\\ltrch\\b${h.italic ? '\\rtlch\\ai\\ltrch\\i' : ''}`;
  }

  /** A drop cap as word processors write one: its letters a framed paragraph before the rest. */
  private dropCap(n: PMNode, lead: string, extra: string): string | null {
    const cap = normalizeDropCap(n.attrs.dropCap);
    let text = '';
    for (let i = 0; i < n.childCount && n.child(i).isText; i++) text += n.child(i).text;
    const size = cap ? dropCapChars(text, cap) : 0;
    if (!cap || !size) return null;
    const style = this.sheet && resolveStyle(this.sheet, n.attrs.styleName ?? (n.type.name === 'heading' ? this.headingStyle(n.attrs.level) : null));
    const { capPt, position, line } = dropCapSize(cap, points(n.attrs.fontSize) ?? style?.text.fontSizePt ?? 12, n.attrs.lineHeight ?? style?.para.lineHeight);
    const { textStyle, charStyle } = n.type.schema.marks;
    const letters: PMNode[] = [];
    n.content.cut(0, size).forEach((c) => {
      const own = textStyle.create({ ...c.marks.find((m) => m.type === textStyle)?.attrs, fontSize: `${capPt}pt`, textPosition: position });
      const marks = own.addToSet(c.marks);
      letters.push(c.mark(cap.style && !charStyle.isInSet(marks) ? charStyle.create({ name: cap.style }).addToSet(marks) : marks));
    });
    const rest = n.type.create({ ...n.attrs, dropCap: null, breakBefore: null }, n.content.cut(size));
    this.moveComments(n, letters, rest);
    const label = this.chapters?.labels.get(n);
    if (label != null) this.chapters!.labels.set(rest, label);
    const { level, styleName, fontFamily, fontFamilyAsian, lang, langAsian, dir, breakBefore } = n.attrs;
    const first = n.type.create({ ...(level ? { level } : {}), styleName, fontFamily, fontFamilyAsian, lang, langAsian, dir, breakBefore, spaceBefore: 0, spaceAfter: 0,
      lineHeight: `${round(cap.lines * line * 10) / 10}pt`, framePr: { dropCap: 'drop', lines: String(cap.lines), wrap: 'around', ...(cap.distance ? { hSpace: String(twips(cap.distance)) } : {}) } }, letters);
    return `${this.paragraph(first, '', extra.replace(/\{\\\*\\eden\w+\}|\\(ls|ilvl|li|fi)-?\d+/g, ''))}\\par\n${this.paragraph(rest, lead, extra)}`;
  }

  // A comment's range over a paragraph cut in two ends in the piece holding its last text.
  private moveComments(from: PMNode, letters: PMNode[], rest: PMNode): void {
    const parts = [...letters, ...rest.children];
    for (const [id, end] of this.commentEnds) {
      if (!from.children.includes(end)) continue;
      const own = parts.filter((p) => p.marks.some((m) => m.type.name === 'comment' && String(m.attrs.id) === id));
      if (own.length) this.commentEnds.set(id, own[own.length - 1]);
    }
    for (const p of parts) if (p.marks.some((m) => m.type.name === 'comment')) this.commentParts.add(p);
  }

  paragraph(n: PMNode, lead = '', extra = ''): string {
    const capped = n.attrs.dropCap && !this.inShape ? this.dropCap(n, lead, extra) : null;
    if (capped != null) return capped;
    let style = this.sheet ? `\\s0${this.styleProps(DEFAULT_STYLE)}` : '\\s0';
    const named = typeof n.attrs.styleName === 'string' && this.sheet?.paragraph[n.attrs.styleName] ? n.attrs.styleName : null;
    if (n.type.name === 'heading') {
      const level = Math.min(9, Math.max(1, Number(n.attrs.level) || 1));
      const own = named && named !== this.headingStyle(level) && named !== DEFAULT_STYLE ? named : null;
      style = `${own ? this.styleNo(own) : `\\s${level}`}\\outlinelevel${level - 1}${this.headingProps(level, named ?? this.headingStyle(level))}`;
      const label = this.chapters?.labels.get(n);
      if (label != null) {
        const at = numberingLevel(n.attrs), counts = Math.min(listBase(at) + 9, at);
        style += this.chapterProps(counts);
        lead = `{\\listtext\\pard\\plain ${rtfText(label)}${this.chapters!.levels[counts - 1].tabCm == null ? '' : '\\tab'}}${lead}`;
      } else if (this.chapters && !extra.includes('\\ls')) style += '\\ls0';
    } else if (named && named !== DEFAULT_STYLE) {
      style = `${this.styleNo(named)}${this.styleProps(named)}`;
    }
    // LibreOffice takes a fill away only where the style's own is not repeated before it.
    if (n.attrs.backgroundColor === 'transparent') style = style.replace(/\\cbpat\d+/g, '');
    if (n.attrs.borderJoin === true) style = style.replace(/\\brdrbtw(\\brdr(s|db|dot|dash|w\d+|cf\d+)(?![a-z]))*/g, '');
    // These two words know no "off": a paragraph without them is not kept.
    if (n.attrs.keepNext === false) style = style.replace(/\\keepn(?![a-z])/g, '');
    if (n.attrs.keepLines === false) style = style.replace(/\\keep(?![a-z])/g, '');
    const props = `${style}${extra}${this.cellSpacing(n, extra)}${this.paraProps(n)}${this.direction(n, named)}`;
    const text = this.inline(n);
    const before = this.band ? `\\sb${Number([...props.matchAll(/\\sb(\d+)/g)].pop()?.[1] ?? 0) + this.band}` : '';
    const ink = this.onDark && !/\\cbpat[1-9]/.test(props) ? `\\cf${this.color('ffffff')}` : '';
    return `\\pard\\plain${ink}${props}${before} ${lead}${text}`;
  }

  // The page runs right to left, as do the tables and paragraphs that say nothing else.
  rtl = false;
  wordLayout = false;
  breakDropsSpace = false;
  noteSettings: NoteSettings = DEFAULT_NOTE_SETTINGS;

  // Right to left, a paragraph's side is absolute: from its start is `\\qr`, said last to win.
  private direction(n: PMNode, named: string | null): string {
    const para = this.sheet && resolveStyle(this.sheet, named ?? (n.type.name === 'heading' ? this.headingStyle(n.attrs.level) : null)).para;
    if ((n.attrs.dir ?? (this.rtl ? 'rtl' : null)) !== 'rtl') return '';
    const align = n.attrs.textAlign ?? para?.textAlign ?? 'start';
    return `\\rtlpar${align === 'start' ? '\\qr' : align === 'end' ? '\\ql' : ''}`;
  }

  // Neither word processor passes the default style's spacing into a cell, as the ODT and
  // DOCX exports write it (`cellParaStyle`); the paragraph's own spacing follows and wins.
  private cellSpacing(n: PMNode, extra: string): string {
    if (!extra.includes('\\intbl') || n.type.name !== 'paragraph' || n.attrs.styleName || !this.sheet) return '';
    const def = resolveStyle(this.sheet, DEFAULT_STYLE).para;
    if (!def.spaceBefore && !def.spaceAfter) return '';
    return this.wordLayout ? '\\sa0' : '\\sb0\\sa0';
  }

  private sheetNo(name: string): string {
    const level = this.sheet!.paragraph[name].outlineLevel;
    return level && level <= 9 && this.headingStyle(level) === name ? String(level) : this.styleNo(name).slice(2);
  }

  // LibreOffice lends a style what it does not state, and RTF has no word that takes most of it back.
  private keepsAll(name: string, parent: string): boolean {
    const own = resolveStyle(this.sheet!, name), above = resolveStyle(this.sheet!, parent);
    const off = (v: unknown) => !v || v === 'none' || v === 'transparent' || v === 'baseline';
    return (['para', 'text'] as const).every((part) => Object.entries(above[part]).every(([k, v]) => off(v) || !off((own[part] as Record<string, unknown>)[k])));
  }

  stylesheet(): string {
    const heads = HEADING_STYLE_OVERRIDES.slice(0, 9).map((_, i) =>
      `{\\s${i + 1}\\outlinelevel${i}\\sbasedon0\\snext0${this.headingProps(i + 1, this.headingStyle(i + 1))}${this.chapters ? this.chapterProps(i + 1) : ''} heading ${i + 1};}`);
    const normal = this.sheet ? this.styleProps(DEFAULT_STYLE) : '\\f0\\fs24';
    // A style named here for the first time joins the walk behind the others.
    const named: string[] = [];
    for (const [name, no] of this.styles) {
      const { parent, next } = this.sheet!.paragraph[name], outline = headingOf(this.sheet!, name)?.level;
      const base = parent && this.sheet!.paragraph[parent] && !isAbstractStyle(parent) && this.keepsAll(name, parent) ? this.sheetNo(parent) : '0';
      named.push(`{\\s${no}${outline ? `\\outlinelevel${outline - 1}` : ''}\\sbasedon${base}\\snext${next && this.sheet!.paragraph[next] ? this.sheetNo(next) : no}${this.styleProps(name)} ${rtfText(name)};}`);
    }
    const hang = this.blockProps({ indent: NOTE_HANG_CM, indentFirst: -NOTE_HANG_CM });
    const notes = [...this.stockNotes].map(([name, no]) => `{\\s${no}\\sbasedon0\\snext${no}${hang}\\rtlch\\afs20\\ltrch\\fs20 ${name};}`);
    const chars = [...this.charStyles].map(([name, no]) => `{\\*\\cs${no}\\additive${this.textProps(resolveStyle(this.sheet!, name, 'character').text)} ${rtfText(name)};}`);
    return `{\\stylesheet{\\s0${normal} Normal;}${heads.join('')}${named.join('')}${notes.join('')}${chars.join('')}}`;
  }

  // ---- lists ---------------------------------------------------------------

  /** The chapter numbering as a list the headings stand in (`labels`: each one's number). */
  numberChapters(doc: PMNode): void {
    const outline = this.sheet?.outline;
    if (outlineIsEmpty(outline)) return;
    const labels = new Map([...headingNumbers(doc, outline)].map(([pos, n]) => [doc.nodeAt(pos)!, n.bullet ?? n.label]));
    if (![...labels.values()].some(Boolean)) return;
    const levels = outlineLists(outline).flatMap((list, k) => this.chapterList(list ?? [], k + 1));
    this.chapters = { levels, labels };
  }

  // One list of the numbering, its ten levels as RTF's nine.
  private chapterList(outline: OutlineLevel[], id: number): ChapterLevel[] {
    const levels = Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => {
      const l = outline[i] ?? DEFAULT_OUTLINE_LEVEL;
      const from = Math.max(1, i + 2 - Math.max(1, l.displayLevels));
      const shown = Array.from({ length: i + 2 - from }, (_, k) => from + k).filter((n) => outline[n - 1]?.format !== 'none');
      const numbered = l.format !== 'none' && l.displayLevels > 0;
      const look: ListLevel = {
        marginCm: l.indentCm ?? 0, hangCm: -(l.firstIndentCm ?? 0), bullet: isBulletLabel(l) ? l.prefix : null, numFormat: numbered ? l.format as ListLevel['numFormat'] : '',
        formatBelow: l.legal ? '1' : l.format === 'none' ? '1' : l.format, prefix: l.prefix, suffix: l.suffix, start: l.start, parents: [], outer: [],
        chain: l.format !== 'none', numChain: ownChain(l.numChain, i + 1) ?? shown.map((n) => `%${n}%`).join('.'),
      };
      return { ...l, id, look, props: l.labelText ? this.textProps(l.labelText) : '' };
    });
    const written = levels.slice(0, 9);
    this.lists.push({ id, base: id, levels: written.map((l) => l.look), reached: written.map(() => true) });
    return levels;
  }

  private chapterProps(level: number): string {
    const { id, indentCm = 0, firstIndentCm = 0 } = this.chapters!.levels[level - 1];
    return `\\ls${id}\\ilvl${level - listBase(level) - 1}${indentCm || firstIndentCm ? `\\li${twips(indentCm)}\\fi${twips(firstIndentCm)}` : ''}`;
  }

  // The list a sub-list is written in: its level's look or start may differ from the one
  // another sub-list gave that level, which RTF states as an override of the same list.
  private subListDef(list: PMNode, def: ListDef, at: ListPlace): ListDef {
    if (at.depth > 8) return def;
    const own = this.levelsFrom(list, at);
    if (sameLevel(own[at.depth]!, def.levels[at.depth])) return def;
    const levels = def.levels.map((l, d) => own[d] ?? l);
    const known = this.lists.find((l) => l.base === def.base && l.levels.every((x, d) => sameLevel(x, levels[d])));
    if (known) return known;
    const over = { id: this.lists.length + 1, base: def.base, levels, reached: def.reached };
    this.lists.push(over);
    return over;
  }

  /** What each level of `list` and the lists in it shows, the first list of a level deciding. */
  private levelsFrom(list: PMNode, place: ListPlace): (ListLevel | null)[] {
    const levels: (ListLevel | null)[] = Array(9).fill(null);
    const walk = (list: PMNode, at: ListPlace) => {
      if (at.depth > 8) return;
      const places = itemPlaces(list), look = levelLook(list, at);
      // Opening without a label, the level stands one before its first number (listStarts).
      levels[at.depth] ??= places[0]?.labelled === false ? { ...look, start: Math.max(0, look.start - 1) } : look;
      list.forEach((item, _o, i) => item.forEach((c) => { if (isList(c)) walk(c, innerListPlace(list, at, places[i].index)); }));
    };
    walk(list, place);
    return levels;
  }

  // A list counting on from the one before in the same look is that list in RTF too: its
  // chain ("1.2" after a paragraph) needs the count of the levels above.
  private listDef(top: PMNode): ListDef {
    const before = top.attrs.continueNumbering === true ? this.prevList : null;
    const root = topListPlace(top, this.sheet);
    const levels = this.levelsFrom(top, root);
    const look = ({ start: _s, outer: _o, parents, ...l }: ListLevel) => JSON.stringify({ ...l, parents: parents.length });
    if (before && levels.every((l, d) => !l || !before.reached[d] || look(l) === look(before.levels[d]))) {
      levels.forEach((l, d) => { if (l && !before.reached[d]) { before.levels[d] = l; before.reached[d] = true; } });
      return before;
    }
    const reached = levels.map(Boolean);
    // Levels no list reaches take the style's, else the editor's own.
    const plain = top.type.create({ ...top.attrs, start: null, listStyleType: null, chainTop: null, chainFormat: null, numChain: null, numPrefix: null, numSuffix: null, bulletChar: null, indent: null, hanging: null, markerAlign: null, markerSuffix: null, markerFormat: null });
    let at = root;
    for (let d = 0; d < 9; d++) {
      levels[d] ??= levelLook(plain, { ...at, outerCm: d ? levels[d - 1]!.marginCm : 0 });
      at = { ...innerListPlace(plain, at, 0), chain: levels[d]!.chain };
    }
    const def = { id: this.lists.length + 1, base: this.lists.length + 1, levels: levels as ListLevel[], reached };
    this.lists.push(def);
    return def;
  }

  // The words of a label's own format.
  private markerProps(m: Partial<MarkerFormat> | null | undefined): string {
    if (!m) return '';
    const size = points(m.fontSize), color = hexColor(m.color);
    return (m.fontFamily ? `\\f${this.font(m.fontFamily)}` : '') + (m.fontWeight ? `\\b${m.fontWeight === 'bold' || Number(m.fontWeight) >= 600 ? '' : 0}` : '')
      + (m.fontStyle ? `\\i${m.fontStyle === 'italic' ? '' : 0}` : '') + (size ? fs(size) : '') + (color ? `\\cf${this.color(color)}` : '');
  }

  listTables(): string {
    if (!this.lists.length) return '';
    const hex = (n: number) => `\\'${n.toString(16).padStart(2, '0')}`;
    const level = (l: ListLevel, d: number, all: ListLevel[]) => {
      const chapter = this.chapters?.levels.find((c) => c.look === l);
      const li = `${chapter?.props ?? this.markerProps(l.marker)}\\fi${twips(-l.hangCm)}\\li${twips(l.marginCm)}`;
      const follow = chapter ? (chapter.tabCm == null ? 2 : 0) : l.follow ?? 0;
      const jc = { left: 0, center: 1, right: 2 }[labelAlignOf(chapter) ?? (l.right ? 'right' : 'left')];
      if (l.bullet != null) {
        return `{\\listlevel\\levelnfc23\\levelnfcn23\\leveljc${jc}\\leveljcn${jc}\\levelfollow${follow}\\levelstartat1{\\leveltext\\'01${rtfText(l.bullet)};}{\\levelnumbers;}${li}}`;
      }
      // A level without a number is `255`; one a chain below counts on keeps a format.
      const nfc = l.numFormat ? NFC[l.numFormat] ?? 0 : l.chain ? NFC[l.formatBelow] ?? 0 : 255;
      const suffix = l.suffix === '、' ? '.' : l.suffix;
      // The levels the label shows, a dot between them.
      const text = !l.numFormat ? [] : chainParts<number[]>(l.numChain ?? chainOf(l.parents.length ? 1 : d + 1, d + 1), (n) => [n - 1]);
      const shown = text.filter((p) => typeof p !== 'string');
      const numbers = text.map((p) => (typeof p === 'string' ? rtfText(p) : hex(p[0]))).join('');
      let size = 0;
      const at = text.map((p) => { size += typeof p === 'string' ? p.length : 1; return typeof p === 'string' ? '' : hex(l.prefix.length + size); }).join('');
      const legal = shown.length > 1 && shown.some(([n]) => all[n].numFormat && all[n].numFormat !== '1' && all[n].formatBelow === '1') ? '\\levellegal1' : '';
      const len = hex(l.prefix.length + size + suffix.length);
      // LibreOffice shows no number for 62 to 64 and passes \levelnfcn by, which readers of both prefer.
      return `{\\listlevel\\levelnfc${nfc >= 62 && nfc <= 64 ? 22 : nfc}\\levelnfcn${nfc}\\leveljc${jc}\\leveljcn${jc}\\levelfollow${follow}\\levelstartat${l.start}{\\leveltext${len}${rtfText(l.prefix)}${numbers}${rtfText(suffix)};}{\\levelnumbers${at};}${legal}${li}}`;
    };
    // A hybrid list is a plain one, which the headings' are not.
    const chapters = new Set(this.chapters?.levels.map((c) => c.look));
    const defs = this.lists.filter((l) => l.base === l.id).map((l) => `{\\list\\listtemplateid${l.id}${chapters.has(l.levels[0]) ? '' : '\\listhybrid'}${l.levels.map(level).join('')}{\\listname ;}\\listid${l.id}}`);
    const overrides = this.lists.map((l) => {
      const base = this.lists[l.base - 1];
      const own = l === base ? '' : l.levels.map((x, d) => (sameLevel(x, base.levels[d]) ? '{\\lfolevel}'
        : `{\\lfolevel\\listoverridestartat\\listoverrideformat${level(x, d, l.levels)}}`)).join('');
      return `{\\listoverride\\listid${l.base}\\listoverridecount${own ? 9 : 0}${own}\\ls${l.id}}`;
    });
    return `{\\*\\listtable${defs.join('')}}{\\*\\listoverridetable${overrides.join('')}}`;
  }

  private listItems(list: PMNode, inDef: ListDef, at: ListPlace, cell: string): string[] {
    const def = this.subListDef(list, inDef, at);
    const out: string[] = [];
    const level = levelLook(list, at);
    const indent = `\\li${twips(level.marginCm)}`;
    const places = itemPlaces(list);
    list.forEach((item, _o, i) => {
      const { index } = places[i];
      let first = true;
      item.forEach((child) => {
        if (isList(child)) { out.push(...this.listItems(child, def, innerListPlace(list, at, index), cell)); return; }
        if (!child.isTextblock) { out.push(...this.blocks(child.content, cell)); return; }
        // What RTF has no word for, in destinations of our own, which every other reader skips.
        // A word follows each, as a space after a group is text; the indent before tells the item's from an own one.
        const own = child.type.name === 'heading' ? child.attrs.numLevel : null;
        const counts = typeof own === 'number' && own <= MAX_OUTLINE_LEVELS ? `{\\*\\edennumlevel${own}}` : '';
        if (first) {
          const marker = listLabel(level, index);
          out.push(this.paragraph(child, `{\\listtext\\pard\\plain${this.markerProps(level.marker)} ${rtfText(marker)}${['\\tab', ' ', ''][level.follow ?? 0]}}`, `${cell}\\ls${def.id}\\ilvl${Math.min(at.depth, 8)}${counts}${indent}\\fi-${twips(level.hangCm)}`));
          first = false;
        } else out.push(this.paragraph(child, '', `${cell}${indent}{\\*\\edenitem${Math.min(at.depth, 8)}}${counts}${indent}`));
      });
    });
    return out;
  }


  // ---- tables --------------------------------------------------------------

  // A cell's paragraphs, with the `\par` between them; a nested table (ending ROW_END) closes
  // its own last paragraph, and a cell never ends on one, as RTF readers expect.
  private cellBody(parts: string[], extra: string, end: string): string {
    if (!parts.length || parts[parts.length - 1].endsWith(ROW_END)) parts = [...parts, `\\pard\\plain${extra} `];
    return parts.map((q, i) => q.endsWith(ROW_END) ? `${q.slice(0, -1)}\n` : `${q}${i < parts.length - 1 ? '\\par\n' : ''}`).join('') + end;
  }

  /** A table at nesting `depth` (1 the body's): a nested one is `\itap`, `\nestcell`, `\nestrow`. */
  table(table: PMNode, textWidth: number, depth = 1): string {
    const first = table.firstChild;
    const weights: number[] = [];
    first?.forEach((c) => {
      const cw = c.attrs.colwidth as number[] | null;
      for (let k = 0; k < (Number(c.attrs.colspan) || 1); k++) weights.push(cw?.[k] || 0);
    });
    const known = weights.filter(Boolean);
    const avg = known.length ? known.reduce((s, w) => s + w, 0) / known.length : 1;
    const filled = weights.map((w) => w || avg);
    const total = filled.reduce((s, w) => s + w, 0) || 1;
    const edges: number[] = [];
    // As far in from the text's edges as the table's margins put it.
    const left = twips(Number(table.attrs.marginLeft) || 0), width = textWidth - left - twips(Number(table.attrs.marginRight) || 0);
    let x = 0;
    for (const w of filled) edges.push(left + round((x += w) / total * width));
    const [pt, pr, pb, pl] = (parseCellPadding(table.attrs.cellPadding) ?? DEFAULT_CELL_PADDING).map(twips);
    const pad = `\\trgaph${pl}\\trpaddl${pl}\\trpaddr${pr}\\trpaddt${pt}\\trpaddb${pb}\\trpaddfl3\\trpaddfr3\\trpaddft3\\trpaddfb3`;
    const border = '\\brdrs\\brdrw10';
    // A cell spanning rows opens in its first (\clvmgf) and continues in the rows below (\clvmrg).
    const carry: { rows: number; span: number }[] = [];
    let out = '';
    const place = `${table.attrs.dir === 'rtl' || (this.rtl && table.attrs.dir !== 'ltr') ? '\\rtlrow' : ''}${{ center: '\\trqc', right: '\\trqr' }[String(table.attrs.align)] ?? ''}`;
    const header = headerRowCount(table.attrs.repeatHeader, table.childCount);
    const inCell = depth > 1 ? `\\intbl\\itap${depth}` : '\\intbl';
    const cellEnd = depth > 1 ? '\\nestcell' : '\\cell';
    table.forEach((row, _o, r) => {
      const high = round((Number(row.attrs.rowHeight) || 0) * 15);
      let defs = `\\trowd${place}${pad}\\trleft${left}${high ? `\\trrh${row.attrs.fixedHeight ? -high : high}` : ''}${row.attrs.cantSplit ? '\\trkeep' : ''}${r < header ? "\\trhdr" : ""}`;
      let cells = '';
      const cellsIn: PMNode[] = [];
      row.forEach((c) => cellsIn.push(c));
      let col = 0;
      while (col < edges.length) {
        const below = carry[col];
        let span: number;
        const props = `\\clbrdrt${border}\\clbrdrl${border}\\clbrdrb${border}\\clbrdrr${border}`;
        if (below && below.rows > 0) {
          below.rows--;
          span = below.span;
          defs += `\\clvmrg${props}\\cellx${edges[Math.min(edges.length, col + span) - 1]}`;
          cells += `\\pard\\plain${inCell} ${cellEnd} `;
          col += span;
          continue;
        }
        const cell = cellsIn.shift();
        if (!cell) break;
        span = Number(cell.attrs.colspan) || 1;
        const rows = Number(cell.attrs.rowspan) || 1;
        if (rows > 1) carry[col] = { rows: rows - 1, span };
        // A cell's own side (`'none'` none at all), else the table's grid.
        let own = (rows > 1 ? '\\clvmgf' : '') + (['t', 'l', 'b', 'r'] as const).map((w, i) => {
          const v = cell.attrs[['borderTop', 'borderLeft', 'borderBottom', 'borderRight'][i]];
          return `\\clbrdr${w}${v == null ? border : this.border(v) || '\\brdrnone'}`;
        }).join('');
        // Ahead of the sides: LibreOffice, which reads no diagonal, gives its line to the side named last (probed).
        for (const [side, word] of [['diagonalDown', 'gll'], ['diagonalUp', 'glu']] as const) {
          const line = this.border(cell.attrs[side]);
          if (line) own = `\\cld${word}${line}${own}`;
        }
        const bg = hexColor(cell.attrs.backgroundColor);
        if (bg) own += `\\clcbpat${this.color(bg)}`;
        const va = ({ middle: '\\clvertalc', bottom: '\\clvertalb' } as Record<string, string>)[cell.attrs.verticalAlign as string];
        if (va) own += va;
        const flow = ({ btLr: '\\cltxbtlr', tbRl: '\\cltxtbrl' } as Record<string, string>)[cell.attrs.textFlow as string];
        if (flow) own += flow;
        if (cell.attrs.noWrap) own += '\\clNoWrap';
        if (cell.attrs.fitText) own += '\\clFitText';
        const inset = parseCellPadding(cell.attrs.cellPadding)?.map(twips);
        // Top and left stand in each other's word, as word processors write and read them.
        if (inset) own += `\\clpadt${inset[3]}\\clpadft3\\clpadl${inset[0]}\\clpadfl3\\clpadb${inset[2]}\\clpadfb3\\clpadr${inset[1]}\\clpadfr3`;
        defs += `${own}\\cellx${edges[Math.min(edges.length, col + span) - 1]}`;
        const from = col ? edges[col - 1] : left;
        const outer = this.cellWidth;
        this.cellWidth = Math.max(0, edges[Math.min(edges.length, col + span) - 1] - from - (inset?.[3] ?? pl) - (inset?.[1] ?? pr));
        const paras = this.blocks(cell.content, inCell);
        this.cellWidth = outer;
        const text = this.cellBody(paras, inCell, `${cellEnd}\n`);
        // A break before the table stands at its first paragraph.
        cells += !r && !col && depth === 1 && table.attrs.breakBefore === 'page' ? text.replace('\\pard\\plain', '$&\\pagebb') : text;
        col += span;
      }
      out += depth > 1 ? `${cells}{\\*\\nesttableprops ${defs}\\nestrow}{\\nonesttables\\par}\n` : `${defs}\n${cells}\\row\n`;
    });
    return depth > 1 ? out : `${out}\\pard\\plain`;
  }

  textWidth = twips(17);
  // The width inside the cell being written, for a table nested in it.
  private cellWidth = 0;

  // An index as its title and rows, each in its level's look and linked to what it lists.
  private index(node: PMNode, cell: string): string[] {
    const a = node.attrs as Record<string, any>, entries: TocEntry[] = a.entries ?? [];
    const bare = a.index === 'bibliography' || a.pageNumbers === false, pageless = pagelessLevels(a.pagelessLevels);
    const pages = (e: TocEntry) => (bare || pageless?.includes(e.level) ? '' : indexPageText(e));
    // The page column ends at the index's own stop, else at the text's edge.
    const edge = (level: number) => { const cm = tabOfLevel(a, level); return cm ? twips(cm) : cell ? this.cellWidth : this.textWidth; };
    const stop = (e: TocEntry) => `\\tqr${TAB_LEADERS[leaderOfLevel(a.leader ?? null, levelLeaders(a.levelLeaders), e.level) ?? ''] ?? ''}\\tx${edge(e.level)}`;
    const textStops = (e: TocEntry) => (e.text.includes('\t') ? levelTextStops(a, e.level, entries, this.sheet).stops.map((s) => `\\tx${twips(s.pos)}`).join('') : '');
    // The stops are the row's; those of the style and the direct formatting stay out.
    const looks = ({ para, text }: ResolvedStyle) => this.blockProps({ ...para, tabStops: null, breakBefore: null, fontFamily: null, fontSize: null }) + this.textProps(text);
    const styled = (name: string | null | undefined): string => {
      if (!this.sheet) return '\\s0';
      const own = name && name !== DEFAULT_STYLE && this.sheet.paragraph[name] ? name : null;
      if (own && !this.styles.has(own)) this.styles.set(own, 10 + this.styles.size);
      return `\\s${own ? this.styles.get(own) : 0}${looks(resolveStyle(this.sheet, own ?? DEFAULT_STYLE))}`;
    };
    const dir = a.dir === 'rtl' || (this.rtl && a.dir !== 'ltr') ? '\\rtlpar\\qr' : '', formats = levelFormats(a.levelFormats);
    const title = tocTitle(a.title, a.index), named = a.titleStyle && this.sheet?.paragraph[a.titleStyle];
    const lines = title ? [`${named ? styled(a.titleStyle) : `\\s0${this.headingProps(1, 'Heading 1')}`}${cell}${dir} ${rtfText(title)}`] : [];
    for (const e of entries) {
      const style = a.levelStyles?.[e.level - 1], own = formats?.[e.level - 1];
      const props = `${styled(style)}${cell}${style ? '' : `\\li${twips(levelIndentCm(e.level))}`}${own ? looks(own) : ''}${dir}`;
      const row = `${rtfText(e.text)}${pages(e) && `\\tab ${rtfText(pages(e))}`}`;
      lines.push(`${props}${textStops(e)}${pages(e) && stop(e)} ${e.anchor ? `{\\field{\\*\\fldinst{HYPERLINK \\\\l "${rtfText(e.anchor)}"}}{\\fldrslt{${row}}}}` : row}`);
    }
    return lines.map((line, i) => `\\pard\\plain${!i && a.breakBefore === 'page' ? '\\pagebb' : ''}${line}`);
  }

  /** Each block as its paragraphs (without the closing `\par`); a table as itself. */
  blocks(content: PMNode['content'], cell = '', body = false): string[] {
    const out: string[] = [];
    const around = this.prevList;
    if (!body) this.prevList = null;
    content.forEach((node) => {
      const name = node.type.name;
      if (node.isTextblock) out.push(this.paragraph(node, '', cell));
      else if (isList(node)) {
        const def = this.listDef(node);
        out.push(...this.listItems(node, def, topListPlace(node, this.sheet), cell));
        if (node.type.name === 'orderedList') this.prevList = def;
      } else if (name === 'table') {
        // A table in a cell nests one level deeper (`\itap`), at the cell's width.
        const depth = cell ? Number(/\\itap(\d+)/.exec(cell)?.[1] ?? 1) + 1 : 1;
        out.push(`${this.table(node, cell ? this.cellWidth : this.textWidth, depth)}${ROW_END}`);
      } else if (name === 'noteSection' || name === 'note') return;
      else if (name === 'tableOfContents') {
        out.push(...this.index(node, cell));
      } else if (node.isLeaf) {
        const text = leafShown(node);
        if (text) out.push(`\\pard\\plain\\s0${cell} ${rtfText(text)}`);
      } else out.push(...this.blocks(node.content, cell));
    });
    if (!body) this.prevList = around;
    return out;
  }

  // ---- sections ------------------------------------------------------------

  /** A zone's blocks; '' for none or one the schema cannot read. */
  zone(json: HfDoc | undefined): string {
    if (!json?.content?.length) return '';
    try {
      return joinParts(this.blocks((zoneSchema ??= getSchema(zoneExtensions())).nodeFromJSON(json).content));
    } catch { return ''; }
  }

  /**
   * `\sectd` with section `i`'s paper, margins, page numbers and zones (`page`; `flow` goes
   * on on the page before it), or the
   * same paper as a continuous section: in `cols` columns, else back to one.
   */
  sectionProps(page: RtfPage, i: number, mode: 'page' | 'flow' | 'continue' = 'page', cols?: PMNode): string {
    const hf = page.hf;
    const set: Partial<HfSet> = hf?.sections?.[i] ?? (i === 0 ? hf ?? {} : {});
    let w = page.widthCm, h = page.heightCm;
    if (set.format) ({ w, h } = pageDimsCm(set.format, set.orientation ?? (w > h ? 'landscape' : 'portrait')));
    else if (set.orientation) [w, h] = set.orientation === 'landscape' ? [Math.max(w, h), Math.min(w, h)] : [Math.min(w, h), Math.max(w, h)];
    const m = set.margins ?? page.margins;
    this.textWidth = twips(w - m.left - m.right);
    const docLook = docLookOf(page), look = lookOf(i > 0 ? set : null, docLook);
    const out = `\\sectd${look.rtl ? '\\rtlsect' : '\\ltrsect'}\\pgwsxn${twips(w)}\\pghsxn${twips(h)}${w > h ? '\\lndscpsxn' : ''}`
      + `\\marglsxn${twips(m.left)}\\margrsxn${twips(m.right)}\\margtsxn${twips(m.top)}\\margbsxn${twips(m.bottom)}${m.gutter ? `\\guttersxn${twips(m.gutter)}` : ''}${m.mirrored ? '\\margmirsxn' : ''}`
      + (({ center: '\\vertalc', bottom: '\\vertalb', both: '\\vertalj' } as Record<string, string>)[set.vAlign ?? ''] ?? '')
      + (PGN[set.pageNumberFormat ?? page.pageNumbering?.format ?? ''] ?? '')
      + this.pageBorder(look.border)
      + (hf ? `\\headery${twips(set.distances?.header ?? hf.headerDistanceCm ?? 1.25)}\\footery${twips(set.distances?.footer ?? hf.footerDistanceCm ?? 1.25)}` : '');
    let colWords = '', narrow = this.textWidth;
    if (cols) {
      const n = Math.max(1, Number(cols.attrs.count) || 2);
      const gap = typeof cols.attrs.gapCm === 'number' ? cols.attrs.gapCm : 1.25;
      narrow = round((this.textWidth - twips(gap) * (n - 1)) / n);
      colWords = `\\cols${n}\\colsx${twips(gap)}${cols.attrs.separator ? '\\linebetcol' : ''}`;
      const own = columnWidthsFor(cols.attrs.widths, n, gap, twipsToCm(this.textWidth));
      own?.widths.forEach((width, c) => { colWords += `\\colno${c + 1}\\colw${width}${own.gaps[c] == null ? '' : `\\colsr${own.gaps[c]}`}`; });
    }
    const count = look.lineNumbering;
    if (count.on) colWords += `\\linemod${count.interval}${count.distanceCm == null ? '' : `\\linex${twips(count.distanceCm)}`}\\linestarts${count.start ?? 1}${{ continuous: '\\linecont', page: '\\lineppage', section: '\\linerestart' }[count.restart]}`;
    if (mode === 'continue') { this.textWidth = narrow; return `${out}\\sbknone${colWords}`; }
    let props = colWords;
    const opens = set.startsOn === 'odd' ? '\\sbkodd' : set.startsOn === 'even' ? '\\sbkeven' : null;
    props += i > 0 ? opens ?? (mode === 'flow' && set.pageNumberStart == null ? '\\sbknone' : '\\sbkpage') : '';
    const numbering = i === 0 ? page.pageNumbering : null;
    const start = set.pageNumberStart ?? (numbering && numbering.start !== 1 ? numbering.start : null);
    if (start != null) props += `\\pgnrestart\\pgnstarts${start}`;
    const marked = !!(look.marks.default || look.marks.first || look.marks.even);
    if (!hf && !marked) { this.textWidth = narrow; return out + props; }
    // A blank zone is written too, so a section never takes the one before it, but where it is linked.
    const before = i > 0 ? lookOf(i > 1 ? hf?.sections?.[i - 1] : null, docLook).marks : null;
    const sameMarks = JSON.stringify(before) === JSON.stringify(look.marks);
    const area = [w - m.left - m.right, h - m.top - m.bottom].map((v) => (v / 2.54) * 72);
    const zone = (word: string, json: HfDoc | undefined, mark?: PageMark | null) => ((i > 0 && (word[0] === 'h' ? set.headerLinked && sameMarks : set.footerLinked)) ? ''
      : `{\\${word} ${mark ? this.pageMark(mark, area[0], area[1]) : ''}${this.zone(json) || '\\pard\\plain\\s0 \\par'}}`);
    const { default: run, first = run, even = run } = look.marks;
    if (set.differentFirstPage) props += `\\titlepg${zone('headerf', set.headerFirst, first)}${zone('footerf', set.footerFirst)}`;
    if (set.differentOddEven) props += zone('headerr', set.header, run) + zone('headerl', set.headerEven, even) + zone('footerr', set.footer) + zone('footerl', set.footerEven);
    // Left and right pages are the whole document's: a section without the difference says its zones for both.
    else if (facingPages(page)) props += zone('headerr', set.header, run) + zone('headerl', set.header, run) + zone('footerr', set.footer) + zone('footerl', set.footer);
    else props += zone('header', set.header, run) + zone('footer', set.footer);
    this.textWidth = narrow;
    return out + props;
  }

  /** `\\pgbrdr…`: each side's rule and gap; `\\pgbrdropt` 1 and 2 the pages, 32 measured from the edge. */
  private pageBorder(b: PageBorder | null): string {
    if (!b) return '';
    const gaps = borderPaddings(b), opt = (b.pages === 'first' ? 1 : b.pages === 'rest' ? 2 : 0) + (b.from === 'page' ? 32 : 0);
    const sides = borderSides(b).map((s, k) => (s ? `\\pgbrdr${'trbl'[k]}${this.border(`${s.widthPt}pt ${s.line ?? 'solid'} ${s.color}`)}\\brsp${twips(gaps[k])}` : ''));
    return `${b.skipHeader ? '' : '\\pgbrdrhead'}${b.skipFooter ? '' : '\\pgbrdrfoot'}${sides.join('')}\\pgbrdropt${opt}`;
  }

  /** A watermark as the shape in a header Word knows it by, centred between the margins and on the
   *  page's height (LibreOffice measures the height between the margins wrong), behind the text. */
  private pageMark(mark: PageMark, areaW: number, areaH: number): string {
    const wm = mark.watermark, pic = mark.picture;
    const { w, h } = wm ? watermarkSize(wm, areaW) : pictureMarkSize(pic!, areaW, areaH);
    const left = round((areaW - w) * 10), top = round((areaH - h) * 10);
    let look = '';
    if (wm) {
      look = sp('shapeType', 136) + sp('rotation', round((((-wm.angle % 360) + 360) % 360) * 65536)) + sp('gtextUNICODE', rtfText(wm.text)) + sp('gtextFont', rtfText(wm.font))
        + sp('fGtext', 1) + (wm.trim ? sp('gtextFShrinkFit', 1) : '') + sp('fillColor', bgr(wm.color)) + sp('fillOpacity', round((1 - wm.transparency / 100) * 65536)) + sp('fFilled', 1) + sp('fLine', 0) + sp('wzName', 'PowerPlusWaterMarkObject1');
    } else {
      const node = this.markPicture(pic!, w, h);
      if (!node) return '';
      look = sp('shapeType', 75) + sp('pib', node) + (pic!.washout ? sp('pictureContrast', 19661) + sp('pictureBrightness', 22938) : '') + sp('fLine', 0) + sp('wzName', 'WordPictureWatermark1');
    }
    return `{\\shp{\\*\\shpinst\\shpleft${left}\\shptop${top}\\shpright${left + round(w * 20)}\\shpbottom${top + round(h * 20)}\\shpfhdr1\\shpbxmargin\\shpbypage\\shpwr3\\shpwrk0\\shpfblwtxt1\\shpz0`
      + `${look}${sp('posh', 2)}${sp('posrelh', 0)}${sp('posv', 2)}${sp('posrelv', 1)}${sp('fBehindDocument', 1)}}}`;
  }

  /** The picture of a watermark, `w`×`h` pt: `\\pict` with PNG, JPEG or its kept metafile. */
  private markPicture(pic: { src: string; original?: string }, w: number, h: number): string {
    const kept = keptPictureFor(pic, 'docx'), wmf = kept?.ext === 'wmf' || kept?.ext === 'emf';
    const m = /^data:image\/(png|jpe?g);base64,(.*)$/i.exec(pic.src);
    if (!wmf && !m) return '';
    const bytes = wmf ? kept!.bytes : Uint8Array.from(atob(m![2]), (c) => c.charCodeAt(0));
    const kind = wmf ? (kept!.ext === 'emf' ? 'emfblip' : 'wmetafile8') : m![1].toLowerCase() === 'png' ? 'pngblip' : 'jpegblip';
    return `{\\pict\\${kind}\\picwgoal${round(w * 20)}\\pichgoal${round(h * 20)}\n${hexLines(bytes)}\n}`;
  }
}

const facingPages = (page: RtfPage) => [page.hf, ...(page.hf?.sections ?? [])].some((s) => s?.differentOddEven);
const docLookOf = (page: RtfPage): Look => ({ border: page.decor?.border ?? null, marks: documentMarks(page.decor ?? EMPTY_PAGE_DECOR), lineNumbering: page.lineNumbering ?? DEFAULT_LINE_NUMBERING, rtl: page.rtl === true });

/** The document as one RTF file, every recorded change taken as it stands in `doc`. */
export function rtfDocument(doc: PMNode, page: RtfPage, meta: { title: string; author?: string; subject?: string; keywords?: string; description?: string }, sheet?: StyleSheet): string {
  const used = setsInUse(page.hf, doc.toJSON());
  let count = 1;
  doc.forEach((node, _pos, i) => { if (i > 0 && opensSection(node)) count++; });
  page = { ...page, hf: used?.sections ? { ...used, sections: setPerSection(used.sections, count, page.decor?.border ?? null) } : used };
  if (!page.rulesOutside && sheet) {
    const [[json, hf], styles] = moveRuledIndents([doc.toJSON(), page.hf], sheet, page.rtl);
    doc = doc.type.schema.nodeFromJSON(json);
    page = { ...page, hf };
    sheet = styles;
  }
  if (sheet) {
    const json = doc.toJSON(), linked = linkIndexRows(json, sheet);
    if (linked !== json) doc = doc.type.schema.nodeFromJSON(linked);
  }
  if (sheet) doc = withDroppedSpace(doc, sheet);
  if (sheet) {
    const [json, hf] = [doc.toJSON(), page.hf], model = page.spacingModel ?? 'add';
    const [spaced, zones] = tableSpaceToParagraphs([json, hf], sheet, model, wordLayout(model, page.rulesOutside === true));
    if (spaced !== json) doc = doc.type.schema.nodeFromJSON(spaced);
    page = { ...page, hf: zones };
  }
  // RTF has no margins for a first page alone: they are the document's where it is the only page.
  const onlyPage = page.hf?.pageCount === 1 && page.hf.sections?.length === 1 ? page.hf.sections[0].marginsFirst : null;
  if (onlyPage) page = { ...page, margins: onlyPage };
  doc = joinedColumns(doc);
  doc = doc.copy(countedLists(doc.content, sheet));
  const w = new RtfWriter(doc, sheet);
  w.numberChapters(doc);
  w.rtl = page.rtl === true;
  w.wordLayout = wordLayout(page.spacingModel ?? 'add', page.rulesOutside === true);
  w.breakDropsSpace = page.spacingAtPageStart === 'sections';
  w.noteSettings = page.notes ?? DEFAULT_NOTE_SETTINGS;
  w.mathPictures = page.mathPictures;
  // A block opening a section ends the one before; a columns section is a continuous
  // section of its own, then one back to a single column.
  const parts: string[] = [];
  const kids: PMNode[] = [];
  doc.forEach((n) => kids.push(n));
  const first = w.sectionProps(page, 0, 'page', kids[0]?.type.name === 'columns' ? kids[0] : undefined);
  // A section on other paper than the one before begins a page.
  const paper = (i: number) => { const s = page.hf?.sections?.[i]; return `${s?.format ?? ''}:${s?.orientation ?? ''}`; };
  let section = 0;
  kids.forEach((node, k) => {
    const cols = node.type.name === 'columns';
    const opener = sectionOpenerIn(node, 0)?.node;
    if (opener && k > 0) {
      section++;
      const flows = opener.attrs.breakBefore !== 'page' && paper(section) === paper(section - 1);
      parts.push(`${SECT}\\sect${w.sectionProps(page, section, flows ? 'flow' : 'page', cols ? node : undefined)}`);
    } else if (cols && k > 0) parts.push(`${SECT}\\sect${w.sectionProps(page, section, 'continue', node)}`);
    parts.push(...w.blocks(Fragment.from(node), '', true));
    const next = kids[k + 1];
    if (cols && next && !opensSection(next) && next.type.name !== 'columns') parts.push(`${SECT}\\sect${w.sectionProps(page, section, 'continue')}`);
  });
  const colour = hexColor(page.decor?.background);
  const background = colour ? `\\viewbksp1{\\*\\background{\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright0\\shpbottom0${sp('shapeType', 1)}${sp('fillColor', bgr(page.decor!.background!))}${sp('fFilled', 1)}${sp('fLine', 0)}${sp('fBackground', 1)}}}}` : '';
  const facing = facingPages(page);
  const m = page.margins;
  // Before the font and colour tables: a label's format names its own.
  const lists = w.listTables();
  return `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1\\deflang${lcidOf(page.lang) ?? 1024}${lcidOf(page.langAsian) ? `\\deflangfe${lcidOf(page.langAsian)}` : ''}\\widowctrl${page.hyphenate ? '\\hyphauto' : ''}${page.tabIntervalCm ? `\\deftab${twips(page.tabIntervalCm)}` : ''}
${w.fontTable()}
${w.colorTable()}
${w.stylesheet()}
${lists}
{\\info{\\title ${rtfText(meta.title)}}${([["author", meta.author], ["subject", meta.subject], ["keywords", meta.keywords], ["doccomm", meta.description]] as const).map(([k, v]) => (v?.trim() ? `{\\${k} ${rtfText(v.trim())}}` : "")).join("")}}
\\paperw${twips(page.widthCm)}\\paperh${twips(page.heightCm)}\\margl${twips(m.left)}\\margr${twips(m.right)}\\margt${twips(m.top)}\\margb${twips(m.bottom)}${m.gutter ? `\\gutter${twips(m.gutter)}${m.gutterTop ? '\\gutterprl' : ''}` : ''}${m.mirrored ? '\\margmirror' : ''}${page.widthCm > page.heightCm ? '\\landscape' : ''}${facing ? '\\facingp' : ''}${page.rtl ? '\\rtldoc' : ''}${noteWords(page.notes ?? DEFAULT_NOTE_SETTINGS)}${background}
${first}
${joinParts(parts)}}
`;
}

type Json = { type?: string; attrs?: Record<string, unknown>; content?: Json[] };
const rtfPicture = (a: Record<string, unknown> | undefined) => /^data:image\/(png|jpe?g);base64,/.test(String(a?.src ?? '')) || /^data:image\/x-[ew]mf;/.test(String(a?.original ?? ''));

/**
 * RTF holds PNG, JPEG and metafiles: every other picture (SVG, a chart's drawing, GIF, WebP)
 * is drawn to PNG first, in the body and in every zone. Without a canvas (tests) it stays.
 */
/** Every formula in `v` (document or zone JSON) drawn as a picture by the browser
 *  (`formulaPicture.ts`), for RTF's `\mmathPict`; a formula it cannot draw has none. */
export async function mathPictures(v: unknown): Promise<Map<string, MathPicture>> {
  const want = new Map<string, { latex: string; display: boolean; sizePt: number; style: boolean | null; spacing: 'lo' | null; fonts: FormulaFonts | null }>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== 'object') return;
    const n = x as Json;
    if (n.type === 'formula' && typeof n.attrs?.latex === 'string' && n.attrs.latex.trim()) {
      const display = n.attrs.display === true, sizePt = formulaSizePt(n);
      want.set(formulaKey(n.attrs.latex, display, sizePt, styleOf(n), spacingOf(n), fontsOf(n)), { latex: n.attrs.latex, display, sizePt, style: styleOf(n), spacing: spacingOf(n), fonts: fontsOf(n) });
    }
    Object.values(n).forEach(walk);
  };
  walk(v);
  const out = new Map<string, MathPicture>();
  if (!want.size) return out;
  const { latexPicture } = await import('./formulaPicture');
  for (const [key, f] of want) {
    const pic = await latexPicture(f.latex, f.display, f.sizePt, f.style, f.spacing, f.fonts).catch(() => null);
    if (pic) out.set(key, { png: pic.png, width: pic.width, height: pic.height });
  }
  return out;
}

export async function pngPictures<T>(v: T): Promise<T> {
  const one = async (x: unknown): Promise<unknown> => {
    if (Array.isArray(x)) return Promise.all(x.map(one));
    if (!x || typeof x !== 'object' || Object.getPrototypeOf(x) !== Object.prototype) return x;
    const n = x as Json;
    if (n.type === 'image' && typeof n.attrs?.src === 'string' && n.attrs.src.startsWith('data:image/') && !rtfPicture(n.attrs)) {
      const w = typeof n.attrs.width === 'number' && n.attrs.width > 0 ? n.attrs.width : 200;
      const h = typeof n.attrs.height === 'number' && n.attrs.height > 0 ? n.attrs.height : 150;
      const png = await svgToPngDataUrl(n.attrs.src, w, h);
      return png ? { ...n, attrs: { ...n.attrs, src: png } } : n;
    }
    // A watermark's picture has no node type; its size is in points.
    const mark = x as { src?: unknown; original?: unknown; widthPt?: unknown; heightPt?: unknown };
    if (typeof mark.src === 'string' && mark.src.startsWith('data:image/') && Number(mark.widthPt) > 0 && Number(mark.heightPt) > 0 && !rtfPicture(x as Record<string, unknown>)) {
      const png = await svgToPngDataUrl(mark.src, Number(mark.widthPt) / 0.75, Number(mark.heightPt) / 0.75);
      return png ? { ...mark, src: png } : x;
    }
    return Object.fromEntries(await Promise.all(Object.entries(n).map(async ([k, c]) => [k, await one(c)])));
  };
  return (await one(v)) as T;
}
