// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';
import { DEFAULT_NOTE_SETTINGS, type NoteKind, type NoteSettings } from './noteSettings';
import { carriedXml, NUMBER_FORMATS, parseCarried, readCarried, type Carried, type CarryRule, type CarryRules } from '../utils/docxCarry';

// What a DOCX section says that the editor neither draws nor edits, carried to the next DOCX
// save as XML of its w:sectPr children. The first section's lives here
// (`edentext-docx-section`, absent when none), a later one's in `HfSet.docxSect`.

const ON: CarryRule = { toggle: 'on' };
const notePr = (pos: string, posDefault: string, format: string): CarryRule => ({ kids: {
  pos: { attrs: `val*:${pos}`, same: { val: posDefault } },
  numFmt: { attrs: 'val*:format format:text', same: { val: format } },
  numStart: { attrs: 'val*:uint', same: { val: '1' } },
  numRestart: { attrs: 'val*:continuous|eachSect|eachPage', same: { val: 'continuous' } },
} });
// The page-number formats the editor has itself.
const PAGE_FORMATS = /^(decimal|lowerRoman|upperRoman|lowerLetter|upperLetter|decimalZero|numberInDash|custom)$/;

/** In CT_SectPr's order. Left out for good: header and footer references and printer
 *  settings, which name parts, and the revision mark. */
const SECT_RULES: CarryRules = {
  footnotePr: notePr('pageBottom|beneathText|sectEnd|docEnd', 'pageBottom', 'decimal'),
  endnotePr: notePr('sectEnd|docEnd', 'docEnd', 'lowerRoman'),
  type: { attrs: 'val*:continuous|nextColumn|evenPage|oddPage' },
  paperSrc: { attrs: 'first:uint other:uint' },
  // Without an interval no number shows: only then is it carried, the rest is the editor's own.
  lnNumType: { attrs: 'countBy:0 start:int distance:twips restart:newPage|newSection|continuous', bare: true },
  pgNumType: {
    attrs: `fmt:${NUMBER_FORMATS.split('|').filter((f) => !PAGE_FORMATS.test(f)).join('|')} chapStyle:uint chapSep:hyphen|period|colon|emDash|enDash`,
    same: { chapSep: 'hyphen' },
  },
  formProt: { toggle: 'both' },
  noEndnote: ON,
  textDirection: { attrs: 'val*:tbRl|btLr|lrTbV|tbRlV|tbLrV' },
  rtlGutter: ON,
  docGrid: { attrs: 'type:linesAndChars|snapToChars charSpace:int', same: { charSpace: '0' } },
};
const ORDER = ['headerReference', 'footerReference', 'footnotePr', 'endnotePr', 'type', 'pgSz', 'pgMar', 'paperSrc', 'pgBorders', 'lnNumType',
  'pgNumType', 'cols', 'formProt', 'vAlign', 'noEndnote', 'titlePg', 'textDirection', 'bidi', 'rtlGutter', 'docGrid', 'printerSettings', 'sectPrChange'];

const xmlOrNull = (list: readonly Carried[]): string | null => carriedXml(list) || null;
const edited = (xml: string | null | undefined, change: (list: Carried[]) => Carried[]): string | null =>
  (xml ? xmlOrNull(change(parseCarried(xml, SECT_RULES))) : null);

/** Whether the document's notes of a kind count and stand as a new document's do: only then
 *  does a section's own w:footnotePr/w:endnotePr differ from what the editor knows. */
export function plainNotes(notes: NoteSettings, kind: NoteKind): boolean {
  const a = notes[kind], b = DEFAULT_NOTE_SETTINGS[kind];
  return a.numFormat === b.numFormat && a.startAt === b.startAt && a.restart === b.restart && a.position === b.position
    && !a.docxFormat && !a.docxPos;
}

const countsLines = (sectPr: Element): boolean => Array.from(sectPr.children)
  .some((el) => el.localName === 'lnNumType' && !!Number(el.getAttributeNS(el.namespaceURI, 'countBy')));

/** What is left once the user switches the line numbers on or off. */
export const withoutLines = (xml: string | null | undefined): string | null => edited(xml, (list) => list.filter((c) => c.name !== 'lnNumType'));

/** What a file's w:sectPr has to carry. A later section's w:type is the editor's own, but for a
 *  column break, which it reads as a continuous one. */
export function readDocxSect(sectPr: Element | null, first: boolean, notes: NoteSettings): string | null {
  return xmlOrNull(readCarried(sectPr, SECT_RULES).filter((c) => (c.name === 'lnNumType' ? !countsLines(sectPr!)
    : c.name === 'type' ? first || c.attrs.val === 'nextColumn'
    : c.name === 'footnotePr' ? plainNotes(notes, 'footnote') : c.name === 'endnotePr' ? plainNotes(notes, 'endnote') : true)));
}

/** The same without how the section begins, which `type` (another one's) then says. */
export function withSectType(xml: string | null | undefined, from?: string | null): string | null {
  const type = from ? parseCarried(from, SECT_RULES).filter((c) => c.name === 'type') : [];
  return xmlOrNull([...type, ...(xml ? parseCarried(xml, SECT_RULES) : []).filter((c) => c.name !== 'type')]);
}

/** What a new section takes from the one it was split from: all but how that one begins and
 *  the number its notes start at. */
export const splitSect = (xml: string | null | undefined): string | null => edited(xml, (list) => list
  .filter((c) => c.name !== 'type')
  .map((c) => (/notePr$/.test(c.name) ? { ...c, kids: c.kids.filter((k) => k.name !== 'numStart') } : c))
  .filter((c) => !/notePr$/.test(c.name) || c.kids.length));

const attrOf = (el: string, name: string): string | null => new RegExp(`^<[^>]*\\bw:${name}="([^"]*)"`).exec(el)?.[1] ?? null;
const withAttr = (el: string, name: string, value: string): string => (attrOf(el, name) == null
  ? el.replace(/^<w:\w+/, (m) => `${m} w:${name}="${value}"`)
  : el.replace(new RegExp(`\\bw:${name}="[^"]*"`), () => `w:${name}="${value}"`));

/** A written w:sectPr with the carried properties, wherever what is written leaves room for
 *  them: a value the user set stands. `lead`: the group begins its section. */
export function mergeDocxSect(sectPr: string, carried: string, at: { first: boolean; lead: boolean; notes: NoteSettings }): string {
  const list = parseCarried(carried, SECT_RULES);
  const parts = /^(<w:sectPr\b[^>]*>)([\s\S]*)<\/w:sectPr>$/.exec(sectPr);
  if (!list.length || !parts) return sectPr;
  const children = Array.from(parts[2].matchAll(/<w:(\w+)\b[^>]*?(?:\/>|>[\s\S]*?<\/w:\1>)/g), (m) => ({ name: m[1], xml: m[0] }));
  const written = (name: string) => children.find((c) => c.name === name);
  for (const c of list) {
    const has = written(c.name);
    const plain = carriedXml([c]);
    if (c.name === 'type') {
      // LibreOffice drops the page number a first section starts at where that has a type.
      const fits = at.first ? !has && attrOf(written('pgNumType')?.xml ?? '', 'start') == null
        : c.attrs.val === 'nextColumn' && !!has && attrOf(has.xml, 'val') === 'continuous';
      if (!at.lead || !fits) continue;
      if (has) has.xml = plain; else children.push({ name: c.name, xml: plain });
    } else if (c.name === 'footnotePr' || c.name === 'endnotePr') {
      if (!has || !plainNotes(at.notes, c.name === 'footnotePr' ? 'footnote' : 'endnote')) continue;
      for (const k of c.kids) has.xml = has.xml.replace(new RegExp(`<w:${k.name}\\b[^>]*/>`), () => carriedXml([k]));
    } else if (c.name === 'docGrid' || c.name === 'pgNumType') {
      if (!has && c.name !== 'pgNumType') continue;
      // Without lines on the grid the element only names a pitch, which nobody uses.
      if (c.name === 'docGrid' && attrOf(has!.xml, 'type') !== 'lines') continue;
      let xml = has?.xml ?? '<w:pgNumType/>';
      for (const [name, value] of Object.entries(c.attrs)) {
        const now = attrOf(xml, name);
        if (name === 'fmt' && now && now !== 'decimal') continue;
        xml = withAttr(xml, name, value);
      }
      if (has) has.xml = xml; else if (xml !== '<w:pgNumType/>') children.push({ name: c.name, xml });
    } else if (!has && !(c.name === 'rtlGutter' && Number(attrOf(written('pgMar')?.xml ?? '', 'gutter') ?? 0) > 0)) {
      children.push({ name: c.name, xml: plain });
    }
  }
  children.sort((a, b) => ORDER.indexOf(a.name) - ORDER.indexOf(b.name));
  return `${parts[1]}${children.map((c) => c.xml).join('')}</w:sectPr>`;
}

const KEY = docKey('edentext-docx-section');

export function loadDocxSection(): string | null {
  return xmlOrNull(parseCarried(docStore.getItem(KEY), SECT_RULES));
}

export function saveDocxSection(xml: string | null): void {
  if (xml) docStore.setItem(KEY, xml);
  else docStore.removeItem(KEY);
}
