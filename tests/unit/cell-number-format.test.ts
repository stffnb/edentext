// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A formula cell's own number format. ODF keeps it on the cell's style as a reference
// to a data style; Word on the field, as its `\#` switch.
import { afterEach, describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { CELL_FORMATS, cellFormatCode, cellFormatFromCode, formatCellValue, parseCellValue } from '../../src/lib/utils/cellFormat';
import { evalFormula } from '../../src/lib/utils/tableFormula';
import { Editor } from '@tiptap/core';
import { guessFormat, guessFormula } from '../../src/lib/editor/extensions/tableFormula';
import { CellSelection } from '@tiptap/pm/tables';
import { extensions } from '../../src/lib/editor/extensions';
import { setTableLanguage, tableLanguage } from '../../src/lib/storage/tableOptions.svelte';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import en from '../../src/lib/i18n/locales/en';
import de from '../../src/lib/i18n/locales/de';
import es from '../../src/lib/i18n/locales/es';
import fr from '../../src/lib/i18n/locales/fr';
import pt from '../../src/lib/i18n/locales/pt';
import nl from '../../src/lib/i18n/locales/nl';
import fa from '../../src/lib/i18n/locales/fa';
import ru from '../../src/lib/i18n/locales/ru';
import pl from '../../src/lib/i18n/locales/pl';
import id from '../../src/lib/i18n/locales/id';
import ar from '../../src/lib/i18n/locales/ar';
import ja from '../../src/lib/i18n/locales/ja';
import ko from '../../src/lib/i18n/locales/ko';
import zhHans from '../../src/lib/i18n/locales/zh-Hans';
import zhHant from '../../src/lib/i18n/locales/zh-Hant';

type N = any;

const EN = { decimal: '.', group: ',' };
const cell = (text: string, attrs: N = {}): N => ({
  type: 'tableCell',
  attrs: { colspan: 1, rowspan: 1, colwidth: null, ...attrs },
  content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }],
});
const doc: N = {
  type: 'doc',
  content: [{
    type: 'table',
    content: [
      { type: 'tableRow', content: [cell('1234.5')] },
      { type: 'tableRow', content: [cell('1,234.50', { formula: 'SUM(ABOVE)', cellFormat: 'group2' })] },
    ],
  }],
};
const margins = { top: 2, bottom: 2, left: 2, right: 2 };

const formulaCell = (r: N): N => {
  const table = (r.content as N).content.find((n: N) => n.type === 'table');
  return table.content[1].content[0];
};

describe('a cell number format', () => {
  it('prints the value the way the format says', () => {
    expect(formatCellValue(1234.5, 'general', EN, 'en')).toBe('1234.5');
    expect(formatCellValue(1234.5, 'int', EN, 'en')).toBe('1235');
    expect(formatCellValue(1234.5, 'dec2', EN, 'en')).toBe('1234.50');
    expect(formatCellValue(1234.5, 'group2', EN, 'en')).toBe('1,234.50');
    expect(formatCellValue(0.125, 'percent', EN, 'en')).toBe('13%');
    expect(formatCellValue(0.125, 'percent2', EN, 'en')).toBe('12.50%');
  });

  it('round-trips through ODF', async () => {
    const bytes = await buildOdt(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['content.xml']);
    expect(xml).toContain('<number:number-style style:name="Ncell1" number:language="en">');
    expect(xml).toContain('number:decimal-places="2"');
    expect(xml).toContain('number:grouping="true"');
    expect(xml).toContain('style:data-style-name="Ncell1"');
    const back = formulaCell(importOdt(bytes));
    // ODF has no ABOVE: the export resolves it to the range it covers.
    expect(back.attrs.formula).toBe('SUM(A1)');
    expect(back.attrs.cellFormat).toBe('group2');
  });

  it('round-trips through DOCX', async () => {
    const bytes = await buildDocx(doc, margins, 'portrait');
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(xml).toContain('=SUM(ABOVE) \\# &quot;#,##0.00&quot;');
    const back = formulaCell(importDocx(bytes));
    expect(back.attrs.formula).toBe('SUM(ABOVE)');
    expect(back.attrs.cellFormat).toBe('group2');
  });

  it('leaves a cell in the general format alone', async () => {
    const plain: N = { ...doc, content: [{ ...doc.content[0], content: [
      doc.content[0].content[0],
      { type: 'tableRow', content: [cell('1234.5', { formula: 'SUM(ABOVE)' })] },
    ] }] };
    const xml = strFromU8(unzipSync(await buildOdt(plain, margins, 'portrait'))['content.xml']);
    expect(xml).not.toContain('style:data-style-name');
    const docxXml = strFromU8(unzipSync(await buildDocx(plain, margins, 'portrait'))['word/document.xml']);
    expect(docxXml).toContain('=SUM(ABOVE)');
    expect(docxXml).not.toContain('\\#');
  });
});

describe('a formula in the document\'s language', () => {
  const formulas = ['A1*0.19', '-A1*1250.5', 'SUM(A1:A2)', 'SUM(A1,A2*0.5)', 'ROUND(A1*0.19,2)', 'ROUND(AVERAGE(A1:A2)+1,1)*2', 'MIN((A1+1)*2,3)', 'A1-(-2.5)', '(SUM(A1:A2))*2'];
  const values = ['5', '7'];
  const calc = (f: string) => evalFormula(f, { rows: 9, cols: 2, self: { row: 0, col: 1 }, valueAt: ({ row }) => Number(values[row] ?? NaN) || null });
  const sums: N = { type: 'doc', content: [{ type: 'table', content: formulas.map((formula, i) => ({ type: 'tableRow',
    content: [cell(values[i] ?? 'x'), cell('-', { formula, cellFormat: 'group2' })] })) }] };
  const read = (r: N): string[] => (r.content as N).content[0].content.map((row: N) => row.content[1].attrs.formula);
  const settings = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/settings.xml']);

  it.each(['de-DE', 'en-US', 'fr-FR', 'de-CH', 'de-AT', 'ar-EG'])('is the same after two saves in %s', async (tag) => {
    const [language, country] = tag.split('-');
    for (const [build, open] of [[buildOdt, importOdt], [buildDocx, importDocx]] as const) {
      let content = sums;
      for (let i = 0; i < 2; i++) {
        const back = open(await build(content, margins, 'portrait', undefined, { language, country })) as N;
        expect(read(back)).toEqual(formulas);
        content = back.content;
      }
      expect(read({ content }).map(calc)).toEqual(formulas.map(calc));
      expect(read({ content }).map(calc)).not.toContain(null);
    }
  });

  it('is written with the signs the DOCX states', async () => {
    const save = async (tag: string, compat: string[]) => {
      const [language, country] = tag.split('-');
      const upToCompat = Array.from({ length: 20 }, () => undefined);
      const args = [sums, margins, 'portrait', undefined, { language, country }, ...upToCompat, compat] as unknown as Parameters<typeof buildDocx>;
      const bytes = await buildDocx(...args);
      return { xml: strFromU8(unzipSync(bytes)['word/document.xml']), set: settings(bytes), back: importDocx(bytes) as N };
    };
    for (const [tag, compat, formula, picture, decimal, list] of [
      ['de-DE', [], '=ROUND(A1*0,19;2)', '#.##0,00', ',', ';'], ['en-US', [], '=ROUND(A1*0.19,2)', '#,##0.00', '.', ','],
      ['de-CH', [], '=ROUND(A1*0.19;2)', `#${(1234).toLocaleString('de-CH')[1]}##0.00`, '.', ';'],
      ['de-DE', ['decimalSymbol=.', 'listSeparator=,'], '=ROUND(A1*0.19,2)', '#,##0.00', '.', ','],
      ['en-US', ['decimalSymbol=,', 'listSeparator=;'], '=ROUND(A1*0,19;2)', '#.##0,00', ',', ';'],
    ] as const) {
      const { xml, set, back } = await save(tag, [...compat]);
      expect(xml.replaceAll('&apos;', "'"), tag).toContain(`${formula} \\# &quot;${picture}&quot;`);
      expect(set).toContain(`<w:decimalSymbol w:val="${decimal}"/><w:listSeparator w:val="${list}"/>`);
      expect(read(back)).toEqual(formulas);
      expect((back.content as N).content[0].content[4].content[1].attrs.cellFormat).toBe('group2');
    }
  });
});

// The currency and the date are the document language's own: the symbol where the
// locale puts it, the short date in the locale's order and padding.
describe('the currency and date formats', () => {
  const DE = { language: 'de', country: 'DE' };
  const cellDoc = (format: string): N => ({
    type: 'doc',
    content: [{
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('1234.5')] },
        { type: 'tableRow', content: [cell('x', { formula: 'SUM(ABOVE)', cellFormat: format })] },
      ],
    }],
  });

  it('prints the value in the locale that names the format', () => {
    expect(formatCellValue(1234.5, 'currency', EN, 'en-US')).toBe('$1,234.50');
    expect(formatCellValue(1234.5, 'currency', EN, 'de-DE')).toMatch(/^1\.234,50.€$/);
    // LibreOffice's day 0 is 1899-12-30, so 45000 is 15 March 2023 (probed).
    expect(formatCellValue(45000, 'date', EN, 'en-US')).toBe('3/15/23');
    expect(formatCellValue(45000, 'date', EN, 'de-DE')).toBe('15.03.23');
    // A number no calendar reaches stays a number.
    expect(formatCellValue(1e12, 'date', EN, 'en-US')).toBe('1000000000000');
  });

  it('shows a sample of every format in every UI language', () => {
    for (const l of [en, de, es, fr, pt, nl, ru, pl, id, ar, fa, ja, ko, zhHans, zhHant]) for (const f of CELL_FORMATS) expect(l.table.numberFormats[f]).toBeTruthy();
  });

  it('writes the picture switch each locale spells', () => {
    expect(cellFormatCode('currency', 'en-US')).toBe('$#,##0.00');
    // Word reads the picture with the regional separators, so German swaps them.
    expect(cellFormatCode('currency', 'de-DE')).toMatch(/^#\.##0,00.€$/);
    expect(cellFormatCode('dec2', 'de-DE')).toBe('0,00');
    expect(cellFormatCode('group2', 'de-DE')).toBe('#.##0,00');
    expect(cellFormatCode('date', 'en-US')).toBe('M/d/yy');
    expect(cellFormatCode('date', 'de-DE')).toBe('dd.MM.yy');
    expect(cellFormatFromCode('$#,##0.00')).toBe('currency');
    expect(cellFormatFromCode('dd.MM.yy')).toBe('date');
  });

  it('reads a picture by its shape, whichever locale wrote it', () => {
    expect(cellFormatFromCode('0,00')).toBe('dec2');
    expect(cellFormatFromCode('#.##0,00')).toBe('group2');
    expect(cellFormatFromCode('# ##0,00')).toBe('group2');
    expect(cellFormatFromCode('0,00%')).toBe('percent2');
    expect(cellFormatFromCode('#.##0,00 €')).toBe('currency');
    expect(cellFormatFromCode('0')).toBe('int');
  });

  it('round-trips a currency through both formats', async () => {
    const odt = await buildOdt(cellDoc('currency'), margins, 'portrait', undefined, { language: 'en', country: 'US' });
    const xml = strFromU8(unzipSync(odt)['content.xml']);
    // The style names the document's language, so LibreOffice prints the same
    // separators and symbol the editor does (probed).
    expect(xml).toContain('<number:currency-style style:name="Ncell1" number:language="en" number:country="US">');
    expect(xml).toContain('<number:currency-symbol number:language="en" number:country="US">$</number:currency-symbol>');
    expect(formulaCell(importOdt(odt)).attrs.cellFormat).toBe('currency');

    const docx = await buildDocx(cellDoc('currency'), margins, 'portrait');
    expect(strFromU8(unzipSync(docx)['word/document.xml'])).toContain('\\# &quot;$#,##0.00&quot;');
    expect(formulaCell(importDocx(docx)).attrs.cellFormat).toBe('currency');
  });

  it('round-trips a date through both formats', async () => {
    const odt = await buildOdt(cellDoc('date'), margins, 'portrait', undefined, DE);
    const xml = strFromU8(unzipSync(odt)['content.xml']);
    expect(xml).toContain('<number:date-style style:name="Ncell1" number:language="de" number:country="DE">'
      + '<number:day number:style="long"/><number:text>.</number:text>'
      + '<number:month number:style="long"/><number:text>.</number:text>'
      + '<number:year/></number:date-style>');
    expect(formulaCell(importOdt(odt)).attrs.cellFormat).toBe('date');

    const docx = await buildDocx(cellDoc('date'), margins, 'portrait', undefined, DE);
    expect(strFromU8(unzipSync(docx)['word/document.xml'])).toContain('\\@ &quot;dd.MM.yy&quot;');
    expect(formulaCell(importDocx(docx)).attrs.cellFormat).toBe('date');
  });
});

// Any cell, not only a formula's: its number is rewritten in the format, and ODF keeps
// the format and the value on the cell; DOCX has no format for plain text and keeps the text.
describe('a plain cell number format', () => {
  it('reads every format back as its value', () => {
    for (const f of CELL_FORMATS) {
      const n = f === 'date' ? 45000 : f.startsWith('percent') ? 0.25 : 1234.5;
      for (const lang of ['en', 'de']) {
        const loc = lang === 'de' ? { decimal: ',', group: '.' } : EN;
        const text = formatCellValue(n, f, loc, lang);
        const back = parseCellValue(text, loc, lang);
        expect(formatCellValue(back!, f, loc, lang), `${f} ${lang}`).toBe(text);
      }
    }
    expect(parseCellValue('abc', EN, 'en')).toBeNull();
  });

  it('rewrites the selected cells and round-trips through ODF', async () => {
    const editor = new Editor({ element: document.createElement('div'), extensions,
      content: '<table><tr><td><p>1234.5</p></td><td><p>text</p></td></tr></table>' });
    let first = -1, last = -1;
    editor.state.doc.descendants((n, p) => { if (n.type.name === 'tableCell') { if (first < 0) first = p; last = p; } });
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, first, last)));
    editor.commands.setCellNumberFormat('currency');
    const cells = () => { const out: N[] = []; editor.state.doc.descendants((n) => { if (n.type.name === 'tableCell') out.push(n); }); return out; };
    const [num, word] = cells();
    expect([num.textContent, num.attrs.cellFormat]).toEqual([formatCellValue(1234.5, 'currency', EN, tableLanguage()), 'currency']);
    expect(word.textContent).toBe('text');
    const back = importOdt(await buildOdt(editor.getJSON(), margins, 'portrait', undefined, { language: 'en', country: 'US' }));
    const cellBack = (back.content as N).content.find((n: N) => n.type === 'table').content[0].content[0];
    expect(cellBack.attrs.cellFormat).toBe('currency');
    expect(cellBack.attrs.formula ?? null).toBeNull();
    editor.commands.selectTable();
    editor.commands.setCellNumberFormat('general');
    expect([cells()[0].textContent, cells()[0].attrs.cellFormat]).toEqual(['1234.5', null]);
    editor.destroy();
  });
});

// What the formula dialog proposes for the empty last cell of a column, and what it prints.
describe('the format a formula takes from the cells it reads', () => {
  const lang = tableLanguage();
  afterEach(() => setTableLanguage(lang));

  type Cell = string | { text: string; format?: string; header?: boolean };
  const open = (cells: Cell[], language: string): Editor => {
    setTableLanguage(language);
    const editor = new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [
      { type: 'table', content: [...cells, ''].map((c) => {
        const { text, format = null, header = false } = typeof c === 'string' ? { text: c } : c;
        return { type: 'tableRow', content: [{ type: header ? 'tableHeader' : 'tableCell', attrs: { cellFormat: format },
          content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] }] };
      }) }, { type: 'paragraph' }] } });
    editor.commands.setTextSelection(cellsOf(editor).at(-1)!.pos + 2);
    return editor;
  };
  const cellsOf = (editor: Editor) => {
    const out: { pos: number; node: N }[] = [];
    editor.state.doc.descendants((node, pos) => { if (/^table(Cell|Header)$/.test(node.type.name)) out.push({ pos, node }); });
    return out;
  };
  const plain = (s: string) => s.replace(/\s/gu, ' ');

  const sum = 'SUM(ABOVE)';
  it.each<[string, Cell[], string, string | null, string]>([
    ['de', ['1.850,00', '620,00', '2.400,00'], sum, 'group2', '4.870,00'],
    ['en-US', ['1,850.00', '620.00', '2,400.00'], sum, 'group2', '4,870.00'],
    ['es', ['1.850,00', '620,50'], sum, 'group2', '2.470,50'],
    ['de', ['1850,00', '620,00'], sum, 'dec2', '2470,00'],
    ['de', ['620,00', '-700,50'], sum, 'dec2', '-80,50'],
    ['de', ['1.850,00 €', '-620,00 €'], sum, 'currency', '1.230,00 €'],
    ['en-US', ['$1,850.00', '-$620.00'], sum, 'currency', '$1,230.00'],
    ['de', ['1.850,00 €', '620,00'], sum, 'group2', '2.470,00'],
    ['de', ['$5', '620,00'], sum, 'dec2', '620,00'],
    ['de', ['1.850', '620'], sum, null, '2470'],
    ['de', ['1.850,00', '620'], sum, null, '2470'],
    ['de', ['1,5', '2,25'], sum, null, '3,75'],
    ['de', ['10,00', '', '1.620,00'], sum, 'group2', '1.620,00'],
    ['de', ['10,00', 'Text', '20,00'], 'SUM(A1:A3)', 'dec2', '30,00'],
    ['de', ['', ''], sum, null, '0'],
    ['de', [{ text: '10%', format: 'percent' }, { text: '25%', format: 'percent' }], sum, 'percent', '35%'],
    ['de', [{ text: '10%', format: 'percent' }, '25,00'], sum, null, '25,1'],
    ['de', [{ text: '15.03.23', format: 'date' }], sum, null, '45000'],
    ['de', [{ text: '2024', header: true }, '1.850,00', '620,00'], sum, 'group2', '4.494,00'],
    ['de', ['1.850,00', '620,00'], 'COUNT(ABOVE)', null, '2'],
    ['de', ['10,00', '20,00'], 'A1+A2+0.005', null, '30,005'],
    ['de', ['10,00', '10,00', '10,01'], 'AVERAGE(ABOVE)', 'dec2', '10,00'],
    ['de', ['10,00', '20,00'], 'SUM(', null, '\u0000'],
  ])('%s %j %s: %s', (language, cells, formula, format, text) => {
    const editor = open(cells, language);
    expect(guessFormat(editor.state, `=${formula}`)).toBe(format);
    editor.commands.setCellFormula(formula);
    const { node } = cellsOf(editor).at(-1)!;
    expect(node.attrs.cellFormat).toBe(format);
    if (text !== '\u0000') expect(plain(node.textContent)).toBe(text);
    editor.destroy();
  });

  it('a total is in error with the formula it reads, in the file too, and right once that is corrected', async () => {
    const editor = open(['5', '7', ''], 'en');
    editor.commands.setCellFormula(sum);
    const [, , middle, last] = cellsOf(editor);
    editor.chain().setTextSelection(middle.pos + 2).setCellFormula('SUM(').run();
    expect(cellsOf(editor).at(-1)!.node.textContent).toBe(cellsOf(editor)[2].node.textContent);
    // The range of the direction takes the cell in error in, so the reader's total is one too.
    const xml = strFromU8(unzipSync(await buildOdt(editor.getJSON(), margins, 'portrait'))['content.xml']);
    expect(xml).toContain('ooow:sum &lt;A1:A3&gt;');
    editor.commands.setCellFormula(sum);
    expect(cellsOf(editor).slice(2).map((c) => c.node.textContent)).toEqual(['12', '24']);
    expect(last.node.attrs.formula).toBe(sum);
    editor.destroy();
  });

  it('keeps the format a cell already has', () => {
    const editor = open(['1.850,00', '620,00'], 'de');
    editor.commands.setCellNumberFormat('int');
    editor.commands.setCellFormula(sum);
    expect(cellsOf(editor).at(-1)!.node.textContent).toBe('2470');
    editor.commands.setCellFormula(sum, null);
    expect(cellsOf(editor).at(-1)!.node.attrs.cellFormat).toBeNull();
    editor.destroy();
  });

  it.each([['1.850,00', '620,00'], ['1.850,00 €', '620,00 €']])('reads back from both files and follows a changed cell (%s, %s)', async (...cells) => {
    const editor = open(cells, 'de');
    expect(guessFormula(editor.state)).toBe('=SUM(ABOVE)');
    editor.commands.setCellFormula(sum);
    const shown = cellsOf(editor).at(-1)!.node;
    const DE = { language: 'de', country: 'DE' };
    const odt = await buildOdt(editor.getJSON(), margins, 'portrait', undefined, DE);
    expect(strFromU8(unzipSync(odt)['content.xml'])).toContain('office:value="2470"');
    const docx = await buildDocx(editor.getJSON(), margins, 'portrait', undefined, DE);
    editor.destroy();
    for (const [read, formula] of [[importOdt(odt), 'SUM(A1:A2)'], [importDocx(docx), sum]] as [N, string][]) {
      const back = new Editor({ element: document.createElement('div'), extensions, content: read.content });
      const last = cellsOf(back).at(-1)!.node;
      expect([last.textContent, last.attrs.formula, last.attrs.cellFormat]).toEqual([shown.textContent, formula, shown.attrs.cellFormat]);
      const at = cellsOf(back)[1].pos + 2;
      back.commands.insertContentAt({ from: at, to: at + 6 }, '1.000,00');
      expect(plain(cellsOf(back).at(-1)!.node.textContent)).toBe(plain(shown.textContent).replace('2.470', '2.850'));
      back.destroy();
    }
  });
});

// A new row of a price list takes the column's format, as in LibreOffice, and with it the number
// typed there once the cursor leaves the cell, number recognition on or off.
describe('a number typed into a formatted cell', () => {
  const lang = tableLanguage();
  afterEach(() => { setTableLanguage(lang); setRecordChanges(false); });
  const cellsOf = (e: Editor) => {
    const out: { pos: number; node: N }[] = [];
    e.state.doc.descendants((node, pos) => { if (/^table(Cell|Header)$/.test(node.type.name)) out.push({ pos, node }); });
    return out;
  };
  const texts = (e: Editor) => cellsOf(e).map(({ node }) => node.textContent.replace(/\s/gu, ' '));
  const open = (format: string | null, texts = ['1', '2']) => {
    setTableLanguage('de');
    return new Editor({ element: document.createElement('div'), extensions, content: { type: 'doc', content: [
      { type: 'table', content: texts.map((t) => ({ type: 'tableRow', content: [cell(t, { cellFormat: format })] })) }, { type: 'paragraph' }] } });
  };
  const into = (e: Editor, i: number) => e.commands.setTextSelection(cellsOf(e)[i].pos + 2);
  const leave = (e: Editor) => e.commands.setTextSelection(e.state.doc.content.size - 1);

  it.each<[string, number, (e: Editor) => unknown]>([
    ['a row below', 0, (e) => e.commands.addRowAfter()], ['a row above', 1, (e) => e.commands.addRowBefore()],
    ['a column', 0, (e) => e.commands.addColumnAfter()],
    ['Tab in the last cell', 1, (e) => e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'Tab' })))],
  ])('%s takes the format, recorded or not', async (_name, at, insert) => {
    for (const recording of [false, true]) {
      const e = open('currency');
      into(e, at);
      setRecordChanges(recording);
      insert(e);
      const i = cellsOf(e).findIndex(({ node }) => !node.textContent);
      into(e, i);
      // Empty, the cell keeps it through a file.
      const back = new Editor({ extensions, content: importOdt(await buildOdt(e.getJSON(), margins, 'portrait')).content });
      expect(cellsOf(back)[i].node.attrs.cellFormat).toBe('currency');
      e.view.dispatch(e.state.tr.insertText('12,5'));
      leave(e);
      expect(texts(e)[i]).toBe('12,50 €');
      e.commands.undo();
      expect(texts(e)[i]).toBe('12,5');
      leave(e);
      e.commands.redo();
      expect(texts(e)[i]).toBe('12,50 €');
      if (!recording) continue;
      e.commands.rejectRevisions(true);
      expect(texts(e)).toEqual(['1', '2']);
    }
  });

  it.each([
    ['currency', '12', '12,00 €'], ['currency', '12 €', '12,00 €'], ['currency', '12,345', '12,345'], ['currency', 'free', 'free'],
    ['percent', '25', '25%'], ['percent', '12,5', '12,5'], ['int', '1,5', '1,5'], ['date', '2024', '2024'], ['date', '1.2.24', '01.02.24'], [null, '12', '12'],
  ])('in %s %s reads %s', (format, typed, shown) => {
    const e = open(format, ['']);
    into(e, 0);
    e.view.dispatch(e.state.tr.insertText(typed));
    leave(e);
    expect(texts(e)).toEqual([shown]);
  });

  it('a cell only passed through stays as it was', () => {
    const e = open('currency');
    into(e, 0);
    into(e, 1);
    leave(e);
    expect(texts(e)).toEqual(['1', '2']);
  });

  it('a number over two lines stays', () => {
    const e = open('currency', ['']);
    into(e, 0);
    e.view.dispatch(e.state.tr.insertText('12'));
    e.commands.splitBlock();
    e.view.dispatch(e.state.tr.insertText('34'));
    leave(e);
    into(e, 0);
    e.commands.setCellNumberFormat('dec2');
    expect(texts(e)).toEqual(['1234']);
  });
});
