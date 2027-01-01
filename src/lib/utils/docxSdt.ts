// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The DOCX content controls (w:sdt) around blocks, table rows, cells and runs. What a control
// holds carries it, outermost first, as one JSON text: its key, its properties and a sign of
// the content it was read with. The export (export/docxControls.ts) wraps neighbours again.

import { carriedXml, parseCarried, readCarried, type Carried, type CarryRule, type CarryRules } from './docxCarry';

/** `k` tells one control from another, `was` the content it had when it was read, behind
 *  PASTED for one put in from the clipboard. */
export type SdtEntry = { k: string; pr: string; was: string };
type Json = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Json[] };

export const PASTED = '~';
export const isPasted = (e: SdtEntry): boolean => e.was.startsWith(PASTED);
export const signWas = (e: SdtEntry): string => e.was.slice(isPasted(e) ? 1 : 0);

const VAL: CarryRule = { attrs: 'val*:string' };
const BOTH: CarryRule = { toggle: 'both' };
const BARE: CarryRule = {};
const PART: CarryRule = { bare: true, kids: { docPartGallery: VAL, docPartCategory: VAL, docPartUnique: BOTH } };
const LIST: CarryRule = { bare: true, attrs: 'lastValue:string', kids: { listItem: { many: true, attrs: 'displayText:string value:string' } } };
const BINDING: CarryRule = { attrs: 'prefixMappings:string xpath*:string storeItemID*:string' };
const STATE: CarryRule = { attrs: 'val*:string font:string' };

/** CT_SdtPr in the schema's order, the extensions before the element naming the kind. */
export const SDT_PR: CarryRules = {
  rPr: { kids: {
    rStyle: VAL, rFonts: { attrs: ['hint', 'ascii', 'hAnsi', 'eastAsia', 'cs', 'asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'cstheme'].map((n) => `${n}:string`).join(' ') },
    b: BOTH, bCs: BOTH, i: BOTH, iCs: BOTH, caps: BOTH, smallCaps: BOTH, strike: BOTH, vanish: BOTH,
    color: { attrs: 'val*:string themeColor:string themeTint:hex2 themeShade:hex2' }, sz: { attrs: 'val*:uint' }, szCs: { attrs: 'val*:uint' },
    highlight: VAL, u: { attrs: 'val*:string' }, vertAlign: VAL, lang: { attrs: 'val:lang eastAsia:lang bidi:lang' },
  } },
  alias: VAL, tag: VAL, id: { attrs: 'val*:sint' },
  lock: { attrs: 'val*:sdtLocked|contentLocked|unlocked|sdtContentLocked' },
  placeholder: { kids: { docPart: VAL }, needs: 'docPart' },
  temporary: BOTH, showingPlcHdr: BOTH, dataBinding: BINDING,
  label: { attrs: 'val*:uint' }, tabIndex: { attrs: 'val*:uint' },
  'w15:color': { attrs: 'val*:string' }, 'w15:appearance': { attrs: 'val*:boundingBox|tags|hidden' },
  'w15:webExtensionLinked': BOTH, 'w15:webExtensionCreated': BOTH, 'w15:dataBinding': BINDING,
  equation: BARE, comboBox: LIST,
  date: { bare: true, attrs: 'fullDate:string', kids: {
    dateFormat: VAL, lid: VAL, storeMappedDataAs: { attrs: 'val*:text|date|dateTime' }, calendar: VAL,
  } },
  docPartObj: PART, docPartList: PART, dropDownList: LIST, picture: BARE, richText: BARE, text: { bare: true, attrs: 'multiLine:bool' },
  citation: BARE, group: BARE, bibliography: BARE,
  'w14:checkbox': { bare: true, kids: { 'w14:checked': { attrs: 'val*:bool' }, 'w14:checkedState': STATE, 'w14:uncheckedState': STATE } },
  'w15:repeatingSection': { bare: true, kids: { 'w15:sectionTitle': VAL, 'w15:doNotAllowInsertDeleteSection': BOTH } },
  'w15:repeatingSectionItem': BARE,
};
const MAX_PR = 1 << 16;
const MAX_DEPTH = 16;

export const readSdtPr = (pr: Element | null | undefined): Carried[] => readCarried(pr, SDT_PR);
export const parseSdtPr = (xml: unknown): Carried[] => parseCarried(xml, SDT_PR, MAX_PR);

/** Whether a form control says no more than its node holds, as the editor's own do. */
export const plainForm = (pr: readonly Carried[]): boolean => pr.every((c) => {
  const said = (name: string, usual: string) => (c.kids.find((k) => k.name === name)?.attrs.val ?? usual) === usual;
  return ['alias', 'tag', 'placeholder', 'showingPlcHdr', 'text', 'date', 'comboBox', 'dropDownList', 'w14:checkbox'].includes(c.name)
    && !c.attrs.lastValue && !c.attrs.multiLine && /^(?:.{10}T00:00:00Z)?$/.test(c.attrs.fullDate ?? '')
    && said('storeMappedDataAs', 'dateTime') && said('calendar', 'gregorian') && !c.kids.some((k) => k.attrs.font);
});

/** The controls an attribute names, outermost first. */
export function parseSdt(v: unknown): SdtEntry[] {
  if (typeof v !== 'string' || !v.startsWith('[')) return [];
  let list: unknown;
  try { list = JSON.parse(v); } catch { return []; }
  return (Array.isArray(list) ? list : []).slice(0, MAX_DEPTH).flatMap((e) =>
    e && typeof e.k === 'string' && /^[\w-]{1,40}$/.test(e.k) && typeof e.pr === 'string' && e.pr.length <= MAX_PR
      ? [{ k: e.k, pr: e.pr, was: typeof e.was === 'string' ? e.was : '' }] : []);
}
export const formatSdt = (list: SdtEntry[]): string | null => (list.length ? JSON.stringify(list) : null);
/** The stored text with only what the properties' list allows; null for nothing. */
export const normalizeSdt = (v: unknown): string | null =>
  formatSdt(parseSdt(v).map((e) => ({ ...e, pr: carriedXml(parseSdtPr(e.pr)) })));

/** A short sign of a text, to tell a changed one. */
export function signOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length.toString(36)}-${(h >>> 0).toString(36)}`;
}

/** A form control's value, whose own sign is that of it alone. */
export const formValue = (a: object): string => {
  const { kind, checked, text } = a as Record<string, unknown>;
  return kind === 'checkbox' ? String(!!checked) : String(text ?? '');
};

/** The sign of every control's content in one document or zone, by key. A repeating section
 *  is told by its items, as their own controls tell the rest. */
export function sdtSigns(doc: Json, read: (v: unknown) => { k: string; pr: string }[] = parseSdt): Map<string, string> {
  const texts = new Map<string, { text: string; items: string[]; repeats: boolean }>();
  const add = (keys: string[], text: string) => { for (const k of keys) texts.get(k)!.text += text; };
  const open = (v: unknown, keys: string[]): string[] => {
    let above = keys;
    for (const e of v ? read(v) : []) {
      if (!texts.has(e.k)) texts.set(e.k, { text: '', items: [], repeats: /<w15:repeatingSection[ />]/.test(e.pr) });
      for (const k of above) { const t = texts.get(k)!; if (!t.items.includes(e.k)) t.items.push(e.k); }
      above = [...above, e.k];
    }
    return above;
  };
  const walk = (node: Json, outer: string[]) => {
    // A recorded deletion is no content: taking it back or carrying it out changes the sign.
    if (node.marks?.some((m) => m.type === 'deletion')) return;
    let keys = outer;
    for (const m of node.marks ?? []) if (m.type === 'docxSdt') keys = open(m.attrs?.docxSdt, keys);
    if (node.type !== 'contentControl') keys = open(node.attrs?.docxSdt, keys);
    if (node.type === 'text') add(keys, node.text ?? '');
    else if (node.type === 'contentControl') add(keys, formValue(node.attrs ?? {}));
    else if (node.type === 'image' || node.type === 'hardBreak') add(keys, '\n');
    for (const c of node.content ?? []) walk(c, keys);
    if (node.type === 'paragraph' || node.type === 'heading') add(keys, '\n');
  };
  walk(doc, []);
  return new Map([...texts].map(([k, t]) => [k, signOf(t.repeats ? t.items.join() : t.text)]));
}

/** Every document and zone inside a value (the body, the header and footer sets). */
export function docsWithin(v: unknown, out: Json[] = []): Json[] {
  if (Array.isArray(v)) for (const x of v) docsWithin(x, out);
  else if (v && typeof v === 'object') {
    if ((v as Json).type === 'doc') { if (!out.includes(v as Json)) out.push(v as Json); }
    else for (const x of Object.values(v)) docsWithin(x, out);
  }
  return out;
}

/** A node tree with every control attribute mapped, the nodes without one untouched. */
export function mapSdt<T extends Json>(node: T, map: (v: string) => string | null): T {
  const own = node.attrs?.docxSdt;
  const attrs = typeof own === 'string' && own ? { ...node.attrs, docxSdt: map(own) ?? (node.type === 'contentControl' ? '' : null) } : node.attrs;
  const marks = node.marks?.some((m) => m.type === 'docxSdt')
    ? node.marks.flatMap((m) => {
      if (m.type !== 'docxSdt') return [m];
      const v = map(String(m.attrs?.docxSdt ?? ''));
      return v ? [{ ...m, attrs: { docxSdt: v } }] : [];
    }) : node.marks;
  const content = node.content?.map((c) => mapSdt(c, map));
  return { ...node, ...(attrs ? { attrs } : {}), ...(marks ? { marks } : {}), ...(content ? { content } : {}) };
}
