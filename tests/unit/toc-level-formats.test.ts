// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Formatting given to an index's rows themselves, over (or without) their level's style,
// is held per level and survives a save through either format.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { styleCss } from '../../src/lib/styles/styleSheet';
import { drawIndexRows, levelTextStops, tocAttrsOf } from '../../src/lib/editor/extensions/tableOfContents';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };
const run = (inner: string, rpr = '') => `<w:r>${rpr && `<w:rPr>${rpr}</w:rPr>`}${inner}</w:r>`;
const mark = (type: string) => run(`<w:fldChar w:fldCharType="${type}"/>`);
type Row = [ppr: string, rpr: string, text: string];

const file = (rows: Row[]) => zipSync({
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>${rows.map(([ppr, rpr, text], i) =>
    `<w:p><w:pPr>${ppr}</w:pPr>${i ? '' : mark('begin') + run('<w:instrText> TOC \\o "1-3" </w:instrText>') + mark('separate')}`
    + run(`<w:t>${text}</w:t>`, rpr) + run('<w:tab/>', rpr) + run('<w:t>1</w:t>', rpr) + (i === rows.length - 1 ? mark('end') : '') + '</w:p>').join('')}
    <w:p>${run('<w:t>After</w:t>')}</w:p></w:body></w:document>`),
  'word/styles.xml': strToU8(`<?xml version="1.0"?><w:styles xmlns:w="${W}">
    <w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
    <w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:pPr><w:spacing w:after="100"/></w:pPr></w:style></w:styles>`),
});

const toc = (doc: any) => doc.content.content.find((n: any) => n.type === 'tableOfContents').attrs;
const SPACED = '<w:spacing w:before="60" w:line="240" w:lineRule="auto"/>';
const LINK = '<w:color w:val="1155CC"/><w:u w:val="single"/>';

const CASES: [string, Row[], unknown[]][] = [
  ['rows without a style', [
    [`${SPACED}<w:ind w:left="567"/>`, LINK, 'One'],
    [`${SPACED}<w:ind w:left="1134"/>`, LINK, 'Two'],
  ], [
    { para: { spaceBefore: 3, lineHeight: '1', indent: 1 }, text: { underline: true, color: '#1155CC' } },
    { para: { spaceBefore: 3, lineHeight: '1', indent: 2 }, text: { underline: true, color: '#1155CC' } },
  ]],
  ['rows over their level style, one differing from the rest', [
    ['<w:pStyle w:val="TOC1"/><w:spacing w:after="240"/>', '', 'One'],
    ['<w:pStyle w:val="TOC1"/><w:spacing w:after="240"/>', '<w:b/>', 'Two'],
    ['<w:pStyle w:val="TOC1"/><w:spacing w:after="240"/>', '', 'Three'],
  ], [{ para: { spaceAfter: 12 }, text: {} }]],
];

describe('direct formatting on index rows', () => {
  it.each(CASES)('%s', async (_name, rows, formats) => {
    const doc: any = importDocx(file(rows));
    expect(toc(doc).levelFormats).toMatchObject(formats);
    const styles = toc(doc).levelStyles ?? null;
    const back: [string, any][] = [
      ['docx', importDocx(await buildDocx(doc.content, MARGINS, 'portrait', undefined, null, 'A4', doc.styles))],
      ['odt', importOdt(await buildOdt(doc.content, MARGINS, 'portrait', undefined, null, 'A4', doc.styles))],
    ];
    for (const [format, saved] of back) {
      expect(toc(saved).levelFormats, format).toMatchObject(formats);
      expect(toc(saved).levelStyles ?? null, format).toEqual(styles);
      expect(toc(saved).entries, format).toEqual(toc(doc).entries);
    }
  });

  it('leaves a plain index without any', () => {
    expect(toc(importDocx(file([['<w:pStyle w:val="TOC1"/>', '', 'One']]))).levelFormats).toBeUndefined();
  });

  it('draws them on each row, also from the saved element', () => {
    const el = document.createElement('div');
    el.dataset.tocFormats = JSON.stringify([{ para: { spaceBefore: 3 }, text: { color: '#1155CC' } }]);
    const [one, two] = drawIndexRows(el, tocAttrsOf(el), [{ text: 'One', level: 1, page: 1 }, { text: 'Two', level: 2, page: 1 }]);
    expect(one.style.getPropertyValue('--space-before')).toBe('3pt');
    expect(one.style.color).not.toBe('');
    expect(two.style.getPropertyValue('--space-before')).toBe('');
    expect(two.style.getPropertyValue('--ind')).toBe('0.5cm');
    const [tabbed] = drawIndexRows(document.createElement('div'), { index: 'toc', levelFormats: [{ para: { tabStops: '1.5l' }, text: {} }] }, [{ text: '1\tOne', level: 1, page: 1 }]);
    expect(tabbed.dataset.stops).toBe('1.5');
    expect(tabbed.querySelector('.toc-tab')?.nextSibling?.textContent).toBe('One');
    const stops = drawIndexRows(document.createElement('div'), { index: 'toc', tabPosCm: 12, levelTabs: [null, 9, 0] },
      [1, 2, 3].map((level) => ({ text: 'Row', level, page: 1 })));
    expect(stops.map((r) => r.style.paddingInlineEnd)).toEqual(['max(0px, 100% - 453.543px)', 'max(0px, 100% - 340.157px)', '']);
  });

  it('underlines a level whose style says so', () => {
    const css = styleCss({ paragraph: { 'Contents 1': { name: 'Contents 1', parent: null, para: {}, text: { underline: true } } } } as never);
    expect(css).toContain('.toc-entry[data-style="Contents 1"] {\n  text-decoration: underline;');
  });
});

// The page draws the title of an index without a style of its own like a chapter heading.
it('a new index saves its title in the look of the first heading', async () => {
  const index = { type: 'tableOfContents', attrs: { index: 'toc', title: 'Contents', entries: [{ text: 'One', level: 1, page: 1 }] } };
  const doc = { type: 'doc', content: [index, { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'One' }] }] };
  const word = (await importDocx(await buildDocx(doc as any, MARGINS))).content.content as any[];
  expect(word[0].type).toBe('paragraph');
  expect(word[0].attrs).toMatchObject({ spaceBefore: 12, spaceAfter: 6 });
  expect(word[0].content[0].marks).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'bold' }),
    { type: 'textStyle', attrs: expect.objectContaining({ fontSize: '18pt', fontFamily: 'Liberation Sans' }) }]));
  const odf = strFromU8(unzipSync(await buildOdt(doc as any, MARGINS))['content.xml']);
  const name = /<text:index-title\b[\s\S]*?<text:p text:style-name="([^"]+)"/.exec(odf)![1];
  const style = new RegExp(`<style:style style:name="${name}"[\\s\\S]*?</style:style>`).exec(odf)![0];
  for (const part of ['parent-style-name="Standard"', 'margin-top="12pt"', 'margin-bottom="6pt"', 'font-size="18pt"', 'font-weight="bold"', 'style:font-name="Arial"']) expect(style).toContain(part);
});

// A number, a tab and the title: the tab's stop stands on the rows or in their style.
it.each(['rows', 'style', 'none'])('numbered rows keep the stop of their title (%s)', async (where) => {
  const LEFT = '<w:tab w:val="left" w:pos="567"/>';
  const files = unzipSync(file([[`<w:pStyle w:val="TOC1"/><w:tabs>${where === 'rows' ? LEFT : ''}<w:tab w:val="right" w:pos="9000"/></w:tabs>`, '', '1</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>One']]));
  if (where === 'style') files['word/styles.xml'] = strToU8(strFromU8(files['word/styles.xml']).replace('<w:pPr><w:spacing w:after="100"/>', `<w:pPr><w:tabs>${LEFT}</w:tabs><w:spacing w:after="100"/>`));
  const doc = importDocx(zipSync(files));
  // Without any the title stands as far in as a new contents of Word's has it: two em.
  const cm = where === 'none' ? (2 * (doc.styles!.paragraph['toc 1']?.text.fontSizePt ?? doc.styles!.paragraph.Standard?.text.fontSizePt ?? 12) * 2.54) / 72 : 1;
  const stops = (d: typeof doc) => levelTextStops(toc(d), 1, toc(d).entries, d.styles!).stops.map((x) => x.pos);
  const save = (d: typeof doc) => [d.content as any, MARGINS, undefined, undefined, undefined, undefined, d.styles, undefined, 'max'] as const;
  expect(toc(doc).entries[0].text).toBe('1\tOne');
  if (where !== 'none') expect(stops(doc)).toEqual([1]);
  const word = await buildDocx(...save(doc)), odf = await buildOdt(...save(doc));
  if (where !== 'style') expect(strFromU8(unzipSync(word)['word/document.xml'])).toMatch(/<w:tab w:val="left" w:pos="\d{3}"\/><w:tab w:val="right"/);
  const xml = strFromU8(unzipSync(odf)['content.xml']);
  expect(xml).toMatch(/<style:tab-stop style:position="[\d.]+cm" style:type="left"\/><style:tab-stop [^>]*style:type="right"/);
  expect(xml).toMatch(/<text:index-entry-chapter text:display="number"\/><text:index-entry-tab-stop style:type="left" style:position="[\d.]+cm"\/><text:index-entry-text\/>/);
  for (const back of [importDocx(word), importOdt(odf)] as any[]) {
    expect(toc(back).entries).toEqual(toc(doc).entries);
    if (where !== 'none') expect(stops(back)[0]).toBeCloseTo(cm, 1);
    expect(toc(back).leader ?? null).toBe(toc(doc).leader ?? null);
  }
});
