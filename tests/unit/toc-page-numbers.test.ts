// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// An index that deliberately shows no page numbers: Word's TOC \n, an ODF entry template
// naming no <text:index-entry-page-number/>.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };

const docx = (instr: string) => zipSync({
  'word/document.xml': strToU8(`<?xml version="1.0"?>
<w:document xmlns:w="${W}"><w:body>
  <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter</w:t></w:r></w:p>
  <w:p>
    <w:r><w:fldChar w:fldCharType="begin"/></w:r>
    <w:r><w:instrText xml:space="preserve">${instr}</w:instrText></w:r>
    <w:r><w:fldChar w:fldCharType="separate"/></w:r>
    <w:r><w:t>Chapter</w:t></w:r>
    <w:r><w:fldChar w:fldCharType="end"/></w:r>
  </w:p>
</w:body></w:document>`),
});

const toc = (doc: any) => doc.content.content.find((n: any) => n.type === 'tableOfContents');

describe('an index without page numbers', () => {
  it('reads Word\'s \\n switch', () => {
    expect(toc(importDocx(docx(' TOC \\h \\z \\n \\o "1-3" '))).attrs.pageNumbers).toBe(false);
    expect(toc(importDocx(docx(' TOC \\h \\z \\o "1-3" '))).attrs.pageNumbers).not.toBe(false);
  });

  it('round-trips through DOCX', async () => {
    const res: any = importDocx(docx(' TOC \\h \\z \\n \\o "1-3" '));
    const back: any = importDocx(await buildDocx(res.content, MARGINS, 'portrait'));
    expect(toc(back).attrs.pageNumbers).toBe(false);
  });

  it('round-trips through ODF as an entry template with no page number', async () => {
    const res: any = importDocx(docx(' TOC \\h \\z \\n \\o "1-3" '));
    const bytes = await buildOdt(res.content, MARGINS, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toContain('<text:table-of-content-entry-template');
    expect(xml).not.toContain('<text:index-entry-page-number/>');
    expect(toc(importOdt(bytes)).attrs.pageNumbers).toBe(false);
  });

  it('keeps the page numbers of an ordinary index', async () => {
    const res: any = importDocx(docx(' TOC \\h \\z \\o "1-3" '));
    const bytes = await buildOdt(res.content, MARGINS, 'portrait');
    expect(strFromU8(unzipSync(bytes)['content.xml'])).toContain('<text:index-entry-page-number/>');
    expect(toc(importOdt(bytes)).attrs.pageNumbers).not.toBe(false);
  });
});

// Word knows the levels 1 to 9: a field with any other loses the whole contents on an update.
describe('the field of an index in DOCX', () => {
  const rows = [{ text: 'Chapter', level: 1, page: 1 }];
  const index = (attrs: object) => ({ type: 'doc', content: [
    { type: 'tableOfContents', attrs: { index: 'toc', title: '', entries: rows, ...attrs } },
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Chapter' }] },
  ] });
  const save = async (content: any, compat: string[] = []) => {
    const bytes = await buildDocx(content, MARGINS, 'portrait', ...Array(22).fill(undefined) as [], compat as never);
    const files = unzipSync(bytes), body = strFromU8(files['word/document.xml']);
    return { bytes, files, instr: /<w:instrText[^>]*>([^<]*)/.exec(body)![1].trim().replaceAll('&quot;', '"'),
      asks: [body.includes('w:dirty'), strFromU8(files['word/settings.xml']).includes('w:updateFields')] };
  };
  const reopen = (bytes: Uint8Array) => toc(importDocx(bytes)).attrs;

  it.each([
    [{ maxLevel: 10 }, 'TOC \\h \\o "1-9" \\u', { maxLevel: 10 }],
    [{ maxLevel: 4 }, 'TOC \\h \\o "1-4" \\u', { maxLevel: 4 }],
    [{ maxLevel: 10, pageNumbers: false }, 'TOC \\h \\o "1-9" \\n 1-9 \\u', { maxLevel: 10, pageNumbers: false }],
    [{ maxLevel: 10, pagelessLevels: [9, 10] }, 'TOC \\h \\o "1-9" \\n 9-9 \\u', { maxLevel: 10, pagelessLevels: [9, 10] }],
    [{ maxLevel: 10, pagelessLevels: [10] }, 'TOC \\h \\o "1-9" \\u', { maxLevel: 10 }],
    [{ maxLevel: 3, sourceStyles: [{ style: 'Legend', level: 10 }] }, 'TOC \\h \\o "1-3" \\t "Legend,9" \\u', { sourceStyles: [{ style: 'Legend', level: 9 }] }],
  ])('writes the levels Word has for %j', async (attrs, instr, back) => {
    const saved = await save(index(attrs));
    expect(saved.instr).toBe(instr);
    expect(reopen(saved.bytes)).toMatchObject(back);
  });

  it('reads a file with the level 10 as before and writes it right', async () => {
    const old: any = importDocx(docx(' TOC \\h \\o "1-10" \\n 1-10 '));
    expect(toc(old).attrs).toMatchObject({ maxLevel: 10, pageNumbers: false });
    expect((await save(old.content)).instr).toBe('TOC \\o "1-9" \\h \\n 1-9');
  });

  it("separates styles as the file's lists do", async () => {
    const attrs = { maxLevel: 3, sourceStyles: [{ style: 'Legend', level: 1 }, { style: 'Note', level: 2 }] };
    expect((await save(index(attrs), ['listSeparator=;'])).instr).toBe('TOC \\h \\o "1-3" \\t "Legend;1;Note;2" \\u');
  });

  it('asks for an update on opening only without finished rows', async () => {
    for (const kind of ['toc', 'figures', 'alphabetical', 'bibliography']) expect((await save(index({ index: kind }))).asks).toEqual([false, false]);
    for (const entries of [null, [], [{ text: 'Chapter', level: 1 }]]) expect((await save(index({ entries }))).asks).toEqual([true, true]);
  });

  it("keeps a file's own request, but not the one older versions made for every index", async () => {
    const saved = await save(index({}));
    const asking = (dirty: boolean) => zipSync({ ...saved.files,
      'word/settings.xml': strToU8(strFromU8(saved.files['word/settings.xml']).replace(/(<w:settings\b[^>]*>)/, '$1<w:updateFields/>')),
      'word/document.xml': strToU8(strFromU8(saved.files['word/document.xml']).replace('w:fldCharType="begin"', `w:fldCharType="begin"${dirty ? ' w:dirty="true"' : ''}`)) });
    for (const dirty of [false, true]) {
      const res: any = importDocx(asking(dirty));
      expect((await save(res.content, res.docxCompat)).asks).toEqual([false, !dirty]);
    }
  });
});
