// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a DOCX style says about itself that the editor does not use, carried from open to
// save on a paragraph or character style: its other names, its half of the other family
// (w:link), whether it follows direct formatting and whether it is locked.

import { resolveStyle, type Style, type StyleSheet } from './styleSheet';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
/** `link` names a style of the other family, by its name in the sheet. */
export type DocxStyleFlags = { aliases?: string; link?: string; autoRedefine?: true; locked?: true };

const plain = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= 255 && !/[\u0000-\u001f\ufffe\uffff]/.test(v);

/** The stored flags with only what the type allows; null for none. */
export function normalizeStyleFlags(v: unknown): DocxStyleFlags | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>, out: DocxStyleFlags = {};
  if (plain(o.aliases)) out.aliases = o.aliases;
  if (plain(o.link)) out.link = o.link;
  if (o.autoRedefine === true) out.autoRedefine = true;
  if (o.locked === true) out.locked = true;
  return Object.keys(out).length ? out : null;
}

/** A w:style's flags; `linked` names the style an id stands for. */
export function readStyleFlags(style: Element, linked: (id: string) => string | undefined): DocxStyleFlags | null {
  const el = (name: string) => Array.from(style.children).find((c) => c.namespaceURI === W_NS && c.localName === name);
  const val = (name: string) => el(name)?.getAttributeNS(W_NS, 'val') ?? undefined;
  const on = (name: string) => !!el(name) && !/^(0|false|off)$/.test(val(name) ?? '');
  const link = val('link');
  return normalizeStyleFlags({ aliases: val('aliases'), link: link && linked(link), autoRedefine: on('autoRedefine'), locked: on('locked') });
}

/** The sheet with the character half of every linked paragraph style, as the import leaves out
 *  one no text uses: it looks as its paragraph style, and the link lets that style go on words. */
export function withLinkedHalves(sheet: StyleSheet): StyleSheet {
  const halves: Record<string, Style> = {};
  for (const { name, docx } of Object.values(sheet.paragraph)) {
    const link = normalizeStyleFlags(docx)?.link;
    if (link && !sheet.character?.[link] && !halves[link]) halves[link] = { name: link, parent: null, next: null, para: {}, text: resolveStyle(sheet, name).text, docx: { link: name } };
  }
  return Object.keys(halves).length ? { ...sheet, character: { ...sheet.character, ...halves } } : sheet;
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const headOf = (type: string, id: string) => new RegExp(`<w:style w:type="${type}"[^>]*w:styleId="${id.replace(/[^\w]/g, '\\$&')}"[^>]*>`);

/** The flags put into the style `id` of a styles part, in CT_Style's order. A link whose
 *  other half the part does not define stays out. */
export function placeStyleFlags(stylesXml: string, family: 'paragraph' | 'character', id: string, stored: unknown, linkId: (name: string) => string): string {
  const flags = normalizeStyleFlags(stored), at = flags ? stylesXml.search(headOf(family, id)) : -1;
  if (!flags || at < 0) return stylesXml;
  const end = stylesXml.indexOf('</w:style>', at);
  let style = stylesXml.slice(at, end);
  const put = (name: string, xml: string, before: string) => {
    if (new RegExp(`<w:${name}\\b`).test(style)) return;
    const i = style.search(new RegExp(`<w:(?:${before})\\b`));
    style = i < 0 ? style + xml : style.slice(0, i) + xml + style.slice(i);
  };
  const late = 'rsid|pPr|rPr', mid = `hidden|uiPriority|semiHidden|unhideWhenUsed|qFormat|locked|${late}`;
  if (flags.aliases) put('aliases', `<w:aliases w:val="${esc(flags.aliases)}"/>`, `basedOn|next|link|autoRedefine|${mid}`);
  const other = flags.link && linkId(flags.link);
  if (other && headOf(family === 'paragraph' ? 'character' : 'paragraph', other).test(stylesXml)) put('link', `<w:link w:val="${esc(other)}"/>`, `autoRedefine|${mid}`);
  if (flags.autoRedefine) put('autoRedefine', '<w:autoRedefine/>', mid);
  if (flags.locked) put('locked', '<w:locked/>', late);
  return stylesXml.slice(0, at) + style + stylesXml.slice(end);
}
