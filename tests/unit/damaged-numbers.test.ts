// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// One absurd number in a file must cost neither its opening nor its saving.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { rtfDocument } from '../../src/lib/export/rtf';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
import { importRtf } from '../../src/lib/import/rtf';
import { importOdt } from '../../src/lib/import/odt';
import { chicagoMark } from '../../src/lib/storage/noteSettings';
import { formatOrdinal } from '../../src/lib/utils/orderedListTypes';

const para = (attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text: 'a' }] });
const doc = (...content: object[]) => ({ type: 'doc', content }) as any;
function patched(bytes: Uint8Array, part: string, from: RegExp, to: string): Uint8Array {
  const zip = unzipSync(bytes), xml = strFromU8(zip[part]);
  expect(xml).toMatch(from);
  return zipSync({ ...zip, [part]: strToU8(xml.replace(from, to)) });
}

describe('an absurd number in a file', () => {
  it('leaves a table without a grid its columns', async () => {
    const table = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [para()] }] }] };
    const bytes = patched(patched(await buildDocx(doc(table)), 'word/document.xml', /<w:tblGrid>.*?<\/w:tblGrid>/s, ''),
      'word/document.xml', /<w:tr\b[^>]*>(?:<w:trPr\/>)?/, '<w:tr><w:trPr><w:gridAfter w:val="4000000000"/></w:trPr>');
    expect(JSON.stringify(importDocx(bytes).content)).toContain('"text":"a"');
  });

  it('gives up a negative line spacing, which no DOCX can be written with', async () => {
    const spaced = doc(para({ lineHeight: '1.5' }));
    const docx = importDocx(patched(await buildDocx(spaced), 'word/document.xml', /w:line="360"/, 'w:line="-360"'));
    const odt = importOdt(patched(await buildOdt(spaced), 'content.xml', /fo:line-height="150%"/, 'fo:line-height="-150%"'));
    for (const { content } of [docx, odt]) expect((await buildDocx(content as any)).length).toBeGreaterThan(0);
  });

  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
  const saves = async (read: any) => {
    const args = [read.margins ?? undefined, read.orientation ?? undefined, undefined, undefined, read.format ?? undefined, read.styles ?? undefined];
    for (const build of [buildDocx, buildOdt] as any[]) expect((await build(read.content, ...args)).length).toBeGreaterThan(0);
  };

  it('leaves a picture as large as a DOCX can hold', async () => {
    const picture = doc({ type: 'paragraph', content: [{ type: 'image', attrs: { src: PNG, width: 96, height: 96 } }] });
    await saves(importOdt(patched(await buildOdt(picture), 'content.xml', /svg:width="[^"]*"/g, 'svg:width="1000000000cm"')));
    await saves(importDocx(patched(await buildDocx(picture), 'word/document.xml', /cx="\d+"/g, 'cx="100000000000000"')));
  });

  it('gives up a negative text size, padding and page', async () => {
    const boxed = doc({ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type: 'textStyle', attrs: { fontSize: '20pt', textBorder: '1pt solid #ff0000', textBorderPadding: 3 } }] }] });
    const [docx, odt] = [await buildDocx(boxed), await buildOdt(boxed)];
    for (const [part, from, to] of [['word/document.xml', /w:sz w:val="40"/, 'w:sz w:val="-40"'], ['word/document.xml', /w:space="3"/, 'w:space="-3"'], ['word/document.xml', /w:h="\d+"/, 'w:h="-9"'], ['word/document.xml', /w:h="\d+"/, 'w:h="1e23"']] as const) await saves(importDocx(patched(docx, part, from, to)));
    for (const [part, from, to] of [['content.xml', /fo:font-size="20pt"/, 'fo:font-size="-20pt"'], ['content.xml', /loext:padding="[^"]*"/, 'loext:padding="-3pt"'], ['styles.xml', /fo:page-height="[^"]*"/, 'fo:page-height="-9cm"']] as const) await saves(importOdt(patched(odt, part, from, to)));
    await saves(importRtf(strToU8('{\\rtf1\\paperh-9 a}')));
  });

  it('shows text of size 0 at the size of its style', async () => {
    const small = doc({ type: 'paragraph', attrs: { fontSize: '20pt' }, content: [{ type: 'text', text: 'a', marks: [{ type: 'textStyle', attrs: { fontSize: '20pt' } }] }] });
    const reads = [importDocx(patched(await buildDocx(small), 'word/document.xml', /(w:szC?s? w:val=)"40"/g, '$1"0"')),
      importOdt(patched(await buildOdt(small), 'content.xml', /="20pt"/g, '="0pt"'))];
    for (const { content } of reads) expect(JSON.stringify(content)).not.toMatch(/"fontSize":"/);
  });

  it('gives a check box its own symbol where the file names none XML can hold', async () => {
    const tabbed = doc({ type: 'paragraph', content: [{ type: 'contentControl', attrs: { kind: 'checkbox', checkedChar: '☒', uncheckedChar: '☐' } }, { type: 'text', text: 'a' }] });
    const docx = await buildDocx(tabbed);
    for (const [from, to] of [...['0', '1F', 'D800', 'FFFF', '110000'].map((v) => [/(<w14:checkedState w14:val=")[^"]*/, `$1${v}`])] as [RegExp, string][]) {
      const read = importDocx(patched(docx, 'word/document.xml', from, to));
      await saves(read);
      expect(JSON.stringify(importDocx(await buildDocx(read.content as any)).content)).toContain('"text":"a"');
    }
  });

  it('is written to RTF as a number RTF has', () => {
    const node = getSchema(extensions).nodeFromJSON(doc(
      { type: 'paragraph', attrs: { lineHeight: '1e23' }, content: [{ type: 'textBox', attrs: { width: 90, height: 40, paddingCm: 1e23 }, content: [para()] }] }));
    const rtf = rtfDocument(node, { widthCm: 21, heightCm: 29.7, margins: { top: 2, right: 2, bottom: 2, left: 2 },
      hf: { header: doc({ type: 'paragraph', content: [{ type: 'chapterField', attrs: { level: 1e23 } }] }) } } as any, { title: 'T' } as any);
    expect(rtf).toContain('STYLEREF 9');
    expect(rtf).not.toMatch(/\de[+]\d/);
  });

  it('is counted in digits where letters would grow with it', () => {
    for (const format of ['i', 'I', 'aa', 'AA'] as const) expect(formatOrdinal(1e9, format)).toBe('1000000000');
    expect(chicagoMark(1e9)).toBe('1000000000');
    expect(formatOrdinal(3999, 'I')).toBe('MMMCMXCIX');
  });
});
