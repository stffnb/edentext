// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The last step of the DOCX save: the table styles an opened file defined go back into it
// (utils/docxTableStyles.ts), its tables name theirs again, and a cell states only what its
// style does not. A table whose cells would not read back the same keeps all it states.

import {
  cellBorderSide, cellMarginsCm, cellOwnMargins, cellVAlign, condAreasFor, condFill, docxBorderAttr, docxLookFlags, fc, footAreas, marginAreas, shadingFill, sideEl, styleRowFlag,
  type CellSide, type CondArea, type GridBox,
} from '../import/docxTableAreas';
import { applyTabs, DocxStyles, mergeRunProps, parseRunProps, readSpacing, W, wVal, type ParaSpacing, type RunProps } from '../import/docxStyles';
import { formatTabStops } from '../editor/extensions/tabStops';
import { isThemeEntry } from '../utils/docxTheme';
import { carriedTableStyle, statedProps, type CarriedTableStyle } from '../utils/docxTableStyles';
import { BY_STYLE } from '../utils/docxTableRaw';
import { ASIAN_SCRIPT_RE, COMPLEX_SCRIPT_RE } from '../utils/script';

/** What a table's w:tblStyle says until this step runs: this, and the id its style had. */
export const TABLE_STYLE_LINK = 'carried-table-style:';

/** The ids of the carried table styles by name: no name twice, none the registry has. */
export function carriedStyleIds(entries: readonly string[], own: Record<string, unknown> | undefined): Map<string, string> {
  const out = new Map<string, string>(), twice = new Set<string>();
  for (const style of entries.map(carriedTableStyle)) {
    if (!style || own?.[style.name]) continue;
    if (out.has(style.name)) twice.add(style.name);
    out.set(style.name, style.id);
  }
  for (const name of twice) out.delete(name);
  return out;
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const plainText = (v: string) => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// The importer's note of what a table or row took from its style, gone when this step is done.
const INHERITED = new RegExp(`<w:${BY_STYLE} w:val="([^"]*)"/>`, 'g');

// ---- the definitions ------------------------------------------------------------

const THEME_ATTRS = / w:(?:themeColor|themeTint|themeShade|themeFill\w*|asciiTheme|hAnsiTheme|eastAsiaTheme|cstheme)="[^"]*"/g;
const FACTORY = /<w:style w:type="table"[^>]*? w:styleId="TableNormal"[^>]*>.*?<\/w:style>/s;
const DEFAULT_FLAG = / w:default="(?:1|true|on)"/;
// Whether a default table style says no more than the cell margins: the tables here that
// name no style state theirs themselves.
const isPlainDefault = (xml: string) => !/<w:(?:pPr|rPr|tcPr|trPr|tblStylePr)>/.test(xml)
  && !/<w:tblPr>./.test(xml.replace(/<w:tblCellMar>.*?<\/w:tblCellMar>/s, '').replace(/<w:tblInd(?=[^>]* w:w="0")[^>]*\/>/, '').replace('<w:tblPr></w:tblPr>', ''));

function withDefinitions(stylesXml: string, styles: CarriedTableStyle[], themed: boolean): { xml: string; ids: Map<string, string> } {
  const base = styles.find((s) => DEFAULT_FLAG.test(s.xml.slice(0, s.xml.indexOf('>'))));
  const plain = base && isPlainDefault(base.xml) ? base : null;
  let xml = plain ? stylesXml.replace(FACTORY, '') : stylesXml;
  const ids = new Map<string, string>(plain ? [[plain.id, 'TableNormal']] : []);
  const taken = new Set([...xml.matchAll(/ w:styleId="([^"]*)"/g)].map((m) => m[1]));
  if (plain) taken.add('TableNormal');
  const names = new Set([...xml.matchAll(/<w:style w:type="table".*?<w:name w:val="([^"]*)"/gs)].map((m) => m[1].toLowerCase()));
  const free = (set: Set<string>, want: string, sep: string) => {
    let out = want;
    for (let n = 1; set.has(out.toLowerCase()) || set.has(out); n++) out = `${want}${sep}${n}`;
    set.add(out);
    return out;
  };
  for (const s of styles) if (s !== plain && !ids.has(s.id)) ids.set(s.id, free(taken, s.id, ''));
  const defs = styles.map((s) => {
    // LibreOffice drops a style without a name; its id is one.
    const named = s.xml.includes('<w:name ') ? s.xml : s.xml.replace('>', () => `><w:name w:val="${esc(s.name)}"/>`);
    let def = named.replace(/ w:styleId="[^"]*"/, () => ` w:styleId="${esc(ids.get(s.id)!)}"`)
      .replace(/<w:basedOn w:val="([^"]*)"\/>/, (_m, id: string) => (ids.has(plainText(id)) ? `<w:basedOn w:val="${esc(ids.get(plainText(id))!)}"/>` : ''))
      .replace(/<w:name w:val="([^"]*)"\/>/, (_m, name: string) => `<w:name w:val="${free(names, name, ' ')}"/>`);
    if (s !== plain) def = def.replace(DEFAULT_FLAG, '');
    // Some writers give whole twips a fraction, which the schema has not.
    def = def.replace(/( w:w="-?\d+)\.\d+(?=")/g, '$1');
    return themed ? def : def.replace(THEME_ATTRS, '');
  });
  xml = xml.replace('</w:styles>', () => `${defs.join('')}</w:styles>`);
  return { xml, ids };
}

// ---- markup by position ---------------------------------------------------------

// An element of a part, by the places of its tags in the text.
type Tag = { name: string; start: number; open: number; close: number; end: number; kids: Tag[] };
const TAG = /<(\/?)([\w:.-]+)(?:"[^"]*"|'[^']*'|[^>"'])*?(\/?)>/g;

function tagsOf(xml: string): Tag[] {
  const root: Tag = { name: '', start: 0, open: 0, close: xml.length, end: xml.length, kids: [] };
  const open = [root];
  for (const m of xml.matchAll(TAG)) {
    const at = m.index, end = at + m[0].length, top = open[open.length - 1];
    if (m[1]) {
      if (top.name !== m[2]) throw new Error('unbalanced markup');
      top.close = at;
      top.end = end;
      open.pop();
    } else {
      const tag: Tag = { name: m[2], start: at, open: end, close: end, end, kids: [] };
      top.kids.push(tag);
      if (!m[3]) open.push(tag);
    }
  }
  if (open.length > 1) throw new Error('unbalanced markup');
  return root.kids;
}
const kid = (tag: Tag, name: string) => tag.kids.find((k) => k.name === name);
// Rows and cells may stand in a content control or another wrapper.
const through = (tag: Tag, name: string): Tag[] => tag.kids.flatMap((k) => (k.name === name ? [k] : /^w:(?:sdt|sdtContent|customXml|ins|del|moveFrom|moveTo)$/.test(k.name) ? through(k, name) : []));

type Edit = { start: number; end: number; text: string };
type Part = { xml: string; ns: string; edits: Edit[] };
const textOf = (part: Part, tag: Tag | undefined) => (tag ? part.xml.slice(tag.start, tag.end) : '');

// ---- properties -----------------------------------------------------------------

const RPR_ORDER = ('rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs '
  + 'highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath').split(' ');
const PPR_ORDER = ('pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct '
  + 'autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle '
  + 'rPr sectPr pPrChange').split(' ');
const TCPR_ORDER = 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark'.split(' ');

type Prop = { name: string; xml: string };
const propsOf = (xml: string): Prop[] => (tagsOf(xml)[0]?.kids ?? []).map((k) => ({ name: k.name, xml: xml.slice(k.start, k.end) }));
const wrap = (name: string, props: Prop[]) => (props.length ? `<${name}>${props.map((p) => p.xml).join('')}</${name}>` : '');
// Marks of insertion and deletion lead a paragraph mark's w:rPr, what is not listed ends one.
function place(props: Prop[], name: string, xml: string, order: string[]): void {
  const at = props.findIndex((p) => p.name === `w:${name}`);
  if (at >= 0) { props[at] = { name: `w:${name}`, xml }; return; }
  const rank = (p: Prop) => (/^w:(?:ins|del|moveFrom|moveTo)$/.test(p.name) ? -1 : order.includes(p.name.slice(2)) ? order.indexOf(p.name.slice(2)) : order.length);
  const next = props.findIndex((p) => rank(p) > order.indexOf(name));
  props.splice(next < 0 ? props.length : next, 0, { name: `w:${name}`, xml });
}
const themeAttrs = (xml: string) => (xml.match(THEME_ATTRS) ?? []).sort().join('').toUpperCase();
// A mark's w:rFonts with the theme links of the text's, where both name the same fonts.
function withFontLinks(mark: string, text: string | undefined): string {
  const linked = /<w:rFonts[^>]*>/.exec(text ?? '')?.[0];
  return linked ? mark.replace(/<w:rFonts[^>]*>/, (own) => (own === linked.replace(THEME_ATTRS, '') ? linked : own)) : mark;
}
const attrsText = (el: Element | null | undefined) => el && Array.from(el.attributes).map((a) => `${a.localName}=${a.value}`).filter((a) => !/^space=/.test(a)).sort().join(' ');

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// A run property as what it draws, for each name that states it.
type RunLook = { eff: RunProps; styles: DocxStyles };
const fontOf = ({ eff, styles }: RunLook) => eff.font ?? styles.themeFont(eff.fontTheme ?? 'minor');
type Scripts = { complex: boolean; asian: boolean };
const RUN_LOOK: Record<string, (r: RunLook, s: Scripts) => unknown> = {
  b: ({ eff }) => !!eff.bold, i: ({ eff }) => !!eff.italic,
  bCs: ({ eff }, s) => s.complex && !!eff.boldCs, iCs: ({ eff }, s) => s.complex && !!eff.italicCs,
  szCs: ({ eff }, s) => s.complex && eff.sizeCsHalfPt,
  caps: ({ eff }) => eff.caps || false, smallCaps: ({ eff }) => eff.caps || false,
  strike: ({ eff }) => [!!eff.strike, !!eff.doubleStrike], dstrike: ({ eff }) => [!!eff.strike, !!eff.doubleStrike],
  outline: ({ eff }) => !!eff.outline, shadow: ({ eff }) => !!eff.shadow, vanish: ({ eff }) => !!eff.hidden,
  emboss: ({ eff }) => eff.relief ?? 'none', imprint: ({ eff }) => eff.relief ?? 'none',
  color: ({ eff }) => (eff.color ?? 'auto').toUpperCase(),
  spacing: ({ eff }) => eff.spacingTwip ?? 0, w: ({ eff }) => eff.scalePct ?? 100, kern: ({ eff }) => eff.kernHalfPt ?? 0, position: ({ eff }) => eff.positionPt ?? 0,
  sz: ({ eff }) => eff.sizeHalfPt,
  highlight: ({ eff }) => [eff.hlFill ?? 'auto', eff.shdFill ?? 'auto'], shd: ({ eff }) => [eff.hlFill ?? 'auto', eff.shdFill ?? 'auto'],
  u: ({ eff }) => (eff.underline ? [eff.underlineVal, eff.underlineColor?.toUpperCase()] : false),
  bdr: ({ eff }) => (/^(?:none|nil)$/.test(eff.bdr?.getAttributeNS(W, 'val') ?? 'none') ? null : attrsText(eff.bdr)),
  vertAlign: ({ eff }) => eff.vertAlign ?? 'baseline', em: ({ eff }) => eff.emphasis || false, effect: ({ eff }) => eff.animation ?? 'none',
  rFonts: (r) => [fontOf(r), r.eff.fontEastAsia ?? fontOf(r), r.eff.fontCs ?? fontOf(r)],
};
// The element that states a look over one the table style brings; null where none can.
function runProperty(name: string, eff: RunProps, styles: DocxStyles): string | null {
  const flag = (on: unknown) => `<w:${name}${on ? '' : ' w:val="0"'}/>`, val = (v: unknown) => `<w:${name} w:val="${v}"/>`;
  switch (name) {
    case 'b': return flag(eff.bold);
    case 'i': return flag(eff.italic);
    case 'bCs': return flag(eff.boldCs);
    case 'iCs': return flag(eff.italicCs);
    case 'caps': return flag(eff.caps === 'uppercase');
    case 'smallCaps': return flag(eff.caps === 'smallCaps');
    case 'strike': return flag(eff.strike && !eff.doubleStrike);
    case 'dstrike': return flag(eff.doubleStrike);
    case 'outline': return flag(eff.outline);
    case 'shadow': return flag(eff.shadow);
    case 'vanish': return flag(eff.hidden);
    case 'emboss': return flag(eff.relief === 'embossed');
    case 'imprint': return flag(eff.relief === 'engraved');
    case 'color': return val(eff.color ?? 'auto');
    case 'spacing': return val(eff.spacingTwip ?? 0);
    case 'w': return val(eff.scalePct ?? 100);
    case 'kern': return val(eff.kernHalfPt ?? 0);
    case 'position': return val(Math.round((eff.positionPt ?? 0) * 2));
    case 'sz': return eff.sizeHalfPt ? val(eff.sizeHalfPt) : null;
    case 'szCs': return eff.sizeCsHalfPt ? val(eff.sizeCsHalfPt) : null;
    case 'highlight': return eff.hlFill && eff.hlFill !== 'auto' ? null : val('none');
    case 'shd': return `<w:shd w:val="clear" w:color="auto" w:fill="${eff.shdFill ?? 'auto'}"/>`;
    case 'u': return eff.underline ? `<w:u w:val="${eff.underlineVal ?? 'single'}"${eff.underlineColor ? ` w:color="${eff.underlineColor}"` : ''}/>` : val('none');
    case 'bdr': return eff.bdr ? null : val('nil');
    case 'vertAlign': return val(eff.vertAlign ?? 'baseline');
    case 'em': return eff.emphasis ? null : val('none');
    case 'effect': return val(eff.animation ?? 'none');
    case 'rFonts': {
      const font = eff.font ?? styles.themeFont(eff.fontTheme ?? 'minor');
      if (!font || /["<&]/.test(font + (eff.fontEastAsia ?? '') + (eff.fontCs ?? ''))) return null;
      return `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${eff.fontEastAsia ?? font}" w:cs="${eff.fontCs ?? font}"/>`;
    }
    default: return null;
  }
}

const isOn = (el: Element) => !/^(?:0|false|off)$/.test(wVal(el) ?? '');
const FLAGS = { keepNext: 'paragraphKeepNext', keepLines: 'paragraphKeepLines', pageBreakBefore: 'paragraphPageBreakBefore',
  widowControl: 'paragraphWidowControl', contextualSpacing: 'paragraphContextualSpacing', bidi: 'paragraphBidi' } as const;
const SPACING = [['before', '0'], ['after', '0'], ['line', '240']] as const;
const EDGES = ['top', 'left', 'bottom', 'right', 'between', 'bar'];

// ---- one table ------------------------------------------------------------------

type View = { styles: DocxStyles; tabs: string[]; baseSize: boolean; para: Set<string>; run: Set<string>; themes: Map<string, Set<string>> };
class Unequal extends Error {}

class Linker {
  private els = new Map<string, Element>();
  private runs = new Map<string, string>();
  private views = new Map<string, View>();
  private defs = new Map<string, Element>();
  private sizes: boolean; // whether text of the default style must state its size (placeSize)
  private styles: DocxStyles;
  constructor(stylesDoc: Document, theme: Document | null, private yields: boolean, private toText: boolean, private ids: Map<string, string>) {
    this.styles = new DocxStyles(stylesDoc, null, theme);
    for (const s of Array.from(stylesDoc.getElementsByTagNameNS(W, 'style'))) this.defs.set(s.getAttributeNS(W, 'styleId') ?? '', s);
    this.sizes = this.styles.paragraphRun(null).sizeHalfPt !== this.styles.defaultSizeHalfPt;
  }

  // A property list as an element, each text once.
  private el(part: Part, xml: string): Element | null {
    if (!xml) return null;
    let el = this.els.get(xml);
    if (!el) {
      const doc = new DOMParser().parseFromString(`<x${part.ns}>${xml}</x>`, 'application/xml');
      if (!doc.documentElement.firstElementChild || doc.getElementsByTagName('parsererror').length) throw new Unequal();
      this.els.set(xml, el = doc.documentElement.firstElementChild);
    }
    return el;
  }

  private view(styleId: string, areas: CondArea[]): View {
    const key = `${styleId} ${areas.map((a) => a.el.getAttributeNS(W, 'type')).join()}`;
    let view = this.views.get(key);
    if (!view) {
      const layers = areas.map((a) => a.el), seen = new Set<string>();
      for (let id: string | null = styleId; id && !seen.has(id); id = this.styles.styleBasedOn(id)) {
        seen.add(id);
        const def = this.defs.get(id);
        if (def) layers.push(def);
      }
      const themes = new Map<string, Set<string>>();
      for (const layer of layers) for (const rPr of [fc(layer, 'rPr')]) for (const el of Array.from(rPr?.children ?? [])) {
        const link = themeAttrs(Array.from(el.attributes).map((a) => ` w:${a.localName}="${a.value}"`).join(''));
        themes.set(el.localName, (themes.get(el.localName) ?? new Set()).add(link));
      }
      const stated = (name: string) => new Set(statedProps(layers.map((l) => fc(l, name))).map((n) => n.split('.')[0]));
      const sized = layers.map((l) => !!fc(fc(l, 'rPr'), 'sz')), based = areas.length + 1;
      const baseSize = !sized.slice(0, based).includes(true) && sized.includes(true);
      const tabs = layers.flatMap((l) => Array.from(fc(fc(l, 'pPr'), 'tabs')?.children ?? []).map((t) => t.getAttributeNS(W, 'pos') ?? ''));
      this.views.set(key, view = { baseSize, tabs: [...new Set(tabs)], styles: this.styles.inTableStyle(styleId, areas.map((a) => a.el), this.yields), para: stated('pPr'), run: stated('rPr'), themes });
    }
    return view;
  }

  // A run's (or paragraph mark's) w:rPr without what the view gives it, and with what it takes back.
  // `text`: a mark's own text ('' for none), whose formatting it may share with the style.
  private run(part: Part, view: View, pStyle: string | null, xml: string, scripts: Scripts, text?: string): string {
    const key = [this.keyOf(view), pStyle, scripts.complex, scripts.asian, text ?? '\0', xml].join('\u0001');
    const done = this.runs.get(key);
    if (done !== undefined) return done;
    const props = xml ? propsOf(xml) : [];
    const look = (styles: DocxStyles, list: Prop[]): RunLook => {
      const own = this.el(part, wrap('w:rPr', list)), rStyle = fc(own, 'rStyle');
      return { styles, eff: mergeRunProps(mergeRunProps(styles.paragraphRun(pStyle), styles.styleOwn(rStyle ? wVal(rStyle) : null)), parseRunProps(own)) };
    };
    const stated = [...props];
    const target = look(this.styles, props), names = [...view.run].filter((n) => RUN_LOOK[n]);
    // A complex pair goes with its western one where the text has no use for it.
    const pairs: Record<string, string> = { bCs: 'b', iCs: 'i', szCs: 'sz' };
    const differs = (n: string, r: RunLook) => !same(RUN_LOOK[n](r, scripts), RUN_LOOK[n](target, scripts));
    for (const p of [...props]) {
      const n = p.name.slice(2), rest = props.filter((o) => o !== p);
      if (!names.includes(n) && !(names.includes(pairs[n]) && !scripts.complex && !rest.some((o) => o.name === `w:${pairs[n]}`))) continue;
      const link = themeAttrs(p.xml);
      if (link && !view.themes.get(n)?.has(link)) continue;
      const without = look(view.styles, rest);
      if (names.every((o) => !differs(o, without) || differs(o, look(view.styles, props)))) props.splice(props.indexOf(p), 1);
    }
    const shared = text === undefined ? null : look(view.styles, text ? propsOf(text) : []);
    const own = (p: Prop) => { const n = p.name.slice(2); return n in RUN_LOOK && n !== 'rFonts' && !same(RUN_LOOK[n](target, scripts), RUN_LOOK[n](shared!, scripts)); };
    // The mark of an empty paragraph shows by its height alone; one with formatting other than its text's states all of it.
    const shares = (n: string, now: RunLook) => !!shared && !(text && stated.some(own)) && !(text === '' && /^(?:sz|szCs|rFonts|vanish)$/.test(n)) && same(RUN_LOOK[n](now, scripts), RUN_LOOK[n](shared, scripts));
    for (const n of names) {
      const now = look(view.styles, props);
      if (!differs(n, now) || shares(n, now)) continue;
      const said = runProperty(n, target.eff, this.styles);
      if (said) place(props, n, said, RPR_ORDER);
    }
    if (!text) this.placeSize(view, pStyle, props, target);
    const cs = target.eff.sizeCsHalfPt, has = (n: string) => props.some((p) => p.name === `w:${n}`);
    if (cs && has('sz') && !has('szCs')) place(props, 'szCs', `<w:szCs w:val="${cs}"/>`, RPR_ORDER);
    const now = look(view.styles, props);
    if (names.some((n) => differs(n, now) && !shares(n, now))) throw new Unequal();
    const out = wrap('w:rPr', props);
    this.runs.set(key, out);
    return out;
  }
  // LibreOffice gives text of the default paragraph style in a table with a style the size of
  // docDefaults (12pt here) over what the default style or the table style's base states: the run says it.
  private placeSize(view: View, pStyle: string | null, props: Prop[], { eff, styles }: RunLook): void {
    const def = styles.defaultParagraphStyle(), size = eff.sizeHalfPt;
    if (!size || (pStyle ?? def) !== def || size === styles.defaultSizeHalfPt || props.some((p) => p.name === 'w:sz')) return;
    if (view.baseSize || styles.paragraphRun(def).sizeHalfPt === size) place(props, 'sz', `<w:sz w:val="${size}"/>`, RPR_ORDER);
  }
  private viewKeys = new Map<View, number>();
  private keyOf(view: View): number {
    if (!this.viewKeys.has(view)) this.viewKeys.set(view, this.viewKeys.size);
    return this.viewKeys.get(view)!;
  }

  // What the paragraph properties a table style may state come to.
  private paraLook(styles: DocxStyles, pStyle: string | null, own: Element | null): Record<string, unknown> {
    const id = pStyle ?? styles.defaultParagraphStyle(), ind = fc(own, 'ind');
    const at = (...names: string[]) => { for (const n of names) { const v = parseInt(ind?.getAttributeNS(W, n) ?? '', 10); if (Number.isFinite(v)) return v; } return null; };
    const hanging = at('hanging'), jc = fc(own, 'jc');
    const align = jc ? wVal(jc) : styles.paragraphAlign(pStyle), shd = fc(own, 'shd');
    const sp: ParaSpacing = { ...styles.paragraphSpacing(pStyle), ...(fc(own, 'spacing') ? readSpacing(fc(own, 'spacing')!) : {}) };
    const tabs = styles.paragraphTabs(id), ownTabs = fc(own, 'tabs');
    const boxes = [fc(own, 'pBdr'), ...styles.paragraphBorders(id)];
    return {
      ...Object.fromEntries(Object.entries(FLAGS).map(([n, read]) => [n, !!(fc(own, n) ? isOn(fc(own, n)!) : styles[read](id))])),
      jc: align === 'start' || !align ? 'left' : align === 'end' ? 'right' : align,
      before: [sp.before ?? 0, !!sp.beforeAuto], after: [sp.after ?? 0, !!sp.afterAuto], line: [sp.line ?? 240, sp.lineRule ?? 'auto'],
      ind: [at('left', 'start') ?? styles.styleIndentTwip(id) ?? 0, at('right', 'end') ?? styles.styleRightTwip(id) ?? 0,
        hanging != null ? -hanging : at('firstLine') ?? styles.styleFirstLineTwip(id) ?? 0],
      shd: shadingFill(shd ?? styles.paragraphShading(id)) ?? null,
      pBdr: EDGES.map((side) => { const el = boxes.map((b) => fc(b, side)).find(Boolean); return /^(?:none|nil)$/.test(el ? wVal(el) ?? 'none' : 'none') ? null : attrsText(el); }),
      tabs: formatTabStops(ownTabs ? applyTabs(tabs, ownTabs) : tabs) ?? '',
    };
  }

  private paragraph(part: Part, view: View, pStyle: string | null, props: Prop[]): Prop[] {
    const look = (styles: DocxStyles, list: Prop[]) => this.paraLook(styles, pStyle, this.el(part, wrap('w:pPr', list.filter((p) => p.name !== 'w:rPr' && p.name !== 'w:pPrChange'))));
    const target = look(this.styles, props), numbered = props.some((p) => p.name === 'w:numPr') || !!this.styles.styleNumPr(pStyle);
    const names = [...view.para].flatMap((n) => (n === 'spacing' ? ['before', 'after', 'line'] : n === 'ind' && numbered ? [] : n in target ? [n] : []));
    const equal = (list: Prop[], n: string) => same(look(view.styles, list)[n], target[n]);
    for (const p of [...props]) {
      const n = p.name.slice(2);
      if (n !== 'spacing') {
        const rest = props.filter((o) => o !== p);
        if (names.includes(n) && !themeAttrs(p.xml) && equal(rest, n)) props = rest;
        continue;
      }
      for (const attr of ['before', 'after', 'line']) {
        if (!names.includes(attr)) continue;
        const now = props.find((o) => o.name === 'w:spacing')!;
        const less = now.xml.replace(new RegExp(` w:${attr === 'line' ? 'line(?:Rule)?' : attr}="[^"]*"`, 'g'), '');
        const rest = props.flatMap((o) => (o !== now ? [o] : / w:/.test(less.slice(5)) ? [{ ...o, xml: less }] : []));
        if (equal(rest, attr)) props = rest;
        if (!props.some((o) => o.name === 'w:spacing')) break;
      }
    }
    props = [...props];
    const set = (name: string, attrs: Record<string, unknown>) => {
      let xml = props.find((p) => p.name === `w:${name}`)?.xml ?? `<w:${name}/>`;
      for (const k of Object.keys(attrs)) xml = xml.replace(new RegExp(` w:${k}="[^"]*"`), '');
      place(props, name, xml.replace(/\/>$/, `${Object.entries(attrs).map(([k, v]) => ` w:${k}="${v}"`).join('')}/>`), PPR_ORDER);
    };
    for (const n of names) {
      if (equal(props, n)) continue;
      const v = target[n] as any;
      if (n in FLAGS) place(props, n, `<w:${n}${v ? '' : ' w:val="0"'}/>`, PPR_ORDER);
      else if (n === 'jc') set('jc', { val: v });
      else if (n === 'before' || n === 'after') set('spacing', { [n]: v[0], ...(v[1] ? {} : { [`${n}Autospacing`]: 0 }) });
      else if (n === 'line') set('spacing', { line: v[0], lineRule: v[1] });
      else if (n === 'ind') set('ind', { left: v[0], right: v[1], ...(v[2] < 0 ? { hanging: -v[2] } : { firstLine: v[2] }) });
      else if (n === 'shd') place(props, n, `<w:shd w:val="clear" w:color="auto" w:fill="${v ? v.slice(1) : 'auto'}"/>`, PPR_ORDER);
      else if (n === 'pBdr' && v.every((s: unknown) => !s)) place(props, n, `<w:pBdr>${EDGES.slice(0, 5).map((s) => `<w:${s} w:val="nil"/>`).join('')}</w:pBdr>`, PPR_ORDER);
      // A stop of the style is cleared at its very position.
      else if (n === 'tabs') {
        const own = props.find((p) => p.name === 'w:tabs')?.xml.replace(/^<w:tabs>|<\/w:tabs>$/g, '') ?? '';
        const clear = view.tabs.filter((pos) => !own.includes(` w:pos="${pos}"`)).map((pos) => `<w:tab w:val="clear" w:pos="${pos}"/>`);
        place(props, n, `<w:tabs>${clear.join('')}${own}</w:tabs>`, PPR_ORDER);
      }
      if (!equal(props, n)) throw new Unequal();
    }
    return props;
  }

  // The paragraphs of a cell but those of a table or a text box in it.
  private text(part: Part, tags: Tag[], view: View, edits: Edit[]): void {
    for (const p of tags) {
      if (p.name === 'w:tbl' || p.name === 'w:txbxContent') continue;
      if (p.name !== 'w:p') { this.text(part, p.kids, view, edits); continue; }
      const old = textOf(part, kid(p, 'w:pPr')), props = old ? propsOf(old) : [];
      const pStyle = /<w:pStyle w:val="([^"]*)"/.exec(old)?.[1] ?? null;
      const runs: Tag[] = [];
      const collect = (list: Tag[]) => {
        for (const t of list) {
          if (t.name === 'w:txbxContent' || t.name === 'w:pPr' || t.end === t.open) continue;
          if (t.name === 'w:r') runs.push(t);
          collect(t.kids);
        }
      };
      collect(p.kids);
      let last: string | undefined;
      if (view.run.size || this.sizes) {
        for (const r of runs) {
          const own = kid(r, 'w:rPr'), xml = textOf(part, own);
          const said = part.xml.slice(own?.end ?? r.open, r.close).replace(/<[^>]*>/g, '');
          const complex = COMPLEX_SCRIPT_RE.test(said) || /<w:(?:rtl|cs)\/>/.test(xml);
          const next = this.run(part, view, pStyle, xml, { complex, asian: ASIAN_SCRIPT_RE.test(said) });
          last = next;
          if (next !== xml) edits.push({ start: own?.start ?? r.open, end: own?.end ?? r.open, text: next });
        }
      }
      const next = view.para.size ? this.paragraph(part, view, pStyle, props) : props;
      if (view.run.size || this.sizes) {
        const at = next.findIndex((o) => o.name === 'w:rPr'), numbered = next.some((o) => o.name === 'w:numPr');
        const mark = this.run(part, view, pStyle, at < 0 ? '' : next[at].xml, { complex: false, asian: false }, numbered ? undefined : last === undefined ? '' : last || '<w:rPr></w:rPr>');
        if (mark) place(next, 'rPr', withFontLinks(mark, last), PPR_ORDER); else if (at >= 0) next.splice(at, 1);
      }
      const now = wrap('w:pPr', next), pPr = kid(p, 'w:pPr');
      if (now === old) continue;
      if (pPr) edits.push({ start: pPr.start, end: pPr.end, text: now });
      else if (p.end > p.open) edits.push({ start: p.open, end: p.open, text: now });
      else edits.push({ start: p.start, end: p.end, text: `${part.xml.slice(p.start, p.end - 2)}>${now}</w:p>` });
    }
  }

  private cell(part: Part, tcPr: Tag | undefined, styleId: string, tableEls: Element[], table: GridBox, areas: CondArea[], foot: CondArea[], pad: CondArea[], box: GridBox, margins: number[], covered: boolean, edits: Edit[]): void {
    const props = propsOf(textOf(part, tcPr));
    const own = (name: string) => props.find((p) => p.name === `w:${name}`)?.xml ?? '';
    const linked = (el: Element | null, from: Element | null) => !themeAttrs(attrXml(el)) || themeAttrs(attrXml(el)) === themeAttrs(attrXml(from));
    const said = this.el(part, own('tcBorders'));
    if (said) {
      const kept = said.cloneNode(true) as Element;
      for (const side of ['top', 'bottom', 'left', 'right'] as CellSide[]) {
        const el = sideEl(kept, side);
        const from = cellBorderSide(tableEls, table, side === 'bottom' ? foot : areas, null, box, side);
        const gives = from.value === undefined ? 'none' : from.value;
        if (el && docxBorderAttr(el) === gives && linked(el, from.from)) el.remove();
      }
      const keep = Array.from(kept.children).map((el) => `<w:${el.localName}${attrXml(el)}/>`).join('');
      if (keep) place(props, 'tcBorders', `<w:tcBorders>${keep}</w:tcBorders>`, TCPR_ORDER); else props.splice(props.findIndex((p) => p.name === 'w:tcBorders'), 1);
    }
    const shd = this.el(part, own('shd')), styleShd = this.styles.tableCellProp(styleId, 'shd');
    const gives = condFill(areas, shadingFill(styleShd));
    if (!shd) { if (gives) place(props, 'shd', '<w:shd w:val="clear" w:color="auto" w:fill="auto"/>', TCPR_ORDER); }
    else if (shadingFill(shd) === gives && wVal(shd) === 'clear' && !/^(?!auto)./.test(shd.getAttributeNS(W, 'color') ?? 'auto')) {
      const from = [...areas.map((a) => fc(fc(a.el, 'tcPr'), 'shd')).reverse(), styleShd].find(Boolean) ?? null;
      if (linked(shd, from)) props.splice(props.findIndex((p) => p.name === 'w:shd'), 1);
    }
    const styleVAlign = this.styles.tableCellProp(styleId, 'vAlign'), stands = cellVAlign(null, areas, styleVAlign), vAlign = this.el(part, own('vAlign'));
    if (covered) { /* said by the cell its merge begins in */ }
    else if (cellVAlign(vAlign, [], null) !== stands) { if (!vAlign) place(props, 'vAlign', '<w:vAlign w:val="top"/>', TCPR_ORDER); }
    else if (vAlign && stands) props.splice(props.findIndex((p) => p.name === 'w:vAlign'), 1);
    const ownMar = this.el(part, own('tcMar')), styleMar = this.styles.tableCellProp(styleId, 'tcMar');
    const givesMar = cellOwnMargins(null, pad, styleMar);
    if (!covered && givesMar.some((v) => v != null)) {
      const target = cellMarginsCm([ownMar]).map((v, i) => v ?? margins[i]), at = props.findIndex((p) => p.name === 'w:tcMar');
      if (target.some((v, i) => Math.abs(v - (givesMar[i] ?? margins[i])) > 0.005)) {
        const [top, right, bottom, left] = target.map((v) => Math.round(v / 2.54 * 1440));
        place(props, 'tcMar', `<w:tcMar>${Object.entries({ top, left, bottom, right }).map(([n, w]) => `<w:${n} w:w="${w}" w:type="dxa"/>`).join('')}</w:tcMar>`, TCPR_ORDER);
      } else if (at >= 0) props.splice(at, 1);
    }
    const now = wrap('w:tcPr', props);
    if (tcPr && now !== textOf(part, tcPr)) edits.push({ start: tcPr.start, end: tcPr.end, text: now });
  }

  /** Every table among the tags, those in a table's cells and in text boxes too. */
  tables(part: Part, tags: Tag[]): void {
    for (const t of tags) {
      if (t.name !== 'w:tbl') { this.tables(part, t.kids); continue; }
      const tblPr = kid(t, 'w:tblPr'), style = tblPr && kid(tblPr, 'w:tblStyle');
      const id = style && /w:val="([^"]*)"/.exec(textOf(part, style))?.[1];
      if (id?.startsWith(TABLE_STYLE_LINK)) {
        const edits: Edit[] = [];
        try {
          this.table(part, t, tblPr!, plainText(id.slice(TABLE_STYLE_LINK.length)), edits);
          part.edits.push(...edits);
        } catch (e) {
          if (!(e instanceof Unequal)) throw e;
          if (/w:val="left"/.test(textOf(part, kid(tblPr!, 'w:jc')))) part.edits.push({ start: kid(tblPr!, 'w:jc')!.start, end: kid(tblPr!, 'w:jc')!.end, text: '' });
          for (const name of ['w:tblStyle', 'w:tblLook']) for (const k of tblPr!.kids.filter((x) => x.name === name)) part.edits.push({ start: k.start, end: k.end, text: '' });
        }
      }
      this.tables(part, t.kids);
    }
  }

  private table(part: Part, t: Tag, tblPr: Tag, carried: string, edits: Edit[]): void {
    const styleId = this.ids.get(carried);
    if (!styleId) throw new Unequal();
    const el = this.el(part, textOf(part, tblPr))!, styles = this.styles;
    const conds = styles.tableConditional(styleId), band = styles.tableBandSize(styleId), flags = docxLookFlags(el), tableEls = styles.tableBorders(styleId);
    const num = (tag: Tag | undefined, name: string) => parseInt(new RegExp(`<w:${name}\\b[^>]* w:val="(\\d+)"`).exec(textOf(part, tag))?.[1] ?? '', 10) || 0;
    const trs = through(t, 'w:tr');
    const rows = trs.map((tr) => {
      const trPr = kid(tr, 'w:trPr');
      let col = num(trPr, 'gridBefore');
      const cells = through(tr, 'w:tc').map((tc) => {
        const tcPr = kid(tc, 'w:tcPr'), span = num(tcPr, 'gridSpan') || 1, merge = tcPr && kid(tcPr, 'w:vMerge');
        const at = col;
        col += span;
        return { tc, tcPr, col: at, colEnd: col, merge: !merge ? null : /"restart"/.test(textOf(part, merge)) ? 'restart' : 'continue' };
      });
      return { cells, lead: num(trPr, 'gridBefore'), end: col, after: num(trPr, 'gridAfter') };
    });
    const cols = kid(t, 'w:tblGrid')?.kids.filter((k) => k.name === 'w:gridCol').length || Math.max(1, ...rows.map((r) => r.end + r.after));
    const direct = cellMarginsCm([fc(el, 'tblCellMar')]), given = cellMarginsCm([styles.tableCellMar(styleId)]);
    const margins = direct.map((v, i) => v ?? given[i] ?? 0);
    const above = new Map<number, { box: GridBox; areas: CondArea[]; foot: CondArea[]; pad: CondArea[] }>();
    rows.forEach((r, row) => {
      for (const c of r.cells) {
        let at = c.merge === 'continue' ? above.get(c.col) : undefined;
        if (!at) {
          let rowEnd = row + 1;
          if (c.merge === 'restart') while (rows[rowEnd]?.cells.some((o) => o.col === c.col && o.merge === 'continue')) rowEnd++;
          const box: GridBox = { row, col: c.col, rowEnd, colEnd: c.colEnd };
          const areasAt = (b: GridBox) => (conds.size ? condAreasFor(conds, flags, band, b, rows.length, cols) : []);
          const areas = areasAt(box);
          at = { box, areas, foot: footAreas(areas, box, areasAt), pad: marginAreas(areas, box, areasAt) };
        }
        above.set(c.col, at);
        this.cell(part, c.tcPr, styleId, tableEls, { row: 0, col: r.lead, rowEnd: rows.length, colEnd: r.end }, at.areas, at.foot, at.pad, at.box, margins, c.merge === 'continue', edits);
        if (c.merge !== 'continue') this.text(part, c.tc.kids.filter((k) => k.name !== 'w:tcPr'), this.view(styleId, at.areas), edits);
      }
    });
    const rowAreas = trs.map((_, row) => (conds.size ? condAreasFor(conds, flags, band, { row, rowEnd: row + 1, col: 0, colEnd: cols }, trs.length, cols) : []));
    this.rowFlags(part, trs, rowAreas, styleId, edits);
    this.tableProps(part, tblPr, el, styleId, edits);
  }

  // w:cantSplit and w:tblHeader where a row and its style differ. Past the rows that repeat
  // a style's w:tblHeader does nothing.
  private rowFlags(part: Part, trs: Tag[], areas: CondArea[][], styleId: string, edits: Edit[]): void {
    let heads = true;
    trs.forEach((tr, i) => {
      const trPr = kid(tr, 'w:trPr'), old = textOf(part, trPr), props = (old ? propsOf(old) : []).filter((p) => p.name !== `w:${BY_STYLE}`);
      const inherited = new RegExp(INHERITED.source).exec(old)?.[1] ?? '';
      for (const name of ['cantSplit', 'tblHeader']) {
        const at = props.findIndex((p) => p.name === `w:${name}`);
        const gives = styleRowFlag(name, areas[i], this.styles.tableRowProp(styleId, name));
        if (at >= 0 && gives && inherited.includes(name)) props.splice(at, 1);
        else if (at < 0 && gives && (name === 'cantSplit' || heads)) props.unshift({ name: `w:${name}`, xml: `<w:${name} w:val="0"/>` });
        if (name === 'tblHeader') heads &&= at >= 0;
      }
      const now = wrap('w:trPr', props), start = trPr?.start ?? kid(tr, 'w:tblPrEx')?.end ?? tr.open;
      if (now !== old) edits.push({ start, end: trPr?.end ?? start, text: now });
    });
  }

  private tableProps(part: Part, tblPr: Tag, el: Element, styleId: string, edits: Edit[]): void {
    for (const k of tblPr.kids) {
      if (k.name === 'w:tblStyle') edits.push({ start: k.start, end: k.end, text: textOf(part, k).replace(/w:val="[^"]*"/, () => `w:val="${esc(styleId)}"`) });
      if (k.name === 'w:tblBorders') edits.push({ start: k.start, end: k.end, text: '' });
    }
    const side = (jc: Element | null) => { const v = jc && wVal(jc); return !v || v === 'start' ? 'left' : v === 'end' ? 'right' : v; };
    const jc = kid(tblPr, 'w:jc'), byStyle = this.styles.tableJc(styleId);
    if (jc && side(fc(el, 'jc')) === side(byStyle) && (!byStyle || kid(tblPr, `w:${BY_STYLE}`))) {
      edits.push({ start: jc.start, end: jc.end, text: '' });
      // An indent counts for nothing beside such an alignment.
      const ind = kid(tblPr, 'w:tblInd');
      if (ind && side(byStyle) !== 'left') edits.push({ start: ind.start, end: ind.end, text: '' });
    }
    const own = fc(el, 'tblCellMar'), given = this.styles.tableCellMar(styleId), names = ['top', 'right', 'bottom', 'left'];
    const cm = cellMarginsCm([own]);
    if (own) {
      const kept = Array.from(own.children).filter((side) => {
        const n = names.indexOf(side.localName === 'start' ? 'left' : side.localName === 'end' ? 'right' : side.localName);
        return cellMarginsCm([given])[n] !== cm[n];
      });
      const k = kid(tblPr, 'w:tblCellMar')!;
      if (kept.length < own.children.length) edits.push({ start: k.start, end: k.end, text: kept.length ? `<w:tblCellMar>${kept.map((s) => `<w:${s.localName}${attrXml(s)}/>`).join('')}</w:tblCellMar>` : '' });
    }
    // Below compatibilityMode 15 a stated indent, the style's too, counts to the cell's text.
    if (!fc(el, 'tblInd') && this.styles.tableInd(styleId)) {
      const w = this.toText ? Math.round((cm[3] ?? cellMarginsCm([given])[3] ?? 0) / 2.54 * 1440) : 0;
      const said = this.styles.tableInd(styleId)!;
      if (w || parseInt(said.getAttributeNS(W, 'w') ?? '0', 10)) {
        const next = tblPr.kids.find((k) => /^w:(?:tblBorders|shd|tblLayout|tblCellMar|tblLook|tblCaption|tblDescription|tblPrChange)$/.test(k.name));
        edits.push({ start: next?.start ?? tblPr.close, end: next?.start ?? tblPr.close, text: `<w:tblInd w:w="${w}" w:type="dxa"/>` });
      }
    }
  }
}
const attrXml = (el: Element | null) => (el ? Array.from(el.attributes).filter((a) => a.namespaceURI === W).map((a) => ` w:${a.localName}="${a.value}"`).join('') : '');

/** Runs the step on a package's files; whether it changed any. */
export function linkTableStyles(files: Record<string, Uint8Array>, entries: readonly string[], text: (b: Uint8Array) => string, bytes: (s: string) => Uint8Array): boolean {
  const styles = entries.map(carriedTableStyle).filter((s) => s !== null);
  if (!styles.length || !files['word/styles.xml']) return false;
  const { xml, ids } = withDefinitions(text(files['word/styles.xml']), styles, entries.some(isThemeEntry));
  files['word/styles.xml'] = bytes(xml);
  const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
  const settings = files['word/settings.xml'] ? text(files['word/settings.xml']) : '';
  const setting = (name: string) => / w:val="([^"]*)"/.exec(new RegExp(`<w:compatSetting(?=[^>]* w:name="${name}")[^>]*>`).exec(settings)?.[0] ?? '')?.[1];
  const mode = parseInt(setting('compatibilityMode') ?? '', 10) || 0, override = setting('overrideTableStyleFontSizeAndJustification');
  let linker: Linker | null = null;
  for (const [path, data] of Object.entries(files)) {
    if (!/^word\/[^/]+\.xml$/.test(path)) continue;
    const xml = text(data);
    if (!xml.includes(TABLE_STYLE_LINK)) continue;
    linker ??= new Linker(parse(text(files['word/styles.xml'])), files['word/theme/theme1.xml'] ? parse(text(files['word/theme/theme1.xml'])) : null,
      !(override === undefined ? mode >= 15 : !/^(?:0|false|off)$/.test(override)), mode < 15, ids);
    const tags = tagsOf(xml), root = tags.find((t) => !t.name.startsWith('?')) ?? tags[0];
    const part: Part = { xml, ns: (xml.slice(root.start, root.open).match(/ xmlns:[\w.-]+="[^"]*"/g) ?? []).join(''), edits: [] };
    linker.tables(part, tags);
    let out = '', at = 0;
    for (const e of part.edits.sort((a, b) => a.start - b.start || a.end - b.end)) { out += xml.slice(at, e.start) + e.text; at = e.end; }
    files[path] = bytes((out + xml.slice(at)).replace(INHERITED, ''));
  }
  return true;
}
