// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Mail merge: a data source read from CSV, XLSX or ODS, and the merged document built from it.
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { Editor, getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { IMPORT_LIMITS } from '../../src/lib/import/importLimits';
import { mergeDocument, readMergeSource } from '../../src/lib/utils/mailMerge';
import { LABEL_SHEETS, labelDocument, labelsTooFull } from '../../src/lib/utils/labels';
import { importDocx } from '../../src/lib/import/docx';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { goToRecord, setMergePreview, setMergeSource } from '../../src/lib/storage/mailMerge.svelte';
import { conditionalResult, setVariables, variableMap } from '../../src/lib/editor/extensions/userFields';
import { buildBodyHtml } from '../../src/lib/export/pdf';

const WANT = { fields: ['Name', 'City'], records: [{ Name: 'Ada', City: 'London, UK' }, { Name: 'Zoë "Z"', City: 'Köln\nEast' }] };

const xlsx = zipSync({
  'xl/workbook.xml': strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="People" sheetId="1" r:id="rId1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/people.xml"/></Relationships>'),
  'xl/sharedStrings.xml': strToU8('<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Name</t></si><si><t>City</t></si><si><r><t>Zoë </t></r><r><t>"Z"</t></r></si></sst>'),
  'xl/worksheets/people.xml': strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
    + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
    + '<row r="2"><c r="A2" t="inlineStr"><is><t>Ada</t></is></c><c r="B2" t="str"><v>London, UK</v></c></row>'
    + '<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" t="inlineStr"><is><t>Köln\nEast</t></is></c></row>'
    + '</sheetData></worksheet>'),
});

const cell = (s: string) => `<table:table-cell office:value-type="string">${s.split('\n').map((l) => `<text:p>${l}</text:p>`).join('')}</table:table-cell>`;
const ods = zipSync({
  mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
  'content.xml': strToU8('<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:spreadsheet><table:table table:name="People">'
    + `<table:table-row>${cell('Name')}${cell('City')}<table:table-cell table:number-columns-repeated="1000"/></table:table-row>`
    + `<table:table-row>${cell('Ada')}${cell('London, UK')}</table:table-row>`
    + `<table:table-row>${cell('Zoë "Z"')}${cell('Köln\nEast')}</table:table-row>`
    + '<table:table-row table:number-rows-repeated="1048570"><table:table-cell table:number-columns-repeated="1024"/></table:table-row>'
    + '</table:table></office:spreadsheet></office:body></office:document-content>'),
});

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const utf16 = (s: string) => new Uint8Array([0xff, 0xfe, ...Array.from(s).flatMap((c) => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8])]);

describe('a mail-merge data source', () => {
  it.each([
    ['comma CSV, UTF-8', 'people.csv', strToU8('Name,City\r\nAda,"London, UK"\r\n"Zoë ""Z""","Köln\nEast"\r\n\r\n')],
    ['semicolon CSV, Windows-1252', 'people.csv', latin1('Name;City\nAda;London, UK\n"Zoë ""Z""";"Köln\nEast"\n')],
    ['tab text, UTF-16', 'people.txt', utf16('Name\tCity\nAda\tLondon, UK\n"Zoë ""Z"""\t"Köln\nEast"')],
    ['XLSX', 'people.xlsx', xlsx],
    ['ODS', 'people.ods', ods],
  ])('reads %s with its first row as the column names', (_kind, name, bytes) => {
    const source = readMergeSource(name, bytes);
    expect(source).toEqual({ name: 'people', ...WANT });
  });

  it('refuses a spreadsheet beyond the import limits, or one declaring entities', () => {
    const padded = (part: string) => zipSync({ [part]: strToU8(`<x>${' '.repeat(IMPORT_LIMITS.xmlPartBytes)}</x>`) });
    expect(() => readMergeSource('x.xlsx', padded('xl/worksheets/sheet1.xml'))).toThrow(/exceeds supported limits/);
    expect(() => readMergeSource('x.ods', padded('content.xml'))).toThrow(/exceeds supported limits/);
    expect(() => readMergeSource('x.ods', zipSync({ 'content.xml': strToU8('<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>') }))).toThrow(/unsafe XML/);
  });

  it('names blank and repeated columns and fills short rows', () => {
    expect(readMergeSource('x.csv', strToU8('A,,A\n1\n'))).toEqual({ name: 'x', fields: ['A', 'Column 2', 'A 3'], records: [{ A: '1', 'Column 2': '', 'A 3': '' }] });
  });
});

describe('merging to a new document', () => {
  const schema = getSchema(extensions);
  const mf = (name: string) => ({ type: 'mergeField', attrs: { name }, marks: [{ type: 'bold' }] });
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Dear ' }, mf('name'), { type: 'noteRef', attrs: { id: 'n1', kind: 'footnote' } }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'In ', marks: [{ type: 'bookmark', attrs: { name: 'here' } }] }, mf('City'), mf('Missing')] },
      { type: 'paragraph', content: [{ type: 'crossRef', attrs: { name: 'here', format: 'page', text: '1' } },
        { type: 'text', text: 'go', marks: [{ type: 'link', attrs: { href: '#here' } }, { type: 'insertion', attrs: { id: 'r1', author: 'A', date: '2026-01-01T00:00:00' } }] }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'footnote' }, content: [{ type: 'text', text: 'Note for ' }, mf('Name')] }] },
    ],
  };

  it('repeats the document per record from a new page, fields as their values', () => {
    const merged = mergeDocument(doc, { name: 'p', ...WANT });
    const node = schema.nodeFromJSON(merged);
    node.check();
    const paras = merged.content!.filter((b) => b.type === 'paragraph' && !b.content?.some((c) => c.type === 'crossRef'));
    expect(paras.map((p) => (p.content ?? []).map((c) => (c.type === 'hardBreak' ? '\n' : c.text ?? '')).join(''))).toEqual(['Dear Ada', 'In London, UK', 'Dear Zoë "Z"', 'In Köln\nEast']);
    expect(paras.map((p) => p.attrs?.breakBefore ?? null)).toEqual([null, null, 'page', null]);
    expect(paras[0].content![1].marks).toEqual([{ type: 'bold' }]);
    // Each copy's note and bookmark are its own.
    const notes = merged.content!.find((b) => b.type === 'noteSection')!.content!;
    expect(notes.map((n) => [n.attrs?.id, n.content!.map((c) => c.text).join('')])).toEqual([['n1', 'Note for Ada'], ['n1_2', 'Note for Zoë "Z"']]);
    const names = new Set<string>();
    node.descendants((n) => { for (const m of n.marks) if (m.type.name === 'bookmark') names.add(m.attrs.name); });
    expect([...names]).toEqual(['here', 'here_2']);
    // and so are the references to it and its recorded changes
    const refs: string[] = [];
    node.descendants((n) => {
      if (n.type.name === 'crossRef') refs.push(n.attrs.name);
      for (const m of n.marks) if (m.type.name === 'link') refs.push(m.attrs.href); else if (m.type.name === 'insertion') refs.push(m.attrs.id);
    });
    expect(refs).toEqual(['here', '#here', 'r1', 'here_2', '#here_2', 'r1_2']);
  });
});

type N = any;
const field = (name: string) => ({ type: 'mergeField', attrs: { name } });
const text = (t: string) => ({ type: 'text', text: t });
const br = { type: 'hardBreak' };
const p = (...content: N[]) => ({ type: 'paragraph', content });
const li = (...content: N[]) => ({ type: 'listItem', content });
// Every textblock of a document as text, a line break as "/".
const blocks = (n: N, vars = new Map<string, string>()): string[] => (n.type === 'paragraph' ? [(n.content ?? []).map((c: N) => (c.type === 'hardBreak' ? '/' : c.type === 'conditionalText' ? conditionalResult(c.attrs, vars) : c.text ?? '')).join('')] : (n.content ?? []).flatMap((c: N) => blocks(c, vars)));
// The same as the page shows it: hidden blocks and lines left out.
const shown = (root: Element): string[] => [...root.querySelectorAll('p')].filter((el) => !el.closest('.pm-merge-gone, .pm-hidden-block')).map((el) => {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('.pm-merge-gone, .ProseMirror-trailingBreak, .ProseMirror-separator').forEach((x) => x.remove());
  // An empty paragraph prints with a break holding its line.
  if (!copy.textContent && copy.querySelectorAll('br').length === 1) return '';
  copy.querySelectorAll('br').forEach((x) => x.replaceWith('/'));
  return copy.textContent ?? '';
});

// Each record in the merged document, the preview and the preview's print, which must agree.
function everyWay(content: N[], source: { name: string; fields: string[]; records: Record<string, string>[] }, variables: { name: string; value: string }[] = []) {
  const doc = { type: 'doc', content };
  const merged = source.records.map((_, i) => mergeDocument(doc, { ...source, records: [source.records[i]] }, variables));
  for (const m of merged) getSchema(extensions).nodeFromJSON(m).check();
  const element = document.body.appendChild(document.createElement('div'));
  const editor = new Editor({ element, extensions, content: doc });
  setVariables(variables, editor);
  setMergeSource(source, editor);
  setMergePreview(true, editor);
  const preview = source.records.map((_, i) => { goToRecord(i, editor); return shown(editor.view.dom); });
  const printed = source.records.map((_, i) => {
    goToRecord(i, editor);
    const host = document.createElement('div');
    host.innerHTML = buildBodyHtml(editor.getJSON() as N);
    return shown(host);
  });
  setMergeSource(null, editor);
  setVariables([], editor);
  editor.destroy();
  element.remove();
  expect(preview).toEqual(merged.map((m) => blocks(m, variableMap(variables))));
  expect(printed).toEqual(preview);
  return preview;
}

describe('a condition over the record', () => {
  const source = { name: 's', fields: ['Anrede', 'First Name', 'Betrag'], records: [
    { Anrede: 'Herr', 'First Name': 'Max', Betrag: '100' }, { Anrede: 'Frau', 'First Name': 'Ida', Betrag: '20' }] };
  const cond = (condition: string) => ({ type: 'conditionalText', attrs: { condition, then: 'ja', else: 'nein' } });

  it.each([
    ['Anrede == "Herr"', ['ja', 'nein']], ['«First Name» == "Ida"', ['nein', 'ja']], ['[first name] == "Ida"', ['nein', 'ja']],
    ['Betrag > 50 and anrede != "Frau"', ['ja', 'nein']], ['Anrede == ort', ['nein', 'ja']],
  ])('%s chooses its text per record', (condition, want) => {
    expect(everyWay([p(cond(condition))], source, [{ name: 'ort', value: 'Frau' }])).toEqual(want.map((w) => [w]));
  });

  it.each<[string, string, string, string[]]>([
    ['Anrede == "Herr"', 'Herr «first name»', 'Hallo «First Name»', ['Herr Max', 'Hallo Ida']],
    ['ort == "Bonn"', '', '«Betrag» «Betrag» «Fremd»', ['100 100 «Fremd»', '20 20 «Fremd»']],
  ])('%s: its text names columns', (condition, then, otherwise, want) => {
    const attrs = { condition, then, else: otherwise, columns: ['First Name', 'Betrag'] };
    expect(everyWay([p({ type: 'conditionalText', attrs })], source)).toEqual(want.map((w) => [w]));
  });

  it('a document variable of the same name goes first, unless it is empty', () => {
    expect(everyWay([p(cond('Anrede == "Herr"')), p(cond('«Anrede» == "Herr"'))], source, [{ name: 'Anrede', value: 'Herr' }])).toEqual([['ja', 'ja'], ['ja', 'nein']]);
    expect(everyWay([p(cond('Anrede == "Herr"'))], source, [{ name: 'Anrede', value: '' }])).toEqual([['ja'], ['nein']]);
  });

  it('hides a paragraph per record', () => {
    const hide = { type: 'hiddenParagraph', attrs: { condition: 'Anrede == "Herr"' } };
    expect(everyWay([p(hide, text('nur Damen')), p(text('Ende'))], source)).toEqual([['Ende'], ['nur Damen', 'Ende']]);
  });
});

describe('a line of empty merge fields', () => {
  const source = { name: 's', fields: ['Firma', 'Zusatz', 'Ort'], records: [{ Firma: 'ACME', Zusatz: 'Lager', Ort: 'Köln' }, { Firma: '', Zusatz: ' ', Ort: 'Bonn' }] };
  const cell = (...content: N[]) => ({ type: 'tableCell', content });
  const cond = (condition: string, then = 'ja') => ({ type: 'conditionalText', attrs: { condition, then, else: '' } });
  it.each<[string, N[], string[]]>([
    ['its paragraph', [p(field('Firma')), p(field('Ort')), p(text('C'))], ['Bonn', 'C']],
    ['two fields and the space between', [p(field('Firma'), text(' '), field('Zusatz')), p(field('Ort'))], ['Bonn']],
    ['a line in the middle', [p(text('An'), br, field('Firma'), br, field('Ort'))], ['An/Bonn']],
    ['the first and the last line', [p(field('Firma'), text(' '), br, field('Ort'), br, field('Zusatz'))], ['Bonn']],
    ['a condition with no outcome', [p(cond('Firma == "ACME"')), p(cond('«Ort» == "Bonn"')), p(text('A'), br, cond('Ort == "Rom"'), field('Firma'))], ['ja', 'A']],
    ['not a condition over variables alone', [p(cond('stadt == "Rom"')), p(cond('Ort == stadt'))], ['']],
    ['every line', [p(field('Firma'), br, field('Zusatz')), p(field('Ort'))], ['Bonn']],
    ['not one with text', [p(text('Firma: '), field('Firma')), p(field('Ort'), field('Firma'))], ['Firma: ', 'Bonn']],
    ['not a blank line beside it', [p(text('A'), br, br, field('Firma'))], ['A/']],
    ['a list item', [{ type: 'bulletList', content: [li(p(field('Firma'))), li(p(field('Ort')))] }], ['Bonn']],
    ['a whole list', [{ type: 'bulletList', content: [li(p(field('Firma')))] }, p(field('Ort'))], ['Bonn']],
    ['not the only paragraph of a cell', [{ type: 'table', content: [{ type: 'tableRow', content: [cell(p(field('Firma'))), cell(p(field('Firma')), p(field('Ort')))] }] }, p(text('C'))], ['', 'Bonn', 'C']],
  ])('goes with %s', (_what, content, want) => {
    expect(everyWay(content, source, [{ name: 'stadt', value: 'Ulm' }])[1]).toEqual(want);
  });

  it('keeps the page break its paragraph carries', () => {
    const merged = mergeDocument({ type: 'doc', content: [p(text('A')), { ...p(field('Firma')), attrs: { breakBefore: 'page' } }, p(text('B'))] }, { ...source, records: [source.records[1]] });
    expect(merged.content!.map((b) => b.attrs?.breakBefore ?? null)).toEqual([null, 'page', null]);
  });
});

describe('a sheet of labels', () => {
  const sheet = LABEL_SHEETS[3]; // 3 × 7 with a gap between the columns
  type Node = { type: string; text?: string; attrs?: Record<string, unknown>; content?: Node[] };
  const line = (n: Node): string => (n.type === 'hardBreak' ? '/' : n.text ?? (n.content ?? []).map(line).join(''));
  const rowsOf = (doc: Node) => doc.content!.find((b) => b.type === 'table')!.content!;
  // The labels row by row, without the cells of the gaps.
  const labelsOf = (doc: Node) => rowsOf(doc).flatMap((r) => r.content!.filter((_, i) => i % 2 === 0)).map((c) => c.content!.map(line).join('|'));
  const heights = (doc: Node) => rowsOf(doc).map((r) => Math.round(Number(r.attrs?.rowHeight)));

  it('repeats a typed address from the first free label on', () => {
    const labels = labelsOf(labelDocument(sheet, 'Ada Lovelace\nLondon\n', null, 5).content as Node);
    expect(labels).toEqual([...Array(4).fill(''), ...Array(17).fill('Ada Lovelace|London')]);
  });

  it('makes one label per record without its empty lines, the same read back from both formats', async () => {
    const source = { name: 's', fields: ['Name', 'Extra', 'City'], records: Array.from({ length: 25 }, (_, i) => ({ Name: `N${i}`, Extra: i % 2 ? 'c/o' : '', City: 'Köln' })) };
    const built = labelDocument(sheet, '«name»\n«Extra»\n«City»', source);
    const doc = built.content as Node, labels = labelsOf(doc);
    expect(labels.length).toBe(42);
    expect(labels.slice(0, 2)).toEqual(['N0|Köln', 'N1|c/o|Köln']);
    expect(labels.filter(Boolean).length).toBe(25);
    for (const back of [importDocx(await buildDocx(doc, built.margins, 'portrait', undefined, null, built.format)), importOdt(await buildOdt(doc, built.margins, 'portrait', undefined, null, built.format))]) {
      expect(labelsOf(back.content as Node)).toEqual(labels);
      expect(heights(back.content as Node)).toEqual(heights(doc));
      expect(rowsOf(back.content as Node).every((r) => r.attrs?.fixedHeight)).toBe(true);
    }
  });

  it('says when a text is too tall for its label', () => {
    expect(labelsTooFull(sheet, 'Ada Lovelace\nLondon')).toBe(false);
    expect(labelsTooFull(sheet, Array(20).fill('line').join('\n'))).toBe(true);
  });
});
