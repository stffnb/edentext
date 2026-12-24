// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// WordprocessingML the editor does not model, carried from an opened DOCX to its next DOCX
// save: a fixed list of names per place. Only what a list knows is read, and the XML is
// built anew from it, on import and again on export, as storage and sessions hold it as text.

import { THEME_NOTE_VALUE } from './docxTheme';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
// The other namespaces a name may lead with, `m:oMath`.
const PREFIXED: Record<string, string> = {
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
  w15: 'http://schemas.microsoft.com/office/word/2012/wordml',
};
// These extension elements have a type of the main schema, so its attributes.
const MAIN_ATTRS = new Set(['w15:color', 'w15:dataBinding']);
const splitName = (name: string): [string, string] => (name.includes(':') ? name.split(':') as [string, string] : ['w', name]);
const uriOf = (prefix: string): string => PREFIXED[prefix] ?? W;
const attrPrefix = (name: string): string => (MAIN_ATTRS.has(name) ? 'w' : splitName(name)[0]);

/** ST_NumberFormat's values. */
export const NUMBER_FORMATS = 'decimal|upperRoman|lowerRoman|upperLetter|lowerLetter|ordinal|cardinalText|ordinalText|hex|chicago|ideographDigital'
  + '|japaneseCounting|aiueo|iroha|decimalFullWidth|decimalHalfWidth|japaneseLegal|japaneseDigitalTenThousand|decimalEnclosedCircle|decimalFullWidth2'
  + '|aiueoFullWidth|irohaFullWidth|decimalZero|bullet|ganada|chosung|decimalEnclosedFullstop|decimalEnclosedParen|decimalEnclosedCircleChinese'
  + '|ideographEnclosedCircle|ideographTraditional|ideographZodiac|ideographZodiacTraditional|taiwaneseCounting|ideographLegalTraditional'
  + '|taiwaneseCountingThousand|taiwaneseDigital|chineseCounting|chineseLegalSimplified|chineseCountingThousand|koreanDigital|koreanCounting|koreanLegal'
  + '|koreanDigital2|vietnameseCounting|russianLower|russianUpper|none|numberInDash|hebrew1|hebrew2|arabicAlpha|arabicAbjad|hindiVowels|hindiConsonants'
  + '|hindiNumbers|hindiCounting|thaiLetters|thaiNumbers|thaiCounting|bahtText|dollarText|custom';

const KINDS: Record<string, RegExp> = {
  bool: /^(?:1|0|true|false|on|off)$/,
  sint: /^-?\d{1,10}$/,
  int: /^-?\d{1,9}$/,
  uint: /^\d{1,9}$/,
  // A length, in twips or with its unit; a share, in fiftieths of a percent or with its sign.
  twips: /^(?:\d{1,6}|\d{1,5}(?:\.\d{1,4})?(?:mm|cm|in|pt|pc|pi))$/,
  share: /^-?\d{1,7}(?:\.\d{1,4})?%?$/,
  color: /^(?:auto|[\da-f]{6})$/i,
  hex2: /^[\da-f]{2}$/i,
  hex8: /^[\da-f]{8}$/i,
  panose: /^[\da-f]{20}$/i,
  base64: /^[A-Za-z\d+/]{1,512}={0,2}$/,
  lang: /^[A-Za-z\d-]{1,32}$/,
  // Plain text: no control character, no address and no path.
  text: /^(?!.*:\/\/|\s*(?:mailto:|file:|[a-z]:[\\/]|\\\\))[^\u0000-\u001f\u007f\ufffe\uffff]{1,255}$/i,
  // Any text at all, a line break or an address included.
  string: /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]{0,2048}$/,
  themeNote: THEME_NOTE_VALUE,
  format: new RegExp(`^(?:${NUMBER_FORMATS})$`),
};

/** What one element may hold. `attrs` lists its attributes as `name:kind`, a kind of KINDS
 *  or the values themselves (`a|b`), `*` after a required name. */
export type CarryRule = {
  attrs?: string;
  kids?: CarryRules;
  /** A child it cannot be without. */
  needs?: string;
  /** Any number of them, not one. */
  many?: boolean;
  /** An on/off switch: 'on' is carried only when on, 'both' either way. */
  toggle?: 'on' | 'both';
  /** It speaks by being there, also without an attribute or a child. */
  bare?: boolean;
  /** The element says nothing where every attribute it has is one of these. */
  same?: Record<string, string>;
};
/** The elements a place may hold, in the schema's order; a name of another schema has its prefix (`m:`). */
export type CarryRules = Record<string, CarryRule>;
export type Carried = { name: string; attrs: Record<string, string>; kids: Carried[] };

const MAX_XML = 8192;
const MAX_MANY = 256;

const kindOf = new Map<string, RegExp>();
function matches(kind: string, value: string): boolean {
  let re = KINDS[kind] ?? kindOf.get(kind);
  if (!re) kindOf.set(kind, re = new RegExp(`^(?:${kind.replace(/[+-]/g, '\\$&')})$`));
  return re.test(value);
}

function readOne(el: Element, name: string, rule: CarryRule): Carried | null {
  const ns = uriOf(attrPrefix(name));
  const attrs: Record<string, string> = {};
  if (rule.toggle) {
    const val = el.getAttributeNS(ns, 'val') ?? '1';
    if (!KINDS.bool.test(val)) return null;
    const on = /^(?:1|true|on)$/.test(val);
    if (!on && rule.toggle === 'on') return null;
    return { name, attrs: on ? {} : { val: '0' }, kids: [] };
  }
  for (const part of rule.attrs?.split(' ') ?? []) {
    const at = part.indexOf(':');
    const need = part[at - 1] === '*';
    const attr = part.slice(0, need ? at - 1 : at);
    const value = el.getAttributeNS(ns, attr);
    if (value != null && matches(part.slice(at + 1), value)) attrs[attr] = value;
    else if (need) return null;
  }
  const kids = rule.kids ? readCarried(el, rule.kids) : [];
  if (rule.needs && !kids.some((k) => k.name === rule.needs)) return null;
  if (!kids.length && !Object.keys(attrs).length && !rule.bare && (rule.attrs || rule.kids)) return null;
  if (rule.same && !kids.length && Object.entries(attrs).every(([k, v]) => rule.same![k] === v)) return null;
  return { name, attrs, kids };
}

/** What `parent` holds of the listed elements, in the list's order. */
export function readCarried(parent: Element | null | undefined, rules: CarryRules): Carried[] {
  if (!parent) return [];
  const children = Array.from(parent.children);
  return Object.entries(rules).flatMap(([name, rule]) => {
    const [prefix, local] = splitName(name), ns = uriOf(prefix);
    const els = children.filter((c) => c.namespaceURI === ns && c.localName === local).slice(0, rule.many ? MAX_MANY : 1);
    return els.map((el) => readOne(el, name, rule)).filter((c) => c !== null);
  });
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\t\n\r]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Carried elements as XML. */
export function carriedXml(list: readonly Carried[]): string {
  return list.map(({ name, attrs, kids }) => {
    const tag = splitName(name).join(':'), prefix = attrPrefix(name);
    const open = `<${tag}${Object.entries(attrs).map(([k, v]) => ` ${prefix}:${k}="${esc(v)}"`).join('')}`;
    return kids.length ? `${open}>${carriedXml(kids)}</${tag}>` : `${open}/>`;
  }).join('');
}

/** Carried XML from storage or a session, read by the same list; nothing where it is not that. */
export function parseCarried(xml: unknown, rules: CarryRules, max = MAX_XML): Carried[] {
  if (typeof xml !== 'string' || !xml.startsWith('<') || xml.length > max || /<[!?]/.test(xml)) return [];
  const doc = new DOMParser().parseFromString(`<x xmlns:w="${W}"${Object.entries(PREFIXED).map(([p, uri]) => ` xmlns:${p}="${uri}"`).join('')}>${xml}</x>`, 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? [] : readCarried(doc.documentElement, rules);
}
