// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a DOCX content control refers to outside the text: the custom XML part it is bound to
// and its placeholder's text in the glossary, each an entry of the document's carried DOCX
// settings (storage/docxCompat.ts); and the value a simple binding points at.

import type { Carried } from './docxCarry';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DS = 'http://schemas.openxmlformats.org/officeDocument/2006/customXml';
export const CORE_STORE = '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}';
export const APP_STORE = '{6668398D-A668-4E3E-A5EB-62B293D839F1}';
const MAX_PART = 1 << 17;
const MAX_ALL = 1 << 18;

export type DataPart = { kind: 'data'; id: string; schemas: string[]; xml: string };
export type PlaceholderPart = { kind: 'placeholder'; name: string; guid: string; text: string };
const PREFIX = 'control-part:';
const GUID = /^\{[\dA-F]{8}(?:-[\dA-F]{4}){3}-[\dA-F]{12}\}$/i;

/** An entry as the part it holds and the name it goes by, or null for any other entry. */
export function controlPartEntry(entry: string): { name: string; part: DataPart | PlaceholderPart } | null {
  if (!entry.startsWith(PREFIX) || entry.length > 2 * MAX_PART) return null;
  let p: DataPart | PlaceholderPart;
  try { p = JSON.parse(entry.slice(PREFIX.length)); } catch { return null; }
  if (p?.kind === 'data' && GUID.test(p.id) && typeof p.xml === 'string' && p.xml.length <= MAX_PART && Array.isArray(p.schemas) && p.schemas.every((s) => typeof s === 'string')) {
    return { name: `data ${p.id.toUpperCase()}`, part: p };
  }
  if (p?.kind === 'placeholder' && typeof p.name === 'string' && typeof p.text === 'string' && typeof p.guid === 'string') return { name: `placeholder ${p.name}`, part: p };
  return null;
}

/** A data part's XML as a document; null for anything but plain well-formed elements. */
export function parseData(xml: string): Document | null {
  if (/<!(?:DOCTYPE|ENTITY)/i.test(xml)) return null;
  const doc = new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ''), 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

export const kidOf = (list: readonly Carried[], name: string): Carried | undefined => list.find((c) => c.name === name);
export const bindingsOf = (pr: readonly Carried[]): Carried[] => pr.filter((c) => c.name === 'dataBinding' || c.name === 'w15:dataBinding');
export const placeholderOf = (pr: readonly Carried[]): string => kidOf(pr, 'placeholder')?.kids[0]?.attrs.val ?? '';

/** The parts the controls of an opened file refer to, an entry each. */
export function controlPartEntries(controls: Carried[][], files: Record<string, Uint8Array>): string[] {
  const text = (path: string) => (files[path] ? new TextDecoder().decode(files[path]) : '');
  const out: string[] = [];
  const stores = new Set(controls.flatMap((pr) => bindingsOf(pr).map((b) => b.attrs.storeItemID.toUpperCase())));
  let room = MAX_ALL;
  const items = Object.keys(files).map((p) => /^customXml\/item(\d+)\.xml$/.exec(p)).filter((m) => m !== null).sort((a, b) => Number(a[1]) - Number(b[1]));
  for (const [path, n] of stores.size ? items : []) {
    const target = /Target="([^"]*itemProps[^"]*)"/.exec(text(`customXml/_rels/item${n}.xml.rels`))?.[1].replace(/^.*\//, '');
    const props = parseData(text(`customXml/${target ?? `itemProps${n}.xml`}`))?.documentElement;
    const id = props?.getAttributeNS(DS, 'itemID') ?? '';
    if (!stores.has(id.toUpperCase())) continue;
    const xml = text(path);
    if (xml.length > Math.min(MAX_PART, room) || !parseData(xml)) continue;
    room -= xml.length;
    const schemas = Array.from(props!.getElementsByTagNameNS(DS, 'schemaRef'), (r) => r.getAttributeNS(DS, 'uri') ?? '');
    out.push(PREFIX + JSON.stringify({ kind: 'data', id, schemas, xml } satisfies DataPart));
  }
  const names = new Set(controls.map(placeholderOf).filter(Boolean));
  const glossary = names.size ? parseData(text('word/glossary/document.xml')) : null;
  for (const part of Array.from(glossary?.getElementsByTagNameNS(W, 'docPart') ?? [])) {
    const val = (tag: string) => part.getElementsByTagNameNS(W, tag)[0]?.getAttributeNS(W, 'val') ?? '';
    const name = val('name'), body = part.getElementsByTagNameNS(W, 'docPartBody')[0];
    if (!body || !names.delete(name)) continue;
    const shown = Array.from(body.getElementsByTagNameNS(W, 'p'), (p) => Array.from(p.getElementsByTagNameNS(W, 't'), (t) => t.textContent ?? '').join('')).join('\n');
    out.push(PREFIX + JSON.stringify({ kind: 'placeholder', name, guid: GUID.test(val('guid')) ? val('guid') : '', text: shown.slice(0, 2048) } satisfies PlaceholderPart));
  }
  return out;
}

/** The node a plain path (`/a:root[1]/a:name[1]`, an attribute last) names; null where the
 *  path says more than that or leads nowhere. */
export function boundNode(doc: Document, xpath: string, prefixMappings = ''): Element | Attr | null {
  const uris = new Map(Array.from(prefixMappings.matchAll(/xmlns(?::([\w.-]+))?\s*=\s*(['"])(.*?)\2/g), (m) => [m[1] ?? '', m[3]]));
  if (!/^(?:\/@?(?:[\w.-]+:)?[\w.-]+(?:\[\d+\])?)+$/u.test(xpath)) return null;
  let at: Element | null = null;
  const steps = xpath.slice(1).split('/');
  for (const [i, step] of steps.entries()) {
    const m = /^(@?)(?:([\w.-]+):)?([\w.-]+?)(?:\[(\d+)\])?$/u.exec(step);
    if (!m || (m[2] && !uris.has(m[2]))) return null;
    const uri = m[2] ? uris.get(m[2])! : null;
    if (m[1]) return i === steps.length - 1 && at ? at.getAttributeNodeNS(uri, m[3]) : null;
    const among: Element[] = i ? Array.from(at!.children) : [doc.documentElement];
    at = among.filter((e) => e.localName === m[3] && (e.namespaceURI || null) === (uri || null))[Number(m[4] ?? 1) - 1] ?? null;
    if (!at) return null;
  }
  return at && !at.children.length ? at : null;
}
