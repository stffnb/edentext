// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Columns of unequal width: the page draws them equal, the files keep them.
import { describe, expect, it } from 'vitest';
import { Editor, generateHTML, generateJSON } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { rtfDocument } from '../../src/lib/export/rtf';
import { columnWidthsFor } from '../../src/lib/utils/columnWidths';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { docxOf } from '../docxFixture';

type N = any;
const TEXT = 9072; // A4 between margins of 2.5 cm
const sect = (cols: string, type = 'continuous', page = '<w:pgSz w:w="11906" w:h="16838"/>') =>
  `<w:sectPr><w:type w:val="${type}"/>${page}<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/>${cols}</w:sectPr>`;
const para = (text: string, end = '') => `<w:p>${end ? `<w:pPr>${end}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const cols = (list: [number, number?][], attrs = '') =>
  `<w:cols w:num="${list.length}" w:equalWidth="0" w:space="720" ${attrs}>${list.map(([w, s]) => `<w:col w:w="${w}"${s == null ? '' : ` w:space="${s}"`}/>`).join('')}</w:cols>`;

const sections = (doc: N): N[] => doc.content.filter((n: N) => n.type === 'columns');
/** The widths and gaps a section would be written with, at the text width given. */
const sizes = (n: N, text = TEXT) => {
  const own = columnWidthsFor(n.attrs.widths, n.attrs.count, n.attrs.gapCm, (text / 1440) * 2.54);
  return own && [...own.widths, ...own.gaps];
};
const near = (got: number[] | null, want: number[]) => {
  expect(got).toHaveLength(want.length);
  got!.forEach((v, i) => expect(Math.abs(v - want[i]), `${got} / ${want}`).toBeLessThanOrEqual(3));
};
const margins = { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 };
const BUILD = { docx: buildDocx, odt: buildOdt } as const;
const READ = { docx: importDocx, odt: importOdt } as const;

describe('columns of unequal width', () => {
  const file = docxOf(
    para('one') + para('two', sect(cols([[2000, 500], [6572]], 'w:sep="1"')))
    + para('plain', sect(''))
    + para('three', sect(cols([[1500, 300], [4000, 900], [2372]])))
    + para('equal', sect('<w:cols w:num="2" w:space="500"/>'))
    + para('short', sect(cols([[3000, 500], [4000]])))
    + sect(''));
  const want = [[2000, 6572, 500], [1500, 4000, 2372, 300, 900], null, [3000, 4000, 500]];

  it.each([['docx', 'docx'], ['odt', 'odt'], ['docx', 'odt'], ['odt', 'docx']] as const)('keeps every section through %s, then %s', async (a, b) => {
    let doc: N = importDocx(file).content;
    for (const format of ['', a, b]) {
      // A reload keeps the JSON; HTML is what the clipboard and the editor's own parser see.
      if (format) doc = READ[format as 'odt'](await BUILD[format as 'odt'](generateJSON(generateHTML(doc, extensions), extensions), margins)).content;
      const got = sections(doc);
      expect(got.map((n) => [n.attrs.count, n.attrs.gapCm, !!n.attrs.separator])).toEqual([[2, 0.88, true], [3, 0.53, false], [2, 0.88, false], [2, 0.88, false]]);
      want.forEach((w, i) => (w ? near(sizes(got[i]), w) : expect(got[i].attrs.widths ?? null).toBeNull()));
    }
  });

  it('takes w:col only where equal widths are switched off, one per column', () => {
    const read = (xml: string) => sections(importDocx(docxOf(para('x') + sect(xml))).content)[0].attrs;
    const col = '<w:col w:w="2000" w:space="500"/><w:col w:w="6572"/>';
    expect(read(`<w:cols w:num="2" w:space="720">${col}</w:cols>`).widths ?? null).toBeNull();
    expect(read(`<w:cols w:num="3" w:equalWidth="0">${col}</w:cols>`).widths ?? null).toBeNull();
    expect(read(cols([[4286, 500], [4286]])).widths ?? null).toBeNull();
    // Equal shares of the text, as LibreOffice saves three equal columns.
    expect(read(cols([[2774, 500], [2524, 500], [2774]])).widths ?? null).toBeNull();
  });

  it('measures a section against its own page, and scales the widths to a page made wider', async () => {
    const wide = '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>';
    const doc = importDocx(docxOf(para('a', sect('')) + para('b') + sect(cols([[4000, 1000], [9004]]), 'nextPage', wide))).content as N;
    const hf = { ...EMPTY_HF_SET, pageCount: 2, sections: [EMPTY_HF_SET, { ...EMPTY_HF_SET, orientation: 'landscape' as const }] } as any;
    for (const f of ['docx', 'odt'] as const) {
      near(sizes(sections(READ[f](await BUILD[f](doc, margins, 'portrait', hf)).content)[0], 14004), [4000, 9004, 1000]);
      // Back on portrait paper the gap stays and the columns share the rest as before.
      near(sizes(sections(READ[f](await BUILD[f](doc, margins)).content)[0]), [2483, 5589, 1000]);
    }
  });

  it('follows the number of columns and the gap set in the editor', () => {
    const editor = new Editor({ extensions, content: importDocx(docxOf(para('one') + para('two') + sect(cols([[2000, 500], [6572]])))).content });
    const now = () => sections(editor.getJSON())[0];
    editor.commands.setTextSelection(2);
    expect(rtfDocument(editor.state.doc, { widthCm: 21, heightCm: 29.7, margins }, { title: '' })).toContain('\\colno1\\colw2000\\colsr500\\colno2\\colw6572');
    editor.commands.setColumnSeparator(true);
    editor.commands.setColumns(2);
    near(sizes(now()), [2000, 6572, 500]);
    editor.commands.setColumnGap(2);
    near(sizes(now()), [1853, 6085, 1134]);
    editor.commands.setColumns(3);
    expect(sizes(now())).toBeNull();
    // One undo takes back the quick run of changes.
    editor.commands.undo();
    near(sizes(now()), [2000, 6572, 500]);
    // Some of its paragraphs taking another number leaves the rest its widths.
    editor.commands.setTextSelection({ from: 2, to: 3 });
    editor.commands.setColumns(3);
    expect(sections(editor.getJSON()).map((n) => sizes(n) !== null)).toEqual([false, true]);
    editor.destroy();
  });
});
