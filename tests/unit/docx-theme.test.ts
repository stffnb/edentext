import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { docxOf } from '../docxFixture';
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
    ...Array(16).fill(undefined), r.recordLock, r.justifyShrink, r.justifyBeforeBreak, r.docxCompat ?? [], null, null));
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

  it('merges notes by place, and reads the mapping of the document', () => {
    expect(mergeThemeNotes('color.val/1/2/a+u.color/1/2/a', 'color.val/3/4/b')).toBe('u.color/1/2/a+color.val/3/4/b');
    const own = themeOfEntries([theme('336699'), '<w:clrSchemeMapping w:t1="accent1"/>'])!;
    expect(own.theme.slot('text1')).toBe('336699');
    expect(linkTheme('<w:rPr><w:themeLink w:val="color.val/336699/336699/text1"/><w:color w:val="336699"/></w:rPr>', own.theme)).toContain('w:themeColor="text1"');
  });
});
