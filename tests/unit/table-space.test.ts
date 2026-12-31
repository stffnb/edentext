// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { builtinStyleSheet, resolveStyle } from '../../src/lib/styles/styleSheet';
import { strandedTableSpace, tableSpaceToParagraphs } from '../../src/lib/export/tableSpace';
import { rtfDocument } from '../../src/lib/export/rtf';
import { importRtf } from '../../src/lib/import/rtf';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';

const p = (attrs: object = {}, type = 'paragraph') => ({ type, attrs, content: [{ type: 'text', text: 'x' }] });
const table = (attrs: object, content: object[] = [p()]) => ({ type: 'table', attrs, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content }] }] });
const CM = 72 / 2.54;
const spaces = (kids: any[]) => kids.map((n) => [n.attrs?.spaceBefore ?? null, n.attrs?.spaceAfter ?? null]);

describe('the space above and below a table where the format has none', () => {
  const doc = { type: 'doc', content: [p({ spaceAfter: 6 }), table({ marginTop: 1, marginBottom: 0.5 }), p({ level: 1 }, 'heading')] };
  const sheet = builtinStyleSheet();
  const head = resolveStyle(sheet, 'Heading 1').para.spaceBefore!;

  it('goes to the paragraphs beside it, by the document\'s way of measuring', () => {
    const added = spaces(tableSpaceToParagraphs(doc, sheet, 'add', false).content);
    expect(added[0][1]).toBeCloseTo(6 + CM, 1);
    expect(added[2][0]).toBeCloseTo(head + CM / 2, 1);
    expect(spaces(tableSpaceToParagraphs(doc, sheet, 'max', true).content)[2][0]).toBeCloseTo(Math.max(head, CM / 2), 1);
    const plain = { type: 'doc', content: [p(), table({}), p()] };
    expect(tableSpaceToParagraphs(plain, sheet, 'add', false)).toBe(plain);
  });

  it('starts from no space for plain text in a cell', () => {
    const own = builtinStyleSheet();
    own.paragraph.Standard.para.spaceAfter = 8;
    const nested = { type: 'doc', content: [table({}, [p(), table({ marginTop: 1 }), p()])] };
    const cell = (tableSpaceToParagraphs(nested, own, 'add', false) as any).content[0].content[0].content[0].content;
    expect(spaces(cell)[0][1]).toBeCloseTo(CM, 1);
  });

  it('is named only where no paragraph can take it', () => {
    expect(strandedTableSpace(doc.content)).toBe(false);
    expect(strandedTableSpace([p(), table({ marginBottom: 1 }), table({}), p()])).toBe(true);
    expect(strandedTableSpace([table({ marginTop: 1 }), p()])).toBe(false);
  });

  it('stays in a saved RTF and DOCX', async () => {
    const node = getSchema(extensions).nodeFromJSON(doc);
    const rtf = rtfDocument(node, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }, sheet);
    const docx = await buildDocx(node.toJSON());
    for (const back of [importRtf(new TextEncoder().encode(rtf)).content, (await importDocx(docx)).content] as any[]) {
      const got = spaces(back.content);
      expect(got[0][1]).toBeCloseTo(6 + CM, 0);
      expect(got[2][0]).toBeCloseTo(head + CM / 2, 0);
    }
  });
});
