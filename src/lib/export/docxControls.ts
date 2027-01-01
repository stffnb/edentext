// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Post-pack pass for DOCX content controls (utils/docxSdt.ts). The serializer leaves a marker
// element in what a control holds; neighbours naming the same control are wrapped in one
// w:sdt, and the data parts their bindings point at follow the text.

import { strFromU8, strToU8 } from 'fflate';
import { unzipSync, passOn as zipSync } from './zipParts';
import { carriedXml, type Carried } from '../utils/docxCarry';
import { parseSdt, parseSdtPr, sdtSigns, docsWithin, formValue, isPasted, signOf, signWas, type SdtEntry } from '../utils/docxSdt';
import {
  APP_STORE, CORE_STORE, bindingsOf, boundNode, controlPartEntry, hintLine, kidOf, parseData, placeholderOf, type DataPart, type PlaceholderPart,
} from '../utils/docxControlParts';
import type { ContentControlAttrs } from '../editor/extensions/contentControl';

// A block, row or cell names its controls by HELD in itself or its properties, the runs of a
// line by FROM, which counts until the next; a form control's w:sdtPr is a FORM.
const HELD = 'w:edenHeld', FROM = 'w:edenFrom', FORM = 'w:edenForm';

let refs: { value: string; form?: ContentControlAttrs }[] = [];
let signs: Map<string, string>[] = [];
// The placeholders no glossary part of the opened file holds, by the name made from the text.
let hints = new Map<string, string>();
const hintName = (text: string): string => { const name = `Placeholder_${signOf(text)}`; hints.set(name, text); return name; };
/** The w:placeholder of a control of the editor's own, its text going into the glossary. */
export const hintPr = (text: string): string => `<w:placeholder><w:docPart w:val="${hintName(text)}"/></w:placeholder>`;

/** Starts a save: the signs of the controls as the document holds them now. */
export function beginControls(...roots: unknown[]): void {
  refs = [];
  hints = new Map();
  signs = docsWithin(roots).map((doc) => sdtSigns(doc as Parameters<typeof sdtSigns>[0]));
}
const marker = (tag: string, value: unknown): string =>
  (typeof value === 'string' && value ? `<${tag} w:val="${refs.push({ value })}"/>` : '');
export const heldMarker = (value: unknown): string => marker(HELD, value);
/** For the first run of another control than the one before; '' ends it. */
export const fromMarker = (value: unknown): string => marker(FROM, value) || `<${FROM} w:val="0"/>`;
const FORM_KIND = { checkbox: 'w14:checkbox', dropdown: 'dropDownList', combobox: 'comboBox', date: 'date', text: 'text' };
/** For a form control's w:sdtPr read from a file; '' for one of the editor's own. */
export const formMarker = (a: ContentControlAttrs): string =>
  (parseSdtPr(parseSdt(a.docxSdt)[0]?.pr).some((c) => c.name === FORM_KIND[a.kind]) ? `<${FORM} w:val="${refs.push({ value: a.docxSdt, form: a })}"/>` : '');
export const controlMark = (node: { marks?: { type: string; attrs?: Record<string, unknown> }[] }): string =>
  String(node.marks?.find((m) => m.type === 'docxSdt')?.attrs?.docxSdt ?? '');

type El = { name: string; start: number; end: number; inner: number; tail: number; attrs: string; kids: El[] };
type Edit = { at: number; to?: number; text: string };
type Item = { el: El; path: SdtEntry[] };
type Wrap = { entry: SdtEntry; pr: Carried[]; form?: ContentControlAttrs; text: string | null; many?: boolean; extra: boolean; edit: Edit };

function parse(xml: string): El {
  const root: El = { name: '', start: 0, end: xml.length, inner: 0, tail: xml.length, attrs: '', kids: [] };
  const stack = [root];
  for (const m of xml.matchAll(/<(\/?)([\w:.-]+)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    const top = stack[stack.length - 1], end = m.index + m[0].length;
    if (m[1]) { top.end = end; top.tail = m.index; if (stack.length > 1) stack.pop(); continue; }
    const el: El = { name: m[2], start: m.index, end, inner: end, tail: end, attrs: m[3], kids: [] };
    top.kids.push(el);
    if (!m[4]) stack.push(el);
  }
  return root;
}

const PROPS: Record<string, string> = { 'w:tbl': 'w:tblPr', 'w:tr': 'w:trPr', 'w:tc': 'w:tcPr' };
const BLOCKS = new Set(['w:p', 'w:tbl', 'w:tr', 'w:tc']);
const LINES = new Set(['w:p', 'w:hyperlink', 'w:ins', 'w:del', 'w:moveFrom', 'w:moveTo', 'w:fldSimple', 'w:smartTag']);
const POINTS = /^w:(?:pPr|bookmark|comment(?!Ref)|move(?:From|To)Range|proofErr|perm|eden)/;
const PLAIN = ['text', 'dropDownList', 'comboBox', 'date', 'w14:checkbox'];
const SINGLE = [...PLAIN, 'picture'];

const pathOf = (value: string): SdtEntry[] => parseSdt(refs[Number(value) - 1]?.value);
const numOf = (el: El): string => /w:val="(\d+)"/.exec(el.attrs)?.[1] ?? '0';
const some = (el: El, test: (e: El) => boolean): boolean => test(el) || el.kids.some((k) => some(k, test));

const paragraphsIn = (els: El[]): number => els.reduce((n, e) => n + (e.name === 'w:p' ? 1 : paragraphsIn(e.kids)), 0);

// What the elements show as plain text, or null where they hold more than that.
function plainText(xml: string, els: El[]): string | null {
  let text = '';
  const walk = (el: El): boolean => {
    if (el.name === 'w:t') {
      text += new DOMParser().parseFromString(`<t>${xml.slice(el.inner, el.tail)}</t>`, 'application/xml').documentElement.textContent ?? '';
      return true;
    }
    if (['w:pPr', 'w:rPr', 'w:tcPr', 'w:del', 'w:moveFrom'].includes(el.name) || (POINTS.test(el.name) && el.name !== FORM)) return true;
    return ['w:p', 'w:r', 'w:tc', 'w:ins', 'w:moveTo', 'w:hyperlink', 'w:smartTag', 'w:sdt', 'w:sdtContent', 'w:sdtPr'].includes(el.name) && el.kids.every(walk);
  };
  return els.every(walk) && paragraphsIn(els) < 2 ? text : null;
}

// The wraps of one part and the edits that write it.
function wrapPart(xml: string): { edits: Edit[]; wraps: Wrap[] } {
  const edits: Edit[] = [], wraps: Wrap[] = [];
  const balanced = (els: El[]): boolean => {
    let depth = 0, sound = true;
    const walk = (el: El) => {
      if (el.name === 'w:fldChar') { depth += el.attrs.includes('"begin"') ? 1 : el.attrs.includes('"end"') ? -1 : 0; sound &&= depth >= 0; }
      el.kids.forEach(walk);
    };
    els.forEach(walk);
    return sound && !depth;
  };
  const wrap = (items: Item[], entry: SdtEntry, extra: boolean, then: Item[]) => {
    const els = items.map((i) => i.el);
    if (!balanced(els)) return group(then);
    const edit: Edit = { at: els[0].start, text: '' }, close: Edit = { at: els[els.length - 1].end, text: '' };
    edits.push(edit);
    const pr = parseSdtPr(entry.pr);
    wraps.push({ entry, pr, text: pr.some((c) => PLAIN.includes(c.name)) ? plainText(xml, els) : null, many: paragraphsIn(els) > 1, extra, edit });
    group(then);
    edits.push(close);
    closes.set(edit, close);
  };
  // Everything from a control's first element to its last is inside it: what was added
  // between carries no control of its own.
  const group = (items: Item[]): void => {
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].path[0];
      if (!entry) continue;
      let j = items.length - 1;
      while (items[j].path[0]?.k !== entry.k) j--;
      const run = items.slice(i, j + 1);
      const added = run.some((it) => it.path[0]?.k !== entry.k && !POINTS.test(it.el.name)
        && (it.el.name !== 'w:p' || some(it.el, (e) => e.name === 'w:t' || e.name === 'w:drawing')));
      const inner = run.map((it) => (it.path[0]?.k === entry.k ? { ...it, path: it.path.slice(1) } : it));
      const blocks = BLOCKS.has(items[i].el.name) && run.length > 1;
      const kinds = parseSdtPr(entry.pr).map((c) => c.name);
      // What was put between the items of a repeating section belongs to the one before it.
      if (kinds.includes('w15:repeatingSection')) inner.forEach((it, n) => { if (n && !it.path.length) it.path = inner[n - 1].path.slice(0, 1); });
      if (blocks && kinds.some((k) => SINGLE.includes(k))) {
        // A control of a single value holds one paragraph; the rest stands beside it.
        const own = run.flatMap((it, n) => (it.path[0]?.k === entry.k ? [n] : []));
        const at = own.find((n) => some(run[n].el, (e) => e.name === 'w:t' || e.name === 'w:drawing')) ?? own[0];
        group(inner.slice(0, at));
        wrap([run[at]], entry, true, [inner[at]]);
        group(inner.slice(at + 1));
      } else wrap(run, entry, added, inner);
      i = j;
    }
  };
  // A line's elements with the control each stands in: the last FROM before it, and for a
  // link or a recorded change what all its content shares.
  const line = (el: El, now: { path: SdtEntry[] }): { path: SdtEntry[] | null; nested: (above: number) => void } => {
    const own: { el: El; path: SdtEntry[] | null; nested: (above: number) => void }[] = [];
    for (const k of el.kids) {
      if (k.name === FROM) now.path = pathOf(numOf(k));
      else if (POINTS.test(k.name)) own.push({ el: k, path: null, nested: () => {} });
      else if (LINES.has(k.name)) own.push({ el: k, ...line(k, now) });
      else own.push({ el: k, path: now.path, nested: () => {} });
    }
    const said = own.flatMap((o) => (o.path ? [o.path] : []));
    const shared = said.length ? said.reduce((a, b) => a.slice(0, a.findIndex((e, i) => e.k !== b[i]?.k) < 0 ? a.length : a.findIndex((e, i) => e.k !== b[i]?.k))) : null;
    return { path: shared, nested: (above) => {
      group(own.map((o) => ({ el: o.el, path: (o.path ?? []).slice(above) })));
      for (const o of own) o.nested(o.path?.length ?? 0);
    } };
  };
  const walk = (el: El) => {
    if (el.name === HELD || el.name === FROM) edits.push({ at: el.start, to: el.end, text: '' });
    else if (el.name === FORM) {
      const ref = refs[Number(numOf(el)) - 1], entry = parseSdt(ref?.value)[0], edit: Edit = { at: el.start, to: el.end, text: '' };
      edits.push(edit);
      if (entry && ref.form) wraps.push({ entry, pr: parseSdtPr(entry.pr), form: ref.form, text: ref.form.text ?? '', extra: false, edit });
    } else if (el.name === 'w:p') line(el, { path: [] }).nested(0);
    else if (el.kids.some((k) => BLOCKS.has(k.name))) {
      group(el.kids.map((k) => {
        const at = k.name === 'w:p' ? k : k.kids.find((x) => x.name === PROPS[k.name]);
        const held = BLOCKS.has(k.name) ? at?.kids.find((x) => x.name === HELD) : undefined;
        return { el: k, path: held ? pathOf(numOf(held)) : [] };
      }));
    }
    el.kids.forEach(walk);
  };
  const closes = new Map<Edit, Edit>();
  walk(parse(xml));
  for (const [open, close] of closes) (open as Edit & { close?: Edit }).close = close;
  return { edits, wraps };
}

const without = (pr: Carried[], ...names: string[]): Carried[] => pr.filter((c) => !names.includes(c.name));
const el = (name: string, attrs: Record<string, string> = {}, kids: Carried[] = []): Carried => ({ name, attrs, kids });
const hexOf = (c: string) => (c.codePointAt(0) ?? 0x2610).toString(16).toUpperCase();

// A form control's properties with what the editor has changed in them; `hint` is the text its
// placeholder's name stands for in the opened file's glossary.
function formPr(pr: Carried[], a: ContentControlAttrs, hint: string | undefined): Carried[] {
  const next = without(pr, 'alias', 'tag', 'showingPlcHdr');
  if (a.kind !== 'checkbox' && a.placeholder && (hint === undefined || hintLine(hint) !== a.placeholder)) {
    const own = el('placeholder', {}, [el('docPart', { val: hintName(a.placeholder) })]);
    next.splice(0, next.length, ...without(next, 'placeholder'), own);
  }
  if (a.alias) next.push(el('alias', { val: a.alias }));
  if (a.tag) next.push(el('tag', { val: a.tag }));
  if (a.kind !== 'checkbox' && !a.text) next.push(el('showingPlcHdr'));
  const kind = next.find((c) => c.name === FORM_KIND[a.kind])!;
  const set = (tag: string, val: string) => {
    const kid = kidOf(kind.kids, tag);
    if (kid) kid.attrs.val = val; else if (val) kind.kids.push(el(tag, { val }));
  };
  if (a.kind === 'checkbox') {
    const on = kidOf(kind.kids, 'w14:checked')?.attrs.val;
    if (/^(?:1|true|on)$/.test(on ?? '0') !== a.checked) set('w14:checked', a.checked ? '1' : '0');
    for (const [tag, char] of [['w14:checkedState', a.checkedChar], ['w14:uncheckedState', a.uncheckedChar]] as const) {
      if (char && parseInt(kidOf(kind.kids, tag)?.attrs.val ?? '', 16) !== char.codePointAt(0)) set(tag, hexOf(char));
    }
  } else if (a.kind === 'date') {
    if (a.date !== (kind.attrs.fullDate ?? '').slice(0, 10)) {
      if (a.date) kind.attrs.fullDate = `${a.date}T00:00:00Z`; else delete kind.attrs.fullDate;
    }
    if (a.dateFormat) set('dateFormat', a.dateFormat);
    if (a.dateLang) set('lid', a.dateLang);
  } else if (a.kind !== 'text') {
    const read = kind.kids.map((i) => [i.attrs.displayText || i.attrs.value || '', i.attrs.value || i.attrs.displayText || '']);
    if (JSON.stringify(read) !== JSON.stringify((a.items ?? []).map((i) => [i.display, i.value]))) {
      kind.kids = (a.items ?? []).map((i) => el('listItem', { displayText: i.display, value: i.value }));
    }
  }
  return next;
}

// The value a data part holds for a control showing `text`, null where that is not certain.
function storedValue(pr: Carried[], text: string | null, form: ContentControlAttrs | undefined, old: string): string | null {
  const kind = pr.find((c) => PLAIN.includes(c.name));
  if (!kind || text == null) return null;
  if (kind.name === 'w14:checkbox') {
    const on = /^(?:1|true|on)$/.test(kidOf(kind.kids, 'w14:checked')?.attrs.val ?? '0');
    return /^(?:true|false)$/.test(old) ? String(on) : /^[01]$/.test(old) ? (on ? '1' : '0') : null;
  }
  if (!text) return '';
  if (kind.name === 'text') return /[\t\n\r]/.test(text) ? null : text;
  if (kind.name === 'date') {
    const as = kidOf(kind.kids, 'storeMappedDataAs')?.attrs.val ?? 'dateTime';
    if (as === 'text') return text;
    const day = form ? form.date : (kind.attrs.fullDate ?? '').slice(0, 10);
    return !day ? null : old.startsWith(day) ? old : as === 'date' ? day : `${day}T00:00:00`;
  }
  const item = kind.kids.find((i) => (i.attrs.displayText || i.attrs.value) === text);
  return item ? item.attrs.value ?? text : kind.name === 'comboBox' ? text : null;
}

// Properties without a value that is no longer the one shown, or a kind of one paragraph over more.
function changedPr(pr: Carried[], w: Wrap): Carried[] {
  const next = w.form ? pr : without(pr, 'showingPlcHdr', ...(w.many ? SINGLE : []));
  for (const kind of next) {
    if (kind.name === 'date' && !w.form) delete kind.attrs.fullDate;
    if (kind.name === 'w14:checkbox' && !w.form) {
      const is = (tag: string) => w.text != null && parseInt(kidOf(kind.kids, tag)?.attrs.val ?? '', 16) === w.text.trim().codePointAt(0);
      const state = is('w14:checkedState') ? '1' : is('w14:uncheckedState') ? '0' : null;
      const checked = kidOf(kind.kids, 'w14:checked');
      if (state && checked) checked.attrs.val = state; else if (state) kind.kids.unshift(el('w14:checked', { val: state }));
    }
    if (kind.name === 'dropDownList' || kind.name === 'comboBox') {
      const item = kind.kids.find((i) => (i.attrs.displayText || i.attrs.value) === w.text);
      if (item?.attrs.value && 'lastValue' in kind.attrs) kind.attrs.lastValue = item.attrs.value; else delete kind.attrs.lastValue;
    }
  }
  return next;
}

type Store = { doc: Document; path: string; part?: DataPart; used: boolean; dirty: boolean; set: Map<Node, string> };
// The document properties a cover page's controls show, made anew where the save left them out.
const PROPERTY = /\/(?:[\w.-]+:)?(?:coreProperties|Properties)(?:\[1\])?\/(?:[\w.-]+:)?(title|subject|creator|keywords|description|category|contentStatus|Company|Manager)(?:\[1\])?$/;
const DC = 'http://purl.org/dc/elements/1.1/';

/** The pass: wraps every part's controls and brings their data and placeholder parts along. */
export function applyControlsDocx(bytes: Uint8Array, carried: readonly string[], parts: (files: Record<string, Uint8Array>) => string[], styleId: (name: string) => string): Uint8Array {
  if (!refs.length && !hints.size) return bytes;
  const files = unzipSync(bytes);
  const read = parts(files).flatMap((path) => {
    const xml = strFromU8(files[path]);
    return xml.includes('<w:eden') ? [{ path, xml, ...wrapPart(xml) }] : [];
  });
  const wraps = read.flatMap((p) => p.wraps);
  const entries = carried.map((e) => controlPartEntry(e)?.part).filter((p) => p != null);

  const hintOf = (pr: Carried[]) => entries.find((p): p is PlaceholderPart => p.kind === 'placeholder' && p.name === placeholderOf(pr))?.text;

  const stores = new Map<string, Store | null>();
  const storeOf = (id: string): Store | null => {
    const key = id.toUpperCase();
    if (!stores.has(key)) {
      const part = entries.find((p): p is DataPart => p.kind === 'data' && p.id.toUpperCase() === key);
      const path = key === CORE_STORE ? 'docProps/core.xml' : key === APP_STORE ? 'docProps/app.xml' : '';
      const xml = part?.xml ?? (path && files[path] ? strFromU8(files[path]) : '');
      const doc = xml ? parseData(xml) : null;
      stores.set(key, doc && { doc, path, part, used: false, dirty: false, set: new Map() });
    }
    return stores.get(key)!;
  };

  const ids = new Set<string>(), own = new Set(wraps.map((w) => kidOf(w.pr, 'id')?.attrs.val));
  let nextId = 1;
  const isChanged = (w: Wrap) => (w.form ? signOf(formValue(w.form)) !== signWas(w.entry) : w.extra || !signs.every((s) => (s.get(w.entry.k) ?? signWas(w.entry)) === signWas(w.entry)));
  const nodeOf = (b: Carried) => { const s = storeOf(b.attrs.storeItemID); return s && boundNode(s.doc, b.attrs.xpath, b.attrs.prefixMappings); };
  const settled = new Map<Wrap, { pr: Carried[]; changed: boolean }>();
  // The changed ones set the data; another control bound to the same value then stays bound
  // only where it shows that value too, since the bound value is what a reader displays. A
  // pasted one sets only what no control of the document itself is bound to.
  const claimed = new Set<Node | null>(wraps.flatMap((w) => (isPasted(w.entry) ? [] : bindingsOf(w.pr).map(nodeOf))));
  const rank = (w: Wrap, changed: boolean) => (isPasted(w.entry) ? 2 : changed ? 0 : 1);
  for (const [w, changed] of wraps.map((x) => [x, isChanged(x)] as const).sort((a, b) => rank(...a) - rank(...b))) {
    const pasted = isPasted(w.entry);
    let pr = w.form ? formPr(w.pr, w.form, hintOf(w.pr)) : w.pr;
    if (changed) pr = changedPr(pr, w);
    const drop: Carried[] = [];
    for (const b of bindingsOf(pr)) {
      const store = storeOf(b.attrs.storeItemID);
      if (!store) { if (changed || pasted) drop.push(b); continue; }
      let node = nodeOf(b);
      const shown = kidOf(pr, 'showingPlcHdr') ? '' : w.text;
      const property = !store.part && !node && w.text ? PROPERTY.exec(b.attrs.xpath)?.[1] : null;
      if (property && !kidOf(pr, 'showingPlcHdr')) {
        const root = store.doc.documentElement;
        node = store.doc.createElementNS(/^(?:title|subject|creator|description)$/.test(property) ? DC : root.namespaceURI, /^(?:title|subject|creator|description)$/.test(property) ? `dc:${property}` : root.prefix ? `${root.prefix}:${property}` : property);
        root.appendChild(node);
        node.textContent = w.text;
        store.dirty = true;
      }
      const now = node?.textContent ?? '';
      if (pasted ? !claimed.has(node) : changed) {
        const value = node && b.name === 'dataBinding' ? storedValue(pr, shown, w.form, now) : null;
        if (value == null || (store.set.get(node!) ?? value) !== value) { drop.push(b); continue; }
        store.set.set(node!, value);
        if (now !== value) { node!.textContent = value; store.dirty = true; }
      } else if ((pasted || (node && store.set.has(node))) && !(node && storedValue(pr, shown, w.form, now) === now)) {
        drop.push(b);
        continue;
      }
      store.used = true;
    }
    settled.set(w, { pr: pr.filter((c) => !drop.includes(c)), changed });
  }
  for (const w of wraps) {
    const { pr, changed } = settled.get(w)!;
    const id = kidOf(pr, 'id');
    if (id) {
      if (ids.has(id.attrs.val)) { while (own.has(String(nextId))) nextId++; id.attrs.val = String(nextId++); }
      ids.add(id.attrs.val);
    }
    const style = kidOf(kidOf(pr, 'rPr')?.kids ?? [], 'rStyle');
    if (style) style.attrs.val = styleId(style.attrs.val);
    const close = (w.edit as Edit & { close?: Edit }).close;
    // Parsed once more, the properties stand in the schema's order.
    const xml = carriedXml(parseSdtPr(carriedXml(pr)));
    if (w.form) w.edit.text = xml;
    else if (close && !(changed && kidOf(pr, 'temporary'))) {
      w.edit.text = `<w:sdt><w:sdtPr>${xml}</w:sdtPr><w:sdtContent>`;
      close.text = '</w:sdtContent></w:sdt>';
    }
  }

  for (const p of read) {
    let out = '', at = 0;
    for (const e of [...p.edits].sort((a, b) => a.at - b.at)) { out += p.xml.slice(at, e.at) + e.text; at = Math.max(e.at, e.to ?? e.at); }
    files[p.path] = strToU8(declare15(out + p.xml.slice(at)));
  }
  const rels: string[] = [];
  for (const s of stores.values()) {
    if (!s?.used && !s?.dirty) continue;
    const xml = s.dirty ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${new XMLSerializer().serializeToString(s.doc.documentElement)}` : s.part?.xml ?? '';
    if (s.part) rels.push(addDataPart(files, s.part, xml));
    else if (s.dirty) files[s.path] = strToU8(xml);
  }
  const names = new Set([...settled.values()].map((s) => placeholderOf(s.pr)));
  const texts = entries.filter((p): p is PlaceholderPart => p.kind === 'placeholder' && names.has(p.name));
  for (const [name, text] of hints) if (!texts.some((p) => p.name === name)) texts.push({ kind: 'placeholder', name, guid: '', text });
  if (texts.length) rels.push(addGlossary(files, texts));
  link(files, 'word/_rels/document.xml.rels', rels);
  const out: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const [path, data] of Object.entries(files)) out[path] = [data, { level: 6 }];
  return zipSync(out);
}

// A part with the later extension's elements declares it ignorable for a reader without it.
function declare15(xml: string): string {
  if (!xml.includes('<w15:')) return xml;
  return xml.replace(/<w:(?:document|hdr|ftr|footnotes|endnotes)\b[^>]*>/, (tag) => {
    const add = (t: string, name: string, uri: string) => (t.includes(` xmlns:${name}=`) ? t : t.replace(/^<w:\w+/, `$& xmlns:${name}="${uri}"`));
    const t = add(add(tag, 'mc', 'http://schemas.openxmlformats.org/markup-compatibility/2006'), 'w15', 'http://schemas.microsoft.com/office/word/2012/wordml');
    if (!/\smc:Ignorable="/.test(t)) return t.replace(/^<w:\w+/, '$& mc:Ignorable="w15"');
    return t.replace(/\smc:Ignorable="([^"]*)"/, (m, names: string) => (names.split(/\s+/).includes('w15') ? m : ` mc:Ignorable="${`${names} w15`.trim()}"`));
  });
}

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL_ROOT = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function link(files: Record<string, Uint8Array>, path: string, list: string[]): void {
  if (!list.length) return;
  const xml = strFromU8(files[path]).replace(/<Relationships\b([^>]*?)\s*\/>/, '<Relationships$1></Relationships>');
  let id = Math.max(0, ...Array.from(xml.matchAll(/Id="rId(\d+)"/g), (m) => Number(m[1])));
  files[path] = strToU8(xml.replace('</Relationships>', `${list.map((r) => `<Relationship Id="rId${++id}" ${r}/>`).join('')}</Relationships>`));
}
function typed(files: Record<string, Uint8Array>, part: string, type: string): void {
  const path = '[Content_Types].xml';
  files[path] = strToU8(strFromU8(files[path]).replace('</Types>', `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/></Types>`));
}

/** Adds a custom XML part to the package and links it to the document. */
export function addCustomXml(files: Record<string, Uint8Array>, id: string, schema: string, xml: string): void {
  link(files, 'word/_rels/document.xml.rels', [addDataPart(files, { id, schemas: [schema] }, xml)]);
}

function addDataPart(files: Record<string, Uint8Array>, part: Pick<DataPart, 'id' | 'schemas'>, xml: string): string {
  let n = 1;
  while (files[`customXml/item${n}.xml`]) n++;
  files[`customXml/item${n}.xml`] = strToU8(xml);
  files[`customXml/itemProps${n}.xml`] = strToU8(`${HEAD}<ds:datastoreItem ds:itemID="${esc(part.id)}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml">`
    + `<ds:schemaRefs>${part.schemas.map((s) => `<ds:schemaRef ds:uri="${esc(s)}"/>`).join('')}</ds:schemaRefs></ds:datastoreItem>`);
  files[`customXml/_rels/item${n}.xml.rels`] = strToU8(`${HEAD}${REL_ROOT}<Relationship Id="rId1" Type="${R}/customXmlProps" Target="itemProps${n}.xml"/></Relationships>`);
  typed(files, `customXml/itemProps${n}.xml`, 'customXmlProperties');
  return `Type="${R}/customXml" Target="../customXml/item${n}.xml"`;
}

// The placeholders' texts, which an emptied control shows again, in the glossary document.
function addGlossary(files: Record<string, Uint8Array>, list: PlaceholderPart[]): string {
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const para = (text: string) => `<w:p><w:r><w:rPr><w:rStyle w:val="PlaceholderText"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  files['word/glossary/document.xml'] = strToU8(`${HEAD}<w:glossaryDocument ${ns}><w:docParts>${list.map((p) =>
    `<w:docPart><w:docPartPr><w:name w:val="${esc(p.name)}"/><w:category><w:name w:val="General"/><w:gallery w:val="placeholder"/></w:category>`
    + `<w:types><w:type w:val="bbPlcHdr"/></w:types><w:behaviors><w:behavior w:val="content"/></w:behaviors>${p.guid ? `<w:guid w:val="${esc(p.guid)}"/>` : ''}</w:docPartPr>`
    + `<w:docPartBody>${p.text.split('\n').map(para).join('')}</w:docPartBody></w:docPart>`).join('')}</w:docParts></w:glossaryDocument>`);
  files['word/glossary/styles.xml'] = strToU8(`${HEAD}<w:styles ${ns}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>`
    + '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style>'
    + '<w:style w:type="character" w:styleId="PlaceholderText"><w:name w:val="Placeholder Text"/><w:basedOn w:val="DefaultParagraphFont"/><w:rPr><w:color w:val="808080"/></w:rPr></w:style></w:styles>');
  files['word/glossary/_rels/document.xml.rels'] = strToU8(`${HEAD}${REL_ROOT}<Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/></Relationships>`);
  typed(files, 'word/glossary/document.xml', 'wordprocessingml.document.glossary');
  typed(files, 'word/glossary/styles.xml', 'wordprocessingml.styles');
  return `Type="${R}/glossaryDocument" Target="glossary/document.xml"`;
}
