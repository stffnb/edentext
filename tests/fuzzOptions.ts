// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The export arguments beside the document — page setup, zones and sections, styles,
// notes, decor — drawn per seed, and both importers' readings of them reduced to one
// shape (`expectedOptions`/`importedOptions`) so a round trip compares field by field.
import { builtinStyleSheet, resolveStyle, type StyleSheet, type Style, type ParaProps, type TextProps } from '../src/lib/styles/styleSheet';
import { DEFAULT_OUTLINE_LEVEL, MAX_OUTLINE_LEVELS, type OutlineNumbering } from '../src/lib/styles/outlineNumbering';
import { EMPTY_HF_SET, HF_DISTANCE_CM, linkZones, type HfSet, type HfDoc } from '../src/lib/storage/headerFooter';
import { DEFAULT_NOTE_SETTINGS, type NoteSettings } from '../src/lib/storage/noteSettings';
import { EMPTY_PAGE_DECOR, readBorder, type BorderSides, type PageDecor } from '../src/lib/storage/pageDecor';
import { DEFAULT_LINE_NUMBERING, type LineNumbering } from '../src/lib/storage/lineNumbering';
import { DEFAULT_PAGE_NUMBERING, type PageNumbering } from '../src/lib/storage/pageNumbering';
import { EMPTY_DOC_PROPERTIES, type DocProperties } from '../src/lib/storage/docProperties';
import { LANGUAGES } from '../src/lib/storage/documentLanguage';
import type { PageMargins } from '../src/lib/storage/pageMargins';
import type { PageFormat } from '../src/lib/storage/pageFormat';
import type { Orientation } from '../src/lib/storage/pageOrientation';
import type { SpacingModel } from '../src/lib/storage/spacingModel';
import type { HfExport } from '../src/lib/export/odt';
import type { OdtImportResult } from '../src/lib/import/odt';
import { undeclaredConditionVars } from '../src/lib/editor/extensions/userFields';
import { genDoc, featureRng, asmVars, formControl, pick, int, maybe, mulberry32, type Rng } from './fuzzDoc';
import { normalize } from './normalize';

const odfOf = (code: string) => LANGUAGES.find((l) => l.code === code)!.odf;

type N = any;

export type FuzzOptions = {
  margins: PageMargins; orientation: Orientation; hf: HfExport | undefined;
  language: { language: string; country: string } | null; pageFormat: PageFormat;
  styles: StyleSheet; tabIntervalCm: number; spacingModel: SpacingModel;
  notes: NoteSettings; props: DocProperties; hyphenate: boolean; pageNumbering: PageNumbering;
  decor: PageDecor; lineNumbering: LineNumbering; recordChanges: boolean; foldMarks: boolean;
  spacingAtPageStart: boolean;
  // The user styles the document references (plus their parents): the only ones the
  // export writes, so the only ones that can come back.
  userStyles: string[];
};

// The positional arguments after the document, for buildOdt and buildDocx alike.
export function exportArgs(o: FuzzOptions) {
  return [o.margins, o.orientation, o.hf, o.language, o.pageFormat, o.styles, o.tabIntervalCm,
    o.spacingModel, false, o.notes, o.props, o.hyphenate, o.pageNumbering, o.decor,
    o.lineNumbering, o.recordChanges, o.foldMarks, o.spacingAtPageStart] as const;
}

// A paragraph's own size, which its unsized runs render at: its style's (smallestStrut).
// Generated headings carry no sized runs.
export const ownSize = (sheet: StyleSheet) => (b: N): string | null => (b.type === 'heading' ? null
  : b.attrs?.fontSize ?? `${resolveStyle(sheet, b.attrs?.styleName).text.fontSizePt ?? 12}pt`);

const STYLE_NAMES = ['Merksatz', 'Fuzz Body', 'Größe & <Stil>'] as const;

// User styles chain parent → child; each style draws its values from its own pool, so
// none equals what its chain resolves to (an equal value reads as inherited and is dropped).
function genStyles(r: Rng): { sheet: StyleSheet; names: string[] } {
  const sheet = builtinStyleSheet();
  const names = STYLE_NAMES.slice(0, int(r, 0, 3));
  names.forEach((name, i) => {
    const own = <T,>(pool: readonly [T, T, T]): T => pool[i];
    const para: ParaProps = {};
    const text: TextProps = {};
    if (maybe(r, 0.4)) para.textAlign = own(['justify', 'right', 'center']);
    if (maybe(r, 0.4)) para.lineHeight = own(['1.15', '1.5', '2']);
    if (maybe(r, 0.4)) para.spaceBefore = own([6, 12, 3]);
    if (maybe(r, 0.4)) para.spaceAfter = own([8, 4, 2]);
    if (maybe(r, 0.4)) para.indent = own([1.5, 0.75, 2.25]);
    if (maybe(r, 0.2)) para.backgroundColor = own(['#EEF3F8', '#FFF2CC', '#E2F0D9']);
    if (maybe(r, 0.2)) {
      para.borderBottom = own(['1pt solid #FF0000', '0.5pt solid #00B050', '2pt solid #0070C0']);
      if (maybe(r, 0.5)) para.borderPadding = own([2, 4, 6]);
    }
    if (maybe(r, 0.4)) text.fontFamily = own(['Liberation Sans', 'Courier New', 'Liberation Mono']);
    if (maybe(r, 0.4)) text.fontSizePt = own([10, 14, 11]);
    if (maybe(r, 0.4)) text[own(['bold', 'italic', 'underline'] as const)] = true;
    if (maybe(r, 0.4)) text.color = own(['#004080', '#7030A0', '#385723']);
    if (maybe(r, 0.2)) text.letterSpacingPt = own([0.5, 1.2, 2]);
    const style: Style = { name, parent: i > 0 && maybe(r, 0.4) ? names[i - 1] : 'Standard',
      next: maybe(r, 0.3) ? name : 'Standard', para, text };
    sheet.paragraph[name] = style;
  });
  if (maybe(r, 0.25)) {
    const depth = int(r, 1, 3);
    sheet.outline = Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => i < depth
      ? { format: pick(r, ['1', 'a', 'I'] as const), prefix: maybe(r, 0.3) ? '§' : '',
          suffix: pick(r, ['.', ')', '']), displayLevels: int(r, 1, i + 1), start: pick(r, [1, 1, 3]) }
      : { ...DEFAULT_OUTLINE_LEVEL });
  }
  return { sheet, names };
}

// The style settings added after the seeds were fixed, from the feature stream: each
// style its own value again, so none equals what its chain resolves to.
function styleExtras(sheet: StyleSheet, names: readonly string[], f: Rng): void {
  names.forEach((name, i) => {
    const own = <T,>(pool: readonly [T, T, T]): T => pool[i];
    const { para, text, parent } = sheet.paragraph[name];
    // A flag its parent already sets is inherited, which the importers rightly drop.
    const inherited = resolveStyle(sheet, parent ?? 'Standard').para;
    const flag = (key: 'contextualSpacing' | 'keepNext' | 'keepLines' | 'pageBreakBefore' | 'widowControl', value: boolean) => {
      if ((inherited[key] ?? (key === 'widowControl')) !== value) para[key] = value;
    };
    if (maybe(f, 0.2)) para.indentFirst = own([0.5, -0.75, 1]);
    if (maybe(f, 0.2)) para.indentRight = own([1, 0.5, 1.5]);
    if (maybe(f, 0.15)) flag('contextualSpacing', true);
    if (maybe(f, 0.15)) flag('keepNext', true);
    if (maybe(f, 0.15)) flag('keepLines', true);
    if (maybe(f, 0.1)) flag('widowControl', false);
    if (maybe(f, 0.1)) flag('pageBreakBefore', true);
    if (maybe(f, 0.15)) para.tabStops = own(['6l;12r', '3c.;9r_', '5d']);
    if (maybe(f, 0.15)) para.lineHeight = own(['min:14pt', '18pt', '0.9']);
    if (maybe(f, 0.15)) text.lang = own(['fr-FR', 'en-GB', 'es-ES']);
  });
}

const MARGIN_SETS: PageMargins[] = [
  { top: 2, bottom: 2, left: 2, right: 2 },
  { top: 2.5, bottom: 2, left: 3, right: 1.5 },
  { top: 1.5, bottom: 1.5, left: 1.9, right: 1.9 },
];

function zone(r: Rng): HfDoc {
  const attrs: N = {};
  if (maybe(r, 0.4)) attrs.textAlign = pick(r, ['center', 'right']);
  const marks = maybe(r, 0.3) ? [{ type: 'bold' }] : undefined;
  const content: N[] = [{ type: 'text', text: pick(r, ['Bericht', 'a & <b>', 'Größe']), ...(marks ? { marks } : {}) }];
  if (maybe(r, 0.3)) content.unshift({ type: 'chapterField', attrs: { level: 1, text: 'Kapitel' } }, { type: 'text', text: ' ' });
  if (maybe(r, 0.5)) content.push({ type: 'text', text: '\t' }, { type: 'pageNumber' });
  if (maybe(r, 0.3)) content.push({ type: 'text', text: ' of ' }, { type: 'pageCount' });
  if (maybe(r, 0.2)) content.push({ type: 'hardBreak' }, { type: 'text', text: 'zweite Zeile' });
  // a form control in a running zone, from the feature stream
  if (maybe(featureRng(), 0.1)) content.push({ type: 'text', text: ' ' }, formControl(featureRng()));
  // the chapter's number, or number and name, beside or instead of its name
  const chapter = content.find((c) => c.type === 'chapterField');
  if (chapter && maybe(featureRng(), 0.4)) chapter.attrs.display = pick(featureRng(), ['number', 'number-and-name', 'plain-number']);
  // A zone holds blocks like the body: a second paragraph, a list, a table — the table
  // with a paragraph after it, which is where both products end a zone.
  const para = (text: string): N => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const blocks: N[] = [{ type: 'paragraph', ...(Object.keys(attrs).length ? { attrs } : {}), content }];
  if (maybe(r, 0.25)) blocks.push(para('Zweiter Absatz'));
  if (maybe(r, 0.15)) blocks.push({ type: 'bulletList', content: [{ type: 'listItem', content: [para('Punkt')] }] });
  if (maybe(r, 0.15)) {
    blocks.push({ type: 'table', content: [{ type: 'tableRow', content: [
      { type: 'tableCell', content: [para('Links')] }, { type: 'tableCell', content: [para('Rechts')] },
    ] }] }, para('Ende'));
  }
  return { type: 'doc', content: blocks };
}

// The zones of one set. The first-page and even-page flags need a running zone to
// ride on: the file carries them as elements beside it, nowhere else.
function zones(r: Rng): HfSet {
  const s: HfSet = { ...EMPTY_HF_SET };
  if (maybe(r, 0.6)) s.header = zone(r);
  if (maybe(r, 0.6)) s.footer = zone(r);
  const running = !!(s.header || s.footer);
  if (running && maybe(r, 0.3)) {
    s.differentFirstPage = true;
    if (maybe(r, 0.6)) s.headerFirst = zone(r);
    if (maybe(r, 0.5)) s.footerFirst = zone(r);
  }
  if (running && maybe(r, 0.25)) {
    s.differentOddEven = true;
    if (maybe(r, 0.6)) s.headerEven = zone(r);
    if (maybe(r, 0.5)) s.footerEven = zone(r);
  }
  return s;
}

// A section past the first: its zones plus whatever page setup of its own it takes.
function section(r: Rng): HfSet {
  const s = zones(r);
  if (maybe(r, 0.2)) s.margins = pick(r, MARGIN_SETS);
  if (maybe(r, 0.15)) { s.format = pick(r, ['A5', 'letter', '12.7x20.32']); s.orientation = pick(r, ['portrait', 'landscape']); }
  if (maybe(r, 0.2)) s.pageNumberStart = int(r, 1, 9);
  if (maybe(r, 0.15)) s.pageNumberFormat = pick(r, ['i', 'I', 'a', 'A']);
  if (maybe(r, 0.15)) s.distances = { header: pick(r, [0.6, 1]), footer: pick(r, [0.6, 1]) };
  if (maybe(r, 0.15)) s.startsOn = pick(r, ['odd', 'even']);
  sectionLook(s);
  return s;
}

// Drawn after the fixed seeds' options: vertical alignment, Link to previous, a gutter.
let secRng: Rng = () => 0.5;
function sectionLook(s: HfSet): void {
  const g = secRng;
  if (maybe(g, 0.2)) s.vAlign = pick(g, ['center', 'bottom', 'both'] as const);
  if (maybe(g, 0.2)) s.headerLinked = true;
  if (maybe(g, 0.2)) s.footerLinked = true;
  if (s.margins && maybe(g, 0.3)) s.margins = { ...s.margins, left: s.margins.left + 1, gutter: 1 };
}

function genHf(r: Rng, nSections: number): HfExport | undefined {
  const top = zones(r);
  if (!top.header && !top.footer && nSections === 1) return undefined;
  const hf: HfExport = {
    header: top.header, footer: top.footer,
    headerFirst: top.headerFirst, footerFirst: top.footerFirst, differentFirstPage: top.differentFirstPage,
    headerEven: top.headerEven, footerEven: top.footerEven, differentOddEven: top.differentOddEven,
    pageCount: nSections + 2,
  };
  // Distances stay under the smallest margin (past it an ODT's margin reopens larger).
  if (top.header && maybe(r, 0.4)) hf.headerDistanceCm = pick(r, [0.8, 1]);
  if (top.footer && maybe(r, 0.4)) hf.footerDistanceCm = pick(r, [0.8, 1]);
  if (nSections > 1) hf.sections = linkZones([top, ...Array.from({ length: nSections - 1 }, () => section(r))]);
  return hf;
}

const HOSTILE = ['Jahresbericht & <Q1>', 'Größe "quoted"', "it's"] as const;

// `carrier`: whether the document holds a paragraph or heading — ODF keeps the first
// page number on the first paragraph, so a document of one empty index has no place for it.
function genOptions(r: Rng, sheet: StyleSheet, nSections: number, carrier: boolean): Omit<FuzzOptions, 'userStyles'> {
  const margins = { ...pick(r, MARGIN_SETS), ...(maybe(r, 0.2) ? { mirrored: true } : {}) };
  const notes = structuredClone(DEFAULT_NOTE_SETTINGS);
  if (maybe(r, 0.3)) {
    notes.footnote.numFormat = pick(r, ['1', 'i', 'I', 'a', 'A']);
    notes.footnote.startAt = int(r, 1, 5);
    notes.footnote.restart = pick(r, ['document', 'page']);
  }
  if (maybe(r, 0.2)) { notes.endnote.numFormat = pick(r, ['1', 'I', 'a', 'A']); notes.endnote.startAt = int(r, 1, 5); }
  // Without a draw of its own, so every seed keeps the options it had.
  if (notes.endnote.startAt > 1) notes.endnote.runOn = true;
  if (maybe(r, 0.2)) { notes.footnote.prefix = '('; notes.footnote.suffix = ')'; }
  if (maybe(r, 0.2)) notes.separator = { ...notes.separator, relWidthPercent: 60, weightPt: 1.5, align: 'center' };
  // Drawn from their own stream, so every seed keeps the options it had.
  const f = featureRng();
  if (maybe(f, 0.15)) notes.footnote.numFormat = '*';
  if (maybe(f, 0.1)) notes.endnote.numFormat = '*';
  // ODF restarts per chapter, Word per section: each reads the other's as its own.
  if (maybe(f, 0.15)) notes.footnote.restart = 'chapter';
  const decor: PageDecor = { ...EMPTY_PAGE_DECOR };
  if (maybe(r, 0.15)) decor.background = pick(r, ['#fffdf5', '#eef3f8']);
  if (maybe(r, 0.15)) {
    const widthPt = pick(r, [0.5, 1, 2.25]);
    decor.border = { widthPt, color: '#0046a0', paddingCm: pick(r, [0.05, 0.2, 0.5]), ...(widthPt === 2.25 ? { line: pick(r, ['double', 'dotted'] as const) } : {}) };
    // Sides of their own: from the feature stream too.
    if (maybe(f, 0.5)) {
      const own = [0, 1, 2, 3].map(() => (maybe(f, 0.5) ? { widthPt: pick(f, [0.5, 1, 3]), color: pick(f, ['#0046a0', '#c00000']) } : null)) as BorderSides;
      if (own.some(Boolean)) decor.border = readBorder({ ...decor.border, sides: own });
    }
  }
  if (maybe(r, 0.15)) {
    decor.watermark = { text: pick(r, ['ENTWURF', 'DRAFT & <x>']), font: 'Liberation Sans',
      color: '#c0c0c0', angle: pick(r, [0, 45, -30, 135]), transparency: pick(r, [0, 50, 80]) };
  }
  const lineNumbering: LineNumbering = maybe(r, 0.15)
    ? { on: true, interval: pick(r, [1, 5, 10]), distanceCm: pick(r, [0.5, 1]),
        restart: pick(r, ['continuous', 'page']), countEmpty: maybe(r, 0.5) }
    : { ...DEFAULT_LINE_NUMBERING };
  return {
    margins,
    orientation: maybe(r, 0.15) ? 'landscape' : 'portrait',
    hf: genHf(r, nSections),
    language: pick(r, [odfOf('en'), odfOf('de'), null]),
    pageFormat: maybe(r, 0.3) ? pick(r, ['A5', 'letter', 'legal', 'A3', 'executive', 'isoB5', '12.3x20']) : 'A4',
    styles: sheet,
    tabIntervalCm: pick(r, [1.25, 1.25, 2, 0.5]),
    spacingModel: maybe(r, 0.15) ? 'max' : 'add',
    notes,
    props: {
      ...(maybe(r, 0.3)
        ? { title: pick(r, HOSTILE), subject: 'Finanzen', author: pick(r, HOSTILE), keywords: 'Bilanz, Prüfung', description: pick(r, HOSTILE) }
        : { ...EMPTY_DOC_PROPERTIES }),
      ...(maybe(f, 0.25) ? { custom: [
        { name: 'Projekt & <Nr>', type: 'text' as const, value: pick(f, HOSTILE) },
        { name: 'Umfang', type: 'number' as const, value: pick(f, ['42', '-3.5']) },
        { name: 'Geprüft', type: 'boolean' as const, value: pick(f, ['true', 'false']) },
        { name: 'Stichtag', type: 'date' as const, value: '2026-08-16' },
      ].slice(0, int(f, 1, 4)) } : {}),
    },
    hyphenate: maybe(r, 0.2),
    pageNumbering: maybe(r, 0.2) ? { format: pick(r, ['i', 'I', 'a', 'A']), start: carrier ? int(r, 1, 7) : 1 } : { ...DEFAULT_PAGE_NUMBERING },
    decor,
    lineNumbering,
    recordChanges: maybe(r, 0.1),
    foldMarks: maybe(r, 0.1),
    spacingAtPageStart: !maybe(r, 0.2),
  };
}

function usedStyles(doc: N, sheet: StyleSheet, names: string[]): string[] {
  const used = new Set<string>();
  for (const block of doc.content ?? []) {
    let name: string | undefined = block.attrs?.styleName;
    while (name && names.includes(name) && !used.has(name)) {
      used.add(name);
      name = sheet.paragraph[name]?.parent ?? undefined;
    }
  }
  return names.filter((n) => used.has(n));
}

// Characters of a symbol font (DOCX w:sym) after a run, in its formatting but no font of its
// own, which ODF has no place for; the last has no Unicode equivalent. Off `r`: genDoc's
// documents stay as they are.
const SYMBOLS = [['α', 'Symbol', 'F061'], ['☑', 'Wingdings 2', 'F052'], ['\u{1F86A}', 'Wingdings', 'F0E0'], ['\ufffd', 'Wingdings', 'F0FF']] as const;
function addSymbols(node: N, r: Rng): void {
  if (!Array.isArray(node.content)) return;
  node.content = node.content.flatMap((n: N) => {
    addSymbols(n, r);
    if (n.type !== 'text' || !maybe(r, 0.05)) return [n];
    const [text, font, char] = pick(r, SYMBOLS);
    const marks = structuredClone(n.marks ?? []).flatMap((m: N) => {
      if (m.type !== 'textStyle') return [m];
      const { fontFamily: _f, fontFamilyAsian: _a, ...attrs } = m.attrs;
      return Object.keys(attrs).length ? [{ ...m, attrs }] : [];
    });
    return [n, { type: 'text', text, marks: [...marks, { type: 'symbol', attrs: { font, char } }] }];
  });
}

export function genCase(r: Rng): { doc: N; opts: FuzzOptions } {
  secRng = mulberry32(49979687);
  const { sheet, names } = genStyles(r);
  const doc = genDoc(r, names);
  styleExtras(sheet, names, featureRng());
  const nSections = 1 + doc.content.filter((b: N) => b.attrs?.sectionBreak).length;
  const carrier = doc.content.some((b: N) => b.type === 'paragraph' || b.type === 'heading');
  const opts = genOptions(r, sheet, nSections, carrier);
  if (asmVars.length) opts.props = { ...opts.props, variables: asmVars.map((v) => ({ ...v })) };
  // a section opening on a side opens a page (setSectionStart), never continuous
  doc.content.filter((b: N) => b.attrs?.sectionBreak).forEach((b: N, i: number) => {
    if (opts.hf?.sections?.[i + 1]?.startsOn) b.attrs.breakBefore = 'page';
  });
  addSymbols(doc, mulberry32(86028157 + Math.floor(r() * 1e6)));
  return { doc, opts: { ...opts, userStyles: usedStyles(doc, sheet, names) } };
}

// --- the imported reading and the authored options, in one shape ---

const compact = (o: N): N => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v != null));
// A zone table's column widths are one format's own (DOCX always writes them), as the
// body comparison has it.
const noColwidth = (n: N): N => {
  if (n.attrs?.colwidth) delete n.attrs.colwidth;
  for (const c of n.content ?? []) noColwidth(c);
  return n;
};
const zoneDoc = (d: HfDoc | undefined): N => (d ? normalize(noColwidth(structuredClone(d))) : null);
const marginsOf = (m: PageMargins | null | undefined): N =>
  m ? { top: m.top, bottom: m.bottom, left: m.left, right: m.right, ...(m.mirrored ? { mirrored: true } : {}),
    ...(m.gutter ? { gutter: m.gutter } : {}) } : null;

// The document's page setup, which fills whatever a section has none of its own.
type DocSetup = {
  margins: PageMargins | null; format: PageFormat | null; orientation: Orientation | null;
  numFormat: string; headerDist: number | null; footerDist: number | null;
};

// One section's effective page setup: its zones, and the document's values wherever it
// has none of its own. An importer may elect a later section's master page as the
// document's, so only what a section ends up with is comparable, not where it is kept.
function hfSet(s: Partial<HfSet> | undefined, index: number, doc: DocSetup): N {
  const z: HfSet = { ...EMPTY_HF_SET, ...(s ?? {}) };
  const out: N = { header: zoneDoc(z.header), footer: zoneDoc(z.footer),
    differentFirstPage: !!z.differentFirstPage, differentOddEven: !!z.differentOddEven };
  if (out.differentFirstPage) { out.headerFirst = zoneDoc(z.headerFirst); out.footerFirst = zoneDoc(z.footerFirst); }
  if (out.differentOddEven) { out.headerEven = zoneDoc(z.headerEven); out.footerEven = zoneDoc(z.footerEven); }
  // a variant counts where its flag shows it (a linked set holds the previous one's too)
  const first = z.differentFirstPage, even = z.differentOddEven;
  const has = { header: !!(z.header || (first && z.headerFirst) || (even && z.headerEven)),
    footer: !!(z.footer || (first && z.footerFirst) || (even && z.footerEven)) };
  // Mirroring is the document's, whichever margins a section has of its own.
  const margins = z.margins ?? doc.margins;
  Object.assign(out, {
    margins: margins && marginsOf({ ...margins, mirrored: !!doc.margins?.mirrored }),
    format: z.format ?? doc.format, orientation: z.orientation ?? doc.orientation,
    pageNumberFormat: z.pageNumberFormat ?? doc.numFormat,
    headerDist: has.header ? z.distances?.header ?? doc.headerDist : null,
    footerDist: has.footer ? z.distances?.footer ?? doc.footerDist : null,
    pageNumberStart: index > 0 ? z.pageNumberStart ?? null : null,
    startsOn: index > 0 ? z.startsOn ?? null : null,
    vAlign: z.vAlign ?? null,
    headerLinked: index > 0 && !!z.headerLinked, footerLinked: index > 0 && !!z.footerLinked,
  });
  return out;
}

const styleOf = (s: Style | undefined): N => (s ? { parent: s.parent, next: s.next, para: compact(s.para), text: compact(s.text) } : null);

// null where nothing is numbered; the resolved label look is import-only.
function outlineOf(o: OutlineNumbering | null | undefined): N {
  if (!o || o.every((l) => l.format === 'none')) return null;
  return Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => {
    const { labelText, ...rest } = o[i] ?? DEFAULT_OUTLINE_LEVEL;
    return compact(rest);
  });
}

// DOCX has no paragraph a condition hides: the marker is a declared format loss.
export function unhidden(node: any): any {
  if (node.content) node.content = node.content.filter((c: any) => c.type !== 'hiddenParagraph').map(unhidden);
  return node;
}

// A save declares every variable a condition reads but the document does not, empty
// (DOCX keeps no hidden paragraph, so only its conditional text counts).
export function declaredEmpty(expected: any, doc: any, fmt: 'odt' | 'docx' = 'odt'): any {
  const conds: string[] = [];
  const walk = (n: any) => {
    if (n.type === 'conditionalText' || (fmt === 'odt' && n.type === 'hiddenParagraph')) conds.push(String(n.attrs?.condition ?? ''));
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  const declared = expected.props?.variables ?? [];
  const extra = undeclaredConditionVars(conds, new Set(declared.map((v: any) => v.name)));
  if (!extra.length) return expected;
  return { ...expected, props: { ...expected.props, variables: [...declared, ...extra.map((name) => ({ name, value: '' }))] } };
}

export function expectedOptions(o: FuzzOptions): N {
  const hf = o.hf;
  const doc: DocSetup = { margins: o.margins, format: o.pageFormat, orientation: o.orientation,
    numFormat: o.pageNumbering.format,
    headerDist: hf?.headerDistanceCm ?? HF_DISTANCE_CM, footerDist: hf?.footerDistanceCm ?? HF_DISTANCE_CM };
  const sets: Partial<HfSet>[] = hf?.sections ?? [hf ?? {}];
  return {
    language: o.language ? LANGUAGES.find((l) => l.odf.language === o.language!.language && l.odf.country === o.language!.country)!.code : null,
    tabIntervalCm: o.tabIntervalCm, spacingModel: o.spacingModel, hyphenate: o.hyphenate,
    recordChanges: o.recordChanges, foldMarks: o.foldMarks, spacingAtPageStart: o.spacingAtPageStart,
    pageNumberStart: o.pageNumbering.start, decor: o.decor, lineNumbering: o.lineNumbering, props: o.props,
    notes: restartAlike(o.notes),
    sections: sets.map((s, i) => hfSet(s, i, doc)),
    styles: Object.fromEntries(o.userStyles.map((n) => [n, styleOf(o.styles.paragraph[n])])),
    outline: outlineOf(o.styles.outline),
  };
}

// ODF restarts notes per chapter and Word per section, and each format reads the other's
// value as its own one: the two compare as one.
const restartAlike = (n: NoteSettings): NoteSettings => {
  const c = structuredClone(n);
  for (const k of ['footnote', 'endnote'] as const) if (c[k].restart === 'section') c[k].restart = 'chapter';
  return c;
};

export function importedOptions(res: OdtImportResult, o: FuzzOptions): N {
  const doc: DocSetup = { margins: res.margins, format: res.format, orientation: res.orientation,
    numFormat: res.pageNumbering.format, headerDist: res.headerDistanceCm, footerDist: res.footerDistanceCm };
  return {
    language: res.language,
    tabIntervalCm: res.tabIntervalCm, spacingModel: res.spacingModel, hyphenate: res.hyphenate,
    recordChanges: res.recordChanges, foldMarks: res.foldMarks, spacingAtPageStart: res.spacingAtPageStart,
    pageNumberStart: res.pageNumbering.start, decor: res.decor, lineNumbering: res.lineNumbering, props: res.props,
    notes: restartAlike(res.notes),
    sections: (res.hfSections ?? []).map((s, i) => hfSet(s, i, doc)),
    styles: Object.fromEntries(o.userStyles.map((n) => [n, styleOf(res.styles.paragraph[n])])),
    outline: outlineOf(res.styles.outline),
  };
}

// firstDiff with the slack a unit conversion needs: numbers within 0.02 agree, and a
// missing value equals a null one.
export function diffLoose(a: N, b: N, path = '$'): string | null {
  if (a == null && b == null) return null;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 0.02 ? null : `${path}: ${a} vs ${b}`;
  if (typeof a !== typeof b || a == null || b == null) return `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  if (typeof a !== 'object') return Object.is(a, b) ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = diffLoose(a[k], b[k], `${path}.${k}`);
    if (d) return d;
  }
  return null;
}

// What DOCX has no place for (see the importers' CLAUDE.md), dropped from both sides of a
// comparison: Word draws its note separator its own way, has no note prefix/suffix and
// counts every line.
export const DOCX_LOSSY = ['notes.separator', 'notes.footnote.prefix', 'notes.footnote.suffix',
  'notes.endnote.prefix', 'notes.endnote.suffix', 'notes.endnote.runOn', 'lineNumbering.countEmpty'];

// Odd/even pages are a document setting in Word (w:evenAndOddHeaders): once any section
// asks for it, every section has it, repeating its running zones.
export function docWideOddEven(canon: N): N {
  if (!canon.sections.some((s: N) => s.differentOddEven)) return canon;
  for (const s of canon.sections) {
    if (s.differentOddEven) continue;
    Object.assign(s, { differentOddEven: true, headerEven: s.header, footerEven: s.footer });
  }
  return canon;
}

// ODF has no "Link to previous": the import reads a section whose headers (footers) all
// equal the previous section's, not all empty, as linked (import/odt.ts linkedSections).
export function odtLinks(canon: N): N {
  const kinds = [['headerLinked', ['header', 'headerFirst', 'headerEven']], ['footerLinked', ['footer', 'footerFirst', 'footerEven']]] as const;
  canon.sections.forEach((s: N, i: number) => {
    if (!i) return;
    const prev = canon.sections[i - 1];
    for (const [flag, keys] of kinds) {
      s[flag] = keys.some((k) => prev[k] != null) && keys.every((k) => JSON.stringify(s[k] ?? null) === JSON.stringify(prev[k] ?? null));
    }
  });
  return canon;
}

// A linked section's zones are the previous section's as the file shows them, once
// docWideOddEven gave that one its even pages.
export function relink(canon: N): N {
  canon.sections.forEach((s: N, i: number) => {
    if (!i) return;
    const prev = canon.sections[i - 1];
    if (s.headerLinked) for (const k of ['header', 'headerFirst', 'headerEven']) if (k in s) s[k] = prev[k] ?? null;
    if (s.footerLinked) for (const k of ['footer', 'footerFirst', 'footerEven']) if (k in s) s[k] = prev[k] ?? null;
    // a zone the link brought along is set off the edge as the section sets its own
    for (const z of ['header', 'footer']) {
      const dist = `${z}Dist`;
      if (s[dist] == null && [z, `${z}First`, `${z}Even`].some((k) => s[k] != null)) s[dist] = prev[dist];
    }
  });
  return canon;
}

// Each top-level block opening a section, with how it starts.
const openers = (doc: N): N[] => (doc.content ?? []).filter((b: N) => b.attrs?.sectionBreak);
// ODF starts a page wherever a section switches master pages: a continuous opener comes
// back as a page break there (export.md). Takes that reading into `expected`.
export function odtOpeners(expected: N, imported: N): N {
  const got = openers(imported);
  openers(expected).forEach((b, i) => {
    if (!b.attrs.breakBefore && got[i]?.attrs?.breakBefore === 'page') b.attrs.breakBefore = 'page';
  });
  return expected;
}
// Every opener a page start, for comparing two readings that differ only there.
export function pageOpeners(doc: N): N {
  for (const b of openers(doc)) b.attrs.breakBefore = 'page';
  return doc;
}
// How a DOCX section opens (export/docx.ts): on a new page where its first block breaks
// one, it opens on a side, restarts the numbering or changes the paper; else continuous.
export function docxOpenerStarts(doc: N, o: FuzzOptions): string[] {
  const sets = o.hf?.sections ?? [];
  const paper = (i: number) => `${sets[i]?.format ?? o.pageFormat}/${sets[i]?.orientation ?? o.orientation}`;
  return openers(doc).map((b, k) => {
    const s = sets[k + 1];
    return b.attrs.breakBefore === 'page' || s?.startsOn || s?.pageNumberStart != null || paper(k + 1) !== paper(k) ? 'page' : '-';
  });
}
export const openerStarts = (doc: N): string[] => openers(doc).map((b) => (b.attrs.breakBefore === 'page' ? 'page' : '-'));

// Drops the paths a format cannot carry (`a.b`, `sections.*.c`) from a canonical reading.
export function omit(canon: N, paths: readonly string[]): N {
  const out = structuredClone(canon);
  const drop = (node: N, parts: string[]): void => {
    if (!node || typeof node !== 'object') return;
    const [head, ...rest] = parts;
    const keys = head === '*' ? Object.keys(node) : [head];
    for (const k of keys) {
      if (rest.length) drop(node[k], rest);
      else delete node[k];
    }
  };
  for (const p of paths) drop(out, p.split('.'));
  return out;
}
