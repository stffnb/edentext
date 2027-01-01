// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Headings through import and export: style sizes and bold, keep with next, lists on a heading.
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { builtinStyleSheet, resolveStyle } from '../../src/lib/styles/styleSheet';
import { decimalOutline } from '../../src/lib/styles/outlineNumbering';
import { headingNumbers } from '../../src/lib/editor/extensions/outline';
import { docxOf } from '../docxFixture';
import { docWith, openAndSave } from '../docxAudit';

type N = any;

const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
const odtOf = (styles: string, content: string) => zipSync({
  'styles.xml': strToU8(`<?xml version="1.0"?><office:document-styles ${NS}><office:styles>${styles}</office:styles></office:document-styles>`),
  'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NS}>${content}</office:document-content>`),
});
const NORMAL = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>';
const margins = { top: 2, bottom: 2, left: 2, right: 2 };

// LibreOffice defines heading styles relative to the Heading style ("130%"), so a
// percentage must resolve against the inherited size — otherwise the file's own size is
// dropped and the editor default silently overrides it.
describe('percentage font sizes in the ODF style chain', () => {
  const odtWithHeading = (base: string, size: string) => odtOf(`
   <style:default-style style:family="paragraph"><style:text-properties fo:font-size="12pt" fo:font-family="Liberation Serif"/></style:default-style>
   <style:style style:name="Standard" style:family="paragraph"/>
   <style:style style:name="Heading" style:family="paragraph" style:parent-style-name="Standard">
    <style:text-properties style:font-name="Liberation Sans" fo:font-size="${base}" fo:font-weight="bold"/>
   </style:style>
   <style:style style:name="Heading_20_1" style:family="paragraph" style:parent-style-name="Heading">
    <style:text-properties fo:font-size="${size}"/>
   </style:style>`,
  '<office:body><office:text><text:h text:style-name="Heading_20_1" text:outline-level="1">Kapitel</text:h></office:text></office:body>');

  // The size a heading renders at: from the imported style registry, since a named
  // style's formatting is no longer copied onto the block.
  const styleSizeOf = (base: string, size: string) =>
    importOdt(odtWithHeading(base, size)).styles.paragraph['Heading 1']?.text.fontSizePt;
  const markSizeOf = (base: string, size: string) => {
    const marks = (importOdt(odtWithHeading(base, size)).content.content?.[0] as N).content[0].marks ?? [];
    return marks.find((m: N) => m.type === 'textStyle')?.attrs?.fontSize;
  };

  it('resolves a percentage against the parent style', () => {
    expect(styleSizeOf('12pt', '150%')).toBe(18);
    expect(styleSizeOf('16pt', '125%')).toBe(20);
    expect(styleSizeOf('14pt', '130%')).toBe(18.2);
  });

  it('still reads absolute sizes', () => {
    expect(styleSizeOf('14pt', '24pt')).toBe(24);
  });

  it('leaves the block free of direct formatting either way', () => {
    expect(markSizeOf('12pt', '150%')).toBeUndefined();
    expect(markSizeOf('16pt', '125%')).toBeUndefined();
  });
});

// A document written by LibreOffice must come in looking exactly as it does there:
// its heading styles equal the editor defaults, so nothing lands as direct formatting.
describe('LibreOffice heading styles import unchanged', () => {
  const LO_SIZES = ['18pt', '16pt', '14pt', '13pt', '12pt'];
  const headingStyles = LO_SIZES.map(
    (size, i) => `<style:style style:name="Heading_20_${i + 1}" style:family="paragraph" style:parent-style-name="Heading">
     <style:paragraph-properties fo:margin-top="0.423cm" fo:margin-bottom="0.212cm"/>
     <style:text-properties fo:font-size="${size}"/></style:style>`,
  ).join('');
  const doc = importOdt(odtOf(`
   <style:default-style style:family="paragraph"><style:text-properties fo:font-size="12pt" fo:font-family="Liberation Serif"/></style:default-style>
   <style:style style:name="Standard" style:family="paragraph"/>
   <style:style style:name="Heading" style:family="paragraph" style:parent-style-name="Standard">
    <style:text-properties style:font-name="Liberation Sans" fo:font-weight="bold"/>
   </style:style>${headingStyles}`,
  `<office:body><office:text>${LO_SIZES.map((_, i) => `<text:h text:style-name="Heading_20_${i + 1}" text:outline-level="${i + 1}">H${i + 1}</text:h>`).join('')}</office:text></office:body>`)).content;

  it('keeps levels 1-5 without any direct formatting', () => {
    const blocks = (doc.content ?? []) as N[];
    expect(blocks.map((b) => b.type)).toEqual(Array(5).fill('heading'));
    expect(blocks.map((b) => b.attrs.level)).toEqual([1, 2, 3, 4, 5]);
    // No size mark (sizes match), no font mark (Liberation Sans is the heading default),
    // no spacing attrs (margins match) — the file renders as the editor's own heading style.
    expect(blocks.flatMap((b) => b.content[0].marks ?? [])).toEqual([]);
    expect(blocks.flatMap((b) => [b.attrs.spaceBefore, b.attrs.spaceAfter].filter((v) => v != null))).toEqual([]);
  });
});

// A heading in a table cell carries no style name: the level's style renders it, so the
// file's own definition of that style has to arrive even where no top-level block uses it,
// and under any other style the 9pt has to stay on the heading itself.
describe('a heading in a table cell', () => {
  const sizeOf = (res: N) => {
    const find = (n: N): N => n.type === 'heading' ? n : (n.content ?? []).map(find).find(Boolean);
    const h = find(res.content);
    const mark = h.content[0].marks?.find((m: N) => m.type === 'textStyle')?.attrs?.fontSize;
    return parseFloat(mark ?? h.attrs.fontSize ?? '') || res.styles.paragraph[`Heading ${h.attrs.level}`]?.text.fontSizePt;
  };
  const docx = (id: string, name: string) => importDocx(docxOf(`<w:tbl><w:tr><w:tc><w:p><w:pPr><w:pStyle w:val="${id}"/></w:pPr>`
    + '<w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>When, where</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:sectPr/>', {
    styles: NORMAL + `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>`
      + '<w:pPr><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>' }));
  const odt = (id: string, name: string) => importOdt(odtOf(`
    <style:default-style style:family="paragraph"><style:text-properties fo:font-size="12pt"/></style:default-style>
    <style:style style:name="Standard" style:family="paragraph"/>
    <style:style style:name="${id}" style:display-name="${name}" style:family="paragraph" style:parent-style-name="Standard">
     <style:text-properties fo:font-size="9pt"/></style:style>`,
  '<office:body><office:text><table:table xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><table:table-row><table:table-cell>'
    + `<text:h text:style-name="${id}" text:outline-level="3">When, where</text:h></table:table-cell></table:table-row></table:table></office:text></office:body>`));
  it.each([
    ['DOCX, the level\'s style', () => docx('Heading3', 'heading 3')],
    ['DOCX, a style of its own', () => docx('Dates', 'Dates')],
    ['ODT, the level\'s style', () => odt('Heading_20_3', 'Heading 3')],
    ['ODT, a style of its own', () => odt('Dates', 'Dates')],
  ])('renders at the file\'s size (%s)', (_name, load) => {
    expect(sizeOf(load())).toBe(9);
  });
});

// Body text given an outline level stays body text in a list and a cell, where its style's
// name is gone: nothing the level's style draws may show on it after a round trip.
describe('a heading under another style than its level\'s, in a list or a cell', () => {
  const sheet = structuredClone(builtinStyleSheet());
  Object.assign(sheet.paragraph['Heading 3'].text, { color: '#1F4D78', underline: true, strike: true, highlight: '#FFFF00' });
  Object.assign(sheet.paragraph['Heading 3'].para, { borderBottom: '1pt solid #1F4D78', spaceBefore: 20 });
  const heading = (styleName: string | null, text: string) => ({ type: 'heading', attrs: { level: 3, styleName }, content: [{ type: 'text', text }] });
  const held = { type: 'doc', content: [
    heading(null, 'Chapter'),
    { type: 'bulletList', content: [{ type: 'listItem', content: [heading('Standard', 'Item')] }] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [200] }, content: [heading('Standard', 'Cell')] }] }] },
    { type: 'paragraph' },
  ] };
  it.each([
    ['ODT', async () => importOdt(await buildOdt(held, margins, 'portrait', undefined, undefined, 'A4', sheet))],
    ['DOCX', async () => importDocx(await buildDocx(held as N, margins, 'portrait', undefined, undefined, 'A4', sheet))],
  ])('keeps its own look (%s)', async (_name, load) => {
    const res: N = await load();
    const headings: N[] = [];
    const walk = (n: N) => { if (n.type === 'heading') headings.push(n); (n.content ?? []).forEach(walk); };
    walk(res.content);
    expect(res.styles.paragraph['Heading 3'].text.color).toBe('#1F4D78');
    expect(headings.map((h) => [h.content[0].text, h.attrs.level])).toEqual([['Chapter', 3], ['Item', 3], ['Cell', 3]]);
    expect(headings[0].content[0].marks ?? []).toEqual([]);
    for (const h of headings.slice(1)) {
      const marks = Object.fromEntries(h.content[0].marks.map((m: N) => [m.type, m.attrs]));
      expect(marks.textStyle).toMatchObject({ color: 'auto', noUnderline: true, noStrike: true, fontWeight: 'normal' });
      expect(marks.highlight).toEqual({ color: 'transparent' });
      expect(h.attrs).toMatchObject({ borderBottom: 'none', spaceBefore: 0, spaceAfter: 0 });
    }
  });
});

// A heading's own bold run is only "what the style supplies" where the editor's bold
// built-in still renders it — a file's own heading style is bold where it says so.
describe('heading bold', () => {
  const HEADING_BASED = '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/>'
    + '<w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr>'
    + '<w:rPr><w:sz w:val="40"/></w:rPr></w:style>';
  const HEADING_ROOT = HEADING_BASED.replace('<w:basedOn w:val="Normal"/>', '');
  const docx = (style: string) => docxOf('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Title</w:t></w:r></w:p>',
    { styles: NORMAL + style });
  const marks = (doc: N) => JSON.stringify(doc.content.content[0].content[0].marks ?? []);

  it('keeps the run mark where the file re-parents its heading style (DOCX)', () => {
    expect(marks(importDocx(docx(HEADING_BASED)))).toContain('bold');
  });

  it('takes no bold and no spacing from the built-in for a style without a parent', async () => {
    const res: N = importDocx(docx(HEADING_ROOT));
    expect(marks(res)).toContain('bold');
    expect(resolveStyle(res.styles, 'Heading 1').text.bold).toBe(false);
    const odt = odtOf(`<style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph"/>`,
      '<office:body><office:text><text:h text:style-name="Heading_20_1" text:outline-level="1">Title</text:h></office:text></office:body>');
    for (const r of [res, importOdt(odt)] as N[]) expect(resolveStyle(r.styles, 'Heading 1').para).toMatchObject({ spaceBefore: 0, spaceAfter: 0 });
  });

  // Where the block carries no style name the level's style draws it: what a reader sees
  // is what the file's style says, whatever style that is.
  it.each(['Heading1', 'Own'])('is the file\'s in a header and a cell (%s)', async (id) => {
    const p = (t: string, rPr = '') => `<w:p><w:pPr><w:pStyle w:val="${id}"/></w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t>${t}</w:t></w:r></w:p>`;
    const body = p('plain') + p('loud', '<w:b/>');
    const d = docWith(`<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${body}</w:tc></w:tr></w:tbl>`, {
      styles: NORMAL + (id === 'Own' ? HEADING_BASED.replace('"Heading1"', '"Own"').replace('heading 1', 'Own') : HEADING_BASED),
      sect: '<w:headerReference w:type="default" r:id="rIdH"/>', rels: [['rIdH', 'header', 'header1.xml']],
      files: { 'word/header1.xml': `<?xml version="1.0"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${body}</w:hdr>` } });
    const file = docxOf(d.body, d.parts);
    const headings = (n: N): N[] => (n?.type === 'heading' ? [n] : (n?.content ?? []).flatMap(headings));
    for (const res of [importDocx(file), importDocx((await openAndSave(file)).bytes), importOdt((await openAndSave(file, 'odt')).bytes)] as N[]) {
      const styled = !!resolveStyle(res.styles, 'Heading 1').text.bold;
      for (const zone of [res.content, res.header]) {
        const bold = headings(zone).map((h) => h.content[0].marks?.some((m: N) => m.type === 'bold')
          || (styled && h.content[0].marks?.find((m: N) => m.type === 'textStyle')?.attrs?.fontWeight !== 'normal'));
        expect(bold.map(Boolean)).toEqual([false, true]);
      }
    }
  });

  it('survives the ODT round trip under a re-parented heading style', async () => {
    const res: N = importDocx(docx(HEADING_BASED));
    const back: N = importOdt(await buildOdt(res.content, margins, 'portrait', undefined, undefined, 'A4', res.styles));
    expect(marks(back)).toContain('bold');
  });
});

// A heading keeps with the next block because Word's and LibreOffice's heading styles
// say so; a file that defines its heading style without it lets the heading end a page,
// and that survives both formats.
describe('a heading and keep with next', () => {
  const doc: N = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Chapter' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
  ] };
  const keep = (d: N) => d.content[0].attrs.keepNext ?? null;
  const patch = (file: Uint8Array, part: string, edit: (x: string) => string) => {
    const files = unzipSync(file);
    files[part] = strToU8(edit(strFromU8(files[part])));
    return zipSync(files);
  };

  it('keeps it by default in both formats', async () => {
    expect(keep(importOdt(await buildOdt(doc)).content)).toBe(null);
    expect(keep(importDocx(await buildDocx(doc)).content)).toBe(null);
  });

  it('drops it where the DOCX heading style has none, and keeps that through both formats', async () => {
    const docx = patch(await buildDocx(doc), 'word/styles.xml', (x) => x.replace(/<w:keepNext\/>/g, ''));
    const read = importDocx(docx).content as N;
    expect(keep(read)).toBe(false);
    expect(keep(importDocx(await buildDocx(read)).content)).toBe(false);
    expect(keep(importOdt(await buildOdt(read)).content)).toBe(false);
  });

  it('drops it where the ODT heading style has none, and a heading added under that style keeps', async () => {
    const odt = patch(await buildOdt(doc), 'styles.xml', (x) => x.replace(/fo:keep-with-next="always"/g, ''));
    const read = importOdt(odt);
    expect(keep(read.content)).toBe(false);
    // As a converted Word file has it: the heading style sits on the default one.
    read.styles.paragraph['Heading 1'].parent = 'Standard';
    const added: N = { ...read.content, content: [doc.content[0], ...(read.content as N).content] };
    const back = importOdt(await buildOdt(added, undefined, undefined, undefined, undefined, undefined, read.styles)).content as N;
    // The style itself drops it, so a heading added under it does not keep either.
    expect(read.styles.paragraph['Heading 1'].para.keepNext).toBe(false);
    expect(back.content.slice(0, 2).map((h: N) => h.attrs.keepNext ?? null)).toEqual([false, false]);
  });
});

// A paragraph style's text flow and right indent live in the style (both formats), and its
// blocks take them from there; a block states only where it differs.
it("keeps a paragraph style's text flow in the style through both formats", async () => {
  const read = importOdt(odtOf(`
   <style:style style:name="Lead" style:family="paragraph"><style:paragraph-properties fo:keep-with-next="always" fo:keep-together="always" fo:widows="0" fo:orphans="0" fo:margin-right="1cm"/></style:style>`,
  '<office:body><office:text><text:p>a</text:p><text:p text:style-name="Lead">b</text:p></office:text></office:body>'));
  const flow = (r: { content: unknown; styles: { paragraph: Record<string, { para: Record<string, unknown> }> } }) => ({
    block: ((r.content as N).content as N[])[1].attrs,
    style: (({ keepNext, keepLines, widowControl, indentRight }) => ({ keepNext, keepLines, widowControl, indentRight }))(r.styles.paragraph.Lead.para),
  });
  const want = { keepNext: true, keepLines: true, widowControl: false, indentRight: 1 };
  for (const r of [read, importOdt(await buildOdt(read.content as N, undefined, undefined, undefined, undefined, undefined, read.styles)),
    importDocx(await buildDocx(read.content as N, undefined, undefined, undefined, undefined, undefined, read.styles))]) {
    const { block, style } = flow(r);
    expect(style).toEqual(want);
    expect([block.keepNext ?? null, block.keepLines ?? null, block.widowControl ?? null, block.indentRight ?? null]).toEqual([null, null, null, null]);
  }
});

describe('a list on a heading', () => {
  // `headingList`: the list style Heading 1 itself carries, as a file converted from DOCX has it.
  // LibreOffice's bullet on a heading: the list style rides the heading's automatic style.
  const odt = (listName: string, headingList = '') => odtOf(`
   <style:style style:name="Standard" style:family="paragraph"/>
   <style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph"
    style:parent-style-name="Standard" style:default-outline-level="1"${headingList ? ` style:list-style-name="${headingList}"` : ''}/>
   <text:list-style style:name="WWNum2"><text:list-level-style-number text:level="1" style:num-format="1"/></text:list-style>
   <text:outline-style style:name="Outline"><text:outline-level-style text:level="1" style:num-format=""/></text:outline-style>`,
  `<office:automatic-styles>
   <style:style style:name="P1" style:family="paragraph" style:parent-style-name="Heading_20_1" style:list-style-name="L1"/>
   <text:list-style style:name="L1"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style>
  </office:automatic-styles><office:body><office:text>
   <text:list text:style-name="${listName}"><text:list-item><text:h text:style-name="P1" text:outline-level="1">Title</text:h></text:list-item></text:list>
  </office:text></office:body>`);
  const docx = () => docxOf('<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Title</w:t></w:r></w:p><w:sectPr/>', {
    styles: NORMAL + '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>',
    numbering: '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum>'
      + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>',
  });
  const schema = getSchema(extensions);
  const shape = (content: N) => content.content!.map((b: N) => [b.type, b.content?.[0]?.content?.[0]?.type ?? null]);

  it('takes the bullet of a list the heading style names as the headings\' label', () => {
    const { content, styles } = importOdt(odt('L1', 'L1'));
    expect([shape(content), styles?.outline?.map((l) => l.prefix)]).toEqual([[['heading', null]], ['•']]);
  });
  it('imports LibreOffice\'s bullet on a heading as a list item holding the heading', () => {
    const { content } = importOdt(odt('L1'));
    expect(() => schema.nodeFromJSON(content).check()).not.toThrow();
    expect(shape(content)).toEqual([['bulletList', 'heading']]);
  });

  it('keeps chapter numbering a plain heading', () => {
    expect(shape(importOdt(odt('Outline')).content)).toEqual([['heading', null]]);
    expect(shape(importOdt(odt('WWNum2', 'WWNum2')).content)).toEqual([['heading', null]]);
  });

  // LibreOffice's ODT of a DOCX with numbered headings: the outline style shows nothing, the
  // chapter numbers are the levels of a list, named by the heading styles or the headings.
  const chapters = (named: boolean, { flat = false, rest = '' } = {}) => odtOf(`<style:style style:name="Standard" style:family="paragraph"/>
   ${[1, 2].map((l) => `<style:style style:name="Heading_20_${l}" style:display-name="Heading ${l}" style:family="paragraph" style:parent-style-name="Standard"
     style:default-outline-level="${l}"${named ? ` style:list-style-name="WWNum1" style:list-level="${l}"` : ''}/>`).join('')}
   <text:list-style style:name="WWNum1">${[1, 2].map((l) => `<text:list-level-style-number text:level="${l}" style:num-format="1" style:num-suffix=")"${l > 1 && !flat ? ' text:display-levels="2"' : ''}/>`).join('')}</text:list-style>
   <text:outline-style style:name="Outline"><text:outline-level-style text:level="1" style:num-format=""/></text:outline-style>`,
  `<office:automatic-styles>${[1, 2].map((l) => `<style:style style:name="P${l}" style:family="paragraph" style:parent-style-name="Heading_20_${l}" style:list-style-name="WWNum1"/>`).join('')}</office:automatic-styles>
   <office:body><office:text>${[1, 2, 2, 1].map((l, i) => `<text:list${i ? ' text:continue-numbering="true"' : ''} text:style-name="WWNum1">${'<text:list-item><text:list>'.repeat(l - 1)}<text:list-item>
     <text:h text:style-name="P${l}" text:outline-level="${l}">H${i}</text:h></text:list-item>${'</text:list></text:list-item>'.repeat(l - 1)}</text:list><text:p text:style-name="Standard">text</text:p>`).join('')}${rest}</office:text></office:body>`);
  const numbers = (r: N): string[] => [...headingNumbers(schema.nodeFromJSON(r.content), r.styles.outline).values()].map((n) => n.label);

  it.each([['its style', true], ['the heading itself', false]])('reads the chapter number a list gives through %s, and keeps it', async (_n, named) => {
    const first = importOdt(chapters(named)) as N;
    expect(shape(first.content).every(([type]: string[]) => type !== 'orderedList')).toBe(true);
    expect(numbers(first)).toEqual(['1)', '1.1)', '1.2)', '2)']);
    const args = [undefined, 'portrait', undefined, null, 'A4', first.styles] as const;
    expect(numbers(importOdt(await buildOdt(first.content, ...args)))).toEqual(numbers(first));
    expect(numbers(importDocx(await buildDocx(first.content, ...args)))).toEqual(numbers(first));
  });

  it.each([
    ['body text shares', chapters(false, { rest: '<text:list text:continue-numbering="true" text:style-name="WWNum1"><text:list-item><text:p>item</text:p></text:list-item></text:list>' })],
    ['counts no chain', chapters(false, { flat: true })],
  ])('leaves headings in a list that %s as its items', (_n, file) => {
    const { content, styles } = importOdt(file) as N;
    expect(shape(content)[0]).toEqual(['orderedList', 'heading']);
    expect(styles.outline).toBeNull();
  });

  it('imports a heading with a bullet of its own from DOCX as a list item', () => {
    const { content } = importDocx(docx());
    expect(() => schema.nodeFromJSON(content).check()).not.toThrow();
    expect(shape(content)).toEqual([['bulletList', 'heading']]);
  });

  for (const outline of [null, decimalOutline()]) {
    it(`round-trips through both formats${outline ? ' beside chapter numbering' : ''}`, async () => {
      const doc = { type: 'doc', content: [
        { type: 'bulletList', content: [
          { type: 'listItem', content: [
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
            { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'text', text: 'Sub' }] }] }] },
          ] },
          { type: 'listItem', content: [{ type: 'paragraph', attrs: { textAlign: 'right' }, content: [{ type: 'text', text: 'Next' }] }] },
        ] },
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Chapter' }] },
      ] };
      const sheet = { ...builtinStyleSheet(), outline };
      const odtBytes = await buildOdt(doc as never, margins, 'portrait', undefined, null, 'A4', sheet);
      expect(strFromU8(unzipSync(odtBytes)['content.xml'])).toMatch(/<text:list-item>\s*<text:h [^>]*text:outline-level="2">Title<\/text:h><text:p[^>]*>Body/);
      const docxBytes = await buildDocx(doc as never, margins, 'portrait', undefined, null, 'A4', sheet);
      // The ODT leg also holds the items after it to their own alignment, which they keep
      // only while the item blocks are matched in order.
      const odtBack = importOdt(odtBytes).content;
      const list = odtBack.content![0];
      expect(list.content![0].content!.map((b) => b.type)).toEqual(['heading', 'paragraph', 'bulletList']);
      expect(list.content![0].content![0].attrs?.level).toBe(2);
      expect(list.content![0].content![2].content![0].content![0].attrs?.textAlign).toBe('center');
      expect(list.content![1].content![0].attrs?.textAlign).toBe('right');
      expect(odtBack.content!.at(-1)!.type).toBe('heading');
      // DOCX has no further paragraph of an item: it is one indented to the item's text.
      const docxBack = importDocx(docxBytes).content;
      expect(docxBack.content![0].content![0].content!.map((b) => b.type)).toEqual(['heading', 'paragraph', 'bulletList']);
      expect(docxBack.content![0].content![0].content![0]).toMatchObject({ type: 'heading', attrs: { level: 2 } });
      expect(docxBack.content!.at(-1)!.type).toBe('heading');
    });
  }

  // A numbered list the heading shares with body text is no chapter numbering.
  it('round-trips a numbered list on a heading through DOCX', async () => {
    const item = (block: object) => ({ type: 'listItem', content: [block] });
    const doc = { type: 'doc', content: [{ type: 'orderedList', content: [
      item({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] }),
      item({ type: 'paragraph', content: [{ type: 'text', text: 'Next' }] }),
    ] }] };
    const back = importDocx(await buildDocx(doc as never, margins, 'portrait', undefined, null, 'A4', builtinStyleSheet()));
    expect(shape(back.content)).toEqual([['orderedList', 'heading']]);
    expect(back.styles?.outline ?? null).toBeNull();
  });
});

// An outline level is set on any paragraph by making it a heading in its own style; a
// heading style's paragraph taken out of the outline stays a paragraph in that style.
describe('outline level apart from the style', () => {
  const sheet = builtinStyleSheet();
  sheet.outline = decimalOutline();
  sheet.paragraph['Appendix 2'] = { name: 'Appendix 2', parent: 'Heading 2', next: null, para: {}, text: {} } as N;
  const doc: N = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Chapter' }] },
    { type: 'heading', attrs: { level: 2, styleName: 'Quotations' }, content: [{ type: 'text', text: 'Quote with level' }] },
    { type: 'paragraph', attrs: { styleName: 'Heading 1' }, content: [{ type: 'text', text: 'Heading style, body text' }] },
    { type: 'paragraph', attrs: { styleName: 'Appendix 2' }, content: [{ type: 'text', text: 'Derived style, body text' }] },
  ] };
  const blocks = (d: N) => d.content.map((b: N) => [b.type, b.attrs?.level ?? null, b.attrs?.styleName ?? null]);
  const want = [['heading', 1, null], ['heading', 2, 'Quotations'], ['paragraph', null, 'Heading 1'], ['paragraph', null, 'Appendix 2']];

  it('round-trips through ODT and DOCX', async () => {
    expect(blocks(importOdt(await buildOdt(doc, undefined, undefined, undefined, undefined, undefined, sheet)).content)).toEqual(want);
    const docx = await buildDocx(doc, margins, 'portrait', undefined, null, 'A4', sheet);
    expect(blocks(importDocx(docx).content)).toEqual(want);
    // Word numbers the level-2 quote with the chapters, as the editor does.
    const xml = strFromU8(unzipSync(docx)['word/document.xml']);
    const quote = /<w:p\b(?:(?!<\/w:p>).)*Quote with level/s.exec(xml)![0];
    expect(quote).toMatch(/<w:numPr><w:ilvl w:val="1"\/>/);
    expect(/<w:p\b(?:(?!<\/w:p>).)*Heading style, body text/s.exec(xml)![0]).toMatch(/<w:outlineLvl w:val="9"\/>/);
    // Body text takes no number from the heading style it or its style's parent is.
    for (const text of ['Heading style', 'Derived style']) {
      expect(new RegExp(`<w:p\\b(?:(?!</w:p>).)*${text}, body text`, 's').exec(xml)![0]).toMatch(/<w:numId w:val="0"\/>/);
    }
  });

  it('stays beside a list whose text it lines up with, an item\'s own paragraph in it', async () => {
    const say = (t: string, attrs: N = {}, type = 'paragraph'): N => ({ type, attrs, content: [{ type: 'text', text: t }] });
    const list = (...content: N[]): N => ({ type: 'bulletList', content: [{ type: 'listItem', content }] });
    const styled = say('beside', { styleName: 'Heading 1', indent: 1.27 }), off = say('beside', { level: 2, numLevel: 0, indent: 1.27 }, 'heading');
    const blocks = [list(say('item')), styled, list(say('item'), say('within', { styleName: 'Heading 1' })), off];
    const places = (d: N): string => JSON.stringify(d.content.map((b: N) => [b.type, b.content[0].content?.length ?? 0]));
    const body = { type: 'doc', content: [...blocks,
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: blocks }] }] },
      { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, height: 100 }, content: blocks }] }] } as N;
    const zone = { type: 'doc', content: blocks } as N;
    const back = importDocx(await buildDocx(body, margins, 'portrait', { header: zone, footer: zone } as N, undefined, undefined, sheet)) as N;
    const at = back.content.content.findIndex((b: N) => b.type === 'table'), [table, holder] = back.content.content.slice(at), want = places(zone);
    for (const read of [{ content: back.content.content.slice(0, at) }, table.content[0].content[0], holder.content[0], back.header, back.footer]) expect(places(read)).toBe(want);
  });
});

describe('which style of a DOCX is a heading', () => {
  const style = (id: string, name: string, ppr = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:pPr>${ppr}</w:pPr></w:style>`;
  const read = (styles: string, ids: string[]) => {
    const { content } = importDocx(docxOf(ids.map((id) => `<w:p><w:pPr><w:pStyle w:val="${id}"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`).join(''), { styles: NORMAL + styles }));
    return (content as N).content.map((n: N) => [n.type, n.attrs?.level ?? null, n.attrs?.styleName ?? null]);
  };

  it('goes by the name, as Word renames the id where somebody took it', () => {
    const blocks = read(style('Heading1', 'Heading1') + style('Heading10', 'heading 1', '<w:keepNext/><w:outlineLvl w:val="0"/>') + style('Heading20', 'heading 2'), ['Heading1', 'Heading10', 'Heading20']);
    expect(blocks[0]).toEqual(['paragraph', null, 'Heading1']);
    expect(blocks.slice(1).map((b: N) => b.slice(0, 2))).toEqual([['heading', 1], ['heading', 2]]);
  });

  it('goes by the id where no style has the name', () => {
    expect(read(style('Heading2', 'Kapitel') + style('Heading10', 'heading 10'), ['Heading2', 'Heading10', 'Heading3']).map((b: N) => b.slice(0, 2)))
      .toEqual([['heading', 2], ['heading', 10], ['heading', 3]]);
  });
});
