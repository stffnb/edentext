// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { importOdt } from '../../src/lib/import/odt';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { styleCss, type StyleSheet } from '../../src/lib/styles/styleSheet';

// A footer paragraph whose style says 11pt but whose runs all say 10pt is a 10pt line,
// as it is in the body: its style's size must not stay on the block as a floor. Runs of
// several sizes floor it at their smallest, as both word processors set each line.
const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';

const styles = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
 <style:style style:name="Standard" style:family="paragraph"/>
 <style:style style:name="Footer" style:family="paragraph" style:parent-style-name="Standard">
  <style:text-properties fo:font-size="11pt"/></style:style>
</office:styles><office:automatic-styles>
 <style:style style:name="T1" style:family="text"><style:text-properties fo:font-size="10pt"/></style:style>
 <style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm"/></style:page-layout>
</office:automatic-styles><office:master-styles>
 <style:master-page style:name="Standard" style:page-layout-name="pm1">
  <style:footer><text:p text:style-name="Footer"><text:span text:style-name="T1">Page one</text:span></text:p></style:footer>
 </style:master-page>
</office:master-styles></office:document-styles>`;
const content = `<?xml version="1.0"?><office:document-content ${NS}><office:automatic-styles>
 <style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-size="14pt"/></style:style>
 <style:style style:name="T2" style:family="text"><style:text-properties fo:font-size="10pt"/></style:style>
</office:automatic-styles><office:body><office:text>
 <text:p text:style-name="Standard">Body</text:p>
 <text:p text:style-name="P1">big <text:span text:style-name="T2">small</text:span></text:p></office:text></office:body></office:document-content>`;
const read = () => importOdt(zipSync({ 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) }));

describe('a footer line whose runs agree on a font', () => {
  it('takes their size', () => {
    const footer = read().footer as any;
    expect(String(footer.content[0].attrs?.fontSize)).toMatch(/^10(pt)?$/);
  });
});

describe('a paragraph whose runs differ in size', () => {
  it('takes the smallest, and the runs at its own size keep that', () => {
    const p = (read().content as any).content[1];
    expect(p.attrs?.fontSize).toBe('10pt');
    expect(p.content.map((n: any) => n.marks?.find((m: any) => m.type === 'textStyle')?.attrs?.fontSize)).toEqual(['14pt', '10pt']);
  });
});

// The editor's own zone of mixed sizes: the first reading pins the unsized run at its own
// size; reading that one's export again gives the same zone, in both formats.
describe('a zone paragraph whose runs differ in size', () => {
  const margins = { top: 2, bottom: 2, left: 2, right: 2 };
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }] };
  const hfOf = (header: unknown) => ({ header, footer: null, headerFirst: null, footerFirst: null, differentFirstPage: false,
    headerEven: null, footerEven: null, differentOddEven: false, sections: [], pageCount: 1 });
  const header = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'plain ' }, { type: 'text', text: 'small', marks: [{ type: 'textStyle', attrs: { fontSize: '10pt' } }] }] }] };
  const size = (n: any) => n.marks?.find((m: any) => m.type === 'textStyle')?.attrs?.fontSize;
  it.each([['odt', buildOdt, importOdt], ['docx', buildDocx, importDocx]] as const)('reads back stable through %s', async (_f, build, read) => {
    const once = (read as any)(await (build as any)(doc, margins, 'portrait', hfOf(header))).header;
    expect(once.content[0].attrs?.fontSize).toBe('10pt');
    expect(once.content[0].content.map(size)).toEqual(['12pt', '10pt']);
    const twice = (read as any)(await (build as any)(doc, margins, 'portrait', hfOf(once))).header;
    expect(twice).toEqual(once);
  });
  // A field is one of those runs: a line of a small one alone is not raised to the text's size.
  it.each([['odt', buildOdt, importOdt], ['docx', buildDocx, importDocx]] as const)('counts a field among them through %s', async (_f, build, read) => {
    for (const [text, field] of [['28pt', '11pt'], ['28pt', undefined], ['9pt', '20pt']]) {
      const sized = (fontSize?: string) => (fontSize ? { marks: [{ type: 'textStyle', attrs: { fontSize } }] } : {});
      const body = { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Big', ...sized(text) }, { type: 'docInfoField', attrs: { kind: 'title', text: 'T' }, ...sized(field) }] }] };
      const p = (read as any)(await (build as any)(body, margins, 'portrait')).content.content[0];
      const drawn = p.content.map((n: any) => parseFloat(size(n) ?? p.attrs?.fontSize ?? '12pt'));
      expect(drawn).toEqual([parseFloat(text!), parseFloat(field ?? '12pt')]);
      expect(parseFloat(p.attrs?.fontSize ?? '12pt')).toBe(Math.min(...drawn));
    }
  });
});

// Text in this editor's own default look (12pt black serif, upright) under a default style
// that says otherwise: it is formatting wherever it stands, and a second save keeps it.
describe('text in the editor default look under another default style', () => {
  const look = '<style:text-properties fo:font-size="12pt" fo:font-family="Liberation Serif" fo:color="#000000" fo:font-style="normal" fo:font-weight="normal"/>';
  const auto = `<office:automatic-styles><style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard">${look}</style:style>
   <style:style style:name="T1" style:family="text">${look}</style:style>
   <style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm"/></style:page-layout></office:automatic-styles>`;
  const paras = `<text:p text:style-name="Standard"><text:span text:style-name="T1">run</text:span></text:p><text:p text:style-name="P1">whole</text:p>`;
  const more = 'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  const blocks = `${paras}<table:table table:name="T"><table:table-column/><table:table-row><table:table-cell>${paras}</table:table-cell></table:table-row></table:table>
   <text:list><text:list-item>${paras}</text:list-item></text:list>
   <text:p><draw:frame text:anchor-type="paragraph" svg:width="5cm" svg:height="2cm"><draw:text-box>${paras}</draw:text-box></draw:frame></text:p>`;
  const file = zipSync({
    'content.xml': strToU8(`<office:document-content ${NS} ${more}>${auto}<office:body><office:text>${blocks}<text:p text:style-name="Standard"><text:note text:id="f1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body>${paras}</text:note-body></text:note></text:p></office:text></office:body></office:document-content>`),
    'styles.xml': strToU8(`<office:document-styles ${NS} ${more}><office:styles><style:style style:name="Standard" style:family="paragraph"><style:text-properties fo:font-size="10pt" fo:font-family="Verdana" fo:color="#ff0000" fo:font-style="italic" fo:font-weight="bold"/></style:style></office:styles>${auto}<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"><style:header>${blocks}</style:header></style:master-page></office:master-styles></office:document-styles>`),
  });
  const looks = (node: any, out: string[] = []): string[] => {
    for (const n of node?.content ?? []) {
      const a = n.type === 'text' ? n.marks?.find((m: any) => m.type === 'textStyle')?.attrs ?? {} : null;
      if (a) out.push([n.text, a.fontSize ?? node.attrs?.fontSize, /^(Liberation Serif|Times New Roman)$/.test(a.fontFamily ?? node.attrs?.fontFamily), a.color, a.fontStyle, a.fontWeight].join(' '));
      looks(n, out);
    }
    return out;
  };
  const all = (r: any) => [...looks(r.content), ...looks(r.header)];
  const want = Array.from({ length: 9 }, () => ['run', 'whole']).flat().map((t) => `${t} 12pt true #000000 normal normal`);
  const read: any = importOdt(file);
  it('keeps it in paragraphs, cells, lists, boxes, notes and headers', () => expect(all(read)).toEqual(want));
  it.each([['odt', buildOdt, importOdt], ['docx', buildDocx, importDocx]] as const)('and through %s', async (_f, build, again) => {
    const bytes = await (build as any)(read.content, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait', { header: read.header, footer: null, pageCount: 1 }, undefined, undefined, read.styles);
    expect(all((again as any)(bytes))).toEqual(want);
  });
});

// The zone inherits the default style's font, so it has to inherit that font's line too.
it('a header/footer zone gets the natural line of the default style\'s font', () => {
  const css = styleCss({ paragraph: { Standard: { name: 'Standard', parent: null, text: { fontFamily: 'Calibri', fontSizePt: 11 }, para: {} } } } as unknown as StyleSheet);
  const lineOf = (rules: string[]) => rules.map((r) => r.match(/--natural-line: ([\d.]+)/)?.[1]).find(Boolean);
  const rules = css.split('}');
  const zone = lineOf(rules.filter((r) => r.includes('.hf-zone .tiptap')));
  expect(zone).toBeDefined();
  expect(zone).toBe(lineOf(rules.filter((r) => r.includes('p:not([data-style])'))));
});
