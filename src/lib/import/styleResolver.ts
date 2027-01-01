// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { boundedLength } from './importLimits';
import { fitMargins, type PageMargins } from '../storage/pageMargins';
import type { Orientation } from '../storage/pageOrientation';
import { pageFormatOf, type PageFormat } from '../storage/pageFormat';
import { ODF_IMPLIED_TAB_CM } from '../storage/tabInterval';
import { normalizeLeader, type TabAlign, type TabStop } from '../editor/extensions/tabStops';
import { borderLineOf } from '../editor/extensions/tableCellBorders';
import { DEFAULT_NOTE_SETTINGS, type NoteKind, type NoteNumFormat, type NoteSettings } from '../storage/noteSettings';
import { odfNumFormatOf } from '../utils/orderedListTypes';
import { asPageNumFormat, type PageNumFormat } from '../storage/pageNumbering';
import { DEFAULT_WATERMARK, normalizePageDecor, ownWatermarkSize, type BorderPaddings, type BorderSide, type BorderSides, type PageBorder, type PageDecor, type Watermark } from '../storage/pageDecor';
import { DEFAULT_LINE_NUMBERING, normalizeLineNumbering, type LineNumbering } from '../storage/lineNumbering';
import { DEFAULT_LINE_GRID, normalizeLineGrid, type LineGrid } from '../storage/lineGrid';
import { asianLang, LANG_ATTRS, mainOfSlots, odfFromTag, tagOfOdf } from '../storage/documentLanguage';
import { nameFontClass, type FontClass } from '../styles/styleSheet';
import { splitFontName } from '../utils/fontFeatures';
import { cmToTwips, storeColumnWidths } from '../utils/columnWidths';
import { ASIAN_SCRIPT_RE, COMPLEX_SCRIPT_RE, dominantScript } from '../utils/script';

// LibreOffice's (and Word's) name for the watermark shape — what tells it apart from an
// ordinary drawing in the header.
export const WATERMARK_NAME = 'PowerPlusWaterMarkObject';

// Resolves ODF style indirection for the importer: producers (our export, LibreOffice,
// Word) spread formatting across named/automatic styles and parent-style-name chains.
// This flattens those into per-style property maps so import/odt.ts reads effective values.

export const NS = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
  table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
  drawooo: 'http://openoffice.org/2010/draw',
  xlink: 'http://www.w3.org/1999/xlink',
  number: 'urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0',
  loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0',
  field: 'urn:openoffice:names:experimental:ooo-ms-interop:xmlns:field:1.0',
  math: 'http://www.w3.org/1998/Math/MathML',
  dc: 'http://purl.org/dc/elements/1.1/',
  meta: 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
  edentext: 'urn:edenoffice:names:edentext:1.0', // EDENTEXT_NS: what only this editor writes
} as const;

const SIDES = ['top', 'bottom', 'left', 'right'] as const;
const PAGE_SIDES = ['top', 'right', 'bottom', 'left'] as const;
type Side = (typeof SIDES)[number];

// One embedded-font binary referenced from a <style:font-face>: the CSS family runs use,
// the package href of the font file, and the face's weight/style.
export interface EmbeddedFontSource {
  family: string;
  href: string;
  weight: 'normal' | 'bold';
  style: 'normal' | 'italic';
}

// Property keys are stored as "alias:localName" for the namespaces we care
// about; attributes from other namespaces are dropped.
const ALIAS_BY_URI = new Map<string, string>(Object.entries(NS).map(([alias, uri]) => [uri, alias]));

export type PropMap = Record<string, string>;

// LibreOffice's built-in "Frame" graphic style, as it writes it out.
const LO_FRAME_STYLE: PropMap = {
  'text:anchor-type': 'paragraph', 'svg:x': '0cm', 'svg:y': '0cm',
  'fo:margin-left': '0.201cm', 'fo:margin-right': '0.201cm', 'fo:margin-top': '0.201cm', 'fo:margin-bottom': '0.201cm',
  'style:wrap': 'parallel', 'style:number-wrapped-paragraphs': 'no-limit', 'style:wrap-contour': 'false',
  'style:vertical-pos': 'top', 'style:vertical-rel': 'paragraph-content',
  'style:horizontal-pos': 'center', 'style:horizontal-rel': 'paragraph-content',
  'draw:fill': 'none', 'fo:padding': '0.15cm', 'fo:border': '0.06pt solid #000000',
};

type StyleEntry = {
  parent: string | null;
  next: string | null; // style:next-style-name
  text: PropMap; // style:text-properties
  para: PropMap; // style:paragraph-properties
  misc: PropMap; // table-column / table-row / table-cell properties
};

// ---- length units -----------------------------------------------------------

const PT_PER_UNIT: Record<string, number> = {
  pt: 1,
  cm: 72 / 2.54,
  mm: 72 / 25.4,
  in: 72,
  px: 72 / 96,
  pc: 12,
};

export function lengthToPt(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = /^(-?[\d.]+)\s*(pt|cm|mm|in|px|pc)?$/.exec(s.trim());
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (!Number.isFinite(v)) return null;
  return boundedLength(v * PT_PER_UNIT[m[2] ?? 'pt'], PT_PER_UNIT.cm);
}

function pageSideCm(props: Element, name: 'page-width' | 'page-height'): number | null {
  const cm = lengthToCm(props.getAttributeNS(NS.fo, name));
  return cm != null && cm > 0 ? cm : null;
}

/** A font size in pt; zero or a negative one, which no size can be, states nothing. */
export function fontSizeToPt(s: string | null | undefined): number | null {
  const pt = lengthToPt(s);
  return pt == null || pt <= 0 ? null : pt;
}

export function lengthToCm(s: string | null | undefined): number | null {
  const pt = lengthToPt(s);
  return pt == null ? null : (pt / 72) * 2.54;
}

// Layer text props, treating the two font attrs (fo:font-family /
// style:font-name) as one logical property: whichever form the nearer style
// uses must shadow both inherited forms.
export function layerTextProps(base: PropMap, over: PropMap): PropMap {
  const out = { ...base };
  if ('fo:font-family' in over || 'style:font-name' in over) {
    delete out['fo:font-family'];
    delete out['style:font-name'];
  }
  if ('style:font-family-asian' in over || 'style:font-name-asian' in over) {
    delete out['style:font-family-asian'];
    delete out['style:font-name-asian'];
  }
  // A colour and the automatic one are one property: either replaces the other.
  if ('fo:color' in over || 'style:use-window-font-color' in over) {
    delete out['fo:color'];
    delete out['style:use-window-font-color'];
  }
  // Text transform and small caps are one property, LibreOffice's case: either replaces both.
  if ('fo:text-transform' in over || 'fo:font-variant' in over) {
    delete out['fo:text-transform'];
    delete out['fo:font-variant'];
  }
  // So are the parts of a language tag, in each script's slot.
  for (const names of Object.values(LANG_ATTRS)) {
    if (names.some((name) => name in over)) for (const name of names) delete out[name];
  }
  return Object.assign(out, over);
}

// LibreOffice holds a paragraph's two vertical margins in one item, so a style declaring
// just one does not inherit the other: the missing one falls back to the default
// paragraph style's value (probed on heading margins).
const VERTICAL_MARGINS = ['fo:margin-top', 'fo:margin-bottom'] as const;

// A proportional or fixed, a least and a leading line spacing are one property in ODF.
const LINE_SPACINGS = ['fo:line-height', 'style:line-height-at-least', 'style:line-spacing'] as const;

export function layerParaProps(base: PropMap, over: PropMap, poolDefaults: PropMap): PropMap {
  const out = Object.assign({}, base);
  if (LINE_SPACINGS.some((k) => k in over)) for (const k of LINE_SPACINGS) delete out[k];
  Object.assign(out, over);
  if (VERTICAL_MARGINS.some((k) => k in over)) {
    for (const k of VERTICAL_MARGINS) if (!(k in over)) out[k] = poolDefaults[k] ?? '0cm';
  }
  return out;
}

// The size a percentage font-size is relative to when nothing is inherited yet
// (ODF's implied default, matching the editor's body size).
const BASE_FONT_SIZE_PT = 12;

// LibreOffice defines its heading styles relatively (`fo:font-size="130%"`), so a
// percentage must be resolved against the inherited size while walking the parent
// chain — a raw "130%" would be dropped and the file's size lost.
function resolvePercentSize(text: PropMap, inherited: string | undefined): void {
  const size = text['fo:font-size'];
  if (!size || !size.trim().endsWith('%')) return;
  const pct = parseFloat(size);
  if (!Number.isFinite(pct)) return;
  const base = lengthToPt(inherited) ?? BASE_FONT_SIZE_PT;
  text['fo:font-size'] = `${Math.round(base * pct) / 100}pt`;
}

// ---- resolver ----------------------------------------------------------------

// fo:margin, fo:padding and fo:border state all four sides at once: each side is written out,
// so one said in a style replaces the single sides its parent says.
function spellOutSides(doc: Document): void {
  for (const el of Array.from(doc.getElementsByTagNameNS(NS.style, '*'))) {
    if (!el.localName.endsWith('-properties')) continue;
    for (const name of ['margin', 'padding', 'border']) {
      const all = el.getAttributeNS(NS.fo, name);
      if (all == null) continue;
      for (const side of SIDES) if (!el.hasAttributeNS(NS.fo, `${name}-${side}`)) el.setAttributeNS(NS.fo, `fo:${name}-${side}`, all);
    }
  }
}

export function collectProps(el: Element, propsLocalName: string, into: PropMap): void {
  for (const child of Array.from(el.children)) {
    if (child.namespaceURI !== NS.style || child.localName !== propsLocalName) continue;
    for (const attr of Array.from(child.attributes)) {
      const alias = attr.namespaceURI ? ALIAS_BY_URI.get(attr.namespaceURI) : undefined;
      if (alias) into[`${alias}:${attr.localName}`] = attr.value;
    }
  }
}

function entryFromStyleElement(el: Element): StyleEntry {
  const entry: StyleEntry = {
    parent: el.getAttributeNS(NS.style, 'parent-style-name'),
    next: el.getAttributeNS(NS.style, 'next-style-name'),
    text: {},
    para: {},
    misc: {},
  };
  collectProps(el, 'text-properties', entry.text);
  collectProps(el, 'paragraph-properties', entry.para);
  collectProps(el, 'table-properties', entry.misc);
  collectProps(el, 'table-column-properties', entry.misc);
  collectProps(el, 'table-row-properties', entry.misc);
  collectProps(el, 'table-cell-properties', entry.misc);
  collectProps(el, 'graphic-properties', entry.misc);
  // Not a property element but an attribute of the style itself, and it inherits along
  // the parent chain like one — a cell's number format is a reference to a data style.
  const dataStyle = el.getAttributeNS(NS.style, 'data-style-name');
  if (dataStyle) entry.misc['style:data-style-name'] = dataStyle;
  const listStyle = el.getAttributeNS(NS.style, 'list-style-name');
  if (listStyle != null) entry.misc['style:list-style-name'] = listStyle;
  return entry;
}

// style:leader-style, for a file that names the line kind but no leader text.
const ODF_LEADER: Record<string, string> = { dotted: '.', dash: '-', solid: '_' };

// A style's or a run's western, asian and complex language, each slot on its own; 'none' is none,
// and so is a western language named for Han text (DOCX files converted by others).
export function langTagsOfProps(props: PropMap): { west: string | null; asian: string | null; complex: string | null } {
  const tag = (slot: keyof typeof LANG_ATTRS) => {
    const [language, script, country, rfc] = LANG_ATTRS[slot].map((name) => (props[name] === 'none' ? undefined : props[name]));
    if (rfc && odfFromTag(rfc)) return rfc;
    return language ? tagOfOdf({ language, script, country: country ?? '' }) : null;
  };
  return { west: tag('west'), asian: asianLang(tag('asian')), complex: tag('complex') };
}

type DocLangs = { main: string | null; other: string | null; west: string | null; asian: string | null; complex: string | null };

/** A style's columns; `widthsIn` gives their own widths in a text `textCm` wide, null for equal ones. */
export type OdfColumns = { count: number; gapCm: number; separator: boolean; widthsIn(textCm: number): string | null };

// style:column shares the text width by rel-width, its indents (half a gap each) inside its share.
// Without indents the gap is style:columns' own, half of it in each share likewise.
function relativeWidths(colEls: Element[], count: number, textCm: number, gapCm: number | null): string | null {
  if (colEls.length !== count) return null;
  const rel = colEls.map((c) => parseFloat(c.getAttributeNS(NS.style, 'rel-width') ?? ''));
  const total = rel.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  const own = colEls.some((c) => c.hasAttributeNS(NS.fo, 'start-indent') || c.hasAttributeNS(NS.fo, 'end-indent'));
  const half = own ? 0 : cmToTwips(gapCm ?? 0) / 2;
  const indent = (c: Element, side: 'start' | 'end') => (own ? cmToTwips(lengthToCm(c.getAttributeNS(NS.fo, `${side}-indent`)) ?? 0)
    : c === colEls[side === 'start' ? 0 : count - 1] ? 0 : half);
  return storeColumnWidths(textCm,
    colEls.map((c, i) => (rel[i] / total) * cmToTwips(textCm) - indent(c, 'start') - indent(c, 'end')),
    colEls.slice(1).map((c, i) => indent(colEls[i], 'end') + indent(c, 'start')));
}

export class StyleResolver {
  // (family + '\0' + name) → entry; later registrations win (content.xml
  // automatic styles override styles.xml ones on name collision).
  private styles = new Map<string, StyleEntry>();
  private defaults = new Map<string, StyleEntry>(); // family → style:default-style
  private fontFaces = new Map<string, string>();    // style:name → first font-family
  private fontSources: EmbeddedFontSource[] = [];   // embedded font binaries
  readonly fontClasses: Record<string, FontClass> = {}; // sans/mono a family declares
  private listStyles = new Map<string, Element>();  // style:name → text:list-style
  chapterLevels: (Element | null)[] = []; // what numbers the headings of each level (readChapterLevels)
  private numberStyles = new Map<string, Element>(); // style:name → number:date/time-style
  // Section styles kept as raw elements: <style:columns> is a child element of
  // <style:section-properties>, which the attribute-only StyleEntry drops.
  private sectionStyleEls = new Map<string, Element>();
  // Paragraph styles likewise, for the child element <style:tab-stops>.
  // The <style:style> elements themselves, keyed family\0name — the style entries keep
  // only the properties, and style:master-page-name lives on the element.
  private styleEls = new Map<string, Element>();
  private mergedCache = new Map<string, { text: PropMap; para: PropMap; misc: PropMap }>();
  private stylesDoc: Document | null;
  private contentDoc: Document;
  private defaultMaster: string | null = null;
  private namedParagraphNames = new Set<string>();
  private namedTextNames = new Set<string>();
  private namedTableNames = new Set<string>();
  private namedListNames = new Set<string>();
  private hiddenStyles = new Set<string>(); // style:hidden, also as LibreOffice's extension
  private displayNames = new Map<string, string>();

  /** settings.xml GutterAtTop: the page's gutter is inside its top margin. */
  gutterAtTop = false;
  // Tab stops count from the paragraph's indent (TabsRelativeToIndent), not the text margin.
  tabsFromIndent = false;

  constructor(contentDoc: Document, stylesDoc: Document | null) {
    this.stylesDoc = stylesDoc;
    this.contentDoc = contentDoc;
    // Scan order (later wins): styles.xml named → styles.xml automatic →
    // content.xml named → content.xml automatic.
    const containers: Element[] = [];
    for (const doc of [stylesDoc, contentDoc]) {
      if (!doc) continue;
      spellOutSides(doc);
      for (const local of ['styles', 'automatic-styles']) {
        const el = doc.getElementsByTagNameNS(NS.office, local)[0];
        if (el) containers.push(el);
      }
      const fontDecls = doc.getElementsByTagNameNS(NS.office, 'font-face-decls')[0];
      if (fontDecls) this.scanFontFaces(fontDecls);
    }
    for (const c of containers) this.scanContainer(c, c.localName === 'styles');
    // A text frame without a style takes LibreOffice's "Frame" (probed); a file that does not
    // define it gets LibreOffice's built-in one.
    if (!this.styles.has('graphic\0Frame')) {
      this.styles.set('graphic\0Frame', { parent: null, next: null, text: {}, para: {}, misc: { ...LO_FRAME_STYLE } });
      this.namedGraphicNames.add('Frame');
    }
  }

  // Paragraph styles from <office:styles> — the file's named styles (as opposed to the
  // automatic styles, which are direct formatting). Own props only; the chain stays a chain.
  namedParagraphStyles(): Map<string, { parent: string | null; next: string | null; display?: string; text: PropMap; para: PropMap }> {
    const out = new Map<string, { parent: string | null; next: string | null; display?: string; text: PropMap; para: PropMap }>();
    for (const name of this.namedParagraphNames) {
      const entry = this.styles.get(`paragraph\0${name}`);
      // display: only the file's own style:display-name — the caller decodes _20_ itself.
      if (entry) out.set(name, { parent: entry.parent, next: entry.next, display: this.displayNames.get(name), text: entry.text, para: entry.para });
    }
    return out;
  }

  // A style's own style:parent-style-name — the parent the registry gives it in place of
  // the built-in's (collectStyleSheet). Null where the file declares neither.
  styleParent(styleName: string | null, family: 'paragraph' | 'text' = 'paragraph'): string | null {
    return (styleName && this.styles.get(`${family}\0${styleName}`)?.parent) ?? null;
  }

  // The nearest named style in a style's parent chain (an automatic style is direct
  // formatting layered on top of it); null when the chain reaches none.
  namedAncestor(styleName: string | null | undefined, family: 'paragraph' | 'text' | 'table' = 'paragraph'): string | null {
    const named = family === 'text' ? this.namedTextNames : family === 'table' ? this.namedTableNames : this.namedParagraphNames;
    let cur = styleName ?? null;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (named.has(cur)) return cur;
      cur = this.styles.get(`${family}\0${cur}`)?.parent ?? null;
    }
    return null;
  }

  // The list style a paragraph style's named chain carries — numbering the style itself
  // brings, as a heading style does for chapter numbering.
  paraListStyle(styleName: string | null): string | null {
    let cur = this.namedAncestor(styleName);
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const entry = this.styles.get(`paragraph\0${cur}`);
      if (entry?.misc['style:list-style-name']) return entry.misc['style:list-style-name'];
      cur = entry?.parent ?? null;
    }
    return null;
  }

  // The nearest list a paragraph style names, an automatic one's included: "" is none, null not said.
  nearestList(styleName: string | null): string | null {
    const seen = new Set<string>();
    for (let cur = styleName; cur && !seen.has(cur);) {
      seen.add(cur);
      const entry = this.styles.get(`paragraph\0${cur}`), list = entry?.misc['style:list-style-name'];
      if (list != null) return list;
      cur = entry?.parent ?? null;
    }
    return null;
  }

  // The indents a paragraph in a list sets over the list level's: its direct ones, and
  // those of the named styles up to the one bringing `list`, as LibreOffice reads them.
  itemIndents(styleName: string | null, list: string | null): { left: string | null; first: string | null } {
    const out: { left: string | null; first: string | null } = { left: null, first: null };
    const byStyle = !!list && this.paraListStyle(styleName) === list;
    const seen = new Set<string>();
    for (let cur = styleName; cur && !seen.has(cur);) {
      seen.add(cur);
      const entry = this.styles.get(`paragraph\0${cur}`);
      const named = this.namedParagraphNames.has(cur);
      if (!entry || (named && !byStyle)) break;
      out.left ??= entry.para['fo:margin-left'] ?? null;
      out.first ??= entry.para['fo:text-indent'] ?? null;
      if (named && entry.misc['style:list-style-name']) break;
      cur = entry.parent;
    }
    return out;
  }

  // Named text (character) styles from <office:styles>, own props only.
  namedTextStyles(): Map<string, { display?: string; text: PropMap }> {
    const out = new Map<string, { display?: string; text: PropMap }>();
    for (const name of this.namedTextNames) {
      const entry = this.styles.get(`text\0${name}`);
      if (entry) out.set(name, { display: this.displayNames.get(name), text: entry.text });
    }
    return out;
  }

  private scanFontFaces(container: Element): void {
    for (const el of Array.from(container.children)) {
      if (el.namespaceURI !== NS.style || el.localName !== 'font-face') continue;
      const name = el.getAttributeNS(NS.style, 'name');
      if (!name) continue;
      // svg:font-family may be a quoted list: 'Liberation Serif', 'Times New Roman'
      const family = el.getAttributeNS(NS.svg, 'font-family');
      const first = family ? family.split(',')[0].trim().replace(/^['"]|['"]$/g, '') : '';
      if (first) this.fontFaces.set(name, first);
      const cssFamily = first || name;
      // LibreOffice (probed, Linux) substitutes a fixed pitch by a mono face, roman by a
      // serif one and any other or no generic family by a sans one.
      const cls = el.getAttributeNS(NS.style, 'font-pitch') === 'fixed' ? 'mono'
        : el.getAttributeNS(NS.style, 'font-family-generic') === 'roman' ? 'serif' : 'sans';
      if (cls !== 'serif' && !nameFontClass(cssFamily)) this.fontClasses[cssFamily] = cls;
      for (const uri of Array.from(el.getElementsByTagNameNS(NS.svg, 'font-face-uri'))) {
        const href = uri.getAttributeNS(NS.xlink, 'href');
        if (!href) continue;
        const weight = uri.getAttributeNS(NS.loext, 'font-weight') === 'bold' ? 'bold' : 'normal';
        const style = uri.getAttributeNS(NS.loext, 'font-style') === 'italic' ? 'italic' : 'normal';
        this.fontSources.push({ family: cssFamily, href, weight, style });
      }
    }
  }

  // Embedded font binaries (one per <svg:font-face-uri>); importOdt maps href → bytes.
  embeddedFontSources(): readonly EmbeddedFontSource[] {
    return this.fontSources;
  }

  private scanContainer(container: Element, named: boolean): void {
    for (const el of Array.from(container.children)) {
      if (el.namespaceURI === NS.style && el.localName === 'style') {
        const name = el.getAttributeNS(NS.style, 'name');
        const family = el.getAttributeNS(NS.style, 'family');
        if (name && family) this.styles.set(`${family}\0${name}`, entryFromStyleElement(el));
        if (name && named && family === 'graphic') this.namedGraphicNames.add(name);
        if (name && named && (family === 'paragraph' || family === 'text' || family === 'table')) {
          if (family === 'paragraph') this.namedParagraphNames.add(name);
          else if (family === 'table') this.namedTableNames.add(name);
          else this.namedTextNames.add(name);
          const display = el.getAttributeNS(NS.style, 'display-name');
          if (display) this.displayNames.set(name, display);
          if (Array.from(el.attributes).some((a) => a.localName === 'hidden' && a.value === 'true')) this.hiddenStyles.add(`${family}\0${name}`);
        }
        if (name && family === 'section') this.sectionStyleEls.set(name, el);
        if (name && (family === 'paragraph' || family === 'table')) this.styleEls.set(`${family}\0${name}`, el);
      } else if (el.namespaceURI === NS.style && el.localName === 'default-style') {
        const family = el.getAttributeNS(NS.style, 'family');
        if (family) this.defaults.set(family, entryFromStyleElement(el));
      } else if (el.namespaceURI === NS.text && el.localName === 'list-style') {
        const name = el.getAttributeNS(NS.style, 'name');
        if (name) this.listStyles.set(name, el);
        // A list style in <office:styles> is a named one (an automatic style is the
        // direct formatting of one list); its display name decodes like the others'. One
        // with a picture level reads as direct formatting, where a list keeps its picture
        // (LibreOffice names the list styles of a Word file, WWNum1…).
        const picture = Array.from(el.children).some((c) => c.localName === 'list-level-style-image');
        if (name && named && !picture) {
          this.namedListNames.add(name);
          const display = el.getAttributeNS(NS.style, 'display-name');
          if (display) this.displayNames.set(name, display);
        }
      } else if (el.namespaceURI === NS.number
        && ['date-style', 'time-style', 'number-style', 'percentage-style', 'currency-style'].includes(el.localName)) {
        const name = el.getAttributeNS(NS.style, 'name');
        if (name) this.numberStyles.set(name, el);
      }
    }
  }

  // Flattened props along the parent chain (nearest wins), rooted in the
  // family's default style.
  private merged(family: string, name: string): { text: PropMap; para: PropMap; misc: PropMap } {
    const cacheKey = `${family}\0${name}`;
    const hit = this.mergedCache.get(cacheKey);
    if (hit) return hit;

    const chain: StyleEntry[] = [];
    const seen = new Set<string>();
    let cur: string | null = name;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const entry = this.styles.get(`${family}\0${cur}`);
      if (!entry) break;
      chain.push(entry);
      cur = entry.parent;
    }
    // A paragraph style naming no parent sits on Writer's default paragraph style, which
    // is ODF's `Standard` — not the family default-style below it. Skipping it read a
    // text box's paragraphs off LibreOffice's own UI locale, which it writes there.
    if (family === 'paragraph' && !seen.has('Standard')) {
      const std = this.styles.get('paragraph\0Standard');
      if (std) chain.push(std);
    }
    const def = this.defaults.get(family);
    if (def) chain.push(def);

    const result = { text: {} as PropMap, para: {} as PropMap, misc: {} as PropMap };
    const poolDefaults = def?.para ?? {};
    // Apply root-first so nearer definitions overwrite.
    for (const entry of chain.reverse()) {
      const inherited = result.text['fo:font-size'];
      result.text = layerTextProps(result.text, entry.text);
      resolvePercentSize(result.text, inherited);
      result.para = entry === def ? { ...entry.para } : layerParaProps(result.para, entry.para, poolDefaults);
      Object.assign(result.misc, entry.misc);
    }
    this.mergedCache.set(cacheKey, result);
    return result;
  }

  // Effective text props of a paragraph/heading style (runs without character
  // styles inherit these).
  paraTextProps(styleName: string | null): PropMap {
    return styleName ? this.merged('paragraph', styleName).text : (this.defaults.get('paragraph')?.text ?? {});
  }

  // What start and end in fo:text-align resolve against, set by the importer: the page's
  // direction, and whether the file's producer writes the two for the physical edges.
  pageRtl = false;
  physicalEdges = false;

  // The direction of the section being walked, what a paragraph naming none runs in; null
  // is the document's. A named style is always measured against the document's.
  sectionRtl: boolean | null = null;

  // paraProps of a block in the walked section, naming that section's direction where it
  // is not the document's and the block has none.
  blockParaProps(styleName: string | null): PropMap {
    const para = this.paraProps(styleName);
    const wm = para['style:writing-mode'];
    if (this.sectionRtl == null || this.sectionRtl === this.pageRtl || wm === 'rl-tb' || wm === 'lr-tb') return para;
    return { ...para, 'style:writing-mode': this.sectionRtl ? 'rl-tb' : 'lr-tb' };
  }

  // Whether a paragraph with these props runs right to left; "page" and unset inherit.
  paraRtl(para: PropMap): boolean {
    const wm = para['style:writing-mode'];
    return wm === 'rl-tb' || (wm !== 'lr-tb' && this.pageRtl);
  }

  // fo:text-align as the physical edge the editor stores; null where the chain has none.
  textAlign(para: PropMap): string | null {
    const ta = para['fo:text-align'];
    if (ta === 'center' || ta === 'justify' || ta === 'left' || ta === 'right') return ta;
    if (ta !== 'start' && ta !== 'end') return null;
    return (ta === 'start') !== (!this.physicalEdges && this.paraRtl(para)) ? 'left' : 'right';
  }

  // Effective paragraph-layout props (alignment, margins, line-height).
  paraProps(styleName: string | null): PropMap {
    return styleName ? this.merged('paragraph', styleName).para : (this.defaults.get('paragraph')?.para ?? {});
  }

  // Explicitly-set text props of a character (text:span) style chain; layered
  // over the paragraph's by the importer.
  spanTextProps(styleName: string | null): PropMap {
    return styleName ? this.merged('text', styleName).text : {};
  }

  // Graphic-properties of a draw:frame's style (style:wrap, positioning, …).
  graphicProps(styleName: string | null): PropMap {
    return styleName ? this.merged('graphic', styleName).misc : {};
  }

  // A draw:frame's graphic properties. LibreOffice reads an absent style:run-through as
  // "foreground" once a common style is in the chain, and "background" on a lone
  // automatic style or none (probed).
  frameGraphicProps(styleName: string | null): PropMap {
    const gp = this.graphicProps(styleName);
    if (gp['style:run-through'] || !this.hasCommonGraphicStyle(styleName)) return gp;
    return { ...gp, 'style:run-through': 'foreground' };
  }

  // Whether a common style is in a frame's style chain — which also makes a frame without
  // a fill cover what lies behind it, where a lone automatic style shows it (probed).
  hasCommonGraphicStyle(styleName: string | null): boolean {
    const seen = new Set<string>();
    for (let cur = styleName; cur && !seen.has(cur); cur = this.styles.get(`graphic\0${cur}`)?.parent ?? null) {
      if (this.namedGraphicNames.has(cur)) return true;
      seen.add(cur);
    }
    return false;
  }
  private namedGraphicNames = new Set<string>();

  // A frame style's own paragraph properties, which is where its writing mode lives
  // (probed: in the graphic properties LibreOffice drops it).
  graphicParaProps(styleName: string | null): PropMap {
    return styleName ? this.merged('graphic', styleName).para : {};
  }

  // The document's three default languages, read from the base Standard paragraph style
  // (falls back to the paragraph default-style), and which of them is its main one
  // (mainOfSlots). Tags, null where unset.
  documentLanguage(): DocLangs {
    if (!this.docLangs) {
      const langs = langTagsOfProps(this.merged('paragraph', 'Standard').text);
      const text = this.contentDoc.getElementsByTagNameNS(NS.office, 'text')[0]?.textContent ?? '';
      this.docLangs = { ...mainOfSlots(langs, dominantScript(text), COMPLEX_SCRIPT_RE.test(text) && !ASIAN_SCRIPT_RE.test(text)), ...langs };
    }
    return this.docLangs;
  }
  private docLangs: DocLangs | null = null;

  // Automatic hyphenation, from the same style — ODF counts it a text property, and
  // LibreOffice keeps it there rather than document-wide, so that style's value is
  // what "the document hyphenates" means.
  documentHyphenation(): boolean {
    return this.merged('paragraph', 'Standard').text['fo:hyphenate'] === 'true';
  }

  // The text grid of the first page's layout: "line" or "both" lays lines on it, one
  // grid line being the base height plus the ruby line above it.
  lineGrid(): LineGrid {
    const props = this.pageLayoutEl()?.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] ?? null;
    const mode = props?.getAttributeNS(NS.style, 'layout-grid-mode');
    const base = lengthToPt(props?.getAttributeNS(NS.style, 'layout-grid-base-height'));
    if ((mode !== 'line' && mode !== 'both') || !base) return DEFAULT_LINE_GRID;
    const ruby = lengthToPt(props?.getAttributeNS(NS.style, 'layout-grid-ruby-height')) ?? 0;
    return normalizeLineGrid({ on: true, pitchPt: base + ruby });
  }

  // The page-number format, from the page layout of the governing master page.
  // ODF's own default is decimal, which is `1` here.
  pageNumberFormat(pageName: string | null = null): PageNumFormat {
    const props = this.pageLayoutEl(pageName)?.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] ?? null;
    const f = props ? odfNumFormatOf(props) : null;
    const dashed = f === '1' && ['prefix', 'suffix'].every((n) => props?.getAttributeNS(NS.style, `num-${n}`)?.trim() === '-');
    return dashed ? '-1-' : asPageNumFormat(f);
  }

  // The grid every tab past the last custom stop falls on, from the paragraph
  // default-style (Standard may override it). A file that declares none gets ODF's own
  // fallback, which is what LibreOffice renders it at.
  defaultTabInterval(): number {
    return lengthToCm(this.merged('paragraph', 'Standard').para['style:tab-stop-distance']) ?? ODF_IMPLIED_TAB_CM;
  }

  // Resolve a text-props map's font: fo:font-family wins, else style:font-name
  // through the font-face declarations.
  fontFamilyOf(props: PropMap): string | null {
    return this.fontOf(props['fo:font-family'], props['style:font-name']);
  }

  // The asian slot's font (Chinese, Japanese and Korean text), resolved the same way.
  asianFontOf(props: PropMap): string | null {
    return this.fontOf(props['style:font-family-asian'], props['style:font-name-asian']);
  }

  // LibreOffice's OpenType features ride the name after a colon (fontFeaturesOf).
  private fontOf(family: string | undefined, name: string | undefined): string | null {
    const raw = this.rawFontOf(family, name);
    return raw ? splitFontName(raw).family || null : null;
  }

  private rawFontOf(family: string | undefined, name: string | undefined): string | null {
    if (family) return family.split(',')[0].trim().replace(/^['"]|['"]$/g, '') || null;
    if (name) return this.fontFaces.get(name) ?? name;
    return null;
  }

  // The western font name's features and kerning switch ("Liberation Serif:onum&-kern").
  fontFeaturesOf(props: PropMap): { features: string | null; kerning: boolean | null } {
    const raw = this.rawFontOf(props['fo:font-family'], props['style:font-name']);
    return raw ? splitFontName(raw) : { features: null, kerning: null };
  }

  // A table style's raw <style:table-properties> (style:width, fo:margin-*, table:align).
  tableProps(styleName: string | null): PropMap {
    return styleName ? this.merged('table', styleName).misc : {};
  }

  columnWidthCm(styleName: string | null): number | null {
    if (!styleName) return null;
    return lengthToCm(this.merged('table-column', styleName).misc['style:column-width']);
  }

  // style:rel-column-width="21846*" — LibreOffice's proportional column form.
  columnRelWidth(styleName: string | null): number | null {
    if (!styleName) return null;
    const raw = this.merged('table-column', styleName).misc['style:rel-column-width'];
    if (!raw) return null;
    const v = parseFloat(raw);
    return Number.isFinite(v) && v > 0 ? v : null;
  }

  // fo:keep-together="always" on a row: it may not break across pages.
  rowKeepTogether(styleName: string | null): boolean {
    return !!styleName && this.merged('table-row', styleName).misc['fo:keep-together'] === 'always';
  }

  // A row or cell LibreOffice recorded as a whole: its change reads off the text in it.
  recordedLine(family: 'table-row' | 'table-cell', styleName: string | null): boolean {
    return !!styleName && this.merged(family, styleName).misc['loext:text-changes-only'] === 'false';
  }

  // A row's height: style:min-row-height is a minimum, style:row-height an exact height.
  rowHeightCm(styleName: string | null): { cm: number; exact: boolean } | null {
    if (!styleName) return null;
    const misc = this.merged('table-row', styleName).misc;
    const min = lengthToCm(misc['style:min-row-height']);
    if (min != null) return { cm: min, exact: false };
    const exact = lengthToCm(misc['style:row-height']);
    return exact != null ? { cm: exact, exact: true } : null;
  }

  // A cell, row or table style's fo:background-color. null when none/transparent.
  cellBackgroundColor(styleName: string | null, family: 'table-cell' | 'table-row' | 'table' = 'table-cell'): string | null {
    if (!styleName) return null;
    const c = this.merged(family, styleName).misc['fo:background-color'];
    return c && c !== 'transparent' && c !== 'none' ? c : null;
  }

  // The data style a cell style points at (style:data-style-name), which is where a
  // cell's number format lives — the cell element itself carries none.
  cellDataStyle(styleName: string | null): string | null {
    if (!styleName) return null;
    return this.merged('table-cell', styleName).misc['style:data-style-name'] ?? null;
  }

  // A cell style's style:vertical-align, where it is not the ODF default (top).
  cellVerticalAlign(styleName: string | null): 'middle' | 'bottom' | null {
    if (!styleName) return null;
    const v = this.merged('table-cell', styleName).misc['style:vertical-align'];
    return v === 'middle' ? 'middle' : v === 'bottom' ? 'bottom' : null;
  }

  // A cell that keeps its text on one line, or fits it into its width.
  cellOptions(styleName: string | null): { noWrap?: true; fitText?: true } {
    if (!styleName) return {};
    const misc = this.merged('table-cell', styleName).misc;
    return {
      ...(misc['fo:wrap-option'] === 'no-wrap' ? { noWrap: true } : {}),
      ...(misc['style:shrink-to-fit'] === 'true' ? { fitText: true } : {}),
    };
  }

  // A cell's turned text: ODF's tb-rl, or LibreOffice's own loext bt-lr.
  cellTextFlow(styleName: string | null): 'btLr' | 'tbRl' | null {
    if (!styleName) return null;
    const misc = this.merged('table-cell', styleName).misc;
    const v = misc['style:writing-mode'] ?? misc['loext:writing-mode'];
    return v === 'bt-lr' ? 'btLr' : v === 'tb-rl' ? 'tbRl' : null;
  }

  // A cell style's raw fo:border-* values (per-side overriding the fo:border
  // shorthand). Sides the style doesn't declare stay undefined (= no border in ODF).
  cellBorders(styleName: string | null): Partial<Record<'top' | 'right' | 'bottom' | 'left', string>> {
    if (!styleName) return {};
    const misc = this.merged('table-cell', styleName).misc;
    const all = misc['fo:border'];
    const pick = (side: string) => misc[`fo:border-${side}`] ?? all;
    const out: Partial<Record<'top' | 'right' | 'bottom' | 'left', string>> = {};
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const v = pick(side);
      if (v != null) out[side] = v;
    }
    return out;
  }

  // A cell style's diagonal lines (`style:diagonal-tl-br`, `style:diagonal-bl-tr`), raw.
  cellDiagonals(styleName: string | null): { tlbr?: string; bltr?: string } {
    if (!styleName) return {};
    const misc = this.merged('table-cell', styleName).misc;
    return { tlbr: misc['style:diagonal-tl-br'], bltr: misc['style:diagonal-bl-tr'] };
  }

  // A cell style's padding (the cell margin) as [top, right, bottom, left] cm, per-side
  // overriding the fo:padding shorthand. A side nobody declares comes back null.
  cellPadding(styleName: string | null): (number | null)[] {
    if (!styleName) return [null, null, null, null];
    const misc = this.merged('table-cell', styleName).misc;
    const all = misc['fo:padding'];
    return (['top', 'right', 'bottom', 'left'] as const)
      .map((side) => lengthToCm(misc[`fo:padding-${side}`] ?? all));
  }

  listStyle(name: string | null): Element | null {
    return name ? this.listStyles.get(name) ?? null : null;
  }

  namedListStyles(): ReadonlySet<string> {
    return this.namedListNames;
  }

  isHiddenStyle(name: string, family: 'paragraph' | 'text' = 'paragraph'): boolean {
    return this.hiddenStyles.has(`${family}\0${name}`);
  }

  // The named style our export copied under an automatic name for a start of its own.
  listStyleCopied(name: string | null): string | null {
    const of = name?.startsWith('ListOpen') ? this.listStyles.get(name)?.getAttributeNS(NS.style, 'display-name') : null;
    return (of && [...this.listStyles.keys()].find((k) => this.isNamedListStyle(k) && (this.listStyleDisplayName(k) ?? k) === of)) || name;
  }

  // Whether a list style came from <office:styles> — a named Listenformatvorlage
  // rather than one list's direct formatting.
  isNamedListStyle(name: string | null): boolean {
    return !!name && this.namedListNames.has(name);
  }

  // Its display name ("List_20_Number" → the file's own "List Number"), decoded like
  // the paragraph families' — the caller decodes _20_ itself when the file names none.
  listStyleDisplayName(name: string): string | undefined {
    return this.displayNames.get(name);
  }

  // The <number:date-style>/<number:time-style> element a date/time field references.
  numberStyle(name: string | null): Element | null {
    return name ? this.numberStyles.get(name) ?? null : null;
  }

  // Tab stops of a paragraph style, in cm from the left text margin (the origin Word
  // and ODF share). ODF replaces the list rather than merging it, so the nearest
  // declaration in the parent chain wins outright.
  tabStops(styleName: string | null, indentCm: number | null = null): TabStop[] {
    const from = this.tabsFromIndent ? indentCm ?? lengthToCm(this.paraProps(styleName)['fo:margin-left']) ?? 0 : 0;
    const seen = new Set<string>();
    let cur = styleName;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const el = this.styleEls.get(`paragraph\0${cur}`);
      const list = el?.getElementsByTagNameNS(NS.style, 'tab-stops')[0];
      if (list) {
        const out: TabStop[] = [];
        for (const stop of Array.from(list.getElementsByTagNameNS(NS.style, 'tab-stop'))) {
          const pos = lengthToCm(stop.getAttributeNS(NS.style, 'position'));
          if (pos == null) continue;
          const type = stop.getAttributeNS(NS.style, 'type');
          const align: TabAlign = type === 'char' ? 'decimal'
            : type === 'center' || type === 'right' ? type : 'left';
          // The fill character is the leader text; style:leader-style stands in where
          // the file names only the line kind (LibreOffice writes both).
          const leader = stop.getAttributeNS(NS.style, 'leader-text')
            ?? ODF_LEADER[stop.getAttributeNS(NS.style, 'leader-style') ?? ''] ?? null;
          // Point and comma are read off the amounts; any other character is the stop's own.
          const sign = align === 'decimal' ? [...stop.getAttributeNS(NS.style, 'char') ?? ''][0] : undefined;
          out.push({ pos: pos + from, align, leader: normalizeLeader(leader), ...(sign && !/[.,]/.test(sign) ? { sign } : {}) });
        }
        return out;
      }
      cur = this.styles.get(`paragraph\0${cur}`)?.parent ?? null;
    }
    return [];
  }

  // The paragraph style's drop cap (<style:drop-cap>, nearest in the chain): lines,
  // letters (0 the first word), distance in cm and the ODF name of its character style.
  dropCap(styleName: string | null): { lines: number; length: number; distance: number; style: string | null } | null {
    const seen = new Set<string>();
    let cur = styleName;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const el = this.styleEls.get(`paragraph\0${cur}`)?.getElementsByTagNameNS(NS.style, 'drop-cap')[0];
      if (el) {
        const lines = Number(el.getAttributeNS(NS.style, 'lines') ?? 1);
        const len = el.getAttributeNS(NS.style, 'length') ?? '1';
        const length = len === 'word' ? 0 : Number(len);
        if (!(lines >= 2) || !(len === 'word' || length >= 1)) return null;
        return { lines, length, distance: lengthToCm(el.getAttributeNS(NS.style, 'distance')) ?? 0, style: el.getAttributeNS(NS.style, 'style-name') || null };
      }
      cur = this.styles.get(`paragraph\0${cur}`)?.parent ?? null;
    }
    return null;
  }

  // A section style's column layout: { count, gapCm } when it declares more than one
  // column, else null.
  sectionColumns(name: string | null): OdfColumns | null {
    const el = name ? this.sectionStyleEls.get(name) : null;
    const props = el?.getElementsByTagNameNS(NS.style, 'section-properties')[0];
    return this.columnsFrom(props ?? null);
  }

  // A section style's side margins (cm), and what our own export adds where the section
  // has other values than the page it stands on.
  sectionPageValues(name: string | null): { left: number; right: number } & Record<'margin-top' | 'margin-bottom' | 'header-distance' | 'footer-distance', number | null> {
    const el = name ? this.sectionStyleEls.get(name) : null;
    const props = el?.getElementsByTagNameNS(NS.style, 'section-properties')[0];
    const own = (key: string) => lengthToCm(props?.getAttributeNS(NS.edentext, key) ?? null);
    const side = (key: string) => lengthToCm(props?.getAttributeNS(NS.fo, key) ?? null) ?? 0;
    return { left: side('margin-left'), right: side('margin-right'), 'margin-top': own('margin-top'), 'margin-bottom': own('margin-bottom'), 'header-distance': own('header-distance'), 'footer-distance': own('footer-distance') };
  }

  // Column layout of the master page's page layout — Word-produced files put
  // whole-document columns here instead of in a text:section.
  pageColumns(): OdfColumns | null {
    return this.columnsFrom(this.pageLayoutEl()?.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] ?? null);
  }

  // <style:columns> under a properties element: { count, gapCm } when it declares more
  // than one column, else null. The gap falls back to LibreOffice's per-column indent
  // form (first column's fo:end-indent + second's fo:start-indent).
  private columnsFrom(props: Element | null): OdfColumns | null {
    const cols = props?.getElementsByTagNameNS(NS.style, 'columns')[0];
    if (!cols) return null;
    const count = parseInt(cols.getAttributeNS(NS.fo, 'column-count') ?? '', 10);
    if (!Number.isFinite(count) || count <= 1) return null;
    const columnGap = lengthToCm(cols.getAttributeNS(NS.fo, 'column-gap'));
    let gap = columnGap;
    const colEls = Array.from(cols.getElementsByTagNameNS(NS.style, 'column'));
    if (gap == null) {
      if (colEls.length >= 2) {
        const end = lengthToCm(colEls[0].getAttributeNS(NS.fo, 'end-indent')) ?? 0;
        const start = lengthToCm(colEls[1].getAttributeNS(NS.fo, 'start-indent')) ?? 0;
        if (end + start > 0) gap = end + start;
      }
    }
    const gapCm = Math.min(5, Math.max(0, gap ?? 0.5));
    // LibreOffice writes the line as style:column-sep; a width of zero is its "none".
    const sep = cols.getElementsByTagNameNS(NS.style, 'column-sep')[0];
    const separator = !!sep && (lengthToCm(sep.getAttributeNS(NS.style, 'width')) ?? 1) > 0;
    return { count, gapCm: Math.round(gapCm * 100) / 100, separator, widthsIn: (textCm) => relativeWidths(colEls, count, textCm, columnGap) };
  }

  // <text:notes-configuration> per class, plus <style:footnote-sep> off the page
  // layout. Everything the file leaves out keeps the editor's (= LibreOffice's) default.
  noteSettings(): NoteSettings {
    const doc = this.stylesDoc;
    if (!doc) return DEFAULT_NOTE_SETTINGS;
    const out: NoteSettings = {
      footnote: { ...DEFAULT_NOTE_SETTINGS.footnote },
      endnote: { ...DEFAULT_NOTE_SETTINGS.endnote },
      separator: { ...DEFAULT_NOTE_SETTINGS.separator },
    };
    for (const el of Array.from(doc.getElementsByTagNameNS(NS.text, 'notes-configuration'))) {
      const kind: NoteKind = el.getAttributeNS(NS.text, 'note-class') === 'endnote' ? 'endnote' : 'footnote';
      const cls = out[kind];
      const fmt = odfNumFormatOf(el);
      if (fmt === '1' || fmt === 'a' || fmt === 'A' || fmt === 'aa' || fmt === 'AA' || fmt === 'i' || fmt === 'I' || fmt === '01, 02, 03, ...') cls.numFormat = fmt;
      else if (fmt?.startsWith('*')) cls.numFormat = '*';
      // ODF counts from 0, the dialog from the number the first note shows.
      const start = Number(el.getAttributeNS(NS.text, 'start-value'));
      if (Number.isFinite(start)) cls.startAt = Math.max(1, start + 1);
      const restart = el.getAttributeNS(NS.text, 'start-numbering-at');
      if (restart === 'page' || restart === 'chapter' || restart === 'document') cls.restart = restart;
      if (el.getAttributeNS(NS.text, 'footnotes-position') === 'document') cls.position = 'document';
      cls.prefix = el.getAttributeNS(NS.style, 'num-prefix') ?? '';
      cls.suffix = el.getAttributeNS(NS.style, 'num-suffix') ?? '';
      const body = el.getAttributeNS(NS.text, 'default-style-name');
      if (body) cls.bodyStyle = this.displayNames.get(body) ?? body.replace(/_20_/g, ' ');
      const cite = el.getAttributeNS(NS.text, 'citation-style-name');
      if (cite) cls.citationStyle = this.displayNames.get(cite) ?? cite.replace(/_20_/g, ' ');
    }
    const sep = this.pageLayoutEl()?.getElementsByTagNameNS(NS.style, 'footnote-sep')[0];
    if (sep) {
      const num = (v: string | null) => (v == null ? null : lengthToCm(v));
      const width = num(sep.getAttributeNS(NS.style, 'width'));
      if (width != null) out.separator.weightPt = Math.round((width / 2.54) * 72 * 100) / 100;
      const above = num(sep.getAttributeNS(NS.style, 'distance-before-sep'));
      if (above != null) out.separator.spaceAboveCm = Math.round(above * 1000) / 1000;
      const below = num(sep.getAttributeNS(NS.style, 'distance-after-sep'));
      if (below != null) out.separator.spaceBelowCm = Math.round(below * 1000) / 1000;
      const rel = parseFloat(sep.getAttributeNS(NS.style, 'rel-width') ?? '');
      if (Number.isFinite(rel)) out.separator.relWidthPercent = rel;
      const align = sep.getAttributeNS(NS.style, 'adjustment');
      if (align === 'left' || align === 'center' || align === 'right') out.separator.align = align;
      const color = sep.getAttributeNS(NS.style, 'color');
      if (color && /^#[0-9a-fA-F]{6}$/.test(color)) out.separator.color = color;
    }
    return out;
  }

  // The master page governing the document (prefer "Standard", else the first), or a
  // named one — a section past the first points at its own (style:master-page-name).
  private masterPageEl(name: string | null = null): Element | null {
    const doc = this.stylesDoc;
    if (!doc) return null;
    const pages = Array.from(doc.getElementsByTagNameNS(NS.style, 'master-page'));
    const want = name ?? this.defaultMaster;
    if (want) {
      const found = pages.find(p => p.getAttributeNS(NS.style, 'name') === want);
      if (found || name) return found ?? null;
    }
    return pages.find(p => p.getAttributeNS(NS.style, 'name') === 'Standard') ?? pages[0] ?? null;
  }

  // The master page the body actually uses. Page geometry is document-wide, so it has
  // to come from that one: a file whose "Standard" master no paragraph references would
  // otherwise take a geometry — and a header/footer band — no page of it has.
  setDefaultMaster(name: string | null): void {
    this.defaultMaster = name;
  }

  hasMasterPage(name: string | null): name is string {
    return !!name && !!this.masterPageEl(name);
  }

  // The master page a paragraph or table style switches to, walking style:parent-style-name.
  masterPageOf(styleName: string | null, family: 'paragraph' | 'table' = 'paragraph'): string | null {
    const seen = new Set<string>();
    let cur = styleName;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const el = this.styleEls.get(`${family}\0${cur}`);
      // Present but empty is LibreOffice's explicit "no page style change", so it ends
      // the walk instead of letting an ancestor's break through to every child style.
      const name = el?.getAttributeNS(NS.style, 'master-page-name');
      if (name != null) return name || null;
      cur = this.styles.get(`${family}\0${cur}`)?.parent ?? null;
    }
    return null;
  }

  // A page layout's header-/footer-style properties: the zone's band and area.
  private areaProps(layout: Element | null, local: 'header-style' | 'footer-style'): Element | null {
    for (const child of Array.from(layout?.children ?? [])) {
      if (child.namespaceURI === NS.style && child.localName === local) {
        return child.getElementsByTagNameNS(NS.style, 'header-footer-properties')[0] ?? null;
      }
    }
    return null;
  }

  // The header and footer area properties of a master page's layout, where a border or
  // padding frames them (the import's HfFrame); null where none does.
  hfFrameProps(pageName: string | null): { header: Element | null; footer: Element | null } {
    const layout = this.pageLayoutEl(pageName);
    const framed = (local: 'header-style' | 'footer-style') => {
      const props = this.areaProps(layout, local);
      return props && isFramed(props) ? props : null;
    };
    return { header: framed('header-style'), footer: framed('footer-style') };
  }

  private pageLayoutEl(pageName: string | null = null): Element | null {
    const doc = this.stylesDoc;
    const layoutName = this.masterPageEl(pageName)?.getAttributeNS(NS.style, 'page-layout-name');
    if (!doc || !layoutName) return null;
    for (const layout of Array.from(doc.getElementsByTagNameNS(NS.style, 'page-layout'))) {
      if (layout.getAttributeNS(NS.style, 'name') === layoutName) return layout;
    }
    return null;
  }

  // Header/footer of the master page: the content elements, the vertical space the
  // zone occupies below/above the page margin (height + body-side spacing, for the
  // body-margin reconstruction), and whether per-page variants exist.
  masterPageHF(pageName: string | null = null): {
    header: Element | null;
    footer: Element | null;
    headerFirst: Element | null;
    footerFirst: Element | null;
    headerLeft: Element | null;
    footerLeft: Element | null;
    headerExtraCm: number;
    footerExtraCm: number;
    headerBandCm: number;
    footerBandCm: number;
    headerFirstBandCm: number;
    footerFirstBandCm: number;
    footerPadCm: number;
    footerFirstPadCm: number;
    firstPageOnly: boolean;
    restPage: string | null;
    mirrorPair: boolean;
  } {
    const mp = this.masterPageEl(pageName);
    const layout = this.pageLayoutEl(pageName);

    // Match by local name in either namespace: header-first/footer-first are ODF 1.3
    // style: or older LibreOffice loext:, so both producers round-trip.
    const zoneIn = (owner: Element | null, local: string): Element | null => {
      if (!owner) return null;
      for (const child of Array.from(owner.children)) {
        if (child.localName === local && (child.namespaceURI === NS.style || child.namespaceURI === NS.loext)) return child;
      }
      return null;
    };
    // A master page naming a different style:next-style-name governs one page and then
    // hands over — the "different first page" idiom. Its own zones become the first-page
    // variants, the successor's the ones every later page in the section uses.
    const nextName = mp?.getAttributeNS(NS.style, 'next-style-name') ?? null;
    const successor = nextName && nextName !== mp?.getAttributeNS(NS.style, 'name')
      ? this.masterPageEl(nextName)
      : null;
    let rest = successor ?? mp;

    // Two masters naming each other are the left/right pair of a mirrored book, not a
    // hand-over: LibreOffice's own Left Page / Right Page. The right one governs the odd
    // pages, the left one becomes the even variant, and neither ends the section.
    const twin = this.mirrorTwin(rest);
    // The master named here is itself one half of the pair — as opposed to a title page
    // handing over *to* the pair, which really does govern one page only.
    const pair = !!twin && (rest === mp || twin === mp);
    const leftPage = twin
      ? (this.pageUsage(rest) === 'left' ? rest : this.pageUsage(twin) === 'left' ? twin : null)
      : null;
    if (leftPage === rest) rest = twin;
    // A hand-over whose one page shows the very zones its successor runs (the left ones
    // on a left page) opens the section on that side; only other zones make a first page.
    // Style names, a shape's stacking number and a table's name (LibreOffice counts them
    // across the file), a list's link to the one before and a page field's cached value say nothing about it.
    const sig = (el: Element | null) => (el
      ? Array.from(el.childNodes, (n) => new XMLSerializer().serializeToString(n)).join('')
        .replace(/ (?:(?:text|style|draw|table):style-name|draw:text-style-name|draw:z-index|table:name|text:continue-numbering|text:continue-list|xml:id)="[^"]*"/g, '')
        .replace(/(<text:(?:page-number|page-count|chapter)\b[^>]*>)[^<]*/g, '$1')
      : '');
    const sameAsRest = (local: string) => sig(zoneIn(mp, local))
      === sig((this.pageUsage(mp) === 'left' ? zoneIn(rest, `${local}-left`) : null) ?? zoneIn(rest, local));
    const handover = pair || (successor && sameAsRest('header') && sameAsRest('footer')) ? null : successor;

    const zone = (local: string) => zoneIn(rest, local);
    const restLayout = rest && rest !== mp ? this.pageLayoutEl(rest.getAttributeNS(NS.style, 'name')) : layout;
    // Without a first variant of its own, page one shows the running zone: a different
    // first header leaves the footer shared, as LibreOffice shares each zone separately.
    const anyFirst = !!(zoneIn(mp, 'header-first') || zoneIn(mp, 'footer-first'));
    const firstZone = (local: string): Element | null =>
      zoneIn(mp, `${local}-first`) ?? (handover ? zoneIn(mp, local) : anyFirst ? zone(local) : null);
    const bandProps = (local: 'header-style' | 'footer-style', of: Element | null = layout): Element | null =>
      this.areaProps(of, local);
    // The band LibreOffice lays out is max(declared height, zone content + its gap), and
    // the zone's own fo:padding counts on both sides of that content — but a *dynamic*
    // gap is absorbed instead of added, so there the band is max(height, content).
    // Probed at min-height 7.51mm, gap 6.51mm, 12pt lines: false → 11.37 / 21.11 / 35.71
    // for 1 / 3 / 6 lines, true → 7.51 / 14.60 / 29.21.
    // `extraCm` is the part known without laying the zone out; `bandCm` what its content
    // grows by.
    const gapCm = (props: Element, spacingAttr: 'margin-bottom' | 'margin-top'): number =>
      (props.getAttributeNS(NS.style, 'dynamic-spacing') === 'true'
        ? 0 : lengthToCm(props.getAttributeNS(NS.fo, spacingAttr)) ?? 0);
    const extraCm = (local: 'header-style' | 'footer-style', spacingAttr: 'margin-bottom' | 'margin-top'): number => {
      const props = bandProps(local);
      if (!props) return 0;
      const height = lengthToCm(props.getAttributeNS(NS.svg, 'height'))
        ?? lengthToCm(props.getAttributeNS(NS.fo, 'min-height'))
        ?? 0;
      return Math.max(height, gapCm(props, spacingAttr));
    };
    // A framed area keeps its padding and gap itself (`hfFrameProps`), so nothing rides
    // the zone's spacing. The zones a page shows measure against that page's layout.
    const bandCm = (local: 'header-style' | 'footer-style', spacingAttr: 'margin-bottom' | 'margin-top', of: Element | null = layout): number => {
      const props = bandProps(local, of);
      return !props || isFramed(props) ? 0 : gapCm(props, spacingAttr);
    };
    // The padding below a footer's text, the space under its last paragraph (`isFramed`).
    const padCm = (of: Element | null): number => {
      const props = bandProps('footer-style', of);
      return !props || isFramed(props) ? 0 : lengthToCm(props.getAttributeNS(NS.fo, 'padding-bottom')) ?? 0;
    };

    return {
      header: zone('header'),
      footer: zone('footer'),
      headerFirst: firstZone('header'),
      footerFirst: firstZone('footer'),
      // Even-page variant (Word odd/even). ODF header-left = the left (even) page; the
      // left master of a mirrored pair is that variant in full.
      headerLeft: zoneIn(rest, 'header-left') ?? zoneIn(leftPage, 'header'),
      footerLeft: zoneIn(rest, 'footer-left') ?? zoneIn(leftPage, 'footer'),
      headerExtraCm: extraCm('header-style', 'margin-bottom'),
      footerExtraCm: extraCm('footer-style', 'margin-top'),
      headerBandCm: bandCm('header-style', 'margin-bottom', restLayout),
      footerBandCm: bandCm('footer-style', 'margin-top', restLayout),
      headerFirstBandCm: bandCm('header-style', 'margin-bottom'),
      footerFirstBandCm: bandCm('footer-style', 'margin-top'),
      footerPadCm: padCm(restLayout),
      footerFirstPadCm: padCm(layout),
      // Handing over to a successor is itself the "different first page" flag: a title
      // master with no zones of its own leaves page one deliberately blank.
      firstPageOnly: !!handover,
      // The master every page after the first uses — also where their geometry comes from.
      restPage: rest !== mp ? rest?.getAttributeNS(NS.style, 'name') ?? null : null,
      mirrorPair: pair,
    };
  }

  // The side a page style must open on: ODF's style:page-usage right/left, where the
  // master is not one half of a mirrored pair — there the two alternate by themselves
  // and neither forces a blank page.
  pageStartSide(pageName: string | null = null): 'odd' | 'even' | null {
    if (this.masterPageHF(pageName).mirrorPair) return null;
    const usage = this.pageLayoutEl(pageName)?.getAttributeNS(NS.style, 'page-usage');
    return usage === 'right' ? 'odd' : usage === 'left' ? 'even' : null;
  }

  private pageUsage(mp: Element | null): string {
    const name = mp?.getAttributeNS(NS.style, 'name') ?? null;
    return name ? this.pageLayoutEl(name)?.getAttributeNS(NS.style, 'page-usage') ?? '' : '';
  }

  // The master that names this one back through style:next-style-name — the other half
  // of a left/right pair. A one-way chain is the title-page hand-over instead.
  private mirrorTwin(mp: Element | null): Element | null {
    const name = mp?.getAttributeNS(NS.style, 'name');
    const next = mp?.getAttributeNS(NS.style, 'next-style-name');
    if (!name || !next || next === name) return null;
    const twin = this.masterPageEl(next);
    return twin?.getAttributeNS(NS.style, 'next-style-name') === name ? twin : null;
  }

  // Page margins + orientation + format from the master page's layout. With a
  // header/footer the body margin is page margin + zone height + spacing (inverse of
  // the export mapping). Format is matched from fo:page-width/height (fallback A4).
  pageGeometry(pageName: string | null = null): { margins: PageMargins; orientation: Orientation; format: PageFormat; rtl: boolean } | null {
    const props = this.pageLayoutEl(pageName)?.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] ?? null;
    if (!props) return null;

    const hf = this.masterPageHF(pageName);
    // A page border + its fo:padding sit inside the margin and push the text in; the
    // editor keeps text at the margin (like w:pgBorders offsetFrom="text"), so the
    // shrunken ODF margins are read back grown by that inset (inverse of the export).
    const cm = (attr: `margin-${Side}`, fallback: number, extra = 0) => {
      const v = lengthToCm(props.getAttributeNS(NS.fo, attr));
      if (v == null) return fallback;
      return Math.max(0, Math.round((v + extra + this.decorInsetCm(props, attr.slice(7) as Side)) * 100) / 100);
    };
    // A side the file leaves out is LibreOffice's 2cm (probed).
    const margins: PageMargins = {
      top: cm('margin-top', 2, hf.header ? hf.headerExtraCm : 0),
      bottom: cm('margin-bottom', 2, hf.footer ? hf.footerExtraCm : 0),
      // Mirrored: fo:margin-left is the *inner* margin, so an even (left-hand) page
      // swaps the pair. The declared values stay the odd page's, as the file writes them.
      left: cm('margin-left', 2),
      right: cm('margin-right', 2),
    };
    // A page style that is one side of a book mirrors as surely as one marked
    // "mirrored" — but only where the two masters really alternate: style:page-usage
    // ="right" on a single layout is a page that starts on the right, nothing more,
    // and swapping its pair would draw it at the wrong margin (probed).
    const usage = this.pageLayoutEl(pageName)?.getAttributeNS(NS.style, 'page-usage');
    if (usage === 'mirrored' || ((usage === 'left' || usage === 'right') && hf.mirrorPair)) {
      margins.mirrored = true;
      if (usage === 'left') [margins.left, margins.right] = [margins.right, margins.left];
    }
    // LibreOffice's gutter is already inside fo:margin-left (probed), as the model keeps it;
    // under its GutterAtTop setting inside fo:margin-top (probed).
    const gutter = lengthToCm(props.getAttributeNS(NS.loext, 'margin-gutter'));
    const top = this.gutterAtTop && !margins.mirrored;
    if (gutter && gutter > 0 && usage !== 'left') {
      margins.gutter = Math.min(Math.round(gutter * 1000) / 1000, top ? margins.top : margins.left);
      if (top) margins.gutterTop = true;
    }
    const w = pageSideCm(props, 'page-width'), h = pageSideCm(props, 'page-height');
    const fitted = fitMargins(margins, w ?? 21, h ?? 29.7);
    const orientation: Orientation = w != null && h != null && w > h ? 'landscape' : 'portrait';
    const format: PageFormat = w != null && h != null ? pageFormatOf(w, h) : 'A4';
    // style:writing-mode: rl-tb is a right-to-left page — the columns fill from the
    // right and the text's base direction is RTL. The vertical modes are not read.
    const rtl = (props.getAttributeNS(NS.style, 'writing-mode') ?? '').startsWith('rl');
    return { margins: fitted, orientation, format, rtl };
  }

  // A named fill gradient — a <draw:gradient> in styles.xml's office:styles.
  gradient(name: string): Element | null { return this.drawDef('gradient', name); }
  // A picture fill's <draw:fill-image>, defined beside them.
  fillImage(name: string): Element | null { return this.drawDef('fill-image', name); }
  private drawDef(kind: string, name: string): Element | null {
    return Array.from(this.stylesDoc?.getElementsByTagNameNS(NS.draw, kind) ?? [])
      .find((g) => g.getAttributeNS(NS.draw, 'name') === name) ?? null;
  }

  // The document's chapter numbering — one <text:outline-style> in styles.xml.
  outlineStyle(): Element | null {
    return this.stylesDoc?.getElementsByTagNameNS(NS.text, 'outline-style')[0] ?? null;
  }

  // Whether the bibliography numbers its entries — text:bibliography-configuration in
  // office:styles, where both flags of a numbered bibliography live.
  bibliographyNumbered(): boolean {
    const cfg = this.stylesDoc?.getElementsByTagNameNS(NS.text, 'bibliography-configuration')[0];
    return cfg?.getAttributeNS(NS.text, 'numbered-entries') === 'true';
  }

  // What the bibliography configuration puts round a citation; a configuration without
  // a prefix or suffix puts nothing there (probed), none at all square brackets.
  bibliographyBrackets(): { prefix: string; suffix: string } | null {
    const cfg = this.stylesDoc?.getElementsByTagNameNS(NS.text, 'bibliography-configuration')[0];
    return cfg ? { prefix: cfg.getAttributeNS(NS.text, 'prefix') ?? '', suffix: cfg.getAttributeNS(NS.text, 'suffix') ?? '' } : null;
  }

  // The page's own decoration (storage/pageDecor.ts): background and border ride the
  // page layout, the watermark is a fontwork shape in the master page's header —
  // exactly where LibreOffice keeps all three (probed).
  pageDecor(pageName: string | null = null): PageDecor {
    const props = this.pageLayoutEl(pageName)?.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] ?? null;
    const bg = props?.getAttributeNS(NS.fo, 'background-color') ?? null;
    const sides = PAGE_SIDES.map((side) => props && this.decorLine(props, side)) as BorderSides;
    return normalizePageDecor({
      background: bg && bg !== 'transparent' ? bg : null,
      border: props && sides.some(Boolean) ? { ...sides.find(Boolean)!, sides, ...this.borderDistance(props) } : null,
    });
  }

  /** The area between the margins of each page layout the file has. */
  textAreasPt(): { w: number; h: number }[] {
    return Array.from(this.stylesDoc?.getElementsByTagNameNS(NS.style, 'page-layout-properties') ?? [], (p) => {
      const pt = (k: string) => lengthToPt(p.getAttributeNS(NS.fo, k)) ?? 0;
      const between = (size: string, a: string, b: string) => pt(size) - (pt(a) || pt('margin')) - (pt(b) || pt('margin'));
      return { w: between('page-width', 'margin-left', 'margin-right'), h: between('page-height', 'margin-top', 'margin-bottom') };
    });
  }

  /** The watermark shape a header zone holds. */
  watermark(zone: Element | null): Watermark | null {
    const shapes = zone?.getElementsByTagNameNS(NS.draw, 'custom-shape') ?? [];
    const shape = Array.from(shapes).find((s) => s.getAttributeNS(NS.draw, 'name')?.startsWith(WATERMARK_NAME));
    if (!shape) return null;
    const text = (shape.textContent ?? '').trim();
    if (!text) return null;
    const gfx = this.graphicProps(shape.getAttributeNS(NS.draw, 'style-name'));
    const opacity = parseFloat(String(gfx['draw:opacity'] ?? '100'));
    // ODF stores the rotation in radians, counter-clockwise.
    const rot = /rotate\s*\(\s*(-?[\d.eE+-]+)\s*\)/.exec(shape.getAttributeNS(NS.draw, 'transform') ?? '');
    const font = this.merged('paragraph', shape.getAttributeNS(NS.draw, 'text-style-name') ?? '').text['fo:font-family'];
    return {
      text,
      font: typeof font === 'string' ? font.replace(/^['"]|['"]$/g, '') : DEFAULT_WATERMARK.font,
      color: String(gfx['draw:fill-color'] ?? DEFAULT_WATERMARK.color),
      angle: rot ? Math.round((parseFloat(rot[1]) * 180) / Math.PI) : 0,
      transparency: Number.isFinite(opacity) ? Math.round(100 - opacity) : 0,
      ...ownWatermarkSize(...(['width', 'height'].map((k) => lengthToPt(shape.getAttributeNS(NS.svg, k)) ?? 0) as [number, number]), this.textAreasPt().map((a) => a.w)),
    };
  }

  // <text:linenumbering-configuration> in office:styles: one document-wide element, and
  // its absence is what "not numbered" means. LibreOffice omits every attribute at its
  // ODF default, so each one falls back to that (probed).
  lineNumbering(): LineNumbering {
    const cfg = this.stylesDoc?.getElementsByTagNameNS(NS.text, 'linenumbering-configuration')[0] ?? null;
    if (!cfg || cfg.getAttributeNS(NS.text, 'number-lines') === 'false') return DEFAULT_LINE_NUMBERING;
    return normalizeLineNumbering({
      on: true,
      interval: Number(cfg.getAttributeNS(NS.text, 'increment')) || DEFAULT_LINE_NUMBERING.interval,
      distanceCm: cfg.getAttributeNS(NS.edentext, 'offset') === 'auto' ? null
        : lengthToCm(cfg.getAttributeNS(NS.text, 'offset')) ?? DEFAULT_LINE_NUMBERING.distanceCm,
      restart: cfg.getAttributeNS(NS.text, 'restart-on-page') === 'true' ? 'page' : 'continuous',
      countEmpty: cfg.getAttributeNS(NS.text, 'count-empty-lines') !== 'false',
    });
  }

  // Raw page margins (cm) = ODF's edge→zone distance, i.e. the header distance from
  // the top and footer distance from the bottom when a header/footer is present.
  edgeDistancesCm(pageName: string | null = null): { top: number; bottom: number } | null {
    const props = this.pageLayoutEl(pageName)?.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0] ?? null;
    if (!props) return null;
    const room = (pageSideCm(props, 'page-height') ?? 29.7) - 1;
    const cm = (attr: `margin-${Side}`) => {
      const v = lengthToCm(props.getAttributeNS(NS.fo, attr));
      return v == null ? null : Math.min(room, Math.max(0, Math.round((v + this.decorInsetCm(props, attr.slice(7) as Side)) * 100) / 100));
    };
    return { top: cm('margin-top') ?? 1.25, bottom: cm('margin-bottom') ?? 1.25 };
  }

  // The page border's line on one side: '<width> <style> <color>', the shorthand a paragraph
  // border uses. Null without one.
  private decorLine(props: Element, side: Side): BorderSide | null {
    const border = props.getAttributeNS(NS.fo, `border-${side}`) ?? props.getAttributeNS(NS.fo, 'border');
    const [width, style, color] = border?.trim().split(/\s+/) ?? [];
    const widthPt = /^(?:none|hidden)$/.test(style ?? '') ? 0 : lengthToPt(width ?? '') ?? 0;
    return widthPt > 0 ? { widthPt, color: color ?? '#000000', line: borderLineOf(style) } : null;
  }

  // Border width + padding on one side: the amount ODF pushed the text in past the declared
  // margin (pageGeometry adds it back). The padding counts without a line too (measured).
  private decorInsetCm(props: Element, side: Side): number {
    return this.decorPaddingCm(props, side) + ((this.decorLine(props, side)?.widthPt ?? 0) * 2.54) / 72;
  }

  // LibreOffice writes a negative padding for a border the text reaches past, and lays out 0.
  private decorPaddingCm(props: Element, side: Side): number {
    return Math.max(0, lengthToCm(props.getAttributeNS(NS.fo, `padding-${side}`)) ?? lengthToCm(props.getAttributeNS(NS.fo, 'padding')) ?? 0);
  }

  // A page border's distances and what they are measured from. ODF knows only the text, so the
  // export's own attribute says the rest: one or four from the page's edge, or four after
  // "text". Else paddings differing under one margin all round are the edge's (LibreOffice).
  private borderDistance(props: Element): Pick<PageBorder, 'paddingCm' | 'paddings' | 'from'> {
    const own = (props.getAttributeNS(NS.edentext, 'border-distance') ?? '').split(/\s+/).filter(Boolean);
    const from = own[0] === 'text' ? undefined : 'page';
    const said = own.slice(from ? 0 : 1).map((v) => lengthToCm(v));
    if (said.length === 4 && said.every((v) => v != null)) return { paddingCm: said[0]!, paddings: said as BorderPaddings, from };
    if (from && said[0] != null) return { paddingCm: said[0], from };
    // A side without a line says nothing about them.
    const drawn = PAGE_SIDES.filter((side) => this.decorLine(props, side));
    const pads = drawn.map((side) => this.decorPaddingCm(props, side));
    const edges = drawn.map((side) => lengthToCm(props.getAttributeNS(NS.fo, `margin-${side}`)) ?? 0);
    const far = Math.max(...edges), uneven = Math.max(...pads) - Math.min(...pads) > 0.01;
    if (uneven && edges.every((e, i) => far - e < 0.01 || pads[i] < 0.01)) return { paddingCm: far, from: 'page' };
    return { paddingCm: pads[0] ?? 0, ...(uneven ? { paddings: PAGE_SIDES.map((side) => this.decorPaddingCm(props, side)) as BorderPaddings } : {}) };
  }

  /** A master page's border. One on only the first page of a master that hands over to
   *  another, or on only the pages after it, says which; where both have one, `page` picks. */
  pageBorder(pageName: string | null, page: 'first' | 'rest'): PageBorder | null {
    const { restPage, mirrorPair } = this.masterPageHF(pageName);
    const first = this.pageDecor(pageName).border;
    if (!restPage || mirrorPair) return restPage && page === 'rest' ? this.pageDecor(restPage).border : first;
    const rest = this.pageDecor(restPage).border;
    if (first && rest) return page === 'first' ? first : rest;
    return first ? { ...first, pages: 'first' } : rest && { ...rest, pages: 'rest' };
  }
}

// Whether a zone's area draws a border or insets its content by a padding. One below a
// footer's text alone is the space under its last paragraph, as the export writes it.
function isFramed(props: Element): boolean {
  const attr = (name: string) => props.getAttributeNS(NS.fo, name);
  const sides = ['top', 'right', 'bottom', 'left'];
  const border = (v: string | null) => !!v && !/^(none|hidden)$|\b(none|hidden)\b|^0\w*\s/.test(v.trim());
  const pad = (v: string | null) => !!v && parseFloat(v) > 0;
  const below = props.parentElement?.localName === 'footer-style' && endsInText(props.parentElement.parentElement);
  return border(attr('border')) || sides.some((s) => border(attr(`border-${s}`)))
    || pad(attr('padding')) || sides.some((s) => (s !== 'bottom' || !below) && pad(attr(`padding-${s}`)))
    || /^#[0-9a-f]{6}$/i.test(attr('background-color') ?? '');
}

// Whether every footer on a page layout ends in a paragraph, a heading or a list.
function endsInText(layout: Element | null): boolean {
  const name = layout?.getAttributeNS(NS.style, 'name');
  return Array.from(layout?.ownerDocument.getElementsByTagNameNS(NS.style, 'master-page') ?? [])
    .filter((m) => m.getAttributeNS(NS.style, 'page-layout-name') === name)
    .flatMap((m) => Array.from(m.children).filter((c) => c.localName.startsWith('footer')))
    .every((z) => !z.lastElementChild || zoneTail(z) !== null);
}

/** The paragraph or heading a zone ends in, a list's last one too; null where it ends otherwise. */
export function zoneTail(zone: Element): Element | null {
  let last = zone.lastElementChild;
  while (last?.namespaceURI === NS.text && /^list(-item)?$/.test(last.localName)) last = last.lastElementChild;
  return last?.namespaceURI === NS.text && /^[ph]$/.test(last.localName) ? last : null;
}
