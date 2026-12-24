// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Table properties of a DOCX nobody draws: kept across saves and edits, dropped by the
// edit that overtakes them. docx-coverage.test.ts holds the list of names.
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { CellSelection } from '@tiptap/pm/tables';
import { strFromU8, unzipSync } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { normalizeTableRaw } from '../../src/lib/utils/docxTableRaw';
import { docWithoutDefaults } from '../../src/lib/storage/autosave';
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
const KEPT_TABLE = ['w:vertAnchor="margin"', 'w:horzAnchor="page"', 'w:tblpXSpec="center"', 'w:tblpYSpec="bottom"', 'w:tblOverlap w:val="never"',
  'w:tblW w:w="2500" w:type="pct"', 'w:tblCellSpacing w:w="30"', 'w:shd w:val="pct10"'];

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
let editor: Editor;
// Sets attributes on the first node of a type.
const set = (type: string, attrs: Record<string, unknown>) => {
  let at = -1;
  editor.state.doc.descendants((n, pos) => { if (at < 0 && n.type.name === type) at = pos; });
  editor.view.dispatch(editor.state.tr.setNodeMarkup(at, null, { ...editor.state.doc.nodeAt(at)!.attrs, ...attrs }));
};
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

  // [edit, w:gridAfter, w:hidden, w:hideMark, w:tc] of the saved file.
  const select = (from: string, to: string) => {
    const at: Record<string, number> = {};
    editor.state.doc.descendants((n, pos, parent) => {
      if (n.type.name === 'tableCell') at[n.textContent || `gap${parent!.childCount}`] = pos;
    });
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, at[from], at[to]) as never));
  };
  const EDITS: [string, () => void, number[]][] = [
    ['split', () => { caretIn('a'); editor.commands.splitCellInto(2, 1); }, [1, 1, 2, 6]],
    ['split of a hidden row', () => { caretIn('c'); editor.commands.splitCellInto(1, 2); }, [1, 1, 1, 8]],
    ['merge', () => { select('a', 'b'); editor.commands.mergeCells(); }, [1, 1, 1, 4]],
    ['merge down', () => { select('a', 'c'); editor.commands.mergeCells(); }, [1, 0, 1, 5]],
    ['merge with the gap', () => { select('b', 'gap3'); editor.commands.mergeCells(); }, [0, 1, 1, 5]],
    ['row deleted', () => { caretIn('c'); editor.commands.deleteRow(); }, [1, 0, 1, 2]],
    ['column added', () => { caretIn('a'); editor.commands.addColumnAfter(); }, [1, 1, 2, 7]],
    ['column added past the gap', () => { caretIn('e'); editor.commands.addColumnAfter(); }, [0, 1, 1, 8]],
    ['column deleted', () => { caretIn('a'); editor.commands.deleteColumn(); }, [1, 0, 0, 3]],
    ['last column deleted', () => { caretIn('e'); editor.commands.deleteColumn(); }, [0, 0, 1, 4]],
  ];
  it.each(EDITS)('follow the cells: %s', async (_name, edit, want) => {
    open(FILE);
    const before = xmlOf(await save());
    edit();
    const bytes = await save();
    const xml = xmlOf(bytes);
    expect(['<w:gridAfter', '<w:hidden', '<w:hideMark', '<w:tc>'].map((s) => count(xml, s))).toEqual(want);
    if (hasXmllint) expect(validateDocx(unzipSync(bytes)).join('\n')).toBe('');
    while (editor.can().undo()) editor.commands.undo();
    expect(xmlOf(await save())).toBe(before);
  });

  it('go along with a copied table and an app reload', async () => {
    for (const file of [FILE, TABLE]) {
      open(file);
      const own = xmlOf(await save());
      const reloaded = JSON.parse(JSON.stringify(docWithoutDefaults(editor.state.doc)));
      const html = editor.view.serializeForClipboard(editor.state.doc.slice(0, editor.state.doc.content.size)).dom.innerHTML;
      editor.commands.setContent(reloaded);
      expect(xmlOf(await save())).toBe(own);
      editor.commands.setContent('<p></p>');
      editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
      const pasted = xmlOf(await save());
      for (const s of [...KEPT, ...KEPT_TABLE]) expect([s, count(pasted, s)]).toEqual([s, count(own, s)]);
      editor.destroy();
    }
    open(FILE);
  });

  it('of the table itself come through two saves, and give way to what the user sets', async () => {
    open(TABLE);
    const first = await save();
    if (hasXmllint) expect(validateDocx(unzipSync(first)).join('\n')).toBe('');
    open(first);
    const again = xmlOf(await save());
    for (const s of KEPT_TABLE) expect([s, count(xmlOf(first), s), count(again, s)]).toEqual([s, 1, 1]);
    const edits: [RegExp, () => void][] = [
      [/horzAnchor|tblpXSpec/, () => set('textBox', { wrapOffset: 3 })],
      [/horzAnchor|tblp.Spec/, () => set('textBox', { wrapOffsetY: 3 })],
      [/tblW/, () => set('table', { marginRight: 1 })],
      [/tblW/, () => set('table', { autofit: 'content' })],
      [/tblW/, () => set('textBox', { width: 200 })],
      [/pct10/, () => set('table', { tableStyle: 'Default' })],
      [/pct10/, () => set('tableCell', { backgroundColor: null })],
    ];
    for (const [s, edit] of edits) {
      open(TABLE);
      edit();
      const xml = xmlOf(await save());
      expect([s, ...KEPT_TABLE.filter((k) => !xml.includes(k))]).toEqual([s, ...KEPT_TABLE.filter((k) => s.test(k))]);
      editor.commands.undo();
      for (const k of KEPT_TABLE) expect([k, xmlOf(await save()).includes(k)]).toEqual([k, true]);
    }
  });

  it('of a floating table in a cell or a text box come through two saves, until the table is moved', async () => {
    const pos = '<w:tblpPr w:leftFromText="141" w:rightFromText="100" w:vertAnchor="text" w:horzAnchor="margin" w:tblpX="567" w:tblpY="200"/>';
    const band = '<w:tblStyleRowBandSize w:val="2"/>';
    const innerOf = (own: string) => `<w:tbl><w:tblPr>${pos}${band}<w:tblW w:w="1500" w:type="dxa"/>${own}</w:tblPr><w:tblGrid><w:gridCol w:w="1500"/></w:tblGrid><w:tr>${tc('in', '')}</w:tr></w:tbl><w:p/>`;
    const cell = (inner: string) => `<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="6000" w:type="dxa"/></w:tcPr>${inner}</w:tc></w:tr></w:tbl><w:p/>`;
    const box = (inner: string) => `<w:p><w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:300pt;height:100pt"><v:textbox><w:txbxContent>${inner}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`;
    const at = (xml: string) => xml.match(/<w:tblpPr[^>]*>/g)?.map((e) => [...e.matchAll(/w:(\w+)="(\w+)"/g)].map((m) => m.slice(1).join('=')).sort().join(' '));
    // The file's own indent and side stand beside the place; none of ours joins them.
    const says = (xml: string) => [...xml.matchAll(/<w:(tblInd|jc) [^>]*w:(?:w|val)="(\w+)"/g)].map((m) => `${m[1]} ${m[2]}`);
    const OWN: [string, string[]][] = [['', []], ['<w:jc w:val="center"/><w:tblInd w:w="300" w:type="dxa"/>', ['jc center', 'tblInd 300']]];
    for (const [where, [own, said]] of [cell, box].flatMap((w) => OWN.map((o) => [w, o] as const))) {
      open(docxOf(where(innerOf(own))));
      // Word ignores the offset in a text box (measured), not in a cell.
      let left: unknown;
      editor.state.doc.descendants((n) => { if (n.type.name === 'table') left = n.attrs.marginLeft; });
      expect(left ?? 0).toBe(where === box ? 0 : 1);
      const first = await save();
      if (hasXmllint) expect(validateDocx(unzipSync(first)).join('\n')).toBe('');
      open(first);
      for (const xml of [xmlOf(first), xmlOf(await save())]) {
        expect(new Set(at(xml))).toEqual(new Set(at(pos)));
        expect(xml).toContain(band);
        expect(new Set(says(xml))).toEqual(new Set(said));
      }
      let last = -1;
      editor.state.doc.descendants((n, p) => { if (n.type.name === 'table') last = p; });
      editor.view.dispatch(editor.state.tr.setNodeMarkup(last, null, { ...editor.state.doc.nodeAt(last)!.attrs, marginLeft: 1.5 }));
      const moved = xmlOf(await save());
      expect(at(moved)).toBeUndefined();
      expect(new Set(says(moved))).toEqual(new Set(['tblInd 850']));
    }
  });

  it('keep an autofit table at its share, and write one fitted to the window once', async () => {
    for (const [share, raw] of [['3000', true], ['5000', false]] as const) {
      open(docxOf(strFromU8(unzipSync(TABLE)['word/document.xml']).replace(/^[^]*<w:body>|<\/w:body>[^]*$/g, '')
        .replace(/<w:tblpPr[^>]*>|<w:tblOverlap[^>]*>|<w:tblCellSpacing[^>]*>|<w:shd [^>]*>/g, '').replace('"2500" w:type="pct"/>', `"${share}" w:type="pct"/><w:tblLayout w:type="autofit"/>`)));
      expect([share, editor.state.doc.firstChild!.attrs.docxRaw !== null]).toEqual([share, raw]);
      expect(xmlOf(await save())).toMatch(new RegExp(`<w:tblW w:type="pct" w:w="${share}|<w:tblW w:w="${share}" w:type="pct"|<w:tblW w:type="pct" w:w="100%"`));
      editor.destroy();
    }
    open(FILE);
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
