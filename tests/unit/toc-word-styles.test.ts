// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Word updates an index in its built-in styles, so a DOCX holds them under Word's names and
// ids, and a contents made here brings them along.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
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
    const back: any = importDocx(bytes);
    const toc = back.content.content.find((n: any) => n.type === 'tableOfContents').attrs;
    expect(toc.levelStyles.slice(0, 2)).toEqual(['Contents 1', 'Contents 2']);
    expect(back.styles.paragraph['Contents 2'].para.indent).toBeCloseTo(0.5, 2);
    expect(toc.levelFormats ?? null).toBeNull();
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
