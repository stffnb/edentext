// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The cell-formula language and number recognition: the pure half (parse, evaluate,
// translate to and from LibreOffice's own syntax) plus the two commands that read a
// real table — evaluation over a ProseMirror doc, and the row sort.
import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { Table, TableHeader, TableCell } from '@tiptap/extension-table';
import { ResizableTableRow } from '../../src/lib/editor/extensions/tableRow';
import { TableFormula, evaluateTable } from '../../src/lib/editor/extensions/tableFormula';
import { sortedRows, canSortTable, sortCollators, type SortType } from '../../src/lib/editor/extensions/tableSort';
import {
  numberLocale, parseCellNumber, formatCellNumber, evalFormula,
  toWriterFormula, fromWriterFormula, fromWordFormula, writerSigns, wordSigns, colName, parseRef, readTypedFormula, shownFormula,
} from '../../src/lib/utils/tableFormula';

type N = any;

const EN = numberLocale('en');
const DE = numberLocale('de');

const schema = getSchema([Document, Paragraph, Text, Table, ResizableTableRow, TableCell, TableHeader, TableFormula]);

const cell = (text: string, formula: string | null = null): N => ({
  type: 'tableCell',
  attrs: { colspan: 1, rowspan: 1, colwidth: null, formula },
  content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }],
});
const table = (...rows: N[][]): N =>
  schema.nodeFromJSON({ type: 'table', content: rows.map((cells) => ({ type: 'tableRow', content: cells })) });

// The grid of a one-column table, as a formula reads it.
const column = (...texts: string[]): N[][] => texts.map((t) => [cell(t)]);

describe('a formula typed in the document\'s language', () => {
  const at = { rows: 3, cols: 2, self: { row: 2, col: 1 }, valueAt: () => 100 };
  it.each([
    ['A1*0,19', 19], ['SUM(A1*0,19)', 19], ['ROUND(A1*0,1234;1)', 12.3], ['ROUND(A1*0,1234,1)', 12.3], ['A1-1.000', -900],
    ['A1+1.250,5', 1350.5], ['ROUND(A1,2)', 100], ['A1*,5', 50], ['SUM(A1;B1)', 200], ['A1*0.19', 19], ['A1/1,005', 100 / 1.005],
  ])('%s is read, shown and read again', (typed, want) => {
    const stored = readTypedFormula(typed, DE);
    expect(evalFormula(stored, at)).toBeCloseTo(want, 9);
    expect(readTypedFormula(shownFormula(stored, DE), DE)).toBe(stored.replace('*.', '*0.'));
    expect(readTypedFormula('ROUND(A1*0.5,2)', EN)).toBe('ROUND(A1*0.5,2)');
  });
});

describe('number recognition', () => {
  it('reads a number in the document\'s own language', () => {
    expect(parseCellNumber('1234.5', EN)).toBe(1234.5);
    expect(parseCellNumber('1,234.5', EN)).toBe(1234.5);
    expect(parseCellNumber('1.234,5', DE)).toBe(1234.5);
    expect(parseCellNumber('-7', EN)).toBe(-7);
    expect(parseCellNumber(' 42 ', EN)).toBe(42);
  });

  it('leaves text alone', () => {
    for (const text of ['', 'alpha', '12 apples', '1.2.3', '5%', '€5']) {
      expect(parseCellNumber(text, EN), text).toBeNull();
    }
    // A separator groups thousands or it is no grouping: dates, chapters, the other language's decimals.
    for (const text of ['15.01.2024', '1.2.3', '1.10', '1.234.5', '1,234.567']) expect(parseCellNumber(text, DE), text).toBeNull();
    expect(parseCellNumber('2,5', EN)).toBeNull();
    expect(parseCellNumber('-12.345.678', DE)).toBe(-12345678);
    expect(parseCellNumber('12,34,567', EN)).toBe(1234567);
  });

  it('reads the languages that leave four digits ungrouped, and the straight Swiss apostrophe', () => {
    for (const [text, lang] of [['12,50', 'es'], ['1.234.012,50', 'es'], ['1 012,50', 'pl'], ["1'012.50", 'de-CH'],
      ['1.012,50', 'de-AT'], ['1 012,50', 'de-AT']] as const) {
      expect(parseCellNumber(text, numberLocale(lang))! % 1000, `${text} ${lang}`).toBe(12.5);
    }
    expect(parseCellNumber('1.850', numberLocale('de-AT'))).toBe(1850);
  });

  it('writes it back in the general number format', () => {
    expect(formatCellNumber(19.5, EN)).toBe('19.5');
    expect(formatCellNumber(19.5, DE)).toBe('19,5');
    // The float noise of a sum, rounded off rather than printed.
    expect(formatCellNumber(0.1 + 0.2, EN)).toBe('0.3');
  });
});

describe('formula bounds', () => {
  it('rejects references and literals beyond safe numeric ranges', () => {
    expect(parseRef('A9007199254740992')).toBeNull();
    expect(parseRef('ZZZZZZZZZZZZZZZZZZ1')).toBeNull();
    expect(evalFormula('1'.repeat(400), { rows: 1, cols: 1, self: { row: 0, col: 0 }, valueAt: () => null })).toBeNull();
  });
});

describe('evalFormula', () => {
  const grid = [[10, null], [2.5, null], [7, null], [null, null]];
  const ctx = {
    rows: 4, cols: 2, self: { row: 3, col: 0 },
    valueAt: ({ row, col }: { row: number; col: number }) => grid[row]?.[col] ?? null,
  };

  it('sums the run above the cell', () => {
    expect(evalFormula('SUM(ABOVE)', ctx)).toBe(19.5);
    expect(evalFormula('AVERAGE(A1:A3)', ctx)).toBe(6.5);
    expect(evalFormula('MAX(A1:A3)', ctx)).toBe(10);
    expect(evalFormula('COUNT(A1:A3)', ctx)).toBe(3);
    // A range past the table ends with it.
    expect(evalFormula('SUM(A1:ZZZZZ9999999)', ctx)).toBe(evalFormula('SUM(A1:A3)', ctx));
  });

  it('stops a direction at the first cell holding no number', () => {
    const gap = { ...ctx, self: { row: 3, col: 0 }, valueAt: (r: { row: number; col: number }) => (r.row === 1 ? null : grid[r.row]?.[r.col] ?? null) };
    expect(evalFormula('SUM(ABOVE)', gap)).toBe(7);
    // A range spans the gap; only a directional walk stops at it.
    expect(evalFormula('SUM(A1:A3)', gap)).toBe(17);
  });

  it('does arithmetic, with the usual precedence', () => {
    expect(evalFormula('A1*2', ctx)).toBe(20);
    expect(evalFormula('A1+A2*2', ctx)).toBe(15);
    expect(evalFormula('(A1+A2)*2', ctx)).toBe(25);
    expect(evalFormula('=SUM(A1:A3)/3', ctx)).toBe(6.5);
  });

  it('reports a formula it cannot read', () => {
    for (const bad of ['', 'SUM(', 'A1+', 'NOPE(A1)', 'A1/0', '#$%']) {
      expect(evalFormula(bad, ctx), bad).toBeNull();
    }
  });
});

describe('translating to and from LibreOffice', () => {
  const ctx = {
    rows: 4, cols: 1, self: { row: 3, col: 0 },
    valueAt: ({ row }: { row: number; col: number }) => (row < 3 ? 1 : null),
  };

  it('resolves a direction, which LibreOffice has no word for', () => {
    expect(toWriterFormula('SUM(ABOVE)', ctx)).toBe('sum <A1:A3>');
    expect(toWriterFormula('AVERAGE(A1:A3)', ctx)).toBe('mean <A1:A3>');
    expect(toWriterFormula('A1*2', ctx)).toBe('<A1>*2');
    expect(toWriterFormula('SUM(A1,A2)', ctx)).toBe('sum <A1>|<A2>');
    expect(toWriterFormula('SUM((A1+A2)*2)', ctx)).toBe('sum ((<A1>+<A2>)*2)');
  });

  // A points table is printed with its cells still blank, and filled in later.
  it.each([
    ['blank', ['', '', ''], 0],
    ['partly filled', ['', '', '4'], 4],
    ['a text beside it', ['', '4', 'n/a'], 0],
    ['nothing beside it', [], 0],
  ])('names cells for a direction that finds no number: %s', (_, texts, sum) => {
    const ctxOf = (cells: string[]) => ({
      rows: 1, cols: cells.length + 1, self: { row: 0, col: cells.length },
      valueAt: ({ col }: { col: number }) => { if (col === cells.length) throw new Error('itself'); return parseCellNumber(cells[col], EN); },
      emptyAt: ({ col }: { col: number }) => cells[col] === '',
    });
    for (const f of ['SUM(LEFT)', 'MAX(LEFT)']) {
      const back = fromWriterFormula(toWriterFormula(f, ctxOf(texts)));
      expect(evalFormula(back, ctxOf(texts)), back).toBe(sum);
      const filled = ctxOf(texts.map((t) => t || '2'));
      if (f === 'SUM(LEFT)' || !sum) expect(evalFormula(back, filled), back).toBe(evalFormula(f, filled));
    }
    // A blank cell is 0 in LibreOffice's least and greatest value.
    if (sum) expect(toWriterFormula('MIN(LEFT)', ctxOf(texts))).toBe('min <C1>');
  });

  it('reads back what either word processor wrote', () => {
    expect(fromWriterFormula('ooow:sum <A1:A3>')).toBe('SUM(A1:A3)');
    expect(fromWriterFormula('ooow:mean <A1:A3>')).toBe('AVERAGE(A1:A3)');
    expect(fromWriterFormula('ooow:<A1>*2')).toBe('A1*2');
    // Word's own field, and the one LibreOffice's DOCX export writes.
    expect(fromWordFormula(' =SUM(ABOVE) ', wordSigns('en'))).toBe('SUM(ABOVE)');
    expect(fromWordFormula(' =sum (A1:A3)', wordSigns('en'))).toBe('SUM(A1:A3)');
  });

  // [written by LibreOffice, language, stored], the results as it calculates them.
  it.each([
    ['<A1>*0,19', 'de-DE', 'A1*0.19'], ['1.250,5+<A1>', 'de-AT', '1250.5+A1'], ["1'250.5+<A1>", 'de-CH', '1250.5+A1'], ['1,250.5+<A1>', 'en-US', '1250.5+A1'],
    ['(<A1>*0,19) round 2', 'fr-FR', 'ROUND(A1*0.19,2)'], ['<A1>+<A2>/3 round 1', 'en-US', 'A1+ROUND(A2/3,1)'], ['(sum <A1:A2>) round (-1)', 'de-DE', 'ROUND(SUM(A1:A2),-1)'],
    ['(mean <A1:A3>)+1', 'de-DE', 'AVERAGE(A1:A3)+1'], ['int <A1>*2', 'de-DE', 'INT(A1)*2'], ['sum <A1>|<A2>*0,5', 'de-DE', 'SUM(A1,A2*0.5)'],
    ['<A1>*0.19', 'de-DE', 'A1*0.19'], ['round <A1>*0.5|1', 'de-DE', 'ROUND(A1*0.5,1)'], ['0.5*<A1>', 'fr-CH', '0.5*A1'],
    // What only LibreOffice calculates keeps its spelling, there and back.
    ['sqrt <A1>*0,5', 'de-DE', 'sqrt <A1>*0.5'], ['<Table1.A1>*0,5', 'de-DE', '<Table1.A1>*0.5'], ['<A1> pow 2', 'en-US', '<A1> pow 2'],
  ])('reads %s of %s', (written, lang, stored) => {
    const signs = writerSigns(lang);
    expect(fromWriterFormula(`ooow:${written}`, signs)).toBe(stored);
    expect(fromWriterFormula(toWriterFormula(stored, ctx, signs), signs)).toBe(stored);
  });

  it.each([
    ['A1*0,19', 'de-DE', [], 'A1*0.19'], ['ROUND(A1*0,19;2)', 'de-DE', [], 'ROUND(A1*0.19,2)'], ['SUM(1.250,5;A1)', 'de-DE', [], 'SUM(1250.5,A1)'],
    ['ROUND(A1*0.19;2)', 'de-CH', [], 'ROUND(A1*0.19,2)'], ['ROUND((A1+A2),2)', 'de-DE', [], 'ROUND((A1+A2),2)'],
    // The signs of the file come before those of its language.
    ['ROUND(5.5,2)', 'de-DE', ['decimalSymbol=.', 'listSeparator=,'], 'ROUND(5.5,2)'], ['ROUND(5,5;2)', 'en-US', ['decimalSymbol=,', 'listSeparator=;'], 'ROUND(5.5,2)'],
    ['IF(A1<3;0,5;Total)', 'de-DE', [], 'IF(A1<3,0.5,Total)'], ['SUM(Table2 A1:A3)', 'en-US', [], 'SUM(Table2 A1:A3)'],
  ])('reads %s of a DOCX in %s, %j', (written, lang, settings, stored) => {
    expect(fromWordFormula(` =${written} `, wordSigns(lang, settings))).toBe(stored);
  });

  it('keeps a formula in error one', () => {
    for (const bad of ['SUM(', 'SUM(A1:A3', '(A1+A2', 'A1+A2)']) {
      expect(evalFormula(fromWriterFormula(`ooow:${toWriterFormula(bad, ctx)}`), ctx), bad).toBeNull();
    }
  });

  it('names a cell the way a formula refers to it', () => {
    expect(colName(0)).toBe('A');
    expect(colName(26)).toBe('AA');
    expect(parseRef('B3')).toEqual({ row: 2, col: 1 });
    expect(parseRef('nope')).toBeNull();
  });
});

describe('evaluateTable', () => {
  const ERR = '!';

  it('fills every formula cell from the cells it reads', () => {
    const t = table(...column('10', '2.5', '7'), [cell('', 'SUM(ABOVE)')]);
    expect([...evaluateTable(t, EN, ERR).values()]).toEqual(['19.5']);
  });

  it('resolves a formula that reads another formula', () => {
    const t = table([cell('4')], [cell('', 'SUM(ABOVE)')], [cell('', 'A2*3')]);
    expect([...evaluateTable(t, EN, ERR).values()]).toEqual(['4', '12']);
  });

  // One column: a formula starts with `=`; the results in the order of the rows.
  it.each([
    ['a reference', ['1', '=SUM(', '=A1+A2', '=A3*2', '=A1*2'], [ERR, ERR, ERR, '2']],
    ['a direction', ['1', '=A1/0', '3', '=SUM(ABOVE)'], [ERR, ERR]],
    ['a direction a text ends before the error', ['=SUM(', 'x', '3', '=SUM(ABOVE)'], [ERR, '3']],
    ['a range', ['1', '=NOPE(A1)', '=COUNT(A1:A2)', '=MAX(A1,A2)'], [ERR, ERR, ERR]],
    ['a formula above the one it reads', ['=A2+1', '=A3', '=MOD(5,0)'], [ERR, ERR, ERR]],
    ['a result no number holds', ['=ROUND(1,400)', '=A1'], [ERR, ERR]],
    ['a cycle and what reads it', ['=A2', '=A1', '=A1+1', '=SUM(1,2)'], [ERR, ERR, ERR, '3']],
    ['a range holding its own cell', ['1', '=SUM(A1:A2)'], [ERR]],
  ])('passes an error on: %s', (_, texts, want) => {
    const t = table(...texts.map((s) => [s[0] === '=' ? cell('', s.slice(1)) : cell(s)]));
    const results = evaluateTable(t, EN, ERR);
    expect([...results.keys()].sort((a, b) => a - b).map((k) => results.get(k))).toEqual(want);
  });

  it('a direction from a merged cell starts beside it', () => {
    const wide = (formula: string): N => ({ ...cell('', formula), attrs: { ...cell('').attrs, colspan: 2, formula } });
    const t = table([wide('SUM(RIGHT)'), cell('4')], [cell('1'), cell('', 'B1'), cell('')]);
    expect([...evaluateTable(t, EN, ERR).values()]).toEqual(['4', '4']);
  });

  it('counts a merged cell once', () => {
    const merged = { ...cell('5'), attrs: { ...cell('5').attrs, rowspan: 2 } };
    const t = table([merged, cell('1')], [cell('1')], [cell('', 'SUM(ABOVE)'), cell('', 'SUM(A1:B2)')]);
    expect([...evaluateTable(t, EN, ERR).values()]).toEqual(['5', '7']);
  });

  it('reports a formula it cannot read', () => {
    const t = table([cell('', 'SUM(')]);
    expect([...evaluateTable(t, EN, ERR).values()]).toEqual([ERR]);
  });
});

describe('sortedRows', () => {
  const coll = sortCollators('en');
  const texts = (rows: N[]): string[] => rows.map((r) => r.textContent);
  const by = (column: number, descending = false, type: SortType = 'auto'): N =>
    ({ keys: [{ column, descending, type }], headerRow: false });

  it('orders a column of numbers numerically, not as text', () => {
    const t = table(...column('10', '2', '7'));
    expect(texts(sortedRows(t, by(0), EN, coll, 'en'))).toEqual(['2', '7', '10']);
    expect(texts(sortedRows(t, by(0, true), EN, coll, 'en'))).toEqual(['10', '7', '2']);
    // Alphanumerically the same column reads as text, so "10" comes before "2".
    expect(texts(sortedRows(t, by(0, false, 'text'), EN, coll, 'en'))).toEqual(['10', '2', '7']);
  });

  it('orders text by the document\'s collation', () => {
    const t = table(...column('Zebra', 'ähnlich', 'Apfel'));
    expect(texts(sortedRows(t, by(0), EN, coll, 'en'))).toEqual(['ähnlich', 'Apfel', 'Zebra']);
  });

  it('keeps a header row where it is', () => {
    const t = table(...column('Name', 'Zebra', 'Apfel'));
    const opts = { keys: [{ column: 0, descending: false, type: 'auto' }], headerRow: true };
    expect(texts(sortedRows(t, opts as N, EN, coll, 'en'))).toEqual(['Name', 'Apfel', 'Zebra']);
  });

  it('sorts on the column it is given', () => {
    const t = table(
      [cell('b'), cell('2')],
      [cell('a'), cell('1')],
    );
    const bySecond = sortedRows(t, by(1), EN, coll, 'en');
    expect(texts(bySecond)).toEqual(['a1', 'b2']);
  });

  it('decides a tie on the second key, and that one on the third', () => {
    const t = table(
      [cell('b'), cell('1'), cell('y')],
      [cell('a'), cell('2'), cell('x')],
      [cell('a'), cell('1'), cell('z')],
      [cell('a'), cell('1'), cell('x')],
    );
    const keys = [0, 1, 2].map((column) => ({ column, descending: false, type: 'auto' as SortType }));
    expect(texts(sortedRows(t, { keys, headerRow: false }, EN, coll, 'en'))).toEqual(['a1x', 'a1z', 'a2x', 'b1y']);
  });

  it('sorts numerically past the cells that are no number', () => {
    const t = table(...column('7', 'n/a', '10', '2'));
    expect(texts(sortedRows(t, by(0, false, 'number'), EN, coll, 'en'))).toEqual(['2', '7', '10', 'n/a']);
    // Descending reverses the numbers, not the cells that have none.
    expect(texts(sortedRows(t, by(0, true, 'number'), EN, coll, 'en'))).toEqual(['10', '7', '2', 'n/a']);
  });

  it('refuses a table whose cells span rows', () => {
    const spanned = table(
      [{ ...cell('a'), attrs: { colspan: 1, rowspan: 2, colwidth: null, formula: null } }, cell('b')],
      [cell('c')],
    );
    expect(canSortTable(spanned)).toBe(false);
    expect(canSortTable(table(...column('a', 'b')))).toBe(true);
    // A single row has nothing to reorder.
    expect(canSortTable(table(...column('a')))).toBe(false);
  });
});
