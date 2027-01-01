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

const partText = (files: Record<string, Uint8Array>, path: string) => (files[path] ? new TextDecoder().decode(files[path]) : '');

// The file's custom XML parts that name their store, in order.
function dataItems(files: Record<string, Uint8Array>): { path: string; id: string; props: Element }[] {
  const items = Object.keys(files).map((p) => /^customXml\/item(\d+)\.xml$/.exec(p)).filter((m) => m !== null).sort((a, b) => Number(a[1]) - Number(b[1]));
  return items.flatMap(([path, n]) => {
    const target = /Target="([^"]*itemProps[^"]*)"/.exec(partText(files, `customXml/_rels/item${n}.xml.rels`))?.[1].replace(/^.*\//, '');
    const props = parseData(partText(files, `customXml/${target ?? `itemProps${n}.xml`}`))?.documentElement;
    return props ? [{ path, id: props.getAttributeNS(DS, 'itemID') ?? '', props }] : [];
  });
}

/** A placeholder's text as the one line a control shows. */
export const hintLine = (text: string): string => text.replace(/\s*\n\s*/g, ' ');

/** The placeholder texts of a file's glossary by name, its paragraphs a line each. */
export function placeholderTexts(files: Record<string, Uint8Array>): Map<string, { guid: string; text: string }> {
  const out = new Map<string, { guid: string; text: string }>();
  const glossary = files['word/glossary/document.xml'] ? parseData(partText(files, 'word/glossary/document.xml')) : null;
  for (const part of Array.from(glossary?.getElementsByTagNameNS(W, 'docPart') ?? [])) {
    const val = (tag: string) => part.getElementsByTagNameNS(W, tag)[0]?.getAttributeNS(W, 'val') ?? '';
    const name = val('name'), body = part.getElementsByTagNameNS(W, 'docPartBody')[0];
    if (!body || out.has(name)) continue;
    const shown = Array.from(body.getElementsByTagNameNS(W, 'p'), (p) => Array.from(p.getElementsByTagNameNS(W, 't'), (t) => t.textContent ?? '').join('')).join('\n');
    out.set(name, { guid: GUID.test(val('guid')) ? val('guid') : '', text: shown.slice(0, 2048) });
  }
  return out;
}

/** The parts the controls of an opened file refer to, an entry each. */
export function controlPartEntries(controls: Carried[][], files: Record<string, Uint8Array>): string[] {
  const text = (path: string) => partText(files, path);
  const out: string[] = [];
  const stores = new Set(controls.flatMap((pr) => bindingsOf(pr).map((b) => b.attrs.storeItemID.toUpperCase())));
  let room = MAX_ALL;
  for (const { path, id, props } of stores.size ? dataItems(files) : []) {
    if (!stores.has(id.toUpperCase())) continue;
    const xml = text(path);
    if (xml.length > Math.min(MAX_PART, room) || !parseData(xml)) continue;
    room -= xml.length;
    const schemas = Array.from(props.getElementsByTagNameNS(DS, 'schemaRef'), (r) => r.getAttributeNS(DS, 'uri') ?? '');
    out.push(PREFIX + JSON.stringify({ kind: 'data', id, schemas, xml } satisfies DataPart));
  }
  const names = new Set(controls.map(placeholderOf).filter(Boolean));
  for (const [name, p] of names.size ? placeholderTexts(files) : []) {
    if (names.has(name)) out.push(PREFIX + JSON.stringify({ kind: 'placeholder', name, ...p } satisfies PlaceholderPart));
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

const CONTENT = /^(?:p|r|t|tc|br|cr|tab|bookmarkStart|bookmarkEnd|proofErr|lastRenderedPageBreak)$/;
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
// What stands under an element, without the properties.
const within = (el: Element): Element[] => Array.from(el.children).filter((c) => !/^(?:p|r|tc)Pr$/.test(c.localName)).flatMap((c) => [c, ...within(c)]);

/** Puts the data a plain-text control is bound to in place of a text that says otherwise, as Word
 *  does on opening. The text stays where there is no such data, or an empty value, and where the
 *  control holds more than one paragraph of plain runs. */
export function boundDataShower(files: Record<string, Uint8Array>): (sdt: Element) => void {
  const stores = new Map<string, Document | null>();
  let items: ReturnType<typeof dataItems> | null = null;
  const storeOf = (id: string): Document | null => {
    if (!stores.has(id)) {
      const path = id === CORE_STORE ? 'docProps/core.xml' : id === APP_STORE ? 'docProps/app.xml' : (items ??= dataItems(files)).find((i) => i.id.toUpperCase() === id)?.path;
      const xml = path ? partText(files, path) : '';
      stores.set(id, xml ? parseData(xml) : null);
    }
    return stores.get(id)!;
  };
  return (sdt) => {
    const kid = (el: Element | undefined, name: string) => Array.from(el?.children ?? []).find((c) => c.namespaceURI === W && c.localName === name);
    const pr = kid(sdt, 'sdtPr'), content = kid(sdt, 'sdtContent'), binding = kid(pr, 'dataBinding'), kind = kid(pr, 'text');
    if (!pr || !content || !binding || !kind) return;
    const said = (name: string) => binding.getAttributeNS(W, name) ?? '';
    const store = storeOf(said('storeItemID').toUpperCase());
    const value = store && boundNode(store, said('xpath'), said('prefixMappings'))?.textContent;
    if (!value?.trim()) return;
    const inner = within(content);
    if (inner.some((e) => e.namespaceURI !== W || !CONTENT.test(e.localName) || e.hasAttribute('font')) || inner.filter((e) => e.localName === 'p').length > 1) return;
    const shown = inner.map((e) => (e.localName === 't' ? e.textContent : /^(?:br|cr|tab)$/.test(e.localName) ? ' ' : '')).join('');
    if (flat(shown) === flat(value)) return;
    const make = (name: string) => sdt.ownerDocument.createElementNS(W, `w:${name}`);
    const runs = inner.filter((e) => e.localName === 'r');
    const run = runs.shift() ?? (inner.find((e) => e.localName === 'p') ?? (inner.length ? null : content))?.appendChild(make('r'));
    if (!run) return;
    for (const r of runs) r.remove();
    const hint = kid(pr, 'showingPlcHdr');
    if (hint) {
      // The hint's look goes with it; the look the control names for its text takes its place.
      hint.remove();
      kid(run, 'rPr')?.remove();
      const own = kid(pr, 'rPr');
      if (own) run.prepend(own.cloneNode(true));
    }
    for (const c of Array.from(run.children)) if (c.localName !== 'rPr') c.remove();
    const lines = /^(?:1|true|on)$/.test(kind.getAttributeNS(W, 'multiLine') ?? '') ? value.split(/\r\n?|\n/) : [value.replace(/[\r\n]+/g, ' ')];
    lines.forEach((line, i) => {
      if (i) run.append(make('br'));
      line.split('\t').forEach((text, j) => {
        if (j) run.append(make('tab'));
        const t = make('t');
        t.textContent = text;
        t.setAttribute('xml:space', 'preserve');
        if (text) run.append(t);
      });
    });
  };
}
