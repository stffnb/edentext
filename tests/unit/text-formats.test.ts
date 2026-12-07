import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser, DOMSerializer, Node as PMNode } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { localPastedHtml } from '../../src/lib/editor/paste';
import { textFileContent } from '../../src/lib/import/textFormats';
import { unsupportedType, textFormatOf } from '../../src/lib/import/fileType';
import { htmlDocument, markdown, plainText, selfContainedSerializer, type HtmlLook } from '../../src/lib/export/textExport';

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
    let start = 0;
    doc.descendants((n) => { if (n.type.name === 'orderedList' && !start) start = n.attrs.start; });
    expect(start).toBe(1);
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

  it('still names the formats it cannot open', () => {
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
    expect(html).not.toMatch(/var\(|data-|class=/);
    expect(html).toMatch(/<ul>[\s\S]*<ol[\s\S]*<table/);
    expect(outline(open(utf8(html), 'back.html'))).toEqual(outline(doc));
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
    const doc = fromHtml(`<p data-indent="1.25">in <span style="font-family: 'Courier New'; color: #010203; font-size: 14pt">mono</span></p><ul><li><p>item</p></li></ul>`);
    const html = copy(doc);
    const foreign = html.replace(/ data-pm-style="[^"]*"/g, '');
    expect(foreign).not.toMatch(/var\(|--[a-z]/);
    expect(foreign).toMatch(/margin-left: 35\.43pt/);
    expect(foreign).toMatch(/font-size: 14pt/);
    expect(fromHtml(localPastedHtml(html)).eq(doc)).toBe(true);
  });

  it('carries list markers and table cells in its plain text', () => {
    const doc = fromHtml('<ol><li><p>a</p></li><li><p>b</p></li></ol><table><tr><td><p>x</p></td><td><p>y</p></td></tr></table>');
    expect(plainText(doc.content)).toBe('1.\ta\n2.\tb\nx\ty');
    // Text within one paragraph is that text, without the marker.
    expect(plainText(doc.slice(3, 4, true).content)).toBe('a');
    expect(plainText(doc.slice(3, 4).content)).toBe('a');
  });
});
