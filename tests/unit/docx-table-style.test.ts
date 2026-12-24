// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A table of an opened DOCX keeps its table style over a save (export/docxTableStyles.ts):
// its cells state only what the style does not, and show the same after it.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { openAndSave } from '../docxAudit';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';

const sides = (names: string, attrs: string) => names.split(' ').map((n) => `<w:${n} ${attrs}/>`).join('');
const area = (type: string, rPr: string, tcPr: string) => `<w:tblStylePr w:type="${type}"><w:rPr>${rPr}</w:rPr><w:tblPr/><w:tcPr>${tcPr}</w:tcPr></w:tblStylePr>`;
const shd = (fill: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${fill}" w:themeFill="accent1"/>`;
const STYLES = '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + '<w:style w:type="table" w:default="1" w:styleId="TN"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar>'
  + `${sides('top', 'w:w="0" w:type="dxa"')}${sides('left', 'w:w="108" w:type="dxa"')}${sides('bottom', 'w:w="0" w:type="dxa"')}${sides('right', 'w:w="108" w:type="dxa"')}</w:tblCellMar></w:tblPr></w:style>`
  + '<w:style w:type="table" w:styleId="Base"><w:name w:val="Base Look"/><w:basedOn w:val="TN"/><w:rPr><w:color w:val="1F497D"/></w:rPr><w:tblPr><w:tblStyleRowBandSize w:val="1"/><w:tblBorders>'
  + `${sides('top left bottom right insideH insideV', 'w:val="single" w:sz="8" w:space="0" w:color="95B3D7"')}</w:tblBorders></w:tblPr></w:style>`
  // Its id is one the save gives a paragraph style.
  + `<w:style w:type="table" w:customStyle="1" w:styleId="Heading1"><w:name w:val="House Look"/><w:basedOn w:val="Base"/><w:pPr><w:pBdr>${sides('top bottom', 'w:val="single" w:sz="4" w:space="1" w:color="C0504D"')}</w:pBdr><w:tabs><w:tab w:val="left" w:pos="1000"/></w:tabs></w:pPr>`
  + area('firstRow', '<w:b/><w:color w:val="FFFFFF"/>', `<w:tcBorders>${sides('bottom', 'w:val="double" w:sz="4" w:space="0" w:color="4F81BD"')}</w:tcBorders>${shd('4F81BD')}`)
  + `${area('firstCol', '<w:i/>', '')}${area('band1Horz', '', shd('DBE5F1'))}</w:style>`;
const LOOK = '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>';
const table = (rows: number, cols: number, width: number, inner = '') => `<w:tbl><w:tblPr><w:tblStyle w:val="Heading1"/><w:tblW w:w="${cols * width}" w:type="dxa"/>${LOOK}</w:tblPr>`
  + `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>${Array.from({ length: rows }, (_, r) => `<w:tr>${Array.from({ length: cols }, (_c, c) =>
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${r === 2 && c === 1 ? inner : ''}<w:p>${r === 3 && c === 2 ? '' : `<w:r><w:t>${String.fromCharCode(97 + r)}${c}</w:t></w:r>`}</w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
const FILE = docxOf(`${table(4, 3, 2400, table(2, 2, 900))}<w:p><w:r><w:t>End</w:t></w:r></w:p><w:sectPr/>`, { styles: STYLES });

const THEME = '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Own"><a:themeElements><a:clrScheme name="Own"><a:accent1><a:srgbClr val="4F81BD"/></a:accent1></a:clrScheme><a:fontScheme name="Own">'
  + ['major:Georgia', 'minor:Arial'].map((f) => f.split(':')).map(([k, f]) => `<a:${k}Font><a:latin typeface="${f}"/><a:ea typeface="${k === 'major' ? 'SimSun' : ''}"/><a:cs typeface=""/></a:${k}Font>`).join('') + '</a:fontScheme></a:themeElements></a:theme>';

const part = (files: Record<string, Uint8Array>, name = 'document') => strFromU8(files[`word/${name}.xml`]);
const count = (xml: string, tag: string) => xml.match(new RegExp(`<w:${tag}[ />]`, 'g'))?.length ?? 0;
/** What the cells show: fill, lines, and each text with its formatting. */
function shown(editor: Editor): string[] {
  const out: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'tableCell') out.push(JSON.stringify([node.attrs.colspan, node.attrs.rowspan, node.attrs.backgroundColor, ...['borderTop', 'borderRight', 'borderBottom', 'borderLeft'].map((k) => node.attrs[k])]));
    if (node.isTextblock) out.push(JSON.stringify([node.attrs.tabStops, node.attrs.borderTop, node.attrs.borderBottom, node.attrs.textAlign === 'left' ? null : node.attrs.textAlign]));
    if (node.isText) out.push(JSON.stringify([node.text, ...node.marks.flatMap((m) => (m.type.name === 'textStyle' ? Object.entries(m.attrs).filter(([, v]) => v != null).map((e) => e.join()) : [m.type.name])).sort()]));
  });
  return out;
}
const cellPos = (editor: Editor, row: number, col: number) => { const map = TableMap.get(editor.state.doc.firstChild!); return 1 + map.map[row * map.width + col]; };
const cells = (editor: Editor, ...[r, c, r2, c2]: number[]) => editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cellPos(editor, r, c), cellPos(editor, r2, c2))));
const caret = (editor: Editor, r: number, c: number) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(cellPos(editor, r, c) + 2))));

describe('the table style of an opened DOCX table', () => {
  it('goes back with its definition, unrepeated by the cells, and again on the next save', async () => {
    const first = await openAndSave(FILE), body = part(first.files), styles = part(first.files, 'styles');
    const id = /w:styleId="([^"]*)"[^>]*><w:name w:val="House Look"/.exec(styles)?.[1];
    expect(id).not.toBe('Heading1');
    expect(body.split(`<w:tblStyle w:val="${id}"/>`)).toHaveLength(3);
    expect(count(body, 'tblLook')).toBe(2);
    expect(['tcBorders', 'tblBorders', 'shd', 'b', 'i', 'color'].map((tag) => count(body, tag))).toEqual([0, 0, 0, 0, 0, 0]);
    // The file has no theme for the style to name.
    expect(styles).not.toContain('themeFill');
    if (hasXmllint) expect(validateDocx(first.files).join('\n')).toBe('');
    const again = await openAndSave(first.bytes);
    expect(part(again.files)).toBe(body);
  });

  const EDITS: [string, (e: Editor) => boolean][] = [
    ['a row before the header', (e) => (caret(e, 0, 0), e.commands.addRowBefore())],
    ['no header row', (e) => (caret(e, 0, 0), e.commands.deleteRow())],
    ['no first column', (e) => (caret(e, 0, 0), e.commands.deleteColumn())],
    ['a column more', (e) => (caret(e, 1, 0), e.commands.addColumnRight())],
    ['a row moved', (e) => (caret(e, 1, 0), e.commands.moveRow(-1))],
    ['a column moved', (e) => (caret(e, 1, 0), e.commands.moveColumn('right'))],
    ['merged cells', (e) => (cells(e, 0, 0, 1, 1), e.commands.mergeCells())],
    ['a split cell', (e) => (caret(e, 1, 1), e.commands.splitCellInto(2, 2))],
    ['no tab stops', (e) => { e.view.dispatch(e.state.tr.setNodeAttribute(cellPos(e, 1, 2) + 1, 'tabStops', null)); return true; }],
    ['no borders', (e) => (cells(e, 0, 0, 3, 2), e.commands.setTableBorders('none'))],
    ['no fill', (e) => (cells(e, 0, 0, 3, 2), e.commands.setCellAttribute('backgroundColor', null))],
    ['no bold', (e) => (cells(e, 0, 0, 3, 2), e.commands.unsetBold())],
    ['no italics', (e) => (cells(e, 0, 0, 3, 2), e.commands.unsetItalic())],
    ['no colour', (e) => (cells(e, 0, 0, 3, 2), e.commands.unsetColor())],
  ];
  it.each(EDITS)('gives way to an edit: %s', async (_name, edit) => {
    let before: string[] = [], after: string[] = [], done = false;
    const saved = await openAndSave(FILE, 'docx', (e) => { done = edit(e); before = shown(e); });
    expect(done).toBe(true);
    expect(count(part(saved.files), 'tblStyle')).toBe(2);
    await openAndSave(saved.bytes, 'docx', (e) => { after = shown(e); });
    expect(after).toEqual(before);
  });

  it('keeps its links to the theme and a mark unlike its text, under a name where it has none', async () => {
    const fonts = '<w:rPr><w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi" w:eastAsiaTheme="majorEastAsia"/></w:rPr>';
    const styles = STYLES.replace('<w:name w:val="House Look"/>', '').replace('</w:tabs></w:pPr>', `</w:tabs></w:pPr>${fonts}`);
    const mark = '<w:p><w:pPr><w:rPr><w:b w:val="0"/><w:sz w:val="30"/></w:rPr></w:pPr><w:r><w:t>marked</w:t></w:r></w:p>';
    const file = docxOf(`${table(3, 3, 2400).replace('<w:p>', `${mark}<w:p>`)}<w:p/><w:sectPr/>`, { styles, files: { 'word/theme/theme1.xml': THEME } });
    const text = (e: Editor) => { const out: unknown[] = []; e.state.doc.descendants((n) => { if (n.isText || n.isTextblock) out.push([n.text, n.attrs.markRun, n.marks.map((m) => m.toJSON())]); }); return out; };
    let before: unknown, after: unknown;
    const saved = await openAndSave(file, 'docx', (e) => { before = text(e); });
    expect(part(saved.files, 'styles')).toMatch(/w:styleId="Heading1\d"[^>]*><w:name w:val="Heading1"/);
    await openAndSave(saved.bytes, 'docx', (e) => { after = text(e); });
    expect(after).toEqual(before);
  });

  it('sets the text in its cells and their margins, by its areas and the style it is based on', async () => {
    const at = (v: string) => `<w:vAlign w:val="${v}"/>`, mar = (tag: string, side: string, w: number) => `<w:${tag}><w:${side} w:w="${w}" w:type="dxa"/></w:${tag}>`;
    const styles = STYLES.replace('</w:tblPr></w:style><w:style w:type="table" w:customStyle="1"', `</w:tblPr><w:tcPr>${mar('tcMar', 'left', 300)}${at('bottom')}</w:tcPr></w:style><w:style w:type="table" w:customStyle="1"`)
      .replace('4F81BD" w:themeFill="accent1"/>', (m) => m + mar('tcMar', 'top', 200) + at('center'));
    // The first cell states the top, the third the bottom itself.
    let n = 0;
    const own = table(4, 3, 2400).replace(/<\/w:tcPr>/g, (m) => (++n === 1 ? at('top') : n === 3 ? mar('tcMar', 'left', 600) + at('center') : '') + m);
    // Those come before what the second table states itself.
    const file = docxOf(`${own}<w:p/>${table(2, 2, 2400).replace('<w:tblLook', `${mar('tblCellMar', 'left', 0)}<w:tblLook`)}<w:p/><w:sectPr/>`, { styles });
    const read = (e: Editor) => { const out: unknown[] = []; e.state.doc.descendants((c) => { if (c.type.name === 'tableCell') out.push([c.attrs.verticalAlign ?? 'top', c.attrs.cellPadding?.join() ?? '']); }); return out; };
    let first: unknown[] = [], after: unknown[] = [], again: unknown[] = [];
    const saved = await openAndSave(file, 'docx', (e) => { first = read(e); });
    // The style's own vertical alignment comes before its area's.
    expect(first).toEqual([['top', '0.35,0.19,0,0.53'], ['bottom', '0.35,0.19,0,0.53'], ['middle', '0.35,0.19,0,1.06'], ...Array(9).fill(['bottom', '0,0.19,0,0.53']),
      ...Array(2).fill(['bottom', '0.35,0.19,0,0.53']), ...Array(2).fill(['bottom', '0,0.19,0,0.53'])]);
    expect(part(saved.files).match(/<w:vAlign[^>]*>/g)).toEqual([at('top'), at('center')]);
    expect([count(part(saved.files), 'tcMar'), count(part(saved.files), 'tblCellMar')]).toEqual([1, 1]);
    const edited = await openAndSave(saved.bytes, 'docx', (e) => {
      expect(read(e)).toEqual(first);
      cells(e, 1, 0, 1, 1); e.commands.setCellAttribute('verticalAlign', null); e.commands.setCellAttribute('cellPadding', null);
      caret(e, 0, 0); e.commands.addRowBefore();
      after = read(e);
    });
    await openAndSave(edited.bytes, 'docx', (e) => { again = read(e); });
    expect(again).toEqual(after);
  });

  it('gives a cell merged into the last row the look of its first, and the last row\'s line below it', async () => {
    const line = (c: string) => `<w:tcBorders>${sides('bottom', `w:val="single" w:sz="8" w:space="0" w:color="${c}"`)}</w:tcBorders>`;
    const styles = STYLES.replace(/<\/w:style>$/, `${area('lastRow', '<w:color w:val="FF0000"/>', line('0000FF') + shd('C0E0FF'))}${area('swCell', '', shd('0070C0'))}</w:style>`);
    let n = 0;
    const file = docxOf(table(4, 3, 2400).replace('w:lastRow="0"', 'w:lastRow="1"')
      .replace(/<\/w:tcPr>/g, (m) => (++n === 7 ? '<w:vMerge w:val="restart"/>' : n === 10 ? '<w:vMerge/>' : '') + m) + '<w:p/><w:sectPr/>', { styles });
    const read = (e: Editor) => { const out: unknown[] = []; e.state.doc.descendants((c) => { if (c.type.name === 'tableCell') out.push([c.attrs.rowspan, c.attrs.backgroundColor, c.attrs.borderBottom]); }); return out.slice(-5); };
    let first: unknown[] = [];
    const saved = await openAndSave(file, 'docx', (e) => { first = read(e); });
    expect(first[0]).toEqual([2, null, '1pt solid #0000FF']);
    expect(first[3]).toEqual([1, '#C0E0FF', '1pt solid #0000FF']);
    expect(count(part(saved.files), 'shd')).toBe(0);
    await openAndSave(saved.bytes, 'docx', (e) => { expect(read(e)).toEqual(first); });
  });

  it('places a table by its style, until it says or is told otherwise', async () => {
    const styles = STYLES.replace('<w:tblStyleRowBandSize', '<w:jc w:val="center"/><w:tblStyleRowBandSize');
    const left = '<w:jc w:val="left"/>', right = '<w:jc w:val="right"/>';
    const file = (jc: string) => docxOf(`${table(2, 2, 2400).replace('<w:tblLook', `${jc}<w:tblLook`)}<w:p/><w:sectPr/>`, { styles });
    const read = async (bytes: Uint8Array, edit: (e: Editor) => void = () => {}) => {
      let shows: unknown;
      const saved = await openAndSave(bytes, 'docx', (e) => { shows = e.state.doc.firstChild!.attrs.align ?? 'left'; edit(e); }), body = part(saved.files);
      return { bytes: saved.bytes, says: [shows, ...(body.match(/<w:(?:jc|tblInd w:type="dxa" w:w="[1-9]\d*")[^>]*>/g) ?? [])] };
    };
    const place = (attrs: object) => (e: Editor) => { caret(e, 0, 0); e.commands.updateAttributes('table', attrs); };
    const styled = await read(file(''));
    expect(styled.says).toEqual(['center']);
    expect((await read(styled.bytes)).says).toEqual(['center']);
    expect((await read((await read(file(left))).bytes)).says).toEqual(['left', left]);
    expect((await read(file(left), place({ align: 'center', marginLeft: 3.7, marginRight: 3.7 }))).says).toEqual(['left', '<w:jc w:val="center"/>', expect.stringContaining('tblInd')]);
    expect((await read(file('<w:jc w:val="center"/>'))).says[1]).toBe('<w:jc w:val="center"/>');
    expect((await read(file(right))).says).toEqual(['right', right, expect.stringContaining('tblInd')]);
    const moved = await read(file(''), place({ align: null, marginLeft: null, marginRight: 7.45 }));
    expect(moved.says).toEqual(['center', left]);
    expect((await read(moved.bytes)).says).toEqual(['left', left]);
  });

  it('repeats a header row and keeps rows whole by its style, saying only where one differs', async () => {
    const styles = STYLES.replace('<w:tblPr/><w:tcPr><w:tcBorders>', '<w:tblPr/><w:trPr><w:tblHeader/></w:trPr><w:tcPr><w:tcBorders>')
      .replace('</w:tblPr></w:style><w:style w:type="table" w:customStyle="1"', (m) => m.replace('</w:tblPr>', '</w:tblPr><w:trPr><w:cantSplit/></w:trPr>'));
    let n = 0;
    const file = (off: string) => docxOf(`${table(4, 3, 2400).replace(/<w:tr>/g, (m) => m + (++n === 1 ? off : ''))}<w:p/><w:sectPr/>`, { styles });
    const read = async (bytes: Uint8Array, edit: (e: Editor) => void = () => {}) => {
      let shows: unknown[] = [];
      const saved = await openAndSave(bytes, 'docx', (e) => { const t = e.state.doc.firstChild!; shows = [t.attrs.repeatHeader ?? false, ...t.children.map((r) => r.attrs.cantSplit)]; edit(e); });
      return { bytes: saved.bytes, shows, says: part(saved.files).match(/<w:(?:tblHeader|cantSplit)[^>]*>/g) ?? [] };
    };
    const both = await read(file(''));
    expect([both.shows, both.says]).toEqual([[true, true, true, true, true], []]);
    const edited = await read(both.bytes, (e) => { caret(e, 1, 0); e.commands.updateAttributes('table', { repeatHeader: null }); e.commands.setRowAttributes({ cantSplit: false }); });
    expect(edited.says).toEqual(['<w:tblHeader w:val="0"/>', '<w:cantSplit w:val="0"/>']);
    expect((await read(edited.bytes)).shows).toEqual([false, true, false, true, true]);
    n = 0;
    const own = await read(file('<w:trPr><w:cantSplit w:val="0"/><w:tblHeader w:val="0"/></w:trPr>'));
    expect([own.shows, own.says.length]).toEqual([[false, false, true, true, true], 2]);
    n = 0;
    expect((await read(file('<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>'))).says).toEqual(['<w:cantSplit/>', '<w:tblHeader/>']);
  });

  it('hides a paragraph\'s side rule at the edge of a cell, keeps it in the file, and shows an indented one', async () => {
    const rules = (space: number) => `<w:pBdr>${sides('top left bottom right', `w:val="single" w:sz="12" w:space="${space}" w:color="C00000"`)}</w:pBdr>`;
    const par = (space: number, ind = '') => `<w:p><w:pPr>${rules(space)}${ind}</w:pPr><w:r><w:t>x</w:t></w:r></w:p>`;
    const indent = '<w:ind w:left="200" w:right="60"/>';
    const file = docxOf(`<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${par(4)}${par(4, indent)}${par(12, indent)}</w:tc></w:tr></w:tbl>${par(4)}<w:sectPr/>`, { styles: STYLES });
    const drawn = (e: Editor) => { const out: string[] = []; e.state.doc.descendants((n) => { if (n.textContent === 'x' && n.isTextblock) out.push(['borderLeft', 'borderRight', 'borderTop'].map((k) => (n.attrs[k] ? 1 : 0)).join('')); }); return out; };
    let shows: string[] = [];
    const saved = await openAndSave(file, 'docx', (e) => { shows = drawn(e); });
    expect(shows).toEqual(['001', '101', '001', '111']);
    const boxes = (b: string) => b.match(/<w:pBdr>.*?<\/w:pBdr>/g)!.map((x) => [...x.matchAll(/<w:(\w+) [^>]*w:space="(\d+)"/g)].map((m) => m[1] + m[2]).join(' '));
    expect(boxes(part(saved.files))).toEqual([4, 4, 12, 4].map((n) => ['top', 'left', 'bottom', 'right'].map((x) => x + n).join(' ')));
    if (hasXmllint) expect(validateDocx(saved.files).join('\n')).toBe('');
    const moved = await openAndSave(saved.bytes, 'docx', (e) => { shows = drawn(e); caret(e, 0, 0); e.commands.updateAttributes('paragraph', { indent: 1 }); });
    expect(shows).toEqual(['001', '101', '001', '111']);
    expect(boxes(part(moved.files))[0]).toBe('top4 bottom4 right4');
    // one the user sets there stays drawn
    const set = await openAndSave(saved.bytes, 'docx', (e) => { caret(e, 0, 0); e.commands.updateAttributes('paragraph', { borderLeft: '1pt solid #112233' }); });
    await openAndSave(set.bytes, 'docx', (e) => { shows = drawn(e); });
    expect(shows).toEqual(['101', '101', '001', '111']);
  });

  it('lays an area over the one of the style it is based on, and gives rows their first column\'s margins', async () => {
    const mar = (side: string, w: number) => `<w:tcMar><w:${side} w:w="${w}" w:type="dxa"/></w:tcMar>`;
    const styles = STYLES.replace('</w:tblPr></w:style><w:style w:type="table" w:customStyle="1"', (m) => m.replace('</w:tblPr>', `</w:tblPr>${area('firstRow', '<w:i/><w:color w:val="00FF00"/>', mar('left', 600))}${area('firstCol', '', mar('left', 300))}${area('band1Horz', '<w:u w:val="single"/>', '')}`));
    const first: unknown[] = [];
    const saved = await openAndSave(docxOf(`${table(3, 2, 2400)}<w:p/><w:sectPr/>`, { styles }), 'docx', (e) => {
      e.state.doc.descendants((c) => { if (c.type.name === 'tableCell') first.push([c.attrs.backgroundColor, c.attrs.cellPadding?.[3], c.firstChild!.firstChild?.marks.map((m) => m.attrs.color ?? m.type.name).sort().join()]); });
    });
    expect(first.slice(0, 4)).toEqual([['#4F81BD', 1.06, '#FFFFFF,bold,italic'], ['#4F81BD', 1.06, '#FFFFFF,bold,italic'], ['#DBE5F1', 0.53, '#1F497D,italic,underline'], ['#DBE5F1', 0.53, '#1F497D,underline']]);
    const body = part(saved.files);
    expect(['tcMar', 'shd', 'color', 'b', 'i', 'u'].map((t) => count(body, t))).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('is left out where a cell cannot be written to look the same, the cells saying it all', async () => {
    const saved = await openAndSave(FILE, 'docx', (e) => {
      e.view.dispatch(e.state.tr.setNodeAttribute(cellPos(e, 1, 2) + 1, 'borderTop', null));
    });
    const body = part(saved.files);
    expect([count(body, 'tblStyle'), body.includes('carried-table-style')]).toEqual([1, false]);
    expect(count(body, 'tcBorders')).toBe(12);
    expect(count(body, 'b')).toBeGreaterThan(0);
  });
});
