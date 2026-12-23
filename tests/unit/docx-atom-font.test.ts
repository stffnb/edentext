// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Fields and other inline atoms take their block's font into a .docx as its text does; a
// mark of their own wins, and a second save adds nothing.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { EMPTY_HF_SET } from '../../src/lib/storage/headerFooter';
import { docxOf } from '../docxFixture';
import { validateDocx } from '../schemaValidate';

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
});
