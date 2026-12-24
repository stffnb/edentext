// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { openAndSave } from '../docxAudit';
import { docxOf, W_NS } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';
import { linkTheme, mergeThemeNotes, themeOfEntries } from '../../src/lib/utils/docxTheme';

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

  it('merges notes by place, and reads the mapping of the document', () => {
    expect(mergeThemeNotes('color.val/1/2/a+u.color/1/2/a', 'color.val/3/4/b')).toBe('u.color/1/2/a+color.val/3/4/b');
    const own = themeOfEntries([theme('336699'), '<w:clrSchemeMapping w:t1="accent1"/>'])!;
    expect(own.theme.slot('text1')).toBe('336699');
    expect(linkTheme('<w:rPr><w:themeLink w:val="color.val/336699/336699/text1"/><w:color w:val="336699"/></w:rPr>', own.theme)).toContain('w:themeColor="text1"');
  });
});
