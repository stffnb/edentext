// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Word updates an index in its built-in styles, so a DOCX holds them under Word's names and
// ids, and a contents made here brings them along.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';

const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };
const save = async (content: any, styles: any) => {
  const bytes = await buildDocx(content, MARGINS, 'portrait', undefined, null, 'A4', styles);
  const files = unzipSync(bytes), xml = strFromU8(files['word/styles.xml']);
  // id → [name, custom, element]; a second definition of an id fails.
  const styleOf = new Map<string, [string, boolean, string]>();
  for (const [el, attrs, name] of xml.matchAll(/<w:style ([^>]*)><w:name w:val="([^"]*)"\/>[\s\S]*?<\/w:style>/g)) {
    const id = /w:styleId="([^"]*)"/.exec(attrs)![1];
    expect(styleOf.has(id), `${id} twice`).toBe(false);
    styleOf.set(id, [name, attrs.includes('customStyle'), el]);
  }
  return { bytes, styleOf, body: strFromU8(files['word/document.xml']) };
};
const row = (text: string, level: number) => ({ text, level, page: 1 });
const doc = (attrs: object) => ({ type: 'doc', content: [
  { type: 'tableOfContents', attrs: { index: 'toc', title: 'Contents', maxLevel: 3, entries: [row('One', 1), row('Two', 2)], ...attrs } },
  { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
] });

describe("Word's index styles in DOCX", () => {
  it('writes the index styles of a file under the names and ids Word gives them', async () => {
    const styles: any = builtinStyleSheet();
    const own = ['Contents 1', 'Contents 2', 'Index 1', 'table of figures', 'TOC Heading', 'Bibliography', 'My Contents 1'];
    for (const name of own) styles.paragraph[name] = { name, parent: name === 'Contents 2' ? 'Contents 1' : null, para: { spaceAfter: 5 }, text: {} };
    for (let i = 0; i < 2; i++) {
      const { bytes, styleOf, body } = await save(doc({ levelStyles: ['Contents 1', 'Contents 2'] }), styles);
      const named = ['TOC1', 'TOC2', 'Index1', 'TableofFigures', 'TOCHeading', 'Bibliography', 'MyContents1'].map((id) => styleOf.get(id)?.slice(0, 2));
      expect(named).toEqual([['toc 1', false], ['toc 2', false], ['index 1', false], ['table of figures', false], ['TOC Heading', false], ['Bibliography', false], ['My Contents 1', true]]);
      expect(styleOf.get('TOC2')![2]).toContain('<w:basedOn w:val="TOC1"/>');
      expect(body.match(/<w:pStyle w:val="(?!Normal)[^"]*"/g)).toEqual(['<w:pStyle w:val="TOC1"', '<w:pStyle w:val="TOC2"']);
      expect(Object.keys((importDocx(bytes) as any).styles.paragraph)).toEqual(expect.arrayContaining(['Contents 1', 'Contents 2']));
    }
  });

  it('defines them for a contents made here, as the page draws its rows', async () => {
    const { bytes, styleOf, body } = await save(doc({ leader: '-' }), builtinStyleSheet());
    expect([1, 2, 3, 4].map((l) => styleOf.has(`TOC${l}`))).toEqual([true, true, true, false]);
    expect(styleOf.get('TOC2')![2]).toMatch(/<w:tab w:val="right" w:leader="hyphen" w:pos="9638"\/><\/w:tabs><w:ind w:left="28[34]"\/>/);
    expect(body).toContain('<w:pStyle w:val="TOC2"');
  });

  // [attrs, styles] of a saved file's contents after reopening, `edit` changing its parts first.
  const reopen = (bytes: Uint8Array, edit: (xml: string, part: string) => string = (x) => x) => {
    const files = unzipSync(bytes);
    for (const part of ['word/styles.xml', 'word/document.xml']) files[part] = strToU8(edit(strFromU8(files[part]), part));
    const { content, styles } = importDocx(zipSync(files)) as any;
    return { content, styles, tocs: content.content.filter((n: any) => n.type === 'tableOfContents').map((n: any) => n.attrs) };
  };

  it('reads a contents made here back without them, save after save', async () => {
    const made: any = doc({ leader: '-' });
    // A second one with its numbers elsewhere: the rows keep both stops, the style neither.
    made.content.push({ type: 'tableOfContents', attrs: { index: 'toc', title: '', maxLevel: 2, tabPosCm: 9, entries: [row('One', 1)] } }, made.content[1]);
    const first = reopen((await save(made, builtinStyleSheet())).bytes);
    expect(first.tocs.map((a: any) => [a.levelStyles, a.levelFormats, a.leader, a.tabPosCm])).toEqual([[undefined, undefined, '-', undefined], [undefined, undefined, undefined, 9]]);
    expect(Object.keys(first.styles.paragraph).filter((n) => /^Contents \d/.test(n))).toEqual([]);
    const again = await save(first.content, first.styles);
    expect(again.styleOf.get('TOC1')![2]).not.toContain('<w:tabs>');
    expect(reopen(again.bytes)).toEqual(first);
    // Deepened after reopening: every level has its style again, and none on the way back.
    Object.assign(first.content.content.find((n: any) => n.type === 'tableOfContents').attrs, { maxLevel: 5, entries: [1, 2, 3, 4, 5].map((l) => row(`Row ${l}`, l)) });
    const deep = await save(first.content, first.styles);
    expect([1, 2, 3, 4, 5, 6].map((l) => deep.styleOf.has(`TOC${l}`))).toEqual([true, true, true, true, true, false]);
    expect(reopen(deep.bytes).content).toEqual(first.content);
  });

  it('knows them in a file another program saved, and takes changed ones as the file’s own', async () => {
    const { bytes } = await save(doc({ leader: '-' }), builtinStyleSheet());
    // Ids in the program's language, and rows that leave what the style says to it.
    const renamed = reopen(bytes, (xml, part) => (part === 'word/styles.xml' ? xml : xml.replace(/(<w:pStyle w:val="TOC\d"\/>)[\s\S]*?<\/w:pPr>/g, '$1</w:pPr>'))
      .replace(/"TOC(\d)"/g, '"Verzeichnis$1"').replace(/w:val="Normal"\/>(?=<w:(?:next|uiPriority))/g, 'w:val="Standard"/>').replace('w:styleId="Normal"', 'w:styleId="Standard"'));
    expect(renamed.tocs[0]).toEqual(reopen(bytes).tocs[0]);
    // An unchanged style as LibreOffice saves it.
    const saved = reopen(bytes, (xml, part) => (part === 'word/document.xml' ? xml : xml.replace(/<w:style [^>]*w:styleId="TOC\d"[\s\S]*?<\/w:style>/g, (style) => style
      .replace('<w:tabs>', '<w:tabs><w:tab w:val="clear" w:pos="709"/>').replace('w:left=', 'w:start=').replace('</w:style>', '<w:rPr></w:rPr></w:style>'))));
    expect(saved.tocs[0]).toEqual(reopen(bytes).tocs[0]);
    const edits: [RegExp, string][] = [
      [/(<w:name w:val="toc 3"\/>[\s\S]*?)<w:pPr>/, '$1<w:pPr><w:spacing w:after="100"/>'],
      [/(<w:name w:val="toc 1"\/>[\s\S]*?)w:leader="hyphen"/, '$1w:leader="dot"'],
      [/(<w:name w:val="toc 2"\/>[\s\S]*?<\/w:pPr>)/, '$1<w:rPr><w:b/></w:rPr>'],
      [/(<w:name w:val="toc 2"\/>[\s\S]*?w:rsid w:val=")\w+/, '$100AB12CD'],
      [/<\/w:styles>/, '<w:style w:type="paragraph" w:styleId="TOC4"><w:name w:val="toc 4"/><w:basedOn w:val="Normal"/></w:style></w:styles>'],
    ];
    for (const [from, to] of edits) {
      const { tocs, styles } = reopen(bytes, (xml, part) => (part === 'word/styles.xml' ? xml.replace(from, to) : xml));
      expect(tocs[0].levelStyles, to).toEqual(['Contents 1', 'Contents 2', 'Contents 3']);
      expect(styles.paragraph['Contents 2'].para.indent, to).toBeCloseTo(0.5, 2);
    }
  });

  it("leaves rows a file formatted itself, and a file's own level style, alone", async () => {
    const formatted = await save(doc({ levelFormats: [{ para: { spaceAfter: 6 }, text: {} }] }), builtinStyleSheet());
    expect(formatted.styleOf.has('TOC1')).toBe(false);
    const styles: any = builtinStyleSheet();
    styles.paragraph['Contents 1'] = { name: 'Contents 1', parent: null, para: { indent: 3 }, text: {} };
    const { body } = await save(doc({}), styles);
    expect(body.match(/<w:pStyle w:val="(?!Normal)[^"]*"/g)).toEqual(['<w:pStyle w:val="TOC2"']);
  });
});
