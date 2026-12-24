// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What the switches of a DOCX contents list: the same on an update here, in the file saved
// again and in an ODT, with the switches the editor does not have kept for the file.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { getSchema } from '@tiptap/core';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { extensions } from '../../src/lib/editor/extensions';
import { indexEntries } from '../../src/lib/editor/extensions/indexEntry';
import { indexSources, keepsRows } from '../../src/lib/editor/extensions/tableOfContents';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };
const schema = getSchema(extensions as never);

const style = (id: string, name: string, level?: number) =>
  `<w:style w:type="paragraph"${id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${id}"><w:name w:val="${name}"/>${level ? `<w:pPr><w:outlineLvl w:val="${level - 1}"/></w:pPr>` : ''}</w:style>`;
const STYLES = `<w:styles xmlns:w="${W}">${style('Normal', 'Normal')}${[1, 2, 3, 4].map((n) => style(`berschrift${n}`, `heading ${n}`, n)).join('')}`
  + `${style('X', 'X')}${style('Textkrper', 'Body Text')}${style('Appendix', 'Appendix', 1)}</w:styles>`;
const run = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
const p = (id: string, inner: string, ppr = '') => `<w:p><w:pPr>${id && `<w:pStyle w:val="${id}"/>`}${ppr}</w:pPr>${inner}</w:p>`;
const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
const field = (instr: string, result: string) => `${char('begin')}<w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>${char('separate')}${run(result)}${char('end')}`;
const mark = (code: string) => `${char('begin')}<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>${char('end')}`;
const file = (instr: string) => zipSync({
  'word/styles.xml': strToU8(STYLES),
  'word/document.xml': strToU8(`<w:document xmlns:w="${W}"><w:body>${p('', field(`TOC ${instr}`, 'One'))}${p('berschrift1', run('H1'))}`
    + `<w:bookmarkStart w:id="1" w:name="part"/>${p('berschrift2', run('H2'))}${p('berschrift3', run('H3'))}<w:bookmarkEnd w:id="1"/>${p('berschrift4', run('H4'))}`
    + `${p('X', run('Ex'))}${p('', mark('TC "Plain \\"q\\"" \\l 2') + run('Text ') + mark('TC Deep \\f a \\l 3') + mark('TC "Near" \\f a \\l "1" \\n'))}${p('Textkrper', run('Body'))}${p('Appendix', run('App'))}${p('', run('Direct'), '<w:outlineLvl w:val="1"/>')}`
    + `${p('', run('Figure ') + field('SEQ Figure \\* ARABIC', '1') + run(': View'))}</w:body></w:document>`),
});

const lists = (doc: any): string => {
  const attrs = doc.content.content.find((n: any) => n.type === 'tableOfContents').attrs, node = schema.nodeFromJSON(doc.content);
  return keepsRows(attrs, node) ? 'kept' : indexSources(node, attrs, undefined).map((s) => `${s.text} ${s.level}`).join(', ');
};
const save = (build: any, doc: any): Promise<Uint8Array> => build(doc.content, MARGINS, 'portrait', undefined, null, 'A4', doc.styles);
const instrOf = (bytes: Uint8Array) => /<w:instrText[^>]*>([^<]*)/.exec(strFromU8(unzipSync(bytes)['word/document.xml']))![1].trim().replaceAll('&quot;', '"');

describe('the switches of a contents', () => {
  it.each([
    // as opened, as saved, what an update lists; what it lists from an ODT, where that differs
    ['\\o "1-3" \\h \\z \\u', 'TOC \\h \\o "1-3" \\u \\z', 'H1 1, H2 2, H3 3, App 1, Direct 2'],
    ['\\o "1-3" \\h', 'TOC \\o "1-3" \\h', 'H1 1, H2 2, H3 3'],
    // what EdenText wrote for every level before it wrote \u
    ['\\h \\o "1-9"', 'TOC \\h \\o "1-9" \\u', 'H1 1, H2 2, H3 3, H4 4, App 1, Direct 2'],
    ['\\o "1-2" \\t "X,4"', 'TOC  \\o "1-2" \\t "X,4"', 'H1 1, H2 2, Ex 4'],
    ['\\o "2-3"', 'TOC  \\o "2-3"', 'H2 2, H3 3'],
    ['\\t "X,1"', 'TOC \\t "X,1"', 'Ex 1'],
    ['\\t "Überschrift 1;2;Textkörper;1"', 'TOC \\t "Überschrift 1,2,Textkörper,1"', 'H1 2, Body 1'],
    ['\\u \\n 2-2', 'TOC \\o "1-9" \\n 2-2 \\u', 'H1 1, H2 2, H3 3, H4 4, App 1, Direct 2'],
    ['\\o "1-3" \\b part', 'TOC  \\o "1-3" \\b "part"', 'H2 2, H3 3'],
    ['\\o "1-3" \\b gone', 'TOC  \\o "1-3" \\b "gone"', 'kept'],
    ['\\f a \\l "1-2"', 'TOC \\f "a" \\l "1-2"', 'Near 1'],
    ['\\f b', 'TOC \\f "b"', 'kept'],
    ['\\o "1-1" \\h \\f', 'TOC \\o "1-1" \\h \\f', 'H1 1, Plain "q" 2'],
    ['\\o "1-1" \\h \\f a', 'TOC \\o "1-1" \\h \\f "a"', 'H1 1, Deep 3, Near 1'],
    ['\\h \\l "2-3"', 'TOC \\h \\l "2-3"', 'Plain "q" 2'],
    ['\\o "1-1" \\w \\x \\p "-" \\s chapter \\d ":"', 'TOC  \\o "1-1" \\d ":" \\p "-" \\s "chapter" \\w \\x', 'H1 1'],
    ['\\h \\c "Figure" \\s chapter', 'TOC \\h \\c "Figure" \\s "chapter"', 'Figure 1: View 1'],
    ['\\h \\a "Figure"', 'TOC \\h \\a "Figure"', 'View 1'],
  ])('%s', async (opened, saved, listed, odt = listed) => {
    const doc = importDocx(file(opened)), bytes = await save(buildDocx, doc);
    expect(instrOf(bytes)).toBe(saved);
    expect(lists(doc)).toBe(listed);
    expect(lists(importDocx(bytes))).toBe(listed);
    expect(instrOf(await save(buildDocx, importDocx(bytes)))).toBe(saved);
    expect(lists(importOdt(await save(buildOdt, doc)))).toBe(odt);
  });

  it.each(['TOC \\h \\o "1-3"', 'TOC \\o "1-3"', 'TOC \\o "1-3" \\n 1-3'])('%s of an older file of this program lists every heading', async (instr) => {
    const files = unzipSync(await save(buildDocx, importDocx(file('\\o "1-3" \\h \\u'))));
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/TOC [^<]*/, `${instr} `));
    const doc = importDocx(zipSync(files));
    expect(lists(doc)).toBe('H1 1, H2 2, H3 3, App 1, Direct 2');
    expect(instrOf(await save(buildDocx, doc))).toContain('\\u');
  });

  it('go to ODT as the levels and styles of the index', async () => {
    const source = async (instr: string) => /<text:table-of-content-source([^>]*)>/.exec(strFromU8(unzipSync(await save(buildOdt, importDocx(file(instr))))['content.xml']))![1];
    expect(await source('\\o "1-2" \\u \\t "X,4"')).toBe(' text:outline-level="2" text:use-index-marks="false" text:use-index-source-styles="true"');
    expect(await source('\\t "X,4"')).toContain('text:use-outline-level="false"');
  });

  it('a list of captions in ODT names its rows whole, as the page has them', async () => {
    const format = async (instr: string) => /caption-sequence-format="([^"]*)"/.exec(strFromU8(unzipSync(await save(buildOdt, importDocx(file(instr))))['content.xml']))![1];
    expect(await format('\\c "Figure"')).toBe('text');
    expect(await format('\\a "Figure"')).toBe('caption');
  });
});

describe('the direction of a contents', () => {
  const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
  const bidi = '<w:bidi/>';
  const rows = (inRow: string, inStyle: string) => {
    const files = unzipSync(file('\\o "1-3"'));
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('<w:pPr>', `<w:pPr><w:pStyle w:val="TOC1"/>${inRow}`));
    files['word/styles.xml'] = strToU8(strFromU8(files['word/styles.xml']).replace('</w:styles>', `${style('TOC1', 'toc 1').replace('</w:style>', `<w:pPr>${inStyle}</w:pPr></w:style>`)}</w:styles>`));
    return importDocx(zipSync(files));
  };
  const contents = (doc: any) => doc.content.content.find((n: any) => n.type === 'tableOfContents').attrs;

  it.each([['its rows', bidi, ''], ['their style', '', bidi], ['neither', '', '']])('said by %s outlives both formats', async (_, inRow, inStyle) => {
    const doc = rows(inRow, inStyle), dir = inRow || inStyle ? 'rtl' : undefined;
    const docx = await save(buildDocx, doc), odt = await save(buildOdt, doc);
    expect([doc, importDocx(docx), importOdt(odt), importOdt(await save(buildOdt, importOdt(odt)))].map((d) => contents(d).dir ?? undefined)).toEqual([dir, dir, dir, dir]);
    // An update elsewhere makes the rows from their style alone.
    expect(/<w:style [^>]*w:styleId="TOC1".*?<\/w:style>/s.exec(part(docx, 'word/styles.xml'))![0].includes(bidi)).toBe(!!dir);
    expect(/<style:style style:name="Contents_20_1".*?<\/style:style>/s.exec(part(odt, 'styles.xml'))![0].includes('rl-tb')).toBe(!!dir);
  });
});

describe('marked entries of an ODT', () => {
  const opened = async (marks: string, source = 'use-index-marks="true"') => {
    const files = unzipSync(await save(buildOdt, importDocx(file('\\o "1-1" \\h'))));
    files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace('use-index-marks="false"', source).replace(/(<text:p\b[^>]*>)Body/, `$1${marks}`));
    return importOdt(zipSync(files));
  };
  const range = 'A <text:toc-mark-start text:id="m1" text:outline-level="2"/><text:span>wide<text:s/>word</text:span><text:toc-mark-end text:id="m1"/> here'
    + ' <text:alphabetical-index-mark-start text:id="m2" text:key1="Key"/>term<text:alphabetical-index-mark-end text:id="m2"/>';

  it('and of its keyword index keep the words they stand around', async () => {
    const doc: any = await opened(range), again: any = importOdt(await save(buildOdt, doc));
    for (const d of [doc, again, importDocx(await save(buildDocx, doc))]) {
      expect(lists(d)).toBe('H1 1, Plain "q" 2, wide word 2');
      const line = d.content.content.find((n: any) => n.content?.some((c: any) => c.text?.startsWith('A ')));
      expect(line.content.map((c: any) => c.text ?? '').join('')).toBe('A wide word here term');
      expect(line.content.find((c: any) => c.type === 'indexEntry').attrs).toMatchObject({ term: 'term', key1: 'Key' });
    }
  });

  it('are left out where the contents says so', async () => {
    expect(lists(await opened(range, 'use-index-marks="false"'))).toBe('H1 1');
  });
});

describe('the switches of a keyword index', () => {
  const index = (instr: string, row: string) => {
    const xe = [['Apple', ''], ['Bean', ' \\b \\r "pages"'], ['Zebra', ''], ['Author', ' \\f "a"']].map(([t, sw]) => mark(`XE "${t}"${sw}`));
    return importDocx(zipSync({ 'word/styles.xml': strToU8(STYLES), 'word/document.xml': strToU8(`<w:document xmlns:w="${W}"><w:body>${p('', field(instr, row))}${p('', run('One ') + xe[0])}`
      + `<w:bookmarkStart w:id="1" w:name="part"/>${p('', run('Two ') + xe[1] + xe[2])}<w:bookmarkEnd w:id="1"/>${p('', run('Three ') + xe[3])}</w:body></w:document>`) }));
  };
  const xes = (bytes: Uint8Array) => [...strFromU8(unzipSync(bytes)['word/document.xml']).matchAll(/<w:instrText[^>]*> (XE [^<]*?) </g)].map((m) => m[1].replaceAll('&quot;', '"'));
  const terms = (doc: any): string => {
    const attrs = doc.content.content.find((n: any) => n.type === 'tableOfContents').attrs;
    return indexEntries(schema.nodeFromJSON(doc.content), attrs.fieldSwitches ?? null).map((e) => e.term).join(', ');
  };

  it.each([
    // the field and its row as opened, the field as saved, what an update lists
    ['INDEX \\c "2" \\e "\t"', 'Apple\t1', 'INDEX \\c "2" \\e "\t"', 'Apple, Bean, Zebra'],
    ['INDEX', 'Apple, 1', 'INDEX \\c "1" \\e ", "', 'Apple, Bean, Zebra'],
    ['INDEX \\e " - " \\h "A" \\z "1031"', 'Apple - 1', 'INDEX \\c "1" \\e " - " \\h "A" \\z "1031"', 'Apple, Bean, Zebra'],
    ['INDEX \\e "\t" \\f a', 'Apple\t1', 'INDEX \\c "1" \\e "\t" \\f "a"', 'Author'],
    ['INDEX \\e "\t" \\b part', 'Apple\t1', 'INDEX \\c "1" \\e "\t" \\b "part"', 'Bean, Zebra'],
    ['INDEX \\e "\t" \\p a-m \\r', 'Apple\t1', 'INDEX \\c "1" \\e "\t" \\p "a-m" \\r', 'Apple, Bean'],
  ])('%s', async (opened, row, saved, listed) => {
    const doc: any = index(opened, row), bytes = await save(buildDocx, doc), odt = importOdt(await save(buildOdt, doc));
    for (const d of [doc, importDocx(bytes), odt]) {
      expect(terms(d)).toBe(listed);
      expect((d as any).content.content[0].attrs.entries).toMatchObject([{ text: 'Apple', page: 1 }]);
      const again = await save(buildDocx, d);
      expect(instrOf(again)).toBe(saved);
      expect(xes(again)).toEqual(['XE "Apple"', 'XE "Bean" \\b \\r "pages"', 'XE "Zebra"', 'XE "Author" \\f "a"']);
    }
  });
});
