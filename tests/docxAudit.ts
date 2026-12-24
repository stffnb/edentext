// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Opens and saves a small DOCX per WordprocessingML element and attribute, generated from
// the vendored schema, and says what the save kept (tests/unit/docx-coverage.test.ts).
import { unwrapNumFmt } from '../src/lib/utils/docxLevel';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { Editor } from '@tiptap/core';
import { afterAll } from 'vitest';
import { extensions } from '../src/lib/editor/extensions';
import { importDocx } from '../src/lib/import/docx';
import { importOdt } from '../src/lib/import/odt';
import { buildDocx } from '../src/lib/export/docx';
import { buildOdt } from '../src/lib/export/odt';
import { repairContent, repairZones } from '../src/lib/import/repairContent';
import { adoptLayout, firstSectionOwn, layout, resetLayout } from '../src/lib/storage/pageLayout.svelte';
import { exportLanguageOf } from '../src/lib/storage/documentLanguage';
import { docxOf, type DocxParts } from './docxFixture';

// ---- the schema -------------------------------------------------------------
export type Attr = { name: string; type: string; required: boolean };
type Type = { attrs: Attr[]; children: { name: string; type: string; required: boolean }[] };

const XSD = new DOMParser().parseFromString(
  readFileSync(resolve(__dirname, 'schemas/ooxml/wml.xsd'), 'utf8'), 'application/xml');
const named = new Map(Array.from(XSD.documentElement.children, (el) => [`${el.localName}:${el.getAttribute('name')}`, el]));
const types = new Map<string, Type>();

/** A complex type's attributes and children in the schema's order, groups and bases resolved.
 *  A name of another schema keeps its prefix (`m:oMath`, `r:id`). */
export function typeOf(name: string): Type {
  const known = types.get(name);
  if (known) return known;
  const out: Type = { attrs: [], children: [] };
  types.set(name, out);
  const walk = (el: Element, optional: boolean): void => {
    for (const c of Array.from(el.children)) {
      const ref = c.getAttribute('ref');
      const opt = optional || c.getAttribute('minOccurs') === '0' || el.localName === 'choice';
      if (c.localName === 'element') {
        const n = ref ?? c.getAttribute('name')!;
        if (!out.children.some((x) => x.name === n)) out.children.push({ name: n, type: c.getAttribute('type') ?? '', required: !opt });
      } else if (c.localName === 'attribute') {
        out.attrs.push({ name: ref ?? c.getAttribute('name')!, type: c.getAttribute('type') ?? '', required: c.getAttribute('use') === 'required' });
      } else if ((c.localName === 'group' || c.localName === 'attributeGroup') && ref) {
        const g = named.get(`${c.localName}:${ref}`);
        if (g) walk(g, opt);
      } else if (c.localName === 'extension') {
        const base = named.get(`complexType:${c.getAttribute('base')}`);
        if (base) walk(base, optional);
        walk(c, optional);
      } else walk(c, opt);
    }
  };
  const el = named.get(`complexType:${name}`);
  if (el) walk(el, false);
  return out;
}
const enumOf = (type: string): string[] =>
  Array.from(named.get(`simpleType:${type}`)?.getElementsByTagName('xsd:enumeration') ?? [], (e) => e.getAttribute('value')!);

// ---- sample markup ----------------------------------------------------------
// Values the simple types leave open; an attribute's own (`element@attr`) come first.
const SAMPLES: Record<string, string> = {
  's:ST_OnOff': '1', 's:ST_String': 'Probe', 's:ST_TwipsMeasure': '340', ST_SignedTwipsMeasure: '340', ST_HpsMeasure: '27', ST_SignedHpsMeasure: '5',
  ST_DecimalNumber: '3', ST_UnsignedDecimalNumber: '3', ST_LongHexNumber: '00A1B2C3', ST_ShortHexNumber: '00A1', ST_HexColor: 'C00000', ST_UcharHexNumber: '66',
  ST_DateTime: '2020-01-02T03:04:05Z', ST_EighthPointMeasure: '12', ST_PointMeasure: '3', ST_TextScale: '80', ST_DecimalNumberOrPercent: '1200',
  ST_MeasurementOrPercent: '1200', 's:ST_Lang': 'fr-FR', ST_MacroName: 'Probe', ST_FFName: 'Probe', ST_FFHelpTextVal: 'Probe', ST_FFStatusTextVal: 'Probe',
  's:ST_Guid': '{00112233-4455-6677-8899-AABBCCDDEEFF}', ST_Cnf: '100000000000', 's:ST_UnsignedDecimalNumber': '3', 'xsd:base64Binary': 'AAECAw==',
  's:ST_VerticalAlignRun': 'superscript', 's:ST_XAlign': 'center', 's:ST_YAlign': 'center', 'r:id': 'rIdX', 's:ST_Panose': '020F0502020204030204', 's:ST_CalendarType': 'gregorian', 's:ST_AlgClass': 'hash', 's:ST_AlgType': 'typeAny', 's:ST_CryptProv': 'rsaAES', 's:ST_Xstring': 'Probe', 's:ST_ConformanceClass': 'transitional', 's:ST_XmlName': 'Probe',
};
export const SHARED_ENUMS: Record<string, string[]> = {
  's:ST_VerticalAlignRun': ['superscript', 'subscript'], 's:ST_XAlign': ['left', 'center', 'right', 'inside', 'outside'],
  's:ST_YAlign': ['top', 'center', 'bottom', 'inside', 'outside'],
};
export type Values = Record<string, string | string[]>;
/** Attributes that say nothing alone: what a fixture gives them for company. */
const WITH: Record<string, Record<string, string>> = {
  'eastAsianLayout@combineBrackets': { combine: '1' }, 'eastAsianLayout@vertCompress': { vert: '1' }, 'eastAsianLayout@id': { combine: '1' },
  'ilvl@val': {}, 'ind@hanging': { left: '700' }, 'ind@hangingChars': { leftChars: '300' }, 'spacing@lineRule': { line: '400' }, 'cols@space': { num: '2' }, 'cols@sep': { num: '2' }, 'cols@equalWidth': { num: '2' },
  'shd@color': { val: 'pct25', fill: 'FFFF00' }, 'shd@val': { color: 'C00000', fill: 'FFFF00' }, 'shd@fill': { val: 'clear' },
  'color@themeColor': { val: '4472C4' }, 'color@themeTint': { val: '8FAADC', themeColor: 'accent1' }, 'color@themeShade': { val: '2F5496', themeColor: 'accent1' },
  'u@themeColor': { val: 'single', color: '4472C4' }, 'u@themeTint': { color: '8FAADC', themeColor: 'accent1' }, 'u@themeShade': { color: '2F5496', themeColor: 'accent1' },
  'shd@themeColor': { val: 'pct25', color: '4472C4', fill: 'FFFF00' }, 'shd@themeFill': { val: 'clear', fill: '4472C4' }, 'shd@themeTint': { val: 'pct25', color: '8FAADC', themeColor: 'accent1' }, 'shd@themeShade': { val: 'pct25', color: '2F5496', themeColor: 'accent1' },
  'shd@themeFillTint': { val: 'clear', fill: '8FAADC', themeFill: 'accent1' }, 'shd@themeFillShade': { val: 'clear', fill: '2F5496', themeFill: 'accent1' },
  'lnNumType@start': { countBy: '1' }, 'lnNumType@distance': { countBy: '1' }, 'lnNumType@restart': { countBy: '1' }, 'pgNumType@chapSep': { chapStyle: '1' }, 'pgNumType@chapStyle': { chapSep: 'hyphen' },
  'docGrid@linePitch': { type: 'lines' }, 'docGrid@charSpace': { type: 'linesAndChars', linePitch: '360' }, 'docGrid@type': { linePitch: '360' }, 'pgSz@orient': { w: '16838', h: '11906' }, 'pgSz@w': { h: '16838' }, 'pgSz@h': { w: '11906' },
  'tblW@type': { w: '2500' }, 'tblCellSpacing@type': { w: '340' }, 'tblInd@type': { w: '340' },
  'br@clear': { type: 'textWrapping' }, 'trHeight@hRule': { val: '700' }, 'tabs/tab@leader': {}, 'numFmt@format': { val: 'custom' }, 'framePr@hRule': { h: '900' }, 'framePr@lines': { dropCap: 'drop' },
};
/** On unless the file says no: the value worth a try is off. */
const ON_BY_DEFAULT = /\/(widowControl|kinsoku|wordWrap|overflowPunct|autoSpaceDE|autoSpaceDN|adjustRightInd|enabled|alignBordersAndEdges)$/;
/** Whole elements where the smallest one the schema allows says nothing. */
const GIVEN: Record<string, string> = {
  numPr: '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>',
  cols: '<w:cols w:num="2" w:equalWidth="0"><w:col w:w="3000" w:space="500"/><w:col w:w="6000"/></w:cols>',
  pgBorders: `<w:pgBorders w:offsetFrom="text">${['top', 'left', 'bottom', 'right'].map((side) => `<w:${side} w:val="single" w:sz="8" w:space="4" w:color="C00000"/>`).join('')}</w:pgBorders>`,
  pPrChange: '<w:pPrChange w:id="9" w:author="A" w:date="2020-01-02T03:04:05Z"><w:pPr><w:jc w:val="center"/></w:pPr></w:pPrChange>',
  rPrChange: '<w:rPrChange w:id="9" w:author="A" w:date="2020-01-02T03:04:05Z"><w:rPr><w:i/></w:rPr></w:rPrChange>',
};
/** Section values other than the default and the ones the editor has itself. */
const SECT_OWN: Values = { 'vAlign@val': 'center', 'type@val': 'oddPage', 'pgNumType@fmt': 'numberInDash', 'textDirection@val': 'tbRl', 'docGrid@type': 'linesAndChars', 'numRestart@val': 'eachSect' };
/** Settings a property only counts under. */
const NEEDS: Record<string, string> = { suppressAutoHyphens: '<w:autoHyphenation/>' };
/** A border names its line's look in full. */
const BORDER = { val: 'single', sz: '8', space: '1', color: 'C00000' };
/** Properties only text of a complex script takes. */
const COMPLEX = /\/(bCs|iCs|szCs|rtl|cs)$|rFonts@cs|rFonts@cstheme|lang@bidi/;
const ARABIC = '\u0645\u0631\u062d\u0628\u0627';

/** The values an attribute is tried with; the first one is what a companion carries. */
export function valuesOf(el: string, a: Attr, own: Values): string[] {
  const given = own[`${el}@${a.name}`] ?? own[`@${a.name}`];
  if (given) return Array.isArray(given) ? given : [given];
  const list = [...SHARED_ENUMS[a.type] ?? enumOf(a.type)];
  const said = list.filter((v) => !/^(none|nil|default|auto|clear)$/.test(v));
  if (said.length && said.length < list.length) list.splice(0, list.length, ...said);
  if (list.length) return list.length > 70 ? [...list.slice(0, 27), 'apples'].filter((v) => list.includes(v)) : list;
  return [SAMPLES[a.type] ?? SAMPLES[a.name] ?? '3'];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const q = (n: string) => (n.includes(':') ? n : `w:${n}`);
/** One element; its children come sorted into the schema's order. */
export function tag(name: string, attrs: Record<string, string> = {}, children: string[] = [], type?: string): string {
  const order = type ? typeOf(type).children.map((c) => q(c.name)) : [];
  const at = (x: string) => order.indexOf(/^<([\w:]+)/.exec(x)?.[1] ?? '');
  const inner = type ? [...children].sort((a, b) => at(a) - at(b)) : children;
  const list = Object.entries(attrs).map(([k, v]) => ` ${q(k)}="${esc(v)}"`).join('');
  return `<${q(name)}${list}${inner.length ? `>${inner.join('')}</${q(name)}>` : '/>'}`;
}
/** The element with what the schema requires of it only. */
export function minimal(name: string, type: string, own: Values, depth = 0): { attrs: Record<string, string>; children: string[] } {
  const t = typeOf(type);
  // A wrapper wraps something: a run or a paragraph of its own.
  const holds = (n: string) => t.children.some((c) => c.name === n);
  const run = /^(del|moveFrom)$/.test(name) ? '<w:r><w:delText>in</w:delText></w:r>' : '<w:r><w:t>in</w:t></w:r>';
  const fill = depth || !name ? [] : holds('sdtContent') ? [`<w:sdtContent>${typeOf(t.children.find((c) => c.name === 'sdtContent')!.type).children.some((c) => c.name === 'r') ? run : `<w:p>${run}</w:p>`}</w:sdtContent>`]
    : holds('r') && !/^(rt|rubyBase)$/.test(name) ? [run] : holds('p') && holds('tbl') ? [`<w:p>${run}</w:p>`] : [];
  if (fill.length) return { attrs: Object.fromEntries(t.attrs.filter((a) => a.required).map((a) => [a.name, valuesOf(name, a, own)[0]])), children: fill };
  return {
    attrs: Object.fromEntries(t.attrs.filter((a) => a.required).map((a) => [a.name, valuesOf(name, a, own)[0]])),
    children: depth > 4 ? [] : t.children.filter((c) => c.required).map((c) => {
      const m = minimal(c.name, c.type, own, depth + 1);
      return tag(c.name, m.attrs, m.children, c.type);
    }),
  };
}

// ---- open and save ----------------------------------------------------------
let editor: Editor | null = null;
// Its spell check runs on a timer, which may not outlive the file's DOM.
afterAll(() => { editor?.destroy(); editor = null; });
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
export type Saved = { files: Record<string, Uint8Array>; warnings: string[] };

/** What App.svelte does between Open and Save, without a layout; `bytes` of either format.
 *  `edit` stands for the user's work on the body and the zones between the two. */
export async function openAndSave(bytes: Uint8Array, to: 'docx' | 'odt' = 'docx', edit?: (body: Editor, read: ReturnType<typeof importDocx>) => void): Promise<Saved & { bytes: Uint8Array }> {
  editor ??= new Editor({ element: document.createElement('div'), extensions });
  const r = unzipSync(bytes)['content.xml'] ? importOdt(bytes) : importDocx(bytes);
  const warnings = [...r.warnings];
  const { content, error } = repairContent(r.content, editor.schema);
  const errors: string[] = [];
  Object.assign(r, repairZones(r, errors));
  r.hfSections = r.hfSections?.map((z) => repairZones(z, errors));
  if (error ?? errors[0]) warnings.push(`repaired: ${error ?? errors[0]}`);
  editor.commands.setContent(content);
  resetLayout();
  adoptLayout(r);
  edit?.(editor, r);
  const zones = {
    header: r.header, footer: r.footer, headerFirst: r.headerFirst, footerFirst: r.footerFirst, differentFirstPage: layout.differentFirstPage,
    headerEven: r.headerEven, footerEven: r.footerEven, differentOddEven: layout.differentOddEven,
  };
  const hf = {
    ...zones, pageCount: 1, headerDistanceCm: layout.hfDistances.header, footerDistanceCm: layout.hfDistances.footer,
    sections: [{ ...zones, ...firstSectionOwn() }, ...(r.hfSections ?? []).slice(1)],
  };
  const foldMarks = layout.foldMarks && layout.pageFormat === 'A4' && layout.pageOrientation === 'portrait';
  const out = await (to === 'odt' ? buildOdt : buildDocx)(editor.getJSON() as never, layout.pageMargins, layout.pageOrientation, hf as never,
    exportLanguageOf(r.language ?? 'en', r.languageOther ?? null, r.languageTag ?? null), layout.pageFormat, r.styles, layout.tabIntervalCm, layout.spacingModel, layout.pageRtl,
    r.notes, r.props, layout.hyphenate, layout.pageNumbering, layout.pageDecor, layout.lineNumbering, r.recordChanges, foldMarks,
    layout.spacingAtPageStart, r.fonts, layout.lineGrid, layout.balanceSpaces, r.recordLock, layout.justifyShrink, layout.justifyBeforeBreak,
    layout.docxCompat, layout.docxProtection, r.editRestriction ?? null);
  return { bytes: out, files: unzipSync(out), warnings };
}

// ---- comparing two packages by meaning --------------------------------------
const ON_OFF = new Set<string>();
for (const key of named.keys()) {
  if (key.startsWith('complexType:')) for (const c of typeOf(key.slice(12)).children) if (c.type === 'CT_OnOff') ON_OFF.add(c.name);
}
const norm = (v: string) => (/^(true|on)$/.test(v) ? '1' : /^(false|off)$/.test(v) ? '0'
  : /^-?[\d.]+pt$/.test(v) ? String(Math.round(parseFloat(v) * 20)) : /^[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : v);

/** Most parts are the same in every package, so each one's facts are kept. */
const partFacts = new Map<string, Map<string, number>>();
/** Every element and attribute of the package's XML as `ancestors/element@attr=value`, counted;
 *  a paragraph's text is one entry, a relationship id stands for its target. */
export function factsOf(files: Record<string, Uint8Array>): Map<string, number> {
  const facts = new Map<string, number>();
  let part = facts;
  const add = (f: string) => part.set(f, (part.get(f) ?? 0) + 1);
  for (const [path, bytes] of Object.entries(files)) {
    if (!/\.(xml|vml)$/.test(path) || path.startsWith('[')) { if (!/\.rels$|^\[/.test(path)) add(`part:${path.replace(/\d+(?=\.)/, '')}`); continue; }
    const rels = files[path.replace(/([^/]*)$/, '_rels/$1.rels')];
    const xml = strFromU8(bytes);
    const key = `${xml}\n${rels ? strFromU8(rels) : ''}`;
    const known = partFacts.get(key);
    part = known ?? new Map<string, number>();
    const merge = () => { for (const [f, n] of part) facts.set(f, (facts.get(f) ?? 0) + n); part = facts; };
    if (known) { merge(); continue; }
    if (partFacts.size > 400) partFacts.clear();
    partFacts.set(key, part);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    // A custom number format stands in mc:AlternateContent, as Word writes it.
    unwrapNumFmt(doc.documentElement);
    const target = new Map(rels ? Array.from(new DOMParser().parseFromString(strFromU8(rels), 'application/xml').getElementsByTagName('Relationship'),
      (r) => [r.getAttribute('Id')!, r.getAttribute('Target')!.replace(/\d+(?=\.\w+$)/, '')]) : []);
    const walk = (el: Element, up: string[]): void => {
      const here = [...up, el.localName].slice(-3);
      const at = here.join('/');
      if (el.localName === 'p' && el.namespaceURI?.includes('wordprocessingml')) {
        add(`p#${Array.from(el.getElementsByTagNameNS(el.namespaceURI, '*')).map((x) => (/^(t|delText)$/.test(x.localName) ? x.textContent : x.localName === 'tab' && x.parentElement?.localName === 'r' ? '\t' : x.localName === 'br' || x.localName === 'cr' ? '\n' : '')).join('')}`);
      }
      add(at);
      const attrs = Array.from(el.attributes).filter((a) => !a.name.startsWith('xmlns'));
      if (!attrs.length && ON_OFF.has(el.localName)) add(`${at}@val=1`);
      for (const a of attrs) add(`${at}@${a.localName}=${a.namespaceURI?.endsWith('/relationships') ? target.get(a.value) ?? 'none' : norm(a.value)}`);
      if (!el.children.length && el.textContent && !/^(t|delText|created|modified)$/.test(el.localName)) add(`${at}#${el.textContent}`);
      for (const c of Array.from(el.children)) walk(c, here);
    };
    walk(doc.documentElement, []);
    merge();
  }
  return facts;
}
/** What `a` holds beyond `b`. */
export function beyond(a: Map<string, number>, b: Map<string, number>): string[] {
  return [...a].flatMap(([f, n]) => Array(Math.max(0, n - (b.get(f) ?? 0))).fill(f) as string[]);
}

export type Doc = { body: string; parts?: DocxParts };
export type Verdict = { verdict: 'kept' | 'implied' | 'moved' | 'changed' | 'other' | 'lost' | 'crash' | 'untested'; warned: string[]; missing: string[]; added: string[]; gone: string[] };
const memo = new Map<string, { src: Map<string, number>; out: Map<string, number>; warnings: string[]; bytes: Uint8Array }>();
export async function run(d: Doc) {
  const key = JSON.stringify([d.body, d.parts]);
  let hit = memo.get(key);
  if (!hit) {
    // jsdom holds every document it parsed until the event loop turns.
    await new Promise((done) => setTimeout(done));
    const bytes = docxOf(d.body, d.parts);
    const s = await openAndSave(bytes);
    hit = { src: factsOf(unzipSync(bytes)), out: factsOf(s.files), warnings: s.warnings, bytes: s.bytes };
    memo.set(key, hit);
    if (memo.size > 60) memo.delete(memo.keys().next().value!);
  }
  return hit;
}

const near = (a: string, b: string) => { const x = Number(a), y = Number(b); return a !== '' && b !== '' && Math.abs(x - y) <= Math.max(1, Math.abs(x) * 0.01) && Math.abs(x) > 20; };
/** What saving did to the difference between `base` and `probe`. */
export async function audit({ key, base, probe }: Case): Promise<Verdict> {
  const b = await run(base);
  let p;
  try { p = await run(probe); } catch (e) { return { verdict: 'crash', warned: [], missing: [String(e)], added: [], gone: [] }; }
  // An attribute's case asks for that attribute only, an element's for all it holds.
  const attr = /@([\w:]+)(=|$)/.exec(key)?.[1].replace(/^\w+:/, '');
  const all = beyond(p.src, b.src);
  const asked = attr ? all.filter((f) => f.includes(`@${attr}=`)) : all;
  if (!asked.length) return { verdict: 'untested', warned: [], missing: [], added: [], gone: [] };
  const added = beyond(p.out, b.out);
  const gone = beyond(b.out, p.out);
  const left = [...added];
  const missing = asked.filter((f) => {
    let i = left.indexOf(f);
    if (i < 0) { const [k, v] = f.split('='); i = v === undefined ? -1 : left.findIndex((x) => x.startsWith(`${k}=`) && near(v, x.slice(k.length + 1))); }
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
  const changed = missing.length > 0 && missing.some((f) => f.includes('=') && added.some((x) => x.startsWith(`${f.split('=')[0]}=`)));
  // Written whether the file says it or not: nothing changes for the reader.
  const implied = missing.length > 0 && missing.every((f) => !/^style\//.test(f) && b.out.has(f) && p.out.has(f));
  // The same setting on another carrier: a style's on its paragraphs, the defaults' on a style.
  const tail = (f: string) => f.split('/').slice(-2).join('/');
  const tails = new Set(added.map(tail));
  const said = missing.filter((f) => /[@#]/.test(f));
  const moved = missing.length > 0 && (said.length ? said : missing).every((f) => tails.has(tail(f)));
  return { verdict: !missing.length ? 'kept' : implied ? 'implied' : moved ? 'moved' : !added.length && !gone.length ? 'lost' : changed ? 'changed' : 'other',
    warned: p.warnings.filter((w) => !b.warnings.includes(w)), missing, added, gone };
}

// ---- where the elements go --------------------------------------------------
export type Place = { id: string; type: string; doc: (inner: string) => Doc; own?: Values; skip?: RegExp };

const W = (n: string, inner = '', attrs = '') => (inner ? `<w:${n}${attrs && ` ${attrs}`}>${inner}</w:${n}>` : `<w:${n}${attrs && ` ${attrs}`}/>`);
const text = (t: string, rPr = '') => W('r', `${rPr && W('rPr', rPr)}<w:t xml:space="preserve">${t}</w:t>`);
const para = (inner = text('PROBE'), pPr = '') => W('p', `${pPr && W('pPr', pPr)}${inner}`);
const FONTS = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>';
const style = (id: string, inner: string, type = 'paragraph', attrs = '') => W('style', `<w:name w:val="${id}"/>${inner}`, `w:type="${type}" w:styleId="${id}"${attrs}`);
const STYLES = W('docDefaults', W('rPrDefault', W('rPr', `${FONTS}<w:sz w:val="22"/>`)) + W('pPrDefault', W('pPr', '<w:spacing w:after="120"/>')))
  + style('Normal', '', 'paragraph', ' w:default="1"') + style('Custom', '<w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="right"/></w:pPr>')
  + style('Char', '<w:rPr><w:color w:val="00AA00"/></w:rPr>', 'character') + style('Heading1', '<w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr>').replace('"Heading1"/>', '"heading 1"/>');
const LEVEL2 = '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2)"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl>';
const level = (inner = '<w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>') => W('lvl', inner, 'w:ilvl="0"') + LEVEL2;
const NUM = (abstract = level()) => W('abstractNum', abstract, 'w:abstractNumId="1"') + W('num', '<w:abstractNumId w:val="1"/>', 'w:numId="1"');
const NUMPR = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
const SECT = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/>';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));
export const relsOf = (list: [id: string, type: string, target: string, external?: boolean][]) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
  list.map(([id, type, target, ext]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const ROOT = (n: string, inner: string) => `<?xml version="1.0"?><w:${n} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}">${inner}</w:${n}>`;

const THEME = `<?xml version="1.0"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Probe"><a:themeElements><a:clrScheme name="Probe">${
  Object.entries({ dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' })
    .map(([n, v]) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`).join('')}</a:clrScheme><a:fontScheme name="Probe">${
  [['major', 'Georgia'], ['minor', 'Verdana']].map(([n, f]) => `<a:${n}Font><a:latin typeface="${f}"/><a:ea typeface="SimSun"/><a:cs typeface="Tahoma"/></a:${n}Font>`).join('')}</a:fontScheme><a:fmtScheme name="Probe"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

/** A whole document round `block`, with the parts most fixtures lean on. */
export function docWith(block: string, over: DocxParts & { sect?: string; rels?: [string, string, string, boolean?][] } = {}): Doc {
  const { sect = SECT, rels = [], files, ...parts } = over;
  return {
    body: `${para(text('before'))}${block}${para(text('after'))}${W('sectPr', sect)}`,
    parts: {
      styles: STYLES, numbering: NUM(), settings: '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>',
      ...parts,
      files: {
        'word/_rels/document.xml.rels': relsOf([['rIdX', 'hyperlink', 'https://example.com/', true], ['rIdI', 'image', 'media/image1.png'], ['rIdTh', 'theme', 'theme/theme1.xml'], ...rels]),
        'word/media/image1.png': PNG, 'word/theme/theme1.xml': THEME, ...files,
      },
    },
  };
}
const grid = '<w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>';
const cellXml = (t: string, tcPr = '', inner = para(text(t))) => W('tc', `<w:tcPr><w:tcW w:w="3000" w:type="dxa"/>${tcPr}</w:tcPr>${inner}`);
const TBL_PR = '<w:tblW w:w="6000" w:type="dxa"/>';
/** A row leaving out a grid column of a third one, and what the skipped width needs beside it. */
const gapRow = (x: string) => {
  const side = /<w:(?:grid|w)(Before|After)/.exec(x)?.[1];
  return side ? tableXml({ row: x.includes('<w:grid') ? x : `<w:grid${side} w:val="1"/>${x}` }).replace(TBL_PR, TBL_PR.replace('6000', '9000')).replace('</w:tblGrid>', '<w:gridCol w:w="3000"/></w:tblGrid>')
    : tableXml({ row: x });
};
const tableXml = (o: { tblPr?: string; row?: string; tcPr?: string; ex?: string; inner?: string } = {}) => W('tbl', `${W('tblPr', o.tblPr ?? TBL_PR)}${grid}`
  + W('tr', `${o.ex ? W('tblPrEx', o.ex) : ''}${o.row ? W('trPr', o.row) : ''}${cellXml('PROBE', o.tcPr, o.inner)}${cellXml('b')}`) + W('tr', cellXml('c') + cellXml('d')));
const sorted = (type: string, xml: string[]) => /^<w:x>(.*)<\/w:x>$|/s.exec(tag('x', {}, xml.filter(Boolean), type))?.[1] ?? '';
const inStyle = (inner: string, type = 'paragraph') => ({ styles: STYLES + style('Probe', inner, type) });
const probeStyle = '<w:pStyle w:val="Probe"/>';
const BANDS = '<w:tblStyleRowBandSize w:val="1"/>';
const tableStyle = (inner: string, tblPr = BANDS): Doc => docWith(tableXml({ tblPr: `<w:tblStyle w:val="Probe"/>${TBL_PR}<w:tblLook w:val="04A0" w:firstRow="1" w:firstColumn="1"/>` }), inStyle(`${tblPr && W('tblPr', tblPr)}${inner}`, 'table'));
const sdtDoc = (sdtPr: string, inner = para(), end = '') => docWith(W('sdt', `${W('sdtPr', sdtPr)}${end}${W('sdtContent', inner)}`));
const notePart = (kind: 'footnote' | 'endnote', body: string) => ROOT(`${kind}s`, `${W(kind, para('<w:r><w:separator/></w:r>'), 'w:type="separator" w:id="-1"')}${body}`);
const noteDoc = (body: string, ref = '<w:footnoteReference w:id="2"/>') => docWith(para(`${text('PROBE')}<w:r>${ref}</w:r>`), {
  rels: [['rIdF', 'footnotes', 'footnotes.xml'], ['rIdE', 'endnotes', 'endnotes.xml']],
  files: { 'word/footnotes.xml': notePart('footnote', body), 'word/endnotes.xml': notePart('endnote', '') },
});
const zoneDoc = (inner: string) => docWith('', { sect: `<w:headerReference w:type="default" r:id="rIdH"/>${SECT}`, rels: [['rIdH', 'header', 'header1.xml']], files: { 'word/header1.xml': ROOT('hdr', inner) } });
const BOX = (inner: string) => `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1800000" cy="900000"/><wp:docPr id="7" name="Box"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1800000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r>`;
const ffDoc = (data: string, instr = 'FORMTEXT') => docWith(para(`<w:r><w:fldChar w:fldCharType="begin"><w:ffData>${data}</w:ffData></w:fldChar></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${text('PROBE')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`));

/** A content control's kind; one that names none is plain text here. */
const CONTROL = /<w:(equation|comboBox|date|docPart|dropDown|picture|richText|text|citation|group|bibliography)/;
/** Covered by EXTRAS or places of their own, where they have the partner they need. */
const RANGES = /^(pPr|r|(comment|move|customXml(Ins|Del|Move)).*Range.*|permEnd|bookmarkEnd)$/;
/** Every spot the schema's containers are tried in; the first of a type is the main one. */
export const PLACES: Place[] = [
  // Character properties
  { id: 'rPr', type: 'CT_RPr', doc: (x) => docWith(para(text('PROBE', x) + text(' rest'))) },
  { id: 'rPr:mark', type: 'CT_ParaRPr', doc: (x) => docWith(para(text('PROBE'), x && W('rPr', x))) },
  { id: 'rPr:style', type: 'CT_RPr', doc: (x) => docWith(para(text('PROBE'), probeStyle), inStyle(W('rPr', x))) },
  { id: 'rPr:charStyle', type: 'CT_RPr', doc: (x) => docWith(para(text('PROBE', '<w:rStyle w:val="Probe"/>') + text(' rest')), inStyle(W('rPr', x), 'character')) },
  { id: 'rPr:defaults', type: 'CT_RPr', doc: (x) => docWith(para(), { styles: W('docDefaults', W('rPrDefault', W('rPr', x))) + style('Normal', '', 'paragraph', ' w:default="1"') }) },
  { id: 'rPr:level', type: 'CT_RPr', doc: (x) => docWith(para(text('PROBE'), NUMPR), { numbering: NUM(level(`<w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>${W('rPr', x)}`)) }) },
  { id: 'rPr:tableStyle', type: 'CT_RPr', doc: (x) => tableStyle(x && W('rPr', x)) },
  { id: 'rPr:cell', type: 'CT_RPr', doc: (x) => docWith(tableXml({ inner: para(text('PROBE', x) + text(' rest')) })) },
  { id: 'rPr:list', type: 'CT_RPr', doc: (x) => docWith(para(text('PROBE', x) + text(' rest'), NUMPR)) },
  { id: 'rPr:header', type: 'CT_RPr', doc: (x) => zoneDoc(para(text('PROBE', x) + text(' rest'))) },
  { id: 'rPr:note', type: 'CT_RPr', doc: (x) => noteDoc(W('footnote', para(text('PROBE', x) + text(' rest')), 'w:id="2"')) },
  { id: 'rPr:box', type: 'CT_RPr', doc: (x) => docWith(para(text('PROBE') + BOX(para(text('PROBE', x) + text(' rest'))))) },
  // Paragraph properties
  { id: 'pPr', type: 'CT_PPr', doc: (x) => docWith(para(text('PROBE'), x)) },
  { id: 'pPr:style', type: 'CT_PPrGeneral', doc: (x) => docWith(para(text('PROBE'), probeStyle), inStyle(W('pPr', x))) },
  { id: 'pPr:defaults', type: 'CT_PPrGeneral', doc: (x) => docWith(para(), { styles: W('docDefaults', W('pPrDefault', W('pPr', x))) + style('Normal', '', 'paragraph', ' w:default="1"') }) },
  { id: 'pPr:level', type: 'CT_PPrGeneral', doc: (x) => docWith(para(text('PROBE'), NUMPR), { numbering: NUM(level(`<w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>${W('pPr', x)}`)) }) },
  { id: 'pPr:tableStyle', type: 'CT_PPrGeneral', doc: (x) => tableStyle(x && W('pPr', x)) },
  { id: 'pPr:heading', type: 'CT_PPr', doc: (x) => docWith(para(text('PROBE'), `<w:pStyle w:val="Heading1"/>${x}`)), skip: /^pStyle/ },
  { id: 'pPr:cell', type: 'CT_PPr', doc: (x) => docWith(tableXml({ inner: para(text('PROBE'), x) })) },
  { id: 'pPr:list', type: 'CT_PPr', doc: (x) => docWith(para(text('PROBE'), sorted('CT_PPr', [NUMPR, x]))), skip: /^numPr/ },
  { id: 'pPr:header', type: 'CT_PPr', doc: (x) => zoneDoc(para(text('PROBE'), x)) },
  { id: 'pPr:note', type: 'CT_PPr', doc: (x) => noteDoc(W('footnote', para(text('PROBE'), x), 'w:id="2"')) },
  { id: 'pPr:box', type: 'CT_PPr', doc: (x) => docWith(para(text('PROBE') + BOX(para(text('PROBE'), x)))) },
  // Tables
  { id: 'tblPr', type: 'CT_TblPr', doc: (x) => docWith(tableXml({ tblPr: x.startsWith('<w:tblW') ? x : sorted('CT_TblPr', [TBL_PR, x]) })) },
  { id: 'tblPr:style', type: 'CT_TblPr', doc: (x) => tableStyle('', x) },
  { id: 'tblPrEx', type: 'CT_TblPrEx', doc: (x) => docWith(tableXml({ ex: x })) },
  { id: 'trPr', type: 'CT_TrPr', doc: (x) => docWith(gapRow(x)), own: { 'gridBefore@val': '1', 'gridAfter@val': '1', 'wBefore@w': '3000', 'wAfter@w': '3000' } },
  { id: 'trPr:style', type: 'CT_TrPr', doc: (x) => tableStyle(x && W('trPr', x)) },
  { id: 'tcPr', type: 'CT_TcPr', doc: (x) => docWith(tableXml({ tcPr: x })), skip: /^tcW/, own: { 'textDirection@val': 'tbRlV', 'vAlign@val': 'both' } },
  { id: 'tcPr:style', type: 'CT_TcPr', doc: (x) => tableStyle(x && W('tcPr', x)) },
  { id: 'tblStylePr', type: 'CT_TblStylePr', doc: (x) => tableStyle(W('tblStylePr', x, 'w:type="firstRow"')) },
  { id: 'tbl', type: 'CT_Tbl', doc: (x) => docWith(x.startsWith('<w:tr>') || !x ? tableXml() : tableXml().replace('</w:tbl>', `${x}</w:tbl>`)), skip: /^(tblPr|tblGrid|tr|(bookmark|perm|comment|move|customXml.|proof|ins|del).*)$/ },
  { id: 'tblGrid', type: 'CT_TblGrid', doc: (x) => docWith(tableXml().replace('</w:tblGrid>', `${x}</w:tblGrid>`)), skip: /^gridCol$/ },
  { id: 'tr', type: 'CT_Row', doc: (x) => docWith(tableXml().replace('</w:tr>', `${x}</w:tr>`)), skip: /^(tblPrEx|trPr|tc|(bookmark|perm|comment|move|customXml.|proof|ins|del).*)$/ },
  { id: 'tc', type: 'CT_Tc', doc: (x) => docWith(tableXml({ inner: para() + x + para(text('end')) })), skip: /^(tcPr|p|(bookmark|perm|comment|move|customXml.|proof|ins|del).*)$/ },
  // Sections, body, paragraph and run content
  { id: 'sectPr', type: 'CT_SectPr', doc: (x) => docWith(para(), { sect: sorted('CT_SectPr', [...(/^<w:pg(Sz|Mar)/.test(x) ? [] : [SECT]), x]) }), own: SECT_OWN },
  { id: 'sectPr:inner', type: 'CT_SectPr', doc: (x) => docWith(para(text('PROBE'), W('sectPr', sorted('CT_SectPr', [...(/^<w:pg(Sz|Mar)/.test(x) ? [] : [SECT]), x])))), own: SECT_OWN },
  { id: 'body', type: 'CT_Body', doc: (x) => docWith(para() + x + para(text('next'))), skip: /^(sectPr|tbl|p|(bookmark|perm|comment|move|customXml.|proof).*)$/ },
  { id: 'p', type: 'CT_P', doc: (x) => docWith(para(text('PROBE') + x + text(' rest'))), skip: RANGES },
  { id: 'r', type: 'CT_R', doc: (x) => docWith(para(`${text('PROBE')}<w:r>${x}</w:r>${text(' rest')}`)), skip: /^(rPr|t|delText|instrText|delInstrText|(foot|end)noteReference|commentReference|fldChar|object|pict|drawing)$/ },
  { id: 'sdtPr', type: 'CT_SdtPr', doc: (x) => sdtDoc(CONTROL.test(x) ? x : `${x}<w:text/>`) },
  { id: 'sdtPr:run', type: 'CT_SdtPr', doc: (x) => docWith(para(W('sdt', `${W('sdtPr', CONTROL.test(x) ? x : `${x}<w:text/>`)}${W('sdtContent', text('PROBE'))}`) + text(' rest'))) },
  { id: 'ffData', type: 'CT_FFData', doc: (x) => ffDoc(x.includes('name w:') ? x : `<w:name w:val="F1"/>${x}`, x.includes('checkBox') ? 'FORMCHECKBOX' : x.includes('ddList') ? 'FORMDROPDOWN' : 'FORMTEXT') },
  // Parts of their own
  { id: 'style', type: 'CT_Style', doc: (x) => docWith(para(text('PROBE'), probeStyle), { styles: STYLES + W('style', sorted('CT_Style', [...(x.startsWith('<w:name') ? [] : ['<w:name w:val="Probe"/>']), x]), 'w:type="paragraph" w:styleId="Probe" w:customStyle="1"') }), skip: /^(pPr|rPr|tblPr|trPr|tcPr|tblStylePr)$/ },
  { id: 'styles', type: 'CT_Styles', doc: (x) => docWith(para(), { styles: x.startsWith('<w:latent') ? x + STYLES : STYLES }), skip: /^(docDefaults|style)$/ },
  { id: 'lvl', type: 'CT_Lvl', doc: (x) => docWith(para(text('PROBE'), NUMPR), { numbering: NUM(level(sorted('CT_Lvl', [...['<w:start w:val="1"/>', '<w:numFmt w:val="decimal"/>', '<w:lvlText w:val="%1."/>', '<w:lvlJc w:val="left"/>'].filter((d) => d.split(' ')[0] !== x.split(' ')[0]), x]))) }), skip: /^(pPr|rPr)$/, own: { 'suff@val': 'space' } },
  { id: 'abstractNum', type: 'CT_AbstractNum', doc: (x) => docWith(para(text('PROBE'), NUMPR), { numbering: NUM(sorted('CT_AbstractNum', [level(), x])) }), skip: /^lvl$/ },
  { id: 'numbering', type: 'CT_Numbering', doc: (x) => docWith(para(text('PROBE'), NUMPR), { numbering: x.startsWith('<w:numPicBullet') ? x + NUM() : NUM() + x }), skip: /^(abstractNum|num)$/ },
  { id: 'num', type: 'CT_Num', doc: (x) => docWith(para(text('PROBE'), NUMPR), { numbering: NUM().replace('</w:num>', `${x}</w:num>`) }), skip: /^abstractNumId$/ },
  { id: 'settings', type: 'CT_Settings', doc: (x) => docWith(para(), { settings: x }), own: {
    'documentType@val': 'letter', 'clrSchemeMapping@t1': 'dark2',
    'settings/m:mathPr': '<m:mathPr><m:mathFont m:val="Probe"/><m:brkBin m:val="after"/><m:smallFrac/><m:lMargin m:val="340"/><m:intLim m:val="undOvr"/></m:mathPr>',
  } },
  { id: 'fonts', type: 'CT_FontsList', doc: (x) => docWith(para(text('PROBE', '<w:rFonts w:ascii="Probe" w:hAnsi="Probe"/>')), { rels: [['rIdT', 'fontTable', 'fontTable.xml']], files: { 'word/fontTable.xml': ROOT('fonts', x) } }) },
  { id: 'footnotes', type: 'CT_Footnotes', doc: (x) => noteDoc(x || W('footnote', para(text('note')), 'w:id="2"')) },
  { id: 'comments', type: 'CT_Comments', doc: (x) => docWith(para(`<w:commentRangeStart w:id="3"/>${text('PROBE')}<w:commentRangeEnd w:id="3"/><w:r><w:commentReference w:id="3"/></w:r>`), { rels: [['rIdC', 'comments', 'comments.xml']], files: { 'word/comments.xml': ROOT('comments', x) } }) },
];

export type Case = { key: string; base: Doc; probe: Doc };
/** The audit cases below one place: each element, each attribute with each of its values
 *  (`all`, else the first), down to the types that have a place of their own. */
export function casesOf(place: Place, own: Values, all = true): Case[] {
  const stop = new Set(PLACES.map((p) => p.type).concat('CT_PPrBase', 'CT_TblPrBase', 'CT_TblPrExBase', 'CT_TcPrInner', 'CT_TrPrBase', 'CT_TxbxContent', 'CT_SdtContentBlock', 'CT_SdtContentRun', 'CT_SdtContentRow', 'CT_SdtContentCell', 'CT_RPrOriginal', 'CT_ParaRPrOriginal', 'CT_TblPrExBase', 'CT_SectPrBase', 'CT_TblGridBase'));
  const out: Case[] = [];
  const arabic = (d: Doc): Doc => JSON.parse(JSON.stringify(d, (_, v) => (v instanceof Uint8Array ? [...v] : v)).replaceAll('PROBE', ARABIC),
    (_, v) => (Array.isArray(v) ? Uint8Array.from(v) : v));
  const needs = (d: Doc, more: string): Doc => ({ ...d, parts: { ...d.parts, settings: more + (d.parts?.settings ?? '') } });
  const twice = (d: Doc): Doc => ({ ...d, body: d.body.replace(/<w:p>(?:(?!<\/w:p>).)*PROBE.*?<\/w:p>/s, (p) => p + p) });
  const push = ({ key, base, probe }: Case) => {
    const more = NEEDS[key.split('/').at(-1)!];
    add(more ? { key, base: needs(base, more), probe: needs(probe, more) } : key.includes('/between') && place.id !== 'pPr:box' ? { key, base: twice(base), probe: twice(probe) } : { key, base, probe });
  };
  const add = (c: Case) => out.push(COMPLEX.test(c.key) ? { key: c.key, base: arabic(c.base), probe: arabic(c.probe) } : c);
  const walk = (id: string, type: string, doc: (x: string) => Doc, seen: string[]) => {
    // Inside a wrapper of text or blocks only its own properties are new.
    const wrapper = id !== place.id && typeOf(type).children.some((c) => /^(p|r|tr|tc)$/.test(c.name));
    for (const c of typeOf(type).children) {
      if ((id === place.id && place.skip?.test(c.name)) || (wrapper && !/Pr$/.test(c.name))) continue;
      const key = `${id}/${c.name}`;
      const t = typeOf(c.type);
      const vals = { ...own, ...place.own };
      const m = minimal(c.name, c.type, vals);
      if (c.type === 'CT_Border') m.attrs = { ...BORDER };
      const given = vals[key] ?? vals[`*/${c.name}`] ?? GIVEN[c.name] ?? (c.type === 'CT_OnOff' && ON_BY_DEFAULT.test(key) ? `<w:${c.name} w:val="0"/>` : undefined);
      if (typeof given === 'string') { push({ key, base: doc(''), probe: doc(given) }); continue; }
      const make = (attrs: Record<string, string>, kids: string[] = m.children, less = '') =>
        tag(c.name, Object.fromEntries(Object.entries({ ...m.attrs, ...attrs }).filter(([n]) => n !== less)), kids, c.type);
      const optional = t.attrs.filter((a) => !a.required);
      if (c.type === 'CT_OnOff' || !optional.length || t.children.length) push({ key, base: doc(''), probe: doc(make({})) });
      for (const a of t.attrs) {
        const values = valuesOf(c.name, a, vals);
        if (c.type === 'CT_OnOff') continue;
        const company = WITH[`${c.name}@${a.name}`] ?? (c.type === 'CT_Border' ? { ...BORDER, ...(/^theme(Tint|Shade)$/.test(a.name) ? { themeColor: 'accent1' } : {}) } : {});
        const { [a.name]: _own, ...others } = company as Record<string, string>;
        for (const v of all ? values : values.slice(0, 1)) {
          push({ key: `${key}@${a.name}${values.length > 1 ? `=${v}` : ''}`, base: doc(a.required ? '' : make(others, m.children, a.name)), probe: doc(make({ ...others, [a.name]: v })) });
        }
      }
      if (!stop.has(c.type) && !seen.includes(c.type) && !c.name.includes(':')) {
        walk(key, c.type, (x) => doc(make({}, [...m.children.filter((k) => k.split(/[ />]/)[0] !== x.split(/[ />]/)[0]), ...(x ? [x] : [])])), [...seen, c.type]);
      }
    }
  };
  walk(place.id, place.type, place.doc, [place.type]);
  return out;
}

const inline = (graphic: string, uri: string, more = '', ext = '') => `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1800000" cy="900000"/><wp:docPr id="7" name="Pic"${more}/>${ext}<a:graphic><a:graphicData uri="${uri}">${graphic}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const picture = (o: { docPr?: string; blip?: string; fill?: string; spPr?: string; ext?: string } = {}) => para(text('PROBE') + inline(`<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdI">${o.blip ?? ''}</a:blip>${o.fill ?? ''}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1800000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${o.spPr ?? ''}</pic:spPr></pic:pic>`,
  'http://schemas.openxmlformats.org/drawingml/2006/picture', o.docPr, o.ext));
const anchored = (wrap: string, size = '') => picture().replace(/<wp:inline\b[^>]*>/, '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>')
  .replace('<wp:docPr', `${wrap}<wp:docPr`).replace('</wp:inline>', `${size}</wp:anchor>`);
const shape = (spPr = '', bodyPr = '') => para(text('PROBE') + BOX(para(text('in'))).replace('</a:prstGeom>', `</a:prstGeom>${spPr}`).replace('<wps:bodyPr/>', bodyPr || '<wps:bodyPr/>'));
const W14 = 'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
const W15 = 'xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"';
const vml = (inner: string) => para(`${text('PROBE')}<w:r><w:pict>${inner}</w:pict></w:r>`);
const pair = (a: string, b: string) => docWith(para(`${a}${text('PROBE')}${b}`));
const partCase = (key: string, path: string, type: string, data: string | Uint8Array): Case => ({ key, base: docWith(para()), probe: docWith(para(), { rels: [['rIdZ', type, path.replace(/^word\//, '')]], files: { [path]: data } }) });
const own = (key: string, base: string, probe: string): Case => ({ key, base: docWith(base), probe: docWith(probe) });

/** What the schema walk cannot make: ranges with both ends, drawings, extensions, whole parts. */
export const EXTRAS: Case[] = [
  { key: 'range/perm', base: docWith(para()), probe: pair('<w:permStart w:id="5" w:edGrp="everyone"/>', '<w:permEnd w:id="5"/>') },
  { key: 'range/moveFrom', base: docWith(para()), probe: pair('<w:moveFromRangeStart w:id="5" w:name="m1" w:author="A" w:date="2020-01-02T03:04:05Z"/><w:moveFrom w:id="6" w:author="A" w:date="2020-01-02T03:04:05Z"><w:r><w:t>old</w:t></w:r></w:moveFrom><w:moveFromRangeEnd w:id="5"/>', '<w:moveToRangeStart w:id="7" w:name="m1" w:author="A" w:date="2020-01-02T03:04:05Z"/><w:moveTo w:id="8" w:author="A" w:date="2020-01-02T03:04:05Z"><w:r><w:t>old</w:t></w:r></w:moveTo><w:moveToRangeEnd w:id="7"/>') },
  own('picture/alt', picture(), picture({ docPr: ' descr="Alt"' })),
  own('picture/title', picture(), picture({ docPr: ' title="Title"' })),
  own('picture/name', picture(), picture({ docPr: ' name2=""' }).replace('name="Pic" name2=""', 'name="Mine"')),
  own('picture/hidden', picture(), picture({ docPr: ' hidden="1"' })),
  own('picture/locks', picture(), picture({ ext: '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' })),
  own('picture/crop', picture(), picture({ fill: '<a:srcRect l="10000" t="5000"/>' })),
  own('picture/brightness', picture(), picture({ blip: '<a:lum bright="20000" contrast="10000"/>' })),
  own('picture/grayscale', picture(), picture({ blip: '<a:grayscl/>' })),
  own('picture/transparency', picture(), picture({ blip: '<a:alphaModFix amt="50000"/>' })),
  own('picture/recolour', picture(), picture({ blip: '<a:duotone><a:srgbClr val="000000"/><a:srgbClr val="C00000"/></a:duotone>' })),
  own('picture/border', picture(), picture({ spPr: '<a:ln w="25400"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:ln>' })),
  own('picture/shadow', picture(), picture({ spPr: '<a:effectLst><a:outerShdw blurRad="50800" dist="38100" dir="2700000"><a:srgbClr val="000000"><a:alpha val="40000"/></a:srgbClr></a:outerShdw></a:effectLst>' })),
  own('picture/softEdge', picture(), picture({ spPr: '<a:effectLst><a:softEdge rad="63500"/></a:effectLst>' })),
  own('picture/geometry', picture(), picture().replace('prst="rect"', 'prst="ellipse"')),
  own('picture/flip', picture(), picture().replace('<a:xfrm>', '<a:xfrm flipH="1">')),
  own('picture/rotation', picture(), picture().replace('<a:xfrm>', '<a:xfrm rot="5400000">')),
  own('picture/link', picture(), picture().replace('name="Pic"/>', 'name="Pic"><a:hlinkClick r:id="rIdX"/></wp:docPr>')),
  own('picture/wrapPolygon', anchored('<wp:wrapSquare wrapText="bothSides"/>'), anchored('<wp:wrapTight wrapText="bothSides"><wp:wrapPolygon edited="0"><wp:start x="0" y="0"/><wp:lineTo x="0" y="21600"/><wp:lineTo x="21600" y="10800"/><wp:lineTo x="0" y="0"/></wp:wrapPolygon></wp:wrapTight>')),
  own('picture/sizeRel', anchored('<wp:wrapSquare wrapText="bothSides"/>'), anchored('<wp:wrapSquare wrapText="bothSides"/>', '<wp14:sizeRelH xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing" relativeFrom="margin"><wp14:pctWidth>50000</wp14:pctWidth></wp14:sizeRelH>')),
  own('shape/fill', shape(), shape('<a:solidFill><a:srgbClr val="C00000"/></a:solidFill>')),
  own('shape/patternFill', shape(), shape('<a:pattFill prst="pct50"><a:fgClr><a:srgbClr val="C00000"/></a:fgClr><a:bgClr><a:srgbClr val="FFFF00"/></a:bgClr></a:pattFill>')),
  own('shape/pictureFill', shape(), shape('<a:blipFill><a:blip r:embed="rIdI"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>')),
  own('shape/line', shape(), shape('<a:ln w="25400"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill><a:prstDash val="dash"/></a:ln>')),
  own('shape/glow', shape(), shape('<a:effectLst><a:glow rad="63500"><a:srgbClr val="C00000"/></a:glow></a:effectLst>')),
  own('shape/bevel', shape(), shape('<a:sp3d><a:bevelT w="63500" h="25400"/></a:sp3d>')),
  own('shape/insets', shape(), shape('', '<wps:bodyPr lIns="180000" tIns="180000"/>')),
  own('shape/anchor', shape(), shape('', '<wps:bodyPr anchor="ctr"/>')),
  own('shape/vert', shape(), shape('', '<wps:bodyPr vert="vert270"/>')),
  own('shape/columns', shape(), shape('', '<wps:bodyPr numCol="2" spcCol="360000"/>')),
  own('w14/paraId', para(), para().replace('<w:p>', `<w:p ${W14} w14:paraId="1A2B3C4D" w14:textId="77777777">`)),
  own('w14/textOutline', para(), para(text('PROBE', `<w14:textOutline ${W14} w14:w="9525"><w14:solidFill><w14:srgbClr w14:val="C00000"/></w14:solidFill></w14:textOutline>`))),
  own('w14/ligatures', para(), para(text('PROBE', `<w14:ligatures ${W14} w14:val="standardContextual"/>`))),
  own('w14/checkbox', para(), para(`<w:sdt><w:sdtPr><w14:checkbox ${W14}><w14:checked w14:val="1"/><w14:checkedState w14:val="2612" w14:font="MS Gothic"/></w14:checkbox></w:sdtPr><w:sdtContent>${text('\u2612')}</w:sdtContent></w:sdt>`)),
  own('w15/repeatingSection', para(), `<w:sdt><w:sdtPr><w15:repeatingSection ${W15}><w15:sectionTitle w15:val="T"/></w15:repeatingSection></w:sdtPr><w:sdtContent>${para()}</w:sdtContent></w:sdt>`),
  own('w15/sdtColor', `<w:sdt><w:sdtPr><w:alias w:val="A"/></w:sdtPr><w:sdtContent>${para()}</w:sdtContent></w:sdt>`, `<w:sdt><w:sdtPr><w:alias w:val="A"/><w15:color ${W15} w:val="C00000"/><w15:appearance ${W15} w15:val="hidden"/></w:sdtPr><w:sdtContent>${para()}</w:sdtContent></w:sdt>`),
  own('w15/collapsed', para(text('PROBE'), '<w:pStyle w:val="Heading1"/>'), para(text('PROBE'), `<w:pStyle w:val="Heading1"/><w15:collapsed ${W15}/>`)),
  own('vml/rect', para(), vml('<v:rect style="width:100pt;height:50pt" fillcolor="#C00000" strokecolor="#0000FF"/>')),
  own('vml/picture', para(), vml('<v:shape style="width:100pt;height:50pt" alt="Alt"><v:imagedata r:id="rIdI"/></v:shape>')),
  { key: 'ole/object', base: docWith(para()), probe: docWith(para(`${text('PROBE')}<w:r><w:object w:dxaOrig="2000" w:dyaOrig="1000"><v:shape id="s1" style="width:100pt;height:50pt"><v:imagedata r:id="rIdI"/></v:shape><o:OLEObject Type="Embed" ProgID="Package" ShapeID="s1" DrawAspect="Content" ObjectID="_1" r:id="rIdO"/></w:object></w:r>`), { rels: [['rIdO', 'oleObject', 'embeddings/oleObject1.bin']], files: { 'word/embeddings/oleObject1.bin': strToU8('data') } }) },
  ((h: (more: string) => Doc): Case => ({ key: 'style/headingKeepLines', base: h(''), probe: h('<w:keepLines/>') }))((more) => docWith(para(text('PROBE'), '<w:pStyle w:val="H"/>'),
    { styles: style('H', `<w:pPr><w:keepNext/>${more}<w:outlineLvl w:val="0"/></w:pPr>`).replace('w:name w:val="H"', 'w:name w:val="heading 1"') })),
  { key: 'style/unused', base: docWith(para()), probe: docWith(para(), inStyle('<w:rPr><w:b/></w:rPr>')) },
  partCase('part/customXml', 'customXml/item1.xml', 'customXml', '<?xml version="1.0"?><data xmlns="urn:probe"><field>value</field></data>'),
  partCase('part/glossary', 'word/glossary/document.xml', 'glossaryDocument', ROOT('glossaryDocument', '<w:docParts><w:docPart><w:docPartPr><w:name w:val="Probe"/></w:docPartPr><w:docPartBody><w:p/></w:docPartBody></w:docPart></w:docParts>')),
  partCase('part/webSettings', 'word/webSettings.xml', 'webSettings', ROOT('webSettings', '<w:optimizeForBrowser/><w:pixelsPerInch w:val="96"/>')),
  partCase('part/people', 'word/people.xml', 'people', `<?xml version="1.0"?><w15:people ${W15}><w15:person w15:author="A"/></w15:people>`),
  partCase('part/printerSettings', 'word/printerSettings/printerSettings1.bin', 'printerSettings', PNG),
  partCase('part/theme', 'word/theme/themeOverride1.xml', 'themeOverride', THEME.replace('4472C4', '654321')),
  { key: 'part/themeColours', base: docWith(para()), probe: ((d) => ({ ...d, parts: { ...d.parts, files: { ...d.parts!.files, 'word/theme/theme1.xml': THEME.replace('4472C4', '123456') } } }))(docWith(para())) },
  { key: 'part/appProperties', base: docWith(para()), probe: docWith(para(), { files: { 'docProps/app.xml': '<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Company>Probe</Company><Manager>Boss</Manager></Properties>' } }) },
];
