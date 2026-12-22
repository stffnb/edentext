// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Table properties of a DOCX nobody draws: kept across saves and edits, dropped by the
// edit that overtakes them. docx-coverage.test.ts holds the list of names.
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { strFromU8, unzipSync } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { normalizeTableRaw } from '../../src/lib/utils/docxTableRaw';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';

const tc = (t: string, tcPr = '') => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${tcPr}</w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const FILE = docxOf(`<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr>
  <w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
  <w:tr><w:tblPrEx><w:jc w:val="center"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPrEx>
    <w:trPr><w:gridAfter w:val="1"/><w:wAfter w:w="2000" w:type="dxa"/><w:jc w:val="center"/></w:trPr>
    ${tc('a', '<w:tcBorders><w:insideH w:val="single" w:sz="4" w:space="0" w:color="C00000"/></w:tcBorders><w:shd w:val="pct25" w:color="C00000" w:fill="FFFF00"/><w:textDirection w:val="tbRlV"/><w:vAlign w:val="both"/><w:hideMark/>')}${tc('b')}</w:tr>
  <w:tr><w:trPr><w:tblCellSpacing w:w="20" w:type="dxa"/><w:hidden/></w:trPr>${tc('c')}${tc('d')}${tc('e')}</w:tr></w:tbl><w:p/>`);
const KEPT = ['w:tblPrEx>', 'w:gridAfter w:val="1"', 'w:wAfter ', 'w:jc w:val="center"', 'w:insideH w:val="single" w:sz="4"', 'w:val="pct25"',
  'w:val="tbRlV"', 'w:val="both"', 'w:hideMark/', 'w:tblCellSpacing w:w="20"', 'w:hidden/'];

const TABLE = docxOf(`<w:tbl><w:tblPr><w:tblpPr w:leftFromText="141" w:rightFromText="141" w:vertAnchor="margin" w:horzAnchor="page" w:tblpXSpec="center" w:tblpYSpec="bottom"/>
  <w:tblOverlap w:val="never"/><w:tblW w:w="2500" w:type="pct"/><w:tblCellSpacing w:w="30" w:type="dxa"/><w:shd w:val="pct10" w:color="auto" w:fill="FFFF00"/></w:tblPr>
  <w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
  <w:tr>${tc('x', '<w:shd w:val="clear" w:color="auto" w:fill="00FFFF"/>')}${tc('y', '<w:shd w:val="clear" w:color="auto" w:fill="00FFFF"/>')}</w:tr></w:tbl><w:p><w:r><w:t>z</w:t></w:r></w:p>
  <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>`);

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
let editor: Editor;
const open = (bytes: Uint8Array) => {
  editor = new Editor({ element: document.createElement('div'), extensions, content: importDocx(bytes).content as never });
};
const save = () => buildDocx(editor.getJSON() as never);
const xmlOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']);
const count = (xml: string, s: string) => xml.split(s).length - 1;
const caretIn = (text: string) => {
  let at = 0;
  editor.state.doc.descendants((n, pos) => { if (n.isText && n.text === text) at = pos; });
  editor.commands.setTextSelection(at);
};
afterEach(() => editor.destroy());

describe('table properties the editor does not draw', () => {
  it('come through two saves and an HTML reload, in the order the schema asks for', async () => {
    open(FILE);
    editor.commands.setContent(editor.getHTML());
    const first = await save();
    if (hasXmllint) expect(validateDocx(unzipSync(first)).join('\n')).toBe('');
    open(first);
    const again = xmlOf(await save());
    for (const s of KEPT) expect([s, count(xmlOf(first), s) > 0, count(again, s)]).toEqual([s, true, count(xmlOf(first), s)]);
    expect(count(again, '<w:tc>')).toBe(5);
  });

  it('give way to what the user sets, and come back with undo', async () => {
    open(FILE);
    caretIn('a');
    editor.chain().setCellAttribute('backgroundColor', '#00FF00').setCellAttribute('verticalAlign', 'middle').setCellAttribute('textFlow', null).run();
    caretIn('c');
    editor.commands.insertContent('typed ');
    editor.commands.updateAttributes('table', { align: 'right' });
    const xml = xmlOf(await save());
    for (const s of ['w:val="pct25"', 'w:val="both"', 'w:val="tbRlV"', 'w:hidden', 'w:jc w:val="center"']) expect([s, xml.includes(s)]).toEqual([s, false]);
    expect(xml).toContain('w:fill="00FF00"');
    while (editor.can().undo()) editor.commands.undo();
    expect(xmlOf(await save())).toContain('w:val="pct25"');
  });

  it('leave a new row visible and whole', async () => {
    for (const [at, cells] of [['a', 8], ['c', 8]] as const) {
      open(FILE);
      caretIn(at);
      editor.commands.addRowAfter();
      const xml = xmlOf(await save());
      expect([at, count(xml, '<w:hidden'), count(xml, '<w:gridAfter'), count(xml, '<w:tc>')]).toEqual([at, 1, 1, cells]);
    }
  });

  it('measure a floating table by its share of the text once', () => {
    open(TABLE);
    editor.state.doc.descendants((n) => { if (n.type.name === 'table') expect(n.attrs.marginRight).toBe(0); });
  });

  it('take only listed names and plain values', () => {
    open(FILE);
    for (const val of ['foo', 'pct11', 'thinhorzStripe']) expect([val, normalizeTableRaw('table', [{ n: 'shd', a: { val } }])]).toEqual([val, null]);
    for (const val of ['foo', 'apples']) expect([val, normalizeTableRaw('cell', [{ n: 'tcBorders', c: [{ n: 'insideH', a: { val } }] }])]).toEqual([val, null]);
    const bad = [{ n: 'shd', a: { val: '"/><w:x', fill: 'red' } }, { n: 'altChunk', a: { id: 'rId1' } }, { n: 'vAlign', a: { val: 'both', x: '1' } }, null, { n: '__proto__' }];
    expect(normalizeTableRaw('cell', JSON.stringify(bad))).toEqual([{ n: 'vAlign', a: { val: 'both' } }]);
    expect(normalizeTableRaw('cell', '{')).toBeNull();
  });
});
