// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// DOCX import of tables: grid, content controls and the table style a cell bakes in.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { docxOf, blocksOf, roundTrips } from '../docxFixture';

type N = any;

const tc = (t: string, tcPr = '') => `<w:tc>${tcPr ? `<w:tcPr>${tcPr}</w:tcPr>` : ''}<w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const text = (c: N) => c.content[0].content?.[0]?.text ?? '';
const tables = (bytes: Uint8Array): N[] => ((importDocx(bytes).content as N).content as N[]).filter((n) => n.type === 'table');
const cellsOf = (bytes: Uint8Array): N[][] => tables(bytes)[0].content.map((row: N) => row.content);
const marksOf = (cell: N): N[] => cell.content[0].content[0].marks ?? [];
const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };

describe('the table grid', () => {
  // Grid columns a row leaves without a cell (w:gridBefore/w:gridAfter) draw nothing, and
  // the row's first and last cell take the table's outer sides, not its inside line.
  it('keeps the grid rectangular with borderless empty cells where a row skips columns', () => {
    const rows = tables(docxOf(`<w:tbl><w:tblPr><w:tblBorders><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>
      <w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
      <w:tr>${tc('a')}${tc('b')}${tc('c')}</w:tr>
      <w:tr><w:trPr><w:gridAfter w:val="1"/></w:trPr>${tc('d')}${tc('e')}</w:tr>
      <w:tr><w:trPr><w:gridBefore w:val="2"/></w:trPr>${tc('f')}</w:tr></w:tbl>`))[0].content;
    expect(rows[1].content.map(text)).toEqual(['d', 'e', '']);
    expect(rows[2].content.map(text)).toEqual(['', 'f']);
    expect(rows[2].content[0].attrs.colspan).toBe(2);
    for (const c of [rows[1].content[2], rows[2].content[0]])
      for (const side of ['borderTop', 'borderBottom', 'borderLeft', 'borderRight']) expect(c.attrs[side]).toBe('none');
    expect([rows[1].content[1].attrs.borderRight, rows[2].content[1].attrs.borderLeft]).toEqual(['none', 'none']);
    expect(rows[0].content[1].attrs.borderRight).toBeUndefined();
  });

  it('leaves out a row merged cells fill whole, and they are that row shorter', () => {
    const merge = (t: string, v: string) => `<w:tc><w:tcPr><w:vMerge w:val="${v}"/></w:tcPr><w:p>${t && `<w:r><w:t>${t}</w:t></w:r>`}</w:p></w:tc>`;
    const rows = tables(docxOf(`<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
      <w:tr>${merge('a', 'restart')}${merge('b', 'restart')}</w:tr><w:tr>${merge('', 'continue')}${merge('', 'continue')}</w:tr>
      <w:tr>${merge('', 'continue')}${tc('c')}</w:tr></w:tbl>`))[0].content;
    expect(rows.map((row: any) => row.content.map((c: any) => [text(c), c.attrs.rowspan]))).toEqual([[['a', 2], ['b', 1]], [['c', 1]]]);
  });

  it('gives a grid column without a width the one its cells prefer', () => {
    const grid = (cols: string, rows: string, tblW = '<w:tblW w:w="8000" w:type="dxa"/>') => tables(docxOf(
      `<w:tbl><w:tblPr>${tblW}</w:tblPr>${cols}${rows}</w:tbl><w:p/>`))[0].content.at(-1).content.flatMap((c: N) => c.attrs.colwidth);
    const w = (v: number, type = 'dxa') => `<w:tcW w:w="${v}" w:type="${type}"/>`, tr = (inner: string) => `<w:tr>${inner}</w:tr>`;
    const bare = (n: number) => `<w:tblGrid>${'<w:gridCol/>'.repeat(n)}</w:tblGrid>`;
    const shares = (got: number[]) => got.map((v) => Math.round((v / got.reduce((a, b) => a + b, 0)) * 100));
    // A quarter for the first, the rest for the one that states nothing; a spanning row says no more.
    expect(shares(grid(bare(2), tr(tc('t', '<w:gridSpan w:val="2"/>')) + tr(tc('a', w(1250, 'pct')) + tc('b'))))).toEqual([25, 75]);
    expect(shares(grid(bare(3), tr(tc('t', `${w(6000)}<w:gridSpan w:val="2"/>`) + tc('c')) + tr(tc('a', w(1000)) + tc('b') + tc('c'))))).toEqual([13, 63, 25]);
    expect(shares(grid('', tr(tc('a', w(2000)) + tc('b', w(6000)))))).toEqual([25, 75]);
    expect(shares(grid('<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="0"/></w:tblGrid>', tr(tc('a', w(5000)) + tc('b', w(6000)))))).toEqual([25, 75]);
    // A grid that states its widths stands.
    expect(shares(grid('<w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>', tr(tc('a', w(2000)) + tc('b', w(6000)))))).toEqual([50, 50]);
    expect(shares(grid(bare(2), tr(tc('a') + tc('b'))))).toEqual([50, 50]);
  });

  it('keeps the cells a content control wraps, around a cell or a whole row', () => {
    const sdt = (inner: string) => `<w:sdt><w:sdtPr><w:text/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
    const [table] = tables(docxOf(`<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
      <w:tr>${tc('Type:')}${sdt(tc('value'))}</w:tr>${sdt(`<w:tr>${tc('row')}${tc('control')}</w:tr>`)}</w:tbl><w:p/>`));
    expect(table.content.map((r: N) => r.content.map(text))).toEqual([['Type:', 'value'], ['row', 'control']]);
  });

  // A cell's paragraphs carry no style name, so their style chain is baked in.
  it("centres a cell paragraph whose style centres it", () => {
    const [table] = tables(docxOf(`<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:p><w:pPr><w:pStyle w:val="Centred"/></w:pPr><w:r><w:t>caption</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`, {
      styles: '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
        + '<w:style w:type="paragraph" w:styleId="Centred"><w:name w:val="Centred"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr></w:style>',
    }));
    expect(table.content[0].content[0].content[0].attrs?.textAlign).toBe('center');
  });
});

// A row band's own top/bottom close every band row; where it declares neither, its
// insideH rules the edges inside the banded region.
describe('a row band in a table style', () => {
  const B = (side: string) => `<w:${side} w:val="single" w:sz="12" w:space="0" w:color="000000"/>`;
  const STYLES: Record<string, string> = {
    own: `<w:tblPr><w:tblBorders>${B('top')}${B('bottom')}</w:tblBorders></w:tblPr><w:tblStylePr w:type="band1Horz"><w:tcPr><w:tcBorders>${B('top')}${B('bottom')}<w:insideH w:val="nil"/></w:tcBorders></w:tcPr></w:tblStylePr>`,
    inside: `<w:tblPr><w:tblBorders>${B('top')}${B('bottom')}${B('insideH')}</w:tblBorders></w:tblPr><w:tblStylePr w:type="band1Horz"><w:tcPr><w:tcBorders><w:insideH w:val="nil"/></w:tcBorders></w:tcPr></w:tblStylePr><w:tblStylePr w:type="band2Horz"><w:tcPr><w:tcBorders><w:insideH w:val="nil"/></w:tcBorders></w:tcPr></w:tblStylePr>`,
  };
  const tbl = (id: string) => `<w:tbl><w:tblPr><w:tblStyle w:val="${id}"/><w:tblLook w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>`
    + Array.from({ length: 4 }, (_, i) => `<w:tr>${tc(`r${i}`)}</w:tr>`).join('') + '</w:tbl><w:p/>';
  // Per row boundary: whether it draws a line, from either cell's side.
  const edges = (table: N) => {
    const sides = table.content.map((r: N) => r.content[0].attrs);
    const line = (v: unknown) => typeof v === 'string' && v !== 'none';
    return sides.slice(0, -1).map((a: N, i: number) => line(a.borderBottom) || line(sides[i + 1].borderTop));
  };
  const [own, inside] = tables(docxOf(tbl('own') + tbl('inside'), {
    styles: Object.entries(STYLES).map(([k, v]) => `<w:style w:type="table" w:styleId="${k}"><w:name w:val="${k}"/>${v}</w:style>`).join(''),
  }));
  it('closes every band row with its own top and bottom', () => {
    expect(edges(own)).toEqual([true, true, true]);
  });
  it('rules nothing inside where it declares insideH nil and no edges', () => {
    expect(edges(inside)).toEqual([false, false, false]);
  });
});

// Table styles paint their conditional areas (w:tblStylePr). The definition is not in the
// editor's registry, so import bakes it into the cells; a re-export carries the bake.
describe('a table style paints its conditional areas', () => {
  const BLUE = 'single" w:sz="8" w:color="4F81BD';
  const STYLES = `<w:style w:type="table" w:default="1" w:styleId="NormalTable"><w:name w:val="Normal Table"/></w:style>
    <w:style w:type="table" w:styleId="Banded"><w:name w:val="Banded Accent"/><w:basedOn w:val="NormalTable"/>
      <w:tblPr><w:tblStyleRowBandSize w:val="1"/><w:tblBorders>
        <w:top w:val="${BLUE}"/><w:left w:val="${BLUE}"/><w:bottom w:val="${BLUE}"/>
        <w:right w:val="${BLUE}"/><w:insideH w:val="${BLUE}"/><w:insideV w:val="${BLUE}"/>
      </w:tblBorders></w:tblPr><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="EEF3FA"/></w:tcPr>
      <w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr>
        <w:tcPr><w:tcBorders><w:bottom w:val="single" w:sz="18" w:color="4F81BD"/><w:insideV w:val="nil"/></w:tcBorders>
          <w:shd w:val="clear" w:color="auto" w:fill="4F81BD"/></w:tcPr></w:tblStylePr>
      <w:tblStylePr w:type="band1Horz"><w:tcPr><w:tcBorders><w:insideH w:val="nil"/></w:tcBorders>
          <w:shd w:val="clear" w:color="auto" w:fill="D3DFEE"/></w:tcPr></w:tblStylePr>
      <w:tblStylePr w:type="firstCol"><w:rPr><w:b/></w:rPr></w:tblStylePr>
    </w:style>`;
  const LOOK = '<w:tblLook w:firstRow="1" w:firstColumn="1" w:noHBand="0" w:noVBand="1"/>';
  const head = (look: string) => `<w:tbl><w:tblPr><w:tblStyle w:val="Banded"/>${look}</w:tblPr><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>`;
  // 4 rows × 2 columns: header row, first column, row bands.
  const table = (look = LOOK) => head(look) + [0, 1, 2, 3].map((r) => `<w:tr>${tc(`r${r}c0`)}${tc(`r${r}c1`)}</w:tr>`).join('') + '</w:tbl>';
  // The same grid with its first column merged from the first body row down to the last.
  const mergedTable = () => head(LOOK) + [0, 1, 2, 3].map((r) =>
    `<w:tr>${r === 0 ? tc('h') : tc('m', r === 1 ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>')}${tc(`r${r}`)}</w:tr>`).join('') + '</w:tbl>';
  const docxWith = (body: string) => docxOf(body, { styles: STYLES });
  const rows = cellsOf(docxWith(table()));

  it('shades the header row and bands from the first body row', () => {
    // The style's whole-table shading lies under the areas, where no band paints.
    expect(rows.map((r) => r[0].attrs.backgroundColor)).toEqual(['#4F81BD', '#D3DFEE', '#EEF3FA', '#D3DFEE']);
  });
  it('bakes the area’s run properties onto the cell’s text', () => {
    expect(marksOf(rows[0][1])).toEqual([{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#FFFFFF' } }]);
    expect(marksOf(rows[1][0])).toEqual([{ type: 'bold' }]); // first column
    expect(marksOf(rows[1][1])).toEqual([]);
  });
  it('takes an area’s outer side at its edge and its inside line within it', () => {
    expect(rows[0][0].attrs.borderBottom).toBe('2.25pt solid #4F81BD'); // rule under the header
    expect(rows[0][0].attrs.borderRight).toBe('none'); // firstRow insideV nil
    // Only band1 declares insideH, and only a boundary inside the banded region takes it.
    expect(rows[3][0].attrs.borderTop).toBe('none');
    expect(rows[2][0].attrs.borderTop).toBe('1pt solid #4F81BD');
    expect(rows[3][0].attrs.borderBottom).toBe('1pt solid #4F81BD'); // the table's own edge
  });
  it('gives a merged cell the edges of every row it covers', () => {
    const merged = cellsOf(docxWith(mergedTable()));
    expect(merged[1][0].attrs.rowspan).toBe(3);
    expect(merged[1][0].attrs.borderBottom).toBe('1pt solid #4F81BD');
  });
  it('paints nothing the table’s look switches off', () => {
    const off = cellsOf(docxWith(table('<w:tblLook w:firstRow="0" w:firstColumn="0" w:noHBand="1" w:noVBand="1"/>')));
    expect(off[0][0].attrs.backgroundColor).toBe('#EEF3FA');
    expect(off[1][0].attrs.backgroundColor).toBe('#EEF3FA');
    expect(marksOf(off[1][0])).toEqual([]);
  });
  it('reads the older w:val bitmask where the named flags are absent', () => {
    const hex = cellsOf(docxWith(table('<w:tblLook w:val="04A0"/>')));
    expect(hex[0][0].attrs.backgroundColor).toBe('#4F81BD');
    expect(hex[1][0].attrs.backgroundColor).toBe('#D3DFEE');
  });
  it('carries the bake back out, since the exported style has no areas', async () => {
    const doc = { type: 'doc', content: [{ type: 'table', content: blocksOf(table(), { styles: STYLES })[0].content }] };
    const bytes = await buildDocx(doc as N, MARGINS);
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).not.toContain('tblStylePr');
    const again = cellsOf(bytes);
    expect(again[0][0].attrs.backgroundColor).toBe('#4F81BD');
    expect(again[2][0].attrs.backgroundColor).toBe('#EEF3FA');
    expect(marksOf(again[1][0])).toEqual([{ type: 'bold' }]);
  });
});

// docDefaults ← the table style's w:pPr ← the paragraph style's chain ← direct w:pPr:
// a table style zeroing the space after does not take it off a Normal that declares one,
// but its line spacing does beat docDefaults'.
describe('a table style’s w:pPr ranks under the paragraph style', () => {
  const spacedTable = (cellPPr = '') => docxOf(
    `<w:tbl><w:tblPr><w:tblStyle w:val="Tight"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:p>${cellPPr}<w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`,
    { styles: `<w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:after="200" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
      <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="160"/></w:pPr></w:style>
      <w:style w:type="table" w:styleId="Tight"><w:name w:val="Tight"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:style>` });
  const attrsOf = (bytes: Uint8Array) => cellsOf(bytes)[0][0].content[0].attrs;

  it('keeps the paragraph style’s space after and takes the table style’s line', () => {
    expect(attrsOf(spacedTable())).toMatchObject({ spaceAfter: 8, lineHeight: '1' });
  });
  it('lets direct w:pPr beat both', () => {
    expect(attrsOf(spacedTable('<w:pPr><w:spacing w:after="480" w:line="480" w:lineRule="auto"/></w:pPr>'))).toMatchObject({ spaceAfter: 24, lineHeight: '2' });
  });
  it('round-trips the baked values', async () => {
    const bytes = await buildDocx({ type: 'doc', content: (importDocx(spacedTable()).content as N).content } as N, MARGINS);
    // The export's default line height is single again, so the re-import drops the baked
    // '1' as default-equal; the non-default space after stays.
    const attrs = attrsOf(bytes);
    expect(attrs).toMatchObject({ spaceAfter: 8 });
    expect(attrs.lineHeight).toBeUndefined();
  });
});

// docDefaults ← table style ← its areas ← paragraph style ← character style ← direct.
describe('a table style’s text formatting', () => {
  const T = (rPr: string, pPr = '', areas = '') => `<w:style w:type="table" w:styleId="T"><w:name w:val="T"/>${pPr && `<w:pPr>${pPr}</w:pPr>`}<w:rPr>${rPr}</w:rPr>${areas}</w:style>`;
  const normal = (rPr = '', pPr = '') => `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
  const para = (inner: string, pPr = '', rPr = '') => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}${inner}</w:r></w:p>`;
  const styledTable = (cell: string, look = '') => `<w:tbl><w:tblPr><w:tblStyle w:val="T"/>${look}</w:tblPr><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>`
    + `<w:tr><w:tc>${cell}</w:tc>${tc('b')}</w:tr><w:tr>${tc('c')}${tc('d')}</w:tr></w:tbl><w:p/>`;
  const X = '<w:t>x</w:t>';
  // What a cell's first run shows: the block's own values where the run states none.
  const shown = (cell: N) => {
    const block = cell.content[0], marks: N[] = block.content?.[0].marks ?? block.attrs?.markRun ?? [], ts = marks.find((m) => m.type === 'textStyle')?.attrs ?? {};
    return { bold: marks.some((m) => m.type === 'bold'), color: ts.color ?? null, size: ts.fontSize ?? block.attrs?.fontSize ?? null, align: block.attrs?.textAlign ?? null };
  };
  const first = (styles: string, cell = para(X), settings = '') => shown(cellsOf(docxOf(styledTable(cell), { styles, settings }))[0][0]);
  const RED = '<w:b/><w:color w:val="FF0000"/>', CENTRE = '<w:jc w:val="center"/>', sz = (n: number) => `<w:sz w:val="${n}"/>`;
  const STRICT = '<w:compat><w:compatSetting w:name="overrideTableStyleFontSizeAndJustification" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/></w:compat>';

  it('reaches the cells’ text, an empty cell’s too', () => {
    const want = { bold: true, color: '#FF0000', size: '15pt', align: 'center' };
    expect(first(normal() + T(RED + sz(30), CENTRE))).toEqual(want);
    expect(first(normal() + T(RED + sz(30), CENTRE), '<w:p/>')).toEqual(want);
  });
  it('gives way to the paragraph style, the character style and direct formatting', () => {
    const styles = normal() + T(RED, CENTRE) + '<w:style w:type="paragraph" w:styleId="P"><w:name w:val="P"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="right"/></w:pPr><w:rPr><w:color w:val="00FF00"/></w:rPr></w:style>'
      + '<w:style w:type="character" w:styleId="C"><w:name w:val="C"/><w:rPr><w:color w:val="0000FF"/></w:rPr></w:style>';
    expect(first(styles, para(X, '<w:pStyle w:val="P"/>'))).toMatchObject({ bold: true, color: '#00FF00', align: 'right' });
    expect(first(styles, para(X, '<w:jc w:val="left"/>', '<w:b w:val="0"/><w:color w:val="123456"/>'))).toMatchObject({ bold: false, color: '#123456', align: 'left' });
    const char = cellsOf(docxOf(styledTable(para(X, '', '<w:rStyle w:val="C"/>')), { styles }))[0][0].content[0].content[0].marks;
    expect(char.find((m: N) => m.type === 'textStyle')?.attrs?.color).toBeUndefined();
  });
  it('reaches a run in a character style too, and so does an unnamed paragraph style', () => {
    const styles = normal() + T(RED + sz(30)) + '<w:style w:type="paragraph" w:styleId="P"><w:name w:val="P"/><w:rPr><w:color w:val="00FF00"/></w:rPr></w:style><w:style w:type="character" w:styleId="C"><w:name w:val="C"/><w:rPr><w:i/></w:rPr></w:style>';
    const run = (pPr: string) => first(styles, para(X, pPr, '<w:rStyle w:val="C"/>'));
    expect(run('')).toMatchObject({ bold: true, color: '#FF0000', size: '15pt' });
    expect(run('<w:pStyle w:val="P"/>').color).toBe('#00FF00');
  });
  // overrideTableStyleFontSizeAndJustification, on where compatibility mode 15 leaves it out.
  it.each([
    ['12pt and left in the default style', sz(24), '<w:jc w:val="left"/>', '', '15pt', 'center'],
    ['11pt in the default style', sz(22), '', '', '11pt', 'center'],
    ['9pt and justified in the default style', sz(18), '<w:jc w:val="both"/>', '', '9pt', 'justify'],
    ['12pt and left with the setting on', sz(24), '<w:jc w:val="left"/>', STRICT, '12pt', null],
    ['12pt and left in compatibility mode 15', sz(24), '<w:jc w:val="left"/>', STRICT.replace('overrideTableStyleFontSizeAndJustification', 'compatibilityMode').replace('w:val="1"', 'w:val="15"'), '12pt', null],
    ['the document default’s size repeated in the default style', sz(20), '', STRICT, '15pt', 'center'],
  ])('weighs its size and alignment against %s', (_name, rPr, pPr, settings, size, align) => {
    // Only a size apart from the default style's is stated.
    const got = first(normal(rPr, pPr) + T(sz(30), CENTRE), para(X), settings);
    expect([got.size ?? `${parseInt(rPr.match(/\d+/)![0], 10) / 2}pt`, got.align]).toEqual([size, align]);
  });
  // Each level that differs from docDefaults flips it; direct formatting sets it.
  it.each([
    ['both bold', '<w:b/>', '<w:b/>', '', false],
    ['both bold, the run too', '<w:b/>', '<w:b/>', '<w:b/>', true],
    ['a bold table style, a paragraph style that is not', '<w:b/>', '<w:b w:val="0"/>', '', true],
    ['a bold table style, a run that is not', '<w:b/>', '', '<w:b w:val="0"/>', false],
  ])('toggles bold: %s', (_name, table, style, run, bold) => {
    const styles = normal() + T(table) + `<w:style w:type="paragraph" w:styleId="P"><w:name w:val="P"/><w:rPr>${style}</w:rPr></w:style>`;
    expect(first(styles, para(X, '<w:pStyle w:val="P"/>', run)).bold).toBe(bold);
  });
  it('lays the areas over it, column bands over row bands and a corner over both its edges', () => {
    const area = (type: string, color: string, more = '') => `<w:tblStylePr w:type="${type}"><w:pPr><w:jc w:val="right"/></w:pPr><w:rPr><w:color w:val="${color}"/>${more}</w:rPr></w:tblStylePr>`;
    const at = (flags: string) => cellsOf(docxOf(styledTable(para(X), `<w:tblLook ${flags}/>`), { styles: normal() + T(RED, CENTRE,
      area('firstRow', '111111', '<w:b w:val="0"/>') + area('firstCol', '222222') + area('nwCell', '333333') + area('band1Horz', '444444') + area('band1Vert', '555555')) })).map((row) => row.map(shown));
    const edges = at('w:firstRow="1" w:firstColumn="1" w:noHBand="1" w:noVBand="1"');
    expect(edges.map((row) => row.map((c) => c.color))).toEqual([['#333333', '#111111'], ['#222222', '#FF0000']]);
    expect(edges.map((row) => row.map((c) => [c.bold, c.align]))).toEqual([[[false, 'right'], [false, 'right']], [[true, 'right'], [true, 'center']]]);
    expect(at('w:noHBand="0" w:noVBand="0"')[0].map((c) => c.color)).toEqual(['#555555', '#444444']);
  });
  it('leaves a text box, a footnote and a nested table in the cell alone', () => {
    const box = `<w:drawing><wp:inline><wp:extent cx="900000" cy="900000"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:spPr/><wps:txbx><w:txbxContent>${para(X)}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing>`;
    const nested = `<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${tc('x')}</w:tr></w:tbl>`;
    const res = importDocx(docxOf(styledTable(para(box) + nested + para('<w:footnoteReference w:id="2"/>')), { styles: normal() + T(RED + sz(30), CENTRE),
      files: { 'word/footnotes.xml': `<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="2">${para(X)}</w:footnote></w:footnotes>` } }));
    const json = JSON.stringify((function texts(n: N): N[] { return n?.text === 'x' ? [n.marks ?? []] : Array.isArray(n) || (n && typeof n === 'object') ? Object.values(n).flatMap(texts) : []; })(res));
    expect(json).toBe('[[],[],[]]');
  });
  it('survives the save, and states nothing twice after another', async () => {
    const docs = [(importDocx(docxOf(styledTable(para(X)), { styles: normal() + T(RED + sz(30), CENTRE) })).content) as N];
    for (let i = 0; i < 2; i++) docs.push(importDocx(await buildDocx(docs[i], MARGINS)).content);
    expect(shown(docs[1].content[0].content[0].content[0])).toEqual({ bold: true, color: '#FF0000', size: '15pt', align: 'center' });
    expect(docs[2].content[0]).toEqual(docs[1].content[0]);
  });
});

// A block in a cell carries no style name: what its paragraph style draws rides on it.
// The document's font is the default style's, so it is no formatting there, but it is under a style with another.
it('keeps a run in the document’s font under a cell’s style of another, and one that says none', async () => {
  const F = (f: string) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}"/>`, r = (f: string) => `<w:r><w:rPr>${f && F(f)}</w:rPr><w:t>${f || 'none'}字 </w:t></w:r>`;
  const styles = `<w:docDefaults><w:rPrDefault><w:rPr>${F('Arial')}</w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="N"><w:name w:val="Normal"/></w:style>`
    + `<w:style w:type="paragraph" w:styleId="W"><w:name w:val="Normal (Web)"/><w:basedOn w:val="N"/><w:rPr>${F('Georgia')}</w:rPr></w:style>`;
  const p = (mark: string) => `<w:p><w:pPr><w:pStyle w:val="W"/><w:rPr>${mark && F(mark)}</w:rPr></w:pPr>${r('Arial')}${r('Georgia')}${r('')}</w:p>`;
  const read = importDocx(docxOf(`<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${p('')}${p('Arial')}</w:tc></w:tr></w:tbl><w:p/>`, { styles }));
  const fonts = (doc: N) => doc.content[0].content[0].content[0].content.map((b: N) => b.content.map((n: N) => [n.text.replace('字 none', ''), ...['fontFamily', 'fontFamilyAsian']
    .map((k) => n.marks?.find((m: N) => m.type === 'textStyle')?.attrs?.[k] ?? b.attrs?.[k] ?? 'Arial')].join()).join(''));
  const want = Array(2).fill('Arial字 ,Arial,ArialGeorgia字 ,Georgia,Georgia');
  expect(fonts(read.content)).toEqual(want);
  for (const back of await roundTrips(read.content as N, read.styles)) expect(fonts(back)).toEqual(want);
});

it('keeps the indents, rule lines and shading a paragraph style gives a cell’s paragraph', () => {
  const style = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="P"><w:name w:val="P"/><w:pPr><w:pBdr><w:top w:val="single" w:sz="8" w:color="FF0000"/><w:bottom w:val="single" w:sz="8" w:color="FF0000"/></w:pBdr><w:shd w:val="clear" w:fill="00FF00"/><w:ind w:left="567" w:firstLine="567"/></w:pPr></w:style>';
  const cell = (pPr: string) => cellsOf(docxOf(`<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:p><w:pPr><w:pStyle w:val="P"/>${pPr}</w:pPr></w:p></w:tc></w:tr></w:tbl><w:p/>`, { styles: style }))[0][0].content[0].attrs;
  expect(cell('')).toEqual({ indent: 1, indentFirst: 1, backgroundColor: '#00FF00', borderTop: '1pt solid #FF0000', borderBottom: '1pt solid #FF0000' });
  expect(cell('<w:pBdr><w:top w:val="nil"/></w:pBdr><w:ind w:left="0"/>')).toEqual({ indentFirst: 1, backgroundColor: '#00FF00', borderBottom: '1pt solid #FF0000' });
});

// A table draws only what something declares: its own w:tblBorders, else its table
// style's chain. Nothing anywhere (Normal Table) is no border; on-screen gridlines are
// not printed.
describe('table borders', () => {
  const ALL = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="auto"/>`).join('');
  const sides = (styleId: string | null, ownBorders = '') => {
    const [table] = tables(docxOf(`<w:tbl><w:tblPr>${styleId ? `<w:tblStyle w:val="${styleId}"/>` : ''}${ownBorders}</w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${tc('x')}</w:tr></w:tbl>`, {
      styles: `<w:style w:type="table" w:default="1" w:styleId="NormalTable"><w:name w:val="Normal Table"/></w:style>
        <w:style w:type="table" w:styleId="Formula"><w:name w:val="Formel-tab"/><w:basedOn w:val="NormalTable"/><w:tblPr/></w:style>
        <w:style w:type="table" w:styleId="Grid"><w:name w:val="Table Grid"/><w:basedOn w:val="NormalTable"/><w:tblPr><w:tblBorders>${ALL}</w:tblBorders></w:tblPr></w:style>
        <w:style w:type="table" w:styleId="Thick"><w:name w:val="Thick"/><w:basedOn w:val="Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="24" w:color="FF0000"/></w:tblBorders></w:tblPr></w:style>`,
    }));
    const attrs = table.content[0].content[0].attrs;
    return ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'].map((s) => attrs[s] ?? null);
  };
  const NONE = ['none', 'none', 'none', 'none'];
  it.each([
    ['draws nothing when no style in the chain declares one', 'Formula', '', NONE],
    ['draws nothing without a table style', null, '', NONE],
    ["takes the table style's borders, the editor default left off the attrs", 'Grid', '', [null, null, null, null]],
    ['lets a leaf style override one side and inherit the rest', 'Thick', '', ['3pt solid #FF0000', null, null, null]],
    ['lets the table’s own w:tblBorders win over its style', 'Grid', '<w:tblBorders><w:top w:val="nil"/></w:tblBorders>', ['none', null, null, null]],
  ])('%s', (_name, style, own, want) => {
    expect(sides(style, own)).toEqual(want);
  });
});

describe('a paragraph naming a style the file lacks', () => {
  it('is in the default style, in a cell over the table style', () => {
    const styles = '<w:docDefaults><w:rPrDefault/><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
      + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:i/></w:rPr></w:style>'
      + '<w:style w:type="table" w:styleId="Tight"><w:name w:val="Tight"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:style>';
    const para = (id: string) => `<w:p><w:pPr>${id && `<w:pStyle w:val="${id}"/>`}</w:pPr><w:r><w:t>x</w:t></w:r></w:p>`;
    const [cell, ...body] = blocksOf(`<w:tbl><w:tblPr><w:tblStyle w:val="Tight"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>
      <w:tr><w:tc>${para('')}${para('ListParagraph')}</w:tc></w:tr></w:tbl>${para('')}${para('ListParagraph')}`, { styles });
    const [plain, named] = cell.content[0].content[0].content;
    expect(plain.attrs.lineHeight).toBe('1');
    expect(named).toEqual(plain);
    expect(body[1]).toEqual(body[0]);
  });
});
