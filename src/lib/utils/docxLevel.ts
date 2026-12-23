// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a DOCX numbering level says that no list here shows (docxCarry.ts): a number format
// the editor counts as 1, 2, 3, when the level restarts and Word 6's label spacing. It rides
// as XML on the list, the list style's level or the heading numbering's level.

import { THEME_NOTE } from './docxTheme';
import { carriedXml, NUMBER_FORMATS, parseCarried, readCarried, type Carried, type CarryRules } from './docxCarry';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

const NUM_FMT_RULE = { attrs: `val*:${NUMBER_FORMATS} format:text` };

export const DOCX_CARRIED_LEVEL: CarryRules = {
  numFmt: NUM_FMT_RULE,
  lvlRestart: { attrs: 'val*:0|1|2|3|4|5|6|7|8|9' },
  legacy: { attrs: 'legacy:bool legacySpace:twips legacyIndent:int', same: { legacy: '0' } },
  // Which colour and fonts of the label come from the theme (docxTheme.ts), from its w:rPr.
  [THEME_NOTE]: { attrs: 'val*:themeNote' },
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
  const rPr = Array.from(lvl.children).find((c) => c.localName === 'rPr');
  return carriedXml([...readCarried(lvl, DOCX_CARRIED_LEVEL).filter((c) => says(c, ilvl, asDecimal)),
    ...readCarried(rPr, { [THEME_NOTE]: DOCX_CARRIED_LEVEL[THEME_NOTE] })]) || undefined;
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
    else if (c.name === 'lvlRestart') xml = xml.replace(/<w:numFmt\b[^>]*\/>/, (m) => m + carriedXml([c]));
    else xml = xml.replace('<w:lvlJc', () => `${carriedXml([c])}<w:lvlJc`);
  }
  return xml;
}
