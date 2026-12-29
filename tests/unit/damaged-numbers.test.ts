// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// One absurd number in a file must cost neither its opening nor its saving.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importDocx } from '../../src/lib/import/docx';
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

  it('is counted in digits where letters would grow with it', () => {
    for (const format of ['i', 'I', 'aa', 'AA'] as const) expect(formatOrdinal(1e9, format)).toBe('1000000000');
    expect(chicagoMark(1e9)).toBe('1000000000');
    expect(formatOrdinal(3999, 'I')).toBe('MMMCMXCIX');
  });
});
