// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Content controls of a DOCX around blocks, cells and runs: kept with their data part across
// a save, followed by the data where the text changed. docx-coverage.test.ts holds the names.
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { orderedCompat } from '../../src/lib/storage/docxCompat';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';

const ID = '{11111111-2222-3333-4444-555555555555}';
const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const bind = (name: string) => `<w:dataBinding w:prefixMappings="xmlns:a='urn:a'" w:xpath="/a:root[1]/a:${name}[1]" w:storeItemID="${ID}"/>`;
const sdt = (id: number, pr: string, inner: string) =>
  `<w:sdt><w:sdtPr><w:alias w:val="c${id}"/><w:id w:val="${id}"/>${pr}</w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
const cell = (inner: string) => `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${inner}</w:tc>`;
const BODY = p('before')
  + sdt(1, '<w:lock w:val="sdtLocked"/><w:placeholder><w:docPart w:val="Hint"/></w:placeholder><w:group/>', p('one') + sdt(2, `${bind('name')}<w:text/>`, p('Ada')) + p('three'))
  + `<w:p><w:r><w:t xml:space="preserve">in </w:t></w:r>${sdt(3, '', '<w:r><w:rPr><w:b/></w:rPr><w:t>rich</w:t></w:r><w:r><w:t> text</w:t></w:r>')}${sdt(4, `${bind('town')}<w:text w:multiLine="1"/>`, '<w:r><w:t>Bonn</w:t></w:r>')}</w:p>`
  + `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${cell(p('x'))}${sdt(5, '<w:text/>', cell(p('y')))}</w:tr>${sdt(6, '', `<w:tr>${cell(p('q'))}${cell(p('r'))}</w:tr>`)}</w:tbl>${p('after')}`;

const FILE = (() => {
  const files = unzipSync(docxOf(BODY));
  const rels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  files['customXml/item1.xml'] = strToU8('<a:root xmlns:a="urn:a"><a:name>Ada</a:name><a:town>Bonn</a:town></a:root>');
  files['customXml/itemProps1.xml'] = strToU8(`<ds:datastoreItem ds:itemID="${ID}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs/></ds:datastoreItem>`);
  files['customXml/_rels/item1.xml.rels'] = strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rels}/customXmlProps" Target="itemProps1.xml"/></Relationships>`);
  files['word/glossary/document.xml'] = strToU8(`<w:glossaryDocument xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docParts><w:docPart><w:docPartPr><w:name w:val="Hint"/></w:docPartPr><w:docPartBody>${p('Type here')}</w:docPartBody></w:docPart></w:docParts></w:glossaryDocument>`);
  return zipSync(files);
})();

let editor: Editor | null = null;
afterEach(() => { editor?.destroy(); editor = null; });
const open = (file: Uint8Array) => {
  const read = importDocx(file);
  editor?.destroy();
  editor = new Editor({ element: document.createElement('div'), extensions, content: read.content as never });
  return { editor, compat: orderedCompat(read.docxCompat ?? []) };
};
async function save({ editor, compat }: ReturnType<typeof open>): Promise<Uint8Array> {
  const args: unknown[] = Array(buildDocx.length).fill(undefined);
  args[0] = editor.getJSON();
  return (buildDocx as (...a: unknown[]) => Promise<Uint8Array>)(...withCompat(args, compat));
}
const params = /\(([\s\S]*?)\)\s*(?::[^{]*)?\{/.exec(buildDocx.toString())![1];
const at = params.split(/,\s*(?![^{[(]*[}\])])/).findIndex((n) => n.trim().startsWith('docxCompat'));
const withCompat = (args: unknown[], compat: string[]) => { const a = [...args]; a[at] = compat; return a; };
const part = (file: Uint8Array, path: string) => strFromU8(unzipSync(file)[path] ?? new Uint8Array());
// Each control as its id and the text in it, in reading order.
function controls(file: Uint8Array): string[] {
  const doc = new DOMParser().parseFromString(part(file, 'word/document.xml'), 'application/xml');
  return Array.from(doc.getElementsByTagName('w:sdt'), (s) =>
    `${s.getElementsByTagName('w:id')[0]?.getAttribute('w:val')}:${s.parentElement!.localName}:${Array.from(s.getElementsByTagName('w:t'), (t) => t.textContent).join('|')}`);
}
const ALL = ['1:body:one|Ada|three', '2:sdtContent:Ada', '3:p:rich| text', '4:p:Bonn', '5:tr:y', '6:tbl:q|r'];
const typeAt = (e: Editor, text: string, add: string) => {
  let pos = -1;
  e.state.doc.descendants((n, i) => { if (n.isText && n.text === text) pos = i + n.nodeSize; });
  e.view.dispatch(e.state.tr.insertText(add, pos));
};

describe('DOCX content controls', () => {
  it('go back around the same content with their data and placeholder parts', async () => {
    const once = await save(open(FILE));
    expect(controls(once)).toEqual(ALL);
    const xml = part(once, 'word/document.xml');
    expect(xml).toContain('<w:lock w:val="sdtLocked"/>');
    expect(xml).toContain('<w:text w:multiLine="1"/>');
    expect(xml).not.toContain('eden');
    expect(xml.match(/<w:dataBinding /g)).toHaveLength(2);
    expect(part(once, 'customXml/item1.xml')).toBe(part(FILE, 'customXml/item1.xml'));
    expect(part(once, 'customXml/itemProps1.xml')).toContain(ID);
    expect(part(once, 'word/glossary/document.xml')).toContain('Type here');
    if (hasXmllint) expect(validateDocx(unzipSync(once))).toEqual([]);
    const twice = await save(open(once));
    for (const path of ['word/document.xml', 'customXml/item1.xml', 'word/glossary/document.xml']) expect(part(twice, path)).toBe(part(once, path));
  });

  it('take the data along with a changed text', async () => {
    const doc = open(FILE);
    typeAt(doc.editor, 'Ada', ' L');
    const out = await save(doc);
    expect(controls(out)[1]).toBe('2:sdtContent:Ada L');
    expect(part(out, 'customXml/item1.xml')).toContain('<a:name>Ada L</a:name><a:town>Bonn</a:town>');
    doc.editor.commands.undo();
    expect(part(await save(doc), 'customXml/item1.xml')).toBe(part(FILE, 'customXml/item1.xml'));
  });

  it('stay valid with all text when a control is split, joined, emptied of parts or copied', async () => {
    const edits: [string, (e: Editor) => void, string[]][] = [
      ['a plain control split', (e) => { typeAt(e, 'Ada', ''); let at = 0; e.state.doc.descendants((n, i) => { if (n.text === 'Ada') at = i + 1; }); e.view.dispatch(e.state.tr.split(at)); }, ['2:sdtContent:A', '1:body:one|A|da|three']],
      ['a paragraph put inside', (e) => { let at = 0; e.state.doc.descendants((n, i) => { if (n.textContent === 'three' && n.isTextblock) at = i; }); e.view.dispatch(e.state.tr.insert(at, e.schema.nodes.paragraph.create(null, e.schema.text('new')))); }, ['1:body:one|Ada|new|three']],
      ['the first paragraph joined out', (e) => { let at = 0; e.state.doc.descendants((n, i) => { if (n.textContent === 'one' && n.isTextblock) at = i; }); e.view.dispatch(e.state.tr.join(at)); }, ['1:body:Ada|three']],
      ['the document pasted again', (e) => { const slice = e.state.doc.slice(0, e.state.doc.content.size); let s = slice; e.view.someProp('transformPasted', (f) => { s = f(s, e.view, false); }); e.view.dispatch(e.state.tr.replace(e.state.doc.content.size, e.state.doc.content.size, s)); }, ALL],
    ];
    for (const [name, edit, want] of edits) {
      const doc = open(FILE);
      edit(doc.editor);
      const shown: string[] = [];
      doc.editor.state.doc.descendants((n) => { if (n.isText) shown.push(n.text!); else if (n.type.name === 'contentControl') shown.push(n.attrs.text); });
      const out = await save(doc);
      for (const w of want) expect(controls(out), name).toContain(w);
      const ids = controls(out).map((c) => c.split(':')[0]);
      expect(new Set(ids).size, name).toBe(ids.length);
      const xml = new DOMParser().parseFromString(part(out, 'word/document.xml'), 'application/xml');
      expect(Array.from(xml.getElementsByTagName('w:t'), (t) => t.textContent).join(''), name).toBe(shown.join(''));
      if (hasXmllint) expect(validateDocx(unzipSync(out)), name).toEqual([]);
    }
  });

  it('leave nothing in an ODT', async () => {
    const files = unzipSync(await buildOdt(open(FILE).editor.getJSON() as never) as Uint8Array);
    expect(strFromU8(files['content.xml'])).not.toMatch(/sdt|c3|storeItem/i);
  });
});
