// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { openAndSave } from '../docxAudit';
import { docxOf, W_NS } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';
import { linkTheme, mergeThemeNotes, modifiedColor, themeOfEntries } from '../../src/lib/utils/docxTheme';

type N = any;
const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const theme = (accent: string) => '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Own"><a:themeElements><a:clrScheme name="Own">'
  + ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map((n) => `<a:${n}><a:srgbClr val="${n === 'accent1' ? accent : '000000'}"/></a:${n}>`).join('')
  + `</a:clrScheme><a:fontScheme name="Own">${['major', 'minor'].map((n) => `<a:${n}Font><a:latin typeface="Georgia"/><a:ea typeface=""/><a:cs typeface=""/></a:${n}Font>`).join('')}</a:fontScheme>`
  + `<a:fmtScheme name="Own"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln>${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const file = docxOf('<w:p><w:r><w:rPr><w:color w:val="336699" w:themeColor="accent1"/></w:rPr><w:t>linked</w:t></w:r></w:p><w:sectPr/>', { files: { 'word/theme/theme1.xml': theme('336699') } });
const save = async (r: N) => {
  const f = unzipSync(await (buildDocx as N)(r.content, r.margins ?? undefined, r.orientation, undefined, undefined, r.format ?? undefined,
    r.styles, ...Array(15).fill(undefined), r.recordLock, r.justifyShrink, r.justifyBeforeBreak, r.docxCompat ?? [], null, null));
  return { body: strFromU8(f['word/document.xml']), theme: strFromU8(f['word/theme/theme1.xml']) };
};
const styleOf = (r: N) => r.content.content[0].content[0].marks.find((m: N) => m.type === 'textStyle').attrs;

describe('the theme of an opened DOCX', () => {
  it('goes back with the links of what was not edited', async () => {
    const out = await save(importDocx(file));
    expect(out.body).toContain('<w:color w:val="336699" w:themeColor="accent1"/>');
    expect(out.body).not.toContain('themeLink');
    expect(out.theme).toContain('name="Own"');
  });

  it('reads every font slot from the theme, also one too large or incomplete to carry', () => {
    const fonts = theme('336699').replace('<a:cs typeface=""/>', '<a:cs typeface=""/><a:font script="Jpan" typeface="Mincho"/><a:font script="Arab" typeface="Naskh"/>').replace(/<a:minorFont>[^]*?<\/a:minorFont>/, '<a:minorFont><a:latin typeface="Cambria"/></a:minorFont>');
    const named = 'w:ascii="N1" w:hAnsi="N2" w:eastAsia="N3" w:cs="N4"', linked = 'w:asciiTheme="majorHAnsi" w:eastAsiaTheme="majorEastAsia" w:cstheme="majorBidi"';
    const own = (id: string, rFonts: string, base = '') => `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${id}"/>${base && `<w:basedOn w:val="${base}"/>`}<w:rPr><w:rFonts ${rFonts}/></w:rPr></w:style>`;
    const styles = own('Named', named) + own('Linked', linked, 'Named') + own('Again', named, 'Linked');
    const p = (style: string, rFonts = '') => `<w:p><w:pPr>${style && `<w:pStyle w:val="${style}"/>`}</w:pPr><w:r><w:rPr>${rFonts && `<w:rFonts ${rFonts}/>`}</w:rPr><w:t>a</w:t></w:r><w:r><w:rPr>${rFonts && `<w:rFonts ${rFonts}/>`}<w:rtl/></w:rPr><w:t>\u0633</w:t></w:r></w:p>`;
    for (const part of [fonts, fonts.replace(/<a:fmtScheme[^]*<\/a:fmtScheme>/, ''), fonts.replace('<a:fmtScheme', `<a:extraClrSchemeLst>${'<a:x name="long enough"/>'.repeat(4000)}</a:extraClrSchemeLst><a:fmtScheme`)]) {
      const r = importDocx(docxOf(`${p('', `${named} ${linked}`)}${p('Linked')}${p('Again')}<w:sectPr/>`, { styles, settings: '<w:themeFontLang w:val="en-US" w:eastAsia="ja-JP" w:bidi="ar-SA"/>', files: { 'word/theme/theme1.xml': part } })) as N;
      const complex = r.content.content.map((b: N) => b.content[1].marks.find((m: N) => m.type === 'textStyle').attrs.fontFamily);
      expect([styleOf(r).fontFamily, styleOf(r).fontFamilyAsian, ...complex]).toEqual(['Georgia', 'Mincho', 'Naskh', 'Naskh', 'N4']);
      expect(['Linked', 'Again'].map((n) => { const t = r.styles.paragraph[n].text; return `${t.fontFamily} ${t.fontFamilyAsian}`; })).toEqual(['Georgia Mincho', 'N1 N3']);
    }
  });

  it('loses the link of an edited colour, and in a theme with another colour there', async () => {
    const edited = importDocx(file) as N;
    styleOf(edited).color = '#C00000';
    expect((await save(edited)).body).not.toContain('themeColor');
    const pasted = importDocx(file) as N;
    pasted.docxCompat = [theme('AA0000')];
    expect((await save(pasted)).body).not.toContain('themeColor');
    pasted.docxCompat = [];
    expect((await save(pasted)).body).not.toContain('themeColor');
  });

  it('shows the theme colour where the value beside the link says another, and keeps both', async () => {
    const link = 'w:themeColor="accent1"', said = [`<w:color w:val="00B050" ${link}/>`, `<w:u w:val="single" w:color="00B050" ${link}/>`, '<w:shd w:val="clear" w:color="auto" w:fill="FFFF00" w:themeFill="accent1"/>'];
    const line = `<w:left w:val="single" w:sz="8" w:space="0" w:color="AA00AA" ${link}/>`, style = '<w:shd w:val="clear" w:color="auto" w:fill="00FFFF" w:themeFill="accent1"/>';
    const cell = (tcPr: string, text: string) => `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/>${tcPr}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
    const own = docxOf(`<w:p><w:pPr><w:pBdr>${line}</w:pBdr></w:pPr><w:r><w:rPr>${said.join('')}</w:rPr><w:t>linked</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblStyle w:val="Own"/><w:tblW w:w="8000" w:type="dxa"/></w:tblPr>`
      + `<w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${cell(`<w:tcBorders>${line}</w:tcBorders>${said[2]}`, 'a')}${cell('', 'b')}</w:tr></w:tbl><w:sectPr/>`, {
      styles: '<w:style w:type="table" w:default="1" w:styleId="TN"><w:name w:val="Normal Table"/></w:style>'
        + `<w:style w:type="table" w:customStyle="1" w:styleId="Own"><w:name w:val="Own Look"/><w:basedOn w:val="TN"/><w:tcPr>${style}</w:tcPr></w:style>`,
      files: { 'word/theme/theme1.xml': theme('336699') } });
    const edited = importDocx(own) as N, [para, table] = edited.content.content, cells = table.content[0].content;
    expect([styleOf(edited).color, para.attrs.borderLeft, cells[0].attrs.borderLeft, ...cells.map((c: N) => c.attrs.backgroundColor)].join()).toBe('#336699,1pt solid #336699,1pt solid #336699,#336699,#336699');
    expect(JSON.stringify(para.content[0].marks)).not.toMatch(/"#(?:00B050|FFFF00)"/i);
    const once = await openAndSave(own), body = strFromU8(once.files['word/document.xml']);
    const linked = (xml: string) => (xml.match(/<w:\w+ [^>]*w:theme[^>]*>/g) ?? []).map((t) => `${/^<w:\w+/.exec(t)![0].slice(3)} ${/ w:(?:fill|color|val)="([\dA-F]{6})"/.exec(t)![1]}`);
    expect(linked(body)).toEqual(['left AA00AA', 'color 00B050', 'u 00B050', 'shd FFFF00', 'left AA00AA', 'shd FFFF00']);
    expect(strFromU8(once.files['word/styles.xml'])).toContain(style);
    expect(strFromU8((await openAndSave(once.bytes)).files['word/document.xml'])).toBe(body);
    styleOf(edited).color = '#00B050';
    const after = (await save(edited)).body;
    expect(after).toContain('<w:color w:val="00B050"/>');
    expect(linked(after)).toEqual(['left AA00AA', 'u 00B050', 'shd FFFF00', 'left AA00AA', 'shd FFFF00']);
  });

  it('loses the link of an Asian font its style no longer has', async () => {
    const asian = importDocx(docxOf('<w:p><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsiaTheme="minorEastAsia"/></w:rPr><w:t>\u65e5\u672c</w:t></w:r></w:p><w:sectPr/>', {
      styles: '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:eastAsiaTheme="minorEastAsia"/></w:rPr></w:rPrDefault></w:docDefaults>',
      files: { 'word/theme/theme1.xml': theme('336699').replaceAll('<a:ea typeface=""/>', '<a:ea typeface="MS Mincho"/>') },
    })) as N;
    expect((await save(asian)).body).toContain('w:eastAsiaTheme="minorEastAsia"');
    asian.styles.paragraph.Standard.text.fontFamilyAsian = 'SimSun';
    expect((await save(asian)).body).not.toContain('eastAsiaTheme');
  });

  it('keeps the links of the page, list labels and text effects, twice over', async () => {
    const link = 'w:val="336699" w:themeColor="accent1"', line = 'w:color="336699" w:themeColor="accent1"', W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
    const glow = '<w14:glow w14:rad="63500"><w14:schemeClr w14:val="accent1"><w14:alpha w14:val="60000"/><w14:satMod w14:val="175000"/></w14:schemeClr></w14:glow>';
    const parts = {
      'word/theme/theme1.xml': theme('336699'),
      'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="${W_NS}" xmlns:w14="${W14}"><w:background ${line}/><w:body>`
        + '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Item</w:t></w:r></w:p>'
        + `<w:p><w:r><w:rPr>${glow}</w:rPr><w:t>Glow</w:t></w:r></w:p>`
        + `<w:sectPr><w:pgBorders>${['top', 'left'].map((side) => `<w:${side} w:val="single" w:sz="8" w:space="4" ${side === 'top' ? line : 'w:color="336699"'}/>`).join('')}</w:pgBorders></w:sectPr></w:body></w:document>`,
    };
    const numbering = '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>'
      + `<w:rPr><w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/><w:color ${link}/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
    let { bytes } = await openAndSave(docxOf('', { styles: '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:rPrDefault></w:docDefaults>', numbering, files: parts }));
    for (let round = 0; round < 2; round++) {
      const f = unzipSync(bytes), body = strFromU8(f['word/document.xml']), num = strFromU8(f['word/numbering.xml']);
      expect(body).toContain(`<w:background ${line}/>`);
      expect(body).toMatch(new RegExp(`<w:pgBorders[^>]*><w:top [^>]*${line}/><w:left [^>]*w:color="336699"/>`));
      expect(body).toContain(glow);
      expect(num).toMatch(/<w:rFonts w:ascii="Georgia"[^>]*w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/);
      expect(num).toContain(`<w:color ${link}/>`);
      expect(body + num).not.toContain('themeLink');
      if (hasXmllint) expect(validateDocx(f).join('\n')).toBe('');
      ({ bytes } = await openAndSave(bytes));
    }
  });

  it('links the colours of shapes and their style until one is edited or the theme is another', async () => {
    const of = (mods = '') => `<a:schemeClr val="accent1">${mods}</a:schemeClr>`, light = '<a:lumMod val="60000"/><a:lumOff val="40000"/>';
    const shape = (look: string, style = '') => '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="952500" cy="952500"/><wp:docPr id="1" name="S"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
      + `<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${look}</wps:spPr>${style}`
      + '<wps:txbx><w:txbxContent><w:p><w:r><w:t>text</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
    const plain = shape(`<a:solidFill>${of(`${light}<a:alpha val="50000"/>`)}</a:solidFill><a:ln w="25400"><a:solidFill>${of()}</a:solidFill></a:ln>`
      + `<a:effectLst><a:outerShdw blurRad="50800" dist="38100" dir="2700000" algn="tl" rotWithShape="0">${of()}</a:outerShdw></a:effectLst>`);
    const graded = shape(`<a:gradFill><a:gsLst><a:gs pos="0">${of(light)}</a:gs><a:gs pos="100000"><a:srgbClr val="112233"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>`);
    const styled = shape('', `<wps:style><a:lnRef idx="2">${of()}</a:lnRef><a:fillRef idx="3">${of()}</a:fillRef><a:effectRef idx="2">${of()}</a:effectRef><a:fontRef idx="minor">${of()}</a:fontRef></wps:style>`);
    const bytes = docxOf(`${plain}${graded}${styled}<w:sectPr/>`, { files: { 'word/theme/theme1.xml': theme('336699') } });
    const shapes = (body: string) => body.split('<wps:wsp ').slice(1);
    const links = (body: string) => shapes(body).map((x) => [...x.matchAll(/<a:schemeClr /g)].length);
    const read = () => importDocx(bytes) as N, box = (r: N, i: number) => r.content.content.flatMap((b: N) => (b.type === 'textBox' ? [b] : (b.content ?? []).filter((c: N) => c.type === 'textBox')))[i];

    const out = await openAndSave(bytes);
    const body = strFromU8(out.files['word/document.xml']);
    expect(links(body)).toEqual([3, 1, 5]);
    expect(body).toContain(`<a:schemeClr val="accent1">${light}<a:alpha val="50000"/></a:schemeClr>`);
    // The style's own fill and text colour show, and the fill is left to it.
    expect(shapes(body)[2]).not.toContain('<a:solidFill themeRef');
    expect(shapes(body)[2]).toContain('<w:color w:val="336699" w:themeColor="accent1"/>');
    if (hasXmllint) expect(validateDocx(out.files).join('\n')).toBe('');
    expect(links(strFromU8((await openAndSave(out.bytes)).files['word/document.xml']))).toEqual([3, 1, 5]);

    const edited = read();
    Object.assign(box(edited, 0).attrs, { fillColor: '#C00000', strokeWidthPt: 5 });
    box(edited, 1).attrs.fillGradient.angle = 45;
    box(edited, 2).attrs.fillColor = '#C00000';
    const now = (await save(edited)).body;
    expect(links(now)).toEqual([2, 1, 5]);
    expect(now.split('<a:solidFill><a:srgbClr val="C00000">')).toHaveLength(3);

    for (const other of [[theme('AA0000')], []]) {
      const pasted = Object.assign(read(), { docxCompat: other });
      const there = (await save(pasted)).body;
      expect(links(there)).toEqual([0, 0, 0]);
      expect(there).not.toMatch(/wps:style| theme(Link|Ref)=/);
      expect(shapes(there)[2]).toMatch(/<a:solidFill><a:srgbClr val="336699"/);
    }
  });

  it('merges notes by place, and reads the mapping of the document', () => {
    expect(mergeThemeNotes('color.val/1/2/a+u.color/1/2/a', 'color.val/3/4/b')).toBe('u.color/1/2/a+color.val/3/4/b');
    const own = themeOfEntries([theme('336699'), '<w:clrSchemeMapping w:t1="accent1"/>'])!;
    expect(own.theme.slot('text1')).toBe('336699');
    expect(linkTheme('<w:rPr><w:themeLink w:val="color.val/336699/336699/text1"/><w:color w:val="336699"/></w:rPr>', own.theme)).toContain('w:themeColor="text1"');
  });
});

it('applies the modifiers of a drawing colour in their order, as Word shows them', () => {
  expect(modifiedColor('2E75B6', [['tint', 0.45], ['satMod', 4]])).toBe('9BC4FF');
  expect(modifiedColor('2E75B6', [['shade', 0.5]])).toBe('1F5485');
  expect(modifiedColor('4472C4', [['lumMod', 0.4], ['lumOff', 0.6]])).toBe('B4C7E7');
});
