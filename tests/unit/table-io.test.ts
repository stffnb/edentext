// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Table properties through ODF: alignment against the margins and rows kept together.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { DEFAULT_MARGINS, PX_PER_CM } from '../../src/lib/storage/pageMargins';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { docxOf } from '../docxFixture';

type N = any;

// The editor lays out a slot for every column a cell spans; unbounded, one cell of a
// broken file takes all of the tab's memory.
describe('a span beyond any real table', () => {
  const HUGE = '50000000';
  const odt = (cell: string) => zipSync({ 'content.xml': strToU8(`<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><office:body><office:text><table:table><table:table-row><table:table-cell ${cell}><text:p>x</text:p></table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>`) });
  const docx = (trPr: string, tcPr: string) => docxOf(`<w:tbl><w:tr><w:trPr>${trPr}</w:trPr><w:tc><w:tcPr>${tcPr}</w:tcPr><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`);
  it.each<[string, () => N]>([
    ['ODT columns', () => importOdt(odt(`table:number-columns-spanned="${HUGE}" table:number-rows-spanned="${HUGE}"`)).content],
    ['DOCX w:gridSpan', () => importDocx(docx('', `<w:gridSpan w:val="${HUGE}"/>`)).content],
    ['DOCX w:gridAfter', () => importDocx(docx(`<w:gridAfter w:val="${HUGE}"/>`, '')).content],
    ['DOCX w:gridBefore', () => importDocx(docx(`<w:gridBefore w:val="${HUGE}"/>`, '')).content],
    ['pasted HTML', () => `<table><tr><td colspan="${HUGE}" rowspan="-1">x</td></tr></table>`],
  ])('is cut to 1000: %s', (_name, content) => {
    const editor = new Editor({ extensions, content: content() });
    editor.state.doc.descendants((n) => {
      if (n.type.name !== 'tableCell') return;
      for (const span of ['colspan', 'rowspan']) { expect(n.attrs[span]).toBeGreaterThan(0); expect(n.attrs[span]).toBeLessThanOrEqual(1000); }
    });
    expect(editor.getText()).toContain('x');
  });
});

// table:align="margins" is a table stretched between the text margins. Its style:width is
// the width the producing page had, so deriving a margin from it against ours would leave
// the table narrow.
describe('a table aligned to the margins', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
    + 'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
    + 'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const attrsOf = (tableProps: string): Record<string, unknown> => (importOdt(zipSync({
    'styles.xml': strToU8(`<?xml version="1.0"?><office:document-styles ${NS}><office:styles><style:style style:name="Standard" style:family="paragraph"/></office:styles>
      <office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-left="3.6cm" fo:margin-right="2.7cm"/></style:page-layout></office:automatic-styles>
      <office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles></office:document-styles>`),
    'content.xml': strToU8(`<?xml version="1.0"?><office:document-content ${NS}><office:automatic-styles>
      <style:style style:name="T1" style:family="table"><style:table-properties ${tableProps}/></style:style></office:automatic-styles>
      <office:body><office:text><table:table table:name="T" table:style-name="T1"><table:table-column/>
      <table:table-row><table:table-cell><text:p text:style-name="Standard">a</text:p></table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>`),
  })).content as N).content?.[0]?.attrs ?? {};

  it.each([
    ['keeps the full text width whatever width the producer wrote', 'style:width="14.7cm" table:align="margins"', [undefined, undefined]],
    ['still honours the margins the file declares itself', 'style:width="12cm" table:align="margins" fo:margin-left="1.5cm"', [1.5, undefined]],
    ['leaves a centred table centred', 'style:width="10.7cm" table:align="center"', [2, 2]],
  ])('%s', (_name, props, want) => {
    const { marginLeft, marginRight } = attrsOf(props);
    expect([marginLeft, marginRight]).toEqual(want);
  });
});

// style:may-break-between-rows="false": the table moves whole rather than break.
describe('table keep-rows', () => {
  const cell = (text: string): N => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const roundTrip = async (attrs: N) => {
    const bytes = await buildOdt({ type: 'doc', content: [{ type: 'table', attrs, content: [0, 1].map((r) => ({ type: 'tableRow', content: [cell(`a${r}`), cell(`b${r}`)] })) }] } as N);
    return { xml: strFromU8(unzipSync(bytes)['content.xml']), keepRows: (importOdt(bytes).content as N).content?.[0]?.attrs?.keepRows ?? null };
  };
  it('round-trips style:may-break-between-rows', async () => {
    const { xml, keepRows } = await roundTrip({ keepRows: true });
    expect(xml).toContain('style:may-break-between-rows="false"');
    expect(keepRows).toBe(true);
  });
  it('leaves a table that may break without the attribute', async () => {
    const { xml, keepRows } = await roundTrip({});
    expect(xml).not.toContain('may-break-between-rows');
    expect(keepRows).toBe(null);
  });

  // fo:keep-with-next on the table; Word spells it as every paragraph in it kept.
  it('keeps a table with the next block through both formats', async () => {
    // One cell holds a list: its items keep with the next as well, or Word's reading drops the keep.
    const list = { ...cell('l'), content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'i' }] }] }] }] };
    const doc = { type: 'doc', content: [{ type: 'table', attrs: { keepNext: true }, content: [0, 1].map((r) => ({ type: 'tableRow', content: [cell(`a${r}`), r ? list : cell(`b${r}`)] })) }] } as N;
    const odt = await buildOdt(doc);
    expect(strFromU8(unzipSync(odt)['content.xml'])).toContain('fo:keep-with-next="always"');
    const keeps = (d: N) => d.content?.[0]?.attrs?.keepNext ?? null;
    expect(keeps(importOdt(odt).content)).toBe(true);
    expect(keeps(importDocx(await buildDocx(doc)).content)).toBe(true);
    expect(keeps(importDocx(await buildDocx({ ...doc, content: [{ ...doc.content[0], attrs: {} }] })).content)).toBe(null);
  });
});

// A cell's box properties — where its content sits (w:vAlign, style:vertical-align) and
// which way its text runs (w:textDirection, ODF writing-mode) — keep through both formats.
const cell = (text: string, attrs: Record<string, unknown> = {}): N => ({
  type: 'tableCell',
  attrs: { colspan: 1, rowspan: 1, colwidth: [120], ...attrs },
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

describe('table cell box properties', () => {
  const doc: N = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
      { type: 'table', content: [{ type: 'tableRow', attrs: { rowHeight: 80 }, content: [
        cell('A', { verticalAlign: 'middle', textFlow: 'btLr' }), cell('B', { verticalAlign: 'bottom', textFlow: 'tbRl' }), cell('C'),
      ] }] },
    ],
  };
  const props = (res: { content: N }) => (res.content.content!.find((n: N) => n.type === 'table') as N).content[0].content
    .map((c: N) => [c.attrs?.verticalAlign ?? null, c.attrs?.textFlow ?? null]);
  const expected = [['middle', 'btLr'], ['bottom', 'tbRl'], [null, null]];
  it('round-trips through DOCX', async () => {
    expect(props(importDocx(await buildDocx(doc, { top: 2, bottom: 2, left: 2, right: 2 }, 'portrait')))).toEqual(expected);
  });
  it('round-trips through ODT', async () => {
    expect(props(importOdt(await buildOdt(doc)))).toEqual(expected);
  });
});

// A row's own properties — may not break across pages (w:cantSplit, ODF's row
// fo:keep-together), an exact height (w:hRule="exact", ODF style:row-height) or a
// minimum one — keep through both formats.
const row = (trPr: string) => `<w:tr>${trPr ? `<w:trPr>${trPr}</w:trPr>` : ''}<w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr>`;
const docx = docxOf(`<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>${row('<w:cantSplit/>')}${row('')}`
  + `${row('<w:trHeight w:val="284" w:hRule="exact"/>')}${row('<w:trHeight w:val="284"/>')}</w:tbl><w:p/>`);
const flags = (doc: any) => doc.content.find((n: any) => n.type === 'table').content
  .map((r: any) => [r.attrs?.cantSplit ?? false, r.attrs?.fixedHeight ?? false, r.attrs?.rowHeight ?? null]);
const expected = [[true, false, null], [false, false, null], [false, true, 18.93], [false, false, 18.93]];

describe('a table\'s alternative text and a cell\'s text options', () => {
  const cell = (tcPr: string, inner = '<w:p/>') => `<w:tc><w:tcPr>${tcPr}</w:tcPr>${inner}</w:tc>`;
  const tbl = (name: string, cells: string) => `<w:tbl><w:tblPr><w:tblCaption w:val="${name} &amp; &lt;b&gt;"/><w:tblDescription w:val="About ${name}"/></w:tblPr><w:tr>${cells}</w:tr></w:tbl>`;
  const inner = tbl('Inner', cell('<w:noWrap/><w:tcFitText/>'));
  const { content } = importDocx(docxOf(tbl('Outer', cell('<w:noWrap/><w:vAlign w:val="bottom"/>', `${inner}<w:p/>`) + cell('<w:tcFitText/>') + cell('<w:noWrap w:val="0"/>')) + '<w:p/>'));
  const kept = (n: N): unknown[] => [
    ...(n.type === 'table' ? [[n.attrs.altTitle, n.attrs.altText]] : n.type === 'tableCell' ? [[!!n.attrs.noWrap, !!n.attrs.fitText, n.attrs.verticalAlign ?? null]] : []),
    ...(n.content ?? []).flatMap(kept)];
  it('are kept in both formats, nested tables included', async () => {
    const want = [['Outer & <b>', 'About Outer'], [true, false, 'bottom'], ['Inner & <b>', 'About Inner'], [true, true, null], [false, true, null], [false, false, null]];
    expect(kept(content)).toEqual(want);
    expect(kept((await importOdt(await buildOdt(content as never, DEFAULT_MARGINS))).content)).toEqual(want);
    expect(kept(importDocx(await buildDocx(content as never, DEFAULT_MARGINS)).content)).toEqual(want);
  });
});

// The file closes a cell ending in a table with an empty paragraph, which is no part of the next one.
describe('a text box with a table whose cell ends in a table', () => {
  const p = (text: string): N => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const table = (...content: N[]): N => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 1 }, content }] }] });
  const outline = (n: N): unknown => n.text ?? [n.type, ...(n.content ?? []).map(outline)];
  it('keeps the DOCX readable', async () => {
    const content = [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, height: 200 }, content: [p('box'), table(p('outer'), table(p('inner')))] }, { type: 'text', text: 'body' }] }];
    const read = importDocx(await buildDocx({ type: 'doc', content } as never, DEFAULT_MARGINS)).content as N;
    expect(outline(read)).toEqual(outline({ type: 'doc', content }));
  });
});

describe("a row's own properties", () => {
  const imported = importDocx(docx);
  it('imports from w:trPr', () => expect(flags(imported.content)).toEqual(expected));
  it('survives a DOCX round trip', async () => {
    expect(flags(importDocx(await buildDocx(imported.content as any, DEFAULT_MARGINS, 'portrait')).content)).toEqual(expected);
  });
  it('survives an ODT round trip', async () => {
    expect(flags(importOdt(await buildOdt(imported.content as any, DEFAULT_MARGINS, 'portrait')).content)).toEqual(expected);
  });
  // Without MinRowHeightInclBorder a native ODT's height includes the margins: an exact
  // row's bottom one, a minimum row's both (and its top border, none here).
  it('reads a native ODT height as including the margins', async () => {
    const doc = structuredClone(imported.content as any);
    doc.content[0].attrs = { ...doc.content[0].attrs, cellPadding: [0.1, 0.19, 0.2, 0.19] };
    const files = unzipSync(await buildOdt(doc, DEFAULT_MARGINS, 'portrait'));
    expect(flags(importOdt(zipSync(files)).content)).toEqual(expected);
    files['settings.xml'] = strToU8(strFromU8(files['settings.xml']).replace(/<config:config-item config:name="MinRowHeightInclBorder"[^]*?<\/config:config-item>/, ''));
    const native = flags(importOdt(zipSync(files)).content);
    expect(native[2][2]).toBeCloseTo(18.93 - 0.2 * 37.795, 1);
    expect(native[3][2]).toBeCloseTo(18.93 - 0.3 * 37.795, 1);
  });
});

// Before Word 2013's layout a declared w:tblInd, direct or from the named table style, is
// to the cell's text, so the table hangs its left cell margin out; none at all leaves it be.
describe('a table indent below compatibility mode 15', () => {
  const styles = '<w:style w:type="table" w:styleId="G"><w:tblPr><w:tblInd w:w="0" w:type="dxa"/>'
    + '<w:tblCellMar><w:left w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>';
  const left = (tblPr: string) => (importDocx(docxOf(`<w:tbl><w:tblPr>${tblPr}<w:tblW w:w="0" w:type="auto"/></w:tblPr>`
    + '<w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl><w:p/>', { styles })).content as any)
    .content.find((n: any) => n.type === 'table').attrs?.marginLeft ?? 0;
  it.each([
    ['none', '', 0],
    ['direct', '<w:tblInd w:w="0" w:type="dxa"/>', -0.19],
    ['from the style', '<w:tblStyle w:val="G"/>', -0.19],
  ])('%s', (_, tblPr, expected) => expect(left(tblPr)).toBeCloseTo(expected, 2));
});

// The header-row shade renders a cell bold, so the file's own unbolded runs there say so,
// through both formats.
describe('a header-shaded cell', () => {
  const docx = docxOf('<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:tcPr>'
    + '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">B </w:t></w:r><w:r><w:t>plain</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>');
  const weights = (doc: any) => doc.content.find((n: any) => n.type === 'table').content[0].content[0].content[0].content
    .map((t: any) => t.marks?.find((m: any) => m.type === 'textStyle')?.attrs?.fontWeight ?? null);
  const imported = importDocx(docx);
  it('keeps the bold run bold and the plain one normal', async () => {
    expect(weights(imported.content)).toEqual([null, 'normal']);
    expect(weights(importDocx(await buildDocx(imported.content as any, DEFAULT_MARGINS, 'portrait')).content)).toEqual([null, 'normal']);
    expect(weights(importOdt(await buildOdt(imported.content as any, DEFAULT_MARGINS, 'portrait')).content)).toEqual([null, 'normal']);
  });
});

// What the table properties dialog sets runs through the ribbon's commands and keeps
// through the formats that can carry it: keep-rows and the spacing above and below are
// ODF's alone, Word has no such table property.
describe('the table properties dialog', () => {
  const run = () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = new Editor({ element: el, extensions, content:
      '<table><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></table><p>after</p>' });
    editor.commands.setTextSelection(4);
    // jsdom lays nothing out: the table's drawn width is what a column's width is read against.
    (editor.view.nodeDOM(0) as HTMLElement).style.width = `${16 * PX_PER_CM}px`;
    const ok = [
      editor.commands.setRowHeight(1.2, true),
      editor.commands.setColumnWidth(4),
      editor.commands.setTableAttributes({ keepRows: true, keepNext: true, dir: 'rtl', marginTop: 0.5, marginBottom: 0.3 }),
      editor.commands.setTableBorders('all', { widthPt: 1.5, color: '#FF0000', line: 'dashed' }),
    ];
    const doc = editor.getJSON();
    editor.destroy();
    return { ok, doc };
  };
  const props = (doc: N) => {
    const table = doc.content.find((n: N) => n.type === 'table');
    const cells = table.content[0].content;
    const [w0, w1] = cells.map((c: N) => c.attrs?.colwidth?.[0] ?? 0);
    return {
      row: [Math.round((table.content[0].attrs.rowHeight / PX_PER_CM) * 10) / 10, table.content[0].attrs.fixedHeight, table.content[1].attrs?.rowHeight ?? null],
      share: Math.round((w0 / (w0 + w1)) * 100),
      table: [table.attrs.keepNext, table.attrs.dir, table.attrs.keepRows ?? null, table.attrs.marginTop ?? null, table.attrs.marginBottom ?? null],
      border: cells[0].attrs.borderTop,
    };
  };
  it('sets what it shows and keeps it through ODT and DOCX', async () => {
    const { ok, doc } = run();
    expect(ok).toEqual([true, true, true, true]);
    const own = props(doc);
    // A 4cm first column beside the 8cm second: the table narrows to 12cm.
    expect(own).toEqual({ row: [1.2, true, null], share: 33, table: [true, 'rtl', true, 0.5, 0.3], border: '1.5pt dashed #FF0000' });
    expect(props(importOdt(await buildOdt(doc as N)).content)).toEqual(own);
    const docx = props(importDocx(await buildDocx(doc as N, DEFAULT_MARGINS, 'portrait')).content);
    expect(docx).toEqual({ ...own, table: [true, 'rtl', null, null, null] });
  });
});

// A cell's diagonal lines: set on the selected cells, drawn as its background, and kept
// through ODF's style:diagonal-* and DOCX's w:tl2br/w:tr2bl.
describe('diagonal cell borders', () => {
  it('sets, draws and keeps them through ODT and DOCX', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = new Editor({ element: el, extensions, content: '<table><tr><td><p>a</p></td><td><p>b</p></td></tr></table><p>after</p>' });
    editor.commands.setTextSelection(4);
    expect(editor.commands.setCellDiagonal('diagonalDown', { widthPt: 0.5, color: '#000000' })).toBe(true);
    expect(editor.commands.setCellDiagonal('diagonalUp', { widthPt: 1.5, color: '#ff0000', line: 'dashed' })).toBe(true);
    expect((editor.view.dom.querySelector('td') as HTMLElement).style.backgroundImage).toContain('svg');
    const doc = editor.getJSON();
    editor.commands.setCellDiagonal('diagonalUp', null);
    expect(editor.state.doc.firstChild!.firstChild!.firstChild!.attrs.diagonalUp).toBeNull();
    editor.destroy();
    const diagonals = (d: N) => d.content.find((n: N) => n.type === 'table').content[0].content.map((c: N) => [c.attrs.diagonalDown ?? null, c.attrs.diagonalUp ?? null]);
    const want = [['0.5pt solid #000000', '1.5pt dashed #FF0000'], [null, null]];
    expect(diagonals(doc)).toEqual(want);
    expect(diagonals(importOdt(await buildOdt(doc as N)).content)).toEqual(want);
    expect(diagonals(importDocx(await buildDocx(doc as N, DEFAULT_MARGINS, 'portrait')).content)).toEqual(want);
  });
});

// Word's AutoFit as a lasting table property: w:tblLayout in DOCX, our own namespace in
// ODF, which has none. A width set by hand makes the table a fixed one again.
describe('a lasting autofit', () => {
  const twoByTwo = '<table><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></table><p>after</p>';
  const tableOf = (doc: N) => doc.content.find((n: N) => n.type === 'table');
  it('is set by the AutoFit commands and cleared by a width set by hand', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = new Editor({ element: el, extensions, content: twoByTwo });
    editor.commands.setTextSelection(4);
    (editor.view.nodeDOM(0) as HTMLElement).style.width = `${16 * PX_PER_CM}px`;
    const modes: unknown[] = [];
    for (const run of [() => editor.commands.autofitContent(), () => editor.commands.autofitWindow(), () => editor.commands.fixedColumnWidth(),
      () => editor.commands.autofitContent(), () => editor.commands.setColumnWidth(4)]) {
      expect(run()).toBe(true);
      modes.push(tableOf(editor.getJSON()).attrs.autofit);
    }
    editor.destroy();
    expect(modes).toEqual(['content', 'window', null, 'content', null]);
  });
  it('round-trips through ODT and DOCX', async () => {
    for (const autofit of ['content', 'window', null]) {
      const doc = { type: 'doc', content: [{ type: 'table', attrs: { autofit }, content: [0, 1].map((r) => ({ type: 'tableRow', content: [cell(`a${r}`), cell(`b${r}`)] })) }] } as N;
      const docx = await buildDocx(doc);
      expect(strFromU8(unzipSync(docx)['word/document.xml'])).toContain(`<w:tblLayout w:type="${autofit ? 'autofit' : 'fixed'}"/>`);
      expect(tableOf(importDocx(docx).content).attrs?.autofit ?? null).toBe(autofit);
      expect(tableOf(importOdt(await buildOdt(doc)).content).attrs?.autofit ?? null).toBe(autofit);
    }
  });
});
