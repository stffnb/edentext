// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Mail merge: a data source read from CSV, XLSX or ODS, and the merged document built from it.
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { IMPORT_LIMITS } from '../../src/lib/import/importLimits';
import { mergeDocument, readMergeSource } from '../../src/lib/utils/mailMerge';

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
