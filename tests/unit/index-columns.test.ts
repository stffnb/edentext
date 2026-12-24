// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An alphabetical index in columns: Word opens the INDEX field in the paragraph that ends
// the section before and caches its rows in a multi-column section of their own.
import { describe, it, expect } from 'vitest';
import { strFromU8, unzipSync, zipSync, strToU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };
const sect = (cols: string) =>
  `<w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="11900" w:h="16840"/><w:pgMar w:top="1418" w:right="1134" w:bottom="1134" w:left="1418"/>${cols}</w:sectPr>`;
const row = (style: string, text: string, page?: string) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="4304"/></w:tabs></w:pPr>`
  + `<w:r><w:t>${text}</w:t></w:r>${page ? `<w:r><w:tab/><w:t>${page}</w:t></w:r>` : ''}</w:p>`;

const docxWith = (indexCols: string) => zipSync({
  'word/document.xml': strToU8(`<?xml version="1.0"?>
<w:document xmlns:w="${W}"><w:body>
  <w:p><w:r><w:t>Index</w:t></w:r></w:p>
  <w:p><w:pPr>${sect('<w:cols w:space="708"/>')}</w:pPr>
    <w:r><w:fldChar w:fldCharType="begin"/></w:r>
    <w:r><w:instrText xml:space="preserve"> INDEX \\e "</w:instrText></w:r><w:r><w:tab/><w:instrText xml:space="preserve">" \\c "2" \\z "1031" </w:instrText></w:r>
    <w:r><w:fldChar w:fldCharType="separate"/></w:r>
  </w:p>
  ${row('Index1', 'Alpha', '3')}
  ${row('Index1', 'Beta')}
  ${row('Index2', 'gamma', '5')}
  <w:p><w:pPr>${sect(indexCols)}</w:pPr></w:p>
  <w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>
  <w:p><w:r><w:t>After</w:t></w:r></w:p>
  ${sect('<w:cols w:space="708"/>')}
</w:body></w:document>`),
  'word/styles.xml': strToU8(`<?xml version="1.0"?>
<w:styles xmlns:w="${W}">
  <w:style w:type="paragraph" w:styleId="Index1"><w:name w:val="index 1"/><w:pPr><w:ind w:left="220" w:hanging="220"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Index2"><w:name w:val="index 2"/><w:pPr><w:ind w:left="440" w:hanging="220"/></w:pPr></w:style>
</w:styles>`),
});

const docx = docxWith('<w:cols w:num="2" w:space="720"/>');

const indexOf = (doc: any) => doc.content.content.find((n: any) => n.type === 'tableOfContents');

describe('an index in columns', () => {
  it('keeps the rows Word caches past the section break it opens in', () => {
    const { attrs } = indexOf(importDocx(docx));
    expect(attrs.index).toBe('alphabetical');
    // Beta heads its subentry and lists no page of its own.
    expect(attrs.entries).toEqual([
      { text: 'Alpha', level: 1, page: 3 },
      { text: 'Beta', level: 1, page: 1, pages: [] },
      { text: 'gamma', level: 2, page: 5 },
    ]);
    expect(attrs.columns).toBe(2);
    expect(attrs.columnGapCm).toBeCloseTo(1.27, 2);
    expect(attrs.levelStyles?.slice(0, 2)).toEqual(['Index 1', 'Index 2']);
  });

  it('keeps its columns through DOCX and ODF', async () => {
    const doc: any = importDocx(docx).content;
    for (const back of [
      importDocx(await buildDocx(doc, MARGINS, 'portrait')),
      importOdt(await buildOdt(doc, MARGINS, 'portrait')),
    ]) {
      const { attrs } = indexOf(back);
      expect(attrs.columns).toBe(2);
      expect(attrs.columnGapCm).toBeCloseTo(1.27, 2);
      expect(attrs.entries).toEqual(indexOf(importDocx(docx)).attrs.entries);
    }
  });

  it('keeps columns of unequal width', async () => {
    const own = { top: 2.5, bottom: 2, left: 2.5, right: 2 }; // the file's, 9348 twips of text
    const doc: any = importDocx(docxWith('<w:cols w:num="2" w:equalWidth="0"><w:col w:w="3000" w:space="720"/><w:col w:w="5628"/></w:cols>')).content;
    for (const back of [importDocx(await buildDocx(doc, own, 'portrait')), importOdt(await buildOdt(doc, own, 'portrait'))]) {
      const [, ...sizes] = indexOf(back).attrs.columnWidths.split(' ').map(Number);
      [3000, 720, 5628].forEach((w, i) => expect(Math.abs(sizes[i] - w)).toBeLessThanOrEqual(5));
    }
  });
});

describe('the title of an ODT index', () => {
  const save = (r: any) => (buildOdt as any)(r.content, ...Array(5).fill(undefined), r.styles);
  const toc = { type: 'doc', content: [{ type: 'tableOfContents', attrs: { title: 'Contents', entries: [] } }, { type: 'paragraph' }] };

  it('keeps the paragraph style its file gives it, in both formats', async () => {
    const files = unzipSync(await save({ content: toc }));
    expect(indexOf(importOdt(zipSync(files))).attrs.titleStyle).toBeUndefined();
    const own = '<style:style style:name="Contents_20_Heading" style:display-name="Contents Heading" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-size="20pt" fo:color="#225588"/></style:style>';
    files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace(/<style:style style:name="Contents_20_Heading"[\s\S]*?<\/style:style>/, ''));
    files['styles.xml'] = strToU8(strFromU8(files['styles.xml']).replace('</office:styles>', `${own}</office:styles>`));
    let r: any = importOdt(zipSync(files));
    for (let i = 0; i < 2; i++) {
      expect(indexOf(r).attrs).toMatchObject({ title: 'Contents', titleStyle: 'Contents Heading' });
      expect(r.styles.paragraph['Contents Heading'].text).toMatchObject({ color: '#225588' });
      const saved = unzipSync(await save(r));
      expect(strFromU8(saved['content.xml'])).toMatch(/<text:index-title [^>]*><text:p text:style-name="Contents_20_Heading">/);
      expect(strFromU8(saved['content.xml'])).not.toContain('style:name="Contents_20_Heading"');
      r = importOdt(zipSync(saved));
    }
    const docx = unzipSync(await (buildDocx as any)(r.content, ...Array(5).fill(undefined), r.styles));
    const id = /w:styleId="([^"]*)"[^>]*><w:name w:val="Contents Heading"/.exec(strFromU8(docx['word/styles.xml']))![1];
    expect(strFromU8(docx['word/document.xml'])).toMatch(new RegExp(`<w:pStyle w:val="${id}"/>(?:(?!</w:p>).)*Contents<`));
  });
});
