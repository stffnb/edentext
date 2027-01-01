// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Rich Text Format read into the editor's model: paragraphs, styles, character formatting,
// lists, tables, pictures, links, notes, headers and footers and the page. DOM-free, one pass
// over the control words (docs/architecture/text-formats.md, Opening RTF).

import { insideStroke } from '../editor/extensions/textBox';
import { isAllowedUri } from '@tiptap/extension-link';
import en from '../i18n/locales/en';
import { isProductStyle } from '../styles/productStyles';
import { builtinStyleSheet, resolveStyle, DEFAULT_STYLE, lineMarkAttrs, styleDelta, type ParaProps, type StyleLine, type StyleSheet, type TextProps } from '../styles/styleSheet';

import { MAX_HEADING_LEVEL } from '../styles/headings';
import { asLevel, asPictureBorder } from '../utils/pictureLook';
import { markerFormatFromText, pruneImportedMarkers, type MarkerFormat } from '../editor/extensions/listMarker';
import { LIST_LEVEL_STEP_CM } from '../styles/listStyles';
import { chainLook, DEFAULT_OUTLINE_LEVEL, listBase, MAX_FURTHER_LISTS, MAX_OUTLINE_LEVELS, numLevelsFor, type OutlineNumbering } from '../styles/outlineNumbering';
import { formatTabStops, type TabStop, type TabAlign } from '../editor/extensions/tabStops';
import { fixedLabel } from './docxStyles';
import { bulletCharAttr, bulletCharFromDocx } from '../utils/bulletListTypes';
import { isSymbolFont, shownSymbol, symbolFieldRef, symbolFontsToMarks } from '../utils/symbolFonts';
import { chainFormatFrom, chainLevels, chainOf, chainOfFormat, chainTopAttrs, ownChain, childCycle, knownNumFormat, NO_NUMBER, numAffixAttrs, orderedTypeAttrAt, orderedTypeFromFormat, ROOT_ORDERED_CYCLE, type OrderedCycle } from '../utils/orderedListTypes';
import { atLeastValue } from '../utils/lineSpacing';
import { borderValue, packPads, type BorderLine } from '../editor/extensions/tableCellBorders';
import { AUTO_COLOR } from '../utils/color';
import { bytesToBase64, keptPictureOf, placeholderImage } from './imageFormats';
import { wmfToSvg } from './wmf';
import { emfToSvg } from './emf';
import { groupEnd } from '../editor/wordPaste';
import { pageFormatOf } from '../storage/pageFormat';
import { kindOfShapeType, WARP_TYPES } from '../utils/rtfShapes';
import { asShapeShadow, isLineKind, type ShapeShadow } from '../utils/shapes';
import { cropOf, wrapGapAttr } from '../editor/extensions/image';
import { headerRowAttr } from '../utils/headerRows';
import { EMPTY_PAGE_DECOR, ownWatermarkSize, readBorder, type BorderSide as PageBorderSide, type PageMark } from '../storage/pageDecor';
import { readMarks, withDocumentMarks } from '../storage/pageMarks';
import { ownLook, type Look } from '../storage/sectionLook';
import { firstGapCm, storeColumnWidths, twipsToCm } from '../utils/columnWidths';
import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../storage/lineNumbering';
import { DEFAULT_LINE_GRID } from '../storage/lineGrid';
import { type PageNumFormat } from '../storage/pageNumbering';
import { pageFieldFormatOf } from '../utils/pageFieldFormat';
import { DEFAULT_TAB_INTERVAL_CM } from '../storage/tabInterval';
import { mathFromRtf } from '../math/rtfMath';
import { cellPaddingAttr, type CellPadding } from '../editor/extensions/tableCellPadding';
import { letters, normalizeDropCap } from '../editor/extensions/dropCap';
import { normalizeFramePr, type FramePr } from '../editor/extensions/paragraphFrame';
import { emphasisFromWord } from '../editor/extensions/textEffects';
import { TEXT_ANIMATIONS, type TextCombine } from '../utils/eastAsianLayout';
import { tagOfLcid } from '../utils/lcid';
import { codeForTag, NO_LANGUAGE } from '../storage/documentLanguage';
import { DEFAULT_NOTE_SETTINGS, type NoteFormat } from '../storage/noteSettings';
import { labelled, noteParagraphs } from './noteLists';
import { NOTE_HANG_CM, noteIndentPair, noteMarkHangs, noteParaAttrs, ownNoteIndent } from '../utils/noteParagraph';

// A `\\ftnn…`/`\\aftnn…` word's tail as a note format.
const NOTE_FORMAT_OF: Record<string, NoteFormat> = { ar: '1', alc: 'aa', auc: 'AA', rlc: 'i', ruc: 'I', chi: '*' };
import { EMPTY_DOC_PROPERTIES, type DocProperties } from '../storage/docProperties';
import { EMPTY_HF_SET, HF_ZONE_KEYS, type HfDoc, type HfSet, type HfZoneKey } from '../storage/headerFooter';
import { foldChapterNames, styleRefDisplay } from '../utils/chapterField';
import type { OdtImportResult } from './odt';
import { boundedLength } from './importLimits';

type Json = { type: string; attrs?: Record<string, unknown>; content?: Json[]; marks?: Json[]; text?: string };

const TWIPS_PER_CM = 1440 / 2.54;
const bound = (twips: number) => boundedLength(twips, TWIPS_PER_CM);
// A drawing's `lineDashing` as the editor's strokes.
const LINE_DASH: Record<number, string> = { 1: 'dash', 2: 'dot', 3: 'dashDot', 4: 'dashDot', 6: 'dash', 7: 'dash', 8: 'dashDot', 9: 'dashDot', 10: 'dashDot' };
const round2 = (n: number) => Math.round(n * 100) / 100;
const cm = (twips: number) => Math.round((bound(twips) / TWIPS_PER_CM) * 100) / 100;
const pt = (twips: number) => Math.round((bound(twips) / 20) * 100) / 100;
const px = (twips: number) => Math.max(1, Math.round(bound(twips) / 15));

// \fcharset → the code page its bytes are in.
const CHARSET_CP: Record<number, string> = {
  77: 'macintosh', 128: 'shift_jis', 129: 'euc-kr', 134: 'gbk', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254',
  163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251',
  222: 'windows-874', 238: 'windows-1250',
};
const CODEPAGE: Record<number, string> = { 437: 'ibm866', 850: 'ibm866', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8' };
const cpLabel = (n: number) => CODEPAGE[n] ?? (n >= 874 && n <= 1258 ? `windows-${n}` : 'windows-1252');

const decoders = new Map<string, TextDecoder>();
function decode(bytes: number[], label: string): string {
  let d = decoders.get(label);
  if (!d) {
    try { d = new TextDecoder(label); } catch { d = new TextDecoder('windows-1252'); }
    decoders.set(label, d);
  }
  return d.decode(new Uint8Array(bytes));
}

// The metric twins the editor renders for the Office faces: one family to compare.
const TWIN: Record<string, string> = { arial: 'liberation sans', 'times new roman': 'liberation serif', 'courier new': 'liberation mono' };
const sameFont = (a?: string, b?: string) => {
  const k = (s?: string) => { const l = (s ?? '').trim().toLowerCase(); return TWIN[l] ?? l; };
  return k(a) === k(b);
};

type Underline = StyleLine;
interface Chars {
  cs: number;
  b: boolean; i: boolean; ul: Underline | null; strike: 0 | 1 | 2; vert: 'super' | 'sub' | null;
  f: number; fs: number; cf: number; hl: number; ulc: number; caps: 'uppercase' | 'smallCaps' | null; v: boolean; up: number; expnd: number; scale: number;
  outl: boolean; shad: boolean; relief: 'embossed' | 'engraved' | null;
  // Text a recorded change deleted: left out, as accepting the changes would.
  del: boolean;
  // Languages by number (0 the document's), the East Asian font (-1 none named), kerning in
  // half-points (null unsaid), emphasis mark, East Asian layout, animation, box, fitted width.
  lang: number; langfe: number; fa: number; kern: number | null; em: string | null; twoin: number; vert90: number; anim: number; box: Border | null; fit: number;
}
type BorderSide = 'borderTop' | 'borderLeft' | 'borderBottom' | 'borderRight';
interface Border { line: BorderLine | null; w: number; cf: number; sp?: number }
const RTF_SIDE: Record<string, BorderSide> = { brdrt: 'borderTop', brdrl: 'borderLeft', brdrb: 'borderBottom', brdrr: 'borderRight' };
const RTF_LINE: Record<string, BorderLine | null> = { brdrs: 'solid', brdrth: 'solid', brdrsh: 'solid', brdrhair: 'solid', brdrdb: 'double', brdrdot: 'dotted',
  brdrdash: 'dashed', brdrdashsm: 'dashed', brdrdashd: 'dashed', brdrdashdd: 'dashed', brdrnone: null, brdrnil: null };
// A drawing's own words (`\\shpleft`…) and properties (`{\\sp{\\sn name}{\\sv value}}`).
const shapeWord = (inst: string, w: string): number | null => { const m = new RegExp(`\\\\${w}(-?\\d{1,7})(?!\\d)`).exec(inst); return m ? +m[1] : null; };
const shapeText = (inst: string, n: string): string | null => {
  const m = new RegExp(`\\\\sn ${n}\\}\\s*\\{\\\\sv(?![a-z]) ?`).exec(inst);
  return m && inst.slice(m.index + m[0].length, groupEnd(inst, inst.lastIndexOf('{', m.index + m[0].length - 1)) - 1);
};
const shapeProp = (inst: string, n: string): number | null => { const m = /^\s*(-?\d{1,10})\s*$/.exec(shapeText(inst, n) ?? ''); return m ? +m[1] : null; };
// A shape's wrap (`\\shpwr`, the text's side `\\shpwrk`) and its place: an aligned one at its
// side, else its offset in the column, and down from its paragraph, the margin or the page.
function shapeWrap(inst: string, marginLeft: number): Record<string, unknown> {
  const word = (w: string) => shapeWord(inst, w), prop = (n: string) => shapeProp(inst, n);
  const wr = word('shpwr') ?? 3, wrk = word('shpwrk') ?? 0, posh = prop('posh') ?? 0;
  const side = wrk === 1 || (wrk !== 2 && posh === 3) ? 'right' : 'left';
  const wrap = wr === 1 ? 'topBottom' : wr === 3 ? 'through' : side;
  const out: Record<string, unknown> = { wrap };
  if (wrap === 'through') out.inFront = !(prop('fBehindDocument') ?? word('shpfblwtxt'));
  const acrossPage = (prop('posrelh') ?? (/\\shpbxpage/.test(inst) ? 1 : 2)) === 1;
  if (!posh) out.wrapOffset = cm((word('shpleft') ?? 0) - (acrossPage ? marginLeft : 0));
  else if (posh === 2) out.wrapAlign = 'center';
  else if (posh === 3 && wrap !== 'right') out.wrapAlign = 'right';
  const down = prop('posrelv') ?? (/\\shpbypage/.test(inst) ? 1 : /\\shpbymargin/.test(inst) ? 0 : 2);
  if (down === 1) out.wrapFromPage = true;
  else if (down === 0) out.wrapFromBody = true;
  if (word('shptop') || down < 2) out.wrapOffsetY = cm(word('shptop') ?? 0);
  return out;
}
/** A drawing's frame in twips: its own rectangle, or its place in the group it stands in. */
interface Rect { x: number; y: number; w: number; h: number }
/** A group's scale: where its own coordinates start, and twips per unit. */
const MAX_SHAPE_DEPTH = 8;
interface ShapeGroup { inst: string; x: number; y: number; kx: number; ky: number }
// A frame's size in px from twips; none where the file states none.
const sizeOf = (w: number, h: number): Record<string, number> => ({ ...(w > 0 ? { width: Math.min(9999, px(w)) } : {}), ...(h > 0 ? { height: Math.min(9999, px(h)) } : {}) });
interface Pn { level: number; bullet: boolean; fmt: string; start: number; before: string; after: string; font: number }
interface Para {
  align: string | null; li: number; ri: number; fi: number; sb: number; sa: number; sl: number; slmult: boolean;
  pagebb: boolean; keepn: boolean; keep: boolean; widow: boolean | null; hyph: boolean | null; rtl: boolean; cbpat: number; intbl: boolean;
  bd: Partial<Record<BorderSide, Border>>;
  between: Border | null;
  ls: number; ilvl: number; s: number; ol: number; tabs: TabStop[]; tabAlign: TabAlign; tabLeader: string | null; pn: Pn | null;
  frame: FramePr | null; context: boolean; offGrid: boolean;
  // Our export's own marks: the level of the list item it goes on, with the indent the item
  // gives it, and what a heading in an item counts on (`numLevel`).
  item: { level: number; li: number } | null; numLevel: number | null;
}
const RTF_UNDERLINE: Record<string, StyleLine> = {
  ul: {}, ulw: { words: true }, ulth: { bold: true }, ulthd: { style: 'dotted', bold: true }, uldb: { style: 'double' },
  uld: { style: 'dotted' }, uldash: { style: 'dashed' }, uldashd: { style: 'dashed' }, uldashdd: { style: 'dashed' },
  ulldash: { style: 'dashed' }, ulthdash: { style: 'dashed', bold: true }, ulthldash: { style: 'dashed', bold: true },
  ulwave: { style: 'wavy' }, ulhwave: { style: 'wavy', bold: true }, ululdbwave: { style: 'double' },
};
const plainChars = (f: number): Chars => ({ b: false, i: false, ul: null, strike: 0, vert: null, f, fs: 24, cf: 0, hl: 0, ulc: 0, caps: null, v: false, up: 0, expnd: 0, scale: 100, outl: false, shad: false, relief: null, del: false,
  lang: 0, langfe: 0, fa: -1, kern: null, em: null, twoin: -1, vert90: -1, anim: 0, box: null, fit: 0, cs: 0 });
const plainPara = (): Para => ({
  align: null, li: 0, ri: 0, fi: 0, sb: 0, sa: 0, sl: 0, slmult: false, pagebb: false, keepn: false, keep: false, widow: null, hyph: null, rtl: false,
  cbpat: 0, intbl: false, bd: {}, between: null, ls: 0, ilvl: 0, s: 0, ol: -1, tabs: [], tabAlign: 'left', tabLeader: null, pn: null, frame: null, context: false, offGrid: false,
  item: null, numLevel: null,
});

// Run formatting a style states under the same name.
const LOOK_KEYS = ['color', 'caps', 'hidden', 'outline', 'shadow', 'relief', 'textPosition', 'textScale', 'fontFamilyAsian', 'lang', 'langAsian', 'emphasis', 'textBorder', 'textBorderPadding'] as const;
// What takes a style's formatting back, on a run and in a style based on it.
const PLAIN_LOOK: TextProps = { color: AUTO_COLOR, caps: false, hidden: false, outline: false, shadow: false, relief: 'none', textPosition: 0, textScale: 100, emphasis: false, textBorder: 'none' };
const PLAIN_TEXT: TextProps = { ...PLAIN_LOOK, bold: false, italic: false, underline: false, strike: false, vertAlign: 'baseline', highlight: 'transparent', letterSpacingPt: 0 };
const PLAIN_PARA: ParaProps = {
  lineHeight: '1', keepLines: false, widowControl: true, contextualSpacing: false, backgroundColor: 'transparent',
  borderTop: 'none', borderRight: 'none', borderBottom: 'none', borderLeft: 'none', borderJoin: true,
};
const PLAIN_PLACE: ParaProps = { textAlign: 'left', spaceBefore: 0, spaceAfter: 0, indent: 0, indentFirst: 0, indentRight: 0, keepNext: false, pageBreakBefore: false };
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** All of `look`, and the plain value of what only `above` states. */
const settled = <T extends object>(look: T, above: T, plain: T): T =>
  ({ ...Object.fromEntries(Object.entries(plain).filter(([k]) => above[k as keyof T] !== undefined)), ...look }) as T;

type Dest = 'body' | 'skip' | 'mark' | 'fonttbl' | 'stylesheet' | 'listtable' | 'leveltext' | 'listoverride'
  | 'pict' | 'fldinst' | 'info' | 'collect';

interface Field { instr: string }
interface Group {
  dest: Dest; chars: Chars; para: Para; uc: number; sink: Sink; link: string | null; linkTip?: string | null; field: Field | null;
  // What a destination collects its text into, and what runs when its group closes.
  collect?: { text: string }; close?: () => void;
}

interface ListLevel { legal?: boolean; nfc: number; start: number; text: number[]; font: number; follow: number; li: number; fi: number; right?: boolean; look?: LevelLook }
/** The label format a level states, by its own words. */
interface LevelLook { b?: boolean; i?: boolean; fs?: number; cf?: number; f?: number }
interface ListRef {
  // The list as its `\\ls` states it, and the `\\listid` under that.
  key: string; base?: number; level: number; bullet: boolean; fmt: string; start: number; prefix: string; suffix: string; char: string | null;
  // The levels the label shows (`numChain`), what follows it (0 tab, 1 space, 2 nothing) and its indents.
  shown?: string; follow?: number; li?: number; fi?: number;
  right?: boolean; marker?: Partial<MarkerFormat> | null;
  // The label of a level without a number; `shown` counts in digits.
  fixed?: string | null; legal?: boolean; atLevel?: (level: number) => ListRef | undefined;
}
/** A further paragraph of a list item: its level, and what to do once it stands in one. */
interface Further { level: number; join: () => void }
type Entry = { node: Json; list?: ListRef; further?: Further; inCell?: boolean } | { table: Json };
type ListEntry = { node: Json; list: ListRef; further?: boolean };
interface CellDef { right: number; vmerge: 'first' | 'cont' | null; hmerge: 'first' | 'cont' | null; bg: number; valign: string | null; flow: string | null; bd: Partial<Record<BorderSide, Border>>; pad: Record<string, number>; down: Border | null; up: Border | null; noWrap: boolean; fit: boolean }
/** What `\\trowd` opens: the row's own words beside its cells'. */
interface RowProps { header: boolean; left: number; height: number; keep: boolean; bd: Record<string, Border>; pad: Record<string, number>; rtl: boolean; align: string | null }
const plainCell = (): Omit<CellDef, 'right'> => ({ vmerge: null, hmerge: null, bg: 0, valign: null, flow: null, bd: {}, pad: {}, down: null, up: null, noWrap: false, fit: false });
const plainRow = (): RowProps => ({ header: false, left: 0, height: 0, keep: false, bd: {}, pad: {}, rtl: false, align: null });

// A row's or a cell's padding in cm, top, right, bottom, left, for the sides stated in twips.
const padSides = (pad: Record<string, number>, names: string): (number | null)[] =>
  [...names].map((side) => (pad[`f${side}`] === 3 ? (pad[side] ?? 0) / TWIPS_PER_CM : null));

// The words that place a paragraph frame, each as the attribute it sets.
const FRAME_WORDS: Record<string, FramePr> = {
  pvpg: { vAnchor: 'page' }, pvmrg: { vAnchor: 'margin' }, pvpara: { vAnchor: 'text' }, phpg: { hAnchor: 'page' }, phmrg: { hAnchor: 'margin' }, phcol: { hAnchor: 'text' },
  posxl: { xAlign: 'left' }, posxc: { xAlign: 'center' }, posxr: { xAlign: 'right' }, posxi: { xAlign: 'inside' }, posxo: { xAlign: 'outside' },
  posyt: { yAlign: 'top' }, posyc: { yAlign: 'center' }, posyb: { yAlign: 'bottom' }, posyin: { yAlign: 'inside' }, posyout: { yAlign: 'outside' },
  wraparound: { wrap: 'around' }, wraptight: { wrap: 'tight' }, wrapthrough: { wrap: 'through' }, overlay: { wrap: 'none' }, nowrap: { wrap: 'notBeside' },
};
const FRAME_NUMBERS: Record<string, keyof FramePr> = { posx: 'x', posnegx: 'x', posy: 'y', posnegy: 'y', absw: 'w', dfrmtxtx: 'hSpace', dfrmtxty: 'vSpace', dropcapli: 'lines' };
const EMPHASIS_WORDS: Record<string, string> = { accdot: 'dot', acccomma: 'comma', acccircle: 'circle', accunderdot: 'underDot' };
const COMBINE: TextCombine[] = ['none', 'round', 'square', 'angle', 'curly'];

const NFC_FORMAT: Record<number, string> = { 0: '1', 1: 'I', 2: 'i', 3: 'AA', 4: 'aa', 22: '01, 02, 03, ...', 62: '001, 002, 003, ...', 63: '0001, 0002, 0003, ...', 64: '00001, 00002, 00003, ...' };

// What one stretch of the document collects: the body, a header or footer zone, a note.
class Sink {
  entries: Entry[] = [];
  inline: Json[] = [];
  rows: { cells: Entry[][]; defs: CellDef[]; row: RowProps }[] = [];
  cells: Entry[][] = [];
  cell: Entry[] = [];
  breakNext = false;
  started = false;
  // A note's text, which is measured against the notes' 10pt.
  note = false;
  // A drop cap's letters, for the paragraph after them.
  cap: { lines: number; distance: number; inline: Json[] } | null = null;
  // A text box's text, which holds no further box.
  box = false;
  // The text this export lays over a dark drawn shape, its automatic colour written as white.
  onDark = false;
  // A header's watermark.
  mark: PageMark | null = null;
}

// `\\pgn…`, a letter format repeating its letter as Word counts it.
const PAGE_FORMAT: Record<string, PageNumFormat> = { pgndec: '1', pgnlcrm: 'i', pgnucrm: 'I', pgnlcltr: 'aa', pgnucltr: 'AA', pgnid: '-1-' };
type ZoneSinks = Partial<Record<HfZoneKey, Sink>>;
// What one section says: `page` its paper, margins and distances under the document's own words,
// `from` the first entry of the body in it, `breaks` whether it opens a page.
interface RtfSection {
  from: number; page: Record<string, number>; landscape: boolean; titlePage: boolean; mirrored: boolean; breaks: boolean;
  opens: 'odd' | 'even' | null; vAlign: 'center' | 'bottom' | 'both' | null; format: PageNumFormat; formatStated?: true; restart: boolean; start: number;
  lines: LineNumbering; rtl: boolean | null; border: (Border | null)[]; borderOpt: number; around: { header: boolean; footer: boolean };
  cols: number; colGap: number; colLine: boolean; colAt: number; colWidths: number[]; colGaps: number[]; zones: ZoneSinks;
}
const plainSection = (from: number, zones: ZoneSinks): RtfSection => ({
  from, zones, page: {}, landscape: false, titlePage: false, mirrored: false, breaks: true, opens: null, vAlign: null, format: '1', restart: false, start: 1,
  lines: { ...DEFAULT_LINE_NUMBERING, interval: 0 }, rtl: null, border: [null, null, null, null], borderOpt: 0, around: { header: false, footer: false },
  cols: 1, colGap: 720, colLine: false, colAt: 0, colWidths: [], colGaps: [],
});

/** What a shape or picture casts; 2 pt off where the offset is not said. */
function shadowOf(props: string): { shadow?: ShapeShadow } {
  if (!shapeProp(props, 'fShadow')) return {};
  const c = shapeProp(props, 'shadowColor') ?? 0x808080, share = shapeProp(props, 'shadowOpacity');
  const at = (name: string, none: number) => Math.round(((shapeProp(props, name) ?? none) * 960) / 914400) / 10;
  const shadow = asShapeShadow({ x: at('shadowOffsetX', 25400), y: at('shadowOffsetY', 25400), blur: Math.max(0, at('shadowSoftness', 0)),
    color: `#${[c, c >> 8, c >> 16].map((v) => (v & 255).toString(16).padStart(2, '0')).join('')}`, opacity: share == null ? 1 : Math.round(Math.min(1, Math.max(0, share / 65536)) * 100) / 100 });
  return shadow ? { shadow } : {};
}

/** A picture's levels and colours; Word's washed-out pair is a mode of its own. */
function levelsOf(props: string): Record<string, unknown> {
  const gain = shapeProp(props, 'pictureContrast') ?? 65536, black = shapeProp(props, 'pictureBrightness') ?? 0;
  const contrast = asLevel(gain <= 65536 ? gain / 655.36 - 100 : 100 - 6553600 / gain), brightness = asLevel(black / 327.68);
  const mode = shapeProp(props, 'pictureBiLevel') ? 'mono' : shapeProp(props, 'pictureGray') ? 'greyscale' : contrast === -70 && brightness === 70 ? 'watermark' : null;
  return { ...(mode ? { colorMode: mode } : {}), ...(mode === 'watermark' ? {} : { ...(contrast ? { contrast } : {}), ...(brightness ? { brightness } : {}) }) };
}

/** The style sheet's entries, each behind the style it is based on. */
function basesFirst(src: string): string {
  const at = src.indexOf('{\\stylesheet'), end = at < 0 ? 0 : groupEnd(src, at);
  if (!end) return src;
  const entries: { text: string; id?: string; base?: string }[] = [];
  const first = src.indexOf('{', at + 1);
  for (let i = first; i >= 0 && i < end; i = src.indexOf('{', i)) {
    const close = groupEnd(src, i);
    if (close >= end) return src;
    const text = src.slice(i, close);
    entries.push({ text, id: /^\{\\s(\d+)/.exec(text)?.[1], base: /\\sbasedon(\d+)/.exec(text)?.[1] });
    i = close;
  }
  if (!entries.length) return src;
  const byId = new Map(entries.filter((e) => e.id != null).map((e) => [e.id, e])), sorted = new Set<(typeof entries)[number]>();
  const put = (e: (typeof entries)[number], depth = 0): void => {
    const base = e.id == null || depth > 99 ? undefined : byId.get(e.base);
    if (base && base !== e && !sorted.has(base)) put(base, depth + 1);
    sorted.add(e);
  };
  for (const e of entries) put(e);
  return `${src.slice(0, first)}${[...sorted].map((e) => e.text).join('')}}${src.slice(end)}`;
}

class Reader {
  private src: string;
  private pos = 0;
  private stack: Group[] = [];
  private g: Group;
  private bytes: number[] = [];
  private skipChars = 0;
  private ansiCp = 'windows-1252';
  private deff = 0;
  fonts = new Map<number, { name: string; charset: number }>();
  colors: (string | null)[] = [];
  private border: Border | null = null;
  // The group whose drawings are being read, and the results (`\\shprslt`) their drawing replaces.
  private group: ShapeGroup | null = null;
  private readResults = new Set<number>();
  private shapeWrap: Record<string, unknown> | null = null;
  styles = new Map<number, { name: string; chars: Chars; para: Para; basedOn: number | null; next: number | null }>();
  private lists = new Map<number, ListLevel[]>();
  private overrides = new Map<number, { list: number; levels: (Partial<ListLevel> | undefined)[] }>();
  private overrideLevels: (Partial<ListLevel> | undefined)[] = [];
  private rowDefs: CellDef[] = [];
  private row = plainRow();
  private cellDef = plainCell();
  private openBookmarks: string[] = [];
  private listEnds = new Map<string, number>();
  body = new Sink();
  sections: RtfSection[] = [plainSection(0, {})];
  private get sect(): RtfSection { return this.sections[this.sections.length - 1]; }
  notes: { id: string; kind: 'footnote' | 'endnote'; sink: Sink; label: string | null; depth: number }[] = [];
  page: Record<string, number> = {};
  landscape = false;
  mirrored = false;
  gutterTop = false;
  background: string | null = null;
  // The document's note settings (`\\ftnn…`, `\\aftnn…`), and the text round a note's number.
  noteWords = { footnote: { ...DEFAULT_NOTE_SETTINGS.footnote }, endnote: { ...DEFAULT_NOTE_SETTINGS.endnote } };
  noteAround: Record<'footnote' | 'endnote', { prefix?: string; suffix?: string }> = { footnote: {}, endnote: {} };
  facing = false;
  // The document's own language numbers, line numbers, hyphenation, tab interval and direction.
  deflang = 0;
  deflangfe = 0;
  hyphenate = false;
  tabCm: number | null = null;
  rtl = false;
  // What `\\af` names: the East Asian font after `\\dbch`, else another script's.
  private script = '';
  props: DocProperties = { ...EMPTY_DOC_PROPERTIES };
  warnings = new Set<string>();
  sheet: StyleSheet = builtinStyleSheet();
  private fontName = '';
  private defaultsSet = false;

  constructor(src: string) {
    this.statesDelta = /\{\\\*\\generator LibreOffice/.test(src);
    this.src = this.statesDelta ? basesFirst(src) : src;
    this.g = { dest: 'body', chars: plainChars(0), para: plainPara(), uc: 1, sink: this.body, link: null, field: null };
  }

  // ---- tokens --------------------------------------------------------------

  run(): void {
    const s = this.src;
    while (this.pos < s.length) {
      const c = s[this.pos++];
      if (c === '{') { this.flush(); this.skipChars = 0; this.push(); this.fresh = true; }
      else if (c === '}') { this.flush(); this.skipChars = 0; this.pop(); this.fresh = false; }
      else if (c === '\\') this.control();
      else if (c === '\r' || c === '\n') continue;
      else if (this.skipChars > 0) this.skipChars--;
      else { this.fresh = false; this.byte(c.charCodeAt(0)); }
    }
    this.flush();
    while (this.stack.length) this.pop();
    if (this.body.inline.length) this.endParaIn(this.body, this.g.para);
    this.closeTable(this.body);
  }

  private push(): void {
    this.stack.push(this.g);
    // A nested group adds to what its destination collects, but its end closes nothing.
    this.g = { ...this.g, chars: { ...this.g.chars }, para: { ...this.g.para, tabs: [...this.g.para.tabs] }, close: undefined };
  }

  private pop(): void {
    const closing = this.g;
    const outer = this.stack.pop();
    if (!outer) return;
    closing.close?.();
    // Text after the last \par is a paragraph of its own, in the properties the document
    // ends with (Word and this export write no \par after the last paragraph).
    if (!this.stack.length) this.loneCap(this.body);
    if (!this.stack.length && this.body.inline.length) this.endParaIn(this.body, { ...closing.para, frame: null });
    this.g = outer;
  }

  // A group no part of the model reads: jumped over whole, \bin data included.
  private skipGroup(): void {
    const s = this.src;
    let depth = 1;
    while (this.pos < s.length && depth > 0) {
      const c = s[this.pos++];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '\\') {
        const m = /^bin(\d+) ?/.exec(s.slice(this.pos, this.pos + 16));
        if (m) this.pos += m[0].length + Number(m[1]);
        else this.pos++;
      }
    }
    this.g = this.stack.pop()!;
  }

  private control(): void {
    const s = this.src;
    const c = s[this.pos];
    if (c === undefined) return;
    // A word right after `{` (or `{\\*`) names the group's destination.
    const opening = this.fresh;
    if (c !== '*') this.fresh = false;
    if (!/[a-zA-Z]/.test(c)) {
      this.pos++;
      if (c === "'") {
        const b = parseInt(s.slice(this.pos, this.pos + 2), 16);
        this.pos += 2;
        if (this.skipChars > 0) { this.skipChars--; return; }
        if (Number.isFinite(b)) this.byte(b, true);
        return;
      }
      if (this.skipChars > 0) { this.skipChars--; return; }
      switch (c) {
        case '\\': case '{': case '}': this.byte(c.charCodeAt(0), true); return;
        case '~': this.text('\u00a0'); return;
        case '-': this.text('\u00ad'); return;
        case '_': this.text('\u2011'); return;
        case '*': this.star = true; return;
        case '\r': case '\n': this.word('par', null, false); return;
      }
      return;
    }
    const m = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(s.slice(this.pos, this.pos + 48))!;
    this.pos += m[0].length;
    const name = m[1];
    const param = m[2] != null ? Number(m[2]) : null;
    if (name === 'bin') {
      const len = Math.max(0, param ?? 0);
      this.pict(s.slice(this.pos, this.pos + len));
      this.pos += len;
      return;
    }
    if (this.skipChars > 0 && name !== 'u') { this.skipChars--; return; }
    this.word(name, param, opening);
  }

  private star = false;
  private fresh = false;

  private byte(b: number, escaped = false): void {
    const dest = this.g.dest;
    if (dest === 'pict') { if (!escaped) this.pictHex += String.fromCharCode(b); return; }
    if (dest === 'leveltext') { this.levelText?.push(b); return; }
    // Collected until the next control word or brace and decoded as one run.
    this.bytes.push(b);
  }

  private codePage(): string {
    const font = this.fonts.get(this.g.chars.f);
    return (font && CHARSET_CP[font.charset]) || this.ansiCp;
  }

  private flush(): void {
    if (!this.bytes.length) return;
    const bytes = this.bytes;
    this.bytes = [];
    const font = this.fonts.get(this.g.chars.f);
    // A symbol font's bytes are its own codes, resolved with its name at the end (symbolFonts.ts).
    if (isSymbolFont(font?.name) && this.g.dest === 'body') this.text(bytes.map((b) => String.fromCharCode(b > 0x20 ? 0xf000 | b : b)).join(''));
    else this.text(decode(bytes, this.codePage()));
  }

  private text(t: string): void {
    this.flush();
    const g = this.g;
    switch (g.dest) {
      case 'body': this.addText(t); break;
      case 'leveltext': for (const ch of t) this.levelText?.push(ch.charCodeAt(0)); break;
      case 'skip': case 'pict': break;
      case 'fonttbl':
        // A font's name runs to its `;`, in a group of its own or not.
        for (const ch of t) {
          if (ch !== ';') { this.fontName += ch; continue; }
          this.fonts.set(this.fontId, { name: this.fontName.trim(), charset: this.fontCharset });
          this.fontName = '';
        }
        break;
      default: if (g.collect) g.collect.text += t;
    }
  }

  // ---- control words -------------------------------------------------------

  private word(name: string, param: number | null, opening: boolean): void {
    const starred = this.star;
    this.star = false;
    if (this.bytes.length) this.flush();
    if (opening && starred && this.stack.length && (name === 'edenitem' || name === 'edennumlevel')) {
      const { para } = this.stack[this.stack.length - 1];
      if (name === 'edenitem') para.item = { level: Math.max(0, param ?? 0), li: para.li };
      else para.numLevel = Math.min(MAX_OUTLINE_LEVELS, Math.max(0, param ?? 0));
      this.skip();
      return;
    }
    // A destination opens its group; an unknown one marked \* is skipped.
    if (opening && this.stack.length && this.destination(name, starred)) return;
    const g = this.g;
    const c = g.chars;
    const p = g.para;
    const on = param !== 0;
    const n = param ?? 0;
    if (g.dest !== 'body' && STRUCTURAL.has(name)) return;
    if (g.dest === 'pict') { this.pictWord(name, n); return; }
    if (g.dest === 'listtable') { this.listWord(name, n, on); }
    if (g.dest === 'listoverride') {
      if (name === 'listid') this.overrideList = n;
      else if (name === 'ls') this.overrides.set(n, { list: this.overrideList, levels: this.overrideLevels });
      else if (this.level) this.listWord(name, n, on);
      return;
    }
    if (g.dest === 'fonttbl') {
      if (name === 'f') { this.fontId = n; this.fontCharset = 0; this.fontName = ''; }
      else if (name === 'fcharset') this.fontCharset = n;
      return;
    }
    if (FRAME_WORDS[name]) { p.frame = { ...p.frame, ...FRAME_WORDS[name] }; return; }
    if (FRAME_NUMBERS[name]) { p.frame = { ...p.frame, [FRAME_NUMBERS[name]]: String(n) }; return; }
    switch (name) {
      // document
      case 'ansicpg': this.ansiCp = cpLabel(n); return;
      case 'mac': this.ansiCp = 'macintosh'; return;
      case 'deff': this.deff = n; g.chars.f = n; return;
      case 'paperw': case 'paperh': case 'margl': case 'margr': case 'margt': case 'margb': case 'gutter':
        this.page[name] = n; return;
      case 'headery': case 'footery': this.sect.page[name] = n; return;
      case 'pgwsxn': case 'pghsxn': case 'marglsxn': case 'margrsxn': case 'margtsxn': case 'margbsxn': case 'guttersxn':
        this.sect.page[name.replace(/sxn$/, '').replace(/^pgw$/, 'paperw').replace(/^pgh$/, 'paperh')] = n;
        return;
      case 'deflang': this.deflang = n; return;
      case 'deflangfe': this.deflangfe = n; return;
      case 'hyphauto': this.hyphenate = on; return;
      case 'deftab': if (n > 0) this.tabCm = cm(n); return;
      case 'rtldoc': this.rtl = true; return;
      case 'linemod': this.sect.lines.interval = n; return;
      case 'linex': this.sect.lines.distanceCm = n ? cm(n) : null; return;
      case 'linestarts': if (n > 1) this.sect.lines.start = n; return;
      case 'lineppage': case 'linerestart': case 'linecont':
        this.sect.lines.restart = name === 'lineppage' ? 'page' : name === 'linerestart' ? 'section' : 'continuous';
        return;
      case 'landscape': this.landscape = true; return;
      case 'lndscpsxn': this.sect.landscape = true; return;
      case 'titlepg': this.sect.titlePage = true; return;
      case 'margmirror': this.mirrored = true; return;
      case 'margmirsxn': this.sect.mirrored = true; return;
      case 'gutterprl': this.gutterTop = true; return;
      case 'facingp': this.facing = true; return;
      case 'uc': g.uc = n; return;
      case 'u': {
        if (this.skipChars > 0) this.skipChars = 0;
        this.text(String.fromCharCode(n < 0 ? n + 65536 : n));
        this.skipChars = g.uc;
        return;
      }
      // sections
      case 'sect': {
        this.endPara(true);
        this.closeTable(this.body);
        const was = this.sect;
        // Without a \\sectd it goes on in the look of the one before.
        this.sections.push({ ...structuredClone({ ...was, zones: {} }), zones: {}, from: this.body.entries.length });
        return;
      }
      case 'sectd': this.sections[this.sections.length - 1] = plainSection(this.sect.from, this.sect.zones); return;
      case 'sbknone': case 'sbkcol': this.sect.breaks = false; return;
      case 'sbkpage': case 'sbkodd': case 'sbkeven':
        this.sect.breaks = true; this.sect.opens = name === 'sbkodd' ? 'odd' : name === 'sbkeven' ? 'even' : null; return;
      case 'rtlsect': case 'ltrsect': this.sect.rtl = name === 'rtlsect'; return;
      case 'vertalc': this.sect.vAlign = 'center'; return;
      case 'vertal': case 'vertalb': this.sect.vAlign = 'bottom'; return;
      case 'vertalj': this.sect.vAlign = 'both'; return;
      case 'pgnrestart': this.sect.restart = true; return;
      case 'pgnstart': this.sections[0].start = n; this.sections[0].restart = true; return;
      case 'pgnstarts': this.sect.start = n; return;
      case 'pgndec': case 'pgnlcrm': case 'pgnucrm': case 'pgnlcltr': case 'pgnucltr': case 'pgnid': Object.assign(this.sect, { format: PAGE_FORMAT[name], formatStated: true }); return;
      case 'pgbrdrt': case 'pgbrdrr': case 'pgbrdrb': case 'pgbrdrl': this.border = this.sect.border['trbl'.indexOf(name[6])] = { line: null, w: 0, cf: 0 }; return;
      case 'pgbrdropt': this.sect.borderOpt = n; this.border = null; return;
      case 'pgbrdrhead': this.sect.around.header = true; return;
      case 'pgbrdrfoot': this.sect.around.footer = true; return;
      case 'cols': this.sect.cols = n; return;
      case 'colsx': this.sect.colGap = n; return;
      case 'linebetcol': this.sect.colLine = true; return;
      case 'colno': this.sect.colAt = Math.max(0, Math.min(n, 45) - 1); return;
      case 'colw': this.sect.colWidths[this.sect.colAt] = n; return;
      case 'colsr': this.sect.colGaps[this.sect.colAt] = n; return;
      // paragraphs
      case 'pard': g.para = { ...plainPara(), pn: null }; this.border = null; return;
      // A deleted paragraph mark, accepted, joins the paragraph to the next.
      case 'par': if (!c.del) this.endPara(false); return;
      case 'page': this.pageBreak(); return;
      case 'line': this.inline({ type: 'hardBreak' }); return;
      case 'tab': this.addText('\t'); return;
      case 'ql': p.align = 'left'; return;
      case 'qc': p.align = 'center'; return;
      case 'qr': p.align = 'right'; return;
      case 'qj': case 'qd': p.align = 'justify'; return;
      case 'li': case 'lin': p.li = n; return;
      case 'ri': case 'rin': p.ri = n; return;
      case 'fi': p.fi = n; return;
      case 'sb': p.sb = n; return;
      case 'sa': p.sa = n; return;
      case 'sl': p.sl = n; return;
      case 'slmult': p.slmult = on; return;
      case 'contextualspace': p.context = on; return;
      case 'nosnaplinegrid': p.offGrid = true; return;
      case 'dropcapt': p.frame = { ...p.frame, dropCap: n === 2 ? 'margin' : 'drop' }; return;
      case 'absh': if (n) p.frame = { ...p.frame, h: String(Math.abs(n)), hRule: n < 0 ? 'exact' : 'atLeast' }; return;
      case 'pagebb': p.pagebb = on; return;
      case 'keepn': p.keepn = on; return;
      case 'keep': p.keep = on; return;
      case 'widctlpar': p.widow = true; return;
      case 'nowidctlpar': p.widow = false; return;
      case 'hyphpar': p.hyph = on; return;
      case 'rtlpar': p.rtl = true; return;
      case 'ltrpar': p.rtl = false; return;
      case 'cbpat': p.cbpat = n; return;
      // A paragraph's rules: a side opens a border the words after it describe, a cell's and a row's too.
      case 'brdrt': case 'brdrl': case 'brdrb': case 'brdrr':
        this.border = p.bd[RTF_SIDE[name]] = { line: null, w: 0, cf: 0 }; return;
      case 'brdrbtw': this.border = p.between = { line: null, w: 0, cf: 0 }; return;
      case 'box':
        this.border = { line: null, w: 0, cf: 0 };
        for (const side of Object.values(RTF_SIDE)) p.bd[side] = this.border;
        return;
      case 'brdrs': case 'brdrth': case 'brdrsh': case 'brdrhair': case 'brdrdb': case 'brdrdot': case 'brdrdash':
      case 'brdrdashsm': case 'brdrdashd': case 'brdrdashdd': case 'brdrnone': case 'brdrnil':
        if (this.border) this.border.line = RTF_LINE[name]; return;
      case 'brdrw': if (this.border) this.border.w = n; return;
      case 'brdrcf': if (this.border) this.border.cf = n; return;
      case 'brsp': if (this.border) this.border.sp = n; return;
      case 'intbl': p.intbl = true; return;
      case 'itap': p.intbl = n > 0; if (n > 1) this.warnings.add(en.importWarn.nestedTablesFlattened); return;
      case 's': if (g.sink.onDark) c.cf = 0; p.s = n;
        if (g.dest === 'stylesheet') this.styleId = n; else if (this.statesDelta) this.seedStyle(n);
        return;
      case 'ls': p.ls = n; return;
      case 'ilvl': p.ilvl = n; return;
      case 'outlinelevel': p.ol = n; return;
      case 'sbasedon':
        if (g.dest === 'stylesheet') { this.styleBase = n; if (this.statesDelta) this.seedStyle(n); }
        return;
      case 'snext': if (g.dest === 'stylesheet') this.styleNext = n; return;
      case 'tqr': p.tabAlign = 'right'; return;
      case 'tqc': p.tabAlign = 'center'; return;
      case 'tqdec': p.tabAlign = 'decimal'; return;
      case 'tldot': p.tabLeader = '.'; return;
      case 'tlhyph': p.tabLeader = '-'; return;
      case 'tlul': case 'tlth': p.tabLeader = '_'; return;
      case 'tlmdot': p.tabLeader = '\u00b7'; return;
      case 'tx': case 'tb':
        p.tabs.push({ pos: cm(n), align: p.tabAlign, leader: p.tabLeader });
        p.tabAlign = 'left'; p.tabLeader = null;
        return;
      // characters
      case 'cs': if (g.dest === 'stylesheet') this.styleId = n; else c.cs = n; return;
      case 'plain': g.chars = plainChars(this.deff); return;
      case 'b': c.b = on; return;
      case 'i': c.i = on; return;
      case 'ul': case 'ulw': case 'ulth': case 'ulthd': case 'uldb': case 'uld': case 'uldash': case 'uldashd': case 'uldashdd':
      case 'ulldash': case 'ulthdash': case 'ulthldash': case 'ulwave': case 'ulhwave': case 'ululdbwave':
        c.ul = on ? RTF_UNDERLINE[name] : null; return;
      case 'ulc': c.ulc = n; return;
      case 'ulnone': c.ul = null; return;
      case 'strike': c.strike = on ? 1 : 0; return;
      case 'striked': c.strike = on ? 2 : 0; return;
      case 'super': c.vert = 'super'; return;
      case 'sub': c.vert = 'sub'; return;
      case 'nosupersub': c.vert = null; return;
      case 'up': c.up = n / 2; return;
      case 'dn': c.up = -n / 2; return;
      case 'loch': case 'hich': case 'dbch': case 'ltrch': case 'rtlch': this.script = name; return;
      case 'af': if (this.script === 'dbch') c.fa = n; return;
      case 'lang': c.lang = n; return;
      case 'langfe': c.langfe = n; return;
      case 'kerning': c.kern = n; return;
      case 'accnone': c.em = null; return;
      case 'accdot': case 'acccomma': case 'acccircle': case 'accunderdot': c.em = on ? EMPHASIS_WORDS[name] : null; return;
      case 'twoinone': c.twoin = n; return;
      case 'horzvert': c.vert90 = n; return;
      case 'animtext': c.anim = n; return;
      case 'fittext': c.fit = n; return;
      case 'chbrdr': this.border = c.box = { line: null, w: 0, cf: 0 }; return;
      case 'f': c.f = n; return;
      case 'fs': c.fs = n || 24; return;
      case 'cf': c.cf = n; return;
      case 'highlight': case 'chcbpat': c.hl = n; return;
      case 'caps': c.caps = on ? 'uppercase' : null; return;
      case 'scaps': c.caps = on ? 'smallCaps' : null; return;
      case 'v': c.v = on; return;
      case 'outl': c.outl = on; return;
      case 'shad': c.shad = on; return;
      case 'embo': c.relief = on ? 'embossed' : null; return;
      case 'impr': c.relief = on ? 'engraved' : null; return;
      case 'deleted': c.del = on; return;
      case 'revised': this.warnings.add(en.importWarn.changesAccepted); return;
      case 'expndtw': c.expnd = n / 20; return;
      case 'expnd': c.expnd = n / 4; return;
      case 'charscalex': c.scale = n || 100; return;
      // special characters
      case 'emdash': this.text('\u2014'); return;
      case 'endash': this.text('\u2013'); return;
      case 'bullet': this.text('\u2022'); return;
      case 'lquote': this.text('\u2018'); return;
      case 'rquote': this.text('\u2019'); return;
      case 'ldblquote': this.text('\u201c'); return;
      case 'rdblquote': this.text('\u201d'); return;
      case 'emspace': this.text('\u2003'); return;
      case 'enspace': this.text('\u2002'); return;
      case 'qmspace': this.text('\u2005'); return;
      case 'zwj': this.text('\u200d'); return;
      case 'zwnj': this.text('\u200c'); return;
      case 'chpgn': this.inline({ type: 'pageNumber' }); return;
      // tables
      case 'trhdr': this.row.header = true; return;
      case 'trleft': this.row.left = n; return;
      case 'trrh': this.row.height = n; return;
      case 'rtlrow': this.row.rtl = true; return;
      case 'trqc': this.row.align = 'center'; return;
      case 'trqr': this.row.align = 'right'; return;
      case 'trpaddl': case 'trpaddr': case 'trpaddt': case 'trpaddb': case 'trpaddfl': case 'trpaddfr': case 'trpaddft': case 'trpaddfb':
        this.row.pad[name.slice(6)] = n; return;
      case 'clpadl': case 'clpadr': case 'clpadt': case 'clpadb': case 'clpadfl': case 'clpadfr': case 'clpadft': case 'clpadfb':
        this.cellDef.pad[name.slice(5)] = n; return;
      case 'cldgll': this.border = this.cellDef.down = { line: null, w: 0, cf: 0 }; return;
      case 'cldglu': this.border = this.cellDef.up = { line: null, w: 0, cf: 0 }; return;
      case 'clNoWrap': this.cellDef.noWrap = true; return;
      case 'clFitText': this.cellDef.fit = true; return;
      case 'trkeep': this.row.keep = true; return;
      case 'trbrdrt': case 'trbrdrl': case 'trbrdrb': case 'trbrdrr': case 'trbrdrh': case 'trbrdrv':
        this.border = this.row.bd[name.slice(-1)] = { line: null, w: 0, cf: 0 }; return;
      case 'clbrdrt': case 'clbrdrl': case 'clbrdrb': case 'clbrdrr':
        this.border = this.cellDef.bd[RTF_SIDE[name.slice(2)]] = { line: null, w: 0, cf: 0 }; return;
      case 'trowd': this.rowDefs = []; this.row = plainRow(); this.cellDef = plainCell(); this.border = null; return;
      case 'clvmgf': this.cellDef.vmerge = 'first'; return;
      case 'clvmrg': this.cellDef.vmerge = 'cont'; return;
      case 'clmgf': this.cellDef.hmerge = 'first'; return;
      case 'clmrg': this.cellDef.hmerge = 'cont'; return;
      case 'clcbpat': this.cellDef.bg = n; return;
      case 'clvertalc': this.cellDef.valign = 'middle'; return;
      case 'clvertalb': this.cellDef.valign = 'bottom'; return;
      case 'cltxbtlr': this.cellDef.flow = 'btLr'; return;
      case 'cltxtbrl': case 'cltxtbrlv': this.cellDef.flow = 'tbRl'; return;
      case 'cellx': this.rowDefs.push({ right: n, ...this.cellDef }); this.cellDef = plainCell(); this.border = null; return;
      case 'cell': case 'nestcell': this.endCell(name === 'nestcell'); return;
      case 'row': this.endRow(); return;
      // old-style numbering (Word 6/95), in a paragraph's \pn group
      case 'pnlvlblt': this.pn().bullet = true; this.pn().level = 0; return;
      case 'pnlvlbody': this.pn().bullet = false; this.pn().level = 0; return;
      case 'pnlvl': this.pn().level = Math.max(0, n - 1); return;
      case 'pndec': this.pn().fmt = '1'; return;
      case 'pnucrm': this.pn().fmt = 'I'; return;
      case 'pnlcrm': this.pn().fmt = 'i'; return;
      case 'pnucltr': this.pn().fmt = 'A'; return;
      case 'pnlcltr': this.pn().fmt = 'a'; return;
      case 'pnstart': this.pn().start = n; return;
      case 'pnf': this.pn().font = n; return;
      case 'chftn': {
        // In a note's text the number may sit between the settings' text before and after it.
        const sink = this.g.sink;
        const note = this.notes.find((x) => x.sink === sink);
        if (!note || this.g.dest !== 'body') return;
        const kind = note.kind;
        const around = this.noteAround[kind];
        if (!sink.entries.length && sink.inline.every((x) => x.type === 'text')) {
          around.prefix ??= sink.inline.map((x) => x.text).join('');
          sink.inline = [];
        }
        // Only a group of its own holds the text after it; the note's group goes on with its text.
        if (this.stack.length <= note.depth) return;
        const g = this.g;
        g.dest = 'mark';
        g.collect = { text: '' };
        g.close = () => { around.suffix ??= g.collect!.text; };
        return;
      }
      case 'ftnnar': case 'ftnnalc': case 'ftnnauc': case 'ftnnrlc': case 'ftnnruc': case 'ftnnchi':
        this.noteWords.footnote.numFormat = NOTE_FORMAT_OF[name.slice(4)] ?? '1'; return;
      case 'aftnnar': case 'aftnnalc': case 'aftnnauc': case 'aftnnrlc': case 'aftnnruc': case 'aftnnchi':
        this.noteWords.endnote.numFormat = NOTE_FORMAT_OF[name.slice(5)] ?? 'i'; return;
      case 'ftnstart': this.noteWords.footnote.startAt = Math.max(1, n); return;
      case 'aftnstart': this.noteWords.endnote.startAt = Math.max(1, n); return;
      case 'ftnrstpg': this.noteWords.footnote.restart = 'page'; return;
      case 'ftnrestart': this.noteWords.footnote.restart = 'section'; return;
      case 'ftnrstcont': this.noteWords.footnote.restart = 'document'; return;
      case 'aftnrestart': this.noteWords.endnote.restart = 'section'; return;
      case 'aftnrstcont': this.noteWords.endnote.restart = 'document'; return;
      case 'enddoc': case 'endnotes': this.noteWords.footnote.position = 'document'; return;
      case 'ftnbj': case 'ftntj': this.noteWords.footnote.position = 'page'; return;
    }
  }

  private pn(): Pn {
    const p = this.g.para;
    p.pn ??= { level: 0, bullet: false, fmt: '1', start: 1, before: '', after: '', font: -1 };
    return p.pn;
  }

  // ---- destinations --------------------------------------------------------

  private fontId = 0;
  private fontCharset = 0;
  private styleId = 0;
  private styleBase: number | null = null;
  private styleNext: number | null = null;
  // Word states a style's whole formatting, LibreOffice what differs from the style it is based
  // on, and a paragraph's what differs from its style's.
  private readonly statesDelta: boolean;
  private charStyles = new Map<number, { name: string; text: TextProps }>();
  private overrideList = 0;
  private levelText: number[] | null = null;
  private level: ListLevel | null = null;
  private listLevels: ListLevel[] | null = null;

  private open(dest: Dest, close?: () => void, collect = false): void {
    this.g.dest = dest;
    if (collect) this.g.collect = { text: '' };
    if (close) this.g.close = close;
  }

  // A stretch of RTF as its characters: escapes, `\\uN` and `\\'hh` read, other words dropped.
  private plainText(rtf: string): string {
    let out = '';
    const bytes: number[] = [];
    const flush = () => { if (bytes.length) out += decode(bytes.splice(0), this.ansiCp); };
    // `\\uN` skips as many fallback characters as `\\uc` states.
    let uc = this.g.uc, skip = 0;
    for (const m of rtf.matchAll(/\\'([0-9a-fA-F]{2})|\\uc(\d) ?|\\u(-?\d+) ?|\\([\\{}])|\\[a-zA-Z]+-?\d* ?|\r|\n|([^\\\r\n])/g)) {
      if (m[2] || m[3]) {
        flush();
        if (m[2]) uc = Number(m[2]);
        else { out += String.fromCharCode(Number(m[3]) < 0 ? Number(m[3]) + 65536 : Number(m[3])); skip = uc; }
      } else if (skip && (m[1] || m[4] || m[5])) skip--;
      else if (m[1]) bytes.push(parseInt(m[1], 16));
      else { flush(); out += m[4] ?? m[5] ?? ''; }
    }
    flush();
    return out;
  }

  private skip(): void {
    this.g.dest = 'skip';
    this.skipGroup();
  }

  private destination(name: string, starred: boolean): boolean {
    const g = this.g;
    const parent = this.stack[this.stack.length - 1].dest;
    switch (name) {
      case 'fonttbl': this.open('fonttbl'); this.fontName = ''; return true;
      case 'colortbl': {
        // Each `;` ends a colour; one without values, the first, is "automatic".
        const end = this.src.indexOf('}', this.pos);
        for (const entry of this.src.slice(this.pos, end < 0 ? undefined : end).split(';').slice(0, -1)) {
          const v = (k: string) => Number(new RegExp(`\\\\${k}(\\d+)`).exec(entry)?.[1] ?? NaN);
          const rgb = [v('red'), v('green'), v('blue')];
          this.colors.push(rgb.some(Number.isFinite)
            ? `#${rgb.map((x) => (Number.isFinite(x) ? Math.min(255, x) : 0).toString(16).padStart(2, '0')).join('').toUpperCase()}` : null);
        }
        this.skip();
        return true;
      }
      case 'stylesheet': this.open('stylesheet'); return true;
      case 'listtable': this.open('listtable'); return true;
      case 'listoverridetable': this.open('listoverride'); return true;
      case 'info': this.open('info'); return true;
      case 'title': case 'subject': case 'author': case 'keywords': case 'doccomm':
        if (g.dest !== 'info') break;
        this.open('collect', () => {
          const key = name === 'doccomm' ? 'description' : name;
          (this.props as unknown as Record<string, string>)[key] = (this.g.collect?.text ?? '').trim();
        }, true);
        return true;
      case 'mmath': {
        // A formula: its OMML in control words; a reader's fallback after it is never ours.
        if (g.dest !== 'body') break;
        const start = this.pos;
        this.skip();
        const math = mathFromRtf(this.src.slice(start, this.pos - 1), (t) => this.plainText(t), this.colors);
        if (math) this.inline({ type: 'formula', attrs: math });
        return true;
      }
      case 'picprop':
        if (parent === 'pict') this.pictProps = this.src.slice(this.pos, groupEnd(this.src, this.src.lastIndexOf('{', this.pos - 1)));
        this.skip();
        return true;
      case 'pict':
        if (g.dest === 'body') this.openPict();
        else this.skip();
        return true;
      case 'shprslt':
        if (this.readResults.has(this.src.lastIndexOf('{', this.pos - 1))) { this.skip(); return true; }
        if (g.dest !== 'body') break;
        return true;
      case 'shppict': case 'result': case 'shp':
        if (g.dest !== 'body') break;
        return true;
      case 'object': this.warnings.add(en.importWarn.objectsAsPictures); return true;
      case 'shpinst': this.drawing(); return true;
      case 'do': {
        // A Word 6 drawing, alone or as the result of a shape without a text of its own.
        const inst = this.src.slice(this.pos, groupEnd(this.src, this.src.lastIndexOf('{', this.pos - 1)));
        if (g.dest !== 'body') { this.skip(); return true; }
        if (!/\\dptxbxtext(?![a-z])/.test(inst)) { this.warnings.add(en.importWarn.drawingsRemoved); this.skip(); return true; }
        this.oldBoxes = inst.split(/\\dptxbx(?![a-z])/).slice(1);
        g.dest = 'skip';
        return true;
      }
      case 'shptxt': {
        if (this.shape == null) break;
        const own = this.shapeOutline != null;
        this.openBox(this.boxAttrs(this.shape));
        this.g.sink.onDark = own;
        return true;
      }
      case 'dptxbxtext': {
        const words = this.oldBoxes.shift();
        if (words == null) break;
        this.openBox(this.oldBoxAttrs(words.slice(groupEnd(words, Math.max(0, words.indexOf('{')))) + words.slice(0, words.indexOf('{'))));
        return true;
      }
      case 'upr': {
        // Text in the ANSI code page, then the same as Unicode in \ud: the first is skipped.
        const first = this.src.indexOf('{', this.pos);
        if (first >= 0 && !this.src.slice(this.pos, first).trim()) this.pos = groupEnd(this.src, first);
        return true;
      }
      case 'ud': return true;
      case 'field': g.field = { instr: '' }; return true;
      case 'fldinst': {
        const field = g.field;
        this.open('fldinst', () => { if (field) field.instr += this.g.collect?.text ?? ''; }, true);
        return true;
      }
      case 'background': this.pageColour(); return true;
      case 'fldrslt': this.openResult(); return true;
      case 'bkmkstart': case 'bkmkend':
        this.open('collect', () => {
          const bm = (this.g.collect?.text ?? '').trim();
          if (!bm) return;
          if (name === 'bkmkstart') { if (!this.openBookmarks.includes(bm)) this.openBookmarks = [...this.openBookmarks, bm]; }
          else this.openBookmarks = this.openBookmarks.filter((b) => b !== bm);
        }, true);
        return true;
      case 'header': case 'headerr': case 'footer': case 'footerr': case 'headerl': case 'footerl': case 'headerf': case 'footerf': {
        const zone = ({ header: 'header', headerr: 'header', footer: 'footer', footerr: 'footer', headerl: 'headerEven', footerl: 'footerEven', headerf: 'headerFirst', footerf: 'footerFirst' } as const)[name];
        const sink = new Sink();
        this.sect.zones[zone] = sink;
        // Named for no side, it is on the left pages too.
        if (name === 'header' || name === 'footer') this.sect.zones[`${name}Even`] = sink;
        this.openSink(sink);
        return true;
      }
      case 'footnote': {
        if (g.dest !== 'body') { this.skip(); return true; }
        const id = `rtf${this.notes.length + 1}`;
        const kind = /^\s*\\ftnalt(?![a-z])/.test(this.src.slice(this.pos, this.pos + 16)) ? 'endnote' : 'footnote';
        // A mark of its own (LibreOffice's and Word's custom mark): the text just before the
        // group, which the note's text opens with again.
        const before = g.sink.inline[g.sink.inline.length - 1];
        const mark = before?.type === 'text' ? /(\S{1,4})$/.exec(before.text!)?.[1] : undefined;
        const opening = this.src.slice(this.pos, this.pos + 40).replace(/^\s*(?:\\ftnalt(?![a-z]) ?)?/, '');
        const label = mark && !/[\\{}]/.test(mark) && opening.startsWith(mark) ? mark : null;
        if (label) {
          before!.text = before!.text!.slice(0, -label.length);
          if (!before!.text) g.sink.inline.pop();
        }
        const sink = new Sink();
        sink.note = true;
        this.notes.push({ id, kind, sink, label, depth: this.stack.length });
        this.inline({ type: 'noteRef', attrs: { id, kind, ...(label ? { text: label } : {}) } });
        this.openSink(sink);
        return true;
      }
      case 'annotation':
        this.warnings.add(en.importWarn.commentsRemoved);
        this.skip();
        return true;
      case 'pn': {
        // The paragraph's numbering, set on the group the \pn group sits in.
        const pn = this.pn();
        this.stack[this.stack.length - 1].para.pn = pn;
        return true;
      }
      case 'pntxtb': case 'pntxta': {
        const pn = this.pn();
        this.open('collect', () => { const t = this.g.collect?.text ?? ''; if (name === 'pntxtb') pn.before = t; else pn.after = t; }, true);
        return true;
      }
      case 'list': {
        if (g.dest !== 'listtable') break;
        const levels: ListLevel[] = [];
        this.listLevels = levels;
        this.listHybrid = false;
        this.listTemplate = 0;
        g.close = () => {
          this.lists.set(this.listId, levels);
          if (this.listHybrid) this.hybridLists.set(this.listId, this.listTemplate);
        };
        return true;
      }
      case 'listlevel':
        if (g.dest === 'listoverride' && this.overrideLevels.length) {
          this.level = { nfc: 0, start: 1, text: [], font: -1, follow: 0, li: 0, fi: 0 };
          this.overrideLevels[this.overrideLevels.length - 1] = this.level;
          return true;
        }
        if (g.dest !== 'listtable' || !this.listLevels) break;
        this.level = { nfc: 0, start: 1, text: [], font: -1, follow: 0, li: 0, fi: 0 };
        this.listLevels.push(this.level);
        return true;
      case 'leveltext':
        if (!this.level) break;
        this.levelText = this.level.text;
        this.open('leveltext');
        return true;
      case 'listoverride':
        if (g.dest !== 'listoverride') return false;
        this.overrideLevels = [];
        this.level = null;
        return true;
      case 'lfolevel': {
        if (g.dest !== 'listoverride') break;
        // A start alone stands beside the list's own format.
        const start: Partial<ListLevel> = {};
        this.level = start as ListLevel;
        this.overrideLevels.push(start);
        g.close = () => { this.level = null; };
        return true;
      }
    }
    if (g.dest === 'stylesheet' && parent === 'stylesheet') {
      if (name === 'cs') { this.openStyle(true); return false; }
      // A section or table style: the model reads paragraph and character styles only.
      if (starred || name === 'ds' || name === 'ts' || name === 'tsrowd') { this.skip(); return true; }
      this.openStyle();
      return false;
    }
    if (starred || SKIPPED.has(name)) { this.skip(); return true; }
    return false;
  }

  private listId = 0;
  private listHybrid = false;
  private listTemplate = 0;
  // The lists marked `\listhybrid`, a plain list's word, with their template ids.
  private hybridLists = new Map<number, number>();

  private listWord(name: string, n: number, on: boolean): void {
    if (name === 'listid') this.listId = n;
    else if (name === 'listhybrid') this.listHybrid = true;
    else if (name === 'listtemplateid') this.listTemplate = n;
    const lv = this.level;
    if (!lv) return;
    if (name === 'levelnfc') lv.nfc = n; // \levelnfcn after it wins
    else if (name === 'levelnfcn') lv.nfc = n;
    else if (name === 'levelstartat') lv.start = n;
    else if (name === 'f') { lv.font = n; (lv.look ??= {}).f = n; }
    else if (name === 'b' || name === 'i') (lv.look ??= {})[name] = on;
    else if (name === 'fs' || name === 'cf') (lv.look ??= {})[name] = n;
    else if (name === 'leveljc' || name === 'leveljcn') lv.right = n === 2;
    else if (name === 'levelfollow') lv.follow = n;
    else if (name === 'levellegal') lv.legal = n !== 0;
    else if (name === 'li' || name === 'lin') lv.li = n;
    else if (name === 'fi') lv.fi = n;
  }

  // A style entry: its own formatting and the name before `;`.
  private openStyle(chars = false): void {
    const g = this.g;
    g.chars = plainChars(this.deff);
    g.para = plainPara();
    this.styleId = 0;
    this.styleBase = null;
    this.styleNext = null;
    g.collect = { text: '' };
    g.close = () => {
      const name = (this.g.collect?.text ?? '').replace(/;.*$/s, '').trim();
      if (name && chars) this.charStyles.set(this.styleId, { name, text: this.ownText(this.g.chars) });
      else if (name) this.styles.set(this.styleId, { name, chars: { ...this.g.chars }, para: { ...this.g.para }, basedOn: this.styleBase, next: this.styleNext });
    };
  }

  private seedStyle(id: number): void {
    const base = this.styles.get(id), g = this.g;
    if (!base) return;
    g.chars = { ...base.chars };
    g.para = { ...base.para, s: g.para.s, tabs: [...base.para.tabs], bd: { ...base.para.bd } };
  }

  private openSink(sink: Sink, done?: () => void): void {
    const g = this.g;
    // A table in there defines rows of its own beside the one it may stand in.
    const { rowDefs, row, cellDef, border } = this;
    this.rowDefs = [];
    this.row = plainRow();
    this.cellDef = plainCell();
    g.dest = 'body';
    g.sink = sink;
    g.para = plainPara();
    g.chars = plainChars(this.deff);
    g.link = null;
    g.close = () => {
      this.finishSink(sink);
      Object.assign(this, { rowDefs, row, cellDef, border });
      done?.();
    };
  }

  // ---- drawings ------------------------------------------------------------

  /** The shape of a page background: its fill. */
  private pageColour(): void {
    const start = this.src.lastIndexOf('{', this.pos - 1), inst = this.src.slice(this.pos, groupEnd(this.src, start));
    const c = shapeProp(inst, 'fillColor');
    if (c != null && shapeProp(inst, 'fFilled') !== 0) this.background = hexOfBgr(c);
    this.skip();
  }

  /** A header's shape by the names Word gives watermarks, null for any other. */
  private watermark(inst: string): PageMark | null {
    const name = this.plainText(shapeText(inst, 'wzName') ?? ''), r = this.shapeRect(inst), widthPt = r.w / 20, heightPt = r.h / 20;
    const text = shapeText(inst, 'gtextUNICODE');
    if (/PowerPlusWaterMark/.test(name) && text) {
      const p = { ...this.docPage(), ...this.sect.page }, turn = (shapeProp(inst, 'rotation') ?? 0) / 65536;
      const area = [(p.paperw - p.margl - p.margr) / 20];
      const mark = { text: this.plainText(text), font: this.plainText(shapeText(inst, 'gtextFont') ?? '') || 'Calibri', color: hexOfBgr(shapeProp(inst, 'fillColor') ?? 0xc0c0c0),
        angle: ((Math.round(-turn) % 360) + 360) % 360, transparency: Math.round((1 - (shapeProp(inst, 'fillOpacity') ?? 65536) / 65536) * 100),
        ...ownWatermarkSize(widthPt, heightPt, area), ...(shapeProp(inst, 'gtextFShrinkFit') ? { trim: true as const } : {}) };
      return { watermark: mark };
    }
    const pib = /WordPictureWatermark/.test(name) ? shapeText(inst, 'pib') : null;
    if (!pib || !(widthPt > 0) || !(heightPt > 0)) return null;
    const sub = new Reader(`{\\rtf1 ${pib}}`);
    sub.run();
    const entry = sub.body.entries[0], pic = entry && 'node' in entry ? entry.node.content?.find((n) => n.type === 'image')?.attrs : null;
    if (typeof pic?.src !== 'string') return null;
    return { picture: { src: pic.src, widthPt, heightPt, scale: 100, washout: shapeProp(inst, 'pictureBrightness') != null, ...(typeof pic.original === 'string' ? { original: pic.original } : {}) } };
  }

  /** The document's paper and margins in twips: Letter, 1 inch, 1.25 inch at the sides where it says none. */
  docPage(): Record<string, number> {
    const pg = this.page;
    return { ...pg, paperw: pg.paperw > 0 ? pg.paperw : 12240, paperh: pg.paperh > 0 ? pg.paperh : 15840,
      margt: pg.margt ?? 1440, margb: pg.margb ?? 1440, margl: pg.margl ?? 1800, margr: pg.margr ?? 1800 };
  }

  /** A section's page border. */
  borderOf(s: RtfSection) {
    const sides = s.border.map((b): PageBorderSide | null => (b?.line && b.w ? { widthPt: (b.line === 'double' ? 3 * b.w : b.w) / 20, color: this.colors[b.cf] ?? '#000000', line: b.line } : null));
    if (!sides.some(Boolean)) return null;
    const pages = s.borderOpt & 7;
    return readBorder({ sides, paddings: s.border.map((b) => cm(b?.sp ?? 0)), ...(s.borderOpt & 32 ? { from: 'page' } : {}), ...(pages === 1 ? { pages: 'first' } : pages === 2 ? { pages: 'rest' } : {}),
      ...(s.around.header ? {} : { skipHeader: true }), ...(s.around.footer ? {} : { skipFooter: true }) });
  }

  // A shape: a text box where it holds text, else its result's picture or text.
  private drawing(): void {
    const g = this.g;
    const outer = this.stack[this.stack.length - 1];
    if (g.dest !== 'body' && !this.group) { this.skip(); return; }
    if (this.shapeDepth >= MAX_SHAPE_DEPTH) { this.warnings.add(en.importWarn.drawingsRemoved); this.skip(); return; }
    const close = groupEnd(this.src, this.src.lastIndexOf('{', this.pos - 1));
    const inst = this.src.slice(this.pos, close);
    const mark = Object.values(this.sect.zones).includes(g.sink) ? this.watermark(inst) : null;
    if (mark) { g.sink.mark ??= mark; this.skip(); return; }
    const next = /^\s*\{\s*\\shprslt(?![a-z])/.exec(this.src.slice(close, close + 32));
    const at = next ? close + next[0].indexOf('{') : -1;
    const end = next ? groupEnd(this.src, at) : close;
    const rslt = next ? this.src.slice(at, end) : '';
    const pict = /\\pict\b/.test(rslt);
    const words = !!rslt.replace(/\{\\\*\\do\b.*$/s, '').replace(/\\(?!u-?\d)(?:[a-z]+-?\d* ?|\*)|[{}\s]/gi, '');
    const inner = inst.search(/\{\s*\\shp(?![a-z])/), text = inst.search(/\{\s*\\shptxt(?![a-z])/);
    const art = shapeText(inst, 'gtextUNICODE');
    if (inner >= 0 && (text < 0 || inner < text)) {
      // A group: the result's picture shows it whole, else the boxes in it stand for themselves.
      if (!pict && text >= 0) {
        if (at >= 0) this.readResults.add(at);
        const head = inst.slice(0, inner), was = this.group, r = this.shapeRect(head);
        const n = (k: string) => shapeProp(head, k) ?? 0;
        const w = n('groupRight') - n('groupLeft'), h = n('groupBottom') - n('groupTop');
        const kx = w > 0 ? r.w / w : 1, ky = h > 0 ? r.h / h : 1;
        this.group = { inst: was?.inst ?? head, x: r.x - n('groupLeft') * kx, y: r.y - n('groupTop') * ky, kx, ky };
        g.dest = 'skip';
        this.shapeDepth++;
        g.close = () => { this.group = was; this.shapeDepth--; };
        return;
      }
    } else if (text >= 0) {
      if (at >= 0) this.readResults.add(at);
      this.shape = inst.slice(0, text) + inst.slice(groupEnd(inst, text));
      g.dest = 'skip';
      this.shapeDepth++;
      g.close = () => { this.shape = null; this.shapeDepth--; };
      return;
    } else if (art && !/PowerPlusWaterMark/.test(inst) && !pict && (!words || shapeProp(inst, 'fGtext'))) {
      if (at >= 0) this.readResults.add(at);
      this.skip();
      this.artBox(outer, inst, art);
      return;
    } else if (words && this.ownBox(end)) {
      // This export's drawn shape, its text in a plain box of its own after it.
      this.readResults.add(at);
      this.shapeOutline = inst;
      this.skip();
      return;
    } else if (!pict && !words && !art && this.drawsAlone(inst)) {
      if (at >= 0) this.readResults.add(at);
      this.skip();
      this.placeBox(outer, this.boxAttrs(inst), [{ node: { type: 'paragraph' } }]);
      return;
    }
    if (!pict && !words && !/\\dptxbxtext(?![a-z])/.test(rslt)) this.warnings.add(en.importWarn.drawingsRemoved);
    else if (pict) this.shapeWrap = { ...shapeWrap(inst, this.sect.page.margl ?? this.page.margl ?? 1800), ...this.turnOf(inst) };
    this.skip();
  }

  // A shape without text that shows a fill or a line.
  private drawsAlone(inst: string): boolean {
    const kind = kindOfShapeType(shapeProp(inst, 'shapeType') ?? 0);
    return !!kind && !isLineKind(kind) && (shapeProp(inst, 'fFilled') !== 0 || shapeProp(inst, 'fLine') !== 0);
  }

  // Whether a text box without fill, line and result follows, as `shapeParts` writes one.
  private ownBox(end: number): boolean {
    const next = /^\s*\}\s*(?=\{\\shp\{\\\*\\shpinst)/.exec(this.src.slice(end, end + 64));
    if (!next) return false;
    const from = end + next[0].length, shp = this.src.slice(from, groupEnd(this.src, from));
    return /\\shptxt(?![a-z])/.test(shp) && /\{\\shprslt \}\}$/.test(shp) && shapeProp(shp, 'shapeType') === 202 && shapeProp(shp, 'fFilled') === 0 && shapeProp(shp, 'fLine') === 0;
  }

  // The words of the shape whose text comes next, those of the drawn shape it is laid over,
  // and a Word 6 drawing's per box.
  private shape: string | null = null;
  private shapeOutline: string | null = null;
  private oldBoxes: string[] = [];
  private shapeDepth = 0;

  private shapeRect(inst: string): Rect {
    const rel = this.group ? ['relLeft', 'relTop', 'relRight', 'relBottom'].map((n) => shapeProp(inst, n)) : [];
    const [l, t, r, b] = rel.every((v) => v != null) && rel.length ? rel as number[] : ['shpleft', 'shptop', 'shpright', 'shpbottom'].map((w) => shapeWord(inst, w) ?? 0);
    const { x, y, kx, ky } = this.group ?? { x: 0, y: 0, kx: 1, ky: 1 };
    return { x: x + l * kx, y: y + t * ky, w: (r - l) * kx, h: (b - t) * ky };
  }

  // A shape's frame, look and place, from the properties whose effect is a box's attribute.
  private boxAttrs(words: string): Record<string, unknown> {
    const inst = this.shapeOutline ?? words;
    this.shapeOutline = null;
    const prop = (n: string) => shapeProp(inst, n);
    const color = (n: string, d: string) => {
      const v = prop(n);
      return v == null ? d : `#${[v, v >> 8, v >> 16].map((c) => (c & 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
    };
    const emu = (n: string, d: number) => Math.min(20, Math.max(0, Math.round((prop(n) ?? d) / 3600) / 100));
    const { x, y, w, h } = this.shapeRect(inst);
    const type = prop('shapeType') ?? 202, kind = kindOfShapeType(type);
    const known = !!kind && !isLineKind(kind);
    if (!known) this.warnings.add(en.importWarn.drawingsRemoved);
    const attrs: Record<string, unknown> = { ...shapeWrap(this.group?.inst ?? inst, this.sect.page.margl ?? this.page.margl ?? 1800), ...sizeOf(w, h), shapeKind: known ? kind : 'textbox' };
    if (prop('fPseudoInline')) Object.assign(attrs, { wrap: 'inline', wrapOffset: null, wrapOffsetY: null });
    attrs.fillColor = prop('fFilled') === 0 || (!known && prop('fFilled') == null) ? null : color('fillColor', '#FFFFFF');
    attrs.strokeColor = prop('fLine') === 0 ? null : color('lineColor', '#000000');
    if (attrs.strokeColor) attrs.strokeWidthPt = Math.min(100, Math.max(0, Math.round((prop('lineWidth') ?? 9525) / 127) / 100));
    const dash = LINE_DASH[prop('lineDashing') ?? 0];
    if (dash) attrs.strokeDash = dash;
    const opacity = prop('fillOpacity');
    if (opacity != null && opacity >= 0 && opacity < 65536) attrs.fillOpacity = Math.round((opacity / 65536) * 100) / 100;
    const inset = (n: string, d: number) => Math.round(insideStroke(attrs, emu(n, d)) * 100) / 100;
    attrs.paddingCm = inset('dxTextLeft', 91440);
    const top = inset('dyTextTop', 45720), bottom = inset('dyTextBottom', 45720);
    if (top !== attrs.paddingCm) attrs.paddingTopCm = top;
    if (bottom !== attrs.paddingCm) attrs.paddingBottomCm = bottom;
    const anchor = prop('anchorText') ?? 0, flow = prop('txflTextFlow') ?? 0;
    if (anchor % 3) attrs.textVAlign = anchor % 3 === 1 ? 'middle' : 'bottom';
    if (flow) attrs.textVertical = flow === 2 ? 'up' : true;
    const turn = Math.round((prop('rotation') ?? 0) / 65536) % 360;
    if (turn) attrs.rotation = turn;
    if (prop('fFlipH')) attrs.flipH = true;
    if (prop('fFlipV')) attrs.flipV = true;
    Object.assign(attrs, shadowOf(inst));
    const alt = this.plainText(shapeText(inst, 'wzDescription') ?? '').trim();
    if (alt) attrs.alt = alt;
    const gap = wrapGapAttr({ top: emu('dyWrapDistTop', 0), right: emu('dxWrapDistRight', 114300), bottom: emu('dyWrapDistBottom', 0), left: emu('dxWrapDistLeft', 114300) });
    if (gap && attrs.wrap !== 'inline') attrs.wrapDist = gap;
    if (this.group && attrs.wrapOffset != null) {
      attrs.wrapOffset = (attrs.wrapOffset as number) + cm(x - (shapeWord(this.group.inst, 'shpleft') ?? 0));
      attrs.wrapOffsetY = ((attrs.wrapOffsetY as number) ?? 0) + cm(y - (shapeWord(this.group.inst, 'shptop') ?? 0));
    }
    return attrs;
  }

  // The same of a Word 6 drawing, whose words stand behind its text.
  private oldBoxAttrs(inst: string): Record<string, unknown> {
    const n = (w: string) => shapeWord(inst, w) ?? 0;
    const pad = Math.max(0, cm(n('dptxbxmar'))), color = (w: string) => `#${['r', 'g', 'b'].map((c) => Math.min(255, Math.max(0, n(w + c))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
    return {
      wrap: 'through', inFront: true, wrapOffset: cm(n('dpx')), wrapOffsetY: cm(n('dpy')), ...sizeOf(n('dpxsize'), n('dpysize')),
      fillColor: n('dpfillpat') ? color('dpfillbgc') : null, strokeColor: /\\dplinehollow/.test(inst) ? null : color('dplineco'),
      strokeWidthPt: Math.min(100, Math.max(0, pt(n('dplinew') || 15))), paddingCm: pad,
    };
  }

  // The box being read takes its text until its group closes, then stands where the drawing does.
  private openBox(attrs: Record<string, unknown>): void {
    const outer = this.stack[this.stack.length - 1];
    const sink = new Sink();
    sink.box = true;
    sink.note = outer.sink.note;
    const chars = { ...this.g.chars };
    this.openSink(sink, () => this.placeBox(outer, attrs, sink.entries));
    // Its text goes on in the characters around the shape, its paragraph starts anew.
    this.g.chars = chars;
  }

  private placeBox(outer: Group, attrs: Record<string, unknown>, entries: Entry[]): void {
    if (outer.sink.box) {
      this.warnings.add(en.importWarn.textBoxFlattened);
      if (outer.sink.inline.length) this.endParaIn(outer.sink, outer.para);
      outer.sink.entries.push(...entries);
      return;
    }
    const content = groupLists(entries, this.listEnds);
    const was = this.g;
    this.g = { ...outer, dest: 'body' };
    this.inline({ type: 'textBox', attrs, content: content.length ? content : [{ type: 'paragraph' }] });
    this.g = was;
  }

  // Text a shape states as a property: WordArt's, and what LibreOffice keeps of a drawn shape's.
  private artBox(outer: Group, inst: string, art: string): void {
    const warp = shapeProp(inst, 'fGtext') ? WARP_TYPES[(shapeProp(inst, 'shapeType') ?? 0) - 136] : undefined;
    const attrs = this.boxAttrs(warp ? inst.replace(/\\sn shapeType\}\s*\{\\sv [^}]*/, '\\sn shapeType}{\\sv 202') : inst);
    const size = (shapeProp(inst, 'gtextSize') ?? 0) / 65536, font = this.plainText(shapeText(inst, 'gtextFont') ?? '').trim();
    const ts: Record<string, unknown> = { ...(font ? { fontFamily: font } : {}), ...(size >= 1 && size <= 1000 ? { fontSize: `${Math.round(size * 10) / 10}pt` } : {}) };
    if (warp) Object.assign(ts, attrs.fillColor ? { color: attrs.fillColor } : {}), Object.assign(attrs, { textWarp: warp, fillColor: null, strokeColor: null });
    this.settleDefaults();
    const base = this.sheet.paragraph[DEFAULT_STYLE].text;
    if (sameFont(font, base.fontFamily)) delete ts.fontFamily;
    if (ts.fontSize === `${base.fontSizePt ?? 12}pt`) delete ts.fontSize;
    const marks: Json[] = [
      ...(shapeProp(inst, 'gtextFBold') ? [{ type: 'bold' }] : []), ...(shapeProp(inst, 'gtextFItalic') ? [{ type: 'italic' }] : []),
      ...(Object.keys(ts).length ? [{ type: 'textStyle', attrs: ts }] : []),
    ];
    const lines = art.split(/\\par(?![a-z]) ?|\\line(?![a-z]) ?/).map((l) => this.plainText(l));
    this.placeBox(outer, attrs, lines.map((text) => ({ node: { type: 'paragraph', ...(text ? { content: [{ type: 'text', text, ...(marks.length ? { marks } : {}) }] } : {}) } })));
  }

  // Letters no paragraph follows are a paragraph themselves.
  private loneCap(sink: Sink): void {
    if (!sink.cap) return;
    sink.inline = [...sink.cap.inline, ...sink.inline];
    sink.cap = null;
  }

  private finishSink(sink: Sink): void {
    this.loneCap(sink);
    if (sink.inline.length) this.endParaIn(sink, this.g.para);
    // Paragraphs marked as a cell's (a box's in a cell are) where no cell ever ended.
    if (!sink.cells.length && !sink.rows.length) sink.entries.push(...sink.cell.splice(0));
    this.closeTable(sink);
  }

  private openResult(): void {
    const g = this.g;
    const field = g.field;
    g.dest = 'body';
    if (!field) return;
    const instr = field.instr.trim();
    const kind = /^\S+/.exec(instr)?.[0].toUpperCase();
    if (kind === 'HYPERLINK') {
      const target = /"([^"]*)"/.exec(instr.replace(/\\[lot]\s+"[^"]*"/gi, ''))?.[1] ?? /^HYPERLINK\s+([^\s"\\]\S*)/i.exec(instr)?.[1] ?? '';
      const anchor = /\\l\s+"([^"]*)"/.exec(instr)?.[1];
      const href = (target.replace(/^"|"$/g, '') || '') + (anchor ? `#${anchor}` : '');
      if (href && isAllowedUri(href)) { g.link = href; g.linkTip = /\\o\s+"([^"]*)"/i.exec(instr)?.[1] || null; }
    } else if (/^EQ\s.*\\o\\ad\(\\s\\up/i.test(instr)) {
      // Text with its reading over it: `EQ … \\o\\ad(\\s\\up N(reading),text)`.
      const ruby = /\\s\\up\s*\d+\s*\((.*?)\)\s*[,;](.*)\)\s*$/s.exec(instr);
      if (!ruby?.[2].trim()) return;
      this.inline({ type: 'ruby', attrs: { base: ruby[2].trim(), text: ruby[1].trim() } });
      this.skip();
    } else if (kind === 'SYMBOL') {
      const ref = symbolFieldRef(instr);
      if (!ref) return;
      this.inline({ type: 'text', text: shownSymbol(ref), marks: [{ type: 'symbol', attrs: { ...ref } }] });
      this.skip();
    } else if (kind === 'PAGE' || kind === 'NUMPAGES') {
      const format = pageFieldFormatOf(instr);
      this.inline({ type: kind === 'PAGE' ? 'pageNumber' : 'pageCount', ...(format ? { attrs: { format } } : {}) });
      this.skip();
    } else if (kind === 'STYLEREF' && Object.values(this.sect.zones).includes(g.sink)) {
      // A running head: the level's number, or the digit of a (localized) heading name.
      const level = Number(/^STYLEREF\s+"?[^"\d\\]*(\d)"?(?:\s|$)/i.exec(instr)?.[1] ?? 0);
      if (!level) return;
      const display = styleRefDisplay(instr);
      this.inline({ type: 'chapterField', attrs: { level, text: '', ...(display ? { display } : {}) } });
      this.skip();
    }
  }

  // ---- pictures ------------------------------------------------------------

  private pictHex = '';
  private pictInfo: Record<string, number> = {};
  private pictBinary: string | null = null;
  private pictProps = '';

  private openPict(): void {
    this.g.dest = 'pict';
    this.pictHex = '';
    this.pictBinary = null;
    this.pictProps = '';
    this.pictInfo = { picscalex: 100, picscaley: 100 };
    const info = this.pictInfo;
    this.g.close = () => this.finishPict(info);
  }

  private pictWord(name: string, n: number): void {
    this.pictInfo[name] = n;
  }

  private pict(binary: string): void {
    if (this.g.dest === 'pict') this.pictBinary = binary;
  }

  // A picture's turn, flips, outline and alternative text, in its shape's properties or its own (`\\picprop`).
  private turnOf(props: string): Json['attrs'] {
    const turn = ((Math.round((shapeProp(props, 'rotation') ?? 0) / 65536) % 360) + 360) % 360;
    const alt = this.plainText(shapeText(props, 'wzDescription') ?? '').trim();
    // A picture has an outline only where it says so.
    const c = shapeProp(props, 'lineColor') ?? 0;
    const border = shapeProp(props, 'fLine') ? asPictureBorder({ widthPt: (shapeProp(props, 'lineWidth') ?? 9525) / 12700,
      color: `#${[c, c >> 8, c >> 16].map((v) => (v & 255).toString(16).padStart(2, '0')).join('').toUpperCase()}`, dash: LINE_DASH[shapeProp(props, 'lineDashing') ?? 0] ?? null }) : null;
    return { ...(border ? { border } : {}), ...(turn ? { rotation: turn } : {}), ...(alt ? { alt } : {}),
      ...(shapeProp(props, 'fFlipH') ? { flipH: true } : {}), ...(shapeProp(props, 'fFlipV') ? { flipV: true } : {}), ...levelsOf(props), ...shadowOf(props) };
  }

  private finishPict(info: Record<string, number>): void {
    let bytes: Uint8Array;
    if (this.pictBinary != null) bytes = Uint8Array.from(this.pictBinary, (ch) => ch.charCodeAt(0));
    else {
      const hex = this.pictHex.replace(/[^0-9a-fA-F]/g, '');
      bytes = new Uint8Array(hex.length >> 1);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    this.pictHex = '';
    const goalW = info.picwgoal || (info.picw ? info.picw * 15 : 0);
    const goalH = info.pichgoal || (info.pich ? info.pich * 15 : 0);
    // The goal is the whole picture's size, the crop (a margin where negative) taken off it.
    const cut = (v: number | undefined, whole: number) => Math.round((Math.max(0, v ?? 0) / (whole || 1)) * 1000) / 1000;
    const crop = cropOf({ l: cut(info.piccropl, goalW), t: cut(info.piccropt, goalH), r: cut(info.piccropr, goalW), b: cut(info.piccropb, goalH) });
    const w = goalW ? px((goalW * (1 - (crop ? crop.l + crop.r : 0)) * info.picscalex) / 100) : null;
    const h = goalH ? px((goalH * (1 - (crop ? crop.t + crop.b : 0)) * info.picscaley) / 100) : null;
    const look = { ...(crop ? { crop } : {}), ...this.turnOf(this.pictProps) };
    let src: string | null = null, original: string | null = null;
    if ('pngblip' in info) src = `data:image/png;base64,${bytesToBase64(bytes)}`;
    else if ('jpegblip' in info) src = `data:image/jpeg;base64,${bytesToBase64(bytes)}`;
    else if ('emfblip' in info || 'wmetafile' in info) {
      let svg: string | null = null;
      try { svg = 'emfblip' in info ? emfToSvg(bytes) : wmfToSvg(bytes); } catch { svg = null; }
      // Kept for the save, as from the other formats.
      original = keptPictureOf(bytes, 'emfblip' in info ? 'a.emf' : 'a.wmf', !!svg);
      if (svg) src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }
    if (!src) {
      if (!bytes.length) return;
      this.warnings.add(en.importWarn.imagesPlaceholder);
      src = placeholderImage('', w ?? 96, h ?? 96);
    }
    // Restore the destination the picture sat in, so the node lands in its paragraph.
    const g = this.g;
    const saved = g.dest;
    g.dest = 'body';
    this.inline({ type: 'image', attrs: { src, ...(original ? { original } : {}), ...(w ? { width: w } : {}), ...(h ? { height: h } : {}), ...look, ...this.shapeWrap } });
    this.shapeWrap = null;
    g.dest = saved;
  }

  // ---- content -------------------------------------------------------------

  private addText(t: string): void {
    if (this.g.dest !== 'body' || !t) return;
    this.inline({ type: 'text', text: t });
  }

  private inline(node: Json): void {
    this.settleDefaults();
    const g = this.g;
    if (g.dest === 'pict') return;
    if (g.chars.del && node.type !== 'noteRef') { this.warnings.add(en.importWarn.changesAccepted); return; }
    const marks = this.marks(node.type === 'text' || node.type === 'hardBreak');
    if (marks.length && node.type !== 'noteRef') node.marks = [...marks, ...(node.marks ?? [])];
    const sink = g.sink;
    sink.started = true;
    const last = sink.inline[sink.inline.length - 1];
    if (node.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])) last.text += node.text!;
    else sink.inline.push(node);
  }

  /** A character style's formatting: what differs from plain text. */
  private ownText(c: Chars): TextProps {
    const t: TextProps = {}, font = c.f !== this.deff && this.fonts.get(c.f)?.name;
    if (font) t.fontFamily = font;
    if (c.fs !== 24) t.fontSizePt = c.fs / 2;
    if (c.b) t.bold = true;
    if (c.i) t.italic = true;
    const color = c.ulc ? this.colors[c.ulc] : null;
    if (c.ul) { const line: StyleLine = { ...c.ul, ...(color ? { color } : {}) }; t.underline = Object.keys(line).length ? line : true; }
    if (c.strike) t.strike = c.strike === 2 ? { style: 'double' } : true;
    if (c.vert) t.vertAlign = c.vert === 'super' ? 'superscript' : 'subscript';
    if (c.hl && this.colors[c.hl]) t.highlight = this.colors[c.hl]!;
    if (c.cf && this.colors[c.cf]) t.color = this.colors[c.cf]!;
    if (c.caps) t.caps = c.caps;
    if (c.v) t.hidden = true;
    if (c.outl) t.outline = true;
    if (c.shad) t.shadow = true;
    if (c.relief) t.relief = c.relief;
    if (c.up) t.textPosition = c.up;
    if (c.scale !== 100) t.textScale = c.scale;
    if (c.expnd) t.letterSpacingPt = Math.round(c.expnd * 100) / 100;
    const emphasis = emphasisFromWord(c.em);
    if (emphasis) t.emphasis = emphasis;
    if (c.box?.line) Object.assign(t, this.runBox(c.box));
    return t;
  }

  private runBox(box: Border): Pick<TextProps, 'textBorder' | 'textBorderPadding'> {
    return {
      textBorder: borderValue(((box.w || 10) / 20) * (box.line === 'double' ? 3 : 1), this.colors[box.cf] ?? '#000000', box.line!),
      ...(box.sp ? { textBorderPadding: pt(box.sp) } : {}),
    };
  }

  /** The style a run's `\cs` names: one the editor has, or the author's own where the run shows all
   *  of it (`\cs` alone formats nothing in RTF). Another program's own styles stay a look. */
  private charStyleOf(c: Chars): string | null {
    const style = this.charStyles.get(c.cs);
    if (!style) return null;
    const known = Object.keys(this.sheet.character).find((k) => k.toLowerCase() === style.name.toLowerCase());
    if (known && !this.ownStyles.has(known)) return known;
    if (isProductStyle('character', style.name)) return null;
    const run = this.ownText(c);
    for (const k of Object.keys(style.text) as (keyof TextProps)[]) {
      if (!/^(bold|italic|fontFamily|fontSizePt)$/.test(k) && JSON.stringify(run[k]) !== JSON.stringify(style.text[k])) return null;
    }
    if (known) return known;
    this.ownStyles.add(style.name);
    this.sheet.character[style.name] = { name: style.name, parent: null, next: null, para: {}, text: style.text };
    return style.name;
  }
  private ownStyles = new Set<string>();

  // The run's formatting as marks, measured against what its block's style renders.
  private marks(withChars: boolean): Json[] {
    const g = this.g;
    const c = g.chars;
    const out: Json[] = [];
    const link = g.link;
    // Word draws a link by its text alone: one neither underlined nor in a link's colour looks like
    // the text round it, and one underlined in the text's own colour keeps that line.
    const linkBlue = /^#(0563c1|0000ff)$/i.test(this.colors[c.cf] ?? ''), plainLink = !!link && !linkBlue && (!c.ul || !c.cf);
    if (withChars) {
      const named = this.charStyleOf(c);
      // The run's look beside a style of the file's own, which gives more than the built-in ones.
      const run = named || this.ownParas.has(this.styleOf(g.para).name ?? '') ? this.ownText(c) : null;
      const base: TextProps = { ...this.styleText(g.para), ...(named ? resolveStyle(this.sheet, named, 'character').text : {}) };
      if (named) out.push({ type: 'charStyle', attrs: { name: named } });
      const ts: Record<string, unknown> = {};
      if (c.b && !base.bold) out.push({ type: 'bold' });
      else if (!c.b && base.bold) ts.fontWeight = 'normal';
      if (c.i && !base.italic) out.push({ type: 'italic' });
      else if (!c.i && base.italic) ts.fontStyle = 'normal';
      if (c.ul && (!link || plainLink) && !(run && same(run.underline, base.underline))) {
        const color = c.ulc ? this.colors[c.ulc] : null;
        const attrs = lineMarkAttrs({ ...c.ul, ...(color ? { color } : {}) }, 'underline');
        out.push(attrs ? { type: 'underline', attrs } : { type: 'underline' });
      }
      if (c.strike && !(run && same(run.strike, base.strike))) out.push(c.strike === 2 ? { type: 'strike', attrs: { lineStyle: 'double' } } : { type: 'strike' });
      if (c.vert && !(run && run.vertAlign === base.vertAlign)) out.push({ type: c.vert === 'super' ? 'superscript' : 'subscript' });
      const hl = c.hl ? this.colors[c.hl] : null;
      if (hl && !(run && hl === base.highlight)) out.push({ type: 'highlight', attrs: { color: hl } });
      else if (!hl && run && base.highlight) out.push({ type: 'highlight', attrs: { color: 'transparent' } });
      const font = this.fonts.get(c.f)?.name;
      if (font && !sameFont(font, base.fontFamily)) ts.fontFamily = font;
      const size = c.fs / 2;
      if (Math.abs(size - (g.sink.note && !this.inNamedStyle(g.para) ? 10 : base.fontSizePt ?? 12)) > 0.05) ts.fontSize = `${size}pt`;
      const color = c.cf ? this.colors[c.cf] : null;
      if (color && color !== base.color?.toUpperCase() && !(link && linkBlue)) ts.color = color;
      if (c.caps) ts.caps = c.caps;
      if (c.v) ts.hidden = true;
      if (c.outl) ts.outline = true;
      if (c.shad) ts.shadow = true;
      if (c.relief) ts.relief = c.relief;
      if (c.up) ts.textPosition = c.up;
      if (c.scale !== 100) ts.textScale = c.scale;
      if (c.expnd) ts.letterSpacing = Math.round(c.expnd * 100) / 100;
      const asian = this.fonts.get(c.fa)?.name;
      if (asian && !sameFont(asian, base.fontFamilyAsian ?? this.fonts.get(this.normal().fa)?.name)) ts.fontFamilyAsian = asian;
      const west = c.lang && c.lang !== this.docLang() ? tagOfLcid(c.lang) : null, east = c.langfe && c.langfe !== this.docLangAsian() ? tagOfLcid(c.langfe) : null;
      if (west) ts.lang = west;
      if (east && east !== NO_LANGUAGE) ts.langAsian = east;
      if (c.kern != null && (c.kern > 0 && c.fs >= c.kern) !== !!base.kerning) ts.kerning = !base.kerning;
      const emphasis = emphasisFromWord(c.em);
      if (emphasis) ts.emphasis = emphasis;
      if (COMBINE[c.twoin]) ts.textCombine = COMBINE[c.twoin];
      if (c.vert90 >= 0) Object.assign(ts, { textRotation: 90, textRotationFit: c.vert90 > 0 });
      if (c.anim > 0 && c.anim < TEXT_ANIMATIONS.length) ts.textAnimation = TEXT_ANIMATIONS[c.anim - 1];
      if (c.fit > 0) ts.fitTextWidth = c.fit / 20;
      if (c.box?.line) {
        Object.assign(ts, this.runBox(c.box));
      }
      if (run) {
        if (ts.letterSpacing === base.letterSpacingPt) delete ts.letterSpacing;
        else if (base.letterSpacingPt && !c.expnd) ts.letterSpacing = 0;
        if (base.underline && !c.ul && !link) ts.noUnderline = true;
        if (base.strike && !c.strike) ts.noStrike = true;
        if (base.vertAlign && !c.vert) ts.textPosition ??= 0;
        if (base.lang && !ts.lang && c.lang) ts.lang = tagOfLcid(c.lang);
        for (const k of LOOK_KEYS) {
          if (ts[k] === undefined) { if (base[k] && PLAIN_LOOK[k as keyof TextProps] !== undefined && (k !== 'color' || !color)) ts[k] = PLAIN_LOOK[k as keyof TextProps]; }
          else if (ts[k] === base[k]) delete ts[k];
        }
      }
      if (Object.keys(ts).length) out.push({ type: 'textStyle', attrs: ts });
    }
    if (link) out.push({ type: 'link', attrs: { href: link, ...(g.linkTip ? { title: g.linkTip } : {}), ...(plainLink ? { plain: true } : {}) } });
    for (const name of this.openBookmarks) out.push({ type: 'bookmark', attrs: { name } });
    return out;
  }

  // The default style's characters, and the languages it (else the document) states.
  private normal = (): Chars => this.styles.get(0)?.chars ?? plainChars(this.deff);
  docLang = (): number => this.normal().lang || this.deflang;
  docLangAsian = (): number => this.normal().langfe || this.deflangfe;

  // The style a paragraph maps to: a heading level, one of the sheet's names, or none.
  private styleOf(p: Para): { level: number; name: string | null } {
    const style = this.styles.get(p.s);
    if (!style) return { level: 0, name: null };
    const level = this.headingLevel(p.s);
    if (level) return { level, name: /^heading\s*\d+$/i.test(style.name) ? null : this.ownParaStyle(p.s) };
    const lower = style.name.toLowerCase();
    if (lower === 'normal' || lower === DEFAULT_STYLE.toLowerCase()) return { level: 0, name: null };
    const match = Object.keys(this.sheet.paragraph).find((k) => k.toLowerCase() === lower && k !== 'Heading');
    const name = !match || this.ownParas.has(match) ? this.ownParaStyle(p.s) : match;
    // In a list the list places the text, so a style that indents is taken apart there.
    return { level: 0, name: name && (p.ls || p.pn) && resolveStyle(this.sheet, name).para.indent ? null : name };
  }

  // A heading style by name, by its outline level, or by the style it is based on.
  private headingLevel(id: number, depth = 0): number {
    const style = this.styles.get(id);
    if (!style || depth > 9) return 0;
    const named = /^heading\s*(\d+)$/i.exec(style.name);
    const level = named ? +named[1] : style.para.ol >= 0 && style.para.ol < 9 ? style.para.ol + 1 : 0;
    if (level) return level <= MAX_HEADING_LEVEL ? level : 0;
    return style.basedOn != null && style.basedOn !== id ? this.headingLevel(style.basedOn, depth + 1) : 0;
  }

  private ownParas = new Set<string>();

  /** The author's own paragraph style of this number, put into the style sheet when first used;
   *  null for one the word processors ship, whose formatting stays on the paragraphs. */
  private ownParaStyle(id: number): string | null {
    const style = this.styles.get(id)!, lower = style.name.toLowerCase();
    const known = [...this.ownParas].find((k) => k.toLowerCase() === lower);
    if (known) return known;
    if (isProductStyle('paragraph', style.name)) return null;
    this.settleDefaults();
    this.ownParas.add(style.name);
    const level = this.headingLevel(id), parent = this.sheetStyle(style.basedOn, id) ?? (level ? `Heading ${level}` : DEFAULT_STYLE);
    const above = resolveStyle(this.sheet, parent), { para: p, chars: c } = style;
    const para: ParaProps = this.boxLook(p);
    if (p.align) para.textAlign = p.align as ParaProps['textAlign'];
    Object.assign(para, { spaceBefore: pt(p.sb), spaceAfter: pt(p.sa), indent: cm(p.li), indentFirst: cm(p.fi), indentRight: cm(p.ri), pageBreakBefore: p.pagebb });
    if (p.keepn || level) para.keepNext = p.keepn;
    const text = this.ownText(c), font = this.fonts.get(c.f)?.name, asian = this.fonts.get(c.fa)?.name;
    text.fontFamily = font && !sameFont(font, above.text.fontFamily) ? font : above.text.fontFamily;
    text.fontSizePt = c.fs / 2;
    if (asian && !sameFont(asian, this.fonts.get(this.normal().fa)?.name)) text.fontFamilyAsian = asian;
    if (c.kern != null) text.kerning = c.kern > 0 && c.fs >= c.kern;
    const lang = c.lang && c.lang !== this.docLang() ? tagOfLcid(c.lang) : null;
    if (lang) text.lang = lang;
    const own = styleDelta({ para: settled(para, above.para, { ...PLAIN_PARA, ...PLAIN_PLACE }), text: settled(text, above.text, PLAIN_TEXT) }, above);
    // Nothing to take back above it: a plain value there says no more than silence.
    for (const [k, v] of Object.entries(own.para)) if (above.para[k as keyof ParaProps] === undefined && (v === 0 || v === false && k !== 'keepNext')) delete own.para[k as keyof ParaProps];
    if (own.text.kerning === false && !above.text.kerning) delete own.text.kerning;
    this.sheet.paragraph[style.name] = { name: style.name, parent, next: null, ...(level ? { outlineLevel: level } : {}), ...own };
    if (style.next !== id) this.sheet.paragraph[style.name].next = this.sheetStyle(style.next) ?? (style.next == null ? null : DEFAULT_STYLE);
    return style.name;
  }

  /** What the style sheet calls the file's style of this number, or the next one it is based on. */
  private sheetStyle(id: number | null, child = -1, depth = 0): string | null {
    const style = id == null || id === child || depth > 9 ? undefined : this.styles.get(id);
    if (!style) return null;
    const { level, name } = this.styleOf({ ...plainPara(), s: id! });
    if (name) return name;
    if (level) return `Heading ${level}`;
    return this.sheetStyle(style.basedOn, id!, depth + 1) ?? DEFAULT_STYLE;
  }

  private inNamedStyle(p: Para): boolean {
    const { level, name } = this.styleOf(p);
    return level > 0 || name != null;
  }

  private styleText(p: Para): TextProps {
    const { level, name } = this.styleOf(p);
    return resolveStyle(this.sheet, name ?? (level ? `Heading ${level}` : null)).text;
  }

  private pageBreak(): void {
    const sink = this.g.sink;
    if (sink.inline.length) this.endPara(false);
    sink.breakNext = true;
  }

  private endPara(sect: boolean): void {
    if (sect && !this.g.sink.inline.length && this.g.sink === this.body) return;
    this.endParaIn(this.g.sink, this.g.para);
  }

  // The file's default font and size are the Standard style's, once its tables are read.
  private settleDefaults(): void {
    if (this.defaultsSet) return;
    this.defaultsSet = true;
    const chars = this.styles.get(0)?.chars ?? plainChars(this.deff);
    const text = this.sheet.paragraph[DEFAULT_STYLE].text;
    const font = this.fonts.get(chars.f)?.name;
    if (font && !sameFont(font, text.fontFamily)) text.fontFamily = font;
    if (chars.fs / 2 !== (text.fontSizePt ?? 12)) text.fontSizePt = chars.fs / 2;
  }

  // Line height, flow, fill, rules and tabs, the rules the style above draws left out.
  private boxLook(p: Para, base: ParaProps = {}): ParaProps {
    const look: ParaProps = {};
    if (p.sl) {
      if (p.slmult) { const f = Math.round((Math.abs(p.sl) / 240) * 100) / 100; if (f !== 1) look.lineHeight = String(f); }
      else look.lineHeight = p.sl > 0 ? atLeastValue(pt(p.sl)) : `${pt(-p.sl)}pt`;
    }
    if (p.keep) look.keepLines = true;
    if (p.widow === false) look.widowControl = false;
    if (p.context) look.contextualSpacing = true;
    const bg = p.cbpat ? this.colors[p.cbpat] : null;
    if (bg) look.backgroundColor = bg;
    // A double line's width is each line's, a third of the whole the editor counts.
    for (const [side, b] of Object.entries(p.bd) as [BorderSide, Border][]) {
      const v = b.line && b.w > 0 ? borderValue((b.w / 20) * (b.line === 'double' ? 3 : 1), this.colors[b.cf] ?? '#000000', b.line) : null;
      if (v && v !== base[side]) look[side] = v;
    }
    const pad = packPads(Object.fromEntries(Object.entries(p.bd).filter(([side]) => look[side as BorderSide]).map(([side, b]) => [side, pt(b.sp ?? 0)])));
    if (pad) look.borderPadding = pad;
    // A single rule that is the between line too stands at every paragraph of a group; with
    // both rules the paragraphs keep them, which is how the export writes whole boxes.
    const rules = [p.bd.borderTop, p.bd.borderBottom].filter((b) => b?.line && b.w > 0);
    if (p.between?.line && rules.length && (rules.length > 1 || (['line', 'w', 'cf'] as const).every((k) => rules[0]![k] === p.between![k]))) look.borderJoin = false;
    const tabs = formatTabStops(p.tabs);
    if (tabs) look.tabStops = tabs;
    return look;
  }

  private unhyphenated: Record<string, unknown>[] = [];
  private someHyphenate = false;
  /** Where the default style hyphenates nothing and no paragraph asks for it, the document does not. */
  settleHyphenation(): void {
    if (this.styles.get(0)?.para.hyph !== false || this.someHyphenate) return;
    this.hyphenate = false;
    for (const attrs of this.unhyphenated) delete attrs.noHyphenation;
  }

  private endParaIn(sink: Sink, p: Para): void {
    this.settleDefaults();
    const inline = sink.inline;
    sink.inline = [];
    sink.started = true;
    // A drop cap's letters stand in a framed paragraph before the one they belong to.
    const text = inline.map((x) => x.text ?? '').join('');
    if (p.frame?.dropCap && Number(p.frame.lines) > 1 && text.trim() && inline.every((x) => x.type === 'text')) {
      for (const x of inline) x.marks = x.marks?.flatMap((m) => {
        if (m.type !== 'textStyle') return [m];
        const { fontSize: _s, textPosition: _p, ...attrs } = m.attrs ?? {};
        return Object.keys(attrs).length ? [{ ...m, attrs }] : [];
      });
      sink.cap = { lines: Number(p.frame.lines), distance: cm(Number(p.frame.hSpace) || 0), inline };
      sink.breakNext ||= p.pagebb;
      return;
    }
    const cap = sink.cap;
    sink.cap = null;
    if (cap) inline.unshift(...cap.inline);
    const { level, name } = this.styleOf(p);
    const inCell = p.intbl;
    // A numbered heading's list is the document's chapter numbering, unless it is a plain one.
    const heading = level > 0;
    const numbered = this.listOf(p);
    const list = heading && numbered && !this.isPlainList(numbered) ? undefined : numbered;
    const resolved = resolveStyle(this.sheet, name ?? (heading ? `Heading ${level}` : null));
    const base = resolved.para;
    const attrs: Record<string, unknown> = {};
    if (heading) attrs.level = level;
    const counted = heading && !list ? { attrs, level, list: numbered ?? null, inItem: false } : null;
    if (counted) this.headings.push(counted);
    else if (heading && p.numLevel != null) attrs.numLevel = p.numLevel;
    if (name) attrs.styleName = name;
    // The sides are absolute; the one the text starts at is no formatting.
    const start = p.rtl ? 'right' : 'left';
    if ((p.align ?? start) !== (base.textAlign ?? start)) attrs.textAlign = p.align ?? start;
    // A note keeps where its list put the paragraph; elsewhere the list says so (also in `join`).
    if (!numbered || sink.note) {
      if (cm(p.li) !== (base.indent ?? 0)) attrs.indent = cm(p.li);
      if (cm(p.fi) !== (base.indentFirst ?? 0)) attrs.indentFirst = cm(p.fi);
    }
    if (cm(p.ri) !== (base.indentRight ?? 0)) attrs.indentRight = cm(p.ri);
    if (pt(p.sb) !== (base.spaceBefore ?? 0)) attrs.spaceBefore = pt(p.sb);
    if (pt(p.sa) !== (base.spaceAfter ?? 0)) attrs.spaceAfter = pt(p.sa);
    const own = this.ownParas.has(name ?? ''), breaks = own && base.pageBreakBefore === true;
    if ((p.pagebb && !breaks) || sink.breakNext) attrs.breakBefore = 'page';
    else if (breaks && !p.pagebb) attrs.breakBefore = 'none';
    sink.breakNext = false;
    if (p.keepn !== (own ? base.keepNext ?? heading : heading)) attrs.keepNext = p.keepn;
    if (p.hyph === false) { attrs.noHyphenation = true; this.unhyphenated.push(attrs); }
    else if (p.hyph) this.someHyphenate = true;
    if (p.rtl !== this.rtl) attrs.dir = p.rtl ? 'rtl' : 'ltr';
    if (p.offGrid) attrs.snapToGrid = false;
    const dropCap = cap && normalizeDropCap({ lines: cap.lines, distance: cap.distance, length: letters(cap.inline.map((x) => x.text).join('')).length });
    if (dropCap) attrs.dropCap = dropCap;
    const frame = normalizeFramePr(p.frame);
    if (frame && !dropCap) attrs.framePr = frame;
    if (own) {
      const all = settled(this.boxLook(p), base, PLAIN_PARA);
      for (const k of Object.keys(all) as (keyof ParaProps)[]) if (all[k] !== base[k]) attrs[k] = all[k];
    } else Object.assign(attrs, this.boxLook(p, base));
    const node: Json = { type: heading ? 'heading' : 'paragraph', ...(Object.keys(attrs).length ? { attrs } : {}), ...(inline.length ? { content: inline } : {}) };
    // The paragraph's own indents go over its level's.
    const entry: Entry = list ? { node, list: p.li || p.fi ? { ...list, li: p.li, fi: p.fi } : list } : { node };
    const { item } = p;
    if (item && !numbered) entry.further = { level: item.level, join: () => {
      if (p.li === item.li && !sink.note) delete attrs.indent;
      if (!counted) return;
      counted.inItem = true;
      if (p.numLevel != null) attrs.numLevel = p.numLevel;
    } };
    if (inCell) sink.cell.push(entry);
    else {
      this.closeTable(sink);
      sink.entries.push(entry);
    }
  }

  // The lists the heading styles count in.
  private styleLists: Set<number | undefined> | null = null;

  /** Whether a heading in `list` is an item of it, as in DOCX (`paragraphNum`): one of bullets
   *  or a hybrid one, which no heading style counts in. */
  private isPlainList(list: ListRef): boolean {
    this.styleLists ??= new Set([...this.styles].flatMap(([id, { para }]) => (para.ls && this.headingLevel(id) ? [this.overrides.get(para.ls)?.list] : [])));
    if (list.base == null) return list.bullet;
    if (this.styleLists.has(list.base)) return false;
    // Files this editor wrote with the chapters' lists hybrid too (template and list id alike) leave numbers open.
    const open = [...this.styleLists].some((id) => id != null && this.hybridLists.get(id) === id);
    return (this.hybridLists.has(list.base) && !open) || (list.bullet && !!list.atLevel?.(0)?.bullet);
  }

  outline: OutlineNumbering = [];
  // The list level each chapter level is, and the headings read with the one they stand in.
  private outlineLists: ListRef[] = [];
  private headings: { attrs: Record<string, unknown>; level: number; list: ListRef | null; inItem: boolean }[] = [];

  /** Reads the chapter numbering off the headings: each level's is one of the list above it,
   *  else the list level most of its headings stand in, else one that others count on. */
  readChapters(): void {
    this.headings = this.headings.filter((h) => !h.inItem);
    const id = (l: ListRef) => `${l.key}:${l.level}`;
    const listed = this.headings.flatMap(({ level, list }) => (list ? [{ level, list }] : []));
    const picked: (ListRef | undefined)[] = [];
    // The list most headings stand in at their own depth: where some of a level have no number,
    // or stand elsewhere in that list, another list's or level's says nothing about the level.
    const inPlace = new Map<string, number>();
    for (const { level, list } of listed) if (list.level === level - 1) inPlace.set(list.key, (inPlace.get(list.key) ?? 0) + 1);
    const main = [...inPlace].sort((a, b) => b[1] - a[1])[0]?.[0];
    let passed = false;
    for (let i = 0; i < 9; i++) {
      const tally = new Map<string, { list: ListRef; n: number }>();
      for (const { level, list } of listed) if (level === i + 1) tally.set(id(list), { list, n: (tally.get(id(list))?.n ?? 0) + 1 });
      const by = [...tally.values()].sort((a, b) => b.n - a.n), above = picked.findLast((p) => p);
      const plain = this.headings.some((h) => h.level === i + 1 && !h.list), key: string | undefined = above?.key ?? (plain || passed ? main : undefined);
      const list: ListRef | undefined = (by.find((t) => t.list.key === key) ?? by[0])?.list;
      const stray: boolean = !!list && (list.key === main ? list.level !== i : plain && !above);
      passed ||= stray;
      picked.push(stray ? undefined : list);
    }
    for (const { list } of listed) {
      if (!picked[list.level] && !picked.some((p) => p && id(p) === id(list)) && picked.some((p) => p?.key === list.key)) picked[list.level] = list;
    }
    // A level no heading stands on still shows in the labels of the deeper ones that name it.
    for (let i = 0; i < 9; i++) {
      const below = picked[i] ? null : picked.find((p, k) => p?.level === k && k > i && chainLevels(p.shown ?? '').includes(i + 1))?.atLevel?.(i);
      if (below && !below.bullet && below.fixed == null) picked[i] = below;
    }
    picked.forEach((l, i) => { if (l) this.chapterLevel(i + 1, l); });
    // The lists headings count in apart from the chapters', behind those levels.
    const keys = new Set(picked.map((p) => p?.key));
    for (const { list } of listed) {
      if (keys.has(list.key) || keys.size > MAX_FURTHER_LISTS) continue;
      const base = Math.max(MAX_OUTLINE_LEVELS, listBase(this.outlineLists.length) + MAX_OUTLINE_LEVELS);
      keys.add(list.key);
      for (let l = 0; l < 9; l++) { const at = list.atLevel?.(l); if (at) this.chapterLevel(base + l + 1, at); }
    }
  }

  /** Notes the headings without a number and those counting on another level. */
  countHeadings(outline: OutlineNumbering | null | undefined): void {
    numLevelsFor(outline, this.headings.map(({ level, list }) => {
      const at = (l: ListRef | undefined) => !!l && !!list && l.key === list.key && l.level === list.level;
      return { level, counts: !list ? 0 : at(this.outlineLists[level - 1]) ? level : this.outlineLists.findIndex(at) + 1 || level };
    })).forEach((counts, i) => { if (counts != null) this.headings[i].attrs.numLevel = counts; });
  }

  private chapterLevel(level: number, l: ListRef): void {
    this.outlineLists[level - 1] = l;
    for (let k = 0; k < level - 1; k++) this.outline[k] ??= { ...DEFAULT_OUTLINE_LEVEL };
    const indentCm = cm(l.li ?? 0), firstCm = cm(l.fi ?? 0);
    this.outline[level - 1] = l.bullet ? { ...DEFAULT_OUTLINE_LEVEL } : {
      format: knownNumFormat(l.fmt) ?? '1', prefix: l.fixed ?? l.prefix, suffix: (l.fixed != null ? '' : l.suffix) + (l.follow === 1 ? ' ' : ''),
      ...(l.fixed != null ? { displayLevels: 0 } : chainLook(l.shown ?? null, level - listBase(level), this.outline.slice(listBase(level)))), start: l.start,
      ...(indentCm ? { indentCm } : {}), ...(firstCm ? { firstIndentCm: firstCm } : {}),
      ...(l.follow ? {} : { tabCm: indentCm }),
    };
  }

  // One level of a \listtable list; `atLevel` gives the levels a run of items skips.
  private markerOf(look: LevelLook | undefined): Partial<MarkerFormat> | null {
    if (!look) return null;
    const color = look.cf ? this.colors[look.cf] : null, font = this.fonts.get(look.f ?? -1)?.name;
    return markerFormatFromText({ ...(font ? { fontFamily: font } : {}), ...(look.b != null ? { bold: look.b } : {}), ...(look.i ? { italic: true } : {}),
      ...(look.fs ? { fontSizePt: look.fs / 2 } : {}), ...(color ? { color } : {}) });
  }

  private levelRef(key: string, levels: ListLevel[], level: number): ListRef | undefined {
    const def = levels[level];
    if (!def) return undefined;
    const chars = def.text.slice(1, 1 + (def.text[0] ?? 0));
    const isPlaceholder = (c: number) => c < 10;
    const str = (codes: number[]) => codes.map((c) => String.fromCharCode(c)).join('');
    const fixed = fixedLabel({
      numFmt: def.nfc === 23 ? 'bullet' : def.nfc === 255 ? 'none' : 'decimal', bulletFont: this.fonts.get(def.font)?.name,
      lvlText: chars.map((c) => (isPlaceholder(c) ? `%${c + 1}` : String.fromCharCode(c))).join(''),
    });
    const bullet = fixed == null && (def.nfc === 23 || def.nfc === 255 || !chars.some(isPlaceholder));
    const first = chars.findIndex(isPlaceholder);
    let lastIdx = -1;
    chars.forEach((c, k) => { if (isPlaceholder(c)) lastIdx = k; });
    const fontName = this.fonts.get(def.font)?.name;
    const ch = bullet && chars.length ? bulletCharFromDocx(String.fromCharCode(chars[0] === 0 ? 0x2022 : chars[0]), fontName) : null;
    return {
      key, level, bullet, fmt: NFC_FORMAT[def.nfc] ?? '1', start: def.start,
      prefix: first > 0 ? str(chars.slice(0, first)) : '', suffix: lastIdx >= 0 ? str(chars.slice(lastIdx + 1)) : '.', char: ch,
      fixed, legal: def.legal, shown: chainOfFormat(chars.map((c) => (isPlaceholder(c) ? `%${c + 1}%` : String.fromCharCode(c))).join('')) ?? undefined, follow: def.follow, li: def.li, fi: def.fi,
      right: def.right, marker: this.markerOf(def.look),
      atLevel: (l) => this.levelRef(key, levels, l),
    };
  }

  private listOf(p: Para): ListRef | undefined {
    if (p.ls) {
      const over = this.overrides.get(p.ls);
      const levels = this.lists.get(over?.list ?? -1)?.map((l, i) => ({ ...l, ...over!.levels[i] }));
      const ref = levels && this.levelRef(`ls${p.ls}`, levels, Math.min(p.ilvl, levels.length - 1, 8));
      if (ref) return { ...ref, base: over!.list };
    }
    if (p.pn) {
      const pn = p.pn;
      const fontName = this.fonts.get(pn.font)?.name;
      return {
        key: pn.bullet ? 'pnb' : 'pn', level: pn.level, bullet: pn.bullet, fmt: pn.fmt, start: pn.start, prefix: pn.before && !pn.bullet ? pn.before : '',
        suffix: pn.after || '.', char: pn.bullet && pn.before ? bulletCharFromDocx(pn.before, fontName) : null,
      };
    }
    return undefined;
  }

  // ---- tables --------------------------------------------------------------

  private endCell(nested: boolean): void {
    const sink = this.g.sink;
    const p = { ...this.g.para, intbl: true };
    this.endParaIn(sink, p);
    if (nested) return;
    sink.cells.push(sink.cell);
    sink.cell = [];
  }

  private endRow(): void {
    const sink = this.g.sink;
    if (sink.cell.length) { sink.cells.push(sink.cell); sink.cell = []; }
    sink.rows.push({ cells: sink.cells, defs: this.rowDefs, row: this.row });
    sink.cells = [];
  }

  // How far a body table stands in from the text's edges; a cell's padding beyond them is no indent.
  private tableMargins(left: number, right: number): Record<string, number> {
    const { paperw = 12240, margl = 1800, margr = 1800 } = this.page, slack = 150;
    const free = paperw - margl - margr - right;
    return { ...(left > slack ? { marginLeft: cm(left) } : {}), ...(free > slack ? { marginRight: cm(free) } : {}) };
  }

  closeTable(sink: Sink): void {
    if (sink.cell.length) { sink.cells.push(sink.cell); sink.cell = []; }
    if (sink.cells.length) { sink.rows.push({ cells: sink.cells, defs: this.rowDefs, row: { ...this.row, header: false } }); sink.cells = []; }
    if (!sink.rows.length) return;
    const rows = sink.rows;
    sink.rows = [];
    // The grid: every cell edge any row names.
    const edges = new Set<number>();
    for (const r of rows) {
      let x = 0;
      r.cells.forEach((_, k) => { x = r.defs[k]?.right ?? x + 1440; edges.add(x); });
    }
    const grid = [...edges].sort((a, b) => a - b);
    const left = rows[0].row.left;
    const colWidths = grid.map((e, k) => px(e - (k ? grid[k - 1] : left)));
    // A side as the cell or its row states it: none where neither does, nothing for the editor's own grid line.
    const line = (b: Border | undefined): string | undefined => {
      const v = b?.line ? borderValue(((b.w || 10) / 20) * (b.line === 'double' ? 3 : 1), this.colors[b.cf] ?? '#000000', b.line) : 'none';
      return v === borderValue(0.5, '#000000') ? undefined : v;
    };
    const setLine = (attrs: Record<string, unknown>, side: BorderSide, b: Border | undefined) => {
      const v = line(b);
      if (v) attrs[side] = v; else delete attrs[side];
    };
    const tablePad: CellPadding | null = cellPaddingAttr(padSides(rows[0].row.pad, 'trbl'));
    const below = new Map<number, Json>();
    const out: Json[] = [];
    // Leading rows marked \trhdr repeat on every page, their cells header cells.
    const header = rows.findIndex((r) => !r.row.header);
    const headerRows = header < 0 ? rows.length : header;
    for (const [ri, r] of rows.entries()) {
      const cells: Json[] = [];
      let x = 0;
      let col = 0;
      r.cells.forEach((entries, k) => {
        const def = r.defs[k];
        const right = def?.right ?? x + 1440;
        let end = grid.indexOf(right);
        if (end < col) end = col;
        const span = end - col + 1;
        const startCol = col;
        col = end + 1;
        x = right;
        if (def?.hmerge === 'cont' && cells.length) {
          const prev = cells[cells.length - 1];
          prev.attrs!.colspan = (prev.attrs!.colspan as number) + span;
          prev.attrs!.colwidth = [...(prev.attrs!.colwidth as number[]), ...colWidths.slice(startCol, end + 1)];
          return;
        }
        if (def?.vmerge === 'cont' && below.has(startCol)) {
          const origin = below.get(startCol)!;
          origin.attrs!.rowspan = (origin.attrs!.rowspan as number) + 1;
          setLine(origin.attrs!, 'borderBottom', def.bd.borderBottom ?? r.row.bd[ri === rows.length - 1 ? 'b' : 'h']);
          return;
        }
        const attrs: Record<string, unknown> = { colspan: span, rowspan: 1, colwidth: colWidths.slice(startCol, end + 1) };
        const bg = def?.bg ? this.colors[def.bg] : null;
        if (bg) attrs.backgroundColor = bg;
        if (def?.valign) attrs.verticalAlign = def.valign;
        if (def?.flow) attrs.textFlow = def.flow;
        for (const [key, b] of [['diagonalDown', def?.down], ['diagonalUp', def?.up]] as const) if (b?.line) attrs[key] = line(b) ?? borderValue(0.5, '#000000');
        if (def?.noWrap) attrs.noWrap = true;
        if (def?.fit) attrs.fitText = true;
        // Top and left stand in each other's word, as word processors write and read them.
        const inset = def && cellPaddingAttr(padSides(def.pad, 'lrbt'), tablePad ?? undefined);
        if (inset) attrs.cellPadding = inset;
        const { bd } = r.row, own = def?.bd ?? {};
        setLine(attrs, 'borderTop', own.borderTop ?? bd[ri ? 'h' : 't']);
        setLine(attrs, 'borderBottom', own.borderBottom ?? bd[ri === rows.length - 1 ? 'b' : 'h']);
        setLine(attrs, 'borderLeft', own.borderLeft ?? bd[startCol ? 'v' : 'l']);
        setLine(attrs, 'borderRight', own.borderRight ?? bd[end === grid.length - 1 ? 'r' : 'v']);
        const content = groupLists(entries, this.listEnds);
        const cell: Json = { type: ri < headerRows ? 'tableHeader' : 'tableCell', attrs, content: content.length ? content : [{ type: 'paragraph' }] };
        if (def?.vmerge === 'first') below.set(startCol, cell);
        else below.delete(startCol);
        cells.push(cell);
      });
      const attrs = { ...(r.row.height ? { rowHeight: px(Math.abs(r.row.height)) } : {}), ...(r.row.height < 0 ? { fixedHeight: true } : {}), ...(r.row.keep ? { cantSplit: true } : {}) };
      if (cells.length) out.push({ type: 'tableRow', ...(Object.keys(attrs).length ? { attrs } : {}), content: cells });
    }
    const repeat = headerRowAttr(headerRows);
    const { rtl, align } = rows[0].row;
    // A page break at the table's first paragraph is the table's own.
    let first: Json | undefined = out[0]?.content?.[0]?.content?.[0];
    while (first?.type === 'bulletList' || first?.type === 'orderedList' || first?.type === 'listItem') first = first.content?.[0];
    const breaks = first?.attrs?.breakBefore === 'page';
    if (breaks) { const { breakBefore: _, ...rest } = first!.attrs!; first!.attrs = Object.keys(rest).length ? rest : undefined; }
    const attrs = { ...(breaks ? { breakBefore: 'page' } : {}), ...(repeat ? { repeatHeader: repeat } : {}), ...(tablePad ? { cellPadding: tablePad } : {}), ...(rtl !== this.rtl ? { dir: rtl ? 'rtl' : 'ltr' } : {}), ...(align ? { align } : {}), ...(sink === this.body ? this.tableMargins(left, grid[grid.length - 1]) : {}) };
    if (out.length) sink.entries.push({ table: { type: 'table', ...(Object.keys(attrs).length ? { attrs } : {}), content: out } });
  }
}

// Destinations no part of the model reads, beyond those marked \*.
// Words that make content, which only the body (or a zone or note) takes.
const STRUCTURAL = new Set(['par', 'sect', 'page', 'line', 'tab', 'cell', 'nestcell', 'row', 'chpgn']);

const SKIPPED = new Set([
  'filetbl', 'revtbl', 'rsidtbl', 'generator', 'pgdsctbl', 'xmlnstbl', 'objdata', 'objclass', 'objname', 'fldtype',
  'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'mmathPr', 'userprops', 'docvar', 'xe', 'tc', 'txe',
  'rxe', 'template', 'buptim', 'printim', 'revtim', 'creatim', 'operator', 'comment', 'company', 'category', 'manager',
  'hlinkbase', 'listpicture', 'ftnsep', 'ftnsepc', 'aftnsep', 'aftnsepc', 'ftncn', 'aftncn', 'blipuid',
  'picprop', 'listtext', 'pntext', 'nonshppict', 'nonesttables', 'listname', 'levelnumbers', 'falt', 'panose', 'fname', 'version', 'vern', 'edmins', 'nofpages', 'nofwords', 'nofchars', 'id',
]);

// A run of list paragraphs as nested lists; a list met again later counts on.
function groupLists(entries: Entry[], ends: Map<string, number>): Json[] {
  const out: Json[] = [];
  let before = '';
  for (let i = 0; i < entries.length;) {
    const e = entries[i];
    if ('table' in e) { out.push(e.table); i++; continue; }
    if (!e.list) { out.push(e.node); i++; continue; }
    let j = i;
    const key = e.list.key;
    const items: ListEntry[] = [];
    let open = 0;
    while (j < entries.length) {
      const x = entries[j];
      if ('table' in x) break;
      if (x.further) {
        open = Math.min(open, x.further.level);
        x.further.join();
        items.push({ node: x.node, list: { ...e.list, level: open }, further: true });
        j++;
        continue;
      }
      if (!x.list) break;
      // A sub-list may stand in another override of the list.
      if (x.list.key !== key && !(x.list.level && x.list.base != null && x.list.base === e.list.base)) break;
      items.push({ node: x.node, list: x.list });
      open = x.list.level;
      j++;
    }
    const pos = { k: 0 };
    const root = buildList(items, pos, 0, ROOT_ORDERED_CYCLE, ends.get(key));
    ends.set(key, root.count + (root.start - 1));
    // Counting on from the ordered list before, its sub-lists do too (listStarts).
    if (root.node.type === 'orderedList') {
      if (before === key) root.node.attrs = { ...root.node.attrs, continueNumbering: true };
      before = key;
    }
    out.push(root.node);
    i = j;
  }
  return out;
}

const showsChain = (l: ListRef | undefined): boolean => chainLevels(l?.shown ?? '').length > 1;

// Whether the levels below a list's first show their chain, past those without a number.
function chainBelow(top: ListRef): boolean {
  let l = 1;
  while (l < 9 && top.atLevel?.(l)?.fixed != null) l++;
  return showsChain(top.atLevel?.(l));
}

function buildList(items: ListEntry[], pos: { k: number }, level: number, cycle: OrderedCycle, continueAfter?: number, inChain = false, outerCm = 0): { node: Json; count: number; start: number } {
  const at = items[pos.k].list;
  // A run opening deeper than this level: the list's own definition of the level, if it has one.
  const first = at.level === level ? at : at.atLevel?.(level) ?? { ...at, bullet: true, char: null };
  const attrs: Record<string, unknown> = {};
  let key: ReturnType<typeof orderedTypeFromFormat> | null = null;
  let start = first.start;
  let chain = false;
  if (first.bullet) {
    const ch = bulletCharAttr(first.char, level);
    if (ch) attrs.bulletChar = ch;
  } else {
    const top = level === 0 && chainBelow(first);
    const shows = showsChain(first);
    chain = top || (inChain && (first.fixed != null || shows));
    if (first.fixed != null) {
      Object.assign(attrs, top ? { listStyleType: 'multilevel', chainTop: NO_NUMBER } : { listStyleType: NO_NUMBER }, first.fixed ? { numPrefix: first.fixed } : {});
    } else if (top) {
      Object.assign(attrs, { listStyleType: 'multilevel' }, chainTopAttrs(orderedTypeFromFormat(first.fmt, first.suffix), first.prefix, first.suffix));
    } else if (shows) {
      Object.assign(attrs, numAffixAttrs('decimal', first.prefix, first.suffix));
      const own = ownChain(first.shown, level + 1);
      if (own && !(inChain && own === chainOf(1, level + 1))) attrs.numChain = own;
    } else {
      key = orderedTypeFromFormat(first.fmt, first.suffix);
      const type = inChain ? key : orderedTypeAttrAt(key, cycle);
      if (type) attrs.listStyleType = type;
      Object.assign(attrs, numAffixAttrs(key, first.prefix, first.suffix));
    }
    const chainFormat = first.atLevel && chainFormatFrom((l) => {
      const ref = first.atLevel!(l - 1);
      return ref ? { format: ref.bullet ? null : ref.fmt, shown: ref.shown ?? null, legal: !!ref.legal } : null;
    }, level + 1);
    if (chainFormat) attrs.chainFormat = chainFormat;
    if (level === 0 && continueAfter != null) start = continueAfter + 1;
    if (start !== 1) attrs.start = start;
  }
  // The text's edge past the level around it, a step where nothing is said (LIST_LEVEL_STEP_CM).
  let marginCm = outerCm + LIST_LEVEL_STEP_CM;
  if (first.li != null && (first.li || first.fi)) {
    const indent = round2(Math.max(-LIST_LEVEL_STEP_CM - outerCm, cm(first.li) - outerCm - LIST_LEVEL_STEP_CM));
    if (Math.abs(indent) > 0.01) { attrs.indent = indent; marginCm += indent; }
    const hang = cm(-(first.fi ?? 0));
    if (Math.abs(hang - 0.635) > 0.01) attrs.hanging = hang;
  }
  if (first.right) attrs.markerAlign = 'right';
  if (first.follow) attrs.markerSuffix = first.follow === 1 ? 'space' : 'nothing';
  if (first.marker) attrs.markerFormat = first.marker;
  const sub = childCycle(cycle, key, !first.bullet);
  const listItems: Json[] = [];
  let count = 0;
  while (pos.k < items.length && items[pos.k].list.level >= level) {
    const it = items[pos.k];
    if (it.further && it.list.level === level) {
      listItems[listItems.length - 1].content!.push(it.node);
      pos.k++;
      continue;
    }
    if (level && it.list.level === level && it.list.key !== at.key) break;
    if (it.list.level === level) {
      listItems.push({ type: 'listItem', content: [it.node] });
      count++;
      pos.k++;
    } else {
      const nested = buildList(items, pos, level + 1, sub, undefined, chain, marginCm);
      const last = listItems[listItems.length - 1];
      if (last) last.content!.push(nested.node);
      else listItems.push({ type: 'listItem', content: [nested.node] });
    }
  }
  return { node: { type: first.bullet ? 'bulletList' : 'orderedList', ...(Object.keys(attrs).length ? { attrs } : {}), content: listItems }, count, start };
}

const hexOfBgr = (c: number) => `#${[c, c >> 8, c >> 16].map((v) => (v & 255).toString(16).padStart(2, '0')).join('')}`;
// The blocks that carry a section's start; a list or columns has it on its first one.
const SECTION_CARRIERS = new Set(['paragraph', 'heading', 'table', 'tableOfContents']);
const firstBlock = (n: Json | undefined): Json | undefined => (n && /^(bulletList|orderedList|listItem|columns)$/.test(n.type) ? firstBlock(n.content?.[0]) : n);

/** The body's blocks and a set per section. A continuous section that changes only its columns is none of its own. */
function readSections(r: Reader): { blocks: Json[]; sets: HfSet[]; looks: Look[]; page: Record<string, number>; mirrored: boolean; landscape: boolean; start: number; format: PageNumFormat } {
  const zone = (sink: Sink | undefined): HfDoc => {
    if (!sink) return null;
    const content = groupLists(sink.entries, new Map());
    content.forEach(foldChapterNames);
    // An empty line alone is how a blank zone is written.
    return content.length && !(content.length === 1 && content[0].type === 'paragraph' && !content[0].content?.length) ? { type: 'doc', content } : null;
  };
  const blocks: Json[] = [], sets: HfSet[] = [], looks: Look[] = [], ends = new Map<string, number>(), doc = r.docPage();
  // A section without a block of its own is none: the end of the file closes the last one so.
  const said = r.sections.filter((s, i) => (r.sections[i + 1]?.from ?? r.body.entries.length) > s.from);
  const list = said.length ? said : r.sections.slice(0, 1);
  // LibreOffice leaves the page number format out of a columns section: on the same page it is
  // the section's before.
  list.forEach((s, i) => { if (i && !s.breaks && !s.restart && !s.formatStated) s.format = list[i - 1].format; });
  const first = list[0], firstPage = { ...doc, ...first.page };
  const wide = (s: RtfSection, p: Record<string, number>) => s.landscape || (s === first && r.landscape) || p.paperw > p.paperh;
  const setup = (s: RtfSection) => {
    const p = { ...doc, ...s.page }, gutter = cm(p.gutter ?? 0);
    const margins = { top: cm(p.margt), bottom: cm(p.margb), left: cm(p.margl), right: cm(p.margr), ...(gutter > 0 ? { gutter, ...(r.gutterTop ? { gutterTop: true } : {}) } : {}), ...(r.mirrored || s.mirrored ? { mirrored: true } : {}) };
    return { margins, format: pageFormatOf(cm(p.paperw), cm(p.paperh)), orientation: wide(s, p) ? 'landscape' as const : 'portrait' as const,
      distances: { header: cm(p.headery ?? 720), footer: cm(p.footery ?? 720) }, border: r.borderOf(s), lines: s.lines, vAlign: s.vAlign, pageFormat: s.format, rtl: s.rtl ?? r.rtl };
  };
  let zones: ZoneSinks = {}, before = '';
  list.forEach((s, i) => {
    const until = list[i + 1]?.from ?? Infinity, inner = groupLists(r.body.entries.slice(i ? s.from : 0, until), ends);
    const own = setup(s), now = JSON.stringify(own), head = firstBlock(inner[0]);
    const states = { header: Object.keys(s.zones).some((k) => k.startsWith('h')), footer: Object.keys(s.zones).some((k) => k.startsWith('f')) };
    const colsOnly = i > 0 && !s.breaks && now === before && !s.restart && !states.header && !states.footer;
    if (i && !colsOnly && head && s.breaks) head.attrs = { ...head.attrs, breakBefore: 'page' };
    if (!i || (!colsOnly && head && SECTION_CARRIERS.has(head.type))) {
      if (i) head!.attrs = { ...head!.attrs, sectionBreak: true };
      // A zone a section does not state is the one before's.
      zones = { ...zones, ...s.zones };
      const kept = zones, docs = Object.fromEntries(HF_ZONE_KEYS.map((k) => [k, (k.endsWith('First') && !s.titlePage) || (k.endsWith('Even') && !r.facing) ? null : zone(kept[k])])) as Record<HfZoneKey, HfDoc>;
      const marks = readMarks({ default: zones.header?.mark ?? null, ...(s.titlePage ? { first: zones.headerFirst?.mark ?? null } : {}), ...(r.facing ? { even: zones.headerEven?.mark ?? null } : {}) });
      looks.push({ border: own.border, marks, lineNumbering: s.lines.interval > 0 ? { ...s.lines, on: true } : DEFAULT_LINE_NUMBERING, rtl: own.rtl });
      const base = i ? setup(first) : null;
      sets.push({ ...EMPTY_HF_SET, ...docs, differentFirstPage: s.titlePage, differentOddEven: r.facing, startsOn: i ? s.opens : null, ...(s.vAlign ? { vAlign: s.vAlign } : {}),
        ...(base ? {
          margins: own.margins,
          ...(own.format !== base.format || own.orientation !== base.orientation ? { format: own.format, orientation: own.orientation } : {}),
          ...(JSON.stringify(own.distances) !== JSON.stringify(base.distances) ? { distances: own.distances } : {}),
          pageNumberStart: s.restart ? s.start : null, pageNumberFormat: s.format !== first.format ? s.format : null,
          ...(states.header ? {} : { headerLinked: true }), ...(states.footer ? {} : { footerLinked: true }),
        } : {}) });
      before = now;
    }
    if (s.cols > 1 && inner.length) {
      const p = { ...doc, ...s.page }, n = Math.min(s.cols, 45), text = p.paperw - p.margl - p.margr - (p.gutter ?? 0);
      const widths = s.colWidths.filter((v) => v > 0).length === n ? storeColumnWidths(twipsToCm(text), s.colWidths, Array.from({ length: n - 1 }, (_, k) => s.colGaps[k] ?? s.colGap)) : null;
      blocks.push({ type: 'columns', attrs: { count: n, gapCm: firstGapCm(widths) ?? cm(s.colGap), ...(s.colLine ? { separator: true } : {}), ...(widths ? { widths } : {}) }, content: inner });
    } else blocks.push(...inner);
  });
  return { blocks, sets, looks, page: firstPage, mirrored: r.mirrored || first.mirrored, landscape: wide(first, firstPage), start: first.restart ? first.start : 1, format: first.format };
}

/** The document an RTF file holds, in the shape the ODT and DOCX importers return. */
export function importRtf(bytes: Uint8Array): OdtImportResult {
  // Each byte one char: RTF is 7-bit, and 8-bit bytes are read in the code page in force.
  let src = '';
  for (let i = 0; i < bytes.length; i += 0x8000) src += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const r = new Reader(src);
  r.run();
  r.settleHyphenation();
  const { blocks, sets, looks, page: pg, mirrored, landscape, start, format } = readSections(r);
  r.readChapters();
  if (r.outline.some((l) => l && l.format !== 'none')) r.sheet.outline = Array.from(r.outline, (l) => l ?? { ...DEFAULT_OUTLINE_LEVEL });
  r.countHeadings(r.sheet.outline);
  if (!blocks.length) blocks.push({ type: 'paragraph' });
  if (r.notes.length) {
    // The notes of a kind are one text, in which a list met again counts on.
    const ends = { footnote: new Map<string, number>(), endnote: new Map<string, number>() };
    blocks.push({
      type: 'noteSection',
      content: r.notes.flatMap((n, i) => {
        const blocks = groupLists(n.sink.entries, ends[n.kind]);
        if (blocks.some((b) => b.type !== 'paragraph' && b.type !== 'heading')) r.warnings.add(en.importWarn.structureRepaired);
        const paras = noteParagraphs(blocks).map(({ node, label }) => ({ p: asParagraph(node), listed: label }));
        return (paras.length ? paras : [{ p: { type: 'paragraph' } as Json, listed: '' }]).map(({ p, listed }, k) => {
          const attrs = noteAttrs(p.attrs ?? {}, r.sheet);
          // The tab to the mark's hang is the editor's to draw; without a hang it is the text's.
          const hangs = noteMarkHangs(attrs), space = hangs ? /^\s+/ : /^ +/;
          const opens = p.content?.[0]?.text?.trimStart() ?? '', afterMark = n.label && opens.startsWith(n.label) ? opens.slice(n.label.length) : p.content?.[0]?.text ?? '';
          if (!k && hangs && (attrs.styleName || ownNoteIndent(attrs)) && !/^\s*\t/.test(afterMark)) attrs.markerTab = false;
          let content = k ? p.content : trimStart(p.content, space);
          // The note's text repeats its own mark first.
          const head = content?.[0];
          if (!k && n.label && head?.type === 'text' && head.text!.startsWith(n.label)) {
            content = trimStart([{ ...head, text: head.text!.slice(n.label.length) }, ...content!.slice(1)].filter((c) => c.type !== 'text' || c.text), space);
          }
          content = labelled(listed, content);
          return { type: 'note', attrs: { ...attrs, id: n.id, kind: n.kind, label: n.label, text: k ? '' : n.label ?? String(i + 1) }, ...(content?.length ? { content } : {}) };
        });
      }),
    });
  }
  const { header, footer, headerFirst, footerFirst, differentFirstPage, headerEven, footerEven, differentOddEven } = sets[0];
  const zones = { header, footer, headerFirst, footerFirst, differentFirstPage, headerEven, footerEven, differentOddEven };
  symbolFontsToMarks([blocks, sets]);
  const named = tagOfLcid(r.docLang()), lang = named === NO_LANGUAGE ? null : named;
  const gutter = cm(pg.gutter ?? 0), docLook = looks[0];
  const margins = { top: cm(pg.margt), bottom: cm(pg.margb), left: cm(pg.margl), right: cm(pg.margr),
    ...(gutter > 0 ? { gutter, ...(r.gutterTop ? { gutterTop: true } : {}) } : {}), ...(mirrored ? { mirrored: true } : {}) };
  const result: OdtImportResult = {
    content: { type: 'doc', content: blocks },
    margins,
    orientation: landscape ? 'landscape' : 'portrait',
    format: pageFormatOf(cm(pg.paperw), cm(pg.paperh)),
    rtl: docLook.rtl,
    decor: { ...withDocumentMarks(EMPTY_PAGE_DECOR, docLook.marks), background: r.background, border: docLook.border },
    lineNumbering: docLook.lineNumbering,
    lineGrid: DEFAULT_LINE_GRID,
    balanceSpaces: false,
    justifyShrink: false,
    justifyBeforeBreak: true,
    rulesOutside: true,
    restartsAnySide: true,
    foldMarks: false,
    hyphenate: r.hyphenate,
    recordChanges: false,
    recordLock: null,
    pageNumbering: { format, start },
    tabIntervalCm: r.tabCm ?? DEFAULT_TAB_INTERVAL_CM,
    spacingModel: 'max',
    spacingAtPageStart: true,
    ...zones,
    hfSections: sets.map((s, i) => ({ ...s, ...(i ? ownLook(looks[i], docLook) : {}) })),
    headerDistanceCm: header || headerFirst || headerEven ? cm(pg.headery ?? 720) : null,
    footerDistanceCm: footer || footerFirst || footerEven ? cm(pg.footery ?? 720) : null,
    language: lang ? codeForTag(lang) ?? NO_LANGUAGE : null,
    languageTag: lang,
    languageOther: tagOfLcid(r.docLangAsian()),
    fonts: [],
    styles: r.sheet,
    notes: { ...DEFAULT_NOTE_SETTINGS, footnote: { ...r.noteWords.footnote, prefix: r.noteAround.footnote.prefix ?? '', suffix: r.noteAround.footnote.suffix ?? '' },
      // Word sets an RTF's endnotes below its text too.
      endnote: { ...r.noteWords.endnote, runOn: true, prefix: r.noteAround.endnote.prefix ?? '', suffix: r.noteAround.endnote.suffix ?? '' } },
    props: r.props,
    warnings: [...r.warnings],
  };
  pruneImportedMarkers(result as unknown as Parameters<typeof pruneImportedMarkers>[0]);
  return result;
}

// A note's paragraph, a heading in it by its style.
const asParagraph = (node: Json): Json =>
  ({ ...node, type: 'paragraph', attrs: { ...node.attrs, ...(node.type === 'heading' && !node.attrs?.styleName ? { styleName: `Heading ${node.attrs?.level}` } : {}) } });

// A note paragraph's style and own settings, the hang the editor draws by itself left out.
function noteAttrs(a: Record<string, unknown>, sheet: StyleSheet): Record<string, unknown> {
  const { indent: _i, indentFirst: _f, ...own } = noteParaAttrs(a);
  // Hyphenation and the line grid, which a note has no switch for, stay as from DOCX.
  const flags = [a.noHyphenation === true && 'suppressAutoHyphens:val=1', a.snapToGrid === false && 'snapToGrid:val=0'].filter(Boolean).join(';');
  if (flags) own.docxParaRaw = flags;
  const { para } = resolveStyle(sheet, a.styleName as string | undefined ?? null);
  const style = { left: para.indent ?? 0, first: para.indentFirst ?? 0 };
  const pair = { left: Number(a.indent ?? style.left), first: Number(a.indentFirst ?? style.first) };
  const stock = !style.left && !style.first && Math.abs(pair.left - NOTE_HANG_CM) < 0.02 && Math.abs(pair.first + NOTE_HANG_CM) < 0.02;
  return { ...own, ...(a.styleName ? { styleName: a.styleName } : {}), ...(stock ? {} : noteIndentPair(pair, style)) };
}

function trimStart(content: Json[] | undefined, space = /^\s+/): Json[] | undefined {
  const first = content?.[0];
  if (first?.type !== 'text') return content;
  const text = first.text!.replace(space, '');
  return text ? [{ ...first, text }, ...content!.slice(1)] : content!.slice(1);
}
