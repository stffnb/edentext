// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a DOCX numbering level says that no list here shows (docxCarry.ts): a number format
// the editor counts as 1, 2, 3, a centred label, when the level restarts, Word 6's label spacing and the tab
// stops its label runs to (tabStops.ts, the ODT's own level stop too). It rides as XML on the list, the list style's level or the heading numbering's level.

import { THEME_NOTE } from './docxTheme';
import { knownNumFormat, type ZeroNumFormat } from './orderedListTypes';
import { carriedXml, NUMBER_FORMATS, parseCarried, readCarried, type Carried, type CarryRules } from './docxCarry';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

const NUM_FMT_RULE = { attrs: `val*:${NUMBER_FORMATS} format:text` };

const TABS_RULE = { needs: 'tab', kids: { tab: { attrs: 'val*:num|left|start|clear|center|right|end|decimal|bar leader:none|dot|hyphen|underscore|heavy|middleDot pos*:int', many: true } } };

// Drawn against the left end; ODF's fo:text-align="center" rides as it too.
const JC_RULE = { attrs: 'val*:center' };

export const DOCX_CARRIED_LEVEL: CarryRules = {
  numFmt: NUM_FMT_RULE,
  lvlRestart: { attrs: 'val*:0|1|2|3|4|5|6|7|8|9' },
  lvlJc: JC_RULE,
  legacy: { attrs: 'legacy:bool legacySpace:twips legacyIndent:int', same: { legacy: '0' } },
  // Which colour and fonts of the label come from the theme (docxTheme.ts), from its w:rPr.
  [THEME_NOTE]: { attrs: 'val*:themeNote' },
  tabs: TABS_RULE,
};

/** Word wraps a custom number format ("001, 002, …") in mc:AlternateContent, its fallback
 *  plain decimal: the format takes the wrapper's place. */
export function unwrapNumFmt(root: Element): void {
  for (const alt of Array.from(root.getElementsByTagNameNS(MC, 'AlternateContent'))) {
    const choice = Array.from(alt.children).find((c) => c.namespaceURI === MC && c.localName === 'Choice');
    const fmt = choice && Array.from(choice.children).find((c) => c.namespaceURI === W && c.localName === 'numFmt');
    if (fmt) alt.replaceWith(fmt);
  }
}

// The custom formats Word offers put zeros in front, "001, 002, 003, ...".
const ZEROS = /^(0{2,4}1),/;

/** Word's custom zeros as the lists' format; null for any other w:numFmt. */
export function customNumFmt(fmt: Element): ZeroNumFormat | null {
  const own = fmt.getAttributeNS(W, 'val') === 'custom' ? ZEROS.exec(fmt.getAttributeNS(W, 'format') ?? '') : null;
  return own && knownNumFormat([1, 2, 3].map((n) => own[1].slice(0, -1) + n).join(', ') + ', ...') as ZeroNumFormat | null;
}

/** The written w:numFmt elements that stand for such a format, by its sample, as Word writes them. */
export const writeCustomNumFmts = (xml: string): string =>
  xml.replace(/<w:numFmt w:val="(0{2,4}1, [^"]*)"\/>/g, (_, format: string) => numFmtXml({ val: 'custom', format }));

/** A carried w:numFmt, a custom one wrapped as Word writes it; '' for one saying nothing. */
export function numFmtXml(attrs: Record<string, string>): string {
  if (attrs.val !== 'custom') return carriedXml([{ name: 'numFmt', attrs: { val: attrs.val }, kids: [] }]);
  if (!attrs.format) return '';
  return `<mc:AlternateContent><mc:Choice Requires="w14">${carriedXml([{ name: 'numFmt', attrs, kids: [] }])}</mc:Choice>`
    + '<mc:Fallback><w:numFmt w:val="decimal"/></mc:Fallback></mc:AlternateContent>';
}

/** A w:numFmt carried as XML, as it is written; '' where it is none. */
export function carriedFormat(xml: unknown): string {
  const [fmt] = parseCarried(xml, { numFmt: NUM_FMT_RULE });
  return fmt ? numFmtXml(fmt.attrs) : '';
}

/** The w:numFmt `parent` holds, to be carried. */
export function readFormat(parent: Element): string | undefined {
  const fmt = readCarried(parent, { numFmt: NUM_FMT_RULE });
  return fmt.length && numFmtXml(fmt[0].attrs) ? carriedXml(fmt) : undefined;
}

/** What a w:lvl holds of it; `asDecimal`: whether the editor shows its format as 1, 2, 3. */
export function carriedLevel(lvl: Element, ilvl: number, asDecimal: boolean): string | undefined {
  const pPr = Array.from(lvl.children).find((c) => c.namespaceURI === W && c.localName === 'pPr');
  const ind = pPr && Array.from(pPr.children).find((c) => c.namespaceURI === W && c.localName === 'ind');
  const left = ind?.getAttributeNS(W, 'left') ?? ind?.getAttributeNS(W, 'start') ?? '0';
  // A stop at the indent says what the indent does.
  const tabs = readCarried(pPr, { tabs: TABS_RULE }).filter((t) => t.kids.some((k) => k.attrs.pos !== left));
  const rPr = Array.from(lvl.children).find((c) => c.localName === 'rPr');
  return carriedXml([...readCarried(lvl, DOCX_CARRIED_LEVEL).filter((c) => says(c, ilvl, asDecimal)), ...tabs,
    ...readCarried(rPr, { [THEME_NOTE]: DOCX_CARRIED_LEVEL[THEME_NOTE] })]) || undefined;
}

/** The left stops a level's label runs to, cm from the text margin. */
export function levelTabsCm(carried: unknown): number[] {
  if (typeof carried !== 'string' || !carried.includes('<w:tabs')) return [];
  return (parseCarried(carried, { tabs: TABS_RULE })[0]?.kids ?? [])
    .filter((t) => /^(?:num|left|start)$/.test(t.attrs.val)).map((t) => Math.round(Number(t.attrs.pos) / 1440 * 25400) / 10000);
}

/** Whether a level's label is centred on its place. */
export const levelCentred = (carried: unknown): boolean => typeof carried === 'string' && parseCarried(carried, { lvlJc: JC_RULE }).length > 0;

/** The last level (1-based, 0 = none) whose next item restarts the level at `depth` (1-based):
 *  w:lvlRestart, else the one above it. */
export function restartLevel(carried: unknown, depth: number): number {
  const [, own] = typeof carried === 'string' ? /<w:lvlRestart w:val="(\d)"/.exec(carried) ?? [] : [];
  return own == null ? depth - 1 : Math.min(Number(own), depth - 1);
}

/** What a level still carries once the user picks another number format: its label's place. */
export function levelTabsOf(carried: unknown): string | null {
  return carriedXml(parseCarried(carried, { lvlJc: JC_RULE, tabs: TABS_RULE })) || null;
}

/** What a level carries with its label centred. */
export const withLevelCentred = (carried?: string): string => carriedXml([{ name: 'lvlJc', attrs: { val: 'center' }, kids: [] }, ...parseCarried(carried, DOCX_CARRIED_LEVEL)]);

/** What a level carries, with its label's one stop at `tabCm` in place of its own; null = none. */
export function withLevelTab(carried: unknown, tabCm: number | null): string | undefined {
  const rest = parseCarried(carried, DOCX_CARRIED_LEVEL).filter((c) => c.name !== 'tabs');
  const tab: Carried[] = tabCm == null ? [] : [{ name: 'tabs', attrs: {}, kids: [{ name: 'tab', attrs: { val: 'num', pos: String(Math.round(tabCm / 2.54 * 1440)) }, kids: [] }] }];
  return carriedXml([...rest, ...tab]) || undefined;
}

// A level restarts after the one above it unless told otherwise.
function says(c: Carried, ilvl: number, asDecimal: boolean): boolean {
  if (c.name === 'numFmt') return asDecimal && c.attrs.val !== 'decimal' && !!numFmtXml(c.attrs);
  return c.name !== 'lvlRestart' || Number(c.attrs.val) !== ilvl;
}

/** A written w:lvl with what its list carries: a number format only where the level still
 *  counts 1, 2, 3, so the format the user picks wins. */
export function withCarriedLevel(lvlXml: string, carried: unknown, ilvl: number): string {
  let xml = lvlXml;
  const decimal = '<w:numFmt w:val="decimal"/>';
  for (const c of parseCarried(carried, DOCX_CARRIED_LEVEL).reverse()) {
    if (!says(c, ilvl, xml.includes(decimal) && !xml.includes('<w:isLgl/>'))) continue;
    if (c.name === THEME_NOTE) xml = xml.replace('<w:rPr>', () => `<w:rPr>${carriedXml([c])}`);
    else if (c.name === 'numFmt') xml = xml.replace(decimal, () => numFmtXml(c.attrs));
    else if (c.name === 'lvlJc') xml = xml.replace('<w:lvlJc w:val="left"/>', () => carriedXml([c]));
    else if (c.name === 'tabs') xml = xml.replace(/<w:ind\b/, (m) => carriedXml([c]) + m);
    else if (c.name === 'lvlRestart') xml = xml.replace(/<w:numFmt\b[^>]*\/>/, (m) => m + carriedXml([c]));
    else xml = xml.replace('<w:lvlJc', () => `${carriedXml([c])}<w:lvlJc`);
  }
  return xml;
}
