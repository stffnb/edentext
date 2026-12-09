// Every exporter of File ▸ Export (text, Markdown, HTML, RTF, EPUB) over the kitchen sink and
// the fuzz documents: nothing throws, no word the document shows is lost, the RTF's groups
// balance and read back, the EPUB is a well-formed package whose links and pictures resolve.
import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { unzipSync, strFromU8 } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { settledDoc } from '../../src/lib/editor/extensions/trackChanges';
import { htmlDocument, markdown, plainText, type HtmlLook } from '../../src/lib/export/textExport';
import { rtfDocument } from '../../src/lib/export/rtf';
import { epubPackage } from '../../src/lib/export/epub';
import { importRtf } from '../../src/lib/import/rtf';
import { textFileContent } from '../../src/lib/import/textFormats';
import { kitchenSinkDoc } from '../kitchenSink';
import { genDoc, mulberry32 } from '../fuzzDoc';
import { lostWords, shownText } from '../shownText';

type N = any;
const schema = getSchema(extensions);
const look: HtmlLook = { vars: () => null, body: { fontFamily: 'Liberation Serif', fontSize: '12pt' }, headings: {} };
const meta = { title: 'T', lang: 'en', rtl: false };
const page = { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };
const utf8 = (s: string) => new TextEncoder().encode(s);
const allText = (n: N): string => `${n.text ?? ''} ${(n.content ?? []).map(allText).join(' ')}`;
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
  }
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
  return out;
}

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
    expect(rtfDocument(doc, page, { title: 'T' })).toMatch(/Boxone ?\\?\w* ?Boxtwo|Boxone Boxtwo/);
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

  it('keeps a link to a bookmark named with a space working, within the window', () => {
    const html = new DOMParser().parseFromString(htmlDocument(doc, look, meta), 'text/html');
    expect(html.querySelector('a[href="#far_mark"]')?.textContent).toBe('see');
    expect(html.getElementById('far_mark')?.textContent).toBe('far');
    expect(html.querySelector('a[href^="https:"]')?.getAttribute('target')).toBe('_blank');
  });

  it('writes RTF that LibreOffice reads a note mark of its own from, and no half surrogate', () => {
    const rtf = rtfDocument(doc, page, { title: 'T' });
    expect(rtf).toMatch(/\{\\super \*\{\\footnote \*\\pard\\plain\\fs20 starred\}\}/);
    expect(rtf).toMatch(/half\\u-3\?pair emoji\\u-10179\?\\u-8704\?ok/);
    // Read back (as LibreOffice and Word write it, too): the mark is the note's label, not text.
    const back = schema.nodeFromJSON(importRtf(utf8(rtf)).content);
    const starred: N[] = [];
    back.descendants((n) => { if (n.type.name === 'note' && n.attrs.label) starred.push([n.attrs.label, n.textContent]); return true; });
    expect(starred).toEqual([['*', 'starred']]);
    expect(back.textContent).toMatch(/endnote star(?!\*)/);
  });
});
