// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser, DOMSerializer, Node as PMNode } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { localPastedHtml } from '../../src/lib/editor/paste';
import { textFileContent } from '../../src/lib/import/textFormats';
import { unsupportedType, textFormatOf } from '../../src/lib/import/fileType';
import { htmlDocument, markdown, plainText, selfContainedSerializer, type HtmlLook } from '../../src/lib/export/textExport';
import { importRtf } from '../../src/lib/import/rtf';
import { rtfDocument } from '../../src/lib/export/rtf';
import { epubPackage } from '../../src/lib/export/epub';
import { unzipSync, strFromU8 } from 'fflate';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { decimalOutline } from '../../src/lib/styles/outlineNumbering';
import { setStyleSheet, styleSheet } from '../../src/lib/styles/sheet.svelte';

const schema = getSchema(extensions);
const utf8 = (s: string) => new TextEncoder().encode(s);
const open = (bytes: Uint8Array, name: string) => {
  const format = textFormatOf(unsupportedType(bytes, name));
  if (!format) throw new Error(`not a text format: ${name}`);
  return PMNode.fromJSON(schema, textFileContent(bytes, format, schema));
};
const fromHtml = (html: string) => PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(html, 'text/html').body);
// A block outline: type (level/list kind), text and the marks on it, enough to compare two reads.
function outline(doc: PMNode): string[] {
  const out: string[] = [];
  doc.descendants((n, _p, parent) => {
    if (n.isTextblock) {
      const marks = new Set<string>();
      n.forEach((c) => c.marks.forEach((m) => marks.add(m.type.name === 'link' ? `link:${m.attrs.href}` : m.type.name)));
      out.push(`${parent!.type.name}/${n.type.name}${n.attrs.level ?? ''}:${n.textContent}${marks.size ? ` [${[...marks].sort().join(',')}]` : ''}`);
      return false;
    }
    return true;
  });
  return out;
}
const look: HtmlLook = {
  vars: (name) => ({ '--font-serif': "'Liberation Serif', serif", '--font-mono': "'Courier New', monospace" } as Record<string, string>)[name] ?? null,
  body: { fontFamily: "'Liberation Serif', serif", fontSize: '12pt' },
  headings: {},
};

const SAMPLE_MD = `# Title

Some **bold**, *italic*, ~~gone~~ and a [link](https://example.org/).

- one
- two
  1. nested
  2. more

3. three
4. four

| A | B |
|---|--:|
| 1 | 2 |
`;

describe('opening text, Markdown and HTML files', () => {
  it('reads text as a paragraph per line in its encoding, blank lines and tabs kept', () => {
    const utf16 = new Uint8Array([0xff, 0xfe, ...Array.from('ä\tb\n\nc').flatMap((ch) => [ch.charCodeAt(0), 0])]);
    expect(outline(open(utf16, 'a.txt'))).toEqual(['doc/paragraph:ä\tb', 'doc/paragraph:', 'doc/paragraph:c']);
    // Not UTF-8: Windows-1252, as an "ANSI" editor saved it.
    expect(outline(open(new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x80]), 'b.txt'))).toEqual(['doc/paragraph:Grüß€']);
  });

  it('reads Markdown headings, emphasis, links, nested lists, code and tables', () => {
    const doc = open(utf8(SAMPLE_MD + '\n> quoted\n\n```\n  x  = 1\n```\n'), 'n.md');
    expect(outline(doc)).toEqual([
      'doc/heading1:Title',
      'doc/paragraph:Some bold, italic, gone and a link. [bold,italic,link:https://example.org/,strike]',
      'listItem/paragraph:one', 'listItem/paragraph:two', 'listItem/paragraph:nested', 'listItem/paragraph:more',
      'listItem/paragraph:three', 'listItem/paragraph:four',
      'tableHeader/paragraph:A', 'tableHeader/paragraph:B', 'tableCell/paragraph:1', 'tableCell/paragraph:2',
      'doc/paragraph:quoted', 'doc/paragraph:  x  = 1 [textStyle]',
    ]);
    let start: unknown;
    doc.descendants((n) => { if (n.type.name === 'orderedList' && start === undefined) start = n.attrs.start; });
    expect(start).toBeNull();
    const lists: number[] = [];
    doc.forEach((n) => { if (n.type.name === 'orderedList') lists.push(n.attrs.start); });
    expect(lists).toEqual([3]);
    let quoteIndent = null;
    doc.forEach((n) => { if (n.textContent === 'quoted') quoteIndent = n.attrs.indent; });
    expect(quoteIndent).toBeGreaterThan(0);
  });

  it('reads an HTML page through the paste path, a font tag included', () => {
    const doc = open(utf8('<!doctype html><html><body><h2>T</h2><p><font face="Liberation Sans" color="#c9211e">red</font></p></body></html>'), 'p.html');
    expect(outline(doc)).toEqual(['doc/heading2:T', 'doc/paragraph:red [textStyle]']);
    const style = doc.child(1).firstChild!.marks[0].attrs;
    expect([style.fontFamily, style.color.toLowerCase()]).toEqual(['Liberation Sans', '#c9211e']);
  });

  const le = (s: string) => new Uint8Array([0xff, 0xfe, ...Array.from(s).flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  const be = (s: string) => new Uint8Array([0xfe, 0xff, ...Array.from(s).flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255])]);
  const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? Array.from(utf8(p)) : p)));
  it.each([
    ['a.txt', be('Grüße\r\nzwei'), ['doc/paragraph:Grüße', 'doc/paragraph:zwei']],
    ['a.md', le('# Ü\r\n\r\ntext'), ['doc/heading1:Ü', 'doc/paragraph:text']],
    ['fragment.html', le('<p>Ä</p>'), ['doc/paragraph:Ä']],
    ['bom.txt', bytes([0xef, 0xbb, 0xbf], 'bom\r\nx\r\n'), ['doc/paragraph:bom', 'doc/paragraph:x']],
    ['old-mac.txt', utf8('a\rb'), ['doc/paragraph:a', 'doc/paragraph:b']],
    ['cyrillic.html', bytes('<html><head><meta charset="windows-1251"></head><body><p>', [0xcf, 0xf0, 0xe8], '</p></body></html>'), ['doc/paragraph:При']],
    ['sjis.html', bytes('<html><head><meta http-equiv="Content-Type" content="text/html; charset=shift_jis"></head><p>', [0x93, 0xfa, 0x96, 0x7b], '</p>'), ['doc/paragraph:日本']],
    ['tags.txt', utf8('<p>stays text</p>'), ['doc/paragraph:<p>stays text</p>']],
    ['empty.md', utf8(''), ['doc/paragraph:']],
  ] as const)('opens %s in its encoding and kind', (name, data, want) => {
    expect(outline(open(data as Uint8Array, name))).toEqual(want);
  });

  it('tells RTF from plain text by its content', () => {
    expect(textFormatOf(unsupportedType(utf8('{\\rtf1 x}'), 'a.rtf'))).toBeNull();
    expect(unsupportedType(utf8('{\\rtf1 x}'), 'a.rtf')).toBe('rtf');
  });
});

describe('exporting text, Markdown and HTML', () => {
  const doc = open(utf8(SAMPLE_MD), 'n.md');

  it('writes plain text with list markers and tab-separated cells', () => {
    expect(plainText(doc.content).split('\n')).toEqual([
      'Title', 'Some bold, italic, gone and a link.',
      '•\tone', '•\ttwo', '\ta.\tnested', '\tb.\tmore', '3.\tthree', '4.\tfour', 'A\tB', '1\t2',
    ]);
  });

  it('writes Markdown that reads back as the same document', () => {
    expect(outline(open(utf8(markdown(doc.content)), 'back.md'))).toEqual(outline(doc));
  });

  it('writes one HTML file that needs no stylesheet and reads back as the same document', () => {
    const html = htmlDocument(doc, look, { title: 'T', lang: 'en-US', rtl: false });
    expect(html).not.toMatch(/var\(|data-(?!note-kind)|class=/);
    expect(html).toMatch(/<ul\b[\s\S]*<ol\b[\s\S]*<table/);
    expect(outline(open(utf8(html), 'back.html'))).toEqual(outline(doc));
  });

  // A note's anchor links to its text, which links back: read again, they are notes, not text.
  const notes = (d: PMNode) => {
    const out: string[] = [];
    d.descendants((n) => { if (n.type.name === 'noteRef' || n.type.name === 'note') out.push(`${n.type.name}:${n.attrs.kind}:${n.attrs.label ?? ''}:${n.attrs.text}:${n.textContent}`); });
    return out;
  };
  it.each([
    ['our own export', (d: PMNode) => htmlDocument(d, look, { title: 'T', lang: 'en', rtl: false })],
    ['a page with numbered notes and links back', () => '<p>Text<a href="#fn1" id="r1"><sup>1</sup></a> and<sup id="r2"><a href="#fn2">[2]</a></sup>.</p>'
      + '<section><hr><ol><li id="fn1"><p>First, <b>bold</b>.</p><p>Second. <a href="#r1">↩</a></p></li><li id="fn2"><a href="#r2">^</a> Other.</li></ol></section>'],
  ])('reads the notes of %s as notes', (_name, write) => {
    const doc = fromHtml(`<p>Text<sup data-note-ref="a" data-note-kind="footnote" data-text="1">1</sup> and<sup data-note-ref="b" data-note-kind="footnote" data-text="2">2</sup>.</p>
      <div data-notes="true"><div data-note-id="a" data-note-kind="footnote" data-note-num="1">First, <b>bold</b>.</div><div data-note-id="a" data-note-kind="footnote" data-note-num="">Second.</div>
      <div data-note-id="b" data-note-kind="footnote" data-note-num="2">Other.</div></div>`);
    const back = open(utf8(write(doc)), 'back.html');
    expect(outline(back)).toEqual(outline(doc));
    expect(notes(back)).toEqual(notes(doc));
    expect(back.lastChild!.type.name).toBe('noteSection');
  });

  it('keeps an endnote and a note with its own mark', () => {
    const doc = fromHtml(`<p>A<sup data-note-ref="e" data-note-kind="endnote" data-text="i">i</sup> B<sup data-note-ref="s" data-note-kind="footnote" data-text="*">*</sup></p>
      <div data-notes="true"><div data-note-id="e" data-note-kind="endnote" data-note-num="i">End.</div><div data-note-id="s" data-note-kind="footnote" data-note-label="*" data-note-num="*">Star.</div></div>`);
    const back = open(utf8(htmlDocument(doc, look, { title: 'T', lang: 'en', rtl: false })), 'back.html');
    expect(notes(back)).toEqual(notes(doc));
  });
});

describe('exporting RTF and EPUB', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
  const doc = fromHtml(`<h1>One</h1><p>Some <strong>bold</strong> text<sup data-note-ref="n1" data-note-kind="footnote" data-text="1">1</sup> and <a href="#later">a link on</a>.</p>
    <ul><li><p>item</p><ol><li><p>inner</p></li></ol></li></ul><h2>Part</h2><p><img src="${PNG}" alt="dot" width="40" height="40"></p>
    <h1>Two</h1><h2><span data-bookmark="later">Later</span></h2><table><tr><td><p>x</p></td><td><p>y</p></td></tr></table>
    <div data-notes="true"><div data-note-id="n1" data-note-kind="footnote" data-note-num="1">The note.</div></div>`);

  it('writes RTF whose groups balance and that holds every block, picture and note', () => {
    const rtf = rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' });
    // Every brace that is not escaped opens or closes a group, and they balance.
    let depth = 0;
    for (const m of rtf.matchAll(/\\[{}\\]|[{}]/g)) if (m[0] === '{') depth++; else if (m[0] === '}') { depth--; expect(depth).toBeGreaterThanOrEqual(0); }
    expect(depth).toBe(0);
    expect(rtf).toMatch(/^\{\\rtf1/);
    for (const text of ['One', 'bold', 'item', 'inner', 'Part', 'Two', 'x', 'y', 'The note.']) expect(rtf).toContain(text);
    expect(rtf).toMatch(/\\s1\\outlinelevel0/);
    expect(rtf).toMatch(/\{\\rtlch\\ab\\ltrch\\b bold\}/);
    expect(rtf).toMatch(/\\pngblip/);
    expect(rtf).toMatch(/\{\\footnote/);
    expect(rtf).toMatch(/\\ls1\\ilvl1/);
    expect(rtf).toMatch(/\\cellx\d+[\s\S]*\\row/);
    expect(rtf).toMatch(/\\paperw11906\\paperh16838/);
    expect(rtf).toMatch(/HYPERLINK \\\\l "later"[\s\S]*\\bkmkstart later\}Later\{\\\*\\bkmkend later/);
  });

  it('writes a valid EPUB 3 package with a chapter per level-1 heading', () => {
    const bytes = epubPackage(doc, look, { title: 'Book', lang: 'en', rtl: false, id: 'urn:uuid:1', modified: new Date(0) });
    // mimetype first and stored: its name at offset 30, its content right after.
    expect(strFromU8(bytes.slice(30, 38))).toBe('mimetype');
    expect(bytes[8] | (bytes[9] << 8)).toBe(0);
    expect(strFromU8(bytes.slice(38, 58))).toBe('application/epub+zip');
    const files = unzipSync(bytes);
    const container = strFromU8(files['META-INF/container.xml']);
    const opfPath = /full-path="([^"]+)"/.exec(container)![1];
    const opf = new DOMParser().parseFromString(strFromU8(files[opfPath]), 'application/xml');
    expect(opf.querySelector('parsererror')).toBeNull();
    const base = opfPath.replace(/[^/]+$/, '');
    const items = Array.from(opf.getElementsByTagName('item'));
    // Every manifest item is in the package, and every file but the container's is listed.
    for (const item of items) expect(files[base + item.getAttribute('href')]).toBeDefined();
    const listed = new Set(items.map((i) => base + i.getAttribute('href')));
    expect(Object.keys(files).filter((f) => f !== 'mimetype' && f !== opfPath && !f.startsWith('META-INF/') && !listed.has(f))).toEqual([]);
    expect(items.filter((i) => i.getAttribute('properties') === 'nav')).toHaveLength(1);
    expect(opf.getElementsByTagName('dc:language')[0].textContent).toBe('en');
    const spine = Array.from(opf.getElementsByTagName('itemref')).map((r) => items.find((i) => i.getAttribute('id') === r.getAttribute('idref'))!.getAttribute('href')!);
    expect(spine).toHaveLength(2);
    const pages = spine.map((href) => new DOMParser().parseFromString(strFromU8(files[base + href]), 'application/xhtml+xml'));
    for (const page of pages) expect(page.querySelector('parsererror')).toBeNull();
    expect(pages.map((p) => p.querySelector('h1')?.textContent)).toEqual(['One', 'Two']);
    // The picture is a file of the book; a link into the other chapter names its file.
    const img = pages[0].querySelector('img')!;
    expect(files[base + img.getAttribute('src')]).toBeDefined();
    expect(pages[0].querySelector('a[href$="#later"]')!.getAttribute('href')).toBe(`${spine[1]}#later`);
    // The footnote is an aside in the chapter of its reference.
    expect(pages.some((p) => p.querySelector('aside')?.textContent?.includes('The note.') && p.querySelector('a[href^="#note-"]'))).toBe(true);
    const nav = new DOMParser().parseFromString(strFromU8(files[base + 'nav.xhtml']), 'application/xhtml+xml');
    expect(nav.querySelector('parsererror')).toBeNull();
    expect(Array.from(nav.querySelectorAll('nav li > a')).map((a) => a.textContent)).toEqual(['One', 'Part', 'Two', 'Later']);
  });
});

describe('chapter numbers and indexes', () => {
  const sheet = { ...builtinStyleSheet(), outline: decimalOutline() };
  const numbered = { ...look, sheet };
  const text = (s: string, ...marks: unknown[]) => ({ type: 'text', text: s, ...(marks.length ? { marks } : {}) });
  const heading = (level: number, s: string) => ({ type: 'heading', attrs: { level }, content: [text(s)] });
  const cell = (...content: unknown[]) => ({ type: 'tableCell', content });
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'tableOfContents', attrs: { title: 'Contents', entries: [{ text: '1 Alpha', level: 1, page: 1 }, { text: '1.1 Beta', level: 2, page: 1 }] } },
    heading(1, 'Alpha'), heading(2, 'Beta'),
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }, heading(2, 'Listed')] }] },
    { type: 'table', content: [{ type: 'tableRow', content: [cell(heading(2, 'Cell'))] }] },
    { type: 'paragraph', content: [{ type: 'crossRef', attrs: { name: 'x', format: 'number', text: '1.1' } }] },
    heading(1, 'Gamma'),
  ] });
  const shown = ['Contents', '1 Alpha', '1.1 Beta', '1 Alpha', '1.1 Beta', 'Listed', '1.2 Cell', '1.1', '2 Gamma'];
  const lines = (d: PMNode) => outline(d).map((l) => l.replace(/^[^:]*:| \[.*$/g, '')).filter(Boolean);
  const html = htmlDocument(doc, numbered, { title: 'T', lang: 'en', rtl: false });

  it('are written once in HTML and Markdown, and once again after reading back', () => {
    expect(lines(open(utf8(html), 'a.html'))).toEqual(shown);
    expect(lines(open(utf8(markdown(doc.content, sheet)), 'a.md'))).toEqual(shown);
    expect(html).toContain('</span>Gamma</h1>');
  });

  it('lead from the index to its headings in HTML and Markdown, a repeated heading too', () => {
    const page = document.createElement('div');
    page.innerHTML = html.replace(/^[\s\S]*<body[^>]*>/, '');
    const targets = [...page.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')].map((a) => [a.textContent, page.querySelector(`[id="${a.getAttribute('href')!.slice(1)}"]`)?.closest('h1,h2')?.textContent]);
    expect(targets).toEqual([['1 Alpha', '1 Alpha'], ['1.1 Beta', '1.1 Beta']]);
    expect(markdown(doc.content, sheet)).toContain('[1 Alpha](#1-alpha)');
    const twice = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'tableOfContents', attrs: { entries: [{ text: 'Alpha', level: 1, page: 1 }, { text: 'Alpha', level: 1, page: 2 }], levelFormats: [{ para: {}, text: { italic: true } }] } }, heading(1, 'Alpha'), heading(1, 'Alpha')] });
    const md = markdown(twice.content, builtinStyleSheet());
    expect(md).toContain('(#alpha)');
    expect(md).toContain('(#alpha-1)');
    expect(md).toContain('*Alpha*');
  });

  it('keep the look of the index and lead to what its rows list in RTF', () => {
    const file = (bold: boolean) => {
      const styles: any = { ...sheet, paragraph: { ...sheet.paragraph, 'Heading 1': { name: 'Heading 1', parent: null, para: {}, text: { fontSizePt: 20, ...(bold ? { bold } : {}) } },
        Row: { name: 'Row', parent: null, para: { indent: 1 }, text: { fontSizePt: 9 } } } };
      const index = { ...doc.firstChild!.toJSON(), attrs: { ...doc.firstChild!.attrs, levelStyles: ['Row'], levelFormats: [null, { para: {}, text: { italic: true } }] } };
      const node = schema.nodeFromJSON({ type: 'doc', content: [index, ...doc.toJSON().content.slice(1)] });
      return { rtf: rtfDocument(node, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }, styles), html: htmlDocument(node, { ...look, sheet: styles }, { title: 'T', lang: 'en', rtl: false }) };
    };
    for (const bold of [true, false]) {
      const { rtf, html: page } = file(bold), line = (t: string) => rtf.split('\\par').find((l) => l.includes(t))!;
      expect([/\\b(?![a-z0-9])/.test(line('Contents')), /\\fs40/.test(line('Contents'))]).toEqual([bold, true]);
      expect(/<(strong|b)\b[^>]*>Contents/.test(page)).toBe(bold);
      expect(rtf).toMatch(/\\s1\d[^\n]*\\li567[^\n]*\\fs18[^\n]*1 Alpha/);
      expect(rtf).toMatch(/\\i\b[^\n]*1\.1 Beta/);
      const back = schema.nodeFromJSON(importRtf(utf8(rtf)).content), links: string[] = [], marks = new Map<string, string>();
      back.descendants((n) => n.marks.forEach((m) => {
        if (m.type.name === 'link') links.push(m.attrs.href.slice(1));
        if (m.type.name === 'bookmark') marks.set(m.attrs.name, n.text!);
      }));
      expect([...new Set(links)].map((l) => marks.get(l))).toEqual(['Alpha', 'Beta']);
    }
  });

  it('give way to the numbering of the document they go into', () => {
    const bare = ['Contents', '1 Alpha', '1.1 Beta', 'Alpha', 'Beta', 'Listed', 'Cell', '1.1', 'Gamma'];
    expect(lines(PMNode.fromJSON(schema, textFileContent(utf8(html), 'html', schema, sheet.outline)))).toEqual(bare);
    const before = styleSheet();
    try {
      setStyleSheet(sheet);
      expect(lines(fromHtml(localPastedHtml(html, { view: () => null })))).toEqual(bare);
    } finally { setStyleSheet(before); }
  });

  it('stand in an EPUB\'s headings, its navigation and its NCX', () => {
    const files = unzipSync(epubPackage(doc, numbered, { title: 'Book', lang: 'en', rtl: false }));
    const all = (name: RegExp) => Object.keys(files).filter((f) => name.test(f)).map((f) => strFromU8(files[f])).join('');
    expect(all(/chapter\d+\.xhtml$/).replace(/<[^>]*>/g, '')).toMatch(/1 Alpha[\s\S]*1\.1 Beta[\s\S]*2 Gamma/);
    expect(all(/nav\.xhtml$/)).toMatch(/>1 Alpha<[\s\S]*>1\.1 Beta<[\s\S]*>2 Gamma</);
    expect(all(/\.ncx$/)).toMatch(/>1 Alpha<[\s\S]*>1\.1 Beta<[\s\S]*>2 Gamma</);
  });
});

describe('the clipboard', () => {
  const page = document.createElement('div');
  const serializer = selfContainedSerializer(DOMSerializer.fromSchema(schema), () => page);
  const copy = (doc: PMNode) => {
    const host = document.createElement('div');
    host.appendChild(serializer.serializeFragment(doc.content, { document }));
    return host.innerHTML;
  };

  it('gives other applications resolved styles, and the editor its own copy back unchanged', () => {
    // Liberation Sans renders through a stack that leads with Arial: the copy still names it.
    const doc = fromHtml(`<p data-indent="1.25">in <span style="font-family: 'Courier New'; color: #010203; font-size: 14pt">mono</span> <span style="font-family: 'Liberation Sans'">sans</span></p><ul><li><p>item</p></li></ul>`);
    const html = copy(doc);
    const foreign = html.replace(/ data-pm-style="[^"]*"/g, '');
    expect(foreign).not.toMatch(/var\(|--[a-z]/);
    expect(foreign).toMatch(/margin-left: 35\.43pt/);
    expect(foreign).toMatch(/font-size: 14pt/);
    expect(fromHtml(localPastedHtml(html)).eq(doc)).toBe(true);
  });

  it('keeps a run format under every span mark around the text', () => {
    const formats = [
      { docxRunRaw: [{ n: 'noProof' }] }, { color: '#4472C4', docxRunRaw: [{ n: 'lang', a: { bidi: 'ar-SA' } }] },
      { lang: 'fr-FR' }, { hidden: true }, { caps: false }, { noUnderline: true }, { outline: true }, { kernFromPt: 14 }, { textScale: 150 },
      { textBorder: '1pt solid #FF0000' }, { fitTextWidth: 50, fitTextId: 5 }, { textCombine: 'none', textCombineId: 3 },
      { textRotation: 90, textRotationFit: false }, { textAnimation: 'lights' },
    ];
    const control = [{ k: 'k1', pr: '<w:tag w:val="t"/>', was: '1-abc' }];
    const around: { type: string; attrs: Record<string, unknown> }[][] = [
      [], [{ type: 'comment', attrs: { id: 'c1', text: 'note' } }], [{ type: 'bookmark', attrs: { name: 'b1' } }],
      [{ type: 'insertion', attrs: { id: 'i1' } }], [{ type: 'deletion', attrs: { id: 'd1' } }], [{ type: 'docxSdt', attrs: { docxSdt: JSON.stringify(control) } }],
    ];
    around.push(around.flat());
    const text = (attrs: object, marks: object[]) => ({ type: 'text', text: 'x', marks: [{ type: 'textStyle', attrs }, { type: 'underline', attrs: { lineColor: '#FF0000' } }, ...marks] });
    for (const attrs of formats) for (const marks of around) {
      const doc = PMNode.fromJSON(schema, { type: 'doc', content: [{ type: 'paragraph', content: [text(attrs, marks)] }] });
      const back = fromHtml(localPastedHtml(copy(doc)));
      expect(back.eq(doc), `${JSON.stringify(attrs)} under ${marks.map((m) => m.type)}: ${JSON.stringify(back.firstChild!.firstChild!.toJSON().marks)}`).toBe(true);
    }
  });

  it('carries list markers and table cells in its plain text', () => {
    const doc = fromHtml('<ol><li><p>a</p></li><li><p>b</p></li></ol><table><tr><td><p>x</p></td><td><p>y</p></td></tr></table>');
    expect(plainText(doc.content)).toBe('1.\ta\n2.\tb\nx\ty');
    // Text within one paragraph is that text, without the marker.
    expect(plainText(doc.slice(3, 4, true).content)).toBe('a');
    expect(plainText(doc.slice(3, 4).content)).toBe('a');
  });
});
