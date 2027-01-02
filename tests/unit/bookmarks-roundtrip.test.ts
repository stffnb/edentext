// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { hasXmllint, validateDocx, validateOdt } from '../schemaValidate';
import { bookmarks } from '../../src/lib/editor/extensions/bookmark';

type N = { type: string; attrs?: any; content?: N[]; marks?: any[]; text?: string };

const bm = (text: string, name: string): N => ({ type: 'text', text, marks: [{ type: 'bookmark', attrs: { name } }] });
const ref = (name: string, format: 'text' | 'page', text: string): N =>
  ({ type: 'crossRef', attrs: { name, format, text } });

const doc: N = {
  type: 'doc',
  content: [
    { type: 'paragraph', attrs: {}, content: [{ type: 'text', text: 'Figure ' }, bm('Figure 1', 'Fig1'), { type: 'text', text: ' – a caption' }] },
    {
      type: 'paragraph',
      attrs: {},
      content: [
        { type: 'text', text: 'See ' },
        ref('Fig1', 'text', 'Figure 1'),
        { type: 'text', text: ' on page ' },
        ref('Fig1', 'page', '1'),
        { type: 'text', text: ' or ' },
        { type: 'text', text: 'jump', marks: [{ type: 'link', attrs: { href: '#Fig1' } }] },
        { type: 'text', text: '.' },
      ],
    },
  ],
};

function walk(node: N, type: string, out: N[] = []): N[] {
  if (node.type === type) out.push(node);
  for (const c of node.content ?? []) walk(c, type, out);
  return out;
}
const texts = (node: N) => walk(node, 'text');
const markAttrs = (n: N, type: string) => (n.marks ?? []).find((m: any) => m.type === type)?.attrs;

describe('bookmarks and cross-references round trip', () => {
  it('writes ODF bookmarks and reads them back', async () => {
    const bytes = await buildOdt(doc as any, DEFAULT_MARGINS, 'portrait');
    const content = strFromU8(unzipSync(bytes)['content.xml']);

    expect(content).toContain('<text:bookmark-start text:name="Fig1"/>');
    expect(content).toContain('<text:bookmark-end text:name="Fig1"/>');
    expect(content).toContain('<text:bookmark-ref text:reference-format="text" text:ref-name="Fig1">Figure 1</text:bookmark-ref>');
    expect(content).toContain('<text:bookmark-ref text:reference-format="page" text:ref-name="Fig1">1</text:bookmark-ref>');
    expect(content).not.toMatch(/[-]/);

    const back = importOdt(bytes).content as unknown as N;
    expect(texts(back).find((t) => t.text === 'Figure 1' && markAttrs(t, 'bookmark'))?.marks?.[0].attrs.name).toBe('Fig1');
    expect(walk(back, 'crossRef').map((r) => [r.attrs.name, r.attrs.format, r.attrs.text])).toEqual([
      ['Fig1', 'text', 'Figure 1'],
      ['Fig1', 'page', '1'],
    ]);
    expect(texts(back).some((t) => markAttrs(t, 'link')?.href === '#Fig1')).toBe(true);
  });

  it('writes DOCX bookmarks and reads them back', async () => {
    const bytes = await buildDocx(doc as any, DEFAULT_MARGINS, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);

    expect(xml).toContain('w:name="Fig1"');
    expect(xml).toContain('<w:bookmarkEnd');
    expect(xml).toMatch(/w:instr=" ?REF Fig1 \\h ?"/);
    expect(xml).toMatch(/w:instr=" ?PAGEREF Fig1 \\h ?"/);
    expect(xml).toContain('w:anchor="Fig1"');

    const back = importDocx(bytes).content as unknown as N;
    expect(texts(back).find((t) => t.text === 'Figure 1' && markAttrs(t, 'bookmark'))?.marks?.[0].attrs.name).toBe('Fig1');
    expect(walk(back, 'crossRef').map((r) => [r.attrs.name, r.attrs.format, r.attrs.text])).toEqual([
      ['Fig1', 'text', 'Figure 1'],
      ['Fig1', 'page', '1'],
    ]);
    expect(texts(back).some((t) => markAttrs(t, 'link')?.href === '#Fig1')).toBe(true);
  });

  // One range over several paragraphs, an empty one among them, is one bookmark in both
  // formats and comes back as one range, whatever the text around it — a picture inside
  // it and a page break before its last paragraph included.
  const para = (...content: N[]): N => ({ type: 'paragraph', attrs: {}, content });
  const pic = { type: 'image', attrs: { src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC', width: 10, height: 10 },
    marks: [{ type: 'bookmark', attrs: { name: 'Span' } }] };
  const spanning: N = {
    type: 'doc',
    content: [
      para({ type: 'text', text: 'Before ' }, bm('one', 'Span')),
      para(bm('two', 'Span'), pic),
      { type: 'paragraph', attrs: {} },
      { ...para(pic, bm('three', 'Span'), { type: 'text', text: ' after' }), attrs: { breakBefore: 'page' } },
      para({ type: 'text', text: 'See ' }, ref('Span', 'text', 'one two three')),
    ],
  };
  const schema = getSchema(extensions);
  it.each([
    ['ODF', () => buildOdt(spanning as any, DEFAULT_MARGINS, 'portrait'), 'content.xml', /<text:bookmark-start text:name="Span"\/>/g, /<text:bookmark-end text:name="Span"\/>/g, importOdt],
    ['DOCX', () => buildDocx(spanning as any, DEFAULT_MARGINS, 'portrait'), 'word/document.xml', /<w:bookmarkStart [^>]*w:name="Span"/g, /<w:bookmarkEnd /g, importDocx],
  ] as const)('writes a range across paragraphs once through %s', async (_f, build, part, start, end, read) => {
    const bytes = await build();
    const xml = strFromU8(unzipSync(bytes)[part]);
    expect(xml.match(start)?.length).toBe(1);
    expect(xml.match(end)?.length).toBe(1);
    const back = PMNode.fromJSON(schema, (read as (b: Uint8Array) => { content: unknown })(bytes).content);
    expect(bookmarks(back).map((b) => [b.name, b.text])).toEqual([['Span', 'one two three']]);
  });

  // A caption's bookmark closes after its number field: the field is in the range, or a
  // reference to it reads "Figure " without the number.
  const seqMark = [{ type: 'bookmark', attrs: { name: 'Cap' } }];
  const caption: N = {
    type: 'doc',
    content: [para(bm('Figure ', 'Cap'), { type: 'sequenceField', attrs: { category: 'figure', number: 1 }, marks: seqMark }, { type: 'text', text: ': a map' })],
  };
  it.each([
    ['ODF', async () => {
      // The ODF export brackets text runs only, so the file is LibreOffice's shape by hand.
      const files = unzipSync(await buildOdt(caption as any, DEFAULT_MARGINS, 'portrait'));
      const xml = strFromU8(files['content.xml']).replace(/(<text:bookmark-end text:name="Cap"\/>)(.*?<\/text:sequence>)/, '$2$1');
      expect(xml).toMatch(/<\/text:sequence>(<\/text:span>)?<text:bookmark-end/);
      return zipSync({ ...files, 'content.xml': strToU8(xml) });
    }, importOdt],
    ['DOCX', () => buildDocx(caption as any, DEFAULT_MARGINS, 'portrait'), importDocx],
  ] as const)('keeps a field inside a bookmark through %s', async (_f, build, read) => {
    const back = PMNode.fromJSON(schema, (read as (b: Uint8Array) => { content: unknown })(await build()).content);
    expect(bookmarks(back).map((b) => [b.name, b.text])).toEqual([['Cap', 'Figure 1']]);
  });
});

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const EDGE_ATOMS: N[] = [
  { type: 'placeholderField', attrs: { text: 'Name' } }, { type: 'docInfoField', attrs: { kind: 'title', text: 'T' } },
  { type: 'variableField', attrs: { name: 'v', text: 'V' } }, { type: 'mergeField', attrs: { name: 'City' } },
  { type: 'contentControl', attrs: { kind: 'checkbox' } }, { type: 'contentControl', attrs: { kind: 'text', text: 'abc' } },
  { type: 'sequenceField', attrs: { category: 'figure', number: 1 } }, { type: 'bibliographyEntry', attrs: { identifier: 'M1', text: '[M1]' } },
  { type: 'crossRef', attrs: { name: 'other', text: 'see' } }, { type: 'formula', attrs: { latex: 'a+b' } },
  { type: 'image', attrs: { src: PNG, width: 20, height: 20 } }, { type: 'pageNumber' },
  { type: 'dateTimeField', attrs: { kind: 'date', format: 'iso', value: '2026-08-16T10:30:00' } }, { type: 'ruby', attrs: { base: 'B', text: 'r' } },
  { type: 'indexEntry', attrs: { term: 'T' } }, { type: 'hardBreak' }, { type: 'text', text: '\t' },
  { type: 'conditionalText', attrs: { condition: 'v == "1"', then: 'yes', else: 'no', text: 'no' } },
];
const RECORD = { id: 'r1', author: 'A', date: '2026-05-06T07:08:09' };
const RANGES: Record<string, N> = {
  bookmark: { type: 'bookmark', attrs: { name: 'B1' } }, comment: { type: 'comment', attrs: { ...RECORD, text: 'Check' } },
  insertion: { type: 'insertion', attrs: RECORD }, deletion: { type: 'deletion', attrs: RECORD },
  link: { type: 'link', attrs: { href: 'https://example.org/' } },
  formatChange: { type: 'formatChange', attrs: { ...RECORD, old: [{ type: 'bold' }] } },
};

describe.each([
  ['ODT', buildOdt, importOdt, 'content.xml', /<text:a /g],
  ['DOCX', buildDocx, importDocx, 'word/document.xml', /<w:hyperlink /g],
] as const)('a range that opens or closes on a field, picture or formula, %s', (format, build, read, part, links) => {
  const trip = async (d: N) => read(await build(d as any, DEFAULT_MARGINS));
  // What a reader sees as one link is one in the file: a break, a field and bold in it do not part it.
  it.each(['the text', 'a text box'])('writes a link over text, breaks and fields once in %s', async (place) => {
    const link = (title: string) => ({ type: 'link', attrs: { href: 'https://example.org/', title } });
    const inside = [{ type: 'text', text: 'one' }, { type: 'hardBreak' }, { type: 'text', text: 'two', marks: [{ type: 'bold' }] },
      { type: 'docInfoField', attrs: { kind: 'title', text: 'T' } }, { type: 'pageNumber' }, { type: 'formula', attrs: { latex: 'a+b' } }];
    const over = (title: string) => inside.map((n) => ({ ...n, marks: [link(title), ...(n.marks ?? [])] }));
    const line: N = { type: 'paragraph', content: [...over('A'), ...over('B'), { type: 'text', text: ' after' }] };
    const box = { type: 'textBox', attrs: { width: 280, height: 96 }, content: [line] };
    const bytes = await build({ type: 'doc', content: [place === 'the text' ? line : { type: 'paragraph', content: [box] }] } as any, DEFAULT_MARGINS);
    expect(strFromU8(unzipSync(bytes)[part]).match(links)).toHaveLength(2);
    const back = read(bytes).content as unknown as N, p = walk(back, 'paragraph').find((n) => walk(n, 'hardBreak').length && !walk(n, 'textBox').length)!;
    expect(p.content!.map((n) => [n.text ?? n.type, markAttrs(n, 'link')?.title, markAttrs(n, 'link')?.plain ?? false])).toEqual(
      [...['A', 'B'].flatMap((t) => inside.map((n) => [n.text ?? n.type, t, false])), [' after', undefined, false]]);
  });
  // Neither file states a picture's former formatting, a .docx none of what has no run of its own.
  const unformatted = format === 'ODT' ? ['image'] : ['image', 'formula', 'indexEntry'];
  const kinds = (type: string) => Object.keys(RANGES).filter((k) => k !== 'formatChange' || !unformatted.includes(type));
  // All of them at once, in the text and in a box: the file is valid and the box keeps them too.
  it.each(Object.keys(RANGES))('writes a valid file with the %s on each, in a box as well', async (kind) => {
    const atoms = EDGE_ATOMS.filter((a) => kinds(a.type).includes(kind) && a.type !== 'image');
    const lines = (from: number): N[] => atoms.map((atom, i) => {
      const marks = [{ ...RANGES[kind], attrs: { ...RANGES[kind].attrs, ...(kind === 'bookmark' ? { name: `B${from + i}` } : kind === 'link' ? {} : { id: `r${from + i}` }) } }];
      return { type: 'paragraph', content: [{ type: 'text', text: 'pre ' }, { ...atom, marks }, { type: 'text', text: ' post' }] };
    });
    const box = { type: 'textBox', attrs: { width: 280, height: 96 }, content: lines(50) };
    const bytes = await build({ type: 'doc', content: [...lines(0), { type: 'paragraph', content: [box] }] } as any, DEFAULT_MARGINS);
    if (hasXmllint) expect((format === 'ODT' ? validateOdt : validateDocx)(unzipSync(bytes))).toEqual([]);
    const back = walk(read(bytes).content as unknown as N, 'textBox')[0].content!;
    expect(back.map((p) => p.content!.filter((n) => markAttrs(n, kind)).map((n) => n.text ?? n.type))).toEqual(atoms.map((a) => [a.text ?? a.type]));
  });
  it.each(EDGE_ATOMS.flatMap((atom) => kinds(atom.type).map((kind) => [kind, atom.type, atom] as const)))('keeps the %s on the %s', async (kind, type, atom) => {
    const marks = [RANGES[kind]], marked = { ...atom, marks }, word = { type: 'text', text: 'word', marks };
    for (const inside of [[marked, word], [word, marked], [marked]]) {
      const content = [{ type: 'text', text: 'pre ' }, ...inside, { type: 'text', text: ' post' }];
      const back = (await trip({ type: 'doc', content: [{ type: 'paragraph', content }] })).content as unknown as N;
      const covered = back.content![0].content!.filter((n) => markAttrs(n, kind)).map((n) => n.text ?? n.type);
      const given = inside.map((n) => n.text ?? type);
      // Two runs of text may come back as one.
      expect(type === 'text' ? [covered.join('')] : covered).toEqual(type === 'text' ? [given.join('')] : given);
    }
  });
});
