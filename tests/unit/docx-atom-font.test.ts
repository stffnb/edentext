// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Fields and other inline atoms take their block's font into a .docx as its text does; a
// mark of their own wins, and a second save adds nothing.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { builtinTableStyles } from '../../src/lib/styles/tableStyles';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { docxOf } from '../docxFixture';
import { validateDocx } from '../schemaValidate';

const BUILT_IN = Object.values(builtinTableStyles()).find((st: any) => JSON.stringify(st).includes('"bold":true') && !/\s/.test(st.name))?.name ?? '';
const M = { top: 2, bottom: 2, left: 2, right: 2 };
const T = (text: string) => ({ type: 'text', text });
const ATOMS: any[] = [
  { type: 'pageNumber' }, { type: 'pageCount', attrs: { format: 'i' } }, { type: 'chapterField', attrs: { level: 1, text: 'C' } },
  { type: 'dateTimeField', attrs: { kind: 'date', format: 'dd.MM.yyyy', value: '2026-01-02' } },
  { type: 'sequenceField', attrs: { name: 'Figure', number: 1 } }, { type: 'placeholderField', attrs: { text: 'ph' } },
  { type: 'mergeField', attrs: { name: 'Name' } }, { type: 'docInfoField', attrs: { kind: 'title', text: 'x' } },
  { type: 'contentControl', attrs: { kind: 'checkbox', checked: false } }, { type: 'crossRef', attrs: { name: 'a', kind: 'bookmark', text: 'see' } },
  { type: 'bibliographyEntry', attrs: { identifier: 'q', text: '[q]' } }, { type: 'hardBreak' }, { type: 'ruby', attrs: { base: 'B', text: 'r' } },
];
const PLACES: Record<string, (p: any) => any> = {
  body: (p) => p,
  list: (p) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [p] }] }),
  cell: (p) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p] }] }] }),
  box: (p) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 280, height: 96 }, content: [p] }] }),
  header: (p) => p,
};
const paragraphOf = (n: any): any => (n.content?.[0]?.text?.startsWith('t0') ? n : (n.content ?? []).map(paragraphOf).find(Boolean));

describe('an inline atom in a DOCX', () => {
  it.each(Object.keys(PLACES).flatMap((p) => [[p, null], [p, '9pt']] as const))('in the %s, own size %s', async (place, own) => {
    const marks = own ? { marks: [{ type: 'textStyle', attrs: { fontSize: own } }] } : {};
    const p = { type: 'paragraph', attrs: { fontSize: '21pt', fontFamily: 'Arial' }, content: ATOMS.flatMap((a, i) => [T(`t${i}`), { ...a, ...marks }]) };
    const save = async (doc: any, styles: any) => {
      const header = place === 'header';
      const bytes = await buildDocx(header ? { type: 'doc', content: [{ type: 'paragraph', content: [T('tail')] }] } : doc, M, 'portrait',
        header ? { ...EMPTY_HF_SET, pageCount: 1, header: doc } as any : undefined, null, 'A4', styles);
      expect(validateDocx(unzipSync(bytes))).toEqual([]);
      const r: any = importDocx(bytes);
      // An automatic date is of the moment it is read.
      const part = JSON.parse(JSON.stringify(header ? r.header : r.content, (k, v) => (k === 'value' ? undefined : v)));
      return { part, styles: r.styles };
    };
    const once = await save({ type: 'doc', content: [PLACES[place](p)] }, importDocx(docxOf('<w:p/>')).styles);
    const read = paragraphOf(once.part);
    const atoms = read.content.filter((n: any) => n.type !== 'text' || !/^t\d/.test(n.text));
    expect(atoms.length).toBe(ATOMS.length);
    for (const a of atoms) {
      const ts = a.marks?.find((m: any) => m.type === 'textStyle')?.attrs ?? {};
      expect([a.type, ts.fontSize ?? read.attrs.fontSize, ts.fontFamily ?? read.attrs.fontFamily]).toEqual([a.type, own ?? '21pt', 'Arial']);
    }
    expect((await save(once.part, once.styles)).part).toEqual(once.part);
  });

  it('sizes a note reference and a formula, and keeps a formula cell bold', async () => {
    const at = { fontSize: '21pt' };
    const bytes = await buildDocx({ type: 'doc', content: [
      { type: 'paragraph', attrs: at, content: [T('a'), { type: 'noteRef', attrs: { id: 'n', kind: 'footnote' } }, { type: 'formula', attrs: { latex: '\\frac{a}{b}' } }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { formula: 'SUM(ABOVE)' },
        content: [{ type: 'paragraph', attrs: at, content: [{ ...T('7'), marks: [{ type: 'bold' }] }] }] }] }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n', kind: 'footnote' }, content: [T('note')] }] },
    ] } as any, M, 'portrait', undefined, null, 'A4', importDocx(docxOf('<w:p/>')).styles);
    const files = unzipSync(bytes), xml = strFromU8(files['word/document.xml']);
    expect(validateDocx(files)).toEqual([]);
    const runs = xml.match(/<(w|m):r>(?:(?!<\/\1:r>).)*<\/\1:r>/g)!;
    for (const what of ['w:footnoteReference', '>a</m:t>', '>b</m:t>', '>7</w:t>']) {
      expect(runs.find((r) => r.includes(what)), what).toContain('<w:sz w:val="42"/>');
    }
    expect(runs.find((r) => r.includes('>7</w:t>'))).toContain('<w:b/>');
  });

  // The first row of the file's own table style and of a built-in one, against plain rows.
  it.each(['Look', BUILT_IN].flatMap((table) => [
    ['nothing', ''], ['a colour of its own', '<w:color w:val="00B050"/>'], ['a sized character style', '<w:rStyle w:val="Big"/>'],
    ['a coloured character style', '<w:rStyle w:val="Hue"/>'], ['bold off', '<w:b w:val="0"/>'],
  ].map((c) => [table, ...c])))('looks as its text does in table style %s, with %s', async (table, _name, own) => {
    const style = (type: string, id: string, inner: string) => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${id}"/>${inner}</w:style>`;
    const styles = style('character', 'Big', '<w:rPr><w:sz w:val="56"/></w:rPr>') + style('character', 'Hue', '<w:rPr><w:i/><w:color w:val="0070C0"/></w:rPr>')
      + style('table', table, '<w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="C00000"/></w:rPr></w:tblStylePr>');
    const run = (inner: string) => `<w:r><w:rPr>${own}</w:rPr>${inner}</w:r>`;
    const p = `<w:p>${run('<w:t>text</w:t>')}${run('<w:fldChar w:fldCharType="begin"/>')}${run('<w:instrText xml:space="preserve"> PAGE </w:instrText>')}`
      + `${run('<w:fldChar w:fldCharType="separate"/>')}${run('<w:t>1</w:t>')}${run('<w:fldChar w:fldCharType="end"/>')}${run('<w:t>tail</w:t>')}</w:p>`;
    const row = `<w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${p}</w:tc></w:tr>`;
    const given = importDocx(docxOf(`<w:tbl><w:tblPr><w:tblStyle w:val="${table}"/><w:tblLook w:val="0020" w:firstRow="1"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>${row}${row}</w:tbl>${p}`, { styles })) as any;
    const save = (r: any) => buildDocx(r.content, M, 'portrait', undefined, null, 'A4', { ...r.styles, table: { ...builtinTableStyles(), ...r.styles.table } });
    const bytes = await save(given), files = unzipSync(bytes);
    expect(validateDocx(files)).toEqual([]);
    // Each paragraph's runs, the field's own among them, state one formatting.
    const looks = strFromU8(files['word/document.xml']).match(/<w:p>(?:(?!<\/w:p>).)*<\/w:p>/gs)!.filter((x) => x.includes('text</w:t>'))
      .map((x) => [...new Set((x.match(/<w:r>(?:(?!<\/w:r>).)*<\/w:r>/gs) ?? []).map((r) => /<w:rPr>(.*?)<\/w:rPr>/s.exec(r)?.[1] ?? ''))]);
    expect(looks.map((l) => l.length)).toEqual([1, 1, 1]);
    const back = importDocx(bytes) as any;
    const paragraphs = (n: any): any[] => (n.type === 'paragraph' ? [n] : (n.content ?? []).flatMap(paragraphs));
    const marks = (r: any) => paragraphs(r.content).map((b) => b.content.map((n: any) => n.marks ?? []));
    for (const [first, ...rest] of marks(back)) for (const m of rest) expect(m).toEqual(first);
    // A built-in style draws its header's bold itself, which is then no mark of the text.
    const drawn = (all: any[]) => (table === 'Look' ? all : all.slice(1));
    expect(drawn(marks(back))).toEqual(drawn(marks(given)));
  });
});
