// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { importOdt } from '../../src/lib/import/odt';

// Probed against LibreOffice with the OPG fixture's own styles: it holds a paragraph's
// two vertical margins in one item, so a style declaring just one of them takes the
// *default* style's value for the other instead of the parent chain's.
const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';

// `Normal` sets both margins and 115% spacing; the block's automatic style overrides one.
function odt(autoProps: string): Uint8Array {
  const styles = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
   <style:default-style style:family="paragraph">
    <style:paragraph-properties fo:margin-bottom="8pt"/>
    <style:text-properties fo:font-size="12pt" fo:font-family="Liberation Serif"/>
   </style:default-style>
   <style:style style:name="Standard" style:family="paragraph"/>
   <style:style style:name="Normal" style:display-name="Normal" style:family="paragraph">
    <style:paragraph-properties fo:margin-top="20pt" fo:margin-bottom="12pt" fo:line-height="115%"/>
   </style:style>
  </office:styles></office:document-styles>`;
  const content = `<?xml version="1.0"?><office:document-content ${NS}><office:automatic-styles>
   <style:style style:name="P1" style:parent-style-name="Normal" style:family="paragraph">
    <style:paragraph-properties ${autoProps}/>
   </style:style>
  </office:automatic-styles><office:body><office:text>
   <text:p text:style-name="P1">Absatz</text:p>
  </office:text></office:body></office:document-content>`;
  return zipSync({ 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) });
}

const block = (autoProps: string) =>
  (importOdt(odt(autoProps)).content.content?.[0] as { attrs: Record<string, unknown> }).attrs;

describe('ODF paragraph property inheritance', () => {
  it('drops the inherited margin the other half of the pair replaced', () => {
    // Declaring only the top margin resets the bottom one to the default style's 8pt…
    expect(block('fo:margin-top="2.4pt"')).toMatchObject({ spaceBefore: 2.4, spaceAfter: 8 });
    // …and the other way round; the parent's 20pt does not survive.
    expect(block('fo:margin-bottom="6pt"')).toMatchObject({ spaceBefore: 0, spaceAfter: 6 });
  });

  it('keeps both when the style declares neither', () => {
    // Nothing overrides the pair, so both stay with the style and the block adds nothing.
    const attrs = block('fo:text-align="center"');
    expect(attrs.spaceBefore).toBeUndefined();
    expect(attrs.spaceAfter).toBeUndefined();
    expect(importOdt(odt('fo:text-align="center"')).styles.paragraph['Normal']?.para)
      .toMatchObject({ spaceBefore: 20, spaceAfter: 12 });
  });

  it('renders an unnamed block by the file\'s default style, defined or not', () => {
    // A list item names no style, so what it leaves implicit has to be in the sheet's.
    const file = (standard: string) => zipSync({
      'styles.xml': strToU8(`<?xml version="1.0"?><office:document-styles ${NS}><office:styles>
       <style:default-style style:family="paragraph"><style:text-properties fo:font-family="Example Sans"/></style:default-style>
       ${standard}</office:styles></office:document-styles>`),
      'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NS}><office:body><office:text>
       <text:list><text:list-item><text:p>Punkt</text:p></text:list-item></text:list>
      </office:text></office:body></office:document-content>`),
    });
    for (const standard of ['', '<style:style style:name="Standard" style:family="paragraph"/>']) {
      const res = importOdt(file(standard));
      expect(JSON.stringify(res.content)).not.toContain('Example Sans');
      expect(res.styles.paragraph['Standard']?.text.fontFamily).toBe('Example Sans');
    }
  });

  // As LibreOffice reads it (probed): Standard, but the family default in a frame.
  it('sets a paragraph without a style name in Standard, not one in a frame', () => {
    const file = (name: string) => importOdt(zipSync({
      'styles.xml': strToU8(`<office:document-styles ${NS}><office:styles><style:default-style style:family="paragraph"><style:text-properties fo:font-size="12pt"/></style:default-style>
       <style:style style:name="Standard" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="10pt" fo:line-height="150%"/><style:text-properties fo:font-size="20pt"/></style:style></office:styles>
       <office:master-styles><style:master-page style:name="Standard"><style:header><text:p${name}>head</text:p></style:header></style:master-page></office:master-styles></office:document-styles>`),
      'content.xml': strToU8(`<office:document-content ${NS} xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"><office:body><office:text><text:p${name}>body</text:p><text:list><text:list-item><text:p${name}>item</text:p></text:list-item></text:list>
       <text:p${name}><draw:frame><draw:text-box><text:p>boxed</text:p></draw:text-box></draw:frame></text:p></office:text></office:body></office:document-content>`),
    }));
    const bare = file(''), named = file(' text:style-name="Standard"');
    expect(bare.content).toEqual(named.content);
    expect(bare.header).toEqual(named.header);
    expect(bare.content.content?.[0].attrs).toBeUndefined();
    expect(JSON.stringify(bare.content)).toMatch(/"fontSize":"12pt"[^{}]*\},"content":\[\{"type":"text","text":"boxed"/);
  });

  // fo:border and its kin state four sides at once, also over a parent that states each.
  it('reads a shorthand for all four sides, over the single sides a parent has', () => {
    const rule = 'fo:margin="1cm" fo:border-top="none" fo:border-left="none" fo:border-right="none" fo:border-bottom="1pt solid #ff0000" fo:padding-bottom="1cm"';
    const file = (page: string) => zipSync({
      'styles.xml': strToU8(`<office:document-styles ${NS}><office:styles><style:style style:name="Rule" style:family="paragraph"><style:paragraph-properties ${rule}/></style:style></office:styles>
       <office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" ${page}/></style:page-layout></office:automatic-styles>
       <office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles></office:document-styles>`),
      'content.xml': strToU8(`<office:document-content ${NS}><office:automatic-styles><style:style style:name="P1" style:parent-style-name="Rule" style:family="paragraph">
       <style:paragraph-properties fo:border="2pt solid #0000ff" fo:padding="0.1cm"/></style:style></office:automatic-styles>
       <office:body><office:text><text:p text:style-name="P1">a</text:p></office:text></office:body></office:document-content>`),
    });
    const res = importOdt(file('fo:margin="3cm"'));
    const line = '2pt solid #0000FF';
    expect(res.content.content?.[0].attrs).toMatchObject({ borderTop: line, borderRight: line, borderBottom: line, borderLeft: line, borderPadding: 2.83 });
    expect(res.styles.paragraph.Rule.para).toMatchObject({ spaceBefore: 28.35, spaceAfter: 28.35, indent: 1, indentRight: 1 });
    expect(res.margins).toEqual({ top: 3, bottom: 3, left: 3, right: 3 });
    // A side no margin states is LibreOffice's 2cm (probed).
    expect(importOdt(file('fo:margin-left="3cm"')).margins).toEqual({ top: 2, bottom: 2, left: 3, right: 2 });
  });

  it('reads a line spacing as the ODF percentage, against the style it overrides', () => {
    expect(importOdt(odt('fo:text-align="center"')).styles.paragraph['Normal']?.para.lineHeight).toBe('1.15');
    // 100% under a 115% style is direct formatting, not the editor's implicit default.
    expect(block('fo:line-height="100%"').lineHeight).toBe('1');
    expect(block('fo:line-height="115%"').lineHeight).toBeUndefined();
  });
});
