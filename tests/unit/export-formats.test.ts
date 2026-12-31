// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Every exporter of File ▸ Export (text, Markdown, HTML, RTF, EPUB) over the kitchen sink and
// the fuzz documents: nothing throws, no word the document shows is lost, the RTF's groups
// balance and read back, the EPUB is a well-formed package whose links and pictures resolve,
// and a file saved, opened and saved again stays the same.
import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { unzipSync, strFromU8 } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import { htmlDocument, markdown, plainText, textFile, type HtmlLook } from '../../src/lib/export/textExport';
import { formulaKey, rtfDocument, rtfText } from '../../src/lib/export/rtf';
import { listStyleMarginCm } from '../../src/lib/styles/listStyles';
import { epubPackage } from '../../src/lib/export/epub';
import { importRtf } from '../../src/lib/import/rtf';
import { astToLatex, parseLatex } from '../../src/lib/math/latex';
import { textFileContent } from '../../src/lib/import/textFormats';
import { kitchenSinkDoc, kitchenSinkSheet } from '../kitchenSink';
import { genDoc, mulberry32 } from '../fuzzDoc';
import { lostWords, shownText } from '../shownText';
import { builtinStyleSheet, DEFAULT_STYLE, type StyleSheet } from '../../src/lib/styles/styleSheet';
import { DEFAULT_NOTE_SETTINGS, type NoteClassSettings } from '../../src/lib/storage/noteSettings';

type N = any;
const schema = getSchema(extensions);
const look: HtmlLook = { vars: () => null, body: { fontFamily: 'Liberation Serif', fontSize: '12pt' }, headings: {} };
const meta = { title: 'T', lang: 'en', rtl: false };
const page = { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };
const utf8 = (s: string) => new TextEncoder().encode(s);
const allText = (n: N): string => `${n.text ?? ''} ${n.type === 'formula' ? n.attrs?.latex ?? '' : n.type === 'ruby' ? `${n.attrs?.base} ${n.attrs?.text}` : ''} ${(n.content ?? []).map(allText).join(' ')}`;
// Text nodes apart, so `<h1>A</h1><p>B</p>` reads as two words.
const textOf = (root: Node) => {
  const walk = root.ownerDocument!.createTreeWalker(root, 4);
  let s = '';
  while (walk.nextNode()) s += ` ${walk.currentNode.nodeValue}`;
  return s;
};

/** Duplicate ids, and links within the page (or to `other` pages) whose target is missing. */
function linkProblems(page: Document, other: (file: string) => Document | null = () => null, self = ''): string[] {
  const out: string[] = [];
  const ids = Array.from(page.querySelectorAll('[id]')).map((e) => e.id);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) out.push(`duplicate ids ${dup.join(',')}`);
  for (const a of Array.from(page.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href')!;
    if (/^[a-z]+:/i.test(href)) continue;
    const [file, frag] = href.split('#');
    const target = file && file !== self ? other(file) : page;
    if (!target) out.push(`no file ${href}`);
    else if (frag && !Array.from(target.querySelectorAll('[id]')).some((e) => e.id === frag)) out.push(`no target ${href}`);
    if (href.startsWith('#') && a.hasAttribute('target')) out.push(`${href} opens a new window`);
  }
  return out;
}

/** What an EPUB checker would object to: order, manifest, XML, links, pictures, navigation. */
function epubProblems(bytes: Uint8Array): { problems: string[]; text: string } {
  const out: string[] = [];
  const files = unzipSync(bytes);
  if (Object.keys(files)[0] !== 'mimetype' || strFromU8(files.mimetype) !== 'application/epub+zip') out.push('mimetype');
  const opfPath = /full-path="([^"]+)"/.exec(strFromU8(files['META-INF/container.xml']))![1];
  const base = opfPath.replace(/[^/]+$/, '');
  const opf = new DOMParser().parseFromString(strFromU8(files[opfPath]), 'application/xml');
  if (opf.querySelector('parsererror')) out.push('opf');
  const items = Array.from(opf.getElementsByTagName('item'));
  const listed = new Set(items.map((i) => base + i.getAttribute('href')));
  for (const f of Object.keys(files)) if (f !== 'mimetype' && f !== opfPath && !f.startsWith('META-INF/') && !listed.has(f)) out.push(`unlisted ${f}`);
  const pages = new Map<string, Document>();
  for (const item of items) {
    const href = item.getAttribute('href')!;
    if (!files[base + href]) { out.push(`missing ${href}`); continue; }
    if (item.getAttribute('media-type') !== 'application/xhtml+xml') continue;
    const page = new DOMParser().parseFromString(strFromU8(files[base + href]), 'application/xhtml+xml');
    if (page.querySelector('parsererror')) out.push(`not well formed: ${href}`);
    const math = page.getElementsByTagNameNS('http://www.w3.org/1998/Math/MathML', 'math').length > 0;
    if (math !== /(^|\s)mathml(\s|$)/.test(item.getAttribute('properties') ?? '')) out.push(`${href}: MathML ${math ? 'not declared' : 'declared but absent'}`);
    pages.set(href, page);
  }
  let text = '';
  for (const r of Array.from(opf.getElementsByTagName('itemref'))) {
    const href = items.find((i) => i.getAttribute('id') === r.getAttribute('idref'))?.getAttribute('href');
    if (href && pages.has(href)) text += textOf(pages.get(href)!.documentElement);
  }
  for (const [href, page] of pages) {
    out.push(...linkProblems(page, (f) => pages.get(f) ?? null, href).map((p) => `${href}: ${p}`));
    for (const img of Array.from(page.querySelectorAll('img'))) if (!files[base + img.getAttribute('src')]) out.push(`picture ${img.getAttribute('src')}`);
    // What epubcheck's schema refuses: a block in a paragraph, an attribute HTML does not have.
    const heads = 'p, h1, h2, h3, h4, h5, h6';
    if (page.querySelector(heads.split(', ').map((h) => `${h} :is(div, p, table, ul, ol, ${heads})`).join(', '))) out.push(`${href}: a block in a paragraph`);
    if (page.querySelector('[colwidth], :not(img)[alt]')) out.push(`${href}: an attribute HTML has not`);
    if (/(^|;)\s*(direction|unicode-bidi)\s*:/.test(Array.from(page.querySelectorAll('[style]')).map((e) => e.getAttribute('style')).join(';'))) out.push(`${href}: direction in a style`);
    // A footnote is an aside in its reference's file, each reference a noteref.
    for (const a of Array.from(page.querySelectorAll('a[href*="#note-"]'))) {
      if (a.getAttribute('epub:type') !== 'noteref') out.push(`${href}: a note reference without noteref`);
      const [file, frag] = a.getAttribute('href')!.split('#');
      const note = (file ? pages.get(file) : page)?.getElementById(frag);
      if (note?.getAttribute('epub:type') === 'footnote' && file && file !== href) out.push(`${href}: footnote ${frag} in another file`);
    }
  }
  if (!/<spine toc="ncx"/.test(strFromU8(files[opfPath])) || !items.some((i) => i.getAttribute('media-type') === 'application/x-dtbncx+xml')) out.push('no NCX');
  for (const a of Array.from(pages.get('nav.xhtml')?.querySelectorAll('nav a') ?? [])) if (!a.textContent!.trim()) out.push('empty navigation entry');
  return { problems: out, text };
}

function balanced(rtf: string): boolean {
  let depth = 0;
  for (const m of rtf.matchAll(/\\[{}\\]|[{}]/g)) {
    if (m[0] === '{') depth++;
    else if (m[0] === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

/** Each format's problems with one document, keyed by format; empty when all is well. */
function exportProblems(doc: PMNode): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const all = shownText(doc), body = shownText(doc, false);
  const add = (format: string, problems: unknown[]) => { if (problems.length) out[format] = problems; };
  add('txt', lostWords(body, plainText(doc.content)));
  const md = markdown(doc.content);
  add('md', lostWords(all, md));
  add('md read back', lostWords(all, allText(textFileContent(utf8(md), 'markdown', schema))));
  const html = new DOMParser().parseFromString(htmlDocument(doc, look, meta), 'text/html');
  add('html', [...lostWords(all, textOf(html.body)), ...linkProblems(html)]);
  const rtf = rtfDocument(doc, page, { title: 'T' });
  add('rtf', [...(balanced(rtf) ? [] : ['groups do not balance']), ...lostWords(all, allText(importRtf(utf8(rtf)).content))]);
  const epub = epubProblems(epubPackage(doc, look, meta));
  add('epub', [...epub.problems, ...lostWords(all, epub.text)]);
  // Saved, opened, saved again: from the second save on the file stays as it is (text and
  // Markdown to the byte; HTML and RTF, whose readers may spell a run differently, in text).
  for (const [format, write, read, exact] of TRIPS) {
    const once = read(write(doc));
    const twice = read(write(once));
    if (exact ? write(once) !== write(twice) : shownText(once) !== shownText(twice)) out[`${format} unstable`] = true;
  }
  return out;
}

const TRIPS: [string, (d: PMNode) => string, (s: string) => PMNode, boolean][] = [
  ['txt', (d) => textFile(d.content), (s) => schema.nodeFromJSON(textFileContent(utf8(s), 'text', schema)), true],
  ['md', (d) => markdown(d.content), (s) => schema.nodeFromJSON(textFileContent(utf8(s), 'markdown', schema)), true],
  ['html', (d) => htmlDocument(d, look, meta), (s) => schema.nodeFromJSON(textFileContent(utf8(s), 'html', schema)), false],
  ['rtf', (d) => rtfDocument(d, page, { title: 'T' }), (s) => schema.nodeFromJSON(importRtf(utf8(s)).content), false],
];

describe('every exporter', () => {
  it('keeps every word of the kitchen sink and of the fuzz documents, in well-formed files', () => {
    const problems: Record<string, unknown> = {};
    const docs: [string, N][] = [['kitchen sink', kitchenSinkDoc()]];
    for (let seed = 1; seed <= 120; seed++) docs.push([`seed ${seed}`, genDoc(mulberry32(seed))]);
    for (const [name, json] of docs) {
      // As File ▸ Export hands it over: every recorded change accepted.
      const found = exportProblems(settledDoc(schema.nodeFromJSON(json), true));
      if (Object.keys(found).length) problems[name] = found;
    }
    expect(problems).toEqual({});
  });
});

it('names an EPUB without crypto.randomUUID, which plain HTTP lacks', () => {
  const own = crypto.randomUUID;
  Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
  try {
    const opf = Object.entries(unzipSync(epubPackage(schema.nodeFromJSON(kitchenSinkDoc()), look, meta))).find(([f]) => f.endsWith('.opf'))![1];
    expect(strFromU8(opf)).toMatch(/urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}</);
  } finally { Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: own }); }
});

describe('a formula in HTML, EPUB and RTF', () => {
  const f = (latex: string, display = false): N => ({ type: 'formula', attrs: { latex, display } });
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Inline ' }, f('\\frac{a}{b}')] },
    { type: 'paragraph', content: [f('\\sum_{i=1}^{n} x_{i}', true)] }] });
  const formulas = (d: PMNode) => { const out: unknown[] = []; d.descendants((n) => { if (n.type.name === 'formula') out.push([n.attrs.latex, n.attrs.display]); }); return out; };
  it('is MathML with its source as alttext, and reads back as the formula', () => {
    const html = htmlDocument(doc, look, meta);
    const maths = Array.from(new DOMParser().parseFromString(html, 'text/html').querySelectorAll('math'));
    expect(maths.map((m) => [m.getAttribute('alttext'), m.getAttribute('display')])).toEqual([['\\frac{a}{b}', 'inline'], ['\\sum_{i=1}^{n} x_{i}', 'block']]);
    expect(formulas(schema.nodeFromJSON(textFileContent(utf8(html), 'html', schema)))).toEqual(formulas(doc));
    expect(epubProblems(epubPackage(doc, look, meta)).problems).toEqual([]);
  });
  it('carries its picture in RTF for a reader without math, which the math reader skips', () => {
    // A PNG's signature and header: 30 × 12 px.
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 30, 0, 0, 0, 12, 8, 2, 0, 0, 0]);
    const pics = new Map([[formulaKey('\\frac{a}{b}', false, 12), { png, width: 15, height: 6 }], [formulaKey('\\sum_{i=1}^{n} x_{i}', true, 12), { png, width: 15, height: 6 }]]);
    const rtf = rtfDocument(doc, { ...page, mathPictures: pics }, { title: 'T' });
    expect(rtf.match(/\{\\mmathPict\{\\pict\\pngblip\\picw30\\pich12\\picwgoal225\\pichgoal90\n/g)?.length).toBe(2);
    const back = schema.nodeFromJSON(importRtf(utf8(rtf)).content);
    expect(formulas(back)).toEqual(formulas(doc));
    expect(back.textContent).not.toMatch(/89504e47/);
    let pictures = 0;
    back.descendants((n) => { if (n.type.name === 'image') pictures++; });
    expect(pictures).toBe(0);
    // A formula spaced as LibreOffice draws it is pictured so, apart from its TeX-spaced twin.
    expect(formulaKey('a=b', false, 12, null, 'lo')).not.toBe(formulaKey('a=b', false, 12));
  });
});

describe('what a document holds at the formats\' edges', () => {
  const t = (text: string, ...marks: N[]): N => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
  const p = (...content: N[]): N => ({ type: 'paragraph', ...(content.length ? { content } : {}) });
  const cell = (...content: N[]): N => ({ type: 'tableCell', content });
  const deep = (d: number): N => ({ type: 'bulletList', content: [{ type: 'listItem', content: [p(t(`level${d}`)), ...(d < 11 ? [deep(d + 1)] : [])] }] });
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 } },
    { type: 'heading', attrs: { level: 2 } },
    p(t('control\u0001x\u000by\u0008z￾w characters')),
    p(t('half\uD800pair emoji😀ok')),
    { type: 'paragraph', attrs: { dir: 'rtl' }, content: [t('שלום עולם مرحبا')] },
    p(t('1. no list')), p(t('# no heading')), p(t('**no bold** &amp; a|b')),
    p(t('see', { type: 'link', attrs: { href: '#far mark' } }), t(' and '), t('out', { type: 'link', attrs: { href: 'https://example.org/a b' } })),
    { type: 'table', content: [{ type: 'tableRow', content: [
      cell({ type: 'heading', attrs: { level: 1 }, content: [t('cellhead')] }, p(t('pipe | in cell'), { type: 'noteRef', attrs: { id: 'x y', kind: 'footnote', text: '1' } }),
        { type: 'table', content: [{ type: 'tableRow', content: [cell(p(t('inner'))), cell(p(t('beside')))] }] }),
      cell(p(t('two')))] }] },
    deep(0),
    p({ type: 'textBox', attrs: { width: 96, height: 72 }, content: [p(t('Boxone'))] }, { type: 'textBox', attrs: { width: 96, height: 72 }, content: [p(t('Boxtwo'))] }),
    p(t('Wir sehen '), { type: 'crossRef', attrs: { name: 'far mark', format: 'text', text: 'Fernziel' } }),
    { type: 'paragraph', attrs: { tabStops: '3c.;9r_;12.5d' }, content: [t('tabs\tcentre\tright\t1.5')] },
    p(t('outlined', { type: 'textStyle', attrs: { outline: true, shadow: true } }), t(' '), t('raised', { type: 'textStyle', attrs: { relief: 'embossed' } }), t(' '), t('sunk', { type: 'textStyle', attrs: { relief: 'engraved' } })),
    { type: 'heading', attrs: { level: 1 }, content: [t('Second')] },
    { type: 'heading', attrs: { level: 2 }, content: [t('far', { type: 'bookmark', attrs: { name: 'far mark' } })] },
    p(t('endnote'), { type: 'noteRef', attrs: { id: 'e1', kind: 'endnote', text: 'i' } }, t(' star'), { type: 'noteRef', attrs: { id: 's', kind: 'footnote', text: '*' } }),
    { type: 'noteSection', content: [
      { type: 'note', attrs: { id: 'x y', kind: 'footnote', text: '1' }, content: [t('in [cell] note *x*')] },
      { type: 'note', attrs: { id: 'e1', kind: 'endnote', text: 'i' }, content: [t('end body')] },
      { type: 'note', attrs: { id: 'e1', kind: 'endnote', text: '' }, content: [t('second paragraph')] },
      { type: 'note', attrs: { id: 's', kind: 'footnote', label: '*', text: '*' }, content: [t('starred')] }] },
  ] });

  it('loses no word and writes no broken file', () => {
    expect(exportProblems(doc)).toEqual({});
    // Right to left, too.
    expect(epubProblems(epubPackage(doc, look, { title: 'T<&\u0001', lang: 'he', rtl: true })).problems).toEqual([]);
  });

  it('sets text boxes apart from each other and fields off by the text they show', () => {
    expect(plainText(doc.content)).toMatch(/Boxone Boxtwo/);
    expect(markdown(doc.content)).toMatch(/Boxone Boxtwo/);
    // RTF writes each box as a drawing shape, its words the result a reader without drawings shows.
    const rtf = rtfDocument(doc, page, { title: 'T' });
    expect(rtf).toMatch(/\{\\shp\{\\\*\\shpinst[^]*\\shptxt[^]*Boxone/);
    // For a reader without shapes the space is in the boxes' results; ours has the boxes.
    expect((rtf.match(/\\shprslt [^}]*/g) ?? []).map((r) => r.slice(9)).join('')).toContain('Boxone Boxtwo');
    expect(JSON.stringify(importRtf(utf8(rtf)).content)).toMatch(/"Boxone"[^]*"textBox"[^]*"Boxtwo"/);
    expect(plainText(doc.content)).toMatch(/Wir sehen Fernziel/);
  });

  it('writes Markdown notes, tables and text that read back as the same', () => {
    const md = markdown(doc.content);
    expect(md).toMatch(/\[\^x_y\][\s\S]*\[\^x_y\]: in \\\[cell\\\] note \\\*x\\\*/);
    expect(md).toMatch(/\| \*\*cellhead\*\*<br>pipe \\\| in cell\[\^x_y\]<br>inner beside \| two \|/);
    const back = schema.nodeFromJSON(textFileContent(utf8(md), 'markdown', schema));
    const notes: string[] = [];
    let refs = 0;
    back.descendants((n) => { if (n.type.name === 'note') notes.push(n.textContent); if (n.type.name === 'noteRef') refs++; return true; });
    expect(notes).toEqual(['in [cell] note *x*', 'end body', 'second paragraph', 'starred']);
    expect(refs).toBe(3);
    let rows = 0;
    back.descendants((n) => { if (n.type.name === 'tableRow') rows++; return true; });
    expect(rows).toBe(1);
    expect(back.textContent).toContain('**no bold** &amp; a|b');
    expect(back.textContent).toContain('1. no list');
  });

  it('RTF keeps what a style is switched off for, text width, and a table\'s place, lines and row heights', () => {
    const sheet = builtinStyleSheet();
    sheet.paragraph.Loud = { name: 'Loud', parent: null, next: null, para: { keepLines: true, keepNext: true }, text: { bold: true, italic: true, underline: true, strike: true } };
    const off = { fontWeight: 'normal', fontStyle: 'normal', noUnderline: true, noStrike: true, textScale: 80 };
    const cell = (attrs: N) => ({ type: 'tableCell', attrs: { colwidth: [150], ...attrs }, content: [{ type: 'paragraph', content: [t('c')] }] });
    const doc = schema.nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', attrs: { styleName: 'Loud', keepLines: false, keepNext: false, widowControl: false, noHyphenation: true }, content: [{ type: 'text', text: 'quiet', marks: [{ type: 'textStyle', attrs: off }] }] },
      { type: 'table', attrs: { marginLeft: 3, marginRight: 4 }, content: [
        { type: 'tableRow', attrs: { rowHeight: 80, fixedHeight: true, cantSplit: true }, content: [cell({ borderTop: 'none', borderLeft: '2pt solid #FF0000' }), cell({ textFlow: 'btLr', cellPadding: [0.5, 0.4, 0.3, 0.2] })] }] },
      { type: 'paragraph' },
    ] });
    const out = rtfDocument(doc, page, { title: 'T' }, sheet);
    expect(out).not.toMatch(/\\keepn?(?![a-z])[^\n]*quiet/);
    expect(out).toMatch(/\\ulnone\\strike0[^\n]*quiet/);
    const [p, table] = importRtf(utf8(out)).content.content as N[];
    expect(p.attrs).toMatchObject({ widowControl: false, noHyphenation: true });
    expect(p.content[0].marks.filter((m: N) => m.type !== 'textStyle')).toEqual([]);
    expect(p.content[0].marks.find((m: N) => m.type === 'textStyle').attrs.textScale).toBe(80);
    expect(table.attrs).toEqual({ marginLeft: 3, marginRight: 4 });
    expect(table.content[0].attrs).toEqual({ rowHeight: 80, fixedHeight: true, cantSplit: true });
    const [first, second] = table.content[0].content.map((c: N) => c.attrs);
    expect([first.borderTop, first.borderLeft, first.borderRight, second.borderTop]).toEqual(['none', '2pt solid #FF0000', undefined, undefined]);
    expect(first.colwidth).toEqual(second.colwidth);
    expect(second.textFlow).toBe('btLr');
    const web = htmlDocument(doc, { ...look, sheet }, meta).match(/<td[^>]*>/g)!;
    expect(web[0]).toMatch(/padding: 0(cm|px)? 0\.19\d*cm/);
    expect(web[1]).toContain('padding: 0.5cm 0.4cm 0.3cm 0.2cm');
  });

  it('RTF carries all that a paragraph or character style draws on its text', () => {
    const sheet = builtinStyleSheet(), base = { parent: null, next: null, para: {} };
    sheet.paragraph.Wide = { ...base, name: 'Wide', text: { letterSpacingPt: 2, textScale: 80, outline: true, underline: { style: 'double' } } };
    sheet.character = { ...sheet.character, Mark: { ...base, name: 'Mark', text: { highlight: '#FFFF00', vertAlign: 'superscript', relief: 'embossed', shadow: true } } };
    const doc = schema.nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', attrs: { styleName: 'Wide' }, content: [t('wide')] },
      { type: 'paragraph', content: [{ type: 'text', text: 'mark', marks: [{ type: 'charStyle', attrs: { name: 'Mark' } }] }] }] });
    const back = importRtf(utf8(rtfDocument(doc, page, { title: 'T' }, sheet)));
    const [wide, mark] = (back.content.content as N[])
      .map((p) => Object.fromEntries((p.content[0].marks ?? []).map((m: N) => [m.type, m.attrs ?? true])));
    expect(wide).toEqual({});
    expect(back.styles!.paragraph.Wide.text).toMatchObject(sheet.paragraph.Wide.text);
    expect(mark).toEqual({ charStyle: { name: 'Mark' } });
    expect(back.styles!.character.Mark.text).toEqual(sheet.character.Mark.text);
  });

  it('reads back what it writes: an RTF\'s last paragraph, an HTML right-to-left indent, Markdown\'s inline HTML', () => {
    const rtf = (body: string) => importRtf(utf8(`{\\rtf1\\ansi{\\fonttbl{\\f0 Times;}}${body}}`)).content.content.map((b: N) => b.attrs);
    // The last paragraph has no \\par: Word writes none, nor does the export.
    expect(rtf('\\pard\\qc one\\par\\pard\\li1417\\rtlpar two')).toEqual([{ textAlign: 'center' }, { indent: 2.5, dir: 'rtl' }]);
    const rtlIndent = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', attrs: { dir: 'rtl', indent: 1.5 }, content: [t('abc')] }] });
    const html = schema.nodeFromJSON(textFileContent(utf8(htmlDocument(rtlIndent, look, meta)), 'html', schema));
    expect([html.firstChild!.attrs.dir, html.firstChild!.attrs.indent]).toEqual(['rtl', 1.5]);
    const marked = schema.nodeFromJSON(textFileContent(utf8('<u>u</u> <sub>2</sub> <sup>3</sup> \\<u>'), 'markdown', schema));
    expect(marked.firstChild!.textContent).toBe('u 2 3 <u>');
    expect(marked.firstChild!.content.content.flatMap((n) => n.marks.map((m) => m.type.name))).toEqual(['underline', 'subscript', 'superscript']);
    // A file's last empty line is a paragraph too.
    expect(textFile(schema.nodeFromJSON({ type: 'doc', content: [p(t('a')), p()] }).content)).toBe('a\n\n');
  });

  it('writes a formula into RTF as math, which reads back as the same formula', () => {
    const sources = ['x^{2}+1', '\\frac{a}{b}+\\sqrt{x+1}', '\\sum_{i=1}^{n} i', '\\sqrt[3]{8}', '\\alpha \\leq \\beta', '\\left( a \\right)', 'a_{1}^{2}', '\\sin x', '{a < b} \\& c', 'a\\textcolor{red}{b+c}', '\\overset{b}{a}'];
    const doc = schema.nodeFromJSON({ type: 'doc', content: sources.map((latex, i) => p(t('f '), { type: 'formula', attrs: { latex, display: i % 2 === 1 } })) });
    const rtf = rtfDocument(doc, page, { title: 'T' });
    expect(rtf).not.toMatch(/\\\\frac|\\\\sqrt/);
    const got: [string, boolean][] = [];
    schema.nodeFromJSON(importRtf(utf8(rtf)).content).descendants((n) => { if (n.type.name === 'formula') got.push([n.attrs.latex, n.attrs.display]); return true; });
    expect(got).toEqual(sources.map((s, i) => [astToLatex(parseLatex(s)), i % 2 === 1]));
  });

  it('keeps a link to a bookmark named with a space working, within the window', () => {
    const html = new DOMParser().parseFromString(htmlDocument(doc, look, meta), 'text/html');
    expect(html.querySelector('a[href="#far_mark"]')?.textContent).toBe('see');
    expect(html.getElementById('far_mark')?.textContent).toBe('far');
    expect(html.querySelector('a[href^="https:"]')?.getAttribute('target')).toBe('_blank');
  });

  it('writes RTF that LibreOffice reads a note mark of its own from, and no half surrogate', () => {
    const rtf = rtfDocument(doc, page, { title: 'T' });
    expect(rtf).toMatch(/\{\\super \*\{\\footnote \*\\pard\\plain\\s1000\\rtlch\\afs20\\ltrch\\fs20\\li340\\fi-340 \\tab starred\}\}/);
    expect(rtf).toMatch(/half\\u-3\?pair emoji\\u-10179\?\\u-8704\?ok/);
    // Read back (as LibreOffice and Word write it, too): the mark is the note's label, not text.
    const back = schema.nodeFromJSON(importRtf(utf8(rtf)).content);
    const starred: N[] = [];
    back.descendants((n) => { if (n.type.name === 'note' && n.attrs.label) starred.push([n.attrs.label, n.textContent]); return true; });
    expect(starred).toEqual([['*', 'starred']]);
    // Outline, shadow and relief, which RTF names as LibreOffice and Word do.
    const effects: Record<string, unknown> = {};
    back.descendants((n) => { const ts = n.marks.find((m) => m.type.name === 'textStyle'); if (n.isText && ts) effects[n.text!] = [ts.attrs.outline, ts.attrs.shadow, ts.attrs.relief]; return true; });
    let tabs = null;
    back.descendants((n) => { if (n.textContent.startsWith('tabs')) tabs = n.attrs.tabStops; return !tabs; });
    expect(tabs).toBe('3c.;9r_;12.5d');
    expect([effects.outlined, effects.raised, effects.sunk]).toEqual([[true, true, null], [null, null, 'embossed'], [null, null, 'engraved']]);
    expect(back.textContent).toMatch(/endnote star(?!\*)/);
  });

  it('writes the note settings into RTF, which reads them back with the notes\' text unchanged', () => {
    const cases: [Partial<NoteClassSettings>, Partial<NoteClassSettings>][] = [
      [{}, {}],
      [{ numFormat: 'aa', startAt: 3, restart: 'page', prefix: '(', suffix: ')' }, { numFormat: '1', restart: 'section', suffix: '.' }],
      [{ numFormat: '*', position: 'document', restart: 'section' }, { numFormat: 'I', startAt: 2 }],
    ];
    for (const [foot, end] of cases) {
      const notes = { ...DEFAULT_NOTE_SETTINGS, footnote: { ...DEFAULT_NOTE_SETTINGS.footnote, ...foot }, endnote: { ...DEFAULT_NOTE_SETTINGS.endnote, ...end } };
      const read = importRtf(utf8(rtfDocument(doc, { ...page, notes }, { title: 'T' })));
      const pick = (c: NoteClassSettings) => [c.numFormat, c.startAt, c.restart, c.position, c.prefix, c.suffix];
      expect([pick(read.notes.footnote), pick(read.notes.endnote)]).toEqual([pick(notes.footnote), pick(notes.endnote)]);
      const texts: string[] = [];
      schema.nodeFromJSON(read.content).descendants((n) => { if (n.type.name === 'note') texts.push(n.textContent); return true; });
      expect(texts).toEqual(['in [cell] note *x*', 'end body', 'second paragraph', 'starred']);
    }
  });
});

describe('a document as its page shows it', () => {
  const t = (text: string, ...marks: N[]): N => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
  const p = (attrs: N, ...content: N[]): N => ({ type: 'paragraph', attrs, content });
  const item = (...content: N[]): N => ({ type: 'listItem', content });
  const sheet: StyleSheet = builtinStyleSheet();
  sheet.paragraph[DEFAULT_STYLE] = { ...sheet.paragraph[DEFAULT_STYLE], text: { fontFamily: 'Carlito', fontSizePt: 11 }, para: { spaceAfter: 8 } };
  sheet.paragraph.Banner = { name: 'Banner', parent: DEFAULT_STYLE, next: null, para: { textAlign: 'center' }, text: { fontSizePt: 26, color: '#1f3864' } };
  sheet.paragraph.Secret = { name: 'Secret', parent: DEFAULT_STYLE, next: null, para: {}, text: { hidden: true } };
  sheet.character.Verse = { name: 'Verse', parent: null, next: null, para: {}, text: { color: '#0000ff', bold: true } };
  const svg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect transform="rotate(5)" width="4" height="4"/></svg>')}`;
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  // The page's font stacks, which a style's family falls back through.
  const paged: HtmlLook = { ...look, vars: (name) => ({ '--font-serif': 'serif', '--font-sans': 'sans-serif', '--font-heading': 'sans-serif' } as Record<string, string>)[name] ?? null, sheet };
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    p({ styleName: 'Banner' }, t('Banner text')),
    p({ styleName: 'Secret' }, t('secret text')),
    p({ spaceBefore: 12 }, t('1 ', { type: 'charStyle', attrs: { name: 'Verse' } }), t('plain text'), { type: 'image', attrs: { src: png, width: 40, height: 40, wrap: 'right', wrapOffset: 15 } }),
    p({}, { type: 'textBox', attrs: { width: 96, height: 72 }, content: [p({}, t('boxed'), { type: 'image', attrs: { src: svg, alt: 'drawing', width: 4, height: 4 } })] }),
    p({}, t('see', { type: 'link', attrs: { href: 'https://example.org/a_(b' } })),
    { type: 'bulletList', content: [item(p({}, t('outer')), { type: 'bulletList', content: [item(p({}, t('inner one'))), item(p({}, t('inner two')))] })] },
  ] });

  it('writes HTML and EPUB with the named styles, hidden text, spacing and floats the page draws', () => {
    const html = new DOMParser().parseFromString(htmlDocument(doc, paged, meta), 'text/html');
    const style = (text: string) => Array.from(html.querySelectorAll<HTMLElement>('p, span')).find((e) => e.textContent === text)!.style;
    expect([style('Banner text').fontSize, style('Banner text').textAlign, style('Banner text').fontFamily]).toEqual(['26pt', 'center', expect.stringContaining('Carlito')]);
    expect(style('Banner text').color).toMatch(/1f3864|31, 56, 100/i);
    expect(style('secret text').display).toBe('none');
    expect([style('1 ').fontWeight, style('1 ').color]).toEqual(['700', expect.stringMatching(/00f|0, 0, 255/i)]);
    const third = html.querySelectorAll('p')[2] as HTMLElement;
    expect([third.style.marginTop, third.style.marginBottom]).toEqual(['12pt', '8pt']);
    expect((html.querySelector('img') as HTMLElement).style.float).toBe('right');
    // An item's paragraphs take the document's spacing, not the browser's, however deep the list.
    const items = Array.from(html.querySelectorAll<HTMLElement>('li p')).map((e) => [e.style.marginTop, e.style.marginBottom]);
    expect(items).toEqual([['0px', '8pt'], ['0px', '8pt'], ['0px', '8pt']]);
    // A percent-encoded picture is a file of the book too.
    const files = unzipSync(epubPackage(doc, paged, meta));
    expect(Object.keys(files).filter((f) => f.endsWith('.svg')).length).toBe(1);
    expect(epubProblems(epubPackage(doc, paged, meta)).problems).toEqual([]);
  });

  it('writes Markdown with a box\'s pictures, safe addresses and tight sub-lists', () => {
    const md = markdown(doc.content);
    expect(md).toContain('boxed![drawing](data:image/svg+xml;charset=utf-8,');
    expect(md).toMatch(/rotate%285%29/);
    expect(md).toContain('[see](https://example.org/a_%28b)');
    expect(md).toContain('- outer\n  - inner one\n  - inner two');
    const back = schema.nodeFromJSON(textFileContent(utf8(md), 'markdown', schema));
    const srcs: string[] = [];
    let href = '';
    back.descendants((n) => { if (n.type.name === 'image') srcs.push(n.attrs.src); const l = n.marks.find((m) => m.type.name === 'link'); if (l) href = l.attrs.href; return true; });
    expect(srcs).toContain(png);
    expect(decodeURIComponent(href)).toBe('https://example.org/a_(b');
    const titled = schema.nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', attrs: { styleName: 'Title' }, content: [{ type: 'text', text: 'The title' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }] });
    expect(markdown(titled.content)).toMatch(/^# The title\n\nBody/);
  });

  it('writes RTF with the named styles as LibreOffice and Word repeat them on each paragraph', () => {
    const rtf = rtfDocument(doc, page, { title: 'T' }, sheet);
    expect(rtf).toMatch(/\\stylesheet\{\\s0[^;]*\\f\d+\\rtlch\\afs22\\ltrch\\fs22 Normal;\}/);
    expect(rtf).toMatch(/\{\\s10\\sbasedon0\\snext10\\qc[^;]*\\rtlch\\afs52\\ltrch\\fs52\\cf\d+ Banner;\}/);
    const read = importRtf(utf8(rtf)), back = schema.nodeFromJSON(read.content);
    const runs: Record<string, N> = {};
    back.descendants((n) => { if (n.isText) runs[n.text!] = { ...n.marks.find((m) => m.type.name === 'textStyle')?.attrs, style: n.marks.find((m) => m.type.name === 'charStyle')?.attrs.name }; return true; });
    expect(back.firstChild!.attrs).toMatchObject({ styleName: 'Banner', textAlign: null });
    expect(read.styles!.paragraph.Banner.para.textAlign).toBe('center');
    expect(runs['1 '].style).toBe('Verse');
    expect(read.styles!.character.Verse.text.bold).toBe(true);
    expect(runs['secret text'].hidden).toBeUndefined();
    expect(read.styles!.paragraph.Secret.text.hidden).toBe(true);
    // A cell's paragraphs drop the default style's spacing, as the ODT and DOCX exports write it; their own stays.
    const cell = (attrs: N, text: string): N => ({ type: 'tableCell', content: [p(attrs, t(text))] });
    const grid = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell({}, 'bare'), cell({ spaceAfter: 6 }, 'own')] }] }] });
    for (const model of ['add', 'max'] as const) {
      const cells = rtfDocument(grid, { ...page, spacingModel: model }, { title: 'T' }, sheet);
      const props = (text: string) => new RegExp(`\\\\intbl([^ ]*) ${text}`).exec(cells)![1];
      expect(props('bare').match(/\\s[ab]\d+/g)).toEqual(model === 'add' ? ['\\sb0', '\\sa0'] : ['\\sa0']);
      expect(props('own')).toMatch(/\\sa120$|\\sa120\\/);
    }
  });

  it('writes RTF with the zones, sections, columns and comments the page holds', () => {
    const z = (text: string): N => ({ type: 'doc', content: [p({}, t(`${text} `), { type: 'pageNumber' })] });
    const comment = { type: 'comment', attrs: { id: 'c1', author: 'Ann Lee', date: '2026-01-02T03:04:00Z', text: 'Note it', replies: [{ author: 'Bo', date: '', text: 'Done' }] } };
    const body = schema.nodeFromJSON({ type: 'doc', content: [
      p({}, t('one '), t('remarked', comment)),
      { type: 'columns', attrs: { count: 2, gapCm: 1, separator: true }, content: [p({}, t('left'))] },
      { type: 'columns', attrs: { count: 2, gapCm: 1, separator: true }, content: [p({ joinPrev: true }, t(' half'))] },
      p({ sectionBreak: true }, t('second')),
      p({ sectionBreak: true, breakBefore: 'page' }, t('third')),
      p({ sectionBreak: true }, t('fourth')),
    ] });
    const hf = { header: z('Head'), footer: z('Foot'), headerFirst: z('First'), footerFirst: null, differentFirstPage: true, pageCount: 1,
      sections: [{ header: z('Head'), footer: z('Foot'), headerFirst: z('First'), differentFirstPage: true },
        { header: z('Later'), footer: null, orientation: 'landscape' },
        { header: z('Later'), footer: null, orientation: 'landscape' },
        { header: z('Later'), footer: null, orientation: 'landscape', margins: { top: 2, bottom: 2, left: 4, right: 2 } }] } as N;
    const rtf = rtfDocument(body, { ...page, hf, pageNumbering: { format: 'i', start: 3 } }, { title: 'T' });
    expect(balanced(rtf)).toBe(true);
    // Each section's zones and paper, the columns one continuous section, its split paragraph whole.
    expect(rtf.match(/\\sectd/g)).toHaveLength(5);
    // One on the paper of the section before it goes on on its page.
    expect(rtf).toMatch(/\\marglsxn2268[^{]*\\sbknone/);
    expect(rtf).toMatch(/\\pgnlcrm[^{]*\\pgnrestart\\pgnstarts3/);
    expect(rtf).toMatch(/\\sbknone\\cols2\\colsx567\\linebetcol/);
    expect(rtf).toMatch(/left half/);
    expect(rtf).toMatch(/\\sbkpage[^{]*\\lndscpsxn|\\lndscpsxn[^{]*\\sbkpage/);
    expect(rtf.match(/\\annotation/g)).toHaveLength(2);
    expect(rtf).toMatch(/\{\\\*\\atrfstart 0\}.*remarked.*\{\\\*\\atrfend 0\}\{\\\*\\atnid AL\}\{\\\*\\atnauthor Ann Lee\}/);
    const back = importRtf(utf8(rtf));
    const text = (d: N) => JSON.stringify(d ?? null);
    expect(text(back.header)).toMatch(/Head/);
    expect(text(back.footer)).toMatch(/Foot/);
    expect(text(back.headerFirst)).toMatch(/First/);
    expect(back.differentFirstPage).toBe(true);
    expect(text(back.content)).toMatch(/left half/);
  });

  it('writes a list in its named list style, in RTF, HTML and EPUB: each level\'s label and margin', () => {
    const sheet = kitchenSinkSheet();
    const style = sheet.list['Prüfliste'];
    const item = (s: string, ...sub: N[]): N => ({ type: 'listItem', content: [p({}, t(s)), ...sub] });
    const list = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'orderedList', attrs: { listStyleName: 'Prüfliste' }, content: [
      item('one', { type: 'bulletList', content: [item('two', { type: 'orderedList', content: [item('three')] })] })] }] });
    const rtf = rtfDocument(list, page, { title: 'T' }, sheet);
    const tw = (cm: number) => Math.round(cm * 1440 / 2.54);
    for (const [label, depth] of [['I)', 1], ['✓', 2], ['c.', 3]] as const) {
      const lead = rtfText(label).replace(/[\\?()]/g, '\\$&');
      expect(rtf).toMatch(new RegExp(`\\\\li${tw(listStyleMarginCm(style, depth))}\\\\fi-\\d+ \\{\\\\listtext\\\\pard\\\\plain ${lead}`));
    }
    // HTML and EPUB draw the same labels and margins: each item's label, each list's step in.
    const styled: HtmlLook = { ...look, sheet };
    for (const html of [htmlDocument(list, styled, meta), strFromU8(Object.entries(unzipSync(epubPackage(list, styled, meta))).find(([f]) => /OEBPS\/(?!nav)[^/]*\.xhtml$/.test(f))![1])]) {
      const dom = new DOMParser().parseFromString(html, html.startsWith('<?xml') ? 'application/xhtml+xml' : 'text/html');
      const lists = Array.from(dom.querySelectorAll<HTMLElement>('ul, ol'));
      expect(lists.map((l) => l.querySelector('li')!.getAttribute('style'))).toEqual(['I)', '✓', 'c.'].map((label) => expect.stringContaining(`"${label} "`)));
      const steps = [1, 2, 3].map((d) => listStyleMarginCm(style, d) - (d > 1 ? listStyleMarginCm(style, d - 1) : 0));
      expect(lists.map((l) => parseFloat(l.style.paddingInlineStart || /padding-inline-start:\s*([\d.]+)cm/.exec(l.getAttribute('style') ?? '')![1]))).toEqual(steps.map((c) => +c.toFixed(3)));
    }
  });
});

describe('RTF of what stands beside the plain text', () => {
  const t = (text: string, attrs?: N, ...marks: N[]): N => ({ type: 'text', text, ...(attrs || marks.length ? { marks: [...(attrs ? [{ type: 'textStyle', attrs }] : []), ...marks] } : {}) });
  const p = (attrs: N, ...content: N[]): N => ({ type: 'paragraph', attrs, content });
  const doc = (...content: N[]) => schema.nodeFromJSON({ type: 'doc', content });
  const write = (d: PMNode, more: N = {}) => rtfDocument(d, { ...page, ...more }, { title: 'T' }, builtinStyleSheet());
  const read = (rtf: string) => importRtf(utf8(rtf));
  const said = (n: N): N => Object.fromEntries(Object.entries(n?.attrs ?? {}).filter(([, v]) => v != null));
  const comment = (id: string): N => ({ type: 'comment', attrs: { id, author: 'Ann', date: '2026-01-03T10:00:00', text: `remark ${id}` } });
  const group = (rtf: string, word: string) => { const at = rtf.indexOf(word); let d = 1, i = at; for (; d && i < rtf.length; i++) d += rtf[i] === '{' ? 1 : rtf[i] === '}' ? -1 : 0; return rtf.slice(at, i); };

  it('sets a shape\'s notes beside it, each once, and its comments where a reader finds them', () => {
    const box = (attrs: N, ...content: N[]): N => ({ type: 'textBox', attrs: { width: 200, height: 80, wrap: 'left', ...attrs }, content });
    const ref = (id: string): N => ({ type: 'noteRef', attrs: { id, kind: 'footnote', text: id } });
    const rtf = write(doc(
      p({}, t('A '), box({}, p({}, t('one '), ref('1'), t('noted', undefined, comment('c1')))), t(' b')),
      p({}, box({ textWarp: 'textWave1' }, p({}, t('art', undefined, comment('c2')), ref('2')))),
      p({}, t('out', undefined, comment('c3')), box({}, p({}, t('in', undefined, comment('c3'))))),
      { type: 'noteSection', content: ['1', '2'].map((id) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [t(`note ${id}`)] })) }));
    for (const w of ['shptxt', 'shprslt']) for (let i = rtf.indexOf(`{\\${w}`); i >= 0; i = rtf.indexOf(`{\\${w}`, i + 1)) expect(group(rtf.slice(i + 1), w)).not.toContain('\\footnote');
    for (const id of ['1', '2']) expect(rtf.split(`note ${id}}`).length, `note ${id}`).toBe(2);
    for (const id of ['c1', 'c2', 'c3']) expect(rtf.split(`remark ${id}`).length, id).toBe(2);
    expect(rtf.match(/atndate (-?\d+)/)![1]).toBe(String((((2026 - 1900) << 20) + (1 << 16) + (3 << 11) + (10 << 6) + 6 * 2 ** 29) | 0));
    expect(read(rtf).content.content!.at(-1)!.content).toHaveLength(2);
  });

  it('keeps a reading over its text', () => {
    const d = doc(p({}, t('x '), { type: 'ruby', attrs: { base: '漢字', text: 'かんじ' } }));
    expect(plainText(d.content)).toBe('x 漢字(かんじ)');
    expect(markdown(d.content)).toContain('漢字(かんじ)');
    expect(read(write(d)).content.content![0].content![1]).toMatchObject({ type: 'ruby', attrs: { base: '漢字', text: 'かんじ' } });
  });

  it('writes and reads language, kerning, marks, box, East Asian font and layout of a run', () => {
    const runs: N[] = [{ lang: 'fr-FR' }, { langAsian: 'ja-JP', fontFamilyAsian: 'Noto Sans JP' }, { kerning: true }, { emphasis: 'dot above' }, { emphasis: 'circle above' },
      { textCombine: 'round' }, { textRotation: 90, textRotationFit: true }, { textAnimation: 'shimmer' }, { textBorder: '1pt dashed #FF0000', textBorderPadding: 2 }, { fitTextWidth: 60 }];
    const res = read(write(doc(p({}, ...runs.map((a, i) => t(`run${i}`, a)))), { lang: 'de-DE', langAsian: 'zh-CN' }));
    expect(res.content.content![0].content!.map((n: N) => n.marks?.find((m: N) => m.type === 'textStyle')?.attrs)).toEqual(runs);
    expect([res.language, res.languageTag, res.languageOther]).toEqual(['de', 'de-DE', 'zh-CN']);
  });

  it('writes and reads a drop cap, a paragraph frame and a paragraph off the grid', () => {
    const cap = { lines: 3, length: 2, distance: 0.2, style: null };
    const res = read(write(doc(
      p({ dropCap: cap }, t('Dro', undefined, { type: 'bold' }), t('pped text', undefined, comment('c'))),
      p({ framePr: { w: '2000', h: '600', hRule: 'exact', hSpace: '141', wrap: 'around', vAnchor: 'page', hAnchor: 'margin', xAlign: 'center', y: '-200' } }, t('framed')),
      p({ contextualSpacing: true, snapToGrid: false }, t('last')))));
    const [a, b, c] = res.content.content!;
    expect(res.content.content).toHaveLength(3);
    expect([said(a).dropCap, (a.content as N[]).map((n) => n.text).join('')]).toEqual([cap, 'Dropped text']);
    expect((a.content as N[])[0].marks).toEqual([{ type: 'bold' }]);
    expect(said(b).framePr).toEqual({ w: '2000', h: '600', hRule: 'exact', hSpace: '141', wrap: 'around', vAnchor: 'page', hAnchor: 'margin', xAlign: 'center', y: '-200' });
    expect(said(c)).toMatchObject({ contextualSpacing: true, snapToGrid: false });
  });

  it('writes and reads a table\'s direction and side, and a cell\'s own padding, diagonals and wrap', () => {
    const cell = (attrs: N, text: string): N => ({ type: 'tableCell', attrs: { colwidth: [100], ...attrs }, content: [p({}, t(text))] });
    const table = (attrs: N): N => ({ type: 'table', attrs, content: [{ type: 'tableRow', content: [
      cell({ cellPadding: [0.1, 0.2, 0.3, 0.4], diagonalDown: '1pt solid #FF0000', noWrap: true }, 'a'), cell({ diagonalUp: '0.5pt solid #000000', borderRight: 'none' }, 'b')] }] });
    const rtf = write(doc(table({ dir: 'rtl', align: 'center', cellPadding: [0.05, 0.3, 0.05, 0.3] }), p({}, t('x'))));
    const got = read(rtf).content.content![0] as N;
    expect(said(got)).toMatchObject({ dir: 'rtl', align: 'center' });
    const near = (v: N, want: number[]) => want.forEach((w, i) => expect(v[i]).toBeCloseTo(w, 1));
    near(got.attrs.cellPadding, [0.05, 0.3, 0.05, 0.3]);
    const [a, b] = got.content[0].content;
    near(a.attrs.cellPadding, [0.1, 0.2, 0.3, 0.4]);
    expect(a.attrs).toMatchObject({ diagonalDown: '1pt solid #FF0000', noWrap: true });
    expect(a.attrs.borderRight).toBeUndefined();
    expect(b.attrs).toMatchObject({ diagonalUp: '0.5pt solid #000000', borderRight: 'none' });
    expect(b.attrs.cellPadding).toBeUndefined();
  });

  it('writes and reads line numbers, hyphenation, the tab interval and a page running right to left', () => {
    const lineNumbering = { on: true, interval: 2, distanceCm: 0.5, restart: 'page' as const, countEmpty: true };
    const res = read(write(doc(p({}, t('x'))), { lineNumbering, hyphenate: true, tabIntervalCm: 2, rtl: true }));
    expect(res).toMatchObject({ lineNumbering, hyphenate: true, tabIntervalCm: 2, rtl: true });
  });

  it('states each paragraph\'s side and direction, as RTF counts sides from the left', () => {
    const paras: N[] = [{}, { dir: 'rtl' }, { dir: 'rtl', textAlign: 'left' }, { dir: 'ltr' }, { dir: 'ltr', textAlign: 'right' }, { textAlign: 'center' }];
    const d = doc(...paras.map((a, i) => p(a, t(`p${i}`))));
    const kept = (rtl: boolean) => read(write(d, { rtl })).content.content!.map(said);
    expect(kept(false)).toEqual([{}, { dir: 'rtl' }, { dir: 'rtl', textAlign: 'left' }, {}, { textAlign: 'right' }, { textAlign: 'center' }]);
    expect(kept(true)).toEqual([{}, {}, { textAlign: 'left' }, { dir: 'ltr' }, { dir: 'ltr', textAlign: 'right' }, { textAlign: 'center' }]);
    const sheet = builtinStyleSheet();
    sheet.paragraph['Heading 1'].para.textAlign = 'center';
    const over = rtfDocument(doc({ type: 'heading', attrs: { level: 1, textAlign: 'left' }, content: [t('h')] }), page, { title: 'T' }, sheet);
    expect(over.slice(over.indexOf('\\sectd'))).toMatch(/\\qc.*\\ql/);
  });
});

describe('HTML of drop caps and tabs', () => {
  it('floats a drop cap\'s letters over its lines and steps a tab to the first stop', () => {
    const cap = { lines: 3, length: 1, distance: 0.2, style: null };
    const d = schema.nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', attrs: { dropCap: cap }, content: [{ type: 'text', text: 'Drop', marks: [{ type: 'bold' }] }, { type: 'text', text: 'ped' }] },
      { type: 'paragraph', attrs: { tabStops: '4c' }, content: [{ type: 'text', text: 'a\tb' }] }] });
    const file = htmlDocument(d, look, meta);
    const [first, second] = Array.from(new DOMParser().parseFromString(file, 'text/html').querySelectorAll('p'));
    const letters = first.firstElementChild as HTMLElement;
    expect([letters.textContent, letters.style.cssFloat, first.textContent]).toEqual(['D', 'left', 'Dropped']);
    expect(parseFloat(letters.style.fontSize)).toBeGreaterThan(40);
    expect(second.getAttribute('style')).toMatch(/white-space: pre-wrap; tab-size: 4cm/);
    const back = schema.nodeFromJSON(textFileContent(utf8(file), 'html', schema));
    expect(back.child(0).attrs.dropCap).toEqual(cap);
    expect(back.child(0).toJSON().content.map((n: N) => [n.text, (n.marks ?? []).some((m: N) => /fontSize":"[^"]*[^2]pt/.test(JSON.stringify(m.attrs ?? {})))])).toEqual([['Drop', false], ['ped', false]]);
    expect(back.child(1).textContent).toBe('a\tb');
  });
});
